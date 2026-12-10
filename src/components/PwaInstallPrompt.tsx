import React, { useState, useEffect, useMemo } from 'react';
import { Download, X, Share, PlusSquare, MoreVertical, MonitorDown, Check, Copy, Smartphone } from 'lucide-react';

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

const DISMISS_COOLDOWN_MS = 24 * 60 * 60 * 1000; // 24h si l'utilisateur clique "Plus tard"

function detectPlatform() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return { isIOS: false, isAndroid: false, isIOSSafari: false, isInAppBrowser: false, isMobile: false };
  }
  const ua = navigator.userAgent || '';
  const isIOS =
    /iphone|ipad|ipod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroid = /android/i.test(ua);
  const isInAppBrowser = /fban|fbav|instagram|whatsapp|tiktok|snapchat|micromessenger|line\//i.test(ua);
  const isIOSSafari = isIOS && /safari/i.test(ua) && !/crios|fxios|opios|edgios/i.test(ua) && !isInAppBrowser;
  const isMobile = isIOS || isAndroid || window.innerWidth < 768;
  return { isIOS, isAndroid, isIOSSafari, isInAppBrowser, isMobile };
}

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

function isDismissedRecently(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (sessionStorage.getItem('studycloud_pwa_dismissed') === 'true') return true;
    const rawTs = localStorage.getItem('studycloud_pwa_dismissed_at');
    if (rawTs) {
      const ts = Number(rawTs);
      if (Number.isFinite(ts) && Date.now() - ts < DISMISS_COOLDOWN_MS) {
        return true;
      }
    }
  } catch {}
  return false;
}

export const PwaInstallPrompt: React.FC = () => {
  const platform = useMemo(() => detectPlatform(), []);
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(
    () => (typeof window !== 'undefined' ? window.__SC_DEFERRED_INSTALL_PROMPT__ || null : null)
  );
  const [isInstalled, setIsInstalled] = useState<boolean>(() => {
    if (isRunningStandalone()) return true;
    try {
      return localStorage.getItem('studycloud_pwa_installed') === 'true';
    } catch {
      return false;
    }
  });
  const [dismissed, setDismissed] = useState<boolean>(() => isDismissedRecently());
  const [readyToShow, setReadyToShow] = useState<boolean>(
    () => typeof window !== 'undefined' && Boolean(window.__SC_DEFERRED_INSTALL_PROMPT__)
  );
  const [positionMode, setPositionMode] = useState<'bottom' | 'top'>('bottom');
  const [updateBannerVisible, setUpdateBannerVisible] = useState<boolean>(false);
  const [installing, setInstalling] = useState(false);
  const [showManualSteps, setShowManualSteps] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);

  useEffect(() => {
    const handleUpdateBannerVisibility = (e: Event) => {
      const visible = Boolean((e as CustomEvent)?.detail?.visible);
      setUpdateBannerVisible(visible);
    };
    const handleShowInstallTop = () => {
      if (isRunningStandalone()) return;
      try {
        if (localStorage.getItem('studycloud_pwa_installed') === 'true' && !window.__SC_DEFERRED_INSTALL_PROMPT__) {
          return;
        }
        sessionStorage.removeItem('studycloud_pwa_dismissed');
        localStorage.removeItem('studycloud_pwa_dismissed_at');
      } catch {}
      setIsInstalled(false);
      setDismissed(false);
      setShowManualSteps(false);
      setPositionMode('top');
      setReadyToShow(true);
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
        localStorage.setItem('studycloud_pwa_installed', 'true');
      } catch {}
      return;
    }

    // Si l'événement natif a déjà été capturé dans index.html avant React
    if (window.__SC_DEFERRED_INSTALL_PROMPT__) {
      setDeferredPrompt(window.__SC_DEFERRED_INSTALL_PROMPT__);
      setReadyToShow(true);
    }

    // Sur première visite (iOS, Android ou Ordinateur), afficher la bannière automatiquement
    // après un court délai même si le navigateur ne déclenche pas beforeinstallprompt (ex: iPhone Safari, Firefox, WebView)
    const showTimer = window.setTimeout(() => {
      setReadyToShow(true);
    }, 900);

    const handleReadyFromHead = () => {
      if (window.__SC_DEFERRED_INSTALL_PROMPT__) {
        setDeferredPrompt(window.__SC_DEFERRED_INSTALL_PROMPT__);
        setReadyToShow(true);
      }
    };

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      const promptEvent = e as BeforeInstallPromptEvent;
      window.__SC_DEFERRED_INSTALL_PROMPT__ = promptEvent;
      setDeferredPrompt(promptEvent);
      setReadyToShow(true);
      // Si l'utilisateur n'a pas encore installé et qu'un prompt natif arrive, effacer le drapeau installé obsolète
      try {
        if (localStorage.getItem('studycloud_pwa_installed') === 'true') {
          localStorage.removeItem('studycloud_pwa_installed');
          setIsInstalled(false);
        }
      } catch {}
    };

    const handleAppInstalled = () => {
      window.__SC_DEFERRED_INSTALL_PROMPT__ = null;
      setIsInstalled(true);
      setDeferredPrompt(null);
      setShowManualSteps(false);
      try {
        localStorage.setItem('studycloud_pwa_installed', 'true');
      } catch {}
    };

    window.addEventListener('studycloud_install_prompt_ready', handleReadyFromHead);
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.clearTimeout(showTimer);
      window.removeEventListener('studycloud_install_prompt_ready', handleReadyFromHead);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const handleInstallClick = async () => {
    const promptEvent = deferredPrompt || window.__SC_DEFERRED_INSTALL_PROMPT__;

    // 1. Installation directe en 1 clic si disponible (Android Chrome/Edge/Samsung & Ordinateur Chrome/Edge)
    if (promptEvent && !installing) {
      setInstalling(true);
      try {
        await promptEvent.prompt();
        const choiceResult = await promptEvent.userChoice;
        window.__SC_DEFERRED_INSTALL_PROMPT__ = null;
        setDeferredPrompt(null);
        if (choiceResult.outcome === 'accepted') {
          setIsInstalled(true);
          try {
            localStorage.setItem('studycloud_pwa_installed', 'true');
          } catch {}
        }
      } catch {
        window.__SC_DEFERRED_INSTALL_PROMPT__ = null;
        setDeferredPrompt(null);
        setShowManualSteps(true);
      } finally {
        setInstalling(false);
      }
      return;
    }

    // 2. iPhone / iPad (iOS) ou navigateur ne supportant pas beforeinstallprompt :
    // afficher les instructions directes adaptées à l'appareil
    setShowManualSteps(true);
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      setLinkCopied(true);
      setTimeout(() => setLinkCopied(false), 2500);
    } catch {}
  };

  const handleDismiss = () => {
    setDismissed(true);
    setShowManualSteps(false);
    try {
      sessionStorage.setItem('studycloud_pwa_dismissed', 'true');
      localStorage.setItem('studycloud_pwa_dismissed_at', String(Date.now()));
    } catch {}
  };

  if (isInstalled || dismissed || !readyToShow || (positionMode === 'top' && updateBannerVisible)) {
    return null;
  }

  const hasDirectNativePrompt = Boolean(deferredPrompt || window.__SC_DEFERRED_INSTALL_PROMPT__);

  return (
    <div className={`${positionMode === 'top' ? 'pwa-prompt-container-top' : 'pwa-prompt-container'} animate-bounceIn select-none`}>
      <div className="relative overflow-hidden rounded-2xl sm:rounded-3xl bg-[#141720]/95 backdrop-blur-2xl border border-blue-500/40 p-3.5 sm:p-4 shadow-[0_16px_50px_rgba(0,0,0,0.85),0_0_30px_rgba(37,99,235,0.35)] text-white">
        <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-orange-500 via-blue-500 to-indigo-500" />

        <button
          type="button"
          onClick={handleDismiss}
          className="absolute top-2.5 right-2.5 p-1 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/80 rounded-full transition-colors cursor-pointer"
          title="Fermer"
          aria-label="Fermer la bannière d'installation"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex items-start gap-3">
          <div className="relative shrink-0 w-12 h-12 sm:w-14 sm:h-14 rounded-2xl overflow-hidden shadow-xl border border-white/15 bg-zinc-900">
            <img
              src="/icons/icon-192x192.png"
              alt="StudyCloud"
              className="w-full h-full object-cover"
            />
          </div>

          <div className="flex-1 min-w-0 pr-3 sm:pr-4">
            <h3 className="text-xs sm:text-sm font-black text-white tracking-tight truncate mb-0.5">
              Télécharger StudyCloud
            </h3>
            <p className="text-[11px] text-zinc-300 leading-snug mb-2.5">
              {platform.isIOS ? (
                <>Installez l'application sur votre <strong>iPhone / iPad</strong> pour un accès direct et rapide.</>
              ) : (
                <>Téléchargez l'application pour l'utiliser <strong>directement et même hors connexion</strong>.</>
              )}
            </p>

            {!showManualSteps ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={installing}
                  onClick={handleInstallClick}
                  className="flex-1 py-2 px-3 rounded-xl bg-gradient-to-r from-blue-600 via-indigo-600 to-blue-500 hover:from-blue-500 hover:to-indigo-500 text-white font-extrabold text-xs flex items-center justify-center gap-1.5 shadow-[0_2px_12px_rgba(37,99,235,0.45)] active:scale-95 transition-all cursor-pointer disabled:opacity-70"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {installing
                      ? 'Téléchargement...'
                      : hasDirectNativePrompt
                        ? "Télécharger l'application"
                        : 'Télécharger'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={handleDismiss}
                  className="py-2 px-3 rounded-xl bg-zinc-800/90 hover:bg-zinc-700/90 text-zinc-300 hover:text-white font-semibold text-xs transition-colors cursor-pointer shrink-0"
                >
                  Plus tard
                </button>
              </div>
            ) : (
              <div className="mt-1 space-y-2 rounded-xl bg-white/[0.06] border border-white/10 p-2.5 text-[11px] text-zinc-200">
                {platform.isIOS ? (
                  <>
                    <div className="font-bold text-blue-300 flex items-center gap-1.5">
                      <Smartphone className="w-3.5 h-3.5 shrink-0" />
                      <span>Installation rapide sur iPhone / iPad :</span>
                    </div>
                    {platform.isInAppBrowser && (
                      <p className="text-[10.5px] text-amber-300 leading-snug">
                        Ouvrez d'abord ce lien dans <strong>Safari</strong> pour installer l'application.
                      </p>
                    )}
                    <ol className="space-y-1.5 text-[11px] leading-snug">
                      <li className="flex items-start gap-1.5">
                        <span className="font-black text-orange-400">1.</span>
                        <span>
                          Appuyez sur le bouton <Share className="inline w-3.5 h-3.5 text-blue-400 -mt-0.5 mx-0.5" /> <strong>Partager</strong>{' '}
                          {platform.isIOSSafari ? 'en bas de Safari' : 'en haut ou en bas du navigateur'}.
                        </span>
                      </li>
                      <li className="flex items-start gap-1.5">
                        <span className="font-black text-orange-400">2.</span>
                        <span>
                          Choisissez <PlusSquare className="inline w-3.5 h-3.5 text-emerald-400 -mt-0.5 mx-0.5" /> <strong>« Sur l'écran d'accueil »</strong> puis appuyez sur <strong>Ajouter</strong>.
                        </span>
                      </li>
                    </ol>
                  </>
                ) : platform.isAndroid ? (
                  <>
                    <div className="font-bold text-blue-300 flex items-center gap-1.5">
                      <Smartphone className="w-3.5 h-3.5 shrink-0" />
                      <span>Installation sur Android :</span>
                    </div>
                    {platform.isInAppBrowser ? (
                      <p className="text-[11px] text-amber-300 leading-snug">
                        Ouvrez ce lien dans <strong>Google Chrome</strong>, puis appuyez sur <strong>Installer l'application</strong>.
                      </p>
                    ) : (
                      <ol className="space-y-1.5 text-[11px] leading-snug">
                        <li className="flex items-start gap-1.5">
                          <span className="font-black text-orange-400">1.</span>
                          <span>
                            Appuyez sur le menu <MoreVertical className="inline w-3.5 h-3.5 text-blue-400 -mt-0.5" /> en haut à droite du navigateur.
                          </span>
                        </li>
                        <li className="flex items-start gap-1.5">
                          <span className="font-black text-orange-400">2.</span>
                          <span>
                            Appuyez sur <strong>« Installer l'application »</strong> ou <strong>« Ajouter à l'écran d'accueil »</strong>.
                          </span>
                        </li>
                      </ol>
                    )}
                  </>
                ) : (
                  <>
                    <div className="font-bold text-blue-300 flex items-center gap-1.5">
                      <MonitorDown className="w-3.5 h-3.5 shrink-0" />
                      <span>Installation sur Ordinateur :</span>
                    </div>
                    <p className="text-[11px] leading-snug">
                      Cliquez sur l'icône <strong>Installer</strong> dans la barre d'adresse en haut à droite (ou ouvrez le menu <MoreVertical className="inline w-3 h-3 text-blue-400 -mt-0.5" /> → <strong>« Installer StudyCloud »</strong>).
                    </p>
                  </>
                )}

                <div className="flex items-center gap-2 pt-1">
                  {platform.isInAppBrowser && (
                    <button
                      type="button"
                      onClick={handleCopyLink}
                      className="flex-1 py-1.5 px-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-bold text-[11px] flex items-center justify-center gap-1 cursor-pointer transition-colors"
                    >
                      {linkCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{linkCopied ? 'Lien copié !' : 'Copier le lien'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleDismiss}
                    className="flex-1 py-1.5 px-2.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-bold text-[11px] cursor-pointer transition-colors"
                  >
                    Compris
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
