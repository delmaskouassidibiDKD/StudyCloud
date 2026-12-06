/**
 * Fenêtre de commande StudyMarket — enrichie avec le tunnel de commande DKD-MARKET (BuyForMeSheet)
 * - Sélecteur Mode d'achat (À l'unité / En gros) + Unité de vente (Pièce, Carton, Sac...)
 * - Tableau "Prix dégressif par quantité" interactif (paliers chaînés en direct)
 * - Sélecteur quantité global avec saisie directe & alerte commande minimum
 * - Accordéon Couleur & Taille avec répartition multi-variantes & récapitulatif visuel (exact DKD-MARKET)
 * - Coordonnées livraison, comptes Mobile Money réels du vendeur, codes promo boutique, et création commande D1.
 */
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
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
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  Layers,
  ShoppingCart,
  Maximize2,
  Eye,
  ArrowRight,
} from 'lucide-react';
import { StudyCloudAPI } from '../services/api';
import {
  getAvailableOrderModes,
  resolveModePricing,
  getCurrencySymbol,
  findUnitByName,
  type SaleMode,
  type DkdUnitPricingParam,
  type DkdWholesaleParam,
} from './seller-center/dkdMarketCatalog';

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
  currency?: string;
  imageUrl?: string;
  imageUrls?: string[];
  sellerId?: string;
  seller_id?: string;
  sellerName?: string;
  seller_name?: string;
  shop_name?: string;
  stock_qty?: number;
  min_order_qty?: number;
  wholesale_price?: number;
  tiered_pricing?: Array<{ min_qty: number; unit_price: number }>;
  variants?: CheckoutProductVariant[];
  sale_mode?: SaleMode | string;
  unit?: string;
  units?: string[];
  unit_pricing?: DkdUnitPricingParam[];
  wholesale_params?: DkdWholesaleParam[];
  product_label?: string;
  // Pré-sélection optionnelle transmise depuis ProductDetailView
  initialOrderMode?: 'retail' | 'wholesale';
  initialUnitIndex?: number;
  initialQuantity?: number;
  initialColor?: string;
  initialSize?: string;
}

interface Props {
  open: boolean;
  items: CheckoutProductItem[];
  isCartCheckout?: boolean;
  onClose: () => void;
  onSuccess?: (createdOrders: any[], orderedProductIds: string[]) => void;
  onViewOrders?: () => void;
  onViewProductDetails?: (product: CheckoutProductItem) => void;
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
    desc: 'Wave, Orange Money, MTN ou Moov directement au vendeur',
    Icon: CreditCard,
  },
  {
    id: 'Retrait en boutique',
    title: 'Retrait en boutique',
    desc: "Vous récupérez l'article directement chez le vendeur (0 FCFA de livraison)",
    Icon: Store,
  },
] as const;

function formatMoney(n: number, currency?: string): string {
  const sym = getCurrencySymbol(currency || 'FCFA');
  return `${Math.round(Number(n || 0)).toLocaleString('fr-FR')} ${sym}`;
}

export const MarketplaceCheckoutModal: React.FC<Props> = ({
  open,
  items,
  isCartCheckout = false,
  onClose,
  onSuccess,
  onViewOrders,
  onViewProductDetails,
}) => {
  const isSingle = items.length === 1 && !isCartCheckout;
  const singleProduct = isSingle ? items[0] : null;
  const currency = singleProduct?.currency || 'FCFA';

  // Galerie photos produit en direct depuis D1 (défilement + agrandissement plein écran)
  const [liveGalleryUrls, setLiveGalleryUrls] = useState<string[]>([]);
  const [activePhotoIdx, setActivePhotoIdx] = useState<number>(0);
  const [isPhotoZoomOpen, setIsPhotoZoomOpen] = useState<boolean>(false);
  const photoSwipeStartXRef = useRef<number | null>(null);

  const galleryImages = useMemo(() => {
    const initial: string[] = [];
    if (Array.isArray(singleProduct?.imageUrls)) {
      for (const u of singleProduct!.imageUrls) {
        if (u && typeof u === 'string' && u.trim()) initial.push(u.trim());
      }
    }
    if (singleProduct?.imageUrl && singleProduct.imageUrl.trim()) {
      if (!initial.includes(singleProduct.imageUrl.trim())) {
        initial.unshift(singleProduct.imageUrl.trim());
      }
    }
    const merged = liveGalleryUrls.length > 0 ? liveGalleryUrls : initial;
    return Array.from(new Set(merged.filter(Boolean)));
  }, [singleProduct, liveGalleryUrls]);

  useEffect(() => {
    if (!open || !isSingle || !singleProduct?.id) {
      setLiveGalleryUrls([]);
      setActivePhotoIdx(0);
      setIsPhotoZoomOpen(false);
      return;
    }
    let alive = true;
    setActivePhotoIdx(0);
    setIsPhotoZoomOpen(false);
    setLiveGalleryUrls([]);
    StudyCloudAPI.getProductById(singleProduct.id)
      .then((res) => {
        if (!alive || !res?.success || !res.data) return;
        let imgs: string[] = [];
        if (Array.isArray(res.data.images)) {
          imgs = res.data.images.filter(Boolean);
        } else if (typeof res.data.image_urls_json === 'string') {
          try {
            const parsed = JSON.parse(res.data.image_urls_json);
            if (Array.isArray(parsed)) imgs = parsed.filter(Boolean);
          } catch {}
        }
        if (imgs.length > 0) setLiveGalleryUrls(Array.from(new Set(imgs)));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [open, isSingle, singleProduct?.id]);

  const availableModes = useMemo(
    () => (singleProduct ? getAvailableOrderModes(singleProduct) : (['retail'] as Array<'retail' | 'wholesale'>)),
    [singleProduct]
  );

  // Mode d'achat (détail / gros) + index d'unité + quantité
  const [orderMode, setOrderMode] = useState<'retail' | 'wholesale'>('retail');
  const [unitIndex, setUnitIndex] = useState<number>(0);
  const [quantity, setQuantity] = useState<number>(1);
  const [qtyText, setQtyText] = useState<string>('1');

  // Accordéon DKD-MARKET Couleur & Taille (allocation[colorName][sizeName] = qty)
  const [allocations, setAllocations] = useState<Record<string, Record<string, number>>>({});
  const [expandedColor, setExpandedColor] = useState<string | null>(null);

  // Fallback legacy variants (anciens produits StudyCloud sans unit_pricing/wholesale_params)
  const singleLegacyVariants = useMemo(
    () => (Array.isArray(singleProduct?.variants) ? singleProduct!.variants.filter((v) => v && v.label) : []),
    [singleProduct]
  );
  const [selectedLegacyVariantIdx, setSelectedLegacyVariantIdx] = useState<number>(0);

  // Coordonnées livraison & paiement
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
  const [topToast, setTopToast] = useState<{ text: string; kind: 'error' | 'success' } | null>(null);
  const topToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [createdOrders, setCreatedOrders] = useState<any[] | null>(null);

  const showTopToast = (text: string, kind: 'error' | 'success' = 'error') => {
    setTopToast({ text, kind });
    if (topToastTimerRef.current) clearTimeout(topToastTimerRef.current);
    topToastTimerRef.current = setTimeout(() => {
      setTopToast((cur) => (cur?.text === text ? null : cur));
    }, 4500);
  };

  useEffect(() => {
    return () => {
      if (topToastTimerRef.current) clearTimeout(topToastTimerRef.current);
    };
  }, []);
  const [openingWhatsApp, setOpeningWhatsApp] = useState(false);
  const [shopPaymentAccounts, setShopPaymentAccounts] = useState<
    Array<{ id: string; provider: string; account_label: string; account_number: string; is_default: number; shopName?: string }>
  >([]);
  const [loadingAccounts, setLoadingAccounts] = useState(false);
  const [copiedAccountId, setCopiedAccountId] = useState<string | null>(null);

  // Unités disponibles pour le mode actif
  const modeUnits = useMemo(() => {
    if (!singleProduct) return [];
    if (orderMode === 'wholesale' && Array.isArray(singleProduct.wholesale_params) && singleProduct.wholesale_params.length > 0) {
      return singleProduct.wholesale_params.map((wp, idx) => {
        const uInfo = findUnitByName(wp.unit);
        const variantHint = [wp.color, wp.size].filter(Boolean).join(' · ');
        return {
          idx,
          name: wp.unit,
          abbr: wp.unit_abbr || uInfo.abbr,
          sub: variantHint || `Min. ${wp.min_order || wp.tiers?.[0]?.from || 1} ${wp.unit_abbr || uInfo.abbr}`,
        };
      });
    }
    if (orderMode === 'retail' && Array.isArray(singleProduct.unit_pricing) && singleProduct.unit_pricing.length > 0) {
      return singleProduct.unit_pricing.map((up, idx) => {
        const uInfo = findUnitByName(up.unit);
        return {
          idx,
          name: up.unit,
          abbr: up.unit_abbr || uInfo.abbr,
          sub: up.tiers?.[0]?.price ? formatMoney(up.tiers[0].price, currency) : '',
        };
      });
    }
    return [];
  }, [singleProduct, orderMode, currency]);

  const primaryAllocatedHint = useMemo(() => {
    for (const [cName, szMap] of Object.entries(allocations)) {
      const firstSz = Object.entries(szMap).find(([, q]) => q > 0)?.[0];
      if (firstSz) {
        return {
          color: cName !== 'Standard' ? cName : undefined,
          size: firstSz !== 'Unique' ? firstSz : undefined,
        };
      }
    }
    return expandedColor && expandedColor !== 'Standard' ? { color: expandedColor } : undefined;
  }, [allocations, expandedColor]);

  const resolvedPricing = useMemo(() => {
    if (!singleProduct) return null;
    return resolveModePricing(singleProduct, orderMode, unitIndex, quantity, primaryAllocatedHint);
  }, [singleProduct, orderMode, unitIndex, quantity, primaryAllocatedHint]);

  const hasDkdMatrix = Boolean(
    isSingle && resolvedPricing && (resolvedPricing.colors.length > 0 || resolvedPricing.sizes.length > 0)
  );
  const useLegacyVariants = Boolean(
    isSingle && !hasDkdMatrix && singleLegacyVariants.length > 0
  );

  // Initialisation à l'ouverture
  useEffect(() => {
    if (!open) return;
    setErrorMsg('');
    setCreatedOrders(null);
    setNote('');
    setPromoInput('');
    setPromoError('');
    setAppliedPromo(null);
    setCopiedAccountId(null);
    setSelectedLegacyVariantIdx(0);

    if (singleProduct) {
      const initMode: 'retail' | 'wholesale' =
        singleProduct.initialOrderMode && availableModes.includes(singleProduct.initialOrderMode)
          ? singleProduct.initialOrderMode
          : availableModes[0] || 'retail';
      const initUIdx = Math.max(0, Number(singleProduct.initialUnitIndex || 0));
      const rp = resolveModePricing(singleProduct, initMode, initUIdx, singleProduct.initialQuantity || 1);
      const initQty = Math.max(rp.minOrder, Math.round(Number(singleProduct.initialQuantity || rp.minOrder)));

      setOrderMode(initMode);
      setUnitIndex(initUIdx);
      setQuantity(initQty);
      setQtyText(String(initQty));

      // Pré-répartir si une couleur/taille a été choisie depuis la fiche produit
      if (rp.colors.length > 0 || rp.sizes.length > 0) {
        const firstColor =
          (singleProduct.initialColor && rp.colors.find((c) => c.name === singleProduct.initialColor)?.name) ||
          rp.colors[0]?.name ||
          'Standard';
        const colorObj = rp.colors.find((c) => c.name === firstColor);
        const sizesForColor =
          colorObj && colorObj.linkedSizes.length > 0
            ? colorObj.linkedSizes
            : rp.sizes.length > 0
            ? rp.sizes
            : ['Unique'];
        const firstSize =
          (singleProduct.initialSize && sizesForColor.includes(singleProduct.initialSize)
            ? singleProduct.initialSize
            : sizesForColor[0]) || 'Unique';

        setExpandedColor(firstColor);
        // Si quantité = 1 ou pré-sélection explicite depuis la fiche, pré-allouer pour une fluidité immédiate
        if (initQty === 1 || singleProduct.initialColor || singleProduct.initialSize) {
          setAllocations({ [firstColor]: { [firstSize]: initQty } });
        } else {
          setAllocations({});
        }
      } else {
        setAllocations({});
        setExpandedColor(null);
      }
    }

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
  }, [open, items]);

  // Charger les comptes Mobile Money réels du vendeur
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

  // Changement de mode ou d'unité
  const handleSwitchMode = (nextMode: 'retail' | 'wholesale') => {
    if (!singleProduct || nextMode === orderMode) return;
    setOrderMode(nextMode);
    setUnitIndex(0);
    const rp = resolveModePricing(singleProduct, nextMode, 0, 1);
    setQuantity(rp.minOrder);
    setQtyText(String(rp.minOrder));
    setAllocations({});
    setExpandedColor(rp.colors[0]?.name || (rp.sizes.length > 0 ? 'Standard' : null));
  };

  const handleSwitchUnit = (nextIdx: number) => {
    if (!singleProduct || nextIdx === unitIndex) return;
    setUnitIndex(nextIdx);
    const rp = resolveModePricing(singleProduct, orderMode, nextIdx, 1);
    setQuantity(rp.minOrder);
    setQtyText(String(rp.minOrder));
    setAllocations({});
    setExpandedColor(rp.colors[0]?.name || (rp.sizes.length > 0 ? 'Standard' : null));
  };

  // Quantité répartie dans l'accordéon Couleur & Taille
  const allocatedTotal = useMemo(
    () =>
      Object.values(allocations)
        .flatMap((m) => Object.values(m))
        .reduce((a, b) => a + b, 0),
    [allocations]
  );

  const minRequired = isSingle && resolvedPricing ? resolvedPricing.minOrder : 1;
  const activeLegacyVariant =
    useLegacyVariants && singleLegacyVariants.length > 0
      ? singleLegacyVariants[selectedLegacyVariantIdx] || singleLegacyVariants[0]
      : null;

  const maxSingleStock = isSingle
    ? Math.max(
        minRequired,
        Math.min(
          9999,
          activeLegacyVariant && activeLegacyVariant.stock !== undefined
            ? Math.max(0, Number(activeLegacyVariant.stock))
            : singleProduct?.stock_qty !== undefined
            ? Math.max(0, Number(singleProduct.stock_qty))
            : 999
        )
      )
    : 1;

  // Trim allocations if targetQty is reduced below allocatedTotal (exact DKD-MARKET BuyForMeSheet logic!)
  const trimAllocationsTo = (newTarget: number) => {
    setAllocations((prev) => {
      const currentSum = Object.values(prev)
        .flatMap((m) => Object.values(m))
        .reduce((a, b) => a + b, 0);
      if (currentSum <= newTarget) return prev;
      const copy: Record<string, Record<string, number>> = JSON.parse(JSON.stringify(prev));
      let excess = currentSum - newTarget;
      for (const cKey of Object.keys(copy).reverse()) {
        if (excess <= 0) break;
        for (const sKey of Object.keys(copy[cKey]).reverse()) {
          if (excess <= 0) break;
          const rem = Math.min(copy[cKey][sKey], excess);
          copy[cKey][sKey] -= rem;
          excess -= rem;
          if (copy[cKey][sKey] <= 0) delete copy[cKey][sKey];
        }
        if (Object.keys(copy[cKey]).length === 0) delete copy[cKey];
      }
      return copy;
    });
  };

  const applyQuantity = (nextQty: number) => {
    const safe = Math.max(1, Math.min(maxSingleStock, nextQty));
    setQuantity(safe);
    setQtyText(String(safe));
    trimAllocationsTo(safe);
  };

  const setVariantAllocation = (colorName: string, sizeName: string, nextVal: number) => {
    setAllocations((prev) => {
      const curVal = prev[colorName]?.[sizeName] || 0;
      const sumOthers =
        Object.values(prev)
          .flatMap((m) => Object.values(m))
          .reduce((a, b) => a + b, 0) - curVal;
      const clamped = Math.max(0, Math.min(nextVal, Math.max(0, quantity - sumOthers)));
      const next = { ...prev, [colorName]: { ...(prev[colorName] || {}), [sizeName]: clamped } };
      if (clamped <= 0) delete next[colorName][sizeName];
      if (Object.keys(next[colorName]).length === 0) delete next[colorName];
      return next;
    });
  };

  const fillRemainingOn = (colorName: string, sizeName: string) => {
    const curVal = allocations[colorName]?.[sizeName] || 0;
    const rem = Math.max(0, quantity - allocatedTotal);
    if (rem > 0) setVariantAllocation(colorName, sizeName, curVal + rem);
  };

  // Résumé textuel des variantes pour sauvegarde D1 (variant_label)
  const computedVariantSummary = useMemo(() => {
    if (!isSingle || !resolvedPricing) return '';
    const modePrefix =
      orderMode === 'wholesale'
        ? `Gros (${resolvedPricing.unitName})`
        : modeUnits.length > 1 || resolvedPricing.unitName !== 'Pièce'
        ? `Unité (${resolvedPricing.unitName})`
        : '';

    if (hasDkdMatrix) {
      const parts: string[] = [];
      for (const [cName, szMap] of Object.entries(allocations)) {
        const entries = Object.entries(szMap).filter(([, q]) => q > 0);
        if (entries.length === 0) continue;
        if (cName === 'Standard') {
          parts.push(entries.map(([sz, q]) => `${sz}×${q}`).join(', '));
        } else if (entries.length === 1 && entries[0][0] === 'Unique') {
          parts.push(`${cName}×${entries[0][1]}`);
        } else {
          parts.push(`${cName}: ${entries.map(([sz, q]) => `${sz}×${q}`).join(', ')}`);
        }
      }
      return [modePrefix, parts.join(' / ')].filter(Boolean).join(' • ');
    }

    if (activeLegacyVariant?.label) {
      return [modePrefix, activeLegacyVariant.label].filter(Boolean).join(' • ');
    }
    return modePrefix;
  }, [isSingle, resolvedPricing, orderMode, modeUnits.length, hasDkdMatrix, allocations, activeLegacyVariant]);

  const singleUnitPrice = useMemo(() => {
    if (!isSingle || !singleProduct) return 0;
    if (useLegacyVariants && activeLegacyVariant && Number(activeLegacyVariant.price || 0) > 0) {
      return Math.round(Number(activeLegacyVariant.price));
    }
    return resolvedPricing?.unitPrice || 0;
  }, [isSingle, singleProduct, useLegacyVariants, activeLegacyVariant, resolvedPricing]);

  const resolveCartItemPrice = (p: CheckoutProductItem): { qty: number; unit: number; mode: 'retail' | 'wholesale'; unitName: string } => {
    const modes = getAvailableOrderModes(p);
    const m = modes[0] || 'retail';
    const rp = resolveModePricing(p, m, 0, p.min_order_qty || 1);
    return { qty: Math.max(1, rp.minOrder), unit: rp.unitPrice, mode: m, unitName: rp.unitName };
  };

  const totalEstimate = isSingle
    ? singleUnitPrice * quantity
    : items.reduce((sum, p) => {
        const { qty, unit } = resolveCartItemPrice(p);
        return sum + unit * qty;
      }, 0);

  const finalTotalEstimate = appliedPromo ? Math.max(0, totalEstimate - appliedPromo.discountAmount) : totalEstimate;

  const belowMin = isSingle && (qtyText === '' || Number(qtyText) < minRequired || quantity < minRequired);
  const remainingToAllocate = hasDkdMatrix ? Math.max(0, quantity - allocatedTotal) : 0;
  const matrixReady = !hasDkdMatrix || allocatedTotal === quantity;
  const canConfirmOrder = !submitting && !belowMin && matrixReady && quantity > 0;

  // Recalculer automatiquement le code promo si mode/unité/quantité change
  useEffect(() => {
    if (!open || !appliedPromo?.code) return;
    let alive = true;
    const payloadItems =
      isSingle && singleProduct
        ? [
            {
              productId: singleProduct.id,
              quantity,
              variantLabel: computedVariantSummary,
              variantId: activeLegacyVariant?.id || '',
              orderMode,
              selectedUnit: resolvedPricing?.unitName || '',
              unitIndex,
            },
          ]
        : items.map((p) => {
            const c = resolveCartItemPrice(p);
            return { productId: p.id, quantity: c.qty, orderMode: c.mode, selectedUnit: c.unitName, unitIndex: 0 };
          });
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
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [quantity, orderMode, unitIndex, selectedLegacyVariantIdx]);

  if (!open || items.length === 0 || typeof document === 'undefined') return null;

  const isPickup = paymentMethod === 'Retrait en boutique';

  const handleCopyAccount = (acc: { id: string; provider: string; account_number: string }) => {
    try {
      navigator.clipboard?.writeText(acc.account_number);
      setCopiedAccountId(acc.id);
      showTopToast(`Numéro ${acc.provider} copié : ${acc.account_number}`, 'success');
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
      const payloadItems =
        isSingle && singleProduct
          ? [
              {
                productId: singleProduct.id,
                quantity,
                variantLabel: computedVariantSummary,
                variantId: activeLegacyVariant?.id || '',
                orderMode,
                selectedUnit: resolvedPricing?.unitName || '',
                unitIndex,
              },
            ]
          : items.map((p) => {
              const c = resolveCartItemPrice(p);
              return { productId: p.id, quantity: c.qty, orderMode: c.mode, selectedUnit: c.unitName, unitIndex: 0 };
            });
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
        showTopToast(`Code promo ${res.promo.code} appliqué !`, 'success');
      } else {
        const msg = res?.error || 'Code promo invalide ou expiré.';
        setAppliedPromo(null);
        setPromoError(msg);
        showTopToast(msg, 'error');
      }
    } catch (err: any) {
      const msg = err?.message || 'Code promo invalide pour cette boutique.';
      setAppliedPromo(null);
      setPromoError(msg);
      showTopToast(msg, 'error');
    } finally {
      setCheckingPromo(false);
    }
  };

  const failOrder = (msg: string) => {
    setErrorMsg(msg);
    showTopToast(msg, 'error');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const uId = typeof localStorage !== 'undefined' ? localStorage.getItem('unifolder_user_id') || '' : '';
    if (!uId || uId === 'default-user') {
      failOrder('Veuillez vous connecter à votre compte StudyCloud pour valider la commande.');
      return;
    }
    if (belowMin) {
      failOrder(
        `La commande minimum est de ${minRequired} ${resolvedPricing?.unitAbbr || 'unité(s)'}.`
      );
      return;
    }
    if (hasDkdMatrix && !matrixReady) {
      failOrder(
        `Veuillez répartir les ${remainingToAllocate} article(s) restant(s) par couleur / taille avant de commander.`
      );
      return;
    }
    const cleanPhone = buyerPhone.trim();
    if (cleanPhone.length < 6) {
      failOrder('Veuillez indiquer un numéro de téléphone joignable pour la livraison.');
      return;
    }
    if (!shippingCity.trim()) {
      failOrder('Veuillez indiquer votre ville de livraison.');
      return;
    }
    if (!isPickup && !shippingAddress.trim()) {
      failOrder(
        'Veuillez préciser votre quartier ou adresse de livraison (ou choisissez « Retrait en boutique »).'
      );
      return;
    }

    setSubmitting(true);
    try {
      try {
        localStorage.setItem('sc_checkout_phone', cleanPhone);
        localStorage.setItem('sc_checkout_city', shippingCity.trim() || 'Abidjan');
        localStorage.setItem('sc_checkout_address', shippingAddress.trim());
        localStorage.setItem('sc_checkout_pay_method', paymentMethod);
      } catch {}

      const payloadItems =
        isSingle && singleProduct
          ? [
              {
                productId: singleProduct.id,
                quantity,
                variantLabel: computedVariantSummary,
                variantId: activeLegacyVariant?.id || '',
                orderMode,
                selectedUnit: resolvedPricing?.unitName || '',
                unitIndex,
              },
            ]
          : items.map((p) => {
              const c = resolveCartItemPrice(p);
              return { productId: p.id, quantity: c.qty, orderMode: c.mode, selectedUnit: c.unitName, unitIndex: 0 };
            });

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
        failOrder("Impossible d'enregistrer la commande. Veuillez réessayer.");
      }
    } catch (err: any) {
      failOrder(err?.message || 'Erreur lors de la validation de la commande.');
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
    } catch {
    } finally {
      setOpeningWhatsApp(false);
    }
  };

  // Liste des couleurs à afficher dans l'accordéon DKD-MARKET
  const matrixColors =
    resolvedPricing && resolvedPricing.colors.length > 0
      ? resolvedPricing.colors
      : resolvedPricing && resolvedPricing.sizes.length > 0
      ? [{ name: 'Standard', hex: '#FF6B00', linkedSizes: resolvedPricing.sizes }]
      : [];

  return createPortal(
    <>
      {/* Message flottant toujours AU-DESSUS de la fenêtre de commande (z-[9999999]) */}
      {topToast && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[9999999] pointer-events-none w-[94vw] max-w-md flex justify-center">
          <div
            role="alert"
            aria-live="assertive"
            className={`pointer-events-auto px-4 py-3 rounded-2xl text-white text-xs sm:text-[13px] font-extrabold shadow-[0_14px_40px_rgba(0,0,0,0.65)] flex items-start gap-2.5 animate-fadeIn border backdrop-blur-md ${
              topToast.kind === 'error'
                ? 'bg-[#251018]/96 border-rose-500/75'
                : 'bg-[#0f1f18]/96 border-emerald-500/60'
            }`}
          >
            {topToast.kind === 'error' ? (
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            ) : (
              <Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            )}
            <span className="leading-snug break-words flex-1">{topToast.text}</span>
            <button
              type="button"
              onClick={() => setTopToast(null)}
              className="p-0.5 rounded-lg hover:bg-white/10 text-white/70 hover:text-white cursor-pointer shrink-0"
              aria-label="Fermer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      <div
        className="fixed inset-0 z-[100060] bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fadeIn"
        style={{ paddingBottom: 'var(--sc-kb-h, 0px)' }}
        onClick={onClose}
      >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full ${
          isSingle && !createdOrders ? 'sm:max-w-2xl lg:max-w-5xl xl:max-w-[1080px]' : 'sm:max-w-xl'
        } max-h-[calc(var(--sc-vv-h,94dvh))] sm:max-h-[92dvh] flex flex-col overflow-hidden rounded-t-3xl sm:rounded-2xl bg-[#FFFFFF] dark:bg-[#111725] text-stone-900 dark:text-white border border-stone-200 dark:border-slate-800 shadow-2xl`}
      >
        {/* ══ EN-TÊTE SOBRE & ESPACÉ ══ */}
        <div className="shrink-0 px-4 sm:px-6 py-3 border-b border-stone-200 dark:border-slate-800 bg-[#FFFFFF]/95 dark:bg-[#111725]/95 backdrop-blur space-y-1">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-[#FF6B00]/12 text-[#FF6B00] flex items-center justify-center shrink-0">
                <ShoppingBag className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-black truncate">
                  {createdOrders
                    ? 'Commande envoyée !'
                    : isSingle
                    ? singleProduct?.title
                    : `Commander mon panier (${items.length})`}
                </h3>
                <p className="text-[11px] text-stone-500 dark:text-slate-400 truncate">
                  {createdOrders
                    ? 'Transmise au vendeur en temps réel'
                    : isSingle
                    ? singleProduct?.shop_name || singleProduct?.sellerName || 'Boutique StudyMarket'
                    : 'Vérifiez vos coordonnées pour la livraison'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {!createdOrders && isSingle && singleProduct && onViewProductDetails && (
                <button
                  type="button"
                  onClick={() => onViewProductDetails(singleProduct)}
                  className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stone-300 dark:border-slate-700 hover:border-[#FF6B00] bg-stone-50 dark:bg-slate-900 text-stone-800 dark:text-slate-100 text-xs font-bold transition cursor-pointer active:scale-95"
                >
                  <Eye className="w-3.5 h-3.5 text-[#FF6B00]" />
                  <span>Voir les détails du produit</span>
                  <ArrowRight className="w-3 h-3 opacity-70" />
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="w-8 h-8 rounded-full bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 flex items-center justify-center cursor-pointer shrink-0"
                aria-label="Fermer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Barre récap répartition DKD-MARKET (si le produit a couleurs/tailles) */}
          {!createdOrders && hasDkdMatrix && (
            <div className="flex items-center justify-between gap-2 text-[11px] pt-0.5">
              <span className="text-stone-500 dark:text-slate-400 font-medium">
                {matrixReady
                  ? `${allocatedTotal} ${resolvedPricing?.unitAbbr || 'article(s)'} réparti(s)`
                  : `Répartir encore ${remainingToAllocate} ${resolvedPricing?.unitAbbr || 'article(s)'} par couleur / taille`}
              </span>
              {matrixReady && <span className="font-black text-emerald-500">Prêt</span>}
            </div>
          )}
        </div>

        {/* ══ ÉCRAN DE SUCCÈS ══ */}
        {createdOrders ? (
          <div className="flex-1 overflow-y-auto p-5 space-y-4 text-center">
            <div className="w-16 h-16 rounded-full bg-emerald-500/15 flex items-center justify-center mx-auto">
              <div className="w-12 h-12 rounded-full bg-emerald-500 text-white flex items-center justify-center">
                <Check className="w-7 h-7 stroke-[3]" />
              </div>
            </div>
            <div className="space-y-1.5">
              <h4 className="text-lg font-black">
                {createdOrders.length > 1
                  ? `Merci ! ${createdOrders.length} commandes enregistrées`
                  : `Merci pour votre commande #${createdOrders[0]?.order_ref || ''} !`}
              </h4>
              <p className="text-xs text-stone-600 dark:text-slate-300 max-w-md mx-auto leading-relaxed">
                Le vendeur a bien reçu votre demande et va préparer votre commande. Vous pouvez suivre chaque étape en direct dans{' '}
                <strong>Mes Commandes</strong>.
              </p>
              <p className="text-[11px] font-semibold text-amber-600 dark:text-amber-400 max-w-md mx-auto">
                Conseil sécurité : privilégiez le paiement à la réception pour vérifier votre colis avant de régler.
              </p>
            </div>

            <div className="rounded-xl border border-stone-200 dark:border-slate-800 bg-stone-50 dark:bg-slate-900/60 p-3 text-left text-xs space-y-2">
              {createdOrders.map((ord) => (
                <div key={ord.id} className="space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold truncate">
                      #{ord.order_ref} — {ord.product_title} ×{ord.quantity}
                    </span>
                    <span className="font-black text-[#FF6B00] shrink-0">
                      {formatMoney(ord.total_amount, currency)}
                    </span>
                  </div>
                  {ord.variant_label && (
                    <div className="text-[11px] text-stone-500 dark:text-slate-400">{ord.variant_label}</div>
                  )}
                  {ord.promo_code && Number(ord.discount_amount || 0) > 0 && (
                    <div className="text-[10.5px] font-bold text-emerald-500 inline-flex items-center gap-1">
                      <TicketPercent className="w-3 h-3 shrink-0" />
                      <span>
                        Code <strong>{ord.promo_code}</strong> appliqué (-{formatMoney(Number(ord.discount_amount || 0), currency)})
                      </span>
                    </div>
                  )}
                </div>
              ))}
              <div className="pt-2 border-t border-stone-200 dark:border-slate-800 text-[11px] text-stone-500 dark:text-slate-400 flex flex-wrap gap-x-3 gap-y-1">
                <span className="inline-flex items-center gap-1"><Phone className="w-3 h-3" /> {buyerPhone}</span>
                <span className="inline-flex items-center gap-1"><MapPin className="w-3 h-3" /> {isPickup ? 'Retrait en boutique' : `${shippingAddress}, ${shippingCity}`}</span>
                <span className="inline-flex items-center gap-1"><CreditCard className="w-3 h-3" /> {paymentMethod}</span>
              </div>
            </div>

            {paymentMethod === 'Mobile Money' && shopPaymentAccounts.length > 0 && (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-left text-xs space-y-2">
                <div className="font-black text-emerald-600 dark:text-emerald-400">
                  Numéro(s) Mobile Money du vendeur :
                </div>
                <div className="space-y-1.5">
                  {shopPaymentAccounts.map((acc) => (
                    <div
                      key={acc.id}
                      className="flex items-center justify-between gap-2 p-2 rounded-lg bg-white/80 dark:bg-slate-900/60 border border-emerald-500/20"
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
                className="flex-1 py-2.5 px-4 rounded-xl bg-[#FF6B00] hover:bg-[#ea6200] text-white text-xs font-black cursor-pointer"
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
                  {openingWhatsApp ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <MessageCircle className="w-3.5 h-3.5" />
                  )}
                  <span>Notifier sur WhatsApp</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <form noValidate onSubmit={handleSubmit} className="flex-1 flex flex-col min-h-0">
            <div
              className={`flex-1 min-h-0 ${
                isSingle && singleProduct && resolvedPricing
                  ? 'overflow-y-auto lg:overflow-hidden flex flex-col lg:flex-row'
                  : 'overflow-y-auto p-4 sm:p-5 space-y-4'
              }`}
            >
              {isSingle && singleProduct && resolvedPricing ? (
                <>
                  {/* ══ COLONNE GAUCHE (PC) / HAUT (MOBILE) : GALERIE CENTRÉE + ZOOM + DÉTAILS + QUANTITÉ ══ */}
                  <div className="lg:w-[42%] lg:shrink-0 lg:border-r lg:border-stone-200 dark:lg:border-slate-800 lg:overflow-y-auto custom-scrollbar p-4 sm:p-5 space-y-3.5 bg-stone-50/50 dark:bg-[#0d121d]">
                    {/* Aperçu produit agrandi et centré avec défilement multi-photos + bouton Agrandir */}
                    <div className="space-y-2">
                      <div
                        className="relative w-full h-48 sm:h-56 lg:h-60 rounded-2xl bg-[#F4F3F1] dark:bg-[#161E2E] border border-stone-200/80 dark:border-slate-800 flex items-center justify-center overflow-hidden select-none group"
                        onTouchStart={(e) => {
                          photoSwipeStartXRef.current = e.touches[0]?.clientX ?? null;
                        }}
                        onTouchEnd={(e) => {
                          const startX = photoSwipeStartXRef.current;
                          photoSwipeStartXRef.current = null;
                          if (startX === null || galleryImages.length <= 1) return;
                          const dx = (e.changedTouches[0]?.clientX ?? startX) - startX;
                          if (Math.abs(dx) > 36) {
                            if (dx < 0) {
                              setActivePhotoIdx((i) => (i + 1) % galleryImages.length);
                            } else {
                              setActivePhotoIdx((i) => (i - 1 + galleryImages.length) % galleryImages.length);
                            }
                          }
                        }}
                      >
                        {galleryImages.length > 0 ? (
                          <img
                            src={galleryImages[activePhotoIdx] || galleryImages[0]}
                            alt={singleProduct.title}
                            onClick={() => setIsPhotoZoomOpen(true)}
                            className="w-full h-full object-contain p-3 cursor-zoom-in transition-transform duration-200 group-hover:scale-[1.03]"
                          />
                        ) : (
                          <Package className="w-12 h-12 text-stone-300 dark:text-slate-600" />
                        )}

                        {/* Flèches gauche/droite pour défiler les images du produit */}
                        {galleryImages.length > 1 && (
                          <>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setActivePhotoIdx((i) => (i - 1 + galleryImages.length) % galleryImages.length);
                              }}
                              className="absolute left-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-stone-950/70 hover:bg-stone-950 text-white flex items-center justify-center transition cursor-pointer shadow-md"
                              aria-label="Photo précédente"
                            >
                              <ChevronLeft className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setActivePhotoIdx((i) => (i + 1) % galleryImages.length);
                              }}
                              className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-stone-950/70 hover:bg-stone-950 text-white flex items-center justify-center transition cursor-pointer shadow-md"
                              aria-label="Photo suivante"
                            >
                              <ChevronRight className="w-4 h-4" />
                            </button>
                            <span className="absolute bottom-2.5 left-2.5 px-2 py-0.5 rounded-md bg-stone-950/75 text-white text-[10px] font-bold backdrop-blur-xs">
                              {activePhotoIdx + 1} / {galleryImages.length}
                            </span>
                          </>
                        )}

                        {/* Petit bouton Agrandir */}
                        {galleryImages.length > 0 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setIsPhotoZoomOpen(true);
                            }}
                            className="absolute bottom-2.5 right-2.5 h-8 px-2.5 rounded-lg bg-stone-950/75 hover:bg-stone-950 text-white text-[10.5px] font-bold flex items-center gap-1 backdrop-blur-xs transition cursor-pointer shadow-sm"
                            title="Agrandir la photo"
                            aria-label="Agrandir la photo"
                          >
                            <Maximize2 className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">Agrandir</span>
                          </button>
                        )}
                      </div>

                      {/* Miniatures défilables sous l'image principale */}
                      {galleryImages.length > 1 && (
                        <div className="flex items-center justify-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
                          {galleryImages.map((imgUrl, idx) => (
                            <button
                              key={`co-thumb-${idx}`}
                              type="button"
                              onClick={() => setActivePhotoIdx(idx)}
                              className={`w-11 h-11 rounded-lg overflow-hidden shrink-0 p-0.5 bg-[#F4F3F1] dark:bg-[#161E2E] cursor-pointer transition ${
                                idx === activePhotoIdx
                                  ? 'ring-2 ring-[#FF6B00] opacity-100'
                                  : 'ring-1 ring-stone-200 dark:ring-slate-700 opacity-65 hover:opacity-100'
                              }`}
                            >
                              <img src={imgUrl} alt="" className="w-full h-full object-contain rounded" />
                            </button>
                          ))}
                        </div>
                      )}

                      {/* Bouton "Voir les détails du produit" (ouvre la fiche produit à gauche + boutique réduite à droite) */}
                      {onViewProductDetails && (
                        <button
                          type="button"
                          onClick={() => onViewProductDetails(singleProduct)}
                          className="w-full py-2 px-3 rounded-xl border border-stone-300 dark:border-slate-700 hover:border-[#FF6B00] bg-white dark:bg-slate-900 text-stone-800 dark:text-slate-100 text-xs font-extrabold flex items-center justify-center gap-2 transition cursor-pointer active:scale-[0.99]"
                        >
                          <Eye className="w-3.5 h-3.5 text-[#FF6B00] shrink-0" />
                          <span>Voir les détails du produit</span>
                          <ArrowRight className="w-3.5 h-3.5 opacity-70 shrink-0" />
                        </button>
                      )}
                    </div>

                    {/* ══ 1. MODE D'ACHAT (DÉTAIL VS GROS) ══ */}
                    {availableModes.length > 1 && (
                      <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-stone-100 dark:bg-slate-900 border border-stone-200 dark:border-slate-800">
                        <button
                          type="button"
                          onClick={() => handleSwitchMode('retail')}
                          className={`py-1.5 px-3 rounded-lg text-xs font-black flex items-center justify-center gap-1.5 transition cursor-pointer ${
                            orderMode === 'retail'
                              ? 'bg-[#FF6B00] text-white shadow-sm'
                              : 'text-stone-600 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white'
                          }`}
                        >
                          <ShoppingCart className="w-3.5 h-3.5" />
                          <span>À l&apos;unité</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSwitchMode('wholesale')}
                          className={`py-1.5 px-3 rounded-lg text-xs font-black flex items-center justify-center gap-1.5 transition cursor-pointer ${
                            orderMode === 'wholesale'
                              ? 'bg-[#FF6B00] text-white shadow-sm'
                              : 'text-stone-600 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white'
                          }`}
                        >
                          <Layers className="w-3.5 h-3.5" />
                          <span>En gros</span>
                        </button>
                      </div>
                    )}

                    {/* ══ 2. SÉLECTEUR D'UNITÉ(S) (Pièce, Carton, Sac...) ══ */}
                    {modeUnits.length > 1 && (
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-extrabold uppercase tracking-wider text-stone-500 dark:text-slate-400">
                          Choisir l&apos;unité de vente
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {modeUnits.map((u) => {
                            const active = u.idx === unitIndex;
                            return (
                              <button
                                key={`${u.name}-${u.idx}`}
                                type="button"
                                onClick={() => handleSwitchUnit(u.idx)}
                                className={`px-2.5 py-1.5 rounded-xl border-2 text-left transition cursor-pointer ${
                                  active
                                    ? 'border-[#FF6B00] bg-[#FF6B00]/12 text-[#FF6B00]'
                                    : 'border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-stone-400'
                                }`}
                              >
                                <div className="text-xs font-black">
                                  {u.name} ({u.abbr})
                                </div>
                                {u.sub && (
                                  <div className="text-[10px] text-stone-500 dark:text-slate-400 truncate max-w-[140px]">
                                    {u.sub}
                                  </div>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* ══ 3. PRIX DÉGRESSIF PAR QUANTITÉ ══ */}
                    {resolvedPricing.tiers.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-xs font-black flex items-center justify-between">
                          <span>Prix dégressif ({resolvedPricing.unitName})</span>
                          <span className="text-[10.5px] text-[#FF6B00] font-bold">Cliquez un palier</span>
                        </div>
                        <div className="rounded-xl border border-dashed border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900/70 overflow-hidden divide-y divide-stone-200/70 dark:divide-slate-800">
                          {resolvedPricing.tiers.map((tier, idx) => {
                            const isActive = idx === resolvedPricing.activeTierIndex;
                            return (
                              <button
                                key={`${tier.from}-${idx}`}
                                type="button"
                                onClick={() => applyQuantity(Math.max(minRequired, tier.from))}
                                className={`w-full px-3 py-2 flex items-center gap-2 text-left transition cursor-pointer ${
                                  isActive
                                    ? 'bg-[#FF6B00]/12 dark:bg-[#FF6B00]/20'
                                    : 'hover:bg-stone-50 dark:hover:bg-slate-900/70'
                                }`}
                              >
                                <span
                                  className={`w-2 h-2 rounded-full shrink-0 ${
                                    isActive ? 'bg-[#FF6B00]' : 'bg-stone-300 dark:bg-slate-700'
                                  }`}
                                />
                                <span
                                  className={`flex-1 text-xs ${
                                    isActive ? 'font-black text-stone-950 dark:text-white' : 'font-medium text-stone-600 dark:text-slate-400'
                                  }`}
                                >
                                  {tier.label}
                                </span>
                                {tier.discountPct > 0 && (
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-black ${
                                      isActive
                                        ? 'bg-[#FF6B00] text-white'
                                        : 'bg-[#FF6B00]/15 text-[#FF6B00]'
                                    }`}
                                  >
                                    -{tier.discountPct}%
                                  </span>
                                )}
                                <span
                                  className={`text-xs font-black ${
                                    isActive ? 'text-[#FF6B00]' : 'text-stone-700 dark:text-slate-300'
                                  }`}
                                >
                                  {formatMoney(tier.price, currency)}/{resolvedPricing.unitAbbr}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* ══ 4. SÉLECTEUR QUANTITÉ GLOBAL ══ */}
                    <div className="rounded-xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-3 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-xs font-black">
                            Nombre de {resolvedPricing.unitName.toLowerCase()}(s)
                          </div>
                          <div className="text-[11px] text-stone-500 dark:text-slate-400">
                            {formatMoney(singleUnitPrice, currency)} / {resolvedPricing.unitAbbr}
                            {minRequired > 1 ? ` · Min. ${minRequired} ${resolvedPricing.unitAbbr}` : ''}
                          </div>
                        </div>
                        <div
                          className={`text-base font-black ${
                            matrixReady && !belowMin ? 'text-emerald-600 dark:text-emerald-400' : 'text-[#FF6B00]'
                          }`}
                        >
                          {formatMoney(totalEstimate, currency)}
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          disabled={quantity <= minRequired}
                          onClick={() => applyQuantity(quantity - 1)}
                          className="w-9 h-9 rounded-full bg-[#FF6B00] disabled:bg-stone-200 dark:disabled:bg-slate-800 text-white disabled:text-stone-400 flex items-center justify-center cursor-pointer disabled:cursor-not-allowed transition"
                        >
                          <Minus className="w-4 h-4" />
                        </button>

                        <input
                          type="text"
                          inputMode="numeric"
                          value={qtyText}
                          onChange={(e) => {
                            const clean = e.target.value.replace(/[^0-9]/g, '').slice(0, 4);
                            setQtyText(clean);
                            const n = parseInt(clean, 10);
                            if (!isNaN(n) && n > 0) {
                              const clamped = Math.min(maxSingleStock, n);
                              setQuantity(clamped);
                              trimAllocationsTo(clamped);
                            }
                          }}
                          onBlur={() => {
                            const n = parseInt(qtyText, 10);
                            const safe = !isNaN(n) && n >= minRequired ? Math.min(maxSingleStock, n) : minRequired;
                            setQuantity(safe);
                            setQtyText(String(safe));
                            trimAllocationsTo(safe);
                          }}
                          className={`w-20 py-1.5 rounded-xl text-center text-base font-black outline-none border transition ${
                            belowMin
                              ? 'bg-red-500/10 border-red-500 text-red-500'
                              : 'bg-stone-50 dark:bg-slate-900 border-stone-200 dark:border-slate-700'
                          }`}
                        />

                        <button
                          type="button"
                          disabled={quantity >= maxSingleStock}
                          onClick={() => applyQuantity(quantity + 1)}
                          className="w-9 h-9 rounded-full bg-[#FF6B00] disabled:bg-stone-200 dark:disabled:bg-slate-800 text-white disabled:text-stone-400 flex items-center justify-center cursor-pointer disabled:cursor-not-allowed transition"
                        >
                          <Plus className="w-4 h-4" />
                        </button>

                        <span className="text-xs font-bold text-stone-500 dark:text-slate-400">
                          {resolvedPricing.unitAbbr}
                        </span>
                      </div>

                      {belowMin && (
                        <div className="flex items-center gap-2 rounded-xl bg-red-500/10 border border-red-500/30 px-3 py-2 text-xs font-bold text-red-500">
                          <AlertTriangle className="w-4 h-4 shrink-0" />
                          <span>
                            Commande minimum : {minRequired} {resolvedPricing.unitName.toLowerCase()}
                            {minRequired > 1 ? 's' : ''}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* ══ 5. ACCORDÉON COULEUR & TAILLE ══ */}
                    {hasDkdMatrix && (
                      <div className="rounded-xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 overflow-hidden">
                        <div className="px-3 py-2 bg-stone-50 dark:bg-slate-900/70 border-b border-stone-200 dark:border-slate-800 flex items-center justify-between gap-2">
                          <span className="text-[11px] font-black uppercase tracking-wider text-stone-500 dark:text-slate-400">
                            Couleur &amp; Taille ({allocatedTotal}/{quantity})
                          </span>
                          {remainingToAllocate > 0 && matrixColors[0] && (
                            <button
                              type="button"
                              onClick={() => {
                                const targetColor = expandedColor || matrixColors[0].name;
                                const cObj = matrixColors.find((c) => c.name === targetColor) || matrixColors[0];
                                const targetSizes =
                                  cObj.linkedSizes.length > 0
                                    ? cObj.linkedSizes
                                    : resolvedPricing.sizes.length > 0
                                    ? resolvedPricing.sizes
                                    : ['Unique'];
                                fillRemainingOn(cObj.name, targetSizes[0]);
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#FF6B00]/15 text-[#FF6B00] text-[10.5px] font-extrabold cursor-pointer hover:bg-[#FF6B00]/25"
                            >
                              <span>Tout mettre (+{remainingToAllocate})</span>
                            </button>
                          )}
                        </div>

                        <div className="divide-y divide-stone-200/70 dark:divide-slate-800">
                          {matrixColors.map((cv) => {
                            const isOpen = expandedColor === cv.name;
                            const colorMap = allocations[cv.name] || {};
                            const colorTotal = Object.values(colorMap).reduce((a, b) => a + b, 0);
                            const sizesForThisColor =
                              cv.linkedSizes.length > 0
                                ? cv.linkedSizes
                                : resolvedPricing.sizes.length > 0
                                ? resolvedPricing.sizes
                                : ['Unique'];

                            return (
                              <div key={cv.name}>
                                <button
                                  type="button"
                                  onClick={() => setExpandedColor(isOpen ? null : cv.name)}
                                  className="w-full px-3 py-2.5 flex items-center gap-2.5 hover:bg-stone-50 dark:hover:bg-slate-900/50 transition cursor-pointer"
                                >
                                  <span
                                    className="w-6 h-6 rounded-full border-2 shrink-0"
                                    style={{
                                      backgroundColor: cv.hex,
                                      borderColor: isOpen || colorTotal > 0 ? '#FF6B00' : '#CBD5E1',
                                    }}
                                  />
                                  <span className={`flex-1 text-left text-xs ${isOpen ? 'font-black' : 'font-semibold'}`}>
                                    {cv.name === 'Standard' ? 'Choisir les tailles' : cv.name}
                                  </span>
                                  {colorTotal > 0 && (
                                    <span className="px-2 py-0.5 rounded-full bg-[#FF6B00] text-white text-[10.5px] font-black">
                                      {colorTotal}
                                    </span>
                                  )}
                                  {isOpen ? (
                                    <ChevronUp className="w-4 h-4 text-[#FF6B00]" />
                                  ) : (
                                    <ChevronDown className="w-4 h-4 text-stone-400" />
                                  )}
                                </button>

                                {isOpen && (
                                  <div className="mx-2.5 mb-2.5 rounded-xl bg-stone-50 dark:bg-[#171E2E] border border-stone-200/70 dark:border-slate-800 divide-y divide-stone-200/60 dark:divide-slate-800">
                                    {sizesForThisColor.map((sz) => {
                                      const q = colorMap[sz] || 0;
                                      const canAdd = allocatedTotal < quantity;
                                      return (
                                        <div key={sz} className="px-3 py-1.5 flex items-center gap-2">
                                          <span className="flex-1 text-xs font-bold">
                                            {sz === 'Unique' ? cv.name : `Taille ${sz}`}
                                          </span>
                                          <button
                                            type="button"
                                            disabled={q <= 0}
                                            onClick={() => setVariantAllocation(cv.name, sz, q - 1)}
                                            className="w-7 h-7 rounded-full bg-[#FF6B00]/15 text-[#FF6B00] disabled:opacity-35 flex items-center justify-center cursor-pointer font-black"
                                          >
                                            <Minus className="w-3.5 h-3.5" />
                                          </button>
                                          <input
                                            type="text"
                                            inputMode="numeric"
                                            value={q === 0 ? '' : String(q)}
                                            placeholder="0"
                                            onChange={(e) => {
                                              const clean = e.target.value.replace(/[^0-9]/g, '').slice(0, 4);
                                              setVariantAllocation(cv.name, sz, parseInt(clean || '0', 10) || 0);
                                            }}
                                            className="w-11 py-1 rounded-lg text-center text-xs font-black bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 outline-none"
                                          />
                                          <button
                                            type="button"
                                            disabled={!canAdd}
                                            onClick={() => setVariantAllocation(cv.name, sz, q + 1)}
                                            className="w-7 h-7 rounded-full bg-[#FF6B00] disabled:bg-stone-300 dark:disabled:bg-slate-700 text-white flex items-center justify-center cursor-pointer"
                                          >
                                            <Plus className="w-3.5 h-3.5" />
                                          </button>
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>

                        <div className="px-3 py-2 bg-stone-50/70 dark:bg-slate-900/50 border-t border-stone-200 dark:border-slate-800 space-y-1">
                          <div className="text-[10px] font-black uppercase tracking-wider text-stone-500 dark:text-slate-400">
                            Récapitulatif des variantes
                          </div>
                          {allocatedTotal === 0 ? (
                            <div className="text-xs italic text-stone-400">Aucune variante sélectionnée</div>
                          ) : (
                            <div className="space-y-1">
                              {matrixColors.map((cv) => {
                                const entries = Object.entries(allocations[cv.name] || {}).filter(([, q]) => q > 0);
                                if (entries.length === 0) return null;
                                return (
                                  <div key={cv.name} className="flex items-center gap-2 flex-wrap text-xs">
                                    <span className="inline-flex items-center gap-1.5 font-bold min-w-[78px]">
                                      <span
                                        className="w-2.5 h-2.5 rounded-full border border-black/15"
                                        style={{ backgroundColor: cv.hex }}
                                      />
                                      <span className="truncate">{cv.name}</span>
                                    </span>
                                    <div className="flex flex-wrap gap-1">
                                      {entries.map(([sz, q]) => (
                                        <span
                                          key={sz}
                                          className="px-2 py-0.5 rounded-md bg-[#FF6B00]/12 text-[#FF6B00] font-bold text-[11px]"
                                        >
                                          {sz === 'Unique' ? `×${q}` : `${sz} ×${q}`}
                                        </span>
                                      ))}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Fallback variantes classiques */}
                    {useLegacyVariants && (
                      <div className="space-y-1.5">
                        <label className="block text-xs font-extrabold">Choisir la variante *</label>
                        <div className="flex flex-wrap gap-1.5">
                          {singleLegacyVariants.map((v, idx) => {
                            const out = v.stock !== undefined && Number(v.stock) <= 0;
                            const active = idx === selectedLegacyVariantIdx;
                            return (
                              <button
                                key={v.id || idx}
                                type="button"
                                disabled={out}
                                onClick={() => setSelectedLegacyVariantIdx(idx)}
                                className={`px-2.5 py-1.5 rounded-xl border text-xs font-bold transition cursor-pointer disabled:opacity-40 ${
                                  active
                                    ? 'bg-[#FF6B00] text-white border-[#FF6B00]'
                                    : 'border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900'
                                }`}
                              >
                                <span>{v.label}</span>
                                {Number(v.price || 0) > 0 && (
                                  <span className="ml-1 opacity-80">({formatMoney(Number(v.price), currency)})</span>
                                )}
                                {out && <span className="ml-1 text-[10px]">(Épuisé)</span>}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* ══ COLONNE DROITE (PC) / SUITE (MOBILE) : COORDONNÉES + PAIEMENT + PROMO (ZÉRO SCROLL SUR PC) ══ */}
                  <div className="flex-1 min-w-0 lg:overflow-y-auto custom-scrollbar p-4 sm:p-5 lg:p-6 space-y-4">
                    {/* ══ 6. COORDONNÉES & LIVRAISON ══ */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="text-xs font-extrabold mb-1.5 flex items-center gap-1.5">
                          <Phone className="w-3.5 h-3.5 text-[#FF6B00]" /> Téléphone joignable *
                        </label>
                        <input
                          type="tel"
                          required
                          value={buyerPhone}
                          onChange={(e) => setBuyerPhone(e.target.value)}
                          placeholder="Ex : +225 07 00 00 00 00"
                          className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-[13px] font-medium outline-none focus:border-[#FF6B00]"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-extrabold mb-1.5 flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-[#FF6B00]" /> Ville *
                        </label>
                        <input
                          type="text"
                          required
                          value={shippingCity}
                          onChange={(e) => setShippingCity(e.target.value)}
                          placeholder="Ex : Abidjan, Yamoussoukro..."
                          className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-[13px] font-medium outline-none focus:border-[#FF6B00]"
                        />
                      </div>
                    </div>

                    {!isPickup && (
                      <div>
                        <label className="block text-xs font-extrabold mb-1.5">Quartier / Adresse précise de livraison *</label>
                        <input
                          type="text"
                          required={!isPickup}
                          value={shippingAddress}
                          onChange={(e) => setShippingAddress(e.target.value)}
                          placeholder="Ex : Cocody Angré, près de la pharmacie..."
                          className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-[13px] font-medium outline-none focus:border-[#FF6B00]"
                        />
                      </div>
                    )}

                    {/* ══ 7. MODE DE PAIEMENT (3 CARTES CÔTE À CÔTE SUR PC POUR ÉVITER TOUT DÉFILEMENT) ══ */}
                    <div className="space-y-2">
                      <label className="block text-xs font-extrabold">Mode de paiement *</label>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                        {PAYMENT_OPTIONS.map((opt) => {
                          const Icon = opt.Icon;
                          const active = paymentMethod === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setPaymentMethod(opt.id)}
                              className={`p-3 rounded-xl border text-left flex md:flex-col items-center md:items-start gap-2.5 md:gap-2 transition cursor-pointer ${
                                active
                                  ? 'border-[#FF6B00] bg-[#FF6B00]/10 shadow-xs'
                                  : 'border-stone-200 dark:border-slate-800 hover:border-stone-400 dark:hover:border-slate-600'
                              }`}
                            >
                              <div
                                className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                                  active ? 'bg-[#FF6B00] text-white' : 'bg-stone-100 dark:bg-slate-800 text-stone-500'
                                }`}
                              >
                                <Icon className="w-4 h-4" />
                              </div>
                              <div className="min-w-0">
                                <div className="text-xs font-extrabold leading-tight">{opt.title}</div>
                                <div className="text-[10.5px] text-stone-500 dark:text-slate-400 leading-snug mt-0.5">
                                  {opt.desc}
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>

                      {paymentMethod === 'Mobile Money' && (
                        <div className="p-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 space-y-2 text-xs">
                          <div className="font-extrabold text-emerald-600 dark:text-emerald-400 flex items-center justify-between gap-2">
                            <span>Comptes de paiement de la boutique</span>
                            {loadingAccounts && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          </div>
                          {shopPaymentAccounts.length > 0 ? (
                            <div className="space-y-1.5">
                              {shopPaymentAccounts.map((acc) => (
                                <div
                                  key={acc.id}
                                  className="flex items-center justify-between gap-2 p-2 rounded-lg bg-white/80 dark:bg-slate-900/70 border border-emerald-500/20"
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
                                    className="px-2.5 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-white text-[10.5px] font-extrabold flex items-center gap-1 cursor-pointer shrink-0"
                                  >
                                    {copiedAccountId === acc.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                                    <span>{copiedAccountId === acc.id ? 'Copié' : 'Copier'}</span>
                                  </button>
                                </div>
                              ))}
                            </div>
                          ) : !loadingAccounts ? (
                            <p className="text-[11px] text-stone-600 dark:text-slate-300">
                              Le vendeur vous communiquera son numéro Mobile Money par messagerie ou téléphone dès réception de la commande.
                            </p>
                          ) : null}
                        </div>
                      )}
                    </div>

                    {/* ══ 8. CODE PROMO + NOTE VENDEUR (CÔTE À CÔTE SUR PC POUR GAIN D'ESPACE VERTICAL) ══ */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-start">
                      <div className="p-3 rounded-xl border border-stone-200 dark:border-slate-800 bg-stone-50/80 dark:bg-slate-900/40 space-y-2">
                        <label className="text-xs font-extrabold flex items-center gap-1.5">
                          <TicketPercent className="w-3.5 h-3.5 text-[#FF6B00]" />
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
                            className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono font-bold uppercase outline-none focus:border-[#FF6B00] disabled:opacity-70"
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
                              className="px-3 py-2 rounded-xl bg-stone-900 dark:bg-[#FF6B00] hover:brightness-110 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-45"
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
                              Code <strong>{appliedPromo.code}</strong> : -{formatMoney(appliedPromo.discountAmount, currency)}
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

                      <div className="p-3 rounded-xl border border-stone-200 dark:border-slate-800 bg-stone-50/80 dark:bg-slate-900/40 space-y-2">
                        <label className="block text-xs font-extrabold">Note au vendeur (optionnel)</label>
                        <input
                          type="text"
                          value={note}
                          onChange={(e) => setNote(e.target.value)}
                          placeholder="Ex : Appeler avant d'arriver, livraison après 16h..."
                          className="w-full px-3 py-2 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium outline-none focus:border-[#FF6B00]"
                        />
                      </div>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  {/* Panier multi-articles */}
                  <div className="p-3 rounded-xl border border-stone-200 dark:border-slate-800 bg-stone-50 dark:bg-slate-900/50 space-y-1.5 max-h-36 overflow-y-auto">
                    {items.map((p) => {
                      const { qty, unit, unitName } = resolveCartItemPrice(p);
                      return (
                        <div key={p.id} className="flex items-center justify-between gap-2 text-xs">
                          <span className="truncate font-bold">
                            {p.title} {qty > 1 ? `×${qty} ${unitName}` : ''}
                          </span>
                          <span className="font-black text-[#FF6B00] shrink-0">
                            {formatMoney(unit * qty, p.currency)}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  {/* Coordonnées & Livraison Panier */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-xs font-extrabold mb-1 flex items-center gap-1">
                        <Phone className="w-3.5 h-3.5 text-[#FF6B00]" /> Téléphone joignable *
                      </label>
                      <input
                        type="tel"
                        required
                        value={buyerPhone}
                        onChange={(e) => setBuyerPhone(e.target.value)}
                        placeholder="Ex : +225 07 00 00 00 00"
                        className="w-full px-3 py-2 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium outline-none focus:border-[#FF6B00]"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-extrabold mb-1 flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 text-[#FF6B00]" /> Ville *
                      </label>
                      <input
                        type="text"
                        required
                        value={shippingCity}
                        onChange={(e) => setShippingCity(e.target.value)}
                        placeholder="Ex : Abidjan, Yamoussoukro..."
                        className="w-full px-3 py-2 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium outline-none focus:border-[#FF6B00]"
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
                        className="w-full px-3 py-2 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium outline-none focus:border-[#FF6B00]"
                      />
                    </div>
                  )}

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
                                ? 'border-[#FF6B00] bg-[#FF6B00]/10'
                                : 'border-stone-200 dark:border-slate-800 hover:border-stone-400 dark:hover:border-slate-600'
                            }`}
                          >
                            <div
                              className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                                active ? 'bg-[#FF6B00] text-white' : 'bg-stone-100 dark:bg-slate-800 text-stone-500'
                              }`}
                            >
                              <Icon className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                              <div className="text-xs font-extrabold">{opt.title}</div>
                              <div className="text-[10.5px] text-stone-500 dark:text-slate-400 leading-snug">
                                {opt.desc}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold mb-1">Note au vendeur (optionnel)</label>
                    <input
                      type="text"
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="Ex : Appeler avant d'arriver, livraison après 16h..."
                      className="w-full px-3 py-2 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium outline-none focus:border-[#FF6B00]"
                    />
                  </div>
                </>
              )}
            </div>

            {/* ══ BANDEAU D'ERREUR ÉPINGLÉ AU-DESSUS DU BOUTON VALIDER (TOUJOURS VISIBLE) ══ */}
            {errorMsg && (
              <div className="shrink-0 px-4 py-2.5 bg-rose-600 text-white text-xs font-extrabold flex items-center justify-between gap-2 border-t border-rose-500">
                <div className="flex items-center gap-2 min-w-0">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-amber-200" />
                  <span className="leading-snug break-words">{errorMsg}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setErrorMsg('')}
                  className="p-0.5 rounded hover:bg-white/15 shrink-0 cursor-pointer"
                  aria-label="Fermer l'alerte"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* ══ BARRE BASSE FIXE : TOTAL + VALIDER ══ */}
            <div className="shrink-0 px-4 sm:px-6 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t border-stone-200 dark:border-slate-800 bg-[#FFFFFF]/95 dark:bg-[#111725]/95 flex items-center justify-between gap-3">
              <div>
                <div className="text-[10.5px] text-stone-500 dark:text-slate-400">
                  {appliedPromo ? 'Total après remise' : 'Total commande'}
                </div>
                {appliedPromo ? (
                  <div className="flex items-baseline gap-2 flex-wrap">
                    <span className="text-base sm:text-lg font-black text-[#FF6B00]">
                      {formatMoney(finalTotalEstimate, currency)}
                    </span>
                    <span className="text-[11px] line-through text-stone-400">
                      {formatMoney(totalEstimate, currency)}
                    </span>
                  </div>
                ) : (
                  <div className="text-base sm:text-lg font-black text-[#FF6B00]">
                    {formatMoney(totalEstimate, currency)}
                  </div>
                )}
              </div>
              <button
                type="submit"
                disabled={submitting}
                className={`px-5 sm:px-6 py-3 rounded-xl text-white text-xs sm:text-sm font-black flex items-center gap-2 shadow-lg cursor-pointer disabled:cursor-not-allowed transition ${
                  canConfirmOrder
                    ? 'bg-[#FF6B00] hover:bg-[#ea6200] shadow-orange-500/20'
                    : 'bg-[#FF6B00]/80 hover:bg-[#FF6B00] shadow-orange-500/15'
                } disabled:opacity-50`}
              >
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                <span>{submitting ? 'Validation...' : 'Confirmer la commande'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>

      {/* ══ VISIONNEUSE PLEIN ÉCRAN AGRANDIE (BOUTON AGRANDIR SUR LA PHOTO PRODUIT) ══ */}
      {isPhotoZoomOpen && galleryImages.length > 0 && (
        <div
          className="fixed inset-0 z-[100080] bg-black/92 backdrop-blur-md flex flex-col items-center justify-center p-4 animate-fadeIn"
          onClick={() => setIsPhotoZoomOpen(false)}
        >
          <div className="absolute top-0 inset-x-0 px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))] flex items-center justify-between gap-2 text-white">
            <span className="text-xs font-bold bg-white/15 px-2.5 py-1 rounded-lg">
              {activePhotoIdx + 1} / {galleryImages.length}
            </span>
            <button
              type="button"
              onClick={() => setIsPhotoZoomOpen(false)}
              className="px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <X className="w-4 h-4" />
              <span>Fermer</span>
            </button>
          </div>

          <div className="relative w-full max-w-4xl flex items-center justify-center" onClick={(e) => e.stopPropagation()}>
            <img
              src={galleryImages[activePhotoIdx] || galleryImages[0]}
              alt={singleProduct?.title || 'Aperçu'}
              className="max-w-[92vw] max-h-[82dvh] object-contain rounded-xl shadow-2xl select-none"
            />
            {galleryImages.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => setActivePhotoIdx((i) => (i - 1 + galleryImages.length) % galleryImages.length)}
                  className="absolute left-2 sm:left-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/65 hover:bg-black/90 text-white border border-white/20 flex items-center justify-center cursor-pointer"
                  aria-label="Photo précédente"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={() => setActivePhotoIdx((i) => (i + 1) % galleryImages.length)}
                  className="absolute right-2 sm:right-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/65 hover:bg-black/90 text-white border border-white/20 flex items-center justify-center cursor-pointer"
                  aria-label="Photo suivante"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </>,
    document.body
  );
};
