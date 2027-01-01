import React, { useEffect, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  CreditCard,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Unlock,
  Wallet,
  X,
} from 'lucide-react';
import { lavaPressingApi } from '../../services/lavaPressingApi';
import { PAYMENT_METHOD_LABELS, formatDateFr, formatFCFA } from './assets';
import { LpActorInfo, LpCashSession, LpPayment, LpTenant } from './types';

interface PaymentsDebtsCashPanelProps {
  tenant: LpTenant;
  actor: LpActorInfo;
  mode: 'payments' | 'cash';
}

export const PaymentsDebtsCashPanel: React.FC<PaymentsDebtsCashPanelProps> = ({ tenant, actor, mode }) => {
  const [subTab, setSubTab] = useState<'debts' | 'payments' | 'refunds'>('debts');
  const [debtFilter, setDebtFilter] = useState('all');
  const [debts, setDebts] = useState<any[]>([]);
  const [totalReceivables, setTotalReceivables] = useState(0);
  const [payments, setPayments] = useState<LpPayment[]>([]);
  const [refunds, setRefunds] = useState<any[]>([]);
  const [sessions, setSessions] = useState<LpCashSession[]>([]);
  const [cashMovements, setCashMovements] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Encaissement d'une dette
  const [payModalOrder, setPayModalOrder] = useState<any>(null);
  const [payAmount, setPayAmount] = useState(0);
  const [payMethod, setPayMethod] = useState('cash');
  const [payRef, setPayRef] = useState('');
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState('');

  // Remboursement
  const [refundModal, setRefundModal] = useState<any>(null);
  const [refundAmount, setRefundAmount] = useState(0);
  const [refundReason, setRefundReason] = useState('');

  // Caisse
  const [openFloat, setOpenFloat] = useState(0);
  const [movForm, setMovForm] = useState({ movement_type: 'out' as 'in' | 'out', amount_xof: 0, reason: '' });
  const [closeModalSess, setCloseModalSess] = useState<LpCashSession | null>(null);
  const [countedCash, setCountedCash] = useState(0);
  const [discrepancyNote, setDiscrepancyNote] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      if (mode === 'cash') {
        const res = await lavaPressingApi.listCashSessions();
        setSessions(res.sessions || []);
        setCashMovements(res.movements || []);
      } else {
        const [dRes, pRes, rRes] = await Promise.all([
          lavaPressingApi.listDebts(debtFilter),
          lavaPressingApi.listPayments(),
          lavaPressingApi.listRefunds().catch(() => ({ refunds: [] })),
        ]);
        setDebts(dRes.debts || []);
        setTotalReceivables(Number(dRes.total_receivables_xof || 0));
        setPayments(pRes.payments || []);
        setRefunds(rRes.refunds || []);
      }
    } catch {
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [mode, debtFilter]);

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payModalOrder) return;
    setSaving(true);
    setActionError('');
    try {
      await lavaPressingApi.recordPayment({
        order_id: payModalOrder.id,
        amount_xof: payAmount,
        method: payMethod,
        external_ref: payRef,
        idempotency_key: `pay_${payModalOrder.id}_${Date.now()}`,
      });
      setPayModalOrder(null);
      setPayRef('');
      load();
    } catch (err: any) {
      setActionError(err?.message || 'Erreur lors de l’encaissement.');
    } finally {
      setSaving(false);
    }
  };

  const handleRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundModal) return;
    setSaving(true);
    setActionError('');
    try {
      await lavaPressingApi.recordRefund({
        order_id: refundModal.order_id,
        payment_id: refundModal.id,
        amount_xof: refundAmount,
        method: refundModal.method || 'cash',
        reason: refundReason,
      });
      setRefundModal(null);
      setRefundReason('');
      load();
    } catch (err: any) {
      setActionError(err?.message || 'Erreur lors du remboursement.');
    } finally {
      setSaving(false);
    }
  };

  const openSession = sessions.find((s) => s.status === 'open');

  if (mode === 'cash') {
    return (
      <div className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-[#172033]">Caisse & clôture journalière</h1>
            <p className="text-sm text-slate-500">
              Séparation stricte entre espèces physiques en caisse et paiements numériques (Mobile Money, Carte, Virement).
            </p>
          </div>
          <button
            type="button"
            onClick={load}
            className="p-2 rounded-lg border border-slate-200 bg-white text-slate-600 self-start"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {/* Session active OU ouverture */}
        {openSession ? (
          <div className="rounded-2xl bg-white border border-emerald-200 p-5 space-y-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
                  <Unlock className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-sm font-bold text-slate-900">
                    Caisse ouverte — {openSession.cashier_name}
                  </div>
                  <div className="text-xs text-slate-500">Ouverte le {formatDateFr(openSession.opened_at, true)}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setCloseModalSess(openSession);
                  setCountedCash(openSession.theoretical_cash_xof);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#111827] px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                <Lock className="w-4 h-4 text-[#FB923C]" />
                Clôturer la caisse
              </button>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                <div className="text-[11px] text-slate-500">Fond de caisse</div>
                <div className="text-base font-bold text-slate-900">
                  {formatFCFA(openSession.opening_float_xof, tenant.currency)}
                </div>
              </div>
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3">
                <div className="text-[11px] text-emerald-700">Encaissements espèces</div>
                <div className="text-base font-bold text-emerald-800">
                  {formatFCFA(openSession.cash_payments_xof, tenant.currency)}
                </div>
              </div>
              <div className="rounded-xl bg-blue-50 border border-blue-200 p-3">
                <div className="text-[11px] text-blue-700">Paiements numériques</div>
                <div className="text-base font-bold text-blue-800">
                  {formatFCFA(openSession.digital_payments_xof, tenant.currency)}
                </div>
              </div>
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-3">
                <div className="text-[11px] text-amber-800">Entrées / Sorties man.</div>
                <div className="text-xs font-bold text-amber-900 mt-1">
                  +{openSession.cash_in_xof.toLocaleString('fr-FR')} / -{openSession.cash_out_xof.toLocaleString('fr-FR')}
                </div>
              </div>
              <div className="rounded-xl bg-[#111827] text-white p-3">
                <div className="text-[11px] text-slate-300">Solde espèces théorique</div>
                <div className="text-base font-extrabold text-[#FB923C]">
                  {formatFCFA(openSession.theoretical_cash_xof, tenant.currency)}
                </div>
              </div>
            </div>

            {/* Mouvement manuel entrée / sortie */}
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await lavaPressingApi.addCashMovement(openSession.id, movForm);
                setMovForm({ movement_type: 'out', amount_xof: 0, reason: '' });
                load();
              }}
              className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100"
            >
              <select
                value={movForm.movement_type}
                onChange={(e) => setMovForm({ ...movForm, movement_type: e.target.value as any })}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white font-semibold"
              >
                <option value="in">Entrée caisse (+)</option>
                <option value="out">Sortie caisse (-)</option>
              </select>
              <input
                type="number"
                min={1}
                required
                value={movForm.amount_xof || ''}
                onChange={(e) => setMovForm({ ...movForm, amount_xof: Number(e.target.value) })}
                placeholder={`Montant (${tenant.currency})`}
                className="w-36 rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="text"
                required
                value={movForm.reason}
                onChange={(e) => setMovForm({ ...movForm, reason: e.target.value })}
                placeholder="Justification (ex : achat détergent, monnaie...)"
                className="flex-1 min-w-[200px] rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <button
                type="submit"
                className="rounded-lg bg-[#F97316] px-4 py-2 text-xs font-semibold text-white"
              >
                Enregistrer mouvement
              </button>
            </form>
          </div>
        ) : (
          <div className="rounded-2xl bg-white border border-slate-200 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">Aucune caisse ouverte</h2>
              <p className="text-xs text-slate-500">
                Ouvrez votre session de caisse du jour avec votre fond de caisse initial pour tracer chaque encaissement.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={0}
                step={500}
                value={openFloat}
                onChange={(e) => setOpenFloat(Math.max(0, Number(e.target.value)))}
                placeholder="Fond de caisse"
                className="w-40 rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <button
                type="button"
                onClick={async () => {
                  await lavaPressingApi.openCashSession(openFloat);
                  load();
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#F97316] px-4 py-2.5 text-xs font-semibold text-white"
              >
                <Plus className="w-4 h-4" />
                Ouvrir la caisse
              </button>
            </div>
          </div>
        )}

        {/* Historique des clôtures */}
        <div className="rounded-xl bg-white border border-slate-200 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase">
                <th className="py-3 px-4">Caissier / Date</th>
                <th className="py-3 px-4">Espèces théo.</th>
                <th className="py-3 px-4">Espèces comptées</th>
                <th className="py-3 px-4">Écart</th>
                <th className="py-3 px-4">Numérique</th>
                <th className="py-3 px-4">Statut</th>
                <th className="py-3 px-4 text-right">Validation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sessions.map((s) => (
                <tr key={s.id}>
                  <td className="py-3 px-4">
                    <div className="font-semibold text-slate-900">{s.cashier_name}</div>
                    <div className="text-slate-400">{formatDateFr(s.opened_at, true)}</div>
                  </td>
                  <td className="py-3 px-4 font-semibold">{formatFCFA(s.theoretical_cash_xof, tenant.currency)}</td>
                  <td className="py-3 px-4 font-semibold">
                    {s.counted_cash_xof !== null ? formatFCFA(s.counted_cash_xof, tenant.currency) : '—'}
                  </td>
                  <td
                    className={`py-3 px-4 font-bold ${
                      Number(s.discrepancy_xof || 0) === 0
                        ? 'text-emerald-600'
                        : Number(s.discrepancy_xof || 0) < 0
                        ? 'text-red-600'
                        : 'text-blue-600'
                    }`}
                  >
                    {s.discrepancy_xof !== null ? formatFCFA(s.discrepancy_xof, tenant.currency) : '—'}
                  </td>
                  <td className="py-3 px-4 font-semibold text-blue-700">
                    {formatFCFA(s.digital_payments_xof, tenant.currency)}
                  </td>
                  <td className="py-3 px-4">
                    <span
                      className={`rounded-full px-2 py-0.5 font-semibold ${
                        s.status === 'validated'
                          ? 'bg-emerald-50 text-emerald-700'
                          : s.status === 'closed'
                          ? 'bg-amber-50 text-amber-700'
                          : 'bg-blue-50 text-blue-700'
                      }`}
                    >
                      {s.status === 'validated' ? 'Validée' : s.status === 'closed' ? 'Clôturée' : 'Ouverte'}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right">
                    {s.status === 'closed' && actor.permissions.validate_cash_close && (
                      <button
                        type="button"
                        onClick={async () => {
                          await lavaPressingApi.validateCashSession(s.id);
                          load();
                        }}
                        className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        Valider clôture
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Mouvements récents */}
        {cashMovements.length > 0 && (
          <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-2">
            <h3 className="text-sm font-bold text-slate-900">Mouvements manuels récents</h3>
            <div className="space-y-1.5">
              {cashMovements.slice(0, 10).map((m: any) => (
                <div key={m.id} className="flex items-center justify-between text-xs py-1.5 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    {m.movement_type === 'in' ? (
                      <ArrowDownLeft className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <ArrowUpRight className="w-4 h-4 text-red-600" />
                    )}
                    <span className="font-medium text-slate-800">{m.reason}</span>
                    <span className="text-slate-400">({m.actor_name})</span>
                  </div>
                  <span className={`font-bold ${m.movement_type === 'in' ? 'text-emerald-700' : 'text-red-700'}`}>
                    {m.movement_type === 'in' ? '+' : '-'}
                    {formatFCFA(m.amount_xof, tenant.currency)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Modal clôture caisse */}
        {closeModalSess && (
          <div
            className="fixed inset-0 z-[9995] bg-slate-950/65 flex items-center justify-center p-4"
            onClick={() => setCloseModalSess(null)}
          >
            <div
              className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <h3 className="text-base font-bold text-slate-900">Clôturer la session de caisse</h3>
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs space-y-1">
                <div className="flex justify-between">
                  <span>Solde espèces théorique :</span>
                  <strong>{formatFCFA(closeModalSess.theoretical_cash_xof, tenant.currency)}</strong>
                </div>
                <div className="flex justify-between text-blue-700">
                  <span>Paiements numériques (hors tiroir) :</span>
                  <strong>{formatFCFA(closeModalSess.digital_payments_xof, tenant.currency)}</strong>
                </div>
              </div>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await lavaPressingApi.closeCashSession(closeModalSess.id, {
                    counted_cash_xof: countedCash,
                    discrepancy_note: discrepancyNote,
                  });
                  setCloseModalSess(null);
                  setDiscrepancyNote('');
                  load();
                }}
                className="space-y-3"
              >
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Espèces réellement comptées ({tenant.currency})
                  </label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={countedCash}
                    onChange={(e) => setCountedCash(Math.max(0, Number(e.target.value)))}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-bold"
                  />
                  <div className="text-xs mt-1 font-semibold text-slate-600">
                    Écart calculé : {formatFCFA(countedCash - closeModalSess.theoretical_cash_xof, tenant.currency)}
                  </div>
                </div>
                <textarea
                  rows={2}
                  value={discrepancyNote}
                  onChange={(e) => setDiscrepancyNote(e.target.value)}
                  placeholder="Justification en cas d'écart..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
                <button
                  type="submit"
                  className="w-full rounded-xl bg-[#111827] py-2.5 text-xs font-semibold text-white"
                >
                  Confirmer la clôture
                </button>
              </form>
            </div>
          </div>
        )}
      </div>
    );
  }

  // MODE PAIEMENTS, DETTES & REMBOURSEMENTS
  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#172033]">Paiements, dettes & remboursements</h1>
          <p className="text-sm text-slate-500">
            Une dette client n’est jamais comptabilisée en recette encaissée tant que le paiement n’est pas confirmé.
          </p>
        </div>
        <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-2 text-right">
          <div className="text-[11px] font-semibold text-red-700">Créances clients en cours</div>
          <div className="text-lg font-extrabold text-red-700 tabular-nums">{formatFCFA(totalReceivables, tenant.currency)}</div>
        </div>
      </div>

      {actionError && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-center justify-between gap-2 text-xs font-semibold text-red-700">
          <span>{actionError}</span>
          <button type="button" onClick={() => setActionError('')} className="p-1 text-red-600 hover:text-red-900">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
        {[
          { id: 'debts', label: `Dettes clients (${debts.length})`, icon: CreditCard },
          { id: 'payments', label: `Transactions encaissées (${payments.length})`, icon: Wallet },
          { id: 'refunds', label: `Remboursements (${refunds.length})`, icon: RotateCcw },
        ].map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id as any)}
              className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                active ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {subTab === 'debts' && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: 'all', label: 'Toutes les dettes' },
              { id: 'recent', label: 'Récentes (≤ 7j)' },
              { id: 'old', label: 'Anciennes (> 7j)' },
              { id: 'partial', label: 'Partiellement payées' },
              { id: 'settled', label: 'Soldées' },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setDebtFilter(f.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  debtFilter === f.id ? 'bg-[#F97316] text-white' : 'bg-white border border-slate-200 text-slate-600'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="rounded-xl bg-white border border-slate-200 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500 uppercase">
                  <th className="py-3 px-4">Commande</th>
                  <th className="py-3 px-4">Client</th>
                  <th className="py-3 px-4">Total</th>
                  <th className="py-3 px-4">Payé</th>
                  <th className="py-3 px-4">Solde restant</th>
                  <th className="py-3 px-4">Ancienneté</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {debts.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-xs text-slate-500">
                      Aucune créance pour ce filtre.
                    </td>
                  </tr>
                ) : (
                  debts.map((d) => (
                    <tr key={d.id}>
                      <td className="py-3 px-4 font-mono font-bold text-slate-900">{d.order_ref}</td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">
                          {d.customer_first_name} {d.customer_last_name}
                        </div>
                        <div className="text-xs text-slate-500">{d.customer_phone}</div>
                      </td>
                      <td className="py-3 px-4">{formatFCFA(d.total_xof, tenant.currency)}</td>
                      <td className="py-3 px-4 text-emerald-700 font-semibold">
                        {formatFCFA(d.paid_xof, tenant.currency)}
                      </td>
                      <td className="py-3 px-4 font-extrabold text-red-600">
                        {formatFCFA(d.balance_xof, tenant.currency)}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-500">{d.age_days} jour(s)</td>
                      <td className="py-3 px-4 text-right">
                        {d.balance_xof > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setPayModalOrder(d);
                              setPayAmount(d.balance_xof);
                            }}
                            className="rounded-lg bg-[#F97316] px-3 py-1.5 text-xs font-semibold text-white hover:bg-orange-600"
                          >
                            Encaisser
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'payments' && (
        <div className="rounded-xl bg-white border border-slate-200 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase">
                <th className="py-3 px-4">Réf. paiement</th>
                <th className="py-3 px-4">Source / Commande</th>
                <th className="py-3 px-4">Client</th>
                <th className="py-3 px-4">Mode</th>
                <th className="py-3 px-4">Montant</th>
                <th className="py-3 px-4">Caissier / Date</th>
                <th className="py-3 px-4 text-right">Remboursement</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {payments.map((p) => (
                <tr key={p.id}>
                  <td className="py-3 px-4 font-mono font-bold text-slate-900">{p.payment_ref}</td>
                  <td className="py-3 px-4">
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                        p.source_type === 'boutique' ? 'bg-blue-50 text-blue-700' : 'bg-orange-50 text-[#F97316]'
                      }`}
                    >
                      {p.source_type}
                    </span>{' '}
                    <span className="font-semibold text-slate-700">{p.order_ref || '—'}</span>
                  </td>
                  <td className="py-3 px-4">
                    {p.customer_first_name} {p.customer_last_name}
                  </td>
                  <td className="py-3 px-4">
                    {PAYMENT_METHOD_LABELS[p.method] || p.method}
                    {p.external_ref && <div className="text-[10px] text-slate-400">Réf: {p.external_ref}</div>}
                  </td>
                  <td className="py-3 px-4 font-bold text-emerald-700">{formatFCFA(p.amount_xof, tenant.currency)}</td>
                  <td className="py-3 px-4 text-slate-500">
                    {p.cashier_name} • {formatDateFr(p.created_at, true)}
                  </td>
                  <td className="py-3 px-4 text-right">
                    {p.order_id && actor.permissions.manage_refunds && (
                      <button
                        type="button"
                        onClick={() => {
                          setRefundModal(p);
                          setRefundAmount(p.amount_xof);
                        }}
                        className="rounded-lg border border-red-200 px-2.5 py-1 text-[11px] font-semibold text-red-600 hover:bg-red-50"
                      >
                        Rembourser
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {subTab === 'refunds' && (
        <div className="rounded-xl bg-white border border-slate-200 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase">
                <th className="py-3 px-4">Référence</th>
                <th className="py-3 px-4">Commande</th>
                <th className="py-3 px-4">Montant remboursé</th>
                <th className="py-3 px-4">Motif</th>
                <th className="py-3 px-4">Par / Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {refunds.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-slate-500">
                    Aucun remboursement enregistré.
                  </td>
                </tr>
              ) : (
                refunds.map((r: any) => (
                  <tr key={r.id}>
                    <td className="py-3 px-4 font-mono font-bold">{r.refund_ref}</td>
                    <td className="py-3 px-4">{r.order_ref}</td>
                    <td className="py-3 px-4 font-bold text-red-600">{formatFCFA(r.amount_xof, tenant.currency)}</td>
                    <td className="py-3 px-4">{r.reason}</td>
                    <td className="py-3 px-4 text-slate-500">
                      {r.actor_name} • {formatDateFr(r.created_at, true)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Modal Encaissement */}
      {payModalOrder && (
        <div
          className="fixed inset-0 z-[9995] bg-slate-950/65 flex items-center justify-center p-4"
          onClick={() => setPayModalOrder(null)}
        >
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Encaisser — {payModalOrder.order_ref}</h3>
              <button type="button" onClick={() => setPayModalOrder(null)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleRecordPayment} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Montant à encaisser (Max : {formatFCFA(payModalOrder.balance_xof, tenant.currency)})
                </label>
                <input
                  type="number"
                  min={1}
                  max={payModalOrder.balance_xof}
                  required
                  value={payAmount}
                  onChange={(e) => setPayAmount(Math.max(1, Number(e.target.value)))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Mode de paiement</label>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  {Object.entries(PAYMENT_METHOD_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Référence de transaction (Mobile Money / Virement)
                </label>
                <input
                  type="text"
                  value={payRef}
                  onChange={(e) => setPayRef(e.target.value)}
                  placeholder="Ex : OM-202612-8891"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={saving}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#16A34A] py-2.5 text-xs font-semibold text-white"
              >
                <CheckCircle2 className="w-4 h-4" />
                {saving ? 'Enregistrement...' : 'Confirmer le paiement'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Modal Remboursement */}
      {refundModal && (
        <div
          className="fixed inset-0 z-[9995] bg-slate-950/65 flex items-center justify-center p-4"
          onClick={() => setRefundModal(null)}
        >
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-base font-bold text-slate-900">Enregistrer un remboursement</h3>
            <form onSubmit={handleRefund} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Montant ({tenant.currency})</label>
                <input
                  type="number"
                  min={1}
                  max={refundModal.amount_xof}
                  required
                  value={refundAmount}
                  onChange={(e) => setRefundAmount(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Motif obligatoire</label>
                <textarea
                  required
                  rows={2}
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                  placeholder="Raison du remboursement..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={saving}
                className="w-full rounded-xl bg-red-600 py-2.5 text-xs font-semibold text-white"
              >
                Confirmer le remboursement
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
