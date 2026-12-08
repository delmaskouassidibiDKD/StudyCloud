import { useEffect, useRef } from 'react';

type BackHandler = () => void;

interface HandlerEntry {
  id: string;
  handler: BackHandler;
}

class BackNavigationManager {
  private stack: HandlerEntry[] = [];
  private isHandlingPopstate = false;
  private programmaticBackCount = 0;
  private suppressPopstateUntil = 0;

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('popstate', this.onPopState);
    }
  }

  /**
   * Ignore brièvement les événements popstate synthétiques déclenchés par le démontage
   * ou le masquage d'une mini-app iframe (ex. ClipChat) lors d'un changement d'onglet StudyCloud.
   */
  public suppressPopstateFor(ms = 450) {
    this.suppressPopstateUntil = Math.max(this.suppressPopstateUntil, Date.now() + ms);
  }

  /**
   * Enregistre une action de retour et pousse un état dans l'historique du navigateur
   * pour que le bouton matériel / virtuel retour d'Android déclenche l'événement popstate.
   */
  public register(id: string, handler: BackHandler): () => void {
    if (typeof window === 'undefined' || typeof id !== 'string' || !id || typeof handler !== 'function') {
      return () => {};
    }

    // Si une entrée avec cet ID existe déjà, mettre à jour le handler sans repousser d'état
    const existingIndex = this.stack.findIndex((e) => e.id === id);
    if (existingIndex !== -1) {
      this.stack[existingIndex].handler = handler;
      return () => this.unregister(id);
    }

    try {
      window.history.pushState({ studyCloudBackId: id, t: Date.now() }, '');
    } catch (e) {
      console.warn('[BackNavigation] pushState error', e);
    }

    this.stack.push({ id, handler });

    return () => {
      this.unregister(id);
    };
  }

  /**
   * Désenregistre lorsqu'un modal ou sous-menu est fermé via l'interface (bouton X, fermeture par clic)
   */
  public unregister(id: string) {
    if (typeof window === 'undefined' || typeof id !== 'string' || !id) return;

    const index = this.stack.findIndex((e) => e.id === id);
    if (index === -1) return;

    this.stack.splice(index, 1);

    // Sécurité anti-éjection : ne JAMAIS appeler window.history.back() si l'état courant
    // de l'historique n'est pas EXACTEMENT l'état StudyCloud poussé pour cet identifiant.
    const currentState = window.history.state as { studyCloudBackId?: string } | null;
    if (!this.isHandlingPopstate && currentState && currentState.studyCloudBackId === id) {
      this.programmaticBackCount++;
      try {
        window.history.back();
      } catch (e) {
        this.programmaticBackCount = Math.max(0, this.programmaticBackCount - 1);
      }
    }
  }

  private onPopState = (_event: PopStateEvent) => {
    if (this.programmaticBackCount > 0) {
      this.programmaticBackCount--;
      return;
    }

    if (Date.now() < this.suppressPopstateUntil) {
      return;
    }

    if (this.stack.length > 0) {
      this.isHandlingPopstate = true;
      try {
        const entry = this.stack.pop();
        if (entry && typeof entry.handler === 'function') {
          entry.handler();
        }
      } catch (err) {
        console.error('[BackNavigation] Erreur dans le handler de retour:', err);
      } finally {
        this.isHandlingPopstate = false;
      }
    }
  };
}

export const backNavigation = new BackNavigationManager();

/**
 * Hook React pour enregistrer automatiquement une action de retour Android
 * dès que `isActive` est vrai.
 */
export function useBackHandler(isActive: boolean, onBack: () => void, id: string) {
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
    const cleanup = backNavigation.register(id, () => {
      if (typeof onBackRef.current === 'function') {
        onBackRef.current();
      }
    });
    return cleanup;
  }, [isActive, id]);
}
