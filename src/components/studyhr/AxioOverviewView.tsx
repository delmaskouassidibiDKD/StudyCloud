import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  FileText,
  FolderOpen,
  Plus,
  Users,
  Wallet,
} from 'lucide-react';
import { DelmasRobot } from '../DelmasRobot';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  CompanyLogo,
  EmployeeAvatar,
  EmptyState,
  KpiCard,
  Panel,
  StatusBadge,
  btnPrimary,
  btnSecondary,
  formatCurrency,
  formatDateFr,
} from './StudyHrUi';
import type { StudyHrSection, StudyHrWorkspacePayload } from './types';

interface AxioOverviewViewProps {
  workspace: StudyHrWorkspacePayload;
  onNavigate: (section: StudyHrSection) => void;
  onSelectEmployee: (employeeId: string) => void;
}

const MONTH_LABELS = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Août', 'Sep', 'Oct', 'Nov', 'Déc'];

function daysBetween(fromIso: string, toIso: string): number {
  const a = new Date(`${fromIso}T00:00:00Z`).getTime();
  const b = new Date(`${toIso}T00:00:00Z`).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 9999;
  return Math.round((b - a) / 86400000);
}

export const AxioOverviewView: React.FC<AxioOverviewViewProps> = ({
  workspace,
  onNavigate,
  onSelectEmployee,
}) => {
  const org = workspace.organization;
  const currency = org.currency || 'XOF';
  const todayStr = workspace.serverLocalDate || new Date().toISOString().slice(0, 10);
  const currentMonth = todayStr.slice(0, 7);

  const activeEmployees = useMemo(
    () => workspace.employees.filter((e) => ['active', 'probation', 'intern', 'onboarding'].includes(e.status)),
    [workspace.employees]
  );

  const monthlyPayroll = useMemo(() => {
    const monthRows = workspace.payrollVariables.filter((p) => p.periodMonth === currentMonth);
    if (monthRows.length > 0) {
      return {
        total: monthRows.reduce((s, r) => s + Number(r.netEstimate || 0), 0),
        paidCount: monthRows.filter((r) => r.status === 'paid' || r.status === 'validated' || r.status === 'locked').length,
        totalCount: monthRows.length,
        fromLedger: true,
      };
    }
    return {
      total: activeEmployees.reduce((s, e) => s + Number(e.baseSalary || 0), 0),
      paidCount: 0,
      totalCount: activeEmployees.length,
      fromLedger: false,
    };
  }, [workspace.payrollVariables, activeEmployees, currentMonth]);

  const financeEntries = workspace.financeEntries || [];
  const financeStats = useMemo(() => {
    let totalIn = 0;
    let totalOut = 0;
    let monthIn = 0;
    let monthOut = 0;
    for (const f of financeEntries) {
      const amt = Number(f.amount || 0);
      if (f.kind === 'income') {
        totalIn += amt;
        if (f.entryDate?.startsWith(currentMonth)) monthIn += amt;
      } else {
        totalOut += amt;
        if (f.entryDate?.startsWith(currentMonth)) monthOut += amt;
      }
    }
    return { balance: totalIn - totalOut, totalIn, totalOut, monthIn, monthOut };
  }, [financeEntries, currentMonth]);

  const chartData = useMemo(() => {
    const now = new Date(`${todayStr}T00:00:00Z`);
    const buckets: Array<{ key: string; label: string; Entrées: number; Sorties: number }> = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      buckets.push({
        key,
        label: MONTH_LABELS[d.getUTCMonth()],
        Entrées: 0,
        Sorties: 0,
      });
    }
    const map = new Map(buckets.map((b) => [b.key, b]));
    for (const f of financeEntries) {
      const ym = String(f.entryDate || '').slice(0, 7);
      const bucket = map.get(ym);
      if (!bucket) continue;
      if (f.kind === 'income') bucket.Entrées += Number(f.amount || 0);
      else bucket.Sorties += Number(f.amount || 0);
    }
    return buckets;
  }, [financeEntries, todayStr]);

  const upcomingEvents = useMemo(() => {
    return workspace.calendarEvents
      .filter((ev) => ev.eventDate >= todayStr && ev.status !== 'done')
      .sort((a, b) => `${a.eventDate} ${a.startTime}`.localeCompare(`${b.eventDate} ${b.startTime}`))
      .slice(0, 6);
  }, [workspace.calendarEvents, todayStr]);

  const urgentAlerts = useMemo(() => {
    const items: Array<{ id: string; title: string; meta: string; tone: 'error' | 'warning'; section: StudyHrSection }> = [];

    for (const doc of workspace.documents) {
      if (!doc.expiresAt) continue;
      const diff = daysBetween(todayStr, doc.expiresAt);
      if (diff <= 30) {
        items.push({
          id: `doc_${doc.id}`,
          title: doc.title,
          meta: diff < 0 ? `Document expiré (${formatDateFr(doc.expiresAt)})` : `Expire dans ${diff} j (${formatDateFr(doc.expiresAt)})`,
          tone: diff < 0 ? 'error' : 'warning',
          section: 'documents',
        });
      }
    }

    for (const c of workspace.contracts) {
      if (!c.endDate || c.status !== 'active') continue;
      const diff = daysBetween(todayStr, c.endDate);
      if (diff <= 45) {
        const emp = workspace.employees.find((e) => e.id === c.employeeId);
        items.push({
          id: `ctr_${c.id}`,
          title: `Contrat ${c.contractType} · ${emp ? `${emp.firstName} ${emp.lastName}` : c.title}`,
          meta: diff < 0 ? `Contrat échu (${formatDateFr(c.endDate)})` : `Échéance dans ${diff} j`,
          tone: diff < 0 ? 'error' : 'warning',
          section: 'employees',
        });
      }
    }

    for (const d of workspace.commercialDeals || []) {
      if (d.status === 'paid') continue;
      if (d.dueDate && d.dueDate < todayStr) {
        items.push({
          id: `deal_${d.id}`,
          title: d.title,
          meta: `Échéance dépassée · Reste ${formatCurrency(d.totalAmount - d.paidAmount, d.currency)}`,
          tone: 'error',
          section: 'contacts',
        });
      }
    }

    for (const r of workspace.remindersChecklists || []) {
      if (r.status === 'done') continue;
      if (r.dueDate && daysBetween(todayStr, r.dueDate) <= 14) {
        items.push({
          id: `rem_${r.id}`,
          title: r.title,
          meta: `${r.category || 'Rappel'} · ${formatDateFr(r.dueDate)}`,
          tone: r.dueDate < todayStr || r.priority === 'high' ? 'error' : 'warning',
          section: 'reminders',
        });
      }
    }

    return items.slice(0, 6);
  }, [workspace.documents, workspace.contracts, workspace.commercialDeals, workspace.remindersChecklists, workspace.employees, todayStr]);

  const recentEntries = useMemo(() => financeEntries.slice(0, 5), [financeEntries]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => onNavigate('settings')}
            title="Modifier le logo ou les paramètres de la société"
            className="shrink-0 rounded-xl transition-transform hover:scale-[1.03] cursor-pointer"
          >
            <CompanyLogo name={org.name} logoUrl={org.logoUrl} size="md" />
          </button>
          <div className="min-w-0">
            <h1 className="text-[20px] sm:text-[22px] font-bold tracking-[-0.02em] text-[#14181F] dark:text-[#F2F5F8] truncate">
              Tableau de bord · {org.name}
            </h1>
            <p className="text-[13px] text-[#6E7781] dark:text-[#8B9BB0] mt-0.5 leading-snug">
              Pilotage interne de la société au {formatDateFr(todayStr)}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button type="button" onClick={() => onNavigate('ai_assistant')} className={btnSecondary}>
            <DelmasRobot size={18} variant="blue" floating />
            Assistant IA Delmas
          </button>
          <button type="button" onClick={() => onNavigate('cashflow')} className={btnSecondary}>
            <Plus className="w-3.5 h-3.5" />
            Saisir dépense
          </button>
          <button type="button" onClick={() => onNavigate('employees')} className={btnPrimary}>
            <Users className="w-3.5 h-3.5" />
            Gérer les employés
          </button>
        </div>
      </div>

      {/* 4 KPI cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        <KpiCard
          label="Équipe active"
          value={activeEmployees.length}
          hint={`${workspace.employees.length} dossier(s) · ${workspace.departments.length} service(s)`}
          icon={<Users className="w-4 h-4" />}
          onClick={() => onNavigate('employees')}
        />
        <KpiCard
          label={`Masse salariale (${currentMonth})`}
          value={formatCurrency(monthlyPayroll.total, currency)}
          hint={
            monthlyPayroll.fromLedger
              ? `${monthlyPayroll.paidCount}/${monthlyPayroll.totalCount} salaire(s) réglé(s)`
              : `Estimation sur salaires de base`
          }
          icon={<Wallet className="w-4 h-4" />}
          tone="gold"
          onClick={() => onNavigate('payroll')}
        />
        <KpiCard
          label="Solde Caisse"
          value={formatCurrency(financeStats.balance, currency)}
          hint={`Ce mois : +${formatCurrency(financeStats.monthIn, currency)} / -${formatCurrency(financeStats.monthOut, currency)}`}
          icon={<ArrowUpRight className="w-4 h-4" />}
          tone={financeStats.balance < 0 ? 'error' : 'success'}
          onClick={() => onNavigate('cashflow')}
        />
        <KpiCard
          label="Échéances & Documents"
          value={urgentAlerts.length}
          hint={`${workspace.documents.length} fichier(s) · ${upcomingEvents.length} rendez-vous à venir`}
          icon={<AlertTriangle className="w-4 h-4" />}
          tone={urgentAlerts.length > 0 ? 'warning' : 'default'}
          onClick={() => onNavigate('reminders')}
        />
      </div>

      {/* Main 2-column executive grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Cashflow 6-month trend */}
        <Panel
          className="xl:col-span-8"
          title="Flux de caisse sur 6 mois"
          subtitle={`Entrées et sorties enregistrées en ${currency}`}
          right={
            <button
              type="button"
              onClick={() => onNavigate('cashflow')}
              className="text-[12px] font-semibold text-[#16242E] dark:text-[#D6A75E] hover:underline inline-flex items-center gap-1"
            >
              Voir la caisse
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          }
        >
          <div className="h-[250px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barGap={6}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" vertical={false} />
                <XAxis
                  dataKey="label"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 12, fill: '#6E7781' }}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 11, fill: '#6E7781' }}
                  width={68}
                  tickFormatter={(v) => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(148,163,184,0.08)' }}
                  contentStyle={{
                    borderRadius: 10,
                    border: '1px solid #E4E1D8',
                    fontSize: 12,
                  }}
                  formatter={(value: any) => formatCurrency(Number(value), currency)}
                />
                <Bar dataKey="Entrées" fill="#15803D" radius={[5, 5, 0, 0]} maxBarSize={28} />
                <Bar dataKey="Sorties" fill="#C89B54" radius={[5, 5, 0, 0]} maxBarSize={28} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        {/* Urgent alerts & deadlines */}
        <Panel
          className="xl:col-span-4"
          title="Points d'attention"
          subtitle="Contrats, reçus, factures et rappels"
          right={
            <button
              type="button"
              onClick={() => onNavigate('reminders')}
              className="text-[12px] font-semibold text-[#16242E] dark:text-[#D6A75E] hover:underline"
            >
              Tout voir
            </button>
          }
          noPadding
        >
          {urgentAlerts.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 className="w-5 h-5 text-[#15803D]" />}
              title="Tout est à jour"
              description="Aucune échéance dépassée ni document expirant sous 30 jours."
            />
          ) : (
            <div className="divide-y divide-[#EFECE4] dark:divide-[#1E2B38]">
              {urgentAlerts.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.section)}
                  className="w-full text-left px-4 py-3 hover:bg-[#FAF9F5] dark:hover:bg-[#192532] transition-colors flex items-start justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-[#14181F] dark:text-[#F2F5F8] truncate">
                      {item.title}
                    </div>
                    <div className="text-[11.5px] text-[#6E7781] dark:text-[#8B9BB0] mt-0.5 truncate">
                      {item.meta}
                    </div>
                  </div>
                  <StatusBadge label={item.tone === 'error' ? 'Urgent' : 'Bientôt'} tone={item.tone} />
                </button>
              ))}
            </div>
          )}
        </Panel>
      </div>

      {/* Bottom 3-column strip: Team snapshot, Upcoming visits/planning, Latest cashflow */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Team quick access */}
        <Panel
          title="Équipe & dossiers"
          subtitle="Cliquez sur un employé pour ouvrir sa fiche 360°"
          right={
            <button
              type="button"
              onClick={() => onNavigate('employees')}
              className="text-[12px] font-semibold text-[#16242E] dark:text-[#D6A75E] hover:underline"
            >
              Annuaire
            </button>
          }
          noPadding
        >
          {workspace.employees.length === 0 ? (
            <EmptyState
              icon={<Users className="w-5 h-5" />}
              title="Aucun employé enregistré"
              description="Ajoutez vos collaborateurs avec leurs photos, salaires et documents."
              action={
                <button type="button" onClick={() => onNavigate('employees')} className={btnPrimary}>
                  Ajouter un employé
                </button>
              }
            />
          ) : (
            <div className="divide-y divide-[#EFECE4] dark:divide-[#1E2B38]">
              {workspace.employees.slice(0, 5).map((emp) => (
                <button
                  key={emp.id}
                  type="button"
                  onClick={() => onSelectEmployee(emp.id)}
                  className="w-full text-left px-4 py-3 hover:bg-[#FAF9F5] dark:hover:bg-[#192532] transition-colors flex items-center gap-3"
                >
                  <EmployeeAvatar name={`${emp.firstName} ${emp.lastName}`} avatarUrl={emp.avatarUrl} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-semibold text-[#14181F] dark:text-[#F2F5F8] truncate">
                      {emp.firstName} {emp.lastName}
                    </div>
                    <div className="text-[11.5px] text-[#6E7781] dark:text-[#8B9BB0] truncate">
                      {emp.jobTitle || 'Collaborateur'}
                    </div>
                  </div>
                  <span className="text-[12px] font-semibold tabular-nums text-[#14181F] dark:text-[#E5ECF2] shrink-0">
                    {emp.baseSalary != null ? formatCurrency(emp.baseSalary, emp.salaryCurrency || currency) : '—'}
                  </span>
                </button>
              ))}
            </div>
          )}
        </Panel>

        {/* Upcoming planning & visits */}
        <Panel
          title="Planning & visites à venir"
          subtitle="Activités programmées cette semaine"
          right={
            <button
              type="button"
              onClick={() => onNavigate('planning')}
              className="text-[12px] font-semibold text-[#16242E] dark:text-[#D6A75E] hover:underline"
            >
              Planning
            </button>
          }
          noPadding
        >
          {upcomingEvents.length === 0 ? (
            <EmptyState
              icon={<Calendar className="w-5 h-5" />}
              title="Aucune activité planifiée"
              description="Ajoutez vos visites clients, livraisons ou réunions de la semaine."
              action={
                <button type="button" onClick={() => onNavigate('planning')} className={btnSecondary}>
                  Ouvrir le planning
                </button>
              }
            />
          ) : (
            <div className="divide-y divide-[#EFECE4] dark:divide-[#1E2B38]">
              {upcomingEvents.map((ev) => (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => onNavigate('planning')}
                  className="w-full text-left px-4 py-3 hover:bg-[#FAF9F5] dark:hover:bg-[#192532] transition-colors flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-[#14181F] dark:text-[#F2F5F8] truncate">
                      {ev.title}
                    </div>
                    <div className="text-[11.5px] text-[#6E7781] dark:text-[#8B9BB0] mt-0.5 truncate">
                      {formatDateFr(ev.eventDate)} {ev.startTime ? `· ${ev.startTime}` : ''}
                      {ev.location ? ` · ${ev.location}` : ''}
                    </div>
                  </div>
                  <StatusBadge
                    label={ev.eventDate === todayStr ? "Aujourd'hui" : 'Prévu'}
                    tone={ev.eventDate === todayStr ? 'warning' : 'info'}
                  />
                </button>
              ))}
            </div>
          )}
        </Panel>

        {/* Recent cashflow & receipts */}
        <Panel
          title="Derniers mouvements de caisse"
          subtitle="Entrées, dépenses et justificatifs"
          right={
            <button
              type="button"
              onClick={() => onNavigate('documents')}
              className="text-[12px] font-semibold text-[#16242E] dark:text-[#D6A75E] hover:underline inline-flex items-center gap-1"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              Coffre
            </button>
          }
          noPadding
        >
          {recentEntries.length === 0 ? (
            <EmptyState
              icon={<FileText className="w-5 h-5" />}
              title="Aucun mouvement enregistré"
              description="Suivez vos dépenses, encaissements et joignez vos reçus."
              action={
                <button type="button" onClick={() => onNavigate('cashflow')} className={btnSecondary}>
                  Ajouter une écriture
                </button>
              }
            />
          ) : (
            <div className="divide-y divide-[#EFECE4] dark:divide-[#1E2B38]">
              {recentEntries.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => onNavigate('cashflow')}
                  className="w-full text-left px-4 py-3 hover:bg-[#FAF9F5] dark:hover:bg-[#192532] transition-colors flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                        entry.kind === 'income'
                          ? 'bg-[#EAF5EE] dark:bg-[#153324] text-[#15803D] dark:text-[#34D399]'
                          : 'bg-[#F8EFE2] dark:bg-[#332615] text-[#9A6F2A] dark:text-[#D6A75E]'
                      }`}
                    >
                      {entry.kind === 'income' ? (
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      ) : (
                        <ArrowDownRight className="w-3.5 h-3.5" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-[#14181F] dark:text-[#F2F5F8] truncate">
                        {entry.title}
                      </div>
                      <div className="text-[11.5px] text-[#6E7781] dark:text-[#8B9BB0] truncate">
                        {entry.category} · {formatDateFr(entry.entryDate)}
                      </div>
                    </div>
                  </div>
                  <span
                    className={`text-[12.5px] font-semibold tabular-nums shrink-0 ${
                      entry.kind === 'income'
                        ? 'text-[#15803D] dark:text-[#34D399]'
                        : 'text-[#14181F] dark:text-[#F2F5F8]'
                    }`}
                  >
                    {entry.kind === 'income' ? '+' : '-'}
                    {formatCurrency(entry.amount, entry.currency || currency)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
};
