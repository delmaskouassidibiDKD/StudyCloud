/**
 * Messagerie ClipTok Business Vendeur (composant 100 % unifié avec ClipTokView)
 * + Gestion Clients (CRM) avec vrais noms d'abonnés, exclusion commandes annulées,
 *   recherche, filtrage par groupes personnalisés & suppression de groupes.
 */
import React, { useState, useMemo } from 'react';
import {
  MessageCircle,
  Users,
  Search,
  Zap,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { SellerCard, SellerModal, sellerInputClass } from './SellerUiPrimitives';
import type { SellerBootstrapData } from './types';
import { ClipTokView, type ClipTokInitialTarget } from '../ClipTokView';
import { ClipChatLogo } from '../ClipChatLogo';
import type { MarketplaceProductItem } from '../MarketplaceStorefront';
import { SellerCenterAPI, formatFcfa } from '../../services/sellerCenterApi';

interface Props {
  data: SellerBootstrapData;
  isDark: boolean;
  onRefresh: () => void;
  notify: (msg: string) => void;
}

export const MessagesAndCrmView: React.FC<Props> = ({ data, isDark, onRefresh, notify }) => {
  const [mainTab, setMainTab] = useState<'inbox' | 'crm'>('inbox');
  const [convCount, setConvCount] = useState<number>(0);
  const [unreadTotal, setUnreadTotal] = useState<number>(0);
  const [clipTokTarget, setClipTokTarget] = useState<ClipTokInitialTarget | null>(null);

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

  // Identifiant de l'utilisateur connecté (propriétaire OU collaborateur) pour aligner correctement les bulles
  const myActorUserId = useMemo(() => {
    if (data.accessContext?.actorUserId) return data.accessContext.actorUserId;
    if (typeof localStorage !== 'undefined') return localStorage.getItem('unifolder_user_id') || data.sellerId;
    return data.sellerId;
  }, [data.accessContext?.actorUserId, data.sellerId]);

  // Adapte les produits de la boutique au format MarketplaceProductItem pour l'onglet Produits de ClipTokView
  const sellerProductsForClipTok = useMemo<MarketplaceProductItem[]>(() => {
    const shopName = String(data.shopProfile?.shop_name || data.shopProfile?.name || 'Ma Boutique');
    const shopAvatar = String(data.shopProfile?.avatar_url || data.shopProfile?.logo_url || '');
    const shopPhone = String(data.shopProfile?.phone || data.shopProfile?.whatsapp || '');
    return (data.products || []).map((p: any) => ({
      id: String(p.id),
      title: String(p.title || ''),
      description: String(p.description || ''),
      category: String(p.category || ''),
      price: String(p.price || formatFcfa(Number(p.price_num || 0))),
      priceNum: Number(p.price_num || 0),
      imageUrl: p.imageUrl || p.image_url || '',
      imageUrls: Array.isArray(p.imageUrls)
        ? p.imageUrls
        : Array.isArray(p.image_urls)
        ? p.image_urls
        : p.imageUrl || p.image_url
        ? [p.imageUrl || p.image_url]
        : [],
      sellerId: data.sellerId,
      seller_id: data.sellerId,
      sellerName: shopName,
      seller_name: shopName,
      sellerAvatarUrl: shopAvatar,
      seller_avatar_url: shopAvatar,
      sellerPhone: shopPhone,
      seller_phone: shopPhone,
    })) as unknown as MarketplaceProductItem[];
  }, [data.products, data.shopProfile, data.sellerId]);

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
      {/* Bascule ClipTok Business / CRM */}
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
            <ClipChatLogo className="w-4 h-4 rounded-[5px]" />
            <span>ClipChat{convCount > 0 ? ` (${convCount})` : ''}</span>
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
          <button
            type="button"
            onClick={() => setQuickReplyModal(true)}
            className="px-3 py-1.5 rounded-xl bg-[#A855F7]/15 text-[#E879F9] border border-[#A855F7]/35 text-xs font-bold flex items-center gap-1 cursor-pointer"
          >
            <Zap className="w-3.5 h-3.5" />
            <span>Réponses rapides ({data.quickReplies.length})</span>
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
      {/* ONGLET 1 : EXACTEMENT LA MÊME APPLICATION CLIPTOK BUSINESS           */}
      {/* ==================================================================== */}
      {mainTab === 'inbox' && (
        <ClipTokView
          isOpen={true}
          embedded={true}
          actorUserId={myActorUserId}
          sellerQuickReplies={data.quickReplies}
          productsList={sellerProductsForClipTok}
          initialTarget={clipTokTarget}
          onClose={() => {}}
          onUnreadChange={setUnreadTotal}
          onConversationsCountChange={setConvCount}
          triggerToast={notify}
        />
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
                    onClick={() => {
                      setClipTokTarget({
                        targetUserId: c.id,
                        targetName: c.name,
                        targetAvatar: c.avatar,
                        targetPhone: c.phone,
                        targetRole: 'client',
                      });
                      setMainTab('inbox');
                      notify(`Discussion ClipChat ouverte avec ${c.name}.`);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-[#A855F7]/20 hover:bg-[#A855F7]/30 text-[#E879F9] border border-[#A855F7]/35 text-xs font-bold shrink-0 cursor-pointer flex items-center gap-1.5"
                  >
                    <ClipChatLogo className="w-4 h-4 rounded-[5px]" />
                    <span>ClipChat</span>
                  </button>
                </SellerCard>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Modales Réponses Rapides & Groupe Clients */}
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
