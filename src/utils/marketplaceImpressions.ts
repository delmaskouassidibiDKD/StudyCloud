import { getWorkerApiUrl } from '../services/api';
import { markMarketplaceProductsSeen } from './marketplaceFeedSession';

/**
 * File d'attente légère pour enregistrer les vraies vues à l'écran (impressions qualifiées ≥ 50 % pendant ≥ 1 s)
 * sur les produits StudyMarket, envoyées en un seul paquet (batch) toutes les ~2,5 s.
 * - Déduplique automatiquement par session pour zéro doublon réseau.
 * - Met aussi à jour la mémoire locale `seenIds` pour la rotation du fil.
 * - Utilise `keepalive: true` sur fermeture/changement d'onglet pour ne rien perdre.
 */
const sentProductImpressions = new Set<string>();
const pendingProductImpressions = new Set<string>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let lifecycleListenersBound = false;

function resolveViewerId(): string {
  if (typeof localStorage === 'undefined') return '';
  const direct = (localStorage.getItem('unifolder_user_id') || '').trim();
  if (direct && direct !== 'default-user' && direct !== 'user_anonymous' && direct !== 'anonymous') {
    return direct;
  }
  try {
    const raw = localStorage.getItem('sc_auth_user');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.id && parsed.id !== 'default-user' && parsed.id !== 'user_anonymous') {
        return String(parsed.id).trim();
      }
    }
  } catch {}
  return '';
}

function getDeviceType(): 'mobile' | 'desktop' {
  if (typeof window === 'undefined') return 'desktop';
  return window.innerWidth < 768 ? 'mobile' : 'desktop';
}

export function flushProductImpressions(useKeepalive = false): void {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (pendingProductImpressions.size === 0) return;

  const batch = Array.from(pendingProductImpressions).slice(0, 40);
  batch.forEach((id) => pendingProductImpressions.delete(id));

  // Mettre à jour les produits réellement vus pour éviter qu'ils ne reviennent identiques en tête
  markMarketplaceProductsSeen(batch);

  try {
    const base = getWorkerApiUrl().replace(/\/+$/, '');
    const token = typeof localStorage !== 'undefined' ? localStorage.getItem('sc_auth_token') || '' : '';
    const userId = resolveViewerId();
    const payload = JSON.stringify({
      userId: userId || undefined,
      deviceType: getDeviceType(),
      productIds: batch,
    });
    fetch(`${base}/api/products/impressions/batch`, {
      method: 'POST',
      keepalive: useKeepalive,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(userId ? { 'x-user-id': userId } : {}),
      },
      body: payload,
    }).catch(() => {});
  } catch {
    // Non-bloquant
  }

  // S'il reste encore des éléments (> 40), programmer un envoi rapide
  if (pendingProductImpressions.size > 0 && !useKeepalive) {
    flushTimer = setTimeout(() => flushProductImpressions(false), 1200);
  }
}

function bindLifecycleFlushOnce(): void {
  if (lifecycleListenersBound || typeof window === 'undefined') return;
  lifecycleListenersBound = true;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      flushProductImpressions(true);
    }
  });
  window.addEventListener('pagehide', () => {
    flushProductImpressions(true);
  });
}

export function enqueueProductImpression(productId: string): void {
  const cleanId = String(productId || '').trim();
  if (!cleanId) return;
  if (sentProductImpressions.has(cleanId)) return;
  sentProductImpressions.add(cleanId);
  pendingProductImpressions.add(cleanId);
  bindLifecycleFlushOnce();

  if (pendingProductImpressions.size >= 15) {
    flushProductImpressions(false);
    return;
  }
  if (!flushTimer) {
    flushTimer = setTimeout(() => flushProductImpressions(false), 2400);
  }
}
