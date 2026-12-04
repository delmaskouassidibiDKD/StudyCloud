/**
 * Messagerie ClipTok Vendeur (design 100 % identique à ClipTok acheteur)
 * + Gestion Clients (CRM) avec vrais noms d'abonnés, exclusion commandes annulées,
 *   recherche, filtrage par groupes personnalisés & suppression de groupes.
 */
import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  MessageCircle,
  Users,
  Search,
  Send,
  Image as ImageIcon,
  Paperclip,
  ShoppingBag,
  Zap,
  Star,
  ArrowLeft,
  Trash2,
  UserPlus,
  Phone,
  Check,
  CheckCheck,
  X,
  Loader2,
  ZoomIn,
  RefreshCw,
} from 'lucide-react';
import { SellerCard, SellerModal, sellerInputClass } from './SellerUiPrimitives';
import type { SellerBootstrapData } from './types';
import {
  fetchClipTokConversations,
  fetchClipTokMessages,
  sendClipTokMessage,
  toggleClipTokFavorite,
  openClipTokConversation,
} from '../../services/api';
import {
  SellerCenterAPI,
  formatFcfa,
  getVideoDurationSeconds,
  uploadSellerFileToR2,
} from '../../services/sellerCenterApi';

interface Props {
  data: SellerBootstrapData;
  isDark: boolean;
  onRefresh: () => void;
  notify: (msg: string) => void;
}

const CLIPTOK_AVATAR_GRADIENTS = [
  'from-[#A855F7] via-[#C026D3] to-[#EC4899]',
  'from-[#8B5CF6] via-[#A855F7] to-[#D946EF]',
  'from-[#C026D3] via-[#DB2777] to-[#F43F5E]',
  'from-[#7C3AED] via-[#9333EA] to-[#C026D3]',
  'from-[#A21CAF] via-[#C026D3] to-[#E879F9]',
];

const CLIPTOK_CHAT_WALLPAPER_STYLE: React.CSSProperties = {
  backgroundColor: '#0C0915',
  backgroundImage: `radial-gradient(circle at 20% 20%, rgba(168, 85, 247, 0.13) 0%, transparent 45%),
    radial-gradient(circle at 82% 78%, rgba(236, 72, 153, 0.1) 0%, transparent 45%),
    radial-gradient(rgba(192, 132, 252, 0.08) 1px, transparent 1px)`,
  backgroundSize: '100% 100%, 100% 100%, 26px 26px',
};

function getInitials(name: string): string {
  const clean = (name || 'SC').trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return clean.substring(0, 2).toUpperCase();
}

function getGradientForId(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) % CLIPTOK_AVATAR_GRADIENTS.length;
  return CLIPTOK_AVATAR_GRADIENTS[Math.abs(hash) % CLIPTOK_AVATAR_GRADIENTS.length];
}

function formatShortTime(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso.includes('T') ? iso : `${iso.replace(' ', 'T')}Z`);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()) {
    return d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.getFullYear() === yesterday.getFullYear() && d.getMonth() === yesterday.getMonth() && d.getDate() === yesterday.getDate()) {
    return 'Hier';
  }
  return d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' });
}

function formatDateChip(iso?: string): string {
  if (!iso) return "Aujourd'hui";
  const d = new Date(iso.includes('T') ? iso : `${iso.replace(' ', 'T')}Z`);
  if (Number.isNaN(d.getTime())) return "Aujourd'hui";
  const now = new Date();
  if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()) {
    return "Aujourd'hui";
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.getFullYear() === yesterday.getFullYear() && d.getMonth() === yesterday.getMonth() && d.getDate() === yesterday.getDate()) {
    return 'Hier';
  }
  return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
}

export const MessagesAndCrmView: React.FC<Props> = ({ data, isDark, onRefresh, notify }) => {
  const [mainTab, setMainTab] = useState<'inbox' | 'crm'>('inbox');
  const [inboxFilter, setInboxFilter] = useState<'all' | 'unread' | 'favorites'>('all');
  const [convSearch, setConvSearch] = useState('');
  const [conversations, setConversations] = useState<any[]>([]);
  const [loadingConvs, setLoadingConvs] = useState(false);
  const [activeConv, setActiveConv] = useState<any | null>(null);
  const [messages, setMessages] = useState<any[]>([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [draft, setDraft] = useState('');
  const [pendingImage, setPendingImage] = useState<{ base64: string; name: string } | null>(null);
  const [sending, setSending] = useState(false);
  const [uploadingAttach, setUploadingAttach] = useState(false);
  const [zoomedImg, setZoomedImg] = useState<string | null>(null);

  const [shareProdModal, setShareProdModal] = useState(false);
  const [quickReplyModal, setQuickReplyModal] = useState(false);
  const [qrShortcut, setQrShortcut] = useState('/promo');
  const [qrTitle, setQrTitle] = useState('');
  const [qrBody, setQrBody] = useState('');

  // CRM State
  const [crmSegment, setCrmSegment] = useState<'all' | 'vip' | 'regular' | 'new' | 'inactive'>('all');
  const [crmSearch, setCrmSearch] = useState('');
  const [selectedGroupId, setSelectedGroupId] = useState<string>('all');
  const [groupModal, setGroupModal] = useState(false);
  const [grpName, setGrpName] = useState('');
  const [grpDesc, setGrpDesc] = useState('');
  const [grpMembers, setGrpMembers] = useState<string[]>([]);

  const imgRef = useRef<HTMLInputElement>(null);
  const docRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  // Identifiant de l'utilisateur actuellement connecté (propriétaire OU collaborateur) pour le bon côté des bulles
  const myActorUserId = useMemo(() => {
    if (data.accessContext?.actorUserId) return data.accessContext.actorUserId;
    if (typeof localStorage !== 'undefined') return localStorage.getItem('unifolder_user_id') || data.sellerId;
    return data.sellerId;
  }, [data.accessContext?.actorUserId, data.sellerId]);

  const loadConversations = useCallback(async (silent = false) => {
    if (!silent) setLoadingConvs(true);
    try {
      const res: any = await fetchClipTokConversations();
      if (res?.success && Array.isArray(res.conversations)) {
        setConversations(res.conversations);
      }
    } catch {} finally {
      if (!silent) setLoadingConvs(false);
    }
  }, []);

  const openConv = useCallback(async (conv: any, silent = false) => {
    setActiveConv(conv);
    if (!silent) setLoadingMsgs(true);
    try {
      const res: any = await fetchClipTokMessages(conv.id);
      if (res?.success && Array.isArray(res.messages)) {
        setMessages(res.messages);
        if (!silent) loadConversations(true);
      }
    } catch {} finally {
      if (!silent) setLoadingMsgs(false);
    }
  }, [loadConversations]);

  useEffect(() => {
    loadConversations();
  }, [loadConversations]);

  // Rafraîchissement doux toutes les 8s lorsque la messagerie est ouverte
  useEffect(() => {
    if (mainTab !== 'inbox') return;
    const timer = window.setInterval(() => {
      loadConversations(true);
      if (activeConv?.id) openConv(activeConv, true);
    }, 8000);
    return () => window.clearInterval(timer);
  }, [mainTab, activeConv, loadConversations, openConv]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, activeConv?.id]);

  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!activeConv || (!draft.trim() && !pendingImage) || sending) return;
    setSending(true);
    try {
      await sendClipTokMessage(activeConv.id, {
        ...(draft.trim() ? { body: draft.trim() } : {}),
        ...(pendingImage ? { imageBase64: pendingImage.base64, imageName: pendingImage.name } : {}),
      });
      setDraft('');
      setPendingImage(null);
      await openConv(activeConv, true);
      await loadConversations(true);
    } catch (err: any) {
      notify(err?.message || "Erreur lors de l'envoi du message.");
    } finally {
      setSending(false);
    }
  };

  const handlePickPhoto = (file: File | null) => {
    if (!file || !activeConv) return;
    if (!file.type.startsWith('image/')) {
      notify('Veuillez choisir une image (JPG, PNG ou WebP).');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      notify('Photo trop lourde (8 Mo maximum).');
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => {
      setPendingImage({ base64: String(ev.target?.result || ''), name: file.name });
    };
    reader.readAsDataURL(file);
  };

  const handleSendDocumentOrVideo = async (file: File | null) => {
    if (!file || !activeConv) return;
    if (file.size > 20 * 1024 * 1024) {
      notify('Fichier trop lourd (20 Mo maximum dans la messagerie).');
      return;
    }
    setUploadingAttach(true);
    try {
      if (file.type.startsWith('video/')) {
        const dur = await getVideoDurationSeconds(file);
        if (dur > 60) {
          notify(`Cette vidéo dure ${dur}s (maximum autorisé : 60 secondes).`);
          return;
        }
      }
      const uploaded = await uploadSellerFileToR2(file, file.type.startsWith('video/') ? 'videos' : 'proofs');
      await sendClipTokMessage(activeConv.id, {
        body: `📎 ${file.name}\n${uploaded.url}`,
      });
      notify('Pièce jointe envoyée dans la discussion !');
      await openConv(activeConv, true);
      await loadConversations(true);
    } catch (err: any) {
      notify(err?.message || 'Échec de l’envoi du fichier.');
    } finally {
      setUploadingAttach(false);
    }
  };

  const handleShareProductCard = async (prodId: string) => {
    const p = data.products.find((x) => x.id === prodId);
    if (!p || !activeConv) return;
    try {
      await sendClipTokMessage(activeConv.id, {
        body: `Fiche produit partagée : ${p.title} (${formatFcfa(p.price_num)})`,
        productId: p.id,
        productTitle: p.title,
        productPrice: p.price,
        productImage: p.imageUrl || '',
      });
      setShareProdModal(false);
      notify('Fiche produit partagée sur ClipTok !');
      await openConv(activeConv, true);
    } catch (err: any) {
      notify(err?.message || 'Erreur partage produit.');
    }
  };

  // CRM 100 % réel : vrais noms/téléphones d'abonnés + exclusion des commandes annulées/remboursées du Total dépensé
  const crmCustomers = useMemo(() => {
    const map = new Map<
      string,
      {
        id: string;
        name: string;
        phone: string;
        avatar: string;
        ordersCount: number;
        totalSpent: number;
        lastOrderAt: string;
        favProducts: string[];
        isFollower: boolean;
        segment: 'vip' | 'regular' | 'new' | 'inactive';
      }
    >();
    const now = Date.now();

    for (const o of data.orders) {
      const cid = o.buyer_id;
      const cur = map.get(cid) || {
        id: cid,
        name: o.buyer_name || `Client ${cid.slice(0, 6)}`,
        phone: o.buyer_phone || '',
        avatar: '',
        ordersCount: 0,
        totalSpent: 0,
        lastOrderAt: o.created_at,
        favProducts: [],
        isFollower: false,
        segment: 'new',
      };
      if (!cur.phone && o.buyer_phone) cur.phone = o.buyer_phone;
      if (!['cancelled', 'refunded'].includes(o.status)) {
        cur.ordersCount += 1;
      }
      if (o.status === 'delivered') {
        cur.totalSpent += Number(o.total_amount || 0);
      }
      if (new Date(o.created_at).getTime() > new Date(cur.lastOrderAt).getTime()) cur.lastOrderAt = o.created_at;
      if (o.product_title && !cur.favProducts.includes(o.product_title)) cur.favProducts.push(o.product_title);
      map.set(cid, cur);
    }

    for (const f of data.followers) {
      const existing = map.get(f.user_id);
      if (existing) {
        existing.isFollower = true;
        if (f.user_name && existing.name.startsWith('Client ')) existing.name = f.user_name;
        if (!existing.phone && f.user_phone) existing.phone = f.user_phone;
        if (!existing.avatar && f.user_avatar) existing.avatar = f.user_avatar;
      } else {
        map.set(f.user_id, {
          id: f.user_id,
          name: f.user_name || 'Abonné StudyCloud',
          phone: f.user_phone || '',
          avatar: f.user_avatar || '',
          ordersCount: 0,
          totalSpent: 0,
          lastOrderAt: f.created_at,
          favProducts: [],
          isFollower: true,
          segment: 'new',
        });
      }
    }

    return Array.from(map.values())
      .map((c) => {
        const daysSince = Math.floor((now - new Date(c.lastOrderAt).getTime()) / 86400000);
        let segment: 'vip' | 'regular' | 'new' | 'inactive' = 'new';
        if (c.totalSpent >= 50000 || c.ordersCount >= 5) segment = 'vip';
        else if (c.ordersCount >= 2) segment = 'regular';
        else if (daysSince > 45) segment = 'inactive';
        return { ...c, segment };
      })
      .sort((a, b) => b.totalSpent - a.totalSpent || new Date(b.lastOrderAt).getTime() - new Date(a.lastOrderAt).getTime());
  }, [data.orders, data.followers]);

  const filteredCrmCustomers = useMemo(() => {
    const q = crmSearch.trim().toLowerCase();
    const activeGroup = selectedGroupId !== 'all' ? data.customerGroups.find((g) => g.id === selectedGroupId) : null;
    return crmCustomers.filter((c) => {
      if (crmSegment !== 'all' && c.segment !== crmSegment) return false;
      if (activeGroup && !activeGroup.customer_ids.includes(c.id)) return false;
      if (q) {
        const hay = `${c.name} ${c.phone} ${c.favProducts.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [crmCustomers, crmSegment, crmSearch, selectedGroupId, data.customerGroups]);

  const filteredConversations = conversations.filter((c) => {
    const q = convSearch.trim().toLowerCase();
    const otherName = String(c.peerName || c.participant_a_name || c.participant_b_name || '').toLowerCase();
    if (q && !otherName.includes(q) && !String(c.last_message_text || '').toLowerCase().includes(q)) return false;
    if (inboxFilter === 'unread') return Number(c.unreadCount || 0) > 0;
    if (inboxFilter === 'favorites') return Boolean(c.isFavorite);
    return true;
  });

  const unreadTotal = conversations.reduce((s, c) => s + Number(c.unreadCount || 0), 0);

  const saveQuickReply = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await SellerCenterAPI.saveQuickReply({ shortcut: qrShortcut, title: qrTitle, body: qrBody });
      setQuickReplyModal(false);
      setQrTitle('');
      setQrBody('');
      notify('Réponse rapide enregistrée !');
      onRefresh();
    } catch (err: any) {
      notify(err?.message || 'Erreur sauvegarde.');
    }
  };

  const saveGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!grpName.trim()) return;
    try {
      await SellerCenterAPI.saveCustomerGroup({ name: grpName.trim(), description: grpDesc.trim(), customer_ids: grpMembers });
      setGroupModal(false);
      setGrpName('');
      setGrpDesc('');
      setGrpMembers([]);
      notify('Groupe de clients enregistré !');
      onRefresh();
    } catch (err: any) {
      notify(err?.message || 'Erreur création groupe.');
    }
  };

  const handleDeleteGroup = async (id: string) => {
    try {
      await SellerCenterAPI.deleteCustomerGroup(id);
      if (selectedGroupId === id) setSelectedGroupId('all');
      notify('Groupe clients supprimé.');
      onRefresh();
    } catch (err: any) {
      notify(err?.message || 'Impossible de supprimer ce groupe.');
    }
  };

  return (
    <div className="space-y-4 animate-fadeIn">
      {/* Bascule ClipTok Messagerie / CRM */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMainTab('inbox')}
            className={`px-3.5 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 cursor-pointer transition ${
              mainTab === 'inbox'
                ? 'bg-gradient-to-r from-[#9333EA] via-[#C026D3] to-[#EC4899] text-white shadow-md shadow-fuchsia-500/25'
                : isDark
                ? 'bg-[#161b29] text-slate-300'
                : 'bg-white border border-slate-200'
            }`}
          >
            <MessageCircle className="w-4 h-4" />
            <span>ClipTok Messagerie ({conversations.length})</span>
            {unreadTotal > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-white text-[#9333EA] text-[9.5px] font-black">
                {unreadTotal}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setMainTab('crm')}
            className={`px-3.5 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 cursor-pointer transition ${
              mainTab === 'crm' ? 'bg-orange-500 text-white' : isDark ? 'bg-[#161b29] text-slate-300' : 'bg-white border border-slate-200'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>Clients — CRM ({crmCustomers.length})</span>
          </button>
        </div>

        {mainTab === 'inbox' ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => loadConversations()}
              className={`p-2 rounded-xl border text-xs cursor-pointer ${
                isDark ? 'bg-[#161b29] border-white/10 text-slate-300' : 'bg-white border-slate-200 text-slate-600'
              }`}
              title="Actualiser ClipTok"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingConvs ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => setQuickReplyModal(true)}
              className="px-3 py-1.5 rounded-xl bg-[#A855F7]/15 text-[#E879F9] border border-[#A855F7]/35 text-xs font-bold flex items-center gap-1 cursor-pointer"
            >
              <Zap className="w-3.5 h-3.5" />
              <span>Réponses rapides ({data.quickReplies.length})</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setGroupModal(true)}
            className="px-3 py-1.5 rounded-xl bg-orange-500 text-white text-xs font-extrabold flex items-center gap-1 cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>Créer un groupe clients</span>
          </button>
        )}
      </div>

      {/* ==================================================================== */}
      {/* ONGLET 1 : MESSAGERIE IDENTIQUE À CLIPTOK ACHETEUR (VIOLET/FUCHSIA)  */}
      {/* ==================================================================== */}
      {mainTab === 'inbox' && (
        <div
          className="rounded-2xl overflow-hidden border border-[#A855F7]/30 bg-[#120D1E] text-white shadow-2xl grid grid-cols-1 lg:grid-cols-12 min-h-[380px] sm:min-h-[560px]"
          style={{ maxHeight: 'calc(var(--sc-vv-h, 88dvh) - 8.5rem)' }}
        >
          {/* Colonne Gauche : Liste des discussions style ClipTok */}
          <div
            className={`lg:col-span-4 border-r border-[#A855F7]/20 bg-[#140F22] flex flex-col min-h-0 ${
              activeConv ? 'hidden lg:flex' : 'flex'
            }`}
          >
            <div className="p-3.5 space-y-2.5 border-b border-[#A855F7]/20 bg-[#130E20]">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-xl bg-gradient-to-br from-[#A855F7] via-[#C026D3] to-[#EC4899] flex items-center justify-center shadow-md shadow-fuchsia-600/35">
                    <MessageCircle className="w-4 h-4 text-white" />
                  </div>
                  <span className="text-sm font-black tracking-tight bg-gradient-to-r from-[#E9D5FF] via-[#F0ABFC] to-[#F472B6] bg-clip-text text-transparent">
                    ClipTok Pro
                  </span>
                </div>
                <span className="text-[10.5px] font-bold text-[#A79BC2]">{filteredConversations.length} conv.</span>
              </div>

              <div className="flex items-center bg-[#1D1631] border border-[#A855F7]/25 focus-within:border-[#D946EF] rounded-full px-3 py-1.5">
                <Search className="w-3.5 h-3.5 text-[#A79BC2] mr-2 shrink-0" />
                <input
                  value={convSearch}
                  onChange={(e) => setConvSearch(e.target.value)}
                  placeholder="Rechercher un client..."
                  className="flex-1 bg-transparent text-xs text-white placeholder-[#8B7FA6] outline-none min-w-0"
                />
                {convSearch && (
                  <button type="button" onClick={() => setConvSearch('')} className="text-[#A79BC2] hover:text-white cursor-pointer">
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                {(
                  [
                    { id: 'all', l: 'Toutes' },
                    { id: 'unread', l: 'Non lus' },
                    { id: 'favorites', l: 'Favoris ★' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setInboxFilter(f.id)}
                    className={`flex-1 py-1.5 rounded-full text-[11px] font-bold transition cursor-pointer ${
                      inboxFilter === f.id
                        ? 'bg-gradient-to-r from-[#9333EA] to-[#C026D3] text-white shadow'
                        : 'bg-[#1D1631] text-[#B4A7CF] hover:text-white'
                    }`}
                  >
                    {f.l}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[#A855F7]/10">
              {loadingConvs && conversations.length === 0 ? (
                <div className="p-8 flex items-center justify-center gap-2 text-xs text-[#A79BC2]">
                  <Loader2 className="w-4 h-4 animate-spin text-[#C026D3]" />
                  <span>Chargement ClipTok...</span>
                </div>
              ) : filteredConversations.length === 0 ? (
                <div className="p-8 text-center text-xs text-[#A79BC2]">Aucune conversation trouvée.</div>
              ) : (
                filteredConversations.map((c) => {
                  const isActive = activeConv?.id === c.id;
                  const peerName = c.peerName || 'Client StudyMarket';
                  const peerId = String(c.peerId || c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => openConv(c)}
                      className={`w-full px-3.5 py-3 text-left flex items-center gap-3 transition cursor-pointer ${
                        isActive
                          ? 'bg-gradient-to-r from-[#A855F7]/25 to-[#EC4899]/10 border-l-2 border-[#E879F9]'
                          : 'hover:bg-[#1C152F]'
                      }`}
                    >
                      <div className="relative shrink-0">
                        <div
                          className={`w-11 h-11 rounded-full overflow-hidden flex items-center justify-center font-black text-xs text-white bg-gradient-to-br ${getGradientForId(
                            peerId
                          )}`}
                        >
                          {c.peerAvatar ? (
                            <img src={c.peerAvatar} alt={peerName} className="w-full h-full object-cover" />
                          ) : (
                            getInitials(peerName)
                          )}
                        </div>
                        <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-[#22C55E] border-2 border-[#140F22]" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs sm:text-[13px] font-extrabold text-white truncate">{peerName}</span>
                          <span className="text-[10px] text-[#A79BC2] shrink-0">{formatShortTime(c.last_message_at || c.updated_at)}</span>
                        </div>
                        <div className="flex items-center justify-between gap-2 mt-0.5">
                          <span className="text-[11px] text-[#B4A7CF] truncate">
                            {c.last_message_text || 'Discussion ouverte'}
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            {c.isFavorite && <Star className="w-3 h-3 text-amber-400 fill-amber-400" />}
                            {Number(c.unreadCount || 0) > 0 && (
                              <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-gradient-to-r from-[#C026D3] to-[#EC4899] text-white text-[10px] font-black flex items-center justify-center">
                                {c.unreadCount}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Colonne Droite : Salle de discussion identique ClipTok */}
          <div
            className={`lg:col-span-8 flex flex-col min-h-0 ${activeConv ? 'flex' : 'hidden lg:flex'}`}
            style={CLIPTOK_CHAT_WALLPAPER_STYLE}
          >
            {!activeConv ? (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
                <div className="w-16 h-16 rounded-3xl bg-gradient-to-br from-[#A855F7]/25 via-[#C026D3]/20 to-[#EC4899]/25 border border-[#C084FC]/40 flex items-center justify-center text-[#F0ABFC] shadow-lg">
                  <MessageCircle className="w-8 h-8" />
                </div>
                <h3 className="text-sm font-black text-white">Messagerie ClipTok Boutique</h3>
                <p className="text-xs text-[#A79BC2] max-w-sm">
                  Sélectionnez une discussion client pour répondre en temps réel, envoyer des photos/vidéos ou partager une fiche produit.
                </p>
              </div>
            ) : (
              <>
                {/* Header discussion ClipTok */}
                <div className="px-3.5 py-2.5 bg-[#130E20]/95 backdrop-blur-md border-b border-[#A855F7]/25 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <button
                      type="button"
                      onClick={() => setActiveConv(null)}
                      className="lg:hidden p-1.5 rounded-xl text-[#E9D5FF] hover:bg-[#231A38] cursor-pointer"
                    >
                      <ArrowLeft className="w-5 h-5" />
                    </button>
                    <div className="relative shrink-0">
                      <div
                        className={`w-10 h-10 rounded-full overflow-hidden flex items-center justify-center font-black text-xs text-white bg-gradient-to-br ${getGradientForId(
                          String(activeConv.peerId || activeConv.id)
                        )}`}
                      >
                        {activeConv.peerAvatar ? (
                          <img src={activeConv.peerAvatar} alt="" className="w-full h-full object-cover" />
                        ) : (
                          getInitials(activeConv.peerName || 'Client')
                        )}
                      </div>
                      <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-[#22C55E] border-2 border-[#130E20]" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-extrabold text-white truncate">{activeConv.peerName || 'Client'}</div>
                      <div className="text-[11px] font-semibold text-[#B4A7CF] truncate">
                        {activeConv.peerPhone ? `Client • ${activeConv.peerPhone}` : 'Discussion directe ClipTok'}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {activeConv.peerPhone && (
                      <a
                        href={`tel:${activeConv.peerPhone}`}
                        className="p-2 rounded-xl bg-[#1E1733] hover:bg-[#2B2147] border border-[#A855F7]/30 text-[#D8B4FE]"
                        title={`Appeler ${activeConv.peerPhone}`}
                      >
                        <Phone className="w-3.5 h-3.5" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => setShareProdModal(true)}
                      className="px-2.5 py-1.5 rounded-xl bg-[#A855F7]/20 hover:bg-[#A855F7]/30 border border-[#A855F7]/40 text-[#F0ABFC] text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <ShoppingBag className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Produit</span>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await toggleClipTokFavorite(activeConv.id);
                        setActiveConv((prev: any) => (prev ? { ...prev, isFavorite: !prev.isFavorite } : prev));
                        loadConversations(true);
                        notify('Favori mis à jour.');
                      }}
                      className="p-2 rounded-xl bg-[#1E1733] hover:bg-[#2B2147] border border-[#A855F7]/30 cursor-pointer"
                      title="Favori"
                    >
                      <Star className={`w-3.5 h-3.5 text-amber-400 ${activeConv.isFavorite ? 'fill-amber-400' : ''}`} />
                    </button>
                  </div>
                </div>

                {/* Produit épinglé si la discussion provient d'un article */}
                {activeConv.productTitle && (
                  <div className="px-4 py-2 bg-[#1A132D]/95 border-b border-[#A855F7]/25 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {activeConv.productImage ? (
                        <img src={activeConv.productImage} alt="" className="w-8 h-8 rounded-lg object-contain bg-[#241B3E] p-0.5 shrink-0" />
                      ) : (
                        <ShoppingBag className="w-4 h-4 text-[#E879F9] shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="text-[11px] font-extrabold text-white truncate">{activeConv.productTitle}</div>
                        {activeConv.productPrice && <div className="text-[10.5px] font-black text-[#F0ABFC]">{activeConv.productPrice}</div>}
                      </div>
                    </div>
                    <span className="text-[10px] font-bold text-[#C4B5FD] px-2 py-0.5 rounded-full bg-[#A855F7]/20 shrink-0">
                      Article concerné
                    </span>
                  </div>
                )}

                {/* Barre Réponses rapides */}
                {data.quickReplies.length > 0 && (
                  <div className="px-3 py-1.5 bg-[#151024]/90 border-b border-[#A855F7]/15 flex items-center gap-1.5 overflow-x-auto">
                    {data.quickReplies.map((qr) => (
                      <button
                        key={qr.id}
                        type="button"
                        onClick={() => setDraft(qr.body)}
                        className="px-2.5 py-1 rounded-full bg-[#241B3E] hover:bg-[#312454] border border-[#A855F7]/35 text-[#E9D5FF] text-[10.5px] font-bold whitespace-nowrap cursor-pointer"
                      >
                        ⚡ {qr.title}
                      </button>
                    ))}
                  </div>
                )}

                {/* Fil de messages style ClipTok */}
                <div className="flex-1 overflow-y-auto px-3.5 sm:px-5 py-4 space-y-2.5 min-h-[260px]">
                  {loadingMsgs && messages.length === 0 ? (
                    <div className="h-full flex items-center justify-center gap-2 text-xs text-[#A79BC2]">
                      <Loader2 className="w-4 h-4 animate-spin text-[#C026D3]" />
                      <span>Chargement des messages...</span>
                    </div>
                  ) : (
                    messages.map((m, idx) => {
                      const isMine = m.sender_id === myActorUserId || m.sender_id === data.sellerId;
                      const prevChip = idx > 0 ? formatDateChip(messages[idx - 1].created_at) : '';
                      const curChip = formatDateChip(m.created_at);
                      const showChip = idx === 0 || curChip !== prevChip;

                      return (
                        <React.Fragment key={m.id}>
                          {showChip && (
                            <div className="flex justify-center py-1">
                              <span className="px-3 py-0.5 rounded-full bg-[#19132B]/90 border border-[#A855F7]/25 text-[10px] font-bold text-[#C4B5FD]">
                                {curChip}
                              </span>
                            </div>
                          )}
                          <div className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}>
                            <div
                              className={`max-w-[84%] sm:max-w-[70%] rounded-2xl px-3.5 py-2.5 shadow-md space-y-1.5 ${
                                isMine
                                  ? 'bg-gradient-to-br from-[#9333EA] via-[#A855F7] to-[#C026D3] text-white rounded-br-sm'
                                  : 'bg-[#1B152C] border border-[#A855F7]/25 text-[#F5F3FF] rounded-bl-sm'
                              }`}
                            >
                              {m.product_title && (
                                <div className="p-2 rounded-xl bg-black/25 border border-white/15 flex items-center gap-2">
                                  {m.product_image && (
                                    <img src={m.product_image} alt="" className="w-10 h-10 rounded-lg object-contain bg-[#241B3E] p-0.5 shrink-0" />
                                  )}
                                  <div className="min-w-0">
                                    <div className="text-xs font-extrabold text-white truncate">{m.product_title}</div>
                                    {m.product_price && <div className="text-[11px] font-black text-amber-300">{m.product_price}</div>}
                                  </div>
                                </div>
                              )}
                              {m.image_url && (
                                <button
                                  type="button"
                                  onClick={() => setZoomedImg(m.image_url)}
                                  className="block rounded-xl overflow-hidden border border-white/15 relative group cursor-zoom-in"
                                >
                                  <img src={m.image_url} alt="Photo" className="max-h-56 w-auto object-contain rounded-xl" />
                                  <span className="absolute bottom-2 right-2 p-1 rounded-lg bg-black/60 text-white opacity-0 group-hover:opacity-100 transition">
                                    <ZoomIn className="w-3.5 h-3.5" />
                                  </span>
                                </button>
                              )}
                              {m.body && <p className="text-[12.5px] leading-relaxed whitespace-pre-wrap break-words font-medium">{m.body}</p>}
                              <div className="flex items-center justify-end gap-1 text-[9.5px] opacity-80">
                                <span>{formatShortTime(m.created_at)}</span>
                                {isMine &&
                                  (m.is_read ? (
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
                  <div ref={endRef} />
                </div>

                {/* Aperçu photo avant envoi */}
                {pendingImage && (
                  <div className="px-4 py-2 bg-[#161026] border-t border-[#A855F7]/25 flex items-center gap-2">
                    <div className="relative inline-flex items-center gap-2 p-1.5 pr-7 rounded-xl bg-[#241B3E] border border-[#C084FC]/40">
                      <img src={pendingImage.base64} alt="" className="w-10 h-10 rounded-lg object-cover" />
                      <span className="text-[11px] font-semibold text-[#E9D5FF] max-w-[160px] truncate">{pendingImage.name}</span>
                      <button
                        type="button"
                        onClick={() => setPendingImage(null)}
                        className="absolute top-1 right-1 p-0.5 rounded-full bg-black/60 text-white hover:bg-rose-600 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                )}

                {/* Barre de saisie style ClipTok */}
                <form
                  onSubmit={handleSendMessage}
                  className="px-3 sm:px-4 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] bg-[#130E20]/95 border-t border-[#A855F7]/20 flex items-center gap-2"
                >
                  <button
                    type="button"
                    onClick={() => imgRef.current?.click()}
                    className="w-9 h-9 rounded-full bg-[#1E1733] hover:bg-[#2B2147] border border-[#A855F7]/30 text-[#D8B4FE] flex items-center justify-center shrink-0 cursor-pointer"
                    title="Joindre une photo (max 8 Mo)"
                  >
                    <ImageIcon className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={uploadingAttach}
                    onClick={() => docRef.current?.click()}
                    className="w-9 h-9 rounded-full bg-[#1E1733] hover:bg-[#2B2147] border border-[#A855F7]/30 text-[#F0ABFC] flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-50"
                    title="Joindre vidéo (≤60s) ou document (max 20 Mo)"
                  >
                    {uploadingAttach ? <Loader2 className="w-4 h-4 animate-spin" /> : <Paperclip className="w-4 h-4" />}
                  </button>
                  <input ref={imgRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => handlePickPhoto(e.target.files?.[0] || null)} />
                  <input ref={docRef} type="file" accept="video/*,.pdf,.doc,.docx" className="hidden" onChange={(e) => handleSendDocumentOrVideo(e.target.files?.[0] || null)} />
                  <input
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    placeholder="Écrire sur ClipTok..."
                    className="flex-1 bg-[#1D1631] border border-[#A855F7]/25 focus:border-[#D946EF] rounded-full px-4 py-2 text-xs text-white placeholder-[#8B7FA6] outline-none min-w-0"
                  />
                  <button
                    type="submit"
                    disabled={sending || (!draft.trim() && !pendingImage)}
                    className="w-9 h-9 rounded-full bg-gradient-to-br from-[#A855F7] via-[#C026D3] to-[#EC4899] text-white flex items-center justify-center shrink-0 shadow-md cursor-pointer disabled:opacity-40"
                  >
                    {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  </button>
                </form>
              </>
            )}
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* ONGLET 2 : CRM (CLIENTS RÉELS, RECHERCHE, SEGMENTS & GROUPES)        */}
      {/* ==================================================================== */}
      {mainTab === 'crm' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={crmSearch}
                onChange={(e) => setCrmSearch(e.target.value)}
                placeholder="Rechercher un client par nom, téléphone ou produit..."
                className={`${sellerInputClass(isDark)} pl-8`}
              />
            </div>
          </div>

          {/* Groupes personnalisés cliquables (filtrage + suppression) */}
          {data.customerGroups.length > 0 && (
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setSelectedGroupId('all')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold shrink-0 cursor-pointer border ${
                  selectedGroupId === 'all'
                    ? 'bg-orange-500 text-white border-orange-500'
                    : isDark
                    ? 'bg-[#161b29] border-white/10 text-slate-300'
                    : 'bg-white border-slate-200 text-slate-600'
                }`}
              >
                Tous les groupes
              </button>
              {data.customerGroups.map((g) => (
                <div
                  key={g.id}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs shrink-0 ${
                    selectedGroupId === g.id
                      ? 'bg-orange-500/20 border-orange-500 text-orange-400'
                      : 'bg-orange-500/10 border-orange-500/25 text-orange-300'
                  }`}
                >
                  <button type="button" onClick={() => setSelectedGroupId(g.id)} className="font-black cursor-pointer">
                    {g.name} <span className="opacity-75 font-bold">({g.customer_ids.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteGroup(g.id)}
                    className="p-0.5 hover:text-rose-400 cursor-pointer"
                    title="Supprimer ce groupe"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Filtres segments */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {[
              { id: 'all', l: `Tous (${crmCustomers.length})` },
              { id: 'vip', l: 'Clients VIP' },
              { id: 'regular', l: 'Réguliers' },
              { id: 'new', l: 'Nouveaux / Abonnés' },
              { id: 'inactive', l: 'Inactifs (>45j)' },
            ].map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setCrmSegment(s.id as any)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer ${
                  crmSegment === s.id ? 'bg-orange-500 text-white' : isDark ? 'bg-[#161b29] text-slate-400' : 'bg-white border border-slate-200'
                }`}
              >
                {s.l}
              </button>
            ))}
          </div>

          {filteredCrmCustomers.length === 0 ? (
            <SellerCard isDark={isDark} className="p-8 text-center text-xs opacity-65">
              Aucun client trouvé dans ce filtre.
            </SellerCard>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {filteredCrmCustomers.map((c) => (
                <SellerCard key={c.id} isDark={isDark} className="p-4 flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-black truncate">{c.name}</span>
                      <span className="px-2 py-0.5 rounded-full bg-orange-500/15 text-orange-400 text-[9.5px] font-black uppercase">
                        {c.segment}
                      </span>
                      {c.isFollower && (
                        <span className="px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-400 text-[9.5px] font-bold">
                          Abonné
                        </span>
                      )}
                    </div>
                    <div className="text-xs opacity-75">
                      {c.ordersCount} commande(s) valide(s) • Total dépensé :{' '}
                      <strong className="text-emerald-400">{formatFcfa(c.totalSpent)}</strong>
                    </div>
                    <div className="text-[10.5px] opacity-65 flex flex-wrap items-center gap-x-2">
                      {c.phone && (
                        <a href={`tel:${c.phone}`} className="text-sky-400 hover:underline font-semibold">
                          📞 {c.phone}
                        </a>
                      )}
                      <span>Dernière activité : {new Date(c.lastOrderAt).toLocaleDateString('fr-FR')}</span>
                      {c.favProducts.length > 0 && <span>• {c.favProducts[0]}</span>}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      const res: any = await openClipTokConversation({ targetUserId: c.id, targetName: c.name, targetPhone: c.phone });
                      await loadConversations(true);
                      if (res?.conversation) openConv(res.conversation);
                      setMainTab('inbox');
                      notify(`Discussion ClipTok ouverte avec ${c.name}.`);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-[#A855F7]/20 hover:bg-[#A855F7]/30 text-[#E879F9] border border-[#A855F7]/35 text-xs font-bold shrink-0 cursor-pointer"
                  >
                    ClipTok
                  </button>
                </SellerCard>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Lightbox zoom photo ClipTok */}
      {zoomedImg && (
        <div
          className="fixed inset-0 z-[100050] bg-black/85 flex items-center justify-center p-4"
          onClick={() => setZoomedImg(null)}
        >
          <img src={zoomedImg} alt="Zoom" className="max-h-[88vh] max-w-[92vw] rounded-2xl object-contain" />
        </div>
      )}

      {/* Modales Partager Produit, Réponses Rapides, Groupe Clients */}
      <SellerModal open={shareProdModal} onClose={() => setShareProdModal(false)} title="Partager une fiche produit" isDark={isDark} maxWidthClass="max-w-md">
        <div className="space-y-2 max-h-80 overflow-y-auto">
          {data.products.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => handleShareProductCard(p.id)}
              className="w-full p-2.5 rounded-xl bg-white/5 hover:bg-orange-500/15 flex items-center justify-between text-xs cursor-pointer"
            >
              <span className="font-bold truncate pr-2">{p.title}</span>
              <span className="font-mono text-orange-400 shrink-0">{formatFcfa(p.price_num)}</span>
            </button>
          ))}
        </div>
      </SellerModal>

      <SellerModal open={quickReplyModal} onClose={() => setQuickReplyModal(false)} title="Gérer mes réponses rapides" isDark={isDark} maxWidthClass="max-w-md">
        <form onSubmit={saveQuickReply} className="space-y-3">
          <div className="grid grid-cols-3 gap-2">
            <input required value={qrShortcut} onChange={(e) => setQrShortcut(e.target.value)} placeholder="/code" className={sellerInputClass(isDark)} />
            <input required value={qrTitle} onChange={(e) => setQrTitle(e.target.value)} placeholder="Titre court" className={`col-span-2 ${sellerInputClass(isDark)}`} />
          </div>
          <textarea required rows={3} value={qrBody} onChange={(e) => setQrBody(e.target.value)} placeholder="Texte de la réponse prédéfinie..." className={sellerInputClass(isDark)} />
          <div className="flex justify-end">
            <button type="submit" className="px-4 py-2 rounded-xl bg-orange-500 text-white text-xs font-extrabold cursor-pointer">
              Enregistrer
            </button>
          </div>
        </form>
        {data.quickReplies.length > 0 && (
          <div className="mt-4 pt-3 border-t border-white/10 space-y-1.5">
            {data.quickReplies.map((qr) => (
              <div key={qr.id} className="flex items-center justify-between text-xs p-2 rounded-lg bg-white/5">
                <span className="truncate"><strong>{qr.title}</strong> : {qr.body}</span>
                <button
                  type="button"
                  onClick={async () => {
                    await SellerCenterAPI.deleteQuickReply(qr.id);
                    onRefresh();
                  }}
                  className="text-rose-400 p-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </SellerModal>

      <SellerModal open={groupModal} onClose={() => setGroupModal(false)} title="Créer un groupe de clients" subtitle="Ex : Clients fidèles, Acheteurs fournitures..." isDark={isDark} maxWidthClass="max-w-md">
        <form onSubmit={saveGroup} className="space-y-3">
          <input required value={grpName} onChange={(e) => setGrpName(e.target.value)} placeholder="Nom du groupe *" className={sellerInputClass(isDark)} />
          <input value={grpDesc} onChange={(e) => setGrpDesc(e.target.value)} placeholder="Description" className={sellerInputClass(isDark)} />
          <div className="max-h-40 overflow-y-auto space-y-1 border border-white/10 rounded-xl p-2">
            {crmCustomers.length === 0 ? (
              <div className="text-xs opacity-60 py-2 text-center">Aucun client encore enregistré.</div>
            ) : (
              crmCustomers.map((c) => (
                <label key={c.id} className="flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={grpMembers.includes(c.id)}
                    onChange={(e) => setGrpMembers((p) => (e.target.checked ? [...p, c.id] : p.filter((x) => x !== c.id)))}
                    className="accent-orange-500"
                  />
                  <span>{c.name} ({c.ordersCount} cmd)</span>
                </label>
              ))
            )}
          </div>
          <div className="flex justify-end">
            <button type="submit" className="px-4 py-2 rounded-xl bg-orange-500 text-white text-xs font-extrabold cursor-pointer">
              Créer le groupe
            </button>
          </div>
        </form>
      </SellerModal>
    </div>
  );
};
