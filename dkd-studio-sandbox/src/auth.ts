import { Env, VerifiedStudyCloudUser } from "./types";

const ALLOWED_ORIGINS = new Set([
  "https://studycloud.delmaskouassidibi.workers.dev",
  "https://dkd-studio-sandbox.delmaskouassidibi.workers.dev",
  "https://studycloud.dkd-technologies.com",
  "https://dkd-technologies.com",
  "https://www.dkd-technologies.com",
  "http://localhost:5173",
  "http://localhost:3000",
  "http://127.0.0.1:5173",
]);

const DEFAULT_CORS_ORIGIN = "https://studycloud.delmaskouassidibi.workers.dev";

// Rate-limiter en mémoire par isolate (fenêtre glissante anti-abus sur /exec, /agent, /publish, /sites/:slug)
const _rateBuckets = new Map<string, number[]>();

export function checkRateLimit(
  bucketKey: string,
  maxRequests: number,
  windowMs: number
): { allowed: boolean; remaining: number; retryAfterSec: number } {
  const now = Date.now();
  const cutoff = now - windowMs;
  const existing = (_rateBuckets.get(bucketKey) || []).filter((ts) => ts > cutoff);
  if (existing.length >= maxRequests) {
    const oldest = existing[0] || now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    _rateBuckets.set(bucketKey, existing);
    return { allowed: false, remaining: 0, retryAfterSec };
  }
  existing.push(now);
  _rateBuckets.set(bucketKey, existing);
  if (_rateBuckets.size > 2000) {
    const firstKey = _rateBuckets.keys().next().value;
    if (firstKey) _rateBuckets.delete(firstKey);
  }
  return { allowed: true, remaining: Math.max(0, maxRequests - existing.length), retryAfterSec: 0 };
}

let _rateLimitTableReady = false;
let _rateLimitCleanupTick = 0;

/**
 * Rate-limiter distribué multi-instances (Cloudflare D1 partagé + filtre RAM instantané).
 * Protège les quotas globaux Workers AI / OpenAI / OpenRouter même avec des milliers
 * d'étudiants répartis sur des dizaines d'isolates Cloudflare simultanés.
 */
export async function checkDistributedRateLimit(
  db: D1Database | undefined,
  bucketKey: string,
  maxRequests: number,
  windowMs: number
): Promise<{ allowed: boolean; remaining: number; retryAfterSec: number }> {
  // 1. Filtre RAM instantané (<0.1ms) : stoppe les rafales locales sans solliciter D1
  const localCheck = checkRateLimit(bucketKey, maxRequests, windowMs);
  if (!localCheck.allowed) {
    return localCheck;
  }
  if (!db) {
    return localCheck;
  }

  const now = Date.now();
  const windowBucket = Math.floor(now / windowMs) * windowMs;
  const expiresAt = windowBucket + windowMs + 60_000;

  try {
    if (!_rateLimitTableReady) {
      await db.batch([
        db.prepare(`
          CREATE TABLE IF NOT EXISTS ai_rate_limit_buckets (
            bucket_key TEXT PRIMARY KEY,
            window_start INTEGER NOT NULL,
            request_count INTEGER NOT NULL DEFAULT 1,
            expires_at INTEGER NOT NULL
          )
        `),
        db.prepare("CREATE INDEX IF NOT EXISTS idx_ai_rate_limit_buckets_exp ON ai_rate_limit_buckets(expires_at)"),
      ]);
      _rateLimitTableReady = true;
    }

    const row: any = await db
      .prepare(`
        INSERT INTO ai_rate_limit_buckets (bucket_key, window_start, request_count, expires_at)
        VALUES (?, ?, 1, ?)
        ON CONFLICT(bucket_key) DO UPDATE SET
          request_count = CASE WHEN ai_rate_limit_buckets.window_start < excluded.window_start THEN 1 ELSE ai_rate_limit_buckets.request_count + 1 END,
          window_start = CASE WHEN ai_rate_limit_buckets.window_start < excluded.window_start THEN excluded.window_start ELSE ai_rate_limit_buckets.window_start END,
          expires_at = excluded.expires_at
        RETURNING request_count, window_start
      `)
      .bind(bucketKey, windowBucket, expiresAt)
      .first();

    // Purge opportuniste légère (1 requête sur 100) pour garder la table minuscule
    _rateLimitCleanupTick = (_rateLimitCleanupTick + 1) % 100;
    if (_rateLimitCleanupTick === 0) {
      db.prepare("DELETE FROM ai_rate_limit_buckets WHERE expires_at < ?").bind(now).run().catch(() => {});
    }

    const count = Number(row?.request_count || 1);
    const activeStart = Number(row?.window_start || windowBucket);
    if (count > maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((activeStart + windowMs - now) / 1000));
      return { allowed: false, remaining: 0, retryAfterSec };
    }
    return { allowed: true, remaining: Math.max(0, maxRequests - count), retryAfterSec: 0 };
  } catch {
    // Repli gracieux sur le limiteur local en cas de latence transitoire D1
    return localCheck;
  }
}

/**
 * Exécute un appel IA avec backoff exponentiel + jitter et bascule automatique
 * sur des modèles de secours en cas de pic de concurrence (429 / 503 / 529 / quota temporaire).
 */
export async function runAiWithConcurrencyBackoff<T>(
  candidates: Array<{ label: string; run: () => Promise<T> }>,
  maxRetriesPerCandidate = 2
): Promise<{ result: T; usedLabel: string }> {
  let lastError: any = null;
  for (let cIdx = 0; cIdx < candidates.length; cIdx++) {
    const candidate = candidates[cIdx];
    for (let attempt = 0; attempt <= maxRetriesPerCandidate; attempt++) {
      try {
        const result = await candidate.run();
        return { result, usedLabel: candidate.label };
      } catch (err: any) {
        lastError = err;
        const msg = String(err?.message || err || "").toLowerCase();
        const status = Number(err?.status || err?.statusCode || 0);
        const isTransient =
          status === 429 ||
          status === 503 ||
          status === 529 ||
          msg.includes("429") ||
          msg.includes("rate limit") ||
          msg.includes("too many requests") ||
          msg.includes("capacity") ||
          msg.includes("overloaded") ||
          msg.includes("temporarily unavailable") ||
          msg.includes("timeout");
        if (!isTransient) break;
        if (attempt < maxRetriesPerCandidate) {
          const delayMs = 300 * Math.pow(2, attempt) + Math.floor(Math.random() * 250);
          await new Promise((r) => setTimeout(r, delayMs));
        }
      }
    }
  }
  throw lastError || new Error("Tous les modèles IA sont temporairement saturés.");
}

// Clé éphémère en mémoire (jamais de secret codé en dur) si aucune variable d'env n'est encore définie en dev
let _ephemeralPreviewSecret: string | null = null;
function getEphemeralSecret(): string {
  if (!_ephemeralPreviewSecret) {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    _ephemeralPreviewSecret = Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  return _ephemeralPreviewSecret;
}

export function buildCorsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get("Origin") || "";
  const isUntrustedSandboxSubdomain =
    origin.includes(".preview.dkd-technologies.com") ||
    origin.includes(".sites.dkd-technologies.com");
  const allowed =
    Boolean(origin) &&
    !isUntrustedSandboxSubdomain &&
    (ALLOWED_ORIGINS.has(origin) ||
      (origin.startsWith("https://") && origin.endsWith(".dkd-technologies.com")));
  return {
    "Access-Control-Allow-Origin": allowed ? origin : DEFAULT_CORS_ORIGIN,
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-User-Id, X-StudyCloud-Token, X-Secure-Token",
    "Access-Control-Allow-Credentials": "true",
    Vary: "Origin",
  };
}

export async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Comparaison en temps constant pour résister aux attaques temporelles sur signatures HMAC / clés.
 */
export function constantTimeEqual(a: string, b: string): boolean {
  const aBytes = new TextEncoder().encode(String(a || ""));
  const bBytes = new TextEncoder().encode(String(b || ""));
  if (aBytes.length !== bBytes.length || aBytes.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < aBytes.length; i++) {
    diff |= aBytes[i] ^ bBytes[i];
  }
  return diff === 0;
}

/**
 * Vérification cryptographique de session StudyCloud via D1 `auth_sessions` (SHA-256 du Bearer token)
 * + contrôle `users.is_blocked`.
 * SÉCURITÉ : refuse les jetons dans la query string (?token=...) pour éviter les fuites dans les logs/Referer.
 */
export async function resolveVerifiedStudyCloudUser(
  request: Request,
  db: D1Database
): Promise<VerifiedStudyCloudUser> {
  const authHeader = request.headers.get("Authorization") || "";
  const bearer = authHeader.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : (request.headers.get("X-StudyCloud-Token") || "").trim();

  if (!bearer || !db) {
    return { userId: "", verified: false, blocked: false };
  }

  try {
    const tokenHash = await sha256Hex(bearer);
    const sess: any = await db
      .prepare("SELECT user_id, expires_at FROM auth_sessions WHERE token_hash = ? LIMIT 1")
      .bind(tokenHash)
      .first()
      .catch(() => null);

    if (sess?.user_id) {
      const notExpired = !sess.expires_at || new Date(sess.expires_at).getTime() > Date.now();
      if (notExpired) {
        const uRow: any = await db
          .prepare("SELECT id, is_blocked FROM users WHERE id = ? LIMIT 1")
          .bind(String(sess.user_id))
          .first()
          .catch(() => null);
        if (uRow && Number(uRow.is_blocked) === 1) {
          return { userId: "", verified: false, blocked: true };
        }
        return { userId: String(sess.user_id), verified: true, blocked: false };
      }
    }
  } catch {
    // Ignore DB lookup errors -> unauthorized
  }

  return { userId: "", verified: false, blocked: false };
}

/**
 * Vérifie que l'utilisateur connecté possède bien ce projet (ou qu'il s'agit d'un nouveau projet
 * non encore enregistré en base). Empêche toute lecture/accès inter-utilisateurs.
 */
export async function verifyProjectOwnership(
  db: D1Database,
  projectId: string,
  userId: string
): Promise<{ allowed: boolean; exists: boolean; row: any | null }> {
  if (!projectId || !userId) return { allowed: false, exists: false, row: null };
  const cleanId = sanitizeProjectId(projectId);
  if (!cleanId) return { allowed: false, exists: false, row: null };

  const row: any = await db
    .prepare(
      "SELECT id, user_id, name, template, files_json, size_bytes, r2_workspace_key, r2_chat_key, r2_planner_key FROM dkd_studio_projects WHERE id = ? LIMIT 1"
    )
    .bind(cleanId)
    .first()
    .catch(async () => {
      // Fallback si les nouvelles colonnes R2 ne sont pas encore migrées
      return db
        .prepare("SELECT id, user_id, name, template, files_json, size_bytes FROM dkd_studio_projects WHERE id = ? LIMIT 1")
        .bind(cleanId)
        .first()
        .catch(() => null);
    });

  if (!row) {
    return { allowed: true, exists: false, row: null };
  }
  return {
    allowed: String(row.user_id) === String(userId),
    exists: true,
    row,
  };
}

/**
 * Enregistre atomiquement la propriété D1 d'un nouveau projet avant tout accès au Durable Object,
 * empêchant le squattage d'identifiants `projectId` par un autre utilisateur.
 */
export async function claimNewProjectOwnershipAtomically(
  db: D1Database,
  projectId: string,
  userId: string,
  name = "Nouvelle application",
  template = "web-react"
): Promise<{ allowed: boolean; exists: boolean; row: any | null }> {
  const cleanId = sanitizeProjectId(projectId);
  if (!cleanId || !userId || !db) return { allowed: false, exists: false, row: null };

  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT OR IGNORE INTO dkd_studio_projects (id, user_id, name, template, files_json, size_bytes, created_at, updated_at)
       VALUES (?, ?, ?, ?, '{}', 0, ?, ?)`
    )
    .bind(cleanId, userId, String(name || "Nouvelle application").slice(0, 120), String(template || "web-react").slice(0, 40), now, now)
    .run()
    .catch(() => {});

  return verifyProjectOwnership(db, cleanId, userId);
}

/**
 * Construit l'URL d'aperçu sécurisée (supporte l'isolation sur sous-domaine dédié via
 * `env.PREVIEW_ORIGIN_TEMPLATE` ex: `https://{projectId}.preview.dkd-technologies.com`).
 */
export function buildPreviewUrl(env: Env, fallbackOrigin: string, projectId: string, previewToken: string): string {
  const tpl = String(env.PREVIEW_ORIGIN_TEMPLATE || "").trim();
  if (tpl && tpl.includes("{projectId}") && tpl.startsWith("https://")) {
    const isolatedOrigin = tpl.replace(/\{projectId\}/g, projectId).replace(/\/+$/, "");
    return `${isolatedOrigin}/preview/${projectId}/?pt=${encodeURIComponent(previewToken)}`;
  }
  return `${fallbackOrigin}/preview/${projectId}/?pt=${encodeURIComponent(previewToken)}`;
}

export function sanitizeProjectId(raw: string): string {
  return String(raw || "")
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, 64);
}

/**
 * Jetons HMAC-SHA256 signés et vérifiés cryptographiquement (jamais de contournement possible)
 * pour isoler et autoriser l'aperçu `<iframe>` sans exposer le Bearer token.
 */
async function hmacSign(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

let _cachedD1PreviewSecret: { value: string; loadedAt: number } | null = null;
const D1_PREVIEW_SECRET_TTL_MS = 10 * 60 * 1000;

function generateRandomHexSecret(byteLen = 32): string {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Résout une clé HMAC-SHA256 cohérente sur TOUS les isolates Cloudflare Workers :
 *  1. Priorité aux variables secrètes configurées (PREVIEW_SIGNING_SECRET / JWT_SECRET / CF_AI_TOKEN).
 *  2. Sinon, lecture/création atomique dans D1 (`dkd_studio_runtime_secrets`) afin qu'aucun
 *     changement d'isolate ou redémarrage ne provoque de 401 "Session d'aperçu invalide".
 *  3. Dernier recours (tests unitaires sans D1) : secret éphémère en mémoire.
 */
async function resolvePreviewSecret(env: Env, forceReload = false): Promise<string> {
  const configured = (
    env.PREVIEW_SIGNING_SECRET ||
    env.JWT_SECRET ||
    env.CF_AI_TOKEN ||
    ""
  ).trim();
  if (configured) return configured;

  if (
    !forceReload &&
    _cachedD1PreviewSecret &&
    Date.now() - _cachedD1PreviewSecret.loadedAt < D1_PREVIEW_SECRET_TTL_MS
  ) {
    return _cachedD1PreviewSecret.value;
  }

  if (env.DB) {
    try {
      await env.DB.prepare(
        "CREATE TABLE IF NOT EXISTS dkd_studio_runtime_secrets (key TEXT PRIMARY KEY, value TEXT NOT NULL, created_at INTEGER NOT NULL)"
      ).run();
      const candidate = generateRandomHexSecret(32);
      await env.DB.prepare(
        "INSERT OR IGNORE INTO dkd_studio_runtime_secrets (key, value, created_at) VALUES (?, ?, ?)"
      )
        .bind("preview_hmac_secret", candidate, Date.now())
        .run();
      const row: any = await env.DB.prepare(
        "SELECT value FROM dkd_studio_runtime_secrets WHERE key = ? LIMIT 1"
      )
        .bind("preview_hmac_secret")
        .first();
      const persisted = String(row?.value || "").trim();
      if (persisted) {
        _cachedD1PreviewSecret = { value: persisted, loadedAt: Date.now() };
        return persisted;
      }
    } catch {
      // Fall back to ephemeral secret only if D1 is unreachable
    }
  }

  return getEphemeralSecret();
}

function encodeBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function decodeBase64Url(b64: string): string {
  const norm = b64.replace(/-/g, "+").replace(/_/g, "/");
  const pad = norm.length % 4 === 0 ? "" : "=".repeat(4 - (norm.length % 4));
  const bin = atob(norm + pad);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

export async function createPreviewToken(env: Env, projectId: string, userId: string): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + 60 * 60 * 6; // 6 heures
  const uidEnc = encodeBase64Url(String(userId || ""));
  const payload = `${projectId}.${uidEnc}.${exp}`;
  const secret = await resolvePreviewSecret(env);
  const sig = await hmacSign(secret, payload);
  return `${exp}.${uidEnc}.${sig.slice(0, 40)}`;
}

export async function verifyPreviewToken(
  env: Env,
  projectId: string,
  token: string,
  expectedUserId?: string
): Promise<{ valid: boolean; userId: string }> {
  if (!token || !projectId) return { valid: false, userId: "" };
  const parts = String(token).split(".");
  if (parts.length !== 3) return { valid: false, userId: "" };
  const [expStr, uidEnc, providedSig] = parts;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) {
    return { valid: false, userId: "" };
  }
  let userId = "";
  try {
    userId = decodeBase64Url(uidEnc);
  } catch {
    return { valid: false, userId: "" };
  }
  if (!userId) return { valid: false, userId: "" };
  if (expectedUserId && userId !== expectedUserId) {
    return { valid: false, userId: "" };
  }
  const payload = `${projectId}.${uidEnc}.${expStr}`;
  const secret = await resolvePreviewSecret(env);
  let expectedSig = (await hmacSign(secret, payload)).slice(0, 40);
  let sigMatches = constantTimeEqual(providedSig, expectedSig);

  // En cas de rotation récente du secret D1, recharger une fois avant d'invalider
  if (!sigMatches && env.DB && !env.PREVIEW_SIGNING_SECRET && !env.JWT_SECRET && !env.CF_AI_TOKEN) {
    const freshSecret = await resolvePreviewSecret(env, true);
    if (freshSecret !== secret) {
      expectedSig = (await hmacSign(freshSecret, payload)).slice(0, 40);
      sigMatches = constantTimeEqual(providedSig, expectedSig);
    }
  }
  return { valid: sigMatches, userId: sigMatches ? userId : "" };
}

/**
 * Hache une clé d'accès de site privé avec sel lié au slug (`sha256:<hex>`).
 */
export async function hashPrivateSiteKey(slug: string, rawKey: string): Promise<string> {
  const cleanKey = String(rawKey || "").trim();
  if (!cleanKey) return "";
  const digest = await sha256Hex(`dkd_site_key_v1:${slug}:${cleanKey}`);
  return `sha256:${digest}`;
}

/**
 * Vérifie une clé d'accès de site privé (supporte le format haché `sha256:...`
 * et la rétrocompatibilité avec d'anciens enregistrements en clair) en temps constant.
 */
export async function verifyPrivateSiteKey(
  slug: string,
  storedKeyOrHash: string,
  providedKey: string
): Promise<boolean> {
  const stored = String(storedKeyOrHash || "").trim();
  const provided = String(providedKey || "").trim();
  if (!stored || !provided) return false;
  if (stored.startsWith("sha256:")) {
    const computed = await hashPrivateSiteKey(slug, provided);
    return constantTimeEqual(stored, computed);
  }
  return constantTimeEqual(stored, provided);
}

/**
 * Crée un jeton signé HMAC (valable 12h) prouvant que le visiteur a déverrouillé un site privé.
 */
export async function createPrivateSiteUnlockToken(
  env: Env,
  slug: string,
  storedKeyOrHash: string
): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + 60 * 60 * 12;
  const keyFingerprint = (await sha256Hex(storedKeyOrHash)).slice(0, 16);
  const payload = `site_unlock:${slug}:${keyFingerprint}:${exp}`;
  const secret = await resolvePreviewSecret(env);
  const sig = (await hmacSign(secret, payload)).slice(0, 40);
  return `${exp}.${sig}`;
}

export async function verifyPrivateSiteUnlockToken(
  env: Env,
  slug: string,
  storedKeyOrHash: string,
  token: string
): Promise<boolean> {
  if (!token || !slug || !storedKeyOrHash) return false;
  const parts = String(token).split(".");
  if (parts.length !== 2) return false;
  const [expStr, providedSig] = parts;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;
  const keyFingerprint = (await sha256Hex(storedKeyOrHash)).slice(0, 16);
  const payload = `site_unlock:${slug}:${keyFingerprint}:${expStr}`;
  const secret = await resolvePreviewSecret(env);
  const expectedSig = (await hmacSign(secret, payload)).slice(0, 40);
  return constantTimeEqual(providedSig, expectedSig);
}

