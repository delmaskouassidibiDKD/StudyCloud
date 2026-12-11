import { useKumoToastManager } from '@cloudflare/kumo'
import { useAuthenticatedApi } from './AuthContext'
import { useState, useEffect, useRef } from 'react'
import { AiChatAuthorInfo } from '@gadgets/workshop-shared/api'
import { User, Pencil, Check, X, Camera, Copy, Lightning, HardDrive, Sparkle, ArrowSquareOut } from '@phosphor-icons/react'
import { useAvatar, invalidateAvatarCache } from './useAvatar'
import { compressAvatar, avatarBlobUrl } from './avatarUtils'
import { useDocumentTitle } from './useDocumentTitle'
import { isImeComposing } from './keyboardEvent'

const PRIMARY_BTN =
  'press inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-kumo-brand px-3.5 text-[13px] font-medium tracking-[-0.25px] text-white transition-colors hover:bg-kumo-brand-hover disabled:cursor-not-allowed disabled:opacity-60'
const ICON_BTN =
  'press grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-lg text-kumo-inactive transition-colors hover:bg-kumo-tint hover:text-kumo-default'
const INPUT =
  'h-10 w-full rounded-lg border border-kumo-line bg-kumo-base px-3 text-[16px] text-kumo-default placeholder:text-kumo-inactive transition-[border-color,box-shadow] focus:border-kumo-ring focus:outline-none focus:ring-[3px] focus:ring-kumo-ring/15 sm:h-9 sm:text-[14px]'

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="px-1 text-[12px] font-medium uppercase tracking-[0.08em] text-kumo-inactive">
      {children}
    </h2>
  )
}

function FieldLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-[12px] font-medium tracking-[-0.1px] text-kumo-subtle">{children}</p>
  )
}

function formatBytesFr(bytes: number): string {
  if (!bytes || bytes < 1024) return `${Math.max(0, Math.round(bytes || 0))} o`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`
  return `${(bytes / (1024 * 1024)).toFixed(2)} Mo`
}

interface StudioCreditsInfo {
  balance: number
  giftRemaining: number
  purchasedRemaining: number
  totalConsumed: number
  totalTokens: number
  tokensPerCredit: number
}

interface StudioStorageInfo {
  workspacesCount: number
  blueprintsCount: number
  outputsCount: number
  approxBytes: number
}

export default function SettingsPage() {
  useDocumentTitle('Paramètres — DKD Studio')

  const { authenticatedApi } = useAuthenticatedApi()
  const toasts = useKumoToastManager()
  const [userInfo, setUserInfo] = useState<AiChatAuthorInfo | null>(null)
  const [loading, setLoading] = useState(true)
  const [isEditingName, setIsEditingName] = useState(false)
  const [nameInput, setNameInput] = useState('')

  // Modèles IA fournis par DKD Studio / StudyCloud
  const [models, setModels] = useState<AiChatAuthorInfo[]>([])
  const [preferredModel, setPreferredModel] = useState<string>('agent-delmas')
  const [savingModel, setSavingModel] = useState(false)

  // Crédits IA & Stockage StudyCloud en direct
  const [creditsInfo, setCreditsInfo] = useState<StudioCreditsInfo | null>(null)
  const [storageInfo, setStorageInfo] = useState<StudioStorageInfo | null>(null)

  // Avatar state
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [avatarUploading, setAvatarUploading] = useState(false)
  const [localAvatarPreview, setLocalAvatarPreview] = useState<string | null>(null)

  useEffect(() => {
    return () => {
      if (localAvatarPreview) URL.revokeObjectURL(localAvatarPreview)
    }
  }, [localAvatarPreview])

  const avatarUrl = useAvatar(authenticatedApi, userInfo?.id)

  useEffect(() => {
    let cancelled = false
    const fetchAll = async () => {
      try {
        const [info, modelList, prefModel] = await Promise.all([
          authenticatedApi.whoami(),
          authenticatedApi.listModels().catch(() => []),
          authenticatedApi.getPreferredModel().catch(() => null),
        ])
        if (cancelled) return
        setUserInfo(info)
        setNameInput(info.name)
        setModels(modelList)
        setPreferredModel(prefModel || modelList[0]?.id || 'agent-delmas')

        const studioToken = localStorage.getItem('authToken') || ''
        if (studioToken) {
          fetch('/api/dkd-studio/credits', {
            headers: { 'x-studio-token': studioToken },
          })
            .then((r) => r.json())
            .then((data: any) => {
              if (!cancelled && data?.success) {
                if (data.credits) setCreditsInfo(data.credits)
                if (data.storage) setStorageInfo(data.storage)
              }
            })
            .catch(() => {})
        }
      } catch (error) {
        console.error('Failed to fetch settings:', error)
        if (!cancelled) toasts.add({ title: 'Échec du chargement des paramètres', variant: 'error' })
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    fetchAll()
    return () => {
      cancelled = true
    }
  }, [authenticatedApi])

  const handleSaveName = async () => {
    if (!nameInput.trim()) {
      toasts.add({ title: "Le nom d'affichage ne peut pas être vide", variant: 'error' })
      return
    }
    try {
      await authenticatedApi.setOwnDisplayName(nameInput.trim())
      setUserInfo((prev) => (prev ? { ...prev, name: nameInput.trim() } : null))
      setIsEditingName(false)
      toasts.add({ title: "Nom d'affichage mis à jour", variant: 'success' })
    } catch (err) {
      console.error('Failed to update display name:', err)
      toasts.add({ title: "Échec de la mise à jour du nom d'affichage", variant: 'error' })
    }
  }

  const handleSelectPreferredModel = async (modelId: string) => {
    setSavingModel(true)
    const prev = preferredModel
    setPreferredModel(modelId)
    try {
      await authenticatedApi.setPreferredModel(modelId)
      toasts.add({ title: 'Modèle IA par défaut mis à jour', variant: 'success' })
    } catch (err) {
      console.error('Failed to set preferred model:', err)
      setPreferredModel(prev)
      toasts.add({ title: 'Impossible de modifier le modèle par défaut', variant: 'error' })
    } finally {
      setSavingModel(false)
    }
  }

  const handleOpenStudyCloudTab = (tab: 'ai' | 'storage') => {
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({ type: 'DKD_STUDIO_OPEN_CREDITS', tab }, '*')
    } else {
      window.open('https://studycloud.dkd-technologies.com', '_blank', 'noopener,noreferrer')
    }
  }

  const handleCopyId = async () => {
    if (!userInfo?.id) return
    try {
      await navigator.clipboard.writeText(userInfo.id)
      toasts.add({ title: 'Identifiant copié', variant: 'success' })
    } catch {
      toasts.add({ title: 'Échec de la copie', variant: 'error' })
    }
  }

  const handleAvatarUpload = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      toasts.add({ title: 'Veuillez sélectionner une image', variant: 'error' })
      return
    }
    setAvatarUploading(true)
    try {
      const compressed = await compressAvatar(file)
      if (localAvatarPreview) URL.revokeObjectURL(localAvatarPreview)
      setLocalAvatarPreview(avatarBlobUrl(compressed))
      await authenticatedApi.setAvatar(compressed)
      if (userInfo?.id) invalidateAvatarCache(userInfo.id)
      toasts.add({ title: 'Avatar mis à jour', variant: 'success' })
    } catch (err) {
      console.error('Failed to upload avatar:', err)
      setLocalAvatarPreview(null)
      toasts.add({ title: "Échec du téléversement de l'avatar", variant: 'error' })
    } finally {
      setAvatarUploading(false)
    }
  }

  const displayAvatarUrl = localAvatarPreview || avatarUrl

  if (loading) {
    return (
      <div className="flex min-h-[60vh] flex-1 items-center justify-center">
        <p className="text-[13px] tracking-[-0.25px] text-kumo-subtle">Chargement des paramètres…</p>
      </div>
    )
  }

  return (
    <div className="mx-auto flex h-full w-full max-w-2xl flex-col overflow-y-auto px-4 pb-16 sm:px-10">
      <header className="px-1 pb-2 pt-6 sm:pt-10">
        <h1 className="text-2xl font-semibold tracking-tight text-kumo-default">Paramètres DKD Studio</h1>
        <p className="mt-1 text-[13px] leading-[18px] tracking-[-0.25px] text-kumo-subtle">
          Gérez votre profil, votre modèle IA par défaut et suivez vos Crédits IA &amp; votre stockage StudyCloud.
        </p>
      </header>

      <div className="mt-6 flex flex-col gap-8">
        {/* Crédits IA & Stockage StudyCloud */}
        <section className="flex flex-col gap-3">
          <SectionLabel>Crédits IA &amp; Stockage StudyCloud</SectionLabel>
          <div className="divide-y divide-kumo-line overflow-hidden rounded-xl border border-kumo-line bg-kumo-base">
            <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[rgba(255,72,1,0.12)] text-kumo-brand">
                  <Lightning size={20} weight="fill" />
                </div>
                <div className="min-w-0">
                  <FieldLabel>Solde Crédits IA StudyCloud</FieldLabel>
                  <p className="mt-0.5 text-lg font-bold tracking-tight text-kumo-default">
                    {creditsInfo ? `${creditsInfo.balance.toFixed(2)} crédits` : 'Synchronisé avec StudyCloud'}
                  </p>
                  {creditsInfo && (
                    <p className="text-[11px] text-kumo-subtle">
                      Offerts : {creditsInfo.giftRemaining.toFixed(2)} · Achetés : {creditsInfo.purchasedRemaining.toFixed(2)} · 1 crédit = {creditsInfo.tokensPerCredit.toLocaleString('fr-FR')} jetons
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleOpenStudyCloudTab('ai')}
                className={PRIMARY_BTN}
              >
                <span>Recharger mes Crédits IA</span>
                <ArrowSquareOut size={14} />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-kumo-tint text-kumo-default">
                  <HardDrive size={19} />
                </div>
                <div className="min-w-0">
                  <FieldLabel>Stockage DKD Studio (inclus dans Mon stockage)</FieldLabel>
                  <p className="mt-0.5 text-[14px] font-semibold text-kumo-default">
                    {storageInfo
                      ? `${formatBytesFr(storageInfo.approxBytes)} · ${storageInfo.workspacesCount} espace(s) · ${storageInfo.outputsCount} production(s)`
                      : 'Lié automatiquement à votre quota StudyCloud'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleOpenStudyCloudTab('storage')}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-kumo-line bg-kumo-tint px-3 text-[12px] font-medium text-kumo-default transition-colors hover:bg-kumo-fill"
              >
                <span>Mon stockage</span>
                <ArrowSquareOut size={13} />
              </button>
            </div>
          </div>
        </section>

        {/* Modèle IA par défaut (fourni par StudyCloud — zéro clé API personnelle) */}
        <section className="flex flex-col gap-3">
          <SectionLabel>Modèle IA par défaut</SectionLabel>
          <div className="overflow-hidden rounded-xl border border-kumo-line bg-kumo-base p-5">
            <div className="flex items-start gap-2.5 text-[12px] text-kumo-subtle mb-3">
              <Sparkle size={16} className="mt-0.5 shrink-0 text-kumo-brand" />
              <span>
                Tous les modèles ci-dessous sont fournis et gérés par StudyCloud. Choisissez <strong>Agent Delmas</strong> ou un modèle actif du Tableau de Bord pour vos nouvelles discussions.
              </span>
            </div>
            <div className="flex flex-col gap-1.5">
              {models.map((m) => {
                const isSelected = preferredModel === m.id
                return (
                  <button
                    key={m.id}
                    type="button"
                    disabled={savingModel}
                    onClick={() => handleSelectPreferredModel(m.id)}
                    className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-left transition-colors ${
                      isSelected
                        ? 'border-kumo-brand bg-[rgba(255,72,1,0.08)] text-kumo-default'
                        : 'border-kumo-line bg-kumo-base text-kumo-default hover:bg-kumo-tint'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-semibold">{m.name}</p>
                      <p className="truncate font-mono text-[11px] text-kumo-inactive">{m.id}</p>
                    </div>
                    {isSelected && (
                      <span className="shrink-0 rounded-full bg-kumo-brand px-2 py-0.5 text-[10px] font-bold uppercase text-white">
                        Par défaut
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          </div>
        </section>

        {/* Profil */}
        <section className="flex flex-col gap-3">
          <SectionLabel>Profil StudyCloud</SectionLabel>
          <div className="divide-y divide-kumo-line overflow-hidden rounded-xl border border-kumo-line bg-kumo-base">
            <div className="flex items-center gap-4 px-5 py-4">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={avatarUploading}
                className="press group relative flex h-16 w-16 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-full bg-kumo-fill disabled:cursor-wait"
              >
                {displayAvatarUrl ? (
                  <img src={displayAvatarUrl} alt="Avatar" className="h-full w-full object-cover" />
                ) : (
                  <User size={28} className="text-kumo-subtle" />
                )}
                <div className="absolute inset-0 flex items-center justify-center rounded-full bg-black/40 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100">
                  <Camera size={18} className="text-white" />
                </div>
                {avatarUploading && (
                  <div className="absolute inset-0 flex items-center justify-center bg-kumo-base/80">
                    <div className="h-5 w-5 animate-spin rounded-full border-2 border-kumo-brand border-t-transparent" />
                  </div>
                )}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) handleAvatarUpload(file)
                  e.target.value = ''
                }}
              />
              <div className="min-w-0">
                <p className="truncate text-[15px] font-medium tracking-[-0.25px] text-kumo-default">
                  {userInfo?.name}
                </p>
                <p className="mt-0.5 text-[12px] leading-4 tracking-[-0.2px] text-kumo-subtle">
                  Cliquez sur votre avatar pour importer une nouvelle photo
                </p>
              </div>
            </div>

            <div className="flex items-end gap-2 px-5 py-4">
              <div className="min-w-0 flex-1">
                <FieldLabel>Nom d&apos;affichage</FieldLabel>
                {isEditingName ? (
                  <input
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (isImeComposing(e)) return
                      if (e.key === 'Enter') handleSaveName()
                      if (e.key === 'Escape') {
                        setNameInput(userInfo?.name || '')
                        setIsEditingName(false)
                      }
                    }}
                    placeholder="Entrez votre nom d'affichage"
                    autoFocus
                    className={`mt-1.5 ${INPUT}`}
                  />
                ) : (
                  <p className="mt-1 text-[14px] tracking-[-0.25px] text-kumo-default">
                    {userInfo?.name}
                  </p>
                )}
              </div>
              {isEditingName ? (
                <>
                  <button
                    type="button"
                    onClick={handleSaveName}
                    disabled={!nameInput.trim()}
                    aria-label="Enregistrer"
                    className={PRIMARY_BTN}
                  >
                    <Check size={15} weight="bold" />
                    Enregistrer
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNameInput(userInfo?.name || '')
                      setIsEditingName(false)
                    }}
                    aria-label="Annuler"
                    className={ICON_BTN}
                  >
                    <X size={15} />
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsEditingName(true)}
                  aria-label="Modifier le nom d'affichage"
                  className={ICON_BTN}
                >
                  <Pencil size={14} />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 px-5 py-4">
              <div className="min-w-0 flex-1">
                <FieldLabel>Identifiant DKD Studio</FieldLabel>
                <p className="mt-1 truncate font-mono text-[12px] tracking-[-0.1px] text-kumo-subtle">
                  {userInfo?.id}
                </p>
              </div>
              <button
                type="button"
                onClick={handleCopyId}
                aria-label="Copier l'identifiant"
                className={ICON_BTN}
              >
                <Copy size={14} />
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}
