import React, { Suspense, useEffect, useState } from 'react';
import { useAuth } from './context/AuthContext';
import { AuthPage } from './components/auth/AuthPage';
import { lazyWithRetry, LazyViewErrorBoundary } from './utils/lazyWithRetry';
import {
  isPressingHost,
  lavaPressingApi,
  PRESSING_PUBLIC_ORIGIN,
} from './services/lavaPressingApi';

const LazyAuthenticatedAppShell = lazyWithRetry(
  () => import('./AuthenticatedAppShell'),
  'StudyCloudAppShell'
);

const LazyLavaPressingClientPortal = lazyWithRetry(
  () =>
    import('./components/lavapressing/LavaPressingClientPortal').then((m) => {
      if (!m || !m.LavaPressingClientPortal) {
        throw new Error('Failed to fetch dynamically imported module: LavaPressingClientPortal');
      }
      return { default: m.LavaPressingClientPortal };
    }),
  'LavaPressingClientPortal'
);

const PRESSING_RESERVED_SEGMENTS = new Set([
  'accueil',
  'tableau-de-bord',
  'mes-pressings',
  'annuaire',
  'pressings',
  'pressing',
  'lava-pressing',
  'espace-pressing',
  'boutique',
  'panier',
  'commandes',
  'messages',
  'notifications',
  'compte',
  'login',
  'register',
  'auth',
  'api',
  'assets',
  'icons',
]);

function safeDecodeSegment(raw: string): string {
  try {
    return decodeURIComponent(raw).trim();
  } catch {
    return '';
  }
}

interface DetectedPressingPortalRoute {
  slug: string;
  activationToken: string;
  previewMode: string;
  previewToken: string;
  ssoHandoffToken: string;
}

function detectLavaPressingPortalRoute(): DetectedPressingPortalRoute | null {
  if (typeof window === 'undefined') return null;
  const onPressingHost = isPressingHost();
  try {
    const pathname = window.location.pathname || '/';
    const params = new URLSearchParams(window.location.search);
    const previewMode = params.get('preview') === 'owner' ? 'owner' : '';
    const previewToken = String(params.get('pt') || '').trim();
    const activationToken = String(params.get('activate') || params.get('pressingActivate') || '').trim();
    const ssoHandoffToken = String(params.get('sc_handoff') || '').trim();

    if (onPressingHost) {
      const mPrefixed = pathname.match(/^\/(?:lava-pressing|espace-pressing|pressings?)\/([^/]+)(?:\/.*)?$/i);
      if (mPrefixed) {
        const seg = safeDecodeSegment(mPrefixed[1]);
        return {
          slug: !seg || PRESSING_RESERVED_SEGMENTS.has(seg.toLowerCase()) ? '' : seg,
          activationToken,
          previewMode,
          previewToken,
          ssoHandoffToken,
        };
      }
      const mRoot = pathname.match(/^\/([^/]+)(?:\/.*)?$/);
      if (mRoot) {
        const seg = safeDecodeSegment(mRoot[1]);
        if (seg && !PRESSING_RESERVED_SEGMENTS.has(seg.toLowerCase())) {
          return {
            slug: seg,
            activationToken,
            previewMode,
            previewToken,
            ssoHandoffToken,
          };
        }
      }
      return {
        slug: String(params.get('pressing') || '').trim(),
        activationToken,
        previewMode,
        previewToken,
        ssoHandoffToken,
      };
    }

    if (/^\/(?:lava-pressing|espace-pressing|pressings?)\/?$/i.test(pathname)) {
      return {
        slug: String(params.get('pressing') || '').trim(),
        activationToken,
        previewMode,
        previewToken,
        ssoHandoffToken,
      };
    }

    const mSlug = pathname.match(/^\/(?:lava-pressing|espace-pressing|pressings?)\/([^/]+)(?:\/.*)?$/i);
    if (mSlug) {
      const seg = safeDecodeSegment(mSlug[1]);
      return !seg || PRESSING_RESERVED_SEGMENTS.has(seg.toLowerCase())
        ? {
            slug: '',
            activationToken,
            previewMode,
            previewToken,
            ssoHandoffToken,
          }
        : {
            slug: seg,
            activationToken,
            previewMode,
            previewToken,
            ssoHandoffToken,
          };
    }

    const querySlug = String(params.get('pressing') || '').trim();
    return querySlug
      ? {
          slug: querySlug,
          activationToken,
          previewMode,
          previewToken,
          ssoHandoffToken,
        }
      : null;
  } catch {
    return onPressingHost
      ? {
          slug: '',
          activationToken: '',
          previewMode: '',
          previewToken: '',
          ssoHandoffToken: '',
        }
      : null;
  }
}

function needsFullAppBeforeAuth(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const pathname = window.location.pathname.toLowerCase();
    const params = new URLSearchParams(window.location.search);
    const hash = window.location.hash || '';

    // Retours OAuth / confirmation email / portails publics / pages légales / Paystack
    if (
      params.has('code') ||
      params.has('ev_ticket') ||
      params.has('verify_token') ||
      params.has('shareImport') ||
      params.has('noteflow_depot') ||
      params.has('noteflow_export') ||
      params.has('legal') ||
      params.has('trxref') ||
      params.has('reference') ||
      hash.startsWith('#share=') ||
      pathname === '/privacy' ||
      pathname === '/confidentialite' ||
      pathname === '/legal' ||
      pathname === '/mentions-legales' ||
      pathname === '/terms' ||
      pathname === '/cgu' ||
      pathname.startsWith('/noteflow-depot/') ||
      pathname.startsWith('/noteflow-export/')
    ) {
      return true;
    }
  } catch {}
  return false;
}

const FullAppLoader: React.FC<{ label?: string }> = ({
  label = 'Chargement de votre espace StudyCloud…',
}) => (
  <div className="min-h-screen w-full flex items-center justify-center bg-[#070a13] text-white">
    <div className="flex flex-col items-center gap-3">
      <div className="w-9 h-9 border-4 border-orange-500 border-t-transparent rounded-full animate-spin" />
      <p className="text-xs font-semibold text-white/80 tracking-wide">{label}</p>
    </div>
  </div>
);

const PressingPortalSkeleton: React.FC = () => (
  <div className="min-h-screen w-full bg-[#F3ECE4] text-[#241C17] flex">
    <aside className="hidden lg:flex w-64 shrink-0 bg-[#211D19] p-4 flex-col gap-3">
      <div className="h-10 rounded-lg lp-shimmer lp-shimmer-dark" />
      <div className="h-9 rounded-lg lp-shimmer lp-shimmer-dark mt-3" />
      <div className="h-9 rounded-lg lp-shimmer lp-shimmer-dark" />
      <div className="h-9 rounded-lg lp-shimmer lp-shimmer-dark" />
      <div className="h-9 rounded-lg lp-shimmer lp-shimmer-dark" />
    </aside>
    <div className="flex-1 p-5 sm:p-8 space-y-5">
      <div className="h-12 rounded-xl lp-shimmer lp-shimmer-cream" />
      <div className="h-52 sm:h-64 rounded-xl lp-shimmer lp-shimmer-cream" />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {[1, 2, 3, 4].map((idx) => (
          <div key={idx} className="h-44 rounded-xl lp-shimmer lp-shimmer-cream" />
        ))}
      </div>
    </div>
  </div>
);

/**
 * Porte d'entrée ultra-légère :
 * - Domaine pressing.dkd-technologies.com ou routes /lava-pressing -> portail client doré autonome.
 * - Visiteur non connecté sur StudyCloud -> affiche immédiatement `AuthPage`.
 * - Retour SSO ?return_to=pressing après connexion StudyCloud -> crée le handoff et redirige vers pressing.dkd-technologies.com.
 */
export function RootEntry() {
  const pressingPortal = detectLavaPressingPortalRoute();
  const { isAuthenticated, isLoading } = useAuth();
  const [redirectingToPressing, setRedirectingToPressing] = useState(false);
  const mustLoadFullApp = isAuthenticated || needsFullAppBeforeAuth();

  useEffect(() => {
    try {
      (window as any).__SC_MARK_APP_MOUNTED__?.();
      const urlParams = new URLSearchParams(window.location.search);

      // Préserver les liens d'invitation / parrainage (?ref=...) sur l'écran d'accueil
      const refParam = urlParams.get('ref') || urlParams.get('referral') || urlParams.get('code_parrainage');
      if (refParam) {
        sessionStorage.setItem('sc_referral_code', refParam.trim());
        localStorage.removeItem('sc_referral_code');
        localStorage.setItem('sc_auth_redirect_mode', 'register');
        window.dispatchEvent(new Event('studycloud_auth_redirect'));
      }

      const authParam = urlParams.get('auth');
      if (authParam === 'register' || authParam === 'login') {
        localStorage.setItem('sc_auth_redirect_mode', authParam);
        window.dispatchEvent(new Event('studycloud_auth_redirect'));
      }

      if (String(urlParams.get('return_to') || '').trim().toLowerCase() === 'pressing' && !isPressingHost()) {
        const slug = String(urlParams.get('slug') || '').trim();
        const activationToken = String(urlParams.get('activate') || '').trim();
        localStorage.setItem(
          'sc_post_auth_return_v2',
          JSON.stringify({
            target: 'pressing',
            path: '/lava-pressing',
            slug,
            activationToken,
            exp: Date.now() + 1200 * 1000,
          })
        );
      }
    } catch {}
  }, []);

  useEffect(() => {
    if (!isAuthenticated || pressingPortal) return;
    let cancelled = false;
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const isReturnQuery = String(urlParams.get('return_to') || '').trim().toLowerCase() === 'pressing';

      let savedReturn: any = null;
      const rawReturn = localStorage.getItem('sc_post_auth_return_v2');
      if (rawReturn) {
        try {
          const parsed = JSON.parse(rawReturn);
          if (parsed && Number(parsed.exp || 0) > Date.now()) {
            savedReturn = parsed;
          }
        } catch {}
      }

      const legacyReturn = sessionStorage.getItem('sc_post_auth_return') || '';
      const shouldReturnToPressing =
        isReturnQuery ||
        savedReturn?.target === 'pressing' ||
        (savedReturn?.path && /^\/(?:lava-pressing|espace-pressing|pressing)/i.test(String(savedReturn.path))) ||
        /^\/(?:lava-pressing|espace-pressing|pressing)/i.test(legacyReturn);

      if (!shouldReturnToPressing) return;

      const slug = String(urlParams.get('slug') || savedReturn?.slug || '').trim();
      const activationToken = String(urlParams.get('activate') || savedReturn?.activationToken || '').trim();
      const host = (window.location.hostname || '').toLowerCase();
      const isDkdDomain = host === 'studycloud.dkd-technologies.com' || host.endsWith('.dkd-technologies.com');

      sessionStorage.removeItem('sc_post_auth_return');
      localStorage.removeItem('sc_post_auth_return_v2');

      if (isDkdDomain) {
        setRedirectingToPressing(true);
        lavaPressingApi
          .createStudyCloudHandoff({
            slug: slug || undefined,
            activation_token: activationToken || undefined,
          })
          .then(() => {
            if (!cancelled) window.location.replace(PRESSING_PUBLIC_ORIGIN);
          })
          .catch(() => {
            if (!cancelled) window.location.replace(PRESSING_PUBLIC_ORIGIN);
          });
      } else {
        if (slug || activationToken) {
          localStorage.setItem(
            'sc_post_auth_return_v2',
            JSON.stringify({
              path: '/lava-pressing',
              slug,
              activationToken,
              exp: Date.now() + 300 * 1000,
            })
          );
        }
        window.location.assign('/lava-pressing');
      }
    } catch {}
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, pressingPortal]);

  if (redirectingToPressing) {
    return <PressingPortalSkeleton />;
  }

  if (pressingPortal) {
    return (
      <LazyViewErrorBoundary fallbackTitle="Actualisation rapide nécessaire">
        <Suspense fallback={<PressingPortalSkeleton />}>
          <LazyLavaPressingClientPortal
            slug={pressingPortal.slug}
            activationToken={pressingPortal.activationToken}
            previewMode={pressingPortal.previewMode}
            previewToken={pressingPortal.previewToken}
            ssoHandoffToken={pressingPortal.ssoHandoffToken}
          />
        </Suspense>
      </LazyViewErrorBoundary>
    );
  }

  if (!mustLoadFullApp && !isLoading) {
    return <AuthPage />;
  }

  if (!mustLoadFullApp && isLoading) {
    return <FullAppLoader />;
  }

  return (
    <LazyViewErrorBoundary fallbackTitle="Actualisation rapide nécessaire">
      <Suspense fallback={<FullAppLoader />}>
        <LazyAuthenticatedAppShell />
      </Suspense>
    </LazyViewErrorBoundary>
  );
}
