/**
 * ============================================================================
 * PLUME STUDIO — SCHÉMA BASE DE DONNÉES CLOUDFLARE D1 (100 % CLOUD PAR COMPTE)
 * ============================================================================
 * Toutes les données utilisateur (projets, documents structurés, versions,
 * visuels R2, fichiers PDF/Word importés, conversations IA, notes de révision)
 * sont persistées en D1 + R2 sous `user_id` et comptabilisées dans le stockage
 * StudyCloud. Zéro donnée locale perdue entre appareils.
 */

const initializedPlumeDbs = new WeakSet<object>();

async function runQuiet(db: any, sql: string): Promise<void> {
  try {
    await db.prepare(sql).run();
  } catch (err: any) {
    const msg = String(err?.message || err || '').toLowerCase();
    if (!msg.includes('already exists') && !msg.includes('duplicate column')) {
      console.warn('[PlumeStudio Schema Warning]:', err?.message || err);
    }
  }
}

export async function ensurePlumeStudioSchema(db: any): Promise<void> {
  if (!db) return;
  if (initializedPlumeDbs.has(db)) return;

  const statements: string[] = [
    // 1. Projets Plume Studio (documents créatifs + PDF/Word importés)
    `CREATE TABLE IF NOT EXISTS plume_projects (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      title TEXT NOT NULL,
      subtitle TEXT DEFAULT '',
      category TEXT NOT NULL DEFAULT 'rapport',
      mode TEXT NOT NULL DEFAULT 'creative',
      page_count INTEGER NOT NULL DEFAULT 1,
      pinned INTEGER NOT NULL DEFAULT 0,
      file_name TEXT DEFAULT '',
      source_format TEXT DEFAULT '',
      r2_binary_key TEXT DEFAULT '',
      r2_binary_size INTEGER NOT NULL DEFAULT 0,
      r2_thumbnail_key TEXT DEFAULT '',
      thumbnail_url TEXT DEFAULT '',
      document_json TEXT DEFAULT '',
      active_version_id TEXT DEFAULT '',
      workspace_theme TEXT DEFAULT 'dark',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE INDEX IF NOT EXISTS idx_plume_proj_user ON plume_projects(user_id, updated_at DESC)`,

    // 2. Versions nommées d'un projet (ex: Version Soutenance 40p, Version Jury, Version Anglaise)
    `CREATE TABLE IF NOT EXISTS plume_project_versions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      project_id TEXT NOT NULL,
      label TEXT NOT NULL,
      description TEXT DEFAULT '',
      document_json TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE INDEX IF NOT EXISTS idx_plume_ver_proj ON plume_project_versions(user_id, project_id, created_at DESC)`,

    // 3. Visuels & médias générés / importés (stockés en R2 sous plume-studio/{user_id}/...)
    `CREATE TABLE IF NOT EXISTS plume_assets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      project_id TEXT NOT NULL,
      label TEXT DEFAULT '',
      prompt TEXT DEFAULT '',
      aspect_ratio TEXT DEFAULT '16:9',
      mime_type TEXT DEFAULT 'image/svg+xml',
      r2_key TEXT NOT NULL,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE INDEX IF NOT EXISTS idx_plume_assets_proj ON plume_assets(user_id, project_id, created_at DESC)`,

    // 4. Conversations IA par projet (historique synchronisé en D1)
    `CREATE TABLE IF NOT EXISTS plume_chat_messages (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      project_id TEXT NOT NULL,
      role TEXT NOT NULL,
      text TEXT NOT NULL,
      meta_json TEXT DEFAULT '{}',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE INDEX IF NOT EXISTS idx_plume_chat_proj ON plume_chat_messages(user_id, project_id, created_at ASC)`,

    // 5. Notes de révision / commentaires par projet
    `CREATE TABLE IF NOT EXISTS plume_notes (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      project_id TEXT NOT NULL,
      page_number INTEGER NOT NULL DEFAULT 1,
      content TEXT NOT NULL,
      resolved INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE INDEX IF NOT EXISTS idx_plume_notes_proj ON plume_notes(user_id, project_id, page_number ASC)`,

    // 5b. Artefacts compilés côté serveur (.pdf Chromium/LibreOffice + .docx OOXML Pro + rapport QA)
    `CREATE TABLE IF NOT EXISTS plume_compiled_artifacts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      project_id TEXT NOT NULL,
      format TEXT NOT NULL,
      engine TEXT NOT NULL DEFAULT 'edge',
      file_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      r2_key TEXT NOT NULL,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      qa_json TEXT DEFAULT '{}',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE INDEX IF NOT EXISTS idx_plume_compiled_proj ON plume_compiled_artifacts(user_id, project_id, format, created_at DESC)`,

    // 6. Enregistrement automatique dans ai_apps_registry pour le Tableau de bord Admin IA
    `INSERT OR IGNORE INTO ai_apps_registry (id, name, category, description, icon, is_active, is_builtin, sort_order)
     VALUES ('plume-studio', 'Plume Studio', 'Rédaction & Rapports IA', 'Studio professionnel de rédaction de rapports, mémoires, e-books, CV, certificats, romans et devis avec export PDF/Word.', 'PLUME', 1, 1, 10)`,
  ];

  for (const sql of statements) {
    await runQuiet(db, sql);
  }

  initializedPlumeDbs.add(db);
}

/**
 * Calcule l'espace de stockage réellement consommé par Plume Studio (R2 + D1)
 * pour la facturation et le quota stockage StudyCloud de l'utilisateur.
 */
export async function computePlumeStudioStorageForOwner(
  db: any,
  userId: string
): Promise<{ d1Bytes: number; r2Bytes: number; filesCount: number; rowsCount: number }> {
  if (!db || !userId) return { d1Bytes: 0, r2Bytes: 0, filesCount: 0, rowsCount: 0 };
  try {
    const [projRes, verRes, assetRes, chatRes, noteRes, compiledRes] = await Promise.all([
      db
        .prepare(
          `SELECT COUNT(*) as cnt,
            COALESCE(SUM(r2_binary_size), 0) as binBytes,
            COALESCE(SUM(CASE WHEN r2_binary_size > 0 THEN 1 ELSE 0 END), 0) as binFiles,
            COALESCE(SUM(LENGTH(COALESCE(title,'')) + LENGTH(COALESCE(subtitle,'')) + LENGTH(COALESCE(document_json,''))), 0) as textBytes
           FROM plume_projects WHERE user_id = ?`
        )
        .bind(userId)
        .first()
        .catch(() => ({ cnt: 0, binBytes: 0, binFiles: 0, textBytes: 0 })),
      db
        .prepare(
          `SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(COALESCE(label,'')) + LENGTH(COALESCE(description,'')) + LENGTH(COALESCE(document_json,''))), 0) as textBytes
           FROM plume_project_versions WHERE user_id = ?`
        )
        .bind(userId)
        .first()
        .catch(() => ({ cnt: 0, textBytes: 0 })),
      db
        .prepare(
          `SELECT COUNT(*) as cnt, COALESCE(SUM(size_bytes), 0) as r2Bytes,
            COALESCE(SUM(LENGTH(COALESCE(label,'')) + LENGTH(COALESCE(prompt,'')) + LENGTH(COALESCE(r2_key,''))), 0) as textBytes
           FROM plume_assets WHERE user_id = ?`
        )
        .bind(userId)
        .first()
        .catch(() => ({ cnt: 0, r2Bytes: 0, textBytes: 0 })),
      db
        .prepare(
          `SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(COALESCE(text,'')) + LENGTH(COALESCE(meta_json,''))), 0) as textBytes
           FROM plume_chat_messages WHERE user_id = ?`
        )
        .bind(userId)
        .first()
        .catch(() => ({ cnt: 0, textBytes: 0 })),
      db
        .prepare(
          `SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(COALESCE(content,''))), 0) as textBytes
           FROM plume_notes WHERE user_id = ?`
        )
        .bind(userId)
        .first()
        .catch(() => ({ cnt: 0, textBytes: 0 })),
      db
        .prepare(
          `SELECT COUNT(*) as cnt, COALESCE(SUM(size_bytes), 0) as r2Bytes,
            COALESCE(SUM(LENGTH(COALESCE(file_name,'')) + LENGTH(COALESCE(qa_json,'')) + LENGTH(COALESCE(r2_key,''))), 0) as textBytes
           FROM plume_compiled_artifacts WHERE user_id = ?`
        )
        .bind(userId)
        .first()
        .catch(() => ({ cnt: 0, r2Bytes: 0, textBytes: 0 })),
    ]);

    const r2Bytes =
      Number(projRes?.binBytes || 0) + Number(assetRes?.r2Bytes || 0) + Number(compiledRes?.r2Bytes || 0);
    const filesCount =
      Number(projRes?.binFiles || 0) + Number(assetRes?.cnt || 0) + Number(compiledRes?.cnt || 0);
    const rowsCount =
      Number(projRes?.cnt || 0) +
      Number(verRes?.cnt || 0) +
      Number(assetRes?.cnt || 0) +
      Number(chatRes?.cnt || 0) +
      Number(noteRes?.cnt || 0) +
      Number(compiledRes?.cnt || 0);
    const d1Bytes =
      Number(projRes?.textBytes || 0) +
      Number(verRes?.textBytes || 0) +
      Number(assetRes?.textBytes || 0) +
      Number(chatRes?.textBytes || 0) +
      Number(noteRes?.textBytes || 0) +
      Number(compiledRes?.textBytes || 0);

    return { d1Bytes, r2Bytes, filesCount, rowsCount };
  } catch {
    return { d1Bytes: 0, r2Bytes: 0, filesCount: 0, rowsCount: 0 };
  }
}
