import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Image as ImageIcon,
  ListChecks,
  MessageCircle,
  PackageCheck,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import { lavaPressingApi } from '../../services/lavaPressingApi';
import {
  ORDER_STATUS_META,
  buildWhatsAppDirectUrl,
  computeRemainingCountdown,
  formatDateFr,
  formatFCFA,
  getOrderDepositPhotos,
} from './assets';
import { LpModal } from './LpModal';
import {
  LP_BTN_PRIMARY,
  LP_BTN_SECONDARY,
  LP_CARD,
  LpBanner,
  LpCustomerSearchSelect,
  LpEmptyState,
  LpPageHeader,
} from './LpUi';
import { LpCustomer, LpOrder, LpTenant } from './types';

interface OnlineTrackingPanelProps {
  tenant: LpTenant;
  onTenantUpdated?: (tenant: LpTenant) => void;
  onRequestCreateCustomer?: () => void;
  onRequestCreateOrder?: (customer?: LpCustomer) => void;
}

const TRACKING_STEPS: ReadonlyArray<{
  key: string;
  label: string;
  shortLabel: string;
  stepRank: number;
  comment: string;
}> = [
  { key: 'received', label: 'Reçu au comptoir', shortLabel: 'Reçu', stepRank: 1, comment: 'Dépôt réceptionné au pressing.' },
  { key: 'washing', label: 'Lavage / Nettoyage', shortLabel: 'Lavage', stepRank: 2, comment: 'Vos vêtements sont en cours de lavage.' },
  { key: 'drying', label: 'Séchage', shortLabel: 'Séchage', stepRank: 3, comment: 'Vos vêtements sont en phase de séchage.' },
  { key: 'ironing', label: 'Repassage & soin', shortLabel: 'Repassage', stepRank: 4, comment: 'Vos vêtements sont au repassage.' },
  { key: 'quality_check', label: 'Contrôle qualité', shortLabel: 'Qualité', stepRank: 5, comment: 'Contrôle qualité et finition en cours.' },
  { key: 'ready', label: 'Prêt à retirer', shortLabel: 'Prêt', stepRank: 6, comment: 'Votre commande est prête à être retirée !' },
];

function getOrderStepRank(status: string): number {
  switch (status) {
    case 'requested':
    case 'received':
    case 'pending':
      return 1;
    case 'washing':
    case 'dry_cleaning':
      return 2;
    case 'drying':
      return 3;
    case 'ironing':
      return 4;
    case 'quality_check':
      return 5;
    case 'ready':
    case 'partially_picked_up':
      return 6;
    case 'picked_up':
      return 7;
    default:
      return 0;
  }
}

export const OnlineTrackingPanel: React.FC<OnlineTrackingPanelProps> = ({
  tenant,
  onTenantUpdated,
  onRequestCreateCustomer,
  onRequestCreateOrder,
}) => {
  const [customers, setCustomers] = useState<LpCustomer[]>([]);
  const [orders, setOrders] = useState<LpOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [scopeFilter, setScopeFilter] = useState<'active' | 'ready' | 'all'>('active');
  const [autoNotifyOnCheck, setAutoNotifyOnCheck] = useState(true);
  const [busyOrderId, setBusyOrderId] = useState('');
  const [notifyingOrderId, setNotifyingOrderId] = useState('');
  const [uploadingPhotoOrderId, setUploadingPhotoOrderId] = useState('');
  const [lightboxPhoto, setLightboxPhoto] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const photoTargetOrderRef = useRef<LpOrder | null>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const [cRes, oRes] = await Promise.all([
        lavaPressingApi.listCustomers({ status: 'active' }),
        lavaPressingApi.listOrders(),
      ]);
      setCustomers(cRes.customers || []);
      setOrders(oRes.orders || []);
    } catch (err: any) {
      setError(err?.message || 'Impossible de charger les dépôts en cours.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const flashNotice = (msg: string) => {
    setError('');
    setNotice(msg);
    window.setTimeout(() => setNotice(''), 3400);
  };

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) || null,
    [customers, selectedCustomerId]
  );

  const visibleOrders = useMemo(() => {
    return orders.filter((o) => {
      if (selectedCustomerId && o.customer_id !== selectedCustomerId) return false;
      if (o.status === 'cancelled') return false;
      if (scopeFilter === 'active') {
        return o.status !== 'picked_up';
      }
      if (scopeFilter === 'ready') {
        return o.status === 'ready' || o.status === 'partially_picked_up';
      }
      return true;
    });
  }, [orders, selectedCustomerId, scopeFilter]);

  const handleToggleStep = async (order: LpOrder, stepKey: string, comment: string) => {
    setBusyOrderId(order.id);
    setError('');
    try {
      await lavaPressingApi.changeOrderStatus(order.id, stepKey, comment);
      setOrders((prev) => prev.map((x) => (x.id === order.id ? { ...x, status: stepKey } : x)));

      const stepMeta = ORDER_STATUS_META[stepKey];
      const countdown = computeRemainingCountdown(order.expected_ready_at, stepKey);

      if (autoNotifyOnCheck && stepKey !== 'ready') {
        await lavaPressingApi
          .sendNotification({
            customer_id: order.customer_id,
            order_id: order.id,
            title: `Suivi commande ${order.order_ref} : ${stepMeta?.label || stepKey}`,
            message: `${comment} (${countdown.label}). Suivez l’avancement en direct sur votre espace client ${tenant.name}.`,
            send_email: false,
          })
          .catch(() => null);
      }

      flashNotice(
        stepKey === 'ready'
          ? `Commande ${order.order_ref} marquée « Prête à retirer » — le client a été notifié.`
          : `Étape « ${stepMeta?.label || stepKey} » validée pour ${order.order_ref}${autoNotifyOnCheck ? ' (client notifié sur le site)' : ''}.`
      );
    } catch (err: any) {
      setError(err?.message || 'Impossible de mettre à jour cette étape.');
    } finally {
      setBusyOrderId('');
    }
  };

  const handleNotifyClient = async (order: LpOrder) => {
    setNotifyingOrderId(order.id);
    setError('');
    try {
      const stMeta = ORDER_STATUS_META[order.status] || ORDER_STATUS_META.received;
      const countdown = computeRemainingCountdown(order.expected_ready_at, order.status);
      const isReady = order.status === 'ready' || order.status === 'partially_picked_up';
      await lavaPressingApi.sendNotification({
        customer_id: order.customer_id,
        order_id: order.id,
        title: isReady
          ? `Vos vêtements sont prêts (${order.order_ref})`
          : `Mise à jour de votre dépôt ${order.order_ref}`,
        message: isReady
          ? `Bonne nouvelle ! Votre commande ${order.order_ref} est prête à être retirée chez ${tenant.name}.`
          : `Votre commande ${order.order_ref} est actuellement à l’étape « ${stMeta.label} ». ${countdown.label} (retrait prévu le ${formatDateFr(order.expected_ready_at)}).`,
        send_email: true,
      });
      flashNotice(`Notification envoyée sur le site client pour ${order.customer_first_name || 'le client'} (${order.order_ref}).`);
    } catch (err: any) {
      setError(err?.message || 'Impossible d’envoyer la notification au client.');
    } finally {
      setNotifyingOrderId('');
    }
  };

  const handleUploadExtraPhoto = async (files: FileList | null) => {
    const order = photoTargetOrderRef.current;
    if (!order || !files || files.length === 0) return;
    const current = getOrderDepositPhotos(order, tenant);
    const remainingSlots = Math.max(0, 4 - current.length);
    if (remainingSlots <= 0) return;

    setUploadingPhotoOrderId(order.id);
    setError('');
    try {
      const added: string[] = [];
      const list = Array.from(files).slice(0, remainingSlots);
      for (const file of list) {
        const res = await lavaPressingApi.uploadMedia(file, 'deposit');
        if (res?.url) added.push(String(res.url));
      }
      if (added.length > 0) {
        const nextPhotos = [...current, ...added].slice(0, 4);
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
        flashNotice(`${added.length} photo(s) enregistrée(s) sur R2 pour le dépôt ${order.order_ref}.`);
      }
    } catch (err: any) {
      setError(err?.message || 'Erreur lors de l’envoi de la photo du dépôt.');
    } finally {
      setUploadingPhotoOrderId('');
      photoTargetOrderRef.current = null;
    }
  };

  return (
    <div className="space-y-6">
      <LpPageHeader
        title="Suivi client en ligne"
        subtitle="Sélectionnez un client ou un dépôt en cours, vérifiez ses photos de vêtements, cochez chaque étape terminée et prévenez-le en direct sur votre site."
        actions={
          <>
            {onRequestCreateOrder && (
              <button
                type="button"
                onClick={() => onRequestCreateOrder(selectedCustomer || undefined)}
                className={LP_BTN_PRIMARY}
              >
                <Plus className="w-4 h-4" />
                Nouveau dépôt
              </button>
            )}
            <button
              type="button"
              onClick={loadData}
              className="p-2.5 rounded-md border border-slate-300 bg-white text-slate-600 hover:bg-slate-50 transition-colors"
              title="Actualiser"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </>
        }
      />

      {notice && <LpBanner tone="success" message={notice} onClose={() => setNotice('')} />}
      {error && <LpBanner tone="error" message={error} onClose={() => setError('')} />}

      {/* Input caché pour ajouter des photos de dépôt depuis le suivi */}
      <input
        ref={photoInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        className="hidden"
        onChange={(e) => {
          handleUploadExtraPhoto(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Barre de sélection client + filtres + option auto-notification */}
      <div className={`${LP_CARD} p-4 space-y-3.5`}>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
          <div className="lg:col-span-6">
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Filtrer par client inscrit
            </label>
            <LpCustomerSearchSelect
              customers={customers}
              value={selectedCustomerId}
              onChange={setSelectedCustomerId}
              placeholder="Rechercher un client par nom, téléphone ou code..."
              onAddCustomer={onRequestCreateCustomer}
            />
          </div>

          <div className="lg:col-span-6 space-y-2.5">
            <label className="block text-xs font-semibold text-slate-700">
              Affichage des dépôts
            </label>
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: 'active', label: 'En cours & prêts' },
                  { id: 'ready', label: 'Prêts à retirer' },
                  { id: 'all', label: 'Tous (avec retirés)' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setScopeFilter(tab.id)}
                  className={`rounded-md px-3 py-2 text-xs font-semibold border transition-colors ${
                    scopeFilter === tab.id
                      ? 'bg-[#13293D] text-white border-[#13293D]'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
              {selectedCustomerId && (
                <button
                  type="button"
                  onClick={() => setSelectedCustomerId('')}
                  className={LP_BTN_SECONDARY}
                >
                  Tous les clients
                </button>
              )}
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 cursor-pointer pt-0.5">
              <input
                type="checkbox"
                checked={autoNotifyOnCheck}
                onChange={(e) => setAutoNotifyOnCheck(e.target.checked)}
                className="rounded border-slate-300 accent-[#EA580C]"
              />
              Publier automatiquement la mise à jour sur le site client à chaque case cochée
            </label>
          </div>
        </div>
      </div>

      {/* Liste des dépôts avec cases à cocher + compte à rebours + photos */}
      {visibleOrders.length === 0 ? (
        <div className={LP_CARD}>
          <LpEmptyState
            icon={<ListChecks className="w-5 h-5" />}
            title={
              selectedCustomer
                ? `Aucun dépôt trouvé pour ${selectedCustomer.first_name} ${selectedCustomer.last_name}`
                : 'Aucun dépôt en cours à suivre'
            }
            description="Dès qu’une commande est enregistrée, vous pouvez cocher son avancement ici pour informer le client en temps réel sur votre site."
            action={
              onRequestCreateOrder ? (
                <button
                  type="button"
                  onClick={() => onRequestCreateOrder(selectedCustomer || undefined)}
                  className={LP_BTN_PRIMARY}
                >
                  <Plus className="w-4 h-4" />
                  Enregistrer un dépôt
                </button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <div className="space-y-4">
          {visibleOrders.map((order) => {
            const rank = getOrderStepRank(order.status);
            const progressPct = Math.min(100, Math.round((Math.min(rank, 6) / 6) * 100));
            const stMeta = ORDER_STATUS_META[order.status] || ORDER_STATUS_META.received;
            const countdown = computeRemainingCountdown(order.expected_ready_at, order.status);
            const photos = getOrderDepositPhotos(order, tenant);
            const isBusy = busyOrderId === order.id;
            const isNotifying = notifyingOrderId === order.id;
            const isUploading = uploadingPhotoOrderId === order.id;
            const clientFullName = `${order.customer_first_name || ''} ${order.customer_last_name || ''}`.trim() || 'Client';
            const whatsappUrl = buildWhatsAppDirectUrl(
              order.customer_phone || '',
              `Bonjour ${order.customer_first_name || ''}, votre commande ${order.order_ref} chez ${tenant.name} est à l’étape « ${stMeta.label} » (${countdown.label}).`
            );

            const countdownStyle =
              countdown.tone === 'done'
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : countdown.tone === 'late'
                ? 'bg-red-50 text-red-700 border-red-200'
                : countdown.tone === 'soon'
                ? 'bg-amber-50 text-amber-800 border-amber-200'
                : 'bg-sky-50 text-sky-800 border-sky-200';

            return (
              <div key={order.id} className={`${LP_CARD} p-4 sm:p-5 space-y-4`}>
                {/* En-tête de la carte dépôt */}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-slate-200">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="font-mono font-extrabold text-sm text-slate-900 bg-slate-100 border border-slate-300 rounded-md px-2.5 py-1">
                      {order.order_ref}
                    </span>
                    <div>
                      <div className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                        <UserCheck className="w-3.5 h-3.5 text-[#EA580C]" />
                        {clientFullName}
                      </div>
                      <div className="text-xs text-slate-500 tabular-nums">
                        {order.customer_phone || '—'} · {order.items_count} pièce(s) · Déposé le {formatDateFr(order.deposited_at)}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-bold tabular-nums ${countdownStyle}`}
                    >
                      <Clock className="w-3.5 h-3.5" />
                      {countdown.label}
                    </span>
                    <span
                      className="inline-flex items-center rounded-md px-2.5 py-1 text-xs font-bold"
                      style={{ backgroundColor: stMeta.bg, color: stMeta.text }}
                    >
                      {stMeta.label}
                    </span>
                    <span className="text-xs font-bold text-slate-800 tabular-nums">
                      {formatFCFA(order.total_xof, tenant.currency)}
                    </span>
                  </div>
                </div>

                {/* Barre de progression globale */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-700">
                      Progression visible par le client sur le site
                    </span>
                    <span className="font-bold text-[#EA580C] tabular-nums">{progressPct}%</span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${progressPct}%`,
                        backgroundColor: progressPct >= 100 ? '#16A34A' : '#EA580C',
                      }}
                    />
                  </div>
                </div>

                {/* Cases à cocher interactives */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                  {TRACKING_STEPS.map((step) => {
                    const checked = rank >= step.stepRank;
                    const isCurrent =
                      order.status === step.key ||
                      (step.key === 'washing' && order.status === 'dry_cleaning') ||
                      (step.key === 'ready' && order.status === 'partially_picked_up');
                    return (
                      <button
                        key={step.key}
                        type="button"
                        disabled={isBusy || order.status === 'picked_up'}
                        onClick={() => handleToggleStep(order, step.key, step.comment)}
                        className={`rounded-md border p-2.5 text-left transition-all flex items-start gap-2 cursor-pointer disabled:opacity-60 ${
                          isCurrent
                            ? 'border-[#EA580C] bg-orange-50 ring-2 ring-orange-500/15'
                            : checked
                            ? 'border-emerald-300 bg-emerald-50/70 hover:border-emerald-400'
                            : 'border-slate-300 bg-white hover:border-[#EA580C]/60 hover:bg-slate-50'
                        }`}
                      >
                        <span
                          className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center shrink-0 border transition-colors ${
                            checked
                              ? 'bg-emerald-600 border-emerald-600 text-white'
                              : 'bg-white border-slate-400 text-transparent'
                          }`}
                        >
                          <Check className="w-3 h-3" />
                        </span>
                        <div className="min-w-0">
                          <div
                            className={`text-xs font-bold leading-tight ${
                              isCurrent
                                ? 'text-[#C2410C]'
                                : checked
                                ? 'text-emerald-900'
                                : 'text-slate-700'
                            }`}
                          >
                            {step.shortLabel}
                          </div>
                          <div className="text-[10px] text-slate-500 leading-tight mt-0.5 truncate">
                            {step.label}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Photos du dépôt + actions notification */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-200">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-semibold text-slate-600 inline-flex items-center gap-1">
                      <ImageIcon className="w-3.5 h-3.5 text-[#EA580C]" />
                      Photos dépôt ({photos.length}/4) :
                    </span>
                    {photos.map((url, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setLightboxPhoto(url)}
                        className="w-11 h-11 rounded-md overflow-hidden border border-slate-300 hover:border-[#EA580C] transition-colors shrink-0"
                        title="Agrandir la photo du dépôt"
                      >
                        <img src={url} alt={`Dépôt ${idx + 1}`} className="w-full h-full object-cover" />
                      </button>
                    ))}
                    {photos.length < 4 && (
                      <button
                        type="button"
                        disabled={isUploading}
                        onClick={() => {
                          photoTargetOrderRef.current = order;
                          photoInputRef.current?.click();
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-dashed border-slate-400 bg-slate-50 px-2.5 py-2 text-[11px] font-semibold text-slate-700 hover:border-[#EA580C] hover:text-[#EA580C] transition-colors"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        {isUploading ? 'Envoi...' : '+ Photo'}
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {order.status !== 'dry_cleaning' && rank <= 2 && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          handleToggleStep(order, 'dry_cleaning', 'Nettoyage à sec en cours.')
                        }
                        className={LP_BTN_SECONDARY}
                      >
                        <Sparkles className="w-3.5 h-3.5 text-violet-600" />
                        À sec
                      </button>
                    )}
                    {order.status === 'ready' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          handleToggleStep(order, 'picked_up', 'Vêtements remis au client.')
                        }
                        className="inline-flex items-center gap-1.5 rounded-md border border-emerald-600 bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors"
                      >
                        <PackageCheck className="w-3.5 h-3.5" />
                        Marquer remis
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isNotifying}
                      onClick={() => handleNotifyClient(order)}
                      className={LP_BTN_PRIMARY}
                    >
                      {isNotifying ? (
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Bell className="w-3.5 h-3.5" />
                      )}
                      {isNotifying ? 'Envoi...' : 'Notifier sur le site'}
                    </button>
                    {whatsappUrl && (
                      <a
                        href={whatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        WhatsApp
                      </a>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Lightbox aperçu photo plein format */}
      <LpModal
        open={Boolean(lightboxPhoto)}
        onClose={() => setLightboxPhoto(null)}
        title="Photo du dépôt client"
        subtitle="Vérification visuelle des vêtements déposés"
        icon={<CheckCircle2 className="w-5 h-5 text-[#EA580C]" />}
        maxWidth="2xl"
      >
        {lightboxPhoto && (
          <div className="flex flex-col items-center gap-3">
            <img
              src={lightboxPhoto}
              alt="Dépôt client"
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
