/**
 * Axio (StudyCloud Entreprise) — Suite d'outils natifs Vercel AI SDK + Zod (100 % Cloudflare Workers Edge)
 *
 * Donne de vrais « yeux » et de vrais « bras » à Agent Delmas sur TOUTE l'application Axio :
 *  - 4 outils de LECTURE temps réel sur D1 (strictement isolés `WHERE tenant_id = ?`) :
 *      1. search_company                      — Recherche transversale (employés, services, clients, fournisseurs, factures, caisse, rappels, planning, documents)
 *      2. get_employee_dossier                — Dossier complet d'un employé (fiche, service, salaire, contrats, paie, absences, documents)
 *      3. get_finance_and_commercial_summary  — Caisse (entrées/sorties/solde + IDs), clients/fournisseurs, factures/devis/commandes
 *      4. get_planning_and_reminders          — Planning des visites/rendez-vous + rappels & checklists avec IDs
 *
 *  - 7 outils d'ACTION TYPÉS (validés par Zod + sanitizeProposedAxioActions + RBAC) couvrant 38 actions métier :
 *      5.  propose_hr_org_action              (Services, Employés, Contrats : créer / modifier / supprimer)
 *      6.  propose_payroll_leave_action       (Salaires/Paie, Marquer payé, Supprimer paie, Types de congés, Absences/Congés)
 *      7.  propose_cashflow_action            (Caisse & Dépenses : ajouter / modifier / supprimer une entrée ou sortie)
 *      8.  propose_commercial_action          (Clients & Fournisseurs + Factures/Devis/Commandes : créer / modifier / encaisser / supprimer)
 *      9.  propose_planning_reminder_action   (Planning & Visites + Échéances & Checklists : créer / modifier / cocher / supprimer)
 *      10. propose_document_action            (Coffre Documents : archiver une pièce jointe du chat, définir la photo de profil d'un employé, renommer/reclasser ou supprimer un document)
 *      11. propose_workspace_action           (Créer/modifier une société, générer & télécharger un PDF/Excel, préparer un message WhatsApp/Email/SMS prêt à envoyer, ouvrir un menu Axio)
 *
 * SÉCURITÉ :
 *  - Isolation stricte par entreprise (`tenant_id`) et par permissions RBAC (`perms`).
 *  - Toutes les écritures et suppressions sont mises en file d'attente pour validation humaine explicite en 1 clic.
 */

import { tool } from 'ai';
import { z } from 'zod';
import { cleanStr, stripPromptInjectionDelimiters } from './maintProSecurity';
import type { AxioAiActionType, AxioAiRouteContext, SanitizedAxioAiAction } from './studyHrAi';

export interface AxioToolTrace {
  toolName: string;
  label: string;
  status: 'done' | 'queued';
}

export interface AxioToolsBuildContext {
  db: any;
  tenantId: string;
  org: any;
  perms: AxioAiRouteContext['perms'];
  myEmployeeId: string | null;
  filterEmployeesByScope: (rows: any[]) => any[];
  sanitizeActions: (rawList: unknown, perms?: AxioAiRouteContext['perms']) => SanitizedAxioAiAction[];
  onToolProgress?: (statusLabel: string, trace: AxioToolTrace) => void;
}

export interface AxioToolsBundle {
  tools: Record<string, any>;
  getCollectedActions: () => SanitizedAxioAiAction[];
  getToolTraces: () => AxioToolTrace[];
  getReadContextDigest: () => string;
}

function normSearch(val: unknown): string {
  return String(val || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function normalizeToolPayloadInput(rawPayload: unknown, extraParamsJson?: string): Record<string, any> {
  let base: Record<string, any> = {};
  if (typeof rawPayload === 'string') {
    try {
      const parsed = JSON.parse(rawPayload);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) base = { ...parsed };
    } catch {}
  } else if (rawPayload && typeof rawPayload === 'object' && !Array.isArray(rawPayload)) {
    base = { ...(rawPayload as Record<string, any>) };
  }
  if (extraParamsJson && typeof extraParamsJson === 'string' && extraParamsJson.trim()) {
    try {
      const parsedExtra = JSON.parse(extraParamsJson);
      if (parsedExtra && typeof parsedExtra === 'object' && !Array.isArray(parsedExtra)) {
        base = { ...base, ...parsedExtra };
      }
    } catch {}
  }
  if (typeof base.items === 'string') {
    try {
      const parsed = JSON.parse(base.items);
      if (Array.isArray(parsed)) base.items = parsed;
    } catch {}
  }
  return base;
}

export function createAxioAgentTools(ctx: AxioToolsBuildContext): AxioToolsBundle {
  const { db, tenantId, org, perms, myEmployeeId, filterEmployeesByScope, sanitizeActions, onToolProgress } = ctx;
  const collectedActions: SanitizedAxioAiAction[] = [];
  const toolTraces: AxioToolTrace[] = [];
  const readDigestParts: string[] = [];

  const recordTrace = (toolName: string, label: string, status: 'done' | 'queued') => {
    const trace: AxioToolTrace = { toolName, label, status };
    toolTraces.push(trace);
    onToolProgress?.(label, trace);
  };

  const recordReadDigest = (toolName: string, data: unknown) => {
    try {
      const serialized = JSON.stringify(data);
      if (serialized && serialized.length > 2) {
        readDigestParts.push(`[${toolName}] ${serialized.slice(0, 1400)}`);
      }
    } catch {}
  };

  const queueAction = (
    toolName: string,
    rawType: AxioAiActionType,
    rawPayload: unknown,
    extraParamsJson?: string,
    customLabel?: string,
    customSummary?: string
  ) => {
    const payload = normalizeToolPayloadInput(rawPayload, extraParamsJson);
    const sanitized = sanitizeActions(
      [
        {
          type: rawType,
          label: customLabel || payload.label || '',
          summary: customSummary || payload.summary || '',
          payload,
        },
      ],
      perms
    );
    if (sanitized.length === 0) {
      return {
        queued: false,
        error: `Action ${rawType} ignorée : permissions insuffisantes ou paramètres requis manquants.`,
      };
    }
    const act = sanitized[0];
    collectedActions.push(act);
    recordTrace(toolName, act.label, 'queued');
    return {
      queued: true,
      actionType: act.type,
      label: act.label,
      summary: act.summary,
      destructive: Boolean(act.destructive),
      message: 'Action préparée et mise en attente de confirmation utilisateur dans la carte ci-dessous.',
    };
  };

  // =========================================================================
  // 1. OUTILS DE LECTURE TEMPS RÉEL (LES « YEUX » D'AXIO)
  // =========================================================================

  const search_company = tool({
    description:
      'Recherche en temps réel dans toute l’entreprise Axio (employés, services, clients, fournisseurs, factures/devis, caisse/dépenses, planning, rappels/checklists, documents) pour récupérer les IDs exacts et détails avant de répondre ou proposer une modification/suppression.',
    inputSchema: z.object({
      query: z.string().describe('Nom, titre, mot-clé, matricule ou référence à rechercher'),
    }),
    execute: async ({ query }) => {
      const q = normSearch(query);
      const [deptsRes, empsRes, contactsRes, dealsRes, finRes, calRes, remRes, docsRes] = await Promise.all([
        db.prepare(`SELECT id, name, code FROM shr_departments WHERE tenant_id = ? LIMIT 120`).bind(tenantId).all().catch(() => ({ results: [] })),
        db.prepare(`SELECT id, matricule, first_name, last_name, job_title, status, department_id, phone, email, base_salary FROM shr_employees WHERE tenant_id = ? LIMIT 250`).bind(tenantId).all().catch(() => ({ results: [] })),
        db.prepare(`SELECT id, kind, name, company_name, phone, email, category FROM shr_business_contacts WHERE tenant_id = ? LIMIT 120`).bind(tenantId).all().catch(() => ({ results: [] })),
        db.prepare(`SELECT id, contact_id, kind, reference, title, total_amount, paid_amount, due_date, status FROM shr_commercial_deals WHERE tenant_id = ? LIMIT 120`).bind(tenantId).all().catch(() => ({ results: [] })),
        db.prepare(`SELECT id, kind, category, title, amount, entry_date, payment_method FROM shr_finance_entries WHERE tenant_id = ? ORDER BY entry_date DESC LIMIT 120`).bind(tenantId).all().catch(() => ({ results: [] })),
        db.prepare(`SELECT id, title, category, event_date, start_time, end_time, location, status FROM shr_calendar_events WHERE tenant_id = ? ORDER BY event_date DESC LIMIT 80`).bind(tenantId).all().catch(() => ({ results: [] })),
        db.prepare(`SELECT id, kind, title, category, due_date, priority, status FROM shr_reminders_checklists WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 80`).bind(tenantId).all().catch(() => ({ results: [] })),
        db.prepare(`SELECT id, title, category, file_name, employee_id, classification FROM shr_documents WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 80`).bind(tenantId).all().catch(() => ({ results: [] })),
      ]);

      const match = (...fields: unknown[]) => !q || fields.some((f) => normSearch(f).includes(q));
      const scopedEmps = filterEmployeesByScope((empsRes?.results || []) as any[]);

      const result = {
        services: ((deptsRes?.results || []) as any[])
          .filter((d) => match(d.name, d.code))
          .slice(0, 12)
          .map((d) => ({ id: d.id, nom: stripPromptInjectionDelimiters(d.name, 70), code: d.code })),
        employes: scopedEmps
          .filter((e) => match(e.first_name, e.last_name, `${e.first_name} ${e.last_name}`, e.matricule, e.job_title, e.phone))
          .slice(0, 15)
          .map((e) => ({
            id: e.id,
            nom: stripPromptInjectionDelimiters(`${e.first_name} ${e.last_name}`.trim(), 80),
            matricule: e.matricule,
            poste: stripPromptInjectionDelimiters(e.job_title, 70),
            statut: e.status,
            ...(perms.canViewPayroll || e.id === myEmployeeId ? { salaireBase: e.base_salary } : {}),
          })),
        contacts: ((contactsRes?.results || []) as any[])
          .filter((c) => match(c.name, c.company_name, c.phone, c.email, c.category))
          .slice(0, 12)
          .map((c) => ({ id: c.id, kind: c.kind, nom: stripPromptInjectionDelimiters(c.name, 70), societe: c.company_name, telephone: c.phone })),
        operationsCommerciales: ((dealsRes?.results || []) as any[])
          .filter((d) => match(d.title, d.reference, d.kind, d.status))
          .slice(0, 12)
          .map((d) => ({ id: d.id, kind: d.kind, ref: d.reference, titre: stripPromptInjectionDelimiters(d.title, 80), total: d.total_amount, paye: d.paid_amount, statut: d.status, echeance: d.due_date })),
        caisse: ((finRes?.results || []) as any[])
          .filter((f) => match(f.title, f.category, f.payment_method, f.entry_date))
          .slice(0, 12)
          .map((f) => ({ id: f.id, kind: f.kind, categorie: f.category, titre: stripPromptInjectionDelimiters(f.title, 80), montant: f.amount, date: f.entry_date })),
        planning: ((calRes?.results || []) as any[])
          .filter((c) => match(c.title, c.category, c.location, c.event_date))
          .slice(0, 10)
          .map((c) => ({ id: c.id, titre: stripPromptInjectionDelimiters(c.title, 80), date: c.event_date, heure: c.start_time, statut: c.status || 'todo' })),
        rappels: ((remRes?.results || []) as any[])
          .filter((r) => match(r.title, r.category, r.priority, r.status))
          .slice(0, 10)
          .map((r) => ({ id: r.id, kind: r.kind, titre: stripPromptInjectionDelimiters(r.title, 80), echeance: r.due_date, priorite: r.priority, statut: r.status })),
        documents: ((docsRes?.results || []) as any[])
          .filter((d) => perms.canManageEmployees || d.classification === 'standard' || (myEmployeeId && d.employee_id === myEmployeeId))
          .filter((d) => match(d.title, d.file_name, d.category))
          .slice(0, 10)
          .map((d) => ({ id: d.id, titre: stripPromptInjectionDelimiters(d.title, 80), fichier: d.file_name, categorie: d.category })),
      };

      recordTrace('search_company', `Recherche « ${cleanStr(query, 40)} »`, 'done');
      recordReadDigest('search_company', result);
      return result;
    },
  });

  const get_employee_dossier = tool({
    description:
      'Lit le dossier complet d’un employé (coordonnées, service, salaire, contrats actifs/passés avec IDs, lignes de paie récentes avec IDs, absences/congés avec IDs, et documents rattachés).',
    inputSchema: z.object({
      employeeQuery: z.string().describe('Nom complet, prénom, matricule ou ID de l’employé'),
    }),
    execute: async ({ employeeQuery }) => {
      const q = normSearch(employeeQuery);
      const empsRes = await db
        .prepare(`SELECT * FROM shr_employees WHERE tenant_id = ? LIMIT 250`)
        .bind(tenantId)
        .all()
        .catch(() => ({ results: [] }));
      const scoped = filterEmployeesByScope((empsRes?.results || []) as any[]);
      const emp = scoped.find(
        (e) =>
          e.id === employeeQuery ||
          normSearch(e.matricule) === q ||
          normSearch(`${e.first_name} ${e.last_name}`).includes(q) ||
          normSearch(`${e.last_name} ${e.first_name}`).includes(q)
      );
      if (!emp) {
        recordTrace('get_employee_dossier', `Employé introuvable (${cleanStr(employeeQuery, 35)})`, 'done');
        return { found: false, message: 'Aucun employé correspondant trouvé.' };
      }

      const [deptRow, contractsRes, payrollRes, leavesRes, docsRes] = await Promise.all([
        emp.department_id
          ? db.prepare(`SELECT id, name, code FROM shr_departments WHERE id = ? AND tenant_id = ? LIMIT 1`).bind(emp.department_id, tenantId).first().catch(() => null)
          : Promise.resolve(null),
        db.prepare(`SELECT id, contract_type, title, start_date, end_date, work_hours_per_week, salary_gross, status FROM shr_contracts WHERE tenant_id = ? AND employee_id = ? ORDER BY created_at DESC LIMIT 15`).bind(tenantId, emp.id).all().catch(() => ({ results: [] })),
        perms.canViewPayroll || emp.id === myEmployeeId
          ? db.prepare(`SELECT id, period_month, base_salary, bonus_amount, allowance_amount, overtime_amount, deduction_amount, net_estimate, status, notes FROM shr_payroll_variables WHERE tenant_id = ? AND employee_id = ? ORDER BY period_month DESC LIMIT 12`).bind(tenantId, emp.id).all().catch(() => ({ results: [] }))
          : Promise.resolve({ results: [] }),
        db.prepare(`SELECT id, leave_type_name, is_medical, start_date, end_date, days_count, status, reason FROM shr_leave_requests WHERE tenant_id = ? AND employee_id = ? ORDER BY created_at DESC LIMIT 15`).bind(tenantId, emp.id).all().catch(() => ({ results: [] })),
        db.prepare(`SELECT id, title, category, file_name, classification, expires_at FROM shr_documents WHERE tenant_id = ? AND employee_id = ? ORDER BY created_at DESC LIMIT 20`).bind(tenantId, emp.id).all().catch(() => ({ results: [] })),
      ]);

      const canSeePay = perms.canViewPayroll || emp.id === myEmployeeId;
      const dossier = {
        found: true,
        employe: {
          id: emp.id,
          matricule: emp.matricule,
          nom: stripPromptInjectionDelimiters(`${emp.first_name} ${emp.last_name}`.trim(), 80),
          poste: stripPromptInjectionDelimiters(emp.job_title, 70),
          service: deptRow ? stripPromptInjectionDelimiters(deptRow.name, 70) : 'Sans service',
          statut: emp.status,
          email: emp.email || '',
          telephone: emp.phone || '',
          adresse: emp.address || '',
          dateEmbauche: emp.hire_date || '',
          modeTravail: emp.work_mode || 'onsite',
          ...(canSeePay ? { salaireBase: emp.base_salary, devise: emp.salary_currency || org.currency || 'XOF' } : {}),
        },
        contrats: ((contractsRes?.results || []) as any[]).map((c) => ({
          id: c.id,
          type: c.contract_type,
          titre: stripPromptInjectionDelimiters(c.title, 70),
          debut: c.start_date,
          fin: c.end_date || '',
          statut: c.status,
          ...(canSeePay ? { salaireBrut: c.salary_gross } : {}),
        })),
        paiesRecentes: canSeePay
          ? ((payrollRes?.results || []) as any[]).map((p) => ({
              id: p.id,
              mois: p.period_month,
              base: p.base_salary,
              primes: p.bonus_amount,
              netEstime: p.net_estimate,
              statut: p.status,
            }))
          : [],
        absences: ((leavesRes?.results || []) as any[]).map((l) => ({
          id: l.id,
          type: l.is_medical && !perms.canViewMedical ? 'Absence justifiée' : stripPromptInjectionDelimiters(l.leave_type_name, 60),
          debut: l.start_date,
          fin: l.end_date,
          jours: l.days_count,
          statut: l.status,
        })),
        documents: ((docsRes?.results || []) as any[]).map((d) => ({
          id: d.id,
          titre: stripPromptInjectionDelimiters(d.title, 70),
          categorie: d.category,
          fichier: d.file_name,
          expiration: d.expires_at || '',
        })),
      };

      recordTrace('get_employee_dossier', `Dossier ${dossier.employe.nom}`, 'done');
      recordReadDigest('get_employee_dossier', dossier);
      return dossier;
    },
  });

  const get_finance_and_commercial_summary = tool({
    description:
      'Consulte l’état détaillé de la Caisse & Dépenses (entrées, sorties, solde, dernières écritures avec IDs) et du Suivi Commercial (clients, fournisseurs, factures impayées/partielles/payées, devis et commandes avec IDs).',
    inputSchema: z.object({
      monthFilter: z.string().optional().describe('Filtre mois optionnel YYYY-MM'),
    }),
    execute: async ({ monthFilter }) => {
      const [finRes, contactsRes, dealsRes] = await Promise.all([
        db.prepare(`SELECT id, kind, category, title, amount, currency, entry_date, payment_method, notes FROM shr_finance_entries WHERE tenant_id = ? ORDER BY entry_date DESC LIMIT 150`).bind(tenantId).all().catch(() => ({ results: [] })),
        db.prepare(`SELECT id, kind, name, company_name, phone, email, category FROM shr_business_contacts WHERE tenant_id = ? ORDER BY name ASC LIMIT 100`).bind(tenantId).all().catch(() => ({ results: [] })),
        db.prepare(`SELECT id, contact_id, kind, reference, title, total_amount, paid_amount, issue_date, due_date, status FROM shr_commercial_deals WHERE tenant_id = ? ORDER BY issue_date DESC LIMIT 100`).bind(tenantId).all().catch(() => ({ results: [] })),
      ]);

      const finAll = (finRes?.results || []) as any[];
      const fin = monthFilter && /^\d{4}-\d{2}$/.test(monthFilter)
        ? finAll.filter((f) => String(f.entry_date || '').startsWith(monthFilter))
        : finAll;

      const totalIncome = fin.filter((f) => f.kind === 'income').reduce((s, f) => s + Number(f.amount || 0), 0);
      const totalExpense = fin.filter((f) => f.kind === 'expense').reduce((s, f) => s + Number(f.amount || 0), 0);
      const contacts = (contactsRes?.results || []) as any[];
      const contactById = new Map(contacts.map((c) => [c.id, stripPromptInjectionDelimiters(c.name, 60)]));
      const deals = (dealsRes?.results || []) as any[];

      const summary = {
        devise: org.currency || 'XOF',
        filtreMois: monthFilter || 'tous',
        caisse: {
          totalEntrees: totalIncome,
          totalSorties: totalExpense,
          solde: totalIncome - totalExpense,
          ecritures: fin.slice(0, 35).map((f) => ({
            id: f.id,
            kind: f.kind,
            date: f.entry_date,
            categorie: f.category,
            titre: stripPromptInjectionDelimiters(f.title, 80),
            montant: Number(f.amount || 0),
            mode: f.payment_method,
          })),
        },
        clients: contacts.filter((c) => c.kind === 'client').slice(0, 30).map((c) => ({ id: c.id, nom: stripPromptInjectionDelimiters(c.name, 70), societe: c.company_name, tel: c.phone })),
        fournisseurs: contacts.filter((c) => c.kind === 'supplier').slice(0, 30).map((c) => ({ id: c.id, nom: stripPromptInjectionDelimiters(c.name, 70), societe: c.company_name, tel: c.phone })),
        operationsCommerciales: deals.slice(0, 35).map((d) => ({
          id: d.id,
          contact: contactById.get(d.contact_id) || d.contact_id,
          kind: d.kind,
          ref: d.reference,
          titre: stripPromptInjectionDelimiters(d.title, 80),
          total: Number(d.total_amount || 0),
          paye: Number(d.paid_amount || 0),
          resteAPayer: Math.max(0, Number(d.total_amount || 0) - Number(d.paid_amount || 0)),
          echeance: d.due_date || '',
          statut: d.status,
        })),
      };

      recordTrace('get_finance_and_commercial_summary', 'Lecture Caisse & Commercial', 'done');
      recordReadDigest('get_finance_and_commercial_summary', summary);
      return summary;
    },
  });

  const get_planning_and_reminders = tool({
    description:
      'Lit le planning des visites/réunions/livraisons ET la liste complète des rappels d’échéances & checklists avec leurs IDs et items.',
    inputSchema: z.object({
      onlyOpen: z.boolean().optional().describe('Si true, ne renvoie que les tâches/rappels non terminés'),
    }),
    execute: async ({ onlyOpen }) => {
      const [calRes, remRes] = await Promise.all([
        db.prepare(`SELECT id, title, category, event_date, start_time, end_time, location, participants, notes, status FROM shr_calendar_events WHERE tenant_id = ? ORDER BY event_date ASC LIMIT 60`).bind(tenantId).all().catch(() => ({ results: [] })),
        db.prepare(`SELECT id, kind, title, category, due_date, priority, status, items_json, notes FROM shr_reminders_checklists WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 60`).bind(tenantId).all().catch(() => ({ results: [] })),
      ]);

      const events = ((calRes?.results || []) as any[])
        .filter((e) => !onlyOpen || (e.status || 'todo') !== 'done')
        .slice(0, 30)
        .map((e) => ({
          id: e.id,
          titre: stripPromptInjectionDelimiters(e.title, 80),
          categorie: e.category,
          date: e.event_date,
          debut: e.start_time,
          fin: e.end_time,
          lieu: stripPromptInjectionDelimiters(e.location, 60),
          statut: e.status || 'todo',
        }));

      const reminders = ((remRes?.results || []) as any[])
        .filter((r) => !onlyOpen || r.status !== 'done')
        .slice(0, 30)
        .map((r) => {
          let items: any[] = [];
          try {
            items = JSON.parse(r.items_json || '[]');
          } catch {}
          return {
            id: r.id,
            kind: r.kind,
            titre: stripPromptInjectionDelimiters(r.title, 80),
            categorie: r.category,
            echeance: r.due_date || '',
            priorite: r.priority,
            statut: r.status,
            items: Array.isArray(items) ? items.slice(0, 12) : [],
          };
        });

      const out = { planning: events, rappelsEtChecklists: reminders };
      recordTrace('get_planning_and_reminders', 'Lecture Planning & Rappels', 'done');
      recordReadDigest('get_planning_and_reminders', out);
      return out;
    },
  });

  // =========================================================================
  // 2. OUTILS D'ACTION TYPÉS (LES « BRAS » D'AXIO — VALIDATION HUMAINE)
  // =========================================================================

  const propose_hr_org_action = tool({
    description:
      'Propose une action sur les Services, les Employés ou les Contrats : créer/renommer/supprimer un service (CREATE_SECTION, UPDATE_SECTION, DELETE_SECTION), créer/modifier/supprimer un employé (CREATE_EMPLOYEE, UPDATE_EMPLOYEE, DELETE_EMPLOYEE), ou créer/supprimer un contrat (CREATE_CONTRACT, DELETE_CONTRACT).',
    inputSchema: z.object({
      actionType: z.enum([
        'CREATE_SECTION',
        'UPDATE_SECTION',
        'DELETE_SECTION',
        'CREATE_EMPLOYEE',
        'UPDATE_EMPLOYEE',
        'DELETE_EMPLOYEE',
        'CREATE_CONTRACT',
        'DELETE_CONTRACT',
      ]),
      label: z.string().optional().describe('Titre court de l’action'),
      summary: z.string().optional().describe('Résumé clair de ce qui va être enregistré ou supprimé'),
      payload: z
        .object({
          id: z.string().optional(),
          name: z.string().optional(),
          targetName: z.string().optional(),
          code: z.string().optional(),
          color: z.string().optional(),
          parentSectionName: z.string().optional(),
          firstName: z.string().optional(),
          lastName: z.string().optional(),
          employeeId: z.string().optional(),
          employeeName: z.string().optional(),
          matricule: z.string().optional(),
          jobTitle: z.string().optional(),
          sectionName: z.string().optional(),
          status: z.string().optional(),
          email: z.string().optional(),
          phone: z.string().optional(),
          address: z.string().optional(),
          nationalId: z.string().optional(),
          emergencyContactName: z.string().optional(),
          emergencyContactPhone: z.string().optional(),
          hireDate: z.string().optional(),
          workMode: z.string().optional(),
          payPeriodicity: z.string().optional(),
          baseSalary: z.number().optional(),
          contractType: z.string().optional(),
          title: z.string().optional(),
          startDate: z.string().optional(),
          endDate: z.string().optional(),
          workHoursPerWeek: z.number().optional(),
          salaryGross: z.number().optional(),
        })
        .passthrough()
        .optional(),
      payloadJson: z.string().optional(),
    }),
    execute: async ({ actionType, label, summary, payload, payloadJson }) =>
      queueAction('propose_hr_org_action', actionType, payload ?? payloadJson, payload ? payloadJson : undefined, label, summary),
  });

  const propose_payroll_leave_action = tool({
    description:
      'Propose une action sur les Salaires & Paie ou les Absences & Congés : enregistrer/modifier une fiche de paie (SAVE_PAYROLL_VARIABLE), marquer un salaire comme payé avec écriture optionnelle en caisse (MARK_PAYROLL_PAID), supprimer une ligne de paie (DELETE_PAYROLL_VARIABLE), créer un type d’absence/congé (CREATE_LEAVE_TYPE), enregistrer une absence/congé (CREATE_LEAVE_REQUEST), ou supprimer une absence (DELETE_LEAVE_REQUEST).',
    inputSchema: z.object({
      actionType: z.enum([
        'SAVE_PAYROLL_VARIABLE',
        'MARK_PAYROLL_PAID',
        'DELETE_PAYROLL_VARIABLE',
        'CREATE_LEAVE_TYPE',
        'CREATE_LEAVE_REQUEST',
        'DELETE_LEAVE_REQUEST',
      ]),
      label: z.string().optional(),
      summary: z.string().optional(),
      payload: z
        .object({
          id: z.string().optional(),
          employeeId: z.string().optional(),
          employeeName: z.string().optional(),
          periodMonth: z.string().optional(),
          baseSalary: z.number().optional(),
          bonusAmount: z.number().optional(),
          allowanceAmount: z.number().optional(),
          overtimeAmount: z.number().optional(),
          deductionAmount: z.number().optional(),
          status: z.string().optional(),
          recordInCashflow: z.boolean().optional(),
          paymentMethod: z.string().optional(),
          name: z.string().optional(),
          code: z.string().optional(),
          annualAllowanceDays: z.number().optional(),
          paid: z.boolean().optional(),
          isMedical: z.boolean().optional(),
          leaveTypeName: z.string().optional(),
          startDate: z.string().optional(),
          endDate: z.string().optional(),
          reason: z.string().optional(),
          notes: z.string().optional(),
        })
        .passthrough()
        .optional(),
      payloadJson: z.string().optional(),
    }),
    execute: async ({ actionType, label, summary, payload, payloadJson }) =>
      queueAction('propose_payroll_leave_action', actionType, payload ?? payloadJson, payload ? payloadJson : undefined, label, summary),
  });

  const propose_cashflow_action = tool({
    description:
      'Propose une action dans le menu Caisse & Dépenses : enregistrer une recette/entrée ou une dépense/sortie (CREATE_FINANCE_ENTRY), modifier une écriture de caisse existante (UPDATE_FINANCE_ENTRY), ou supprimer une écriture de caisse (DELETE_FINANCE_ENTRY).',
    inputSchema: z.object({
      actionType: z.enum(['CREATE_FINANCE_ENTRY', 'UPDATE_FINANCE_ENTRY', 'DELETE_FINANCE_ENTRY']),
      label: z.string().optional(),
      summary: z.string().optional(),
      payload: z
        .object({
          id: z.string().optional(),
          targetTitle: z.string().optional(),
          kind: z.enum(['income', 'expense']).optional(),
          category: z.string().optional(),
          title: z.string().optional(),
          amount: z.number().optional(),
          entryDate: z.string().optional(),
          paymentMethod: z.string().optional(),
          contactName: z.string().optional(),
          employeeName: z.string().optional(),
          notes: z.string().optional(),
        })
        .passthrough()
        .optional(),
      payloadJson: z.string().optional(),
    }),
    execute: async ({ actionType, label, summary, payload, payloadJson }) =>
      queueAction('propose_cashflow_action', actionType, payload ?? payloadJson, payload ? payloadJson : undefined, label, summary),
  });

  const propose_commercial_action = tool({
    description:
      'Propose une action dans le menu Clients & Fournisseurs / Suivi Commercial : créer, modifier ou supprimer un client/fournisseur (CREATE_BUSINESS_CONTACT, UPDATE_BUSINESS_CONTACT, DELETE_BUSINESS_CONTACT) ; créer, modifier/encaisser ou supprimer une facture, un devis ou une commande (CREATE_COMMERCIAL_DEAL, UPDATE_COMMERCIAL_DEAL, DELETE_COMMERCIAL_DEAL).',
    inputSchema: z.object({
      actionType: z.enum([
        'CREATE_BUSINESS_CONTACT',
        'UPDATE_BUSINESS_CONTACT',
        'DELETE_BUSINESS_CONTACT',
        'CREATE_COMMERCIAL_DEAL',
        'UPDATE_COMMERCIAL_DEAL',
        'DELETE_COMMERCIAL_DEAL',
      ]),
      label: z.string().optional(),
      summary: z.string().optional(),
      payload: z
        .object({
          id: z.string().optional(),
          targetName: z.string().optional(),
          targetTitle: z.string().optional(),
          kind: z.string().optional(),
          name: z.string().optional(),
          companyName: z.string().optional(),
          phone: z.string().optional(),
          email: z.string().optional(),
          address: z.string().optional(),
          category: z.string().optional(),
          contactId: z.string().optional(),
          contactName: z.string().optional(),
          reference: z.string().optional(),
          title: z.string().optional(),
          totalAmount: z.number().optional(),
          paidAmount: z.number().optional(),
          issueDate: z.string().optional(),
          dueDate: z.string().optional(),
          status: z.string().optional(),
          notes: z.string().optional(),
        })
        .passthrough()
        .optional(),
      payloadJson: z.string().optional(),
    }),
    execute: async ({ actionType, label, summary, payload, payloadJson }) =>
      queueAction('propose_commercial_action', actionType, payload ?? payloadJson, payload ? payloadJson : undefined, label, summary),
  });

  const propose_planning_reminder_action = tool({
    description:
      'Propose une action sur le Planning & Visites ou les Échéances & Checklists : créer/modifier/marquer terminé/supprimer une activité du planning (CREATE_CALENDAR_EVENT, UPDATE_CALENDAR_EVENT, DELETE_CALENDAR_EVENT) ou créer/modifier/cocher/supprimer un rappel ou une checklist (CREATE_REMINDER, UPDATE_REMINDER, DELETE_REMINDER).',
    inputSchema: z.object({
      actionType: z.enum([
        'CREATE_CALENDAR_EVENT',
        'UPDATE_CALENDAR_EVENT',
        'DELETE_CALENDAR_EVENT',
        'CREATE_REMINDER',
        'UPDATE_REMINDER',
        'DELETE_REMINDER',
      ]),
      label: z.string().optional(),
      summary: z.string().optional(),
      payload: z
        .object({
          id: z.string().optional(),
          targetTitle: z.string().optional(),
          kind: z.string().optional(),
          title: z.string().optional(),
          category: z.string().optional(),
          eventDate: z.string().optional(),
          startTime: z.string().optional(),
          endTime: z.string().optional(),
          location: z.string().optional(),
          participants: z.string().optional(),
          dueDate: z.string().optional(),
          priority: z.string().optional(),
          status: z.string().optional(),
          items: z.array(z.any()).optional(),
          notes: z.string().optional(),
        })
        .passthrough()
        .optional(),
      payloadJson: z.string().optional(),
    }),
    execute: async ({ actionType, label, summary, payload, payloadJson }) =>
      queueAction('propose_planning_reminder_action', actionType, payload ?? payloadJson, payload ? payloadJson : undefined, label, summary),
  });

  const propose_document_action = tool({
    description:
      'Propose une action sur le Coffre Documents & Photos : archiver directement un fichier/photo/reçu joint dans le chat vers le Coffre Documents (SAVE_ATTACHMENT_TO_VAULT), définir une photo jointe dans le chat comme photo de profil d’un employé (SET_EMPLOYEE_AVATAR), renommer/reclasser/rattacher un document existant (UPDATE_DOCUMENT) ou supprimer un document (DELETE_DOCUMENT).',
    inputSchema: z.object({
      actionType: z.enum(['SAVE_ATTACHMENT_TO_VAULT', 'SET_EMPLOYEE_AVATAR', 'UPDATE_DOCUMENT', 'DELETE_DOCUMENT']),
      label: z.string().optional(),
      summary: z.string().optional(),
      payload: z
        .object({
          id: z.string().optional(),
          targetTitle: z.string().optional(),
          attachmentName: z.string().optional().describe('Nom exact du fichier ou de l’image jointe dans la discussion'),
          title: z.string().optional(),
          category: z.string().optional().describe('Ex: Reçu, Facture, Contrat, CNI / Identité, Paie, Administratif, Autre'),
          employeeId: z.string().optional(),
          employeeName: z.string().optional(),
          expiresAt: z.string().optional(),
        })
        .passthrough()
        .optional(),
      payloadJson: z.string().optional(),
    }),
    execute: async ({ actionType, label, summary, payload, payloadJson }) =>
      queueAction('propose_document_action', actionType, payload ?? payloadJson, payload ? payloadJson : undefined, label, summary),
  });

  const propose_workspace_action = tool({
    description:
      'Propose une action avancée sur Axio : modifier les paramètres société (UPDATE_ORGANIZATION), créer une nouvelle société ou filiale (CREATE_ORGANIZATION), générer et télécharger un vrai fichier PDF ou Excel en 1 clic (GENERATE_EXPORT_FILE : bulletin de paie PDF, facture/devis PDF, bilan complet PDF, journal de caisse Excel, liste employés Excel, état de paie Excel), préparer un message WhatsApp/E-mail/SMS prêt à ouvrir et envoyer (PREPARE_EXTERNAL_MESSAGE), ou ouvrir directement un menu Axio précis (NAVIGATE_TO_SECTION).',
    inputSchema: z.object({
      actionType: z.enum([
        'UPDATE_ORGANIZATION',
        'CREATE_ORGANIZATION',
        'GENERATE_EXPORT_FILE',
        'PREPARE_EXTERNAL_MESSAGE',
        'NAVIGATE_TO_SECTION',
      ]),
      label: z.string().optional(),
      summary: z.string().optional(),
      payload: z
        .object({
          name: z.string().optional(),
          legalName: z.string().optional(),
          country: z.string().optional(),
          city: z.string().optional(),
          currency: z.string().optional(),
          matriculePrefix: z.string().optional(),
          exportKind: z
            .enum([
              'payroll_slip',
              'invoice_pdf',
              'company_report_pdf',
              'cashflow_excel',
              'employees_excel',
              'payroll_excel',
            ])
            .optional(),
          employeeName: z.string().optional(),
          periodMonth: z.string().optional(),
          dealTitle: z.string().optional(),
          dealReference: z.string().optional(),
          monthFilter: z.string().optional(),
          title: z.string().optional(),
          channel: z.enum(['whatsapp', 'email', 'sms']).optional(),
          recipientName: z.string().optional(),
          recipientPhone: z.string().optional(),
          recipientEmail: z.string().optional(),
          subject: z.string().optional(),
          message: z.string().optional(),
          section: z
            .enum(['dashboard', 'employees', 'payroll', 'leaves', 'cashflow', 'contacts', 'documents', 'planning', 'reminders', 'settings'])
            .optional(),
          sectionLabel: z.string().optional(),
        })
        .passthrough()
        .optional(),
      payloadJson: z.string().optional(),
    }),
    execute: async ({ actionType, label, summary, payload, payloadJson }) =>
      queueAction('propose_workspace_action', actionType, payload ?? payloadJson, payload ? payloadJson : undefined, label, summary),
  });

  return {
    tools: {
      search_company,
      get_employee_dossier,
      get_finance_and_commercial_summary,
      get_planning_and_reminders,
      propose_hr_org_action,
      propose_payroll_leave_action,
      propose_cashflow_action,
      propose_commercial_action,
      propose_planning_reminder_action,
      propose_document_action,
      propose_workspace_action,
    },
    getCollectedActions: () => collectedActions.slice(0, 16),
    getToolTraces: () => toolTraces.slice(0, 20),
    getReadContextDigest: () => readDigestParts.slice(-4).join('\n').slice(0, 4200),
  };
}
