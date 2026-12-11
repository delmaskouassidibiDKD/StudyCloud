import { useEffect, useState } from 'react'
import { RpcStub } from 'capnweb'
import { PublicApi } from '@gadgets/workshop-shared/api'
import { useDocumentTitle } from './useDocumentTitle'

interface LoginPageProps {
  rpcStub: RpcStub<PublicApi>
  onLoginSuccess?: () => void
}

export default function LoginPage({ onLoginSuccess }: LoginPageProps) {
  const [syncing, setSyncing] = useState(false)
  const isEmbedded = typeof window !== 'undefined' && window.parent && window.parent !== window
  useDocumentTitle('DKD Studio — Connexion StudyCloud')

  useEffect(() => {
    if (!isEmbedded) return
    setSyncing(true)
    window.parent.postMessage({ type: 'DKD_STUDIO_READY' }, '*')
    const timer = window.setTimeout(() => setSyncing(false), 3000)
    return () => window.clearTimeout(timer)
  }, [isEmbedded])

  const handleRetrySync = () => {
    setSyncing(true)
    if (isEmbedded) {
      window.parent.postMessage({ type: 'DKD_STUDIO_READY' }, '*')
      window.setTimeout(() => {
        setSyncing(false)
        const token = localStorage.getItem('authToken')
        if (token && onLoginSuccess) onLoginSuccess()
      }, 2200)
    } else {
      window.location.href = 'https://studycloud.dkd-technologies.com'
    }
  }

  return (
    <div className="relative flex h-full min-h-0 flex-col items-center justify-center overflow-y-auto bg-[#070b14] text-white px-4 py-8">
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#0d1322] p-7 text-center shadow-2xl">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-[#ff4801]/15 border border-[#ff4801]/40 text-[#ff4801] font-black text-lg">
          DKD
        </div>
        <h1 className="text-xl font-bold tracking-tight text-white">DKD Studio</h1>
        <p className="mt-2 text-sm text-stone-300 leading-relaxed">
          {isEmbedded
            ? 'Synchronisation sécurisée avec votre compte StudyCloud requise pour accéder à vos espaces de travail et à vos Crédits IA.'
            : 'DKD Studio est réservé aux membres connectés de StudyCloud. Ouvrez DKD Studio depuis votre espace StudyCloud pour vous connecter automatiquement.'}
        </p>

        <div className="mt-6 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={handleRetrySync}
            disabled={syncing}
            className="inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#ff4801] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#e64000] disabled:opacity-60"
          >
            {syncing ? (
              <>
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                Connexion sécurisée en cours…
              </>
            ) : isEmbedded ? (
              'Synchroniser ma session StudyCloud'
            ) : (
              'Ouvrir StudyCloud'
            )}
          </button>
        </div>

        <p className="mt-4 text-[11px] text-stone-500">
          Authentification sécurisée StudyCloud · Vos modèles IA et crédits sont gérés automatiquement.
        </p>
      </div>
    </div>
  )
}
