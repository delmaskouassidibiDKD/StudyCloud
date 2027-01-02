import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  ClipboardList,
  FileText,
  Image as ImageIcon,
  MessageCircle,
  Package,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Tag,
  Trash2,
  Upload,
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
  getOrderDepositPhotos,
} from './assets';
import { LpDrawer, LpModal } from './LpModal';
import {
  LP_BTN_DARK,
  LP_BTN_PRIMARY,
  LP_BTN_SECONDARY,
  LP_CARD,
  LP_INPUT,
  LP_LABEL,
  LP_SELECT,
  LpCurrencySelector,
  LpCustomerSearchSelect,
  LpDateInput,
  LpEmptyState,
  LpPageHeader,
} from './LpUi';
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
  onRequestCreateCustomer?: () => void;
  onTenantUpdated?: (tenant: LpTenant) => void;
}

interface DraftLine {
  garment_id: string;
  garment_name: string;
  is_custom_garment: boolean;
  service_id: string;
  service_name: string;
  quantity: number;
  unit_price_xof: number;
  unit_price_input: string;
  price_edited: boolean;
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
  onRequestCreateCustomer,
  onTenantUpdated,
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
  const [draftPhotos, setDraftPhotos] = useState<string[]>([]);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [uploadingDetailPhoto, setUploadingDetailPhoto] = useState(false);
  const [lightboxPhoto, setLightboxPhoto] = useState<string | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const detailPhotoInputRef = useRef<HTMLInputElement | null>(null);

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

  const addLine = (customGarment = false) => {
    const g = !customGarment ? garments[0] : undefined;
    const s = services[0];
    const unit = g ? priceLookup(g.id, s?.id || '') : 0;
    const useCustom = customGarment || !g;
    setLines((prev) => [
      ...prev,
      {
        garment_id: useCustom ? '' : g.id,
        garment_name: useCustom ? '' : g.name,
        is_custom_garment: useCustom,
        service_id: s?.id || '',
        service_name: s?.name || 'Lavage et repassage',
        quantity: 1,
        unit_price_xof: useCustom ? 0 : unit,
        unit_price_input: useCustom ? '' : String(unit),
        price_edited: false,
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
          const g = next.garment_id ? garments.find((x) => x.id === next.garment_id) : undefined;
          const s = next.service_id ? services.find((x) => x.id === next.service_id) : undefined;
          if (g) {
            next.garment_name = g.name;
            next.is_custom_garment = false;
          }
          if (s) next.service_name = s.name;
          if (!next.price_edited) {
            if (g) {
              const suggested = priceLookup(g.id, next.service_id);
              next.unit_price_xof = suggested;
              next.unit_price_input = String(suggested);
            } else if (!next.is_custom_garment && s) {
              const suggested = Number(s.default_price_xof || 0);
              next.unit_price_xof = suggested;
              next.unit_price_input = suggested > 0 ? String(suggested) : '';
            }
          }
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

  const handleUploadDraftPhotos = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const remaining = Math.max(0, 4 - draftPhotos.length);
    if (remaining <= 0) {
      setFormError('Maximum 4 photos par dépôt.');
      return;
    }
    setUploadingPhoto(true);
    setFormError('');
    try {
      const uploaded: string[] = [];
      for (const file of Array.from(files).slice(0, remaining)) {
        const res = await lavaPressingApi.uploadMedia(file, 'deposit');
        if (res?.url) uploaded.push(String(res.url));
      }
      if (uploaded.length > 0) {
        setDraftPhotos((prev) => [...prev, ...uploaded].slice(0, 4));
      }
    } catch (err: any) {
      setFormError(err?.message || 'Impossible de téléverser la photo (JPG/PNG/WebP, max 5 Mo).');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleAddDetailPhotos = async (order: LpOrder, files: FileList | null) => {
    if (!files || files.length === 0) return;
    const existing = getOrderDepositPhotos(order, tenant);
    const remaining = Math.max(0, 4 - existing.length);
    if (remaining <= 0) return;
    setUploadingDetailPhoto(true);
    try {
      const added: string[] = [];
      for (const file of Array.from(files).slice(0, remaining)) {
        const res = await lavaPressingApi.uploadMedia(file, 'deposit');
        if (res?.url) added.push(String(res.url));
      }
      if (added.length > 0) {
        const nextPhotos = [...existing, ...added].slice(0, 4);
        const prevMap =
          tenant.settings?.order_photos && typeof tenant.settings.order_photos === 'object'
            ? tenant.settings.order_photos
            : {};
        const tRes = await lavaPressingApi.updateTenant({
          settings: {
            ...(tenant.settings || {}),
            order_photos: {
              ...prevMap,
              [order.id]: nextPhotos,
            },
          },
        });
        if (tRes?.tenant && onTenantUpdated) {
          onTenantUpdated(tRes.tenant);
        }
      }
    } catch {
    } finally {
      setUploadingDetailPhoto(false);
    }
  };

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
    const missingName = lines.find((l) => !l.garment_id && !l.garment_name.trim());
    if (missingName) {
      setFormError('Veuillez choisir un vêtement ou saisir son nom pour chaque ligne.');
      return;
    }
    setSubmitting(true);
    setFormError('');
    try {
      const payloadItems = lines.map((l) => ({
        garment_id: l.is_custom_garment ? '' : l.garment_id,
        garment_name: l.garment_name.trim(),
        service_id: l.service_id,
        service_name: l.service_name,
        quantity: Math.max(1, l.quantity),
        unit_price_xof: Math.max(0, Math.round(Number(l.unit_price_xof) || 0)),
        custom_price: true,
        color: l.color,
        stains: l.stains,
        defects: l.defects,
        special_instructions: l.special_instructions,
      }));
      const res = await lavaPressingApi.createOrder({
        customer_id: customerId,
        items: payloadItems,
        deposit_photos: draftPhotos,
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

      if (draftPhotos.length > 0 && res?.order?.id) {
        const prevMap =
          tenant.settings?.order_photos && typeof tenant.settings.order_photos === 'object'
            ? tenant.settings.order_photos
            : {};
        const tRes = await lavaPressingApi
          .updateTenant({
            settings: {
              ...(tenant.settings || {}),
              order_photos: {
                ...prevMap,
                [res.order.id]: draftPhotos,
              },
            },
          })
          .catch(() => null);
        if (tRes?.tenant && onTenantUpdated) {
          onTenantUpdated(tRes.tenant);
        }
      }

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
      setDraftPhotos([]);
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
      setCancelError('');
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
      <LpPageHeader
        title="Commandes & dépôts"
        subtitle={`Enregistrez vos dépôts en ${tenant.currency}, imprimez les reçus 80mm / A4 et suivez les soldes.`}
        actions={
          <>
            <button type="button" onClick={loadOrders} className={LP_BTN_SECONDARY} title="Actualiser">
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button type="button" onClick={() => setShowNew(true)} className={LP_BTN_PRIMARY}>
              <Plus className="w-4 h-4" />
              Nouvelle commande
            </button>
          </>
        }
      />

      {/* Barre de filtres épurée */}
      <div className={`${LP_CARD} p-3.5 flex flex-wrap items-center gap-2.5`}>
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher par référence, client ou téléphone..."
            className="w-full rounded-md border border-slate-300 bg-slate-50 pl-10 pr-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-[#EA580C] focus:outline-none transition-colors"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-[#EA580C] focus:outline-none"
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
          className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-[#EA580C] focus:outline-none"
        >
          <option value="">Tous paiements</option>
          <option value="paid">Payé</option>
          <option value="partial">Partiel</option>
          <option value="unpaid">Impayé</option>
        </select>
        <label className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={delayedOnly}
            onChange={(e) => setDelayedOnly(e.target.checked)}
            className="rounded border-slate-300 accent-[#EA580C]"
          />
          En retard
        </label>
      </div>

      {/* Tableau commandes */}
      <div className={`${LP_CARD} overflow-hidden`}>
        {orders.length === 0 && !loading ? (
          <LpEmptyState
            icon={<ClipboardList className="w-5 h-5" />}
            title="Aucune commande trouvée"
            description="Créez un premier dépôt pour générer automatiquement le ticket client et les étiquettes QR."
            action={
              <button type="button" onClick={() => setShowNew(true)} className={LP_BTN_PRIMARY}>
                <Plus className="w-4 h-4" />
                Enregistrer un dépôt
              </button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-300 text-xs font-semibold text-slate-500">
                  <th className="py-3 px-4">Référence</th>
                  <th className="py-3 px-4">Client</th>
                  <th className="py-3 px-4 text-center">Pièces</th>
                  <th className="py-3 px-4">Retrait prévu</th>
                  <th className="py-3 px-4">Statut</th>
                  <th className="py-3 px-4 text-right">Montant & solde</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {loading && orders.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-xs text-slate-500">
                      Chargement des commandes...
                    </td>
                  </tr>
                ) : (
                  orders.map((o) => {
                    const st = ORDER_STATUS_META[o.status] || ORDER_STATUS_META.received;
                    const pst = PAYMENT_STATUS_META[o.payment_status] || PAYMENT_STATUS_META.unpaid;
                    return (
                      <tr key={o.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3.5 px-4">
                          <div className="font-bold font-mono text-slate-900">{o.order_ref}</div>
                          <div className="text-[11px] text-slate-400 tabular-nums mt-0.5">
                            {formatDateFr(o.deposited_at, true)}
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="font-semibold text-slate-900">
                            {o.customer_first_name} {o.customer_last_name}
                          </div>
                          <div className="text-xs text-slate-500 tabular-nums">{o.customer_phone}</div>
                        </td>
                        <td className="py-3.5 px-4 text-center font-semibold text-slate-800 tabular-nums">
                          <div>{o.items_count}</div>
                          {getOrderDepositPhotos(o, tenant).length > 0 && (
                            <div className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[#EA580C] mt-0.5">
                              <Camera className="w-3 h-3" />
                              {getOrderDepositPhotos(o, tenant).length}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4">
                          <div
                            className={`text-xs font-semibold tabular-nums ${
                              o.is_delayed ? 'text-red-600' : 'text-slate-700'
                            }`}
                          >
                            {formatDateFr(o.expected_ready_at)}
                          </div>
                          {o.is_delayed && (
                            <div className="text-[11px] font-semibold text-red-600 mt-0.5">En retard</div>
                          )}
                        </td>
                        <td className="py-3.5 px-4">
                          <span
                            className="inline-flex items-center rounded-md px-2.5 py-1 text-xs font-semibold"
                            style={{ backgroundColor: st.bg, color: st.text }}
                          >
                            {st.label}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right tabular-nums">
                          <div className="font-bold text-slate-900">{formatFCFA(o.total_xof, tenant.currency)}</div>
                          <div className="text-[11px] mt-0.5 flex items-center justify-end gap-1.5">
                            <span className="font-semibold" style={{ color: pst.text }}>
                              {pst.label}
                            </span>
                            {o.balance_xof > 0 && (
                              <>
                                <span className="text-slate-300">·</span>
                                <span className="font-semibold text-red-600">
                                  Reste {formatFCFA(o.balance_xof, tenant.currency)}
                                </span>
                              </>
                            )}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <button type="button" onClick={() => openDetail(o.id)} className={LP_BTN_SECONDARY}>
                            Détails & reçu
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Nouvelle Commande (Portal opaque) */}
      <LpModal
        open={showNew}
        onClose={() => setShowNew(false)}
        title="Enregistrer un nouveau dépôt"
        subtitle={`Calcul automatique vérifié en ${tenant.currency}`}
        icon={<Package className="w-5 h-5" />}
        maxWidth="4xl"
      >
        <form onSubmit={handleSubmitOrder} className="space-y-6">
          {formError && (
            <div className="rounded-md border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          {/* Sélecteur de devise rapide + Étape 1 : Client & échéance */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200">
            <span className="text-xs font-medium text-slate-600">
              Choisissez ou saisissez la devise utilisée pour ce dépôt :
            </span>
            <LpCurrencySelector variant="compact" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
            <div>
              <label className={LP_LABEL}>1. Client *</label>
              <LpCustomerSearchSelect
                customers={customers}
                value={customerId}
                onChange={setCustomerId}
                required
                onAddCustomer={
                  onRequestCreateCustomer
                    ? () => {
                        setShowNew(false);
                        onRequestCreateCustomer();
                      }
                    : undefined
                }
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={LP_LABEL}>Retrait prévu (saisie ou calendrier)</label>
                <LpDateInput
                  value={expectedDate}
                  onChange={setExpectedDate}
                  ariaLabel="Date de retrait prévu"
                />
              </div>
              <div>
                <label className={LP_LABEL}>Priorité</label>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as any)}
                  className={LP_SELECT}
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
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <label className="text-xs font-semibold text-slate-700">2. Vêtements & prestations</label>
                <p className="text-[11px] text-slate-500">
                  Choisissez un vêtement enregistré ou écrivez-le librement, avec un prix libre ou facultatif.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => addLine(true)} className={LP_BTN_SECONDARY}>
                  <Plus className="w-3.5 h-3.5 text-[#EA580C]" />
                  Vêtement libre
                </button>
                <button type="button" onClick={() => addLine(false)} className={LP_BTN_DARK}>
                  <Plus className="w-3.5 h-3.5" />
                  Ajouter un vêtement
                </button>
              </div>
            </div>

            {lines.length === 0 ? (
              <button
                type="button"
                onClick={() => addLine(false)}
                className="w-full rounded-md border-2 border-dashed border-slate-300 bg-slate-50/70 py-8 text-sm font-medium text-slate-500 hover:border-[#EA580C] hover:text-[#EA580C] transition-colors cursor-pointer"
              >
                Cliquez ici pour ajouter le premier vêtement du client
              </button>
            ) : (
              <div className="space-y-3">
                {lines.map((l, idx) => (
                  <div key={idx} className="rounded-md border border-slate-300 bg-slate-50/70 p-4 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                      <div className="sm:col-span-4 space-y-1.5">
                        <div className="flex items-center justify-between gap-1">
                          <label className="block text-[11px] font-semibold text-slate-600">Vêtement *</label>
                          {garments.length > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                if (l.is_custom_garment) {
                                  const first = garments[0];
                                  updateLine(idx, {
                                    is_custom_garment: false,
                                    garment_id: first.id,
                                    garment_name: first.name,
                                  });
                                } else {
                                  updateLine(idx, {
                                    is_custom_garment: true,
                                    garment_id: '',
                                    garment_name: '',
                                  });
                                }
                              }}
                              className="text-[11px] font-semibold text-[#EA580C] hover:underline cursor-pointer"
                            >
                              {l.is_custom_garment ? 'Choisir dans la liste' : 'Écrire soi-même'}
                            </button>
                          )}
                        </div>
                        {l.is_custom_garment || garments.length === 0 ? (
                          <input
                            type="text"
                            value={l.garment_name}
                            onChange={(e) =>
                              updateLine(idx, {
                                is_custom_garment: true,
                                garment_id: '',
                                garment_name: e.target.value,
                              })
                            }
                            placeholder="Ex : T-shirt oversize, Robe bazin, Boubou..."
                            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#EA580C] focus:outline-none"
                          />
                        ) : (
                          <select
                            value={l.garment_id}
                            onChange={(e) => {
                              if (e.target.value === '__custom__') {
                                updateLine(idx, {
                                  is_custom_garment: true,
                                  garment_id: '',
                                  garment_name: '',
                                });
                              } else {
                                updateLine(idx, { is_custom_garment: false, garment_id: e.target.value });
                              }
                            }}
                            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
                          >
                            {garments.map((g) => (
                              <option key={g.id} value={g.id}>
                                {g.name} ({g.default_price_xof} {tenant.currency})
                              </option>
                            ))}
                            <option value="__custom__">+ Autre vêtement (écrire soi-même)...</option>
                          </select>
                        )}
                      </div>

                      <div className="sm:col-span-3">
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">Service</label>
                        <select
                          value={l.service_id}
                          onChange={(e) => updateLine(idx, { service_id: e.target.value })}
                          className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
                        >
                          <option value="">Standard / Libre</option>
                          {services.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Prix ({tenant.currency}) <span className="font-normal text-slate-400">facult.</span>
                        </label>
                        <input
                          type="number"
                          min={0}
                          step="any"
                          value={l.unit_price_input}
                          onChange={(e) => {
                            const rawVal = e.target.value;
                            const num = rawVal.trim() === '' ? 0 : Math.max(0, Math.round(Number(rawVal) || 0));
                            updateLine(idx, {
                              unit_price_input: rawVal,
                              unit_price_xof: num,
                              price_edited: true,
                            });
                          }}
                          placeholder="Libre"
                          className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-900 tabular-nums placeholder:font-normal placeholder:text-slate-400 focus:border-[#EA580C] focus:outline-none"
                        />
                      </div>

                      <div className="sm:col-span-1">
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">Qté</label>
                        <input
                          type="number"
                          min={1}
                          max={200}
                          value={l.quantity}
                          onChange={(e) => updateLine(idx, { quantity: Math.max(1, Number(e.target.value) || 1) })}
                          className="w-full rounded-md border border-slate-300 bg-white px-2 py-2 text-xs text-center font-semibold text-slate-900 tabular-nums focus:border-[#EA580C] focus:outline-none"
                        />
                      </div>

                      <div className="sm:col-span-1 text-right">
                        <div className="text-[10px] text-slate-500">Total</div>
                        <div className="text-xs font-bold text-slate-900 tabular-nums whitespace-nowrap">
                          {formatFCFA(l.quantity * l.unit_price_xof, tenant.currency)}
                        </div>
                      </div>

                      <div className="sm:col-span-1 text-right">
                        <button
                          type="button"
                          onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-2 rounded-md text-red-500 hover:bg-red-50 transition-colors cursor-pointer"
                          aria-label="Supprimer cette ligne"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">Couleur</label>
                        <input
                          type="text"
                          value={l.color}
                          onChange={(e) => updateLine(idx, { color: e.target.value })}
                          placeholder="Couleur (ex : Blanc, Bleu marine)"
                          className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">Taches signalées</label>
                        <input
                          type="text"
                          value={l.stains}
                          onChange={(e) => updateLine(idx, { stains: e.target.value })}
                          placeholder="Taches signalées (huile, encre, vin...)"
                          className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Défauts constatés au dépôt
                      </label>
                      <textarea
                        rows={3}
                        value={l.defects}
                        onChange={(e) => updateLine(idx, { defects: e.target.value })}
                        placeholder="Décrivez précisément les défauts constatés (bouton manquant, accroc, fermeture abîmée, décoloration, tissu fragile...)"
                        className="w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#EA580C] focus:ring-2 focus:ring-orange-500/20 focus:outline-none resize-y min-h-[76px]"
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Photos du dépôt (max 4 photos sur R2) */}
          <div className="space-y-2.5 pt-3 border-t border-slate-300">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <Camera className="w-3.5 h-3.5 text-[#EA580C]" />
                  3. Photos des vêtements déposés ({draftPhotos.length}/4 max)
                </label>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Prenez les vêtements en photo pour éviter toute confusion lors du tri ou du retrait client.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => {
                    handleUploadDraftPhotos(e.target.files);
                    e.target.value = '';
                  }}
                />
                <input
                  ref={galleryInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    handleUploadDraftPhotos(e.target.files);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  disabled={uploadingPhoto || draftPhotos.length >= 4}
                  onClick={() => cameraInputRef.current?.click()}
                  className={LP_BTN_SECONDARY}
                >
                  <Camera className="w-3.5 h-3.5 text-[#EA580C]" />
                  {uploadingPhoto ? 'Envoi...' : 'Prendre une photo'}
                </button>
                <button
                  type="button"
                  disabled={uploadingPhoto || draftPhotos.length >= 4}
                  onClick={() => galleryInputRef.current?.click()}
                  className={LP_BTN_SECONDARY}
                >
                  <Upload className="w-3.5 h-3.5" />
                  Importer
                </button>
              </div>
            </div>

            {draftPhotos.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {draftPhotos.map((url, idx) => (
                  <div
                    key={idx}
                    className="relative aspect-[4/3] rounded-md border border-slate-300 overflow-hidden bg-slate-100 group"
                  >
                    <img
                      src={url}
                      alt={`Photo dépôt ${idx + 1}`}
                      className="w-full h-full object-cover cursor-pointer"
                      onClick={() => setLightboxPhoto(url)}
                    />
                    <button
                      type="button"
                      onClick={() => setDraftPhotos((prev) => prev.filter((_, i) => i !== idx))}
                      className="absolute top-1.5 right-1.5 w-6 h-6 rounded-md bg-slate-900/80 text-white flex items-center justify-center hover:bg-red-600 transition-colors"
                      title="Retirer cette photo"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Étape 4 : Frais, Remise, Mode & Paiement */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-3 border-t border-slate-300">
            <div className="space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={LP_LABEL}>Frais suppl. ({tenant.currency})</label>
                  <input
                    type="number"
                    min={0}
                    step={100}
                    value={extraFees}
                    onChange={(e) => setExtraFees(Math.max(0, Number(e.target.value)))}
                    className={`${LP_INPUT} tabular-nums`}
                  />
                </div>
                <div>
                  <label className={LP_LABEL}>Remise ({tenant.currency})</label>
                  <input
                    type="number"
                    min={0}
                    step={100}
                    value={discount}
                    onChange={(e) => setDiscount(Math.max(0, Number(e.target.value)))}
                    className={`${LP_INPUT} tabular-nums`}
                  />
                </div>
              </div>
              <div>
                <label className={LP_LABEL}>Mode de remise</label>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { id: 'pickup', label: 'Retrait au comptoir' },
                    { id: 'delivery', label: 'Livraison à domicile' },
                  ].map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setFulfillmentMode(m.id as any)}
                      className={`rounded-md border px-3 py-2 text-xs font-semibold transition-colors ${
                        fulfillmentMode === m.id
                          ? 'border-[#EA580C] bg-orange-50 text-[#EA580C]'
                          : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className={LP_LABEL}>Notes spéciales</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Consignes particulières du client..."
                  className={LP_INPUT}
                />
              </div>
            </div>

            {/* Bloc récapitulatif financier */}
            <div className="rounded-md bg-slate-50 border border-slate-300 p-4 space-y-3.5">
              <div className="flex justify-between text-xs text-slate-600 tabular-nums">
                <span>Sous-total articles</span>
                <span className="font-semibold">{formatFCFA(subtotalXof, tenant.currency)}</span>
              </div>
              <div className="flex justify-between text-base font-extrabold text-slate-900 border-t border-slate-300 pt-2.5 tabular-nums">
                <span>Montant total</span>
                <span>{formatFCFA(totalXof, tenant.currency)}</span>
              </div>

              <div className="space-y-2.5 pt-1">
                <label className="block text-xs font-semibold text-slate-700">Paiement au dépôt</label>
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
                      className={`rounded-md border py-2 text-xs font-semibold transition-colors ${
                        paymentMode === pm.id
                          ? 'border-[#EA580C] bg-[#EA580C] text-white'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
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
                    className={`${LP_INPUT} tabular-nums`}
                  />
                )}

                {paymentMode !== 'later' && (
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value)}
                      className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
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
                      className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
                    />
                  </div>
                )}
              </div>

              <div className="flex justify-between text-xs pt-2.5 border-t border-slate-300 tabular-nums">
                <span className="text-emerald-700 font-semibold">
                  Payé : {formatFCFA(initialPaymentXof, tenant.currency)}
                </span>
                <span className="text-red-600 font-bold">
                  Reste : {formatFCFA(remainingXof, tenant.currency)}
                </span>
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-300">
            <button type="button" onClick={() => setShowNew(false)} className={LP_BTN_SECONDARY}>
              Annuler
            </button>
            <button type="submit" disabled={submitting || lines.length === 0} className={LP_BTN_PRIMARY}>
              {submitting ? 'Enregistrement...' : 'Valider le dépôt & générer le reçu'}
            </button>
          </div>
        </form>
      </LpModal>

      {/* Modal Confirmation + Impression Reçu / Ticket / Étiquettes */}
      <LpModal
        open={Boolean(createdOrderModal)}
        onClose={() => setCreatedOrderModal(null)}
        title="Commande enregistrée"
        subtitle={createdOrderModal?.order?.order_ref}
        icon={<CheckCircle2 className="w-5 h-5 text-emerald-600" />}
        maxWidth="md"
        footer={
          <button type="button" onClick={() => setCreatedOrderModal(null)} className={LP_BTN_SECONDARY}>
            Fermer
          </button>
        }
      >
        {createdOrderModal && (
          <div className="space-y-4">
            <div className="rounded-md bg-emerald-50 border border-emerald-200/80 p-4 text-center space-y-1">
              <div className="text-xs font-medium text-emerald-700">Référence commande</div>
              <div className="text-lg font-mono font-bold text-slate-900">{createdOrderModal.order.order_ref}</div>
              <div className="text-xs text-slate-600 tabular-nums">
                Total : {formatFCFA(createdOrderModal.order.total_xof, tenant.currency)} · Reste :{' '}
                {formatFCFA(createdOrderModal.order.balance_xof, tenant.currency)}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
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
                className={LP_BTN_DARK}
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
                className={LP_BTN_SECONDARY}
              >
                <FileText className="w-4 h-4" />
                Facture A4
              </button>
              <button
                type="button"
                onClick={() => printGarmentTags(tenant, createdOrderModal.order, createdOrderModal.items)}
                className={LP_BTN_SECONDARY}
              >
                <Tag className="w-4 h-4 text-[#EA580C]" />
                Étiquettes QR
              </button>
              {createdOrderModal.whatsapp_url && (
                <a
                  href={createdOrderModal.whatsapp_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors"
                >
                  <MessageCircle className="w-4 h-4" />
                  WhatsApp
                </a>
              )}
            </div>
          </div>
        )}
      </LpModal>

      {/* Drawer Détail Commande (Portal opaque) */}
      <LpDrawer
        open={Boolean(detailOrder)}
        onClose={() => setDetailOrder(null)}
        eyebrow={detailOrder?.order?.order_ref}
        title={
          detailOrder
            ? `${detailOrder.order.customer_first_name || ''} ${detailOrder.order.customer_last_name || ''}`.trim()
            : ''
        }
        subtitle={
          detailOrder
            ? `Déposé le ${formatDateFr(detailOrder.order.deposited_at, true)} · Retrait prévu le ${formatDateFr(detailOrder.order.expected_ready_at)}`
            : ''
        }
      >
        {detailOrder && (
          <>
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
                className={LP_BTN_DARK}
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
                className={LP_BTN_SECONDARY}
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
                className={LP_BTN_SECONDARY}
              >
                <Printer className="w-3.5 h-3.5" />
                Ticket 58mm
              </button>
              <button
                type="button"
                onClick={() => printGarmentTags(tenant, detailOrder.order, detailOrder.items)}
                className="inline-flex items-center gap-1.5 rounded-md border border-orange-200 bg-orange-50 px-3.5 py-2 text-xs font-semibold text-[#EA580C] hover:bg-orange-100 transition-colors"
              >
                <Tag className="w-3.5 h-3.5" />
                Étiquettes
              </button>
            </div>

            {/* Résumé montants */}
            <div className="grid grid-cols-3 gap-3 text-center">
              <div className="rounded-md bg-slate-50 border border-slate-300 p-3.5">
                <div className="text-xs text-slate-500">Total</div>
                <div className="text-base font-bold text-slate-900 tabular-nums mt-0.5">
                  {formatFCFA(detailOrder.order.total_xof, tenant.currency)}
                </div>
              </div>
              <div className="rounded-md bg-emerald-50 border border-emerald-200 p-3.5">
                <div className="text-xs text-emerald-700">Payé</div>
                <div className="text-base font-bold text-emerald-800 tabular-nums mt-0.5">
                  {formatFCFA(detailOrder.order.paid_xof, tenant.currency)}
                </div>
              </div>
              <div className="rounded-md bg-red-50 border border-red-200 p-3.5">
                <div className="text-xs text-red-700">Solde restant</div>
                <div className="text-base font-bold text-red-800 tabular-nums mt-0.5">
                  {formatFCFA(detailOrder.order.balance_xof, tenant.currency)}
                </div>
              </div>
            </div>

            {/* Articles */}
            <div className="rounded-md border border-slate-300 overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-300 text-slate-500 font-semibold">
                    <th className="py-2.5 px-3">Étiquette</th>
                    <th className="py-2.5 px-3">Vêtement & service</th>
                    <th className="py-2.5 px-3">Qté / Remis</th>
                    <th className="py-2.5 px-3 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {detailOrder.items.map((it: any) => (
                    <tr key={it.id}>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600">{it.item_tag_code}</td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-900">{it.garment_name}</div>
                        <div className="text-slate-500">{it.service_name}</div>
                      </td>
                      <td className="py-2.5 px-3 tabular-nums">
                        {it.quantity} ({it.picked_up_qty} remis)
                      </td>
                      <td className="py-2.5 px-3 text-right font-bold tabular-nums">
                        {formatFCFA(it.line_total_xof, tenant.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Photos du dépôt (R2 + D1) */}
            {(() => {
              const orderPhotos = getOrderDepositPhotos(detailOrder.order, tenant);
              return (
                <div className="rounded-md border border-slate-300 bg-slate-50/70 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <ImageIcon className="w-3.5 h-3.5 text-[#EA580C]" />
                      Photos du dépôt ({orderPhotos.length}/4)
                    </div>
                    {orderPhotos.length < 4 && (
                      <>
                        <input
                          ref={detailPhotoInputRef}
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          multiple
                          className="hidden"
                          onChange={(e) => {
                            handleAddDetailPhotos(detailOrder.order, e.target.files);
                            e.target.value = '';
                          }}
                        />
                        <button
                          type="button"
                          disabled={uploadingDetailPhoto}
                          onClick={() => detailPhotoInputRef.current?.click()}
                          className={LP_BTN_SECONDARY}
                        >
                          <Camera className="w-3.5 h-3.5 text-[#EA580C]" />
                          {uploadingDetailPhoto ? 'Envoi...' : '+ Ajouter photo'}
                        </button>
                      </>
                    )}
                  </div>
                  {orderPhotos.length === 0 ? (
                    <p className="text-[11px] text-slate-500">
                      Aucune photo jointe à ce dépôt. Ajoutez jusqu’à 4 photos pour identifier rapidement les vêtements.
                    </p>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {orderPhotos.map((url, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setLightboxPhoto(url)}
                          className="aspect-[4/3] rounded-md overflow-hidden border border-slate-300 hover:border-[#EA580C] bg-white transition-colors"
                        >
                          <img src={url} alt={`Dépôt ${idx + 1}`} className="w-full h-full object-cover" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Historique des transitions */}
            <div className="space-y-2.5">
              <h3 className="text-sm font-bold text-slate-900">Historique des statuts</h3>
              <div className="space-y-2">
                {(detailOrder.history || []).map((h: any) => (
                  <div key={h.id} className="rounded-md bg-slate-50 border border-slate-300 px-3.5 py-2.5 text-xs">
                    <div className="font-semibold text-slate-900">
                      {ORDER_STATUS_META[h.new_status]?.label || h.new_status}
                      {h.comment && <span className="font-normal text-slate-600"> — {h.comment}</span>}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                      {h.actor_name} · {formatDateFr(h.created_at, true)}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Annulation tracée */}
            {detailOrder.order.status !== 'cancelled' && detailOrder.order.status !== 'picked_up' && (
              <div className="pt-3 border-t border-slate-300">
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
                  <div className="rounded-md border border-red-200 bg-red-50 p-4 space-y-2.5">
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
                      className={LP_INPUT}
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={handleCancelOrder}
                        className="rounded-md bg-red-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-700 transition-colors"
                      >
                        Confirmer l’annulation
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowCancelBox(false);
                          setCancelError('');
                        }}
                        className={LP_BTN_SECONDARY}
                      >
                        Fermer
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </LpDrawer>
      {/* Lightbox photo dépôt */}
      <LpModal
        open={Boolean(lightboxPhoto)}
        onClose={() => setLightboxPhoto(null)}
        title="Photo du dépôt"
        subtitle="Vérification des articles confiés par le client"
        icon={<Camera className="w-5 h-5 text-[#EA580C]" />}
        maxWidth="2xl"
      >
        {lightboxPhoto && (
          <div className="flex flex-col items-center gap-3">
            <img
              src={lightboxPhoto}
              alt="Photo du dépôt"
              className="max-h-[70vh] w-auto rounded-md border border-slate-300 object-contain"
            />
            <div className="flex justify-end w-full">
              <button type="button" onClick={() => setLightboxPhoto(null)} className={LP_BTN_SECONDARY}>
                Fermer
              </button>
            </div>
          </div>
        )}
      </LpModal>
    </div>
  );
};
