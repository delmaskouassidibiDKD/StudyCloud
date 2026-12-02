/**
 * Fenêtre rapide de confirmation de commande StudyMarket (Produit unique ou Panier)
 * - Pré-remplit les coordonnées de l'acheteur (Téléphone, Ville, Quartier / Adresse)
 * - Permet de choisir la variante (si disponible), la quantité et le mode de paiement réel
 * - Enregistre la commande en base de données, réserve le stock automatiquement et affiche le n° de suivi
 */
import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  ShoppingBag,
  Phone,
  MapPin,
  CreditCard,
  CheckCircle2,
  Loader2,
  AlertTriangle,
  MessageCircle,
  Truck,
  Store,
  Minus,
  Plus,
  Package,
  TicketPercent,
  Copy,
  Check,
} from 'lucide-react';
import { StudyCloudAPI } from '../services/api';

export interface CheckoutProductVariant {
  id?: string;
  label: string;
  color?: string;
  size?: string;
  capacity?: string;
  price?: number;
  stock?: number;
}

export interface CheckoutProductItem {
  id: string;
  title: string;
  price?: string;
  imageUrl?: string;
  imageUrls?: string[];
  sellerId?: string;
  seller_id?: string;
  sellerName?: string;
  seller_name?: string;
  shop_name?: string;
  stock_qty?: number;
  min_order_qty?: number;
  tiered_pricing?: Array<{ min_qty: number; unit_price: number }>;
  variants?: CheckoutProductVariant[];
}

interface Props {
  open: boolean;
  items: CheckoutProductItem[];
  isCartCheckout?: boolean;
  onClose: () => void;
  onSuccess?: (createdOrders: any[], orderedProductIds: string[]) => void;
  onViewOrders?: () => void;
}

const PAYMENT_OPTIONS = [
  {
    id: 'Paiement à la livraison',
    title: 'Paiement à la livraison',
    desc: 'Vous réglez en espèces ou Mobile Money à la réception du colis',
    Icon: Truck,
  },
  {
    id: 'Mobile Money',
    title: 'Mobile Money',
    desc: 'Wave, Orange Money, MTN ou Moov avec le vendeur',
    Icon: CreditCard,
  },
  {
    id: 'Retrait en boutique',
    title: 'Retrait en boutique',
    desc: 'Vous récupérez l’article directement chez le vendeur (0 FCFA de livraison)',
    Icon: Store,
  },
] as const;

function parsePriceNum(priceStr?: string | number): number {
  if (typeof priceStr === 'number') return Number.isFinite(priceStr) ? Math.max(0, priceStr) : 0;
  if (!priceStr) return 0;
  const cleaned = String(priceStr).replace(/\s+/g, '').replace(/[^\d.,]/g, '').replace(',', '.');
  const num = parseFloat(cleaned);
  return Number.isFinite(num) && num > 0 ? num : 0;
}

function formatFcfa(n: number): string {
  return `${Math.round(Number(n || 0)).toLocaleString('fr-FR')} FCFA`;
}

export const MarketplaceCheckoutModal: React.FC<Props> = ({
  open,
  items,
  isCartCheckout = false,
  onClose,
  onSuccess,
  onViewOrders,
}) => {
  const isSingle = items.length === 1 && !isCartCheckout;
  const singleProduct = isSingle ? items[0] : null;
  const singleVariants = useMemo(
    () => (Array.isArray(singleProduct?.variants) ? singleProduct!.variants.filter((v) => v && v.label) : []),
    [singleProduct]
  );

  const [selectedVariantIdx, setSelectedVariantIdx] = useState<number>(0);
  const [quantity, setQuantity] = useState<number>(1);
  const [buyerPhone, setBuyerPhone] = useState<string>('');
  const [shippingCity, setShippingCity] = useState<string>('Abidjan');
  const [shippingAddress, setShippingAddress] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<string>('Paiement à la livraison');
  const [note, setNote] = useState<string>('');
  const [promoInput, setPromoInput] = useState<string>('');
  const [checkingPromo, setCheckingPromo] = useState(false);
  const [promoError, setPromoError] = useState<string>('');
  const [appliedPromo, setAppliedPromo] = useState<{
    code: string;
    title: string;
    discountType: 'percent' | 'fixed';
    discountValue: number;
    discountAmount: number;
    finalTotal: number;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [createdOrders, setCreatedOrders] = useState<any[] | null>(null);
  const [openingWhatsApp, setOpeningWhatsApp] = useState(false);
  const [shopPaymentAccounts, setShopPaymentAccounts] = useState<
    Array<{ id: string; provider: string; account_label: string; account_number: string; is_default: number; shopName?: string }>
  >([]);
  const [loadingAccounts, setLoadingAccounts] = useState(false);
  const [copiedAccountId, setCopiedAccountId] = useState<string | null>(null);

  const minSingleQty = isSingle ? Math.max(1, Math.round(Number(singleProduct?.min_order_qty || 1))) : 1;

  // Pré-remplir à l'ouverture depuis le compte StudyCloud / dernière commande
  useEffect(() => {
    if (!open) return;
    setErrorMsg('');
    setCreatedOrders(null);
    setQuantity(minSingleQty);
    setSelectedVariantIdx(0);
    setNote('');
    setPromoInput('');
    setPromoError('');
    setAppliedPromo(null);
    setCopiedAccountId(null);
    try {
      const savedPhone =
        localStorage.getItem('sc_checkout_phone') ||
        localStorage.getItem('unifolder_user_phone') ||
        localStorage.getItem('unifolder_shop_phone') ||
        '';
      const savedCity = localStorage.getItem('sc_checkout_city') || 'Abidjan';
      const savedAddress = localStorage.getItem('sc_checkout_address') || '';
      const savedPay = localStorage.getItem('sc_checkout_pay_method') || 'Paiement à la livraison';
      setBuyerPhone(savedPhone);
      setShippingCity(savedCity);
      setShippingAddress(savedAddress);
      setPaymentMethod(savedPay);
    } catch {}
  }, [open, items, minSingleQty]);

  // Charger les comptes de paiement Mobile Money / IBAN de la boutique (si renseignés par le vendeur)
  useEffect(() => {
    if (!open || items.length === 0) {
      setShopPaymentAccounts([]);
      return;
    }
    const sellerEntries = new Map<string, string>();
    for (const it of items) {
      const sid = String(it.sellerId || it.seller_id || '').trim();
      if (sid && !sellerEntries.has(sid)) {
        sellerEntries.set(sid, it.shop_name || it.sellerName || it.seller_name || 'Boutique');
      }
    }
    if (sellerEntries.size === 0) {
      setShopPaymentAccounts([]);
      return;
    }
    let alive = true;
    setLoadingAccounts(true);
    Promise.all(
      Array.from(sellerEntries.entries()).map(async ([sid, sName]) => {
        try {
          const res = await StudyCloudAPI.getShopPaymentAccounts(sid);
          return (res?.accounts || []).map((a) => ({
            ...a,
            shopName: sellerEntries.size > 1 ? sName : undefined,
          }));
        } catch {
          return [];
        }
      })
    )
      .then((groups) => {
        if (!alive) return;
        setShopPaymentAccounts(groups.flat());
      })
      .finally(() => {
        if (alive) setLoadingAccounts(false);
      });
    return () => {
      alive = false;
    };
  }, [open, items]);

  const activeVariant = isSingle && singleVariants.length > 0 ? singleVariants[selectedVariantIdx] || singleVariants[0] : null;

  // Recalculer automatiquement le code promo si la quantité ou la variante change
  useEffect(() => {
    if (!open || !appliedPromo?.code) return;
    let alive = true;
    const payloadItems = isSingle && singleProduct
      ? [
          {
            productId: singleProduct.id,
            quantity,
            variantLabel: activeVariant?.label || '',
            variantId: activeVariant?.id || '',
          },
        ]
      : items.map((p) => ({ productId: p.id, quantity: Math.max(1, Math.round(Number(p.min_order_qty || 1))) }));
    StudyCloudAPI.validateMarketplacePromo({ code: appliedPromo.code, items: payloadItems })
      .then((res) => {
        if (!alive) return;
        if (res?.valid && res.promo && Number(res.discountAmount || 0) > 0) {
          setAppliedPromo({
            code: res.promo.code,
            title: res.promo.title,
            discountType: res.promo.discount_type,
            discountValue: res.promo.discount_value,
            discountAmount: Number(res.discountAmount || 0),
            finalTotal: Number(res.finalTotal || 0),
          });
          setPromoError('');
        } else {
          setAppliedPromo(null);
          setPromoError(res?.error || 'Ce code promo ne s’applique plus à cette sélection.');
        }
      })
      .catch((err: any) => {
        if (!alive) return;
        setAppliedPromo(null);
        setPromoError(err?.message || 'Code promo non applicable.');
      });
    return () => {
      alive = false;
    };
  }, [quantity, selectedVariantIdx]);

  if (!open || items.length === 0) return null;

  const maxSingleStock = isSingle
    ? Math.max(
        minSingleQty,
        Math.min(
          999,
          activeVariant && activeVariant.stock !== undefined
            ? Math.max(0, Number(activeVariant.stock))
            : singleProduct?.stock_qty !== undefined
            ? Math.max(0, Number(singleProduct.stock_qty))
            : 20
        )
      )
    : 1;

  const hasVariantCustomPrice = Boolean(isSingle && activeVariant && Number(activeVariant.price || 0) > 0);
  const baseSingleUnitPrice = isSingle
    ? hasVariantCustomPrice
      ? Number(activeVariant!.price)
      : parsePriceNum(singleProduct?.price)
    : 0;

  const sortedTiers = isSingle && !hasVariantCustomPrice && Array.isArray(singleProduct?.tiered_pricing)
    ? singleProduct!.tiered_pricing
        .map((t) => ({ min_qty: Math.round(Number(t?.min_qty || 0)), unit_price: Math.round(Number(t?.unit_price || 0)) }))
        .filter((t) => t.min_qty >= 2 && t.unit_price > 0 && (baseSingleUnitPrice <= 0 || t.unit_price < baseSingleUnitPrice))
        .sort((a, b) => a.min_qty - b.min_qty)
    : [];

  const activeTier = sortedTiers.reduce<{ min_qty: number; unit_price: number } | null>(
    (best, t) => (quantity >= t.min_qty ? t : best),
    null
  );

  const singleUnitPrice = activeTier ? activeTier.unit_price : baseSingleUnitPrice;

  const resolveCartItemPrice = (p: CheckoutProductItem): { qty: number; unit: number } => {
    const q = Math.max(1, Math.round(Number(p.min_order_qty || 1)));
    let unit = parsePriceNum(p.price);
    if (Array.isArray(p.tiered_pricing)) {
      const eligible = p.tiered_pricing
        .map((t) => ({ min_qty: Math.round(Number(t?.min_qty || 0)), unit_price: Math.round(Number(t?.unit_price || 0)) }))
        .filter((t) => t.min_qty >= 2 && t.unit_price > 0 && q >= t.min_qty)
        .sort((a, b) => b.min_qty - a.min_qty);
      if (eligible.length > 0 && (unit <= 0 || eligible[0].unit_price < unit)) {
        unit = eligible[0].unit_price;
      }
    }
    return { qty: q, unit };
  };

  const totalEstimate = isSingle
    ? singleUnitPrice * quantity
    : items.reduce((sum, p) => {
        const { qty, unit } = resolveCartItemPrice(p);
        return sum + unit * qty;
      }, 0);

  const finalTotalEstimate = appliedPromo
    ? Math.max(0, totalEstimate - appliedPromo.discountAmount)
    : totalEstimate;

  const isPickup = paymentMethod === 'Retrait en boutique';

  const handleCopyAccount = (acc: { id: string; provider: string; account_number: string }) => {
    try {
      navigator.clipboard?.writeText(acc.account_number);
      setCopiedAccountId(acc.id);
      setTimeout(() => setCopiedAccountId((cur) => (cur === acc.id ? null : cur)), 2000);
    } catch {}
  };

  const handleApplyPromo = async () => {
    const clean = promoInput.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    setPromoError('');
    if (!clean) {
      setPromoError('Saisissez un code promo à appliquer.');
      return;
    }
    setCheckingPromo(true);
    try {
      const payloadItems = isSingle && singleProduct
        ? [
            {
              productId: singleProduct.id,
              quantity,
              variantLabel: activeVariant?.label || '',
              variantId: activeVariant?.id || '',
            },
          ]
        : items.map((p) => ({ productId: p.id, quantity: Math.max(1, Math.round(Number(p.min_order_qty || 1))) }));
      const res = await StudyCloudAPI.validateMarketplacePromo({ code: clean, items: payloadItems });
      if (res?.valid && res.promo && Number(res.discountAmount || 0) > 0) {
        setAppliedPromo({
          code: res.promo.code,
          title: res.promo.title,
          discountType: res.promo.discount_type,
          discountValue: res.promo.discount_value,
          discountAmount: Number(res.discountAmount || 0),
          finalTotal: Number(res.finalTotal || 0),
        });
        setPromoInput(res.promo.code);
        setPromoError('');
      } else {
        setAppliedPromo(null);
        setPromoError(res?.error || 'Code promo invalide ou expiré.');
      }
    } catch (err: any) {
      setAppliedPromo(null);
      setPromoError(err?.message || 'Code promo invalide pour cette boutique.');
    } finally {
      setCheckingPromo(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const uId = typeof localStorage !== 'undefined' ? localStorage.getItem('unifolder_user_id') || '' : '';
    if (!uId || uId === 'default-user') {
      setErrorMsg('Veuillez vous connecter à votre compte StudyCloud pour valider la commande.');
      return;
    }

    const cleanPhone = buyerPhone.trim();
    if (cleanPhone.length < 6) {
      setErrorMsg('Veuillez indiquer un numéro de téléphone joignable pour la livraison.');
      return;
    }
    if (!isPickup && !shippingAddress.trim()) {
      setErrorMsg('Veuillez préciser votre quartier ou adresse de livraison (ou choisissez « Retrait en boutique »).');
      return;
    }

    setSubmitting(true);
    try {
      // Mémoriser les coordonnées pour les prochaines commandes rapides
      try {
        localStorage.setItem('sc_checkout_phone', cleanPhone);
        localStorage.setItem('sc_checkout_city', shippingCity.trim() || 'Abidjan');
        localStorage.setItem('sc_checkout_address', shippingAddress.trim());
        localStorage.setItem('sc_checkout_pay_method', paymentMethod);
      } catch {}

      const payloadItems = isSingle
        ? [
            {
              productId: singleProduct!.id,
              quantity,
              variantLabel: activeVariant?.label || '',
              variantId: activeVariant?.id || '',
            },
          ]
        : items.map((p) => ({ productId: p.id, quantity: Math.max(1, Math.round(Number(p.min_order_qty || 1))) }));

      const res = await StudyCloudAPI.createMarketplaceOrders(payloadItems, {
        buyerPhone: cleanPhone,
        shippingCity: shippingCity.trim() || 'Abidjan',
        shippingAddress: isPickup ? 'Retrait en boutique' : shippingAddress.trim(),
        paymentMethod,
        note: note.trim(),
        promoCode: appliedPromo?.code || '',
        clearCart: isCartCheckout,
      });

      if (res && res.success && Array.isArray(res.orders) && res.orders.length > 0) {
        items.forEach((p) => {
          StudyCloudAPI.trackProductInteraction(uId, p.id, 'order').catch(() => {});
        });
        window.dispatchEvent(new Event('studycloud-orders-updated'));
        window.dispatchEvent(new Event('studycloud_products_updated'));
        setCreatedOrders(res.orders);
        onSuccess?.(
          res.orders,
          res.orders.map((o: any) => String(o.product_id))
        );
      } else {
        setErrorMsg('Impossible d’enregistrer la commande. Veuillez réessayer.');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Erreur lors de la validation de la commande.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenWhatsApp = async () => {
    if (!singleProduct) return;
    setOpeningWhatsApp(true);
    try {
      const res = await StudyCloudAPI.orderProductViaWhatsApp(singleProduct.id);
      if (res.success && res.whatsappUrl) {
        window.open(res.whatsappUrl, '_blank');
      }
    } catch {} finally {
      setOpeningWhatsApp(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100020] bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fadeIn"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-[#FFFFFF] dark:bg-[#111725] text-stone-900 dark:text-white border border-stone-200 dark:border-slate-800 shadow-2xl"
      >
        {/* Header */}
        <div className="sticky top-0 z-10 px-4 sm:px-5 py-3.5 border-b border-stone-200 dark:border-slate-800 bg-[#FFFFFF]/95 dark:bg-[#111725]/95 backdrop-blur flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-orange-500/15 text-orange-500 flex items-center justify-center shrink-0">
              <ShoppingBag className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-black truncate">
                {createdOrders ? 'Commande confirmée !' : isSingle ? 'Confirmer ma commande' : `Commander mon panier (${items.length})`}
              </h3>
              <p className="text-[11px] text-stone-500 dark:text-slate-400 truncate">
                {createdOrders
                  ? 'Votre commande a été transmise au vendeur en temps réel'
                  : 'Vérifiez vos coordonnées pour que le vendeur puisse vous livrer'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-xl hover:bg-stone-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer shrink-0"
            aria-label="Fermer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Écran de succès */}
        {createdOrders ? (
          <div className="p-5 space-y-4 text-center">
            <div className="w-14 h-14 rounded-2xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <div className="space-y-1">
              <h4 className="text-base font-black">
                {createdOrders.length > 1
                  ? `${createdOrders.length} commandes enregistrées !`
                  : `Commande #${createdOrders[0]?.order_ref || ''} enregistrée !`}
              </h4>
              <p className="text-xs text-stone-500 dark:text-slate-400 max-w-sm mx-auto">
                Le vendeur a reçu vos coordonnées et votre stock est réservé. Vous pouvez suivre chaque étape en direct dans <strong>Mes Commandes</strong>.
              </p>
            </div>

            <div className="rounded-xl border border-stone-200 dark:border-slate-800 bg-stone-50 dark:bg-slate-900/60 p-3 text-left text-xs space-y-1.5">
              {createdOrders.map((ord) => (
                <div key={ord.id} className="space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold truncate">
                      #{ord.order_ref} — {ord.product_title} ×{ord.quantity}
                    </span>
                    <span className="font-black text-orange-500 shrink-0">{formatFcfa(ord.total_amount)}</span>
                  </div>
                  {ord.promo_code && Number(ord.discount_amount || 0) > 0 && (
                    <div className="text-[10.5px] font-bold text-emerald-500">
                      🎟 Code {ord.promo_code} appliqué (-{formatFcfa(Number(ord.discount_amount || 0))})
                    </div>
                  )}
                </div>
              ))}
              <div className="pt-1.5 border-t border-stone-200 dark:border-slate-800 text-[11px] text-stone-500 dark:text-slate-400 flex flex-wrap gap-x-3 gap-y-0.5">
                <span>📞 {buyerPhone}</span>
                <span>📍 {isPickup ? 'Retrait en boutique' : `${shippingAddress}, ${shippingCity}`}</span>
                <span>💳 {paymentMethod}</span>
              </div>
            </div>

            {paymentMethod === 'Mobile Money' && shopPaymentAccounts.length > 0 && (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-left text-xs space-y-2">
                <div className="font-black text-emerald-600 dark:text-emerald-400">
                  Numéro(s) Mobile Money du vendeur pour le règlement :
                </div>
                <div className="space-y-1.5">
                  {shopPaymentAccounts.map((acc) => (
                    <div
                      key={acc.id}
                      className="flex items-center justify-between gap-2 p-2 rounded-lg bg-white/70 dark:bg-slate-900/60 border border-emerald-500/20"
                    >
                      <div className="min-w-0">
                        <div className="font-extrabold text-[11.5px] truncate">
                          {acc.provider} {acc.account_label ? `— ${acc.account_label}` : ''}
                          {acc.shopName ? ` (${acc.shopName})` : ''}
                        </div>
                        <div className="font-mono font-bold text-stone-700 dark:text-slate-200 text-[11.5px]">
                          {acc.account_number}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopyAccount(acc)}
                        className="px-2.5 py-1 rounded-lg bg-emerald-500 text-white text-[10.5px] font-extrabold flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        {copiedAccountId === acc.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedAccountId === acc.id ? 'Copié' : 'Copier'}</span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onViewOrders?.();
                }}
                className="flex-1 py-2.5 px-4 rounded-xl bg-orange-500 hover:bg-orange-400 text-white text-xs font-black cursor-pointer"
              >
                Suivre dans Mes Commandes
              </button>
              {isSingle && (
                <button
                  type="button"
                  disabled={openingWhatsApp}
                  onClick={handleOpenWhatsApp}
                  className="py-2.5 px-4 rounded-xl border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {openingWhatsApp ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <MessageCircle className="w-3.5 h-3.5" />}
                  <span>Notifier sur WhatsApp</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-4 sm:p-5 space-y-4">
            {/* Aperçu article(s) */}
            {isSingle && singleProduct ? (
              <div className="space-y-2">
                <div className="flex items-center gap-3 p-3 rounded-xl border border-stone-200 dark:border-slate-800 bg-stone-50 dark:bg-slate-900/50">
                  <div className="w-14 h-14 rounded-lg bg-white dark:bg-slate-800 border border-stone-200/70 dark:border-slate-700 p-1 flex items-center justify-center shrink-0 overflow-hidden">
                    {singleProduct.imageUrl || singleProduct.imageUrls?.[0] ? (
                      <img
                        src={singleProduct.imageUrl || singleProduct.imageUrls?.[0]}
                        alt={singleProduct.title}
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <Package className="w-6 h-6 text-stone-400" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-xs sm:text-sm font-black truncate">{singleProduct.title}</div>
                    <div className="text-[11px] text-stone-500 dark:text-slate-400 truncate">
                      {singleProduct.shop_name || singleProduct.sellerName || singleProduct.seller_name || 'Boutique StudyMarket'}
                    </div>
                    <div className="flex items-baseline gap-1.5 flex-wrap mt-0.5">
                      <span className="text-sm font-black text-orange-500">{formatFcfa(singleUnitPrice)}</span>
                      {activeTier && baseSingleUnitPrice > singleUnitPrice && (
                        <span className="text-[11px] line-through text-stone-400">{formatFcfa(baseSingleUnitPrice)}</span>
                      )}
                      {minSingleQty > 1 && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-500 text-[9.5px] font-extrabold">
                          Qté min. : {minSingleQty} u.
                        </span>
                      )}
                    </div>
                  </div>
                  {/* Sélecteur quantité */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={quantity <= minSingleQty}
                      onClick={() => setQuantity((q) => Math.max(minSingleQty, q - 1))}
                      className="w-7 h-7 rounded-lg border border-stone-300 dark:border-slate-700 flex items-center justify-center cursor-pointer hover:bg-stone-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="w-8 text-center text-xs font-black">{quantity}</span>
                    <button
                      type="button"
                      disabled={quantity >= maxSingleStock}
                      onClick={() => setQuantity((q) => Math.min(maxSingleStock, q + 1))}
                      className="w-7 h-7 rounded-lg border border-stone-300 dark:border-slate-700 flex items-center justify-center cursor-pointer hover:bg-stone-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Badge & paliers tarifs dégressifs cliquables */}
                {sortedTiers.length > 0 && (
                  <div className="p-2.5 rounded-xl border border-emerald-500/25 bg-emerald-500/10 space-y-1.5">
                    {activeTier ? (
                      <div className="text-[11px] font-extrabold text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          Tarif dégressif appliqué : {formatFcfa(activeTier.unit_price)}/u. dès {activeTier.min_qty} unités !
                        </span>
                      </div>
                    ) : (
                      <div className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                        Tarifs dégressifs disponibles selon la quantité :
                      </div>
                    )}
                    <div className="flex flex-wrap gap-1.5">
                      {sortedTiers.map((t) => {
                        const isActive = activeTier?.min_qty === t.min_qty;
                        const canSelect = t.min_qty <= maxSingleStock;
                        return (
                          <button
                            key={t.min_qty}
                            type="button"
                            disabled={!canSelect}
                            onClick={() => setQuantity(Math.max(minSingleQty, Math.min(maxSingleStock, t.min_qty)))}
                            className={`px-2 py-1 rounded-lg text-[10.5px] font-bold border transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                              isActive
                                ? 'bg-emerald-500 text-white border-emerald-500'
                                : 'bg-white/70 dark:bg-slate-900/60 border-emerald-500/30 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20'
                            }`}
                          >
                            Dès {t.min_qty} u. → {formatFcfa(t.unit_price)}/u.
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="p-3 rounded-xl border border-stone-200 dark:border-slate-800 bg-stone-50 dark:bg-slate-900/50 space-y-1.5 max-h-36 overflow-y-auto">
                {items.map((p) => {
                  const { qty, unit } = resolveCartItemPrice(p);
                  return (
                    <div key={p.id} className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-bold">
                        {p.title} {qty > 1 ? `×${qty}` : ''}
                      </span>
                      <span className="font-black text-orange-500 shrink-0">{formatFcfa(unit * qty)}</span>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Choix de variante si le produit en a */}
            {isSingle && singleVariants.length > 0 && (
              <div className="space-y-1.5">
                <label className="block text-xs font-extrabold">Choisir la variante *</label>
                <div className="flex flex-wrap gap-1.5">
                  {singleVariants.map((v, idx) => {
                    const out = v.stock !== undefined && Number(v.stock) <= 0;
                    const active = idx === selectedVariantIdx;
                    return (
                      <button
                        key={v.id || idx}
                        type="button"
                        disabled={out}
                        onClick={() => {
                          setSelectedVariantIdx(idx);
                          setQuantity(minSingleQty);
                        }}
                        className={`px-2.5 py-1.5 rounded-xl border text-xs font-bold transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                          active
                            ? 'bg-orange-500 text-white border-orange-500'
                            : 'border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900'
                        }`}
                      >
                        <span>{v.label}</span>
                        {Number(v.price || 0) > 0 && (
                          <span className="ml-1 opacity-80">({formatFcfa(Number(v.price))})</span>
                        )}
                        {out && <span className="ml-1 text-[10px]">(Épuisé)</span>}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Coordonnées de livraison */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="text-xs font-extrabold mb-1 flex items-center gap-1">
                  <Phone className="w-3.5 h-3.5 text-orange-500" /> Téléphone joignable *
                </label>
                <input
                  type="tel"
                  required
                  value={buyerPhone}
                  onChange={(e) => setBuyerPhone(e.target.value)}
                  placeholder="Ex : +225 07 00 00 00 00"
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium outline-none focus:border-orange-500"
                />
              </div>
              <div>
                <label className="text-xs font-extrabold mb-1 flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-orange-500" /> Ville *
                </label>
                <input
                  type="text"
                  required
                  value={shippingCity}
                  onChange={(e) => setShippingCity(e.target.value)}
                  placeholder="Ex : Abidjan, Yamoussoukro..."
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium outline-none focus:border-orange-500"
                />
              </div>
            </div>

            {!isPickup && (
              <div>
                <label className="block text-xs font-extrabold mb-1">Quartier / Adresse précise de livraison *</label>
                <input
                  type="text"
                  required={!isPickup}
                  value={shippingAddress}
                  onChange={(e) => setShippingAddress(e.target.value)}
                  placeholder="Ex : Cocody Angré, près de la pharmacie..."
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium outline-none focus:border-orange-500"
                />
              </div>
            )}

            {/* Mode de paiement */}
            <div className="space-y-1.5">
              <label className="block text-xs font-extrabold">Mode de paiement *</label>
              <div className="grid grid-cols-1 gap-1.5">
                {PAYMENT_OPTIONS.map((opt) => {
                  const Icon = opt.Icon;
                  const active = paymentMethod === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setPaymentMethod(opt.id)}
                      className={`p-2.5 rounded-xl border text-left flex items-center gap-2.5 transition cursor-pointer ${
                        active
                          ? 'border-orange-500 bg-orange-500/10'
                          : 'border-stone-200 dark:border-slate-800 hover:border-stone-400 dark:hover:border-slate-600'
                      }`}
                    >
                      <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${active ? 'bg-orange-500 text-white' : 'bg-stone-100 dark:bg-slate-800 text-stone-500'}`}>
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold">{opt.title}</div>
                        <div className="text-[10.5px] text-stone-500 dark:text-slate-400 leading-snug">{opt.desc}</div>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Comptes Mobile Money du vendeur affichés en direct si l'acheteur choisit Mobile Money */}
              {paymentMethod === 'Mobile Money' && (
                <div className="p-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 space-y-2 text-xs">
                  <div className="font-extrabold text-emerald-600 dark:text-emerald-400 flex items-center justify-between gap-2">
                    <span>Comptes de paiement de la boutique</span>
                    {loadingAccounts && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  </div>
                  {shopPaymentAccounts.length > 0 ? (
                    <>
                      <p className="text-[10.5px] text-stone-600 dark:text-slate-300 leading-snug">
                        Réglez directement sur l’un des comptes officiels du vendeur ci-dessous, puis confirmez votre commande.
                      </p>
                      <div className="space-y-1.5">
                        {shopPaymentAccounts.map((acc) => (
                          <div
                            key={acc.id}
                            className="flex items-center justify-between gap-2 p-2 rounded-lg bg-white/80 dark:bg-slate-900/70 border border-emerald-500/20"
                          >
                            <div className="min-w-0">
                              <div className="font-extrabold text-[11.5px] truncate flex items-center gap-1.5">
                                <span>
                                  {acc.provider} {acc.account_label ? `— ${acc.account_label}` : ''}
                                  {acc.shopName ? ` (${acc.shopName})` : ''}
                                </span>
                                {acc.is_default === 1 && (
                                  <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-500 text-[9px] font-black">
                                    Principal
                                  </span>
                                )}
                              </div>
                              <div className="font-mono font-bold text-stone-700 dark:text-slate-200 text-[11.5px]">
                                {acc.account_number}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleCopyAccount(acc)}
                              className="px-2.5 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-white text-[10.5px] font-extrabold flex items-center gap-1 cursor-pointer shrink-0"
                            >
                              {copiedAccountId === acc.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                              <span>{copiedAccountId === acc.id ? 'Copié' : 'Copier'}</span>
                            </button>
                          </div>
                        ))}
                      </div>
                    </>
                  ) : !loadingAccounts ? (
                    <p className="text-[11px] text-stone-600 dark:text-slate-300 leading-snug">
                      Le vendeur n’a pas encore publié son numéro Mobile Money ici — il vous le communiquera par messagerie ou téléphone dès réception de votre commande.
                    </p>
                  ) : null}
                </div>
              )}
            </div>

            {/* Code promo boutique (optionnel) */}
            <div className="p-3 rounded-xl border border-stone-200 dark:border-slate-800 bg-stone-50/80 dark:bg-slate-900/40 space-y-2">
              <label className="text-xs font-extrabold flex items-center gap-1.5">
                <TicketPercent className="w-3.5 h-3.5 text-orange-500" />
                <span>Code promo boutique (optionnel)</span>
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={promoInput}
                  disabled={Boolean(appliedPromo)}
                  onChange={(e) => {
                    setPromoInput(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''));
                    if (promoError) setPromoError('');
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !appliedPromo) {
                      e.preventDefault();
                      handleApplyPromo();
                    }
                  }}
                  placeholder="Ex : RENTREE10"
                  className="flex-1 px-3 py-2 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono font-bold uppercase outline-none focus:border-orange-500 disabled:opacity-70"
                />
                {appliedPromo ? (
                  <button
                    type="button"
                    onClick={() => {
                      setAppliedPromo(null);
                      setPromoInput('');
                      setPromoError('');
                    }}
                    className="px-3 py-2 rounded-xl border border-rose-500/35 bg-rose-500/10 text-rose-500 text-xs font-extrabold cursor-pointer shrink-0"
                  >
                    Retirer
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={checkingPromo || !promoInput.trim()}
                    onClick={handleApplyPromo}
                    className="px-3.5 py-2 rounded-xl bg-stone-900 dark:bg-orange-500 hover:brightness-110 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-45"
                  >
                    {checkingPromo && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Appliquer</span>
                  </button>
                )}
              </div>
              {appliedPromo && (
                <div className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Code <strong>{appliedPromo.code}</strong> appliqué : -{formatFcfa(appliedPromo.discountAmount)}
                  </span>
                </div>
              )}
              {promoError && (
                <div className="text-[11px] font-bold text-rose-500 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>{promoError}</span>
                </div>
              )}
            </div>

            {/* Note optionnelle */}
            <div>
              <label className="block text-xs font-bold mb-1">Note au vendeur (optionnel)</label>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Ex : Appeler avant d'arriver, livraison après 16h..."
                className="w-full px-3 py-2 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium outline-none focus:border-orange-500"
              />
            </div>

            {errorMsg && (
              <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-500 text-xs font-bold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Total + Bouton valider */}
            <div className="pt-2 border-t border-stone-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div>
                <div className="text-[10.5px] text-stone-500 dark:text-slate-400">
                  {appliedPromo ? 'Total après remise' : 'Total articles'}
                </div>
                {appliedPromo ? (
                  <div className="flex items-baseline gap-2 flex-wrap">
                    <span className="text-base font-black text-orange-500">{formatFcfa(finalTotalEstimate)}</span>
                    <span className="text-[11px] line-through text-stone-400">{formatFcfa(totalEstimate)}</span>
                  </div>
                ) : (
                  <div className="text-base font-black text-orange-500">{formatFcfa(totalEstimate)}</div>
                )}
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-400 text-white text-xs sm:text-sm font-black flex items-center gap-2 shadow-lg shadow-orange-500/25 cursor-pointer disabled:opacity-50"
              >
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                <span>{submitting ? 'Validation...' : 'Confirmer la commande'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
