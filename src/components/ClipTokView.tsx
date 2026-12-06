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
  Reply,
  Pin,
  Share2,
  Trash2,
  CheckSquare,
  Ban,
  BadgeCheck,
  MapPin,
  Flame,
  Video,
  ArrowRight,
  Package,
  Play,
  SlidersHorizontal,
  Bookmark,
  Heart,
  ShoppingCart,
} from 'lucide-react';
import {
  StudyCloudAPI,
  ClipTokConversation,
  ClipTokMessage,
  ClipTokContact,
  ClipTokReplySnapshot,
  fetchClipTokConversations,
  fetchClipTokContacts,
  openClipTokConversation,
  fetchClipTokMessages,
  sendClipTokMessage,
  toggleClipTokFavorite,
  uploadClipTokAttachment,
  pingClipTokPresence,
  claimClipTokMessageDownload,
  reactClipTokMessage,
  pinClipTokMessage,
  deleteClipTokMessages,
  forwardClipTokMessages,
} from '../services/api';
import { MarketplaceProductItem } from './MarketplaceStorefront';
import { ProductDetailView } from './ProductDetailView';
import { MarketplaceCheckoutModal, type CheckoutProductItem } from './MarketplaceCheckoutModal';
import { mapApiRowToMarketplaceProduct } from '../utils/mapMarketplaceProduct';
import { useBackHandler } from '../services/backNavigation';
import { validateFilesForStrictSafeMenuAsync } from '../services/fileTypeValidator';
import {
  encryptTextMessage,
  decryptTextMessage,
  encryptFileBlob,
  encryptVoiceBlob,
} from '../utils/cliptokCrypto';
import { playClipTokSendSound, playClipTokReceiveSound } from '../utils/cliptokSounds';
import { generateVideoPosterDataUrl, generateDocumentPreviewDataUrl } from '../utils/cliptokPreview';
import {
  isClipTokNotificationsEnabled,
  toggleClipTokNotificationsPref,
  pushInAppHeadsUp,
} from './HeadsUpNotificationCenter';
import { PushNotificationService } from '../services/pushNotifications';
import { ClipTokVoicePlayer, registerLocalVoiceUrl } from './cliptok/ClipTokVoicePlayer';
import {
  ClipTokAttachmentCard,
  setCachedClipTokMediaUrl,
  getCachedDecryptedClipTokBlob,
} from './cliptok/ClipTokAttachmentCard';
import { ClipTokVoiceRecorderBar } from './cliptok/ClipTokVoiceRecorderBar';
import { ClipTokStatusTicks } from './cliptok/ClipTokStatusTicks';
import {
  ClipTokSmartContextMenu,
  ClipTokShareForwardModal,
  ClipTokDeleteModal,
  type ContextMenuState,
  type ForwardContactItem,
} from './cliptok/ClipTokMessageActions';
import { ClipTokMarketProductCard } from './cliptok/ClipTokMarketProductCard';
import { ClipTokShopStorefrontPanel } from './cliptok/ClipTokShopStorefrontPanel';
import {
  ClipTokNetworkVideoFeed,
  type ClipTokVideoFeedRow,
  type ClipTokVideoShopItem,
} from './cliptok/ClipTokNetworkVideoFeed';
import { ClipTokBuyerHubPanel, type ClipTokBuyerHubTab } from './cliptok/ClipTokBuyerHubPanel';
import { ClipTokDelmasAiPanel } from './cliptok/ClipTokDelmasAiPanel';
import {
  ClipTokAttachmentComposerModal,
  type StagedClipTokFile,
} from './cliptok/ClipTokAttachmentComposerModal';
import { ClipTokCameraModal } from './cliptok/ClipTokCameraModal';
import { DelmasRobot } from './DelmasRobot';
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
  cartItemIds?: string[];
  followedSellerIds?: string[];
  setFollowedSellerIds?: React.Dispatch<React.SetStateAction<string[]>>;
  onToggleCartItem?: (productId: string, productTitle?: string) => void;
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

const CLIPTOK_NAV_STATE_KEY = 'cliptok_nav_state_v1';
const CLIPTOK_WATCHED_VIDEOS_KEY = 'cliptok_watched_video_ids_v1';

interface SavedClipTokNavState {
  railTab?: ClipTokRailTab;
  activeConvId?: string | null;
  openedShop?: { id: string; name: string } | null;
  selectedVideoShopId?: string | null;
  detailProductId?: string | null;
  isDelmasOpen?: boolean;
  isBuyerHubOpen?: boolean;
  buyerHubTab?: ClipTokBuyerHubTab;
}

function readSavedClipTokNavState(embedded: boolean): SavedClipTokNavState {
  if (embedded || typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(CLIPTOK_NAV_STATE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as SavedClipTokNavState;
  } catch {
    return {};
  }
}

function formatNotifBadge(count: number): string {
  if (count <= 0) return '';
  if (count === 1) return '1';
  return count > 9 ? '9+' : `${count}+`;
}

function getSafeShopButtonStyle(hex?: string): React.CSSProperties {
  const clean = String(hex || '').replace('#', '').trim();
  if (clean.length !== 6 || !/^[0-9a-fA-F]{6}$/.test(clean)) {
    return { backgroundColor: '#EA580C', color: '#ffffff' };
  }
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  if (lum > 0.72) {
    return {
      backgroundColor: `#${clean}`,
      color: '#0f172a',
      border: '1px solid #cbd5e1',
    };
  }
  return { backgroundColor: `#${clean}`, color: '#ffffff' };
}

export const ClipTokView: React.FC<ClipTokViewProps> = ({
  isOpen,
  isSidebarHidden = false,
  embedded = false,
  actorUserId,
  sellerQuickReplies = [],
  productsList,
  initialTarget,
  cartItemIds: propCartItemIds,
  followedSellerIds: propFollowedSellerIds,
  setFollowedSellerIds: propSetFollowedSellerIds,
  onToggleCartItem: propOnToggleCartItem,
  onClose,
  onUnreadChange,
  onConversationsCountChange,
  onSelectProduct,
  triggerToast,
}) => {
  const initialNavState = useMemo(() => readSavedClipTokNavState(embedded), [embedded]);
  const [me, setMe] = useState<{ id: string; name: string; avatar: string; phone: string; isShop?: boolean; shopName?: string } | null>(null);
  const [conversations, setConversations] = useState<ClipTokConversation[]>([]);
  const [contacts, setContacts] = useState<ClipTokContact[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(() => initialNavState.activeConvId || null);
  const activeConvIdRef = useRef<string | null>(activeConvId);
  activeConvIdRef.current = activeConvId;
  const [messages, setMessages] = useState<ClipTokMessage[]>([]);

  const [railTab, setRailTab] = useState<ClipTokRailTab>(() => {
    const saved = initialNavState.railTab;
    if (saved && ['chats', 'boutiques', 'produits', 'reseau', 'profil'].includes(saved)) return saved;
    return 'chats';
  });
  const [chatFilter, setChatFilter] = useState<ChatFilter>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [inChatSearch, setInChatSearch] = useState('');
  const [showInChatSearch, setShowInChatSearch] = useState(false);

  const [isLoadingConvs, setIsLoadingConvs] = useState(false);
  const [isLoadingMsgs, setIsLoadingMsgs] = useState(false);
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
  const [stagedFiles, setStagedFiles] = useState<StagedClipTokFile[]>([]);
  const [isCameraModalOpen, setIsCameraModalOpen] = useState(false);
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

  // Enregistreur vocal chiffré AES-256-GCM (Couleur violet + pré-écoute avant envoi + mobile 100 % réactif)
  const [voiceMode, setVoiceMode] = useState<'idle' | 'holding' | 'locked'>('idle');
  const [isVoicePaused, setIsVoicePaused] = useState(false);
  const [voiceElapsedSec, setVoiceElapsedSec] = useState(0);
  const [voiceWaveform, setVoiceWaveform] = useState<number[]>([]);
  const [voicePreviewUrl, setVoicePreviewUrl] = useState<string | null>(null);
  const [voiceSlideX, setVoiceSlideX] = useState(0);
  const [voiceSlideY, setVoiceSlideY] = useState(0);

  // Actions intelligentes : réponse citée, swipe-to-reply, sélection multiple, menu contextuel, partage, suppression
  const [replyTarget, setReplyTarget] = useState<ClipTokReplySnapshot | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [selectedMsgIds, setSelectedMsgIds] = useState<string[]>([]);
  const [showMultiActionMenu, setShowMultiActionMenu] = useState(false);
  const [shareModalMessages, setShareModalMessages] = useState<ClipTokMessage[]>([]);
  const [deleteModalMessages, setDeleteModalMessages] = useState<ClipTokMessage[]>([]);
  const [swipingMsgId, setSwipingMsgId] = useState<string | null>(null);
  const [swipeOffsetX, setSwipeOffsetX] = useState<number>(0);

  const longPressTimerRef = useRef<number | null>(null);
  const swipeStartRef = useRef<{ msgId: string; x: number; y: number; triggered: boolean } | null>(null);
  const lastKnownMsgCountRef = useRef<number>(0);
  const voiceHoldTimerRef = useRef<number | null>(null);
  const skipNextMicClickRef = useRef<boolean>(false);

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

  const [browserNotifPerm, setBrowserNotifPerm] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  );
  const [notifBannerDismissed, setNotifBannerDismissed] = useState(false);

  const handleActivateBrowserPush = async () => {
    const result = await toggleClipTokNotificationsPref(true);
    setNotificationsEnabled(true);
    setBrowserNotifPerm(result.permission);
    if (result.permission === 'granted') {
      await PushNotificationService.showNotification('StudyCloud • ClipTok Business', {
        body: 'Notifications activées ! Vous recevrez vos nouveaux messages ici avec le logo StudyCloud.',
        icon: '/icons/icon-192x192.png',
        badge: '/icons/icon-72x72.png',
        tag: 'cliptok-welcome-notif',
        renotify: true,
        data: { type: 'OPEN_CLIPTOK', url: '/?open=cliptok' },
      });
      pushInAppHeadsUp({
        title: 'StudyCloud • ClipTok',
        body: 'Notifications téléphone & ordinateur activées avec succès !',
        appLabel: 'Notifications actives',
        avatar: myResolvedAvatar,
        kind: 'cliptok',
        convId: activeConvId || undefined,
      });
    } else if (result.permission === 'denied' && triggerToast) {
      triggerToast(
        "Notifications bloquées dans votre navigateur. Cliquez sur l'icône cadenas en haut pour autoriser les notifications."
      );
    }
  };

  const handleToggleNotifications = async () => {
    const next = !notificationsEnabled;
    const result = await toggleClipTokNotificationsPref(next);
    setNotificationsEnabled(result.enabled);
    setBrowserNotifPerm(result.permission);
    if (result.enabled) {
      if (result.permission === 'granted') {
        await PushNotificationService.showNotification('StudyCloud • ClipTok Business', {
          body: 'Notifications Push activées sur cet appareil !',
          icon: '/icons/icon-192x192.png',
          badge: '/icons/icon-72x72.png',
          tag: 'cliptok-toggle-notif',
          renotify: true,
          data: { type: 'OPEN_CLIPTOK', url: '/?open=cliptok' },
        });
      }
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

  // =========================================================================
  // 1) REDIMENSIONNEMENT PANNEAU GAUCHE/DROITE (LIMITES CONFORTABLES — IMAGES 2, 3 & 4)
  // - Bloque le panneau gauche à min 376px (au moins 2 produits par ligne, jamais 1 seul!)
  // - Bloque le panneau gauche à max 56% / laissant >= 440px au panneau droit
  // =========================================================================
  const rootContainerRef = useRef<HTMLDivElement | null>(null);
  const getSafePaneBounds = useCallback(() => {
    const rectW = rootContainerRef.current?.getBoundingClientRect().width || (typeof window !== 'undefined' ? window.innerWidth : 1200);
    const railW = 64;
    const avail = Math.max(640, rectW - railW);
    const minW = Math.min(390, Math.max(368, Math.round(avail * 0.34)));
    const maxW = Math.max(minW + 40, Math.min(Math.round(avail * 0.56), avail - 440));
    return { minW, maxW, railW };
  }, []);

  const [leftPaneWidth, setLeftPaneWidth] = useState<number>(() => {
    const def = embedded ? 380 : 410;
    try {
      const saved = Number(localStorage.getItem('cliptok_left_pane_width') || 0);
      if (saved >= 368 && saved <= 720) return saved;
    } catch {}
    return def;
  });
  const [isResizingPane, setIsResizingPane] = useState(false);

  // Recaler automatiquement la largeur si la fenêtre change ou si une ancienne valeur était trop petite/grande
  useEffect(() => {
    if (!isOpen || isMobileViewport) return;
    const clampNow = () => {
      const { minW, maxW } = getSafePaneBounds();
      setLeftPaneWidth((cur) => Math.max(minW, Math.min(maxW, cur)));
    };
    const raf = window.requestAnimationFrame(clampNow);
    window.addEventListener('resize', clampNow);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', clampNow);
    };
  }, [isOpen, isMobileViewport, getSafePaneBounds]);

  const handleStartPaneResize = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsResizingPane(true);
    const startRect = rootContainerRef.current?.getBoundingClientRect();
    const { minW, maxW, railW } = getSafePaneBounds();

    const onMove = (ev: MouseEvent) => {
      if (!startRect) return;
      const next = Math.max(minW, Math.min(maxW, Math.round(ev.clientX - startRect.left - railW)));
      setLeftPaneWidth(next);
    };
    const onUp = (ev: MouseEvent) => {
      setIsResizingPane(false);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      if (startRect) {
        const finalW = Math.max(minW, Math.min(maxW, Math.round(ev.clientX - startRect.left - railW)));
        setLeftPaneWidth(finalW);
        try {
          localStorage.setItem('cliptok_left_pane_width', String(finalW));
        } catch {}
      }
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }, [getSafePaneBounds]);

  // =========================================================================
  // 2) COMMERCE INTÉGRÉ DANS CLIPTOK (BOUTIQUES D1, CATALOGUE, RÉSEAU VIDÉO, FICHE PRODUIT & COMMANDE)
  // =========================================================================
  const cliptokFeedSeedRef = useRef<string>(
    `ct_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
  );
  const [openedShop, setOpenedShop] = useState<{ id: string; name: string } | null>(
    () => initialNavState.openedShop || null
  );
  const [inClipTokDetailProduct, setInClipTokDetailProduct] = useState<MarketplaceProductItem | null>(null);
  const [inClipTokCheckoutItems, setInClipTokCheckoutItems] = useState<CheckoutProductItem[] | null>(null);
  const [isDelmasOpen, setIsDelmasOpen] = useState<boolean>(() => Boolean(initialNavState.isDelmasOpen));
  const [delmasAddedToContacts, setDelmasAddedToContacts] = useState<boolean>(() => {
    try {
      return localStorage.getItem('cliptok_delmas_contact_active') === '1' || Boolean(initialNavState.isDelmasOpen);
    } catch {
      return Boolean(initialNavState.isDelmasOpen);
    }
  });
  const [isBuyerHubOpen, setIsBuyerHubOpen] = useState<boolean>(() => Boolean(initialNavState.isBuyerHubOpen));
  const [buyerHubTab, setBuyerHubTab] = useState<ClipTokBuyerHubTab>(
    () => initialNavState.buyerHubTab || 'orders'
  );

  const openDelmasPanel = useCallback(() => {
    setDelmasAddedToContacts(true);
    try {
      localStorage.setItem('cliptok_delmas_contact_active', '1');
    } catch {}
    setRailTab('chats');
    setOpenedShop(null);
    setInClipTokDetailProduct(null);
    setIsBuyerHubOpen(false);
    setIsDelmasOpen(true);
  }, []);

  const openBuyerHub = useCallback((tab: ClipTokBuyerHubTab = 'orders') => {
    setOpenedShop(null);
    setInClipTokDetailProduct(null);
    setIsDelmasOpen(false);
    setBuyerHubTab(tab);
    setIsBuyerHubOpen(true);
  }, []);

  // Restaurer un produit ouvert dans le panneau droit après rechargement de la page
  const restoredDetailRef = useRef(false);
  useEffect(() => {
    if (!isOpen || embedded || restoredDetailRef.current) return;
    restoredDetailRef.current = true;
    const savedProdId = initialNavState.detailProductId;
    if (!savedProdId) return;
    StudyCloudAPI.getProductById(savedProdId)
      .then((res) => {
        if (res?.success && res.data) {
          const mapped = mapApiRowToMarketplaceProduct(res.data);
          if (mapped) setInClipTokDetailProduct(mapped);
        }
      })
      .catch(() => {});
  }, [isOpen, embedded, initialNavState.detailProductId]);

  const [internalFollowedIds, setInternalFollowedIds] = useState<string[]>(propFollowedSellerIds || []);
  const [internalCartIds, setInternalCartIds] = useState<string[]>(propCartItemIds || []);
  // Favoris produits (❤️) synchronisés en direct avec StudyMarket ('studycloud_market_wishlist')
  const [wishlistIds, setWishlistIds] = useState<string[]>(() => {
    try {
      const raw =
        localStorage.getItem('studycloud_market_wishlist') ||
        localStorage.getItem('studymarket_wishlist_ids');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  });
  // Boutiques favorites (🔖) synchronisées en direct avec StudyMarket ('studycloud_favorite_shops')
  const [favoriteShopIds, setFavoriteShopIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('studycloud_favorite_shops');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    const syncWishlist = () => {
      try {
        const raw = localStorage.getItem('studycloud_market_wishlist');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) setWishlistIds(parsed.map(String));
        }
      } catch {}
    };
    const syncFavShops = () => {
      try {
        const raw = localStorage.getItem('studycloud_favorite_shops');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) setFavoriteShopIds(parsed.map(String));
        }
      } catch {}
    };
    window.addEventListener('studycloud-wishlist-updated', syncWishlist);
    window.addEventListener('studycloud_favorite_shops_updated', syncFavShops);
    return () => {
      window.removeEventListener('studycloud-wishlist-updated', syncWishlist);
      window.removeEventListener('studycloud_favorite_shops_updated', syncFavShops);
    };
  }, []);

  useEffect(() => {
    if (Array.isArray(propFollowedSellerIds)) setInternalFollowedIds(propFollowedSellerIds);
  }, [propFollowedSellerIds]);

  useEffect(() => {
    if (Array.isArray(propCartItemIds)) setInternalCartIds(propCartItemIds);
  }, [propCartItemIds]);

  // Charger les abonnements boutiques D1 si ClipTok est ouvert en mode autonome (ex. Tableau de bord vendeur)
  useEffect(() => {
    if (!isOpen || Array.isArray(propFollowedSellerIds) || !myUserId || myUserId === 'default-user') return;
    StudyCloudAPI.getSellerFollows(myUserId)
      .then((res) => {
        if (res?.success && Array.isArray(res.followedSellerIds)) {
          setInternalFollowedIds(res.followedSellerIds);
        }
      })
      .catch(() => {});
  }, [isOpen, propFollowedSellerIds, myUserId]);

  const effectiveFollowedIds = propFollowedSellerIds ?? internalFollowedIds;
  const effectiveCartIds = propCartItemIds ?? internalCartIds;

  const handleToggleWishlistInClipTok = useCallback(
    (productId: string) => {
      const uid = myUserId || (typeof localStorage !== 'undefined' ? localStorage.getItem('unifolder_user_id') || 'anonymous' : 'anonymous');
      setWishlistIds((prev) => {
        const exists = prev.includes(productId);
        const next = exists ? prev.filter((id) => id !== productId) : [...prev, productId];
        try {
          localStorage.setItem('studycloud_market_wishlist', JSON.stringify(next));
          window.dispatchEvent(new Event('studycloud-wishlist-updated'));
        } catch {}
        StudyCloudAPI.trackProductInteraction(uid, productId, exists ? 'unfavorite' : 'favorite').catch(() => {});
        return next;
      });
    },
    [myUserId]
  );

  const handleToggleFavoriteShopInClipTok = useCallback(
    (shopId: string) => {
      setFavoriteShopIds((prev) => {
        const exists = prev.includes(shopId);
        const next = exists ? prev.filter((id) => id !== shopId) : [...prev, shopId];
        try {
          localStorage.setItem('studycloud_favorite_shops', JSON.stringify(next));
          window.dispatchEvent(new Event('studycloud_favorite_shops_updated'));
        } catch {}
        if (triggerToast) {
          triggerToast(exists ? 'Boutique retirée de vos favoris.' : 'Boutique ajoutée à vos favoris !');
        }
        return next;
      });
    },
    [triggerToast]
  );

  const handleToggleCartInClipTok = useCallback(
    (item: MarketplaceProductItem | string, title?: string) => {
      const pid = typeof item === 'string' ? item : item.id;
      const pTitle = typeof item === 'string' ? title || 'Produit' : item.title;
      if (propOnToggleCartItem) {
        propOnToggleCartItem(pid, pTitle);
        return;
      }
      setInternalCartIds((prev) => {
        const exists = prev.includes(pid);
        const next = exists ? prev.filter((x) => x !== pid) : [...prev, pid];
        if (triggerToast) triggerToast(exists ? `« ${pTitle} » retiré du panier.` : `« ${pTitle} » ajouté au panier.`);
        return next;
      });
    },
    [propOnToggleCartItem, triggerToast]
  );

  const handleToggleFollowInClipTok = useCallback(
    async (sellerId: string): Promise<{ isFollowing: boolean; subscriberCount?: number } | void> => {
      const uid = myUserId || (typeof localStorage !== 'undefined' ? localStorage.getItem('unifolder_user_id') || '' : '');
      if (!uid || uid === 'default-user') {
        if (triggerToast) triggerToast('Connectez-vous pour vous abonner à une boutique.');
        return;
      }
      if (uid === sellerId) {
        if (triggerToast) triggerToast('Vous ne pouvez pas vous abonner à votre propre boutique.');
        return;
      }
      try {
        const res = await StudyCloudAPI.toggleSellerFollow(uid, sellerId);
        if (res?.success) {
          const updateFn = (prev: string[]) =>
            res.isFollowing ? Array.from(new Set([...prev, sellerId])) : prev.filter((id) => id !== sellerId);
          setInternalFollowedIds(updateFn);
          if (propSetFollowedSellerIds) propSetFollowedSellerIds(updateFn);
          if (typeof res.subscriberCount === 'number') {
            setLiveShops((prev) =>
              prev.map((sh) => (String(sh.id) === sellerId ? { ...sh, subscriber_count: res.subscriberCount } : sh))
            );
            setVideoShops((prev) =>
              prev.map((sh) => (String(sh.id) === sellerId ? { ...sh, subscriber_count: res.subscriberCount } : sh))
            );
          }
          if (triggerToast) triggerToast(res.isFollowing ? 'Abonné à la boutique !' : 'Désabonné de la boutique.');
          return { isFollowing: res.isFollowing, subscriberCount: res.subscriberCount };
        }
      } catch (err: any) {
        if (triggerToast) triggerToast(err?.message || 'Impossible de modifier votre abonnement.');
      }
    },
    [myUserId, propSetFollowedSellerIds, triggerToast]
  );

  const toCheckoutProductItem = useCallback((item: any): CheckoutProductItem => {
    return {
      id: item.id,
      title: item.title,
      price: item.price,
      currency: item.currency || 'FCFA',
      imageUrl: item.imageUrl || item.imageUrls?.[0],
      imageUrls: item.imageUrls || (item.imageUrl ? [item.imageUrl] : []),
      sellerId: item.sellerId || item.seller_id,
      seller_id: item.seller_id || item.sellerId,
      sellerName: item.sellerName || item.seller_name || item.shop_name,
      seller_name: item.seller_name || item.sellerName || item.shop_name,
      shop_name: item.shop_name || item.sellerName || item.seller_name,
      stock_qty: item.stock_qty,
      min_order_qty: item.min_order_qty,
      wholesale_price: item.wholesale_price,
      tiered_pricing: item.tiered_pricing,
      variants: item.variants,
      sale_mode: item.sale_mode,
      unit: item.unit,
      units: item.units,
      unit_pricing: item.unit_pricing,
      wholesale_params: item.wholesale_params,
      product_label: item.product_label,
      initialOrderMode: item.initialOrderMode,
      initialUnitIndex: item.initialUnitIndex,
      initialQuantity: item.initialQuantity,
      initialColor: item.initialColor,
      initialSize: item.initialSize,
    };
  }, []);

  const handleOpenProductInClipTok = useCallback(
    (item: MarketplaceProductItem) => {
      setInClipTokDetailProduct(item);
      if (myUserId && item.id) {
        StudyCloudAPI.trackProductInteraction(myUserId, item.id, 'view').catch(() => {});
      }
    },
    [myUserId]
  );

  const handleOrderProductInClipTok = useCallback(
    (item: any) => {
      setInClipTokCheckoutItems([toCheckoutProductItem(item)]);
    },
    [toCheckoutProductItem]
  );

  // Onglet Boutiques (D1 live, algorithme StudyMarket, cartes carrées enrichies)
  const [liveShops, setLiveShops] = useState<any[]>([]);
  const [isLoadingLiveShops, setIsLoadingLiveShops] = useState(false);
  const [liveShopsPage, setLiveShopsPage] = useState(1);
  const [liveShopsHasMore, setLiveShopsHasMore] = useState(false);
  const [isLoadingMoreShops, setIsLoadingMoreShops] = useState(false);

  useEffect(() => {
    if (!isOpen || railTab !== 'boutiques') return;
    let alive = true;
    const timer = window.setTimeout(() => {
      setIsLoadingLiveShops(true);
      setLiveShopsPage(1);
      StudyCloudAPI.getMarketplaceShops({
        search: searchTerm.trim() || undefined,
        userId: myUserId || undefined,
        sessionSeed: cliptokFeedSeedRef.current,
        page: 1,
        limit: 24,
      })
        .then((res) => {
          if (!alive) return;
          if (res?.success && Array.isArray(res.shops)) {
            setLiveShops(res.shops);
            setLiveShopsHasMore(Boolean(res.pagination?.hasMore));
          } else {
            setLiveShops([]);
            setLiveShopsHasMore(false);
          }
        })
        .catch(() => {
          if (alive) setLiveShopsHasMore(false);
        })
        .finally(() => {
          if (alive) setIsLoadingLiveShops(false);
        });
    }, searchTerm ? 220 : 0);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [isOpen, railTab, searchTerm, myUserId]);

  const loadMoreLiveShops = useCallback(async () => {
    if (isLoadingLiveShops || isLoadingMoreShops || !liveShopsHasMore) return;
    setIsLoadingMoreShops(true);
    const nextPage = liveShopsPage + 1;
    try {
      const res = await StudyCloudAPI.getMarketplaceShops({
        search: searchTerm.trim() || undefined,
        userId: myUserId || undefined,
        sessionSeed: cliptokFeedSeedRef.current,
        page: nextPage,
        limit: 24,
      });
      if (res?.success && Array.isArray(res.shops) && res.shops.length > 0) {
        setLiveShops((prev) => {
          const seen = new Set(prev.map((s) => String(s.id)));
          return [...prev, ...res.shops.filter((s: any) => !seen.has(String(s.id)))];
        });
        setLiveShopsPage(nextPage);
        setLiveShopsHasMore(Boolean(res.pagination?.hasMore));
      } else {
        setLiveShopsHasMore(false);
      }
    } finally {
      setIsLoadingMoreShops(false);
    }
  }, [isLoadingLiveShops, isLoadingMoreShops, liveShopsHasMore, liveShopsPage, searchTerm, myUserId]);

  // Onglet Catalogue (D1 live, algorithme accueil StudyMarket, produits uniquement, recherche + tri + pagination)
  const [catalogProducts, setCatalogProducts] = useState<MarketplaceProductItem[]>([]);
  const [catalogSort, setCatalogSort] = useState<'recommended' | 'price_asc' | 'price_desc' | 'popular' | 'rating_desc' | 'recent'>('recommended');
  const [isLoadingCatalog, setIsLoadingCatalog] = useState(false);
  const [catalogPage, setCatalogPage] = useState(1);
  const [catalogHasMore, setCatalogHasMore] = useState(false);
  const [isLoadingMoreCatalog, setIsLoadingMoreCatalog] = useState(false);

  useEffect(() => {
    if (!isOpen || railTab !== 'produits') return;
    let alive = true;
    const timer = window.setTimeout(() => {
      setIsLoadingCatalog(true);
      setCatalogPage(1);
      StudyCloudAPI.getProducts({
        surface: 'home',
        search: searchTerm.trim() || undefined,
        sort: catalogSort,
        userId: myUserId || undefined,
        sessionSeed: cliptokFeedSeedRef.current,
        page: 1,
        limit: 24,
      })
        .then((res) => {
          if (!alive) return;
          if (res?.success && Array.isArray(res.data)) {
            setCatalogProducts(res.data.map(mapApiRowToMarketplaceProduct).filter(Boolean));
            setCatalogHasMore(Boolean(res.pagination?.hasMore));
          } else {
            setCatalogProducts([]);
            setCatalogHasMore(false);
          }
        })
        .catch(() => {
          if (alive) setCatalogHasMore(false);
        })
        .finally(() => {
          if (alive) setIsLoadingCatalog(false);
        });
    }, searchTerm ? 220 : 0);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [isOpen, railTab, searchTerm, catalogSort, myUserId]);

  const loadMoreCatalogProducts = useCallback(async () => {
    if (isLoadingCatalog || isLoadingMoreCatalog || !catalogHasMore) return;
    setIsLoadingMoreCatalog(true);
    const nextPage = catalogPage + 1;
    try {
      const res = await StudyCloudAPI.getProducts({
        surface: 'home',
        search: searchTerm.trim() || undefined,
        sort: catalogSort,
        userId: myUserId || undefined,
        sessionSeed: cliptokFeedSeedRef.current,
        page: nextPage,
        limit: 24,
      });
      if (res?.success && Array.isArray(res.data) && res.data.length > 0) {
        const mapped = res.data.map(mapApiRowToMarketplaceProduct).filter(Boolean);
        setCatalogProducts((prev) => {
          const seen = new Set(prev.map((p) => p.id));
          return [...prev, ...mapped.filter((p) => !seen.has(p.id))];
        });
        setCatalogPage(nextPage);
        setCatalogHasMore(Boolean(res.pagination?.hasMore));
      } else {
        setCatalogHasMore(false);
      }
    } finally {
      setIsLoadingMoreCatalog(false);
    }
  }, [isLoadingCatalog, isLoadingMoreCatalog, catalogHasMore, catalogPage, searchTerm, catalogSort, myUserId]);

  // Onglet Réseau (Boutiques ayant des produits vidéo + Flux vidéo continu façon Facebook / Suggestions & Publicités)
  const [videoShops, setVideoShops] = useState<ClipTokVideoShopItem[]>([]);
  const [networkVideos, setNetworkVideos] = useState<ClipTokVideoFeedRow[]>([]);
  const [selectedVideoShopId, setSelectedVideoShopId] = useState<string | null>(
    () => initialNavState.selectedVideoShopId || null
  );
  const [isLoadingVideoFeed, setIsLoadingVideoFeed] = useState(false);
  const [videoFeedPage, setVideoFeedPage] = useState(1);
  const [videoFeedHasMore, setVideoFeedHasMore] = useState(false);
  const [isLoadingMoreVideoFeed, setIsLoadingMoreVideoFeed] = useState(false);

  // Suivi des nouvelles vidéos non regardées (badge sur l'icône Vidéo — Image 6)
  const [publishedVideoKeys, setPublishedVideoKeys] = useState<string[]>([]);
  const [watchedVideoIds, setWatchedVideoIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(CLIPTOK_WATCHED_VIDEOS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  });

  const handleMarkVideoWatched = useCallback((videoKey: string) => {
    if (!videoKey) return;
    setWatchedVideoIds((prev) => {
      if (prev.includes(videoKey)) return prev;
      const next = [...prev.slice(-300), videoKey];
      try {
        localStorage.setItem(CLIPTOK_WATCHED_VIDEOS_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);

  // Vérification légère des nouvelles vidéos publiées à l'ouverture de ClipTok (badge uniquement si nouvelles vidéos non vues)
  useEffect(() => {
    if (!isOpen) return;
    let alive = true;
    StudyCloudAPI.getMarketplaceVideoFeed({
      userId: myUserId || undefined,
      sessionSeed: cliptokFeedSeedRef.current,
      page: 1,
      limit: 30,
    })
      .then((res) => {
        if (!alive || !res?.success || !Array.isArray(res.videos)) return;
        const keys = res.videos
          .map((v: any) => String(v.video_entry_id || v.id || '').trim())
          .filter(Boolean);
        setPublishedVideoKeys(Array.from(new Set(keys)));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [isOpen, myUserId]);

  const unwatchedVideosCount = useMemo(() => {
    if (publishedVideoKeys.length === 0) return 0;
    const watchedSet = new Set(watchedVideoIds);
    return publishedVideoKeys.filter((k) => !watchedSet.has(k)).length;
  }, [publishedVideoKeys, watchedVideoIds]);

  // Sauvegarde automatique du menu / conversation en cours pour restauration exacte après rechargement
  useEffect(() => {
    if (!isOpen || embedded) return;
    try {
      const payload: SavedClipTokNavState = {
        railTab,
        activeConvId,
        openedShop,
        selectedVideoShopId,
        detailProductId: inClipTokDetailProduct?.id || null,
        isDelmasOpen,
        isBuyerHubOpen,
        buyerHubTab,
      };
      localStorage.setItem(CLIPTOK_NAV_STATE_KEY, JSON.stringify(payload));
    } catch {}
  }, [
    isOpen,
    embedded,
    railTab,
    activeConvId,
    openedShop,
    selectedVideoShopId,
    inClipTokDetailProduct?.id,
    isDelmasOpen,
    isBuyerHubOpen,
    buyerHubTab,
  ]);

  useEffect(() => {
    if (!isOpen || railTab !== 'reseau') return;
    let alive = true;
    const timer = window.setTimeout(() => {
      setIsLoadingVideoFeed(true);
      setVideoFeedPage(1);
      StudyCloudAPI.getMarketplaceVideoFeed({
        sellerId: selectedVideoShopId || undefined,
        search: searchTerm.trim() || undefined,
        userId: myUserId || undefined,
        sessionSeed: cliptokFeedSeedRef.current,
        page: 1,
        limit: 20,
      })
        .then((res) => {
          if (!alive) return;
          if (res?.success) {
            setVideoShops(Array.isArray(res.videoShops) ? res.videoShops : []);
            const vids = Array.isArray(res.videos) ? res.videos : [];
            setNetworkVideos(vids);
            if (!selectedVideoShopId && !searchTerm.trim()) {
              const keys = vids
                .map((v: any) => String(v.video_entry_id || v.id || '').trim())
                .filter(Boolean);
              if (keys.length > 0) setPublishedVideoKeys(Array.from(new Set(keys)));
            }
            setVideoFeedHasMore(Boolean(res.pagination?.hasMore));
          }
        })
        .catch(() => {
          if (alive) setVideoFeedHasMore(false);
        })
        .finally(() => {
          if (alive) setIsLoadingVideoFeed(false);
        });
    }, searchTerm ? 220 : 0);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [isOpen, railTab, selectedVideoShopId, searchTerm, myUserId]);

  const loadMoreNetworkVideos = useCallback(async () => {
    if (isLoadingVideoFeed || isLoadingMoreVideoFeed || !videoFeedHasMore) return;
    setIsLoadingMoreVideoFeed(true);
    const nextPage = videoFeedPage + 1;
    try {
      const res = await StudyCloudAPI.getMarketplaceVideoFeed({
        sellerId: selectedVideoShopId || undefined,
        search: searchTerm.trim() || undefined,
        userId: myUserId || undefined,
        sessionSeed: cliptokFeedSeedRef.current,
        page: nextPage,
        limit: 20,
      });
      if (res?.success && Array.isArray(res.videos) && res.videos.length > 0) {
        setNetworkVideos((prev) => {
          const seen = new Set(prev.map((v) => String(v.video_entry_id || v.id)));
          return [...prev, ...res.videos.filter((v: any) => !seen.has(String(v.video_entry_id || v.id)))];
        });
        setVideoFeedPage(nextPage);
        setVideoFeedHasMore(Boolean(res.pagination?.hasMore));
      } else {
        setVideoFeedHasMore(false);
      }
    } finally {
      setIsLoadingMoreVideoFeed(false);
    }
  }, [isLoadingVideoFeed, isLoadingMoreVideoFeed, videoFeedHasMore, videoFeedPage, selectedVideoShopId, searchTerm, myUserId]);

  // Bouton retour mobile : ferme commande -> fiche produit -> vitrine boutique -> hub achats -> Delmas -> modales actions -> sélection -> conversation -> ClipTok
  useBackHandler(
    isOpen &&
      (!embedded ||
        Boolean(
          inClipTokCheckoutItems ||
            inClipTokDetailProduct ||
            openedShop ||
            isBuyerHubOpen ||
            isDelmasOpen ||
            isCameraModalOpen ||
            stagedFiles.length > 0 ||
            contextMenu ||
            shareModalMessages.length > 0 ||
            deleteModalMessages.length > 0 ||
            selectedMsgIds.length > 0 ||
            zoomedImageUrl ||
            isNewChatModalOpen ||
            showEmojiPicker ||
            (activeConvId && isMobileViewport)
        )),
    () => {
      if (inClipTokCheckoutItems) {
        setInClipTokCheckoutItems(null);
      } else if (inClipTokDetailProduct) {
        setInClipTokDetailProduct(null);
      } else if (openedShop) {
        setOpenedShop(null);
      } else if (isBuyerHubOpen) {
        setIsBuyerHubOpen(false);
      } else if (isDelmasOpen) {
        setIsDelmasOpen(false);
      } else if (isCameraModalOpen) {
        setIsCameraModalOpen(false);
      } else if (stagedFiles.length > 0) {
        stagedFiles.forEach((f) => {
          if (f.objectUrl) URL.revokeObjectURL(f.objectUrl);
        });
        setStagedFiles([]);
      } else if (deleteModalMessages.length > 0) {
        setDeleteModalMessages([]);
      } else if (shareModalMessages.length > 0) {
        setShareModalMessages([]);
      } else if (contextMenu) {
        setContextMenu(null);
      } else if (selectedMsgIds.length > 0) {
        setSelectedMsgIds([]);
        setShowMultiActionMenu(false);
      } else if (zoomedImageUrl) {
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

  // Charger les conversations depuis D1 + déchiffrer silencieusement les aperçus texte en arrière-plan
  const loadConversations = useCallback(
    async (silent = false) => {
      if (!silent) setIsLoadingConvs(true);
      try {
        const res = await fetchClipTokConversations();
        if (res.me) setMe(res.me);
        const decryptedConvs = await Promise.all(
          res.conversations.map(async (c) => {
            if (c.lastMessageText && c.lastMessageText.startsWith('enc1:') && c.encryptionKey) {
              const plain = await decryptTextMessage(c.lastMessageText, c.encryptionKey);
              return { ...c, lastMessageText: plain || 'Message' };
            }
            return c;
          })
        );
        setConversations(decryptedConvs);
        setErrorMsg(null);
        if (onUnreadChange) onUnreadChange(res.totalUnread);
        if (onConversationsCountChange) onConversationsCountChange(decryptedConvs.length);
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

  // Charger les messages d'une conversation + déchiffrement silencieux + sonnerie si nouveau message reçu
  const loadMessages = useCallback(
    async (convId: string, silent = false) => {
      if (!silent) setIsLoadingMsgs(true);
      try {
        const res = await fetchClipTokMessages(convId);
        // Protection anti-flash : ignorer toute réponse obsolète si l'utilisateur a déjà basculé vers une autre discussion
        if (activeConvIdRef.current !== convId) return;
        const convKey = res.conversation?.encryptionKey || '';
        const decryptedMsgs: ClipTokMessage[] = await Promise.all(
          res.messages.map(async (m) => {
            if (m.body && m.body.startsWith('enc1:') && convKey) {
              const plain = await decryptTextMessage(m.body, convKey);
              return { ...m, _decryptedBody: plain };
            }
            return m;
          })
        );
        if (activeConvIdRef.current !== convId) return;

        setMessages((prev) => {
          const pendingOptimistic = prev.filter((x) => x._optimistic && x.conversation_id === convId);
          if (silent && decryptedMsgs.length > lastKnownMsgCountRef.current && lastKnownMsgCountRef.current > 0) {
            const newest = decryptedMsgs[decryptedMsgs.length - 1];
            if (newest && newest.sender_id !== myUserId) {
              playClipTokReceiveSound();
            }
          }
          lastKnownMsgCountRef.current = decryptedMsgs.length;
          return [...decryptedMsgs, ...pendingOptimistic];
        });

        if (res.conversation) {
          const updatedConv = { ...res.conversation, unreadCount: 0 };
          if (updatedConv.lastMessageText?.startsWith('enc1:') && updatedConv.encryptionKey) {
            updatedConv.lastMessageText =
              (await decryptTextMessage(updatedConv.lastMessageText, updatedConv.encryptionKey)) || 'Message';
          }
          setConversations((prev) =>
            prev.map((c) => (c.id === convId ? { ...c, ...updatedConv } : c))
          );
        }
      } catch (err: any) {
        if (!silent && activeConvIdRef.current === convId && triggerToast) {
          triggerToast(err?.message || 'Erreur lors du chargement des messages.');
        }
      } finally {
        if (!silent && activeConvIdRef.current === convId) setIsLoadingMsgs(false);
      }
    },
    [triggerToast, myUserId]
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
        setOpenedShop(null);
        setInClipTokDetailProduct(null);
        setActiveConvId(conv.id);
        // N'attacher une fiche produit QUE si l'utilisateur a explicitement cliqué sur un produit précis
        setAttachedProduct(target.product || null);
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

  // Charger les messages quand la conversation active change (nettoyage immédiat anti-flash mobile)
  useEffect(() => {
    if (!isOpen) return;
    if (!activeConvId) {
      setMessages([]);
      setStagedFiles((prev) => {
        prev.forEach((f) => {
          if (f.objectUrl) URL.revokeObjectURL(f.objectUrl);
        });
        return [];
      });
      return;
    }
    setMessages((prev) => prev.filter((m) => m.conversation_id === activeConvId));
    setIsLoadingMsgs(true);
    setStagedFiles((prev) => {
      prev.forEach((f) => {
        if (f.objectUrl) URL.revokeObjectURL(f.objectUrl);
      });
      return [];
    });
    setShowInChatSearch(false);
    setInChatSearch('');
    setReplyTarget(null);
    setSelectedMsgIds([]);
    setShowMultiActionMenu(false);
    setContextMenu(null);
    lastKnownMsgCountRef.current = 0;
    loadMessages(activeConvId, false);
  }, [isOpen, activeConvId, loadMessages]);

  // Polling temps réel + heartbeat de présence en direct (1 trait / 2 traits / 3 traits bleus)
  useEffect(() => {
    if (!isOpen) return;
    pingClipTokPresence();
    const presenceTimer = window.setInterval(() => pingClipTokPresence(), 10000);
    const convTimer = window.setInterval(() => loadConversations(true), 5500);
    const msgTimer = activeConvId
      ? window.setInterval(() => loadMessages(activeConvId, true), 2500)
      : null;
    return () => {
      window.clearInterval(presenceTimer);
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

  // Contacts rapides horizontaux : CONFIDENTIALITÉ STRICTE (uniquement les personnes ayant déjà une conversation ouverte)
  const quickCircleContacts = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ id: string; convId: string; name: string; avatar: string; phone: string; role: string; online: boolean }> = [];

    conversations.forEach((c) => {
      if (!seen.has(c.peerId)) {
        seen.add(c.peerId);
        list.push({
          id: c.peerId,
          convId: c.id,
          name: c.peerName.replace(' (vous)', ''),
          avatar: c.peerAvatar,
          phone: c.peerPhone,
          role: c.peerRole,
          online: Boolean(c.peerOnline),
        });
      }
    });

    return list.slice(0, 12);
  }, [conversations]);

  // Sélection multi-fichiers sécurisée (galerie ou caméra intégrée) -> ouvre la page intermédiaire ClipTok (aperçu + légende individuelle par fichier)
  const stageIncomingFiles = async (pickedList: File[]) => {
    if (!pickedList.length) return;
    setSecurityBlockedMsg(null);

    const maxRemaining = Math.max(0, 10 - stagedFiles.length);
    if (maxRemaining === 0) {
      const msg = 'Maximum 10 fichiers par envoi sur ClipTok.';
      setSecurityBlockedMsg(msg);
      if (triggerToast) triggerToast(msg);
      return;
    }

    const candidates = pickedList.slice(0, maxRemaining);
    if (pickedList.length > maxRemaining && triggerToast) {
      triggerToast('Seuls les 10 premiers fichiers ont été ajoutés.');
    }

    try {
      const validation = await validateFilesForStrictSafeMenuAsync(candidates, 'ClipTok Business');
      const rejectedReasons: string[] = validation.rejectedFiles.map(
        (r) =>
          r.reason ||
          'Fichier bloqué par sécurité : seuls les images, vidéos (≤ 60s), PDF et documents (Word, Excel, PowerPoint, texte) sont autorisés.'
      );

      const newItems: StagedClipTokFile[] = [];
      const initialCaption = stagedFiles.length === 0 ? draftText.trim() : '';

      for (const file of validation.validFiles) {
        const category = validation.fileCategories.get(file);
        if (category === 'images') {
          if (file.size > 8 * 1024 * 1024) {
            rejectedReasons.push(`« ${file.name} » : image trop lourde (maximum 8 Mo).`);
            continue;
          }
          newItems.push({
            id: `stg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            file,
            kind: 'image',
            objectUrl: URL.createObjectURL(file),
            caption: newItems.length === 0 ? initialCaption : '',
            isGeneratingPreview: false,
          });
          continue;
        }

        if (category === 'videos') {
          if (file.size > 25 * 1024 * 1024) {
            rejectedReasons.push(`« ${file.name} » : vidéo trop volumineuse (maximum 25 Mo).`);
            continue;
          }
          const durationSec = await readVideoDurationSeconds(file);
          if (durationSec > 60.5) {
            rejectedReasons.push(`« ${file.name} » (${Math.round(durationSec)}s) : durée maximale 60 secondes.`);
            continue;
          }
          newItems.push({
            id: `stg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            file,
            kind: 'video',
            objectUrl: URL.createObjectURL(file),
            durationSec,
            caption: newItems.length === 0 ? initialCaption : '',
            isGeneratingPreview: true,
          });
          continue;
        }

        if (category === 'documents') {
          if (file.size > 20 * 1024 * 1024) {
            rejectedReasons.push(`« ${file.name} » : document trop volumineux (maximum 20 Mo).`);
            continue;
          }
          newItems.push({
            id: `stg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            file,
            kind: 'document',
            caption: newItems.length === 0 ? initialCaption : '',
            isGeneratingPreview: true,
          });
          continue;
        }

        rejectedReasons.push(
          `« ${file.name} » : seuls les images, vidéos (≤ 60s), PDF et documents (Word, Excel, PowerPoint, texte) sont autorisés.`
        );
      }

      if (rejectedReasons.length > 0) {
        const firstReason = rejectedReasons[0];
        setSecurityBlockedMsg(firstReason);
        if (triggerToast) triggerToast(firstReason);
      }

      if (newItems.length === 0) return;

      if (initialCaption) setDraftText('');
      setPendingImage(null);
      if (pendingFile?.previewUrl) URL.revokeObjectURL(pendingFile.previewUrl);
      setPendingFile(null);
      setShowEmojiPicker(false);

      setStagedFiles((prev) => [...prev, ...newItems]);

      // Générer les aperçus HD (PDF page 1, Word/TXT, poster vidéo) en arrière-plan pour chaque fichier
      newItems.forEach((item) => {
        if (item.kind === 'video') {
          generateVideoPosterDataUrl(item.file)
            .then((vp) => {
              setStagedFiles((prev) =>
                prev.map((x) =>
                  x.id === item.id
                    ? {
                        ...x,
                        previewDataUrl: vp.posterDataUrl || x.previewDataUrl,
                        durationSec: vp.durationSec > 0 ? vp.durationSec : x.durationSec,
                        isGeneratingPreview: false,
                      }
                    : x
                )
              );
            })
            .catch(() => {
              setStagedFiles((prev) => prev.map((x) => (x.id === item.id ? { ...x, isGeneratingPreview: false } : x)));
            });
        } else if (item.kind === 'document') {
          Promise.all([
            generateDocumentPreviewDataUrl(item.file, { highRes: true }),
            generateDocumentPreviewDataUrl(item.file),
          ])
            .then(([hd, compact]) => {
              setStagedFiles((prev) =>
                prev.map((x) =>
                  x.id === item.id
                    ? {
                        ...x,
                        highResPreviewUrl: hd.previewDataUrl || compact.previewDataUrl || '',
                        previewDataUrl: compact.previewDataUrl || hd.previewDataUrl || '',
                        pageCount: hd.pageCount || compact.pageCount || 0,
                        isGeneratingPreview: false,
                      }
                    : x
                )
              );
            })
            .catch(() => {
              setStagedFiles((prev) => prev.map((x) => (x.id === item.id ? { ...x, isGeneratingPreview: false } : x)));
            });
        }
      });
    } catch (err: any) {
      const msg = err?.message || 'Impossible de vérifier ces fichiers.';
      setSecurityBlockedMsg(msg);
      if (triggerToast) triggerToast(msg);
    }
  };

  const handlePickSafeFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const pickedList = Array.from(e.target.files || []);
    e.target.value = '';
    if (!pickedList.length) return;
    await stageIncomingFiles(pickedList);
  };

  const handleUpdateStagedCaption = useCallback((id: string, caption: string) => {
    setStagedFiles((prev) => prev.map((item) => (item.id === id ? { ...item, caption } : item)));
  }, []);

  const handleRemoveStagedFile = useCallback((id: string) => {
    setStagedFiles((prev) => {
      const target = prev.find((f) => f.id === id);
      if (target?.objectUrl) URL.revokeObjectURL(target.objectUrl);
      return prev.filter((f) => f.id !== id);
    });
  }, []);

  const handleCancelStagedFiles = useCallback(() => {
    setStagedFiles((prev) => {
      prev.forEach((f) => {
        if (f.objectUrl) URL.revokeObjectURL(f.objectUrl);
      });
      return [];
    });
  }, []);

  // Libérer les ressources micro / AudioContext proprement
  const cleanupVoiceHardware = useCallback(() => {
    if (voiceHoldTimerRef.current) {
      window.clearTimeout(voiceHoldTimerRef.current);
      voiceHoldTimerRef.current = null;
    }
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

  useEffect(() => {
    if (!isOpen && voiceMode !== 'idle') {
      voiceActionRef.current = 'cancel';
      try {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
        }
      } catch {}
      cleanupVoiceHardware();
      setVoicePreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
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
    setVoicePreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setVoiceMode('idle');
    setIsVoicePaused(false);
    setVoiceElapsedSec(0);
    setVoiceWaveform([]);
    setVoiceSlideX(0);
    setVoiceSlideY(0);
  }, [cleanupVoiceHardware]);

  // Envoi optimiste d'un vocal chiffré AES-256-GCM en arrière-plan (apparaît aussitôt avec roue à côté du message)
  const finalizeAndUploadVoiceBlob = useCallback(
    async (rawBlob: Blob, durationSec: number, samples: number[], mimeType: string) => {
      if (!activeConvId) return;
      if (rawBlob.size < 350 || durationSec < 0.35) {
        if (triggerToast) triggerToast('Message vocal trop court — enregistrez au moins 1 seconde.');
        return;
      }

      const targetConvId = activeConvId;
      const waveform28 = downsampleWaveform(samples, 28);
      const localPlayUrl = URL.createObjectURL(rawBlob);
      const tempId = `opt_v_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const nowIso = new Date().toISOString();
      const roundedDur = Math.max(1, Math.round(durationSec));
      const snapReply = replyTarget;
      setReplyTarget(null);

      // 1. Afficher aussitôt la bulle vocale + roue à côté de l'heure + jouer la petite sonnerie
      const optimisticMsg: ClipTokMessage = {
        id: tempId,
        conversation_id: targetConvId,
        sender_id: myUserId,
        sender_name: me?.name || 'Moi',
        receiver_id: activeConversation?.peerId || '',
        body: '',
        message_type: 'voice',
        attachment_url: localPlayUrl,
        attachment_name: `vocal_${Date.now()}.webm`,
        attachment_mime: mimeType || 'audio/webm',
        attachment_size: rawBlob.size,
        audio_duration_sec: roundedDur,
        audio_waveform: JSON.stringify(waveform28),
        is_encrypted: 1,
        is_delivered: 0,
        is_read: 0,
        downloaded_by_me: true,
        reply_to_id: snapReply?.id || '',
        reply_to_json: snapReply ? JSON.stringify(snapReply) : '',
        created_at: nowIso,
        _optimistic: true,
        _localObjectUrl: localPlayUrl,
      };
      registerLocalVoiceUrl(tempId, localPlayUrl);
      setMessages((prev) => [...prev, optimisticMsg]);
      playClipTokSendSound();
      setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 40);

      try {
        // 2. Chiffrement silencieux en arrière-plan + envoi vers R2 & facturation stockage compte expéditeur
        const encrypted = await encryptVoiceBlob(rawBlob);
        const ext = encrypted.isEncrypted ? 'enc' : mimeType.includes('mp4') ? 'm4a' : 'webm';

        const sent = await uploadClipTokAttachment(targetConvId, {
          file: encrypted.blob,
          kind: 'voice',
          originalName: `vocal_${Date.now()}.${ext}`,
          originalMime: mimeType || 'audio/webm',
          durationSec: roundedDur,
          waveform: waveform28,
          isEncrypted: encrypted.isEncrypted,
          encryptionIv: encrypted.ivBase64,
          mediaKey: encrypted.mediaKeyBase64,
          replyToId: snapReply?.id || '',
          replyToJson: snapReply ? JSON.stringify(snapReply) : '',
        });

        registerLocalVoiceUrl(sent.id, localPlayUrl);
        setMessages((prev) =>
          prev.map((m) => (m.id === tempId ? { ...sent, _localObjectUrl: localPlayUrl, downloaded_by_me: true } : m))
        );
        setConversations((prev) =>
          prev
            .map((c) =>
              c.id === targetConvId
                ? {
                    ...c,
                    lastMessageText: `🎤 Message vocal (${Math.floor(roundedDur / 60)}:${String(roundedDur % 60).padStart(2, '0')})`,
                    lastMessageType: 'voice',
                    lastMessageSenderId: sent.sender_id,
                    lastMessageAt: sent.created_at,
                  }
                : c
            )
            .sort((a, b) => new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime())
        );
      } catch (err: any) {
        setMessages((prev) => prev.filter((m) => m.id !== tempId));
        if (triggerToast) triggerToast(err?.message || "Erreur lors de l'envoi du message vocal.");
      }
    },
    [activeConvId, activeConversation?.peerId, me?.name, myUserId, replyTarget, triggerToast]
  );

  const sendRecordedVoice = useCallback(() => {
    const rec = mediaRecorderRef.current;
    if (!rec || rec.state === 'inactive') {
      cancelVoiceRecording();
      return;
    }
    voiceActionRef.current = 'send';
    setVoicePreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    try {
      rec.stop();
    } catch {
      cancelVoiceRecording();
    }
  }, [cancelVoiceRecording]);

  const startVoiceRecording = useCallback(
    async (initialMode: 'holding' | 'locked') => {
      if (!activeConvId || voiceMode !== 'idle') return;
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        if (triggerToast) triggerToast("L'enregistrement vocal n'est pas pris en charge sur ce navigateur.");
        return;
      }

      setShowEmojiPicker(false);
      setSecurityBlockedMsg(null);
      setVoicePreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });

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
          setVoicePreviewUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev);
            return null;
          });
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

        voiceTimerRef.current = window.setInterval(() => {
          if (voicePausedRef.current) return;
          voiceElapsedRef.current += 0.25;
          setVoiceElapsedSec(Math.floor(voiceElapsedRef.current));
          if (voiceElapsedRef.current >= 355) {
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
              ? 'Autorisez l’accès au microphone dans les paramètres du navigateur pour envoyer un vocal.'
              : "Impossible d'accéder au microphone sur cet appareil."
          );
        }
      }
    },
    [activeConvId, voiceMode, triggerToast, cleanupVoiceHardware, finalizeAndUploadVoiceBlob, sendRecordedVoice]
  );

  // Pause / Reprendre + création immédiate d'un aperçu audio écoutable AVANT envoi
  const toggleVoicePause = useCallback(() => {
    const rec = mediaRecorderRef.current;
    if (!rec) return;
    try {
      if (!voicePausedRef.current) {
        if (rec.state === 'recording') {
          try {
            if (typeof rec.requestData === 'function') rec.requestData();
          } catch {}
          if (typeof rec.pause === 'function') rec.pause();
        }
        voicePausedRef.current = true;
        setIsVoicePaused(true);
        // Construire l'URL audio de pré-écoute dès que les chunks sont flushés
        window.setTimeout(() => {
          if (voiceChunksRef.current.length > 0) {
            const mime = rec.mimeType || voiceMimeRef.current || 'audio/webm';
            const blob = new Blob(voiceChunksRef.current, { type: mime });
            const url = URL.createObjectURL(blob);
            setVoicePreviewUrl((prev) => {
              if (prev) URL.revokeObjectURL(prev);
              return url;
            });
          }
        }, 90);
      } else {
        setVoicePreviewUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return null;
        });
        if (rec.state === 'paused' && typeof rec.resume === 'function') {
          rec.resume();
        }
        voicePausedRef.current = false;
        setIsVoicePaused(false);
      }
    } catch {}
  }, []);

  // Déclenchement 100 % fiable sur mobile (iOS & Android) et ordinateur :
  // - Simple appui (onClick) : ouvre immédiatement le mode vocal mains libres violet (avec Pause, Pré-écoute, Poubelle, Envoyer)
  // - Maintien prolongé (touch/mouse > 320ms) : ouvre le mode glisser (annuler à gauche / verrouiller en haut)
  const handleMicClick = () => {
    if (skipNextMicClickRef.current) {
      skipNextMicClickRef.current = false;
      return;
    }
    if (voiceMode !== 'idle') return;
    startVoiceRecording('locked');
  };

  const handleMicTouchStart = (e: React.TouchEvent<HTMLButtonElement>) => {
    if (voiceMode !== 'idle') return;
    const t = e.touches[0];
    if (!t) return;
    voiceHoldStartRef.current = { x: t.clientX, y: t.clientY, ts: Date.now() };
    if (voiceHoldTimerRef.current) window.clearTimeout(voiceHoldTimerRef.current);
    voiceHoldTimerRef.current = window.setTimeout(() => {
      skipNextMicClickRef.current = true;
      startVoiceRecording('holding');
    }, 320);
  };

  const handleMicTouchEnd = () => {
    if (voiceHoldTimerRef.current) {
      window.clearTimeout(voiceHoldTimerRef.current);
      voiceHoldTimerRef.current = null;
    }
  };

  useEffect(() => {
    if (voiceMode !== 'holding') return;

    const onTouchMove = (ev: TouchEvent) => {
      const start = voiceHoldStartRef.current;
      const t = ev.touches[0];
      if (!start || !t) return;
      const dx = t.clientX - start.x;
      const dy = t.clientY - start.y;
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

    const onTouchEnd = () => {
      sendRecordedVoice();
    };

    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onTouchEnd);
    window.addEventListener('touchcancel', cancelVoiceRecording);
    return () => {
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', cancelVoiceRecording);
    };
  }, [voiceMode, cancelVoiceRecording, sendRecordedVoice]);

  // Helper pour extraire le texte affiché d'un message (déchiffré silencieusement)
  const getDisplayText = (m: ClipTokMessage): string => {
    if (typeof m._decryptedBody === 'string') return m._decryptedBody;
    if (m.body && m.body.startsWith('enc1:')) return '';
    return m.body || '';
  };

  // Envoi optimiste fluide : le bouton Envoyer ne tourne JAMAIS, la roue tourne à côté de l'heure du message !
  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!activeConvId) return;
    const text = draftText.trim();
    const curFile = pendingFile;
    const curImg = pendingImage;
    const curProd = attachedProduct;
    const curReply = replyTarget;
    if (!text && !curImg && !curFile && !curProd) return;

    const targetConvId = activeConvId;
    const convKey = activeConversation?.encryptionKey || '';
    const tempId = `opt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const nowIso = new Date().toISOString();

    // Vider immédiatement le champ de saisie pour que l'utilisateur puisse continuer sans attente
    setDraftText('');
    setPendingImage(null);
    setPendingFile(null);
    setAttachedProduct(null);
    setReplyTarget(null);
    setSecurityBlockedMsg(null);
    setShowEmojiPicker(false);

    // 1. Insérer la bulle optimiste instantanément + sonnerie d'envoi
    const localUrl = curFile?.previewUrl || (curFile ? URL.createObjectURL(curFile.file) : curImg?.base64 || '');
    const optimisticMsg: ClipTokMessage = {
      id: tempId,
      conversation_id: targetConvId,
      sender_id: myUserId,
      sender_name: me?.name || 'Moi',
      receiver_id: activeConversation?.peerId || '',
      body: text,
      _decryptedBody: text,
      message_type: curFile ? curFile.kind : curImg ? 'image' : curProd ? 'product' : 'text',
      image_url: curFile?.kind === 'image' ? localUrl : curImg?.base64 || '',
      attachment_url: curFile ? localUrl : '',
      attachment_name: curFile?.file.name || curImg?.name || '',
      attachment_mime: curFile?.file.type || '',
      attachment_size: curFile?.file.size || 0,
      audio_duration_sec: curFile?.durationSec || 0,
      product_id: curProd?.id || '',
      product_title: curProd?.title || '',
      product_price: curProd?.price || '',
      product_image: curProd ? curProd.imageUrls?.[0] || curProd.imageUrl || '' : '',
      reply_to_id: curReply?.id || '',
      reply_to_json: curReply ? JSON.stringify(curReply) : '',
      is_delivered: 0,
      is_read: 0,
      downloaded_by_me: true,
      created_at: nowIso,
      _optimistic: true,
      _uploadProgress: curFile ? 8 : undefined,
      _localObjectUrl: localUrl,
    };

    setMessages((prev) => [...prev, optimisticMsg]);
    playClipTokSendSound();
    setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 35);

    try {
      let sent: ClipTokMessage;

      if (curFile) {
        // Générer l'aperçu 1ère page (Word/PDF/TXT) ou poster (Vidéo) en arrière-plan
        let previewDataUrl = '';
        let pageCount = 0;
        let finalDuration = curFile.durationSec || 0;

        if (curFile.kind === 'video') {
          const vp = await generateVideoPosterDataUrl(curFile.file);
          previewDataUrl = vp.posterDataUrl;
          if (vp.durationSec > 0) finalDuration = vp.durationSec;
        } else if (curFile.kind === 'document') {
          const dp = await generateDocumentPreviewDataUrl(curFile.file);
          previewDataUrl = dp.previewDataUrl;
          pageCount = dp.pageCount;
        }

        if (previewDataUrl || pageCount) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === tempId ? { ...m, preview_data_url: previewDataUrl, page_count: pageCount, _uploadProgress: 18 } : m
            )
          );
        }

        // Chiffrement AES-256-GCM en arrière-plan du fichier + légende texte
        const [encFile, encCaption] = await Promise.all([
          encryptFileBlob(curFile.file),
          text ? encryptTextMessage(text, convKey) : Promise.resolve({ body: '', isEncrypted: false, ivBase64: '' }),
        ]);

        sent = await uploadClipTokAttachment(targetConvId, {
          file: encFile.blob,
          kind: curFile.kind,
          originalName: curFile.file.name,
          originalMime: curFile.file.type || 'application/octet-stream',
          body: encCaption.body,
          durationSec: finalDuration,
          isEncrypted: encFile.isEncrypted,
          encryptionIv: encFile.ivBase64,
          mediaKey: encFile.mediaKeyBase64,
          previewDataUrl,
          pageCount,
          replyToId: curReply?.id || '',
          replyToJson: curReply ? JSON.stringify(curReply) : '',
          onProgress: (pct) => {
            setMessages((prev) =>
              prev.map((m) => (m.id === tempId ? { ...m, _uploadProgress: pct } : m))
            );
          },
        });

        // Mettre en cache local pour que l'expéditeur n'ait jamais à re-télécharger
        if (localUrl && sent.attachment_url) {
          setCachedClipTokMediaUrl(`${sent.id}::${sent.attachment_url}`, localUrl, curFile.file);
        }
        sent = { ...sent, _decryptedBody: text, _localObjectUrl: localUrl, downloaded_by_me: true };
      } else {
        const prodImg = curProd ? curProd.imageUrls?.[0] || curProd.imageUrl || '' : '';
        const encText = text ? await encryptTextMessage(text, convKey) : { body: '', isEncrypted: false, ivBase64: '' };
        sent = await sendClipTokMessage(targetConvId, {
          body: encText.body,
          isEncrypted: encText.isEncrypted,
          encryptionIv: encText.ivBase64,
          previewText: encText.isEncrypted ? encText.body : text.slice(0, 140),
          imageBase64: curImg?.base64,
          imageName: curImg?.name,
          productId: curProd?.id,
          productTitle: curProd?.title,
          productPrice: curProd?.price,
          productImage: prodImg,
          replyToId: curReply?.id || '',
          replyToJson: curReply ? JSON.stringify(curReply) : '',
        });
        sent = { ...sent, _decryptedBody: text, downloaded_by_me: true };
      }

      setMessages((prev) => prev.map((m) => (m.id === tempId ? sent : m)));

      const preview =
        sent.message_type === 'video'
          ? '🎬 Vidéo'
          : sent.message_type === 'document'
          ? `📄 ${sent.attachment_name || 'Document'}`
          : sent.message_type === 'image'
          ? '📷 Photo'
          : text || `🛍️ ${sent.product_title}`;

      setConversations((prev) =>
        prev
          .map((c) =>
            c.id === targetConvId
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

      // Si l'utilisateur s'envoie une note à lui-même et que les notifications Push sont activées, déclencher aussi la bannière système (logo + message)
      if (activeConversation?.isSelf && notificationsEnabled) {
        PushNotificationService.showNotification(`${activeConversation.peerName || 'Note personnelle'} — StudyCloud`, {
          body: preview,
          icon: myResolvedAvatar && myResolvedAvatar.startsWith('http') ? myResolvedAvatar : '/icons/icon-192x192.png',
          badge: '/icons/icon-72x72.png',
          tag: `cliptok-self-${sent.id}`,
          renotify: true,
          data: {
            type: 'OPEN_CLIPTOK',
            convId: targetConvId,
            url: `/?open=cliptok&convId=${encodeURIComponent(targetConvId)}`,
          },
        }).catch(() => {});
      }
    } catch (err: any) {
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      if (triggerToast) triggerToast(err?.message || "Erreur lors de l'envoi du message.");
    }
  };

  // Envoi multi-fichiers depuis la page intermédiaire ClipTok (chaque fichier garde sa propre légende indépendante)
  const handleSendAllStagedFiles = async () => {
    if (!activeConvId || stagedFiles.length === 0) return;
    const batch = [...stagedFiles];
    const targetConvId = activeConvId;
    const convKey = activeConversation?.encryptionKey || '';
    const peerId = activeConversation?.peerId || '';
    const firstReply = replyTarget;

    // Fermer immédiatement la page intermédiaire sans révoquer les objectUrl (utilisés par les bulles optimistes/cache)
    setStagedFiles([]);
    setReplyTarget(null);
    setSecurityBlockedMsg(null);
    setShowEmojiPicker(false);

    // 1. Insérer toutes les bulles optimistes d'un coup dans l'ordre exact
    const optimisticEntries = batch.map((item, idx) => {
      const tempId = `opt_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`;
      const localUrl = item.objectUrl || URL.createObjectURL(item.file);
      const caption = item.caption.trim();
      const itemReply = idx === 0 ? firstReply : null;
      const optMsg: ClipTokMessage = {
        id: tempId,
        conversation_id: targetConvId,
        sender_id: myUserId,
        sender_name: me?.name || 'Moi',
        receiver_id: peerId,
        body: caption,
        _decryptedBody: caption,
        message_type: item.kind,
        image_url: item.kind === 'image' ? localUrl : '',
        attachment_url: localUrl,
        attachment_name: item.file.name,
        attachment_mime: item.file.type || '',
        attachment_size: item.file.size,
        audio_duration_sec: item.durationSec || 0,
        preview_data_url: item.previewDataUrl || '',
        page_count: item.pageCount || 0,
        reply_to_id: itemReply?.id || '',
        reply_to_json: itemReply ? JSON.stringify(itemReply) : '',
        is_delivered: 0,
        is_read: 0,
        downloaded_by_me: true,
        created_at: new Date(Date.now() + idx * 10).toISOString(),
        _optimistic: true,
        _uploadProgress: 8,
        _localObjectUrl: localUrl,
      };
      return { item, tempId, localUrl, caption, itemReply, optMsg };
    });

    setMessages((prev) => [...prev, ...optimisticEntries.map((e) => e.optMsg)]);
    playClipTokSendSound();
    setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 40);

    // 2. Chiffrer (AES-256-GCM) et uploader chaque fichier dans l'ordre
    for (const entry of optimisticEntries) {
      const { item, tempId, localUrl, caption, itemReply } = entry;
      try {
        let previewDataUrl = item.previewDataUrl || '';
        let pageCount = item.pageCount || 0;
        let finalDuration = item.durationSec || 0;

        if (!previewDataUrl && item.kind === 'video') {
          const vp = await generateVideoPosterDataUrl(item.file);
          previewDataUrl = vp.posterDataUrl;
          if (vp.durationSec > 0) finalDuration = vp.durationSec;
        } else if (!previewDataUrl && item.kind === 'document') {
          const dp = await generateDocumentPreviewDataUrl(item.file);
          previewDataUrl = dp.previewDataUrl;
          pageCount = dp.pageCount;
        }

        if (previewDataUrl || pageCount) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === tempId ? { ...m, preview_data_url: previewDataUrl, page_count: pageCount, _uploadProgress: 18 } : m
            )
          );
        }

        const [encFile, encCaption] = await Promise.all([
          encryptFileBlob(item.file),
          caption ? encryptTextMessage(caption, convKey) : Promise.resolve({ body: '', isEncrypted: false, ivBase64: '' }),
        ]);

        let sent = await uploadClipTokAttachment(targetConvId, {
          file: encFile.blob,
          kind: item.kind,
          originalName: item.file.name,
          originalMime: item.file.type || 'application/octet-stream',
          body: encCaption.body,
          durationSec: finalDuration,
          isEncrypted: encFile.isEncrypted,
          encryptionIv: encFile.ivBase64,
          mediaKey: encFile.mediaKeyBase64,
          previewDataUrl,
          pageCount,
          replyToId: itemReply?.id || '',
          replyToJson: itemReply ? JSON.stringify(itemReply) : '',
          onProgress: (pct) => {
            setMessages((prev) =>
              prev.map((m) => (m.id === tempId ? { ...m, _uploadProgress: pct } : m))
            );
          },
        });

        if (localUrl && sent.attachment_url) {
          setCachedClipTokMediaUrl(`${sent.id}::${sent.attachment_url}`, localUrl, item.file);
        }
        sent = { ...sent, _decryptedBody: caption, _localObjectUrl: localUrl, downloaded_by_me: true };

        setMessages((prev) => prev.map((m) => (m.id === tempId ? sent : m)));

        const preview =
          sent.message_type === 'video'
            ? '🎬 Vidéo'
            : sent.message_type === 'document'
            ? `📄 ${sent.attachment_name || 'Document'}`
            : '📷 Photo';

        setConversations((prev) =>
          prev
            .map((c) =>
              c.id === targetConvId
                ? {
                    ...c,
                    lastMessageText: caption || preview,
                    lastMessageType: sent.message_type,
                    lastMessageSenderId: sent.sender_id,
                    lastMessageAt: sent.created_at,
                  }
                : c
            )
            .sort((a, b) => new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime())
        );
      } catch (err: any) {
        setMessages((prev) => prev.filter((m) => m.id !== tempId));
        if (triggerToast) {
          triggerToast(err?.message || `Erreur lors de l'envoi de « ${item.file.name} ».`);
        }
      }
    }
  };

  // Téléchargement par le destinataire (facturation stockage StudyCloud)
  const handleClaimDownload = useCallback(
    async (messageId: string): Promise<boolean> => {
      try {
        await claimClipTokMessageDownload(messageId);
        setMessages((prev) =>
          prev.map((m) => (m.id === messageId ? { ...m, downloaded_by_receiver: 1, downloaded_by_me: true } : m))
        );
        return true;
      } catch (err: any) {
        if (triggerToast) triggerToast(err?.message || 'Espace de stockage insuffisant pour télécharger ce fichier.');
        return false;
      }
    },
    [triggerToast]
  );

  // Réaction emoji sur un message
  const handleReactMessage = useCallback(
    async (msg: ClipTokMessage, emoji: string) => {
      try {
        const nextMap = await reactClipTokMessage(msg.id, emoji);
        const nextJson = JSON.stringify(nextMap);
        setMessages((prev) => prev.map((m) => (m.id === msg.id ? { ...m, reactions_json: nextJson } : m)));
      } catch {}
    },
    []
  );

  // Épingler / désépingler
  const handleTogglePinMessage = useCallback(
    async (msg: ClipTokMessage) => {
      try {
        const pinned = await pinClipTokMessage(msg.id);
        setMessages((prev) => prev.map((m) => (m.id === msg.id ? { ...m, is_pinned: pinned ? 1 : 0 } : m)));
        if (triggerToast) triggerToast(pinned ? 'Message épinglé en haut de la discussion.' : 'Message désépinglé.');
      } catch {}
    },
    [triggerToast]
  );

  // Répondre à un message (via menu contextuel ou glissement vers la gauche)
  const handleStartReply = useCallback(
    (msg: ClipTokMessage) => {
      if (Number(msg.deleted_for_all || 0) === 1) return;
      const bodyText = getDisplayText(msg);
      const label =
        bodyText ||
        (msg.message_type === 'voice'
          ? '🎤 Message vocal'
          : msg.message_type === 'video'
          ? '🎬 Vidéo'
          : msg.message_type === 'document'
          ? `📄 ${msg.attachment_name || 'Document'}`
          : msg.message_type === 'image'
          ? '📷 Photo'
          : msg.product_title || 'Message');
      setReplyTarget({
        id: msg.id,
        sender_name: msg.sender_id === myUserId ? 'Vous' : msg.sender_name || activeConversation?.peerName || 'Contact',
        body: label.slice(0, 140),
        message_type: msg.message_type,
        attachment_name: msg.attachment_name || '',
      });
      setSelectedMsgIds([]);
      setTimeout(() => {
        if (isMobileViewport) mobileTextInputRef.current?.focus();
        else textInputRef.current?.focus();
      }, 60);
    },
    [myUserId, activeConversation?.peerName, isMobileViewport]
  );

  // Supprimer pour moi ou pour tous
  const handleDeleteMessages = useCallback(
    async (scope: 'me' | 'everyone') => {
      const targets = deleteModalMessages;
      if (targets.length === 0) return;
      const ids = targets.map((m) => m.id);
      try {
        await deleteClipTokMessages(ids, scope);
        if (scope === 'everyone') {
          setMessages((prev) =>
            prev.map((m) =>
              ids.includes(m.id)
                ? {
                    ...m,
                    deleted_for_all: 1,
                    body: '',
                    _decryptedBody: '',
                    image_url: '',
                    attachment_url: '',
                    attachment_name: '',
                    preview_data_url: '',
                    is_pinned: 0,
                  }
                : m
            )
          );
        } else {
          setMessages((prev) => prev.filter((m) => !ids.includes(m.id)));
        }
        setSelectedMsgIds([]);
        if (triggerToast) {
          triggerToast(
            scope === 'everyone'
              ? 'Supprimé pour tous les participants.'
              : 'Supprimé de votre compte.'
          );
        }
      } catch (err: any) {
        if (triggerToast) triggerToast(err?.message || 'Impossible de supprimer.');
      }
    },
    [deleteModalMessages, triggerToast]
  );

  // Transférer vers des contacts StudyCloud (sans re-téléchargement)
  const handleForwardToStudyCloud = useCallback(
    async (targetUserIds: string[]) => {
      if (shareModalMessages.length === 0 || targetUserIds.length === 0) return;
      try {
        const payload = shareModalMessages.map((m) => ({
          messageId: m.id,
          decryptedBody: getDisplayText(m),
        }));
        const res = await forwardClipTokMessages(payload, targetUserIds);
        playClipTokSendSound();
        setSelectedMsgIds([]);
        loadConversations(true);
        if (triggerToast) {
          triggerToast(
            `Envoyé à ${res.targetsCount} contact${res.targetsCount > 1 ? 's' : ''} StudyCloud sans re-téléchargement !`
          );
        }
      } catch (err: any) {
        if (triggerToast) triggerToast(err?.message || 'Transfert impossible.');
      }
    },
    [shareModalMessages, loadConversations, triggerToast]
  );

  // Partager vers d'autres applications (Web Share API ou copie/téléchargement)
  const handleShareExternalApps = useCallback(async () => {
    if (shareModalMessages.length === 0) return;
    const first = shareModalMessages[0];
    const combinedText = shareModalMessages
      .map((m) => getDisplayText(m) || m.attachment_name || m.product_title || '')
      .filter(Boolean)
      .join('\n');

    try {
      const filesToShare: File[] = [];
      for (const m of shareModalMessages) {
        if (m.attachment_url) {
          const cachedBlob = getCachedDecryptedClipTokBlob(`${m.id}::${m.attachment_url}`);
          if (cachedBlob) {
            filesToShare.push(new File([cachedBlob], m.attachment_name || 'fichier', { type: m.attachment_mime || cachedBlob.type }));
          }
        }
      }

      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        const shareData: ShareData = {
          title: 'ClipTok Business — StudyCloud',
          text: combinedText || first.attachment_name || 'Partagé depuis ClipTok Business',
          ...(filesToShare.length > 0 && (navigator as any).canShare?.({ files: filesToShare }) ? { files: filesToShare } : {}),
        };
        await navigator.share(shareData);
        setSelectedMsgIds([]);
        return;
      }

      if (combinedText && navigator.clipboard) {
        await navigator.clipboard.writeText(combinedText);
        if (triggerToast) triggerToast('Contenu copié dans le presse-papiers pour partage externe !');
      } else if (triggerToast) {
        triggerToast('Téléchargez le fichier pour le partager vers une autre application.');
      }
    } catch {
      // annulé par l'utilisateur
    }
  }, [shareModalMessages, triggerToast]);

  // Ouvrir menu contextuel intelligent (toujours au bon endroit, jamais caché)
  const openContextMenuForMessage = useCallback(
    (msg: ClipTokMessage, anchorEl: HTMLElement | null) => {
      if (!anchorEl || msg._optimistic) return;
      const r = anchorEl.getBoundingClientRect();
      const isMine = msg.sender_id === myUserId || (Boolean(me?.id) && msg.sender_id === me?.id);
      setContextMenu({
        message: msg,
        isMine,
        anchorRect: {
          top: r.top,
          bottom: r.bottom,
          left: r.left,
          right: r.right,
          width: r.width,
          height: r.height,
        },
      });
    },
    [myUserId, me?.id]
  );

  // Gestes sur chaque bulle : maintien 450ms (mobile) -> menu contextuel + glisser vers la gauche (mobile & PC) -> Répondre !
  const handleBubblePointerDown = (msg: ClipTokMessage, e: React.PointerEvent<HTMLDivElement>) => {
    if (msg._optimistic) return;
    if (selectedMsgIds.length > 0) return;
    if ((e.target as HTMLElement)?.closest('button, a, video, input')) return;

    const el = e.currentTarget;
    swipeStartRef.current = { msgId: msg.id, x: e.clientX, y: e.clientY, triggered: false };

    // Maintien sur tactile uniquement (sur ordinateur, bouton ⋮ au survol + glisser souris)
    if (e.pointerType === 'touch') {
      if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = window.setTimeout(() => {
        swipeStartRef.current = null;
        setSwipingMsgId(null);
        setSwipeOffsetX(0);
        try {
          if (navigator.vibrate) navigator.vibrate(18);
        } catch {}
        openContextMenuForMessage(msg, el);
      }, 430);
    }
  };

  const handleBubblePointerMove = (msg: ClipTokMessage, e: React.PointerEvent<HTMLDivElement>) => {
    const start = swipeStartRef.current;
    if (!start || start.msgId !== msg.id) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;

    if (Math.abs(dx) > 10 || Math.abs(dy) > 10) {
      if (longPressTimerRef.current) {
        window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
    }

    // Glisser vers la gauche pour répondre (mobile & souris PC)
    if (dx < -12 && Math.abs(dx) > Math.abs(dy) * 1.25) {
      const clamped = Math.max(-74, dx);
      setSwipingMsgId(msg.id);
      setSwipeOffsetX(clamped);
      if (clamped <= -48 && !start.triggered) {
        start.triggered = true;
        try {
          if (navigator.vibrate) navigator.vibrate(12);
        } catch {}
      }
    }
  };

  const handleBubblePointerUp = (msg: ClipTokMessage) => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    if (start && start.msgId === msg.id && start.triggered) {
      handleStartReply(msg);
    }
    setSwipingMsgId(null);
    setSwipeOffsetX(0);
  };

  // Liste unifiée des contacts pour la modale Transférer / Partager (strictement vos discussions ouvertes)
  const allForwardContacts = useMemo<ForwardContactItem[]>(() => {
    const map = new Map<string, ForwardContactItem>();
    conversations.forEach((c) => {
      if (!c.peerId) return;
      map.set(c.peerId, {
        id: c.peerId,
        name: c.peerName,
        avatar: c.peerAvatar,
        subtitle: c.peerRole === 'boutique' ? 'Boutique StudyMarket' : c.peerPhone || 'Discussion ClipTok',
      });
    });
    return Array.from(map.values());
  }, [conversations]);

  // Dernier message épinglé de la discussion active (strictement scoped à activeConvId)
  const latestPinnedMessage = useMemo(() => {
    if (!activeConvId) return null;
    const pinned = messages.filter(
      (m) => m.conversation_id === activeConvId && Number(m.is_pinned || 0) === 1 && Number(m.deleted_for_all || 0) !== 1
    );
    return pinned.length > 0 ? pinned[pinned.length - 1] : null;
  }, [messages, activeConvId]);

  const selectedMessagesList = useMemo(
    () => messages.filter((m) => m.conversation_id === activeConvId && selectedMsgIds.includes(m.id)),
    [messages, activeConvId, selectedMsgIds]
  );

  // Basculer favori
  const handleToggleFav = async (convId: string) => {
    try {
      const nextFav = await toggleClipTokFavorite(convId);
      setConversations((prev) => prev.map((c) => (c.id === convId ? { ...c, isFavorite: nextFav } : c)));
    } catch {
      // ignore
    }
  };

  // Messages filtrés STRICTEMENT sur la discussion active (anti-flash mobile) + recherche locale
  const visibleMessages = useMemo(() => {
    if (!activeConvId) return [];
    const scoped = messages.filter((m) => m.conversation_id === activeConvId);
    const q = inChatSearch.trim().toLowerCase();
    if (!q) return scoped;
    return scoped.filter(
      (m) =>
        getDisplayText(m).toLowerCase().includes(q) ||
        (m.product_title || '').toLowerCase().includes(q) ||
        (m.attachment_name || '').toLowerCase().includes(q)
    );
  }, [messages, activeConvId, inChatSearch]);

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
      ref={rootContainerRef}
      id={embedded ? 'cliptok-messenger-embedded' : 'cliptok-messenger-modal'}
      className={
        embedded
          ? `relative w-full h-[calc(100dvh-11.5rem)] min-h-[540px] sm:min-h-[620px] rounded-2xl border shadow-2xl flex flex-col md:flex-row overflow-hidden animate-fadeIn transition-colors duration-200 ${
              isResizingPane ? 'select-none cursor-col-resize' : ''
            } ${
              isLight ? 'bg-[#F7F5FC] text-slate-900 border-purple-200' : 'bg-[#0B0812] text-[#F8F5FF] border-[#A855F7]/25'
            }`
          : `fixed inset-0 ${
              isSidebarHidden ? 'md:left-0' : 'md:left-64'
            } z-[100005] flex flex-col md:flex-row overflow-hidden animate-fadeIn transition-[left,background-color] duration-300 pt-[env(safe-area-inset-top)] md:pt-0 ${
              isResizingPane ? 'select-none cursor-col-resize' : ''
            } ${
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

          {/* Icônes navigation rail (Badges uniquement pour nouveaux messages non lus & nouvelles vidéos non regardées — Image 6) */}
          {(
            [
              { id: 'chats', label: 'Discussions', Icon: MessageCircle, badge: totalUnread },
              { id: 'boutiques', label: 'Boutiques', Icon: Store, badge: 0 },
              { id: 'produits', label: 'Catalogue', Icon: ShoppingBag, badge: 0 },
              { id: 'reseau', label: 'Réseau Vidéo', Icon: Video, badge: unwatchedVideosCount },
            ] as const
          ).map((item) => {
            const Icon = item.Icon;
            const active = railTab === item.id;
            const badgeText = formatNotifBadge(item.badge);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setRailTab(item.id);
                  setSearchTerm('');
                  if (item.id === 'chats' || item.id === 'reseau') {
                    setOpenedShop(null);
                    setInClipTokDetailProduct(null);
                    setIsBuyerHubOpen(false);
                    if (item.id === 'reseau') setIsDelmasOpen(false);
                  }
                }}
                className={`relative w-11 h-11 rounded-2xl flex items-center justify-center transition-all cursor-pointer ${
                  active && !isDelmasOpen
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
                {badgeText && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-gradient-to-r from-[#A855F7] to-[#EC4899] text-white text-[9.5px] font-black flex items-center justify-center shadow-md">
                    {badgeText}
                  </span>
                )}
              </button>
            );
          })}

          {/* Robot bleu animé Assistant Delmas (Image 2 zone verte — identique au tableau de bord vendeur) */}
          <div className={`w-7 h-px my-1 ${isLight ? 'bg-blue-200/80' : 'bg-blue-500/25'}`} />
          <button
            type="button"
            onClick={openDelmasPanel}
            className={`relative w-12 h-12 rounded-2xl flex items-center justify-center transition-all cursor-pointer active:scale-95 ${
              isDelmasOpen
                ? 'bg-blue-600/20 ring-2 ring-blue-500 shadow-[0_0_20px_rgba(59,130,246,0.5)]'
                : isLight
                ? 'hover:bg-blue-50'
                : 'hover:bg-blue-500/15'
            }`}
            title="Assistant Delmas IA — Produits, Boutiques, Traduction & Exercices"
          >
            <DelmasRobot size={36} variant="blue" floating />
          </button>
        </div>

        {/* Profil en bas du rail (Logo boutique -> Photo compte -> Initiales) */}
        <button
          type="button"
          onClick={() => {
            setIsDelmasOpen(false);
            setIsBuyerHubOpen(false);
            setRailTab('profil');
          }}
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
      {/* COLONNE LISTE (REDIMENSIONNABLE SUR DESKTOP AVEC LIMITES SÛRES)     */}
      {/* =================================================================== */}
      <section
        style={!isMobileViewport ? { width: `${leftPaneWidth}px` } : undefined}
        className={`${
          activeConvId ||
          openedShop ||
          inClipTokDetailProduct ||
          isBuyerHubOpen ||
          isDelmasOpen ||
          (isMobileViewport && railTab === 'reseau')
            ? 'hidden md:flex'
            : 'flex'
        } flex-col w-full shrink-0 h-full md:border-r relative overflow-hidden transition-colors ${
          isLight ? 'bg-[#FAF8FE] border-purple-200/80' : 'bg-[#100C1A]/95 border-[#A855F7]/20'
        }`}
      >
        {/* ---- EN-TÊTE MOBILE (NAVIGATION + PROFIL + ROBOT DELMAS) ---- */}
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

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={openDelmasPanel}
              className="w-9 h-9 rounded-full flex items-center justify-center active:scale-95 transition cursor-pointer"
              title="Assistant Delmas IA"
            >
              <DelmasRobot size={32} variant="blue" floating />
            </button>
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
        </div>

        {/* ---- MARQUE CLIPTOK BUSINESS + BOUTONS COMMANDES / PANIER / FAVORIS (IMAGE 2 ZONE ROUGE) ---- */}
        <div className="px-4 pt-2 md:pt-4 pb-1 flex items-start justify-between gap-2 select-none">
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

          {/* Accès direct Mes Commandes, Panier & Favoris (Produits + Boutiques) connecté en direct à StudyMarket */}
          <div className="flex items-center gap-1 pt-0.5 shrink-0">
            <button
              type="button"
              onClick={() => openBuyerHub('orders')}
              title="Mes Commandes (suivi en direct)"
              className={`relative h-9 px-2.5 rounded-xl border text-[11px] font-extrabold flex items-center gap-1 transition cursor-pointer active:scale-95 ${
                isBuyerHubOpen && buyerHubTab === 'orders'
                  ? 'bg-gradient-to-r from-[#A855F7] to-[#EC4899] text-white border-transparent shadow-sm'
                  : isLight
                  ? 'bg-white hover:bg-purple-50 border-purple-200 text-purple-700'
                  : 'bg-[#1A1429] hover:bg-[#241C38] border-[#A855F7]/30 text-[#E9D5FF]'
              }`}
            >
              <Package className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Commandes</span>
            </button>

            <button
              type="button"
              onClick={() => openBuyerHub('cart')}
              title="Mon Panier StudyMarket"
              className={`relative h-9 w-9 rounded-xl border flex items-center justify-center transition cursor-pointer active:scale-95 ${
                isBuyerHubOpen && buyerHubTab === 'cart'
                  ? 'bg-gradient-to-r from-[#A855F7] to-[#EC4899] text-white border-transparent shadow-sm'
                  : isLight
                  ? 'bg-white hover:bg-purple-50 border-purple-200 text-slate-700'
                  : 'bg-[#1A1429] hover:bg-[#241C38] border-[#A855F7]/30 text-[#E9D5FF]'
              }`}
            >
              <ShoppingCart className="w-4 h-4" />
              {effectiveCartIds.length > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-orange-500 text-white text-[9px] font-black flex items-center justify-center shadow">
                  {effectiveCartIds.length > 9 ? '9+' : effectiveCartIds.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => openBuyerHub(favoriteShopIds.length > 0 && wishlistIds.length === 0 ? 'favorite_shops' : 'wishlist')}
              title="Mes Favoris (Produits ❤️ & Boutiques 🔖)"
              className={`relative h-9 w-9 rounded-xl border flex items-center justify-center transition cursor-pointer active:scale-95 ${
                isBuyerHubOpen && (buyerHubTab === 'wishlist' || buyerHubTab === 'favorite_shops')
                  ? 'bg-gradient-to-r from-[#A855F7] to-[#EC4899] text-white border-transparent shadow-sm'
                  : isLight
                  ? 'bg-white hover:bg-rose-50 border-purple-200 text-rose-500'
                  : 'bg-[#1A1429] hover:bg-[#241C38] border-[#A855F7]/30 text-rose-400'
              }`}
            >
              <Heart className={`w-4 h-4 ${wishlistIds.length + favoriteShopIds.length > 0 ? 'fill-current' : ''}`} />
              {wishlistIds.length + favoriteShopIds.length > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[9px] font-black flex items-center justify-center shadow">
                  {wishlistIds.length + favoriteShopIds.length > 9 ? '9+' : wishlistIds.length + favoriteShopIds.length}
                </span>
              )}
            </button>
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
                    ? 'Rechercher un produit du catalogue...'
                    : railTab === 'reseau'
                    ? 'Rechercher une boutique ou une vidéo...'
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
            {/* Bandeau d'activation directe des notifications système (Téléphone & Ordinateur avec logo StudyCloud) */}
            {browserNotifPerm === 'default' && !notifBannerDismissed && (
              <div className="px-4 pb-2.5">
                <div
                  className={`p-2.5 rounded-2xl border flex items-center justify-between gap-2 ${
                    isLight
                      ? 'bg-purple-50 border-purple-200 text-purple-950'
                      : 'bg-[#1D1533] border-[#C084FC]/35 text-white'
                  }`}
                >
                  <button
                    type="button"
                    onClick={handleActivateBrowserPush}
                    className="flex-1 min-w-0 flex items-center gap-2.5 text-left cursor-pointer"
                  >
                    <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#9333EA] to-[#EC4899] text-white flex items-center justify-center shrink-0 shadow">
                      <Bell className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[11.5px] font-extrabold leading-tight truncate">
                        Activer les notifications Push
                      </div>
                      <div className={`text-[10px] leading-tight truncate ${isLight ? 'text-purple-700' : 'text-[#C4B5FD]'}`}>
                        Recevez vos messages en haut du téléphone &amp; PC
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setNotifBannerDismissed(true)}
                    className="p-1 rounded-lg opacity-60 hover:opacity-100 cursor-pointer shrink-0"
                    title="Fermer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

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
                  onClick={() => {
                    setOpenedShop(null);
                    setInClipTokDetailProduct(null);
                    setIsDelmasOpen(false);
                    setIsBuyerHubOpen(false);
                    setAttachedProduct(null);
                    setActiveConvId(person.convId);
                  }}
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

              {/* Contact épinglé Assistant Delmas IA dans Discussions dès activation */}
              {delmasAddedToContacts &&
                (!searchTerm.trim() ||
                  'assistant delmas ia shopping traduction exercices'.includes(searchTerm.trim().toLowerCase())) && (
                  <button
                    type="button"
                    onClick={openDelmasPanel}
                    className={`w-full p-3 rounded-2xl flex items-center gap-3 text-left transition-all cursor-pointer border ${
                      isDelmasOpen
                        ? isLight
                          ? 'bg-blue-50 border-blue-400 shadow-sm'
                          : 'bg-gradient-to-r from-blue-900/45 via-indigo-900/35 to-[#1D1633] border-blue-400/60 shadow-[0_8px_24px_-8px_rgba(59,130,246,0.45)]'
                        : isLight
                        ? 'bg-white border-blue-200/80 hover:bg-blue-50/70'
                        : 'bg-[#14142B] border-blue-500/25 hover:bg-[#1B1B3A] hover:border-blue-400/50'
                    }`}
                  >
                    <div className="relative shrink-0">
                      <DelmasRobot size={46} variant="blue" floating={isDelmasOpen} />
                      <span className="absolute -bottom-0.5 -right-0.5 px-1 py-0.2 rounded-md bg-blue-600 text-white text-[8px] font-black uppercase tracking-wider shadow">
                        IA
                      </span>
                    </div>
                    <div className="flex-1 min-w-0 space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className={`text-[13.5px] font-black truncate ${isLight ? 'text-slate-900' : 'text-white'}`}>
                          Assistant Delmas
                        </span>
                        <span className="text-[10px] font-extrabold text-blue-500 shrink-0">En ligne</span>
                      </div>
                      <p className={`text-xs truncate ${isLight ? 'text-slate-500' : 'text-[#ABA0C6]'}`}>
                        Produits, boutiques, traduction, exercices & vocal
                      </p>
                    </div>
                  </button>
                )}

              {isLoadingConvs && conversations.length === 0 ? (
                <div className={`py-12 flex flex-col items-center justify-center gap-2 ${isLight ? 'text-slate-500' : 'text-[#A79BC2]'}`}>
                  <Loader2 className="w-6 h-6 animate-spin text-[#C026D3]" />
                  <span className="text-xs font-semibold">Chargement de vos discussions ClipTok...</span>
                </div>
              ) : filteredConversations.length === 0 && !delmasAddedToContacts ? (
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
                  const isSelected = conv.id === activeConvId && !isDelmasOpen && !isBuyerHubOpen;
                  const hasUnread = conv.unreadCount > 0;
                  return (
                    <button
                      key={conv.id}
                      type="button"
                      onClick={() => {
                        setOpenedShop(null);
                        setInClipTokDetailProduct(null);
                        setIsDelmasOpen(false);
                        setIsBuyerHubOpen(false);
                        setAttachedProduct(null);
                        setActiveConvId(conv.id);
                      }}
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

        {/* ---- CONTENU ONGLET BOUTIQUES (IMAGE 2 : CARTES CARRÉES IDENTIQUES STUDYMARKET + PLUS D'INFOS) ---- */}
        {railTab === 'boutiques' && (
          <div className="flex-1 overflow-y-auto px-3 pb-24 md:pb-5 space-y-3">
            {isLoadingLiveShops && liveShops.length === 0 ? (
              <div className={`py-12 flex flex-col items-center justify-center gap-2 ${isLight ? 'text-slate-500' : 'text-[#A79BC2]'}`}>
                <Loader2 className="w-6 h-6 animate-spin text-[#C026D3]" />
                <span className="text-xs font-semibold">Chargement des boutiques StudyMarket...</span>
              </div>
            ) : liveShops.length === 0 ? (
              <div className={`py-12 text-center space-y-2 ${isLight ? 'text-slate-500' : 'text-[#A79BC2]'}`}>
                <Store className="w-8 h-8 mx-auto opacity-50" />
                <p className="text-xs font-bold">
                  {searchTerm ? `Aucune boutique trouvée pour « ${searchTerm} »` : 'Aucune boutique disponible.'}
                </p>
              </div>
            ) : (
              <>
                <div
                  className="grid gap-2.5"
                  style={{
                    gridTemplateColumns: isMobileViewport
                      ? 'repeat(2, minmax(0, 1fr))'
                      : `repeat(${Math.max(2, Math.floor((leftPaneWidth - 24) / 184))}, minmax(0, 1fr))`,
                  }}
                >
                  {liveShops.map((sh) => {
                    const sId = String(sh.id || '');
                    const sName = String(sh.shop_name || 'Boutique StudyMarket');
                    const sAvatar = String(sh.shop_avatar_url || '');
                    const sCity = String(sh.city || '');
                    const sCountry = String(sh.country || '');
                    const sVerified = Number(sh.is_verified || 0) === 1;
                    const sSubs = Number(sh.subscriber_count || 0);
                    const sProds = Number(sh.product_count || 0);
                    const sRating = Number(sh.avg_rating || 0);
                    const sReviews = Number(sh.reviews_count || 0);
                    const sAccent = String(sh.theme_accent || '#EA580C');
                    const sCat = String(sh.shop_category || '');
                    const previews: any[] = Array.isArray(sh.preview_products) ? sh.preview_products.slice(0, 2) : [];
                    const isOpened = openedShop?.id === sId;

                    const extractThumb = (p: any): string => {
                      if (!p) return '';
                      if (p.imageUrl) return String(p.imageUrl);
                      if (Array.isArray(p.imageUrls) && p.imageUrls[0]) return String(p.imageUrls[0]);
                      if (p.image_urls_json) {
                        try {
                          const arr = typeof p.image_urls_json === 'string' ? JSON.parse(p.image_urls_json) : p.image_urls_json;
                          if (Array.isArray(arr) && arr[0]) return String(arr[0]);
                        } catch {}
                      }
                      return '';
                    };

                    return (
                      <div
                        key={sId}
                        onClick={() => {
                          setInClipTokDetailProduct(null);
                          setIsBuyerHubOpen(false);
                          setIsDelmasOpen(false);
                          setOpenedShop({ id: sId, name: sName });
                        }}
                        className={`group rounded-xl border p-2.5 flex flex-col justify-between gap-2 transition-all cursor-pointer min-w-0 ${
                          isOpened
                            ? isLight
                              ? 'bg-purple-50 border-purple-500 ring-2 ring-purple-400/40 shadow-md'
                              : 'bg-[#211839] border-[#E879F9] ring-2 ring-[#C026D3]/35 shadow-lg'
                            : isLight
                            ? 'bg-white border-stone-200/85 hover:border-orange-300 hover:shadow-md'
                            : 'bg-[#161126] border-[#A855F7]/25 hover:border-[#C084FC]/60 hover:bg-[#1C1530]'
                        }`}
                      >
                        {/* En-tête identique StudyMarket + infos enrichies */}
                        <div className="space-y-1.5 min-w-0">
                          <div className="flex items-start gap-2 min-w-0">
                            <div className="w-9 h-9 rounded-lg bg-stone-900 text-white font-black text-[11px] flex items-center justify-center overflow-hidden shrink-0">
                              {sAvatar ? (
                                <img src={sAvatar} alt={sName} className="w-full h-full object-cover" />
                              ) : (
                                getInitials(sName)
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1 min-w-0">
                                <h3 className={`text-xs font-black truncate leading-tight ${isLight ? 'text-stone-950' : 'text-white'}`}>
                                  {sName}
                                </h3>
                                {sVerified && <BadgeCheck className="w-3.5 h-3.5 text-blue-500 shrink-0" />}
                              </div>
                              <p className={`text-[9.5px] flex items-center gap-0.5 truncate mt-0.5 ${isLight ? 'text-stone-500' : 'text-[#A79BC2]'}`}>
                                <MapPin className="w-2.5 h-2.5 shrink-0 opacity-70" />
                                <span className="truncate">{[sCity, sCountry].filter(Boolean).join(', ') || sCat || 'StudyMarket'}</span>
                              </p>
                            </div>
                          </div>

                          {/* Infos enrichies D1 : abonnés + articles + note */}
                          <div className={`flex items-center flex-wrap gap-x-2 gap-y-0.5 text-[9.5px] font-bold ${isLight ? 'text-slate-600' : 'text-[#C4B5FD]'}`}>
                            <span className="inline-flex items-center gap-0.5">
                              <Users className="w-2.5 h-2.5 text-[#D946EF]" />
                              {sSubs.toLocaleString('fr-FR')} abonné{sSubs > 1 ? 's' : ''}
                            </span>
                            <span className="opacity-40">•</span>
                            <span>{sProds} art.</span>
                            {sReviews > 0 && (
                              <>
                                <span className="opacity-40">•</span>
                                <span className="inline-flex items-center gap-0.5 text-amber-400">
                                  <Star className="w-2.5 h-2.5 fill-amber-400" />
                                  {sRating.toFixed(1)}
                                </span>
                              </>
                            )}
                          </div>
                        </div>

                        {/* 2 aperçus carrés produits identiques au menu Boutique StudyMarket */}
                        <div className="grid grid-cols-2 gap-1.5">
                          {previews.map((p, pIdx) => {
                            const thumb = extractThumb(p);
                            return (
                              <div
                                key={p.id || pIdx}
                                className={`aspect-square rounded-lg border p-1 flex items-center justify-center overflow-hidden ${
                                  isLight ? 'bg-[#F5F4F2] border-stone-100' : 'bg-[#211A38] border-[#A855F7]/15'
                                }`}
                              >
                                {thumb ? (
                                  <img
                                    src={thumb}
                                    alt={p.title || sName}
                                    loading="lazy"
                                    className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-300"
                                  />
                                ) : (
                                  <Package className="w-4 h-4 opacity-35" />
                                )}
                              </div>
                            );
                          })}
                          {previews.length < 2 &&
                            Array.from({ length: 2 - previews.length }).map((_, fillIdx) => (
                              <div
                                key={`empty-${fillIdx}`}
                                className={`aspect-square rounded-lg border border-dashed flex items-center justify-center ${
                                  isLight ? 'bg-stone-50 border-stone-200' : 'bg-[#1A142D] border-[#A855F7]/20'
                                }`}
                              >
                                <Store className="w-4 h-4 opacity-30" />
                              </div>
                            ))}
                        </div>

                        {/* Boutons "Voir la boutique" (contraste garanti — Image 4) + Favori boutique + "Discuter" */}
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setInClipTokDetailProduct(null);
                              setIsBuyerHubOpen(false);
                              setIsDelmasOpen(false);
                              setOpenedShop({ id: sId, name: sName });
                            }}
                            style={getSafeShopButtonStyle(sAccent)}
                            className="flex-1 min-w-0 py-1.5 px-2 rounded-lg hover:brightness-105 font-extrabold text-[10.5px] flex items-center justify-center gap-1 transition cursor-pointer active:scale-95"
                          >
                            <span className="truncate">Voir la boutique</span>
                            <ArrowRight className="w-3 h-3 shrink-0" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleToggleFavoriteShopInClipTok(sId);
                            }}
                            className={`w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 transition cursor-pointer active:scale-95 ${
                              favoriteShopIds.includes(sId)
                                ? 'bg-amber-500/15 border-amber-500/50 text-amber-500'
                                : isLight
                                ? 'bg-slate-50 hover:bg-amber-50 border-stone-200 text-slate-500'
                                : 'bg-[#22193B] hover:bg-[#2F2252] border-[#A855F7]/30 text-[#C4B5FD]'
                            }`}
                            title={
                              favoriteShopIds.includes(sId)
                                ? 'Retirer des boutiques favorites'
                                : 'Ajouter aux boutiques favorites'
                            }
                          >
                            <Bookmark
                              className={`w-3.5 h-3.5 ${
                                favoriteShopIds.includes(sId) ? 'fill-amber-500 text-amber-500' : ''
                              }`}
                            />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpenedShop(null);
                              setInClipTokDetailProduct(null);
                              setIsBuyerHubOpen(false);
                              setIsDelmasOpen(false);
                              setRailTab('chats');
                              handleStartConversation({
                                id: sId,
                                name: sName,
                                avatar: sAvatar,
                                phone: String(sh.shop_phone || sh.shop_whatsapp || ''),
                                role: 'boutique',
                              });
                            }}
                            className={`w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 transition cursor-pointer active:scale-95 ${
                              isLight
                                ? 'bg-purple-50 hover:bg-purple-100 border-purple-200 text-purple-700'
                                : 'bg-[#22193B] hover:bg-[#2F2252] border-[#C084FC]/40 text-[#E879F9]'
                            }`}
                            title={`Discuter avec ${sName}`}
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {liveShopsHasMore && (
                  <button
                    type="button"
                    disabled={isLoadingMoreShops}
                    onClick={loadMoreLiveShops}
                    className={`w-full py-2.5 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-2 transition cursor-pointer ${
                      isLight
                        ? 'bg-white hover:bg-purple-50 border-purple-200 text-purple-700'
                        : 'bg-[#171128] hover:bg-[#21193A] border-[#A855F7]/30 text-[#E9D5FF]'
                    }`}
                  >
                    {isLoadingMoreShops ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                    <span>Charger plus de boutiques</span>
                  </button>
                )}
              </>
            )}
          </div>
        )}

        {/* ---- CONTENU ONGLET CATALOGUE (IMAGES 3 & 7 : PRODUITS ACCUEIL STUDYMARKET + TRI RECHERCHE) ---- */}
        {railTab === 'produits' && (
          <div className="flex-1 overflow-y-auto px-3 pb-24 md:pb-5 space-y-2.5">
            {/* Barre de tri rapide (Plus chers, Moins chers, Plus achetés, Mieux notés, Récents) */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              <span
                className={`inline-flex items-center gap-1 text-[10.5px] font-bold shrink-0 pr-0.5 ${
                  isLight ? 'text-slate-500' : 'text-[#9B8FB8]'
                }`}
              >
                <SlidersHorizontal className="w-3 h-3" />
                <span>Trier :</span>
              </span>
              {(
                [
                  { id: 'recommended', label: 'Recommandés' },
                  { id: 'price_asc', label: 'Moins chers' },
                  { id: 'price_desc', label: 'Plus chers' },
                  { id: 'popular', label: 'Plus achetés' },
                  { id: 'rating_desc', label: 'Mieux notés' },
                  { id: 'recent', label: 'Récents' },
                ] as const
              ).map((opt) => {
                const active = catalogSort === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setCatalogSort(opt.id)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold whitespace-nowrap border transition cursor-pointer shrink-0 ${
                      active
                        ? isLight
                          ? 'bg-purple-600 text-white border-purple-600 shadow-xs'
                          : 'bg-gradient-to-r from-[#A855F7]/35 to-[#EC4899]/30 text-[#F5D0FE] border-[#C084FC]/70'
                        : isLight
                        ? 'bg-white text-slate-600 border-purple-200/80 hover:bg-purple-50'
                        : 'bg-[#171128] text-[#B4A7CF] border-[#A855F7]/20 hover:bg-[#22193B] hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {isLoadingCatalog && catalogProducts.length === 0 ? (
              <div className={`py-12 flex flex-col items-center justify-center gap-2 ${isLight ? 'text-slate-500' : 'text-[#A79BC2]'}`}>
                <Loader2 className="w-6 h-6 animate-spin text-[#C026D3]" />
                <span className="text-xs font-semibold">Chargement du catalogue StudyMarket...</span>
              </div>
            ) : catalogProducts.length === 0 ? (
              <div className={`py-12 text-center space-y-2 ${isLight ? 'text-slate-500' : 'text-[#A79BC2]'}`}>
                <ShoppingBag className="w-8 h-8 mx-auto opacity-50" />
                <p className="text-xs font-bold">
                  {searchTerm ? `Aucun produit trouvé pour « ${searchTerm} »` : 'Aucun produit dans le catalogue.'}
                </p>
              </div>
            ) : (
              <>
                <div
                  className="grid gap-2.5"
                  style={{
                    gridTemplateColumns: isMobileViewport
                      ? 'repeat(2, minmax(0, 1fr))'
                      : `repeat(${Math.max(2, Math.floor((leftPaneWidth - 24) / 184))}, minmax(0, 1fr))`,
                  }}
                >
                  {catalogProducts.map((item) => {
                    const sId = String(item.sellerId || item.seller_id || '').trim();
                    const sName = item.sellerName || item.seller_name || 'Boutique StudyMarket';
                    return (
                      <ClipTokMarketProductCard
                        key={item.id}
                        item={item}
                        isLight={isLight}
                        isInCart={effectiveCartIds.includes(item.id)}
                        isFavorite={wishlistIds.includes(item.id)}
                        onSelectProduct={handleOpenProductInClipTok}
                        onOrderProduct={handleOrderProductInClipTok}
                        onVisitShop={(sh) => {
                          setInClipTokDetailProduct(null);
                          setOpenedShop(sh);
                        }}
                        onToggleCart={handleToggleCartInClipTok}
                        onToggleFavorite={handleToggleWishlistInClipTok}
                        onChatSeller={(prod) => {
                          setOpenedShop(null);
                          setInClipTokDetailProduct(null);
                          if (embedded && activeConvId) {
                            setAttachedProduct(prod);
                            setRailTab('chats');
                            if (triggerToast) triggerToast(`Fiche « ${prod.title} » prête à être envoyée.`);
                          } else if (sId) {
                            setRailTab('chats');
                            handleStartConversation({
                              id: sId,
                              name: sName,
                              avatar: prod.sellerAvatarUrl || prod.seller_avatar_url || '',
                              phone: prod.sellerPhone || prod.seller_phone || '',
                              role: 'boutique',
                              product: prod,
                            });
                          }
                        }}
                      />
                    );
                  })}
                </div>

                {catalogHasMore && (
                  <button
                    type="button"
                    disabled={isLoadingMoreCatalog}
                    onClick={loadMoreCatalogProducts}
                    className={`w-full py-2.5 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-2 transition cursor-pointer ${
                      isLight
                        ? 'bg-white hover:bg-purple-50 border-purple-200 text-purple-700'
                        : 'bg-[#171128] hover:bg-[#21193A] border-[#A855F7]/30 text-[#E9D5FF]'
                    }`}
                  >
                    {isLoadingMoreCatalog ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                    <span>Charger plus de produits</span>
                  </button>
                )}
              </>
            )}
          </div>
        )}

        {/* ---- CONTENU ONGLET RÉSEAU (IMAGE 5 : DESIGN PRO SANS ÉTOILES NI NOMBRE DE VIDÉOS) ---- */}
        {railTab === 'reseau' && (
          <div className="flex-1 overflow-y-auto px-3 pb-24 md:pb-5 space-y-2">
            {/* Bouton principal Pour vous (design épuré sans logo étoiles) */}
            <button
              type="button"
              onClick={() => {
                setOpenedShop(null);
                setInClipTokDetailProduct(null);
                setSelectedVideoShopId(null);
              }}
              className={`w-full p-3 rounded-2xl border flex items-center gap-3 text-left transition cursor-pointer ${
                !selectedVideoShopId
                  ? 'bg-gradient-to-r from-[#7C3AED]/25 via-[#C026D3]/20 to-[#EC4899]/20 border-[#E879F9]/70 shadow-md'
                  : isLight
                  ? 'bg-white hover:bg-purple-50 border-purple-200/80'
                  : 'bg-[#161126] hover:bg-[#201836] border-[#A855F7]/20'
              }`}
            >
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#A855F7] via-[#C026D3] to-[#EC4899] text-white flex items-center justify-center shrink-0 shadow-md">
                <Play className="w-4.5 h-4.5 fill-white ml-0.5" />
              </div>
              <div className="flex-1 min-w-0">
                <div className={`text-xs sm:text-sm font-black truncate ${isLight ? 'text-slate-900' : 'text-white'}`}>
                  Pour vous
                </div>
                <div className={`text-[11px] truncate ${isLight ? 'text-slate-500' : 'text-[#C4B5FD]'}`}>
                  Recommandations &amp; produits mis en avant
                </div>
              </div>
            </button>

            <div className={`px-1 pt-2 pb-1 text-[11px] font-extrabold uppercase tracking-wider ${isLight ? 'text-slate-500' : 'text-[#9B8FB8]'}`}>
              <span>Boutiques</span>
            </div>

            {isLoadingVideoFeed && videoShops.length === 0 ? (
              <div className={`py-10 flex flex-col items-center justify-center gap-2 ${isLight ? 'text-slate-500' : 'text-[#A79BC2]'}`}>
                <Loader2 className="w-5 h-5 animate-spin text-[#C026D3]" />
                <span className="text-xs font-semibold">Chargement des boutiques vidéo...</span>
              </div>
            ) : videoShops.length === 0 ? (
              <div className={`py-10 px-4 text-center space-y-2 ${isLight ? 'text-slate-500' : 'text-[#A79BC2]'}`}>
                <Video className="w-7 h-7 mx-auto opacity-50" />
                <p className="text-xs font-semibold">
                  Aucune boutique n&apos;a encore associé de vidéo à ses produits.
                </p>
              </div>
            ) : (
              videoShops.map((shop) => {
                const isSelected = selectedVideoShopId === shop.id;
                const sSubs = Number(shop.subscriber_count || 0);
                return (
                  <div
                    key={shop.id}
                    onClick={() => {
                      setOpenedShop(null);
                      setInClipTokDetailProduct(null);
                      setSelectedVideoShopId(shop.id);
                    }}
                    className={`w-full p-2.5 rounded-2xl border flex items-center gap-3 text-left transition cursor-pointer ${
                      isSelected
                        ? isLight
                          ? 'bg-purple-100/90 border-purple-400 shadow-sm'
                          : 'bg-[#261C42] border-[#E879F9]/70 shadow-md'
                        : isLight
                        ? 'bg-white hover:bg-purple-50/70 border-purple-200/80 shadow-xs'
                        : 'bg-[#161126] hover:bg-[#201836] border-[#A855F7]/20'
                    }`}
                  >
                    <div className="relative shrink-0">
                      <div className="w-11 h-11 rounded-full p-[2px] bg-gradient-to-br from-[#A855F7] via-[#C026D3] to-[#EC4899]">
                        <div className="w-full h-full rounded-full overflow-hidden flex items-center justify-center font-black text-xs text-white bg-[#181229]">
                          {shop.shop_avatar_url ? (
                            <img src={shop.shop_avatar_url} alt={shop.shop_name} className="w-full h-full object-cover" />
                          ) : (
                            getInitials(shop.shop_name)
                          )}
                        </div>
                      </div>
                      <span className="absolute -bottom-0.5 -right-0.5 w-4.5 h-4.5 rounded-full bg-[#EA580C] border-2 border-[#161126] text-white flex items-center justify-center">
                        <Video className="w-2.5 h-2.5" />
                      </span>
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1 min-w-0">
                        <span className={`text-xs sm:text-[13px] font-extrabold truncate ${isLight ? 'text-slate-900' : 'text-white'}`}>
                          {shop.shop_name}
                        </span>
                        {Number(shop.is_verified || 0) === 1 && (
                          <BadgeCheck className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                        )}
                      </div>
                      <div className={`text-[10.5px] truncate ${isLight ? 'text-slate-500' : 'text-[#A79BC2]'}`}>
                        {sSubs.toLocaleString('fr-FR')} abonné{sSubs > 1 ? 's' : ''}
                        {shop.city ? ` • ${shop.city}` : ''}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpenedShop(null);
                        setInClipTokDetailProduct(null);
                        setRailTab('chats');
                        handleStartConversation({
                          id: shop.id,
                          name: shop.shop_name,
                          avatar: shop.shop_avatar_url || '',
                          phone: shop.shop_phone || '',
                          role: 'boutique',
                        });
                      }}
                      className={`p-2 rounded-xl transition cursor-pointer shrink-0 ${
                        isLight ? 'hover:bg-purple-100 text-purple-700' : 'hover:bg-white/10 text-[#E879F9]'
                      }`}
                      title={`Discuter avec ${shop.shop_name}`}
                    >
                      <MessageCircle className="w-4 h-4" />
                    </button>
                  </div>
                );
              })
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

        {/* Espace bas mobile pour ne pas masquer les derniers éléments derrière la barre flottante */}
        <div className="md:hidden h-2 shrink-0" />
      </section>

      {/* =================================================================== */}
      {/* LIGNE DE REDIMENSIONNEMENT GAUCHE/DROITE (STYLE WHATSAPP — IMAGE 1) */}
      {/* =================================================================== */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Redimensionner le panneau gauche"
        onMouseDown={handleStartPaneResize}
        onDoubleClick={() => {
          const def = embedded ? 380 : 410;
          setLeftPaneWidth(def);
          try {
            localStorage.setItem('cliptok_left_pane_width', String(def));
          } catch {}
        }}
        title="Glisser pour agrandir ou réduire (double-clic pour réinitialiser)"
        className={`hidden md:flex items-center justify-center w-[8px] -mx-[4px] z-30 cursor-col-resize select-none group shrink-0 transition-colors ${
          isResizingPane ? 'bg-[#C026D3]/30' : 'hover:bg-[#A855F7]/20'
        }`}
      >
        <div
          className={`w-[2px] rounded-full transition-all duration-150 ${
            isResizingPane
              ? 'h-full bg-gradient-to-b from-[#A855F7] via-[#D946EF] to-[#EC4899]'
              : isLight
              ? 'h-16 bg-purple-300/90 group-hover:h-32 group-hover:bg-purple-600'
              : 'h-16 bg-[#A855F7]/45 group-hover:h-32 group-hover:bg-[#E879F9]'
          }`}
        />
      </div>

      {/* =================================================================== */}
      {/* BARRE DE NAVIGATION BASSE FLOTTANTE MOBILE (ACTIVE SUR TOUS LES ONGLETS) */}
      {/* =================================================================== */}
      {!activeConvId && !openedShop && !inClipTokDetailProduct && !isBuyerHubOpen && !isDelmasOpen && (
        <nav
          className={`md:hidden ${
            embedded ? 'absolute' : 'fixed'
          } bottom-3 left-3 right-3 z-[100012] backdrop-blur-xl border rounded-full p-1.5 flex items-center justify-between shadow-[0_12px_32px_rgba(0,0,0,0.45)] ${
            railTab === 'reseau'
              ? 'bg-[#120D20]/90 border-[#C084FC]/35'
              : isLight
              ? 'bg-white/95 border-purple-200'
              : 'bg-[#191426]/95 border-[#A855F7]/25'
          }`}
        >
          {(
            [
              { id: 'chats', label: 'Chats', Icon: MessageCircle, badge: totalUnread },
              { id: 'boutiques', label: 'Boutiques', Icon: Store, badge: 0 },
              { id: 'produits', label: 'Catalogue', Icon: ShoppingBag, badge: 0 },
              { id: 'reseau', label: 'Réseau', Icon: Video, badge: unwatchedVideosCount },
              { id: 'profil', label: 'Profil', Icon: User, badge: 0 },
            ] as const
          ).map((nav) => {
            const Icon = nav.Icon;
            const active = railTab === nav.id;
            const darkStyle = railTab === 'reseau' || !isLight;
            const badgeText = formatNotifBadge(nav.badge);
            return (
              <button
                key={nav.id}
                type="button"
                onClick={() => {
                  setRailTab(nav.id);
                  setSearchTerm('');
                  if (nav.id === 'chats' || nav.id === 'reseau') {
                    setOpenedShop(null);
                    setInClipTokDetailProduct(null);
                    setIsBuyerHubOpen(false);
                    if (nav.id === 'reseau') setIsDelmasOpen(false);
                  }
                }}
                className={`relative flex-1 py-1.5 px-1 rounded-full flex flex-col items-center justify-center gap-0.5 transition cursor-pointer ${
                  active
                    ? darkStyle
                      ? 'bg-[#2C2343] text-[#E879F9] shadow-inner'
                      : 'bg-purple-100 text-purple-700 shadow-inner'
                    : darkStyle
                    ? 'text-[#B4A7CF] hover:text-white'
                    : 'text-slate-500 hover:text-purple-700'
                }`}
              >
                <div className="relative">
                  <Icon className="w-4 h-4" />
                  {badgeText && (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[15px] h-[15px] px-1 rounded-full bg-gradient-to-r from-[#A855F7] to-[#EC4899] text-white text-[8.5px] font-black flex items-center justify-center">
                      {badgeText}
                    </span>
                  )}
                </div>
                <span className="text-[10px] font-bold leading-none">{nav.label}</span>
              </button>
            );
          })}
        </nav>
      )}

      {/* =================================================================== */}
      {/* DESKTOP PANE 3 / MOBILE : DÉTAIL PRODUIT, VITRINE BOUTIQUE, HUB ACHATS, DELMAS IA, RÉSEAU OU CHAT */}
      {/* =================================================================== */}
      <main
        className={`${
          activeConvId ||
          openedShop ||
          inClipTokDetailProduct ||
          isBuyerHubOpen ||
          isDelmasOpen ||
          (isMobileViewport && railTab === 'reseau')
            ? 'flex'
            : 'hidden md:flex'
        } flex-1 flex-col h-full min-w-0 relative overflow-hidden`}
        style={
          isMobileViewport && (activeConvId || openedShop || inClipTokDetailProduct || isBuyerHubOpen || isDelmasOpen)
            ? {
                ...(isLight ? CLIPTOK_CHAT_WALLPAPER_LIGHT_STYLE : CLIPTOK_CHAT_WALLPAPER_STYLE),
                position: 'fixed',
                left: 0,
                right: 0,
                top:
                  (activeConvId || isDelmasOpen) && !openedShop && !inClipTokDetailProduct && !isBuyerHubOpen
                    ? 'var(--sc-vv-top, 0px)'
                    : '0px',
                height:
                  (activeConvId || isDelmasOpen) && !openedShop && !inClipTokDetailProduct && !isBuyerHubOpen
                    ? 'var(--sc-vv-h, 100dvh)'
                    : '100dvh',
                zIndex: 100010,
                transition: 'height 180ms cubic-bezier(0.22, 1, 0.36, 1), top 180ms cubic-bezier(0.22, 1, 0.36, 1)',
              }
            : isLight
            ? CLIPTOK_CHAT_WALLPAPER_LIGHT_STYLE
            : CLIPTOK_CHAT_WALLPAPER_STYLE
        }
      >
        {inClipTokDetailProduct ? (
          <ProductDetailView
            inlineRightPane
            product={inClipTokDetailProduct}
            productsList={catalogProducts.length > 0 ? catalogProducts : productsList}
            isSidebarHidden={isSidebarHidden}
            cartItemIds={effectiveCartIds}
            followedSellerIds={effectiveFollowedIds}
            isSubscribed={effectiveFollowedIds.includes(
              String(inClipTokDetailProduct.sellerId || inClipTokDetailProduct.seller_id || '')
            )}
            setIsSubscribed={() => {}}
            setFollowedSellerIds={propSetFollowedSellerIds || setInternalFollowedIds}
            shopName={me?.shopName || me?.name || ''}
            shopPhone={me?.phone || ''}
            shopAvatarUrl={myResolvedAvatar || ''}
            onClose={() => setInClipTokDetailProduct(null)}
            onSelectProduct={(next) => handleOpenProductInClipTok(next)}
            onToggleCart={(pid, title) => handleToggleCartInClipTok(pid, title)}
            onOrderProduct={(payload) => handleOrderProductInClipTok(payload)}
            onReport={() => triggerToast?.('Utilisez StudyMarket pour suivre un signalement détaillé.')}
            onVisitShop={(sh) => {
              setInClipTokDetailProduct(null);
              setIsBuyerHubOpen(false);
              setIsDelmasOpen(false);
              setOpenedShop(sh);
            }}
            onOpenClipTok={(target) => {
              setInClipTokDetailProduct(null);
              setOpenedShop(null);
              setIsBuyerHubOpen(false);
              setIsDelmasOpen(false);
              setRailTab('chats');
              handleStartConversation({
                id: target.targetUserId,
                name: target.targetName,
                avatar: target.targetAvatar,
                phone: target.targetPhone,
                role: target.targetRole || 'boutique',
                product: target.product,
              });
            }}
            triggerToast={triggerToast || (() => {})}
          />
        ) : openedShop ? (
          <ClipTokShopStorefrontPanel
            shopId={openedShop.id}
            initialShopName={openedShop.name}
            myUserId={myUserId}
            isLight={isLight}
            cartItemIds={effectiveCartIds}
            wishlistIds={wishlistIds}
            followedSellerIds={effectiveFollowedIds}
            isFavoriteShop={favoriteShopIds.includes(openedShop.id)}
            sessionSeed={cliptokFeedSeedRef.current}
            onBack={() => setOpenedShop(null)}
            onSelectProduct={handleOpenProductInClipTok}
            onOrderProduct={handleOrderProductInClipTok}
            onToggleCart={handleToggleCartInClipTok}
            onToggleFavorite={handleToggleWishlistInClipTok}
            onToggleFavoriteShop={handleToggleFavoriteShopInClipTok}
            onToggleFollow={handleToggleFollowInClipTok}
            onOpenShopVideoFeed={(sellerId) => {
              setOpenedShop(null);
              setSelectedVideoShopId(sellerId);
              setRailTab('reseau');
            }}
            onChatWithShop={(shop) => {
              setOpenedShop(null);
              setInClipTokDetailProduct(null);
              setIsBuyerHubOpen(false);
              setIsDelmasOpen(false);
              setRailTab('chats');
              handleStartConversation({
                id: shop.id,
                name: shop.name,
                avatar: shop.avatar,
                phone: shop.phone,
                role: 'boutique',
                product: shop.product,
              });
            }}
          />
        ) : isBuyerHubOpen ? (
          <ClipTokBuyerHubPanel
            initialTab={buyerHubTab}
            myUserId={myUserId}
            isLight={isLight}
            cartItemIds={effectiveCartIds}
            wishlistIds={wishlistIds}
            favoriteShopIds={favoriteShopIds}
            onBack={() => setIsBuyerHubOpen(false)}
            onSelectProduct={handleOpenProductInClipTok}
            onOrderProduct={handleOrderProductInClipTok}
            onOrderCartProducts={(items) => setInClipTokCheckoutItems(items.map(toCheckoutProductItem))}
            onToggleCart={(item, title) => handleToggleCartInClipTok(item, title)}
            onToggleWishlist={handleToggleWishlistInClipTok}
            onToggleFavoriteShop={handleToggleFavoriteShopInClipTok}
            onOpenShopStorefront={(shop) => {
              setIsBuyerHubOpen(false);
              setOpenedShop(shop);
            }}
            onChatWithSeller={(seller) => {
              setIsBuyerHubOpen(false);
              setOpenedShop(null);
              setInClipTokDetailProduct(null);
              setIsDelmasOpen(false);
              setRailTab('chats');
              handleStartConversation({
                id: seller.id,
                name: seller.name,
                avatar: seller.avatar || '',
                phone: seller.phone || '',
                role: 'boutique',
                product: seller.product,
              });
            }}
            triggerToast={triggerToast}
          />
        ) : isDelmasOpen ? (
          <ClipTokDelmasAiPanel
            myUserId={myUserId}
            userName={me?.name || 'Utilisateur'}
            isLight={isLight}
            onBack={() => setIsDelmasOpen(false)}
            onSelectProduct={handleOpenProductInClipTok}
            onOrderProduct={handleOrderProductInClipTok}
            onOpenShop={(shop) => {
              setIsDelmasOpen(false);
              setOpenedShop(shop);
            }}
            onChatWithSeller={(seller) => {
              setIsDelmasOpen(false);
              setOpenedShop(null);
              setInClipTokDetailProduct(null);
              setIsBuyerHubOpen(false);
              setRailTab('chats');
              handleStartConversation({
                id: seller.id,
                name: seller.name,
                avatar: seller.avatar || '',
                phone: seller.phone || '',
                role: 'boutique',
                product: seller.product,
              });
            }}
            onOpenCreditsRecharge={() => {
              if (!embedded) onClose();
              window.dispatchEvent(new Event('studycloud_open_ai_subscriptions'));
            }}
          />
        ) : railTab === 'reseau' && !(isMobileViewport && activeConvId) ? (
          <div className="flex-1 h-full w-full pb-[70px] md:pb-0 bg-[#07050C]">
            <ClipTokNetworkVideoFeed
              videos={networkVideos}
              videoShops={videoShops}
              selectedShopId={selectedVideoShopId}
              loading={isLoadingVideoFeed}
              hasMore={videoFeedHasMore}
              loadingMore={isLoadingMoreVideoFeed}
              isLight={isLight}
              myUserId={myUserId}
              followedSellerIds={effectiveFollowedIds}
              onSelectShopFilter={(sid) => setSelectedVideoShopId(sid)}
              onLoadMore={loadMoreNetworkVideos}
              onOpenShopStorefront={(sh) => setOpenedShop(sh)}
              onSelectProduct={handleOpenProductInClipTok}
              onOrderProduct={handleOrderProductInClipTok}
              onToggleFollow={handleToggleFollowInClipTok}
              onMarkVideoWatched={handleMarkVideoWatched}
              triggerToast={triggerToast}
              onChatWithShop={(shop) => {
                setOpenedShop(null);
                setInClipTokDetailProduct(null);
                setRailTab('chats');
                handleStartConversation({
                  id: shop.id,
                  name: shop.name,
                  avatar: shop.avatar,
                  phone: shop.phone,
                  role: 'boutique',
                  product: shop.product,
                });
              }}
            />
          </div>
        ) : activeConversation ? (
          <>
            {/* En-tête de la discussion active (ou Barre d'actions Multi-Sélection identique Image 3) */}
            {selectedMsgIds.length > 0 ? (
              <header
                className={`px-3 sm:px-5 pt-[max(0.75rem,env(safe-area-inset-top))] md:pt-3 pb-3 backdrop-blur-md border-b flex items-center justify-between gap-2 z-30 shrink-0 relative ${
                  isLight ? 'bg-purple-50/95 border-purple-200 text-slate-900' : 'bg-[#1D1533]/98 border-[#C084FC]/35 text-white'
                }`}
              >
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedMsgIds([]);
                      setShowMultiActionMenu(false);
                    }}
                    className={`p-2 -ml-1 rounded-xl cursor-pointer ${
                      isLight ? 'hover:bg-purple-100 text-purple-700' : 'hover:bg-white/10 text-white'
                    }`}
                    title="Annuler la sélection"
                  >
                    <ArrowLeft className="w-5 h-5" />
                  </button>
                  <span className="text-base font-black tabular-nums">{selectedMsgIds.length}</span>
                </div>

                <div className="flex items-center gap-1">
                  {selectedMessagesList.length === 1 && (
                    <button
                      type="button"
                      onClick={() => handleStartReply(selectedMessagesList[0])}
                      className={`p-2 rounded-xl cursor-pointer transition ${
                        isLight ? 'hover:bg-purple-100 text-purple-700' : 'hover:bg-white/10 text-white'
                      }`}
                      title="Répondre"
                    >
                      <Reply className="w-4 h-4" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={async () => {
                      for (const m of selectedMessagesList) {
                        await handleTogglePinMessage(m);
                      }
                      setSelectedMsgIds([]);
                    }}
                    className={`p-2 rounded-xl cursor-pointer transition ${
                      isLight ? 'hover:bg-purple-100 text-purple-700' : 'hover:bg-white/10 text-white'
                    }`}
                    title="Épingler"
                  >
                    <Pin className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setDeleteModalMessages(selectedMessagesList)}
                    className={`p-2 rounded-xl cursor-pointer transition ${
                      isLight ? 'hover:bg-rose-100 text-rose-600' : 'hover:bg-rose-500/20 text-rose-300'
                    }`}
                    title="Supprimer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setShareModalMessages(selectedMessagesList)}
                    className={`p-2 rounded-xl cursor-pointer transition ${
                      isLight ? 'hover:bg-purple-100 text-purple-700' : 'hover:bg-white/10 text-white'
                    }`}
                    title="Partager / Transférer"
                  >
                    <Share2 className="w-4 h-4" />
                  </button>

                  {/* Menu 3 points en haut pour appliquer les options à tous les éléments cochés */}
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setShowMultiActionMenu((prev) => !prev)}
                      className={`p-2 rounded-xl cursor-pointer transition ${
                        isLight ? 'hover:bg-purple-100 text-purple-700' : 'hover:bg-white/10 text-white'
                      }`}
                      title="Plus d'actions sur la sélection"
                    >
                      <MoreVertical className="w-4 h-4" />
                    </button>

                    {showMultiActionMenu && (
                      <div
                        className={`absolute right-0 top-full mt-2 w-52 rounded-2xl border shadow-2xl py-1.5 z-[100080] ${
                          isLight ? 'bg-white border-purple-200 text-slate-900' : 'bg-[#181229] border-[#A855F7]/35 text-white'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={async () => {
                            setShowMultiActionMenu(false);
                            for (const m of selectedMessagesList) await handleTogglePinMessage(m);
                            setSelectedMsgIds([]);
                          }}
                          className={`w-full px-3.5 py-2.5 flex items-center gap-2.5 text-xs font-bold cursor-pointer ${
                            isLight ? 'hover:bg-purple-50' : 'hover:bg-white/10'
                          }`}
                        >
                          <Pin className="w-4 h-4 text-amber-400" />
                          <span>Épingler la sélection</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setShowMultiActionMenu(false);
                            setShareModalMessages(selectedMessagesList);
                          }}
                          className={`w-full px-3.5 py-2.5 flex items-center gap-2.5 text-xs font-bold cursor-pointer ${
                            isLight ? 'hover:bg-purple-50' : 'hover:bg-white/10'
                          }`}
                        >
                          <Share2 className="w-4 h-4 text-sky-400" />
                          <span>Partager / Transférer</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setShowMultiActionMenu(false);
                            setDeleteModalMessages(selectedMessagesList);
                          }}
                          className={`w-full px-3.5 py-2.5 flex items-center gap-2.5 text-xs font-bold text-rose-400 cursor-pointer ${
                            isLight ? 'hover:bg-rose-50 text-rose-600' : 'hover:bg-rose-500/15'
                          }`}
                        >
                          <Trash2 className="w-4 h-4" />
                          <span>Supprimer ({selectedMsgIds.length})</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </header>
            ) : (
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
                    {activeConversation.peerOnline && (
                      <span
                        className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-[#22C55E] border-2 ${
                          isLight ? 'border-white' : 'border-[#130E20]'
                        }`}
                      />
                    )}
                  </div>

                  <div className="min-w-0">
                    <h2 className={`text-sm sm:text-[15px] font-extrabold truncate ${isLight ? 'text-slate-900' : 'text-white'}`}>
                      {activeConversation.peerName}
                    </h2>
                    <p className={`text-[11px] font-semibold truncate ${isLight ? 'text-slate-500' : 'text-[#B4A7CF]'}`}>
                      {activeConversation.isSelf
                        ? 'Envoyez-vous un message ou une note'
                        : activeConversation.peerOnline
                        ? `En ligne${activeConversation.peerPhone ? ` • ${activeConversation.peerPhone}` : ''}`
                        : activeConversation.peerPhone
                        ? `${activeConversation.peerRole === 'boutique' ? 'Boutique' : 'Client'} • ${activeConversation.peerPhone}`
                        : activeConversation.peerRole === 'boutique'
                        ? 'Boutique StudyMarket'
                        : 'Client StudyCloud'}
                    </p>
                  </div>

                  {/* Bouton "Voir la boutique" en haut de la discussion dès que le contact possède une boutique (Image 1 zone verte) */}
                  {(activeConversation.peerRole === 'boutique' || (activeConversation.isSelf && me?.isShop)) && (
                    <button
                      type="button"
                      onClick={() => {
                        setInClipTokDetailProduct(null);
                        setIsBuyerHubOpen(false);
                        setIsDelmasOpen(false);
                        setOpenedShop({
                          id: activeConversation.isSelf ? myUserId : activeConversation.peerId,
                          name: activeConversation.isSelf
                            ? me?.shopName || me?.name || 'Ma boutique'
                            : activeConversation.peerName.replace(/\s*\(vous\)\s*$/i, ''),
                        });
                      }}
                      className={`ml-1 px-2.5 sm:px-3 py-1.5 rounded-xl border text-[11px] font-extrabold flex items-center gap-1.5 transition cursor-pointer shrink-0 active:scale-95 shadow-xs ${
                        isLight
                          ? 'bg-orange-50 hover:bg-orange-100 border-orange-300 text-orange-700'
                          : 'bg-gradient-to-r from-[#EA580C]/25 to-[#F97316]/20 hover:from-[#EA580C]/35 hover:to-[#F97316]/30 border-orange-400/45 text-orange-200'
                      }`}
                      title="Ouvrir la vitrine de cette boutique directement dans ClipTok"
                    >
                      <Store className="w-3.5 h-3.5 shrink-0" />
                      <span className="hidden xs:inline sm:inline">Voir la boutique</span>
                    </button>
                  )}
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
            )}

            {/* Bandeau Message Épinglé (style haut de l'Image 3) */}
            {latestPinnedMessage && (
              <div
                onClick={() => {
                  const el = document.getElementById(`ct-msg-${latestPinnedMessage.id}`);
                  el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                }}
                className={`px-3.5 py-2 border-b flex items-center justify-between gap-2.5 z-10 shrink-0 cursor-pointer transition ${
                  isLight
                    ? 'bg-purple-50/90 hover:bg-purple-100/80 border-purple-200 text-slate-800'
                    : 'bg-[#19132B]/95 hover:bg-[#21193A] border-[#A855F7]/25 text-[#E9D5FF]'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-1 h-5 rounded-full bg-gradient-to-b from-[#A855F7] to-[#EC4899] shrink-0" />
                  <Pin className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span className="text-xs font-semibold truncate">
                    {getDisplayText(latestPinnedMessage) ||
                      latestPinnedMessage.attachment_name ||
                      (latestPinnedMessage.message_type === 'voice' ? '🎤 Message vocal' : 'Message épinglé')}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleTogglePinMessage(latestPinnedMessage);
                  }}
                  className="p-1 rounded-full opacity-70 hover:opacity-100 cursor-pointer shrink-0"
                  title="Désépingler"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Recherche dans la conversation */}
            {showInChatSearch && (
              <div
                className={`px-4 py-2 border-b flex items-center gap-2 z-10 shrink-0 ${
                  isLight ? 'bg-white border-purple-200 text-slate-900' : 'bg-[#161126] border-[#A855F7]/20 text-white'
                }`}
              >
                <Search className="w-4 h-4 text-[#C084FC]" />
                <input
                  type="text"
                  value={inChatSearch}
                  onChange={(e) => setInChatSearch(e.target.value)}
                  placeholder="Rechercher un message dans cette discussion..."
                  className="flex-1 bg-transparent text-xs outline-none"
                  autoFocus
                />
                {inChatSearch && (
                  <button
                    type="button"
                    onClick={() => setInChatSearch('')}
                    className="opacity-70 hover:opacity-100 cursor-pointer"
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
                if (showMultiActionMenu) setShowMultiActionMenu(false);
              }}
            >
              {isLoadingMsgs && visibleMessages.length === 0 ? (
                <div className={`h-full flex items-center justify-center gap-2 ${isLight ? 'text-slate-600' : 'text-[#A79BC2]'}`}>
                  <Loader2 className="w-5 h-5 animate-spin text-[#C026D3]" />
                  <span className="text-xs font-semibold">Chargement des messages...</span>
                </div>
              ) : visibleMessages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center max-w-sm mx-auto space-y-3.5 py-10 px-4">
                  <div
                    className={`w-16 h-16 rounded-3xl flex items-center justify-center shadow-lg ${
                      isLight
                        ? 'bg-gradient-to-br from-[#7C3AED] via-[#C026D3] to-[#EC4899] text-white shadow-purple-500/25'
                        : 'bg-gradient-to-br from-[#A855F7]/30 via-[#C026D3]/25 to-[#EC4899]/30 border border-[#C084FC]/50 text-[#F5D0FE]'
                    }`}
                  >
                    <MessageCircle className="w-8 h-8" />
                  </div>
                  <div
                    className={`space-y-1.5 px-4 py-3 rounded-2xl border ${
                      isLight
                        ? 'bg-white/90 border-purple-200/80 shadow-sm'
                        : 'bg-[#140F22]/75 border-[#A855F7]/20'
                    }`}
                  >
                    <h3 className={`text-sm font-black ${isLight ? 'text-slate-900' : 'text-white'}`}>
                      Démarrez la discussion avec {activeConversation.peerName}
                    </h3>
                    <p className={`text-xs leading-relaxed font-medium ${isLight ? 'text-slate-600' : 'text-[#C4B5FD]'}`}>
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
                  const isSelected = selectedMsgIds.includes(msg.id);
                  const isMultiMode = selectedMsgIds.length > 0;
                  const isDeleted = Number(msg.deleted_for_all || 0) === 1;
                  const displayBody = getDisplayText(msg);
                  const isDownloadedByMe = isMine || Boolean(msg.downloaded_by_me) || Number(msg.downloaded_by_receiver || 0) === 1;
                  const effectiveMediaKey = msg.media_key || activeConversation?.encryptionKey || '';

                  // Parser la réponse citée éventuelle
                  let quoted: ClipTokReplySnapshot | null = null;
                  if (msg.reply_to_json) {
                    try {
                      quoted = JSON.parse(msg.reply_to_json);
                    } catch {}
                  }

                  // Parser les réactions emojis
                  const reactionCounts = new Map<string, number>();
                  if (msg.reactions_json && msg.reactions_json !== '{}') {
                    try {
                      const rMap = JSON.parse(msg.reactions_json);
                      if (rMap && typeof rMap === 'object') {
                        Object.values(rMap).forEach((em: any) => {
                          if (typeof em === 'string' && em) {
                            reactionCounts.set(em, (reactionCounts.get(em) || 0) + 1);
                          }
                        });
                      }
                    } catch {}
                  }

                  const isBeingSwiped = swipingMsgId === msg.id;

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

                      <div
                        id={`ct-msg-${msg.id}`}
                        onClick={() => {
                          if (isMultiMode) {
                            setSelectedMsgIds((prev) =>
                              prev.includes(msg.id) ? prev.filter((x) => x !== msg.id) : [...prev, msg.id]
                            );
                          }
                        }}
                        className={`group/msg relative flex items-center gap-2 rounded-2xl transition-colors ${
                          isMine ? 'justify-end' : 'justify-start'
                        } ${
                          isSelected
                            ? isLight
                              ? 'bg-purple-200/60 px-2 py-1 -mx-2'
                              : 'bg-[#A855F7]/20 px-2 py-1 -mx-2'
                            : ''
                        }`}
                      >
                        {/* Case à cocher en mode Multi-Sélection */}
                        {isMultiMode && (
                          <span
                            className={`w-5 h-5 rounded-md border-2 flex items-center justify-center shrink-0 cursor-pointer transition ${
                              isSelected
                                ? 'bg-gradient-to-br from-[#A855F7] to-[#EC4899] border-[#E879F9] text-white'
                                : isLight
                                ? 'border-slate-300 bg-white'
                                : 'border-[#8B7FA8] bg-transparent'
                            }`}
                          >
                            {isSelected && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                          </span>
                        )}

                        {/* Bouton 3 points Ordinateur (apparaît proprement au survol à gauche des messages envoyés) */}
                        {!isMultiMode && isMine && !msg._optimistic && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              const bubbleEl = e.currentTarget.parentElement?.querySelector('[data-msg-bubble]') as HTMLElement | null;
                              openContextMenuForMessage(msg, bubbleEl || e.currentTarget);
                            }}
                            className={`hidden md:flex w-7 h-7 rounded-full items-center justify-center opacity-0 group-hover/msg:opacity-100 transition cursor-pointer shrink-0 ${
                              isLight
                                ? 'bg-white/90 hover:bg-purple-100 text-slate-600 shadow-sm'
                                : 'bg-[#1D1631]/90 hover:bg-[#2A2044] text-[#C4B5FD]'
                            }`}
                            title="Options du message"
                          >
                            <MoreVertical className="w-4 h-4" />
                          </button>
                        )}

                        {/* Conteneur bulle glissable vers la gauche pour répondre */}
                        <div className="relative max-w-[85%] sm:max-w-[70%] flex flex-col">
                          {/* Flèche Répondre émergente pendant le glissement vers la gauche */}
                          {isBeingSwiped && swipeOffsetX < -16 && (
                            <span
                              className="absolute right-[-34px] top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-gradient-to-br from-[#A855F7] to-[#EC4899] text-white flex items-center justify-center shadow-md pointer-events-none"
                              style={{ opacity: Math.min(1, Math.abs(swipeOffsetX) / 48) }}
                            >
                              <Reply className="w-3.5 h-3.5" />
                            </span>
                          )}

                          <div
                            data-msg-bubble="true"
                            onPointerDown={(e) => handleBubblePointerDown(msg, e)}
                            onPointerMove={(e) => handleBubblePointerMove(msg, e)}
                            onPointerUp={() => handleBubblePointerUp(msg)}
                            onPointerCancel={() => handleBubblePointerUp(msg)}
                            style={
                              isBeingSwiped
                                ? { transform: `translateX(${swipeOffsetX}px)`, transition: 'none' }
                                : { transform: 'translateX(0px)', transition: 'transform 180ms ease-out' }
                            }
                            className={`rounded-2xl px-3.5 py-2.5 shadow-md space-y-1.5 select-none sm:select-text ${
                              isMine
                                ? 'bg-gradient-to-br from-[#9333EA] via-[#A855F7] to-[#C026D3] text-white rounded-br-sm'
                                : isLight
                                ? 'bg-white border border-purple-200/80 text-slate-900 rounded-bl-sm'
                                : 'bg-[#1B152C] border border-[#A855F7]/25 text-[#F5F3FF] rounded-bl-sm'
                            }`}
                          >
                            {/* Indication Transféré */}
                            {Boolean(msg.forwarded_from_id) && !isDeleted && (
                              <div className={`text-[10px] italic font-semibold flex items-center gap-1 opacity-75`}>
                                <Share2 className="w-3 h-3" />
                                <span>Transféré</span>
                              </div>
                            )}

                            {/* Bloc Réponse citée */}
                            {quoted && !isDeleted && (
                              <div
                                onClick={(e) => {
                                  e.stopPropagation();
                                  document.getElementById(`ct-msg-${quoted?.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                                }}
                                className={`px-2.5 py-1.5 rounded-xl border-l-[3px] cursor-pointer text-[11px] leading-snug ${
                                  isMine
                                    ? 'bg-black/20 border-white/80 text-white/90'
                                    : isLight
                                    ? 'bg-purple-50 border-purple-500 text-slate-700'
                                    : 'bg-black/30 border-[#E879F9] text-[#DDD6FE]'
                                }`}
                              >
                                <div className="font-extrabold text-[10.5px] truncate">{quoted.sender_name}</div>
                                <div className="opacity-85 line-clamp-2">{quoted.body}</div>
                              </div>
                            )}

                            {isDeleted ? (
                              <div className="flex items-center gap-1.5 text-xs italic opacity-75 py-0.5">
                                <Ban className="w-3.5 h-3.5 shrink-0" />
                                <span>Ce message a été supprimé</span>
                              </div>
                            ) : (
                              <>
                                {/* Carte produit envoyée : grande photo produit en haut + titre & prix en bas + message utilisateur en dessous */}
                                {msg.product_title && (
                                  <div
                                    onClick={(e) => {
                                      if (!msg.product_id) return;
                                      e.stopPropagation();
                                      const matched = [...catalogProducts, ...productsList].find(
                                        (p) => p.id === msg.product_id
                                      );
                                      handleOpenProductInClipTok(
                                        matched ||
                                          ({
                                            id: msg.product_id,
                                            title: msg.product_title,
                                            price: msg.product_price || '0 FCFA',
                                            imageUrl: msg.product_image || '',
                                            imageUrls: msg.product_image ? [msg.product_image] : [],
                                            sellerId: activeConversation?.peerId || '',
                                            sellerName: activeConversation?.peerName || 'Boutique',
                                            description: '',
                                            category: '',
                                            date: '',
                                          } as MarketplaceProductItem)
                                      );
                                    }}
                                    className={`overflow-hidden rounded-2xl border mb-1.5 ${
                                      isMine
                                        ? 'bg-black/20 border-white/20'
                                        : isLight
                                        ? 'bg-slate-50 border-purple-200/80'
                                        : 'bg-[#1D1631] border-[#A855F7]/30'
                                    } ${msg.product_id ? 'cursor-pointer hover:brightness-105 transition' : ''}`}
                                  >
                                    {msg.product_image ? (
                                      <div className="w-full max-w-[270px] bg-white/95 flex items-center justify-center overflow-hidden">
                                        <img
                                          src={msg.product_image}
                                          alt={msg.product_title}
                                          className="w-full max-h-52 object-contain p-2"
                                        />
                                      </div>
                                    ) : (
                                      <div className="w-full h-24 bg-gradient-to-br from-[#7C3AED]/30 to-[#EC4899]/25 flex items-center justify-center">
                                        <ShoppingBag className="w-8 h-8 text-[#F0ABFC]" />
                                      </div>
                                    )}
                                    <div className="px-3 py-2 space-y-0.5">
                                      <div
                                        className={`text-xs font-extrabold leading-snug line-clamp-2 ${
                                          isMine || !isLight ? 'text-white' : 'text-slate-900'
                                        }`}
                                      >
                                        {msg.product_title}
                                      </div>
                                      {msg.product_price && (
                                        <div
                                          className={`text-xs font-black ${
                                            isMine ? 'text-amber-200' : isLight ? 'text-[#9333EA]' : 'text-[#F0ABFC]'
                                          }`}
                                        >
                                          {msg.product_price}
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                )}

                                {/* Message vocal chiffré en arrière-plan (AUCUN cadenas, auto < 2min, flèche ↓ >= 2min) */}
                                {msg.message_type === 'voice' && (msg.attachment_url || msg._localObjectUrl) && (
                                  <ClipTokVoicePlayer
                                    messageId={msg.id}
                                    attachmentUrl={msg.attachment_url || ''}
                                    attachmentMime={msg.attachment_mime}
                                    fileSize={msg.attachment_size}
                                    durationSec={msg.audio_duration_sec}
                                    waveformJson={msg.audio_waveform}
                                    localObjectUrl={msg._localObjectUrl}
                                    isEncrypted={Number(msg.is_encrypted || 0) === 1}
                                    encryptionIv={msg.encryption_iv}
                                    encryptionKey={effectiveMediaKey}
                                    isMine={isMine}
                                    isDownloadedByMe={isDownloadedByMe}
                                    isLight={isLight}
                                    onClaimDownload={handleClaimDownload}
                                  />
                                )}

                                {/* Fichier (PDF, Word, Excel, PPT, TXT), Vidéo <= 60s ou Image chiffrée (Style exact Image 1) */}
                                {(msg.message_type === 'video' ||
                                  msg.message_type === 'document' ||
                                  msg.message_type === 'image') &&
                                  (msg.attachment_url || msg.image_url || msg._localObjectUrl) && (
                                    <ClipTokAttachmentCard
                                      messageId={msg.id}
                                      kind={
                                        msg.message_type === 'video'
                                          ? 'video'
                                          : msg.message_type === 'document'
                                          ? 'document'
                                          : 'image'
                                      }
                                      url={msg.attachment_url || msg.image_url || ''}
                                      fileName={
                                        msg.attachment_name ||
                                        (msg.message_type === 'video'
                                          ? 'video.mp4'
                                          : msg.message_type === 'image'
                                          ? 'photo.jpg'
                                          : 'document')
                                      }
                                      fileMime={msg.attachment_mime}
                                      fileSize={msg.attachment_size}
                                      durationSec={msg.audio_duration_sec}
                                      pageCount={msg.page_count}
                                      previewDataUrl={msg.preview_data_url}
                                      localObjectUrl={msg._localObjectUrl}
                                      isEncrypted={Number(msg.is_encrypted || 0) === 1}
                                      encryptionIv={msg.encryption_iv}
                                      encryptionKey={effectiveMediaKey}
                                      isMine={isMine}
                                      isDownloadedByMe={isDownloadedByMe}
                                      isUploading={Boolean(msg._optimistic)}
                                      uploadProgress={msg._uploadProgress || 0}
                                      isLight={isLight}
                                      onClaimDownload={handleClaimDownload}
                                      onZoomImage={(u) => setZoomedImageUrl(u)}
                                      onNotify={triggerToast}
                                    />
                                  )}

                                {/* Texte déchiffré silencieusement */}
                                {displayBody && (
                                  <p className="text-[13px] leading-relaxed whitespace-pre-wrap break-words font-medium">
                                    {displayBody}
                                  </p>
                                )}
                              </>
                            )}

                            {/* Heure + Épingle éventuelle + Roue d'envoi / 1 trait / 2 traits / 3 traits BLEUS */}
                            <div className="flex items-center justify-end gap-1 pt-0.5 text-[10px] opacity-85">
                              {Number(msg.is_pinned || 0) === 1 && !isDeleted && (
                                <Pin className="w-2.5 h-2.5 text-amber-300" />
                              )}
                              <span>{formatShortTime(msg.created_at)}</span>
                              {isMine && !isDeleted && (
                                <ClipTokStatusTicks
                                  isSending={Boolean(msg._optimistic)}
                                  isDelivered={Number(msg.is_delivered || 0) === 1}
                                  isRead={Number(msg.is_read || 0) === 1}
                                />
                              )}
                            </div>
                          </div>

                          {/* Badges de réactions emojis sous la bulle */}
                          {reactionCounts.size > 0 && !isDeleted && (
                            <div className={`flex items-center gap-1 -mt-1.5 z-10 ${isMine ? 'justify-end pr-2' : 'justify-start pl-2'}`}>
                              {Array.from(reactionCounts.entries()).map(([em, count]) => (
                                <button
                                  key={em}
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleReactMessage(msg, em);
                                  }}
                                  className={`px-1.5 py-0.5 rounded-full text-[11px] font-bold border shadow-sm flex items-center gap-0.5 cursor-pointer transition hover:scale-105 ${
                                    isLight
                                      ? 'bg-white border-purple-200 text-slate-800'
                                      : 'bg-[#1D1631] border-[#A855F7]/40 text-white'
                                  }`}
                                >
                                  <span>{em}</span>
                                  {count > 1 && <span className="text-[9.5px] opacity-80">{count}</span>}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* Bouton 3 points Ordinateur (apparaît au survol à droite des messages reçus) */}
                        {!isMultiMode && !isMine && !msg._optimistic && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              const bubbleEl = e.currentTarget.parentElement?.querySelector('[data-msg-bubble]') as HTMLElement | null;
                              openContextMenuForMessage(msg, bubbleEl || e.currentTarget);
                            }}
                            className={`hidden md:flex w-7 h-7 rounded-full items-center justify-center opacity-0 group-hover/msg:opacity-100 transition cursor-pointer shrink-0 ${
                              isLight
                                ? 'bg-white/90 hover:bg-purple-100 text-slate-600 shadow-sm'
                                : 'bg-[#1D1631]/90 hover:bg-[#2A2044] text-[#C4B5FD]'
                            }`}
                            title="Options du message"
                          >
                            <MoreVertical className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </React.Fragment>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Zone de saisie + Enregistreur vocal violet + Pièces jointes sécurisées */}
            <div data-kb-self-managed="true" className="shrink-0 z-20 relative">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.ods,.odp,.txt,.csv,.rtf,.md"
                onChange={handlePickSafeFile}
                className="hidden"
              />
              <input
                ref={cameraInputRef}
                type="file"
                multiple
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

              {/* Bandeau Réponse citée active (au-dessus du champ de saisie) */}
              {voiceMode === 'idle' && replyTarget && (
                <div
                  className={`px-3 sm:px-4 py-2 border-t flex items-center justify-between gap-2 ${
                    isLight ? 'bg-purple-50/95 border-purple-200' : 'bg-[#171128]/95 border-[#A855F7]/25'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0 border-l-[3px] border-[#C026D3] pl-2.5">
                    <Reply className="w-4 h-4 text-[#C026D3] shrink-0" />
                    <div className="min-w-0 text-xs">
                      <div className={`font-extrabold truncate ${isLight ? 'text-purple-800' : 'text-[#F0ABFC]'}`}>
                        Réponse à {replyTarget.sender_name}
                      </div>
                      <div className={`truncate ${isLight ? 'text-slate-600' : 'text-[#C4B5FD]'}`}>
                        {replyTarget.body}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReplyTarget(null)}
                    className={`p-1 rounded-full cursor-pointer shrink-0 ${
                      isLight ? 'hover:bg-purple-200 text-slate-600' : 'hover:bg-white/10 text-[#A79BC2]'
                    }`}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Barre Réponses rapides vendeur */}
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
                    <div
                      className={`relative inline-flex items-center gap-2.5 p-2 pr-8 rounded-2xl border shadow-sm max-w-full ${
                        isLight
                          ? 'bg-white border-purple-200/90 text-slate-900'
                          : 'bg-[#1F1735] border-[#C084FC]/40 text-white'
                      }`}
                    >
                      <div
                        className={`w-12 h-12 rounded-xl overflow-hidden flex items-center justify-center shrink-0 border ${
                          isLight ? 'bg-slate-50 border-purple-100' : 'bg-white/95 border-white/15'
                        }`}
                      >
                        {attachedProduct.imageUrls?.[0] || attachedProduct.imageUrl ? (
                          <img
                            src={attachedProduct.imageUrls?.[0] || attachedProduct.imageUrl}
                            alt={attachedProduct.title}
                            className="w-full h-full object-contain p-0.5"
                          />
                        ) : (
                          <ShoppingBag className="w-5 h-5 text-[#C026D3]" />
                        )}
                      </div>
                      <div className="min-w-0 leading-tight space-y-0.5">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-[#C026D3] dark:text-[#E879F9]">
                          Produit sélectionné
                        </div>
                        <div className="text-xs font-extrabold max-w-[195px] sm:max-w-[260px] truncate">
                          {attachedProduct.title}
                        </div>
                        <div className={`text-xs font-black ${isLight ? 'text-[#7C3AED]' : 'text-[#F0ABFC]'}`}>
                          {attachedProduct.price}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setAttachedProduct(null)}
                        className={`absolute top-1.5 right-1.5 w-5 h-5 rounded-full flex items-center justify-center cursor-pointer transition ${
                          isLight
                            ? 'bg-slate-200/90 hover:bg-rose-500 text-slate-700 hover:text-white'
                            : 'bg-black/60 hover:bg-rose-600 text-white'
                        }`}
                        title="Retirer ce produit"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* ---- ENREGISTREUR VOCAL VIOLET + PRÉ-ÉCOUTE AVANT ENVOI ---- */}
              {voiceMode !== 'idle' ? (
                <ClipTokVoiceRecorderBar
                  mode={voiceMode}
                  isPaused={isVoicePaused}
                  elapsedSec={voiceElapsedSec}
                  waveformBars={voiceWaveform}
                  previewAudioUrl={voicePreviewUrl}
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
                  {/* ---- BARRE DE SAISIE ORDINATEUR (BOUTON ENVOYER NE TOURNE JAMAIS) ---- */}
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
                        onClick={() => {
                          setShowEmojiPicker(false);
                          setIsCameraModalOpen(true);
                        }}
                        className={`p-1.5 rounded-full transition cursor-pointer shrink-0 ${
                          isLight
                            ? 'text-slate-500 hover:text-purple-700 hover:bg-purple-50'
                            : 'text-[#C8C0DA] hover:text-white hover:bg-white/10'
                        }`}
                        title="Caméra ou Galerie"
                      >
                        <Camera className="w-5 h-5" />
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
                          className="w-9 h-9 rounded-full bg-gradient-to-br from-[#A855F7] via-[#C026D3] to-[#EC4899] hover:brightness-110 text-white flex items-center justify-center shrink-0 shadow-md active:scale-95 transition cursor-pointer"
                          title="Envoyer"
                        >
                          <Send className="w-4 h-4" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={handleMicClick}
                          className={`p-1.5 rounded-full transition cursor-pointer shrink-0 ${
                            isLight
                              ? 'text-slate-600 hover:text-purple-700 hover:bg-purple-50'
                              : 'text-[#C8C0DA] hover:text-white hover:bg-white/10'
                          }`}
                          title="Enregistrer un message vocal"
                        >
                          <Mic className="w-5 h-5" />
                        </button>
                      )}
                    </div>
                  </form>

                  {/* ---- BARRE DE SAISIE TÉLÉPHONE (MICRO 100 % RÉACTIF + BOUTON ENVOYER SANS ROUE) ---- */}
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
                            setIsCameraModalOpen(true);
                          }}
                          className={`p-1.5 rounded-full transition cursor-pointer shrink-0 ${
                            isLight ? 'text-slate-500 active:text-purple-700' : 'text-[#A79BC2] active:text-white'
                          }`}
                          title="Prendre une photo ou choisir dans la galerie"
                        >
                          <Camera className="w-[21px] h-[21px]" />
                        </button>
                      )}
                    </div>

                    {hasDraftContent ? (
                      <button
                        type="submit"
                        className="w-[46px] h-[46px] rounded-full bg-gradient-to-br from-[#A855F7] via-[#C026D3] to-[#EC4899] hover:brightness-110 text-white flex items-center justify-center shrink-0 shadow-[0_6px_20px_-4px_rgba(192,38,211,0.75)] active:scale-95 transition cursor-pointer"
                        title="Envoyer"
                      >
                        <Send className="w-5 h-5" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleMicClick}
                        onTouchStart={handleMicTouchStart}
                        onTouchEnd={handleMicTouchEnd}
                        onTouchCancel={handleMicTouchEnd}
                        className="w-[46px] h-[46px] rounded-full bg-gradient-to-br from-[#A855F7] via-[#C026D3] to-[#EC4899] hover:brightness-110 text-white flex items-center justify-center shrink-0 shadow-[0_6px_20px_-4px_rgba(192,38,211,0.75)] active:scale-95 transition cursor-pointer"
                        title="Appuyer ou maintenir pour enregistrer un vocal"
                      >
                        <Mic className="w-5 h-5" />
                      </button>
                    )}
                  </form>
                </>
              )}
            </div>

            {/* Caméra intégrée ClipTok (Photo / Vidéo <= 60s + accès direct Galerie sans jamais quitter la discussion) */}
            <ClipTokCameraModal
              isOpen={isCameraModalOpen}
              onClose={() => setIsCameraModalOpen(false)}
              onCaptureFile={(file) => {
                setIsCameraModalOpen(false);
                stageIncomingFiles([file]);
              }}
              onOpenGallery={() => {
                window.setTimeout(() => fileInputRef.current?.click(), 80);
              }}
            />

            {/* Page intermédiaire ClipTok Business : aperçu multi-fichiers + légende indépendante par fichier */}
            {stagedFiles.length > 0 && (
              <ClipTokAttachmentComposerModal
                files={stagedFiles}
                recipientName={activeConversation.peerName}
                isLight={isLight}
                isMobileViewport={isMobileViewport}
                onUpdateCaption={handleUpdateStagedCaption}
                onRemoveFile={handleRemoveStagedFile}
                onAddMoreFiles={() => fileInputRef.current?.click()}
                onCancel={handleCancelStagedFiles}
                onSendAll={handleSendAllStagedFiles}
              />
            )}
          </>
        ) : activeConvId ? (
          /* Reprise transparente d'une discussion active pendant le chargement (corrige l'écran d'accueil sur téléphone) */
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center gap-3">
            <Loader2 className="w-7 h-7 animate-spin text-[#C026D3]" />
            <p className={`text-xs font-bold ${isLight ? 'text-slate-600' : 'text-[#C4B5FD]'}`}>
              Ouverture de la discussion…
            </p>
            {!isLoadingConvs && (
              <button
                type="button"
                onClick={() => setActiveConvId(null)}
                className="mt-1 px-4 py-2 rounded-xl bg-gradient-to-r from-[#9333EA] to-[#EC4899] text-white text-xs font-extrabold cursor-pointer"
              >
                Retour aux discussions
              </button>
            )}
          </div>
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

      {/* =================================================================== */}
      {/* MENU CONTEXTUEL INTELLIGENT + PARTAGE STUDYCLOUD + SUPPRESSION      */}
      {/* =================================================================== */}
      <ClipTokSmartContextMenu
        menu={contextMenu}
        isLight={cliptokTheme === 'light'}
        onClose={() => setContextMenu(null)}
        onReact={handleReactMessage}
        onReply={handleStartReply}
        onTogglePin={handleTogglePinMessage}
        onStartMultiSelect={(msg) => setSelectedMsgIds([msg.id])}
        onOpenShareChoice={(msgs) => setShareModalMessages(msgs)}
        onOpenDeleteModal={(msgs) => setDeleteModalMessages(msgs)}
        onCopyText={(msg) => {
          const text = getDisplayText(msg);
          if (text && navigator.clipboard) {
            navigator.clipboard.writeText(text).catch(() => {});
            if (triggerToast) triggerToast('Texte copié !');
          }
        }}
      />

      <ClipTokShareForwardModal
        messages={shareModalMessages}
        contacts={allForwardContacts}
        isLight={cliptokTheme === 'light'}
        onClose={() => setShareModalMessages([])}
        onForwardToStudyCloud={handleForwardToStudyCloud}
        onShareExternalApps={handleShareExternalApps}
      />

      <ClipTokDeleteModal
        messages={deleteModalMessages}
        myUserId={myUserId}
        isLight={cliptokTheme === 'light'}
        onClose={() => setDeleteModalMessages([])}
        onDelete={handleDeleteMessages}
      />

      {/* =================================================================== */}
      {/* PAGE DE COMMANDE STUDYMARKET OUVERTE DIRECTEMENT DANS CLIPTOK       */}
      {/* =================================================================== */}
      <MarketplaceCheckoutModal
        open={Boolean(inClipTokCheckoutItems && inClipTokCheckoutItems.length > 0)}
        items={inClipTokCheckoutItems || []}
        onClose={() => setInClipTokCheckoutItems(null)}
        onViewProductDetails={(prod) => {
          setInClipTokCheckoutItems(null);
          const matched = [...catalogProducts, ...productsList].find((p) => p.id === prod.id);
          const targetProd: MarketplaceProductItem =
            matched ||
            ({
              id: prod.id,
              sellerId: prod.sellerId || prod.seller_id,
              seller_id: prod.seller_id || prod.sellerId,
              sellerName: prod.shop_name || prod.sellerName || prod.seller_name || 'Boutique',
              seller_name: prod.shop_name || prod.sellerName || prod.seller_name || 'Boutique',
              shop_name: prod.shop_name || prod.sellerName || prod.seller_name || 'Boutique',
              title: prod.title,
              description: '',
              price: prod.price || '0 FCFA',
              currency: prod.currency || 'FCFA',
              category: '',
              date: new Date().toLocaleDateString('fr-FR'),
              imageUrl: prod.imageUrl || prod.imageUrls?.[0],
              imageUrls: prod.imageUrls || (prod.imageUrl ? [prod.imageUrl] : []),
              stock_qty: prod.stock_qty,
              sale_mode: prod.sale_mode,
              unit: prod.unit,
              units: prod.units,
              unit_pricing: prod.unit_pricing,
              wholesale_params: prod.wholesale_params,
              product_label: prod.product_label,
            } as MarketplaceProductItem);
          handleOpenProductInClipTok(targetProd);
        }}
        onSuccess={(_orders, orderedIds) => {
          // Ne pas fermer la modale ici afin d'afficher l'écran de remerciement complet avec le bouton "Suivre dans Mes Commandes"
          if (orderedIds.length > 0 && !propOnToggleCartItem) {
            setInternalCartIds((prev) => prev.filter((id) => !orderedIds.includes(id)));
          }
          if (triggerToast) triggerToast('Commande confirmée ! Le vendeur prépare votre demande.');
        }}
        onViewOrders={() => {
          setInClipTokCheckoutItems(null);
          openBuyerHub('orders');
        }}
      />
    </div>
  );
};
