import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  Boxes,
  CheckCircle2,
  Minus,
  Plus,
  Printer,
  RefreshCw,
  ShoppingBag,
  ShoppingCart,
  Trash2,
  Truck,
} from 'lucide-react';
import { lavaPressingApi } from '../../services/lavaPressingApi';
import { PAYMENT_METHOD_LABELS, formatDateFr, formatFCFA } from './assets';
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

  // Panier POS
  const [cart, setCart] = useState<Array<{ product: LpProduct; qty: number }>>([]);
  const [customerName, setCustomerName] = useState('Client comptoir');
  const [discountXof, setDiscountXof] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [externalRef, setExternalRef] = useState('');
  const [selling, setSelling] = useState(false);
  const [lastReceipt, setLastReceipt] = useState<any>(null);
  const [actionError, setActionError] = useState('');

  // Formulaire produit & mouvement stock
  const [stockTab, setStockTab] = useState<'inventory' | 'movements' | 'suppliers'>('inventory');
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

  const boutiqueProducts = products.filter((p) => p.item_kind === 'boutique' && p.is_active);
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
      <div className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-[#172033]">Boutique & caisse POS</h1>
            <p className="text-sm text-slate-500">
              Vendez vos vêtements et accessoires avec décrémentation automatique du stock et recettes séparées du pressing.
            </p>
          </div>
          <button type="button" onClick={load} className="p-2 rounded-lg border border-slate-200 bg-white self-start">
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {actionError && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700 flex items-center justify-between gap-2">
            <span>{actionError}</span>
            <button type="button" onClick={() => setActionError('')} className="text-red-600 hover:text-red-900 font-bold px-1">
              ×
            </button>
          </div>
        )}

        {lastReceipt && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-800">
              <CheckCircle2 className="w-5 h-5 text-emerald-600" />
              <span>
                Vente {lastReceipt.sale.sale_ref} enregistrée ({formatFCFA(lastReceipt.sale.total_xof, tenant.currency)}) !
              </span>
            </div>
            <button
              type="button"
              onClick={() => printBoutiqueReceipt(tenant, lastReceipt.sale, lastReceipt.items, lastReceipt.receipt_number)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#111827] px-3.5 py-2 text-xs font-semibold text-white"
            >
              <Printer className="w-4 h-4" />
              Imprimer le reçu ({lastReceipt.receipt_number})
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Catalogue produits boutique */}
          <div className="lg:col-span-2 space-y-4">
            {boutiqueProducts.length === 0 ? (
              <div className="rounded-2xl bg-white border border-slate-200 p-10 text-center space-y-2">
                <ShoppingBag className="w-10 h-10 text-slate-300 mx-auto" />
                <div className="text-sm font-bold text-slate-800">Aucun produit boutique enregistré</div>
                <p className="text-xs text-slate-500">
                  Allez dans le menu « Stock » pour ajouter vos articles en vente (chemises, parfums textile, cintres, housses...).
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5">
                {boutiqueProducts.map((p) => {
                  const outOfStock = p.stock_qty <= 0;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      disabled={outOfStock}
                      onClick={() => addToCart(p)}
                      className={`text-left rounded-xl border p-4 bg-white transition ${
                        outOfStock
                          ? 'opacity-50 border-slate-200 cursor-not-allowed'
                          : 'border-slate-200 hover:border-[#F97316] hover:shadow-md'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-[10px] font-mono uppercase text-slate-400">{p.sku}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            p.stock_qty <= p.alert_threshold
                              ? 'bg-red-50 text-red-700'
                              : 'bg-emerald-50 text-emerald-700'
                          }`}
                        >
                          Stock: {p.stock_qty}
                        </span>
                      </div>
                      <div className="mt-2 text-sm font-bold text-slate-900">{p.name}</div>
                      <div className="text-xs text-slate-500">{p.category}</div>
                      <div className="mt-3 text-base font-extrabold text-[#F97316]">
                        {formatFCFA(p.sale_price_xof, tenant.currency)}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Dernières ventes */}
            <div className="rounded-xl bg-white border border-slate-200 overflow-x-auto">
              <div className="px-4 py-3 border-b border-slate-100 text-sm font-bold text-slate-900">
                Historique récent des ventes boutique
              </div>
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-slate-50 text-slate-500 uppercase border-b border-slate-200">
                    <th className="py-2.5 px-4">Réf.</th>
                    <th className="py-2.5 px-4">Client</th>
                    <th className="py-2.5 px-4">Paiement</th>
                    <th className="py-2.5 px-4">Total</th>
                    <th className="py-2.5 px-4">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {sales.slice(0, 15).map((s: any) => (
                    <tr key={s.id}>
                      <td className="py-2.5 px-4 font-mono font-bold">{s.sale_ref}</td>
                      <td className="py-2.5 px-4">{s.customer_name}</td>
                      <td className="py-2.5 px-4">{PAYMENT_METHOD_LABELS[s.payment_method] || s.payment_method}</td>
                      <td className="py-2.5 px-4 font-bold text-emerald-700">{formatFCFA(s.total_xof, tenant.currency)}</td>
                      <td className="py-2.5 px-4 text-slate-500">{formatDateFr(s.created_at, true)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Panier encaissement */}
          <form
            onSubmit={handleCheckout}
            className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4 h-fit sticky top-4 shadow-sm"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2 font-bold text-slate-900">
                <ShoppingCart className="w-5 h-5 text-[#F97316]" />
                <span>Panier ({cart.reduce((s, c) => s + c.qty, 0)})</span>
              </div>
              {cart.length > 0 && (
                <button
                  type="button"
                  onClick={() => setCart([])}
                  className="text-xs text-red-600 hover:underline font-medium"
                >
                  Vider
                </button>
              )}
            </div>

            {cart.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-8">
                Cliquez sur un produit à gauche pour l’ajouter au panier.
              </p>
            ) : (
              <div className="space-y-2.5 max-h-64 overflow-y-auto">
                {cart.map((c) => (
                  <div key={c.product.id} className="flex items-center justify-between gap-2 text-xs border-b border-slate-100 pb-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 truncate">{c.product.name}</div>
                      <div className="text-slate-500">{formatFCFA(c.product.sale_price_xof, tenant.currency)}</div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setCart((prev) =>
                            prev
                              .map((x) => (x.product.id === c.product.id ? { ...x, qty: x.qty - 1 } : x))
                              .filter((x) => x.qty > 0)
                          )
                        }
                        className="p-1 rounded bg-slate-100"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="w-6 text-center font-bold">{c.qty}</span>
                      <button
                        type="button"
                        onClick={() => addToCart(c.product)}
                        className="p-1 rounded bg-slate-100"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setCart((prev) => prev.filter((x) => x.product.id !== c.product.id))}
                        className="p-1 text-red-500"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-2.5 pt-2 border-t border-slate-100 text-xs">
              <input
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Nom du client (facultatif)"
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  min={0}
                  value={discountXof}
                  onChange={(e) => setDiscountXof(Math.max(0, Number(e.target.value)))}
                  placeholder="Remise"
                  className="rounded-lg border border-slate-300 px-3 py-2"
                />
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2.5 py-2 bg-white"
                >
                  {Object.entries(PAYMENT_METHOD_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <input
                type="text"
                value={externalRef}
                onChange={(e) => setExternalRef(e.target.value)}
                placeholder="Référence transaction (Mobile Money...)"
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>

            <div className="flex justify-between text-base font-extrabold text-[#111827] pt-2 border-t border-slate-200">
              <span>Total à encaisser</span>
              <span>{formatFCFA(cartTotal, tenant.currency)}</span>
            </div>

            <button
              type="submit"
              disabled={selling || cart.length === 0}
              className="w-full rounded-xl bg-[#F97316] py-3 text-sm font-bold text-white hover:bg-orange-600 disabled:opacity-50"
            >
              {selling ? 'Validation...' : 'Encaisser la vente'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  // MODE GESTION DES STOCKS (Marchandises boutique + Consommables pressing)
  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#172033]">Gestion des stocks</h1>
          <p className="text-sm text-slate-500">
            Suivez vos articles boutique et consommables pressing (lessives, détachants, cintres, housses, étiquettes).
          </p>
        </div>
        {lowStockProducts.length > 0 && (
          <div className="inline-flex items-center gap-2 rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2 text-xs font-bold text-amber-800">
            <AlertTriangle className="w-4 h-4 text-amber-600" />
            {lowStockProducts.length} article(s) sous le seuil d’alerte
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {[
          { id: 'inventory', label: `Articles & consommables (${products.length})`, icon: Boxes },
          { id: 'movements', label: `Mouvements de stock (${movements.length})`, icon: ArrowUpCircle },
          { id: 'suppliers', label: `Fournisseurs (${suppliers.length})`, icon: Truck },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setStockTab(t.id as any)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold ${
                stockTab === t.id ? 'bg-[#111827] text-white' : 'bg-white border border-slate-200 text-slate-700'
              }`}
            >
              <Icon className="w-4 h-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {stockTab === 'inventory' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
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
              load();
            }}
            className="rounded-xl bg-white border border-slate-200 p-4 space-y-3 h-fit"
          >
            <h3 className="text-sm font-bold text-slate-900">Nouvel article / consommable</h3>
            <select
              value={newProd.item_kind}
              onChange={(e) => setNewProd({ ...newProd, item_kind: e.target.value as any })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white font-semibold"
            >
              <option value="boutique">Marchandise Boutique (en vente)</option>
              <option value="consumable">Consommable Pressing (usage interne)</option>
            </select>
            <input
              required
              type="text"
              value={newProd.name}
              onChange={(e) => setNewProd({ ...newProd, name: e.target.value })}
              placeholder="Nom (ex : Lessive Pro 20L, Chemise coton...)"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={newProd.category}
                onChange={(e) => setNewProd({ ...newProd, category: e.target.value })}
                placeholder="Catégorie"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="text"
                value={newProd.unit_label}
                onChange={(e) => setNewProd({ ...newProd, unit_label: e.target.value })}
                placeholder="Unité (bidon, pcs)"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] text-slate-500 mb-0.5">Prix achat ({tenant.currency})</label>
                <input
                  type="number"
                  min={0}
                  value={newProd.purchase_price_xof}
                  onChange={(e) => setNewProd({ ...newProd, purchase_price_xof: Number(e.target.value) })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-0.5">Prix vente ({tenant.currency})</label>
                <input
                  type="number"
                  min={0}
                  value={newProd.sale_price_xof}
                  onChange={(e) => setNewProd({ ...newProd, sale_price_xof: Number(e.target.value) })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] text-slate-500 mb-0.5">Stock initial</label>
                <input
                  type="number"
                  min={0}
                  value={newProd.stock_qty}
                  onChange={(e) => setNewProd({ ...newProd, stock_qty: Number(e.target.value) })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-0.5">Seuil alerte</label>
                <input
                  type="number"
                  min={0}
                  value={newProd.alert_threshold}
                  onChange={(e) => setNewProd({ ...newProd, alert_threshold: Number(e.target.value) })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>
            <button type="submit" className="w-full rounded-lg bg-[#F97316] py-2 text-xs font-semibold text-white">
              Enregistrer l’article
            </button>
          </form>

          <div className="lg:col-span-2 rounded-xl bg-white border border-slate-200 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase">
                  <th className="py-3 px-4">Article</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4">Achat / Vente</th>
                  <th className="py-3 px-4">Stock</th>
                  <th className="py-3 px-4">Seuil</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {products.map((p) => (
                  <tr key={p.id}>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{p.name}</div>
                      <div className="text-[11px] text-slate-400 font-mono">
                        {p.sku} • {p.category}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          p.item_kind === 'consumable' ? 'bg-slate-100 text-slate-700' : 'bg-blue-50 text-blue-700'
                        }`}
                      >
                        {p.item_kind === 'consumable' ? 'Consommable' : 'Boutique'}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <div>Achat: {formatFCFA(p.purchase_price_xof, tenant.currency)}</div>
                      {p.item_kind === 'boutique' && (
                        <div className="font-bold text-[#F97316]">Vente: {formatFCFA(p.sale_price_xof, tenant.currency)}</div>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`font-bold text-sm ${
                          p.stock_qty <= p.alert_threshold ? 'text-red-600' : 'text-emerald-700'
                        }`}
                      >
                        {p.stock_qty} {p.unit_label}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-500">{p.alert_threshold}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {stockTab === 'movements' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await lavaPressingApi.recordStockMovement(movForm);
              setMovForm((prev) => ({ ...prev, quantity: 1, reason: '' }));
              load();
            }}
            className="rounded-xl bg-white border border-slate-200 p-4 space-y-3 h-fit"
          >
            <h3 className="text-sm font-bold text-slate-900">Enregistrer un mouvement</h3>
            <select
              value={movForm.product_id}
              onChange={(e) => setMovForm({ ...movForm, product_id: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white"
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} (Stock: {p.stock_qty})
                </option>
              ))}
            </select>
            <select
              value={movForm.movement_type}
              onChange={(e) => setMovForm({ ...movForm, movement_type: e.target.value as any })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white"
            >
              <option value="in">Entrée / Réapprovisionnement (+)</option>
              <option value="out_internal">Sortie consommation atelier (-)</option>
              <option value="inventory">Inventaire exact (=)</option>
            </select>
            <input
              type="number"
              min={0}
              required
              value={movForm.quantity}
              onChange={(e) => setMovForm({ ...movForm, quantity: Number(e.target.value) })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="text"
              value={movForm.reason}
              onChange={(e) => setMovForm({ ...movForm, reason: e.target.value })}
              placeholder="Motif (ex : livraison fournisseur, usage lavage...)"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <button type="submit" className="w-full rounded-lg bg-[#111827] py-2 text-xs font-semibold text-white">
              Valider le mouvement
            </button>
          </form>

          <div className="lg:col-span-2 rounded-xl bg-white border border-slate-200 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase">
                  <th className="py-3 px-4">Article</th>
                  <th className="py-3 px-4">Variation</th>
                  <th className="py-3 px-4">Avant → Après</th>
                  <th className="py-3 px-4">Motif / Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {movements.map((m: any) => (
                  <tr key={m.id}>
                    <td className="py-2.5 px-4 font-semibold">{m.product_name}</td>
                    <td className="py-2.5 px-4">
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
                    <td className="py-2.5 px-4">
                      {m.previous_qty} → <strong>{m.new_qty}</strong>
                    </td>
                    <td className="py-2.5 px-4 text-slate-500">
                      {m.reason} • {formatDateFr(m.created_at, true)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {stockTab === 'suppliers' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await lavaPressingApi.createSupplier(newSup);
              setNewSup({ name: '', phone: '', email: '', address: '' });
              load();
            }}
            className="rounded-xl bg-white border border-slate-200 p-4 space-y-3 h-fit"
          >
            <h3 className="text-sm font-bold text-slate-900">Ajouter un fournisseur</h3>
            <input
              required
              type="text"
              value={newSup.name}
              onChange={(e) => setNewSup({ ...newSup, name: e.target.value })}
              placeholder="Nom du fournisseur"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="tel"
              value={newSup.phone}
              onChange={(e) => setNewSup({ ...newSup, phone: e.target.value })}
              placeholder="Téléphone"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="email"
              value={newSup.email}
              onChange={(e) => setNewSup({ ...newSup, email: e.target.value })}
              placeholder="E-mail"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <button type="submit" className="w-full rounded-lg bg-[#F97316] py-2 text-xs font-semibold text-white">
              Enregistrer fournisseur
            </button>
          </form>
          <div className="lg:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3">
            {suppliers.map((s: any) => (
              <div key={s.id} className="rounded-xl bg-white border border-slate-200 p-4 space-y-1 text-xs">
                <div className="text-sm font-bold text-slate-900">{s.name}</div>
                <div className="text-slate-600">{s.phone || '—'}</div>
                <div className="text-slate-500">{s.email || '—'}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
