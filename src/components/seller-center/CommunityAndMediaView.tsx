/**
 * Fidélisation & Communauté (Page 33) + Vidéos (<= 60s / 7 jours) & Lives Commerciaux (Pages 34–35)
 */
import React, { useState, useRef } from 'react';
import {
  Users,
  Heart,
  Share2,
  Megaphone,
  Gift,
  Video,
  Radio,
  Plus,
  Pin,
  Trash2,
  Upload,
  Loader2,
  Play,
  Square,
  MessageSquare,
  Clock,
} from 'lucide-react';
import { EmptySellerState, SellerCard, SellerModal, sellerInputClass } from './SellerUiPrimitives';
import type { SellerBootstrapData, SellerLive } from './types';
import {
  SellerCenterAPI,
  formatFcfa,
  getVideoDurationSeconds,
  uploadSellerFileToR2,
} from '../../services/sellerCenterApi';

interface Props {
  mode: 'loyalty' | 'videos_lives';
  data: SellerBootstrapData;
  isDark: boolean;
  onRefresh: () => void;
  notify: (msg: string) => void;
}

export const CommunityAndMediaView: React.FC<Props> = ({ mode, data, isDark, onRefresh, notify }) => {
  // Communauté & Annonces boutique (100 % visibles sur la vitrine acheteur)
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annKind, setAnnKind] = useState<'announcement' | 'new_arrival' | 'subscriber_offer'>('announcement');
  const [annProductId, setAnnProductId] = useState('');
  const [publishingAnn, setPublishingAnn] = useState(false);

  // Vidéos & Lives
  const [mediaTab, setMediaTab] = useState<'videos' | 'lives'>('videos');
  const [vidModal, setVidModal] = useState(false);
  const [vidTitle, setVidTitle] = useState('');
  const [vidDesc, setVidDesc] = useState('');
  const [vidUrl, setVidUrl] = useState('');
  const [vidDur, setVidDur] = useState(30);
  const [vidProdId, setVidProdId] = useState(data.products[0]?.id || '');
  const [uploadingVid, setUploadingVid] = useState(false);
  const vidFileRef = useRef<HTMLInputElement>(null);

  const [liveModal, setLiveModal] = useState(false);
  const [liveTitle, setLiveTitle] = useState('');
  const [liveDate, setLiveDate] = useState('');
  const [liveProdIds, setLiveProdIds] = useState<string[]>([]);
  const [activeLiveRoom, setActiveLiveRoom] = useState<SellerLive | null>(null);
  const [liveReply, setLiveReply] = useState('');

  const handlePublishAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!annTitle.trim() || !annBody.trim()) return;
    setPublishingAnn(true);
    try {
      await SellerCenterAPI.publishAnnouncement({
        title: annTitle.trim(),
        body: annBody.trim(),
        kind: annKind,
        product_id: annProductId || '',
      });
      setAnnTitle('');
      setAnnBody('');
      setAnnProductId('');
      notify('Annonce publiée ! Elle est maintenant visible en direct sur votre vitrine boutique.');
      onRefresh();
    } catch (err: any) {
      notify(err?.message || 'Erreur lors de la publication.');
    } finally {
      setPublishingAnn(false);
    }
  };

  const handleDeleteAnnouncement = async (id: string) => {
    try {
      await SellerCenterAPI.deleteAnnouncement(id);
      notify('Annonce retirée de votre vitrine boutique.');
      onRefresh();
    } catch (err: any) {
      notify(err?.message || 'Impossible de supprimer cette annonce.');
    }
  };

  const handleVideoFileSelect = async (file: File | null) => {
    if (!file) return;
    setUploadingVid(true);
    try {
      const dur = await getVideoDurationSeconds(file);
      if (dur > 60) {
        notify(`Règle DKD : votre vidéo dure ${dur}s (maximum autorisé : 60 secondes).`);
        return;
      }
      const up = await uploadSellerFileToR2(file, 'videos');
      setVidUrl(up.url);
      setVidDur(dur);
      notify(`Vidéo (${dur}s) importée avec succès !`);
    } catch (err: any) {
      notify(err.message || 'Échec upload vidéo');
    } finally {
      setUploadingVid(false);
    }
  };

  const handleSaveVideo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (vidDur > 60) {
      notify('La durée maximale d’une vidéo DKD-Market est de 60 secondes.');
      return;
    }
    const prod = data.products.find((p) => p.id === vidProdId);
    try {
      await SellerCenterAPI.saveVideo({
        title: vidTitle.trim() || prod?.title || 'Vidéo produit',
        description: vidDesc.trim(),
        video_url: vidUrl.trim(),
        duration_sec: vidDur,
        product_id: vidProdId,
        product_title: prod?.title || '',
        thumbnail_url: prod?.imageUrl || '',
      });
      setVidModal(false);
      setVidTitle('');
      setVidDesc('');
      setVidUrl('');
      notify('Vidéo commerciale publiée dans le fil DKD (visibilité 7 jours) !');
      onRefresh();
    } catch (err: any) {
      notify(err.message);
    }
  };

  const handleScheduleLive = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await SellerCenterAPI.saveLive({
        title: liveTitle.trim() || 'Live Shopping DKD',
        scheduled_at: liveDate || new Date(Date.now() + 3600000).toISOString(),
        status: 'scheduled',
        product_ids: liveProdIds,
        pinned_product_id: liveProdIds[0] || '',
      });
      setLiveModal(false);
      setLiveTitle('');
      setLiveProdIds([]);
      notify('Live commercial programmé !');
      onRefresh();
    } catch (err: any) {
      notify(err.message);
    }
  };

  // ============================================================================
  // MODE COMMUNAUTÉ & ANNONCES BOUTIQUE (100 % RÉEL & VISIBLE SUR LA VITRINE)
  // ============================================================================
  if (mode === 'loyalty') {
    const topFavorited = [...data.products].sort((a, b) => b.favorites_count - a.favorites_count).slice(0, 6);
    const totalShares = data.products.reduce((s, p) => s + Number(p.shares_count || 0), 0);
    const kindLabels: Record<string, { label: string; cls: string }> = {
      announcement: { label: 'Annonce', cls: 'bg-sky-500/15 text-sky-400' },
      new_arrival: { label: 'Nouveauté / Arrivage', cls: 'bg-emerald-500/15 text-emerald-400' },
      subscriber_offer: { label: 'Offre abonnés', cls: 'bg-orange-500/15 text-orange-400' },
    };

    return (
      <div className="space-y-4 animate-fadeIn">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base sm:text-lg font-black">Communauté & Annonces Boutique</h2>
            <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              Publiez vos nouveautés, arrivages et offres : elles s’affichent en direct sur la vitrine de votre boutique pour tous vos visiteurs
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 text-[11px] font-bold">
            ● Synchronisé avec votre vitrine acheteur
          </span>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <SellerCard isDark={isDark} className="p-4">
            <div className="text-[11px] opacity-65 flex items-center gap-1"><Users className="w-3.5 h-3.5 text-orange-400" /> Abonnés boutique</div>
            <div className="text-2xl font-black mt-1">{data.followers.length}</div>
          </SellerCard>
          <SellerCard isDark={isDark} className="p-4">
            <div className="text-[11px] opacity-65 flex items-center gap-1"><Heart className="w-3.5 h-3.5 text-pink-400" /> Total favoris</div>
            <div className="text-2xl font-black mt-1">{data.products.reduce((s, p) => s + p.favorites_count, 0)}</div>
          </SellerCard>
          <SellerCard isDark={isDark} className="p-4">
            <div className="text-[11px] opacity-65 flex items-center gap-1"><Share2 className="w-3.5 h-3.5 text-sky-400" /> Partages</div>
            <div className="text-2xl font-black mt-1">{totalShares}</div>
          </SellerCard>
          <SellerCard isDark={isDark} className="p-4">
            <div className="text-[11px] opacity-65 flex items-center gap-1"><Megaphone className="w-3.5 h-3.5 text-emerald-400" /> Annonces actives</div>
            <div className="text-2xl font-black mt-1">{data.announcements.length}</div>
          </SellerCard>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Publier & gérer les annonces visibles sur la vitrine */}
          <SellerCard isDark={isDark} className="lg:col-span-7 p-4 space-y-3">
            <h3 className="text-sm font-black flex items-center gap-1.5">
              <Megaphone className="w-4 h-4 text-orange-400" />
              <span>Publier une actualité sur votre boutique</span>
            </h3>
            <form onSubmit={handlePublishAnnouncement} className="space-y-2.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  required
                  value={annTitle}
                  onChange={(e) => setAnnTitle(e.target.value)}
                  placeholder="Titre de votre annonce *"
                  className={sellerInputClass(isDark)}
                />
                <select value={annKind} onChange={(e) => setAnnKind(e.target.value as any)} className={sellerInputClass(isDark)}>
                  <option value="announcement">Annonce boutique</option>
                  <option value="new_arrival">Nouveauté / Arrivage</option>
                  <option value="subscriber_offer">Offre réservée aux abonnés</option>
                </select>
              </div>
              {data.products.length > 0 && (
                <select
                  value={annProductId}
                  onChange={(e) => setAnnProductId(e.target.value)}
                  className={sellerInputClass(isDark)}
                >
                  <option value="">Associer un produit (optionnel)</option>
                  {data.products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title} ({formatFcfa(p.price_num)})
                    </option>
                  ))}
                </select>
              )}
              <textarea
                required
                rows={3}
                value={annBody}
                onChange={(e) => setAnnBody(e.target.value)}
                placeholder="Ex : Nouvel arrivage disponible dès aujourd'hui ! Livraison rapide sur Abidjan..."
                className={sellerInputClass(isDark)}
              />
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={publishingAnn}
                  className="px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-white font-extrabold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {publishingAnn ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Megaphone className="w-3.5 h-3.5" />}
                  <span>Publier sur ma vitrine</span>
                </button>
              </div>
            </form>

            {data.announcements.length > 0 && (
              <div className="pt-3 border-t border-white/10 space-y-2">
                <div className="text-[11px] font-black opacity-70 uppercase tracking-wider">Annonces actuellement visibles</div>
                {data.announcements.map((a) => {
                  const meta = kindLabels[a.kind] || kindLabels.announcement;
                  const linkedProd = a.product_id ? data.products.find((p) => p.id === a.product_id) : null;
                  return (
                    <div
                      key={a.id}
                      className={`p-3 rounded-xl border text-xs space-y-1 ${
                        isDark ? 'bg-white/[0.03] border-white/10' : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className={`px-2 py-0.5 rounded-full text-[9.5px] font-black ${meta.cls}`}>{meta.label}</span>
                          <span className="font-black">{a.title}</span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[10px] opacity-60">{new Date(a.created_at).toLocaleDateString('fr-FR')}</span>
                          <button
                            type="button"
                            onClick={() => handleDeleteAnnouncement(a.id)}
                            className="p-1 rounded-lg hover:bg-rose-500/15 text-rose-400 cursor-pointer"
                            title="Supprimer cette annonce"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <p className="opacity-80 leading-relaxed">{a.body}</p>
                      {linkedProd && (
                        <div className="text-[10.5px] text-orange-400 font-bold">
                          📦 Produit mis en avant : {linkedProd.title}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </SellerCard>

          {/* Colonne Droite : Liste réelle des abonnés + Top produits en favoris */}
          <div className="lg:col-span-5 space-y-4">
            <SellerCard isDark={isDark} className="p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-black flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-orange-400" />
                  <span>Vos abonnés boutique ({data.followers.length})</span>
                </h4>
              </div>
              {data.followers.length === 0 ? (
                <div className="text-xs opacity-60 py-4 text-center">
                  Aucun abonné encore. Partagez votre QR Code boutique pour fidéliser vos clients !
                </div>
              ) : (
                <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                  {data.followers.slice(0, 30).map((f) => (
                    <div
                      key={f.user_id}
                      className={`flex items-center justify-between gap-2 text-xs p-2 rounded-xl ${
                        isDark ? 'bg-white/5' : 'bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-bold truncate">{f.user_name || 'Client StudyCloud'}</div>
                        {f.user_phone && <div className="text-[10px] opacity-65">{f.user_phone}</div>}
                      </div>
                      <span className="text-[10px] opacity-60 shrink-0">
                        {new Date(f.created_at).toLocaleDateString('fr-FR')}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </SellerCard>

            <SellerCard isDark={isDark} className="p-4 space-y-2">
              <h4 className="text-xs font-black flex items-center gap-1.5">
                <Heart className="w-3.5 h-3.5 text-pink-400" />
                <span>Produits les plus ajoutés aux favoris</span>
              </h4>
              {topFavorited.length === 0 ? (
                <div className="text-xs opacity-60 py-3 text-center">Aucun produit publié.</div>
              ) : (
                topFavorited.map((p) => (
                  <div
                    key={p.id}
                    className={`flex items-center justify-between text-xs p-2 rounded-lg ${
                      isDark ? 'bg-white/5' : 'bg-slate-50'
                    }`}
                  >
                    <span className="truncate pr-2 font-semibold">{p.title}</span>
                    <span className="text-pink-400 font-black shrink-0">♥ {p.favorites_count}</span>
                  </div>
                ))
              )}
            </SellerCard>
          </div>
        </div>
      </div>
    );
  }

  // ============================================================================
  // MODE VIDÉOS (<= 60s / 7 jours) & LIVES COMMERCIAUX (Pages 34–35, style Cruva)
  // ============================================================================
  return (
    <div className="space-y-4 animate-fadeIn">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <h2 className="text-base sm:text-lg font-black">Vidéos Produits & Lives Commerciaux</h2>
          <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Règles DKD : vidéos courtes max 60 secondes (visibilité 7 jours dans le fil commercial) + Live Shopping interactif
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setVidModal(true)}
            className="px-3.5 py-2 rounded-xl bg-orange-500 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
          >
            <Video className="w-4 h-4" /> Publier vidéo (≤60s)
          </button>
          <button
            type="button"
            onClick={() => setLiveModal(true)}
            className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
          >
            <Radio className="w-4 h-4" /> Programmer un Live
          </button>
        </div>
      </div>

      {/* KPIs Cruva Style */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <SellerCard isDark={isDark} className="p-4">
          <div className="text-[11px] opacity-65">Vidéos publiées</div>
          <div className="text-2xl font-black text-sky-400 mt-1">{data.videos.length}</div>
        </SellerCard>
        <SellerCard isDark={isDark} className="p-4">
          <div className="text-[11px] opacity-65">Vues vidéos totales</div>
          <div className="text-2xl font-black text-orange-400 mt-1">{data.videos.reduce((s, v) => s + v.views, 0).toLocaleString('fr-FR')}</div>
        </SellerCard>
        <SellerCard isDark={isDark} className="p-4">
          <div className="text-[11px] opacity-65">Lives commerciaux</div>
          <div className="text-2xl font-black text-rose-400 mt-1">{data.lives.length}</div>
        </SellerCard>
        <SellerCard isDark={isDark} className="p-4">
          <div className="text-[11px] opacity-65">GMV généré Lives</div>
          <div className="text-2xl font-black text-emerald-400 mt-1">{formatFcfa(data.lives.reduce((s, l) => s + l.gmv, 0))}</div>
        </SellerCard>
      </div>

      <div className="flex gap-2">
        <button type="button" onClick={() => setMediaTab('videos')} className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold cursor-pointer ${mediaTab === 'videos' ? 'bg-orange-500 text-white' : 'bg-white/5'}`}>
          Gestion des vidéos ({data.videos.length})
        </button>
        <button type="button" onClick={() => setMediaTab('lives')} className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold cursor-pointer ${mediaTab === 'lives' ? 'bg-orange-500 text-white' : 'bg-white/5'}`}>
          Lives commerciaux ({data.lives.length})
        </button>
      </div>

      {mediaTab === 'videos' ? (
        data.videos.length === 0 ? (
          <EmptySellerState
            icon={<Video className="w-6 h-6" />}
            title="Aucune vidéo commerciale publiée"
            description="Publiez une courte vidéo de démonstration (max 60s), associez-la à un produit et suivez vues, rétention et commandes attribuées."
            actionLabel="Publier une vidéo produit"
            onAction={() => setVidModal(true)}
            isDark={isDark}
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {data.videos.map((v) => (
              <SellerCard key={v.id} isDark={isDark} className="p-4 space-y-2.5 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-black text-sm">{v.title}</div>
                    <div className="text-[11px] text-orange-400 font-bold">Produit lié : {v.product_title || 'Boutique'}</div>
                    <div className="text-[10px] opacity-60 flex items-center gap-2 mt-0.5">
                      <span>⏱ {v.duration_sec}s / 60s max</span>
                      <span>• Fil actif jusqu’au {v.feed_expires_at ? new Date(v.feed_expires_at).toLocaleDateString('fr-FR') : '+7j'}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => { await SellerCenterAPI.deleteVideo(v.id); notify('Vidéo supprimée.'); onRefresh(); }}
                    className="p-2 rounded-xl bg-rose-500/15 text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-4 gap-2 pt-2 border-t border-white/10 text-[10.5px]">
                  <div><span className="opacity-60 block">Vues / Likes</span><strong>{v.views} / {v.likes}</strong></div>
                  <div><span className="opacity-60 block">Comm. / Part.</span><strong>{v.comments_count} / {v.shares}</strong></div>
                  <div><span className="opacity-60 block">Abonnés / Cmd</span><strong className="text-emerald-400">+{v.subs_gained} / {v.orders_attributed}</strong></div>
                  <div><span className="opacity-60 block">Durée / Rétent.</span><strong className="text-sky-400">{v.avg_watch_sec}s / {v.retention_pct}%</strong></div>
                </div>
              </SellerCard>
            ))}
          </div>
        )
      ) : (
        <div className="space-y-3">
          {data.lives.length === 0 ? (
            <EmptySellerState
              icon={<Radio className="w-6 h-6" />}
              title="Aucun live commercial programmé"
              description="Programmez un Live Shopping, ajoutez et épinglez vos produits phares, répondez aux commentaires et consultez votre bilan."
              actionLabel="Programmer un live"
              onAction={() => setLiveModal(true)}
              isDark={isDark}
            />
          ) : (
            data.lives.map((l) => (
              <SellerCard key={l.id} isDark={isDark} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-black text-sm">{l.title}</span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                      l.status === 'live' ? 'bg-rose-500 text-white animate-pulse' : l.status === 'scheduled' ? 'bg-sky-500/20 text-sky-400' : 'bg-emerald-500/20 text-emerald-400'
                    }`}>
                      {l.status === 'live' ? 'EN DIRECT' : l.status === 'scheduled' ? 'Programmé' : 'Terminé'}
                    </span>
                  </div>
                  <div className="opacity-70 flex items-center gap-2">
                    <Clock className="w-3.5 h-3.5" /> {new Date(l.scheduled_at).toLocaleString('fr-FR')} • {l.product_ids.length} produit(s) • Spectateurs : {l.viewers_total} • Cmd : {l.orders_count} ({formatFcfa(l.gmv)})
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setActiveLiveRoom(l)}
                    className="px-3 py-1.5 rounded-xl bg-orange-500 text-white text-xs font-extrabold cursor-pointer"
                  >
                    Régie Live / Bilan
                  </button>
                </div>
              </SellerCard>
            ))
          )}
        </div>
      )}

      {/* Modale Vidéo <= 60s */}
      <SellerModal open={vidModal} onClose={() => setVidModal(false)} title="Publier une vidéo de produit (max 60s)" isDark={isDark} maxWidthClass="max-w-md">
        <form onSubmit={handleSaveVideo} className="space-y-3 text-xs">
          <input required placeholder="Titre de la vidéo *" value={vidTitle} onChange={(e) => setVidTitle(e.target.value)} className={sellerInputClass(isDark)} />
          <textarea rows={2} placeholder="Description accrocheuse..." value={vidDesc} onChange={(e) => setVidDesc(e.target.value)} className={sellerInputClass(isDark)} />
          <div>
            <label className="block font-bold mb-1">Associer un produit</label>
            <select value={vidProdId} onChange={(e) => setVidProdId(e.target.value)} className={sellerInputClass(isDark)}>
              <option value="">Toute la boutique</option>
              {data.products.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
            </select>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" disabled={uploadingVid} onClick={() => vidFileRef.current?.click()} className="px-3 py-2 rounded-xl bg-white/10 font-bold flex items-center gap-1.5 cursor-pointer">
              {uploadingVid ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4 text-orange-400" />}
              <span>Importer vidéo MP4 (≤ 60s)</span>
            </button>
            <span className="font-mono text-orange-400">{vidDur}s / 60s</span>
            <input ref={vidFileRef} type="file" accept="video/*" className="hidden" onChange={(e) => handleVideoFileSelect(e.target.files?.[0] || null)} />
          </div>
          <input placeholder="Ou coller URL vidéo" value={vidUrl} onChange={(e) => setVidUrl(e.target.value)} className={sellerInputClass(isDark)} />
          <div className="flex justify-end"><button type="submit" className="px-4 py-2 rounded-xl bg-orange-500 text-white font-extrabold cursor-pointer">Publier la vidéo</button></div>
        </form>
      </SellerModal>

      {/* Modale Programmer Live */}
      <SellerModal open={liveModal} onClose={() => setLiveModal(false)} title="Programmer un Live Commercial" isDark={isDark} maxWidthClass="max-w-md">
        <form onSubmit={handleScheduleLive} className="space-y-3 text-xs">
          <input required placeholder="Titre du Live Shopping *" value={liveTitle} onChange={(e) => setLiveTitle(e.target.value)} className={sellerInputClass(isDark)} />
          <input type="datetime-local" value={liveDate} onChange={(e) => setLiveDate(e.target.value)} className={sellerInputClass(isDark)} />
          <div className="max-h-36 overflow-y-auto border border-white/10 rounded-xl p-2 space-y-1">
            {data.products.map((p) => (
              <label key={p.id} className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={liveProdIds.includes(p.id)}
                  onChange={(e) => setLiveProdIds((prev) => (e.target.checked ? [...prev, p.id] : prev.filter((x) => x !== p.id)))}
                  className="accent-orange-500"
                />
                <span className="truncate">{p.title}</span>
              </label>
            ))}
          </div>
          <div className="flex justify-end"><button type="submit" className="px-4 py-2 rounded-xl bg-rose-600 text-white font-extrabold cursor-pointer">Programmer le Live</button></div>
        </form>
      </SellerModal>

      {/* Modale Régie Live (Épingler produit, Démarrer/Terminer, Commentaires, Bilan) */}
      <SellerModal open={Boolean(activeLiveRoom)} onClose={() => setActiveLiveRoom(null)} title={`Régie Live : ${activeLiveRoom?.title || ''}`} isDark={isDark}>
        {activeLiveRoom && (
          <div className="space-y-4 text-xs">
            <div className="flex items-center justify-between gap-2 p-3 rounded-xl bg-white/5">
              <div>Statut : <strong className="uppercase text-orange-400">{activeLiveRoom.status}</strong> • Spectateurs : <strong>{activeLiveRoom.viewers_total}</strong> • Clics : <strong>{activeLiveRoom.clicks}</strong> • Commandes : <strong>{activeLiveRoom.orders_count}</strong></div>
              <div className="flex gap-2">
                {activeLiveRoom.status !== 'live' && (
                  <button type="button" onClick={async () => { await SellerCenterAPI.saveLive({ ...activeLiveRoom, status: 'live' }); notify('Live démarré EN DIRECT !'); setActiveLiveRoom({ ...activeLiveRoom, status: 'live' }); onRefresh(); }} className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-bold flex items-center gap-1 cursor-pointer">
                    <Play className="w-3 h-3" /> Passer EN DIRECT
                  </button>
                )}
                {activeLiveRoom.status === 'live' && (
                  <button type="button" onClick={async () => { await SellerCenterAPI.saveLive({ ...activeLiveRoom, status: 'ended' }); notify('Live terminé — bilan généré !'); setActiveLiveRoom({ ...activeLiveRoom, status: 'ended' }); onRefresh(); }} className="px-3 py-1.5 rounded-lg bg-slate-700 text-white font-bold flex items-center gap-1 cursor-pointer">
                    <Square className="w-3 h-3" /> Terminer
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="font-black">Produits du live (cliquez pour épingler à l’écran)</div>
              {data.products.filter((p) => activeLiveRoom.product_ids.includes(p.id)).map((p) => (
                <div key={p.id} className="p-2.5 rounded-xl bg-white/5 flex items-center justify-between">
                  <span className="font-bold">{p.title} ({formatFcfa(p.price_num)})</span>
                  <button
                    type="button"
                    onClick={async () => {
                      await SellerCenterAPI.saveLive({ ...activeLiveRoom, pinned_product_id: p.id });
                      setActiveLiveRoom({ ...activeLiveRoom, pinned_product_id: p.id });
                      notify(`Produit « ${p.title} » épinglé en direct !`);
                      onRefresh();
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                      activeLiveRoom.pinned_product_id === p.id ? 'bg-orange-500 text-white' : 'bg-white/10'
                    }`}
                  >
                    <Pin className="w-3 h-3" /> {activeLiveRoom.pinned_product_id === p.id ? 'Épinglé' : 'Épingler'}
                  </button>
                </div>
              ))}
            </div>

            <div className="space-y-2">
              <div className="font-black flex items-center gap-1"><MessageSquare className="w-3.5 h-3.5 text-orange-400" /> Commentaires en direct</div>
              <div className="flex gap-2">
                <input value={liveReply} onChange={(e) => setLiveReply(e.target.value)} placeholder="Écrire une réponse épinglée aux spectateurs..." className={`flex-1 ${sellerInputClass(isDark)}`} />
                <button
                  type="button"
                  onClick={async () => {
                    if (!liveReply.trim()) return;
                    const nextComments = [...(activeLiveRoom.comments || []), { id: String(Date.now()), user: 'Boutique', text: liveReply.trim(), at: new Date().toISOString() }];
                    await SellerCenterAPI.saveLive({ ...activeLiveRoom, comments: nextComments });
                    setActiveLiveRoom({ ...activeLiveRoom, comments: nextComments });
                    setLiveReply('');
                    notify('Message publié dans le chat Live !');
                    onRefresh();
                  }}
                  className="px-3.5 py-2 rounded-xl bg-orange-500 text-white font-bold cursor-pointer"
                >
                  Envoyer
                </button>
              </div>
              {(activeLiveRoom.comments || []).map((cm) => (
                <div key={cm.id} className="p-2 rounded-lg bg-white/5 text-[11px]">
                  <strong className="text-orange-400">{cm.user} :</strong> {cm.text}
                </div>
              ))}
            </div>
          </div>
        )}
      </SellerModal>
    </div>
  );
};
