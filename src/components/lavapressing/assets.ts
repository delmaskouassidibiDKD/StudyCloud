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
