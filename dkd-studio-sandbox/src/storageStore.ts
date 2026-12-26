/**
 * ============================================================================
 * DKD STUDIO — STOCKAGE ENTREPRISE R2 + INDEX D1 + QUOTA UTILISATEUR
 * ============================================================================
 * Architecture type Replit / Vercel / Lovable :
 *  - Cloudflare R2 stocke 100 % des fichiers de code, assets binaires (images),
 *    historique COMPLET des conversations IA et documents Planner — SANS AUCUNE
 *    limite artificielle à 1 Mo et SANS JAMAIS tronquer ni supprimer de fichiers.
 *  - Cloudflare D1 stocke l'index léger (métadonnées + pointeurs R2 + tailles
 *    exactes) pour des requêtes instantanées et une facturation stockage exacte.
 *  - Tous les octets (R2 + D1) sont vérifiés contre le quota du compte StudyCloud
 *    de l'utilisateur et comptabilisés dans « Mon stockage ».
 * ============================================================================
 */

export interface WorkspaceR2Keys {
  workspaceKey: string;
  chatKey: string;
  plannerKey: string;
  secretsKey: string;
  binariesPrefix: string;
}

export function buildUserWorkspaceR2Keys(userId: string, projectId: string): WorkspaceR2Keys {
  const safeUser = String(userId || "").replace(/\.\./g, "_").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80) || "user";
  const safeProj = String(projectId || "").replace(/\.\./g, "_").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64) || "project";
  const root = `dkd-studio-workspaces/${safeUser}/${safeProj}`;
  return {
    workspaceKey: `${root}/files.json`,
    chatKey: `${root}/chat.json`,
    plannerKey: `${root}/planner.html`,
    secretsKey: `${root}/secrets.json`,
    binariesPrefix: `${root}/binaries/`,
  };
}

let _schemaMigrated = false;

export async function ensureEnterpriseStudioSchema(db: D1Database): Promise<void> {
  if (_schemaMigrated) return;
  try {
    await db
      .prepare(`
        CREATE TABLE IF NOT EXISTS dkd_studio_projects (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          name TEXT NOT NULL,
          description TEXT DEFAULT '',
          template TEXT DEFAULT 'web-react',
          files_json TEXT NOT NULL DEFAULT '{}',
          size_bytes INTEGER DEFAULT 0,
          published_slug TEXT,
          published_url TEXT,
          is_published INTEGER DEFAULT 0,
          access_type TEXT DEFAULT 'public',
          access_key TEXT DEFAULT '',
          published_at TEXT,
          publish_history_json TEXT DEFAULT '[]',
          chat_history_json TEXT DEFAULT '[]',
          planner_html TEXT DEFAULT '',
          r2_workspace_key TEXT DEFAULT '',
          r2_chat_key TEXT DEFAULT '',
          r2_planner_key TEXT DEFAULT '',
          files_count INTEGER DEFAULT 0,
          r2_bytes INTEGER DEFAULT 0,
          d1_bytes INTEGER DEFAULT 0,
          chat_bytes INTEGER DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        )
      `)
      .run();

    const alterCols = [
      "ALTER TABLE dkd_studio_projects ADD COLUMN r2_workspace_key TEXT DEFAULT ''",
      "ALTER TABLE dkd_studio_projects ADD COLUMN r2_chat_key TEXT DEFAULT ''",
      "ALTER TABLE dkd_studio_projects ADD COLUMN r2_planner_key TEXT DEFAULT ''",
      "ALTER TABLE dkd_studio_projects ADD COLUMN files_count INTEGER DEFAULT 0",
      "ALTER TABLE dkd_studio_projects ADD COLUMN r2_bytes INTEGER DEFAULT 0",
      "ALTER TABLE dkd_studio_projects ADD COLUMN d1_bytes INTEGER DEFAULT 0",
      "ALTER TABLE dkd_studio_projects ADD COLUMN chat_bytes INTEGER DEFAULT 0",
    ];
    for (const sql of alterCols) {
      await db.prepare(sql).run().catch(() => {});
    }
    _schemaMigrated = true;
  } catch {
    // Non-bloquant si déjà migré
  }
}

export function formatStorageBytes(bytes: number): string {
  const b = Math.max(0, Number(bytes) || 0);
  if (b < 1024) return `${Math.round(b)} o`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} Ko`;
  if (b >= 1024 * 1024 * 1024) return `${(b / (1024 * 1024 * 1024)).toFixed(2)} Go`;
  return `${(b / (1024 * 1024)).toFixed(2)} Mo`;
}

/**
 * Vérifie en temps réel que le compte StudyCloud de l'utilisateur dispose d'assez
 * d'espace dans son forfait stockage avant d'écrire de nouveaux octets R2/D1.
 *
 * Source de vérité unique alignée à 100 % sur `worker/src/index.ts` (« Mon stockage ») :
 *  - `storage_global_config` (quota de bienvenue par défaut)
 *  - `user_storage_quotas` (`welcome_total_mb`, `paid_total_mb`, `bonus_total_mb`, `is_unlimited` + fallback `*_r2_mb + *_d1_mb`)
 *  - `storage_upgrade_requests` (extensions approuvées)
 *  - `active_subscriptions` (`product_type = 'storage'` : `granted_storage_mb`, `is_infinite`, `renewal_mode`, ou suspension)
 *  - `user_storage_usage` (`total_r2_compressed_bytes + total_d1_database_bytes` — table maîtresse de consommation)
 */
export async function checkUserStudyCloudStorageQuota(
  db: D1Database,
  userId: string,
  incomingDeltaBytes: number
): Promise<{
  allowed: boolean;
  usedBytes: number;
  limitBytes: number;
  remainingBytes?: number;
  isUnlimited?: boolean;
  error?: string;
}> {
  if (!db || !userId || userId === "default-user" || incomingDeltaBytes <= 0) {
    return { allowed: true, usedBytes: 0, limitBytes: 0, remainingBytes: 0 };
  }
  try {
    // 1. Lire en parallèle les vraies tables D1 (colonnes vérifiées contre le schéma live)
    const [globalCfg, quotaRow, usageRow, upgradeReqs, activeSub, latestSub]: any[] = await Promise.all([
      db
        .prepare(
          "SELECT default_welcome_total_mb, welcome_storage_mb, default_welcome_r2_mb, default_welcome_d1_mb FROM storage_global_config WHERE id IN ('global', 'default') ORDER BY updated_at DESC LIMIT 1"
        )
        .first()
        .catch(() => null),
      db
        .prepare(
          "SELECT welcome_total_mb, welcome_r2_mb, welcome_d1_mb, paid_total_mb, paid_r2_mb, paid_d1_mb, bonus_total_mb, bonus_r2_mb, bonus_d1_mb, is_unlimited, plan_name FROM user_storage_quotas WHERE user_id = ? LIMIT 1"
        )
        .bind(userId)
        .first(),
      db
        .prepare(
          "SELECT (COALESCE(total_r2_compressed_bytes, 0) + COALESCE(total_d1_database_bytes, 0)) AS totalBytes FROM user_storage_usage WHERE user_id = ? LIMIT 1"
        )
        .bind(userId)
        .first(),
      db
        .prepare(
          "SELECT COALESCE(SUM(additional_mb), 0) AS totalMb FROM storage_upgrade_requests WHERE user_id = ? AND status IN ('active', 'approved', 'completed')"
        )
        .bind(userId)
        .first()
        .catch(() => null),
      db
        .prepare(
          "SELECT status, granted_storage_mb, is_infinite, renewal_mode FROM active_subscriptions WHERE user_id = ? AND product_type = 'storage' AND status IN ('active', 'grace', 'trialing') ORDER BY updated_at DESC LIMIT 1"
        )
        .bind(userId)
        .first()
        .catch(() => null),
      db
        .prepare(
          "SELECT status, is_infinite, renewal_mode FROM active_subscriptions WHERE user_id = ? AND product_type = 'storage' ORDER BY updated_at DESC LIMIT 1"
        )
        .bind(userId)
        .first()
        .catch(() => null),
    ]);

    // 2. Configuration globale de bienvenue
    let globalWelcomeMb = 100.0;
    if (globalCfg) {
      const legacyGlobal =
        Number(globalCfg.default_welcome_r2_mb || 0) + Number(globalCfg.default_welcome_d1_mb || 0);
      const rawGlobal =
        globalCfg.default_welcome_total_mb ??
        globalCfg.welcome_storage_mb ??
        (legacyGlobal > 0 ? legacyGlobal : 100.0);
      if (Number.isFinite(Number(rawGlobal)) && Number(rawGlobal) >= 0) {
        globalWelcomeMb = Number(rawGlobal);
      }
    }

    // 3. Quota individuel (table user_storage_quotas)
    let welcomeMb = globalWelcomeMb;
    let paidMb = 0;
    let bonusMb = 0;
    let isUnlimited = false;

    if (quotaRow) {
      if (Number(quotaRow.is_unlimited || 0) === 1) {
        isUnlimited = true;
      }
      if (quotaRow.welcome_total_mb !== null && quotaRow.welcome_total_mb !== undefined) {
        welcomeMb = Math.max(0, Number(quotaRow.welcome_total_mb));
      } else {
        const legacyWelcome = Number(quotaRow.welcome_r2_mb || 0) + Number(quotaRow.welcome_d1_mb || 0);
        if (legacyWelcome > 0) welcomeMb = legacyWelcome;
      }

      if (quotaRow.paid_total_mb !== null && quotaRow.paid_total_mb !== undefined) {
        paidMb = Math.max(0, Number(quotaRow.paid_total_mb));
      } else {
        paidMb = Math.max(0, Number(quotaRow.paid_r2_mb || 0) + Number(quotaRow.paid_d1_mb || 0));
      }

      if (quotaRow.bonus_total_mb !== null && quotaRow.bonus_total_mb !== undefined) {
        bonusMb = Math.max(0, Number(quotaRow.bonus_total_mb));
      } else {
        bonusMb = Math.max(0, Number(quotaRow.bonus_r2_mb || 0) + Number(quotaRow.bonus_d1_mb || 0));
      }
    }

    // 4. Demandes d'extension payantes approuvées
    const reqMb = Math.max(0, Number(upgradeReqs?.totalMb || 0));
    if (reqMb > paidMb) {
      paidMb = reqMb;
    }

    // 5. Abonnements stockage actifs (Paystack / formules actives ou illimitées)
    if (activeSub) {
      const subMb = Math.max(0, Number(activeSub.granted_storage_mb || 0));
      if (subMb > paidMb) {
        paidMb = subMb;
      }
      if (
        Number(activeSub.is_infinite || 0) === 1 ||
        String(activeSub.renewal_mode || "").toLowerCase() === "infinite"
      ) {
        isUnlimited = true;
      }
    } else if (
      latestSub &&
      Number(latestSub.is_infinite || 0) !== 1 &&
      String(latestSub.renewal_mode || "").toLowerCase() !== "infinite" &&
      ["blocked", "cancelled"].includes(String(latestSub.status || "").toLowerCase())
    ) {
      // Abonnement stockage suspendu/résilié sans autre abonnement actif
      paidMb = 0;
    }

    const usedBytes = Math.max(0, Number(usageRow?.totalBytes || 0));
    const totalAllowedMb = welcomeMb + paidMb + bonusMb;
    const limitBytes = Math.round(totalAllowedMb * 1024 * 1024);

    if (isUnlimited) {
      return {
        allowed: true,
        usedBytes,
        limitBytes: Math.max(limitBytes, usedBytes + 1024 * 1024 * 1024),
        remainingBytes: Number.MAX_SAFE_INTEGER,
        isUnlimited: true,
      };
    }

    const remainingBytes = Math.max(0, limitBytes - usedBytes);
    if (limitBytes <= 0 || usedBytes >= limitBytes || usedBytes + incomingDeltaBytes > limitBytes) {
      const isAlreadyFull = limitBytes <= 0 || usedBytes >= limitBytes;
      const error = isAlreadyFull
        ? `Votre espace de stockage est plein (${formatStorageBytes(limitBytes)} atteints). Libérez de l'espace ou augmentez votre stockage dans « Mon stockage » pour continuer.`
        : `Espace de stockage StudyCloud insuffisant : ce contenu (${formatStorageBytes(incomingDeltaBytes)}) dépasse votre espace disponible (${formatStorageBytes(remainingBytes)} restants sur ${formatStorageBytes(limitBytes)}).`;
      return {
        allowed: false,
        usedBytes,
        limitBytes,
        remainingBytes,
        isUnlimited: false,
        error,
      };
    }

    return {
      allowed: true,
      usedBytes,
      limitBytes,
      remainingBytes,
      isUnlimited: false,
    };
  } catch (err) {
    console.warn("[checkUserStudyCloudStorageQuota] Erreur lecture D1 (fail-closed):", err);
    return {
      allowed: false,
      usedBytes: 0,
      limitBytes: 0,
      remainingBytes: 0,
      error: "Impossible de vérifier votre quota de stockage pour le moment. Réessayez dans quelques secondes.",
    };
  }
}

/**
 * Comptabilise immédiatement un nouvel objet binaire R2 (image / infographie IA)
 * dans la table maîtresse `user_storage_usage` (colonnes réelles du schéma D1).
 */
export async function recordUserR2StorageDelta(
  db: D1Database | undefined,
  userId: string,
  addedBytes: number
): Promise<void> {
  if (!db || !userId || !Number.isFinite(addedBytes) || addedBytes <= 0) return;
  const delta = Math.round(addedBytes);
  try {
    const cur: any = await db
      .prepare(
        "SELECT total_r2_compressed_bytes, total_original_bytes, total_files_count FROM user_storage_usage WHERE user_id = ? LIMIT 1"
      )
      .bind(userId)
      .first()
      .catch(() => null);
    const nextR2 = Math.max(0, Number(cur?.total_r2_compressed_bytes || 0)) + delta;
    const nextOrig = Math.max(0, Number(cur?.total_original_bytes || 0)) + delta;
    const nextCount = Math.max(0, Number(cur?.total_files_count || 0)) + 1;

    await db
      .prepare(`
        INSERT INTO user_storage_usage (
          user_id,
          total_original_bytes,
          total_original_formatted,
          total_r2_compressed_bytes,
          total_r2_formatted,
          total_files_count,
          updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(user_id) DO UPDATE SET
          total_original_bytes = COALESCE(user_storage_usage.total_original_bytes, 0) + ?,
          total_original_formatted = ?,
          total_r2_compressed_bytes = COALESCE(user_storage_usage.total_r2_compressed_bytes, 0) + ?,
          total_r2_formatted = ?,
          total_files_count = COALESCE(user_storage_usage.total_files_count, 0) + 1,
          updated_at = CURRENT_TIMESTAMP
      `)
      .bind(
        userId,
        nextOrig,
        formatStorageBytes(nextOrig),
        nextR2,
        formatStorageBytes(nextR2),
        nextCount,
        delta,
        formatStorageBytes(nextOrig),
        delta,
        formatStorageBytes(nextR2)
      )
      .run();
  } catch (err) {
    console.warn("[recordUserR2StorageDelta] Impossible de mettre à jour user_storage_usage:", err);
  }
}

/**
 * Décrémente immédiatement `user_storage_usage` lorsqu'un ou plusieurs visuels R2
 * sont supprimés (suppression d'un fichier ou d'une conversation), sans jamais descendre sous 0.
 */
export async function decrementUserR2StorageDelta(
  db: D1Database | undefined,
  userId: string,
  removedBytes: number,
  removedFilesCount = 1
): Promise<void> {
  if (!db || !userId || !Number.isFinite(removedBytes) || removedBytes <= 0) return;
  const delta = Math.round(removedBytes);
  const filesDelta = Math.max(0, Math.round(Number(removedFilesCount) || 0));
  try {
    const cur: any = await db
      .prepare(
        "SELECT total_r2_compressed_bytes, total_original_bytes, total_files_count FROM user_storage_usage WHERE user_id = ? LIMIT 1"
      )
      .bind(userId)
      .first()
      .catch(() => null);
    if (!cur) return;
    const nextR2 = Math.max(0, Number(cur.total_r2_compressed_bytes || 0) - delta);
    const nextOrig = Math.max(0, Number(cur.total_original_bytes || 0) - delta);
    const nextCount = Math.max(0, Number(cur.total_files_count || 0) - filesDelta);

    await db
      .prepare(`
        UPDATE user_storage_usage
        SET total_original_bytes = ?,
            total_original_formatted = ?,
            total_r2_compressed_bytes = ?,
            total_r2_formatted = ?,
            total_files_count = ?,
            updated_at = CURRENT_TIMESTAMP
        WHERE user_id = ?
      `)
      .bind(
        nextOrig,
        formatStorageBytes(nextOrig),
        nextR2,
        formatStorageBytes(nextR2),
        nextCount,
        userId
      )
      .run()
      .catch(() => {});
  } catch {
    // Non-bloquant
  }
}

let _creationVisualAssetsTableReady = false;

/**
 * Table D1 maîtresse recensant tous les visuels/schémas R2 privés du Menu de Création
 * (`users/{userId}/creation-visuals/...`) afin qu'ils soient 100 % comptabilisés dans
 * le quota stockage de chaque utilisateur et purgés proprement à la suppression.
 */
export async function ensureCreationVisualAssetsTable(db: D1Database | undefined): Promise<void> {
  if (!db || _creationVisualAssetsTableReady) return;
  try {
    await db
      .prepare(`
        CREATE TABLE IF NOT EXISTS creation_visual_assets (
          r2_key TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          conversation_id TEXT NOT NULL,
          file_id TEXT NOT NULL,
          size_bytes INTEGER NOT NULL DEFAULT 0,
          mime_type TEXT DEFAULT 'image/jpeg',
          created_at INTEGER NOT NULL
        )
      `)
      .run();
    await db
      .prepare(
        "CREATE INDEX IF NOT EXISTS idx_creation_visual_assets_user_conv ON creation_visual_assets(user_id, conversation_id, file_id)"
      )
      .run()
      .catch(() => {});
    _creationVisualAssetsTableReady = true;
  } catch {
    // Non-bloquant
  }
}

/**
 * Charge 100 % des fichiers d'un projet (R2 prioritaire sans limite 1 Mo, fallback D1 legacy).
 */
export async function loadProjectFilesFromR2OrD1(
  bucket: R2Bucket | undefined,
  row: any | null
): Promise<Record<string, string>> {
  if (!row) return {};
  if (bucket && row.r2_workspace_key) {
    try {
      const obj = await bucket.get(String(row.r2_workspace_key));
      if (obj) {
        const parsed = JSON.parse(await obj.text());
        if (parsed && typeof parsed === "object" && Object.keys(parsed).length > 0) {
          return parsed;
        }
      }
    } catch {}
  }
  if (row.files_json) {
    try {
      const parsed = JSON.parse(String(row.files_json));
      if (parsed && typeof parsed === "object") return parsed;
    } catch {}
  }
  return {};
}

/**
 * Charge 100 % des conversations IA d'un projet (R2 prioritaire sans troncature, fallback D1 legacy).
 */
export async function loadProjectChatFromR2OrD1(
  bucket: R2Bucket | undefined,
  row: any | null
): Promise<any[]> {
  if (!row) return [];
  if (bucket && row.r2_chat_key) {
    try {
      const obj = await bucket.get(String(row.r2_chat_key));
      if (obj) {
        const parsed = JSON.parse(await obj.text());
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
  }
  if (row.chat_history_json) {
    try {
      const parsed = JSON.parse(String(row.chat_history_json));
      if (Array.isArray(parsed)) return parsed;
    } catch {}
  }
  return [];
}

/**
 * Compte la taille réelle en octets des assets binaires stockés sur R2 pour ce projet.
 */
export async function measureProjectBinariesBytesInR2(
  bucket: R2Bucket | undefined,
  binariesPrefix: string
): Promise<number> {
  if (!bucket || !binariesPrefix) return 0;
  let total = 0;
  let cursor: string | undefined;
  try {
    do {
      const listed = await bucket.list({ prefix: binariesPrefix, cursor, limit: 500 });
      for (const obj of listed.objects || []) {
        total += Number(obj.size || 0);
      }
      cursor = listed.truncated ? listed.cursor : undefined;
    } while (cursor);
  } catch {}
  return total;
}

/**
 * Met à jour le résumé unifié dans `dkd_studio_users` (clé unique `sc_ide_<userId>`)
 * et incrémente `users.storage_used_bytes` de façon cohérente avec `worker/src/index.ts`.
 */
export async function syncUnifiedStudioStorageSummary(db: D1Database, userId: string): Promise<void> {
  if (!db || !userId) return;
  try {
    const [projStats, siteStats, jobStats]: any[] = await Promise.all([
      db
        .prepare(`
          SELECT
            COUNT(*) AS cnt,
            COALESCE(SUM(COALESCE(r2_bytes, 0) + COALESCE(d1_bytes, 0)), 0) AS totalTracked,
            COALESCE(SUM(size_bytes), 0) AS legacyTotal
          FROM dkd_studio_projects
          WHERE user_id = ?
        `)
        .bind(userId)
        .first()
        .catch(() => ({ cnt: 0, totalTracked: 0, legacyTotal: 0 })),
      db
        .prepare(`SELECT COUNT(*) AS cnt, COALESCE(SUM(size_bytes), 0) AS totalBytes FROM dkd_studio_published_sites WHERE user_id = ? AND is_active = 1`)
        .bind(userId)
        .first()
        .catch(() => ({ cnt: 0, totalBytes: 0 })),
      db
        .prepare(`
          SELECT COALESCE(SUM(
            LENGTH(COALESCE(prompt, '')) + LENGTH(COALESCE(plan_json, '')) +
            LENGTH(COALESCE(activities_json, '')) + LENGTH(COALESCE(terminal_json, '')) +
            LENGTH(COALESCE(summary, ''))
          ), 0) AS jobBytes
          FROM dkd_studio_agent_jobs
          WHERE user_id = ?
        `)
        .bind(userId)
        .first()
        .catch(() => ({ jobBytes: 0 })),
    ]);

    const projBytes = Math.max(Number(projStats?.totalTracked || 0), Number(projStats?.legacyTotal || 0));
    const totalBytes = projBytes + Number(siteStats?.totalBytes || 0) + Number(jobStats?.jobBytes || 0);
    const studioKey = `sc_ide_${userId}`;

    // Nettoyer l'ancienne clé dupliquée `sc_<userId>` si présente pour éviter tout double comptage
    const legacyKey = `sc_${userId.toLowerCase().replace(/[^a-z0-9]/g, "_").slice(0, 20)}`;
    if (legacyKey !== studioKey) {
      await db
        .prepare("DELETE FROM dkd_studio_users WHERE studio_username = ? AND studycloud_user_id = ?")
        .bind(legacyKey, userId)
        .run()
        .catch(() => {});
    }

    await db
      .prepare(`
        INSERT INTO dkd_studio_users (studio_username, studycloud_user_id, display_name, workspaces_count, blueprints_count, outputs_count, approx_storage_bytes, updated_at)
        VALUES (?, ?, 'DKD Studio IDE', ?, 0, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(studio_username) DO UPDATE SET
          studycloud_user_id = excluded.studycloud_user_id,
          workspaces_count = excluded.workspaces_count,
          outputs_count = excluded.outputs_count,
          approx_storage_bytes = excluded.approx_storage_bytes,
          updated_at = CURRENT_TIMESTAMP
      `)
      .bind(studioKey, userId, Number(projStats?.cnt || 0), Number(siteStats?.cnt || 0), totalBytes)
      .run()
      .catch(() => {});
  } catch {}
}

/**
 * Persiste immédiatement une édition ou suppression unitaire (PUT/DELETE /file, PUT /mcp, PUT /hooks)
 * dans R2 + D1 afin que l'agent (et un redémarrage à froid) voie toujours la dernière version.
 */
export async function persistSingleFileDeltaToR2AndD1(params: {
  db: D1Database;
  bucket: R2Bucket | undefined;
  userId: string;
  projectId: string;
  existingRow: any | null;
  path: string;
  content?: string;
  deleted?: boolean;
}): Promise<{ ok: boolean; filesCount: number; sizeBytes: number }> {
  const { db, bucket, userId, projectId, existingRow, path, content = "", deleted = false } = params;
  const cleanPath = String(path || "").replace(/\\/g, "/").replace(/^\/+/, "").trim();
  const baseName = cleanPath.split("/").pop() || "";
  if (
    !db ||
    !userId ||
    !projectId ||
    !cleanPath ||
    cleanPath.includes("..") ||
    baseName === ".env" ||
    (baseName.startsWith(".env.") && !baseName.endsWith(".example") && !baseName.endsWith(".sample"))
  ) {
    return { ok: false, filesCount: 0, sizeBytes: 0 };
  }
  try {
    await ensureEnterpriseStudioSchema(db);
    const currentFiles = await loadProjectFilesFromR2OrD1(bucket, existingRow);
    const nextFiles: Record<string, string> = { ...currentFiles };
    if (deleted) {
      delete nextFiles[cleanPath];
    } else {
      nextFiles[cleanPath] = String(content);
    }

    const keys = buildUserWorkspaceR2Keys(userId, projectId);
    const enc = new TextEncoder();
    const filesJson = JSON.stringify(nextFiles);
    const filesBytes = enc.encode(filesJson).byteLength;
    const filesCount = Object.keys(nextFiles).length;
    const now = new Date().toISOString();

    const prevFilesBytes = enc.encode(JSON.stringify(currentFiles)).byteLength;
    const deltaBytes = Math.max(0, filesBytes - prevFilesBytes);
    if (!deleted && deltaBytes > 0) {
      const quota = await checkUserStudyCloudStorageQuota(db, userId, deltaBytes);
      if (!quota.allowed) {
        return { ok: false, filesCount: Object.keys(currentFiles).length, sizeBytes: prevFilesBytes };
      }
    }

    let r2WorkspaceKey = existingRow?.r2_workspace_key ? String(existingRow.r2_workspace_key) : "";
    let d1FilesCol = "{}";
    if (bucket) {
      await bucket.put(keys.workspaceKey, filesJson, {
        httpMetadata: { contentType: "application/json; charset=utf-8" },
      });
      r2WorkspaceKey = keys.workspaceKey;
    } else {
      d1FilesCol = filesJson;
    }

    const chatBytes = Math.max(0, Number(existingRow?.chat_bytes || 0));
    const prevR2Total = Math.max(0, Number(existingRow?.r2_bytes || existingRow?.size_bytes || 0));
    const nonCodeBytes = Math.max(chatBytes, prevR2Total - prevFilesBytes);
    const nextTotalBytes = Math.max(0, filesBytes + nonCodeBytes);

    if (existingRow) {
      await db
        .prepare(
          `UPDATE dkd_studio_projects
           SET files_json = ?, r2_workspace_key = ?, files_count = ?, r2_bytes = ?, size_bytes = ?, updated_at = ?
           WHERE id = ? AND user_id = ?`
        )
        .bind(d1FilesCol, r2WorkspaceKey, filesCount, nextTotalBytes, nextTotalBytes, now, projectId, userId)
        .run()
        .catch(() => {});
    }
    await syncUnifiedStudioStorageSummary(db, userId);
    return { ok: true, filesCount, sizeBytes: nextTotalBytes };
  } catch {
    return { ok: false, filesCount: 0, sizeBytes: 0 };
  }
}

export interface ProjectSecretEntry {
  key: string;
  value: string;
  updatedAt: string;
}

const RESERVED_SYSTEM_ENV_KEYS = new Set([
  "PATH",
  "HOME",
  "SHELL",
  "USER",
  "PWD",
  "TMPDIR",
  "TERM",
  "CI",
  "PORT",
  "HOST",
  "API_PORT",
  "DB_PATH",
  "NODE_ENV",
  "NODE_OPTIONS",
  "LD_PRELOAD",
  "LD_LIBRARY_PATH",
  "NPM_CONFIG_AUDIT",
  "NPM_CONFIG_FUND",
]);

export function validateAndNormalizeSecrets(
  rawEntries: unknown
): { ok: true; entries: ProjectSecretEntry[] } | { ok: false; error: string } {
  if (!Array.isArray(rawEntries)) {
    return { ok: false, error: "Format de variables d'environnement invalide (tableau attendu)." };
  }
  if (rawEntries.length > 50) {
    return { ok: false, error: "Maximum 50 variables d'environnement par projet." };
  }
  const now = new Date().toISOString();
  const byKey = new Map<string, ProjectSecretEntry>();
  for (const item of rawEntries) {
    if (!item || typeof item !== "object") continue;
    const rawKey = String((item as any).key || "").trim().toUpperCase();
    if (!rawKey) continue;
    if (!/^[A-Z_][A-Z0-9_]{0,63}$/.test(rawKey)) {
      return {
        ok: false,
        error: `Nom de variable invalide « ${rawKey} » (lettres majuscules, chiffres et _ uniquement).`,
      };
    }
    if (RESERVED_SYSTEM_ENV_KEYS.has(rawKey)) {
      return {
        ok: false,
        error: `La variable système « ${rawKey} » est réservée et ne peut pas être écrasée.`,
      };
    }
    const rawVal = String((item as any).value ?? "");
    if (rawVal.includes("\0")) {
      return { ok: false, error: `Caractère nul interdit dans la valeur de ${rawKey}.` };
    }
    if (rawVal.length > 4096) {
      return { ok: false, error: `La valeur de ${rawKey} dépasse la limite de 4 Ko.` };
    }
    byKey.set(rawKey, {
      key: rawKey,
      value: rawVal.replace(/\r?\n/g, " "),
      updatedAt: typeof (item as any).updatedAt === "string" && (item as any).updatedAt ? (item as any).updatedAt : now,
    });
  }
  return { ok: true, entries: Array.from(byKey.values()).sort((a, b) => a.key.localeCompare(b.key)) };
}

export function formatDotEnvContent(entries: ProjectSecretEntry[]): string {
  if (!entries || entries.length === 0) return "";
  const lines = [
    "# Variables d'environnement gérées par DKD Studio (ne jamais commiter sur Git)",
  ];
  for (const e of entries) {
    const escaped = String(e.value ?? "")
      .replace(/\\/g, "\\\\")
      .replace(/"/g, '\\"')
      .replace(/\$/g, "\\$");
    lines.push(`${e.key}="${escaped}"`);
  }
  return lines.join("\n") + "\n";
}

export async function loadProjectSecretsFromR2(
  bucket: R2Bucket | undefined,
  userId: string,
  projectId: string
): Promise<ProjectSecretEntry[]> {
  if (!bucket || !userId || !projectId) return [];
  try {
    const { secretsKey } = buildUserWorkspaceR2Keys(userId, projectId);
    const obj = await bucket.get(secretsKey);
    if (!obj) return [];
    const parsed = JSON.parse(await obj.text());
    const validated = validateAndNormalizeSecrets(parsed?.entries || parsed);
    return validated.ok ? validated.entries : [];
  } catch {
    return [];
  }
}

export async function saveProjectSecretsToR2(
  bucket: R2Bucket | undefined,
  userId: string,
  projectId: string,
  entries: ProjectSecretEntry[]
): Promise<void> {
  if (!bucket || !userId || !projectId) return;
  const { secretsKey } = buildUserWorkspaceR2Keys(userId, projectId);
  if (entries.length === 0) {
    await bucket.delete(secretsKey).catch(() => {});
    return;
  }
  await bucket.put(
    secretsKey,
    JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), entries }),
    { httpMetadata: { contentType: "application/json; charset=utf-8" } }
  );
}
