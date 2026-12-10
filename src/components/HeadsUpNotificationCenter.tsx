import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Bell, ChevronDown, ChevronUp, MessageCircle, X, Trash2 } from 'lucide-react';
import { fetchClipTokConversations } from '../services/api';
import { PushNotificationService } from '../services/pushNotifications';
import { decryptTextMessage } from '../utils/cliptokCrypto';
import { playClipTokReceiveSound } from '../utils/cliptokSounds';
import { ClipChatLogo } from './ClipChatLogo';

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

interface HeadsUpNotificationCenterProps {
  isAuthenticated: boolean;
  onOpenClipTok: (detail: {
    convId?: string;
    targetUserId?: string;
    targetName?: string;
    targetAvatar?: string;
    targetPhone?: string;
    targetRole?: string;
  }) => void;
  onOpenNotificationsCenter: (section?: string) => void;
}

export const HeadsUpNotificationCenter: React.FC<HeadsUpNotificationCenterProps> = ({
  isAuthenticated,
  onOpenClipTok,
  onOpenNotificationsCenter,
}) => {
  const [items, setItems] = useState<HeadsUpNotificationItem[]>([]);
  const [isExpanded, setIsExpanded] = useState(false);
  const [notifEnabled, setNotifEnabled] = useState<boolean>(() => isClipTokNotificationsEnabled());
  const [isHovered, setIsHovered] = useState(false);

  const lastSeenMapRef = useRef<Map<string, string>>(new Map());
  const hasBootstrappedRef = useRef<boolean>(false);
  const touchStartYRef = useRef<number | null>(null);

  // Synchroniser l'état ON/OFF avec le commutateur de ClipTokView
  useEffect(() => {
    const onPrefChange = (e: Event) => {
      const enabled = Boolean((e as CustomEvent)?.detail?.enabled);
      setNotifEnabled(enabled);
      if (!enabled) {
        setItems([]);
        setIsExpanded(false);
      }
    };
    window.addEventListener('studycloud_cliptok_notif_pref_changed', onPrefChange);
    return () => window.removeEventListener('studycloud_cliptok_notif_pref_changed', onPrefChange);
  }, []);

  // Écouter les événements manuels/globaux Heads-Up
  useEffect(() => {
    const onPush = (e: Event) => {
      const payload = (e as CustomEvent<HeadsUpNotificationItem>)?.detail;
      if (!payload || !payload.title) return;
      setItems((prev) => {
        const deduped = prev.filter((x) => x.id !== payload.id);
        return [payload, ...deduped].slice(0, 12);
      });
    };
    window.addEventListener('studycloud_headsup_push', onPush);
    return () => window.removeEventListener('studycloud_headsup_push', onPush);
  }, []);

  // Supprimer immédiatement toute bannière et notification système de la discussion que l'utilisateur vient d'ouvrir
  useEffect(() => {
    const onActiveConv = (e: Event) => {
      const cid = String((e as CustomEvent)?.detail?.convId || '');
      if (!cid) return;
      setItems((prev) => prev.filter((x) => x.convId !== cid));
      PushNotificationService.closeConversationNotifications(cid).catch(() => {});
    };
    window.addEventListener('cliptok_active_conv_changed', onActiveConv);
    return () => window.removeEventListener('cliptok_active_conv_changed', onActiveConv);
  }, []);

  // Polling léger en arrière-plan des nouveaux messages ClipTok (bannières Heads-Up + Push OS)
  useEffect(() => {
    if (!isAuthenticated || !notifEnabled) {
      hasBootstrappedRef.current = false;
      lastSeenMapRef.current.clear();
      return;
    }

    let cancelled = false;

    // Enregistrer immédiatement le Service Worker pour que les notifications système (Android/iOS PWA/Desktop) fonctionnent
    PushNotificationService.registerServiceWorker().catch(() => {});

    const pollClipTok = async () => {
      try {
        const res = await fetchClipTokConversations();
        if (cancelled) return;
        const myId = res.me?.id || '';
        const convs = res.conversations || [];

        const totalUnread = Number(res.totalUnread || convs.reduce((acc, c) => acc + (c.unreadCount || 0), 0));

        if (!hasBootstrappedRef.current) {
          // Snapshot initial : ne pas notifier les anciens messages déjà existants
          convs.forEach((c) => {
            if (c.id && c.lastMessageAt) {
              lastSeenMapRef.current.set(c.id, `${c.lastMessageAt}::${c.unreadCount}`);
            }
          });
          if (res.delmasMeta?.lastAiMessageId) {
            lastSeenMapRef.current.set('delmas-ia', `${res.delmasMeta.lastAiMessageId}::${res.delmasMeta.lastAiMessageAt}`);
          }
          hasBootstrappedRef.current = true;
          if (totalUnread === 0) {
            PushNotificationService.clearAppBadge().catch(() => {});
          }
          return;
        }

        const activeOpenConvId = (window as any).__cliptokActiveConvId || '';
        const isPageVisible = document.visibilityState === 'visible';
        if (totalUnread === 0) {
          PushNotificationService.clearAppBadge().catch(() => {});
          window.dispatchEvent(new CustomEvent('studycloud_cliptok_badge_sync', { detail: { totalUnread: 0, restored: true } }));
        }

        for (const conv of convs) {
          if (!conv.id || !conv.lastMessageAt) continue;
          const sig = `${conv.lastMessageAt}::${conv.unreadCount}`;
          const prevSig = lastSeenMapRef.current.get(conv.id);
          lastSeenMapRef.current.set(conv.id, sig);

          if (prevSig === sig) continue;
          const isSelfConv = Boolean(conv.isSelf) || (myId && conv.peerId === myId);
          // Pour une conversation normale, notifier uniquement les messages non lus d'autrui.
          // Pour sa propre conversation "(vous)", notifier si un nouveau message arrive (ex: depuis un autre appareil).
          if (!isSelfConv) {
            if (conv.unreadCount <= 0) {
              PushNotificationService.closeConversationNotifications(conv.id).catch(() => {});
              continue;
            }
            if (myId && conv.lastMessageSenderId === myId) continue;
          }

          // Ne pas afficher la bannière in-app si l'utilisateur lit déjà cette discussion à l'écran
          const isReadingThisNow = isPageVisible && activeOpenConvId && activeOpenConvId === conv.id;
          if (isReadingThisNow) continue;

          // Déchiffrer silencieusement jusqu'aux 5 derniers messages non lus de cette personne
          const decryptLine = async (raw: string): Promise<string> => {
            const clean = String(raw || '').trim();
            if (!clean) return 'Nouveau message ClipChat';
            if (clean.startsWith('enc1:') && conv.encryptionKey) {
              return (await decryptTextMessage(clean, conv.encryptionKey)) || 'Nouveau message ClipChat';
            }
            return clean;
          };

          const rawRecent = Array.isArray(conv.recentUnreadMessages) && conv.recentUnreadMessages.length > 0
            ? conv.recentUnreadMessages.slice(-5)
            : [conv.lastMessageText || 'Nouveau message ClipChat'];
          const decryptedLines = (await Promise.all(rawRecent.map(decryptLine))).filter(Boolean).slice(-5);
          const previewText = decryptedLines[decryptedLines.length - 1] || 'Nouveau message ClipChat';

          playClipTokReceiveSound();

          // Un nouveau message vient d'arriver : réafficher le badge avec TOUS les messages non lus (comportement WhatsApp)
          window.dispatchEvent(
            new CustomEvent('studycloud_cliptok_badge_sync', { detail: { totalUnread, restored: true } })
          );

          setItems((prev) => {
            const existingSame = prev.find((x) => x.convId === conv.id);
            let mergedLines = decryptedLines;
            if (decryptedLines.length <= 1 && existingSame) {
              const prevMsgs = existingSame.messages && existingSame.messages.length > 0
                ? existingSame.messages
                : [existingSame.body];
              mergedLines = [...prevMsgs, previewText].slice(-5);
            }
            const notifItem: HeadsUpNotificationItem = {
              id: `ct_${conv.id}`,
              title: conv.peerName || 'ClipChat',
              body: previewText,
              messages: mergedLines.slice(-5),
              unreadCount: Math.max(conv.unreadCount || 0, mergedLines.length),
              appLabel: 'ClipChat',
              avatar: conv.peerAvatar || '',
              createdAt: Date.now(),
              kind: 'cliptok',
              convId: conv.id,
              targetUserId: conv.peerId,
              targetName: conv.peerName,
              targetAvatar: conv.peerAvatar,
              targetPhone: conv.peerPhone,
              targetRole: conv.peerRole,
            };
            const withoutSameConv = prev.filter((x) => x.convId !== conv.id);
            return [notifItem, ...withoutSameConv].slice(0, 12);
          });

          // Notification système groupée par expéditeur (déroulable avec les 5 derniers messages) + badge icône
          PushNotificationService.showGroupedChatNotification({
            convId: conv.id,
            senderName: conv.peerName || 'ClipChat',
            latestText: previewText,
            recentMessages: decryptedLines,
            unreadCount: Math.max(conv.unreadCount || 1, decryptedLines.length),
            totalUnread,
            icon: conv.peerAvatar && conv.peerAvatar.startsWith('http') ? conv.peerAvatar : '/icons/clipchat-logo.png',
            badge: '/icons/icon-72x72.png',
            data: {
              type: 'OPEN_CLIPTOK',
              convId: conv.id,
              targetUserId: conv.peerId,
              targetName: conv.peerName,
              targetAvatar: conv.peerAvatar,
              targetPhone: conv.peerPhone,
              targetRole: conv.peerRole,
              url: `/?open=cliptok&convId=${encodeURIComponent(conv.id)}`,
            },
          }).catch(() => {});
        }

        // Notifier également quand Assistant Delmas envoie une nouvelle réponse (sauf si l'utilisateur est déjà dedans)
        if (res.delmasMeta?.lastAiMessageId) {
          const dSig = `${res.delmasMeta.lastAiMessageId}::${res.delmasMeta.lastAiMessageAt}`;
          const prevDSig = lastSeenMapRef.current.get('delmas-ia');
          lastSeenMapRef.current.set('delmas-ia', dSig);
          const isReadingDelmas = isPageVisible && activeOpenConvId === 'delmas-ia';
          if (prevDSig !== dSig && !isReadingDelmas) {
            const aiText = String(res.delmasMeta.lastAiMessageText || 'Nouvelle réponse IA').replace(/[#*_`]+/g, '').trim() || 'Nouvelle réponse IA';
            playClipTokReceiveSound();
            setItems((prev) => {
              const old = prev.find((x) => x.convId === 'delmas-ia');
              const prevLines = old?.messages && old.messages.length > 0 ? old.messages : old?.body ? [old.body] : [];
              const merged = [...prevLines, aiText].slice(-5);
              const notifItem: HeadsUpNotificationItem = {
                id: 'ct_delmas-ia',
                title: 'Assistant Delmas',
                body: aiText,
                messages: merged,
                unreadCount: (old?.unreadCount || 0) + 1,
                appLabel: 'ClipChat',
                avatar: '',
                createdAt: Date.now(),
                kind: 'cliptok',
                convId: 'delmas-ia',
                targetName: 'Assistant Delmas',
              };
              return [notifItem, ...prev.filter((x) => x.convId !== 'delmas-ia')].slice(0, 12);
            });
            PushNotificationService.showGroupedChatNotification({
              convId: 'delmas-ia',
              senderName: 'Assistant Delmas',
              latestText: aiText,
              unreadCount: 1,
              totalUnread: Math.max(1, totalUnread + 1),
              icon: '/icons/clipchat-logo.png',
              badge: '/icons/icon-72x72.png',
              data: {
                type: 'OPEN_CLIPTOK',
                convId: 'delmas-ia',
                url: '/?open=cliptok&convId=delmas-ia',
              },
            }).catch(() => {});
          }
        }
      } catch {
        // silencieux hors-ligne
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') pollClipTok();
    };
    document.addEventListener('visibilitychange', onVisibility);

    pollClipTok();
    const timer = window.setInterval(pollClipTok, 4500);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(timer);
    };
  }, [isAuthenticated, notifEnabled]);

  // Auto-fermeture douce quand une seule bannière est affichée et non survolée/déroulée
  useEffect(() => {
    if (items.length !== 1 || isExpanded || isHovered) return;
    const t = window.setTimeout(() => {
      setItems((prev) => (prev.length === 1 ? [] : prev));
    }, 8500);
    return () => window.clearTimeout(t);
  }, [items, isExpanded, isHovered]);

  const handleOpenItem = useCallback(
    (item: HeadsUpNotificationItem) => {
      setItems((prev) => prev.filter((x) => x.id !== item.id));
      if (items.length <= 2) setIsExpanded(false);

      if (item.kind === 'cliptok') {
        onOpenClipTok({
          convId: item.convId,
          targetUserId: item.targetUserId,
          targetName: item.targetName,
          targetAvatar: item.targetAvatar,
          targetPhone: item.targetPhone,
          targetRole: item.targetRole,
        });
      } else if (item.kind === 'ai_creation') {
        try {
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
    [items.length, onOpenClipTok, onOpenNotificationsCenter]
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
        window.dispatchEvent(new CustomEvent('studycloud_cliptok_badge_sync', { detail: { dismissed: true } }));
      }
      if (next.length <= 1) setIsExpanded(false);
      return next;
    });
  }, []);

  if (items.length === 0) return null;

  const visibleItems = isExpanded ? items : [items[0]];
  const hiddenCount = Math.max(0, items.length - 1);

  return (
    <div
      className="fixed top-[max(0.65rem,env(safe-area-inset-top))] inset-x-0 z-[200050] pointer-events-none flex flex-col items-center px-3 sm:px-4"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      <div className="w-full max-w-[420px] pointer-events-auto space-y-2 animate-fadeIn">
        {/* En-tête du volet déroulé (style tiroir notifications Android / iOS) */}
        {isExpanded && items.length > 1 && (
          <div className="flex items-center justify-between px-3.5 py-2 rounded-2xl bg-[#130E20]/95 backdrop-blur-xl border border-[#A855F7]/35 shadow-2xl text-white">
            <div className="flex items-center gap-2 text-xs font-extrabold">
              <Bell className="w-3.5 h-3.5 text-[#E879F9]" />
              <span>Notifications ({items.length})</span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setIsExpanded(false)}
                className="px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/15 text-[11px] font-bold flex items-center gap-1 cursor-pointer transition"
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
                className="p-1.5 rounded-full bg-rose-500/20 hover:bg-rose-500/35 text-rose-300 cursor-pointer transition"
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
              className="absolute inset-x-3 -bottom-1.5 h-4 rounded-b-2xl bg-[#1C1530]/90 border border-[#A855F7]/25 shadow-lg"
            />
          )}

          {visibleItems.map((item) => (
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
                <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full overflow-hidden border border-[#140F22] flex items-center justify-center">
                  <ClipChatLogo className="w-full h-full rounded-full" />
                </span>
              </div>

              {/* Contenu (regroupé par expéditeur, déroulable jusqu'aux 5 derniers messages) */}
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-black uppercase tracking-wider text-[#E879F9] truncate">
                    {item.appLabel || 'ClipChat'}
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
          ))}
        </div>

        {/* Pilule déroulante style smartphone quand plusieurs notifications sont empilées */}
        {!isExpanded && hiddenCount > 0 && (
          <div className="flex justify-center pt-1">
            <button
              type="button"
              onClick={() => setIsExpanded(true)}
              className="px-3.5 py-1 rounded-full bg-[#19122B]/95 hover:bg-[#241B3E] backdrop-blur-xl border border-[#C084FC]/45 text-[11px] font-extrabold text-[#F0ABFC] shadow-lg flex items-center gap-1.5 cursor-pointer transition active:scale-95"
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
};
