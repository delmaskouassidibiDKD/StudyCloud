import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  ClipboardCheck,
  Columns,
  MessageCircle,
  PackageCheck,
  QrCode,
  RefreshCw,
  Table2,
} from 'lucide-react';
import { lavaPressingApi } from '../../services/lavaPressingApi';
import { ORDER_STATUS_META, PAYMENT_METHOD_LABELS, formatDateFr, formatFCFA } from './assets';
import { LpModal } from './LpModal';
import {
  LP_BTN_DARK,
  LP_BTN_PRIMARY,
  LP_BTN_SECONDARY,
  LP_CARD,
  LP_INPUT,
  LP_SELECT,
  LpBanner,
  LpEmptyState,
  LpPageHeader,
  LpSegmentedTabs,
} from './LpUi';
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
      <LpPageHeader
        title={mode === 'pickups' ? 'Retrait des vêtements' : 'Suivi atelier'}
        subtitle={
          mode === 'pickups'
            ? 'Scannez le QR Code client, encaissez le solde éventuel et validez le retrait total ou partiel.'
            : 'Faites avancer chaque commande étape par étape avec contrôle qualité et notification client.'
        }
        actions={
          <>
            {mode === 'workflow' && (
              <LpSegmentedTabs
                value={viewMode}
                onChange={setViewMode}
                tabs={[
                  { id: 'kanban', label: 'Colonnes', icon: Columns },
                  { id: 'table', label: 'Tableau', icon: Table2 },
                ]}
              />
            )}
            <button type="button" onClick={onOpenScanner} className={LP_BTN_PRIMARY}>
              <QrCode className="w-4 h-4" />
              Scanner QR
            </button>
            <button type="button" onClick={load} className={LP_BTN_SECONDARY} title="Actualiser">
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </>
        }
      />

      {actionError && <LpBanner tone="error" message={actionError} onClose={() => setActionError('')} />}

      {toast && (
        <LpBanner
          tone="success"
          message={toast.msg}
          onClose={() => setToast(null)}
          action={
            toast.whatsapp && (
              <a
                href={toast.whatsapp}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                Prévenir sur WhatsApp
              </a>
            )
          }
        />
      )}

      {/* MODE RETRAITS */}
      {mode === 'pickups' ? (
        readyOrders.length === 0 ? (
          <div className={LP_CARD}>
            <LpEmptyState
              icon={<PackageCheck className="w-5 h-5" />}
              title="Aucune commande en attente de retrait"
              description="Dès qu’une commande passe au statut « Prêt à récupérer », elle apparaît ici pour la remise au client."
            />
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {readyOrders.map((o) => (
              <div key={o.id} className={`${LP_CARD} p-5 flex flex-col justify-between gap-4`}>
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-[#EA580C]">{o.order_ref}</span>
                    <span className="rounded-lg bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
                      {ORDER_STATUS_META[o.status]?.label}
                    </span>
                  </div>
                  <div className="text-base font-bold text-slate-900">
                    {o.customer_first_name} {o.customer_last_name}
                  </div>
                  <div className="text-xs text-slate-500 tabular-nums">
                    {o.customer_phone} · {o.items_count} vêtement(s)
                  </div>
                  <div className="flex justify-between pt-2.5 border-t border-slate-100 text-xs tabular-nums">
                    <span className="text-slate-500">Total : {formatFCFA(o.total_xof, tenant.currency)}</span>
                    <span className={`font-bold ${o.balance_xof > 0 ? 'text-red-600' : 'text-emerald-600'}`}>
                      {o.balance_xof > 0 ? `Reste ${formatFCFA(o.balance_xof, tenant.currency)}` : 'Soldé'}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => openPickupModal(o.id)}
                  className={`w-full ${LP_BTN_DARK}`}
                >
                  <PackageCheck className="w-4 h-4 text-[#FB923C]" />
                  Remettre au client
                </button>
              </div>
            ))}
          </div>
        )
      ) : viewMode === 'kanban' ? (
        /* VUE COLONNES KANBAN */
        <div className="flex gap-4 overflow-x-auto pb-3">
          {KANBAN_COLUMNS.map((col) => {
            const colOrders = orders.filter((o) => o.status === col.key);
            const meta = ORDER_STATUS_META[col.key];
            return (
              <div
                key={col.key}
                className="w-72 shrink-0 rounded-2xl bg-slate-100/80 border border-slate-200/80 p-3 flex flex-col gap-3"
              >
                <div className="flex items-center justify-between px-1.5">
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: meta.text }} />
                    <span className="text-xs font-bold text-slate-800">{col.label}</span>
                  </div>
                  <span className="text-xs font-mono font-bold text-slate-500 tabular-nums">{colOrders.length}</span>
                </div>
                <div className="space-y-2.5 min-h-[140px]">
                  {colOrders.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-[11px] text-slate-400">
                      Aucune commande
                    </div>
                  ) : (
                    colOrders.map((o) => (
                      <div key={o.id} className={`${LP_CARD} p-3.5 space-y-2.5`}>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs font-bold text-slate-900">{o.order_ref}</span>
                          {o.priority !== 'normal' && (
                            <span className="rounded-md bg-red-50 px-1.5 py-0.5 text-[10px] font-bold text-red-700">
                              {o.priority === 'express' ? 'Express' : 'Urgent'}
                            </span>
                          )}
                        </div>
                        <div className="text-xs font-semibold text-slate-800">
                          {o.customer_first_name} {o.customer_last_name}
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
                          <span>{o.items_count} pièces</span>
                          <span className={o.is_delayed ? 'text-red-600 font-bold' : ''}>
                            Prévu {formatDateFr(o.expected_ready_at)}
                          </span>
                        </div>
                        <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                          <span
                            className={`text-[11px] font-bold tabular-nums ${
                              o.balance_xof > 0 ? 'text-red-600' : 'text-emerald-600'
                            }`}
                          >
                            {o.balance_xof > 0 ? `Reste ${formatFCFA(o.balance_xof, tenant.currency)}` : 'Soldé'}
                          </span>
                          <button
                            type="button"
                            onClick={() => advanceStatus(o, col.next)}
                            className="inline-flex items-center gap-1 rounded-xl bg-[#EA580C] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#C2410C] transition-colors"
                          >
                            {col.next === 'ready'
                              ? 'Contrôle & Prêt'
                              : col.next === 'picked_up'
                              ? 'Retrait'
                              : 'Suivant'}
                            <ArrowRight className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* VUE TABLEAU */
        <div className={`${LP_CARD} overflow-hidden`}>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200/80 text-xs font-semibold text-slate-500">
                  <th className="py-3 px-4">Référence</th>
                  <th className="py-3 px-4">Client</th>
                  <th className="py-3 px-4">Étape actuelle</th>
                  <th className="py-3 px-4">Changer d’étape</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {orders.map((o) => (
                  <tr key={o.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3.5 px-4 font-mono font-bold text-slate-900">{o.order_ref}</td>
                    <td className="py-3.5 px-4 font-medium text-slate-800">
                      {o.customer_first_name} {o.customer_last_name}
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className="rounded-lg px-2.5 py-1 text-xs font-semibold"
                        style={{
                          backgroundColor: ORDER_STATUS_META[o.status]?.bg,
                          color: ORDER_STATUS_META[o.status]?.text,
                        }}
                      >
                        {ORDER_STATUS_META[o.status]?.label || o.status}
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      <select
                        value={o.status}
                        onChange={(e) => advanceStatus(o, e.target.value)}
                        className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-[#EA580C] focus:outline-none"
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
                    <td className="py-3.5 px-4 text-right space-x-1.5">
                      <button type="button" onClick={() => setQcOrder(o)} className={LP_BTN_SECONDARY}>
                        Qualité
                      </button>
                      <button type="button" onClick={() => openPickupModal(o.id)} className={LP_BTN_DARK}>
                        Retrait
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal Contrôle Qualité */}
      <LpModal
        open={Boolean(qcOrder)}
        onClose={() => setQcOrder(null)}
        title={`Contrôle qualité — ${qcOrder?.order_ref || ''}`}
        subtitle="Vérifiez chaque point avant de notifier le client"
        icon={<ClipboardCheck className="w-5 h-5" />}
        maxWidth="md"
      >
        <form onSubmit={submitQc} className="space-y-3.5">
          <div className="space-y-2.5">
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
                  className="rounded border-slate-300 accent-[#EA580C]"
                />
                <span>{item.label}</span>
              </label>
            ))}
          </div>
          <textarea
            rows={2}
            value={qcChecks.notes}
            onChange={(e) => setQcChecks({ ...qcChecks, notes: e.target.value })}
            placeholder="Observations qualité (facultatif)..."
            className={LP_INPUT}
          />
          <label className="flex items-center gap-2.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200/80 rounded-xl p-3 cursor-pointer">
            <input
              type="checkbox"
              checked={qcChecks.mark_ready}
              onChange={(e) => setQcChecks({ ...qcChecks, mark_ready: e.target.checked })}
              className="rounded border-emerald-300 accent-emerald-600"
            />
            Passer en « Prêt à récupérer » et notifier le client
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setQcOrder(null)} className={LP_BTN_SECONDARY}>
              Annuler
            </button>
            <button type="submit" disabled={submitting} className={LP_BTN_PRIMARY}>
              {submitting ? 'Validation...' : 'Valider le contrôle qualité'}
            </button>
          </div>
        </form>
      </LpModal>

      {/* Modal Retrait Total ou Partiel */}
      <LpModal
        open={Boolean(pickupDetail)}
        onClose={() => setPickupDetail(null)}
        title={`Remise au client — ${pickupDetail?.order?.order_ref || ''}`}
        subtitle={
          pickupDetail
            ? `${pickupDetail.order.customer_first_name} ${pickupDetail.order.customer_last_name}`
            : ''
        }
        icon={<PackageCheck className="w-5 h-5" />}
        maxWidth="lg"
      >
        {pickupDetail && (
          <form onSubmit={submitPickup} className="space-y-4">
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-700">Vêtements à remettre maintenant</div>
              {pickupDetail.items.map((it: any) => {
                const remainingQty = Math.max(0, Number(it.quantity) - Number(it.picked_up_qty || 0));
                return (
                  <div
                    key={it.id}
                    className="flex items-center justify-between rounded-xl border border-slate-200 p-3 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-slate-900">{it.garment_name}</div>
                      <div className="text-slate-500 tabular-nums mt-0.5">
                        Déposé : {it.quantity} · Déjà remis : {it.picked_up_qty || 0}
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
                      className="w-16 rounded-xl border border-slate-200 px-2 py-1.5 text-center font-bold tabular-nums"
                    />
                  </div>
                );
              })}
            </div>

            {Number(pickupDetail.order.balance_xof || 0) > 0 && (
              <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 space-y-2.5">
                <div className="text-xs font-bold text-amber-900 tabular-nums">
                  Solde restant dû : {formatFCFA(pickupDetail.order.balance_xof, tenant.currency)}
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <input
                    type="number"
                    min={0}
                    max={pickupDetail.order.balance_xof}
                    value={pickupPayAmount}
                    onChange={(e) => setPickupPayAmount(Math.max(0, Number(e.target.value)))}
                    className={`${LP_INPUT} font-bold tabular-nums`}
                  />
                  <select
                    value={pickupPayMethod}
                    onChange={(e) => setPickupPayMethod(e.target.value)}
                    className={LP_SELECT}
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

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setPickupDetail(null)} className={LP_BTN_SECONDARY}>
                Annuler
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors disabled:opacity-50"
              >
                {submitting ? 'Confirmation...' : 'Confirmer la remise'}
              </button>
            </div>
          </form>
        )}
      </LpModal>
    </div>
  );
};
