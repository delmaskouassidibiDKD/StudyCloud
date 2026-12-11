import { useState, useEffect, useRef } from 'react'
import { RpcStub } from 'capnweb'
import { PublicApi, AuthenticatedApi } from '@gadgets/workshop-shared/api'
import { setReportedUserId } from './errorReporting'

const CF_ACCESS_MODE = import.meta.env.VITE_CF_ACCESS_MODE === 'true'

interface AuthState {
  token: string | null
  authenticatedApi: RpcStub<AuthenticatedApi> | null
  isLoading: boolean
  error: string | null
}

export { CF_ACCESS_MODE }

/**
 * Nettoie un identifiant pour respecter la contrainte Cloudflare DO :
 * Regex serveur : /^[a-z][a-z0-9_]*$/
 */
export function sanitizeUsername(rawId: string): string {
  let clean = (rawId || 'etudiant').toLowerCase().replace(/[^a-z0-9]/g, '_')
  clean = clean.replace(/^[^a-z]+/, '')
  if (!clean) clean = 'etudiant'
  return `sc_${clean.slice(0, 20)}`
}

export function useAuth(publicApi: RpcStub<PublicApi>) {
  const [authState, setAuthState] = useState<AuthState>({
    token: null,
    authenticatedApi: null,
    isLoading: true,
    error: null,
  })

  const authenticatedApiRef = useRef<RpcStub<AuthenticatedApi> | null>(null)
  authenticatedApiRef.current = authState.authenticatedApi

  const ssoInFlightRef = useRef(false)
  const activeScUserIdRef = useRef<string | null>(null)

  useEffect(() => {
    const authenticatedApi = authState.authenticatedApi
    if (!authenticatedApi) return
    let cancelled = false
    authenticatedApi
      .whoami()
      .then((info) => {
        if (!cancelled && info.type === 'user') setReportedUserId(info.id)
      })
      .catch(() => {
        // Si le jeton en cache n'est plus valide, nettoyer et redemander le SSO au parent StudyCloud
        if (!cancelled) {
          localStorage.removeItem('authToken')
          activeScUserIdRef.current = null
          setAuthState({
            token: null,
            authenticatedApi: null,
            isLoading: false,
            error: null,
          })
          if (window.parent && window.parent !== window) {
            window.parent.postMessage({ type: 'DKD_STUDIO_READY' }, '*')
          }
        }
      })
    return () => {
      cancelled = true
    }
  }, [authState.authenticatedApi])

  const authenticateWithToken = (token: string) => {
    setAuthState((prev) => {
      if (prev.authenticatedApi) {
        prev.authenticatedApi[Symbol.dispose]()
      }
      return {
        ...prev,
        authenticatedApi: null,
        isLoading: true,
        error: null,
      }
    })

    const authenticatedApi = publicApi.authenticate(token)
    setAuthState({
      token,
      authenticatedApi,
      isLoading: false,
      error: null,
    })
  }

  const authenticateWithCfAccess = () => {
    setAuthState((prev) => {
      if (prev.authenticatedApi) {
        prev.authenticatedApi[Symbol.dispose]()
      }
      return { ...prev, authenticatedApi: null, isLoading: true, error: null }
    })
    const authenticatedApi = publicApi.authenticateFromCfAccess()
    setAuthState({
      token: null,
      authenticatedApi,
      isLoading: false,
      error: null,
    })
  }

  useEffect(() => {
    let unmounted = false

    const exchangeStudyCloudSso = async (
      scUserId: string,
      displayName?: string,
      scAuthToken?: string
    ) => {
      if (!scAuthToken || ssoInFlightRef.current) return
      const lastScId = localStorage.getItem('last_studycloud_user_id')
      const storedToken = localStorage.getItem('authToken')
      if (
        lastScId === scUserId &&
        storedToken &&
        activeScUserIdRef.current === scUserId &&
        authenticatedApiRef.current
      ) {
        return
      }

      ssoInFlightRef.current = true
      try {
        if (lastScId && lastScId !== scUserId) {
          localStorage.removeItem('authToken')
        }
        const res = await fetch('/api/auth/studycloud-sso', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${scAuthToken}`,
          },
          body: JSON.stringify({ displayName: displayName || undefined }),
        })
        const data = await res.json().catch(() => ({}))
        if (!unmounted && res.ok && data?.success && data?.token) {
          localStorage.setItem('authToken', data.token)
          localStorage.setItem('last_studycloud_user_id', data.user?.studycloudUserId || scUserId)
          activeScUserIdRef.current = data.user?.studycloudUserId || scUserId
          authenticateWithToken(data.token)
        } else if (!unmounted) {
          setAuthState((prev) => ({
            ...prev,
            isLoading: false,
            error: prev.authenticatedApi ? null : (data?.error || null),
          }))
        }
      } catch (err) {
        console.warn('[DKD Studio SSO]', err)
        if (!unmounted) {
          setAuthState((prev) => ({ ...prev, isLoading: false }))
        }
      } finally {
        ssoInFlightRef.current = false
      }
    }

    if (CF_ACCESS_MODE) {
      authenticateWithCfAccess()
    } else {
      const urlParams = new URLSearchParams(window.location.search)
      const hintUserId = urlParams.get('sc_hint_uid') || urlParams.get('sc_user_id')
      const lastScId = localStorage.getItem('last_studycloud_user_id')
      const storedToken = localStorage.getItem('authToken')

      // Réutilisation immédiate du jeton de session DKD Studio si le compte StudyCloud correspond
      if (storedToken && (!hintUserId || !lastScId || lastScId === hintUserId)) {
        activeScUserIdRef.current = lastScId || hintUserId || null
        authenticateWithToken(storedToken)
      }

      // Signaler à StudyCloud (fenêtre parente) que DKD Studio est prêt à recevoir le SSO vérifié
      const isEmbedded = window.parent && window.parent !== window
      if (isEmbedded) {
        window.parent.postMessage({ type: 'DKD_STUDIO_READY' }, '*')
      }

      // Ne jamais rester bloqué sur un écran de chargement infini si ouvert sans session StudyCloud
      const fallbackTimer = window.setTimeout(() => {
        if (!unmounted && !authenticatedApiRef.current) {
          setAuthState((prev) => ({ ...prev, isLoading: false }))
        }
      }, isEmbedded ? 3200 : 400)

      const handleMessage = (e: MessageEvent) => {
        if (e.data && e.data.type === 'STUDYCLOUD_AUTH' && e.data.authToken && e.data.userId) {
          exchangeStudyCloudSso(
            String(e.data.userId),
            e.data.userName ? String(e.data.userName) : undefined,
            String(e.data.authToken)
          )
        }
      }
      window.addEventListener('message', handleMessage)

      return () => {
        unmounted = true
        window.clearTimeout(fallbackTimer)
        window.removeEventListener('message', handleMessage)
        authenticatedApiRef.current?.[Symbol.dispose]()
      }
    }

    return () => {
      unmounted = true
      authenticatedApiRef.current?.[Symbol.dispose]()
    }
  }, [publicApi])

  const login = (token: string) => {
    authenticateWithToken(token)
  }

  const logout = () => {
    setReportedUserId(undefined)
    if (CF_ACCESS_MODE) {
      window.location.assign('/cdn-cgi/access/logout')
      return
    }
    setAuthState((prev) => {
      if (prev.authenticatedApi) {
        prev.authenticatedApi[Symbol.dispose]()
      }
      return {
        token: null,
        authenticatedApi: null,
        isLoading: false,
        error: null,
      }
    })
    localStorage.removeItem('authToken')
    window.location.reload()
  }

  return {
    ...authState,
    login,
    logout,
    isAuthenticated: !!authState.authenticatedApi,
  }
}
