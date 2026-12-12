/**
 * ============================================================================
 * DKD STUDIO — PHASE 6 : NIVEAU ENTREPRISE (BOOT 2s + FULL-STACK API / SQLITE)
 * ============================================================================
 * 1. `computeDepsCacheKey(packageJson)` : empreinte SHA-256 canonique des
 *    dépendances npm pour restaurer `node_modules` en ~1.5-2s depuis le cache
 *    R2 chaud (`dkd-studio-cache/node_modules-<hash>.tar.gz`) ou depuis
 *    `/opt/dkd-base/node_modules` (image Docker pré-cuite).
 * 2. `needsFullStackBackend(prompt, projectName, template)` : détecte
 *    automatiquement les apps demandant comptes, connexion, rôles, base de
 *    données SQLite ou API REST persistante.
 * 3. `getFullStackSqliteBackendFiles(projectName)` : génère un vrai mini-backend
 *    sécurisé sur Node.js 24 (`node:sqlite` natif + `node:http` + `node:crypto`,
 *    0 dépendance C++ à compiler) avec hachage `scrypt`, jetons Bearer hachés
 *    en base, requêtes 100 % paramétrées et contrôle de propriété serveur.
 * ============================================================================
 */

export interface DepsCacheInfo {
  hash: string;
  cacheKey: string;
  depsCount: number;
}

/**
 * Calcule une clé de cache R2 déterministe et sûre à partir des dépendances
 * (`dependencies` + `devDependencies`) d'un `package.json`.
 */
export async function computeDepsCacheKey(packageJsonContent: string): Promise<DepsCacheInfo | null> {
  let parsed: any = null;
  try {
    parsed = JSON.parse(String(packageJsonContent || ""));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;

  const deps = parsed.dependencies && typeof parsed.dependencies === "object" ? parsed.dependencies : {};
  const devDeps = parsed.devDependencies && typeof parsed.devDependencies === "object" ? parsed.devDependencies : {};
  const depsKeys = Object.keys(deps).sort();
  const devDepsKeys = Object.keys(devDeps).sort();
  const totalCount = depsKeys.length + devDepsKeys.length;
  if (totalCount === 0) return null;

  const canonical =
    depsKeys.map((k) => `${k}=${String(deps[k])}`).join(";") +
    "|" +
    devDepsKeys.map((k) => `${k}=${String(devDeps[k])}`).join(";");

  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical));
  const hex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 24);

  return {
    hash: hex,
    cacheKey: `dkd-studio-cache/node_modules-${hex}.tar.gz`,
    depsCount: totalCount,
  };
}

/**
 * Détecte si l'utilisateur demande une application Full-Stack nécessitant
 * un vrai mini-backend API REST + base de données SQLite (comptes, connexion,
 * base de données, persistance serveur, espace membre, multi-utilisateurs…).
 */
export function needsFullStackBackend(
  prompt: string,
  projectName = "",
  template = "web-react"
): boolean {
  if (template === "python") return false;
  const hay = `${projectName} ${prompt}`
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

  // Signaux explicites Full-Stack / Comptes / BDD / Backend API
  const patterns = [
    /\b(full[\s-]?stack|backend|back-end|serveur api|mini-backend)\b/i,
    /\b(base de donnees|database|sqlite|sql|bdd|persistance serveur)\b/i,
    /\b(compte utilisateur|comptes utilisateurs|creation de compte|creer un compte|espace membre|authentification|auth)\b/i,
    /\b(inscription|se connecter|connexion|login|signup|sign up|mot de passe)\b/i,
    /\b(api rest|endpoints? api|routes? api)\b/i,
    /\b(multi[\s-]?utilisateurs?|roles? admin|gestion des utilisateurs)\b/i,
  ];

  return patterns.some((re) => re.test(hay));
}

/**
 * Génère le socle mini-backend Full-Stack Entreprise (Node.js 24 natif `node:sqlite`) :
 *  - `server/db.mjs` : SQLite WAL persistant (`/workspace/data/app.sqlite`), tables `users`, `sessions`, `records`
 *  - `server/auth.mjs` : hachage `scrypt` + sel aléatoire + comparaison temps constant + jetons Bearer hachés SHA-256
 *  - `server/index.mjs` : serveur HTTP REST `/api/*` sécurisé (requêtes 100 % paramétrées, contrôle de propriété)
 *  - `src/lib/apiClient.ts` : client TypeScript typé gardant le jeton Bearer en mémoire JS (zéro token dans localStorage)
 */
export function getFullStackSqliteBackendFiles(projectName: string): Record<string, string> {
  const safeName = String(projectName || "DKD Full-Stack App")
    .replace(/[`"\\]/g, "")
    .trim()
    .slice(0, 64);

  return {
    "server/db.mjs": `import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const WORKSPACE_DIR = path.resolve(process.cwd());
const DEFAULT_DB_FILE = path.join(WORKSPACE_DIR, "data", "app.sqlite");
const requestedDb = process.env.DB_PATH ? path.resolve(process.env.DB_PATH) : DEFAULT_DB_FILE;
const DB_FILE = requestedDb.startsWith(WORKSPACE_DIR + path.sep) ? requestedDb : DEFAULT_DB_FILE;

fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });

export const db = new DatabaseSync(DB_FILE);

db.exec(\`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS records (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    title TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'general',
    status TEXT NOT NULL DEFAULT 'active',
    payload_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
  CREATE INDEX IF NOT EXISTS idx_records_user ON records(user_id, updated_at DESC);
  CREATE INDEX IF NOT EXISTS idx_records_category ON records(category);
\`);

export function getDbFilePath() {
  return DB_FILE;
}
`,

    "server/auth.mjs": `import crypto from "node:crypto";
import { db } from "./db.mjs";

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(String(password), salt, 64).toString("hex");
  return \`scrypt:\${salt}:\${derived}\`;
}

export function verifyPassword(password, storedHash) {
  const parts = String(storedHash || "").split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(String(password), salt, 64);
    const expected = Buffer.from(expectedHex, "hex");
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function hashToken(rawToken) {
  return crypto.createHash("sha256").update(String(rawToken || "")).digest("hex");
}

export function normalizeEmail(raw) {
  return String(raw || "").trim().toLowerCase().slice(0, 160);
}

export function isValidEmail(email) {
  return /^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$/.test(email);
}

export function createSessionForUser(userId) {
  const token = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashToken(token);
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_TTL_MS);

  db.prepare(
    "INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)"
  ).run(tokenHash, userId, now.toISOString(), expires.toISOString());

  return { token, expiresAt: expires.toISOString() };
}

export function resolveUserFromRequest(req) {
  const authHeader = String(req.headers.authorization || "");
  if (!authHeader.startsWith("Bearer ")) return null;
  const rawToken = authHeader.slice(7).trim();
  if (!rawToken || rawToken.length < 24) return null;

  const tokenHash = hashToken(rawToken);
  const row = db
    .prepare(
      \`SELECT u.id, u.name, u.email, u.role, u.created_at, s.expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?
       LIMIT 1\`
    )
    .get(tokenHash);

  if (!row) return null;
  if (new Date(String(row.expires_at)).getTime() <= Date.now()) {
    db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
    return null;
  }

  return {
    id: String(row.id),
    name: String(row.name),
    email: String(row.email),
    role: String(row.role || "user"),
    createdAt: String(row.created_at),
    tokenHash,
  };
}

export function revokeSessionToken(tokenHash) {
  if (!tokenHash) return;
  db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
}
`,

    "server/index.mjs": `import http from "node:http";
import crypto from "node:crypto";
import { db } from "./db.mjs";
import {
  createSessionForUser,
  hashPassword,
  isValidEmail,
  normalizeEmail,
  resolveUserFromRequest,
  revokeSessionToken,
  verifyPassword,
} from "./auth.mjs";

const PORT = Number(process.env.API_PORT || 3001);
const MAX_BODY_BYTES = 1024 * 1024; // 1 MiB

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

async function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(Object.assign(new Error("Requête trop volumineuse."), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8").trim();
      if (!raw) return resolve({});
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          return reject(Object.assign(new Error("Corps JSON invalide."), { status: 400 }));
        }
        resolve(parsed);
      } catch {
        reject(Object.assign(new Error("JSON mal formé."), { status: 400 }));
      }
    });
    req.on("error", () => reject(Object.assign(new Error("Erreur lecture requête."), { status: 400 })));
  });
}

function mapRecordRow(row) {
  let payload = {};
  try {
    payload = JSON.parse(String(row.payload_json || "{}"));
  } catch {
    payload = {};
  }
  return {
    id: String(row.id),
    userId: String(row.user_id),
    title: String(row.title),
    category: String(row.category || "general"),
    status: String(row.status || "active"),
    payload,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", \`http://127.0.0.1:\${PORT}\`);
  const method = String(req.method || "GET").toUpperCase();
  const pathname = url.pathname.replace(/^\\/preview\\/[^/]+/, "");

  try {
    // 1. Santé & diagnostic SQLite
    if (pathname === "/api/health" && method === "GET") {
      const userCountRow = db.prepare("SELECT COUNT(*) AS cnt FROM users").get();
      const recordCountRow = db.prepare("SELECT COUNT(*) AS cnt FROM records").get();
      return sendJson(res, 200, {
        ok: true,
        app: "${safeName}",
        database: "sqlite",
        usersCount: Number(userCountRow?.cnt || 0),
        recordsCount: Number(recordCountRow?.cnt || 0),
      });
    }

    // 2. Inscription sécurisée (hachage scrypt, 1er compte créé = admin)
    if (pathname === "/api/auth/register" && method === "POST") {
      const body = await readJsonBody(req);
      const name = String(body.name || "").trim().slice(0, 80);
      const email = normalizeEmail(body.email);
      const password = String(body.password || "");

      if (name.length < 2) return sendJson(res, 400, { ok: false, error: "Le nom doit contenir au moins 2 caractères." });
      if (!isValidEmail(email)) return sendJson(res, 400, { ok: false, error: "Adresse e-mail invalide." });
      if (password.length < 6) return sendJson(res, 400, { ok: false, error: "Le mot de passe doit contenir au moins 6 caractères." });

      const existing = db.prepare("SELECT id FROM users WHERE email = ? LIMIT 1").get(email);
      if (existing) return sendJson(res, 409, { ok: false, error: "Un compte existe déjà avec cette adresse e-mail." });

      const countRow = db.prepare("SELECT COUNT(*) AS cnt FROM users").get();
      const role = Number(countRow?.cnt || 0) === 0 ? "admin" : "user";
      const userId = \`usr_\${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}\`;
      const now = new Date().toISOString();
      const passwordHash = hashPassword(password);

      db.prepare(
        "INSERT INTO users (id, name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)"
      ).run(userId, name, email, passwordHash, role, now);

      const session = createSessionForUser(userId);
      return sendJson(res, 201, {
        ok: true,
        token: session.token,
        expiresAt: session.expiresAt,
        user: { id: userId, name, email, role, createdAt: now },
      });
    }

    // 3. Connexion sécurisée
    if (pathname === "/api/auth/login" && method === "POST") {
      const body = await readJsonBody(req);
      const email = normalizeEmail(body.email);
      const password = String(body.password || "");

      if (!isValidEmail(email) || !password) {
        return sendJson(res, 400, { ok: false, error: "Identifiants incomplets." });
      }

      const row = db
        .prepare("SELECT id, name, email, password_hash, role, created_at FROM users WHERE email = ? LIMIT 1")
        .get(email);

      if (!row || !verifyPassword(password, String(row.password_hash))) {
        return sendJson(res, 401, { ok: false, error: "Adresse e-mail ou mot de passe incorrect." });
      }

      const session = createSessionForUser(String(row.id));
      return sendJson(res, 200, {
        ok: true,
        token: session.token,
        expiresAt: session.expiresAt,
        user: {
          id: String(row.id),
          name: String(row.name),
          email: String(row.email),
          role: String(row.role || "user"),
          createdAt: String(row.created_at),
        },
      });
    }

    // 4. Profil courant & Déconnexion
    if (pathname === "/api/auth/me" && method === "GET") {
      const user = resolveUserFromRequest(req);
      if (!user) return sendJson(res, 401, { ok: false, error: "Non authentifié." });
      return sendJson(res, 200, {
        ok: true,
        user: { id: user.id, name: user.name, email: user.email, role: user.role, createdAt: user.createdAt },
      });
    }

    if (pathname === "/api/auth/logout" && method === "POST") {
      const user = resolveUserFromRequest(req);
      if (user) revokeSessionToken(user.tokenHash);
      return sendJson(res, 200, { ok: true });
    }

    // 5. CRUD SQLite protégé : /api/records
    if (pathname === "/api/records" && method === "GET") {
      const user = resolveUserFromRequest(req);
      if (!user) return sendJson(res, 401, { ok: false, error: "Connexion requise pour accéder aux données." });

      const category = String(url.searchParams.get("category") || "").trim();
      const q = String(url.searchParams.get("q") || "").trim().toLowerCase();

      const rows =
        user.role === "admin"
          ? category
            ? db.prepare("SELECT * FROM records WHERE category = ? ORDER BY updated_at DESC LIMIT 200").all(category)
            : db.prepare("SELECT * FROM records ORDER BY updated_at DESC LIMIT 200").all()
          : category
            ? db
                .prepare("SELECT * FROM records WHERE user_id = ? AND category = ? ORDER BY updated_at DESC LIMIT 200")
                .all(user.id, category)
            : db
                .prepare("SELECT * FROM records WHERE user_id = ? ORDER BY updated_at DESC LIMIT 200")
                .all(user.id);

      let items = rows.map(mapRecordRow);
      if (q) {
        items = items.filter(
          (it) =>
            it.title.toLowerCase().includes(q) ||
            it.category.toLowerCase().includes(q) ||
            JSON.stringify(it.payload).toLowerCase().includes(q)
        );
      }
      return sendJson(res, 200, { ok: true, items });
    }

    if (pathname === "/api/records" && method === "POST") {
      const user = resolveUserFromRequest(req);
      if (!user) return sendJson(res, 401, { ok: false, error: "Connexion requise." });

      const body = await readJsonBody(req);
      const title = String(body.title || "").trim().slice(0, 140);
      if (!title) return sendJson(res, 400, { ok: false, error: "Le champ 'title' est requis." });

      const category = String(body.category || "general").trim().slice(0, 60) || "general";
      const status = String(body.status || "active").trim().slice(0, 40) || "active";
      const payload = body.payload && typeof body.payload === "object" ? body.payload : {};
      const id = \`rec_\${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}\`;
      const now = new Date().toISOString();

      db.prepare(
        "INSERT INTO records (id, user_id, title, category, status, payload_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
      ).run(id, user.id, title, category, status, JSON.stringify(payload), now, now);

      return sendJson(res, 201, {
        ok: true,
        item: { id, userId: user.id, title, category, status, payload, createdAt: now, updatedAt: now },
      });
    }

    const recMatch = pathname.match(/^\\/api\\/records\\/([a-zA-Z0-9_-]{4,64})$/);
    if (recMatch && (method === "PATCH" || method === "PUT" || method === "DELETE")) {
      const user = resolveUserFromRequest(req);
      if (!user) return sendJson(res, 401, { ok: false, error: "Connexion requise." });

      const recId = recMatch[1];
      const existing = db.prepare("SELECT * FROM records WHERE id = ? LIMIT 1").get(recId);
      if (!existing) return sendJson(res, 404, { ok: false, error: "Enregistrement introuvable." });
      if (String(existing.user_id) !== user.id && user.role !== "admin") {
        return sendJson(res, 403, { ok: false, error: "Accès refusé sur cet enregistrement." });
      }

      if (method === "DELETE") {
        db.prepare("DELETE FROM records WHERE id = ?").run(recId);
        return sendJson(res, 200, { ok: true, deletedId: recId });
      }

      const body = await readJsonBody(req);
      const nextTitle = body.title !== undefined ? String(body.title).trim().slice(0, 140) : String(existing.title);
      const nextCategory = body.category !== undefined ? String(body.category).trim().slice(0, 60) : String(existing.category);
      const nextStatus = body.status !== undefined ? String(body.status).trim().slice(0, 40) : String(existing.status);
      const prevPayload = (() => {
        try { return JSON.parse(String(existing.payload_json || "{}")); } catch { return {}; }
      })();
      const nextPayload =
        body.payload && typeof body.payload === "object"
          ? { ...prevPayload, ...body.payload }
          : prevPayload;
      const now = new Date().toISOString();

      db.prepare(
        "UPDATE records SET title = ?, category = ?, status = ?, payload_json = ?, updated_at = ? WHERE id = ?"
      ).run(nextTitle || String(existing.title), nextCategory, nextStatus, JSON.stringify(nextPayload), now, recId);

      const updated = db.prepare("SELECT * FROM records WHERE id = ? LIMIT 1").get(recId);
      return sendJson(res, 200, { ok: true, item: mapRecordRow(updated) });
    }

    return sendJson(res, 404, { ok: false, error: \`Route API introuvable : \${method} \${pathname}\` });
  } catch (err) {
    const status = Number(err?.status || 500);
    return sendJson(res, status, { ok: false, error: err?.message || "Erreur interne serveur." });
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(\`[DKD API SQLite] Serveur prêt sur http://127.0.0.1:\${PORT}\`);
});
`,

    "src/lib/apiClient.ts": `/**
 * Client API Full-Stack SQLite (DKD Studio Phase 6).
 * Le jeton de session Bearer reste strictement en mémoire JS (jamais en localStorage).
 */

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: "admin" | "user" | string;
  createdAt: string;
}

export interface PersistedRecord<T extends Record<string, any> = Record<string, any>> {
  id: string;
  userId: string;
  title: string;
  category: string;
  status: string;
  payload: T;
  createdAt: string;
  updatedAt: string;
}

let inMemorySessionToken: string | null = null;

export function setApiSessionToken(token: string | null) {
  inMemorySessionToken = token ? String(token).trim() : null;
}

export function getApiSessionToken(): string | null {
  return inMemorySessionToken;
}

export async function apiRequest<T = any>(
  path: string,
  options: { method?: string; body?: any } = {}
): Promise<T> {
  const cleanPath = path.startsWith("./api/")
    ? path
    : path.startsWith("/api/")
      ? \`.\${path}\`
      : \`./api/\${path.replace(/^\\/+/, "")}\`;

  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (inMemorySessionToken) {
    headers.Authorization = \`Bearer \${inMemorySessionToken}\`;
  }

  const res = await fetch(cleanPath, {
    method: options.method || "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const data = await res.json().catch(() => ({ ok: false, error: \`Erreur HTTP \${res.status}\` }));
  if (!res.ok || data?.ok === false) {
    throw new Error(data?.error || \`Erreur serveur (HTTP \${res.status})\`);
  }
  return data as T;
}

export async function apiHealth(): Promise<{ ok: boolean; database: string; usersCount: number; recordsCount: number }> {
  return apiRequest("./api/health");
}

export async function apiRegister(params: {
  name: string;
  email: string;
  password: string;
}): Promise<{ ok: boolean; token: string; user: AuthUser }> {
  const data = await apiRequest<{ ok: boolean; token: string; user: AuthUser }>("./api/auth/register", {
    method: "POST",
    body: params,
  });
  setApiSessionToken(data.token);
  return data;
}

export async function apiLogin(params: {
  email: string;
  password: string;
}): Promise<{ ok: boolean; token: string; user: AuthUser }> {
  const data = await apiRequest<{ ok: boolean; token: string; user: AuthUser }>("./api/auth/login", {
    method: "POST",
    body: params,
  });
  setApiSessionToken(data.token);
  return data;
}

export async function apiMe(): Promise<{ ok: boolean; user: AuthUser }> {
  return apiRequest("./api/auth/me");
}

export async function apiLogout(): Promise<void> {
  try {
    await apiRequest("./api/auth/logout", { method: "POST" });
  } finally {
    setApiSessionToken(null);
  }
}

export async function apiListRecords<T extends Record<string, any> = Record<string, any>>(params?: {
  category?: string;
  q?: string;
}): Promise<PersistedRecord<T>[]> {
  const qs = new URLSearchParams();
  if (params?.category) qs.set("category", params.category);
  if (params?.q) qs.set("q", params.q);
  const suffix = qs.toString() ? \`?\${qs.toString()}\` : "";
  const data = await apiRequest<{ ok: boolean; items: PersistedRecord<T>[] }>(\`./api/records\${suffix}\`);
  return data.items || [];
}

export async function apiCreateRecord<T extends Record<string, any> = Record<string, any>>(input: {
  title: string;
  category?: string;
  status?: string;
  payload?: T;
}): Promise<PersistedRecord<T>> {
  const data = await apiRequest<{ ok: boolean; item: PersistedRecord<T> }>("./api/records", {
    method: "POST",
    body: input,
  });
  return data.item;
}

export async function apiUpdateRecord<T extends Record<string, any> = Record<string, any>>(
  id: string,
  patch: Partial<{ title: string; category: string; status: string; payload: T }>
): Promise<PersistedRecord<T>> {
  const data = await apiRequest<{ ok: boolean; item: PersistedRecord<T> }>(\`./api/records/\${encodeURIComponent(id)}\`, {
    method: "PATCH",
    body: patch,
  });
  return data.item;
}

export async function apiDeleteRecord(id: string): Promise<void> {
  await apiRequest(\`./api/records/\${encodeURIComponent(id)}\`, { method: "DELETE" });
}
`,
  };
}

/**
 * Bloc d'instructions clair injecté dans le prompt de l'Agent lorsqu'un projet dispose
 * du vrai mini-backend API REST + SQLite (Phase 6).
 */
export function buildFullStackBackendPromptContext(): string {
  return `## BACKEND FULL-STACK API REST + SQLITE DÉJÀ ACTIF (PHASE 6)
Un vrai serveur backend Node.js 24 + SQLite (\`node:sqlite\`) tourne automatiquement sur \`./api/*\` avec les fichiers suivants DÉJÀ créés :
- \`server/db.mjs\` : base SQLite WAL persistante (\`/workspace/data/app.sqlite\`, tables \`users\`, \`sessions\`, \`records\`)
- \`server/auth.mjs\` : hachage \`scrypt\` + comparaison temps constant + sessions Bearer hachées SHA-256
- \`server/index.mjs\` : routes prêtes \`GET ./api/health\`, \`POST ./api/auth/register\`, \`POST ./api/auth/login\`, \`GET ./api/auth/me\`, \`POST ./api/auth/logout\`, \`GET/POST ./api/records\`, \`PATCH/DELETE ./api/records/:id\`
- \`src/lib/apiClient.ts\` : client typé prêt à importer (\`import { apiRegister, apiLogin, apiLogout, apiListRecords, apiCreateRecord, apiUpdateRecord, apiDeleteRecord, type AuthUser, type PersistedRecord } from "@/lib/apiClient";\`)

RÈGLES FULL-STACK OBLIGATOIRES :
1. Utilise \`@/lib/apiClient\` (qui appelle \`./api/...\`) pour l'inscription, la connexion et la sauvegarde réelle en SQLite. En cas d'erreur réseau/hors-aperçu, affiche un \`ToastBanner\` clair sans jamais planter l'UI.
2. Garde la page d'accueil / vue principale immédiatement riche, exploitable et démontrable au chargement (par exemple avec un bouton visible « Connexion / Créer un compte » ou une modal d'authentification qui débloque la sauvegarde SQLite, sans jamais bloquer l'écran sur une page vide).
3. Ne stocke JAMAIS le jeton de session dans \`localStorage\` ou \`sessionStorage\` : \`apiClient.ts\` le conserve déjà en mémoire de façon sécurisée.
4. Si tu ajoutes des routes SQL personnalisées dans \`server/index.mjs\`, utilise TOUJOURS des requêtes paramétrées (\`db.prepare("... WHERE id = ?").get(id)\`) et vérifie \`resolveUserFromRequest(req)\` avant toute écriture.`;
}
