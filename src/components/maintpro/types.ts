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

export function getDefaultMaintProState(): MaintProState {
  const today = formatIsoDate(new Date());
  const yesterday = addDaysIso(today, -1);
  const twoDaysAgo = addDaysIso(today, -2);
  const tomorrow = addDaysIso(today, 1);
  const inThreeDays = addDaysIso(today, 3);

  const defaultHse = [
    'Coupure électrique / consignation effectuée',
    'Zone balisée et sécurisée',
    'Équipements de protection (EPI) portés',
  ];

  return {
    settings: {
      workshopName: 'Atelier Maintenance Générale',
      chiefName: 'Chef Maintenancier',
      companyName: 'Service Technique & Maintenance',
      phone: '+225 07 00 00 00 00',
      address: 'Zone Industrielle — Atelier Principal',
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
      hseChecklist: defaultHse,
    },
    team: [
      {
        id: 'tech-1',
        name: 'Kouassi Yao',
        specialty: 'Chef Atelier / Électromécanique',
        phone: '07 48 12 30 11',
        role: 'CHEF',
        presence: 'PRESENT',
      },
      {
        id: 'tech-2',
        name: 'Traoré Moussa',
        specialty: 'Mécanique industrielle & Hydraulique',
        phone: '05 64 21 90 45',
        role: 'TECHNICIEN',
        presence: 'EN_INTERVENTION',
      },
      {
        id: 'tech-3',
        name: 'Bamba Idrissa',
        specialty: 'Électricité industrielle & Automatisme',
        phone: '01 40 77 18 22',
        role: 'TECHNICIEN',
        presence: 'EN_INTERVENTION',
      },
      {
        id: 'tech-4',
        name: 'N’Guessan Éric',
        specialty: 'Groupes électrogènes & Froid',
        phone: '07 09 55 34 80',
        role: 'TECHNICIEN',
        presence: 'PRESENT',
      },
    ],
    assets: [
      {
        id: 'ast-1',
        code: 'MCH-PH04',
        name: 'Presse Hydraulique PH-04',
        category: 'Machines de production',
        brandModel: 'Bosch Rexroth 120T',
        serialNumber: 'PH04-2022-8841',
        location: 'Hall A — Ligne 1',
        status: 'A_LARRET',
        preventiveEveryDays: 30,
        lastMaintenanceDate: addDaysIso(today, -28),
        notes: 'Vérifier pression vérin principal à chaque démarrage.',
      },
      {
        id: 'ast-2',
        code: 'CMP-GA45',
        name: 'Compresseur Atlas Copco GA-45',
        category: 'Compresseurs & Pneumatique',
        brandModel: 'Atlas Copco GA 45+',
        serialNumber: 'AC-GA45-5520',
        location: 'Local Compresseurs',
        status: 'EN_MAINTENANCE',
        preventiveEveryDays: 45,
        lastMaintenanceDate: addDaysIso(today, -43),
        notes: 'Filtre séparateur huile à surveiller toutes les 500 h.',
      },
      {
        id: 'ast-3',
        code: 'CNV-L02',
        name: 'Convoyeur Motorisé Ligne 2',
        category: 'Machines de production',
        brandModel: 'SEW Eurodrive 7.5 kW',
        serialNumber: 'CNV-2021-319',
        location: 'Hall B — Emballage',
        status: 'EN_MARCHE',
        preventiveEveryDays: 21,
        lastMaintenanceDate: addDaysIso(today, -12),
      },
      {
        id: 'ast-4',
        code: 'GRP-CAT250',
        name: 'Groupe Électrogène CAT 250 kVA',
        category: 'Groupes électrogènes',
        brandModel: 'Caterpillar DE250',
        serialNumber: 'CAT-250-9012',
        location: 'Cour Extérieure Nord',
        status: 'EN_MARCHE',
        preventiveEveryDays: 30,
        lastMaintenanceDate: addDaysIso(today, -10),
      },
      {
        id: 'ast-5',
        code: 'CHR-TOY3T',
        name: 'Chariot Élévateur Toyota 3T',
        category: 'Manutention & Chariots',
        brandModel: 'Toyota 8FD30 Diesel',
        serialNumber: 'TOY-3T-7714',
        location: 'Quai Expédition',
        status: 'EN_MARCHE',
        preventiveEveryDays: 60,
        lastMaintenanceDate: addDaysIso(today, -18),
      },
    ],
    tasks: [
      {
        id: 'tsk-1',
        scheduledDate: yesterday,
        dueDate: today,
        assetId: 'ast-1',
        assetName: 'Presse Hydraulique PH-04',
        title: 'Fuite flexible haute pression sur vérin principal',
        description:
          'Arrêt d’urgence signalé par l’opérateur. Remplacement du flexible 3/4 pouce et appoint huile hydraulique HV46.',
        priority: 'URGENTE',
        status: 'BLOQUEE_PIECE',
        technicianIds: ['tech-2'],
        hseChecks: {
          [defaultHse[0]]: true,
          [defaultHse[1]]: true,
          [defaultHse[2]]: true,
        },
        timerRunning: false,
        elapsedSeconds: 2700,
        downtimeMinutes: 95,
        estimatedCostFcfa: 68500,
        photos: [],
        createdAt: `${yesterday}T14:20:00.000Z`,
      },
      {
        id: 'tsk-2',
        scheduledDate: today,
        dueDate: today,
        assetId: 'ast-2',
        assetName: 'Compresseur Atlas Copco GA-45',
        title: 'Surchauffe moteur et remplacement filtre séparateur',
        description:
          'Température montée à 98 °C en fin de poste. Nettoyage radiateur + remplacement cartouche filtre séparateur.',
        priority: 'HAUTE',
        status: 'EN_COURS',
        technicianIds: ['tech-3', 'tech-4'],
        hseChecks: {
          [defaultHse[0]]: true,
          [defaultHse[1]]: true,
          [defaultHse[2]]: true,
        },
        timerRunning: false,
        elapsedSeconds: 3420,
        downtimeMinutes: 60,
        estimatedCostFcfa: 45000,
        photos: [],
        createdAt: `${today}T08:15:00.000Z`,
      },
      {
        id: 'tsk-3',
        scheduledDate: today,
        dueDate: today,
        completedDate: today,
        assetId: 'ast-3',
        assetName: 'Convoyeur Motorisé Ligne 2',
        title: 'Tension courroie et alignement rouleau entraîneur',
        description: 'Patine en charge. Retension effectuée et contrôle capteur fin de course validé.',
        priority: 'NORMALE',
        status: 'RESOLUE',
        technicianIds: ['tech-2'],
        hseChecks: {
          [defaultHse[0]]: true,
          [defaultHse[1]]: true,
          [defaultHse[2]]: true,
        },
        timerRunning: false,
        elapsedSeconds: 2100,
        downtimeMinutes: 35,
        estimatedCostFcfa: 15000,
        photos: [],
        createdAt: `${today}T07:45:00.000Z`,
      },
      {
        id: 'tsk-4',
        scheduledDate: tomorrow,
        dueDate: tomorrow,
        assetId: 'ast-4',
        assetName: 'Groupe Électrogène CAT 250 kVA',
        title: 'Vidange préventive 250 h + filtres gasoil et huile',
        description: 'Entretien mensuel programmé avec essai en charge de 20 minutes.',
        priority: 'NORMALE',
        status: 'A_FAIRE',
        technicianIds: ['tech-4'],
        hseChecks: {},
        timerRunning: false,
        elapsedSeconds: 0,
        downtimeMinutes: 0,
        estimatedCostFcfa: 92000,
        photos: [],
        createdAt: `${today}T09:00:00.000Z`,
      },
      {
        id: 'tsk-5',
        scheduledDate: twoDaysAgo,
        dueDate: twoDaysAgo,
        completedDate: twoDaysAgo,
        assetId: 'ast-5',
        assetName: 'Chariot Élévateur Toyota 3T',
        title: 'Remplacement relais démarrage et contrôle frein de parc',
        description: 'Démarrage intermittent corrigé, relais 12V neuf posé.',
        priority: 'NORMALE',
        status: 'RESOLUE',
        technicianIds: ['tech-3'],
        hseChecks: {
          [defaultHse[0]]: true,
          [defaultHse[1]]: true,
          [defaultHse[2]]: true,
        },
        timerRunning: false,
        elapsedSeconds: 1800,
        downtimeMinutes: 40,
        estimatedCostFcfa: 24500,
        photos: [],
        createdAt: `${twoDaysAgo}T10:30:00.000Z`,
      },
    ],
    vouchers: [
      {
        id: 'vch-1',
        number: 'BON-2026-014',
        mode: 'PHOTO_PAPIER',
        date: today,
        assetId: 'ast-1',
        assetName: 'Presse Hydraulique PH-04',
        taskId: 'tsk-1',
        operatorName: 'Koné Seydou (Opérateur Ligne 1)',
        technicianName: 'Traoré Moussa',
        caisseRecipient: 'Caisse / Magasin Pièces',
        step: 'DEPOSE_CAISSE',
        depositedAt: `${today} 09:10`,
        notes: 'Bon papier remis par l’opérateur ce matin, signé par maintenance et déposé à la caisse.',
        lines: [
          { id: 'vl-1', ref: 'FLX-34-400B', designation: 'Flexible hydraulique 3/4" 400 bars', quantity: 1, unitPriceFcfa: 42500 },
          { id: 'vl-2', ref: 'HUI-HV46-20L', designation: 'Huile hydraulique HV46 (Bidon 20L)', quantity: 1, unitPriceFcfa: 26000 },
        ],
      },
      {
        id: 'vch-2',
        number: 'BON-2026-015',
        mode: 'PHOTO_PAPIER',
        date: today,
        assetId: 'ast-2',
        assetName: 'Compresseur Atlas Copco GA-45',
        taskId: 'tsk-2',
        operatorName: 'Diallo Mamadou (Conducteur)',
        technicianName: 'Bamba Idrissa',
        caisseRecipient: 'Caisse / Magasin Pièces',
        step: 'RECU',
        notes: 'Bon papier reçu à l’atelier — en attente de signature maintenancier avant dépôt à la caisse.',
        lines: [
          { id: 'vl-3', ref: 'FLT-GA45-SEP', designation: 'Filtre séparateur huile GA-45', quantity: 1, unitPriceFcfa: 45000 },
        ],
      },
    ],
    missingParts: [
      {
        id: 'mp-1',
        name: 'Flexible hydraulique 3/4" 400 bars serti',
        reference: 'FLX-34-400B',
        quantity: 1,
        unitCostFcfa: 42500,
        assetId: 'ast-1',
        assetName: 'Presse Hydraulique PH-04',
        taskId: 'tsk-1',
        urgency: 'URGENTE',
        status: 'COMMANDEE',
        requestedDate: yesterday,
        supplier: 'HydrauPro Abidjan',
      },
      {
        id: 'mp-2',
        name: 'Kit joints toriques vérin 120T',
        reference: 'JNT-PH04-120',
        quantity: 2,
        unitCostFcfa: 18500,
        assetId: 'ast-1',
        assetName: 'Presse Hydraulique PH-04',
        urgency: 'HAUTE',
        status: 'A_ACHETER',
        requestedDate: today,
        supplier: 'Comptoir Industriel',
      },
    ],
    stockParts: [
      {
        id: 'stk-1',
        reference: 'RLT-6205-2RS',
        name: 'Roulement à billes SKF 6205-2RS',
        category: 'Mécanique',
        quantity: 8,
        minQuantity: 4,
        unitCostFcfa: 6500,
        location: 'Casier A-02',
      },
      {
        id: 'stk-2',
        reference: 'CRR-SPB-1800',
        name: 'Courroie trapézoïdale SPB 1800',
        category: 'Transmission',
        quantity: 2,
        minQuantity: 3,
        unitCostFcfa: 11000,
        location: 'Casier B-05',
      },
      {
        id: 'stk-3',
        reference: 'CNT-LC1D25',
        name: 'Contacteur Schneider LC1D25 220V',
        category: 'Électricité',
        quantity: 5,
        minQuantity: 2,
        unitCostFcfa: 28000,
        location: 'Armoire Élec C-01',
      },
      {
        id: 'stk-4',
        reference: 'HUI-HV46-20L',
        name: 'Huile hydraulique HV46 (Bidon 20L)',
        category: 'Lubrifiants',
        quantity: 3,
        minQuantity: 2,
        unitCostFcfa: 26000,
        location: 'Zone Fûts',
      },
    ],
    billingDocs: [
      {
        id: 'bil-1',
        number: 'DEV-2026-008',
        type: 'DEVIS',
        status: 'ENVOYE',
        date: today,
        validUntil: inThreeDays,
        clientOrService: 'Direction Production — Hall A',
        contactPhone: '07 08 11 22 33',
        assetName: 'Presse Hydraulique PH-04',
        subject: 'Remise en état circuit haute pression PH-04',
        applyVat: true,
        vatRate: 18,
        lines: [
          { id: 'bl-1', description: 'Flexible hydraulique 3/4" 400 bars + raccords', kind: 'PIECE', quantity: 1, unitPriceFcfa: 42500 },
          { id: 'bl-2', description: 'Huile hydraulique HV46 (Bidon 20L)', kind: 'PIECE', quantity: 1, unitPriceFcfa: 26000 },
          { id: 'bl-3', description: 'Main-d’œuvre dépose, purge et essais en charge (4h)', kind: 'MAIN_DOEUVRE', quantity: 4, unitPriceFcfa: 12500 },
        ],
        notes: 'Intervention réalisable dès réception du flexible au magasin.',
      },
      {
        id: 'bil-2',
        number: 'FAC-2026-004',
        type: 'FACTURE',
        status: 'PAYE',
        date: twoDaysAgo,
        clientOrService: 'Service Logistique — Quai Expédition',
        contactPhone: '05 44 19 88 10',
        assetName: 'Chariot Élévateur Toyota 3T',
        subject: 'Dépannage électrique démarrage et contrôle freinage',
        applyVat: true,
        vatRate: 18,
        lines: [
          { id: 'bl-4', description: 'Relais de démarrage 12V renforcé', kind: 'PIECE', quantity: 1, unitPriceFcfa: 14500 },
          { id: 'bl-5', description: 'Main-d’œuvre diagnostic et réglage frein de parc (2h)', kind: 'MAIN_DOEUVRE', quantity: 2, unitPriceFcfa: 10000 },
        ],
        notes: 'Travaux réceptionnés et validés par le responsable quai.',
      },
    ],
  };
}
