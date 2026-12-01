/**
 * Avis, Étoiles & Réputation — DKD Reputation Score (Pages 29–30 du Cahier des Charges)
 */
import React, { useState, useMemo } from 'react';
import { Star, ShieldCheck, MessageCircle, Flag, Share2, CheckCircle2 } from 'lucide-react';
import { EmptySellerState, SellerCard, sellerInputClass } from './SellerUiPrimitives';
import type { SellerBootstrapData } from './types';
import { SellerCenterAPI } from '../../services/sellerCenterApi';

interface Props {
  data: SellerBootstrapData;
  isDark: boolean;
  onRefresh: () => void;
  notify: (msg: string) => void;
}

export const ReviewsReputationView: React.FC<Props> = ({ data, isDark, onRefresh, notify }) => {
  const [filter, setFilter] = useState<'all' | 'unanswered' | 'positive' | 'negative' | 'questions'>('all');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});

  const stats = useMemo(() => {
    const total = data.reviews.length;
    const positive = data.reviews.filter((r) => r.rating >= 4).length;
    const negative = data.reviews.filter((r) => r.rating <= 3).length;
    const avg = total > 0 ? +(data.reviews.reduce((s, r) => s + r.rating, 0) / total).toFixed(1) : 5.0;
    const dist = [5, 4, 3, 2, 1].map((star) => ({
      star,
      count: data.reviews.filter((r) => Math.round(r.rating) === star).length,
    }));

    // DKD Reputation Score transparent (6 critères, pas uniquement les étoiles!)
    const totalOrders = Math.max(1, data.orders.length);
    const honored = Math.round(((totalOrders - data.orders.filter((o) => o.status === 'cancelled').length) / totalOrders) * 100);
    const punctuality = Math.max(70, 100 - data.orders.filter((o) => o.status === 'dispute').length * 8);
    const lowReturn = Math.max(60, 100 - Math.round((data.orders.filter((o) => ['returned', 'refunded'].includes(o.status)).length / totalOrders) * 100));
    const quality = data.products.length ? Math.round(data.products.reduce((s, p) => s + p.quality_score, 0) / data.products.length) : 80;
    const authReviews = Math.round((avg / 5) * 100);
    const service = data.reviews.length ? Math.round((data.reviews.filter((r) => r.seller_reply).length / data.reviews.length) * 100) : 95;
    const globalScore = Math.round((honored + punctuality + lowReturn + quality + authReviews + service) / 6);

    return { total, positive, negative, avg, dist, globalScore, pillars: [
      { l: 'Commandes honorées', v: honored },
      { l: 'Respect des délais', v: punctuality },
      { l: 'Faible taux de retour', v: lowReturn },
      { l: 'Qualité des produits', v: quality },
      { l: 'Avis authentiques', v: authReviews },
      { l: 'Réactivité service client', v: service },
    ] };
  }, [data.reviews, data.orders, data.products]);

  const filtered = data.reviews.filter((r) => {
    if (filter === 'unanswered') return !r.seller_reply;
    if (filter === 'positive') return r.rating >= 4;
    if (filter === 'negative') return r.rating <= 3;
    if (filter === 'questions') return Boolean(r.is_question);
    return true;
  });

  const sendReply = async (id: string) => {
    const txt = (replyDrafts[id] || '').trim();
    if (!txt) return;
    try {
      await SellerCenterAPI.reviewAction(id, { action: 'reply', reply: txt });
      setReplyDrafts((p) => ({ ...p, [id]: '' }));
      notify('Réponse publiée sous l’avis client !');
      onRefresh();
    } catch (e: any) {
      notify(e.message);
    }
  };

  return (
    <div className="space-y-4 animate-fadeIn">
      {/* Synthèse Note Boutique + DKD Reputation Score (Page 29–30) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <SellerCard isDark={isDark} className="lg:col-span-5 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-xs opacity-65 font-bold">Note générale de la boutique</div>
              <div className="text-3xl font-black text-amber-400 flex items-center gap-2 mt-1">
                <span>{stats.avg}</span>
                <Star className="w-6 h-6 fill-amber-400 text-amber-400" />
              </div>
              <div className="text-[11px] opacity-65 mt-0.5">
                {stats.total} avis • {stats.positive} positifs • {stats.negative} négatifs
              </div>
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
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-orange-400" />
              <div>
                <h3 className="text-sm font-black">DKD Reputation Score — Indice de fiabilité transparent</h3>
                <p className="text-[11px] opacity-70">Calculé sur 6 critères objectifs (ne dépend pas uniquement des étoiles)</p>
              </div>
            </div>
            <div className="text-2xl font-black text-emerald-400">{stats.globalScore}/100</div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {stats.pillars.map((p, idx) => (
              <div key={idx} className="p-2.5 rounded-xl bg-white/5 space-y-1">
                <div className="flex justify-between text-[11px] font-bold">
                  <span>{p.l}</span>
                  <span className="text-orange-400">{p.v}%</span>
                </div>
                <div className="h-1.5 rounded-full bg-slate-700/40 overflow-hidden">
                  <div className="h-full bg-gradient-to-r from-orange-500 to-emerald-400 rounded-full" style={{ width: `${p.v}%` }} />
                </div>
              </div>
            ))}
          </div>
        </SellerCard>
      </div>

      {/* Filtres Avis */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {[
          { id: 'all', l: `Tous (${data.reviews.length})` },
          { id: 'unanswered', l: `Non traités (${data.reviews.filter((r) => !r.seller_reply).length})` },
          { id: 'positive', l: `Positifs (${stats.positive})` },
          { id: 'negative', l: `Négatifs (${stats.negative})` },
          { id: 'questions', l: 'Questions acheteurs' },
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

      {/* Liste des avis + Actions */}
      {filtered.length === 0 ? (
        <EmptySellerState
          icon={<Star className="w-6 h-6" />}
          title="Aucun avis dans ce filtre"
          description="Les commentaires, photos, vidéos et questions de vos acheteurs DKD-Market apparaîtront ici."
          isDark={isDark}
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((r) => (
            <SellerCard key={r.id} isDark={isDark} className="p-4 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-black">{r.user_name}</span>
                    <span className="text-amber-400 text-xs font-black">{'★'.repeat(Math.round(r.rating))}</span>
                    <span className="text-[10.5px] opacity-60">{new Date(r.created_at).toLocaleDateString('fr-FR')}</span>
                  </div>
                  <div className="text-[11px] text-orange-400 font-bold mt-0.5">{r.product_title}</div>
                </div>
                <div className="flex items-center gap-1.5">
                  {r.rating >= 4 && (
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(`Avis 5★ sur ${r.product_title} : "${r.comment}" — ${r.user_name}`);
                        notify('Avis positif copié pour partage sur vos réseaux !');
                      }}
                      className="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-400 text-[10.5px] font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Share2 className="w-3 h-3" /> Partager
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      await SellerCenterAPI.reviewAction(r.id, { action: 'verify' });
                      notify('Demande de vérification d’authenticité envoyée à DKD.');
                      onRefresh();
                    }}
                    className="px-2.5 py-1 rounded-lg bg-sky-500/15 text-sky-400 text-[10.5px] font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3 h-3" /> Vérifier DKD
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await SellerCenterAPI.reviewAction(r.id, { action: 'report', reason: 'Avis suspect' });
                      notify('Avis signalé à la modération DKD.');
                      onRefresh();
                    }}
                    className="px-2.5 py-1 rounded-lg bg-rose-500/15 text-rose-400 text-[10.5px] font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Flag className="w-3 h-3" /> Signaler
                  </button>
                </div>
              </div>

              <p className="text-xs leading-relaxed">{r.comment}</p>

              {r.seller_reply ? (
                <div className="p-2.5 rounded-xl bg-orange-500/10 border border-orange-500/25 text-xs">
                  <div className="text-[10px] font-black text-orange-400 mb-0.5">Votre réponse :</div>
                  <div>{r.seller_reply}</div>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <input
                    value={replyDrafts[r.id] || ''}
                    onChange={(e) => setReplyDrafts((p) => ({ ...p, [r.id]: e.target.value }))}
                    placeholder="Répondre publiquement à cet avis..."
                    className={`flex-1 ${sellerInputClass(isDark)}`}
                  />
                  <button
                    type="button"
                    onClick={() => sendReply(r.id)}
                    className="px-3.5 py-2 rounded-xl bg-orange-500 text-white text-xs font-extrabold flex items-center gap-1 cursor-pointer"
                  >
                    <MessageCircle className="w-3.5 h-3.5" /> Répondre
                  </button>
                </div>
              )}
            </SellerCard>
          ))}
        </div>
      )}
    </div>
  );
};
