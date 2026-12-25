import React, { useMemo, useRef, useState } from 'react';
import {
  Briefcase,
  Building2,
  Calendar,
  Camera,
  Download,
  Edit3,
  Eye,
  FileText,
  Mail,
  MapPin,
  Phone,
  Plus,
  Printer,
  Search,
  Trash2,
  Upload,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import { studyHrApi } from '../../services/studyHrApi';
import {
  EmployeeAvatar,
  EmptyState,
  Field,
  HrModal,
  Panel,
  SectionHeader,
  StatusBadge,
  btnDanger,
  btnPrimary,
  btnSecondary,
  compressImageToDataUrl,
  fileToBase64DataUrl,
  formatBytes,
  formatCurrency,
  formatDateFr,
  inputCls,
  buildPrintHeaderHtml,
  escapeHtml,
  openPrintHtml,
} from './StudyHrUi';
import { buildAxioForceDownloadUrl } from './StudyHrDocumentPreviewModal';
import {
  EMPLOYEE_STATUS_LABELS,
  type EmployeeStatus,
  type StudyHrDocument,
  type StudyHrEmployee,
  type StudyHrWorkspacePayload,
} from './types';

interface AxioEmployeesViewProps {
  tenantId: string;
  workspace: StudyHrWorkspacePayload;
  selectedEmployeeId: string | null;
  onSelectEmployee: (id: string | null) => void;
  onRefresh: () => Promise<void>;
  onPreviewDocument: (doc: StudyHrDocument) => void;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

type DossierTab = 'profile' | 'salary' | 'documents' | 'leaves';

const EMP_DOC_CATEGORIES = [
  'Contrat de travail',
  'Pièce d’identité / Passeport',
  'CV & Diplômes',
  'Bulletin / Reçu de salaire',
  'Attestation / Certificat',
  'Autre document',
];

export const AxioEmployeesView: React.FC<AxioEmployeesViewProps> = ({
  tenantId,
  workspace,
  selectedEmployeeId,
  onSelectEmployee,
  onRefresh,
  onPreviewDocument,
  onNotify,
}) => {
  const currency = workspace.organization.currency || 'XOF';
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [activeTab, setActiveTab] = useState<DossierTab>('profile');

  // Modals
  const [empModalOpen, setEmpModalOpen] = useState(false);
  const [editingEmp, setEditingEmp] = useState<StudyHrEmployee | null>(null);
  const [savingEmp, setSavingEmp] = useState(false);

  const [deptModalOpen, setDeptModalOpen] = useState(false);
  const [newDeptName, setNewDeptName] = useState('');
  const [newDeptCode, setNewDeptCode] = useState('');
  const [savingDept, setSavingDept] = useState(false);

  const [contractModalOpen, setContractModalOpen] = useState(false);
  const [docModalOpen, setDocModalOpen] = useState(false);
  const [savingDoc, setSavingDoc] = useState(false);
  const [savingContract, setSavingContract] = useState(false);

  // Employee form state
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [hireDate, setHireDate] = useState(new Date().toISOString().slice(0, 10));
  const [birthDate, setBirthDate] = useState('');
  const [status, setStatus] = useState<EmployeeStatus>('active');
  const [baseSalary, setBaseSalary] = useState('');
  const [address, setAddress] = useState('');
  const [nationalId, setNationalId] = useState('');
  const [emergencyName, setEmergencyName] = useState('');
  const [emergencyPhone, setEmergencyPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  // Contract form state
  const [ctrType, setCtrType] = useState<'CDI' | 'CDD' | 'stage' | 'prestation'>('CDI');
  const [ctrTitle, setCtrTitle] = useState('');
  const [ctrStart, setCtrStart] = useState(new Date().toISOString().slice(0, 10));
  const [ctrEnd, setCtrEnd] = useState('');
  const [ctrSalary, setCtrSalary] = useState('');
  const [ctrHours, setCtrHours] = useState('40');

  // Document form state
  const [docTitle, setDocTitle] = useState('');
  const [docCategory, setDocCategory] = useState(EMP_DOC_CATEGORIES[0]);
  const [docExpires, setDocExpires] = useState('');
  const [docFile, setDocFile] = useState<File | null>(null);

  const deptById = useMemo(
    () => new Map(workspace.departments.map((d) => [d.id, d])),
    [workspace.departments]
  );

  const filteredEmployees = useMemo(() => {
    const q = search.trim().toLowerCase();
    return workspace.employees.filter((e) => {
      if (deptFilter !== 'all' && (e.departmentId || '') !== deptFilter) return false;
      if (statusFilter !== 'all' && e.status !== statusFilter) return false;
      if (!q) return true;
      return `${e.firstName} ${e.lastName} ${e.matricule} ${e.jobTitle} ${e.phone} ${e.email}`
        .toLowerCase()
        .includes(q);
    });
  }, [workspace.employees, search, deptFilter, statusFilter]);

  const selectedEmployee = useMemo(() => {
    if (selectedEmployeeId) {
      const found = workspace.employees.find((e) => e.id === selectedEmployeeId);
      if (found) return found;
    }
    return filteredEmployees[0] || null;
  }, [workspace.employees, filteredEmployees, selectedEmployeeId]);

  const empContracts = useMemo(
    () => (selectedEmployee ? workspace.contracts.filter((c) => c.employeeId === selectedEmployee.id) : []),
    [workspace.contracts, selectedEmployee]
  );

  const empDocs = useMemo(
    () => (selectedEmployee ? workspace.documents.filter((d) => d.employeeId === selectedEmployee.id) : []),
    [workspace.documents, selectedEmployee]
  );

  const empPayroll = useMemo(
    () =>
      selectedEmployee
        ? workspace.payrollVariables
            .filter((p) => p.employeeId === selectedEmployee.id)
            .sort((a, b) => b.periodMonth.localeCompare(a.periodMonth))
        : [],
    [workspace.payrollVariables, selectedEmployee]
  );

  const empLeaves = useMemo(
    () =>
      selectedEmployee
        ? workspace.leaveRequests
            .filter((l) => l.employeeId === selectedEmployee.id)
            .sort((a, b) => b.startDate.localeCompare(a.startDate))
        : [],
    [workspace.leaveRequests, selectedEmployee]
  );

  const openCreateEmployee = () => {
    setEditingEmp(null);
    setFirstName('');
    setLastName('');
    setJobTitle('');
    setDepartmentId('');
    setEmail('');
    setPhone('');
    setHireDate(new Date().toISOString().slice(0, 10));
    setBirthDate('');
    setStatus('active');
    setBaseSalary('');
    setAddress('');
    setNationalId('');
    setEmergencyName('');
    setEmergencyPhone('');
    setNotes('');
    setAvatarUrl(null);
    setEmpModalOpen(true);
  };

  const openEditEmployee = (emp: StudyHrEmployee) => {
    setEditingEmp(emp);
    setFirstName(emp.firstName);
    setLastName(emp.lastName);
    setJobTitle(emp.jobTitle || '');
    setDepartmentId(emp.departmentId || '');
    setEmail(emp.email || '');
    setPhone(emp.phone || '');
    setHireDate(emp.hireDate || new Date().toISOString().slice(0, 10));
    setBirthDate(emp.birthDate || '');
    setStatus(emp.status);
    setBaseSalary(emp.baseSalary != null ? String(emp.baseSalary) : '');
    setAddress(emp.address || '');
    setNationalId(emp.nationalId || '');
    setEmergencyName(emp.emergencyContactName || '');
    setEmergencyPhone(emp.emergencyContactPhone || '');
    setNotes(emp.hrConfidentialNotes || '');
    setAvatarUrl(emp.avatarUrl || null);
    setEmpModalOpen(true);
  };

  const handleAvatarFile = async (file: File | null, quickSaveForEmp?: StudyHrEmployee) => {
    if (!file) return;
    try {
      const compressed = await compressImageToDataUrl(file, 300, 0.82);
      if (quickSaveForEmp) {
        await studyHrApi.updateEmployee(tenantId, quickSaveForEmp.id, {
          avatarUrl: compressed,
          changeReason: 'Mise à jour photo de profil',
        });
        await onRefresh();
        onNotify('Photo de profil mise à jour.');
      } else {
        setAvatarUrl(compressed);
      }
    } catch (err: any) {
      onNotify(err?.message || 'Erreur lors du traitement de la photo.', 'error');
    }
  };

  const handleSaveEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firstName.trim() || !lastName.trim()) {
      onNotify('Le prénom et le nom sont obligatoires.', 'error');
      return;
    }
    setSavingEmp(true);
    try {
      const payload = {
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        jobTitle: jobTitle.trim(),
        departmentId: departmentId || null,
        email: email.trim(),
        phone: phone.trim(),
        hireDate,
        birthDate,
        status,
        baseSalary: baseSalary.trim() !== '' ? Number(baseSalary) : null,
        salaryCurrency: currency,
        address: address.trim(),
        nationalId: nationalId.trim(),
        emergencyContactName: emergencyName.trim(),
        emergencyContactPhone: emergencyPhone.trim(),
        hrConfidentialNotes: notes.trim(),
        avatarUrl,
      };
      if (editingEmp) {
        await studyHrApi.updateEmployee(tenantId, editingEmp.id, payload);
        onNotify('Dossier employé mis à jour.');
      } else {
        const created = await studyHrApi.createEmployee(tenantId, payload);
        onSelectEmployee(created.id);
        onNotify('Employé enregistré dans la société.');
      }
      setEmpModalOpen(false);
      await onRefresh();
    } catch (err: any) {
      onNotify(err?.message || 'Erreur lors de l’enregistrement.', 'error');
    } finally {
      setSavingEmp(false);
    }
  };

  const handleDeleteEmployee = async (emp: StudyHrEmployee) => {
    try {
      await studyHrApi.deleteEmployee(tenantId, emp.id);
      if (selectedEmployee?.id === emp.id) onSelectEmployee(null);
      await onRefresh();
      onNotify(`${emp.firstName} ${emp.lastName} a été supprimé.`);
    } catch (err: any) {
      onNotify(err?.message || 'Suppression impossible.', 'error');
    }
  };

  const handleAddDepartment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDeptName.trim()) return;
    setSavingDept(true);
    try {
      await studyHrApi.createDepartment(tenantId, {
        name: newDeptName.trim(),
        code: newDeptCode.trim().toUpperCase() || newDeptName.trim().slice(0, 3).toUpperCase(),
        color: '#16242E',
      });
      setNewDeptName('');
      setNewDeptCode('');
      await onRefresh();
      onNotify('Service ajouté.');
    } catch (err: any) {
      onNotify(err?.message || 'Erreur création service.', 'error');
    } finally {
      setSavingDept(false);
    }
  };

  const handleDeleteDepartment = async (deptId: string) => {
    try {
      await studyHrApi.deleteDepartment(tenantId, deptId);
      if (deptFilter === deptId) setDeptFilter('all');
      await onRefresh();
      onNotify('Service supprimé.');
    } catch (err: any) {
      onNotify(err?.message || 'Erreur suppression service.', 'error');
    }
  };

  const handleSaveContract = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEmployee) return;
    setSavingContract(true);
    try {
      await studyHrApi.createContract(tenantId, {
        employeeId: selectedEmployee.id,
        contractType: ctrType,
        title: ctrTitle.trim() || `Contrat ${ctrType} - ${selectedEmployee.jobTitle || 'Salarié'}`,
        startDate: ctrStart,
        endDate: ctrEnd,
        workHoursPerWeek: Number(ctrHours) || 40,
        salaryGross: ctrSalary ? Number(ctrSalary) : selectedEmployee.baseSalary,
        currency,
        status: 'active',
      });
      setContractModalOpen(false);
      await onRefresh();
      onNotify('Contrat enregistré.');
    } catch (err: any) {
      onNotify(err?.message || 'Erreur création contrat.', 'error');
    } finally {
      setSavingContract(false);
    }
  };

  const handleUploadEmpDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEmployee || !docFile) {
      onNotify('Sélectionnez un fichier à joindre.', 'error');
      return;
    }
    setSavingDoc(true);
    try {
      const dataUrl = await fileToBase64DataUrl(docFile);
      await studyHrApi.uploadDocument(tenantId, {
        employeeId: selectedEmployee.id,
        title: docTitle.trim() || docFile.name,
        category: docCategory,
        classification: 'standard',
        fileName: docFile.name,
        mimeType: docFile.type || 'application/octet-stream',
        dataUrl,
        expiresAt: docExpires,
      });
      setDocModalOpen(false);
      setDocTitle('');
      setDocFile(null);
      setDocExpires('');
      await onRefresh();
      onNotify('Document associé à l’employé.');
    } catch (err: any) {
      onNotify(err?.message || 'Échec de l’envoi du document.', 'error');
    } finally {
      setSavingDoc(false);
    }
  };

  const handlePrintEmployeeSheet = (emp: StudyHrEmployee) => {
    const deptName = emp.departmentId ? deptById.get(emp.departmentId)?.name || '—' : 'Non affecté';
    const html = `
      ${buildPrintHeaderHtml(
        workspace.organization,
        `Fiche Employé — ${emp.firstName} ${emp.lastName}`,
        `${workspace.organization.name} · Matricule ${emp.matricule} · Éditée le ${formatDateFr(new Date().toISOString().slice(0, 10))}`
      )}
      <h2>Informations générales</h2>
      <div class="grid">
        <div class="kv"><span>Poste</span><strong>${escapeHtml(emp.jobTitle || '—')}</strong></div>
        <div class="kv"><span>Service</span><strong>${escapeHtml(deptName)}</strong></div>
        <div class="kv"><span>Statut</span><strong>${escapeHtml(EMPLOYEE_STATUS_LABELS[emp.status]?.label || emp.status)}</strong></div>
        <div class="kv"><span>Date d'entrée</span><strong>${escapeHtml(formatDateFr(emp.hireDate))}</strong></div>
        <div class="kv"><span>Téléphone</span><strong>${escapeHtml(emp.phone || '—')}</strong></div>
        <div class="kv"><span>E-mail</span><strong>${escapeHtml(emp.email || '—')}</strong></div>
        <div class="kv"><span>Adresse</span><strong>${escapeHtml(emp.address || '—')}</strong></div>
        <div class="kv"><span>Pièce d'identité / N°</span><strong>${escapeHtml(emp.nationalId || '—')}</strong></div>
        <div class="kv"><span>Contact d'urgence</span><strong>${escapeHtml(emp.emergencyContactName || '—')} ${emp.emergencyContactPhone ? `(${escapeHtml(emp.emergencyContactPhone)})` : ''}</strong></div>
        <div class="kv"><span>Salaire de base mensuel</span><strong>${escapeHtml(formatCurrency(emp.baseSalary, emp.salaryCurrency || currency))}</strong></div>
      </div>
      <h2>Contrats enregistrés (${empContracts.length})</h2>
      ${
        empContracts.length === 0
          ? '<p>Aucun contrat enregistré.</p>'
          : `<table><thead><tr><th>Type</th><th>Intitulé</th><th>Début</th><th>Fin</th><th class="num">Salaire</th></tr></thead><tbody>${empContracts
              .map(
                (c) =>
                  `<tr><td>${escapeHtml(c.contractType)}</td><td>${escapeHtml(c.title)}</td><td>${escapeHtml(formatDateFr(c.startDate))}</td><td>${escapeHtml(formatDateFr(c.endDate))}</td><td class="num">${escapeHtml(formatCurrency(c.salaryGross, c.currency || currency))}</td></tr>`
              )
              .join('')}</tbody></table>`
      }
      <h2>Historique de paie (${empPayroll.length})</h2>
      ${
        empPayroll.length === 0
          ? '<p>Aucun bulletin enregistré.</p>'
          : `<table><thead><tr><th>Mois</th><th class="num">Base</th><th class="num">Primes</th><th class="num">Retenues</th><th class="num">Net</th><th>Statut</th></tr></thead><tbody>${empPayroll
              .map(
                (p) =>
                  `<tr><td>${escapeHtml(p.periodMonth)}</td><td class="num">${escapeHtml(formatCurrency(p.baseSalary, p.currency))}</td><td class="num">${escapeHtml(formatCurrency(p.bonusAmount + p.allowanceAmount, p.currency))}</td><td class="num">${escapeHtml(formatCurrency(p.deductionAmount, p.currency))}</td><td class="num"><strong>${escapeHtml(formatCurrency(p.netEstimate, p.currency))}</strong></td><td>${p.status === 'paid' || p.status === 'validated' || p.status === 'locked' ? 'Payé' : 'À payer'}</td></tr>`
              )
              .join('')}</tbody></table>`
      }
      <h2>Documents rattachés (${empDocs.length})</h2>
      ${
        empDocs.length === 0
          ? '<p>Aucun document attaché.</p>'
          : `<table><thead><tr><th>Document</th><th>Catégorie</th><th>Fichier</th><th>Expiration</th></tr></thead><tbody>${empDocs
              .map(
                (d) =>
                  `<tr><td>${escapeHtml(d.title)}</td><td>${escapeHtml(d.category)}</td><td>${escapeHtml(d.fileName)}</td><td>${escapeHtml(formatDateFr(d.expiresAt))}</td></tr>`
              )
              .join('')}</tbody></table>`
      }
      <div class="foot"><span>${escapeHtml(workspace.organization.name)}</span><span>Document interne confidentiel</span></div>
    `;
    openPrintHtml(`Fiche_${emp.firstName}_${emp.lastName}`, html);
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Employés & Fiches 360°"
        subtitle="Enregistrez vos collaborateurs, photos de profil, salaires, contrats et documents rattachés"
        actions={
          <>
            <button type="button" onClick={() => setDeptModalOpen(true)} className={btnSecondary}>
              <Building2 className="w-3.5 h-3.5" />
              Services ({workspace.departments.length})
            </button>
            <button type="button" onClick={openCreateEmployee} className={btnPrimary}>
              <UserPlus className="w-3.5 h-3.5" />
              Nouvel employé
            </button>
          </>
        }
      />

      {/* Master-Detail Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left List */}
        <Panel className="lg:col-span-4 xl:col-span-4" noPadding>
          <div className="p-3.5 border-b border-[#EFECE4] dark:border-[#1E2B38] space-y-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#8B95A1] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Rechercher un employé, poste, tél..."
                className={`${inputCls} pl-8`}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select value={deptFilter} onChange={(e) => setDeptFilter(e.target.value)} className={inputCls}>
                <option value="all">Tous les services</option>
                {workspace.departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={inputCls}>
                <option value="all">Tous statuts</option>
                <option value="active">Actif</option>
                <option value="probation">Essai</option>
                <option value="intern">Stagiaire</option>
                <option value="exited">Sorti</option>
              </select>
            </div>
          </div>

          <div className="max-h-[65vh] overflow-y-auto divide-y divide-[#EFECE4] dark:divide-[#1E2B38]">
            {filteredEmployees.length === 0 ? (
              <EmptyState
                icon={<Users className="w-5 h-5" />}
                title="Aucun employé trouvé"
                description="Créez votre premier collaborateur pour commencer."
                action={
                  <button type="button" onClick={openCreateEmployee} className={btnPrimary}>
                    <Plus className="w-3.5 h-3.5" />
                    Ajouter
                  </button>
                }
              />
            ) : (
              filteredEmployees.map((emp) => {
                const isSelected = selectedEmployee?.id === emp.id;
                const dept = emp.departmentId ? deptById.get(emp.departmentId) : null;
                const st = EMPLOYEE_STATUS_LABELS[emp.status] || { label: emp.status, tone: 'neutral' as const };
                return (
                  <button
                    key={emp.id}
                    type="button"
                    onClick={() => onSelectEmployee(emp.id)}
                    className={`w-full text-left px-3.5 py-3 flex items-center gap-3 transition-colors ${
                      isSelected
                        ? 'bg-[#F4F3EE] dark:bg-[#1B2A38]'
                        : 'hover:bg-[#FAF9F5] dark:hover:bg-[#182430]'
                    }`}
                  >
                    <EmployeeAvatar name={`${emp.firstName} ${emp.lastName}`} avatarUrl={emp.avatarUrl} size="md" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13.5px] font-semibold text-[#14181F] dark:text-[#F2F5F8] truncate">
                          {emp.firstName} {emp.lastName}
                        </span>
                        <StatusBadge label={st.label} tone={st.tone} />
                      </div>
                      <div className="text-[12px] text-[#6E7781] dark:text-[#8B9BB0] truncate mt-0.5">
                        {emp.jobTitle || 'Collaborateur'}
                        {dept ? ` · ${dept.name}` : ''}
                      </div>
                      <div className="flex items-center justify-between text-[11.5px] text-[#8B95A1] dark:text-[#74869A] mt-1">
                        <span className="tabular-nums">{emp.matricule}</span>
                        <span className="font-semibold text-[#14181F] dark:text-[#DCE5EE] tabular-nums">
                          {emp.baseSalary != null ? formatCurrency(emp.baseSalary, emp.salaryCurrency || currency) : 'Salaire n/d'}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </Panel>

        {/* Right 360° Dossier */}
        <div className="lg:col-span-8 xl:col-span-8">
          {!selectedEmployee ? (
            <Panel>
              <EmptyState
                icon={<Users className="w-6 h-6" />}
                title="Sélectionnez un employé"
                description="Cliquez sur un collaborateur dans la liste pour consulter sa fiche complète, son salaire, ses documents et ses absences."
                action={
                  <button type="button" onClick={openCreateEmployee} className={btnPrimary}>
                    <UserPlus className="w-3.5 h-3.5" />
                    Enregistrer un employé
                  </button>
                }
              />
            </Panel>
          ) : (
            <Panel noPadding>
              {/* Dossier Header */}
              <div className="p-5 border-b border-[#EFECE4] dark:border-[#1E2B38]">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-4 min-w-0">
                    <div className="relative group shrink-0">
                      <EmployeeAvatar
                        name={`${selectedEmployee.firstName} ${selectedEmployee.lastName}`}
                        avatarUrl={selectedEmployee.avatarUrl}
                        size="xl"
                      />
                      <label
                        title="Changer la photo de profil"
                        className="absolute bottom-0 right-0 w-7 h-7 rounded-full bg-[#16242E] dark:bg-[#D6A75E] text-white dark:text-[#0B1116] flex items-center justify-center cursor-pointer shadow-md hover:scale-105 transition-transform"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0] || null;
                            void handleAvatarFile(f, selectedEmployee);
                            e.currentTarget.value = '';
                          }}
                        />
                      </label>
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <h2 className="text-[19px] font-bold text-[#14181F] dark:text-[#F2F5F8] truncate">
                          {selectedEmployee.firstName} {selectedEmployee.lastName}
                        </h2>
                        <StatusBadge
                          label={EMPLOYEE_STATUS_LABELS[selectedEmployee.status]?.label || selectedEmployee.status}
                          tone={EMPLOYEE_STATUS_LABELS[selectedEmployee.status]?.tone || 'neutral'}
                        />
                      </div>
                      <div className="text-[13px] text-[#6E7781] dark:text-[#8B9BB0] mt-0.5">
                        {selectedEmployee.jobTitle || 'Collaborateur'}
                        {selectedEmployee.departmentId && deptById.get(selectedEmployee.departmentId)
                          ? ` · ${deptById.get(selectedEmployee.departmentId)!.name}`
                          : ''}
                        {` · ${selectedEmployee.matricule}`}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-[#6E7781] dark:text-[#8B9BB0] mt-2">
                        {selectedEmployee.phone && (
                          <span className="inline-flex items-center gap-1">
                            <Phone className="w-3.5 h-3.5" />
                            {selectedEmployee.phone}
                          </span>
                        )}
                        {selectedEmployee.email && (
                          <span className="inline-flex items-center gap-1">
                            <Mail className="w-3.5 h-3.5" />
                            {selectedEmployee.email}
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1 font-semibold text-[#14181F] dark:text-[#D6A75E] tabular-nums">
                          <Wallet className="w-3.5 h-3.5" />
                          {selectedEmployee.baseSalary != null
                            ? `${formatCurrency(selectedEmployee.baseSalary, selectedEmployee.salaryCurrency || currency)} / mois`
                            : 'Salaire non défini'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handlePrintEmployeeSheet(selectedEmployee)}
                      className={btnSecondary}
                    >
                      <Printer className="w-3.5 h-3.5" />
                      Imprimer PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditEmployee(selectedEmployee)}
                      className={btnPrimary}
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Modifier
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteEmployee(selectedEmployee)}
                      title="Supprimer cet employé"
                      className={btnDanger}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* 4 Dossier Tabs */}
                <div className="flex items-center gap-1 mt-5 border-b border-[#EFECE4] dark:border-[#1E2B38] -mb-5 overflow-x-auto">
                  {(
                    [
                      { id: 'profile', label: 'Profil & Contrat' },
                      { id: 'salary', label: `Salaire & Paiements (${empPayroll.length})` },
                      { id: 'documents', label: `Documents liés (${empDocs.length})` },
                      { id: 'leaves', label: `Absences (${empLeaves.length})` },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setActiveTab(t.id)}
                      className={`px-3.5 py-2.5 text-[12.5px] font-semibold whitespace-nowrap border-b-2 transition-colors ${
                        activeTab === t.id
                          ? 'border-[#16242E] dark:border-[#D6A75E] text-[#14181F] dark:text-[#F2F5F8]'
                          : 'border-transparent text-[#6E7781] dark:text-[#8B9BB0] hover:text-[#14181F] dark:hover:text-[#E5ECF2]'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Tab Content */}
              <div className="p-5">
                {activeTab === 'profile' && (
                  <div className="space-y-6">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4">
                      {[
                        { label: 'Date d’entrée', val: formatDateFr(selectedEmployee.hireDate), icon: Calendar },
                        { label: 'Date de naissance', val: formatDateFr(selectedEmployee.birthDate), icon: Calendar },
                        { label: 'Pièce d’identité / N°', val: selectedEmployee.nationalId || '—', icon: Briefcase },
                        { label: 'Adresse', val: selectedEmployee.address || '—', icon: MapPin },
                        {
                          label: 'Contact d’urgence',
                          val: selectedEmployee.emergencyContactName
                            ? `${selectedEmployee.emergencyContactName}${selectedEmployee.emergencyContactPhone ? ` · ${selectedEmployee.emergencyContactPhone}` : ''}`
                            : '—',
                          icon: Phone,
                        },
                        {
                          label: 'Service / Département',
                          val: selectedEmployee.departmentId
                            ? deptById.get(selectedEmployee.departmentId)?.name || '—'
                            : 'Non affecté',
                          icon: Building2,
                        },
                      ].map((row) => (
                        <div key={row.label} className="pb-3 border-b border-[#EFECE4] dark:border-[#1E2B38]">
                          <div className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#6E7781] dark:text-[#8B9BB0]">
                            {row.label}
                          </div>
                          <div className="text-[13.5px] font-medium text-[#14181F] dark:text-[#F2F5F8] mt-1">
                            {row.val}
                          </div>
                        </div>
                      ))}
                    </div>

                    {selectedEmployee.hrConfidentialNotes && (
                      <div className="p-3.5 rounded-lg bg-[#FAF9F5] dark:bg-[#0F1720] border border-[#E4E1D8] dark:border-[#223040]">
                        <div className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#6E7781] dark:text-[#8B9BB0] mb-1">
                          Notes internes de la direction
                        </div>
                        <p className="text-[13px] text-[#14181F] dark:text-[#E5ECF2] whitespace-pre-wrap">
                          {selectedEmployee.hrConfidentialNotes}
                        </p>
                      </div>
                    )}

                    {/* Contracts Section */}
                    <div>
                      <div className="flex items-center justify-between mb-3">
                        <h3 className="text-[13.5px] font-semibold text-[#14181F] dark:text-[#F2F5F8]">
                          Contrats ({empContracts.length})
                        </h3>
                        <button
                          type="button"
                          onClick={() => {
                            setCtrTitle(`Contrat ${selectedEmployee.jobTitle || 'Salarié'}`);
                            setCtrSalary(selectedEmployee.baseSalary != null ? String(selectedEmployee.baseSalary) : '');
                            setContractModalOpen(true);
                          }}
                          className={btnSecondary}
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Ajouter un contrat
                        </button>
                      </div>
                      {empContracts.length === 0 ? (
                        <p className="text-[12.5px] text-[#6E7781] dark:text-[#8B9BB0]">
                          Aucun contrat enregistré pour cet employé.
                        </p>
                      ) : (
                        <div className="overflow-x-auto border border-[#EFECE4] dark:border-[#1E2B38] rounded-lg">
                          <table className="w-full text-left text-[12.5px]">
                            <thead className="bg-[#FAF9F5] dark:bg-[#192532] text-[#6E7781] dark:text-[#8B9BB0] text-[11px] uppercase tracking-[0.04em]">
                              <tr>
                                <th className="px-3.5 py-2.5 font-semibold">Type</th>
                                <th className="px-3.5 py-2.5 font-semibold">Intitulé</th>
                                <th className="px-3.5 py-2.5 font-semibold">Période</th>
                                <th className="px-3.5 py-2.5 font-semibold text-right">Salaire</th>
                                <th className="px-3.5 py-2.5 font-semibold text-right">Action</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#EFECE4] dark:divide-[#1E2B38]">
                              {empContracts.map((c) => (
                                <tr key={c.id}>
                                  <td className="px-3.5 py-2.5 font-semibold text-[#14181F] dark:text-[#F2F5F8]">
                                    {c.contractType}
                                  </td>
                                  <td className="px-3.5 py-2.5 text-[#14181F] dark:text-[#E5ECF2]">{c.title}</td>
                                  <td className="px-3.5 py-2.5 text-[#6E7781] dark:text-[#8B9BB0] tabular-nums">
                                    {formatDateFr(c.startDate)} {c.endDate ? `→ ${formatDateFr(c.endDate)}` : '· Indéterminé'}
                                  </td>
                                  <td className="px-3.5 py-2.5 text-right font-semibold tabular-nums text-[#14181F] dark:text-[#F2F5F8]">
                                    {formatCurrency(c.salaryGross, c.currency || currency)}
                                  </td>
                                  <td className="px-3.5 py-2.5 text-right">
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        await studyHrApi.deleteContract(tenantId, c.id);
                                        await onRefresh();
                                        onNotify('Contrat supprimé.');
                                      }}
                                      className="text-[#B91C1C] dark:text-[#FCA5A5] hover:underline text-[12px]"
                                    >
                                      Supprimer
                                    </button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {activeTab === 'salary' && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-lg bg-[#FAF9F5] dark:bg-[#0F1720] border border-[#E4E1D8] dark:border-[#223040]">
                      <div>
                        <div className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#6E7781] dark:text-[#8B9BB0]">
                          Salaire mensuel de base
                        </div>
                        <div className="text-[20px] font-bold tabular-nums text-[#14181F] dark:text-[#F2F5F8] mt-0.5">
                          {formatCurrency(selectedEmployee.baseSalary, selectedEmployee.salaryCurrency || currency)}
                        </div>
                      </div>
                      <button type="button" onClick={() => openEditEmployee(selectedEmployee)} className={btnSecondary}>
                        Modifier le salaire de base
                      </button>
                    </div>

                    {empPayroll.length === 0 ? (
                      <EmptyState
                        icon={<Wallet className="w-5 h-5" />}
                        title="Aucun bulletin enregistré"
                        description="Générez les salaires mensuels depuis le menu Salaires & Paie pour voir l'historique ici."
                      />
                    ) : (
                      <div className="overflow-x-auto border border-[#EFECE4] dark:border-[#1E2B38] rounded-lg">
                        <table className="w-full text-left text-[12.5px]">
                          <thead className="bg-[#FAF9F5] dark:bg-[#192532] text-[#6E7781] dark:text-[#8B9BB0] text-[11px] uppercase tracking-[0.04em]">
                            <tr>
                              <th className="px-3.5 py-2.5 font-semibold">Mois</th>
                              <th className="px-3.5 py-2.5 font-semibold text-right">Base</th>
                              <th className="px-3.5 py-2.5 font-semibold text-right">Primes</th>
                              <th className="px-3.5 py-2.5 font-semibold text-right">Retenues</th>
                              <th className="px-3.5 py-2.5 font-semibold text-right">Net à payer</th>
                              <th className="px-3.5 py-2.5 font-semibold">Statut</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#EFECE4] dark:divide-[#1E2B38]">
                            {empPayroll.map((p) => {
                              const isPaid = p.status === 'paid' || p.status === 'validated' || p.status === 'locked';
                              return (
                                <tr key={p.id}>
                                  <td className="px-3.5 py-2.5 font-semibold tabular-nums text-[#14181F] dark:text-[#F2F5F8]">
                                    {p.periodMonth}
                                  </td>
                                  <td className="px-3.5 py-2.5 text-right tabular-nums text-[#6E7781] dark:text-[#8B9BB0]">
                                    {formatCurrency(p.baseSalary, p.currency || currency)}
                                  </td>
                                  <td className="px-3.5 py-2.5 text-right tabular-nums text-[#15803D] dark:text-[#34D399]">
                                    +{formatCurrency(p.bonusAmount + p.allowanceAmount + p.overtimeAmount, p.currency || currency)}
                                  </td>
                                  <td className="px-3.5 py-2.5 text-right tabular-nums text-[#B91C1C] dark:text-[#F87171]">
                                    -{formatCurrency(p.deductionAmount, p.currency || currency)}
                                  </td>
                                  <td className="px-3.5 py-2.5 text-right font-bold tabular-nums text-[#14181F] dark:text-[#F2F5F8]">
                                    {formatCurrency(p.netEstimate, p.currency || currency)}
                                  </td>
                                  <td className="px-3.5 py-2.5">
                                    <StatusBadge label={isPaid ? 'Payé' : 'À payer'} tone={isPaid ? 'success' : 'warning'} />
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}

                {activeTab === 'documents' && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-[12.5px] text-[#6E7781] dark:text-[#8B9BB0]">
                        Contrats, pièces d’identité, CV, diplômes et justificatifs propres à {selectedEmployee.firstName}.
                      </p>
                      <button type="button" onClick={() => setDocModalOpen(true)} className={btnPrimary}>
                        <Upload className="w-3.5 h-3.5" />
                        Ajouter un document
                      </button>
                    </div>

                    {empDocs.length === 0 ? (
                      <EmptyState
                        icon={<FileText className="w-5 h-5" />}
                        title="Aucun document rattaché"
                        description="Téléversez le contrat, la pièce d'identité ou les reçus liés à cet employé."
                        action={
                          <button type="button" onClick={() => setDocModalOpen(true)} className={btnSecondary}>
                            Importer un fichier
                          </button>
                        }
                      />
                    ) : (
                      <div className="divide-y divide-[#EFECE4] dark:divide-[#1E2B38] border border-[#EFECE4] dark:border-[#1E2B38] rounded-lg">
                        {empDocs.map((doc) => (
                          <div
                            key={doc.id}
                            className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#FAF9F5] dark:hover:bg-[#192532] transition-colors"
                          >
                            <div className="min-w-0">
                              <div className="text-[13.5px] font-semibold text-[#14181F] dark:text-[#F2F5F8] truncate">
                                {doc.title}
                              </div>
                              <div className="text-[11.5px] text-[#6E7781] dark:text-[#8B9BB0] mt-0.5">
                                {doc.category} · {doc.fileName} · {formatBytes(doc.sizeBytes)}
                                {doc.expiresAt ? ` · Expire le ${formatDateFr(doc.expiresAt)}` : ''}
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => onPreviewDocument(doc)}
                                className={btnSecondary}
                              >
                                <Eye className="w-3.5 h-3.5" />
                                Ouvrir
                              </button>
                              {doc.downloadUrl && (
                                <a
                                  href={buildAxioForceDownloadUrl(doc.downloadUrl)}
                                  download={doc.fileName}
                                  className={btnSecondary}
                                  title="Télécharger"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                </a>
                              )}
                              <button
                                type="button"
                                onClick={async () => {
                                  await studyHrApi.deleteDocument(tenantId, doc.id);
                                  await onRefresh();
                                  onNotify('Document supprimé.');
                                }}
                                className={btnDanger}
                                title="Supprimer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {activeTab === 'leaves' && (
                  <div className="space-y-3">
                    {empLeaves.length === 0 ? (
                      <EmptyState
                        icon={<Calendar className="w-5 h-5" />}
                        title="Aucune absence enregistrée"
                        description="Les congés et absences saisis par la direction pour cet employé apparaîtront ici."
                      />
                    ) : (
                      <div className="divide-y divide-[#EFECE4] dark:divide-[#1E2B38] border border-[#EFECE4] dark:border-[#1E2B38] rounded-lg">
                        {empLeaves.map((lv) => (
                          <div key={lv.id} className="px-4 py-3 flex items-center justify-between gap-3">
                            <div>
                              <div className="text-[13px] font-semibold text-[#14181F] dark:text-[#F2F5F8]">
                                {lv.leaveTypeName} · {lv.daysCount} jour(s)
                              </div>
                              <div className="text-[12px] text-[#6E7781] dark:text-[#8B9BB0] mt-0.5 tabular-nums">
                                Du {formatDateFr(lv.startDate)} au {formatDateFr(lv.endDate)}
                                {lv.reason ? ` · ${lv.reason}` : ''}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={async () => {
                                await studyHrApi.deleteLeaveRequest(tenantId, lv.id);
                                await onRefresh();
                                onNotify('Absence supprimée.');
                              }}
                              className="text-[12px] text-[#B91C1C] dark:text-[#FCA5A5] hover:underline"
                            >
                              Supprimer
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </Panel>
          )}
        </div>
      </div>

      {/* Add / Edit Employee Modal */}
      <HrModal
        open={empModalOpen}
        onClose={() => setEmpModalOpen(false)}
        title={editingEmp ? `Modifier · ${editingEmp.firstName} ${editingEmp.lastName}` : 'Enregistrer un employé'}
        subtitle="Renseignez l’identité, la photo, le poste et le salaire de base"
        size="lg"
      >
        <form onSubmit={handleSaveEmployee} className="space-y-4">
          {/* Avatar picker */}
          <div className="flex items-center gap-4 pb-3 border-b border-[#EFECE4] dark:border-[#1E2B38]">
            <EmployeeAvatar name={`${firstName} ${lastName}` || 'Nouvel employé'} avatarUrl={avatarUrl} size="lg" />
            <div className="space-y-1.5">
              <div className="text-[12.5px] font-semibold text-[#14181F] dark:text-[#F2F5F8]">
                Photo de profil
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => avatarInputRef.current?.click()}
                  className={btnSecondary}
                >
                  <Camera className="w-3.5 h-3.5" />
                  Choisir une photo
                </button>
                {avatarUrl && (
                  <button type="button" onClick={() => setAvatarUrl(null)} className={btnDanger}>
                    Retirer
                  </button>
                )}
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    void handleAvatarFile(e.target.files?.[0] || null);
                    e.currentTarget.value = '';
                  }}
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Field label="Prénom" required>
              <input value={firstName} onChange={(e) => setFirstName(e.target.value)} required className={inputCls} />
            </Field>
            <Field label="Nom" required>
              <input value={lastName} onChange={(e) => setLastName(e.target.value)} required className={inputCls} />
            </Field>
            <Field label="Poste / Fonction">
              <input value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} placeholder="Ex: Comptable, Commercial..." className={inputCls} />
            </Field>
            <Field label="Service / Département">
              <select value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} className={inputCls}>
                <option value="">Aucun service</option>
                {workspace.departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={`Salaire mensuel (${currency})`}>
              <input type="number" min="0" value={baseSalary} onChange={(e) => setBaseSalary(e.target.value)} placeholder="Ex: 250000" className={inputCls} />
            </Field>
            <Field label="Statut">
              <select value={status} onChange={(e) => setStatus(e.target.value as EmployeeStatus)} className={inputCls}>
                <option value="active">Actif</option>
                <option value="probation">Période d’essai</option>
                <option value="intern">Stagiaire</option>
                <option value="suspended">Suspendu</option>
                <option value="exited">Sorti</option>
              </select>
            </Field>
            <Field label="Téléphone">
              <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+225..." className={inputCls} />
            </Field>
            <Field label="E-mail">
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Date d’embauche">
              <input type="date" value={hireDate} onChange={(e) => setHireDate(e.target.value)} className={inputCls} />
            </Field>
            <Field label="N° Pièce d’identité / CNI">
              <input value={nationalId} onChange={(e) => setNationalId(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Contact d’urgence (nom)">
              <input value={emergencyName} onChange={(e) => setEmergencyName(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Contact d’urgence (téléphone)">
              <input value={emergencyPhone} onChange={(e) => setEmergencyPhone(e.target.value)} className={inputCls} />
            </Field>
          </div>

          <Field label="Adresse">
            <input value={address} onChange={(e) => setAddress(e.target.value)} className={inputCls} />
          </Field>

          <Field label="Notes internes de la direction">
            <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} className={inputCls} />
          </Field>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setEmpModalOpen(false)} className={btnSecondary}>
              Annuler
            </button>
            <button type="submit" disabled={savingEmp} className={btnPrimary}>
              {savingEmp ? 'Enregistrement...' : editingEmp ? 'Enregistrer les modifications' : 'Créer le dossier'}
            </button>
          </div>
        </form>
      </HrModal>

      {/* Services / Departments Modal */}
      <HrModal
        open={deptModalOpen}
        onClose={() => setDeptModalOpen(false)}
        title="Services & Départements"
        subtitle="Classez vos employés par pôle interne"
        size="md"
      >
        <div className="space-y-4">
          <form onSubmit={handleAddDepartment} className="flex gap-2">
            <input
              value={newDeptName}
              onChange={(e) => setNewDeptName(e.target.value)}
              placeholder="Nom du service (ex: Commercial, Comptabilité...)"
              className={inputCls}
              required
            />
            <input
              value={newDeptCode}
              onChange={(e) => setNewDeptCode(e.target.value)}
              placeholder="Code"
              className={`${inputCls} w-24 shrink-0`}
            />
            <button type="submit" disabled={savingDept} className={btnPrimary}>
              <Plus className="w-3.5 h-3.5" />
              Ajouter
            </button>
          </form>

          {workspace.departments.length === 0 ? (
            <p className="text-[12.5px] text-[#6E7781] dark:text-[#8B9BB0] py-4 text-center">
              Aucun service créé pour le moment.
            </p>
          ) : (
            <div className="divide-y divide-[#EFECE4] dark:divide-[#1E2B38] border border-[#EFECE4] dark:border-[#1E2B38] rounded-lg">
              {workspace.departments.map((d) => {
                const cnt = workspace.employees.filter((e) => e.departmentId === d.id).length;
                return (
                  <div key={d.id} className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                    <div>
                      <span className="text-[13px] font-semibold text-[#14181F] dark:text-[#F2F5F8]">{d.name}</span>
                      <span className="text-[11.5px] text-[#6E7781] dark:text-[#8B9BB0] ml-2">
                        {d.code} · {cnt} employé(s)
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteDepartment(d.id)}
                      className="text-[12px] text-[#B91C1C] dark:text-[#FCA5A5] hover:underline"
                    >
                      Supprimer
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </HrModal>

      {/* Contract Modal */}
      <HrModal
        open={contractModalOpen}
        onClose={() => setContractModalOpen(false)}
        title="Ajouter un contrat"
        subtitle={selectedEmployee ? `${selectedEmployee.firstName} ${selectedEmployee.lastName}` : undefined}
        size="md"
      >
        <form onSubmit={handleSaveContract} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Type de contrat" required>
              <select value={ctrType} onChange={(e) => setCtrType(e.target.value as any)} className={inputCls}>
                <option value="CDI">CDI</option>
                <option value="CDD">CDD</option>
                <option value="stage">Stage</option>
                <option value="prestation">Prestation</option>
              </select>
            </Field>
            <Field label={`Salaire (${currency})`}>
              <input type="number" min="0" value={ctrSalary} onChange={(e) => setCtrSalary(e.target.value)} className={inputCls} />
            </Field>
          </div>
          <Field label="Intitulé" required>
            <input value={ctrTitle} onChange={(e) => setCtrTitle(e.target.value)} required className={inputCls} />
          </Field>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Date début" required>
              <input type="date" value={ctrStart} onChange={(e) => setCtrStart(e.target.value)} required className={inputCls} />
            </Field>
            <Field label="Date fin (si CDD)">
              <input type="date" value={ctrEnd} onChange={(e) => setCtrEnd(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Heures / sem.">
              <input type="number" min="1" value={ctrHours} onChange={(e) => setCtrHours(e.target.value)} className={inputCls} />
            </Field>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setContractModalOpen(false)} className={btnSecondary}>
              Annuler
            </button>
            <button type="submit" disabled={savingContract} className={btnPrimary}>
              {savingContract ? 'Enregistrement...' : 'Enregistrer'}
            </button>
          </div>
        </form>
      </HrModal>

      {/* Attach Document Modal */}
      <HrModal
        open={docModalOpen}
        onClose={() => setDocModalOpen(false)}
        title="Joindre un document au dossier"
        subtitle={selectedEmployee ? `${selectedEmployee.firstName} ${selectedEmployee.lastName}` : undefined}
        size="md"
      >
        <form onSubmit={handleUploadEmpDoc} className="space-y-3.5">
          <Field label="Fichier (PDF, image, Word, Excel...)" required>
            <input
              type="file"
              required
              onChange={(e) => {
                const f = e.target.files?.[0] || null;
                setDocFile(f);
                if (f && !docTitle) setDocTitle(f.name.replace(/\.[^.]+$/, ''));
              }}
              className={inputCls}
            />
          </Field>
          <Field label="Titre du document" required>
            <input value={docTitle} onChange={(e) => setDocTitle(e.target.value)} required className={inputCls} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Catégorie">
              <select value={docCategory} onChange={(e) => setDocCategory(e.target.value)} className={inputCls}>
                {EMP_DOC_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Date d’expiration (optionnel)">
              <input type="date" value={docExpires} onChange={(e) => setDocExpires(e.target.value)} className={inputCls} />
            </Field>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setDocModalOpen(false)} className={btnSecondary}>
              Annuler
            </button>
            <button type="submit" disabled={savingDoc} className={btnPrimary}>
              {savingDoc ? 'Envoi...' : 'Enregistrer le document'}
            </button>
          </div>
        </form>
      </HrModal>
    </div>
  );
};
