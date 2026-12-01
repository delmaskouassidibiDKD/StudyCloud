/**
 * DKD Ads Center (Pages 22–27) + Promotions, Coupons, Smart Bundles & Abandoned Cart Recovery (Pages 26, 39–40)
 */
import React, { useState, useMemo } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import {
  Megaphone,
  Plus,
  Pause,
  Play,
  Square,
  TicketPercent,
  ShoppingCart,
  Send,
  Trash2,
  CheckCircle2,
  Sparkles,
} from 'lucide-react';
import { EmptySellerState, SellerCard, SellerModal, sellerInputClass } from './SellerUiPrimitives';
import type { SellerBootstrapData } from './types';
import { SellerCenterAPI, formatFcfa } from '../../services/sellerCenterApi';
import { openClipTokConversation, sendClipTokMessage } from '../../services/api';

const PROMO_TYPES = [
  { id: 'promo_code', label: 'Code promotionnel' },
  { id: 'coupon', label: 'Coupon personnalisé' },
  { id: 'flash_sale', label: 'Vente flash' },
  { id: 'loyalty', label: 'Réduction de fidélité' },
  { id: 'welcome', label: 'Offre de bienvenue' },
  { id: 'volume', label: 'Offre de quantité / Tarif dégressif' },
  { id: 'bundle', label: 'Pack de produits (Smart Bundle / Group Buying)' },
  { id: 'subscriber', label: 'Promotion réservée aux abonnés' },
  { id: 'referral', label: 'Offre de parrainage' },
  { id: 'affiliate', label: "Programme d'affiliation" },
];

interface Props {
  mode: 'ads' | 'promotions';
  data: SellerBootstrapData;
  isDark: boolean;
  onRefresh: () => void;
  notify: (msg: string) => void;
}

export const AdsAndPromotionsView: React.FC<Props> = ({ mode, data, isDark, onRefresh, notify }) => {
  // === DKD ADS CENTER STATE ===
  const [adModal, setAdModal] = useState(false);
  const [adStep, setAdStep] = useState<'form' | 'confirm'>('form');
  const [adForm, setAdForm] = useState({
    id: '',
    name: '',
    promote_type: 'product',
    target_ids: [] as string[],
    objective: 'sales',
    country: "Côte d'Ivoire",
    city: 'Abidjan',
    category: data.shopProfile?.shop_category || 'Électronique',
    interests: 'Étudiants, High-Tech, Mode',
    customerType: 'Tous',
    audienceSegment: 'all',
    consentRetargeting: false,
    daily_budget: 1500,
    duration_days: 7,
    start_date: new Date().toISOString().slice(0, 10),
  });

  // === PROMOTIONS & COUPONS STATE ===
  const [promoSubTab, setPromoSubTab] = useState<'offers' | 'carts'>('offers');
  const [promoModal, setPromoModal] = useState(false);
  const [promoForm, setPromoForm] = useState({
    promo_type: 'promo_code',
    title: '',
    code: 'DKD10',
    discount_type: 'percent' as 'percent' | 'fixed',
    discount_value: 10,
    min_purchase: 5000,
    min_qty: 1,
    audience: 'all',
    start_date: new Date().toISOString().slice(0, 10),
    end_date: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
    usage_limit: 100,
    tiers: [
      { min_qty: 1, unit_price: 5000 },
      { min_qty: 5, unit_price: 4500 },
      { min_qty: 10, unit_price: 4000 },
    ],
  });

  const adStats = useMemo(() => {
    const impressions = data.adCampaigns.reduce((s, c) => s + Number(c.impressions || 0), 0);
    const clicks = data.adCampaigns.reduce((s, c) => s + Number(c.clicks || 0), 0);
    const spent = data.adCampaigns.reduce((s, c) => s + Number(c.spent || 0), 0);
    const rev = data.adCampaigns.reduce((s, c) => s + Number(c.revenue_generated || 0), 0);
    const orders = data.adCampaigns.reduce((s, c) => s + Number(c.orders_generated || 0), 0);
    const ctr = impressions > 0 ? +((clicks / impressions) * 100).toFixed(2) : 0;
    const roas = spent > 0 ? +(rev / spent).toFixed(2) : 0;
    return { impressions, clicks, spent, rev, orders, ctr, roas };
  }, [data.adCampaigns]);

  const weeklyAdsChart = useMemo(
    () =>
      ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'].map((day, idx) => ({
        day,
        impressions: Math.max(0, Math.round((adStats.impressions / 7) * (0.8 + (idx % 3) * 0.2))),
        clics: Math.max(0, Math.round((adStats.clicks / 7) * (0.7 + (idx % 4) * 0.2))),
      })),
    [adStats]
  );

  const estimatedTotalBudget = Math.max(500, adForm.daily_budget * adForm.duration_days);
  const estimatedReach = Math.round(estimatedTotalBudget * 2.4);

  const handleConfirmAd = async () => {
    try {
      const endDate = new Date(new Date(adForm.start_date).getTime() + adForm.duration_days * 86400000)
        .toISOString()
        .slice(0, 10);
      await SellerCenterAPI.saveAdCampaign({
        id: adForm.id || undefined,
        name: adForm.name.trim() || `Campagne ${adForm.promote_type} ${new Date().toLocaleDateString('fr-FR')}`,
        promote_type: adForm.promote_type,
        target_ids: adForm.target_ids,
        objective: adForm.objective,
        targeting: {
          country: adForm.country,
          city: adForm.city,
          category: adForm.category,
          interests: adForm.interests,
          customerType: adForm.customerType,
          audienceSegment: adForm.audienceSegment,
          consentRetargeting: adForm.consentRetargeting,
        },
        daily_budget: adForm.daily_budget,
        total_budget: estimatedTotalBudget,
        duration_days: adForm.duration_days,
        start_date: adForm.start_date,
        end_date: endDate,
        status: 'active',
      });
      setAdModal(false);
      setAdStep('form');
      notify('Campagne DKD Ads lancée et enregistrée dans D1 !');
      onRefresh();
    } catch (e: any) {
      notify(e.message || 'Erreur lancement campagne');
    }
  };

  const handleSavePromo = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await SellerCenterAPI.savePromotion({
        ...promoForm,
        title: promoForm.title.trim() || PROMO_TYPES.find((t) => t.id === promoForm.promo_type)?.label || 'Promotion',
      });
      setPromoModal(false);
      setPromoForm((p) => ({ ...p, title: '' }));
      notify('Offre promotionnelle publiée dans D1 !');
      onRefresh();
    } catch (err: any) {
      notify(err.message);
    }
  };

  const handleRecoverAbandonedCart = async (cart: SellerBootstrapData['abandonedCarts'][0]) => {
    try {
      const conv: any = await openClipTokConversation({
        targetUserId: cart.user_id,
        targetName: cart.buyer_name || 'Client',
        targetPhone: cart.buyer_phone || '',
        productId: cart.product_id,
        productTitle: cart.product_title,
        productPrice: cart.product_price,
        productImage: cart.product_image,
      });
      const convId = conv?.conversation?.id;
      if (convId) {
        await sendClipTokMessage(convId, {
          body: `Bonjour ${cart.buyer_name || ''} 👋 Votre article « ${cart.product_title} » vous attend dans votre panier ! Profitez d'une livraison rapide sur ${data.shopProfile?.shop_name || 'notre boutique'}.`,
          productId: cart.product_id,
          productTitle: cart.product_title,
          productPrice: cart.product_price,
          productImage: cart.product_image,
        });
      }
      notify(`Relance panier envoyée à ${cart.buyer_name || 'cet acheteur'} !`);
    } catch (e: any) {
      notify(e.message || 'Impossible d’envoyer la relance');
    }
  };

  // ============================================================================
  // MODE PUBLICITÉS & MARKETING — DKD ADS CENTER (Pages 22–27)
  // ============================================================================
  if (mode === 'ads') {
    return (
      <div className="space-y-4 animate-fadeIn">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div>
            <h2 className="text-base sm:text-lg font-black">DKD Ads Center — Publicités & Marketing</h2>
            <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              Créez des campagnes ciblées, maîtrisez votre budget quotidien et suivez votre ROAS en temps réel
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setAdForm((p) => ({ ...p, id: '', name: '' }));
              setAdStep('form');
              setAdModal(true);
            }}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-md shadow-orange-500/25 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Créer une campagne</span>
          </button>
        </div>

        {/* Insights & Graphique Impressions / Clics (Style Imprezia Page 22) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <SellerCard isDark={isDark} className="p-4">
            <div className="text-[11px] opacity-65">Impressions totales</div>
            <div className="text-xl font-black text-amber-400 mt-1">{adStats.impressions.toLocaleString('fr-FR')}</div>
          </SellerCard>
          <SellerCard isDark={isDark} className="p-4">
            <div className="text-[11px] opacity-65">Clics & CTR moyen</div>
            <div className="text-xl font-black text-sky-400 mt-1">{adStats.clicks.toLocaleString('fr-FR')} ({adStats.ctr}%)</div>
          </SellerCard>
          <SellerCard isDark={isDark} className="p-4">
            <div className="text-[11px] opacity-65">Dépenses totales</div>
            <div className="text-xl font-black text-orange-400 mt-1">{formatFcfa(adStats.spent)}</div>
          </SellerCard>
          <SellerCard isDark={isDark} className="p-4">
            <div className="text-[11px] opacity-65">ROAS & Commandes pub</div>
            <div className="text-xl font-black text-emerald-400 mt-1">{adStats.roas}x ({adStats.orders} cmd)</div>
          </SellerCard>
        </div>

        <SellerCard isDark={isDark} className="p-4 space-y-2">
          <h3 className="text-xs font-black">Marketing Insights — Impressions vs Clics (7 jours)</h3>
          <div className="h-[200px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={weeklyAdsChart}>
                <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#1e2536' : '#e2e8f0'} />
                <XAxis dataKey="day" tick={{ fill: '#94a3b8', fontSize: 11 }} />
                <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} />
                <Tooltip contentStyle={{ backgroundColor: isDark ? '#0f131f' : '#fff', borderRadius: 12, fontSize: 12 }} />
                <Bar dataKey="impressions" name="Impressions" fill="#f59e0b" radius={[6, 6, 0, 0]} />
                <Bar dataKey="clics" name="Clics" fill="#38bdf8" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </SellerCard>

        {/* Liste des Campagnes (11 métriques + Pause/Reprendre/Arrêter) */}
        {data.adCampaigns.length === 0 ? (
          <EmptySellerState
            icon={<Megaphone className="w-6 h-6" />}
            title="Aucune campagne publicitaire active"
            description="Boostez un produit, une vidéo, une collection ou toute votre boutique auprès d’acheteurs ciblés."
            actionLabel="Lancer ma première campagne"
            onAction={() => setAdModal(true)}
            isDark={isDark}
          />
        ) : (
          <div className="space-y-2.5">
            {data.adCampaigns.map((c) => {
              const cpc = c.clicks > 0 ? Math.round(c.spent / c.clicks) : 0;
              const cpo = c.orders_generated > 0 ? Math.round(c.spent / c.orders_generated) : 0;
              const roas = c.spent > 0 ? +(c.revenue_generated / c.spent).toFixed(2) : 0;
              const postAdProfit = Math.round(c.revenue_generated * 0.35 - c.spent);
              return (
                <SellerCard key={c.id} isDark={isDark} className="p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-black">{c.name}</span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                          c.status === 'active' ? 'bg-emerald-500/20 text-emerald-400' : c.status === 'paused' ? 'bg-amber-500/20 text-amber-400' : 'bg-rose-500/20 text-rose-400'
                        }`}>
                          {c.status}
                        </span>
                      </div>
                      <div className="text-[11px] opacity-65 mt-0.5">
                        Cible : {c.promote_type} • Objectif : {c.objective} • Budget : {formatFcfa(c.daily_budget)}/j ({formatFcfa(c.total_budget)} total) • {c.start_date} → {c.end_date}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {c.status === 'active' ? (
                        <button
                          type="button"
                          onClick={async () => { await SellerCenterAPI.setAdStatus(c.id, 'paused'); notify('Campagne mise en pause.'); onRefresh(); }}
                          className="px-2.5 py-1.5 rounded-xl bg-amber-500/15 text-amber-400 text-xs font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <Pause className="w-3.5 h-3.5" /> Pause
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={async () => { await SellerCenterAPI.setAdStatus(c.id, 'active'); notify('Campagne reprise !'); onRefresh(); }}
                          className="px-2.5 py-1.5 rounded-xl bg-emerald-500/15 text-emerald-400 text-xs font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5" /> Reprendre
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={async () => { await SellerCenterAPI.setAdStatus(c.id, 'stopped'); notify('Campagne arrêtée.'); onRefresh(); }}
                        className="px-2.5 py-1.5 rounded-xl bg-rose-500/15 text-rose-400 text-xs font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Square className="w-3 h-3" /> Arrêter
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-[11px] pt-2 border-t border-white/10">
                    <div><span className="opacity-60 block">Impressions / Portée</span><strong>{c.impressions} / {c.reach}</strong></div>
                    <div><span className="opacity-60 block">Clics / Vues vidéo</span><strong>{c.clicks} / {c.video_views}</strong></div>
                    <div><span className="opacity-60 block">Paniers / Cmd</span><strong>{c.add_to_cart} / {c.orders_generated}</strong></div>
                    <div><span className="opacity-60 block">CPC / CPO</span><strong>{formatFcfa(cpc)} / {formatFcfa(cpo)}</strong></div>
                    <div><span className="opacity-60 block">ROAS</span><strong className="text-emerald-400">{roas}x</strong></div>
                    <div><span className="opacity-60 block">Bénéf. après pub</span><strong className={postAdProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'}>{formatFcfa(postAdProfit)}</strong></div>
                  </div>
                </SellerCard>
              );
            })}
          </div>
        )}

        {/* Modale Création de Campagne + Confirmation avant paiement */}
        <SellerModal open={adModal} onClose={() => setAdModal(false)} title="Créer une campagne DKD Ads" subtitle="Ciblage précis, budget maîtrisé et confirmation avant paiement" isDark={isDark}>
          {adStep === 'form' ? (
            <div className="space-y-3.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-bold mb-1">Nom de la campagne *</label>
                  <input value={adForm.name} onChange={(e) => setAdForm({ ...adForm, name: e.target.value })} placeholder="Ex: Boost Rentrée Campus 2026" className={sellerInputClass(isDark)} />
                </div>
                <div>
                  <label className="block font-bold mb-1">A. Que souhaitez-vous promouvoir ?</label>
                  <select value={adForm.promote_type} onChange={(e) => setAdForm({ ...adForm, promote_type: e.target.value })} className={sellerInputClass(isDark)}>
                    <option value="product">Un produit</option>
                    <option value="multi_products">Plusieurs produits</option>
                    <option value="shop">Toute ma boutique</option>
                    <option value="video">Une vidéo produit</option>
                    <option value="collection">Une collection</option>
                    <option value="promo">Une offre promotionnelle</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold mb-1">B. Objectif publicitaire</label>
                  <select value={adForm.objective} onChange={(e) => setAdForm({ ...adForm, objective: e.target.value })} className={sellerInputClass(isDark)}>
                    <option value="views">Augmenter les vues</option>
                    <option value="clicks">Obtenir plus de clics</option>
                    <option value="sales">Augmenter les ventes</option>
                    <option value="messages">Obtenir plus de messages</option>
                    <option value="followers">Gagner des abonnés</option>
                    <option value="visits">Augmenter les visites de la boutique</option>
                    <option value="collection">Faire connaître une nouvelle collection</option>
                  </select>
                </div>
              </div>

              {(adForm.promote_type === 'product' || adForm.promote_type === 'multi_products') && (
                <div>
                  <label className="block font-bold mb-1">Sélectionner le(s) produit(s) à promouvoir</label>
                  <div className="max-h-32 overflow-y-auto border border-white/10 rounded-xl p-2 space-y-1">
                    {data.products.map((p) => (
                      <label key={p.id} className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={adForm.target_ids.includes(p.id)}
                          onChange={(e) =>
                            setAdForm((f) => ({
                              ...f,
                              target_ids: e.target.checked ? [...f.target_ids, p.id] : f.target_ids.filter((x) => x !== p.id),
                            }))
                          }
                          className="accent-orange-500"
                        />
                        <span className="truncate">{p.title} ({formatFcfa(p.price_num)})</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <div className="p-3 rounded-xl bg-white/5 border border-white/10 space-y-2.5">
                <div className="font-black text-orange-400">C. Ciblage publicitaire</div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  <input placeholder="Pays" value={adForm.country} onChange={(e) => setAdForm({ ...adForm, country: e.target.value })} className={sellerInputClass(isDark)} />
                  <input placeholder="Ville / Zone" value={adForm.city} onChange={(e) => setAdForm({ ...adForm, city: e.target.value })} className={sellerInputClass(isDark)} />
                  <input placeholder="Catégorie" value={adForm.category} onChange={(e) => setAdForm({ ...adForm, category: e.target.value })} className={sellerInputClass(isDark)} />
                  <input placeholder="Centres d'intérêt" value={adForm.interests} onChange={(e) => setAdForm({ ...adForm, interests: e.target.value })} className={sellerInputClass(isDark)} />
                  <input placeholder="Type clientèle" value={adForm.customerType} onChange={(e) => setAdForm({ ...adForm, customerType: e.target.value })} className={sellerInputClass(isDark)} />
                  <select value={adForm.audienceSegment} onChange={(e) => setAdForm({ ...adForm, audienceSegment: e.target.value })} className={sellerInputClass(isDark)}>
                    <option value="all">Tous clients</option>
                    <option value="new">Nouveaux clients</option>
                    <option value="returning">Anciens clients</option>
                    <option value="retargeting">Visiteurs ayant déjà consulté</option>
                  </select>
                </div>
                <label className="flex items-center gap-2 text-[11px] cursor-pointer">
                  <input type="checkbox" checked={adForm.consentRetargeting} onChange={(e) => setAdForm({ ...adForm, consentRetargeting: e.target.checked })} className="accent-orange-500" />
                  <span>Recibler les visiteurs ayant consulté mes produits (selon consentement et règles de confidentialité DKD)</span>
                </label>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block font-bold mb-1">Budget / jour (FCFA)</label>
                  <input type="number" min={500} step={500} value={adForm.daily_budget} onChange={(e) => setAdForm({ ...adForm, daily_budget: Number(e.target.value) })} className={sellerInputClass(isDark)} />
                </div>
                <div>
                  <label className="block font-bold mb-1">Durée (jours)</label>
                  <input type="number" min={1} max={90} value={adForm.duration_days} onChange={(e) => setAdForm({ ...adForm, duration_days: Number(e.target.value) })} className={sellerInputClass(isDark)} />
                </div>
                <div>
                  <label className="block font-bold mb-1">Date début</label>
                  <input type="date" value={adForm.start_date} onChange={(e) => setAdForm({ ...adForm, start_date: e.target.value })} className={sellerInputClass(isDark)} />
                </div>
              </div>

              <div className="p-3 rounded-xl bg-orange-500/10 border border-orange-500/30 flex items-center justify-between">
                <span>Coût total estimé ({adForm.duration_days}j) • Portée ~{estimatedReach.toLocaleString('fr-FR')} vues</span>
                <strong className="text-base text-orange-400">{formatFcfa(estimatedTotalBudget)}</strong>
              </div>

              <div className="flex justify-end">
                <button type="button" onClick={() => setAdStep('confirm')} className="px-4 py-2 rounded-xl bg-orange-500 text-white font-extrabold cursor-pointer">
                  Continuer vers confirmation →
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4 text-xs">
              <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 space-y-2">
                <div className="font-black text-emerald-400 flex items-center gap-1.5 text-sm">
                  <CheckCircle2 className="w-4 h-4" /> Confirmation avant paiement & lancement
                </div>
                <div>Campagne : <strong>{adForm.name || 'Nouvelle campagne DKD'}</strong></div>
                <div>Cible : <strong>{adForm.promote_type}</strong> • Objectif : <strong>{adForm.objective}</strong></div>
                <div>Zone : <strong>{adForm.city}, {adForm.country}</strong> • Durée : <strong>{adForm.duration_days} jour(s)</strong></div>
                <div className="text-base font-black text-orange-400 pt-1">Budget total validé : {formatFcfa(estimatedTotalBudget)}</div>
              </div>
              <div className="flex justify-between">
                <button type="button" onClick={() => setAdStep('form')} className="px-3.5 py-2 rounded-xl border border-white/15 font-bold cursor-pointer">← Modifier</button>
                <button type="button" onClick={handleConfirmAd} className="px-5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-white font-black cursor-pointer">
                  Confirmer & Lancer la campagne
                </button>
              </div>
            </div>
          )}
        </SellerModal>
      </div>
    );
  }

  // ============================================================================
  // MODE PROMOTIONS, COUPONS, SMART BUNDLES & ABANDONED CART RECOVERY (Pages 26, 39–40)
  // ============================================================================
  return (
    <div className="space-y-4 animate-fadeIn">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <h2 className="text-base sm:text-lg font-black">Promotions, Coupons, Smart Bundles & Paniers Abandonnés</h2>
          <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Codes promos, ventes flash, tarifs dégressifs par lot, parrainage, affiliation et relance paniers abandonnés
          </p>
        </div>
        <button
          type="button"
          onClick={() => setPromoModal(true)}
          className="px-3.5 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Créer une offre / pack</span>
        </button>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setPromoSubTab('offers')}
          className={`px-3.5 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 cursor-pointer ${
            promoSubTab === 'offers' ? 'bg-orange-500 text-white' : isDark ? 'bg-[#161b29] text-slate-300' : 'bg-white border border-slate-200'
          }`}
        >
          <TicketPercent className="w-4 h-4" />
          <span>Promotions & Packs ({data.promotions.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setPromoSubTab('carts')}
          className={`px-3.5 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 cursor-pointer ${
            promoSubTab === 'carts' ? 'bg-orange-500 text-white' : isDark ? 'bg-[#161b29] text-slate-300' : 'bg-white border border-slate-200'
          }`}
        >
          <ShoppingCart className="w-4 h-4" />
          <span>Paniers abandonnés ({data.abandonedCarts.length})</span>
        </button>
      </div>

      {promoSubTab === 'offers' ? (
        data.promotions.length === 0 ? (
          <EmptySellerState
            icon={<TicketPercent className="w-6 h-6" />}
            title="Aucune promotion active"
            description="Créez des codes promos, ventes flash, offres de bienvenue, lots Smart Bundle ou programmes d'affiliation."
            actionLabel="Créer ma première offre"
            onAction={() => setPromoModal(true)}
            isDark={isDark}
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {data.promotions.map((pr) => (
              <SellerCard key={pr.id} isDark={isDark} className="p-4 flex items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-black">{pr.title}</span>
                    {pr.code && <code className="px-2 py-0.5 rounded bg-orange-500/20 text-orange-400 font-black text-[10.5px]">{pr.code}</code>}
                  </div>
                  <div className="text-xs opacity-75">
                    Type : <strong>{PROMO_TYPES.find((t) => t.id === pr.promo_type)?.label || pr.promo_type}</strong> • Remise : <strong className="text-emerald-400">{pr.discount_type === 'percent' ? `-${pr.discount_value}%` : `-${formatFcfa(pr.discount_value)}`}</strong>
                  </div>
                  <div className="text-[10.5px] opacity-60">
                    Min achat : {formatFcfa(pr.min_purchase)} • Utilisations : {pr.usage_count}/{pr.usage_limit || '∞'} • {pr.start_date} → {pr.end_date || 'Illimité'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={async () => { await SellerCenterAPI.deletePromotion(pr.id); notify('Promotion supprimée.'); onRefresh(); }}
                  className="p-2 rounded-xl bg-rose-500/15 text-rose-400 cursor-pointer shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </SellerCard>
            ))}
          </div>
        )
      ) : (
        <div className="space-y-2.5">
          {data.abandonedCarts.length === 0 ? (
            <EmptySellerState
              icon={<ShoppingCart className="w-6 h-6" />}
              title="Aucun panier abandonné détecté"
              description="Lorsqu’un visiteur ajoute l’un de vos produits au panier sans finaliser sa commande, vous pourrez le relancer ici."
              isDark={isDark}
            />
          ) : (
            data.abandonedCarts.map((c) => (
              <SellerCard key={c.id} isDark={isDark} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  {c.product_image && <img src={c.product_image} alt="" className="w-11 h-11 rounded-xl object-cover shrink-0" />}
                  <div className="min-w-0">
                    <div className="text-xs font-black truncate">{c.product_title} × {c.quantity}</div>
                    <div className="text-[11px] opacity-70">
                      👤 {c.buyer_name || 'Visiteur'} • Valeur : <strong className="text-orange-400">{formatFcfa(c.unit_price * c.quantity)}</strong> • {new Date(c.added_at).toLocaleDateString('fr-FR')}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleRecoverAbandonedCart(c)}
                  className="px-3.5 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-white text-xs font-extrabold flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" /> Relancer le client
                </button>
              </SellerCard>
            ))
          )}
        </div>
      )}

      {/* Modale Création Promotion / Smart Bundle */}
      <SellerModal open={promoModal} onClose={() => setPromoModal(false)} title="Nouvelle offre marketing / Smart Bundle" isDark={isDark}>
        <form onSubmit={handleSavePromo} className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold mb-1">Type d’outil marketing</label>
              <select value={promoForm.promo_type} onChange={(e) => setPromoForm({ ...promoForm, promo_type: e.target.value })} className={sellerInputClass(isDark)}>
                {PROMO_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
              </select>
            </div>
            <div>
              <label className="block font-bold mb-1">Titre de l’offre *</label>
              <input required value={promoForm.title} onChange={(e) => setPromoForm({ ...promoForm, title: e.target.value })} placeholder="Ex: Vente Flash Week-End -20%" className={sellerInputClass(isDark)} />
            </div>
            <div>
              <label className="block font-bold mb-1">Code promo / coupon</label>
              <input value={promoForm.code} onChange={(e) => setPromoForm({ ...promoForm, code: e.target.value.toUpperCase() })} className={sellerInputClass(isDark)} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-bold mb-1">Type remise</label>
                <select value={promoForm.discount_type} onChange={(e) => setPromoForm({ ...promoForm, discount_type: e.target.value as any })} className={sellerInputClass(isDark)}>
                  <option value="percent">% Pourcentage</option>
                  <option value="fixed">FCFA Fixe</option>
                </select>
              </div>
              <div>
                <label className="block font-bold mb-1">Valeur</label>
                <input type="number" value={promoForm.discount_value} onChange={(e) => setPromoForm({ ...promoForm, discount_value: Number(e.target.value) })} className={sellerInputClass(isDark)} />
              </div>
            </div>
            <div>
              <label className="block font-bold mb-1">Achat minimum (FCFA)</label>
              <input type="number" value={promoForm.min_purchase} onChange={(e) => setPromoForm({ ...promoForm, min_purchase: Number(e.target.value) })} className={sellerInputClass(isDark)} />
            </div>
            <div>
              <label className="block font-bold mb-1">Limite d’utilisations</label>
              <input type="number" value={promoForm.usage_limit} onChange={(e) => setPromoForm({ ...promoForm, usage_limit: Number(e.target.value) })} className={sellerInputClass(isDark)} />
            </div>
            <div>
              <label className="block font-bold mb-1">Date début</label>
              <input type="date" value={promoForm.start_date} onChange={(e) => setPromoForm({ ...promoForm, start_date: e.target.value })} className={sellerInputClass(isDark)} />
            </div>
            <div>
              <label className="block font-bold mb-1">Date fin</label>
              <input type="date" value={promoForm.end_date} onChange={(e) => setPromoForm({ ...promoForm, end_date: e.target.value })} className={sellerInputClass(isDark)} />
            </div>
          </div>

          {(promoForm.promo_type === 'bundle' || promoForm.promo_type === 'volume') && (
            <div className="p-3 rounded-xl bg-orange-500/10 border border-orange-500/30 space-y-2">
              <div className="font-black text-orange-400 flex items-center gap-1">
                <Sparkles className="w-3.5 h-3.5" /> Paliers Smart Bundle & Group Buying (ex: 1 @ 5000 F, 5 @ 4500 F, 10 @ 4000 F)
              </div>
              {promoForm.tiers.map((tr, i) => (
                <div key={i} className="grid grid-cols-2 gap-2">
                  <input type="number" value={tr.min_qty} onChange={(e) => setPromoForm((p) => ({ ...p, tiers: p.tiers.map((x, idx) => (idx === i ? { ...x, min_qty: Number(e.target.value) } : x)) }))} className={sellerInputClass(isDark)} placeholder="Qté min" />
                  <input type="number" value={tr.unit_price} onChange={(e) => setPromoForm((p) => ({ ...p, tiers: p.tiers.map((x, idx) => (idx === i ? { ...x, unit_price: Number(e.target.value) } : x)) }))} className={sellerInputClass(isDark)} placeholder="Prix unitaire FCFA" />
                </div>
              ))}
            </div>
          )}

          <div className="flex justify-end pt-2">
            <button type="submit" className="px-4 py-2 rounded-xl bg-orange-500 text-white font-extrabold cursor-pointer">
              Publier cette offre
            </button>
          </div>
        </form>
      </SellerModal>
    </div>
  );
};
