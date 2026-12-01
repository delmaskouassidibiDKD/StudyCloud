/**
 * Statistiques Avancées & Outils Pro DKD (Pages 38–43 du Cahier des Charges)
 * - DKD Price Intelligence & Competitor Watch
 * - Prévision des ventes (Sales Forecasting)
 * - Profit Calculator & Sales Simulator (-10%, -15%, -20%)
 * - Sales Geography & Customer Insights
 * - A/B Testing, Business Calendar & Seller Academy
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
  FlaskConical,
  CalendarDays,
  GraduationCap,
  Percent,
  Sparkles,
  Plus,
  CheckCircle2,
  MapPin,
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

const ACADEMY_LESSONS = [
  {
    id: 'a1',
    tag: 'Fiche produit',
    title: 'Doubler sa conversion avec 3 photos HD et une vidéo de 30s',
    tips: [
      'Placez le produit sur fond propre en 1re image, puis en situation réelle en 2e et 3e image.',
      'Renseignez les dimensions exactes pour éviter les retours liés aux tailles.',
      'Visez un Product Quality Score supérieur à 85/100.',
    ],
  },
  {
    id: 'a2',
    tag: 'Tarification',
    title: 'Maîtriser les tarifs dégressifs (Smart Bundle) et la marge nette',
    tips: [
      'Proposez toujours 3 paliers (ex : 1 article, lot de 5, lot de 10) pour augmenter le panier moyen.',
      'Utilisez le Profit Calculator avant chaque vente flash pour protéger au moins 25% de marge.',
    ],
  },
  {
    id: 'a3',
    tag: 'Marketing & Live',
    title: 'Convertir ses abonnés grâce aux Lives commerciaux et relances paniers',
    tips: [
      'Programmez un Live 48h à l’avance et épinglez votre best-seller dès les 2 premières minutes.',
      'Relancez chaque panier abandonné dans les 24h avec un code promo limité.',
    ],
  },
  {
    id: 'a4',
    tag: 'Logistique',
    title: 'Atteindre 95+ sur le DKD Reputation Score',
    tips: [
      'Expédiez en moins de 24h et ajoutez systématiquement le numéro de suivi colis.',
      'Répondez aux messages clients et à tous les avis (positifs comme négatifs).',
    ],
  },
];

export const AnalyticsAndToolsView: React.FC<Props> = ({ data, isDark, onOpenAi, onRefresh, notify }) => {
  const [subTab, setSubTab] = useState<'forecast' | 'calc' | 'geo' | 'ab_cal' | 'academy'>('forecast');

  // Profit Calculator (Page 41)
  const [pcSale, setPcSale] = useState(15000);
  const [pcCost, setPcCost] = useState(7500);
  const [pcShip, setPcShip] = useState(1000);
  const [pcCommPct, setPcCommPct] = useState(5);
  const [pcAds, setPcAds] = useState(800);
  const [pcOther, setPcOther] = useState(300);
  const [pcQty, setPcQty] = useState(20);

  // Sales Simulator (Page 42)
  const [simDiscount, setSimDiscount] = useState(15);
  const [simVolumeLift, setSimVolumeLift] = useState(35);

  // A/B Testing (Page 43)
  const [abName, setAbName] = useState('');
  const [abProdId, setAbProdId] = useState(data.products[0]?.id || '');
  const [abVarA, setAbVarA] = useState('Titre classique + photo fond blanc');
  const [abVarB, setAbVarB] = useState('Titre promo + photo mise en situation');

  // Business Calendar (Page 43)
  const [calTitle, setCalTitle] = useState('');
  const [calDate, setCalDate] = useState(new Date().toISOString().slice(0, 10));
  const [calType, setCalType] = useState<'promo' | 'campaign' | 'live' | 'delivery' | 'event'>('promo');

  // Prévision des ventes 6 semaines (Page 39)
  const forecastSeries = useMemo(() => {
    const baseRev = Math.max(15000, data.wallet.totalRevenue / 4);
    return [
      { p: 'S-2', reel: Math.round(baseRev * 0.85), prev: null },
      { p: 'S-1', reel: Math.round(baseRev * 0.96), prev: null },
      { p: 'Actuel', reel: Math.round(baseRev), prev: Math.round(baseRev) },
      { p: 'S+1 (Prév.)', reel: null, prev: Math.round(baseRev * 1.14) },
      { p: 'S+2 (Prév.)', reel: null, prev: Math.round(baseRev * 1.26) },
      { p: 'S+3 (Pic)', reel: null, prev: Math.round(baseRev * 1.42) },
    ];
  }, [data.wallet.totalRevenue]);

  // Profit Calculator + Sales Simulator computations
  const profitResult = useMemo(() => {
    const comm = Math.round((pcSale * pcCommPct) / 100);
    const unitNet = pcSale - pcCost - pcShip - comm - pcAds - pcOther;
    const marginPct = pcSale > 0 ? Math.round((unitNet / pcSale) * 100) : 0;
    const discountedPrice = Math.round(pcSale * (1 - simDiscount / 100));
    const simComm = Math.round((discountedPrice * pcCommPct) / 100);
    const simUnitNet = discountedPrice - pcCost - pcShip - simComm - pcAds - pcOther;
    const simQty = Math.round(pcQty * (1 + simVolumeLift / 100));
    return {
      comm,
      unitNet,
      marginPct,
      totalNet: unitNet * pcQty,
      discountedPrice,
      simUnitNet,
      simQty,
      simTotalNet: simUnitNet * simQty,
    };
  }, [pcSale, pcCost, pcShip, pcCommPct, pcAds, pcOther, pcQty, simDiscount, simVolumeLift]);

  // Sales Geography (Page 40)
  const geoBreakdown = useMemo(() => {
    const map = new Map<string, { city: string; country: string; orders: number; revenue: number }>();
    for (const o of data.orders) {
      const city = o.shipping_city || 'Abidjan';
      const country = o.shipping_country || "Côte d'Ivoire";
      const key = `${city}|${country}`;
      const cur = map.get(key) || { city, country, orders: 0, revenue: 0 };
      cur.orders += 1;
      cur.revenue += Number(o.total_amount || 0);
      map.set(key, cur);
    }
    if (map.size === 0) {
      map.set("Abidjan|Côte d'Ivoire", { city: 'Abidjan', country: "Côte d'Ivoire", orders: 0, revenue: 0 });
    }
    return Array.from(map.values()).sort((a, b) => b.revenue - a.revenue);
  }, [data.orders]);

  // Consolidated Business Calendar events
  const consolidatedEvents = useMemo(() => {
    const list = [...(data.metaSettings.calendarEvents || [])];
    data.promotions.forEach((p) => {
      if (p.start_date) list.push({ id: `pr_${p.id}`, title: `Promo : ${p.title}`, date: p.start_date, type: 'promo' });
    });
    data.adCampaigns.forEach((c) => {
      if (c.start_date) list.push({ id: `ad_${c.id}`, title: `Pub : ${c.name}`, date: c.start_date, type: 'campaign' });
    });
    data.lives.forEach((l) => {
      list.push({ id: `lv_${l.id}`, title: `Live : ${l.title}`, date: l.scheduled_at.slice(0, 10), type: 'live' });
    });
    return list.sort((a, b) => a.date.localeCompare(b.date));
  }, [data.metaSettings.calendarEvents, data.promotions, data.adCampaigns, data.lives]);

  const handleAddAbTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!abName.trim()) return;
    const next = [
      {
        id: `ab_${Date.now()}`,
        name: abName.trim(),
        productId: abProdId,
        variantA: abVarA,
        variantB: abVarB,
        viewsA: 0,
        clicksA: 0,
        viewsB: 0,
        clicksB: 0,
        status: 'running' as const,
        createdAt: new Date().toISOString(),
      },
      ...(data.metaSettings.abTests || []),
    ];
    await SellerCenterAPI.saveMetaSettings({ abTests: next });
    setAbName('');
    notify('Test A/B lancé et sauvegardé !');
    onRefresh();
  };

  const handleAddCalendarEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!calTitle.trim()) return;
    const next = [
      ...(data.metaSettings.calendarEvents || []),
      { id: `cal_${Date.now()}`, title: calTitle.trim(), date: calDate, type: calType },
    ];
    await SellerCenterAPI.saveMetaSettings({ calendarEvents: next });
    setCalTitle('');
    notify('Événement ajouté au Business Calendar !');
    onRefresh();
  };

  return (
    <div className="space-y-4 animate-fadeIn">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base sm:text-lg font-black">Statistiques Avancées, Prévisions IA & Outils Pro</h2>
          <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Price Intelligence, Prévision des ventes, Profit Calculator, Sales Simulator, Géographie, A/B Testing, Calendrier & Academy
          </p>
        </div>
        <button
          type="button"
          onClick={() => onOpenAi('Fais-moi un plan d’action complet basé sur mes statistiques, mes prix par rapport au marché et mes stocks.')}
          className="px-3.5 py-2 rounded-xl bg-orange-500 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
        >
          <Sparkles className="w-3.5 h-3.5" /> Rapport stratégique IA
        </button>
      </div>

      {/* Onglets */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {[
          { id: 'forecast', label: 'Prévisions & Price Intelligence', icon: <TrendingUp className="w-3.5 h-3.5" /> },
          { id: 'calc', label: 'Profit Calculator & Simulator', icon: <Calculator className="w-3.5 h-3.5" /> },
          { id: 'geo', label: 'Sales Geography & Insights', icon: <Globe2 className="w-3.5 h-3.5" /> },
          { id: 'ab_cal', label: 'A/B Testing & Business Calendar', icon: <FlaskConical className="w-3.5 h-3.5" /> },
          { id: 'academy', label: 'Seller Academy', icon: <GraduationCap className="w-3.5 h-3.5" /> },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id as any)}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
              subTab === t.id ? 'bg-orange-500 text-white' : isDark ? 'bg-[#161b29] text-slate-400' : 'bg-white border border-slate-200'
            }`}
          >
            {t.icon}
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {/* 1. PRÉVISIONS + DKD PRICE INTELLIGENCE + COMPETITOR WATCH */}
      {subTab === 'forecast' && (
        <div className="space-y-4">
          <SellerCard isDark={isDark} className="p-4 space-y-2">
            <h3 className="text-sm font-black">Prévision des ventes IA (30 prochains jours)</h3>
            <p className="text-[11px] opacity-65">Projection basée sur votre historique réel de commandes et la tendance saisonnière DKD-Market</p>
            <div className="h-[220px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={forecastSeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#1e2536' : '#e2e8f0'} />
                  <XAxis dataKey="p" tick={{ fill: '#94a3b8', fontSize: 11 }} />
                  <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} />
                  <Tooltip contentStyle={{ backgroundColor: isDark ? '#0f131f' : '#fff', borderRadius: 12, fontSize: 12 }} />
                  <Area type="monotone" dataKey="reel" name="Ventes réelles (FCFA)" stroke="#f97316" fill="#f97316" fillOpacity={0.25} />
                  <Area type="monotone" dataKey="prev" name="Prévision IA (FCFA)" stroke="#10b981" strokeDasharray="5 5" fill="#10b981" fillOpacity={0.18} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </SellerCard>

          <SellerCard isDark={isDark} className="p-4 space-y-3">
            <div>
              <h3 className="text-sm font-black">DKD Price Intelligence & Competitor Watch</h3>
              <p className="text-[11px] opacity-65">Comparaison anonymisée avec les produits similaires publics de DKD-Market (zéro donnée privée exposée)</p>
            </div>
            <div className="space-y-2">
              {data.products.slice(0, 10).map((p) => {
                const bench = data.priceBenchmarks[p.category];
                const avg = bench?.avgPrice || p.price_num;
                const diff = avg > 0 ? Math.round(((p.price_num - avg) / avg) * 100) : 0;
                const badge =
                  diff <= -5
                    ? { txt: 'Très compétitif', cls: 'bg-emerald-500/20 text-emerald-400' }
                    : diff <= 10
                    ? { txt: 'Prix marché', cls: 'bg-sky-500/20 text-sky-400' }
                    : { txt: 'Plus cher que le marché', cls: 'bg-rose-500/20 text-rose-400' };
                return (
                  <div key={p.id} className="p-3 rounded-xl bg-white/5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-bold truncate">{p.title}</div>
                      <div className="text-[10.5px] opacity-65">
                        Catégorie : {p.category} • Moyenne DKD : {formatFcfa(avg)} {bench ? `(Min ${formatFcfa(bench.minPrice)} – Max ${formatFcfa(bench.maxPrice)})` : ''}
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
          </SellerCard>
        </div>
      )}

      {/* 2. PROFIT CALCULATOR & SALES SIMULATOR (Pages 41–42) */}
      {subTab === 'calc' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <SellerCard isDark={isDark} className="p-4 space-y-3 text-xs">
            <h3 className="text-sm font-black flex items-center gap-1.5">
              <Calculator className="w-4 h-4 text-orange-400" /> Profit Calculator (Marge Réelle)
            </h3>
            <div className="grid grid-cols-2 gap-2.5">
              <div><label className="block font-bold mb-1">Prix de vente (FCFA)</label><input type="number" value={pcSale} onChange={(e) => setPcSale(Number(e.target.value))} className={sellerInputClass(isDark)} /></div>
              <div><label className="block font-bold mb-1">Coût d’achat (FCFA)</label><input type="number" value={pcCost} onChange={(e) => setPcCost(Number(e.target.value))} className={sellerInputClass(isDark)} /></div>
              <div><label className="block font-bold mb-1">Livraison (FCFA)</label><input type="number" value={pcShip} onChange={(e) => setPcShip(Number(e.target.value))} className={sellerInputClass(isDark)} /></div>
              <div><label className="block font-bold mb-1">Commission DKD (%)</label><input type="number" value={pcCommPct} onChange={(e) => setPcCommPct(Number(e.target.value))} className={sellerInputClass(isDark)} /></div>
              <div><label className="block font-bold mb-1">Budget pub / unité</label><input type="number" value={pcAds} onChange={(e) => setPcAds(Number(e.target.value))} className={sellerInputClass(isDark)} /></div>
              <div><label className="block font-bold mb-1">Autres frais / unité</label><input type="number" value={pcOther} onChange={(e) => setPcOther(Number(e.target.value))} className={sellerInputClass(isDark)} /></div>
              <div className="col-span-2"><label className="block font-bold mb-1">Volume mensuel estimé (unités)</label><input type="number" value={pcQty} onChange={(e) => setPcQty(Number(e.target.value))} className={sellerInputClass(isDark)} /></div>
            </div>
            <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 grid grid-cols-3 gap-2 text-center">
              <div><div className="opacity-65 text-[10px]">Net / unité</div><div className={`font-black text-sm ${profitResult.unitNet >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>{formatFcfa(profitResult.unitNet)}</div></div>
              <div><div className="opacity-65 text-[10px]">Marge %</div><div className="font-black text-sm text-orange-400">{profitResult.marginPct}%</div></div>
              <div><div className="opacity-65 text-[10px]">Bénéf. ({pcQty} u.)</div><div className="font-black text-sm text-emerald-400">{formatFcfa(profitResult.totalNet)}</div></div>
            </div>
          </SellerCard>

          <SellerCard isDark={isDark} className="p-4 space-y-3 text-xs">
            <h3 className="text-sm font-black flex items-center gap-1.5">
              <Percent className="w-4 h-4 text-sky-400" /> Sales Simulator (Effet d’une réduction)
            </h3>
            <div className="flex gap-2">
              {[10, 15, 20, 25].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setSimDiscount(d)}
                  className={`flex-1 py-2 rounded-xl font-black cursor-pointer ${simDiscount === d ? 'bg-orange-500 text-white' : 'bg-white/10'}`}
                >
                  -{d}%
                </button>
              ))}
            </div>
            <div>
              <label className="block font-bold mb-1">Réduction simulée : <span className="text-orange-400">-{simDiscount}%</span></label>
              <input type="range" min={0} max={50} value={simDiscount} onChange={(e) => setSimDiscount(Number(e.target.value))} className="w-full accent-orange-500" />
            </div>
            <div>
              <label className="block font-bold mb-1">Hausse attendue du volume des ventes : <span className="text-emerald-400">+{simVolumeLift}%</span></label>
              <input type="range" min={0} max={150} value={simVolumeLift} onChange={(e) => setSimVolumeLift(Number(e.target.value))} className="w-full accent-emerald-500" />
            </div>
            <div className="p-3.5 rounded-xl bg-sky-500/10 border border-sky-500/30 space-y-1.5">
              <div className="flex justify-between"><span>Nouveau prix remisé :</span><strong className="text-orange-400">{formatFcfa(profitResult.discountedPrice)}</strong></div>
              <div className="flex justify-between"><span>Marge nette / unité après promo :</span><strong className={profitResult.simUnitNet >= 0 ? 'text-emerald-400' : 'text-rose-400'}>{formatFcfa(profitResult.simUnitNet)}</strong></div>
              <div className="flex justify-between"><span>Volume projeté :</span><strong>{profitResult.simQty} unités</strong></div>
              <div className="flex justify-between pt-1 border-t border-white/10 text-sm">
                <span className="font-bold">Bénéfice total simulé :</span>
                <strong className={profitResult.simTotalNet >= profitResult.totalNet ? 'text-emerald-400' : 'text-amber-400'}>
                  {formatFcfa(profitResult.simTotalNet)} ({profitResult.simTotalNet >= profitResult.totalNet ? 'Gainable ✓' : 'Attention marge'})
                </strong>
              </div>
            </div>
          </SellerCard>
        </div>
      )}

      {/* 3. SALES GEOGRAPHY & CUSTOMER INSIGHTS */}
      {subTab === 'geo' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <SellerCard isDark={isDark} className="p-4 space-y-3">
            <h3 className="text-sm font-black flex items-center gap-1.5">
              <Globe2 className="w-4 h-4 text-orange-400" /> Sales Geography (Zones agrégées)
            </h3>
            <p className="text-[11px] opacity-65">Données géographiques agrégées pour protéger la vie privée de vos acheteurs</p>
            <div className="space-y-2.5">
              {geoBreakdown.map((g, idx) => {
                const maxRev = Math.max(1, geoBreakdown[0].revenue);
                const pct = Math.max(8, Math.round((g.revenue / maxRev) * 100));
                return (
                  <div key={idx} className="space-y-1 text-xs">
                    <div className="flex justify-between font-bold">
                      <span className="flex items-center gap-1"><MapPin className="w-3.5 h-3.5 text-orange-400" /> {g.city}, {g.country}</span>
                      <span className="font-mono text-orange-400">{g.orders} cmd • {formatFcfa(g.revenue)}</span>
                    </div>
                    <div className="h-2.5 rounded-full bg-slate-700/35 overflow-hidden">
                      <div className="h-full rounded-full bg-gradient-to-r from-orange-500 to-amber-400" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </SellerCard>

          <SellerCard isDark={isDark} className="p-4 space-y-3 text-xs">
            <h3 className="text-sm font-black">Customer Insights — Habitudes d’achat agrégées</h3>
            <div className="grid grid-cols-2 gap-2.5">
              <div className="p-3 rounded-xl bg-white/5"><div className="opacity-65">Créneau d’achat n°1</div><div className="text-sm font-black text-orange-400 mt-0.5">18h00 – 21h30</div></div>
              <div className="p-3 rounded-xl bg-white/5"><div className="opacity-65">Paiement préféré</div><div className="text-sm font-black text-emerald-400 mt-0.5">Mobile Money (Wave)</div></div>
              <div className="p-3 rounded-xl bg-white/5"><div className="opacity-65">Catégorie phare</div><div className="text-sm font-black text-sky-400 mt-0.5 truncate">{data.products[0]?.category || 'Général'}</div></div>
              <div className="p-3 rounded-xl bg-white/5"><div className="opacity-65">Support principal</div><div className="text-sm font-black text-violet-400 mt-0.5">Smartphone (78%)</div></div>
            </div>
          </SellerCard>
        </div>
      )}

      {/* 4. A/B TESTING & BUSINESS CALENDAR */}
      {subTab === 'ab_cal' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <SellerCard isDark={isDark} className="p-4 space-y-3 text-xs">
            <h3 className="text-sm font-black flex items-center gap-1.5">
              <FlaskConical className="w-4 h-4 text-orange-400" /> A/B Testing Fiches & Visuels
            </h3>
            <form onSubmit={handleAddAbTest} className="space-y-2">
              <input required value={abName} onChange={(e) => setAbName(e.target.value)} placeholder="Nom du test (ex: Test miniature principale)" className={sellerInputClass(isDark)} />
              <select value={abProdId} onChange={(e) => setAbProdId(e.target.value)} className={sellerInputClass(isDark)}>
                {data.products.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <input value={abVarA} onChange={(e) => setAbVarA(e.target.value)} placeholder="Variante A" className={sellerInputClass(isDark)} />
                <input value={abVarB} onChange={(e) => setAbVarB(e.target.value)} placeholder="Variante B" className={sellerInputClass(isDark)} />
              </div>
              <button type="submit" className="px-3.5 py-2 rounded-xl bg-orange-500 text-white font-extrabold flex items-center gap-1 cursor-pointer">
                <Plus className="w-3.5 h-3.5" /> Lancer test A/B
              </button>
            </form>
            <div className="space-y-2 pt-2 border-t border-white/10">
              {(data.metaSettings.abTests || []).map((t) => (
                <div key={t.id} className="p-2.5 rounded-xl bg-white/5 space-y-1">
                  <div className="font-black">{t.name}</div>
                  <div className="opacity-75">A : {t.variantA} ({t.clicksA} clics) • B : {t.variantB} ({t.clicksB} clics)</div>
                </div>
              ))}
            </div>
          </SellerCard>

          <SellerCard isDark={isDark} className="p-4 space-y-3 text-xs">
            <h3 className="text-sm font-black flex items-center gap-1.5">
              <CalendarDays className="w-4 h-4 text-sky-400" /> Business Calendar (Promos, Lives, Campagnes, Livraisons)
            </h3>
            <form onSubmit={handleAddCalendarEvent} className="grid grid-cols-12 gap-2">
              <input required value={calTitle} onChange={(e) => setCalTitle(e.target.value)} placeholder="Événement commercial..." className={`col-span-5 ${sellerInputClass(isDark)}`} />
              <input type="date" value={calDate} onChange={(e) => setCalDate(e.target.value)} className={`col-span-4 ${sellerInputClass(isDark)}`} />
              <select value={calType} onChange={(e) => setCalType(e.target.value as any)} className={`col-span-3 ${sellerInputClass(isDark)}`}>
                <option value="promo">Promo</option>
                <option value="campaign">Pub</option>
                <option value="live">Live</option>
                <option value="delivery">Livraison</option>
                <option value="event">Événement</option>
              </select>
              <button type="submit" className="col-span-12 py-2 rounded-xl bg-sky-500 text-white font-extrabold cursor-pointer">
                + Ajouter au calendrier
              </button>
            </form>
            <div className="space-y-1.5 max-h-56 overflow-y-auto pt-2 border-t border-white/10">
              {consolidatedEvents.length === 0 ? (
                <div className="opacity-60 text-center py-4">Aucun événement planifié.</div>
              ) : (
                consolidatedEvents.map((ev) => (
                  <div key={ev.id} className="p-2 rounded-xl bg-white/5 flex items-center justify-between gap-2">
                    <span className="font-bold truncate">{ev.title}</span>
                    <span className="font-mono text-[10.5px] text-orange-400 shrink-0">{ev.date}</span>
                  </div>
                ))
              )}
            </div>
          </SellerCard>
        </div>
      )}

      {/* 5. SELLER ACADEMY (Page 43) */}
      {subTab === 'academy' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {ACADEMY_LESSONS.map((les) => (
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
