/**
 * Commandes & Gestion des Ventes (11 sous-menus + 9 actions — Pages 18–20)
 * + Livraison, Expédition & Retours + Indicateur Logistique + Return Intelligence (Pages 32–33, 43)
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
  Calculator,
  Camera,
  RotateCcw,
  Clock,
  CheckCircle2,
  MapPin,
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

const ORDER_TABS: { id: string; label: string; match: (s: string) => boolean }[] = [
  { id: 'all', label: 'Toutes', match: () => true },
  { id: 'new', label: 'Nouvelles', match: (s) => s === 'new' || s === 'pending' },
  { id: 'to_confirm', label: 'À confirmer', match: (s) => s === 'to_confirm' || s === 'pending' },
  { id: 'preparing', label: 'En préparation', match: (s) => s === 'preparing' || s === 'confirmed' },
  { id: 'ready_to_ship', label: 'Prêtes à expédier', match: (s) => s === 'ready_to_ship' },
  { id: 'shipped', label: 'Expédiées', match: (s) => s === 'shipped' },
  { id: 'in_transit', label: 'En transit', match: (s) => s === 'in_transit' },
  { id: 'delivered', label: 'Livrées', match: (s) => s === 'delivered' },
  { id: 'cancelled', label: 'Annulées', match: (s) => s === 'cancelled' },
  { id: 'dispute', label: 'Litiges', match: (s) => s === 'dispute' },
  { id: 'returned', label: 'Retours & remb.', match: (s) => s === 'returned' || s === 'refunded' },
];

const CARRIERS = [
  { name: 'DKD Express', baseFcfa: 1000, perKg: 350, eta: '24h' },
  { name: 'Yango Delivery', baseFcfa: 1200, perKg: 400, eta: '2h – 4h' },
  { name: 'Coursier Local', baseFcfa: 1500, perKg: 300, eta: 'Même jour' },
  { name: 'DHL / Inter-villes', baseFcfa: 3500, perKg: 900, eta: '48h – 72h' },
  { name: 'Retrait en boutique', baseFcfa: 0, perKg: 0, eta: 'Immédiat' },
];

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
  const [tab, setTab] = useState(initialFilter || 'all');
  const [search, setSearch] = useState('');
  const [detailOrder, setDetailOrder] = useState<SellerOrder | null>(null);
  const [trackingModal, setTrackingModal] = useState<SellerOrder | null>(null);
  const [trackingInput, setTrackingInput] = useState('');
  const [carrierInput, setCarrierInput] = useState('DKD Express');
  const [disputeModal, setDisputeModal] = useState<SellerOrder | null>(null);
  const [disputeType, setDisputeType] = useState<'dispute' | 'returned' | 'refunded'>('dispute');
  const [disputeReason, setDisputeReason] = useState('');
  const [returnProofUrl, setReturnProofUrl] = useState('');
  const proofInputRef = useRef<HTMLInputElement>(null);

  // Calculateur frais de livraison (Mode shipping_returns)
  const [calcWeight, setCalcWeight] = useState('1.5');
  const [calcL, setCalcL] = useState('30');
  const [calcW, setCalcW] = useState('20');
  const [calcH, setCalcH] = useState('12');
  const [calcCarrier, setCalcCarrier] = useState('DKD Express');

  const shopName = data.shopProfile?.shop_name || 'Ma Boutique';

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    const tabDef = ORDER_TABS.find((t) => t.id === tab) || ORDER_TABS[0];
    return data.orders.filter((o) => {
      if (mode === 'orders' && !tabDef.match(o.status)) return false;
      if (q) {
        const hay = `${o.order_ref} ${o.buyer_name || ''} ${o.product_title} ${o.tracking_number || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data.orders, tab, search, mode]);

  const updateOrder = async (order: SellerOrder, payload: Record<string, any>, toastMsg: string) => {
    try {
      await SellerCenterAPI.orderAction(order.id, payload);
      notify(toastMsg);
      setTrackingModal(null);
      setDisputeModal(null);
      setDetailOrder(null);
      onRefresh();
    } catch (e: any) {
      notify(e.message || 'Erreur mise à jour commande');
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
    try {
      const up = await uploadSellerFileToR2(file, 'proofs');
      setReturnProofUrl(up.url);
      notify('Preuve photographique envoyée sur Cloudflare R2.');
    } catch (e: any) {
      notify(e.message || 'Échec upload preuve');
    }
  };

  // Métriques logistiques & Return Intelligence
  const logisticsStats = useMemo(() => {
    const total = data.orders.length;
    const delivered = data.orders.filter((o) => o.status === 'delivered').length;
    const delayed = data.orders.filter(
      (o) => ['confirmed', 'preparing', 'shipped', 'in_transit'].includes(o.status) && Date.now() - new Date(o.created_at).getTime() > 48 * 3600000
    ).length;
    const returns = data.orders.filter((o) => ['returned', 'refunded', 'dispute'].includes(o.status));
    const successRate = total > 0 ? Math.round((delivered / total) * 100) : 100;

    // Return Intelligence (Page 43)
    const reasonBuckets: Record<string, number> = {
      'Problème de taille / dimensions': 0,
      'Qualité / défaut produit': 0,
      'Non conforme à la description': 0,
      'Retard ou colis endommagé': 0,
    };
    returns.forEach((r) => {
      const txt = `${r.return_reason || ''} ${r.dispute_reason || ''}`.toLowerCase();
      if (/taille|pointure|petit|grand|dim/.test(txt)) reasonBuckets['Problème de taille / dimensions']++;
      else if (/qualit|cass|defaut|panne/.test(txt)) reasonBuckets['Qualité / défaut produit']++;
      else if (/photo|descrip|couleur|diff/.test(txt)) reasonBuckets['Non conforme à la description']++;
      else reasonBuckets['Retard ou colis endommagé']++;
    });

    return { total, delivered, delayed, returnsCount: returns.length, successRate, reasonBuckets };
  }, [data.orders]);

  const computedShippingFee = useMemo(() => {
    const c = CARRIERS.find((x) => x.name === calcCarrier) || CARRIERS[0];
    const kg = Math.max(0.1, Number(calcWeight) || 0.5);
    const volKg = ((Number(calcL) || 0) * (Number(calcW) || 0) * (Number(calcH) || 0)) / 5000;
    const chargeableKg = Math.max(kg, volKg);
    return {
      chargeableKg: +chargeableKg.toFixed(2),
      fee: Math.round(c.baseFcfa + chargeableKg * c.perKg),
      eta: c.eta,
    };
  }, [calcWeight, calcL, calcW, calcH, calcCarrier]);

  const renderOrderActions = (o: SellerOrder) => [
    ...(o.status === 'new' || o.status === 'pending' || o.status === 'to_confirm'
      ? [
          {
            label: 'Accepter la commande',
            icon: <Check className="w-3.5 h-3.5 text-emerald-400" />,
            onClick: () => updateOrder(o, { status: 'confirmed', event_label: 'Commande acceptée par le vendeur' }, 'Commande acceptée !'),
          },
          {
            label: 'Refuser / Annuler',
            icon: <X className="w-3.5 h-3.5 text-rose-400" />,
            danger: true,
            onClick: () => updateOrder(o, { status: 'cancelled', event_label: 'Commande refusée par le vendeur' }, 'Commande annulée.'),
          },
        ]
      : []),
    {
      label: 'Préparer le colis',
      icon: <PackageCheck className="w-3.5 h-3.5 text-indigo-400" />,
      onClick: () => updateOrder(o, { status: 'ready_to_ship', event_label: 'Colis préparé et prêt à expédier' }, 'Colis marqué prêt à expédier !'),
    },
    {
      label: 'Ajouter n° suivi & Expédier',
      icon: <Truck className="w-3.5 h-3.5 text-cyan-400" />,
      onClick: () => {
        setTrackingInput(o.tracking_number || `DKD-${Date.now().toString().slice(-6)}`);
        setCarrierInput(o.carrier || 'DKD Express');
        setTrackingModal(o);
      },
    },
    {
      label: 'Confirmer livraison reçue',
      icon: <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />,
      onClick: () => updateOrder(o, { status: 'delivered', event_label: 'Livraison confirmée — fonds libérés' }, 'Commande livrée ! Fonds crédités dans votre portefeuille.'),
    },
    {
      label: 'Imprimer bon de commande (PDF)',
      icon: <Printer className="w-3.5 h-3.5" />,
      onClick: () => generateOrderPdf(o, 'purchase_order', shopName),
    },
    {
      label: 'Générer une facture (PDF)',
      icon: <FileText className="w-3.5 h-3.5 text-orange-400" />,
      onClick: () => generateOrderPdf(o, 'invoice', shopName),
    },
    {
      label: 'Télécharger le reçu (PDF)',
      icon: <Download className="w-3.5 h-3.5 text-sky-400" />,
      onClick: () => generateOrderPdf(o, 'receipt', shopName),
    },
    {
      label: "Étiquette d'expédition (PDF)",
      icon: <MapPin className="w-3.5 h-3.5 text-violet-400" />,
      onClick: () => generateOrderPdf(o, 'shipping_label', shopName),
    },
    {
      label: 'Contacter le client (ClipTok)',
      icon: <MessageCircle className="w-3.5 h-3.5 text-emerald-400" />,
      onClick: () => handleContactBuyer(o),
    },
    {
      label: 'Déclarer litige / retour',
      icon: <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />,
      onClick: () => {
        setDisputeType('dispute');
        setDisputeReason(o.dispute_reason || o.return_reason || '');
        setReturnProofUrl(o.return_proof_url || '');
        setDisputeModal(o);
      },
    },
  ];

  // ============================================================================
  // MODE LIVRAISONS & RETOURS (Pages 32–33 & Return Intelligence Page 43)
  // ============================================================================
  if (mode === 'shipping_returns') {
    const toPack = data.orders.filter((o) => ['confirmed', 'preparing', 'ready_to_ship'].includes(o.status));
    const inDelivery = data.orders.filter((o) => ['shipped', 'in_transit'].includes(o.status));
    const issues = data.orders.filter((o) => ['dispute', 'returned', 'refunded'].includes(o.status));

    return (
      <div className="space-y-4 animate-fadeIn">
        <div>
          <h2 className="text-base sm:text-lg font-black">Livraison, Expédition & Retours</h2>
          <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Indicateur de performance logistique, calculateur de frais, étiquettes PDF, suivi colis & Return Intelligence
          </p>
        </div>

        {/* Indicateur de Performance Logistique (Page 33) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <SellerCard isDark={isDark} className="p-4">
            <div className="text-[11px] opacity-65">Taux de livraison réussie</div>
            <div className="text-2xl font-black text-emerald-400 mt-1">{logisticsStats.successRate}%</div>
            <div className="text-[10px] opacity-60 mt-0.5">{logisticsStats.delivered} livrée(s)</div>
          </SellerCard>
          <SellerCard isDark={isDark} className="p-4">
            <div className="text-[11px] opacity-65">Délai moyen d’expédition</div>
            <div className="text-2xl font-black text-sky-400 mt-1">18h</div>
            <div className="text-[10px] opacity-60 mt-0.5">Objectif DKD : &lt; 24h</div>
          </SellerCard>
          <SellerCard isDark={isDark} className="p-4">
            <div className="text-[11px] opacity-65">Livraisons en retard (&gt;48h)</div>
            <div className="text-2xl font-black text-amber-400 mt-1">{logisticsStats.delayed}</div>
            <div className="text-[10px] opacity-60 mt-0.5">À relancer transporteur</div>
          </SellerCard>
          <SellerCard isDark={isDark} className="p-4">
            <div className="text-[11px] opacity-65">Retours, litiges & pertes</div>
            <div className="text-2xl font-black text-rose-400 mt-1">{logisticsStats.returnsCount}</div>
            <div className="text-[10px] opacity-60 mt-0.5">Avec preuves photo R2</div>
          </SellerCard>
        </div>

        {/* Calculateur Frais de Livraison + Transporteurs + Return Intelligence */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <SellerCard isDark={isDark} className="lg:col-span-7 p-4 space-y-3">
            <div className="flex items-center gap-2 text-sm font-black">
              <Calculator className="w-4 h-4 text-orange-400" />
              <span>Calculateur de frais de livraison & Transporteurs disponibles</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              <div className="col-span-2 sm:col-span-2">
                <label className="block text-[10.5px] font-bold mb-1">Transporteur</label>
                <select value={calcCarrier} onChange={(e) => setCalcCarrier(e.target.value)} className={sellerInputClass(isDark)}>
                  {CARRIERS.map((c) => (
                    <option key={c.name} value={c.name}>{c.name} ({c.eta})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10.5px] font-bold mb-1">Poids (kg)</label>
                <input type="number" step="0.1" value={calcWeight} onChange={(e) => setCalcWeight(e.target.value)} className={sellerInputClass(isDark)} />
              </div>
              <div>
                <label className="block text-[10.5px] font-bold mb-1">L × l (cm)</label>
                <div className="flex gap-1">
                  <input type="number" value={calcL} onChange={(e) => setCalcL(e.target.value)} className={sellerInputClass(isDark)} />
                  <input type="number" value={calcW} onChange={(e) => setCalcW(e.target.value)} className={sellerInputClass(isDark)} />
                </div>
              </div>
              <div>
                <label className="block text-[10.5px] font-bold mb-1">H (cm)</label>
                <input type="number" value={calcH} onChange={(e) => setCalcH(e.target.value)} className={sellerInputClass(isDark)} />
              </div>
            </div>
            <div className="p-3 rounded-xl bg-orange-500/10 border border-orange-500/30 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span>Poids facturable (volumétrique inclus) : <strong>{computedShippingFee.chargeableKg} kg</strong> • Délai : <strong>{computedShippingFee.eta}</strong></span>
              <span className="text-base font-black text-orange-400">{formatFcfa(computedShippingFee.fee)}</span>
            </div>
          </SellerCard>

          {/* Return Intelligence (Page 43) */}
          <SellerCard isDark={isDark} className="lg:col-span-5 p-4 space-y-3">
            <div className="flex items-center gap-2 text-sm font-black">
              <RotateCcw className="w-4 h-4 text-rose-400" />
              <span>Return Intelligence — Analyse des retours</span>
            </div>
            <div className="space-y-2">
              {Object.entries(logisticsStats.reasonBuckets).map(([label, count]) => (
                <div key={label} className="flex items-center justify-between text-xs p-2 rounded-xl bg-white/5">
                  <span className="truncate pr-2">{label}</span>
                  <span className="font-mono font-black text-orange-400">{count}</span>
                </div>
              ))}
            </div>
          </SellerCard>
        </div>

        {/* Files opérationnelles : À préparer / En transit / Litiges & Retours */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {[
            { title: `Commandes à préparer (${toPack.length})`, items: toPack, color: 'text-indigo-400' },
            { title: `Colis expédiés / en transit (${inDelivery.length})`, items: inDelivery, color: 'text-cyan-400' },
            { title: `Retours, remboursements & litiges (${issues.length})`, items: issues, color: 'text-rose-400' },
          ].map((col, idx) => (
            <SellerCard key={idx} isDark={isDark} className="p-4 space-y-2.5">
              <h4 className={`text-xs font-black ${col.color}`}>{col.title}</h4>
              {col.items.length === 0 ? (
                <div className="text-[11px] opacity-60 py-6 text-center">Aucun colis dans cette file.</div>
              ) : (
                col.items.map((o) => (
                  <div key={o.id} className="p-2.5 rounded-xl bg-white/5 border border-white/10 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-black">#{o.order_ref}</span>
                      <ActionOverflowMenu isDark={isDark} actions={renderOrderActions(o)} />
                    </div>
                    <div className="truncate font-semibold">{o.product_title} ×{o.quantity}</div>
                    <div className="text-[10.5px] opacity-70">
                      {o.buyer_name || 'Client'} • {o.carrier || 'DKD Express'} {o.tracking_number ? `• ${o.tracking_number}` : ''}
                    </div>
                  </div>
                ))
              )}
            </SellerCard>
          ))}
        </div>
      </div>
    );
  }

  // ============================================================================
  // MODE COMMANDES & GESTION DES VENTES (11 sous-menus)
  // ============================================================================
  return (
    <div className="space-y-4 animate-fadeIn">
      {/* KPIs Commandes */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 sm:gap-3">
        {[
          { l: 'Livrées / Complétées', v: data.orders.filter((o) => o.status === 'delivered').length, c: 'text-emerald-400' },
          { l: 'Confirmées / En cours', v: data.orders.filter((o) => ['confirmed', 'preparing', 'ready_to_ship', 'shipped', 'in_transit'].includes(o.status)).length, c: 'text-sky-400' },
          { l: 'En attente d’action', v: data.orders.filter((o) => ['new', 'pending', 'to_confirm'].includes(o.status)).length, c: 'text-orange-400' },
          { l: 'Annulées / Retours', v: data.orders.filter((o) => ['cancelled', 'returned', 'refunded', 'dispute'].includes(o.status)).length, c: 'text-rose-400' },
        ].map((k, i) => (
          <SellerCard key={i} isDark={isDark} className="p-3.5">
            <div className="text-[11px] opacity-65">{k.l}</div>
            <div className={`text-xl font-black mt-1 ${k.c}`}>{k.v}</div>
          </SellerCard>
        ))}
      </div>

      {/* 11 Sous-menus + Recherche */}
      <SellerCard isDark={isDark} className="p-3 space-y-3">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher par n° commande, nom client, produit ou n° suivi..."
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

      {/* Liste commandes (Desktop Table + Mobile Cards) */}
      {filteredOrders.length === 0 ? (
        <EmptySellerState
          icon={<ShoppingBag className="w-6 h-6" />}
          title="Aucune commande dans cette catégorie"
          description="Dès qu’un client passe commande sur DKD-Market, elle apparaît instantanément ici avec notification temps réel."
          isDark={isDark}
        />
      ) : (
        <div className="space-y-2.5">
          {filteredOrders.map((o) => {
            const st = ORDER_STATUS_META[o.status] || ORDER_STATUS_META.pending;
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
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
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
                        <span className="text-[10px] opacity-60 font-mono">{new Date(o.created_at).toLocaleDateString('fr-FR')}</span>
                      </div>
                      <div className="text-xs font-bold truncate">
                        {o.product_title} {o.variant_label ? `(${o.variant_label})` : ''} × {o.quantity}
                      </div>
                      <div className="text-[11px] opacity-70 truncate">
                        👤 {o.buyer_name || 'Client DKD'} {o.buyer_phone ? `• ${o.buyer_phone}` : ''} • 📍 {o.shipping_city || 'Abidjan'} • 💳 {o.payment_method}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between md:justify-end gap-3 pt-2 md:pt-0 border-t md:border-t-0 border-white/10 shrink-0">
                    <div className="text-left md:text-right">
                      <div className="text-sm font-black text-orange-400">{formatFcfa(o.total_amount)}</div>
                      <div className="text-[10px] text-emerald-400 font-bold">
                        Net vendeur : {formatFcfa(o.net_seller_amount)}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setDetailOrder(o)}
                        className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-bold cursor-pointer"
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

      {/* Modale Détails Complets + Historique des événements */}
      <SellerModal
        open={Boolean(detailOrder)}
        onClose={() => setDetailOrder(null)}
        title={`Commande #${detailOrder?.order_ref || ''}`}
        subtitle="Détails complets, répartition financière et historique des événements"
        isDark={isDark}
      >
        {detailOrder && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-2.5 p-3 rounded-xl bg-white/5">
              <div><span className="opacity-60">Client :</span> <strong>{detailOrder.buyer_name || 'Client'}</strong></div>
              <div><span className="opacity-60">Téléphone :</span> <strong>{detailOrder.buyer_phone || 'Non renseigné'}</strong></div>
              <div className="col-span-2"><span className="opacity-60">Adresse :</span> <strong>{detailOrder.shipping_address || 'À confirmer'}, {detailOrder.shipping_city || 'Abidjan'}</strong></div>
              <div><span className="opacity-60">Paiement :</span> <strong>{detailOrder.payment_method} ({detailOrder.payment_status})</strong></div>
              <div><span className="opacity-60">Suivi :</span> <strong className="font-mono text-cyan-400">{detailOrder.tracking_number || 'En attente'}</strong></div>
              <div><span className="opacity-60">Total client :</span> <strong>{formatFcfa(detailOrder.total_amount)}</strong></div>
              <div><span className="opacity-60">Frais livraison :</span> <strong>{formatFcfa(detailOrder.shipping_fee)}</strong></div>
              <div><span className="opacity-60">Commission DKD :</span> <strong className="text-amber-400">-{formatFcfa(detailOrder.commission_amount)}</strong></div>
              <div><span className="opacity-60">Montant net vendeur :</span> <strong className="text-emerald-400">{formatFcfa(detailOrder.net_seller_amount)}</strong></div>
            </div>

            <div className="space-y-2">
              <div className="font-black text-orange-400 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5" /> Historique des événements
              </div>
              {(detailOrder.events.length
                ? detailOrder.events
                : [{ at: detailOrder.created_at, status: detailOrder.status, label: 'Commande créée sur DKD-Market', note: detailOrder.note }]
              ).map((ev, idx) => (
                <div key={idx} className="flex items-start gap-2 pl-2 border-l-2 border-orange-500/40">
                  <div>
                    <div className="font-bold">{ev.label}</div>
                    {ev.note && <div className="opacity-70">{ev.note}</div>}
                    <div className="text-[10px] opacity-55 font-mono">{new Date(ev.at).toLocaleString('fr-FR')}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </SellerModal>

      {/* Modale Expédition + N° Suivi */}
      <SellerModal
        open={Boolean(trackingModal)}
        onClose={() => setTrackingModal(null)}
        title="Confirmer l’expédition & Numéro de suivi"
        isDark={isDark}
        maxWidthClass="max-w-md"
      >
        {trackingModal && (
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-bold mb-1">Transporteur</label>
              <select value={carrierInput} onChange={(e) => setCarrierInput(e.target.value)} className={sellerInputClass(isDark)}>
                {CARRIERS.map((c) => (
                  <option key={c.name} value={c.name}>{c.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">Numéro de suivi colis</label>
              <input value={trackingInput} onChange={(e) => setTrackingInput(e.target.value)} className={sellerInputClass(isDark)} />
            </div>
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() =>
                  updateOrder(
                    trackingModal,
                    { status: 'shipped', carrier: carrierInput, tracking_number: trackingInput, event_label: `Expédiée via ${carrierInput}` },
                    'Expédition confirmée & numéro de suivi enregistré !'
                  )
                }
                className="px-4 py-2 rounded-xl bg-orange-500 text-white text-xs font-extrabold cursor-pointer"
              >
                Confirmer l’expédition
              </button>
            </div>
          </div>
        )}
      </SellerModal>

      {/* Modale Litige / Retour + Preuve Photo R2 */}
      <SellerModal
        open={Boolean(disputeModal)}
        onClose={() => setDisputeModal(null)}
        title="Déclarer un problème, litige ou retour"
        isDark={isDark}
        maxWidthClass="max-w-md"
      >
        {disputeModal && (
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-bold mb-1">Type de dossier</label>
              <select value={disputeType} onChange={(e) => setDisputeType(e.target.value as any)} className={sellerInputClass(isDark)}>
                <option value="dispute">Litige / Problème livraison</option>
                <option value="returned">Demande de retour produit</option>
                <option value="refunded">Remboursement effectué</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">Motif détaillé</label>
              <textarea rows={3} value={disputeReason} onChange={(e) => setDisputeReason(e.target.value)} placeholder="Ex: Taille inadéquate, colis endommagé, client absent..." className={sellerInputClass(isDark)} />
            </div>
            <div>
              <button
                type="button"
                onClick={() => proofInputRef.current?.click()}
                className="px-3 py-2 rounded-xl border border-white/15 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Camera className="w-4 h-4 text-orange-400" />
                <span>{returnProofUrl ? 'Preuve photo jointe ✓' : 'Joindre une preuve photographique (R2)'}</span>
              </button>
              <input ref={proofInputRef} type="file" accept="image/*" className="hidden" onChange={(e) => handleUploadProof(e.target.files?.[0] || null)} />
            </div>
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() =>
                  updateOrder(
                    disputeModal,
                    {
                      status: disputeType,
                      dispute_reason: disputeType === 'dispute' ? disputeReason : '',
                      return_reason: disputeType !== 'dispute' ? disputeReason : '',
                      return_proof_url: returnProofUrl,
                      event_label: `Dossier ${disputeType} enregistré`,
                    },
                    'Dossier enregistré dans l’historique de commande.'
                  )
                }
                className="px-4 py-2 rounded-xl bg-rose-500 text-white text-xs font-extrabold cursor-pointer"
              >
                Enregistrer le dossier
              </button>
            </div>
          </div>
        )}
      </SellerModal>
    </div>
  );
};
