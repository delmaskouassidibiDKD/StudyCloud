import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Camera, Download, Loader2, Mic, RefreshCw, X } from 'lucide-react';
import { getWorkerApiUrl } from '../services/api';
import { ClipChatLogo } from './ClipChatLogo';

export interface MiniAppBridgeCallbacks {
  onClose?: () => void;
  onUnreadChange?: (count: number) => void;
  onConversationsCountChange?: (count: number) => void;
  onToast?: (msg: string) => void;
  onOpenCredits?: () => void;
  onToggleCartItem?: (productId: string, productTitle?: string) => void;
  onFollowedUpdated?: (ids: string[]) => void;
  onSelectProduct?: (product: any) => void;
}

interface StudyCloudMiniAppHostProps extends MiniAppBridgeCallbacks {
  appId: string;
  appName: string;
  appOrigin: string;
  appUrl: string;
  isOpen: boolean;
  prewarm?: boolean;
  embedded?: boolean;
  isSidebarHidden?: boolean;
  initPayload?: Record<string, any>;
  showInstallAction?: boolean;
}

function readStudyCloudLocalSession(): {
  token: string;
  id: string;
  name: string;
  email: string;
  avatar_url: string;
  phone: string;
} | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const token =
      localStorage.getItem('sc_auth_token') ||
      localStorage.getItem('unifolder_auth_token') ||
      localStorage.getItem('auth_token') ||
      '';
    if (!token) return null;

    let cachedUser: Record<string, any> | null = null;
    const rawUser = localStorage.getItem('sc_auth_user');
    if (rawUser) {
      try {
        cachedUser = JSON.parse(rawUser);
      } catch {}
    }

    const id = String(cachedUser?.id || localStorage.getItem('unifolder_user_id') || '');
    if (!id || id === 'default-user') return null;

    return {
      token,
      id,
      name: String(cachedUser?.name || localStorage.getItem('unifolder_user_name') || ''),
      email: String(cachedUser?.email || localStorage.getItem('unifolder_user_email') || ''),
      avatar_url: String(cachedUser?.avatar_url || localStorage.getItem('unifolder_user_avatar') || ''),
      phone: String(cachedUser?.phone || localStorage.getItem('unifolder_user_phone') || ''),
    };
  } catch {
    return null;
  }
}

/**
 * Demande un ticket SSO cryptographique à usage unique (valide 60s) auprès du Worker StudyCloud
 * afin de connecter automatiquement l'utilisateur dans une mini-application externe sans jamais exposer son JWT.
 */
export async function requestStudyCloudSsoTicket(targetApp: string): Promise<string | null> {
  try {
    const token = readStudyCloudLocalSession()?.token || '';
    if (!token) return null;
    const baseUrl = getWorkerApiUrl();
    const res = await fetch(`${baseUrl}/api/auth/sso-ticket`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ targetApp }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.success || !data?.ticket) return null;
    return String(data.ticket);
  } catch {
    return null;
  }
}

/**
 * Ouvre l'application autonome (ex. cliptok.dkd-technologies.com) dans un nouvel onglet
 * avec connexion automatique StudyCloud + bandeau d'installation PWA sur téléphone ou ordinateur.
 */
export async function launchStandaloneMiniAppInstall(appId: string, appOrigin: string): Promise<void> {
  const ticket = await requestStudyCloudSsoTicket(appId);
  const url = new URL(appOrigin);
  url.searchParams.set('install', '1');
  if (ticket) url.searchParams.set('sso', ticket);
  window.open(url.toString(), '_blank', 'noopener');
}

/**
 * Hôte générique réutilisable pour toutes les applications modulaires StudyCloud
 * (ClipTok Business, StudyMarket, et toutes les futures apps du DKD Store).
 */
export const StudyCloudMiniAppHost: React.FC<StudyCloudMiniAppHostProps> = ({
  appId,
  appName,
  appOrigin,
  appUrl,
  isOpen,
  prewarm = false,
  embedded = false,
  isSidebarHidden = false,
  initPayload = {},
  showInstallAction = false,
  onClose,
  onUnreadChange,
  onConversationsCountChange,
  onToast,
  onOpenCredits,
  onToggleCartItem,
  onFollowedUpdated,
  onSelectProduct,
}) => {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const isChildReadyRef = useRef<boolean>(false);
  const isOpenRef = useRef<boolean>(isOpen);
  isOpenRef.current = isOpen;
  const latestInitPayloadRef = useRef<Record<string, any>>(initPayload);
  latestInitPayloadRef.current = initPayload;

  const [isLoading, setIsLoading] = useState(true);
  const [hasEverOpened, setHasEverOpened] = useState<boolean>(isOpen);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [mediaPermPrompt, setMediaPermPrompt] = useState<{
    kind: 'microphone' | 'camera';
    status: 'ask' | 'requesting' | 'denied';
    errorDetail?: string;
  } | null>(null);

  const requestTopLevelMediaPermission = useCallback(
    async (kind: 'microphone' | 'camera') => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setMediaPermPrompt({
          kind,
          status: 'denied',
          errorDetail: 'Votre navigateur ne prend pas en charge cette autorisation sur cette page.',
        });
        return;
      }

      setMediaPermPrompt({ kind, status: 'requesting' });
      try {
        const constraints: MediaStreamConstraints =
          kind === 'camera' ? { video: true, audio: true } : { audio: true };
        const stream = await navigator.mediaDevices.getUserMedia(constraints);
        stream.getTracks().forEach((t) => {
          try {
            t.stop();
          } catch {}
        });
        setMediaPermPrompt(null);
        onToast?.(
          kind === 'camera'
            ? 'Caméra et micro autorisés ! Vous pouvez réessayer.'
            : 'Microphone autorisé ! Appuyez à nouveau sur le micro pour enregistrer votre vocal.'
        );
      } catch (err: any) {
        const name = String(err?.name || '');
        const isDenied =
          name === 'NotAllowedError' ||
          name === 'PermissionDeniedError' ||
          name === 'SecurityError';
        setMediaPermPrompt({
          kind,
          status: 'denied',
          errorDetail: isDenied
            ? 'Le navigateur bloque encore l’accès. Appuyez sur l’icône des paramètres (à gauche de l’adresse du site) → Autorisations → Micro → Autoriser (ou Paramètres du téléphone → Applications → Chrome → Autorisations → Micro).'
            : name === 'NotFoundError' || name === 'DevicesNotFoundError'
            ? 'Aucun microphone détecté sur cet appareil.'
            : 'Impossible d’activer l’accès. Vérifiez qu’aucune autre application n’utilise le micro.',
        });
      }
    },
    [onToast]
  );

  useEffect(() => {
    if (!isOpen) setMediaPermPrompt(null);
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && !hasEverOpened) setHasEverOpened(true);
  }, [isOpen, hasEverOpened]);

  // Pré-chauffage silencieux en arrière-plan (après rendu initial) pour une ouverture en 0 ms dès le 1er clic
  useEffect(() => {
    if (!prewarm || hasEverOpened) return;
    let cancelled = false;
    const activate = () => {
      if (!cancelled) setHasEverOpened(true);
    };

    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    let idleId: number | null = null;
    let timerId: number | null = null;

    if (typeof win.requestIdleCallback === 'function') {
      idleId = win.requestIdleCallback(activate, { timeout: 1400 });
    } else {
      timerId = window.setTimeout(activate, 900);
    }

    return () => {
      cancelled = true;
      if (idleId !== null && typeof win.cancelIdleCallback === 'function') {
        win.cancelIdleCallback(idleId);
      }
      if (timerId !== null) {
        window.clearTimeout(timerId);
      }
    };
  }, [prewarm, hasEverOpened]);

  // En mode intégré DANS StudyCloud : transfert instantané (0ms) de la session active + état isOpen via postMessage
  // strictement verrouillé sur appOrigin (jamais dans l'URL, zéro latence réseau).
  // À l'EXTÉRIEUR de StudyCloud (installation PWA), on utilise le ticket SSO cryptographique à usage unique.
  const sendInitSession = useCallback(() => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    const session = readStudyCloudLocalSession() || undefined;

    try {
      win.postMessage(
        {
          type: 'SC_APP_INIT',
          app: appId,
          isOpen: isOpenRef.current,
          hasSession: Boolean(session?.token),
          session,
          ...latestInitPayloadRef.current,
        },
        appOrigin
      );
    } catch {}
  }, [appId, appOrigin]);

  // Écouter le pont sécurisé postMessage depuis l'application distante (origine vérifiée strictement)
  useEffect(() => {
    if (!hasEverOpened) return;

    const onMessage = (event: MessageEvent) => {
      if (event.origin !== appOrigin) return;
      const msg = event.data;
      if (!msg || typeof msg !== 'object' || msg.app !== appId) return;

      switch (msg.type) {
        case 'SC_APP_READY':
          isChildReadyRef.current = true;
          setIsLoading(false);
          sendInitSession();
          break;
        case 'SC_APP_CLOSE':
          onClose?.();
          break;
        case 'SC_APP_UNREAD_COUNT':
          if (typeof msg.count === 'number') onUnreadChange?.(msg.count);
          break;
        case 'SC_APP_CONV_COUNT':
          if (typeof msg.count === 'number') onConversationsCountChange?.(msg.count);
          break;
        case 'SC_APP_TOAST':
          if (msg.message) {
            const text = String(msg.message);
            const lower = text.toLowerCase();
            if (lower.includes('micro') && (lower.includes('autoris') || lower.includes('impossible') || lower.includes('bloqu') || lower.includes('acc'))) {
              setMediaPermPrompt({ kind: 'microphone', status: 'ask' });
              break;
            }
            if ((lower.includes('caméra') || lower.includes('camera')) && (lower.includes('autoris') || lower.includes('refus') || lower.includes('bloqu'))) {
              setMediaPermPrompt({ kind: 'camera', status: 'ask' });
              break;
            }
            onToast?.(text);
          }
          break;
        case 'SC_APP_OPEN_CREDITS':
          if (onOpenCredits) {
            onOpenCredits();
          } else {
            window.dispatchEvent(new Event('studycloud_open_ai_subscriptions'));
          }
          break;
        case 'SC_APP_TOGGLE_CART':
          if (msg.productId) onToggleCartItem?.(String(msg.productId), msg.productTitle);
          break;
        case 'SC_APP_FOLLOWED_UPDATED':
          if (Array.isArray(msg.followedSellerIds)) onFollowedUpdated?.(msg.followedSellerIds);
          break;
        case 'SC_APP_SELECT_PRODUCT':
          if (msg.product) onSelectProduct?.(msg.product);
          break;
        case 'SC_APP_REQUEST_INSTALL':
          launchStandaloneMiniAppInstall(appId, appOrigin);
          break;
        case 'SC_APP_INPUT_FOCUS':
          startKeyboardFrameTrackRef.current?.();
          break;
        default:
          break;
      }
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [
    hasEverOpened,
    appId,
    appOrigin,
    sendInitSession,
    onClose,
    onUnreadChange,
    onConversationsCountChange,
    onToast,
    onOpenCredits,
    onToggleCartItem,
    onFollowedUpdated,
    onSelectProduct,
  ]);

  // Pousser les mises à jour dynamiques (ouverture/fermeture Keep-Alive, cible produit/boutique, panier, abonnements, réponses rapides)
  useEffect(() => {
    if (!hasEverOpened) return;
    sendInitSession();
  }, [hasEverOpened, isOpen, initPayload, sendInitSession]);

  // Suivi 60/120fps du clavier virtuel mobile (interactive-widget=overlays-content) :
  // - L'iframe ne change JAMAIS de taille (fond, en-tête et messages restent 100 % immobiles).
  // - Une sonde CSS native `height: env(keyboard-inset-height, 0px)` + ResizeObserver + boucle rAF
  //   lit la hauteur réelle du clavier à chaque image de l'animation Android/iOS et transmet `liftPx`
  //   en direct (0 ms) à ClipTok pour que SEUL le champ de saisie reste collé au haut du clavier.
  const kbProbeRef = useRef<HTMLDivElement | null>(null);
  const lastSentKbLiftRef = useRef<number>(-1);
  const cachedIframeBottomRef = useRef<number>(0);
  const startKeyboardFrameTrackRef = useRef<(() => void) | null>(null);

  const measureIframeBottom = useCallback(() => {
    const el = iframeRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.bottom > 100) {
      cachedIframeBottomRef.current = rect.bottom;
    }
  }, []);

  const sendKeyboardMetrics = useCallback(
    (explicitVkH?: number, force = false) => {
      if (embedded || typeof window === 'undefined') return;
      const iframeEl = iframeRef.current;
      const win = iframeEl?.contentWindow;
      if (!iframeEl || !win) return;

      if (!isOpenRef.current || window.innerWidth >= 768) {
        if (force || lastSentKbLiftRef.current !== 0) {
          lastSentKbLiftRef.current = 0;
          try {
            win.postMessage({ type: 'SC_APP_KEYBOARD', app: appId, kbH: 0, liftPx: 0 }, appOrigin);
          } catch {}
        }
        return;
      }

      let probeH = 0;
      if (kbProbeRef.current) {
        probeH = Math.round(kbProbeRef.current.offsetHeight || 0);
      }

      let vkH = typeof explicitVkH === 'number' ? Math.round(explicitVkH) : 0;
      if ('virtualKeyboard' in navigator) {
        try {
          vkH = Math.max(vkH, Math.round((navigator as any).virtualKeyboard?.boundingRect?.height || 0));
        } catch {}
      }

      const vv = window.visualViewport;
      const layoutH = window.innerHeight;
      const vvBottom = vv ? (vv.offsetTop || 0) + vv.height : layoutH;
      const maxInsetH = Math.max(probeH, vkH);
      const vkBottom = maxInsetH > 0 ? layoutH - maxInsetH : layoutH;
      const kbTopY = Math.min(vkBottom, vvBottom);
      const rawKbH = Math.max(0, Math.round(layoutH - kbTopY));

      let liftPx = 0;
      if (rawKbH > 20) {
        if (window.scrollY !== 0) {
          try {
            window.scrollTo(0, 0);
          } catch {}
        }
        if (!cachedIframeBottomRef.current) measureIframeBottom();
        const iframeBottom = cachedIframeBottomRef.current || iframeEl.getBoundingClientRect().bottom;
        liftPx = Math.max(0, Math.round(iframeBottom - kbTopY));
      }

      if (force || liftPx !== lastSentKbLiftRef.current) {
        lastSentKbLiftRef.current = liftPx;
        try {
          win.postMessage(
            {
              type: 'SC_APP_KEYBOARD',
              app: appId,
              kbH: rawKbH > 20 ? rawKbH : 0,
              liftPx,
            },
            appOrigin
          );
        } catch {}
      }
    },
    [embedded, appId, appOrigin, measureIframeBottom]
  );

  useEffect(() => {
    if (embedded || !isOpen || typeof window === 'undefined') {
      startKeyboardFrameTrackRef.current = null;
      sendKeyboardMetrics(0, false);
      return;
    }

    let rafId: number | null = null;
    let trackUntil = 0;

    const runFrameLoop = () => {
      sendKeyboardMetrics();
      if (performance.now() < trackUntil) {
        rafId = window.requestAnimationFrame(runFrameLoop);
      } else {
        rafId = null;
      }
    };

    const startFrameTracking = (durationMs = 600) => {
      measureIframeBottom();
      trackUntil = Math.max(trackUntil, performance.now() + durationMs);
      if (rafId === null) {
        rafId = window.requestAnimationFrame(runFrameLoop);
      }
    };

    startKeyboardFrameTrackRef.current = () => startFrameTracking(650);

    const onCustomKb = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      sendKeyboardMetrics(typeof detail?.kbH === 'number' ? detail.kbH : undefined);
      startFrameTracking(420);
    };
    const onVvChange = () => {
      sendKeyboardMetrics();
      startFrameTracking(420);
    };
    const onResize = () => {
      measureIframeBottom();
      sendKeyboardMetrics();
    };
    const onVkGeometry = (e: any) => {
      sendKeyboardMetrics(Math.round(e?.target?.boundingRect?.height || 0));
      startFrameTracking(420);
    };

    let ro: ResizeObserver | null = null;
    if (kbProbeRef.current && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        sendKeyboardMetrics();
      });
      ro.observe(kbProbeRef.current);
    }

    measureIframeBottom();
    sendKeyboardMetrics(undefined, true);
    window.addEventListener('sc-keyboard-change', onCustomKb);
    window.addEventListener('resize', onResize);
    window.visualViewport?.addEventListener('resize', onVvChange);
    window.visualViewport?.addEventListener('scroll', onVvChange);
    if ('virtualKeyboard' in navigator) {
      try {
        (navigator as any).virtualKeyboard.addEventListener('geometrychange', onVkGeometry);
      } catch {}
    }

    return () => {
      startKeyboardFrameTrackRef.current = null;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      ro?.disconnect();
      window.removeEventListener('sc-keyboard-change', onCustomKb);
      window.removeEventListener('resize', onResize);
      window.visualViewport?.removeEventListener('resize', onVvChange);
      window.visualViewport?.removeEventListener('scroll', onVvChange);
      if ('virtualKeyboard' in navigator) {
        try {
          (navigator as any).virtualKeyboard.removeEventListener('geometrychange', onVkGeometry);
        } catch {}
      }
    };
  }, [embedded, isOpen, measureIframeBottom, sendKeyboardMetrics]);

  // Au retour de veille téléphone / changement d'application mobile, resynchroniser silencieusement l'iframe sans la recharger
  useEffect(() => {
    if (!hasEverOpened) return;
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && isChildReadyRef.current) {
        sendInitSession();
        measureIframeBottom();
        sendKeyboardMetrics(undefined, true);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [hasEverOpened, sendInitSession, measureIframeBottom, sendKeyboardMetrics]);

  if (!hasEverOpened) return null;

  // Keep-Alive strict : en mode plein panneau global, utiliser visibility/opacity/z-index (jamais display:none)
  // pour préserver 100 % du layout, de la position de scroll et de la discussion active lors des changements d'onglet (0 ms).
  const containerClass = embedded
    ? `${isOpen ? '' : 'hidden pointer-events-none'} relative w-full h-[calc(100dvh-11.5rem)] min-h-[540px] sm:min-h-[620px] rounded-2xl border border-purple-200 dark:border-[#A855F7]/25 shadow-2xl overflow-hidden bg-[#0B0812]`
    : `fixed top-0 left-0 right-0 bottom-[calc(58px+env(safe-area-inset-bottom,0px))] md:bottom-0 ${
        isSidebarHidden ? 'md:left-0' : 'md:left-64'
      } ${
        isOpen
          ? 'z-[99998] visible opacity-100 pointer-events-auto'
          : '-z-10 invisible opacity-0 pointer-events-none'
      } bg-[#0B0812] overflow-hidden md:transition-[left] md:duration-200`;

  return (
    <div className={containerClass} aria-hidden={!isOpen}>
      {!embedded && (
        <div
          ref={kbProbeRef}
          aria-hidden="true"
          className="fixed bottom-0 left-0 w-px pointer-events-none invisible -z-50 h-[env(keyboard-inset-height,0px)]"
        />
      )}
      {isLoading && isOpen && (
        <div className="absolute inset-0 z-20 bg-[#0B0812] text-white flex flex-col items-center justify-center gap-3 p-6">
          <Loader2 className="w-7 h-7 animate-spin text-[#D946EF]" />
          <p className="text-xs font-bold text-[#C4B5FD]">Ouverture de {appName}…</p>
          <button
            type="button"
            onClick={() => setReloadNonce((n) => n + 1)}
            className="mt-1 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Recharger</span>
          </button>
        </div>
      )}

      {mediaPermPrompt && isOpen && (
        <div className="absolute top-3 left-3 right-3 z-30 flex justify-center pointer-events-none">
          <div className="pointer-events-auto w-full max-w-md rounded-2xl bg-[#161028]/95 border border-[#C084FC]/50 text-white p-3.5 shadow-2xl backdrop-blur-xl animate-fadeIn">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#A855F7] via-[#C026D3] to-[#EC4899] flex items-center justify-center shrink-0 shadow-lg">
                {mediaPermPrompt.kind === 'camera' ? (
                  <Camera className="w-5 h-5 text-white" />
                ) : (
                  <Mic className="w-5 h-5 text-white" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-extrabold text-white">
                    {mediaPermPrompt.kind === 'camera'
                      ? `Autoriser la caméra pour ${appName}`
                      : 'Autoriser le microphone pour les vocaux'}
                  </p>
                  <button
                    type="button"
                    onClick={() => setMediaPermPrompt(null)}
                    className="p-1 rounded-lg text-white/60 hover:text-white hover:bg-white/10 cursor-pointer"
                    aria-label="Fermer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <p className="text-[11px] text-[#DDD6FE] mt-1 leading-relaxed">
                  {mediaPermPrompt.status === 'denied'
                    ? mediaPermPrompt.errorDetail
                    : 'Appuyez sur le bouton ci-dessous pour afficher la demande d’autorisation du téléphone.'}
                </p>
                <div className="flex flex-wrap items-center gap-2 mt-2.5">
                  <button
                    type="button"
                    disabled={mediaPermPrompt.status === 'requesting'}
                    onClick={() => requestTopLevelMediaPermission(mediaPermPrompt.kind)}
                    className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#A855F7] via-[#C026D3] to-[#EC4899] hover:brightness-110 active:scale-95 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-md cursor-pointer disabled:opacity-60"
                  >
                    {mediaPermPrompt.status === 'requesting' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : mediaPermPrompt.kind === 'camera' ? (
                      <Camera className="w-3.5 h-3.5" />
                    ) : (
                      <Mic className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {mediaPermPrompt.status === 'requesting'
                        ? 'Demande en cours…'
                        : mediaPermPrompt.status === 'denied'
                        ? 'Réessayer'
                        : mediaPermPrompt.kind === 'camera'
                        ? 'Autoriser la caméra'
                        : 'Autoriser le micro'}
                    </span>
                  </button>
                  {mediaPermPrompt.status === 'denied' && (
                    <button
                      type="button"
                      onClick={() => launchStandaloneMiniAppInstall(appId, appOrigin)}
                      className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-[#E9D5FF] text-[11px] font-bold cursor-pointer"
                    >
                      Ouvrir {appName} direct
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {showInstallAction && !isLoading && isOpen && (
        <button
          type="button"
          onClick={() => launchStandaloneMiniAppInstall(appId, appOrigin)}
          title={`Installer ${appName} sur votre téléphone ou ordinateur`}
          className="hidden sm:flex absolute bottom-3 left-3 z-20 px-2.5 py-1.5 rounded-xl bg-[#161028]/90 hover:bg-[#22193C] border border-[#C084FC]/40 text-[#E9D5FF] text-[10.5px] font-extrabold items-center gap-1.5 shadow-lg backdrop-blur-md cursor-pointer transition active:scale-95"
        >
          {appId === 'cliptok' ? (
            <ClipChatLogo className="w-4 h-4 rounded-md" />
          ) : (
            <Download className="w-3.5 h-3.5 text-[#E879F9]" />
          )}
          <span>Installer {appName}</span>
        </button>
      )}

      <iframe
        key={`${appUrl}-${reloadNonce}`}
        ref={iframeRef}
        src={appUrl}
        title={appName}
        tabIndex={isOpen ? 0 : -1}
        onLoad={() => {
          setIsLoading(false);
          sendInitSession();
        }}
        allow="camera *; microphone *; clipboard-write *; clipboard-read *; web-share *; autoplay *; fullscreen *; geolocation *"
        className="w-full h-full border-0 block bg-[#0B0812]"
      />
    </div>
  );
};
