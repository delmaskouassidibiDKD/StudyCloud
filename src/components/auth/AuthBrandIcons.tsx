import React, { useEffect, useId, useState } from 'react';
import { ShieldAlert, ExternalLink, RefreshCw } from 'lucide-react';

interface BrandIconProps {
  className?: string;
  size?: number;
}

/**
 * Logo officiel Email / Gmail (M multicolore moderne, vectoriel net sur tout écran).
 * Remplace les icônes enveloppes dessinées génériques dans les parcours d'inscription et de vérification.
 */
export const GmailBrandLogo: React.FC<BrandIconProps> = ({ className = '', size = 18 }) => {
  const uid = useId().replace(/:/g, '');
  const leftBarGrad = `gmail-left-${uid}`;
  const leftDiagGrad = `gmail-ldiag-${uid}`;
  const rightDiagGrad = `gmail-rdiag-${uid}`;
  const rightBarGrad = `gmail-right-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={leftBarGrad} x1="8" y1="12" x2="8" y2="39" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FF2A6D" />
          <stop offset="45%" stopColor="#FA1E2E" />
          <stop offset="100%" stopColor="#E6192E" />
        </linearGradient>
        <linearGradient id={leftDiagGrad} x1="6" y1="11" x2="25" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FF3B8D" />
          <stop offset="52%" stopColor="#FF2B2B" />
          <stop offset="100%" stopColor="#F5381D" />
        </linearGradient>
        <linearGradient id={rightDiagGrad} x1="23" y1="30" x2="42" y2="11" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FA381D" />
          <stop offset="52%" stopColor="#FF7A00" />
          <stop offset="100%" stopColor="#FFBF00" />
        </linearGradient>
        <linearGradient id={rightBarGrad} x1="40" y1="12" x2="40" y2="39" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F5B800" />
          <stop offset="32%" stopColor="#00C853" />
          <stop offset="72%" stopColor="#00A878" />
          <stop offset="100%" stopColor="#007BFF" />
        </linearGradient>
      </defs>

      {/* Pilier gauche (rouge-rose) */}
      <path
        d="M5 14.5C5 11.462 7.462 9 10.5 9C11.9 9 13.24 9.53 14.26 10.48L14.5 10.71V38.5C14.5 39.328 13.828 40 13 40H7.5C6.119 40 5 38.881 5 37.5V14.5Z"
        fill={`url(#${leftBarGrad})`}
      />

      {/* Pilier droit (jaune -> vert -> bleu) */}
      <path
        d="M43 14.5C43 11.462 40.538 9 37.5 9C36.1 9 34.76 9.53 33.74 10.48L33.5 10.71V38.5C33.5 39.328 34.172 40 35 40H40.5C41.881 40 43 38.881 43 37.5V14.5Z"
        fill={`url(#${rightBarGrad})`}
      />

      {/* Ombre subtile de pli sous le V gauche */}
      <path d="M5 17.5L14.5 24.8V19.6L5 12.6V17.5Z" fill="#000000" fillOpacity="0.1" />
      {/* Ombre subtile de pli sous le V droit */}
      <path d="M43 17.5L33.5 24.8V19.6L43 12.6V17.5Z" fill="#000000" fillOpacity="0.1" />

      {/* Branche gauche du V */}
      <path
        d="M7.2 10.12C8.92 8.79 11.37 8.9 12.96 10.36L24 20.52V30.15L6.88 16.92C4.76 15.28 4.95 11.87 7.2 10.12Z"
        fill={`url(#${leftDiagGrad})`}
      />

      {/* Branche droite du V */}
      <path
        d="M40.8 10.12C39.08 8.79 36.63 8.9 35.04 10.36L24 20.52V30.15L41.12 16.92C43.24 15.28 43.05 11.87 40.8 10.12Z"
        fill={`url(#${rightDiagGrad})`}
      />
    </svg>
  );
};

/**
 * Logo officiel Google (G 4 couleurs authentiques).
 */
export const GoogleBrandLogo: React.FC<BrandIconProps> = ({ className = '', size = 16 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 18 18"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <path
      d="M17.64 9.205c0-.639-.057-1.252-.164-1.841H9v3.481h4.844a4.14 4.14 0 01-1.796 2.716v2.259h2.908c1.702-1.567 2.684-3.875 2.684-6.615z"
      fill="#4285F4"
    />
    <path
      d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 009 18z"
      fill="#34A853"
    />
    <path
      d="M3.964 10.71A5.41 5.41 0 013.682 9c0-.593.102-1.17.282-1.71V4.958H.957A8.996 8.996 0 000 9c0 1.452.348 2.827.957 4.042l3.007-2.332z"
      fill="#FBBC05"
    />
    <path
      d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 00.957 4.958L3.964 7.29C4.672 5.163 6.656 3.58 9 3.58z"
      fill="#EA4335"
    />
  </svg>
);

/**
 * Fond bleu profond historique de StudyCloud pour tous les écrans d'accueil, connexion et inscription.
 */
export const AUTH_CANVAS_STYLE: React.CSSProperties = {
  backgroundColor: '#0f0c29',
  backgroundImage:
    'linear-gradient(135deg, #0f0c29 0%, #1a1a3e 40%, #24243e 70%, #0f2027 100%)',
};

// Compteur partagé pour maintenir le fond bleu StudyCloud sans jamais relâcher une seule frame entre deux écrans d'authentification
let activeAuthViewportLocks = 0;
let pendingAuthUnlockRaf: number | null = null;
let savedInitialThemeColor: string | null = null;

/**
 * Verrouille la couleur du body & theme-color sur le bleu StudyCloud pendant les écrans d'authentification,
 * ET adapte dynamiquement la fenêtre visible au clavier virtuel sur Android & iPhone (visualViewport + auto-scroll du champ actif).
 */
export function useAuthViewportLock(): void {
  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    const html = document.documentElement;
    if (pendingAuthUnlockRaf !== null) {
      window.cancelAnimationFrame(pendingAuthUnlockRaf);
      pendingAuthUnlockRaf = null;
    }
    activeAuthViewportLocks += 1;
    html.dataset.scAuth = '1';

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (savedInitialThemeColor === null) {
      savedInitialThemeColor = metaTheme?.getAttribute('content') || '#070a13';
    }
    if (metaTheme) {
      metaTheme.setAttribute('content', '#0f0c29');
    }

    const isEditableField = (el: EventTarget | null): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
      if (tag === 'INPUT') {
        const type = ((el as HTMLInputElement).type || 'text').toLowerCase();
        return !['checkbox', 'radio', 'button', 'submit', 'reset', 'hidden', 'file'].includes(type);
      }
      return el.isContentEditable;
    };

    const isMobileLike = () =>
      window.innerWidth < 1024 ||
      'ontouchstart' in window ||
      (navigator.maxTouchPoints || 0) > 0;

    let baseViewportHeight = Math.max(window.innerHeight, window.visualViewport?.height || 0);
    let blurTimer: number | null = null;
    let scrollTimers: number[] = [];

    const clearScrollTimers = () => {
      scrollTimers.forEach((id) => window.clearTimeout(id));
      scrollTimers = [];
    };

    const scrollActiveFieldIntoView = (targetEl?: HTMLElement | null) => {
      const el = targetEl || (document.activeElement as HTMLElement | null);
      if (!el || !isEditableField(el)) return;
      const scroller = el.closest('.sc-auth-viewport') as HTMLElement | null;
      if (!scroller) return;

      const scrollerRect = scroller.getBoundingClientRect();
      const elRect = el.getBoundingClientRect();
      const visibleHeight = scrollerRect.height || window.visualViewport?.height || window.innerHeight;
      if (visibleHeight <= 0) return;

      // Positionne le champ saisi dans le tiers supérieur visible (laisse le label au-dessus et le clavier en dessous)
      const desiredTopOffset = Math.max(72, Math.min(132, Math.round(visibleHeight * 0.28)));
      const currentRelativeTop = elRect.top - scrollerRect.top;
      const currentRelativeBottom = elRect.bottom - scrollerRect.top;

      // Sur mobile ou dès que le champ est masqué / trop bas / trop haut, on remonte proprement
      const needsAdjustment =
        isMobileLike() ||
        currentRelativeBottom > visibleHeight - 64 ||
        currentRelativeTop < 56;

      if (!needsAdjustment) return;

      const delta = currentRelativeTop - desiredTopOffset;
      if (Math.abs(delta) < 8) return;

      const nextTop = Math.max(0, scroller.scrollTop + delta);
      try {
        scroller.scrollTo({ top: nextTop, behavior: 'smooth' });
      } catch {
        scroller.scrollTop = nextTop;
      }
    };

    const syncVisualViewport = () => {
      const vv = window.visualViewport;
      const vvHeight = Math.round(vv?.height || window.innerHeight);
      const vvTop = Math.max(0, Math.round(vv?.offsetTop || 0));

      const activeEditable = isEditableField(document.activeElement);
      if (!activeEditable && vvHeight > baseViewportHeight) {
        baseViewportHeight = vvHeight;
      }

      const kbHeight = Math.max(0, baseViewportHeight - vvHeight);
      html.style.setProperty('--sc-auth-vv-height', `${vvHeight}px`);
      html.style.setProperty('--sc-auth-vv-top', `${vvTop}px`);
      html.style.setProperty('--sc-auth-kb-height', `${kbHeight}px`);

      const kbOpen = isMobileLike() && (activeEditable || kbHeight > 90);
      html.dataset.scAuthKb = kbOpen ? '1' : '0';

      if (vvTop > 0) {
        try {
          window.scrollTo(0, 0);
        } catch {}
      }

      if (activeEditable && isMobileLike()) {
        scrollActiveFieldIntoView();
      }
    };

    const handleFocusIn = (e: FocusEvent) => {
      if (!isEditableField(e.target)) return;
      if (blurTimer !== null) {
        window.clearTimeout(blurTimer);
        blurTimer = null;
      }
      if (isMobileLike()) {
        html.dataset.scAuthKb = '1';
      }
      syncVisualViewport();
      clearScrollTimers();
      // 3 paliers pour couvrir le temps d'animation du clavier sur Android et iPhone (Safari & PWA)
      [70, 210, 400].forEach((delay) => {
        const id = window.setTimeout(() => {
          syncVisualViewport();
          scrollActiveFieldIntoView(e.target as HTMLElement);
        }, delay);
        scrollTimers.push(id);
      });
    };

    const handleFocusOut = (e: FocusEvent) => {
      if (isEditableField(e.relatedTarget)) return;
      if (blurTimer !== null) window.clearTimeout(blurTimer);
      blurTimer = window.setTimeout(() => {
        blurTimer = null;
        if (!isEditableField(document.activeElement)) {
          html.dataset.scAuthKb = '0';
          syncVisualViewport();
        }
      }, 140);
    };

    const handleOrientation = () => {
      window.setTimeout(() => {
        baseViewportHeight = Math.max(window.innerHeight, window.visualViewport?.height || 0);
        syncVisualViewport();
      }, 220);
    };

    syncVisualViewport();
    try {
      window.scrollTo(0, 0);
    } catch {}
    // Couper toute référence window.opener (protection anti-tabnabbing)
    try {
      if (window.opener) window.opener = null;
    } catch {}

    const vv = window.visualViewport;
    vv?.addEventListener('resize', syncVisualViewport);
    vv?.addEventListener('scroll', syncVisualViewport);
    window.addEventListener('resize', syncVisualViewport);
    window.addEventListener('orientationchange', handleOrientation);
    document.addEventListener('focusin', handleFocusIn, true);
    document.addEventListener('focusout', handleFocusOut, true);

    return () => {
      clearScrollTimers();
      if (blurTimer !== null) window.clearTimeout(blurTimer);
      vv?.removeEventListener('resize', syncVisualViewport);
      vv?.removeEventListener('scroll', syncVisualViewport);
      window.removeEventListener('resize', syncVisualViewport);
      window.removeEventListener('orientationchange', handleOrientation);
      document.removeEventListener('focusin', handleFocusIn, true);
      document.removeEventListener('focusout', handleFocusOut, true);

      activeAuthViewportLocks = Math.max(0, activeAuthViewportLocks - 1);
      if (activeAuthViewportLocks === 0) {
        pendingAuthUnlockRaf = window.requestAnimationFrame(() => {
          pendingAuthUnlockRaf = null;
          if (activeAuthViewportLocks === 0) {
            html.style.removeProperty('--sc-auth-vv-height');
            html.style.removeProperty('--sc-auth-vv-top');
            html.style.removeProperty('--sc-auth-kb-height');
            delete html.dataset.scAuthKb;
            delete html.dataset.scAuth;
            if (metaTheme && savedInitialThemeColor) {
              metaTheme.setAttribute('content', savedInitialThemeColor);
            }
            savedInitialThemeColor = null;
          }
        });
      }
    };
  }, []);
}

const OFFICIAL_STUDYCLOUD_URL = 'https://studycloud.dkd-technologies.com/';

function isOfficialStudyCloudHost(hostname: string): boolean {
  const h = (hostname || '').trim().toLowerCase();
  if (!h) return true;
  if (
    h === 'studycloud.dkd-technologies.com' ||
    h === 'www.studycloud.dkd-technologies.com' ||
    h.endsWith('.dkd-technologies.com') ||
    h === 'studycloud.delmaskouassidibi.workers.dev' ||
    h.endsWith('.delmaskouassidibi.workers.dev') ||
    h.endsWith('.studycloud.workers.dev') ||
    h === 'localhost' ||
    h === '127.0.0.1' ||
    h === '::1' ||
    h.startsWith('192.168.') ||
    h.startsWith('10.')
  ) {
    return true;
  }
  return false;
}

function isBenignSystemNode(el: Element): boolean {
  const cls = typeof el.className === 'string' ? el.className : '';
  const id = el.id || '';
  if (
    id === 'root' ||
    id === 'google_translate_element' ||
    id === 'goog-gt-tt' ||
    cls.includes('skiptranslate') ||
    cls.includes('goog-te') ||
    cls.includes('VIpgJd')
  ) {
    return true;
  }
  return false;
}

/**
 * Bouclier actif anti-vitre-transparente (clickjacking), anti-iframe et anti-faux-site
 * monté sur tous les écrans de connexion, d'inscription et de récupération de mot de passe.
 */
export const AuthSecurityShield: React.FC = () => {
  const [blockReason, setBlockReason] = useState<'framed' | 'unofficial_host' | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      if (window.self !== window.top) return 'framed';
    } catch {
      return 'framed';
    }
    if (!isOfficialStudyCloudHost(window.location.hostname)) {
      return 'unofficial_host';
    }
    return null;
  });
  const [overlayWarning, setOverlayWarning] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    try {
      if (window.self !== window.top) {
        setBlockReason('framed');
        return;
      }
    } catch {
      setBlockReason('framed');
      return;
    }
    if (!isOfficialStudyCloudHost(window.location.hostname)) {
      setBlockReason('unofficial_host');
      return;
    }

    const rootEl = document.getElementById('root');

    const scanForeignOverlays = () => {
      const vw = window.innerWidth || 1;
      const vh = window.innerHeight || 1;
      let detected = false;

      Array.from(document.body.children).forEach((child) => {
        if (!(child instanceof HTMLElement)) return;
        if (rootEl && (child === rootEl || rootEl.contains(child))) return;
        if (isBenignSystemNode(child)) return;

        const style = window.getComputedStyle(child);
        if (style.display === 'none' || style.visibility === 'hidden' || style.pointerEvents === 'none') return;
        if (style.position !== 'fixed' && style.position !== 'absolute') return;

        const rect = child.getBoundingClientRect();
        const coversLargeArea = rect.width >= vw * 0.45 && rect.height >= vh * 0.45;
        const opacity = parseFloat(style.opacity || '1');
        const isTransparentLayer =
          opacity <= 0.25 ||
          style.backgroundColor === 'transparent' ||
          style.backgroundColor === 'rgba(0, 0, 0, 0)';
        const zIdx = parseInt(style.zIndex || '0', 10) || 0;

        if (coversLargeArea && (isTransparentLayer || zIdx >= 1000)) {
          child.style.setProperty('pointer-events', 'none', 'important');
          child.style.setProperty('display', 'none', 'important');
          detected = true;
        }
      });

      if (detected) {
        setOverlayWarning(true);
      }
    };

    const checkFocusedFieldObstruction = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement) || !rootEl) return;
      const tag = target.tagName;
      if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') return;
      const rect = target.getBoundingClientRect();
      if (rect.width < 20 || rect.height < 16) return;

      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      if (cx < 0 || cy < 0 || cx > window.innerWidth || cy > window.innerHeight) return;

      try {
        const stack = document.elementsFromPoint(cx, cy);
        const topEl = stack[0];
        if (
          topEl instanceof HTMLElement &&
          topEl !== document.documentElement &&
          topEl !== document.body &&
          !rootEl.contains(topEl) &&
          !isBenignSystemNode(topEl)
        ) {
          const topRect = topEl.getBoundingClientRect();
          if (topRect.width >= 180 && topRect.height >= 120) {
            topEl.style.setProperty('pointer-events', 'none', 'important');
            topEl.style.setProperty('display', 'none', 'important');
            setOverlayWarning(true);
          }
        }
      } catch {}
    };

    scanForeignOverlays();
    const observer = new MutationObserver(() => scanForeignOverlays());
    observer.observe(document.body, { childList: true });

    const onFocusIn = (e: FocusEvent) => checkFocusedFieldObstruction(e.target);
    document.addEventListener('focusin', onFocusIn, true);

    return () => {
      observer.disconnect();
      document.removeEventListener('focusin', onFocusIn, true);
    };
  }, []);

  if (blockReason) {
    return (
      <div
        className="fixed inset-0 z-[2147483640] flex items-center justify-center p-5 text-white"
        style={AUTH_CANVAS_STYLE}
        role="alertdialog"
        aria-modal="true"
      >
        <div className="w-full max-w-md bg-[#12163b] border-2 border-red-400/70 rounded-[4px] p-6 shadow-2xl space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-[4px] bg-red-600/25 border border-red-400/60 flex items-center justify-center shrink-0">
              <ShieldAlert className="w-5 h-5 text-red-300" />
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-red-300">
                Protection de votre compte
              </p>
              <h2 className="text-lg font-bold text-white mt-0.5">
                {blockReason === 'framed'
                  ? 'Affichage non sécurisé bloqué'
                  : 'Adresse non officielle détectée'}
              </h2>
            </div>
          </div>

          <p className="text-xs sm:text-sm text-white/80 leading-relaxed">
            {blockReason === 'framed'
              ? 'Pour protéger votre mot de passe et vos codes personnels, StudyCloud ne peut pas être utilisé dans une fenêtre intégrée par un autre site.'
              : 'Cette page ne correspond pas à l’adresse officielle de StudyCloud. Ne saisissez pas votre mot de passe ici.'}
          </p>

          <a
            href={OFFICIAL_STUDYCLOUD_URL}
            target="_top"
            rel="noopener noreferrer"
            className="w-full h-11 px-5 rounded-[4px] font-bold text-sm text-white bg-[#EA580C] hover:bg-[#D94E07] border border-orange-400/40 flex items-center justify-center gap-2 transition-colors"
          >
            <span>Ouvrir le vrai StudyCloud</span>
            <ExternalLink className="w-4 h-4" />
          </a>
        </div>
      </div>
    );
  }

  if (overlayWarning) {
    return (
      <div className="fixed top-3 left-1/2 -translate-x-1/2 z-[2147483639] w-[calc(100%-1.5rem)] max-w-lg bg-red-950/95 border-2 border-red-400 rounded-[4px] p-3.5 text-white shadow-2xl flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <ShieldAlert className="w-4 h-4 text-red-300 shrink-0 mt-0.5" />
          <p className="text-xs leading-relaxed text-red-100">
            <strong>Protection active :</strong> une couche transparente externe a été détectée et bloquée au-dessus de l’écran. Vérifiez vos extensions ou actualisez la page avant de vous connecter.
          </p>
        </div>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="h-8 px-2.5 rounded-[3px] bg-red-600 hover:bg-red-500 text-white text-[11px] font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer"
        >
          <RefreshCw className="w-3 h-3" />
          <span>Actualiser</span>
        </button>
      </div>
    );
  }

  return null;
};
