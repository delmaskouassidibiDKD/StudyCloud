import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  ArrowLeft,
  Search,
  Plus,
  Send,
  Image as ImageIcon,
  X,
  Check,
  CheckCheck,
  Star,
  Store,
  Users,
  MessageCircle,
  Sparkles,
  User,
  Phone,
  RefreshCw,
  SquarePen,
  ShoppingBag,
  MoreVertical,
  Paperclip,
  Loader2,
  ZoomIn,
  Smile,
  Mic,
  Camera,
  Zap,
  Moon,
  Sun,
  Bell,
  BellOff,
  FileText,
  Film,
  Lock,
  LogOut,
  ShieldAlert,
} from 'lucide-react';
import {
  ClipTokConversation,
  ClipTokMessage,
  ClipTokContact,
  fetchClipTokConversations,
  fetchClipTokContacts,
  openClipTokConversation,
  fetchClipTokMessages,
  sendClipTokMessage,
  toggleClipTokFavorite,
  uploadClipTokAttachment,
} from '../services/api';
import { MarketplaceProductItem } from './MarketplaceStorefront';
import { useBackHandler } from '../services/backNavigation';
import { validateFilesForStrictSafeMenuAsync } from '../services/fileTypeValidator';
import { encryptVoiceBlob } from '../utils/cliptokCrypto';
import {
  isClipTokNotificationsEnabled,
  toggleClipTokNotificationsPref,
  pushInAppHeadsUp,
} from './HeadsUpNotificationCenter';
import { ClipTokVoicePlayer } from './cliptok/ClipTokVoicePlayer';
import { ClipTokAttachmentCard } from './cliptok/ClipTokAttachmentCard';
import { ClipTokVoiceRecorderBar } from './cliptok/ClipTokVoiceRecorderBar';
import { isWallpaperAvatarPollution } from '../utils/wallpaperHelper';

export interface ClipTokInitialTarget {
  targetUserId: string;
  targetName: string;
  targetAvatar?: string;
  targetPhone?: string;
  targetRole?: string;
  conversationId?: string;
  product?: MarketplaceProductItem;
}

interface ClipTokViewProps {
  isOpen: boolean;
  isSidebarHidden?: boolean;
  embedded?: boolean;
  actorUserId?: string;
  sellerQuickReplies?: Array<{ id: string; shortcut: string; title: string; body: string }>;
  productsList: MarketplaceProductItem[];
  initialTarget?: ClipTokInitialTarget | null;
  onClose: () => void;
  onUnreadChange?: (count: number) => void;
  onConversationsCountChange?: (count: number) => void;
  onSelectProduct?: (item: MarketplaceProductItem) => void;
  triggerToast?: (msg: string) => void;
}

const CLIPTOK_QUICK_EMOJIS = [
  '😀', '😂', '😍', '🥰', '🙏', '👍', '👏', '🔥',
  '❤️', '🎉', '🤝', '📦', '🛍️', '💰', '✨', '💯',
  '✅', '👌', '😅', '😢', '😮', '🚚', '💳', '📞',
];

type ClipTokRailTab = 'chats' | 'boutiques' | 'produits' | 'reseau' | 'profil';
type ChatFilter = 'all' | 'unread' | 'favorites' | 'boutiques';

const AVATAR_GRADIENTS = [
  'from-[#A855F7] via-[#C026D3] to-[#EC4899]',
  'from-[#8B5CF6] via-[#A855F7] to-[#D946EF]',
  'from-[#C026D3] via-[#DB2777] to-[#F43F5E]',
  'from-[#7C3AED] via-[#9333EA] to-[#C026D3]',
  'from-[#A21CAF] via-[#C026D3] to-[#E879F9]',
];

function getInitials(name: string): string {
  const clean = (name || 'SC').trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return clean.substring(0, 2).toUpperCase();
}

function getGradientForId(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = (hash * 31 + id.charCodeAt(i)) % AVATAR_GRADIENTS.length;
  }
  return AVATAR_GRADIENTS[Math.abs(hash) % AVATAR_GRADIENTS.length];
}

function formatShortTime(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso.includes('T') ? iso : `${iso.replace(' ', 'T')}Z`);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) {
    return d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (
    d.getFullYear() === yesterday.getFullYear() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getDate() === yesterday.getDate()
  ) {
    return 'Hier';
  }
  const diffDays = Math.floor((now.getTime() - d.getTime()) / 86400000);
  if (diffDays < 7) {
    return d.toLocaleDateString('fr-FR', { weekday: 'short' });
  }
  return d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' });
}

function formatDateChip(iso?: string): string {
  if (!iso) return "Aujourd'hui";
  const d = new Date(iso.includes('T') ? iso : `${iso.replace(' ', 'T')}Z`);
  if (Number.isNaN(d.getTime())) return "Aujourd'hui";
  const now = new Date();
  if (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  ) {
    return "Aujourd'hui";
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (
    d.getFullYear() === yesterday.getFullYear() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getDate() === yesterday.getDate()
  ) {
    return 'Hier';
  }
  return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
}

/**
 * Motif de fond discret violet/sombre pour la fenêtre de discussion desktop (inspiré Image 6 + palette Image 5)
 */
const CLIPTOK_CHAT_WALLPAPER_STYLE: React.CSSProperties = {
  backgroundColor: '#0C0915',
  backgroundImage: `radial-gradient(circle at 20% 20%, rgba(168, 85, 247, 0.11) 0%, transparent 45%),
    radial-gradient(circle at 82% 78%, rgba(236, 72, 153, 0.09) 0%, transparent 45%),
    radial-gradient(rgba(192, 132, 252, 0.08) 1px, transparent 1px)`,
  backgroundSize: '100% 100%, 100% 100%, 26px 26px',
};

const CLIPTOK_CHAT_WALLPAPER_LIGHT_STYLE: React.CSSProperties = {
  backgroundColor: '#F3EFFA',
  backgroundImage: `radial-gradient(circle at 18% 18%, rgba(168, 85, 247, 0.08) 0%, transparent 46%),
    radial-gradient(circle at 84% 80%, rgba(236, 72, 153, 0.07) 0%, transparent 46%),
    radial-gradient(rgba(147, 51, 234, 0.11) 1px, transparent 1px)`,
  backgroundSize: '100% 100%, 100% 100%, 24px 24px',
};

function pickBestVoiceMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return 'audio/webm';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4;codecs=mp4a.40.2',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  return candidates.find((c) => MediaRecorder.isTypeSupported(c)) || '';
}

function readVideoDurationSeconds(file: File): Promise<number> {
  return new Promise((resolve) => {
    try {
      const url = URL.createObjectURL(file);
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.muted = true;
      video.onloadedmetadata = () => {
        const dur = Number.isFinite(video.duration) ? video.duration : 0;
        URL.revokeObjectURL(url);
        resolve(dur);
      };
      video.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(0);
      };
      video.src = url;
    } catch {
      resolve(0);
    }
  });
}

function downsampleWaveform(samples: number[], targetCount = 28): number[] {
  if (!samples || samples.length === 0) {
    return Array.from({ length: targetCount }, (_, i) => Number((0.25 + ((i * 19) % 55) / 100).toFixed(2)));
  }
  if (samples.length <= targetCount) {
    return samples.map((v) => Number(Math.max(0.14, Math.min(1, v)).toFixed(2)));
  }
  const out: number[] = [];
  const step = samples.length / targetCount;
  for (let i = 0; i < targetCount; i++) {
    const start = Math.floor(i * step);
    const end = Math.max(start + 1, Math.floor((i + 1) * step));
    let sum = 0;
    for (let j = start; j < end && j < samples.length; j++) sum += samples[j];
    out.push(Number(Math.max(0.14, Math.min(1, sum / Math.max(1, end - start))).toFixed(2)));
  }
  return out;
}

function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
}

export const ClipTokView: React.FC<ClipTokViewProps> = ({
  isOpen,
  isSidebarHidden = false,
  embedded = false,
  actorUserId,
  sellerQuickReplies = [],
  productsList,
  initialTarget,
  onClose,
  onUnreadChange,
  onConversationsCountChange,
  onSelectProduct,
  triggerToast,
}) => {
  const [me, setMe] = useState<{ id: string; name: string; avatar: string; phone: string; isShop?: boolean; shopName?: string } | null>(null);
  const [conversations, setConversations] = useState<ClipTokConversation[]>([]);
  const [contacts, setContacts] = useState<ClipTokContact[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ClipTokMessage[]>([]);

  const [railTab, setRailTab] = useState<ClipTokRailTab>('chats');
  const [chatFilter, setChatFilter] = useState<ChatFilter>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [inChatSearch, setInChatSearch] = useState('');
  const [showInChatSearch, setShowInChatSearch] = useState(false);

  const [isLoadingConvs, setIsLoadingConvs] = useState(false);
  const [isLoadingMsgs, setIsLoadingMsgs] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [isNewChatModalOpen, setIsNewChatModalOpen] = useState(false);
  const [newChatSearch, setNewChatSearch] = useState('');

  const [draftText, setDraftText] = useState('');
  const [pendingImage, setPendingImage] = useState<{ base64: string; name: string } | null>(null);
  const [pendingFile, setPendingFile] = useState<{
    file: File;
    kind: 'image' | 'video' | 'document';
    previewUrl?: string;
    durationSec?: number;
  } | null>(null);
  const [securityBlockedMsg, setSecurityBlockedMsg] = useState<string | null>(null);
  const [attachedProduct, setAttachedProduct] = useState<MarketplaceProductItem | null>(null);
  const [zoomedImageUrl, setZoomedImageUrl] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false);

  // Thème ClipTok Business (Sombre par défaut, bascule Sombre / Clair dans Mon Profil)
  const [cliptokTheme, setCliptokTheme] = useState<'dark' | 'light'>(() => {
    try {
      return localStorage.getItem('cliptok_theme') === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });
  const isLight = cliptokTheme === 'light';

  // Notifications Heads-Up & Push (bouton glisser dans Mon Profil)
  const [notificationsEnabled, setNotificationsEnabled] = useState<boolean>(() => isClipTokNotificationsEnabled());

  // Enregistreur vocal chiffré AES-256-GCM (Images 2 & 3)
  const [voiceMode, setVoiceMode] = useState<'idle' | 'holding' | 'locked'>('idle');
  const [isVoicePaused, setIsVoicePaused] = useState(false);
  const [voiceElapsedSec, setVoiceElapsedSec] = useState(0);
  const [voiceWaveform, setVoiceWaveform] = useState<number[]>([]);
  const [voiceSlideX, setVoiceSlideX] = useState(0);
  const [voiceSlideY, setVoiceSlideY] = useState(0);
  const [isSendingVoice, setIsSendingVoice] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const textInputRef = useRef<HTMLInputElement | null>(null);
  const mobileTextInputRef = useRef<HTMLInputElement | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const voiceStreamRef = useRef<MediaStream | null>(null);
  const voiceChunksRef = useRef<Blob[]>([]);
  const voiceAudioCtxRef = useRef<AudioContext | null>(null);
  const voiceAnalyserTimerRef = useRef<number | null>(null);
  const voiceTimerRef = useRef<number | null>(null);
  const voiceAllSamplesRef = useRef<number[]>([]);
  const voiceHoldStartRef = useRef<{ x: number; y: number; ts: number } | null>(null);
  const voiceMimeRef = useRef<string>('audio/webm');
  const voiceElapsedRef = useRef<number>(0);
  const voicePausedRef = useRef<boolean>(false);
  const voiceActionRef = useRef<'none' | 'send' | 'cancel'>('none');

  const myUserId = actorUserId || me?.id || '';

  // Avatar résolu : Logo boutique (si boutique avec logo) -> Photo compte utilisateur -> Initiales
  const myResolvedAvatar = useMemo(() => {
    const serverAv = String(me?.avatar || '').trim();
    if (serverAv && !isWallpaperAvatarPollution(serverAv)) return serverAv;
    try {
      const localAv = String(localStorage.getItem('unifolder_user_avatar') || '').trim();
      if (localAv && !isWallpaperAvatarPollution(localAv)) return localAv;
    } catch {}
    return '';
  }, [me?.avatar]);

  // Signaler au centre Heads-Up quelle discussion est actuellement ouverte à l'écran
  useEffect(() => {
    if (typeof window === 'undefined') return;
    (window as any).__cliptokActiveConvId = isOpen && activeConvId ? activeConvId : '';
    return () => {
      if ((window as any).__cliptokActiveConvId === activeConvId) {
        (window as any).__cliptokActiveConvId = '';
      }
    };
  }, [isOpen, activeConvId]);

  // Synchroniser l'état notifications si modifié ailleurs
  useEffect(() => {
    const onPref = (e: Event) => {
      setNotificationsEnabled(Boolean((e as CustomEvent)?.detail?.enabled));
    };
    window.addEventListener('studycloud_cliptok_notif_pref_changed', onPref);
    return () => window.removeEventListener('studycloud_cliptok_notif_pref_changed', onPref);
  }, []);

  const handleToggleTheme = () => {
    const next: 'dark' | 'light' = cliptokTheme === 'dark' ? 'light' : 'dark';
    setCliptokTheme(next);
    try {
      localStorage.setItem('cliptok_theme', next);
    } catch {}
  };

  const handleToggleNotifications = async () => {
    const next = !notificationsEnabled;
    const result = await toggleClipTokNotificationsPref(next);
    setNotificationsEnabled(result.enabled);
    if (result.enabled) {
      pushInAppHeadsUp({
        title: 'ClipTok Business',
        body:
          result.permission === 'granted'
            ? 'Notifications Push & bannières Heads-Up activées ! Cliquez pour revenir dans ClipTok.'
            : 'Bannières Heads-Up dans StudyCloud activées ! (Autorisez aussi les notifications dans votre navigateur pour les recevoir en arrière-plan.)',
        appLabel: 'Notifications activées',
        avatar: myResolvedAvatar,
        kind: 'cliptok',
        convId: activeConvId || undefined,
      });
    } else if (triggerToast) {
      triggerToast('Notifications ClipTok désactivées.');
    }
  };

  // Suivi responsive mobile + ouverture clavier virtuel fluide
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 767px)');
    const updateViewport = () => setIsMobileViewport(mq.matches);
    updateViewport();
    mq.addEventListener?.('change', updateViewport);

    const handleKbChange = (ev: Event) => {
      const detail = (ev as CustomEvent<{ kbH?: number }>).detail;
      const open = Number(detail?.kbH || 0) > 60;
      setIsKeyboardOpen(open);
      if (open) {
        window.requestAnimationFrame(() => {
          messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
        });
      }
    };
    window.addEventListener('sc-keyboard-change', handleKbChange);
    return () => {
      mq.removeEventListener?.('change', updateViewport);
      window.removeEventListener('sc-keyboard-change', handleKbChange);
    };
  }, []);

  // Bouton retour mobile : ferme image zoomée -> emoji -> modal nouveau chat -> conversation active -> ferme ClipTok
  useBackHandler(
    isOpen && (!embedded || Boolean(zoomedImageUrl || isNewChatModalOpen || showEmojiPicker || (activeConvId && isMobileViewport))),
    () => {
      if (zoomedImageUrl) {
        setZoomedImageUrl(null);
      } else if (showEmojiPicker) {
        setShowEmojiPicker(false);
      } else if (isNewChatModalOpen) {
        setIsNewChatModalOpen(false);
      } else if (activeConvId && isMobileViewport) {
        setActiveConvId(null);
      } else if (!embedded) {
        onClose();
      }
    },
    embedded ? 'cliptok-embedded-overlay' : 'cliptok-overlay'
  );

  // Boutiques uniques extraites de la Marketplace pour démarrer facilement des discussions
  const marketShops = useMemo(() => {
    const map = new Map<
      string,
      {
        id: string;
        name: string;
        avatar: string;
        phone: string;
        school?: string;
        filiere?: string;
        productCount: number;
        sampleProduct: MarketplaceProductItem;
      }
    >();
    productsList.forEach((p) => {
      const sId = String(p.sellerId || p.seller_id || '').trim();
      if (!sId) return;
      const sName = p.sellerName || p.seller_name || 'Boutique StudyCloud';
      const existing = map.get(sId);
      if (existing) {
        existing.productCount += 1;
      } else {
        map.set(sId, {
          id: sId,
          name: sName,
          avatar: p.sellerAvatarUrl || p.seller_avatar_url || '',
          phone: p.sellerPhone || p.seller_phone || '',
          school: p.sellerSchool || p.seller_school,
          filiere: p.sellerFiliere || p.seller_filiere,
          productCount: 1,
          sampleProduct: p,
        });
      }
    });
    return Array.from(map.values());
  }, [productsList]);

  // Charger les conversations depuis D1
  const loadConversations = useCallback(
    async (silent = false) => {
      if (!silent) setIsLoadingConvs(true);
      try {
        const res = await fetchClipTokConversations();
        if (res.me) setMe(res.me);
        setConversations(res.conversations);
        setErrorMsg(null);
        if (onUnreadChange) onUnreadChange(res.totalUnread);
        if (onConversationsCountChange) onConversationsCountChange(res.conversations.length);
      } catch (err: any) {
        if (!silent) {
          setErrorMsg(err?.message || 'Connectez-vous pour utiliser ClipTok.');
        }
      } finally {
        if (!silent) setIsLoadingConvs(false);
      }
    },
    [onUnreadChange, onConversationsCountChange]
  );

  // Charger les messages d'une conversation
  const loadMessages = useCallback(
    async (convId: string, silent = false) => {
      if (!silent) setIsLoadingMsgs(true);
      try {
        const res = await fetchClipTokMessages(convId);
        setMessages(res.messages);
        if (res.conversation) {
          setConversations((prev) =>
            prev.map((c) => (c.id === convId ? { ...c, ...res.conversation, unreadCount: 0 } : c))
          );
        }
      } catch (err: any) {
        if (!silent && triggerToast) {
          triggerToast(err?.message || 'Erreur lors du chargement des messages.');
        }
      } finally {
        if (!silent) setIsLoadingMsgs(false);
      }
    },
    [triggerToast]
  );

  // Charger les contacts StudyCloud
  const loadContacts = useCallback(async (q = '') => {
    try {
      const list = await fetchClipTokContacts(q);
      setContacts(list);
    } catch {
      // ignore
    }
  }, []);

  // Ouvrir ou démarrer une discussion avec un vendeur / client
  const handleStartConversation = useCallback(
    async (target: {
      id: string;
      name: string;
      avatar?: string;
      phone?: string;
      role?: string;
      product?: MarketplaceProductItem;
    }) => {
      try {
        setIsNewChatModalOpen(false);
        setRailTab('chats');
        const prodImg = target.product
          ? target.product.imageUrls?.[0] || target.product.imageUrl || ''
          : '';
        const conv = await openClipTokConversation({
          targetUserId: target.id,
          targetName: target.name,
          targetAvatar: target.avatar || '',
          targetPhone: target.phone || '',
          targetRole: target.role || 'boutique',
          productId: target.product?.id || '',
          productTitle: target.product?.title || '',
          productPrice: target.product?.price || '',
          productImage: prodImg,
        });

        setConversations((prev) => {
          const exists = prev.some((c) => c.id === conv.id);
          return exists ? prev.map((c) => (c.id === conv.id ? conv : c)) : [conv, ...prev];
        });
        setActiveConvId(conv.id);
        if (target.product) {
          setAttachedProduct(target.product);
        }
        await loadMessages(conv.id, false);
        setTimeout(() => textInputRef.current?.focus(), 120);
      } catch (err: any) {
        const msg = err?.message || "Impossible d'ouvrir la discussion ClipTok.";
        setErrorMsg(msg);
        if (triggerToast) triggerToast(msg);
      }
    },
    [loadMessages, triggerToast]
  );

  // Initialisation à l'ouverture de ClipTok
  useEffect(() => {
    if (!isOpen) return;
    loadConversations(false);
    loadContacts('');
  }, [isOpen, loadConversations, loadContacts]);

  // Gérer une cible initiale (ex: clic sur "Discuter sur ClipTok" ou clic sur une notification Heads-Up)
  useEffect(() => {
    if (!isOpen || !initialTarget) return;
    if (initialTarget.conversationId && !initialTarget.targetUserId) {
      setRailTab('chats');
      setActiveConvId(initialTarget.conversationId);
      return;
    }
    if (!initialTarget.targetUserId) return;
    handleStartConversation({
      id: initialTarget.targetUserId,
      name: initialTarget.targetName,
      avatar: initialTarget.targetAvatar,
      phone: initialTarget.targetPhone,
      role: initialTarget.targetRole || 'boutique',
      product: initialTarget.product,
    });
  }, [isOpen, initialTarget, handleStartConversation]);

  // Charger les messages quand la conversation active change
  useEffect(() => {
    if (!isOpen || !activeConvId) return;
    setShowInChatSearch(false);
    setInChatSearch('');
    loadMessages(activeConvId, false);
  }, [isOpen, activeConvId, loadMessages]);

  // Polling temps réel léger pendant que ClipTok est ouvert
  useEffect(() => {
    if (!isOpen) return;
    const convTimer = window.setInterval(() => loadConversations(true), 6000);
    const msgTimer = activeConvId
      ? window.setInterval(() => loadMessages(activeConvId, true), 3500)
      : null;
    return () => {
      window.clearInterval(convTimer);
      if (msgTimer) window.clearInterval(msgTimer);
    };
  }, [isOpen, activeConvId, loadConversations, loadMessages]);

  // Recherche contacts live dans le modal Nouveau Chat / onglet Réseau
  useEffect(() => {
    if (!isOpen) return;
    const q = isNewChatModalOpen ? newChatSearch : railTab === 'reseau' ? searchTerm : '';
    const t = window.setTimeout(() => loadContacts(q), 240);
    return () => window.clearTimeout(t);
  }, [isOpen, isNewChatModalOpen, newChatSearch, railTab, searchTerm, loadContacts]);

  // Scroll auto vers le dernier message
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, activeConvId]);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConvId) || null,
    [conversations, activeConvId]
  );

  const totalUnread = useMemo(
    () => conversations.reduce((sum, c) => sum + (c.unreadCount || 0), 0),
    [conversations]
  );

  // Conversations filtrées selon recherche + pilules (Toutes, Non lues, Favoris, Boutiques)
  const filteredConversations = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return conversations.filter((c) => {
      if (chatFilter === 'unread' && !(c.unreadCount > 0)) return false;
      if (chatFilter === 'favorites' && !c.isFavorite) return false;
      if (chatFilter === 'boutiques' && c.peerRole !== 'boutique') return false;
      if (!q) return true;
      return (
        c.peerName.toLowerCase().includes(q) ||
        c.lastMessageText.toLowerCase().includes(q) ||
        c.peerPhone.toLowerCase().includes(q) ||
        (c.productTitle || '').toLowerCase().includes(q)
      );
    });
  }, [conversations, chatFilter, searchTerm]);

  // Contacts rapides horizontaux (Style Image 5 : boutiques + contacts actifs)
  const quickCircleContacts = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ id: string; name: string; avatar: string; phone: string; role: string; online: boolean }> = [];

    conversations.forEach((c) => {
      if (!seen.has(c.peerId)) {
        seen.add(c.peerId);
        list.push({
          id: c.peerId,
          name: c.peerName.replace(' (vous)', ''),
          avatar: c.peerAvatar,
          phone: c.peerPhone,
          role: c.peerRole,
          online: true,
        });
      }
    });

    marketShops.forEach((s) => {
      if (!seen.has(s.id)) {
        seen.add(s.id);
        list.push({
          id: s.id,
          name: s.name,
          avatar: s.avatar,
          phone: s.phone,
          role: 'boutique',
          online: true,
        });
      }
    });

    contacts.forEach((u) => {
      if (!seen.has(u.id)) {
        seen.add(u.id);
        list.push({
          id: u.id,
          name: u.name,
          avatar: u.avatar,
          phone: u.phone,
          role: u.role,
          online: u.role === 'boutique',
        });
      }
    });

    return list.slice(0, 12);
  }, [conversations, marketShops, contacts]);

  // Sélection sécurisée de fichier (Images, Vidéos <= 60s, Word, PDF, Excel, PPT, TXT — bloque logiciels/archives comme Partager)
  const handlePickSafeFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setSecurityBlockedMsg(null);

    try {
      const validation = await validateFilesForStrictSafeMenuAsync([file], 'ClipTok Business');
      if (validation.rejectedFiles.length > 0 || validation.validFiles.length === 0) {
        const reason =
          validation.rejectedFiles[0]?.reason ||
          'Fichier bloqué par sécurité : seuls les images, vidéos (≤ 60s), PDF et documents (Word, Excel, PowerPoint, texte) sont autorisés.';
        setSecurityBlockedMsg(reason);
        if (triggerToast) triggerToast(reason);
        return;
      }

      const category = validation.fileCategories.get(file);
      if (category === 'images') {
        if (file.size > 8 * 1024 * 1024) {
          const msg = 'Image trop lourde (maximum 8 Mo sur ClipTok).';
          setSecurityBlockedMsg(msg);
          if (triggerToast) triggerToast(msg);
          return;
        }
        const previewUrl = URL.createObjectURL(file);
        if (pendingFile?.previewUrl) URL.revokeObjectURL(pendingFile.previewUrl);
        setPendingImage(null);
        setPendingFile({ file, kind: 'image', previewUrl });
        return;
      }

      if (category === 'videos') {
        if (file.size > 25 * 1024 * 1024) {
          const msg = 'Vidéo trop volumineuse (maximum 25 Mo sur ClipTok).';
          setSecurityBlockedMsg(msg);
          if (triggerToast) triggerToast(msg);
          return;
        }
        const durationSec = await readVideoDurationSeconds(file);
        if (durationSec > 60.5) {
          const msg = `Vidéo refusée (${Math.round(durationSec)}s) : la durée maximale autorisée sur ClipTok est de 60 secondes.`;
          setSecurityBlockedMsg(msg);
          if (triggerToast) triggerToast(msg);
          return;
        }
        const previewUrl = URL.createObjectURL(file);
        if (pendingFile?.previewUrl) URL.revokeObjectURL(pendingFile.previewUrl);
        setPendingImage(null);
        setPendingFile({ file, kind: 'video', previewUrl, durationSec });
        return;
      }

      if (category === 'documents') {
        if (file.size > 20 * 1024 * 1024) {
          const msg = 'Document trop volumineux (maximum 20 Mo sur ClipTok).';
          setSecurityBlockedMsg(msg);
          if (triggerToast) triggerToast(msg);
          return;
        }
        if (pendingFile?.previewUrl) URL.revokeObjectURL(pendingFile.previewUrl);
        setPendingImage(null);
        setPendingFile({ file, kind: 'document' });
        return;
      }

      const fallbackMsg =
        'Seuls les images, vidéos (≤ 60s), PDF et documents (Word, Excel, PowerPoint, texte) peuvent être importés. Utilisez le micro pour les vocaux.';
      setSecurityBlockedMsg(fallbackMsg);
      if (triggerToast) triggerToast(fallbackMsg);
    } catch (err: any) {
      const msg = err?.message || 'Impossible de vérifier ce fichier.';
      setSecurityBlockedMsg(msg);
      if (triggerToast) triggerToast(msg);
    }
  };

  // Libérer les ressources micro / AudioContext proprement
  const cleanupVoiceHardware = useCallback(() => {
    if (voiceTimerRef.current) {
      window.clearInterval(voiceTimerRef.current);
      voiceTimerRef.current = null;
    }
    if (voiceAnalyserTimerRef.current) {
      window.clearInterval(voiceAnalyserTimerRef.current);
      voiceAnalyserTimerRef.current = null;
    }
    if (voiceAudioCtxRef.current) {
      voiceAudioCtxRef.current.close().catch(() => {});
      voiceAudioCtxRef.current = null;
    }
    if (voiceStreamRef.current) {
      voiceStreamRef.current.getTracks().forEach((t) => t.stop());
      voiceStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
    voiceHoldStartRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      cleanupVoiceHardware();
      if (pendingFile?.previewUrl) URL.revokeObjectURL(pendingFile.previewUrl);
    };
  }, [cleanupVoiceHardware]);

  // Annuler l'enregistrement vocal si on change de conversation ou ferme ClipTok
  useEffect(() => {
    if (!isOpen && voiceMode !== 'idle') {
      voiceActionRef.current = 'cancel';
      try {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
        }
      } catch {}
      cleanupVoiceHardware();
      setVoiceMode('idle');
      setIsVoicePaused(false);
      setVoiceElapsedSec(0);
      setVoiceWaveform([]);
      setVoiceSlideX(0);
      setVoiceSlideY(0);
    }
  }, [isOpen, voiceMode, cleanupVoiceHardware]);

  const cancelVoiceRecording = useCallback(() => {
    voiceActionRef.current = 'cancel';
    try {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    } catch {}
    cleanupVoiceHardware();
    voiceChunksRef.current = [];
    voiceAllSamplesRef.current = [];
    voiceElapsedRef.current = 0;
    voicePausedRef.current = false;
    setVoiceMode('idle');
    setIsVoicePaused(false);
    setVoiceElapsedSec(0);
    setVoiceWaveform([]);
    setVoiceSlideX(0);
    setVoiceSlideY(0);
  }, [cleanupVoiceHardware]);

  const finalizeAndUploadVoiceBlob = useCallback(
    async (rawBlob: Blob, durationSec: number, samples: number[], mimeType: string) => {
      if (!activeConvId) return;
      if (rawBlob.size < 400 || durationSec < 0.4) {
        if (triggerToast) triggerToast('Message vocal trop court — maintenez ou enregistrez au moins 1 seconde.');
        return;
      }

      setIsSendingVoice(true);
      try {
        // S'assurer que nous disposons de la clé AES-256-GCM de cette conversation
        let convEncKey = activeConversation?.encryptionKey || '';
        if (!convEncKey) {
          try {
            const fresh = await fetchClipTokMessages(activeConvId);
            convEncKey = fresh.conversation?.encryptionKey || '';
          } catch {}
        }

        const encrypted = await encryptVoiceBlob(rawBlob, convEncKey);
        const waveform28 = downsampleWaveform(samples, 28);
        const ext = encrypted.isEncrypted ? 'enc' : mimeType.includes('mp4') ? 'm4a' : 'webm';

        const sent = await uploadClipTokAttachment(activeConvId, {
          file: encrypted.blob,
          kind: 'voice',
          originalName: `vocal_${Date.now()}.${ext}`,
          originalMime: mimeType || 'audio/webm',
          durationSec: Math.max(1, Math.round(durationSec)),
          waveform: waveform28,
          isEncrypted: encrypted.isEncrypted,
          encryptionIv: encrypted.ivBase64,
        });

        setMessages((prev) => [...prev, sent]);
        setConversations((prev) =>
          prev
            .map((c) =>
              c.id === activeConvId
                ? {
                    ...c,
                    lastMessageText: `🎤 Message vocal (${Math.floor(Math.round(durationSec) / 60)}:${String(
                      Math.round(durationSec) % 60
                    ).padStart(2, '0')})`,
                    lastMessageType: 'voice',
                    lastMessageSenderId: sent.sender_id,
                    lastMessageAt: sent.created_at,
                  }
                : c
            )
            .sort((a, b) => new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime())
        );
        setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 80);
      } catch (err: any) {
        if (triggerToast) triggerToast(err?.message || "Erreur lors de l'envoi du message vocal.");
      } finally {
        setIsSendingVoice(false);
      }
    },
    [activeConvId, activeConversation?.encryptionKey, triggerToast]
  );

  const sendRecordedVoice = useCallback(() => {
    const rec = mediaRecorderRef.current;
    if (!rec || rec.state === 'inactive') {
      cancelVoiceRecording();
      return;
    }
    voiceActionRef.current = 'send';
    try {
      rec.stop();
    } catch {
      cancelVoiceRecording();
    }
  }, [cancelVoiceRecording]);

  const startVoiceRecording = useCallback(
    async (initialMode: 'holding' | 'locked') => {
      if (!activeConvId || voiceMode !== 'idle' || isSendingVoice) return;
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        if (triggerToast) triggerToast("L'enregistrement vocal n'est pas pris en charge sur ce navigateur.");
        return;
      }

      setShowEmojiPicker(false);
      setSecurityBlockedMsg(null);

      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        voiceStreamRef.current = stream;

        const mimeType = pickBestVoiceMimeType();
        voiceMimeRef.current = mimeType || 'audio/webm';
        const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
        mediaRecorderRef.current = recorder;
        voiceChunksRef.current = [];
        voiceAllSamplesRef.current = [];
        voiceElapsedRef.current = 0;
        voicePausedRef.current = false;
        voiceActionRef.current = 'none';

        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            voiceChunksRef.current.push(ev.data);
          }
        };

        recorder.onstop = () => {
          const action = voiceActionRef.current;
          const chunks = [...voiceChunksRef.current];
          const dur = voiceElapsedRef.current;
          const samples = [...voiceAllSamplesRef.current];
          const mime = recorder.mimeType || voiceMimeRef.current || 'audio/webm';

          cleanupVoiceHardware();
          voiceChunksRef.current = [];
          voiceAllSamplesRef.current = [];
          setVoiceMode('idle');
          setIsVoicePaused(false);
          setVoiceElapsedSec(0);
          setVoiceWaveform([]);
          setVoiceSlideX(0);
          setVoiceSlideY(0);

          if (action === 'send' && chunks.length > 0) {
            const finalBlob = new Blob(chunks, { type: mime });
            finalizeAndUploadVoiceBlob(finalBlob, dur, samples, mime);
          }
        };

        // Analyseur audio en direct pour la forme d'onde Image 2
        try {
          const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
          if (AudioCtx) {
            const ctx = new AudioCtx();
            voiceAudioCtxRef.current = ctx;
            const source = ctx.createMediaStreamSource(stream);
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 256;
            source.connect(analyser);
            const dataArray = new Uint8Array(analyser.fftSize);

            voiceAnalyserTimerRef.current = window.setInterval(() => {
              if (voicePausedRef.current) return;
              analyser.getByteTimeDomainData(dataArray);
              let sumSq = 0;
              for (let i = 0; i < dataArray.length; i++) {
                const norm = (dataArray[i] - 128) / 128;
                sumSq += norm * norm;
              }
              const rms = Math.sqrt(sumSq / dataArray.length);
              const bar = Math.max(0.14, Math.min(1, rms * 3.8 + 0.12));
              voiceAllSamplesRef.current.push(bar);
              setVoiceWaveform((prev) => [...prev.slice(-27), bar]);
            }, 85);
          }
        } catch {}

        // Chronomètre fluide
        voiceTimerRef.current = window.setInterval(() => {
          if (voicePausedRef.current) return;
          voiceElapsedRef.current += 0.25;
          setVoiceElapsedSec(Math.floor(voiceElapsedRef.current));
          if (voiceElapsedRef.current >= 295) {
            sendRecordedVoice();
          }
        }, 250);

        recorder.start(250);
        setVoiceMode(initialMode);
        setIsVoicePaused(false);
        setVoiceElapsedSec(0);
        setVoiceSlideX(0);
        setVoiceSlideY(0);
      } catch (err: any) {
        cleanupVoiceHardware();
        setVoiceMode('idle');
        if (triggerToast) {
          triggerToast(
            err?.name === 'NotAllowedError'
              ? 'Autorisez l’accès au microphone pour envoyer un message vocal.'
              : "Impossible d'accéder au microphone."
          );
        }
      }
    },
    [activeConvId, voiceMode, isSendingVoice, triggerToast, cleanupVoiceHardware, finalizeAndUploadVoiceBlob, sendRecordedVoice]
  );

  const toggleVoicePause = useCallback(() => {
    const rec = mediaRecorderRef.current;
    if (!rec) return;
    try {
      if (rec.state === 'recording' && typeof rec.pause === 'function') {
        rec.pause();
        voicePausedRef.current = true;
        setIsVoicePaused(true);
      } else if (rec.state === 'paused' && typeof rec.resume === 'function') {
        rec.resume();
        voicePausedRef.current = false;
        setIsVoicePaused(false);
      } else {
        // Fallback si navigateur ne supporte pas MediaRecorder.pause()
        const next = !voicePausedRef.current;
        voicePausedRef.current = next;
        setIsVoicePaused(next);
      }
    } catch {}
  }, []);

  const handleMicPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    if (voiceMode !== 'idle' || isSendingVoice) return;
    voiceHoldStartRef.current = { x: e.clientX, y: e.clientY, ts: Date.now() };
    startVoiceRecording('holding');
  };

  // Gestion globale du geste Image 3 : glisser à gauche = annuler, glisser vers le haut = verrouiller (Image 2), relâcher = envoyer (ou verrouiller si clic court)
  useEffect(() => {
    if (voiceMode !== 'holding') return;

    const onMove = (ev: PointerEvent) => {
      const start = voiceHoldStartRef.current;
      if (!start) return;
      const dx = ev.clientX - start.x;
      const dy = ev.clientY - start.y;
      setVoiceSlideX(Math.min(0, dx));
      setVoiceSlideY(Math.min(0, dy));

      if (dx < -82) {
        cancelVoiceRecording();
      } else if (dy < -54) {
        setVoiceMode('locked');
        setVoiceSlideX(0);
        setVoiceSlideY(0);
      }
    };

    const onUp = () => {
      const start = voiceHoldStartRef.current;
      const heldMs = start ? Date.now() - start.ts : 0;
      if (heldMs < 460) {
        // Clic court (Desktop & Mobile une main) -> bascule fluide en mode mains libres Image 2
        setVoiceMode('locked');
        setVoiceSlideX(0);
        setVoiceSlideY(0);
      } else {
        // Maintien prolongé -> envoie immédiatement au relâchement
        sendRecordedVoice();
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', cancelVoiceRecording);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', cancelVoiceRecording);
    };
  }, [voiceMode, cancelVoiceRecording, sendRecordedVoice]);

  // Envoyer un message texte / fichier sécurisé (image, vidéo <=60s, PDF/Word) / fiche produit
  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!activeConvId || isSending) return;
    const text = draftText.trim();
    if (!text && !pendingImage && !pendingFile && !attachedProduct) return;

    setIsSending(true);
    setSecurityBlockedMsg(null);
    try {
      let sent: ClipTokMessage;

      if (pendingFile) {
        sent = await uploadClipTokAttachment(activeConvId, {
          file: pendingFile.file,
          kind: pendingFile.kind,
          originalName: pendingFile.file.name,
          originalMime: pendingFile.file.type || 'application/octet-stream',
          body: text,
          durationSec: pendingFile.durationSec || 0,
        });
        if (pendingFile.previewUrl) URL.revokeObjectURL(pendingFile.previewUrl);
        setPendingFile(null);
      } else {
        const prodImg = attachedProduct
          ? attachedProduct.imageUrls?.[0] || attachedProduct.imageUrl || ''
          : '';
        sent = await sendClipTokMessage(activeConvId, {
          body: text,
          imageBase64: pendingImage?.base64,
          imageName: pendingImage?.name,
          productId: attachedProduct?.id,
          productTitle: attachedProduct?.title,
          productPrice: attachedProduct?.price,
          productImage: prodImg,
        });
      }

      setMessages((prev) => [...prev, sent]);
      setDraftText('');
      setPendingImage(null);
      setAttachedProduct(null);
      const preview =
        sent.message_type === 'video'
          ? '🎬 Vidéo'
          : sent.message_type === 'document'
          ? `📄 ${sent.attachment_name || 'Document'}`
          : sent.body || (sent.image_url ? '📷 Photo' : `🛍️ ${sent.product_title}`);

      setConversations((prev) =>
        prev
          .map((c) =>
            c.id === activeConvId
              ? {
                  ...c,
                  lastMessageText: preview,
                  lastMessageType: sent.message_type,
                  lastMessageSenderId: sent.sender_id,
                  lastMessageAt: sent.created_at,
                }
              : c
          )
          .sort((a, b) => new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime())
      );
      setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    } catch (err: any) {
      if (triggerToast) triggerToast(err?.message || "Erreur lors de l'envoi du message.");
    } finally {
      setIsSending(false);
    }
  };

  // Basculer favori
  const handleToggleFav = async (convId: string) => {
    try {
      const nextFav = await toggleClipTokFavorite(convId);
      setConversations((prev) => prev.map((c) => (c.id === convId ? { ...c, isFavorite: nextFav } : c)));
    } catch {
      // ignore
    }
  };

  // Messages filtrés si recherche dans la discussion active
  const visibleMessages = useMemo(() => {
    const q = inChatSearch.trim().toLowerCase();
    if (!q) return messages;
    return messages.filter(
      (m) =>
        (m.body || '').toLowerCase().includes(q) ||
        (m.product_title || '').toLowerCase().includes(q) ||
        (m.attachment_name || '').toLowerCase().includes(q)
    );
  }, [messages, inChatSearch]);

  const hasDraftContent = Boolean(draftText.trim() || pendingImage || pendingFile || attachedProduct);

  const handleInsertEmoji = (emoji: string) => {
    setDraftText((prev) => `${prev}${emoji}`);
    if (isMobileViewport) {
      mobileTextInputRef.current?.focus();
    } else {
      textInputRef.current?.focus();
    }
  };

  if (!isOpen) return null;

  return (
    <div
      id={embedded ? 'cliptok-messenger-embedded' : 'cliptok-messenger-modal'}
      className={
        embedded
          ? `relative w-full h-[calc(100dvh-11.5rem)] min-h-[540px] sm:min-h-[620px] rounded-2xl border shadow-2xl flex flex-col md:flex-row overflow-hidden animate-fadeIn transition-colors duration-200 ${
              isLight ? 'bg-[#F7F5FC] text-slate-900 border-purple-200' : 'bg-[#0B0812] text-[#F8F5FF] border-[#A855F7]/25'
            }`
          : `fixed inset-0 ${
              isSidebarHidden ? 'md:left-0' : 'md:left-64'
            } z-[100005] flex flex-col md:flex-row overflow-hidden animate-fadeIn transition-[left,background-color] duration-300 pt-[env(safe-area-inset-top)] md:pt-0 ${
              isLight ? 'bg-[#F7F5FC] text-slate-900' : 'bg-[#0B0812] text-[#F8F5FF]'
            }`
      }
      style={
        isLight
          ? {
              backgroundImage:
                'radial-gradient(circle at 12% 0%, rgba(168, 85, 247, 0.08) 0%, transparent 42%), radial-gradient(circle at 92% 95%, rgba(236, 72, 153, 0.06) 0%, transparent 40%)',
            }
          : {
              backgroundImage:
                'radial-gradient(circle at 12% 0%, rgba(168, 85, 247, 0.18) 0%, transparent 42%), radial-gradient(circle at 92% 95%, rgba(236, 72, 153, 0.14) 0%, transparent 40%)',
            }
      }
    >
      {/* =================================================================== */}
      {/* DESKTOP PANE 1 : RAIL D'ICÔNES GAUCHE                               */}
      {/* =================================================================== */}
      <aside
        className={`hidden md:flex flex-col items-center justify-between w-[64px] shrink-0 border-r py-3.5 z-20 transition-colors ${
          isLight ? 'bg-white border-purple-200/80' : 'bg-[#090710] border-[#A855F7]/20'
        }`}
      >
        <div className="flex flex-col items-center gap-3 w-full">
          {/* Retour StudyMarket (masqué en mode intégré Tableau de bord vendeur) */}
          {!embedded && (
            <>
              <button
                type="button"
                onClick={onClose}
                className={`w-10 h-10 rounded-2xl border flex items-center justify-center transition cursor-pointer shadow-sm ${
                  isLight
                    ? 'bg-purple-50 hover:bg-purple-100 border-purple-200 text-purple-700'
                    : 'bg-[#181226] hover:bg-[#251C3B] border-[#A855F7]/30 text-[#E9D5FF]'
                }`}
                title="Retour à StudyMarket"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <div className={`w-7 h-px my-0.5 ${isLight ? 'bg-purple-200' : 'bg-[#A855F7]/20'}`} />
            </>
          )}

          {/* Icônes navigation rail */}
          {(
            [
              { id: 'chats', label: 'Discussions', Icon: MessageCircle, badge: totalUnread },
              { id: 'boutiques', label: 'Boutiques', Icon: Store, badge: marketShops.length },
              { id: 'produits', label: 'Produits', Icon: ShoppingBag, badge: 0 },
              { id: 'reseau', label: 'Réseau & Clients', Icon: Users, badge: 0 },
            ] as const
          ).map((item) => {
            const Icon = item.Icon;
            const active = railTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setRailTab(item.id)}
                className={`relative w-11 h-11 rounded-2xl flex items-center justify-center transition-all cursor-pointer ${
                  active
                    ? isLight
                      ? 'bg-gradient-to-br from-[#9333EA] to-[#EC4899] text-white shadow-md shadow-purple-500/25'
                      : 'bg-gradient-to-br from-[#A855F7]/30 to-[#EC4899]/25 text-white border border-[#C084FC]/60 shadow-[0_0_16px_rgba(168,85,247,0.35)]'
                    : isLight
                    ? 'text-slate-500 hover:text-purple-700 hover:bg-purple-50'
                    : 'text-[#A79BC2] hover:text-white hover:bg-[#1A1429]'
                }`}
                title={item.label}
              >
                <Icon className="w-5 h-5" />
                {item.badge > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-gradient-to-r from-[#A855F7] to-[#EC4899] text-white text-[9.5px] font-black flex items-center justify-center shadow-md">
                    {item.badge > 99 ? '99+' : item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Profil en bas du rail (Logo boutique -> Photo compte -> Initiales) */}
        <button
          type="button"
          onClick={() => setRailTab('profil')}
          className={`w-10 h-10 rounded-full border-2 overflow-hidden flex items-center justify-center font-black text-xs cursor-pointer transition ${
            railTab === 'profil'
              ? 'border-[#EC4899] shadow-[0_0_14px_rgba(236,72,153,0.6)]'
              : 'border-[#A855F7]/50 hover:border-[#C084FC]'
          } bg-gradient-to-br from-[#7C3AED] to-[#C026D3] text-white`}
          title="Mon profil ClipTok Business"
        >
          {myResolvedAvatar ? (
            <img src={myResolvedAvatar} alt={me?.name || 'Profil'} className="w-full h-full object-cover" />
          ) : (
            getInitials(me?.name || 'DK')
          )}
        </button>
      </aside>

      {/* =================================================================== */}
      {/* COLONNE LISTE                                                       */}
      {/* =================================================================== */}
      <section
        className={`${
          activeConvId ? 'hidden md:flex' : 'flex'
        } flex-col w-full ${
          embedded ? 'md:w-[295px] xl:w-[360px]' : 'md:w-[345px] lg:w-[385px]'
        } shrink-0 h-full md:border-r relative overflow-hidden transition-colors ${
          isLight ? 'bg-[#FAF8FE] border-purple-200/80' : 'bg-[#100C1A]/95 border-[#A855F7]/20'
        }`}
      >
        {/* ---- EN-TÊTE MOBILE (NAVIGATION + PROFIL) ---- */}
        <div className="md:hidden px-4 pt-3 pb-1 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            {!embedded && (
              <button
                type="button"
                onClick={onClose}
                className={`w-9 h-9 rounded-full border flex items-center justify-center active:scale-95 transition cursor-pointer ${
                  isLight
                    ? 'bg-white border-purple-200 text-purple-700 shadow-sm'
                    : 'bg-[#1A1429] border-[#A855F7]/30 text-[#E9D5FF]'
                }`}
                title="Retour à StudyMarket"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setRailTab('profil')}
              className={`w-9 h-9 rounded-full border flex items-center justify-center text-[11px] font-black overflow-hidden cursor-pointer ${
                isLight
                  ? 'bg-purple-100 border-purple-300 text-purple-800'
                  : 'bg-[#1F1733] border-[#A855F7]/40 text-[#E9D5FF]'
              }`}
              title="Mon profil ClipTok Business"
            >
              {myResolvedAvatar ? (
                <img src={myResolvedAvatar} alt={me?.name || 'Profil'} className="w-full h-full object-cover" />
              ) : (
                getInitials(me?.name || 'DK')
              )}
            </button>
          </div>

          <button
            type="button"
            onClick={() => loadConversations(false)}
            className={`w-9 h-9 rounded-full border flex items-center justify-center active:scale-95 transition cursor-pointer ${
              isLight
                ? 'bg-white border-purple-200 text-slate-600'
                : 'bg-[#1A1429] border-[#A855F7]/25 text-[#B4A7CF] active:text-white'
            }`}
            title="Actualiser"
          >
            <RefreshCw className={`w-4 h-4 ${isLoadingConvs ? 'animate-spin text-[#D946EF]' : ''}`} />
          </button>
        </div>

        {/* ---- MARQUE CLIPTOK BUSINESS (STYLE WHATSAPP BUSINESS AU-DESSUS DE DISCUSSIONS) ---- */}
        <div className="px-4 pt-2 md:pt-4 pb-1 select-none">
          <div className="flex flex-col leading-none">
            <span
              className={`text-[28px] md:text-[30px] font-black tracking-tight leading-none bg-clip-text text-transparent ${
                isLight
                  ? 'bg-gradient-to-r from-[#7C3AED] via-[#C026D3] to-[#EC4899]'
                  : 'bg-gradient-to-r from-[#F5D0FE] via-[#E879F9] to-[#EC4899]'
              }`}
            >
              ClipTok
            </span>
            <span
              className={`text-[11px] font-bold tracking-[0.16em] uppercase mt-0.5 pl-0.5 ${
                isLight ? 'text-purple-600/85' : 'text-[#C4B5FD]/85'
              }`}
            >
              Business
            </span>
          </div>
        </div>

        {/* ---- TITRE SECTION ("Discussions", "Boutiques", etc.) ---- */}
        <div className="px-4 pt-1 pb-2.5 flex items-center justify-between gap-2">
          <h1
            className={`text-[19px] md:text-[20px] font-extrabold tracking-tight leading-tight ${
              isLight ? 'text-slate-900' : 'text-white'
            }`}
          >
            {railTab === 'chats'
              ? 'Discussions'
              : railTab === 'boutiques'
              ? 'Boutiques'
              : railTab === 'produits'
              ? 'Catalogue'
              : railTab === 'reseau'
              ? 'Réseau'
              : 'Mon Profil'}
          </h1>

          <div className="hidden md:flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => loadConversations(false)}
              className={`p-2 rounded-xl transition cursor-pointer ${
                isLight ? 'text-slate-500 hover:text-purple-700 hover:bg-purple-100/70' : 'text-[#A79BC2] hover:text-white hover:bg-[#1D162E]'
              }`}
              title="Actualiser"
            >
              <RefreshCw className={`w-4 h-4 ${isLoadingConvs ? 'animate-spin text-[#D946EF]' : ''}`} />
            </button>
          </div>
        </div>

        {/* ---- BARRE DE RECHERCHE PILULE ---- */}
        {railTab !== 'profil' && (
          <div className="px-4 pb-3">
            <div
              className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl border transition ${
                isLight
                  ? 'bg-white border-purple-200/80 focus-within:border-purple-400 shadow-xs'
                  : 'bg-[#1A1528] border-[#A855F7]/20 focus-within:border-[#C084FC]/70 focus-within:bg-[#201933]'
              }`}
            >
              <Search className={`w-4 h-4 shrink-0 ${isLight ? 'text-slate-400' : 'text-[#9B8FB8]'}`} />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={
                  railTab === 'boutiques'
                    ? 'Rechercher une boutique...'
                    : railTab === 'produits'
                    ? 'Rechercher un produit à partager...'
                    : 'Rechercher un contact ou une discussion'
                }
                className={`flex-1 bg-transparent text-xs sm:text-[13px] font-medium outline-none min-w-0 ${
                  isLight ? 'text-slate-900 placeholder-slate-400' : 'text-white placeholder-[#8B7FA8]'
                }`}
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className={isLight ? 'text-slate-400 hover:text-slate-700 cursor-pointer' : 'text-[#9B8FB8] hover:text-white cursor-pointer'}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* ---- CONTENU ONGLET CHATS ---- */}
        {railTab === 'chats' && (
          <>
            {/* Pilules de filtre Desktop */}
            <div className="hidden md:flex items-center gap-1.5 px-4 pb-3 overflow-x-auto no-scrollbar">
              {(
                [
                  { id: 'all', label: 'Toutes' },
                  { id: 'unread', label: totalUnread > 0 ? `Non lues ${totalUnread}` : 'Non lues' },
                  { id: 'favorites', label: 'Favoris' },
                  { id: 'boutiques', label: 'Boutiques' },
                ] as const
              ).map((f) => {
                const active = chatFilter === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setChatFilter(f.id)}
                    className={`px-3 py-1 rounded-full text-[11.5px] font-bold transition cursor-pointer whitespace-nowrap border ${
                      active
                        ? isLight
                          ? 'bg-purple-600 text-white border-purple-600 shadow-xs'
                          : 'bg-gradient-to-r from-[#A855F7]/30 to-[#EC4899]/25 text-[#F5D0FE] border-[#C084FC]/60'
                        : isLight
                        ? 'bg-white text-slate-600 border-slate-200 hover:bg-purple-50 hover:text-purple-700'
                        : 'bg-[#191427] text-[#A79BC2] border-transparent hover:bg-[#221B35] hover:text-white'
                    }`}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>

            {/* Bandeau horizontal Avatars Contacts Actifs */}
            {quickCircleContacts.length > 0 && (
            <div className="px-4 pb-3 flex items-center gap-3.5 overflow-x-auto no-scrollbar shrink-0">
              {quickCircleContacts.map((person) => (
                <button
                  key={`quick-${person.id}`}
                  type="button"
                  onClick={() =>
                    handleStartConversation({
                      id: person.id,
                      name: person.name,
                      avatar: person.avatar,
                      phone: person.phone,
                      role: person.role,
                    })
                  }
                  className="flex flex-col items-center gap-1.5 shrink-0 cursor-pointer group"
                >
                  <div className="relative">
                    <div
                      className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full p-[2px] bg-gradient-to-br ${getGradientForId(
                        person.id
                      )} shadow-[0_6px_16px_-4px_rgba(192,38,211,0.45)] group-hover:scale-105 transition-transform`}
                    >
                      <div className="w-full h-full rounded-full overflow-hidden flex items-center justify-center font-black text-base text-white bg-gradient-to-br from-[#A855F7]/70 via-[#C026D3]/70 to-[#EC4899]/70">
                        {person.avatar ? (
                          <img src={person.avatar} alt={person.name} className="w-full h-full object-cover" />
                        ) : (
                          getInitials(person.name)
                        )}
                      </div>
                    </div>
                    {person.online && (
                      <span
                        className={`absolute bottom-0.5 right-0.5 w-3.5 h-3.5 rounded-full bg-[#22C55E] border-2 ${
                          isLight ? 'border-[#FAF8FE]' : 'border-[#100C1A]'
                        }`}
                      />
                    )}
                  </div>
                  <span
                    className={`text-[11px] font-semibold max-w-[58px] truncate ${
                      isLight ? 'text-slate-700' : 'text-[#DDD6FE]'
                    }`}
                  >
                    {person.name.split(' ')[0]}
                  </span>
                </button>
              ))}
            </div>
            )}

            {/* En-tête "Messages" + "X non lus" */}
            <div className="px-4 pb-2 flex items-center justify-between text-xs">
              <span className={`font-extrabold text-sm ${isLight ? 'text-slate-900' : 'text-white'}`}>Messages</span>
              <span className={`text-[11.5px] font-bold ${isLight ? 'text-slate-500' : 'text-[#A79BC2]'}`}>
                {totalUnread > 0 ? `${totalUnread} non lu${totalUnread > 1 ? 's' : ''}` : `${conversations.length} discussion${conversations.length > 1 ? 's' : ''}`}
              </span>
            </div>

            {/* Liste défilante des discussions */}
            <div className="flex-1 overflow-y-auto px-3 pb-24 md:pb-4 space-y-1.5">
              {errorMsg && (
                <div className="mx-1 p-3 rounded-2xl bg-rose-500/15 border border-rose-500/35 text-rose-400 text-xs font-semibold">
                  {errorMsg}
                </div>
              )}

              {isLoadingConvs && conversations.length === 0 ? (
                <div className={`py-12 flex flex-col items-center justify-center gap-2 ${isLight ? 'text-slate-500' : 'text-[#A79BC2]'}`}>
                  <Loader2 className="w-6 h-6 animate-spin text-[#C026D3]" />
                  <span className="text-xs font-semibold">Chargement de vos discussions ClipTok...</span>
                </div>
              ) : filteredConversations.length === 0 ? (
                <div className="py-10 px-4 text-center space-y-3">
                  <div className="w-14 h-14 mx-auto rounded-2xl bg-gradient-to-br from-[#A855F7]/25 to-[#EC4899]/25 border border-[#C084FC]/35 flex items-center justify-center text-[#E879F9]">
                    <MessageCircle className="w-7 h-7" />
                  </div>
                  <div className="space-y-1">
                    <p className={`text-sm font-extrabold ${isLight ? 'text-slate-900' : 'text-white'}`}>Aucune discussion pour le moment</p>
                    <p className={`text-xs leading-relaxed ${isLight ? 'text-slate-500' : 'text-[#A79BC2]'}`}>
                      Touchez un contact ci-dessus ou explorez les boutiques et clients pour démarrer une discussion.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsNewChatModalOpen(true)}
                    className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#A855F7] via-[#C026D3] to-[#EC4899] text-white text-xs font-extrabold shadow-lg cursor-pointer hover:brightness-110 transition"
                  >
                    Démarrer une discussion
                  </button>
                </div>
              ) : (
                filteredConversations.map((conv) => {
                  const isSelected = conv.id === activeConvId;
                  const hasUnread = conv.unreadCount > 0;
                  return (
                    <button
                      key={conv.id}
                      type="button"
                      onClick={() => setActiveConvId(conv.id)}
                      className={`w-full p-3 rounded-2xl flex items-center gap-3 text-left transition-all cursor-pointer border ${
                        isSelected
                          ? isLight
                            ? 'bg-purple-100/90 border-purple-300 shadow-sm'
                            : 'bg-gradient-to-r from-[#281E45] via-[#221A3B] to-[#1D1633] border-[#C084FC]/50 shadow-[0_8px_24px_-8px_rgba(168,85,247,0.45)]'
                          : hasUnread
                          ? isLight
                            ? 'bg-white border-purple-200 shadow-xs hover:bg-purple-50/70'
                            : 'bg-[#1D1730] border-[#A855F7]/30 hover:bg-[#231C3A]'
                          : isLight
                          ? 'bg-white/75 border-transparent hover:bg-white hover:border-purple-200/70'
                          : 'bg-[#151122]/80 border-transparent hover:bg-[#1B152C] hover:border-[#A855F7]/20'
                      }`}
                    >
                      {/* Avatar circulaire dégradé violet/rose */}
                      <div className="relative shrink-0">
                        <div
                          className={`w-12 h-12 rounded-full overflow-hidden flex items-center justify-center font-black text-sm text-white bg-gradient-to-br ${getGradientForId(
                            conv.peerId
                          )} shadow-md`}
                        >
                          {conv.peerAvatar ? (
                            <img src={conv.peerAvatar} alt={conv.peerName} className="w-full h-full object-cover" />
                          ) : (
                            getInitials(conv.peerName)
                          )}
                        </div>
                        {conv.peerRole === 'boutique' && (
                          <span className="absolute bottom-0 right-0 w-3.5 h-3.5 rounded-full bg-[#22C55E] border-2 border-[#151122]" />
                        )}
                      </div>

                      {/* Nom + aperçu dernier message */}
                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className={`text-[13.5px] font-extrabold truncate ${
                                isLight ? 'text-slate-900' : 'text-white'
                              }`}
                            >
                              {conv.peerName}
                            </span>
                            {conv.isFavorite && (
                              <Star className="w-3 h-3 text-amber-400 fill-amber-400 shrink-0" />
                            )}
                          </div>
                          <span
                            className={`text-[11px] font-bold shrink-0 ${
                              hasUnread ? 'text-[#C026D3]' : isLight ? 'text-slate-400' : 'text-[#8B7FA8]'
                            }`}
                          >
                            {formatShortTime(conv.lastMessageAt)}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <div
                            className={`flex items-center gap-1 min-w-0 text-xs truncate ${
                              isLight ? 'text-slate-500' : 'text-[#ABA0C6]'
                            }`}
                          >
                            {conv.lastMessageSenderId === myUserId && (
                              <CheckCheck className="w-3.5 h-3.5 text-[#A855F7] shrink-0" />
                            )}
                            <span
                              className={`truncate ${
                                hasUnread
                                  ? isLight
                                    ? 'text-slate-900 font-semibold'
                                    : 'text-[#F3E8FF] font-semibold'
                                  : ''
                              }`}
                            >
                              {conv.lastMessageText ||
                                (conv.productTitle ? `🛍️ ${conv.productTitle}` : 'Nouvelle discussion ClipTok')}
                            </span>
                          </div>

                          {hasUnread && (
                            <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-gradient-to-r from-[#A855F7] to-[#EC4899] text-white text-[10.5px] font-black flex items-center justify-center shrink-0 shadow-sm">
                              {conv.unreadCount}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </>
        )}

        {/* ---- CONTENU ONGLET BOUTIQUES ---- */}
        {railTab === 'boutiques' && (
          <div className="flex-1 overflow-y-auto px-3 pb-24 md:pb-4 space-y-2">
            {marketShops
              .filter((s) => !searchTerm.trim() || s.name.toLowerCase().includes(searchTerm.toLowerCase()))
              .map((shop) => (
                <button
                  key={shop.id}
                  type="button"
                  onClick={() =>
                    handleStartConversation({
                      id: shop.id,
                      name: shop.name,
                      avatar: shop.avatar,
                      phone: shop.phone,
                      role: 'boutique',
                      product: shop.sampleProduct,
                    })
                  }
                  className={`w-full p-3 rounded-2xl border flex items-center gap-3 text-left transition cursor-pointer ${
                    isLight
                      ? 'bg-white hover:bg-purple-50/70 border-purple-200/80 shadow-xs'
                      : 'bg-[#161126] hover:bg-[#201836] border-[#A855F7]/20 hover:border-[#C084FC]/50'
                  }`}
                >
                  <div
                    className={`w-12 h-12 rounded-full overflow-hidden flex items-center justify-center font-black text-white bg-gradient-to-br ${getGradientForId(
                      shop.id
                    )} shrink-0`}
                  >
                    {shop.avatar ? (
                      <img src={shop.avatar} alt={shop.name} className="w-full h-full object-cover" />
                    ) : (
                      getInitials(shop.name)
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className={`text-sm font-extrabold truncate ${isLight ? 'text-slate-900' : 'text-white'}`}>{shop.name}</div>
                    <div className={`text-[11px] truncate ${isLight ? 'text-slate-500' : 'text-[#A79BC2]'}`}>
                      {shop.productCount} produit{shop.productCount > 1 ? 's' : ''}
                      {shop.phone ? ` • ${shop.phone}` : ''}
                    </div>
                  </div>
                  <span className="px-2.5 py-1 rounded-xl bg-gradient-to-r from-[#A855F7] to-[#EC4899] text-white text-[10.5px] font-extrabold shrink-0">
                    Discuter
                  </span>
                </button>
              ))}
          </div>
        )}

        {/* ---- CONTENU ONGLET PRODUITS (PARTAGER UN PRODUIT EN 1 CLIC) ---- */}
        {railTab === 'produits' && (
          <div className="flex-1 overflow-y-auto px-3 pb-24 md:pb-4 space-y-2">
            {productsList
              .filter(
                (p) =>
                  !searchTerm.trim() ||
                  p.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
                  (p.sellerName || '').toLowerCase().includes(searchTerm.toLowerCase())
              )
              .slice(0, 40)
              .map((item) => {
                const img = item.imageUrls?.[0] || item.imageUrl || '';
                const sId = String(item.sellerId || item.seller_id || '').trim();
                const sName = item.sellerName || item.seller_name || 'Boutique StudyCloud';
                return (
                  <div
                    key={item.id}
                    className={`p-2.5 rounded-2xl border flex items-center gap-3 ${
                      isLight ? 'bg-white border-purple-200/80 shadow-xs' : 'bg-[#161126] border-[#A855F7]/20'
                    }`}
                  >
                    <div
                      onClick={() => onSelectProduct && onSelectProduct(item)}
                      className={`w-12 h-12 rounded-xl p-1 flex items-center justify-center shrink-0 overflow-hidden cursor-pointer ${
                        isLight ? 'bg-purple-50' : 'bg-[#221A38]'
                      }`}
                    >
                      {img ? (
                        <img src={img} alt={item.title} className="w-full h-full object-contain" />
                      ) : (
                        <ShoppingBag className="w-5 h-5 text-[#C084FC]" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className={`text-xs font-extrabold truncate ${isLight ? 'text-slate-900' : 'text-white'}`}>{item.title}</div>
                      <div className={`text-[11px] font-black ${isLight ? 'text-purple-700' : 'text-[#F0ABFC]'}`}>{item.price}</div>
                      <div className={`text-[10px] truncate ${isLight ? 'text-slate-500' : 'text-[#9B8FB8]'}`}>{sName}</div>
                    </div>
                    {(sId || (embedded && activeConvId)) && (
                      <button
                        type="button"
                        onClick={() => {
                          if (embedded && activeConvId) {
                            setAttachedProduct(item);
                            setRailTab('chats');
                            if (triggerToast) triggerToast(`Fiche « ${item.title} » prête à être envoyée.`);
                          } else if (sId) {
                            handleStartConversation({
                              id: sId,
                              name: sName,
                              avatar: item.sellerAvatarUrl || item.seller_avatar_url || '',
                              phone: item.sellerPhone || item.seller_phone || '',
                              role: 'boutique',
                              product: item,
                            });
                          }
                        }}
                        className="px-2.5 py-1.5 rounded-xl bg-gradient-to-r from-[#A855F7] to-[#EC4899] text-white text-[10.5px] font-extrabold shrink-0 cursor-pointer hover:brightness-110 transition"
                      >
                        {embedded && activeConvId ? 'Partager' : 'Écrire'}
                      </button>
                    )}
                  </div>
                );
              })}
          </div>
        )}

        {/* ---- CONTENU ONGLET RÉSEAU / CONTACTS CLIENTS ---- */}
        {railTab === 'reseau' && (
          <div className="flex-1 overflow-y-auto px-3 pb-24 md:pb-4 space-y-2">
            {contacts.length === 0 ? (
              <div className={`py-10 text-center text-xs ${isLight ? 'text-slate-500' : 'text-[#A79BC2]'}`}>Aucun contact trouvé.</div>
            ) : (
              contacts.map((contact) => (
                <button
                  key={contact.id}
                  type="button"
                  onClick={() =>
                    handleStartConversation({
                      id: contact.id,
                      name: contact.name,
                      avatar: contact.avatar,
                      phone: contact.phone,
                      role: contact.role,
                    })
                  }
                  className={`w-full p-3 rounded-2xl border flex items-center gap-3 text-left transition cursor-pointer ${
                    isLight
                      ? 'bg-white hover:bg-purple-50/70 border-purple-200/80 shadow-xs'
                      : 'bg-[#161126] hover:bg-[#201836] border-[#A855F7]/20'
                  }`}
                >
                  <div
                    className={`w-11 h-11 rounded-full overflow-hidden flex items-center justify-center font-black text-white bg-gradient-to-br ${getGradientForId(
                      contact.id
                    )} shrink-0`}
                  >
                    {contact.avatar ? (
                      <img src={contact.avatar} alt={contact.name} className="w-full h-full object-cover" />
                    ) : (
                      getInitials(contact.name)
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className={`text-xs sm:text-sm font-extrabold truncate ${isLight ? 'text-slate-900' : 'text-white'}`}>
                      {contact.name} {contact.isSelf ? '(vous)' : ''}
                    </div>
                    <div className={`text-[11px] truncate ${isLight ? 'text-slate-500' : 'text-[#A79BC2]'}`}>
                      {contact.role === 'boutique' ? 'Boutique StudyMarket' : 'Client StudyCloud'}
                      {contact.phone ? ` • ${contact.phone}` : ''}
                    </div>
                  </div>
                  <MessageCircle className="w-4 h-4 text-[#D946EF] shrink-0" />
                </button>
              ))
            )}
          </div>
        )}

        {/* ---- CONTENU ONGLET PROFIL (IMAGE 1 : LOGO BOUTIQUE/COMPTE + OPTIONS VERTICALES) ---- */}
        {railTab === 'profil' && (
          <div className="flex-1 overflow-y-auto px-4 pb-24 md:pb-6 space-y-4">
            {/* Carte identité épurée (sans badge "Connecté sur ClipTok") */}
            <div
              className={`p-5 rounded-3xl border flex flex-col items-center text-center space-y-2.5 ${
                isLight
                  ? 'bg-white border-purple-200/80 shadow-sm'
                  : 'bg-gradient-to-br from-[#21173A] to-[#151024] border-[#A855F7]/30'
              }`}
            >
              <div className="w-20 h-20 rounded-full p-[3px] bg-gradient-to-br from-[#A855F7] via-[#C026D3] to-[#EC4899] shadow-xl">
                <div
                  className={`w-full h-full rounded-full overflow-hidden flex items-center justify-center font-black text-2xl ${
                    isLight ? 'bg-purple-100 text-purple-800' : 'bg-[#161126] text-white'
                  }`}
                >
                  {myResolvedAvatar ? (
                    <img
                      src={myResolvedAvatar}
                      alt={me?.name || 'Mon profil'}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    getInitials(me?.name || 'DK')
                  )}
                </div>
              </div>
              <div>
                <h3 className={`text-base font-black ${isLight ? 'text-slate-900' : 'text-white'}`}>
                  {me?.name || 'Mon compte StudyCloud'}
                </h3>
                {me?.phone && (
                  <p className={`text-xs font-semibold mt-0.5 ${isLight ? 'text-purple-600' : 'text-[#C4B5FD]'}`}>
                    {me.phone}
                  </p>
                )}
              </div>
            </div>

            {/* Liste verticale des options ClipTok Business */}
            <div
              className={`rounded-3xl border overflow-hidden divide-y ${
                isLight
                  ? 'bg-white border-purple-200/80 divide-slate-100 shadow-sm'
                  : 'bg-[#171128] border-[#A855F7]/25 divide-[#A855F7]/15'
              }`}
            >
              {/* Option 1 : Mode Sombre / Mode Clair */}
              <div className="p-3.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                      isLight ? 'bg-amber-100 text-amber-600' : 'bg-[#261D42] text-[#E879F9]'
                    }`}
                  >
                    {isLight ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
                  </div>
                  <div className="min-w-0">
                    <div className={`text-xs sm:text-[13px] font-extrabold truncate ${isLight ? 'text-slate-900' : 'text-white'}`}>
                      Mode sombre et clair
                    </div>
                    <div className={`text-[11px] font-medium truncate ${isLight ? 'text-slate-500' : 'text-[#A79BC2]'}`}>
                      {isLight ? 'Mode clair activé' : 'Mode sombre activé'}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={!isLight}
                  onClick={handleToggleTheme}
                  className={`relative w-12 h-7 rounded-full transition-colors cursor-pointer shrink-0 p-1 ${
                    !isLight ? 'bg-gradient-to-r from-[#9333EA] to-[#EC4899]' : 'bg-slate-300'
                  }`}
                  title={isLight ? 'Passer en mode sombre' : 'Passer en mode clair'}
                >
                  <span
                    className={`block w-5 h-5 rounded-full bg-white shadow-md transform transition-transform duration-200 ${
                      !isLight ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {/* Option 2 : Activer les notifications (Push & Bannières Heads-Up) */}
              <div className="p-3.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                      notificationsEnabled
                        ? 'bg-emerald-500/20 text-emerald-400'
                        : isLight
                        ? 'bg-slate-100 text-slate-500'
                        : 'bg-[#241B3B] text-[#9B8FB8]'
                    }`}
                  >
                    {notificationsEnabled ? <Bell className="w-5 h-5" /> : <BellOff className="w-5 h-5" />}
                  </div>
                  <div className="min-w-0">
                    <div className={`text-xs sm:text-[13px] font-extrabold truncate ${isLight ? 'text-slate-900' : 'text-white'}`}>
                      Activer les notifications
                    </div>
                    <div className={`text-[11px] font-medium leading-snug ${isLight ? 'text-slate-500' : 'text-[#A79BC2]'}`}>
                      {notificationsEnabled
                        ? 'Bannières Heads-Up & alertes Push actives'
                        : 'Glissez pour recevoir les bannières en haut'}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={notificationsEnabled}
                  onClick={handleToggleNotifications}
                  className={`relative w-12 h-7 rounded-full transition-colors cursor-pointer shrink-0 p-1 ${
                    notificationsEnabled
                      ? 'bg-[#22C55E]'
                      : isLight
                      ? 'bg-slate-300'
                      : 'bg-[#2C2445]'
                  }`}
                  title={notificationsEnabled ? 'Désactiver les notifications' : 'Activer les notifications'}
                >
                  <span
                    className={`block w-5 h-5 rounded-full bg-white shadow-md transform transition-transform duration-200 ${
                      notificationsEnabled ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {/* Option 3 : Retourner sur StudyMarket (uniquement hors mode intégré vendeur) */}
              {!embedded && (
                <button
                  type="button"
                  onClick={onClose}
                  className={`w-full p-3.5 flex items-center justify-between gap-3 text-left transition cursor-pointer ${
                    isLight ? 'hover:bg-purple-50/70' : 'hover:bg-[#22193B]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                        isLight ? 'bg-purple-100 text-purple-700' : 'bg-[#261D42] text-[#F0ABFC]'
                      }`}
                    >
                      <LogOut className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className={`text-xs sm:text-[13px] font-extrabold truncate ${isLight ? 'text-slate-900' : 'text-white'}`}>
                        Retourner sur StudyMarket
                      </div>
                      <div className={`text-[11px] font-medium truncate ${isLight ? 'text-slate-500' : 'text-[#A79BC2]'}`}>
                        Quitter la messagerie ClipTok
                      </div>
                    </div>
                  </div>
                  <ArrowLeft className={`w-4 h-4 shrink-0 ${isLight ? 'text-slate-400' : 'text-[#9B8FB8]'}`} />
                </button>
              )}
            </div>
          </div>
        )}

        {/* ---- BARRE DE NAVIGATION BASSE FLOTTANTE MOBILE ---- */}
        <nav
          className={`md:hidden ${
            embedded ? 'absolute' : 'fixed'
          } bottom-3 left-3 right-3 z-30 backdrop-blur-xl border rounded-full p-1.5 flex items-center justify-between shadow-[0_12px_32px_rgba(0,0,0,0.45)] ${
            isLight ? 'bg-white/95 border-purple-200' : 'bg-[#191426]/95 border-[#A855F7]/25'
          }`}
        >
          {(
            [
              { id: 'chats', label: 'Chats', Icon: MessageCircle },
              { id: 'boutiques', label: 'Boutiques', Icon: Store },
              { id: 'produits', label: 'Produits', Icon: ShoppingBag },
              { id: 'reseau', label: 'Réseau', Icon: Users },
              { id: 'profil', label: 'Profil', Icon: User },
            ] as const
          ).map((nav) => {
            const Icon = nav.Icon;
            const active = railTab === nav.id;
            return (
              <button
                key={nav.id}
                type="button"
                onClick={() => setRailTab(nav.id)}
                className={`flex-1 py-1.5 px-1 rounded-full flex flex-col items-center justify-center gap-0.5 transition cursor-pointer ${
                  active
                    ? isLight
                      ? 'bg-purple-100 text-purple-700 shadow-inner'
                      : 'bg-[#2C2343] text-[#D946EF] shadow-inner'
                    : isLight
                    ? 'text-slate-500 hover:text-purple-700'
                    : 'text-[#A79BC2] hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span className="text-[10px] font-bold leading-none">{nav.label}</span>
              </button>
            );
          })}
        </nav>
      </section>

      {/* =================================================================== */}
      {/* DESKTOP PANE 3 / MOBILE CHAT ROOM : ZONE DE CONVERSATION ACTIVE     */}
      {/* =================================================================== */}
      <main
        className={`${
          activeConvId ? 'flex' : 'hidden md:flex'
        } flex-1 flex-col h-full min-w-0 relative overflow-hidden`}
        style={
          isMobileViewport && activeConvId
            ? {
                ...(isLight ? CLIPTOK_CHAT_WALLPAPER_LIGHT_STYLE : CLIPTOK_CHAT_WALLPAPER_STYLE),
                position: 'fixed',
                left: 0,
                right: 0,
                top: 'var(--sc-vv-top, 0px)',
                height: 'var(--sc-vv-h, 100dvh)',
                zIndex: 100010,
                transition: 'height 180ms cubic-bezier(0.22, 1, 0.36, 1), top 180ms cubic-bezier(0.22, 1, 0.36, 1)',
              }
            : isLight
            ? CLIPTOK_CHAT_WALLPAPER_LIGHT_STYLE
            : CLIPTOK_CHAT_WALLPAPER_STYLE
        }
      >
        {activeConversation ? (
          <>
            {/* En-tête de la discussion active */}
            <header
              className={`px-3 sm:px-5 pt-[max(0.75rem,env(safe-area-inset-top))] md:pt-3 pb-3 backdrop-blur-md border-b flex items-center justify-between gap-2 z-20 shrink-0 transition-colors ${
                isLight ? 'bg-white/95 border-purple-200/80' : 'bg-[#130E20]/95 border-[#A855F7]/20'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    if (voiceMode !== 'idle') cancelVoiceRecording();
                    setActiveConvId(null);
                  }}
                  className={`md:hidden p-2 -ml-1 rounded-xl cursor-pointer ${
                    isLight ? 'text-purple-700 hover:bg-purple-100' : 'text-[#E9D5FF] hover:bg-[#231A38]'
                  }`}
                  aria-label="Retour aux discussions"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>

                <div className="relative shrink-0">
                  <div
                    className={`w-10 h-10 rounded-full overflow-hidden flex items-center justify-center font-black text-xs text-white bg-gradient-to-br ${getGradientForId(
                      activeConversation.peerId
                    )}`}
                  >
                    {activeConversation.peerAvatar ? (
                      <img
                        src={activeConversation.peerAvatar}
                        alt={activeConversation.peerName}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      getInitials(activeConversation.peerName)
                    )}
                  </div>
                  <span
                    className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-[#22C55E] border-2 ${
                      isLight ? 'border-white' : 'border-[#130E20]'
                    }`}
                  />
                </div>

                <div className="min-w-0">
                  <h2 className={`text-sm sm:text-[15px] font-extrabold truncate ${isLight ? 'text-slate-900' : 'text-white'}`}>
                    {activeConversation.peerName}
                  </h2>
                  <p className={`text-[11px] font-semibold truncate ${isLight ? 'text-slate-500' : 'text-[#B4A7CF]'}`}>
                    {activeConversation.isSelf
                      ? 'Envoyez-vous un message ou une note'
                      : activeConversation.peerPhone
                      ? `${activeConversation.peerRole === 'boutique' ? 'Boutique' : 'Client'} • ${activeConversation.peerPhone}`
                      : activeConversation.peerRole === 'boutique'
                      ? 'Boutique StudyMarket'
                      : 'Client StudyCloud'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => handleToggleFav(activeConversation.id)}
                  className={`p-2 rounded-xl transition cursor-pointer ${
                    activeConversation.isFavorite
                      ? 'bg-amber-500/20 text-amber-500'
                      : isLight
                      ? 'text-slate-500 hover:text-purple-700 hover:bg-purple-50'
                      : 'text-[#A79BC2] hover:text-white hover:bg-[#1F1833]'
                  }`}
                  title={activeConversation.isFavorite ? 'Retirer des favoris' : 'Ajouter aux favoris'}
                >
                  <Star className={`w-4 h-4 ${activeConversation.isFavorite ? 'fill-amber-400' : ''}`} />
                </button>

                <button
                  type="button"
                  onClick={() => setShowInChatSearch((prev) => !prev)}
                  className={`p-2 rounded-xl transition cursor-pointer ${
                    showInChatSearch
                      ? 'bg-[#A855F7]/25 text-[#C026D3]'
                      : isLight
                      ? 'text-slate-500 hover:text-purple-700 hover:bg-purple-50'
                      : 'text-[#A79BC2] hover:text-white hover:bg-[#1F1833]'
                  }`}
                  title="Rechercher dans la conversation"
                >
                  <Search className="w-4 h-4" />
                </button>

                {!embedded && (
                  <button
                    type="button"
                    onClick={onClose}
                    className={`hidden sm:flex items-center gap-1 px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer transition ${
                      isLight
                        ? 'bg-purple-50 hover:bg-purple-100 border-purple-200 text-purple-700'
                        : 'bg-[#1D1630] hover:bg-[#2A2044] border-[#A855F7]/30 text-[#E9D5FF]'
                    }`}
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Fermer</span>
                  </button>
                )}
              </div>
            </header>

            {/* Recherche dans la conversation */}
            {showInChatSearch && (
              <div className="px-4 py-2 bg-[#161126] border-b border-[#A855F7]/20 flex items-center gap-2 z-10 shrink-0">
                <Search className="w-4 h-4 text-[#C084FC]" />
                <input
                  type="text"
                  value={inChatSearch}
                  onChange={(e) => setInChatSearch(e.target.value)}
                  placeholder="Rechercher un message dans cette discussion..."
                  className="flex-1 bg-transparent text-xs text-white placeholder-[#8B7FA8] outline-none"
                  autoFocus
                />
                {inChatSearch && (
                  <button
                    type="button"
                    onClick={() => setInChatSearch('')}
                    className="text-[#A79BC2] hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}

            {/* Fil des messages */}
            <div
              className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-6 py-4 space-y-2.5"
              onClick={() => {
                if (showEmojiPicker) setShowEmojiPicker(false);
              }}
            >
              {isLoadingMsgs && messages.length === 0 ? (
                <div className="h-full flex items-center justify-center text-[#A79BC2] gap-2">
                  <Loader2 className="w-5 h-5 animate-spin text-[#C026D3]" />
                  <span className="text-xs font-semibold">Chargement des messages...</span>
                </div>
              ) : visibleMessages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center max-w-sm mx-auto space-y-3 py-10">
                  <div className="w-16 h-16 rounded-3xl bg-gradient-to-br from-[#A855F7]/25 via-[#C026D3]/20 to-[#EC4899]/25 border border-[#C084FC]/40 flex items-center justify-center text-[#F0ABFC] shadow-lg">
                    <MessageCircle className="w-8 h-8" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-sm font-black text-white">
                      Démarrez la discussion avec {activeConversation.peerName}
                    </h3>
                    <p className="text-xs text-[#A79BC2] leading-relaxed">
                      Posez vos questions sur les produits, la disponibilité, la livraison ou négociez directement ici sur ClipTok.
                    </p>
                  </div>
                </div>
              ) : (
                visibleMessages.map((msg, idx) => {
                  const isMine = msg.sender_id === myUserId || (Boolean(me?.id) && msg.sender_id === me?.id);
                  const prevDateChip = idx > 0 ? formatDateChip(visibleMessages[idx - 1].created_at) : '';
                  const currentDateChip = formatDateChip(msg.created_at);
                  const showDateChip = idx === 0 || currentDateChip !== prevDateChip;

                  return (
                    <React.Fragment key={msg.id}>
                      {showDateChip && (
                        <div className="flex justify-center py-1.5">
                          <span
                            className={`px-3 py-1 rounded-full border text-[10.5px] font-bold shadow-sm ${
                              isLight
                                ? 'bg-white/90 border-purple-200 text-purple-700'
                                : 'bg-[#19132B]/90 border-[#A855F7]/25 text-[#C4B5FD]'
                            }`}
                          >
                            {currentDateChip}
                          </span>
                        </div>
                      )}

                      <div className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}>
                        <div
                          className={`max-w-[84%] sm:max-w-[68%] rounded-2xl px-3.5 py-2.5 shadow-md space-y-1.5 chat-selectable ${
                            isMine
                              ? 'bg-gradient-to-br from-[#9333EA] via-[#A855F7] to-[#C026D3] text-white rounded-br-sm'
                              : isLight
                              ? 'bg-white border border-purple-200/80 text-slate-900 rounded-bl-sm'
                              : 'bg-[#1B152C] border border-[#A855F7]/25 text-[#F5F3FF] rounded-bl-sm'
                          }`}
                        >
                          {/* Carte produit attachée dans le message */}
                          {msg.product_title && (
                            <div className="p-2 rounded-xl bg-black/25 border border-white/15 flex items-center gap-2.5">
                              {msg.product_image && (
                                <img
                                  src={msg.product_image}
                                  alt={msg.product_title}
                                  className="w-11 h-11 rounded-lg object-contain bg-[#241B3E] p-0.5 shrink-0"
                                />
                              )}
                              <div className="min-w-0">
                                <div className="text-xs font-extrabold text-white truncate">
                                  {msg.product_title}
                                </div>
                                {msg.product_price && (
                                  <div className="text-[11px] font-black text-amber-300">
                                    {msg.product_price}
                                  </div>
                                )}
                              </div>
                            </div>
                          )}

                          {/* Message vocal chiffré AES-256-GCM */}
                          {msg.message_type === 'voice' && msg.attachment_url && (
                            <ClipTokVoicePlayer
                              messageId={msg.id}
                              attachmentUrl={msg.attachment_url}
                              attachmentMime={msg.attachment_mime}
                              durationSec={msg.audio_duration_sec}
                              waveformJson={msg.audio_waveform}
                              isEncrypted={Number(msg.is_encrypted || 0) === 1}
                              encryptionIv={msg.encryption_iv}
                              encryptionKey={activeConversation?.encryptionKey}
                              isMine={isMine}
                              isLight={isLight}
                            />
                          )}

                          {/* Vidéo (<= 60s) ou Document sécurisé (PDF, Word, Excel, PPT, TXT...) */}
                          {(msg.message_type === 'video' || msg.message_type === 'document') && msg.attachment_url && (
                            <ClipTokAttachmentCard
                              kind={msg.message_type === 'video' ? 'video' : 'document'}
                              url={msg.attachment_url}
                              fileName={msg.attachment_name || (msg.message_type === 'video' ? 'video.mp4' : 'document')}
                              fileSize={msg.attachment_size}
                              durationSec={msg.audio_duration_sec}
                              isMine={isMine}
                              isLight={isLight}
                            />
                          )}

                          {/* Image envoyée (cliquable pour agrandir) */}
                          {msg.image_url && (
                            <button
                              type="button"
                              onClick={() => setZoomedImageUrl(msg.image_url || null)}
                              className="block rounded-xl overflow-hidden border border-white/15 cursor-zoom-in relative group"
                            >
                              <img
                                src={msg.image_url}
                                alt="Photo ClipTok"
                                className="max-h-64 w-auto object-contain rounded-xl"
                              />
                              <span className="absolute bottom-2 right-2 p-1.5 rounded-lg bg-black/60 text-white opacity-0 group-hover:opacity-100 transition">
                                <ZoomIn className="w-3.5 h-3.5" />
                              </span>
                            </button>
                          )}

                          {/* Texte du message */}
                          {msg.body && (
                            <p className="text-[13px] leading-relaxed whitespace-pre-wrap break-words font-medium">
                              {msg.body}
                            </p>
                          )}

                          {/* Heure + coches de lecture */}
                          <div className="flex items-center justify-end gap-1 pt-0.5 text-[10px] opacity-80">
                            <span>{formatShortTime(msg.created_at)}</span>
                            {isMine &&
                              (msg.is_read ? (
                                <CheckCheck className="w-3.5 h-3.5 text-[#FDE047]" />
                              ) : (
                                <Check className="w-3.5 h-3.5 text-white/80" />
                              ))}
                          </div>
                        </div>
                      </div>
                    </React.Fragment>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Zone de saisie + Enregistreur vocal chiffré + Pièces jointes sécurisées */}
            <div data-kb-self-managed="true" className="shrink-0 z-20 relative">
              {/* Inputs fichiers cachés partagés Desktop & Mobile (images, vidéos <=60s, Word, PDF, Excel, PPT, TXT — bloque logiciels/archives) */}
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.ods,.odp,.txt,.csv,.rtf,.md"
                onChange={handlePickSafeFile}
                className="hidden"
              />
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handlePickSafeFile}
                className="hidden"
              />

              {/* Alerte sécurité si un fichier dangereux / logiciel / archive / vidéo > 60s est refusé */}
              {securityBlockedMsg && (
                <div className="px-3 sm:px-4 pb-1.5">
                  <div className="p-2.5 rounded-2xl bg-rose-500/15 border border-rose-500/40 text-rose-200 flex items-start justify-between gap-2 text-xs shadow-lg backdrop-blur-md">
                    <div className="flex items-start gap-2 min-w-0">
                      <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                      <span className={`font-semibold leading-snug ${isLight ? 'text-rose-700' : 'text-rose-200'}`}>
                        {securityBlockedMsg}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSecurityBlockedMsg(null)}
                      className="p-0.5 rounded-full hover:bg-rose-500/20 text-rose-400 shrink-0 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {/* Barre Réponses rapides vendeur (uniquement si configurées dans le tableau de bord) */}
              {voiceMode === 'idle' && sellerQuickReplies.length > 0 && (
                <div
                  className={`px-3 sm:px-4 py-1.5 border-t flex items-center gap-1.5 overflow-x-auto no-scrollbar ${
                    isLight ? 'bg-white/90 border-purple-200/70' : 'bg-[#140F22]/90 border-[#A855F7]/15'
                  }`}
                >
                  {sellerQuickReplies.map((qr) => (
                    <button
                      key={qr.id}
                      type="button"
                      onClick={() => setDraftText(qr.body)}
                      className={`px-2.5 py-1 rounded-full border text-[10.5px] font-bold whitespace-nowrap cursor-pointer inline-flex items-center gap-1 shrink-0 ${
                        isLight
                          ? 'bg-purple-50 hover:bg-purple-100 border-purple-200 text-purple-700'
                          : 'bg-[#241B3E] hover:bg-[#312454] border-[#A855F7]/35 text-[#E9D5FF]'
                      }`}
                    >
                      <Zap className="w-3 h-3 text-[#C026D3]" />
                      <span>{qr.title}</span>
                    </button>
                  ))}
                </div>
              )}

              {/* Sélecteur d'emojis compact */}
              {voiceMode === 'idle' && showEmojiPicker && (
                <div className="px-3 sm:px-4 pb-1.5">
                  <div
                    className={`p-2.5 rounded-2xl backdrop-blur-xl border shadow-2xl grid grid-cols-8 gap-1 max-w-sm ${
                      isLight ? 'bg-white/95 border-purple-200' : 'bg-[#1A1429]/95 border-[#A855F7]/30'
                    }`}
                  >
                    {CLIPTOK_QUICK_EMOJIS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => handleInsertEmoji(emoji)}
                        className={`h-9 rounded-xl active:scale-90 text-lg flex items-center justify-center transition cursor-pointer ${
                          isLight ? 'hover:bg-purple-50' : 'hover:bg-white/10'
                        }`}
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Prévisualisation fichier / image / produit avant envoi */}
              {voiceMode === 'idle' && (pendingImage || pendingFile || attachedProduct) && (
                <div
                  className={`px-4 py-2 border-t flex items-center gap-3 flex-wrap ${
                    isLight ? 'bg-white/95 border-purple-200/80' : 'bg-[#161026]/95 border-[#A855F7]/25'
                  }`}
                >
                  {pendingImage && (
                    <div className="relative inline-flex items-center gap-2 p-1.5 pr-7 rounded-xl bg-[#241B3E] border border-[#C084FC]/40 text-white">
                      <img
                        src={pendingImage.base64}
                        alt={pendingImage.name}
                        className="w-11 h-11 rounded-lg object-cover"
                      />
                      <span className="text-[11px] font-semibold max-w-[140px] truncate">{pendingImage.name}</span>
                      <button
                        type="button"
                        onClick={() => setPendingImage(null)}
                        className="absolute top-1 right-1 p-0.5 rounded-full bg-black/60 text-white hover:bg-rose-600 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  )}

                  {pendingFile && (
                    <div
                      className={`relative inline-flex items-center gap-2.5 p-2 pr-8 rounded-xl border ${
                        isLight
                          ? 'bg-purple-50 border-purple-200 text-slate-900'
                          : 'bg-[#241B3E] border-[#C084FC]/40 text-white'
                      }`}
                    >
                      {pendingFile.kind === 'image' && pendingFile.previewUrl ? (
                        <img
                          src={pendingFile.previewUrl}
                          alt={pendingFile.file.name}
                          className="w-11 h-11 rounded-lg object-cover shrink-0"
                        />
                      ) : pendingFile.kind === 'video' ? (
                        <div className="w-10 h-10 rounded-lg bg-[#9333EA]/25 text-[#E879F9] flex items-center justify-center shrink-0">
                          <Film className="w-5 h-5" />
                        </div>
                      ) : (
                        <div className="w-10 h-10 rounded-lg bg-sky-500/20 text-sky-400 flex items-center justify-center shrink-0">
                          <FileText className="w-5 h-5" />
                        </div>
                      )}
                      <div className="min-w-0 text-[11px] leading-tight">
                        <div className="font-extrabold max-w-[175px] truncate">{pendingFile.file.name}</div>
                        <div className={isLight ? 'text-slate-500 font-semibold mt-0.5' : 'text-[#C4B5FD] font-semibold mt-0.5'}>
                          {formatByteSize(pendingFile.file.size)}
                          {pendingFile.kind === 'video' && pendingFile.durationSec
                            ? ` • ${Math.round(pendingFile.durationSec)}s (≤ 60s)`
                            : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (pendingFile.previewUrl) URL.revokeObjectURL(pendingFile.previewUrl);
                          setPendingFile(null);
                        }}
                        className="absolute top-1.5 right-1.5 p-0.5 rounded-full bg-black/60 text-white hover:bg-rose-600 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  )}

                  {attachedProduct && (
                    <div className="relative inline-flex items-center gap-2 p-1.5 pr-7 rounded-xl bg-[#241B3E] border border-[#C084FC]/40 text-white">
                      <ShoppingBag className="w-4 h-4 text-[#F0ABFC] shrink-0" />
                      <div className="text-[11px] leading-tight">
                        <div className="font-extrabold max-w-[160px] truncate">{attachedProduct.title}</div>
                        <div className="text-[#F0ABFC] font-bold">{attachedProduct.price}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setAttachedProduct(null)}
                        className="absolute top-1 right-1 p-0.5 rounded-full bg-black/60 text-white hover:bg-rose-600 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* ---- ENREGISTREUR VOCAL CHIFFRÉ (IMAGES 2 & 3) ---- */}
              {voiceMode !== 'idle' ? (
                <ClipTokVoiceRecorderBar
                  mode={voiceMode}
                  isPaused={isVoicePaused}
                  isUploading={isSendingVoice}
                  elapsedSec={voiceElapsedSec}
                  waveformBars={voiceWaveform}
                  slideOffsetX={voiceSlideX}
                  slideOffsetY={voiceSlideY}
                  isLight={isLight}
                  isKeyboardOpen={isKeyboardOpen}
                  onCancel={cancelVoiceRecording}
                  onLock={() => {
                    setVoiceMode('locked');
                    setVoiceSlideX(0);
                    setVoiceSlideY(0);
                  }}
                  onTogglePause={toggleVoicePause}
                  onSend={sendRecordedVoice}
                />
              ) : (
                <>
                  {/* ---- BARRE DE SAISIE ORDINATEUR (IDENTIQUE IMAGE 3) ---- */}
                  <form
                    onSubmit={handleSendMessage}
                    className="hidden md:block px-4 py-3 bg-transparent"
                  >
                    <div
                      className={`w-full flex items-center gap-2 border focus-within:border-[#C084FC]/60 rounded-full px-3.5 py-2 shadow-[0_6px_24px_rgba(0,0,0,0.28)] transition ${
                        isLight
                          ? 'bg-white border-purple-200 text-slate-900'
                          : 'bg-[#201A2E]/95 border-white/10 text-white'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setShowEmojiPicker(false);
                          fileInputRef.current?.click();
                        }}
                        className={`p-1.5 rounded-full transition cursor-pointer shrink-0 ${
                          isLight
                            ? 'text-slate-500 hover:text-purple-700 hover:bg-purple-50'
                            : 'text-[#C8C0DA] hover:text-white hover:bg-white/10'
                        }`}
                        title="Joindre photo, vidéo (≤ 60s), PDF, Word, Excel..."
                      >
                        <Paperclip className="w-5 h-5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => setShowEmojiPicker((prev) => !prev)}
                        className={`p-1.5 rounded-full transition cursor-pointer shrink-0 ${
                          showEmojiPicker
                            ? 'text-[#C026D3] bg-[#A855F7]/20'
                            : isLight
                            ? 'text-slate-500 hover:text-purple-700 hover:bg-purple-50'
                            : 'text-[#C8C0DA] hover:text-white hover:bg-white/10'
                        }`}
                        title="Emojis"
                      >
                        <Smile className="w-5 h-5" />
                      </button>

                      <input
                        ref={textInputRef}
                        type="text"
                        value={draftText}
                        onChange={(e) => setDraftText(e.target.value)}
                        onFocus={() => setShowEmojiPicker(false)}
                        placeholder="Entrez un message"
                        className={`flex-1 bg-transparent text-[14px] outline-none min-w-0 py-1 px-1 ${
                          isLight ? 'text-slate-900 placeholder-slate-400' : 'text-white placeholder-[#9B93B3]'
                        }`}
                      />

                      {hasDraftContent ? (
                        <button
                          type="submit"
                          disabled={isSending}
                          className="w-9 h-9 rounded-full bg-gradient-to-br from-[#A855F7] via-[#C026D3] to-[#EC4899] hover:brightness-110 disabled:opacity-40 text-white flex items-center justify-center shrink-0 shadow-md active:scale-95 transition cursor-pointer"
                          title="Envoyer"
                        >
                          {isSending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={isSendingVoice}
                          onPointerDown={handleMicPointerDown}
                          className={`p-1.5 rounded-full transition cursor-pointer shrink-0 touch-none ${
                            isLight
                              ? 'text-slate-600 hover:text-purple-700 hover:bg-purple-50'
                              : 'text-[#C8C0DA] hover:text-white hover:bg-white/10'
                          }`}
                          title="Enregistrer un message vocal chiffré (cliquez ou maintenez)"
                        >
                          {isSendingVoice ? <Loader2 className="w-5 h-5 animate-spin" /> : <Mic className="w-5 h-5" />}
                        </button>
                      )}
                    </div>
                  </form>

                  {/* ---- BARRE DE SAISIE TÉLÉPHONE (IDENTIQUE IMAGE 4 + CLAVIER FLUIDE) ---- */}
                  <form
                    onSubmit={handleSendMessage}
                    className={`md:hidden px-2.5 pt-2 flex items-end gap-2 bg-transparent ${
                      isKeyboardOpen ? 'pb-2' : 'pb-[max(0.625rem,env(safe-area-inset-bottom))]'
                    }`}
                  >
                    <div
                      className={`flex-1 min-w-0 flex items-center gap-1 border focus-within:border-[#C084FC]/60 rounded-full px-2.5 py-1.5 min-h-[46px] shadow-[0_4px_18px_rgba(0,0,0,0.28)] transition ${
                        isLight
                          ? 'bg-white border-purple-200 text-slate-900'
                          : 'bg-[#1F1A2C]/95 border-white/10 text-white'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setShowEmojiPicker((prev) => !prev)}
                        className={`p-1.5 rounded-full transition cursor-pointer shrink-0 ${
                          showEmojiPicker
                            ? 'text-[#C026D3]'
                            : isLight
                            ? 'text-slate-500 active:text-purple-700'
                            : 'text-[#A79BC2] active:text-white'
                        }`}
                        title="Emojis"
                      >
                        <Smile className="w-[22px] h-[22px]" />
                      </button>

                      <input
                        ref={mobileTextInputRef}
                        type="text"
                        value={draftText}
                        onChange={(e) => setDraftText(e.target.value)}
                        onFocus={() => {
                          setShowEmojiPicker(false);
                          window.setTimeout(() => {
                            messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
                          }, 220);
                        }}
                        placeholder="Message"
                        className={`flex-1 min-w-0 bg-transparent text-[15px] outline-none py-1 px-0.5 ${
                          isLight ? 'text-slate-900 placeholder-slate-400' : 'text-white placeholder-[#8E86A8]'
                        }`}
                      />

                      <button
                        type="button"
                        onClick={() => {
                          setShowEmojiPicker(false);
                          fileInputRef.current?.click();
                        }}
                        className={`p-1.5 rounded-full transition cursor-pointer shrink-0 ${
                          isLight ? 'text-slate-500 active:text-purple-700' : 'text-[#A79BC2] active:text-white'
                        }`}
                        title="Joindre photo, vidéo (≤ 60s), PDF, Word..."
                      >
                        <Paperclip className="w-[21px] h-[21px]" />
                      </button>

                      {!draftText && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowEmojiPicker(false);
                            cameraInputRef.current?.click();
                          }}
                          className={`p-1.5 rounded-full transition cursor-pointer shrink-0 ${
                            isLight ? 'text-slate-500 active:text-purple-700' : 'text-[#A79BC2] active:text-white'
                          }`}
                          title="Prendre une photo"
                        >
                          <Camera className="w-[21px] h-[21px]" />
                        </button>
                      )}
                    </div>

                    {hasDraftContent ? (
                      <button
                        type="submit"
                        disabled={isSending}
                        className="w-[46px] h-[46px] rounded-full bg-gradient-to-br from-[#A855F7] via-[#C026D3] to-[#EC4899] hover:brightness-110 disabled:opacity-40 text-white flex items-center justify-center shrink-0 shadow-[0_6px_20px_-4px_rgba(192,38,211,0.75)] active:scale-95 transition cursor-pointer"
                        title="Envoyer"
                      >
                        {isSending ? <Loader2 className="w-5 h-5 animate-spin" /> : <Send className="w-5 h-5" />}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isSendingVoice}
                        onPointerDown={handleMicPointerDown}
                        className="w-[46px] h-[46px] rounded-full bg-gradient-to-br from-[#A855F7] via-[#C026D3] to-[#EC4899] hover:brightness-110 text-white flex items-center justify-center shrink-0 shadow-[0_6px_20px_-4px_rgba(192,38,211,0.75)] active:scale-95 transition cursor-pointer touch-none"
                        title="Maintenir pour enregistrer un vocal chiffré"
                      >
                        {isSendingVoice ? <Loader2 className="w-5 h-5 animate-spin" /> : <Mic className="w-5 h-5" />}
                      </button>
                    )}
                  </form>
                </>
              )}
            </div>
          </>
        ) : (
          /* Écran d'accueil Desktop ClipTok lorsqu'aucune discussion n'est encore ouverte */
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <div className="max-w-md space-y-5">
              <div className="w-20 h-20 mx-auto rounded-3xl bg-gradient-to-br from-[#A855F7] via-[#C026D3] to-[#EC4899] flex items-center justify-center shadow-[0_16px_42px_-8px_rgba(192,38,211,0.55)]">
                <MessageCircle className="w-10 h-10 text-white" />
              </div>
              <div className="space-y-2">
                <div className="flex flex-col items-center leading-none">
                  <h2
                    className={`text-3xl font-black tracking-tight bg-clip-text text-transparent ${
                      isLight
                        ? 'bg-gradient-to-r from-[#7C3AED] via-[#C026D3] to-[#EC4899]'
                        : 'bg-gradient-to-r from-[#F5D0FE] via-[#E879F9] to-[#EC4899]'
                    }`}
                  >
                    ClipTok
                  </h2>
                  <span
                    className={`text-[11px] font-bold tracking-[0.2em] uppercase mt-1 ${
                      isLight ? 'text-purple-600/85' : 'text-[#C4B5FD]/85'
                    }`}
                  >
                    Business
                  </span>
                </div>
                <p className={`text-sm leading-relaxed ${isLight ? 'text-slate-600' : 'text-[#B4A7CF]'}`}>
                  Discutez en direct avec vos clients et les boutiques StudyCloud, envoyez des vocaux chiffrés, photos, vidéos (≤ 60s) et documents en toute sécurité.
                </p>
              </div>
              {!embedded && (
                <div className="flex items-center justify-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={onClose}
                    className={`px-4 py-2.5 rounded-2xl border font-bold text-xs transition cursor-pointer ${
                      isLight
                        ? 'bg-white hover:bg-purple-50 border-purple-200 text-purple-700 shadow-xs'
                        : 'bg-[#1C1530] hover:bg-[#261D40] border-[#A855F7]/30 text-[#E9D5FF]'
                    }`}
                  >
                    Retour au marché
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      {/* =================================================================== */}
      {/* MODAL : NOUVELLE DISCUSSION (CHOISIR CLIENT OU BOUTIQUE)            */}
      {/* =================================================================== */}
      {isNewChatModalOpen && (
        <div
          className="fixed inset-0 z-[100015] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn"
          onClick={() => setIsNewChatModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-[82vh] bg-[#140F22] border border-[#A855F7]/35 rounded-3xl shadow-2xl flex flex-col overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-[#A855F7]/20 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#A855F7] to-[#EC4899] flex items-center justify-center text-white">
                  <SquarePen className="w-4 h-4" />
                </div>
                <h3 className="text-sm font-black text-white">Nouvelle discussion ClipTok</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsNewChatModalOpen(false)}
                className="p-1.5 rounded-xl text-[#A79BC2] hover:text-white hover:bg-[#221A38] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 border-b border-[#A855F7]/15">
              <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-2xl bg-[#1D1630] border border-[#A855F7]/25 focus-within:border-[#C084FC]">
                <Search className="w-4 h-4 text-[#9B8FB8]" />
                <input
                  type="text"
                  value={newChatSearch}
                  onChange={(e) => setNewChatSearch(e.target.value)}
                  placeholder="Nom de boutique, client, téléphone ou email..."
                  className="flex-1 bg-transparent text-xs text-white placeholder-[#8B7FA8] outline-none"
                  autoFocus
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
              {/* Boutiques du marché */}
              {marketShops
                .filter((s) => !newChatSearch.trim() || s.name.toLowerCase().includes(newChatSearch.toLowerCase()))
                .map((s) => (
                  <button
                    key={`modal-shop-${s.id}`}
                    type="button"
                    onClick={() =>
                      handleStartConversation({
                        id: s.id,
                        name: s.name,
                        avatar: s.avatar,
                        phone: s.phone,
                        role: 'boutique',
                        product: s.sampleProduct,
                      })
                    }
                    className="w-full p-2.5 rounded-2xl hover:bg-[#211938] flex items-center gap-3 text-left transition cursor-pointer"
                  >
                    <div
                      className={`w-10 h-10 rounded-full overflow-hidden flex items-center justify-center font-black text-xs text-white bg-gradient-to-br ${getGradientForId(
                        s.id
                      )} shrink-0`}
                    >
                      {s.avatar ? <img src={s.avatar} alt={s.name} className="w-full h-full object-cover" /> : getInitials(s.name)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-extrabold text-white truncate">{s.name}</div>
                      <div className="text-[10.5px] text-[#E879F9] font-semibold truncate">
                        Boutique StudyMarket • {s.productCount} article{s.productCount > 1 ? 's' : ''}
                      </div>
                    </div>
                  </button>
                ))}

              {/* Utilisateurs / Clients StudyCloud */}
              {contacts
                .filter((c) => !marketShops.some((s) => s.id === c.id))
                .map((c) => (
                  <button
                    key={`modal-contact-${c.id}`}
                    type="button"
                    onClick={() =>
                      handleStartConversation({
                        id: c.id,
                        name: c.name,
                        avatar: c.avatar,
                        phone: c.phone,
                        role: c.role,
                      })
                    }
                    className="w-full p-2.5 rounded-2xl hover:bg-[#211938] flex items-center gap-3 text-left transition cursor-pointer"
                  >
                    <div
                      className={`w-10 h-10 rounded-full overflow-hidden flex items-center justify-center font-black text-xs text-white bg-gradient-to-br ${getGradientForId(
                        c.id
                      )} shrink-0`}
                    >
                      {c.avatar ? <img src={c.avatar} alt={c.name} className="w-full h-full object-cover" /> : getInitials(c.name)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-extrabold text-white truncate">
                        {c.name} {c.isSelf ? '(vous)' : ''}
                      </div>
                      <div className="text-[10.5px] text-[#A79BC2] truncate">
                        {c.role === 'boutique' ? 'Boutique' : 'Client StudyCloud'}
                        {c.phone ? ` • ${c.phone}` : ''}
                      </div>
                    </div>
                  </button>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* APERÇU PLEIN ÉCRAN D'UNE IMAGE ENVOYÉE DANS CLIPTOK                 */}
      {/* =================================================================== */}
      {zoomedImageUrl && (
        <div
          className="fixed inset-0 z-[100025] bg-black/92 backdrop-blur-md flex items-center justify-center p-4 animate-fadeIn"
          onClick={() => setZoomedImageUrl(null)}
        >
          <button
            type="button"
            onClick={() => setZoomedImageUrl(null)}
            className="absolute top-4 right-4 p-2.5 rounded-full bg-stone-900/90 hover:bg-[#C026D3] text-white border border-white/20 cursor-pointer transition"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={zoomedImageUrl}
            alt="Aperçu ClipTok"
            onClick={(e) => e.stopPropagation()}
            className="max-w-[94vw] max-h-[88vh] object-contain rounded-2xl shadow-2xl"
          />
        </div>
      )}
    </div>
  );
};
