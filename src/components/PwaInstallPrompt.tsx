import React, { useState, useEffect } from 'react';
import { Download, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: 'accepted' | 'dismissed';
    platform: string;
  }>;
  prompt(): Promise<void>;
}

declare global {
  interface Window {
    __SC_DEFERRED_INSTALL_PROMPT__?: BeforeInstallPromptEvent | null;
  }
}

const KEY_INSTALLED = 'studycloud_pwa_installed';
const KEY_STAGE_AUTH_DONE = 'sc_pwa_stage_auth_done';
const KEY_STAGE_POST_LOGIN_DONE = 'sc_pwa_stage_post_login_done';

function isRunningStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (window.matchMedia('(display-mode: standalone)').matches) return true;
    if (window.matchMedia('(display-mode: window-controls-overlay)').matches) return true;
    if ((window.navigator as any).standalone === true) return true;
    if (document.referrer && document.referrer.includes('android-app://')) return true;
  } catch {}
  return false;
}

function readFlag(key: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

/**
 * Bannière d'installation PWA StudyCloud :
 * - Affichée UNIQUEMENT en haut de l'écran, en format carré propre.
 * - Déclenche TOUJOURS l'installation automatique native en 1 clic (aucun écran d'étapes manuelles).
 * - Règle stricte des 2 apparitions :
 *   1) À l'accueil d'inscription / connexion (si non installée).
 *   2) Une dernière fois en haut juste après la connexion (si l'utilisateur ne l'a pas encore installée).
 */
export const PwaInstallPrompt: React.FC = () => {
  const { isAuthenticated, needsOnboarding, needsSecuritySetup } = useAuth();

  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(
    () => (typeof window !== 'undefined' ? window.__SC_DEFERRED_INSTALL_PROMPT__ || null : null)
  );
  const [isInstalled, setIsInstalled] = useState<boolean>(() => {
    if (isRunningStandalone()) return true;
    try {
      return localStorage.getItem(KEY_INSTALLED) === 'true' && !window.__SC_DEFERRED_INSTALL_PROMPT__;
    } catch {
      return false;
    }
  });
  const [authStageDone, setAuthStageDone] = useState<boolean>(() => readFlag(KEY_STAGE_AUTH_DONE));
  const [postLoginStageDone, setPostLoginStageDone] = useState<boolean>(() =>
    readFlag(KEY_STAGE_POST_LOGIN_DONE)
  );
  const [updateBannerVisible, setUpdateBannerVisible] = useState<boolean>(false);
  const [installing, setInstalling] = useState<boolean>(false);

  // Étape active :
  // - 'auth' : écran de connexion / inscription
  // - 'post-login' : une fois connecté dans l'application (dernière apparition si non installée)
  // - 'hidden' : pendant onboarding / configuration sécurité (ne pas gêner)
  const activeStage: 'auth' | 'post-login' | 'hidden' = !isAuthenticated
    ? 'auth'
    : needsOnboarding || needsSecuritySetup
      ? 'hidden'
      : 'post-login';

  useEffect(() => {
    const handleUpdateBannerVisibility = (e: Event) => {
      const visible = Boolean((e as CustomEvent)?.detail?.visible);
      setUpdateBannerVisible(visible);
    };

    const handleShowInstallTop = () => {
      if (isRunningStandalone()) return;
      if (window.__SC_DEFERRED_INSTALL_PROMPT__) {
        setDeferredPrompt(window.__SC_DEFERRED_INSTALL_PROMPT__);
        setIsInstalled(false);
      }
    };

    window.addEventListener('studycloud_update_banner_visibility', handleUpdateBannerVisibility);
    window.addEventListener('studycloud_show_install_top', handleShowInstallTop);
    return () => {
      window.removeEventListener('studycloud_update_banner_visibility', handleUpdateBannerVisibility);
      window.removeEventListener('studycloud_show_install_top', handleShowInstallTop);
    };
  }, []);

  useEffect(() => {
    if (isRunningStandalone()) {
      setIsInstalled(true);
      try {
        localStorage.setItem(KEY_INSTALLED, 'true');
      } catch {}
      return;
    }

    if (window.__SC_DEFERRED_INSTALL_PROMPT__) {
      setDeferredPrompt(window.__SC_DEFERRED_INSTALL_PROMPT__);
      setIsInstalled(false);
    }

    const handleReadyFromHead = () => {
      if (window.__SC_DEFERRED_INSTALL_PROMPT__) {
        setDeferredPrompt(window.__SC_DEFERRED_INSTALL_PROMPT__);
        setIsInstalled(false);
      }
    };

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      const promptEvent = e as BeforeInstallPromptEvent;
      window.__SC_DEFERRED_INSTALL_PROMPT__ = promptEvent;
      setDeferredPrompt(promptEvent);
      // Si le navigateur propose à nouveau l'installation, l'app n'est pas installée
      try {
        if (localStorage.getItem(KEY_INSTALLED) === 'true') {
          localStorage.removeItem(KEY_INSTALLED);
        }
      } catch {}
      setIsInstalled(false);
    };

    const handleAppInstalled = () => {
      window.__SC_DEFERRED_INSTALL_PROMPT__ = null;
      setDeferredPrompt(null);
      setIsInstalled(true);
      try {
        localStorage.setItem(KEY_INSTALLED, 'true');
        localStorage.setItem(KEY_STAGE_AUTH_DONE, '1');
        localStorage.setItem(KEY_STAGE_POST_LOGIN_DONE, '1');
      } catch {}
      setAuthStageDone(true);
      setPostLoginStageDone(true);
    };

    window.addEventListener('studycloud_install_prompt_ready', handleReadyFromHead);
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('studycloud_install_prompt_ready', handleReadyFromHead);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const markCurrentStageDone = () => {
    if (activeStage === 'auth') {
      setAuthStageDone(true);
      try {
        localStorage.setItem(KEY_STAGE_AUTH_DONE, '1');
      } catch {}
    } else if (activeStage === 'post-login') {
      setPostLoginStageDone(true);
      try {
        localStorage.setItem(KEY_STAGE_POST_LOGIN_DONE, '1');
      } catch {}
    }
  };

  const handleInstallClick = async () => {
    const promptEvent = deferredPrompt || window.__SC_DEFERRED_INSTALL_PROMPT__;
    if (!promptEvent || installing) return;

    setInstalling(true);
    try {
      await promptEvent.prompt();
      const choiceResult = await promptEvent.userChoice;
      window.__SC_DEFERRED_INSTALL_PROMPT__ = null;
      setDeferredPrompt(null);
      if (choiceResult.outcome === 'accepted') {
        setIsInstalled(true);
        try {
          localStorage.setItem(KEY_INSTALLED, 'true');
          localStorage.setItem(KEY_STAGE_AUTH_DONE, '1');
          localStorage.setItem(KEY_STAGE_POST_LOGIN_DONE, '1');
        } catch {}
        setAuthStageDone(true);
        setPostLoginStageDone(true);
      } else {
        // L'utilisateur a refusé le dialogue natif : marquer cette apparition comme faite
        markCurrentStageDone();
      }
    } catch {
      window.__SC_DEFERRED_INSTALL_PROMPT__ = null;
      setDeferredPrompt(null);
      markCurrentStageDone();
    } finally {
      setInstalling(false);
    }
  };

  const handleDismiss = () => {
    markCurrentStageDone();
  };

  const promptEvent = deferredPrompt || (typeof window !== 'undefined' ? window.__SC_DEFERRED_INSTALL_PROMPT__ : null);

  // Ne s'affiche QUE si l'installation automatique native est prête, non installée,
  // et sur l'une des 2 apparitions autorisées (accueil inscription OU 1re fois après connexion)
  const shouldShowForStage =
    (activeStage === 'auth' && !authStageDone) ||
    (activeStage === 'post-login' && !postLoginStageDone);

  if (isInstalled || !promptEvent || !shouldShowForStage || updateBannerVisible) {
    return null;
  }

  return (
    <div className="pwa-prompt-container-top select-none">
      <div className="relative overflow-hidden rounded-[4px] bg-[#12163b]/95 backdrop-blur-xl border border-white/20 p-3 sm:p-3.5 shadow-2xl text-white">
        <div className="absolute top-0 left-0 right-0 h-[2px] bg-[#EA580C]" />

        <button
          type="button"
          onClick={handleDismiss}
          className="absolute top-2.5 right-2.5 p-1 text-white/55 hover:text-white hover:bg-white/10 rounded-[3px] transition-colors cursor-pointer"
          title="Fermer"
          aria-label="Fermer la bannière d'installation"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-3 pr-6">
          <div className="relative shrink-0 w-11 h-11 rounded-[4px] overflow-hidden border border-white/20 bg-[#090E1A]">
            <img
              src="/icons/icon-192x192.png"
              alt="StudyCloud"
              className="w-full h-full object-cover"
            />
          </div>

          <div className="flex-1 min-w-0">
            <h3 className="text-xs sm:text-sm font-bold text-white tracking-tight truncate">
              Installer StudyCloud
            </h3>
            <p className="text-[11px] text-white/70 leading-snug mt-0.5">
              Ajoutez l’application directement sur votre écran pour un accès instantané.
            </p>
            <div className="flex items-center gap-2 mt-2.5">
              <button
                type="button"
                disabled={installing}
                onClick={handleInstallClick}
                className="flex-1 h-9 px-3 rounded-[4px] bg-[#EA580C] hover:bg-[#D94E07] border border-orange-400/35 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span>{installing ? 'Installation...' : 'Télécharger'}</span>
              </button>
              <button
                type="button"
                onClick={handleDismiss}
                className="h-9 px-3 rounded-[4px] bg-white/[0.08] hover:bg-white/[0.14] border border-white/15 text-white/80 hover:text-white font-semibold text-xs transition-colors cursor-pointer shrink-0"
              >
                Plus tard
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
