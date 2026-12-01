/**
 * DKD AI Business Assistant (Page 38 du Cahier des Charges)
 * Assistant IA intégré au tableau de bord analysant les données réelles de la boutique.
 */
import React, { useState } from 'react';
import { Sparkles, X, Send, Loader2, TrendingUp, Megaphone, FileCheck2 } from 'lucide-react';
import { askDkdSellerAi, formatFcfa } from '../../services/sellerCenterApi';
import type { SellerBootstrapData } from './types';

interface Props {
  open: boolean;
  onClose: () => void;
  data: SellerBootstrapData;
  isDark: boolean;
  initialQuestion?: string;
}

export const DkdAiAssistantDrawer: React.FC<Props> = ({
  open,
  onClose,
  data,
  isDark,
  initialQuestion,
}) => {
  const [messages, setMessages] = useState<{ role: 'user' | 'ai'; text: string }[]>([
    {
      role: 'ai',
      text: `Bonjour ! Je suis **DKD AI Business Assistant**. J'ai analysé votre boutique **${
        data.shopProfile?.shop_name || 'Ma Boutique'
      }** (${data.products.length} produits, ${data.orders.length} commandes, ${formatFcfa(
        data.wallet.totalRevenue
      )} de CA). Posez-moi une question ou choisissez une analyse rapide ci-dessous !`,
    },
  ]);
  const [input, setInput] = useState(initialQuestion || '');
  const [loading, setLoading] = useState(false);

  if (!open) return null;

  const buildShopContext = () => {
    const outOfStock = data.products.filter((p) => p.stock_qty <= 0).length;
    const lowStock = data.products.filter((p) => p.stock_qty > 0 && p.stock_qty <= p.low_stock_threshold).length;
    const avgQuality = data.products.length
      ? Math.round(data.products.reduce((a, p) => a + p.quality_score, 0) / data.products.length)
      : 0;
    const topViewedLowSales = data.products
      .filter((p) => p.views >= 20 && p.sales <= 1)
      .slice(0, 3)
      .map((p) => `${p.title} (${p.views} vues, ${p.sales} ventes, ${formatFcfa(p.price_num)}, score ${p.quality_score}/100)`)
      .join(' ; ');
    const topSold = [...data.products]
      .sort((a, b) => b.sales - a.sales)
      .slice(0, 3)
      .map((p) => `${p.title} (${p.sales} ventes, ${formatFcfa(p.price_num)})`)
      .join(' ; ');

    return [
      `Boutique : ${data.shopProfile?.shop_name || 'Ma Boutique'} (${data.shopProfile?.shop_category || 'Général'})`,
      `CA total : ${formatFcfa(data.wallet.totalRevenue)} | Disponible : ${formatFcfa(data.wallet.availableBalance)} | En attente : ${formatFcfa(data.wallet.pendingBalance)}`,
      `Commandes : ${data.orders.length} total, ${data.orders.filter((o) => o.status === 'delivered').length} livrées, ${data.orders.filter((o) => o.status === 'cancelled').length} annulées`,
      `Catalogue : ${data.products.length} produits, ${outOfStock} en rupture, ${lowStock} stock faible, qualité moyenne ${avgQuality}/100`,
      `Abonnés : ${data.followers.length} | Paniers abandonnés : ${data.abandonedCarts.length} | Avis : ${data.reviews.length}`,
      `Top ventes : ${topSold || 'Aucune vente enregistrée'}`,
      `Produits vus mais peu vendus : ${topViewedLowSales || 'Aucun'}`,
    ].join('\n');
  };

  const handleSend = async (qOverride?: string) => {
    const q = (qOverride ?? input).trim();
    if (!q || loading) return;
    setInput('');
    setMessages((prev) => [...prev, { role: 'user', text: q }]);
    setLoading(true);
    try {
      const reply = await askDkdSellerAi(q, buildShopContext());
      setMessages((prev) => [...prev, { role: 'ai', text: reply }]);
    } catch {
      // Fallback intelligent local basé sur les vraies données
      const lowQ = data.products.filter((p) => p.quality_score < 70);
      const oos = data.products.filter((p) => p.stock_qty <= 0);
      const fallback = `Analyse rapide de **${data.shopProfile?.shop_name || 'votre boutique'}** :\n• **Catalogue** : ${
        lowQ.length
      } fiche(s) ont un score qualité < 70/100 (ajoutez 3 photos HD + dimensions + description >= 120 caractères).\n• **Stocks** : ${
        oos.length
      } produit(s) en rupture immédiate à réapprovisionner.\n• **Paniers abandonnés** : ${
        data.abandonedCarts.length
      } panier(s) en attente peuvent être relancés avec un coupon -10%.\n• **Recommandation** : Lancez une campagne DKD Ads ciblée sur vos 2 meilleures ventes pour accélérer votre conversion.`;
      setMessages((prev) => [...prev, { role: 'ai', text: fallback }]);
    } finally {
      setLoading(false);
    }
  };

  const quickPrompts = [
    { icon: <TrendingUp className="w-3.5 h-3.5" />, text: 'Pourquoi mes ventes ont-elles baissé ?' },
    { icon: <Megaphone className="w-3.5 h-3.5" />, text: 'Quels produits dois-je promouvoir en priorité ?' },
    { icon: <FileCheck2 className="w-3.5 h-3.5" />, text: 'Comment améliorer mes fiches produits pour mieux convertir ?' },
  ];

  return (
    <div className="fixed inset-0 z-[210] flex justify-end bg-black/60 backdrop-blur-xs" onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-md h-full flex flex-col border-l shadow-2xl ${
          isDark ? 'bg-[#0e111a] border-[#232a3d] text-slate-100' : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        <div className="px-4 py-3.5 border-b border-orange-500/25 bg-gradient-to-r from-orange-500/15 via-amber-500/10 to-transparent flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-orange-500 to-amber-500 text-white flex items-center justify-center shadow-lg shadow-orange-500/30">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <div className="text-sm font-black">DKD AI Business Assistant</div>
              <div className="text-[10.5px] text-orange-400 font-semibold">Analyse temps réel de vos données boutique</div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 py-2.5 flex flex-wrap gap-1.5 border-b border-white/5">
          {quickPrompts.map((qp, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => handleSend(qp.text)}
              className={`text-[11px] font-semibold px-2.5 py-1.5 rounded-xl border flex items-center gap-1.5 cursor-pointer transition ${
                isDark
                  ? 'bg-[#171c2b] border-[#283148] hover:border-orange-500/50 text-slate-200'
                  : 'bg-slate-50 border-slate-200 hover:border-orange-400 text-slate-700'
              }`}
            >
              <span className="text-orange-400">{qp.icon}</span>
              <span className="text-left">{qp.text}</span>
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {messages.map((m, idx) => (
            <div key={idx} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-line ${
                  m.role === 'user'
                    ? 'bg-orange-500 text-white font-semibold'
                    : isDark
                    ? 'bg-[#161b29] border border-[#242c40] text-slate-200'
                    : 'bg-slate-100 border border-slate-200 text-slate-800'
                }`}
              >
                {m.text}
              </div>
            </div>
          ))}
          {loading && (
            <div className="flex items-center gap-2 text-xs text-orange-400 font-semibold">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Analyse de vos ventes et stocks en cours...</span>
            </div>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          className={`p-3 border-t flex items-center gap-2 ${
            isDark ? 'border-[#1f2636] bg-[#0b0d14]' : 'border-slate-200 bg-slate-50'
          }`}
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Posez une question business à DKD IA..."
            className={`flex-1 rounded-xl border px-3 py-2.5 text-xs outline-none ${
              isDark
                ? 'bg-[#141927] border-[#262f45] text-white placeholder:text-slate-500 focus:border-orange-500'
                : 'bg-white border-slate-300 text-slate-900 focus:border-orange-500'
            }`}
          />
          <button
            type="submit"
            disabled={!input.trim() || loading}
            className="p-2.5 rounded-xl bg-orange-500 hover:bg-orange-400 disabled:opacity-40 text-white cursor-pointer"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
};
