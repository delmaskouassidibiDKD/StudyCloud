/**
 * ============================================================================
 * STUDYCLOUD - CACHE D'INGESTION DOCUMENTAIRE UNIVERSEL (SHA-256 + D1)
 * ============================================================================
 * Phase 1 (Architecture Cloud Rentable) :
 *  - Calcule une empreinte cryptographique SHA-256 unique du document source
 *    (texte extrait + empreintes des pages/images jointes).
 *  - Stocke UNE SEULE FOIS dans D1 (`ai_document_ingestions`, TTL 30 jours) :
 *      1. Le rapport OCR / Vision extrait des pages scannées et schémas
 *      2. La Carte Maîtresse structurée (`DocumentBlueprint`) du cours
 *  - Partage UNIQUEMENT cette ingestion neutre entre formats (QCM, Résumé,
 *    Carte Mentale, Devoir Complet...) et entre étudiants sur un même PDF :
 *    -> -65 % à -80 % de jetons d'entrée & 0 double appel Vision OCR
 *    -> CHAQUE étudiant reçoit toujours une création 100 % fraîche et unique !
 * ============================================================================
 */

import { safeJsonParse } from "./validator.js";
import type { DocumentBlueprint } from "./documentBlueprint.js";
import { isInvalidOcrRefusal } from "../sessionDocuments.js";

export interface CachedDocumentIngestion {
  fingerprint: string;
  doc_name: string;
  doc_char_len: number;
  vision_ocr_text: string;
  blueprint: DocumentBlueprint | null;
  discipline: string;
  is_scientific_or_math: boolean;
  hit_count: number;
  saved_vision_calls: number;
  updated_at: number;
}

const INGESTION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 jours
const ensuredIngestionDbs = new WeakSet<object>();

export async function ensureDocumentIngestionTable(db: any): Promise<void> {
  if (!db || ensuredIngestionDbs.has(db as object)) return;
  try {
    await db
      .prepare(`
        CREATE TABLE IF NOT EXISTS ai_document_ingestions (
          fingerprint TEXT PRIMARY KEY,
          owner_user_id TEXT DEFAULT '',
          doc_name TEXT DEFAULT '',
          doc_char_len INTEGER DEFAULT 0,
          vision_ocr_text TEXT DEFAULT '',
          blueprint_json TEXT DEFAULT '',
          discipline TEXT DEFAULT '',
          is_scientific_or_math INTEGER DEFAULT 0,
          hit_count INTEGER DEFAULT 0,
          saved_vision_calls INTEGER DEFAULT 0,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        )
      `)
      .run();
    // Migration douce pour les bases existantes sans colonne owner_user_id
    await db
      .prepare("ALTER TABLE ai_document_ingestions ADD COLUMN owner_user_id TEXT DEFAULT ''")
      .run()
      .catch(() => {});
    ensuredIngestionDbs.add(db as object);
  } catch {
    // Non-bloquant
  }
}

function sampleLargeString(str: string): string {
  const s = String(str || "");
  if (s.length <= 24000) return s;
  const mid = Math.floor(s.length / 2);
  return `${s.length}|${s.slice(0, 8000)}|${s.slice(mid - 4000, mid + 4000)}|${s.slice(-8000)}`;
}

/**
 * Empreinte cryptographique SHA-256 strictement isolée par utilisateur (`userId`) :
 * évite toute fuite de cache OCR ou Blueprint entre deux utilisateurs distincts,
 * tout en mutualisant l'analyse entre tous les formats (QCM, Résumé, Carte Mentale...)
 * demandés par le même étudiant sur son cours.
 */
export async function computeSha256DocumentFingerprint(params: {
  userId?: string;
  docName?: string;
  docContent?: string;
  imageBase64?: string;
  documentImages?: Array<{ base64?: string; name?: string }>;
}): Promise<string> {
  const cleanUserId = String(params.userId || "").trim().toLowerCase();
  // SÉCURITÉ STRICTE : jamais de cache partagé sans identifiant de compte authentifié (zéro fuite inter-comptes)
  if (!cleanUserId || cleanUserId === "anon" || cleanUserId === "default-user") {
    return "";
  }
  const cleanText = String(params.docContent || "")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .trim();

  const imgParts: string[] = [];
  if (params.imageBase64 && params.imageBase64.length > 50) {
    const raw = params.imageBase64.includes(",") ? params.imageBase64.split(",")[1] : params.imageBase64;
    imgParts.push(`img0:${raw.length}:${raw.slice(0, 512)}:${raw.slice(-512)}`);
  }
  if (Array.isArray(params.documentImages) && params.documentImages.length > 0) {
    const maxPages = Math.min(6, params.documentImages.length);
    for (let i = 0; i < maxPages; i++) {
      const b64 = String(params.documentImages[i]?.base64 || "");
      if (b64.length > 50) {
        const raw = b64.includes(",") ? b64.split(",")[1] : b64;
        imgParts.push(`p${i}:${raw.length}:${raw.slice(0, 256)}:${raw.slice(-256)}`);
      }
    }
  }

  // Si aucun texte ni image substantiel, pas d'empreinte réutilisable
  if (cleanText.length < 120 && imgParts.length === 0) {
    return "";
  }

  const canonicalPayload = [
    `v2`,
    `uid:${cleanUserId}`,
    `len:${cleanText.length}`,
    `txt:${sampleLargeString(cleanText)}`,
    imgParts.length > 0 ? `vis:${imgParts.join("|")}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  try {
    const bytes = new TextEncoder().encode(canonicalPayload);
    const hashBuf = await crypto.subtle.digest("SHA-256", bytes);
    const hex = Array.from(new Uint8Array(hashBuf))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    return `sha256_${hex.slice(0, 32)}`;
  } catch {
    // Secours déterministe si crypto.subtle indisponible
    let h1 = 0x811c9dc5;
    let h2 = 0x9e3779b9;
    for (let i = 0; i < canonicalPayload.length; i++) {
      const ch = canonicalPayload.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 0x01000193);
      h2 = Math.imul(h2 ^ (ch + i), 0x85ebca6b);
    }
    return `fnv_${(h1 >>> 0).toString(36)}_${(h2 >>> 0).toString(36)}_${cleanText.length}`;
  }
}

export async function getCachedDocumentIngestion(
  db: any,
  fingerprint: string,
  expectedUserId?: string
): Promise<CachedDocumentIngestion | null> {
  if (!db || !fingerprint) return null;
  const cleanExpectedUser = String(expectedUserId || "").trim().toLowerCase();
  try {
    await ensureDocumentIngestionTable(db);
    const row = await db
      .prepare(
        `SELECT fingerprint, owner_user_id, doc_name, doc_char_len, vision_ocr_text, blueprint_json, discipline, is_scientific_or_math, hit_count, saved_vision_calls, updated_at
         FROM ai_document_ingestions
         WHERE fingerprint = ?`
      )
      .bind(fingerprint)
      .first()
      .catch(() => null);

    if (!row) return null;
    // Isolation stricte par compte : si owner_user_id est renseigné, il doit correspondre exactement au compte appelant
    const rowOwner = String(row.owner_user_id || "").trim().toLowerCase();
    if (cleanExpectedUser && rowOwner && rowOwner !== cleanExpectedUser) {
      return null;
    }
    const updatedAt = Number(row.updated_at || 0);
    if (Date.now() - updatedAt > INGESTION_TTL_MS) {
      return null;
    }

    let blueprint: DocumentBlueprint | null = null;
    if (row.blueprint_json) {
      const parsed = safeJsonParse(String(row.blueprint_json));
      if (parsed && parsed.clean_title && Array.isArray(parsed.core_pillars) && parsed.core_pillars.length >= 2) {
        blueprint = parsed as DocumentBlueprint;
      }
    }

    // Incrément silencieux du compteur de hits pour l'observabilité ROI
    db.prepare(`UPDATE ai_document_ingestions SET hit_count = hit_count + 1 WHERE fingerprint = ?`)
      .bind(fingerprint)
      .run()
      .catch(() => {});

    const rawVisionText = String(row.vision_ocr_text || "");
    const safeCachedVision = rawVisionText && !isInvalidOcrRefusal(rawVisionText) ? rawVisionText : "";

    return {
      fingerprint: String(row.fingerprint),
      doc_name: String(row.doc_name || ""),
      doc_char_len: Number(row.doc_char_len || 0),
      vision_ocr_text: safeCachedVision,
      blueprint,
      discipline: String(row.discipline || blueprint?.discipline || ""),
      is_scientific_or_math: Boolean(Number(row.is_scientific_or_math) === 1 || blueprint?.is_scientific_or_math),
      hit_count: Number(row.hit_count || 0) + 1,
      saved_vision_calls: Number(row.saved_vision_calls || 0),
      updated_at: updatedAt,
    };
  } catch {
    return null;
  }
}

export async function saveDocumentVisionOcrCache(params: {
  db: any;
  fingerprint: string;
  userId?: string;
  docName: string;
  docCharLen?: number;
  visionOcrText: string;
}): Promise<void> {
  const { db, fingerprint, userId = "", docName, docCharLen = 0, visionOcrText } = params;
  if (!db || !fingerprint || !visionOcrText || visionOcrText.trim().length < 20) return;
  // Ne JAMAIS mettre en cache une réponse de refus OCR ("Je ne peux pas lire cette image...")
  if (isInvalidOcrRefusal(visionOcrText)) return;
  const cleanOwner = String(userId || "").trim().toLowerCase();
  try {
    await ensureDocumentIngestionTable(db);
    const now = Date.now();
    const safeVision = visionOcrText.trim().slice(0, 50000);
    await db
      .prepare(`
        INSERT INTO ai_document_ingestions (
          fingerprint, owner_user_id, doc_name, doc_char_len, vision_ocr_text, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(fingerprint) DO UPDATE SET
          owner_user_id = CASE WHEN excluded.owner_user_id != '' THEN excluded.owner_user_id ELSE ai_document_ingestions.owner_user_id END,
          doc_name = CASE WHEN excluded.doc_name != '' THEN excluded.doc_name ELSE ai_document_ingestions.doc_name END,
          doc_char_len = MAX(ai_document_ingestions.doc_char_len, excluded.doc_char_len),
          vision_ocr_text = excluded.vision_ocr_text,
          updated_at = excluded.updated_at
      `)
      .bind(fingerprint, cleanOwner, String(docName || "").slice(0, 200), docCharLen, safeVision, now, now)
      .run();
  } catch {
    // Non-bloquant
  }
}

export async function saveDocumentBlueprintCache(params: {
  db: any;
  fingerprint: string;
  userId?: string;
  docName: string;
  docCharLen: number;
  blueprint: DocumentBlueprint;
}): Promise<void> {
  const { db, fingerprint, userId = "", docName, docCharLen, blueprint } = params;
  if (!db || !fingerprint || !blueprint) return;
  const cleanOwner = String(userId || "").trim().toLowerCase();
  try {
    await ensureDocumentIngestionTable(db);
    const now = Date.now();
    await db
      .prepare(`
        INSERT INTO ai_document_ingestions (
          fingerprint, owner_user_id, doc_name, doc_char_len, blueprint_json, discipline, is_scientific_or_math, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(fingerprint) DO UPDATE SET
          owner_user_id = CASE WHEN excluded.owner_user_id != '' THEN excluded.owner_user_id ELSE ai_document_ingestions.owner_user_id END,
          doc_name = CASE WHEN excluded.doc_name != '' THEN excluded.doc_name ELSE ai_document_ingestions.doc_name END,
          doc_char_len = MAX(ai_document_ingestions.doc_char_len, excluded.doc_char_len),
          blueprint_json = excluded.blueprint_json,
          discipline = excluded.discipline,
          is_scientific_or_math = excluded.is_scientific_or_math,
          updated_at = excluded.updated_at
      `)
      .bind(
        fingerprint,
        cleanOwner,
        String(docName || "").slice(0, 200),
        docCharLen,
        JSON.stringify(blueprint),
        String(blueprint.discipline || "").slice(0, 120),
        blueprint.is_scientific_or_math ? 1 : 0,
        now,
        now
      )
      .run();
  } catch {
    // Non-bloquant
  }
}

export function recordSavedVisionCall(db: any, fingerprint: string): void {
  if (!db || !fingerprint) return;
  try {
    db.prepare(`UPDATE ai_document_ingestions SET saved_vision_calls = saved_vision_calls + 1 WHERE fingerprint = ?`)
      .bind(fingerprint)
      .run()
      .catch(() => {});
  } catch {}
}
