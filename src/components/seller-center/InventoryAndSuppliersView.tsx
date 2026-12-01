/**
 * Inventaire & Gestion Intelligente des Stocks (100 % connecté D1)
 * - Synchronisation automatique avec les commandes clients (Réservation / Transit / Livraison / Annulation)
 * - Prévision de rupture basée uniquement sur les vraies ventes des 30 derniers jours
 * - Matrice rapide des Variantes (édition directe du stock & prix par variante)
 * - Historique horodaté des mouvements avec traçabilité exacte (Propriétaire / Collaborateur / Client)
 * - Recherche rapide par SKU ou nom + Import / Export Excel/CSV
 */
import React, { useState, useMemo, useRef } from 'react';
import {
  Search,
  Download,
  Upload,
  AlertTriangle,
  ClipboardCheck,
  Package,
  RefreshCw,
  Layers,
  Edit3,
  Plus,
  CheckCircle2,
  Loader2,
} from 'lucide-react';
import { ActionOverflowMenu, EmptySellerState, SellerCard, SellerModal, sellerInputClass } from './SellerUiPrimitives';
import type { ProductVariant, SellerBootstrapData, SellerProduct } from './types';
import {
  SellerCenterAPI,
  exportRowsToExcel,
  formatFcfa,
  parseSpreadsheetFile,
} from '../../services/sellerCenterApi';

interface Props {
  data: SellerBootstrapData;
  isDark: boolean;
  onOpenPublisher?: (product?: SellerProduct | null) => void;
  onRefresh: () => void;
  notify: (msg: string) => void;
}

const MOVEMENT_TYPE_META: Record<string, { label: string; cls: string }> = {
  order_reserved: { label: 'Commande client', cls: 'bg-sky-500/15 text-sky-400 border-sky-500/30' },
  order_shipped: { label: 'Expédition', cls: 'bg-violet-500/15 text-violet-400 border-violet-500/30' },
  order_delivered: { label: 'Livrée', cls: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30' },
  order_cancelled: { label: 'Annulation (restitué)', cls: 'bg-amber-500/15 text-amber-400 border-amber-500/30' },
  order_returned: { label: 'Retour client', cls: 'bg-rose-500/15 text-rose-400 border-rose-500/30' },
  physical_inventory: { label: 'Import / Inventaire', cls: 'bg-indigo-500/15 text-indigo-400 border-indigo-500/30' },
  in: { label: 'Entrée stock', cls: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30' },
  out: { label: 'Sortie stock', cls: 'bg-rose-500/15 text-rose-400 border-rose-500/30' },
};

export const InventoryAndSuppliersView: React.FC<Props> = ({
  data,
  isDark,
  onOpenPublisher,
  onRefresh,
  notify,
}) => {
  const [subTab, setSubTab] = useState<'stocks' | 'variants' | 'movements'>('stocks');
  const [skuSearch, setSkuSearch] = useState('');
  const [stockFilter, setStockFilter] = useState<'all' | 'low' | 'out' | 'healthy'>('all');

  // Modale ajustement stock produit
  const [adjustProd, setAdjustProd] = useState<SellerProduct | null>(null);
  const [adjMode, setAdjMode] = useState<'delta' | 'absolute'>('delta');
  const [adjDelta, setAdjDelta] = useState('10');
  const [adjAbsolute, setAdjAbsolute] = useState('10');
  const [adjBucket, setAdjBucket] = useState<
    'stock_qty' | 'stock_reserved' | 'stock_in_transit' | 'stock_defective' | 'stock_returned'
  >('stock_qty');
  const [adjReason, setAdjReason] = useState('Réapprovisionnement boutique');
  const [savingAdj, setSavingAdj] = useState(false);

  // Modale édition rapide d'une variante (depuis l'onglet Variantes)
  const [editVarTarget, setEditVarTarget] = useState<{
    product: SellerProduct;
    variant: ProductVariant;
  } | null>(null);
  const [varStockInput, setVarStockInput] = useState('0');
  const [varPriceInput, setVarPriceInput] = useState('0');
  const [varSyncTotal, setVarSyncTotal] = useState(true);
  const [varReason, setVarReason] = useState('Ajustement stock variante');
  const [savingVar, setSavingVar] = useState(false);

  const [importingFile, setImportingFile] = useState(false);
  const importRef = useRef<HTMLInputElement>(null);

  // Vraies ventes des 30 derniers jours par produit (pour prévision de rupture réelle — zéro chiffre inventé)
  const realSales30dByProduct = useMemo(() => {
    const cutoff = Date.now() - 30 * 86400 * 1000;
    const map = new Map<string, number>();
    for (const o of data.orders || []) {
      if (['cancelled', 'refunded'].includes(String(o.status || ''))) continue;
      const ts = Date.parse(String(o.created_at || ''));
      if (Number.isFinite(ts) && ts >= cutoff) {
        const pid = String(o.product_id || '');
        map.set(pid, (map.get(pid) || 0) + Math.max(1, Number(o.quantity || 1)));
      }
    }
    return map;
  }, [data.orders]);

  const stockTotals = useMemo(() => {
    const totalAvailable = data.products.reduce((s, p) => s + Number(p.stock_qty || 0), 0);
    const totalReserved = data.products.reduce((s, p) => s + Number(p.stock_reserved || 0), 0);
    const totalTransit = data.products.reduce((s, p) => s + Number(p.stock_in_transit || 0), 0);
    const totalDefective = data.products.reduce((s, p) => s + Number(p.stock_defective || 0), 0);
    const totalReturned = data.products.reduce((s, p) => s + Number(p.stock_returned || 0), 0);
    const grandTotal = totalAvailable + totalReserved + totalTransit;
    const healthyCount = data.products.filter((p) => p.stock_qty > p.low_stock_threshold).length;
    const lowOrOutCount = data.products.filter((p) => p.stock_qty <= p.low_stock_threshold).length;
    const healthPct = data.products.length > 0 ? Math.round((healthyCount / data.products.length) * 100) : 100;
    const stockValue = data.products.reduce(
      (s, p) => s + Number(p.stock_qty || 0) * (Number(p.cost_price || 0) > 0 ? Number(p.cost_price) : p.price_num),
      0
    );
    return {
      grandTotal,
      totalAvailable,
      totalReserved,
      totalTransit,
      totalDefective,
      totalReturned,
      healthPct,
      lowOrOutCount,
      stockValue,
    };
  }, [data.products]);

  const filteredProducts = useMemo(() => {
    const q = skuSearch.trim().toLowerCase();
    return data.products.filter((p) => {
      if (
        q &&
        !(p.sku || '').toLowerCase().includes(q) &&
        !p.title.toLowerCase().includes(q) &&
        !(p.category || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      if (stockFilter === 'out') return p.stock_qty <= 0;
      if (stockFilter === 'low') return p.stock_qty > 0 && p.stock_qty <= p.low_stock_threshold;
      if (stockFilter === 'healthy') return p.stock_qty > p.low_stock_threshold;
      return true;
    });
  }, [data.products, skuSearch, stockFilter]);

  const allVariants = useMemo(() => {
    const q = skuSearch.trim().toLowerCase();
    const list = data.products.flatMap((p) =>
      (p.variants || []).map((v) => ({
        variant: v,
        product: p,
      }))
    );
    if (!q) return list;
    return list.filter(({ product, variant }) =>
      `${product.title} ${product.sku} ${variant.label} ${variant.color || ''} ${variant.size || ''} ${variant.capacity || ''} ${variant.sku || ''}`
        .toLowerCase()
        .includes(q)
    );
  }, [data.products, skuSearch]);

  const handleQuickSkuSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const code = skuSearch.trim().toLowerCase();
    if (!code) return;
    const exact = data.products.find(
      (p) => (p.sku || '').toLowerCase() === code || p.title.toLowerCase() === code
    );
    if (exact) {
      openAdjustModal(exact);
      notify(`Produit trouvé : ${exact.title} (Stock disponible : ${exact.stock_qty})`);
    } else if (filteredProducts.length === 1) {
      openAdjustModal(filteredProducts[0]);
    } else if (filteredProducts.length === 0) {
      notify(`Aucun produit trouvé pour « ${skuSearch} ».`);
    }
  };

  const openAdjustModal = (p: SellerProduct) => {
    setAdjustProd(p);
    setAdjMode('delta');
    setAdjDelta('10');
    setAdjAbsolute(String(p.stock_qty));
    setAdjBucket('stock_qty');
    setAdjReason('Réapprovisionnement / Inventaire');
  };

  const handleAdjustStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustProd) return;
    setSavingAdj(true);
    try {
      const payload =
        adjMode === 'absolute'
          ? {
              product_id: adjustProd.id,
              bucket: adjBucket,
              absolute: Math.max(0, parseInt(adjAbsolute, 10) || 0),
              movement_type: 'physical_inventory',
              reason: adjReason.trim() || 'Inventaire physique',
            }
          : {
              product_id: adjustProd.id,
              bucket: adjBucket,
              qty_delta: parseInt(adjDelta, 10) || 0,
              movement_type: (parseInt(adjDelta, 10) || 0) >= 0 ? 'in' : 'out',
              reason: adjReason.trim() || 'Ajustement stock',
            };
      const res = await SellerCenterAPI.adjustStock(payload);
      window.dispatchEvent(new Event('studycloud_products_updated'));
      notify(`Stock de « ${adjustProd.title} » mis à jour → ${res.next_stock} u.`);
      setAdjustProd(null);
      onRefresh();
    } catch (err: any) {
      notify(err?.message || 'Erreur lors de la mise à jour du stock.');
    } finally {
      setSavingAdj(false);
    }
  };

  const openEditVariantModal = (product: SellerProduct, variant: ProductVariant) => {
    setEditVarTarget({ product, variant });
    setVarStockInput(String(variant.stock ?? 0));
    setVarPriceInput(String(variant.price || product.price_num || 0));
    setVarSyncTotal(true);
    setVarReason(`Mise à jour variante ${variant.label || ''}`.trim());
  };

  const handleSaveVariantStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editVarTarget) return;
    setSavingVar(true);
    try {
      const res = await SellerCenterAPI.adjustVariantStock({
        product_id: editVarTarget.product.id,
        variant_id: editVarTarget.variant.id,
        stock: Math.max(0, parseInt(varStockInput, 10) || 0),
        price: Math.max(1, Math.round(Number(varPriceInput) || editVarTarget.product.price_num || 1)),
        sync_total_stock: varSyncTotal,
        reason: varReason.trim() || 'Ajustement variante',
      });
      window.dispatchEvent(new Event('studycloud_products_updated'));
      notify(
        `Variante « ${editVarTarget.variant.label} » enregistrée (Stock produit : ${res.total_stock} u.) !`
      );
      setEditVarTarget(null);
      onRefresh();
    } catch (err: any) {
      notify(err?.message || 'Impossible de modifier cette variante.');
    } finally {
      setSavingVar(false);
    }
  };

  const handleImportSpreadsheet = async (file: File | null) => {
    if (!file) return;
    setImportingFile(true);
    try {
      const rows = await parseSpreadsheetFile(file);
      let updated = 0;
      for (const r of rows.slice(0, 100)) {
        const skuVal = String(r.SKU || r.sku || '').trim().toLowerCase();
        const stockVal = Number(r.Disponible ?? r.Stock ?? r.stock ?? r.Quantité ?? NaN);
        if (!skuVal || !Number.isFinite(stockVal)) continue;
        const prod = data.products.find((p) => (p.sku || '').toLowerCase() === skuVal);
        if (prod) {
          await SellerCenterAPI.adjustStock({
            product_id: prod.id,
            absolute: Math.max(0, Math.round(stockVal)),
            movement_type: 'physical_inventory',
            reason: `Import Excel/CSV (${file.name})`,
          });
          updated++;
        }
      }
      window.dispatchEvent(new Event('studycloud_products_updated'));
      notify(
        updated > 0
          ? `Import terminé : ${updated} stock(s) mis à jour depuis ${file.name}.`
          : `Aucun SKU correspondant trouvé dans ${file.name}. Exportez d’abord le modèle Excel pour voir le format.`
      );
      onRefresh();
    } catch (e: any) {
      notify(e?.message || 'Erreur lors de la lecture du fichier Excel/CSV.');
    } finally {
      setImportingFile(false);
      if (importRef.current) importRef.current.value = '';
    }
  };

  const handleExportInventory = () => {
    exportRowsToExcel(
      data.products.map((p) => ({
        SKU: p.sku,
        Nom: p.title,
        Catégorie: p.category,
        Disponible: p.stock_qty,
        Réservé: p.stock_reserved,
        EnTransit: p.stock_in_transit,
        Défectueux: p.stock_defective,
        Retourné: p.stock_returned,
        SeuilAlerte: p.low_stock_threshold,
      })),
      'studycloud_inventaire_stocks.xlsx',
      'Inventaire'
    );
    notify('Inventaire exporté en Excel (.xlsx) !');
  };

  return (
    <div className="space-y-4 animate-fadeIn">
      {/* En-tête + Import / Export Excel */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <h2 className="text-base sm:text-lg font-black">Inventaire, Stocks & Variantes</h2>
          <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Stock synchronisé automatiquement avec vos commandes clients, matrice rapide des variantes et journal des mouvements
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            disabled={importingFile}
            onClick={() => importRef.current?.click()}
            className="px-3 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-400 text-xs font-extrabold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {importingFile ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
            <span>{importingFile ? 'Import...' : 'Importer Excel/CSV'}</span>
          </button>
          <button
            type="button"
            onClick={handleExportInventory}
            className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
              isDark ? 'bg-[#151a27] border-[#252e44] hover:border-orange-500/40' : 'bg-white border-slate-200 hover:border-orange-400'
            }`}
          >
            <Download className="w-3.5 h-3.5 text-orange-400" />
            <span>Exporter Excel</span>
          </button>
          <input
            ref={importRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            className="hidden"
            onChange={(e) => handleImportSpreadsheet(e.target.files?.[0] || null)}
          />
        </div>
      </div>

      {/* Santé du stock + 6 Compteurs réels */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
        <SellerCard isDark={isDark} className="col-span-2 sm:col-span-2 lg:col-span-1 p-3.5 border-emerald-500/35">
          <div className="text-[10.5px] opacity-65">Santé Stock</div>
          <div className="text-2xl font-black text-emerald-400 mt-1">{stockTotals.healthPct}%</div>
          <div className="text-[10px] opacity-60 truncate">Val. {formatFcfa(stockTotals.stockValue)}</div>
        </SellerCard>
        {[
          { l: 'Stock total', v: stockTotals.grandTotal, c: 'text-white' },
          { l: 'Disponible', v: stockTotals.totalAvailable, c: 'text-emerald-400' },
          { l: 'Réservé cmd', v: stockTotals.totalReserved, c: 'text-sky-400' },
          { l: 'En transit', v: stockTotals.totalTransit, c: 'text-violet-400' },
          { l: 'Défectueux', v: stockTotals.totalDefective, c: 'text-rose-400' },
          { l: 'Retourné', v: stockTotals.totalReturned, c: 'text-amber-400' },
        ].map((k, i) => (
          <SellerCard key={i} isDark={isDark} className="p-3.5">
            <div className="text-[10.5px] opacity-65">{k.l}</div>
            <div className={`text-xl font-black mt-1 ${isDark ? k.c : 'text-slate-900'}`}>{k.v}</div>
          </SellerCard>
        ))}
      </div>

      {/* Onglets (3 onglets propres) + Barre de recherche rapide SKU / Nom */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-2.5">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {[
            { id: 'stocks', label: `Stocks & Prévisions (${data.products.length})` },
            { id: 'variants', label: `Variantes (${allVariants.length})` },
            { id: 'movements', label: `Mouvements (${data.stockMovements.length})` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id as any)}
              className={`px-3 py-1.5 rounded-xl text-xs font-extrabold whitespace-nowrap cursor-pointer transition ${
                subTab === t.id
                  ? 'bg-orange-500 text-white shadow-sm shadow-orange-500/25'
                  : isDark
                  ? 'bg-[#161b29] text-slate-400 hover:text-white'
                  : 'bg-white text-slate-600 border border-slate-200 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <form onSubmit={handleQuickSkuSubmit} className="flex items-center gap-1.5">
          <div className="relative flex-1 md:w-72">
            <Search className="w-3.5 h-3.5 text-orange-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={skuSearch}
              onChange={(e) => setSkuSearch(e.target.value)}
              placeholder="Recherche rapide par SKU ou nom..."
              className={`${sellerInputClass(isDark)} pl-9`}
            />
          </div>
          {skuSearch && (
            <button
              type="button"
              onClick={() => setSkuSearch('')}
              className="px-2.5 py-2 rounded-xl bg-white/10 text-xs font-bold cursor-pointer"
            >
              Effacer
            </button>
          )}
        </form>
      </div>

      {/* ONGLET 1 : STOCKS & PRÉVISIONS RÉELLES */}
      {subTab === 'stocks' && (
        <div className="space-y-3">
          {/* Mini filtres état du stock */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 text-[11px] font-bold">
            {[
              { id: 'all', label: `Tous (${data.products.length})` },
              { id: 'low', label: `Stock faible (${data.products.filter((p) => p.stock_qty > 0 && p.stock_qty <= p.low_stock_threshold).length})` },
              { id: 'out', label: `En rupture (${data.products.filter((p) => p.stock_qty <= 0).length})` },
              { id: 'healthy', label: `Stock sain (${data.products.filter((p) => p.stock_qty > p.low_stock_threshold).length})` },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setStockFilter(f.id as any)}
                className={`px-2.5 py-1 rounded-lg whitespace-nowrap cursor-pointer transition ${
                  stockFilter === f.id
                    ? 'bg-orange-500/20 text-orange-400 border border-orange-500/40'
                    : isDark
                    ? 'bg-white/5 text-slate-400 hover:text-white'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {filteredProducts.length === 0 ? (
            <EmptySellerState
              icon={<Package className="w-6 h-6" />}
              title="Aucun produit trouvé"
              description="Ajoutez un produit depuis Mes produits ou modifiez votre filtre de recherche."
              actionLabel={onOpenPublisher ? 'Publier un produit' : undefined}
              onAction={onOpenPublisher ? () => onOpenPublisher(null) : undefined}
              isDark={isDark}
            />
          ) : (
            <div className="space-y-2.5">
              {filteredProducts.map((p) => {
                const sold30d = realSales30dByProduct.get(p.id) || 0;
                const dailyVelocity = sold30d > 0 ? sold30d / 30 : 0;
                const daysLeft = dailyVelocity > 0 ? Math.floor(p.stock_qty / dailyVelocity) : null;
                const needsRestock = p.stock_qty <= p.low_stock_threshold;
                const suggestedQty = needsRestock
                  ? Math.max(p.low_stock_threshold * 2 - p.stock_qty, dailyVelocity > 0 ? Math.ceil(dailyVelocity * 30) - p.stock_qty : 10)
                  : 0;

                return (
                  <SellerCard key={p.id} isDark={isDark} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {p.imageUrl ? (
                        <img src={p.imageUrl} alt="" className="w-12 h-12 rounded-xl object-cover shrink-0 border border-white/10" />
                      ) : (
                        <div className="w-12 h-12 rounded-xl bg-orange-500/15 text-orange-400 flex items-center justify-center shrink-0">
                          <Package className="w-5 h-5" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-black truncate flex items-center gap-2">
                          <span className="truncate">{p.title}</span>
                          {p.variants.length > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-400 text-[9.5px] font-bold shrink-0">
                              {p.variants.length} var.
                            </span>
                          )}
                        </div>
                        <div className="text-[10.5px] opacity-75 font-mono flex flex-wrap gap-x-2 gap-y-0.5 mt-0.5">
                          <span>SKU: {p.sku}</span>
                          <span>
                            • Dispo:{' '}
                            <strong
                              className={
                                p.stock_qty <= 0
                                  ? 'text-rose-400'
                                  : p.stock_qty <= p.low_stock_threshold
                                  ? 'text-amber-400'
                                  : 'text-emerald-400'
                              }
                            >
                              {p.stock_qty}
                            </strong>
                          </span>
                          <span>• Réservé: {p.stock_reserved}</span>
                          <span>• Transit: {p.stock_in_transit}</span>
                          {p.stock_returned > 0 && <span className="text-amber-400">• Retour: {p.stock_returned}</span>}
                        </div>
                        <div className="text-[10.5px] mt-1 flex items-center gap-2 flex-wrap">
                          {p.stock_qty <= 0 ? (
                            <span className="px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-400 font-black text-[10px]">
                              Rupture de stock (achats bloqués sur StudyMarket)
                            </span>
                          ) : daysLeft !== null ? (
                            <span className={daysLeft <= 7 ? 'text-rose-400 font-bold' : 'opacity-70'}>
                              Rythme réel ({sold30d} vendu(s) / 30j) → rupture estimée dans ~{daysLeft} jour(s)
                            </span>
                          ) : (
                            <span className="opacity-60">Prévision rupture : pas encore assez de ventes sur 30j</span>
                          )}
                          {needsRestock && suggestedQty > 0 && (
                            <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-400 font-bold text-[10px] inline-flex items-center gap-1">
                              <AlertTriangle className="w-3 h-3" /> Réappro conseillé : +{suggestedQty} u.
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => openAdjustModal(p)}
                        className="px-3 py-1.5 rounded-xl bg-orange-500/15 hover:bg-orange-500/25 border border-orange-500/30 text-orange-400 text-xs font-extrabold cursor-pointer"
                      >
                        Ajuster stock
                      </button>
                      {onOpenPublisher && (
                        <ActionOverflowMenu
                          isDark={isDark}
                          actions={[
                            { label: 'Ajuster le stock', icon: <RefreshCw className="w-3.5 h-3.5 text-orange-400" />, onClick: () => openAdjustModal(p) },
                            { label: 'Éditer la fiche / variantes', icon: <Edit3 className="w-3.5 h-3.5 text-sky-400" />, onClick: () => onOpenPublisher(p) },
                          ]}
                        />
                      )}
                    </div>
                  </SellerCard>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ONGLET 2 : MATRICE RAPIDE DES VARIANTES (remplace l'ancien menu Catalogue & variantes) */}
      {subTab === 'variants' && (
        <SellerCard isDark={isDark} className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-black flex items-center gap-1.5">
                <Layers className="w-4 h-4 text-orange-400" />
                <span>Matrice rapide des variantes ({allVariants.length})</span>
              </h3>
              <p className="text-[11px] opacity-65">
                Ajustez le stock et le prix de n’importe quelle déclinaison (couleur, taille, capacité) en 1 clic — synchronisé en direct avec le stock produit.
              </p>
            </div>
            {onOpenPublisher && (
              <button
                type="button"
                onClick={() => onOpenPublisher(null)}
                className="px-3 py-1.5 rounded-xl bg-orange-500 hover:bg-orange-400 text-white text-xs font-extrabold flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Nouveau produit à variantes</span>
              </button>
            )}
          </div>

          {allVariants.length === 0 ? (
            <div className="py-10 text-center space-y-2 text-xs opacity-70">
              <Layers className="w-8 h-8 mx-auto text-orange-400/60" />
              <div className="font-bold">Aucune variante configurée pour le moment</div>
              <p className="max-w-md mx-auto">
                Ouvrez n’importe quel article dans <strong>Mes produits</strong> (onglet <em>4. Variantes</em>) pour ajouter ses couleurs, tailles ou capacités.
              </p>
            </div>
          ) : (
            <>
              {/* Table Desktop */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-white/10 text-[10px] uppercase opacity-60">
                      <th className="py-2 pr-3">Produit</th>
                      <th className="py-2 pr-3">Variante</th>
                      <th className="py-2 pr-3">SKU</th>
                      <th className="py-2 pr-3">Prix</th>
                      <th className="py-2 pr-3">Stock</th>
                      <th className="py-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {allVariants.map(({ product, variant }, idx) => (
                      <tr key={`${product.id}-${variant.id}-${idx}`} className="hover:bg-white/[0.02]">
                        <td className="py-2.5 pr-3 font-bold max-w-[220px] truncate">{product.title}</td>
                        <td className="py-2.5 pr-3">
                          {[variant.label, variant.color, variant.size, variant.capacity].filter(Boolean).join(' • ')}
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-orange-400">{variant.sku || product.sku}</td>
                        <td className="py-2.5 pr-3 font-bold">{formatFcfa(Number(variant.price || product.price_num))}</td>
                        <td className="py-2.5 pr-3">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                              Number(variant.stock) <= 0
                                ? 'bg-rose-500/20 text-rose-400'
                                : Number(variant.stock) <= 3
                                ? 'bg-amber-500/20 text-amber-400'
                                : 'bg-emerald-500/20 text-emerald-400'
                            }`}
                          >
                            {variant.stock} u.
                          </span>
                        </td>
                        <td className="py-2.5 text-right">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => openEditVariantModal(product, variant)}
                              className="px-2.5 py-1 rounded-lg bg-orange-500/15 hover:bg-orange-500/25 text-orange-400 font-extrabold cursor-pointer"
                            >
                              Ajuster
                            </button>
                            {onOpenPublisher && (
                              <button
                                type="button"
                                onClick={() => onOpenPublisher(product)}
                                className="text-sky-400 font-bold hover:underline cursor-pointer"
                              >
                                Fiche
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Cartes Mobile */}
              <div className="grid grid-cols-1 gap-2.5 md:hidden">
                {allVariants.map(({ product, variant }, idx) => (
                  <div key={`${product.id}-${variant.id}-m-${idx}`} className="p-3 rounded-xl bg-white/5 border border-white/10 space-y-2 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-black truncate">{product.title}</div>
                        <div className="text-[11px] text-orange-400 font-bold">
                          {[variant.label, variant.color, variant.size, variant.capacity].filter(Boolean).join(' • ')}
                        </div>
                        <div className="text-[10px] font-mono opacity-60">{variant.sku || product.sku}</div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-black shrink-0 ${
                          Number(variant.stock) <= 0 ? 'bg-rose-500/20 text-rose-400' : 'bg-emerald-500/20 text-emerald-400'
                        }`}
                      >
                        {variant.stock} u.
                      </span>
                    </div>
                    <div className="flex items-center justify-between pt-1.5 border-t border-white/10">
                      <span className="font-black">{formatFcfa(Number(variant.price || product.price_num))}</span>
                      <button
                        type="button"
                        onClick={() => openEditVariantModal(product, variant)}
                        className="px-3 py-1 rounded-lg bg-orange-500 text-white text-[11px] font-extrabold cursor-pointer"
                      >
                        Ajuster stock / prix
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </SellerCard>
      )}

      {/* ONGLET 3 : HISTORIQUE DES MOUVEMENTS (AVEC AUTEUR RÉEL) */}
      {subTab === 'movements' && (
        <SellerCard isDark={isDark} className="p-4 space-y-2.5">
          <h3 className="text-xs font-black flex items-center gap-1.5">
            <ClipboardCheck className="w-4 h-4 text-orange-400" /> Historique complet des mouvements de stock
          </h3>
          {data.stockMovements.length === 0 ? (
            <div className="text-xs opacity-60 py-8 text-center">
              Aucun mouvement enregistré pour le moment. Chaque commande client, annulation ou ajustement manuel apparaîtra ici automatiquement.
            </div>
          ) : (
            <div className="space-y-2">
              {data.stockMovements.map((m) => {
                const badge = MOVEMENT_TYPE_META[m.movement_type] || {
                  label: m.movement_type || 'Mouvement',
                  cls: 'bg-white/10 text-slate-300 border-white/15',
                };
                return (
                  <div
                    key={m.id}
                    className="p-3 rounded-xl bg-white/5 border border-white/5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-black truncate">{m.product_title}</span>
                        <span className={`px-2 py-0.5 rounded-full text-[9.5px] font-black border ${badge.cls}`}>
                          {badge.label}
                        </span>
                      </div>
                      <div className="text-[10.5px] opacity-70">
                        {m.reason}
                        {m.actor_name ? ` • Par : ${m.actor_name}` : ''} • {new Date(m.created_at).toLocaleString('fr-FR')}
                      </div>
                    </div>
                    <div className="text-right shrink-0 font-mono">
                      <span
                        className={`font-black text-sm ${
                          m.qty_delta > 0 ? 'text-emerald-400' : m.qty_delta < 0 ? 'text-rose-400' : 'text-sky-400'
                        }`}
                      >
                        {m.qty_delta > 0 ? `+${m.qty_delta}` : m.qty_delta}
                      </span>
                      <div className="text-[10px] opacity-60">Stock après : {m.stock_after} u.</div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </SellerCard>
      )}

      {/* Modale Ajustement Stock Produit */}
      <SellerModal
        open={Boolean(adjustProd)}
        onClose={() => setAdjustProd(null)}
        title={`Ajuster le stock : ${adjustProd?.title || ''}`}
        subtitle={adjustProd ? `Stock disponible actuel : ${adjustProd.stock_qty} u. • SKU : ${adjustProd.sku}` : undefined}
        isDark={isDark}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleAdjustStock} className="space-y-3 text-xs">
          <div>
            <label className="block font-bold mb-1">Catégorie de stock</label>
            <select value={adjBucket} onChange={(e) => setAdjBucket(e.target.value as any)} className={sellerInputClass(isDark)}>
              <option value="stock_qty">Stock disponible (vendable sur StudyMarket)</option>
              <option value="stock_reserved">Stock réservé commandes</option>
              <option value="stock_in_transit">Stock en transit</option>
              <option value="stock_defective">Stock défectueux</option>
              <option value="stock_returned">Stock retourné</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setAdjMode('delta')}
              className={`py-2 rounded-xl font-extrabold cursor-pointer border ${
                adjMode === 'delta'
                  ? 'bg-orange-500 text-white border-transparent'
                  : 'bg-white/5 border-white/10 opacity-75'
              }`}
            >
              Ajouter / Retirer (+/-)
            </button>
            <button
              type="button"
              onClick={() => setAdjMode('absolute')}
              className={`py-2 rounded-xl font-extrabold cursor-pointer border ${
                adjMode === 'absolute'
                  ? 'bg-orange-500 text-white border-transparent'
                  : 'bg-white/5 border-white/10 opacity-75'
              }`}
            >
              Définir stock exact (=)
            </button>
          </div>
          {adjMode === 'delta' ? (
            <div>
              <label className="block font-bold mb-1">Quantité à ajouter (+) ou retirer (-)</label>
              <input
                type="number"
                required
                value={adjDelta}
                onChange={(e) => setAdjDelta(e.target.value)}
                className={sellerInputClass(isDark)}
              />
            </div>
          ) : (
            <div>
              <label className="block font-bold mb-1">Nouvelle quantité exacte en stock</label>
              <input
                type="number"
                min={0}
                required
                value={adjAbsolute}
                onChange={(e) => setAdjAbsolute(e.target.value)}
                className={sellerInputClass(isDark)}
              />
            </div>
          )}
          <div>
            <label className="block font-bold mb-1">Motif de l’ajustement *</label>
            <input
              type="text"
              required
              value={adjReason}
              onChange={(e) => setAdjReason(e.target.value)}
              placeholder="Ex: Réapprovisionnement, inventaire physique, casse..."
              className={sellerInputClass(isDark)}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setAdjustProd(null)} className="px-3.5 py-2 rounded-xl border border-white/15 font-bold cursor-pointer">
              Annuler
            </button>
            <button
              type="submit"
              disabled={savingAdj}
              className="px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-white font-extrabold cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
            >
              {savingAdj ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
              <span>Valider</span>
            </button>
          </div>
        </form>
      </SellerModal>

      {/* Modale Édition Rapide d'une Variante */}
      <SellerModal
        open={Boolean(editVarTarget)}
        onClose={() => setEditVarTarget(null)}
        title={`Variante : ${editVarTarget?.variant.label || ''}`}
        subtitle={editVarTarget ? `${editVarTarget.product.title} • SKU ${editVarTarget.variant.sku || editVarTarget.product.sku}` : undefined}
        isDark={isDark}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleSaveVariantStock} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-bold mb-1">Stock variante *</label>
              <input
                type="number"
                min={0}
                required
                value={varStockInput}
                onChange={(e) => setVarStockInput(e.target.value)}
                className={sellerInputClass(isDark)}
              />
            </div>
            <div>
              <label className="block font-bold mb-1">Prix variante ({editVarTarget?.product.currency || 'FCFA'}) *</label>
              <input
                type="number"
                min={1}
                required
                value={varPriceInput}
                onChange={(e) => setVarPriceInput(e.target.value)}
                className={sellerInputClass(isDark)}
              />
            </div>
          </div>
          <label className="flex items-center gap-2 cursor-pointer p-2.5 rounded-xl bg-white/5 border border-white/10">
            <input
              type="checkbox"
              checked={varSyncTotal}
              onChange={(e) => setVarSyncTotal(e.target.checked)}
              className="accent-orange-500"
            />
            <span>Recalculer automatiquement le stock total du produit à partir des variantes</span>
          </label>
          <div>
            <label className="block font-bold mb-1">Motif</label>
            <input
              type="text"
              value={varReason}
              onChange={(e) => setVarReason(e.target.value)}
              className={sellerInputClass(isDark)}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setEditVarTarget(null)} className="px-3.5 py-2 rounded-xl border border-white/15 font-bold cursor-pointer">
              Annuler
            </button>
            <button
              type="submit"
              disabled={savingVar}
              className="px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-white font-extrabold cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
            >
              {savingVar ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
              <span>Enregistrer</span>
            </button>
          </div>
        </form>
      </SellerModal>
    </div>
  );
};
