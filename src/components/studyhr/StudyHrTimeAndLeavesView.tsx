import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertCircle,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  LogIn,
  LogOut,
  Plus,
  Settings2,
  ShieldAlert,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import type { StudyHrAttendancePolicy, StudyHrWorkspacePayload } from './types';
import {
  approvalTone,
  EmployeeAvatar,
  EmptyState,
  Field,
  formatDateFr,
  hrBtnPrimary,
  hrBtnSecondary,
  hrInputClass,
  HrModal,
  hrTextareaClass,
  sanitizeSpreadsheetRows,
  SectionHeader,
  StatusBadge,
} from './StudyHrUi';
import { studyHrApi } from '../../services/studyHrApi';
import { getSectionBreadcrumb } from './StudyHrSectionsAndFilesView';

type TimeLeavesSection = 'attendance' | 'schedules' | 'overtime' | 'leaves' | 'leave_balances';

interface Props {
  section: TimeLeavesSection;
  workspace: StudyHrWorkspacePayload;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

export const StudyHrTimeAndLeavesView: React.FC<Props> = ({
  section,
  workspace,
  onRefresh,
  onToast,
}) => {
  const { organization, permissions, myEmployeeId } = workspace;
  const tenantId = organization.id;
  const empMap = useMemo(() => new Map(workspace.employees.map((e) => [e.id, e])), [workspace.employees]);
  const deptMap = useMemo(() => new Map(workspace.departments.map((d) => [d.id, d])), [workspace.departments]);
  const ltMap = useMemo(() => new Map(workspace.leaveTypes.map((t) => [t.id, t])), [workspace.leaveTypes]);

  const [modalKind, setModalKind] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [attendanceSubTab, setAttendanceSubTab] = useState<'today' | 'schedules' | 'corrections'>('today');
  const [leavesSubTab, setLeavesSubTab] = useState<'requests' | 'balances'>('requests');

  const todayIso = workspace.serverLocalDate || new Date().toISOString().slice(0, 10);
  const activePolicy: StudyHrAttendancePolicy = workspace.attendancePolicy || {
    workStartTime: '08:00',
    workEndTime: '17:00',
    clockInWindowStart: '07:00',
    clockInWindowEnd: '10:00',
    clockOutWindowStart: '16:00',
    clockOutWindowEnd: '20:00',
    breakMinutes: 60,
    toleranceLateMinutes: 10,
    workDays: 'Mon,Tue,Wed,Thu,Fri',
    strictWindows: true,
    updatedAt: 0,
  };

  const [todayFilter, setTodayFilter] = useState<'all' | 'present' | 'late' | 'absent' | 'leave'>('all');
  const [policyForm, setPolicyForm] = useState<StudyHrAttendancePolicy>(activePolicy);
  const [backupClockForm, setBackupClockForm] = useState({
    employeeId: workspace.employees[0]?.id || '',
    eventType: 'clock_in' as 'clock_in' | 'clock_out',
    workDate: todayIso,
    note: '',
  });
  const [schedForm, setSchedForm] = useState({ name: '', scheduleType: 'fixed', startTime: '08:00', endTime: '17:00', breakMinutes: 60, workDays: 'Mon,Tue,Wed,Thu,Fri', toleranceLateMinutes: 10 });
  const [corrForm, setCorrForm] = useState({ employeeId: workspace.employees[0]?.id || myEmployeeId || '', workDate: todayIso, requestedIn: '08:00', requestedOut: '17:00', reason: '' });
  const [leaveForm, setLeaveForm] = useState({
    employeeId: workspace.employees[0]?.id || myEmployeeId || '',
    leaveTypeId: workspace.leaveTypes[0]?.id || '',
    startDate: todayIso,
    endDate: todayIso,
    isHourlyPermission: false,
    hoursCount: 2,
    reason: '',
  });
  const [leaveFilter, setLeaveFilter] = useState('all');
  const [ltForm, setLtForm] = useState({ name: '', code: '', annualAllowanceDays: 10, requiresAttachment: false, isMedical: false, paid: true, carryOverMaxDays: 0, color: '#435BFF' });
  const [holForm, setHolForm] = useState({ holidayDate: todayIso, name: '', recurring: true });

  const handleExportAttendance = async (format: 'XLSX' | 'CSV') => {
    const rows = workspace.attendanceEvents.map((a) => {
      const emp = empMap.get(a.employeeId);
      return {
        Date: a.workDate,
        Heure: new Date(a.recordedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }),
        Matricule: emp?.matricule || '',
        Employé: emp ? `${emp.firstName} ${emp.lastName}` : '',
        Section: emp ? getSectionBreadcrumb(emp.departmentId, deptMap) : '',
        Type: a.eventType === 'clock_in' ? 'Entrée' : a.eventType === 'clock_out' ? 'Sortie' : a.eventType,
        RetardMin: a.lateMinutes || 0,
        DuréeMin: a.workedMinutes || 0,
        Note: a.note || '',
      };
    });
    const safeRows = sanitizeSpreadsheetRows<Record<string, unknown>>(
      rows.length > 0 ? rows : [{ Information: 'Aucun pointage enregistré' }]
    );
    const ws = XLSX.utils.json_to_sheet(safeRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Presences');
    XLSX.writeFile(wb, `EntreprisePro_Presences_${todayIso}.${format.toLowerCase()}`);
    await studyHrApi.logExportAudit(tenantId, { reportType: 'attendance', format, classification: 'standard', rowCount: rows.length }).catch(() => {});
    onToast(`Export des présences (${format}) téléchargé.`, 'success');
  };

  const openPolicyModal = () => {
    setPolicyForm({ ...activePolicy });
    setModalKind('policy');
  };

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await studyHrApi.updateAttendancePolicy(tenantId, policyForm);
      setModalKind(null);
      onToast('Règles et plages de pointage mises à jour pour toute l\'entreprise.', 'success');
      await onRefresh();
    } catch (err: any) {
      onToast(err?.message || 'Impossible de mettre à jour les horaires.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleBackupClock = async (e: React.FormEvent) => {
    e.preventDefault();
    const empId = backupClockForm.employeeId || workspace.employees[0]?.id;
    if (!empId) {
      onToast('Sélectionnez un collaborateur.', 'error');
      return;
    }
    if (!backupClockForm.note.trim() || backupClockForm.note.trim().length < 4) {
      onToast('Veuillez indiquer le motif de cette saisie de secours.', 'error');
      return;
    }
    setBusy(true);
    try {
      await studyHrApi.recordAttendance(tenantId, {
        employeeId: empId,
        eventType: backupClockForm.eventType,
        workDate: backupClockForm.workDate,
        note: backupClockForm.note.trim(),
        isHrBackup: true,
        source: 'hr_backup',
      });
      setModalKind(null);
      setBackupClockForm((prev) => ({ ...prev, note: '' }));
      onToast('Pointage de secours enregistré dans le journal.', 'success');
      await onRefresh();
    } catch (err: any) {
      onToast(err?.message || "Impossible d'enregistrer le pointage.", 'error');
    } finally {
      setBusy(false);
    }
  };

  const WEEKDAY_ITEMS = [
    { key: 'Mon', label: 'Lun' },
    { key: 'Tue', label: 'Mar' },
    { key: 'Wed', label: 'Mer' },
    { key: 'Thu', label: 'Jeu' },
    { key: 'Fri', label: 'Ven' },
    { key: 'Sat', label: 'Sam' },
    { key: 'Sun', label: 'Dim' },
  ];

  const togglePolicyWorkDay = (dayKey: string) => {
    const current = policyForm.workDays.split(',').map((d) => d.trim()).filter(Boolean);
    const exists = current.includes(dayKey);
    const next = exists ? current.filter((d) => d !== dayKey) : [...current, dayKey];
    const ordered = WEEKDAY_ITEMS.map((w) => w.key).filter((k) => next.includes(k));
    setPolicyForm((prev) => ({ ...prev, workDays: ordered.join(',') }));
  };

  const EVENT_LABELS_FR: Record<string, { label: string; tone: 'success' | 'info' | 'violet' | 'neutral' }> = {
    clock_in: { label: 'Entrée', tone: 'success' },
    clock_out: { label: 'Sortie', tone: 'info' },
    remote: { label: 'Télétravail', tone: 'violet' },
    mission: { label: 'Mission', tone: 'violet' },
    break_start: { label: 'Pause', tone: 'neutral' },
  };

  const SOURCE_LABELS_FR: Record<string, string> = {
    web: 'Portail employé',
    mobile: 'Portail mobile',
    hr_backup: 'Saisie direction',
    manager: 'Responsable',
    terminal: 'Terminal',
  };

  const pendingCorrectionsCount = workspace.attendanceCorrections.filter((c) => c.status === 'pending').length;

  const effectiveSection: TimeLeavesSection =
    section === 'attendance'
      ? attendanceSubTab === 'schedules'
        ? 'schedules'
        : attendanceSubTab === 'corrections'
        ? 'overtime'
        : 'attendance'
      : section === 'leaves'
      ? leavesSubTab === 'balances'
        ? 'leave_balances'
        : 'leaves'
      : section;

  const renderAttendanceSubNav = () => (
    <div className="flex flex-wrap items-center gap-1.5 bg-[#090E22] border border-[#293451] rounded-xl p-1 w-fit">
      {[
        { id: 'today' as const, label: 'Présences & Pointages' },
        { id: 'schedules' as const, label: 'Horaires & Équipes' },
        { id: 'corrections' as const, label: `Corrections${pendingCorrectionsCount > 0 ? ` (${pendingCorrectionsCount})` : ''}` },
      ].map((t) => (
        <button
          key={t.id}
          type="button"
          onClick={() => setAttendanceSubTab(t.id)}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
            attendanceSubTab === t.id ? 'bg-[#435BFF] text-white' : 'text-[#A3AEC7] hover:text-white'
          }`}
        >
          {t.label}
        </button>
      ))}
    </div>
  );

  const renderLeavesSubNav = () => (
    <div className="flex flex-wrap items-center gap-1.5 bg-[#090E22] border border-[#293451] rounded-xl p-1 w-fit">
      {[
        { id: 'requests' as const, label: 'Demandes de congés' },
        { id: 'balances' as const, label: 'Soldes & Jours fériés' },
      ].map((t) => (
        <button
          key={t.id}
          type="button"
          onClick={() => setLeavesSubTab(t.id)}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
            leavesSubTab === t.id ? 'bg-[#435BFF] text-white' : 'text-[#A3AEC7] hover:text-white'
          }`}
        >
          {t.label}
        </button>
      ))}
    </div>
  );

  // ==================== 1. SUPERVISION PRÉSENCES & POINTAGES (ENTREPRISE) ====================
  if (effectiveSection === 'attendance') {
    const activeEmployees = workspace.employees.filter(
      (e) => e.status === 'active' || e.status === 'probation' || e.status === 'onboarding' || e.status === 'intern'
    );
    const todayEvents = workspace.attendanceEvents.filter((a) => a.workDate === todayIso);
    const onLeaveIds = new Set(
      workspace.leaveRequests
        .filter((l) => l.status === 'approved' && l.startDate <= todayIso && l.endDate >= todayIso)
        .map((l) => l.employeeId)
    );

    const todayRows = activeEmployees.map((emp) => {
      const evs = todayEvents.filter((a) => a.employeeId === emp.id);
      const clockIn = evs.find((a) => a.eventType === 'clock_in') || null;
      const clockOut = evs.find((a) => a.eventType === 'clock_out') || null;
      const isOnLeave = onLeaveIds.has(emp.id);
      const isLate = Boolean(clockIn && clockIn.lateMinutes > 0);
      const status: 'leave' | 'done' | 'present' | 'absent' = isOnLeave
        ? 'leave'
        : clockIn && clockOut
        ? 'done'
        : clockIn
        ? 'present'
        : 'absent';
      return { emp, clockIn, clockOut, isOnLeave, isLate, status };
    });

    const presentCount = todayRows.filter((r) => r.status === 'present' || r.status === 'done').length;
    const lateCount = todayRows.filter((r) => r.isLate).length;
    const absentCount = todayRows.filter((r) => r.status === 'absent').length;
    const leaveCount = todayRows.filter((r) => r.status === 'leave').length;

    const filteredTodayRows = todayRows.filter((r) => {
      if (todayFilter === 'present') return r.status === 'present' || r.status === 'done';
      if (todayFilter === 'late') return r.isLate;
      if (todayFilter === 'absent') return r.status === 'absent';
      if (todayFilter === 'leave') return r.status === 'leave';
      return true;
    });

    const formatLocalTime = (ts: number) =>
      new Date(ts).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

    const activeWorkDaysFr = WEEKDAY_ITEMS.filter((w) =>
      activePolicy.workDays.split(',').map((d) => d.trim()).includes(w.key)
    )
      .map((w) => w.label)
      .join(', ');

    return (
      <div className="space-y-5">
        <SectionHeader
          breadcrumb="Suivi quotidien / Présences & Horaires"
          title="Suivi des présences & Pointages"
          subtitle="Consultez en temps réel les arrivées et départs pointés par vos employés et stagiaires, et exportez vos feuilles de présence."
          actions={
            <>
              <button type="button" onClick={() => handleExportAttendance('XLSX')} className={hrBtnSecondary}>
                <FileSpreadsheet className="w-4 h-4 text-[#27C58A]" />
                <span>Excel</span>
              </button>
              <button type="button" onClick={() => handleExportAttendance('CSV')} className={hrBtnSecondary}>
                <Download className="w-4 h-4 text-[#8DA0FF]" />
                <span>CSV</span>
              </button>
              {(permissions.canManageEmployees || permissions.canApproveLeaves) && (
                <>
                  {(permissions.canManageEmployees || permissions.canManageOrg) && (
                    <button type="button" onClick={openPolicyModal} className={hrBtnPrimary}>
                      <Settings2 className="w-4 h-4" />
                      <span>Horaires de pointage</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={workspace.employees.length === 0}
                    onClick={() => {
                      setBackupClockForm({
                        employeeId: workspace.employees[0]?.id || '',
                        eventType: 'clock_in',
                        workDate: todayIso,
                        note: '',
                      });
                      setModalKind('hr_backup_clock');
                    }}
                    className={hrBtnSecondary}
                  >
                    <Clock className="w-4 h-4" />
                    <span>Saisie de secours</span>
                  </button>
                </>
              )}
            </>
          }
        />

        {renderAttendanceSubNav()}

        {/* Carte règles de pointage actives */}
        <div className="rounded-xl bg-[#090E22] border border-[#293451] p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="p-3 rounded-lg bg-[#10172D] border border-[#293451]">
            <div className="text-[11px] text-[#6E7CA0] flex items-center gap-1.5">
              <LogIn className="w-3.5 h-3.5 text-[#27C58A]" />
              <span>Plage d'arrivée autorisée</span>
            </div>
            <div className="text-sm font-semibold text-[#F4F6FF] mt-1 tabular-nums">
              {activePolicy.clockInWindowStart} — {activePolicy.clockInWindowEnd}
            </div>
            <div className="text-[11px] text-[#A3AEC7] mt-0.5">
              Début prévu {activePolicy.workStartTime} (+{activePolicy.toleranceLateMinutes} min tol.)
            </div>
          </div>

          <div className="p-3 rounded-lg bg-[#10172D] border border-[#293451]">
            <div className="text-[11px] text-[#6E7CA0] flex items-center gap-1.5">
              <LogOut className="w-3.5 h-3.5 text-[#8DA0FF]" />
              <span>Plage de sortie autorisée</span>
            </div>
            <div className="text-sm font-semibold text-[#F4F6FF] mt-1 tabular-nums">
              {activePolicy.clockOutWindowStart} — {activePolicy.clockOutWindowEnd}
            </div>
            <div className="text-[11px] text-[#A3AEC7] mt-0.5">
              Fin prévue {activePolicy.workEndTime} · Pause {activePolicy.breakMinutes} min
            </div>
          </div>

          <div className="p-3 rounded-lg bg-[#10172D] border border-[#293451]">
            <div className="text-[11px] text-[#6E7CA0]">Jours ouvrés & Fuseau</div>
            <div className="text-sm font-semibold text-[#F4F6FF] mt-1 truncate">
              {activeWorkDaysFr || 'Lun - Ven'}
            </div>
            <div className="text-[11px] text-[#A3AEC7] mt-0.5">{organization.timezone}</div>
          </div>

          <div className="p-3 rounded-lg bg-[#10172D] border border-[#293451] flex flex-col justify-between">
            <div className="text-[11px] text-[#6E7CA0]">Contrôle horaire quotidien</div>
            <div className="mt-1">
              <StatusBadge
                label={activePolicy.strictWindows ? '1 entrée & 1 sortie (plages strictes)' : '1 entrée & 1 sortie (souple)'}
                tone={activePolicy.strictWindows ? 'info' : 'neutral'}
              />
            </div>
            <div className="text-[11px] text-[#6E7CA0] mt-1">
              Aucun doublon possible le même jour
            </div>
          </div>
        </div>

        {/* 4 compteurs live du jour */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <button
            type="button"
            onClick={() => setTodayFilter(todayFilter === 'present' ? 'all' : 'present')}
            className={`rounded-xl border p-3.5 text-left transition-colors cursor-pointer ${
              todayFilter === 'present'
                ? 'bg-[#27C58A]/15 border-[#27C58A]/50'
                : 'bg-[#090E22] border-[#293451] hover:border-[#27C58A]/40'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-[#A3AEC7]">Présents aujourd'hui</span>
              <CheckCircle2 className="w-4 h-4 text-[#27C58A]" />
            </div>
            <div className="text-2xl font-bold text-[#F4F6FF] mt-1 tabular-nums">{presentCount}</div>
          </button>

          <button
            type="button"
            onClick={() => setTodayFilter(todayFilter === 'late' ? 'all' : 'late')}
            className={`rounded-xl border p-3.5 text-left transition-colors cursor-pointer ${
              todayFilter === 'late'
                ? 'bg-[#F3B64B]/15 border-[#F3B64B]/50'
                : 'bg-[#090E22] border-[#293451] hover:border-[#F3B64B]/40'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-[#A3AEC7]">Arrivées en retard</span>
              <AlertCircle className="w-4 h-4 text-[#F3B64B]" />
            </div>
            <div className="text-2xl font-bold text-[#F4F6FF] mt-1 tabular-nums">{lateCount}</div>
          </button>

          <button
            type="button"
            onClick={() => setTodayFilter(todayFilter === 'absent' ? 'all' : 'absent')}
            className={`rounded-xl border p-3.5 text-left transition-colors cursor-pointer ${
              todayFilter === 'absent'
                ? 'bg-[#F16B78]/15 border-[#F16B78]/50'
                : 'bg-[#090E22] border-[#293451] hover:border-[#F16B78]/40'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-[#A3AEC7]">Non pointés</span>
              <UserX className="w-4 h-4 text-[#F16B78]" />
            </div>
            <div className="text-2xl font-bold text-[#F4F6FF] mt-1 tabular-nums">{absentCount}</div>
          </button>

          <button
            type="button"
            onClick={() => setTodayFilter(todayFilter === 'leave' ? 'all' : 'leave')}
            className={`rounded-xl border p-3.5 text-left transition-colors cursor-pointer ${
              todayFilter === 'leave'
                ? 'bg-[#755BFF]/15 border-[#755BFF]/50'
                : 'bg-[#090E22] border-[#293451] hover:border-[#755BFF]/40'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-[#A3AEC7]">En congé approuvé</span>
              <UserCheck className="w-4 h-4 text-[#B4A5FF]" />
            </div>
            <div className="text-2xl font-bold text-[#F4F6FF] mt-1 tabular-nums">{leaveCount}</div>
          </button>
        </div>

        {/* Tableau feuille de présence du jour */}
        <div className="rounded-xl bg-[#090E22] border border-[#293451] overflow-hidden">
          <div className="px-4 py-3 bg-[#10172D] border-b border-[#293451] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[#F4F6FF]">
                Feuille de présence du jour · {formatDateFr(todayIso)}
              </h3>
              <p className="text-[11px] text-[#A3AEC7]">
                Chaque employé ou stagiaire pointe son entrée et sa sortie depuis son portail personnel.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: 'all', label: `Tous (${todayRows.length})` },
                { id: 'present', label: `Présents (${presentCount})` },
                { id: 'late', label: `Retards (${lateCount})` },
                { id: 'absent', label: `Non pointés (${absentCount})` },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setTodayFilter(f.id as any)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer ${
                    todayFilter === f.id
                      ? 'bg-[#435BFF] text-white'
                      : 'bg-[#090E22] border border-[#293451] text-[#A3AEC7] hover:text-white'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0B1126] border-b border-[#293451] text-[#A3AEC7] uppercase text-[11px]">
                <tr>
                  <th className="px-4 py-2.5">Collaborateur</th>
                  <th className="px-4 py-2.5">Matricule</th>
                  <th className="px-4 py-2.5">Entrée</th>
                  <th className="px-4 py-2.5">Sortie</th>
                  <th className="px-4 py-2.5">Écart / Retard</th>
                  <th className="px-4 py-2.5">État du jour</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#293451]/70">
                {filteredTodayRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-[#6E7CA0]">
                      {activeEmployees.length === 0
                        ? "Ajoutez vos employés et stagiaires puis générez leurs codes d'accès pour suivre leurs présences ici."
                        : 'Aucun collaborateur dans ce filtre pour aujourd\'hui.'}
                    </td>
                  </tr>
                ) : (
                  filteredTodayRows.map(({ emp, clockIn, clockOut, isLate, status }) => (
                    <tr key={emp.id} className="hover:bg-[#10172D]/60">
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2.5">
                          <EmployeeAvatar name={`${emp.firstName} ${emp.lastName}`} size="sm" />
                          <div>
                            <div className="font-semibold text-[#F4F6FF]">{emp.firstName} {emp.lastName}</div>
                            <div className="text-[11px] text-[#6E7CA0]">{emp.jobTitle || 'Collaborateur'}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[#8DA0FF]">{emp.matricule}</td>
                      <td className="px-4 py-2.5 font-mono text-[#F4F6FF]">
                        {clockIn ? formatLocalTime(clockIn.recordedAt) : '—'}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[#F4F6FF]">
                        {clockOut ? formatLocalTime(clockOut.recordedAt) : '—'}
                      </td>
                      <td className="px-4 py-2.5">
                        {isLate ? (
                          <StatusBadge label={`Retard ${clockIn!.lateMinutes} min`} tone="warning" />
                        ) : clockIn ? (
                          <span className="text-[#27C58A]">À l'heure</span>
                        ) : (
                          <span className="text-[#6E7CA0]">—</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        {status === 'done' && <StatusBadge label="Journée complète" tone="success" />}
                        {status === 'present' && <StatusBadge label="En poste" tone="info" />}
                        {status === 'leave' && <StatusBadge label="En congé" tone="violet" />}
                        {status === 'absent' && <StatusBadge label="Non pointé" tone="neutral" />}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Historique complet des pointages */}
        <div className="rounded-xl bg-[#090E22] border border-[#293451] overflow-hidden">
          <div className="px-4 py-3 bg-[#10172D] border-b border-[#293451]">
            <h3 className="text-sm font-semibold text-[#F4F6FF]">Historique des pointages enregistrés</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0B1126] border-b border-[#293451] text-[#A3AEC7] uppercase text-[11px]">
                <tr>
                  <th className="px-4 py-3">Salarié / Stagiaire</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Heure officielle</th>
                  <th className="px-4 py-3">Événement</th>
                  <th className="px-4 py-3">Origine</th>
                  <th className="px-4 py-3">Écarts / Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#293451]/70">
                {workspace.attendanceEvents.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-[#6E7CA0]">Aucun pointage enregistré pour le moment.</td>
                  </tr>
                ) : (
                  workspace.attendanceEvents.slice(0, 60).map((a) => {
                    const emp = empMap.get(a.employeeId);
                    const evMeta = EVENT_LABELS_FR[a.eventType] || { label: a.eventType, tone: 'neutral' as const };
                    return (
                      <tr key={a.id} className="hover:bg-[#10172D]/60">
                        <td className="px-4 py-3 font-semibold text-[#F4F6FF]">{emp ? `${emp.firstName} ${emp.lastName}` : '—'}</td>
                        <td className="px-4 py-3 text-[#A3AEC7]">{formatDateFr(a.workDate)}</td>
                        <td className="px-4 py-3 font-mono text-[#8DA0FF]">
                          {new Date(a.recordedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                        </td>
                        <td className="px-4 py-3"><StatusBadge label={evMeta.label} tone={evMeta.tone} /></td>
                        <td className="px-4 py-3 text-[#A3AEC7]">{SOURCE_LABELS_FR[a.source] || a.source}</td>
                        <td className="px-4 py-3 space-y-1">
                          <div className="flex flex-wrap gap-1.5 items-center">
                            {a.lateMinutes > 0 && <StatusBadge label={`Retard ${a.lateMinutes} min`} tone="warning" />}
                            {a.overtimeMinutes > 0 && <StatusBadge label={`+${a.overtimeMinutes} min sup.`} tone="violet" />}
                            {!a.lateMinutes && !a.overtimeMinutes && <span className="text-[#6E7CA0]">Normal</span>}
                          </div>
                          {a.note && <div className="text-[11px] text-[#A3AEC7]">Note : {a.note}</div>}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Modale Configuration des plages horaires */}
        <HrModal
          open={modalKind === 'policy'}
          onClose={() => setModalKind(null)}
          title="Règles et plages de pointage"
          subtitle="Définissez les heures autorisées d'entrée et de sortie pour le portail de vos collaborateurs."
        >
          <form onSubmit={handleSavePolicy} className="space-y-3.5 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Ouverture pointage entrée" required>
                <input type="time" required value={policyForm.clockInWindowStart} onChange={(e) => setPolicyForm({ ...policyForm, clockInWindowStart: e.target.value })} className={hrInputClass} />
              </Field>
              <Field label="Fermeture pointage entrée" required>
                <input type="time" required value={policyForm.clockInWindowEnd} onChange={(e) => setPolicyForm({ ...policyForm, clockInWindowEnd: e.target.value })} className={hrInputClass} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Début officiel de journée" required>
                <input type="time" required value={policyForm.workStartTime} onChange={(e) => setPolicyForm({ ...policyForm, workStartTime: e.target.value })} className={hrInputClass} />
              </Field>
              <Field label="Fin officielle de journée" required>
                <input type="time" required value={policyForm.workEndTime} onChange={(e) => setPolicyForm({ ...policyForm, workEndTime: e.target.value })} className={hrInputClass} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Ouverture pointage sortie" required>
                <input type="time" required value={policyForm.clockOutWindowStart} onChange={(e) => setPolicyForm({ ...policyForm, clockOutWindowStart: e.target.value })} className={hrInputClass} />
              </Field>
              <Field label="Fermeture pointage sortie" required>
                <input type="time" required value={policyForm.clockOutWindowEnd} onChange={(e) => setPolicyForm({ ...policyForm, clockOutWindowEnd: e.target.value })} className={hrInputClass} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Tolérance retard (minutes)">
                <input type="number" min={0} max={120} value={policyForm.toleranceLateMinutes} onChange={(e) => setPolicyForm({ ...policyForm, toleranceLateMinutes: Number(e.target.value) })} className={hrInputClass} />
              </Field>
              <Field label="Pause déjeuner (minutes)">
                <input type="number" min={0} max={240} value={policyForm.breakMinutes} onChange={(e) => setPolicyForm({ ...policyForm, breakMinutes: Number(e.target.value) })} className={hrInputClass} />
              </Field>
            </div>
            <div>
              <div className="text-xs font-medium text-[#A3AEC7] mb-1.5">Jours ouvrés autorisés au pointage</div>
              <div className="flex flex-wrap gap-1.5">
                {WEEKDAY_ITEMS.map((day) => {
                  const active = policyForm.workDays.split(',').map((d) => d.trim()).includes(day.key);
                  return (
                    <button
                      key={day.key}
                      type="button"
                      onClick={() => togglePolicyWorkDay(day.key)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                        active
                          ? 'bg-[#435BFF] border-[#435BFF] text-white'
                          : 'bg-[#10172D] border-[#293451] text-[#A3AEC7]'
                      }`}
                    >
                      {day.label}
                    </button>
                  );
                })}
              </div>
            </div>
            <label className="flex items-start gap-2.5 p-3 rounded-lg bg-[#10172D] border border-[#293451] cursor-pointer">
              <input
                type="checkbox"
                checked={policyForm.strictWindows}
                onChange={(e) => setPolicyForm({ ...policyForm, strictWindows: e.target.checked })}
                className="mt-0.5"
              />
              <span className="text-[#A3AEC7] leading-relaxed">
                <strong className="text-[#F4F6FF] block">Bloquer les pointages hors plages horaires</strong>
                En dehors de ces horaires, l'employé ne pourra plus pointer directement et devra envoyer une demande de régularisation motivée.
              </span>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setModalKind(null)} className={hrBtnSecondary}>Annuler</button>
              <button type="submit" disabled={busy} className={hrBtnPrimary}>{busy ? 'Enregistrement...' : 'Enregistrer les règles'}</button>
            </div>
          </form>
        </HrModal>

        {/* Modale Saisie RH de secours (auditée) */}
        <HrModal
          open={modalKind === 'hr_backup_clock'}
          onClose={() => setModalKind(null)}
          title="Saisie de secours (pointage)"
          subtitle="À utiliser uniquement en cas d'oubli, panne de téléphone ou incident de pointage d'un membre."
        >
          <form onSubmit={handleBackupClock} className="space-y-3.5 text-xs">
            <Field label="Collaborateur concerné" required>
              <select
                required
                value={backupClockForm.employeeId}
                onChange={(e) => setBackupClockForm({ ...backupClockForm, employeeId: e.target.value })}
                className={hrInputClass}
              >
                {workspace.employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.firstName} {e.lastName} ({e.matricule})
                  </option>
                ))}
              </select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Date concernée" required>
                <input
                  type="date"
                  required
                  value={backupClockForm.workDate}
                  onChange={(e) => setBackupClockForm({ ...backupClockForm, workDate: e.target.value })}
                  className={hrInputClass}
                />
              </Field>
              <Field label="Type de pointage" required>
                <select
                  value={backupClockForm.eventType}
                  onChange={(e) => setBackupClockForm({ ...backupClockForm, eventType: e.target.value as 'clock_in' | 'clock_out' })}
                  className={hrInputClass}
                >
                  <option value="clock_in">Entrée (arrivée)</option>
                  <option value="clock_out">Sortie (départ)</option>
                </select>
              </Field>
            </div>
            <Field label="Motif obligatoire (consigné au journal)" required>
              <textarea
                required
                rows={2}
                value={backupClockForm.note}
                onChange={(e) => setBackupClockForm({ ...backupClockForm, note: e.target.value })}
                placeholder="Ex : Téléphone déchargé à l'arrivée, présence vérifiée sur site..."
                className={hrTextareaClass}
              />
            </Field>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setModalKind(null)} className={hrBtnSecondary}>Annuler</button>
              <button type="submit" disabled={busy} className={hrBtnPrimary}>{busy ? 'Enregistrement...' : 'Valider la saisie'}</button>
            </div>
          </form>
        </HrModal>
      </div>
    );
  }

  // ==================== 2. HORAIRES & PLANNINGS ====================
  if (effectiveSection === 'schedules') {
    return (
      <div className="space-y-5">
        <SectionHeader
          breadcrumb="Suivi quotidien / Horaires & Équipes"
          title="Horaires de travail & Équipes"
          subtitle="Horaires fixes, variables, équipes tournantes, travail de nuit et temps partiel."
          actions={
            (permissions.canManageEmployees || permissions.canManageOrg) && (
              <button type="button" onClick={() => setModalKind('schedule')} className={hrBtnPrimary}>
                <Plus className="w-4 h-4" />
                <span>Nouvel horaire</span>
              </button>
            )
          }
        />
        {renderAttendanceSubNav()}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {workspace.schedules.map((s) => (
            <div key={s.id} className="rounded-xl bg-[#090E22] border border-[#293451] p-4 space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#F4F6FF]">{s.name}</h3>
                <StatusBadge label={s.scheduleType} tone="info" />
              </div>
              <div className="text-xs text-[#A3AEC7]">
                Plage : <strong className="text-[#F4F6FF]">{s.startTime} — {s.endTime}</strong> · Pause {s.breakMinutes} min
              </div>
              <div className="text-[11px] text-[#6E7CA0]">
                Jours : {s.workDays} · Tolérance retard : {s.toleranceLateMinutes} min
              </div>
            </div>
          ))}
        </div>

        <HrModal open={modalKind === 'schedule'} onClose={() => setModalKind(null)} title="Créer un modèle d'horaire">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              try {
                await studyHrApi.createSchedule(tenantId, schedForm);
                setModalKind(null);
                setSchedForm({ ...schedForm, name: '' });
                onToast('Horaire créé.', 'success');
                await onRefresh();
              } finally { setBusy(false); }
            }}
            className="space-y-3"
          >
            <Field label="Nom" required><input required value={schedForm.name} onChange={(e) => setSchedForm({ ...schedForm, name: e.target.value })} placeholder="Ex : Équipe Nuit Usine" className={hrInputClass} /></Field>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Type">
                <select value={schedForm.scheduleType} onChange={(e) => setSchedForm({ ...schedForm, scheduleType: e.target.value })} className={hrInputClass}>
                  <option value="fixed">Fixe</option>
                  <option value="flexible">Variable</option>
                  <option value="shift">Tournant</option>
                  <option value="night">Nuit</option>
                  <option value="part_time">Temps partiel</option>
                </select>
              </Field>
              <Field label="Début"><input type="time" value={schedForm.startTime} onChange={(e) => setSchedForm({ ...schedForm, startTime: e.target.value })} className={hrInputClass} /></Field>
              <Field label="Fin"><input type="time" value={schedForm.endTime} onChange={(e) => setSchedForm({ ...schedForm, endTime: e.target.value })} className={hrInputClass} /></Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Pause (minutes)"><input type="number" value={schedForm.breakMinutes} onChange={(e) => setSchedForm({ ...schedForm, breakMinutes: Number(e.target.value) })} className={hrInputClass} /></Field>
              <Field label="Tolérance retard (min)"><input type="number" value={schedForm.toleranceLateMinutes} onChange={(e) => setSchedForm({ ...schedForm, toleranceLateMinutes: Number(e.target.value) })} className={hrInputClass} /></Field>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setModalKind(null)} className={hrBtnSecondary}>Annuler</button>
              <button type="submit" disabled={busy} className={hrBtnPrimary}>Créer</button>
            </div>
          </form>
        </HrModal>
      </div>
    );
  }

  // ==================== 3. RETARDS, HEURES SUP & CORRECTIONS ====================
  if (effectiveSection === 'overtime') {
    return (
      <div className="space-y-5">
        <SectionHeader
          breadcrumb="Suivi quotidien / Corrections de pointage"
          title="Retards & Demandes de régularisation"
          subtitle="Examinez et validez les demandes de correction envoyées par vos employés et stagiaires depuis leur portail."
          actions={
            permissions.canManageEmployees && workspace.employees.length > 0 && (
              <button type="button" onClick={() => setModalKind('correction')} className={hrBtnSecondary}>
                <Plus className="w-4 h-4" />
                <span>Enregistrer une correction</span>
              </button>
            )
          }
        />
        {renderAttendanceSubNav()}

        {workspace.attendanceCorrections.length === 0 ? (
          <EmptyState icon={<Clock className="w-6 h-6" />} title="Aucune demande de correction reçue" description="Lorsque vos employés ou stagiaires signalent un oubli ou un horaire particulier depuis leur portail, leurs demandes apparaissent ici pour validation." />
        ) : (
          <div className="space-y-3">
            {workspace.attendanceCorrections.map((c) => {
              const emp = empMap.get(c.employeeId);
              const st = approvalTone(c.status);
              return (
                <div key={c.id} className="rounded-xl bg-[#090E22] border border-[#293451] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-[#F4F6FF]">{emp ? `${emp.firstName} ${emp.lastName}` : 'Salarié'}</span>
                      <StatusBadge label={st.label} tone={st.tone} />
                    </div>
                    <div className="text-xs text-[#A3AEC7] mt-0.5">
                      Date : {formatDateFr(c.workDate)} · Demandé : {c.requestedIn} → {c.requestedOut}
                    </div>
                    <div className="text-xs text-[#6E7CA0] mt-0.5">Motif : {c.reason}</div>
                  </div>
                  {c.status === 'pending' && permissions.canApproveLeaves && (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await studyHrApi.decideAttendanceCorrection(tenantId, c.id, 'approved');
                            onToast('Correction approuvée.', 'success');
                            await onRefresh();
                          } catch (err: any) { onToast(err?.message || 'Refusé.', 'error'); }
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[#27C58A]/15 border border-[#27C58A]/40 text-[#27C58A] text-xs font-medium cursor-pointer"
                      >
                        Approuver
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await studyHrApi.decideAttendanceCorrection(tenantId, c.id, 'rejected');
                            onToast('Correction refusée.', 'info');
                            await onRefresh();
                          } catch (err: any) { onToast(err?.message || 'Erreur.', 'error'); }
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[#F16B78]/15 border border-[#F16B78]/40 text-[#F16B78] text-xs font-medium cursor-pointer"
                      >
                        Refuser
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <HrModal open={modalKind === 'correction'} onClose={() => setModalKind(null)} title="Enregistrer une régularisation (RH)">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              try {
                await studyHrApi.submitAttendanceCorrection(tenantId, {
                  ...corrForm,
                  employeeId: corrForm.employeeId || workspace.employees[0]?.id || '',
                });
                setModalKind(null);
                setCorrForm({ ...corrForm, reason: '' });
                onToast('Régularisation enregistrée.', 'success');
                await onRefresh();
              } catch (err: any) { onToast(err?.message || 'Erreur.', 'error'); }
              finally { setBusy(false); }
            }}
            className="space-y-3"
          >
            <Field label="Collaborateur" required>
              <select
                required
                value={corrForm.employeeId || workspace.employees[0]?.id || ''}
                onChange={(e) => setCorrForm({ ...corrForm, employeeId: e.target.value })}
                className={hrInputClass}
              >
                {workspace.employees.map((em) => (
                  <option key={em.id} value={em.id}>{em.firstName} {em.lastName} ({em.matricule})</option>
                ))}
              </select>
            </Field>
            <Field label="Date concernée" required><input type="date" required value={corrForm.workDate} onChange={(e) => setCorrForm({ ...corrForm, workDate: e.target.value })} className={hrInputClass} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Entrée réelle"><input type="time" value={corrForm.requestedIn} onChange={(e) => setCorrForm({ ...corrForm, requestedIn: e.target.value })} className={hrInputClass} /></Field>
              <Field label="Sortie réelle"><input type="time" value={corrForm.requestedOut} onChange={(e) => setCorrForm({ ...corrForm, requestedOut: e.target.value })} className={hrInputClass} /></Field>
            </div>
            <Field label="Motif" required><textarea required rows={2} value={corrForm.reason} onChange={(e) => setCorrForm({ ...corrForm, reason: e.target.value })} placeholder="Ex : Oubli badgeage entrée, déplacement client..." className={hrTextareaClass} /></Field>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setModalKind(null)} className={hrBtnSecondary}>Annuler</button>
              <button type="submit" disabled={busy} className={hrBtnPrimary}>Enregistrer</button>
            </div>
          </form>
        </HrModal>
      </div>
    );
  }

  // ==================== 4. CONGÉS, PERMISSIONS & ABSENCES ====================
  if (effectiveSection === 'leaves') {
    const filteredLeaves = workspace.leaveRequests.filter((l) => (leaveFilter === 'all' ? true : l.status === leaveFilter));
    return (
      <div className="space-y-5">
        <SectionHeader
          breadcrumb="Suivi quotidien / Congés & Permissions"
          title="Demandes de congés & Permissions"
          subtitle="Approuvez ou refusez les demandes envoyées par vos employés et stagiaires, ou saisissez une absence manuellement."
          actions={
            permissions.canManageEmployees && (
              <button type="button" onClick={() => setModalKind('leave')} className={hrBtnSecondary}>
                <Plus className="w-4 h-4" />
                <span>Enregistrer une absence</span>
              </button>
            )
          }
        />
        {renderLeavesSubNav()}

        <div className="flex flex-wrap gap-2">
          {[
            { id: 'all', label: 'Toutes' },
            { id: 'pending', label: 'En attente' },
            { id: 'approved', label: 'Approuvées' },
            { id: 'rejected', label: 'Refusées' },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setLeaveFilter(f.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                leaveFilter === f.id ? 'bg-[#435BFF] text-white' : 'bg-[#090E22] border border-[#293451] text-[#A3AEC7]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {filteredLeaves.length === 0 ? (
          <EmptyState icon={<Calendar className="w-6 h-6" />} title="Aucune demande reçue" description="Les demandes de congés et permissions envoyées par vos collaborateurs depuis leur portail s'afficheront ici pour validation." />
        ) : (
          <div className="space-y-3">
            {filteredLeaves.map((lr) => {
              const emp = empMap.get(lr.employeeId);
              const name = emp ? `${emp.firstName} ${emp.lastName}` : 'Salarié';
              const st = approvalTone(lr.status);
              return (
                <div key={lr.id} className="rounded-xl bg-[#090E22] border border-[#293451] p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <EmployeeAvatar name={name} size="sm" />
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-[#F4F6FF]">{name}</span>
                        <StatusBadge label={lr.leaveTypeName} tone={lr.isMedical ? 'error' : 'info'} />
                        <StatusBadge label={st.label} tone={st.tone} />
                      </div>
                      <div className="text-xs text-[#A3AEC7] mt-0.5">
                        {formatDateFr(lr.startDate)} → {formatDateFr(lr.endDate)} ·{' '}
                        {lr.isHourlyPermission ? `${lr.hoursCount} heure(s)` : `${lr.daysCount} jour(s) ouvré(s)`}
                      </div>
                      {lr.reason && <div className="text-xs text-[#6E7CA0] mt-0.5">{lr.reason}</div>}
                      {lr.approverName && <div className="text-[11px] text-[#6E7CA0] mt-0.5">Traité par {lr.approverName}</div>}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {lr.status === 'pending' && permissions.canApproveLeaves && (
                      <>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await studyHrApi.decideLeaveRequest(tenantId, lr.id, 'approved');
                              onToast('Congé approuvé et solde mis à jour.', 'success');
                              await onRefresh();
                            } catch (err: any) { onToast(err?.message || 'Action refusée.', 'error'); }
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#27C58A]/15 border border-[#27C58A]/40 text-[#27C58A] text-xs font-medium cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Approuver</span>
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await studyHrApi.decideLeaveRequest(tenantId, lr.id, 'rejected');
                              onToast('Demande refusée.', 'info');
                              await onRefresh();
                            } catch (err: any) { onToast(err?.message || 'Action refusée.', 'error'); }
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#F16B78]/15 border border-[#F16B78]/40 text-[#F16B78] text-xs font-medium cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>Refuser</span>
                        </button>
                      </>
                    )}
                    {(lr.status === 'pending' || lr.status === 'approved') && (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await studyHrApi.decideLeaveRequest(tenantId, lr.id, 'cancelled');
                            onToast('Demande annulée et solde recrédité.', 'info');
                            await onRefresh();
                          } catch (err: any) { onToast(err?.message || 'Impossible.', 'error'); }
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-[#151E38] border border-[#293451] text-[#A3AEC7] text-xs cursor-pointer"
                      >
                        Annuler
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <HrModal open={modalKind === 'leave'} onClose={() => setModalKind(null)} title="Enregistrer un congé ou une absence">
          {workspace.leaveTypes.length === 0 ? (
            <div className="space-y-3 text-xs text-[#A3AEC7]">
              <p>Aucun type de congé n'est encore configuré dans votre entreprise. Créez d'abord au moins un type de congé (ex : Congés annuels, Permission, Maladie).</p>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setModalKind(null)} className={hrBtnSecondary}>Fermer</button>
                {(permissions.canManageEmployees || permissions.canManageOrg) && (
                  <button type="button" onClick={() => setModalKind('leave_type')} className={hrBtnPrimary}>Créer un type de congé</button>
                )}
              </div>
            </div>
          ) : (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setBusy(true);
                try {
                  await studyHrApi.submitLeaveRequest(tenantId, {
                    ...leaveForm,
                    employeeId: leaveForm.employeeId || myEmployeeId || workspace.employees[0]?.id || '',
                    leaveTypeId: leaveForm.leaveTypeId || workspace.leaveTypes[0]?.id || '',
                  });
                  setModalKind(null);
                  setLeaveForm((f) => ({ ...f, reason: '' }));
                  onToast('Demande enregistrée avec succès.', 'success');
                  await onRefresh();
                } catch (err: any) { onToast(err?.message || 'Erreur.', 'error'); }
                finally { setBusy(false); }
              }}
              className="space-y-3"
            >
              {permissions.canManageEmployees && (
                <Field label="Employé / Stagiaire" required>
                  <select required value={leaveForm.employeeId || workspace.employees[0]?.id || ''} onChange={(e) => setLeaveForm({ ...leaveForm, employeeId: e.target.value })} className={hrInputClass}>
                    {workspace.employees.length === 0 && <option value="">Aucun dossier enregistré</option>}
                    {workspace.employees.map((em) => <option key={em.id} value={em.id}>{em.firstName} {em.lastName}</option>)}
                  </select>
                </Field>
              )}
              <Field label="Type d'absence" required>
                <select required value={leaveForm.leaveTypeId || workspace.leaveTypes[0]?.id || ''} onChange={(e) => setLeaveForm({ ...leaveForm, leaveTypeId: e.target.value })} className={hrInputClass}>
                  {workspace.leaveTypes.map((lt) => <option key={lt.id} value={lt.id}>{lt.name} ({lt.paid ? 'Rémunéré' : 'Sans solde'})</option>)}
                </select>
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Du" required><input type="date" required value={leaveForm.startDate} onChange={(e) => setLeaveForm({ ...leaveForm, startDate: e.target.value })} className={hrInputClass} /></Field>
                <Field label="Au" required><input type="date" required value={leaveForm.endDate} onChange={(e) => setLeaveForm({ ...leaveForm, endDate: e.target.value })} className={hrInputClass} /></Field>
              </div>
              <Field label="Motif"><textarea rows={2} value={leaveForm.reason} onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })} className={hrTextareaClass} /></Field>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setModalKind(null)} className={hrBtnSecondary}>Annuler</button>
                <button type="submit" disabled={busy || workspace.employees.length === 0} className={hrBtnPrimary}>Enregistrer</button>
              </div>
            </form>
          )}
        </HrModal>
      </div>
    );
  }

  // ==================== 5. SOLDES, TYPES & JOURS FÉRIÉS ====================
  return (
    <div className="space-y-5">
      <SectionHeader
        breadcrumb="Suivi quotidien / Soldes & Jours fériés"
        title="Types de congés, Soldes & Jours fériés"
        subtitle="Paramétrage des droits annuels, reports et calendrier officiel des jours fériés."
        actions={
          (permissions.canManageEmployees || permissions.canManageOrg) && (
            <>
              <button type="button" onClick={() => setModalKind('leave_type')} className={hrBtnSecondary}>
                <Plus className="w-4 h-4" />
                <span>Type de congé</span>
              </button>
              <button type="button" onClick={() => setModalKind('holiday')} className={hrBtnPrimary}>
                <Calendar className="w-4 h-4" />
                <span>Jour férié</span>
              </button>
            </>
          )
        }
      />
      {renderLeavesSubNav()}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-xl bg-[#090E22] border border-[#293451] p-4 space-y-3">
          <h3 className="text-sm font-semibold text-[#F4F6FF]">Catégories configurées ({workspace.leaveTypes.length})</h3>
          {workspace.leaveTypes.length === 0 ? (
            <p className="text-xs text-[#6E7CA0] py-3">Aucune catégorie de congé enregistrée. Cliquez sur « Type de congé » pour créer vos règles.</p>
          ) : (
            <div className="space-y-2">
              {workspace.leaveTypes.map((lt) => (
                <div key={lt.id} className="p-3 rounded-lg bg-[#10172D] border border-[#293451] flex items-center justify-between text-xs">
                  <div>
                    <div className="font-semibold text-[#F4F6FF] flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: lt.color }} />
                      <span>{lt.name}</span>
                      <span className="text-[#6E7CA0]">({lt.code})</span>
                    </div>
                    <div className="text-[11px] text-[#A3AEC7] mt-0.5">
                      {lt.annualAllowanceDays} j/an · Report max {lt.carryOverMaxDays} j · {lt.paid ? 'Rémunéré' : 'Non rémunéré'}
                      {lt.isMedical ? ' · Confidentialité médicale' : ''}
                    </div>
                  </div>
                  {lt.isMedical && <ShieldAlert className="w-4 h-4 text-[#F16B78]" />}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl bg-[#090E22] border border-[#293451] p-4 space-y-3">
          <h3 className="text-sm font-semibold text-[#F4F6FF]">Calendrier des jours fériés ({workspace.holidays.length})</h3>
          {workspace.holidays.length === 0 ? (
            <p className="text-xs text-[#6E7CA0] py-3">Aucun jour férié enregistré. Cliquez sur « Jour férié » pour ajouter vos dates officielles.</p>
          ) : (
            <div className="space-y-2">
              {workspace.holidays.map((h) => (
                <div key={h.id} className="p-3 rounded-lg bg-[#10172D] border border-[#293451] flex items-center justify-between text-xs">
                  <div>
                    <div className="font-semibold text-[#F4F6FF]">{h.name}</div>
                    <div className="text-[11px] text-[#6E7CA0]">{h.country || organization.country}</div>
                  </div>
                  <StatusBadge label={formatDateFr(h.holidayDate)} tone="success" />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Table Soldes */}
      <div className="rounded-xl bg-[#090E22] border border-[#293451] overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-[#10172D] border-b border-[#293451] text-[#A3AEC7] uppercase text-[11px]">
            <tr>
              <th className="px-4 py-3">Salarié</th>
              <th className="px-4 py-3">Type</th>
              <th className="px-4 py-3 text-right">Acquis</th>
              <th className="px-4 py-3 text-right">Pris</th>
              <th className="px-4 py-3 text-right">En attente</th>
              <th className="px-4 py-3 text-right">Solde restant</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#293451]/70">
            {workspace.leaveBalances.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-[#6E7CA0]">Aucun solde de congé enregistré.</td>
              </tr>
            ) : (
              workspace.leaveBalances.slice(0, 50).map((b) => {
                const emp = empMap.get(b.employeeId);
                const lt = ltMap.get(b.leaveTypeId);
                const rem = Math.max(0, b.allocatedDays + b.carriedOverDays - b.usedDays - b.pendingDays);
                return (
                  <tr key={b.id} className="hover:bg-[#10172D]/60">
                    <td className="px-4 py-2.5 font-medium text-[#F4F6FF]">{emp ? `${emp.firstName} ${emp.lastName}` : '—'}</td>
                    <td className="px-4 py-2.5 text-[#A3AEC7]">{lt?.name || '—'} ({b.year})</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-[#A3AEC7]">{b.allocatedDays}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-[#A3AEC7]">{b.usedDays}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-[#F3B64B]">{b.pendingDays}</td>
                    <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-[#27C58A]">{rem} j</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <HrModal open={modalKind === 'leave_type'} onClose={() => setModalKind(null)} title="Créer un type de congé">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            try {
              await studyHrApi.createLeaveType(tenantId, ltForm);
              setModalKind(null);
              onToast('Type de congé ajouté.', 'success');
              await onRefresh();
            } finally { setBusy(false); }
          }}
          className="space-y-3"
        >
          <div className="grid grid-cols-2 gap-3">
            <Field label="Nom" required><input required value={ltForm.name} onChange={(e) => setLtForm({ ...ltForm, name: e.target.value })} className={hrInputClass} /></Field>
            <Field label="Code"><input value={ltForm.code} onChange={(e) => setLtForm({ ...ltForm, code: e.target.value })} className={hrInputClass} /></Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Droit annuel (jours)"><input type="number" value={ltForm.annualAllowanceDays} onChange={(e) => setLtForm({ ...ltForm, annualAllowanceDays: Number(e.target.value) })} className={hrInputClass} /></Field>
            <Field label="Report max (jours)"><input type="number" value={ltForm.carryOverMaxDays} onChange={(e) => setLtForm({ ...ltForm, carryOverMaxDays: Number(e.target.value) })} className={hrInputClass} /></Field>
          </div>
          <label className="flex items-center gap-2 text-xs text-[#A3AEC7]"><input type="checkbox" checked={ltForm.isMedical} onChange={(e) => setLtForm({ ...ltForm, isMedical: e.target.checked })} /><span>Catégorie médicale (accès strictement restreint)</span></label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalKind(null)} className={hrBtnSecondary}>Annuler</button>
            <button type="submit" disabled={busy} className={hrBtnPrimary}>Créer</button>
          </div>
        </form>
      </HrModal>

      <HrModal open={modalKind === 'holiday'} onClose={() => setModalKind(null)} title="Ajouter un jour férié">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            try {
              await studyHrApi.createHoliday(tenantId, holForm);
              setModalKind(null);
              setHolForm({ ...holForm, name: '' });
              onToast('Jour férié ajouté.', 'success');
              await onRefresh();
            } finally { setBusy(false); }
          }}
          className="space-y-3"
        >
          <Field label="Date" required><input type="date" required value={holForm.holidayDate} onChange={(e) => setHolForm({ ...holForm, holidayDate: e.target.value })} className={hrInputClass} /></Field>
          <Field label="Libellé" required><input required value={holForm.name} onChange={(e) => setHolForm({ ...holForm, name: e.target.value })} placeholder="Ex : Fête de l'Indépendance" className={hrInputClass} /></Field>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalKind(null)} className={hrBtnSecondary}>Annuler</button>
            <button type="submit" disabled={busy} className={hrBtnPrimary}>Enregistrer</button>
          </div>
        </form>
      </HrModal>
    </div>
  );
};
