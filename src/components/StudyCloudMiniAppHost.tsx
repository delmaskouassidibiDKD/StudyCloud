import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Download, Loader2, RefreshCw } from 'lucide-react';
import { getWorkerApiUrl } from '../services/api';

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
          if (msg.message) onToast?.(String(msg.message));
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

  // Suivi temps réel du clavier virtuel mobile (interactive-widget=overlays-content) :
  // L'iframe cross-origin ne voit pas le clavier du parent ; en ajustant dynamiquement la hauteur
  // du conteneur à la zone visible exacte (visualViewport / virtualKeyboard), la barre de saisie
  // ClipTok remonte de façon fluide et se positionne proprement juste au-dessus du clavier.
  const [mobileKbViewport, setMobileKbViewport] = useState<{
    open: boolean;
    top: number;
    bottom: number;
  }>({ open: false, top: 0, bottom: 0 });

  useEffect(() => {
    if (embedded || !isOpen || typeof window === 'undefined') {
      setMobileKbViewport((prev) => (prev.open ? { open: false, top: 0, bottom: 0 } : prev));
      return;
    }

    const syncViewport = (explicitVkH?: number) => {
      if (window.innerWidth >= 768) {
        setMobileKbViewport((prev) => (prev.open ? { open: false, top: 0, bottom: 0 } : prev));
        return;
      }

      let vkH = typeof explicitVkH === 'number' ? Math.round(explicitVkH) : 0;
      if (!vkH && 'virtualKeyboard' in navigator) {
        try {
          vkH = Math.round((navigator as any).virtualKeyboard?.boundingRect?.height || 0);
        } catch {}
      }

      const vv = window.visualViewport;
      const layoutH = window.innerHeight;
      const rawVvH = vv?.height ? Math.round(vv.height) : layoutH;
      const vvTop = Math.max(0, Math.round(vv?.offsetTop || 0));
      const vvDiff = Math.max(0, Math.round(layoutH - rawVvH - vvTop));
      const kbH = Math.max(vkH, vvDiff);

      if (kbH > 60) {
        const availableH = Math.max(220, Math.min(rawVvH, layoutH - kbH));
        const bottomPx = Math.max(0, layoutH - vvTop - availableH);
        if (window.scrollY !== 0) {
          try {
            window.scrollTo(0, 0);
          } catch {}
        }
        setMobileKbViewport((prev) =>
          prev.open && prev.top === vvTop && prev.bottom === bottomPx
            ? prev
            : { open: true, top: vvTop, bottom: bottomPx }
        );
      } else {
        setMobileKbViewport((prev) => (prev.open ? { open: false, top: 0, bottom: 0 } : prev));
      }
    };

    const onCustomKb = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      syncViewport(typeof detail?.kbH === 'number' ? detail.kbH : undefined);
    };
    const onVvChange = () => syncViewport();
    const onVkGeometry = (e: any) => {
      syncViewport(Math.round(e?.target?.boundingRect?.height || 0));
    };

    syncViewport();
    window.addEventListener('sc-keyboard-change', onCustomKb);
    window.addEventListener('resize', onVvChange);
    window.visualViewport?.addEventListener('resize', onVvChange);
    window.visualViewport?.addEventListener('scroll', onVvChange);
    if ('virtualKeyboard' in navigator) {
      try {
        (navigator as any).virtualKeyboard.addEventListener('geometrychange', onVkGeometry);
      } catch {}
    }

    return () => {
      window.removeEventListener('sc-keyboard-change', onCustomKb);
      window.removeEventListener('resize', onVvChange);
      window.visualViewport?.removeEventListener('resize', onVvChange);
      window.visualViewport?.removeEventListener('scroll', onVvChange);
      if ('virtualKeyboard' in navigator) {
        try {
          (navigator as any).virtualKeyboard.removeEventListener('geometrychange', onVkGeometry);
        } catch {}
      }
    };
  }, [embedded, isOpen]);

  // Au retour de veille téléphone / changement d'application mobile, resynchroniser silencieusement l'iframe sans la recharger
  useEffect(() => {
    if (!hasEverOpened) return;
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && isChildReadyRef.current) {
        sendInitSession();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [hasEverOpened, sendInitSession]);

  if (!hasEverOpened) return null;

  // Keep-Alive strict : en mode plein panneau global, utiliser visibility/opacity/z-index (jamais display:none)
  // pour préserver 100 % du layout, de la position de scroll et de la discussion active lors des changements d'onglet (0 ms).
  const isKeyboardLifted = !embedded && isOpen && mobileKbViewport.open;
  const containerClass = embedded
    ? `${isOpen ? '' : 'hidden pointer-events-none'} relative w-full h-[calc(100dvh-11.5rem)] min-h-[540px] sm:min-h-[620px] rounded-2xl border border-purple-200 dark:border-[#A855F7]/25 shadow-2xl overflow-hidden bg-[#0B0812]`
    : `fixed top-0 left-0 right-0 bottom-[calc(58px+env(safe-area-inset-bottom,0px))] md:bottom-0 ${
        isSidebarHidden ? 'md:left-0' : 'md:left-64'
      } ${
        isOpen
          ? isKeyboardLifted
            ? 'z-[100001] visible opacity-100 pointer-events-auto'
            : 'z-[99998] visible opacity-100 pointer-events-auto'
          : '-z-10 invisible opacity-0 pointer-events-none'
      } bg-[#0B0812] overflow-hidden transition-[left,bottom] duration-150 ease-out`;

  const containerStyle: React.CSSProperties | undefined = isKeyboardLifted
    ? {
        top: `${mobileKbViewport.top}px`,
        bottom: `${mobileKbViewport.bottom}px`,
      }
    : undefined;

  return (
    <div className={containerClass} style={containerStyle} aria-hidden={!isOpen}>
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

      {showInstallAction && !isLoading && isOpen && (
        <button
          type="button"
          onClick={() => launchStandaloneMiniAppInstall(appId, appOrigin)}
          title={`Installer ${appName} sur votre téléphone ou ordinateur`}
          className="hidden sm:flex absolute bottom-3 left-3 z-20 px-2.5 py-1.5 rounded-xl bg-[#161028]/90 hover:bg-[#22193C] border border-[#C084FC]/40 text-[#E9D5FF] text-[10.5px] font-extrabold items-center gap-1.5 shadow-lg backdrop-blur-md cursor-pointer transition active:scale-95"
        >
          <Download className="w-3.5 h-3.5 text-[#E879F9]" />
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
        allow={`camera ${appOrigin}; microphone ${appOrigin}; clipboard-write ${appOrigin}; clipboard-read ${appOrigin}; web-share ${appOrigin}; autoplay ${appOrigin}; fullscreen ${appOrigin}; geolocation ${appOrigin}`}
        className="w-full h-full border-0 block bg-[#0B0812]"
      />
    </div>
  );
};
