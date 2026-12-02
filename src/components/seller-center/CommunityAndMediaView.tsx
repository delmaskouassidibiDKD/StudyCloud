/**
 * Communauté & Annonces Boutique + Vidéos Produits (<= 60s, synchronisées avec produits & vitrine)
 */
import React, { useState, useRef } from 'react';
import {
  Users,
  Heart,
  Share2,
  Megaphone,
  Video,
  Trash2,
  Upload,
  Loader2,
  Eye,
  Package,
  Clock,
  Edit3,
  Film,
  CheckCircle2,
} from 'lucide-react';
import { EmptySellerState, SellerCard, SellerModal, sellerInputClass } from './SellerUiPrimitives';
import type { SellerBootstrapData, SellerVideo } from './types';
import {
  SellerCenterAPI,
  formatFcfa,
  getVideoDurationSeconds,
  uploadSellerFileToR2,
} from '../../services/sellerCenterApi';

const MAX_VIDEO_SIZE_BYTES = 35 * 1024 * 1024; // 35 Mo max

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

  // Vidéos produits (<= 60s, <= 35 Mo)
  const [vidModal, setVidModal] = useState(false);
  const [editingVideoId, setEditingVideoId] = useState<string>('');
  const [vidTitle, setVidTitle] = useState('');
  const [vidDesc, setVidDesc] = useState('');
  const [vidUrl, setVidUrl] = useState('');
  const [vidDur, setVidDur] = useState(30);
  const [vidProdId, setVidProdId] = useState(data.products[0]?.id || '');
  const [uploadingVid, setUploadingVid] = useState(false);
  const [savingVid, setSavingVid] = useState(false);
  const vidFileRef = useRef<HTMLInputElement>(null);

  const openNewVideoModal = () => {
    setEditingVideoId('');
    setVidTitle('');
    setVidDesc('');
    setVidUrl('');
    setVidDur(30);
    setVidProdId(data.products[0]?.id || '');
    setVidModal(true);
  };

  const openEditVideoModal = (v: SellerVideo) => {
    setEditingVideoId(v.id);
    setVidTitle(v.title || '');
    setVidDesc(v.description || '');
    setVidUrl(v.video_url || '');
    setVidDur(Math.max(1, Math.min(60, Number(v.duration_sec || 30))));
    setVidProdId(v.product_id || '');
    setVidModal(true);
  };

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
    if (!file.type.startsWith('video/')) {
      notify('Veuillez sélectionner un fichier vidéo valide (MP4, WebM ou MOV).');
      return;
    }
    if (file.size > MAX_VIDEO_SIZE_BYTES) {
      notify('La vidéo dépasse 35 Mo. Compressez ou raccourcissez-la avant l’envoi.');
      return;
    }
    setUploadingVid(true);
    try {
      const dur = await getVideoDurationSeconds(file);
      if (dur > 60) {
        notify(`Votre vidéo dure ${dur}s (maximum autorisé : 60 secondes).`);
        return;
      }
      const up = await uploadSellerFileToR2(file, 'videos');
      setVidUrl(up.url);
      setVidDur(Math.max(1, Math.min(60, dur || 30)));
      if (!vidTitle.trim()) {
        const cleanName = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim();
        if (cleanName) setVidTitle(cleanName.slice(0, 80));
      }
      notify(`Vidéo (${dur}s) importée avec succès sur votre espace de stockage !`);
    } catch (err: any) {
      notify(err?.message || 'Échec lors de l’envoi de la vidéo.');
    } finally {
      setUploadingVid(false);
      if (vidFileRef.current) vidFileRef.current.value = '';
    }
  };

  const handleSaveVideo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vidUrl.trim()) {
      notify('Veuillez importer une vidéo avant de publier.');
      return;
    }
    if (vidDur > 60) {
      notify('La durée maximale d’une vidéo produit est de 60 secondes.');
      return;
    }
    const prod = data.products.find((p) => p.id === vidProdId);
    setSavingVid(true);
    try {
      await SellerCenterAPI.saveVideo({
        id: editingVideoId || undefined,
        title: vidTitle.trim() || prod?.title || 'Vidéo produit',
        description: vidDesc.trim(),
        video_url: vidUrl.trim(),
        duration_sec: vidDur,
        product_id: vidProdId,
        product_title: prod?.title || '',
        thumbnail_url: prod?.imageUrl || '',
      });
      setVidModal(false);
      setEditingVideoId('');
      setVidTitle('');
      setVidDesc('');
      setVidUrl('');
      notify(
        prod
          ? `Vidéo publiée sur votre vitrine et synchronisée avec « ${prod.title} » !`
          : 'Vidéo publiée en direct sur votre vitrine boutique !'
      );
      onRefresh();
    } catch (err: any) {
      notify(err?.message || 'Impossible d’enregistrer cette vidéo.');
    } finally {
      setSavingVid(false);
    }
  };

  const handleDeleteVideo = async (v: SellerVideo) => {
    try {
      await SellerCenterAPI.deleteVideo(v.id);
      notify('Vidéo supprimée de votre vitrine boutique.');
      onRefresh();
    } catch (err: any) {
      notify(err?.message || 'Impossible de supprimer cette vidéo.');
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
  // MODE VIDÉOS PRODUITS (<= 60s, <= 35 Mo — 100 % RÉEL & SYNCHRONISÉ VITRINE)
  // ============================================================================
  const totalVideoViews = data.videos.reduce((s, v) => s + Math.max(0, Number(v.views || 0)), 0);
  const productsWithVideoCount = new Set(
    [
      ...data.videos.map((v) => String(v.product_id || '').trim()).filter(Boolean),
      ...data.products.filter((p) => Boolean(String(p.video_url || '').trim())).map((p) => p.id),
    ]
  ).size;

  return (
    <div className="space-y-4 animate-fadeIn">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <h2 className="text-base sm:text-lg font-black">Vidéos produits</h2>
          <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Publiez de courtes démonstrations (max 60s, 35 Mo) : elles apparaissent sur la vitrine de votre boutique et sur la fiche du produit associé
          </p>
        </div>
        <button
          type="button"
          onClick={openNewVideoModal}
          className="px-3.5 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-sm shadow-orange-500/20 cursor-pointer"
        >
          <Video className="w-4 h-4" />
          <span>Publier une vidéo (≤ 60s)</span>
        </button>
      </div>

      {/* 3 KPIs 100 % réels */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <SellerCard isDark={isDark} className="p-4">
          <div className="text-[11px] opacity-65 flex items-center gap-1.5">
            <Film className="w-3.5 h-3.5 text-orange-400" /> Vidéos publiées
          </div>
          <div className="text-2xl font-black text-orange-400 mt-1">{data.videos.length}</div>
        </SellerCard>
        <SellerCard isDark={isDark} className="p-4">
          <div className="text-[11px] opacity-65 flex items-center gap-1.5">
            <Eye className="w-3.5 h-3.5 text-sky-400" /> Vues réelles cumulées
          </div>
          <div className="text-2xl font-black text-sky-400 mt-1">{totalVideoViews.toLocaleString('fr-FR')}</div>
        </SellerCard>
        <SellerCard isDark={isDark} className="p-4">
          <div className="text-[11px] opacity-65 flex items-center gap-1.5">
            <Package className="w-3.5 h-3.5 text-emerald-400" /> Produits illustrés en vidéo
          </div>
          <div className="text-2xl font-black text-emerald-400 mt-1">
            {productsWithVideoCount} / {data.products.length}
          </div>
        </SellerCard>
      </div>

      {data.videos.length === 0 ? (
        <EmptySellerState
          icon={<Video className="w-6 h-6" />}
          title="Aucune vidéo produit publiée"
          description="Importez une courte vidéo de démonstration (60 secondes max) : vos clients pourront la regarder directement sur votre vitrine boutique et depuis la fiche du produit."
          actionLabel="Publier ma première vidéo"
          onAction={openNewVideoModal}
          isDark={isDark}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
          {data.videos.map((v) => {
            const linkedProd = v.product_id ? data.products.find((p) => p.id === v.product_id) : null;
            return (
              <SellerCard key={v.id} isDark={isDark} className="p-3.5 flex flex-col gap-2.5 text-xs">
                <div className="relative rounded-xl overflow-hidden bg-black aspect-video border border-white/10">
                  {v.video_url ? (
                    <video
                      src={v.video_url}
                      poster={v.thumbnail_url || linkedProd?.imageUrl || undefined}
                      controls
                      playsInline
                      preload="metadata"
                      className="w-full h-full object-contain bg-black"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-slate-500">
                      <Video className="w-8 h-8" />
                    </div>
                  )}
                  <div className="absolute top-2 left-2 flex items-center gap-1.5 pointer-events-none">
                    <span className="px-2 py-0.5 rounded-full bg-black/75 text-white text-[10px] font-black flex items-center gap-1">
                      <Clock className="w-2.5 h-2.5 text-orange-400" /> {v.duration_sec}s
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-black/75 text-white text-[10px] font-black flex items-center gap-1">
                      <Eye className="w-2.5 h-2.5 text-sky-400" /> {Number(v.views || 0).toLocaleString('fr-FR')}
                    </span>
                  </div>
                </div>

                <div className="flex-1 space-y-1">
                  <div className="font-black text-sm line-clamp-1">{v.title}</div>
                  {v.description && (
                    <p className={`text-[11px] line-clamp-2 leading-relaxed ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                      {v.description}
                    </p>
                  )}
                  <div className="flex items-center justify-between gap-2 pt-1 text-[10.5px]">
                    <span className="text-orange-400 font-bold truncate">
                      📦 {linkedProd?.title || v.product_title || 'Présentation boutique'}
                    </span>
                    <span className="opacity-55 shrink-0">
                      {v.created_at ? new Date(v.created_at).toLocaleDateString('fr-FR') : ''}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/10">
                  <span className="text-[10.5px] text-emerald-400 font-bold flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Visible sur la vitrine
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditVideoModal(v)}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                        isDark ? 'bg-white/10 hover:bg-white/15 text-white' : 'bg-slate-100 hover:bg-slate-200 text-slate-800'
                      }`}
                    >
                      <Edit3 className="w-3 h-3" /> Modifier
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteVideo(v)}
                      className="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 cursor-pointer"
                      title="Supprimer cette vidéo"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </SellerCard>
            );
          })}
        </div>
      )}

      {/* Modale Publier / Modifier Vidéo produit (<= 60s, <= 35 Mo) */}
      <SellerModal
        open={vidModal}
        onClose={() => setVidModal(false)}
        title={editingVideoId ? 'Modifier la vidéo produit' : 'Publier une vidéo produit (max 60s)'}
        subtitle="Synchronisée en direct sur votre vitrine et sur la fiche du produit associé"
        isDark={isDark}
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleSaveVideo} className="space-y-3 text-xs">
          <div>
            <label className="block font-bold mb-1">Titre de la vidéo *</label>
            <input
              required
              placeholder="Ex : Déballage & test en 30 secondes"
              value={vidTitle}
              onChange={(e) => setVidTitle(e.target.value)}
              className={sellerInputClass(isDark)}
            />
          </div>

          <div>
            <label className="block font-bold mb-1">Associer à un produit</label>
            <select value={vidProdId} onChange={(e) => setVidProdId(e.target.value)} className={sellerInputClass(isDark)}>
              <option value="">Présentation générale de la boutique</option>
              {data.products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title} ({formatFcfa(p.price_num)})
                </option>
              ))}
            </select>
            <p className="text-[10.5px] opacity-65 mt-1">
              Si un produit est sélectionné, son bouton « Vidéo » côté acheteur lira automatiquement cette vidéo.
            </p>
          </div>

          <div>
            <label className="block font-bold mb-1">Description courte (optionnel)</label>
            <textarea
              rows={2}
              placeholder="Présentez les points forts du produit..."
              value={vidDesc}
              onChange={(e) => setVidDesc(e.target.value)}
              className={sellerInputClass(isDark)}
            />
          </div>

          <div className={`p-3 rounded-xl border space-y-2.5 ${isDark ? 'bg-white/[0.03] border-white/10' : 'bg-slate-50 border-slate-200'}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                disabled={uploadingVid}
                onClick={() => vidFileRef.current?.click()}
                className="px-3.5 py-2 rounded-xl bg-orange-500/15 hover:bg-orange-500/25 text-orange-400 border border-orange-500/30 font-extrabold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {uploadingVid ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                <span>{uploadingVid ? 'Envoi en cours...' : vidUrl ? 'Remplacer la vidéo' : 'Importer une vidéo (≤ 60s, ≤ 35 Mo)'}</span>
              </button>
              <span className="font-mono text-[11px] font-bold text-orange-400">{vidDur}s / 60s max</span>
              <input
                ref={vidFileRef}
                type="file"
                accept="video/mp4,video/webm,video/quicktime,video/*"
                className="hidden"
                onChange={(e) => handleVideoFileSelect(e.target.files?.[0] || null)}
              />
            </div>

            {vidUrl && (
              <div className="rounded-lg overflow-hidden bg-black aspect-video">
                <video src={vidUrl} controls playsInline className="w-full h-full object-contain" />
              </div>
            )}

            <p className="text-[10px] opacity-60">
              Vos vidéos sont hébergées sur votre espace de stockage StudyCloud (formats MP4, WebM, MOV).
            </p>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setVidModal(false)}
              className={`px-3.5 py-2 rounded-xl font-bold cursor-pointer ${isDark ? 'bg-white/5 hover:bg-white/10' : 'bg-slate-100 hover:bg-slate-200'}`}
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={savingVid || uploadingVid || !vidUrl.trim()}
              className="px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-white font-extrabold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {savingVid && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{editingVideoId ? 'Enregistrer' : 'Publier la vidéo'}</span>
            </button>
          </div>
        </form>
      </SellerModal>
    </div>
  );
};
