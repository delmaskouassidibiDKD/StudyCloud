import React, { Suspense, useEffect } from 'react';
import { useAuth } from './context/AuthContext';
import { AuthPage } from './components/auth/AuthPage';
import { lazyWithRetry } from './utils/lazyWithRetry';

const LazyAuthenticatedAppShell = lazyWithRetry(
  () => import('./AuthenticatedAppShell'),
  'StudyCloudAppShell'
);

const LazyLavaPressingClientPortal = lazyWithRetry(
  () =>
    import('./components/lavapressing/LavaPressingClientPortal').then((m) => ({
      default: m.LavaPressingClientPortal,
    })),
  'LavaPressingClientPortal'
);

function detectLavaPressingPortalRoute(): { slug: string; activationToken: string } | null {
  if (typeof window === 'undefined') return null;
  try {
    const pathname = window.location.pathname || '';
    const params = new URLSearchParams(window.location.search);
    const m = pathname.match(/^\/pressing\/([^/]+)\/?$/i);
    const slug = m ? decodeURIComponent(m[1]).trim() : String(params.get('pressing') || '').trim();
    if (!slug) return null;
    const activationToken = String(params.get('activate') || params.get('pressingActivate') || '').trim();
    return { slug, activationToken };
  } catch {
    return null;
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

const FullAppLoader: React.FC = () => (
  <div className="min-h-screen w-full flex items-center justify-center bg-[#070a13] text-white">
    <div className="flex flex-col items-center gap-3">
      <div className="w-9 h-9 border-4 border-orange-500 border-t-transparent rounded-full animate-spin" />
      <p className="text-xs font-semibold text-white/80 tracking-wide">Chargement de votre espace StudyCloud…</p>
    </div>
  </div>
);

/**
 * Porte d'entrée ultra-légère :
 * - Visiteur non connecté sur la page d'accueil -> affiche immédiatement `AuthPage`
 *   sans télécharger les modules lourds post-connexion (PDF.js, KaTeX, Agents, Classeurs, Audio).
 * - Utilisateur connecté ou URL publique / callback -> charge l'application complète en dynamique.
 */
export function RootEntry() {
  const pressingPortal = detectLavaPressingPortalRoute();
  const { isAuthenticated, isLoading } = useAuth();
  const mustLoadFullApp = isAuthenticated || needsFullAppBeforeAuth();

  useEffect(() => {
    try {
      (window as any).__SC_MARK_APP_MOUNTED__?.();
      // Préserver les liens d'invitation / parrainage (?ref=...) sur l'écran d'accueil
      const urlParams = new URLSearchParams(window.location.search);
      const refParam = urlParams.get('ref') || urlParams.get('referral') || urlParams.get('code_parrainage');
      if (refParam) {
        sessionStorage.setItem('sc_referral_code', refParam.trim());
        localStorage.removeItem('sc_referral_code');
        localStorage.setItem('sc_auth_redirect_mode', 'register');
        window.dispatchEvent(new Event('studycloud_auth_redirect'));
      }
    } catch {}
  }, []);

  if (pressingPortal) {
    return (
      <Suspense fallback={<FullAppLoader />}>
        <LazyLavaPressingClientPortal
          slug={pressingPortal.slug}
          activationToken={pressingPortal.activationToken}
        />
      </Suspense>
    );
  }

  if (!mustLoadFullApp && !isLoading) {
    return <AuthPage />;
  }

  if (!mustLoadFullApp && isLoading) {
    return <FullAppLoader />;
  }

  return (
    <Suspense fallback={<FullAppLoader />}>
      <LazyAuthenticatedAppShell />
    </Suspense>
  );
}
