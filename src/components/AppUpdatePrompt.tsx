import React, { useState, useEffect, useRef } from 'react';
import { RefreshCw, Download, X, ShieldAlert } from 'lucide-react';

const SNOOZE_DURATION_MS = 10 * 60 * 1000; // 10 min si "Plus tard" sur la même version (réapparaît immédiatement si une nouvelle version sort ou à la réouverture)

export const AppUpdatePrompt: React.FC = () => {
  const [showUpdate, setShowUpdate] = useState<boolean>(false);
  const [isUpdating, setIsUpdating] = useState<boolean>(false);
  const [isCriticalBlocked, setIsCriticalBlocked] = useState<boolean>(false);
  const [blockedReason, setBlockedReason] = useState<string>('');
  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);
  const reloadingRef = useRef<boolean>(false);
  const userInitiatedUpdateRef = useRef<boolean>(false);
  const latestBuildIdRef = useRef<string>('');

  // Notifier PwaInstallPrompt lorsque la bannière de mise à jour occupe le haut de l'écran
  useEffect(() => {
    try {
      window.dispatchEvent(
        new CustomEvent('studycloud_update_banner_visibility', {
          detail: { visible: showUpdate },
        })
      );
    } catch {}
  }, [showUpdate]);

  // Purge uniquement les caches obsolètes (sans jamais toucher aux données utilisateur ni au cache de secours hors-ligne) puis recharge proprement
  const purgeShellCachesAndReload = async (clearOldAppCaches = false) => {
    if (reloadingRef.current) return;
    reloadingRef.current = true;
    localStorage.removeItem('studycloud_update_pending');
    localStorage.removeItem('studycloud_update_postponed');

    // Permettre à tous les menus actifs (DKD Studio, éditeurs, sous-vues) de sauvegarder leur position exacte avant rechargement
    try {
      sessionStorage.setItem('studycloud_restore_after_update', '1');
      window.dispatchEvent(new CustomEvent('studycloud_before_update_reload'));
    } catch {}

    try {
      if (typeof caches !== 'undefined' && caches.keys && navigator.onLine !== false) {
        const names = await caches.keys();
        if (clearOldAppCaches) {
          await Promise.all(
            names.map((name) => {
              // Préserver le cache de secours hors-ligne (sera mis à jour atomiquement au prochain démarrage)
              if (name === 'studycloud-shell-backup') return Promise.resolve();
              return caches.delete(name).catch(() => {});
            })
          );
        } else {
          await Promise.all(
            names.map(async (name) => {
              if (name === 'studycloud-shell-backup') return;
              try {
                const c = await caches.open(name);
                await c.delete('/');
                await c.delete('/index.html');
              } catch {}
            })
          );
        }
      }
    } catch {}

    try {
      const u = new URL(window.location.href);
      u.searchParams.set('_sc_r', String(Date.now()));
      window.location.replace(u.pathname + u.search + u.hash);
    } catch {
      const sep = window.location.search ? '&' : '?';
      window.location.replace(
        window.location.pathname + window.location.search + sep + '_sc_r=' + Date.now() + (window.location.hash || '')
      );
    }
  };

  const isBuildSnoozed = (buildId: string): boolean => {
    if (!buildId) return false;
    try {
      const raw = sessionStorage.getItem(`sc_update_snooze_${buildId}`);
      if (!raw) return false;
      const ts = Number(raw);
      return Number.isFinite(ts) && Date.now() - ts < SNOOZE_DURATION_MS;
    } catch {
      return false;
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    if (
      import.meta.env.DEV ||
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1' ||
      window.location.hostname.endsWith('.run.app')
    ) {
      return;
    }

    // 1. Déclencheur d'affichage universel (tous les écrans & toutes les mises à jour)
    const triggerUpdatePrompt = (critical = false, reason = '', detectedBuildId = '') => {
      if (detectedBuildId) {
        latestBuildIdRef.current = detectedBuildId;
      }
      const keyId = detectedBuildId || latestBuildIdRef.current || 'sw-waiting';
      if (!critical && isBuildSnoozed(keyId)) {
        return;
      }
      localStorage.setItem('studycloud_update_pending', 'true');
      if (critical) {
        try {
          sessionStorage.removeItem(`sc_update_snooze_${keyId}`);
        } catch {}
        setIsCriticalBlocked(true);
        if (reason) setBlockedReason(reason);
      }
      setShowUpdate(true);
    };

    // 2. Fonction de vérification universelle (fonctionne sur 100% des appareils : Android, iOS Safari, PC)
    const checkForUpdate = (reg?: ServiceWorkerRegistration | null) => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

      // A. Forcer le Service Worker à vérifier si un nouveau build existe
      const activeReg = reg || registrationRef.current;
      if (activeReg && typeof (activeReg as any).update === 'function') {
        try {
          (activeReg as any).update().catch(() => {});
        } catch {}
      }

      // B. Vérification directe via /version.json (80 octets, jamais mis en cache)
      fetch('/version.json?t=' + Date.now(), { cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data?.buildId && typeof __STUDYCLOUD_BUILD_ID__ !== 'undefined') {
            if (data.buildId !== __STUDYCLOUD_BUILD_ID__) {
              console.log('[StudyCloud Update] Nouvelle version détectée :', data.buildId);
              triggerUpdatePrompt(false, '', String(data.buildId));
            } else {
              // L'utilisateur est bien sur la dernière version
              latestBuildIdRef.current = String(data.buildId);
              localStorage.removeItem('studycloud_update_pending');
              localStorage.removeItem('studycloud_update_postponed');
              setShowUpdate(false);
              setIsCriticalBlocked(false);
            }
          }
        })
        .catch(() => {});
    };

    // Vérification initiale immédiate dès l'ouverture
    checkForUpdate();

    // 3. Écouter le changement de contrôleur UNIQUEMENT lorsque l'utilisateur a cliqué "Mettre à jour"
    // (Évite les rechargements surprises pendant le travail tout en garantissant l'actualisation au clic)
    const handleControllerChange = () => {
      if (!userInitiatedUpdateRef.current) {
        return;
      }
      console.log('[StudyCloud Update] Nouveau Service Worker actif, actualisation propre...');
      purgeShellCachesAndReload(false);
    };

    const handleSwMessage = (ev: MessageEvent) => {
      if (ev?.data?.type === 'STALE_CHUNK_DETECTED') {
        triggerUpdatePrompt(
          false,
          "Une nouvelle version de StudyCloud est disponible. Actualisez pour ouvrir tous les menus instantanément.",
          'stale-' + Date.now()
        );
      }
    };

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);
      navigator.serviceWorker.addEventListener('message', handleSwMessage);

      navigator.serviceWorker.ready.then((registration) => {
        registrationRef.current = registration;

        if (navigator.onLine !== false && typeof (registration as any)?.update === 'function') {
          try {
            registration.update().catch(() => {});
          } catch {}
        }

        // Si un nouveau Service Worker attend déjà -> afficher la notification immédiatement !
        if (registration.waiting) {
          triggerUpdatePrompt(false, '', 'sw-waiting');
        }

        // Écouter l'arrivée d'une nouvelle version en temps réel
        registration.addEventListener('updatefound', () => {
          const newWorker = registration.installing;
          if (!newWorker) return;

          newWorker.addEventListener('statechange', () => {
            if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
              console.log('[StudyCloud Update] Nouveau worker prêt en attente, affichage de la notification...');
              triggerUpdatePrompt(false, '', 'sw-installed-' + Date.now());
            }
          });
        });
      }).catch((err) => {
        console.warn('[StudyCloud Update] Erreur Service Worker:', err);
      });
    }

    // 4. Détection sur changement d'onglet, retour sur l'écran, focus, reconnexion & vérification périodique douce (90s)
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        checkForUpdate();
      }
    };
    const handleWindowFocus = () => checkForUpdate();
    const handleOnline = () => checkForUpdate();

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleWindowFocus);
    window.addEventListener('online', handleOnline);

    const periodicCheckId = window.setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine !== false) {
        checkForUpdate();
      }
    }, 90_000);

    // 5. Détection pendant le travail actif (clics / navigation, bridée à 30s)
    let lastWorkInteraction = 0;
    const handleUserWorking = () => {
      const now = Date.now();
      if (now - lastWorkInteraction < 30_000) return;
      lastWorkInteraction = now;
      checkForUpdate();
    };

    window.addEventListener('pointerdown', handleUserWorking, { passive: true });
    window.addEventListener('popstate', handleUserWorking);

    const handleActivityCheck = () => checkForUpdate();
    window.addEventListener('studycloud_check_app_version', handleActivityCheck);

    // 6. Filet de sécurité en cas de chunk obsolète suite à un déploiement récent
    const handlePreloadError = (e: Event) => {
      e.preventDefault();
      console.warn('[StudyCloud Update] Erreur de chunk détectée (nouvelle version déployée).');
      const lastTs = Number(sessionStorage.getItem('sc_preload_recover_ts') || '0');
      if (Date.now() - lastTs > 25_000 && navigator.onLine !== false) {
        sessionStorage.setItem('sc_preload_recover_ts', String(Date.now()));
        purgeShellCachesAndReload(true);
        return;
      }
      triggerUpdatePrompt(false, '', 'preload-stale-' + Date.now());
    };
    const handleChunkStale = () => {
      triggerUpdatePrompt(false, '', 'chunk-stale-' + Date.now());
    };
    window.addEventListener('vite:preloadError', handlePreloadError);
    window.addEventListener('studycloud_chunk_stale', handleChunkStale);

    // 7. Surveillance des actions nécessitant impérativement la mise à jour
    const handleCriticalUpdate = (e: any) => {
      console.warn('[StudyCloud Security Lock] Action nécessitant mise à jour:', e.detail);
      triggerUpdatePrompt(true, e.detail?.message, 'critical-' + Date.now());
    };
    window.addEventListener('studycloud_critical_update_required', handleCriticalUpdate);

    return () => {
      window.clearInterval(periodicCheckId);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
        navigator.serviceWorker.removeEventListener('message', handleSwMessage);
      }
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleWindowFocus);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('pointerdown', handleUserWorking);
      window.removeEventListener('popstate', handleUserWorking);
      window.removeEventListener('studycloud_check_app_version', handleActivityCheck);
      window.removeEventListener('vite:preloadError', handlePreloadError);
      window.removeEventListener('studycloud_chunk_stale', handleChunkStale);
      window.removeEventListener('studycloud_critical_update_required', handleCriticalUpdate);
    };
  }, []);

  const handleUpdate = async () => {
    if (navigator.onLine === false) {
      setIsUpdating(false);
      return;
    }

    setIsUpdating(true);
    userInitiatedUpdateRef.current = true;
    localStorage.removeItem('studycloud_update_pending');
    localStorage.removeItem('studycloud_update_postponed');

    // Sécurité de secours : garantir un rechargement propre en max 2.5s même si le SW tarde
    const fallbackTimer = setTimeout(() => {
      purgeShellCachesAndReload(true);
    }, 2500);

    try {
      // 1. Activer immédiatement le nouveau Service Worker s'il attend (sans supprimer studycloud-shell-backup)
      if ('serviceWorker' in navigator) {
        let reg = registrationRef.current;
        if (!reg) {
          try {
            reg = (await navigator.serviceWorker.getRegistration()) || null;
            registrationRef.current = reg;
          } catch {}
        }

        if (reg) {
          if (reg.waiting) {
            reg.waiting.postMessage({ type: 'SKIP_WAITING' });
            return;
          }
          if (typeof reg.update === 'function') {
            await reg.update().catch(() => {});
          }
          if (reg.waiting) {
            reg.waiting.postMessage({ type: 'SKIP_WAITING' });
            return;
          }
          if (reg.installing) {
            const installing = reg.installing;
            installing.addEventListener('statechange', () => {
              if (installing.state === 'installed') {
                installing.postMessage({ type: 'SKIP_WAITING' });
              }
            });
            return;
          }
        }
      }
    } catch {}

    clearTimeout(fallbackTimer);
    purgeShellCachesAndReload(true);
  };

  const handleDismiss = () => {
    const keyId = latestBuildIdRef.current || 'sw-waiting';
    try {
      sessionStorage.setItem(`sc_update_snooze_${keyId}`, String(Date.now()));
    } catch {}
    setShowUpdate(false);
    setIsCriticalBlocked(false);
  };

  if (!showUpdate) {
    return null;
  }

  // ───────────────────────────────────────────────────────────────────────────
  // CAS 1 : MODAL DE MISE À JOUR NÉCESSAIRE POUR CONTINUER
  // ───────────────────────────────────────────────────────────────────────────
  if (isCriticalBlocked) {
    return (
      <div
        id="studycloud-critical-update-modal"
        className="fixed inset-0 z-[999999] bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-200 pointer-events-auto"
      >
        <div className="relative overflow-hidden rounded-3xl bg-[#141416] border-2 border-orange-500/50 p-6 sm:p-7 max-w-md w-full shadow-[0_25px_70px_rgba(0,0,0,0.9),0_0_35px_rgba(234,88,12,0.3)] text-white text-center">
          {/* Ligne lumineuse supérieure */}
          <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-amber-500 via-orange-500 to-rose-500" />

          {/* Icône de flèche de téléchargement */}
          <div className="mx-auto w-14 h-14 rounded-2xl bg-orange-500/20 border border-orange-500/40 flex items-center justify-center text-orange-400 mb-4 shadow-lg shadow-orange-950/50">
            <Download className="w-8 h-8 text-orange-500 animate-bounce" />
          </div>

          <h3 className="text-lg font-black text-white tracking-wide">
            Mise à jour nécessaire
          </h3>

          <p className="text-xs text-stone-300 mt-2.5 leading-relaxed">
            {blockedReason || "Une mise à jour est nécessaire pour continuer. Veuillez mettre à jour l'application."}
          </p>

          <div className="mt-5 space-y-2.5">
            <button
              type="button"
              id="btn-critical-update-studycloud"
              disabled={isUpdating}
              onClick={handleUpdate}
              className="w-full flex items-center justify-center gap-2.5 py-3 px-5 bg-gradient-to-r from-orange-600 via-amber-600 to-orange-600 hover:from-orange-500 hover:to-amber-500 active:scale-95 text-white font-extrabold text-sm rounded-xl shadow-xl shadow-orange-950/60 transition-all cursor-pointer disabled:opacity-75"
            >
              <RefreshCw className={`w-4 h-4 ${isUpdating ? 'animate-spin' : ''}`} />
              <span>{isUpdating ? 'Mise à jour en cours...' : 'Mettre à jour'}</span>
            </button>

            <p className="text-[11px] text-stone-400">
              L'actualisation ne prend que 2 secondes.
            </p>
          </div>
        </div>
      </div>
    );
  }

  // ───────────────────────────────────────────────────────────────────────────
  // CAS 2 : BANNIÈRE ÉVÉNEMENTIELLE CLASSIQUE EN HAUT DE L'ÉCRAN
  // ───────────────────────────────────────────────────────────────────────────
  return (
    <div
      id="studycloud-update-notification"
      className="fixed top-4 left-1/2 -translate-x-1/2 w-[92%] sm:w-auto sm:min-w-[420px] sm:max-w-lg z-[999999] animate-in fade-in slide-in-from-top-4 duration-300 pointer-events-auto"
    >
      <div className="relative overflow-hidden rounded-2xl bg-[#18181b]/95 backdrop-blur-2xl border border-orange-500/40 p-4 shadow-[0_16px_50px_rgba(0,0,0,0.85),0_0_25px_rgba(234,88,12,0.25)] text-white">
        {/* Ligne lumineuse gradient supérieure */}
        <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-amber-500 via-orange-500 to-rose-500" />

        <div className="flex items-start gap-3.5">
          {/* Bouton / Badge avec flèche de téléchargement orientée vers le bas */}
          <button
            type="button"
            onClick={handleUpdate}
            disabled={isUpdating}
            title="Mettre à jour"
            className="relative p-2.5 rounded-xl bg-gradient-to-br from-orange-500 to-amber-600 hover:from-orange-400 hover:to-amber-500 text-white shadow-lg shadow-orange-500/30 shrink-0 flex items-center justify-center active:scale-95 transition-all cursor-pointer disabled:opacity-75"
          >
            <Download className={`w-5 h-5 text-white ${isUpdating ? 'animate-pulse' : 'animate-bounce'}`} />
            <span className="absolute -top-1 -right-1 flex h-3 w-3">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-3 w-3 bg-amber-500"></span>
            </span>
          </button>

          {/* Contenu textuel */}
          <div className="flex-1 min-w-0 pr-6">
            <h4 className="font-extrabold text-sm text-white tracking-wide flex items-center gap-1.5">
              <span>Mise à jour disponible</span>
            </h4>
            <p className="text-xs text-stone-300 mt-1 leading-relaxed">
              Une nouvelle version de StudyCloud est disponible avec des améliorations.
            </p>

            {/* Boutons d'action */}
            <div className="flex items-center gap-2.5 mt-3">
              <button
                type="button"
                id="btn-update-studycloud"
                disabled={isUpdating}
                onClick={handleUpdate}
                className="flex items-center justify-center gap-2 px-4 py-2 bg-gradient-to-r from-orange-600 via-amber-600 to-orange-600 hover:from-orange-500 hover:to-amber-500 active:scale-95 text-white font-bold text-xs rounded-xl shadow-lg shadow-orange-900/40 transition-all cursor-pointer disabled:opacity-75 disabled:cursor-not-allowed"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isUpdating ? 'animate-spin' : ''}`} />
                <span>{isUpdating ? 'Actualisation...' : 'Mettre à jour'}</span>
              </button>

              <button
                type="button"
                id="btn-dismiss-update-studycloud"
                onClick={handleDismiss}
                className="px-3 py-2 text-stone-400 hover:text-stone-200 hover:bg-stone-800/60 font-semibold text-xs rounded-xl transition-colors cursor-pointer"
              >
                Plus tard
              </button>
            </div>
          </div>

          {/* Bouton de fermeture d'angle */}
          <button
            type="button"
            onClick={handleDismiss}
            className="absolute top-2.5 right-2.5 p-1 text-stone-400 hover:text-stone-200 hover:bg-stone-800/60 rounded-full transition-colors cursor-pointer"
            title="Fermer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
