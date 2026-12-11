import { createFileRoute } from '@tanstack/react-router'
import { useState, useEffect, useRef } from 'react'
import { useKumoToastManager } from '@cloudflare/kumo'
import { useAuthenticatedApi } from '../AuthContext'
import { AiChatAuthorInfo } from '@gadgets/workshop-shared/api'
import { Lightning, MagnifyingGlass, Sparkle, CheckCircle } from '@phosphor-icons/react'
import { useDocumentTitle } from '../useDocumentTitle'

export const Route = createFileRoute('/providers')({ component: ProvidersPage })

function ProvidersPage() {
  useDocumentTitle('Modèles IA — DKD Studio')

  const { authenticatedApi } = useAuthenticatedApi()
  const toasts = useKumoToastManager()
  const [models, setModels] = useState<AiChatAuthorInfo[]>([])
  const [preferredModel, setPreferredModel] = useState<string>('agent-delmas')
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const prefInFlight = useRef(false)

  const fetchAll = async () => {
    setLoadError(false)
    try {
      const [modelList, pref] = await Promise.all([
        authenticatedApi.listModels(),
        authenticatedApi.getPreferredModel().catch(() => null),
      ])
      setModels(modelList)
      setPreferredModel(pref || modelList[0]?.id || 'agent-delmas')
    } catch (err) {
      console.error('Failed to load models:', err)
      setLoadError(true)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchAll()
  }, [authenticatedApi])

  const handleSelectDefault = async (modelId: string) => {
    if (prefInFlight.current) return
    prefInFlight.current = true
    const prev = preferredModel
    setPreferredModel(modelId)
    try {
      await authenticatedApi.setPreferredModel(modelId)
      toasts.add({ title: 'Modèle par défaut mis à jour', variant: 'success' })
    } catch (err) {
      console.error('Failed to update default model:', err)
      setPreferredModel(prev)
      toasts.add({ title: 'Impossible de changer le modèle par défaut', variant: 'error' })
    } finally {
      prefInFlight.current = false
    }
  }

  const filtered = models.filter((m) => {
    if (!search.trim()) return true
    const q = search.toLowerCase()
    return m.name.toLowerCase().includes(q) || m.id.toLowerCase().includes(q)
  })

  return (
    <div className="mx-auto flex h-full w-full max-w-4xl flex-col px-3 sm:px-10">
      <header className="flex flex-col items-stretch gap-3 px-3 pb-3 pt-6 sm:pt-10">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-kumo-default">Modèles IA disponibles</h1>
          <p className="mt-1 text-[13px] leading-[18px] tracking-[-0.25px] text-kumo-subtle">
            Choisissez <strong>Agent Delmas</strong> ou l&apos;un des modèles actifs fournis par StudyCloud.
          </p>
        </div>
      </header>

      <div className="px-3 pb-3">
        <div className="flex items-start gap-3 rounded-xl border border-kumo-line bg-kumo-tint px-4 py-3 text-[13px] leading-[18px] tracking-[-0.25px] text-kumo-subtle">
          <Lightning size={16} weight="fill" className="mt-0.5 shrink-0 text-kumo-brand" />
          <span>
            <strong className="font-medium text-kumo-default">IA gérée par StudyCloud :</strong>{' '}
            aucune clé API personnelle n&apos;est nécessaire. Chaque échange dans DKD Studio utilise directement vos{' '}
            <strong className="font-medium text-kumo-default">Crédits IA StudyCloud</strong>.
          </span>
        </div>
      </div>

      {!loading && !loadError && models.length > 0 && (
        <div className="mb-3 px-3">
          <div className="relative">
            <MagnifyingGlass size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-kumo-inactive" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher un modèle IA…"
              className="h-9 w-full rounded-lg border border-kumo-line bg-kumo-base pl-9 pr-4 text-[13px] tracking-[-0.25px] text-kumo-default placeholder:text-kumo-inactive focus:border-kumo-ring focus:outline-none focus:ring-[3px] focus:ring-kumo-ring/15"
            />
          </div>
        </div>
      )}

      <div className="chat-panel flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto px-3 pt-1 pb-16">
        {loading ? (
          <div className="py-12 text-center text-[13px] text-kumo-subtle">Chargement des modèles IA…</div>
        ) : loadError ? (
          <div className="py-12 text-center">
            <p className="text-[13px] text-kumo-danger">Impossible de charger les modèles IA.</p>
            <button
              type="button"
              onClick={fetchAll}
              className="mt-3 cursor-pointer rounded-lg bg-kumo-brand px-3.5 py-1.5 text-xs font-medium text-white"
            >
              Réessayer
            </button>
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-12 text-center text-[13px] text-kumo-subtle">Aucun modèle trouvé.</div>
        ) : (
          filtered.map((model) => {
            const isDefault = preferredModel === model.id
            const isDelmas = model.id === 'agent-delmas'
            return (
              <button
                key={model.id}
                type="button"
                onClick={() => handleSelectDefault(model.id)}
                className={`group flex w-full cursor-pointer items-center gap-3 rounded-xl border px-4 py-3 text-left transition-all ${
                  isDefault
                    ? 'border-kumo-brand bg-[rgba(255,72,1,0.07)]'
                    : 'border-kumo-line bg-kumo-base hover:bg-kumo-tint'
                }`}
              >
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[12px] font-bold ${
                    isDelmas
                      ? 'bg-[rgba(255,72,1,0.14)] text-kumo-brand'
                      : 'bg-kumo-fill text-kumo-subtle'
                  }`}
                >
                  {isDelmas ? <Sparkle size={17} weight="fill" /> : model.name[0]?.toUpperCase()}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="truncate text-sm font-semibold tracking-[-0.25px] text-kumo-default">
                      {model.name}
                    </span>
                    {isDelmas && (
                      <span className="shrink-0 rounded-full bg-[rgba(255,72,1,0.12)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.4px] text-kumo-brand">
                        Recommandé
                      </span>
                    )}
                    <span className="shrink-0 rounded-full bg-kumo-tint px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.4px] text-kumo-subtle">
                      StudyCloud
                    </span>
                  </div>
                  <span className="mt-0.5 block truncate font-mono text-[11px] text-kumo-inactive">
                    {model.id}
                  </span>
                </div>

                <div className="shrink-0">
                  {isDefault ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-kumo-brand px-2.5 py-1 text-[11px] font-semibold text-white">
                      <CheckCircle size={13} weight="fill" />
                      Par défaut
                    </span>
                  ) : (
                    <span className="rounded-lg border border-kumo-line px-2.5 py-1 text-[11px] font-medium text-kumo-subtle group-hover:text-kumo-default">
                      Utiliser
                    </span>
                  )}
                </div>
              </button>
            )
          })
        )}
      </div>
    </div>
  )
}
