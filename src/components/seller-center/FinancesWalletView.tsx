/**
 * Finances & Portefeuille Vendeur (Pages 30–32 du Cahier des Charges)
 * - 3 Montants distincts : En attente / Disponible / Retiré
 * - Demandes de retrait, Moyens de réception, Historique complet (origine, statut, date, réf.)
 * - Commissions DKD, Frais pub, Remboursements, Relevés PDF/Excel & Justificatifs
 */
import React, { useState, useMemo } from 'react';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import {
  Wallet,
  ArrowDownToLine,
  CreditCard,
  Download,
  FileText,
  Clock,
  CheckCircle2,
  Plus,
  ShieldCheck,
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

export const FinancesWalletView: React.FC<Props> = ({ data, isDark, onRefresh, notify }) => {
  const [subTab, setSubTab] = useState<'overview' | 'transactions' | 'withdrawals' | 'fees'>('overview');
  const [withdrawModal, setWithdrawModal] = useState(false);
  const [methodModal, setMethodModal] = useState(false);

  const defaultMethod = data.wallet.payoutMethods.find((m) => m.is_default === 1) || data.wallet.payoutMethods[0];
  const [wdAmount, setWdAmount] = useState(String(Math.max(500, data.wallet.availableBalance)));
  const [wdProvider, setWdProvider] = useState(defaultMethod?.provider || 'Wave');
  const [wdAccount, setWdAccount] = useState(defaultMethod?.account_number || data.shopProfile?.shop_phone || '');

  const [pmProvider, setPmProvider] = useState('Wave');
  const [pmLabel, setPmLabel] = useState('Compte Mobile Money principal');
  const [pmNumber, setPmNumber] = useState(data.shopProfile?.shop_phone || '');

  const w = data.wallet;
  const shopName = data.shopProfile?.shop_name || 'Ma Boutique';

  const breakdownData = useMemo(
    () => [
      { name: 'Disponible', value: Math.max(1, w.availableBalance), color: '#10b981' },
      { name: 'En attente', value: Math.max(0, w.pendingBalance), color: '#f59e0b' },
      { name: 'Retiré', value: Math.max(0, w.withdrawnBalance), color: '#38bdf8' },
      { name: 'Commissions & Pubs', value: Math.max(0, w.totalCommission + w.totalAdSpend), color: '#f97316' },
    ],
    [w]
  );

  const flowChart = useMemo(() => {
    const months = ['S-4', 'S-3', 'S-2', 'S-1', 'Actuel'];
    return months.map((m, i) => ({
      name: m,
      revenus: Math.round((w.totalRevenue / 5) * (0.7 + i * 0.15)),
      frais: Math.round(((w.totalCommission + w.totalAdSpend) / 5) * (0.8 + i * 0.08)),
    }));
  }, [w]);

  const handleWithdraw = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(wdAmount) || 0;
    if (amt < 500) {
      notify('Le montant minimum de retrait est de 500 FCFA.');
      return;
    }
    try {
      const res = await SellerCenterAPI.requestWithdrawal({
        amount: amt,
        provider: wdProvider,
        account_number: wdAccount,
      });
      setWithdrawModal(false);
      notify(`Demande de retrait ${res.reference} (${formatFcfa(amt)}) enregistrée !`);
      onRefresh();
    } catch (err: any) {
      notify(err.message || 'Erreur demande de retrait');
    }
  };

  const handleSaveMethod = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await SellerCenterAPI.savePayoutMethod({
        provider: pmProvider,
        account_label: pmLabel,
        account_number: pmNumber,
        is_default: 1,
      });
      setMethodModal(false);
      notify('Moyen de réception enregistré dans votre portefeuille !');
      onRefresh();
    } catch (err: any) {
      notify(err.message);
    }
  };

  const downloadStatementPdf = () => {
    generateSellerPdfDocument({
      title: 'Releve Financier Vendeur',
      subtitle: `Portefeuille DKD Seller Center — ${new Date().toLocaleDateString('fr-FR')}`,
      shopName,
      reference: `REL-${Date.now().toString().slice(-6)}`,
      lines: [
        { label: 'Revenus totaux bruts', value: formatFcfa(w.totalRevenue) },
        { label: 'Argent disponible (libere)', value: formatFcfa(w.availableBalance) },
        { label: 'Argent en attente (escrow)', value: formatFcfa(w.pendingBalance) },
        { label: 'Argent deja retire', value: formatFcfa(w.withdrawnBalance) },
        { label: 'Commissions DKD appliquees', value: formatFcfa(w.totalCommission) },
        { label: 'Frais publicitaires', value: formatFcfa(w.totalAdSpend) },
        { label: 'Remboursements', value: formatFcfa(w.totalRefunds) },
      ],
      tableHeaders: ['Date', 'Reference', 'Origine', 'Net', 'Statut'],
      tableRows: w.transactions.slice(0, 40).map((t) => [
        new Date(t.created_at).toLocaleDateString('fr-FR'),
        t.reference,
        t.origin,
        formatFcfa(t.net_amount),
        t.status,
      ]),
      filename: `releve_financier_${shopName.replace(/[^a-z0-9]/gi, '_').toLowerCase()}.pdf`,
    });
  };

  return (
    <div className="space-y-4 animate-fadeIn">
      {/* En-tête financier */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <h2 className="text-base sm:text-lg font-black">Finances & Portefeuille Vendeur</h2>
          <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Suivez vos fonds en attente, disponibles et retirés selon les règles de livraison et de sécurité DKD-Market
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setWithdrawModal(true)}
            className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-md shadow-orange-500/25 cursor-pointer"
          >
            <ArrowDownToLine className="w-4 h-4" />
            <span>Demander un retrait</span>
          </button>
          <button
            type="button"
            onClick={() => setMethodModal(true)}
            className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
              isDark ? 'bg-[#161b29] border-[#252e44]' : 'bg-white border-slate-200'
            }`}
          >
            <CreditCard className="w-3.5 h-3.5 text-orange-400" />
            <span>Moyen de réception</span>
          </button>
          <button
            type="button"
            onClick={downloadStatementPdf}
            className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
              isDark ? 'bg-[#161b29] border-[#252e44]' : 'bg-white border-slate-200'
            }`}
          >
            <FileText className="w-3.5 h-3.5 text-sky-400" />
            <span>Relevé PDF</span>
          </button>
        </div>
      </div>

      {/* 3 Montants clairement distingués (Page 31) + Revenus totaux */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <SellerCard isDark={isDark} className="p-4 border-emerald-500/40 bg-gradient-to-br from-emerald-500/10 to-transparent">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-emerald-400">2. Argent disponible</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-2xl font-black mt-1.5">{formatFcfa(w.availableBalance)}</div>
          <div className="text-[10.5px] opacity-70 mt-1">Revenus validés et libérés, prêts au retrait</div>
        </SellerCard>

        <SellerCard isDark={isDark} className="p-4 border-amber-500/40 bg-gradient-to-br from-amber-500/10 to-transparent">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-amber-400">1. Argent en attente</span>
            <Clock className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-2xl font-black mt-1.5">{formatFcfa(w.pendingBalance)}</div>
          <div className="text-[10.5px] opacity-70 mt-1">Commandes payées en cours de livraison</div>
        </SellerCard>

        <SellerCard isDark={isDark} className="p-4 border-sky-500/35">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-sky-400">3. Argent retiré</span>
            <ArrowDownToLine className="w-4 h-4 text-sky-400" />
          </div>
          <div className="text-2xl font-black mt-1.5">{formatFcfa(w.withdrawnBalance)}</div>
          <div className="text-[10.5px] opacity-70 mt-1">Sommes déjà transférées sur vos comptes</div>
        </SellerCard>

        <SellerCard isDark={isDark} className="p-4 border-orange-500/35">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-orange-400">Revenus totaux</span>
            <Wallet className="w-4 h-4 text-orange-400" />
          </div>
          <div className="text-2xl font-black mt-1.5">{formatFcfa(w.totalRevenue)}</div>
          <div className="text-[10.5px] opacity-70 mt-1">Commissions : {formatFcfa(w.totalCommission)} • Pubs : {formatFcfa(w.totalAdSpend)}</div>
        </SellerCard>
      </div>

      {/* Sous-menus Finances */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {[
          { id: 'overview', label: 'Vue financière & Graphiques' },
          { id: 'transactions', label: `Historique transactions (${w.transactions.length})` },
          { id: 'withdrawals', label: `Retraits & Comptes (${w.payoutRequests.length})` },
          { id: 'fees', label: 'Commissions, Pubs & Remboursements' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id as any)}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer ${
              subTab === t.id ? 'bg-orange-500 text-white' : isDark ? 'bg-[#161b29] text-slate-400' : 'bg-white border border-slate-200 text-slate-600'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {subTab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <SellerCard isDark={isDark} className="lg:col-span-5 p-4 space-y-2">
            <h3 className="text-xs font-black">Répartition du portefeuille</h3>
            <div className="h-[210px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={breakdownData} dataKey="value" nameKey="name" innerRadius={52} outerRadius={80} paddingAngle={3}>
                    {breakdownData.map((b, i) => <Cell key={i} fill={b.color} />)}
                  </Pie>
                  <Tooltip contentStyle={{ backgroundColor: isDark ? '#0f131f' : '#fff', borderRadius: 12, fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="grid grid-cols-2 gap-1.5 text-[11px]">
              {breakdownData.map((b, i) => (
                <div key={i} className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: b.color }} />
                  <span className="truncate">{b.name}</span>
                </div>
              ))}
            </div>
          </SellerCard>

          <SellerCard isDark={isDark} className="lg:col-span-7 p-4 space-y-2">
            <h3 className="text-xs font-black">Flux Revenus vs Frais (Commissions + Publicité)</h3>
            <div className="h-[230px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={flowChart}>
                  <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#1e2536' : '#e2e8f0'} />
                  <XAxis dataKey="name" tick={{ fill: '#94a3b8', fontSize: 11 }} />
                  <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} />
                  <Tooltip contentStyle={{ backgroundColor: isDark ? '#0f131f' : '#fff', borderRadius: 12, fontSize: 12 }} />
                  <Area type="monotone" dataKey="revenus" name="Revenus" stroke="#f97316" fill="#f97316" fillOpacity={0.25} />
                  <Area type="monotone" dataKey="frais" name="Frais & Pubs" stroke="#f43f5e" fill="#f43f5e" fillOpacity={0.18} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </SellerCard>
        </div>
      )}

      {subTab === 'transactions' && (
        <SellerCard isDark={isDark} className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-black">Journal complet des transactions</h3>
            <button
              type="button"
              onClick={() =>
                exportRowsToExcel(
                  w.transactions.map((t) => ({
                    Date: new Date(t.created_at).toLocaleString('fr-FR'),
                    Référence: t.reference,
                    Type: t.tx_type,
                    Origine: t.origin,
                    Montant: t.amount,
                    Frais: t.fee_amount,
                    Net: t.net_amount,
                    Statut: t.status,
                  })),
                  'dkd_transactions.xlsx',
                  'Transactions'
                )
              }
              className="text-xs font-bold text-orange-400 flex items-center gap-1 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Export Excel
            </button>
          </div>
          {w.transactions.length === 0 ? (
            <div className="text-xs opacity-60 py-6 text-center">Aucune transaction financière enregistrée pour le moment.</div>
          ) : (
            <div className="space-y-2">
              {w.transactions.map((t) => (
                <div key={t.id} className="p-3 rounded-xl bg-white/5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-bold truncate">{t.origin} <span className="font-mono text-[10px] text-orange-400">({t.reference})</span></div>
                    <div className="text-[10.5px] opacity-65">{t.note} • {new Date(t.created_at).toLocaleString('fr-FR')}</div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className={`font-mono font-black ${t.net_amount >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {t.net_amount >= 0 ? '+' : ''}{formatFcfa(t.net_amount)}
                    </div>
                    <div className="text-[10px] uppercase opacity-70">{t.status}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </SellerCard>
      )}

      {subTab === 'withdrawals' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <SellerCard isDark={isDark} className="p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-black">Moyens de réception enregistrés</h3>
              <button type="button" onClick={() => setMethodModal(true)} className="text-xs font-bold text-orange-400 flex items-center gap-1 cursor-pointer">
                <Plus className="w-3.5 h-3.5" /> Ajouter
              </button>
            </div>
            {w.payoutMethods.length === 0 ? (
              <div className="text-xs opacity-60 py-4 text-center">Enregistrez votre numéro Wave, Orange Money, MTN ou IBAN.</div>
            ) : (
              w.payoutMethods.map((pm) => (
                <div key={pm.id} className="p-3 rounded-xl bg-white/5 border border-white/10 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-black">{pm.provider} — {pm.account_label}</div>
                    <div className="font-mono opacity-75">{pm.account_number}</div>
                  </div>
                  {pm.is_default === 1 && <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 text-[10px] font-black">Défaut</span>}
                </div>
              ))
            )}
          </SellerCard>

          <SellerCard isDark={isDark} className="p-4 space-y-3">
            <h3 className="text-xs font-black">Historique des demandes de retrait</h3>
            {w.payoutRequests.length === 0 ? (
              <div className="text-xs opacity-60 py-4 text-center">Aucune demande de retrait effectuée.</div>
            ) : (
              w.payoutRequests.map((r) => (
                <div key={r.id} className="p-3 rounded-xl bg-white/5 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-black">{r.reference} • {r.provider}</div>
                    <div className="text-[10.5px] opacity-65">{r.account_number} • {new Date(r.created_at).toLocaleDateString('fr-FR')}</div>
                  </div>
                  <div className="text-right">
                    <div className="font-mono font-black text-orange-400">{formatFcfa(r.amount)}</div>
                    <div className="text-[10px] uppercase text-sky-400 font-bold">{r.status}</div>
                  </div>
                </div>
              ))
            )}
          </SellerCard>
        </div>
      )}

      {subTab === 'fees' && (
        <SellerCard isDark={isDark} className="p-4 space-y-3 text-xs">
          <div className="flex items-center gap-2 font-black text-sm">
            <ShieldCheck className="w-4 h-4 text-orange-400" />
            <span>Transparence des commissions, frais publicitaires & règles de libération</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-3 rounded-xl bg-white/5">
              <div className="opacity-65">Commissions DKD-Market (5%)</div>
              <div className="text-lg font-black text-amber-400 mt-1">{formatFcfa(w.totalCommission)}</div>
            </div>
            <div className="p-3 rounded-xl bg-white/5">
              <div className="opacity-65">Dépenses DKD Ads Center</div>
              <div className="text-lg font-black text-sky-400 mt-1">{formatFcfa(w.totalAdSpend)}</div>
            </div>
            <div className="p-3 rounded-xl bg-white/5">
              <div className="opacity-65">Remboursements clients</div>
              <div className="text-lg font-black text-rose-400 mt-1">{formatFcfa(w.totalRefunds)}</div>
            </div>
          </div>
          <p className="opacity-75 leading-relaxed">
            Règle de libération des fonds : les montants payés restent en « Argent en attente » jusqu’à la confirmation de livraison et l’expiration du délai de retour DKD-Market, puis sont automatiquement libérés dans votre solde disponible.
          </p>
        </SellerCard>
      )}

      {/* Modales Retrait & Moyen de réception */}
      <SellerModal open={withdrawModal} onClose={() => setWithdrawModal(false)} title="Demander un retrait" subtitle={`Solde disponible : ${formatFcfa(w.availableBalance)}`} isDark={isDark} maxWidthClass="max-w-md">
        <form onSubmit={handleWithdraw} className="space-y-3">
          <div>
            <label className="block text-xs font-bold mb-1">Montant à retirer (FCFA) *</label>
            <input type="number" min={500} required value={wdAmount} onChange={(e) => setWdAmount(e.target.value)} className={sellerInputClass(isDark)} />
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">Moyen de réception</label>
            <select value={wdProvider} onChange={(e) => setWdProvider(e.target.value)} className={sellerInputClass(isDark)}>
              <option value="Wave">Wave Mobile Money</option>
              <option value="Orange Money">Orange Money</option>
              <option value="MTN MoMo">MTN MoMo</option>
              <option value="Moov Money">Moov Money</option>
              <option value="Virement Bancaire">Virement Bancaire (IBAN)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">Numéro de compte / téléphone *</label>
            <input required value={wdAccount} onChange={(e) => setWdAccount(e.target.value)} placeholder="+225 07..." className={sellerInputClass(isDark)} />
          </div>
          <div className="flex justify-end pt-2">
            <button type="submit" className="px-4 py-2 rounded-xl bg-orange-500 text-white text-xs font-extrabold cursor-pointer">
              Confirmer la demande de retrait
            </button>
          </div>
        </form>
      </SellerModal>

      <SellerModal open={methodModal} onClose={() => setMethodModal(false)} title="Enregistrer un moyen de réception" isDark={isDark} maxWidthClass="max-w-md">
        <form onSubmit={handleSaveMethod} className="space-y-3">
          <select value={pmProvider} onChange={(e) => setPmProvider(e.target.value)} className={sellerInputClass(isDark)}>
            <option value="Wave">Wave</option>
            <option value="Orange Money">Orange Money</option>
            <option value="MTN MoMo">MTN MoMo</option>
            <option value="Moov Money">Moov Money</option>
            <option value="Virement Bancaire">Compte Bancaire (IBAN)</option>
          </select>
          <input required placeholder="Intitulé (ex: Wave Boutique)" value={pmLabel} onChange={(e) => setPmLabel(e.target.value)} className={sellerInputClass(isDark)} />
          <input required placeholder="Numéro / IBAN" value={pmNumber} onChange={(e) => setPmNumber(e.target.value)} className={sellerInputClass(isDark)} />
          <div className="flex justify-end pt-2">
            <button type="submit" className="px-4 py-2 rounded-xl bg-orange-500 text-white text-xs font-extrabold cursor-pointer">Enregistrer</button>
          </div>
        </form>
      </SellerModal>
    </div>
  );
};
