/**
 * ============================================================================
 * LAVA PRESSING — THÈME & HELPERS DU PORTAIL CLIENT PUBLIC (pressing.dkd-technologies.com)
 * ============================================================================
 */
import { LP_ASSETS } from './assets';

export const LP_PORTAL_CARD =
  'rounded-lg bg-[#FAF7F2] border border-[#DDD1C3] shadow-[0_6px_18px_rgba(36,28,23,0.06),inset_0_1px_0_rgba(255,255,255,0.85)]';

export const LP_PORTAL_BTN_DARK =
  'rounded-lg bg-gradient-to-b from-[#3A2E26] to-[#241C17] hover:from-[#4A3B31] hover:to-[#2F251E] text-[#FAF5EE] font-bold shadow-[0_4px_12px_rgba(36,28,23,0.22),inset_0_1px_0_rgba(255,244,226,0.18)] active:translate-y-[1px] transition-all';

export const LP_PORTAL_BTN_GOLD =
  'rounded-lg bg-gradient-to-b from-[#D7B27E] to-[#BA9055] hover:from-[#E0BF8E] hover:to-[#C49A5E] text-[#1D1712] font-bold shadow-[0_4px_12px_rgba(186,144,85,0.28),inset_0_1px_0_rgba(255,252,245,0.5)] active:translate-y-[1px] transition-all';

export const LP_PORTAL_BTN_LIGHT =
  'rounded-lg bg-gradient-to-b from-[#FDFBF8] to-[#EFE7DC] hover:from-[#FFFFFF] hover:to-[#E8DED0] text-[#241C17] border border-[#D4C5B4] font-semibold shadow-[0_2px_8px_rgba(36,28,23,0.06),inset_0_1px_0_rgba(255,255,255,0.9)] active:translate-y-[1px] transition-all';

export const LP_STOREFRONT_CARD =
  'rounded-lg bg-[#FAF8F2] border border-[#D2D8C8] shadow-[0_6px_18px_rgba(43,61,50,0.06),inset_0_1px_0_rgba(255,255,255,0.85)]';

export const LP_STOREFRONT_BTN_PRIMARY =
  'rounded-lg bg-gradient-to-b from-[#3E5547] to-[#2B3D32] hover:from-[#496454] hover:to-[#354B3E] text-[#FAF8F2] font-bold shadow-[0_4px_12px_rgba(43,61,50,0.24),inset_0_1px_0_rgba(255,255,255,0.16)] active:translate-y-[1px] transition-all';

export const LP_STOREFRONT_BTN_SECONDARY =
  'rounded-lg bg-gradient-to-b from-[#FDFCF8] to-[#EAECE2] hover:from-[#FFFFFF] hover:to-[#E1E5D8] text-[#2B3D32] border border-[#C7D0BE] font-semibold shadow-[0_2px_8px_rgba(43,61,50,0.06),inset_0_1px_0_rgba(255,255,255,0.9)] active:translate-y-[1px] transition-all';

export const LP_SERVICE_DISCOVERY_CARDS = [
  {
    key: 'lavage-repassage',
    label: 'Lavage & repassage',
    query: 'lavage et repassage',
    subtitle: 'Soin complet du quotidien',
    image: LP_ASSETS.foldedClothes,
  },
  {
    key: 'nettoyage-sec',
    label: 'Nettoyage à sec',
    query: 'nettoyage à sec',
    subtitle: 'Costumes, robes & pièces nobles',
    image: LP_ASSETS.dryCleaning,
  },
  {
    key: 'repassage',
    label: 'Repassage',
    query: 'repassage',
    subtitle: 'Finition vapeur sur cintre',
    image: LP_ASSETS.ironingPro,
  },
  {
    key: 'lavage-simple',
    label: 'Lavage simple',
    query: 'lavage simple',
    subtitle: 'Linge propre et plié',
    image: LP_ASSETS.laundryBasket,
  },
  {
    key: 'delicats',
    label: 'Délicats',
    query: 'délicat',
    subtitle: 'Soie, lin & tissus fins',
    image: LP_ASSETS.clothesHangers,
  },
  {
    key: 'detachage',
    label: 'Détachage',
    query: 'détachage',
    subtitle: 'Soin des taches difficiles',
    image: LP_ASSETS.employeePressing,
  },
  {
    key: 'express',
    label: 'Express',
    query: 'express',
    subtitle: 'Traitement prioritaire rapide',
    image: LP_ASSETS.deliveryService,
  },
];

export interface LpClientTheme {
  id: string;
  label: string;
  bg: string;
  surface: string;
  border: string;
  ink: string;
  muted: string;
  primary: string;
  accent: string;
}

export const LP_CLIENT_THEME_PRESETS: LpClientTheme[] = [
  {
    id: 'sage',
    label: 'Sauge douce (Classique)',
    bg: '#F2EFE7',
    surface: '#FAF8F2',
    border: '#D2D8C8',
    ink: '#2B3D32',
    muted: '#5D6E62',
    primary: '#2B3D32',
    accent: '#C4955A',
  },
  {
    id: 'linen',
    label: 'Lin doré chaleureux',
    bg: '#F3ECE4',
    surface: '#FAF7F2',
    border: '#DDD1C3',
    ink: '#241C17',
    muted: '#6E6055',
    primary: '#241C17',
    accent: '#C4955A',
  },
  {
    id: 'navy',
    label: 'Bleu nuit & Champagne',
    bg: '#EEF1F6',
    surface: '#F9FAFC',
    border: '#CFD8E6',
    ink: '#16243D',
    muted: '#52637E',
    primary: '#16243D',
    accent: '#D4A15E',
  },
  {
    id: 'terracotta',
    label: 'Argile & Terracotta',
    bg: '#F6EEE8',
    surface: '#FCF8F5',
    border: '#E4CFC2',
    ink: '#3C2017',
    muted: '#7B5447',
    primary: '#9A4329',
    accent: '#D98A4E',
  },
  {
    id: 'slate',
    label: 'Ardoise moderne',
    bg: '#EFF2F1',
    surface: '#F9FAFA',
    border: '#D0D7D5',
    ink: '#1E2927',
    muted: '#556461',
    primary: '#1F2937',
    accent: '#E07A2F',
  },
];

export function resolveClientTheme(tenant?: Record<string, any> | null): LpClientTheme {
  const presetId = String(tenant?.theme_preset || 'sage');
  if (presetId === 'custom' && tenant) {
    const bg =
      tenant.client_bg_color && /^#[0-9a-f]{6}$/i.test(tenant.client_bg_color)
        ? tenant.client_bg_color
        : '#F2EFE7';
    const primary =
      tenant.primary_color && /^#[0-9a-f]{6}$/i.test(tenant.primary_color)
        ? tenant.primary_color
        : '#2B3D32';
    const accent =
      tenant.accent_color && /^#[0-9a-f]{6}$/i.test(tenant.accent_color)
        ? tenant.accent_color
        : '#C4955A';
    const ink =
      tenant.secondary_color && /^#[0-9a-f]{6}$/i.test(tenant.secondary_color)
        ? tenant.secondary_color
        : '#1E2420';
    return {
      id: 'custom',
      label: 'Personnalisé',
      bg,
      surface: '#FAF9F6',
      border: '#D6D3CB',
      ink,
      muted: '#5D6560',
      primary,
      accent,
    };
  }
  return LP_CLIENT_THEME_PRESETS.find((p) => p.id === presetId) || LP_CLIENT_THEME_PRESETS[0];
}

export function buildMapsUrl(place: {
  maps_url?: string | null;
  latitude?: number | string | null;
  longitude?: number | string | null;
  name?: string | null;
  address?: string | null;
  commune?: string | null;
}): string {
  const direct = String(place.maps_url || '').trim();
  if (direct && /^https?:\/\//i.test(direct)) return direct;
  const rawCoord = direct.match(/^\s*(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/);
  if (rawCoord) {
    const lat = Number(rawCoord[1]);
    const lng = Number(rawCoord[2]);
    if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
      return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lat},${lng}`)}`;
    }
  }
  if (
    place.latitude !== undefined &&
    place.latitude !== null &&
    place.longitude !== undefined &&
    place.longitude !== null &&
    Number.isFinite(Number(place.latitude)) &&
    Number.isFinite(Number(place.longitude))
  ) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
      `${place.latitude},${place.longitude}`
    )}`;
  }
  const query = [place.name, place.address, place.commune].filter(Boolean).join(', ');
  return query.trim() ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}` : '';
}

export function getServiceImage(name?: string | null): string {
  const s = String(name || '').toLowerCase();
  if (s.includes('sec') || s.includes('costume')) return LP_ASSETS.dryCleaning;
  if (s.includes('repassage') && !s.includes('lavage')) return LP_ASSETS.ironingPro;
  if (s.includes('délicat') || s.includes('delicat') || s.includes('soie')) return LP_ASSETS.clothesHangers;
  if (s.includes('détach') || s.includes('detach')) return LP_ASSETS.employeePressing;
  if (s.includes('express') || s.includes('24h') || s.includes('livr')) return LP_ASSETS.deliveryService;
  if (s.includes('simple') || s.includes('pli')) return LP_ASSETS.laundryBasket;
  return LP_ASSETS.foldedClothes;
}

export function getGarmentImage(name?: string | null, category?: string | null): string {
  const s = `${name || ''} ${category || ''}`.toLowerCase();
  if (s.includes('costume') || s.includes('veste') || s.includes('blazer') || s.includes('manteau')) {
    return LP_ASSETS.dryCleaning;
  }
  if (s.includes('chemise') || s.includes('polo') || s.includes('t-shirt') || s.includes('robe') || s.includes('boubou')) {
    return LP_ASSETS.clothesHangers;
  }
  if (s.includes('drap') || s.includes('couette') || s.includes('rideau') || s.includes('serviette') || s.includes('maison')) {
    return LP_ASSETS.foldedClothes;
  }
  if (s.includes('pantalon') || s.includes('jean')) {
    return LP_ASSETS.ironingPro;
  }
  return LP_ASSETS.laundryBasket;
}

export function resolveMatrixPrice(
  garment?: { id?: string | number; default_price_xof?: number | string | null } | null,
  service?: { id?: string | number; default_price_xof?: number | string | null } | null,
  prices?: Array<{ garment_id?: string | number; service_id?: string | number; price_xof?: number | string }> | null
): number {
  if (garment && service) {
    const found = (prices || []).find(
      (p) => String(p.garment_id) === String(garment.id) && String(p.service_id) === String(service.id)
    );
    if (found && Number.isFinite(Number(found.price_xof))) {
      return Math.max(0, Math.round(Number(found.price_xof)));
    }
  }
  if (garment && Number(garment.default_price_xof || 0) > 0) {
    return Math.round(Number(garment.default_price_xof));
  }
  if (service && Number(service.default_price_xof || 0) > 0) {
    return Math.round(Number(service.default_price_xof));
  }
  return 0;
}

export function getOrderProgressPercent(status?: string | null): number {
  switch (String(status || '')) {
    case 'requested':
      return 12;
    case 'pending':
      return 20;
    case 'received':
      return 32;
    case 'washing':
    case 'dry_cleaning':
      return 52;
    case 'drying':
      return 68;
    case 'ironing':
      return 82;
    case 'quality_check':
      return 92;
    case 'ready':
    case 'partially_picked_up':
      return 100;
    case 'picked_up':
      return 100;
    case 'cancelled':
      return 0;
    default:
      return 25;
  }
}

export const CLIENT_ORDER_STATUS_META: Record<
  string,
  {
    label: string;
    description: string;
    badgeBg: string;
    badgeText: string;
    badgeBorder: string;
    timelineIdx: number;
  }
> = {
  requested: {
    label: 'Demande envoyée',
    description: 'Votre demande a bien été transmise au pressing.',
    badgeBg: '#F6EBD8',
    badgeText: '#7C5321',
    badgeBorder: '#DFC397',
    timelineIdx: 0,
  },
  pending: {
    label: 'En attente',
    description: 'En attente de confirmation par le pressing.',
    badgeBg: '#EDE6DC',
    badgeText: '#5C4F43',
    badgeBorder: '#D4C7B8',
    timelineIdx: 1,
  },
  received: {
    label: 'Reçue au pressing',
    description: 'Vos articles sont pris en charge.',
    badgeBg: '#E3EEF7',
    badgeText: '#1F4F78',
    badgeBorder: '#B9D3E9',
    timelineIdx: 2,
  },
  washing: {
    label: 'En lavage',
    description: 'Lavage en cours dans l’atelier.',
    badgeBg: '#E0F2F7',
    badgeText: '#185A6E',
    badgeBorder: '#B0D9E6',
    timelineIdx: 3,
  },
  dry_cleaning: {
    label: 'Nettoyage à sec',
    description: 'Traitement délicat à sec en cours.',
    badgeBg: '#EDE7F6',
    badgeText: '#4F367A',
    badgeBorder: '#CFC0E8',
    timelineIdx: 3,
  },
  drying: {
    label: 'En séchage',
    description: 'Séchage contrôlé de vos vêtements.',
    badgeBg: '#FBF0D9',
    badgeText: '#855A18',
    badgeBorder: '#E9CF98',
    timelineIdx: 3,
  },
  ironing: {
    label: 'En repassage',
    description: 'Repassage vapeur et mise en forme.',
    badgeBg: '#FAE8DA',
    badgeText: '#8B451B',
    badgeBorder: '#E7C2A6',
    timelineIdx: 3,
  },
  quality_check: {
    label: 'Contrôle final',
    description: 'Vérification soignée avant restitution.',
    badgeBg: '#EFE5F5',
    badgeText: '#5D3575',
    badgeBorder: '#D4BCE3',
    timelineIdx: 4,
  },
  ready: {
    label: 'Prête à récupérer',
    description: 'Vos vêtements sont prêts et vous attendent.',
    badgeBg: '#DFEFE4',
    badgeText: '#1E5B3A',
    badgeBorder: '#B2D7BE',
    timelineIdx: 5,
  },
  partially_picked_up: {
    label: 'Partiellement remise',
    description: 'Le reste de vos vêtements est prêt.',
    badgeBg: '#FAF0D0',
    badgeText: '#7D5C12',
    badgeBorder: '#E5CF8B',
    timelineIdx: 5,
  },
  picked_up: {
    label: 'Terminée',
    description: 'Articles remis et commande clôturée.',
    badgeBg: '#E9E5DF',
    badgeText: '#4B433B',
    badgeBorder: '#CFC7BC',
    timelineIdx: 6,
  },
  anomaly: {
    label: 'Point à vérifier',
    description: 'Le pressing souhaite vous contacter.',
    badgeBg: '#FBE3E3',
    badgeText: '#8C2727',
    badgeBorder: '#E7B4B4',
    timelineIdx: 3,
  },
  cancelled: {
    label: 'Annulée',
    description: 'Commande annulée.',
    badgeBg: '#F7E1E1',
    badgeText: '#8E2A2A',
    badgeBorder: '#E3B6B6',
    timelineIdx: -1,
  },
};

export const CLIENT_TIMELINE_STEPS = [
  { key: 'requested', label: 'Envoyée' },
  { key: 'pending', label: 'Confirmée' },
  { key: 'received', label: 'Reçue' },
  { key: 'processing', label: 'Soin & lavage' },
  { key: 'quality_check', label: 'Contrôle' },
  { key: 'ready', label: 'Prête' },
  { key: 'picked_up', label: 'Remise' },
];

export function clearLocalPortalCarts(): void {
  try {
    localStorage.removeItem('lp_mp_pressing_cart_v1');
    localStorage.removeItem('lp_mp_boutique_cart_v1');
  } catch {}
}
