import { useEffect, useRef, useSyncExternalStore } from 'react';

type BackHandler = () => void;

interface HandlerEntry {
  id: string;
  handler: BackHandler;
  label?: string;
}

export interface BackStackSnapshot {
  depth: number;
  canGoBack: boolean;
  topId: string | null;
  topLabel: string | null;
}

interface StudyCloudHistoryState {
  scSessionId?: string;
  scNavDepth?: number;
  scBackId?: string;
  scArmed?: boolean;
  [key: string]: unknown;
}

/**
 * Détecte de façon fiable les appareils iPhone / iPad (y compris iPadOS desktop UA).
 */
export function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/iPad|iPhone|iPod/i.test(ua)) return true;
  if (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1) return true;
  return false;
}

/**
 * Détecte le mode PWA autonome (installé sur l'écran d'accueil, où Safari iOS masque sa barre < >).
 */
export function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  if (nav.standalone === true) return true;
  try {
    return window.matchMedia('(display-mode: standalone)').matches;
  } catch {
    return false;
  }
}

const IOS_BACK_PILL_STORAGE_KEY = 'studycloud_ios_back_pill_enabled';
const IOS_BACK_PILL_EVENT = 'studycloud_ios_back_pill_changed';

export function isIosBackPillEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = localStorage.getItem(IOS_BACK_PILL_STORAGE_KEY);
    if (raw === '0' || raw === 'false') return false;
  } catch {}
  return true;
}

export function setIosBackPillEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(IOS_BACK_PILL_STORAGE_KEY, enabled ? '1' : '0');
  } catch {}
  try {
    window.dispatchEvent(new CustomEvent(IOS_BACK_PILL_EVENT, { detail: { enabled } }));
  } catch {}
}

export function subscribeIosBackPillPreference(cb: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(IOS_BACK_PILL_EVENT, cb);
  window.addEventListener('storage', cb);
  return () => {
    window.removeEventListener(IOS_BACK_PILL_EVENT, cb);
    window.removeEventListener('storage', cb);
  };
}

class BackNavigationManager {
  private readonly sessionId = `sc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  private stack: HandlerEntry[] = [];
  private currentDepth = 0;
  private isHandlingPopstate = false;
  private pendingProgrammaticTargetDepth: number | null = null;
  private programmaticTimer: number | null = null;
  private syncScheduled = false;
  private suppressPopstateUntil = 0;
  private needsUserGestureArming = false;
  private listeners = new Set<() => void>();
  private snapshot: BackStackSnapshot = {
    depth: 0,
    canGoBack: false,
    topId: null,
    topLabel: null,
  };

  constructor() {
    if (typeof window === 'undefined') return;

    // Estampiller l'entrée racine (depth = 0) sans jamais écraser l'URL ni l'état existant
    try {
      const existing =
        window.history.state && typeof window.history.state === 'object'
          ? (window.history.state as Record<string, unknown>)
          : {};
      const baseState: StudyCloudHistoryState = {
        ...existing,
        scSessionId: this.sessionId,
        scNavDepth: 0,
      };
      window.history.replaceState(baseState, '', this.getCurrentUrl());
      this.currentDepth = 0;
    } catch {
      this.currentDepth = 0;
    }

    window.addEventListener('popstate', this.onPopState);

    // Chrome Android (History Manipulation Intervention) peut ignorer une entrée pushState créée
    // sans geste utilisateur (ex. restauration localStorage au démarrage à froid). Dès le 1er geste
    // tactile/clavier, on ré-arme une entrée activée si la pile n'est pas vide.
    const armOnGesture = () => {
      if (!this.needsUserGestureArming || this.stack.length === 0) return;
      this.needsUserGestureArming = false;
      this.ensureHistoryDepthSynced(true);
    };
    window.addEventListener('pointerdown', armOnGesture, { capture: true, passive: true });
    window.addEventListener('touchstart', armOnGesture, { capture: true, passive: true });
    window.addEventListener('keydown', armOnGesture, { capture: true, passive: true });
  }

  private getCurrentUrl(): string {
    try {
      return `${window.location.pathname || '/'}${window.location.search || ''}${window.location.hash || ''}`;
    } catch {
      return '/';
    }
  }

  private hasUserActivation(): boolean {
    try {
      const ua = (navigator as Navigator & { userActivation?: { isActive?: boolean; hasBeenActive?: boolean } })
        .userActivation;
      if (!ua) return true;
      return Boolean(ua.isActive || ua.hasBeenActive);
    } catch {
      return true;
    }
  }

  private emitChange() {
    const top = this.stack.length > 0 ? this.stack[this.stack.length - 1] : null;
    const nextDepth = this.stack.length;
    const nextTopId = top ? top.id : null;
    const nextTopLabel = top?.label || null;
    if (
      this.snapshot.depth === nextDepth &&
      this.snapshot.topId === nextTopId &&
      this.snapshot.topLabel === nextTopLabel
    ) {
      return;
    }
    this.snapshot = {
      depth: nextDepth,
      canGoBack: nextDepth > 0,
      topId: nextTopId,
      topLabel: nextTopLabel,
    };
    this.listeners.forEach((fn) => {
      try {
        fn();
      } catch {}
    });
  }

  public subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  public getSnapshot = (): BackStackSnapshot => this.snapshot;

  /**
   * Met à jour l'URL du navigateur sans jamais écraser les métadonnées d'historique StudyCloud
   * (`scSessionId`, `scNavDepth`). À utiliser partout à la place de `history.replaceState({}, '', url)`.
   */
  public replaceUrl(nextUrl: string) {
    if (typeof window === 'undefined') return;
    try {
      const existing =
        window.history.state && typeof window.history.state === 'object'
          ? (window.history.state as Record<string, unknown>)
          : {};
      const preserved: StudyCloudHistoryState = {
        ...existing,
        scSessionId: this.sessionId,
        scNavDepth: this.currentDepth,
      };
      window.history.replaceState(preserved, '', nextUrl);
    } catch {}
  }

  /**
   * Ignore brièvement les événements popstate synthétiques déclenchés par le démontage
   * ou le masquage d'une mini-app iframe lors d'un changement d'onglet StudyCloud.
   */
  public suppressPopstateFor(ms = 450) {
    this.suppressPopstateUntil = Math.max(this.suppressPopstateUntil, Date.now() + ms);
  }

  /**
   * Déclenche programmatiquement un retour en arrière (utilisé par le bouton `<` iPhone
   * et le geste de glissement bord gauche iOS PWA) afin de rester 100 % synchronisé avec
   * la barre `< >` native de Safari et l'historique du navigateur.
   */
  public goBack(): boolean {
    if (typeof window === 'undefined' || this.stack.length === 0) return false;
    if (this.currentDepth > 0) {
      try {
        window.history.back();
        return true;
      } catch {}
    }
    // Repli direct si la profondeur historique est à 0
    this.isHandlingPopstate = true;
    try {
      const entry = this.stack.pop();
      if (entry && typeof entry.handler === 'function') {
        entry.handler();
      }
      return true;
    } catch (err) {
      console.error('[BackNavigation] Erreur dans goBack():', err);
      return false;
    } finally {
      this.isHandlingPopstate = false;
      this.emitChange();
      this.scheduleHistorySync();
    }
  }

  private scheduleHistorySync() {
    if (this.syncScheduled || typeof window === 'undefined') return;
    this.syncScheduled = true;
    Promise.resolve().then(() => {
      this.syncScheduled = false;
      this.ensureHistoryDepthSynced(false);
    });
  }

  private ensureHistoryDepthSynced(forceArmPush: boolean) {
    if (typeof window === 'undefined' || this.isHandlingPopstate) return;

    const desiredDepth = this.stack.length;
    const top = desiredDepth > 0 ? this.stack[desiredDepth - 1] : null;
    const curUrl = this.getCurrentUrl();

    // Cas 1 : l'historique du navigateur a PLUS d'entrées que notre pile (fermeture par bouton UI / changement d'onglet)
    if (this.currentDepth > desiredDepth) {
      const delta = desiredDepth - this.currentDepth; // négatif (ex: -1 ou -3)
      if (delta < 0) {
        this.pendingProgrammaticTargetDepth = desiredDepth;
        if (this.programmaticTimer !== null) {
          window.clearTimeout(this.programmaticTimer);
        }
        this.programmaticTimer = window.setTimeout(() => {
          this.pendingProgrammaticTargetDepth = null;
          this.programmaticTimer = null;
          this.currentDepth = desiredDepth;
        }, 350);
        try {
          window.history.go(delta);
        } catch {
          this.pendingProgrammaticTargetDepth = null;
          if (this.programmaticTimer !== null) {
            window.clearTimeout(this.programmaticTimer);
            this.programmaticTimer = null;
          }
          this.currentDepth = desiredDepth;
        }
      }
      return;
    }

    // Cas 2 : l'historique a MOINS d'entrées que notre pile (ou ré-armement suite à un 1er geste sur Android)
    if (this.currentDepth < desiredDepth || (forceArmPush && desiredDepth > 0)) {
      if (!this.hasUserActivation()) {
        this.needsUserGestureArming = true;
      }
      const stepsToPush = Math.max(forceArmPush ? 1 : 0, desiredDepth - this.currentDepth);
      for (let i = 0; i < stepsToPush; i++) {
        const nextDepth = this.currentDepth + 1;
        const targetEntry = this.stack[Math.min(nextDepth - 1, this.stack.length - 1)] || top;
        try {
          window.history.pushState(
            {
              scSessionId: this.sessionId,
              scNavDepth: nextDepth,
              scBackId: targetEntry?.id,
              scArmed: forceArmPush || this.hasUserActivation(),
            } as StudyCloudHistoryState,
            '',
            curUrl
          );
          this.currentDepth = nextDepth;
        } catch {
          break;
        }
      }
      return;
    }

    // Cas 3 : même profondeur (ex. remplacement d'une modale par une autre dans le même cycle React)
    if (desiredDepth > 0 && top) {
      try {
        window.history.replaceState(
          {
            scSessionId: this.sessionId,
            scNavDepth: this.currentDepth,
            scBackId: top.id,
            scArmed: this.hasUserActivation(),
          } as StudyCloudHistoryState,
          '',
          curUrl
        );
      } catch {}
    }
  }

  /**
   * Enregistre une action de retour et pousse une entrée d'historique réelle
   * (active immédiatement le bouton retour Android ET les chevrons natifs `< >` / swipe Safari iOS).
   */
  public register(id: string, handler: BackHandler, label?: string): () => void {
    if (typeof window === 'undefined' || typeof id !== 'string' || !id || typeof handler !== 'function') {
      return () => {};
    }

    const existingIndex = this.stack.findIndex((e) => e.id === id);
    if (existingIndex !== -1) {
      this.stack[existingIndex].handler = handler;
      if (label !== undefined) this.stack[existingIndex].label = label;
      this.emitChange();
      return () => this.unregister(id);
    }

    this.stack.push({ id, handler, label });

    // Pousser immédiatement pendant la fenêtre d'activation utilisateur (tap Android / iOS)
    // si aucune réduction programmatique n'est en cours.
    if (!this.isHandlingPopstate && this.pendingProgrammaticTargetDepth === null) {
      if (this.currentDepth < this.stack.length) {
        if (!this.hasUserActivation()) {
          this.needsUserGestureArming = true;
        }
        try {
          const nextDepth = this.currentDepth + 1;
          window.history.pushState(
            {
              scSessionId: this.sessionId,
              scNavDepth: nextDepth,
              scBackId: id,
              scArmed: this.hasUserActivation(),
            } as StudyCloudHistoryState,
            '',
            this.getCurrentUrl()
          );
          this.currentDepth = nextDepth;
        } catch (e) {
          console.warn('[BackNavigation] pushState error', e);
        }
      } else {
        // Une fermeture simultanée vient de libérer un slot : réutiliser proprement sans pop/push parasite
        this.scheduleHistorySync();
      }
    } else {
      this.scheduleHistorySync();
    }

    this.emitChange();

    return () => {
      this.unregister(id);
    };
  }

  /**
   * Désenregistre lorsqu'un modal ou sous-menu est fermé via l'interface (bouton X, bouton Retour UI, changement d'onglet).
   * Le réalignement de window.history est regroupé en micro-tâche atomique (`history.go(-delta)`)
   * pour empêcher toute course asynchrone ou éjection accidentelle de l'application.
   */
  public unregister(id: string) {
    if (typeof window === 'undefined' || typeof id !== 'string' || !id) return;

    const index = this.stack.findIndex((e) => e.id === id);
    if (index === -1) return;

    this.stack.splice(index, 1);
    this.emitChange();

    if (!this.isHandlingPopstate) {
      this.scheduleHistorySync();
    }
  }

  private onPopState = (event: PopStateEvent) => {
    const state = event.state as StudyCloudHistoryState | null;
    const isOurState = Boolean(
      state && state.scSessionId === this.sessionId && typeof state.scNavDepth === 'number'
    );
    const targetDepth = isOurState ? Math.max(0, Number(state!.scNavDepth)) : 0;

    // 1. Retour programmatique déclenché par notre propre unregister()
    if (this.pendingProgrammaticTargetDepth !== null) {
      this.currentDepth = targetDepth;
      if (targetDepth <= this.pendingProgrammaticTargetDepth) {
        this.pendingProgrammaticTargetDepth = null;
        if (this.programmaticTimer !== null) {
          window.clearTimeout(this.programmaticTimer);
          this.programmaticTimer = null;
        }
      }
      this.emitChange();
      return;
    }

    if (Date.now() < this.suppressPopstateUntil) {
      this.currentDepth = targetDepth;
      return;
    }

    // 2. Bouton « Suivant » (`>`) de Safari / navigateur : ne jamais fermer la vue active
    if (isOurState && targetDepth > this.currentDepth) {
      this.currentDepth = targetDepth;
      if (this.currentDepth > this.stack.length) {
        this.scheduleHistorySync();
      }
      this.emitChange();
      return;
    }

    // 3. Vrai appui Retour utilisateur (Android Retour / Safari `<` / Swipe bord gauche iOS)
    this.currentDepth = targetDepth;

    if (this.stack.length > 0) {
      this.isHandlingPopstate = true;
      try {
        // Dépiler exactement UNE couche à la fois (lecteur -> dossier -> menu -> tableau de bord)
        const entry = this.stack.pop();
        if (entry && typeof entry.handler === 'function') {
          entry.handler();
        }
      } catch (err) {
        console.error('[BackNavigation] Erreur dans le handler de retour:', err);
      } finally {
        this.isHandlingPopstate = false;
        this.emitChange();
        this.scheduleHistorySync();
      }
    }
  };
}

export const backNavigation = new BackNavigationManager();

/**
 * Hook React réactif donnant la profondeur actuelle de la pile de retour StudyCloud.
 */
export function useBackStackState(): BackStackSnapshot {
  return useSyncExternalStore(
    backNavigation.subscribe,
    backNavigation.getSnapshot,
    backNavigation.getSnapshot
  );
}

/**
 * Hook React pour enregistrer automatiquement une action de retour (Android + iPhone/iOS)
 * dès que `isActive` est vrai.
 */
export function useBackHandler(isActive: boolean, onBack: () => void, id: string, label?: string) {
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  useEffect(() => {
    if (
      isActive !== true ||
      typeof onBackRef.current !== 'function' ||
      typeof id !== 'string' ||
      !id ||
      typeof window === 'undefined'
    ) {
      return;
    }
    const cleanup = backNavigation.register(
      id,
      () => {
        if (typeof onBackRef.current === 'function') {
          onBackRef.current();
        }
      },
      label
    );
    return cleanup;
  }, [isActive, id, label]);
}
