import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Columns,
  MessageCircle,
  PackageCheck,
  QrCode,
  RefreshCw,
  Table2,
  X,
} from 'lucide-react';
import { lavaPressingApi } from '../../services/lavaPressingApi';
import { ORDER_STATUS_META, PAYMENT_METHOD_LABELS, formatDateFr, formatFCFA } from './assets';
import { LpOrder, LpTenant } from './types';

interface WorkflowPickupPanelProps {
  tenant: LpTenant;
  mode: 'workflow' | 'pickups';
  onOpenScanner: () => void;
}

const KANBAN_COLUMNS = [
  { key: 'received', label: 'Réception', next: 'washing' },
  { key: 'pending', label: 'En attente', next: 'washing' },
  { key: 'washing', label: 'Lavage', next: 'drying' },
  { key: 'dry_cleaning', label: 'À sec', next: 'ironing' },
  { key: 'drying', label: 'Séchage', next: 'ironing' },
  { key: 'ironing', label: 'Repassage', next: 'quality_check' },
  { key: 'quality_check', label: 'Contrôle qualité', next: 'ready' },
  { key: 'ready', label: 'Prêt', next: 'picked_up' },
];

export const WorkflowPickupPanel: React.FC<WorkflowPickupPanelProps> = ({ tenant, mode, onOpenScanner }) => {
  const [orders, setOrders] = useState<LpOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<'kanban' | 'table'>('kanban');
  const [toast, setToast] = useState<{ msg: string; whatsapp?: string } | null>(null);
  const [actionError, setActionError] = useState('');

  // Modale contrôle qualité
  const [qcOrder, setQcOrder] = useState<LpOrder | null>(null);
  const [qcChecks, setQcChecks] = useState({
    all_items_present: true,
    no_residual_stains: true,
    ironing_ok: true,
    folding_ok: true,
    tags_verified: true,
    notes: '',
    mark_ready: true,
  });

  // Modale retrait (total ou partiel)
  const [pickupDetail, setPickupDetail] = useState<any>(null);
  const [pickupQtys, setPickupQtys] = useState<Record<string, number>>({});
  const [pickupPayAmount, setPickupPayAmount] = useState(0);
  const [pickupPayMethod, setPickupPayMethod] = useState('cash');
  const [submitting, setSubmitting] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await lavaPressingApi.listOrders();
      setOrders((res.orders || []).filter((o: LpOrder) => o.status !== 'cancelled'));
    } catch {
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [mode]);

  const advanceStatus = async (order: LpOrder, nextStatus: string) => {
    if (nextStatus === 'ready') {
      setQcOrder(order);
      return;
    }
    if (nextStatus === 'picked_up') {
      openPickupModal(order.id);
      return;
    }
    setActionError('');
    try {
      const res = await lavaPressingApi.changeOrderStatus(order.id, nextStatus);
      setToast({
        msg: `${order.order_ref} déplacée vers « ${ORDER_STATUS_META[nextStatus]?.label || nextStatus} ».`,
        whatsapp: res.whatsapp_url || undefined,
      });
      load();
    } catch (err: any) {
      setActionError(err?.message || 'Erreur lors du changement de statut.');
    }
  };

  const submitQc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!qcOrder) return;
    setSubmitting(true);
    setActionError('');
    try {
      const res = await lavaPressingApi.submitQualityCheck(qcOrder.id, qcChecks);
      setToast({
        msg: `Contrôle qualité validé pour ${qcOrder.order_ref}${qcChecks.mark_ready ? ' — Client notifié !' : ''}`,
        whatsapp: res.whatsapp_url || undefined,
      });
      setQcOrder(null);
      load();
    } catch (err: any) {
      setActionError(err?.message || 'Erreur lors du contrôle qualité.');
    } finally {
      setSubmitting(false);
    }
  };

  const openPickupModal = async (orderId: string) => {
    try {
      const res = await lavaPressingApi.getOrderDetail(orderId);
      setPickupDetail(res);
      const map: Record<string, number> = {};
      for (const it of res.items || []) {
        map[it.id] = Math.max(0, Number(it.quantity) - Number(it.picked_up_qty || 0));
      }
      setPickupQtys(map);
      setPickupPayAmount(Number(res.order.balance_xof || 0));
    } catch {}
  };

  const submitPickup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pickupDetail) return;
    setSubmitting(true);
    try {
      const itemsPayload = Object.entries(pickupQtys)
        .filter(([, q]) => q > 0)
        .map(([item_id, qty]) => ({ item_id, qty }));
      const res = await lavaPressingApi.confirmPickup(pickupDetail.order.id, {
        items: itemsPayload,
        payment_amount_xof: pickupPayAmount,
        payment_method: pickupPayMethod,
      });
      setToast({
        msg: res.all_picked_up
          ? `Retrait intégral confirmé pour ${pickupDetail.order.order_ref}.`
          : `Retrait partiel enregistré pour ${pickupDetail.order.order_ref}.`,
        whatsapp: res.whatsapp_url || undefined,
      });
      setPickupDetail(null);
      load();
    } catch (err: any) {
      setActionError(err?.message || 'Erreur lors de la validation du retrait.');
    } finally {
      setSubmitting(false);
    }
  };

  const readyOrders = orders.filter((o) => ['ready', 'partially_picked_up'].includes(o.status));

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#172033]">
            {mode === 'pickups' ? 'Retrait des vêtements' : 'Suivi du traitement'}
          </h1>
          <p className="text-sm text-slate-500">
            {mode === 'pickups'
              ? 'Scannez le QR Code client, encaissez le solde éventuel et validez le retrait total ou partiel.'
              : 'Faites avancer chaque commande étape par étape avec contrôle qualité et notification automatique.'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenScanner}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#F97316] px-4 py-2 text-xs font-semibold text-white hover:bg-orange-600"
          >
            <QrCode className="w-4 h-4" />
            Scanner QR
          </button>
          {mode === 'workflow' && (
            <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1">
              <button
                type="button"
                onClick={() => setViewMode('kanban')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                  viewMode === 'kanban' ? 'bg-[#111827] text-white' : 'text-slate-600'
                }`}
              >
                <Columns className="w-3.5 h-3.5" />
                Kanban
              </button>
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                  viewMode === 'table' ? 'bg-[#111827] text-white' : 'text-slate-600'
                }`}
              >
                <Table2 className="w-3.5 h-3.5" />
                Tableau
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={load}
            className="p-2 rounded-lg border border-slate-200 bg-white text-slate-600"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {actionError && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-center justify-between gap-2 text-xs font-semibold text-red-700">
          <span>{actionError}</span>
          <button type="button" onClick={() => setActionError('')} className="p-1 text-red-600 hover:text-red-900">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {toast && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-800">
          <div className="flex items-center gap-2 font-semibold">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>{toast.msg}</span>
          </div>
          <div className="flex items-center gap-2">
            {toast.whatsapp && (
              <a
                href={toast.whatsapp}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-lg bg-[#16A34A] px-3 py-1.5 text-xs font-semibold text-white"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                Prévenir sur WhatsApp
              </a>
            )}
            <button type="button" onClick={() => setToast(null)} className="p-1 text-emerald-700">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* MODE RETRAITS */}
      {mode === 'pickups' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {readyOrders.length === 0 ? (
            <div className="col-span-full rounded-2xl bg-white border border-slate-200 p-12 text-center space-y-2">
              <PackageCheck className="w-10 h-10 text-slate-300 mx-auto" />
              <div className="text-sm font-semibold text-slate-700">Aucune commande en attente de retrait</div>
              <p className="text-xs text-slate-500">
                Dès qu’une commande passe au statut « Prêt à récupérer », elle apparaît ici pour remise au client.
              </p>
            </div>
          ) : (
            readyOrders.map((o) => (
              <div key={o.id} className="rounded-xl bg-white border border-slate-200 p-5 flex flex-col justify-between gap-4 shadow-sm">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-bold text-[#F97316]">{o.order_ref}</span>
                    <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                      {ORDER_STATUS_META[o.status]?.label}
                    </span>
                  </div>
                  <div className="text-base font-bold text-slate-900">
                    {o.customer_first_name} {o.customer_last_name}
                  </div>
                  <div className="text-xs text-slate-500">
                    {o.customer_phone} • {o.items_count} vêtement(s)
                  </div>
                  <div className="flex justify-between pt-2 border-t border-slate-100 text-xs">
                    <span className="text-slate-500">Total : {formatFCFA(o.total_xof, tenant.currency)}</span>
                    <span className={`font-bold ${o.balance_xof > 0 ? 'text-red-600' : 'text-emerald-600'}`}>
                      {o.balance_xof > 0 ? `Reste ${formatFCFA(o.balance_xof, tenant.currency)}` : 'Soldé'}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => openPickupModal(o.id)}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#111827] py-2.5 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <PackageCheck className="w-4 h-4 text-[#FB923C]" />
                  Remettre au client (Total / Partiel)
                </button>
              </div>
            ))
          )}
        </div>
      ) : viewMode === 'kanban' ? (
        /* VUE KANBAN */
        <div className="flex gap-3.5 overflow-x-auto pb-3">
          {KANBAN_COLUMNS.map((col) => {
            const colOrders = orders.filter((o) => o.status === col.key);
            const meta = ORDER_STATUS_META[col.key];
            return (
              <div
                key={col.key}
                className="w-72 shrink-0 rounded-xl bg-slate-100/80 border border-slate-200/80 p-3 flex flex-col gap-2.5"
              >
                <div className="flex items-center justify-between px-1">
                  <span className="text-xs font-bold uppercase tracking-wide text-slate-700">{col.label}</span>
                  <span
                    className="rounded-full px-2 py-0.5 text-[11px] font-bold"
                    style={{ backgroundColor: meta.bg, color: meta.text }}
                  >
                    {colOrders.length}
                  </span>
                </div>
                <div className="space-y-2.5 min-h-[120px]">
                  {colOrders.map((o) => (
                    <div
                      key={o.id}
                      className="rounded-xl bg-white border border-slate-200 p-3.5 shadow-sm space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-xs font-bold text-slate-900">{o.order_ref}</span>
                        {o.priority !== 'normal' && (
                          <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-700 uppercase">
                            {o.priority}
                          </span>
                        )}
                      </div>
                      <div className="text-xs font-semibold text-slate-800">
                        {o.customer_first_name} {o.customer_last_name}
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span>{o.items_count} pièces</span>
                        <span className={o.is_delayed ? 'text-red-600 font-bold' : ''}>
                          Prévu {formatDateFr(o.expected_ready_at)}
                        </span>
                      </div>
                      <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                        <span className={`text-[11px] font-bold ${o.balance_xof > 0 ? 'text-red-600' : 'text-emerald-600'}`}>
                          {o.balance_xof > 0 ? `Reste ${formatFCFA(o.balance_xof, tenant.currency)}` : 'Payé'}
                        </span>
                        <button
                          type="button"
                          onClick={() => advanceStatus(o, col.next)}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#F97316] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-orange-600"
                        >
                          {col.next === 'ready' ? 'Contrôle & Prêt' : col.next === 'picked_up' ? 'Retrait' : 'Étape suiv.'}
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* VUE TABLEAU */
        <div className="rounded-xl bg-white border border-slate-200 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500 uppercase">
                <th className="py-3 px-4">Référence</th>
                <th className="py-3 px-4">Client</th>
                <th className="py-3 px-4">Étape actuelle</th>
                <th className="py-3 px-4">Changer d’étape</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {orders.map((o) => (
                <tr key={o.id}>
                  <td className="py-3 px-4 font-mono font-bold text-slate-900">{o.order_ref}</td>
                  <td className="py-3 px-4">
                    {o.customer_first_name} {o.customer_last_name}
                  </td>
                  <td className="py-3 px-4">
                    <span
                      className="rounded-full px-2.5 py-0.5 text-xs font-semibold"
                      style={{
                        backgroundColor: ORDER_STATUS_META[o.status]?.bg,
                        color: ORDER_STATUS_META[o.status]?.text,
                      }}
                    >
                      {ORDER_STATUS_META[o.status]?.label || o.status}
                    </span>
                  </td>
                  <td className="py-3 px-4">
                    <select
                      value={o.status}
                      onChange={(e) => advanceStatus(o, e.target.value)}
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white"
                    >
                      {Object.entries(ORDER_STATUS_META)
                        .filter(([k]) => k !== 'cancelled')
                        .map(([k, v]) => (
                          <option key={k} value={k}>
                            {v.label}
                          </option>
                        ))}
                    </select>
                  </td>
                  <td className="py-3 px-4 text-right space-x-1.5">
                    <button
                      type="button"
                      onClick={() => setQcOrder(o)}
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700"
                    >
                      Qualité
                    </button>
                    <button
                      type="button"
                      onClick={() => openPickupModal(o.id)}
                      className="rounded-lg bg-[#111827] px-2.5 py-1.5 text-xs font-semibold text-white"
                    >
                      Retrait
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Modal Contrôle Qualité */}
      {qcOrder && (
        <div
          className="fixed inset-0 z-[9995] bg-slate-950/65 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setQcOrder(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ClipboardCheck className="w-5 h-5 text-[#F97316]" />
                <h3 className="text-base font-bold text-slate-900">Contrôle qualité — {qcOrder.order_ref}</h3>
              </div>
              <button type="button" onClick={() => setQcOrder(null)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <form onSubmit={submitQc} className="space-y-3 text-sm">
              {[
                { key: 'all_items_present', label: 'Tous les vêtements déposés sont présents' },
                { key: 'no_residual_stains', label: 'Absence de taches résiduelles signalées' },
                { key: 'ironing_ok', label: 'Repassage conforme aux standards' },
                { key: 'folding_ok', label: 'Pliage / mise sur cintre et housse vérifiés' },
                { key: 'tags_verified', label: 'Étiquettes d’identification vérifiées' },
              ].map((item) => (
                <label key={item.key} className="flex items-center gap-2.5 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={(qcChecks as any)[item.key]}
                    onChange={(e) => setQcChecks({ ...qcChecks, [item.key]: e.target.checked })}
                  />
                  <span>{item.label}</span>
                </label>
              ))}
              <textarea
                rows={2}
                value={qcChecks.notes}
                onChange={(e) => setQcChecks({ ...qcChecks, notes: e.target.value })}
                placeholder="Observations qualité (facultatif)..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <label className="flex items-center gap-2 text-xs font-bold text-emerald-700 bg-emerald-50 rounded-lg p-2.5">
                <input
                  type="checkbox"
                  checked={qcChecks.mark_ready}
                  onChange={(e) => setQcChecks({ ...qcChecks, mark_ready: e.target.checked })}
                />
                Passer automatiquement en « Prêt à récupérer » et notifier le client
              </label>
              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-xl bg-[#F97316] py-2.5 text-xs font-semibold text-white hover:bg-orange-600"
              >
                {submitting ? 'Validation...' : 'Valider le contrôle qualité'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Modal Retrait Total ou Partiel */}
      {pickupDetail && (
        <div
          className="fixed inset-0 z-[9995] bg-slate-950/65 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPickupDetail(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Confirmation de retrait — {pickupDetail.order.order_ref}
                </h3>
                <p className="text-xs text-slate-500">
                  {pickupDetail.order.customer_first_name} {pickupDetail.order.customer_last_name}
                </p>
              </div>
              <button type="button" onClick={() => setPickupDetail(null)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <form onSubmit={submitPickup} className="space-y-4">
              <div className="space-y-2">
                <div className="text-xs font-bold uppercase text-slate-600">Vêtements à remettre maintenant</div>
                {pickupDetail.items.map((it: any) => {
                  const remainingQty = Math.max(0, Number(it.quantity) - Number(it.picked_up_qty || 0));
                  return (
                    <div
                      key={it.id}
                      className="flex items-center justify-between rounded-lg border border-slate-200 p-3 text-xs"
                    >
                      <div>
                        <div className="font-semibold text-slate-900">{it.garment_name}</div>
                        <div className="text-slate-500">
                          Déposé : {it.quantity} • Déjà remis : {it.picked_up_qty || 0}
                        </div>
                      </div>
                      <input
                        type="number"
                        min={0}
                        max={remainingQty}
                        disabled={remainingQty === 0}
                        value={pickupQtys[it.id] ?? 0}
                        onChange={(e) =>
                          setPickupQtys({
                            ...pickupQtys,
                            [it.id]: Math.min(remainingQty, Math.max(0, Number(e.target.value))),
                          })
                        }
                        className="w-16 rounded-lg border border-slate-300 px-2 py-1 text-center font-bold"
                      />
                    </div>
                  );
                })}
              </div>

              {Number(pickupDetail.order.balance_xof || 0) > 0 && (
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 space-y-2.5">
                  <div className="text-xs font-bold text-amber-900">
                    Solde restant dû : {formatFCFA(pickupDetail.order.balance_xof, tenant.currency)}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      min={0}
                      max={pickupDetail.order.balance_xof}
                      value={pickupPayAmount}
                      onChange={(e) => setPickupPayAmount(Math.max(0, Number(e.target.value)))}
                      className="rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-bold"
                    />
                    <select
                      value={pickupPayMethod}
                      onChange={(e) => setPickupPayMethod(e.target.value)}
                      className="rounded-lg border border-amber-300 bg-white px-2.5 py-2 text-xs"
                    >
                      {Object.entries(PAYMENT_METHOD_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-xl bg-[#16A34A] py-2.5 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                {submitting ? 'Confirmation...' : 'Confirmer la remise des vêtements'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
