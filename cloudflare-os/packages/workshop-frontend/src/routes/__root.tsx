import { useEffect, useState } from 'react'
import { createRootRoute, Outlet, useRouterState } from '@tanstack/react-router'
import { TooltipProvider, Toasty } from '@cloudflare/kumo'
import { RpcStub } from 'capnweb'
import { AuthenticatedApi } from '@gadgets/workshop-shared/api'
import { useRpcStub } from '../RpcContext'
import { useAuth, CF_ACCESS_MODE } from '../useAuth'
import { AuthProvider } from '../AuthContext'
import { HANDOFF_PATH } from '../connectHandoff'
import { FeatureFlagsProvider } from '../FeatureFlagsContext'
import Header from '../components/Header'
import AppShell from '../components/AppShell/AppShell'
import LoginPage from '../LoginPage'
import AccountSelectionModal from '../components/billing/AccountSelectionModal'
import { NotificationBridge } from '../features/notifications/NotificationBridge'

export const Route = createRootRoute({
  component: RootComponent,
})

function RootComponent() {
  const rpcStub = useRpcStub()
  const { isAuthenticated, authenticatedApi, isLoading, error, logout, login } = useAuth(rpcStub)
  const pathname = useRouterState({ select: (s) => s.location.pathname })

  // Routes that don't require auth (public routes)
  const isSignup = pathname === '/signup'
  const isBlueprint = pathname.startsWith('/blueprint/')
  // The connect / sign-in handoff popup needs no shell and must not wait on auth: a sign-in popup
  // has no session, and ConnectHandoffPage runs its own useAuth for connects.
  const isHandoff = pathname === HANDOFF_PATH

  // A standalone (no app shell) render is used for the handoff popup and for signed-out visitors
  // of public routes. Signed-in users get the full app chrome so public pages (esp. the blueprint
  // detail) feel native — sidebar and all — instead of floating on a bare page.
  const standalone = isSignup || isHandoff || (isBlueprint && !isAuthenticated)

  // The workspace editor renders fullscreen (no app chrome). /gadget/ is the legacy URL, kept
  // here so the chrome doesn't flash in during the redirect to /workspace/.
  const isWorkspaceEditor = pathname.startsWith('/workspace/') || pathname.startsWith('/gadget/')

  const handleLoginSuccess = () => {
    const token = localStorage.getItem('authToken')
    if (token) {
      login(token)
    }
  }

  // Loading state
  if (isLoading && !standalone) {
    return (
      <div className="flex min-h-full items-center justify-center flex-col gap-4 bg-[#070b14] text-white">
        <div className="w-8 h-8 border-2 border-[#ff4801] border-t-transparent rounded-full animate-spin" />
        <p className="text-sm text-stone-300">Connexion à votre espace StudyCloud…</p>
      </div>
    )
  }

  // Auth error
  if (error && !standalone) {
    return (
      <div className="flex min-h-full items-center justify-center flex-col gap-4 bg-kumo-base p-6">
        <p className="text-sm text-kumo-danger">Authentication error: {error}</p>
        <button
          onClick={() => window.location.reload()}
          className="px-4 py-2 text-sm font-medium text-kumo-inverse bg-kumo-brand rounded-lg hover:bg-kumo-brand-hover transition-colors"
        >
          Retry
        </button>
      </div>
    )
  }

  // CF Access mode: show spinner while pipelined auth resolves
  if (!isAuthenticated && CF_ACCESS_MODE && !standalone) {
    return (
      <div className="flex min-h-full items-center justify-center flex-col gap-4 bg-kumo-base">
        <div className="w-8 h-8 border-2 border-kumo-brand border-t-transparent rounded-full animate-spin" />
        <p className="text-sm text-kumo-subtle">Authenticating...</p>
      </div>
    )
  }

  // Not authenticated and not a public route — show login
  if (!isAuthenticated && !standalone) {
    return <LoginPage rpcStub={rpcStub} onLoginSuccess={handleLoginSuccess} />
  }

  // Signed-out visitors of public routes render without the auth wrapper / app shell.
  if (standalone) {
    const showHeader = !isSignup && !isHandoff
    return (
      <TooltipProvider>
        <Toasty>
          <div className="flex h-full min-h-0 flex-col">
            {showHeader && <Header />}
            <main className="min-h-0 flex-1 overflow-y-auto">
              <Outlet />
            </main>
          </div>
        </Toasty>
      </TooltipProvider>
    )
  }

  // Authenticated — render the full shell (with onboarding gate)
  // authenticatedApi is guaranteed non-null here: isLoading, error, and
  // !isAuthenticated branches all return early above.
  if (!authenticatedApi) return null
  return (
    <AuthProvider authenticatedApi={authenticatedApi} onLogout={logout}>
      <FeatureFlagsProvider>
        <TooltipProvider>
          <Toasty>
            <NotificationBridge authenticatedApi={authenticatedApi} />
            <AuthenticatedShell
              authenticatedApi={authenticatedApi}
              isWorkspaceEditor={isWorkspaceEditor}
            />
          </Toasty>
        </TooltipProvider>
      </FeatureFlagsProvider>
    </AuthProvider>
  )
}

/**
 * Inner shell that checks onboarding status and either shows the wizard
 * or the normal app chrome. Lives inside AuthProvider so the wizard can
 * use useAuthenticatedApi().
 */
function AuthenticatedShell({
  authenticatedApi,
  isWorkspaceEditor,
}: {
  authenticatedApi: RpcStub<AuthenticatedApi>
  isWorkspaceEditor: boolean
}) {
  const [onboardingChecked, setOnboardingChecked] = useState(false)
  const [needsWelcome, setNeedsWelcome] = useState(false)
  const [completingWelcome, setCompletingWelcome] = useState(false)

  useEffect(() => {
    let cancelled = false
    authenticatedApi
      .isOnboardingCompleted()
      .then((completed) => {
        if (!cancelled) {
          setNeedsWelcome(!completed)
          setOnboardingChecked(true)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setNeedsWelcome(false)
          setOnboardingChecked(true)
        }
      })
    return () => {
      cancelled = true
    }
  }, [authenticatedApi])

  const handleFinishWelcome = async () => {
    setCompletingWelcome(true)
    try {
      await authenticatedApi.completeOnboarding()
    } catch {}
    setNeedsWelcome(false)
    setCompletingWelcome(false)
  }

  if (onboardingChecked && needsWelcome && !isWorkspaceEditor) {
    return (
      <div className="flex h-full min-h-0 flex-col items-center justify-center overflow-y-auto bg-[#070b14] px-4 py-8 text-white">
        <div className="w-full max-w-lg rounded-2xl border border-white/10 bg-[#0d1322] p-6 sm:p-8 shadow-2xl">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#ff4801]/15 border border-[#ff4801]/40 text-sm font-black text-[#ff4801]">
              DKD
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-white">Bienvenue sur DKD Studio</h1>
              <p className="text-xs text-stone-400 mt-0.5">Votre atelier IA connecté à votre compte StudyCloud</p>
            </div>
          </div>

          <div className="mt-6 space-y-3">
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
              <p className="text-sm font-semibold text-white">Créez des applications ou discutez avec l&apos;IA</p>
              <p className="mt-1 text-xs text-stone-400 leading-relaxed">
                Générez des applications web complètes, des documents, des tableurs et des présentations directement dans vos espaces de travail.
              </p>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
              <p className="text-sm font-semibold text-white">Collaborez en temps réel</p>
              <p className="mt-1 text-xs text-stone-400 leading-relaxed">
                Partagez un espace de travail avec vos camarades ou collègues pour co-construire vos projets en direct.
              </p>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
              <p className="text-sm font-semibold text-white">Propulsé par Agent Delmas &amp; vos Crédits IA StudyCloud</p>
              <p className="mt-1 text-xs text-stone-400 leading-relaxed">
                Aucune clé API personnelle à configurer : choisissez Agent Delmas ou l&apos;un des modèles actifs fournis par StudyCloud et démarrez immédiatement.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleFinishWelcome}
            disabled={completingWelcome}
            className="mt-6 inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#ff4801] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#e64000] disabled:opacity-60"
          >
            {completingWelcome ? 'Ouverture de DKD Studio…' : 'Commencer sur DKD Studio →'}
          </button>
        </div>
      </div>
    )
  }

  // Normal app shell. The workspace editor is rendered fullscreen (no chrome); everything else
  // gets the persistent left-rail AppShell. Connection loss is surfaced by a chip in whichever of
  // those two top bars is showing, never by a banner that reflows the page (see ReconnectingChip).
  const fullscreen = isWorkspaceEditor
  return (
    <>
      <AccountSelectionModal />
      {fullscreen ? (
        <main className="h-full min-h-0">
          <Outlet />
        </main>
      ) : (
        <AppShell>
          <Outlet />
        </AppShell>
      )}
    </>
  )
}
