import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  Check,
  Clock,
  LogIn,
  LogOut,
  MapPin,
  Plus,
  Send,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { StudyHrWorkspacePayload } from './types';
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
  SectionHeader,
  StatusBadge,
} from './StudyHrUi';
import { studyHrApi } from '../../services/studyHrApi';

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
  const ltMap = useMemo(() => new Map(workspace.leaveTypes.map((t) => [t.id, t])), [workspace.leaveTypes]);

  const [modalKind, setModalKind] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [clockTargetEmp, setClockTargetEmp] = useState(myEmployeeId || workspace.employees[0]?.id || '');
  const [schedForm, setSchedForm] = useState({ name: '', scheduleType: 'fixed', startTime: '08:00', endTime: '17:00', breakMinutes: 60, workDays: 'Mon,Tue,Wed,Thu,Fri', toleranceLateMinutes: 10 });
  const [corrForm, setCorrForm] = useState({ employeeId: myEmployeeId || workspace.employees[0]?.id || '', workDate: new Date().toISOString().slice(0, 10), requestedIn: '08:00', requestedOut: '17:00', reason: '' });
  const [leaveForm, setLeaveForm] = useState({
    employeeId: myEmployeeId || workspace.employees[0]?.id || '',
    leaveTypeId: workspace.leaveTypes[0]?.id || '',
    startDate: new Date().toISOString().slice(0, 10),
    endDate: new Date().toISOString().slice(0, 10),
    isHourlyPermission: false,
    hoursCount: 2,
    reason: '',
  });
  const [leaveFilter, setLeaveFilter] = useState('all');
  const [ltForm, setLtForm] = useState({ name: '', code: '', annualAllowanceDays: 10, requiresAttachment: false, isMedical: false, paid: true, carryOverMaxDays: 0, color: '#435BFF' });
  const [holForm, setHolForm] = useState({ holidayDate: new Date().toISOString().slice(0, 10), name: '', recurring: true });

  const handleClock = async (eventType: 'clock_in' | 'clock_out' | 'break_start' | 'remote' | 'mission') => {
    const empId = clockTargetEmp || myEmployeeId;
    if (!empId) {
      onToast('Sélectionnez un salarié.', 'error');
      return;
    }
    setBusy(true);
    try {
      const res = await studyHrApi.recordAttendance(tenantId, {
        employeeId: empId,
        eventType,
        source: empId === myEmployeeId ? 'web' : 'manager',
      });
      onToast(
        res.lateMinutes > 0
          ? `Pointage enregistré (retard indicatif ${res.lateMinutes} min — aucune retenue automatique).`
          : 'Pointage enregistré avec horodatage officiel.',
        'success'
      );
      await onRefresh();
    } catch (err: any) {
      onToast(err?.message || 'Impossible d\'enregistrer le pointage.', 'error');
    } finally {
      setBusy(false);
    }
  };

  // ==================== 1. PRÉSENCES & POINTAGES ====================
  if (section === 'attendance') {
    return (
      <div className="space-y-5">
        <SectionHeader
          breadcrumb="Temps / Présences & Pointages"
          title="Présences & Pointages horodatés"
          subtitle="Suivi horodaté des arrivées, départs, télétravail et missions. Aucune anomalie ne déclenche de retenue salariale automatique."
        />

        <div className="rounded-xl bg-[#090E22] border border-[#293451] p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            {(permissions.canManageEmployees || permissions.canApproveLeaves) && (
              <select
                value={clockTargetEmp}
                onChange={(e) => setClockTargetEmp(e.target.value)}
                className="h-9 px-3 rounded-lg bg-[#050817] border border-[#293451] text-xs text-[#F4F6FF]"
              >
                {workspace.employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.firstName} {e.lastName} ({e.matricule})
                  </option>
                ))}
              </select>
            )}
            <span className="text-xs text-[#A3AEC7]">Fuseau : {organization.timezone}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => handleClock('clock_in')} className={hrBtnPrimary}>
              <LogIn className="w-4 h-4" />
              <span>Entrée</span>
            </button>
            <button type="button" disabled={busy} onClick={() => handleClock('clock_out')} className={hrBtnSecondary}>
              <LogOut className="w-4 h-4" />
              <span>Sortie</span>
            </button>
            <button type="button" disabled={busy} onClick={() => handleClock('remote')} className={hrBtnSecondary}>
              <Calendar className="w-4 h-4" />
              <span>Télétravail</span>
            </button>
            <button type="button" disabled={busy} onClick={() => handleClock('mission')} className={hrBtnSecondary}>
              <MapPin className="w-4 h-4" />
              <span>Mission</span>
            </button>
          </div>
        </div>

        <div className="rounded-xl bg-[#090E22] border border-[#293451] overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#10172D] border-b border-[#293451] text-[#A3AEC7] uppercase text-[11px]">
              <tr>
                <th className="px-4 py-3">Salarié</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Heure officielle</th>
                <th className="px-4 py-3">Événement</th>
                <th className="px-4 py-3">Source</th>
                <th className="px-4 py-3">Écarts / Anomalies</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#293451]/70">
              {workspace.attendanceEvents.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-[#6E7CA0]">Aucun pointage enregistré.</td>
                </tr>
              ) : (
                workspace.attendanceEvents.slice(0, 60).map((a) => {
                  const emp = empMap.get(a.employeeId);
                  return (
                    <tr key={a.id} className="hover:bg-[#10172D]/60">
                      <td className="px-4 py-3 font-semibold text-[#F4F6FF]">{emp ? `${emp.firstName} ${emp.lastName}` : '—'}</td>
                      <td className="px-4 py-3 text-[#A3AEC7]">{formatDateFr(a.workDate)}</td>
                      <td className="px-4 py-3 font-mono text-[#8DA0FF]">
                        {new Date(a.recordedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                      </td>
                      <td className="px-4 py-3"><StatusBadge label={a.eventType} tone={a.eventType === 'clock_in' ? 'success' : 'info'} /></td>
                      <td className="px-4 py-3 text-[#A3AEC7] uppercase">{a.source}</td>
                      <td className="px-4 py-3">
                        {a.lateMinutes > 0 && <StatusBadge label={`Retard ${a.lateMinutes} min`} tone="warning" />}
                        {a.overtimeMinutes > 0 && <StatusBadge label={`+${a.overtimeMinutes} min sup.`} tone="violet" />}
                        {!a.lateMinutes && !a.overtimeMinutes && <span className="text-[#6E7CA0]">Normal</span>}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // ==================== 2. HORAIRES & PLANNINGS ====================
  if (section === 'schedules') {
    return (
      <div className="space-y-5">
        <SectionHeader
          breadcrumb="Temps / Horaires & Plannings"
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
  if (section === 'overtime') {
    return (
      <div className="space-y-5">
        <SectionHeader
          breadcrumb="Temps / Anomalies & Corrections"
          title="Retards, Heures supplémentaires & Corrections de pointage"
          subtitle="Régularisations horaires motivées avec validation hiérarchique et suivi complet."
          actions={
            <button type="button" onClick={() => setModalKind('correction')} className={hrBtnPrimary}>
              <Plus className="w-4 h-4" />
              <span>Demander une correction</span>
            </button>
          }
        />

        {workspace.attendanceCorrections.length === 0 ? (
          <EmptyState icon={<Clock className="w-6 h-6" />} title="Aucune demande de correction" description="Les salariés peuvent soumettre ici un oubli de badgeage ou un ajustement d'horaire avec justificatif." />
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

        <HrModal open={modalKind === 'correction'} onClose={() => setModalKind(null)} title="Demander une correction de pointage">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              try {
                await studyHrApi.submitAttendanceCorrection(tenantId, corrForm);
                setModalKind(null);
                setCorrForm({ ...corrForm, reason: '' });
                onToast('Demande de correction soumise.', 'success');
                await onRefresh();
              } catch (err: any) { onToast(err?.message || 'Erreur.', 'error'); }
              finally { setBusy(false); }
            }}
            className="space-y-3"
          >
            <Field label="Date concernée" required><input type="date" required value={corrForm.workDate} onChange={(e) => setCorrForm({ ...corrForm, workDate: e.target.value })} className={hrInputClass} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Entrée réelle"><input type="time" value={corrForm.requestedIn} onChange={(e) => setCorrForm({ ...corrForm, requestedIn: e.target.value })} className={hrInputClass} /></Field>
              <Field label="Sortie réelle"><input type="time" value={corrForm.requestedOut} onChange={(e) => setCorrForm({ ...corrForm, requestedOut: e.target.value })} className={hrInputClass} /></Field>
            </div>
            <Field label="Motif" required><textarea required rows={2} value={corrForm.reason} onChange={(e) => setCorrForm({ ...corrForm, reason: e.target.value })} placeholder="Ex : Oubli badgeage entrée, déplacement client..." className={hrTextareaClass} /></Field>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setModalKind(null)} className={hrBtnSecondary}>Annuler</button>
              <button type="submit" disabled={busy} className={hrBtnPrimary}>Soumettre</button>
            </div>
          </form>
        </HrModal>
      </div>
    );
  }

  // ==================== 4. CONGÉS, PERMISSIONS & ABSENCES ====================
  if (section === 'leaves') {
    const filteredLeaves = workspace.leaveRequests.filter((l) => (leaveFilter === 'all' ? true : l.status === leaveFilter));
    return (
      <div className="space-y-5">
        <SectionHeader
          breadcrumb="Absences / Congés & Permissions"
          title="Demandes de congés, permissions & absences"
          subtitle="Contrôle automatique des chevauchements, confidentialité médicale stricte et validation hiérarchique."
          actions={
            <button type="button" onClick={() => setModalKind('leave')} className={hrBtnPrimary}>
              <Send className="w-4 h-4" />
              <span>Nouvelle demande</span>
            </button>
          }
        />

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
          <EmptyState icon={<Calendar className="w-6 h-6" />} title="Aucune demande" description="Soumettez une demande de congé ou permission horaire pour démarrer le workflow d'approbation." />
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

        <HrModal open={modalKind === 'leave'} onClose={() => setModalKind(null)} title="Soumettre une demande de congé">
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
                  onToast('Demande soumise avec contrôle de chevauchement validé.', 'success');
                  await onRefresh();
                } catch (err: any) { onToast(err?.message || 'Erreur.', 'error'); }
                finally { setBusy(false); }
              }}
              className="space-y-3"
            >
              {permissions.canManageEmployees && (
                <Field label="Salarié" required>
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
                <button type="submit" disabled={busy || workspace.employees.length === 0} className={hrBtnPrimary}>Soumettre</button>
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
        breadcrumb="Absences / Soldes & Jours fériés"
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
