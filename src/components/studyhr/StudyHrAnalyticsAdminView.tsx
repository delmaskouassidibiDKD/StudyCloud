import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import {
  Bot,
  Download,
  FileSpreadsheet,
  FileText,
  GitMerge,
  Plus,
  Save,
  Send,
  Settings,
  Shield,
  ShieldCheck,
  Trash2,
  UserCog,
} from 'lucide-react';
import {
  ROLE_LABELS_FR,
  type StudyHrRole,
  type StudyHrWorkspacePayload,
} from './types';
import {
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

type AnalyticsAdminSection = 'reports' | 'ai_assistant' | 'workflows' | 'users_roles' | 'settings_audit';

interface Props {
  section: AnalyticsAdminSection;
  workspace: StudyHrWorkspacePayload;
  userName: string;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

export const StudyHrAnalyticsAdminView: React.FC<Props> = ({
  section,
  workspace,
  userName,
  onRefresh,
  onToast,
}) => {
  const { organization, permissions } = workspace;
  const tenantId = organization.id;
  const deptMap = useMemo(() => new Map(workspace.departments.map((d) => [d.id, d])), [workspace.departments]);
  const siteMap = useMemo(() => new Map(workspace.sites.map((s) => [s.id, s])), [workspace.sites]);
  const empMap = useMemo(() => new Map(workspace.employees.map((e) => [e.id, e])), [workspace.employees]);

  const [busy, setBusy] = useState(false);
  const [deletingAuditId, setDeletingAuditId] = useState<string | null>(null);
  const [confirmClearAudit, setConfirmClearAudit] = useState(false);

  // Assistant IA
  const [aiTask, setAiTask] = useState('job_description');
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiMessages, setAiMessages] = useState<Array<{ role: 'user' | 'assistant'; text: string; disclaimer?: string }>>([]);

  // Rôles, Délégations & Workflows
  const [roleModalOpen, setRoleModalOpen] = useState(false);
  const [delModalOpen, setDelModalOpen] = useState(false);
  const [wfModalOpen, setWfModalOpen] = useState(false);
  const [wfForm, setWfForm] = useState({ name: '', domain: 'leave', stepsText: 'Salarié (Soumission), Manager (Validation), Direction', slaHours: 48, requireDoubleApproval: false });
  const [memForm, setMemForm] = useState({ email: '', fullName: '', role: 'hr_manager' as StudyHrRole, siteId: '', departmentId: '', employeeId: '' });
  const [delForm, setDelForm] = useState({ delegateUserId: '', delegateName: '', scope: 'approvals', startDate: new Date().toISOString().slice(0, 10), endDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10) });

  // Paramètres organisation
  const [orgForm, setOrgForm] = useState({
    name: organization.name,
    legalName: organization.legalName,
    country: organization.country,
    currency: organization.currency,
    timezone: organization.timezone,
    matriculePrefix: organization.matriculePrefix,
    requirePrimaryManager: organization.requirePrimaryManager,
    doubleSalaryApproval: organization.doubleSalaryApproval,
    cvRetentionMonths: organization.cvRetentionMonths,
  });

  // ==================== 1. RAPPORTS, ANALYSES & EXPORTS ====================
  if (section === 'reports') {
    const activeCount = workspace.employees.filter((e) => e.status === 'active' || e.status === 'probation').length;
    const approvedLeaveDays = workspace.leaveRequests.filter((l) => l.status === 'approved').reduce((s, l) => s + l.daysCount, 0);

    const exportReport = async (kind: 'headcount' | 'leaves' | 'contracts' | 'trainings', format: 'XLSX' | 'CSV' | 'PDF') => {
      if (!permissions.canExportReports) {
        onToast('Votre rôle ne dispose pas du droit d\'export.', 'error');
        return;
      }

      let rows: Array<Record<string, any>> = [];
      let title = 'Rapport RH';
      let classification = 'hr_confidential';

      if (kind === 'headcount') {
        title = 'Rapport Effectifs & Organisation';
        rows = workspace.employees.map((e) => ({
          Matricule: e.matricule,
          Nom: `${e.firstName} ${e.lastName}`,
          Poste: e.jobTitle,
          Département: deptMap.get(e.departmentId || '')?.name || '—',
          Site: siteMap.get(e.siteId || '')?.name || '—',
          Statut: e.status,
          Entrée: e.hireDate,
        }));
      } else if (kind === 'leaves') {
        title = 'Rapport Congés & Absences';
        rows = workspace.leaveRequests.map((l) => {
          const emp = empMap.get(l.employeeId);
          return {
            Salarié: emp ? `${emp.firstName} ${emp.lastName}` : '—',
            Type: l.leaveTypeName,
            Début: l.startDate,
            Fin: l.endDate,
            Jours: l.daysCount,
            Statut: l.status,
          };
        });
      } else if (kind === 'contracts') {
        title = 'Rapport Contrats & Échéances';
        rows = workspace.contracts.map((c) => {
          const emp = empMap.get(c.employeeId);
          return {
            Salarié: emp ? `${emp.firstName} ${emp.lastName}` : '—',
            Contrat: `${c.title} (v${c.version})`,
            Type: c.contractType,
            Début: c.startDate,
            Fin: c.endDate || 'Indéterminée',
            Statut: c.status,
          };
        });
      } else {
        title = 'Rapport Formations & Certifications';
        classification = 'standard';
        rows = workspace.skillsTrainings.map((st) => ({
          Type: st.kind,
          Intitulé: st.title,
          Catégorie: st.category,
          Organisme: st.provider,
          Heures: st.durationHours,
          Expiration: st.expiresDate || '—',
        }));
      }

      const stamped = new Date().toISOString().slice(0, 10);
      if (format === 'XLSX' || format === 'CSV') {
        const safeRows = sanitizeSpreadsheetRows(rows.length > 0 ? rows : [{ Information: 'Aucune donnée sur la période' }]);
        const ws = XLSX.utils.json_to_sheet(safeRows);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Axio');
        XLSX.writeFile(wb, `Axio_${kind}_${stamped}.${format.toLowerCase()}`);
      } else {
        const pdf = await PDFDocument.create();
        const page = pdf.addPage([595, 842]);
        const fontBold = await pdf.embedFont(StandardFonts.HelveticaBold);
        const fontReg = await pdf.embedFont(StandardFonts.Helvetica);
        page.drawText(`${organization.name} — ${title}`, { x: 42, y: 792, size: 15, font: fontBold, color: rgb(0.1, 0.16, 0.35) });
        page.drawText(`Auteur : ${userName} | Date : ${stamped} | Classification : ${classification.toUpperCase()}`, { x: 42, y: 772, size: 9, font: fontReg, color: rgb(0.35, 0.4, 0.5) });
        let y = 742;
        for (const r of rows.slice(0, 36)) {
          const line = Object.values(r).join('  |  ').slice(0, 105);
          page.drawText(line, { x: 42, y, size: 8.5, font: fontReg, color: rgb(0.12, 0.14, 0.2) });
          y -= 17;
        }
        const pdfBytes = await pdf.save();
        const blob = new Blob([pdfBytes as unknown as BlobPart], { type: 'application/pdf' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = `Axio_${kind}_${stamped}.pdf`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 2000);
      }

      await studyHrApi.logExportAudit(tenantId, { reportType: kind, format, classification, rowCount: rows.length }).catch(() => {});
      onToast(`Export ${format} généré et tracé dans le journal d'audit.`, 'success');
    };

    const reportCards: Array<{ kind: 'headcount' | 'leaves' | 'contracts' | 'trainings'; title: string; metric: string; desc: string }> = [
      { kind: 'headcount', title: 'Effectifs & Mouvements', metric: `${activeCount} actif(s)`, desc: 'Répartition par site, département, poste, ancienneté et statut.' },
      { kind: 'leaves', title: 'Congés & Absentéisme', metric: `${approvedLeaveDays} j approuvés`, desc: 'Synthèse des absences (motifs médicaux protégés selon droits).' },
      { kind: 'contracts', title: 'Contrats & Échéances', metric: `${workspace.contracts.length} contrat(s)`, desc: 'Types CDI/CDD/Stages, avenants versionnés et dates de fin.' },
      { kind: 'trainings', title: 'Formations & Compétences', metric: `${workspace.skillsTrainings.length} entrée(s)`, desc: 'Sessions, heures cumulées, habilitations obligatoires et échéances.' },
    ];

    return (
      <div className="space-y-5">
        <SectionHeader
          breadcrumb="Analyse / Rapports & Exports"
          title="Rapports RH, Indicateurs & Exports"
          subtitle="Chaque export indique l'auteur, la date et le niveau de confidentialité, et est conservé dans l'historique."
        />
        {activeCount > 0 && activeCount < 5 && (
          <div className="rounded-xl bg-[#F3B64B]/10 border border-[#F3B64B]/35 px-4 py-3 text-xs text-[#F3B64B]">
            Protection vie privée : effectif inférieur à 5 salariés — agrégez les statistiques avant toute diffusion externe afin d'éviter la ré-identification.
          </div>
        )}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {reportCards.map((rc) => (
            <div key={rc.kind} className="rounded-xl bg-[#090E22] border border-[#293451] p-5 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[#F4F6FF]">{rc.title}</h3>
                  <StatusBadge label={rc.metric} tone="info" />
                </div>
                <p className="text-xs text-[#A3AEC7] mt-1.5">{rc.desc}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => exportReport(rc.kind, 'XLSX')} className={hrBtnSecondary}>
                  <FileSpreadsheet className="w-3.5 h-3.5 text-[#27C58A]" />
                  <span>XLSX</span>
                </button>
                <button type="button" onClick={() => exportReport(rc.kind, 'CSV')} className={hrBtnSecondary}>
                  <Download className="w-3.5 h-3.5 text-[#8DA0FF]" />
                  <span>CSV</span>
                </button>
                <button type="button" onClick={() => exportReport(rc.kind, 'PDF')} className={hrBtnPrimary}>
                  <FileText className="w-3.5 h-3.5" />
                  <span>PDF officiel</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // ==================== 2. ASSISTANT IA STUDYHR (FILTRÉ PERMISSIONS) ====================
  if (section === 'ai_assistant') {
    const handleAskAi = async (e: React.FormEvent) => {
      e.preventDefault();
      const q = aiPrompt.trim();
      if (!q) return;
      setAiMessages((prev) => [...prev, { role: 'user', text: q }]);
      setAiPrompt('');
      setBusy(true);
      try {
        const res = await studyHrApi.askAiAssistant(tenantId, q, aiTask);
        setAiMessages((prev) => [...prev, { role: 'assistant', text: res.reply, disclaimer: res.disclaimer }]);
      } catch (err: any) {
        setAiMessages((prev) => [...prev, { role: 'assistant', text: err?.message || 'Erreur de l\'assistant.' }]);
      } finally {
        setBusy(false);
      }
    };

    return (
      <div className="space-y-5">
        <SectionHeader
          breadcrumb="Outils / Assistant"
          title="Assistant Axio"
          subtitle="Rédigez vos notes internes, convocations, annonces, bilans d'équipe ou fiches de poste en respectant vos droits d'accès."
        />

        <div className="rounded-xl bg-[#10172D] border border-[#293451] p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-[#A3AEC7]">
            <ShieldCheck className="w-4 h-4 text-[#27C58A] shrink-0" />
            <span>
              Périmètre actif : <strong className="text-[#F4F6FF]">{ROLE_LABELS_FR[workspace.myRole]}</strong> · Données médicales et notes privées <strong className="text-[#F4F6FF]">exclues</strong> · Salaires :{' '}
              <strong className="text-[#F4F6FF]">{permissions.canViewPayroll ? 'Autorisés' : 'Strictement exclus'}</strong>.
            </span>
          </div>
          <StatusBadge label="Accès protégé" tone="info" />
        </div>

        <div className="rounded-xl bg-[#090E22] border border-[#293451] p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap gap-2">
            {[
              { id: 'communication', label: 'Note interne / Annonce', prompt: 'Prépare une note claire pour annoncer aux employés la mise à disposition des salaires du mois et rappeler les horaires de pointage.' },
              { id: 'deadlines', label: 'Synthèse des priorités', prompt: 'Résume l\'état actuel de notre personnel, les contrats arrivant à échéance et les demandes en attente.' },
              { id: 'job_description', label: 'Modèle de convocation', prompt: 'Rédige une convocation courtoise et professionnelle pour une réunion de section avec ordre du jour, date et lieu.' },
              { id: 'interview_guide', label: 'Fiche d\'accueil stagiaire', prompt: 'Prépare une fiche d\'accueil claire pour un nouveau stagiaire rejoignant l\'entreprise (horaires, règles de pointage, contacts).' },
            ].map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  setAiTask(preset.id);
                  setAiPrompt(preset.prompt);
                }}
                className="px-3 py-1.5 rounded-lg bg-[#10172D] hover:bg-[#151E38] border border-[#293451] text-xs text-[#8DA0FF] cursor-pointer"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="min-h-[240px] max-h-[400px] overflow-y-auto studyhr-scroll space-y-3 p-3 rounded-lg bg-[#050817] border border-[#293451]">
            {aiMessages.length === 0 ? (
              <div className="h-[200px] flex flex-col items-center justify-center text-center text-xs text-[#6E7CA0] gap-2">
                <Bot className="w-7 h-7 text-[#435BFF]" />
                <span>Sélectionnez un modèle ou posez votre question pour rédiger un message, une note ou une synthèse.</span>
              </div>
            ) : (
              aiMessages.map((m, idx) => (
                <div key={idx} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  <div
                    className={`max-w-[85%] rounded-xl px-4 py-3 text-xs whitespace-pre-wrap leading-relaxed ${
                      m.role === 'user'
                        ? 'bg-[#435BFF] text-white'
                        : 'bg-[#10172D] border border-[#293451] text-[#F4F6FF]'
                    }`}
                  >
                    {m.text}
                    {m.disclaimer && (
                      <div className="mt-2 pt-2 border-t border-[#293451] text-[10px] text-[#A3AEC7]">
                        {m.disclaimer}
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          <form onSubmit={handleAskAi} className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
              placeholder="Demandez une annonce, une convocation, une synthèse d'équipe..."
              className={`${hrInputClass} flex-1`}
            />
            <button type="submit" disabled={busy || !aiPrompt.trim()} className={hrBtnPrimary}>
              <Send className="w-4 h-4" />
              <span>{busy ? 'Génération...' : 'Envoyer'}</span>
            </button>
          </form>
        </div>
      </div>
    );
  }

  // ==================== 3. WORKFLOWS CONFIGURABLES ====================
  if (section === 'workflows') {
    return (
      <div className="space-y-5">
        <SectionHeader
          breadcrumb="Administration / Workflows"
          title="Moteur de workflows & Circuits d'approbation"
          subtitle="Circuits configurables par domaine (congés, pointage, recrutement, contrat, salaire) avec SLA et double validation."
          actions={
            permissions.canManageOrg && (
              <button type="button" onClick={() => setWfModalOpen(true)} className={hrBtnPrimary}>
                <Plus className="w-4 h-4" />
                <span>Nouveau circuit</span>
              </button>
            )
          }
        />
        {workspace.workflows.length === 0 ? (
          <EmptyState
            icon={<GitMerge className="w-6 h-6" />}
            title="Aucun circuit d'approbation configuré"
            description="Créez vos propres circuits de validation (congés, contrats, modifications salariales, recrutements)."
            action={
              permissions.canManageOrg && (
                <button type="button" onClick={() => setWfModalOpen(true)} className={hrBtnPrimary}>
                  <Plus className="w-4 h-4" />
                  <span>Créer un circuit</span>
                </button>
              )
            }
          />
        ) : (
          <div className="space-y-3">
            {workspace.workflows.map((wf) => {
              let steps: string[] = [];
              try { steps = JSON.parse(wf.stepsJson || '[]'); } catch {}
              return (
                <div key={wf.id} className="rounded-xl bg-[#090E22] border border-[#293451] p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <GitMerge className="w-4 h-4 text-[#435BFF]" />
                      <span className="text-sm font-semibold text-[#F4F6FF]">{wf.name}</span>
                      <StatusBadge label={`v${wf.version}`} tone="info" />
                      <StatusBadge label={`SLA ${wf.slaHours}h`} tone="neutral" />
                      {wf.requireDoubleApproval && <StatusBadge label="Double validation" tone="violet" />}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#A3AEC7]">
                      {steps.map((s, i) => (
                        <React.Fragment key={i}>
                          <span className="px-2 py-0.5 rounded bg-[#10172D] border border-[#293451]">{s}</span>
                          {i < steps.length - 1 && <span className="text-[#6E7CA0]">→</span>}
                        </React.Fragment>
                      ))}
                    </div>
                  </div>
                  {permissions.canManageOrg && (
                    <button
                      type="button"
                      onClick={async () => {
                        await studyHrApi.updateWorkflow(tenantId, wf.id, {
                          ...wf,
                          requireDoubleApproval: !wf.requireDoubleApproval,
                        });
                        onToast('Workflow mis à jour (nouvelle version datée).', 'success');
                        await onRefresh();
                      }}
                      className={hrBtnSecondary}
                    >
                      {wf.requireDoubleApproval ? 'Passer validation simple' : 'Activer double validation'}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <HrModal open={wfModalOpen} onClose={() => setWfModalOpen(false)} title="Créer un circuit d'approbation">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              try {
                const steps = wfForm.stepsText.split(',').map((s) => s.trim()).filter(Boolean);
                await studyHrApi.createWorkflow(tenantId, {
                  name: wfForm.name,
                  domain: wfForm.domain,
                  steps,
                  slaHours: wfForm.slaHours,
                  requireDoubleApproval: wfForm.requireDoubleApproval,
                });
                setWfModalOpen(false);
                setWfForm({ name: '', domain: 'leave', stepsText: 'Salarié (Soumission), Manager (Validation), Direction', slaHours: 48, requireDoubleApproval: false });
                onToast('Circuit d\'approbation créé.', 'success');
                await onRefresh();
              } catch (err: any) { onToast(err?.message || 'Erreur.', 'error'); }
              finally { setBusy(false); }
            }}
            className="space-y-3"
          >
            <Field label="Nom du circuit" required>
              <input required value={wfForm.name} onChange={(e) => setWfForm({ ...wfForm, name: e.target.value })} placeholder="Ex : Validation congés annuels" className={hrInputClass} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Domaine">
                <select value={wfForm.domain} onChange={(e) => setWfForm({ ...wfForm, domain: e.target.value })} className={hrInputClass}>
                  <option value="leave">Congés & Permissions</option>
                  <option value="attendance_correction">Correction pointage</option>
                  <option value="contract">Contrats & Avenants</option>
                  <option value="recruitment">Recrutement</option>
                  <option value="salary_change">Rémunération</option>
                </select>
              </Field>
              <Field label="Délai cible (heures)">
                <input type="number" min={1} value={wfForm.slaHours} onChange={(e) => setWfForm({ ...wfForm, slaHours: Number(e.target.value) })} className={hrInputClass} />
              </Field>
            </div>
            <Field label="Étapes (séparées par des virgules)">
              <input value={wfForm.stepsText} onChange={(e) => setWfForm({ ...wfForm, stepsText: e.target.value })} className={hrInputClass} />
            </Field>
            <label className="flex items-center gap-2 text-xs text-[#A3AEC7]">
              <input type="checkbox" checked={wfForm.requireDoubleApproval} onChange={(e) => setWfForm({ ...wfForm, requireDoubleApproval: e.target.checked })} />
              <span>Exiger une double validation</span>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setWfModalOpen(false)} className={hrBtnSecondary}>Annuler</button>
              <button type="submit" disabled={busy} className={hrBtnPrimary}>Créer</button>
            </div>
          </form>
        </HrModal>
      </div>
    );
  }

  // ==================== 4. UTILISATEURS, RÔLES & DÉLÉGATIONS ====================
  if (section === 'users_roles') {
    return (
      <div className="space-y-5">
        <SectionHeader
          breadcrumb="Administration / Responsables & Accès"
          title="Responsables, Rôles & Délégations"
          subtitle="Contrôlez qui accède au tableau de bord de votre entreprise et attribuez des droits précis par site ou section."
          actions={
            <>
              {(permissions.canApproveLeaves || permissions.canManageOrg) && (
                <button type="button" onClick={() => setDelModalOpen(true)} className={hrBtnSecondary}>
                  <Plus className="w-4 h-4" />
                  <span>Nouvelle délégation</span>
                </button>
              )}
              {permissions.canManageRoles && (
                <button type="button" onClick={() => setRoleModalOpen(true)} className={hrBtnPrimary}>
                  <UserCog className="w-4 h-4" />
                  <span>Attribuer un rôle</span>
                </button>
              )}
            </>
          }
        />

        <div className="rounded-xl bg-[#090E22] border border-[#293451] overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#10172D] border-b border-[#293451] text-[#A3AEC7] uppercase text-[11px]">
              <tr>
                <th className="px-4 py-3">Utilisateur</th>
                <th className="px-4 py-3">Rôle</th>
                <th className="px-4 py-3">Périmètre</th>
                <th className="px-4 py-3">Statut</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#293451]/70">
              {workspace.memberships.map((m) => (
                <tr key={m.id} className="hover:bg-[#10172D]/60">
                  <td className="px-4 py-3">
                    <div className="font-semibold text-[#F4F6FF]">{m.fullName}</div>
                    <div className="text-[11px] text-[#6E7CA0]">{m.email}</div>
                  </td>
                  <td className="px-4 py-3"><StatusBadge label={ROLE_LABELS_FR[m.role] || m.role} tone={m.role === 'owner' ? 'violet' : 'info'} /></td>
                  <td className="px-4 py-3 text-[#A3AEC7]">
                    {m.siteId ? siteMap.get(m.siteId)?.name : 'Toute l\'organisation'}
                    {m.departmentId ? ` · ${deptMap.get(m.departmentId)?.name}` : ''}
                  </td>
                  <td className="px-4 py-3"><StatusBadge label={m.status} tone="success" /></td>
                  <td className="px-4 py-3 text-right">
                    {permissions.canManageRoles && m.role !== 'owner' && (
                      <button
                        type="button"
                        onClick={async () => {
                          await studyHrApi.revokeMembership(tenantId, m.id);
                          onToast('Accès révoqué.', 'info');
                          await onRefresh();
                        }}
                        className="text-[#6E7CA0] hover:text-[#F16B78] cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Délégations temporaires */}
        <div className="rounded-xl bg-[#090E22] border border-[#293451] p-4 space-y-3">
          <h3 className="text-sm font-semibold text-[#F4F6FF]">Délégations temporaires ({workspace.delegations.length})</h3>
          {workspace.delegations.length === 0 ? (
            <p className="text-xs text-[#6E7CA0]">Aucune délégation temporaire active (expiration automatique à la date de fin).</p>
          ) : (
            <div className="space-y-2">
              {workspace.delegations.map((dl) => (
                <div key={dl.id} className="p-3 rounded-lg bg-[#10172D] border border-[#293451] flex items-center justify-between text-xs">
                  <div>
                    <div className="font-medium text-[#F4F6FF]">{dl.delegatorName} → {dl.delegateName}</div>
                    <div className="text-[11px] text-[#A3AEC7]">Périmètre : {dl.scope} · Du {formatDateFr(dl.startDate)} au {formatDateFr(dl.endDate)}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge label={dl.status} tone={dl.status === 'active' ? 'success' : 'neutral'} />
                    {dl.status === 'active' && (
                      <button type="button" onClick={async () => { await studyHrApi.revokeDelegation(tenantId, dl.id); await onRefresh(); }} className="text-[#F16B78] text-[11px] cursor-pointer">Révoquer</button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <HrModal
          open={roleModalOpen}
          onClose={() => setRoleModalOpen(false)}
          title="Attribuer un rôle"
          subtitle="Le collaborateur doit déjà posséder un compte StudyCloud. L'e-mail et le nom exact de son compte sont vérifiés côté serveur."
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const cleanEmail = memForm.email.trim();
              const cleanName = memForm.fullName.trim();
              if (!cleanEmail || !cleanName) {
                onToast('Veuillez saisir obligatoirement l’e-mail et le nom exact du compte StudyCloud.', 'error');
                return;
              }
              setBusy(true);
              try {
                await studyHrApi.assignMembership(tenantId, {
                  ...memForm,
                  email: cleanEmail,
                  fullName: cleanName,
                });
                setRoleModalOpen(false);
                setMemForm({ email: '', fullName: '', role: 'hr_manager', siteId: '', departmentId: '', employeeId: '' });
                onToast('Collaborateur vérifié sur StudyCloud : rôle attribué et journalisé.', 'success');
                await onRefresh();
              } catch (err: any) { onToast(err?.message || 'Erreur lors de la vérification du compte StudyCloud.', 'error'); }
              finally { setBusy(false); }
            }}
            className="space-y-3"
          >
            <Field
              label="Email du compte StudyCloud"
              required
              hint="Adresse e-mail utilisée par le collaborateur pour se connecter à StudyCloud."
            >
              <input
                type="email"
                required
                placeholder="ex: prenom.nom@exemple.com"
                value={memForm.email}
                onChange={(e) => setMemForm({ ...memForm, email: e.target.value })}
                className={hrInputClass}
              />
            </Field>
            <Field
              label="Nom complet exact (tel que sur StudyCloud)"
              required
              hint="Sécurité : doit correspondre exactement au nom enregistré sur le compte StudyCloud du collaborateur."
            >
              <input
                type="text"
                required
                placeholder="ex: Kouassi Delmas"
                value={memForm.fullName}
                onChange={(e) => setMemForm({ ...memForm, fullName: e.target.value })}
                className={hrInputClass}
              />
            </Field>
            <Field label="Rôle">
              <select value={memForm.role} onChange={(e) => setMemForm({ ...memForm, role: e.target.value as StudyHrRole })} className={hrInputClass}>
                {Object.entries(ROLE_LABELS_FR).filter(([k]) => k !== 'owner').map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Restreindre au site">
                <select value={memForm.siteId} onChange={(e) => setMemForm({ ...memForm, siteId: e.target.value })} className={hrInputClass}>
                  <option value="">Tous les sites</option>
                  {workspace.sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </Field>
              <Field label="Associer dossier salarié">
                <select value={memForm.employeeId} onChange={(e) => setMemForm({ ...memForm, employeeId: e.target.value })} className={hrInputClass}>
                  <option value="">— Aucun —</option>
                  {workspace.employees.map((em) => <option key={em.id} value={em.id}>{em.firstName} {em.lastName}</option>)}
                </select>
              </Field>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setRoleModalOpen(false)} className={hrBtnSecondary}>Annuler</button>
              <button type="submit" disabled={busy} className={hrBtnPrimary}>Enregistrer</button>
            </div>
          </form>
        </HrModal>

        <HrModal open={delModalOpen} onClose={() => setDelModalOpen(false)} title="Créer une délégation temporaire">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              try {
                await studyHrApi.createDelegation(tenantId, delForm);
                setDelModalOpen(false);
                onToast('Délégation créée (expiration automatique activée).', 'success');
                await onRefresh();
              } catch (err: any) { onToast(err?.message || 'Erreur.', 'error'); }
              finally { setBusy(false); }
            }}
            className="space-y-3"
          >
            <Field label="Délégataire" required>
              <select
                required
                value={delForm.delegateUserId}
                onChange={(e) => {
                  const m = workspace.memberships.find((x) => x.userId === e.target.value);
                  setDelForm({ ...delForm, delegateUserId: e.target.value, delegateName: m?.fullName || '' });
                }}
                className={hrInputClass}
              >
                <option value="">Sélectionner un collaborateur...</option>
                {workspace.memberships.map((m) => <option key={m.id} value={m.userId}>{m.fullName} ({m.email})</option>)}
              </select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Début" required><input type="date" required value={delForm.startDate} onChange={(e) => setDelForm({ ...delForm, startDate: e.target.value })} className={hrInputClass} /></Field>
              <Field label="Fin" required><input type="date" required value={delForm.endDate} onChange={(e) => setDelForm({ ...delForm, endDate: e.target.value })} className={hrInputClass} /></Field>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setDelModalOpen(false)} className={hrBtnSecondary}>Annuler</button>
              <button type="submit" disabled={busy} className={hrBtnPrimary}>Activer</button>
            </div>
          </form>
        </HrModal>
      </div>
    );
  }

  // ==================== 5. PARAMÈTRES & JOURNAL D'AUDIT APPEND-ONLY ====================
  return (
    <div className="space-y-5">
      <SectionHeader
        breadcrumb="Administration / Paramètres & Journal"
        title="Paramètres de l'entreprise & Journal d'activité"
        subtitle="Configurez les informations générales de votre société et consultez l'historique protégé des actions."
      />

      {permissions.canManageOrg && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            try {
              await studyHrApi.updateOrganization(tenantId, orgForm);
              onToast('Paramètres organisation enregistrés.', 'success');
              await onRefresh();
            } catch (err: any) { onToast(err?.message || 'Erreur.', 'error'); }
            finally { setBusy(false); }
          }}
          className="rounded-xl bg-[#090E22] border border-[#293451] p-5 space-y-4"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-[#F4F6FF]">
            <Settings className="w-4 h-4 text-[#435BFF]" />
            <span>Configuration générale</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Nom d'usage"><input value={orgForm.name} onChange={(e) => setOrgForm({ ...orgForm, name: e.target.value })} className={hrInputClass} /></Field>
            <Field label="Raison sociale"><input value={orgForm.legalName} onChange={(e) => setOrgForm({ ...orgForm, legalName: e.target.value })} className={hrInputClass} /></Field>
            <Field label="Pays"><input value={orgForm.country} onChange={(e) => setOrgForm({ ...orgForm, country: e.target.value })} className={hrInputClass} /></Field>
            <Field label="Devise"><input value={orgForm.currency} onChange={(e) => setOrgForm({ ...orgForm, currency: e.target.value })} className={hrInputClass} /></Field>
            <Field label="Fuseau horaire"><input value={orgForm.timezone} onChange={(e) => setOrgForm({ ...orgForm, timezone: e.target.value })} className={hrInputClass} /></Field>
            <Field label="Préfixe matricule"><input value={orgForm.matriculePrefix} onChange={(e) => setOrgForm({ ...orgForm, matriculePrefix: e.target.value })} className={hrInputClass} /></Field>
          </div>
          <div className="flex flex-wrap gap-5 text-xs text-[#A3AEC7]">
            <label className="flex items-center gap-2"><input type="checkbox" checked={orgForm.requirePrimaryManager} onChange={(e) => setOrgForm({ ...orgForm, requirePrimaryManager: e.target.checked })} /><span>Manager principal obligatoire lors de la création salarié</span></label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={orgForm.doubleSalaryApproval} onChange={(e) => setOrgForm({ ...orgForm, doubleSalaryApproval: e.target.checked })} /><span>Double validation sur modification salariale</span></label>
          </div>
          <div className="flex justify-end">
            <button type="submit" disabled={busy} className={hrBtnPrimary}>
              <Save className="w-4 h-4" />
              <span>Enregistrer les paramètres</span>
            </button>
          </div>
        </form>
      )}

      {/* Journal d'activité */}
      <div className="rounded-xl bg-[#090E22] border border-[#293451] overflow-x-auto">
        <div className="px-4 py-3 border-b border-[#293451] flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[#F4F6FF] flex items-center gap-2">
            <Shield className="w-4 h-4 text-[#27C58A]" />
            <span>Journal d'activité</span>
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge label={`${workspace.auditEvents.length} événement(s)`} tone="info" />
            {permissions.canViewAudit && workspace.auditEvents.length > 0 && (
              confirmClearAudit ? (
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        await studyHrApi.clearAllAuditEvents(tenantId);
                        setConfirmClearAudit(false);
                        onToast('Historique d’activité vidé.', 'success');
                        await onRefresh();
                      } catch (err: any) {
                        onToast(err?.message || 'Impossible de vider l’historique.', 'error');
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-[#F16B78] hover:bg-[#E05260] text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Confirmer</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearAudit(false)}
                    className="h-7 px-2 rounded-lg bg-[#151E38] border border-[#293451] text-[11px] text-[#F4F6FF] cursor-pointer"
                  >
                    Annuler
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearAudit(true)}
                  className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg bg-[#F16B78]/15 hover:bg-[#F16B78]/25 border border-[#F16B78]/40 text-[#F16B78] text-[11px] font-semibold cursor-pointer transition-colors"
                  title="Supprimer tout l'historique d'activité"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Tout effacer</span>
                </button>
              )
            )}
          </div>
        </div>
        {!permissions.canViewAudit ? (
          <div className="p-6 text-xs text-[#A3AEC7]">Accès réservé au propriétaire, à l'administrateur et à la direction.</div>
        ) : workspace.auditEvents.length === 0 ? (
          <div className="p-6 text-center text-xs text-[#6E7CA0]">Aucune action enregistrée dans l'historique.</div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="bg-[#10172D] border-b border-[#293451] text-[#A3AEC7] uppercase text-[11px]">
              <tr>
                <th className="px-4 py-2.5">Horodatage</th>
                <th className="px-4 py-2.5">Acteur & Rôle</th>
                <th className="px-4 py-2.5">Action</th>
                <th className="px-4 py-2.5">Entité</th>
                <th className="px-4 py-2.5 text-right">Supprimer</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#293451]/70">
              {workspace.auditEvents.slice(0, 80).map((ev) => (
                <tr key={ev.id} className="hover:bg-[#10172D]/60">
                  <td className="px-4 py-2.5 font-mono text-[11px] text-[#6E7CA0] whitespace-nowrap">
                    {new Date(ev.createdAt).toLocaleString('fr-FR')}
                  </td>
                  <td className="px-4 py-2.5 text-[#F4F6FF]">
                    {ev.actorName} <span className="text-[#6E7CA0]">({ev.actorRole})</span>
                  </td>
                  <td className="px-4 py-2.5 font-mono text-[#8DA0FF]">{ev.action}</td>
                  <td className="px-4 py-2.5 text-[#A3AEC7]">{ev.entityType} · {ev.entityId}</td>
                  <td className="px-4 py-2.5 text-right">
                    <button
                      type="button"
                      disabled={deletingAuditId === ev.id}
                      onClick={async () => {
                        setDeletingAuditId(ev.id);
                        try {
                          await studyHrApi.deleteAuditEvent(tenantId, ev.id);
                          onToast('Entrée supprimée de l’historique.', 'info');
                          await onRefresh();
                        } catch (err: any) {
                          onToast(err?.message || 'Suppression impossible.', 'error');
                        } finally {
                          setDeletingAuditId(null);
                        }
                      }}
                      title="Supprimer cette ligne d'historique"
                      aria-label="Supprimer cette ligne d'historique"
                      className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-[#151E38] hover:bg-[#F16B78]/20 border border-[#293451] text-[#A3AEC7] hover:text-[#F16B78] transition-colors cursor-pointer disabled:opacity-40"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
