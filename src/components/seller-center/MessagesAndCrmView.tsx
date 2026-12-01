/**
 * Messages, Discussions Professionnelles (ClipTok D1) & Gestion des Clients (CRM)
 * (Pages 27–28 du Cahier des Charges)
 */
import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  MessageSquare,
  Users,
  Search,
  Send,
  Image as ImageIcon,
  Paperclip,
  Package,
  Zap,
  Star,
  Plus,
  ArrowLeft,
  Trash2,
  UserPlus,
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
import { SellerCenterAPI, formatFcfa, uploadSellerFileToR2 } from '../../services/sellerCenterApi';

interface Props {
  data: SellerBootstrapData;
  isDark: boolean;
  onRefresh: () => void;
  notify: (msg: string) => void;
}

export const MessagesAndCrmView: React.FC<Props> = ({ data, isDark, onRefresh, notify }) => {
  const [mainTab, setMainTab] = useState<'inbox' | 'crm'>('inbox');
  const [inboxFilter, setInboxFilter] = useState<'all' | 'unread' | 'archived'>('all');
  const [convSearch, setConvSearch] = useState('');
  const [conversations, setConversations] = useState<any[]>([]);
  const [activeConv, setActiveConv] = useState<any | null>(null);
  const [messages, setMessages] = useState<any[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);

  const [shareProdModal, setShareProdModal] = useState(false);
  const [quickReplyModal, setQuickReplyModal] = useState(false);
  const [qrShortcut, setQrShortcut] = useState('/promo');
  const [qrTitle, setQrTitle] = useState('');
  const [qrBody, setQrBody] = useState('');

  // CRM State
  const [crmSegment, setCrmSegment] = useState<'all' | 'regular' | 'new' | 'vip' | 'inactive'>('all');
  const [groupModal, setGroupModal] = useState(false);
  const [grpName, setGrpName] = useState('');
  const [grpDesc, setGrpDesc] = useState('');
  const [grpMembers, setGrpMembers] = useState<string[]>([]);

  const imgRef = useRef<HTMLInputElement>(null);
  const docRef = useRef<HTMLInputElement>(null);

  const loadConversations = async () => {
    try {
      const res: any = await fetchClipTokConversations();
      if (res?.success && Array.isArray(res.conversations)) {
        setConversations(res.conversations);
      }
    } catch {}
  };

  useEffect(() => {
    loadConversations();
  }, []);

  const openConv = async (conv: any) => {
    setActiveConv(conv);
    try {
      const res: any = await fetchClipTokMessages(conv.id);
      if (res?.success && Array.isArray(res.messages)) {
        setMessages(res.messages);
        loadConversations();
      }
    } catch {}
  };

  const handleSendText = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!activeConv || !draft.trim() || sending) return;
    setSending(true);
    try {
      await sendClipTokMessage(activeConv.id, { body: draft.trim() });
      setDraft('');
      await openConv(activeConv);
    } catch (err: any) {
      notify(err.message || 'Erreur envoi message');
    } finally {
      setSending(false);
    }
  };

  const handleSendPhoto = async (file: File | null) => {
    if (!file || !activeConv) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        await sendClipTokMessage(activeConv.id, {
          imageBase64: String(ev.target?.result || ''),
          imageName: file.name,
        });
        notify('Photo envoyée au client !');
        await openConv(activeConv);
      } catch (err: any) {
        notify(err.message || 'Erreur envoi photo');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSendDocumentOrVideo = async (file: File | null) => {
    if (!file || !activeConv) return;
    try {
      const uploaded = await uploadSellerFileToR2(file, file.type.startsWith('video/') ? 'videos' : 'proofs');
      await sendClipTokMessage(activeConv.id, {
        body: `📎 ${file.name} : ${uploaded.url}`,
      });
      notify('Fichier / vidéo envoyé dans la discussion !');
      await openConv(activeConv);
    } catch (err: any) {
      notify(err.message || 'Échec envoi fichier');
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
      notify('Fiche produit partagée directement dans la discussion !');
      await openConv(activeConv);
    } catch (err: any) {
      notify(err.message);
    }
  };

  // Construction du CRM client réel à partir des commandes + abonnés
  const crmCustomers = useMemo(() => {
    const map = new Map<
      string,
      {
        id: string;
        name: string;
        phone: string;
        ordersCount: number;
        totalSpent: number;
        lastOrderAt: string;
        favProducts: string[];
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
        ordersCount: 0,
        totalSpent: 0,
        lastOrderAt: o.created_at,
        favProducts: [],
        segment: 'new',
      };
      cur.ordersCount += 1;
      cur.totalSpent += Number(o.total_amount || 0);
      if (new Date(o.created_at).getTime() > new Date(cur.lastOrderAt).getTime()) cur.lastOrderAt = o.created_at;
      if (o.product_title && !cur.favProducts.includes(o.product_title)) cur.favProducts.push(o.product_title);
      map.set(cid, cur);
    }

    for (const f of data.followers) {
      if (!map.has(f.user_id)) {
        map.set(f.user_id, {
          id: f.user_id,
          name: `Abonné ${f.user_id.slice(0, 6)}`,
          phone: '',
          ordersCount: 0,
          totalSpent: 0,
          lastOrderAt: f.created_at,
          favProducts: [],
          segment: 'new',
        });
      }
    }

    return Array.from(map.values()).map((c) => {
      const daysSince = Math.floor((now - new Date(c.lastOrderAt).getTime()) / 86400000);
      let segment: 'vip' | 'regular' | 'new' | 'inactive' = 'new';
      if (c.totalSpent >= 50000 || c.ordersCount >= 5) segment = 'vip';
      else if (c.ordersCount >= 2) segment = 'regular';
      else if (daysSince > 45) segment = 'inactive';
      return { ...c, segment };
    });
  }, [data.orders, data.followers]);

  const filteredConversations = conversations.filter((c) => {
    const q = convSearch.trim().toLowerCase();
    const otherName = String(c.peerName || c.participant_a_name || c.participant_b_name || '').toLowerCase();
    if (q && !otherName.includes(q) && !String(c.last_message_text || '').toLowerCase().includes(q)) return false;
    if (inboxFilter === 'unread') return Number(c.unreadCount || 0) > 0;
    if (inboxFilter === 'archived') return Boolean(c.isFavorite);
    return true;
  });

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
      notify(err.message);
    }
  };

  const saveGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await SellerCenterAPI.saveCustomerGroup({ name: grpName, description: grpDesc, customer_ids: grpMembers });
      setGroupModal(false);
      setGrpName('');
      setGrpDesc('');
      setGrpMembers([]);
      notify('Groupe de clients enregistré !');
      onRefresh();
    } catch (err: any) {
      notify(err.message);
    }
  };

  return (
    <div className="space-y-4 animate-fadeIn">
      {/* Bascule Messagerie / CRM */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMainTab('inbox')}
            className={`px-3.5 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 cursor-pointer ${
              mainTab === 'inbox' ? 'bg-orange-500 text-white' : isDark ? 'bg-[#161b29] text-slate-300' : 'bg-white border border-slate-200'
            }`}
          >
            <MessageSquare className="w-4 h-4" />
            <span>Messagerie ({conversations.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setMainTab('crm')}
            className={`px-3.5 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 cursor-pointer ${
              mainTab === 'crm' ? 'bg-orange-500 text-white' : isDark ? 'bg-[#161b29] text-slate-300' : 'bg-white border border-slate-200'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>Gestion des clients — CRM ({crmCustomers.length})</span>
          </button>
        </div>

        {mainTab === 'inbox' ? (
          <button
            type="button"
            onClick={() => setQuickReplyModal(true)}
            className="px-3 py-1.5 rounded-xl bg-orange-500/15 text-orange-400 border border-orange-500/30 text-xs font-bold flex items-center gap-1 cursor-pointer"
          >
            <Zap className="w-3.5 h-3.5" />
            <span>+ Réponse rapide</span>
          </button>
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
      {/* ONGLET 1 : MESSAGERIE PROFESSIONNELLE */}
      {/* ==================================================================== */}
      {mainTab === 'inbox' && (
        <SellerCard isDark={isDark} className="grid grid-cols-1 lg:grid-cols-12 min-h-[520px] overflow-hidden">
          {/* Colonne Conversations */}
          <div className={`lg:col-span-4 border-r flex flex-col ${activeConv ? 'hidden lg:flex' : 'flex'} ${isDark ? 'border-[#1f2636]' : 'border-slate-200'}`}>
            <div className="p-3 space-y-2 border-b border-white/10">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={convSearch}
                  onChange={(e) => setConvSearch(e.target.value)}
                  placeholder="Rechercher une discussion..."
                  className={`${sellerInputClass(isDark)} pl-8`}
                />
              </div>
              <div className="flex gap-1">
                {[
                  { id: 'all', l: 'Toutes' },
                  { id: 'unread', l: 'Non lus' },
                  { id: 'archived', l: 'Favoris / Archivées' },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setInboxFilter(f.id as any)}
                    className={`flex-1 py-1 rounded-lg text-[10.5px] font-bold cursor-pointer ${
                      inboxFilter === f.id ? 'bg-orange-500 text-white' : 'bg-white/5 opacity-75'
                    }`}
                  >
                    {f.l}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-white/5">
              {filteredConversations.length === 0 ? (
                <div className="p-6 text-center text-xs opacity-60">Aucune conversation acheteur trouvée.</div>
              ) : (
                filteredConversations.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => openConv(c)}
                    className={`w-full p-3 text-left flex items-center justify-between gap-2 transition cursor-pointer ${
                      activeConv?.id === c.id ? 'bg-orange-500/15' : 'hover:bg-white/5'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold truncate">{c.peerName || 'Acheteur DKD'}</div>
                      <div className="text-[11px] opacity-65 truncate">{c.last_message_text || 'Discussion ouverte'}</div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {Number(c.unreadCount || 0) > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full bg-orange-500 text-white text-[9.5px] font-black">
                          {c.unreadCount}
                        </span>
                      )}
                      {c.isFavorite && <Star className="w-3.5 h-3.5 text-amber-400 fill-amber-400" />}
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>

          {/* Zone Chat Active */}
          <div className={`lg:col-span-8 flex flex-col ${activeConv ? 'flex' : 'hidden lg:flex'}`}>
            {!activeConv ? (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-xs opacity-65 gap-2">
                <MessageSquare className="w-10 h-10 text-orange-400 opacity-60" />
                <div>Sélectionnez une discussion client pour répondre, envoyer des photos/vidéos ou partager une fiche produit.</div>
              </div>
            ) : (
              <>
                <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={() => setActiveConv(null)} className="lg:hidden p-1.5 rounded-lg bg-white/10 cursor-pointer">
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                    <div>
                      <div className="text-xs font-black">{activeConv.peerName || 'Client DKD'}</div>
                      <div className="text-[10px] opacity-60">{activeConv.peerPhone || 'Discussion directe ClipTok'}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShareProdModal(true)}
                      className="px-2.5 py-1.5 rounded-xl bg-orange-500/15 text-orange-400 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Package className="w-3.5 h-3.5" /> Partager produit
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await toggleClipTokFavorite(activeConv.id);
                        loadConversations();
                        notify('Statut favori / archive mis à jour.');
                      }}
                      className="p-2 rounded-xl bg-white/5 hover:bg-white/10 cursor-pointer"
                      title="Archiver / Favori"
                    >
                      <Star className="w-3.5 h-3.5 text-amber-400" />
                    </button>
                  </div>
                </div>

                {/* Réponses rapides prédéfinies */}
                <div className="px-3 py-2 border-b border-white/5 flex items-center gap-1.5 overflow-x-auto">
                  {data.quickReplies.map((qr) => (
                    <button
                      key={qr.id}
                      type="button"
                      onClick={() => setDraft(qr.body)}
                      className="px-2.5 py-1 rounded-full bg-orange-500/10 border border-orange-500/25 text-orange-300 text-[10.5px] font-bold whitespace-nowrap cursor-pointer"
                    >
                      ⚡ {qr.title}
                    </button>
                  ))}
                </div>

                <div className="flex-1 overflow-y-auto p-4 space-y-2.5 max-h-[340px]">
                  {messages.map((m) => {
                    const isMine = m.sender_id === data.sellerId;
                    return (
                      <div key={m.id} className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}>
                        <div className={`max-w-[82%] rounded-2xl p-3 text-xs space-y-1.5 ${isMine ? 'bg-orange-500 text-white' : 'bg-white/10'}`}>
                          {m.image_url && <img src={m.image_url} alt="" className="rounded-xl max-h-48 object-cover" />}
                          {m.product_title && (
                            <div className="p-2 rounded-xl bg-black/25 text-[11px] font-bold">
                              📦 {m.product_title} — {m.product_price}
                            </div>
                          )}
                          {m.body && <div className="whitespace-pre-line">{m.body}</div>}
                          <div className="text-[9.5px] opacity-65 text-right">{new Date(m.created_at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <form onSubmit={handleSendText} className="p-3 border-t border-white/10 flex items-center gap-2">
                  <button type="button" onClick={() => imgRef.current?.click()} className="p-2 rounded-xl bg-white/5 hover:bg-white/10 cursor-pointer" title="Envoyer une photo">
                    <ImageIcon className="w-4 h-4 text-orange-400" />
                  </button>
                  <button type="button" onClick={() => docRef.current?.click()} className="p-2 rounded-xl bg-white/5 hover:bg-white/10 cursor-pointer" title="Envoyer vidéo / document">
                    <Paperclip className="w-4 h-4 text-sky-400" />
                  </button>
                  <input ref={imgRef} type="file" accept="image/*" className="hidden" onChange={(e) => handleSendPhoto(e.target.files?.[0] || null)} />
                  <input ref={docRef} type="file" accept="video/*,.pdf,.doc,.docx" className="hidden" onChange={(e) => handleSendDocumentOrVideo(e.target.files?.[0] || null)} />
                  <input
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    placeholder="Répondre au client..."
                    className={`flex-1 ${sellerInputClass(isDark)}`}
                  />
                  <button type="submit" disabled={sending || !draft.trim()} className="p-2.5 rounded-xl bg-orange-500 text-white cursor-pointer disabled:opacity-40">
                    <Send className="w-4 h-4" />
                  </button>
                </form>
              </>
            )}
          </div>
        </SellerCard>
      )}

      {/* ==================================================================== */}
      {/* ONGLET 2 : CRM (CLIENTS, SEGMENTS & GROUPES PERSONNALISÉS) */}
      {/* ==================================================================== */}
      {mainTab === 'crm' && (
        <div className="space-y-4">
          {/* Groupes personnalisés */}
          {data.customerGroups.length > 0 && (
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {data.customerGroups.map((g) => (
                <div key={g.id} className="px-3 py-2 rounded-xl bg-orange-500/10 border border-orange-500/30 text-xs shrink-0">
                  <span className="font-black text-orange-400">{g.name}</span>
                  <span className="ml-2 opacity-75">({g.customer_ids.length} clients)</span>
                </div>
              ))}
            </div>
          )}

          {/* Filtres segments */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {[
              { id: 'all', l: 'Tous les clients' },
              { id: 'vip', l: 'Clients VIP' },
              { id: 'regular', l: 'Clients réguliers' },
              { id: 'new', l: 'Nouveaux clients' },
              { id: 'inactive', l: 'Clients inactifs' },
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

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {crmCustomers
              .filter((c) => crmSegment === 'all' || c.segment === crmSegment)
              .map((c) => (
                <SellerCard key={c.id} isDark={isDark} className="p-4 flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-black truncate">{c.name}</span>
                      <span className="px-2 py-0.5 rounded-full bg-orange-500/15 text-orange-400 text-[9.5px] font-black uppercase">
                        {c.segment}
                      </span>
                    </div>
                    <div className="text-xs opacity-75">
                      {c.ordersCount} cmd • Total dépensé : <strong className="text-emerald-400">{formatFcfa(c.totalSpent)}</strong>
                    </div>
                    <div className="text-[10.5px] opacity-60">
                      Dernière activité : {new Date(c.lastOrderAt).toLocaleDateString('fr-FR')} {c.favProducts.length ? `• Préféré : ${c.favProducts[0]}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await openClipTokConversation({ targetUserId: c.id, targetName: c.name, targetPhone: c.phone });
                      await loadConversations();
                      setMainTab('inbox');
                      notify(`Discussion ouverte avec ${c.name}.`);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-orange-500/15 text-orange-400 text-xs font-bold shrink-0 cursor-pointer"
                  >
                    Contacter
                  </button>
                </SellerCard>
              ))}
          </div>
        </div>
      )}

      {/* Modales Partager Produit, Réponse Rapide, Groupe Clients */}
      <SellerModal open={shareProdModal} onClose={() => setShareProdModal(false)} title="Partager une fiche produit" isDark={isDark} maxWidthClass="max-w-md">
        <div className="space-y-2">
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
          <div className="flex justify-end"><button type="submit" className="px-4 py-2 rounded-xl bg-orange-500 text-white text-xs font-extrabold cursor-pointer">Enregistrer</button></div>
        </form>
        {data.quickReplies.length > 0 && (
          <div className="mt-4 pt-3 border-t border-white/10 space-y-1.5">
            {data.quickReplies.map((qr) => (
              <div key={qr.id} className="flex items-center justify-between text-xs p-2 rounded-lg bg-white/5">
                <span className="truncate"><strong>{qr.title}</strong> : {qr.body}</span>
                <button type="button" onClick={async () => { await SellerCenterAPI.deleteQuickReply(qr.id); onRefresh(); }} className="text-rose-400 p-1 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
              </div>
            ))}
          </div>
        )}
      </SellerModal>

      <SellerModal open={groupModal} onClose={() => setGroupModal(false)} title="Créer un groupe de clients" subtitle="Ex: Clients fidèles, Intéressés par les chaussures..." isDark={isDark} maxWidthClass="max-w-md">
        <form onSubmit={saveGroup} className="space-y-3">
          <input required value={grpName} onChange={(e) => setGrpName(e.target.value)} placeholder="Nom du groupe *" className={sellerInputClass(isDark)} />
          <input value={grpDesc} onChange={(e) => setGrpDesc(e.target.value)} placeholder="Description" className={sellerInputClass(isDark)} />
          <div className="max-h-40 overflow-y-auto space-y-1 border border-white/10 rounded-xl p-2">
            {crmCustomers.map((c) => (
              <label key={c.id} className="flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={grpMembers.includes(c.id)}
                  onChange={(e) => setGrpMembers((p) => (e.target.checked ? [...p, c.id] : p.filter((x) => x !== c.id)))}
                  className="accent-orange-500"
                />
                <span>{c.name} ({c.ordersCount} cmd)</span>
              </label>
            ))}
          </div>
          <div className="flex justify-end"><button type="submit" className="px-4 py-2 rounded-xl bg-orange-500 text-white text-xs font-extrabold cursor-pointer">Créer le groupe</button></div>
        </form>
      </SellerModal>
    </div>
  );
};
