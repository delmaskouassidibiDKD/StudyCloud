/**
 * StudyCloud — Client API StudyHR (/api/studyhr/*)
 */

import { getWorkerApiUrl } from './api';
import { getUnifiedAuthToken, refreshStudyCloudSession } from './sessionRefresh';
import { consumeEdgeAiSseStream } from './edgeAiUploadService';
import type {
  AxioAiAttachmentInput,
  AxioAiChatMessage,
  AxioAiConversation,
  AxioAiModelOption,
  AxioAiProposedAction,
  AxioAiWebSource,
  StudyHrAttendancePolicy,
  StudyHrEmployeeHistoryItem,
  StudyHrOrganization,
  StudyHrWorkspacePayload,
} from '../components/studyhr/types';

async function studyHrFetch<T = any>(
  path: string,
  options: {
    method?: string;
    tenantId?: string;
    body?: any;
  } = {}
): Promise<T> {
  const base = getWorkerApiUrl().replace(/\/+$/, '');
  const sep = path.includes('?') ? '&' : '?';
  const url = options.tenantId ? `${base}${path}${sep}tenantId=${encodeURIComponent(options.tenantId)}` : `${base}${path}`;

  const run = async (token: string | null) => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (token) headers['Authorization'] = `Bearer ${token}`;

    return fetch(url, {
      method: options.method || 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  };

  let token = getUnifiedAuthToken();
  let res: Response;
  try {
    res = await run(token);
  } catch {
    throw new Error('Connexion impossible pour le moment. Vérifiez votre connexion internet et réessayez.');
  }

  if (res.status === 401) {
    const refreshed = await refreshStudyCloudSession().catch(() => null);
    if (refreshed) {
      token = getUnifiedAuthToken();
      try {
        res = await run(token);
      } catch {
        throw new Error('Connexion impossible pour le moment. Vérifiez votre connexion internet et réessayez.');
      }
    }
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const rawMsg = typeof data?.error === 'string' ? data.error : typeof data?.message === 'string' ? data.message : '';
    const isTechnical = /\b(R2|D1|SQL|MIME|HMAC|stack|trace|500|502|503|504)\b/i.test(rawMsg);
    let finalMsg = 'Impossible d\'effectuer cette action pour le moment. Veuillez réessayer.';
    if (rawMsg && !isTechnical) {
      finalMsg = rawMsg;
    } else if (res.status === 401) {
      finalMsg = 'Votre session a expiré. Veuillez vous reconnecter.';
    } else if (res.status === 402) {
      finalMsg = rawMsg || 'Crédits IA insuffisants. Rechargez votre solde pour continuer.';
    } else if (res.status === 403) {
      finalMsg = 'Vous n\'avez pas l\'autorisation d\'effectuer cette action.';
    } else if (res.status === 413) {
      finalMsg = rawMsg || 'Espace de stockage insuffisant.';
    } else if (res.status >= 500) {
      finalMsg = 'Service momentanément indisponible. Vérifiez votre connexion et réessayez dans un instant.';
    }
    const err: any = new Error(finalMsg);
    err.status = res.status;
    err.code = data?.code || null;
    err.creditsRemaining = data?.creditsRemaining;
    err.billingStatus = data?.billingStatus;
    throw err;
  }
  return data as T;
}

export const studyHrApi = {
  listOrganizations: () =>
    studyHrFetch<{ organizations: StudyHrOrganization[] }>('/api/studyhr/organizations'),

  searchOrganizationsDirectory: (q: string) =>
    studyHrFetch<{ companies: Array<{ id: string; name: string; country: string; city: string }> }>(
      `/api/studyhr/directory?q=${encodeURIComponent(q)}`
    ),

  joinByAccessCode: (tenantId: string, code: string) =>
    studyHrFetch<{ ok: boolean; tenantId: string; organizationName: string; employeeId: string; employeeName: string }>(
      '/api/studyhr/join',
      { method: 'POST', body: { tenantId, code } }
    ),

  createOrganization: (payload: {
    name: string;
    legalName?: string;
    country?: string;
    city?: string;
    currency?: string;
    timezone?: string;
    matriculePrefix?: string;
  }) => studyHrFetch<{ id: string; name: string }>('/api/studyhr/organizations', { method: 'POST', body: payload }),

  updateOrganization: (orgId: string, payload: Partial<StudyHrOrganization>) =>
    studyHrFetch<{ ok: boolean }>(`/api/studyhr/organizations/${encodeURIComponent(orgId)}`, {
      method: 'PUT',
      tenantId: orgId,
      body: payload,
    }),

  getWorkspace: (tenantId: string) =>
    studyHrFetch<StudyHrWorkspacePayload>('/api/studyhr/workspace', { tenantId }),

  search: (tenantId: string, q: string) =>
    studyHrFetch<{ results: Array<{ type: string; id: string; title: string; subtitle: string; section: string }> }>(
      `/api/studyhr/search?q=${encodeURIComponent(q)}`,
      { tenantId }
    ),

  createCompany: (tenantId: string, payload: any) =>
    studyHrFetch<{ id: string }>('/api/studyhr/companies', { method: 'POST', tenantId, body: payload }),
  deleteCompany: (tenantId: string, id: string) =>
    studyHrFetch<{ ok: boolean }>(`/api/studyhr/companies/${encodeURIComponent(id)}`, { method: 'DELETE', tenantId }),

  createSite: (tenantId: string, payload: any) =>
    studyHrFetch<{ id: string }>('/api/studyhr/sites', { method: 'POST', tenantId, body: payload }),
  deleteSite: (tenantId: string, id: string) =>
    studyHrFetch<{ ok: boolean }>(`/api/studyhr/sites/${encodeURIComponent(id)}`, { method: 'DELETE', tenantId }),

  createDepartment: (tenantId: string, payload: any) =>
    studyHrFetch<{ id: string }>('/api/studyhr/departments', { method: 'POST', tenantId, body: payload }),
  updateDepartment: (tenantId: string, id: string, payload: any) =>
    studyHrFetch<{ ok: boolean }>(`/api/studyhr/departments/${encodeURIComponent(id)}`, { method: 'PUT', tenantId, body: payload }),
  deleteDepartment: (tenantId: string, id: string) =>
    studyHrFetch<{ ok: boolean }>(`/api/studyhr/departments/${encodeURIComponent(id)}`, { method: 'DELETE', tenantId }),

  createTeam: (tenantId: string, payload: any) =>
    studyHrFetch<{ id: string }>('/api/studyhr/teams', { method: 'POST', tenantId, body: payload }),
  deleteTeam: (tenantId: string, id: string) =>
    studyHrFetch<{ ok: boolean }>(`/api/studyhr/teams/${encodeURIComponent(id)}`, { method: 'DELETE', tenantId }),

  createPosition: (tenantId: string, payload: any) =>
    studyHrFetch<{ id: string }>('/api/studyhr/positions', { method: 'POST', tenantId, body: payload }),
  deletePosition: (tenantId: string, id: string) =>
    studyHrFetch<{ ok: boolean }>(`/api/studyhr/positions/${encodeURIComponent(id)}`, { method: 'DELETE', tenantId }),

  createDelegation: (tenantId: string, payload: any) =>
    studyHrFetch<{ id: string }>('/api/studyhr/delegations', { method: 'POST', tenantId, body: payload }),
  revokeDelegation: (tenantId: string, id: string) =>
    studyHrFetch<{ ok: boolean }>(`/api/studyhr/delegations/${encodeURIComponent(id)}`, { method: 'DELETE', tenantId }),

  createEmployee: (tenantId: string, payload: any) =>
    studyHrFetch<{
      id: string;
      matricule: string;
      initialAccessCode?: { code: string; codeHint: string; expiresAt: number; validDays: number } | null;
    }>('/api/studyhr/employees', { method: 'POST', tenantId, body: payload }),
  updateEmployee: (tenantId: string, id: string, payload: any) =>
    studyHrFetch<{ ok: boolean }>(`/api/studyhr/employees/${encodeURIComponent(id)}`, { method: 'PUT', tenantId, body: payload }),
  deleteEmployee: (tenantId: string, id: string) =>
    studyHrFetch<{ ok: boolean }>(`/api/studyhr/employees/${encodeURIComponent(id)}`, { method: 'DELETE', tenantId }),
  importEmployees: (tenantId: string, rows: any[]) =>
    studyHrFetch<{ imported: number; skipped: Array<{ row: number; reason: string }> }>('/api/studyhr/employees/import', {
      method: 'POST',
      tenantId,
      body: { rows },
    }),
  getEmployeeHistory: (tenantId: string, employeeId: string) =>
    studyHrFetch<{ history: StudyHrEmployeeHistoryItem[] }>(
      `/api/studyhr/employees/${encodeURIComponent(employeeId)}/history`,
      { tenantId }
    ),
  generateEmployeeAccessCode: (
    tenantId: string,
    employeeId: string,
    payload: { validDays?: number; resetExistingLink?: boolean } = {}
  ) =>
    studyHrFetch<{
      code: string;
      codeHint: string;
      expiresAt: number;
      validDays: number;
      employeeId: string;
      employeeName: string;
      organizationName: string;
    }>(`/api/studyhr/employees/${encodeURIComponent(employeeId)}/access-code`, {
      method: 'POST',
      tenantId,
      body: payload,
    }),
  revokeEmployeeAccess: (tenantId: string, employeeId: string) =>
    studyHrFetch<{ ok: boolean }>(`/api/studyhr/employees/${encodeURIComponent(employeeId)}/access`, {
      method: 'DELETE',
      tenantId,
    }),
  setEmployeeBlocked: (tenantId: string, employeeId: string, blocked: boolean, reason?: string) =>
    studyHrFetch<{ ok: boolean; blocked: boolean; status: string }>(
      `/api/studyhr/employees/${encodeURIComponent(employeeId)}/block`,
      {
        method: 'POST',
        tenantId,
        body: { blocked, reason },
      }
    ),

  createContract: (tenantId: string, payload: any) =>
    studyHrFetch<{ id: string; version: number }>('/api/studyhr/contracts', { method: 'POST', tenantId, body: payload }),
  deleteContract: (tenantId: string, id: string) =>
    studyHrFetch<{ ok: boolean }>(`/api/studyhr/contracts/${encodeURIComponent(id)}`, { method: 'DELETE', tenantId }),

  uploadDocument: (tenantId: string, payload: any) =>
    studyHrFetch<{ id: string; sizeBytes: number }>('/api/studyhr/documents', { method: 'POST', tenantId, body: payload }),
  updateDocument: (
    tenantId: string,
    id: string,
    payload: {
      title?: string;
      employeeId?: string | null;
      category?: string;
      classification?: string;
      expiresAt?: string;
    }
  ) =>
    studyHrFetch<{ ok: boolean }>(`/api/studyhr/documents/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      tenantId,
      body: payload,
    }),
  deleteDocument: (tenantId: string, id: string) =>
    studyHrFetch<{ ok: boolean }>(`/api/studyhr/documents/${encodeURIComponent(id)}`, { method: 'DELETE', tenantId }),

  updateAttendancePolicy: (tenantId: string, payload: Partial<StudyHrAttendancePolicy>) =>
    studyHrFetch<{ ok: boolean; policy: StudyHrAttendancePolicy }>('/api/studyhr/attendance-policy', {
      method: 'PUT',
      tenantId,
      body: payload,
    }),

  createSchedule: (tenantId: string, payload: any) =>
    studyHrFetch<{ id: string }>('/api/studyhr/schedules', { method: 'POST', tenantId, body: payload }),
  recordAttendance: (tenantId: string, payload: any) =>
    studyHrFetch<{
      id: string;
      workDate: string;
      recordedAt: number;
      localTime: string;
      lateMinutes: number;
      workedMinutes: number;
      overtimeMinutes: number;
    }>('/api/studyhr/attendance', { method: 'POST', tenantId, body: payload }),
  submitAttendanceCorrection: (tenantId: string, payload: any) =>
    studyHrFetch<{ id: string }>('/api/studyhr/attendance/corrections', { method: 'POST', tenantId, body: payload }),
  decideAttendanceCorrection: (tenantId: string, id: string, decision: 'approved' | 'rejected' | 'needs_info', comment?: string) =>
    studyHrFetch<{ ok: boolean; status: string }>(
      `/api/studyhr/attendance/corrections/${encodeURIComponent(id)}/decision`,
      { method: 'POST', tenantId, body: { decision, comment } }
    ),

  createLeaveType: (tenantId: string, payload: any) =>
    studyHrFetch<{ id: string }>('/api/studyhr/leave-types', { method: 'POST', tenantId, body: payload }),
  createHoliday: (tenantId: string, payload: any) =>
    studyHrFetch<{ id: string }>('/api/studyhr/holidays', { method: 'POST', tenantId, body: payload }),
  submitLeaveRequest: (tenantId: string, payload: any) =>
    studyHrFetch<{ id: string; daysCount: number }>('/api/studyhr/leave-requests', { method: 'POST', tenantId, body: payload }),
  decideLeaveRequest: (
    tenantId: string,
    id: string,
    decision: 'approved' | 'rejected' | 'needs_info' | 'cancelled',
    comment?: string
  ) =>
    studyHrFetch<{ ok: boolean; status: string }>(
      `/api/studyhr/leave-requests/${encodeURIComponent(id)}/decision`,
      { method: 'POST', tenantId, body: { decision, comment } }
    ),
  deleteLeaveRequest: (tenantId: string, id: string) =>
    studyHrFetch<{ ok: boolean }>(`/api/studyhr/leave-requests/${encodeURIComponent(id)}`, { method: 'DELETE', tenantId }),

  createJobPosting: (tenantId: string, payload: any) =>
    studyHrFetch<{ id: string }>('/api/studyhr/job-postings', { method: 'POST', tenantId, body: payload }),
  createCandidate: (tenantId: string, payload: any) =>
    studyHrFetch<{ id: string }>('/api/studyhr/candidates', { method: 'POST', tenantId, body: payload }),
  updateCandidate: (tenantId: string, id: string, payload: any) =>
    studyHrFetch<{ ok: boolean }>(`/api/studyhr/candidates/${encodeURIComponent(id)}`, { method: 'PUT', tenantId, body: payload }),
  convertCandidateToEmployee: (tenantId: string, id: string) =>
    studyHrFetch<{ employeeId: string; matricule: string }>(
      `/api/studyhr/candidates/${encodeURIComponent(id)}/convert`,
      { method: 'POST', tenantId, body: {} }
    ),

  createLifecycleTask: (tenantId: string, payload: any) =>
    studyHrFetch<{ id: string }>('/api/studyhr/lifecycle-tasks', { method: 'POST', tenantId, body: payload }),
  updateLifecycleTask: (tenantId: string, id: string, payload: any) =>
    studyHrFetch<{ ok: boolean }>(`/api/studyhr/lifecycle-tasks/${encodeURIComponent(id)}`, { method: 'PUT', tenantId, body: payload }),

  createGoal: (tenantId: string, payload: any) =>
    studyHrFetch<{ id: string }>('/api/studyhr/goals', { method: 'POST', tenantId, body: payload }),
  updateGoal: (tenantId: string, id: string, payload: any) =>
    studyHrFetch<{ ok: boolean }>(`/api/studyhr/goals/${encodeURIComponent(id)}`, { method: 'PUT', tenantId, body: payload }),

  createEvaluation: (tenantId: string, payload: any) =>
    studyHrFetch<{ id: string }>('/api/studyhr/evaluations', { method: 'POST', tenantId, body: payload }),
  updateEvaluation: (tenantId: string, id: string, payload: any) =>
    studyHrFetch<{ ok: boolean }>(`/api/studyhr/evaluations/${encodeURIComponent(id)}`, { method: 'PUT', tenantId, body: payload }),

  createSkillTraining: (tenantId: string, payload: any) =>
    studyHrFetch<{ id: string }>('/api/studyhr/skills-trainings', { method: 'POST', tenantId, body: payload }),

  upsertPayroll: (tenantId: string, payload: any) =>
    studyHrFetch<any>('/api/studyhr/payroll', { method: 'POST', tenantId, body: payload }),
  deletePayroll: (tenantId: string, id: string) =>
    studyHrFetch<{ ok: boolean }>(`/api/studyhr/payroll/${encodeURIComponent(id)}`, { method: 'DELETE', tenantId }),

  createCalendarEvent: (tenantId: string, payload: any) =>
    studyHrFetch<{ id: string }>('/api/studyhr/calendar-events', { method: 'POST', tenantId, body: payload }),
  updateCalendarEvent: (tenantId: string, id: string, payload: any) =>
    studyHrFetch<{ ok: boolean; status?: string }>(`/api/studyhr/calendar-events/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      tenantId,
      body: payload,
    }),
  deleteCalendarEvent: (tenantId: string, id: string) =>
    studyHrFetch<{ ok: boolean }>(`/api/studyhr/calendar-events/${encodeURIComponent(id)}`, { method: 'DELETE', tenantId }),

  // --- Nouveaux modules internes Entreprise (Caisse, Clients/Fournisseurs, Affaires, Rappels/Checklists) ---
  createFinanceEntry: (tenantId: string, payload: any) =>
    studyHrFetch<{ id: string }>('/api/studyhr/finance-entries', { method: 'POST', tenantId, body: payload }),
  updateFinanceEntry: (tenantId: string, id: string, payload: any) =>
    studyHrFetch<{ ok: boolean }>(`/api/studyhr/finance-entries/${encodeURIComponent(id)}`, { method: 'PUT', tenantId, body: payload }),
  deleteFinanceEntry: (tenantId: string, id: string) =>
    studyHrFetch<{ ok: boolean }>(`/api/studyhr/finance-entries/${encodeURIComponent(id)}`, { method: 'DELETE', tenantId }),

  createBusinessContact: (tenantId: string, payload: any) =>
    studyHrFetch<{ id: string }>('/api/studyhr/business-contacts', { method: 'POST', tenantId, body: payload }),
  updateBusinessContact: (tenantId: string, id: string, payload: any) =>
    studyHrFetch<{ ok: boolean }>(`/api/studyhr/business-contacts/${encodeURIComponent(id)}`, { method: 'PUT', tenantId, body: payload }),
  deleteBusinessContact: (tenantId: string, id: string) =>
    studyHrFetch<{ ok: boolean }>(`/api/studyhr/business-contacts/${encodeURIComponent(id)}`, { method: 'DELETE', tenantId }),

  createCommercialDeal: (tenantId: string, payload: any) =>
    studyHrFetch<{ id: string; status: string }>('/api/studyhr/commercial-deals', { method: 'POST', tenantId, body: payload }),
  updateCommercialDeal: (tenantId: string, id: string, payload: any) =>
    studyHrFetch<{ ok: boolean; status: string }>(`/api/studyhr/commercial-deals/${encodeURIComponent(id)}`, { method: 'PUT', tenantId, body: payload }),
  deleteCommercialDeal: (tenantId: string, id: string) =>
    studyHrFetch<{ ok: boolean }>(`/api/studyhr/commercial-deals/${encodeURIComponent(id)}`, { method: 'DELETE', tenantId }),

  createReminderChecklist: (tenantId: string, payload: any) =>
    studyHrFetch<{ id: string }>('/api/studyhr/reminders-checklists', { method: 'POST', tenantId, body: payload }),
  updateReminderChecklist: (tenantId: string, id: string, payload: any) =>
    studyHrFetch<{ ok: boolean; status: string }>(`/api/studyhr/reminders-checklists/${encodeURIComponent(id)}`, { method: 'PUT', tenantId, body: payload }),
  deleteReminderChecklist: (tenantId: string, id: string) =>
    studyHrFetch<{ ok: boolean }>(`/api/studyhr/reminders-checklists/${encodeURIComponent(id)}`, { method: 'DELETE', tenantId }),

  createWorkflow: (tenantId: string, payload: { name: string; domain: string; steps: string[]; slaHours?: number; requireDoubleApproval?: boolean }) =>
    studyHrFetch<{ id: string }>('/api/studyhr/workflows', { method: 'POST', tenantId, body: payload }),
  updateWorkflow: (tenantId: string, id: string, payload: any) =>
    studyHrFetch<{ ok: boolean }>(`/api/studyhr/workflows/${encodeURIComponent(id)}`, { method: 'PUT', tenantId, body: payload }),

  assignMembership: (tenantId: string, payload: any) =>
    studyHrFetch<{ id: string }>('/api/studyhr/memberships', { method: 'POST', tenantId, body: payload }),
  revokeMembership: (tenantId: string, id: string) =>
    studyHrFetch<{ ok: boolean }>(`/api/studyhr/memberships/${encodeURIComponent(id)}`, { method: 'DELETE', tenantId }),

  markNotificationsRead: (tenantId: string) =>
    studyHrFetch<{ ok: boolean }>('/api/studyhr/notifications/read', { method: 'POST', tenantId, body: {} }),
  deleteNotification: (tenantId: string, id: string) =>
    studyHrFetch<{ ok: boolean }>(`/api/studyhr/notifications/${encodeURIComponent(id)}`, { method: 'DELETE', tenantId }),
  clearAllNotifications: (tenantId: string) =>
    studyHrFetch<{ ok: boolean }>('/api/studyhr/notifications', { method: 'DELETE', tenantId }),

  createAnnouncement: (
    tenantId: string,
    payload: {
      title: string;
      message: string;
      kind?: 'info' | 'salary' | 'convocation' | 'event' | 'urgent';
      targetScope?: 'all' | 'section' | 'employee';
      targetDepartmentId?: string | null;
      targetEmployeeId?: string | null;
      eventDate?: string;
      eventTime?: string;
      location?: string;
    }
  ) =>
    studyHrFetch<{ id: string; notifiedCount: number }>('/api/studyhr/announcements', {
      method: 'POST',
      tenantId,
      body: payload,
    }),
  deleteAnnouncement: (tenantId: string, id: string) =>
    studyHrFetch<{ ok: boolean }>(`/api/studyhr/announcements/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      tenantId,
    }),

  logExportAudit: (tenantId: string, payload: { reportType: string; format: string; classification: string; rowCount: number }) =>
    studyHrFetch<{ ok: boolean }>('/api/studyhr/audit/export', { method: 'POST', tenantId, body: payload }),
  deleteAuditEvent: (tenantId: string, id: string) =>
    studyHrFetch<{ ok: boolean }>(`/api/studyhr/audit/${encodeURIComponent(id)}`, { method: 'DELETE', tenantId }),
  clearAllAuditEvents: (tenantId: string) =>
    studyHrFetch<{ ok: boolean }>('/api/studyhr/audit', { method: 'DELETE', tenantId }),

  askAiAssistant: (tenantId: string, prompt: string, taskType: string) =>
    studyHrFetch<{ reply: string; disclaimer: string }>('/api/studyhr/ai-assistant', {
      method: 'POST',
      tenantId,
      body: { prompt, taskType },
    }),

  // --- Assistant IA Axio (parité MaintPro : modèles, conversations persistées, stockage & crédits) ---
  getAiModels: (tenantId: string) =>
    studyHrFetch<{
      models: AxioAiModelOption[];
      hasExplicitAssignments: boolean;
      creditsBalance: number;
      purchasedCredits?: number;
    }>('/api/studyhr/ai/models', { tenantId }),

  listAiConversations: (tenantId: string) =>
    studyHrFetch<{ conversations: AxioAiConversation[] }>('/api/studyhr/ai/conversations', { tenantId }),

  createAiConversation: (tenantId: string, payload: { title?: string; modelId?: string; language?: string } = {}) =>
    studyHrFetch<{ conversation: AxioAiConversation }>('/api/studyhr/ai/conversations', {
      method: 'POST',
      tenantId,
      body: payload,
    }),

  renameAiConversation: (tenantId: string, id: string, title: string) =>
    studyHrFetch<{ ok: boolean; title: string }>(`/api/studyhr/ai/conversations/${encodeURIComponent(id)}`, {
      method: 'PUT',
      tenantId,
      body: { title },
    }),

  deleteAiConversation: (tenantId: string, id: string) =>
    studyHrFetch<{ ok: boolean }>(`/api/studyhr/ai/conversations/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      tenantId,
    }),

  clearAllAiConversations: (tenantId: string) =>
    studyHrFetch<{ ok: boolean }>('/api/studyhr/ai/conversations', {
      method: 'DELETE',
      tenantId,
    }),

  getAiConversationMessages: (tenantId: string, id: string) =>
    studyHrFetch<{ conversation: AxioAiConversation; messages: AxioAiChatMessage[] }>(
      `/api/studyhr/ai/conversations/${encodeURIComponent(id)}/messages`,
      { tenantId }
    ),

  logAiActionExecution: (tenantId: string, conversationId: string, summary: string) =>
    studyHrFetch<{ ok: boolean; messageId: string }>(
      `/api/studyhr/ai/conversations/${encodeURIComponent(conversationId)}/action-log`,
      { method: 'POST', tenantId, body: { summary } }
    ),

  askAi: async (
    tenantId: string,
    payload: {
      prompt: string;
      conversationId?: string | null;
      modelId?: string;
      powerLevel?: 'standard' | 'puissant' | 'ultra';
      language?: string;
      webSearch?: boolean;
      attachments?: AxioAiAttachmentInput[];
    },
    opts?: {
      onStreamDelta?: (chunk: string) => void;
      onStatus?: (status: { stage?: string; label?: string; trace?: any }) => void;
    }
  ): Promise<{
    conversationId: string;
    userMessageId: string;
    assistantMessageId: string;
    answer: string;
    proposedActions: AxioAiProposedAction[];
    followUpQuestions: string[];
    sources: AxioAiWebSource[];
    intent: string;
    modelUsed: string;
    creditsUsed: number;
    creditsRemaining: number | null;
    truncated?: boolean;
    toolTraces?: Array<{ tool: string; label: string; status: string }>;
  }> => {
    if (!opts?.onStreamDelta && !opts?.onStatus) {
      return studyHrFetch('/api/studyhr/ai/assist', {
        method: 'POST',
        tenantId,
        body: payload,
      });
    }

    const base = getWorkerApiUrl().replace(/\/+$/, '');
    const url = `${base}/api/studyhr/ai/assist?tenantId=${encodeURIComponent(tenantId)}`;
    const run = async (token: string | null) => {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream, application/json',
      };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      return fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({ ...payload, stream: true }),
      });
    };

    let res = await run(getUnifiedAuthToken());
    if (res.status === 401) {
      const refreshed = await refreshStudyCloudSession().catch(() => null);
      if (refreshed) res = await run(getUnifiedAuthToken());
    }

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      const err: any = new Error(
        String(data?.error || data?.message || 'Impossible de contacter l’Assistant Axio pour le moment.')
      );
      err.status = res.status;
      err.code = data?.code || null;
      err.creditsRemaining = data?.creditsRemaining;
      throw err;
    }

    return consumeEdgeAiSseStream(res, opts.onStreamDelta, opts.onStatus);
  },
};
