/**
 * Vue d'ensemble — Tableau de bord principal DKD Seller Center (100 % Données Réelles)
 * - Indicateurs temps réel sans aucun pourcentage codé en dur
 * - Support complet de toutes les périodes (y compris Hier et Période personnalisée)
 * - Graphiques réels (CA, Commandes, Ventes vs Coûts, Vues & Visiteurs, Conversion, Statuts & Paiements)
 * - Alertes intelligentes actionnables, Score santé boutique & Objectifs de ventes réels (Jour / 7j / 30j)
 */
import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  LineChart,
  Line,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import {
  TrendingUp,
  TrendingDown,
  AlertTriangle,
  ArrowRight,
  SlidersHorizontal,
  Target,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  CheckCircle2,
  Package,
  ShoppingBag,
  Users,
  Heart,
  MessageSquare,
  Star,
  RotateCcw,
  Percent,
  Wallet,
  Truck,
  XCircle,
  Clock,
  Award,
  Plus,
} from 'lucide-react';
import { SellerCard, SellerModal, sellerInputClass } from './SellerUiPrimitives';
import { formatFcfa, SellerCenterAPI } from '../../services/sellerCenterApi';
import type { SellerBootstrapData, SellerMenuId, SellerPeriodId } from './types';

interface Props {
  data: SellerBootstrapData;
  period: SellerPeriodId;
  customStart?: string;
  customEnd?: string;
  isDark: boolean;
  onNavigate: (menu: SellerMenuId, subFilter?: string) => void;
  onOpenPublisher: () => void;
  onOpenAi: (question?: string) => void;
  onInspectProduct: (productId: string) => void;
  onRefresh: () => void;
  notify: (msg: string) => void;
}

const DEFAULT_WIDGETS = [
  { id: 'kpis', label: 'Indicateurs clés en temps réel', visible: true },
  { id: 'charts_primary', label: 'Graphiques de performance & Répartition commandes', visible: true },
  { id: 'alerts', label: 'Alertes intelligentes (« Attention requise »)', visible: true },
  { id: 'charts_secondary', label: 'Top produits consultés & vendus', visible: true },
  { id: 'growth_goals', label: 'Score santé boutique & Objectifs de ventes', visible: true },
];

const PIE_COLORS = ['#f97316', '#10b981', '#38bdf8', '#a855f7', '#f43f5e', '#f59e0b'];

function parseTs(raw?: string | null): number {
  if (!raw) return NaN;
  const s = String(raw).trim();
  if (!s) return NaN;
  const normalized = s.includes('T') ? s : s.replace(' ', 'T') + (s.endsWith('Z') ? '' : 'Z');
  const t = new Date(normalized).getTime();
  return Number.isFinite(t) ? t : new Date(s).getTime();
}

function resolvePeriodWindow(period: SellerPeriodId, customStart?: string, customEnd?: string) {
  const now = Date.now();
  const todayMidnight = new Date();
  todayMidnight.setHours(0, 0, 0, 0);
  const startToday = todayMidnight.getTime();

  let startMs = now - 30 * 86400000;
  let endMs = now;
  let prevStartMs = now - 60 * 86400000;
  let prevEndMs = startMs;
  let days = 30;
  let isHourly = false;

  if (period === 'today') {
    startMs = startToday;
    endMs = now;
    prevStartMs = startToday - 86400000;
    prevEndMs = startToday;
    days = 1;
    isHourly = true;
  } else if (period === 'yesterday') {
    startMs = startToday - 86400000;
    endMs = startToday;
    prevStartMs = startToday - 2 * 86400000;
    prevEndMs = startMs;
    days = 1;
    isHourly = true;
  } else if (period === 'custom' && customStart && customEnd) {
    const cs = new Date(`${customStart}T00:00:00`).getTime();
    const ce = new Date(`${customEnd}T23:59:59.999`).getTime();
    if (Number.isFinite(cs) && Number.isFinite(ce) && ce >= cs) {
      startMs = cs;
      endMs = ce;
      const span = Math.max(86400000, ce - cs);
      prevStartMs = cs - span;
      prevEndMs = cs;
      days = Math.max(1, Math.round(span / 86400000));
      isHourly = days <= 1;
    }
  } else {
    const mapDays: Record<string, number> = { '7d': 7, '30d': 30, '3m': 90, '6m': 180, year: 365 };
    days = mapDays[period] || 30;
    const span = days * 86400000;
    startMs = now - span;
    endMs = now;
    prevStartMs = startMs - span;
    prevEndMs = startMs;
  }

  return { startMs, endMs, prevStartMs, prevEndMs, days, isHourly };
}

export const OverviewDashboardView: React.FC<Props> = ({
  data,
  period,
  customStart,
  customEnd,
  isDark,
  onNavigate,
  onOpenPublisher,
  onInspectProduct,
  onRefresh,
  notify,
}) => {
  const [showAllKpis, setShowAllKpis] = useState(false);
  const [activeChartTab, setActiveChartTab] = useState<'revenue' | 'orders' | 'profit' | 'traffic' | 'conversion'>('revenue');
  const [donutMode, setDonutMode] = useState<'status' | 'payment'>('status');
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [goalsModalOpen, setGoalsModalOpen] = useState(false);

  const [widgets, setWidgets] = useState<{ id: string; label: string; visible: boolean }[]>(() => {
    const saved = data.metaSettings.dashboardWidgets;
    if (Array.isArray(saved) && saved.length > 0) {
      const validIds = new Set(DEFAULT_WIDGETS.map((w) => w.id));
      const merged = saved
        .filter((w) => validIds.has(w.id))
        .map((w) => ({
          id: w.id,
          label: DEFAULT_WIDGETS.find((d) => d.id === w.id)?.label || w.label,
          visible: w.visible !== false,
        }));
      for (const d of DEFAULT_WIDGETS) {
        if (!merged.some((m) => m.id === d.id)) merged.push(d);
      }
      return merged;
    }
    return DEFAULT_WIDGETS;
  });

  const [goalForm, setGoalForm] = useState({
    dailyTarget: data.metaSettings.salesGoals?.dailyTarget || 25000,
    weeklyTarget: data.metaSettings.salesGoals?.weeklyTarget || 150000,
    monthlyTarget: data.metaSettings.salesGoals?.monthlyTarget || 600000,
  });

  const productCostMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of data.products) {
      map.set(p.id, Math.max(0, Number(p.cost_price || 0)));
    }
    return map;
  }, [data.products]);

  const windowInfo = useMemo(
    () => resolvePeriodWindow(period, customStart, customEnd),
    [period, customStart, customEnd]
  );

  // Calcul 100 % RÉEL des indicateurs KPI + évolutions calculées sur la vraie période précédente
  const metrics = useMemo(() => {
    const { startMs, endMs, prevStartMs, prevEndMs } = windowInfo;

    const inCur = (raw?: string | null) => {
      const t = parseTs(raw);
      return Number.isFinite(t) && t >= startMs && t <= endMs;
    };
    const inPrev = (raw?: string | null) => {
      const t = parseTs(raw);
      return Number.isFinite(t) && t >= prevStartMs && t < prevEndMs;
    };

    const pctDelta = (cur: number, prev: number): number | null => {
      if (cur === 0 && prev === 0) return null;
      if (prev <= 0) return 100;
      return Math.round(((cur - prev) / prev) * 100);
    };

    const currentOrders = data.orders.filter((o) => inCur(o.created_at));
    const prevOrders = data.orders.filter((o) => inPrev(o.created_at));

    // STRICTEMENT les commandes LIVRÉES pour le CA encaissé, le bénéfice net et le panier moyen !
    // Une commande « en attente » ou « en préparation » n'est PAS encore encaissée.
    const deliveredOrders = currentOrders.filter((o) => o.status === 'delivered');
    const prevDeliveredOrders = prevOrders.filter((o) => o.status === 'delivered');

    const curTx = (data.wallet.transactions || []).filter((t) => inCur(t.created_at));
    const prevTx = (data.wallet.transactions || []).filter((t) => inPrev(t.created_at));

    const curManualIncome = Math.round(
      curTx
        .filter((t) => t.tx_type === 'manual_income')
        .reduce((s, t) => s + Math.max(0, Number(t.net_amount || t.amount || 0)), 0)
    );
    const prevManualIncome = Math.round(
      prevTx
        .filter((t) => t.tx_type === 'manual_income')
        .reduce((s, t) => s + Math.max(0, Number(t.net_amount || t.amount || 0)), 0)
    );

    const revenue = Math.round(
      deliveredOrders.reduce((s, o) => s + Number(o.total_amount || 0), 0) + curManualIncome
    );
    const prevRevenue = Math.round(
      prevDeliveredOrders.reduce((s, o) => s + Number(o.total_amount || 0), 0) + prevManualIncome
    );

    // Coûts & bénéfice STRICTEMENT sur commandes livrées + recettes/dépenses manuelles (0 % commission)
    const calcRealNet = (ordList: typeof deliveredOrders, txInWindow: typeof data.wallet.transactions) => {
      const rev = ordList.reduce((s, o) => s + Number(o.total_amount || 0), 0);
      const cogs = ordList.reduce(
        (s, o) => s + (productCostMap.get(o.product_id) || 0) * Math.max(1, Number(o.quantity || 1)),
        0
      );
      const comm = ordList.reduce((s, o) => s + Math.max(0, Number(o.commission_amount || 0)), 0);
      const manInc = txInWindow
        .filter((t) => t.tx_type === 'manual_income')
        .reduce((s, t) => s + Math.max(0, Number(t.net_amount || t.amount || 0)), 0);
      const manExp = txInWindow
        .filter((t) => t.tx_type === 'expense')
        .reduce((s, t) => s + Math.abs(Number(t.net_amount || t.amount || 0)), 0);
      return Math.round(rev + manInc - cogs - comm - manExp);
    };

    const netProfit = calcRealNet(deliveredOrders, curTx);
    const prevNetProfit = calcRealNet(prevDeliveredOrders, prevTx);
    const hasMissingPurchaseCosts =
      deliveredOrders.length > 0 && deliveredOrders.every((o) => (productCostMap.get(o.product_id) || 0) <= 0);

    // Interactions & visiteurs UNIQUES réels sur la période (hors vendeur)
    const curImpInteractions = data.interactions.filter(
      (i) => i.interaction_type === 'impression' && inCur(i.created_at)
    );
    const prevImpInteractions = data.interactions.filter(
      (i) => i.interaction_type === 'impression' && inPrev(i.created_at)
    );
    const curViewInteractions = data.interactions.filter(
      (i) => i.interaction_type === 'view' && inCur(i.created_at)
    );
    const prevViewInteractions = data.interactions.filter(
      (i) => i.interaction_type === 'view' && inPrev(i.created_at)
    );

    const periodImpressions = curImpInteractions.length;
    const prevPeriodImpressions = prevImpInteractions.length;
    const totalCatalogImpressions = data.products.reduce(
      (s, p) => s + Math.max(0, Number(p.impressions_count || p.analytics?.impressions_count || 0)),
      0
    );
    const periodViews = curViewInteractions.length;
    const prevPeriodViews = prevViewInteractions.length;
    const totalCatalogViews = data.products.reduce((s, p) => s + Math.max(0, Number(p.views || 0)), 0);
    const effectiveImpressions = periodImpressions > 0 ? periodImpressions : totalCatalogImpressions;
    const effectiveViews = periodViews > 0 ? periodViews : totalCatalogViews;
    const catalogCtr =
      effectiveImpressions > 0 ? +Math.min(100, (effectiveViews / effectiveImpressions) * 100).toFixed(1) : 0;

    const uniqueVisitors = new Set(
      [...curImpInteractions, ...curViewInteractions].map((i) => i.user_id).filter(Boolean)
    ).size;
    const prevUniqueVisitors = new Set(
      [...prevImpInteractions, ...prevViewInteractions].map((i) => i.user_id).filter(Boolean)
    ).size;

    const newFollowers = data.followers.filter((f) => inCur(f.created_at)).length;
    const prevNewFollowers = data.followers.filter((f) => inPrev(f.created_at)).length;

    const deliveredOrderRevenue = Math.round(deliveredOrders.reduce((s, o) => s + Number(o.total_amount || 0), 0));
    const prevDeliveredOrderRevenue = Math.round(prevDeliveredOrders.reduce((s, o) => s + Number(o.total_amount || 0), 0));
    const avgBasket = deliveredOrders.length > 0 ? Math.round(deliveredOrderRevenue / deliveredOrders.length) : 0;
    const prevAvgBasket = prevDeliveredOrders.length > 0 ? Math.round(prevDeliveredOrderRevenue / prevDeliveredOrders.length) : 0;

    const denomViews = periodViews > 0 ? periodViews : totalCatalogViews;
    const conversionRate = denomViews > 0 ? +((deliveredOrders.length / denomViews) * 100).toFixed(2) : 0;
    const prevConversionRate = prevPeriodViews > 0 ? +((prevDeliveredOrders.length / prevPeriodViews) * 100).toFixed(2) : 0;

    // États temps réel actuels (snapshots non comparés à une période)
    const pendingOrdersAll = data.orders.filter((o) =>
      ['new', 'pending', 'to_confirm', 'confirmed', 'preparing', 'ready_to_ship'].includes(o.status)
    );
    const pendingCount = pendingOrdersAll.length;
    const inProgressOrdersAll = data.orders.filter((o) =>
      ['new', 'pending', 'to_confirm', 'confirmed', 'preparing', 'ready_to_ship', 'shipped', 'in_transit'].includes(o.status)
    );
    const pendingAmount = Math.round(inProgressOrdersAll.reduce((s, o) => s + Number(o.total_amount || 0), 0));
    const shippedCount = data.orders.filter((o) => ['shipped', 'in_transit'].includes(o.status)).length;
    const deliveredCount = data.orders.filter((o) => o.status === 'delivered').length;
    const cancelledCount = data.orders.filter((o) => o.status === 'cancelled').length;
    const returnedCount = data.orders.filter((o) => ['returned', 'refunded'].includes(o.status)).length;

    const publishedProducts = data.products.filter((p) => p.status === 'published').length;
    const outOfStockProducts = data.products.filter((p) => p.stock_qty <= 0).length;
    const totalFavorites = data.products.reduce((s, p) => s + Math.max(0, Number(p.favorites_count || 0)), 0);

    // Note moyenne boutique STRICTEMENT unique par acheteur (1 utilisateur = 1 seule voix sur la boutique)
    const ratingsByUser = new Map<string, { sum: number; count: number }>();
    for (const r of data.reviews) {
      const uid = String(r.user_id || '').trim();
      if (!uid) continue;
      const cur = ratingsByUser.get(uid) || { sum: 0, count: 0 };
      cur.sum += Math.max(1, Math.min(5, Number(r.rating || 0)));
      cur.count += 1;
      ratingsByUser.set(uid, cur);
    }
    const uniqueReviewersCount = ratingsByUser.size;
    const avgRating =
      uniqueReviewersCount > 0
        ? +(
            Array.from(ratingsByUser.values()).reduce((s, u) => s + u.sum / u.count, 0) / uniqueReviewersCount
          ).toFixed(1)
        : null;
    const reviewsCount = uniqueReviewersCount;
    const returnRate = data.orders.length > 0 ? +((returnedCount / data.orders.length) * 100).toFixed(1) : 0;

    // Vrais objectifs : CA ENCAISSÉ (commandes livrées uniquement) Aujourd'hui, 7j, 30j
    const now = Date.now();
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todayStartMs = todayStart.getTime();
    const allDeliveredOrders = data.orders.filter((o) => o.status === 'delivered');
    const todayRevenue = Math.round(
      allDeliveredOrders.filter((o) => parseTs(o.created_at) >= todayStartMs).reduce((s, o) => s + Number(o.total_amount || 0), 0)
    );
    const weekRevenue = Math.round(
      allDeliveredOrders.filter((o) => parseTs(o.created_at) >= now - 7 * 86400000).reduce((s, o) => s + Number(o.total_amount || 0), 0)
    );
    const monthRevenue = Math.round(
      allDeliveredOrders.filter((o) => parseTs(o.created_at) >= now - 30 * 86400000).reduce((s, o) => s + Number(o.total_amount || 0), 0)
    );

    return {
      revenue,
      prevRevenue,
      revenueDelta: pctDelta(revenue, prevRevenue),
      netProfit,
      profitDelta: pctDelta(netProfit, prevNetProfit),
      hasMissingPurchaseCosts,
      pendingAmount,
      inProgressCount: inProgressOrdersAll.length,
      ordersCount: deliveredOrders.length,
      ordersDelta: pctDelta(deliveredOrders.length, prevDeliveredOrders.length),
      avgBasket,
      avgBasketDelta: pctDelta(avgBasket, prevAvgBasket),
      periodImpressions,
      totalCatalogImpressions,
      impressionsDelta: pctDelta(periodImpressions, prevPeriodImpressions),
      catalogCtr,
      periodViews,
      totalCatalogViews,
      viewsDelta: pctDelta(periodViews, prevPeriodViews),
      uniqueVisitors,
      visitorsDelta: pctDelta(uniqueVisitors, prevUniqueVisitors),
      newFollowers,
      followersDelta: pctDelta(newFollowers, prevNewFollowers),
      conversionRate,
      conversionDelta: pctDelta(conversionRate, prevConversionRate),
      pendingCount,
      shippedCount,
      deliveredCount,
      cancelledCount,
      returnedCount,
      publishedProducts,
      outOfStockProducts,
      totalFavorites,
      unreadMessages: data.unreadMessages,
      avgRating,
      reviewsCount,
      returnRate,
      todayRevenue,
      weekRevenue,
      monthRevenue,
    };
  }, [data, windowInfo, productCostMap]);

  // Séries temporelles 100 % réelles (CA & marge uniquement sur commandes livrées ; commandes séparées Livrées vs En cours)
  const timeSeries = useMemo(() => {
    const { startMs, endMs, days, isHourly } = windowInfo;
    const buckets = isHourly ? 8 : days <= 7 ? days : days <= 31 ? 10 : 12;
    const stepMs = Math.max(1, (endMs - startMs) / buckets);

    return Array.from({ length: buckets }, (_, idx) => {
      const bStart = startMs + idx * stepMs;
      const bEnd = idx === buckets - 1 ? endMs + 1 : startMs + (idx + 1) * stepMs;
      const lbl = isHourly
        ? `${String(Math.floor((idx * 24) / buckets)).padStart(2, '0')}h`
        : new Date(bStart + stepMs / 2).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' });

      const bDelivered = data.orders.filter((o) => {
        const t = parseTs(o.created_at);
        return t >= bStart && t < bEnd && o.status === 'delivered';
      });
      const bInProgress = data.orders.filter((o) => {
        const t = parseTs(o.created_at);
        return (
          t >= bStart &&
          t < bEnd &&
          ['new', 'pending', 'to_confirm', 'confirmed', 'preparing', 'ready_to_ship', 'shipped', 'in_transit'].includes(o.status)
        );
      });
      const bInters = data.interactions.filter((i) => {
        const t = parseTs(i.created_at);
        return t >= bStart && t < bEnd && i.interaction_type === 'view';
      });

      const ventes = Math.round(bDelivered.reduce((s, o) => s + Number(o.total_amount || 0), 0));
      const couts = Math.round(
        bDelivered.reduce(
          (s, o) =>
            s +
            (productCostMap.get(o.product_id) || 0) * Math.max(1, Number(o.quantity || 1)) +
            Math.max(0, Number(o.commission_amount || 0)),
          0
        )
      );
      const marge = Math.round(ventes - couts);
      const vues = bInters.length;
      const visiteurs = new Set(bInters.map((i) => i.user_id).filter(Boolean)).size;
      const conversion = vues > 0 ? +((bDelivered.length / vues) * 100).toFixed(1) : 0;

      return {
        label: lbl,
        ventes,
        marge,
        commandes: bDelivered.length,
        en_cours: bInProgress.length,
        vues,
        visiteurs,
        conversion,
      };
    });
  }, [data.orders, data.interactions, windowInfo, productCostMap]);

  // Répartition 100 % réelle des commandes (par statut ou par mode de paiement)
  const orderDonutData = useMemo(() => {
    if (donutMode === 'status') {
      const enAttente = data.orders.filter((o) =>
        ['new', 'pending', 'to_confirm', 'confirmed', 'preparing', 'ready_to_ship'].includes(o.status)
      ).length;
      const enLivraison = data.orders.filter((o) => ['shipped', 'in_transit'].includes(o.status)).length;
      const livrees = data.orders.filter((o) => o.status === 'delivered').length;
      const annulees = data.orders.filter((o) => o.status === 'cancelled').length;
      const retours = data.orders.filter((o) => ['returned', 'refunded', 'dispute'].includes(o.status)).length;
      return [
        { name: 'À traiter', value: enAttente },
        { name: 'Livrées', value: livrees },
        { name: 'En livraison', value: enLivraison },
        { name: 'Retours / Litiges', value: retours },
        { name: 'Annulées', value: annulees },
      ].filter((x) => x.value > 0);
    }

    const byPay = new Map<string, number>();
    for (const o of data.orders) {
      if (['cancelled', 'refunded'].includes(o.status)) continue;
      const m = o.payment_method || 'Paiement à la livraison';
      byPay.set(m, (byPay.get(m) || 0) + 1);
    }
    return Array.from(byPay.entries())
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);
  }, [data.orders, donutMode]);

  const topViewed = useMemo(
    () =>
      [...data.products]
        .filter((p) => Number(p.views || 0) > 0)
        .sort((a, b) => b.views - a.views)
        .slice(0, 5)
        .map((p) => ({ name: p.title.slice(0, 18), vues: p.views, id: p.id })),
    [data.products]
  );

  const topSold = useMemo(
    () =>
      [...data.products]
        .filter((p) => Number(p.sales || 0) > 0)
        .sort((a, b) => b.sales - a.sales)
        .slice(0, 5)
        .map((p) => ({ name: p.title.slice(0, 18), ventes: p.sales, id: p.id })),
    [data.products]
  );

  // Alertes intelligentes 100 % réelles & actionnables
  const smartAlerts = useMemo(() => {
    const list: {
      id: string;
      severity: 'critical' | 'warning' | 'info';
      title: string;
      detail: string;
      cta: string;
      onAction: () => void;
    }[] = [];

    const outOfStockProd = data.products.find((p) => p.stock_qty <= 0);
    if (outOfStockProd) {
      list.push({
        id: 'oos',
        severity: 'critical',
        title: `Produit en rupture : ${outOfStockProd.title}`,
        detail: 'Ce produit ne peut plus être commandé tant que le stock reste à 0.',
        cta: 'Ajuster stock',
        onAction: () => onNavigate('inventory'),
      });
    }

    const lowStockProd = data.products.find((p) => p.stock_qty > 0 && p.stock_qty <= p.low_stock_threshold);
    if (lowStockProd) {
      list.push({
        id: 'low_stock',
        severity: 'warning',
        title: `Stock presque épuisé : ${lowStockProd.title}`,
        detail: `Il ne reste que ${lowStockProd.stock_qty} unité(s) (seuil d’alerte : ${lowStockProd.low_stock_threshold}).`,
        cta: 'Réapprovisionner',
        onAction: () => onNavigate('inventory'),
      });
    }

    const pendingOrder = data.orders.find((o) => ['new', 'pending', 'to_confirm'].includes(o.status));
    if (pendingOrder) {
      list.push({
        id: 'pending_order',
        severity: 'critical',
        title: `Commande à confirmer #${pendingOrder.order_ref}`,
        detail: `${pendingOrder.product_title} (${formatFcfa(pendingOrder.total_amount)}) attend votre confirmation.`,
        cta: 'Traiter',
        onAction: () => onNavigate('orders', 'pending'),
      });
    }

    if (data.unreadMessages > 0) {
      list.push({
        id: 'unread_msg',
        severity: 'warning',
        title: `${data.unreadMessages} message(s) client non lu(s)`,
        detail: 'Répondre rapidement sur ClipChat augmente fortement la confiance acheteur.',
        cta: 'Répondre',
        onAction: () => onNavigate('messages_crm'),
      });
    }

    const lateOrder = data.orders.find((o) => {
      if (!['confirmed', 'preparing', 'shipped'].includes(o.status)) return false;
      return Date.now() - parseTs(o.created_at) > 48 * 3600000;
    });
    if (lateOrder) {
      list.push({
        id: 'late_delivery',
        severity: 'warning',
        title: `Livraison en cours depuis +48h : #${lateOrder.order_ref}`,
        detail: 'Mettez à jour le suivi ou confirmez la livraison avec votre livreur.',
        cta: 'Suivre',
        onAction: () => onNavigate('shipping_returns'),
      });
    }

    const rejectedProd = data.products.find((p) => p.status === 'refused' || p.status === 'suspended');
    if (rejectedProd) {
      list.push({
        id: 'refused_prod',
        severity: 'critical',
        title: `Produit refusé ou suspendu : ${rejectedProd.title}`,
        detail: 'Vérifiez la fiche produit pour la corriger et la remettre en ligne.',
        cta: 'Corriger',
        onAction: () => onNavigate('products', 'refused'),
      });
    }

    const negReview = data.reviews.find((r) => r.rating <= 3 && !r.seller_reply);
    if (negReview) {
      list.push({
        id: 'neg_review',
        severity: 'critical',
        title: `Avis client (${negReview.rating}★) sans réponse`,
        detail: `${negReview.user_name} : « ${negReview.comment.slice(0, 75)} »`,
        cta: 'Répondre',
        onAction: () => onNavigate('reviews'),
      });
    }

    const lowConvProd = data.products.find((p) => p.views >= 30 && p.sales <= 1);
    if (lowConvProd) {
      list.push({
        id: 'low_conv',
        severity: 'info',
        title: `Beaucoup de vues, peu de ventes : ${lowConvProd.title}`,
        detail: `${lowConvProd.views} vues pour ${lowConvProd.sales} vente(s). Comparez son prix dans Statistiques.`,
        cta: 'Analyser fiche',
        onAction: () => onInspectProduct(lowConvProd.id),
      });
    }

    if (metrics.revenueDelta !== null && metrics.revenueDelta <= -20 && metrics.prevRevenue > 0) {
      list.push({
        id: 'sales_drop',
        severity: 'warning',
        title: `Baisse du chiffre d’affaires (${metrics.revenueDelta}%)`,
        detail: 'Votre CA recule par rapport à la période précédente. Envisagez un code promo ou une annonce.',
        cta: 'Voir statistiques',
        onAction: () => onNavigate('statistics'),
      });
    }

    return list;
  }, [data, metrics.revenueDelta, metrics.prevRevenue, onNavigate, onInspectProduct]);

  // Score santé boutique (100 % basé sur les données réelles)
  const healthScore = useMemo(() => {
    const catalogScore = data.products.length
      ? Math.round(data.products.reduce((s, p) => s + p.quality_score, 0) / data.products.length)
      : 0;
    const stockScore = data.products.length
      ? Math.round((data.products.filter((p) => p.stock_qty > 0).length / data.products.length) * 100)
      : 0;
    const satisfactionScore =
      metrics.avgRating !== null ? Math.min(100, Math.round((metrics.avgRating / 5) * 100)) : null;
    const deliveryScore =
      data.orders.length > 0 ? Math.max(0, Math.round(100 - metrics.returnRate * 3)) : null;
    const serviceScore =
      data.unreadMessages === 0 ? 100 : Math.max(40, 100 - data.unreadMessages * 10);

    const activeScores = [catalogScore, stockScore, serviceScore];
    if (satisfactionScore !== null) activeScores.push(satisfactionScore);
    if (deliveryScore !== null) activeScores.push(deliveryScore);
    const global = data.products.length > 0 ? Math.round(activeScores.reduce((a, b) => a + b, 0) / activeScores.length) : 0;

    return { global, catalogScore, stockScore, satisfactionScore, deliveryScore, serviceScore };
  }, [data.products, data.orders.length, data.unreadMessages, metrics.avgRating, metrics.returnRate]);

  type KpiCardItem = {
    label: string;
    value: string;
    delta?: number | null;
    subtext: string;
    icon: React.ReactNode;
    accent: string;
    onClick: () => void;
  };

  const kpiCards: KpiCardItem[] = [
    {
      label: "Chiffre d'affaires encaissé",
      value: formatFcfa(metrics.revenue),
      delta: metrics.revenueDelta,
      subtext:
        metrics.pendingAmount > 0
          ? `En attente : ${formatFcfa(metrics.pendingAmount)} (${metrics.inProgressCount} cmd)`
          : 'Commandes livrées uniquement',
      icon: <Wallet className="w-4 h-4" />,
      accent: 'text-orange-400 bg-orange-500/15',
      onClick: () => onNavigate('finances'),
    },
    {
      label: 'Bénéfice net estimé',
      value: formatFcfa(metrics.netProfit),
      delta: metrics.profitDelta,
      subtext: metrics.hasMissingPurchaseCosts
        ? 'Coûts d’achat non saisis'
        : 'Sur ventes livrées (0 % comm.)',
      icon: <TrendingUp className="w-4 h-4" />,
      accent: 'text-emerald-400 bg-emerald-500/15',
      onClick: () => onNavigate('finances'),
    },
    {
      label: 'Commandes livrées (période)',
      value: String(metrics.ordersCount),
      delta: metrics.ordersDelta,
      subtext: `${metrics.deliveredCount} livrée(s) au total`,
      icon: <CheckCircle2 className="w-4 h-4" />,
      accent: 'text-emerald-400 bg-emerald-500/15',
      onClick: () => onNavigate('orders', 'delivered'),
    },
    {
      label: 'Panier moyen (livrées)',
      value: formatFcfa(metrics.avgBasket),
      delta: metrics.avgBasketDelta,
      subtext: 'Sur commandes encaissées',
      icon: <Percent className="w-4 h-4" />,
      accent: 'text-violet-400 bg-violet-500/15',
      onClick: () => onNavigate('statistics'),
    },
    {
      label: 'Commandes à traiter',
      value: String(metrics.pendingCount),
      subtext:
        metrics.pendingAmount > 0
          ? `${formatFcfa(metrics.pendingAmount)} en attente`
          : 'En attente / préparation',
      icon: <Clock className="w-4 h-4" />,
      accent: 'text-amber-400 bg-amber-500/15',
      onClick: () => onNavigate('orders', 'pending'),
    },
    {
      label: 'En cours de livraison',
      value: String(metrics.shippedCount),
      subtext: 'Expédiées / en transit',
      icon: <Truck className="w-4 h-4" />,
      accent: 'text-sky-400 bg-sky-500/15',
      onClick: () => onNavigate('shipping_returns'),
    },
    {
      label: 'Produits publiés',
      value: String(metrics.publishedProducts),
      subtext: `${data.products.length} au catalogue total`,
      icon: <Package className="w-4 h-4" />,
      accent: 'text-orange-400 bg-orange-500/15',
      onClick: () => onNavigate('products'),
    },
    {
      label: 'Messages non lus',
      value: String(metrics.unreadMessages),
      subtext: 'Messagerie ClipChat',
      icon: <MessageSquare className="w-4 h-4" />,
      accent: 'text-amber-400 bg-amber-500/15',
      onClick: () => onNavigate('messages_crm'),
    },
    // Indicateurs étendus (impressions écran sans clic + visites fiches + visiteurs)
    {
      label: 'Impressions écran (sans clic)',
      value: (metrics.periodImpressions > 0 ? metrics.periodImpressions : metrics.totalCatalogImpressions).toLocaleString('fr-FR'),
      delta: metrics.impressionsDelta,
      subtext:
        metrics.catalogCtr > 0
          ? `Taux de clic (CTR) : ${metrics.catalogCtr}%`
          : 'Vues qualifiées ≥ 1 s dans le fil',
      icon: <Eye className="w-4 h-4" />,
      accent: 'text-sky-400 bg-sky-500/15',
      onClick: () => onNavigate('products'),
    },
    {
      label: 'Fiches ouvertes (clics)',
      value: (metrics.periodViews > 0 ? metrics.periodViews : metrics.totalCatalogViews).toLocaleString('fr-FR'),
      delta: metrics.viewsDelta,
      subtext: metrics.periodViews > 0 ? 'vs période préc.' : 'Total cumulé catalogue',
      icon: <Eye className="w-4 h-4" />,
      accent: 'text-indigo-400 bg-indigo-500/15',
      onClick: () => onNavigate('products'),
    },
    {
      label: 'Visiteurs uniques',
      value: metrics.uniqueVisitors.toLocaleString('fr-FR'),
      delta: metrics.visitorsDelta,
      subtext: 'vs période préc.',
      icon: <Users className="w-4 h-4" />,
      accent: 'text-sky-400 bg-sky-500/15',
      onClick: () => onNavigate('statistics'),
    },
    {
      label: 'Taux de conversion',
      value: `${metrics.conversionRate}%`,
      delta: metrics.conversionDelta,
      subtext: 'Commandes / vues',
      icon: <Percent className="w-4 h-4" />,
      accent: 'text-teal-400 bg-teal-500/15',
      onClick: () => onNavigate('statistics'),
    },
    {
      label: 'Nouveaux abonnés',
      value: `+${metrics.newFollowers}`,
      delta: metrics.followersDelta,
      subtext: `${data.followers.length} abonné(s) au total`,
      icon: <Users className="w-4 h-4" />,
      accent: 'text-emerald-400 bg-emerald-500/15',
      onClick: () => onNavigate('loyalty'),
    },
    {
      label: 'Produits en rupture',
      value: String(metrics.outOfStockProducts),
      subtext: metrics.outOfStockProducts > 0 ? 'Stock épuisé (0)' : 'Tous en stock',
      icon: <AlertTriangle className="w-4 h-4" />,
      accent: 'text-rose-400 bg-rose-500/15',
      onClick: () => onNavigate('inventory'),
    },
    {
      label: 'Favoris (cœurs)',
      value: String(metrics.totalFavorites),
      subtext: 'Enregistrements acheteurs',
      icon: <Heart className="w-4 h-4" />,
      accent: 'text-pink-400 bg-pink-500/15',
      onClick: () => onNavigate('loyalty'),
    },
    {
      label: 'Note moyenne boutique',
      value: metrics.avgRating !== null ? `${metrics.avgRating} / 5` : '—',
      subtext: metrics.reviewsCount > 0 ? `Sur ${metrics.reviewsCount} avis client(s)` : 'Aucun avis reçu',
      icon: <Star className="w-4 h-4" />,
      accent: 'text-yellow-400 bg-yellow-500/15',
      onClick: () => onNavigate('reviews'),
    },
    {
      label: 'Taux de retour',
      value: `${metrics.returnRate}%`,
      subtext: `${metrics.cancelledCount} annulée(s) • ${metrics.returnedCount} retour(s)`,
      icon: <RotateCcw className="w-4 h-4" />,
      accent: 'text-slate-400 bg-slate-500/15',
      onClick: () => onNavigate('shipping_returns'),
    },
  ];

  const isVisible = (id: string) => widgets.find((w) => w.id === id)?.visible !== false;

  const moveWidget = (idx: number, dir: -1 | 1) => {
    const next = [...widgets];
    const target = idx + dir;
    if (target < 0 || target >= next.length) return;
    [next[idx], next[target]] = [next[target], next[idx]];
    setWidgets(next);
  };

  const saveWidgets = async () => {
    try {
      await SellerCenterAPI.saveMetaSettings({ dashboardWidgets: widgets });
      notify('Disposition de votre tableau de bord enregistrée !');
      setCustomizeOpen(false);
    } catch (e: any) {
      notify(e.message || 'Erreur lors de la sauvegarde.');
    }
  };

  const saveGoals = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await SellerCenterAPI.saveMetaSettings({ salesGoals: goalForm });
      notify('Objectifs de ventes enregistrés !');
      setGoalsModalOpen(false);
      onRefresh();
    } catch (err: any) {
      notify(err.message || 'Erreur lors de la sauvegarde des objectifs.');
    }
  };

  const renderSection = (widgetId: string) => {
    if (!isVisible(widgetId)) return null;

    if (widgetId === 'kpis') {
      const visibleCards = showAllKpis ? kpiCards : kpiCards.slice(0, 8);
      return (
        <div key="kpis" className="space-y-3">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 sm:gap-3.5">
            {visibleCards.map((k, idx) => (
              <SellerCard
                key={idx}
                isDark={isDark}
                className="p-3 sm:p-4 hover:border-orange-500/45 cursor-pointer group"
              >
                <div onClick={k.onClick} className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-[10.5px] sm:text-xs font-semibold truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                      {k.label}
                    </span>
                    <span className={`w-7 h-7 sm:w-8 sm:h-8 rounded-xl flex items-center justify-center shrink-0 ${k.accent}`}>
                      {k.icon}
                    </span>
                  </div>
                  <div className="text-base sm:text-xl font-black tracking-tight truncate">{k.value}</div>
                  <div className="flex items-center gap-1 text-[10px] font-bold min-h-[14px]">
                    {typeof k.delta === 'number' ? (
                      <>
                        {k.delta >= 0 ? (
                          <span className="inline-flex items-center gap-0.5 text-emerald-400">
                            <TrendingUp className="w-3 h-3" />+{k.delta}%
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-0.5 text-rose-400">
                            <TrendingDown className="w-3 h-3" />{k.delta}%
                          </span>
                        )}
                        <span className={`truncate ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>{k.subtext}</span>
                      </>
                    ) : (
                      <span className={`truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>{k.subtext}</span>
                    )}
                  </div>
                </div>
              </SellerCard>
            ))}
          </div>
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => setShowAllKpis((v) => !v)}
              className={`px-3.5 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer transition ${
                isDark
                  ? 'bg-[#151a27] border-[#242c40] hover:border-orange-500/50 text-slate-300'
                  : 'bg-white border-slate-200 hover:border-orange-400 text-slate-700'
              }`}
            >
              {showAllKpis ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              <span>{showAllKpis ? 'Afficher les 8 indicateurs principaux' : `Afficher les ${kpiCards.length} indicateurs complets`}</span>
            </button>
          </div>
        </div>
      );
    }

    if (widgetId === 'charts_primary') {
      const tabs: { id: typeof activeChartTab; label: string }[] = [
        { id: 'revenue', label: "Chiffre d'affaires" },
        { id: 'orders', label: 'Commandes' },
        { id: 'profit', label: 'Ventes vs Marge' },
        { id: 'traffic', label: 'Vues & Visiteurs' },
        { id: 'conversion', label: 'Conversion (%)' },
      ];
      return (
        <div key="charts_primary" className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          <SellerCard isDark={isDark} className="xl:col-span-8 p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div>
                <h3 className="text-sm font-black">Évolution réelle de votre boutique</h3>
                <p className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  Données calculées en direct sur la période sélectionnée
                </p>
              </div>
              <div className="flex items-center gap-1 overflow-x-auto pb-1">
                {tabs.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveChartTab(t.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap cursor-pointer transition ${
                      activeChartTab === t.id
                        ? 'bg-orange-500 text-white shadow-sm shadow-orange-500/30'
                        : isDark
                        ? 'bg-[#1a1f2e] text-slate-400 hover:text-white'
                        : 'bg-slate-100 text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="h-[260px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                {activeChartTab === 'revenue' ? (
                  <AreaChart data={timeSeries}>
                    <defs>
                      <linearGradient id="dkdOrangeFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#f97316" stopOpacity={0.45} />
                        <stop offset="95%" stopColor="#f97316" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#1e2536' : '#e2e8f0'} />
                    <XAxis dataKey="label" tick={{ fill: '#94a3b8', fontSize: 11 }} />
                    <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: isDark ? '#0f131f' : '#fff',
                        borderColor: isDark ? '#252d40' : '#e2e8f0',
                        borderRadius: 12,
                        fontSize: 12,
                      }}
                    />
                    <Area type="monotone" dataKey="ventes" name="CA (FCFA)" stroke="#f97316" strokeWidth={2.5} fill="url(#dkdOrangeFill)" />
                  </AreaChart>
                ) : activeChartTab === 'orders' ? (
                  <BarChart data={timeSeries}>
                    <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#1e2536' : '#e2e8f0'} />
                    <XAxis dataKey="label" tick={{ fill: '#94a3b8', fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fill: '#94a3b8', fontSize: 11 }} />
                    <Tooltip contentStyle={{ backgroundColor: isDark ? '#0f131f' : '#fff', borderRadius: 12, fontSize: 12 }} />
                    <Bar dataKey="commandes" name="Commandes livrées" fill="#10b981" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="en_cours" name="En attente / livraison" fill="#f97316" radius={[6, 6, 0, 0]} />
                  </BarChart>
                ) : activeChartTab === 'profit' ? (
                  <AreaChart data={timeSeries}>
                    <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#1e2536' : '#e2e8f0'} />
                    <XAxis dataKey="label" tick={{ fill: '#94a3b8', fontSize: 11 }} />
                    <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} />
                    <Tooltip contentStyle={{ backgroundColor: isDark ? '#0f131f' : '#fff', borderRadius: 12, fontSize: 12 }} />
                    <Area type="monotone" dataKey="ventes" name="Ventes (FCFA)" stroke="#f97316" fill="#f97316" fillOpacity={0.22} />
                    <Area type="monotone" dataKey="marge" name="Marge brute (FCFA)" stroke="#10b981" fill="#10b981" fillOpacity={0.25} />
                  </AreaChart>
                ) : activeChartTab === 'traffic' ? (
                  <LineChart data={timeSeries}>
                    <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#1e2536' : '#e2e8f0'} />
                    <XAxis dataKey="label" tick={{ fill: '#94a3b8', fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fill: '#94a3b8', fontSize: 11 }} />
                    <Tooltip contentStyle={{ backgroundColor: isDark ? '#0f131f' : '#fff', borderRadius: 12, fontSize: 12 }} />
                    <Line type="monotone" dataKey="vues" name="Vues & clics" stroke="#f97316" strokeWidth={2.5} />
                    <Line type="monotone" dataKey="visiteurs" name="Visiteurs uniques" stroke="#38bdf8" strokeWidth={2.5} />
                  </LineChart>
                ) : (
                  <LineChart data={timeSeries}>
                    <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#1e2536' : '#e2e8f0'} />
                    <XAxis dataKey="label" tick={{ fill: '#94a3b8', fontSize: 11 }} />
                    <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} unit="%" />
                    <Tooltip contentStyle={{ backgroundColor: isDark ? '#0f131f' : '#fff', borderRadius: 12, fontSize: 12 }} />
                    <Line type="monotone" dataKey="conversion" name="Taux de conversion (%)" stroke="#a855f7" strokeWidth={2.5} />
                  </LineChart>
                )}
              </ResponsiveContainer>
            </div>
          </SellerCard>

          {/* Répartition 100 % réelle des commandes (Statuts ou Modes de paiement) */}
          <SellerCard isDark={isDark} className="xl:col-span-4 p-4 sm:p-5 flex flex-col justify-between gap-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-black">Répartition des commandes</h3>
                <p className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  {donutMode === 'status' ? 'Par statut actuel' : 'Par mode de paiement'}
                </p>
              </div>
              <div className={`flex rounded-lg p-0.5 text-[10px] font-bold ${isDark ? 'bg-white/5' : 'bg-slate-100'}`}>
                <button
                  type="button"
                  onClick={() => setDonutMode('status')}
                  className={`px-2 py-1 rounded-md cursor-pointer ${donutMode === 'status' ? 'bg-orange-500 text-white' : ''}`}
                >
                  Statuts
                </button>
                <button
                  type="button"
                  onClick={() => setDonutMode('payment')}
                  className={`px-2 py-1 rounded-md cursor-pointer ${donutMode === 'payment' ? 'bg-orange-500 text-white' : ''}`}
                >
                  Paiements
                </button>
              </div>
            </div>

            {orderDonutData.length === 0 ? (
              <div className="h-[190px] flex flex-col items-center justify-center text-center text-xs opacity-60 px-4">
                <ShoppingBag className="w-7 h-7 mb-2 opacity-50" />
                <span>Aucune commande enregistrée pour le moment.</span>
              </div>
            ) : (
              <>
                <div className="h-[185px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={orderDonutData} dataKey="value" nameKey="name" innerRadius={46} outerRadius={74} paddingAngle={3}>
                        {orderDonutData.map((_, idx) => (
                          <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip contentStyle={{ backgroundColor: isDark ? '#0f131f' : '#fff', borderRadius: 12, fontSize: 12 }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                  {orderDonutData.map((s, idx) => (
                    <div key={idx} className="flex items-center justify-between gap-1.5 truncate">
                      <span className="flex items-center gap-1.5 truncate">
                        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: PIE_COLORS[idx % PIE_COLORS.length] }} />
                        <span className="truncate opacity-80">{s.name}</span>
                      </span>
                      <strong className="shrink-0">{s.value}</strong>
                    </div>
                  ))}
                </div>
              </>
            )}
          </SellerCard>
        </div>
      );
    }

    if (widgetId === 'alerts') {
      return (
        <SellerCard key="alerts" isDark={isDark} className="p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="w-8 h-8 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center">
                <AlertTriangle className="w-4 h-4" />
              </span>
              <div>
                <h3 className="text-sm font-black">Attention requise — Alertes boutique</h3>
                <p className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  Points d’action prioritaires détectés sur vos stocks, commandes, messages et avis
                </p>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-full text-[11px] font-black bg-orange-500/15 text-orange-400 border border-orange-500/30">
              {smartAlerts.length} alerte{smartAlerts.length > 1 ? 's' : ''}
            </span>
          </div>

          {smartAlerts.length === 0 ? (
            <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-400 text-xs font-bold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Tout est au vert ! Aucune anomalie critique de stock, commande, message ou avis détectée.</span>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {smartAlerts.map((al) => (
                <div
                  key={al.id}
                  className={`p-3 rounded-xl border flex items-center justify-between gap-3 ${
                    al.severity === 'critical'
                      ? 'bg-rose-500/10 border-rose-500/30'
                      : al.severity === 'warning'
                      ? 'bg-amber-500/10 border-amber-500/30'
                      : 'bg-sky-500/10 border-sky-500/30'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold truncate">{al.title}</div>
                    <div className={`text-[11px] mt-0.5 line-clamp-2 ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                      {al.detail}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={al.onAction}
                    className="px-3 py-1.5 rounded-xl bg-orange-500 hover:bg-orange-400 text-white text-[11px] font-extrabold whitespace-nowrap shrink-0 flex items-center gap-1 cursor-pointer transition active:scale-95"
                  >
                    <span>{al.cta}</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </SellerCard>
      );
    }

    if (widgetId === 'charts_secondary') {
      return (
        <div key="charts_secondary" className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <SellerCard isDark={isDark} className="p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black">Produits les plus consultés</h3>
              <button type="button" onClick={() => onNavigate('products')} className="text-[11px] font-bold text-orange-400 hover:underline cursor-pointer">
                Voir tout
              </button>
            </div>
            {topViewed.length === 0 ? (
              <div className="h-[190px] flex items-center justify-center text-xs opacity-60">
                Aucune consultation produit enregistrée pour l’instant.
              </div>
            ) : (
              <div className="h-[200px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={topViewed} layout="vertical">
                    <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#1e2536' : '#e2e8f0'} />
                    <XAxis type="number" allowDecimals={false} tick={{ fill: '#94a3b8', fontSize: 11 }} />
                    <YAxis type="category" dataKey="name" width={115} tick={{ fill: '#94a3b8', fontSize: 10.5 }} />
                    <Tooltip contentStyle={{ backgroundColor: isDark ? '#0f131f' : '#fff', borderRadius: 12, fontSize: 12 }} />
                    <Bar dataKey="vues" name="Vues" fill="#38bdf8" radius={[0, 6, 6, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </SellerCard>

          <SellerCard isDark={isDark} className="p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black">Produits les plus vendus</h3>
              <button type="button" onClick={() => onNavigate('products')} className="text-[11px] font-bold text-orange-400 hover:underline cursor-pointer">
                Voir tout
              </button>
            </div>
            {topSold.length === 0 ? (
              <div className="h-[190px] flex items-center justify-center text-xs opacity-60">
                Aucune vente produit enregistrée pour l’instant.
              </div>
            ) : (
              <div className="h-[200px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={topSold} layout="vertical">
                    <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#1e2536' : '#e2e8f0'} />
                    <XAxis type="number" allowDecimals={false} tick={{ fill: '#94a3b8', fontSize: 11 }} />
                    <YAxis type="category" dataKey="name" width={115} tick={{ fill: '#94a3b8', fontSize: 10.5 }} />
                    <Tooltip contentStyle={{ backgroundColor: isDark ? '#0f131f' : '#fff', borderRadius: 12, fontSize: 12 }} />
                    <Bar dataKey="ventes" name="Ventes" fill="#f97316" radius={[0, 6, 6, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </SellerCard>
        </div>
      );
    }

    if (widgetId === 'growth_goals') {
      const goals = data.metaSettings.salesGoals || goalForm;
      const goalBars = [
        { label: "Aujourd'hui", current: metrics.todayRevenue, target: goals.dailyTarget || 25000 },
        { label: '7 derniers jours', current: metrics.weekRevenue, target: goals.weeklyTarget || 150000 },
        { label: '30 derniers jours', current: metrics.monthRevenue, target: goals.monthlyTarget || 600000 },
      ];
      return (
        <div key="growth_goals" className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Score santé boutique (100 % réel) */}
          <SellerCard isDark={isDark} className="lg:col-span-6 p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Award className="w-5 h-5 text-orange-400" />
                <div>
                  <h3 className="text-sm font-black">Score santé boutique</h3>
                  <p className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    Calculé en temps réel sur votre catalogue, vos stocks, vos avis et votre réactivité
                  </p>
                </div>
              </div>
              <div className="text-2xl font-black text-orange-400">{healthScore.global}/100</div>
            </div>
            <div className="space-y-2.5">
              {[
                { label: 'Qualité moyenne des fiches', val: healthScore.catalogScore, emptyText: '' },
                { label: 'Disponibilité du stock', val: healthScore.stockScore, emptyText: '' },
                { label: 'Satisfaction clients (avis)', val: healthScore.satisfactionScore, emptyText: 'Aucun avis' },
                { label: 'Fiabilité livraisons (sans retour)', val: healthScore.deliveryScore, emptyText: 'Aucune commande' },
                { label: 'Réactivité messagerie ClipChat', val: healthScore.serviceScore, emptyText: '' },
              ].map((p, i) => (
                <div key={i} className="space-y-1">
                  <div className="flex justify-between text-[11px] font-bold">
                    <span>{p.label}</span>
                    <span className={p.val === null ? 'opacity-55' : 'text-orange-400'}>
                      {p.val === null ? p.emptyText : `${p.val}%`}
                    </span>
                  </div>
                  <div className={`h-2 rounded-full overflow-hidden ${isDark ? 'bg-[#1b2131]' : 'bg-slate-200'}`}>
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-orange-500 to-amber-400 transition-all"
                      style={{ width: `${p.val ?? 0}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </SellerCard>

          {/* Objectifs de ventes réels (Aujourd'hui / 7j / 30j) */}
          <SellerCard isDark={isDark} className="lg:col-span-6 p-4 sm:p-5 flex flex-col justify-between space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Target className="w-5 h-5 text-emerald-400" />
                <div>
                  <h3 className="text-sm font-black">Objectifs de ventes</h3>
                  <p className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    Progression réelle du chiffre d’affaires (aujourd’hui, 7 jours et 30 jours)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setGoalsModalOpen(true)}
                className="px-2.5 py-1.5 rounded-xl bg-orange-500/15 hover:bg-orange-500/25 text-orange-400 text-[11px] font-bold cursor-pointer"
              >
                Définir
              </button>
            </div>
            <div className="space-y-3">
              {goalBars.map((g, idx) => {
                const pct = Math.min(100, Math.round((g.current / Math.max(1, g.target)) * 100));
                return (
                  <div key={idx} className="space-y-1.5">
                    <div className="flex justify-between text-xs font-bold gap-2">
                      <span>{g.label}</span>
                      <span className="font-mono text-emerald-400 text-[11px]">
                        {formatFcfa(g.current)} / {formatFcfa(g.target)} ({pct}%)
                      </span>
                    </div>
                    <div className={`h-2.5 rounded-full overflow-hidden ${isDark ? 'bg-[#1b2131]' : 'bg-slate-200'}`}>
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-400 transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </SellerCard>
        </div>
      );
    }

    return null;
  };

  return (
    <div className="space-y-4 sm:space-y-5 animate-fadeIn">
      {/* Barre d'actions rapides Overview */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <h2 className="text-base sm:text-xl font-black tracking-tight">
            Bonjour, {data.shopProfile?.shop_name || 'Ma Boutique'} 👋
          </h2>
          <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Vue d’ensemble en temps réel de votre boutique (0 % commission StudyCloud)
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={onOpenPublisher}
            className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 hover:brightness-110 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-md shadow-orange-500/25 cursor-pointer transition active:scale-95"
          >
            <Plus className="w-4 h-4" />
            <span>Publier un produit</span>
          </button>
          <button
            type="button"
            onClick={() => setCustomizeOpen(true)}
            className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer transition ${
              isDark
                ? 'bg-[#141824] border-[#242c40] text-slate-300 hover:border-orange-500/40'
                : 'bg-white border-slate-200 text-slate-700 hover:border-orange-400'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Personnaliser</span>
          </button>
        </div>
      </div>

      {/* Rendu ordonné des widgets configurés par le vendeur */}
      {widgets.map((w) => renderSection(w.id))}

      {/* Modale Personnaliser mon tableau de bord */}
      <SellerModal
        open={customizeOpen}
        onClose={() => setCustomizeOpen(false)}
        title="Personnaliser mon tableau de bord"
        subtitle="Déplacez, masquez ou réorganisez vos blocs selon vos priorités"
        isDark={isDark}
        maxWidthClass="max-w-lg"
      >
        <div className="space-y-2.5">
          {widgets.map((w, idx) => (
            <div
              key={w.id}
              className={`p-3 rounded-xl border flex items-center justify-between gap-2 ${
                isDark ? 'bg-[#151a27] border-[#252e42]' : 'bg-slate-50 border-slate-200'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() =>
                    setWidgets((prev) =>
                      prev.map((item) => (item.id === w.id ? { ...item, visible: !item.visible } : item))
                    )
                  }
                  className={`p-1.5 rounded-lg cursor-pointer ${
                    w.visible ? 'bg-emerald-500/20 text-emerald-400' : 'bg-slate-500/20 text-slate-400'
                  }`}
                >
                  {w.visible ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                </button>
                <span className="text-xs font-bold truncate">{w.label}</span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => moveWidget(idx, -1)}
                  className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 disabled:opacity-30 cursor-pointer"
                >
                  <ChevronUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={idx === widgets.length - 1}
                  onClick={() => moveWidget(idx, 1)}
                  className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 disabled:opacity-30 cursor-pointer"
                >
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
          <div className="pt-3 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setWidgets(DEFAULT_WIDGETS)}
              className="px-3.5 py-2 rounded-xl border border-slate-500/30 text-xs font-bold cursor-pointer"
            >
              Réinitialiser
            </button>
            <button
              type="button"
              onClick={saveWidgets}
              className="px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-white text-xs font-extrabold cursor-pointer"
            >
              Enregistrer la disposition
            </button>
          </div>
        </div>
      </SellerModal>

      {/* Modale Objectifs de ventes */}
      <SellerModal
        open={goalsModalOpen}
        onClose={() => setGoalsModalOpen(false)}
        title="Définir mes objectifs de ventes"
        subtitle="Fixez vos paliers en FCFA pour suivre votre progression réelle"
        isDark={isDark}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={saveGoals} className="space-y-3.5">
          <div>
            <label className="block text-xs font-bold mb-1">Objectif quotidien (FCFA)</label>
            <input
              type="number"
              min={1000}
              value={goalForm.dailyTarget}
              onChange={(e) => setGoalForm({ ...goalForm, dailyTarget: Number(e.target.value) })}
              className={sellerInputClass(isDark)}
            />
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">Objectif 7 jours (FCFA)</label>
            <input
              type="number"
              min={5000}
              value={goalForm.weeklyTarget}
              onChange={(e) => setGoalForm({ ...goalForm, weeklyTarget: Number(e.target.value) })}
              className={sellerInputClass(isDark)}
            />
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">Objectif 30 jours (FCFA)</label>
            <input
              type="number"
              min={10000}
              value={goalForm.monthlyTarget}
              onChange={(e) => setGoalForm({ ...goalForm, monthlyTarget: Number(e.target.value) })}
              className={sellerInputClass(isDark)}
            />
          </div>
          <div className="pt-2 flex justify-end">
            <button type="submit" className="px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-white text-xs font-extrabold cursor-pointer">
              Enregistrer mes objectifs
            </button>
          </div>
        </form>
      </SellerModal>
    </div>
  );
};
