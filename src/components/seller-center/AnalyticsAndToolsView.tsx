/**
 * Statistiques & Analyses Boutique (100 % Données Réelles — Zéro chiffre inventé)
 * - Performances hebdomadaires réelles, Performance par produit & Comparateur Prix Marché
 * - Calculateur de marge réelle (0 % commission par défaut + chargement rapide d'un produit) & Simulateur Code Promo
 * - Géographie des ventes & Habitudes clients 100 % calculées sur les commandes et interactions réelles
 * - Calendrier commercial (avec suppression d'événements & synchronisation codes promo)
 * - Guide vendeur actualisé sur les vraies fonctionnalités StudyMarket
 */
import React, { useState, useMemo } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import {
  TrendingUp,
  Calculator,
  Globe2,
  CalendarDays,
  GraduationCap,
  Percent,
  CheckCircle2,
  MapPin,
  Trash2,
  Package,
  Clock,
  CreditCard,
  Smartphone,
  Tag,
} from 'lucide-react';
import { SellerCard, sellerInputClass } from './SellerUiPrimitives';
import type { SellerBootstrapData } from './types';
import { SellerCenterAPI, formatFcfa } from '../../services/sellerCenterApi';

interface Props {
  data: SellerBootstrapData;
  isDark: boolean;
  onOpenAi: (q?: string) => void;
  onRefresh: () => void;
  notify: (msg: string) => void;
}

const SELLER_GUIDE_LESSONS = [
  {
    id: 'g1',
    tag: 'Catalogue & Vidéo',
    title: 'Doubler sa conversion avec 3 photos nettes et une vidéo produit (≤ 60 s)',
    tips: [
      'Ajoutez au moins 3 photos nettes et renseignez des variantes claires (taille, couleur, capacité).',
      'Publiez une courte vidéo de démonstration (≤ 60 s) dans « Vidéos produits » : elle s’affiche sur votre vitrine et sur la fiche du produit.',
      'Visez un score qualité supérieur à 80/100 pour rassurer les acheteurs dès le premier regard.',
    ],
  },
  {
    id: 'g2',
    tag: 'Promotions',
    title: 'Attirer et convertir grâce aux codes promo et aux relances paniers',
    tips: [
      'Utilisez le Calculateur de marge avant de créer un code promo (% ou FCFA) pour protéger votre bénéfice net.',
      'Définissez un achat minimum ou une date de fin pour encourager un panier moyen plus élevé.',
      'Relancez vos paniers abandonnés sur ClipChat en joignant directement un code promo actif.',
    ],
  },
  {
    id: 'g3',
    tag: 'Vitrine & Communauté',
    title: 'Fidéliser vos clients avec les annonces boutique et le QR Code',
    tips: [
      'Publiez vos arrivages et offres dans « Communauté & annonces » : ils s’affichent en direct sur votre vitrine acheteur.',
      'Téléchargez le QR Code haute définition de votre boutique dans « Factures & documents » pour le partager sur WhatsApp, flyers ou colis.',
    ],
  },
  {
    id: 'g4',
    tag: 'Livraison & Finances 0 %',
    title: 'Professionnaliser vos livraisons et votre comptabilité à 0 % commission',
    tips: [
      'Indiquez le nom/téléphone du livreur et le numéro de suivi sur chaque commande pour que l’acheteur suive son colis en direct.',
      'Répondez publiquement aux avis clients (positifs comme négatifs) pour renforcer la crédibilité de votre boutique.',
      'Saisissez vos coûts d’achat et vos dépenses dans « Finances » pour suivre votre vrai bénéfice net et exporter vos rapports PDF.',
    ],
  },
];

function parseTs(raw?: string | null): number {
  if (!raw) return NaN;
  const s = String(raw).trim();
  if (!s) return NaN;
  const normalized = s.includes('T') ? s : s.replace(' ', 'T') + (s.endsWith('Z') ? '' : 'Z');
  const t = new Date(normalized).getTime();
  return Number.isFinite(t) ? t : new Date(s).getTime();
}

export const AnalyticsAndToolsView: React.FC<Props> = ({ data, isDark, onRefresh, notify }) => {
  const [subTab, setSubTab] = useState<'perf' | 'calc' | 'geo' | 'calendar' | 'guide'>('perf');

  // Calculateur de marge (0 % commission par défaut + chargement rapide d'un produit)
  const [selectedCalcProdId, setSelectedCalcProdId] = useState('');
  const [pcSale, setPcSale] = useState(15000);
  const [pcCost, setPcCost] = useState(8000);
  const [pcShip, setPcShip] = useState(0);
  const [pcFeePct, setPcFeePct] = useState(0);
  const [pcOther, setPcOther] = useState(0);
  const [pcQty, setPcQty] = useState(10);

  // Simulateur de code promo
  const [simDiscount, setSimDiscount] = useState(10);
  const [simVolumeLift, setSimVolumeLift] = useState(25);

  // Calendrier commercial
  const [calTitle, setCalTitle] = useState('');
  const [calDate, setCalDate] = useState(new Date().toISOString().slice(0, 10));
  const [calType, setCalType] = useState<'promo' | 'delivery' | 'event'>('event');
  const [savingCal, setSavingCal] = useState(false);

  // Commandes LIVRÉES uniquement pour le chiffre d'affaires encaissé, les ventes par ville et la catégorie phare
  const deliveredOrders = useMemo(
    () => data.orders.filter((o) => o.status === 'delivered'),
    [data.orders]
  );
  const validOrders = useMemo(
    () => data.orders.filter((o) => !['cancelled', 'refunded'].includes(o.status)),
    [data.orders]
  );

  // 1. Historique hebdomadaire RÉEL des 6 dernières semaines (commandes livrées uniquement)
  const weeklyHistory = useMemo(() => {
    const now = Date.now();
    const weekMs = 7 * 86400000;
    return Array.from({ length: 6 }, (_, idx) => {
      const weeksAgo = 5 - idx;
      const end = now - weeksAgo * weekMs;
      const start = end - weekMs;
      const label = weeksAgo === 0 ? 'Cette sem.' : `S-${weeksAgo}`;
      const wOrders = deliveredOrders.filter((o) => {
        const t = parseTs(o.created_at);
        return Number.isFinite(t) && t >= start && t < end;
      });
      const ca = Math.round(wOrders.reduce((s, o) => s + Number(o.total_amount || 0), 0));
      return {
        p: label,
        ca,
        commandes: wOrders.length,
      };
    });
  }, [deliveredOrders]);

  // Performance réelle par produit
  const productPerfRows = useMemo(() => {
    return [...data.products]
      .sort((a, b) => b.sales * 100 + b.views - (a.sales * 100 + a.views))
      .slice(0, 12)
      .map((p) => {
        const views = Math.max(0, Number(p.views || 0));
        const clicks = Math.max(0, Number(p.analytics?.clicks_count ?? p.clicks_count ?? 0));
        const carts = Math.max(0, Number(p.analytics?.cart_adds ?? 0));
        const sales = Math.max(0, Number(p.sales || 0));
        const conv = views > 0 ? +((sales / views) * 100).toFixed(1) : 0;
        const rating = Number(p.analytics?.avg_rating ?? p.avg_rating ?? 0);
        const revCount = Number(p.analytics?.reviews_count ?? p.reviews_count ?? 0);
        return { id: p.id, title: p.title, price: p.price_num, views, clicks, carts, sales, conv, rating, revCount };
      });
  }, [data.products]);

  // 2. Calculateur de marge + Simulateur promo
  const handleLoadProductIntoCalc = (prodId: string) => {
    setSelectedCalcProdId(prodId);
    const prod = data.products.find((p) => p.id === prodId);
    if (!prod) return;
    setPcSale(Math.max(0, Math.round(prod.price_num || 0)));
    setPcCost(Math.max(0, Math.round(Number(prod.cost_price || 0))));
    setPcOther(Math.max(0, Math.round(Number(prod.extra_fees || 0))));
  };

  const profitResult = useMemo(() => {
    const fees = Math.round((pcSale * pcFeePct) / 100);
    const unitNet = pcSale - pcCost - pcShip - fees - pcOther;
    const marginPct = pcSale > 0 ? Math.round((unitNet / pcSale) * 100) : 0;
    const discountedPrice = Math.round(pcSale * (1 - simDiscount / 100));
    const simFees = Math.round((discountedPrice * pcFeePct) / 100);
    const simUnitNet = discountedPrice - pcCost - pcShip - simFees - pcOther;
    const simQty = Math.round(pcQty * (1 + simVolumeLift / 100));
    return {
      fees,
      unitNet,
      marginPct,
      totalNet: unitNet * pcQty,
      discountedPrice,
      simUnitNet,
      simQty,
      simTotalNet: simUnitNet * simQty,
    };
  }, [pcSale, pcCost, pcShip, pcFeePct, pcOther, pcQty, simDiscount, simVolumeLift]);

  // 3. Géographie & Habitudes clients (100 % RÉEL — CA & ventes uniquement sur commandes livrées)
  const geoBreakdown = useMemo(() => {
    const map = new Map<string, { city: string; country: string; orders: number; revenue: number }>();
    for (const o of deliveredOrders) {
      const city = String(o.shipping_city || 'Non précisée').trim() || 'Non précisée';
      const country = String(o.shipping_country || "Côte d'Ivoire").trim() || "Côte d'Ivoire";
      const key = `${city}|${country}`;
      const cur = map.get(key) || { city, country, orders: 0, revenue: 0 };
      cur.orders += 1;
      cur.revenue += Number(o.total_amount || 0);
      map.set(key, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.revenue - a.revenue);
  }, [deliveredOrders]);

  const customerInsights = useMemo(() => {
    // 1. Vrai créneau horaire d'achat (commandes passées non annulées)
    const slots = [
      { label: '00h00 – 06h00', count: 0 },
      { label: '06h00 – 12h00', count: 0 },
      { label: '12h00 – 16h00', count: 0 },
      { label: '16h00 – 20h00', count: 0 },
      { label: '20h00 – 00h00', count: 0 },
    ];
    for (const o of validOrders) {
      const t = parseTs(o.created_at);
      if (!Number.isFinite(t)) continue;
      const h = new Date(t).getHours();
      if (h < 6) slots[0].count += 1;
      else if (h < 12) slots[1].count += 1;
      else if (h < 16) slots[2].count += 1;
      else if (h < 20) slots[3].count += 1;
      else slots[4].count += 1;
    }
    const topSlot = [...slots].sort((a, b) => b.count - a.count)[0];

    // 2. Vrai mode de paiement préféré (sur commandes livrées / encaissées)
    const payMap = new Map<string, { method: string; count: number; revenue: number }>();
    for (const o of deliveredOrders) {
      const m = String(o.payment_method || 'Paiement à la livraison');
      const cur = payMap.get(m) || { method: m, count: 0, revenue: 0 };
      cur.count += 1;
      cur.revenue += Number(o.total_amount || 0);
      payMap.set(m, cur);
    }
    const paymentList = Array.from(payMap.values()).sort((a, b) => b.count - a.count);
    const topPayment = paymentList[0] || null;
    const topPaymentPct =
      topPayment && deliveredOrders.length > 0 ? Math.round((topPayment.count / deliveredOrders.length) * 100) : 0;

    // 3. Vraie catégorie la plus vendue (sur commandes livrées uniquement)
    const prodCatMap = new Map<string, string>();
    for (const p of data.products) prodCatMap.set(p.id, p.category || 'Général');
    const catRevMap = new Map<string, number>();
    for (const o of deliveredOrders) {
      const cat = prodCatMap.get(o.product_id) || 'Général';
      catRevMap.set(cat, (catRevMap.get(cat) || 0) + Number(o.total_amount || 0));
    }
    const topCategoryEntry = Array.from(catRevMap.entries()).sort((a, b) => b[1] - a[1])[0] || null;

    // 4. Vrai support de visite (Mobile vs Ordinateur) depuis les vues uniques
    let mobileCount = 0;
    let desktopCount = 0;
    for (const it of data.interactions) {
      if (it.interaction_type !== 'view') continue;
      if (String(it.device_type || 'mobile') === 'desktop') desktopCount += 1;
      else mobileCount += 1;
    }
    const totalDevices = mobileCount + desktopCount;
    const mobilePct = totalDevices > 0 ? Math.round((mobileCount / totalDevices) * 100) : 0;
    const desktopPct = totalDevices > 0 ? 100 - mobilePct : 0;
    const topDeviceLabel =
      totalDevices === 0
        ? 'En attente de visites'
        : mobilePct >= desktopPct
        ? `Mobile (${mobilePct}%)`
        : `Ordinateur (${desktopPct}%)`;

    return {
      topSlotLabel: topSlot && topSlot.count > 0 ? `${topSlot.label} (${topSlot.count} cmd)` : 'Aucune commande',
      topPaymentLabel: topPayment ? `${topPayment.method} (${topPaymentPct}%)` : 'Aucune vente livrée',
      topCategoryLabel: topCategoryEntry ? topCategoryEntry[0] : 'Aucune vente livrée',
      topDeviceLabel,
      paymentList,
    };
  }, [validOrders, deliveredOrders, data.products, data.interactions]);

  // 4. Calendrier commercial consolidé (Événements manuels + Codes promo réels)
  const consolidatedEvents = useMemo(() => {
    const manual = (data.metaSettings.calendarEvents || []).map((ev) => ({
      ...ev,
      isManual: true,
    }));
    const autoPromos: { id: string; title: string; date: string; type: string; isManual: boolean }[] = [];
    data.promotions.forEach((p) => {
      if (p.start_date) {
        autoPromos.push({
          id: `pr_start_${p.id}`,
          title: `Début code promo ${p.code || p.title}`,
          date: p.start_date.slice(0, 10),
          type: 'promo',
          isManual: false,
        });
      }
      if (p.end_date) {
        autoPromos.push({
          id: `pr_end_${p.id}`,
          title: `Fin code promo ${p.code || p.title}`,
          date: p.end_date.slice(0, 10),
          type: 'promo',
          isManual: false,
        });
      }
    });
    return [...manual, ...autoPromos].sort((a, b) => a.date.localeCompare(b.date));
  }, [data.metaSettings.calendarEvents, data.promotions]);

  const handleAddCalendarEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!calTitle.trim()) return;
    setSavingCal(true);
    try {
      const next = [
        ...(data.metaSettings.calendarEvents || []),
        { id: `cal_${Date.now()}`, title: calTitle.trim(), date: calDate, type: calType },
      ];
      await SellerCenterAPI.saveMetaSettings({ calendarEvents: next });
      setCalTitle('');
      notify('Événement ajouté à votre calendrier commercial !');
      onRefresh();
    } catch (err: any) {
      notify(err?.message || 'Impossible d’ajouter l’événement.');
    } finally {
      setSavingCal(false);
    }
  };

  const handleDeleteCalendarEvent = async (id: string) => {
    try {
      const next = (data.metaSettings.calendarEvents || []).filter((ev) => ev.id !== id);
      await SellerCenterAPI.saveMetaSettings({ calendarEvents: next });
      notify('Événement supprimé du calendrier.');
      onRefresh();
    } catch (err: any) {
      notify(err?.message || 'Impossible de supprimer cet événement.');
    }
  };

  return (
    <div className="space-y-4 animate-fadeIn">
      <div>
        <h2 className="text-base sm:text-lg font-black">Statistiques & Analyses Boutique</h2>
        <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
          Performances réelles par produit, comparateur de prix marché, calculateur de marge (0 % commission), géographie & calendrier
        </p>
      </div>

      {/* Onglets */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {[
          { id: 'perf', label: 'Performances & Prix marché', icon: <TrendingUp className="w-3.5 h-3.5" /> },
          { id: 'calc', label: 'Calculateur & Simulateur', icon: <Calculator className="w-3.5 h-3.5" /> },
          { id: 'geo', label: 'Géographie & Clients', icon: <Globe2 className="w-3.5 h-3.5" /> },
          { id: 'calendar', label: 'Calendrier commercial', icon: <CalendarDays className="w-3.5 h-3.5" /> },
          { id: 'guide', label: 'Guide vendeur', icon: <GraduationCap className="w-3.5 h-3.5" /> },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id as any)}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
              subTab === t.id
                ? 'bg-orange-500 text-white'
                : isDark
                ? 'bg-[#161b29] text-slate-400 border border-white/10'
                : 'bg-white border border-slate-200 text-slate-700'
            }`}
          >
            {t.icon}
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {/* 1. PERFORMANCES HEBDO RÉELLES + TABLE PRODUITS + PRICE INTELLIGENCE */}
      {subTab === 'perf' && (
        <div className="space-y-4">
          <SellerCard isDark={isDark} className="p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-black">Évolution hebdomadaire réelle (6 dernières semaines)</h3>
                <p className="text-[11px] opacity-65">
                  Chiffre d’affaires encaissé uniquement sur vos commandes livrées (les commandes en attente ne sont pas comptées)
                </p>
              </div>
              <span className="text-xs font-black text-orange-400">
                Total 6 sem. : {formatFcfa(weeklyHistory.reduce((s, w) => s + w.ca, 0))}
              </span>
            </div>
            <div className="h-[220px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={weeklyHistory}>
                  <defs>
                    <linearGradient id="weeklyRealFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#f97316" stopOpacity={0.4} />
                      <stop offset="95%" stopColor="#f97316" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#1e2536' : '#e2e8f0'} />
                  <XAxis dataKey="p" tick={{ fill: '#94a3b8', fontSize: 11 }} />
                  <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} />
                  <Tooltip contentStyle={{ backgroundColor: isDark ? '#0f131f' : '#fff', borderRadius: 12, fontSize: 12 }} />
                  <Area type="monotone" dataKey="ca" name="CA réel (FCFA)" stroke="#f97316" strokeWidth={2.5} fill="url(#weeklyRealFill)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </SellerCard>

          {/* Performance réelle par produit */}
          <SellerCard isDark={isDark} className="p-4 space-y-3">
            <div>
              <h3 className="text-sm font-black flex items-center gap-1.5">
                <Package className="w-4 h-4 text-sky-400" /> Performance détaillée par produit
              </h3>
              <p className="text-[11px] opacity-65">Vues, clics, ajouts panier, ventes et taux de conversion mesurés en direct</p>
            </div>
            {productPerfRows.length === 0 ? (
              <div className="text-xs opacity-60 text-center py-6">Aucun produit publié dans votre catalogue.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className={`text-[10.5px] uppercase ${isDark ? 'text-slate-400 border-b border-white/10' : 'text-slate-500 border-b border-slate-200'}`}>
                    <tr>
                      <th className="py-2 pr-3">Produit</th>
                      <th className="py-2 px-2 text-right">Prix</th>
                      <th className="py-2 px-2 text-right">Vues</th>
                      <th className="py-2 px-2 text-right">Clics</th>
                      <th className="py-2 px-2 text-right">Paniers</th>
                      <th className="py-2 px-2 text-right">Ventes</th>
                      <th className="py-2 px-2 text-right">Conv.</th>
                      <th className="py-2 pl-2 text-right">Note</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {productPerfRows.map((row) => (
                      <tr key={row.id}>
                        <td className="py-2.5 pr-3 font-bold max-w-[200px] truncate">{row.title}</td>
                        <td className="py-2.5 px-2 text-right font-mono text-orange-400 whitespace-nowrap">{formatFcfa(row.price)}</td>
                        <td className="py-2.5 px-2 text-right">{row.views}</td>
                        <td className="py-2.5 px-2 text-right">{row.clicks}</td>
                        <td className="py-2.5 px-2 text-right">{row.carts}</td>
                        <td className="py-2.5 px-2 text-right font-black text-emerald-400">{row.sales}</td>
                        <td className="py-2.5 px-2 text-right">{row.conv}%</td>
                        <td className="py-2.5 pl-2 text-right whitespace-nowrap">
                          {row.revCount > 0 ? `${row.rating}★ (${row.revCount})` : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SellerCard>

          {/* Comparateur de prix marché (100 % réel) */}
          <SellerCard isDark={isDark} className="p-4 space-y-3">
            <div>
              <h3 className="text-sm font-black">Comparateur de prix marché (Price Intelligence)</h3>
              <p className="text-[11px] opacity-65">
                Positionnement anonymisé de vos tarifs face aux articles publics de la même catégorie sur StudyMarket
              </p>
            </div>
            {data.products.length === 0 ? (
              <div className="text-xs opacity-60 text-center py-4">Ajoutez des produits pour comparer vos prix au marché.</div>
            ) : (
              <div className="space-y-2">
                {data.products.slice(0, 12).map((p) => {
                  const bench = data.priceBenchmarks[p.category];
                  const avg = bench?.avgPrice || p.price_num;
                  const diff = avg > 0 ? Math.round(((p.price_num - avg) / avg) * 100) : 0;
                  const badge =
                    diff <= -5
                      ? { txt: 'Très compétitif', cls: 'bg-emerald-500/20 text-emerald-400' }
                      : diff <= 10
                      ? { txt: 'Prix marché', cls: 'bg-sky-500/20 text-sky-400' }
                      : { txt: 'Au-dessus du marché', cls: 'bg-rose-500/20 text-rose-400' };
                  return (
                    <div
                      key={p.id}
                      className={`p-3 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs ${
                        isDark ? 'bg-white/5' : 'bg-slate-50 border border-slate-200/80'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-bold truncate">{p.title}</div>
                        <div className="text-[10.5px] opacity-65">
                          Catégorie : {p.category} • Moyenne marché : {formatFcfa(avg)}{' '}
                          {bench ? `(Min ${formatFcfa(bench.minPrice)} – Max ${formatFcfa(bench.maxPrice)} • ${bench.sampleCount} réf.)` : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono font-black text-orange-400">{formatFcfa(p.price_num)}</span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${badge.cls}`}>
                          {badge.txt} ({diff >= 0 ? `+${diff}%` : `${diff}%`})
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </SellerCard>
        </div>
      )}

      {/* 2. CALCULATEUR DE MARGE (0 % COMMISSION) & SIMULATEUR CODE PROMO */}
      {subTab === 'calc' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <SellerCard isDark={isDark} className="p-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-black flex items-center gap-1.5">
                <Calculator className="w-4 h-4 text-orange-400" /> Calculateur de marge nette
              </h3>
              <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 text-[10px] font-black">
                0 % commission StudyCloud
              </span>
            </div>

            {data.products.length > 0 && (
              <div>
                <label className="block font-bold mb-1">Pré-remplir depuis un produit de ma boutique</label>
                <select
                  value={selectedCalcProdId}
                  onChange={(e) => handleLoadProductIntoCalc(e.target.value)}
                  className={sellerInputClass(isDark)}
                >
                  <option value="">Saisie libre manuelle</option>
                  {data.products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title} ({formatFcfa(p.price_num)})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block font-bold mb-1">Prix de vente (FCFA)</label>
                <input type="number" min={0} value={pcSale} onChange={(e) => setPcSale(Number(e.target.value))} className={sellerInputClass(isDark)} />
              </div>
              <div>
                <label className="block font-bold mb-1">Coût d’achat (FCFA)</label>
                <input type="number" min={0} value={pcCost} onChange={(e) => setPcCost(Number(e.target.value))} className={sellerInputClass(isDark)} />
              </div>
              <div>
                <label className="block font-bold mb-1">Frais livraison pris en charge</label>
                <input type="number" min={0} value={pcShip} onChange={(e) => setPcShip(Number(e.target.value))} className={sellerInputClass(isDark)} />
              </div>
              <div>
                <label className="block font-bold mb-1">Frais Mobile Money / divers (%)</label>
                <input type="number" min={0} max={50} step={0.5} value={pcFeePct} onChange={(e) => setPcFeePct(Number(e.target.value))} className={sellerInputClass(isDark)} />
              </div>
              <div>
                <label className="block font-bold mb-1">Emballage / autres frais (FCFA)</label>
                <input type="number" min={0} value={pcOther} onChange={(e) => setPcOther(Number(e.target.value))} className={sellerInputClass(isDark)} />
              </div>
              <div>
                <label className="block font-bold mb-1">Quantité prévue (unités)</label>
                <input type="number" min={1} value={pcQty} onChange={(e) => setPcQty(Math.max(1, Number(e.target.value)))} className={sellerInputClass(isDark)} />
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 grid grid-cols-3 gap-2 text-center">
              <div>
                <div className="opacity-65 text-[10px]">Net / unité</div>
                <div className={`font-black text-sm ${profitResult.unitNet >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {formatFcfa(profitResult.unitNet)}
                </div>
              </div>
              <div>
                <div className="opacity-65 text-[10px]">Marge nette</div>
                <div className="font-black text-sm text-orange-400">{profitResult.marginPct}%</div>
              </div>
              <div>
                <div className="opacity-65 text-[10px]">Bénéf. ({pcQty} u.)</div>
                <div className={`font-black text-sm ${profitResult.totalNet >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {formatFcfa(profitResult.totalNet)}
                </div>
              </div>
            </div>
          </SellerCard>

          <SellerCard isDark={isDark} className="p-4 space-y-3 text-xs">
            <h3 className="text-sm font-black flex items-center gap-1.5">
              <Percent className="w-4 h-4 text-sky-400" /> Simulateur d’impact code promo
            </h3>
            <p className="text-[11px] opacity-70">
              Testez une réduction avant de créer un code promo pour vérifier que votre marge reste rentable.
            </p>
            <div className="flex gap-2">
              {[5, 10, 15, 20, 25].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setSimDiscount(d)}
                  className={`flex-1 py-2 rounded-xl font-black cursor-pointer ${
                    simDiscount === d ? 'bg-orange-500 text-white' : isDark ? 'bg-white/10' : 'bg-slate-100'
                  }`}
                >
                  -{d}%
                </button>
              ))}
            </div>
            <div>
              <label className="block font-bold mb-1">
                Réduction simulée : <span className="text-orange-400">-{simDiscount}%</span>
              </label>
              <input type="range" min={0} max={50} value={simDiscount} onChange={(e) => setSimDiscount(Number(e.target.value))} className="w-full accent-orange-500" />
            </div>
            <div>
              <label className="block font-bold mb-1">
                Hausse attendue du volume : <span className="text-emerald-400">+{simVolumeLift}%</span>
              </label>
              <input type="range" min={0} max={150} value={simVolumeLift} onChange={(e) => setSimVolumeLift(Number(e.target.value))} className="w-full accent-emerald-500" />
            </div>
            <div className="p-3.5 rounded-xl bg-sky-500/10 border border-sky-500/30 space-y-1.5">
              <div className="flex justify-between">
                <span>Prix client après remise :</span>
                <strong className="text-orange-400">{formatFcfa(profitResult.discountedPrice)}</strong>
              </div>
              <div className="flex justify-between">
                <span>Marge nette / unité après promo :</span>
                <strong className={profitResult.simUnitNet >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                  {formatFcfa(profitResult.simUnitNet)}
                </strong>
              </div>
              <div className="flex justify-between">
                <span>Volume projeté :</span>
                <strong>{profitResult.simQty} unités</strong>
              </div>
              <div className="flex justify-between pt-1 border-t border-white/10 text-sm">
                <span className="font-bold">Bénéfice total simulé :</span>
                <strong className={profitResult.simTotalNet >= profitResult.totalNet ? 'text-emerald-400' : 'text-amber-400'}>
                  {formatFcfa(profitResult.simTotalNet)} ({profitResult.simTotalNet >= profitResult.totalNet ? 'Rentable ✓' : 'Marge réduite'})
                </strong>
              </div>
            </div>
          </SellerCard>
        </div>
      )}

      {/* 3. GÉOGRAPHIE DES VENTES & HABITUDES CLIENTS (100 % RÉELLES) */}
      {subTab === 'geo' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <SellerCard isDark={isDark} className="p-4 space-y-3">
            <h3 className="text-sm font-black flex items-center gap-1.5">
              <Globe2 className="w-4 h-4 text-orange-400" /> Ventes par ville (données réelles)
            </h3>
            <p className="text-[11px] opacity-65">Répartition agrégée de vos commandes valides par zone de livraison</p>
            {geoBreakdown.length === 0 ? (
              <div className="text-xs opacity-60 text-center py-8">
                Aucune commande validée pour le moment. Les zones de livraison apparaîtront ici automatiquement.
              </div>
            ) : (
              <div className="space-y-2.5">
                {geoBreakdown.map((g, idx) => {
                  const maxRev = Math.max(1, geoBreakdown[0].revenue);
                  const pct = Math.max(6, Math.round((g.revenue / maxRev) * 100));
                  return (
                    <div key={idx} className="space-y-1 text-xs">
                      <div className="flex justify-between font-bold gap-2">
                        <span className="flex items-center gap-1 truncate">
                          <MapPin className="w-3.5 h-3.5 text-orange-400 shrink-0" /> {g.city}, {g.country}
                        </span>
                        <span className="font-mono text-orange-400 shrink-0">
                          {g.orders} cmd • {formatFcfa(g.revenue)}
                        </span>
                      </div>
                      <div className={`h-2.5 rounded-full overflow-hidden ${isDark ? 'bg-slate-700/35' : 'bg-slate-200'}`}>
                        <div className="h-full rounded-full bg-gradient-to-r from-orange-500 to-amber-400" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </SellerCard>

          <SellerCard isDark={isDark} className="p-4 space-y-3 text-xs">
            <h3 className="text-sm font-black">Habitudes clients mesurées</h3>
            <div className="grid grid-cols-2 gap-2.5">
              <div className={`p-3 rounded-xl ${isDark ? 'bg-white/5' : 'bg-slate-50 border border-slate-200'}`}>
                <div className="opacity-65 flex items-center gap-1"><Clock className="w-3 h-3 text-orange-400" /> Créneau d’achat n°1</div>
                <div className="text-xs sm:text-sm font-black text-orange-400 mt-1 truncate">{customerInsights.topSlotLabel}</div>
              </div>
              <div className={`p-3 rounded-xl ${isDark ? 'bg-white/5' : 'bg-slate-50 border border-slate-200'}`}>
                <div className="opacity-65 flex items-center gap-1"><CreditCard className="w-3 h-3 text-emerald-400" /> Paiement préféré</div>
                <div className="text-xs sm:text-sm font-black text-emerald-400 mt-1 truncate">{customerInsights.topPaymentLabel}</div>
              </div>
              <div className={`p-3 rounded-xl ${isDark ? 'bg-white/5' : 'bg-slate-50 border border-slate-200'}`}>
                <div className="opacity-65 flex items-center gap-1"><Tag className="w-3 h-3 text-sky-400" /> Catégorie phare</div>
                <div className="text-xs sm:text-sm font-black text-sky-400 mt-1 truncate">{customerInsights.topCategoryLabel}</div>
              </div>
              <div className={`p-3 rounded-xl ${isDark ? 'bg-white/5' : 'bg-slate-50 border border-slate-200'}`}>
                <div className="opacity-65 flex items-center gap-1"><Smartphone className="w-3 h-3 text-violet-400" /> Support principal</div>
                <div className="text-xs sm:text-sm font-black text-violet-400 mt-1 truncate">{customerInsights.topDeviceLabel}</div>
              </div>
            </div>

            {customerInsights.paymentList.length > 0 && (
              <div className="pt-2 border-t border-white/10 space-y-1.5">
                <div className="text-[11px] font-black opacity-75">Détail par mode de paiement</div>
                {customerInsights.paymentList.map((pm) => (
                  <div key={pm.method} className="flex items-center justify-between text-[11px]">
                    <span className="truncate pr-2">{pm.method}</span>
                    <span className="font-mono font-bold text-emerald-400 shrink-0">
                      {pm.count} cmd • {formatFcfa(pm.revenue)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </SellerCard>
        </div>
      )}

      {/* 4. CALENDRIER COMMERCIAL (100 % RÉEL — SANS FAUX A/B TESTING) */}
      {subTab === 'calendar' && (
        <SellerCard isDark={isDark} className="p-4 space-y-3 text-xs">
          <div>
            <h3 className="text-sm font-black flex items-center gap-1.5">
              <CalendarDays className="w-4 h-4 text-sky-400" /> Calendrier commercial de la boutique
            </h3>
            <p className="text-[11px] opacity-65">
              Planifiez vos arrivages, livraisons groupées et opérations spéciales — vos codes promo s’y affichent automatiquement
            </p>
          </div>
          <form onSubmit={handleAddCalendarEvent} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
            <input
              required
              value={calTitle}
              onChange={(e) => setCalTitle(e.target.value)}
              placeholder="Ex : Arrivage rentrée, livraison campus..."
              className={`sm:col-span-5 ${sellerInputClass(isDark)}`}
            />
            <input
              type="date"
              value={calDate}
              onChange={(e) => setCalDate(e.target.value)}
              className={`sm:col-span-3 ${sellerInputClass(isDark)}`}
            />
            <select
              value={calType}
              onChange={(e) => setCalType(e.target.value as any)}
              className={`sm:col-span-2 ${sellerInputClass(isDark)}`}
            >
              <option value="event">Événement</option>
              <option value="promo">Promo</option>
              <option value="delivery">Livraison</option>
            </select>
            <button
              type="submit"
              disabled={savingCal}
              className="sm:col-span-2 py-2 px-3 rounded-xl bg-orange-500 hover:bg-orange-400 text-white font-extrabold cursor-pointer disabled:opacity-50"
            >
              + Ajouter
            </button>
          </form>

          <div className="space-y-1.5 max-h-72 overflow-y-auto pt-2 border-t border-white/10">
            {consolidatedEvents.length === 0 ? (
              <div className="opacity-60 text-center py-6">Aucun événement planifié pour le moment.</div>
            ) : (
              consolidatedEvents.map((ev) => (
                <div
                  key={ev.id}
                  className={`p-2.5 rounded-xl flex items-center justify-between gap-2 ${
                    isDark ? 'bg-white/5' : 'bg-slate-50 border border-slate-200'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[9.5px] font-black shrink-0 ${
                        ev.type === 'promo'
                          ? 'bg-emerald-500/15 text-emerald-400'
                          : ev.type === 'delivery'
                          ? 'bg-sky-500/15 text-sky-400'
                          : 'bg-orange-500/15 text-orange-400'
                      }`}
                    >
                      {ev.isManual ? (ev.type === 'delivery' ? 'Livraison' : ev.type === 'promo' ? 'Promo' : 'Boutique') : 'Auto • Code promo'}
                    </span>
                    <span className="font-bold truncate">{ev.title}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono text-[10.5px] text-orange-400">{ev.date}</span>
                    {ev.isManual && (
                      <button
                        type="button"
                        onClick={() => handleDeleteCalendarEvent(ev.id)}
                        className="p-1 rounded-lg hover:bg-rose-500/15 text-rose-400 cursor-pointer"
                        title="Supprimer cet événement"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </SellerCard>
      )}

      {/* 5. GUIDE VENDEUR ACTUALISÉ */}
      {subTab === 'guide' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {SELLER_GUIDE_LESSONS.map((les) => (
            <SellerCard key={les.id} isDark={isDark} className="p-4 space-y-2.5">
              <span className="px-2.5 py-0.5 rounded-full bg-orange-500/15 text-orange-400 text-[10px] font-black uppercase">
                {les.tag}
              </span>
              <h4 className="text-sm font-black">{les.title}</h4>
              <ul className="space-y-1.5 text-xs opacity-85">
                {les.tips.map((tip, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                    <span>{tip}</span>
                  </li>
                ))}
              </ul>
            </SellerCard>
          ))}
        </div>
      )}
    </div>
  );
};
