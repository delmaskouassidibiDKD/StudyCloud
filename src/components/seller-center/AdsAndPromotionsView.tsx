/**
 * Promotions & Codes Promo (100 % réels, appliqués au checkout acheteur) + Relance Paniers Abandonnés
 * + Module Publicités & Marketing (en préparation / pause sécurisée)
 */
import React, { useState, useMemo } from 'react';
import {
  Plus,
  Pause,
  Play,
  TicketPercent,
  ShoppingCart,
  Send,
  Trash2,
  Copy,
  Check,
  Edit3,
  Clock,
  Loader2,
  Wand2,
  Zap,
  Search,
  Package,
  TrendingUp,
} from 'lucide-react';
import { EmptySellerState, SellerCard, SellerModal, sellerInputClass } from './SellerUiPrimitives';
import type { SellerBootstrapData, SellerPromotion } from './types';
import { SellerCenterAPI, formatFcfa } from '../../services/sellerCenterApi';
import { openClipTokConversation, sendClipTokMessage } from '../../services/api';
import { SellerAdsManagerPanel } from './SellerAdsManagerPanel';

interface Props {
  mode: 'ads' | 'promotions';
  data: SellerBootstrapData;
  isDark: boolean;
  onRefresh: () => void;
  notify: (msg: string) => void;
}

function toDatetimeLocalValue(iso?: string): string {
  if (!iso) return '';
  const ms = Date.parse(iso.length <= 10 ? `${iso}T00:00:00` : iso);
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatDateTimeDisplay(iso?: string): string {
  if (!iso) return 'Sans limite';
  const ms = Date.parse(iso.length <= 10 ? `${iso}T23:59:59` : iso);
  if (!Number.isFinite(ms)) return iso.slice(0, 10);
  const d = new Date(ms);
  if (iso.length <= 10) return d.toLocaleDateString('fr-FR');
  return d.toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getPromoVisualStatus(pr: SellerPromotion): { label: string; cls: string; isActiveNow: boolean } {
  const nowMs = Date.now();
  const today = new Date().toISOString().slice(0, 10);
  if (pr.status === 'paused') {
    return { label: 'En pause', cls: 'bg-amber-500/15 text-amber-400 border-amber-500/30', isActiveNow: false };
  }
  if (pr.status === 'ended') {
    return { label: 'Expirée', cls: 'bg-slate-500/15 text-slate-400 border-slate-500/30', isActiveNow: false };
  }
  if (pr.end_date) {
    const endMs = pr.end_date.length > 10 ? Date.parse(pr.end_date) : Date.parse(`${pr.end_date.slice(0, 10)}T23:59:59Z`);
    if (Number.isFinite(endMs) ? nowMs > endMs : today > pr.end_date.slice(0, 10)) {
      return { label: 'Expirée', cls: 'bg-slate-500/15 text-slate-400 border-slate-500/30', isActiveNow: false };
    }
  }
  if (pr.usage_limit > 0 && pr.usage_count >= pr.usage_limit) {
    return { label: 'Limite atteinte', cls: 'bg-rose-500/15 text-rose-400 border-rose-500/30', isActiveNow: false };
  }
  if (pr.start_date) {
    const startMs = pr.start_date.length > 10 ? Date.parse(pr.start_date) : Date.parse(`${pr.start_date.slice(0, 10)}T00:00:00Z`);
    if (Number.isFinite(startMs) ? nowMs < startMs : today < pr.start_date.slice(0, 10)) {
      return { label: 'Programmée', cls: 'bg-sky-500/15 text-sky-400 border-sky-500/30', isActiveNow: false };
    }
  }
  return { label: 'Active', cls: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30', isActiveNow: true };
}

export const AdsAndPromotionsView: React.FC<Props> = ({ mode, data, isDark, onRefresh, notify }) => {
  // === PROMOTIONS, OFFRES FLASH & CODES PROMO STATE ===
  const [promoSubTab, setPromoSubTab] = useState<'offers' | 'flash' | 'carts'>('offers');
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

  // === OFFRES FLASH GRATUITES (COMPTE À REBOURS SUR PRODUITS) ===
  const [flashModal, setFlashModal] = useState(false);
  const [savingFlash, setSavingFlash] = useState(false);
  const [flashProductSearch, setFlashProductSearch] = useState('');
  const [flashForm, setFlashForm] = useState({
    id: '',
    title: '',
    discount_type: 'percent' as 'percent' | 'fixed',
    discount_value: 20,
    product_ids: [] as string[],
    start_date: '',
    end_date: '',
    status: 'active' as 'active' | 'paused',
  });

  const promoCodesList = useMemo(
    () => data.promotions.filter((p) => p.promo_type !== 'flash_sale'),
    [data.promotions]
  );

  const flashSalesList = useMemo(
    () => data.promotions.filter((p) => p.promo_type === 'flash_sale'),
    [data.promotions]
  );

  const publishedProducts = useMemo(
    () => (data.products || []).filter((p) => p.status !== 'archived'),
    [data.products]
  );

  const filteredFlashProducts = useMemo(() => {
    const q = flashProductSearch.trim().toLowerCase();
    if (!q) return publishedProducts;
    return publishedProducts.filter(
      (p) =>
        String(p.title || '').toLowerCase().includes(q) ||
        String(p.category || '').toLowerCase().includes(q)
    );
  }, [publishedProducts, flashProductSearch]);

  const promoMetrics = useMemo(() => {
    const activeCodesCount = promoCodesList.filter((p) => getPromoVisualStatus(p).isActiveNow).length;
    const activeFlashCount = flashSalesList.filter((p) => getPromoVisualStatus(p).isActiveNow).length;
    const totalUses = promoCodesList.reduce((s, p) => s + Math.max(0, Number(p.usage_count || 0)), 0);
    return { activeCodesCount, activeFlashCount, totalUses };
  }, [promoCodesList, flashSalesList]);

  const activePromoCodes = useMemo(
    () => promoCodesList.filter((p) => p.code && getPromoVisualStatus(p).isActiveNow),
    [promoCodesList]
  );

  const openCreateFlashModal = () => {
    const now = new Date();
    const in24h = new Date(now.getTime() + 24 * 3600 * 1000);
    setFlashForm({
      id: '',
      title: '',
      discount_type: 'percent',
      discount_value: 20,
      product_ids: publishedProducts[0] ? [publishedProducts[0].id] : [],
      start_date: toDatetimeLocalValue(now.toISOString()),
      end_date: toDatetimeLocalValue(in24h.toISOString()),
      status: 'active',
    });
    setFlashProductSearch('');
    setFlashModal(true);
  };

  const openEditFlashModal = (pr: SellerPromotion) => {
    setFlashForm({
      id: pr.id,
      title: pr.title || '',
      discount_type: pr.discount_type === 'fixed' ? 'fixed' : 'percent',
      discount_value: Number(pr.discount_value || 20),
      product_ids: Array.isArray(pr.product_ids) ? pr.product_ids : [],
      start_date: toDatetimeLocalValue(pr.start_date),
      end_date: toDatetimeLocalValue(pr.end_date),
      status: pr.status === 'paused' ? 'paused' : 'active',
    });
    setFlashProductSearch('');
    setFlashModal(true);
  };

  const toggleFlashProductId = (prodId: string) => {
    setFlashForm((prev) => {
      const exists = prev.product_ids.includes(prodId);
      return {
        ...prev,
        product_ids: exists
          ? prev.product_ids.filter((id) => id !== prodId)
          : [...prev.product_ids, prodId],
      };
    });
  };

  const handleSaveFlashSale = async (e: React.FormEvent) => {
    e.preventDefault();
    if (flashForm.product_ids.length === 0) {
      notify('Sélectionnez au moins un produit pour votre Offre Flash.');
      return;
    }
    const endMs = Date.parse(flashForm.end_date);
    if (!Number.isFinite(endMs) || endMs <= Date.now()) {
      notify('Indiquez une date et une heure de fin ultérieures à maintenant.');
      return;
    }
    const startMs = Date.parse(flashForm.start_date);
    const startIso = Number.isFinite(startMs) ? new Date(startMs).toISOString() : new Date().toISOString();
    const endIso = new Date(endMs).toISOString();

    setSavingFlash(true);
    try {
      await SellerCenterAPI.savePromotion({
        id: flashForm.id || undefined,
        promo_type: 'flash_sale',
        title: flashForm.title.trim() || `Offre Flash -${flashForm.discount_value}${flashForm.discount_type === 'percent' ? '%' : ' FCFA'}`,
        discount_type: flashForm.discount_type,
        discount_value: Number(flashForm.discount_value || 0),
        product_ids: flashForm.product_ids,
        start_date: startIso,
        end_date: endIso,
        status: flashForm.status,
      });
      setFlashModal(false);
      notify(
        flashForm.id
          ? 'Offre Flash mise à jour. Les prix promo et le compte à rebours sont synchronisés sur StudyMarket.'
          : 'Offre Flash activée sur StudyMarket avec prix barré et compte à rebours en direct.'
      );
      window.dispatchEvent(new CustomEvent('studycloud_marketplace_ads_updated'));
      onRefresh();
    } catch (err: any) {
      notify(err?.message || 'Impossible d’enregistrer cette Offre Flash.');
    } finally {
      setSavingFlash(false);
    }
  };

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
      const label = pr.promo_type === 'flash_sale' ? `Offre Flash « ${pr.title} »` : `Code « ${pr.code} »`;
      notify(nextStatus === 'active' ? `${label} réactivée.` : `${label} mise en pause.`);
      if (pr.promo_type === 'flash_sale') {
        window.dispatchEvent(new CustomEvent('studycloud_marketplace_ads_updated'));
      }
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
      notify(`Message de relance envoyé à ${cart.buyer_name || 'cet acheteur'} sur ClipChat !`);
    } catch (e: any) {
      notify(e?.message || 'Impossible d’envoyer la relance.');
    }
  };

  // ============================================================================
  // MODE PUBLICITÉS & MARKETING — MODULE ENTREPRISE COMPLET (4 FORMATS + VISA)
  // ============================================================================
  if (mode === 'ads') {
    return (
      <SellerAdsManagerPanel
        data={data}
        isDark={isDark}
        onRefresh={onRefresh}
        notify={notify}
      />
    );
  }

  // ============================================================================
  // MODE PROMOTIONS, OFFRES FLASH & CODES PROMO (100 % RÉEL + PANIERS ABANDONNÉS)
  // ============================================================================
  const firstSelectedFlashProduct = publishedProducts.find((p) => flashForm.product_ids.includes(p.id)) || null;
  const flashPreviewOrigPrice = Number(firstSelectedFlashProduct?.price || 0);
  const flashPreviewPromoPrice =
    flashPreviewOrigPrice > 0
      ? flashForm.discount_type === 'fixed'
        ? Math.max(1, Math.round(flashPreviewOrigPrice - Number(flashForm.discount_value || 0)))
        : Math.max(1, Math.round(flashPreviewOrigPrice * (1 - Math.min(90, Math.max(1, Number(flashForm.discount_value || 0))) / 100)))
      : 0;

  return (
    <div className="space-y-4 animate-fadeIn">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <h2 className="text-base sm:text-lg font-black">Promotions, Offres Flash &amp; Codes promo</h2>
          <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Programmez des réductions avec compte à rebours sur vos produits, créez des codes promo vérifiés et relancez vos paniers abandonnés.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openCreateFlashModal}
            className={`px-3.5 py-2 rounded-xl border text-xs font-extrabold flex items-center gap-1.5 cursor-pointer transition ${
              isDark
                ? 'bg-orange-500/15 border-orange-500/40 text-orange-300 hover:bg-orange-500/25'
                : 'bg-orange-50 border-orange-300 text-orange-700 hover:bg-orange-100'
            }`}
          >
            <Zap className="w-4 h-4" />
            <span>Créer une Offre Flash</span>
          </button>
          <button
            type="button"
            onClick={openCreatePromoModal}
            className="px-3.5 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-sm shadow-orange-500/20 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Créer un code promo</span>
          </button>
        </div>
      </div>

      {/* 4 KPIs 100 % réels */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <SellerCard isDark={isDark} className="p-4">
          <div className="text-[11px] opacity-65 flex items-center gap-1.5">
            <TicketPercent className="w-3.5 h-3.5 text-emerald-400" /> Codes promo actifs
          </div>
          <div className="text-2xl font-black text-emerald-400 mt-1">{promoMetrics.activeCodesCount}</div>
        </SellerCard>
        <SellerCard isDark={isDark} className="p-4">
          <div className="text-[11px] opacity-65 flex items-center gap-1.5">
            <Zap className="w-3.5 h-3.5 text-orange-400" /> Offres Flash actives
          </div>
          <div className="text-2xl font-black text-orange-400 mt-1">{promoMetrics.activeFlashCount}</div>
        </SellerCard>
        <SellerCard isDark={isDark} className="p-4">
          <div className="text-[11px] opacity-65 flex items-center gap-1.5">
            <TrendingUp className="w-3.5 h-3.5 text-indigo-400" /> Utilisations réelles
          </div>
          <div className="text-2xl font-black text-indigo-400 mt-1">{promoMetrics.totalUses}</div>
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
          <span>Codes promo boutique ({promoCodesList.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setPromoSubTab('flash')}
          className={`px-3.5 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 cursor-pointer ${
            promoSubTab === 'flash'
              ? 'bg-orange-500 text-white'
              : isDark
              ? 'bg-[#161b29] text-slate-300 border border-white/10'
              : 'bg-white border border-slate-200 text-slate-700'
          }`}
        >
          <Zap className="w-4 h-4" />
          <span>Offres Flash · Compte à rebours ({flashSalesList.length})</span>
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
        promoCodesList.length === 0 ? (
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
            {promoCodesList.map((pr) => {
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
      ) : promoSubTab === 'flash' ? (
        flashSalesList.length === 0 ? (
          <EmptySellerState
            icon={<Zap className="w-6 h-6" />}
            title="Aucune Offre Flash programmée"
            description="Sélectionnez un ou plusieurs produits de votre boutique, définissez une réduction et une heure de fin : StudyMarket affichera automatiquement le prix barré, le pourcentage de réduction et le compte à rebours en direct, puis rétablira le prix normal à l’expiration."
            actionLabel="Créer ma première Offre Flash"
            onAction={openCreateFlashModal}
            isDark={isDark}
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {flashSalesList.map((pr) => {
              const st = getPromoVisualStatus(pr);
              const discText =
                pr.discount_type === 'fixed' ? `-${formatFcfa(pr.discount_value)}` : `-${pr.discount_value}%`;
              const linkedProds = publishedProducts.filter((p) => (pr.product_ids || []).includes(p.id));
              return (
                <SellerCard key={pr.id} isDark={isDark} className="p-4 flex flex-col justify-between gap-3">
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="px-2.5 py-1 rounded-lg bg-orange-500/15 border border-orange-500/30 text-orange-400 font-black text-xs inline-flex items-center gap-1">
                          <Zap className="w-3.5 h-3.5" />
                          <span>OFFRE FLASH</span>
                        </span>
                        <span className="px-2.5 py-0.5 rounded-full bg-rose-500/15 text-rose-400 font-black text-xs">
                          {discText}
                        </span>
                      </div>
                      <span className={`px-2 py-0.5 rounded-full border text-[10px] font-black shrink-0 ${st.cls}`}>
                        {st.label}
                      </span>
                    </div>

                    <div className="text-sm font-black">{pr.title}</div>

                    <div className={`text-[11px] space-y-1 ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                      <div className="flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-orange-400 shrink-0" />
                        <span>
                          {formatDateTimeDisplay(pr.start_date)} → <strong>{formatDateTimeDisplay(pr.end_date)}</strong>
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Package className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                        <span>
                          <strong>{(pr.product_ids || []).length}</strong> produit{(pr.product_ids || []).length > 1 ? 's' : ''} inclus
                        </span>
                      </div>
                    </div>

                    {linkedProds.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {linkedProds.slice(0, 4).map((lp) => (
                          <span
                            key={lp.id}
                            className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg text-[10.5px] font-semibold max-w-[180px] ${
                              isDark ? 'bg-white/5 text-slate-300 border border-white/10' : 'bg-slate-100 text-slate-700 border border-slate-200'
                            }`}
                          >
                            {lp.images?.[0] && (
                              <img src={lp.images[0]} alt="" className="w-4 h-4 rounded object-cover shrink-0" />
                            )}
                            <span className="truncate">{lp.title}</span>
                          </span>
                        ))}
                        {linkedProds.length > 4 && (
                          <span className="text-[10.5px] font-bold opacity-65 self-center">
                            +{linkedProds.length - 4} autres
                          </span>
                        )}
                      </div>
                    )}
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
                      onClick={() => openEditFlashModal(pr)}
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
                          notify('Offre Flash supprimée. Les prix normaux ont été rétablis.');
                          window.dispatchEvent(new CustomEvent('studycloud_marketplace_ads_updated'));
                          onRefresh();
                        } catch (err: any) {
                          notify(err?.message || 'Erreur lors de la suppression.');
                        }
                      }}
                      className="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 cursor-pointer"
                      title="Supprimer cette Offre Flash"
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
              <span className="font-bold">Joindre un code promo à vos relances ClipChat (optionnel) :</span>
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
              description="Lorsqu’un client ajoute l’un de vos produits à son panier sans finaliser sa commande, vous pourrez le relancer en un clic sur ClipChat ici."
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
                      Client : {c.buyer_name || 'Client StudyCloud'} • Valeur : <strong className="text-orange-400">{formatFcfa(c.unit_price * c.quantity)}</strong> • {new Date(c.added_at).toLocaleDateString('fr-FR')}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleRecoverAbandonedCart(c)}
                  className="px-3.5 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-white text-xs font-extrabold flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{selectedRecoveryCode ? `Relancer avec ${selectedRecoveryCode}` : 'Relancer sur ClipChat'}</span>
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

      {/* Modale Créer / Modifier une Offre Flash (Compte à rebours gratuit sur produits) */}
      <SellerModal
        open={flashModal}
        onClose={() => setFlashModal(false)}
        title={flashForm.id ? 'Modifier l’Offre Flash' : 'Nouvelle Offre Flash (Compte à rebours)'}
        subtitle="Applique automatiquement le prix promotionnel, le prix barré et le compte à rebours en direct sur StudyMarket"
        isDark={isDark}
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={handleSaveFlashSale} className="space-y-3.5 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block font-bold mb-1">Titre de l’Offre Flash *</label>
              <input
                required
                value={flashForm.title}
                onChange={(e) => setFlashForm({ ...flashForm, title: e.target.value })}
                placeholder="Ex : Vente Flash Rentrée -25% (24 heures)"
                className={sellerInputClass(isDark)}
              />
            </div>

            <div>
              <label className="block font-bold mb-1">Type de réduction</label>
              <select
                value={flashForm.discount_type}
                onChange={(e) => {
                  const nextType = e.target.value === 'fixed' ? 'fixed' : 'percent';
                  setFlashForm({
                    ...flashForm,
                    discount_type: nextType,
                    discount_value:
                      nextType === 'percent'
                        ? Math.min(90, Math.max(1, flashForm.discount_value || 20))
                        : Math.max(500, flashForm.discount_value || 1000),
                  });
                }}
                className={sellerInputClass(isDark)}
              >
                <option value="percent">Pourcentage (%)</option>
                <option value="fixed">Réduction fixe (FCFA)</option>
              </select>
            </div>

            <div>
              <label className="block font-bold mb-1">
                {flashForm.discount_type === 'percent' ? 'Pourcentage (1 à 90 %)' : 'Montant déduit (FCFA)'}
              </label>
              <input
                type="number"
                required
                min={flashForm.discount_type === 'percent' ? 1 : 50}
                max={flashForm.discount_type === 'percent' ? 90 : 50000000}
                value={flashForm.discount_value}
                onChange={(e) => setFlashForm({ ...flashForm, discount_value: Number(e.target.value) })}
                className={sellerInputClass(isDark)}
              />
            </div>

            <div>
              <label className="block font-bold mb-1">Date et heure de début *</label>
              <input
                type="datetime-local"
                required
                value={flashForm.start_date}
                onChange={(e) => setFlashForm({ ...flashForm, start_date: e.target.value })}
                className={sellerInputClass(isDark)}
              />
            </div>

            <div>
              <label className="block font-bold mb-1">Date et heure de fin du compte à rebours *</label>
              <input
                type="datetime-local"
                required
                value={flashForm.end_date}
                onChange={(e) => setFlashForm({ ...flashForm, end_date: e.target.value })}
                className={sellerInputClass(isDark)}
              />
            </div>
          </div>

          {/* Sélection des produits */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="font-bold">
                Produits concernés ({flashForm.product_ids.length} sélectionné{flashForm.product_ids.length > 1 ? 's' : ''}) *
              </label>
              <div className="flex items-center gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={() => setFlashForm((f) => ({ ...f, product_ids: publishedProducts.map((p) => p.id) }))}
                  className="text-orange-400 hover:underline font-bold cursor-pointer"
                >
                  Tout sélectionner
                </button>
                <button
                  type="button"
                  onClick={() => setFlashForm((f) => ({ ...f, product_ids: [] }))}
                  className="opacity-70 hover:underline font-semibold cursor-pointer"
                >
                  Effacer
                </button>
              </div>
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 opacity-50 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={flashProductSearch}
                onChange={(e) => setFlashProductSearch(e.target.value)}
                placeholder="Filtrer vos produits..."
                className={`${sellerInputClass(isDark)} pl-8`}
              />
            </div>

            <div
              className={`max-h-48 overflow-y-auto rounded-xl border divide-y ${
                isDark ? 'border-white/10 divide-white/5 bg-slate-950/60' : 'border-slate-200 divide-slate-100 bg-slate-50'
              }`}
            >
              {filteredFlashProducts.length === 0 ? (
                <div className="p-4 text-center opacity-60">Aucun produit trouvé dans votre catalogue.</div>
              ) : (
                filteredFlashProducts.map((prod) => {
                  const checked = flashForm.product_ids.includes(prod.id);
                  const baseP = Number(prod.price || 0);
                  const previewP =
                    flashForm.discount_type === 'fixed'
                      ? Math.max(1, Math.round(baseP - Number(flashForm.discount_value || 0)))
                      : Math.max(1, Math.round(baseP * (1 - Math.min(90, Math.max(1, Number(flashForm.discount_value || 0))) / 100)));
                  return (
                    <label
                      key={prod.id}
                      className={`flex items-center gap-2.5 p-2.5 cursor-pointer transition ${
                        checked
                          ? isDark
                            ? 'bg-orange-500/15'
                            : 'bg-orange-50'
                          : isDark
                          ? 'hover:bg-white/5'
                          : 'hover:bg-white'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleFlashProductId(prod.id)}
                        className="accent-orange-500 w-4 h-4 shrink-0"
                      />
                      {prod.images?.[0] && (
                        <img src={prod.images[0]} alt="" className="w-9 h-9 rounded-lg object-cover shrink-0 bg-white" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="font-bold truncate">{prod.title}</div>
                        <div className="text-[10.5px] opacity-75 flex items-center gap-2">
                          <span className="line-through">{formatFcfa(baseP)}</span>
                          <span className="font-black text-orange-400">{formatFcfa(previewP)}</span>
                        </div>
                      </div>
                    </label>
                  );
                })
              )}
            </div>
          </div>

          {firstSelectedFlashProduct && flashPreviewPromoPrice > 0 && (
            <div className="p-3 rounded-xl bg-orange-500/10 border border-orange-500/25 text-[11px] leading-relaxed">
              <span className="font-black text-orange-400">Aperçu acheteur :</span> sur{' '}
              <strong>{firstSelectedFlashProduct.title}</strong>, le prix passera automatiquement de{' '}
              <span className="line-through opacity-75">{formatFcfa(flashPreviewOrigPrice)}</span> à{' '}
              <strong className="text-orange-400">{formatFcfa(flashPreviewPromoPrice)}</strong> avec le compteur temps réel, puis reviendra à{' '}
              <strong>{formatFcfa(flashPreviewOrigPrice)}</strong> dès la fin du compte à rebours.
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setFlashModal(false)}
              className={`px-3.5 py-2 rounded-xl font-bold cursor-pointer ${
                isDark ? 'bg-white/5 hover:bg-white/10' : 'bg-slate-100 hover:bg-slate-200'
              }`}
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={savingFlash}
              className="px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-white font-extrabold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {savingFlash && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{flashForm.id ? 'Enregistrer l’Offre Flash' : 'Lancer l’Offre Flash'}</span>
            </button>
          </div>
        </form>
      </SellerModal>
    </div>
  );
};
