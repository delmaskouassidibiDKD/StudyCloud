import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  Ban,
  Building2,
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  FilePlus2,
  FileText,
  FolderLock,
  GitBranch,
  History,
  KeyRound,
  Layers,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Trash2,
  Unlock,
  Upload,
  UserCheck,
  UserPlus,
  Users,
  UserX,
} from 'lucide-react';
import {
  EMPLOYEE_STATUS_LABELS,
  type ContractType,
  type DocumentClassification,
  type EmployeeStatus,
  type StudyHrEmployee,
  type StudyHrEmployeeHistoryItem,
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
import { studyHrApi } from '../../services/studyHrApi';

type OrgPeopleSection =
  | 'companies'
  | 'departments'
  | 'teams'
  | 'org_chart'
  | 'positions'
  | 'employees'
  | 'contracts'
  | 'documents'
  | 'lifecycle';

interface Props {
  section: OrgPeopleSection;
  workspace: StudyHrWorkspacePayload;
  selectedSiteId: string;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

const DOC_CLASS_LABELS: Record<DocumentClassification, { label: string; tone: 'neutral' | 'info' | 'warning' | 'error' | 'violet' }> = {
  standard: { label: 'Standard', tone: 'neutral' },
  hr_confidential: { label: 'Confidentiel RH', tone: 'info' },
  highly_confidential: { label: 'Très confidentiel', tone: 'violet' },
  payroll: { label: 'Rémunération / Paie', tone: 'warning' },
  medical: { label: 'Médical (restreint)', tone: 'error' },
};

export const StudyHrOrgAndPeopleView: React.FC<Props> = ({
  section,
  workspace,
  selectedSiteId,
  onRefresh,
  onToast,
}) => {
  const { organization, permissions } = workspace;
  const tenantId = organization.id;

  const deptMap = useMemo(() => new Map(workspace.departments.map((d) => [d.id, d])), [workspace.departments]);
  const siteMap = useMemo(() => new Map(workspace.sites.map((s) => [s.id, s])), [workspace.sites]);
  const compMap = useMemo(() => new Map(workspace.companies.map((c) => [c.id, c])), [workspace.companies]);
  const empMap = useMemo(() => new Map(workspace.employees.map((e) => [e.id, e])), [workspace.employees]);

  // --- États modales ---
  const [modalKind, setModalKind] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Formulaires simples
  const [compForm, setCompForm] = useState({ name: '', code: '', registrationNumber: '', country: organization.country, currency: organization.currency, address: '' });
  const [siteForm, setSiteForm] = useState({ companyId: workspace.companies[0]?.id || '', name: '', code: '', city: '', country: organization.country, address: '', timezone: organization.timezone });
  const [deptForm, setDeptForm] = useState({ companyId: workspace.companies[0]?.id || '', siteId: '', name: '', code: '', color: '#435BFF', headEmployeeId: '' });
  const [teamForm, setTeamForm] = useState({ departmentId: workspace.departments[0]?.id || '', name: '', code: '', leadEmployeeId: '' });
  const [posForm, setPosForm] = useState({ departmentId: workspace.departments[0]?.id || '', title: '', code: '', level: 'Senior', skills: '', responsibilities: '', budgetedCount: 1 });

  // Employés & Fiche employé
  const [empSearch, setEmpSearch] = useState('');
  const [empStatusFilter, setEmpStatusFilter] = useState('all');
  const [empDeptFilter, setEmpDeptFilter] = useState('all');
  const [selectedEmp, setSelectedEmp] = useState<StudyHrEmployee | null>(null);
  const [empTab, setEmpTab] = useState<'summary' | 'personal' | 'org' | 'contracts' | 'salary' | 'docs' | 'history' | 'notes'>('summary');
  const [empHistory, setEmpHistory] = useState<StudyHrEmployeeHistoryItem[]>([]);
  const [empForm, setEmpForm] = useState<any>({
    firstName: '', lastName: '', matricule: '', email: '', phone: '', birthDate: '',
    hireDate: new Date().toISOString().slice(0, 10), probationEndDate: '', status: 'active' as EmployeeStatus,
    companyId: workspace.companies[0]?.id || '', siteId: workspace.sites[0]?.id || '', departmentId: workspace.departments[0]?.id || '',
    teamId: '', positionId: '', jobTitle: '', managerEmployeeId: '', workMode: 'onsite',
    emergencyContactName: '', emergencyContactPhone: '', address: '', nationalId: '',
    baseSalary: '', salaryCurrency: organization.currency, bankIban: '', hrConfidentialNotes: '', changeReason: '',
    generateAccessCode: true, accessCodeValidDays: 7,
  });
  const [editingEmpId, setEditingEmpId] = useState<string | null>(null);
  const [deleteEmpTarget, setDeleteEmpTarget] = useState<StudyHrEmployee | null>(null);
  const [accessEmpTarget, setAccessEmpTarget] = useState<StudyHrEmployee | null>(null);
  const [accessCodeDays, setAccessCodeDays] = useState<number>(7);
  const [resetExistingLink, setResetExistingLink] = useState<boolean>(false);
  const [generatedAccessCode, setGeneratedAccessCode] = useState<{ code: string; expiresAt: number; employeeName: string } | null>(null);
  const [copiedLabel, setCopiedLabel] = useState<string>('');

  // Import CSV/XLSX
  const [importPreview, setImportPreview] = useState<any[]>([]);

  // Contrats & Avenants
  const [ctrForm, setCtrForm] = useState<any>({
    employeeId: workspace.employees[0]?.id || '', parentContractId: '', contractType: 'CDI' as ContractType,
    title: 'Contrat de travail CDI', startDate: new Date().toISOString().slice(0, 10), endDate: '', probationEndDate: '',
    workHoursPerWeek: 40, workLocation: '', salaryGross: '', currency: organization.currency, benefits: '', signatories: '', notes: '',
  });

  // Coffre documentaire R2
  const [docForm, setDocForm] = useState<{
    employeeId: string; title: string; category: string; classification: DocumentClassification; expiresAt: string;
    fileName: string; mimeType: string; contentBase64: string;
  }>({
    employeeId: '', title: '', category: 'Contrat', classification: 'hr_confidential', expiresAt: '',
    fileName: '', mimeType: '', contentBase64: '',
  });

  // Tâches cycle de vie
  const [lifeTab, setLifeTab] = useState<'onboarding' | 'mobility' | 'offboarding'>('onboarding');
  const [lifeForm, setLifeForm] = useState({
    employeeId: workspace.employees[0]?.id || '', kind: 'onboarding', title: '', assigneeRole: 'RH', dueDate: new Date().toISOString().slice(0, 10),
  });

  const openEmployeeDossier = async (emp: StudyHrEmployee) => {
    setSelectedEmp(emp);
    setEmpTab('summary');
    setEmpHistory([]);
    try {
      const res = await studyHrApi.getEmployeeHistory(tenantId, emp.id);
      setEmpHistory(res.history || []);
    } catch {
      setEmpHistory([]);
    }
  };

  const openAccessModal = (emp: StudyHrEmployee) => {
    setAccessEmpTarget(emp);
    setAccessCodeDays(7);
    setResetExistingLink(false);
    setGeneratedAccessCode(null);
    setCopiedLabel('');
  };

  const handleGenerateAccessCode = async () => {
    if (!accessEmpTarget) return;
    setBusy(true);
    try {
      const res = await studyHrApi.generateEmployeeAccessCode(tenantId, accessEmpTarget.id, {
        validDays: accessCodeDays,
        resetExistingLink,
      });
      setGeneratedAccessCode({
        code: res.code,
        expiresAt: res.expiresAt,
        employeeName: res.employeeName,
      });
      onToast("Code d'accès personnel généré. Copiez-le et transmettez-le au collaborateur.", 'success');
      await onRefresh();
    } catch (err: any) {
      onToast(err?.message || "Impossible de générer le code d'accès.", 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeAccess = async () => {
    if (!accessEmpTarget) return;
    setBusy(true);
    try {
      await studyHrApi.revokeEmployeeAccess(tenantId, accessEmpTarget.id);
      setGeneratedAccessCode(null);
      onToast('Accès portail révoqué immédiatement pour ce collaborateur.', 'info');
      await onRefresh();
    } catch (err: any) {
      onToast(err?.message || 'Révocation impossible.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleBlockEmployee = async (emp: StudyHrEmployee) => {
    const nextBlocked = emp.status !== 'suspended';
    setBusy(true);
    try {
      await studyHrApi.setEmployeeBlocked(tenantId, emp.id, nextBlocked);
      if (nextBlocked) {
        setGeneratedAccessCode(null);
      }
      setAccessEmpTarget((cur) =>
        cur && cur.id === emp.id ? { ...cur, status: nextBlocked ? 'suspended' : 'active' } : cur
      );
      onToast(
        nextBlocked
          ? `${emp.firstName} ${emp.lastName} a été bloqué(e) : son accès au portail est coupé immédiatement.`
          : `${emp.firstName} ${emp.lastName} a été débloqué(e) et peut de nouveau accéder à son espace.`,
        nextBlocked ? 'info' : 'success'
      );
      await onRefresh();
    } catch (err: any) {
      onToast(err?.message || 'Action impossible sur cet utilisateur.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const copyTextSafe = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedLabel(label);
      setTimeout(() => setCopiedLabel(''), 2500);
    } catch {
      onToast('Sélectionnez le code manuellement pour le copier.', 'info');
    }
  };

  const openEditEmployeeModal = (emp: StudyHrEmployee | null) => {
    if (emp) {
      setEditingEmpId(emp.id);
      setEmpForm({
        firstName: emp.firstName, lastName: emp.lastName, matricule: emp.matricule, email: emp.email,
        phone: emp.phone, birthDate: emp.birthDate, hireDate: emp.hireDate, probationEndDate: emp.probationEndDate,
        status: emp.status, companyId: emp.companyId || '', siteId: emp.siteId || '', departmentId: emp.departmentId || '',
        teamId: emp.teamId || '', positionId: emp.positionId || '', jobTitle: emp.jobTitle, managerEmployeeId: emp.managerEmployeeId || '',
        workMode: emp.workMode, emergencyContactName: emp.emergencyContactName, emergencyContactPhone: emp.emergencyContactPhone,
        address: emp.address, nationalId: emp.nationalId, baseSalary: emp.baseSalary ?? '',
        salaryCurrency: emp.salaryCurrency || organization.currency, bankIban: emp.bankIban || '',
        hrConfidentialNotes: emp.hrConfidentialNotes || '', changeReason: '',
        generateAccessCode: false, accessCodeValidDays: 7,
      });
    } else {
      setEditingEmpId(null);
      setEmpForm({
        firstName: '', lastName: '', matricule: '', email: '', phone: '', birthDate: '',
        hireDate: new Date().toISOString().slice(0, 10), probationEndDate: '', status: 'active',
        companyId: workspace.companies[0]?.id || '', siteId: workspace.sites[0]?.id || '', departmentId: workspace.departments[0]?.id || '',
        teamId: '', positionId: '', jobTitle: '', managerEmployeeId: '', workMode: 'onsite',
        emergencyContactName: '', emergencyContactPhone: '', address: '', nationalId: '',
        baseSalary: '', salaryCurrency: organization.currency, bankIban: '', hrConfidentialNotes: '', changeReason: '',
        generateAccessCode: true, accessCodeValidDays: 7,
      });
    }
    setModalKind('employee');
  };

  const handleSaveEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (editingEmpId) {
        await studyHrApi.updateEmployee(tenantId, editingEmpId, empForm);
        onToast('Dossier employé mis à jour (changements historisés).', 'success');
        setModalKind(null);
        await onRefresh();
      } else {
        const res = await studyHrApi.createEmployee(tenantId, empForm);
        setModalKind(null);
        await onRefresh();
        if (res.initialAccessCode?.code) {
          const fullName = `${empForm.firstName} ${empForm.lastName}`.trim();
          setAccessEmpTarget({
            id: res.id,
            tenantId,
            userId: null,
            matricule: res.matricule,
            firstName: empForm.firstName,
            lastName: empForm.lastName,
            preferredName: '',
            email: empForm.email || '',
            phone: empForm.phone || '',
            birthDate: empForm.birthDate || '',
            hireDate: empForm.hireDate || '',
            probationEndDate: empForm.probationEndDate || '',
            exitDate: '',
            status: (empForm.status as EmployeeStatus) || 'active',
            avatarUrl: '',
            companyId: empForm.companyId || null,
            siteId: empForm.siteId || null,
            departmentId: empForm.departmentId || null,
            teamId: empForm.teamId || null,
            positionId: empForm.positionId || null,
            jobTitle: empForm.jobTitle || '',
            managerEmployeeId: empForm.managerEmployeeId || null,
            workMode: empForm.workMode || 'onsite',
            emergencyContactName: '',
            emergencyContactPhone: '',
            address: '',
            nationalId: '',
            baseSalary: null,
            salaryCurrency: organization.currency,
            payPeriodicity: 'monthly',
            bankIban: null,
            hrConfidentialNotes: null,
            createdAt: Date.now(),
            updatedAt: Date.now(),
          });
          setGeneratedAccessCode({
            code: res.initialAccessCode.code,
            expiresAt: res.initialAccessCode.expiresAt,
            employeeName: fullName,
          });
          setCopiedLabel('');
          onToast('Dossier créé avec son code personnel unique.', 'success');
        } else {
          onToast('Nouveau dossier employé créé.', 'success');
        }
      }
    } catch (err: any) {
      onToast(err?.message || 'Erreur lors de l\'enregistrement.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const raw: any[] = XLSX.utils.sheet_to_json(sheet, { defval: '' });
      const mapped = raw.slice(0, 300).map((r) => ({
        matricule: String(r.matricule || r.Matricule || r.ID || '').trim(),
        firstName: String(r.firstName || r.Prenom || r.Prénom || r.prenom || '').trim(),
        lastName: String(r.lastName || r.Nom || r.nom || '').trim(),
        email: String(r.email || r.Email || r.Mail || '').trim(),
        phone: String(r.phone || r.Telephone || r.Téléphone || '').trim(),
        jobTitle: String(r.jobTitle || r.Poste || r.poste || '').trim(),
        hireDate: String(r.hireDate || r.DateEntree || '').trim(),
      }));
      setImportPreview(mapped);
    } catch {
      onToast('Impossible de lire le fichier CSV/XLSX.', 'error');
    }
  };

  const handleConfirmImport = async () => {
    if (importPreview.length === 0) return;
    setBusy(true);
    try {
      const res = await studyHrApi.importEmployees(tenantId, importPreview);
      onToast(`Import terminé : ${res.imported} créé(s), ${res.skipped.length} ignoré(s).`, 'success');
      setImportPreview([]);
      setModalKind(null);
      await onRefresh();
    } catch (err: any) {
      onToast(err?.message || 'Erreur import.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDocFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    if (f.size > 8 * 1024 * 1024) {
      onToast('Fichier trop volumineux (limite 8 Mo).', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      setDocForm((prev) => ({
        ...prev,
        fileName: f.name,
        mimeType: f.type || 'application/octet-stream',
        title: prev.title || f.name.replace(/\.[^.]+$/, ''),
        contentBase64: result,
      }));
    };
    reader.readAsDataURL(f);
  };

  const handleUploadDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docForm.contentBase64) {
      onToast('Veuillez sélectionner un fichier.', 'error');
      return;
    }
    setBusy(true);
    try {
      await studyHrApi.uploadDocument(tenantId, docForm);
      setModalKind(null);
      setDocForm({ employeeId: '', title: '', category: 'Contrat', classification: 'hr_confidential', expiresAt: '', fileName: '', mimeType: '', contentBase64: '' });
      onToast('Document enregistré dans le coffre privé.', 'success');
      await onRefresh();
    } catch (err: any) {
      onToast(err?.message || 'Impossible d\'enregistrer le document.', 'error');
    } finally {
      setBusy(false);
    }
  };

  // ==================== 1. SOCIÉTÉS & SITES ====================
  if (section === 'companies') {
    return (
      <div className="space-y-5">
        <SectionHeader
          breadcrumb="Organisation / Sociétés & Sites"
          title="Sociétés, Filiales & Établissements"
          subtitle="Structurez votre entreprise, vos filiales et vos différents sites dans votre espace privé."
          actions={
            permissions.canManageOrg && (
              <>
                <button type="button" onClick={() => setModalKind('company')} className={hrBtnSecondary}>
                  <Plus className="w-4 h-4" />
                  <span>Nouvelle société</span>
                </button>
                <button type="button" onClick={() => setModalKind('site')} className={hrBtnPrimary}>
                  <MapPin className="w-4 h-4" />
                  <span>Nouveau site</span>
                </button>
              </>
            )
          }
        />

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="rounded-xl bg-[#090E22] border border-[#293451] p-4 space-y-3">
            <h2 className="text-sm font-semibold text-[#F4F6FF] flex items-center gap-2">
              <Building2 className="w-4 h-4 text-[#435BFF]" />
              <span>Sociétés & Filiales ({workspace.companies.length})</span>
            </h2>
            {workspace.companies.length === 0 ? (
              <p className="text-xs text-[#6E7CA0]">Aucune société enregistrée.</p>
            ) : (
              <div className="space-y-2.5">
                {workspace.companies.map((c) => (
                  <div key={c.id} className="p-3.5 rounded-lg bg-[#10172D] border border-[#293451] flex items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-[#F4F6FF]">{c.name}</span>
                        {c.code && <StatusBadge label={c.code} tone="info" />}
                      </div>
                      <div className="text-xs text-[#A3AEC7] mt-0.5">
                        {c.country} · Devise {c.currency} {c.registrationNumber ? `· RCCM/SIRET ${c.registrationNumber}` : ''}
                      </div>
                    </div>
                    {permissions.canManageOrg && workspace.companies.length > 1 && (
                      <button
                        type="button"
                        onClick={async () => {
                          await studyHrApi.deleteCompany(tenantId, c.id);
                          onToast('Société supprimée.', 'info');
                          await onRefresh();
                        }}
                        className="text-[#6E7CA0] hover:text-[#F16B78] cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl bg-[#090E22] border border-[#293451] p-4 space-y-3">
            <h2 className="text-sm font-semibold text-[#F4F6FF] flex items-center gap-2">
              <MapPin className="w-4 h-4 text-[#27C58A]" />
              <span>Établissements & Sites ({workspace.sites.length})</span>
            </h2>
            {workspace.sites.length === 0 ? (
              <p className="text-xs text-[#6E7CA0]">Aucun site enregistré.</p>
            ) : (
              <div className="space-y-2.5">
                {workspace.sites.map((s) => {
                  const cnt = workspace.employees.filter((e) => e.siteId === s.id).length;
                  return (
                    <div key={s.id} className="p-3.5 rounded-lg bg-[#10172D] border border-[#293451] flex items-center justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-[#F4F6FF]">{s.name}</span>
                          <StatusBadge label={`${cnt} salarié(s)`} tone="neutral" />
                        </div>
                        <div className="text-xs text-[#A3AEC7] mt-0.5">
                          {compMap.get(s.companyId || '')?.name || organization.name} · {s.city || s.country} · {s.timezone}
                        </div>
                      </div>
                      {permissions.canManageOrg && workspace.sites.length > 1 && (
                        <button
                          type="button"
                          onClick={async () => {
                            await studyHrApi.deleteSite(tenantId, s.id);
                            onToast('Site supprimé.', 'info');
                            await onRefresh();
                          }}
                          className="text-[#6E7CA0] hover:text-[#F16B78] cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <HrModal open={modalKind === 'company'} onClose={() => setModalKind(null)} title="Ajouter une société / filiale">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              try {
                await studyHrApi.createCompany(tenantId, compForm);
                setModalKind(null);
                setCompForm({ name: '', code: '', registrationNumber: '', country: organization.country, currency: organization.currency, address: '' });
                onToast('Société créée.', 'success');
                await onRefresh();
              } catch (err: any) {
                onToast(err?.message || 'Erreur.', 'error');
              } finally {
                setBusy(false);
              }
            }}
            className="space-y-3"
          >
            <Field label="Raison sociale" required><input required value={compForm.name} onChange={(e) => setCompForm({ ...compForm, name: e.target.value })} className={hrInputClass} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Code interne"><input value={compForm.code} onChange={(e) => setCompForm({ ...compForm, code: e.target.value })} placeholder="FIL-CI" className={hrInputClass} /></Field>
              <Field label="N° RCCM / SIRET"><input value={compForm.registrationNumber} onChange={(e) => setCompForm({ ...compForm, registrationNumber: e.target.value })} className={hrInputClass} /></Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Pays"><input value={compForm.country} onChange={(e) => setCompForm({ ...compForm, country: e.target.value })} className={hrInputClass} /></Field>
              <Field label="Devise"><input value={compForm.currency} onChange={(e) => setCompForm({ ...compForm, currency: e.target.value })} className={hrInputClass} /></Field>
            </div>
            <Field label="Adresse"><input value={compForm.address} onChange={(e) => setCompForm({ ...compForm, address: e.target.value })} className={hrInputClass} /></Field>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setModalKind(null)} className={hrBtnSecondary}>Annuler</button>
              <button type="submit" disabled={busy} className={hrBtnPrimary}>Créer</button>
            </div>
          </form>
        </HrModal>

        <HrModal open={modalKind === 'site'} onClose={() => setModalKind(null)} title="Ajouter un site / établissement">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              try {
                await studyHrApi.createSite(tenantId, siteForm);
                setModalKind(null);
                setSiteForm({ ...siteForm, name: '', code: '', city: '', address: '' });
                onToast('Site ajouté.', 'success');
                await onRefresh();
              } catch (err: any) {
                onToast(err?.message || 'Erreur.', 'error');
              } finally {
                setBusy(false);
              }
            }}
            className="space-y-3"
          >
            <Field label="Société parente">
              <select value={siteForm.companyId} onChange={(e) => setSiteForm({ ...siteForm, companyId: e.target.value })} className={hrInputClass}>
                {workspace.companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
            <Field label="Nom du site" required><input required value={siteForm.name} onChange={(e) => setSiteForm({ ...siteForm, name: e.target.value })} placeholder="Ex : Agence Plateau" className={hrInputClass} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Ville"><input value={siteForm.city} onChange={(e) => setSiteForm({ ...siteForm, city: e.target.value })} className={hrInputClass} /></Field>
              <Field label="Fuseau horaire"><input value={siteForm.timezone} onChange={(e) => setSiteForm({ ...siteForm, timezone: e.target.value })} className={hrInputClass} /></Field>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setModalKind(null)} className={hrBtnSecondary}>Annuler</button>
              <button type="submit" disabled={busy} className={hrBtnPrimary}>Enregistrer</button>
            </div>
          </form>
        </HrModal>
      </div>
    );
  }

  // ==================== 2. DÉPARTEMENTS ====================
  if (section === 'departments') {
    return (
      <div className="space-y-5">
        <SectionHeader
          breadcrumb="Organisation / Directions & Départements"
          title="Directions & Départements"
          subtitle="Structure opérationnelle, responsables et suivi d'effectifs par service."
          actions={
            (permissions.canManageOrg || permissions.canManageEmployees) && (
              <button type="button" onClick={() => setModalKind('dept')} className={hrBtnPrimary}>
                <Plus className="w-4 h-4" />
                <span>Nouveau département</span>
              </button>
            )
          }
        />
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {workspace.departments.map((d) => {
            const head = d.headEmployeeId ? empMap.get(d.headEmployeeId) : null;
            const count = workspace.employees.filter((e) => e.departmentId === d.id && e.status !== 'exited' && e.status !== 'archived').length;
            return (
              <div key={d.id} className="rounded-xl bg-[#090E22] border border-[#293451] p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: d.color }} />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#F4F6FF] truncate">{d.name}</div>
                      <div className="text-[11px] text-[#6E7CA0]">{d.code || 'DEPT'} · {siteMap.get(d.siteId || '')?.name || 'Tous sites'}</div>
                    </div>
                  </div>
                  <StatusBadge label={`${count} pers.`} tone="info" />
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-[#293451]/70 text-xs">
                  <span className="text-[#A3AEC7]">
                    Responsable : <strong className="text-[#F4F6FF]">{head ? `${head.firstName} ${head.lastName}` : 'Non désigné'}</strong>
                  </span>
                  {permissions.canManageOrg && (
                    <button
                      type="button"
                      onClick={async () => {
                        await studyHrApi.deleteDepartment(tenantId, d.id);
                        onToast('Département supprimé.', 'info');
                        await onRefresh();
                      }}
                      className="text-[#6E7CA0] hover:text-[#F16B78] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <HrModal open={modalKind === 'dept'} onClose={() => setModalKind(null)} title="Créer un département">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              try {
                await studyHrApi.createDepartment(tenantId, deptForm);
                setModalKind(null);
                setDeptForm({ ...deptForm, name: '', code: '' });
                onToast('Département créé.', 'success');
                await onRefresh();
              } catch (err: any) {
                onToast(err?.message || 'Erreur.', 'error');
              } finally {
                setBusy(false);
              }
            }}
            className="space-y-3"
          >
            <Field label="Nom du département" required><input required value={deptForm.name} onChange={(e) => setDeptForm({ ...deptForm, name: e.target.value })} placeholder="Ex : Ingénierie Logicielle" className={hrInputClass} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Code"><input value={deptForm.code} onChange={(e) => setDeptForm({ ...deptForm, code: e.target.value })} placeholder="ENG" className={hrInputClass} /></Field>
              <Field label="Couleur graphique"><input type="color" value={deptForm.color} onChange={(e) => setDeptForm({ ...deptForm, color: e.target.value })} className="h-9 w-full rounded-lg bg-[#050817] border border-[#293451] p-1" /></Field>
            </div>
            <Field label="Chef de département">
              <select value={deptForm.headEmployeeId} onChange={(e) => setDeptForm({ ...deptForm, headEmployeeId: e.target.value })} className={hrInputClass}>
                <option value="">— Aucun —</option>
                {workspace.employees.map((em) => <option key={em.id} value={em.id}>{em.firstName} {em.lastName} ({em.matricule})</option>)}
              </select>
            </Field>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setModalKind(null)} className={hrBtnSecondary}>Annuler</button>
              <button type="submit" disabled={busy} className={hrBtnPrimary}>Créer</button>
            </div>
          </form>
        </HrModal>
      </div>
    );
  }

  // ==================== 3. ÉQUIPES ====================
  if (section === 'teams') {
    return (
      <div className="space-y-5">
        <SectionHeader
          breadcrumb="Organisation / Équipes"
          title="Équipes opérationnelles"
          subtitle="Regroupements métier rattachés aux départements avec chefs d'équipe."
          actions={
            (permissions.canManageOrg || permissions.canManageEmployees) && (
              <button type="button" onClick={() => setModalKind('team')} className={hrBtnPrimary}>
                <Plus className="w-4 h-4" />
                <span>Nouvelle équipe</span>
              </button>
            )
          }
        />
        {workspace.teams.length === 0 ? (
          <EmptyState icon={<Users className="w-6 h-6" />} title="Aucune équipe configurée" description="Créez des équipes pour affiner la délégation managériale et les plannings." />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {workspace.teams.map((t) => {
              const lead = t.leadEmployeeId ? empMap.get(t.leadEmployeeId) : null;
              const members = workspace.employees.filter((e) => e.teamId === t.id).length;
              return (
                <div key={t.id} className="rounded-xl bg-[#090E22] border border-[#293451] p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="text-sm font-semibold text-[#F4F6FF]">{t.name}</div>
                    <StatusBadge label={`${members} membre(s)`} tone="violet" />
                  </div>
                  <div className="text-xs text-[#A3AEC7]">Département : {deptMap.get(t.departmentId || '')?.name || '—'}</div>
                  <div className="flex items-center justify-between text-xs text-[#6E7CA0] pt-2 border-t border-[#293451]/70">
                    <span>Lead : {lead ? `${lead.firstName} ${lead.lastName}` : 'Non défini'}</span>
                    {permissions.canManageEmployees && (
                      <button type="button" onClick={async () => { await studyHrApi.deleteTeam(tenantId, t.id); await onRefresh(); }} className="hover:text-[#F16B78] cursor-pointer">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <HrModal open={modalKind === 'team'} onClose={() => setModalKind(null)} title="Créer une équipe">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              try {
                await studyHrApi.createTeam(tenantId, teamForm);
                setModalKind(null);
                setTeamForm({ ...teamForm, name: '', code: '' });
                onToast('Équipe créée.', 'success');
                await onRefresh();
              } finally { setBusy(false); }
            }}
            className="space-y-3"
          >
            <Field label="Nom de l'équipe" required><input required value={teamForm.name} onChange={(e) => setTeamForm({ ...teamForm, name: e.target.value })} className={hrInputClass} /></Field>
            <Field label="Département">
              <select value={teamForm.departmentId} onChange={(e) => setTeamForm({ ...teamForm, departmentId: e.target.value })} className={hrInputClass}>
                <option value="">— Aucun —</option>
                {workspace.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </Field>
            <Field label="Chef d'équipe">
              <select value={teamForm.leadEmployeeId} onChange={(e) => setTeamForm({ ...teamForm, leadEmployeeId: e.target.value })} className={hrInputClass}>
                <option value="">— Aucun —</option>
                {workspace.employees.map((em) => <option key={em.id} value={em.id}>{em.firstName} {em.lastName}</option>)}
              </select>
            </Field>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setModalKind(null)} className={hrBtnSecondary}>Annuler</button>
              <button type="submit" disabled={busy} className={hrBtnPrimary}>Créer</button>
            </div>
          </form>
        </HrModal>
      </div>
    );
  }

  // ==================== 4. ORGANIGRAMME ====================
  if (section === 'org_chart') {
    const activeEmps = workspace.employees.filter((e) => e.status !== 'exited' && e.status !== 'archived');
    const roots = activeEmps.filter((e) => !e.managerEmployeeId || !empMap.has(e.managerEmployeeId));
    const renderTree = (emp: StudyHrEmployee, depth = 0): React.ReactNode => {
      const directs = activeEmps.filter((c) => c.managerEmployeeId === emp.id && c.id !== emp.id);
      const dept = deptMap.get(emp.departmentId || '');
      return (
        <div key={emp.id} className={depth > 0 ? 'ml-5 sm:ml-8 pl-4 border-l border-[#293451] mt-2.5' : 'mt-2.5'}>
          <div className="rounded-xl bg-[#090E22] border border-[#293451] hover:border-[#435BFF]/70 p-3 flex flex-wrap items-center justify-between gap-3 transition-colors">
            <div className="flex items-center gap-3 min-w-0">
              <EmployeeAvatar name={`${emp.firstName} ${emp.lastName}`} size="sm" />
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[#F4F6FF] truncate">
                  {emp.firstName} {emp.lastName}
                </div>
                <div className="text-xs text-[#A3AEC7] truncate">
                  {emp.jobTitle || 'Collaborateur'} · {dept?.name || 'Direction'}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {directs.length > 0 && <StatusBadge label={`${directs.length} subordonné(s)`} tone="info" />}
              <StatusBadge label={emp.matricule} tone="neutral" />
            </div>
          </div>
          {depth < 5 && directs.map((child) => renderTree(child, depth + 1))}
        </div>
      );
    };

    return (
      <div className="space-y-5">
        <SectionHeader
          breadcrumb="Organisation / Organigramme"
          title="Organigramme hiérarchique"
          subtitle="Vue arborescente des rattachements managériaux, départements et effectifs directs."
        />
        <div className="rounded-xl bg-[#10172D]/60 border border-[#293451] p-4 sm:p-5">
          <div className="flex items-center gap-2 text-xs text-[#8DA0FF] mb-3">
            <GitBranch className="w-4 h-4" />
            <span>{organization.name} — {activeEmps.length} collaborateur(s) actif(s)</span>
          </div>
          {roots.length === 0 ? (
            <p className="text-xs text-[#6E7CA0]">Ajoutez des salariés et leurs managers pour afficher l'organigramme.</p>
          ) : (
            roots.map((r) => renderTree(r, 0))
          )}
        </div>
      </div>
    );
  }

  // ==================== 5. POSTES & EFFECTIFS ====================
  if (section === 'positions') {
    return (
      <div className="space-y-5">
        <SectionHeader
          breadcrumb="Organisation / Postes & Effectifs"
          title="Fiches de postes & Effectifs budgétés"
          subtitle="Comparez les effectifs budgétés, occupés et vacants avec alerte automatique de dépassement."
          actions={
            (permissions.canManageOrg || permissions.canManageEmployees) && (
              <button type="button" onClick={() => setModalKind('position')} className={hrBtnPrimary}>
                <Plus className="w-4 h-4" />
                <span>Nouvelle fiche de poste</span>
              </button>
            )
          }
        />
        {workspace.positions.length === 0 ? (
          <EmptyState icon={<Layers className="w-6 h-6" />} title="Aucune fiche de poste" description="Créez des postes budgétés pour suivre les postes vacants et éviter les dépassements." />
        ) : (
          <div className="rounded-xl bg-[#090E22] border border-[#293451] overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#10172D] border-b border-[#293451] text-[#A3AEC7] uppercase text-[11px]">
                <tr>
                  <th className="px-4 py-3">Poste & Code</th>
                  <th className="px-4 py-3">Département</th>
                  <th className="px-4 py-3">Niveau</th>
                  <th className="px-4 py-3 text-right">Budgété</th>
                  <th className="px-4 py-3 text-right">Occupé</th>
                  <th className="px-4 py-3 text-right">Vacant / Écart</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#293451]/70">
                {workspace.positions.map((p) => {
                  const occ = workspace.employees.filter((e) => e.positionId === p.id && e.status !== 'exited' && e.status !== 'archived').length;
                  const vacant = p.budgetedCount - occ;
                  return (
                    <tr key={p.id} className="hover:bg-[#10172D]/60">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-[#F4F6FF]">{p.title}</div>
                        <div className="text-[11px] text-[#6E7CA0]">{p.code || '—'} · {p.skills || 'Compétences non spécifiées'}</div>
                      </td>
                      <td className="px-4 py-3 text-[#A3AEC7]">{deptMap.get(p.departmentId || '')?.name || '—'}</td>
                      <td className="px-4 py-3 text-[#A3AEC7]">{p.level || '—'}</td>
                      <td className="px-4 py-3 text-right font-semibold text-[#F4F6FF] tabular-nums">{p.budgetedCount}</td>
                      <td className="px-4 py-3 text-right text-[#A3AEC7] tabular-nums">{occ}</td>
                      <td className="px-4 py-3 text-right">
                        {vacant < 0 ? (
                          <StatusBadge label={`Dépassement (${Math.abs(vacant)})`} tone="error" />
                        ) : vacant > 0 ? (
                          <StatusBadge label={`${vacant} vacant(s)`} tone="warning" />
                        ) : (
                          <StatusBadge label="Complet" tone="success" />
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {permissions.canManageEmployees && (
                          <button type="button" onClick={async () => { await studyHrApi.deletePosition(tenantId, p.id); await onRefresh(); }} className="text-[#6E7CA0] hover:text-[#F16B78] cursor-pointer">
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <HrModal open={modalKind === 'position'} onClose={() => setModalKind(null)} title="Créer une fiche de poste">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              try {
                await studyHrApi.createPosition(tenantId, posForm);
                setModalKind(null);
                setPosForm({ ...posForm, title: '', code: '', skills: '', responsibilities: '' });
                onToast('Fiche de poste enregistrée.', 'success');
                await onRefresh();
              } finally { setBusy(false); }
            }}
            className="space-y-3"
          >
            <Field label="Intitulé du poste" required><input required value={posForm.title} onChange={(e) => setPosForm({ ...posForm, title: e.target.value })} className={hrInputClass} /></Field>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Code"><input value={posForm.code} onChange={(e) => setPosForm({ ...posForm, code: e.target.value })} className={hrInputClass} /></Field>
              <Field label="Niveau"><input value={posForm.level} onChange={(e) => setPosForm({ ...posForm, level: e.target.value })} className={hrInputClass} /></Field>
              <Field label="Effectif budgété"><input type="number" min={1} value={posForm.budgetedCount} onChange={(e) => setPosForm({ ...posForm, budgetedCount: Number(e.target.value) })} className={hrInputClass} /></Field>
            </div>
            <Field label="Département">
              <select value={posForm.departmentId} onChange={(e) => setPosForm({ ...posForm, departmentId: e.target.value })} className={hrInputClass}>
                <option value="">— Aucun —</option>
                {workspace.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </Field>
            <Field label="Compétences requises"><input value={posForm.skills} onChange={(e) => setPosForm({ ...posForm, skills: e.target.value })} className={hrInputClass} /></Field>
            <Field label="Responsabilités clés"><textarea rows={2} value={posForm.responsibilities} onChange={(e) => setPosForm({ ...posForm, responsibilities: e.target.value })} className={hrTextareaClass} /></Field>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setModalKind(null)} className={hrBtnSecondary}>Annuler</button>
              <button type="submit" disabled={busy} className={hrBtnPrimary}>Créer</button>
            </div>
          </form>
        </HrModal>
      </div>
    );
  }

  // ==================== 6. EMPLOYÉS & FICHE EMPLOYÉ COMPLÈTE ====================
  if (section === 'employees') {
    const filtered = workspace.employees.filter((e) => {
      if (selectedSiteId !== 'all' && e.siteId !== selectedSiteId) return false;
      if (empStatusFilter !== 'all' && e.status !== empStatusFilter) return false;
      if (empDeptFilter !== 'all' && e.departmentId !== empDeptFilter) return false;
      if (empSearch.trim()) {
        const q = empSearch.toLowerCase();
        const hay = `${e.firstName} ${e.lastName} ${e.matricule} ${e.email} ${e.jobTitle}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return (
      <div className="space-y-5">
        <SectionHeader
          breadcrumb="Personnel / Employés & Stagiaires"
          title="Employés & Stagiaires"
          subtitle={`${filtered.length} dossier(s) enregistré(s) · Gestion complète de votre personnel, vos stagiaires et leur historique.`}
          actions={
            permissions.canManageEmployees && (
              <>
                <button type="button" onClick={() => { setImportPreview([]); setModalKind('import'); }} className={hrBtnSecondary}>
                  <Upload className="w-4 h-4" />
                  <span>Import CSV/XLSX</span>
                </button>
                <button type="button" onClick={() => openEditEmployeeModal(null)} className={hrBtnPrimary}>
                  <UserPlus className="w-4 h-4" />
                  <span>Nouvel employé / stagiaire</span>
                </button>
              </>
            )
          }
        />

        {/* Barre de filtres */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-[#6E7CA0] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={empSearch}
              onChange={(e) => setEmpSearch(e.target.value)}
              placeholder="Rechercher par matricule, nom, poste ou email..."
              className={`${hrInputClass} pl-9`}
            />
          </div>
          <select value={empDeptFilter} onChange={(e) => setEmpDeptFilter(e.target.value)} className="h-9 px-3 rounded-lg bg-[#090E22] border border-[#293451] text-xs text-[#F4F6FF]">
            <option value="all">Tous départements</option>
            {workspace.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
          <select value={empStatusFilter} onChange={(e) => setEmpStatusFilter(e.target.value)} className="h-9 px-3 rounded-lg bg-[#090E22] border border-[#293451] text-xs text-[#F4F6FF]">
            <option value="all">Tous statuts</option>
            {Object.entries(EMPLOYEE_STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
        </div>

        {/* Table employés */}
        <div className="rounded-xl bg-[#090E22] border border-[#293451] overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#10172D] border-b border-[#293451] text-[#A3AEC7] uppercase text-[11px]">
              <tr>
                <th className="px-4 py-3">Salarié / Stagiaire</th>
                <th className="px-4 py-3">Matricule</th>
                <th className="px-4 py-3">Poste & Département</th>
                <th className="px-4 py-3">Site</th>
                <th className="px-4 py-3">Statut</th>
                <th className="px-4 py-3">Accès portail</th>
                {permissions.canViewPayroll && <th className="px-4 py-3 text-right">Salaire base</th>}
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#293451]/70">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={permissions.canViewPayroll ? 8 : 7} className="px-4 py-10 text-center">
                    <div className="text-sm font-medium text-[#F4F6FF]">Aucun employé ni stagiaire enregistré</div>
                    <p className="text-xs text-[#6E7CA0] mt-1">
                      Ajoutez les membres de votre entreprise un par un ou importez votre liste Excel / CSV.
                    </p>
                  </td>
                </tr>
              ) : (
              filtered.map((emp) => {
                const st = EMPLOYEE_STATUS_LABELS[emp.status] || EMPLOYEE_STATUS_LABELS.active;
                const accessInfo = workspace.employeeAccessStatus?.[emp.id];
                const isLinked = Boolean(accessInfo?.linked || emp.userId);
                const hasPendingCode = Boolean(accessInfo?.hasPendingCode);
                return (
                  <tr key={emp.id} className="hover:bg-[#10172D]/60 transition-colors">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <EmployeeAvatar name={`${emp.firstName} ${emp.lastName}`} size="sm" />
                        <div>
                          <div className="font-semibold text-[#F4F6FF]">{emp.firstName} {emp.lastName}</div>
                          <div className="text-[11px] text-[#6E7CA0]">{emp.email || emp.phone || '—'}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-[#8DA0FF]">{emp.matricule}</td>
                    <td className="px-4 py-3">
                      <div className="text-[#F4F6FF]">{emp.jobTitle || '—'}</div>
                      <div className="text-[11px] text-[#6E7CA0]">{deptMap.get(emp.departmentId || '')?.name || '—'}</div>
                    </td>
                    <td className="px-4 py-3 text-[#A3AEC7]">{siteMap.get(emp.siteId || '')?.name || '—'}</td>
                    <td className="px-4 py-3"><StatusBadge label={st.label} tone={st.tone} /></td>
                    <td className="px-4 py-3">
                      {emp.status === 'suspended' ? (
                        <StatusBadge label="Accès bloqué" tone="error" />
                      ) : isLinked ? (
                        <StatusBadge label="Compte lié" tone="success" />
                      ) : hasPendingCode ? (
                        <StatusBadge label={`Code ${accessInfo?.codeHint || 'actif'}`} tone="warning" />
                      ) : (
                        <StatusBadge label="Non connecté" tone="neutral" />
                      )}
                    </td>
                    {permissions.canViewPayroll && (
                      <td className="px-4 py-3 text-right font-medium text-[#F4F6FF] tabular-nums">
                        {formatMoney(emp.baseSalary, emp.salaryCurrency || organization.currency)}
                      </td>
                    )}
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {permissions.canManageEmployees && (
                          <button
                            type="button"
                            onClick={() => openAccessModal(emp)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#435BFF]/15 border border-[#435BFF]/40 text-[#8DA0FF] hover:bg-[#435BFF]/25 hover:text-white cursor-pointer"
                            title="Gérer le code d'accès, la révocation ou le blocage"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            <span className="hidden xl:inline">Accès</span>
                          </button>
                        )}
                        <button type="button" onClick={() => openEmployeeDossier(emp)} className="px-2.5 py-1 rounded-md bg-[#151E38] border border-[#293451] text-[#8DA0FF] hover:text-white cursor-pointer">
                          Ouvrir
                        </button>
                        {permissions.canManageEmployees && (
                          <>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleToggleBlockEmployee(emp)}
                              className={`p-1.5 rounded-md border cursor-pointer ${
                                emp.status === 'suspended'
                                  ? 'bg-[#27C58A]/15 border-[#27C58A]/40 text-[#27C58A] hover:bg-[#27C58A]/25'
                                  : 'bg-[#10172D] border-[#293451] text-[#A3AEC7] hover:text-[#F3B64B]'
                              }`}
                              title={emp.status === 'suspended' ? 'Débloquer cet utilisateur' : 'Bloquer cet utilisateur'}
                            >
                              {emp.status === 'suspended' ? <Unlock className="w-3.5 h-3.5" /> : <Ban className="w-3.5 h-3.5" />}
                            </button>
                            <button type="button" onClick={() => openEditEmployeeModal(emp)} className="p-1.5 rounded-md bg-[#10172D] border border-[#293451] text-[#A3AEC7] hover:text-white cursor-pointer" title="Modifier">
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button type="button" onClick={() => setDeleteEmpTarget(emp)} className="p-1.5 rounded-md bg-[#10172D] border border-[#293451] text-[#6E7CA0] hover:text-[#F16B78] cursor-pointer" title="Supprimer">
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
              )}
            </tbody>
          </table>
        </div>

        {/* Modale Code d'accès & Contrôle de sécurité Portail Employé / Stagiaire */}
        <HrModal
          open={Boolean(accessEmpTarget)}
          onClose={() => { setAccessEmpTarget(null); setGeneratedAccessCode(null); }}
          title="Accès & Sécurité Portail Collaborateur"
          subtitle={accessEmpTarget ? `${accessEmpTarget.firstName} ${accessEmpTarget.lastName} · ${accessEmpTarget.matricule}` : ''}
        >
          {accessEmpTarget && (() => {
            const liveEmp = empMap.get(accessEmpTarget.id) || accessEmpTarget;
            const st = workspace.employeeAccessStatus?.[liveEmp.id];
            const isBlocked = liveEmp.status === 'suspended';
            const isLinked = Boolean(st?.linked || liveEmp.userId);
            const hasPending = Boolean(st?.hasPendingCode);
            const formatTsFr = (ts: number) =>
              new Date(ts).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });
            const inviteMessage = generatedAccessCode
              ? `Bonjour ${liveEmp.firstName},\nVoici votre code personnel unique pour rejoindre l'espace ${organization.name} sur StudyHR :\n\nEntreprise à rechercher : ${organization.name}\nCode personnel : ${generatedAccessCode.code}\n\nComment vous connecter :\n1. Ouvrez StudyHR puis choisissez « Rejoindre mon entreprise »\n2. Recherchez « ${organization.name} » et sélectionnez-la\n3. Saisissez votre code ci-dessus (valide jusqu'au ${formatTsFr(generatedAccessCode.expiresAt)}).\n\nVotre compte sera lié une seule fois pour pointer vos présences et suivre vos congés.`
              : '';
            return (
              <div className="space-y-4 text-xs">
                <div className="p-3.5 rounded-xl bg-[#10172D] border border-[#293451] flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-[#6E7CA0]">État de connexion actuel</div>
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      {isBlocked ? (
                        <StatusBadge label="Utilisateur bloqué" tone="error" />
                      ) : isLinked ? (
                        <StatusBadge label="Compte lié et actif" tone="success" />
                      ) : hasPending ? (
                        <StatusBadge label={`Code en attente (${st?.codeHint || 'actif'})`} tone="warning" />
                      ) : (
                        <StatusBadge label="Non encore connecté" tone="neutral" />
                      )}
                    </div>
                    {!isBlocked && hasPending && st?.codeExpiresAt && !isLinked && (
                      <div className="text-[11px] text-[#6E7CA0] mt-1">
                        Expire le {formatTsFr(st.codeExpiresAt)}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {(isLinked || hasPending) && !isBlocked && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleRevokeAccess}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F16B78]/15 border border-[#F16B78]/40 text-[#F16B78] hover:bg-[#F16B78]/25 font-medium cursor-pointer"
                      >
                        <UserX className="w-3.5 h-3.5" />
                        <span>Révoquer le lien</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleToggleBlockEmployee(liveEmp)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-medium cursor-pointer ${
                        isBlocked
                          ? 'bg-[#27C58A]/15 border-[#27C58A]/45 text-[#27C58A] hover:bg-[#27C58A]/25'
                          : 'bg-[#F3B64B]/15 border-[#F3B64B]/45 text-[#F3B64B] hover:bg-[#F3B64B]/25'
                      }`}
                    >
                      {isBlocked ? <Unlock className="w-3.5 h-3.5" /> : <Ban className="w-3.5 h-3.5" />}
                      <span>{isBlocked ? 'Débloquer' : 'Bloquer'}</span>
                    </button>
                  </div>
                </div>

                {isBlocked ? (
                  <div className="p-4 rounded-xl bg-[#F16B78]/10 border border-[#F16B78]/35 space-y-2">
                    <div className="font-semibold text-[#F16B78]">Cet utilisateur est actuellement bloqué</div>
                    <p className="text-[#A3AEC7] leading-relaxed">
                      Son accès au portail employé est coupé immédiatement et ses codes en attente ont été annulés. Son dossier RH est conservé intact. Cliquez sur « Débloquer » ci-dessus pour réactiver son compte ou lui générer un nouveau code.
                    </p>
                  </div>
                ) : generatedAccessCode ? (
                  <div className="p-4 rounded-xl bg-[#050817] border border-[#27C58A]/45 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] uppercase tracking-wider font-semibold text-[#27C58A]">
                        Code personnel unique
                      </span>
                      <span className="text-[11px] text-[#A3AEC7]">
                        Valide jusqu'au {formatTsFr(generatedAccessCode.expiresAt)}
                      </span>
                    </div>
                    <div className="p-3.5 rounded-lg bg-[#10172D] border border-[#293451] text-center font-mono text-lg sm:text-xl font-bold tracking-[0.16em] text-[#F4F6FF] select-all break-all">
                      {generatedAccessCode.code}
                    </div>
                    <p className="text-[11px] text-[#F3B64B]">
                      Ce code unique n'est affiché qu'une seule fois et ne sera jamais attribué à personne d'autre. Indiquez à {liveEmp.firstName} de rechercher « {organization.name} » puis de saisir ce code.
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => copyTextSafe(generatedAccessCode.code, 'code')}
                        className={hrBtnSecondary}
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>{copiedLabel === 'code' ? 'Code copié !' : 'Copier le code'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => copyTextSafe(inviteMessage, 'invite')}
                        className={hrBtnPrimary}
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>{copiedLabel === 'invite' ? 'Message copié !' : "Copier l'invitation complète"}</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <p className="text-[#A3AEC7] leading-relaxed">
                      Générez ou modifiez le code personnel unique de <strong className="text-[#F4F6FF]">{liveEmp.firstName} {liveEmp.lastName}</strong>. Lorsqu'il recherchera « <strong className="text-[#F4F6FF]">{organization.name}</strong> » et saisira ce code, son compte sera lié définitivement à son dossier.
                    </p>
                    <Field label="Durée de validité du code">
                      <select
                        value={accessCodeDays}
                        onChange={(e) => setAccessCodeDays(Number(e.target.value))}
                        className={hrInputClass}
                      >
                        <option value={3}>3 jours</option>
                        <option value={7}>7 jours (recommandé)</option>
                        <option value={14}>14 jours</option>
                        <option value={30}>30 jours</option>
                      </select>
                    </Field>
                    {isLinked && (
                      <label className="flex items-start gap-2 p-3 rounded-lg bg-[#F3B64B]/10 border border-[#F3B64B]/30 text-[#F3B64B] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={resetExistingLink}
                          onChange={(e) => setResetExistingLink(e.target.checked)}
                          className="mt-0.5"
                        />
                        <span>
                          Ce collaborateur a déjà un compte lié. Cocher cette case pour délier l'ancien compte et émettre un nouveau code.
                        </span>
                      </label>
                    )}
                    <div className="flex justify-end gap-2 pt-1">
                      <button type="button" onClick={() => setAccessEmpTarget(null)} className={hrBtnSecondary}>
                        Fermer
                      </button>
                      <button
                        type="button"
                        disabled={busy || (isLinked && !resetExistingLink)}
                        onClick={handleGenerateAccessCode}
                        className={hrBtnPrimary}
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                        <span>{busy ? 'Génération...' : hasPending ? 'Remplacer par un nouveau code' : "Générer un code d'accès"}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}
        </HrModal>

        {/* Modale Confirmation Suppression Employé */}
        <HrModal
          open={Boolean(deleteEmpTarget)}
          onClose={() => setDeleteEmpTarget(null)}
          title="Supprimer ce dossier ?"
          subtitle={deleteEmpTarget ? `${deleteEmpTarget.firstName} ${deleteEmpTarget.lastName} (${deleteEmpTarget.matricule})` : ''}
        >
          {deleteEmpTarget && (
            <div className="space-y-4 text-xs text-[#A3AEC7]">
              <p>
                Cette action retirera définitivement ce dossier de votre entreprise ainsi que ses contrats, congés et pointages associés.
              </p>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setDeleteEmpTarget(null)} className={hrBtnSecondary}>
                  Annuler
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await studyHrApi.deleteEmployee(tenantId, deleteEmpTarget.id);
                      setDeleteEmpTarget(null);
                      onToast('Dossier supprimé.', 'info');
                      await onRefresh();
                    } catch (err: any) {
                      onToast(err?.message || 'Suppression impossible.', 'error');
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className={hrBtnDanger}
                >
                  {busy ? 'Suppression...' : 'Supprimer définitivement'}
                </button>
              </div>
            </div>
          )}
        </HrModal>

        {/* Modale Fiche Employé Complète (8 onglets conformes §7) */}
        <HrModal
          open={Boolean(selectedEmp)}
          onClose={() => setSelectedEmp(null)}
          title={selectedEmp ? `${selectedEmp.firstName} ${selectedEmp.lastName} · ${selectedEmp.matricule}` : ''}
          subtitle={selectedEmp?.jobTitle || 'Dossier salarié'}
          maxWidth="max-w-3xl"
        >
          {selectedEmp && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-1.5 border-b border-[#293451] pb-3">
                {[
                  { id: 'summary', label: 'Résumé' },
                  { id: 'personal', label: 'Données perso' },
                  { id: 'org', label: 'Poste & Rattachement' },
                  { id: 'contracts', label: 'Contrats' },
                  { id: 'salary', label: 'Rémunération' },
                  { id: 'docs', label: 'Documents' },
                  { id: 'history', label: 'Historique' },
                  ...(permissions.canManageEmployees ? [{ id: 'notes', label: 'Notes RH privées' }] : []),
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setEmpTab(t.id as any)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                      empTab === t.id
                        ? 'bg-[#435BFF] text-white'
                        : 'bg-[#10172D] text-[#A3AEC7] hover:text-white border border-[#293451]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {empTab === 'summary' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded-lg bg-[#10172D] border border-[#293451]">
                    <div className="text-[#6E7CA0]">Statut & Mode</div>
                    <div className="mt-1 flex items-center gap-2">
                      <StatusBadge label={EMPLOYEE_STATUS_LABELS[selectedEmp.status]?.label || selectedEmp.status} tone={EMPLOYEE_STATUS_LABELS[selectedEmp.status]?.tone || 'neutral'} />
                      <span className="text-[#A3AEC7] uppercase">{selectedEmp.workMode}</span>
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-[#10172D] border border-[#293451]">
                    <div className="text-[#6E7CA0]">Date d'embauche / Fin d'essai</div>
                    <div className="mt-1 text-[#F4F6FF] font-medium">
                      {formatDateFr(selectedEmp.hireDate)} · Essai : {formatDateFr(selectedEmp.probationEndDate)}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-[#10172D] border border-[#293451]">
                    <div className="text-[#6E7CA0]">Email & Téléphone</div>
                    <div className="mt-1 text-[#F4F6FF]">{selectedEmp.email || '—'} · {selectedEmp.phone || '—'}</div>
                  </div>
                  <div className="p-3 rounded-lg bg-[#10172D] border border-[#293451]">
                    <div className="text-[#6E7CA0]">Manager direct</div>
                    <div className="mt-1 text-[#F4F6FF]">
                      {selectedEmp.managerEmployeeId && empMap.get(selectedEmp.managerEmployeeId)
                        ? `${empMap.get(selectedEmp.managerEmployeeId)!.firstName} ${empMap.get(selectedEmp.managerEmployeeId)!.lastName}`
                        : 'Direction / Non assigné'}
                    </div>
                  </div>
                </div>
              )}

              {empTab === 'personal' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded-lg bg-[#10172D] border border-[#293451]"><span className="text-[#6E7CA0] block">Date de naissance</span><span className="text-[#F4F6FF]">{formatDateFr(selectedEmp.birthDate)}</span></div>
                  <div className="p-3 rounded-lg bg-[#10172D] border border-[#293451]"><span className="text-[#6E7CA0] block">Pièce d'identité / N° National</span><span className="text-[#F4F6FF]">{selectedEmp.nationalId || 'Accès restreint ou non renseigné'}</span></div>
                  <div className="p-3 rounded-lg bg-[#10172D] border border-[#293451]"><span className="text-[#6E7CA0] block">Adresse</span><span className="text-[#F4F6FF]">{selectedEmp.address || '—'}</span></div>
                  <div className="p-3 rounded-lg bg-[#10172D] border border-[#293451]"><span className="text-[#6E7CA0] block">Contact d'urgence</span><span className="text-[#F4F6FF]">{selectedEmp.emergencyContactName || '—'} ({selectedEmp.emergencyContactPhone || '—'})</span></div>
                </div>
              )}

              {empTab === 'org' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded-lg bg-[#10172D] border border-[#293451]"><span className="text-[#6E7CA0] block">Société</span><span className="text-[#F4F6FF]">{compMap.get(selectedEmp.companyId || '')?.name || organization.name}</span></div>
                  <div className="p-3 rounded-lg bg-[#10172D] border border-[#293451]"><span className="text-[#6E7CA0] block">Site</span><span className="text-[#F4F6FF]">{siteMap.get(selectedEmp.siteId || '')?.name || '—'}</span></div>
                  <div className="p-3 rounded-lg bg-[#10172D] border border-[#293451]"><span className="text-[#6E7CA0] block">Département</span><span className="text-[#F4F6FF]">{deptMap.get(selectedEmp.departmentId || '')?.name || '—'}</span></div>
                  <div className="p-3 rounded-lg bg-[#10172D] border border-[#293451]"><span className="text-[#6E7CA0] block">Poste occupé</span><span className="text-[#F4F6FF]">{selectedEmp.jobTitle || '—'}</span></div>
                </div>
              )}

              {empTab === 'contracts' && (
                <div className="space-y-2 text-xs">
                  {workspace.contracts.filter((c) => c.employeeId === selectedEmp.id).length === 0 ? (
                    <p className="text-[#6E7CA0]">Aucun contrat rattaché à ce dossier.</p>
                  ) : (
                    workspace.contracts.filter((c) => c.employeeId === selectedEmp.id).map((c) => (
                      <div key={c.id} className="p-3 rounded-lg bg-[#10172D] border border-[#293451] flex items-center justify-between gap-2">
                        <div>
                          <div className="font-semibold text-[#F4F6FF]">{c.title} (v{c.version})</div>
                          <div className="text-[#A3AEC7]">{c.contractType} · Début {formatDateFr(c.startDate)} {c.endDate ? `→ Fin ${formatDateFr(c.endDate)}` : ''}</div>
                        </div>
                        <StatusBadge label={c.status} tone={c.status === 'active' ? 'success' : 'neutral'} />
                      </div>
                    ))
                  )}
                </div>
              )}

              {empTab === 'salary' && (
                <div className="p-4 rounded-xl bg-[#10172D] border border-[#293451] space-y-2 text-xs">
                  {selectedEmp.baseSalary === null ? (
                    <div className="flex items-center gap-2 text-[#F3B64B]">
                      <Shield className="w-4 h-4 shrink-0" />
                      <span>Accès confidentiel restreint : votre rôle ne permet pas de consulter la rémunération détaillée de ce collaborateur.</span>
                    </div>
                  ) : (
                    <>
                      <div className="text-[#6E7CA0]">Salaire de base ({selectedEmp.payPeriodicity || 'mensuel'})</div>
                      <div className="text-xl font-semibold text-[#F4F6FF]">{formatMoney(selectedEmp.baseSalary, selectedEmp.salaryCurrency || organization.currency)}</div>
                      {selectedEmp.bankIban && <div className="text-[#A3AEC7]">RIB / IBAN : <span className="font-mono text-[#F4F6FF]">{selectedEmp.bankIban}</span></div>}
                    </>
                  )}
                </div>
              )}

              {empTab === 'docs' && (
                <div className="space-y-2 text-xs">
                  {workspace.documents.filter((d) => d.employeeId === selectedEmp.id).length === 0 ? (
                    <p className="text-[#6E7CA0]">Aucun document stocké pour ce collaborateur.</p>
                  ) : (
                    workspace.documents.filter((d) => d.employeeId === selectedEmp.id).map((d) => (
                      <div key={d.id} className="p-3 rounded-lg bg-[#10172D] border border-[#293451] flex items-center justify-between gap-2">
                        <div>
                          <div className="font-medium text-[#F4F6FF]">{d.title}</div>
                          <div className="text-[11px] text-[#6E7CA0]">{d.fileName} · {(d.sizeBytes / 1024).toFixed(1)} Ko</div>
                        </div>
                        {d.downloadUrl && isSafeDownloadUrl(d.downloadUrl) && (
                          <a href={d.downloadUrl} target="_blank" rel="noopener noreferrer" className={hrBtnSecondary}>
                            <Download className="w-3.5 h-3.5" />
                            <span>Télécharger</span>
                          </a>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}

              {empTab === 'history' && (
                <div className="space-y-2 text-xs">
                  {empHistory.length === 0 ? (
                    <p className="text-[#6E7CA0]">Aucun événement d'historique enregistré.</p>
                  ) : (
                    empHistory.map((h) => (
                      <div key={h.id} className="p-3 rounded-lg bg-[#10172D] border border-[#293451] flex items-start justify-between gap-3">
                        <div>
                          <div className="font-semibold text-[#F4F6FF] flex items-center gap-1.5">
                            <History className="w-3.5 h-3.5 text-[#8DA0FF]" />
                            <span>{h.changeType}</span>
                          </div>
                          <div className="text-[#A3AEC7] mt-0.5">
                            {h.previousValue ? `${h.previousValue} → ` : ''}<strong className="text-[#F4F6FF]">{h.newValue}</strong>
                          </div>
                          {h.reason && <div className="text-[11px] text-[#6E7CA0] mt-0.5">Motif : {h.reason} · Par {h.actorName}</div>}
                        </div>
                        <span className="text-[11px] text-[#6E7CA0] shrink-0">{formatDateFr(h.effectiveDate)}</span>
                      </div>
                    ))
                  )}
                </div>
              )}

              {empTab === 'notes' && permissions.canManageEmployees && (
                <div className="p-4 rounded-xl bg-[#10172D] border border-[#293451] text-xs text-[#F4F6FF] whitespace-pre-wrap">
                  {selectedEmp.hrConfidentialNotes || 'Aucune note confidentielle RH enregistrée.'}
                </div>
              )}
            </div>
          )}
        </HrModal>

        {/* Modale Création / Modification Employé */}
        <HrModal
          open={modalKind === 'employee'}
          onClose={() => setModalKind(null)}
          title={editingEmpId ? 'Modifier le dossier employé' : 'Créer un dossier employé'}
          subtitle="Toute modification de poste, service, manager, statut ou salaire est historisée."
          maxWidth="max-w-2xl"
        >
          <form onSubmit={handleSaveEmployee} className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Field label="Prénom" required><input required value={empForm.firstName} onChange={(e) => setEmpForm({ ...empForm, firstName: e.target.value })} className={hrInputClass} /></Field>
              <Field label="Nom" required><input required value={empForm.lastName} onChange={(e) => setEmpForm({ ...empForm, lastName: e.target.value })} className={hrInputClass} /></Field>
              <Field label="Matricule" hint="Auto si vide"><input value={empForm.matricule} onChange={(e) => setEmpForm({ ...empForm, matricule: e.target.value })} placeholder="EMP-0002" className={hrInputClass} /></Field>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Field label="Email pro"><input type="email" value={empForm.email} onChange={(e) => setEmpForm({ ...empForm, email: e.target.value })} className={hrInputClass} /></Field>
              <Field label="Téléphone"><input value={empForm.phone} onChange={(e) => setEmpForm({ ...empForm, phone: e.target.value })} className={hrInputClass} /></Field>
              <Field label="Date naissance"><input type="date" value={empForm.birthDate} onChange={(e) => setEmpForm({ ...empForm, birthDate: e.target.value })} className={hrInputClass} /></Field>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Field label="Intitulé de poste"><input value={empForm.jobTitle} onChange={(e) => setEmpForm({ ...empForm, jobTitle: e.target.value })} className={hrInputClass} /></Field>
              <Field label="Département">
                <select value={empForm.departmentId} onChange={(e) => setEmpForm({ ...empForm, departmentId: e.target.value })} className={hrInputClass}>
                  <option value="">— Aucun —</option>
                  {workspace.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </Field>
              <Field label="Site">
                <select value={empForm.siteId} onChange={(e) => setEmpForm({ ...empForm, siteId: e.target.value })} className={hrInputClass}>
                  <option value="">— Aucun —</option>
                  {workspace.sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </Field>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Field label="Fiche de poste (Budget)">
                <select value={empForm.positionId} onChange={(e) => setEmpForm({ ...empForm, positionId: e.target.value })} className={hrInputClass}>
                  <option value="">— Aucune —</option>
                  {workspace.positions.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
                </select>
              </Field>
              <Field label="Manager direct">
                <select value={empForm.managerEmployeeId} onChange={(e) => setEmpForm({ ...empForm, managerEmployeeId: e.target.value })} className={hrInputClass}>
                  <option value="">— Direction —</option>
                  {workspace.employees.filter((e) => e.id !== editingEmpId).map((em) => <option key={em.id} value={em.id}>{em.firstName} {em.lastName}</option>)}
                </select>
              </Field>
              <Field label="Statut">
                <select value={empForm.status} onChange={(e) => setEmpForm({ ...empForm, status: e.target.value })} className={hrInputClass}>
                  {Object.entries(EMPLOYEE_STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                </select>
              </Field>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Field label="Date d'entrée"><input type="date" value={empForm.hireDate} onChange={(e) => setEmpForm({ ...empForm, hireDate: e.target.value })} className={hrInputClass} /></Field>
              <Field label="Fin période d'essai"><input type="date" value={empForm.probationEndDate} onChange={(e) => setEmpForm({ ...empForm, probationEndDate: e.target.value })} className={hrInputClass} /></Field>
              <Field label="Mode de travail">
                <select value={empForm.workMode} onChange={(e) => setEmpForm({ ...empForm, workMode: e.target.value })} className={hrInputClass}>
                  <option value="onsite">Présentiel</option>
                  <option value="hybrid">Hybride</option>
                  <option value="remote">Télétravail</option>
                </select>
              </Field>
            </div>
            {(permissions.canViewPayroll || permissions.canManagePayroll) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-lg bg-[#10172D] border border-[#293451]">
                <Field label={`Salaire mensuel brut (${organization.currency})`}>
                  <input type="number" min={0} value={empForm.baseSalary} onChange={(e) => setEmpForm({ ...empForm, baseSalary: e.target.value })} className={hrInputClass} />
                </Field>
                {permissions.canManagePayroll && (
                  <Field label="RIB / IBAN (accès paie strict)">
                    <input value={empForm.bankIban} onChange={(e) => setEmpForm({ ...empForm, bankIban: e.target.value })} className={hrInputClass} />
                  </Field>
                )}
              </div>
            )}
            <Field label="Notes RH confidentielles (accès restreint RH)">
              <textarea rows={2} value={empForm.hrConfidentialNotes} onChange={(e) => setEmpForm({ ...empForm, hrConfidentialNotes: e.target.value })} className={hrTextareaClass} />
            </Field>
            {!editingEmpId && (
              <div className="p-3.5 rounded-xl bg-[#10172D] border border-[#27C58A]/35 space-y-2.5 text-xs">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(empForm.generateAccessCode)}
                    onChange={(e) => setEmpForm({ ...empForm, generateAccessCode: e.target.checked })}
                    className="mt-0.5 accent-[#27C58A]"
                  />
                  <div>
                    <div className="font-semibold text-[#F4F6FF] flex items-center gap-1.5">
                      <KeyRound className="w-3.5 h-3.5 text-[#27C58A]" />
                      <span>Générer immédiatement un code d'accès personnel unique</span>
                    </div>
                    <p className="text-[11px] text-[#A3AEC7] mt-0.5">
                      Le code s'affichera dès la création pour permettre au collaborateur de rejoindre « {organization.name} ». Vous pourrez toujours le modifier, le révoquer ou bloquer l'utilisateur ensuite.
                    </p>
                  </div>
                </label>
                {empForm.generateAccessCode && (
                  <div className="pl-6 max-w-xs">
                    <Field label="Validité du code initial">
                      <select
                        value={empForm.accessCodeValidDays || 7}
                        onChange={(e) => setEmpForm({ ...empForm, accessCodeValidDays: Number(e.target.value) })}
                        className={hrInputClass}
                      >
                        <option value={3}>3 jours</option>
                        <option value={7}>7 jours (recommandé)</option>
                        <option value={14}>14 jours</option>
                        <option value={30}>30 jours</option>
                      </select>
                    </Field>
                  </div>
                )}
              </div>
            )}
            {editingEmpId && (
              <Field label="Motif de la modification (journal historique)">
                <input value={empForm.changeReason} onChange={(e) => setEmpForm({ ...empForm, changeReason: e.target.value })} placeholder="Ex : Promotion interne, changement de service..." className={hrInputClass} />
              </Field>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setModalKind(null)} className={hrBtnSecondary}>Annuler</button>
              <button type="submit" disabled={busy} className={hrBtnPrimary}>{busy ? 'Enregistrement...' : 'Enregistrer'}</button>
            </div>
          </form>
        </HrModal>

        {/* Modale Import CSV / XLSX */}
        <HrModal open={modalKind === 'import'} onClose={() => setModalKind(null)} title="Importer des employés (CSV / XLSX)" subtitle="Colonnes reconnues : Matricule, Prenom, Nom, Email, Telephone, Poste, DateEntree">
          <div className="space-y-4">
            <input type="file" accept=".csv,.xlsx,.xls" onChange={handleImportFile} className="block w-full text-xs text-[#A3AEC7] file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-[#435BFF] file:text-white file:cursor-pointer" />
            {importPreview.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs text-[#27C58A] font-medium">{importPreview.length} ligne(s) prête(s) — les doublons d'email/matricule seront automatiquement écartés.</div>
                <div className="max-h-48 overflow-y-auto rounded-lg border border-[#293451] bg-[#050817] p-2 text-[11px] space-y-1">
                  {importPreview.slice(0, 15).map((r, i) => (
                    <div key={i} className="flex justify-between gap-2 text-[#A3AEC7] border-b border-[#293451]/40 pb-1">
                      <span className="text-[#F4F6FF] font-medium">{r.firstName} {r.lastName}</span>
                      <span>{r.jobTitle || '—'} · {r.email || '—'}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setModalKind(null)} className={hrBtnSecondary}>Annuler</button>
              <button type="button" disabled={busy || importPreview.length === 0} onClick={handleConfirmImport} className={hrBtnPrimary}>
                {busy ? 'Import en cours...' : `Valider l'import (${importPreview.length})`}
              </button>
            </div>
          </div>
        </HrModal>
      </div>
    );
  }

  // ==================== 7. CONTRATS & AVENANTS VERSIONNÉS ====================
  if (section === 'contracts') {
    return (
      <div className="space-y-5">
        <SectionHeader
          breadcrumb="Personnel / Contrats & Avenants"
          title="Contrats de travail & Avenants"
          subtitle="Gestion complète CDI, CDD, stages, alternances et avenants versionnés conservant l'historique."
          actions={
            permissions.canManageEmployees && (
              <button
                type="button"
                onClick={() => {
                  setCtrForm({ ...ctrForm, parentContractId: '', employeeId: workspace.employees[0]?.id || '', title: 'Contrat de travail CDI' });
                  setModalKind('contract');
                }}
                className={hrBtnPrimary}
              >
                <FilePlus2 className="w-4 h-4" />
                <span>Nouveau contrat</span>
              </button>
            )
          }
        />

        {workspace.contracts.length === 0 ? (
          <EmptyState icon={<FileText className="w-6 h-6" />} title="Aucun contrat enregistré" description="Créez des contrats et avenants pour suivre automatiquement les périodes d'essai et échéances." />
        ) : (
          <div className="rounded-xl bg-[#090E22] border border-[#293451] overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#10172D] border-b border-[#293451] text-[#A3AEC7] uppercase text-[11px]">
                <tr>
                  <th className="px-4 py-3">Salarié</th>
                  <th className="px-4 py-3">Contrat & Version</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Période</th>
                  {permissions.canViewPayroll && <th className="px-4 py-3 text-right">Rémunération</th>}
                  <th className="px-4 py-3">Statut</th>
                  <th className="px-4 py-3 text-right">Avenant</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#293451]/70">
                {workspace.contracts.map((c) => {
                  const emp = empMap.get(c.employeeId);
                  return (
                    <tr key={c.id} className="hover:bg-[#10172D]/60">
                      <td className="px-4 py-3 font-semibold text-[#F4F6FF]">{emp ? `${emp.firstName} ${emp.lastName}` : '—'}</td>
                      <td className="px-4 py-3">
                        <div className="text-[#F4F6FF]">{c.title}</div>
                        <div className="text-[11px] text-[#6E7CA0]">Version v{c.version} {c.parentContractId ? '· Avenant' : '· Contrat initial'}</div>
                      </td>
                      <td className="px-4 py-3"><StatusBadge label={c.contractType} tone="info" /></td>
                      <td className="px-4 py-3 text-[#A3AEC7]">
                        {formatDateFr(c.startDate)} {c.endDate ? `→ ${formatDateFr(c.endDate)}` : '· Indéterminée'}
                      </td>
                      {permissions.canViewPayroll && (
                        <td className="px-4 py-3 text-right font-medium text-[#F4F6FF] tabular-nums">
                          {formatMoney(c.salaryGross, c.currency)}
                        </td>
                      )}
                      <td className="px-4 py-3"><StatusBadge label={c.status} tone={c.status === 'active' ? 'success' : c.status === 'amended' ? 'violet' : 'neutral'} /></td>
                      <td className="px-4 py-3 text-right">
                        {permissions.canManageEmployees && c.status === 'active' && (
                          <button
                            type="button"
                            onClick={() => {
                              setCtrForm({
                                employeeId: c.employeeId, parentContractId: c.parentContractId || c.id,
                                contractType: c.contractType, title: `Avenant — ${c.title}`,
                                startDate: new Date().toISOString().slice(0, 10), endDate: c.endDate,
                                probationEndDate: '', workHoursPerWeek: c.workHoursPerWeek, workLocation: c.workLocation,
                                salaryGross: c.salaryGross ?? '', currency: c.currency, benefits: c.benefits, signatories: c.signatories, notes: '',
                              });
                              setModalKind('contract');
                            }}
                            className="px-2.5 py-1 rounded-md bg-[#151E38] border border-[#293451] text-[#8DA0FF] hover:text-white cursor-pointer"
                          >
                            + Avenant
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <HrModal open={modalKind === 'contract'} onClose={() => setModalKind(null)} title={ctrForm.parentContractId ? 'Créer un avenant versionné' : 'Nouveau contrat de travail'}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              try {
                await studyHrApi.createContract(tenantId, ctrForm);
                setModalKind(null);
                onToast(ctrForm.parentContractId ? 'Avenant enregistré (version antérieure conservée).' : 'Contrat créé.', 'success');
                await onRefresh();
              } catch (err: any) {
                onToast(err?.message || 'Erreur.', 'error');
              } finally { setBusy(false); }
            }}
            className="space-y-3"
          >
            <Field label="Salarié" required>
              <select required value={ctrForm.employeeId} onChange={(e) => setCtrForm({ ...ctrForm, employeeId: e.target.value })} className={hrInputClass} disabled={Boolean(ctrForm.parentContractId)}>
                {workspace.employees.map((em) => <option key={em.id} value={em.id}>{em.firstName} {em.lastName} ({em.matricule})</option>)}
              </select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Type de contrat">
                <select value={ctrForm.contractType} onChange={(e) => setCtrForm({ ...ctrForm, contractType: e.target.value })} className={hrInputClass}>
                  <option value="CDI">CDI</option>
                  <option value="CDD">CDD</option>
                  <option value="stage">Stage</option>
                  <option value="alternance">Alternance</option>
                  <option value="interim">Intérim</option>
                  <option value="prestation">Prestation</option>
                </select>
              </Field>
              <Field label="Intitulé" required><input required value={ctrForm.title} onChange={(e) => setCtrForm({ ...ctrForm, title: e.target.value })} className={hrInputClass} /></Field>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Date d'effet" required><input type="date" required value={ctrForm.startDate} onChange={(e) => setCtrForm({ ...ctrForm, startDate: e.target.value })} className={hrInputClass} /></Field>
              <Field label="Date de fin"><input type="date" value={ctrForm.endDate} onChange={(e) => setCtrForm({ ...ctrForm, endDate: e.target.value })} className={hrInputClass} /></Field>
              <Field label="Heures / sem."><input type="number" value={ctrForm.workHoursPerWeek} onChange={(e) => setCtrForm({ ...ctrForm, workHoursPerWeek: Number(e.target.value) })} className={hrInputClass} /></Field>
            </div>
            {permissions.canViewPayroll && (
              <Field label={`Rémunération brute (${ctrForm.currency})`}>
                <input type="number" value={ctrForm.salaryGross} onChange={(e) => setCtrForm({ ...ctrForm, salaryGross: e.target.value })} className={hrInputClass} />
              </Field>
            )}
            <Field label="Motif / clauses particulières"><textarea rows={2} value={ctrForm.notes} onChange={(e) => setCtrForm({ ...ctrForm, notes: e.target.value })} className={hrTextareaClass} /></Field>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setModalKind(null)} className={hrBtnSecondary}>Annuler</button>
              <button type="submit" disabled={busy} className={hrBtnPrimary}>Enregistrer</button>
            </div>
          </form>
        </HrModal>
      </div>
    );
  }

  // ==================== 8. COFFRE DOCUMENTAIRE PRIVÉ ====================
  if (section === 'documents') {
    return (
      <div className="space-y-5">
        <SectionHeader
          breadcrumb="Personnel / Documents RH"
          title="Coffre documentaire privé"
          subtitle="Classement confidentiel des contrats, attestations et documents internes de votre entreprise."
          actions={
            <button type="button" onClick={() => setModalKind('document')} className={hrBtnPrimary}>
              <Upload className="w-4 h-4" />
              <span>Déposer un document</span>
            </button>
          }
        />

        {workspace.documents.length === 0 ? (
          <EmptyState icon={<FolderLock className="w-6 h-6" />} title="Coffre documentaire vide" description="Déposez vos contrats signés, justificatifs, attestations ou règlements internes dans l'espace privé de votre entreprise." />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {workspace.documents.map((doc) => {
              const cls = DOC_CLASS_LABELS[doc.classification] || DOC_CLASS_LABELS.standard;
              const emp = doc.employeeId ? empMap.get(doc.employeeId) : null;
              return (
                <div key={doc.id} className="rounded-xl bg-[#090E22] border border-[#293451] p-4 flex flex-col justify-between gap-3">
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-sm font-semibold text-[#F4F6FF] line-clamp-1">{doc.title}</div>
                      <StatusBadge label={cls.label} tone={cls.tone} />
                    </div>
                    <div className="text-xs text-[#A3AEC7] truncate">{doc.fileName}</div>
                    <div className="text-[11px] text-[#6E7CA0]">
                      {emp ? `${emp.firstName} ${emp.lastName}` : 'Document entreprise'} · {(doc.sizeBytes / 1024).toFixed(1)} Ko
                      {doc.expiresAt ? ` · Expire le ${formatDateFr(doc.expiresAt)}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-[#293451]/70">
                    {doc.downloadUrl && isSafeDownloadUrl(doc.downloadUrl) ? (
                      <a href={doc.downloadUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-xs font-medium text-[#8DA0FF] hover:text-white">
                        <Download className="w-3.5 h-3.5" />
                        <span>Télécharger</span>
                      </a>
                    ) : (
                      <span className="text-[11px] text-[#6E7CA0]">Accès restreint</span>
                    )}
                    {permissions.canManageEmployees && (
                      <button
                        type="button"
                        onClick={async () => {
                          await studyHrApi.deleteDocument(tenantId, doc.id);
                          onToast('Document supprimé du coffre.', 'info');
                          await onRefresh();
                        }}
                        className="text-[#6E7CA0] hover:text-[#F16B78] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <HrModal open={modalKind === 'document'} onClose={() => setModalKind(null)} title="Déposer un document dans le coffre privé" subtitle="Formats acceptés : PDF, PNG, JPG, WEBP, DOCX, XLSX, CSV, TXT (max 8 Mo)">
          <form onSubmit={handleUploadDocument} className="space-y-3">
            <Field label="Fichier" required>
              <input type="file" required onChange={handleDocFileChange} className="block w-full text-xs text-[#A3AEC7] file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-[#435BFF] file:text-white file:cursor-pointer" />
            </Field>
            <Field label="Titre du document" required><input required value={docForm.title} onChange={(e) => setDocForm({ ...docForm, title: e.target.value })} className={hrInputClass} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Niveau de confidentialité">
                <select value={docForm.classification} onChange={(e) => setDocForm({ ...docForm, classification: e.target.value as DocumentClassification })} className={hrInputClass}>
                  <option value="standard">Standard</option>
                  <option value="hr_confidential">Confidentiel RH</option>
                  <option value="highly_confidential">Très confidentiel</option>
                  <option value="payroll">Rémunération / Paie</option>
                  <option value="medical">Justificatif médical</option>
                </select>
              </Field>
              <Field label="Collaborateur concerné">
                <select value={docForm.employeeId} onChange={(e) => setDocForm({ ...docForm, employeeId: e.target.value })} className={hrInputClass}>
                  <option value="">Document général entreprise</option>
                  {workspace.employees.map((em) => <option key={em.id} value={em.id}>{em.firstName} {em.lastName}</option>)}
                </select>
              </Field>
            </div>
            <Field label="Date d'expiration (optionnel)"><input type="date" value={docForm.expiresAt} onChange={(e) => setDocForm({ ...docForm, expiresAt: e.target.value })} className={hrInputClass} /></Field>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setModalKind(null)} className={hrBtnSecondary}>Annuler</button>
              <button type="submit" disabled={busy} className={hrBtnPrimary}>{busy ? 'Enregistrement...' : 'Enregistrer'}</button>
            </div>
          </form>
        </HrModal>
      </div>
    );
  }

  // ==================== 9. INTÉGRATION, MOBILITÉ & DÉPARTS ====================
  const tasks = workspace.lifecycleTasks.filter((t) => t.kind === lifeTab);
  return (
    <div className="space-y-5">
      <SectionHeader
        breadcrumb="Personnel / Cycle de vie"
        title="Intégration (Onboarding), Mobilité & Départs"
        subtitle="Checklists assignées à RH, Manager, IT ou Sécurité avec suivi d'échéance et preuve de réalisation."
        actions={
          (permissions.canManageEmployees || permissions.canApproveLeaves) && (
            <button
              type="button"
              onClick={() => {
                setLifeForm({ ...lifeForm, kind: lifeTab, employeeId: workspace.employees[0]?.id || '' });
                setModalKind('lifecycle');
              }}
              className={hrBtnPrimary}
            >
              <Plus className="w-4 h-4" />
              <span>Ajouter une tâche</span>
            </button>
          )
        }
      />

      <div className="flex flex-wrap gap-2">
        {[
          { id: 'onboarding', label: 'Intégration (Onboarding)' },
          { id: 'mobility', label: 'Période d\'essai & Mobilité' },
          { id: 'offboarding', label: 'Départs & Restitutions' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setLifeTab(t.id as any)}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
              lifeTab === t.id ? 'bg-[#435BFF] text-white' : 'bg-[#090E22] border border-[#293451] text-[#A3AEC7] hover:text-white'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tasks.length === 0 ? (
        <EmptyState icon={<UserCheck className="w-6 h-6" />} title="Aucune checklist en cours" description="Les checklists d'intégration sont créées automatiquement lors de l'embauche d'un candidat ou manuellement ici." />
      ) : (
        <div className="space-y-2.5">
          {tasks.map((t) => {
            const emp = empMap.get(t.employeeId);
            return (
              <div key={t.id} className="rounded-xl bg-[#090E22] border border-[#293451] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <button
                    type="button"
                    onClick={async () => {
                      const next = t.status === 'done' ? 'todo' : 'done';
                      await studyHrApi.updateLifecycleTask(tenantId, t.id, { status: next, proofNote: next === 'done' ? 'Validé' : '' });
                      await onRefresh();
                    }}
                    className={`w-6 h-6 rounded-md border flex items-center justify-center shrink-0 mt-0.5 cursor-pointer ${
                      t.status === 'done'
                        ? 'bg-[#27C58A]/20 border-[#27C58A] text-[#27C58A]'
                        : 'bg-[#10172D] border-[#293451] text-[#6E7CA0]'
                    }`}
                  >
                    <CheckCircle2 className="w-4 h-4" />
                  </button>
                  <div>
                    <div className={`text-sm font-medium ${t.status === 'done' ? 'line-through text-[#6E7CA0]' : 'text-[#F4F6FF]'}`}>{t.title}</div>
                    <div className="text-xs text-[#A3AEC7] mt-0.5">
                      Salarié : {emp ? `${emp.firstName} ${emp.lastName}` : '—'} · Assigné à : {t.assigneeRole} · Échéance : {formatDateFr(t.dueDate)}
                    </div>
                  </div>
                </div>
                <StatusBadge label={t.status === 'done' ? 'Terminé' : 'À faire'} tone={t.status === 'done' ? 'success' : 'warning'} />
              </div>
            );
          })}
        </div>
      )}

      <HrModal open={modalKind === 'lifecycle'} onClose={() => setModalKind(null)} title="Ajouter une étape checklist">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            try {
              await studyHrApi.createLifecycleTask(tenantId, lifeForm);
              setModalKind(null);
              setLifeForm({ ...lifeForm, title: '' });
              onToast('Tâche ajoutée à la checklist.', 'success');
              await onRefresh();
            } finally { setBusy(false); }
          }}
          className="space-y-3"
        >
          <Field label="Salarié" required>
            <select required value={lifeForm.employeeId} onChange={(e) => setLifeForm({ ...lifeForm, employeeId: e.target.value })} className={hrInputClass}>
              {workspace.employees.map((em) => <option key={em.id} value={em.id}>{em.firstName} {em.lastName}</option>)}
            </select>
          </Field>
          <Field label="Action à réaliser" required><input required value={lifeForm.title} onChange={(e) => setLifeForm({ ...lifeForm, title: e.target.value })} placeholder="Ex : Restitution ordinateur & révocation accès" className={hrInputClass} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Service responsable"><input value={lifeForm.assigneeRole} onChange={(e) => setLifeForm({ ...lifeForm, assigneeRole: e.target.value })} className={hrInputClass} /></Field>
            <Field label="Échéance"><input type="date" value={lifeForm.dueDate} onChange={(e) => setLifeForm({ ...lifeForm, dueDate: e.target.value })} className={hrInputClass} /></Field>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalKind(null)} className={hrBtnSecondary}>Annuler</button>
            <button type="submit" disabled={busy} className={hrBtnPrimary}>Ajouter</button>
          </div>
        </form>
      </HrModal>
    </div>
  );
};
