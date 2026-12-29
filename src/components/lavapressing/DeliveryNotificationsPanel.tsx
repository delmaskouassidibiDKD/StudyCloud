import React, { useEffect, useState } from 'react';
import { Bell, CheckCircle2, MapPin, MessageCircle, Phone, RefreshCw, Send, Truck } from 'lucide-react';
import { lavaPressingApi } from '../../services/lavaPressingApi';
import { DELIVERY_STATUS_LABELS, LP_ASSETS, formatDateFr, formatFCFA } from './assets';
import { LpActorInfo, LpCustomer, LpDelivery, LpEmployee, LpOrder, LpTenant } from './types';

interface DeliveryNotificationsPanelProps {
  tenant: LpTenant;
  actor: LpActorInfo;
  mode: 'delivery' | 'notifications';
}

export const DeliveryNotificationsPanel: React.FC<DeliveryNotificationsPanelProps> = ({ tenant, actor, mode }) => {
  const [deliveries, setDeliveries] = useState<LpDelivery[]>([]);
  const [orders, setOrders] = useState<LpOrder[]>([]);
  const [drivers, setDrivers] = useState<LpEmployee[]>([]);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [customers, setCustomers] = useState<LpCustomer[]>([]);
  const [loading, setLoading] = useState(true);

  const [delivForm, setDelivForm] = useState({ order_id: '', address: '', phone: '', fee_xof: 1000, driver_employee_id: '' });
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

  if (mode === 'delivery') {
    return (
      <div className="space-y-5">
        {/* Bannière livraison IMG-11 */}
        <div className="relative overflow-hidden rounded-2xl bg-[#111827] text-white p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <img
            src={LP_ASSETS.deliveryService}
            alt="Service de livraison Lava Pressing"
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).src = LP_ASSETS.deliveryFallback;
            }}
            className="absolute inset-0 w-full h-full object-cover opacity-25"
          />
          <div className="relative">
            <h1 className="text-2xl font-bold flex items-center gap-2">
              <Truck className="w-6 h-6 text-[#FB923C]" />
              Gestion des livraisons
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 mt-1">
              {actor.role === 'driver'
                ? 'Vue livreur dédiée : uniquement les courses qui vous sont assignées.'
                : 'Planifiez les livraisons à domicile, assignez un livreur et confirmez la remise.'}
            </p>
          </div>
          <button
            type="button"
            onClick={load}
            className="relative p-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white self-start"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {actor.role !== 'driver' && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await lavaPressingApi.createDelivery(delivForm);
                setDelivForm({ order_id: '', address: '', phone: '', fee_xof: 1000, driver_employee_id: '' });
                load();
              }}
              className="rounded-xl bg-white border border-slate-200 p-4 space-y-3 h-fit"
            >
              <h3 className="text-sm font-bold text-slate-900">Planifier une livraison</h3>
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
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white"
              >
                <option value="">— Choisir une commande —</option>
                {orders.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.order_ref} — {o.customer_first_name} {o.customer_last_name}
                  </option>
                ))}
              </select>
              <input
                required
                type="text"
                value={delivForm.address}
                onChange={(e) => setDelivForm({ ...delivForm, address: e.target.value })}
                placeholder="Adresse exacte de livraison"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                required
                type="tel"
                value={delivForm.phone}
                onChange={(e) => setDelivForm({ ...delivForm, phone: e.target.value })}
                placeholder="Téléphone destinataire"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  min={0}
                  value={delivForm.fee_xof}
                  onChange={(e) => setDelivForm({ ...delivForm, fee_xof: Number(e.target.value) })}
                  placeholder="Frais"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
                <select
                  value={delivForm.driver_employee_id}
                  onChange={(e) => setDelivForm({ ...delivForm, driver_employee_id: e.target.value })}
                  className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs bg-white"
                >
                  <option value="">Livreur (optionnel)</option>
                  {drivers.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.first_name} {d.last_name}
                    </option>
                  ))}
                </select>
              </div>
              <button type="submit" className="w-full rounded-lg bg-[#F97316] py-2 text-xs font-semibold text-white">
                Créer la livraison
              </button>
            </form>
          )}

          <div className={`${actor.role === 'driver' ? 'lg:col-span-3' : 'lg:col-span-2'} space-y-3`}>
            {deliveries.length === 0 ? (
              <div className="rounded-xl bg-white border border-slate-200 p-10 text-center text-xs text-slate-500">
                Aucune livraison planifiée.
              </div>
            ) : (
              deliveries.map((d) => {
                const st = DELIVERY_STATUS_LABELS[d.status] || DELIVERY_STATUS_LABELS.to_prepare;
                return (
                  <div key={d.id} className="rounded-xl bg-white border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-[#F97316]">{d.order_ref}</span>
                        <span
                          className="rounded-full px-2.5 py-0.5 text-[11px] font-bold"
                          style={{ backgroundColor: st.bg, color: st.text }}
                        >
                          {st.label}
                        </span>
                      </div>
                      <div className="text-sm font-bold text-slate-900">
                        {d.customer_first_name} {d.customer_last_name}
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-slate-400" />
                          {d.address}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Phone className="w-3.5 h-3.5 text-slate-400" />
                          {d.phone}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Livreur : <strong>{d.driver_name || 'Non assigné'}</strong> • Frais :{' '}
                        {formatFCFA(d.fee_xof, tenant.currency)} • Solde commande :{' '}
                        <strong className={Number(d.balance_xof || 0) > 0 ? 'text-red-600' : 'text-emerald-600'}>
                          {formatFCFA(d.balance_xof || 0, tenant.currency)}
                        </strong>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={d.status}
                        onChange={async (e) => {
                          await lavaPressingApi.updateDelivery(d.id, { status: e.target.value });
                          load();
                        }}
                        className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs bg-white font-semibold"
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
              })
            )}
          </div>
        </div>
      </div>
    );
  }

  // MODE CENTRE DE NOTIFICATIONS
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-[#172033]">Centre de notifications</h1>
        <p className="text-sm text-slate-500">
          Notifications automatiques espace client + e-mail, avec bouton WhatsApp en 1 clic pour prévenir instantanément vos clients.
        </p>
      </div>

      {sentResult && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-800">
          <div className="flex items-center gap-2 font-semibold">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>{sentResult.msg}</span>
          </div>
          {sentResult.whatsapp && (
            <a
              href={sentResult.whatsapp}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#16A34A] px-3 py-1.5 text-xs font-semibold text-white"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              Ouvrir dans WhatsApp
            </a>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const res = await lavaPressingApi.sendNotification(notifForm);
            setSentResult({
              msg: `Notification enregistrée${res.emailSent ? ' et envoyée par e-mail' : ''}.`,
              whatsapp: res.whatsappUrl,
            });
            setNotifForm((prev) => ({ ...prev, message: '' }));
            load();
          }}
          className="rounded-xl bg-white border border-slate-200 p-5 space-y-3 h-fit"
        >
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Send className="w-4 h-4 text-[#F97316]" />
            Envoyer un message à un client
          </h3>
          <select
            required
            value={notifForm.customer_id}
            onChange={(e) => setNotifForm({ ...notifForm, customer_id: e.target.value })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white"
          >
            <option value="">— Sélectionner un client —</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.first_name} {c.last_name} ({c.phone})
              </option>
            ))}
          </select>
          <input
            required
            type="text"
            value={notifForm.title}
            onChange={(e) => setNotifForm({ ...notifForm, title: e.target.value })}
            placeholder="Objet du message"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <textarea
            required
            rows={4}
            value={notifForm.message}
            onChange={(e) => setNotifForm({ ...notifForm, message: e.target.value })}
            placeholder="Bonjour {first_name}, vos vêtements sont prêts chez {pressing_name}..."
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <label className="flex items-center gap-2 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={notifForm.send_email}
              onChange={(e) => setNotifForm({ ...notifForm, send_email: e.target.checked })}
            />
            Envoyer aussi par e-mail (si adresse enregistrée)
          </label>
          <button type="submit" className="w-full rounded-xl bg-[#F97316] py-2.5 text-xs font-semibold text-white">
            Envoyer la notification
          </button>
        </form>

        <div className="lg:col-span-2 rounded-xl bg-white border border-slate-200 divide-y divide-slate-100">
          <div className="px-4 py-3 flex items-center justify-between">
            <span className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#F97316]" />
              Historique des envois ({notifications.length})
            </span>
            <button type="button" onClick={load} className="p-1.5 rounded-lg hover:bg-slate-100">
              <RefreshCw className={`w-4 h-4 text-slate-500 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
          {notifications.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">Aucune notification envoyée pour le moment.</div>
          ) : (
            notifications.map((n: any) => (
              <div key={n.id} className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-slate-900">{n.title}</span>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                      {n.channel}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600">{n.message}</p>
                  <div className="text-[11px] text-slate-400">
                    Pour : {n.customer_first_name} {n.customer_last_name} • {formatDateFr(n.created_at, true)}
                  </div>
                </div>
                {n.whatsapp_url && (
                  <a
                    href={n.whatsapp_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 shrink-0 hover:bg-emerald-100"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    WhatsApp
                  </a>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
