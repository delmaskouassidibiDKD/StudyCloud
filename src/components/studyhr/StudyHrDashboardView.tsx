import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Cake,
  Calendar as CalendarIcon,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileWarning,
  Layers,
  Megaphone,
  Plus,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import type { StudyHrSection, StudyHrWorkspacePayload } from './types';
import {
  ChartPanel,
  EmployeeAvatar,
  Field,
  formatDateFr,
  formatMoney,
  hrBtnPrimary,
  hrBtnSecondary,
  hrInputClass,
  HrModal,
  hrTextareaClass,
  KpiCard,
  StatusBadge,
} from './StudyHrUi';
import { studyHrApi } from '../../services/studyHrApi';
import { StudyHr3DIcon } from './StudyHr3DIcon';

const DEPT_COLORS = ['#435BFF', '#755BFF', '#F16B78', '#27C58A', '#F3B64B', '#38BDF8', '#A78BFA'];

const MONTHS_FR = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Août', 'Sep', 'Oct', 'Nov', 'Déc'];
const DAYS_SHORT_FR = ['D', 'L', 'M', 'M', 'J', 'V', 'S'];

const EVENT_CATEGORY_META: Record<string, { label: string; cls: string }> = {
  meeting: { label: 'Réunion', cls: 'bg-[#435BFF]/18 text-[#8DA0FF] border-[#435BFF]/40' },
  interview: { label: 'Rendez-vous', cls: 'bg-[#F3B64B]/18 text-[#F3B64B] border-[#F3B64B]/40' },
  todo: { label: 'Action', cls: 'bg-[#27C58A]/18 text-[#27C58A] border-[#27C58A]/40' },
  training: { label: 'Atelier', cls: 'bg-[#755BFF]/18 text-[#B4A5FF] border-[#755BFF]/40' },
  hr_deadline: { label: 'Échéance', cls: 'bg-[#F16B78]/18 text-[#F16B78] border-[#F16B78]/40' },
};

interface Props {
  workspace: StudyHrWorkspacePayload;
  userName: string;
  selectedSiteId: string;
  onNavigate: (sec: StudyHrSection) => void;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

export const StudyHrDashboardView: React.FC<Props> = ({
  workspace,
  userName,
  selectedSiteId,
  onNavigate,
  onRefresh,
  onToast,
}) => {
  const { organization, permissions } = workspace;
  const todayIso = workspace.serverLocalDate || new Date().toISOString().slice(0, 10);

  const [selectedDate, setSelectedDate] = useState<string>(todayIso);
  const [calMonthOffset, setCalMonthOffset] = useState<number>(0);
  const [deptFilter, setDeptFilter] = useState<string>('all');
  const [eventModalOpen, setEventModalOpen] = useState(false);
  const [eventBusy, setEventBusy] = useState(false);
  const [evForm, setEvForm] = useState({
    title: '',
    category: 'meeting',
    eventDate: todayIso,
    startTime: '09:30',
    endTime: '10:30',
    participants: '',
    location: '',
    notes: '',
  });

  const filteredEmployees = useMemo(() => {
    return workspace.employees.filter((e) => {
      if (selectedSiteId !== 'all' && e.siteId !== selectedSiteId) return false;
      if (deptFilter !== 'all' && e.departmentId !== deptFilter) return false;
      return true;
    });
  }, [workspace.employees, selectedSiteId, deptFilter]);

  const activeEmployees = useMemo(
    () => filteredEmployees.filter((e) => e.status === 'active' || e.status === 'probation' || e.status === 'onboarding' || e.status === 'intern'),
    [filteredEmployees]
  );

  const empMap = useMemo(() => new Map(workspace.employees.map((e) => [e.id, e])), [workspace.employees]);

  const pendingLeaves = useMemo(
    () => workspace.leaveRequests.filter((l) => l.status === 'pending' || l.status === 'manager_approved'),
    [workspace.leaveRequests]
  );

  const pendingCorrections = useMemo(
    () => workspace.attendanceCorrections.filter((c) => c.status === 'pending'),
    [workspace.attendanceCorrections]
  );

  const onLeaveToday = useMemo(
    () =>
      workspace.leaveRequests.filter(
        (l) => l.status === 'approved' && l.startDate <= todayIso && l.endDate >= todayIso
      ).length,
    [workspace.leaveRequests, todayIso]
  );

  const expiringContractsCount = useMemo(() => {
    const now = Date.now();
    const limit = now + 60 * 86400000;
    return workspace.contracts.filter((c) => {
      if (c.status !== 'active' || !c.endDate) return false;
      const ts = Date.parse(c.endDate);
      return Number.isFinite(ts) && ts >= now && ts <= limit;
    }).length;
  }, [workspace.contracts]);

  const announcementsCount = (workspace.announcements || []).length;

  const probationCount = useMemo(
    () => activeEmployees.filter((e) => e.status === 'probation').length,
    [activeEmployees]
  );

  const presentTodayStats = useMemo(() => {
    const activeIds = new Set(activeEmployees.map((e) => e.id));
    const clockedIn = new Set<string>();
    const lateIds = new Set<string>();
    for (const ev of workspace.attendanceEvents) {
      if (ev.workDate === todayIso && ev.eventType === 'clock_in' && activeIds.has(ev.employeeId)) {
        clockedIn.add(ev.employeeId);
        if (ev.lateMinutes > 0) lateIds.add(ev.employeeId);
      }
    }
    return { present: clockedIn.size, late: lateIds.size };
  }, [workspace.attendanceEvents, activeEmployees, todayIso]);

  const totalPendingApprovals = pendingLeaves.length + pendingCorrections.length;

  // Données courbe principale (Masse salariale réelle enregistrée si autorisé, sinon Évolution effectifs)
  const mainChartData = useMemo(() => {
    const year = new Date().getFullYear();
    if (permissions.canViewPayroll) {
      const byMonth = new Map<string, number>();
      for (const pv of workspace.payrollVariables) {
        if (pv.periodMonth.startsWith(String(year))) {
          byMonth.set(pv.periodMonth, (byMonth.get(pv.periodMonth) || 0) + pv.netEstimate);
        }
      }
      return MONTHS_FR.map((label, idx) => {
        const ym = `${year}-${String(idx + 1).padStart(2, '0')}`;
        const realVal = byMonth.get(ym) || 0;
        return { month: label, value: Math.round(realVal) };
      });
    }
    // Vue non-paie : courbe d'effectifs cumulés réels par mois d'embauche
    return MONTHS_FR.map((label, idx) => {
      const endOfMonth = `${year}-${String(idx + 1).padStart(2, '0')}-31`;
      const count = filteredEmployees.filter((e) => e.hireDate && e.hireDate <= endOfMonth).length;
      return { month: label, value: count };
    });
  }, [permissions.canViewPayroll, workspace.payrollVariables, filteredEmployees]);

  // Données Donut : Employés par département
  const deptDonutData = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of activeEmployees) {
      const key = e.departmentId || '__none__';
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    const items: Array<{ name: string; value: number; color: string }> = [];
    workspace.departments.forEach((d, idx) => {
      const val = counts.get(d.id) || 0;
      if (val > 0 || workspace.departments.length <= 5) {
        items.push({ name: d.name, value: val, color: d.color || DEPT_COLORS[idx % DEPT_COLORS.length] });
      }
    });
    const unassigned = counts.get('__none__') || 0;
    if (unassigned > 0) {
      items.push({ name: 'Non rattaché', value: unassigned, color: '#64748B' });
    }
    return items.filter((i) => i.value > 0);
  }, [activeEmployees, workspace.departments]);

  // Anniversaires & Échéances du mois
  const upcomingPeople = useMemo(() => {
    const curMonth = new Date().getMonth() + 1;
    const list: Array<{ id: string; name: string; role: string; dateLabel: string; tag: string }> = [];
    for (const e of activeEmployees) {
      if (e.birthDate && Number(e.birthDate.slice(5, 7)) === curMonth) {
        list.push({
          id: `b_${e.id}`,
          name: `${e.firstName} ${e.lastName}`,
          role: e.jobTitle || 'Collaborateur',
          dateLabel: formatDateFr(e.birthDate).replace(/\s\d{4}$/, ''),
          tag: 'Anniversaire',
        });
      }
      if (e.probationEndDate && e.probationEndDate >= todayIso) {
        list.push({
          id: `p_${e.id}`,
          name: `${e.firstName} ${e.lastName}`,
          role: e.jobTitle || 'Collaborateur',
          dateLabel: formatDateFr(e.probationEndDate),
          tag: "Fin d'essai",
        });
      }
    }
    return list.slice(0, 5);
  }, [activeEmployees, todayIso]);

  // Calendrier semaine / mois côté droit
  const calCursor = useMemo(() => {
    const d = new Date();
    d.setDate(1);
    d.setMonth(d.getMonth() + calMonthOffset);
    return d;
  }, [calMonthOffset]);

  const weekStrip = useMemo(() => {
    const anchor = new Date(`${selectedDate}T00:00:00`);
    const base = Number.isNaN(anchor.getTime()) ? new Date() : anchor;
    const dow = base.getDay();
    const start = new Date(base);
    start.setDate(base.getDate() - dow);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      const iso = d.toISOString().slice(0, 10);
      const hasEv = workspace.calendarEvents.some((ev) => ev.eventDate === iso);
      return { iso, dayNum: d.getDate(), dayLetter: DAYS_SHORT_FR[d.getDay()], hasEv };
    });
  }, [selectedDate, workspace.calendarEvents]);

  const eventsForSelectedDay = useMemo(() => {
    const dayEvents = workspace.calendarEvents.filter((ev) => ev.eventDate === selectedDate);
    if (dayEvents.length > 0) return dayEvents;
    return workspace.calendarEvents.filter((ev) => ev.eventDate >= todayIso).slice(0, 4);
  }, [workspace.calendarEvents, selectedDate, todayIso]);

  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!evForm.title.trim()) return;
    setEventBusy(true);
    try {
      await studyHrApi.createCalendarEvent(organization.id, evForm);
      setEventModalOpen(false);
      setEvForm({ ...evForm, title: '', participants: '', location: '', notes: '' });
      onToast('Événement ajouté au calendrier de l\'entreprise.', 'success');
      await onRefresh();
    } catch (err: any) {
      onToast(err?.message || 'Erreur lors de la création.', 'error');
    } finally {
      setEventBusy(false);
    }
  };

  const handleDeleteEvent = async (id: string) => {
    try {
      await studyHrApi.deleteCalendarEvent(organization.id, id);
      onToast('Événement supprimé.', 'info');
      await onRefresh();
    } catch (err: any) {
      onToast(err?.message || 'Erreur suppression.', 'error');
    }
  };

  const handleQuickLeaveDecision = async (id: string, decision: 'approved' | 'rejected') => {
    try {
      await studyHrApi.decideLeaveRequest(organization.id, id, decision);
      onToast(decision === 'approved' ? 'Demande approuvée.' : 'Demande refusée.', 'success');
      await onRefresh();
    } catch (err: any) {
      onToast(err?.message || 'Action impossible.', 'error');
    }
  };

  return (
    <div className="space-y-5">
      {/* En-tête compact + filtre département */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="text-[11px] font-medium uppercase tracking-wider text-[#6E7CA0]">
            Axio · {organization.name}
          </div>
          <h1 className="text-xl sm:text-2xl font-semibold text-[#F4F6FF] tracking-tight">Tableau de bord</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            aria-label="Filtrer par section"
            className="h-9 px-3 rounded-lg bg-[#090E22] border border-[#293451] text-xs text-[#F4F6FF] focus:outline-none focus:border-[#435BFF]"
          >
            <option value="all">Toutes les sections</option>
            {workspace.departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
          {permissions.canManageEmployees && (
            <button type="button" onClick={() => onNavigate('announcements')} className={hrBtnSecondary}>
              <Megaphone className="w-4 h-4" />
              <span>Envoyer une annonce</span>
            </button>
          )}
          {permissions.canManageEmployees && (
            <button type="button" onClick={() => onNavigate('employees')} className={hrBtnPrimary}>
              <Plus className="w-4 h-4" />
              <span>Ajouter un membre</span>
            </button>
          )}
        </div>
      </div>

      {/* Grille principale 2 colonnes fidèle à la capture Page 1 */}
      <div className="grid grid-cols-1 xl:grid-cols-[1fr_320px] gap-5 items-start">
        {/* COLONNE GAUCHE */}
        <div className="space-y-5 min-w-0">
          {/* Bannière d'accueil exécutive */}
          <div className="rounded-xl bg-gradient-to-r from-[#EEF2FF] via-white to-[#F5F7FF] dark:from-[#10172D] dark:via-[#151E38] dark:to-[#10172D] border border-[#CBD5E1] dark:border-[#293451] shadow-xs p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-12 h-12 rounded-xl bg-white dark:bg-[#090E22] border border-[#E2E8F0] dark:border-[#293451] shadow-xs flex items-center justify-center shrink-0">
                <StudyHr3DIcon size={36} />
              </div>
              <div className="min-w-0">
                <h2 className="text-base sm:text-lg font-semibold text-slate-900 dark:text-[#F4F6FF] truncate">
                  Bonjour, {userName || 'Direction'}
                </h2>
                {filteredEmployees.length === 0 ? (
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-[#A3AEC7] mt-0.5">
                    L'espace privé de votre entreprise est prêt. Enregistrez vos premiers employés et stagiaires pour démarrer la gestion.
                  </p>
                ) : (
                  <p className="text-xs sm:text-sm text-[#A3AEC7] mt-0.5">
                    Vous avez{' '}
                    <button
                      type="button"
                      onClick={() => onNavigate('leaves')}
                      className="text-[#8DA0FF] font-semibold underline underline-offset-2 hover:text-white cursor-pointer"
                    >
                      {totalPendingApprovals} validation(s) en attente
                    </button>{' '}
                    et{' '}
                    <button
                      type="button"
                      onClick={() => onNavigate('attendance')}
                      className="text-[#8DA0FF] font-semibold underline underline-offset-2 hover:text-white cursor-pointer"
                    >
                      {presentTodayStats.present} présent(s) aujourd'hui
                    </button>
                    .
                  </p>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate(filteredEmployees.length === 0 ? 'employees' : pendingLeaves.length > 0 ? 'leaves' : 'sections')}
              className={`${hrBtnPrimary} shrink-0`}
            >
              {filteredEmployees.length === 0 ? 'Ajouter mon équipe' : pendingLeaves.length > 0 ? 'Examiner maintenant' : 'Voir les sections'}
            </button>
          </div>

          {/* Ligne KPI principale */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <KpiCard
              value={activeEmployees.length}
              label="Effectif actif"
              sublabel={`${filteredEmployees.length} dossiers au total`}
              definition="Nombre d'employés et stagiaires actifs dans votre entreprise."
              icon={<Users className="w-5 h-5" />}
              accent="#435BFF"
              onClick={() => onNavigate('employees')}
            />
            <KpiCard
              value={onLeaveToday}
              label="En congé aujourd'hui"
              sublabel={`${pendingLeaves.length} demande(s) en attente`}
              definition="Employés ou stagiaires en congé approuvé aujourd'hui."
              icon={<UserCheck className="w-5 h-5" />}
              accent="#755BFF"
              onClick={() => onNavigate('leaves')}
            />
            <KpiCard
              value={workspace.departments.length}
              label="Sections & catégories"
              sublabel={`${workspace.documents.length} fichier(s) archivé(s)`}
              definition="Nombre de sections et sous-catégories configurées pour organiser votre personnel."
              icon={<Layers className="w-5 h-5" />}
              accent="#27C58A"
              onClick={() => onNavigate('sections')}
            />
          </div>

          {/* Barre secondaire KPI compacts */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <button
              type="button"
              onClick={() => onNavigate('attendance')}
              className="rounded-xl bg-[#090E22] border border-[#293451] hover:border-[#27C58A]/60 px-4 py-3 flex items-center justify-between text-left transition-colors cursor-pointer"
            >
              <div>
                <div className="text-[11px] text-[#A3AEC7]">Présents aujourd'hui</div>
                <div className="text-lg font-semibold text-[#F4F6FF] tabular-nums">
                  {presentTodayStats.present}
                  <span className="text-xs font-normal text-[#6E7CA0]"> / {activeEmployees.length}</span>
                </div>
                {presentTodayStats.late > 0 && (
                  <div className="text-[10px] text-[#F3B64B]">{presentTodayStats.late} retard(s)</div>
                )}
              </div>
              <Check className="w-4 h-4 text-[#27C58A]" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('documents')}
              className="rounded-xl bg-[#090E22] border border-[#293451] hover:border-[#435BFF]/60 px-4 py-3 flex items-center justify-between text-left transition-colors cursor-pointer"
            >
              <div>
                <div className="text-[11px] text-[#A3AEC7]">Contrats à échéance (60j)</div>
                <div className="text-lg font-semibold text-[#F4F6FF] tabular-nums">{expiringContractsCount}</div>
              </div>
              <FileWarning className="w-4 h-4 text-[#F3B64B]" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('employees')}
              className="rounded-xl bg-[#090E22] border border-[#293451] hover:border-[#435BFF]/60 px-4 py-3 flex items-center justify-between text-left transition-colors cursor-pointer"
            >
              <div>
                <div className="text-[11px] text-[#A3AEC7]">Périodes d'essai</div>
                <div className="text-lg font-semibold text-[#F4F6FF] tabular-nums">{probationCount}</div>
              </div>
              <Clock className="w-4 h-4 text-[#8DA0FF]" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('announcements')}
              className="rounded-xl bg-[#090E22] border border-[#293451] hover:border-[#435BFF]/60 px-4 py-3 flex items-center justify-between text-left transition-colors cursor-pointer"
            >
              <div>
                <div className="text-[11px] text-[#A3AEC7]">Annonces & convocations</div>
                <div className="text-lg font-semibold text-[#F4F6FF] tabular-nums">{announcementsCount}</div>
              </div>
              <Megaphone className="w-4 h-4 text-[#27C58A]" />
            </button>
          </div>

          {/* Graphique principal Area-Line (Paie si autorisé, sinon Effectifs) */}
          <ChartPanel
            title={permissions.canViewPayroll ? 'Masse salariale mensuelle' : 'Évolution des effectifs'}
            subtitle={
              permissions.canViewPayroll
                ? `Unité : ${organization.currency} · Données agrégées (accès paie autorisé) · Année ${new Date().getFullYear()}`
                : `Effectif cumulé visible dans votre périmètre · Année ${new Date().getFullYear()}`
            }
            right={
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#10172D] border border-[#293451] text-[11px] text-[#A3AEC7]">
                <CalendarIcon className="w-3.5 h-3.5 text-[#8DA0FF]" />
                <span>01 Jan {new Date().getFullYear()} — 31 Déc {new Date().getFullYear()}</span>
              </span>
            }
          >
            <div className="h-[230px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={mainChartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="shrAreaBlue" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#435BFF" stopOpacity={0.42} />
                      <stop offset="95%" stopColor="#435BFF" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1E2942" vertical={false} />
                  <XAxis dataKey="month" stroke="#6E7CA0" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis
                    stroke="#6E7CA0"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                    width={58}
                    tickFormatter={(v) => (v >= 1000000 ? `${(v / 1000000).toFixed(1)}M` : v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#10172D',
                      borderColor: '#293451',
                      borderRadius: '10px',
                      color: '#F4F6FF',
                      fontSize: '12px',
                    }}
                    formatter={(value: any) =>
                      permissions.canViewPayroll
                        ? [formatMoney(Number(value), organization.currency), 'Masse salariale']
                        : [`${value} salarié(s)`, 'Effectif']
                    }
                  />
                  <Area
                    type="monotone"
                    dataKey="value"
                    stroke="#435BFF"
                    strokeWidth={2.4}
                    fillOpacity={1}
                    fill="url(#shrAreaBlue)"
                    dot={{ r: 3.5, fill: '#090E22', stroke: '#435BFF', strokeWidth: 2 }}
                    activeDot={{ r: 5, fill: '#755BFF', stroke: '#F4F6FF', strokeWidth: 2 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </ChartPanel>

          {/* Rangée inférieure : Donut par département + Anniversaires / Échéances */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <ChartPanel
              title="Personnel par section"
              subtitle={`Répartition sur ${activeEmployees.length} membre(s) actif(s)`}
            >
              {deptDonutData.length === 0 ? (
                <div className="h-[200px] flex items-center justify-center text-xs text-[#6E7CA0]">
                  Créez vos sections et ajoutez vos employés pour visualiser la répartition.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-[170px_1fr] items-center gap-4">
                  <div className="h-[180px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={deptDonutData}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={44}
                          outerRadius={72}
                          paddingAngle={2}
                          stroke="#090E22"
                          strokeWidth={2}
                        >
                          {deptDonutData.map((entry, idx) => (
                            <Cell key={idx} fill={entry.color} />
                          ))}
                        </Pie>
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#10172D',
                            borderColor: '#293451',
                            borderRadius: '8px',
                            color: '#F4F6FF',
                            fontSize: '12px',
                          }}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="space-y-2 max-h-[180px] overflow-y-auto studyhr-scroll pr-1">
                    {deptDonutData.map((d, idx) => (
                      <div key={idx} className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: d.color }} />
                          <span className="text-[#A3AEC7] truncate">{d.name}</span>
                        </div>
                        <span className="font-semibold text-[#F4F6FF] tabular-nums">{d.value}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </ChartPanel>

            <ChartPanel
              title="Anniversaires & Échéances"
              subtitle="Événements collaborateurs à venir"
              right={
                <span className="text-[11px] px-2 py-0.5 rounded-md bg-[#10172D] border border-[#293451] text-[#A3AEC7]">
                  Ce mois-ci
                </span>
              }
            >
              {upcomingPeople.length === 0 ? (
                <div className="h-[180px] flex flex-col items-center justify-center text-center text-xs text-[#6E7CA0] gap-2">
                  <Cake className="w-6 h-6 text-[#435BFF]/70" />
                  <span>Aucun anniversaire ou fin de période d'essai renseigné ce mois-ci.</span>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {upcomingPeople.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-3 p-2.5 rounded-lg bg-[#10172D] border border-[#293451]/80"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <EmployeeAvatar name={item.name} size="sm" />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#F4F6FF] truncate">{item.name}</div>
                          <div className="text-[11px] text-[#A3AEC7] truncate">{item.role}</div>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-[11px] font-medium text-[#F4F6FF]">{item.dateLabel}</div>
                        <div className="text-[10px] text-[#8DA0FF]">{item.tag}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </ChartPanel>
          </div>
        </div>

        {/* COLONNE DROITE : CALENDRIER, AGENDA & DEMANDES DE CONGÉS */}
        <div className="space-y-4">
          {/* Bouton Ajouter événement */}
          <div className="rounded-xl bg-[#090E22] border border-[#293451] p-4 space-y-4">
            <button
              type="button"
              onClick={() => {
                setEvForm((f) => ({ ...f, eventDate: selectedDate }));
                setEventModalOpen(true);
              }}
              className="w-full h-10 rounded-lg bg-[#435BFF] hover:bg-[#5268FF] text-white text-sm font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Ajouter événement</span>
            </button>

            {/* En-tête mois calendrier */}
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  const d = new Date(`${selectedDate}T00:00:00`);
                  d.setDate(d.getDate() - 7);
                  setSelectedDate(d.toISOString().slice(0, 10));
                  setCalMonthOffset((m) => m - 0);
                }}
                className="w-7 h-7 rounded-lg bg-[#10172D] border border-[#293451] text-[#A3AEC7] hover:text-white flex items-center justify-center cursor-pointer"
                aria-label="Semaine précédente"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-xs font-semibold text-[#F4F6FF] capitalize">
                {new Date(`${selectedDate}T00:00:00`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })}
              </span>
              <button
                type="button"
                onClick={() => {
                  const d = new Date(`${selectedDate}T00:00:00`);
                  d.setDate(d.getDate() + 7);
                  setSelectedDate(d.toISOString().slice(0, 10));
                }}
                className="w-7 h-7 rounded-lg bg-[#10172D] border border-[#293451] text-[#A3AEC7] hover:text-white flex items-center justify-center cursor-pointer"
                aria-label="Semaine suivante"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {/* Ruban des 7 jours */}
            <div className="grid grid-cols-7 gap-1">
              {weekStrip.map((d) => {
                const active = d.iso === selectedDate;
                return (
                  <button
                    key={d.iso}
                    type="button"
                    onClick={() => setSelectedDate(d.iso)}
                    className={`flex flex-col items-center py-2 rounded-lg text-xs transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#435BFF] text-white font-semibold'
                        : 'bg-[#10172D] text-[#A3AEC7] hover:bg-[#151E38] hover:text-white'
                    }`}
                  >
                    <span className="text-[10px] opacity-80">{d.dayLetter}</span>
                    <span className="mt-1 tabular-nums">{d.dayNum}</span>
                    <span className={`w-1 h-1 rounded-full mt-1 ${d.hasEv ? (active ? 'bg-white' : 'bg-[#27C58A]') : 'bg-transparent'}`} />
                  </button>
                );
              })}
            </div>

            {/* Événements du jour */}
            <div className="space-y-2.5 pt-1">
              {eventsForSelectedDay.length === 0 ? (
                <div className="text-center py-5 text-xs text-[#6E7CA0] bg-[#10172D]/60 rounded-lg border border-dashed border-[#293451]">
                  Aucun événement planifié pour le {formatDateFr(selectedDate)}.
                </div>
              ) : (
                eventsForSelectedDay.map((ev) => {
                  const meta = EVENT_CATEGORY_META[ev.category] || EVENT_CATEGORY_META.meeting;
                  return (
                    <div
                      key={ev.id}
                      className="p-3 rounded-lg bg-[#10172D] border border-[#293451] space-y-2 group"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#F4F6FF] truncate">{ev.title}</div>
                          <div className="text-[11px] text-[#6E7CA0] mt-0.5">
                            {ev.eventDate !== selectedDate ? `${formatDateFr(ev.eventDate)} · ` : ''}
                            {ev.startTime} - {ev.endTime}
                          </div>
                        </div>
                        <span className={`px-2 py-0.5 rounded text-[10px] font-medium border shrink-0 ${meta.cls}`}>
                          {meta.label}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-[11px] text-[#A3AEC7] truncate">
                          {ev.participants || ev.location || organization.name}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteEvent(ev.id)}
                          className="text-[#6E7CA0] hover:text-[#F16B78] transition-colors cursor-pointer"
                          title="Supprimer l'événement"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Panneau Demandes de congés */}
          <div className="rounded-xl bg-[#090E22] border border-[#293451] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#F4F6FF]">Demandes de congés</h3>
              <button
                type="button"
                onClick={() => onNavigate('leaves')}
                className="px-2.5 py-1 rounded-md bg-[#151E38] border border-[#293451] text-[11px] font-medium text-[#8DA0FF] hover:text-white cursor-pointer"
              >
                Voir tout
              </button>
            </div>

            {pendingLeaves.length === 0 ? (
              <div className="text-xs text-[#6E7CA0] py-4 text-center">
                Aucune demande en attente de validation.
              </div>
            ) : (
              <div className="space-y-2.5">
                {pendingLeaves.slice(0, 4).map((lr) => {
                  const emp = empMap.get(lr.employeeId);
                  const empName = emp ? `${emp.firstName} ${emp.lastName}` : 'Salarié';
                  return (
                    <div
                      key={lr.id}
                      className="p-2.5 rounded-lg bg-[#10172D] border border-[#293451] flex items-center justify-between gap-2.5"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <EmployeeAvatar name={empName} size="sm" />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#F4F6FF] truncate">{empName}</div>
                          <div className="text-[11px] text-[#A3AEC7] truncate">
                            {formatDateFr(lr.startDate)} → {formatDateFr(lr.endDate)}
                          </div>
                        </div>
                      </div>
                      {permissions.canApproveLeaves ? (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleQuickLeaveDecision(lr.id, 'approved')}
                            title="Approuver"
                            className="w-7 h-7 rounded-md bg-[#27C58A]/15 border border-[#27C58A]/40 text-[#27C58A] hover:bg-[#27C58A]/25 flex items-center justify-center cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleQuickLeaveDecision(lr.id, 'rejected')}
                            title="Refuser"
                            className="w-7 h-7 rounded-md bg-[#F16B78]/15 border border-[#F16B78]/40 text-[#F16B78] hover:bg-[#F16B78]/25 flex items-center justify-center cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <StatusBadge label="En attente" tone="warning" />
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Modale Ajout d'événement calendrier */}
      <HrModal
        open={eventModalOpen}
        onClose={() => setEventModalOpen(false)}
        title="Nouvel événement d'entreprise"
        subtitle="Réunion d'équipe, rendez-vous, atelier ou échéance importante"
      >
        <form onSubmit={handleCreateEvent} className="space-y-3.5">
          <Field label="Titre" required>
            <input
              type="text"
              required
              value={evForm.title}
              onChange={(e) => setEvForm({ ...evForm, title: e.target.value })}
              placeholder="Ex : Réunion hebdomadaire Maintenance"
              className={hrInputClass}
            />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Catégorie">
              <select
                value={evForm.category}
                onChange={(e) => setEvForm({ ...evForm, category: e.target.value })}
                className={hrInputClass}
              >
                <option value="meeting">Réunion</option>
                <option value="interview">Rendez-vous</option>
                <option value="todo">Action</option>
                <option value="training">Atelier / Session</option>
                <option value="hr_deadline">Échéance</option>
              </select>
            </Field>
            <Field label="Date" required>
              <input
                type="date"
                required
                value={evForm.eventDate}
                onChange={(e) => setEvForm({ ...evForm, eventDate: e.target.value })}
                className={hrInputClass}
              />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Heure début">
              <input
                type="time"
                value={evForm.startTime}
                onChange={(e) => setEvForm({ ...evForm, startTime: e.target.value })}
                className={hrInputClass}
              />
            </Field>
            <Field label="Heure fin">
              <input
                type="time"
                value={evForm.endTime}
                onChange={(e) => setEvForm({ ...evForm, endTime: e.target.value })}
                className={hrInputClass}
              />
            </Field>
          </div>
          <Field label="Participants">
            <input
              type="text"
              value={evForm.participants}
              onChange={(e) => setEvForm({ ...evForm, participants: e.target.value })}
              placeholder="Noms ou équipes concernées"
              className={hrInputClass}
            />
          </Field>
          <Field label="Notes">
            <textarea
              rows={2}
              value={evForm.notes}
              onChange={(e) => setEvForm({ ...evForm, notes: e.target.value })}
              className={hrTextareaClass}
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setEventModalOpen(false)} className={hrBtnSecondary}>
              Annuler
            </button>
            <button type="submit" disabled={eventBusy} className={hrBtnPrimary}>
              {eventBusy ? 'Enregistrement...' : 'Enregistrer'}
            </button>
          </div>
        </form>
      </HrModal>
    </div>
  );
};
