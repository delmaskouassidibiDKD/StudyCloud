import React, { useEffect, useMemo, useState } from 'react';
import { Bell, MapPin, MessageCircle, Phone, Plus, RefreshCw, Send, Truck } from 'lucide-react';
import { lavaPressingApi } from '../../services/lavaPressingApi';
import { DELIVERY_STATUS_LABELS, formatDateFr, formatFCFA } from './assets';
import { LpModal } from './LpModal';
import {
  LP_BTN_PRIMARY,
  LP_BTN_SECONDARY,
  LP_CARD,
  LP_INPUT,
  LP_LABEL,
  LP_SELECT,
  LpBanner,
  LpCurrencySelector,
  LpCustomerSearchSelect,
  LpEmptyState,
  LpPageHeader,
  LpSegmentedTabs,
} from './LpUi';
import { LpActorInfo, LpCustomer, LpDelivery, LpEmployee, LpOrder, LpTenant } from './types';

interface DeliveryNotificationsPanelProps {
  tenant: LpTenant;
  actor: LpActorInfo;
  mode: 'delivery' | 'notifications';
  onRequestCreateCustomer?: () => void;
}

export const DeliveryNotificationsPanel: React.FC<DeliveryNotificationsPanelProps> = ({
  tenant,
  actor,
  mode,
  onRequestCreateCustomer,
}) => {
  const [deliveries, setDeliveries] = useState<LpDelivery[]>([]);
  const [orders, setOrders] = useState<LpOrder[]>([]);
  const [drivers, setDrivers] = useState<LpEmployee[]>([]);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [customers, setCustomers] = useState<LpCustomer[]>([]);
  const [loading, setLoading] = useState(true);

  const [deliveryFilter, setDeliveryFilter] = useState<'all' | 'active' | 'delivered'>('all');
  const [deliveryModalOpen, setDeliveryModalOpen] = useState(false);
  const [notifModalOpen, setNotifModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState('');

  const [delivForm, setDelivForm] = useState({
    order_id: '',
    address: '',
    phone: '',
    fee_xof: 1000,
    driver_employee_id: '',
  });
  const [notifForm, setNotifForm] = useState({
    customer_id: '',
    title: 'Vos vêtements sont prêts',
    message: '',
    send_email: true,
  });
  const [sentResult, setSentResult] = useState<{ msg: string; whatsapp?: string } | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      if (mode === 'delivery') {
        const [dRes, oRes, eRes] = await Promise.all([
          lavaPressingApi.listDeliveries(),
          actor.role === 'driver' ? Promise.resolve({ orders: [] }) : lavaPressingApi.listOrders().catch(() => ({ orders: [] })),
          actor.role === 'driver' ? Promise.resolve({ employees: [] }) : lavaPressingApi.listEmployees().catch(() => ({ employees: [] })),
        ]);
        setDeliveries(dRes.deliveries || []);
        setOrders((oRes.orders || []).filter((o: LpOrder) => !['picked_up', 'cancelled'].includes(o.status)));
        setDrivers((eRes.employees || []).filter((e: LpEmployee) => e.role === 'driver' && e.status === 'active'));
      } else {
        const [nRes, cRes] = await Promise.all([
          lavaPressingApi.listNotifications(),
          lavaPressingApi.listCustomers({ status: 'active' }).catch(() => ({ customers: [] })),
        ]);
        setNotifications(nRes.notifications || []);
        setCustomers(cRes.customers || []);
      }
    } catch {
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [mode]);

  const filteredDeliveries = useMemo(() => {
    if (deliveryFilter === 'delivered') return deliveries.filter((d) => d.status === 'delivered');
    if (deliveryFilter === 'active') return deliveries.filter((d) => d.status !== 'delivered' && d.status !== 'cancelled');
    return deliveries;
  }, [deliveries, deliveryFilter]);

  if (mode === 'delivery') {
    const activeCount = deliveries.filter((d) => d.status !== 'delivered' && d.status !== 'cancelled').length;
    const deliveredCount = deliveries.filter((d) => d.status === 'delivered').length;

    return (
      <div className="space-y-6">
        <LpPageHeader
          title="Gestion des livraisons"
          subtitle={
            actor.role === 'driver'
              ? 'Vue livreur dédiée : uniquement les courses qui vous sont assignées.'
              : 'Planifiez les livraisons à domicile, assignez un livreur et suivez la remise au client.'
          }
          actions={
            <>
              {actor.role !== 'driver' && (
                <button type="button" onClick={() => setDeliveryModalOpen(true)} className={LP_BTN_PRIMARY}>
                  <Plus className="w-4 h-4" />
                  Planifier une livraison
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

        {actionError && <LpBanner tone="error" message={actionError} onClose={() => setActionError('')} />}

        <LpSegmentedTabs
          value={deliveryFilter}
          onChange={setDeliveryFilter}
          tabs={[
            { id: 'all', label: 'Toutes', count: deliveries.length },
            { id: 'active', label: 'En cours', count: activeCount },
            { id: 'delivered', label: 'Livrées', count: deliveredCount },
          ]}
        />

        {filteredDeliveries.length === 0 ? (
          <div className={LP_CARD}>
            <LpEmptyState
              icon={<Truck className="w-5 h-5" />}
              title="Aucune livraison dans cette vue"
              description={
                actor.role === 'driver'
                  ? 'Aucune course ne vous est assignée pour le moment.'
                  : 'Planifiez une livraison pour une commande prête ou en cours de traitement.'
              }
              action={
                actor.role !== 'driver' ? (
                  <button type="button" onClick={() => setDeliveryModalOpen(true)} className={LP_BTN_PRIMARY}>
                    <Plus className="w-4 h-4" />
                    Planifier une livraison
                  </button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <div className="space-y-3">
            {filteredDeliveries.map((d) => {
              const st = DELIVERY_STATUS_LABELS[d.status] || DELIVERY_STATUS_LABELS.to_prepare;
              return (
                <div
                  key={d.id}
                  className={`${LP_CARD} p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4`}
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#EA580C]">{d.order_ref}</span>
                      <span
                        className="rounded-md px-2 py-0.5 text-[11px] font-semibold"
                        style={{ backgroundColor: st.bg, color: st.text }}
                      >
                        {st.label}
                      </span>
                    </div>
                    <div className="text-sm font-bold text-slate-900">
                      {d.customer_first_name} {d.customer_last_name}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>{d.address}</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="tabular-nums">{d.phone}</span>
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 pt-0.5 tabular-nums">
                      Livreur : <strong className="text-slate-700">{d.driver_name || 'Non assigné'}</strong> · Frais :{' '}
                      <span className="font-semibold text-slate-700">{formatFCFA(d.fee_xof, tenant.currency)}</span> · Solde commande :{' '}
                      <strong className={Number(d.balance_xof || 0) > 0 ? 'text-red-600' : 'text-emerald-600'}>
                        {formatFCFA(d.balance_xof || 0, tenant.currency)}
                      </strong>
                    </div>
                  </div>
                  <div className="shrink-0 sm:w-48">
                    <select
                      value={d.status}
                      onChange={async (e) => {
                        await lavaPressingApi.updateDelivery(d.id, { status: e.target.value });
                        load();
                      }}
                      className={`${LP_SELECT} py-2 text-xs font-semibold`}
                    >
                      {Object.entries(DELIVERY_STATUS_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <LpModal
          open={deliveryModalOpen}
          onClose={() => setDeliveryModalOpen(false)}
          title="Planifier une livraison"
          subtitle="Associez une commande, son adresse de remise et un livreur."
          icon={<Truck className="w-5 h-5" />}
          maxWidth="md"
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setSubmitting(true);
              setActionError('');
              try {
                await lavaPressingApi.createDelivery(delivForm);
                setDelivForm({ order_id: '', address: '', phone: '', fee_xof: 1000, driver_employee_id: '' });
                setDeliveryModalOpen(false);
                await load();
              } catch (err: any) {
                setActionError(err?.message || 'Erreur lors de la planification de la livraison.');
              } finally {
                setSubmitting(false);
              }
            }}
            className="space-y-4"
          >
            <div>
              <label className={LP_LABEL}>Commande à livrer *</label>
              <select
                required
                value={delivForm.order_id}
                onChange={(e) => {
                  const o = orders.find((x) => x.id === e.target.value);
                  setDelivForm({
                    ...delivForm,
                    order_id: e.target.value,
                    phone: o?.customer_phone || delivForm.phone,
                  });
                }}
                className={LP_SELECT}
              >
                <option value="">— Choisir une commande —</option>
                {orders.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.order_ref} — {o.customer_first_name} {o.customer_last_name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={LP_LABEL}>Adresse de livraison *</label>
              <input
                required
                type="text"
                value={delivForm.address}
                onChange={(e) => setDelivForm({ ...delivForm, address: e.target.value })}
                placeholder="Quartier, rue, repère..."
                className={LP_INPUT}
              />
            </div>
            <div>
              <label className={LP_LABEL}>Téléphone destinataire *</label>
              <input
                required
                type="tel"
                value={delivForm.phone}
                onChange={(e) => setDelivForm({ ...delivForm, phone: e.target.value })}
                placeholder="+225..."
                className={LP_INPUT}
              />
            </div>
            <div className="flex justify-end">
              <LpCurrencySelector variant="compact" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={LP_LABEL}>Frais ({tenant.currency})</label>
                <input
                  type="number"
                  min={0}
                  value={delivForm.fee_xof}
                  onChange={(e) => setDelivForm({ ...delivForm, fee_xof: Number(e.target.value) })}
                  className={`${LP_INPUT} tabular-nums`}
                />
              </div>
              <div>
                <label className={LP_LABEL}>Livreur</label>
                <select
                  value={delivForm.driver_employee_id}
                  onChange={(e) => setDelivForm({ ...delivForm, driver_employee_id: e.target.value })}
                  className={LP_SELECT}
                >
                  <option value="">Non assigné</option>
                  {drivers.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.first_name} {d.last_name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button type="button" onClick={() => setDeliveryModalOpen(false)} className={LP_BTN_SECONDARY}>
                Annuler
              </button>
              <button type="submit" disabled={submitting} className={LP_BTN_PRIMARY}>
                {submitting ? 'Création...' : 'Créer la livraison'}
              </button>
            </div>
          </form>
        </LpModal>
      </div>
    );
  }

  // MODE CENTRE DE NOTIFICATIONS
  return (
    <div className="space-y-6">
      <LpPageHeader
        title="Centre de notifications"
        subtitle="Prévenez vos clients par espace client, e-mail et lien WhatsApp en un clic."
        actions={
          <>
            <button type="button" onClick={() => setNotifModalOpen(true)} className={LP_BTN_PRIMARY}>
              <Send className="w-4 h-4" />
              Nouveau message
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

      {actionError && <LpBanner tone="error" message={actionError} onClose={() => setActionError('')} />}

      {sentResult && (
        <LpBanner
          tone="success"
          message={sentResult.msg}
          onClose={() => setSentResult(null)}
          action={
            sentResult.whatsapp ? (
              <a
                href={sentResult.whatsapp}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                Ouvrir dans WhatsApp
              </a>
            ) : undefined
          }
        />
      )}

      <div className={`${LP_CARD} overflow-hidden`}>
        <div className="px-5 py-3.5 border-b border-slate-300 flex items-center justify-between bg-slate-50/60">
          <span className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Bell className="w-4 h-4 text-[#EA580C]" />
            Historique des envois ({notifications.length})
          </span>
        </div>
        {notifications.length === 0 ? (
          <LpEmptyState
            icon={<Bell className="w-5 h-5" />}
            title="Aucune notification envoyée"
            description="Envoyez un message manuel à un client ou attendez les notifications automatiques de commandes prêtes."
            action={
              <button type="button" onClick={() => setNotifModalOpen(true)} className={LP_BTN_PRIMARY}>
                <Send className="w-4 h-4" />
                Envoyer un message
              </button>
            }
          />
        ) : (
          <div className="divide-y divide-slate-200">
            {notifications.map((n: any) => (
              <div key={n.id} className="p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-3 hover:bg-slate-50/60 transition-colors">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-slate-900">{n.title}</span>
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                      {n.channel}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">{n.message}</p>
                  <div className="text-[11px] text-slate-400 tabular-nums pt-0.5">
                    Destinataire : {n.customer_first_name} {n.customer_last_name} · {formatDateFr(n.created_at, true)}
                  </div>
                </div>
                {n.whatsapp_url && (
                  <a
                    href={n.whatsapp_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 shrink-0 hover:bg-emerald-100 transition-colors"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    WhatsApp
                  </a>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <LpModal
        open={notifModalOpen}
        onClose={() => setNotifModalOpen(false)}
        title="Envoyer un message à un client"
        subtitle="La notification s’affiche dans l’espace client et génère un lien WhatsApp prêt à envoyer."
        icon={<Send className="w-5 h-5" />}
        maxWidth="md"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setSubmitting(true);
            setActionError('');
            try {
              const res = await lavaPressingApi.sendNotification(notifForm);
              setSentResult({
                msg: `Notification enregistrée${res.emailSent ? ' et envoyée par e-mail' : ''}.`,
                whatsapp: res.whatsappUrl,
              });
              setNotifForm((prev) => ({ ...prev, message: '' }));
              setNotifModalOpen(false);
              await load();
            } catch (err: any) {
              setActionError(err?.message || 'Impossible d’envoyer la notification.');
            } finally {
              setSubmitting(false);
            }
          }}
          className="space-y-4"
        >
          <div>
            <label className={LP_LABEL}>Client destinataire *</label>
            <LpCustomerSearchSelect
              customers={customers}
              value={notifForm.customer_id}
              onChange={(cid) => setNotifForm({ ...notifForm, customer_id: cid })}
              required
              onAddCustomer={
                onRequestCreateCustomer
                  ? () => {
                      setNotifModalOpen(false);
                      onRequestCreateCustomer();
                    }
                  : undefined
              }
            />
          </div>
          <div>
            <label className={LP_LABEL}>Objet *</label>
            <input
              required
              type="text"
              value={notifForm.title}
              onChange={(e) => setNotifForm({ ...notifForm, title: e.target.value })}
              placeholder="Objet du message"
              className={LP_INPUT}
            />
          </div>
          <div>
            <label className={LP_LABEL}>Message *</label>
            <textarea
              required
              rows={4}
              value={notifForm.message}
              onChange={(e) => setNotifForm({ ...notifForm, message: e.target.value })}
              placeholder="Bonjour, vos vêtements sont prêts pour le retrait..."
              className={LP_INPUT}
            />
          </div>
          <label className="flex items-center gap-2.5 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={notifForm.send_email}
              onChange={(e) => setNotifForm({ ...notifForm, send_email: e.target.checked })}
              className="rounded border-slate-300 text-[#EA580C] focus:ring-[#EA580C]"
            />
            <span>Envoyer également par e-mail (si le client dispose d’une adresse)</span>
          </label>
          <div className="flex items-center justify-end gap-2 pt-2">
            <button type="button" onClick={() => setNotifModalOpen(false)} className={LP_BTN_SECONDARY}>
              Annuler
            </button>
            <button type="submit" disabled={submitting} className={LP_BTN_PRIMARY}>
              {submitting ? 'Envoi...' : 'Envoyer la notification'}
            </button>
          </div>
        </form>
      </LpModal>
    </div>
  );
};
