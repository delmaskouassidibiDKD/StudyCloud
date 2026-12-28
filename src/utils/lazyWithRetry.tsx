import React from 'react';

const STALE_CHUNK_RELOAD_KEY = 'sc_lazy_chunk_recover_ts';

function isChunkLoadError(err: any): boolean {
  const msg = String(err?.message || err || '').toLowerCase();
  return (
    msg.includes('failed to fetch dynamically imported module') ||
    msg.includes('importing a module script failed') ||
    msg.includes('loading chunk') ||
    msg.includes('loading css chunk') ||
    msg.includes('unexpected token') ||
    msg.includes('mime type') ||
    msg.includes('dynamically imported module') ||
    msg.includes('networkerror') ||
    msg.includes('load failed')
  );
}

/**
 * Wrapper résilient autour de React.lazy() :
 * - Retente automatiquement 1 fois en cas de micro-coupure réseau
 * - Si un déploiement vient de changer les hashes JS (404 / HTML renvoyé) et qu'on est en ligne :
 *   notifie AppUpdatePrompt et relance proprement une seule fois au lieu de rester bloqué sur un spinner orange infini
 * - Si hors-ligne sans chunk en cache : laisse LazyViewErrorBoundary afficher un écran propre avec Retour / Réessayer
 */
export function lazyWithRetry<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
  chunkName = 'module'
): React.LazyExoticComponent<T> {
  return React.lazy(async () => {
    try {
      return await factory();
    } catch (firstErr: any) {
      // Micro-retry silencieux (utile lors d'une bascule 4G/Wi-Fi ou d'un SW en cours d'activation)
      if (typeof navigator === 'undefined' || navigator.onLine !== false) {
        await new Promise((r) => setTimeout(r, 350));
        try {
          return await factory();
        } catch (secondErr: any) {
          if (isChunkLoadError(secondErr)) {
            try {
              window.dispatchEvent(
                new CustomEvent('studycloud_chunk_stale', {
                  detail: { chunkName, error: String(secondErr?.message || secondErr) },
                })
              );
            } catch {}

            // Auto-récupération unique (anti-boucle 25s) si le navigateur est bien en ligne
            try {
              const lastTs = Number(sessionStorage.getItem(STALE_CHUNK_RELOAD_KEY) || '0');
              if (Date.now() - lastTs > 25_000 && navigator.onLine !== false) {
                sessionStorage.setItem(STALE_CHUNK_RELOAD_KEY, String(Date.now()));
                const u = new URL(window.location.href);
                u.searchParams.set('_sc_r', String(Date.now()));
                window.location.replace(u.pathname + u.search + u.hash);
                // Garder la promesse en attente pendant la redirection pour éviter un flash d'erreur
                return await new Promise<never>(() => {});
              }
            } catch {}
          }
          throw secondErr;
        }
      }
      throw firstErr;
    }
  });
}

interface LazyViewErrorBoundaryProps {
  children: React.ReactNode;
  onBack?: () => void;
  fallbackTitle?: string;
}

interface LazyViewErrorBoundaryState {
  hasError: boolean;
  isOffline: boolean;
}

export class LazyViewErrorBoundary extends React.Component<
  LazyViewErrorBoundaryProps,
  LazyViewErrorBoundaryState
> {
  state: LazyViewErrorBoundaryState = {
    hasError: false,
    isOffline: false,
  };

  static getDerivedStateFromError(): LazyViewErrorBoundaryState {
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    return { hasError: true, isOffline: offline };
  }

  componentDidCatch(error: Error) {
    console.warn('[LazyViewErrorBoundary] Échec de chargement du module:', error?.message || error);
    if (isChunkLoadError(error) && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
      try {
        window.dispatchEvent(
          new CustomEvent('studycloud_chunk_stale', {
            detail: { error: error?.message || 'Chunk load error' },
          })
        );
      } catch {}
    }
  }

  handleRetry = () => {
    this.setState({ hasError: false, isOffline: false });
  };

  handleHardRefresh = async () => {
    try {
      if (typeof navigator !== 'undefined' && navigator.onLine !== false) {
        if ('serviceWorker' in navigator) {
          try {
            const reg = await navigator.serviceWorker.getRegistration();
            if (reg?.waiting) {
              reg.waiting.postMessage({ type: 'SKIP_WAITING' });
            }
            if (navigator.serviceWorker.controller) {
              navigator.serviceWorker.controller.postMessage({ type: 'PURGE_SHELL_CACHE' });
            }
          } catch {}
        }
        if (typeof caches !== 'undefined' && caches.keys) {
          try {
            const names = await caches.keys();
            await Promise.all(
              names.map(async (name) => {
                if (name === 'studycloud-shell-backup') return;
                const c = await caches.open(name);
                await c.delete('/').catch(() => {});
                await c.delete('/index.html').catch(() => {});
              })
            );
          } catch {}
        }
      }
      const u = new URL(window.location.href);
      u.searchParams.set('_sc_r', String(Date.now()));
      window.location.replace(u.pathname + u.search + u.hash);
    } catch {
      window.location.reload();
    }
  };

  render() {
    if (this.state.hasError) {
      const isOffline =
        this.state.isOffline || (typeof navigator !== 'undefined' && navigator.onLine === false);
      return (
        <div className="w-full h-full min-h-[55vh] flex items-center justify-center p-6">
          <div className="max-w-sm w-full rounded-2xl bg-white dark:bg-[#141824] border border-stone-200 dark:border-slate-800 shadow-lg p-6 text-center space-y-3">
            <div className="w-11 h-11 mx-auto rounded-2xl bg-orange-500/15 text-orange-500 flex items-center justify-center font-black text-lg">
              {isOffline ? '⚡' : '↻'}
            </div>
            <h3 className="text-sm font-extrabold text-stone-900 dark:text-white">
              {isOffline
                ? 'Module non encore enregistré hors connexion'
                : this.props.fallbackTitle || 'Actualisation rapide nécessaire'}
            </h3>
            <p className="text-xs text-stone-600 dark:text-slate-400 leading-relaxed">
              {isOffline
                ? "Ouvrez ce menu une fois avec Internet pour qu'il reste disponible sans connexion. Les autres menus déjà en cache restent accessibles."
                : "Une nouvelle version de StudyCloud vient d'être déployée. Appuyez ci-dessous pour charger instantanément ce menu."}
            </p>
            <div className="flex items-center justify-center gap-2 pt-1">
              {this.props.onBack && (
                <button
                  type="button"
                  onClick={() => {
                    this.setState({ hasError: false, isOffline: false });
                    this.props.onBack?.();
                  }}
                  className="px-4 py-2 rounded-xl bg-stone-200 dark:bg-slate-800 text-stone-800 dark:text-slate-200 text-xs font-bold cursor-pointer"
                >
                  Retour
                </button>
              )}
              <button
                type="button"
                onClick={isOffline ? this.handleRetry : this.handleHardRefresh}
                className="px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-extrabold cursor-pointer shadow-sm"
              >
                {isOffline ? 'Réessayer' : 'Actualiser maintenant'}
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
