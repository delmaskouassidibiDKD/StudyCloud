import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  Award,
  Briefcase,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  GraduationCap,
  Lock,
  Megaphone,
  Plus,
  Shield,
  Target,
  UserCheck,
  Wallet,
} from 'lucide-react';
import type { CandidateStage, StudyHrWorkspacePayload } from './types';
import {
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
  sanitizeSpreadsheetRows,
  SectionHeader,
  StatusBadge,
} from './StudyHrUi';
import { studyHrApi } from '../../services/studyHrApi';

type TalentsPayrollSection = 'recruitment' | 'performance' | 'skills_training' | 'payroll';

interface Props {
  section: TalentsPayrollSection;
  workspace: StudyHrWorkspacePayload;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

const STAGE_LABELS: Record<CandidateStage, { label: string; tone: 'neutral' | 'info' | 'warning' | 'violet' | 'success' | 'error' }> = {
  new: { label: 'Nouveau', tone: 'neutral' },
  screening: { label: 'Présélection', tone: 'info' },
  hr_interview: { label: 'Entretien RH', tone: 'info' },
  tech_interview: { label: 'Entretien technique', tone: 'violet' },
  test: { label: 'Test métier', tone: 'warning' },
  offer: { label: 'Offre émise', tone: 'warning' },
  hired: { label: 'Embauché', tone: 'success' },
  rejected: { label: 'Refusé', tone: 'error' },
  withdrawn: { label: 'Retiré', tone: 'neutral' },
  pool: { label: 'Vivier', tone: 'neutral' },
};

export const StudyHrTalentsAndPayrollView: React.FC<Props> = ({
  section,
  workspace,
  onRefresh,
  onToast,
}) => {
  const { organization, permissions } = workspace;
  const tenantId = organization.id;
  const empMap = useMemo(() => new Map(workspace.employees.map((e) => [e.id, e])), [workspace.employees]);
  const deptMap = useMemo(() => new Map(workspace.departments.map((d) => [d.id, d])), [workspace.departments]);
  const jobMap = useMemo(() => new Map(workspace.jobPostings.map((j) => [j.id, j])), [workspace.jobPostings]);

  const [modalKind, setModalKind] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Recrutement
  const [jobForm, setJobForm] = useState({ title: '', departmentId: workspace.departments[0]?.id || '', contractType: 'CDI', headcount: 1, budgetMin: '', budgetMax: '', skills: '', description: '' });
  const [candForm, setCandForm] = useState({ jobPostingId: workspace.jobPostings[0]?.id || '', fullName: '', email: '', phone: '', source: 'LinkedIn', stage: 'new' as CandidateStage, notes: '' });

  // Performance
  const [goalForm, setGoalForm] = useState({ employeeId: workspace.employees[0]?.id || '', cycleName: `Annuel ${new Date().getFullYear()}`, title: '', indicator: '', targetValue: '', weightPercent: 25, dueDate: '' });
  const [evalForm, setEvalForm] = useState({ employeeId: workspace.employees[0]?.id || '', cycleName: `Évaluation ${new Date().getFullYear()}`, selfSummary: '', managerSummary: '', privateNotes: '', rating: 4, progressPlan: '', status: 'manager_review' });

  // Compétences & Formations
  const [skillTab, setSkillTab] = useState<'training' | 'certification' | 'skill'>('training');
  const [skForm, setSkForm] = useState({ kind: 'training', employeeId: '', title: '', category: 'Technique', provider: '', levelOrStatus: 'Planifié', durationHours: 8, cost: '', obtainedDate: '', expiresDate: '', mandatory: false });

  // Paie
  const [payPeriod, setPayPeriod] = useState(() => new Date().toISOString().slice(0, 7));
  const [payEditRow, setPayEditRow] = useState<any | null>(null);

  // ==================== 1. RECRUTEMENT & CANDIDATURES ====================
  if (section === 'recruitment') {
    return (
      <div className="space-y-5">
        <SectionHeader
          breadcrumb="Talents / Recrutement & Candidatures"
          title="Recrutement, Offres & Pipeline Candidats"
          subtitle="Gestion des besoins d'ouverture, entretiens structurés et conversion 1-clic en dossier salarié + checklist onboarding. Aucune élimination automatique."
          actions={
            permissions.canManageRecruitment && (
              <>
                <button type="button" onClick={() => setModalKind('job')} className={hrBtnSecondary}>
                  <Plus className="w-4 h-4" />
                  <span>Ouvrir un poste</span>
                </button>
                <button
                  type="button"
                  disabled={workspace.jobPostings.length === 0}
                  onClick={() => {
                    setCandForm((f) => ({ ...f, jobPostingId: f.jobPostingId || workspace.jobPostings[0]?.id || '' }));
                    setModalKind('candidate');
                  }}
                  className={hrBtnPrimary}
                >
                  <Briefcase className="w-4 h-4" />
                  <span>Ajouter un candidat</span>
                </button>
              </>
            )
          }
        />

        {/* Postes ouverts */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {workspace.jobPostings.length === 0 ? (
            <div className="col-span-full">
              <EmptyState icon={<Briefcase className="w-6 h-6" />} title="Aucune offre ouverte" description="Créez une demande d'ouverture de poste pour suivre les candidatures et entretiens." />
            </div>
          ) : (
            workspace.jobPostings.map((j) => {
              const candCount = workspace.candidates.filter((c) => c.jobPostingId === j.id).length;
              return (
                <div key={j.id} className="rounded-xl bg-[#090E22] border border-[#293451] p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-[#F4F6FF]">{j.title}</div>
                      <div className="text-xs text-[#A3AEC7] mt-0.5">
                        {deptMap.get(j.departmentId || '')?.name || 'Direction'} · {j.contractType} · {j.headcount} poste(s)
                      </div>
                    </div>
                    <StatusBadge label={j.status === 'open' ? 'Ouvert' : j.status} tone={j.status === 'open' ? 'success' : 'neutral'} />
                  </div>
                  {j.skills && <div className="text-[11px] text-[#6E7CA0] line-clamp-2">Compétences : {j.skills}</div>}
                  <div className="flex items-center justify-between pt-2 border-t border-[#293451]/70 text-xs">
                    <span className="text-[#8DA0FF] font-medium">{candCount} candidature(s)</span>
                    {j.budgetMax !== null && (
                      <span className="text-[#A3AEC7]">Budget max : {formatMoney(j.budgetMax, j.currency)}</span>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Pipeline Candidats */}
        {permissions.canManageRecruitment && (
          <div className="rounded-xl bg-[#090E22] border border-[#293451] overflow-x-auto">
            <div className="px-4 py-3 border-b border-[#293451] flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#F4F6FF]">Pipeline Candidats ({workspace.candidates.length})</h2>
              <span className="text-[11px] text-[#6E7CA0]">Conservation CV : {organization.cvRetentionMonths} mois</span>
            </div>
            <table className="w-full text-left text-xs">
              <thead className="bg-[#10172D] border-b border-[#293451] text-[#A3AEC7] uppercase text-[11px]">
                <tr>
                  <th className="px-4 py-3">Candidat</th>
                  <th className="px-4 py-3">Offre visée</th>
                  <th className="px-4 py-3">Source</th>
                  <th className="px-4 py-3">Étape pipeline</th>
                  <th className="px-4 py-3 text-right">Action embauche</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#293451]/70">
                {workspace.candidates.length === 0 ? (
                  <tr><td colSpan={5} className="px-4 py-6 text-center text-[#6E7CA0]">Aucun candidat enregistré.</td></tr>
                ) : (
                  workspace.candidates.map((c) => {
                    const st = STAGE_LABELS[c.stage] || STAGE_LABELS.new;
                    return (
                      <tr key={c.id} className="hover:bg-[#10172D]/60">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2.5">
                            <EmployeeAvatar name={c.fullName} size="sm" />
                            <div>
                              <div className="font-semibold text-[#F4F6FF]">{c.fullName}</div>
                              <div className="text-[11px] text-[#6E7CA0]">{c.email || c.phone || '—'}</div>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-[#A3AEC7]">{jobMap.get(c.jobPostingId)?.title || '—'}</td>
                        <td className="px-4 py-3 text-[#A3AEC7]">{c.source}</td>
                        <td className="px-4 py-3">
                          <select
                            value={c.stage}
                            disabled={Boolean(c.convertedEmployeeId)}
                            onChange={async (e) => {
                              await studyHrApi.updateCandidate(tenantId, c.id, { ...c, stage: e.target.value });
                              onToast('Étape candidat mise à jour.', 'info');
                              await onRefresh();
                            }}
                            className="h-8 px-2 rounded-lg bg-[#050817] border border-[#293451] text-xs text-[#F4F6FF]"
                          >
                            {Object.entries(STAGE_LABELS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                          </select>
                        </td>
                        <td className="px-4 py-3 text-right">
                          {c.convertedEmployeeId ? (
                            <StatusBadge label="Converti en salarié" tone="success" />
                          ) : permissions.canManageEmployees ? (
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  const res = await studyHrApi.convertCandidateToEmployee(tenantId, c.id);
                                  onToast(`Candidat embauché ! Dossier créé (${res.matricule}) + checklist d'intégration générée.`, 'success');
                                  await onRefresh();
                                } catch (err: any) { onToast(err?.message || 'Conversion impossible.', 'error'); }
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#27C58A]/15 border border-[#27C58A]/40 text-[#27C58A] hover:bg-[#27C58A]/25 text-xs font-medium cursor-pointer"
                            >
                              <UserCheck className="w-3.5 h-3.5" />
                              <span>Convertir en salarié</span>
                            </button>
                          ) : (
                            <StatusBadge label={st.label} tone={st.tone} />
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}

        <HrModal open={modalKind === 'job'} onClose={() => setModalKind(null)} title="Ouvrir un poste au recrutement">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              try {
                await studyHrApi.createJobPosting(tenantId, jobForm);
                setModalKind(null);
                setJobForm({ ...jobForm, title: '', skills: '', description: '' });
                onToast('Offre publiée.', 'success');
                await onRefresh();
              } finally { setBusy(false); }
            }}
            className="space-y-3"
          >
            <Field label="Intitulé du poste" required><input required value={jobForm.title} onChange={(e) => setJobForm({ ...jobForm, title: e.target.value })} className={hrInputClass} /></Field>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Département">
                <select value={jobForm.departmentId} onChange={(e) => setJobForm({ ...jobForm, departmentId: e.target.value })} className={hrInputClass}>
                  <option value="">—</option>
                  {workspace.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </Field>
              <Field label="Contrat">
                <select value={jobForm.contractType} onChange={(e) => setJobForm({ ...jobForm, contractType: e.target.value })} className={hrInputClass}>
                  <option value="CDI">CDI</option><option value="CDD">CDD</option><option value="stage">Stage</option><option value="alternance">Alternance</option>
                </select>
              </Field>
              <Field label="Effectif"><input type="number" min={1} value={jobForm.headcount} onChange={(e) => setJobForm({ ...jobForm, headcount: Number(e.target.value) })} className={hrInputClass} /></Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label={`Budget min (${organization.currency})`}><input type="number" value={jobForm.budgetMin} onChange={(e) => setJobForm({ ...jobForm, budgetMin: e.target.value })} className={hrInputClass} /></Field>
              <Field label={`Budget max (${organization.currency})`}><input type="number" value={jobForm.budgetMax} onChange={(e) => setJobForm({ ...jobForm, budgetMax: e.target.value })} className={hrInputClass} /></Field>
            </div>
            <Field label="Compétences clés"><input value={jobForm.skills} onChange={(e) => setJobForm({ ...jobForm, skills: e.target.value })} className={hrInputClass} /></Field>
            <Field label="Description"><textarea rows={3} value={jobForm.description} onChange={(e) => setJobForm({ ...jobForm, description: e.target.value })} className={hrTextareaClass} /></Field>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setModalKind(null)} className={hrBtnSecondary}>Annuler</button>
              <button type="submit" disabled={busy} className={hrBtnPrimary}>Publier</button>
            </div>
          </form>
        </HrModal>

        <HrModal open={modalKind === 'candidate'} onClose={() => setModalKind(null)} title="Ajouter un candidat">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              try {
                await studyHrApi.createCandidate(tenantId, candForm);
                setModalKind(null);
                setCandForm({ ...candForm, fullName: '', email: '', phone: '', notes: '' });
                onToast('Candidat ajouté au pipeline.', 'success');
                await onRefresh();
              } finally { setBusy(false); }
            }}
            className="space-y-3"
          >
            <Field label="Offre liée" required>
              <select required value={candForm.jobPostingId} onChange={(e) => setCandForm({ ...candForm, jobPostingId: e.target.value })} className={hrInputClass}>
                {workspace.jobPostings.map((j) => <option key={j.id} value={j.id}>{j.title}</option>)}
              </select>
            </Field>
            <Field label="Nom complet" required><input required value={candForm.fullName} onChange={(e) => setCandForm({ ...candForm, fullName: e.target.value })} className={hrInputClass} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Email"><input type="email" value={candForm.email} onChange={(e) => setCandForm({ ...candForm, email: e.target.value })} className={hrInputClass} /></Field>
              <Field label="Téléphone"><input value={candForm.phone} onChange={(e) => setCandForm({ ...candForm, phone: e.target.value })} className={hrInputClass} /></Field>
            </div>
            <Field label="Notes d'entretien"><textarea rows={2} value={candForm.notes} onChange={(e) => setCandForm({ ...candForm, notes: e.target.value })} className={hrTextareaClass} /></Field>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setModalKind(null)} className={hrBtnSecondary}>Annuler</button>
              <button type="submit" disabled={busy} className={hrBtnPrimary}>Enregistrer</button>
            </div>
          </form>
        </HrModal>
      </div>
    );
  }

  // ==================== 2. ÉVALUATIONS & OBJECTIFS ====================
  if (section === 'performance') {
    return (
      <div className="space-y-5">
        <SectionHeader
          breadcrumb="Talents / Performance & Objectifs"
          title="Objectifs & Évaluations"
          subtitle="Séparation stricte entre notes privées d'entretien et évaluations publiées. Aucun classement opaque ni décision RH automatique."
          actions={
            (permissions.canManageEmployees || permissions.canApproveLeaves) && (
              <>
                <button type="button" onClick={() => setModalKind('goal')} className={hrBtnSecondary}>
                  <Target className="w-4 h-4" />
                  <span>Nouvel objectif</span>
                </button>
                <button type="button" onClick={() => setModalKind('evaluation')} className={hrBtnPrimary}>
                  <Award className="w-4 h-4" />
                  <span>Nouvelle évaluation</span>
                </button>
              </>
            )
          }
        />

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="rounded-xl bg-[#090E22] border border-[#293451] p-4 space-y-3">
            <h2 className="text-sm font-semibold text-[#F4F6FF]">Objectifs en cours ({workspace.goals.length})</h2>
            {workspace.goals.length === 0 ? (
              <p className="text-xs text-[#6E7CA0]">Aucun objectif défini.</p>
            ) : (
              workspace.goals.map((g) => {
                const emp = empMap.get(g.employeeId);
                return (
                  <div key={g.id} className="p-3.5 rounded-lg bg-[#10172D] border border-[#293451] space-y-2 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-[#F4F6FF]">{g.title}</div>
                        <div className="text-[11px] text-[#A3AEC7]">{emp ? `${emp.firstName} ${emp.lastName}` : '—'} · {g.cycleName} · Poids {g.weightPercent}%</div>
                      </div>
                      <StatusBadge label={`${g.progressPercent}%`} tone={g.progressPercent >= 100 ? 'success' : 'info'} />
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={g.progressPercent}
                      onChange={async (e) => {
                        const val = Number(e.target.value);
                        await studyHrApi.updateGoal(tenantId, g.id, { progressPercent: val, status: val >= 100 ? 'achieved' : 'active' });
                        await onRefresh();
                      }}
                      className="w-full accent-[#435BFF]"
                    />
                  </div>
                );
              })
            )}
          </div>

          <div className="rounded-xl bg-[#090E22] border border-[#293451] p-4 space-y-3">
            <h2 className="text-sm font-semibold text-[#F4F6FF]">Évaluations ({workspace.evaluations.length})</h2>
            {workspace.evaluations.length === 0 ? (
              <p className="text-xs text-[#6E7CA0]">Aucune évaluation créée.</p>
            ) : (
              workspace.evaluations.map((ev) => {
                const emp = empMap.get(ev.employeeId);
                return (
                  <div key={ev.id} className="p-3.5 rounded-lg bg-[#10172D] border border-[#293451] space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-[#F4F6FF]">{emp ? `${emp.firstName} ${emp.lastName}` : '—'} · {ev.cycleName}</div>
                        <div className="text-[11px] text-[#6E7CA0]">Évaluateur : {ev.reviewerName}</div>
                      </div>
                      <div className="flex items-center gap-2">
                        {ev.rating !== null && <StatusBadge label={`${ev.rating}/5`} tone="info" />}
                        <StatusBadge label={ev.status === 'published' ? 'Publiée' : 'Brouillon / En cours'} tone={ev.status === 'published' ? 'success' : 'warning'} />
                      </div>
                    </div>
                    {ev.managerSummary && <p className="text-[#A3AEC7]">{ev.managerSummary}</p>}
                    {ev.privateNotes && (
                      <div className="p-2 rounded bg-[#050817] border border-[#F3B64B]/30 text-[11px] text-[#F3B64B]">
                        Note privée (invisible salarié) : {ev.privateNotes}
                      </div>
                    )}
                    {ev.status !== 'published' && (permissions.canManageEmployees || permissions.canApproveLeaves) && (
                      <button
                        type="button"
                        onClick={async () => {
                          await studyHrApi.updateEvaluation(tenantId, ev.id, { status: 'published' });
                          onToast('Évaluation publiée au salarié (notes privées maintenues secrètes).', 'success');
                          await onRefresh();
                        }}
                        className="px-2.5 py-1 rounded-md bg-[#27C58A]/15 border border-[#27C58A]/40 text-[#27C58A] text-[11px] font-medium cursor-pointer"
                      >
                        Publier au salarié
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        <HrModal open={modalKind === 'goal'} onClose={() => setModalKind(null)} title="Définir un objectif">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              try {
                await studyHrApi.createGoal(tenantId, goalForm);
                setModalKind(null);
                setGoalForm({ ...goalForm, title: '', indicator: '', targetValue: '' });
                onToast('Objectif créé.', 'success');
                await onRefresh();
              } finally { setBusy(false); }
            }}
            className="space-y-3"
          >
            <Field label="Salarié" required>
              <select required value={goalForm.employeeId} onChange={(e) => setGoalForm({ ...goalForm, employeeId: e.target.value })} className={hrInputClass}>
                {workspace.employees.map((em) => <option key={em.id} value={em.id}>{em.firstName} {em.lastName}</option>)}
              </select>
            </Field>
            <Field label="Intitulé de l'objectif" required><input required value={goalForm.title} onChange={(e) => setGoalForm({ ...goalForm, title: e.target.value })} className={hrInputClass} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Cycle"><input value={goalForm.cycleName} onChange={(e) => setGoalForm({ ...goalForm, cycleName: e.target.value })} className={hrInputClass} /></Field>
              <Field label="Pondération (%)"><input type="number" value={goalForm.weightPercent} onChange={(e) => setGoalForm({ ...goalForm, weightPercent: Number(e.target.value) })} className={hrInputClass} /></Field>
            </div>
            <Field label="Échéance"><input type="date" value={goalForm.dueDate} onChange={(e) => setGoalForm({ ...goalForm, dueDate: e.target.value })} className={hrInputClass} /></Field>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setModalKind(null)} className={hrBtnSecondary}>Annuler</button>
              <button type="submit" disabled={busy} className={hrBtnPrimary}>Enregistrer</button>
            </div>
          </form>
        </HrModal>

        <HrModal open={modalKind === 'evaluation'} onClose={() => setModalKind(null)} title="Créer une évaluation">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              try {
                await studyHrApi.createEvaluation(tenantId, evalForm);
                setModalKind(null);
                onToast('Évaluation enregistrée.', 'success');
                await onRefresh();
              } finally { setBusy(false); }
            }}
            className="space-y-3"
          >
            <Field label="Salarié" required>
              <select required value={evalForm.employeeId} onChange={(e) => setEvalForm({ ...evalForm, employeeId: e.target.value })} className={hrInputClass}>
                {workspace.employees.map((em) => <option key={em.id} value={em.id}>{em.firstName} {em.lastName}</option>)}
              </select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Cycle"><input value={evalForm.cycleName} onChange={(e) => setEvalForm({ ...evalForm, cycleName: e.target.value })} className={hrInputClass} /></Field>
              <Field label="Appréciation (1 à 5)"><input type="number" min={1} max={5} step={0.5} value={evalForm.rating} onChange={(e) => setEvalForm({ ...evalForm, rating: Number(e.target.value) })} className={hrInputClass} /></Field>
            </div>
            <Field label="Synthèse manager (visible après publication)"><textarea rows={2} value={evalForm.managerSummary} onChange={(e) => setEvalForm({ ...evalForm, managerSummary: e.target.value })} className={hrTextareaClass} /></Field>
            <Field label="Notes privées calibrage (jamais visibles par le salarié)"><textarea rows={2} value={evalForm.privateNotes} onChange={(e) => setEvalForm({ ...evalForm, privateNotes: e.target.value })} className={hrTextareaClass} /></Field>
            <Field label="Plan de progrès"><input value={evalForm.progressPlan} onChange={(e) => setEvalForm({ ...evalForm, progressPlan: e.target.value })} className={hrInputClass} /></Field>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setModalKind(null)} className={hrBtnSecondary}>Annuler</button>
              <button type="submit" disabled={busy} className={hrBtnPrimary}>Enregistrer</button>
            </div>
          </form>
        </HrModal>
      </div>
    );
  }

  // ==================== 3. COMPÉTENCES, FORMATIONS & CERTIFICATIONS ====================
  if (section === 'skills_training') {
    const items = workspace.skillsTrainings.filter((x) => x.kind === skillTab);
    return (
      <div className="space-y-5">
        <SectionHeader
          breadcrumb="Talents / Compétences & Formations"
          title="Compétences, Plan de formation & Certifications"
          subtitle="Catalogue, suivi budgétaire, formations obligatoires et alertes d'expiration des certifications."
          actions={
            permissions.canManageTraining && (
              <button
                type="button"
                onClick={() => {
                  setSkForm({ ...skForm, kind: skillTab });
                  setModalKind('skill_training');
                }}
                className={hrBtnPrimary}
              >
                <Plus className="w-4 h-4" />
                <span>Ajouter</span>
              </button>
            )
          }
        />

        <div className="flex flex-wrap gap-2">
          {[
            { id: 'training', label: 'Formations' },
            { id: 'certification', label: 'Certifications' },
            { id: 'skill', label: 'Référentiel Compétences' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSkillTab(t.id as any)}
              className={`px-3.5 py-2 rounded-lg text-xs font-medium cursor-pointer ${
                skillTab === t.id ? 'bg-[#435BFF] text-white' : 'bg-[#090E22] border border-[#293451] text-[#A3AEC7]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {items.length === 0 ? (
          <EmptyState icon={<GraduationCap className="w-6 h-6" />} title="Aucun élément dans cette catégorie" description="Ajoutez vos sessions de formation, habilitations ou compétences métier." />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {items.map((it) => {
              const emp = it.employeeId ? empMap.get(it.employeeId) : null;
              return (
                <div key={it.id} className="rounded-xl bg-[#090E22] border border-[#293451] p-4 space-y-2 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-semibold text-sm text-[#F4F6FF]">{it.title}</div>
                    {it.mandatory && <StatusBadge label="Obligatoire" tone="warning" />}
                  </div>
                  <div className="text-[#A3AEC7]">{it.category} {it.provider ? `· ${it.provider}` : ''}</div>
                  <div className="text-[11px] text-[#6E7CA0]">
                    {emp ? `${emp.firstName} ${emp.lastName}` : 'Catalogue entreprise'} · {it.durationHours}h · {it.levelOrStatus}
                  </div>
                  {it.expiresDate && <div className="text-[11px] text-[#F3B64B]">Expiration : {formatDateFr(it.expiresDate)}</div>}
                  {it.cost !== null && <div className="text-[11px] text-[#8DA0FF]">Coût : {formatMoney(it.cost, it.currency)}</div>}
                </div>
              );
            })}
          </div>
        )}

        <HrModal open={modalKind === 'skill_training'} onClose={() => setModalKind(null)} title="Ajouter formation / certification / compétence">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              try {
                await studyHrApi.createSkillTraining(tenantId, skForm);
                setModalKind(null);
                setSkForm({ ...skForm, title: '', provider: '' });
                onToast('Élément enregistré.', 'success');
                await onRefresh();
              } finally { setBusy(false); }
            }}
            className="space-y-3"
          >
            <Field label="Intitulé" required><input required value={skForm.title} onChange={(e) => setSkForm({ ...skForm, title: e.target.value })} className={hrInputClass} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Salarié (optionnel)">
                <select value={skForm.employeeId} onChange={(e) => setSkForm({ ...skForm, employeeId: e.target.value })} className={hrInputClass}>
                  <option value="">Catalogue général</option>
                  {workspace.employees.map((em) => <option key={em.id} value={em.id}>{em.firstName} {em.lastName}</option>)}
                </select>
              </Field>
              <Field label="Organisme / Catégorie"><input value={skForm.provider} onChange={(e) => setSkForm({ ...skForm, provider: e.target.value })} className={hrInputClass} /></Field>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Durée (h)"><input type="number" value={skForm.durationHours} onChange={(e) => setSkForm({ ...skForm, durationHours: Number(e.target.value) })} className={hrInputClass} /></Field>
              <Field label="Coût"><input type="number" value={skForm.cost} onChange={(e) => setSkForm({ ...skForm, cost: e.target.value })} className={hrInputClass} /></Field>
              <Field label="Expiration"><input type="date" value={skForm.expiresDate} onChange={(e) => setSkForm({ ...skForm, expiresDate: e.target.value })} className={hrInputClass} /></Field>
            </div>
            <label className="flex items-center gap-2 text-xs text-[#A3AEC7]"><input type="checkbox" checked={skForm.mandatory} onChange={(e) => setSkForm({ ...skForm, mandatory: e.target.checked })} /><span>Formation / Habilitation réglementaire obligatoire</span></label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setModalKind(null)} className={hrBtnSecondary}>Annuler</button>
              <button type="submit" disabled={busy} className={hrBtnPrimary}>Enregistrer</button>
            </div>
          </form>
        </HrModal>
      </div>
    );
  }

  // ==================== 4. RÉMUNÉRATION & PRÉPARATION DE PAIE ====================
  if (!permissions.canViewPayroll) {
    return (
      <EmptyState
        icon={<Shield className="w-6 h-6 text-[#F16B78]" />}
        title="Accès restreint — Salaires & Paie"
        description="Seuls le propriétaire, l'administrateur, la direction générale et le responsable paie peuvent consulter ce module."
      />
    );
  }

  const periodRows = workspace.payrollVariables.filter((p) => p.periodMonth === payPeriod);
  const isLocked = periodRows.some((p) => p.status === 'locked');
  const totalNet = periodRows.reduce((s, r) => s + r.netEstimate, 0);
  const zeroSalaryWarnings = periodRows.filter((r) => r.baseSalary <= 0).length;

  const handleExportPayroll = async (format: 'XLSX' | 'CSV') => {
    const data = periodRows.map((r) => {
      const emp = empMap.get(r.employeeId);
      return {
        Période: r.periodMonth,
        Matricule: emp?.matricule || '',
        Employé: emp ? `${emp.firstName} ${emp.lastName}` : '',
        SalaireBase: r.baseSalary,
        Primes: r.bonusAmount,
        Indemnités: r.allowanceAmount,
        HeuresSup: r.overtimeAmount,
        Retenues: r.deductionAmount,
        NetAPayer: r.netEstimate,
        Devise: r.currency,
        Statut: r.status,
      };
    });
    const ws = XLSX.utils.json_to_sheet(sanitizeSpreadsheetRows(data));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, `Paie_${payPeriod}`);
    XLSX.writeFile(wb, `EntreprisePro_Paie_${payPeriod}.${format.toLowerCase()}`);
    await studyHrApi.logExportAudit(tenantId, { reportType: `payroll_${payPeriod}`, format, classification: 'payroll', rowCount: data.length }).catch(() => {});
    onToast(`Export paie (${format}) téléchargé.`, 'success');
  };

  const handleNotifySalariesReady = async () => {
    setBusy(true);
    try {
      const res = await studyHrApi.createAnnouncement(tenantId, {
        kind: 'salary',
        targetScope: 'all',
        title: `Salaires prêts — Période ${payPeriod}`,
        message: `Les salaires de la période ${payPeriod} sont désormais prêts et disponibles. Vous pouvez consulter votre espace personnel ou vous rapprocher de la direction pour toute question.`,
      });
      onToast(`Notification « Salaires prêts » envoyée à ${res.notifiedCount} membre(s).`, 'success');
      await onRefresh();
    } catch (err: any) {
      onToast(err?.message || 'Envoi impossible.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        breadcrumb="Suivi quotidien / Salaires & Paie"
        title="Salaires & Préparation de paie"
        subtitle="Suivez combien vous devez payer à chaque employé ou stagiaire, verrouillez la période, exportez vos tableaux et prévenez tout le personnel dès que les salaires sont prêts."
        actions={
          <>
            <input
              type="month"
              value={payPeriod}
              onChange={(e) => setPayPeriod(e.target.value)}
              className="h-9 px-3 rounded-lg bg-[#090E22] border border-[#293451] text-xs text-[#F4F6FF]"
            />
            {permissions.canManagePayroll && !isLocked && (
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const res = await studyHrApi.upsertPayroll(tenantId, { mode: 'generate', periodMonth: payPeriod });
                    onToast(`Feuille ${payPeriod} préparée (${res.generated} membre(s)).`, 'success');
                    await onRefresh();
                  } catch (err: any) { onToast(err?.message || 'Erreur.', 'error'); }
                  finally { setBusy(false); }
                }}
                className={hrBtnSecondary}
              >
                <Wallet className="w-4 h-4" />
                <span>Générer la période</span>
              </button>
            )}
            {permissions.canManagePayroll && periodRows.length > 0 && !isLocked && (
              <button
                type="button"
                onClick={async () => {
                  await studyHrApi.upsertPayroll(tenantId, { mode: 'lock', periodMonth: payPeriod });
                  onToast(`Période ${payPeriod} validée et verrouillée.`, 'success');
                  await onRefresh();
                }}
                className={hrBtnPrimary}
              >
                <Lock className="w-4 h-4" />
                <span>Verrouiller période</span>
              </button>
            )}
            {permissions.canManageEmployees && (
              <button
                type="button"
                disabled={busy}
                onClick={handleNotifySalariesReady}
                className="h-9 px-3 rounded-lg bg-[#27C58A]/15 hover:bg-[#27C58A]/25 border border-[#27C58A]/45 text-[#27C58A] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Megaphone className="w-4 h-4" />
                <span>Notifier salaires prêts</span>
              </button>
            )}
            {periodRows.length > 0 && (
              <>
                <button type="button" onClick={() => handleExportPayroll('XLSX')} className={hrBtnSecondary}>
                  <FileSpreadsheet className="w-4 h-4 text-[#27C58A]" />
                  <span>Excel</span>
                </button>
                <button type="button" onClick={() => handleExportPayroll('CSV')} className={hrBtnSecondary}>
                  <Download className="w-4 h-4 text-[#8DA0FF]" />
                  <span>CSV</span>
                </button>
              </>
            )}
          </>
        }
      />

      {/* Avertissement conformité multi-pays §15 */}
      <div className="rounded-xl bg-[#10172D] border border-[#293451] p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2 text-[#A3AEC7]">
          <AlertTriangle className="w-4 h-4 text-[#F3B64B] shrink-0" />
          <span>
            Module de <strong className="text-[#F4F6FF]">préparation de paie</strong> ({organization.country} · {organization.currency}). Aucun taux légal/fiscal n'est codé en dur — exportez les variables verrouillées vers votre moteur de paie conforme.
          </span>
        </div>
        <div className="flex items-center gap-2">
          {isLocked ? <StatusBadge label="Période verrouillée" tone="success" /> : <StatusBadge label="Brouillon modifiable" tone="warning" />}
          <span className="font-semibold text-[#F4F6FF] tabular-nums">Total : {formatMoney(totalNet, organization.currency)}</span>
        </div>
      </div>

      {zeroSalaryWarnings > 0 && (
        <div className="rounded-lg bg-[#F3B64B]/10 border border-[#F3B64B]/35 px-4 py-2.5 text-xs text-[#F3B64B] flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>Contrôle d'anomalie : {zeroSalaryWarnings} ligne(s) ont un salaire de base à 0 {organization.currency}. Vérifiez avant verrouillage.</span>
        </div>
      )}

      <div className="rounded-xl bg-[#090E22] border border-[#293451] overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-[#10172D] border-b border-[#293451] text-[#A3AEC7] uppercase text-[11px]">
            <tr>
              <th className="px-4 py-3">Salarié</th>
              <th className="px-4 py-3 text-right">Salaire base</th>
              <th className="px-4 py-3 text-right">Primes</th>
              <th className="px-4 py-3 text-right">Indemnités</th>
              <th className="px-4 py-3 text-right">Heures sup.</th>
              <th className="px-4 py-3 text-right">Retenues</th>
              <th className="px-4 py-3 text-right">Total préparé</th>
              <th className="px-4 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#293451]/70">
            {periodRows.length === 0 ? (
              <tr><td colSpan={8} className="px-4 py-8 text-center text-[#6E7CA0]">Cliquez sur « Générer la période » pour initialiser les variables de {payPeriod}.</td></tr>
            ) : (
              periodRows.map((r) => {
                const emp = empMap.get(r.employeeId);
                return (
                  <tr key={r.id} className="hover:bg-[#10172D]/60">
                    <td className="px-4 py-3 font-semibold text-[#F4F6FF]">{emp ? `${emp.firstName} ${emp.lastName}` : '—'}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-[#A3AEC7]">{formatMoney(r.baseSalary, r.currency)}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-[#27C58A]">{formatMoney(r.bonusAmount, r.currency)}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-[#A3AEC7]">{formatMoney(r.allowanceAmount, r.currency)}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-[#8DA0FF]">{formatMoney(r.overtimeAmount, r.currency)}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-[#F16B78]">{formatMoney(r.deductionAmount, r.currency)}</td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-[#F4F6FF]">{formatMoney(r.netEstimate, r.currency)}</td>
                    <td className="px-4 py-3 text-right">
                      {permissions.canManagePayroll && r.status !== 'locked' ? (
                        <button type="button" onClick={() => setPayEditRow({ ...r })} className="px-2.5 py-1 rounded-md bg-[#151E38] border border-[#293451] text-[#8DA0FF] hover:text-white cursor-pointer">
                          Éditer
                        </button>
                      ) : (
                        <CheckCircle2 className="w-4 h-4 text-[#27C58A] inline" />
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <HrModal open={Boolean(payEditRow)} onClose={() => setPayEditRow(null)} title="Modifier les variables de paie" subtitle={`Période ${payPeriod}`}>
        {payEditRow && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              try {
                await studyHrApi.upsertPayroll(tenantId, payEditRow);
                setPayEditRow(null);
                onToast('Variables enregistrées.', 'success');
                await onRefresh();
              } catch (err: any) { onToast(err?.message || 'Erreur.', 'error'); }
              finally { setBusy(false); }
            }}
            className="space-y-3"
          >
            <div className="grid grid-cols-2 gap-3">
              <Field label="Salaire de base"><input type="number" value={payEditRow.baseSalary} onChange={(e) => setPayEditRow({ ...payEditRow, baseSalary: Number(e.target.value) })} className={hrInputClass} /></Field>
              <Field label="Primes"><input type="number" value={payEditRow.bonusAmount} onChange={(e) => setPayEditRow({ ...payEditRow, bonusAmount: Number(e.target.value) })} className={hrInputClass} /></Field>
              <Field label="Indemnités / Avantages"><input type="number" value={payEditRow.allowanceAmount} onChange={(e) => setPayEditRow({ ...payEditRow, allowanceAmount: Number(e.target.value) })} className={hrInputClass} /></Field>
              <Field label="Heures supplémentaires"><input type="number" value={payEditRow.overtimeAmount} onChange={(e) => setPayEditRow({ ...payEditRow, overtimeAmount: Number(e.target.value) })} className={hrInputClass} /></Field>
            </div>
            <Field label="Retenues"><input type="number" value={payEditRow.deductionAmount} onChange={(e) => setPayEditRow({ ...payEditRow, deductionAmount: Number(e.target.value) })} className={hrInputClass} /></Field>
            <Field label="Notes"><input value={payEditRow.notes || ''} onChange={(e) => setPayEditRow({ ...payEditRow, notes: e.target.value })} className={hrInputClass} /></Field>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setPayEditRow(null)} className={hrBtnSecondary}>Annuler</button>
              <button type="submit" disabled={busy} className={hrBtnPrimary}>Enregistrer</button>
            </div>
          </form>
        )}
      </HrModal>
    </div>
  );
};
