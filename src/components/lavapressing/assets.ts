/**
 * ============================================================================
 * LAVA PRESSING — BIBLIOTHÈQUE DES IMAGES (IMG-01 À IMG-12), STATUTS & FORMATAGE
 * ============================================================================
 */

export const LP_ASSETS = {
  logoLight: '/assets/lava-pressing/logo.svg',
  logoDark: '/assets/lava-pressing/logo-dark.svg',
  logoCompact: '/assets/lava-pressing/logo-compact.svg',
  logoMono: '/assets/lava-pressing/logo-mono.svg',
  dashboardHero: '/assets/lava-pressing/img-02-dashboard-hero.jpg',
  foldedClothes: '/assets/lava-pressing/img-03-folded-clothes.jpg',
  employeePressing: '/assets/lava-pressing/img-04-employee-pressing.jpg',
  dryCleaning: '/assets/lava-pressing/img-05-dry-cleaning.jpg',
  ironingPro: '/assets/lava-pressing/img-06-ironing-pro.jpg',
  clothesHangers: '/assets/lava-pressing/img-07-clothes-hangers.jpg',
  laundryBasket: '/assets/lava-pressing/img-08-laundry-basket.jpg',
  loginBg: '/assets/lava-pressing/img-09-login-bg.jpg',
  orderTracking: '/assets/lava-pressing/img-10-order-tracking.jpg',
  deliveryService: '/assets/lava-pressing/img-11-delivery-service.jpg',
  deliveryFallback: '/assets/lava-pressing/img-11-delivery-service.svg',
  readyPickup: '/assets/lava-pressing/img-12-ready-pickup.svg',
} as const;

export const LP_COVER_PRESETS = [
  { label: 'Blanchisserie moderne', url: LP_ASSETS.dashboardHero },
  { label: 'Serviettes et linge plié', url: LP_ASSETS.foldedClothes },
  { label: 'Atelier de pressing', url: LP_ASSETS.employeePressing },
  { label: 'Nettoyage à sec', url: LP_ASSETS.dryCleaning },
  { label: 'Repassage vapeur', url: LP_ASSETS.ironingPro },
  { label: 'Costumes sur cintres', url: LP_ASSETS.clothesHangers },
  { label: 'Accueil lumineux', url: LP_ASSETS.loginBg },
];

export const ORDER_STATUS_META: Record<
  string,
  { label: string; shortLabel: string; bg: string; text: string; border: string; stepIndex: number }
> = {
  requested: {
    label: 'Demande envoyée',
    shortLabel: 'Demandée',
    bg: '#FFF7ED',
    text: '#C2410C',
    border: '#FED7AA',
    stepIndex: 0,
  },
  received: {
    label: 'Reçu',
    shortLabel: 'Reçu',
    bg: '#EFF6FF',
    text: '#1D4ED8',
    border: '#BFDBFE',
    stepIndex: 0,
  },
  pending: {
    label: 'En attente',
    shortLabel: 'Attente',
    bg: '#F8FAFC',
    text: '#475569',
    border: '#CBD5E1',
    stepIndex: 1,
  },
  washing: {
    label: 'En lavage',
    shortLabel: 'Lavage',
    bg: '#E0F2FE',
    text: '#0369A1',
    border: '#BAE6FD',
    stepIndex: 2,
  },
  dry_cleaning: {
    label: 'Nettoyage à sec',
    shortLabel: 'À sec',
    bg: '#EDE9FE',
    text: '#6D28D9',
    border: '#DDD6FE',
    stepIndex: 2,
  },
  drying: {
    label: 'Séchage',
    shortLabel: 'Séchage',
    bg: '#FEF3C7',
    text: '#B45309',
    border: '#FDE68A',
    stepIndex: 3,
  },
  ironing: {
    label: 'Repassage',
    shortLabel: 'Repassage',
    bg: '#FFEDD5',
    text: '#C2410C',
    border: '#FED7AA',
    stepIndex: 4,
  },
  quality_check: {
    label: 'Contrôle qualité',
    shortLabel: 'Qualité',
    bg: '#F3E8FF',
    text: '#7E22CE',
    border: '#E9D5FF',
    stepIndex: 5,
  },
  ready: {
    label: 'Prêt à récupérer',
    shortLabel: 'Prêt',
    bg: '#DCFCE7',
    text: '#15803D',
    border: '#BBF7D0',
    stepIndex: 6,
  },
  partially_picked_up: {
    label: 'Partiellement remis',
    shortLabel: 'Partiel',
    bg: '#FEF9C3',
    text: '#A16207',
    border: '#FEF08A',
    stepIndex: 6,
  },
  picked_up: {
    label: 'Remis au client',
    shortLabel: 'Retiré',
    bg: '#F1F5F9',
    text: '#334155',
    border: '#CBD5E1',
    stepIndex: 7,
  },
  anomaly: {
    label: 'En anomalie',
    shortLabel: 'Anomalie',
    bg: '#FEE2E2',
    text: '#B91C1C',
    border: '#FECACA',
    stepIndex: 2,
  },
  cancelled: {
    label: 'Annulé',
    shortLabel: 'Annulé',
    bg: '#FEF2F2',
    text: '#991B1B',
    border: '#FECACA',
    stepIndex: -1,
  },
};

export const PAYMENT_STATUS_META: Record<string, { label: string; bg: string; text: string }> = {
  paid: { label: 'Payé', bg: '#DCFCE7', text: '#15803D' },
  partial: { label: 'Partiel', bg: '#FEF9C3', text: '#A16207' },
  unpaid: { label: 'Impayé', bg: '#FEE2E2', text: '#B91C1C' },
};

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  cash: 'Espèces',
  orange_money: 'Orange Money',
  mtn_momo: 'MTN MoMo',
  moov_money: 'Moov Money',
  wave: 'Wave',
  card: 'Carte bancaire',
  bank_transfer: 'Virement bancaire',
};

export const ROLE_LABELS: Record<string, string> = {
  owner: 'Propriétaire',
  admin: 'Administrateur',
  receptionist: 'Réceptionniste',
  technician: 'Opérateur traitement',
  cashier: 'Caissier',
  driver: 'Livreur',
};

export const DELIVERY_STATUS_LABELS: Record<string, { label: string; bg: string; text: string }> = {
  to_prepare: { label: 'À préparer', bg: '#F1F5F9', text: '#334155' },
  assigned: { label: 'Assignée', bg: '#EFF6FF', text: '#1D4ED8' },
  in_transit: { label: 'En cours', bg: '#FFEDD5', text: '#C2410C' },
  delivered: { label: 'Livrée', bg: '#DCFCE7', text: '#15803D' },
  failed: { label: 'Échec', bg: '#FEE2E2', text: '#B91C1C' },
  rescheduled: { label: 'Reportée', bg: '#FEF9C3', text: '#A16207' },
};

export const EXPENSE_CATEGORIES = [
  'Produits de lavage & détachants',
  'Électricité',
  'Eau',
  'Loyer',
  'Salaires',
  'Maintenance machines',
  'Transport & livraison',
  'Emballages & cintres',
  'Autres',
];

export const LP_CURRENCY_PRESETS: ReadonlyArray<{ code: string; label: string }> = [
  { code: 'FCFA', label: 'Franc CFA (FCFA / XOF)' },
  { code: 'XAF', label: 'Franc CFA CEMAC (XAF)' },
  { code: '€', label: 'Euro (€ / EUR)' },
  { code: '$', label: 'Dollar américain ($ / USD)' },
  { code: '$CA', label: 'Dollar canadien ($CA / CAD)' },
  { code: '£', label: 'Livre sterling (£ / GBP)' },
  { code: 'CHF', label: 'Franc suisse (CHF)' },
  { code: 'DH', label: 'Dirham marocain (DH / MAD)' },
  { code: 'DT', label: 'Dinar tunisien (DT / TND)' },
  { code: 'DA', label: 'Dinar algérien (DA / DZD)' },
  { code: 'FG', label: 'Franc guinéen (FG / GNF)' },
  { code: 'FC', label: 'Franc congolais (FC / CDF)' },
  { code: '₦', label: 'Naira nigérian (₦ / NGN)' },
  { code: '₵', label: 'Cedi ghanéen (₵ / GHS)' },
  { code: 'Ar', label: 'Ariary malgache (Ar / MGA)' },
  { code: 'FRw', label: 'Franc rwandais (FRw / RWF)' },
  { code: 'KES', label: 'Shilling kényan (KES)' },
  { code: 'ZAR', label: 'Rand sud-africain (ZAR)' },
];

export function resolveTenantCurrency(
  tenant?: { currency?: string | null; settings?: Record<string, any> | null } | null
): string {
  const fromSettings = String(tenant?.settings?.currency || '').trim();
  if (fromSettings) return fromSettings;
  const fromCol = String(tenant?.currency || '').trim();
  return fromCol || 'FCFA';
}

export function formatFCFA(amount: number | string | null | undefined, currency?: string | null): string {
  const n = Math.round(Number(amount || 0));
  const safe = Number.isFinite(n) ? n : 0;
  const cur = String(currency ?? 'FCFA').trim();
  return cur ? `${safe.toLocaleString('fr-FR')} ${cur}` : safe.toLocaleString('fr-FR');
}

export function formatDateFr(iso?: string | null, withTime = false): string {
  if (!iso) return '—';
  const normalized = iso.includes('T') ? iso : iso.replace(' ', 'T');
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 16);
  return d.toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  });
}

export function buildWhatsAppDirectUrl(phone: string, text: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

export const LP_STOREFRONT_THEMES: ReadonlyArray<{
  id: string;
  label: string;
  description: string;
  primary_color: string;
  secondary_color: string;
  accent_color: string;
  client_bg_color: string;
  bg_pattern: 'solid' | 'soft-gradient' | 'subtle-grid' | 'warm-linen';
}> = [
  {
    id: 'ivoire_or',
    label: 'Ivoire & Or (Signature)',
    description: 'Chaleureux et haut de gamme',
    primary_color: '#B8894A',
    secondary_color: '#1C1612',
    accent_color: '#E5C48F',
    client_bg_color: '#FAF6F0',
    bg_pattern: 'warm-linen',
  },
  {
    id: 'nuit_orange',
    label: 'Bleu Nuit & Orange',
    description: 'Moderne et dynamique',
    primary_color: '#EA580C',
    secondary_color: '#13293D',
    accent_color: '#FB923C',
    client_bg_color: '#F1F5F9',
    bg_pattern: 'solid',
  },
  {
    id: 'emeraude_atelier',
    label: 'Émeraude Atelier',
    description: 'Frais, propre et écologique',
    primary_color: '#059669',
    secondary_color: '#0F2A24',
    accent_color: '#34D399',
    client_bg_color: '#ECFDF5',
    bg_pattern: 'soft-gradient',
  },
  {
    id: 'cobalt_pro',
    label: 'Bleu Cobalt Pro',
    description: 'Sobre et corporate',
    primary_color: '#2563EB',
    secondary_color: '#0F172A',
    accent_color: '#60A5FA',
    client_bg_color: '#F8FAFC',
    bg_pattern: 'subtle-grid',
  },
  {
    id: 'bordeaux_luxe',
    label: 'Bordeaux Couture',
    description: 'Élégance et soin textile',
    primary_color: '#9F1239',
    secondary_color: '#241019',
    accent_color: '#FDA4AF',
    client_bg_color: '#FFF1F2',
    bg_pattern: 'warm-linen',
  },
  {
    id: 'graphite_cuivre',
    label: 'Graphite & Cuivre',
    description: 'Urbain et contrasté',
    primary_color: '#C2410C',
    secondary_color: '#18181B',
    accent_color: '#FDBA74',
    client_bg_color: '#F4F4F5',
    bg_pattern: 'subtle-grid',
  },
];

export const LP_BG_PATTERNS: ReadonlyArray<{ id: 'solid' | 'soft-gradient' | 'subtle-grid' | 'warm-linen'; label: string }> = [
  { id: 'solid', label: 'Fond uni épuré' },
  { id: 'soft-gradient', label: 'Dégradé doux' },
  { id: 'subtle-grid', label: 'Trame atelier discrète' },
  { id: 'warm-linen', label: 'Texture lin chaleureux' },
];

export const LP_BUTTON_STYLES: ReadonlyArray<{ id: 'square' | 'rounded' | 'outline'; label: string }> = [
  { id: 'square', label: 'Carré professionnel' },
  { id: 'rounded', label: 'Arrondi doux' },
  { id: 'outline', label: 'Contour contrasté' },
];

export const MARKETPLACE_ORDER_STATUS_META: Record<
  string,
  { label: string; bg: string; text: string; next?: string; nextLabel?: string }
> = {
  pending: { label: 'En attente', bg: '#FEF3C7', text: '#B45309', next: 'confirmed', nextLabel: 'Confirmer' },
  confirmed: { label: 'Confirmée', bg: '#E0F2FE', text: '#0369A1', next: 'preparing', nextLabel: 'Préparer' },
  preparing: { label: 'En préparation', bg: '#FFEDD5', text: '#C2410C', next: 'ready', nextLabel: 'Prête / Expédier' },
  ready: { label: 'Prête / Expédiée', bg: '#EDE9FE', text: '#6D28D9', next: 'delivered', nextLabel: 'Marquer livrée' },
  delivered: { label: 'Livrée', bg: '#DCFCE7', text: '#15803D' },
  cancelled: { label: 'Annulée', bg: '#FEE2E2', text: '#B91C1C' },
};

export function getOrderDepositPhotos(
  order?: { id?: string; deposit_photos?: string[] | null; deposit_photos_json?: string | null } | null,
  tenant?: { settings?: Record<string, any> | null } | null
): string[] {
  const urls: string[] = [];
  if (Array.isArray(order?.deposit_photos)) {
    for (const u of order!.deposit_photos) {
      if (typeof u === 'string' && u.trim() && !urls.includes(u.trim())) urls.push(u.trim());
    }
  }
  if (order?.deposit_photos_json && typeof order.deposit_photos_json === 'string') {
    try {
      const parsed = JSON.parse(order.deposit_photos_json);
      if (Array.isArray(parsed)) {
        for (const u of parsed) {
          if (typeof u === 'string' && u.trim() && !urls.includes(u.trim())) urls.push(u.trim());
        }
      }
    } catch {}
  }
  const fromSettings = order?.id ? tenant?.settings?.order_photos?.[order.id] : null;
  if (Array.isArray(fromSettings)) {
    for (const u of fromSettings) {
      if (typeof u === 'string' && u.trim() && !urls.includes(u.trim())) urls.push(u.trim());
    }
  }
  return urls.slice(0, 4);
}

export interface MarketplaceProductMeta {
  compare_at_price_xof?: number;
  promo_badge?: string;
  featured?: boolean;
}

export function getProductMarketplaceMeta(
  product?: { id?: string; compare_at_price_xof?: number } | null,
  tenant?: { settings?: Record<string, any> | null } | null
): MarketplaceProductMeta {
  const fromSettings = product?.id ? tenant?.settings?.marketplace_meta?.[product.id] : null;
  const compareAt = Number(product?.compare_at_price_xof || fromSettings?.compare_at_price_xof || 0);
  return {
    compare_at_price_xof: Number.isFinite(compareAt) && compareAt > 0 ? compareAt : 0,
    promo_badge: typeof fromSettings?.promo_badge === 'string' ? fromSettings.promo_badge : '',
    featured: Boolean(fromSettings?.featured),
  };
}

export function computeRemainingCountdown(expectedReadyAt?: string | null, status?: string): {
  label: string;
  tone: 'done' | 'ok' | 'soon' | 'late';
} {
  if (status === 'picked_up') return { label: 'Retiré par le client', tone: 'done' };
  if (status === 'ready' || status === 'partially_picked_up') return { label: 'Prêt à retirer', tone: 'done' };
  if (status === 'cancelled') return { label: 'Annulé', tone: 'late' };
  if (!expectedReadyAt) return { label: 'Délai non défini', tone: 'ok' };

  const normalized = expectedReadyAt.includes('T') ? expectedReadyAt : expectedReadyAt.replace(' ', 'T');
  const targetMs = Date.parse(normalized);
  if (Number.isNaN(targetMs)) return { label: formatDateFr(expectedReadyAt), tone: 'ok' };

  const diffMs = targetMs - Date.now();
  const absHours = Math.floor(Math.abs(diffMs) / 3_600_000);
  const days = Math.floor(absHours / 24);
  const hours = absHours % 24;

  if (diffMs < 0) {
    if (days > 0) return { label: `En retard de ${days} j ${hours}h`, tone: 'late' };
    return { label: `En retard de ${Math.max(1, hours)}h`, tone: 'late' };
  }
  if (days === 0 && hours <= 6) {
    return { label: hours <= 1 ? 'Prêt dans moins d’1h' : `Reste ${hours}h (aujourd’hui)`, tone: 'soon' };
  }
  if (days === 0) {
    return { label: `Reste ${hours}h (aujourd’hui)`, tone: 'soon' };
  }
  return { label: `Reste ${days} jour${days > 1 ? 's' : ''}${hours > 0 ? ` ${hours}h` : ''}`, tone: days <= 1 ? 'soon' : 'ok' };
}
