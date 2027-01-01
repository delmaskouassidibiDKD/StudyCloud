import React, { useEffect, useState } from 'react';
import { BarChart3, Download, FileSpreadsheet, Plus, Receipt, RefreshCw, Trash2 } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { lavaPressingApi } from '../../services/lavaPressingApi';
import { EXPENSE_CATEGORIES, PAYMENT_METHOD_LABELS, formatDateFr, formatFCFA } from './assets';
import { exportRowsToSpreadsheet } from './printDocuments';
import { LpTenant } from './types';

interface ReportsExpensesPanelProps {
  tenant: LpTenant;
  period: string;
  mode: 'expenses' | 'reports';
}

export const ReportsExpensesPanel: React.FC<ReportsExpensesPanelProps> = ({ tenant, period, mode }) => {
  const [expenses, setExpenses] = useState<any[]>([]);
  const [report, setReport] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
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

  if (mode === 'expenses') {
    const totalExpenses = expenses.reduce((s, e) => s + Number(e.amount_xof || 0), 0);
    return (
      <div className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-[#172033]">Gestion des dépenses</h1>
            <p className="text-sm text-slate-500">
              Enregistrez vos charges d’exploitation pour obtenir un calcul fiable du bénéfice estimé.
            </p>
          </div>
          <div className="rounded-xl bg-[#0F172A] text-white px-4 py-2 text-right">
            <div className="text-[11px] text-slate-400">Total dépenses enregistrées</div>
            <div className="text-lg font-extrabold text-[#FB923C] tabular-nums">{formatFCFA(totalExpenses, tenant.currency)}</div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await lavaPressingApi.createExpense(expForm);
              setExpForm((prev) => ({ ...prev, amount_xof: 0, description: '' }));
              load();
            }}
            className="rounded-xl bg-white border border-slate-200 p-5 space-y-3 h-fit"
          >
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Plus className="w-4 h-4 text-[#F97316]" />
              Nouvelle dépense
            </h3>
            <select
              value={expForm.category}
              onChange={(e) => setExpForm({ ...expForm, category: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white"
            >
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                required
                min={1}
                value={expForm.amount_xof || ''}
                onChange={(e) => setExpForm({ ...expForm, amount_xof: Number(e.target.value) })}
                placeholder={`Montant (${tenant.currency})`}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="date"
                value={expForm.expense_date}
                onChange={(e) => setExpForm({ ...expForm, expense_date: e.target.value })}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <select
              value={expForm.payment_method}
              onChange={(e) => setExpForm({ ...expForm, payment_method: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white"
            >
              {Object.entries(PAYMENT_METHOD_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <textarea
              rows={2}
              value={expForm.description}
              onChange={(e) => setExpForm({ ...expForm, description: e.target.value })}
              placeholder="Description / fournisseur..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <button type="submit" className="w-full rounded-xl bg-[#F97316] py-2.5 text-xs font-semibold text-white">
              Enregistrer la dépense
            </button>
          </form>

          <div className="lg:col-span-2 rounded-xl bg-white border border-slate-200 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase">
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Catégorie</th>
                  <th className="py-3 px-4">Description</th>
                  <th className="py-3 px-4">Montant</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {expenses.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-slate-500">
                      Aucune dépense enregistrée.
                    </td>
                  </tr>
                ) : (
                  expenses.map((ex: any) => (
                    <tr key={ex.id}>
                      <td className="py-3 px-4 font-semibold">{formatDateFr(ex.expense_date)}</td>
                      <td className="py-3 px-4">
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-semibold text-slate-700">
                          {ex.category}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-slate-600">{ex.description || '—'}</td>
                      <td className="py-3 px-4 font-bold text-red-600 tabular-nums">{formatFCFA(ex.amount_xof, tenant.currency)}</td>
                      <td className="py-3 px-4 text-right">
                        {confirmDeleteId === ex.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={async () => {
                                await lavaPressingApi.deleteExpense(ex.id);
                                setConfirmDeleteId(null);
                                load();
                              }}
                              className="rounded-md bg-red-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-red-700"
                            >
                              Supprimer
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded-md border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                            >
                              Annuler
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(ex.id)}
                            className="p-1.5 text-slate-400 hover:text-red-600 transition-colors"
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

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#172033]">Rapports financiers</h1>
          <p className="text-sm text-slate-500 tabular-nums">
            Période : {report?.from || '—'} → {report?.to || '—'} · Synthèse comptable à jour
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => handleExport('csv')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => handleExport('xlsx')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#16A34A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            <FileSpreadsheet className="w-4 h-4" />
            Export Excel (.xlsx)
          </button>
          <button type="button" onClick={load} className="p-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50">
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Synthèse financière stricte */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {[
          { label: 'Chiffre d’affaires généré', val: sum.turnover_total_xof, sub: `Pressing ${formatFCFA(sum.pressing_billed_xof, tenant.currency)} · Boutique ${formatFCFA(sum.boutique_billed_xof, tenant.currency)}`, color: 'text-slate-900' },
          { label: 'Encaissements nets réels', val: sum.net_collected_xof, sub: `Brut ${formatFCFA(sum.collected_total_xof, tenant.currency)} − Remb. ${formatFCFA(sum.refunds_xof, tenant.currency)}`, color: 'text-emerald-700' },
          { label: 'Créances clients (non encaissées)', val: sum.receivables_xof, sub: 'Hors recettes encaissées', color: 'text-red-600' },
          { label: 'Bénéfice estimé', val: sum.estimated_profit_xof, sub: `Après dépenses (${formatFCFA(sum.expenses_xof, tenant.currency)}) et coût achats`, color: Number(sum.estimated_profit_xof || 0) >= 0 ? 'text-[#EA580C]' : 'text-red-700' },
        ].map((c) => (
          <div key={c.label} className="rounded-xl bg-white border border-slate-200 p-5">
            <div className="text-xs font-medium text-slate-500">{c.label}</div>
            <div className={`text-2xl font-extrabold mt-1 tabular-nums ${c.color}`}>{formatFCFA(c.val || 0, tenant.currency)}</div>
            <div className="text-[11px] text-slate-500 mt-1 tabular-nums">{c.sub}</div>
          </div>
        ))}
      </div>

      {sum.profit_basis_note && (
        <div className="rounded-xl bg-slate-50 border border-slate-200 px-4 py-2.5 text-xs text-slate-600 flex items-center gap-2">
          <Receipt className="w-4 h-4 text-[#F97316] shrink-0" />
          <span>{sum.profit_basis_note}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-xl bg-white border border-slate-200 p-5">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2 mb-4">
            <BarChart3 className="w-4 h-4 text-[#F97316]" />
            Encaissements par mode de paiement
          </h3>
          {methodChart.length === 0 ? (
            <div className="h-52 flex items-center justify-center text-xs text-slate-400">Aucune transaction sur cette période.</div>
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={methodChart}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(v: any) => formatFCFA(Number(v), tenant.currency)} />
                  <Bar dataKey="total" fill="#F97316" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="rounded-xl bg-white border border-slate-200 p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900">Meilleurs services & clients fidèles</h3>
          <div className="space-y-2">
            {(report?.top_services || []).slice(0, 5).map((s: any, idx: number) => (
              <div key={idx} className="flex items-center justify-between text-xs py-1.5 border-b border-slate-100">
                <span className="font-semibold text-slate-800">{s.service_name}</span>
                <span className="font-bold text-slate-900">
                  {s.qty} pcs • {formatFCFA(s.total_xof, tenant.currency)}
                </span>
              </div>
            ))}
            {(report?.top_services || []).length === 0 && (
              <p className="text-xs text-slate-400">Pas encore de données services.</p>
            )}
          </div>
          {(report?.top_customers || []).length > 0 && (
            <div className="pt-2 space-y-1.5">
              <div className="text-xs font-bold uppercase text-slate-500">Clients les plus fidèles</div>
              {report.top_customers.slice(0, 5).map((c: any) => (
                <div key={c.id} className="flex items-center justify-between text-xs">
                  <span>
                    {c.first_name} {c.last_name} ({c.orders_count} cmd)
                  </span>
                  <strong className="text-emerald-700">{formatFCFA(c.total_xof, tenant.currency)}</strong>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
