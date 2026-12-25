/**
 * StudyCloud — StudyHR Types & Permissions
 * Définit l'ensemble des entités RH, rôles, permissions granulaires et sections de navigation
 * conformes au cahier des charges StudyHR v1.0.
 */

export type StudyHrRole =
  | 'owner'
  | 'hr_admin'
  | 'hr_director'
  | 'hr_manager'
  | 'payroll_manager'
  | 'executive'
  | 'site_director'
  | 'dept_head'
  | 'manager'
  | 'recruiter'
  | 'training_manager'
  | 'auditor'
  | 'employee';

export type StudyHrSection =
  | 'dashboard'
  | 'employees'
  | 'payroll'
  | 'leaves'
  | 'cashflow'
  | 'contacts'
  | 'documents'
  | 'planning'
  | 'reminders'
  | 'ai_assistant'
  | 'settings'
  // Legacy keys kept for backward compatibility with existing deep-links/notifications
  | 'sections'
  | 'announcements'
  | 'my_space'
  | 'alerts'
  | 'companies'
  | 'departments'
  | 'teams'
  | 'org_chart'
  | 'positions'
  | 'contracts'
  | 'lifecycle'
  | 'attendance'
  | 'schedules'
  | 'overtime'
  | 'leave_balances'
  | 'recruitment'
  | 'performance'
  | 'skills_training'
  | 'reports'
  | 'guide'
  | 'workflows'
  | 'users_roles'
  | 'settings_audit';

export type EmployeeStatus =
  | 'onboarding'
  | 'active'
  | 'intern'
  | 'probation'
  | 'suspended'
  | 'long_leave'
  | 'notice'
  | 'exited'
  | 'archived';

export type ContractType = 'CDI' | 'CDD' | 'stage' | 'alternance' | 'interim' | 'prestation' | 'custom';

export type DocumentClassification =
  | 'standard'
  | 'hr_confidential'
  | 'highly_confidential'
  | 'payroll'
  | 'medical';

export type ApprovalStatus = 'pending' | 'manager_approved' | 'approved' | 'rejected' | 'cancelled' | 'needs_info';

export type CandidateStage =
  | 'new'
  | 'screening'
  | 'hr_interview'
  | 'tech_interview'
  | 'test'
  | 'offer'
  | 'hired'
  | 'rejected'
  | 'withdrawn'
  | 'pool';

export interface StudyHrOrganization {
  id: string;
  ownerUserId: string;
  name: string;
  legalName: string;
  country: string;
  currency: string;
  timezone: string;
  matriculePrefix: string;
  requirePrimaryManager: boolean;
  doubleSalaryApproval: boolean;
  cvRetentionMonths: number;
  logoUrl?: string | null;
  myRole: StudyHrRole;
  myEmployeeId?: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface StudyHrAttendancePolicy {
  clockInWindowStart: string;
  clockInWindowEnd: string;
  workStartTime: string;
  clockOutWindowStart: string;
  clockOutWindowEnd: string;
  workEndTime: string;
  breakMinutes: number;
  toleranceLateMinutes: number;
  strictWindows: boolean;
  workDays: string;
  updatedAt: number;
}

export interface StudyHrEmployeeAccessStatus {
  linked: boolean;
  hasPendingCode: boolean;
  codeHint: string | null;
  codeExpiresAt: number | null;
}

export interface StudyHrMembership {
  id: string;
  tenantId: string;
  userId: string;
  email: string;
  fullName: string;
  role: StudyHrRole;
  companyId: string | null;
  siteId: string | null;
  departmentId: string | null;
  employeeId: string | null;
  status: 'active' | 'suspended';
  createdAt: number;
}

export interface StudyHrCompany {
  id: string;
  tenantId: string;
  name: string;
  code: string;
  registrationNumber: string;
  country: string;
  currency: string;
  address: string;
  status: 'active' | 'archived';
  createdAt: number;
}

export interface StudyHrSite {
  id: string;
  tenantId: string;
  companyId: string | null;
  name: string;
  code: string;
  city: string;
  country: string;
  address: string;
  timezone: string;
  status: 'active' | 'archived';
  createdAt: number;
}

export interface StudyHrDepartment {
  id: string;
  tenantId: string;
  companyId: string | null;
  siteId: string | null;
  parentDepartmentId: string | null;
  name: string;
  code: string;
  headEmployeeId: string | null;
  color: string;
  status: 'active' | 'archived';
  createdAt: number;
}

export interface StudyHrTeam {
  id: string;
  tenantId: string;
  departmentId: string | null;
  name: string;
  code: string;
  leadEmployeeId: string | null;
  createdAt: number;
}

export interface StudyHrPosition {
  id: string;
  tenantId: string;
  departmentId: string | null;
  title: string;
  code: string;
  level: string;
  skills: string;
  responsibilities: string;
  managerPositionId: string | null;
  budgetedCount: number;
  status: 'active' | 'closed';
  createdAt: number;
}

export interface StudyHrDelegation {
  id: string;
  tenantId: string;
  delegatorUserId: string;
  delegatorName: string;
  delegateUserId: string;
  delegateName: string;
  scope: string;
  startDate: string;
  endDate: string;
  status: 'active' | 'expired' | 'revoked';
  createdAt: number;
}

export interface StudyHrEmployee {
  id: string;
  tenantId: string;
  userId: string | null;
  matricule: string;
  firstName: string;
  lastName: string;
  preferredName: string;
  email: string;
  phone: string;
  birthDate: string;
  hireDate: string;
  probationEndDate: string;
  exitDate: string;
  status: EmployeeStatus;
  companyId: string | null;
  siteId: string | null;
  departmentId: string | null;
  teamId: string | null;
  positionId: string | null;
  jobTitle: string;
  managerEmployeeId: string | null;
  workMode: 'onsite' | 'hybrid' | 'remote';
  emergencyContactName: string;
  emergencyContactPhone: string;
  address: string;
  nationalId: string;
  /** Champs confidentiels paie — null si le rôle appelant n'est pas autorisé */
  baseSalary: number | null;
  salaryCurrency: string | null;
  payPeriodicity: string | null;
  bankIban: string | null;
  /** Notes RH confidentielles — null si non autorisé */
  hrConfidentialNotes: string | null;
  avatarUrl: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface StudyHrEmployeeHistoryItem {
  id: string;
  tenantId: string;
  employeeId: string;
  changeType: string;
  effectiveDate: string;
  previousValue: string;
  newValue: string;
  reason: string;
  actorName: string;
  createdAt: number;
}

export interface StudyHrContract {
  id: string;
  tenantId: string;
  employeeId: string;
  parentContractId: string | null;
  version: number;
  contractType: ContractType;
  title: string;
  startDate: string;
  endDate: string;
  probationEndDate: string;
  workHoursPerWeek: number;
  workLocation: string;
  salaryGross: number | null;
  currency: string;
  benefits: string;
  status: 'draft' | 'active' | 'amended' | 'ended' | 'terminated';
  signatories: string;
  notes: string;
  createdAt: number;
}

export interface StudyHrDocument {
  id: string;
  tenantId: string;
  employeeId: string | null;
  title: string;
  category: string;
  classification: DocumentClassification;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  version: number;
  expiresAt: string;
  uploadedByName: string;
  downloadUrl: string | null;
  createdAt: number;
}

export interface StudyHrSchedule {
  id: string;
  tenantId: string;
  name: string;
  scheduleType: 'fixed' | 'flexible' | 'shift' | 'night' | 'part_time';
  startTime: string;
  endTime: string;
  breakMinutes: number;
  workDays: string;
  toleranceLateMinutes: number;
  departmentId: string | null;
  createdAt: number;
}

export interface StudyHrAttendanceEvent {
  id: string;
  tenantId: string;
  employeeId: string;
  workDate: string;
  eventType: 'clock_in' | 'clock_out' | 'break_start' | 'break_end' | 'remote' | 'mission';
  recordedAt: number;
  timezone: string;
  source: 'web' | 'mobile' | 'manager' | 'import' | 'api';
  plannedMinutes: number;
  workedMinutes: number;
  lateMinutes: number;
  overtimeMinutes: number;
  anomalyType: string;
  note: string;
  actorName: string;
}

export interface StudyHrAttendanceCorrection {
  id: string;
  tenantId: string;
  employeeId: string;
  requesterUserId: string;
  workDate: string;
  requestedIn: string;
  requestedOut: string;
  previousSummary: string;
  reason: string;
  status: ApprovalStatus;
  approverName: string;
  approverComment: string;
  createdAt: number;
}

export interface StudyHrLeaveType {
  id: string;
  tenantId: string;
  name: string;
  code: string;
  annualAllowanceDays: number;
  requiresAttachment: boolean;
  isMedical: boolean;
  paid: boolean;
  carryOverMaxDays: number;
  color: string;
}

export interface StudyHrLeaveBalance {
  id: string;
  tenantId: string;
  employeeId: string;
  leaveTypeId: string;
  year: number;
  allocatedDays: number;
  usedDays: number;
  pendingDays: number;
  carriedOverDays: number;
}

export interface StudyHrLeaveRequest {
  id: string;
  tenantId: string;
  employeeId: string;
  requesterUserId: string;
  leaveTypeId: string;
  leaveTypeName: string;
  isMedical: boolean;
  startDate: string;
  endDate: string;
  daysCount: number;
  isHourlyPermission: boolean;
  hoursCount: number;
  reason: string;
  status: ApprovalStatus;
  approverUserId: string | null;
  approverName: string;
  approverComment: string;
  attachmentUrl: string | null;
  createdAt: number;
}

export interface StudyHrHoliday {
  id: string;
  tenantId: string;
  holidayDate: string;
  name: string;
  country: string;
  recurring: boolean;
}

export interface StudyHrJobPosting {
  id: string;
  tenantId: string;
  title: string;
  departmentId: string | null;
  siteId: string | null;
  contractType: ContractType;
  headcount: number;
  budgetMin: number | null;
  budgetMax: number | null;
  currency: string;
  skills: string;
  description: string;
  status: 'draft' | 'pending_approval' | 'open' | 'paused' | 'closed';
  requestedByName: string;
  approvedByName: string;
  createdAt: number;
}

export interface StudyHrCandidate {
  id: string;
  tenantId: string;
  jobPostingId: string;
  fullName: string;
  email: string;
  phone: string;
  source: string;
  stage: CandidateStage;
  score: number | null;
  interviewDate: string;
  interviewerName: string;
  notes: string;
  consentGiven: boolean;
  convertedEmployeeId: string | null;
  createdAt: number;
}

export interface StudyHrLifecycleTask {
  id: string;
  tenantId: string;
  employeeId: string;
  kind: 'onboarding' | 'mobility' | 'offboarding';
  title: string;
  assigneeRole: string;
  dueDate: string;
  status: 'todo' | 'in_progress' | 'done';
  proofNote: string;
  createdAt: number;
}

export interface StudyHrGoal {
  id: string;
  tenantId: string;
  employeeId: string;
  cycleName: string;
  title: string;
  indicator: string;
  targetValue: string;
  weightPercent: number;
  progressPercent: number;
  dueDate: string;
  status: 'active' | 'achieved' | 'at_risk' | 'closed';
  createdAt: number;
}

export interface StudyHrEvaluation {
  id: string;
  tenantId: string;
  employeeId: string;
  cycleName: string;
  reviewerName: string;
  selfSummary: string;
  managerSummary: string;
  privateNotes: string | null;
  rating: number | null;
  progressPlan: string;
  status: 'draft' | 'self_review' | 'manager_review' | 'calibrated' | 'published';
  publishedAt: number | null;
  createdAt: number;
}

export interface StudyHrSkillTraining {
  id: string;
  tenantId: string;
  kind: 'skill' | 'training' | 'certification';
  employeeId: string | null;
  title: string;
  category: string;
  provider: string;
  levelOrStatus: string;
  durationHours: number;
  cost: number | null;
  currency: string;
  obtainedDate: string;
  expiresDate: string;
  mandatory: boolean;
  createdAt: number;
}

export interface StudyHrPayrollVariable {
  id: string;
  tenantId: string;
  employeeId: string;
  periodMonth: string; // YYYY-MM
  baseSalary: number;
  bonusAmount: number;
  allowanceAmount: number;
  overtimeAmount: number;
  deductionAmount: number;
  netEstimate: number;
  currency: string;
  notes: string;
  status: 'draft' | 'validated' | 'paid' | 'locked';
  validatedByName: string;
  createdAt: number;
}

export interface StudyHrCalendarEvent {
  id: string;
  tenantId: string;
  title: string;
  category: 'meeting' | 'visit' | 'delivery' | 'admin' | 'interview' | 'todo' | 'training' | 'hr_deadline';
  eventDate: string; // YYYY-MM-DD
  startTime: string;
  endTime: string;
  participants: string;
  location: string;
  notes: string;
  status?: 'todo' | 'done';
  createdAt: number;
}

export interface AxioFinanceEntry {
  id: string;
  tenantId: string;
  kind: 'income' | 'expense';
  category: string;
  title: string;
  amount: number;
  currency: string;
  entryDate: string; // YYYY-MM-DD
  paymentMethod: string;
  contactId: string | null;
  employeeId: string | null;
  documentId: string | null;
  notes: string;
  createdAt: number;
}

export interface AxioBusinessContact {
  id: string;
  tenantId: string;
  kind: 'client' | 'supplier';
  name: string;
  companyName: string;
  phone: string;
  email: string;
  address: string;
  category: string;
  notes: string;
  createdAt: number;
}

export interface AxioCommercialDeal {
  id: string;
  tenantId: string;
  contactId: string;
  kind: 'invoice' | 'quote' | 'order';
  reference: string;
  title: string;
  totalAmount: number;
  paidAmount: number;
  currency: string;
  issueDate: string;
  dueDate: string;
  status: 'pending' | 'partial' | 'paid' | 'overdue';
  notes: string;
  createdAt: number;
}

export interface AxioChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface AxioReminderChecklist {
  id: string;
  tenantId: string;
  kind: 'reminder' | 'checklist';
  title: string;
  category: string;
  dueDate: string;
  priority: 'low' | 'medium' | 'high';
  status: 'todo' | 'done';
  items: AxioChecklistItem[];
  notes: string;
  createdAt: number;
}

export interface StudyHrWorkflow {
  id: string;
  tenantId: string;
  domain: 'leave' | 'attendance_correction' | 'recruitment' | 'contract' | 'salary_change';
  name: string;
  stepsJson: string;
  slaHours: number;
  requireDoubleApproval: boolean;
  active: boolean;
  version: number;
  updatedAt: number;
}

export interface StudyHrNotification {
  id: string;
  tenantId: string;
  recipientUserId: string;
  title: string;
  body: string;
  severity: 'info' | 'warning' | 'success' | 'error';
  linkSection: StudyHrSection;
  isRead: boolean;
  createdAt: number;
}

export interface StudyHrAnnouncement {
  id: string;
  tenantId: string;
  title: string;
  message: string;
  kind: 'info' | 'salary' | 'convocation' | 'event' | 'urgent';
  targetScope: 'all' | 'section' | 'employee';
  targetDepartmentId: string | null;
  targetEmployeeId: string | null;
  eventDate: string;
  eventTime: string;
  location: string;
  createdByName: string;
  createdAt: number;
}

export interface StudyHrAuditEvent {
  id: string;
  tenantId: string;
  actorUserId: string;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  details: Record<string, any>;
  createdAt: number;
}

export interface StudyHrPermissionsMap {
  canManageOrg: boolean;
  canManageEmployees: boolean;
  canViewPayroll: boolean;
  canManagePayroll: boolean;
  canViewMedical: boolean;
  canApproveLeaves: boolean;
  canManageRecruitment: boolean;
  canManageTraining: boolean;
  canViewAudit: boolean;
  canManageRoles: boolean;
  canExportReports: boolean;
}

export interface StudyHrWorkspacePayload {
  organization: StudyHrOrganization;
  myRole: StudyHrRole;
  myEmployeeId: string | null;
  permissions: StudyHrPermissionsMap;
  attendancePolicy: StudyHrAttendancePolicy;
  serverNow: number;
  serverLocalDate: string;
  serverLocalMinutes: number;
  serverLocalTime: string;
  serverWeekday: string;
  employeeAccessStatus: Record<string, StudyHrEmployeeAccessStatus>;
  companies: StudyHrCompany[];
  sites: StudyHrSite[];
  departments: StudyHrDepartment[];
  teams: StudyHrTeam[];
  positions: StudyHrPosition[];
  delegations: StudyHrDelegation[];
  employees: StudyHrEmployee[];
  contracts: StudyHrContract[];
  documents: StudyHrDocument[];
  schedules: StudyHrSchedule[];
  attendanceEvents: StudyHrAttendanceEvent[];
  attendanceCorrections: StudyHrAttendanceCorrection[];
  leaveTypes: StudyHrLeaveType[];
  leaveBalances: StudyHrLeaveBalance[];
  leaveRequests: StudyHrLeaveRequest[];
  holidays: StudyHrHoliday[];
  jobPostings: StudyHrJobPosting[];
  candidates: StudyHrCandidate[];
  lifecycleTasks: StudyHrLifecycleTask[];
  goals: StudyHrGoal[];
  evaluations: StudyHrEvaluation[];
  skillsTrainings: StudyHrSkillTraining[];
  payrollVariables: StudyHrPayrollVariable[];
  calendarEvents: StudyHrCalendarEvent[];
  workflows: StudyHrWorkflow[];
  memberships: StudyHrMembership[];
  notifications: StudyHrNotification[];
  announcements: StudyHrAnnouncement[];
  auditEvents: StudyHrAuditEvent[];
  financeEntries?: AxioFinanceEntry[];
  businessContacts?: AxioBusinessContact[];
  commercialDeals?: AxioCommercialDeal[];
  remindersChecklists?: AxioReminderChecklist[];
}

export const ROLE_LABELS_FR: Record<StudyHrRole, string> = {
  owner: 'Direction / Propriétaire',
  hr_admin: 'Administrateur',
  hr_director: 'Directeur du personnel',
  hr_manager: 'Gestionnaire personnel',
  payroll_manager: 'Responsable Paie',
  executive: 'Direction Générale',
  site_director: 'Directeur de Site',
  dept_head: 'Chef de Section',
  manager: 'Responsable d\'équipe',
  recruiter: 'Chargé de recrutement',
  training_manager: 'Responsable Formation',
  auditor: 'Auditeur (Lecture seule)',
  employee: 'Employé / Stagiaire',
};

export const EMPLOYEE_STATUS_LABELS: Record<EmployeeStatus, { label: string; tone: 'success' | 'info' | 'warning' | 'error' | 'neutral' | 'violet' }> = {
  onboarding: { label: 'À intégrer', tone: 'info' },
  active: { label: 'Actif', tone: 'success' },
  intern: { label: 'Stagiaire', tone: 'violet' },
  probation: { label: "Période d'essai", tone: 'warning' },
  suspended: { label: 'Suspendu', tone: 'error' },
  long_leave: { label: 'Congé long', tone: 'warning' },
  notice: { label: 'Préavis', tone: 'warning' },
  exited: { label: 'Sorti', tone: 'neutral' },
  archived: { label: 'Archivé', tone: 'neutral' },
};

export type AxioAiActionType =
  | 'CREATE_SECTION'
  | 'UPDATE_SECTION'
  | 'DELETE_SECTION'
  | 'CREATE_EMPLOYEE'
  | 'UPDATE_EMPLOYEE'
  | 'DELETE_EMPLOYEE'
  | 'CREATE_CONTRACT'
  | 'DELETE_CONTRACT'
  | 'SAVE_PAYROLL_VARIABLE'
  | 'MARK_PAYROLL_PAID'
  | 'DELETE_PAYROLL_VARIABLE'
  | 'CREATE_LEAVE_TYPE'
  | 'CREATE_LEAVE_REQUEST'
  | 'DELETE_LEAVE_REQUEST'
  | 'CREATE_FINANCE_ENTRY'
  | 'UPDATE_FINANCE_ENTRY'
  | 'DELETE_FINANCE_ENTRY'
  | 'CREATE_BUSINESS_CONTACT'
  | 'UPDATE_BUSINESS_CONTACT'
  | 'DELETE_BUSINESS_CONTACT'
  | 'CREATE_COMMERCIAL_DEAL'
  | 'UPDATE_COMMERCIAL_DEAL'
  | 'DELETE_COMMERCIAL_DEAL'
  | 'CREATE_CALENDAR_EVENT'
  | 'UPDATE_CALENDAR_EVENT'
  | 'DELETE_CALENDAR_EVENT'
  | 'CREATE_REMINDER'
  | 'UPDATE_REMINDER'
  | 'DELETE_REMINDER'
  | 'SAVE_ATTACHMENT_TO_VAULT'
  | 'SET_EMPLOYEE_AVATAR'
  | 'UPDATE_DOCUMENT'
  | 'DELETE_DOCUMENT'
  | 'UPDATE_ORGANIZATION'
  | 'CREATE_ORGANIZATION'
  | 'GENERATE_EXPORT_FILE'
  | 'PREPARE_EXTERNAL_MESSAGE'
  | 'NAVIGATE_TO_SECTION';

export interface AxioAiModelOption {
  id: string;
  model_id: string;
  source: string;
  provider: string;
  name: string;
  nickname: string;
  technical_name: string;
  is_default: number;
  billing_mode?: string;
  tokens_per_credit?: number;
  min_credits_per_call?: number;
  fixed_credits_per_call?: number;
  supports_power_levels?: boolean;
  direct_file_mode?: boolean;
  paid_credits_only?: boolean;
  detected_vision?: boolean;
  supports_vision?: boolean;
}

export interface AxioAiConversation {
  id: string;
  title: string;
  model_id: string;
  language: string;
  message_count: number;
  last_message_preview: string;
  created_at: number;
  updated_at: number;
}

export interface AxioAiAttachmentMeta {
  name: string;
  kind: 'image' | 'file' | 'audio' | 'video';
  mimeType: string;
  sizeBytes: number;
}

export interface AxioAiAttachmentInput extends AxioAiAttachmentMeta {
  dataUrl?: string;
  /** Copie locale du fichier original (PDF/Word/Excel/Image) pour archivage direct dans le Coffre Documents — jamais envoyée au LLM */
  rawFileDataUrl?: string;
  textContent?: string;
  previewUrl?: string;
  documentImages?: Array<{ base64: string; mimeType: string; name?: string }>;
  videoFrames?: Array<{ base64: string; mimeType: string; name?: string; timestamp?: number }>;
  audioDataUrl?: string;
  audioMimeType?: string;
  visualPagesCount?: number;
}

export interface AxioAiWebSource {
  title: string;
  url: string;
  snippet: string;
}

export interface AxioAiProposedAction {
  id?: string;
  type: AxioAiActionType;
  label: string;
  summary: string;
  category?: string;
  changePreview?: string;
  destructive?: boolean;
  payload: Record<string, any>;
}

export interface AxioAiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  attachments?: AxioAiAttachmentMeta[];
  sources?: AxioAiWebSource[];
  proposedActions?: AxioAiProposedAction[];
  followUpQuestions?: string[];
  modelUsed?: string;
  intent?: string;
  creditsUsed?: number;
  truncated?: boolean;
  createdAt: number;
}

