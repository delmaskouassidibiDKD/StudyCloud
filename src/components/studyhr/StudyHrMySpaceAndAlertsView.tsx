import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Bell,
  Calendar,
  CheckCircle2,
  Clock,
  FileText,
  GraduationCap,
  LogIn,
  LogOut,
  MapPin,
  Save,
  Send,
  Target,
  User,
} from 'lucide-react';
import type { StudyHrSection, StudyHrWorkspacePayload } from './types';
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
  SectionHeader,
  StatusBadge,
} from './StudyHrUi';
import { studyHrApi } from '../../services/studyHrApi';

interface Props {
  mode: 'my_space' | 'alerts';
  workspace: StudyHrWorkspacePayload;
  onNavigate: (sec: StudyHrSection) => void;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

export const StudyHrMySpaceAndAlertsView: React.FC<Props> = ({
  mode,
  workspace,
  onNavigate,
  onRefresh,
  onToast,
}) => {
  const { organization, myEmployeeId } = workspace;
  const myEmp = useMemo(
    () => workspace.employees.find((e) => e.id === myEmployeeId) || null,
    [workspace.employees, myEmployeeId]
  );

  const [clockBusy, setClockBusy] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [profileForm, setProfileForm] = useState({
    phone: myEmp?.phone || '',
    address: myEmp?.address || '',
    emergencyContactName: myEmp?.emergencyContactName || '',
    emergencyContactPhone: myEmp?.emergencyContactPhone || '',
  });
  const [leaveForm, setLeaveForm] = useState({
    leaveTypeId: workspace.leaveTypes[0]?.id || '',
    startDate: new Date().toISOString().slice(0, 10),
    endDate: new Date().toISOString().slice(0, 10),
    isHourlyPermission: false,
    hoursCount: 2,
    reason: '',
  });

  const handleClock = async (eventType: 'clock_in' | 'clock_out' | 'remote' | 'mission') => {
    if (!myEmployeeId) {
      onToast('Aucun dossier salarié n\'est lié à votre compte dans cette organisation.', 'error');
      return;
    }
    setClockBusy(true);
    try {
      await studyHrApi.recordAttendance(organization.id, { employeeId: myEmployeeId, eventType, source: 'web' });
      const labels: Record<string, string> = {
        clock_in: 'Entrée enregistrée avec horodatage officiel.',
        clock_out: 'Sortie enregistrée avec horodatage officiel.',
        remote: 'Présence télétravail enregistrée.',
        mission: 'Déplacement / mission enregistré.',
      };
      onToast(labels[eventType], 'success');
      await onRefresh();
    } catch (err: any) {
      onToast(err?.message || 'Impossible d\'enregistrer le pointage.', 'error');
    } finally {
      setClockBusy(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!myEmp) return;
    try {
      await studyHrApi.updateEmployee(organization.id, myEmp.id, profileForm);
      setProfileOpen(false);
      onToast('Coordonnées personnelles mises à jour.', 'success');
      await onRefresh();
    } catch (err: any) {
      onToast(err?.message || 'Mise à jour impossible.', 'error');
    }
  };

  const handleSubmitLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!myEmployeeId) return;
    try {
      await studyHrApi.submitLeaveRequest(organization.id, {
        ...leaveForm,
        employeeId: myEmployeeId,
        leaveTypeId: leaveForm.leaveTypeId || workspace.leaveTypes[0]?.id,
      });
      setLeaveOpen(false);
      setLeaveForm((f) => ({ ...f, reason: '' }));
      onToast('Demande soumise au circuit de validation.', 'success');
      await onRefresh();
    } catch (err: any) {
      onToast(err?.message || 'Erreur lors de la soumission.', 'error');
    }
  };

  // ==================== VUE ALERTES RH ====================
  if (mode === 'alerts') {
    const now = Date.now();
    const in60 = now + 60 * 86400000;
    const in30 = now + 30 * 86400000;
    const empMap = new Map(workspace.employees.map((e) => [e.id, e]));

    const alerts: Array<{
      id: string;
      severity: 'error' | 'warning' | 'info';
      title: string;
      detail: string;
      section: StudyHrSection;
      cta: string;
    }> = [];

    const pendingLeaves = workspace.leaveRequests.filter((l) => l.status === 'pending');
    if (pendingLeaves.length > 0) {
      alerts.push({
        id: 'pending-leaves',
        severity: 'warning',
        title: `${pendingLeaves.length} demande(s) de congés ou permissions en attente`,
        detail: 'Validez ou refusez les demandes soumises par vos collaborateurs.',
        section: 'leaves',
        cta: 'Traiter les congés',
      });
    }

    const pendingCorr = workspace.attendanceCorrections.filter((c) => c.status === 'pending');
    if (pendingCorr.length > 0) {
      alerts.push({
        id: 'pending-corr',
        severity: 'warning',
        title: `${pendingCorr.length} correction(s) de pointage en attente`,
        detail: 'Vérifiez les justifications horaires avant clôture de la période.',
        section: 'overtime',
        cta: 'Examiner',
      });
    }

    for (const c of workspace.contracts) {
      if (c.status === 'active' && c.endDate) {
        const ts = Date.parse(c.endDate);
        if (Number.isFinite(ts) && ts >= now && ts <= in60) {
          const emp = empMap.get(c.employeeId);
          alerts.push({
            id: `ctr-${c.id}`,
            severity: ts <= in30 ? 'error' : 'warning',
            title: `Contrat à échéance : ${emp ? `${emp.firstName} ${emp.lastName}` : c.title}`,
            detail: `${c.contractType} — fin prévue le ${formatDateFr(c.endDate)}.`,
            section: 'contracts',
            cta: 'Voir le contrat',
          });
        }
      }
    }

    for (const e of workspace.employees) {
      if (e.probationEndDate && (e.status === 'probation' || e.status === 'active')) {
        const ts = Date.parse(e.probationEndDate);
        if (Number.isFinite(ts) && ts >= now && ts <= in30) {
          alerts.push({
            id: `prob-${e.id}`,
            severity: 'warning',
            title: `Fin de période d'essai : ${e.firstName} ${e.lastName}`,
            detail: `Échéance le ${formatDateFr(e.probationEndDate)} — planifiez l'évaluation d'essai.`,
            section: 'employees',
            cta: 'Ouvrir le dossier',
          });
        }
      }
    }

    for (const sk of workspace.skillsTrainings) {
      if (sk.kind === 'certification' && sk.expiresDate) {
        const ts = Date.parse(sk.expiresDate);
        if (Number.isFinite(ts) && ts <= in60) {
          alerts.push({
            id: `cert-${sk.id}`,
            severity: ts < now ? 'error' : 'warning',
            title: `Certification à renouveler : ${sk.title}`,
            detail: `Expiration le ${formatDateFr(sk.expiresDate)}.`,
            section: 'skills_training',
            cta: 'Formations & Certifs',
          });
        }
      }
    }

    // Dépassements d'effectif budgété par poste
    for (const p of workspace.positions) {
      const occ = workspace.employees.filter((e) => e.positionId === p.id && e.status !== 'exited' && e.status !== 'archived').length;
      if (occ > p.budgetedCount) {
        alerts.push({
          id: `pos-${p.id}`,
          severity: 'error',
          title: `Dépassement d'effectif budgété : ${p.title}`,
          detail: `${occ} salarié(s) affecté(s) pour ${p.budgetedCount} poste(s) budgété(s).`,
          section: 'positions',
          cta: 'Voir les postes',
        });
      }
    }

    return (
      <div className="space-y-5">
        <SectionHeader
          breadcrumb="Pilotage / Alertes"
          title="Centre d'alertes & Échéances RH"
          subtitle="Surveillance automatique des validations en attente, contrats, périodes d'essai, certifications et budgets de postes."
        />
        {alerts.length === 0 ? (
          <EmptyState
            icon={<CheckCircle2 className="w-6 h-6 text-[#27C58A]" />}
            title="Aucune alerte critique"
            description="Toutes vos échéances contractuelles, validations et certifications sont à jour."
          />
        ) : (
          <div className="space-y-3">
            {alerts.map((al) => (
              <div
                key={al.id}
                className="rounded-xl bg-[#090E22] border border-[#293451] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-start gap-3">
                  <div
                    className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border ${
                      al.severity === 'error'
                        ? 'bg-[#F16B78]/12 border-[#F16B78]/35 text-[#F16B78]'
                        : 'bg-[#F3B64B]/12 border-[#F3B64B]/35 text-[#F3B64B]'
                    }`}
                  >
                    <AlertTriangle className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-[#F4F6FF]">{al.title}</h3>
                      <StatusBadge
                        label={al.severity === 'error' ? 'Prioritaire' : 'À traiter'}
                        tone={al.severity === 'error' ? 'error' : 'warning'}
                      />
                    </div>
                    <p className="text-xs text-[#A3AEC7] mt-0.5">{al.detail}</p>
                  </div>
                </div>
                <button type="button" onClick={() => onNavigate(al.section)} className={`${hrBtnSecondary} shrink-0`}>
                  {al.cta}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // ==================== VUE MON ESPACE RH (PORTAIL SALARIÉ) ====================
  const myContracts = workspace.contracts.filter((c) => c.employeeId === myEmployeeId);
  const myBalances = workspace.leaveBalances.filter((b) => b.employeeId === myEmployeeId);
  const myLeaves = workspace.leaveRequests.filter((l) => l.employeeId === myEmployeeId);
  const myAttendance = workspace.attendanceEvents.filter((a) => a.employeeId === myEmployeeId).slice(0, 8);
  const myGoals = workspace.goals.filter((g) => g.employeeId === myEmployeeId);
  const myEvals = workspace.evaluations.filter((ev) => ev.employeeId === myEmployeeId);
  const myTrainings = workspace.skillsTrainings.filter((st) => st.employeeId === myEmployeeId);
  const ltMap = new Map(workspace.leaveTypes.map((t) => [t.id, t]));

  return (
    <div className="space-y-5">
      <SectionHeader
        breadcrumb="Pilotage / Portail salarié"
        title="Mon espace RH"
        subtitle="Accédez à votre fiche personnelle, vos pointages, votre contrat en lecture, vos demandes de congés, objectifs et évaluations."
        actions={
          <>
            {myEmp && (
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
            )}
            <button
              type="button"
              onClick={() => setLeaveOpen(true)}
              disabled={!myEmployeeId || workspace.leaveTypes.length === 0}
              className={hrBtnPrimary}
            >
              <Send className="w-4 h-4" />
              <span>Demander un congé</span>
            </button>
          </>
        }
      />

      {!myEmp ? (
        <EmptyState
          icon={<User className="w-6 h-6" />}
          title="Compte non rattaché à une fiche employé"
          description="Demandez à votre responsable RH d'associer votre compte à votre dossier salarié pour utiliser le portail."
        />
      ) : (
        <>
          {/* Carte identité + Pointage rapide */}
          <div className="grid grid-cols-1 lg:grid-cols-[1.2fr_1fr] gap-5">
            <div className="rounded-xl bg-[#090E22] border border-[#293451] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-4 min-w-0">
                <EmployeeAvatar name={`${myEmp.firstName} ${myEmp.lastName}`} size="lg" />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-semibold text-[#F4F6FF]">
                      {myEmp.firstName} {myEmp.lastName}
                    </h2>
                    <StatusBadge label={myEmp.matricule} tone="info" />
                  </div>
                  <p className="text-xs text-[#A3AEC7] mt-0.5">{myEmp.jobTitle || 'Collaborateur'}</p>
                  <p className="text-[11px] text-[#6E7CA0] mt-1">
                    Entrée le {formatDateFr(myEmp.hireDate)} · {myEmp.email || 'Email non renseigné'}
                  </p>
                </div>
              </div>
              <div className="text-left sm:text-right shrink-0">
                <div className="text-[11px] text-[#6E7CA0]">Contact d'urgence</div>
                <div className="text-xs text-[#F4F6FF] font-medium">
                  {myEmp.emergencyContactName || 'Non renseigné'}
                </div>
                <div className="text-[11px] text-[#A3AEC7]">{myEmp.emergencyContactPhone || '—'}</div>
              </div>
            </div>

            {/* Pointage rapide heure serveur */}
            <div className="rounded-xl bg-[#090E22] border border-[#293451] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#F4F6FF] flex items-center gap-2">
                  <Clock className="w-4 h-4 text-[#435BFF]" />
                  <span>Pointage rapide</span>
                </h3>
                <span className="text-[11px] text-[#6E7CA0]">{organization.timezone}</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <button type="button" disabled={clockBusy} onClick={() => handleClock('clock_in')} className={hrBtnPrimary}>
                  <LogIn className="w-3.5 h-3.5" />
                  <span>Entrée</span>
                </button>
                <button type="button" disabled={clockBusy} onClick={() => handleClock('clock_out')} className={hrBtnSecondary}>
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sortie</span>
                </button>
                <button type="button" disabled={clockBusy} onClick={() => handleClock('remote')} className={hrBtnSecondary}>
                  <Calendar className="w-3.5 h-3.5" />
                  <span>Télétravail</span>
                </button>
                <button type="button" disabled={clockBusy} onClick={() => handleClock('mission')} className={hrBtnSecondary}>
                  <MapPin className="w-3.5 h-3.5" />
                  <span>Mission</span>
                </button>
              </div>
            </div>
          </div>

          {/* Soldes de congés */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {myBalances.length === 0 ? (
              <div className="col-span-full rounded-xl bg-[#090E22] border border-[#293451] p-4 text-xs text-[#A3AEC7]">
                Vos compteurs de congés apparaîtront dès l'attribution annuelle par le service RH.
              </div>
            ) : (
              myBalances.map((b) => {
                const lt = ltMap.get(b.leaveTypeId);
                const remaining = Math.max(0, b.allocatedDays + b.carriedOverDays - b.usedDays - b.pendingDays);
                return (
                  <div key={b.id} className="rounded-xl bg-[#090E22] border border-[#293451] p-4">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-[#A3AEC7]">{lt?.name || 'Congés'}</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#10172D] text-[#8DA0FF] border border-[#293451]">
                        {b.year}
                      </span>
                    </div>
                    <div className="text-2xl font-semibold text-[#F4F6FF] mt-2 tabular-nums">
                      {remaining} <span className="text-xs font-normal text-[#A3AEC7]">j restants</span>
                    </div>
                    <div className="text-[11px] text-[#6E7CA0] mt-1">
                      Acquis : {b.allocatedDays} j · Pris : {b.usedDays} j · En attente : {b.pendingDays} j
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Contrats (lecture seule) + Mes demandes + Mes pointages */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="rounded-xl bg-[#090E22] border border-[#293451] p-4 space-y-3">
              <h3 className="text-sm font-semibold text-[#F4F6FF] flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#435BFF]" />
                <span>Mon contrat (lecture seule)</span>
              </h3>
              {myContracts.length === 0 ? (
                <p className="text-xs text-[#6E7CA0]">Aucun contrat publié dans votre dossier.</p>
              ) : (
                <div className="space-y-2">
                  {myContracts.map((c) => (
                    <div key={c.id} className="p-3 rounded-lg bg-[#10172D] border border-[#293451] text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#F4F6FF]">
                          {c.title} (v{c.version})
                        </span>
                        <StatusBadge label={c.contractType} tone="info" />
                      </div>
                      <div className="text-[#A3AEC7]">
                        Début : {formatDateFr(c.startDate)} {c.endDate ? `· Fin : ${formatDateFr(c.endDate)}` : '· Durée indéterminée'}
                      </div>
                      <div className="text-[#6E7CA0]">
                        {c.workHoursPerWeek} h/semaine · Rémunération brute : {formatMoney(c.salaryGross, c.currency)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl bg-[#090E22] border border-[#293451] p-4 space-y-3">
              <h3 className="text-sm font-semibold text-[#F4F6FF] flex items-center gap-2">
                <Bell className="w-4 h-4 text-[#755BFF]" />
                <span>Mes demandes récentes</span>
              </h3>
              {myLeaves.length === 0 ? (
                <p className="text-xs text-[#6E7CA0]">Vous n'avez soumis aucune demande de congé.</p>
              ) : (
                <div className="space-y-2">
                  {myLeaves.slice(0, 5).map((lr) => {
                    const st = approvalTone(lr.status);
                    return (
                      <div key={lr.id} className="p-3 rounded-lg bg-[#10172D] border border-[#293451] flex items-center justify-between gap-2 text-xs">
                        <div>
                          <div className="font-medium text-[#F4F6FF]">{lr.leaveTypeName}</div>
                          <div className="text-[#A3AEC7]">
                            {formatDateFr(lr.startDate)} → {formatDateFr(lr.endDate)} ({lr.daysCount} j)
                          </div>
                        </div>
                        <StatusBadge label={st.label} tone={st.tone} />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Objectifs, Évaluations publiées, Formations, Pointages */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="rounded-xl bg-[#090E22] border border-[#293451] p-4 space-y-2.5">
              <h3 className="text-sm font-semibold text-[#F4F6FF] flex items-center gap-2">
                <Target className="w-4 h-4 text-[#27C58A]" />
                <span>Mes objectifs ({myGoals.length})</span>
              </h3>
              {myGoals.length === 0 ? (
                <p className="text-xs text-[#6E7CA0]">Aucun objectif défini pour ce cycle.</p>
              ) : (
                myGoals.map((g) => (
                  <div key={g.id} className="p-2.5 rounded-lg bg-[#10172D] border border-[#293451] text-xs space-y-1">
                    <div className="font-medium text-[#F4F6FF]">{g.title}</div>
                    <div className="w-full h-1.5 rounded-full bg-[#050817] overflow-hidden">
                      <div className="h-full bg-[#27C58A]" style={{ width: `${g.progressPercent}%` }} />
                    </div>
                    <div className="flex justify-between text-[11px] text-[#6E7CA0]">
                      <span>{g.progressPercent}%</span>
                      <span>Échéance {formatDateFr(g.dueDate)}</span>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="rounded-xl bg-[#090E22] border border-[#293451] p-4 space-y-2.5">
              <h3 className="text-sm font-semibold text-[#F4F6FF] flex items-center gap-2">
                <Award className="w-4 h-4 text-[#F3B64B]" />
                <span>Mes évaluations publiées ({myEvals.length})</span>
              </h3>
              {myEvals.length === 0 ? (
                <p className="text-xs text-[#6E7CA0]">Aucune évaluation publiée pour l'instant.</p>
              ) : (
                myEvals.map((ev) => (
                  <div key={ev.id} className="p-2.5 rounded-lg bg-[#10172D] border border-[#293451] text-xs space-y-1">
                    <div className="flex justify-between">
                      <span className="font-medium text-[#F4F6FF]">{ev.cycleName}</span>
                      {ev.rating !== null && <StatusBadge label={`${ev.rating}/5`} tone="success" />}
                    </div>
                    <p className="text-[#A3AEC7] line-clamp-2">{ev.managerSummary || ev.progressPlan || 'En cours'}</p>
                  </div>
                ))
              )}
            </div>

            <div className="rounded-xl bg-[#090E22] border border-[#293451] p-4 space-y-2.5">
              <h3 className="text-sm font-semibold text-[#F4F6FF] flex items-center gap-2">
                <GraduationCap className="w-4 h-4 text-[#8DA0FF]" />
                <span>Formations & Derniers pointages</span>
              </h3>
              {myTrainings.slice(0, 2).map((tr) => (
                <div key={tr.id} className="p-2 rounded-lg bg-[#10172D] border border-[#293451] text-xs">
                  <div className="font-medium text-[#F4F6FF]">{tr.title}</div>
                  <div className="text-[11px] text-[#6E7CA0]">{tr.provider || tr.category} · {tr.levelOrStatus}</div>
                </div>
              ))}
              {myAttendance.slice(0, 3).map((att) => (
                <div key={att.id} className="flex items-center justify-between text-[11px] py-1 border-b border-[#293451]/60 last:border-0">
                  <span className="text-[#A3AEC7]">{att.workDate} · {att.eventType}</span>
                  <span className="text-[#F4F6FF] tabular-nums">
                    {new Date(att.recordedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </>
      )}

      {/* Modale mise à jour coordonnées personnelles */}
      <HrModal open={profileOpen} onClose={() => setProfileOpen(false)} title="Modifier mes coordonnées">
        <form onSubmit={handleSaveProfile} className="space-y-3.5">
          <Field label="Téléphone">
            <input type="text" value={profileForm.phone} onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })} className={hrInputClass} />
          </Field>
          <Field label="Adresse">
            <input type="text" value={profileForm.address} onChange={(e) => setProfileForm({ ...profileForm, address: e.target.value })} className={hrInputClass} />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Contact d'urgence (Nom)">
              <input type="text" value={profileForm.emergencyContactName} onChange={(e) => setProfileForm({ ...profileForm, emergencyContactName: e.target.value })} className={hrInputClass} />
            </Field>
            <Field label="Téléphone urgence">
              <input type="text" value={profileForm.emergencyContactPhone} onChange={(e) => setProfileForm({ ...profileForm, emergencyContactPhone: e.target.value })} className={hrInputClass} />
            </Field>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setProfileOpen(false)} className={hrBtnSecondary}>Annuler</button>
            <button type="submit" className={hrBtnPrimary}>
              <Save className="w-4 h-4" />
              <span>Enregistrer</span>
            </button>
          </div>
        </form>
      </HrModal>

      {/* Modale demande de congé */}
      <HrModal open={leaveOpen} onClose={() => setLeaveOpen(false)} title="Nouvelle demande de congé / permission">
        <form onSubmit={handleSubmitLeave} className="space-y-3.5">
          <Field label="Type d'absence" required>
            <select
              value={leaveForm.leaveTypeId}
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
            <Field label="Date de début" required>
              <input type="date" required value={leaveForm.startDate} onChange={(e) => setLeaveForm({ ...leaveForm, startDate: e.target.value })} className={hrInputClass} />
            </Field>
            <Field label="Date de fin" required>
              <input type="date" required value={leaveForm.endDate} onChange={(e) => setLeaveForm({ ...leaveForm, endDate: e.target.value })} className={hrInputClass} />
            </Field>
          </div>
          <label className="flex items-center gap-2 text-xs text-[#A3AEC7]">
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
            <textarea rows={2} value={leaveForm.reason} onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })} className={hrTextareaClass} />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setLeaveOpen(false)} className={hrBtnSecondary}>Annuler</button>
            <button type="submit" className={hrBtnPrimary}>Soumettre</button>
          </div>
        </form>
      </HrModal>
    </div>
  );
};
