import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  Boxes,
  CheckCircle2,
  ClipboardList,
  Edit3,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Minus,
  Package,
  Percent,
  Plus,
  Printer,
  RefreshCw,
  Search,
  ShoppingBag,
  ShoppingCart,
  Store,
  Trash2,
  Truck,
  Upload,
} from 'lucide-react';
import { lavaPressingApi } from '../../services/lavaPressingApi';
import {
  MARKETPLACE_ORDER_STATUS_META,
  PAYMENT_METHOD_LABELS,
  formatDateFr,
  formatFCFA,
  getProductMarketplaceMeta,
} from './assets';
import { LpModal } from './LpModal';
import {
  LP_BTN_PRIMARY,
  LP_BTN_SECONDARY,
  LP_BTN_DARK,
  LP_CARD,
  LP_INPUT,
  LP_LABEL,
  LP_SELECT,
  LpBanner,
  LpCurrencySelector,
  LpEmptyState,
  LpPageHeader,
  LpSegmentedTabs,
} from './LpUi';
import { printBoutiqueReceipt } from './printDocuments';
import { LpProduct, LpTenant } from './types';

interface BoutiqueStockPanelProps {
  tenant: LpTenant;
  mode: 'boutique' | 'stock';
  onTenantUpdated?: (tenant: LpTenant) => void;
}

const EMPTY_MARKETPLACE_FORM = {
  name: '',
  sku: '',
  category: 'Accessoires & Entretien',
  description: '',
  image_url: '',
  purchase_price_xof: 0,
  sale_price_xof: 0,
  compare_at_price_xof: 0,
  promo_badge: '',
  stock_qty: 10,
  alert_threshold: 3,
  unit_label: 'unité',
  is_active: 1,
};

export const BoutiqueStockPanel: React.FC<BoutiqueStockPanelProps> = ({
  tenant,
  mode,
  onTenantUpdated,
}) => {
  const [products, setProducts] = useState<LpProduct[]>([]);
  const [sales, setSales] = useState<any[]>([]);
  const [movements, setMovements] = useState<any[]>([]);
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Onglets Boutique Marketplace : Articles en ligne, Commandes Marketplace, Caisse POS
  const [boutiqueTab, setBoutiqueTab] = useState<'catalog' | 'orders' | 'pos'>('catalog');
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogFilter, setCatalogFilter] = useState<'all' | 'published' | 'hidden' | 'promo'>('all');
  const [orderStatusFilter, setOrderStatusFilter] = useState<string>('all');
  const [posSearch, setPosSearch] = useState('');

  // Modale Publier / Modifier article Marketplace
  const [mpModalOpen, setMpModalOpen] = useState(false);
  const [editingMpProduct, setEditingMpProduct] = useState<LpProduct | null>(null);
  const [mpForm, setMpForm] = useState(EMPTY_MARKETPLACE_FORM);
  const [uploadingMpImage, setUploadingMpImage] = useState(false);
  const [updatingSaleId, setUpdatingSaleId] = useState('');
  const mpFileRef = useRef<HTMLInputElement | null>(null);
  const stockFileRef = useRef<HTMLInputElement | null>(null);

  // Panier POS
  const [cart, setCart] = useState<Array<{ product: LpProduct; qty: number }>>([]);
  const [customerName, setCustomerName] = useState('Client comptoir');
  const [discountXof, setDiscountXof] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [externalRef, setExternalRef] = useState('');
  const [selling, setSelling] = useState(false);
  const [lastReceipt, setLastReceipt] = useState<any>(null);
  const [actionError, setActionError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Stock : onglets, filtres & modales
  const [stockTab, setStockTab] = useState<'inventory' | 'movements' | 'suppliers'>('inventory');
  const [stockSearch, setStockSearch] = useState('');
  const [stockKindFilter, setStockKindFilter] = useState<'all' | 'boutique' | 'consumable'>('all');

  const [productModalOpen, setProductModalOpen] = useState(false);
  const [movementModalOpen, setMovementModalOpen] = useState(false);
  const [supplierModalOpen, setSupplierModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [newProd, setNewProd] = useState({
    name: '',
    sku: '',
    category: 'Vêtements',
    description: '',
    image_url: '',
    item_kind: 'boutique' as 'boutique' | 'consumable',
    purchase_price_xof: 0,
    sale_price_xof: 0,
    stock_qty: 10,
    alert_threshold: 5,
    unit_label: 'unité',
    supplier_id: '',
  });
  const [movForm, setMovForm] = useState({
    product_id: '',
    movement_type: 'in' as 'in' | 'out_internal' | 'inventory',
    quantity: 1,
    reason: '',
  });
  const [newSup, setNewSup] = useState({ name: '', phone: '', email: '', address: '' });

  const load = async () => {
    setLoading(true);
    try {
      const [pRes, sRes, mRes, supRes] = await Promise.all([
        lavaPressingApi.listProducts(),
        lavaPressingApi.listShopSales().catch(() => ({ sales: [] })),
        lavaPressingApi.listStockMovements().catch(() => ({ movements: [] })),
        lavaPressingApi.listSuppliers().catch(() => ({ suppliers: [] })),
      ]);
      setProducts(pRes.products || []);
      setSales(sRes.sales || []);
      setMovements(mRes.movements || []);
      setSuppliers(supRes.suppliers || []);
      if (!movForm.product_id && pRes.products?.[0]?.id) {
        setMovForm((prev) => ({ ...prev, product_id: pRes.products[0].id }));
      }
    } catch {
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [mode]);

  const flashSuccess = (msg: string) => {
    setActionError('');
    setSuccessMsg(msg);
    window.setTimeout(() => setSuccessMsg(''), 3000);
  };

  const allBoutiqueItems = useMemo(
    () => products.filter((p) => p.item_kind === 'boutique'),
    [products]
  );

  const filteredMarketplaceItems = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    return allBoutiqueItems.filter((p) => {
      const meta = getProductMarketplaceMeta(p, tenant);
      const hasPromo = (meta.compare_at_price_xof || 0) > p.sale_price_xof || Boolean(meta.promo_badge);
      if (catalogFilter === 'published' && !p.is_active) return false;
      if (catalogFilter === 'hidden' && p.is_active) return false;
      if (catalogFilter === 'promo' && !hasPromo) return false;
      if (
        q &&
        !p.name.toLowerCase().includes(q) &&
        !(p.category || '').toLowerCase().includes(q) &&
        !(p.description || '').toLowerCase().includes(q) &&
        !(p.sku || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [allBoutiqueItems, catalogSearch, catalogFilter, tenant]);

  const boutiquePosProducts = useMemo(() => {
    const q = posSearch.trim().toLowerCase();
    return allBoutiqueItems.filter((p) => {
      if (!p.is_active) return false;
      if (q && !p.name.toLowerCase().includes(q) && !(p.sku || '').toLowerCase().includes(q)) return false;
      return true;
    });
  }, [allBoutiqueItems, posSearch]);

  const resolveSaleStatus = (sale: any): string => {
    const override = tenant?.settings?.marketplace_order_statuses?.[sale.id];
    const fromApi = sale.order_status;
    return String(override || fromApi || 'confirmed');
  };

  const filteredMarketplaceOrders = useMemo(() => {
    return sales.filter((s) => {
      const st = resolveSaleStatus(s);
      if (orderStatusFilter !== 'all' && st !== orderStatusFilter) return false;
      return true;
    });
  }, [sales, orderStatusFilter, tenant?.settings?.marketplace_order_statuses]);

  const filteredStock = useMemo(() => {
    const q = stockSearch.trim().toLowerCase();
    return products.filter((p) => {
      if (stockKindFilter !== 'all' && p.item_kind !== stockKindFilter) return false;
      if (q && !p.name.toLowerCase().includes(q) && !(p.sku || '').toLowerCase().includes(q)) return false;
      return true;
    });
  }, [products, stockSearch, stockKindFilter]);

  const lowStockProducts = products.filter((p) => p.is_active && p.stock_qty <= p.alert_threshold);

  const openCreateMarketplaceProduct = () => {
    setEditingMpProduct(null);
    setMpForm(EMPTY_MARKETPLACE_FORM);
    setMpModalOpen(true);
  };

  const openEditMarketplaceProduct = (p: LpProduct) => {
    const meta = getProductMarketplaceMeta(p, tenant);
    setEditingMpProduct(p);
    setMpForm({
      name: p.name || '',
      sku: p.sku || '',
      category: p.category || 'Accessoires & Entretien',
      description: p.description || '',
      image_url: p.image_url || '',
      purchase_price_xof: Number(p.purchase_price_xof || 0),
      sale_price_xof: Number(p.sale_price_xof || 0),
      compare_at_price_xof: Number(meta.compare_at_price_xof || 0),
      promo_badge: meta.promo_badge || '',
      stock_qty: Number(p.stock_qty || 0),
      alert_threshold: Number(p.alert_threshold || 3),
      unit_label: p.unit_label || 'unité',
      is_active: p.is_active ? 1 : 0,
    });
    setMpModalOpen(true);
  };

  const handleUploadProductPhoto = async (file: File, target: 'marketplace' | 'stock') => {
    setUploadingMpImage(true);
    setActionError('');
    try {
      const res = await lavaPressingApi.uploadMedia(file, 'product');
      if (res?.url) {
        if (target === 'marketplace') {
          setMpForm((prev) => ({ ...prev, image_url: String(res.url) }));
        } else {
          setNewProd((prev) => ({ ...prev, image_url: String(res.url) }));
        }
      }
    } catch (err: any) {
      setActionError(err?.message || 'Téléversement image impossible (JPG/PNG/WebP, max 5 Mo).');
    } finally {
      setUploadingMpImage(false);
    }
  };

  const handleSaveMarketplaceProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mpForm.name.trim()) return;
    setSubmitting(true);
    setActionError('');
    try {
      const salePrice = Math.max(0, Math.round(Number(mpForm.sale_price_xof || 0)));
      const compareAt = Math.max(0, Math.round(Number(mpForm.compare_at_price_xof || 0)));
      const payload = {
        name: mpForm.name.trim(),
        sku: mpForm.sku.trim(),
        category: mpForm.category.trim() || 'Boutique',
        description: mpForm.description.trim(),
        image_url: mpForm.image_url.trim(),
        item_kind: 'boutique',
        purchase_price_xof: Math.max(0, Math.round(Number(mpForm.purchase_price_xof || 0))),
        sale_price_xof: salePrice,
        compare_at_price_xof: compareAt,
        stock_qty: Math.max(0, Math.round(Number(mpForm.stock_qty || 0))),
        alert_threshold: Math.max(0, Math.round(Number(mpForm.alert_threshold || 0))),
        unit_label: mpForm.unit_label.trim() || 'unité',
        is_active: mpForm.is_active ? 1 : 0,
      };

      let savedId = editingMpProduct?.id || '';
      if (editingMpProduct) {
        await lavaPressingApi.updateProduct(editingMpProduct.id, payload);
      } else {
        const res = await lavaPressingApi.createProduct(payload);
        savedId = res?.product?.id || res?.id || '';
      }

      // Persister les métadonnées promo (prix barré, badge) dans D1 settings.marketplace_meta
      if (savedId) {
        const prevMeta = (tenant.settings?.marketplace_meta && typeof tenant.settings.marketplace_meta === 'object')
          ? tenant.settings.marketplace_meta
          : {};
        const nextMeta = {
          ...prevMeta,
          [savedId]: {
            compare_at_price_xof: compareAt,
            promo_badge: mpForm.promo_badge.trim(),
          },
        };
        const tRes = await lavaPressingApi
          .updateTenant({
            settings: {
              ...(tenant.settings || {}),
              marketplace_meta: nextMeta,
            },
          })
          .catch(() => null);
        if (tRes?.tenant && onTenantUpdated) {
          onTenantUpdated(tRes.tenant);
        }
      }

      setMpModalOpen(false);
      setEditingMpProduct(null);
      flashSuccess(
        editingMpProduct
          ? 'Article Marketplace mis à jour et sauvegardé.'
          : 'Article publié dans votre Boutique Marketplace.'
      );
      await load();
    } catch (err: any) {
      setActionError(err?.message || 'Erreur lors de la sauvegarde de l’article Marketplace.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateSaleStatus = async (sale: any, nextStatus: string) => {
    setUpdatingSaleId(sale.id);
    setActionError('');
    try {
      await lavaPressingApi.updateShopSaleStatus(sale.id, nextStatus).catch(() => null);
      const prevMap =
        tenant.settings?.marketplace_order_statuses &&
        typeof tenant.settings.marketplace_order_statuses === 'object'
          ? tenant.settings.marketplace_order_statuses
          : {};
      const tRes = await lavaPressingApi.updateTenant({
        settings: {
          ...(tenant.settings || {}),
          marketplace_order_statuses: {
            ...prevMap,
            [sale.id]: nextStatus,
          },
        },
      });
      if (tRes?.tenant && onTenantUpdated) {
        onTenantUpdated(tRes.tenant);
      }
      setSales((prev) => prev.map((s) => (s.id === sale.id ? { ...s, order_status: nextStatus } : s)));
      const label = MARKETPLACE_ORDER_STATUS_META[nextStatus]?.label || nextStatus;
      flashSuccess(`Commande ${sale.sale_ref} passée en statut « ${label} ».`);
    } catch (err: any) {
      setActionError(err?.message || 'Impossible de mettre à jour le statut de la commande.');
    } finally {
      setUpdatingSaleId('');
    }
  };

  const addToCart = (prod: LpProduct) => {
    if (prod.stock_qty <= 0) return;
    setCart((prev) => {
      const found = prev.find((c) => c.product.id === prod.id);
      if (found) {
        if (found.qty >= prod.stock_qty) return prev;
        return prev.map((c) => (c.product.id === prod.id ? { ...c, qty: c.qty + 1 } : c));
      }
      return [...prev, { product: prod, qty: 1 }];
    });
  };

  const cartSubtotal = cart.reduce((s, c) => s + c.product.sale_price_xof * c.qty, 0);
  const cartTotal = Math.max(0, cartSubtotal - Math.max(0, discountXof));

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cart.length === 0) return;
    setSelling(true);
    setActionError('');
    try {
      const res = await lavaPressingApi.createShopSale({
        items: cart.map((c) => ({ product_id: c.product.id, quantity: c.qty })),
        customer_name: customerName,
        discount_xof: discountXof,
        payment_method: paymentMethod,
        external_ref: externalRef,
      });
      setLastReceipt({
        sale: res.sale,
        receipt_number: res.receipt_number,
        items: cart.map((c) => ({
          name: c.product.name,
          qty: c.qty,
          line_total_xof: c.product.sale_price_xof * c.qty,
        })),
      });
      setCart([]);
      setDiscountXof(0);
      setExternalRef('');
      load();
    } catch (err: any) {
      setActionError(err?.message || 'Erreur lors de l’enregistrement de la vente.');
    } finally {
      setSelling(false);
    }
  };

  const computedDiscountPct =
    mpForm.compare_at_price_xof > mpForm.sale_price_xof && mpForm.compare_at_price_xof > 0
      ? Math.round(((mpForm.compare_at_price_xof - mpForm.sale_price_xof) / mpForm.compare_at_price_xof) * 100)
      : 0;

  if (mode === 'boutique') {
    return (
      <div className="space-y-6">
        <LpPageHeader
          title="Boutique Marketplace"
          subtitle="Publiez vos produits en ligne avec photos, réductions et prix barrés, suivez les commandes Marketplace et encaissez au comptoir."
          actions={
            <>
              <button
                type="button"
                onClick={openCreateMarketplaceProduct}
                className={LP_BTN_PRIMARY}
              >
                <Plus className="w-4 h-4" />
                Publier un article
              </button>
              <button
                type="button"
                onClick={load}
                className="p-2.5 rounded-md border border-slate-300 bg-white text-slate-600 hover:bg-slate-50 transition-colors"
                title="Actualiser"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </>
          }
        />

        {successMsg && <LpBanner tone="success" message={successMsg} onClose={() => setSuccessMsg('')} />}
        {actionError && <LpBanner tone="error" message={actionError} onClose={() => setActionError('')} />}

        {lastReceipt && (
          <LpBanner
            tone="success"
            message={`Vente ${lastReceipt.sale.sale_ref} enregistrée (${formatFCFA(lastReceipt.sale.total_xof, tenant.currency)}).`}
            onClose={() => setLastReceipt(null)}
            action={
              <button
                type="button"
                onClick={() => printBoutiqueReceipt(tenant, lastReceipt.sale, lastReceipt.items, lastReceipt.receipt_number)}
                className={LP_BTN_DARK}
              >
                <Printer className="w-3.5 h-3.5" />
                Imprimer reçu ({lastReceipt.receipt_number})
              </button>
            }
          />
        )}

        <LpSegmentedTabs
          value={boutiqueTab}
          onChange={setBoutiqueTab}
          tabs={[
            { id: 'catalog', label: 'Articles en ligne', count: allBoutiqueItems.length, icon: Store },
            { id: 'orders', label: 'Commandes Marketplace', count: sales.length, icon: ClipboardList },
            { id: 'pos', label: 'Caisse comptoir (POS)', count: boutiquePosProducts.length, icon: ShoppingCart },
          ]}
        />

        {/* ONGLET 1 : ARTICLES EN LIGNE (MARKETPLACE STYLE JUMIA) */}
        {boutiqueTab === 'catalog' && (
          <div className={`${LP_CARD} overflow-hidden`}>
            <div className="p-4 border-b border-slate-300 flex flex-col md:flex-row md:items-center gap-3 bg-slate-50/60">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={catalogSearch}
                  onChange={(e) => setCatalogSearch(e.target.value)}
                  placeholder="Rechercher un produit publié, catégorie ou référence..."
                  className={`${LP_INPUT} pl-10 py-2`}
                />
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'all', label: 'Tous' },
                    { id: 'published', label: 'En ligne' },
                    { id: 'hidden', label: 'Masqués' },
                    { id: 'promo', label: 'En promo' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setCatalogFilter(f.id)}
                    className={`rounded-md px-3 py-1.5 text-xs font-semibold border transition-colors ${
                      catalogFilter === f.id
                        ? 'bg-[#13293D] text-white border-[#13293D]'
                        : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredMarketplaceItems.length === 0 ? (
              <LpEmptyState
                icon={<ShoppingBag className="w-5 h-5" />}
                title="Aucun article dans votre Boutique Marketplace"
                description="Publiez directement ici vos articles à vendre (parfums textile, housses, lessives, vêtements neufs, accessoires) avec photo, prix et réduction."
                action={
                  <button type="button" onClick={openCreateMarketplaceProduct} className={LP_BTN_PRIMARY}>
                    <Plus className="w-4 h-4" />
                    Publier mon premier article
                  </button>
                }
              />
            ) : (
              <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {filteredMarketplaceItems.map((p) => {
                  const meta = getProductMarketplaceMeta(p, tenant);
                  const compareAt = meta.compare_at_price_xof || 0;
                  const pct =
                    compareAt > p.sale_price_xof && compareAt > 0
                      ? Math.round(((compareAt - p.sale_price_xof) / compareAt) * 100)
                      : 0;
                  return (
                    <div
                      key={p.id}
                      className={`rounded-md border border-slate-300 bg-white overflow-hidden flex flex-col justify-between transition-all hover:border-[#EA580C]/60 hover:shadow-sm ${
                        p.is_active ? '' : 'opacity-65'
                      }`}
                    >
                      <div>
                        <div className="relative aspect-[4/3] bg-slate-100 border-b border-slate-200 overflow-hidden flex items-center justify-center">
                          {p.image_url ? (
                            <img
                              src={p.image_url}
                              alt={p.name}
                              className="w-full h-full object-cover"
                              loading="lazy"
                            />
                          ) : (
                            <div className="flex flex-col items-center justify-center text-slate-400 gap-1.5">
                              <ShoppingBag className="w-8 h-8 text-slate-300" />
                              <span className="text-[11px]">Sans photo</span>
                            </div>
                          )}
                          <div className="absolute top-2 left-2 flex flex-wrap gap-1">
                            {pct > 0 && (
                              <span className="rounded-md bg-red-600 text-white px-2 py-0.5 text-[11px] font-extrabold shadow-xs">
                                -{pct}%
                              </span>
                            )}
                            {meta.promo_badge && (
                              <span className="rounded-md bg-[#EA580C] text-white px-2 py-0.5 text-[11px] font-bold shadow-xs">
                                {meta.promo_badge}
                              </span>
                            )}
                          </div>
                          <span
                            className={`absolute top-2 right-2 rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                              p.is_active ? 'bg-emerald-600 text-white' : 'bg-slate-600 text-white'
                            }`}
                          >
                            {p.is_active ? 'En ligne' : 'Masqué'}
                          </span>
                          <span
                            className={`absolute bottom-2 right-2 rounded-md px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
                              p.stock_qty <= p.alert_threshold
                                ? 'bg-red-50/95 text-red-700 border border-red-200'
                                : 'bg-white/95 text-slate-700 border border-slate-200'
                            }`}
                          >
                            Stock : {p.stock_qty}
                          </span>
                        </div>

                        <div className="p-3.5 space-y-1.5">
                          <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider truncate">
                            {p.category || 'Boutique'}
                          </div>
                          <h3 className="text-sm font-bold text-slate-900 leading-snug line-clamp-2">
                            {p.name}
                          </h3>
                          {p.description && (
                            <p className="text-xs text-slate-500 line-clamp-2">{p.description}</p>
                          )}
                          <div className="pt-1 flex items-baseline gap-2 flex-wrap">
                            <span className="text-base font-extrabold text-[#EA580C] tabular-nums">
                              {formatFCFA(p.sale_price_xof, tenant.currency)}
                            </span>
                            {compareAt > p.sale_price_xof && (
                              <span className="text-xs text-slate-400 line-through tabular-nums">
                                {formatFCFA(compareAt, tenant.currency)}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="px-3.5 py-2.5 border-t border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => openEditMarketplaceProduct(p)}
                          className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:border-[#EA580C] hover:text-[#EA580C] transition-colors"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          Modifier
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await lavaPressingApi.updateProduct(p.id, { is_active: p.is_active ? 0 : 1 });
                            flashSuccess(p.is_active ? 'Article masqué de la boutique en ligne.' : 'Article publié en ligne.');
                            load();
                          }}
                          className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                            p.is_active
                              ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                              : 'bg-slate-200 text-slate-700 hover:bg-slate-300'
                          }`}
                        >
                          {p.is_active ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                          {p.is_active ? 'Publié' : 'Publier'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ONGLET 2 : COMMANDES MARKETPLACE */}
        {boutiqueTab === 'orders' && (
          <div className={`${LP_CARD} overflow-hidden`}>
            <div className="p-4 border-b border-slate-300 flex flex-wrap items-center justify-between gap-2 bg-slate-50/60">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setOrderStatusFilter('all')}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold border transition-colors ${
                    orderStatusFilter === 'all'
                      ? 'bg-[#13293D] text-white border-[#13293D]'
                      : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  Toutes ({sales.length})
                </button>
                {Object.entries(MARKETPLACE_ORDER_STATUS_META).map(([key, meta]) => {
                  const count = sales.filter((s) => resolveSaleStatus(s) === key).length;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setOrderStatusFilter(key)}
                      className={`rounded-md px-2.5 py-1.5 text-xs font-semibold border transition-colors ${
                        orderStatusFilter === key
                          ? 'bg-[#13293D] text-white border-[#13293D]'
                          : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {meta.label} ({count})
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50/80 border-b border-slate-300 text-slate-500 font-semibold">
                    <th className="py-3 px-4">Référence</th>
                    <th className="py-3 px-4">Client</th>
                    <th className="py-3 px-4">Paiement</th>
                    <th className="py-3 px-4 text-right">Montant</th>
                    <th className="py-3 px-4">Statut commande</th>
                    <th className="py-3 px-4 text-right">Action rapide</th>
                    <th className="py-3 px-4 text-right">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredMarketplaceOrders.length === 0 ? (
                    <tr>
                      <td colSpan={7}>
                        <LpEmptyState
                          icon={<Package className="w-5 h-5" />}
                          title="Aucune commande Marketplace"
                          description="Les achats passés par vos clients en ligne ou encaissés en boutique apparaîtront ici avec leur statut d’expédition."
                        />
                      </td>
                    </tr>
                  ) : (
                    filteredMarketplaceOrders.map((s: any) => {
                      const statusKey = resolveSaleStatus(s);
                      const meta =
                        MARKETPLACE_ORDER_STATUS_META[statusKey] || MARKETPLACE_ORDER_STATUS_META.confirmed;
                      const isBusy = updatingSaleId === s.id;
                      return (
                        <tr key={s.id} className="hover:bg-slate-50/70 transition-colors">
                          <td className="py-3.5 px-4 font-mono font-bold text-slate-900">{s.sale_ref}</td>
                          <td className="py-3.5 px-4 text-slate-800 font-semibold">{s.customer_name || 'Client'}</td>
                          <td className="py-3.5 px-4 text-slate-600">
                            {PAYMENT_METHOD_LABELS[s.payment_method] || s.payment_method}
                          </td>
                          <td className="py-3.5 px-4 text-right font-bold text-emerald-700 tabular-nums">
                            {formatFCFA(s.total_xof, tenant.currency)}
                          </td>
                          <td className="py-3.5 px-4">
                            <span
                              className="inline-flex items-center rounded-md px-2.5 py-1 text-[11px] font-bold"
                              style={{ backgroundColor: meta.bg, color: meta.text }}
                            >
                              {meta.label}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              {meta.next && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleUpdateSaleStatus(s, meta.next!)}
                                  className="inline-flex items-center gap-1 rounded-md bg-[#EA580C] hover:bg-[#C2410C] text-white px-2.5 py-1 text-[11px] font-semibold transition-colors disabled:opacity-50"
                                >
                                  <CheckCircle2 className="w-3 h-3" />
                                  {meta.nextLabel}
                                </button>
                              )}
                              <select
                                value={statusKey}
                                disabled={isBusy}
                                onChange={(e) => handleUpdateSaleStatus(s, e.target.value)}
                                className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 focus:border-[#EA580C] focus:outline-none"
                              >
                                {Object.entries(MARKETPLACE_ORDER_STATUS_META).map(([k, m]) => (
                                  <option key={k} value={k}>
                                    {m.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </td>
                          <td className="py-3.5 px-4 text-right text-slate-500 tabular-nums">
                            {formatDateFr(s.created_at, true)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ONGLET 3 : CAISSE COMPTOIR (POS) */}
        {boutiqueTab === 'pos' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-8 space-y-4">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={posSearch}
                  onChange={(e) => setPosSearch(e.target.value)}
                  placeholder="Rechercher un produit boutique par nom ou code..."
                  className={`${LP_INPUT} pl-10`}
                />
              </div>

              {boutiquePosProducts.length === 0 ? (
                <div className={LP_CARD}>
                  <LpEmptyState
                    icon={<ShoppingBag className="w-5 h-5" />}
                    title="Aucun produit disponible en caisse"
                    description="Publiez vos articles dans l’onglet « Articles en ligne » pour les vendre aussi au comptoir."
                    action={
                      <button type="button" onClick={openCreateMarketplaceProduct} className={LP_BTN_PRIMARY}>
                        <Plus className="w-4 h-4" />
                        Publier un article
                      </button>
                    }
                  />
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5">
                  {boutiquePosProducts.map((p) => {
                    const outOfStock = p.stock_qty <= 0;
                    const inCart = cart.find((c) => c.product.id === p.id)?.qty || 0;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        disabled={outOfStock}
                        onClick={() => addToCart(p)}
                        className={`text-left rounded-md border p-3.5 bg-white transition-all relative flex flex-col gap-2 ${
                          outOfStock
                            ? 'opacity-50 border-slate-300 cursor-not-allowed'
                            : inCart > 0
                            ? 'border-[#EA580C] ring-2 ring-orange-500/15 shadow-xs'
                            : 'border-slate-300 hover:border-[#EA580C]/60 hover:shadow-sm'
                        }`}
                      >
                        <div className="flex items-start gap-2.5">
                          {p.image_url ? (
                            <img
                              src={p.image_url}
                              alt={p.name}
                              className="w-12 h-12 rounded-md object-cover border border-slate-200 shrink-0"
                            />
                          ) : (
                            <div className="w-12 h-12 rounded-md bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400 shrink-0">
                              <ShoppingBag className="w-4 h-4" />
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-bold text-slate-900 leading-snug truncate">{p.name}</div>
                            <div className="text-xs text-slate-500 truncate">{p.category}</div>
                            <span
                              className={`inline-block mt-1 rounded px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                                p.stock_qty <= p.alert_threshold
                                  ? 'bg-red-50 text-red-700'
                                  : 'bg-emerald-50 text-emerald-700'
                              }`}
                            >
                              {p.stock_qty} en stock
                            </span>
                          </div>
                        </div>
                        <div className="pt-1 flex items-center justify-between border-t border-slate-100">
                          <span className="text-sm font-extrabold text-[#EA580C] tabular-nums">
                            {formatFCFA(p.sale_price_xof, tenant.currency)}
                          </span>
                          {inCart > 0 && (
                            <span className="rounded-md bg-[#EA580C] text-white text-[11px] font-bold px-2 py-0.5 tabular-nums">
                              ×{inCart}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <form onSubmit={handleCheckout} className={`lg:col-span-4 ${LP_CARD} p-5 space-y-4 lg:sticky lg:top-4`}>
              <div className="flex items-center justify-between border-b border-slate-300 pb-3">
                <div className="flex items-center gap-2 font-bold text-slate-900 text-sm">
                  <ShoppingCart className="w-4 h-4 text-[#EA580C]" />
                  <span>Panier ({cart.reduce((s, c) => s + c.qty, 0)})</span>
                </div>
                {cart.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setCart([])}
                    className="text-xs text-red-600 hover:text-red-700 font-semibold"
                  >
                    Vider
                  </button>
                )}
              </div>

              {cart.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-8 leading-relaxed">
                  Sélectionnez un article dans le catalogue pour préparer la vente.
                </p>
              ) : (
                <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                  {cart.map((c) => (
                    <div key={c.product.id} className="flex items-center justify-between gap-2 text-xs border-b border-slate-300 pb-2.5">
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 truncate">{c.product.name}</div>
                        <div className="text-slate-500 tabular-nums">
                          {formatFCFA(c.product.sale_price_xof, tenant.currency)}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setCart((prev) =>
                              prev
                                .map((x) => (x.product.id === c.product.id ? { ...x, qty: x.qty - 1 } : x))
                                .filter((x) => x.qty > 0)
                            )
                          }
                          className="p-1.5 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="w-6 text-center font-bold tabular-nums">{c.qty}</span>
                        <button
                          type="button"
                          onClick={() => addToCart(c.product)}
                          className="p-1.5 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setCart((prev) => prev.filter((x) => x.product.id !== c.product.id))}
                          className="p-1.5 text-slate-400 hover:text-red-600 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-3 pt-2 border-t border-slate-300">
                <div>
                  <label className={LP_LABEL}>Client</label>
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Nom du client (facultatif)"
                    className={`${LP_INPUT} py-2`}
                  />
                </div>
                <LpCurrencySelector variant="compact" />
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className={LP_LABEL}>Remise ({tenant.currency})</label>
                    <input
                      type="number"
                      min={0}
                      value={discountXof}
                      onChange={(e) => setDiscountXof(Math.max(0, Number(e.target.value)))}
                      placeholder="0"
                      className={`${LP_INPUT} py-2 tabular-nums`}
                    />
                  </div>
                  <div>
                    <label className={LP_LABEL}>Paiement</label>
                    <select
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value)}
                      className={`${LP_SELECT} py-2`}
                    >
                      {Object.entries(PAYMENT_METHOD_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <label className={LP_LABEL}>Référence transaction</label>
                  <input
                    type="text"
                    value={externalRef}
                    onChange={(e) => setExternalRef(e.target.value)}
                    placeholder="Mobile Money, reçu carte..."
                    className={`${LP_INPUT} py-2`}
                  />
                </div>
              </div>

              <div className="flex items-center justify-between text-base font-extrabold text-slate-900 pt-3 border-t border-slate-300">
                <span>Total à encaisser</span>
                <span className="tabular-nums text-[#EA580C]">{formatFCFA(cartTotal, tenant.currency)}</span>
              </div>

              <button type="submit" disabled={selling || cart.length === 0} className={`${LP_BTN_PRIMARY} w-full py-3`}>
                {selling ? 'Validation...' : 'Encaisser la vente'}
              </button>
            </form>
          </div>
        )}

        {/* Modale : Publier / Modifier un article Marketplace (style e-commerce) */}
        <LpModal
          open={mpModalOpen}
          onClose={() => {
            setMpModalOpen(false);
            setEditingMpProduct(null);
          }}
          title={editingMpProduct ? 'Modifier l’article Marketplace' : 'Publier un article Marketplace'}
          subtitle="Photo R2, prix, réduction automatique et stock enregistrés directement en base."
          icon={<Store className="w-5 h-5" />}
          maxWidth="lg"
        >
          <form onSubmit={handleSaveMarketplaceProduct} className="space-y-4">
            <div>
              <label className={LP_LABEL}>Photo du produit (R2)</label>
              <input
                ref={mpFileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleUploadProductPhoto(f, 'marketplace');
                  e.target.value = '';
                }}
              />
              <div className="flex items-center gap-3 p-3 rounded-md border border-slate-300 bg-slate-50/70">
                {mpForm.image_url ? (
                  <img
                    src={mpForm.image_url}
                    alt="Aperçu produit"
                    className="w-20 h-20 rounded-md object-cover border border-slate-300 shrink-0"
                  />
                ) : (
                  <div className="w-20 h-20 rounded-md border border-dashed border-slate-300 bg-white flex items-center justify-center text-slate-400 shrink-0">
                    <ImageIcon className="w-6 h-6" />
                  </div>
                )}
                <div className="flex-1 min-w-0 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={uploadingMpImage}
                      onClick={() => mpFileRef.current?.click()}
                      className={LP_BTN_SECONDARY}
                    >
                      <Upload className="w-3.5 h-3.5" />
                      {uploadingMpImage ? 'Téléversement...' : mpForm.image_url ? 'Changer la photo' : 'Importer une photo'}
                    </button>
                    {mpForm.image_url && (
                      <button
                        type="button"
                        onClick={() => setMpForm((prev) => ({ ...prev, image_url: '' }))}
                        className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Retirer
                      </button>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Format JPG, PNG ou WebP (max. 5 Mo). Affichée sur votre boutique en ligne et la caisse POS.
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={LP_LABEL}>Nom de l’article *</label>
                <input
                  required
                  type="text"
                  value={mpForm.name}
                  onChange={(e) => setMpForm({ ...mpForm, name: e.target.value })}
                  placeholder="Ex : Parfum textile Lavande 250ml, Housse costume..."
                  className={LP_INPUT}
                />
              </div>
              <div>
                <label className={LP_LABEL}>Catégorie boutique</label>
                <input
                  type="text"
                  value={mpForm.category}
                  onChange={(e) => setMpForm({ ...mpForm, category: e.target.value })}
                  placeholder="Ex : Parfums textile, Vêtements, Accessoires"
                  className={LP_INPUT}
                />
              </div>
            </div>

            <div>
              <label className={LP_LABEL}>Description client (caractéristiques, utilisation, format)</label>
              <textarea
                rows={3}
                value={mpForm.description}
                onChange={(e) => setMpForm({ ...mpForm, description: e.target.value })}
                placeholder="Décrivez votre produit pour donner envie d’acheter sur votre boutique..."
                className={LP_INPUT}
              />
            </div>

            <LpCurrencySelector variant="compact" />

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className={LP_LABEL}>Prix de vente ({tenant.currency}) *</label>
                <input
                  required
                  type="number"
                  min={0}
                  value={mpForm.sale_price_xof}
                  onChange={(e) => setMpForm({ ...mpForm, sale_price_xof: Number(e.target.value) })}
                  className={`${LP_INPUT} tabular-nums`}
                />
              </div>
              <div>
                <label className={LP_LABEL}>Ancien prix barré (promo)</label>
                <input
                  type="number"
                  min={0}
                  value={mpForm.compare_at_price_xof}
                  onChange={(e) => setMpForm({ ...mpForm, compare_at_price_xof: Number(e.target.value) })}
                  placeholder="0 = pas de prix barré"
                  className={`${LP_INPUT} tabular-nums`}
                />
                {computedDiscountPct > 0 && (
                  <p className="text-[11px] font-bold text-red-600 mt-1 flex items-center gap-1">
                    <Percent className="w-3 h-3" />
                    Badge automatique : -{computedDiscountPct}%
                  </p>
                )}
              </div>
              <div>
                <label className={LP_LABEL}>Étiquette promo (optionnel)</label>
                <input
                  type="text"
                  value={mpForm.promo_badge}
                  onChange={(e) => setMpForm({ ...mpForm, promo_badge: e.target.value })}
                  placeholder="Ex : PROMO, NOUVEAU, TOP"
                  className={LP_INPUT}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className={LP_LABEL}>Stock disponible</label>
                <input
                  type="number"
                  min={0}
                  value={mpForm.stock_qty}
                  onChange={(e) => setMpForm({ ...mpForm, stock_qty: Number(e.target.value) })}
                  className={`${LP_INPUT} tabular-nums`}
                />
              </div>
              <div>
                <label className={LP_LABEL}>Seuil alerte</label>
                <input
                  type="number"
                  min={0}
                  value={mpForm.alert_threshold}
                  onChange={(e) => setMpForm({ ...mpForm, alert_threshold: Number(e.target.value) })}
                  className={`${LP_INPUT} tabular-nums`}
                />
              </div>
              <div>
                <label className={LP_LABEL}>Prix achat ({tenant.currency})</label>
                <input
                  type="number"
                  min={0}
                  value={mpForm.purchase_price_xof}
                  onChange={(e) => setMpForm({ ...mpForm, purchase_price_xof: Number(e.target.value) })}
                  className={`${LP_INPUT} tabular-nums`}
                />
              </div>
              <div>
                <label className={LP_LABEL}>Référence SKU</label>
                <input
                  type="text"
                  value={mpForm.sku}
                  onChange={(e) => setMpForm({ ...mpForm, sku: e.target.value })}
                  placeholder="Auto si vide"
                  className={LP_INPUT}
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(mpForm.is_active)}
                onChange={(e) => setMpForm({ ...mpForm, is_active: e.target.checked ? 1 : 0 })}
                className="rounded border-slate-300 text-[#EA580C] focus:ring-[#EA580C]"
              />
              Publier immédiatement sur ma boutique en ligne
            </label>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setMpModalOpen(false);
                  setEditingMpProduct(null);
                }}
                className={LP_BTN_SECONDARY}
              >
                Annuler
              </button>
              <button type="submit" disabled={submitting || uploadingMpImage} className={LP_BTN_PRIMARY}>
                {submitting
                  ? 'Enregistrement...'
                  : editingMpProduct
                  ? 'Enregistrer les modifications'
                  : 'Publier sur la Marketplace'}
              </button>
            </div>
          </form>
        </LpModal>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <LpPageHeader
        title="Gestion des stocks"
        subtitle="Suivez vos articles boutique et vos consommables atelier (lessives, détachants, cintres, housses)."
        actions={
          <>
            {stockTab === 'inventory' && (
              <button type="button" onClick={() => setProductModalOpen(true)} className={LP_BTN_PRIMARY}>
                <Plus className="w-4 h-4" />
                Nouvel article
              </button>
            )}
            {stockTab === 'movements' && (
              <button
                type="button"
                onClick={() => setMovementModalOpen(true)}
                disabled={products.length === 0}
                className={LP_BTN_PRIMARY}
              >
                <Plus className="w-4 h-4" />
                Enregistrer un mouvement
              </button>
            )}
            {stockTab === 'suppliers' && (
              <button type="button" onClick={() => setSupplierModalOpen(true)} className={LP_BTN_PRIMARY}>
                <Plus className="w-4 h-4" />
                Nouveau fournisseur
              </button>
            )}
            <button
              type="button"
              onClick={load}
              className="p-2.5 rounded-md border border-slate-300 bg-white text-slate-600 hover:bg-slate-50 transition-colors"
              title="Actualiser"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </>
        }
      />

      {successMsg && <LpBanner tone="success" message={successMsg} onClose={() => setSuccessMsg('')} />}
      {actionError && <LpBanner tone="error" message={actionError} onClose={() => setActionError('')} />}

      {lowStockProducts.length > 0 && (
        <div className="rounded-md bg-amber-50 border border-amber-200/90 px-4 py-3 flex items-center justify-between gap-3 text-xs font-semibold text-amber-900">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              {lowStockProducts.length} article(s) sous le seuil d’alerte :{' '}
              <span className="font-normal text-amber-800">
                {lowStockProducts.slice(0, 4).map((p) => p.name).join(', ')}
                {lowStockProducts.length > 4 ? ` et ${lowStockProducts.length - 4} autre(s)` : ''}
              </span>
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setStockTab('movements');
              setMovementModalOpen(true);
            }}
            className="rounded-md bg-amber-600 text-white px-3 py-1.5 text-xs font-semibold hover:bg-amber-700 transition-colors shrink-0"
          >
            Réapprovisionner
          </button>
        </div>
      )}

      <LpSegmentedTabs
        value={stockTab}
        onChange={setStockTab}
        tabs={[
          { id: 'inventory', label: 'Articles & consommables', count: products.length, icon: Boxes },
          { id: 'movements', label: 'Mouvements', count: movements.length, icon: ArrowUpCircle },
          { id: 'suppliers', label: 'Fournisseurs', count: suppliers.length, icon: Truck },
        ]}
      />

      {stockTab === 'inventory' && (
        <div className={`${LP_CARD} overflow-hidden`}>
          <div className="p-4 border-b border-slate-300 flex flex-col sm:flex-row sm:items-center gap-3 bg-slate-50/60">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={stockSearch}
                onChange={(e) => setStockSearch(e.target.value)}
                placeholder="Filtrer un article ou un code SKU..."
                className={`${LP_INPUT} pl-10 py-2`}
              />
            </div>
            <select
              value={stockKindFilter}
              onChange={(e) => setStockKindFilter(e.target.value as any)}
              className={`${LP_SELECT} sm:w-56 py-2`}
            >
              <option value="all">Tous les types</option>
              <option value="boutique">Marchandises Boutique</option>
              <option value="consumable">Consommables Atelier</option>
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-300 text-slate-500 font-semibold">
                  <th className="py-3 px-5">Article</th>
                  <th className="py-3 px-5">Type</th>
                  <th className="py-3 px-5">Prix achat / vente</th>
                  <th className="py-3 px-5 text-right">Stock actuel</th>
                  <th className="py-3 px-5 text-right">Seuil d’alerte</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredStock.length === 0 ? (
                  <tr>
                    <td colSpan={5}>
                      <LpEmptyState
                        icon={<Boxes className="w-5 h-5" />}
                        title="Aucun article en stock"
                        description="Ajoutez vos produits boutique et vos consommables de pressing."
                        action={
                          <button type="button" onClick={() => setProductModalOpen(true)} className={LP_BTN_PRIMARY}>
                            <Plus className="w-4 h-4" />
                            Nouvel article
                          </button>
                        }
                      />
                    </td>
                  </tr>
                ) : (
                  filteredStock.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3.5 px-5">
                        <div className="flex items-center gap-3">
                          {p.image_url ? (
                            <img
                              src={p.image_url}
                              alt={p.name}
                              className="w-9 h-9 rounded-md object-cover border border-slate-200 shrink-0"
                            />
                          ) : (
                            <div className="w-9 h-9 rounded-md bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400 shrink-0">
                              <Boxes className="w-4 h-4" />
                            </div>
                          )}
                          <div>
                            <div className="font-semibold text-sm text-slate-900">{p.name}</div>
                            <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                              {p.sku || '—'} · {p.category}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-5">
                        <span
                          className={`inline-flex rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                            p.item_kind === 'consumable'
                              ? 'bg-slate-100 text-slate-700'
                              : 'bg-orange-50 text-[#EA580C]'
                          }`}
                        >
                          {p.item_kind === 'consumable' ? 'Consommable' : 'Boutique'}
                        </span>
                      </td>
                      <td className="py-3.5 px-5 tabular-nums">
                        <div className="text-slate-600">Achat : {formatFCFA(p.purchase_price_xof, tenant.currency)}</div>
                        {p.item_kind === 'boutique' && (
                          <div className="font-bold text-slate-900 mt-0.5">
                            Vente : {formatFCFA(p.sale_price_xof, tenant.currency)}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-5 text-right tabular-nums">
                        <span
                          className={`font-bold text-sm ${
                            p.stock_qty <= p.alert_threshold ? 'text-red-600' : 'text-emerald-700'
                          }`}
                        >
                          {p.stock_qty} {p.unit_label}
                        </span>
                      </td>
                      <td className="py-3.5 px-5 text-right text-slate-500 tabular-nums">{p.alert_threshold}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {stockTab === 'movements' && (
        <div className={`${LP_CARD} overflow-hidden`}>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-300 text-slate-500 font-semibold">
                  <th className="py-3 px-5">Article</th>
                  <th className="py-3 px-5">Variation</th>
                  <th className="py-3 px-5">Avant → Après</th>
                  <th className="py-3 px-5">Motif</th>
                  <th className="py-3 px-5 text-right">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {movements.length === 0 ? (
                  <tr>
                    <td colSpan={5}>
                      <LpEmptyState
                        icon={<ArrowUpCircle className="w-5 h-5" />}
                        title="Aucun mouvement enregistré"
                        description="Enregistrez vos réapprovisionnements, sorties atelier ou inventaires."
                        action={
                          products.length > 0 ? (
                            <button type="button" onClick={() => setMovementModalOpen(true)} className={LP_BTN_PRIMARY}>
                              <Plus className="w-4 h-4" />
                              Enregistrer un mouvement
                            </button>
                          ) : undefined
                        }
                      />
                    </td>
                  </tr>
                ) : (
                  movements.map((m: any) => (
                    <tr key={m.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3.5 px-5 font-semibold text-slate-900">{m.product_name}</td>
                      <td className="py-3.5 px-5 tabular-nums">
                        <span
                          className={`inline-flex items-center gap-1 font-bold ${
                            m.quantity_delta >= 0 ? 'text-emerald-700' : 'text-red-600'
                          }`}
                        >
                          {m.quantity_delta >= 0 ? (
                            <ArrowUpCircle className="w-3.5 h-3.5" />
                          ) : (
                            <ArrowDownCircle className="w-3.5 h-3.5" />
                          )}
                          {m.quantity_delta >= 0 ? `+${m.quantity_delta}` : m.quantity_delta}
                        </span>
                      </td>
                      <td className="py-3.5 px-5 tabular-nums text-slate-600">
                        {m.previous_qty} → <strong className="text-slate-900">{m.new_qty}</strong>
                      </td>
                      <td className="py-3.5 px-5 text-slate-600">{m.reason || '—'}</td>
                      <td className="py-3.5 px-5 text-right text-slate-500 tabular-nums">
                        {formatDateFr(m.created_at, true)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {stockTab === 'suppliers' && (
        suppliers.length === 0 ? (
          <div className={LP_CARD}>
            <LpEmptyState
              icon={<Truck className="w-5 h-5" />}
              title="Aucun fournisseur enregistré"
              description="Centralisez les coordonnées de vos fournisseurs de lessives, housses et marchandises."
              action={
                <button type="button" onClick={() => setSupplierModalOpen(true)} className={LP_BTN_PRIMARY}>
                  <Plus className="w-4 h-4" />
                  Nouveau fournisseur
                </button>
              }
            />
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {suppliers.map((s: any) => (
              <div key={s.id} className={`${LP_CARD} p-5 space-y-2`}>
                <div className="text-sm font-bold text-slate-900">{s.name}</div>
                <div className="text-xs text-slate-600">{s.phone || 'Téléphone non renseigné'}</div>
                <div className="text-xs text-slate-500">{s.email || 'E-mail non renseigné'}</div>
                {s.address && <div className="text-[11px] text-slate-400 pt-1 border-t border-slate-300">{s.address}</div>}
              </div>
            ))}
          </div>
        )
      )}

      {/* Modale : Nouvel article / consommable */}
      <LpModal
        open={productModalOpen}
        onClose={() => setProductModalOpen(false)}
        title="Nouvel article ou consommable"
        subtitle="Ajoutez un produit vendu en boutique ou un consommable interne."
        icon={<Boxes className="w-5 h-5" />}
        maxWidth="lg"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setSubmitting(true);
            setActionError('');
            try {
              await lavaPressingApi.createProduct(newProd);
              setNewProd({
                name: '',
                sku: '',
                category: 'Vêtements',
                description: '',
                image_url: '',
                item_kind: 'boutique',
                purchase_price_xof: 0,
                sale_price_xof: 0,
                stock_qty: 10,
                alert_threshold: 5,
                unit_label: 'unité',
                supplier_id: '',
              });
              setProductModalOpen(false);
              flashSuccess('Article enregistré dans le stock.');
              await load();
            } catch (err: any) {
              setActionError(err?.message || 'Erreur lors de la création de l’article.');
            } finally {
              setSubmitting(false);
            }
          }}
          className="space-y-4"
        >
          <div>
            <label className={LP_LABEL}>Type d’article</label>
            <select
              value={newProd.item_kind}
              onChange={(e) => setNewProd({ ...newProd, item_kind: e.target.value as any })}
              className={LP_SELECT}
            >
              <option value="boutique">Marchandise Boutique (en vente)</option>
              <option value="consumable">Consommable Pressing (usage interne)</option>
            </select>
          </div>

          <div>
            <label className={LP_LABEL}>Photo de l’article (facultatif)</label>
            <input
              ref={stockFileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleUploadProductPhoto(f, 'stock');
                e.target.value = '';
              }}
            />
            <div className="flex items-center gap-3">
              {newProd.image_url && (
                <img
                  src={newProd.image_url}
                  alt="Aperçu"
                  className="w-12 h-12 rounded-md object-cover border border-slate-300"
                />
              )}
              <button
                type="button"
                disabled={uploadingMpImage}
                onClick={() => stockFileRef.current?.click()}
                className={LP_BTN_SECONDARY}
              >
                <Upload className="w-3.5 h-3.5" />
                {uploadingMpImage ? 'Téléversement...' : newProd.image_url ? 'Changer la photo' : 'Ajouter une photo'}
              </button>
            </div>
          </div>

          <div>
            <label className={LP_LABEL}>Nom de l’article *</label>
            <input
              required
              type="text"
              value={newProd.name}
              onChange={(e) => setNewProd({ ...newProd, name: e.target.value })}
              placeholder="Ex : Lessive Pro 20L, Parfum textile, Chemise coton..."
              className={LP_INPUT}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={LP_LABEL}>Catégorie</label>
              <input
                type="text"
                value={newProd.category}
                onChange={(e) => setNewProd({ ...newProd, category: e.target.value })}
                placeholder="Ex : Lessives, Accessoires"
                className={LP_INPUT}
              />
            </div>
            <div>
              <label className={LP_LABEL}>Unité</label>
              <input
                type="text"
                value={newProd.unit_label}
                onChange={(e) => setNewProd({ ...newProd, unit_label: e.target.value })}
                placeholder="bidon, pcs, unité"
                className={LP_INPUT}
              />
            </div>
          </div>
          <LpCurrencySelector variant="compact" />
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={LP_LABEL}>Prix d’achat ({tenant.currency})</label>
              <input
                type="number"
                min={0}
                value={newProd.purchase_price_xof}
                onChange={(e) => setNewProd({ ...newProd, purchase_price_xof: Number(e.target.value) })}
                className={`${LP_INPUT} tabular-nums`}
              />
            </div>
            <div>
              <label className={LP_LABEL}>Prix de vente ({tenant.currency})</label>
              <input
                type="number"
                min={0}
                value={newProd.sale_price_xof}
                onChange={(e) => setNewProd({ ...newProd, sale_price_xof: Number(e.target.value) })}
                className={`${LP_INPUT} tabular-nums`}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={LP_LABEL}>Stock initial</label>
              <input
                type="number"
                min={0}
                value={newProd.stock_qty}
                onChange={(e) => setNewProd({ ...newProd, stock_qty: Number(e.target.value) })}
                className={`${LP_INPUT} tabular-nums`}
              />
            </div>
            <div>
              <label className={LP_LABEL}>Seuil d’alerte</label>
              <input
                type="number"
                min={0}
                value={newProd.alert_threshold}
                onChange={(e) => setNewProd({ ...newProd, alert_threshold: Number(e.target.value) })}
                className={`${LP_INPUT} tabular-nums`}
              />
            </div>
          </div>
          <div className="flex items-center justify-end gap-2 pt-2">
            <button type="button" onClick={() => setProductModalOpen(false)} className={LP_BTN_SECONDARY}>
              Annuler
            </button>
            <button type="submit" disabled={submitting || uploadingMpImage} className={LP_BTN_PRIMARY}>
              {submitting ? 'Enregistrement...' : 'Enregistrer l’article'}
            </button>
          </div>
        </form>
      </LpModal>

      {/* Modale : Mouvement de stock */}
      <LpModal
        open={movementModalOpen}
        onClose={() => setMovementModalOpen(false)}
        title="Enregistrer un mouvement de stock"
        subtitle="Mettez à jour vos quantités suite à un achat, une utilisation ou un inventaire."
        icon={<ArrowUpCircle className="w-5 h-5" />}
        maxWidth="md"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setSubmitting(true);
            setActionError('');
            try {
              await lavaPressingApi.recordStockMovement(movForm);
              setMovForm((prev) => ({ ...prev, quantity: 1, reason: '' }));
              setMovementModalOpen(false);
              flashSuccess('Mouvement de stock validé.');
              await load();
            } catch (err: any) {
              setActionError(err?.message || 'Erreur lors du mouvement de stock.');
            } finally {
              setSubmitting(false);
            }
          }}
          className="space-y-4"
        >
          <div>
            <label className={LP_LABEL}>Article concerné *</label>
            <select
              required
              value={movForm.product_id}
              onChange={(e) => setMovForm({ ...movForm, product_id: e.target.value })}
              className={LP_SELECT}
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} (Stock actuel : {p.stock_qty})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={LP_LABEL}>Type de mouvement</label>
            <select
              value={movForm.movement_type}
              onChange={(e) => setMovForm({ ...movForm, movement_type: e.target.value as any })}
              className={LP_SELECT}
            >
              <option value="in">Entrée / Réapprovisionnement (+)</option>
              <option value="out_internal">Sortie consommation atelier (−)</option>
              <option value="inventory">Inventaire exact (=)</option>
            </select>
          </div>
          <div>
            <label className={LP_LABEL}>Quantité *</label>
            <input
              type="number"
              min={0}
              required
              value={movForm.quantity}
              onChange={(e) => setMovForm({ ...movForm, quantity: Number(e.target.value) })}
              className={`${LP_INPUT} tabular-nums`}
            />
          </div>
          <div>
            <label className={LP_LABEL}>Motif</label>
            <input
              type="text"
              value={movForm.reason}
              onChange={(e) => setMovForm({ ...movForm, reason: e.target.value })}
              placeholder="Ex : livraison fournisseur, usage lavage..."
              className={LP_INPUT}
            />
          </div>
          <div className="flex items-center justify-end gap-2 pt-2">
            <button type="button" onClick={() => setMovementModalOpen(false)} className={LP_BTN_SECONDARY}>
              Annuler
            </button>
            <button type="submit" disabled={submitting} className={LP_BTN_PRIMARY}>
              {submitting ? 'Validation...' : 'Valider le mouvement'}
            </button>
          </div>
        </form>
      </LpModal>

      {/* Modale : Nouveau fournisseur */}
      <LpModal
        open={supplierModalOpen}
        onClose={() => setSupplierModalOpen(false)}
        title="Ajouter un fournisseur"
        subtitle="Enregistrez un partenaire d’approvisionnement."
        icon={<Truck className="w-5 h-5" />}
        maxWidth="md"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setSubmitting(true);
            setActionError('');
            try {
              await lavaPressingApi.createSupplier(newSup);
              setNewSup({ name: '', phone: '', email: '', address: '' });
              setSupplierModalOpen(false);
              flashSuccess('Fournisseur ajouté.');
              await load();
            } catch (err: any) {
              setActionError(err?.message || 'Erreur lors de la création du fournisseur.');
            } finally {
              setSubmitting(false);
            }
          }}
          className="space-y-4"
        >
          <div>
            <label className={LP_LABEL}>Nom du fournisseur *</label>
            <input
              required
              type="text"
              value={newSup.name}
              onChange={(e) => setNewSup({ ...newSup, name: e.target.value })}
              placeholder="Ex : Grossiste Produits Pro"
              className={LP_INPUT}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={LP_LABEL}>Téléphone</label>
              <input
                type="tel"
                value={newSup.phone}
                onChange={(e) => setNewSup({ ...newSup, phone: e.target.value })}
                placeholder="+225..."
                className={LP_INPUT}
              />
            </div>
            <div>
              <label className={LP_LABEL}>E-mail</label>
              <input
                type="email"
                value={newSup.email}
                onChange={(e) => setNewSup({ ...newSup, email: e.target.value })}
                placeholder="contact@..."
                className={LP_INPUT}
              />
            </div>
          </div>
          <div>
            <label className={LP_LABEL}>Adresse</label>
            <input
              type="text"
              value={newSup.address}
              onChange={(e) => setNewSup({ ...newSup, address: e.target.value })}
              placeholder="Commune / quartier"
              className={LP_INPUT}
            />
          </div>
          <div className="flex items-center justify-end gap-2 pt-2">
            <button type="button" onClick={() => setSupplierModalOpen(false)} className={LP_BTN_SECONDARY}>
              Annuler
            </button>
            <button type="submit" disabled={submitting} className={LP_BTN_PRIMARY}>
              {submitting ? 'Enregistrement...' : 'Enregistrer le fournisseur'}
            </button>
          </div>
        </form>
      </LpModal>
    </div>
  );
};
