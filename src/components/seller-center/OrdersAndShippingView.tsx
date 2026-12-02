/**
 * Commandes (7 onglets clairs + actions contextuelles + 4 PDF réels)
 * + Centre Livraisons & Retours (Suivi livreur/colis libre, preuves photo, stats 100 % réelles)
 */
import React, { useState, useMemo, useRef } from 'react';
import {
  ShoppingBag,
  Check,
  X,
  FileText,
  Printer,
  Download,
  PackageCheck,
  Truck,
  MessageCircle,
  AlertTriangle,
  Search,
  Camera,
  RotateCcw,
  Clock,
  CheckCircle2,
  MapPin,
  Phone,
  Loader2,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';
import { ActionOverflowMenu, EmptySellerState, SellerCard, SellerModal, sellerInputClass } from './SellerUiPrimitives';
import { ORDER_STATUS_META, type SellerBootstrapData, type SellerOrder } from './types';
import {
  SellerCenterAPI,
  formatFcfa,
  generateOrderPdf,
  uploadSellerFileToR2,
} from '../../services/sellerCenterApi';
import { openClipTokConversation } from '../../services/api';

// 7 onglets clairs et sans doublons
const ORDER_TABS: { id: string; label: string; match: (s: string) => boolean }[] = [
  { id: 'all', label: 'Toutes', match: () => true },
  { id: 'pending', label: 'En attente', match: (s) => ['new', 'pending', 'to_confirm'].includes(s) },
  { id: 'preparing', label: 'En préparation', match: (s) => ['confirmed', 'preparing', 'ready_to_ship'].includes(s) },
  { id: 'in_delivery', label: 'Expédiées / En transit', match: (s) => ['shipped', 'in_transit'].includes(s) },
  { id: 'delivered', label: 'Livrées', match: (s) => s === 'delivered' },
  { id: 'cancelled', label: 'Annulées', match: (s) => s === 'cancelled' },
  { id: 'issues', label: 'Retours & litiges', match: (s) => ['dispute', 'returned', 'refunded'].includes(s) },
];

const QUICK_CARRIER_SUGGESTIONS = [
  'Coursier boutique',
  'Yango Delivery',
  'Retrait en boutique',
  'Transport inter-villes',
  'Livreur indépendant',
];

function getPaymentBadge(status?: string, method?: string): { label: string; cls: string } {
  const s = String(status || '').toLowerCase();
  if (s === 'paid') {
    return { label: 'Payé', cls: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30' };
  }
  if (s === 'refunded') {
    return { label: 'Remboursé', cls: 'bg-zinc-500/15 text-zinc-400 border-zinc-500/30' };
  }
  if (s === 'cod' || String(method || '').toLowerCase().includes('livraison')) {
    return { label: 'À payer à la livraison', cls: 'bg-amber-500/15 text-amber-400 border-amber-500/30' };
  }
  return { label: 'Paiement en attente', cls: 'bg-sky-500/15 text-sky-400 border-sky-500/30' };
}

function formatShippingHours(avgHours: number | null): string {
  if (avgHours === null || !Number.isFinite(avgHours)) return '—';
  if (avgHours < 1) return `${Math.max(1, Math.round(avgHours * 60))} min`;
  if (avgHours < 48) return `${Math.round(avgHours)}h`;
  return `${(avgHours / 24).toFixed(1)} j`;
}

interface Props {
  mode: 'orders' | 'shipping_returns';
  data: SellerBootstrapData;
  isDark: boolean;
  initialFilter?: string;
  onOpenChat: () => void;
  onRefresh: () => void;
  notify: (msg: string) => void;
}

export const OrdersAndShippingView: React.FC<Props> = ({
  mode,
  data,
  isDark,
  initialFilter,
  onOpenChat,
  onRefresh,
  notify,
}) => {
  const normalizedInitialTab = useMemo(() => {
    if (!initialFilter) return 'all';
    if (ORDER_TABS.some((t) => t.id === initialFilter)) return initialFilter;
    if (['new', 'to_confirm'].includes(initialFilter)) return 'pending';
    if (['confirmed', 'ready_to_ship'].includes(initialFilter)) return 'preparing';
    if (['shipped', 'in_transit'].includes(initialFilter)) return 'in_delivery';
    if (['dispute', 'returned', 'refunded'].includes(initialFilter)) return 'issues';
    return 'all';
  }, [initialFilter]);

  const [tab, setTab] = useState(normalizedInitialTab);
  const [search, setSearch] = useState('');
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);

  // Modales partagées (accessibles depuis Commandes ET Livraisons & retours)
  const [detailOrder, setDetailOrder] = useState<SellerOrder | null>(null);
  const [trackingModal, setTrackingModal] = useState<SellerOrder | null>(null);
  const [trackingStatus, setTrackingStatus] = useState<'shipped' | 'in_transit'>('shipped');
  const [carrierInput, setCarrierInput] = useState('');
  const [courierPhoneInput, setCourierPhoneInput] = useState('');
  const [trackingInput, setTrackingInput] = useState('');
  const [shippingFeeInput, setShippingFeeInput] = useState('0');
  const [savingTracking, setSavingTracking] = useState(false);

  const [disputeModal, setDisputeModal] = useState<SellerOrder | null>(null);
  const [disputeType, setDisputeType] = useState<'dispute' | 'returned' | 'refunded'>('dispute');
  const [disputeReason, setDisputeReason] = useState('');
  const [returnProofUrl, setReturnProofUrl] = useState('');
  const [uploadingProof, setUploadingProof] = useState(false);
  const [savingDispute, setSavingDispute] = useState(false);
  const proofInputRef = useRef<HTMLInputElement>(null);

  const shopName = data.shopProfile?.shop_name || 'Ma Boutique';
  const shopMeta = {
    phone: data.shopProfile?.shop_phone || data.shopProfile?.shop_whatsapp || '',
    city: data.shopProfile?.shop_city || '',
    address: data.shopProfile?.shop_address || '',
  };

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    const tabDef = ORDER_TABS.find((t) => t.id === tab) || ORDER_TABS[0];
    return data.orders.filter((o) => {
      if (mode === 'orders' && !tabDef.match(o.status)) return false;
      if (q) {
        const hay = `${o.order_ref} ${o.buyer_name || ''} ${o.buyer_phone || ''} ${o.product_title} ${o.tracking_number || ''} ${o.carrier || ''} ${o.shipping_city || ''} ${o.shipping_address || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data.orders, tab, search, mode]);

  const updateOrder = async (order: SellerOrder, payload: Record<string, any>, toastMsg: string) => {
    setBusyOrderId(order.id);
    try {
      await SellerCenterAPI.orderAction(order.id, payload);
      notify(toastMsg);
      setTrackingModal(null);
      setDisputeModal(null);
      setDetailOrder(null);
      onRefresh();
    } catch (e: any) {
      notify(e?.message || 'Erreur lors de la mise à jour de la commande.');
    } finally {
      setBusyOrderId(null);
    }
  };

  const openShippingModal = (o: SellerOrder, defaultNextStatus: 'shipped' | 'in_transit' = 'shipped') => {
    setTrackingModal(o);
    setTrackingStatus(o.status === 'shipped' ? 'in_transit' : defaultNextStatus);
    setCarrierInput(o.carrier || (o.payment_method === 'Retrait en boutique' ? 'Retrait en boutique' : 'Coursier boutique'));
    setCourierPhoneInput(o.courier_phone || '');
    setTrackingInput(o.tracking_number || `SUIVI-${(o.order_ref || o.id.slice(-6)).replace(/^CMD-/, '')}`);
    setShippingFeeInput(String(Math.max(0, Number(o.shipping_fee || 0))));
  };

  const handleConfirmShipping = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trackingModal) return;
    setSavingTracking(true);
    try {
      const cleanCarrier = carrierInput.trim() || 'Coursier boutique';
      const feeNum = Math.max(0, Math.round(Number(shippingFeeInput) || 0));
      await SellerCenterAPI.orderAction(trackingModal.id, {
        status: trackingStatus,
        carrier: cleanCarrier,
        courier_phone: courierPhoneInput.trim(),
        tracking_number: trackingInput.trim(),
        shipping_fee: feeNum,
        event_label:
          trackingStatus === 'in_transit'
            ? `Colis en transit (${cleanCarrier})`
            : `Expédiée via ${cleanCarrier}`,
      });
      notify(
        trackingStatus === 'in_transit'
          ? 'Statut passé à « En transit » et suivi mis à jour !'
          : 'Expédition confirmée ! Le client voit désormais son suivi en direct.'
      );
      setTrackingModal(null);
      setDetailOrder(null);
      onRefresh();
    } catch (err: any) {
      notify(err?.message || "Impossible d'enregistrer l'expédition.");
    } finally {
      setSavingTracking(false);
    }
  };

  const openDisputeModal = (o: SellerOrder, kind: 'dispute' | 'returned' | 'refunded' = 'dispute') => {
    setDisputeModal(o);
    setDisputeType(kind);
    setDisputeReason(o.dispute_reason || o.return_reason || '');
    setReturnProofUrl(o.return_proof_url || '');
  };

  const handleConfirmDispute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!disputeModal) return;
    setSavingDispute(true);
    try {
      const labels: Record<typeof disputeType, string> = {
        dispute: 'Litige / problème livraison enregistré',
        returned: 'Retour produit enregistré',
        refunded: 'Remboursement effectué',
      };
      await SellerCenterAPI.orderAction(disputeModal.id, {
        status: disputeType,
        dispute_reason: disputeType === 'dispute' ? disputeReason.trim() : disputeModal.dispute_reason || '',
        return_reason: disputeType !== 'dispute' ? disputeReason.trim() : disputeModal.return_reason || '',
        return_proof_url: returnProofUrl,
        event_label: labels[disputeType],
      });
      notify('Dossier enregistré dans le suivi de la commande.');
      setDisputeModal(null);
      setDetailOrder(null);
      onRefresh();
    } catch (err: any) {
      notify(err?.message || "Impossible d'enregistrer le dossier.");
    } finally {
      setSavingDispute(false);
    }
  };

  const handleContactBuyer = async (order: SellerOrder) => {
    try {
      await openClipTokConversation({
        targetUserId: order.buyer_id,
        targetName: order.buyer_name || 'Client',
        targetPhone: order.buyer_phone || '',
        productId: order.product_id,
        productTitle: order.product_title,
        productPrice: order.product_price,
        productImage: order.product_image || '',
      });
      notify(`Conversation ouverte avec ${order.buyer_name || 'le client'}.`);
      onOpenChat();
    } catch {
      notify('Impossible d’ouvrir la messagerie pour ce client.');
    }
  };

  const handleUploadProof = async (file: File | null) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      notify('Veuillez choisir une image (JPG, PNG ou WebP).');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      notify('Image trop lourde (8 Mo maximum).');
      return;
    }
    setUploadingProof(true);
    try {
      const up = await uploadSellerFileToR2(file, 'proofs');
      setReturnProofUrl(up.url);
      notify('Preuve photographique jointe avec succès.');
    } catch (e: any) {
      notify(e?.message || 'Échec de l’import de la preuve photo.');
    } finally {
      setUploadingProof(false);
    }
  };

  // Métriques logistiques 100 % réelles + Return Intelligence
  const logisticsStats = useMemo(() => {
    const nonCancelled = data.orders.filter((o) => o.status !== 'cancelled');
    const delivered = data.orders.filter((o) => o.status === 'delivered').length;
    const delayed = data.orders.filter(
      (o) =>
        ['confirmed', 'preparing', 'ready_to_ship', 'shipped', 'in_transit'].includes(o.status) &&
        Date.now() - new Date(o.created_at).getTime() > 48 * 3600000
    ).length;
    const returns = data.orders.filter((o) => ['returned', 'refunded', 'dispute'].includes(o.status));
    const successRate = nonCancelled.length > 0 ? Math.round((delivered / nonCancelled.length) * 100) : null;

    // Délai moyen réel d'expédition (heures entre created_at et premier événement shipped/in_transit/delivered)
    const shipDurationsHours: number[] = [];
    for (const o of data.orders) {
      if (!['shipped', 'in_transit', 'delivered'].includes(o.status)) continue;
      const createdMs = Date.parse(o.created_at || '');
      if (!Number.isFinite(createdMs)) continue;
      const shipEv = (o.events || []).find((ev) => ['shipped', 'in_transit', 'delivered'].includes(ev.status));
      const shipMs = Date.parse(shipEv?.at || o.updated_at || '');
      if (Number.isFinite(shipMs) && shipMs >= createdMs) {
        shipDurationsHours.push((shipMs - createdMs) / 3600000);
      }
    }
    const avgShipHours =
      shipDurationsHours.length > 0
        ? shipDurationsHours.reduce((a, b) => a + b, 0) / shipDurationsHours.length
        : null;

    // Return Intelligence — basé uniquement sur les vrais retours & litiges enregistrés
    const reasonBuckets: Record<string, number> = {
      'Taille / dimensions inadaptées': 0,
      'Qualité / produit défectueux': 0,
      'Non conforme à la description': 0,
      'Retard ou colis endommagé': 0,
    };
    returns.forEach((r) => {
      const txt = `${r.return_reason || ''} ${r.dispute_reason || ''}`.toLowerCase();
      if (/taille|pointure|petit|grand|dim|mesure/.test(txt)) reasonBuckets['Taille / dimensions inadaptées']++;
      else if (/qualit|cass|defaut|défaut|panne|abim|abîm/.test(txt)) reasonBuckets['Qualité / produit défectueux']++;
      else if (/photo|descrip|couleur|diff|mauvais|erreur/.test(txt)) reasonBuckets['Non conforme à la description']++;
      else reasonBuckets['Retard ou colis endommagé']++;
    });

    return {
      total: data.orders.length,
      delivered,
      delayed,
      returnsCount: returns.length,
      shippedSampleCount: shipDurationsHours.length,
      avgShipHours,
      successRate,
      reasonBuckets,
    };
  }, [data.orders]);

  // Action principale rapide (un seul clic adapté à l'étape exacte)
  const renderPrimaryQuickAction = (o: SellerOrder) => {
    const busy = busyOrderId === o.id;
    if (['new', 'pending', 'to_confirm'].includes(o.status)) {
      return (
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            updateOrder(o, { status: 'confirmed', event_label: 'Commande acceptée par le vendeur' }, 'Commande acceptée !')
          }
          className="px-2.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-white text-[11px] font-extrabold flex items-center gap-1 cursor-pointer disabled:opacity-50"
        >
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
          <span>Accepter</span>
        </button>
      );
    }
    if (['confirmed', 'preparing'].includes(o.status)) {
      return (
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            updateOrder(o, { status: 'ready_to_ship', event_label: 'Colis préparé et prêt à expédier' }, 'Colis prêt à expédier !')
          }
          className="px-2.5 py-1.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-[11px] font-extrabold flex items-center gap-1 cursor-pointer disabled:opacity-50"
        >
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <PackageCheck className="w-3.5 h-3.5" />}
          <span>Colis prêt</span>
        </button>
      );
    }
    if (o.status === 'ready_to_ship') {
      return (
        <button
          type="button"
          disabled={busy}
          onClick={() => openShippingModal(o, 'shipped')}
          className="px-2.5 py-1.5 rounded-xl bg-orange-500 hover:bg-orange-400 text-white text-[11px] font-extrabold flex items-center gap-1 cursor-pointer disabled:opacity-50"
        >
          <Truck className="w-3.5 h-3.5" />
          <span>Expédier</span>
        </button>
      );
    }
    if (['shipped', 'in_transit'].includes(o.status)) {
      return (
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            updateOrder(
              o,
              { status: 'delivered', event_label: 'Livraison confirmée par le vendeur' },
              'Commande marquée livrée !'
            )
          }
          className="px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-extrabold flex items-center gap-1 cursor-pointer disabled:opacity-50"
        >
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
          <span>Livrée</span>
        </button>
      );
    }
    if (['dispute', 'returned'].includes(o.status)) {
      return (
        <button
          type="button"
          disabled={busy}
          onClick={() => openDisputeModal(o, 'refunded')}
          className="px-2.5 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-400 text-[11px] font-extrabold flex items-center gap-1 cursor-pointer disabled:opacity-50"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Traiter</span>
        </button>
      );
    }
    return null;
  };

  // Menu d'actions contextuel (affiche uniquement les actions logiques selon le statut)
  const renderOrderActions = (o: SellerOrder) => {
    const actions: { label: string; icon?: React.ReactNode; onClick: () => void; danger?: boolean }[] = [];
    const s = o.status;

    actions.push({
      label: 'Voir détails & historique',
      icon: <Clock className="w-3.5 h-3.5 text-slate-400" />,
      onClick: () => setDetailOrder(o),
    });

    if (['new', 'pending', 'to_confirm'].includes(s)) {
      actions.push({
        label: 'Accepter la commande',
        icon: <Check className="w-3.5 h-3.5 text-emerald-400" />,
        onClick: () => updateOrder(o, { status: 'confirmed', event_label: 'Commande acceptée par le vendeur' }, 'Commande acceptée !'),
      });
    }

    if (['confirmed', 'preparing'].includes(s)) {
      actions.push({
        label: 'Marquer prête à expédier',
        icon: <PackageCheck className="w-3.5 h-3.5 text-indigo-400" />,
        onClick: () => updateOrder(o, { status: 'ready_to_ship', event_label: 'Colis préparé et prêt à expédier' }, 'Colis marqué prêt à expédier !'),
      });
    }

    if (['confirmed', 'preparing', 'ready_to_ship', 'shipped', 'in_transit'].includes(s)) {
      actions.push({
        label: ['shipped', 'in_transit'].includes(s) ? 'Modifier livreur / suivi' : 'Expédier + infos livreur',
        icon: <Truck className="w-3.5 h-3.5 text-cyan-400" />,
        onClick: () => openShippingModal(o, s === 'shipped' ? 'in_transit' : 'shipped'),
      });
    }

    if (['ready_to_ship', 'shipped', 'in_transit', 'dispute'].includes(s)) {
      actions.push({
        label: 'Confirmer livraison reçue',
        icon: <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />,
        onClick: () => updateOrder(o, { status: 'delivered', event_label: 'Livraison confirmée — paiement validé' }, 'Commande marquée livrée !'),
      });
    }

    if (['new', 'pending', 'to_confirm', 'confirmed', 'preparing', 'ready_to_ship'].includes(s)) {
      actions.push({
        label: 'Refuser / Annuler (restitue le stock)',
        icon: <X className="w-3.5 h-3.5 text-rose-400" />,
        danger: true,
        onClick: () => updateOrder(o, { status: 'cancelled', event_label: 'Commande annulée par le vendeur' }, 'Commande annulée et stock restitué.'),
      });
    }

    if (['shipped', 'in_transit', 'delivered', 'dispute', 'returned'].includes(s)) {
      actions.push({
        label: ['dispute', 'returned'].includes(s) ? 'Mettre à jour litige / rembourser' : 'Déclarer litige / retour',
        icon: <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />,
        onClick: () => openDisputeModal(o, s === 'returned' ? 'refunded' : 'dispute'),
      });
    }

    // Documents PDF & messagerie
    actions.push(
      {
        label: "Étiquette d'expédition (PDF)",
        icon: <MapPin className="w-3.5 h-3.5 text-violet-400" />,
        onClick: () => generateOrderPdf(o, 'shipping_label', shopName, shopMeta),
      },
      {
        label: 'Facture de vente (PDF)',
        icon: <FileText className="w-3.5 h-3.5 text-orange-400" />,
        onClick: () => generateOrderPdf(o, 'invoice', shopName, shopMeta),
      },
      {
        label: 'Bon de commande (PDF)',
        icon: <Printer className="w-3.5 h-3.5" />,
        onClick: () => generateOrderPdf(o, 'purchase_order', shopName, shopMeta),
      },
      {
        label: 'Reçu de paiement (PDF)',
        icon: <Download className="w-3.5 h-3.5 text-sky-400" />,
        onClick: () => generateOrderPdf(o, 'receipt', shopName, shopMeta),
      },
      {
        label: 'Contacter le client (ClipTok)',
        icon: <MessageCircle className="w-3.5 h-3.5 text-emerald-400" />,
        onClick: () => handleContactBuyer(o),
      }
    );

    return actions;
  };

  // ============================================================================
  // RENDU PRINCIPAL (COMMANDES OU LIVRAISONS & RETOURS) + MODALES PARTAGÉES
  // ============================================================================
  const toPack = filteredOrders.filter((o) => ['confirmed', 'preparing', 'ready_to_ship'].includes(o.status));
  const inDelivery = filteredOrders.filter((o) => ['shipped', 'in_transit'].includes(o.status));
  const issues = filteredOrders.filter((o) => ['dispute', 'returned', 'refunded'].includes(o.status));

  return (
    <div className="space-y-4 animate-fadeIn">
      {mode === 'shipping_returns' ? (
        <>
          {/* En-tête Centre Logistique & Retours */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div>
              <h2 className="text-base sm:text-lg font-black">Livraisons, Expéditions & Retours</h2>
              <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                Préparez vos colis, attribuez un livreur avec suivi temps réel, gérez les retours et imprimez vos étiquettes PDF
              </p>
            </div>
            <div className="relative w-full sm:w-72">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filtrer par n°, client, livreur ou suivi..."
                className={`${sellerInputClass(isDark)} pl-8`}
              />
            </div>
          </div>

          {/* 4 Indicateurs logistiques 100 % réels */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
            <SellerCard isDark={isDark} className="p-3.5 sm:p-4">
              <div className="text-[11px] opacity-65">Taux de livraison réussie</div>
              <div className="text-2xl font-black text-emerald-400 mt-1">
                {logisticsStats.successRate !== null ? `${logisticsStats.successRate}%` : '—'}
              </div>
              <div className="text-[10px] opacity-60 mt-0.5">{logisticsStats.delivered} commande(s) livrée(s)</div>
            </SellerCard>
            <SellerCard isDark={isDark} className="p-3.5 sm:p-4">
              <div className="text-[11px] opacity-65">Délai moyen d’expédition</div>
              <div className="text-2xl font-black text-sky-400 mt-1">
                {formatShippingHours(logisticsStats.avgShipHours)}
              </div>
              <div className="text-[10px] opacity-60 mt-0.5">
                {logisticsStats.shippedSampleCount > 0
                  ? `Sur ${logisticsStats.shippedSampleCount} expédition(s) réelle(s)`
                  : 'Aucune expédition enregistrée'}
              </div>
            </SellerCard>
            <SellerCard isDark={isDark} className="p-3.5 sm:p-4">
              <div className="text-[11px] opacity-65">Colis en retard (&gt;48h)</div>
              <div className={`text-2xl font-black mt-1 ${logisticsStats.delayed > 0 ? 'text-amber-400' : 'text-emerald-400'}`}>
                {logisticsStats.delayed}
              </div>
              <div className="text-[10px] opacity-60 mt-0.5">
                {logisticsStats.delayed > 0 ? 'À relancer auprès du livreur' : 'Aucun retard en cours'}
              </div>
            </SellerCard>
            <SellerCard isDark={isDark} className="p-3.5 sm:p-4">
              <div className="text-[11px] opacity-65">Retours & litiges</div>
              <div className={`text-2xl font-black mt-1 ${logisticsStats.returnsCount > 0 ? 'text-rose-400' : 'text-slate-400'}`}>
                {logisticsStats.returnsCount}
              </div>
              <div className="text-[10px] opacity-60 mt-0.5">Avec suivi et preuves photo</div>
            </SellerCard>
          </div>

          {/* 3 Files opérationnelles */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {[
              {
                title: `À préparer / Prêtes (${toPack.length})`,
                items: toPack,
                color: 'text-indigo-400',
                empty: 'Aucune commande confirmée en attente de préparation.',
              },
              {
                title: `Expédiées / En transit (${inDelivery.length})`,
                items: inDelivery,
                color: 'text-cyan-400',
                empty: 'Aucun colis actuellement en cours de livraison.',
              },
              {
                title: `Retours, litiges & remb. (${issues.length})`,
                items: issues,
                color: 'text-rose-400',
                empty: 'Aucun retour ni litige signalé.',
              },
            ].map((col, idx) => (
              <SellerCard key={idx} isDark={isDark} className="p-4 space-y-2.5">
                <h4 className={`text-xs font-black ${col.color}`}>{col.title}</h4>
                {col.items.length === 0 ? (
                  <div className="text-[11px] opacity-60 py-6 text-center">{col.empty}</div>
                ) : (
                  col.items.map((o) => {
                    const st = ORDER_STATUS_META[o.status] || ORDER_STATUS_META.pending;
                    return (
                      <div
                        key={o.id}
                        className={`p-3 rounded-xl border space-y-2 text-xs ${
                          isDark ? 'bg-white/[0.03] border-white/10' : 'bg-slate-50 border-slate-200'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <button
                              type="button"
                              onClick={() => setDetailOrder(o)}
                              className="font-black hover:text-orange-400 cursor-pointer"
                            >
                              #{o.order_ref}
                            </button>
                            <span className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-black border ${st.bg} ${st.color}`}>
                              {st.label}
                            </span>
                          </div>
                          <ActionOverflowMenu isDark={isDark} actions={renderOrderActions(o)} />
                        </div>

                        <div className="truncate font-bold">
                          {o.product_title} {o.variant_label ? `(${o.variant_label})` : ''} ×{o.quantity}
                        </div>

                        <div className="text-[11px] opacity-75 space-y-0.5">
                          <div className="truncate">
                            👤 {o.buyer_name || 'Client'} {o.buyer_phone ? `• ${o.buyer_phone}` : ''}
                          </div>
                          <div className="truncate">
                            📍 {o.shipping_address ? `${o.shipping_address}, ` : ''}{o.shipping_city || 'Abidjan'}
                          </div>
                          {(o.carrier || o.tracking_number) && (
                            <div className="truncate text-cyan-400 font-semibold">
                              🚚 {o.carrier || 'Livreur'} {o.courier_phone ? `(${o.courier_phone})` : ''}{' '}
                              {o.tracking_number ? `• ${o.tracking_number}` : ''}
                            </div>
                          )}
                          {(o.return_reason || o.dispute_reason) && (
                            <div className="text-rose-400 line-clamp-2 pt-0.5">
                              ⚠ {o.return_reason || o.dispute_reason}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/10">
                          <button
                            type="button"
                            onClick={() => generateOrderPdf(o, 'shipping_label', shopName, shopMeta)}
                            className="text-[10.5px] font-bold text-violet-400 hover:underline flex items-center gap-1 cursor-pointer"
                          >
                            <MapPin className="w-3 h-3" /> Étiquette PDF
                          </button>
                          {renderPrimaryQuickAction(o)}
                        </div>
                      </div>
                    );
                  })
                )}
              </SellerCard>
            ))}
          </div>

          {/* Analyse réelle des motifs de retours (Return Intelligence) */}
          <SellerCard isDark={isDark} className="p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-black">
                <RotateCcw className="w-4 h-4 text-rose-400" />
                <span>Analyse des motifs de retours & litiges</span>
              </div>
              <span className="text-[11px] opacity-60">{logisticsStats.returnsCount} dossier(s) réel(s)</span>
            </div>
            {logisticsStats.returnsCount === 0 ? (
              <div className="text-xs opacity-65 py-3 text-center">
                Aucun retour ni litige enregistré pour le moment — excellent indicateur qualité !
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {Object.entries(logisticsStats.reasonBuckets).map(([label, count]) => (
                  <div
                    key={label}
                    className={`flex items-center justify-between text-xs p-3 rounded-xl border ${
                      isDark ? 'bg-white/5 border-white/10' : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <span className="pr-2 font-semibold">{label}</span>
                    <span className="font-mono font-black text-orange-400">{count}</span>
                  </div>
                ))}
              </div>
            )}
          </SellerCard>
        </>
      ) : (
        <>
          {/* MODE COMMANDES : 4 KPIs clairs */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 sm:gap-3">
            {[
              { l: 'En attente d’action', v: data.orders.filter((o) => ['new', 'pending', 'to_confirm'].includes(o.status)).length, c: 'text-orange-400' },
              { l: 'En préparation / transit', v: data.orders.filter((o) => ['confirmed', 'preparing', 'ready_to_ship', 'shipped', 'in_transit'].includes(o.status)).length, c: 'text-sky-400' },
              { l: 'Livrées / Complétées', v: data.orders.filter((o) => o.status === 'delivered').length, c: 'text-emerald-400' },
              { l: 'Annulées / Retours', v: data.orders.filter((o) => ['cancelled', 'returned', 'refunded', 'dispute'].includes(o.status)).length, c: 'text-rose-400' },
            ].map((k, i) => (
              <SellerCard key={i} isDark={isDark} className="p-3.5">
                <div className="text-[11px] opacity-65">{k.l}</div>
                <div className={`text-xl font-black mt-1 ${k.c}`}>{k.v}</div>
              </SellerCard>
            ))}
          </div>

          {/* 7 Onglets clairs + Recherche */}
          <SellerCard isDark={isDark} className="p-3 space-y-3">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Rechercher par n° commande, nom/téléphone client, produit, ville ou n° suivi..."
                className={`${sellerInputClass(isDark)} pl-8`}
              />
            </div>
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {ORDER_TABS.map((t) => {
                const count = data.orders.filter((o) => t.match(o.status)).length;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTab(t.id)}
                    className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold whitespace-nowrap cursor-pointer transition flex items-center gap-1.5 ${
                      tab === t.id
                        ? 'bg-orange-500 text-white'
                        : isDark
                        ? 'bg-[#171c2b] text-slate-400 hover:text-white'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    <span>{t.label}</span>
                    {count > 0 && <span className="px-1.5 py-0.2 rounded-full bg-black/25 text-[9.5px] font-black">{count}</span>}
                  </button>
                );
              })}
            </div>
          </SellerCard>

          {/* Liste commandes (PC + Mobile) */}
          {filteredOrders.length === 0 ? (
            <EmptySellerState
              icon={<ShoppingBag className="w-6 h-6" />}
              title="Aucune commande dans cette catégorie"
              description="Dès qu’un client passe commande sur StudyMarket, elle apparaît instantanément ici avec ses coordonnées complètes et son suivi."
              isDark={isDark}
            />
          ) : (
            <div className="space-y-2.5">
              {filteredOrders.map((o) => {
                const st = ORDER_STATUS_META[o.status] || ORDER_STATUS_META.pending;
                const payBadge = getPaymentBadge(o.payment_status, o.payment_method);
                return (
                  <SellerCard key={o.id} isDark={isDark} className="p-3.5 sm:p-4">
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        {o.product_image ? (
                          <img src={o.product_image} alt="" className="w-12 h-12 rounded-xl object-cover shrink-0 border border-white/10" />
                        ) : (
                          <div className="w-12 h-12 rounded-xl bg-orange-500/15 text-orange-400 flex items-center justify-center shrink-0">
                            <ShoppingBag className="w-5 h-5" />
                          </div>
                        )}
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <button
                              type="button"
                              onClick={() => setDetailOrder(o)}
                              className="text-xs sm:text-sm font-black hover:text-orange-400 cursor-pointer"
                            >
                              #{o.order_ref || o.id.slice(-6)}
                            </button>
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${st.bg} ${st.color}`}>
                              {st.label}
                            </span>
                            <span className={`px-2 py-0.5 rounded-full text-[9.5px] font-bold border ${payBadge.cls}`}>
                              {payBadge.label}
                            </span>
                            <span className="text-[10px] opacity-60 font-mono">{new Date(o.created_at).toLocaleDateString('fr-FR')}</span>
                          </div>
                          <div className="text-xs font-bold truncate">
                            {o.product_title} {o.variant_label ? `(${o.variant_label})` : ''} × {o.quantity}
                          </div>
                          <div className="text-[11px] opacity-75 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span>👤 {o.buyer_name || 'Client'}</span>
                            {o.buyer_phone && (
                              <a href={`tel:${o.buyer_phone}`} className="text-sky-400 hover:underline font-semibold">
                                📞 {o.buyer_phone}
                              </a>
                            )}
                            <span>
                              📍 {o.shipping_address ? `${o.shipping_address}, ` : ''}{o.shipping_city || 'Abidjan'}
                            </span>
                            <span>💳 {o.payment_method || 'Paiement à la livraison'}</span>
                          </div>
                          {(o.carrier || o.tracking_number) && (
                            <div className="text-[10.5px] text-cyan-400 font-semibold">
                              🚚 {o.carrier || 'Livreur'}
                              {o.courier_phone ? ` (${o.courier_phone})` : ''}
                              {o.tracking_number ? ` • Suivi : ${o.tracking_number}` : ''}
                              {o.shipping_fee > 0 ? ` • Livr. ${formatFcfa(o.shipping_fee)}` : ''}
                            </div>
                          )}
                          {(o.return_reason || o.dispute_reason) && (
                            <div className="text-[11px] text-rose-400 font-semibold">
                              ⚠ {o.return_reason || o.dispute_reason}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center justify-between md:justify-end gap-2.5 pt-2 md:pt-0 border-t md:border-t-0 border-white/10 shrink-0">
                        <div className="text-left md:text-right">
                          <div className="text-sm font-black text-orange-400">{formatFcfa(o.total_amount)}</div>
                          {o.promo_code && Number(o.discount_amount || 0) > 0 && (
                            <div className="text-[10px] text-amber-400 font-bold">
                              🎟 {o.promo_code} (-{formatFcfa(Number(o.discount_amount || 0))})
                            </div>
                          )}
                          <div className="text-[10px] text-emerald-400 font-bold">
                            Net vendeur : {formatFcfa(o.net_seller_amount)}
                            {o.commission_amount === 0 ? ' (0% comm.)' : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap justify-end">
                          {renderPrimaryQuickAction(o)}
                          <button
                            type="button"
                            onClick={() => setDetailOrder(o)}
                            className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-bold cursor-pointer ${
                              isDark ? 'bg-white/5 hover:bg-white/10 border-white/10' : 'bg-slate-100 hover:bg-slate-200 border-slate-200'
                            }`}
                          >
                            Détails
                          </button>
                          <ActionOverflowMenu isDark={isDark} actions={renderOrderActions(o)} />
                        </div>
                      </div>
                    </div>
                  </SellerCard>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* ================================================================== */}
      {/* MODALE 1 : DÉTAILS COMPLETS + CHRONOLOGIE + PREUVE PHOTO + 4 PDF   */}
      {/* ================================================================== */}
      <SellerModal
        open={Boolean(detailOrder)}
        onClose={() => setDetailOrder(null)}
        title={`Commande #${detailOrder?.order_ref || ''}`}
        subtitle="Coordonnées client, livraison, répartition financière et historique complet"
        isDark={isDark}
      >
        {detailOrder && (() => {
          const payBadge = getPaymentBadge(detailOrder.payment_status, detailOrder.payment_method);
          return (
            <div className="space-y-4 text-xs">
              <div className={`grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3.5 rounded-xl border ${isDark ? 'bg-white/5 border-white/10' : 'bg-slate-50 border-slate-200'}`}>
                <div>
                  <span className="opacity-60">Client :</span> <strong>{detailOrder.buyer_name || 'Client'}</strong>
                </div>
                <div>
                  <span className="opacity-60">Téléphone :</span>{' '}
                  {detailOrder.buyer_phone ? (
                    <a href={`tel:${detailOrder.buyer_phone}`} className="font-bold text-sky-400 hover:underline inline-flex items-center gap-1">
                      <Phone className="w-3 h-3" /> {detailOrder.buyer_phone}
                    </a>
                  ) : (
                    <strong>Non renseigné</strong>
                  )}
                </div>
                <div className="sm:col-span-2">
                  <span className="opacity-60">Adresse de livraison :</span>{' '}
                  <strong>
                    {detailOrder.shipping_address ? `${detailOrder.shipping_address}, ` : ''}
                    {detailOrder.shipping_city || 'Abidjan'}
                    {detailOrder.shipping_country ? ` (${detailOrder.shipping_country})` : ''}
                  </strong>
                </div>
                <div>
                  <span className="opacity-60">Article :</span>{' '}
                  <strong>
                    {detailOrder.product_title} {detailOrder.variant_label ? `(${detailOrder.variant_label})` : ''} ×{detailOrder.quantity}
                  </strong>
                </div>
                <div>
                  <span className="opacity-60">Paiement :</span>{' '}
                  <strong>{detailOrder.payment_method || 'Paiement à la livraison'}</strong>{' '}
                  <span className={`ml-1 px-1.5 py-0.5 rounded-full text-[9.5px] font-bold border ${payBadge.cls}`}>{payBadge.label}</span>
                </div>
                <div>
                  <span className="opacity-60">Livreur / Transporteur :</span>{' '}
                  <strong>{detailOrder.carrier || 'Non attribué'}</strong>
                  {detailOrder.courier_phone && (
                    <a href={`tel:${detailOrder.courier_phone}`} className="ml-1.5 text-cyan-400 hover:underline font-semibold">
                      ({detailOrder.courier_phone})
                    </a>
                  )}
                </div>
                <div>
                  <span className="opacity-60">N° de suivi :</span>{' '}
                  <strong className="font-mono text-cyan-400">{detailOrder.tracking_number || 'En attente'}</strong>
                </div>
                <div>
                  <span className="opacity-60">Total produit :</span> <strong>{formatFcfa(detailOrder.total_amount)}</strong>
                </div>
                {detailOrder.promo_code && Number(detailOrder.discount_amount || 0) > 0 && (
                  <div>
                    <span className="opacity-60">Code promo appliqué :</span>{' '}
                    <strong className="text-amber-400">
                      {detailOrder.promo_code} (-{formatFcfa(Number(detailOrder.discount_amount || 0))})
                    </strong>
                  </div>
                )}
                <div>
                  <span className="opacity-60">Frais livraison :</span>{' '}
                  <strong>{detailOrder.shipping_fee > 0 ? formatFcfa(detailOrder.shipping_fee) : '0 FCFA (Gratuite)'}</strong>
                </div>
                <div>
                  <span className="opacity-60">Commission DKD :</span>{' '}
                  <strong className={detailOrder.commission_amount > 0 ? 'text-amber-400' : 'text-emerald-400'}>
                    {detailOrder.commission_amount > 0 ? `-${formatFcfa(detailOrder.commission_amount)}` : '0 FCFA (0 %)'}
                  </strong>
                </div>
                <div>
                  <span className="opacity-60">Net vendeur :</span>{' '}
                  <strong className="text-emerald-400">{formatFcfa(detailOrder.net_seller_amount)}</strong>
                </div>
                {detailOrder.note && (
                  <div className="sm:col-span-2 pt-1 border-t border-white/10">
                    <span className="opacity-60">Note du client :</span> <strong>{detailOrder.note}</strong>
                  </div>
                )}
              </div>

              {(detailOrder.return_reason || detailOrder.dispute_reason || detailOrder.return_proof_url) && (
                <div className="p-3 rounded-xl border border-rose-500/30 bg-rose-500/10 space-y-2">
                  <div className="font-black text-rose-400 flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5" /> Dossier Retour / Litige
                  </div>
                  {(detailOrder.return_reason || detailOrder.dispute_reason) && (
                    <div className="text-xs">{detailOrder.return_reason || detailOrder.dispute_reason}</div>
                  )}
                  {detailOrder.return_proof_url && (
                    <a
                      href={detailOrder.return_proof_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 text-xs font-bold text-orange-400 hover:underline"
                    >
                      <img src={detailOrder.return_proof_url} alt="Preuve" className="w-16 h-16 rounded-lg object-cover border border-white/20" />
                      <span className="inline-flex items-center gap-1">
                        Ouvrir la preuve photo <ExternalLink className="w-3 h-3" />
                      </span>
                    </a>
                  )}
                </div>
              )}

              {/* Actions rapides PDF */}
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => generateOrderPdf(detailOrder, 'shipping_label', shopName, shopMeta)}
                  className="px-2.5 py-1.5 rounded-xl bg-violet-500/15 hover:bg-violet-500/25 border border-violet-500/30 text-violet-400 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <MapPin className="w-3.5 h-3.5" /> Étiquette PDF
                </button>
                <button
                  type="button"
                  onClick={() => generateOrderPdf(detailOrder, 'invoice', shopName, shopMeta)}
                  className="px-2.5 py-1.5 rounded-xl bg-orange-500/15 hover:bg-orange-500/25 border border-orange-500/30 text-orange-400 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" /> Facture PDF
                </button>
                <button
                  type="button"
                  onClick={() => generateOrderPdf(detailOrder, 'purchase_order', shopName, shopMeta)}
                  className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" /> Bon PDF
                </button>
                <button
                  type="button"
                  onClick={() => generateOrderPdf(detailOrder, 'receipt', shopName, shopMeta)}
                  className="px-2.5 py-1.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-400 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> Reçu PDF
                </button>
              </div>

              {/* Chronologie */}
              <div className="space-y-2">
                <div className="font-black text-orange-400 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5" /> Historique des événements
                </div>
                <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                  {(detailOrder.events.length
                    ? detailOrder.events
                    : [{ at: detailOrder.created_at, status: detailOrder.status, label: 'Commande créée sur StudyMarket', note: detailOrder.note }]
                  ).map((ev, idx) => (
                    <div key={idx} className="flex items-start gap-2 pl-2.5 border-l-2 border-orange-500/40">
                      <div>
                        <div className="font-bold">
                          {ev.label}
                          {ev.actor && <span className="ml-1.5 text-[10px] opacity-65 font-normal">• {ev.actor}</span>}
                        </div>
                        {ev.note && <div className="opacity-75 text-[11px]">{ev.note}</div>}
                        <div className="text-[10px] opacity-55 font-mono">{new Date(ev.at).toLocaleString('fr-FR')}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          );
        })()}
      </SellerModal>

      {/* ================================================================== */}
      {/* MODALE 2 : EXPÉDITION LIBRE (LIVREUR + TÉL + SUIVI + FRAIS RÉELS)  */}
      {/* ================================================================== */}
      <SellerModal
        open={Boolean(trackingModal)}
        onClose={() => setTrackingModal(null)}
        title={`Expédier #${trackingModal?.order_ref || ''}`}
        subtitle="Renseignez le livreur ou transporteur — ces infos s'affichent immédiatement chez l'acheteur"
        isDark={isDark}
        maxWidthClass="max-w-md"
      >
        {trackingModal && (
          <form onSubmit={handleConfirmShipping} className="space-y-3">
            <div>
              <label className="block text-xs font-bold mb-1">Livreur ou transporteur *</label>
              <input
                type="text"
                required
                value={carrierInput}
                onChange={(e) => setCarrierInput(e.target.value)}
                placeholder="Ex : Coursier boutique, Yango, M. Koné..."
                className={sellerInputClass(isDark)}
              />
              <div className="flex flex-wrap gap-1.5 mt-1.5">
                {QUICK_CARRIER_SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => {
                      setCarrierInput(s);
                      if (s === 'Retrait en boutique') setShippingFeeInput('0');
                    }}
                    className={`px-2 py-0.5 rounded-lg text-[10.5px] font-bold border cursor-pointer ${
                      carrierInput === s
                        ? 'bg-orange-500 text-white border-orange-500'
                        : isDark
                        ? 'bg-white/5 border-white/10 text-slate-300'
                        : 'bg-slate-100 border-slate-200 text-slate-700'
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-bold mb-1">Téléphone du livreur (optionnel)</label>
                <input
                  type="tel"
                  value={courierPhoneInput}
                  onChange={(e) => setCourierPhoneInput(e.target.value)}
                  placeholder="Ex : +225 07..."
                  className={sellerInputClass(isDark)}
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">Frais de livraison (FCFA)</label>
                <input
                  type="number"
                  min={0}
                  value={shippingFeeInput}
                  onChange={(e) => setShippingFeeInput(e.target.value)}
                  placeholder="0 = gratuite"
                  className={sellerInputClass(isDark)}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-bold mb-1">Numéro de suivi</label>
                <input
                  type="text"
                  value={trackingInput}
                  onChange={(e) => setTrackingInput(e.target.value)}
                  placeholder="Ex : SUIVI-8421"
                  className={sellerInputClass(isDark)}
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">Étape de livraison</label>
                <select
                  value={trackingStatus}
                  onChange={(e) => setTrackingStatus(e.target.value as 'shipped' | 'in_transit')}
                  className={sellerInputClass(isDark)}
                >
                  <option value="shipped">Expédiée (remise au livreur)</option>
                  <option value="in_transit">En transit (en chemin)</option>
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setTrackingModal(null)}
                className="px-3.5 py-2 rounded-xl border border-white/15 text-xs font-bold cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={savingTracking}
                className="px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {savingTracking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Truck className="w-3.5 h-3.5" />}
                <span>Confirmer l’expédition</span>
              </button>
            </div>
          </form>
        )}
      </SellerModal>

      {/* ================================================================== */}
      {/* MODALE 3 : LITIGE, RETOUR OU REMBOURSEMENT + PREUVE PHOTO          */}
      {/* ================================================================== */}
      <SellerModal
        open={Boolean(disputeModal)}
        onClose={() => setDisputeModal(null)}
        title={`Retour / Litige — #${disputeModal?.order_ref || ''}`}
        isDark={isDark}
        maxWidthClass="max-w-md"
      >
        {disputeModal && (
          <form onSubmit={handleConfirmDispute} className="space-y-3">
            <div>
              <label className="block text-xs font-bold mb-1">Type de dossier</label>
              <select
                value={disputeType}
                onChange={(e) => setDisputeType(e.target.value as any)}
                className={sellerInputClass(isDark)}
              >
                <option value="dispute">Litige / Problème livraison</option>
                <option value="returned">Retour produit accepté (stock → Retourné)</option>
                <option value="refunded">Remboursement effectué (stock restitué)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">Motif détaillé *</label>
              <textarea
                rows={3}
                required
                value={disputeReason}
                onChange={(e) => setDisputeReason(e.target.value)}
                placeholder="Ex : Taille inadéquate, colis endommagé, client absent..."
                className={sellerInputClass(isDark)}
              />
            </div>
            <div className="space-y-2">
              <button
                type="button"
                disabled={uploadingProof}
                onClick={() => proofInputRef.current?.click()}
                className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                  isDark ? 'border-white/15 hover:bg-white/5' : 'border-slate-300 hover:bg-slate-100'
                }`}
              >
                {uploadingProof ? <Loader2 className="w-4 h-4 animate-spin text-orange-400" /> : <Camera className="w-4 h-4 text-orange-400" />}
                <span>{returnProofUrl ? 'Remplacer la preuve photo ✓' : 'Joindre une preuve photo (optionnel)'}</span>
              </button>
              <input
                ref={proofInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => handleUploadProof(e.target.files?.[0] || null)}
              />
              {returnProofUrl && (
                <div className="flex items-center gap-2">
                  <img src={returnProofUrl} alt="Preuve" className="w-14 h-14 rounded-lg object-cover border border-white/15" />
                  <button
                    type="button"
                    onClick={() => setReturnProofUrl('')}
                    className="text-[11px] font-bold text-rose-400 hover:underline cursor-pointer"
                  >
                    Retirer la photo
                  </button>
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDisputeModal(null)}
                className="px-3.5 py-2 rounded-xl border border-white/15 text-xs font-bold cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={savingDispute || uploadingProof}
                className="px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {savingDispute ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                <span>Enregistrer le dossier</span>
              </button>
            </div>
          </form>
        )}
      </SellerModal>
    </div>
  );
};
