/**
 * Avis, Étoiles & Réputation — 100 % Données Réelles
 * - Zéro faux 5.0★ ou 93/100 quand 0 avis / 0 commande
 * - Réponses publiques visibles immédiatement côté acheteur + modifiables par le vendeur
 * - Signalement d'un avis abusif avec motif envoyé au Tableau de bord Admin
 */
import React, { useState, useMemo } from 'react';
import { Star, ShieldCheck, MessageCircle, Flag, Share2, Edit3, Loader2 } from 'lucide-react';
import { EmptySellerState, SellerCard, SellerModal, sellerInputClass } from './SellerUiPrimitives';
import type { SellerBootstrapData, SellerReview } from './types';
import { SellerCenterAPI } from '../../services/sellerCenterApi';

interface Props {
  data: SellerBootstrapData;
  isDark: boolean;
  onRefresh: () => void;
  notify: (msg: string) => void;
}

export const ReviewsReputationView: React.FC<Props> = ({ data, isDark, onRefresh, notify }) => {
  const [filter, setFilter] = useState<'all' | 'unanswered' | 'positive' | 'negative' | 'reported'>('all');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [editingReplyId, setEditingReplyId] = useState<string | null>(null);
  const [savingReplyId, setSavingReplyId] = useState<string | null>(null);

  const [reportTarget, setReportTarget] = useState<SellerReview | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);

  const stats = useMemo(() => {
    const total = data.reviews.length;
    const positive = data.reviews.filter((r) => r.rating >= 4).length;
    const negative = data.reviews.filter((r) => r.rating <= 3).length;
    const reported = data.reviews.filter((r) => Number(r.is_reported || 0) === 1).length;
    // Note moyenne boutique STRICTEMENT unique par utilisateur (1 acheteur = 1 voix)
    const userRatings = new Map<string, { sum: number; count: number }>();
    for (const r of data.reviews) {
      const uid = String(r.user_id || '').trim();
      if (!uid) continue;
      const cur = userRatings.get(uid) || { sum: 0, count: 0 };
      cur.sum += Math.max(1, Math.min(5, Number(r.rating || 0)));
      cur.count += 1;
      userRatings.set(uid, cur);
    }
    const avg =
      userRatings.size > 0
        ? +(
            Array.from(userRatings.values()).reduce((s, u) => s + u.sum / u.count, 0) / userRatings.size
          ).toFixed(1)
        : null;
    const dist = [5, 4, 3, 2, 1].map((star) => ({
      star,
      count: data.reviews.filter((r) => Math.round(r.rating) === star).length,
    }));

    // Score de fiabilité 100 % basé sur les critères réellement mesurables (aucun chiffre inventé!)
    const ordersCount = data.orders.length;
    const honored =
      ordersCount > 0
        ? Math.round(((ordersCount - data.orders.filter((o) => o.status === 'cancelled').length) / ordersCount) * 100)
        : null;
    const noDispute =
      ordersCount > 0
        ? Math.max(0, Math.round(((ordersCount - data.orders.filter((o) => o.status === 'dispute').length) / ordersCount) * 100))
        : null;
    const lowReturn =
      ordersCount > 0
        ? Math.max(0, Math.round(((ordersCount - data.orders.filter((o) => ['returned', 'refunded'].includes(o.status)).length) / ordersCount) * 100))
        : null;
    const quality =
      data.products.length > 0
        ? Math.round(data.products.reduce((s, p) => s + Number(p.quality_score || 0), 0) / data.products.length)
        : null;
    const ratingScore = avg !== null ? Math.round((avg / 5) * 100) : null;
    const replyRate = total > 0 ? Math.round((data.reviews.filter((r) => Boolean(r.seller_reply)).length / total) * 100) : null;

    const pillars: { l: string; v: number | null; hint: string }[] = [
      { l: 'Commandes honorées', v: honored, hint: ordersCount > 0 ? `${ordersCount} cmd` : 'Aucune commande' },
      { l: 'Commandes sans litige', v: noDispute, hint: ordersCount > 0 ? `${ordersCount} cmd` : 'Aucune commande' },
      { l: 'Faible taux de retour', v: lowReturn, hint: ordersCount > 0 ? `${ordersCount} cmd` : 'Aucune commande' },
      { l: 'Qualité fiches produits', v: quality, hint: data.products.length > 0 ? `${data.products.length} article(s)` : 'Aucun produit' },
      { l: 'Note moyenne clients', v: ratingScore, hint: total > 0 ? `${avg}/5 (${total} avis)` : 'Aucun avis' },
      { l: 'Taux de réponse aux avis', v: replyRate, hint: total > 0 ? `${data.reviews.filter((r) => r.seller_reply).length}/${total}` : 'Aucun avis' },
    ];

    const measurable = pillars.filter((p) => p.v !== null).map((p) => p.v as number);
    const globalScore = measurable.length > 0 ? Math.round(measurable.reduce((a, b) => a + b, 0) / measurable.length) : null;

    return { total, positive, negative, reported, avg, dist, globalScore, pillars };
  }, [data.reviews, data.orders, data.products]);

  const filtered = data.reviews.filter((r) => {
    if (filter === 'unanswered') return !r.seller_reply;
    if (filter === 'positive') return r.rating >= 4;
    if (filter === 'negative') return r.rating <= 3;
    if (filter === 'reported') return Number(r.is_reported || 0) === 1;
    return true;
  });

  const sendReply = async (id: string) => {
    const txt = (replyDrafts[id] || '').trim();
    if (!txt) return;
    setSavingReplyId(id);
    try {
      await SellerCenterAPI.reviewAction(id, { action: 'reply', reply: txt });
      setReplyDrafts((p) => ({ ...p, [id]: '' }));
      setEditingReplyId(null);
      notify('Réponse publiée ! Elle est maintenant visible sur la fiche produit.');
      onRefresh();
    } catch (e: any) {
      notify(e?.message || "Impossible d'enregistrer la réponse.");
    } finally {
      setSavingReplyId(null);
    }
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportTarget || !reportReason.trim()) return;
    setSubmittingReport(true);
    try {
      await SellerCenterAPI.reviewAction(reportTarget.id, { action: 'report', reason: reportReason.trim() });
      setReportTarget(null);
      setReportReason('');
      notify('Avis signalé à l’administration StudyCloud pour modération.');
      onRefresh();
    } catch (err: any) {
      notify(err?.message || 'Erreur lors du signalement.');
    } finally {
      setSubmittingReport(false);
    }
  };

  return (
    <div className="space-y-4 animate-fadeIn">
      {/* Note réelle + Score de fiabilité transparent */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <SellerCard isDark={isDark} className="lg:col-span-5 p-4 space-y-3">
          <div>
            <div className="text-xs opacity-65 font-bold">Note générale de la boutique</div>
            <div className="text-3xl font-black text-amber-400 flex items-center gap-2 mt-1">
              <span>{stats.avg !== null ? stats.avg.toFixed(1) : '—'}</span>
              <Star className={`w-6 h-6 ${stats.avg !== null ? 'fill-amber-400 text-amber-400' : 'text-slate-500'}`} />
            </div>
            <div className="text-[11px] opacity-65 mt-0.5">
              {stats.total > 0
                ? `${stats.total} avis réel(s) • ${stats.positive} positifs • ${stats.negative} négatifs`
                : 'Aucun avis client reçu pour le moment'}
            </div>
          </div>
          <div className="space-y-1.5">
            {stats.dist.map((d) => {
              const pct = stats.total > 0 ? Math.round((d.count / stats.total) * 100) : 0;
              return (
                <div key={d.star} className="flex items-center gap-2 text-xs">
                  <span className="w-7 font-bold">{d.star} ★</span>
                  <div className="flex-1 h-2 rounded-full bg-slate-700/35 overflow-hidden">
                    <div className="h-full bg-amber-400 rounded-full" style={{ width: `${pct}%` }} />
                  </div>
                  <span className="w-8 text-right font-mono opacity-70">{d.count}</span>
                </div>
              );
            })}
          </div>
        </SellerCard>

        <SellerCard isDark={isDark} className="lg:col-span-7 p-4 space-y-3 border-orange-500/35">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-orange-400 shrink-0" />
              <div>
                <h3 className="text-sm font-black">Indice de fiabilité boutique (100 % réel)</h3>
                <p className="text-[11px] opacity-70">Calculé uniquement sur les critères déjà mesurés (commandes, produits & avis)</p>
              </div>
            </div>
            <div className="text-2xl font-black text-emerald-400 shrink-0">
              {stats.globalScore !== null ? `${stats.globalScore}/100` : '—'}
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {stats.pillars.map((p, idx) => (
              <div key={idx} className={`p-2.5 rounded-xl space-y-1 ${isDark ? 'bg-white/5' : 'bg-slate-50'}`}>
                <div className="flex justify-between text-[11px] font-bold">
                  <span>{p.l}</span>
                  <span className={p.v !== null ? 'text-orange-400' : 'opacity-50'}>
                    {p.v !== null ? `${p.v}%` : '—'}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-slate-700/35 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-orange-500 to-emerald-400 rounded-full"
                    style={{ width: `${p.v ?? 0}%` }}
                  />
                </div>
                <div className="text-[9.5px] opacity-55">{p.hint}</div>
              </div>
            ))}
          </div>
        </SellerCard>
      </div>

      {/* Filtres Avis */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {[
          { id: 'all', l: `Tous (${data.reviews.length})` },
          { id: 'unanswered', l: `Sans réponse (${data.reviews.filter((r) => !r.seller_reply).length})` },
          { id: 'positive', l: `Positifs (${stats.positive})` },
          { id: 'negative', l: `Négatifs (${stats.negative})` },
          { id: 'reported', l: `Signalés (${stats.reported})` },
        ].map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setFilter(f.id as any)}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer ${
              filter === f.id ? 'bg-orange-500 text-white' : isDark ? 'bg-[#161b29] text-slate-400' : 'bg-white border border-slate-200'
            }`}
          >
            {f.l}
          </button>
        ))}
      </div>

      {/* Liste des avis */}
      {filtered.length === 0 ? (
        <EmptySellerState
          icon={<Star className="w-6 h-6" />}
          title="Aucun avis dans ce filtre"
          description="Dès qu’un client note un de vos produits sur StudyMarket, son avis apparaît ici et votre réponse s’affiche publiquement sous son commentaire."
          isDark={isDark}
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((r) => {
            const isReported = Number(r.is_reported || 0) === 1;
            const isEditing = editingReplyId === r.id;
            return (
              <SellerCard key={r.id} isDark={isDark} className="p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-black">{r.user_name}</span>
                      <span className="text-amber-400 text-xs font-black">{'★'.repeat(Math.max(1, Math.min(5, Math.round(r.rating))))}</span>
                      <span className="text-[10.5px] opacity-60">{new Date(r.created_at).toLocaleDateString('fr-FR')}</span>
                      {isReported && (
                        <span className="px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-400 border border-rose-500/35 text-[9.5px] font-black">
                          🚩 Signalé à l’admin
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-orange-400 font-bold mt-0.5">{r.product_title}</div>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {r.rating >= 4 && (
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(`Avis ${Math.round(r.rating)}★ sur ${r.product_title} : "${r.comment}" — ${r.user_name}`);
                          notify('Avis positif copié pour partage !');
                        }}
                        className="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-400 text-[10.5px] font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Share2 className="w-3 h-3" /> Partager
                      </button>
                    )}
                    {!isReported && (
                      <button
                        type="button"
                        onClick={() => {
                          setReportTarget(r);
                          setReportReason('');
                        }}
                        className="px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 text-[10.5px] font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Flag className="w-3 h-3" /> Signaler
                      </button>
                    )}
                  </div>
                </div>

                <p className="text-xs leading-relaxed">{r.comment}</p>

                {r.seller_reply && !isEditing ? (
                  <div className="p-3 rounded-xl bg-orange-500/10 border border-orange-500/25 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10.5px] font-black text-orange-400">Votre réponse publique (visible par les acheteurs) :</span>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingReplyId(r.id);
                          setReplyDrafts((p) => ({ ...p, [r.id]: r.seller_reply || '' }));
                        }}
                        className="text-[10.5px] font-bold text-orange-400 hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        <Edit3 className="w-3 h-3" /> Modifier
                      </button>
                    </div>
                    <div>{r.seller_reply}</div>
                  </div>
                ) : (
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <input
                      value={replyDrafts[r.id] || ''}
                      onChange={(e) => setReplyDrafts((p) => ({ ...p, [r.id]: e.target.value }))}
                      placeholder="Répondre publiquement à cet avis (visible sur la fiche produit)..."
                      className={`flex-1 ${sellerInputClass(isDark)}`}
                    />
                    <div className="flex items-center gap-1.5">
                      {isEditing && (
                        <button
                          type="button"
                          onClick={() => setEditingReplyId(null)}
                          className="px-3 py-2 rounded-xl border border-white/15 text-xs font-bold cursor-pointer"
                        >
                          Annuler
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={savingReplyId === r.id || !(replyDrafts[r.id] || '').trim()}
                        onClick={() => sendReply(r.id)}
                        className="px-3.5 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-white text-xs font-extrabold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        {savingReplyId === r.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <MessageCircle className="w-3.5 h-3.5" />}
                        <span>{isEditing ? 'Mettre à jour' : 'Publier'}</span>
                      </button>
                    </div>
                  </div>
                )}
              </SellerCard>
            );
          })}
        </div>
      )}

      {/* Modale Signalement d'avis abusif */}
      <SellerModal
        open={Boolean(reportTarget)}
        onClose={() => setReportTarget(null)}
        title="Signaler un avis à la modération"
        subtitle="Cet avis apparaîtra dans le tableau de bord de l’administration pour examen"
        isDark={isDark}
        maxWidthClass="max-w-md"
      >
        {reportTarget && (
          <form onSubmit={handleSubmitReport} className="space-y-3 text-xs">
            <div className={`p-3 rounded-xl border ${isDark ? 'bg-white/5 border-white/10' : 'bg-slate-50 border-slate-200'}`}>
              <div className="font-black">{reportTarget.user_name} ({'★'.repeat(Math.round(reportTarget.rating))})</div>
              <div className="opacity-80 mt-1">{reportTarget.comment}</div>
            </div>
            <div>
              <label className="block font-bold mb-1">Motif du signalement *</label>
              <textarea
                rows={3}
                required
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                placeholder="Ex : Propos injurieux, spam, faux avis d'une personne n'ayant jamais commandé..."
                className={sellerInputClass(isDark)}
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setReportTarget(null)} className="px-3.5 py-2 rounded-xl border border-white/15 font-bold cursor-pointer">
                Annuler
              </button>
              <button
                type="submit"
                disabled={submittingReport}
                className="px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-white font-extrabold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {submittingReport ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Flag className="w-3.5 h-3.5" />}
                <span>Envoyer le signalement</span>
              </button>
            </div>
          </form>
        )}
      </SellerModal>
    </div>
  );
};
