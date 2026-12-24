import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Bell, BookOpen, ChevronDown, ChevronUp, MessageCircle, X, Trash2 } from 'lucide-react';
import { StudyCloudAPI } from '../services/api';
import { PushNotificationService } from '../services/pushNotifications';
import { playClipTokReceiveSound } from '../utils/cliptokSounds';

export const CLIPTOK_NOTIF_PREF_KEY = 'cliptok_notifications_enabled';

export interface HeadsUpNotificationItem {
  id: string;
  title: string;
  body: string;
  messages?: string[];
  unreadCount?: number;
  appLabel?: string;
  avatar?: string;
  createdAt: number;
  kind: 'cliptok' | 'notifications' | 'seller_center' | 'ai_creation';
  convId?: string;
  targetUserId?: string;
  targetName?: string;
  targetAvatar?: string;
  targetPhone?: string;
  targetRole?: string;
  section?: string;
  creationId?: string;
  creationPayload?: any;
}

export function isClipTokNotificationsEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const saved = localStorage.getItem(CLIPTOK_NOTIF_PREF_KEY);
    if (saved === '0') return false;
    // Activé par défaut pour que vendeurs et clients reçoivent les alertes StudyCloud & téléphone
    return true;
  } catch {
    return true;
  }
}

export async function toggleClipTokNotificationsPref(
  enable: boolean
): Promise<{ enabled: boolean; permission: NotificationPermission | 'unsupported' }> {
  try {
    localStorage.setItem(CLIPTOK_NOTIF_PREF_KEY, enable ? '1' : '0');
  } catch {}

  let permission: NotificationPermission | 'unsupported' = 'unsupported';
  if (enable && typeof window !== 'undefined' && 'Notification' in window) {
    try {
      await PushNotificationService.registerServiceWorker();
      permission = await PushNotificationService.requestPermission();
    } catch {
      permission = Notification.permission;
    }
  } else if (typeof window !== 'undefined' && 'Notification' in window) {
    permission = Notification.permission;
  }

  try {
    window.dispatchEvent(new CustomEvent('studycloud_cliptok_notif_pref_changed', { detail: { enabled: enable } }));
  } catch {}

  return { enabled: enable, permission };
}

export function pushInAppHeadsUp(item: Omit<HeadsUpNotificationItem, 'id' | 'createdAt'> & { id?: string }): void {
  if (typeof window === 'undefined') return;
  const full: HeadsUpNotificationItem = {
    ...item,
    id: item.id || `hu_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    createdAt: Date.now(),
  };
  try {
    window.dispatchEvent(new CustomEvent('studycloud_headsup_push', { detail: full }));
  } catch {}
}

function getInitials(name: string): string {
  const clean = (name || 'SC').trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

function formatAgo(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 30) return "À l'instant";
  if (diffSec < 60) return `Il y a ${diffSec}s`;
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `Il y a ${min} min`;
  return new Date(ts).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}

function stripSparkleSymbols(text?: string): string {
  return String(text || '')
    .replace(/[✨⭐🌟✦✧★☆]/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

interface HeadsUpNotificationCenterProps {
  isAuthenticated: boolean;
  onOpenClipTok?: (detail: {
    convId?: string;
    targetUserId?: string;
    targetName?: string;
    targetAvatar?: string;
    targetPhone?: string;
    targetRole?: string;
  }) => void;
  onOpenNotificationsCenter: (section?: string) => void;
  onOpenCreation?: (detail: { creationId?: string; creationPayload?: any }) => void;
}

export const HeadsUpNotificationCenter: React.FC<HeadsUpNotificationCenterProps> = ({
  isAuthenticated,
  onOpenClipTok,
  onOpenNotificationsCenter,
  onOpenCreation,
}) => {
  const [items, setItems] = useState<HeadsUpNotificationItem[]>([]);
  const [isExpanded, setIsExpanded] = useState(false);
  const [notifEnabled, setNotifEnabled] = useState<boolean>(() => isClipTokNotificationsEnabled());
  const [isHovered, setIsHovered] = useState(false);

  const seenCreationNotifIdsRef = useRef<Set<string>>(new Set());
  const seenGlobalNotifIdsRef = useRef<Set<string>>(new Set());
  const hasBootstrappedGlobalRef = useRef<boolean>(false);
  const touchStartYRef = useRef<number | null>(null);

  const rememberCreationNotifId = useCallback((key: string) => {
    if (!key) return;
    seenCreationNotifIdsRef.current.add(key);
    if (seenCreationNotifIdsRef.current.size > 60) {
      const first = seenCreationNotifIdsRef.current.values().next().value;
      if (first) seenCreationNotifIdsRef.current.delete(first);
    }
  }, []);

  // Synchroniser l'état ON/OFF avec le commutateur de ClipTokView (sans jamais bloquer les alertes Studio de Créations)
  useEffect(() => {
    const onPrefChange = (e: Event) => {
      const enabled = Boolean((e as CustomEvent)?.detail?.enabled);
      setNotifEnabled(enabled);
      if (!enabled) {
        setItems((prev) => prev.filter((x) => x.kind === 'ai_creation'));
        setIsExpanded(false);
      }
    };
    window.addEventListener('studycloud_cliptok_notif_pref_changed', onPrefChange);
    return () => window.removeEventListener('studycloud_cliptok_notif_pref_changed', onPrefChange);
  }, []);

  // Écouter les événements manuels/globaux Heads-Up (actif partout dans l'application)
  useEffect(() => {
    const onPush = (e: Event) => {
      const rawPayload = (e as CustomEvent<HeadsUpNotificationItem>)?.detail;
      if (!rawPayload || !rawPayload.title) return;

      const payload: HeadsUpNotificationItem =
        rawPayload.kind === 'ai_creation'
          ? {
              ...rawPayload,
              appLabel: stripSparkleSymbols(rawPayload.appLabel || 'Studio de Créations') || 'Studio de Créations',
              title: stripSparkleSymbols(rawPayload.title) || 'Création prête',
              body: stripSparkleSymbols(rawPayload.body),
            }
          : rawPayload;

      if (payload.kind === 'ai_creation') {
        const dedupeKey = String(payload.creationId || payload.id || '');
        if (dedupeKey) rememberCreationNotifId(dedupeKey);
      }

      setItems((prev) => {
        const deduped = prev.filter((x) => {
          if (x.id === payload.id) return false;
          if (payload.kind === 'ai_creation' && payload.creationId && x.creationId === payload.creationId) return false;
          return true;
        });
        return [payload, ...deduped].slice(0, 12);
      });
    };

    const onCreationReady = (e: Event) => {
      const creation = (e as CustomEvent)?.detail?.creation;
      if (!creation || typeof creation !== 'object') return;
      const status = String(creation.status || creation.content?.status || '').toLowerCase();
      if (status === 'generating' || status === 'queued' || status === 'running' || status === 'failed' || status === 'error') {
        return;
      }
      const creationId = String(creation.id || '');
      if (!creationId || seenCreationNotifIdsRef.current.has(creationId)) return;
      rememberCreationNotifId(creationId);

      const cleanTitle = stripSparkleSymbols(creation.title || 'Création Studio') || 'Création Studio';
      const notifItem: HeadsUpNotificationItem = {
        id: `hu_crea_${creationId}`,
        title: 'Création prête',
        body: `« ${cleanTitle} » a été finalisée. Touchez pour l'ouvrir.`,
        appLabel: 'Studio de Créations',
        kind: 'ai_creation',
        creationId,
        creationPayload: creation,
        createdAt: Date.now(),
      };

      setItems((prev) => {
        const deduped = prev.filter((x) => x.id !== notifItem.id && x.creationId !== creationId);
        return [notifItem, ...deduped].slice(0, 12);
      });
    };

    window.addEventListener('studycloud_headsup_push', onPush);
    window.addEventListener('ai-creation-ready', onCreationReady);
    return () => {
      window.removeEventListener('studycloud_headsup_push', onPush);
      window.removeEventListener('ai-creation-ready', onCreationReady);
    };
  }, [rememberCreationNotifId]);

  // Enregistrer le Service Worker pour les notifications StudyCloud (polling ClipChat désactivé dans StudyCloud)
  useEffect(() => {
    if (!isAuthenticated || !notifEnabled) return;
    PushNotificationService.registerServiceWorker().catch(() => {});
  }, [isAuthenticated, notifEnabled]);

  // Polling léger des notifications globales StudyCloud (annonces Axio, pointage, congés, système) -> Bannières Heads-Up + Push OS/PWA
  useEffect(() => {
    if (!isAuthenticated || !notifEnabled) {
      hasBootstrappedGlobalRef.current = false;
      seenGlobalNotifIdsRef.current.clear();
      return;
    }

    let cancelled = false;
    const pollGlobalNotifications = async () => {
      try {
        const userId = localStorage.getItem('unifolder_user_id') || '';
        if (!userId) return;
        const res = await StudyCloudAPI.getNotifications(userId, 'recent');
        if (cancelled || !res?.success || !Array.isArray(res.data)) return;

        const list = res.data as any[];
        if (!hasBootstrappedGlobalRef.current) {
          list.forEach((n) => {
            if (n?.id) seenGlobalNotifIdsRef.current.add(String(n.id));
          });
          hasBootstrappedGlobalRef.current = true;
          return;
        }

        const freshUnread = list.filter((n) => {
          const id = String(n?.id || '');
          if (!id || seenGlobalNotifIdsRef.current.has(id)) return false;
          seenGlobalNotifIdsRef.current.add(id);
          return Number(n?.is_read || 0) === 0;
        });

        if (freshUnread.length === 0) return;

        window.dispatchEvent(new Event('studycloud_notifications_updated'));
        playClipTokReceiveSound();

        const unreadTotal = Number(res.unreadCount || freshUnread.length);
        if (unreadTotal > 0) {
          PushNotificationService.setAppBadge(unreadTotal).catch(() => {});
        }

        for (const n of freshUnread.slice(0, 3)) {
          const id = String(n.id);
          const isAxio = String(n.category || '').toLowerCase() === 'axio' || id.startsWith('axio_');
          const title = String(n.title || 'Nouvelle notification StudyCloud');
          const body = String(n.description || '');

          setItems((prev) => {
            const nextItem: HeadsUpNotificationItem = {
              id: `hu_g_${id}`,
              title,
              body,
              appLabel: isAxio ? 'Axio · Entreprise' : 'StudyCloud',
              kind: 'notifications',
              section: 'all',
              createdAt: Date.now(),
            };
            const deduped = prev.filter((x) => x.id !== nextItem.id);
            return [nextItem, ...deduped].slice(0, 12);
          });

          PushNotificationService.showNotification(title, {
            body: body || 'Ouvrez StudyCloud pour consulter cette notification.',
            tag: `sc-notif-${id}`,
            renotify: true,
            data: {
              type: 'OPEN_NOTIFICATIONS',
              url: '/?view=notifications',
            },
          }).catch(() => {});
        }
      } catch {
        // silencieux hors-ligne
      }
    };

    const onVisibilityGlobal = () => {
      if (document.visibilityState === 'visible') void pollGlobalNotifications();
    };
    document.addEventListener('visibilitychange', onVisibilityGlobal);

    void pollGlobalNotifications();
    const timer = window.setInterval(pollGlobalNotifications, 7000);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibilityGlobal);
      window.clearInterval(timer);
    };
  }, [isAuthenticated, notifEnabled]);

  // Auto-fermeture douce quand une seule bannière est affichée et non survolée/déroulée
  useEffect(() => {
    if (items.length !== 1 || isExpanded || isHovered) return;
    const durationMs = items[0]?.kind === 'ai_creation' ? 10500 : 8500;
    const t = window.setTimeout(() => {
      setItems((prev) => (prev.length === 1 ? [] : prev));
    }, durationMs);
    return () => window.clearTimeout(t);
  }, [items, isExpanded, isHovered]);

  const handleOpenItem = useCallback(
    (item: HeadsUpNotificationItem) => {
      setItems((prev) => prev.filter((x) => x.id !== item.id));
      if (items.length <= 2) setIsExpanded(false);

      if (item.kind === 'cliptok') {
        if (onOpenClipTok) {
          onOpenClipTok({
            convId: item.convId,
            targetUserId: item.targetUserId,
            targetName: item.targetName,
            targetAvatar: item.targetAvatar,
            targetPhone: item.targetPhone,
            targetRole: item.targetRole,
          });
        }
      } else if (item.kind === 'ai_creation') {
        try {
          (window as any).__studycloudPendingOpenCreation = {
            creation: item.creationPayload,
            creationId: item.creationId,
            ts: Date.now(),
          };
          if (onOpenCreation) {
            onOpenCreation({
              creationId: item.creationId,
              creationPayload: item.creationPayload,
            });
          }
          window.dispatchEvent(new CustomEvent('switch-mobile-tab', { detail: { tab: 2 } }));
          window.dispatchEvent(
            new CustomEvent('studycloud-open-creation', {
              detail: {
                creation: item.creationPayload,
                creationId: item.creationId,
              },
            })
          );
        } catch {}
      } else {
        onOpenNotificationsCenter(item.section || 'all');
      }
    },
    [items.length, onOpenClipTok, onOpenCreation, onOpenNotificationsCenter]
  );

  const [expandedCards, setExpandedCards] = useState<Record<string, boolean>>({});

  const toggleCardExpand = useCallback((id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setExpandedCards((prev) => ({ ...prev, [id]: !prev[id] }));
  }, []);

  const handleDismiss = useCallback((id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setItems((prev) => {
      const target = prev.find((x) => x.id === id);
      const next = prev.filter((x) => x.id !== id);
      if (target?.convId) {
        PushNotificationService.closeConversationNotifications(target.convId).catch(() => {});
      }
      if (next.length === 0) {
        PushNotificationService.clearAppBadge().catch(() => {});
      }
      if (next.length <= 1) setIsExpanded(false);
      return next;
    });
  }, []);

  if (items.length === 0) return null;

  const visibleItems = isExpanded ? items : [items[0]];
  const hiddenCount = Math.max(0, items.length - 1);
  const topIsCreation = visibleItems[0]?.kind === 'ai_creation';

  const content = (
    <div
      className="fixed top-[max(0.65rem,env(safe-area-inset-top))] inset-x-0 z-[9999999] pointer-events-none flex flex-col items-center px-3 sm:px-4"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      <div className="w-full max-w-[420px] pointer-events-auto space-y-2 animate-fadeIn">
        {/* En-tête du volet déroulé (style tiroir notifications Android / iOS) */}
        {isExpanded && items.length > 1 && (
          <div className={`flex items-center justify-between px-3.5 py-2 shadow-2xl text-white ${
            topIsCreation
              ? 'rounded-none bg-black border border-zinc-800'
              : 'rounded-2xl bg-[#130E20]/95 backdrop-blur-xl border border-[#A855F7]/35'
          }`}>
            <div className="flex items-center gap-2 text-xs font-extrabold">
              <Bell className={`w-3.5 h-3.5 ${topIsCreation ? 'text-emerald-400' : 'text-[#E879F9]'}`} />
              <span>Notifications ({items.length})</span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setIsExpanded(false)}
                className={`px-2.5 py-1 bg-white/10 hover:bg-white/15 text-[11px] font-bold flex items-center gap-1 cursor-pointer transition ${
                  topIsCreation ? 'rounded-none' : 'rounded-full'
                }`}
              >
                <span>Réduire</span>
                <ChevronUp className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setItems([]);
                  setIsExpanded(false);
                }}
                className={`p-1.5 bg-rose-500/20 hover:bg-rose-500/35 text-rose-300 cursor-pointer transition ${
                  topIsCreation ? 'rounded-none' : 'rounded-full'
                }`}
                title="Tout effacer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Liste des bannières Heads-Up (1 en mode compact, toutes en mode déroulé) */}
        <div className={isExpanded ? 'max-h-[62vh] overflow-y-auto space-y-2 pr-0.5' : 'relative'}>
          {/* Effet pile derrière la 1ère carte quand plusieurs notifications sont présentes */}
          {!isExpanded && hiddenCount > 0 && (
            <div
              aria-hidden="true"
              className={
                topIsCreation
                  ? 'absolute inset-x-3 -bottom-1.5 h-4 rounded-none bg-zinc-950 border border-zinc-800 shadow-lg'
                  : 'absolute inset-x-3 -bottom-1.5 h-4 rounded-b-2xl bg-[#1C1530]/90 border border-[#A855F7]/25 shadow-lg'
              }
            />
          )}

          {visibleItems.map((item) => {
            if (item.kind === 'ai_creation') {
              const cleanHeader = stripSparkleSymbols(item.appLabel || 'Studio de Créations') || 'Studio de Créations';
              const cleanTitle = stripSparkleSymbols(item.title) || 'Création prête';
              const cleanBody = stripSparkleSymbols(item.body);

              return (
                <div
                  key={item.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => handleOpenItem(item)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') handleOpenItem(item);
                  }}
                  onTouchStart={(e) => {
                    touchStartYRef.current = e.touches[0]?.clientY ?? null;
                  }}
                  onTouchEnd={(e) => {
                    const startY = touchStartYRef.current;
                    const endY = e.changedTouches[0]?.clientY ?? null;
                    touchStartYRef.current = null;
                    if (startY !== null && endY !== null && startY - endY > 36 && !isExpanded) {
                      setItems((prev) => prev.filter((x) => x.id !== item.id));
                    }
                  }}
                  className="relative w-full rounded-none bg-black border border-zinc-800 shadow-[0_18px_46px_-8px_rgba(0,0,0,0.95)] p-3.5 flex items-start gap-3 cursor-pointer hover:bg-zinc-950 active:scale-[0.99] transition"
                >
                  {/* Icône Livre carrée professionnelle (noir pur + livre blanc, sans violet ni étoiles) */}
                  <div className="shrink-0 mt-0.5 w-10 h-10 rounded-none bg-zinc-950 border border-zinc-800 flex items-center justify-center">
                    <BookOpen className="w-5 h-5 text-white" />
                  </div>

                  {/* Contenu : 1ère ligne verte, tout le reste en blanc pur */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-black uppercase tracking-[0.14em] text-emerald-400 truncate">
                        {cleanHeader}
                      </span>
                      <span className="text-[10px] font-semibold text-white/75 shrink-0">
                        {formatAgo(item.createdAt)}
                      </span>
                    </div>
                    <div className="text-[13px] font-extrabold text-white truncate mt-0.5">
                      {cleanTitle}
                    </div>
                    <p className="text-xs text-white/95 line-clamp-2 leading-snug mt-0.5">
                      {cleanBody}
                    </p>
                  </div>

                  {/* Bouton fermer carré */}
                  <button
                    type="button"
                    onClick={(e) => handleDismiss(item.id, e)}
                    className="p-1 rounded-none text-white/70 hover:text-white hover:bg-zinc-900 transition shrink-0 cursor-pointer"
                    aria-label="Fermer la notification"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            }

            return (
              <div
                key={item.id}
                role="button"
                tabIndex={0}
                onClick={() => handleOpenItem(item)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') handleOpenItem(item);
                }}
                onTouchStart={(e) => {
                  touchStartYRef.current = e.touches[0]?.clientY ?? null;
                }}
                onTouchEnd={(e) => {
                  const startY = touchStartYRef.current;
                  const endY = e.changedTouches[0]?.clientY ?? null;
                  touchStartYRef.current = null;
                  if (startY !== null && endY !== null && startY - endY > 36 && !isExpanded) {
                    setItems((prev) => prev.filter((x) => x.id !== item.id));
                  }
                }}
                className="relative w-full rounded-2xl bg-[#140F22]/95 backdrop-blur-xl border border-[#C084FC]/40 shadow-[0_14px_38px_-8px_rgba(0,0,0,0.75),0_0_24px_-6px_rgba(168,85,247,0.45)] p-3 flex items-start gap-3 cursor-pointer hover:bg-[#1B1430] active:scale-[0.99] transition"
              >
                {/* Avatar expéditeur */}
                <div className="relative shrink-0 mt-0.5">
                  <div className="w-11 h-11 rounded-full overflow-hidden bg-gradient-to-br from-[#A855F7] via-[#C026D3] to-[#EC4899] flex items-center justify-center font-black text-xs text-white shadow-md">
                    {item.avatar ? (
                      <img src={item.avatar} alt={item.title} className="w-full h-full object-cover" />
                    ) : (
                      getInitials(item.title)
                    )}
                  </div>
                  <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full overflow-hidden border border-[#140F22] bg-purple-600 flex items-center justify-center">
                    <MessageCircle className="w-2.5 h-2.5 text-white" />
                  </span>
                </div>

                {/* Contenu (regroupé par expéditeur, déroulable jusqu'aux 5 derniers messages) */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-black uppercase tracking-wider text-[#E879F9] truncate">
                      {item.appLabel || 'StudyCloud'}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {item.unreadCount && item.unreadCount > 1 && (
                        <span className="px-1.5 py-0.5 rounded-full bg-[#FF1E7A] text-white text-[9px] font-black leading-none inline-flex items-start">
                          {item.unreadCount >= 99 ? (
                            <>
                              99<sup className="text-[6.5px] leading-none -mt-0.5">+</sup>
                            </>
                          ) : (
                            item.unreadCount
                          )}
                        </span>
                      )}
                      <span className="text-[10px] font-semibold text-[#A79BC2]">
                        {formatAgo(item.createdAt)}
                      </span>
                    </div>
                  </div>
                  <div className="text-[13px] font-extrabold text-white truncate mt-0.5">{item.title}</div>
                  {item.messages && item.messages.length > 1 ? (
                    <div className="mt-0.5">
                      {expandedCards[item.id] ? (
                        <div className="space-y-1 mt-1">
                          {item.messages.slice(-5).map((msgLine, idx) => (
                            <p
                              key={idx}
                              className="text-xs text-[#E5DCF8] leading-snug bg-white/5 px-2 py-1 rounded-lg border border-white/5 break-words"
                            >
                              {msgLine}
                            </p>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-[#D6CCEC] line-clamp-2 leading-snug">{item.body}</p>
                      )}
                      <button
                        type="button"
                        onClick={(e) => toggleCardExpand(item.id, e)}
                        className="mt-1.5 inline-flex items-center gap-1 text-[10.5px] font-bold text-[#F0ABFC] hover:text-white transition cursor-pointer"
                      >
                        <span>
                          {expandedCards[item.id]
                            ? 'Réduire'
                            : `Dérouler (${Math.min(5, item.messages.length)} derniers messages)`}
                        </span>
                        {expandedCards[item.id] ? (
                          <ChevronUp className="w-3 h-3" />
                        ) : (
                          <ChevronDown className="w-3 h-3" />
                        )}
                      </button>
                    </div>
                  ) : (
                    <p className="text-xs text-[#D6CCEC] line-clamp-2 leading-snug mt-0.5">{item.body}</p>
                  )}
                </div>

                {/* Fermer */}
                <button
                  type="button"
                  onClick={(e) => handleDismiss(item.id, e)}
                  className="p-1 rounded-full text-[#9B8FB8] hover:text-white hover:bg-white/10 transition shrink-0 cursor-pointer"
                  aria-label="Fermer la notification"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>

        {/* Pilule déroulante style smartphone quand plusieurs notifications sont empilées */}
        {!isExpanded && hiddenCount > 0 && (
          <div className="flex justify-center pt-1">
            <button
              type="button"
              onClick={() => setIsExpanded(true)}
              className={
                topIsCreation
                  ? 'px-3.5 py-1 rounded-none bg-black hover:bg-zinc-950 border border-zinc-800 text-[11px] font-extrabold text-white shadow-lg flex items-center gap-1.5 cursor-pointer transition active:scale-95'
                  : 'px-3.5 py-1 rounded-full bg-[#19122B]/95 hover:bg-[#241B3E] backdrop-blur-xl border border-[#C084FC]/45 text-[11px] font-extrabold text-[#F0ABFC] shadow-lg flex items-center gap-1.5 cursor-pointer transition active:scale-95'
              }
            >
              <span>
                +{hiddenCount} autre{hiddenCount > 1 ? 's' : ''} notification{hiddenCount > 1 ? 's' : ''}
              </span>
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(content, document.body);
  }
  return content;
};
