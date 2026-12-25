import React, { useMemo, useState } from 'react';
import {
  ArrowDownRight,
  Calendar,
  Check,
  Edit3,
  Plus,
  Printer,
  RefreshCw,
  Trash2,
  Wallet,
} from 'lucide-react';
import { studyHrApi } from '../../services/studyHrApi';
import {
  EmployeeAvatar,
  EmptyState,
  Field,
  HrModal,
  KpiCard,
  Panel,
  SectionHeader,
  StatusBadge,
  btnPrimary,
  btnSecondary,
  formatCurrency,
  formatDateFr,
  inputCls,
  buildPrintHeaderHtml,
  escapeHtml,
  openPrintHtml,
} from './StudyHrUi';
import type { StudyHrEmployee, StudyHrPayrollVariable, StudyHrWorkspacePayload } from './types';

interface AxioPayrollViewProps {
  tenantId: string;
  workspace: StudyHrWorkspacePayload;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

export const AxioPayrollView: React.FC<AxioPayrollViewProps> = ({
  tenantId,
  workspace,
  onRefresh,
  onNotify,
}) => {
  const currency = workspace.organization.currency || 'XOF';
  const [periodMonth, setPeriodMonth] = useState((workspace.serverLocalDate || new Date().toISOString().slice(0, 10)).slice(0, 7));
  const [generating, setGenerating] = useState(false);

  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editEmpId, setEditEmpId] = useState('');
  const [editBase, setEditBase] = useState('0');
  const [editBonus, setEditBonus] = useState('0');
  const [editAllowance, setEditAllowance] = useState('0');
  const [editDeduction, setEditDeduction] = useState('0');
  const [editNotes, setEditNotes] = useState('');
  const [editStatus, setEditStatus] = useState<'draft' | 'paid'>('draft');
  const [saving, setSaving] = useState(false);

  const empById = useMemo(() => new Map(workspace.employees.map((e) => [e.id, e])), [workspace.employees]);

  const monthRows = useMemo(
    () => workspace.payrollVariables.filter((p) => p.periodMonth === periodMonth),
    [workspace.payrollVariables, periodMonth]
  );

  const totals = useMemo(() => {
    const gross = monthRows.reduce((s, r) => s + Number(r.baseSalary || 0) + Number(r.bonusAmount || 0) + Number(r.allowanceAmount || 0) + Number(r.overtimeAmount || 0), 0);
    const ded = monthRows.reduce((s, r) => s + Number(r.deductionAmount || 0), 0);
    const net = monthRows.reduce((s, r) => s + Number(r.netEstimate || 0), 0);
    const paid = monthRows
      .filter((r) => r.status === 'paid' || r.status === 'validated' || r.status === 'locked')
      .reduce((s, r) => s + Number(r.netEstimate || 0), 0);
    return { gross, ded, net, paid, remaining: Math.max(0, net - paid) };
  }, [monthRows]);

  const handleGenerateMonth = async () => {
    setGenerating(true);
    try {
      const res = await studyHrApi.upsertPayroll(tenantId, { mode: 'generate', periodMonth });
      await onRefresh();
      onNotify(`${res.generated || 0} fiche(s) préparée(s) pour ${periodMonth}.`);
    } catch (err: any) {
      onNotify(err?.message || 'Erreur lors de la préparation.', 'error');
    } finally {
      setGenerating(false);
    }
  };

  const openEditRow = (emp: StudyHrEmployee | null, existing?: StudyHrPayrollVariable) => {
    setEditEmpId(existing?.employeeId || emp?.id || workspace.employees[0]?.id || '');
    setEditBase(String(existing?.baseSalary ?? emp?.baseSalary ?? 0));
    setEditBonus(String(existing?.bonusAmount ?? 0));
    setEditAllowance(String(existing?.allowanceAmount ?? 0));
    setEditDeduction(String(existing?.deductionAmount ?? 0));
    setEditNotes(existing?.notes || '');
    setEditStatus(existing?.status === 'paid' || existing?.status === 'validated' ? 'paid' : 'draft');
    setEditModalOpen(true);
  };

  const handleSaveRow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editEmpId) return;
    setSaving(true);
    try {
      await studyHrApi.upsertPayroll(tenantId, {
        employeeId: editEmpId,
        periodMonth,
        baseSalary: Number(editBase) || 0,
        bonusAmount: Number(editBonus) || 0,
        allowanceAmount: Number(editAllowance) || 0,
        overtimeAmount: 0,
        deductionAmount: Number(editDeduction) || 0,
        notes: editNotes,
        status: editStatus,
        currency,
      });
      setEditModalOpen(false);
      await onRefresh();
      onNotify('Fiche de salaire enregistrée.');
    } catch (err: any) {
      onNotify(err?.message || 'Erreur enregistrement paie.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePaid = async (row: StudyHrPayrollVariable, recordInCashflow = false) => {
    const isPaid = row.status === 'paid' || row.status === 'validated' || row.status === 'locked';
    const nextStatus = isPaid ? 'draft' : 'paid';
    try {
      await studyHrApi.upsertPayroll(tenantId, {
        employeeId: row.employeeId,
        periodMonth: row.periodMonth,
        baseSalary: row.baseSalary,
        bonusAmount: row.bonusAmount,
        allowanceAmount: row.allowanceAmount,
        overtimeAmount: row.overtimeAmount,
        deductionAmount: row.deductionAmount,
        notes: row.notes,
        status: nextStatus,
        currency: row.currency || currency,
      });
      if (recordInCashflow && nextStatus === 'paid') {
        const emp = empById.get(row.employeeId);
        await studyHrApi.createFinanceEntry(tenantId, {
          kind: 'expense',
          category: 'Salaires',
          title: `Salaire ${row.periodMonth} — ${emp ? `${emp.firstName} ${emp.lastName}` : 'Employé'}`,
          amount: row.netEstimate,
          currency: row.currency || currency,
          entryDate: new Date().toISOString().slice(0, 10),
          paymentMethod: 'Virement / Espèces',
          employeeId: row.employeeId,
          notes: row.notes || `Règlement salaire ${row.periodMonth}`,
        });
      }
      await onRefresh();
      onNotify(recordInCashflow ? 'Salaire marqué payé et enregistré en caisse.' : nextStatus === 'paid' ? 'Salaire marqué Payé.' : 'Statut remis À payer.');
    } catch (err: any) {
      onNotify(err?.message || 'Action impossible.', 'error');
    }
  };

  const printPayslip = (row: StudyHrPayrollVariable) => {
    const emp = empById.get(row.employeeId);
    const empName = emp ? `${emp.firstName} ${emp.lastName}` : 'Collaborateur';
    const html = `
      ${buildPrintHeaderHtml(
        workspace.organization,
        `Reçu / Bulletin de Salaire — ${row.periodMonth}`,
        `${workspace.organization.name} · Émis le ${formatDateFr(new Date().toISOString().slice(0, 10))}`
      )}
      <div class="grid">
        <div class="kv"><span>Employé</span><strong>${escapeHtml(empName)}</strong></div>
        <div class="kv"><span>Matricule & Poste</span><strong>${escapeHtml(emp?.matricule || '—')} · ${escapeHtml(emp?.jobTitle || '—')}</strong></div>
      </div>
      <table>
        <thead><tr><th>Rubrique</th><th class="num">Montant</th></tr></thead>
        <tbody>
          <tr><td>Salaire de base</td><td class="num">${escapeHtml(formatCurrency(row.baseSalary, row.currency || currency))}</td></tr>
          <tr><td>Primes</td><td class="num">+ ${escapeHtml(formatCurrency(row.bonusAmount, row.currency || currency))}</td></tr>
          <tr><td>Indemnités / Transport</td><td class="num">+ ${escapeHtml(formatCurrency(row.allowanceAmount + row.overtimeAmount, row.currency || currency))}</td></tr>
          <tr><td>Avances / Retenues</td><td class="num">- ${escapeHtml(formatCurrency(row.deductionAmount, row.currency || currency))}</td></tr>
          <tr class="total"><td>NET À PAYER</td><td class="num">${escapeHtml(formatCurrency(row.netEstimate, row.currency || currency))}</td></tr>
        </tbody>
      </table>
      ${row.notes ? `<p style="margin-top:14px"><strong>Notes :</strong> ${escapeHtml(row.notes)}</p>` : ''}
      <div class="foot"><span>Signature Direction</span><span>Signature Employé</span></div>
    `;
    openPrintHtml(`Salaire_${empName}_${row.periodMonth}`, html);
  };

  const printMonthlyRegister = () => {
    const html = `
      ${buildPrintHeaderHtml(
        workspace.organization,
        `État mensuel des salaires — ${periodMonth}`,
        `${workspace.organization.name} · ${monthRows.length} collaborateur(s)`
      )}
      <table>
        <thead><tr><th>Employé</th><th class="num">Base</th><th class="num">Primes</th><th class="num">Retenues</th><th class="num">Net</th><th>Statut</th></tr></thead>
        <tbody>
          ${monthRows
            .map((r) => {
              const emp = empById.get(r.employeeId);
              const isPaid = r.status === 'paid' || r.status === 'validated' || r.status === 'locked';
              return `<tr><td>${escapeHtml(emp ? `${emp.firstName} ${emp.lastName}` : r.employeeId)}</td><td class="num">${escapeHtml(formatCurrency(r.baseSalary, currency))}</td><td class="num">${escapeHtml(formatCurrency(r.bonusAmount + r.allowanceAmount, currency))}</td><td class="num">${escapeHtml(formatCurrency(r.deductionAmount, currency))}</td><td class="num"><strong>${escapeHtml(formatCurrency(r.netEstimate, currency))}</strong></td><td>${isPaid ? 'Payé' : 'À payer'}</td></tr>`;
            })
            .join('')}
          <tr class="total"><td>TOTAL</td><td class="num">—</td><td class="num">—</td><td class="num">${escapeHtml(formatCurrency(totals.ded, currency))}</td><td class="num">${escapeHtml(formatCurrency(totals.net, currency))}</td><td>Payé: ${escapeHtml(formatCurrency(totals.paid, currency))}</td></tr>
        </tbody>
      </table>
    `;
    openPrintHtml(`Paie_${periodMonth}`, html);
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Salaires & Paie"
        subtitle="Préparez les salaires du mois, primes, avances et éditez les reçus de paiement"
        actions={
          <>
            <input
              type="month"
              value={periodMonth}
              onChange={(e) => setPeriodMonth(e.target.value)}
              className={`${inputCls} w-40`}
            />
            <button type="button" onClick={handleGenerateMonth} disabled={generating} className={btnSecondary}>
              <RefreshCw className={`w-3.5 h-3.5 ${generating ? 'animate-spin' : ''}`} />
              Préparer le mois
            </button>
            <button type="button" onClick={printMonthlyRegister} disabled={monthRows.length === 0} className={btnSecondary}>
              <Printer className="w-3.5 h-3.5" />
              Imprimer l’état
            </button>
            <button type="button" onClick={() => openEditRow(null)} className={btnPrimary}>
              <Plus className="w-3.5 h-3.5" />
              Ajouter une ligne
            </button>
          </>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <KpiCard label="Total net du mois" value={formatCurrency(totals.net, currency)} hint={`${monthRows.length} employé(s) sur ${periodMonth}`} icon={<Wallet className="w-4 h-4" />} />
        <KpiCard label="Déjà payé" value={formatCurrency(totals.paid, currency)} tone="success" />
        <KpiCard label="Reste à verser" value={formatCurrency(totals.remaining, currency)} tone={totals.remaining > 0 ? 'warning' : 'default'} />
      </div>

      <Panel noPadding>
        {monthRows.length === 0 ? (
          <EmptyState
            icon={<Wallet className="w-6 h-6" />}
            title={`Aucune fiche de salaire pour ${periodMonth}`}
            description="Cliquez sur « Préparer le mois » pour générer automatiquement les salaires à partir des fiches employés."
            action={
              <button type="button" onClick={handleGenerateMonth} disabled={generating} className={btnPrimary}>
                Préparer les salaires de {periodMonth}
              </button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="bg-[#FAF9F5] dark:bg-[#192532] text-[#6E7781] dark:text-[#8B9BB0] text-[11px] uppercase tracking-[0.05em] border-b border-[#EFECE4] dark:border-[#1E2B38]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Employé</th>
                  <th className="px-4 py-3 font-semibold text-right">Salaire base</th>
                  <th className="px-4 py-3 font-semibold text-right">Primes / Indem.</th>
                  <th className="px-4 py-3 font-semibold text-right">Avances / Ret.</th>
                  <th className="px-4 py-3 font-semibold text-right">Net à payer</th>
                  <th className="px-4 py-3 font-semibold">Statut</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE4] dark:divide-[#1E2B38]">
                {monthRows.map((row) => {
                  const emp = empById.get(row.employeeId);
                  const isPaid = row.status === 'paid' || row.status === 'validated' || row.status === 'locked';
                  return (
                    <tr key={row.id} className="hover:bg-[#FAF9F5] dark:hover:bg-[#192532]/60 transition-colors">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          <EmployeeAvatar
                            name={emp ? `${emp.firstName} ${emp.lastName}` : 'Employé'}
                            avatarUrl={emp?.avatarUrl}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <div className="font-semibold text-[#14181F] dark:text-[#F2F5F8] truncate">
                              {emp ? `${emp.firstName} ${emp.lastName}` : row.employeeId}
                            </div>
                            <div className="text-[11.5px] text-[#6E7781] dark:text-[#8B9BB0] truncate">
                              {emp?.jobTitle || 'Collaborateur'}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-[#6E7781] dark:text-[#8B9BB0]">
                        {formatCurrency(row.baseSalary, row.currency || currency)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-[#15803D] dark:text-[#34D399]">
                        +{formatCurrency(row.bonusAmount + row.allowanceAmount + row.overtimeAmount, row.currency || currency)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-[#B91C1C] dark:text-[#F87171]">
                        -{formatCurrency(row.deductionAmount, row.currency || currency)}
                      </td>
                      <td className="px-4 py-3 text-right font-bold tabular-nums text-[#14181F] dark:text-[#F2F5F8]">
                        {formatCurrency(row.netEstimate, row.currency || currency)}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge label={isPaid ? 'Payé' : 'À payer'} tone={isPaid ? 'success' : 'warning'} />
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          {!isPaid ? (
                            <button
                              type="button"
                              onClick={() => handleTogglePaid(row, true)}
                              title="Marquer payé et créer la dépense en caisse"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#EAF5EE] dark:bg-[#153324] text-[#15803D] dark:text-[#34D399] text-[11.5px] font-semibold hover:opacity-90 whitespace-nowrap"
                            >
                              <ArrowDownRight className="w-3.5 h-3.5" />
                              Payer + Caisse
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleTogglePaid(row, false)}
                              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11.5px] text-[#6E7781] dark:text-[#8B9BB0] hover:bg-[#F4F3EE] dark:hover:bg-[#1E2B38]"
                            >
                              <Check className="w-3.5 h-3.5 text-[#15803D]" />
                              Réglé
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEditRow(emp || null, row)}
                            className="p-1.5 rounded-lg text-[#6E7781] hover:bg-[#F4F3EE] dark:hover:bg-[#1E2B38]"
                            title="Modifier"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => printPayslip(row)}
                            className="p-1.5 rounded-lg text-[#6E7781] hover:bg-[#F4F3EE] dark:hover:bg-[#1E2B38]"
                            title="Imprimer reçu de salaire"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await studyHrApi.deletePayroll(tenantId, row.id);
                              await onRefresh();
                              onNotify('Ligne supprimée.');
                            }}
                            className="p-1.5 rounded-lg text-[#B91C1C] dark:text-[#FCA5A5] hover:bg-[#FEF2F2] dark:hover:bg-[#3A1619]"
                            title="Supprimer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <HrModal
        open={editModalOpen}
        onClose={() => setEditModalOpen(false)}
        title={`Salaire · ${periodMonth}`}
        subtitle="Ajustez le salaire de base, les primes, indemnités et avances"
        size="md"
      >
        <form onSubmit={handleSaveRow} className="space-y-3.5">
          <Field label="Employé" required>
            <select value={editEmpId} onChange={(e) => setEditEmpId(e.target.value)} required className={inputCls}>
              {workspace.employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.firstName} {e.lastName}
                </option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={`Salaire de base (${currency})`}>
              <input type="number" min="0" value={editBase} onChange={(e) => setEditBase(e.target.value)} className={inputCls} />
            </Field>
            <Field label={`Primes (${currency})`}>
              <input type="number" min="0" value={editBonus} onChange={(e) => setEditBonus(e.target.value)} className={inputCls} />
            </Field>
            <Field label={`Indemnités / Transport (${currency})`}>
              <input type="number" min="0" value={editAllowance} onChange={(e) => setEditAllowance(e.target.value)} className={inputCls} />
            </Field>
            <Field label={`Avances / Retenues (${currency})`}>
              <input type="number" min="0" value={editDeduction} onChange={(e) => setEditDeduction(e.target.value)} className={inputCls} />
            </Field>
          </div>
          <Field label="Statut de paiement">
            <select value={editStatus} onChange={(e) => setEditStatus(e.target.value as 'draft' | 'paid')} className={inputCls}>
              <option value="draft">À payer</option>
              <option value="paid">Payé</option>
            </select>
          </Field>
          <Field label="Notes (mode de versement, remarque)">
            <input value={editNotes} onChange={(e) => setEditNotes(e.target.value)} className={inputCls} />
          </Field>
          <div className="flex items-center justify-between pt-2 border-t border-[#EFECE4] dark:border-[#1E2B38]">
            <div className="text-[13px] font-bold tabular-nums text-[#14181F] dark:text-[#F2F5F8]">
              Net : {formatCurrency(Math.max(0, (Number(editBase) || 0) + (Number(editBonus) || 0) + (Number(editAllowance) || 0) - (Number(editDeduction) || 0)), currency)}
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => setEditModalOpen(false)} className={btnSecondary}>
                Annuler
              </button>
              <button type="submit" disabled={saving} className={btnPrimary}>
                {saving ? 'Enregistrement...' : 'Enregistrer'}
              </button>
            </div>
          </div>
        </form>
      </HrModal>
    </div>
  );
};

// ============================================================================
// ABSENCES & CONGÉS (100% SAISIS PAR LE GÉRANT)
// ============================================================================

interface AxioLeavesViewProps {
  tenantId: string;
  workspace: StudyHrWorkspacePayload;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

export const AxioLeavesView: React.FC<AxioLeavesViewProps> = ({
  tenantId,
  workspace,
  onRefresh,
  onNotify,
}) => {
  const todayStr = workspace.serverLocalDate || new Date().toISOString().slice(0, 10);
  const [empFilter, setEmpFilter] = useState('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const [employeeId, setEmployeeId] = useState('');
  const [leaveTypeId, setLeaveTypeId] = useState('');
  const [startDate, setStartDate] = useState(todayStr);
  const [endDate, setEndDate] = useState(todayStr);
  const [reason, setReason] = useState('');

  const empById = useMemo(() => new Map(workspace.employees.map((e) => [e.id, e])), [workspace.employees]);

  const leaves = useMemo(() => {
    return workspace.leaveRequests
      .filter((l) => l.status !== 'cancelled' && l.status !== 'rejected')
      .filter((l) => empFilter === 'all' || l.employeeId === empFilter)
      .sort((a, b) => b.startDate.localeCompare(a.startDate));
  }, [workspace.leaveRequests, empFilter]);

  const activeTodayCount = useMemo(
    () => leaves.filter((l) => l.startDate <= todayStr && l.endDate >= todayStr).length,
    [leaves, todayStr]
  );

  const openModal = () => {
    setEmployeeId(workspace.employees[0]?.id || '');
    setLeaveTypeId(workspace.leaveTypes[0]?.id || '');
    setStartDate(todayStr);
    setEndDate(todayStr);
    setReason('');
    setModalOpen(true);
  };

  const handleCreateAbsence = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!employeeId) {
      onNotify('Sélectionnez un employé.', 'error');
      return;
    }
    setSaving(true);
    try {
      let targetTypeId = leaveTypeId;
      if (!targetTypeId) {
        const createdType = await studyHrApi.createLeaveType(tenantId, {
          name: 'Congé / Absence',
          code: 'ABS',
          annualAllowanceDays: 30,
          paid: true,
        });
        targetTypeId = createdType.id;
      }
      await studyHrApi.submitLeaveRequest(tenantId, {
        employeeId,
        leaveTypeId: targetTypeId,
        startDate,
        endDate: endDate || startDate,
        reason: reason.trim(),
        autoApprove: true,
      });
      setModalOpen(false);
      await onRefresh();
      onNotify('Absence enregistrée.');
    } catch (err: any) {
      onNotify(err?.message || 'Erreur lors de l’enregistrement.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Absences & Congés"
        subtitle="Enregistrez directement les congés, permissions et arrêts maladie de vos employés"
        actions={
          <>
            <select value={empFilter} onChange={(e) => setEmpFilter(e.target.value)} className={`${inputCls} w-52`}>
              <option value="all">Tous les employés</option>
              {workspace.employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.firstName} {e.lastName}
                </option>
              ))}
            </select>
            <button type="button" onClick={openModal} className={btnPrimary}>
              <Plus className="w-3.5 h-3.5" />
              Enregistrer une absence
            </button>
          </>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <KpiCard label="Absents aujourd’hui" value={activeTodayCount} tone={activeTodayCount > 0 ? 'warning' : 'default'} icon={<Calendar className="w-4 h-4" />} />
        <KpiCard label="Total absences saisies" value={leaves.length} />
        <KpiCard
          label="Jours cumulés"
          value={`${leaves.reduce((s, l) => s + Number(l.daysCount || 0), 0)} j`}
        />
      </div>

      <Panel noPadding>
        {leaves.length === 0 ? (
          <EmptyState
            icon={<Calendar className="w-6 h-6" />}
            title="Aucune absence enregistrée"
            description="Saisissez ici les congés annuels, permissions ou arrêts maladie de votre équipe."
            action={
              <button type="button" onClick={openModal} className={btnPrimary}>
                Enregistrer une absence
              </button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="bg-[#FAF9F5] dark:bg-[#192532] text-[#6E7781] dark:text-[#8B9BB0] text-[11px] uppercase tracking-[0.05em] border-b border-[#EFECE4] dark:border-[#1E2B38]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Employé</th>
                  <th className="px-4 py-3 font-semibold">Type</th>
                  <th className="px-4 py-3 font-semibold">Période</th>
                  <th className="px-4 py-3 font-semibold text-right">Durée</th>
                  <th className="px-4 py-3 font-semibold">Motif</th>
                  <th className="px-4 py-3 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE4] dark:divide-[#1E2B38]">
                {leaves.map((lv) => {
                  const emp = empById.get(lv.employeeId);
                  const isNow = lv.startDate <= todayStr && lv.endDate >= todayStr;
                  return (
                    <tr key={lv.id} className="hover:bg-[#FAF9F5] dark:hover:bg-[#192532]/60">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          <EmployeeAvatar
                            name={emp ? `${emp.firstName} ${emp.lastName}` : 'Employé'}
                            avatarUrl={emp?.avatarUrl}
                            size="sm"
                          />
                          <span className="font-semibold text-[#14181F] dark:text-[#F2F5F8]">
                            {emp ? `${emp.firstName} ${emp.lastName}` : lv.employeeId}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge
                          label={lv.leaveTypeName}
                          tone={isNow ? 'warning' : lv.isMedical ? 'error' : 'info'}
                        />
                      </td>
                      <td className="px-4 py-3 tabular-nums text-[#14181F] dark:text-[#E5ECF2]">
                        {formatDateFr(lv.startDate)} → {formatDateFr(lv.endDate)}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums text-[#14181F] dark:text-[#F2F5F8]">
                        {lv.daysCount} j
                      </td>
                      <td className="px-4 py-3 text-[#6E7781] dark:text-[#8B9BB0] max-w-xs truncate">
                        {lv.reason || '—'}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={async () => {
                            await studyHrApi.deleteLeaveRequest(tenantId, lv.id);
                            await onRefresh();
                            onNotify('Absence supprimée.');
                          }}
                          className="p-1.5 rounded-lg text-[#B91C1C] dark:text-[#FCA5A5] hover:bg-[#FEF2F2] dark:hover:bg-[#3A1619]"
                          title="Supprimer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <HrModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Enregistrer une absence / un congé"
        subtitle="Saisie interne par la direction"
        size="md"
      >
        <form onSubmit={handleCreateAbsence} className="space-y-3.5">
          <Field label="Employé" required>
            <select value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} required className={inputCls}>
              {workspace.employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.firstName} {e.lastName}
                </option>
              ))}
            </select>
          </Field>
          {workspace.leaveTypes.length > 0 && (
            <Field label="Motif / Catégorie">
              <select value={leaveTypeId} onChange={(e) => setLeaveTypeId(e.target.value)} className={inputCls}>
                {workspace.leaveTypes.map((lt) => (
                  <option key={lt.id} value={lt.id}>
                    {lt.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Date de début" required>
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} required className={inputCls} />
            </Field>
            <Field label="Date de fin" required>
              <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} required className={inputCls} />
            </Field>
          </div>
          <Field label="Remarque / Justification">
            <textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex: Congé annuel, permission familiale..." className={inputCls} />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className={btnSecondary}>
              Annuler
            </button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving ? 'Enregistrement...' : 'Enregistrer'}
            </button>
          </div>
        </form>
      </HrModal>
    </div>
  );
};
