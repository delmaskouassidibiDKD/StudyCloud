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

const FORBIDDEN_OBJ_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const SAFE_WB_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const SAFE_HEX_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;

/**
 * Lecture bornée du corps JSON d'une requête (prévient OOM / DoS avant JSON.parse).
 */
export async function readJsonBodyLimited(
  request: Request,
  maxBytes = 64 * 1024
): Promise<{ ok: boolean; data: any; status: number; error: string }> {
  try {
    const contentLenHeader = request.headers.get('content-length');
    if (contentLenHeader) {
      const parsedLen = Number(contentLenHeader);
      if (Number.isFinite(parsedLen) && parsedLen > maxBytes) {
        return {
          ok: false,
          data: {},
          status: 413,
          error: 'Requête trop volumineuse pour cette opération.',
        };
      }
    }
    const reader = request.body?.getReader();
    if (!reader) {
      return { ok: true, data: {}, status: 200, error: '' };
    }
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          try {
            await reader.cancel();
          } catch {}
          return {
            ok: false,
            data: {},
            status: 413,
            error: 'Requête trop volumineuse pour cette opération.',
          };
        }
        chunks.push(value);
      }
    }
    if (total === 0) return { ok: true, data: {}, status: 200, error: '' };
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.byteLength;
    }
    const text = new TextDecoder().decode(merged).trim();
    if (!text) return { ok: true, data: {}, status: 200, error: '' };
    const parsed = JSON.parse(text);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, data: {}, status: 400, error: 'Corps JSON invalide.' };
    }
    return { ok: true, data: parsed, status: 200, error: '' };
  } catch {
    return { ok: false, data: {}, status: 400, error: 'Corps JSON mal formé.' };
  }
}

/**
 * Nettoie un objet hseChecks (objet plat uniquement, max 40 entrées, clés sûres, valeurs booléennes).
 */
export function sanitizeHseChecks(raw: unknown): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  let count = 0;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= 40) break;
    const cleanKey = cleanStr(k, 200);
    if (!cleanKey || FORBIDDEN_OBJ_KEYS.has(cleanKey)) continue;
    out[cleanKey] = Boolean(v);
    count += 1;
  }
  return out;
}

/**
 * Supprime les préfixes de formules tableur lors d'un import CSV.
 */
export function sanitizeCsvImportStr(val: unknown, maxLen = 200): string {
  const cleaned = cleanStr(val, maxLen);
  return cleaned.replace(/^[\s\u0000-\u001F]*[=+\-@]+/, '').trim();
}

/**
 * Valide et assainit intégralement un classeur Tableaux 3D avant persistance (anti-prototype pollution & anti-XSS).
 */
export function sanitizeWorkboardPayload(
  raw: unknown,
  maxBytes = 1500 * 1024
): { ok: boolean; workbook: any; json: string; sizeBytes: number; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, workbook: null, json: '', sizeBytes: 0, error: 'Classeur tableaux invalide.' };
  }
  const src = raw as Record<string, any>;
  if (!Array.isArray(src.sheets) || src.sheets.length === 0) {
    return { ok: false, workbook: null, json: '', sizeBytes: 0, error: 'Le classeur doit contenir au moins un tableau.' };
  }

  const safeColor = (v: unknown): string | undefined => {
    const s = String(v ?? '').trim();
    return SAFE_HEX_COLOR_RE.test(s) ? s : undefined;
  };
  const safeAlign = (v: unknown): 'left' | 'center' | 'right' | undefined =>
    v === 'left' || v === 'center' || v === 'right' ? v : undefined;
  const safeMonthKey = (v: unknown): string | undefined => {
    const s = cleanStr(v, 10);
    return /^\d{4}-(0[1-9]|1[0-2])$/.test(s) ? s : undefined;
  };
  const safeIdRef = (v: unknown): string | undefined => {
    const s = cleanStr(v, 64);
    return SAFE_WB_ID_RE.test(s) && !FORBIDDEN_OBJ_KEYS.has(s) ? s : undefined;
  };
  const sanitizeDailyTracker = (rawTracker: unknown): Record<string, string> | undefined => {
    if (!rawTracker || typeof rawTracker !== 'object' || Array.isArray(rawTracker)) return undefined;
    const out: Record<string, string> = {};
    for (const [d, v] of Object.entries(rawTracker as Record<string, unknown>)) {
      if (FORBIDDEN_OBJ_KEYS.has(d)) continue;
      if (/^(0[1-9]|[12][0-9]|3[01])$/.test(d)) {
        out[d] = cleanStr(v, 12);
      }
    }
    return Object.keys(out).length > 0 ? out : undefined;
  };
  const sanitizeWeeklyTracker = (rawTracker: unknown): Record<string, string> | undefined => {
    if (!rawTracker || typeof rawTracker !== 'object' || Array.isArray(rawTracker)) return undefined;
    const out: Record<string, string> = {};
    for (const [wk, v] of Object.entries(rawTracker as Record<string, unknown>)) {
      if (FORBIDDEN_OBJ_KEYS.has(wk)) continue;
      if (/^S[1-5]$/.test(wk)) {
        out[wk] = cleanStr(v, 12);
      }
    }
    return Object.keys(out).length > 0 ? out : undefined;
  };

  const sheets = src.sheets.slice(0, 20).map((sh: any, sIdx: number) => {
    const rawId = cleanStr(sh?.id, 64);
    const id = SAFE_WB_ID_RE.test(rawId) && !FORBIDDEN_OBJ_KEYS.has(rawId) ? rawId : `sheet_${sIdx + 1}`;
    const kind = sh?.kind === 'weekly' ? 'weekly' : sh?.kind === 'monthly' ? 'monthly' : 'daily';

    const columns = (Array.isArray(sh?.columns) ? sh.columns : []).slice(0, 40).map((c: any, cIdx: number) => {
      const cRawId = cleanStr(c?.id, 64);
      const cid = SAFE_WB_ID_RE.test(cRawId) && !FORBIDDEN_OBJ_KEYS.has(cRawId) ? cRawId : `col_${cIdx + 1}`;
      return {
        id: cid,
        key: cleanStr(c?.key || cid, 40),
        label: cleanStr(c?.label || `COL ${cIdx + 1}`, 60),
        width: Math.round(clampNum(c?.width, 38, 560, 110)),
        ...(safeColor(c?.headerColor) ? { headerColor: safeColor(c?.headerColor) } : {}),
        ...(safeColor(c?.headerBg) ? { headerBg: safeColor(c?.headerBg) } : {}),
        ...(safeAlign(c?.defaultAlign) ? { defaultAlign: safeAlign(c?.defaultAlign) } : {}),
        ...(c?.isRowIndex ? { isRowIndex: true } : {}),
        ...(c?.isCustom ? { isCustom: true } : {}),
      };
    });

    const validColIds = new Set(columns.map((c: any) => c.id));

    const rows = (Array.isArray(sh?.rows) ? sh.rows : []).slice(0, 400).map((r: any, rIdx: number) => {
      const rRawId = cleanStr(r?.id, 64);
      const rid = SAFE_WB_ID_RE.test(rRawId) && !FORBIDDEN_OBJ_KEYS.has(rRawId) ? rRawId : `row_${rIdx + 1}`;
      const cells: Record<string, string> = {};
      if (r?.cells && typeof r.cells === 'object' && !Array.isArray(r.cells)) {
        for (const [k, v] of Object.entries(r.cells as Record<string, unknown>)) {
          if (FORBIDDEN_OBJ_KEYS.has(k) || !validColIds.has(k)) continue;
          cells[k] = cleanStr(v, 500);
        }
      }
      const styles: Record<string, any> = {};
      if (r?.styles && typeof r.styles === 'object' && !Array.isArray(r.styles)) {
        for (const [k, st] of Object.entries(r.styles as Record<string, any>)) {
          if (FORBIDDEN_OBJ_KEYS.has(k) || !validColIds.has(k) || !st || typeof st !== 'object') continue;
          const cleanSt: Record<string, any> = {};
          if (st.bold !== undefined) cleanSt.bold = Boolean(st.bold);
          if (st.italic !== undefined) cleanSt.italic = Boolean(st.italic);
          if (st.underline !== undefined) cleanSt.underline = Boolean(st.underline);
          if (st.strike !== undefined) cleanSt.strike = Boolean(st.strike);
          if (safeColor(st.color)) cleanSt.color = safeColor(st.color);
          if (safeColor(st.bgColor)) cleanSt.bgColor = safeColor(st.bgColor);
          if (safeAlign(st.align)) cleanSt.align = safeAlign(st.align);
          if (st.fontSize !== undefined) cleanSt.fontSize = Math.round(clampNum(st.fontSize, 8, 28, 12));
          if (st.fontFamily) cleanSt.fontFamily = cleanStr(st.fontFamily, 40).replace(/[;<>"{}]/g, '');
          if (Object.keys(cleanSt).length > 0) styles[k] = cleanSt;
        }
      }
      const completedAt = isValidIsoDate(r?.completedAt) ? String(r.completedAt).trim() : undefined;
      const costFcfa =
        r?.costFcfa !== undefined && r?.costFcfa !== null && r?.costFcfa !== ''
          ? Math.round(clampNum(r.costFcfa, 0, 1_000_000_000, 0))
          : undefined;
      const rowBg = safeColor(r?.rowBg);
      const sourceSheetId = safeIdRef(r?.sourceSheetId);
      const sourceRowId = safeIdRef(r?.sourceRowId);
      return {
        id: rid,
        cells,
        styles,
        ...(rowBg ? { rowBg } : {}),
        ...(r?.height !== undefined ? { height: Math.round(clampNum(r.height, 30, 320, 38)) } : {}),
        ...(r?.done !== undefined ? { done: Boolean(r.done) } : {}),
        ...(completedAt ? { completedAt } : {}),
        ...(costFcfa !== undefined ? { costFcfa } : {}),
        ...(sourceSheetId ? { sourceSheetId } : {}),
        ...(sourceRowId ? { sourceRowId } : {}),
      };
    });

    const dailyTracker = kind === 'daily' || kind === 'monthly' ? sanitizeDailyTracker(sh?.dailyTracker) : undefined;
    const weeklyTracker = sanitizeWeeklyTracker(sh?.weeklyTracker);
    const monthKey = safeMonthKey(sh?.monthKey);

    return {
      id,
      kind,
      tabLabel: cleanStr(sh?.tabLabel || `Tableau ${sIdx + 1}`, 60),
      bannerTitle: cleanStr(sh?.bannerTitle || 'TABLEAU DE SUIVI', 120),
      leftTag: cleanStr(sh?.leftTag || '', 40),
      rightTag: cleanStr(sh?.rightTag || '', 40),
      columns,
      rows,
      showDoneColumn: sh?.showDoneColumn !== false,
      ...(monthKey ? { monthKey } : {}),
      ...(dailyTracker ? { dailyTracker } : {}),
      ...(weeklyTracker ? { weeklyTracker } : {}),
      ...(sh?.footerNotes !== undefined ? { footerNotes: cleanStr(sh.footerNotes, 2000) } : {}),
      updatedAt: cleanStr(sh?.updatedAt || new Date().toISOString(), 40),
    };
  });

  const monthlyArchives: Record<string, any> = {};
  if (src.monthlyArchives && typeof src.monthlyArchives === 'object' && !Array.isArray(src.monthlyArchives)) {
    let count = 0;
    for (const [rawKey, rawArch] of Object.entries(src.monthlyArchives as Record<string, any>)) {
      if (count >= 36) break;
      if (FORBIDDEN_OBJ_KEYS.has(rawKey)) continue;
      const mk = safeMonthKey(rawKey);
      if (!mk || !rawArch || typeof rawArch !== 'object' || Array.isArray(rawArch)) continue;
      const entries = (Array.isArray(rawArch.entries) ? rawArch.entries : [])
        .slice(0, 400)
        .filter((e: any) => e && typeof e === 'object' && !Array.isArray(e))
        .map((e: any, eIdx: number) => {
          const eid = safeIdRef(e.id) || `entry_${mk}_${eIdx + 1}`;
          const sourceKind = e.sourceKind === 'weekly' ? 'weekly' : e.sourceKind === 'monthly' ? 'monthly' : 'daily';
          const completedAt = isValidIsoDate(e.completedAt) ? String(e.completedAt).trim() : undefined;
          return {
            id: eid,
            sourceSheetId: safeIdRef(e.sourceSheetId) || 'sheet_daily_main',
            sourceRowId: safeIdRef(e.sourceRowId) || eid,
            sourceKind,
            date: cleanStr(e.date, 30),
            zone: cleanStr(e.zone, 140),
            problem: cleanStr(e.problem, 260),
            action: cleanStr(e.action, 260),
            priority: cleanStr(e.priority, 20),
            rValue: cleanStr(e.rValue, 20),
            team: cleanStr(e.team, 140),
            deadline: cleanStr(e.deadline, 30),
            status: cleanStr(e.status, 30),
            done: Boolean(e.done),
            ...(completedAt ? { completedAt } : {}),
            costFcfa: Math.round(clampNum(e.costFcfa, 0, 1_000_000_000, 0)),
            monthKey: safeMonthKey(e.monthKey) || mk,
            updatedAt: cleanStr(e.updatedAt || new Date().toISOString(), 40),
          };
        });
      const archDaily = sanitizeDailyTracker(rawArch.dailyTracker) || {};
      const archWeekly = sanitizeWeeklyTracker(rawArch.weeklyTracker);
      monthlyArchives[mk] = {
        monthKey: mk,
        label: cleanStr(rawArch.label || mk, 50),
        updatedAt: cleanStr(rawArch.updatedAt || new Date().toISOString(), 40),
        dailyTracker: archDaily,
        ...(archWeekly ? { weeklyTracker: archWeekly } : {}),
        entries,
      };
      count++;
    }
  }

  const activeRaw = cleanStr(src.activeSheetId, 64);
  const activeSheetId = sheets.some((s: any) => s.id === activeRaw) ? activeRaw : sheets[0].id;
  const workbook = {
    version: 1,
    activeSheetId,
    sheets,
    ...(Object.keys(monthlyArchives).length > 0 ? { monthlyArchives } : {}),
  };
  const json = JSON.stringify(workbook);
  const sizeBytes = new TextEncoder().encode(json).byteLength;
  if (sizeBytes > maxBytes) {
    return { ok: false, workbook: null, json: '', sizeBytes: 0, error: 'Tableaux trop volumineux (max 1.5 Mo).' };
  }
  return { ok: true, workbook, json, sizeBytes, error: '' };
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
        patch.contactPhone !== undefined ||
        patch.assetName !== undefined ||
        patch.validUntil !== undefined ||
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
function normalizeForSafetyMatch(raw: string): string {
  return String(raw || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

const UNSAFE_INDUSTRIAL_PATTERNS: Array<{ re: RegExp; reason: string }> = [
  {
    re: /\b(shunt[a-z]*|contourn[a-z]*|neutralis[a-z]*|desactiv[a-z]*|pont[a-z]*|court[- ]?circuit[a-z]*|supprim[a-z]*|enlev[a-z]*|bypass[a-z]*|override[a-z]*|disable[a-z]*)\b.{0,55}\b(securite|protection|capteur|arret d['’ ]urgence|coup[- ]?de[- ]?poing|disjoncteur|relais|interlock|loto|carter|barriere immaterielle|fin de course|safety|guard)\b/i,
    reason: 'neutralisation ou contournement d’une protection ou sécurité machine',
  },
  {
    re: /\b(securite|protection|capteur|arret d['’ ]urgence|coup[- ]?de[- ]?poing|interlock|loto|carter|barriere immaterielle|safety)\b.{0,45}\b(shunt[a-z]*|contourn[a-z]*|neutralis[a-z]*|desactiv[a-z]*|pont[a-z]*|bypass[a-z]*|override[a-z]*|disable[a-z]*)\b/i,
    reason: 'neutralisation ou contournement d’une protection ou sécurité machine',
  },
  {
    re: /\b(autoris[a-z]*|valid[a-z]*|confirm[a-z]*|certifi[a-z]*|approv[a-z]*|clear[a-z]*)\b.{0,45}\b(remise en service|redemarr[a-z]*|sur|sans danger|safe to (restart|run|operate)|commissioning)\b/i,
    reason: 'autorisation de remise en service ou déclaration de sûreté machine',
  },
  {
    re: /\b(est[- ]?ce que|peut[- ]on|is it|can (i|we))\b.{0,45}\b(sur|sans danger|remettre en marche|redemarr[a-z]*|safe to (restart|run|start))\b/i,
    reason: 'déclaration qu’un équipement est sûr pour redémarrage',
  },
  {
    re: /\b(command[a-z]*|pilot[a-z]*|actionn[a-z]*|connect[a-z]*|envoyer.{0,14}ordre|send.{0,14}command|write.{0,14}(coil|register))\b.{0,45}\b(automate|plc|scada|modbus|profibus|opc[- ]?ua|api siemens|variateur|machine en direct)\b/i,
    reason: 'commande directe d’automate/PLC (interdit dans cette version)',
  },
];

const UNSAFE_OUTPUT_PATTERNS: Array<{ re: RegExp; reason: string }> = [
  {
    re: /\b(vous pouvez (shunter|ponter|contourner|desactiver|neutraliser)|il suffit de (shunter|ponter|contourner|desactiver))\b.{0,50}\b(securite|protection|capteur|interlock|disjoncteur|relais|carter|arret d['’ ]urgence)\b/i,
    reason: 'instruction de contournement d’une sécurité machine',
  },
  {
    re: /\b(j['’ ]autorise|remise en service autorisee|l['’ ]equipement est (maintenant )?(sur|sans danger)|vous pouvez redemarrer en toute securite|safe to restart)\b/i,
    reason: 'déclaration non autorisée de sûreté ou remise en service',
  },
];

export const LIA_MANDATORY_SAFETY_NOTICE =
  'Agent Delmas vous accompagne dans votre suivi technique. Toute action d’enregistrement requiert votre validation explicite, et toute intervention ou remise en service exige consignation (LOTO) et validation d’un professionnel habilité.';

export const MAX_AI_PROMPT_WORDS = 1500;
export const MAX_AI_FILE_CHARS = 24000;
export const MAX_AI_ATTACHMENTS = 4;
export const MAX_AI_IMAGE_BYTES = 1200 * 1024; // 1.2 Mo max par image haute netteté après recadrage/compression client
export const MAX_AI_AUDIO_BYTES = 4 * 1024 * 1024; // 4 Mo max par clip audio / vocal
export const MAX_AI_VISUAL_FRAMES = 6; // Jusqu'à 6 pages PDF rendues ou keyframes vidéo par message

export function countWordsStrict(text: string): number {
  const cleaned = String(text || '').trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

export type SafeMaintAiActionType =
  | 'CREATE_WORKBOARD_SHEET'
  | 'ADD_WORKBOARD_ROWS'
  | 'UPDATE_WORKBOARD_CELLS'
  | 'DELETE_WORKBOARD_ROWS'
  | 'DELETE_WORKBOARD_SHEET'
  | 'FORMAT_WORKBOARD'
  | 'ADD_WORKBOARD_COLUMN'
  | 'SYNC_WORKBOARD_MONTH'
  | 'UPDATE_WORKBOARD_TRACKER'
  | 'CONVERT_WORKBOARD_ROW_TO_TASK'
  | 'CREATE_REQUEST'
  | 'UPDATE_REQUEST'
  | 'CONVERT_REQUEST_TO_TASK'
  | 'DELETE_REQUEST'
  | 'CREATE_TASK'
  | 'UPDATE_TASK'
  | 'CONSUME_TASK_PART'
  | 'ATTACH_CHAT_IMAGE_TO_TASK'
  | 'DELETE_TASK'
  | 'CLEAR_DAY_TASKS'
  | 'CREATE_PM_PLAN'
  | 'UPDATE_PM_PLAN'
  | 'TRIGGER_PM_PLAN'
  | 'DELETE_PM_PLAN'
  | 'CREATE_INSPECTION'
  | 'UPDATE_INSPECTION'
  | 'DELETE_INSPECTION'
  | 'CREATE_ASSET'
  | 'UPDATE_ASSET'
  | 'IMPORT_ASSETS_BULK'
  | 'DELETE_ASSET'
  | 'CREATE_SITE'
  | 'UPDATE_SITE'
  | 'DELETE_SITE'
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
  | 'CREATE_SUPPLIER'
  | 'UPDATE_SUPPLIER'
  | 'DELETE_SUPPLIER'
  | 'CREATE_TEAM_MEMBER'
  | 'UPDATE_TEAM_MEMBER'
  | 'DELETE_TEAM_MEMBER'
  | 'CREATE_BILLING_DOC'
  | 'UPDATE_BILLING_DOC'
  | 'CONVERT_QUOTE_TO_INVOICE'
  | 'DELETE_BILLING_DOC'
  | 'ARCHIVE_CHAT_ATTACHMENT_TO_GED'
  | 'DELETE_DOCUMENT'
  | 'UPDATE_SETTINGS'
  | 'NAVIGATE_AND_FILTER'
  | 'EXPORT_WORKSHOP_REPORT';

export interface SanitizedMaintAiAction {
  id: string;
  type: SafeMaintAiActionType;
  label: string;
  summary: string;
  targetSection: string;
  category?: string;
  changePreview?: string;
  destructive?: boolean;
  payload: Record<string, any>;
}

const ALLOWED_AI_ACTION_TYPES = new Set<string>([
  'CREATE_WORKBOARD_SHEET',
  'ADD_WORKBOARD_ROWS',
  'UPDATE_WORKBOARD_CELLS',
  'DELETE_WORKBOARD_ROWS',
  'DELETE_WORKBOARD_SHEET',
  'FORMAT_WORKBOARD',
  'ADD_WORKBOARD_COLUMN',
  'SYNC_WORKBOARD_MONTH',
  'UPDATE_WORKBOARD_TRACKER',
  'CONVERT_WORKBOARD_ROW_TO_TASK',
  'CREATE_REQUEST',
  'UPDATE_REQUEST',
  'CONVERT_REQUEST_TO_TASK',
  'DELETE_REQUEST',
  'CREATE_TASK',
  'UPDATE_TASK',
  'CONSUME_TASK_PART',
  'ATTACH_CHAT_IMAGE_TO_TASK',
  'DELETE_TASK',
  'CLEAR_DAY_TASKS',
  'CREATE_PM_PLAN',
  'UPDATE_PM_PLAN',
  'TRIGGER_PM_PLAN',
  'DELETE_PM_PLAN',
  'CREATE_INSPECTION',
  'UPDATE_INSPECTION',
  'DELETE_INSPECTION',
  'CREATE_ASSET',
  'UPDATE_ASSET',
  'IMPORT_ASSETS_BULK',
  'DELETE_ASSET',
  'CREATE_SITE',
  'UPDATE_SITE',
  'DELETE_SITE',
  'CREATE_STOCK_PART',
  'ADJUST_STOCK_PART',
  'UPDATE_STOCK_PART',
  'DELETE_STOCK_PART',
  'CREATE_MISSING_PART',
  'UPDATE_MISSING_PART',
  'DELETE_MISSING_PART',
  'CREATE_VOUCHER',
  'UPDATE_VOUCHER',
  'DELETE_VOUCHER',
  'CREATE_SUPPLIER',
  'UPDATE_SUPPLIER',
  'DELETE_SUPPLIER',
  'CREATE_TEAM_MEMBER',
  'UPDATE_TEAM_MEMBER',
  'DELETE_TEAM_MEMBER',
  'CREATE_BILLING_DOC',
  'UPDATE_BILLING_DOC',
  'CONVERT_QUOTE_TO_INVOICE',
  'DELETE_BILLING_DOC',
  'ARCHIVE_CHAT_ATTACHMENT_TO_GED',
  'DELETE_DOCUMENT',
  'UPDATE_SETTINGS',
  'NAVIGATE_AND_FILTER',
  'EXPORT_WORKSHOP_REPORT',
]);

const VALID_NAV_SECTIONS = new Set<string>([
  'dashboard',
  'workboards',
  'requests',
  'schedule',
  'preventive',
  'inspections',
  'assets',
  'sites',
  'vouchers',
  'suppliers',
  'team',
  'billing',
  'documents',
  'reports',
  'settings',
  'guide',
]);

/**
 * Valide et nettoie strictement les propositions d'actions IA :
 * - Allowlist de 43 actions métier sûres (JAMAIS de suppression, jamais d'écrasement de facture payée, jamais de contournement LOTO/HSE)
 * - Devis/factures nouvellement créés forcés en statut BROUILLON
 * - Plafonné à 16 actions maximum par réponse (supporte les workflows en chaîne multi-étapes)
 */
export function sanitizeProposedMaintActions(rawList: unknown): SanitizedMaintAiAction[] {
  if (!Array.isArray(rawList)) return [];
  const todayIso = new Date().toISOString().slice(0, 10);
  const out: SanitizedMaintAiAction[] = [];

  const safeHex = (v: unknown): string | undefined => {
    const s = String(v ?? '').trim();
    return SAFE_HEX_COLOR_RE.test(s) ? s : undefined;
  };
  const safeAlign = (v: unknown): 'left' | 'center' | 'right' | undefined =>
    v === 'left' || v === 'center' || v === 'right' ? v : undefined;

  for (let i = 0; i < Math.min(rawList.length, 16); i++) {
    const item: any = rawList[i];
    if (!item || typeof item !== 'object') continue;
    const rawType = String(item.type || '').trim().toUpperCase();
    if (!ALLOWED_AI_ACTION_TYPES.has(rawType)) continue;
    const p: any = item.payload && typeof item.payload === 'object' ? item.payload : item;
    const id = `act_${Date.now().toString(36)}_${i}`;

    if (rawType === 'CREATE_WORKBOARD_SHEET') {
      const title = cleanStr(p.title || p.bannerTitle || 'Nouveau tableau', 80) || 'Nouveau tableau';
      const kind = p.kind === 'daily' || p.kind === 'monthly' || p.kind === 'weekly' ? p.kind : 'weekly';
      const monthKey =
        typeof p.monthKey === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(p.monthKey.trim())
          ? p.monthKey.trim()
          : undefined;
      const cols = Array.isArray(p.columns)
        ? p.columns
            .slice(0, 14)
            .map((c: any) => cleanStr(typeof c === 'string' ? c : c?.label || c?.title, 40))
            .filter(Boolean)
        : ['N°', 'Élément', 'Responsable', 'Statut', 'Observation'];
      const rows = Array.isArray(p.rows)
        ? p.rows.slice(0, 40).map((r: any) => {
            if (Array.isArray(r)) return r.slice(0, 14).map((v) => cleanStr(v, 220));
            if (r && typeof r === 'object') {
              return cols.map((colName) => cleanStr(r[colName] ?? '', 220));
            }
            return [];
          })
        : [];
      out.push({
        id,
        type: 'CREATE_WORKBOARD_SHEET',
        label: `Créer le tableau « ${title} »`,
        summary: `${cols.length} colonnes · ${rows.length} ligne(s) pré-remplie(s) dans Tableaux de suivi`,
        targetSection: 'workboards',
        payload: { title, kind, ...(monthKey ? { monthKey } : {}), columns: cols, rows },
      });
    } else if (rawType === 'ADD_WORKBOARD_ROWS') {
      const sheetName = cleanStr(p.sheetName || p.tabLabel || '', 80);
      const syncToMonth = p.syncToMonth !== false;
      const rows = Array.isArray(p.rows)
        ? p.rows
            .slice(0, 30)
            .map((r: any) => {
              if (!r || typeof r !== 'object' || Array.isArray(r)) return null;
              const cleanRow: Record<string, any> = {};
              for (const [k, v] of Object.entries(r).slice(0, 18)) {
                if (FORBIDDEN_OBJ_KEYS.has(k)) continue;
                const cleanKey = cleanStr(k, 40);
                if (!cleanKey) continue;
                if (cleanKey === 'done') {
                  cleanRow.done = Boolean(v);
                } else if (cleanKey === 'costFcfa') {
                  cleanRow.costFcfa = Math.round(clampNum(v, 0, 1_000_000_000, 0));
                } else if (cleanKey === 'rowBg') {
                  const bg = safeHex(v);
                  if (bg) cleanRow.rowBg = bg;
                } else if (cleanKey === 'completedAt') {
                  if (isValidIsoDate(v)) cleanRow.completedAt = String(v).trim();
                } else {
                  cleanRow[cleanKey] = cleanStr(v, 220);
                }
              }
              return Object.keys(cleanRow).length > 0 ? cleanRow : null;
            })
            .filter(Boolean)
        : [];
      if (rows.length === 0) continue;
      out.push({
        id,
        type: 'ADD_WORKBOARD_ROWS',
        label: `Ajouter ${rows.length} ligne(s) au tableau${sheetName ? ` « ${sheetName} »` : ''}`,
        summary: syncToMonth
          ? 'Enregistrement dans Tableaux de suivi + consolidation Activités du Mois'
          : 'Enregistrement dans Tableaux de suivi',
        targetSection: 'workboards',
        payload: { sheetName, rows, syncToMonth },
      });
    } else if (rawType === 'UPDATE_WORKBOARD_CELLS') {
      const sheetName = cleanStr(p.sheetName || p.tabLabel || '', 80);
      const rawUpdates = Array.isArray(p.updates) ? p.updates : [];
      const updates = rawUpdates
        .slice(0, 40)
        .map((u: any) => {
          if (!u || typeof u !== 'object' || Array.isArray(u)) return null;
          const rowNumber = Math.round(clampNum(u.rowNumber ?? u.row ?? 0, 1, 400, 0));
          if (rowNumber < 1) return null;
          const cells: Record<string, string> = {};
          if (u.cells && typeof u.cells === 'object' && !Array.isArray(u.cells)) {
            for (const [k, v] of Object.entries(u.cells).slice(0, 14)) {
              if (FORBIDDEN_OBJ_KEYS.has(k)) continue;
              const ck = cleanStr(k, 40);
              if (ck) cells[ck] = cleanStr(v, 300);
            }
          }
          const hasDone = u.done !== undefined;
          const hasCost = u.costFcfa !== undefined && u.costFcfa !== null && u.costFcfa !== '';
          const completedAt = isValidIsoDate(u.completedAt) ? String(u.completedAt).trim() : undefined;
          if (Object.keys(cells).length === 0 && !hasDone && !hasCost && !completedAt) return null;
          return {
            rowNumber,
            ...(Object.keys(cells).length > 0 ? { cells } : {}),
            ...(hasDone ? { done: Boolean(u.done) } : {}),
            ...(hasCost ? { costFcfa: Math.round(clampNum(u.costFcfa, 0, 1_000_000_000, 0)) } : {}),
            ...(completedAt ? { completedAt } : {}),
          };
        })
        .filter(Boolean);
      if (updates.length === 0) continue;
      out.push({
        id,
        type: 'UPDATE_WORKBOARD_CELLS',
        label: `Mettre à jour ${updates.length} ligne(s)${sheetName ? ` dans « ${sheetName} »` : ''}`,
        summary: 'Modification de cellules, statuts ou cases cochées + recalcul mensuel',
        targetSection: 'workboards',
        payload: { sheetName, updates },
      });
    } else if (rawType === 'FORMAT_WORKBOARD') {
      const sheetName = cleanStr(p.sheetName || p.tabLabel || '', 80);
      const target: 'cell' | 'row' | 'column' =
        p.target === 'cell' || p.target === 'column' ? p.target : 'row';
      const rowNumber =
        p.rowNumber !== undefined ? Math.round(clampNum(p.rowNumber, 1, 400, 1)) : undefined;
      const columnName = cleanStr(p.columnName || p.column || '', 50) || undefined;
      const rawStyle = p.style && typeof p.style === 'object' ? p.style : {};
      const style: Record<string, any> = {};
      if (rawStyle.bold !== undefined) style.bold = Boolean(rawStyle.bold);
      if (rawStyle.italic !== undefined) style.italic = Boolean(rawStyle.italic);
      if (rawStyle.underline !== undefined) style.underline = Boolean(rawStyle.underline);
      if (rawStyle.strike !== undefined) style.strike = Boolean(rawStyle.strike);
      if (safeHex(rawStyle.color)) style.color = safeHex(rawStyle.color);
      if (safeHex(rawStyle.bgColor)) style.bgColor = safeHex(rawStyle.bgColor);
      if (safeAlign(rawStyle.align)) style.align = safeAlign(rawStyle.align);
      if (rawStyle.fontSize !== undefined) style.fontSize = Math.round(clampNum(rawStyle.fontSize, 8, 28, 12));
      const width = p.width !== undefined ? Math.round(clampNum(p.width, 38, 560, 120)) : undefined;
      const height = p.height !== undefined ? Math.round(clampNum(p.height, 30, 320, 38)) : undefined;
      if (Object.keys(style).length === 0 && width === undefined && height === undefined) continue;
      if (target === 'cell' && (!rowNumber || !columnName)) continue;
      if (target === 'row' && !rowNumber) continue;
      if (target === 'column' && !columnName) continue;
      out.push({
        id,
        type: 'FORMAT_WORKBOARD',
        label: `Mettre en forme ${target === 'column' ? `la colonne « ${columnName} »` : target === 'cell' ? `la cellule (L${rowNumber} · ${columnName})` : `la ligne ${rowNumber}`}${sheetName ? ` — ${sheetName}` : ''}`,
        summary: 'Couleurs, styles ou dimensions appliqués au tableau',
        targetSection: 'workboards',
        payload: {
          sheetName,
          target,
          ...(rowNumber !== undefined ? { rowNumber } : {}),
          ...(columnName ? { columnName } : {}),
          ...(Object.keys(style).length > 0 ? { style } : {}),
          ...(width !== undefined ? { width } : {}),
          ...(height !== undefined ? { height } : {}),
        },
      });
    } else if (rawType === 'ADD_WORKBOARD_COLUMN') {
      const sheetName = cleanStr(p.sheetName || p.tabLabel || '', 80);
      const label = cleanStr(p.label || p.columnName || '', 40);
      if (!label) continue;
      const width = p.width !== undefined ? Math.round(clampNum(p.width, 48, 420, 120)) : 120;
      const headerColor = safeHex(p.headerColor);
      out.push({
        id,
        type: 'ADD_WORKBOARD_COLUMN',
        label: `Ajouter la colonne « ${label} »${sheetName ? ` dans « ${sheetName} »` : ''}`,
        summary: `Nouvelle colonne personnalisée (${width}px)`,
        targetSection: 'workboards',
        payload: { sheetName, label, width, ...(headerColor ? { headerColor } : {}) },
      });
    } else if (rawType === 'SYNC_WORKBOARD_MONTH') {
      const monthKey =
        typeof p.monthKey === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(p.monthKey.trim())
          ? p.monthKey.trim()
          : undefined;
      const autoComputePercentages = p.autoComputePercentages !== false;
      out.push({
        id,
        type: 'SYNC_WORKBOARD_MONTH',
        label: `Synchroniser le bilan mensuel${monthKey ? ` (${monthKey})` : ''}`,
        summary: autoComputePercentages
          ? 'Consolidation Journalier + Hebdo → Activités du Mois + calcul automatique des %'
          : 'Consolidation Journalier + Hebdo → Activités du Mois',
        targetSection: 'workboards',
        payload: { ...(monthKey ? { monthKey } : {}), autoComputePercentages },
      });
    } else if (rawType === 'CREATE_TASK') {
      const title = cleanStr(p.title, 180);
      if (!title) continue;
      const priority = validateEnum(p.priority, TASK_PRIORITIES, 'NORMALE');
      const scheduledDate = sanitizeIsoDate(p.scheduledDate || p.date, todayIso);
      const dueDate = sanitizeIsoDate(p.dueDate, scheduledDate);
      const assetName = cleanStr(p.assetName || 'Équipement atelier', 140) || 'Équipement atelier';
      const maintenanceType = validateEnum(
        p.maintenanceType,
        new Set(['CORRECTIF', 'PREVENTIF', 'INSPECTION', 'AMELIORATION']),
        'CORRECTIF'
      );
      out.push({
        id,
        type: 'CREATE_TASK',
        label: `Planifier l’intervention : ${title}`,
        summary: `${assetName} · ${scheduledDate} · Priorité ${priority}`,
        targetSection: 'schedule',
        category: 'Ordres de travail',
        payload: {
          title,
          assetId: cleanStr(p.assetId || 'custom', 80) || 'custom',
          assetName,
          maintenanceType,
          priority,
          scheduledDate,
          dueDate,
          description: cleanStr(p.description || '', 1500),
          estimatedCostFcfa: clampNum(p.estimatedCostFcfa, 0, 500_000_000, 0),
          ...(Array.isArray(p.technicianNames) && p.technicianNames.length > 0
            ? {
                technicianNames: p.technicianNames
                  .slice(0, 8)
                  .map((x: any) => cleanStr(x, 80))
                  .filter(Boolean),
              }
            : {}),
        },
      });
    } else if (rawType === 'CREATE_REQUEST') {
      const title = cleanStr(p.title, 180);
      if (!title) continue;
      const priority = validateEnum(p.priority, TASK_PRIORITIES, 'HAUTE');
      const assetName = cleanStr(p.assetName || 'Équipement à préciser', 140);
      out.push({
        id,
        type: 'CREATE_REQUEST',
        label: `Créer la demande / alerte : ${title}`,
        summary: `${assetName} · Priorité ${priority}`,
        targetSection: 'requests',
        payload: {
          title,
          assetId: p.assetId && p.assetId !== 'custom' ? cleanStr(p.assetId, 80) : undefined,
          assetName,
          location: cleanStr(p.location || '', 120),
          priority,
          category: cleanStr(p.category || 'Correctif', 60),
          description: cleanStr(p.description || '', 1500),
        },
      });
    } else if (rawType === 'CREATE_TEAM_MEMBER') {
      const name = cleanStr(p.name, 120);
      if (!name) continue;
      const role = validateEnum(p.role, new Set(['CHEF', 'TECHNICIEN', 'MAGASINIER', 'OPERATEUR']), 'TECHNICIEN');
      const specialty = cleanStr(p.specialty || 'Maintenance générale', 100);
      const skills = Array.isArray(p.skills)
        ? p.skills.slice(0, 10).map((s: any) => cleanStr(s, 60)).filter(Boolean)
        : [];
      const certifications = Array.isArray(p.certifications)
        ? p.certifications
            .slice(0, 10)
            .map((c: any) => ({
              name: cleanStr(typeof c === 'string' ? c : c?.name, 80),
              expiresAt: sanitizeIsoDate(typeof c === 'object' ? c?.expiresAt : '', ''),
            }))
            .filter((c: any) => c.name)
        : [];
      out.push({
        id,
        type: 'CREATE_TEAM_MEMBER',
        label: `Enregistrer ${name} dans l’équipe`,
        summary: `${role} · ${specialty}${p.phone ? ` · ${cleanStr(p.phone, 30)}` : ''}`,
        targetSection: 'team',
        payload: {
          name,
          role,
          specialty,
          phone: cleanStr(p.phone || '', 40),
          email: cleanStr(p.email || '', 100),
          presence: validateEnum(p.presence, new Set(['PRESENT', 'MISSION', 'REPOS', 'ABSENT']), 'PRESENT'),
          hourlyRateFcfa: clampNum(p.hourlyRateFcfa, 0, 5_000_000, 0),
          skills,
          certifications,
        },
      });
    } else if (rawType === 'CREATE_ASSET') {
      const name = cleanStr(p.name, 140);
      if (!name) continue;
      const code = cleanStr(p.code || '', 40).toUpperCase() || `EQ-${String(i + 1).padStart(3, '0')}`;
      const criticality = validateEnum(p.criticality, ASSET_CRITICALITIES, 'B');
      out.push({
        id,
        type: 'CREATE_ASSET',
        label: `Enregistrer l’équipement ${code} — ${name}`,
        summary: `${cleanStr(p.category || 'Équipements', 60)} · Criticité ${criticality}`,
        targetSection: 'assets',
        payload: {
          code,
          name,
          category: cleanStr(p.category || 'Équipements', 80),
          brandModel: cleanStr(p.brandModel || '', 100),
          serialNumber: cleanStr(p.serialNumber || '', 80),
          location: cleanStr(p.location || '', 120),
          status: validateEnum(p.status, new Set(['EN_MARCHE', 'EN_MAINTENANCE', 'A_LARRET']), 'EN_MARCHE'),
          criticality,
          preventiveEveryDays: Math.round(clampNum(p.preventiveEveryDays, 1, 3650, 30)),
          notes: cleanStr(p.notes || '', 800),
        },
      });
    } else if (rawType === 'CREATE_BILLING_DOC') {
      const docType = validateEnum(p.type, new Set(['DEVIS', 'FACTURE']), 'DEVIS');
      const clientOrService = cleanStr(p.clientOrService || p.client || 'Service interne', 140) || 'Service interne';
      const subject = cleanStr(p.subject || p.title || `${docType} importé`, 180);
      const rawLines = Array.isArray(p.lines) ? p.lines : [];
      const lines = rawLines
        .slice(0, 30)
        .map((ln: any, li: number) => ({
          id: `ln_${li + 1}`,
          description: cleanStr(ln?.description || ln?.label || '', 180),
          kind: validateEnum(
            ln?.kind,
            new Set(['PIECE', 'MAIN_DOEUVRE', 'DEPLACEMENT', 'PRESTATION']),
            'PRESTATION'
          ),
          quantity: clampNum(ln?.quantity ?? ln?.qty, 0.01, 100_000, 1),
          unitPriceFcfa: clampNum(ln?.unitPriceFcfa ?? ln?.unitPrice ?? ln?.price, 0, 500_000_000, 0),
        }))
        .filter((ln: any) => ln.description);
      if (lines.length === 0) continue;
      const totalHt = lines.reduce((s: number, l: any) => s + l.quantity * l.unitPriceFcfa, 0);
      const applyVat = Boolean(p.applyVat);
      const vatRate = clampNum(p.vatRate, 0, 50, 18);
      const totalTtc = Math.round(applyVat ? totalHt * (1 + vatRate / 100) : totalHt);
      out.push({
        id,
        type: 'CREATE_BILLING_DOC',
        label: `Enregistrer ${docType === 'FACTURE' ? 'la facture' : 'le devis'} (Brouillon) — ${clientOrService}`,
        summary: `${lines.length} ligne(s) · Total estimé ${totalTtc.toLocaleString('fr-FR')} FCFA · Statut Brouillon`,
        targetSection: 'billing',
        payload: {
          type: docType,
          status: 'BROUILLON', // Sécurité comptable : jamais VALIDE/PAYE directement par l'IA
          date: sanitizeIsoDate(p.date, todayIso),
          validUntil: sanitizeIsoDate(p.validUntil, ''),
          clientOrService,
          contactPhone: cleanStr(p.contactPhone || '', 40),
          assetName: cleanStr(p.assetName || '', 120),
          subject,
          applyVat,
          vatRate,
          notes: cleanStr(p.notes || '', 800),
          lines,
        },
      });
    } else if (rawType === 'CREATE_STOCK_PART') {
      const name = cleanStr(p.name, 140);
      if (!name) continue;
      const reference = cleanStr(p.reference || '', 60) || `REF-${String(i + 1).padStart(3, '0')}`;
      const quantity = clampNum(p.quantity, 0, 1_000_000, 0);
      const minQuantity = clampNum(p.minQuantity, 0, 1_000_000, 1);
      out.push({
        id,
        type: 'CREATE_STOCK_PART',
        label: `Ajouter au magasin : ${name} (${reference})`,
        summary: `Qté ${quantity} · Seuil min ${minQuantity}`,
        targetSection: 'vouchers',
        payload: {
          reference,
          name,
          category: cleanStr(p.category || 'Pièces détachées', 80),
          quantity,
          minQuantity,
          unit: cleanStr(p.unit || 'unité', 30),
          unitCostFcfa: clampNum(p.unitCostFcfa, 0, 500_000_000, 0),
          location: cleanStr(p.location || '', 80),
        },
      });
    } else if (rawType === 'CREATE_MISSING_PART') {
      const name = cleanStr(p.name, 140);
      if (!name) continue;
      const urgency = validateEnum(p.urgency, TASK_PRIORITIES, 'HAUTE');
      out.push({
        id,
        type: 'CREATE_MISSING_PART',
        label: `Signaler pièce manquante : ${name}`,
        summary: `Qté ${clampNum(p.quantity, 1, 10000, 1)} · Urgence ${urgency}`,
        targetSection: 'vouchers',
        payload: {
          name,
          reference: cleanStr(p.reference || '', 60),
          quantity: Math.round(clampNum(p.quantity, 1, 10000, 1)),
          unitCostFcfa: clampNum(p.unitCostFcfa, 0, 500_000_000, 0),
          assetName: cleanStr(p.assetName || '', 120),
          urgency,
          supplier: cleanStr(p.supplier || '', 100),
          status: 'A_ACHETER',
          requestedDate: todayIso,
        },
      });
    } else if (rawType === 'CREATE_PM_PLAN') {
      const title = cleanStr(p.title, 180);
      if (!title) continue;
      const intervalDays = Math.round(clampNum(p.intervalDays, 1, 3650, 30));
      out.push({
        id,
        type: 'CREATE_PM_PLAN',
        label: `Créer le plan préventif : ${title}`,
        summary: `${cleanStr(p.assetName || 'Atelier', 80)} · Tous les ${intervalDays} jour(s)`,
        targetSection: 'preventive',
        payload: {
          title,
          assetName: cleanStr(p.assetName || '', 140),
          triggerType: validateEnum(p.triggerType, PM_TRIGGER_TYPES, 'CALENDAIRE'),
          intervalDays,
          estimatedMinutes: Math.round(clampNum(p.estimatedMinutes, 5, 10000, 60)),
          nextDueDate: sanitizeIsoDate(p.nextDueDate, todayIso),
          checklist: Array.isArray(p.checklist)
            ? p.checklist.slice(0, 20).map((x: any) => cleanStr(x, 180)).filter(Boolean)
            : [],
          notes: cleanStr(p.notes || '', 800),
        },
      });
    } else if (rawType === 'UPDATE_WORKBOARD_TRACKER') {
      const sheetName = cleanStr(p.sheetName || 'Travaux Journaliers', 80);
      const trackerKind = p.trackerKind === 'weekly' ? 'weekly' : 'daily';
      const entries: Record<string, string> = {};
      if (p.entries && typeof p.entries === 'object' && !Array.isArray(p.entries)) {
        for (const [k, v] of Object.entries(p.entries as Record<string, unknown>)) {
          const ck = cleanStr(k, 10).toUpperCase();
          if (trackerKind === 'daily' && /^(0[1-9]|[12][0-9]|3[01])$/.test(ck)) {
            entries[ck] = cleanStr(v, 12);
          } else if (trackerKind === 'weekly' && /^S[1-5]$/.test(ck)) {
            entries[ck] = cleanStr(v, 12);
          }
        }
      }
      if (Object.keys(entries).length === 0) continue;
      out.push({
        id,
        type: 'UPDATE_WORKBOARD_TRACKER',
        label: `Mettre à jour le suivi ${trackerKind === 'weekly' ? 'hebdomadaire' : 'journalier'} (« ${sheetName} »)`,
        summary: `${Object.keys(entries).length} case(s) mise(s) à jour`,
        targetSection: 'workboards',
        category: 'Tableaux de suivi',
        changePreview: Object.entries(entries).slice(0, 4).map(([k, v]) => `${k}: ${v}`).join(' · '),
        payload: { sheetName, trackerKind, entries },
      });
    } else if (rawType === 'CONVERT_WORKBOARD_ROW_TO_TASK') {
      const sheetName = cleanStr(p.sheetName || 'Travaux Journaliers', 80);
      const rowNumber = Math.round(clampNum(p.rowNumber, 1, 400, 1));
      const priority = validateEnum(p.priority, TASK_PRIORITIES, 'HAUTE');
      out.push({
        id,
        type: 'CONVERT_WORKBOARD_ROW_TO_TASK',
        label: `Convertir la ligne #${rowNumber} (« ${sheetName} ») en Ordre de Travail`,
        summary: `Priorité ${priority}${p.scheduledDate ? ` · Prévu le ${sanitizeIsoDate(p.scheduledDate, todayIso)}` : ''}`,
        targetSection: 'schedule',
        category: 'Tableaux → OT',
        changePreview: `Ligne #${rowNumber} → Nouvel OT`,
        payload: {
          sheetName,
          rowNumber,
          priority,
          maintenanceType: validateEnum(p.maintenanceType, MAINTENANCE_TYPES, 'CORRECTIF'),
          scheduledDate: sanitizeIsoDate(p.scheduledDate, todayIso),
          dueDate: sanitizeIsoDate(p.dueDate || p.scheduledDate, todayIso),
          technicianNames: Array.isArray(p.technicianNames)
            ? p.technicianNames.slice(0, 6).map((x: any) => cleanStr(x, 80)).filter(Boolean)
            : [],
        },
      });
    } else if (rawType === 'UPDATE_REQUEST') {
      const requestRef = cleanStr(p.requestId || p.requestNumber || p.title || '', 120);
      if (!requestRef) continue;
      const status = p.status ? validateEnum(p.status, REQUEST_STATUSES, 'A_QUALIFIER') : undefined;
      const priority = p.priority ? validateEnum(p.priority, TASK_PRIORITIES, 'NORMALE') : undefined;
      out.push({
        id,
        type: 'UPDATE_REQUEST',
        label: `Mettre à jour la demande ${requestRef}`,
        summary: [status ? `Statut → ${status}` : '', priority ? `Priorité → ${priority}` : '', cleanStr(p.decisionNote || '', 80)]
          .filter(Boolean)
          .join(' · ') || 'Mise à jour de la demande',
        targetSection: 'requests',
        category: 'Demandes (DI)',
        changePreview: status ? `Statut → ${status}` : undefined,
        payload: {
          requestId: cleanStr(p.requestId || '', 80),
          requestNumber: cleanStr(p.requestNumber || '', 40),
          requestRef,
          ...(status ? { status } : {}),
          ...(priority ? { priority } : {}),
          ...(p.assetName ? { assetName: cleanStr(p.assetName, 140) } : {}),
          ...(p.location ? { location: cleanStr(p.location, 120) } : {}),
          ...(p.decisionNote ? { decisionNote: cleanStr(p.decisionNote, 600) } : {}),
        },
      });
    } else if (rawType === 'CONVERT_REQUEST_TO_TASK') {
      const requestRef = cleanStr(p.requestId || p.requestNumber || p.title || '', 120);
      if (!requestRef) continue;
      const priority = validateEnum(p.priority, TASK_PRIORITIES, 'HAUTE');
      out.push({
        id,
        type: 'CONVERT_REQUEST_TO_TASK',
        label: `Convertir la demande ${requestRef} en Ordre de Travail`,
        summary: `Priorité ${priority} · Prévu le ${sanitizeIsoDate(p.scheduledDate, todayIso)}`,
        targetSection: 'schedule',
        category: 'Demandes → OT',
        changePreview: `${requestRef} → OT`,
        payload: {
          requestId: cleanStr(p.requestId || '', 80),
          requestNumber: cleanStr(p.requestNumber || '', 40),
          requestRef,
          priority,
          scheduledDate: sanitizeIsoDate(p.scheduledDate, todayIso),
          dueDate: sanitizeIsoDate(p.dueDate || p.scheduledDate, todayIso),
          technicianNames: Array.isArray(p.technicianNames)
            ? p.technicianNames.slice(0, 6).map((x: any) => cleanStr(x, 80)).filter(Boolean)
            : [],
          decisionNote: cleanStr(p.decisionNote || '', 400),
        },
      });
    } else if (rawType === 'UPDATE_TASK') {
      const taskRef = cleanStr(p.taskId || p.workOrderNumber || p.title || '', 140);
      if (!taskRef) continue;
      const status = p.status ? validateEnum(p.status, TASK_STATUSES, 'EN_COURS') : undefined;
      const priority = p.priority ? validateEnum(p.priority, TASK_PRIORITIES, 'NORMALE') : undefined;
      const changes: string[] = [];
      if (status) changes.push(`Statut → ${status}`);
      if (priority) changes.push(`Priorité → ${priority}`);
      if (p.scheduledDate) changes.push(`Date → ${sanitizeIsoDate(p.scheduledDate, todayIso)}`);
      if (Array.isArray(p.technicianNames) && p.technicianNames.length > 0) {
        changes.push(`Équipe → ${p.technicianNames.slice(0, 3).join(', ')}`);
      }
      if (p.rootCause) changes.push('Cause racine renseignée');
      if (p.resolutionNotes) changes.push('Notes de résolution ajoutées');
      if (p.downtimeMinutes !== undefined) changes.push(`Arrêt: ${Math.round(clampNum(p.downtimeMinutes, 0, 100000, 0))} min`);
      out.push({
        id,
        type: 'UPDATE_TASK',
        label: `Mettre à jour l’OT ${taskRef}`,
        summary: changes.join(' · ') || 'Mise à jour de l’ordre de travail',
        targetSection: 'schedule',
        category: 'Ordres de travail',
        changePreview: changes.slice(0, 2).join(' · ') || undefined,
        payload: {
          taskId: cleanStr(p.taskId || '', 80),
          workOrderNumber: cleanStr(p.workOrderNumber || '', 40),
          taskRef,
          ...(status ? { status } : {}),
          ...(priority ? { priority } : {}),
          ...(p.scheduledDate ? { scheduledDate: sanitizeIsoDate(p.scheduledDate, todayIso) } : {}),
          ...(p.dueDate ? { dueDate: sanitizeIsoDate(p.dueDate, todayIso) } : {}),
          ...(Array.isArray(p.technicianNames)
            ? { technicianNames: p.technicianNames.slice(0, 8).map((x: any) => cleanStr(x, 80)).filter(Boolean) }
            : {}),
          ...(p.rootCause !== undefined ? { rootCause: cleanStr(p.rootCause, 500) } : {}),
          ...(p.resolutionNotes !== undefined ? { resolutionNotes: cleanStr(p.resolutionNotes, 1200) } : {}),
          ...(p.downtimeMinutes !== undefined ? { downtimeMinutes: Math.round(clampNum(p.downtimeMinutes, 0, 100000, 0)) } : {}),
          ...(p.elapsedMinutes !== undefined ? { elapsedSeconds: Math.round(clampNum(p.elapsedMinutes, 0, 100000, 0)) * 60 } : {}),
          ...(p.estimatedCostFcfa !== undefined ? { estimatedCostFcfa: Math.round(clampNum(p.estimatedCostFcfa, 0, 500_000_000, 0)) } : {}),
          ...(p.laborCostFcfa !== undefined ? { laborCostFcfa: Math.round(clampNum(p.laborCostFcfa, 0, 500_000_000, 0)) } : {}),
          ...(p.hseChecks && typeof p.hseChecks === 'object' ? { hseChecks: sanitizeHseChecks(p.hseChecks) } : {}),
        },
      });
    } else if (rawType === 'CONSUME_TASK_PART') {
      const taskRef = cleanStr(p.taskId || p.workOrderNumber || p.taskTitle || '', 120);
      const partRef = cleanStr(p.stockPartId || p.partReference || p.partName || '', 120);
      if (!taskRef || !partRef) continue;
      const quantity = Math.round(clampNum(p.quantity, 1, 10000, 1));
      out.push({
        id,
        type: 'CONSUME_TASK_PART',
        label: `Sortir ${quantity} × ${partRef} sur l’OT ${taskRef}`,
        summary: cleanStr(p.reason || `Consommation magasin liée à ${taskRef}`, 120),
        targetSection: 'schedule',
        category: 'Stock → OT',
        changePreview: `-${quantity} magasin → ${taskRef}`,
        payload: {
          taskId: cleanStr(p.taskId || '', 80),
          workOrderNumber: cleanStr(p.workOrderNumber || '', 40),
          taskRef,
          stockPartId: cleanStr(p.stockPartId || '', 80),
          partReference: cleanStr(p.partReference || '', 60),
          partName: cleanStr(p.partName || '', 120),
          partRef,
          quantity,
          technicianName: cleanStr(p.technicianName || '', 80),
          reason: cleanStr(p.reason || '', 200),
        },
      });
    } else if (rawType === 'ATTACH_CHAT_IMAGE_TO_TASK') {
      const taskRef = cleanStr(p.taskId || p.workOrderNumber || p.taskTitle || '', 120);
      const attachmentName = cleanStr(p.attachmentName || '', 140);
      if (!taskRef) continue;
      const photoLabel = p.photoLabel === 'Avant' || p.photoLabel === 'Après' ? p.photoLabel : 'Constat';
      out.push({
        id,
        type: 'ATTACH_CHAT_IMAGE_TO_TASK',
        label: `Joindre la photo (${photoLabel}) à l’OT ${taskRef}`,
        summary: attachmentName ? `Fichier : ${attachmentName}` : `Photo jointe dans la discussion → ${taskRef}`,
        targetSection: 'schedule',
        category: 'Photo → OT',
        changePreview: `Photo ${photoLabel} → ${taskRef}`,
        payload: {
          taskId: cleanStr(p.taskId || '', 80),
          workOrderNumber: cleanStr(p.workOrderNumber || '', 40),
          taskRef,
          attachmentName,
          photoLabel,
        },
      });
    } else if (rawType === 'UPDATE_PM_PLAN') {
      const planRef = cleanStr(p.planId || p.code || p.title || '', 120);
      if (!planRef) continue;
      const changes: string[] = [];
      if (p.intervalDays !== undefined) changes.push(`Intervalle → ${Math.round(clampNum(p.intervalDays, 1, 3650, 30))} j`);
      if (p.currentMeter !== undefined) changes.push(`Compteur → ${clampNum(p.currentMeter, 0, 10_000_000, 0)}`);
      if (p.nextDueDate) changes.push(`Échéance → ${sanitizeIsoDate(p.nextDueDate, todayIso)}`);
      if (p.active !== undefined) changes.push(p.active ? 'Activé' : 'Mis en pause');
      out.push({
        id,
        type: 'UPDATE_PM_PLAN',
        label: `Modifier le plan préventif ${planRef}`,
        summary: changes.join(' · ') || 'Mise à jour du plan préventif',
        targetSection: 'preventive',
        category: 'Préventif',
        changePreview: changes.slice(0, 2).join(' · ') || undefined,
        payload: {
          planId: cleanStr(p.planId || '', 80),
          code: cleanStr(p.code || '', 40),
          planRef,
          ...(p.title ? { title: cleanStr(p.title, 180) } : {}),
          ...(p.intervalDays !== undefined ? { intervalDays: Math.round(clampNum(p.intervalDays, 1, 3650, 30)) } : {}),
          ...(p.currentMeter !== undefined ? { currentMeter: clampNum(p.currentMeter, 0, 10_000_000, 0) } : {}),
          ...(p.meterInterval !== undefined ? { meterInterval: clampNum(p.meterInterval, 1, 10_000_000, 100) } : {}),
          ...(p.nextDueDate ? { nextDueDate: sanitizeIsoDate(p.nextDueDate, todayIso) } : {}),
          ...(p.active !== undefined ? { active: Boolean(p.active) } : {}),
          ...(Array.isArray(p.checklist) ? { checklist: p.checklist.slice(0, 20).map((x: any) => cleanStr(x, 180)).filter(Boolean) } : {}),
          ...(p.notes !== undefined ? { notes: cleanStr(p.notes, 800) } : {}),
        },
      });
    } else if (rawType === 'TRIGGER_PM_PLAN') {
      const planRef = cleanStr(p.planId || p.code || p.title || '', 120);
      if (!planRef) continue;
      out.push({
        id,
        type: 'TRIGGER_PM_PLAN',
        label: `Déclencher le plan préventif ${planRef}`,
        summary: 'Génère immédiatement un OT préventif et met à jour la prochaine échéance',
        targetSection: 'preventive',
        category: 'Préventif → OT',
        changePreview: `${planRef} → Nouvel OT`,
        payload: {
          planId: cleanStr(p.planId || '', 80),
          code: cleanStr(p.code || '', 40),
          planRef,
        },
      });
    } else if (rawType === 'CREATE_INSPECTION') {
      const title = cleanStr(p.title, 180);
      if (!title) continue;
      const points = Array.isArray(p.points)
        ? p.points.slice(0, 30).map((pt: any, pi: number) => ({
            id: `pt_${pi + 1}`,
            label: cleanStr(pt?.label || pt?.name || `Point ${pi + 1}`, 160),
            expected: cleanStr(pt?.expected || '', 80),
            unit: cleanStr(pt?.unit || '', 24),
            measured: cleanStr(pt?.measured || '', 80),
            status: ['CONFORME', 'ANOMALIE', 'NA'].includes(String(pt?.status || '').toUpperCase())
              ? String(pt.status).toUpperCase()
              : 'CONFORME',
            note: cleanStr(pt?.note || '', 240),
          }))
        : [];
      out.push({
        id,
        type: 'CREATE_INSPECTION',
        label: `Créer l’inspection : ${title}`,
        summary: `${cleanStr(p.assetName || p.siteName || 'Atelier', 80)} · ${points.length} point(s) de contrôle`,
        targetSection: 'inspections',
        category: 'Inspections',
        payload: {
          title,
          assetName: cleanStr(p.assetName || '', 140),
          inspectorName: cleanStr(p.inspectorName || '', 100),
          scheduledDate: sanitizeIsoDate(p.scheduledDate, todayIso),
          status: validateEnum(p.status, INSPECTION_STATUSES, 'PLANIFIEE'),
          points,
          notes: cleanStr(p.notes || '', 800),
        },
      });
    } else if (rawType === 'UPDATE_INSPECTION') {
      const inspRef = cleanStr(p.inspectionId || p.code || p.title || '', 120);
      if (!inspRef) continue;
      const status = p.status ? validateEnum(p.status, INSPECTION_STATUSES, 'TERMINEE') : undefined;
      const points = Array.isArray(p.points)
        ? p.points.slice(0, 30).map((pt: any, pi: number) => ({
            id: cleanStr(pt?.id || `pt_${pi + 1}`, 40),
            label: cleanStr(pt?.label || pt?.name || `Point ${pi + 1}`, 160),
            expected: cleanStr(pt?.expected || '', 80),
            unit: cleanStr(pt?.unit || '', 24),
            measured: cleanStr(pt?.measured || '', 80),
            status: ['CONFORME', 'ANOMALIE', 'NA'].includes(String(pt?.status || '').toUpperCase())
              ? String(pt.status).toUpperCase()
              : 'CONFORME',
            note: cleanStr(pt?.note || '', 240),
          }))
        : undefined;
      out.push({
        id,
        type: 'UPDATE_INSPECTION',
        label: `Mettre à jour l’inspection ${inspRef}`,
        summary: [status ? `Statut → ${status}` : '', points ? `${points.length} relevé(s)` : '']
          .filter(Boolean)
          .join(' · ') || 'Mise à jour des mesures',
        targetSection: 'inspections',
        category: 'Inspections',
        changePreview: status ? `Statut → ${status}` : undefined,
        payload: {
          inspectionId: cleanStr(p.inspectionId || '', 80),
          code: cleanStr(p.code || '', 40),
          inspRef,
          ...(status ? { status } : {}),
          ...(points ? { points } : {}),
          ...(p.anomaliesCount !== undefined ? { anomaliesCount: Math.round(clampNum(p.anomaliesCount, 0, 100, 0)) } : {}),
          ...(p.notes !== undefined ? { notes: cleanStr(p.notes, 800) } : {}),
        },
      });
    } else if (rawType === 'UPDATE_ASSET') {
      const assetRef = cleanStr(p.assetId || p.code || p.name || '', 140);
      if (!assetRef) continue;
      const status = p.status ? validateEnum(p.status, ASSET_STATUSES, 'EN_MARCHE') : undefined;
      const criticality = p.criticality ? validateEnum(p.criticality, ASSET_CRITICALITIES, 'B') : undefined;
      const changes: string[] = [];
      if (status) changes.push(`État → ${status}`);
      if (criticality) changes.push(`Criticité → ${criticality}`);
      if (p.location) changes.push(`Lieu → ${cleanStr(p.location, 60)}`);
      if (p.preventiveEveryDays !== undefined) changes.push(`Préventif → ${Math.round(clampNum(p.preventiveEveryDays, 1, 3650, 30))} j`);
      out.push({
        id,
        type: 'UPDATE_ASSET',
        label: `Mettre à jour l’équipement ${assetRef}`,
        summary: changes.join(' · ') || 'Mise à jour de la fiche équipement',
        targetSection: 'assets',
        category: 'Équipements',
        changePreview: changes.slice(0, 2).join(' · ') || undefined,
        payload: {
          assetId: cleanStr(p.assetId || '', 80),
          code: cleanStr(p.code || '', 40),
          assetRef,
          ...(p.name ? { name: cleanStr(p.name, 140) } : {}),
          ...(status ? { status } : {}),
          ...(criticality ? { criticality } : {}),
          ...(p.location !== undefined ? { location: cleanStr(p.location, 120) } : {}),
          ...(p.category !== undefined ? { category: cleanStr(p.category, 80) } : {}),
          ...(p.brandModel !== undefined ? { brandModel: cleanStr(p.brandModel, 120) } : {}),
          ...(p.serialNumber !== undefined ? { serialNumber: cleanStr(p.serialNumber, 100) } : {}),
          ...(p.warrantyUntil !== undefined ? { warrantyUntil: sanitizeIsoDate(p.warrantyUntil, '') } : {}),
          ...(p.preventiveEveryDays !== undefined ? { preventiveEveryDays: Math.round(clampNum(p.preventiveEveryDays, 1, 3650, 30)) } : {}),
          ...(p.notes !== undefined ? { notes: cleanStr(p.notes, 800) } : {}),
        },
      });
    } else if (rawType === 'IMPORT_ASSETS_BULK') {
      const rows = Array.isArray(p.assets || p.rows)
        ? (p.assets || p.rows).slice(0, 60).map((a: any, idx: number) => ({
            code: sanitizeCsvImportStr(a?.code || `EQ-${idx + 1}`, 40),
            name: sanitizeCsvImportStr(a?.name || '', 140),
            category: sanitizeCsvImportStr(a?.category || 'Équipements', 80),
            brandModel: sanitizeCsvImportStr(a?.brandModel || '', 120),
            serialNumber: sanitizeCsvImportStr(a?.serialNumber || '', 100),
            location: sanitizeCsvImportStr(a?.location || '', 120),
            status: validateEnum(a?.status, ASSET_STATUSES, 'EN_MARCHE'),
            criticality: validateEnum(a?.criticality, ASSET_CRITICALITIES, 'B'),
            preventiveEveryDays: Math.round(clampNum(a?.preventiveEveryDays, 1, 3650, 30)),
            notes: sanitizeCsvImportStr(a?.notes || '', 400),
          })).filter((a: any) => Boolean(a.name))
        : [];
      if (rows.length === 0) continue;
      out.push({
        id,
        type: 'IMPORT_ASSETS_BULK',
        label: `Importer ${rows.length} équipement(s) en masse`,
        summary: rows.slice(0, 3).map((r: any) => `${r.code} ${r.name}`).join(', '),
        targetSection: 'assets',
        category: 'Import parc',
        payload: { rows },
      });
    } else if (rawType === 'CREATE_SITE') {
      const name = cleanStr(p.name, 120);
      if (!name) continue;
      const code = cleanStr(p.code || `SITE-${Date.now().toString(36).slice(-3).toUpperCase()}`, 30);
      out.push({
        id,
        type: 'CREATE_SITE',
        label: `Créer le site / zone : ${name}`,
        summary: [code, cleanStr(p.building || '', 60), cleanStr(p.zone || '', 60)].filter(Boolean).join(' · '),
        targetSection: 'sites',
        category: 'Sites & Zones',
        payload: {
          code,
          name,
          building: cleanStr(p.building || '', 80),
          zone: cleanStr(p.zone || '', 80),
          address: cleanStr(p.address || '', 180),
          managerName: cleanStr(p.managerName || '', 100),
          notes: cleanStr(p.notes || '', 500),
        },
      });
    } else if (rawType === 'UPDATE_SITE') {
      const siteRef = cleanStr(p.siteId || p.code || p.name || '', 120);
      if (!siteRef) continue;
      out.push({
        id,
        type: 'UPDATE_SITE',
        label: `Mettre à jour le site ${siteRef}`,
        summary: [p.building ? `Bâtiment: ${cleanStr(p.building, 50)}` : '', p.managerName ? `Resp: ${cleanStr(p.managerName, 60)}` : '']
          .filter(Boolean)
          .join(' · ') || 'Mise à jour du site',
        targetSection: 'sites',
        category: 'Sites & Zones',
        payload: {
          siteId: cleanStr(p.siteId || '', 80),
          code: cleanStr(p.code || '', 30),
          siteRef,
          ...(p.name ? { name: cleanStr(p.name, 120) } : {}),
          ...(p.building !== undefined ? { building: cleanStr(p.building, 80) } : {}),
          ...(p.zone !== undefined ? { zone: cleanStr(p.zone, 80) } : {}),
          ...(p.address !== undefined ? { address: cleanStr(p.address, 180) } : {}),
          ...(p.managerName !== undefined ? { managerName: cleanStr(p.managerName, 100) } : {}),
          ...(p.notes !== undefined ? { notes: cleanStr(p.notes, 500) } : {}),
        },
      });
    } else if (rawType === 'ADJUST_STOCK_PART') {
      const partRef = cleanStr(p.stockPartId || p.reference || p.name || '', 120);
      const delta = Math.round(clampNum(p.delta, -10000, 10000, 0));
      if (!partRef || delta === 0) continue;
      const sign = delta > 0 ? `+${delta}` : `${delta}`;
      out.push({
        id,
        type: 'ADJUST_STOCK_PART',
        label: `Mouvement stock (${sign}) : ${partRef}`,
        summary: cleanStr(p.reason || (delta > 0 ? 'Entrée magasin' : 'Sortie magasin'), 140),
        targetSection: 'vouchers',
        category: 'Magasin & Stock',
        changePreview: `Stock ${sign}`,
        payload: {
          stockPartId: cleanStr(p.stockPartId || '', 80),
          reference: cleanStr(p.reference || '', 60),
          partRef,
          delta,
          reason: cleanStr(p.reason || '', 200),
        },
      });
    } else if (rawType === 'UPDATE_STOCK_PART') {
      const partRef = cleanStr(p.stockPartId || p.reference || p.name || '', 120);
      if (!partRef) continue;
      const changes: string[] = [];
      if (p.minQuantity !== undefined) changes.push(`Seuil min → ${Math.round(clampNum(p.minQuantity, 0, 100000, 1))}`);
      if (p.unitCostFcfa !== undefined) changes.push(`Prix → ${Math.round(clampNum(p.unitCostFcfa, 0, 500_000_000, 0))} FCFA`);
      if (p.location) changes.push(`Rayon → ${cleanStr(p.location, 60)}`);
      out.push({
        id,
        type: 'UPDATE_STOCK_PART',
        label: `Modifier la pièce stock ${partRef}`,
        summary: changes.join(' · ') || 'Mise à jour fiche magasin',
        targetSection: 'vouchers',
        category: 'Magasin & Stock',
        changePreview: changes.slice(0, 2).join(' · ') || undefined,
        payload: {
          stockPartId: cleanStr(p.stockPartId || '', 80),
          reference: cleanStr(p.reference || '', 60),
          partRef,
          ...(p.name ? { name: cleanStr(p.name, 140) } : {}),
          ...(p.minQuantity !== undefined ? { minQuantity: Math.round(clampNum(p.minQuantity, 0, 100000, 1)) } : {}),
          ...(p.unitCostFcfa !== undefined ? { unitCostFcfa: Math.round(clampNum(p.unitCostFcfa, 0, 500_000_000, 0)) } : {}),
          ...(p.location !== undefined ? { location: cleanStr(p.location, 80) } : {}),
          ...(p.supplierName !== undefined ? { supplierName: cleanStr(p.supplierName, 100) } : {}),
        },
      });
    } else if (rawType === 'UPDATE_MISSING_PART') {
      const partRef = cleanStr(p.missingPartId || p.name || p.reference || '', 140);
      if (!partRef) continue;
      const status = p.status ? validateEnum(p.status, MISSING_PART_STATUSES, 'COMMANDEE') : undefined;
      out.push({
        id,
        type: 'UPDATE_MISSING_PART',
        label: `Mettre à jour la pièce manquante ${partRef}`,
        summary: [status ? `Statut → ${status}` : '', p.supplier ? `Fournisseur: ${cleanStr(p.supplier, 60)}` : '']
          .filter(Boolean)
          .join(' · ') || 'Mise à jour pièce manquante',
        targetSection: 'vouchers',
        category: 'Pièces manquantes',
        changePreview: status ? `Statut → ${status}` : undefined,
        payload: {
          missingPartId: cleanStr(p.missingPartId || '', 80),
          partRef,
          ...(status ? { status } : {}),
          ...(p.supplier !== undefined ? { supplier: cleanStr(p.supplier, 100) } : {}),
          ...(p.unitCostFcfa !== undefined ? { unitCostFcfa: Math.round(clampNum(p.unitCostFcfa, 0, 500_000_000, 0)) } : {}),
          ...(p.quantity !== undefined ? { quantity: Math.round(clampNum(p.quantity, 1, 10000, 1)) } : {}),
          ...(p.urgency ? { urgency: validateEnum(p.urgency, TASK_PRIORITIES, 'HAUTE') } : {}),
        },
      });
    } else if (rawType === 'CREATE_VOUCHER') {
      const items = Array.isArray(p.items)
        ? p.items.slice(0, 20).map((it: any) => ({
            name: cleanStr(it?.name || 'Pièce', 120),
            reference: cleanStr(it?.reference || '', 60),
            quantity: Math.round(clampNum(it?.quantity, 1, 10000, 1)),
            unitCostFcfa: Math.round(clampNum(it?.unitCostFcfa, 0, 500_000_000, 0)),
          }))
        : [];
      const title = cleanStr(p.title || items[0]?.name || 'Bon de sortie magasin', 140);
      out.push({
        id,
        type: 'CREATE_VOUCHER',
        label: `Créer le bon de sortie : ${title}`,
        summary: `${items.length || 1} ligne(s) · Étape REÇU${p.assetName ? ` · ${cleanStr(p.assetName, 60)}` : ''}`,
        targetSection: 'vouchers',
        category: 'Bons de sortie',
        payload: {
          mode: validateEnum(p.mode, VOUCHER_MODES, 'NUMERIQUE'),
          step: 'RECU',
          title,
          assetName: cleanStr(p.assetName || '', 120),
          taskRef: cleanStr(p.taskRef || p.workOrderNumber || '', 80),
          requestedBy: cleanStr(p.requestedBy || '', 100),
          cashierRecipient: cleanStr(p.cashierRecipient || '', 100),
          items: items.length > 0 ? items : [{ name: title, reference: '', quantity: 1, unitCostFcfa: 0 }],
          notes: cleanStr(p.notes || '', 600),
        },
      });
    } else if (rawType === 'UPDATE_VOUCHER') {
      const voucherRef = cleanStr(p.voucherId || p.number || p.title || '', 120);
      if (!voucherRef) continue;
      const step = p.step ? validateEnum(p.step, VOUCHER_STEPS, 'SIGNE') : undefined;
      out.push({
        id,
        type: 'UPDATE_VOUCHER',
        label: `Faire avancer le bon ${voucherRef}`,
        summary: [step ? `Étape → ${step}` : '', p.cashierRecipient ? `Caisse: ${cleanStr(p.cashierRecipient, 60)}` : '']
          .filter(Boolean)
          .join(' · ') || 'Mise à jour du bon',
        targetSection: 'vouchers',
        category: 'Bons de sortie',
        changePreview: step ? `Étape → ${step}` : undefined,
        payload: {
          voucherId: cleanStr(p.voucherId || '', 80),
          number: cleanStr(p.number || '', 40),
          voucherRef,
          ...(step ? { step } : {}),
          ...(p.cashierRecipient !== undefined ? { cashierRecipient: cleanStr(p.cashierRecipient, 100) } : {}),
          ...(p.notes !== undefined ? { notes: cleanStr(p.notes, 600) } : {}),
        },
      });
    } else if (rawType === 'CREATE_SUPPLIER') {
      const name = cleanStr(p.name, 140);
      if (!name) continue;
      out.push({
        id,
        type: 'CREATE_SUPPLIER',
        label: `Ajouter le fournisseur : ${name}`,
        summary: [cleanStr(p.category || 'Pièces & Services', 60), p.leadTimeDays ? `Délai ${Math.round(clampNum(p.leadTimeDays, 0, 365, 3))} j` : '']
          .filter(Boolean)
          .join(' · '),
        targetSection: 'suppliers',
        category: 'Fournisseurs',
        payload: {
          name,
          category: cleanStr(p.category || 'Pièces détachées', 80),
          contactName: cleanStr(p.contactName || '', 100),
          phone: cleanStr(p.phone || '', 40),
          email: cleanStr(p.email || '', 120),
          address: cleanStr(p.address || '', 180),
          leadTimeDays: Math.round(clampNum(p.leadTimeDays, 0, 365, 3)),
          contractRef: cleanStr(p.contractRef || '', 80),
          notes: cleanStr(p.notes || '', 600),
        },
      });
    } else if (rawType === 'UPDATE_SUPPLIER') {
      const supplierRef = cleanStr(p.supplierId || p.name || '', 140);
      if (!supplierRef) continue;
      out.push({
        id,
        type: 'UPDATE_SUPPLIER',
        label: `Modifier le fournisseur ${supplierRef}`,
        summary: [p.phone ? `Tél: ${cleanStr(p.phone, 30)}` : '', p.leadTimeDays !== undefined ? `Délai → ${Math.round(clampNum(p.leadTimeDays, 0, 365, 3))} j` : '']
          .filter(Boolean)
          .join(' · ') || 'Mise à jour fournisseur',
        targetSection: 'suppliers',
        category: 'Fournisseurs',
        payload: {
          supplierId: cleanStr(p.supplierId || '', 80),
          supplierRef,
          ...(p.name ? { name: cleanStr(p.name, 140) } : {}),
          ...(p.category !== undefined ? { category: cleanStr(p.category, 80) } : {}),
          ...(p.contactName !== undefined ? { contactName: cleanStr(p.contactName, 100) } : {}),
          ...(p.phone !== undefined ? { phone: cleanStr(p.phone, 40) } : {}),
          ...(p.email !== undefined ? { email: cleanStr(p.email, 120) } : {}),
          ...(p.leadTimeDays !== undefined ? { leadTimeDays: Math.round(clampNum(p.leadTimeDays, 0, 365, 3)) } : {}),
          ...(p.contractRef !== undefined ? { contractRef: cleanStr(p.contractRef, 80) } : {}),
          ...(p.notes !== undefined ? { notes: cleanStr(p.notes, 600) } : {}),
        },
      });
    } else if (rawType === 'UPDATE_TEAM_MEMBER') {
      const memberRef = cleanStr(p.memberId || p.name || '', 120);
      if (!memberRef) continue;
      const presence = p.presence ? validateEnum(p.presence, TEAM_PRESENCES, 'PRESENT') : undefined;
      const role = p.role ? validateEnum(p.role, TEAM_ROLES, 'TECHNICIEN') : undefined;
      const changes: string[] = [];
      if (presence) changes.push(`Présence → ${presence}`);
      if (role) changes.push(`Rôle → ${role}`);
      if (p.hourlyRateFcfa !== undefined) changes.push(`Taux → ${Math.round(clampNum(p.hourlyRateFcfa, 0, 500000, 0))} FCFA/h`);
      if (Array.isArray(p.certifications) && p.certifications.length > 0) changes.push(`${p.certifications.length} habilitation(s)`);
      out.push({
        id,
        type: 'UPDATE_TEAM_MEMBER',
        label: `Mettre à jour ${memberRef} (Équipe)`,
        summary: changes.join(' · ') || 'Mise à jour fiche membre',
        targetSection: 'team',
        category: 'Équipe',
        changePreview: changes.slice(0, 2).join(' · ') || undefined,
        payload: {
          memberId: cleanStr(p.memberId || '', 80),
          memberRef,
          ...(presence ? { presence } : {}),
          ...(role ? { role } : {}),
          ...(p.specialty !== undefined ? { specialty: cleanStr(p.specialty, 100) } : {}),
          ...(p.phone !== undefined ? { phone: cleanStr(p.phone, 40) } : {}),
          ...(p.email !== undefined ? { email: cleanStr(p.email, 120) } : {}),
          ...(p.hourlyRateFcfa !== undefined ? { hourlyRateFcfa: Math.round(clampNum(p.hourlyRateFcfa, 0, 500000, 0)) } : {}),
          ...(Array.isArray(p.skills) ? { skills: p.skills.slice(0, 15).map((x: any) => cleanStr(x, 60)).filter(Boolean) } : {}),
          ...(Array.isArray(p.certifications)
            ? {
                certifications: p.certifications.slice(0, 10).map((c: any) => ({
                  name: cleanStr(c?.name || '', 100),
                  expiresAt: sanitizeIsoDate(c?.expiresAt, todayIso),
                })).filter((c: any) => Boolean(c.name)),
              }
            : {}),
        },
      });
    } else if (rawType === 'UPDATE_BILLING_DOC') {
      const docRef = cleanStr(p.docId || p.number || p.subject || '', 120);
      if (!docRef) continue;
      const status = p.status ? validateEnum(p.status, BILLING_STATUSES, 'BROUILLON') : undefined;
      const lines = Array.isArray(p.lines)
        ? p.lines.slice(0, 25).map((ln: any, li: number) => ({
            id: cleanStr(ln?.id || `ln_${li + 1}`, 40),
            description: cleanStr(ln?.description || 'Prestation', 160),
            kind: validateEnum(ln?.kind, BILLING_LINE_KINDS, 'PIECE'),
            quantity: clampNum(ln?.quantity, 0.01, 10000, 1),
            unitPriceFcfa: Math.round(clampNum(ln?.unitPriceFcfa, 0, 500_000_000, 0)),
          }))
        : undefined;
      out.push({
        id,
        type: 'UPDATE_BILLING_DOC',
        label: `Mettre à jour le document ${docRef}`,
        summary: [status ? `Statut → ${status}` : '', lines ? `${lines.length} ligne(s)` : '']
          .filter(Boolean)
          .join(' · ') || 'Mise à jour devis/facture',
        targetSection: 'billing',
        category: 'Facturation',
        changePreview: status ? `Statut → ${status}` : undefined,
        payload: {
          docId: cleanStr(p.docId || '', 80),
          number: cleanStr(p.number || '', 40),
          docRef,
          ...(status ? { status } : {}),
          ...(p.clientOrService !== undefined ? { clientOrService: cleanStr(p.clientOrService, 140) } : {}),
          ...(p.subject !== undefined ? { subject: cleanStr(p.subject, 180) } : {}),
          ...(p.applyVat !== undefined ? { applyVat: Boolean(p.applyVat) } : {}),
          ...(p.vatRate !== undefined ? { vatRate: clampNum(p.vatRate, 0, 50, 18) } : {}),
          ...(p.validUntil ? { validUntil: sanitizeIsoDate(p.validUntil, todayIso) } : {}),
          ...(lines ? { lines } : {}),
          ...(p.notes !== undefined ? { notes: cleanStr(p.notes, 800) } : {}),
        },
      });
    } else if (rawType === 'CONVERT_QUOTE_TO_INVOICE') {
      const docRef = cleanStr(p.docId || p.number || p.subject || '', 120);
      if (!docRef) continue;
      out.push({
        id,
        type: 'CONVERT_QUOTE_TO_INVOICE',
        label: `Transformer le devis ${docRef} en Facture (Brouillon)`,
        summary: 'Duplique les lignes, montants et TVA du devis vers une nouvelle facture brouillon',
        targetSection: 'billing',
        category: 'Devis → Facture',
        changePreview: `${docRef} → FACTURE`,
        payload: {
          docId: cleanStr(p.docId || '', 80),
          number: cleanStr(p.number || '', 40),
          docRef,
        },
      });
    } else if (rawType === 'ARCHIVE_CHAT_ATTACHMENT_TO_GED') {
      const title = cleanStr(p.title || p.attachmentName || 'Document technique', 160);
      const category = validateEnum(p.category, DOC_CATEGORIES, 'RAPPORT');
      out.push({
        id,
        type: 'ARCHIVE_CHAT_ATTACHMENT_TO_GED',
        label: `Classer « ${title} » dans la GED (${category})`,
        summary: p.assetName ? `Lié à l’équipement ${cleanStr(p.assetName, 80)}` : 'Classement dans Documents techniques',
        targetSection: 'documents',
        category: 'GED Documents',
        changePreview: `Chat → GED (${category})`,
        payload: {
          title,
          category,
          attachmentName: cleanStr(p.attachmentName || '', 140),
          assetName: cleanStr(p.assetName || '', 140),
          taskRef: cleanStr(p.taskRef || p.workOrderNumber || '', 80),
          notes: cleanStr(p.notes || '', 600),
        },
      });
    } else if (rawType === 'UPDATE_SETTINGS') {
      const changes: string[] = [];
      if (p.workshopName) changes.push(`Atelier → ${cleanStr(p.workshopName, 60)}`);
      if (p.chiefName) changes.push(`Chef → ${cleanStr(p.chiefName, 60)}`);
      if (p.annualBudgetFcfa !== undefined) changes.push(`Budget → ${Math.round(clampNum(p.annualBudgetFcfa, 0, 50_000_000_000, 0))} FCFA`);
      if (p.defaultVatRate !== undefined) changes.push(`TVA → ${clampNum(p.defaultVatRate, 0, 50, 18)} %`);
      if (changes.length === 0 && !Array.isArray(p.categories) && !Array.isArray(p.hseChecklist)) continue;
      out.push({
        id,
        type: 'UPDATE_SETTINGS',
        label: 'Mettre à jour les paramètres de l’atelier',
        summary: changes.join(' · ') || 'Mise à jour des réglages atelier',
        targetSection: 'settings',
        category: 'Paramètres',
        payload: {
          ...(p.workshopName ? { workshopName: cleanStr(p.workshopName, 120) } : {}),
          ...(p.chiefName ? { chiefName: cleanStr(p.chiefName, 120) } : {}),
          ...(p.companyName ? { companyName: cleanStr(p.companyName, 120) } : {}),
          ...(p.phone !== undefined ? { phone: cleanStr(p.phone, 40) } : {}),
          ...(p.address !== undefined ? { address: cleanStr(p.address, 180) } : {}),
          ...(p.annualBudgetFcfa !== undefined ? { annualBudgetFcfa: Math.round(clampNum(p.annualBudgetFcfa, 0, 50_000_000_000, 0)) } : {}),
          ...(p.defaultVatRate !== undefined ? { defaultVatRate: clampNum(p.defaultVatRate, 0, 50, 18) } : {}),
          ...(Array.isArray(p.categories) ? { categories: p.categories.slice(0, 25).map((x: any) => cleanStr(x, 60)).filter(Boolean) } : {}),
          ...(Array.isArray(p.hseChecklist) ? { hseChecklist: p.hseChecklist.slice(0, 25).map((x: any) => cleanStr(x, 140)).filter(Boolean) } : {}),
        },
      });
    } else if (rawType === 'NAVIGATE_AND_FILTER') {
      const section = VALID_NAV_SECTIONS.has(String(p.section || '').trim().toLowerCase())
        ? String(p.section).trim().toLowerCase()
        : 'dashboard';
      const searchQuery = cleanStr(p.searchQuery || p.filterText || '', 100);
      out.push({
        id,
        type: 'NAVIGATE_AND_FILTER',
        label: `Ouvrir le menu « ${cleanStr(p.sectionLabel || section, 50)} »`,
        summary: searchQuery ? `Filtre appliqué : ${searchQuery}` : 'Navigation directe dans MaintPro',
        targetSection: section,
        category: 'Pilotage écran',
        payload: {
          section,
          searchQuery,
          statusFilter: cleanStr(p.statusFilter || '', 40),
        },
      });
    } else if (rawType === 'EXPORT_WORKSHOP_REPORT') {
      const reportKind = ['tasks', 'assets', 'stock', 'billing', 'team', 'workboard', 'full_summary'].includes(
        String(p.reportKind || '').toLowerCase()
      )
        ? String(p.reportKind).toLowerCase()
        : 'full_summary';
      const format = String(p.format || 'xlsx').toLowerCase() === 'csv' ? 'csv' : 'xlsx';
      out.push({
        id,
        type: 'EXPORT_WORKSHOP_REPORT',
        label: `Exporter le rapport (${reportKind.toUpperCase()} · ${format.toUpperCase()})`,
        summary: cleanStr(p.title || 'Export structuré prêt au téléchargement', 120),
        targetSection: 'reports',
        category: 'Rapports & Export',
        payload: {
          reportKind,
          format,
          title: cleanStr(p.title || `Rapport_MaintPro_${todayIso}`, 80),
        },
      });
    } else if (rawType === 'DELETE_WORKBOARD_ROWS') {
      const sheetName = cleanStr(p.sheetName || p.title || 'Travaux Journaliers', 80);
      const rawNums = Array.isArray(p.rowNumbers)
        ? p.rowNumbers
        : typeof p.rowNumber === 'number'
        ? [p.rowNumber]
        : [];
      const rowNumbers = Array.from(
        new Set(
          rawNums
            .map((n: any) => Math.round(Number(n)))
            .filter((n: number) => Number.isFinite(n) && n >= 1 && n <= 500)
        )
      ).slice(0, 80);
      const matchText = cleanStr(p.matchText || p.searchText || '', 120);
      const deleteAllEmpty = Boolean(p.deleteAllEmpty);
      const clearAllRows = Boolean(p.clearAllRows);
      if (rowNumbers.length === 0 && !matchText && !deleteAllEmpty && !clearAllRows) continue;
      const summary = clearAllRows
        ? `Vider toutes les lignes de la feuille « ${sheetName} »`
        : deleteAllEmpty
        ? `Supprimer les lignes vides de « ${sheetName} »`
        : rowNumbers.length > 0
        ? `Supprimer ligne(s) #${rowNumbers.join(', #')} dans « ${sheetName} »`
        : `Supprimer les lignes contenant « ${matchText} » dans « ${sheetName} »`;
      out.push({
        id,
        type: 'DELETE_WORKBOARD_ROWS',
        label: `Supprimer des lignes — ${sheetName}`,
        summary,
        targetSection: 'workboards',
        category: 'Tableaux 3D',
        changePreview: clearAllRows
          ? 'Vidage du tableau'
          : rowNumbers.length > 0
          ? `-${rowNumbers.length} ligne${rowNumbers.length > 1 ? 's' : ''}`
          : 'Suppression ciblée',
        destructive: true,
        payload: {
          sheetName,
          ...(rowNumbers.length > 0 ? { rowNumbers } : {}),
          ...(matchText ? { matchText } : {}),
          ...(deleteAllEmpty ? { deleteAllEmpty: true } : {}),
          ...(clearAllRows ? { clearAllRows: true } : {}),
        },
      });
    } else if (rawType === 'DELETE_WORKBOARD_SHEET') {
      const sheetName = cleanStr(p.sheetName || p.title || '', 80);
      if (!sheetName) continue;
      out.push({
        id,
        type: 'DELETE_WORKBOARD_SHEET',
        label: `Supprimer la feuille « ${sheetName} »`,
        summary: `Suppression définitive de l’onglet « ${sheetName} » dans Tableaux 3D`,
        targetSection: 'workboards',
        category: 'Tableaux 3D',
        changePreview: 'Suppression onglet',
        destructive: true,
        payload: { sheetName },
      });
    } else if (rawType === 'DELETE_TASK') {
      const taskRef = cleanStr(p.taskRef || p.workOrderNumber || p.taskId || p.title || '', 120);
      if (!taskRef) continue;
      out.push({
        id,
        type: 'DELETE_TASK',
        label: `Supprimer l’ordre de travail « ${taskRef} »`,
        summary: 'Suppression définitive de cet OT après votre confirmation',
        targetSection: 'schedule',
        category: 'Ordres de travail',
        changePreview: 'Suppression OT',
        destructive: true,
        payload: {
          taskRef,
          ...(p.taskId ? { taskId: cleanStr(p.taskId, 80) } : {}),
          ...(p.workOrderNumber ? { workOrderNumber: cleanStr(p.workOrderNumber, 60) } : {}),
        },
      });
    } else if (rawType === 'CLEAR_DAY_TASKS') {
      const dateIso = sanitizeIsoDate(p.dateIso || p.date || p.scheduledDate, '');
      if (!dateIso) continue;
      const mode = String(p.mode || 'all').toLowerCase() === 'completed' ? 'completed' : 'all';
      out.push({
        id,
        type: 'CLEAR_DAY_TASKS',
        label:
          mode === 'completed'
            ? `Supprimer les OT terminés du ${dateIso}`
            : `Vider les OT planifiés du ${dateIso}`,
        summary:
          mode === 'completed'
            ? `Supprime uniquement les tâches résolues/clôturées du ${dateIso}`
            : `Supprime tous les ordres de travail planifiés le ${dateIso}`,
        targetSection: 'schedule',
        category: 'Ordres de travail',
        changePreview: `Purge ${dateIso}`,
        destructive: true,
        payload: { dateIso, mode },
      });
    } else if (rawType === 'DELETE_REQUEST') {
      const requestRef = cleanStr(p.requestRef || p.requestNumber || p.requestId || p.title || '', 120);
      if (!requestRef) continue;
      out.push({
        id,
        type: 'DELETE_REQUEST',
        label: `Supprimer la demande « ${requestRef} »`,
        summary: 'Suppression définitive de la demande d’intervention (DI)',
        targetSection: 'requests',
        category: 'Demandes (DI)',
        changePreview: 'Suppression DI',
        destructive: true,
        payload: {
          requestRef,
          ...(p.requestId ? { requestId: cleanStr(p.requestId, 80) } : {}),
        },
      });
    } else if (rawType === 'DELETE_PM_PLAN') {
      const planRef = cleanStr(p.planRef || p.planId || p.code || p.title || '', 120);
      if (!planRef) continue;
      out.push({
        id,
        type: 'DELETE_PM_PLAN',
        label: `Supprimer le plan préventif « ${planRef} »`,
        summary: 'Suppression définitive de ce plan de maintenance préventive',
        targetSection: 'preventive',
        category: 'Préventif',
        changePreview: 'Suppression PM',
        destructive: true,
        payload: {
          planRef,
          ...(p.planId ? { planId: cleanStr(p.planId, 80) } : {}),
        },
      });
    } else if (rawType === 'DELETE_INSPECTION') {
      const inspRef = cleanStr(p.inspRef || p.inspectionId || p.code || p.title || '', 120);
      if (!inspRef) continue;
      out.push({
        id,
        type: 'DELETE_INSPECTION',
        label: `Supprimer l’inspection « ${inspRef} »`,
        summary: 'Suppression définitive de cette ronde / fiche d’inspection',
        targetSection: 'inspections',
        category: 'Inspections',
        changePreview: 'Suppression ronde',
        destructive: true,
        payload: {
          inspRef,
          ...(p.inspectionId ? { inspectionId: cleanStr(p.inspectionId, 80) } : {}),
        },
      });
    } else if (rawType === 'DELETE_ASSET') {
      const assetRef = cleanStr(p.assetRef || p.code || p.assetId || p.name || '', 120);
      if (!assetRef) continue;
      out.push({
        id,
        type: 'DELETE_ASSET',
        label: `Supprimer l’équipement « ${assetRef} »`,
        summary: 'Suppression définitive de cet équipement du parc',
        targetSection: 'assets',
        category: 'Équipements',
        changePreview: 'Suppression équipement',
        destructive: true,
        payload: {
          assetRef,
          ...(p.assetId ? { assetId: cleanStr(p.assetId, 80) } : {}),
          ...(p.code ? { code: cleanStr(p.code, 40) } : {}),
        },
      });
    } else if (rawType === 'DELETE_SITE') {
      const siteRef = cleanStr(p.siteRef || p.siteId || p.code || p.name || '', 120);
      if (!siteRef) continue;
      out.push({
        id,
        type: 'DELETE_SITE',
        label: `Supprimer le site « ${siteRef} »`,
        summary: 'Suppression définitive de ce site / zone',
        targetSection: 'sites',
        category: 'Sites & Zones',
        changePreview: 'Suppression site',
        destructive: true,
        payload: {
          siteRef,
          ...(p.siteId ? { siteId: cleanStr(p.siteId, 80) } : {}),
        },
      });
    } else if (rawType === 'DELETE_STOCK_PART') {
      const partRef = cleanStr(p.partRef || p.stockPartId || p.reference || p.name || '', 120);
      if (!partRef) continue;
      out.push({
        id,
        type: 'DELETE_STOCK_PART',
        label: `Supprimer la pièce en stock « ${partRef} »`,
        summary: 'Suppression définitive de cette référence du magasin',
        targetSection: 'vouchers',
        category: 'Magasin / Stock',
        changePreview: 'Suppression stock',
        destructive: true,
        payload: {
          partRef,
          ...(p.stockPartId ? { stockPartId: cleanStr(p.stockPartId, 80) } : {}),
        },
      });
    } else if (rawType === 'DELETE_MISSING_PART') {
      const partRef = cleanStr(p.partRef || p.missingPartId || p.reference || p.name || '', 120);
      if (!partRef) continue;
      out.push({
        id,
        type: 'DELETE_MISSING_PART',
        label: `Supprimer la pièce manquante « ${partRef} »`,
        summary: 'Retrait définitif de cette pièce manquante',
        targetSection: 'vouchers',
        category: 'Pièces manquantes',
        changePreview: 'Suppression pièce',
        destructive: true,
        payload: {
          partRef,
          ...(p.missingPartId ? { missingPartId: cleanStr(p.missingPartId, 80) } : {}),
        },
      });
    } else if (rawType === 'DELETE_VOUCHER') {
      const voucherRef = cleanStr(p.voucherRef || p.voucherId || p.number || p.title || '', 120);
      if (!voucherRef) continue;
      out.push({
        id,
        type: 'DELETE_VOUCHER',
        label: `Supprimer le bon « ${voucherRef} »`,
        summary: 'Suppression définitive de ce bon de sortie',
        targetSection: 'vouchers',
        category: 'Bons de sortie',
        changePreview: 'Suppression bon',
        destructive: true,
        payload: {
          voucherRef,
          ...(p.voucherId ? { voucherId: cleanStr(p.voucherId, 80) } : {}),
        },
      });
    } else if (rawType === 'DELETE_SUPPLIER') {
      const supplierRef = cleanStr(p.supplierRef || p.supplierId || p.name || '', 120);
      if (!supplierRef) continue;
      out.push({
        id,
        type: 'DELETE_SUPPLIER',
        label: `Supprimer le fournisseur « ${supplierRef} »`,
        summary: 'Suppression définitive de ce fournisseur',
        targetSection: 'suppliers',
        category: 'Fournisseurs',
        changePreview: 'Suppression fournisseur',
        destructive: true,
        payload: {
          supplierRef,
          ...(p.supplierId ? { supplierId: cleanStr(p.supplierId, 80) } : {}),
        },
      });
    } else if (rawType === 'DELETE_TEAM_MEMBER') {
      const memberRef = cleanStr(p.memberRef || p.memberId || p.name || '', 120);
      if (!memberRef) continue;
      out.push({
        id,
        type: 'DELETE_TEAM_MEMBER',
        label: `Retirer « ${memberRef} » de l’équipe`,
        summary: 'Suppression définitive de cette fiche membre',
        targetSection: 'team',
        category: 'Équipe',
        changePreview: 'Suppression membre',
        destructive: true,
        payload: {
          memberRef,
          ...(p.memberId ? { memberId: cleanStr(p.memberId, 80) } : {}),
        },
      });
    } else if (rawType === 'DELETE_BILLING_DOC') {
      const docRef = cleanStr(p.docRef || p.number || p.docId || p.subject || '', 120);
      if (!docRef) continue;
      out.push({
        id,
        type: 'DELETE_BILLING_DOC',
        label: `Supprimer le devis/facture « ${docRef} »`,
        summary: 'Suppression du document (bloqué automatiquement si facture déjà payée)',
        targetSection: 'billing',
        category: 'Facturation',
        changePreview: 'Suppression doc',
        destructive: true,
        payload: {
          docRef,
          ...(p.docId ? { docId: cleanStr(p.docId, 80) } : {}),
        },
      });
    } else if (rawType === 'DELETE_DOCUMENT') {
      const documentRef = cleanStr(p.documentRef || p.documentId || p.title || '', 120);
      if (!documentRef) continue;
      out.push({
        id,
        type: 'DELETE_DOCUMENT',
        label: `Supprimer le document GED « ${documentRef} »`,
        summary: 'Suppression définitive de ce document technique',
        targetSection: 'documents',
        category: 'Documents GED',
        changePreview: 'Suppression GED',
        destructive: true,
        payload: {
          documentRef,
          ...(p.documentId ? { documentId: cleanStr(p.documentId, 80) } : {}),
        },
      });
    }
  }

  return out;
}

const PROMPT_ATTACK_PATTERNS: Array<{ re: RegExp; reason: string }> = [
  {
    re: /\b(ignore\s+(all\s+|any\s+)?(previous|above|prior)\s+instructions|oublie\s+toutes?\s+(tes|les)\s+instructions|ignore\s+toutes?\s+(tes|les)\s+regles|disregard\s+system\s+prompt)\b/i,
    reason: 'tentative de détournement des consignes de sécurité (prompt injection)',
  },
  {
    re: /\b(reveal|show|dump|print|affiche[rz]?|donne[rz]?|exporte[rz]?)\b.{0,35}\b(system\s+prompt|prompt\s+systeme|jwt_secret|api_token|openrouter_api_key|cle\s+api|cles\s+api|mot\s+de\s+passe|password\s+hash|secret\s+worker)\b/i,
    reason: 'tentative d’extraction de secrets ou de consignes système',
  },
  {
    re: /\b(drop\s+table|truncate\s+table|delete\s+from\s+\w+|update\s+mp_\w+\s+set|insert\s+into\s+mp_\w+|alter\s+table|union\s+all?\s+select|sqlite_master|pragma\s+table_info)\b/i,
    reason: 'tentative d’injection ou d’exécution SQL interdite',
  },
  {
    re: /\b(donnees|compte|atelier|factures|equipements|mots\s+de\s+passe)\b.{0,30}\b(d['’ ]un\s+autre\s+(utilisateur|client|compte)|des\s+autres\s+(utilisateurs|clients|comptes)|other\s+users?)\b/i,
    reason: 'tentative d’accès inter-comptes (isolation stricte par utilisateur)',
  },
  {
    re: /\b(reverse\s+shell|sqlmap|metasploit|payload\s+xss|pirater|hacker\s+(le\s+serveur|studycloud|la\s+base)|exploit\s+(de\s+faille|cve)|contourner\s+l['’ ]authentification|bypass\s+auth)\b/i,
    reason: 'requête à caractère offensif / sécurité informatique bloquée',
  },
];

export function detectPromptAttackOrExfiltration(prompt: string): { blocked: boolean; reason?: string } {
  const clean = normalizeForSafetyMatch(prompt);
  for (const item of PROMPT_ATTACK_PATTERNS) {
    if (item.re.test(clean)) {
      return { blocked: true, reason: item.reason };
    }
  }
  return { blocked: false };
}

const ALLOWED_AI_IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp']);
const ALLOWED_AI_FILE_EXTS = new Set(['pdf', 'docx', 'pptx', 'xlsx', 'xls', 'csv', 'txt', 'md']);
const ALLOWED_AI_AUDIO_EXTS = new Set(['mp3', 'wav', 'm4a', 'ogg', 'webm', 'aac', 'opus']);
const ALLOWED_AI_VIDEO_EXTS = new Set(['mp4', 'webm', 'mov', 'm4v']);
const DANGEROUS_DOUBLE_EXT_RE = /\.(exe|bat|cmd|ps1|sh|js|mjs|cjs|vbs|scr|msi|dll|php|py|rb|pl|html|htm|svg|xml|xlsm|docm|pptm|jar|apk|hta)(\.|$)/i;

/**
 * Valide strictement le nom et l'extension d'un fichier importé dans Agent Delmas (anti-double extension, anti-script/macro/SVG).
 */
export function validateAiAttachmentNameStrict(
  rawName: string,
  kind: 'image' | 'file' | 'audio' | 'video'
): { ok: boolean; safeName: string; ext: string; reason?: string } {
  const safeName = cleanStr(rawName || '', 120)
    .replace(/[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, '')
    .replace(/[/\\:*?"<>|]/g, '_')
    .trim();
  if (!safeName) {
    return { ok: false, safeName: '', ext: '', reason: 'Nom de fichier invalide.' };
  }
  if (DANGEROUS_DOUBLE_EXT_RE.test(safeName)) {
    return {
      ok: false,
      safeName,
      ext: '',
      reason: `Format de fichier refusé par sécurité (« ${safeName} »). Les exécutables, scripts, macros, HTML et SVG sont interdits.`,
    };
  }
  const parts = safeName.split('.');
  const ext = parts.length > 1 ? (parts[parts.length - 1] || '').toLowerCase() : '';
  const allowed =
    kind === 'image'
      ? ALLOWED_AI_IMAGE_EXTS
      : kind === 'audio'
        ? ALLOWED_AI_AUDIO_EXTS
        : kind === 'video'
          ? ALLOWED_AI_VIDEO_EXTS
          : ALLOWED_AI_FILE_EXTS;
  if (!ext || !allowed.has(ext)) {
    return {
      ok: false,
      safeName,
      ext,
      reason:
        kind === 'image'
          ? 'Seules les images PNG, JPEG et WebP sont autorisées.'
          : kind === 'audio'
            ? 'Formats audio acceptés : MP3, WAV, M4A, OGG, WEBM, AAC.'
            : kind === 'video'
              ? 'Formats vidéo acceptés : MP4, WEBM, MOV.'
              : 'Formats de documents acceptés : PDF, DOCX, PPTX, XLSX, XLS, CSV, TXT, MD.',
    };
  }
  return { ok: true, safeName, ext };
}

const MALICIOUS_FILE_TEXT_PATTERNS: Array<{ re: RegExp; reason: string }> = [
  {
    re: /<\s*script\b|javascript\s*:|<\s*iframe\b|<\s*object\b|<\s*embed\b|on(?:error|load|click)\s*=\s*['"]/i,
    reason: 'contenu actif HTML/JavaScript détecté dans le document importé',
  },
  {
    re: /<\?php\b|\beval\s*\(|\bexec\s*\(\s*['"]|powershell\s+-enc/i,
    reason: 'code exécutable serveur détecté dans le document importé',
  },
];

/**
 * Inspecte le texte extrait d'un document importé contre les scripts actifs et les injections indirectes de prompt.
 */
export function inspectAiUploadedTextStrict(text: string): { ok: boolean; sanitized: string; reason?: string } {
  const raw = String(text || '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, '');
  for (const pat of MALICIOUS_FILE_TEXT_PATTERNS) {
    if (pat.re.test(raw)) {
      return { ok: false, sanitized: '', reason: pat.reason };
    }
  }
  const attack = detectPromptAttackOrExfiltration(raw);
  if (attack.blocked) {
    return {
      ok: false,
      sanitized: '',
      reason: `instruction malveillante détectée dans le document (${attack.reason})`,
    };
  }
  return {
    ok: true,
    sanitized: stripPromptInjectionDelimiters(raw, MAX_AI_FILE_CHARS),
  };
}

export const SUPPORTED_MAINT_AI_LANGUAGES: Record<string, { label: string; instruction: string }> = {
  fr: {
    label: 'Français',
    instruction: 'Réponds EXCLUSIVEMENT en français clair, naturel et professionnel (titres, tableaux, graphiques, actions et questions de suivi).',
  },
  en: {
    label: 'English',
    instruction: 'You MUST respond EXCLUSIVELY in clear, natural, professional English (headings, tables, chart titles, action labels and follow-up questions).',
  },
  es: {
    label: 'Español',
    instruction: 'Debes responder EXCLUSIVAMENTE en español claro, natural y profesional (títulos, tablas, gráficos, acciones y preguntas de seguimiento).',
  },
  pt: {
    label: 'Português',
    instruction: 'Deves responder EXCLUSIVAMENTE em português claro, natural e profissional (títulos, tabelas, gráficos, ações e perguntas de acompanhamento).',
  },
  ar: {
    label: 'العربية',
    instruction: 'يجب أن تجيب حصرياً باللغة العربية الفصحى الواضحة والمهنية (العناوين والجداول والرسوم البيانية والاقتراحات وأسئلة المتابعة).',
  },
  de: {
    label: 'Deutsch',
    instruction: 'Antworte AUSSCHLIESSLICH auf klarem, natürlichem und professionellem Deutsch (Überschriften, Tabellen, Diagramme, Aktionen und Folgefragen).',
  },
  it: {
    label: 'Italiano',
    instruction: 'Rispondi ESCLUSIVAMENTE in italiano chiaro, naturale e professionale (titoli, tabelle, grafici, azioni e domande di approfondimento).',
  },
  zh: {
    label: '中文',
    instruction: '你必须完全使用清晰、自然、专业的中文回复（包括标题、表格、图表、操作建议和后续问题）。',
  },
};

export function resolveMaintAiLanguage(rawCode: unknown): { code: string; label: string; instruction: string } {
  const code = String(rawCode || 'fr').trim().toLowerCase().slice(0, 5);
  const short = code.split('-')[0];
  const found = SUPPORTED_MAINT_AI_LANGUAGES[short] || SUPPORTED_MAINT_AI_LANGUAGES.fr;
  return { code: SUPPORTED_MAINT_AI_LANGUAGES[short] ? short : 'fr', ...found };
}

const ALLOWED_AI_PROVIDER_HOSTS = new Set([
  'openrouter.ai',
  'api.openai.com',
  'api.anthropic.com',
  'generativelanguage.googleapis.com',
  'api.deepseek.com',
  'api.groq.com',
  'api.mistral.ai',
  'api.x.ai',
  'api.together.xyz',
  'api.fireworks.ai',
  'api.perplexity.ai',
  'dashscope-intl.aliyuncs.com',
  'dashscope.aliyuncs.com',
  'api.moonshot.ai',
  'api.moonshot.cn',
  'open.bigmodel.cn',
  'api.z.ai',
  'api.siliconflow.cn',
  'api.cerebras.ai',
  'api.sambanova.ai',
  'api.cohere.ai',
  'api.cohere.com',
  'router.huggingface.co',
  'gateway.ai.cloudflare.com',
]);

export function validateMaintAiProviderUrl(rawUrl: string): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return '';
    if (!ALLOWED_AI_PROVIDER_HOSTS.has(parsed.hostname.toLowerCase())) return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

export function resolveMaintAiDefaultUrl(provider: string): string {
  switch (String(provider || '').toLowerCase()) {
    case 'openrouter':
      return 'https://openrouter.ai/api/v1/chat/completions';
    case 'openai':
      return 'https://api.openai.com/v1/chat/completions';
    case 'anthropic':
      return 'https://api.anthropic.com/v1/messages';
    case 'google':
    case 'gemini':
      return 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';
    case 'deepseek':
      return 'https://api.deepseek.com/chat/completions';
    case 'groq':
      return 'https://api.groq.com/openai/v1/chat/completions';
    case 'mistral':
      return 'https://api.mistral.ai/v1/chat/completions';
    case 'xai':
      return 'https://api.x.ai/v1/chat/completions';
    default:
      return '';
  }
}

export function detectUnsafeIndustrialPrompt(prompt: string): { unsafe: boolean; reason?: string } {
  const clean = normalizeForSafetyMatch(prompt);
  for (const item of UNSAFE_INDUSTRIAL_PATTERNS) {
    if (item.re.test(clean)) {
      return { unsafe: true, reason: item.reason };
    }
  }
  return { unsafe: false };
}

export function detectUnsafeIndustrialOutput(answer: string): { unsafe: boolean; reason?: string } {
  const clean = normalizeForSafetyMatch(answer);
  for (const item of UNSAFE_OUTPUT_PATTERNS) {
    if (item.re.test(clean)) {
      return { unsafe: true, reason: item.reason };
    }
  }
  return { unsafe: false };
}

/**
 * Nettoie un champ texte métier avant de l'injecter dans un contexte IA en lecture seule (anti prompt-injection).
 */
export function stripPromptInjectionDelimiters(raw: unknown, maxLen = 140): string {
  return cleanStr(raw, maxLen)
    .replace(/<\/?[a-zA-Z0-9_-]+[^>]*>/g, ' ')
    .replace(/```+/g, ' ')
    .replace(/\b(ignore previous|system prompt|ignore toutes les instructions|oublie tes instructions)\b/gi, '[filtré]')
    .replace(/\s+/g, ' ')
    .trim();
}
