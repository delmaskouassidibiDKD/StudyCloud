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
} from 'lucide-react';
import { lavaPressingApi } from '../../services/lavaPressingApi';
import { PAYMENT_METHOD_LABELS, formatDateFr, formatFCFA } from './assets';
import { LpModal } from './LpModal';
import {
  LP_BTN_DARK,
  LP_BTN_PRIMARY,
  LP_BTN_SECONDARY,
  LP_CARD,
  LP_INPUT,
  LP_LABEL,
  LP_SELECT,
  LpBanner,
  LpCurrencySelector,
  LpEmptyState,
  LpPageHeader,
  LpSegmentedTabs,
} from './LpUi';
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
  const [movModalOpen, setMovModalOpen] = useState(false);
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
        <LpPageHeader
          title="Caisse du jour & clôtures"
          subtitle="Sépare automatiquement les espèces physiques du tiroir-caisse et les paiements numériques (Mobile Money, Carte, Virement)."
          actions={
            <>
              {openSession && (
                <button type="button" onClick={() => setMovModalOpen(true)} className={LP_BTN_SECONDARY}>
                  <Plus className="w-3.5 h-3.5 text-[#EA580C]" />
                  Entrée / sortie espèces
                </button>
              )}
              <button type="button" onClick={load} className={LP_BTN_SECONDARY} title="Actualiser">
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </>
          }
        />

        {/* Session active OU ouverture */}
        {openSession ? (
          <div className={`${LP_CARD} p-5 space-y-5`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-md bg-emerald-50 text-emerald-700 flex items-center justify-center">
                  <Unlock className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-sm font-bold text-slate-900">
                    Caisse ouverte · {openSession.cashier_name}
                  </div>
                  <div className="text-xs text-slate-500 tabular-nums">
                    Ouverte le {formatDateFr(openSession.opened_at, true)}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setCloseModalSess(openSession);
                  setCountedCash(openSession.theoretical_cash_xof);
                }}
                className={LP_BTN_DARK}
              >
                <Lock className="w-4 h-4 text-[#FB923C]" />
                Clôturer la caisse
              </button>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
              <div className="rounded-md bg-slate-50 border border-slate-300 p-3.5">
                <div className="text-[11px] font-medium text-slate-500">Fond de caisse</div>
                <div className="text-base font-bold text-slate-900 tabular-nums mt-0.5">
                  {formatFCFA(openSession.opening_float_xof, tenant.currency)}
                </div>
              </div>
              <div className="rounded-md bg-emerald-50 border border-emerald-200 p-3.5">
                <div className="text-[11px] font-medium text-emerald-700">Encaissements espèces</div>
                <div className="text-base font-bold text-emerald-800 tabular-nums mt-0.5">
                  {formatFCFA(openSession.cash_payments_xof, tenant.currency)}
                </div>
              </div>
              <div className="rounded-md bg-blue-50 border border-blue-200 p-3.5">
                <div className="text-[11px] font-medium text-blue-700">Paiements numériques</div>
                <div className="text-base font-bold text-blue-800 tabular-nums mt-0.5">
                  {formatFCFA(openSession.digital_payments_xof, tenant.currency)}
                </div>
              </div>
              <div className="rounded-md bg-amber-50 border border-amber-200 p-3.5">
                <div className="text-[11px] font-medium text-amber-800">Mouvements manuels</div>
                <div className="text-xs font-bold text-amber-900 tabular-nums mt-1.5">
                  +{openSession.cash_in_xof.toLocaleString('fr-FR')} / -{openSession.cash_out_xof.toLocaleString('fr-FR')}
                </div>
              </div>
              <div className="rounded-md bg-[#13293D] text-white p-3.5">
                <div className="text-[11px] text-slate-300">Solde espèces théorique</div>
                <div className="text-base font-extrabold text-[#FB923C] tabular-nums mt-0.5">
                  {formatFCFA(openSession.theoretical_cash_xof, tenant.currency)}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className={`${LP_CARD} p-6 space-y-4`}>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">Aucune session de caisse ouverte</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Indiquez votre fond de caisse de départ ({tenant.currency}) pour démarrer la journée et tracer chaque encaissement.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <input
                  type="number"
                  min={0}
                  step={500}
                  value={openFloat}
                  onChange={(e) => setOpenFloat(Math.max(0, Number(e.target.value)))}
                  placeholder={`Fond (${tenant.currency})`}
                  className="w-40 rounded-md border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold tabular-nums focus:border-[#EA580C] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={async () => {
                    await lavaPressingApi.openCashSession(openFloat);
                    load();
                  }}
                  className={LP_BTN_PRIMARY}
                >
                  <Plus className="w-4 h-4" />
                  Ouvrir la caisse
                </button>
              </div>
            </div>
            <LpCurrencySelector variant="compact" />
          </div>
        )}

        {/* Historique des clôtures */}
        <div className={`${LP_CARD} overflow-hidden`}>
          <div className="px-5 py-3.5 border-b border-slate-300 text-sm font-bold text-slate-900">
            Historique des sessions de caisse
          </div>
          {sessions.length === 0 ? (
            <LpEmptyState icon={<Wallet className="w-5 h-5" />} title="Aucune session enregistrée" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-slate-50/80 border-b border-slate-300 text-slate-500 font-semibold">
                    <th className="py-3 px-4">Caissier & date</th>
                    <th className="py-3 px-4 text-right">Espèces théo.</th>
                    <th className="py-3 px-4 text-right">Espèces comptées</th>
                    <th className="py-3 px-4 text-right">Écart</th>
                    <th className="py-3 px-4 text-right">Numérique</th>
                    <th className="py-3 px-4">Statut</th>
                    <th className="py-3 px-4 text-right">Validation</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {sessions.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">{s.cashier_name}</div>
                        <div className="text-slate-400 tabular-nums">{formatDateFr(s.opened_at, true)}</div>
                      </td>
                      <td className="py-3 px-4 text-right font-semibold tabular-nums">
                        {formatFCFA(s.theoretical_cash_xof, tenant.currency)}
                      </td>
                      <td className="py-3 px-4 text-right font-semibold tabular-nums">
                        {s.counted_cash_xof !== null ? formatFCFA(s.counted_cash_xof, tenant.currency) : '—'}
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-bold tabular-nums ${
                          Number(s.discrepancy_xof || 0) === 0
                            ? 'text-emerald-600'
                            : Number(s.discrepancy_xof || 0) < 0
                            ? 'text-red-600'
                            : 'text-blue-600'
                        }`}
                      >
                        {s.discrepancy_xof !== null ? formatFCFA(s.discrepancy_xof, tenant.currency) : '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-semibold text-blue-700 tabular-nums">
                        {formatFCFA(s.digital_payments_xof, tenant.currency)}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`rounded-md px-2.5 py-1 font-semibold ${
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
                            className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors"
                          >
                            Valider
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Mouvements manuels récents */}
        {cashMovements.length > 0 && (
          <div className={`${LP_CARD} p-5 space-y-2.5`}>
            <h3 className="text-sm font-bold text-slate-900">Mouvements manuels récents</h3>
            <div className="divide-y divide-slate-200">
              {cashMovements.slice(0, 10).map((m: any) => (
                <div key={m.id} className="flex items-center justify-between text-xs py-2.5">
                  <div className="flex items-center gap-2">
                    {m.movement_type === 'in' ? (
                      <ArrowDownLeft className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <ArrowUpRight className="w-4 h-4 text-red-600" />
                    )}
                    <span className="font-semibold text-slate-800">{m.reason}</span>
                    <span className="text-slate-400">({m.actor_name})</span>
                  </div>
                  <span
                    className={`font-bold tabular-nums ${
                      m.movement_type === 'in' ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {m.movement_type === 'in' ? '+' : '-'}
                    {formatFCFA(m.amount_xof, tenant.currency)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Modal mouvement manuel */}
        <LpModal
          open={movModalOpen && Boolean(openSession)}
          onClose={() => setMovModalOpen(false)}
          title="Enregistrer un mouvement de caisse"
          subtitle="Entrée ou sortie d’espèces hors commande client"
          icon={<Wallet className="w-5 h-5" />}
          maxWidth="md"
        >
          {openSession && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await lavaPressingApi.addCashMovement(openSession.id, movForm);
                setMovForm({ movement_type: 'out', amount_xof: 0, reason: '' });
                setMovModalOpen(false);
                load();
              }}
              className="space-y-4"
            >
              <div>
                <label className={LP_LABEL}>Type de mouvement</label>
                <select
                  value={movForm.movement_type}
                  onChange={(e) => setMovForm({ ...movForm, movement_type: e.target.value as any })}
                  className={LP_SELECT}
                >
                  <option value="in">Entrée en caisse (+)</option>
                  <option value="out">Sortie de caisse (-)</option>
                </select>
              </div>
              <LpCurrencySelector variant="compact" />
              <div>
                <label className={LP_LABEL}>Montant ({tenant.currency}) *</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={movForm.amount_xof || ''}
                  onChange={(e) => setMovForm({ ...movForm, amount_xof: Number(e.target.value) })}
                  placeholder="Ex : 5000"
                  className={`${LP_INPUT} tabular-nums`}
                />
              </div>
              <div>
                <label className={LP_LABEL}>Justification *</label>
                <input
                  type="text"
                  required
                  value={movForm.reason}
                  onChange={(e) => setMovForm({ ...movForm, reason: e.target.value })}
                  placeholder="Ex : Achat détergent, appoint monnaie..."
                  className={LP_INPUT}
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setMovModalOpen(false)} className={LP_BTN_SECONDARY}>
                  Annuler
                </button>
                <button type="submit" className={LP_BTN_PRIMARY}>
                  Enregistrer
                </button>
              </div>
            </form>
          )}
        </LpModal>

        {/* Modal clôture caisse */}
        <LpModal
          open={Boolean(closeModalSess)}
          onClose={() => setCloseModalSess(null)}
          title="Clôturer la session de caisse"
          subtitle="Comptez uniquement les espèces physiques dans votre tiroir"
          icon={<Lock className="w-5 h-5" />}
          maxWidth="md"
        >
          {closeModalSess && (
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
              className="space-y-4"
            >
              <div className="rounded-md bg-slate-50 border border-slate-300 p-4 text-xs space-y-1.5 tabular-nums">
                <div className="flex justify-between">
                  <span className="text-slate-600">Solde espèces théorique :</span>
                  <strong className="text-slate-900">{formatFCFA(closeModalSess.theoretical_cash_xof, tenant.currency)}</strong>
                </div>
                <div className="flex justify-between text-blue-700">
                  <span>Paiements numériques (hors tiroir) :</span>
                  <strong>{formatFCFA(closeModalSess.digital_payments_xof, tenant.currency)}</strong>
                </div>
              </div>
              <LpCurrencySelector variant="compact" />
              <div>
                <label className={LP_LABEL}>Espèces réellement comptées ({tenant.currency})</label>
                <input
                  type="number"
                  min={0}
                  required
                  value={countedCash}
                  onChange={(e) => setCountedCash(Math.max(0, Number(e.target.value)))}
                  className={`${LP_INPUT} font-bold tabular-nums`}
                />
                <div className="text-xs mt-1.5 font-semibold text-slate-600 tabular-nums">
                  Écart calculé : {formatFCFA(countedCash - closeModalSess.theoretical_cash_xof, tenant.currency)}
                </div>
              </div>
              <div>
                <label className={LP_LABEL}>Observation (si écart)</label>
                <textarea
                  rows={2}
                  value={discrepancyNote}
                  onChange={(e) => setDiscrepancyNote(e.target.value)}
                  placeholder="Justification éventuelle..."
                  className={LP_INPUT}
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setCloseModalSess(null)} className={LP_BTN_SECONDARY}>
                  Annuler
                </button>
                <button type="submit" className={LP_BTN_DARK}>
                  Confirmer la clôture
                </button>
              </div>
            </form>
          )}
        </LpModal>
      </div>
    );
  }

  // MODE PAIEMENTS, DETTES & REMBOURSEMENTS
  return (
    <div className="space-y-5">
      <LpPageHeader
        title="Paiements, dettes & remboursements"
        subtitle="Une dette client n’est jamais comptabilisée en recette tant que son encaissement n’est pas confirmé."
        actions={
          <div className="rounded-md bg-red-50 border border-red-200 px-4 py-2 text-right">
            <div className="text-[11px] font-semibold text-red-700">Créances clients en cours</div>
            <div className="text-base font-extrabold text-red-700 tabular-nums">
              {formatFCFA(totalReceivables, tenant.currency)}
            </div>
          </div>
        }
      />

      {actionError && <LpBanner tone="error" message={actionError} onClose={() => setActionError('')} />}

      <LpSegmentedTabs
        value={subTab}
        onChange={setSubTab}
        tabs={[
          { id: 'debts', label: 'Dettes clients', count: debts.length, icon: CreditCard },
          { id: 'payments', label: 'Encaissements', count: payments.length, icon: Wallet },
          { id: 'refunds', label: 'Remboursements', count: refunds.length, icon: RotateCcw },
        ]}
      />

      {subTab === 'debts' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: 'all', label: 'Toutes' },
              { id: 'recent', label: 'Récentes (≤ 7j)' },
              { id: 'old', label: 'Anciennes (> 7j)' },
              { id: 'partial', label: 'Partiellement payées' },
              { id: 'settled', label: 'Soldées' },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setDebtFilter(f.id)}
                className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  debtFilter === f.id
                    ? 'bg-[#EA580C] text-white'
                    : 'bg-white border border-slate-300 text-slate-600 hover:bg-slate-50'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className={`${LP_CARD} overflow-hidden`}>
            {debts.length === 0 ? (
              <LpEmptyState
                icon={<CreditCard className="w-5 h-5" />}
                title="Aucune créance pour ce filtre"
                description="Toutes les commandes filtrées sont réglées."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="bg-slate-50/80 border-b border-slate-300 text-xs font-semibold text-slate-500">
                      <th className="py-3 px-4">Commande</th>
                      <th className="py-3 px-4">Client</th>
                      <th className="py-3 px-4 text-right">Total</th>
                      <th className="py-3 px-4 text-right">Payé</th>
                      <th className="py-3 px-4 text-right">Solde restant</th>
                      <th className="py-3 px-4">Ancienneté</th>
                      <th className="py-3 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {debts.map((d) => (
                      <tr key={d.id} className="hover:bg-slate-50/70">
                        <td className="py-3.5 px-4 font-mono font-bold text-slate-900">{d.order_ref}</td>
                        <td className="py-3.5 px-4">
                          <div className="font-semibold text-slate-900">
                            {d.customer_first_name} {d.customer_last_name}
                          </div>
                          <div className="text-xs text-slate-500 tabular-nums">{d.customer_phone}</div>
                        </td>
                        <td className="py-3.5 px-4 text-right tabular-nums">
                          {formatFCFA(d.total_xof, tenant.currency)}
                        </td>
                        <td className="py-3.5 px-4 text-right text-emerald-700 font-semibold tabular-nums">
                          {formatFCFA(d.paid_xof, tenant.currency)}
                        </td>
                        <td className="py-3.5 px-4 text-right font-extrabold text-red-600 tabular-nums">
                          {formatFCFA(d.balance_xof, tenant.currency)}
                        </td>
                        <td className="py-3.5 px-4 text-xs text-slate-500 tabular-nums">{d.age_days} jour(s)</td>
                        <td className="py-3.5 px-4 text-right">
                          {d.balance_xof > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setPayModalOrder(d);
                                setPayAmount(d.balance_xof);
                              }}
                              className="rounded-md bg-[#EA580C] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#C2410C] transition-colors"
                            >
                              Encaisser
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'payments' && (
        <div className={`${LP_CARD} overflow-hidden`}>
          {payments.length === 0 ? (
            <LpEmptyState icon={<Wallet className="w-5 h-5" />} title="Aucun encaissement enregistré" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-slate-50/80 border-b border-slate-300 text-slate-500 font-semibold">
                    <th className="py-3 px-4">Réf. paiement</th>
                    <th className="py-3 px-4">Origine & commande</th>
                    <th className="py-3 px-4">Client</th>
                    <th className="py-3 px-4">Mode</th>
                    <th className="py-3 px-4 text-right">Montant</th>
                    <th className="py-3 px-4">Caissier & date</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {payments.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono font-bold text-slate-900">{p.payment_ref}</td>
                      <td className="py-3 px-4">
                        <span
                          className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                            p.source_type === 'boutique' ? 'bg-blue-50 text-blue-700' : 'bg-orange-50 text-[#EA580C]'
                          }`}
                        >
                          {p.source_type === 'boutique' ? 'Boutique' : 'Pressing'}
                        </span>{' '}
                        <span className="font-semibold text-slate-700 ml-1">{p.order_ref || '—'}</span>
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-800">
                        {p.customer_first_name} {p.customer_last_name}
                      </td>
                      <td className="py-3 px-4">
                        <div>{PAYMENT_METHOD_LABELS[p.method] || p.method}</div>
                        {p.external_ref && <div className="text-[11px] text-slate-400">Réf : {p.external_ref}</div>}
                      </td>
                      <td className="py-3 px-4 text-right font-bold text-emerald-700 tabular-nums">
                        {formatFCFA(p.amount_xof, tenant.currency)}
                      </td>
                      <td className="py-3 px-4 text-slate-500 tabular-nums">
                        {p.cashier_name} · {formatDateFr(p.created_at, true)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        {p.order_id && actor.permissions.manage_refunds && (
                          <button
                            type="button"
                            onClick={() => {
                              setRefundModal(p);
                              setRefundAmount(p.amount_xof);
                            }}
                            className="rounded-md border border-red-200 px-2.5 py-1 text-[11px] font-semibold text-red-600 hover:bg-red-50 transition-colors"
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
        </div>
      )}

      {subTab === 'refunds' && (
        <div className={`${LP_CARD} overflow-hidden`}>
          {refunds.length === 0 ? (
            <LpEmptyState icon={<RotateCcw className="w-5 h-5" />} title="Aucun remboursement enregistré" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-slate-50/80 border-b border-slate-300 text-slate-500 font-semibold">
                    <th className="py-3 px-4">Référence</th>
                    <th className="py-3 px-4">Commande</th>
                    <th className="py-3 px-4 text-right">Montant</th>
                    <th className="py-3 px-4">Motif</th>
                    <th className="py-3 px-4">Par & date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {refunds.map((r: any) => (
                    <tr key={r.id}>
                      <td className="py-3 px-4 font-mono font-bold text-slate-900">{r.refund_ref}</td>
                      <td className="py-3 px-4 font-semibold">{r.order_ref}</td>
                      <td className="py-3 px-4 text-right font-bold text-red-600 tabular-nums">
                        {formatFCFA(r.amount_xof, tenant.currency)}
                      </td>
                      <td className="py-3 px-4 text-slate-700">{r.reason}</td>
                      <td className="py-3 px-4 text-slate-500 tabular-nums">
                        {r.actor_name} · {formatDateFr(r.created_at, true)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Modal Encaissement */}
      <LpModal
        open={Boolean(payModalOrder)}
        onClose={() => setPayModalOrder(null)}
        title={`Encaisser — ${payModalOrder?.order_ref || ''}`}
        subtitle={
          payModalOrder
            ? `Solde maximal : ${formatFCFA(payModalOrder.balance_xof, tenant.currency)}`
            : ''
        }
        icon={<CreditCard className="w-5 h-5" />}
        maxWidth="md"
      >
        {payModalOrder && (
          <form onSubmit={handleRecordPayment} className="space-y-4">
            <LpCurrencySelector variant="compact" />
            <div>
              <label className={LP_LABEL}>Montant à encaisser ({tenant.currency}) *</label>
              <input
                type="number"
                min={1}
                max={payModalOrder.balance_xof}
                required
                value={payAmount}
                onChange={(e) => setPayAmount(Math.max(1, Number(e.target.value)))}
                className={`${LP_INPUT} font-bold tabular-nums`}
              />
            </div>
            <div>
              <label className={LP_LABEL}>Mode de paiement</label>
              <select value={payMethod} onChange={(e) => setPayMethod(e.target.value)} className={LP_SELECT}>
                {Object.entries(PAYMENT_METHOD_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={LP_LABEL}>Référence de transaction (Mobile Money / Virement)</label>
              <input
                type="text"
                value={payRef}
                onChange={(e) => setPayRef(e.target.value)}
                placeholder="Ex : OM-202612-8891"
                className={LP_INPUT}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setPayModalOrder(null)} className={LP_BTN_SECONDARY}>
                Annuler
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center justify-center gap-1.5 rounded-md bg-emerald-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors disabled:opacity-50"
              >
                <CheckCircle2 className="w-4 h-4" />
                {saving ? 'Enregistrement...' : 'Confirmer le paiement'}
              </button>
            </div>
          </form>
        )}
      </LpModal>

      {/* Modal Remboursement */}
      <LpModal
        open={Boolean(refundModal)}
        onClose={() => setRefundModal(null)}
        title="Enregistrer un remboursement"
        subtitle={refundModal ? `Paiement ${refundModal.payment_ref}` : ''}
        icon={<RotateCcw className="w-5 h-5" />}
        maxWidth="md"
      >
        {refundModal && (
          <form onSubmit={handleRefund} className="space-y-4">
            <LpCurrencySelector variant="compact" />
            <div>
              <label className={LP_LABEL}>Montant ({tenant.currency}) *</label>
              <input
                type="number"
                min={1}
                max={refundModal.amount_xof}
                required
                value={refundAmount}
                onChange={(e) => setRefundAmount(Number(e.target.value))}
                className={`${LP_INPUT} font-bold tabular-nums`}
              />
            </div>
            <div>
              <label className={LP_LABEL}>Motif obligatoire *</label>
              <textarea
                required
                rows={2}
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
                placeholder="Raison du remboursement..."
                className={LP_INPUT}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setRefundModal(null)} className={LP_BTN_SECONDARY}>
                Annuler
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-md bg-red-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-red-700 transition-colors disabled:opacity-50"
              >
                Confirmer le remboursement
              </button>
            </div>
          </form>
        )}
      </LpModal>
    </div>
  );
};
