/**
 * Promotions & Codes Promo (100 % réels, appliqués au checkout acheteur) + Relance Paniers Abandonnés
 * + Module Publicités & Marketing (en préparation / pause sécurisée)
 */
import React, { useState, useMemo } from 'react';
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
  Copy,
  Check,
  Edit3,
  Clock,
  Sparkles,
  Loader2,
  Wand2,
} from 'lucide-react';
import { EmptySellerState, SellerCard, SellerModal, sellerInputClass } from './SellerUiPrimitives';
import type { SellerBootstrapData, SellerPromotion } from './types';
import { SellerCenterAPI, formatFcfa } from '../../services/sellerCenterApi';
import { openClipTokConversation, sendClipTokMessage } from '../../services/api';

interface Props {
  mode: 'ads' | 'promotions';
  data: SellerBootstrapData;
  isDark: boolean;
  onRefresh: () => void;
  notify: (msg: string) => void;
}

function getPromoVisualStatus(pr: SellerPromotion): { label: string; cls: string; isActiveNow: boolean } {
  const today = new Date().toISOString().slice(0, 10);
  if (pr.status === 'paused') {
    return { label: 'En pause', cls: 'bg-amber-500/15 text-amber-400 border-amber-500/30', isActiveNow: false };
  }
  if (pr.end_date && today > pr.end_date.slice(0, 10)) {
    return { label: 'Expiré', cls: 'bg-slate-500/15 text-slate-400 border-slate-500/30', isActiveNow: false };
  }
  if (pr.usage_limit > 0 && pr.usage_count >= pr.usage_limit) {
    return { label: 'Limite atteinte', cls: 'bg-rose-500/15 text-rose-400 border-rose-500/30', isActiveNow: false };
  }
  if (pr.start_date && today < pr.start_date.slice(0, 10)) {
    return { label: 'Programmé', cls: 'bg-sky-500/15 text-sky-400 border-sky-500/30', isActiveNow: false };
  }
  return { label: 'Actif', cls: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30', isActiveNow: true };
}

export const AdsAndPromotionsView: React.FC<Props> = ({ mode, data, isDark, onRefresh, notify }) => {
  // === PROMOTIONS & CODES PROMO STATE ===
  const [promoSubTab, setPromoSubTab] = useState<'offers' | 'carts'>('offers');
  const [promoModal, setPromoModal] = useState(false);
  const [savingPromo, setSavingPromo] = useState(false);
  const [copiedId, setCopiedId] = useState<string>('');
  const [selectedRecoveryCode, setSelectedRecoveryCode] = useState<string>('');
  const [promoForm, setPromoForm] = useState({
    id: '',
    title: '',
    code: '',
    discount_type: 'percent' as 'percent' | 'fixed',
    discount_value: 10,
    min_purchase: 0,
    start_date: new Date().toISOString().slice(0, 10),
    end_date: '',
    usage_limit: 0,
    status: 'active' as 'active' | 'paused',
  });

  const promoMetrics = useMemo(() => {
    const activeCount = data.promotions.filter((p) => getPromoVisualStatus(p).isActiveNow).length;
    const totalUses = data.promotions.reduce((s, p) => s + Math.max(0, Number(p.usage_count || 0)), 0);
    return { activeCount, totalUses };
  }, [data.promotions]);

  const activePromoCodes = useMemo(
    () => data.promotions.filter((p) => p.code && getPromoVisualStatus(p).isActiveNow),
    [data.promotions]
  );

  const openCreatePromoModal = () => {
    const prefix = (data.shopProfile?.shop_name || 'PROMO')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 5) || 'PROMO';
    setPromoForm({
      id: '',
      title: '',
      code: `${prefix}10`,
      discount_type: 'percent',
      discount_value: 10,
      min_purchase: 0,
      start_date: new Date().toISOString().slice(0, 10),
      end_date: '',
      usage_limit: 0,
      status: 'active',
    });
    setPromoModal(true);
  };

  const openEditPromoModal = (pr: SellerPromotion) => {
    setPromoForm({
      id: pr.id,
      title: pr.title || '',
      code: pr.code || '',
      discount_type: pr.discount_type === 'fixed' ? 'fixed' : 'percent',
      discount_value: Number(pr.discount_value || 10),
      min_purchase: Number(pr.min_purchase || 0),
      start_date: (pr.start_date || '').slice(0, 10) || new Date().toISOString().slice(0, 10),
      end_date: (pr.end_date || '').slice(0, 10),
      usage_limit: Number(pr.usage_limit || 0),
      status: pr.status === 'paused' ? 'paused' : 'active',
    });
    setPromoModal(true);
  };

  const generateRandomCode = () => {
    const words = ['VIP', 'CAMPUS', 'PROMO', 'OFFRE', 'BONUS', 'SHOP'];
    const word = words[Math.floor(Math.random() * words.length)];
    const num = Math.floor(10 + Math.random() * 89);
    setPromoForm((f) => ({ ...f, code: `${word}${num}` }));
  };

  const handleSavePromo = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = promoForm.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (cleanCode.length < 3) {
      notify('Le code promo doit contenir au moins 3 caractères (lettres ou chiffres).');
      return;
    }
    setSavingPromo(true);
    try {
      await SellerCenterAPI.savePromotion({
        id: promoForm.id || undefined,
        promo_type: 'promo_code',
        title: promoForm.title.trim() || `Code ${cleanCode}`,
        code: cleanCode,
        discount_type: promoForm.discount_type,
        discount_value: Number(promoForm.discount_value || 0),
        min_purchase: Math.max(0, Number(promoForm.min_purchase || 0)),
        start_date: promoForm.start_date,
        end_date: promoForm.end_date,
        usage_limit: Math.max(0, Number(promoForm.usage_limit || 0)),
        status: promoForm.status,
      });
      setPromoModal(false);
      notify(
        promoForm.id
          ? `Code promo « ${cleanCode} » mis à jour !`
          : `Code promo « ${cleanCode} » activé ! Vos clients peuvent l'utiliser dès maintenant à la commande.`
      );
      onRefresh();
    } catch (err: any) {
      notify(err?.message || 'Impossible d’enregistrer ce code promo.');
    } finally {
      setSavingPromo(false);
    }
  };

  const handleCopyCode = async (pr: SellerPromotion) => {
    try {
      await navigator.clipboard.writeText(pr.code);
      setCopiedId(pr.id);
      notify(`Code « ${pr.code} » copié !`);
      setTimeout(() => setCopiedId(''), 1800);
    } catch {
      notify(`Code promo : ${pr.code}`);
    }
  };

  const handleTogglePromoStatus = async (pr: SellerPromotion) => {
    const nextStatus = pr.status === 'paused' ? 'active' : 'paused';
    try {
      await SellerCenterAPI.togglePromotionStatus(pr.id, nextStatus);
      notify(nextStatus === 'active' ? `Code « ${pr.code} » réactivé.` : `Code « ${pr.code} » mis en pause.`);
      onRefresh();
    } catch (err: any) {
      notify(err?.message || 'Impossible de modifier le statut.');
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
      const chosenPromo = selectedRecoveryCode
        ? activePromoCodes.find((p) => p.code === selectedRecoveryCode)
        : null;
      const promoLine = chosenPromo
        ? ` Utilisez le code promo ${chosenPromo.code} (${
            chosenPromo.discount_type === 'percent'
              ? `-${chosenPromo.discount_value}%`
              : `-${formatFcfa(chosenPromo.discount_value)}`
          }) directement lors de votre commande !`
        : '';

      if (convId) {
        await sendClipTokMessage(convId, {
          body: `Bonjour ${cart.buyer_name || ''} 👋 Votre article « ${cart.product_title} » vous attend dans votre panier sur ${data.shopProfile?.shop_name || 'notre boutique'}.${promoLine}`,
          productId: cart.product_id,
          productTitle: cart.product_title,
          productPrice: cart.product_price,
          productImage: cart.product_image,
        });
      }
      notify(`Message de relance envoyé à ${cart.buyer_name || 'cet acheteur'} sur ClipTok !`);
    } catch (e: any) {
      notify(e?.message || 'Impossible d’envoyer la relance.');
    }
  };

  // ============================================================================
  // MODE PUBLICITÉS & MARKETING — CONSERVÉ EN PAUSE PROPRE (BIENTÔT DISPONIBLE)
  // ============================================================================
  if (mode === 'ads') {
    return (
      <div className="space-y-4 animate-fadeIn">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div>
            <h2 className="text-base sm:text-lg font-black">Publicités & marketing</h2>
            <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              Mise en avant de produits, campagnes ciblées et suivi des performances
            </p>
          </div>
          <span className="px-3 py-1 rounded-full bg-amber-500/15 text-amber-400 border border-amber-500/30 text-[11px] font-black flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5" /> En préparation
          </span>
        </div>

        <SellerCard isDark={isDark} className="p-6 sm:p-8 text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-orange-500/20 to-amber-500/20 border border-orange-500/30 text-orange-400 flex items-center justify-center mx-auto">
            <Megaphone className="w-7 h-7" />
          </div>
          <div className="space-y-1.5 max-w-lg mx-auto">
            <h3 className="text-base sm:text-lg font-black">Module Publicités & Boost bientôt disponible</h3>
            <p className={`text-xs leading-relaxed ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
              Cet espace est conservé pour activer prochainement la mise en avant sponsorisée de vos produits et de votre boutique, avec suivi réel des vues et des clics. En attendant, utilisez vos{' '}
              <strong>Codes promo</strong>, vos <strong>Annonces boutique</strong> et vos <strong>Vidéos produits</strong> pour booster vos ventes gratuitement.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 max-w-2xl mx-auto pt-2 text-left text-xs">
            <div className={`p-3 rounded-xl border ${isDark ? 'bg-white/[0.03] border-white/10' : 'bg-slate-50 border-slate-200'}`}>
              <div className="font-black text-orange-400 mb-1">1. Mise en avant ciblée</div>
              <p className="text-[11px] opacity-75">Positionnement prioritaire de vos articles sur l’accueil StudyMarket.</p>
            </div>
            <div className={`p-3 rounded-xl border ${isDark ? 'bg-white/[0.03] border-white/10' : 'bg-slate-50 border-slate-200'}`}>
              <div className="font-black text-sky-400 mb-1">2. Statistiques vérifiées</div>
              <p className="text-[11px] opacity-75">Comptage réel des impressions, clics et commandes attribuées.</p>
            </div>
            <div className={`p-3 rounded-xl border ${isDark ? 'bg-white/[0.03] border-white/10' : 'bg-slate-50 border-slate-200'}`}>
              <div className="font-black text-emerald-400 mb-1">3. Maîtrise du budget</div>
              <p className="text-[11px] opacity-75">Activation à la demande, durée contrôlée et arrêt en un clic.</p>
            </div>
          </div>
        </SellerCard>

        {/* Historique en lecture seule si d'anciennes campagnes existent */}
        {data.adCampaigns.length > 0 && (
          <SellerCard isDark={isDark} className="p-4 space-y-2.5">
            <div className="text-xs font-black opacity-80">Historique des campagnes enregistrées ({data.adCampaigns.length})</div>
            <div className="space-y-2">
              {data.adCampaigns.map((c) => (
                <div
                  key={c.id}
                  className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs ${
                    isDark ? 'bg-white/[0.03] border-white/10' : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-black">{c.name}</span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-500/20 text-slate-400 uppercase">
                        {c.status}
                      </span>
                    </div>
                    <div className="text-[11px] opacity-65 mt-0.5">
                      {c.start_date} → {c.end_date} • Budget prévu : {formatFcfa(c.total_budget)}
                    </div>
                  </div>
                  {c.status === 'active' && (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await SellerCenterAPI.setAdStatus(c.id, 'stopped');
                          notify('Campagne arrêtée.');
                          onRefresh();
                        } catch (err: any) {
                          notify(err?.message || 'Erreur lors de l’arrêt.');
                        }
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 text-rose-400 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Square className="w-3 h-3" /> Arrêter
                    </button>
                  )}
                </div>
              ))}
            </div>
          </SellerCard>
        )}
      </div>
    );
  }

  // ============================================================================
  // MODE PROMOTIONS & CODES PROMO (100 % RÉEL + PANIERS ABANDONNÉS)
  // ============================================================================
  return (
    <div className="space-y-4 animate-fadeIn">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <h2 className="text-base sm:text-lg font-black">Promotions & codes promo</h2>
          <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Créez de vrais codes de réduction applicables directement par vos acheteurs lors de la commande, et relancez les paniers abandonnés
          </p>
        </div>
        <button
          type="button"
          onClick={openCreatePromoModal}
          className="px-3.5 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-sm shadow-orange-500/20 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Créer un code promo</span>
        </button>
      </div>

      {/* 3 KPIs 100 % réels */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <SellerCard isDark={isDark} className="p-4">
          <div className="text-[11px] opacity-65 flex items-center gap-1.5">
            <TicketPercent className="w-3.5 h-3.5 text-emerald-400" /> Codes promo actifs
          </div>
          <div className="text-2xl font-black text-emerald-400 mt-1">{promoMetrics.activeCount}</div>
        </SellerCard>
        <SellerCard isDark={isDark} className="p-4">
          <div className="text-[11px] opacity-65 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-orange-400" /> Utilisations réelles
          </div>
          <div className="text-2xl font-black text-orange-400 mt-1">{promoMetrics.totalUses}</div>
        </SellerCard>
        <SellerCard isDark={isDark} className="p-4">
          <div className="text-[11px] opacity-65 flex items-center gap-1.5">
            <ShoppingCart className="w-3.5 h-3.5 text-sky-400" /> Paniers en attente
          </div>
          <div className="text-2xl font-black text-sky-400 mt-1">{data.abandonedCarts.length}</div>
        </SellerCard>
      </div>

      {/* Sous-onglets */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setPromoSubTab('offers')}
          className={`px-3.5 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 cursor-pointer ${
            promoSubTab === 'offers'
              ? 'bg-orange-500 text-white'
              : isDark
              ? 'bg-[#161b29] text-slate-300 border border-white/10'
              : 'bg-white border border-slate-200 text-slate-700'
          }`}
        >
          <TicketPercent className="w-4 h-4" />
          <span>Codes promo boutique ({data.promotions.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setPromoSubTab('carts')}
          className={`px-3.5 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 cursor-pointer ${
            promoSubTab === 'carts'
              ? 'bg-orange-500 text-white'
              : isDark
              ? 'bg-[#161b29] text-slate-300 border border-white/10'
              : 'bg-white border border-slate-200 text-slate-700'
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
            title="Aucun code promo créé"
            description="Créez un code de réduction (en % ou en FCFA) et partagez-le à vos clients : la remise est vérifiée et déduite automatiquement au moment de leur commande."
            actionLabel="Créer mon premier code promo"
            onAction={openCreatePromoModal}
            isDark={isDark}
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {data.promotions.map((pr) => {
              const st = getPromoVisualStatus(pr);
              const discText = pr.discount_type === 'fixed' ? `-${formatFcfa(pr.discount_value)}` : `-${pr.discount_value}%`;
              return (
                <SellerCard key={pr.id} isDark={isDark} className="p-4 flex flex-col justify-between gap-3">
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        {pr.code && (
                          <button
                            type="button"
                            onClick={() => handleCopyCode(pr)}
                            className="px-2.5 py-1 rounded-lg bg-orange-500/15 hover:bg-orange-500/25 border border-orange-500/30 text-orange-400 font-mono font-black text-xs flex items-center gap-1.5 cursor-pointer"
                            title="Cliquer pour copier le code"
                          >
                            <span>{pr.code}</span>
                            {copiedId === pr.id ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                          </button>
                        )}
                        <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 font-black text-xs">
                          {discText}
                        </span>
                      </div>
                      <span className={`px-2 py-0.5 rounded-full border text-[10px] font-black shrink-0 ${st.cls}`}>
                        {st.label}
                      </span>
                    </div>

                    <div className="text-sm font-black">{pr.title}</div>

                    <div className={`text-[11px] space-y-0.5 ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                      <div>
                        Achat minimum : <strong>{pr.min_purchase > 0 ? formatFcfa(pr.min_purchase) : 'Aucun minimum'}</strong>
                      </div>
                      <div>
                        Utilisations : <strong>{pr.usage_count}</strong> / {pr.usage_limit > 0 ? pr.usage_limit : 'Illimité'}
                      </div>
                      <div>
                        Validité : {pr.start_date ? pr.start_date.slice(0, 10) : 'Immédiat'} → {pr.end_date ? pr.end_date.slice(0, 10) : 'Sans limite'}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-1.5 pt-2 border-t border-white/10">
                    <button
                      type="button"
                      onClick={() => handleTogglePromoStatus(pr)}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                        pr.status === 'paused'
                          ? 'bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25'
                          : 'bg-amber-500/15 text-amber-400 hover:bg-amber-500/25'
                      }`}
                    >
                      {pr.status === 'paused' ? (
                        <>
                          <Play className="w-3 h-3" /> Activer
                        </>
                      ) : (
                        <>
                          <Pause className="w-3 h-3" /> Pause
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditPromoModal(pr)}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                        isDark ? 'bg-white/10 hover:bg-white/15 text-white' : 'bg-slate-100 hover:bg-slate-200 text-slate-800'
                      }`}
                    >
                      <Edit3 className="w-3 h-3" /> Modifier
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await SellerCenterAPI.deletePromotion(pr.id);
                          notify('Code promo supprimé.');
                          onRefresh();
                        } catch (err: any) {
                          notify(err?.message || 'Erreur lors de la suppression.');
                        }
                      }}
                      className="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 cursor-pointer"
                      title="Supprimer ce code promo"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </SellerCard>
              );
            })}
          </div>
        )
      ) : (
        <div className="space-y-3">
          {data.abandonedCarts.length > 0 && activePromoCodes.length > 0 && (
            <SellerCard isDark={isDark} className="p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold">Joindre un code promo à vos relances ClipTok (optionnel) :</span>
              <select
                value={selectedRecoveryCode}
                onChange={(e) => setSelectedRecoveryCode(e.target.value)}
                className={`${sellerInputClass(isDark)} !w-auto min-w-[200px]`}
              >
                <option value="">Sans code promo</option>
                {activePromoCodes.map((p) => (
                  <option key={p.id} value={p.code}>
                    {p.code} ({p.discount_type === 'percent' ? `-${p.discount_value}%` : `-${formatFcfa(p.discount_value)}`})
                  </option>
                ))}
              </select>
            </SellerCard>
          )}

          {data.abandonedCarts.length === 0 ? (
            <EmptySellerState
              icon={<ShoppingCart className="w-6 h-6" />}
              title="Aucun panier abandonné détecté"
              description="Lorsqu’un client ajoute l’un de vos produits à son panier sans finaliser sa commande, vous pourrez le relancer en un clic sur ClipTok ici."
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
                      👤 {c.buyer_name || 'Client StudyCloud'} • Valeur : <strong className="text-orange-400">{formatFcfa(c.unit_price * c.quantity)}</strong> • {new Date(c.added_at).toLocaleDateString('fr-FR')}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleRecoverAbandonedCart(c)}
                  className="px-3.5 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-white text-xs font-extrabold flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{selectedRecoveryCode ? `Relancer avec ${selectedRecoveryCode}` : 'Relancer sur ClipTok'}</span>
                </button>
              </SellerCard>
            ))
          )}
        </div>
      )}

      {/* Modale Créer / Modifier un Code Promo */}
      <SellerModal
        open={promoModal}
        onClose={() => setPromoModal(false)}
        title={promoForm.id ? 'Modifier le code promo' : 'Nouveau code promo boutique'}
        subtitle="Vérifié automatiquement et déduit du montant lors de la commande acheteur"
        isDark={isDark}
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleSavePromo} className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold mb-1">Code à saisir par le client *</label>
              <div className="flex gap-1.5">
                <input
                  required
                  minLength={3}
                  maxLength={24}
                  value={promoForm.code}
                  onChange={(e) => setPromoForm({ ...promoForm, code: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '') })}
                  placeholder="EX: RENTREE10"
                  className={`${sellerInputClass(isDark)} font-mono font-black uppercase`}
                />
                <button
                  type="button"
                  onClick={generateRandomCode}
                  className={`px-2.5 rounded-xl border text-[11px] font-bold flex items-center gap-1 shrink-0 cursor-pointer ${
                    isDark ? 'bg-white/5 border-white/10 hover:bg-white/10' : 'bg-slate-100 border-slate-200 hover:bg-slate-200'
                  }`}
                  title="Générer un code automatiquement"
                >
                  <Wand2 className="w-3.5 h-3.5 text-orange-400" />
                </button>
              </div>
            </div>

            <div>
              <label className="block font-bold mb-1">Nom de l’offre *</label>
              <input
                required
                value={promoForm.title}
                onChange={(e) => setPromoForm({ ...promoForm, title: e.target.value })}
                placeholder="Ex : Remise rentrée -15%"
                className={sellerInputClass(isDark)}
              />
            </div>

            <div>
              <label className="block font-bold mb-1">Type de remise</label>
              <select
                value={promoForm.discount_type}
                onChange={(e) => {
                  const nextType = e.target.value === 'fixed' ? 'fixed' : 'percent';
                  setPromoForm({
                    ...promoForm,
                    discount_type: nextType,
                    discount_value: nextType === 'percent' ? Math.min(90, Math.max(1, promoForm.discount_value || 10)) : Math.max(500, promoForm.discount_value || 1000),
                  });
                }}
                className={sellerInputClass(isDark)}
              >
                <option value="percent">Pourcentage (%)</option>
                <option value="fixed">Montant fixe (FCFA)</option>
              </select>
            </div>

            <div>
              <label className="block font-bold mb-1">
                {promoForm.discount_type === 'percent' ? 'Remise (1 à 90 %)' : 'Remise fixe (FCFA)'}
              </label>
              <input
                type="number"
                required
                min={promoForm.discount_type === 'percent' ? 1 : 50}
                max={promoForm.discount_type === 'percent' ? 90 : 50000000}
                value={promoForm.discount_value}
                onChange={(e) => setPromoForm({ ...promoForm, discount_value: Number(e.target.value) })}
                className={sellerInputClass(isDark)}
              />
            </div>

            <div>
              <label className="block font-bold mb-1">Achat minimum (FCFA, 0 = aucun)</label>
              <input
                type="number"
                min={0}
                value={promoForm.min_purchase}
                onChange={(e) => setPromoForm({ ...promoForm, min_purchase: Number(e.target.value) })}
                className={sellerInputClass(isDark)}
              />
            </div>

            <div>
              <label className="block font-bold mb-1">Limite d’utilisations (0 = illimité)</label>
              <input
                type="number"
                min={0}
                value={promoForm.usage_limit}
                onChange={(e) => setPromoForm({ ...promoForm, usage_limit: Number(e.target.value) })}
                className={sellerInputClass(isDark)}
              />
            </div>

            <div>
              <label className="block font-bold mb-1">Date de début</label>
              <input
                type="date"
                value={promoForm.start_date}
                onChange={(e) => setPromoForm({ ...promoForm, start_date: e.target.value })}
                className={sellerInputClass(isDark)}
              />
            </div>

            <div>
              <label className="block font-bold mb-1">Date de fin (optionnelle)</label>
              <input
                type="date"
                value={promoForm.end_date}
                onChange={(e) => setPromoForm({ ...promoForm, end_date: e.target.value })}
                className={sellerInputClass(isDark)}
              />
            </div>
          </div>

          <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-[11px] leading-relaxed">
            <span className="font-black text-emerald-400">Aperçu acheteur :</span> en saisissant{' '}
            <code className="px-1.5 py-0.5 rounded bg-orange-500/20 text-orange-400 font-black">{promoForm.code || 'CODE'}</code>, votre client obtiendra{' '}
            <strong>
              {promoForm.discount_type === 'percent'
                ? `-${Math.min(90, Math.max(1, promoForm.discount_value || 0))}%`
                : `-${formatFcfa(promoForm.discount_value || 0)}`}
            </strong>
            {promoForm.min_purchase > 0 ? ` dès ${formatFcfa(promoForm.min_purchase)} d’achat` : ' sans minimum d’achat'} dans votre boutique.
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setPromoModal(false)}
              className={`px-3.5 py-2 rounded-xl font-bold cursor-pointer ${isDark ? 'bg-white/5 hover:bg-white/10' : 'bg-slate-100 hover:bg-slate-200'}`}
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={savingPromo}
              className="px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-white font-extrabold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {savingPromo && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{promoForm.id ? 'Enregistrer' : 'Activer ce code promo'}</span>
            </button>
          </div>
        </form>
      </SellerModal>
    </div>
  );
};
