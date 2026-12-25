/**
 * Axio (StudyCloud Entreprise) — Exécuteur des 38 actions IA validées par le dirigeant.
 * Chaque action est exécutée contre les routes API réelles `/api/studyhr/*` après validation humaine explicite.
 */

import { studyHrApi } from '../../services/studyHrApi';
import type {
  AxioAiProposedAction,
  StudyHrSection,
  StudyHrWorkspacePayload,
} from './types';
import type {
  ActionExecutionResult,
  ActionExternalLink,
  AxioSessionAttachment,
} from './StudyHrAiChatView';
import {
  generateAndDownloadAxioExport,
  type AxioExportKind,
} from './axioAiExportGenerator';

function normText(v: unknown): string {
  return String(v || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

async function compressAvatarDataUrl(dataUrl: string): Promise<string> {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) {
    throw new Error('La pièce jointe sélectionnée n’est pas une image valide.');
  }
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Impossible de charger l’image pour la photo de profil.'));
    el.src = dataUrl;
  });
  const maxSide = 440;
  const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;
  ctx.drawImage(img, 0, 0, w, h);

  let quality = 0.84;
  let out = canvas.toDataURL('image/jpeg', quality);
  while (out.length > 290_000 && quality > 0.42) {
    quality -= 0.1;
    out = canvas.toDataURL('image/jpeg', quality);
  }
  return out;
}

export async function executeAxioAiActions(params: {
  tenantId: string;
  workspace: StudyHrWorkspacePayload;
  actions: AxioAiProposedAction[];
  sessionAttachments?: AxioSessionAttachment[];
  onNavigate?: (section: StudyHrSection) => void;
  onReloadOrganizations?: () => Promise<void>;
  onSelectOrganization?: (orgId: string) => void;
}): Promise<ActionExecutionResult[]> {
  const {
    tenantId,
    workspace,
    actions,
    sessionAttachments = [],
    onNavigate,
    onReloadOrganizations,
  } = params;
  const results: ActionExecutionResult[] = [];
  const todayIso = workspace.serverLocalDate || new Date().toISOString().slice(0, 10);
  const currentMonth = todayIso.slice(0, 7);

  // Copies locales mutables pour chaîner plusieurs actions dans un même lot (ex: créer un service puis un employé dedans)
  const localDepts = [...(workspace.departments || [])];
  const localEmployees = [...(workspace.employees || [])];
  const localContracts = [...(workspace.contracts || [])];
  const localPayroll = [...(workspace.payrollVariables || [])];
  const localLeaveTypes = [...(workspace.leaveTypes || [])];
  const localLeaves = [...(workspace.leaveRequests || [])];
  const localFinances = [...(workspace.financeEntries || [])];
  const localContacts = [...(workspace.businessContacts || [])];
  const localDeals = [...(workspace.commercialDeals || [])];
  const localEvents = [...(workspace.calendarEvents || [])];
  const localReminders = [...(workspace.remindersChecklists || [])];
  const localDocs = [...(workspace.documents || [])];

  const findDept = (id?: string, name?: string) => {
    if (id) {
      const byId = localDepts.find((d) => d.id === id);
      if (byId) return byId;
    }
    const q = normText(name);
    if (!q) return null;
    return (
      localDepts.find((d) => normText(d.name) === q || normText(d.code) === q) ||
      localDepts.find((d) => normText(d.name).includes(q) || q.includes(normText(d.name))) ||
      null
    );
  };

  const findEmployee = (id?: string, name?: string, matricule?: string) => {
    if (id) {
      const byId = localEmployees.find((e) => e.id === id);
      if (byId) return byId;
    }
    const qMat = normText(matricule);
    if (qMat) {
      const byMat = localEmployees.find((e) => normText(e.matricule) === qMat);
      if (byMat) return byMat;
    }
    const q = normText(name);
    if (!q) return null;
    return (
      localEmployees.find((e) => normText(`${e.firstName} ${e.lastName}`) === q) ||
      localEmployees.find((e) => normText(`${e.lastName} ${e.firstName}`) === q) ||
      localEmployees.find((e) => normText(`${e.firstName} ${e.lastName} ${e.matricule}`).includes(q)) ||
      localEmployees.find((e) => {
        const parts = q.split(/\s+/).filter((w) => w.length >= 2);
        const hay = normText(`${e.firstName} ${e.lastName} ${e.jobTitle}`);
        return parts.length > 0 && parts.every((w) => hay.includes(w));
      }) ||
      null
    );
  };

  const findContact = (id?: string, name?: string) => {
    if (id) {
      const byId = localContacts.find((c) => c.id === id);
      if (byId) return byId;
    }
    const q = normText(name);
    if (!q) return null;
    return (
      localContacts.find((c) => normText(c.name) === q || normText(c.companyName) === q) ||
      localContacts.find((c) => normText(`${c.name} ${c.companyName}`).includes(q)) ||
      null
    );
  };

  const findFinance = (id?: string, title?: string) => {
    if (id) {
      const byId = localFinances.find((f) => f.id === id);
      if (byId) return byId;
    }
    const q = normText(title);
    if (!q) return null;
    return (
      localFinances.find((f) => normText(f.title) === q) ||
      localFinances.find((f) => normText(f.title).includes(q) || q.includes(normText(f.title))) ||
      null
    );
  };

  const findDeal = (id?: string, title?: string, reference?: string) => {
    if (id) {
      const byId = localDeals.find((d) => d.id === id);
      if (byId) return byId;
    }
    const qRef = normText(reference);
    if (qRef) {
      const byRef = localDeals.find((d) => normText(d.reference) === qRef);
      if (byRef) return byRef;
    }
    const q = normText(title);
    if (!q) return null;
    return (
      localDeals.find((d) => normText(d.title) === q || normText(d.reference) === q) ||
      localDeals.find((d) => normText(`${d.reference} ${d.title}`).includes(q)) ||
      null
    );
  };

  const findEvent = (id?: string, title?: string) => {
    if (id) {
      const byId = localEvents.find((ev) => ev.id === id);
      if (byId) return byId;
    }
    const q = normText(title);
    if (!q) return null;
    return (
      localEvents.find((ev) => normText(ev.title) === q) ||
      localEvents.find((ev) => normText(ev.title).includes(q) || q.includes(normText(ev.title))) ||
      null
    );
  };

  const findReminder = (id?: string, title?: string) => {
    if (id) {
      const byId = localReminders.find((r) => r.id === id);
      if (byId) return byId;
    }
    const q = normText(title);
    if (!q) return null;
    return (
      localReminders.find((r) => normText(r.title) === q) ||
      localReminders.find((r) => normText(r.title).includes(q) || q.includes(normText(r.title))) ||
      null
    );
  };

  const findDoc = (id?: string, title?: string) => {
    if (id) {
      const byId = localDocs.find((d) => d.id === id);
      if (byId) return byId;
    }
    const q = normText(title);
    if (!q) return null;
    return (
      localDocs.find((d) => normText(d.title) === q || normText(d.fileName) === q) ||
      localDocs.find((d) => normText(`${d.title} ${d.fileName}`).includes(q)) ||
      null
    );
  };

  const findSessionAttachment = (name?: string, onlyImage = false): AxioSessionAttachment | null => {
    const candidates = sessionAttachments.filter((a) => {
      if (!a.dataUrl) return false;
      if (!onlyImage) return true;
      return a.kind === 'image' || a.mimeType.startsWith('image/') || a.dataUrl.startsWith('data:image/');
    });
    if (candidates.length === 0) return null;
    const q = normText(name);
    if (q) {
      const exact = [...candidates].reverse().find((a) => normText(a.name) === q);
      if (exact) return exact;
      const fuzzy = [...candidates].reverse().find((a) => normText(a.name).includes(q) || q.includes(normText(a.name)));
      if (fuzzy) return fuzzy;
    }
    return candidates[candidates.length - 1] || null;
  };

  for (const action of actions) {
    const p = action.payload || {};
    try {
      switch (action.type) {
        // -----------------------------------------------------------------
        // SERVICES / DÉPARTEMENTS
        // -----------------------------------------------------------------
        case 'CREATE_SECTION': {
          const name = String(p.name || '').trim();
          if (!name) throw new Error('Le nom du service est requis.');
          const parent = p.parentSectionName ? findDept(undefined, p.parentSectionName) : null;
          const created = await studyHrApi.createDepartment(tenantId, {
            name,
            code: String(p.code || name.slice(0, 3)).toUpperCase(),
            color: p.color || '#16242E',
            parentDepartmentId: parent?.id || null,
          });
          localDepts.push({
            id: created.id,
            tenantId,
            companyId: null,
            siteId: null,
            parentDepartmentId: parent?.id || null,
            name,
            code: String(p.code || name.slice(0, 3)).toUpperCase(),
            headEmployeeId: null,
            color: p.color || '#16242E',
            status: 'active',
            createdAt: Date.now(),
          });
          results.push({ action, ok: true, message: `Service « ${name} » créé.`, targetSection: 'employees' });
          break;
        }

        case 'UPDATE_SECTION': {
          const target = findDept(p.id, p.targetName || p.name);
          if (!target) throw new Error('Service introuvable.');
          const nextName = String(p.name || target.name).trim();
          await studyHrApi.updateDepartment(tenantId, target.id, {
            name: nextName,
            code: p.code || target.code,
            color: p.color || target.color,
          });
          target.name = nextName;
          results.push({ action, ok: true, message: `Service « ${nextName} » mis à jour.`, targetSection: 'employees' });
          break;
        }

        case 'DELETE_SECTION': {
          const target = findDept(p.id, p.name || p.targetName);
          if (!target) throw new Error('Service introuvable.');
          await studyHrApi.deleteDepartment(tenantId, target.id);
          results.push({ action, ok: true, message: `Service « ${target.name} » supprimé.`, targetSection: 'employees' });
          break;
        }

        // -----------------------------------------------------------------
        // EMPLOYÉS & CONTRATS
        // -----------------------------------------------------------------
        case 'CREATE_EMPLOYEE': {
          const firstName = String(p.firstName || '').trim();
          const lastName = String(p.lastName || '').trim();
          if (!firstName && !lastName) throw new Error('Le prénom ou nom de l’employé est requis.');
          const dept = findDept(p.departmentId, p.sectionName);
          const created = await studyHrApi.createEmployee(tenantId, {
            firstName: firstName || lastName,
            lastName: lastName || firstName,
            jobTitle: p.jobTitle || '',
            departmentId: p.departmentId || dept?.id || null,
            status: p.status || 'active',
            email: p.email || '',
            phone: p.phone || '',
            address: p.address || '',
            nationalId: p.nationalId || '',
            emergencyContactName: p.emergencyContactName || '',
            emergencyContactPhone: p.emergencyContactPhone || '',
            hireDate: p.hireDate || todayIso,
            workMode: p.workMode || 'onsite',
            payPeriodicity: p.payPeriodicity || 'monthly',
            baseSalary: p.baseSalary !== undefined && p.baseSalary !== null ? Number(p.baseSalary) : null,
          });
          localEmployees.push({
            id: created.id,
            tenantId,
            userId: null,
            matricule: created.matricule || '',
            firstName: firstName || lastName,
            lastName: lastName || firstName,
            preferredName: '',
            email: p.email || '',
            phone: p.phone || '',
            birthDate: '',
            hireDate: p.hireDate || todayIso,
            probationEndDate: '',
            exitDate: '',
            status: (p.status as any) || 'active',
            companyId: null,
            siteId: null,
            departmentId: p.departmentId || dept?.id || null,
            teamId: null,
            positionId: null,
            jobTitle: p.jobTitle || '',
            managerEmployeeId: null,
            workMode: (p.workMode as any) || 'onsite',
            emergencyContactName: p.emergencyContactName || '',
            emergencyContactPhone: p.emergencyContactPhone || '',
            address: p.address || '',
            nationalId: p.nationalId || '',
            baseSalary: p.baseSalary !== undefined && p.baseSalary !== null ? Number(p.baseSalary) : null,
            salaryCurrency: workspace.organization.currency || 'XOF',
            payPeriodicity: p.payPeriodicity || 'monthly',
            bankIban: null,
            hrConfidentialNotes: null,
            avatarUrl: null,
            createdAt: Date.now(),
            updatedAt: Date.now(),
          });
          results.push({
            action,
            ok: true,
            message: `Employé ${firstName} ${lastName} enregistré${created.matricule ? ` (${created.matricule})` : ''}.`,
            targetSection: 'employees',
          });
          break;
        }

        case 'UPDATE_EMPLOYEE': {
          const emp = findEmployee(p.id || p.employeeId, p.employeeName, p.matricule);
          if (!emp) throw new Error('Employé introuvable.');
          const dept = p.sectionName ? findDept(undefined, p.sectionName) : null;
          await studyHrApi.updateEmployee(tenantId, emp.id, {
            firstName: p.firstName ?? emp.firstName,
            lastName: p.lastName ?? emp.lastName,
            jobTitle: p.jobTitle ?? emp.jobTitle,
            departmentId: dept ? dept.id : p.departmentId !== undefined ? p.departmentId : emp.departmentId,
            status: p.status ?? emp.status,
            phone: p.phone ?? emp.phone,
            email: p.email ?? emp.email,
            address: p.address ?? emp.address,
            nationalId: p.nationalId ?? emp.nationalId,
            emergencyContactName: p.emergencyContactName ?? emp.emergencyContactName,
            emergencyContactPhone: p.emergencyContactPhone ?? emp.emergencyContactPhone,
            workMode: p.workMode ?? emp.workMode,
            payPeriodicity: p.payPeriodicity ?? emp.payPeriodicity,
            baseSalary: p.baseSalary !== undefined ? Number(p.baseSalary) : emp.baseSalary,
          });
          results.push({
            action,
            ok: true,
            message: `Dossier de ${emp.firstName} ${emp.lastName} mis à jour.`,
            targetSection: 'employees',
          });
          break;
        }

        case 'DELETE_EMPLOYEE': {
          const emp = findEmployee(p.id || p.employeeId, p.employeeName, p.matricule);
          if (!emp) throw new Error('Employé introuvable.');
          await studyHrApi.deleteEmployee(tenantId, emp.id);
          results.push({
            action,
            ok: true,
            message: `Employé ${emp.firstName} ${emp.lastName} supprimé.`,
            targetSection: 'employees',
          });
          break;
        }

        case 'CREATE_CONTRACT': {
          const emp = findEmployee(p.employeeId, p.employeeName);
          if (!emp) throw new Error('Employé introuvable pour ce contrat.');
          const cType = p.contractType || 'CDI';
          await studyHrApi.createContract(tenantId, {
            employeeId: emp.id,
            contractType: cType,
            title: p.title || `Contrat ${cType}`,
            startDate: p.startDate || todayIso,
            endDate: p.endDate || '',
            workHoursPerWeek: Number(p.workHoursPerWeek || 40),
            salaryGross: p.salaryGross !== undefined && p.salaryGross !== null ? Number(p.salaryGross) : emp.baseSalary,
            status: p.status || 'active',
          });
          results.push({
            action,
            ok: true,
            message: `Contrat ${cType} enregistré pour ${emp.firstName} ${emp.lastName}.`,
            targetSection: 'employees',
          });
          break;
        }

        case 'DELETE_CONTRACT': {
          let contract = p.id ? localContracts.find((c) => c.id === p.id) || null : null;
          if (!contract && p.employeeName) {
            const emp = findEmployee(p.employeeId, p.employeeName);
            if (emp) {
              contract =
                localContracts.find(
                  (c) => c.employeeId === emp.id && (!p.title || normText(c.title).includes(normText(p.title)))
                ) || null;
            }
          }
          if (!contract && p.title) {
            const q = normText(p.title);
            contract = localContracts.find((c) => normText(c.title).includes(q)) || null;
          }
          if (!contract) throw new Error('Contrat introuvable.');
          await studyHrApi.deleteContract(tenantId, contract.id);
          results.push({ action, ok: true, message: `Contrat « ${contract.title} » supprimé.`, targetSection: 'employees' });
          break;
        }

        // -----------------------------------------------------------------
        // SALAIRES & PAIE
        // -----------------------------------------------------------------
        case 'SAVE_PAYROLL_VARIABLE': {
          const emp = findEmployee(p.employeeId, p.employeeName);
          if (!emp) throw new Error('Employé introuvable pour la paie.');
          const period = p.periodMonth || currentMonth;
          await studyHrApi.upsertPayroll(tenantId, {
            employeeId: emp.id,
            periodMonth: period,
            baseSalary: p.baseSalary !== undefined ? Number(p.baseSalary) : emp.baseSalary ?? 0,
            bonusAmount: Number(p.bonusAmount || 0),
            allowanceAmount: Number(p.allowanceAmount || 0),
            overtimeAmount: Number(p.overtimeAmount || 0),
            deductionAmount: Number(p.deductionAmount || 0),
            status: p.status || 'draft',
            notes: p.notes || '',
          });
          results.push({
            action,
            ok: true,
            message: `Fiche de paie (${period}) enregistrée pour ${emp.firstName} ${emp.lastName}.`,
            targetSection: 'payroll',
          });
          break;
        }

        case 'MARK_PAYROLL_PAID': {
          const emp = findEmployee(p.employeeId, p.employeeName);
          if (!emp) throw new Error('Employé introuvable pour le paiement du salaire.');
          const period = p.periodMonth || currentMonth;
          const existing =
            (p.id ? localPayroll.find((r) => r.id === p.id) : null) ||
            localPayroll.find((r) => r.employeeId === emp.id && r.periodMonth === period) ||
            null;
          const baseSalary = existing ? existing.baseSalary : emp.baseSalary ?? 0;
          const bonusAmount = existing ? existing.bonusAmount : 0;
          const allowanceAmount = existing ? existing.allowanceAmount : 0;
          const overtimeAmount = existing ? existing.overtimeAmount : 0;
          const deductionAmount = existing ? existing.deductionAmount : 0;
          const netEstimate = Math.max(0, baseSalary + bonusAmount + allowanceAmount + overtimeAmount - deductionAmount);

          await studyHrApi.upsertPayroll(tenantId, {
            employeeId: emp.id,
            periodMonth: period,
            baseSalary,
            bonusAmount,
            allowanceAmount,
            overtimeAmount,
            deductionAmount,
            status: 'paid',
            notes: p.notes || existing?.notes || `Salaire ${period} réglé`,
          });

          const shouldRecordCash = p.recordInCashflow !== false && netEstimate > 0;
          if (shouldRecordCash) {
            await studyHrApi.createFinanceEntry(tenantId, {
              kind: 'expense',
              category: 'Salaires',
              title: `Salaire ${emp.firstName} ${emp.lastName} (${period})`,
              amount: netEstimate,
              entryDate: todayIso,
              paymentMethod: p.paymentMethod || 'Virement bancaire',
              employeeId: emp.id,
              notes: `Paiement salaire ${period}`,
            });
          }
          results.push({
            action,
            ok: true,
            message: shouldRecordCash
              ? `Salaire ${period} de ${emp.firstName} ${emp.lastName} marqué payé et enregistré en caisse.`
              : `Salaire ${period} de ${emp.firstName} ${emp.lastName} marqué payé.`,
            targetSection: 'payroll',
          });
          break;
        }

        case 'DELETE_PAYROLL_VARIABLE': {
          let row = p.id ? localPayroll.find((r) => r.id === p.id) || null : null;
          if (!row && p.employeeName) {
            const emp = findEmployee(p.employeeId, p.employeeName);
            if (emp) {
              row =
                localPayroll.find(
                  (r) => r.employeeId === emp.id && (!p.periodMonth || r.periodMonth === p.periodMonth)
                ) || null;
            }
          }
          if (!row) throw new Error('Ligne de paie introuvable.');
          await studyHrApi.deletePayroll(tenantId, row.id);
          results.push({ action, ok: true, message: `Ligne de paie (${row.periodMonth}) supprimée.`, targetSection: 'payroll' });
          break;
        }

        // -----------------------------------------------------------------
        // ABSENCES & CONGÉS
        // -----------------------------------------------------------------
        case 'CREATE_LEAVE_TYPE': {
          const name = String(p.name || '').trim();
          if (!name) throw new Error('Nom du type d’absence requis.');
          const created = await studyHrApi.createLeaveType(tenantId, {
            name,
            code: String(p.code || name.slice(0, 3)).toUpperCase(),
            annualAllowanceDays: Number(p.annualAllowanceDays ?? 30),
            paid: p.paid !== false,
            isMedical: Boolean(p.isMedical),
          });
          localLeaveTypes.push({
            id: created.id,
            tenantId,
            name,
            code: String(p.code || name.slice(0, 3)).toUpperCase(),
            annualAllowanceDays: Number(p.annualAllowanceDays ?? 30),
            requiresAttachment: false,
            isMedical: Boolean(p.isMedical),
            paid: p.paid !== false,
            carryOverMaxDays: 0,
            color: '#2563EB',
          });
          results.push({ action, ok: true, message: `Type d’absence « ${name} » créé.`, targetSection: 'leaves' });
          break;
        }

        case 'CREATE_LEAVE_REQUEST': {
          const emp = findEmployee(p.employeeId, p.employeeName);
          if (!emp) throw new Error('Employé introuvable pour l’absence.');
          let lt = localLeaveTypes[0];
          if (p.leaveTypeName) {
            const q = normText(p.leaveTypeName);
            const match = localLeaveTypes.find((x) => normText(x.name).includes(q) || q.includes(normText(x.name)));
            if (match) lt = match;
          }
          let ltId = lt?.id;
          if (!ltId) {
            const created = await studyHrApi.createLeaveType(tenantId, {
              name: p.leaveTypeName || 'Congé',
              code: 'CG',
              annualAllowanceDays: 30,
              paid: true,
            });
            ltId = created.id;
          }
          await studyHrApi.submitLeaveRequest(tenantId, {
            employeeId: emp.id,
            leaveTypeId: ltId,
            startDate: p.startDate || todayIso,
            endDate: p.endDate || p.startDate || todayIso,
            reason: p.reason || '',
            autoApprove: true,
          });
          results.push({
            action,
            ok: true,
            message: `Absence enregistrée pour ${emp.firstName} ${emp.lastName}.`,
            targetSection: 'leaves',
          });
          break;
        }

        case 'DELETE_LEAVE_REQUEST': {
          let req = p.id ? localLeaves.find((l) => l.id === p.id) || null : null;
          if (!req && p.employeeName) {
            const emp = findEmployee(p.employeeId, p.employeeName);
            if (emp) {
              req =
                localLeaves.find(
                  (l) => l.employeeId === emp.id && (!p.startDate || l.startDate === p.startDate)
                ) || null;
            }
          }
          if (!req) throw new Error('Absence introuvable.');
          await studyHrApi.deleteLeaveRequest(tenantId, req.id);
          results.push({ action, ok: true, message: `Absence (${req.startDate}) supprimée.`, targetSection: 'leaves' });
          break;
        }

        // -----------------------------------------------------------------
        // CAISSE & DÉPENSES
        // -----------------------------------------------------------------
        case 'CREATE_FINANCE_ENTRY': {
          const title = String(p.title || '').trim();
          if (!title) throw new Error('Libellé du mouvement de caisse requis.');
          const contact = p.contactName ? findContact(undefined, p.contactName) : null;
          const emp = p.employeeName ? findEmployee(undefined, p.employeeName) : null;
          const created = await studyHrApi.createFinanceEntry(tenantId, {
            kind: p.kind === 'income' ? 'income' : 'expense',
            category: p.category || (p.kind === 'income' ? 'Ventes / Prestations' : 'Autre'),
            title,
            amount: Math.max(0, Number(p.amount || 0)),
            entryDate: p.entryDate || todayIso,
            paymentMethod: p.paymentMethod || 'Espèces',
            contactId: contact?.id || null,
            employeeId: emp?.id || null,
            notes: p.notes || '',
          });
          localFinances.push({
            id: created.id,
            tenantId,
            kind: p.kind === 'income' ? 'income' : 'expense',
            category: p.category || 'Autre',
            title,
            amount: Math.max(0, Number(p.amount || 0)),
            currency: workspace.organization.currency || 'XOF',
            entryDate: p.entryDate || todayIso,
            paymentMethod: p.paymentMethod || 'Espèces',
            contactId: contact?.id || null,
            employeeId: emp?.id || null,
            documentId: null,
            notes: p.notes || '',
            createdAt: Date.now(),
          });
          results.push({
            action,
            ok: true,
            message: `${p.kind === 'income' ? 'Recette' : 'Dépense'} « ${title} » enregistrée en caisse.`,
            targetSection: 'cashflow',
          });
          break;
        }

        case 'UPDATE_FINANCE_ENTRY': {
          const entry = findFinance(p.id, p.targetTitle || p.title);
          if (!entry) throw new Error('Écriture de caisse introuvable.');
          await studyHrApi.updateFinanceEntry(tenantId, entry.id, {
            kind: p.kind === 'income' || p.kind === 'expense' ? p.kind : entry.kind,
            category: p.category ?? entry.category,
            title: p.title ?? entry.title,
            amount: p.amount !== undefined ? Number(p.amount) : entry.amount,
            entryDate: p.entryDate ?? entry.entryDate,
            paymentMethod: p.paymentMethod ?? entry.paymentMethod,
            notes: p.notes ?? entry.notes,
          });
          results.push({
            action,
            ok: true,
            message: `Écriture « ${p.title || entry.title} » mise à jour.`,
            targetSection: 'cashflow',
          });
          break;
        }

        case 'DELETE_FINANCE_ENTRY': {
          const entry = findFinance(p.id, p.targetTitle || p.title);
          if (!entry) throw new Error('Écriture de caisse introuvable.');
          await studyHrApi.deleteFinanceEntry(tenantId, entry.id);
          results.push({ action, ok: true, message: `Écriture « ${entry.title} » supprimée.`, targetSection: 'cashflow' });
          break;
        }

        // -----------------------------------------------------------------
        // CLIENTS, FOURNISSEURS & SUIVI COMMERCIAL
        // -----------------------------------------------------------------
        case 'CREATE_BUSINESS_CONTACT': {
          const name = String(p.name || '').trim();
          if (!name) throw new Error('Nom du contact requis.');
          const kind = p.kind === 'supplier' ? 'supplier' : 'client';
          const created = await studyHrApi.createBusinessContact(tenantId, {
            kind,
            name,
            companyName: p.companyName || '',
            phone: p.phone || '',
            email: p.email || '',
            address: p.address || '',
            category: p.category || '',
            notes: p.notes || '',
          });
          localContacts.push({
            id: created.id,
            tenantId,
            kind,
            name,
            companyName: p.companyName || '',
            phone: p.phone || '',
            email: p.email || '',
            address: p.address || '',
            category: p.category || '',
            notes: p.notes || '',
            createdAt: Date.now(),
          });
          results.push({
            action,
            ok: true,
            message: `${kind === 'supplier' ? 'Fournisseur' : 'Client'} « ${name} » enregistré.`,
            targetSection: 'contacts',
          });
          break;
        }

        case 'UPDATE_BUSINESS_CONTACT': {
          const contact = findContact(p.id, p.targetName || p.name);
          if (!contact) throw new Error('Client ou fournisseur introuvable.');
          await studyHrApi.updateBusinessContact(tenantId, contact.id, {
            kind: p.kind === 'supplier' || p.kind === 'client' ? p.kind : contact.kind,
            name: p.name ?? contact.name,
            companyName: p.companyName ?? contact.companyName,
            phone: p.phone ?? contact.phone,
            email: p.email ?? contact.email,
            address: p.address ?? contact.address,
            category: p.category ?? contact.category,
            notes: p.notes ?? contact.notes,
          });
          results.push({
            action,
            ok: true,
            message: `Fiche « ${p.name || contact.name} » mise à jour.`,
            targetSection: 'contacts',
          });
          break;
        }

        case 'DELETE_BUSINESS_CONTACT': {
          const contact = findContact(p.id, p.targetName || p.name);
          if (!contact) throw new Error('Client ou fournisseur introuvable.');
          await studyHrApi.deleteBusinessContact(tenantId, contact.id);
          results.push({ action, ok: true, message: `Contact « ${contact.name} » supprimé.`, targetSection: 'contacts' });
          break;
        }

        case 'CREATE_COMMERCIAL_DEAL': {
          const title = String(p.title || '').trim();
          if (!title) throw new Error('Intitulé de la facture/devis/commande requis.');
          let contact = findContact(p.contactId, p.contactName);
          if (!contact && p.contactName) {
            const createdContact = await studyHrApi.createBusinessContact(tenantId, {
              kind: p.kind === 'order' ? 'supplier' : 'client',
              name: String(p.contactName).trim(),
            });
            contact = {
              id: createdContact.id,
              tenantId,
              kind: p.kind === 'order' ? 'supplier' : 'client',
              name: String(p.contactName).trim(),
              companyName: '',
              phone: '',
              email: '',
              address: '',
              category: '',
              notes: '',
              createdAt: Date.now(),
            };
            localContacts.push(contact);
          }
          if (!contact) throw new Error('Précisez le client ou fournisseur associé à cette opération commerciale.');
          const dealKind = p.kind === 'quote' || p.kind === 'order' ? p.kind : 'invoice';
          await studyHrApi.createCommercialDeal(tenantId, {
            contactId: contact.id,
            kind: dealKind,
            reference: p.reference || '',
            title,
            totalAmount: Math.max(0, Number(p.totalAmount || 0)),
            paidAmount: Math.max(0, Number(p.paidAmount || 0)),
            issueDate: p.issueDate || todayIso,
            dueDate: p.dueDate || '',
            status: p.status || undefined,
            notes: p.notes || '',
          });
          results.push({
            action,
            ok: true,
            message: `${dealKind === 'quote' ? 'Devis' : dealKind === 'order' ? 'Commande' : 'Facture'} « ${title} » créé(e) pour ${contact.name}.`,
            targetSection: 'contacts',
          });
          break;
        }

        case 'UPDATE_COMMERCIAL_DEAL': {
          const deal = findDeal(p.id, p.targetTitle || p.title, p.reference);
          if (!deal) throw new Error('Facture, devis ou commande introuvable.');
          const nextTotal = p.totalAmount !== undefined ? Number(p.totalAmount) : deal.totalAmount;
          const nextPaid =
            p.status === 'paid' && p.paidAmount === undefined
              ? nextTotal
              : p.paidAmount !== undefined
              ? Number(p.paidAmount)
              : deal.paidAmount;
          await studyHrApi.updateCommercialDeal(tenantId, deal.id, {
            title: p.title ?? deal.title,
            reference: p.reference ?? deal.reference,
            totalAmount: nextTotal,
            paidAmount: nextPaid,
            dueDate: p.dueDate ?? deal.dueDate,
            status: p.status ?? deal.status,
            notes: p.notes ?? deal.notes,
          });
          results.push({
            action,
            ok: true,
            message: `Opération « ${p.title || deal.title} » mise à jour.`,
            targetSection: 'contacts',
          });
          break;
        }

        case 'DELETE_COMMERCIAL_DEAL': {
          const deal = findDeal(p.id, p.targetTitle || p.title, p.reference);
          if (!deal) throw new Error('Facture, devis ou commande introuvable.');
          await studyHrApi.deleteCommercialDeal(tenantId, deal.id);
          results.push({ action, ok: true, message: `Opération « ${deal.title} » supprimée.`, targetSection: 'contacts' });
          break;
        }

        // -----------------------------------------------------------------
        // PLANNING & VISITES
        // -----------------------------------------------------------------
        case 'CREATE_CALENDAR_EVENT': {
          const title = String(p.title || '').trim();
          if (!title) throw new Error('Titre de l’activité requis.');
          await studyHrApi.createCalendarEvent(tenantId, {
            title,
            eventDate: p.eventDate || todayIso,
            startTime: p.startTime || '09:00',
            endTime: p.endTime || '10:00',
            category: p.category || 'visit',
            location: p.location || '',
            participants: p.participants || '',
            notes: p.notes || '',
          });
          results.push({ action, ok: true, message: `Activité « ${title} » planifiée.`, targetSection: 'planning' });
          break;
        }

        case 'UPDATE_CALENDAR_EVENT': {
          const ev = findEvent(p.id, p.targetTitle || p.title);
          if (!ev) throw new Error('Activité du planning introuvable.');
          await studyHrApi.updateCalendarEvent(tenantId, ev.id, {
            title: p.title ?? ev.title,
            eventDate: p.eventDate ?? ev.eventDate,
            startTime: p.startTime ?? ev.startTime,
            endTime: p.endTime ?? ev.endTime,
            category: p.category ?? ev.category,
            location: p.location ?? ev.location,
            participants: p.participants ?? ev.participants,
            status: p.status ?? ev.status ?? 'todo',
            notes: p.notes ?? ev.notes,
          });
          results.push({
            action,
            ok: true,
            message: `Activité « ${p.title || ev.title} » mise à jour.`,
            targetSection: 'planning',
          });
          break;
        }

        case 'DELETE_CALENDAR_EVENT': {
          const ev = findEvent(p.id, p.targetTitle || p.title);
          if (!ev) throw new Error('Activité du planning introuvable.');
          await studyHrApi.deleteCalendarEvent(tenantId, ev.id);
          results.push({ action, ok: true, message: `Activité « ${ev.title} » supprimée.`, targetSection: 'planning' });
          break;
        }

        // -----------------------------------------------------------------
        // ÉCHÉANCES & CHECKLISTS
        // -----------------------------------------------------------------
        case 'CREATE_REMINDER': {
          const title = String(p.title || '').trim();
          if (!title) throw new Error('Titre du rappel ou de la checklist requis.');
          const normalizedItems = Array.isArray(p.items)
            ? p.items
                .map((it: any, i: number) =>
                  typeof it === 'string'
                    ? { id: `chk_${Date.now()}_${i}`, text: it.trim(), done: false }
                    : {
                        id: String(it?.id || `chk_${Date.now()}_${i}`),
                        text: String(it?.text || '').trim(),
                        done: Boolean(it?.done),
                      }
                )
                .filter((it: any) => it.text)
            : [];
          const kind = p.kind === 'checklist' || normalizedItems.length > 0 ? 'checklist' : 'reminder';
          await studyHrApi.createReminderChecklist(tenantId, {
            kind,
            title,
            category: p.category || 'Général',
            dueDate: p.dueDate || '',
            priority: p.priority === 'high' || p.priority === 'low' ? p.priority : 'medium',
            items: normalizedItems,
            notes: p.notes || '',
          });
          results.push({
            action,
            ok: true,
            message: `${kind === 'checklist' ? 'Checklist' : 'Rappel'} « ${title} » créé(e).`,
            targetSection: 'reminders',
          });
          break;
        }

        case 'UPDATE_REMINDER': {
          const rem = findReminder(p.id, p.targetTitle || p.title);
          if (!rem) throw new Error('Rappel ou checklist introuvable.');
          const nextItems = Array.isArray(p.items)
            ? p.items
                .map((it: any, i: number) =>
                  typeof it === 'string'
                    ? { id: `chk_${Date.now()}_${i}`, text: it.trim(), done: false }
                    : {
                        id: String(it?.id || `chk_${Date.now()}_${i}`),
                        text: String(it?.text || '').trim(),
                        done: Boolean(it?.done),
                      }
                )
                .filter((it: any) => it.text)
            : rem.items;
          await studyHrApi.updateReminderChecklist(tenantId, rem.id, {
            title: p.title ?? rem.title,
            category: p.category ?? rem.category,
            dueDate: p.dueDate ?? rem.dueDate,
            priority: p.priority ?? rem.priority,
            status: p.status ?? rem.status,
            items: nextItems,
            notes: p.notes ?? rem.notes,
          });
          results.push({
            action,
            ok: true,
            message: `${rem.kind === 'checklist' ? 'Checklist' : 'Rappel'} « ${p.title || rem.title} » mis(e) à jour.`,
            targetSection: 'reminders',
          });
          break;
        }

        case 'DELETE_REMINDER': {
          const rem = findReminder(p.id, p.targetTitle || p.title);
          if (!rem) throw new Error('Rappel ou checklist introuvable.');
          await studyHrApi.deleteReminderChecklist(tenantId, rem.id);
          results.push({ action, ok: true, message: `Rappel « ${rem.title} » supprimé.`, targetSection: 'reminders' });
          break;
        }

        // -----------------------------------------------------------------
        // COFFRE DOCUMENTS & REÇUS
        // -----------------------------------------------------------------
        case 'UPDATE_DOCUMENT': {
          const doc = findDoc(p.id, p.targetTitle || p.title);
          if (!doc) throw new Error('Document introuvable dans le coffre.');
          const emp = p.employeeName ? findEmployee(undefined, p.employeeName) : null;
          await studyHrApi.updateDocument(tenantId, doc.id, {
            title: p.title ?? doc.title,
            category: p.category ?? doc.category,
            employeeId: emp ? emp.id : doc.employeeId,
            expiresAt: p.expiresAt ?? doc.expiresAt,
          });
          results.push({
            action,
            ok: true,
            message: `Document « ${p.title || doc.title} » mis à jour.`,
            targetSection: 'documents',
          });
          break;
        }

        case 'DELETE_DOCUMENT': {
          const doc = findDoc(p.id, p.targetTitle || p.title);
          if (!doc) throw new Error('Document introuvable dans le coffre.');
          await studyHrApi.deleteDocument(tenantId, doc.id);
          results.push({ action, ok: true, message: `Document « ${doc.title} » supprimé.`, targetSection: 'documents' });
          break;
        }

        case 'SAVE_ATTACHMENT_TO_VAULT': {
          const att = findSessionAttachment(p.attachmentName || p.fileName, false);
          if (!att || !att.dataUrl) {
            throw new Error(
              'Aucune pièce jointe récente disponible en mémoire. Joignez le fichier ou la photo dans le chat puis réessayez.'
            );
          }
          const emp = p.employeeId || p.employeeName ? findEmployee(p.employeeId, p.employeeName) : null;
          const docTitle = String(p.title || att.name || 'Document archivé').trim();
          const category = String(p.category || 'Reçu / Justificatif').trim();
          await studyHrApi.uploadDocument(tenantId, {
            employeeId: emp?.id || null,
            title: docTitle,
            category,
            classification: 'standard',
            fileName: att.name,
            mimeType: att.mimeType || 'application/octet-stream',
            dataUrl: att.dataUrl,
            expiresAt: p.expiresAt || '',
          });
          results.push({
            action,
            ok: true,
            message: emp
              ? `Pièce jointe « ${docTitle} » archivée dans le Coffre et rattachée à ${emp.firstName} ${emp.lastName}.`
              : `Pièce jointe « ${docTitle} » archivée dans le Coffre (${category}).`,
            targetSection: 'documents',
          });
          break;
        }

        case 'SET_EMPLOYEE_AVATAR': {
          const emp = findEmployee(p.employeeId, p.employeeName, p.matricule);
          if (!emp) throw new Error('Employé introuvable pour définir la photo de profil.');
          const att = findSessionAttachment(p.attachmentName || p.fileName, true);
          if (!att || !att.dataUrl) {
            throw new Error(
              'Aucune photo récente disponible dans le chat. Envoyez une image (JPG, PNG ou WebP) puis réessayez.'
            );
          }
          const avatarUrl = await compressAvatarDataUrl(att.dataUrl);
          await studyHrApi.updateEmployee(tenantId, emp.id, {
            firstName: emp.firstName,
            lastName: emp.lastName,
            jobTitle: emp.jobTitle,
            departmentId: emp.departmentId,
            status: emp.status,
            phone: emp.phone,
            email: emp.email,
            address: emp.address,
            nationalId: emp.nationalId,
            emergencyContactName: emp.emergencyContactName,
            emergencyContactPhone: emp.emergencyContactPhone,
            workMode: emp.workMode,
            payPeriodicity: emp.payPeriodicity,
            baseSalary: emp.baseSalary,
            avatarUrl,
          });
          emp.avatarUrl = avatarUrl;
          results.push({
            action,
            ok: true,
            message: `Photo de profil mise à jour pour ${emp.firstName} ${emp.lastName}.`,
            targetSection: 'employees',
          });
          break;
        }

        case 'GENERATE_EXPORT_FILE': {
          const exportKind = (p.exportKind || 'company_report_pdf') as AxioExportKind;
          const exported = await generateAndDownloadAxioExport({
            workspace,
            exportKind,
            employeeName: p.employeeName,
            periodMonth: p.periodMonth,
            dealTitle: p.dealTitle,
            dealReference: p.dealReference,
            monthFilter: p.monthFilter,
            title: p.title,
          });
          results.push({
            action,
            ok: true,
            message: exported.summary,
          });
          break;
        }

        case 'CREATE_ORGANIZATION': {
          const name = String(p.name || '').trim();
          if (!name) throw new Error('Le nom de la nouvelle société est requis.');
          const created = await studyHrApi.createOrganization({
            name,
            legalName: p.legalName || '',
            country: p.country || workspace.organization.country || "Côte d'Ivoire",
            city: p.city || '',
            currency: p.currency || workspace.organization.currency || 'XOF',
            matriculePrefix: p.matriculePrefix || name.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase() || 'EMP',
          });
          await onReloadOrganizations?.();
          results.push({
            action,
            ok: true,
            message: `Nouvelle société « ${created.name} » créée. Vous pouvez la sélectionner dans le menu en haut à gauche.`,
            targetSection: 'settings',
          });
          break;
        }

        case 'PREPARE_EXTERNAL_MESSAGE': {
          const channelRaw = String(p.channel || 'whatsapp').toLowerCase();
          const recipientName = String(p.recipientName || '').trim();
          const matchedEmp = recipientName ? findEmployee(undefined, recipientName) : null;
          const matchedContact = !matchedEmp && recipientName ? findContact(undefined, recipientName) : null;
          const phone = String(p.phone || matchedEmp?.phone || matchedContact?.phone || '').trim();
          const email = String(p.email || matchedEmp?.email || matchedContact?.email || '').trim();
          const subject = String(p.subject || `Message de ${workspace.organization.name}`).trim();
          const messageBody = String(p.message || '').trim();
          if (!messageBody) throw new Error('Le contenu du message est vide.');

          const cleanDigits = phone.replace(/[^\d]/g, '');
          const links: ActionExternalLink[] = [];

          if (channelRaw === 'whatsapp' || (!channelRaw && cleanDigits)) {
            links.push({
              label: 'Ouvrir WhatsApp',
              kind: 'whatsapp',
              href: cleanDigits
                ? `https://wa.me/${cleanDigits}?text=${encodeURIComponent(messageBody)}`
                : `https://wa.me/?text=${encodeURIComponent(messageBody)}`,
            });
          }
          if (channelRaw === 'email' || (channelRaw !== 'whatsapp' && channelRaw !== 'sms' && email)) {
            links.push({
              label: 'Ouvrir E-mail',
              kind: 'email',
              href: `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(messageBody)}`,
            });
          }
          if (channelRaw === 'sms') {
            links.push({
              label: 'Ouvrir SMS',
              kind: 'sms',
              href: `sms:${encodeURIComponent(phone)}?body=${encodeURIComponent(messageBody)}`,
            });
          }
          // Proposer également les canaux secondaires si coordonnées disponibles
          if (channelRaw !== 'whatsapp' && cleanDigits) {
            links.push({
              label: 'WhatsApp',
              kind: 'whatsapp',
              href: `https://wa.me/${cleanDigits}?text=${encodeURIComponent(messageBody)}`,
            });
          }
          if (channelRaw !== 'email' && email) {
            links.push({
              label: 'E-mail',
              kind: 'email',
              href: `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(messageBody)}`,
            });
          }
          links.push({
            label: 'Copier le message',
            kind: 'copy',
            copyText: messageBody,
          });

          const destLabel = recipientName || phone || email || 'votre destinataire';
          results.push({
            action,
            ok: true,
            message: `Message prêt pour ${destLabel}. Cliquez sur un bouton ci-dessous pour l’envoyer ou le copier.`,
            externalLinks: links,
            messagePreview: messageBody,
          });
          break;
        }

        // -----------------------------------------------------------------
        // PARAMÈTRES SOCIÉTÉ & NAVIGATION
        // -----------------------------------------------------------------
        case 'UPDATE_ORGANIZATION': {
          const org = workspace.organization;
          await studyHrApi.updateOrganization(tenantId, {
            name: p.name ?? org.name,
            legalName: p.legalName ?? org.legalName,
            country: p.country ?? org.country,
            currency: p.currency ?? org.currency,
            matriculePrefix: p.matriculePrefix ?? org.matriculePrefix,
          });
          results.push({
            action,
            ok: true,
            message: `Paramètres de « ${p.name || org.name} » mis à jour.`,
            targetSection: 'settings',
          });
          break;
        }

        case 'NAVIGATE_TO_SECTION': {
          const targetSection = (p.section || 'dashboard') as StudyHrSection;
          onNavigate?.(targetSection);
          results.push({
            action,
            ok: true,
            message: `Menu « ${p.sectionLabel || targetSection} » ouvert.`,
            targetSection,
          });
          break;
        }

        default:
          results.push({ action, ok: false, message: 'Action non prise en charge dans cet espace.' });
      }
    } catch (err: any) {
      results.push({ action, ok: false, message: err?.message || 'Erreur lors de l’exécution.' });
    }
  }

  return results;
}
