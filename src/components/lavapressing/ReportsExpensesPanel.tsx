import React, { useEffect, useMemo, useState } from 'react';
import { BarChart3, Download, FileSpreadsheet, Plus, Receipt, RefreshCw, Trash2 } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { lavaPressingApi } from '../../services/lavaPressingApi';
import { EXPENSE_CATEGORIES, PAYMENT_METHOD_LABELS, formatDateFr, formatFCFA } from './assets';
import { LpModal } from './LpModal';
import {
  LP_BTN_PRIMARY,
  LP_BTN_SECONDARY,
  LP_CARD,
  LP_INPUT,
  LP_LABEL,
  LP_SELECT,
  LpBanner,
  LpChartTooltip,
  LpCurrencySelector,
  LpDateInput,
  LpEmptyState,
  LpPageHeader,
} from './LpUi';
import { exportRowsToSpreadsheet } from './printDocuments';
import { LpTenant } from './types';

interface ReportsExpensesPanelProps {
  tenant: LpTenant;
  period: string;
  mode: 'expenses' | 'reports';
}

const formatCompactAxis = (val: number) => {
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}M`;
  if (val >= 1_000) return `${Math.round(val / 1_000)}k`;
  return String(val);
};

export const ReportsExpensesPanel: React.FC<ReportsExpensesPanelProps> = ({ tenant, period, mode }) => {
  const [expenses, setExpenses] = useState<any[]>([]);
  const [report, setReport] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState('');
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const [expForm, setExpForm] = useState({
    category: EXPENSE_CATEGORIES[0],
    amount_xof: 0,
    expense_date: new Date().toISOString().slice(0, 10),
    payment_method: 'cash',
    description: '',
  });

  const load = async () => {
    setLoading(true);
    try {
      if (mode === 'expenses') {
        const res = await lavaPressingApi.listExpenses();
        setExpenses(res.expenses || []);
      } else {
        const res = await lavaPressingApi.getFinancialReport(period);
        setReport(res);
      }
    } catch {
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [mode, period]);

  const filteredExpenses = useMemo(() => {
    if (!categoryFilter) return expenses;
    return expenses.filter((e) => e.category === categoryFilter);
  }, [expenses, categoryFilter]);

  if (mode === 'expenses') {
    const totalExpenses = filteredExpenses.reduce((s, e) => s + Number(e.amount_xof || 0), 0);

    return (
      <div className="space-y-6">
        <LpPageHeader
          title="Gestion des dépenses"
          subtitle="Enregistrez vos charges d’exploitation pour obtenir un calcul fiable du bénéfice estimé."
          actions={
            <>
              <div className="rounded-md bg-[#13293D] text-white px-4 py-2 text-right">
                <div className="text-[10px] font-medium text-slate-400 leading-none">Total affiché</div>
                <div className="text-sm font-extrabold text-[#FB923C] tabular-nums mt-0.5">
                  {formatFCFA(totalExpenses, tenant.currency)}
                </div>
              </div>
              <button type="button" onClick={() => setExpenseModalOpen(true)} className={LP_BTN_PRIMARY}>
                <Plus className="w-4 h-4" />
                Nouvelle dépense
              </button>
              <button
                type="button"
                onClick={load}
                className="p-2.5 rounded-md border border-slate-300 bg-white text-slate-600 hover:bg-slate-50 transition-colors"
                title="Actualiser"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </>
          }
        />

        {successMsg && <LpBanner tone="success" message={successMsg} onClose={() => setSuccessMsg('')} />}
        {actionError && <LpBanner tone="error" message={actionError} onClose={() => setActionError('')} />}

        <div className={`${LP_CARD} overflow-hidden`}>
          <div className="p-4 border-b border-slate-300 flex flex-wrap items-center justify-between gap-3 bg-slate-50/60">
            <div className="text-xs font-semibold text-slate-600 tabular-nums">
              {filteredExpenses.length} écriture(s) de dépense
            </div>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className={`${LP_SELECT} w-auto min-w-[200px] py-2`}
            >
              <option value="">Toutes les catégories</option>
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-300 text-slate-500 font-semibold">
                  <th className="py-3 px-5">Date</th>
                  <th className="py-3 px-5">Catégorie</th>
                  <th className="py-3 px-5">Description</th>
                  <th className="py-3 px-5">Mode</th>
                  <th className="py-3 px-5 text-right">Montant</th>
                  <th className="py-3 px-5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredExpenses.length === 0 ? (
                  <tr>
                    <td colSpan={6}>
                      <LpEmptyState
                        icon={<Receipt className="w-5 h-5" />}
                        title="Aucune dépense enregistrée"
                        description="Ajoutez vos factures (eau, électricité, lessive, loyer, salaires...) pour suivre vos marges."
                        action={
                          <button type="button" onClick={() => setExpenseModalOpen(true)} className={LP_BTN_PRIMARY}>
                            <Plus className="w-4 h-4" />
                            Nouvelle dépense
                          </button>
                        }
                      />
                    </td>
                  </tr>
                ) : (
                  filteredExpenses.map((ex: any) => (
                    <tr key={ex.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3.5 px-5 font-semibold text-slate-900 tabular-nums">
                        {formatDateFr(ex.expense_date)}
                      </td>
                      <td className="py-3.5 px-5">
                        <span className="rounded-md bg-slate-100 px-2.5 py-1 font-semibold text-slate-700">
                          {ex.category}
                        </span>
                      </td>
                      <td className="py-3.5 px-5 text-slate-600">{ex.description || '—'}</td>
                      <td className="py-3.5 px-5 text-slate-500">
                        {PAYMENT_METHOD_LABELS[ex.payment_method] || ex.payment_method || 'Espèces'}
                      </td>
                      <td className="py-3.5 px-5 text-right font-bold text-red-600 tabular-nums">
                        {formatFCFA(ex.amount_xof, tenant.currency)}
                      </td>
                      <td className="py-3.5 px-5 text-right">
                        {confirmDeleteId === ex.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={async () => {
                                await lavaPressingApi.deleteExpense(ex.id);
                                setConfirmDeleteId(null);
                                load();
                              }}
                              className="rounded-md bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-red-700"
                            >
                              Confirmer
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded-md border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                            >
                              Annuler
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(ex.id)}
                            className="p-1.5 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                            title="Supprimer cette dépense"
                          >
                            <Trash2 className="w-4 h-4" />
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

        <LpModal
          open={expenseModalOpen}
          onClose={() => setExpenseModalOpen(false)}
          title="Enregistrer une dépense"
          subtitle="Saisissez une charge d’exploitation pour la déduire du résultat estimé."
          icon={<Receipt className="w-5 h-5" />}
          maxWidth="md"
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setSubmitting(true);
              setActionError('');
              try {
                await lavaPressingApi.createExpense(expForm);
                setExpForm((prev) => ({ ...prev, amount_xof: 0, description: '' }));
                setExpenseModalOpen(false);
                setSuccessMsg('Dépense enregistrée.');
                window.setTimeout(() => setSuccessMsg(''), 2600);
                await load();
              } catch (err: any) {
                setActionError(err?.message || 'Erreur lors de la création de la dépense.');
              } finally {
                setSubmitting(false);
              }
            }}
            className="space-y-4"
          >
            <div>
              <label className={LP_LABEL}>Catégorie *</label>
              <select
                value={expForm.category}
                onChange={(e) => setExpForm({ ...expForm, category: e.target.value })}
                className={LP_SELECT}
              >
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <LpCurrencySelector variant="compact" />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={LP_LABEL}>Montant ({tenant.currency}) *</label>
                <input
                  type="number"
                  required
                  min={1}
                  value={expForm.amount_xof || ''}
                  onChange={(e) => setExpForm({ ...expForm, amount_xof: Number(e.target.value) })}
                  placeholder="Ex : 15000"
                  className={`${LP_INPUT} tabular-nums`}
                />
              </div>
              <div>
                <label className={LP_LABEL}>Date</label>
                <LpDateInput
                  value={expForm.expense_date}
                  onChange={(val) => setExpForm({ ...expForm, expense_date: val })}
                />
              </div>
            </div>
            <div>
              <label className={LP_LABEL}>Mode de règlement</label>
              <select
                value={expForm.payment_method}
                onChange={(e) => setExpForm({ ...expForm, payment_method: e.target.value })}
                className={LP_SELECT}
              >
                {Object.entries(PAYMENT_METHOD_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={LP_LABEL}>Description / fournisseur</label>
              <textarea
                rows={3}
                value={expForm.description}
                onChange={(e) => setExpForm({ ...expForm, description: e.target.value })}
                placeholder="Ex : Facture CIE, achat bidons de lessive..."
                className={LP_INPUT}
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button type="button" onClick={() => setExpenseModalOpen(false)} className={LP_BTN_SECONDARY}>
                Annuler
              </button>
              <button type="submit" disabled={submitting} className={LP_BTN_PRIMARY}>
                {submitting ? 'Enregistrement...' : 'Enregistrer la dépense'}
              </button>
            </div>
          </form>
        </LpModal>
      </div>
    );
  }

  // MODE RAPPORTS FINANCIERS
  const sum = report?.summary || {};
  const handleExport = (fmt: 'csv' | 'xlsx') => {
    const rows = [
      { Indicateur: 'Période', Valeur: `${report?.from || ''} au ${report?.to || ''}` },
      { Indicateur: 'Chiffre d’affaires total facturé', Valeur: sum.turnover_total_xof || 0 },
      { Indicateur: 'CA Pressing facturé', Valeur: sum.pressing_billed_xof || 0 },
      { Indicateur: 'CA Boutique facturé', Valeur: sum.boutique_billed_xof || 0 },
      { Indicateur: 'Paiements réellement encaissés', Valeur: sum.collected_total_xof || 0 },
      { Indicateur: 'Remboursements', Valeur: sum.refunds_xof || 0 },
      { Indicateur: 'Encaissements nets', Valeur: sum.net_collected_xof || 0 },
      { Indicateur: 'Créances clients (dettes non encaissées)', Valeur: sum.receivables_xof || 0 },
      { Indicateur: 'Dépenses d’exploitation', Valeur: sum.expenses_xof || 0 },
      { Indicateur: 'Coût d’achat marchandises boutique', Valeur: sum.boutique_cogs_xof || 0 },
      { Indicateur: 'Bénéfice estimé', Valeur: sum.estimated_profit_xof || 0 },
    ];
    exportRowsToSpreadsheet(rows, `rapport-financier-${tenant.slug}`, fmt);
  };

  const methodChart = (report?.payments_by_method || []).map((m: any) => ({
    name: PAYMENT_METHOD_LABELS[m.method] || m.method,
    total: Number(m.total_xof || 0),
  }));

  const topServices = (report?.top_services || []).slice(0, 5);
  const maxServiceTotal = Math.max(1, ...topServices.map((s: any) => Number(s.total_xof || 0)));
  const topCustomers = (report?.top_customers || []).slice(0, 5);

  return (
    <div className="space-y-6">
      <LpPageHeader
        title="Rapports financiers"
        subtitle={`Période du ${report?.from || '—'} au ${report?.to || '—'} · Synthèse comptable en temps réel`}
        actions={
          <>
            <button type="button" onClick={() => handleExport('csv')} className={LP_BTN_SECONDARY}>
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={() => handleExport('xlsx')}
              className="inline-flex items-center justify-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Export Excel (.xlsx)
            </button>
            <button
              type="button"
              onClick={load}
              className="p-2.5 rounded-md border border-slate-300 bg-white text-slate-600 hover:bg-slate-50 transition-colors"
              title="Actualiser"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {[
          {
            label: 'Chiffre d’affaires généré',
            val: sum.turnover_total_xof,
            sub: `Pressing ${formatFCFA(sum.pressing_billed_xof, tenant.currency)} · Boutique ${formatFCFA(sum.boutique_billed_xof, tenant.currency)}`,
            color: 'text-slate-900',
          },
          {
            label: 'Encaissements nets réels',
            val: sum.net_collected_xof,
            sub: `Brut ${formatFCFA(sum.collected_total_xof, tenant.currency)} − Remb. ${formatFCFA(sum.refunds_xof, tenant.currency)}`,
            color: 'text-emerald-700',
          },
          {
            label: 'Créances clients',
            val: sum.receivables_xof,
            sub: 'Soldes restants non encaissés',
            color: 'text-red-600',
          },
          {
            label: 'Bénéfice estimé',
            val: sum.estimated_profit_xof,
            sub: `Après dépenses (${formatFCFA(sum.expenses_xof, tenant.currency)}) et coût achats`,
            color: Number(sum.estimated_profit_xof || 0) >= 0 ? 'text-[#EA580C]' : 'text-red-700',
          },
        ].map((c) => (
          <div key={c.label} className={`${LP_CARD} p-5`}>
            <div className="text-xs font-medium text-slate-500">{c.label}</div>
            <div className={`text-2xl font-extrabold mt-1.5 tabular-nums tracking-tight ${c.color}`}>
              {formatFCFA(c.val || 0, tenant.currency)}
            </div>
            <div className="text-[11px] text-slate-500 mt-1.5 tabular-nums leading-snug">{c.sub}</div>
          </div>
        ))}
      </div>

      {sum.profit_basis_note && (
        <div className="rounded-md bg-slate-50 border border-slate-300 px-4 py-3 text-xs text-slate-600 flex items-center gap-2.5">
          <Receipt className="w-4 h-4 text-[#EA580C] shrink-0" />
          <span>{sum.profit_basis_note}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className={`${LP_CARD} p-5`}>
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Encaissements par mode de paiement</h3>
              <p className="text-xs text-slate-500 mt-0.5">Répartition nette des recettes encaissées</p>
            </div>
            <BarChart3 className="w-4 h-4 text-[#EA580C]" />
          </div>
          {methodChart.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-xs text-slate-400">
              Aucune transaction sur cette période.
            </div>
          ) : (
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={methodChart} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                  <XAxis
                    dataKey="name"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    dy={6}
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={formatCompactAxis}
                    tick={{ fontSize: 11, fill: '#64748B' }}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(234, 88, 12, 0.06)' }}
                    content={
                      <LpChartTooltip
                        labelMap={{ total: 'Encaissé' }}
                        formatValue={(v) => formatFCFA(v, tenant.currency)}
                      />
                    }
                  />
                  <Bar dataKey="total" name="Encaissé" fill="#EA580C" radius={[8, 8, 0, 0]} maxBarSize={44} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className={`${LP_CARD} p-5 space-y-5`}>
          <div>
            <h3 className="text-sm font-bold text-slate-900">Meilleurs services</h3>
            <p className="text-xs text-slate-500 mt-0.5">Contribution par type de prestation</p>
            <div className="mt-4 space-y-3">
              {topServices.length === 0 ? (
                <p className="text-xs text-slate-400 py-4 text-center">Pas encore de données services.</p>
              ) : (
                topServices.map((s: any, idx: number) => {
                  const pct = Math.max(6, Math.round((Number(s.total_xof || 0) / maxServiceTotal) * 100));
                  return (
                    <div key={idx} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-800">{s.service_name}</span>
                        <span className="font-bold text-slate-900 tabular-nums">
                          {s.qty} pcs · {formatFCFA(s.total_xof, tenant.currency)}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-[2px] bg-slate-100 overflow-hidden">
                        <div className="h-full rounded-[2px] bg-[#EA580C]" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {topCustomers.length > 0 && (
            <div className="pt-4 border-t border-slate-300 space-y-2.5">
              <div className="text-xs font-bold text-slate-700">Clients les plus fidèles</div>
              <div className="divide-y divide-slate-200">
                {topCustomers.map((c: any) => (
                  <div key={c.id} className="flex items-center justify-between py-2 text-xs">
                    <span className="text-slate-700 font-medium">
                      {c.first_name} {c.last_name}{' '}
                      <span className="text-slate-400 tabular-nums">({c.orders_count} cmd)</span>
                    </span>
                    <strong className="text-emerald-700 tabular-nums">{formatFCFA(c.total_xof, tenant.currency)}</strong>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
