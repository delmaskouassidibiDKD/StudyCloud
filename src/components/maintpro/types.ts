export type MachineStatus = 'EN_MARCHE' | 'EN_MAINTENANCE' | 'A_LARRET';
export type AssetCriticality = 'A' | 'B' | 'C';

export type TaskStatus =
  | 'A_PLANIFIER'
  | 'PLANIFIE'
  | 'A_FAIRE'
  | 'EN_COURS'
  | 'BLOQUEE_PIECE'
  | 'EN_ATTENTE_VALIDATION'
  | 'RESOLUE'
  | 'CLOTUREE'
  | 'ANNULEE';

export type MaintenanceType = 'CORRECTIF' | 'PREVENTIF' | 'INSPECTION' | 'AMELIORATION';
export type TaskPriority = 'NORMALE' | 'HAUTE' | 'URGENTE';
export type VoucherStep = 'RECU' | 'SIGNE' | 'DEPOSE_CAISSE' | 'PIECES_RECUPEREES';
export type MissingPartStatus = 'A_ACHETER' | 'COMMANDEE' | 'RECUE' | 'MONTEE';
export type BillingDocType = 'DEVIS' | 'FACTURE';
export type BillingDocStatus = 'BROUILLON' | 'ENVOYE' | 'VALIDE' | 'PAYE';

export type RequestStatus =
  | 'BROUILLON'
  | 'SOUMISE'
  | 'A_QUALIFIER'
  | 'APPROUVEE'
  | 'REJETEE'
  | 'CONVERTIE'
  | 'CLOTUREE';

export type PmTriggerType = 'CALENDAIRE' | 'COMPTEUR' | 'CONDITIONNEL';
export type InspectionStatus = 'PLANIFIEE' | 'EN_COURS' | 'TERMINEE' | 'ANOMALIE';
export type DocCategory =
  | 'NOTICE'
  | 'PLAN'
  | 'SCHEMA_ELECTRIQUE'
  | 'CERTIFICAT'
  | 'GARANTIE'
  | 'RAPPORT'
  | 'PROCEDURE'
  | 'HSE'
  | 'AUTRE';

export interface MaintSite {
  id: string;
  code: string;
  name: string;
  building: string;
  zone: string;
  address: string;
  managerName: string;
}

export interface MaintAsset {
  id: string;
  code: string;
  name: string;
  category: string;
  brandModel: string;
  serialNumber: string;
  location: string;
  siteId?: string;
  parentAssetId?: string;
  criticality?: AssetCriticality;
  commissioningDate?: string;
  warrantyUntil?: string;
  acquisitionCostFcfa?: number;
  supplierId?: string;
  qrToken?: string;
  status: MachineStatus;
  preventiveEveryDays: number;
  lastMaintenanceDate: string; // YYYY-MM-DD
  notes?: string;
}

export interface MaintTaskPhoto {
  id: string;
  label: 'Avant' | 'Après' | 'Constat';
  dataUrl: string;
  createdAt: string;
}

export interface MaintTask {
  id: string;
  workOrderNumber?: string;
  maintenanceType?: MaintenanceType;
  siteId?: string;
  requestId?: string;
  planId?: string;
  scheduledDate: string; // YYYY-MM-DD
  dueDate: string; // YYYY-MM-DD
  completedDate?: string; // YYYY-MM-DD
  assetId: string;
  assetName: string;
  title: string;
  description: string;
  symptom?: string;
  rootCause?: string;
  resolutionNotes?: string;
  priority: TaskPriority;
  status: TaskStatus;
  technicianIds: string[];
  hseChecks: Record<string, boolean>;
  timerRunning: boolean;
  timerStartedAt?: number;
  elapsedSeconds: number;
  downtimeMinutes: number;
  estimatedCostFcfa: number;
  laborCostFcfa?: number;
  partsCostFcfa?: number;
  validatedBy?: string;
  validatedAt?: string;
  photos: MaintTaskPhoto[];
  voiceNoteDataUrl?: string;
  voiceNoteDurationSec?: number;
  createdAt: string;
}

export interface VoucherLine {
  id: string;
  ref: string;
  designation: string;
  quantity: number;
  unitPriceFcfa?: number;
}

export interface MaintVoucher {
  id: string;
  number: string;
  mode: 'PHOTO_PAPIER' | 'NUMERIQUE';
  date: string;
  assetId?: string;
  assetName: string;
  taskId?: string;
  operatorName: string;
  technicianName: string;
  caisseRecipient?: string;
  step: VoucherStep;
  photoDataUrl?: string;
  photoEnhanced?: boolean;
  signatureDataUrl?: string;
  signedAt?: string;
  depositedAt?: string;
  retrievedAt?: string;
  notes: string;
  lines: VoucherLine[];
}

export interface MissingPart {
  id: string;
  name: string;
  reference: string;
  quantity: number;
  unitCostFcfa: number;
  assetId?: string;
  assetName: string;
  taskId?: string;
  urgency: TaskPriority;
  status: MissingPartStatus;
  requestedDate: string;
  receivedDate?: string;
  supplier?: string;
}

export interface StockPart {
  id: string;
  reference: string;
  name: string;
  category: string;
  quantity: number;
  minQuantity: number;
  unitCostFcfa: number;
  location: string;
  siteId?: string;
  supplierId?: string;
  unit?: string;
}

export interface StockMovement {
  id: string;
  stockPartId: string;
  partName: string;
  partReference: string;
  movementType: string;
  delta: number;
  quantityAfter: number;
  unitCostFcfa: number;
  taskId?: string;
  technicianName: string;
  reason: string;
  createdAt: string;
}

export interface BillingLine {
  id: string;
  description: string;
  kind: 'MAIN_DOEUVRE' | 'PIECE' | 'AUTRE';
  quantity: number;
  unitPriceFcfa: number;
}

export interface BillingDocument {
  id: string;
  number: string;
  type: BillingDocType;
  status: BillingDocStatus;
  date: string;
  validUntil?: string;
  clientOrService: string;
  contactPhone?: string;
  assetName?: string;
  subject: string;
  applyVat: boolean;
  vatRate: number;
  lines: BillingLine[];
  notes?: string;
}

export interface TechnicianCertification {
  name: string;
  expiresAt: string; // YYYY-MM-DD
}

export type TeamRole =
  | 'PROPRIETAIRE'
  | 'RESPONSABLE'
  | 'PLANIFICATEUR'
  | 'SUPERVISEUR'
  | 'CHEF'
  | 'TECHNICIEN'
  | 'MAGASINIER'
  | 'HSE'
  | 'AUDITEUR'
  | 'DEMANDEUR';

export interface TechnicianMember {
  id: string;
  name: string;
  specialty: string;
  phone: string;
  email?: string;
  siteId?: string;
  role: TeamRole;
  presence: 'PRESENT' | 'EN_INTERVENTION' | 'ABSENT';
  hourlyRateFcfa?: number;
  skills?: string[];
  certifications?: TechnicianCertification[];
}

export interface MaintRequest {
  id: string;
  number: string;
  siteId?: string;
  assetId?: string;
  assetName: string;
  location: string;
  title: string;
  description: string;
  category: string;
  priority: TaskPriority;
  status: RequestStatus;
  requesterName: string;
  requesterContact: string;
  source: 'WEB' | 'QR';
  decisionNote: string;
  convertedTaskId?: string;
  createdAt: string;
}

export interface MaintPmPlan {
  id: string;
  code: string;
  title: string;
  siteId?: string;
  assetId?: string;
  assetName: string;
  triggerType: PmTriggerType;
  intervalDays: number;
  meterUnit: string;
  meterThreshold: number;
  currentMeter: number;
  conditionMetric: string;
  conditionThreshold: string;
  estimatedMinutes: number;
  assignedTechId?: string;
  checklist: string[];
  nextDueDate: string;
  lastTriggeredAt?: string;
  active: boolean;
  notes: string;
}

export interface InspectionPoint {
  id: string;
  label: string;
  expected: string;
  unit: string;
  measured: string;
  result: 'CONFORME' | 'ANOMALIE' | 'NA';
  comment: string;
}

export interface MaintInspection {
  id: string;
  code: string;
  title: string;
  siteId?: string;
  assetId?: string;
  assetName: string;
  inspectorName: string;
  scheduledDate: string;
  completedAt?: string;
  status: InspectionStatus;
  items: InspectionPoint[];
  summary: string;
}

export interface MaintSupplier {
  id: string;
  name: string;
  category: string;
  contactName: string;
  phone: string;
  email: string;
  leadTimeDays: number;
  contractRef: string;
  rating: number;
  notes: string;
}

export interface MaintDocument {
  id: string;
  title: string;
  category: DocCategory;
  assetId?: string;
  assetName: string;
  taskId?: string;
  versionNumber: number;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedBy: string;
  notes: string;
  downloadUrl?: string;
  createdAt: string;
}

export interface MaintAuditEvent {
  id: string;
  actorName: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  meta?: Record<string, any>;
  createdAt: string;
}

export interface MaintKpiMetric {
  value: number | null;
  unit: string;
  label: string;
  formula: string;
  periodLabel: string;
  sampleSize: number;
  insufficientData: boolean;
  note?: string;
}

export interface MaintKpiBundle {
  periodDays: number;
  siteId: string | null;
  counts: {
    totalAssets: number;
    operationalAssets: number;
    maintenanceAssets: number;
    stoppedAssets: number;
    openWorkOrders: number;
    overdueWorkOrders: number;
    preventiveDueCount: number;
    openRequestsCount: number;
    lowStockCount: number;
    pendingVouchersCount: number;
    expiringCertsCount: number;
  };
  metrics: {
    availabilityPct: MaintKpiMetric;
    mttrMinutes: MaintKpiMetric;
    mtbfHours: MaintKpiMetric;
    preventiveRatioPct: MaintKpiMetric;
    resolutionRatePct: MaintKpiMetric;
    periodCostFcfa: MaintKpiMetric;
  };
}

export interface MaintAlert {
  id: string;
  alertKey?: string;
  severity: 'CRITIQUE' | 'ATTENTION' | 'INFO';
  category: 'PANNE' | 'RETARD' | 'PREVENTIF' | 'STOCK' | 'DEMANDE' | 'HABILITATION' | string;
  title: string;
  detail: string;
  section: MaintSection;
  entityId?: string;
  createdAt?: string;
}

export interface MaintAiModelOption {
  id: string;
  model_id: string;
  source: string;
  provider: string;
  name: string;
  nickname: string;
  technical_name: string;
  is_default: number;
  billing_mode: string;
  tokens_per_credit: number;
  min_credits_per_call: number;
  fixed_credits_per_call: number;
  supports_power_levels?: boolean;
  direct_file_mode?: boolean;
  paid_credits_only?: boolean;
}

export interface MaintAiConversation {
  id: string;
  title: string;
  modelId: string;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface MaintAiDraft {
  type: 'REQUEST' | 'WORK_ORDER';
  requiresHumanConfirmation: boolean;
  assetId: string;
  assetName: string;
  title: string;
  priority: 'NORMALE' | 'HAUTE' | 'URGENTE';
  description: string;
}

export interface MaintAiWebSource {
  title: string;
  url: string;
  snippet: string;
}

export interface MaintAiAttachmentMeta {
  name: string;
  kind: 'image' | 'file' | 'audio' | 'video';
  mimeType: string;
  sizeBytes: number;
}

export interface MaintAiAttachmentInput {
  name: string;
  kind: 'image' | 'file' | 'audio' | 'video';
  mimeType: string;
  sizeBytes?: number;
  dataUrl?: string;
  textContent?: string;
  documentImages?: Array<{ base64: string; mimeType: string; name?: string }>;
  videoFrames?: Array<{ base64: string; mimeType: string; name?: string; timestamp?: number }>;
  audioDataUrl?: string;
  audioMimeType?: string;
}

export type MaintAiActionType =
  // Tableaux de suivi 3D
  | 'CREATE_WORKBOARD_SHEET'
  | 'ADD_WORKBOARD_ROWS'
  | 'UPDATE_WORKBOARD_CELLS'
  | 'FORMAT_WORKBOARD'
  | 'ADD_WORKBOARD_COLUMN'
  | 'SYNC_WORKBOARD_MONTH'
  | 'UPDATE_WORKBOARD_TRACKER'
  | 'CONVERT_WORKBOARD_ROW_TO_TASK'
  | 'DELETE_WORKBOARD_ROWS'
  | 'DELETE_WORKBOARD_SHEET'
  // Demandes d'intervention (DI)
  | 'CREATE_REQUEST'
  | 'UPDATE_REQUEST'
  | 'CONVERT_REQUEST_TO_TASK'
  | 'DELETE_REQUEST'
  // Ordres de travail (OT)
  | 'CREATE_TASK'
  | 'UPDATE_TASK'
  | 'CONSUME_TASK_PART'
  | 'ATTACH_CHAT_IMAGE_TO_TASK'
  | 'DELETE_TASK'
  | 'CLEAR_DAY_TASKS'
  // Maintenance préventive
  | 'CREATE_PM_PLAN'
  | 'UPDATE_PM_PLAN'
  | 'TRIGGER_PM_PLAN'
  | 'DELETE_PM_PLAN'
  // Inspections & Rondes
  | 'CREATE_INSPECTION'
  | 'UPDATE_INSPECTION'
  | 'DELETE_INSPECTION'
  // Parc équipements
  | 'CREATE_ASSET'
  | 'UPDATE_ASSET'
  | 'IMPORT_ASSETS_BULK'
  | 'DELETE_ASSET'
  // Sites & Zones
  | 'CREATE_SITE'
  | 'UPDATE_SITE'
  | 'DELETE_SITE'
  // Magasin, Stock, Pièces manquantes & Bons
  | 'CREATE_STOCK_PART'
  | 'ADJUST_STOCK_PART'
  | 'UPDATE_STOCK_PART'
  | 'DELETE_STOCK_PART'
  | 'CREATE_MISSING_PART'
  | 'UPDATE_MISSING_PART'
  | 'DELETE_MISSING_PART'
  | 'CREATE_VOUCHER'
  | 'UPDATE_VOUCHER'
  | 'DELETE_VOUCHER'
  // Fournisseurs
  | 'CREATE_SUPPLIER'
  | 'UPDATE_SUPPLIER'
  | 'DELETE_SUPPLIER'
  // Équipe & Habilitations
  | 'CREATE_TEAM_MEMBER'
  | 'UPDATE_TEAM_MEMBER'
  | 'DELETE_TEAM_MEMBER'
  // Devis & Factures
  | 'CREATE_BILLING_DOC'
  | 'UPDATE_BILLING_DOC'
  | 'CONVERT_QUOTE_TO_INVOICE'
  | 'DELETE_BILLING_DOC'
  // Documents techniques GED
  | 'ARCHIVE_CHAT_ATTACHMENT_TO_GED'
  | 'DELETE_DOCUMENT'
  // Paramètres, Pilotage UI & Exports
  | 'UPDATE_SETTINGS'
  | 'NAVIGATE_AND_FILTER'
  | 'EXPORT_WORKSHOP_REPORT';

export interface MaintAiProposedAction {
  id: string;
  type: MaintAiActionType;
  label: string;
  summary: string;
  targetSection: MaintSection;
  category?: string;
  changePreview?: string;
  destructive?: boolean;
  payload: Record<string, any>;
}

export interface MaintAiToolTrace {
  toolName: string;
  label: string;
  status: 'done' | 'queued';
}

export interface MaintAiChatMessage {
  id: string;
  conversationId: string;
  role: 'user' | 'assistant';
  content: string;
  modelId: string;
  modelLabel: string;
  provider: string;
  sources: Array<{ type: string; ref: string; label: string }>;
  webSources?: MaintAiWebSource[];
  attachments?: MaintAiAttachmentMeta[];
  proposedActions?: MaintAiProposedAction[];
  toolTraces?: MaintAiToolTrace[];
  followUpQuestions?: string[];
  draft: MaintAiDraft | null;
  dataLimits: string[];
  uncertainty: 'FAIBLE' | 'MODEREE' | 'ELEVEE';
  blockedBySafety: boolean;
  tokensUsed: number;
  creditsUsed: number;
  truncated?: boolean;
  createdAt: string;
}

export interface WorkshopSettings {
  workshopName: string;
  chiefName: string;
  companyName: string;
  phone: string;
  address: string;
  currency: string;
  defaultVatRate: number;
  annualBudgetFcfa?: number;
  notificationsEnabled?: boolean;
  categories: string[];
  hseChecklist: string[];
}

export interface MaintProState {
  settings: WorkshopSettings;
  assets: MaintAsset[];
  tasks: MaintTask[];
  vouchers: MaintVoucher[];
  missingParts: MissingPart[];
  stockParts: StockPart[];
  billingDocs: BillingDocument[];
  team: TechnicianMember[];
  sites: MaintSite[];
  requests: MaintRequest[];
  pmPlans: MaintPmPlan[];
  inspections: MaintInspection[];
  suppliers: MaintSupplier[];
  stockMovements: StockMovement[];
  documents: MaintDocument[];
  auditEvents: MaintAuditEvent[];
  kpis?: MaintKpiBundle;
  alerts: MaintAlert[];
  dismissedAlertsCount?: number;
  workboardsUpdatedAt?: number | null;
}

export type MaintSection =
  | 'dashboard'
  | 'requests'
  | 'schedule'
  | 'preventive'
  | 'inspections'
  | 'workboards'
  | 'assets'
  | 'sites'
  | 'vouchers'
  | 'suppliers'
  | 'team'
  | 'billing'
  | 'reports'
  | 'documents'
  | 'lia'
  | 'settings'
  | 'guide';

export function formatIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysIso(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + deltaDays);
  return formatIsoDate(dt);
}

export function formatFrDate(isoDate?: string): string {
  if (!isoDate) return '—';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function formatShortFrDate(isoDate?: string): string {
  if (!isoDate) return '—';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}`;
}

export function formatFcfa(amount: number, currency = 'FCFA'): string {
  const rounded = Math.round(Number.isFinite(amount) ? amount : 0);
  return `${rounded.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} ${currency}`;
}

export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return [h, m, s].map((v) => String(v).padStart(2, '0')).join(':');
}

export function computeBillingTotals(doc: BillingDocument): {
  subtotalHt: number;
  vatAmount: number;
  totalTtc: number;
} {
  const subtotalHt = doc.lines.reduce(
    (sum, line) => sum + (Number(line.quantity) || 0) * (Number(line.unitPriceFcfa) || 0),
    0
  );
  const rate = Number.isFinite(Number(doc.vatRate)) ? Number(doc.vatRate) : 18;
  const vatAmount = doc.applyVat ? Math.round((subtotalHt * Math.max(0, Math.min(100, rate))) / 100) : 0;
  return {
    subtotalHt,
    vatAmount,
    totalTtc: subtotalHt + vatAmount,
  };
}

export function isTaskClosedStatus(status?: string): boolean {
  return status === 'RESOLUE' || status === 'CLOTUREE';
}

export interface MaintProStorageSummary {
  r2FilesCount: number;
  r2Bytes: number;
  taskPhotosCount: number;
  taskPhotosBytes: number;
  voucherMediaCount: number;
  voucherMediaBytes: number;
  voiceNotesCount: number;
  voiceNotesBytes: number;
  documentsCount?: number;
  documentsBytes?: number;
  d1RowsCount: number;
  d1TextBytes: number;
  d1EstimatedBytes: number;
  totalBytes: number;
  entities: {
    workshops: number;
    teamMembers: number;
    team?: number;
    assets: number;
    tasks: number;
    taskPhotos: number;
    vouchers: number;
    voucherLines: number;
    missingParts: number;
    stockParts: number;
    billingDocs: number;
    billingLines: number;
    sites?: number;
    requests?: number;
    pmPlans?: number;
    inspections?: number;
    suppliers?: number;
    documents?: number;
  };
}

export function formatStorageBytesFr(bytes: number): string {
  const b = Math.max(0, Number(bytes) || 0);
  if (b === 0) return '0 o';
  if (b < 1024) return `${b} o`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} Ko`;
  if (b < 1024 * 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(2)} Mo`;
  return `${(b / (1024 * 1024 * 1024)).toFixed(2)} Go`;
}

export function getEmptyMaintProState(): MaintProState {
  return {
    settings: {
      workshopName: 'Atelier Maintenance',
      chiefName: '',
      companyName: '',
      phone: '',
      address: '',
      currency: 'FCFA',
      defaultVatRate: 18,
      annualBudgetFcfa: 0,
      notificationsEnabled: true,
      categories: [
        'Machines de production',
        'Compresseurs & Pneumatique',
        'Groupes électrogènes',
        'Manutention & Chariots',
        'Pompes & Hydraulique',
        'Climatisation & Froid',
        'Tableaux électriques & Transformateurs',
        'Équipements de sécurité',
      ],
      hseChecklist: [
        'Coupure électrique / consignation (LOTO) effectuée',
        'Zone balisée et sécurisée',
        'Équipements de protection individuelle (EPI) portés',
      ],
    },
    team: [],
    assets: [],
    tasks: [],
    vouchers: [],
    missingParts: [],
    stockParts: [],
    billingDocs: [],
    sites: [],
    requests: [],
    pmPlans: [],
    inspections: [],
    suppliers: [],
    stockMovements: [],
    documents: [],
    auditEvents: [],
    alerts: [],
    workboardsUpdatedAt: null,
  };
}
