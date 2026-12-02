/**
 * Finances & Comptabilité Autonome de la Boutique
 * - 0 % de commission StudyCloud, zéro retrait plateforme : le vendeur encaisse directement ses clients
 * - Suivi 100 % réel : CA encaissé, Commandes en cours, Coûts produits, Dépenses boutique & Bénéfice net estimé
 * - Graphiques basés uniquement sur les vraies dates des commandes & écritures (zéro courbe inventée)
 * - Journal comptable complet (ventes livrées + dépenses/recettes manuelles) + Relevé PDF & Export Excel
 * - Comptes Mobile Money / Bancaires de la boutique (édition réservée au propriétaire)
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
  Wallet,
  CreditCard,
  Download,
  FileText,
  Clock,
  CheckCircle2,
  Plus,
  ShieldCheck,
  TrendingUp,
  TrendingDown,
  Trash2,
  Copy,
  Star,
  Loader2,
  Receipt,
  Lock,
} from 'lucide-react';
import { SellerCard, SellerModal, sellerInputClass } from './SellerUiPrimitives';
import type { SellerBootstrapData } from './types';
import {
  SellerCenterAPI,
  exportRowsToExcel,
  formatFcfa,
  generateSellerPdfDocument,
} from '../../services/sellerCenterApi';

interface Props {
  data: SellerBootstrapData;
  isDark: boolean;
  onRefresh: () => void;
  notify: (msg: string) => void;
}

const EXPENSE_CATEGORIES = [
  'Achat de stock / marchandises',
  'Frais de livraison / coursier',
  'Emballages & colis',
  'Transport & déplacements',
  'Loyer / électricité / boutique',
  'Communication & marketing',
  'Autre dépense boutique',
];

const INCOME_CATEGORIES = [
  'Vente directe en boutique physique',
  'Vente sur WhatsApp / hors application',
  'Acompte client reçu',
  'Autre recette boutique',
];

export const FinancesWalletView: React.FC<Props> = ({ data, isDark, onRefresh, notify }) => {
  const [subTab, setSubTab] = useState<'overview' | 'ledger' | 'accounts'>('overview');
  const [ledgerFilter, setLedgerFilter] = useState<'all' | 'sale' | 'manual_income' | 'expense'>('all');

  // Modale Dépense / Recette manuelle
  const [entryModal, setEntryModal] = useState(false);
  const [entryKind, setEntryKind] = useState<'expense' | 'manual_income'>('expense');
  const [entryCategory, setEntryCategory] = useState(EXPENSE_CATEGORIES[0]);
  const [entryAmount, setEntryAmount] = useState('');
  const [entryNote, setEntryNote] = useState('');
  const [savingEntry, setSavingEntry] = useState(false);

  // Modale Compte de paiement boutique (Propriétaire uniquement)
  const [methodModal, setMethodModal] = useState(false);
  const [pmProvider, setPmProvider] = useState('Wave');
  const [pmLabel, setPmLabel] = useState('Compte Mobile Money principal');
  const [pmNumber, setPmNumber] = useState(data.shopProfile?.shop_phone || '');
  const [savingMethod, setSavingMethod] = useState(false);

  const isCollaborator = Boolean(data.accessContext?.isCollaborator);
  const w = data.wallet;
  const shopName = data.shopProfile?.shop_name || 'Ma Boutique';

  const deliveredRevenue = Number(w.deliveredRevenue ?? 0);
  const manualIncome = Number(w.manualIncome ?? 0);
  const manualExpenses = Number(w.manualExpenses ?? 0);
  const productCostOfGoods = Number(w.productCostOfGoods ?? 0);
  const shippingFeesCollected = Number(w.shippingFeesCollected ?? 0);
  const totalCashIn = deliveredRevenue + manualIncome;
  const estimatedNetProfit =
    w.estimatedNetProfit !== undefined
      ? Number(w.estimatedNetProfit)
      : Math.round(totalCashIn - productCostOfGoods - manualExpenses - Number(w.totalCommission || 0) - Number(w.totalAdSpend || 0));

  const hasAnyCostPrice = useMemo(
    () => data.products.some((p) => Number(p.cost_price || 0) > 0),
    [data.products]
  );

  // Vraie courbe chronologique construite uniquement à partir des dates réelles des commandes livrées & écritures
  const realFlowChart = useMemo(() => {
    const byDay = new Map<string, { sortKey: string; label: string; encaissements: number; depenses: number }>();

    const touchDay = (rawDate?: string) => {
      const dt = rawDate ? new Date(rawDate) : null;
      if (!dt || isNaN(dt.getTime())) return null;
      const sortKey = dt.toISOString().slice(0, 10);
      const label = dt.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' });
      if (!byDay.has(sortKey)) {
        byDay.set(sortKey, { sortKey, label, encaissements: 0, depenses: 0 });
      }
      return byDay.get(sortKey)!;
    };

    for (const o of data.orders) {
      if (o.status !== 'delivered') continue;
      const bucket = touchDay(o.updated_at || o.created_at);
      if (bucket) bucket.encaissements += Number(o.total_amount || 0);
    }

    for (const t of w.transactions || []) {
      const bucket = touchDay(t.created_at);
      if (!bucket) continue;
      if (t.tx_type === 'manual_income') {
        bucket.encaissements += Math.max(0, Number(t.net_amount || 0));
      } else if (t.tx_type === 'expense') {
        bucket.depenses += Math.abs(Number(t.net_amount || t.amount || 0));
      }
    }

    return Array.from(byDay.values())
      .sort((a, b) => a.sortKey.localeCompare(b.sortKey))
      .slice(-14);
  }, [data.orders, w.transactions]);

  // Répartition réelle des paiements par mode (sur commandes livrées)
  const paymentBreakdown = useMemo(() => {
    if (Array.isArray(w.byPaymentMethod) && w.byPaymentMethod.length > 0) {
      return w.byPaymentMethod;
    }
    const map: Record<string, { method: string; count: number; total: number }> = {};
    for (const o of data.orders) {
      if (o.status !== 'delivered') continue;
      const m = String(o.payment_method || 'Paiement à la livraison');
      if (!map[m]) map[m] = { method: m, count: 0, total: 0 };
      map[m].count += 1;
      map[m].total += Number(o.total_amount || 0);
    }
    return Object.values(map).sort((a, b) => b.total - a.total);
  }, [w.byPaymentMethod, data.orders]);

  // Journal unifié (ventes livrées + recettes/dépenses manuelles)
  const filteredTransactions = useMemo(() => {
    const list = (w.transactions || []).filter((t) => t.tx_type !== 'withdrawal');
    if (ledgerFilter === 'all') return list;
    return list.filter((t) => t.tx_type === ledgerFilter);
  }, [w.transactions, ledgerFilter]);

  const handleSaveEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Math.round(Number(entryAmount) || 0);
    if (amt <= 0) {
      notify('Veuillez saisir un montant supérieur à 0 FCFA.');
      return;
    }
    setSavingEntry(true);
    try {
      const res = await SellerCenterAPI.addWalletEntry({
        kind: entryKind,
        amount: amt,
        category: entryCategory,
        note: entryNote.trim(),
      });
      setEntryModal(false);
      setEntryAmount('');
      setEntryNote('');
      notify(
        entryKind === 'expense'
          ? `Dépense ${res.reference} (-${formatFcfa(amt)}) enregistrée !`
          : `Recette ${res.reference} (+${formatFcfa(amt)}) enregistrée !`
      );
      onRefresh();
    } catch (err: any) {
      notify(err?.message || "Impossible d'enregistrer l'écriture.");
    } finally {
      setSavingEntry(false);
    }
  };

  const handleDeleteEntry = async (id: string) => {
    try {
      await SellerCenterAPI.deleteWalletEntry(id);
      notify('Écriture supprimée.');
      onRefresh();
    } catch (err: any) {
      notify(err?.message || 'Impossible de supprimer cette écriture.');
    }
  };

  const handleSaveMethod = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pmNumber.trim() || pmNumber.trim().length < 6) {
      notify('Veuillez saisir un numéro de compte ou téléphone valide.');
      return;
    }
    setSavingMethod(true);
    try {
      await SellerCenterAPI.savePayoutMethod({
        provider: pmProvider,
        account_label: pmLabel.trim() || `Compte ${pmProvider}`,
        account_number: pmNumber.trim(),
        is_default: w.payoutMethods.length === 0 ? 1 : 0,
      });
      setMethodModal(false);
      setPmLabel('Compte Mobile Money');
      notify('Compte de paiement enregistré !');
      onRefresh();
    } catch (err: any) {
      notify(err?.message || "Impossible d'enregistrer ce compte.");
    } finally {
      setSavingMethod(false);
    }
  };

  const handleSetDefaultMethod = async (id: string) => {
    try {
      await SellerCenterAPI.setDefaultPayoutMethod(id);
      notify('Compte principal mis à jour.');
      onRefresh();
    } catch (err: any) {
      notify(err?.message || 'Action non autorisée.');
    }
  };

  const handleDeleteMethod = async (id: string) => {
    try {
      await SellerCenterAPI.deletePayoutMethod(id);
      notify('Compte supprimé.');
      onRefresh();
    } catch (err: any) {
      notify(err?.message || 'Action non autorisée.');
    }
  };

  const downloadStatementPdf = () => {
    generateSellerPdfDocument({
      title: 'Bilan Financier de la Boutique',
      subtitle: `Comptabilite autonome — Commission StudyCloud : 0 % (${new Date().toLocaleDateString('fr-FR')})`,
      shopName,
      reference: `BIL-${Date.now().toString().slice(-6)}`,
      lines: [
        { label: 'Chiffre affaires encaisse (livrees)', value: formatFcfa(deliveredRevenue) },
        { label: 'Recettes manuelles boutique', value: formatFcfa(manualIncome) },
        { label: 'Commandes en cours (non livrees)', value: formatFcfa(w.pendingBalance) },
        { label: 'Cout achat marchandises vendues', value: formatFcfa(productCostOfGoods) },
        { label: 'Depenses boutique enregistrees', value: formatFcfa(manualExpenses) },
        { label: 'Frais de livraison enregistres', value: formatFcfa(shippingFeesCollected) },
        { label: 'Commission StudyCloud', value: '0 FCFA (0 %)' },
        { label: 'Benefice net estime', value: formatFcfa(estimatedNetProfit) },
      ],
      tableHeaders: ['Date', 'Reference', 'Libelle', 'Montant', 'Type'],
      tableRows: filteredTransactions.slice(0, 40).map((t) => [
        new Date(t.created_at).toLocaleDateString('fr-FR'),
        t.reference,
        t.origin,
        `${t.net_amount >= 0 ? '+' : ''}${formatFcfa(t.net_amount)}`,
        t.tx_type === 'expense' ? 'Depense' : t.tx_type === 'manual_income' ? 'Recette' : 'Vente',
      ]),
      filename: `bilan_financier_${shopName.replace(/[^a-z0-9]/gi, '_').toLowerCase()}.pdf`,
    });
    notify('Bilan financier PDF téléchargé !');
  };

  return (
    <div className="space-y-4 animate-fadeIn">
      {/* En-tête */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <h2 className="text-base sm:text-lg font-black">Finances & Comptabilité Boutique</h2>
          <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Suivi autonome de vos ventes encaissées, coûts, dépenses et bénéfice net — 0 % de commission sur vos ventes
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => {
              setEntryKind('expense');
              setEntryCategory(EXPENSE_CATEGORIES[0]);
              setEntryAmount('');
              setEntryNote('');
              setEntryModal(true);
            }}
            className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-md shadow-orange-500/25 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Dépense / Recette</span>
          </button>
          {!isCollaborator && (
            <button
              type="button"
              onClick={() => setMethodModal(true)}
              className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                isDark ? 'bg-[#161b29] border-[#252e44]' : 'bg-white border-slate-200'
              }`}
            >
              <CreditCard className="w-3.5 h-3.5 text-orange-400" />
              <span>Mes comptes</span>
            </button>
          )}
          <button
            type="button"
            onClick={downloadStatementPdf}
            className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
              isDark ? 'bg-[#161b29] border-[#252e44]' : 'bg-white border-slate-200'
            }`}
          >
            <FileText className="w-3.5 h-3.5 text-sky-400" />
            <span>Bilan PDF</span>
          </button>
        </div>
      </div>

      {/* 4 KPIs Financiers 100 % réels */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <SellerCard isDark={isDark} className="p-4 border-emerald-500/40 bg-gradient-to-br from-emerald-500/10 to-transparent">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-emerald-400">Chiffre d’affaires encaissé</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-2xl font-black mt-1.5">{formatFcfa(totalCashIn)}</div>
          <div className="text-[10.5px] opacity-70 mt-1">
            Commandes livrées : {formatFcfa(deliveredRevenue)}
            {manualIncome > 0 ? ` • Direct : +${formatFcfa(manualIncome)}` : ''}
          </div>
        </SellerCard>

        <SellerCard
          isDark={isDark}
          className={`p-4 ${
            estimatedNetProfit >= 0
              ? 'border-orange-500/40 bg-gradient-to-br from-orange-500/10 to-transparent'
              : 'border-rose-500/40 bg-gradient-to-br from-rose-500/10 to-transparent'
          }`}
        >
          <div className="flex items-center justify-between text-xs">
            <span className={`font-bold ${estimatedNetProfit >= 0 ? 'text-orange-400' : 'text-rose-400'}`}>
              Bénéfice net estimé
            </span>
            {estimatedNetProfit >= 0 ? (
              <TrendingUp className="w-4 h-4 text-orange-400" />
            ) : (
              <TrendingDown className="w-4 h-4 text-rose-400" />
            )}
          </div>
          <div className="text-2xl font-black mt-1.5">{formatFcfa(estimatedNetProfit)}</div>
          <div className="text-[10.5px] opacity-70 mt-1">
            {hasAnyCostPrice
              ? `Coût produits : ${formatFcfa(productCostOfGoods)} • Comm. : 0 %`
              : 'Ajoutez le prix d’achat sur vos produits pour une marge exacte'}
          </div>
        </SellerCard>

        <SellerCard isDark={isDark} className="p-4 border-amber-500/35">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-amber-400">Commandes en cours</span>
            <Clock className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-2xl font-black mt-1.5">{formatFcfa(w.pendingBalance)}</div>
          <div className="text-[10.5px] opacity-70 mt-1">À encaisser dès confirmation de livraison</div>
        </SellerCard>

        <SellerCard isDark={isDark} className="p-4 border-rose-500/30">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-rose-400">Dépenses & Remboursements</span>
            <Wallet className="w-4 h-4 text-rose-400" />
          </div>
          <div className="text-2xl font-black mt-1.5">{formatFcfa(manualExpenses + Number(w.totalRefunds || 0))}</div>
          <div className="text-[10.5px] opacity-70 mt-1">
            Dépenses saisies : {formatFcfa(manualExpenses)} • Remb. : {formatFcfa(w.totalRefunds)}
          </div>
        </SellerCard>
      </div>

      {/* 3 Sous-onglets clairs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {[
          { id: 'overview', label: 'Vue comptable & Graphiques' },
          { id: 'ledger', label: `Journal des écritures (${filteredTransactions.length})` },
          { id: 'accounts', label: `Comptes de paiement (${w.payoutMethods.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id as any)}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer ${
              subTab === t.id
                ? 'bg-orange-500 text-white'
                : isDark
                ? 'bg-[#161b29] text-slate-400 hover:text-white'
                : 'bg-white border border-slate-200 text-slate-600'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* ONGLET 1 : VUE COMPTABLE & VRAIE COURBE */}
      {subTab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <SellerCard isDark={isDark} className="lg:col-span-7 p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-black">Évolution réelle : Encaissements vs Dépenses</h3>
              <span className="text-[10.5px] opacity-60">Données réelles par date</span>
            </div>
            {realFlowChart.length === 0 ? (
              <div className="h-[220px] flex flex-col items-center justify-center text-center text-xs opacity-65 px-4 gap-1.5">
                <Receipt className="w-6 h-6 text-orange-400 opacity-70" />
                <div className="font-bold">Aucune vente livrée ni écriture sur la période</div>
                <div className="text-[11px] opacity-80">
                  Dès qu’une commande est marquée livrée ou qu’une dépense est saisie, la courbe réelle se trace automatiquement ici.
                </div>
              </div>
            ) : (
              <div className="h-[230px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={realFlowChart}>
                    <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#1e2536' : '#e2e8f0'} />
                    <XAxis dataKey="label" tick={{ fill: '#94a3b8', fontSize: 11 }} />
                    <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} />
                    <Tooltip
                      formatter={(val: any) => formatFcfa(Number(val || 0))}
                      contentStyle={{ backgroundColor: isDark ? '#0f131f' : '#fff', borderRadius: 12, fontSize: 12 }}
                    />
                    <Area type="monotone" dataKey="encaissements" name="Encaissements" stroke="#10b981" fill="#10b981" fillOpacity={0.22} />
                    <Area type="monotone" dataKey="depenses" name="Dépenses" stroke="#f43f5e" fill="#f43f5e" fillOpacity={0.18} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </SellerCard>

          <SellerCard isDark={isDark} className="lg:col-span-5 p-4 space-y-3 text-xs">
            <h3 className="font-black">Encaissements par mode de paiement</h3>
            {paymentBreakdown.length === 0 ? (
              <div className="text-[11.5px] opacity-65 py-4 text-center">
                Les montants par mode de paiement apparaîtront dès votre première commande livrée.
              </div>
            ) : (
              <div className="space-y-2">
                {paymentBreakdown.map((item) => {
                  const pct = deliveredRevenue > 0 ? Math.round((item.total / deliveredRevenue) * 100) : 0;
                  return (
                    <div key={item.method} className={`p-2.5 rounded-xl border ${isDark ? 'bg-white/5 border-white/10' : 'bg-slate-50 border-slate-200'}`}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold truncate">{item.method}</span>
                        <span className="font-mono font-black text-emerald-400 shrink-0">{formatFcfa(item.total)}</span>
                      </div>
                      <div className="flex items-center justify-between text-[10.5px] opacity-65 mt-1">
                        <span>{item.count} commande(s) livrée(s)</span>
                        <span>{pct}%</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className={`pt-2.5 border-t space-y-1.5 ${isDark ? 'border-white/10' : 'border-slate-200'}`}>
              <div className="flex justify-between">
                <span className="opacity-65">Coût d’achat des articles vendus</span>
                <span className="font-bold">{formatFcfa(productCostOfGoods)}</span>
              </div>
              <div className="flex justify-between">
                <span className="opacity-65">Frais de livraison enregistrés</span>
                <span className="font-bold">{formatFcfa(shippingFeesCollected)}</span>
              </div>
              <div className="flex justify-between">
                <span className="opacity-65">Commission StudyCloud</span>
                <span className="font-black text-emerald-400">0 FCFA (0 %)</span>
              </div>
            </div>
          </SellerCard>
        </div>
      )}

      {/* ONGLET 2 : JOURNAL DES ÉCRITURES */}
      {subTab === 'ledger' && (
        <SellerCard isDark={isDark} className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 flex-wrap">
              {(
                [
                  { id: 'all', label: 'Tout' },
                  { id: 'sale', label: 'Ventes livrées' },
                  { id: 'manual_income', label: 'Recettes directes' },
                  { id: 'expense', label: 'Dépenses' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setLedgerFilter(f.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                    ledgerFilter === f.id
                      ? 'bg-orange-500 text-white'
                      : isDark
                      ? 'bg-white/5 text-slate-300'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() =>
                exportRowsToExcel(
                  filteredTransactions.map((t) => ({
                    Date: new Date(t.created_at).toLocaleString('fr-FR'),
                    Référence: t.reference,
                    Type: t.tx_type === 'expense' ? 'Dépense' : t.tx_type === 'manual_income' ? 'Recette directe' : 'Vente livrée',
                    Libellé: t.origin,
                    Montant: t.net_amount,
                    Note: t.note,
                  })),
                  'journal_financier_boutique.xlsx',
                  'Journal'
                )
              }
              className="text-xs font-bold text-orange-400 flex items-center gap-1 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Export Excel
            </button>
          </div>

          {filteredTransactions.length === 0 ? (
            <div className="text-xs opacity-60 py-8 text-center">
              Aucune écriture enregistrée dans ce filtre. Les commandes livrées s’ajoutent automatiquement et vous pouvez saisir vos dépenses ou ventes physiques via « + Dépense / Recette ».
            </div>
          ) : (
            <div className="space-y-2">
              {filteredTransactions.map((t) => {
                const isManual = t.tx_type === 'expense' || t.tx_type === 'manual_income';
                const isPositive = Number(t.net_amount || 0) >= 0;
                return (
                  <div
                    key={t.id}
                    className={`p-3 rounded-xl border flex items-center justify-between gap-2 text-xs ${
                      isDark ? 'bg-white/[0.03] border-white/10' : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-bold truncate flex items-center gap-1.5 flex-wrap">
                        <span>{t.origin}</span>
                        <span className="font-mono text-[10px] text-orange-400">({t.reference})</span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold ${
                            t.tx_type === 'expense'
                              ? 'bg-rose-500/15 text-rose-400'
                              : t.tx_type === 'manual_income'
                              ? 'bg-sky-500/15 text-sky-400'
                              : 'bg-emerald-500/15 text-emerald-400'
                          }`}
                        >
                          {t.tx_type === 'expense' ? 'Dépense' : t.tx_type === 'manual_income' ? 'Recette directe' : 'Vente livrée'}
                        </span>
                      </div>
                      <div className="text-[10.5px] opacity-65 mt-0.5">
                        {t.note ? `${t.note} • ` : ''}
                        {new Date(t.created_at).toLocaleString('fr-FR')}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <div className={`font-mono font-black ${isPositive ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {isPositive ? '+' : ''}
                        {formatFcfa(t.net_amount)}
                      </div>
                      {isManual && (
                        <button
                          type="button"
                          onClick={() => handleDeleteEntry(t.id)}
                          title="Supprimer cette écriture manuelle"
                          className="p-1.5 rounded-lg hover:bg-rose-500/15 text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </SellerCard>
      )}

      {/* ONGLET 3 : COMPTES DE PAIEMENT BOUTIQUE & TRANSPARENCE 0 % */}
      {subTab === 'accounts' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <SellerCard isDark={isDark} className="lg:col-span-7 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-black">Vos numéros & comptes de réception clients</h3>
                <p className="text-[11px] opacity-65">
                  Affichés automatiquement aux acheteurs choisissant « Mobile Money » à la commande et imprimés sur vos factures PDF
                </p>
              </div>
              {!isCollaborator ? (
                <button
                  type="button"
                  onClick={() => setMethodModal(true)}
                  className="px-3 py-1.5 rounded-xl bg-orange-500 text-white text-xs font-extrabold flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" /> Ajouter
                </button>
              ) : (
                <span className="inline-flex items-center gap-1 text-[10.5px] opacity-65 font-bold shrink-0">
                  <Lock className="w-3 h-3" /> Propriétaire uniquement
                </span>
              )}
            </div>

            {w.payoutMethods.length === 0 ? (
              <div className="text-xs opacity-60 py-6 text-center">
                Aucun compte enregistré. Ajoutez votre numéro Wave, Orange Money, MTN MoMo ou Moov Money.
              </div>
            ) : (
              <div className="space-y-2">
                {w.payoutMethods.map((pm) => (
                  <div
                    key={pm.id}
                    className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs ${
                      isDark ? 'bg-white/[0.03] border-white/10' : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-black flex items-center gap-1.5">
                        <span>{pm.provider} — {pm.account_label}</span>
                        {pm.is_default === 1 && (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 text-[9.5px] font-black">
                            Principal
                          </span>
                        )}
                      </div>
                      <div className="font-mono opacity-80 mt-0.5">{pm.account_number}</div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(`${pm.provider} : ${pm.account_number}`);
                          notify(`Numéro ${pm.provider} copié !`);
                        }}
                        className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[10.5px] font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Copy className="w-3 h-3" /> Copier
                      </button>
                      {!isCollaborator && pm.is_default !== 1 && (
                        <button
                          type="button"
                          onClick={() => handleSetDefaultMethod(pm.id)}
                          className="px-2 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-400 text-[10.5px] font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <Star className="w-3 h-3" /> Principal
                        </button>
                      )}
                      {!isCollaborator && (
                        <button
                          type="button"
                          onClick={() => handleDeleteMethod(pm.id)}
                          className="p-1.5 rounded-lg hover:bg-rose-500/15 text-rose-400 cursor-pointer"
                          title="Supprimer ce compte"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </SellerCard>

          <SellerCard isDark={isDark} className="lg:col-span-5 p-4 space-y-3 text-xs">
            <div className="flex items-center gap-2 font-black text-sm text-emerald-400">
              <ShieldCheck className="w-4 h-4" />
              <span>0 % de commission sur vos ventes</span>
            </div>
            <p className="opacity-80 leading-relaxed">
              Sur StudyCloud, <strong>100 % du montant de vos ventes vous revient directement</strong>. Vous gérez librement vos livraisons, vos livreurs et vos encaissements (espèces à la livraison, Mobile Money ou retrait boutique) directement avec vos acheteurs.
            </p>
            <p className="opacity-75 leading-relaxed">
              Renseignez le <strong>prix d’achat</strong> de vos produits et enregistrez vos dépenses boutique ici : votre tableau de bord calcule automatiquement votre chiffre d’affaires, vos marges et vos bilans PDF / Excel.
            </p>
          </SellerCard>
        </div>
      )}

      {/* MODALE : AJOUTER UNE DÉPENSE OU RECETTE MANUELLE */}
      <SellerModal
        open={entryModal}
        onClose={() => setEntryModal(false)}
        title="Enregistrer une écriture boutique"
        subtitle="Mettez à jour votre comptabilité réelle (dépense ou vente hors application)"
        isDark={isDark}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleSaveEntry} className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setEntryKind('expense');
                setEntryCategory(EXPENSE_CATEGORIES[0]);
              }}
              className={`py-2 px-3 rounded-xl border text-xs font-extrabold cursor-pointer ${
                entryKind === 'expense'
                  ? 'bg-rose-500 text-white border-rose-500'
                  : isDark
                  ? 'border-white/15 bg-white/5'
                  : 'border-slate-300 bg-slate-50'
              }`}
            >
              − Dépense boutique
            </button>
            <button
              type="button"
              onClick={() => {
                setEntryKind('manual_income');
                setEntryCategory(INCOME_CATEGORIES[0]);
              }}
              className={`py-2 px-3 rounded-xl border text-xs font-extrabold cursor-pointer ${
                entryKind === 'manual_income'
                  ? 'bg-emerald-500 text-white border-emerald-500'
                  : isDark
                  ? 'border-white/15 bg-white/5'
                  : 'border-slate-300 bg-slate-50'
              }`}
            >
              + Recette directe
            </button>
          </div>

          <div>
            <label className="block text-xs font-bold mb-1">Catégorie *</label>
            <select
              value={entryCategory}
              onChange={(e) => setEntryCategory(e.target.value)}
              className={sellerInputClass(isDark)}
            >
              {(entryKind === 'expense' ? EXPENSE_CATEGORIES : INCOME_CATEGORIES).map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold mb-1">Montant (FCFA) *</label>
            <input
              type="number"
              min={1}
              required
              value={entryAmount}
              onChange={(e) => setEntryAmount(e.target.value)}
              placeholder="Ex : 15000"
              className={sellerInputClass(isDark)}
            />
          </div>

          <div>
            <label className="block text-xs font-bold mb-1">Détail / Note (optionnel)</label>
            <input
              type="text"
              value={entryNote}
              onChange={(e) => setEntryNote(e.target.value)}
              placeholder="Ex : Achat cartons d'emballage, paiement livreur..."
              className={sellerInputClass(isDark)}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEntryModal(false)}
              className="px-3.5 py-2 rounded-xl border border-white/15 text-xs font-bold cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={savingEntry}
              className="px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {savingEntry ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
              <span>Enregistrer</span>
            </button>
          </div>
        </form>
      </SellerModal>

      {/* MODALE : AJOUTER UN COMPTE DE PAIEMENT */}
      <SellerModal
        open={methodModal}
        onClose={() => setMethodModal(false)}
        title="Ajouter un compte de paiement"
        subtitle="Vos numéros Mobile Money ou bancaires pour encaisser vos clients"
        isDark={isDark}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleSaveMethod} className="space-y-3">
          <div>
            <label className="block text-xs font-bold mb-1">Opérateur / Banque</label>
            <select value={pmProvider} onChange={(e) => setPmProvider(e.target.value)} className={sellerInputClass(isDark)}>
              <option value="Wave">Wave</option>
              <option value="Orange Money">Orange Money</option>
              <option value="MTN MoMo">MTN MoMo</option>
              <option value="Moov Money">Moov Money</option>
              <option value="Virement Bancaire">Compte Bancaire (IBAN)</option>
              <option value="Autre">Autre</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">Libellé du compte *</label>
            <input
              required
              value={pmLabel}
              onChange={(e) => setPmLabel(e.target.value)}
              placeholder="Ex : Wave Boutique principal"
              className={sellerInputClass(isDark)}
            />
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">Numéro de téléphone / IBAN *</label>
            <input
              required
              value={pmNumber}
              onChange={(e) => setPmNumber(e.target.value)}
              placeholder="Ex : +225 07 00 00 00 00"
              className={sellerInputClass(isDark)}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setMethodModal(false)}
              className="px-3.5 py-2 rounded-xl border border-white/15 text-xs font-bold cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={savingMethod}
              className="px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {savingMethod ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
              <span>Enregistrer</span>
            </button>
          </div>
        </form>
      </SellerModal>
    </div>
  );
};
