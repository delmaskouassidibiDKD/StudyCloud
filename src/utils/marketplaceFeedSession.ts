/**
 * Gestion de la session de recommandation StudyMarket :
 * - Génère une graine (seed) fraîche à chaque ouverture ou rafraîchissement
 * - Conserve la même graine et le même instantané de produits vus (seenIds)
 *   pendant tout le défilement infini (page 1 → 2 → 3) pour éviter les doublons
 * - Enregistre en local les produits affichés (TTL 48h, max 80) afin que
 *   l'ouverture suivante propose de nouveaux produits pertinents.
 */

const SEEN_STORAGE_KEY = 'studycloud_market_seen_v1';
const MAX_STORED_SEEN = 80;
const MAX_SENT_SEEN = 60;
const SEEN_TTL_MS = 48 * 60 * 60 * 1000;

interface SeenEntry {
  id: string;
  ts: number;
}

export interface MarketplaceFeedSession {
  seed: string;
  seenIds: string[];
}

function generateSessionSeed(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${Date.now().toString(36)}-${rand}`;
}

function readStoredSeenEntries(): SeenEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(SEEN_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const cutoff = Date.now() - SEEN_TTL_MS;
    return parsed
      .filter((e: any) => e && typeof e.id === 'string' && e.id.trim() && Number(e.ts) > cutoff)
      .slice(-MAX_STORED_SEEN);
  } catch {
    return [];
  }
}

function writeStoredSeenEntries(entries: SeenEntry[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(SEEN_STORAGE_KEY, JSON.stringify(entries.slice(-MAX_STORED_SEEN)));
  } catch {
    // Ignore storage quota errors
  }
}

export function getRecentSeenProductIds(limit = MAX_SENT_SEEN): string[] {
  const entries = readStoredSeenEntries();
  return entries
    .slice(-limit)
    .reverse()
    .map((e) => e.id);
}

export function markMarketplaceProductsSeen(productIds: string[]): void {
  if (!Array.isArray(productIds) || productIds.length === 0) return;
  const now = Date.now();
  const existing = readStoredSeenEntries();
  const byId = new Map<string, number>();
  for (const item of existing) {
    byId.set(item.id, item.ts);
  }
  for (const rawId of productIds) {
    const id = String(rawId || '').trim();
    if (!id) continue;
    byId.set(id, now);
  }
  const merged: SeenEntry[] = Array.from(byId.entries())
    .map(([id, ts]) => ({ id, ts }))
    .sort((a, b) => a.ts - b.ts)
    .slice(-MAX_STORED_SEEN);
  writeStoredSeenEntries(merged);
}

export function createFreshMarketplaceFeedSession(): MarketplaceFeedSession {
  return {
    seed: generateSessionSeed(),
    seenIds: getRecentSeenProductIds(MAX_SENT_SEEN),
  };
}
