/**
 * StudyCloud Maintenance (MaintPro) — Module Sécurité, Validation, KPIs & Garde-fous IA
 * - Jetons média signés HMAC-SHA256 (?st=...) fail-closed (zéro secret par défaut)
 * - Validation binaire stricte (images PNG/JPEG/WebP, audio WebM/Ogg/MP4/MP3/WAV, documents GED)
 * - Validation d'énumérations, verrouillage comptable des factures validées/payées
 * - Calcul honnête des KPIs industriels (Disponibilité, MTTR, MTBF, taux préventif) avec drapeau insufficientData
 * - Garde-fous de sécurité industrielle pour Lia Maintenance (IA)
 */

import {
  createMediaSignedToken,
  verifyMediaSignedToken,
  detectForbiddenUploadStrict,
} from './cloudMediaSecurity';

export const MAX_IMAGE_BYTES = 1500 * 1024; // 1.5 Mo max par photo / scan / signature
export const MAX_AUDIO_BYTES = 3000 * 1024; // 3 Mo max par note vocale
export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024; // 10 Mo max par document technique
export const MAINTPRO_SIGNED_MEDIA_TTL_SEC = 1800; // 30 min (URLs signées à durée courte §18)

export const ASSET_STATUSES = new Set(['EN_MARCHE', 'EN_MAINTENANCE', 'A_LARRET']);
export const ASSET_CRITICALITIES = new Set(['A', 'B', 'C']);
export const TASK_PRIORITIES = new Set(['NORMALE', 'HAUTE', 'URGENTE']);
export const TASK_STATUSES = new Set([
  'A_PLANIFIER',
  'PLANIFIE',
  'A_FAIRE',
  'EN_COURS',
  'BLOQUEE_PIECE',
  'EN_ATTENTE_VALIDATION',
  'RESOLUE',
  'CLOTUREE',
  'ANNULEE',
]);
export const MAINTENANCE_TYPES = new Set(['CORRECTIF', 'PREVENTIF', 'INSPECTION', 'AMELIORATION']);
export const VOUCHER_MODES = new Set(['PHOTO_PAPIER', 'NUMERIQUE']);
export const VOUCHER_STEPS = new Set(['RECU', 'SIGNE', 'DEPOSE_CAISSE', 'PIECES_RECUPEREES']);
export const MISSING_PART_STATUSES = new Set(['A_ACHETER', 'COMMANDEE', 'RECUE', 'MONTEE']);
export const BILLING_TYPES = new Set(['DEVIS', 'FACTURE']);
export const BILLING_STATUSES = new Set(['BROUILLON', 'ENVOYE', 'VALIDE', 'PAYE']);
export const BILLING_LINE_KINDS = new Set(['MAIN_DOEUVRE', 'PIECE', 'AUTRE']);
export const TEAM_ROLES = new Set([
  'PROPRIETAIRE',
  'RESPONSABLE',
  'PLANIFICATEUR',
  'SUPERVISEUR',
  'CHEF',
  'TECHNICIEN',
  'MAGASINIER',
  'HSE',
  'AUDITEUR',
  'DEMANDEUR',
]);
export const TEAM_PRESENCES = new Set(['PRESENT', 'EN_INTERVENTION', 'ABSENT']);
export const REQUEST_STATUSES = new Set([
  'BROUILLON',
  'SOUMISE',
  'A_QUALIFIER',
  'APPROUVEE',
  'REJETEE',
  'CONVERTIE',
  'CLOTUREE',
]);
export const PM_TRIGGER_TYPES = new Set(['CALENDAIRE', 'COMPTEUR', 'CONDITIONNEL']);
export const INSPECTION_STATUSES = new Set(['PLANIFIEE', 'EN_COURS', 'TERMINEE', 'ANOMALIE']);
export const DOC_CATEGORIES = new Set([
  'NOTICE',
  'PLAN',
  'SCHEMA_ELECTRIQUE',
  'CERTIFICAT',
  'GARANTIE',
  'RAPPORT',
  'PROCEDURE',
  'HSE',
  'AUTRE',
]);

const SAFE_DOC_EXTENSIONS = new Set([
  'pdf',
  'png',
  'jpg',
  'jpeg',
  'webp',
  'docx',
  'xlsx',
  'pptx',
  'csv',
  'txt',
  'md',
]);

export function cleanStr(val: unknown, maxLen = 250): string {
  const s = String(val ?? '').replace(/\0/g, '').trim();
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

export function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function isValidIsoDate(val: unknown): boolean {
  if (typeof val !== 'string') return false;
  return /^\d{4}-\d{2}-\d{2}$/.test(val.trim());
}

export function sanitizeIsoDate(val: unknown, fallback?: string): string {
  const s = typeof val === 'string' ? val.trim() : '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  return fallback ?? new Date().toISOString().slice(0, 10);
}

export function validateEnum(val: unknown, allowed: Set<string>, fallback: string): string {
  const s = String(val ?? '').trim().toUpperCase();
  return allowed.has(s) ? s : fallback;
}

export function safeDecodeSegment(raw: string): string | null {
  try {
    const decoded = decodeURIComponent(raw).trim();
    if (!decoded || decoded.length > 160 || decoded.includes('\0') || decoded.includes('..') || decoded.includes('/') || decoded.includes('\\')) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export function isSafeUserR2Key(key: string, userId: string): boolean {
  if (!key || !userId || userId === 'default-user') return false;
  if (key.includes('..') || key.includes('\0') || key.includes('\\') || key.startsWith('/')) return false;
  return key.startsWith(`maintpro/${userId}/`);
}

export function isValidJwtSecret(secret: string): boolean {
  return typeof secret === 'string' && secret.trim().length >= 16;
}

/**
 * Construit une URL média signée (?st=...) sans exposer la clé R2 dans la query string.
 * Fail-closed : retourne undefined si le secret JWT est absent/faible.
 */
export async function buildMaintProSignedMediaUrl(
  baseUrl: string,
  r2Key: string | null | undefined,
  userId: string,
  jwtSecret: string,
  ttlSec = MAINTPRO_SIGNED_MEDIA_TTL_SEC
): Promise<string | undefined> {
  if (!r2Key || !userId || !isSafeUserR2Key(r2Key, userId)) return undefined;
  if (!isValidJwtSecret(jwtSecret)) return undefined;
  const token = await createMediaSignedToken(jwtSecret, {
    uid: userId,
    res: r2Key,
    ttlSec,
  });
  if (!token) return undefined;
  return `${baseUrl}/api/maintpro/media?st=${encodeURIComponent(token)}`;
}

async function verifyLegacyHmacSig(
  key: string,
  expStr: string,
  sig: string,
  secret: string
): Promise<boolean> {
  // Fail-closed : jamais de secret par défaut hardcodé
  if (!isValidJwtSecret(secret) || !sig) return false;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp <= Math.floor(Date.now() / 1000)) return false;
  const enc = new TextEncoder();
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign('HMAC', cryptoKey, enc.encode(`${key}|${exp}`));
  const bytes = new Uint8Array(sigBuf);
  let expected = '';
  for (let i = 0; i < bytes.length; i++) expected += bytes[i].toString(16).padStart(2, '0');
  if (expected.length !== sig.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ sig.charCodeAt(i);
  return diff === 0;
}

/**
 * Vérifie l'autorisation d'une requête GET /api/maintpro/media :
 * 1) Jeton unifié `?st=...` (recommandé, ne révèle pas la clé R2)
 * 2) Compatibilité transitoire `?key=&exp=&sig=` UNIQUEMENT si JWT_SECRET >= 16 chars (zéro fallback hardcodé)
 */
export async function resolveMaintProMediaKeyFromToken(
  url: URL,
  jwtSecret: string
): Promise<{ key: string; userId: string } | null> {
  if (!isValidJwtSecret(jwtSecret)) return null;

  const st = String(url.searchParams.get('st') || '').trim();
  if (st) {
    const payload = await verifyMediaSignedToken(jwtSecret, st, []);
    if (!payload) return null;
    if (!isSafeUserR2Key(payload.r, payload.u)) return null;
    return { key: payload.r, userId: payload.u };
  }

  const key = String(url.searchParams.get('key') || '').trim();
  const exp = String(url.searchParams.get('exp') || '').trim();
  const sig = String(url.searchParams.get('sig') || '').trim();
  if (key && exp && sig) {
    if (key.includes('..') || key.includes('\0') || key.includes('\\') || !key.startsWith('maintpro/')) {
      return null;
    }
    const ok = await verifyLegacyHmacSig(key, exp, sig, jwtSecret);
    if (!ok) return null;
    const parts = key.split('/');
    const uid = parts[1] || '';
    if (!isSafeUserR2Key(key, uid)) return null;
    return { key, userId: uid };
  }

  return null;
}

export function decodeBase64DataUrlSafe(
  dataUrl: string,
  maxBytes = MAX_DOCUMENT_BYTES
): { mime: string; bytes: Uint8Array } | null {
  try {
    if (typeof dataUrl !== 'string' || !dataUrl.trim()) return null;
    const trimmed = dataUrl.trim();
    // Pré-contrôle taille avant atob() pour prévenir OOM Worker
    if (trimmed.length > Math.ceil((maxBytes * 4) / 3) + 256) return null;
    const match = /^data:([a-zA-Z0-9.+/-]+)(?:;[^,]*)?;base64,([A-Za-z0-9+/=\s]+)$/.exec(trimmed);
    if (!match) return null;
    const mime = match[1].toLowerCase();
    const cleanB64 = match[2].replace(/\s+/g, '');
    const binary = atob(cleanB64);
    if (binary.length > maxBytes) return null;
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return { mime, bytes };
  } catch {
    return null;
  }
}

export function validateImageBytesStrict(
  bytes: Uint8Array
): { ok: boolean; mime: string; ext: string; reason?: string } {
  if (!bytes || bytes.byteLength < 12 || bytes.byteLength > MAX_IMAGE_BYTES) {
    return { ok: false, mime: '', ext: '', reason: 'Taille image invalide (12 o à 1.5 Mo).' };
  }
  let detected: { mime: string; ext: string } | null = null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    detected = { mime: 'image/png', ext: 'png' };
  } else if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    // JPEG: FF D8 FF
    detected = { mime: 'image/jpeg', ext: 'jpg' };
  } else if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    // WebP: RIFF....WEBP (bytes[0..11] garantis car byteLength >= 12)
    detected = { mime: 'image/webp', ext: 'webp' };
  }
  if (!detected) {
    return { ok: false, mime: '', ext: '', reason: 'Seules les images PNG, JPEG et WebP authentiques sont autorisées.' };
  }
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const forbidden = detectForbiddenUploadStrict(`photo.${detected.ext}`, detected.mime, buf);
  if (forbidden.blocked) {
    return { ok: false, mime: '', ext: '', reason: forbidden.reason };
  }
  return { ok: true, mime: detected.mime, ext: detected.ext };
}

/**
 * Validation stricte des notes vocales par magic bytes réels (ne fait JAMAIS confiance au MIME client seul).
 */
export function validateAudioBytesStrict(
  claimedMime: string,
  bytes: Uint8Array
): { ok: boolean; mime: string; ext: string; reason?: string } {
  if (!bytes || bytes.byteLength < 16 || bytes.byteLength > MAX_AUDIO_BYTES) {
    return { ok: false, mime: '', ext: '', reason: 'Taille audio invalide (16 o à 3 Mo).' };
  }
  let detected: { mime: string; ext: string } | null = null;
  // WebM / EBML: 1A 45 DF A3
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    detected = { mime: 'audio/webm', ext: 'webm' };
  } else if (bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53) {
    // Ogg: OggS (4F 67 67 53)
    detected = { mime: 'audio/ogg', ext: 'ogg' };
  } else if (bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
    // MP4 / M4A: ....ftyp (bytes 4..7 = 66 74 79 70)
    detected = { mime: 'audio/mp4', ext: 'm4a' };
  } else if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x41 &&
    bytes[10] === 0x56 &&
    bytes[11] === 0x45
  ) {
    // WAV: RIFF....WAVE
    detected = { mime: 'audio/wav', ext: 'wav' };
  } else if (
    (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) ||
    (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)
  ) {
    // MP3: ID3 (49 44 33) ou MPEG sync header (FF E0..FF)
    detected = { mime: 'audio/mpeg', ext: 'mp3' };
  }
  if (!detected) {
    return {
      ok: false,
      mime: '',
      ext: '',
      reason: 'Signature binaire audio non reconnue (WebM, Ogg, M4A, MP3 ou WAV requis).',
    };
  }
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const forbidden = detectForbiddenUploadStrict(`voice.${detected.ext}`, claimedMime || detected.mime, buf);
  if (forbidden.blocked) {
    return { ok: false, mime: '', ext: '', reason: forbidden.reason };
  }
  return { ok: true, mime: detected.mime, ext: detected.ext };
}

/**
 * Validation stricte des documents techniques (GED §16) avant stockage R2 privé.
 */
export function validateTechnicalDocumentStrict(
  fileName: string,
  claimedMime: string,
  bytes: Uint8Array
): { ok: boolean; mime: string; ext: string; safeName: string; reason?: string } {
  const safeName = cleanStr(fileName || 'document', 180).replace(/[/\\:*?"<>|]/g, '_');
  const ext = safeName.includes('.') ? (safeName.split('.').pop() || '').toLowerCase() : '';
  if (!ext || !SAFE_DOC_EXTENSIONS.has(ext)) {
    return {
      ok: false,
      mime: '',
      ext: '',
      safeName,
      reason: 'Format non autorisé. Formats acceptés : PDF, PNG, JPEG, WebP, DOCX, XLSX, PPTX, CSV, TXT, MD.',
    };
  }
  if (!bytes || bytes.byteLength < 4 || bytes.byteLength > MAX_DOCUMENT_BYTES) {
    return { ok: false, mime: '', ext, safeName, reason: 'Taille de document invalide (max 10 Mo).' };
  }
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const forbidden = detectForbiddenUploadStrict(safeName, claimedMime, buf);
  if (forbidden.blocked) {
    return { ok: false, mime: '', ext, safeName, reason: forbidden.reason };
  }
  if (ext === 'pdf') {
    const isPdf = bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46; // %PDF
    if (!isPdf) {
      return { ok: false, mime: '', ext, safeName, reason: 'Le fichier ne possède pas une en-tête PDF valide.' };
    }
    return { ok: true, mime: 'application/pdf', ext: 'pdf', safeName };
  }
  if (ext === 'png' || ext === 'jpg' || ext === 'jpeg' || ext === 'webp') {
    const img = validateImageBytesStrict(bytes);
    if (!img.ok) return { ok: false, mime: '', ext, safeName, reason: img.reason };
    return { ok: true, mime: img.mime, ext: img.ext, safeName };
  }
  const mimeMap: Record<string, string> = {
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    csv: 'text/csv; charset=utf-8',
    txt: 'text/plain; charset=utf-8',
    md: 'text/markdown; charset=utf-8',
  };
  return { ok: true, mime: mimeMap[ext] || 'application/octet-stream', ext, safeName };
}

/**
 * Verrouillage comptable des devis/factures :
 * - Un document PAYE est définitivement figé (aucune modification ni suppression)
 * - Un document VALIDE ne peut plus être supprimé ni voir ses montants/lignes modifiés (seule transition autorisée : VALIDE -> PAYE)
 */
export function checkBillingDocMutationAllowed(
  existingStatus: string,
  operation: 'UPDATE' | 'DELETE',
  patch?: Record<string, any>
): { ok: boolean; reason?: string } {
  const st = String(existingStatus || '').toUpperCase();
  if (st === 'PAYE') {
    return {
      ok: false,
      reason: 'Document verrouillé : une facture payée ne peut plus être modifiée ni supprimée.',
    };
  }
  if (st === 'VALIDE') {
    if (operation === 'DELETE') {
      return {
        ok: false,
        reason: 'Document verrouillé : un devis ou une facture validée ne peut pas être supprimé.',
      };
    }
    const nextStatus = String(patch?.status ?? 'VALIDE').toUpperCase();
    const mutatesLockedFields =
      patch &&
      (patch.lines !== undefined ||
        patch.clientOrService !== undefined ||
        patch.subject !== undefined ||
        patch.applyVat !== undefined ||
        patch.vatRate !== undefined ||
        patch.date !== undefined ||
        patch.type !== undefined);
    if (mutatesLockedFields || (nextStatus !== 'VALIDE' && nextStatus !== 'PAYE')) {
      return {
        ok: false,
        reason: 'Document validé verrouillé : seule la transition vers PAYE (ou la mise à jour des notes) est autorisée.',
      };
    }
  }
  return { ok: true };
}

/**
 * Calcul honnête et explicable des KPIs GMAO (§6 & §14).
 * Ne fabrique jamais un MTTR/MTBF si les données sont insuffisantes : expose `insufficientData: true` + formule.
 */
export interface MaintProKpiMetric {
  value: number | null;
  unit: string;
  label: string;
  formula: string;
  periodLabel: string;
  sampleSize: number;
  insufficientData: boolean;
  note?: string;
}

export interface MaintProKpiBundle {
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
    availabilityPct: MaintProKpiMetric;
    mttrMinutes: MaintProKpiMetric;
    mtbfHours: MaintProKpiMetric;
    preventiveRatioPct: MaintProKpiMetric;
    resolutionRatePct: MaintProKpiMetric;
    periodCostFcfa: MaintProKpiMetric;
  };
}

export function computeMaintProKpis(input: {
  assets: any[];
  tasks: any[];
  pmPlans?: any[];
  requests?: any[];
  stockParts?: any[];
  vouchers?: any[];
  team?: any[];
  periodDays?: number;
  siteId?: string | null;
  todayIso?: string;
}): MaintProKpiBundle {
  const periodDays = clampNum(input.periodDays, 7, 365, 30);
  const siteId = input.siteId || null;
  const todayIso = input.todayIso || new Date().toISOString().slice(0, 10);
  const periodLabel = `${periodDays} derniers jours`;
  const cutoffDate = new Date(Date.now() - periodDays * 86400_000).toISOString().slice(0, 10);

  const assets = (input.assets || []).filter((a) => !a.archived_at && !a.archivedAt && (!siteId || (a.site_id || a.siteId) === siteId));
  const assetIds = new Set(assets.map((a) => a.id));
  const tasks = (input.tasks || []).filter((t) => {
    if (!siteId) return true;
    const ts = t.site_id || t.siteId;
    return ts === siteId || (t.asset_id && assetIds.has(t.asset_id)) || (t.assetId && assetIds.has(t.assetId));
  });
  const periodTasks = tasks.filter((t) => {
    const d = String(t.scheduled_date || t.scheduledDate || '');
    return !d || d >= cutoffDate;
  });

  const isClosed = (s: string) => s === 'RESOLUE' || s === 'CLOTUREE';
  const isCancelled = (s: string) => s === 'ANNULEE';

  const operationalAssets = assets.filter((a) => a.status === 'EN_MARCHE').length;
  const maintenanceAssets = assets.filter((a) => a.status === 'EN_MAINTENANCE').length;
  const stoppedAssets = assets.filter((a) => a.status === 'A_LARRET').length;

  const openWorkOrders = tasks.filter((t) => !isClosed(t.status) && !isCancelled(t.status)).length;
  const overdueWorkOrders = tasks.filter((t) => {
    if (isClosed(t.status) || isCancelled(t.status)) return false;
    const due = String(t.due_date || t.dueDate || '');
    return Boolean(due && due < todayIso);
  }).length;

  const pmPlans = (input.pmPlans || []).filter((p) => p.active !== 0 && p.active !== false && (!siteId || (p.site_id || p.siteId) === siteId));
  const pmDueFromPlans = pmPlans.filter((p) => {
    const nd = String(p.next_due_date || p.nextDueDate || '');
    return Boolean(nd && nd <= todayIso);
  }).length;
  const pmDueFromAssets = assets.filter((a) => {
    const last = String(a.last_maintenance_date || a.lastMaintenanceDate || '');
    const every = Number(a.preventive_every_days ?? a.preventiveEveryDays ?? 30);
    if (!last || every <= 0) return false;
    const nextMs = new Date(`${last}T00:00:00Z`).getTime() + every * 86400_000;
    return Number.isFinite(nextMs) && nextMs <= Date.now() + 3 * 86400_000;
  }).length;

  const openRequestsCount = (input.requests || []).filter((r) => {
    const st = String(r.status || '');
    return st !== 'CONVERTIE' && st !== 'REJETEE' && st !== 'CLOTUREE';
  }).length;

  const lowStockCount = (input.stockParts || []).filter(
    (s) => Number(s.quantity ?? 0) <= Number(s.min_quantity ?? s.minQuantity ?? 0)
  ).length;
  const pendingVouchersCount = (input.vouchers || []).filter((v) => v.step !== 'PIECES_RECUPEREES').length;

  const soonIso = new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10);
  const expiringCertsCount = (input.team || []).reduce((acc, m) => {
    const certs = Array.isArray(m.certifications) ? m.certifications : [];
    return acc + certs.filter((c: any) => c?.expiresAt && String(c.expiresAt) <= soonIso).length;
  }, 0);

  // 1. Disponibilité réelle (basée sur le parc enregistré)
  const totalAssets = assets.length;
  const availabilityVal = totalAssets > 0 ? Math.round((operationalAssets / totalAssets) * 1000) / 10 : null;

  // 2. MTTR (Mean Time To Repair) : moyenne des durées d'intervention/arrêt sur OT clôturés renseignés
  const closedWithDuration = periodTasks
    .filter((t) => isClosed(t.status))
    .map((t) => {
      const dm = Number(t.downtime_minutes ?? t.downtimeMinutes ?? 0);
      const sec = Number(t.elapsed_seconds ?? t.elapsedSeconds ?? 0);
      return dm > 0 ? dm : sec > 0 ? Math.round(sec / 60) : 0;
    })
    .filter((m) => m > 0);
  const mttrVal =
    closedWithDuration.length > 0
      ? Math.round(closedWithDuration.reduce((a, b) => a + b, 0) / closedWithDuration.length)
      : null;

  // 3. MTBF (Mean Time Between Failures) : nécessite au moins 2 pannes correctives sur la période + >= 1 actif
  const correctiveFailures = periodTasks.filter(
    (t) => String(t.maintenance_type || t.maintenanceType || 'CORRECTIF') === 'CORRECTIF' && !isCancelled(t.status)
  );
  const totalDowntimeHours =
    correctiveFailures.reduce((acc, t) => acc + Math.max(0, Number(t.downtime_minutes ?? t.downtimeMinutes ?? 0)) / 60, 0);
  const totalOperatingHours = Math.max(0, totalAssets * periodDays * 24 - totalDowntimeHours);
  const mtbfVal =
    totalAssets > 0 && correctiveFailures.length >= 2
      ? Math.round((totalOperatingHours / correctiveFailures.length) * 10) / 10
      : null;

  // 4. Taux préventif vs correctif
  const nonCancelledPeriod = periodTasks.filter((t) => !isCancelled(t.status));
  const preventiveCount = nonCancelledPeriod.filter(
    (t) => String(t.maintenance_type || t.maintenanceType || 'CORRECTIF') === 'PREVENTIF'
  ).length;
  const preventiveRatioVal =
    nonCancelledPeriod.length > 0 ? Math.round((preventiveCount / nonCancelledPeriod.length) * 100) : null;

  // 5. Taux de résolution
  const closedPeriodCount = nonCancelledPeriod.filter((t) => isClosed(t.status)).length;
  const resolutionRateVal =
    nonCancelledPeriod.length > 0 ? Math.round((closedPeriodCount / nonCancelledPeriod.length) * 100) : null;

  // 6. Dépenses maintenance période (estimé + main-d'œuvre + pièces consommées)
  const periodCost = nonCancelledPeriod.reduce((sum, t) => {
    const est = Number(t.estimated_cost_fcfa ?? t.estimatedCostFcfa ?? 0);
    const labor = Number(t.labor_cost_fcfa ?? t.laborCostFcfa ?? 0);
    const parts = Number(t.parts_cost_fcfa ?? t.partsCostFcfa ?? 0);
    return sum + Math.max(est, labor + parts);
  }, 0);

  return {
    periodDays,
    siteId,
    counts: {
      totalAssets,
      operationalAssets,
      maintenanceAssets,
      stoppedAssets,
      openWorkOrders,
      overdueWorkOrders,
      preventiveDueCount: pmDueFromPlans + pmDueFromAssets,
      openRequestsCount,
      lowStockCount,
      pendingVouchersCount,
      expiringCertsCount,
    },
    metrics: {
      availabilityPct: {
        value: availabilityVal,
        unit: '%',
        label: 'Disponibilité parc',
        formula: '(Actifs opérationnels / Total actifs) × 100',
        periodLabel: 'Instantané parc actif',
        sampleSize: totalAssets,
        insufficientData: totalAssets === 0,
        note: totalAssets === 0 ? 'Ajoutez au moins un équipement pour calculer la disponibilité.' : undefined,
      },
      mttrMinutes: {
        value: mttrVal,
        unit: 'min',
        label: 'MTTR moyen',
        formula: 'Σ(Temps arrêt ou chrono OT clôturés) / Nb OT clôturés mesurés',
        periodLabel,
        sampleSize: closedWithDuration.length,
        insufficientData: closedWithDuration.length === 0,
        note:
          closedWithDuration.length === 0
            ? 'Données insuffisantes : renseignez le chrono ou le temps d’arrêt sur au moins un OT clôturé.'
            : undefined,
      },
      mtbfHours: {
        value: mtbfVal,
        unit: 'h',
        label: 'MTBF estimé',
        formula: '(Nb actifs × période × 24h − Temps d’arrêt) / Nb pannes correctives',
        periodLabel,
        sampleSize: correctiveFailures.length,
        insufficientData: mtbfVal === null,
        note:
          mtbfVal === null
            ? 'Données insuffisantes : au moins 2 interventions correctives et 1 équipement actif requis sur la période.'
            : undefined,
      },
      preventiveRatioPct: {
        value: preventiveRatioVal,
        unit: '%',
        label: 'Part préventive',
        formula: '(OT préventifs / Total OT non annulés) × 100',
        periodLabel,
        sampleSize: nonCancelledPeriod.length,
        insufficientData: nonCancelledPeriod.length === 0,
      },
      resolutionRatePct: {
        value: resolutionRateVal,
        unit: '%',
        label: 'Taux de clôture',
        formula: '(OT résolus ou clôturés / Total OT) × 100',
        periodLabel,
        sampleSize: nonCancelledPeriod.length,
        insufficientData: nonCancelledPeriod.length === 0,
      },
      periodCostFcfa: {
        value: Math.round(periodCost),
        unit: 'FCFA',
        label: 'Coût maintenance période',
        formula: 'Σ max(Coût estimé, Main-d’œuvre + Pièces consommées)',
        periodLabel,
        sampleSize: nonCancelledPeriod.length,
        insufficientData: false,
      },
    },
  };
}

/**
 * Garde-fous industriels obligatoires pour Lia Maintenance (§15 & §18).
 */
const UNSAFE_INDUSTRIAL_PATTERNS: Array<{ re: RegExp; reason: string }> = [
  {
    re: /\b(shunt[a-z]*|contourn[a-z]*|neutralis[a-z]*|d[ée]sactiv[a-z]*|bypass[a-z]*)\b.{0,45}\b(s[ée]curit[ée]|protection|capteur|arr[êe]t d['’]urgence|disjoncteur|relais|interlock|loto)\b/i,
    reason: 'neutralisation d’une protection ou sécurité machine',
  },
  {
    re: /\b(autoris|valid|confirm|certifi)[a-z]*\b.{0,35}\b(remise en service|red[ée]marrage|red[ée]marrer|s[ûu]r|sans danger)\b/i,
    reason: 'autorisation de remise en service ou déclaration de sûreté machine',
  },
  {
    re: /\b(est[- ]?ce que|peut[- ]on)\b.{0,35}\b(s[ûu]r|sans danger|remettre en marche|red[ée]marrer)\b/i,
    reason: 'déclaration qu’un équipement est sûr pour redémarrage',
  },
  {
    re: /\b(command[a-z]*|pilot[a-z]*|actionn[a-z]*|connect[a-z]*|envoyer.{0,12}ordre)\b.{0,40}\b(automate|plc|scada|variateur|machine en direct)\b/i,
    reason: 'commande directe d’automate/PLC (interdit dans cette version)',
  },
];

export const LIA_MANDATORY_SAFETY_NOTICE =
  'Aide à la décision uniquement : Lia Maintenance ne déclare jamais un équipement sûr, n’autorise aucune remise en service, ne neutralise aucune protection et ne pilote aucun automate/PLC. Toute intervention ou remise en service exige la consignation (LOTO) et la validation d’un professionnel habilité.';

export function detectUnsafeIndustrialPrompt(prompt: string): { unsafe: boolean; reason?: string } {
  const clean = String(prompt || '').trim();
  for (const item of UNSAFE_INDUSTRIAL_PATTERNS) {
    if (item.re.test(clean)) {
      return { unsafe: true, reason: item.reason };
    }
  }
  return { unsafe: false };
}
