/**
 * Gestionnaire unifié et sécurisé de rafraîchissement de session StudyCloud.
 * - Single-flight : évite les appels concurrents à /api/auth/refresh.
 * - Transparent : renouvelle automatiquement le JWT (30 jours glissants) avant expiration
 *   ou sur un 401 transitoire, puis notifie AuthContext et les mini-apps (ClipChat, etc.).
 */

const REFRESH_FAILURE_COOLDOWN_MS = 12_000;
let inFlightRefresh: Promise<string | null> | null = null;
let lastFailedRefreshAt = 0;

function resolveApiBaseUrl(): string {
  const envUrl = (import.meta as any)?.env?.VITE_WORKER_API_URL;
  if (typeof envUrl === 'string' && envUrl.trim()) {
    return envUrl.trim().replace(/\/+$/, '');
  }
  try {
    if (typeof localStorage !== 'undefined') {
      const custom =
        localStorage.getItem('studycloud_worker_url') ||
        localStorage.getItem('studycloud_api_url');
      if (custom && /^https?:\/\//i.test(custom)) {
        return custom.replace(/\/+$/, '');
      }
    }
  } catch {
    // Ignore storage access errors
  }
  return 'https://api-worker.dkd-technologies.com';
}

export function getUnifiedAuthToken(): string {
  try {
    if (typeof localStorage === 'undefined') return '';
    return (
      localStorage.getItem('sc_auth_token') ||
      localStorage.getItem('unifolder_auth_token') ||
      localStorage.getItem('auth_token') ||
      localStorage.getItem('studycloud_token') ||
      ''
    ).trim();
  } catch {
    return '';
  }
}

export function decodeJwtPayloadSafe(token: string): Record<string, any> | null {
  try {
    const parts = String(token || '').split('.');
    if (parts.length !== 3 || !parts[1]) return null;
    let b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4 !== 0) b64 += '=';
    const binary = atob(b64);
    try {
      const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
      const utf8 = new TextDecoder().decode(bytes);
      return JSON.parse(utf8);
    } catch {
      return JSON.parse(binary);
    }
  } catch {
    return null;
  }
}

export function isJwtExpiredOrExpiringSoon(token: string, marginSec = 3600): boolean {
  if (!token) return true;
  const payload = decodeJwtPayloadSafe(token);
  if (!payload || typeof payload.exp !== 'number') return false;
  return payload.exp <= Math.floor(Date.now() / 1000) + marginSec;
}

export function persistRefreshedSession(newToken: string, user?: Record<string, any> | null): void {
  const cleanToken = String(newToken || '').trim();
  if (!cleanToken) return;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('sc_auth_token', cleanToken);
      localStorage.setItem('sc_last_active_at', String(Date.now()));
      if (user && user.id) {
        localStorage.setItem('sc_auth_user', JSON.stringify(user));
        localStorage.setItem('unifolder_user_id', String(user.id));
        if (user.name) localStorage.setItem('unifolder_user_name', String(user.name));
        if (user.email) localStorage.setItem('unifolder_user_email', String(user.email));
      }
    }
  } catch {
    // Ignore storage quota errors
  }

  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(
        new CustomEvent('studycloud_token_refreshed', {
          detail: { token: cleanToken, user: user || null },
        })
      );
    } catch {
      // Ignore event dispatch errors
    }
  }
}

/**
 * Demande de façon transparente un nouveau JWT valide (30 jours glissants) auprès du Worker
 * en présentant le jeton actuel et/ou le cookie HttpOnly sc_session.
 */
export async function refreshStudyCloudSession(force = false): Promise<string | null> {
  if (typeof fetch === 'undefined') return null;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;

  if (inFlightRefresh) {
    return inFlightRefresh;
  }

  const now = Date.now();
  if (!force && lastFailedRefreshAt > 0 && now - lastFailedRefreshAt < REFRESH_FAILURE_COOLDOWN_MS) {
    return null;
  }

  inFlightRefresh = (async () => {
    try {
      const currentToken = getUnifiedAuthToken();
      const baseUrl = resolveApiBaseUrl();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (currentToken) {
        headers['Authorization'] = `Bearer ${currentToken}`;
      }

      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timeoutId = controller ? setTimeout(() => controller.abort(), 10_000) : null;

      let res: Response;
      try {
        res = await fetch(`${baseUrl}/api/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
          headers,
          body: '{}',
          signal: controller?.signal,
        });
      } finally {
        if (timeoutId) clearTimeout(timeoutId);
      }

      const data: any = await res.json().catch(() => null);

      if (res.ok && data?.success && data?.token) {
        lastFailedRefreshAt = 0;
        persistRefreshedSession(String(data.token), data.user || null);
        return String(data.token);
      }

      // Ne signaler une sanction ou une invalidation définitive que sur code serveur explicite
      if (typeof window !== 'undefined' && data) {
        if (
          data.accountBlocked ||
          data.accountDeletedByAdmin ||
          data.code === 'ACCOUNT_BLOCKED' ||
          data.code === 'ACCOUNT_DELETED_BY_ADMIN' ||
          data.code === 'REGISTRATION_DELETED_BY_ADMIN'
        ) {
          window.dispatchEvent(new CustomEvent('studycloud_account_sanction', { detail: data }));
        } else if (
          res.status === 401 &&
          (data.code === 'SESSION_EXPIRED_INACTIVE' || data.code === 'TOKEN_REVOKED')
        ) {
          window.dispatchEvent(new CustomEvent('studycloud_session_invalidated', { detail: data }));
        }
      }

      lastFailedRefreshAt = Date.now();
      return null;
    } catch {
      lastFailedRefreshAt = Date.now();
      return null;
    } finally {
      inFlightRefresh = null;
    }
  })();

  return inFlightRefresh;
}
