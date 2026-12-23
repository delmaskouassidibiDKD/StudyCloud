import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Bell,
  Building2,
  Calendar,
  CalendarDays,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  KeyRound,
  Lock,
  LogIn,
  LogOut,
  Maximize2,
  Megaphone,
  Minimize2,
  Moon,
  RefreshCw,
  Save,
  Send,
  Sun,
  Trash2,
  User,
  Wallet,
  X,
} from 'lucide-react';
import {
  EMPLOYEE_STATUS_LABELS,
  type StudyHrAnnouncement,
  type StudyHrOrganization,
  type StudyHrWorkspacePayload,
} from './types';
import { StudyHr3DIcon } from './StudyHr3DIcon';
import { DriveProFileIcon } from '../drive-pro/DriveProFileIcons';
import { getSectionBreadcrumb } from './StudyHrSectionsAndFilesView';
import {
  approvalTone,
  EmployeeAvatar,
  EmptyState,
  Field,
  formatDateFr,
  formatMoney,
  hrBtnPrimary,
  hrBtnSecondary,
  hrInputClass,
  HrModal,
  hrTextareaClass,
  isSafeDownloadUrl,
  StatusBadge,
} from './StudyHrUi';
import { studyHrApi } from '../../services/studyHrApi';
import { useAuth } from '../../context/AuthContext';
import { useStudyCloudTheme } from '../../utils/studyCloudTheme';
import { setViewerExpandLevel, useViewerExpandLevel } from '../../utils/viewerExpandManager';
import { getWorkerApiUrl } from '../../services/api';
import { isWallpaperAvatarPollution } from '../../utils/wallpaperHelper';
import proLogo from '../../assets/pro-logo.jpg';

type PortalTab = 'clock' | 'news' | 'requests' | 'schedule' | 'dossier';

const PORTAL_ANNOUNCEMENT_META: Record<StudyHrAnnouncement['kind'], { label: string; tone: 'info' | 'success' | 'warning' | 'violet' | 'error' }> = {
  info: { label: 'Information', tone: 'info' },
  salary: { label: 'Salaires prêts', tone: 'success' },
  convocation: { label: 'Convocation', tone: 'warning' },
  event: { label: 'Événement', tone: 'violet' },
  urgent: { label: 'Urgent', tone: 'error' },
};

const WEEKDAY_LABELS: Array<{ code: string; short: string; label: string }> = [
  { code: 'Mon', short: 'Lun', label: 'Lundi' },
  { code: 'Tue', short: 'Mar', label: 'Mardi' },
  { code: 'Wed', short: 'Mer', label: 'Mercredi' },
  { code: 'Thu', short: 'Jeu', label: 'Jeudi' },
  { code: 'Fri', short: 'Ven', label: 'Vendredi' },
  { code: 'Sat', short: 'Sam', label: 'Samedi' },
  { code: 'Sun', short: 'Dim', label: 'Dimanche' },
];

function parseMinutes(hhmm: string): number {
  const [h, m] = String(hhmm || '00:00').split(':').map(Number);
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
}

function formatDurationMinutes(mins: number): string {
  const safe = Math.max(0, Math.round(mins));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return `${h}h ${String(m).padStart(2, '0')}min`;
}

function formatTimeInTz(ts: number, tz: string): string {
  try {
    return new Date(ts).toLocaleTimeString('fr-FR', {
      timeZone: tz || 'Africa/Abidjan',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return new Date(ts).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  }
}

function getLivePartsInTz(nowMs: number, tz: string): {
  timeText: string;
  dateText: string;
  workDate: string;
  minutesOfDay: number;
  weekdayShort: string;
} {
  const safeTz = tz || 'Africa/Abidjan';
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: safeTz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      weekday: 'short',
      hour12: false,
    }).formatToParts(new Date(nowMs));
    const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
    let h = Number(get('hour') || '0');
    if (h === 24) h = 0;
    const min = Number(get('minute') || '0');
    const sec = Number(get('second') || '0');
    const workDate = `${get('year')}-${get('month')}-${get('day')}`;
    const dateText = new Date(nowMs).toLocaleDateString('fr-FR', {
      timeZone: safeTz,
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
    return {
      timeText: `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`,
      dateText,
      workDate,
      minutesOfDay: h * 60 + min,
      weekdayShort: get('weekday') || 'Mon',
    };
  } catch {
    const d = new Date(nowMs);
    return {
      timeText: d.toLocaleTimeString('fr-FR'),
      dateText: d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
      workDate: d.toISOString().slice(0, 10),
      minutesOfDay: d.getHours() * 60 + d.getMinutes(),
      weekdayShort: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()],
    };
  }
}

interface StudyHrEmployeePortalProps {
  user?: { id?: string; email?: string; name?: string; avatar_url?: string } | null;
  workspace: StudyHrWorkspacePayload;
  orgs: StudyHrOrganization[];
  canSwitchToCompanyFace: boolean;
  loading: boolean;
  toast: { msg: string; tone: 'success' | 'error' | 'info' } | null;
  onDismissToast: () => void;
  onBack: () => void;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onSwitchToCompanyFace: () => void;
  onOpenSpaceSwitcher: () => void;
}

export const StudyHrEmployeePortal: React.FC<StudyHrEmployeePortalProps> = ({
  user,
  workspace,
  orgs,
  canSwitchToCompanyFace,
  loading,
  toast,
  onDismissToast,
  onBack,
  onRefresh,
  onToast,
  onSwitchToCompanyFace,
  onOpenSpaceSwitcher,
}) => {
  const auth = useAuth();
  const viewerExpandLevel = useViewerExpandLevel();
  const { isDark, toggleDark } = useStudyCloudTheme();
  const { organization, myEmployeeId, attendancePolicy } = workspace;
  const tenantId = organization.id;
  const tz = organization.timezone || 'Africa/Abidjan';

  const [tab, setTab] = useState<PortalTab>('clock');
  const [notifOpen, setNotifOpen] = useState(false);
  const [clockBusy, setClockBusy] = useState(false);
  const [formBusy, setFormBusy] = useState(false);
  const [avatarLoadError, setAvatarLoadError] = useState(false);

  const displayName = user?.name || auth.user?.name || 'Employé';
  const resolvedAvatarUrl = useMemo(() => {
    const raw = (auth.user?.avatar_url || user?.avatar_url || '').trim();
    if (!raw || isWallpaperAvatarPollution(raw)) return '';
    if (raw.startsWith('http://') || raw.startsWith('https://')) return raw;
    if (/^data:image\/(png|jpeg|jpg|webp);base64,/i.test(raw)) return raw;
    if (raw.startsWith('/')) return `${getWorkerApiUrl().replace(/\/+$/, '')}${raw}`;
    return '';
  }, [auth.user?.avatar_url, user?.avatar_url]);
  const effectiveAvatarSrc = !avatarLoadError && resolvedAvatarUrl ? resolvedAvatarUrl : proLogo;

  // Synchronisation horloge serveur -> décalage stable
  const [serverOffsetMs] = useState<number>(() =>
    workspace.serverNow ? workspace.serverNow - Date.now() : 0
  );
  const [nowMs, setNowMs] = useState<number>(() => Date.now() + serverOffsetMs);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now() + serverOffsetMs), 1000);
    return () => clearInterval(id);
  }, [serverOffsetMs]);

  const liveClock = useMemo(() => getLivePartsInTz(nowMs, tz), [nowMs, tz]);
  const todayDate = workspace.serverLocalDate || liveClock.workDate;

  const myEmp = useMemo(
    () => workspace.employees.find((e) => e.id === myEmployeeId) || null,
    [workspace.employees, myEmployeeId]
  );

  const deptMap = useMemo(
    () => new Map(workspace.departments.map((d) => [d.id, d])),
    [workspace.departments]
  );
  const deptName = useMemo(
    () => (myEmp?.departmentId ? getSectionBreadcrumb(myEmp.departmentId, deptMap) : ''),
    [deptMap, myEmp]
  );
  const siteName = useMemo(
    () => workspace.sites.find((s) => s.id === myEmp?.siteId)?.name || '',
    [workspace.sites, myEmp]
  );

  // Pointages personnels
  const myAttendance = useMemo(
    () => workspace.attendanceEvents.filter((a) => a.employeeId === myEmployeeId),
    [workspace.attendanceEvents, myEmployeeId]
  );
  const todayEvents = useMemo(
    () => myAttendance.filter((a) => a.workDate === todayDate),
    [myAttendance, todayDate]
  );
  const todayClockIn = useMemo(
    () => todayEvents.find((a) => a.eventType === 'clock_in' || a.eventType === 'remote' || a.eventType === 'mission') || null,
    [todayEvents]
  );
  const todayClockOut = useMemo(
    () => todayEvents.find((a) => a.eventType === 'clock_out') || null,
    [todayEvents]
  );

  // Règles horaires du jour
  const allowedDays = useMemo(
    () =>
      String(attendancePolicy?.workDays || 'Mon,Tue,Wed,Thu,Fri')
        .split(',')
        .map((d) => d.trim())
        .filter(Boolean),
    [attendancePolicy]
  );
  const isWorkDayToday = !attendancePolicy?.strictWindows || allowedDays.includes(liveClock.weekdayShort);
  const inStartMin = parseMinutes(attendancePolicy?.clockInWindowStart || '07:00');
  const inEndMin = parseMinutes(attendancePolicy?.clockInWindowEnd || '10:00');
  const outStartMin = parseMinutes(attendancePolicy?.clockOutWindowStart || '16:00');
  const outEndMin = parseMinutes(attendancePolicy?.clockOutWindowEnd || '20:00');

  const isArrivalWindowOpen =
    !attendancePolicy?.strictWindows ||
    (isWorkDayToday && liveClock.minutesOfDay >= inStartMin && liveClock.minutesOfDay <= inEndMin);
  const isDepartureWindowOpen =
    !attendancePolicy?.strictWindows ||
    (isWorkDayToday && liveClock.minutesOfDay >= outStartMin && liveClock.minutesOfDay <= outEndMin);

  const canClockInNow = Boolean(myEmployeeId) && !todayClockIn && isArrivalWindowOpen;
  const canClockOutNow =
    Boolean(myEmployeeId) &&
    !todayClockOut &&
    isDepartureWindowOpen &&
    (!attendancePolicy?.strictWindows || Boolean(todayClockIn));

  // Regroupement des présences par jour pour l'historique personnel
  const dailyHistory = useMemo(() => {
    const byDate = new Map<
      string,
      { workDate: string; clockIn?: number; clockOut?: number; lateMinutes: number; workedMinutes: number }
    >();
    for (const ev of myAttendance) {
      const cur = byDate.get(ev.workDate) || {
        workDate: ev.workDate,
        lateMinutes: 0,
        workedMinutes: 0,
      };
      if (ev.eventType === 'clock_in' || ev.eventType === 'remote' || ev.eventType === 'mission') {
        if (!cur.clockIn || ev.recordedAt < cur.clockIn) cur.clockIn = ev.recordedAt;
        if (ev.lateMinutes > cur.lateMinutes) cur.lateMinutes = ev.lateMinutes;
      }
      if (ev.eventType === 'clock_out') {
        if (!cur.clockOut || ev.recordedAt > cur.clockOut) cur.clockOut = ev.recordedAt;
        if (ev.workedMinutes > cur.workedMinutes) cur.workedMinutes = ev.workedMinutes;
      }
      byDate.set(ev.workDate, cur);
    }
    return Array.from(byDate.values()).sort((a, b) => (a.workDate < b.workDate ? 1 : -1));
  }, [myAttendance]);

  // Données personnelles (congés, corrections, contrat, docs, objectifs, évals, formations)
  const myBalances = useMemo(
    () => workspace.leaveBalances.filter((b) => b.employeeId === myEmployeeId),
    [workspace.leaveBalances, myEmployeeId]
  );
  const myLeaves = useMemo(
    () => workspace.leaveRequests.filter((l) => l.employeeId === myEmployeeId),
    [workspace.leaveRequests, myEmployeeId]
  );
  const myCorrections = useMemo(
    () => workspace.attendanceCorrections.filter((c) => c.employeeId === myEmployeeId),
    [workspace.attendanceCorrections, myEmployeeId]
  );
  const myContracts = useMemo(
    () => workspace.contracts.filter((c) => c.employeeId === myEmployeeId),
    [workspace.contracts, myEmployeeId]
  );
  const myDocs = useMemo(
    () => workspace.documents.filter((d) => !d.employeeId || d.employeeId === myEmployeeId),
    [workspace.documents, myEmployeeId]
  );
  const myPayrollRows = useMemo(
    () =>
      (workspace.payrollVariables || [])
        .filter((p) => p.employeeId === myEmployeeId)
        .sort((a, b) => (a.periodMonth < b.periodMonth ? 1 : -1)),
    [workspace.payrollVariables, myEmployeeId]
  );
  const myAnnouncements = useMemo(
    () => workspace.announcements || [],
    [workspace.announcements]
  );
  const upcomingEvents = useMemo(
    () => (workspace.calendarEvents || []).filter((e) => e.eventDate >= todayDate),
    [workspace.calendarEvents, todayDate]
  );
  const ltMap = useMemo(() => new Map(workspace.leaveTypes.map((t) => [t.id, t])), [workspace.leaveTypes]);
  const unreadNotifsCount = useMemo(
    () => workspace.notifications.filter((n) => !n.isRead).length,
    [workspace.notifications]
  );

  // Modales
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [corrOpen, setCorrOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  const [leaveForm, setLeaveForm] = useState({
    leaveTypeId: workspace.leaveTypes[0]?.id || '',
    startDate: todayDate,
    endDate: todayDate,
    isHourlyPermission: false,
    hoursCount: 2,
    reason: '',
  });
  const [corrForm, setCorrForm] = useState({
    workDate: todayDate,
    requestedIn: attendancePolicy?.workStartTime || '08:00',
    requestedOut: attendancePolicy?.workEndTime || '17:00',
    reason: '',
  });
  const [profileForm, setProfileForm] = useState({
    phone: myEmp?.phone || '',
    address: myEmp?.address || '',
    emergencyContactName: myEmp?.emergencyContactName || '',
    emergencyContactPhone: myEmp?.emergencyContactPhone || '',
  });

  const handleClock = async (eventType: 'clock_in' | 'clock_out') => {
    if (!myEmployeeId) return;
    setClockBusy(true);
    try {
      const res = await studyHrApi.recordAttendance(tenantId, {
        employeeId: myEmployeeId,
        eventType,
        source: 'mobile',
      });
      if (eventType === 'clock_in') {
        onToast(
          res.lateMinutes > 0
            ? `Arrivée enregistrée à ${res.localTime} (retard indicatif ${res.lateMinutes} min).`
            : `Arrivée enregistrée à ${res.localTime}. Bonne journée !`,
          'success'
        );
      } else {
        onToast(
          res.workedMinutes > 0
            ? `Départ enregistré à ${res.localTime} · Durée : ${formatDurationMinutes(res.workedMinutes)}.`
            : `Départ enregistré à ${res.localTime}.`,
          'success'
        );
      }
      await onRefresh();
    } catch (err: any) {
      onToast(err?.message || 'Impossible d\'enregistrer votre pointage.', 'error');
    } finally {
      setClockBusy(false);
    }
  };

  const handleSubmitLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!myEmployeeId) return;
    setFormBusy(true);
    try {
      await studyHrApi.submitLeaveRequest(tenantId, {
        ...leaveForm,
        employeeId: myEmployeeId,
        leaveTypeId: leaveForm.leaveTypeId || workspace.leaveTypes[0]?.id || '',
      });
      setLeaveOpen(false);
      setLeaveForm((f) => ({ ...f, reason: '' }));
      onToast('Demande envoyée à votre entreprise pour validation.', 'success');
      await onRefresh();
    } catch (err: any) {
      onToast(err?.message || 'Envoi impossible.', 'error');
    } finally {
      setFormBusy(false);
    }
  };

  const handleSubmitCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!myEmployeeId) return;
    setFormBusy(true);
    try {
      await studyHrApi.submitAttendanceCorrection(tenantId, {
        ...corrForm,
        employeeId: myEmployeeId,
      });
      setCorrOpen(false);
      setCorrForm((f) => ({ ...f, reason: '' }));
      onToast('Demande de régularisation transmise à votre entreprise.', 'success');
      await onRefresh();
    } catch (err: any) {
      onToast(err?.message || 'Envoi impossible.', 'error');
    } finally {
      setFormBusy(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!myEmp) return;
    setFormBusy(true);
    try {
      await studyHrApi.updateEmployee(tenantId, myEmp.id, profileForm);
      setProfileOpen(false);
      onToast('Vos coordonnées ont été mises à jour.', 'success');
      await onRefresh();
    } catch (err: any) {
      onToast(err?.message || 'Mise à jour impossible.', 'error');
    } finally {
      setFormBusy(false);
    }
  };

  const empStatusMeta = myEmp ? EMPLOYEE_STATUS_LABELS[myEmp.status] || EMPLOYEE_STATUS_LABELS.active : null;

  return (
    <div className="studyhr-shell w-full h-full flex flex-col overflow-hidden bg-[#050817]">
      {/* Topbar compacte Portail Collaborateur (52px) */}
      <header className="h-14 px-3 sm:px-6 bg-[#090E22] border-b border-[#293451] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="h-9 px-2.5 rounded-lg bg-[#10172D] hover:bg-[#151E38] border border-[#293451] text-xs font-medium text-[#A3AEC7] hover:text-white inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Retour</span>
          </button>
          <div className="flex items-center gap-2 min-w-0">
            <StudyHr3DIcon size={26} />
            <div className="min-w-0 leading-tight">
              <div className="text-xs sm:text-sm font-semibold text-[#F4F6FF] truncate">
                {organization.name}
              </div>
              <div className="text-[11px] text-[#27C58A] truncate">Portail Employé</div>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {canSwitchToCompanyFace && (
            <button
              type="button"
              onClick={onSwitchToCompanyFace}
              className="h-9 px-2.5 sm:px-3 rounded-lg bg-[#435BFF]/15 hover:bg-[#435BFF]/25 border border-[#435BFF]/40 text-xs font-medium text-[#8DA0FF] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Building2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Espace Entreprise</span>
            </button>
          )}
          <button
            type="button"
            onClick={onOpenSpaceSwitcher}
            title="Changer d'entreprise ou saisir un code"
            className="h-9 px-2.5 rounded-lg bg-[#10172D] border border-[#293451] text-xs text-[#A3AEC7] hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span className="hidden md:inline">{orgs.length > 1 ? 'Changer d\'espace' : 'Espaces'}</span>
          </button>

          {/* Bouton Sombre / Clair synchronisé avec StudyCloud */}
          <button
            type="button"
            onClick={toggleDark}
            title={isDark ? 'Passer en mode clair' : 'Passer en mode sombre'}
            aria-label={isDark ? 'Mode clair' : 'Mode sombre'}
            className="w-9 h-9 rounded-lg bg-[#10172D] border border-[#293451] text-[#A3AEC7] hover:text-white flex items-center justify-center cursor-pointer"
          >
            {isDark ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-slate-600" />}
          </button>

          <button
            type="button"
            onClick={() => setViewerExpandLevel(viewerExpandLevel >= 2 ? 1 : 2)}
            title={viewerExpandLevel >= 2 ? 'Réafficher la barre latérale StudyCloud' : 'Plein écran (masquer la barre latérale StudyCloud)'}
            aria-label={viewerExpandLevel >= 2 ? 'Réafficher la barre latérale StudyCloud' : 'Plein écran'}
            className="hidden sm:inline-flex w-9 h-9 rounded-lg bg-[#10172D] border border-[#293451] text-[#A3AEC7] hover:text-white items-center justify-center cursor-pointer"
          >
            {viewerExpandLevel >= 2 ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            onClick={onRefresh}
            className="w-9 h-9 rounded-lg bg-[#10172D] border border-[#293451] text-[#A3AEC7] hover:text-white flex items-center justify-center cursor-pointer"
            title="Actualiser"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>

          {/* Notifications employé */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setNotifOpen((v) => !v)}
              className="relative w-9 h-9 rounded-lg bg-[#10172D] border border-[#293451] text-[#A3AEC7] hover:text-white flex items-center justify-center cursor-pointer"
              aria-label="Notifications"
            >
              <Bell className="w-3.5 h-3.5" />
              {unreadNotifsCount > 0 && (
                <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#F16B78] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {unreadNotifsCount}
                </span>
              )}
            </button>
            {notifOpen && (
              <div className="absolute right-0 top-11 z-50 w-80 sm:w-88 max-w-[92vw] rounded-xl bg-[#090E22] border border-[#293451] shadow-2xl p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#F4F6FF]">
                    Mes notifications ({workspace.notifications.length})
                  </span>
                  <div className="flex items-center gap-2">
                    {unreadNotifsCount > 0 && (
                      <button
                        type="button"
                        onClick={async () => {
                          await studyHrApi.markNotificationsRead(tenantId);
                          await onRefresh();
                        }}
                        className="text-[11px] font-medium text-[#8DA0FF] hover:text-[#F4F6FF] cursor-pointer"
                      >
                        Tout lu
                      </button>
                    )}
                    {workspace.notifications.length > 0 && (
                      <button
                        type="button"
                        onClick={async () => {
                          await studyHrApi.clearAllNotifications(tenantId);
                          onToast('Toutes vos notifications ont été supprimées.', 'info');
                          await onRefresh();
                        }}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#F16B78]/15 hover:bg-[#F16B78]/25 border border-[#F16B78]/35 text-[11px] font-semibold text-[#F16B78] cursor-pointer"
                        title="Supprimer toutes mes notifications"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Tout effacer</span>
                      </button>
                    )}
                  </div>
                </div>
                <div className="max-h-72 overflow-y-auto studyhr-scroll space-y-1.5">
                  {workspace.notifications.length === 0 ? (
                    <p className="text-xs text-[#6E7CA0] py-4 text-center">Aucune notification.</p>
                  ) : (
                    workspace.notifications.map((n) => (
                      <div
                        key={n.id}
                        className={`flex items-start gap-2 p-2.5 rounded-lg border text-xs ${
                          n.isRead ? 'bg-[#050817] border-[#293451]/60' : 'bg-[#10172D] border-[#435BFF]/40'
                        }`}
                      >
                        <div className="flex-1 min-w-0">
                          <div className="font-semibold text-[#F4F6FF]">{n.title}</div>
                          <div className="text-[11px] text-[#A3AEC7] mt-0.5">{n.body}</div>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            await studyHrApi.deleteNotification(tenantId, n.id);
                            await onRefresh();
                          }}
                          title="Supprimer cette notification"
                          aria-label="Supprimer cette notification"
                          className="shrink-0 w-7 h-7 rounded-md bg-[#151E38] hover:bg-[#F16B78]/20 border border-[#293451] text-[#A3AEC7] hover:text-[#F16B78] flex items-center justify-center cursor-pointer transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Photo de profil utilisateur (fallback logo par défaut) */}
          <button
            type="button"
            onClick={() => setTab('dossier')}
            title={displayName}
            className="pl-1.5 border-l border-[#293451] flex items-center cursor-pointer"
          >
            <img
              src={effectiveAvatarSrc}
              alt={displayName}
              onError={(e) => {
                if (resolvedAvatarUrl && !avatarLoadError) {
                  setAvatarLoadError(true);
                } else if (e.currentTarget.src !== proLogo) {
                  e.currentTarget.src = proLogo;
                }
              }}
              className="w-7 h-7 rounded-md object-cover border border-[#293451] bg-white shrink-0"
            />
          </button>
        </div>
      </header>

      {/* Navigation interne 5 onglets (Desktop + Mobile compacte) */}
      <nav
        aria-label="Navigation Portail Employé"
        className="px-3 sm:px-6 py-2 bg-[#090E22]/90 border-b border-[#293451] shrink-0"
      >
        <div className="max-w-5xl mx-auto grid grid-cols-5 gap-1.5">
          {[
            { id: 'clock' as PortalTab, label: 'Pointage', icon: <Clock className="w-4 h-4" /> },
            {
              id: 'news' as PortalTab,
              label: 'Infos',
              icon: <Megaphone className="w-4 h-4" />,
              badge: myAnnouncements.length > 0 ? myAnnouncements.length : undefined,
            },
            { id: 'requests' as PortalTab, label: 'Demandes', icon: <Send className="w-4 h-4" /> },
            { id: 'schedule' as PortalTab, label: 'Planning', icon: <CalendarDays className="w-4 h-4" /> },
            { id: 'dossier' as PortalTab, label: 'Dossier', icon: <User className="w-4 h-4" /> },
          ].map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`min-h-[42px] px-1.5 sm:px-3 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#435BFF] text-white'
                    : 'bg-[#10172D] text-[#A3AEC7] hover:text-white border border-[#293451]/70'
                }`}
              >
                {item.icon}
                <span className="truncate">{item.label}</span>
                {item.badge ? (
                  <span
                    className={`hidden sm:inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded text-[10px] font-bold ${
                      active ? 'bg-white/20 text-white' : 'bg-[#27C58A]/20 text-[#27C58A]'
                    }`}
                  >
                    {item.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Toast */}
      {toast && (
        <div
          className={`mx-3.5 sm:mx-6 mt-3 max-w-5xl xl:mx-auto w-[calc(100%-1.75rem)] px-4 py-2.5 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 shrink-0 ${
            toast.tone === 'error'
              ? 'bg-[#F16B78]/15 border-[#F16B78]/40 text-[#F16B78]'
              : toast.tone === 'success'
              ? 'bg-[#27C58A]/15 border-[#27C58A]/40 text-[#27C58A]'
              : 'bg-[#435BFF]/15 border-[#435BFF]/40 text-[#8DA0FF]'
          }`}
        >
          <span>{toast.msg}</span>
          <button type="button" onClick={onDismissToast} className="cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Corps scrollable */}
      <main className="flex-1 overflow-y-auto studyhr-scroll px-3.5 py-4 sm:p-6">
        <div className="max-w-5xl mx-auto space-y-5 pb-8">
          {!myEmp ? (
            <EmptyState
              icon={<User className="w-6 h-6" />}
              title="Dossier collaborateur introuvable"
              description="Votre accès employé n'est pas encore associé à une fiche active. Demandez un nouveau code à votre responsable."
              action={
                <button type="button" onClick={onOpenSpaceSwitcher} className={hrBtnPrimary}>
                  Saisir un code d'accès
                </button>
              }
            />
          ) : (
            <>
              {/* ==================== ONGLET 1 : POINTAGE DU JOUR ==================== */}
              {tab === 'clock' && (
                <div className="space-y-5">
                  {/* En-tête identité sobre */}
                  <div className="rounded-2xl bg-[#090E22] border border-[#293451] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-center gap-3.5 min-w-0">
                      <EmployeeAvatar name={`${myEmp.firstName} ${myEmp.lastName}`} size="lg" />
                      <div className="min-w-0">
                        <h1 className="text-base sm:text-lg font-semibold text-[#F4F6FF] truncate">
                          {myEmp.firstName} {myEmp.lastName}
                        </h1>
                        <div className="text-xs text-[#A3AEC7] mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span>{myEmp.jobTitle || 'Collaborateur'}</span>
                          {deptName && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{deptName}</span>
                            </>
                          )}
                          {siteName && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{siteName}</span>
                            </>
                          )}
                        </div>
                        <div className="text-[11px] text-[#6E7CA0] mt-1 font-mono">
                          Matricule {myEmp.matricule}
                          {empStatusMeta ? ` · ${empStatusMeta.label}` : ''}
                        </div>
                      </div>
                    </div>
                    <div className="sm:text-right shrink-0">
                      <div className="text-2xl sm:text-3xl font-bold text-[#F4F6FF] font-mono tabular-nums leading-none">
                        {liveClock.timeText}
                      </div>
                      <div className="text-xs text-[#A3AEC7] capitalize mt-1">{liveClock.dateText}</div>
                      <div className="text-[11px] text-[#6E7CA0] mt-0.5">Fuseau : {tz}</div>
                    </div>
                  </div>

                  {/* Carte principale de Pointage (1 entrée + 1 sortie par jour) */}
                  <div className="rounded-2xl bg-[#090E22] border border-[#293451] p-4 sm:p-6 space-y-5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#293451]/70">
                      <div>
                        <h2 className="text-base font-semibold text-[#F4F6FF]">Pointage du jour</h2>
                        <p className="text-xs text-[#A3AEC7] mt-0.5">
                          1 arrivée et 1 départ maximum par journée · Horodatage officiel de l'entreprise
                        </p>
                      </div>
                      <div className="text-xs text-[#A3AEC7] tabular-nums">
                        Arrivée <strong className="text-[#F4F6FF]">{attendancePolicy.clockInWindowStart}–{attendancePolicy.clockInWindowEnd}</strong>
                        {' · '}
                        Départ <strong className="text-[#F4F6FF]">{attendancePolicy.clockOutWindowStart}–{attendancePolicy.clockOutWindowEnd}</strong>
                      </div>
                    </div>

                    {!isWorkDayToday && (
                      <div className="p-3.5 rounded-xl bg-[#10172D] border border-[#F3B64B]/40 flex items-center gap-2.5 text-xs text-[#F3B64B]">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span>Aujourd'hui n'est pas configuré comme jour ouvré de pointage par votre entreprise.</span>
                      </div>
                    )}

                    {/* Deux blocs Arrivée & Départ côte à côte sur desktop, empilés confortablement sur mobile */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {/* Bloc Arrivée */}
                      <div className="rounded-xl bg-[#10172D] border border-[#293451] p-4 sm:p-5 flex flex-col justify-between gap-4">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <div className="text-xs font-medium text-[#A3AEC7]">Pointage d'arrivée</div>
                            <div className="text-sm font-semibold text-[#F4F6FF] mt-0.5 tabular-nums">
                              Créneau : {attendancePolicy.clockInWindowStart} — {attendancePolicy.clockInWindowEnd}
                            </div>
                            <div className="text-[11px] text-[#6E7CA0] mt-0.5">
                              Heure prévue : {attendancePolicy.workStartTime} (tolérance {attendancePolicy.toleranceLateMinutes} min)
                            </div>
                          </div>
                          {todayClockIn ? (
                            <StatusBadge label="Pointé" tone="success" />
                          ) : isArrivalWindowOpen ? (
                            <StatusBadge label="Ouvert" tone="info" />
                          ) : (
                            <StatusBadge label="Fermé" tone="neutral" />
                          )}
                        </div>

                        {todayClockIn ? (
                          <div className="p-3.5 rounded-xl bg-[#27C58A]/10 border border-[#27C58A]/35 flex items-center justify-between gap-3">
                            <div className="flex items-center gap-2.5">
                              <CheckCircle2 className="w-5 h-5 text-[#27C58A] shrink-0" />
                              <div>
                                <div className="text-xs font-semibold text-[#27C58A]">
                                  Arrivée enregistrée à {formatTimeInTz(todayClockIn.recordedAt, tz)}
                                </div>
                                <div className="text-[11px] text-[#A3AEC7]">
                                  {todayClockIn.lateMinutes > 0
                                    ? `Retard indicatif : ${todayClockIn.lateMinutes} min`
                                    : 'À l\'heure · Verrouillé pour aujourd\'hui'}
                                </div>
                              </div>
                            </div>
                            <Lock className="w-4 h-4 text-[#27C58A]/70 shrink-0" />
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={!canClockInNow || clockBusy}
                            onClick={() => handleClock('clock_in')}
                            className="w-full min-h-[52px] px-4 rounded-xl bg-[#435BFF] hover:bg-[#5268FF] disabled:bg-[#151E38] disabled:text-[#6E7CA0] disabled:border disabled:border-[#293451] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:cursor-not-allowed"
                          >
                            <LogIn className="w-4 h-4" />
                            <span>
                              {clockBusy
                                ? 'Enregistrement...'
                                : isArrivalWindowOpen
                                ? 'Pointer mon arrivée'
                                : `Ouvert de ${attendancePolicy.clockInWindowStart} à ${attendancePolicy.clockInWindowEnd}`}
                            </span>
                          </button>
                        )}
                      </div>

                      {/* Bloc Départ */}
                      <div className="rounded-xl bg-[#10172D] border border-[#293451] p-4 sm:p-5 flex flex-col justify-between gap-4">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <div className="text-xs font-medium text-[#A3AEC7]">Pointage de départ</div>
                            <div className="text-sm font-semibold text-[#F4F6FF] mt-0.5 tabular-nums">
                              Créneau : {attendancePolicy.clockOutWindowStart} — {attendancePolicy.clockOutWindowEnd}
                            </div>
                            <div className="text-[11px] text-[#6E7CA0] mt-0.5">
                              Fin de journée prévue : {attendancePolicy.workEndTime}
                            </div>
                          </div>
                          {todayClockOut ? (
                            <StatusBadge label="Pointé" tone="success" />
                          ) : canClockOutNow ? (
                            <StatusBadge label="Ouvert" tone="info" />
                          ) : (
                            <StatusBadge label={!todayClockIn && attendancePolicy.strictWindows ? 'Attente arrivée' : 'Fermé'} tone="neutral" />
                          )}
                        </div>

                        {todayClockOut ? (
                          <div className="p-3.5 rounded-xl bg-[#27C58A]/10 border border-[#27C58A]/35 flex items-center justify-between gap-3">
                            <div className="flex items-center gap-2.5">
                              <CheckCircle2 className="w-5 h-5 text-[#27C58A] shrink-0" />
                              <div>
                                <div className="text-xs font-semibold text-[#27C58A]">
                                  Départ enregistré à {formatTimeInTz(todayClockOut.recordedAt, tz)}
                                </div>
                                <div className="text-[11px] text-[#A3AEC7]">
                                  {todayClockOut.workedMinutes > 0
                                    ? `Temps travaillé : ${formatDurationMinutes(todayClockOut.workedMinutes)}`
                                    : 'Journée clôturée · Verrouillé pour aujourd\'hui'}
                                </div>
                              </div>
                            </div>
                            <Lock className="w-4 h-4 text-[#27C58A]/70 shrink-0" />
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={!canClockOutNow || clockBusy}
                            onClick={() => handleClock('clock_out')}
                            className="w-full min-h-[52px] px-4 rounded-xl bg-[#27C58A] hover:bg-[#22B07B] disabled:bg-[#151E38] disabled:text-[#6E7CA0] disabled:border disabled:border-[#293451] text-[#050817] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:cursor-not-allowed"
                          >
                            <LogOut className="w-4 h-4" />
                            <span>
                              {clockBusy
                                ? 'Enregistrement...'
                                : !todayClockIn && attendancePolicy.strictWindows
                                ? 'Pointez d\'abord votre arrivée'
                                : isDepartureWindowOpen
                                ? 'Pointer mon départ'
                                : `Ouvert de ${attendancePolicy.clockOutWindowStart} à ${attendancePolicy.clockOutWindowEnd}`}
                            </span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Raccourcis utiles : Régularisation & Congé */}
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#293451]/70">
                      <span className="text-xs text-[#6E7CA0]">
                        Oubli de pointage, retard justifié ou déplacement hors créneau ?
                      </span>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setCorrForm({
                              workDate: todayDate,
                              requestedIn: attendancePolicy?.workStartTime || '08:00',
                              requestedOut: attendancePolicy?.workEndTime || '17:00',
                              reason: '',
                            });
                            setCorrOpen(true);
                          }}
                          className={hrBtnSecondary}
                        >
                          <Clock className="w-3.5 h-3.5" />
                          <span>Demander une régularisation</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setLeaveOpen(true)}
                          className={hrBtnPrimary}
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>Demander un congé</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Historique rapide des 7 derniers jours */}
                  <div className="rounded-2xl bg-[#090E22] border border-[#293451] p-4 sm:p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-[#F4F6FF]">Mes derniers pointages</h3>
                      <button
                        type="button"
                        onClick={() => setTab('schedule')}
                        className="text-xs text-[#8DA0FF] hover:text-white cursor-pointer"
                      >
                        Voir tout le planning
                      </button>
                    </div>
                    {dailyHistory.length === 0 ? (
                      <p className="text-xs text-[#6E7CA0] py-4 text-center">
                        Aucun pointage enregistré pour le moment.
                      </p>
                    ) : (
                      <div className="divide-y divide-[#293451]/60">
                        {dailyHistory.slice(0, 7).map((row) => (
                          <div key={row.workDate} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                            <div>
                              <div className="font-medium text-[#F4F6FF]">{formatDateFr(row.workDate)}</div>
                              {row.lateMinutes > 0 && (
                                <div className="text-[11px] text-[#F3B64B]">Retard indicatif : {row.lateMinutes} min</div>
                              )}
                            </div>
                            <div className="flex items-center gap-4 tabular-nums">
                              <div className="text-right">
                                <span className="text-[#6E7CA0] mr-1.5">Arrivée</span>
                                <span className="font-mono text-[#27C58A]">
                                  {row.clockIn ? formatTimeInTz(row.clockIn, tz) : '—'}
                                </span>
                              </div>
                              <div className="text-right">
                                <span className="text-[#6E7CA0] mr-1.5">Départ</span>
                                <span className="font-mono text-[#8DA0FF]">
                                  {row.clockOut ? formatTimeInTz(row.clockOut, tz) : '—'}
                                </span>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* ==================== ONGLET 2 : INFOS, ANNONCES & ÉVÉNEMENTS ==================== */}
              {tab === 'news' && (
                <div className="space-y-5">
                  <div>
                    <h1 className="text-lg sm:text-xl font-semibold text-[#F4F6FF]">Informations, Annonces & Événements</h1>
                    <p className="text-xs text-[#A3AEC7] mt-0.5">
                      Retrouvez les messages de {organization.name}, alertes de salaires, convocations et événements à venir.
                    </p>
                  </div>

                  {/* Annonces & Convocations */}
                  <div className="rounded-2xl bg-[#090E22] border border-[#293451] p-4 sm:p-5 space-y-3">
                    <h2 className="text-sm font-semibold text-[#F4F6FF] flex items-center gap-2">
                      <Megaphone className="w-4 h-4 text-[#435BFF]" />
                      <span>Messages & Convocations ({myAnnouncements.length})</span>
                    </h2>
                    {myAnnouncements.length === 0 ? (
                      <p className="text-xs text-[#6E7CA0] py-6 text-center">
                        Aucune annonce publiée par votre entreprise pour le moment.
                      </p>
                    ) : (
                      <div className="space-y-3">
                        {myAnnouncements.map((ann) => {
                          const meta = PORTAL_ANNOUNCEMENT_META[ann.kind] || PORTAL_ANNOUNCEMENT_META.info;
                          const scopeLabel =
                            ann.targetScope === 'employee'
                              ? 'Message personnel'
                              : ann.targetScope === 'section'
                              ? `Section : ${getSectionBreadcrumb(ann.targetDepartmentId, deptMap)}`
                              : 'Toute l\'entreprise';
                          return (
                            <div
                              key={ann.id}
                              className="p-4 rounded-xl bg-[#10172D] border border-[#293451] space-y-2"
                            >
                              <div className="flex flex-wrap items-center gap-2">
                                <StatusBadge label={meta.label} tone={meta.tone} />
                                <StatusBadge label={scopeLabel} tone="neutral" />
                                <span className="text-[11px] text-[#6E7CA0] ml-auto">
                                  {new Date(ann.createdAt).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' })}
                                </span>
                              </div>
                              <h3 className="text-sm font-semibold text-[#F4F6FF]">{ann.title}</h3>
                              <p className="text-xs text-[#A3AEC7] whitespace-pre-wrap leading-relaxed">
                                {ann.message}
                              </p>
                              {(ann.eventDate || ann.location) && (
                                <div className="text-[11px] text-[#8DA0FF] pt-1">
                                  {ann.eventDate ? `Date : ${formatDateFr(ann.eventDate)}${ann.eventTime ? ` à ${ann.eventTime}` : ''}` : ''}
                                  {ann.location ? `${ann.eventDate ? ' · ' : ''}Lieu : ${ann.location}` : ''}
                                </div>
                              )}
                              {ann.createdByName && (
                                <div className="text-[11px] text-[#6E7CA0]">Publié par {ann.createdByName}</div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Événements du calendrier de l'entreprise */}
                  <div className="rounded-2xl bg-[#090E22] border border-[#293451] p-4 sm:p-5 space-y-3">
                    <h2 className="text-sm font-semibold text-[#F4F6FF] flex items-center gap-2">
                      <Calendar className="w-4 h-4 text-[#27C58A]" />
                      <span>Événements à venir ({upcomingEvents.length})</span>
                    </h2>
                    {upcomingEvents.length === 0 ? (
                      <p className="text-xs text-[#6E7CA0] py-4 text-center">Aucun événement planifié prochainement.</p>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {upcomingEvents.slice(0, 8).map((ev) => (
                          <div key={ev.id} className="p-3.5 rounded-xl bg-[#10172D] border border-[#293451] text-xs space-y-1">
                            <div className="font-semibold text-[#F4F6FF]">{ev.title}</div>
                            <div className="text-[#8DA0FF]">{formatDateFr(ev.eventDate)} · {ev.startTime} — {ev.endTime}</div>
                            {(ev.location || ev.participants) && (
                              <div className="text-[11px] text-[#6E7CA0]">{ev.location || ev.participants}</div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* ==================== ONGLET 3 : DEMANDES (CONGÉS & CORRECTIONS) ==================== */}
              {tab === 'requests' && (
                <div className="space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h1 className="text-lg sm:text-xl font-semibold text-[#F4F6FF]">Mes congés & demandes</h1>
                      <p className="text-xs text-[#A3AEC7] mt-0.5">
                        Consultez vos soldes et suivez les validations de votre entreprise en temps réel.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={() => setCorrOpen(true)} className={hrBtnSecondary}>
                        <Clock className="w-4 h-4" />
                        <span>Régularisation pointage</span>
                      </button>
                      <button type="button" onClick={() => setLeaveOpen(true)} className={hrBtnPrimary}>
                        <Send className="w-4 h-4" />
                        <span>Demander un congé</span>
                      </button>
                    </div>
                  </div>

                  {/* Soldes de congés */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                    {myBalances.length === 0 ? (
                      <div className="col-span-full rounded-xl bg-[#090E22] border border-[#293451] p-4 text-xs text-[#A3AEC7]">
                        Vos compteurs apparaîtront dès la première demande ou attribution annuelle par votre entreprise.
                      </div>
                    ) : (
                      myBalances.map((b) => {
                        const lt = ltMap.get(b.leaveTypeId);
                        const remaining = Math.max(0, b.allocatedDays + b.carriedOverDays - b.usedDays - b.pendingDays);
                        return (
                          <div key={b.id} className="rounded-xl bg-[#090E22] border border-[#293451] p-4">
                            <div className="flex items-center justify-between text-xs text-[#A3AEC7]">
                              <span className="font-medium truncate">{lt?.name || 'Congés'}</span>
                              <span className="tabular-nums text-[#6E7CA0]">{b.year}</span>
                            </div>
                            <div className="text-2xl font-bold text-[#F4F6FF] mt-2 tabular-nums">
                              {remaining} <span className="text-xs font-normal text-[#A3AEC7]">j restants</span>
                            </div>
                            <div className="text-[11px] text-[#6E7CA0] mt-1 tabular-nums">
                              Acquis {b.allocatedDays} j · Pris {b.usedDays} j · En attente {b.pendingDays} j
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  {/* Liste demandes de congés */}
                  <div className="rounded-2xl bg-[#090E22] border border-[#293451] p-4 sm:p-5 space-y-3">
                    <h2 className="text-sm font-semibold text-[#F4F6FF]">Mes demandes de congés & permissions ({myLeaves.length})</h2>
                    {myLeaves.length === 0 ? (
                      <p className="text-xs text-[#6E7CA0] py-4 text-center">Vous n'avez soumis aucune demande de congé.</p>
                    ) : (
                      <div className="space-y-2.5">
                        {myLeaves.map((lr) => {
                          const st = approvalTone(lr.status);
                          return (
                            <div
                              key={lr.id}
                              className="p-3.5 rounded-xl bg-[#10172D] border border-[#293451] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                            >
                              <div className="space-y-0.5">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-sm font-semibold text-[#F4F6FF]">{lr.leaveTypeName}</span>
                                  <StatusBadge label={st.label} tone={st.tone} />
                                </div>
                                <div className="text-xs text-[#A3AEC7] tabular-nums">
                                  {formatDateFr(lr.startDate)} → {formatDateFr(lr.endDate)} ·{' '}
                                  {lr.isHourlyPermission ? `${lr.hoursCount} h` : `${lr.daysCount} jour(s)`}
                                </div>
                                {lr.reason && <div className="text-xs text-[#6E7CA0]">Motif : {lr.reason}</div>}
                                {lr.approverName && (
                                  <div className="text-[11px] text-[#8DA0FF]">
                                    Décision par {lr.approverName}
                                    {lr.approverComment ? ` : « ${lr.approverComment} »` : ''}
                                  </div>
                                )}
                              </div>
                              {lr.status === 'pending' && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      await studyHrApi.decideLeaveRequest(tenantId, lr.id, 'cancelled');
                                      onToast('Demande annulée.', 'info');
                                      await onRefresh();
                                    } catch (err: any) {
                                      onToast(err?.message || 'Annulation impossible.', 'error');
                                    }
                                  }}
                                  className={`${hrBtnSecondary} shrink-0`}
                                >
                                  Annuler la demande
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Liste demandes de régularisation */}
                  <div className="rounded-2xl bg-[#090E22] border border-[#293451] p-4 sm:p-5 space-y-3">
                    <h2 className="text-sm font-semibold text-[#F4F6FF]">Mes régularisations de pointage ({myCorrections.length})</h2>
                    {myCorrections.length === 0 ? (
                      <p className="text-xs text-[#6E7CA0] py-4 text-center">Aucune demande de régularisation soumise.</p>
                    ) : (
                      <div className="space-y-2.5">
                        {myCorrections.map((c) => {
                          const st = approvalTone(c.status);
                          return (
                            <div
                              key={c.id}
                              className="p-3.5 rounded-xl bg-[#10172D] border border-[#293451] flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                            >
                              <div className="space-y-0.5">
                                <div className="flex items-center gap-2">
                                  <span className="text-sm font-semibold text-[#F4F6FF]">{formatDateFr(c.workDate)}</span>
                                  <StatusBadge label={st.label} tone={st.tone} />
                                </div>
                                <div className="text-xs text-[#A3AEC7] tabular-nums">
                                  Horaires demandés : {c.requestedIn || '—'} → {c.requestedOut || '—'}
                                </div>
                                <div className="text-xs text-[#6E7CA0]">Motif : {c.reason}</div>
                              </div>
                              {c.approverName && (
                                <div className="text-[11px] text-[#8DA0FF]">Traité par {c.approverName}</div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* ==================== ONGLET 3 : PLANNING & HISTORIQUE ==================== */}
              {tab === 'schedule' && (
                <div className="space-y-5">
                  <div>
                    <h1 className="text-lg sm:text-xl font-semibold text-[#F4F6FF]">Mon planning & jours fériés</h1>
                    <p className="text-xs text-[#A3AEC7] mt-0.5">
                      Règles horaires de {organization.name}, jours fériés officiels et journal de vos présences.
                    </p>
                  </div>

                  {/* Horaires officiels de l'entreprise */}
                  <div className="rounded-2xl bg-[#090E22] border border-[#293451] p-4 sm:p-5 space-y-4">
                    <h2 className="text-sm font-semibold text-[#F4F6FF]">Horaires & jours ouvrés</h2>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                      <div className="p-3.5 rounded-xl bg-[#10172D] border border-[#293451]">
                        <div className="text-[#6E7CA0]">Journée de travail</div>
                        <div className="text-base font-semibold text-[#F4F6FF] mt-1 tabular-nums">
                          {attendancePolicy.workStartTime} — {attendancePolicy.workEndTime}
                        </div>
                        <div className="text-[11px] text-[#A3AEC7] mt-0.5">
                          Pause : {attendancePolicy.breakMinutes} min · Tolérance : {attendancePolicy.toleranceLateMinutes} min
                        </div>
                      </div>
                      <div className="p-3.5 rounded-xl bg-[#10172D] border border-[#293451]">
                        <div className="text-[#6E7CA0]">Fenêtre d'arrivée</div>
                        <div className="text-base font-semibold text-[#27C58A] mt-1 tabular-nums">
                          {attendancePolicy.clockInWindowStart} — {attendancePolicy.clockInWindowEnd}
                        </div>
                        <div className="text-[11px] text-[#A3AEC7] mt-0.5">1 entrée maximum par jour</div>
                      </div>
                      <div className="p-3.5 rounded-xl bg-[#10172D] border border-[#293451]">
                        <div className="text-[#6E7CA0]">Fenêtre de départ</div>
                        <div className="text-base font-semibold text-[#8DA0FF] mt-1 tabular-nums">
                          {attendancePolicy.clockOutWindowStart} — {attendancePolicy.clockOutWindowEnd}
                        </div>
                        <div className="text-[11px] text-[#A3AEC7] mt-0.5">1 sortie maximum par jour</div>
                      </div>
                    </div>
                    <div className="grid grid-cols-7 gap-1.5">
                      {WEEKDAY_LABELS.map((d) => {
                        const active = allowedDays.includes(d.code);
                        return (
                          <div
                            key={d.code}
                            className={`py-2 rounded-lg text-center text-xs font-medium border ${
                              active
                                ? 'bg-[#435BFF]/15 border-[#435BFF]/40 text-[#F4F6FF]'
                                : 'bg-[#050817] border-[#293451]/60 text-[#6E7CA0]'
                            }`}
                          >
                            {d.short}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Jours fériés & Modèles d'horaires */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                    <div className="rounded-2xl bg-[#090E22] border border-[#293451] p-4 sm:p-5 space-y-3">
                      <h3 className="text-sm font-semibold text-[#F4F6FF] flex items-center gap-2">
                        <Calendar className="w-4 h-4 text-[#27C58A]" />
                        <span>Jours fériés ({workspace.holidays.length})</span>
                      </h3>
                      {workspace.holidays.length === 0 ? (
                        <p className="text-xs text-[#6E7CA0] py-3">Aucun jour férié enregistré par l'entreprise.</p>
                      ) : (
                        <div className="space-y-2">
                          {workspace.holidays.map((h) => (
                            <div
                              key={h.id}
                              className="p-3 rounded-xl bg-[#10172D] border border-[#293451] flex items-center justify-between text-xs"
                            >
                              <span className="font-medium text-[#F4F6FF]">{h.name}</span>
                              <span className="text-[#27C58A] font-medium tabular-nums">{formatDateFr(h.holidayDate)}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="rounded-2xl bg-[#090E22] border border-[#293451] p-4 sm:p-5 space-y-3">
                      <h3 className="text-sm font-semibold text-[#F4F6FF] flex items-center gap-2">
                        <Clock className="w-4 h-4 text-[#435BFF]" />
                        <span>Journal complet de mes présences</span>
                      </h3>
                      {dailyHistory.length === 0 ? (
                        <p className="text-xs text-[#6E7CA0] py-3">Aucun historique de présence disponible.</p>
                      ) : (
                        <div className="divide-y divide-[#293451]/60 max-h-72 overflow-y-auto studyhr-scroll">
                          {dailyHistory.map((row) => (
                            <div key={row.workDate} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                              <div>
                                <div className="font-medium text-[#F4F6FF]">{formatDateFr(row.workDate)}</div>
                                <div className="text-[11px] text-[#6E7CA0] tabular-nums">
                                  {row.workedMinutes > 0 ? `Durée : ${formatDurationMinutes(row.workedMinutes)}` : 'En cours / incomplet'}
                                </div>
                              </div>
                              <div className="font-mono tabular-nums text-[#A3AEC7]">
                                <span className="text-[#27C58A]">{row.clockIn ? formatTimeInTz(row.clockIn, tz) : '—'}</span>
                                {' → '}
                                <span className="text-[#8DA0FF]">{row.clockOut ? formatTimeInTz(row.clockOut, tz) : '—'}</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* ==================== ONGLET 5 : MON DOSSIER COMPLET ==================== */}
              {tab === 'dossier' && (
                <div className="space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h1 className="text-lg sm:text-xl font-semibold text-[#F4F6FF]">Mon dossier personnel</h1>
                      <p className="text-xs text-[#A3AEC7] mt-0.5">
                        Coordonnées, section, contrat, suivi de paie et fichiers personnels.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setProfileForm({
                          phone: myEmp.phone || '',
                          address: myEmp.address || '',
                          emergencyContactName: myEmp.emergencyContactName || '',
                          emergencyContactPhone: myEmp.emergencyContactPhone || '',
                        });
                        setProfileOpen(true);
                      }}
                      className={hrBtnSecondary}
                    >
                      <User className="w-4 h-4" />
                      <span>Modifier mes coordonnées</span>
                    </button>
                  </div>

                  {/* Coordonnées & Contrat */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                    <div className="rounded-2xl bg-[#090E22] border border-[#293451] p-4 sm:p-5 space-y-3">
                      <h2 className="text-sm font-semibold text-[#F4F6FF]">Mes informations</h2>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                        <div>
                          <div className="text-[#6E7CA0]">Section / Catégorie</div>
                          <div className="text-[#F4F6FF] font-medium mt-0.5">{deptName || 'Général'}</div>
                        </div>
                        <div>
                          <div className="text-[#6E7CA0]">Date d'entrée</div>
                          <div className="text-[#F4F6FF] font-medium mt-0.5">{formatDateFr(myEmp.hireDate)}</div>
                        </div>
                        <div>
                          <div className="text-[#6E7CA0]">Téléphone</div>
                          <div className="text-[#F4F6FF] font-medium mt-0.5">{myEmp.phone || 'Non renseigné'}</div>
                        </div>
                        <div>
                          <div className="text-[#6E7CA0]">Email professionnel</div>
                          <div className="text-[#F4F6FF] font-medium mt-0.5 truncate">{myEmp.email || 'Non renseigné'}</div>
                        </div>
                        <div>
                          <div className="text-[#6E7CA0]">Adresse</div>
                          <div className="text-[#F4F6FF] font-medium mt-0.5">{myEmp.address || 'Non renseignée'}</div>
                        </div>
                        <div>
                          <div className="text-[#6E7CA0]">Contact d'urgence</div>
                          <div className="text-[#F4F6FF] font-medium mt-0.5">
                            {myEmp.emergencyContactName || 'Non renseigné'}
                            {myEmp.emergencyContactPhone ? ` · ${myEmp.emergencyContactPhone}` : ''}
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="rounded-2xl bg-[#090E22] border border-[#293451] p-4 sm:p-5 space-y-3">
                      <h2 className="text-sm font-semibold text-[#F4F6FF] flex items-center gap-2">
                        <FileText className="w-4 h-4 text-[#435BFF]" />
                        <span>Mon contrat (lecture seule)</span>
                      </h2>
                      {myContracts.length === 0 ? (
                        <p className="text-xs text-[#6E7CA0]">Aucun contrat publié dans votre dossier.</p>
                      ) : (
                        <div className="space-y-2.5">
                          {myContracts.map((c) => (
                            <div key={c.id} className="p-3.5 rounded-xl bg-[#10172D] border border-[#293451] text-xs space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-[#F4F6FF]">{c.title} (v{c.version})</span>
                                <StatusBadge label={c.contractType} tone="info" />
                              </div>
                              <div className="text-[#A3AEC7]">
                                Début : {formatDateFr(c.startDate)}
                                {c.endDate ? ` · Fin : ${formatDateFr(c.endDate)}` : ' · Durée indéterminée'}
                              </div>
                              <div className="text-[#6E7CA0] tabular-nums">
                                {c.workHoursPerWeek} h/semaine · Rémunération : {formatMoney(c.salaryGross, c.currency)}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Suivi de paie personnel */}
                  {myPayrollRows.length > 0 && (
                    <div className="rounded-2xl bg-[#090E22] border border-[#293451] p-4 sm:p-5 space-y-3">
                      <h2 className="text-sm font-semibold text-[#F4F6FF] flex items-center gap-2">
                        <Wallet className="w-4 h-4 text-[#27C58A]" />
                        <span>Mes derniers salaires ({myPayrollRows.length})</span>
                      </h2>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                        {myPayrollRows.slice(0, 6).map((p) => (
                          <div key={p.id} className="p-3.5 rounded-xl bg-[#10172D] border border-[#293451] space-y-1">
                            <div className="flex items-center justify-between">
                              <span className="font-semibold text-[#F4F6FF]">{p.periodMonth}</span>
                              <StatusBadge label={p.status === 'locked' ? 'Validé' : 'En cours'} tone={p.status === 'locked' ? 'success' : 'warning'} />
                            </div>
                            <div className="text-base font-bold text-[#27C58A] tabular-nums">
                              {formatMoney(p.netEstimate, p.currency)}
                            </div>
                            <div className="text-[11px] text-[#6E7CA0]">
                              Base {formatMoney(p.baseSalary, p.currency)} · Primes {formatMoney(p.bonusAmount, p.currency)}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Mes fichiers (style Espace Cloud Pro) */}
                  <div className="rounded-2xl bg-[#090E22] border border-[#293451] p-4 sm:p-5 space-y-3">
                    <h2 className="text-sm font-semibold text-[#F4F6FF]">Mes fichiers ({myDocs.length})</h2>
                    {myDocs.length === 0 ? (
                      <p className="text-xs text-[#6E7CA0]">Aucun fichier partagé dans votre dossier pour le moment.</p>
                    ) : (
                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                        {myDocs.map((d) => (
                          <div
                            key={d.id}
                            className="p-3.5 rounded-xl bg-[#10172D] border border-[#293451] flex flex-col items-center text-center gap-2 text-xs"
                          >
                            <DriveProFileIcon
                              extension={((d.fileName || d.title || '').match(/\.([a-zA-Z0-9]{1,8})$/)?.[1] || '').toLowerCase()}
                              mimeType={d.mimeType}
                              size={50}
                            />
                            <div className="w-full min-w-0">
                              <div className="font-semibold text-[#F4F6FF] truncate" title={d.title}>{d.title}</div>
                              <div className="text-[11px] text-[#6E7CA0] truncate mt-0.5">{d.category}</div>
                            </div>
                            {d.downloadUrl && isSafeDownloadUrl(d.downloadUrl) && (
                              <a
                                href={d.downloadUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="w-full py-1.5 rounded-lg bg-[#151E38] border border-[#293451] text-[#8DA0FF] hover:text-white inline-flex items-center justify-center gap-1"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>Ouvrir</span>
                              </a>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </main>

      {/* Modale Demande de congé */}
      <HrModal open={leaveOpen} onClose={() => setLeaveOpen(false)} title="Demander un congé ou une permission">
        {workspace.leaveTypes.length === 0 ? (
          <div className="space-y-3 text-xs text-[#A3AEC7]">
            <p>Votre entreprise n'a pas encore configuré de catégories de congés. Contactez votre responsable.</p>
            <div className="flex justify-end">
              <button type="button" onClick={() => setLeaveOpen(false)} className={hrBtnSecondary}>Fermer</button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmitLeave} className="space-y-3.5">
            <Field label="Type d'absence" required>
              <select
                value={leaveForm.leaveTypeId || workspace.leaveTypes[0]?.id || ''}
                onChange={(e) => setLeaveForm({ ...leaveForm, leaveTypeId: e.target.value })}
                className={hrInputClass}
              >
                {workspace.leaveTypes.map((lt) => (
                  <option key={lt.id} value={lt.id}>
                    {lt.name} ({lt.paid ? 'Rémunéré' : 'Sans solde'})
                  </option>
                ))}
              </select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Du" required>
                <input
                  type="date"
                  required
                  value={leaveForm.startDate}
                  onChange={(e) => setLeaveForm({ ...leaveForm, startDate: e.target.value })}
                  className={hrInputClass}
                />
              </Field>
              <Field label="Au" required>
                <input
                  type="date"
                  required
                  value={leaveForm.endDate}
                  onChange={(e) => setLeaveForm({ ...leaveForm, endDate: e.target.value })}
                  className={hrInputClass}
                />
              </Field>
            </div>
            <label className="flex items-center gap-2 text-xs text-[#A3AEC7] cursor-pointer">
              <input
                type="checkbox"
                checked={leaveForm.isHourlyPermission}
                onChange={(e) => setLeaveForm({ ...leaveForm, isHourlyPermission: e.target.checked })}
              />
              <span>Permission horaire (en heures)</span>
            </label>
            {leaveForm.isHourlyPermission && (
              <Field label="Nombre d'heures">
                <input
                  type="number"
                  min={0.5}
                  max={8}
                  step={0.5}
                  value={leaveForm.hoursCount}
                  onChange={(e) => setLeaveForm({ ...leaveForm, hoursCount: Number(e.target.value) })}
                  className={hrInputClass}
                />
              </Field>
            )}
            <Field label="Motif / précisions">
              <textarea
                rows={2}
                value={leaveForm.reason}
                onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })}
                placeholder="Précisez votre demande si nécessaire..."
                className={hrTextareaClass}
              />
            </Field>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setLeaveOpen(false)} className={hrBtnSecondary}>Annuler</button>
              <button type="submit" disabled={formBusy} className={hrBtnPrimary}>
                {formBusy ? 'Envoi...' : 'Envoyer la demande'}
              </button>
            </div>
          </form>
        )}
      </HrModal>

      {/* Modale Régularisation de pointage */}
      <HrModal open={corrOpen} onClose={() => setCorrOpen(false)} title="Demander une régularisation de pointage">
        <form onSubmit={handleSubmitCorrection} className="space-y-3.5">
          <Field label="Date concernée" required>
            <input
              type="date"
              required
              value={corrForm.workDate}
              onChange={(e) => setCorrForm({ ...corrForm, workDate: e.target.value })}
              className={hrInputClass}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Heure d'arrivée réelle">
              <input
                type="time"
                value={corrForm.requestedIn}
                onChange={(e) => setCorrForm({ ...corrForm, requestedIn: e.target.value })}
                className={hrInputClass}
              />
            </Field>
            <Field label="Heure de départ réelle">
              <input
                type="time"
                value={corrForm.requestedOut}
                onChange={(e) => setCorrForm({ ...corrForm, requestedOut: e.target.value })}
                className={hrInputClass}
              />
            </Field>
          </div>
          <Field label="Motif" required>
            <textarea
              required
              rows={2}
              value={corrForm.reason}
              onChange={(e) => setCorrForm({ ...corrForm, reason: e.target.value })}
              placeholder="Ex : Oubli de pointage, déplacement client, coupure réseau..."
              className={hrTextareaClass}
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCorrOpen(false)} className={hrBtnSecondary}>Annuler</button>
            <button type="submit" disabled={formBusy} className={hrBtnPrimary}>
              {formBusy ? 'Envoi...' : 'Envoyer la demande'}
            </button>
          </div>
        </form>
      </HrModal>

      {/* Modale Coordonnées personnelles */}
      <HrModal open={profileOpen} onClose={() => setProfileOpen(false)} title="Modifier mes coordonnées">
        <form onSubmit={handleSaveProfile} className="space-y-3.5">
          <Field label="Téléphone">
            <input
              type="text"
              value={profileForm.phone}
              onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
              className={hrInputClass}
            />
          </Field>
          <Field label="Adresse">
            <input
              type="text"
              value={profileForm.address}
              onChange={(e) => setProfileForm({ ...profileForm, address: e.target.value })}
              className={hrInputClass}
            />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Contact d'urgence (Nom)">
              <input
                type="text"
                value={profileForm.emergencyContactName}
                onChange={(e) => setProfileForm({ ...profileForm, emergencyContactName: e.target.value })}
                className={hrInputClass}
              />
            </Field>
            <Field label="Téléphone urgence">
              <input
                type="text"
                value={profileForm.emergencyContactPhone}
                onChange={(e) => setProfileForm({ ...profileForm, emergencyContactPhone: e.target.value })}
                className={hrInputClass}
              />
            </Field>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setProfileOpen(false)} className={hrBtnSecondary}>Annuler</button>
            <button type="submit" disabled={formBusy} className={hrBtnPrimary}>
              <Save className="w-4 h-4" />
              <span>{formBusy ? 'Enregistrement...' : 'Enregistrer'}</span>
            </button>
          </div>
        </form>
      </HrModal>
    </div>
  );
};
