export type MachineStatus = 'EN_MARCHE' | 'EN_MAINTENANCE' | 'A_LARRET';

export type TaskStatus = 'A_FAIRE' | 'EN_COURS' | 'BLOQUEE_PIECE' | 'RESOLUE';

export type TaskPriority = 'NORMALE' | 'HAUTE' | 'URGENTE';

export type VoucherStep = 'RECU' | 'SIGNE' | 'DEPOSE_CAISSE' | 'PIECES_RECUPEREES';

export type MissingPartStatus = 'A_ACHETER' | 'COMMANDEE' | 'RECUE' | 'MONTEE';

export type BillingDocType = 'DEVIS' | 'FACTURE';

export type BillingDocStatus = 'BROUILLON' | 'ENVOYE' | 'VALIDE' | 'PAYE';

export interface MaintAsset {
  id: string;
  code: string;
  name: string;
  category: string;
  brandModel: string;
  serialNumber: string;
  location: string;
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
  scheduledDate: string; // YYYY-MM-DD (emploi du temps d'origine)
  dueDate: string; // YYYY-MM-DD (date de fin prévue)
  completedDate?: string; // YYYY-MM-DD (date de résolution effective)
  assetId: string;
  assetName: string;
  title: string; // Panne / activité
  description: string;
  priority: TaskPriority;
  status: TaskStatus;
  technicianIds: string[];
  hseChecks: Record<string, boolean>;
  timerRunning: boolean;
  timerStartedAt?: number;
  elapsedSeconds: number;
  downtimeMinutes: number;
  estimatedCostFcfa: number;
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
  number: string; // ex: BON-2026-001
  mode: 'PHOTO_PAPIER' | 'NUMERIQUE';
  date: string; // YYYY-MM-DD
  assetId?: string;
  assetName: string;
  taskId?: string;
  operatorName: string; // Opérateur machine qui a apporté le bon papier
  technicianName: string; // Maintenancier qui signe et dépose à la caisse
  caisseRecipient?: string; // Magasin / Caisse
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
  number: string; // DEV-2026-001 ou FAC-2026-001
  type: BillingDocType;
  status: BillingDocStatus;
  date: string; // YYYY-MM-DD
  validUntil?: string;
  clientOrService: string; // Service interne ou client
  contactPhone?: string;
  assetName?: string;
  subject: string;
  applyVat: boolean;
  vatRate: number; // ex: 18
  lines: BillingLine[];
  notes?: string;
}

export interface TechnicianMember {
  id: string;
  name: string;
  specialty: string;
  phone: string;
  role: 'CHEF' | 'TECHNICIEN' | 'MAGASINIER';
  presence: 'PRESENT' | 'EN_INTERVENTION' | 'ABSENT';
}

export interface WorkshopSettings {
  workshopName: string;
  chiefName: string;
  companyName: string;
  phone: string;
  address: string;
  currency: string;
  defaultVatRate: number;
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
}

export type MaintSection =
  | 'dashboard'
  | 'schedule'
  | 'workboards'
  | 'assets'
  | 'vouchers'
  | 'billing'
  | 'team'
  | 'reports'
  | 'settings';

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
  const vatAmount = doc.applyVat ? Math.round((subtotalHt * (doc.vatRate || 18)) / 100) : 0;
  return {
    subtotalHt,
    vatAmount,
    totalTtc: subtotalHt + vatAmount,
  };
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
  d1RowsCount: number;
  d1TextBytes: number;
  d1EstimatedBytes: number;
  totalBytes: number;
  entities: {
    workshops: number;
    teamMembers: number;
    assets: number;
    tasks: number;
    taskPhotos: number;
    vouchers: number;
    voucherLines: number;
    missingParts: number;
    stockParts: number;
    billingDocs: number;
    billingLines: number;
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
      workshopName: 'Mon Atelier Maintenance',
      chiefName: '',
      companyName: '',
      phone: '',
      address: '',
      currency: 'FCFA',
      defaultVatRate: 18,
      categories: [
        'Machines de production',
        'Compresseurs & Pneumatique',
        'Groupes électrogènes',
        'Manutention & Chariots',
        'Pompes & Hydraulique',
        'Climatisation & Froid',
      ],
      hseChecklist: [
        'Coupure électrique / consignation effectuée',
        'Zone balisée et sécurisée',
        'Équipements de protection (EPI) portés',
      ],
    },
    team: [],
    assets: [],
    tasks: [],
    vouchers: [],
    missingParts: [],
    stockParts: [],
    billingDocs: [],
  };
}

