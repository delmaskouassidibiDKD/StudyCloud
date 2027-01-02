import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  Boxes,
  History,
  Minus,
  Plus,
  Printer,
  RefreshCw,
  Search,
  ShoppingBag,
  ShoppingCart,
  Trash2,
  Truck,
} from 'lucide-react';
import { lavaPressingApi } from '../../services/lavaPressingApi';
import { PAYMENT_METHOD_LABELS, formatDateFr, formatFCFA } from './assets';
import { LpModal } from './LpModal';
import {
  LP_BTN_DARK,
  LP_BTN_PRIMARY,
  LP_BTN_SECONDARY,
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
}

export const BoutiqueStockPanel: React.FC<BoutiqueStockPanelProps> = ({ tenant, mode }) => {
  const [products, setProducts] = useState<LpProduct[]>([]);
  const [sales, setSales] = useState<any[]>([]);
  const [movements, setMovements] = useState<any[]>([]);
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Onglet Boutique (POS vs Historique)
  const [boutiqueTab, setBoutiqueTab] = useState<'pos' | 'history'>('pos');
  const [posSearch, setPosSearch] = useState('');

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
    setSuccessMsg(msg);
    window.setTimeout(() => setSuccessMsg(''), 2800);
  };

  const boutiqueProducts = useMemo(() => {
    const q = posSearch.trim().toLowerCase();
    return products.filter((p) => {
      if (p.item_kind !== 'boutique' || !p.is_active) return false;
      if (q && !p.name.toLowerCase().includes(q) && !(p.sku || '').toLowerCase().includes(q)) return false;
      return true;
    });
  }, [products, posSearch]);

  const filteredStock = useMemo(() => {
    const q = stockSearch.trim().toLowerCase();
    return products.filter((p) => {
      if (stockKindFilter !== 'all' && p.item_kind !== stockKindFilter) return false;
      if (q && !p.name.toLowerCase().includes(q) && !(p.sku || '').toLowerCase().includes(q)) return false;
      return true;
    });
  }, [products, stockSearch, stockKindFilter]);

  const lowStockProducts = products.filter((p) => p.is_active && p.stock_qty <= p.alert_threshold);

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

  if (mode === 'boutique') {
    return (
      <div className="space-y-6">
        <LpPageHeader
          title="Boutique & caisse POS"
          subtitle="Vendez vos articles et accessoires avec décrémentation automatique du stock et recettes séparées du pressing."
          actions={
            <button
              type="button"
              onClick={load}
              className="p-2.5 rounded-md border border-slate-300 bg-white text-slate-600 hover:bg-slate-50 transition-colors"
              title="Actualiser"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          }
        />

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
            { id: 'pos', label: 'Caisse POS', count: boutiqueProducts.length, icon: ShoppingCart },
            { id: 'history', label: 'Historique des ventes', count: sales.length, icon: History },
          ]}
        />

        {boutiqueTab === 'pos' ? (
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

              {boutiqueProducts.length === 0 ? (
                <div className={LP_CARD}>
                  <LpEmptyState
                    icon={<ShoppingBag className="w-5 h-5" />}
                    title="Aucun produit boutique disponible"
                    description="Ajoutez vos articles en vente dans le menu « Stocks » (chemises, parfums textile, cintres, housses...)."
                  />
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5">
                  {boutiqueProducts.map((p) => {
                    const outOfStock = p.stock_qty <= 0;
                    const inCart = cart.find((c) => c.product.id === p.id)?.qty || 0;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        disabled={outOfStock}
                        onClick={() => addToCart(p)}
                        className={`text-left rounded-md border p-4 bg-white transition-all relative ${
                          outOfStock
                            ? 'opacity-50 border-slate-300 cursor-not-allowed'
                            : inCart > 0
                            ? 'border-[#EA580C] ring-2 ring-orange-500/15 shadow-xs'
                            : 'border-slate-300 hover:border-[#EA580C]/60 hover:shadow-sm'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-[11px] font-mono text-slate-400 truncate">{p.sku || 'ARTICLE'}</span>
                          <span
                            className={`rounded-md px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
                              p.stock_qty <= p.alert_threshold
                                ? 'bg-red-50 text-red-700'
                                : 'bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            {p.stock_qty} en stock
                          </span>
                        </div>
                        <div className="mt-2.5 text-sm font-bold text-slate-900 leading-snug">{p.name}</div>
                        <div className="text-xs text-slate-500 mt-0.5">{p.category}</div>
                        <div className="mt-3.5 flex items-center justify-between">
                          <span className="text-base font-extrabold text-[#EA580C] tabular-nums">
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
        ) : (
          <div className={`${LP_CARD} overflow-hidden`}>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50/80 border-b border-slate-300 text-slate-500 font-semibold">
                    <th className="py-3 px-5">Référence</th>
                    <th className="py-3 px-5">Client</th>
                    <th className="py-3 px-5">Mode de paiement</th>
                    <th className="py-3 px-5 text-right">Montant encaissé</th>
                    <th className="py-3 px-5 text-right">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {sales.length === 0 ? (
                    <tr>
                      <td colSpan={5}>
                        <LpEmptyState
                          icon={<History className="w-5 h-5" />}
                          title="Aucune vente enregistrée"
                          description="Les ventes encaissées depuis la caisse POS apparaîtront ici."
                        />
                      </td>
                    </tr>
                  ) : (
                    sales.slice(0, 40).map((s: any) => (
                      <tr key={s.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3.5 px-5 font-mono font-bold text-slate-900">{s.sale_ref}</td>
                        <td className="py-3.5 px-5 text-slate-700 font-medium">{s.customer_name}</td>
                        <td className="py-3.5 px-5 text-slate-600">
                          {PAYMENT_METHOD_LABELS[s.payment_method] || s.payment_method}
                        </td>
                        <td className="py-3.5 px-5 text-right font-bold text-emerald-700 tabular-nums">
                          {formatFCFA(s.total_xof, tenant.currency)}
                        </td>
                        <td className="py-3.5 px-5 text-right text-slate-500 tabular-nums">
                          {formatDateFr(s.created_at, true)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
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
                        <div className="font-semibold text-sm text-slate-900">{p.name}</div>
                        <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                          {p.sku || '—'} · {p.category}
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
            <button type="submit" disabled={submitting} className={LP_BTN_PRIMARY}>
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
