/**
 * Inventaire & Gestion Intelligente des Stocks (Pages 21–22)
 * + Multi-Entrepôts, Transferts de Stock (Page 42), Scanner Code-barres/QR,
 *   Prévision de Rupture & Smart Restock (Page 42), Import/Export Excel/CSV
 * + Supplier Manager : Fournisseurs, Commandes Fournisseurs & Factures d'achat (Page 41)
 */
import React, { useState, useMemo, useRef } from 'react';
import {
  Warehouse,
  ArrowLeftRight,
  ScanBarcode,
  Plus,
  Download,
  Upload,
  AlertTriangle,
  Truck,
  ClipboardCheck,
  Building2,
  Package,
  RefreshCw,
} from 'lucide-react';
import { ActionOverflowMenu, SellerCard, SellerModal, sellerInputClass } from './SellerUiPrimitives';
import type { SellerBootstrapData, SellerProduct } from './types';
import {
  SellerCenterAPI,
  exportRowsToExcel,
  formatFcfa,
  parseSpreadsheetFile,
} from '../../services/sellerCenterApi';

interface Props {
  data: SellerBootstrapData;
  isDark: boolean;
  onRefresh: () => void;
  notify: (msg: string) => void;
}

export const InventoryAndSuppliersView: React.FC<Props> = ({ data, isDark, onRefresh, notify }) => {
  const [subTab, setSubTab] = useState<'stocks' | 'warehouses' | 'movements' | 'suppliers'>('stocks');
  const [scanInput, setScanInput] = useState('');
  const [adjustProd, setAdjustProd] = useState<SellerProduct | null>(null);
  const [adjDelta, setAdjDelta] = useState('10');
  const [adjBucket, setAdjBucket] = useState<'stock_qty' | 'stock_reserved' | 'stock_in_transit' | 'stock_defective' | 'stock_returned'>('stock_qty');
  const [adjReason, setAdjReason] = useState('Réapprovisionnement fournisseur');

  // Transfert entre entrepôts
  const [transferModal, setTransferModal] = useState(false);
  const [trProdId, setTrProdId] = useState(data.products[0]?.id || '');
  const [trSrcWh, setTrSrcWh] = useState(data.warehouses[0]?.id || '');
  const [trDstWh, setTrDstWh] = useState(data.warehouses[1]?.id || data.warehouses[0]?.id || '');
  const [trQty, setTrQty] = useState('5');

  // Nouvel entrepôt
  const [whModal, setWhModal] = useState(false);
  const [whName, setWhName] = useState('');
  const [whLoc, setWhLoc] = useState('');
  const [whCity, setWhCity] = useState('Abidjan');
  const [whCap, setWhCap] = useState('1500');

  // Fournisseurs & Commandes fournisseurs
  const [supModal, setSupModal] = useState(false);
  const [supForm, setSupForm] = useState({ name: '', contact_name: '', phone: '', email: '', city: 'Abidjan', lead_time_days: '5', default_unit_cost: '0', notes: '' });
  const [poModal, setPoModal] = useState(false);
  const [poForm, setPoForm] = useState({ supplier_id: '', product_title: '', qty: '20', unit_cost: '3000', expected_date: '', invoice_ref: '' });
  const importRef = useRef<HTMLInputElement>(null);

  const stockTotals = useMemo(() => {
    const totalAvailable = data.products.reduce((s, p) => s + Number(p.stock_qty || 0), 0);
    const totalReserved = data.products.reduce((s, p) => s + Number(p.stock_reserved || 0), 0);
    const totalTransit = data.products.reduce((s, p) => s + Number(p.stock_in_transit || 0), 0);
    const totalDefective = data.products.reduce((s, p) => s + Number(p.stock_defective || 0), 0);
    const totalReturned = data.products.reduce((s, p) => s + Number(p.stock_returned || 0), 0);
    const grandTotal = totalAvailable + totalReserved + totalTransit;
    const healthyCount = data.products.filter((p) => p.stock_qty > p.low_stock_threshold).length;
    const healthPct = data.products.length > 0 ? Math.round((healthyCount / data.products.length) * 100) : 100;
    const stockValue = data.products.reduce((s, p) => s + Number(p.stock_qty || 0) * (Number(p.cost_price || 0) || p.price_num * 0.6), 0);
    return { grandTotal, totalAvailable, totalReserved, totalTransit, totalDefective, totalReturned, healthPct, stockValue };
  }, [data.products]);

  const handleBarcodeScan = (e: React.FormEvent) => {
    e.preventDefault();
    const code = scanInput.trim().toLowerCase();
    if (!code) return;
    const found = data.products.find(
      (p) => (p.barcode || '').toLowerCase() === code || (p.sku || '').toLowerCase() === code || p.title.toLowerCase().includes(code)
    );
    if (found) {
      setAdjustProd(found);
      setScanInput('');
      notify(`Produit scanné : ${found.title} (Stock actuel : ${found.stock_qty})`);
    } else {
      notify(`Aucun produit trouvé pour le code « ${scanInput} ».`);
    }
  };

  const handleAdjustStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustProd) return;
    try {
      await SellerCenterAPI.adjustStock({
        product_id: adjustProd.id,
        bucket: adjBucket,
        qty_delta: Number(adjDelta),
        movement_type: Number(adjDelta) >= 0 ? 'in' : 'out',
        reason: adjReason,
      });
      notify(`Stock de « ${adjustProd.title} » ajusté (${Number(adjDelta) >= 0 ? '+' : ''}${adjDelta}).`);
      setAdjustProd(null);
      onRefresh();
    } catch (err: any) {
      notify(err.message);
    }
  };

  const handleStockTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trProdId || !trSrcWh || !trDstWh || trSrcWh === trDstWh) {
      notify('Sélectionnez deux entrepôts différents.');
      return;
    }
    try {
      await SellerCenterAPI.adjustStock({
        product_id: trProdId,
        qty_delta: Math.abs(Number(trQty) || 1),
        warehouse_id: trSrcWh,
        target_warehouse_id: trDstWh,
        movement_type: 'transfer',
        reason: `Transfert inter-entrepôts (${trQty} u.)`,
      });
      notify('Transfert de stock enregistré entre les entrepôts !');
      setTransferModal(false);
      onRefresh();
    } catch (err: any) {
      notify(err.message);
    }
  };

  const handleImportSpreadsheet = async (file: File | null) => {
    if (!file) return;
    try {
      const rows = await parseSpreadsheetFile(file);
      let updated = 0;
      for (const r of rows.slice(0, 50)) {
        const skuVal = String(r.SKU || r.sku || '').trim().toLowerCase();
        const stockVal = Number(r.Stock ?? r.stock ?? r.Quantité ?? NaN);
        if (!skuVal || !Number.isFinite(stockVal)) continue;
        const prod = data.products.find((p) => (p.sku || '').toLowerCase() === skuVal);
        if (prod) {
          await SellerCenterAPI.adjustStock({
            product_id: prod.id,
            absolute: Math.max(0, Math.round(stockVal)),
            qty_delta: Math.round(stockVal) - prod.stock_qty,
            movement_type: 'physical_inventory',
            reason: 'Import inventaire Excel/CSV',
          });
          updated++;
        }
      }
      notify(`Import terminé : ${updated} stock(s) mis à jour depuis ${file.name}.`);
      onRefresh();
    } catch (e: any) {
      notify(e.message || 'Erreur lecture fichier Excel/CSV');
    }
  };

  const saveWarehouse = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await SellerCenterAPI.saveWarehouse({ name: whName, location: whLoc, city: whCity, capacity: Number(whCap) });
      setWhModal(false);
      setWhName('');
      setWhLoc('');
      notify('Entrepôt créé avec succès !');
      onRefresh();
    } catch (err: any) {
      notify(err.message);
    }
  };

  const saveSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await SellerCenterAPI.saveSupplier({
        ...supForm,
        lead_time_days: Number(supForm.lead_time_days) || 5,
        default_unit_cost: Number(supForm.default_unit_cost) || 0,
      });
      setSupModal(false);
      setSupForm({ name: '', contact_name: '', phone: '', email: '', city: 'Abidjan', lead_time_days: '5', default_unit_cost: '0', notes: '' });
      notify('Fournisseur enregistré !');
      onRefresh();
    } catch (err: any) {
      notify(err.message);
    }
  };

  const savePurchaseOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    const sup = data.suppliers.find((s) => s.id === poForm.supplier_id);
    const total = (Number(poForm.qty) || 1) * (Number(poForm.unit_cost) || 0);
    try {
      await SellerCenterAPI.savePurchaseOrder({
        supplier_id: poForm.supplier_id,
        supplier_name: sup?.name || 'Fournisseur',
        items: [{ product_title: poForm.product_title, qty: Number(poForm.qty) || 1, unit_cost: Number(poForm.unit_cost) || 0 }],
        total_cost: total,
        expected_date: poForm.expected_date,
        invoice_ref: poForm.invoice_ref,
        status: 'ordered',
      });
      setPoModal(false);
      notify('Commande fournisseur créée !');
      onRefresh();
    } catch (err: any) {
      notify(err.message);
    }
  };

  return (
    <div className="space-y-4 animate-fadeIn">
      {/* En-tête + Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <h2 className="text-base sm:text-lg font-black">Inventaire Intelligent, Entrepôts & Fournisseurs</h2>
          <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Santé du stock, scanner QR/code-barres, multi-entrepôts, prévisions de rupture & gestion fournisseurs
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setTransferModal(true)}
            className="px-3 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            <span>Transférer stock</span>
          </button>
          <ActionOverflowMenu
            isDark={isDark}
            buttonLabel="Outils"
            actions={[
              { label: 'Nouvel entrepôt', icon: <Warehouse className="w-3.5 h-3.5 text-orange-400" />, onClick: () => setWhModal(true) },
              { label: 'Ajouter un fournisseur', icon: <Building2 className="w-3.5 h-3.5 text-sky-400" />, onClick: () => setSupModal(true) },
              { label: 'Importer stock Excel/CSV', icon: <Upload className="w-3.5 h-3.5 text-emerald-400" />, onClick: () => importRef.current?.click() },
              {
                label: 'Exporter inventaire Excel',
                icon: <Download className="w-3.5 h-3.5" />,
                onClick: () =>
                  exportRowsToExcel(
                    data.products.map((p) => ({
                      SKU: p.sku,
                      Nom: p.title,
                      Disponible: p.stock_qty,
                      Réservé: p.stock_reserved,
                      EnTransit: p.stock_in_transit,
                      Défectueux: p.stock_defective,
                      Retourné: p.stock_returned,
                      SeuilAlerte: p.low_stock_threshold,
                    })),
                    'dkd_inventaire.xlsx',
                    'Inventaire'
                  ),
              },
            ]}
          />
          <input ref={importRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => handleImportSpreadsheet(e.target.files?.[0] || null)} />
        </div>
      </div>

      {/* Santé du stock (SupplyWatch style) + 6 Compteurs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
        <SellerCard isDark={isDark} className="col-span-2 sm:col-span-2 lg:col-span-1 p-3.5 border-emerald-500/35">
          <div className="text-[10.5px] opacity-65">Santé Stock</div>
          <div className="text-2xl font-black text-emerald-400 mt-1">{stockTotals.healthPct}%</div>
          <div className="text-[10px] opacity-60">Val. {formatFcfa(stockTotals.stockValue)}</div>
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

      {/* Barre Scanner Code-barres / QR + Onglets */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-2.5">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {[
            { id: 'stocks', label: 'Stocks & Prévisions (Smart Restock)' },
            { id: 'warehouses', label: `Entrepôts (${data.warehouses.length})` },
            { id: 'movements', label: `Mouvements (${data.stockMovements.length})` },
            { id: 'suppliers', label: `Fournisseurs & PO (${data.suppliers.length})` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id as any)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer ${
                subTab === t.id ? 'bg-orange-500 text-white' : isDark ? 'bg-[#161b29] text-slate-400' : 'bg-white text-slate-600 border border-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <form onSubmit={handleBarcodeScan} className="flex items-center gap-1.5">
          <div className="relative flex-1 md:w-64">
            <ScanBarcode className="w-4 h-4 text-orange-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={scanInput}
              onChange={(e) => setScanInput(e.target.value)}
              placeholder="Scanner EAN / QR / SKU..."
              className={`${sellerInputClass(isDark)} pl-9`}
            />
          </div>
          <button type="submit" className="px-3 py-2 rounded-xl bg-orange-500/20 text-orange-400 text-xs font-bold cursor-pointer">
            Scanner
          </button>
        </form>
      </div>

      {/* ONGLET 1 : STOCKS, PRÉVISIONS DE RUPTURE & SMART RESTOCK */}
      {subTab === 'stocks' && (
        <div className="space-y-2.5">
          {data.products.map((p) => {
            const dailyVelocity = Math.max(0.2, p.sales / 30);
            const daysLeft = Math.round(p.stock_qty / dailyVelocity);
            const suggestedOrder = p.stock_qty <= p.low_stock_threshold ? Math.max(10, Math.ceil(dailyVelocity * 30) - p.stock_qty) : 0;
            return (
              <SellerCard key={p.id} isDark={isDark} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  {p.imageUrl ? (
                    <img src={p.imageUrl} alt="" className="w-11 h-11 rounded-xl object-cover shrink-0" />
                  ) : (
                    <div className="w-11 h-11 rounded-xl bg-orange-500/15 text-orange-400 flex items-center justify-center shrink-0">
                      <Package className="w-5 h-5" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-black truncate">{p.title}</div>
                    <div className="text-[10.5px] opacity-70 font-mono">
                      SKU: {p.sku} • Dispo: <strong className={p.stock_qty <= p.low_stock_threshold ? 'text-rose-400' : 'text-emerald-400'}>{p.stock_qty}</strong> • Réservé: {p.stock_reserved} • Transit: {p.stock_in_transit}
                    </div>
                    <div className="text-[10.5px] mt-0.5 flex items-center gap-2 flex-wrap">
                      <span className={daysLeft <= 7 ? 'text-rose-400 font-bold' : 'text-slate-400'}>
                        Prévision rupture : ~{daysLeft} jour(s)
                      </span>
                      {suggestedOrder > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-400 font-bold text-[10px] inline-flex items-center gap-1">
                          <AlertTriangle className="w-3 h-3" /> Smart Restock : commander +{suggestedOrder} u.
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setAdjustProd(p);
                    setAdjDelta('10');
                    setAdjBucket('stock_qty');
                    setAdjReason('Inventaire physique / Ajustement');
                  }}
                  className="px-3 py-1.5 rounded-xl bg-orange-500/15 hover:bg-orange-500/25 text-orange-400 text-xs font-extrabold shrink-0 cursor-pointer"
                >
                  Ajuster / Inventaire
                </button>
              </SellerCard>
            );
          })}
        </div>
      )}

      {/* ONGLET 2 : MULTI-ENTREPÔTS */}
      {subTab === 'warehouses' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {data.warehouses.map((w) => (
            <SellerCard key={w.id} isDark={isDark} className="p-4 space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Warehouse className="w-4 h-4 text-orange-400" />
                  <span className="text-sm font-black">{w.name}</span>
                </div>
                {w.is_default === 1 && (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 text-[10px] font-black">Principal</span>
                )}
              </div>
              <div className="text-xs opacity-70">{w.location || 'Zone stockage'} • {w.city}</div>
              <div className="text-xs font-mono">Capacité : <strong>{w.capacity} unités</strong></div>
            </SellerCard>
          ))}
          <button
            type="button"
            onClick={() => setWhModal(true)}
            className={`p-6 rounded-2xl border-2 border-dashed flex flex-col items-center justify-center gap-2 text-xs font-bold cursor-pointer ${
              isDark ? 'border-[#252e44] hover:border-orange-500/50 text-slate-400' : 'border-slate-300 hover:border-orange-400 text-slate-600'
            }`}
          >
            <Plus className="w-5 h-5 text-orange-400" />
            <span>Ajouter un entrepôt / magasin</span>
          </button>
        </div>
      )}

      {/* ONGLET 3 : HISTORIQUE ENTRÉES & SORTIES */}
      {subTab === 'movements' && (
        <SellerCard isDark={isDark} className="p-4 space-y-2.5">
          <h3 className="text-xs font-black flex items-center gap-1.5">
            <ClipboardCheck className="w-4 h-4 text-orange-400" /> Historique des entrées, sorties & transferts
          </h3>
          {data.stockMovements.length === 0 ? (
            <div className="text-xs opacity-60 py-6 text-center">Aucun mouvement de stock enregistré pour le moment.</div>
          ) : (
            <div className="space-y-2">
              {data.stockMovements.map((m) => (
                <div key={m.id} className="p-2.5 rounded-xl bg-white/5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-bold truncate">{m.product_title}</div>
                    <div className="text-[10.5px] opacity-65">{m.reason} • {new Date(m.created_at).toLocaleString('fr-FR')}</div>
                  </div>
                  <div className="text-right shrink-0 font-mono">
                    <span className={`font-black ${m.qty_delta >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {m.qty_delta >= 0 ? `+${m.qty_delta}` : m.qty_delta}
                    </span>
                    <div className="text-[10px] opacity-60">Après: {m.stock_after}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </SellerCard>
      )}

      {/* ONGLET 4 : SUPPLIER MANAGER (Page 41) */}
      {subTab === 'suppliers' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-black">Supplier Manager — Fournisseurs & Commandes d’achat</h3>
            <div className="flex gap-2">
              <button type="button" onClick={() => setSupModal(true)} className="px-3 py-1.5 rounded-xl bg-orange-500 text-white text-xs font-extrabold cursor-pointer">
                + Fournisseur
              </button>
              <button type="button" onClick={() => setPoModal(true)} className="px-3 py-1.5 rounded-xl bg-sky-500/20 text-sky-400 border border-sky-500/35 text-xs font-extrabold cursor-pointer">
                + Commande fournisseur
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {data.suppliers.map((s) => (
              <SellerCard key={s.id} isDark={isDark} className="p-4 space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-black">{s.name}</span>
                  <span className="px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-400 text-[10px] font-bold">
                    Délai : {s.lead_time_days}j
                  </span>
                </div>
                <div className="opacity-75">Contact : {s.contact_name || '-'} • {s.phone} • {s.email}</div>
                <div className="opacity-75">Ville : {s.city} • Coût moyen : <strong>{formatFcfa(s.default_unit_cost)}</strong></div>
              </SellerCard>
            ))}
          </div>

          <SellerCard isDark={isDark} className="p-4 space-y-2.5">
            <div className="text-xs font-black flex items-center gap-1.5">
              <Truck className="w-4 h-4 text-orange-400" /> Commandes fournisseurs & Factures d’achat ({data.purchaseOrders.length})
            </div>
            {data.purchaseOrders.length === 0 ? (
              <div className="text-xs opacity-60 py-4 text-center">Aucune commande fournisseur enregistrée.</div>
            ) : (
              data.purchaseOrders.map((po) => (
                <div key={po.id} className="p-2.5 rounded-xl bg-white/5 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-black">{po.reference} — {po.supplier_name}</div>
                    <div className="text-[10.5px] opacity-65">Facture : {po.invoice_ref || 'En attente'} • Prévu : {po.expected_date || '-'}</div>
                  </div>
                  <div className="text-right">
                    <div className="font-black text-orange-400">{formatFcfa(po.total_cost)}</div>
                    <div className="text-[10px] uppercase text-emerald-400 font-bold">{po.status}</div>
                  </div>
                </div>
              ))
            )}
          </SellerCard>
        </div>
      )}

      {/* Modales Ajustement, Transfert, Entrepôt, Fournisseur, PO */}
      <SellerModal open={Boolean(adjustProd)} onClose={() => setAdjustProd(null)} title={`Ajuster stock : ${adjustProd?.title || ''}`} isDark={isDark} maxWidthClass="max-w-md">
        <form onSubmit={handleAdjustStock} className="space-y-3">
          <div>
            <label className="block text-xs font-bold mb-1">Catégorie de stock</label>
            <select value={adjBucket} onChange={(e) => setAdjBucket(e.target.value as any)} className={sellerInputClass(isDark)}>
              <option value="stock_qty">Stock disponible</option>
              <option value="stock_reserved">Stock réservé commandes</option>
              <option value="stock_in_transit">Stock en transit</option>
              <option value="stock_defective">Stock défectueux</option>
              <option value="stock_returned">Stock retourné</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">Quantité à ajouter (+) ou retirer (-)</label>
            <input type="number" value={adjDelta} onChange={(e) => setAdjDelta(e.target.value)} className={sellerInputClass(isDark)} />
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">Motif de l’ajustement *</label>
            <input type="text" required value={adjReason} onChange={(e) => setAdjReason(e.target.value)} className={sellerInputClass(isDark)} />
          </div>
          <div className="flex justify-end pt-2">
            <button type="submit" className="px-4 py-2 rounded-xl bg-orange-500 text-white text-xs font-extrabold cursor-pointer flex items-center gap-1.5">
              <RefreshCw className="w-3.5 h-3.5" /> Valider l’ajustement
            </button>
          </div>
        </form>
      </SellerModal>

      <SellerModal open={transferModal} onClose={() => setTransferModal(false)} title="Transfert de stock inter-entrepôts" isDark={isDark} maxWidthClass="max-w-md">
        <form onSubmit={handleStockTransfer} className="space-y-3">
          <div>
            <label className="block text-xs font-bold mb-1">Produit</label>
            <select value={trProdId} onChange={(e) => setTrProdId(e.target.value)} className={sellerInputClass(isDark)}>
              {data.products.map((p) => <option key={p.id} value={p.id}>{p.title} ({p.stock_qty} u.)</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-bold mb-1">De l’entrepôt</label>
              <select value={trSrcWh} onChange={(e) => setTrSrcWh(e.target.value)} className={sellerInputClass(isDark)}>
                {data.warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">Vers l’entrepôt</label>
              <select value={trDstWh} onChange={(e) => setTrDstWh(e.target.value)} className={sellerInputClass(isDark)}>
                {data.warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">Quantité à transférer</label>
            <input type="number" min={1} value={trQty} onChange={(e) => setTrQty(e.target.value)} className={sellerInputClass(isDark)} />
          </div>
          <div className="flex justify-end pt-2">
            <button type="submit" className="px-4 py-2 rounded-xl bg-orange-500 text-white text-xs font-extrabold cursor-pointer">Confirmer transfert</button>
          </div>
        </form>
      </SellerModal>

      <SellerModal open={whModal} onClose={() => setWhModal(false)} title="Nouvel entrepôt / magasin" isDark={isDark} maxWidthClass="max-w-md">
        <form onSubmit={saveWarehouse} className="space-y-3">
          <input required placeholder="Nom (ex: Entrepôt Yopougon)" value={whName} onChange={(e) => setWhName(e.target.value)} className={sellerInputClass(isDark)} />
          <input placeholder="Emplacement / Rayon" value={whLoc} onChange={(e) => setWhLoc(e.target.value)} className={sellerInputClass(isDark)} />
          <div className="grid grid-cols-2 gap-2">
            <input placeholder="Ville" value={whCity} onChange={(e) => setWhCity(e.target.value)} className={sellerInputClass(isDark)} />
            <input type="number" placeholder="Capacité" value={whCap} onChange={(e) => setWhCap(e.target.value)} className={sellerInputClass(isDark)} />
          </div>
          <div className="flex justify-end"><button type="submit" className="px-4 py-2 rounded-xl bg-orange-500 text-white text-xs font-extrabold cursor-pointer">Enregistrer</button></div>
        </form>
      </SellerModal>

      <SellerModal open={supModal} onClose={() => setSupModal(false)} title="Nouveau fournisseur" isDark={isDark} maxWidthClass="max-w-md">
        <form onSubmit={saveSupplier} className="space-y-2.5">
          <input required placeholder="Nom du fournisseur *" value={supForm.name} onChange={(e) => setSupForm({ ...supForm, name: e.target.value })} className={sellerInputClass(isDark)} />
          <input placeholder="Contact principal" value={supForm.contact_name} onChange={(e) => setSupForm({ ...supForm, contact_name: e.target.value })} className={sellerInputClass(isDark)} />
          <div className="grid grid-cols-2 gap-2">
            <input placeholder="Téléphone" value={supForm.phone} onChange={(e) => setSupForm({ ...supForm, phone: e.target.value })} className={sellerInputClass(isDark)} />
            <input placeholder="Email" value={supForm.email} onChange={(e) => setSupForm({ ...supForm, email: e.target.value })} className={sellerInputClass(isDark)} />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <input placeholder="Ville" value={supForm.city} onChange={(e) => setSupForm({ ...supForm, city: e.target.value })} className={sellerInputClass(isDark)} />
            <input type="number" placeholder="Délai (j)" value={supForm.lead_time_days} onChange={(e) => setSupForm({ ...supForm, lead_time_days: e.target.value })} className={sellerInputClass(isDark)} />
            <input type="number" placeholder="Coût unit." value={supForm.default_unit_cost} onChange={(e) => setSupForm({ ...supForm, default_unit_cost: e.target.value })} className={sellerInputClass(isDark)} />
          </div>
          <div className="flex justify-end pt-1"><button type="submit" className="px-4 py-2 rounded-xl bg-orange-500 text-white text-xs font-extrabold cursor-pointer">Enregistrer</button></div>
        </form>
      </SellerModal>

      <SellerModal open={poModal} onClose={() => setPoModal(false)} title="Nouvelle commande fournisseur (PO)" isDark={isDark} maxWidthClass="max-w-md">
        <form onSubmit={savePurchaseOrder} className="space-y-2.5">
          <select value={poForm.supplier_id} onChange={(e) => setPoForm({ ...poForm, supplier_id: e.target.value })} className={sellerInputClass(isDark)}>
            <option value="">Choisir fournisseur...</option>
            {data.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <input required placeholder="Produit commandé *" value={poForm.product_title} onChange={(e) => setPoForm({ ...poForm, product_title: e.target.value })} className={sellerInputClass(isDark)} />
          <div className="grid grid-cols-2 gap-2">
            <input type="number" placeholder="Quantité" value={poForm.qty} onChange={(e) => setPoForm({ ...poForm, qty: e.target.value })} className={sellerInputClass(isDark)} />
            <input type="number" placeholder="Coût unitaire (FCFA)" value={poForm.unit_cost} onChange={(e) => setPoForm({ ...poForm, unit_cost: e.target.value })} className={sellerInputClass(isDark)} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input type="date" value={poForm.expected_date} onChange={(e) => setPoForm({ ...poForm, expected_date: e.target.value })} className={sellerInputClass(isDark)} />
            <input placeholder="Réf. facture d'achat" value={poForm.invoice_ref} onChange={(e) => setPoForm({ ...poForm, invoice_ref: e.target.value })} className={sellerInputClass(isDark)} />
          </div>
          <div className="flex justify-end pt-1"><button type="submit" className="px-4 py-2 rounded-xl bg-orange-500 text-white text-xs font-extrabold cursor-pointer">Créer commande PO</button></div>
        </form>
      </SellerModal>
    </div>
  );
};
