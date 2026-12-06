// Service de gestion des Notifications Push StudyCloud
export class PushNotificationService {
  private static registered = false;

  public static async registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
    if (!('serviceWorker' in navigator)) return null;
    if (
      import.meta.env.DEV ||
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1' ||
      window.location.hostname.endsWith('.run.app')
    ) {
      return null;
    }
    try {
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      this.registered = true;
      return reg;
    } catch (err) {
      console.warn('[Push Service Worker]', err);
      return null;
    }
  }

  public static async requestPermission(): Promise<NotificationPermission> {
    if (!('Notification' in window)) return 'denied';
    if (Notification.permission === 'granted') return 'granted';
    try {
      const perm = await Notification.requestPermission();
      return perm;
    } catch {
      return Notification.permission;
    }
  }

  public static isSupported(): boolean {
    return 'Notification' in window && 'serviceWorker' in navigator;
  }

  public static getPermission(): NotificationPermission {
    if (!('Notification' in window)) return 'denied';
    return Notification.permission;
  }

  public static async showNotification(
    title: string,
    options?: {
      body?: string;
      icon?: string;
      badge?: string;
      tag?: string;
      renotify?: boolean;
      silent?: boolean;
      requireInteraction?: boolean;
      vibrate?: number[];
      data?: any;
    }
  ): Promise<boolean> {
    if (typeof window === 'undefined' || !('Notification' in window) || Notification.permission !== 'granted') {
      return false;
    }

    const notifOptions = {
      body: options?.body || '',
      icon: options?.icon || '/icons/icon-192x192.png',
      badge: options?.badge || '/icons/icon-72x72.png',
      vibrate: options?.vibrate || [180, 70, 180],
      tag: options?.tag || 'studycloud-' + Date.now(),
      renotify: options?.renotify !== false,
      silent: Boolean(options?.silent),
      requireInteraction: Boolean(options?.requireInteraction),
      timestamp: Date.now(),
      data: options?.data || { url: '/?view=notifications' },
    };

    // 1. Privilégier le Service Worker (requis sur Android Chrome / PWA pour bannières système en haut du téléphone)
    // avec timeout de 1,2s pour ne JAMAIS bloquer le fallback Desktop (new Notification) si le SW n'est pas encore actif !
    try {
      if ('serviceWorker' in navigator) {
        let reg = (await navigator.serviceWorker.getRegistration('/')) || (await navigator.serviceWorker.getRegistration());
        if (!reg) {
          reg = (await this.registerServiceWorker()) || undefined;
        }
        if (!reg) {
          reg = await Promise.race<ServiceWorkerRegistration | undefined>([
            navigator.serviceWorker.ready,
            new Promise<undefined>((resolve) => window.setTimeout(() => resolve(undefined), 1200)),
          ]);
        }
        if (reg && typeof reg.showNotification === 'function') {
          await reg.showNotification(title, notifOptions as any);
          return true;
        }
      }
    } catch {
      // Fallback window Notification ci-dessous
    }

    // 2. Fallback universel Desktop (Windows / macOS / Linux)
    try {
      const n = new Notification(title, notifOptions);
      n.onclick = () => {
        try {
          window.focus();
          const d = notifOptions.data || {};
          if (d.type === 'OPEN_CLIPTOK') {
            window.dispatchEvent(new CustomEvent('studycloud_open_cliptok', { detail: d }));
          } else {
            window.dispatchEvent(new Event('studycloud_open_notifications'));
          }
          n.close();
        } catch {}
      };
      return true;
    } catch {
      return false;
    }
  }
}
