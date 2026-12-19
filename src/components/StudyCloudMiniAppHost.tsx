import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Camera, Loader2, Mic, RefreshCw, X } from 'lucide-react';
import { getWorkerApiUrl } from '../services/api';
import { setNativeResizesContentMode } from '../utils/mobileKeyboardManager';
import {
  getUnifiedAuthToken,
  isJwtExpiredOrExpiringSoon,
  refreshStudyCloudSession,
} from '../services/sessionRefresh';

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
    const token = getUnifiedAuthToken();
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
    let token = readStudyCloudLocalSession()?.token || '';
    if (!token || isJwtExpiredOrExpiringSoon(token, 3600)) {
      const refreshed = await refreshStudyCloudSession(true);
      if (refreshed) token = refreshed;
    }
    if (!token) return null;
    const baseUrl = getWorkerApiUrl();
    const callTicket = (activeToken: string) =>
      fetch(`${baseUrl}/api/auth/sso-ticket`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${activeToken}`,
        },
        body: JSON.stringify({ targetApp }),
      });

    let res = await callTicket(token);
    if (res.status === 401) {
      const refreshed = await refreshStudyCloudSession(true);
      if (refreshed) {
        res = await callTicket(refreshed);
      }
    }
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.success || !data?.ticket) return null;
    return String(data.ticket);
  } catch {
    return null;
  }
}

/**
 * Déclenche l'installation directe de l'application autonome (ex. ClipChat Business) :
 * 1. Utilise en priorité l'API native Web Install (`navigator.install`) directement sans quitter StudyCloud.
 * 2. Repli automatique transparent vers le pont d'installation en 1 clic si le navigateur ne supporte pas encore `navigator.install`.
 */
export async function launchStandaloneMiniAppInstall(appId: string, appOrigin: string): Promise<'installed' | 'aborted' | 'fallback'> {
  if (typeof navigator !== 'undefined' && typeof (navigator as any).install === 'function') {
    try {
      await (navigator as any).install({
        manifest: `${appOrigin}/manifest.json`,
        manifestId: `${appOrigin}/`,
      });
      return 'installed';
    } catch (err: any) {
      if (err && (err.name === 'AbortError' || err.name === 'NotAllowedError')) {
        return 'aborted';
      }
    }
  }
  const ticket = await requestStudyCloudSsoTicket(appId);
  const url = new URL(appOrigin);
  url.searchParams.set('autoinstall', '1');
  if (ticket) url.searchParams.set('sso', ticket);
  window.open(url.toString(), '_blank', 'noopener');
  return 'fallback';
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
    if (!isOpen) {
      setMediaPermPrompt(null);
      if (appId === 'cliptok' && typeof window !== 'undefined') {
        (window as any).__cliptokActiveConvId = '';
        try {
          window.dispatchEvent(new CustomEvent('cliptok_active_conv_changed', { detail: { convId: '' } }));
        } catch {}
      }
    }
    return () => {
      if (appId === 'cliptok' && typeof window !== 'undefined') {
        (window as any).__cliptokActiveConvId = '';
      }
    };
  }, [isOpen, appId]);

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

    // Si le jeton local approche de son échéance ou est expiré, déclencher un renouvellement silencieux
    // qui poussera aussitôt le nouveau jeton via l'écouteur studycloud_token_refreshed.
    if (!session?.token || isJwtExpiredOrExpiringSoon(session.token, 24 * 3600)) {
      refreshStudyCloudSession(false).catch(() => {});
    }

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
        case 'SC_APP_ACTIVE_CONV':
          if (appId === 'cliptok' && typeof window !== 'undefined') {
            const activeId = isOpenRef.current ? String(msg.convId || '') : '';
            (window as any).__cliptokActiveConvId = activeId;
            try {
              window.dispatchEvent(new CustomEvent('cliptok_active_conv_changed', { detail: { convId: activeId } }));
            } catch {}
          }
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
        case 'SC_APP_REQUEST_AUTH_REFRESH':
          refreshStudyCloudSession(true).finally(() => {
            sendInitSession();
          });
          break;
        case 'SC_APP_REQUEST_INSTALL':
          launchStandaloneMiniAppInstall(appId, appOrigin).then((status) => {
            if (status === 'installed') {
              try {
                iframeRef.current?.contentWindow?.postMessage(
                  { type: 'SC_APP_INSTALL_DONE', app: appId, installed: true },
                  appOrigin
                );
              } catch {}
            }
          });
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

  // Synchronisation clavier mobile 100 % native (interactive-widget=resizes-content comme WhatsApp) :
  // - Sur Android Chrome : le navigateur redimensionne nativement le viewport au-dessus du clavier
  //   à la montée ET à la descente (même via le bouton Retour / flèche clavier sans blur),
  //   zéro postMessage, zéro décalage, zéro tremblement.
  // - Sur iOS Safari uniquement (où window.innerHeight ne rétrécit pas) : ajustement direct sur visualViewport.
  const hostContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (embedded || !isOpen || typeof window === 'undefined') return;
    if (window.innerWidth >= 768) return;

    setNativeResizesContentMode(true);
    try {
      if (window.scrollY !== 0) window.scrollTo(0, 0);
    } catch {}

    const syncIosVisualViewportFallback = () => {
      const host = hostContainerRef.current;
      if (!host) return;
      const vv = window.visualViewport;
      if (!vv) {
        host.style.height = '';
        host.style.top = '';
        return;
      }
      // Si window.innerHeight a déjà rétréci (Android Chrome resizes-content), vvDrop ≈ 0 → laisser le CSS natif gérer.
      const vvDrop = window.innerHeight - vv.height;
      if (vvDrop > 110) {
        host.style.top = `${Math.max(0, Math.round(vv.offsetTop || 0))}px`;
        host.style.height = `${Math.round(vv.height)}px`;
      } else {
        host.style.top = '';
        host.style.height = '';
      }
    };

    syncIosVisualViewportFallback();
    window.visualViewport?.addEventListener('resize', syncIosVisualViewportFallback);
    window.visualViewport?.addEventListener('scroll', syncIosVisualViewportFallback);

    return () => {
      window.visualViewport?.removeEventListener('resize', syncIosVisualViewportFallback);
      window.visualViewport?.removeEventListener('scroll', syncIosVisualViewportFallback);
      const host = hostContainerRef.current;
      if (host) {
        host.style.top = '';
        host.style.height = '';
      }
      setNativeResizesContentMode(false);
    };
  }, [embedded, isOpen]);

  // Au retour de veille téléphone / changement d'application mobile ou renouvellement du jeton StudyCloud,
  // resynchroniser silencieusement l'iframe sans la recharger
  useEffect(() => {
    if (!hasEverOpened) return;
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && isChildReadyRef.current) {
        sendInitSession();
      }
    };
    const onTokenRefreshed = () => {
      sendInitSession();
    };
    const onStorageChange = (ev: StorageEvent) => {
      if (ev.key === 'sc_auth_token' && ev.newValue) {
        sendInitSession();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('studycloud_token_refreshed', onTokenRefreshed);
    window.addEventListener('storage', onStorageChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('studycloud_token_refreshed', onTokenRefreshed);
      window.removeEventListener('storage', onStorageChange);
    };
  }, [hasEverOpened, sendInitSession]);

  if (!hasEverOpened) return null;

  // Keep-Alive strict : en mode plein panneau global, utiliser visibility/opacity/z-index (jamais display:none)
  // pour préserver 100 % du layout, de la position de scroll et de la discussion active lors des changements d'onglet (0 ms).
  const containerClass = embedded
    ? `${isOpen ? '' : 'hidden pointer-events-none'} relative w-full h-[calc(100dvh-11.5rem)] min-h-[540px] sm:min-h-[620px] rounded-2xl border border-purple-200 dark:border-[#A855F7]/25 shadow-2xl overflow-hidden bg-[#0B0812]`
    : `sc-miniapp-host fixed inset-0 pb-[calc(58px+env(safe-area-inset-bottom,0px))] md:pb-0 ${
        isSidebarHidden ? 'md:left-0' : 'md:left-64'
      } ${
        isOpen
          ? 'z-[99998] visible opacity-100 pointer-events-auto'
          : '-z-10 invisible opacity-0 pointer-events-none'
      } bg-[#0B0812] overflow-hidden md:transition-[left] md:duration-200`;

  return (
    <div ref={hostContainerRef} className={containerClass} aria-hidden={!isOpen}>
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
