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

  /**
   * Synchronise le badge numérique sur l'icône de l'application installée (Badging API + Service Worker).
   * Conforme au comportement WhatsApp : affiche le total des non lus, ou efface quand count <= 0.
   */
  public static async setAppBadge(count: number): Promise<void> {
    if (typeof navigator === 'undefined') return;
    const safeCount = Math.max(0, Math.floor(Number(count) || 0));
    try {
      const nav: any = navigator;
      if (safeCount > 0) {
        if (typeof nav.setAppBadge === 'function') await nav.setAppBadge(safeCount);
      } else {
        if (typeof nav.clearAppBadge === 'function') await nav.clearAppBadge();
      }
    } catch {}
    try {
      if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
        navigator.serviceWorker.controller.postMessage({
          type: safeCount > 0 ? 'CLIPCHAT_SET_BADGE' : 'CLIPCHAT_CLEAR_BADGE',
          count: safeCount,
        });
      }
    } catch {}
  }

  public static async clearAppBadge(): Promise<void> {
    return this.setAppBadge(0);
  }

  /**
   * Ferme la notification système d'une discussion lorsque l'utilisateur l'ouvre / la lit.
   */
  public static async closeConversationNotifications(convId?: string): Promise<void> {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    try {
      const reg = (await navigator.serviceWorker.getRegistration('/')) || (await navigator.serviceWorker.getRegistration());
      if (!reg || typeof reg.getNotifications !== 'function') return;
      const list = await reg.getNotifications(convId ? { tag: `cliptok-${convId}` } : undefined);
      list.forEach((n) => {
        try {
          if (!convId || n.tag === `cliptok-${convId}`) n.close();
        } catch {}
      });
    } catch {}
  }

  /**
   * Notification groupée style WhatsApp :
   * - Un seul encart par expéditeur (même tag), déroulable sur Android avec les 5 derniers messages non lus.
   * - Met à jour le badge sur l'icône de l'application avec le total des messages non lus.
   */
  public static async showGroupedChatNotification(params: {
    convId: string;
    senderName: string;
    latestText: string;
    recentMessages?: string[];
    unreadCount: number;
    totalUnread: number;
    icon?: string;
    badge?: string;
    data?: any;
  }): Promise<boolean> {
    const tag = `cliptok-${params.convId}`;
    let lines: string[] = Array.isArray(params.recentMessages)
      ? params.recentMessages.map((m) => String(m || '').trim()).filter(Boolean)
      : [];

    if (lines.length === 0) {
      // Fallback : fusionner avec la notification active existante du même expéditeur
      try {
        if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
          const reg = (await navigator.serviceWorker.getRegistration('/')) || (await navigator.serviceWorker.getRegistration());
          if (reg && typeof reg.getNotifications === 'function') {
            const existing = await reg.getNotifications({ tag });
            const prevLines = existing?.[0]?.data?.lines;
            if (Array.isArray(prevLines)) {
              lines = prevLines.map((m: any) => String(m || '').trim()).filter(Boolean);
            }
          }
        }
      } catch {}
      const latest = String(params.latestText || 'Nouveau message ClipChat').trim();
      if (latest && lines[lines.length - 1] !== latest) {
        lines.push(latest);
      }
    }

    // Garder strictement les 5 derniers messages non lus
    const lastFive = lines.slice(-5);
    const body = lastFive.join('\n');
    const countLabel = params.unreadCount >= 99 ? '99+' : String(params.unreadCount);
    const title = params.unreadCount > 1 ? `${params.senderName} (${countLabel} messages)` : params.senderName;

    if (params.totalUnread > 0) {
      this.setAppBadge(params.totalUnread).catch(() => {});
    }

    return this.showNotification(title, {
      body,
      icon: params.icon || '/icons/clipchat-logo.png',
      badge: params.badge || '/icons/icon-72x72.png',
      tag,
      renotify: true,
      silent: false,
      vibrate: [180, 70, 180],
      data: {
        ...(params.data || {}),
        convId: params.convId,
        lines: lastFive,
        unreadCount: params.unreadCount,
        totalUnread: params.totalUnread,
      },
    });
  }
}
