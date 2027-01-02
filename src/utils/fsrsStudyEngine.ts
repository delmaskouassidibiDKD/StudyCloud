import {
  createEmptyCard,
  fsrs,
  generatorParameters,
  Rating,
  State,
  type Card,
  type Grade,
} from 'ts-fsrs';

export type FsrsGrade = 1 | 2 | 3 | 4;

export interface SerializedFsrsCard {
  due: string;
  stability: number;
  difficulty: number;
  elapsed_days: number;
  scheduled_days: number;
  learning_steps: number;
  reps: number;
  lapses: number;
  state: number;
  last_review?: string;
}

export type FsrsDeckStore = Record<string, SerializedFsrsCard>;

export interface FsrsIntervalPreview {
  1: string;
  2: string;
  3: string;
  4: string;
}

export interface FsrsDeckStats {
  total: number;
  reviewedCount: number;
  dueCount: number;
  dueCardIds: string[];
  masteredCount: number;
  learningCount: number;
  newCount: number;
  avgRetentionPercent: number;
}

const FSRS_ENGINE = fsrs(
  generatorParameters({
    request_retention: 0.9,
    maximum_interval: 365,
    enable_fuzz: false,
    enable_short_term: true,
  })
);

function getUserScopeKey(): string {
  if (typeof window === 'undefined') return 'anon';
  try {
    const uid = window.localStorage.getItem('unifolder_user_id');
    return uid && uid.trim() ? uid.trim().slice(0, 48) : 'anon';
  } catch {
    return 'anon';
  }
}

function buildStorageKey(deckKey: string): string {
  return `studycloud_fsrs_v1_${getUserScopeKey()}_${deckKey}`;
}

export function computeStableDeckKey(prefix: string, items: Array<{ id: string; text?: string }>): string {
  const sig = items
    .slice(0, 14)
    .map((it) => `${it.id}:${String(it.text || '').slice(0, 24)}`)
    .join('|');
  let h = 2166136261;
  for (let i = 0; i < sig.length; i++) {
    h ^= sig.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `${prefix}_${(h >>> 0).toString(36)}`;
}

function serializeCard(card: Card): SerializedFsrsCard {
  return {
    due: card.due instanceof Date ? card.due.toISOString() : new Date(card.due).toISOString(),
    stability: Number(card.stability) || 0,
    difficulty: Number(card.difficulty) || 0,
    elapsed_days: Number((card as any).elapsed_days) || 0,
    scheduled_days: Number(card.scheduled_days) || 0,
    learning_steps: Number((card as any).learning_steps) || 0,
    reps: Number(card.reps) || 0,
    lapses: Number(card.lapses) || 0,
    state: Number(card.state) || 0,
    last_review: card.last_review
      ? card.last_review instanceof Date
        ? card.last_review.toISOString()
        : new Date(card.last_review).toISOString()
      : undefined,
  };
}

function deserializeCard(raw: SerializedFsrsCard | undefined, now: Date): Card {
  if (!raw || typeof raw !== 'object') {
    return createEmptyCard(now);
  }
  const base = createEmptyCard(now);
  return {
    ...base,
    due: raw.due ? new Date(raw.due) : now,
    stability: Number(raw.stability) || 0,
    difficulty: Number(raw.difficulty) || 0,
    scheduled_days: Number(raw.scheduled_days) || 0,
    learning_steps: Number(raw.learning_steps) || 0,
    reps: Number(raw.reps) || 0,
    lapses: Number(raw.lapses) || 0,
    state: (Number(raw.state) as State) ?? State.New,
    last_review: raw.last_review ? new Date(raw.last_review) : undefined,
  } as Card;
}

export function loadFsrsDeckStore(deckKey: string): FsrsDeckStore {
  if (typeof window === 'undefined' || !deckKey) return {};
  try {
    const raw = window.localStorage.getItem(buildStorageKey(deckKey));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as FsrsDeckStore) : {};
  } catch {
    return {};
  }
}

export function saveFsrsDeckStore(deckKey: string, store: FsrsDeckStore): void {
  if (typeof window === 'undefined' || !deckKey) return;
  try {
    window.localStorage.setItem(buildStorageKey(deckKey), JSON.stringify(store));
  } catch {}
}

export function resetFsrsDeck(deckKey: string): void {
  if (typeof window === 'undefined' || !deckKey) return;
  try {
    window.localStorage.removeItem(buildStorageKey(deckKey));
  } catch {}
}

/**
 * Formate en français naturel l'intervalle jusqu'à la prochaine révision calculée par FSRS.
 */
export function formatFsrsIntervalFr(due: Date, now: Date = new Date()): string {
  const diffMs = Math.max(0, due.getTime() - now.getTime());
  const mins = Math.round(diffMs / 60000);
  if (mins <= 1) return '< 1 min';
  if (mins < 60) return `${mins} min`;
  const hours = Math.round(diffMs / 3600000);
  if (hours < 24) return `${hours} h`;
  const days = Math.round(diffMs / 86400000);
  if (days <= 1) return 'Demain';
  if (days < 14) return `${days} j`;
  if (days < 60) return `${Math.round(days / 7)} sem.`;
  if (days < 365) return `${Math.round(days / 30)} mois`;
  return `${Math.round(days / 365)} an`;
}

function gradeToRating(grade: FsrsGrade): Grade {
  switch (grade) {
    case 1:
      return Rating.Again;
    case 2:
      return Rating.Hard;
    case 3:
      return Rating.Good;
    case 4:
      return Rating.Easy;
  }
}

/**
 * Calcule à l'avance les 4 intervalles FSRS (À revoir / Difficile / Bien / Facile)
 * pour les afficher sur les 4 boutons de la carte courante (comme Anki).
 */
export function previewFsrsCardIntervals(
  store: FsrsDeckStore,
  cardId: string,
  now: Date = new Date()
): FsrsIntervalPreview {
  const card = deserializeCard(store[cardId], now);
  const log = FSRS_ENGINE.repeat(card, now);
  return {
    1: formatFsrsIntervalFr(log[Rating.Again].card.due, now),
    2: formatFsrsIntervalFr(log[Rating.Hard].card.due, now),
    3: formatFsrsIntervalFr(log[Rating.Good].card.due, now),
    4: formatFsrsIntervalFr(log[Rating.Easy].card.due, now),
  };
}

/**
 * Enregistre une évaluation FSRS pour une carte ou une question (pure + persistance optionnelle).
 */
export function rateFsrsCardInStore(
  store: FsrsDeckStore,
  cardId: string,
  grade: FsrsGrade,
  now: Date = new Date()
): {
  nextStore: FsrsDeckStore;
  nextCard: SerializedFsrsCard;
  nextIntervalLabel: string;
  isDueSoon: boolean;
} {
  const card = deserializeCard(store[cardId], now);
  const outcome = FSRS_ENGINE.next(card, now, gradeToRating(grade));
  const serialized = serializeCard(outcome.card);
  const nextStore: FsrsDeckStore = { ...store, [cardId]: serialized };
  const diffMs = Math.max(0, outcome.card.due.getTime() - now.getTime());
  return {
    nextStore,
    nextCard: serialized,
    nextIntervalLabel: formatFsrsIntervalFr(outcome.card.due, now),
    isDueSoon: grade === 1 || diffMs < 30 * 60 * 1000,
  };
}

/**
 * Calcule les indicateurs de rétention mémoire FSRS sur un deck ou une série de questions.
 */
export function getFsrsDeckStats(
  store: FsrsDeckStore,
  cardIds: string[],
  now: Date = new Date()
): FsrsDeckStats {
  const dueCardIds: string[] = [];
  let reviewedCount = 0;
  let masteredCount = 0;
  let learningCount = 0;
  let newCount = 0;
  let retentionSum = 0;
  let retentionSamples = 0;

  for (const id of cardIds) {
    const raw = store[id];
    if (!raw || raw.reps <= 0) {
      newCount++;
      dueCardIds.push(id);
      continue;
    }

    reviewedCount++;
    const card = deserializeCard(raw, now);
    const isDue = card.due.getTime() <= now.getTime();

    if (isDue) {
      dueCardIds.push(id);
    }

    if (card.state === State.Review && !isDue && card.scheduled_days >= 1) {
      masteredCount++;
    } else if (card.state === State.Review && card.scheduled_days >= 2) {
      masteredCount++;
    } else {
      learningCount++;
    }

    try {
      const rawR = (FSRS_ENGINE as unknown as {
        retrievability: (c: typeof card, d: Date, format?: boolean) => number | string;
      }).retrievability(card, now, false);
      const r = typeof rawR === 'string' ? parseFloat(rawR) / 100 : rawR;
      if (typeof r === 'number' && Number.isFinite(r)) {
        retentionSum += Math.max(0, Math.min(1, r));
        retentionSamples++;
      }
    } catch {
      // Fallback analytique si une carte ancienne n'a pas encore de stabilité
      if (card.stability > 0) {
        const elapsedDays = card.last_review
          ? Math.max(0, (now.getTime() - card.last_review.getTime()) / 86400000)
          : 0;
        const approx = Math.pow(1 + elapsedDays / (9 * card.stability), -1);
        retentionSum += Math.max(0, Math.min(1, approx));
        retentionSamples++;
      }
    }
  }

  const avgRetentionPercent =
    retentionSamples > 0 ? Math.round((retentionSum / retentionSamples) * 100) : 0;

  return {
    total: cardIds.length,
    reviewedCount,
    dueCount: dueCardIds.length,
    dueCardIds,
    masteredCount,
    learningCount,
    newCount,
    avgRetentionPercent,
  };
}
