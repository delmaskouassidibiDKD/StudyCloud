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
} from '../services/api';
import { MarketplaceProductItem } from './MarketplaceStorefront';
import { useBackHandler } from '../services/backNavigation';

export interface ClipTokInitialTarget {
  targetUserId: string;
  targetName: string;
  targetAvatar?: string;
  targetPhone?: string;
  targetRole?: string;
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
  const [me, setMe] = useState<{ id: string; name: string; avatar: string; phone: string } | null>(null);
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
  const [attachedProduct, setAttachedProduct] = useState<MarketplaceProductItem | null>(null);
  const [zoomedImageUrl, setZoomedImageUrl] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const textInputRef = useRef<HTMLInputElement | null>(null);
  const mobileTextInputRef = useRef<HTMLInputElement | null>(null);

  const myUserId = actorUserId || me?.id || '';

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

  // Gérer une cible initiale (ex: clic sur "Discuter sur ClipTok" depuis une boutique ou fiche produit)
  useEffect(() => {
    if (!isOpen || !initialTarget?.targetUserId) return;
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

  // Sélection d'image à envoyer (strict JPG/PNG/WEBP <= 5 Mo)
  const handlePickImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      if (triggerToast) triggerToast('Seules les images JPG, PNG et WEBP sont autorisées dans ClipTok.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      if (triggerToast) triggerToast('Image trop lourde (maximum 5 Mo).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPendingImage({ base64: reader.result, name: file.name });
      }
    };
    reader.readAsDataURL(file);
  };

  // Envoyer un message texte / image / fiche produit
  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!activeConvId || isSending) return;
    const text = draftText.trim();
    if (!text && !pendingImage && !attachedProduct) return;

    setIsSending(true);
    try {
      const prodImg = attachedProduct
        ? attachedProduct.imageUrls?.[0] || attachedProduct.imageUrl || ''
        : '';
      const sent = await sendClipTokMessage(activeConvId, {
        body: text,
        imageBase64: pendingImage?.base64,
        imageName: pendingImage?.name,
        productId: attachedProduct?.id,
        productTitle: attachedProduct?.title,
        productPrice: attachedProduct?.price,
        productImage: prodImg,
      });

      setMessages((prev) => [...prev, sent]);
      setDraftText('');
      setPendingImage(null);
      setAttachedProduct(null);
      setConversations((prev) =>
        prev
          .map((c) =>
            c.id === activeConvId
              ? {
                  ...c,
                  lastMessageText: sent.body || (sent.image_url ? '📷 Photo' : `🛍️ ${sent.product_title}`),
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
        (m.product_title || '').toLowerCase().includes(q)
    );
  }, [messages, inChatSearch]);

  const hasDraftContent = Boolean(draftText.trim() || pendingImage || attachedProduct);

  const handleInsertEmoji = (emoji: string) => {
    setDraftText((prev) => `${prev}${emoji}`);
    if (isMobileViewport) {
      mobileTextInputRef.current?.focus();
    } else {
      textInputRef.current?.focus();
    }
  };

  const handleVoicePlaceholder = () => {
    if (triggerToast) {
      triggerToast('Les messages vocaux arrivent très bientôt sur ClipTok Business.');
    }
  };

  if (!isOpen) return null;

  return (
    <div
      id={embedded ? 'cliptok-messenger-embedded' : 'cliptok-messenger-modal'}
      className={
        embedded
          ? 'relative w-full h-[calc(100dvh-11.5rem)] min-h-[540px] sm:min-h-[620px] rounded-2xl border border-[#A855F7]/25 shadow-2xl bg-[#0B0812] text-[#F8F5FF] flex flex-col md:flex-row overflow-hidden animate-fadeIn'
          : `fixed inset-0 ${
              isSidebarHidden ? 'md:left-0' : 'md:left-64'
            } z-[100005] bg-[#0B0812] text-[#F8F5FF] flex flex-col md:flex-row overflow-hidden animate-fadeIn transition-[left] duration-300 pt-[env(safe-area-inset-top)] md:pt-0`
      }
      style={{
        backgroundImage:
          'radial-gradient(circle at 12% 0%, rgba(168, 85, 247, 0.18) 0%, transparent 42%), radial-gradient(circle at 92% 95%, rgba(236, 72, 153, 0.14) 0%, transparent 40%)',
      }}
    >
      {/* =================================================================== */}
      {/* DESKTOP PANE 1 : RAIL D'ICÔNES GAUCHE                               */}
      {/* =================================================================== */}
      <aside className="hidden md:flex flex-col items-center justify-between w-[64px] shrink-0 bg-[#090710] border-r border-[#A855F7]/20 py-3.5 z-20">
        <div className="flex flex-col items-center gap-3 w-full">
          {/* Retour StudyMarket (masqué en mode intégré Tableau de bord vendeur) */}
          {!embedded && (
            <>
              <button
                type="button"
                onClick={onClose}
                className="w-10 h-10 rounded-2xl bg-[#181226] hover:bg-[#251C3B] border border-[#A855F7]/30 text-[#E9D5FF] flex items-center justify-center transition cursor-pointer shadow-sm"
                title="Retour à StudyMarket"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <div className="w-7 h-px bg-[#A855F7]/20 my-0.5" />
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
                    ? 'bg-gradient-to-br from-[#A855F7]/30 to-[#EC4899]/25 text-white border border-[#C084FC]/60 shadow-[0_0_16px_rgba(168,85,247,0.35)]'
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

        {/* Profil en bas du rail */}
        <button
          type="button"
          onClick={() => setRailTab('profil')}
          className={`w-10 h-10 rounded-full border-2 overflow-hidden flex items-center justify-center font-black text-xs cursor-pointer transition ${
            railTab === 'profil'
              ? 'border-[#EC4899] shadow-[0_0_14px_rgba(236,72,153,0.6)]'
              : 'border-[#A855F7]/50 hover:border-[#C084FC]'
          } bg-gradient-to-br from-[#7C3AED] to-[#C026D3] text-white`}
          title="Mon profil ClipTok"
        >
          {me?.avatar ? (
            <img src={me.avatar} alt={me.name} className="w-full h-full object-cover" />
          ) : (
            getInitials(me?.name || 'DK')
          )}
        </button>
      </aside>

      {/* =================================================================== */}
      {/* COLONNE LISTE (PLEIN ÉCRAN SUR MOBILE IMAGE 5 / COLONNE GAUCHE DESKTOP IMAGE 6) */}
      {/* =================================================================== */}
      <section
        className={`${
          activeConvId ? 'hidden md:flex' : 'flex'
        } flex-col w-full ${
          embedded ? 'md:w-[295px] xl:w-[360px]' : 'md:w-[345px] lg:w-[385px]'
        } shrink-0 h-full bg-[#100C1A]/95 md:border-r border-[#A855F7]/20 relative overflow-hidden`}
      >
        {/* ---- EN-TÊTE MOBILE (NAVIGATION + PROFIL) ---- */}
        <div className="md:hidden px-4 pt-3 pb-1 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            {!embedded && (
              <button
                type="button"
                onClick={onClose}
                className="w-9 h-9 rounded-full bg-[#1A1429] border border-[#A855F7]/30 flex items-center justify-center text-[#E9D5FF] active:scale-95 transition cursor-pointer"
                title="Retour à StudyMarket"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setRailTab('profil')}
              className="w-9 h-9 rounded-full bg-[#1F1733] border border-[#A855F7]/40 flex items-center justify-center text-[11px] font-black text-[#E9D5FF] overflow-hidden cursor-pointer"
              title="Mon profil ClipTok Business"
            >
              {me?.avatar ? (
                <img src={me.avatar} alt={me.name} className="w-full h-full object-cover" />
              ) : (
                getInitials(me?.name || 'DK')
              )}
            </button>
          </div>

          <button
            type="button"
            onClick={() => loadConversations(false)}
            className="w-9 h-9 rounded-full bg-[#1A1429] border border-[#A855F7]/25 text-[#B4A7CF] active:text-white flex items-center justify-center active:scale-95 transition cursor-pointer"
            title="Actualiser"
          >
            <RefreshCw className={`w-4 h-4 ${isLoadingConvs ? 'animate-spin text-[#D946EF]' : ''}`} />
          </button>
        </div>

        {/* ---- MARQUE CLIPTOK BUSINESS (STYLE WHATSAPP BUSINESS AU-DESSUS DE DISCUSSIONS) ---- */}
        <div className="px-4 pt-2 md:pt-4 pb-1 select-none">
          <div className="flex flex-col leading-none">
            <span className="text-[28px] md:text-[30px] font-black tracking-tight leading-none bg-gradient-to-r from-[#F5D0FE] via-[#E879F9] to-[#EC4899] bg-clip-text text-transparent">
              ClipTok
            </span>
            <span className="text-[11px] font-bold tracking-[0.16em] uppercase text-[#C4B5FD]/85 mt-0.5 pl-0.5">
              Business
            </span>
          </div>
        </div>

        {/* ---- TITRE SECTION ("Discussions", "Boutiques", etc.) ---- */}
        <div className="px-4 pt-1 pb-2.5 flex items-center justify-between gap-2">
          <h1 className="text-[19px] md:text-[20px] font-extrabold tracking-tight text-white leading-tight">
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
              className="p-2 rounded-xl text-[#A79BC2] hover:text-white hover:bg-[#1D162E] transition cursor-pointer"
              title="Actualiser"
            >
              <RefreshCw className={`w-4 h-4 ${isLoadingConvs ? 'animate-spin text-[#D946EF]' : ''}`} />
            </button>
          </div>
        </div>

        {/* ---- BARRE DE RECHERCHE DARK PILULE (IMAGE 5 & IMAGE 6) ---- */}
        {railTab !== 'profil' && (
          <div className="px-4 pb-3">
            <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl bg-[#1A1528] border border-[#A855F7]/20 focus-within:border-[#C084FC]/70 focus-within:bg-[#201933] transition">
              <Search className="w-4 h-4 text-[#9B8FB8] shrink-0" />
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
                className="flex-1 bg-transparent text-xs sm:text-[13px] font-medium text-white placeholder-[#8B7FA8] outline-none min-w-0"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="text-[#9B8FB8] hover:text-white cursor-pointer"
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
            {/* Pilules de filtre Desktop (style Image 6 en violet ClipTok : Toutes / Non lues / Favoris / Boutiques) */}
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
                        ? 'bg-gradient-to-r from-[#A855F7]/30 to-[#EC4899]/25 text-[#F5D0FE] border-[#C084FC]/60'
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
                      )} shadow-[0_6px_16px_-4px_rgba(192,38,211,0.5)] group-hover:scale-105 transition-transform`}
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
                      <span className="absolute bottom-0.5 right-0.5 w-3.5 h-3.5 rounded-full bg-[#22C55E] border-2 border-[#100C1A]" />
                    )}
                  </div>
                  <span className="text-[11px] font-semibold text-[#DDD6FE] max-w-[58px] truncate">
                    {person.name.split(' ')[0]}
                  </span>
                </button>
              ))}
            </div>
            )}

            {/* En-tête "Messages" + "X non lus" (SIGNATURE IMAGE 5) */}
            <div className="px-4 pb-2 flex items-center justify-between text-xs">
              <span className="font-extrabold text-sm text-white">Messages</span>
              <span className="text-[11.5px] font-bold text-[#A79BC2]">
                {totalUnread > 0 ? `${totalUnread} non lu${totalUnread > 1 ? 's' : ''}` : `${conversations.length} discussion${conversations.length > 1 ? 's' : ''}`}
              </span>
            </div>

            {/* Liste défilante des discussions */}
            <div className="flex-1 overflow-y-auto px-3 pb-24 md:pb-4 space-y-1.5">
              {errorMsg && (
                <div className="mx-1 p-3 rounded-2xl bg-rose-500/15 border border-rose-500/35 text-rose-200 text-xs font-semibold">
                  {errorMsg}
                </div>
              )}

              {isLoadingConvs && conversations.length === 0 ? (
                <div className="py-12 flex flex-col items-center justify-center gap-2 text-[#A79BC2]">
                  <Loader2 className="w-6 h-6 animate-spin text-[#C026D3]" />
                  <span className="text-xs font-semibold">Chargement de vos discussions ClipTok...</span>
                </div>
              ) : filteredConversations.length === 0 ? (
                <div className="py-10 px-4 text-center space-y-3">
                  <div className="w-14 h-14 mx-auto rounded-2xl bg-gradient-to-br from-[#A855F7]/25 to-[#EC4899]/25 border border-[#C084FC]/35 flex items-center justify-center text-[#E879F9]">
                    <MessageCircle className="w-7 h-7" />
                  </div>
                  <div className="space-y-1">
                    <p className="text-sm font-extrabold text-white">Aucune discussion pour le moment</p>
                    <p className="text-xs text-[#A79BC2] leading-relaxed">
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
                          ? 'bg-gradient-to-r from-[#281E45] via-[#221A3B] to-[#1D1633] border-[#C084FC]/50 shadow-[0_8px_24px_-8px_rgba(168,85,247,0.45)]'
                          : hasUnread
                          ? 'bg-[#1D1730] border-[#A855F7]/30 hover:bg-[#231C3A]'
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
                            <span className="text-[13.5px] font-extrabold text-white truncate">
                              {conv.peerName}
                            </span>
                            {conv.isFavorite && (
                              <Star className="w-3 h-3 text-amber-400 fill-amber-400 shrink-0" />
                            )}
                          </div>
                          <span
                            className={`text-[11px] font-bold shrink-0 ${
                              hasUnread ? 'text-[#E879F9]' : 'text-[#8B7FA8]'
                            }`}
                          >
                            {formatShortTime(conv.lastMessageAt)}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1 min-w-0 text-xs text-[#ABA0C6] truncate">
                            {conv.lastMessageSenderId === myUserId && (
                              <CheckCheck className="w-3.5 h-3.5 text-[#C084FC] shrink-0" />
                            )}
                            <span className={`truncate ${hasUnread ? 'text-[#F3E8FF] font-semibold' : ''}`}>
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
                  className="w-full p-3 rounded-2xl bg-[#161126] hover:bg-[#201836] border border-[#A855F7]/20 hover:border-[#C084FC]/50 flex items-center gap-3 text-left transition cursor-pointer"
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
                    <div className="text-sm font-extrabold text-white truncate">{shop.name}</div>
                    <div className="text-[11px] text-[#A79BC2] truncate">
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
                    className="p-2.5 rounded-2xl bg-[#161126] border border-[#A855F7]/20 flex items-center gap-3"
                  >
                    <div
                      onClick={() => onSelectProduct && onSelectProduct(item)}
                      className="w-12 h-12 rounded-xl bg-[#221A38] p-1 flex items-center justify-center shrink-0 overflow-hidden cursor-pointer"
                    >
                      {img ? (
                        <img src={img} alt={item.title} className="w-full h-full object-contain" />
                      ) : (
                        <ShoppingBag className="w-5 h-5 text-[#C084FC]" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-extrabold text-white truncate">{item.title}</div>
                      <div className="text-[11px] font-black text-[#F0ABFC]">{item.price}</div>
                      <div className="text-[10px] text-[#9B8FB8] truncate">{sName}</div>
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
              <div className="py-10 text-center text-xs text-[#A79BC2]">Aucun contact trouvé.</div>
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
                  className="w-full p-3 rounded-2xl bg-[#161126] hover:bg-[#201836] border border-[#A855F7]/20 flex items-center gap-3 text-left transition cursor-pointer"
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
                    <div className="text-xs sm:text-sm font-extrabold text-white truncate">
                      {contact.name} {contact.isSelf ? '(vous)' : ''}
                    </div>
                    <div className="text-[11px] text-[#A79BC2] truncate">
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

        {/* ---- CONTENU ONGLET PROFIL ---- */}
        {railTab === 'profil' && (
          <div className="flex-1 overflow-y-auto px-4 pb-24 md:pb-6 space-y-4">
            <div className="p-5 rounded-3xl bg-gradient-to-br from-[#21173A] to-[#151024] border border-[#A855F7]/30 flex flex-col items-center text-center space-y-2.5">
              <div className="w-20 h-20 rounded-full p-[3px] bg-gradient-to-br from-[#A855F7] via-[#C026D3] to-[#EC4899] shadow-xl">
                <div className="w-full h-full rounded-full overflow-hidden bg-[#161126] flex items-center justify-center font-black text-2xl text-white">
                  {me?.avatar ? (
                    <img src={me.avatar} alt={me.name} className="w-full h-full object-cover" />
                  ) : (
                    getInitials(me?.name || 'DK')
                  )}
                </div>
              </div>
              <div>
                <h3 className="text-base font-black text-white">{me?.name || 'Mon compte StudyCloud'}</h3>
                {me?.phone && <p className="text-xs text-[#C4B5FD] font-semibold mt-0.5">{me.phone}</p>}
              </div>
              <span className="px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-[11px] font-bold">
                ● Connecté sur ClipTok
              </span>
            </div>

            {me?.id && (
              <button
                type="button"
                onClick={() =>
                  handleStartConversation({
                    id: me.id,
                    name: me.name,
                    avatar: me.avatar,
                    phone: me.phone,
                    role: 'vous',
                  })
                }
                className="w-full p-3.5 rounded-2xl bg-[#1A142C] hover:bg-[#241B3E] border border-[#A855F7]/30 text-left flex items-center justify-between cursor-pointer transition"
              >
                <div>
                  <div className="text-xs font-extrabold text-white">Mes notes personnelles (vous)</div>
                  <div className="text-[11px] text-[#A79BC2]">Envoyez-vous des messages ou photos</div>
                </div>
                <Sparkles className="w-4 h-4 text-[#E879F9]" />
              </button>
            )}

            {!embedded && (
              <button
                type="button"
                onClick={onClose}
                className="w-full py-3 rounded-2xl bg-gradient-to-r from-[#A855F7] via-[#C026D3] to-[#EC4899] text-white font-extrabold text-xs shadow-lg cursor-pointer hover:brightness-110 transition"
              >
                Retourner sur StudyMarket
              </button>
            )}
          </div>
        )}

        {/* ---- BARRE DE NAVIGATION BASSE FLOTTANTE MOBILE ---- */}
        <nav
          className={`md:hidden ${
            embedded ? 'absolute' : 'fixed'
          } bottom-3 left-3 right-3 z-30 bg-[#191426]/95 backdrop-blur-xl border border-[#A855F7]/25 rounded-full p-1.5 flex items-center justify-between shadow-[0_12px_32px_rgba(0,0,0,0.65)]`}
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
                    ? 'bg-[#2C2343] text-[#D946EF] shadow-inner'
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
                ...CLIPTOK_CHAT_WALLPAPER_STYLE,
                position: 'fixed',
                left: 0,
                right: 0,
                top: 'var(--sc-vv-top, 0px)',
                height: 'var(--sc-vv-h, 100dvh)',
                zIndex: 100010,
                transition: 'height 180ms cubic-bezier(0.22, 1, 0.36, 1), top 180ms cubic-bezier(0.22, 1, 0.36, 1)',
              }
            : CLIPTOK_CHAT_WALLPAPER_STYLE
        }
      >
        {activeConversation ? (
          <>
            {/* En-tête de la discussion active */}
            <header className="px-3 sm:px-5 pt-[max(0.75rem,env(safe-area-inset-top))] md:pt-3 pb-3 bg-[#130E20]/95 backdrop-blur-md border-b border-[#A855F7]/20 flex items-center justify-between gap-2 z-20 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setActiveConvId(null)}
                  className="md:hidden p-2 -ml-1 rounded-xl text-[#E9D5FF] hover:bg-[#231A38] cursor-pointer"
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
                  <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-[#22C55E] border-2 border-[#130E20]" />
                </div>

                <div className="min-w-0">
                  <h2 className="text-sm sm:text-[15px] font-extrabold text-white truncate">
                    {activeConversation.peerName}
                  </h2>
                  <p className="text-[11px] font-semibold text-[#B4A7CF] truncate">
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
                      ? 'bg-amber-500/20 text-amber-400'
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
                      ? 'bg-[#A855F7]/25 text-[#F0ABFC]'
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
                    className="hidden sm:flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#1D1630] hover:bg-[#2A2044] border border-[#A855F7]/30 text-xs font-bold text-[#E9D5FF] cursor-pointer transition"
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
                          <span className="px-3 py-1 rounded-full bg-[#19132B]/90 border border-[#A855F7]/25 text-[10.5px] font-bold text-[#C4B5FD] shadow-sm">
                            {currentDateChip}
                          </span>
                        </div>
                      )}

                      <div className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}>
                        <div
                          className={`max-w-[84%] sm:max-w-[68%] rounded-2xl px-3.5 py-2.5 shadow-md space-y-1.5 chat-selectable ${
                            isMine
                              ? 'bg-gradient-to-br from-[#9333EA] via-[#A855F7] to-[#C026D3] text-white rounded-br-sm'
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

            {/* Zone de saisie + aperçu pièce jointe (suit fluidement le clavier mobile) */}
            <div data-kb-self-managed="true" className="shrink-0 z-20 relative">
              {/* Inputs fichiers cachés partagés Desktop & Mobile */}
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handlePickImage}
                className="hidden"
              />
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handlePickImage}
                className="hidden"
              />

              {/* Barre Réponses rapides vendeur (uniquement si configurées dans le tableau de bord) */}
              {sellerQuickReplies.length > 0 && (
                <div className="px-3 sm:px-4 py-1.5 bg-[#140F22]/90 border-t border-[#A855F7]/15 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                  {sellerQuickReplies.map((qr) => (
                    <button
                      key={qr.id}
                      type="button"
                      onClick={() => setDraftText(qr.body)}
                      className="px-2.5 py-1 rounded-full bg-[#241B3E] hover:bg-[#312454] border border-[#A855F7]/35 text-[#E9D5FF] text-[10.5px] font-bold whitespace-nowrap cursor-pointer inline-flex items-center gap-1 shrink-0"
                    >
                      <Zap className="w-3 h-3 text-[#E879F9]" />
                      <span>{qr.title}</span>
                    </button>
                  ))}
                </div>
              )}

              {/* Sélecteur d'emojis compact */}
              {showEmojiPicker && (
                <div className="px-3 sm:px-4 pb-1.5">
                  <div className="p-2.5 rounded-2xl bg-[#1A1429]/95 backdrop-blur-xl border border-[#A855F7]/30 shadow-2xl grid grid-cols-8 gap-1 max-w-sm">
                    {CLIPTOK_QUICK_EMOJIS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => handleInsertEmoji(emoji)}
                        className="h-9 rounded-xl hover:bg-white/10 active:scale-90 text-lg flex items-center justify-center transition cursor-pointer"
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Prévisualisation image ou produit avant envoi */}
              {(pendingImage || attachedProduct) && (
                <div className="px-4 py-2 bg-[#161026]/95 border-t border-[#A855F7]/25 flex items-center gap-3 flex-wrap">
                  {pendingImage && (
                    <div className="relative inline-flex items-center gap-2 p-1.5 pr-7 rounded-xl bg-[#241B3E] border border-[#C084FC]/40">
                      <img
                        src={pendingImage.base64}
                        alt={pendingImage.name}
                        className="w-11 h-11 rounded-lg object-cover"
                      />
                      <span className="text-[11px] font-semibold text-[#E9D5FF] max-w-[140px] truncate">
                        {pendingImage.name}
                      </span>
                      <button
                        type="button"
                        onClick={() => setPendingImage(null)}
                        className="absolute top-1 right-1 p-0.5 rounded-full bg-black/60 text-white hover:bg-rose-600 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  )}

                  {attachedProduct && (
                    <div className="relative inline-flex items-center gap-2 p-1.5 pr-7 rounded-xl bg-[#241B3E] border border-[#C084FC]/40">
                      <ShoppingBag className="w-4 h-4 text-[#F0ABFC] shrink-0" />
                      <div className="text-[11px] leading-tight">
                        <div className="font-extrabold text-white max-w-[160px] truncate">{attachedProduct.title}</div>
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

              {/* ---- BARRE DE SAISIE ORDINATEUR (IDENTIQUE IMAGE 3) ---- */}
              <form
                onSubmit={handleSendMessage}
                className="hidden md:block px-4 py-3 bg-transparent"
              >
                <div className="w-full flex items-center gap-2 bg-[#201A2E]/95 border border-white/10 focus-within:border-[#C084FC]/55 rounded-full px-3.5 py-2 shadow-[0_6px_24px_rgba(0,0,0,0.4)] transition">
                  <button
                    type="button"
                    onClick={() => {
                      setShowEmojiPicker(false);
                      fileInputRef.current?.click();
                    }}
                    className="p-1.5 rounded-full text-[#C8C0DA] hover:text-white hover:bg-white/10 transition cursor-pointer shrink-0"
                    title="Joindre une photo ou un fichier"
                  >
                    <Paperclip className="w-5 h-5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowEmojiPicker((prev) => !prev)}
                    className={`p-1.5 rounded-full transition cursor-pointer shrink-0 ${
                      showEmojiPicker
                        ? 'text-[#E879F9] bg-[#A855F7]/20'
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
                    className="flex-1 bg-transparent text-[14px] text-white placeholder-[#9B93B3] outline-none min-w-0 py-1 px-1"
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
                      onClick={handleVoicePlaceholder}
                      className="p-1.5 rounded-full text-[#C8C0DA] hover:text-white hover:bg-white/10 transition cursor-pointer shrink-0"
                      title="Message vocal (bientôt disponible)"
                    >
                      <Mic className="w-5 h-5" />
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
                <div className="flex-1 min-w-0 flex items-center gap-1 bg-[#1F1A2C]/95 border border-white/10 focus-within:border-[#C084FC]/55 rounded-full px-2.5 py-1.5 min-h-[46px] shadow-[0_4px_18px_rgba(0,0,0,0.4)] transition">
                  <button
                    type="button"
                    onClick={() => setShowEmojiPicker((prev) => !prev)}
                    className={`p-1.5 rounded-full transition cursor-pointer shrink-0 ${
                      showEmojiPicker ? 'text-[#E879F9]' : 'text-[#A79BC2] active:text-white'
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
                    className="flex-1 min-w-0 bg-transparent text-[15px] text-white placeholder-[#8E86A8] outline-none py-1 px-0.5"
                  />

                  <button
                    type="button"
                    onClick={() => {
                      setShowEmojiPicker(false);
                      fileInputRef.current?.click();
                    }}
                    className="p-1.5 rounded-full text-[#A79BC2] active:text-white transition cursor-pointer shrink-0"
                    title="Joindre une photo ou un fichier"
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
                      className="p-1.5 rounded-full text-[#A79BC2] active:text-white transition cursor-pointer shrink-0"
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
                    onClick={handleVoicePlaceholder}
                    className="w-[46px] h-[46px] rounded-full bg-gradient-to-br from-[#A855F7] via-[#C026D3] to-[#EC4899] hover:brightness-110 text-white flex items-center justify-center shrink-0 shadow-[0_6px_20px_-4px_rgba(192,38,211,0.75)] active:scale-95 transition cursor-pointer"
                    title="Message vocal (bientôt disponible)"
                  >
                    <Mic className="w-5 h-5" />
                  </button>
                )}
              </form>
            </div>
          </>
        ) : (
          /* Écran d'accueil Desktop ClipTok lorsqu'aucune discussion n'est encore ouverte */
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <div className="max-w-md space-y-5">
              <div className="w-20 h-20 mx-auto rounded-3xl bg-gradient-to-br from-[#A855F7] via-[#C026D3] to-[#EC4899] flex items-center justify-center shadow-[0_16px_42px_-8px_rgba(192,38,211,0.7)]">
                <MessageCircle className="w-10 h-10 text-white" />
              </div>
              <div className="space-y-2">
                <div className="flex flex-col items-center leading-none">
                  <h2 className="text-3xl font-black tracking-tight bg-gradient-to-r from-[#F5D0FE] via-[#E879F9] to-[#EC4899] bg-clip-text text-transparent">
                    ClipTok
                  </h2>
                  <span className="text-[11px] font-bold tracking-[0.2em] uppercase text-[#C4B5FD]/85 mt-1">
                    Business
                  </span>
                </div>
                <p className="text-sm text-[#B4A7CF] leading-relaxed">
                  Discutez en direct avec vos clients et les boutiques StudyCloud, partagez des photos et finalisez vos commandes rapidement.
                </p>
              </div>
              {!embedded && (
                <div className="flex items-center justify-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2.5 rounded-2xl bg-[#1C1530] hover:bg-[#261D40] border border-[#A855F7]/30 text-[#E9D5FF] font-bold text-xs transition cursor-pointer"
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
