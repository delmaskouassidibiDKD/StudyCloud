import { Env, VerifiedStudyCloudUser } from "./types";

const ALLOWED_ORIGINS = [
  "https://studycloud.delmaskouassidibi.workers.dev",
  "https://studycloud.dkd-technologies.com",
  "https://dkd-technologies.com",
  "http://localhost:5173",
  "http://localhost:3000",
  "http://127.0.0.1:5173",
];

export function buildCorsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get("Origin") || "";
  const allowed =
    !origin ||
    ALLOWED_ORIGINS.includes(origin) ||
    origin.endsWith(".delmaskouassidibi.workers.dev") ||
    origin.endsWith(".dkd-technologies.com");
  return {
    "Access-Control-Allow-Origin": allowed && origin ? origin : ALLOWED_ORIGINS[0],
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-User-Id, X-StudyCloud-Token",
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
 * Vérification cryptographique de session StudyCloud via D1 `auth_sessions` (SHA-256 du Bearer token)
 * + contrôle `users.is_blocked`.
 */
export async function resolveVerifiedStudyCloudUser(
  request: Request,
  db: D1Database
): Promise<VerifiedStudyCloudUser> {
  const authHeader = request.headers.get("Authorization") || "";
  const url = new URL(request.url);
  const bearer = authHeader.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : (request.headers.get("X-StudyCloud-Token") || url.searchParams.get("token") || "").trim();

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
    .prepare("SELECT id, user_id, name, template, files_json, size_bytes FROM dkd_studio_projects WHERE id = ? LIMIT 1")
    .bind(cleanId)
    .first()
    .catch(() => null);

  if (!row) {
    return { allowed: true, exists: false, row: null };
  }
  return {
    allowed: String(row.user_id) === String(userId),
    exists: true,
    row,
  };
}

export function sanitizeProjectId(raw: string): string {
  return String(raw || "")
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, 64);
}

/**
 * Jetons HMAC courts pour isoler et autoriser l'aperçu `<iframe>` sans exposer le Bearer token.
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

function getPreviewSecret(env: Env): string {
  return (env.PREVIEW_SIGNING_SECRET || "dkd-studio-preview-secret-2026-studycloud").trim();
}

export async function createPreviewToken(env: Env, projectId: string, userId: string): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + 60 * 60 * 6; // 6 heures
  const payload = `${projectId}.${userId}.${exp}`;
  const sig = await hmacSign(getPreviewSecret(env), payload);
  return `${exp}.${sig.slice(0, 32)}`;
}

export async function verifyPreviewToken(
  env: Env,
  projectId: string,
  token: string,
  expectedUserId?: string
): Promise<boolean> {
  if (!token || !projectId) return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const exp = Number(parts[0]);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;
  if (!expectedUserId) return true;
  const payload = `${projectId}.${expectedUserId}.${exp}`;
  const sig = await hmacSign(getPreviewSecret(env), payload);
  return parts[1] === sig.slice(0, 32);
}
