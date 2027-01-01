import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileText,
  MessageCircle,
  Package,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Tag,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { lavaPressingApi } from '../../services/lavaPressingApi';
import {
  ORDER_STATUS_META,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_META,
  formatDateFr,
  formatFCFA,
} from './assets';
import { printGarmentTags, printOrderDocument } from './printDocuments';
import {
  LpCustomer,
  LpGarment,
  LpGarmentServicePrice,
  LpOrder,
  LpService,
  LpTenant,
} from './types';

interface OrdersPanelProps {
  tenant: LpTenant;
  initialOpenNew?: boolean;
  preselectedCustomer?: LpCustomer | null;
  onClearPreselect?: () => void;
}

interface DraftLine {
  garment_id: string;
  garment_name: string;
  service_id: string;
  service_name: string;
  quantity: number;
  unit_price_xof: number;
  color: string;
  stains: string;
  defects: string;
  special_instructions: string;
}

export const OrdersPanel: React.FC<OrdersPanelProps> = ({
  tenant,
  initialOpenNew = false,
  preselectedCustomer = null,
  onClearPreselect,
}) => {
  const [orders, setOrders] = useState<LpOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [payFilter, setPayFilter] = useState('');
  const [delayedOnly, setDelayedOnly] = useState(false);

  const [showNew, setShowNew] = useState(initialOpenNew || Boolean(preselectedCustomer));
  const [customers, setCustomers] = useState<LpCustomer[]>([]);
  const [garments, setGarments] = useState<LpGarment[]>([]);
  const [services, setServices] = useState<LpService[]>([]);
  const [prices, setPrices] = useState<LpGarmentServicePrice[]>([]);

  const [customerId, setCustomerId] = useState(preselectedCustomer?.id || '');
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [extraFees, setExtraFees] = useState(0);
  const [discount, setDiscount] = useState(0);
  const [priority, setPriority] = useState<'normal' | 'urgent' | 'express'>('normal');
  const [fulfillmentMode, setFulfillmentMode] = useState<'pickup' | 'delivery'>('pickup');
  const [expectedDate, setExpectedDate] = useState(() => {
    const d = new Date(Date.now() + (tenant.default_turnaround_hours || 48) * 3600 * 1000);
    return d.toISOString().slice(0, 10);
  });
  const [paymentMode, setPaymentMode] = useState<'full' | 'partial' | 'later'>('full');
  const [partialAmount, setPartialAmount] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [externalRef, setExternalRef] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  const [createdOrderModal, setCreatedOrderModal] = useState<any>(null);
  const [detailOrder, setDetailOrder] = useState<any>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [showCancelBox, setShowCancelBox] = useState(false);
  const [cancelError, setCancelError] = useState('');

  const loadOrders = async () => {
    setLoading(true);
    try {
      const res = await lavaPressingApi.listOrders({
        q: search || undefined,
        status: statusFilter || undefined,
        payment_status: payFilter || undefined,
        delayed: delayedOnly,
      });
      setOrders(res.orders || []);
    } catch {
    } finally {
      setLoading(false);
    }
  };

  const loadCatalogAndCustomers = async () => {
    try {
      const [cRes, catRes] = await Promise.all([
        lavaPressingApi.listCustomers({ status: 'active' }),
        lavaPressingApi.getCatalog(),
      ]);
      setCustomers(cRes.customers || []);
      setGarments((catRes.garments || []).filter((g: LpGarment) => g.is_active));
      setServices((catRes.services || []).filter((s: LpService) => s.is_active));
      setPrices(catRes.prices || []);
    } catch {}
  };

  useEffect(() => {
    const t = window.setTimeout(loadOrders, 180);
    return () => window.clearTimeout(t);
  }, [search, statusFilter, payFilter, delayedOnly]);

  useEffect(() => {
    if (showNew) loadCatalogAndCustomers();
  }, [showNew]);

  useEffect(() => {
    if (preselectedCustomer) {
      setCustomerId(preselectedCustomer.id);
      setShowNew(true);
    }
  }, [preselectedCustomer]);

  const priceLookup = (gId: string, sId: string): number => {
    const m = prices.find((p) => p.garment_id === gId && p.service_id === sId);
    if (m) return Number(m.price_xof);
    const g = garments.find((x) => x.id === gId);
    if (g) return Number(g.default_price_xof);
    const s = services.find((x) => x.id === sId);
    return s ? Number(s.default_price_xof) : 500;
  };

  const addLine = () => {
    const g = garments[0];
    const s = services[0];
    if (!g) return;
    const unit = priceLookup(g.id, s?.id || '');
    setLines((prev) => [
      ...prev,
      {
        garment_id: g.id,
        garment_name: g.name,
        service_id: s?.id || '',
        service_name: s?.name || 'Lavage et repassage',
        quantity: 1,
        unit_price_xof: unit,
        color: '',
        stains: '',
        defects: '',
        special_instructions: '',
      },
    ]);
  };

  const updateLine = (idx: number, patch: Partial<DraftLine>) => {
    setLines((prev) =>
      prev.map((l, i) => {
        if (i !== idx) return l;
        const next = { ...l, ...patch };
        if (patch.garment_id !== undefined || patch.service_id !== undefined) {
          const g = garments.find((x) => x.id === next.garment_id);
          const s = services.find((x) => x.id === next.service_id);
          if (g) next.garment_name = g.name;
          if (s) next.service_name = s.name;
          next.unit_price_xof = priceLookup(next.garment_id, next.service_id);
        }
        return next;
      })
    );
  };

  const subtotalXof = useMemo(
    () => lines.reduce((sum, l) => sum + Math.max(1, l.quantity) * Math.max(0, l.unit_price_xof), 0),
    [lines]
  );
  const totalXof = Math.max(0, subtotalXof + Math.max(0, extraFees) - Math.max(0, discount));
  const initialPaymentXof =
    paymentMode === 'full' ? totalXof : paymentMode === 'partial' ? Math.min(totalXof, Math.max(0, partialAmount)) : 0;
  const remainingXof = Math.max(0, totalXof - initialPaymentXof);

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerId) {
      setFormError('Veuillez sélectionner un client.');
      return;
    }
    if (lines.length === 0) {
      setFormError('Ajoutez au moins un vêtement à la commande.');
      return;
    }
    setSubmitting(true);
    setFormError('');
    try {
      const res = await lavaPressingApi.createOrder({
        customer_id: customerId,
        items: lines,
        extra_fees_xof: extraFees,
        discount_xof: discount,
        priority,
        fulfillment_mode: fulfillmentMode,
        expected_ready_at: `${expectedDate}T18:00:00Z`,
        initial_payment_xof: initialPaymentXof,
        payment_method: paymentMethod,
        external_ref: externalRef,
        notes,
        idempotency_key: `ord_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      });
      const cust = customers.find((c) => c.id === customerId);
      setCreatedOrderModal({
        ...res,
        order: {
          ...res.order,
          customer_first_name: cust?.first_name || '',
          customer_last_name: cust?.last_name || '',
          customer_phone: cust?.phone || '',
          customer_code: cust?.customer_code || '',
        },
      });
      setShowNew(false);
      setLines([]);
      setExtraFees(0);
      setDiscount(0);
      setNotes('');
      setExternalRef('');
      onClearPreselect?.();
      loadOrders();
    } catch (err: any) {
      setFormError(err?.message || 'Erreur lors de l’enregistrement de la commande.');
    } finally {
      setSubmitting(false);
    }
  };

  const openDetail = async (id: string) => {
    try {
      const res = await lavaPressingApi.getOrderDetail(id);
      setDetailOrder(res);
      setShowCancelBox(false);
      setCancelReason('');
    } catch {}
  };

  const handleCancelOrder = async () => {
    if (!detailOrder?.order?.id || cancelReason.trim().length < 3) {
      setCancelError('Indiquez un motif d’au moins 3 caractères.');
      return;
    }
    setCancelError('');
    try {
      await lavaPressingApi.cancelOrder(detailOrder.order.id, cancelReason.trim());
      setShowCancelBox(false);
      openDetail(detailOrder.order.id);
      loadOrders();
    } catch (err: any) {
      setCancelError(err?.message || 'Erreur lors de l’annulation.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#172033]">Commandes & dépôts</h1>
          <p className="text-sm text-slate-500">
            Enregistrez les dépôts, calculez automatiquement en {tenant.currency}, imprimez reçus et étiquettes QR.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowNew(true)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#F97316] px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-600 shadow-sm"
        >
          <Plus className="w-4 h-4" />
          Nouvelle commande
        </button>
      </div>

      {/* Filtres */}
      <div className="rounded-xl bg-white border border-slate-200 p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Référence, client, téléphone..."
            className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-sm"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
        >
          <option value="">Tous les statuts</option>
          {Object.entries(ORDER_STATUS_META).map(([k, v]) => (
            <option key={k} value={k}>
              {v.label}
            </option>
          ))}
        </select>
        <select
          value={payFilter}
          onChange={(e) => setPayFilter(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
        >
          <option value="">Tous paiements</option>
          <option value="paid">Payé</option>
          <option value="partial">Partiel</option>
          <option value="unpaid">Impayé</option>
        </select>
        <label className="inline-flex items-center gap-2 text-xs font-semibold text-red-700 cursor-pointer">
          <input
            type="checkbox"
            checked={delayedOnly}
            onChange={(e) => setDelayedOnly(e.target.checked)}
          />
          En retard
        </label>
        <button
          type="button"
          onClick={loadOrders}
          className="p-2 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Tableau commandes */}
      <div className="rounded-xl bg-white border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-500 uppercase">
                <th className="py-3 px-4">Référence</th>
                <th className="py-3 px-4">Client</th>
                <th className="py-3 px-4">Pièces</th>
                <th className="py-3 px-4">Retrait prévu</th>
                <th className="py-3 px-4">Statut</th>
                <th className="py-3 px-4">Montant / Solde</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {orders.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-500">
                    {loading ? 'Chargement des commandes...' : 'Aucune commande trouvée.'}
                  </td>
                </tr>
              ) : (
                orders.map((o) => {
                  const st = ORDER_STATUS_META[o.status] || ORDER_STATUS_META.received;
                  const pst = PAYMENT_STATUS_META[o.payment_status] || PAYMENT_STATUS_META.unpaid;
                  return (
                    <tr key={o.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="font-bold font-mono text-slate-900">{o.order_ref}</div>
                        <div className="text-[11px] text-slate-400">{formatDateFr(o.deposited_at, true)}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">
                          {o.customer_first_name} {o.customer_last_name}
                        </div>
                        <div className="text-xs text-slate-500">{o.customer_phone}</div>
                      </td>
                      <td className="py-3 px-4 font-semibold text-slate-800 tabular-nums">{o.items_count}</td>
                      <td className="py-3 px-4">
                        <div className={`text-xs font-semibold tabular-nums ${o.is_delayed ? 'text-red-600' : 'text-slate-700'}`}>
                          {formatDateFr(o.expected_ready_at)}
                        </div>
                        {o.is_delayed && (
                          <span className="inline-block rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-700 mt-0.5">
                            En retard
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className="inline-flex rounded-md px-2 py-0.5 text-xs font-semibold"
                          style={{ backgroundColor: st.bg, color: st.text }}
                        >
                          {st.label}
                        </span>
                      </td>
                      <td className="py-3 px-4 tabular-nums">
                        <div className="font-bold text-slate-900">{formatFCFA(o.total_xof, tenant.currency)}</div>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span
                            className="rounded px-1.5 py-0.5 text-[10px] font-bold"
                            style={{ backgroundColor: pst.bg, color: pst.text }}
                          >
                            {pst.label}
                          </span>
                          {o.balance_xof > 0 && (
                            <span className="text-[11px] font-semibold text-red-600">
                              Reste {formatFCFA(o.balance_xof, tenant.currency)}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => openDetail(o.id)}
                          className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          Détails & Reçu
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Nouvelle Commande */}
      {showNew && (
        <div
          className="fixed inset-0 z-[9990] bg-slate-950/65 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowNew(false)}
        >
          <div
            className="bg-white rounded-2xl max-w-4xl w-full max-h-[92vh] overflow-y-auto shadow-2xl border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#111827] px-6 py-4 flex items-center justify-between text-white sticky top-0 z-10">
              <div className="flex items-center gap-2.5">
                <Package className="w-5 h-5 text-[#F97316]" />
                <div>
                  <h2 className="text-base font-bold">Enregistrer un dépôt / Nouvelle commande</h2>
                  <p className="text-xs text-slate-400">Calcul automatique vérifié côté serveur en {tenant.currency}</p>
                </div>
              </div>
              <button type="button" onClick={() => setShowNew(false)} className="p-1.5 rounded-lg hover:bg-white/10">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitOrder} className="p-6 space-y-6">
              {formError && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              {/* Étape 1 : Client */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase text-slate-600 mb-1.5">1. Client *</label>
                  <select
                    required
                    value={customerId}
                    onChange={(e) => setCustomerId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm bg-white"
                  >
                    <option value="">— Sélectionner un client —</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.first_name} {c.last_name} ({c.phone}) — {c.customer_code}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-bold uppercase text-slate-600 mb-1.5">Retrait prévu</label>
                    <input
                      type="date"
                      value={expectedDate}
                      onChange={(e) => setExpectedDate(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold uppercase text-slate-600 mb-1.5">Priorité</label>
                    <select
                      value={priority}
                      onChange={(e) => setPriority(e.target.value as any)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                    >
                      <option value="normal">Normale</option>
                      <option value="urgent">Urgente</option>
                      <option value="express">Express 24h</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Étape 2 : Articles & Services */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold uppercase text-slate-600">2. Vêtements & prestations</label>
                  <button
                    type="button"
                    onClick={addLine}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#111827] px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Ajouter un vêtement
                  </button>
                </div>

                {lines.length === 0 ? (
                  <button
                    type="button"
                    onClick={addLine}
                    className="w-full rounded-xl border-2 border-dashed border-slate-300 py-8 text-sm font-medium text-slate-500 hover:border-[#F97316] hover:text-[#F97316] transition"
                  >
                    Cliquez ici pour ajouter le premier vêtement du client
                  </button>
                ) : (
                  <div className="space-y-3">
                    {lines.map((l, idx) => (
                      <div key={idx} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                          <div className="sm:col-span-4">
                            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Vêtement</label>
                            <select
                              value={l.garment_id}
                              onChange={(e) => updateLine(idx, { garment_id: e.target.value })}
                              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs bg-white"
                            >
                              {garments.map((g) => (
                                <option key={g.id} value={g.id}>
                                  {g.name} ({g.default_price_xof} {tenant.currency})
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="sm:col-span-4">
                            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Service</label>
                            <select
                              value={l.service_id}
                              onChange={(e) => updateLine(idx, { service_id: e.target.value })}
                              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs bg-white"
                            >
                              {services.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.name}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="sm:col-span-1">
                            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Qté</label>
                            <input
                              type="number"
                              min={1}
                              max={200}
                              value={l.quantity}
                              onChange={(e) => updateLine(idx, { quantity: Math.max(1, Number(e.target.value)) })}
                              className="w-full rounded-lg border border-slate-300 px-2 py-2 text-xs text-center bg-white"
                            />
                          </div>
                          <div className="sm:col-span-2 text-right">
                            <div className="text-[11px] text-slate-500">Sous-total</div>
                            <div className="text-sm font-bold text-slate-900">
                              {formatFCFA(l.quantity * l.unit_price_xof, tenant.currency)}
                            </div>
                          </div>
                          <div className="sm:col-span-1 text-right">
                            <button
                              type="button"
                              onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                              className="p-2 rounded-lg text-red-500 hover:bg-red-50"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <input
                            type="text"
                            value={l.color}
                            onChange={(e) => updateLine(idx, { color: e.target.value })}
                            placeholder="Couleur (ex : Blanc, Bleu marine)"
                            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs bg-white"
                          />
                          <input
                            type="text"
                            value={l.stains}
                            onChange={(e) => updateLine(idx, { stains: e.target.value })}
                            placeholder="Taches signalées (facultatif)"
                            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs bg-white"
                          />
                          <input
                            type="text"
                            value={l.defects}
                            onChange={(e) => updateLine(idx, { defects: e.target.value })}
                            placeholder="Défauts constatés (bouton, accro...)"
                            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs bg-white"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Étape 3 : Frais, Remise, Livraison & Paiement */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-2 border-t border-slate-200">
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Frais suppl. ({tenant.currency})</label>
                      <input
                        type="number"
                        min={0}
                        step={100}
                        value={extraFees}
                        onChange={(e) => setExtraFees(Math.max(0, Number(e.target.value)))}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Remise ({tenant.currency})</label>
                      <input
                        type="number"
                        min={0}
                        step={100}
                        value={discount}
                        onChange={(e) => setDiscount(Math.max(0, Number(e.target.value)))}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Mode de remise</label>
                    <div className="flex gap-2">
                      {[
                        { id: 'pickup', label: 'Retrait au comptoir' },
                        { id: 'delivery', label: 'Livraison à domicile' },
                      ].map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setFulfillmentMode(m.id as any)}
                          className={`flex-1 rounded-lg border px-3 py-2 text-xs font-semibold ${
                            fulfillmentMode === m.id
                              ? 'border-[#F97316] bg-orange-50 text-[#F97316]'
                              : 'border-slate-200 text-slate-600'
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Notes spéciales</label>
                    <textarea
                      rows={2}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Consignes particulières du client..."
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                {/* Bloc récapitulatif financier & encaissement */}
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-3">
                  <div className="flex justify-between text-xs text-slate-600">
                    <span>Sous-total articles</span>
                    <span>{formatFCFA(subtotalXof, tenant.currency)}</span>
                  </div>
                  <div className="flex justify-between text-base font-extrabold text-[#111827] border-t border-slate-200 pt-2">
                    <span>Montant total</span>
                    <span>{formatFCFA(totalXof, tenant.currency)}</span>
                  </div>

                  <div className="space-y-2 pt-1">
                    <label className="block text-xs font-bold text-slate-700">Paiement au dépôt</label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {[
                        { id: 'full', label: 'Intégral' },
                        { id: 'partial', label: 'Partiel' },
                        { id: 'later', label: 'Au retrait' },
                      ].map((pm) => (
                        <button
                          key={pm.id}
                          type="button"
                          onClick={() => setPaymentMode(pm.id as any)}
                          className={`rounded-lg border py-1.5 text-xs font-semibold ${
                            paymentMode === pm.id
                              ? 'border-[#F97316] bg-[#F97316] text-white'
                              : 'border-slate-300 bg-white text-slate-700'
                          }`}
                        >
                          {pm.label}
                        </button>
                      ))}
                    </div>

                    {paymentMode === 'partial' && (
                      <input
                        type="number"
                        min={0}
                        max={totalXof}
                        step={100}
                        value={partialAmount}
                        onChange={(e) => setPartialAmount(Math.max(0, Number(e.target.value)))}
                        placeholder={`Avance versée (${tenant.currency})`}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                      />
                    )}

                    {paymentMode !== 'later' && (
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={paymentMethod}
                          onChange={(e) => setPaymentMethod(e.target.value)}
                          className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs bg-white"
                        >
                          {Object.entries(PAYMENT_METHOD_LABELS).map(([k, lbl]) => (
                            <option key={k} value={k}>
                              {lbl}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          value={externalRef}
                          onChange={(e) => setExternalRef(e.target.value)}
                          placeholder="Réf. Mobile Money / txn"
                          className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs bg-white"
                        />
                      </div>
                    )}
                  </div>

                  <div className="flex justify-between text-xs pt-2 border-t border-slate-200">
                    <span className="text-emerald-700 font-semibold">
                      Payé : {formatFCFA(initialPaymentXof, tenant.currency)}
                    </span>
                    <span className="text-red-600 font-bold">
                      Reste : {formatFCFA(remainingXof, tenant.currency)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowNew(false)}
                  className="rounded-xl border border-slate-300 px-4 py-2.5 text-xs font-semibold text-slate-700"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={submitting || lines.length === 0}
                  className="rounded-xl bg-[#F97316] px-6 py-2.5 text-sm font-semibold text-white hover:bg-orange-600 disabled:opacity-50"
                >
                  {submitting ? 'Enregistrement...' : 'Valider le dépôt & générer le reçu'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Confirmation + Impression Reçu / Ticket / Étiquettes */}
      {createdOrderModal && (
        <div
          className="fixed inset-0 z-[9996] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setCreatedOrderModal(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl text-center space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-7 h-7" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-900">Commande enregistrée</h3>
              <p className="text-sm font-mono font-bold text-[#F97316] mt-0.5">{createdOrderModal.order.order_ref}</p>
              <p className="text-xs text-slate-500 mt-1">
                Total : {formatFCFA(createdOrderModal.order.total_xof, tenant.currency)} • Solde restant :{' '}
                {formatFCFA(createdOrderModal.order.balance_xof, tenant.currency)}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2 pt-2">
              <button
                type="button"
                onClick={() =>
                  printOrderDocument({
                    tenant,
                    order: createdOrderModal.order,
                    items: createdOrderModal.items,
                    invoiceNumber: createdOrderModal.invoice_number,
                    format: 'thermal80',
                  })
                }
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#111827] py-2.5 text-xs font-semibold text-white"
              >
                <Printer className="w-4 h-4" />
                Ticket 80mm
              </button>
              <button
                type="button"
                onClick={() =>
                  printOrderDocument({
                    tenant,
                    order: createdOrderModal.order,
                    items: createdOrderModal.items,
                    invoiceNumber: createdOrderModal.invoice_number,
                    format: 'a4',
                  })
                }
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white py-2.5 text-xs font-semibold text-slate-700"
              >
                <FileText className="w-4 h-4" />
                Facture A4
              </button>
              <button
                type="button"
                onClick={() => printGarmentTags(tenant, createdOrderModal.order, createdOrderModal.items)}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white py-2.5 text-xs font-semibold text-slate-700"
              >
                <Tag className="w-4 h-4 text-[#F97316]" />
                Étiquettes QR
              </button>
              {createdOrderModal.whatsapp_url && (
                <a
                  href={createdOrderModal.whatsapp_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#16A34A] py-2.5 text-xs font-semibold text-white"
                >
                  <MessageCircle className="w-4 h-4" />
                  WhatsApp
                </a>
              )}
            </div>
            <button
              type="button"
              onClick={() => setCreatedOrderModal(null)}
              className="w-full rounded-xl bg-slate-100 py-2 text-xs font-semibold text-slate-700"
            >
              Fermer
            </button>
          </div>
        </div>
      )}

      {/* Drawer Détail Commande */}
      {detailOrder && (
        <div
          className="fixed inset-0 z-[9990] bg-slate-950/60 backdrop-blur-sm flex justify-end"
          onClick={() => setDetailOrder(null)}
        >
          <div
            className="bg-white w-full max-w-2xl h-full overflow-y-auto p-6 space-y-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between border-b border-slate-200 pb-4">
              <div>
                <div className="font-mono text-xs font-bold text-[#F97316]">{detailOrder.order.order_ref}</div>
                <h2 className="text-xl font-bold text-slate-900">
                  {detailOrder.order.customer_first_name} {detailOrder.order.customer_last_name}
                </h2>
                <p className="text-xs text-slate-500">
                  Déposé le {formatDateFr(detailOrder.order.deposited_at, true)} • Retrait prévu le{' '}
                  {formatDateFr(detailOrder.order.expected_ready_at)}
                </p>
              </div>
              <button type="button" onClick={() => setDetailOrder(null)} className="p-2 rounded-lg hover:bg-slate-100">
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Impression rapide */}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  printOrderDocument({
                    tenant,
                    order: detailOrder.order,
                    items: detailOrder.items,
                    invoiceNumber: detailOrder.invoice?.invoice_number,
                    format: 'a4',
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#111827] px-3 py-2 text-xs font-semibold text-white"
              >
                <FileText className="w-3.5 h-3.5" />
                Facture A4 / PDF
              </button>
              <button
                type="button"
                onClick={() =>
                  printOrderDocument({
                    tenant,
                    order: detailOrder.order,
                    items: detailOrder.items,
                    invoiceNumber: detailOrder.invoice?.invoice_number,
                    format: 'thermal80',
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700"
              >
                <Printer className="w-3.5 h-3.5" />
                Ticket 80mm
              </button>
              <button
                type="button"
                onClick={() =>
                  printOrderDocument({
                    tenant,
                    order: detailOrder.order,
                    items: detailOrder.items,
                    invoiceNumber: detailOrder.invoice?.invoice_number,
                    format: 'thermal58',
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700"
              >
                <Printer className="w-3.5 h-3.5" />
                Ticket 58mm
              </button>
              <button
                type="button"
                onClick={() => printGarmentTags(tenant, detailOrder.order, detailOrder.items)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-orange-300 bg-orange-50 px-3 py-2 text-xs font-semibold text-[#F97316]"
              >
                <Tag className="w-3.5 h-3.5" />
                Étiquettes vêtements
              </button>
            </div>

            {/* Articles */}
            <div className="rounded-xl border border-slate-200 overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <th className="py-2.5 px-3">Étiquette</th>
                    <th className="py-2.5 px-3">Vêtement & service</th>
                    <th className="py-2.5 px-3">Qté / Remis</th>
                    <th className="py-2.5 px-3 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {detailOrder.items.map((it: any) => (
                    <tr key={it.id}>
                      <td className="py-2.5 px-3 font-mono text-[11px]">{it.item_tag_code}</td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-900">{it.garment_name}</div>
                        <div className="text-slate-500">{it.service_name}</div>
                      </td>
                      <td className="py-2.5 px-3">
                        {it.quantity} ({it.picked_up_qty} remis)
                      </td>
                      <td className="py-2.5 px-3 text-right font-bold">
                        {formatFCFA(it.line_total_xof, tenant.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Résumé montants */}
            <div className="grid grid-cols-3 gap-3 text-center">
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                <div className="text-xs text-slate-500">Total</div>
                <div className="text-base font-bold text-slate-900">
                  {formatFCFA(detailOrder.order.total_xof, tenant.currency)}
                </div>
              </div>
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3">
                <div className="text-xs text-emerald-700">Payé</div>
                <div className="text-base font-bold text-emerald-800">
                  {formatFCFA(detailOrder.order.paid_xof, tenant.currency)}
                </div>
              </div>
              <div className="rounded-xl bg-red-50 border border-red-200 p-3">
                <div className="text-xs text-red-700">Solde restant</div>
                <div className="text-base font-bold text-red-800">
                  {formatFCFA(detailOrder.order.balance_xof, tenant.currency)}
                </div>
              </div>
            </div>

            {/* Historique des transitions */}
            <div className="space-y-2">
              <h3 className="text-sm font-bold text-slate-900">Historique des statuts</h3>
              <div className="space-y-1.5">
                {(detailOrder.history || []).map((h: any) => (
                  <div key={h.id} className="text-xs border-l-2 border-[#F97316] pl-3 py-1">
                    <span className="font-bold text-slate-800">
                      {ORDER_STATUS_META[h.new_status]?.label || h.new_status}
                    </span>
                    {h.comment && <span className="text-slate-600"> — {h.comment}</span>}
                    <div className="text-[11px] text-slate-400">
                      {h.actor_name} • {formatDateFr(h.created_at, true)}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Annulation tracée */}
            {detailOrder.order.status !== 'cancelled' && detailOrder.order.status !== 'picked_up' && (
              <div className="pt-3 border-t border-slate-200">
                {!showCancelBox ? (
                  <button
                    type="button"
                    onClick={() => setShowCancelBox(true)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-600 hover:underline"
                  >
                    <XCircle className="w-4 h-4" />
                    Annuler cette commande (motif obligatoire)
                  </button>
                ) : (
                  <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 space-y-2.5">
                    <div className="text-xs font-bold text-red-800">Motif d’annulation obligatoire</div>
                    {cancelError && <div className="text-xs font-semibold text-red-700">{cancelError}</div>}
                    <input
                      type="text"
                      value={cancelReason}
                      onChange={(e) => {
                        setCancelReason(e.target.value);
                        if (cancelError) setCancelError('');
                      }}
                      placeholder="Ex : Erreur de saisie, demande du client..."
                      className="w-full rounded-lg border border-red-300 bg-white px-3 py-2 text-xs"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={handleCancelOrder}
                        className="rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
                      >
                        Confirmer l’annulation
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowCancelBox(false);
                          setCancelError('');
                        }}
                        className="rounded-lg bg-white border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Fermer
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
