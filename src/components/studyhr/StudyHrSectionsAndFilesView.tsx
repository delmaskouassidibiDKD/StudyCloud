import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Calendar,
  ChevronRight,
  Clock,
  Download,
  Edit3,
  Eye,
  FileBadge2,
  FilePlus2,
  FileText,
  FolderInput,
  FolderPlus,
  Grid,
  KeyRound,
  List,
  Loader2,
  MapPin,
  Megaphone,
  MoreVertical,
  Plus,
  Printer,
  Search,
  Send,
  Shield,
  Trash2,
  Upload,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import {
  EMPLOYEE_STATUS_LABELS,
  type ContractType,
  type DocumentClassification,
  type StudyHrAnnouncement,
  type StudyHrDepartment,
  type StudyHrDocument,
  type StudyHrEmployee,
  type StudyHrWorkspacePayload,
} from './types';
import {
  EmployeeAvatar,
  EmptyState,
  Field,
  formatDateFr,
  formatMoney,
  hrBtnDanger,
  hrBtnPrimary,
  hrBtnSecondary,
  hrInputClass,
  HrModal,
  hrTextareaClass,
  isSafeDownloadUrl,
  SectionHeader,
  StatusBadge,
} from './StudyHrUi';
import { DriveProFileIcon, DriveProFolderIcon } from '../drive-pro/DriveProFileIcons';
import { studyHrApi } from '../../services/studyHrApi';
import { buildAxioForceDownloadUrl, StudyHrDocumentPreviewModal } from './StudyHrDocumentPreviewModal';

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getFileExtension(fileName: string): string {
  const m = String(fileName || '').match(/\.([a-zA-Z0-9]{1,8})$/);
  return m ? m[1].toLowerCase() : '';
}

function formatDurationMinutes(mins: number): string {
  const safe = Math.max(0, Math.round(mins));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return `${h}h ${String(m).padStart(2, '0')}`;
}

function formatTimeShort(ts: number, tz: string): string {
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

export function getSectionBreadcrumb(
  deptId: string | null | undefined,
  deptMap: Map<string, StudyHrDepartment>
): string {
  if (!deptId) return 'Non classé';
  const parts: string[] = [];
  let cur: string | null | undefined = deptId;
  let guard = 0;
  while (cur && guard < 6) {
    const d = deptMap.get(cur);
    if (!d) break;
    parts.unshift(d.name);
    cur = d.parentDepartmentId;
    guard++;
  }
  return parts.join(' › ') || 'Non classé';
}

export function getDescendantSectionIds(
  rootId: string,
  allDepartments: StudyHrDepartment[]
): Set<string> {
  const set = new Set<string>([rootId]);
  let added = true;
  while (added) {
    added = false;
    for (const d of allDepartments) {
      if (d.parentDepartmentId && set.has(d.parentDepartmentId) && !set.has(d.id)) {
        set.add(d.id);
        added = true;
      }
    }
  }
  return set;
}

/**
 * Télécharge une fiche complète imprimable (HTML autonome) pour un employé ou stagiaire :
 * section, rémunération, date d'entrée, contrat, pointages récents, congés.
 */
export function downloadPrintableEmployeeSheet(
  emp: StudyHrEmployee,
  workspace: StudyHrWorkspacePayload
): void {
  const { organization, permissions } = workspace;
  const tz = organization.timezone || 'Africa/Abidjan';
  const deptMap = new Map(workspace.departments.map((d) => [d.id, d]));
  const siteMap = new Map(workspace.sites.map((s) => [s.id, s]));
  const sectionPath = getSectionBreadcrumb(emp.departmentId, deptMap);
  const siteName = siteMap.get(emp.siteId || '')?.name || 'Siège';
  const statusLabel = EMPLOYEE_STATUS_LABELS[emp.status]?.label || emp.status;
  const contracts = workspace.contracts.filter((c) => c.employeeId === emp.id);
  const activeContract = contracts.find((c) => c.status === 'active') || contracts[0] || null;
  const latestPayroll = workspace.payrollVariables.find((p) => p.employeeId === emp.id) || null;
  const empDocs = workspace.documents.filter((d) => d.employeeId === emp.id);

  // Regrouper pointages par jour
  const byDay = new Map<string, { workDate: string; clockIn?: number; clockOut?: number; late: number; worked: number }>();
  for (const ev of workspace.attendanceEvents.filter((a) => a.employeeId === emp.id)) {
    const cur = byDay.get(ev.workDate) || { workDate: ev.workDate, late: 0, worked: 0 };
    if (ev.eventType === 'clock_in' || ev.eventType === 'remote' || ev.eventType === 'mission') {
      if (!cur.clockIn || ev.recordedAt < cur.clockIn) cur.clockIn = ev.recordedAt;
      if (ev.lateMinutes > cur.late) cur.late = ev.lateMinutes;
    }
    if (ev.eventType === 'clock_out') {
      if (!cur.clockOut || ev.recordedAt > cur.clockOut) cur.clockOut = ev.recordedAt;
      if (ev.workedMinutes > cur.worked) cur.worked = ev.workedMinutes;
    }
    byDay.set(ev.workDate, cur);
  }
  const days = Array.from(byDay.values())
    .sort((a, b) => (a.workDate < b.workDate ? 1 : -1))
    .slice(0, 31);
  const totalWorkedMin = days.reduce((s, d) => s + d.worked, 0);

  const salaryHtml = permissions.canViewPayroll
    ? `
      <div class="box">
        <h3>Rémunération & Paie</h3>
        <div class="grid">
          <div><span>Salaire de base :</span><strong>${escapeHtml(formatMoney(emp.baseSalary, emp.salaryCurrency || organization.currency))}</strong></div>
          <div><span>Dernier net à payer${latestPayroll ? ` (${escapeHtml(latestPayroll.periodMonth)})` : ''} :</span><strong>${escapeHtml(
            latestPayroll ? formatMoney(latestPayroll.netEstimate, latestPayroll.currency) : formatMoney(emp.baseSalary, emp.salaryCurrency || organization.currency)
          )}</strong></div>
          ${latestPayroll ? `<div><span>Primes / Indemnités :</span><strong>${escapeHtml(formatMoney(latestPayroll.bonusAmount + latestPayroll.allowanceAmount, latestPayroll.currency))}</strong></div>` : ''}
          ${latestPayroll ? `<div><span>Retenues :</span><strong>${escapeHtml(formatMoney(latestPayroll.deductionAmount, latestPayroll.currency))}</strong></div>` : ''}
        </div>
      </div>`
    : '';

  const attendanceRows =
    days.length === 0
      ? `<tr><td colspan="5" style="text-align:center;color:#64748b;">Aucun pointage enregistré.</td></tr>`
      : days
          .map(
            (d) => `
          <tr>
            <td>${escapeHtml(formatDateFr(d.workDate))}</td>
            <td>${d.clockIn ? escapeHtml(formatTimeShort(d.clockIn, tz)) : '—'}</td>
            <td>${d.clockOut ? escapeHtml(formatTimeShort(d.clockOut, tz)) : '—'}</td>
            <td>${d.worked > 0 ? escapeHtml(formatDurationMinutes(d.worked)) : '—'}</td>
            <td>${d.late > 0 ? `${d.late} min` : 'À l\'heure'}</td>
          </tr>`
          )
          .join('');

  const html = `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8" />
<title>Fiche Collaborateur — ${escapeHtml(emp.firstName)} ${escapeHtml(emp.lastName)}</title>
<style>
  body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; color: #0f172a; background: #fff; margin: 0; padding: 28px; }
  .sheet { max-width: 820px; margin: 0 auto; }
  .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #1e293b; padding-bottom: 14px; margin-bottom: 20px; }
  .header h1 { margin: 0; font-size: 22px; }
  .header .sub { color: #475569; font-size: 13px; margin-top: 4px; }
  .badge { display: inline-block; padding: 4px 10px; border: 1px solid #cbd5e1; border-radius: 6px; font-size: 12px; font-weight: 600; }
  .box { border: 1px solid #e2e8f0; border-radius: 10px; padding: 14px 16px; margin-bottom: 16px; }
  .box h3 { margin: 0 0 10px 0; font-size: 14px; text-transform: uppercase; letter-spacing: 0.04em; color: #334155; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 18px; font-size: 13px; }
  .grid span { color: #64748b; display: block; font-size: 11px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { border-bottom: 1px solid #e2e8f0; padding: 7px 8px; text-align: left; }
  th { background: #f8fafc; font-weight: 600; color: #334155; }
  .footer { margin-top: 24px; font-size: 11px; color: #64748b; display: flex; justify-content: space-between; border-top: 1px solid #e2e8f0; padding-top: 10px; }
  @media print { body { padding: 12px; } .no-print { display: none; } }
</style>
</head>
<body>
  <div class="sheet">
    <div class="no-print" style="margin-bottom:14px;text-align:right;">
      <button onclick="window.print()" style="padding:8px 16px;background:#435BFF;color:#fff;border:none;border-radius:8px;font-weight:600;cursor:pointer;">Imprimer / Enregistrer en PDF</button>
    </div>
    <div class="header">
      <div>
        <h1>${escapeHtml(emp.firstName)} ${escapeHtml(emp.lastName)}</h1>
        <div class="sub">${escapeHtml(organization.name)} · Matricule ${escapeHtml(emp.matricule)} · ${escapeHtml(emp.jobTitle || 'Collaborateur')}</div>
      </div>
      <span class="badge">${escapeHtml(statusLabel)}</span>
    </div>

    <div class="box">
      <h3>Identité, Section & Entrée</h3>
      <div class="grid">
        <div><span>Section / Catégorie :</span><strong>${escapeHtml(sectionPath)}</strong></div>
        <div><span>Site :</span><strong>${escapeHtml(siteName)}</strong></div>
        <div><span>Date d'entrée :</span><strong>${escapeHtml(formatDateFr(emp.hireDate))}</strong></div>
        <div><span>Fin période d'essai :</span><strong>${escapeHtml(formatDateFr(emp.probationEndDate))}</strong></div>
        <div><span>Téléphone :</span><strong>${escapeHtml(emp.phone || '—')}</strong></div>
        <div><span>Email :</span><strong>${escapeHtml(emp.email || '—')}</strong></div>
        <div><span>Adresse :</span><strong>${escapeHtml(emp.address || '—')}</strong></div>
        <div><span>Pièce d'identité :</span><strong>${escapeHtml(emp.nationalId || '—')}</strong></div>
      </div>
    </div>

    <div class="box">
      <h3>Contrat en cours</h3>
      ${
        activeContract
          ? `<div class="grid">
              <div><span>Type & Intitulé :</span><strong>${escapeHtml(activeContract.contractType)} — ${escapeHtml(activeContract.title)}</strong></div>
              <div><span>Période :</span><strong>Du ${escapeHtml(formatDateFr(activeContract.startDate))}${activeContract.endDate ? ` au ${escapeHtml(formatDateFr(activeContract.endDate))}` : ' (durée indéterminée)'}</strong></div>
              <div><span>Durée hebdomadaire :</span><strong>${activeContract.workHoursPerWeek || 40} h / semaine</strong></div>
              <div><span>Documents archivés :</span><strong>${empDocs.length} fichier(s)</strong></div>
            </div>`
          : `<div style="font-size:13px;color:#64748b;">Aucun contrat enregistré pour le moment (${empDocs.length} fichier(s) archivé(s)).</div>`
      }
    </div>

    ${salaryHtml}

    <div class="box">
      <h3>Heures de pointage (31 derniers jours · Total : ${escapeHtml(formatDurationMinutes(totalWorkedMin))})</h3>
      <table>
        <thead><tr><th>Date</th><th>Arrivée</th><th>Départ</th><th>Durée</th><th>Observation</th></tr></thead>
        <tbody>${attendanceRows}</tbody>
      </table>
    </div>

    <div class="footer">
      <span>Document généré par Axio — ${escapeHtml(organization.name)}</span>
      <span>Édité le ${escapeHtml(new Date().toLocaleDateString('fr-FR'))}</span>
    </div>
  </div>
</body>
</html>`;

  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeName = `${emp.firstName}_${emp.lastName}`.replace(/[^a-zA-Z0-9_-]/g, '_');
  a.href = url;
  a.download = `Fiche_${safeName}_${emp.matricule}.html`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Modale Fiche Complète Unifiée (Section, Salaire/À payer, Entrée, Contrat, Pointages, Congés, Fichiers, Tirage Fiche)
 */
export const EmployeeUnifiedSheetModal: React.FC<{
  employee: StudyHrEmployee | null;
  workspace: StudyHrWorkspacePayload;
  onClose: () => void;
  onEdit?: (emp: StudyHrEmployee) => void;
  onOpenAccess?: (emp: StudyHrEmployee) => void;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}> = ({ employee, workspace, onClose, onEdit, onOpenAccess, onRefresh, onToast }) => {
  const [tab, setTab] = useState<'overview' | 'attendance' | 'payroll' | 'files'>('overview');
  const [quickUploadBusy, setQuickUploadBusy] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<StudyHrDocument | null>(null);

  const deptMap = useMemo(() => new Map(workspace.departments.map((d) => [d.id, d])), [workspace.departments]);
  const siteMap = useMemo(() => new Map(workspace.sites.map((s) => [s.id, s])), [workspace.sites]);

  const dailyAttendance = useMemo(() => {
    if (!employee) return [];
    const byDay = new Map<string, { workDate: string; clockIn?: number; clockOut?: number; late: number; worked: number }>();
    for (const ev of workspace.attendanceEvents.filter((a) => a.employeeId === employee.id)) {
      const cur = byDay.get(ev.workDate) || { workDate: ev.workDate, late: 0, worked: 0 };
      if (ev.eventType === 'clock_in' || ev.eventType === 'remote' || ev.eventType === 'mission') {
        if (!cur.clockIn || ev.recordedAt < cur.clockIn) cur.clockIn = ev.recordedAt;
        if (ev.lateMinutes > cur.late) cur.late = ev.lateMinutes;
      }
      if (ev.eventType === 'clock_out') {
        if (!cur.clockOut || ev.recordedAt > cur.clockOut) cur.clockOut = ev.recordedAt;
        if (ev.workedMinutes > cur.worked) cur.worked = ev.workedMinutes;
      }
      byDay.set(ev.workDate, cur);
    }
    return Array.from(byDay.values()).sort((a, b) => (a.workDate < b.workDate ? 1 : -1));
  }, [employee, workspace.attendanceEvents]);

  if (!employee) return null;

  const { organization, permissions } = workspace;
  const tz = organization.timezone || 'Africa/Abidjan';
  const sectionPath = getSectionBreadcrumb(employee.departmentId, deptMap);
  const contracts = workspace.contracts.filter((c) => c.employeeId === employee.id);
  const activeContract = contracts.find((c) => c.status === 'active') || contracts[0] || null;
  const payrollRows = workspace.payrollVariables.filter((p) => p.employeeId === employee.id);
  const latestPay = payrollRows[0] || null;
  const empDocs = workspace.documents.filter((d) => d.employeeId === employee.id);
  const empLeaves = workspace.leaveRequests.filter((l) => l.employeeId === employee.id);
  const totalMinutes = dailyAttendance.reduce((s, d) => s + d.worked, 0);
  const lateDays = dailyAttendance.filter((d) => d.late > 0).length;
  const statusMeta = EMPLOYEE_STATUS_LABELS[employee.status] || EMPLOYEE_STATUS_LABELS.active;

  const handleQuickFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    setQuickUploadBusy(true);
    let okCount = 0;
    let firstError = '';
    try {
      for (const f of files) {
        if (f.size > 15 * 1024 * 1024) {
          firstError = firstError || `« ${f.name} » dépasse la limite de 15 Mo.`;
          continue;
        }
        try {
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
            reader.onerror = () => reject(new Error('Lecture impossible'));
            reader.readAsDataURL(f);
          });
          await studyHrApi.uploadDocument(organization.id, {
            employeeId: employee.id,
            title: f.name.replace(/\.[^.]+$/, '') || f.name,
            category: 'Dossier personnel',
            classification: 'standard',
            fileName: f.name,
            mimeType: f.type || 'application/octet-stream',
            contentBase64: dataUrl,
          });
          okCount++;
        } catch (err: any) {
          firstError = firstError || err?.message || `Échec pour « ${f.name} ».`;
        }
      }
      if (okCount > 0) {
        onToast(`${okCount} fichier(s) ajouté(s) dans le dossier de ${employee.firstName}.`, 'success');
        await onRefresh();
      }
      if (firstError) onToast(firstError, 'error');
    } finally {
      setQuickUploadBusy(false);
    }
  };

  return (
    <HrModal
      open={Boolean(employee)}
      onClose={onClose}
      title={`${employee.firstName} ${employee.lastName} · ${employee.matricule}`}
      subtitle={`${sectionPath} · ${employee.jobTitle || 'Collaborateur'}`}
      maxWidth="max-w-3xl"
    >
      <div className="space-y-4">
        {/* Bandeau synthétique : 4 infos clés immédiatement visibles */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
          <div className="p-3 rounded-xl bg-[#10172D] border border-[#293451]">
            <div className="text-[11px] text-[#6E7CA0]">À payer (net / base)</div>
            <div className="text-sm font-bold text-[#27C58A] mt-1 tabular-nums">
              {permissions.canViewPayroll
                ? formatMoney(
                    latestPay ? latestPay.netEstimate : employee.baseSalary,
                    latestPay?.currency || employee.salaryCurrency || organization.currency
                  )
                : 'Confidentiel'}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-[#10172D] border border-[#293451]">
            <div className="text-[11px] text-[#6E7CA0]">Entré le</div>
            <div className="text-sm font-semibold text-[#F4F6FF] mt-1 tabular-nums">
              {formatDateFr(employee.hireDate)}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-[#10172D] border border-[#293451]">
            <div className="text-[11px] text-[#6E7CA0]">Contrat</div>
            <div className="text-sm font-semibold text-[#F4F6FF] mt-1 truncate">
              {activeContract ? activeContract.contractType : statusMeta.label}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-[#10172D] border border-[#293451]">
            <div className="text-[11px] text-[#6E7CA0]">Pointages</div>
            <div className="text-sm font-semibold text-[#8DA0FF] mt-1 tabular-nums">
              {dailyAttendance.length} j · {formatDurationMinutes(totalMinutes)}
            </div>
          </div>
        </div>

        {/* Actions rapides : Tirer la fiche + Modifier + Code d'accès */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#293451]">
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: 'overview', label: 'Fiche & Contrat' },
              { id: 'attendance', label: `Pointages (${dailyAttendance.length})` },
              { id: 'payroll', label: 'Salaires & Paie' },
              { id: 'files', label: `Fichiers (${empDocs.length})` },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id as any)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                  tab === t.id
                    ? 'bg-[#435BFF] text-white'
                    : 'bg-[#10172D] text-[#A3AEC7] hover:text-white border border-[#293451]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                downloadPrintableEmployeeSheet(employee, workspace);
                onToast('Fiche collaborateur téléchargée (prête à imprimer ou enregistrer en PDF).', 'success');
              }}
              className={hrBtnPrimary}
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Tirer la fiche</span>
            </button>
            {onOpenAccess && permissions.canManageEmployees && (
              <button type="button" onClick={() => onOpenAccess(employee)} className={hrBtnSecondary}>
                <KeyRound className="w-3.5 h-3.5" />
                <span>Accès</span>
              </button>
            )}
            {onEdit && permissions.canManageEmployees && (
              <button type="button" onClick={() => onEdit(employee)} className={hrBtnSecondary}>
                <Edit3 className="w-3.5 h-3.5" />
                <span>Modifier</span>
              </button>
            )}
          </div>
        </div>

        {/* Onglet 1 : Fiche & Contrat */}
        {tab === 'overview' && (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-3 rounded-lg bg-[#10172D] border border-[#293451]">
                <div className="text-[#6E7CA0]">Section / Catégorie</div>
                <div className="mt-1 text-[#F4F6FF] font-semibold">{sectionPath}</div>
                <div className="text-[11px] text-[#A3AEC7] mt-0.5">
                  Poste : {employee.jobTitle || '—'} · Site : {siteMap.get(employee.siteId || '')?.name || 'Siège'}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-[#10172D] border border-[#293451]">
                <div className="text-[#6E7CA0]">Statut & Dates</div>
                <div className="mt-1 flex items-center gap-2">
                  <StatusBadge label={statusMeta.label} tone={statusMeta.tone} />
                  <span className="text-[#A3AEC7]">Entré le {formatDateFr(employee.hireDate)}</span>
                </div>
                {employee.probationEndDate && (
                  <div className="text-[11px] text-[#6E7CA0] mt-1">
                    Fin d'essai / stage : {formatDateFr(employee.probationEndDate)}
                  </div>
                )}
              </div>
              <div className="p-3 rounded-lg bg-[#10172D] border border-[#293451]">
                <div className="text-[#6E7CA0]">Coordonnées</div>
                <div className="mt-1 text-[#F4F6FF]">{employee.phone || 'Téléphone non renseigné'}</div>
                <div className="text-[11px] text-[#A3AEC7]">{employee.email || 'Email non renseigné'}</div>
              </div>
              <div className="p-3 rounded-lg bg-[#10172D] border border-[#293451]">
                <div className="text-[#6E7CA0]">Identité & Contact d'urgence</div>
                <div className="mt-1 text-[#F4F6FF]">{employee.address || 'Adresse non renseignée'}</div>
                <div className="text-[11px] text-[#A3AEC7]">
                  Urgence : {employee.emergencyContactName || '—'} {employee.emergencyContactPhone ? `(${employee.emergencyContactPhone})` : ''}
                </div>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-[#10172D] border border-[#293451] space-y-2">
              <div className="font-semibold text-[#F4F6FF]">Contrats ({contracts.length})</div>
              {contracts.length === 0 ? (
                <p className="text-[#6E7CA0]">Aucun contrat formalisé pour l'instant.</p>
              ) : (
                contracts.map((c) => (
                  <div key={c.id} className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#293451]/60">
                    <div>
                      <div className="text-[#F4F6FF] font-medium">{c.title} ({c.contractType})</div>
                      <div className="text-[11px] text-[#A3AEC7]">
                        Du {formatDateFr(c.startDate)} {c.endDate ? `au ${formatDateFr(c.endDate)}` : '· Durée indéterminée'}
                      </div>
                    </div>
                    <StatusBadge label={c.status === 'active' ? 'Actif' : c.status} tone={c.status === 'active' ? 'success' : 'neutral'} />
                  </div>
                ))
              )}
            </div>

            {empLeaves.length > 0 && (
              <div className="p-3.5 rounded-xl bg-[#10172D] border border-[#293451] space-y-1.5">
                <div className="font-semibold text-[#F4F6FF]">Derniers congés & absences ({empLeaves.length})</div>
                {empLeaves.slice(0, 4).map((l) => (
                  <div key={l.id} className="flex items-center justify-between text-[11px] text-[#A3AEC7] pt-1 border-t border-[#293451]/50">
                    <span>{l.leaveTypeName} · {formatDateFr(l.startDate)} → {formatDateFr(l.endDate)}</span>
                    <span className="font-medium text-[#F4F6FF]">{l.daysCount} j</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Onglet 2 : Pointages */}
        {tab === 'attendance' && (
          <div className="space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-[#10172D] border border-[#293451]">
              <span className="text-[#A3AEC7]">
                Jours pointés : <strong className="text-[#F4F6FF]">{dailyAttendance.length}</strong> · Temps total :{' '}
                <strong className="text-[#27C58A]">{formatDurationMinutes(totalMinutes)}</strong>
              </span>
              <span className="text-[#F3B64B]">{lateDays} retard(s) relevé(s)</span>
            </div>
            {dailyAttendance.length === 0 ? (
              <p className="text-[#6E7CA0] py-6 text-center">Aucun pointage enregistré pour ce collaborateur.</p>
            ) : (
              <div className="rounded-xl bg-[#050817] border border-[#293451] overflow-x-auto max-h-72">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#10172D] text-[#A3AEC7] text-[11px] border-b border-[#293451]">
                    <tr>
                      <th className="px-3 py-2">Date</th>
                      <th className="px-3 py-2">Arrivée</th>
                      <th className="px-3 py-2">Départ</th>
                      <th className="px-3 py-2">Durée</th>
                      <th className="px-3 py-2">Statut</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#293451]/60 tabular-nums">
                    {dailyAttendance.slice(0, 30).map((d) => (
                      <tr key={d.workDate}>
                        <td className="px-3 py-2 text-[#F4F6FF]">{formatDateFr(d.workDate)}</td>
                        <td className="px-3 py-2 font-mono text-[#27C58A]">{d.clockIn ? formatTimeShort(d.clockIn, tz) : '—'}</td>
                        <td className="px-3 py-2 font-mono text-[#8DA0FF]">{d.clockOut ? formatTimeShort(d.clockOut, tz) : '—'}</td>
                        <td className="px-3 py-2 text-[#F4F6FF]">{d.worked > 0 ? formatDurationMinutes(d.worked) : '—'}</td>
                        <td className="px-3 py-2">
                          {d.late > 0 ? (
                            <StatusBadge label={`Retard ${d.late} min`} tone="warning" />
                          ) : (
                            <StatusBadge label="À l'heure" tone="success" />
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

        {/* Onglet 3 : Salaires & Paie */}
        {tab === 'payroll' && (
          <div className="space-y-3 text-xs">
            {!permissions.canViewPayroll ? (
              <div className="p-4 rounded-xl bg-[#10172D] border border-[#293451] flex items-center gap-2 text-[#F3B64B]">
                <Shield className="w-4 h-4 shrink-0" />
                <span>Votre rôle ne permet pas de consulter la rémunération de ce collaborateur.</span>
              </div>
            ) : (
              <>
                <div className="p-4 rounded-xl bg-[#10172D] border border-[#293451] grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <div className="text-[#6E7CA0]">Salaire mensuel de base</div>
                    <div className="text-xl font-bold text-[#F4F6FF] mt-1 tabular-nums">
                      {formatMoney(employee.baseSalary, employee.salaryCurrency || organization.currency)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#6E7CA0]">RIB / Compte bancaire</div>
                    <div className="text-sm font-mono text-[#F4F6FF] mt-1.5">
                      {employee.bankIban || 'Non renseigné'}
                    </div>
                  </div>
                </div>
                <div className="space-y-2">
                  <div className="font-semibold text-[#F4F6FF]">Historique des bulletins / paiements ({payrollRows.length})</div>
                  {payrollRows.length === 0 ? (
                    <p className="text-[#6E7CA0]">Aucun mois calculé dans Salaires & Paie pour l'instant.</p>
                  ) : (
                    payrollRows.map((p) => (
                      <div key={p.id} className="p-3 rounded-lg bg-[#10172D] border border-[#293451] flex flex-wrap items-center justify-between gap-2 tabular-nums">
                        <div>
                          <div className="font-semibold text-[#F4F6FF]">Mois {p.periodMonth}</div>
                          <div className="text-[11px] text-[#A3AEC7]">
                            Base {formatMoney(p.baseSalary, p.currency)} + Primes {formatMoney(p.bonusAmount + p.allowanceAmount + p.overtimeAmount, p.currency)} − Retenues {formatMoney(p.deductionAmount, p.currency)}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-sm font-bold text-[#27C58A]">{formatMoney(p.netEstimate, p.currency)}</div>
                          <StatusBadge label={p.status === 'validated' ? 'Validé' : 'Brouillon'} tone={p.status === 'validated' ? 'success' : 'warning'} />
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {/* Onglet 4 : Fichiers du collaborateur (icônes 3D style Espace Cloud Pro + lecture intégrée) */}
        {tab === 'files' && (
          <div className="space-y-3 text-xs">
            {permissions.canManageEmployees && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#A3AEC7]">Fichiers enregistrés dans le dossier de {employee.firstName}</span>
                <label className={`${hrBtnPrimary} cursor-pointer`}>
                  <Upload className="w-3.5 h-3.5" />
                  <span>{quickUploadBusy ? 'Envoi...' : 'Importer des fichiers'}</span>
                  <input type="file" multiple className="hidden" disabled={quickUploadBusy} onChange={handleQuickFileUpload} />
                </label>
              </div>
            )}
            {empDocs.length === 0 ? (
              <p className="text-[#6E7CA0] py-6 text-center">Aucun fichier enregistré pour ce collaborateur.</p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {empDocs.map((doc) => (
                  <div
                    key={doc.id}
                    onClick={() => setPreviewDoc(doc)}
                    className="p-3 rounded-xl bg-[#10172D] border border-[#293451] hover:border-[#435BFF]/70 flex flex-col items-center text-center gap-2 cursor-pointer transition-colors"
                  >
                    <DriveProFileIcon extension={getFileExtension(doc.fileName)} mimeType={doc.mimeType} size={42} />
                    <div className="w-full min-w-0">
                      <div className="font-semibold text-[#F4F6FF] truncate" title={doc.title}>{doc.title}</div>
                      <div className="text-[10px] text-[#6E7CA0] truncate">{(doc.sizeBytes / 1024).toFixed(1)} Ko</div>
                    </div>
                    <button
                      type="button"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        setPreviewDoc(doc);
                      }}
                      className={`${hrBtnSecondary} w-full text-[11px] h-8`}
                    >
                      <Eye className="w-3 h-3" />
                      <span>Lire</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <StudyHrDocumentPreviewModal
        doc={previewDoc}
        ownerLabel={`${employee.firstName} ${employee.lastName}`}
        canManage={permissions.canManageEmployees}
        onClose={() => setPreviewDoc(null)}
        onDelete={async (d) => {
          await studyHrApi.deleteDocument(organization.id, d.id);
          setPreviewDoc(null);
          onToast('Fichier supprimé.', 'info');
          await onRefresh();
        }}
      />
    </HrModal>
  );
};

interface SectionsAndFilesProps {
  section: 'sections' | 'announcements' | 'documents';
  workspace: StudyHrWorkspacePayload;
  onNavigate: (sec: any) => void;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onOpenEmployeeCreateForSection?: (sectionId: string) => void;
}

const SECTION_COLORS = ['#F4B94F', '#435BFF', '#27C58A', '#755BFF', '#F16B78', '#29B8D7', '#F28C38'];

const ANNOUNCEMENT_KIND_META: Record<
  StudyHrAnnouncement['kind'],
  { label: string; tone: 'info' | 'success' | 'warning' | 'error' | 'violet' }
> = {
  info: { label: 'Information', tone: 'info' },
  salary: { label: 'Salaires prêts', tone: 'success' },
  convocation: { label: 'Convocation', tone: 'error' },
  event: { label: 'Événement', tone: 'violet' },
  urgent: { label: 'Urgent', tone: 'warning' },
};

export const StudyHrSectionsAndFilesView: React.FC<SectionsAndFilesProps> = ({
  section,
  workspace,
  onRefresh,
  onToast,
}) => {
  const { organization, permissions } = workspace;
  const tenantId = organization.id;

  const deptMap = useMemo(() => new Map(workspace.departments.map((d) => [d.id, d])), [workspace.departments]);
  const empMap = useMemo(() => new Map(workspace.employees.map((e) => [e.id, e])), [workspace.employees]);

  // --- États Sections & Catégories ---
  const [activeSectionId, setActiveSectionId] = useState<string | null>(null);
  const [sectionModalOpen, setSectionModalOpen] = useState(false);
  const [editingSectionId, setEditingSectionId] = useState<string | null>(null);
  const [sectionForm, setSectionForm] = useState({
    name: '',
    code: '',
    parentDepartmentId: '',
    color: '#F4B94F',
    headEmployeeId: '',
  });
  const [sheetEmp, setSheetEmp] = useState<StudyHrEmployee | null>(null);
  const [quickEmpOpen, setQuickEmpOpen] = useState(false);
  const [quickEmpForm, setQuickEmpForm] = useState({
    firstName: '',
    lastName: '',
    jobTitle: '',
    status: 'active',
    hireDate: new Date().toISOString().slice(0, 10),
    phone: '',
    baseSalary: '',
    departmentId: '',
    generateAccessCode: true,
  });
  const [createdCodeBox, setCreatedCodeBox] = useState<{ name: string; code: string; expiresAt: number } | null>(null);

  // --- États Annonces & Convocations ---
  const [annModalOpen, setAnnModalOpen] = useState(false);
  const [annForm, setAnnForm] = useState<{
    title: string;
    message: string;
    kind: StudyHrAnnouncement['kind'];
    targetScope: 'all' | 'section' | 'employee';
    targetDepartmentId: string;
    targetEmployeeId: string;
    eventDate: string;
    eventTime: string;
    location: string;
  }>({
    title: '',
    message: '',
    kind: 'info',
    targetScope: 'all',
    targetDepartmentId: workspace.departments[0]?.id || '',
    targetEmployeeId: workspace.employees[0]?.id || '',
    eventDate: '',
    eventTime: '',
    location: '',
  });

  // --- États Fichiers (Style Espace Cloud Pro : multi-import instantané, menu 3 points, lecteur intégré) ---
  const [filesMainTab, setFilesMainTab] = useState<'files' | 'contracts'>('files');
  const [fileViewMode, setFileViewMode] = useState<'grid' | 'list'>('grid');
  const [fileFolderScope, setFileFolderScope] = useState<{ type: 'root' | 'all' | 'general' | 'section' | 'employee'; id?: string }>({ type: 'root' });
  const [fileSearch, setFileSearch] = useState('');
  const multiFileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadProgress, setUploadProgress] = useState<{ current: number; total: number; fileName: string } | null>(null);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<StudyHrDocument | null>(null);
  const [openDocMenuId, setOpenDocMenuId] = useState<string | null>(null);
  const [renameDocTarget, setRenameDocTarget] = useState<StudyHrDocument | null>(null);
  const [renameDocValue, setRenameDocValue] = useState('');
  const [moveDocTarget, setMoveDocTarget] = useState<StudyHrDocument | null>(null);
  const [moveDocForm, setMoveDocForm] = useState<{
    employeeId: string;
    category: string;
    classification: DocumentClassification;
  }>({ employeeId: '', category: 'Document entreprise', classification: 'standard' });

  useEffect(() => {
    if (!openDocMenuId) return;
    const onDocClick = () => setOpenDocMenuId(null);
    window.addEventListener('click', onDocClick);
    return () => window.removeEventListener('click', onDocClick);
  }, [openDocMenuId]);

  // --- États Contrats ---
  const [ctrModalOpen, setCtrModalOpen] = useState(false);
  const [ctrForm, setCtrForm] = useState({
    employeeId: workspace.employees[0]?.id || '',
    contractType: 'CDI' as ContractType,
    title: 'Contrat de travail CDI',
    startDate: new Date().toISOString().slice(0, 10),
    endDate: '',
    workHoursPerWeek: 40,
    salaryGross: '',
    currency: organization.currency,
  });

  const [busy, setBusy] = useState(false);

  // ==================== 1. SECTIONS & CATÉGORIES ====================
  if (section === 'sections') {
    const activeSec = activeSectionId ? deptMap.get(activeSectionId) || null : null;
    const childSections = workspace.departments.filter((d) =>
      activeSectionId ? d.parentDepartmentId === activeSectionId : !d.parentDepartmentId
    );
    const activeScopeIds = activeSectionId
      ? getDescendantSectionIds(activeSectionId, workspace.departments)
      : null;

    const displayedEmployees = workspace.employees.filter((e) => {
      if (e.status === 'archived') return false;
      if (!activeScopeIds) return !e.departmentId;
      return Boolean(e.departmentId && activeScopeIds.has(e.departmentId));
    });

    // Fil d'Ariane de la section active
    const breadcrumbs: StudyHrDepartment[] = [];
    if (activeSec) {
      let cur: StudyHrDepartment | undefined = activeSec;
      let guard = 0;
      while (cur && guard < 6) {
        breadcrumbs.unshift(cur);
        cur = cur.parentDepartmentId ? deptMap.get(cur.parentDepartmentId) : undefined;
        guard++;
      }
    }

    const openCreateSection = (parentId = '') => {
      setEditingSectionId(null);
      setSectionForm({
        name: '',
        code: '',
        parentDepartmentId: parentId,
        color: SECTION_COLORS[workspace.departments.length % SECTION_COLORS.length],
        headEmployeeId: '',
      });
      setSectionModalOpen(true);
    };

    const openEditSection = (d: StudyHrDepartment) => {
      setEditingSectionId(d.id);
      setSectionForm({
        name: d.name,
        code: d.code || '',
        parentDepartmentId: d.parentDepartmentId || '',
        color: d.color || '#F4B94F',
        headEmployeeId: d.headEmployeeId || '',
      });
      setSectionModalOpen(true);
    };

    const handleSaveSection = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!sectionForm.name.trim()) return;
      setBusy(true);
      try {
        if (editingSectionId) {
          await studyHrApi.updateDepartment(tenantId, editingSectionId, {
            ...sectionForm,
            parentDepartmentId: sectionForm.parentDepartmentId || null,
            headEmployeeId: sectionForm.headEmployeeId || null,
          });
          onToast('Section mise à jour.', 'success');
        } else {
          await studyHrApi.createDepartment(tenantId, {
            ...sectionForm,
            parentDepartmentId: sectionForm.parentDepartmentId || null,
            headEmployeeId: sectionForm.headEmployeeId || null,
          });
          onToast('Nouvelle section créée.', 'success');
        }
        setSectionModalOpen(false);
        await onRefresh();
      } catch (err: any) {
        onToast(err?.message || 'Enregistrement impossible.', 'error');
      } finally {
        setBusy(false);
      }
    };

    const handleQuickAddEmployee = async (e: React.FormEvent) => {
      e.preventDefault();
      setBusy(true);
      try {
        const res = await studyHrApi.createEmployee(tenantId, {
          ...quickEmpForm,
          departmentId: quickEmpForm.departmentId || activeSectionId || '',
          accessCodeValidDays: 7,
        });
        setQuickEmpOpen(false);
        if (res.initialAccessCode?.code) {
          setCreatedCodeBox({
            name: `${quickEmpForm.firstName} ${quickEmpForm.lastName}`.trim(),
            code: res.initialAccessCode.code,
            expiresAt: res.initialAccessCode.expiresAt,
          });
        }
        onToast('Collaborateur ajouté dans cette section.', 'success');
        await onRefresh();
      } catch (err: any) {
        onToast(err?.message || 'Création impossible.', 'error');
      } finally {
        setBusy(false);
      }
    };

    return (
      <div className="space-y-5">
        <SectionHeader
          breadcrumb={`Entreprise / Sections & Catégories${activeSec ? ` / ${activeSec.name}` : ''}`}
          title={activeSec ? activeSec.name : 'Sections & Catégories'}
          subtitle={
            activeSec
              ? 'Sous-catégories et membres de cette section · Cliquez sur une personne pour voir son salaire, contrat et pointages.'
              : 'Organisez votre entreprise en sections et sous-catégories (ex : Maintenance › Mécaniciens, Stagiaires, Production...).'
          }
          actions={
            permissions.canManageEmployees && (
              <>
                <button
                  type="button"
                  onClick={() => openCreateSection(activeSectionId || '')}
                  className={hrBtnPrimary}
                >
                  <FolderPlus className="w-4 h-4" />
                  <span>{activeSectionId ? 'Nouvelle sous-section' : 'Nouvelle section'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setQuickEmpForm({
                      firstName: '',
                      lastName: '',
                      jobTitle: '',
                      status: 'active',
                      hireDate: new Date().toISOString().slice(0, 10),
                      phone: '',
                      baseSalary: '',
                      departmentId: activeSectionId || '',
                      generateAccessCode: true,
                    });
                    setQuickEmpOpen(true);
                  }}
                  className={hrBtnSecondary}
                >
                  <UserPlus className="w-4 h-4" />
                  <span>Ajouter une personne ici</span>
                </button>
              </>
            )
          }
        />

        {/* Fil d'Ariane cliquable */}
        <div className="flex flex-wrap items-center gap-1.5 text-xs bg-[#090E22] border border-[#293451] rounded-xl px-3.5 py-2.5">
          <button
            type="button"
            onClick={() => setActiveSectionId(null)}
            className={`font-medium cursor-pointer transition-colors ${
              !activeSectionId ? 'text-[#F4F6FF]' : 'text-[#8DA0FF] hover:text-white'
            }`}
          >
            Toutes les sections ({workspace.departments.length})
          </button>
          {breadcrumbs.map((b) => (
            <React.Fragment key={b.id}>
              <ChevronRight className="w-3.5 h-3.5 text-[#6E7CA0]" />
              <button
                type="button"
                onClick={() => setActiveSectionId(b.id)}
                className={`font-medium cursor-pointer transition-colors ${
                  b.id === activeSectionId ? 'text-[#F4F6FF]' : 'text-[#8DA0FF] hover:text-white'
                }`}
              >
                {b.name}
              </button>
            </React.Fragment>
          ))}
        </div>

        {/* Grille des Sections / Sous-sections (dossiers 3D) */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#F4F6FF]">
              {activeSec ? `Sous-sections dans « ${activeSec.name} » (${childSections.length})` : `Sections principales (${childSections.length})`}
            </h2>
          </div>

          {childSections.length === 0 ? (
            <div className="rounded-xl bg-[#090E22] border border-dashed border-[#293451] p-6 text-center space-y-2.5">
              <p className="text-xs text-[#A3AEC7]">
                {activeSec
                  ? `Aucune sous-catégorie créée dans « ${activeSec.name} » (ex : Mécaniciens, Électriciens...).`
                  : 'Aucune section créée pour le moment. Créez par exemple « Maintenance », « Stagiaires » ou « Administration ».'}
              </p>
              {permissions.canManageEmployees && (
                <button type="button" onClick={() => openCreateSection(activeSectionId || '')} className={hrBtnSecondary}>
                  <FolderPlus className="w-3.5 h-3.5" />
                  <span>{activeSec ? 'Créer une sous-section' : 'Créer ma première section'}</span>
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
              {childSections.map((sec) => {
                const descIds = getDescendantSectionIds(sec.id, workspace.departments);
                const subCount = workspace.departments.filter((d) => d.parentDepartmentId === sec.id).length;
                const members = workspace.employees.filter(
                  (e) => e.departmentId && descIds.has(e.departmentId) && e.status !== 'exited' && e.status !== 'archived'
                );
                const head = sec.headEmployeeId ? empMap.get(sec.headEmployeeId) : null;
                const totalPayroll = permissions.canViewPayroll
                  ? members.reduce((sum, m) => sum + Number(m.baseSalary || 0), 0)
                  : null;

                return (
                  <div
                    key={sec.id}
                    className="rounded-xl bg-[#090E22] border border-[#293451] hover:border-[#435BFF]/70 p-4 flex flex-col justify-between gap-3 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => setActiveSectionId(sec.id)}
                      className="text-left space-y-3 cursor-pointer"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <DriveProFolderIcon size={46} color={sec.color || '#F4B94F'} />
                        <span className="text-[11px] font-semibold text-[#8DA0FF] tabular-nums">
                          {members.length} pers.
                        </span>
                      </div>
                      <div>
                        <div className="text-sm font-semibold text-[#F4F6FF] truncate">{sec.name}</div>
                        <div className="text-[11px] text-[#A3AEC7] mt-0.5">
                          {subCount > 0 ? `${subCount} sous-section(s)` : 'Ouvrir cette section'}
                          {head ? ` · Resp. ${head.firstName}` : ''}
                        </div>
                        {totalPayroll !== null && totalPayroll > 0 && (
                          <div className="text-[11px] text-[#27C58A] mt-1 tabular-nums">
                            Masse base : {formatMoney(totalPayroll, organization.currency)}
                          </div>
                        )}
                      </div>
                    </button>

                    {permissions.canManageEmployees && (
                      <div className="flex items-center justify-between pt-2 border-t border-[#293451]/60 text-[11px]">
                        <button
                          type="button"
                          onClick={() => openCreateSection(sec.id)}
                          className="text-[#8DA0FF] hover:text-white cursor-pointer"
                        >
                          + Sous-section
                        </button>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openEditSection(sec)}
                            className="text-[#A3AEC7] hover:text-white cursor-pointer"
                            title="Renommer / modifier"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await studyHrApi.deleteDepartment(tenantId, sec.id);
                              if (activeSectionId === sec.id) setActiveSectionId(null);
                              onToast('Section supprimée.', 'info');
                              await onRefresh();
                            }}
                            className="text-[#6E7CA0] hover:text-[#F16B78] cursor-pointer"
                            title="Supprimer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Liste des employés / stagiaires de la section active (ou non classés à la racine) */}
        <div className="rounded-xl bg-[#090E22] border border-[#293451] overflow-hidden">
          <div className="px-4 py-3 border-b border-[#293451] flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#F4F6FF]">
              {activeSec
                ? `Membres de « ${activeSec.name} » (${displayedEmployees.length})`
                : `Collaborateurs sans section (${displayedEmployees.length})`}
            </h2>
            <span className="text-[11px] text-[#6E7CA0]">
              Cliquez sur une personne pour ouvrir sa fiche complète (paie, entrée, contrat, pointages)
            </span>
          </div>

          {displayedEmployees.length === 0 ? (
            <div className="p-6 text-center text-xs text-[#6E7CA0]">
              {activeSec
                ? 'Aucune personne affectée à cette section pour le moment.'
                : 'Tous vos employés et stagiaires sont bien classés dans une section.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#10172D] border-b border-[#293451] text-[#A3AEC7] text-[11px]">
                  <tr>
                    <th className="px-4 py-2.5">Nom & Poste</th>
                    <th className="px-4 py-2.5">Section</th>
                    <th className="px-4 py-2.5">Entrée & Contrat</th>
                    {permissions.canViewPayroll && <th className="px-4 py-2.5 text-right">Salaire / À payer</th>}
                    <th className="px-4 py-2.5 text-right">Fiche</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#293451]/60">
                  {displayedEmployees.map((emp) => {
                    const ctr = workspace.contracts.find((c) => c.employeeId === emp.id && c.status === 'active');
                    const latestPay = workspace.payrollVariables.find((p) => p.employeeId === emp.id);
                    const st = EMPLOYEE_STATUS_LABELS[emp.status] || EMPLOYEE_STATUS_LABELS.active;
                    return (
                      <tr key={emp.id} className="hover:bg-[#10172D]/60 transition-colors">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2.5">
                            <EmployeeAvatar name={`${emp.firstName} ${emp.lastName}`} size="sm" />
                            <div>
                              <div className="font-semibold text-[#F4F6FF]">{emp.firstName} {emp.lastName}</div>
                              <div className="text-[11px] text-[#6E7CA0]">{emp.jobTitle || st.label} · {emp.matricule}</div>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-[#A3AEC7]">{getSectionBreadcrumb(emp.departmentId, deptMap)}</td>
                        <td className="px-4 py-3 text-[#A3AEC7] tabular-nums">
                          <div>Entré le {formatDateFr(emp.hireDate)}</div>
                          <div className="text-[11px] text-[#6E7CA0]">{ctr ? ctr.contractType : st.label}</div>
                        </td>
                        {permissions.canViewPayroll && (
                          <td className="px-4 py-3 text-right font-semibold text-[#27C58A] tabular-nums">
                            {formatMoney(
                              latestPay ? latestPay.netEstimate : emp.baseSalary,
                              latestPay?.currency || emp.salaryCurrency || organization.currency
                            )}
                          </td>
                        )}
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => setSheetEmp(emp)}
                            className="px-3 py-1.5 rounded-lg bg-[#435BFF]/15 border border-[#435BFF]/40 text-[#8DA0FF] hover:bg-[#435BFF] hover:text-white font-medium cursor-pointer transition-colors"
                          >
                            Voir la fiche
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Modale Créer / Modifier une section */}
        <HrModal
          open={sectionModalOpen}
          onClose={() => setSectionModalOpen(false)}
          title={editingSectionId ? 'Modifier la section' : sectionForm.parentDepartmentId ? 'Créer une sous-section' : 'Créer une section'}
          subtitle="Exemples : Maintenance, Mécaniciens, Électriciens, Production, Stagiaires..."
        >
          <form onSubmit={handleSaveSection} className="space-y-3.5">
            <Field label="Nom de la section ou catégorie" required>
              <input
                required
                value={sectionForm.name}
                onChange={(e) => setSectionForm({ ...sectionForm, name: e.target.value })}
                placeholder="Ex : Maintenance, Mécaniciens, Stagiaires..."
                className={hrInputClass}
              />
            </Field>
            <Field label="Section parente (laisser vide pour une section principale)">
              <select
                value={sectionForm.parentDepartmentId}
                onChange={(e) => setSectionForm({ ...sectionForm, parentDepartmentId: e.target.value })}
                className={hrInputClass}
              >
                <option value="">— Section principale (racine) —</option>
                {workspace.departments
                  .filter((d) => d.id !== editingSectionId)
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {getSectionBreadcrumb(d.id, deptMap)}
                    </option>
                  ))}
              </select>
            </Field>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Couleur du dossier">
                <div className="flex items-center gap-2 pt-1">
                  {SECTION_COLORS.map((col) => (
                    <button
                      key={col}
                      type="button"
                      onClick={() => setSectionForm({ ...sectionForm, color: col })}
                      className={`w-7 h-7 rounded-full border-2 cursor-pointer ${
                        sectionForm.color === col ? 'border-white scale-110' : 'border-transparent'
                      }`}
                      style={{ backgroundColor: col }}
                      aria-label={`Couleur ${col}`}
                    />
                  ))}
                </div>
              </Field>
              <Field label="Responsable de section">
                <select
                  value={sectionForm.headEmployeeId}
                  onChange={(e) => setSectionForm({ ...sectionForm, headEmployeeId: e.target.value })}
                  className={hrInputClass}
                >
                  <option value="">— Aucun —</option>
                  {workspace.employees.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.firstName} {e.lastName}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setSectionModalOpen(false)} className={hrBtnSecondary}>Annuler</button>
              <button type="submit" disabled={busy} className={hrBtnPrimary}>{busy ? 'Enregistrement...' : 'Enregistrer'}</button>
            </div>
          </form>
        </HrModal>

        {/* Modale Ajout rapide d'un employé/stagiaire directement dans la section */}
        <HrModal
          open={quickEmpOpen}
          onClose={() => setQuickEmpOpen(false)}
          title="Ajouter une personne dans cette section"
          subtitle={activeSec ? `Section : ${getSectionBreadcrumb(activeSec.id, deptMap)}` : 'Nouveau collaborateur ou stagiaire'}
        >
          <form onSubmit={handleQuickAddEmployee} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Prénom" required>
                <input required value={quickEmpForm.firstName} onChange={(e) => setQuickEmpForm({ ...quickEmpForm, firstName: e.target.value })} className={hrInputClass} />
              </Field>
              <Field label="Nom" required>
                <input required value={quickEmpForm.lastName} onChange={(e) => setQuickEmpForm({ ...quickEmpForm, lastName: e.target.value })} className={hrInputClass} />
              </Field>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Fonction / Métier">
                <input value={quickEmpForm.jobTitle} onChange={(e) => setQuickEmpForm({ ...quickEmpForm, jobTitle: e.target.value })} placeholder="Ex : Mécanicien, Stagiaire..." className={hrInputClass} />
              </Field>
              <Field label="Statut">
                <select value={quickEmpForm.status} onChange={(e) => setQuickEmpForm({ ...quickEmpForm, status: e.target.value })} className={hrInputClass}>
                  <option value="active">Employé actif</option>
                  <option value="intern">Stagiaire</option>
                  <option value="probation">Période d'essai</option>
                </select>
              </Field>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Date d'entrée">
                <input type="date" value={quickEmpForm.hireDate} onChange={(e) => setQuickEmpForm({ ...quickEmpForm, hireDate: e.target.value })} className={hrInputClass} />
              </Field>
              <Field label={`Salaire mensuel (${organization.currency})`}>
                <input type="number" min={0} value={quickEmpForm.baseSalary} onChange={(e) => setQuickEmpForm({ ...quickEmpForm, baseSalary: e.target.value })} className={hrInputClass} />
              </Field>
            </div>
            <Field label="Téléphone">
              <input value={quickEmpForm.phone} onChange={(e) => setQuickEmpForm({ ...quickEmpForm, phone: e.target.value })} className={hrInputClass} />
            </Field>
            <label className="flex items-center gap-2 text-xs text-[#A3AEC7] cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={quickEmpForm.generateAccessCode}
                onChange={(e) => setQuickEmpForm({ ...quickEmpForm, generateAccessCode: e.target.checked })}
                className="accent-[#27C58A]"
              />
              <span>Générer immédiatement son code d'accès personnel unique</span>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setQuickEmpOpen(false)} className={hrBtnSecondary}>Annuler</button>
              <button type="submit" disabled={busy} className={hrBtnPrimary}>{busy ? 'Création...' : 'Ajouter'}</button>
            </div>
          </form>
        </HrModal>

        {/* Modale affichage code unique juste généré */}
        <HrModal open={Boolean(createdCodeBox)} onClose={() => setCreatedCodeBox(null)} title="Code personnel généré" subtitle={createdCodeBox?.name || ''}>
          {createdCodeBox && (
            <div className="space-y-3 text-xs">
              <div className="p-3.5 rounded-xl bg-[#10172D] border border-[#27C58A]/40 text-center font-mono text-lg font-bold tracking-[0.16em] text-[#F4F6FF] select-all">
                {createdCodeBox.code}
              </div>
              <p className="text-[#A3AEC7]">
                Transmettez ce code unique à <strong className="text-[#F4F6FF]">{createdCodeBox.name}</strong> en lui indiquant de rechercher « {organization.name} ».
              </p>
              <div className="flex justify-end">
                <button type="button" onClick={() => setCreatedCodeBox(null)} className={hrBtnPrimary}>Fermer</button>
              </div>
            </div>
          )}
        </HrModal>

        {/* Modale Fiche Complète Unifiée */}
        <EmployeeUnifiedSheetModal
          employee={sheetEmp}
          workspace={workspace}
          onClose={() => setSheetEmp(null)}
          onRefresh={onRefresh}
          onToast={onToast}
        />
      </div>
    );
  }

  // ==================== 2. ANNONCES, CONVOCATIONS & ÉVÉNEMENTS ====================
  if (section === 'announcements') {
    const announcements = workspace.announcements || [];

    const openWithTemplate = (kind: StudyHrAnnouncement['kind']) => {
      if (kind === 'salary') {
        setAnnForm({
          title: 'Les salaires du mois sont prêts',
          message: 'Bonjour à toutes et à tous, les salaires de ce mois sont désormais disponibles. Merci de vous rapprocher de la comptabilité / caisse.',
          kind: 'salary',
          targetScope: 'all',
          targetDepartmentId: workspace.departments[0]?.id || '',
          targetEmployeeId: workspace.employees[0]?.id || '',
          eventDate: new Date().toISOString().slice(0, 10),
          eventTime: '',
          location: 'Direction / Caisse',
        });
      } else if (kind === 'convocation') {
        setAnnForm({
          title: 'Convocation — Entretien direction',
          message: 'Merci de bien vouloir vous présenter au bureau de la direction à la date et l\'heure indiquées ci-dessous.',
          kind: 'convocation',
          targetScope: 'employee',
          targetDepartmentId: workspace.departments[0]?.id || '',
          targetEmployeeId: workspace.employees[0]?.id || '',
          eventDate: new Date().toISOString().slice(0, 10),
          eventTime: '09:00',
          location: 'Bureau de la direction',
        });
      } else if (kind === 'event') {
        setAnnForm({
          title: 'Réunion générale d\'entreprise',
          message: 'Une réunion d\'information est organisée pour faire le point sur les activités en cours.',
          kind: 'event',
          targetScope: 'all',
          targetDepartmentId: workspace.departments[0]?.id || '',
          targetEmployeeId: workspace.employees[0]?.id || '',
          eventDate: new Date().toISOString().slice(0, 10),
          eventTime: '10:00',
          location: 'Salle de réunion',
        });
      } else {
        setAnnForm({
          title: '',
          message: '',
          kind: 'info',
          targetScope: 'all',
          targetDepartmentId: workspace.departments[0]?.id || '',
          targetEmployeeId: workspace.employees[0]?.id || '',
          eventDate: '',
          eventTime: '',
          location: '',
        });
      }
      setAnnModalOpen(true);
    };

    const handlePublishAnnouncement = async (e: React.FormEvent) => {
      e.preventDefault();
      setBusy(true);
      try {
        const res = await studyHrApi.createAnnouncement(tenantId, {
          title: annForm.title,
          message: annForm.message,
          kind: annForm.kind,
          targetScope: annForm.targetScope,
          targetDepartmentId: annForm.targetScope === 'section' ? annForm.targetDepartmentId : null,
          targetEmployeeId: annForm.targetScope === 'employee' ? annForm.targetEmployeeId : null,
          eventDate: annForm.eventDate,
          eventTime: annForm.eventTime,
          location: annForm.location,
        });
        setAnnModalOpen(false);
        onToast(
          res.notifiedCount > 0
            ? `Message publié et notification envoyée à ${res.notifiedCount} collaborateur(s) connecté(s).`
            : 'Message publié sur le portail des collaborateurs.',
          'success'
        );
        await onRefresh();
      } catch (err: any) {
        onToast(err?.message || 'Publication impossible.', 'error');
      } finally {
        setBusy(false);
      }
    };

    return (
      <div className="space-y-5">
        <SectionHeader
          breadcrumb="Gestion / Annonces & Convocations"
          title="Annonces, Salaires & Convocations"
          subtitle="Envoyez des informations, alertes de salaire prêt, événements ou convocations ciblées directement sur le téléphone de vos employés."
          actions={
            permissions.canManageEmployees && (
              <button type="button" onClick={() => openWithTemplate('info')} className={hrBtnPrimary}>
                <Send className="w-4 h-4" />
                <span>Nouvelle annonce</span>
              </button>
            )
          }
        />

        {/* Raccourcis rapides : vrais boutons d'action tactiles avec icônes soignées */}
        {permissions.canManageEmployees && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <button
              type="button"
              onClick={() => openWithTemplate('salary')}
              className="group relative p-4 rounded-2xl bg-[#090E22] border-2 border-[#27C58A]/45 hover:border-[#27C58A] shadow-[0_6px_18px_rgba(39,197,138,0.12)] hover:shadow-[0_10px_24px_rgba(39,197,138,0.22)] hover:-translate-y-0.5 active:translate-y-0 text-left flex items-center gap-3.5 transition-all cursor-pointer"
            >
              <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-[#1FA876] to-[#27C58A] shadow-md flex items-center justify-center text-white shrink-0 group-hover:scale-105 transition-transform">
                <Wallet className="w-6 h-6" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold text-[#F4F6FF] flex items-center justify-between gap-1.5">
                  <span className="truncate">Notifier salaires prêts</span>
                  <ArrowRight className="w-4 h-4 text-[#059669] dark:text-[#27C58A] shrink-0 group-hover:translate-x-0.5 transition-transform" />
                </div>
                <div className="text-xs text-[#A3AEC7] mt-0.5">Prévenir toute l'équipe ou une section</div>
                <div className="inline-flex items-center gap-1 mt-2 px-2.5 py-0.5 rounded-md bg-[#27C58A]/15 text-[#059669] dark:text-[#27C58A] text-[11px] font-bold">
                  <Send className="w-3 h-3" />
                  <span>Envoyer maintenant</span>
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => openWithTemplate('convocation')}
              className="group relative p-4 rounded-2xl bg-[#090E22] border-2 border-[#F16B78]/45 hover:border-[#F16B78] shadow-[0_6px_18px_rgba(241,107,120,0.12)] hover:shadow-[0_10px_24px_rgba(241,107,120,0.22)] hover:-translate-y-0.5 active:translate-y-0 text-left flex items-center gap-3.5 transition-all cursor-pointer"
            >
              <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-[#D94A5A] to-[#F16B78] shadow-md flex items-center justify-center text-white shrink-0 group-hover:scale-105 transition-transform">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold text-[#F4F6FF] flex items-center justify-between gap-1.5">
                  <span className="truncate">Envoyer une convocation</span>
                  <ArrowRight className="w-4 h-4 text-[#DC2626] dark:text-[#F16B78] shrink-0 group-hover:translate-x-0.5 transition-transform" />
                </div>
                <div className="text-xs text-[#A3AEC7] mt-0.5">Privée à une personne ou à une section</div>
                <div className="inline-flex items-center gap-1 mt-2 px-2.5 py-0.5 rounded-md bg-[#F16B78]/15 text-[#DC2626] dark:text-[#F16B78] text-[11px] font-bold">
                  <Send className="w-3 h-3" />
                  <span>Convoquer</span>
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => openWithTemplate('event')}
              className="group relative p-4 rounded-2xl bg-[#090E22] border-2 border-[#755BFF]/45 hover:border-[#755BFF] shadow-[0_6px_18px_rgba(117,91,255,0.14)] hover:shadow-[0_10px_24px_rgba(117,91,255,0.24)] hover:-translate-y-0.5 active:translate-y-0 text-left flex items-center gap-3.5 transition-all cursor-pointer"
            >
              <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-[#435BFF] to-[#755BFF] shadow-md flex items-center justify-center text-white shrink-0 group-hover:scale-105 transition-transform">
                <Calendar className="w-6 h-6" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold text-[#F4F6FF] flex items-center justify-between gap-1.5">
                  <span className="truncate">Annoncer un événement</span>
                  <ArrowRight className="w-4 h-4 text-[#5B42F3] dark:text-[#A797FF] shrink-0 group-hover:translate-x-0.5 transition-transform" />
                </div>
                <div className="text-xs text-[#A3AEC7] mt-0.5">Réunion, cérémonie, date importante</div>
                <div className="inline-flex items-center gap-1 mt-2 px-2.5 py-0.5 rounded-md bg-[#755BFF]/15 text-[#5B42F3] dark:text-[#B8AAFF] text-[11px] font-bold">
                  <Megaphone className="w-3 h-3" />
                  <span>Publier l'annonce</span>
                </div>
              </div>
            </button>
          </div>
        )}

        {/* Flux des annonces envoyées */}
        {announcements.length === 0 ? (
          <EmptyState
            icon={<Megaphone className="w-6 h-6" />}
            title="Aucune annonce publiée"
            description="Les informations, alertes de paie et convocations que vous envoyez apparaissent ici et directement dans le portail de vos employés."
          />
        ) : (
          <div className="space-y-3">
            {announcements.map((an) => {
              const meta = ANNOUNCEMENT_KIND_META[an.kind] || ANNOUNCEMENT_KIND_META.info;
              const targetLabel =
                an.targetScope === 'all'
                  ? 'Toute l\'entreprise'
                  : an.targetScope === 'section'
                  ? `Section : ${getSectionBreadcrumb(an.targetDepartmentId, deptMap)}`
                  : (() => {
                      const emp = an.targetEmployeeId ? empMap.get(an.targetEmployeeId) : null;
                      return emp ? `Privé : ${emp.firstName} ${emp.lastName}` : 'Collaborateur ciblé';
                    })();

              return (
                <div key={an.id} className="rounded-xl bg-[#090E22] border border-[#293451] p-4 sm:p-5 space-y-2.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusBadge label={meta.label} tone={meta.tone} />
                        <span className="text-xs text-[#8DA0FF] font-medium">{targetLabel}</span>
                      </div>
                      <h3 className="text-sm sm:text-base font-semibold text-[#F4F6FF]">{an.title}</h3>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] text-[#6E7CA0] tabular-nums">
                        {new Date(an.createdAt).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' })}
                      </span>
                      {permissions.canManageEmployees && (
                        <button
                          type="button"
                          onClick={async () => {
                            await studyHrApi.deleteAnnouncement(tenantId, an.id);
                            onToast('Annonce supprimée.', 'info');
                            await onRefresh();
                          }}
                          className="text-[#6E7CA0] hover:text-[#F16B78] cursor-pointer"
                          title="Supprimer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="text-xs sm:text-sm text-[#A3AEC7] whitespace-pre-wrap leading-relaxed">{an.message}</p>
                  {(an.eventDate || an.location) && (
                    <div className="flex flex-wrap items-center gap-3 pt-1 text-xs text-[#8DA0FF]">
                      {an.eventDate && (
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="w-3.5 h-3.5" />
                          {formatDateFr(an.eventDate)}{an.eventTime ? ` à ${an.eventTime}` : ''}
                        </span>
                      )}
                      {an.location && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5" />
                          {an.location}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Modale Publier une annonce / convocation */}
        <HrModal open={annModalOpen} onClose={() => setAnnModalOpen(false)} title="Envoyer une information ou convocation" maxWidth="max-w-xl">
          <form onSubmit={handlePublishAnnouncement} className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Type de message">
                <select
                  value={annForm.kind}
                  onChange={(e) => setAnnForm({ ...annForm, kind: e.target.value as any })}
                  className={hrInputClass}
                >
                  <option value="info">Information générale</option>
                  <option value="salary">Salaires prêts / Paiement</option>
                  <option value="convocation">Convocation</option>
                  <option value="event">Événement / Réunion</option>
                  <option value="urgent">Message urgent</option>
                </select>
              </Field>
              <Field label="Destinataires">
                <select
                  value={annForm.targetScope}
                  onChange={(e) => setAnnForm({ ...annForm, targetScope: e.target.value as any })}
                  className={hrInputClass}
                >
                  <option value="all">Toute l'entreprise</option>
                  <option value="section">Une section précise</option>
                  <option value="employee">Une personne précise (privé)</option>
                </select>
              </Field>
            </div>

            {annForm.targetScope === 'section' && (
              <Field label="Section destinataire" required>
                <select
                  required
                  value={annForm.targetDepartmentId}
                  onChange={(e) => setAnnForm({ ...annForm, targetDepartmentId: e.target.value })}
                  className={hrInputClass}
                >
                  <option value="">— Choisir une section —</option>
                  {workspace.departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {getSectionBreadcrumb(d.id, deptMap)}
                    </option>
                  ))}
                </select>
              </Field>
            )}

            {annForm.targetScope === 'employee' && (
              <Field label="Collaborateur destinataire (classés par section — seul lui verra ce message)" required>
                <select
                  required
                  value={annForm.targetEmployeeId}
                  onChange={(e) => setAnnForm({ ...annForm, targetEmployeeId: e.target.value })}
                  className={hrInputClass}
                >
                  <option value="">— Choisir une personne —</option>
                  {(() => {
                    const grouped = new Map<string, StudyHrEmployee[]>();
                    for (const em of workspace.employees) {
                      const key = em.departmentId ? getSectionBreadcrumb(em.departmentId, deptMap) : 'Sans section';
                      const arr = grouped.get(key) || [];
                      arr.push(em);
                      grouped.set(key, arr);
                    }
                    return Array.from(grouped.entries()).map(([secLabel, emps]) => (
                      <optgroup key={secLabel} label={secLabel}>
                        {emps.map((em) => (
                          <option key={em.id} value={em.id}>
                            {em.firstName} {em.lastName} ({em.matricule})
                          </option>
                        ))}
                      </optgroup>
                    ));
                  })()}
                </select>
              </Field>
            )}

            <Field label="Titre" required>
              <input
                required
                value={annForm.title}
                onChange={(e) => setAnnForm({ ...annForm, title: e.target.value })}
                placeholder="Ex : Salaires du mois disponibles, Convocation..."
                className={hrInputClass}
              />
            </Field>
            <Field label="Message" required>
              <textarea
                required
                rows={4}
                value={annForm.message}
                onChange={(e) => setAnnForm({ ...annForm, message: e.target.value })}
                placeholder="Rédigez les détails pour vos collaborateurs..."
                className={hrTextareaClass}
              />
            </Field>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Field label="Date (optionnel)">
                <input type="date" value={annForm.eventDate} onChange={(e) => setAnnForm({ ...annForm, eventDate: e.target.value })} className={hrInputClass} />
              </Field>
              <Field label="Heure (optionnel)">
                <input type="time" value={annForm.eventTime} onChange={(e) => setAnnForm({ ...annForm, eventTime: e.target.value })} className={hrInputClass} />
              </Field>
              <Field label="Lieu (optionnel)">
                <input value={annForm.location} onChange={(e) => setAnnForm({ ...annForm, location: e.target.value })} placeholder="Bureau, salle..." className={hrInputClass} />
              </Field>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setAnnModalOpen(false)} className={hrBtnSecondary}>Annuler</button>
              <button type="submit" disabled={busy} className={hrBtnPrimary}>
                <Bell className="w-3.5 h-3.5" />
                <span>{busy ? 'Envoi...' : 'Publier & Notifier'}</span>
              </button>
            </div>
          </form>
        </HrModal>
      </div>
    );
  }

  // ==================== 3. FICHIERS (STYLE ESPACE CLOUD PRO) & CONTRATS ====================
  const filteredDocs = useMemo(() => {
    let list = workspace.documents;
    if (fileFolderScope.type === 'general') {
      list = list.filter((d) => !d.employeeId);
    } else if (fileFolderScope.type === 'employee' && fileFolderScope.id) {
      list = list.filter((d) => d.employeeId === fileFolderScope.id);
    } else if (fileFolderScope.type === 'section' && fileFolderScope.id) {
      const desc = getDescendantSectionIds(fileFolderScope.id, workspace.departments);
      const secEmpIds = new Set(workspace.employees.filter((e) => e.departmentId && desc.has(e.departmentId)).map((e) => e.id));
      list = list.filter((d) => d.employeeId && secEmpIds.has(d.employeeId));
    }
    if (fileSearch.trim()) {
      const q = fileSearch.toLowerCase();
      list = list.filter((d) => `${d.title} ${d.fileName} ${d.category}`.toLowerCase().includes(q));
    }
    return list;
  }, [workspace.documents, workspace.departments, workspace.employees, fileFolderScope, fileSearch]);

  // Importation directe de plusieurs fichiers en même temps (style Espace Cloud Pro, zéro question avant l'envoi)
  const uploadMultipleFilesDirect = async (rawFiles: File[]) => {
    if (!rawFiles || rawFiles.length === 0) return;
    const targetEmployeeId = fileFolderScope.type === 'employee' && fileFolderScope.id ? fileFolderScope.id : null;
    const defaultCategory = targetEmployeeId ? 'Dossier personnel' : 'Document entreprise';

    let okCount = 0;
    const errors: string[] = [];

    for (let i = 0; i < rawFiles.length; i++) {
      const f = rawFiles[i];
      setUploadProgress({ current: i + 1, total: rawFiles.length, fileName: f.name });
      if (f.size === 0) {
        errors.push(`« ${f.name} » est vide.`);
        continue;
      }
      if (f.size > 15 * 1024 * 1024) {
        errors.push(`« ${f.name} » dépasse la limite de 15 Mo.`);
        continue;
      }
      try {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
          reader.onerror = () => reject(new Error(`Impossible de lire « ${f.name} ».`));
          reader.readAsDataURL(f);
        });
        await studyHrApi.uploadDocument(tenantId, {
          employeeId: targetEmployeeId || '',
          title: f.name.replace(/\.[^.]+$/, '') || f.name,
          category: defaultCategory,
          classification: 'standard',
          expiresAt: '',
          fileName: f.name,
          mimeType: f.type || 'application/octet-stream',
          contentBase64: dataUrl,
        });
        okCount++;
      } catch (err: any) {
        errors.push(err?.message || `Échec d'import pour « ${f.name} ».`);
      }
    }

    setUploadProgress(null);
    if (okCount > 0) {
      onToast(
        okCount === 1
          ? 'Fichier importé avec succès.'
          : `${okCount} fichiers importés avec succès.`,
        'success'
      );
      await onRefresh();
    }
    if (errors.length > 0) {
      onToast(errors[0], 'error');
    }
  };

  const handleMultiFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    await uploadMultipleFilesDirect(files);
  };

  const openRenameDocModal = (doc: StudyHrDocument) => {
    setOpenDocMenuId(null);
    setRenameDocTarget(doc);
    setRenameDocValue(doc.title);
  };

  const openMoveDocModal = (doc: StudyHrDocument) => {
    setOpenDocMenuId(null);
    setMoveDocTarget(doc);
    setMoveDocForm({
      employeeId: doc.employeeId || '',
      category: doc.category || 'Document entreprise',
      classification: (doc.classification as DocumentClassification) || 'standard',
    });
  };

  const handleMarkAsContract = async (doc: StudyHrDocument) => {
    setOpenDocMenuId(null);
    try {
      await studyHrApi.updateDocument(tenantId, doc.id, { category: 'Contrat' });
      onToast(`« ${doc.title} » classé comme Contrat.`, 'success');
      await onRefresh();
    } catch (err: any) {
      onToast(err?.message || 'Classement impossible.', 'error');
    }
  };

  const handleDeleteDoc = async (doc: StudyHrDocument) => {
    setOpenDocMenuId(null);
    try {
      await studyHrApi.deleteDocument(tenantId, doc.id);
      if (previewDoc?.id === doc.id) setPreviewDoc(null);
      onToast('Fichier supprimé.', 'info');
      await onRefresh();
    } catch (err: any) {
      onToast(err?.message || 'Suppression impossible.', 'error');
    }
  };

  const handleSaveRenameDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameDocTarget || !renameDocValue.trim()) return;
    setBusy(true);
    try {
      await studyHrApi.updateDocument(tenantId, renameDocTarget.id, { title: renameDocValue.trim() });
      setRenameDocTarget(null);
      onToast('Fichier renommé.', 'success');
      await onRefresh();
    } catch (err: any) {
      onToast(err?.message || 'Renommage impossible.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveMoveDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!moveDocTarget) return;
    setBusy(true);
    try {
      await studyHrApi.updateDocument(tenantId, moveDocTarget.id, {
        employeeId: moveDocForm.employeeId || null,
        category: moveDocForm.category,
        classification: moveDocForm.classification,
      });
      setMoveDocTarget(null);
      onToast('Fichier déplacé et classé.', 'success');
      await onRefresh();
    } catch (err: any) {
      onToast(err?.message || 'Déplacement impossible.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const renderDocActionMenu = (doc: StudyHrDocument) => {
    const isOpen = openDocMenuId === doc.id;
    const dlUrl = buildAxioForceDownloadUrl(doc.downloadUrl);
    return (
      <div className="relative" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          onClick={() => setOpenDocMenuId((cur) => (cur === doc.id ? null : doc.id))}
          aria-label="Options du fichier"
          title="Options du fichier"
          className="w-8 h-8 rounded-lg bg-[#10172D] hover:bg-[#151E38] border border-[#293451] text-[#A3AEC7] hover:text-[#F4F6FF] flex items-center justify-center cursor-pointer transition-colors"
        >
          <MoreVertical className="w-4 h-4" />
        </button>

        {isOpen && (
          <div className="absolute right-0 top-9 z-40 w-52 rounded-xl bg-[#090E22] border border-[#293451] shadow-2xl py-1.5 text-left text-xs">
            <button
              type="button"
              onClick={() => {
                setOpenDocMenuId(null);
                setPreviewDoc(doc);
              }}
              className="w-full px-3 py-2 flex items-center gap-2.5 text-[#F4F6FF] hover:bg-[#10172D] cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5 text-[#8DA0FF]" />
              <span>Ouvrir / Lire</span>
            </button>
            {permissions.canManageEmployees && (
              <>
                <button
                  type="button"
                  onClick={() => openRenameDocModal(doc)}
                  className="w-full px-3 py-2 flex items-center gap-2.5 text-[#F4F6FF] hover:bg-[#10172D] cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5 text-[#A3AEC7]" />
                  <span>Renommer</span>
                </button>
                <button
                  type="button"
                  onClick={() => openMoveDocModal(doc)}
                  className="w-full px-3 py-2 flex items-center gap-2.5 text-[#F4F6FF] hover:bg-[#10172D] cursor-pointer"
                >
                  <FolderInput className="w-3.5 h-3.5 text-[#F4B94F]" />
                  <span>Déplacer / Classer</span>
                </button>
                {doc.category !== 'Contrat' && (
                  <button
                    type="button"
                    onClick={() => void handleMarkAsContract(doc)}
                    className="w-full px-3 py-2 flex items-center gap-2.5 text-[#F4F6FF] hover:bg-[#10172D] cursor-pointer"
                  >
                    <FileBadge2 className="w-3.5 h-3.5 text-[#27C58A]" />
                    <span>Marquer comme Contrat</span>
                  </button>
                )}
              </>
            )}
            {dlUrl && (
              <a
                href={dlUrl}
                download={doc.fileName}
                onClick={() => setOpenDocMenuId(null)}
                className="w-full px-3 py-2 flex items-center gap-2.5 text-[#F4F6FF] hover:bg-[#10172D] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[#29B8D7]" />
                <span>Télécharger</span>
              </a>
            )}
            {permissions.canManageEmployees && (
              <div className="my-1 border-t border-[#293451]" />
            )}
            {permissions.canManageEmployees && (
              <button
                type="button"
                onClick={() => void handleDeleteDoc(doc)}
                className="w-full px-3 py-2 flex items-center gap-2.5 text-[#F16B78] hover:bg-[#F16B78]/15 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Supprimer</span>
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  const renderFileCards = (docs: StudyHrDocument[]) => {
    if (docs.length === 0) {
      return (
        <div className="rounded-xl bg-[#090E22] border border-dashed border-[#293451] p-8 text-center space-y-2.5">
          <p className="text-xs text-[#A3AEC7]">Aucun fichier dans ce dossier pour le moment.</p>
          {permissions.canManageEmployees && (
            <button
              type="button"
              disabled={Boolean(uploadProgress)}
              onClick={() => multiFileInputRef.current?.click()}
              className={hrBtnPrimary}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Importer un ou plusieurs fichiers ici</span>
            </button>
          )}
        </div>
      );
    }

    if (fileViewMode === 'list') {
      return (
        <div className="rounded-xl bg-[#090E22] border border-[#293451] overflow-visible">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#10172D] border-b border-[#293451] text-[#A3AEC7] text-[11px]">
                <tr>
                  <th className="px-4 py-2.5">Fichier</th>
                  <th className="px-4 py-2.5">Dossier / Personne</th>
                  <th className="px-4 py-2.5">Catégorie</th>
                  <th className="px-4 py-2.5 text-right">Taille</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#293451]/60">
                {docs.map((doc) => {
                  const owner = doc.employeeId ? empMap.get(doc.employeeId) : null;
                  return (
                    <tr
                      key={doc.id}
                      onClick={() => setPreviewDoc(doc)}
                      className="hover:bg-[#10172D]/60 cursor-pointer transition-colors"
                    >
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2.5">
                          <DriveProFileIcon extension={getFileExtension(doc.fileName)} mimeType={doc.mimeType} size={28} />
                          <div className="min-w-0">
                            <div className="font-semibold text-[#F4F6FF] truncate max-w-[260px]">{doc.title}</div>
                            <div className="text-[11px] text-[#6E7CA0] truncate max-w-[260px]">{doc.fileName}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-[#A3AEC7]">
                        {owner ? `${owner.firstName} ${owner.lastName}` : 'Général entreprise'}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-md text-[11px] font-medium ${
                            doc.category === 'Contrat'
                              ? 'bg-[#27C58A]/15 text-[#27C58A]'
                              : 'bg-[#10172D] text-[#A3AEC7]'
                          }`}
                        >
                          {doc.category || 'Document'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right text-[#6E7CA0] tabular-nums">{(doc.sizeBytes / 1024).toFixed(1)} Ko</td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {renderDocActionMenu(doc)}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      );
    }

    // Mode Grille style Espace Cloud Pro (clic = lecture intégrée, bouton 3 points = actions)
    return (
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-3.5">
        {docs.map((doc) => {
          const owner = doc.employeeId ? empMap.get(doc.employeeId) : null;
          return (
            <div
              key={doc.id}
              onClick={() => setPreviewDoc(doc)}
              className="group relative rounded-2xl bg-[#090E22] border border-[#293451] hover:border-[#435BFF]/70 p-4 flex flex-col items-center text-center justify-between gap-3 transition-colors cursor-pointer"
            >
              <div className="absolute top-2.5 right-2.5 z-20">
                {renderDocActionMenu(doc)}
              </div>

              <div className="pt-2">
                <DriveProFileIcon extension={getFileExtension(doc.fileName)} mimeType={doc.mimeType} size={52} />
              </div>

              <div className="w-full min-w-0 space-y-1">
                <div className="text-xs font-semibold text-[#F4F6FF] truncate" title={doc.title}>
                  {doc.title}
                </div>
                <div className="text-[11px] text-[#6E7CA0] truncate">
                  {owner ? `${owner.firstName} ${owner.lastName}` : 'Entreprise'} · {(doc.sizeBytes / 1024).toFixed(0)} Ko
                </div>
                {doc.category && (
                  <div className="pt-0.5">
                    <span
                      className={`inline-flex px-2 py-0.5 rounded-md text-[10px] font-semibold ${
                        doc.category === 'Contrat'
                          ? 'bg-[#27C58A]/15 text-[#27C58A]'
                          : 'bg-[#10172D] text-[#8DA0FF]'
                      }`}
                    >
                      {doc.category}
                    </span>
                  </div>
                )}
              </div>

              <div className="w-full pt-1.5 border-t border-[#293451]/60">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setPreviewDoc(doc);
                  }}
                  className="w-full h-8 rounded-lg bg-[#10172D] hover:bg-[#435BFF] border border-[#293451] hover:border-[#435BFF] text-[11px] font-semibold text-[#8DA0FF] hover:text-white inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>Lire dans Axio</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  const rootSections = workspace.departments.filter((d) => !d.parentDepartmentId);
  const sectionEmployees =
    fileFolderScope.type === 'section' && fileFolderScope.id
      ? (() => {
          const desc = getDescendantSectionIds(fileFolderScope.id, workspace.departments);
          return workspace.employees.filter((e) => e.departmentId && desc.has(e.departmentId));
        })()
      : [];

  return (
    <div
      className="space-y-5 relative"
      onDragOver={(e) => {
        if (!permissions.canManageEmployees || filesMainTab !== 'files') return;
        e.preventDefault();
        setIsDraggingFiles(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDraggingFiles(false);
      }}
      onDrop={(e) => {
        if (!permissions.canManageEmployees || filesMainTab !== 'files') return;
        e.preventDefault();
        setIsDraggingFiles(false);
        const dropped = Array.from(e.dataTransfer?.files || []);
        if (dropped.length > 0) void uploadMultipleFilesDirect(dropped);
      }}
    >
      {/* Input caché multi-fichiers instantané (style Espace Cloud Pro) */}
      <input
        ref={multiFileInputRef}
        type="file"
        multiple
        onChange={handleMultiFileChange}
        className="hidden"
      />

      {isDraggingFiles && (
        <div className="fixed inset-4 z-50 rounded-2xl border-2 border-dashed border-[#435BFF] bg-[#090E22]/90 backdrop-blur-sm flex flex-col items-center justify-center gap-2 pointer-events-none">
          <Upload className="w-10 h-10 text-[#8DA0FF]" />
          <div className="text-base font-bold text-[#F4F6FF]">Déposez vos fichiers ici pour les importer instantanément</div>
          <div className="text-xs text-[#A3AEC7]">PDF, Word, Excel, PowerPoint, Images, Audio, Vidéo (multi-sélection acceptée)</div>
        </div>
      )}

      <SectionHeader
        breadcrumb="Fichiers & Contrats"
        title="Fichiers de l'entreprise & Contrats"
        subtitle="Importez plusieurs fichiers en un clic, lisez-les directement dans Axio (PDF, Word, Excel, PowerPoint, images, médias) et classez-les via le menu ⋮."
        actions={
          permissions.canManageEmployees && (
            <>
              <button
                type="button"
                disabled={Boolean(uploadProgress)}
                onClick={() => multiFileInputRef.current?.click()}
                className={hrBtnPrimary}
              >
                {uploadProgress ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                <span>
                  {uploadProgress
                    ? `Import ${uploadProgress.current}/${uploadProgress.total}…`
                    : 'Importer des fichiers'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setCtrForm({ ...ctrForm, employeeId: workspace.employees[0]?.id || '' });
                  setCtrModalOpen(true);
                }}
                className={hrBtnSecondary}
              >
                <FilePlus2 className="w-4 h-4" />
                <span>Nouveau contrat</span>
              </button>
            </>
          )
        }
      />

      {uploadProgress && (
        <div className="rounded-xl bg-[#10172D] border border-[#435BFF]/50 px-4 py-3 flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <Loader2 className="w-4 h-4 animate-spin text-[#8DA0FF] shrink-0" />
            <span className="text-[#F4F6FF] font-semibold truncate">
              Importation ({uploadProgress.current}/{uploadProgress.total}) : {uploadProgress.fileName}
            </span>
          </div>
          <span className="text-[#8DA0FF] font-bold tabular-nums shrink-0">
            {Math.round((uploadProgress.current / uploadProgress.total) * 100)}%
          </span>
        </div>
      )}

      {/* Onglets Fichiers | Contrats */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#090E22] border border-[#293451]">
          <button
            type="button"
            onClick={() => setFilesMainTab('files')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
              filesMainTab === 'files' ? 'bg-[#435BFF] text-white' : 'text-[#A3AEC7] hover:text-white'
            }`}
          >
            Explorateur de fichiers ({workspace.documents.length})
          </button>
          <button
            type="button"
            onClick={() => setFilesMainTab('contracts')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
              filesMainTab === 'contracts' ? 'bg-[#435BFF] text-white' : 'text-[#A3AEC7] hover:text-white'
            }`}
          >
            Contrats ({workspace.contracts.length})
          </button>
        </div>

        {filesMainTab === 'files' && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#6E7CA0] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={fileSearch}
                onChange={(e) => setFileSearch(e.target.value)}
                placeholder="Rechercher un fichier..."
                className="h-9 pl-8 pr-3 rounded-lg bg-[#090E22] border border-[#293451] text-xs text-[#F4F6FF] placeholder-[#6E7CA0] focus:outline-none focus:border-[#435BFF]"
              />
            </div>
            <div className="inline-flex items-center p-0.5 rounded-lg bg-[#090E22] border border-[#293451]">
              <button
                type="button"
                onClick={() => setFileViewMode('grid')}
                className={`w-8 h-8 rounded-md flex items-center justify-center cursor-pointer ${fileViewMode === 'grid' ? 'bg-[#435BFF] text-white' : 'text-[#A3AEC7]'}`}
                title="Vue grille"
              >
                <Grid className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setFileViewMode('list')}
                className={`w-8 h-8 rounded-md flex items-center justify-center cursor-pointer ${fileViewMode === 'list' ? 'bg-[#435BFF] text-white' : 'text-[#A3AEC7]'}`}
                title="Vue liste"
              >
                <List className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* VUE 1 : EXPLORATEUR DE FICHIERS STYLE ESPACE CLOUD PRO */}
      {filesMainTab === 'files' && (
        <div className="space-y-4">
          {/* Fil d'Ariane + raccourci Tous les fichiers */}
          <div className="flex flex-wrap items-center justify-between gap-2 bg-[#090E22] border border-[#293451] rounded-xl px-3.5 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setFileFolderScope({ type: 'root' })}
                className={`font-medium cursor-pointer ${fileFolderScope.type === 'root' ? 'text-[#F4F6FF]' : 'text-[#8DA0FF] hover:text-white'}`}
              >
                Mon espace fichiers
              </button>
              {fileFolderScope.type === 'general' && (
                <>
                  <ChevronRight className="w-3.5 h-3.5 text-[#6E7CA0]" />
                  <span className="text-[#F4F6FF] font-medium">Documents généraux</span>
                </>
              )}
              {fileFolderScope.type === 'all' && (
                <>
                  <ChevronRight className="w-3.5 h-3.5 text-[#6E7CA0]" />
                  <span className="text-[#F4F6FF] font-medium">Tous les fichiers</span>
                </>
              )}
              {fileFolderScope.type === 'section' && fileFolderScope.id && (
                <>
                  <ChevronRight className="w-3.5 h-3.5 text-[#6E7CA0]" />
                  <span className="text-[#F4F6FF] font-medium">{deptMap.get(fileFolderScope.id)?.name || 'Section'}</span>
                </>
              )}
              {fileFolderScope.type === 'employee' && fileFolderScope.id && (
                <>
                  <ChevronRight className="w-3.5 h-3.5 text-[#6E7CA0]" />
                  <span className="text-[#F4F6FF] font-medium">
                    {(() => {
                      const e = empMap.get(fileFolderScope.id);
                      return e ? `${e.firstName} ${e.lastName}` : 'Collaborateur';
                    })()}
                  </span>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={() => setFileFolderScope(fileFolderScope.type === 'all' ? { type: 'root' } : { type: 'all' })}
              className="text-[11px] text-[#8DA0FF] hover:text-white cursor-pointer"
            >
              {fileFolderScope.type === 'all' ? 'Voir par dossiers' : 'Afficher tous les fichiers à plat'}
            </button>
          </div>

          {/* Racine : Dossiers 3D style Espace Cloud Pro */}
          {fileFolderScope.type === 'root' && !fileSearch.trim() ? (
            <div className="space-y-5">
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-3.5">
                {/* Dossier Général Entreprise */}
                <button
                  type="button"
                  onClick={() => setFileFolderScope({ type: 'general' })}
                  className="rounded-2xl bg-[#090E22] border border-[#293451] hover:border-[#435BFF]/70 p-4 flex flex-col items-center text-center gap-2.5 transition-colors cursor-pointer"
                >
                  <DriveProFolderIcon size={54} color="#F4B94F" />
                  <div className="w-full min-w-0">
                    <div className="text-xs font-semibold text-[#F4F6FF] truncate">Documents généraux</div>
                    <div className="text-[11px] text-[#6E7CA0] tabular-nums">
                      {workspace.documents.filter((d) => !d.employeeId).length} fichier(s)
                    </div>
                  </div>
                </button>

                {/* Un dossier 3D par section */}
                {rootSections.map((sec) => {
                  const desc = getDescendantSectionIds(sec.id, workspace.departments);
                  const secEmpIds = new Set(workspace.employees.filter((e) => e.departmentId && desc.has(e.departmentId)).map((e) => e.id));
                  const count = workspace.documents.filter((d) => d.employeeId && secEmpIds.has(d.employeeId)).length;
                  return (
                    <button
                      key={sec.id}
                      type="button"
                      onClick={() => setFileFolderScope({ type: 'section', id: sec.id })}
                      className="rounded-2xl bg-[#090E22] border border-[#293451] hover:border-[#435BFF]/70 p-4 flex flex-col items-center text-center gap-2.5 transition-colors cursor-pointer"
                    >
                      <DriveProFolderIcon size={54} color={sec.color || '#435BFF'} />
                      <div className="w-full min-w-0">
                        <div className="text-xs font-semibold text-[#F4F6FF] truncate">{sec.name}</div>
                        <div className="text-[11px] text-[#6E7CA0] tabular-nums">
                          {secEmpIds.size} dossier(s) · {count} fichier(s)
                        </div>
                      </div>
                    </button>
                  );
                })}

                {/* Dossiers directs pour employés sans section */}
                {workspace.employees
                  .filter((e) => !e.departmentId)
                  .map((emp) => {
                    const count = workspace.documents.filter((d) => d.employeeId === emp.id).length;
                    return (
                      <button
                        key={emp.id}
                        type="button"
                        onClick={() => setFileFolderScope({ type: 'employee', id: emp.id })}
                        className="rounded-2xl bg-[#090E22] border border-[#293451] hover:border-[#435BFF]/70 p-4 flex flex-col items-center text-center gap-2.5 transition-colors cursor-pointer"
                      >
                        <DriveProFolderIcon size={54} color="#29B8D7" />
                        <div className="w-full min-w-0">
                          <div className="text-xs font-semibold text-[#F4F6FF] truncate">{emp.firstName} {emp.lastName}</div>
                          <div className="text-[11px] text-[#6E7CA0] tabular-nums">{count} fichier(s)</div>
                        </div>
                      </button>
                    );
                  })}
              </div>

              {/* Fichiers récents en dessous */}
              {workspace.documents.length > 0 && (
                <div className="space-y-3">
                  <h3 className="text-sm font-semibold text-[#F4F6FF]">Fichiers récents</h3>
                  {renderFileCards(workspace.documents.slice(0, 10))}
                </div>
              )}
            </div>
          ) : fileFolderScope.type === 'section' && !fileSearch.trim() ? (
            <div className="space-y-5">
              {sectionEmployees.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-3.5">
                  {sectionEmployees.map((emp) => {
                    const count = workspace.documents.filter((d) => d.employeeId === emp.id).length;
                    return (
                      <button
                        key={emp.id}
                        type="button"
                        onClick={() => setFileFolderScope({ type: 'employee', id: emp.id })}
                        className="rounded-2xl bg-[#090E22] border border-[#293451] hover:border-[#435BFF]/70 p-4 flex flex-col items-center text-center gap-2.5 transition-colors cursor-pointer"
                      >
                        <DriveProFolderIcon size={52} color="#29B8D7" />
                        <div className="w-full min-w-0">
                          <div className="text-xs font-semibold text-[#F4F6FF] truncate">{emp.firstName} {emp.lastName}</div>
                          <div className="text-[11px] text-[#6E7CA0] tabular-nums">{count} fichier(s)</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
              {renderFileCards(filteredDocs)}
            </div>
          ) : (
            renderFileCards(filteredDocs)
          )}
        </div>
      )}

      {/* VUE 2 : CONTRATS */}
      {filesMainTab === 'contracts' && (
        workspace.contracts.length === 0 ? (
          <EmptyState
            icon={<FileText className="w-6 h-6" />}
            title="Aucun contrat enregistré"
            description="Enregistrez les contrats CDI, CDD ou conventions de stage de vos collaborateurs."
          />
        ) : (
          <div className="rounded-xl bg-[#090E22] border border-[#293451] overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#10172D] border-b border-[#293451] text-[#A3AEC7] text-[11px]">
                <tr>
                  <th className="px-4 py-3">Collaborateur</th>
                  <th className="px-4 py-3">Contrat</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Période</th>
                  {permissions.canViewPayroll && <th className="px-4 py-3 text-right">Rémunération</th>}
                  <th className="px-4 py-3">Statut</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#293451]/60">
                {workspace.contracts.map((c) => {
                  const emp = empMap.get(c.employeeId);
                  return (
                    <tr key={c.id} className="hover:bg-[#10172D]/60">
                      <td className="px-4 py-3 font-semibold text-[#F4F6FF]">{emp ? `${emp.firstName} ${emp.lastName}` : '—'}</td>
                      <td className="px-4 py-3 text-[#F4F6FF]">{c.title}</td>
                      <td className="px-4 py-3"><StatusBadge label={c.contractType} tone="info" /></td>
                      <td className="px-4 py-3 text-[#A3AEC7] tabular-nums">
                        {formatDateFr(c.startDate)} {c.endDate ? `→ ${formatDateFr(c.endDate)}` : '· Indéterminée'}
                      </td>
                      {permissions.canViewPayroll && (
                        <td className="px-4 py-3 text-right font-medium text-[#F4F6FF] tabular-nums">
                          {formatMoney(c.salaryGross, c.currency)}
                        </td>
                      )}
                      <td className="px-4 py-3"><StatusBadge label={c.status === 'active' ? 'Actif' : c.status} tone={c.status === 'active' ? 'success' : 'neutral'} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )
      )}

      {/* Modale Renommer un fichier */}
      <HrModal
        open={Boolean(renameDocTarget)}
        onClose={() => setRenameDocTarget(null)}
        title="Renommer le fichier"
        subtitle={renameDocTarget?.fileName || ''}
      >
        <form onSubmit={handleSaveRenameDoc} className="space-y-3.5">
          <Field label="Nouveau nom du document" required>
            <input
              required
              autoFocus
              value={renameDocValue}
              onChange={(e) => setRenameDocValue(e.target.value)}
              placeholder="Ex : Contrat CDI signé, Pièce d'identité..."
              className={hrInputClass}
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setRenameDocTarget(null)} className={hrBtnSecondary}>
              Annuler
            </button>
            <button type="submit" disabled={busy || !renameDocValue.trim()} className={hrBtnPrimary}>
              {busy ? 'Enregistrement…' : 'Renommer'}
            </button>
          </div>
        </form>
      </HrModal>

      {/* Modale Déplacer / Classer un fichier */}
      <HrModal
        open={Boolean(moveDocTarget)}
        onClose={() => setMoveDocTarget(null)}
        title="Déplacer / Classer le fichier"
        subtitle={moveDocTarget?.title || ''}
      >
        <form onSubmit={handleSaveMoveDoc} className="space-y-3.5">
          <Field label="Dossier de destination">
            <select
              value={moveDocForm.employeeId}
              onChange={(e) => setMoveDocForm({ ...moveDocForm, employeeId: e.target.value })}
              className={hrInputClass}
            >
              <option value="">Documents généraux de l'entreprise</option>
              {workspace.employees.map((em) => (
                <option key={em.id} value={em.id}>
                  {em.firstName} {em.lastName} ({em.matricule})
                </option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Catégorie / Étiquette">
              <select
                value={moveDocForm.category}
                onChange={(e) => setMoveDocForm({ ...moveDocForm, category: e.target.value })}
                className={hrInputClass}
              >
                <option value="Document entreprise">Document entreprise</option>
                <option value="Contrat">Contrat</option>
                <option value="Dossier personnel">Dossier personnel</option>
                <option value="Pièce d'identité">Pièce d'identité</option>
                <option value="Paie & Bulletin">Paie & Bulletin</option>
                <option value="Attestation / Stage">Attestation / Stage</option>
                <option value="Important">Important</option>
              </select>
            </Field>
            <Field label="Confidentialité">
              <select
                value={moveDocForm.classification}
                onChange={(e) => setMoveDocForm({ ...moveDocForm, classification: e.target.value as DocumentClassification })}
                className={hrInputClass}
              >
                <option value="standard">Standard</option>
                <option value="hr_confidential">Confidentiel RH</option>
                <option value="payroll">Paie</option>
                <option value="medical">Médical</option>
                <option value="highly_confidential">Direction uniquement</option>
              </select>
            </Field>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setMoveDocTarget(null)} className={hrBtnSecondary}>
              Annuler
            </button>
            <button type="submit" disabled={busy} className={hrBtnPrimary}>
              {busy ? 'Enregistrement…' : 'Enregistrer le classement'}
            </button>
          </div>
        </form>
      </HrModal>

      {/* Lecteur intégré plein écran (parité Espace Cloud Pro) */}
      <StudyHrDocumentPreviewModal
        doc={previewDoc}
        ownerLabel={
          previewDoc?.employeeId
            ? (() => {
                const em = empMap.get(previewDoc.employeeId);
                return em ? `${em.firstName} ${em.lastName}` : 'Collaborateur';
              })()
            : 'Documents généraux'
        }
        canManage={permissions.canManageEmployees}
        onClose={() => setPreviewDoc(null)}
        onRename={(d) => openRenameDocModal(d)}
        onMove={(d) => openMoveDocModal(d)}
        onDelete={(d) => void handleDeleteDoc(d)}
      />

      {/* Modale Nouveau contrat */}
      <HrModal open={ctrModalOpen} onClose={() => setCtrModalOpen(false)} title="Nouveau contrat ou convention de stage">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            try {
              await studyHrApi.createContract(tenantId, ctrForm);
              setCtrModalOpen(false);
              onToast('Contrat enregistré.', 'success');
              await onRefresh();
            } catch (err: any) {
              onToast(err?.message || 'Erreur.', 'error');
            } finally {
              setBusy(false);
            }
          }}
          className="space-y-3"
        >
          <Field label="Collaborateur" required>
            <select required value={ctrForm.employeeId} onChange={(e) => setCtrForm({ ...ctrForm, employeeId: e.target.value })} className={hrInputClass}>
              <option value="">— Choisir —</option>
              {workspace.employees.map((em) => (
                <option key={em.id} value={em.id}>{em.firstName} {em.lastName}</option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Type de contrat">
              <select value={ctrForm.contractType} onChange={(e) => setCtrForm({ ...ctrForm, contractType: e.target.value as ContractType })} className={hrInputClass}>
                <option value="CDI">CDI</option>
                <option value="CDD">CDD</option>
                <option value="stage">Stage</option>
                <option value="alternance">Alternance</option>
                <option value="prestation">Prestation</option>
              </select>
            </Field>
            <Field label="Intitulé" required>
              <input required value={ctrForm.title} onChange={(e) => setCtrForm({ ...ctrForm, title: e.target.value })} className={hrInputClass} />
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Date de début" required><input type="date" required value={ctrForm.startDate} onChange={(e) => setCtrForm({ ...ctrForm, startDate: e.target.value })} className={hrInputClass} /></Field>
            <Field label="Date de fin (si CDD / Stage)"><input type="date" value={ctrForm.endDate} onChange={(e) => setCtrForm({ ...ctrForm, endDate: e.target.value })} className={hrInputClass} /></Field>
          </div>
          {permissions.canManagePayroll && (
            <Field label={`Rémunération mensuelle (${organization.currency})`}>
              <input type="number" min={0} value={ctrForm.salaryGross} onChange={(e) => setCtrForm({ ...ctrForm, salaryGross: e.target.value })} className={hrInputClass} />
            </Field>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCtrModalOpen(false)} className={hrBtnSecondary}>Annuler</button>
            <button type="submit" disabled={busy} className={hrBtnPrimary}>{busy ? 'Enregistrement...' : 'Enregistrer'}</button>
          </div>
        </form>
      </HrModal>
    </div>
  );
};
