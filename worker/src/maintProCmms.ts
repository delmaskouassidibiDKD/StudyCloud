/**
 * StudyCloud Maintenance (MaintPro) — Extensions CMMS/EAM additives (Cahier des charges v1.0)
 * - Zéro perte de données : uniquement CREATE TABLE IF NOT EXISTS + ALTER TABLE ADD COLUMN idempotents
 * - Domaines : Sites/Hiérarchie, Demandes d'Intervention (DI -> OT), Maintenance Préventive & Compteurs,
 *   Inspections & Rondes, Fournisseurs, Mouvements de Stock transactionnels, Documents Techniques (GED R2),
 *   Tableaux 3D synchronisés D1, Journal d'Audit append-only, Alertes, KPIs, QR public contrôlé, Lia Maintenance (IA)
 */

import {
  ASSET_CRITICALITIES,
  DOC_CATEGORIES,
  INSPECTION_STATUSES,
  MAX_DOCUMENT_BYTES,
  PM_TRIGGER_TYPES,
  REQUEST_STATUSES,
  TASK_PRIORITIES,
  buildMaintProSignedMediaUrl,
  clampNum,
  cleanStr,
  computeMaintProKpis,
  decodeBase64DataUrlSafe,
  isSafeUserR2Key,
  readJsonBodyLimited,
  safeDecodeSegment,
  sanitizeCsvImportStr,
  sanitizeIsoDate,
  sanitizeWorkboardPayload,
  validateEnum,
  validateTechnicalDocumentStrict,
} from './maintProSecurity';
import { handleMaintProAiRoutes } from './maintProAi';

export type OwnedRefTable = 'mp_assets' | 'mp_sites' | 'mp_suppliers' | 'mp_tasks' | 'mp_team_members';

export interface CmmsRouteContext {
  db: any;
  rawEnv: any;
  origin: string;
  baseUrl: string;
  jwtSecret: string;
  userId: string;
  workshopId: string;
  actorName: string;
  jsonResponse: (data: any, status?: number, origin?: string) => Response;
  errorResponse: (message: string, status?: number, origin?: string) => Response;
  enforceQuota: (incomingBytes: number) => Promise<Response | null>;
  syncBillingStorage: () => void;
  getPrimaryBucket: () => any;
  deleteR2KeySafe: (key: string | null | undefined) => Promise<void>;
  generateId: (prefix: string) => string;
  estimateJsonBytes: (val: any) => number;
  safeJsonParse: <T>(raw: any, fallback: T) => T;
  verifyOwnedRef: (table: OwnedRefTable, id: string | null | undefined) => Promise<boolean>;
}

const upgradedCmmsDbs = new WeakSet<object>();

async function ensureColumn(db: any, table: string, column: string, definition: string): Promise<void> {
  try {
    const info = await db.prepare(`PRAGMA table_info(${table})`).all();
    const exists = (info?.results || []).some((c: any) => String(c.name || '').toLowerCase() === column.toLowerCase());
    if (!exists) {
      await db.prepare(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`).run();
    }
  } catch {
    // Ignore if already added concurrently
  }
}

export async function ensureMaintProCmmsSchema(db: any): Promise<void> {
  if (!db || upgradedCmmsDbs.has(db)) return;

  // 1. Nouvelles tables additives (aucune modification destructive des 11 tables existantes)
  const newTables = [
    `CREATE TABLE IF NOT EXISTS mp_sites (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      workshop_id TEXT NOT NULL,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      building TEXT NOT NULL DEFAULT '',
      zone TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      manager_name TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (workshop_id) REFERENCES mp_workshops(id) ON DELETE CASCADE
    )`,
    `CREATE INDEX IF NOT EXISTS idx_mp_sites_user ON mp_sites(user_id, created_at DESC)`,

    `CREATE TABLE IF NOT EXISTS mp_requests (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      workshop_id TEXT NOT NULL,
      number TEXT NOT NULL,
      site_id TEXT DEFAULT NULL,
      asset_id TEXT DEFAULT NULL,
      asset_name TEXT NOT NULL DEFAULT '',
      location TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'Panne mécanique',
      priority TEXT NOT NULL DEFAULT 'NORMALE',
      status TEXT NOT NULL DEFAULT 'SOUMISE',
      requester_name TEXT NOT NULL DEFAULT '',
      requester_contact TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT 'WEB',
      decision_note TEXT NOT NULL DEFAULT '',
      converted_task_id TEXT DEFAULT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (workshop_id) REFERENCES mp_workshops(id) ON DELETE CASCADE
    )`,
    `CREATE INDEX IF NOT EXISTS idx_mp_requests_user ON mp_requests(user_id, status, created_at DESC)`,

    `CREATE TABLE IF NOT EXISTS mp_pm_plans (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      workshop_id TEXT NOT NULL,
      code TEXT NOT NULL,
      title TEXT NOT NULL,
      site_id TEXT DEFAULT NULL,
      asset_id TEXT DEFAULT NULL,
      asset_name TEXT NOT NULL DEFAULT '',
      trigger_type TEXT NOT NULL DEFAULT 'CALENDAIRE',
      interval_days INTEGER NOT NULL DEFAULT 30,
      meter_unit TEXT NOT NULL DEFAULT 'heures',
      meter_threshold REAL NOT NULL DEFAULT 0,
      current_meter REAL NOT NULL DEFAULT 0,
      condition_metric TEXT NOT NULL DEFAULT '',
      condition_threshold TEXT NOT NULL DEFAULT '',
      estimated_minutes INTEGER NOT NULL DEFAULT 60,
      assigned_tech_id TEXT DEFAULT NULL,
      checklist_json TEXT NOT NULL DEFAULT '[]',
      next_due_date TEXT NOT NULL,
      last_triggered_at INTEGER DEFAULT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      notes TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (workshop_id) REFERENCES mp_workshops(id) ON DELETE CASCADE
    )`,
    `CREATE INDEX IF NOT EXISTS idx_mp_pm_plans_user ON mp_pm_plans(user_id, active, next_due_date)`,

    `CREATE TABLE IF NOT EXISTS mp_inspections (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      workshop_id TEXT NOT NULL,
      code TEXT NOT NULL,
      title TEXT NOT NULL,
      site_id TEXT DEFAULT NULL,
      asset_id TEXT DEFAULT NULL,
      asset_name TEXT NOT NULL DEFAULT '',
      inspector_name TEXT NOT NULL DEFAULT '',
      scheduled_date TEXT NOT NULL,
      completed_at INTEGER DEFAULT NULL,
      status TEXT NOT NULL DEFAULT 'PLANIFIEE',
      items_json TEXT NOT NULL DEFAULT '[]',
      summary TEXT NOT NULL DEFAULT '',
      linked_request_id TEXT DEFAULT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (workshop_id) REFERENCES mp_workshops(id) ON DELETE CASCADE
    )`,
    `CREATE INDEX IF NOT EXISTS idx_mp_inspections_user ON mp_inspections(user_id, scheduled_date DESC)`,

    `CREATE TABLE IF NOT EXISTS mp_suppliers (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      workshop_id TEXT NOT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Pièces détachées',
      contact_name TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      lead_time_days INTEGER NOT NULL DEFAULT 3,
      contract_ref TEXT NOT NULL DEFAULT '',
      rating INTEGER NOT NULL DEFAULT 4,
      notes TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (workshop_id) REFERENCES mp_workshops(id) ON DELETE CASCADE
    )`,
    `CREATE INDEX IF NOT EXISTS idx_mp_suppliers_user ON mp_suppliers(user_id, created_at DESC)`,

    `CREATE TABLE IF NOT EXISTS mp_stock_movements (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      workshop_id TEXT NOT NULL,
      stock_part_id TEXT NOT NULL,
      part_name TEXT NOT NULL DEFAULT '',
      part_reference TEXT NOT NULL DEFAULT '',
      movement_type TEXT NOT NULL DEFAULT 'AJUSTEMENT',
      delta REAL NOT NULL,
      quantity_after REAL NOT NULL,
      unit_cost_fcfa REAL NOT NULL DEFAULT 0,
      task_id TEXT DEFAULT NULL,
      technician_name TEXT NOT NULL DEFAULT '',
      reason TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (stock_part_id) REFERENCES mp_stock_parts(id) ON DELETE CASCADE
    )`,
    `CREATE INDEX IF NOT EXISTS idx_mp_stock_mvt_user ON mp_stock_movements(user_id, created_at DESC)`,

    `CREATE TABLE IF NOT EXISTS mp_documents (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      workshop_id TEXT NOT NULL,
      title TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'NOTICE',
      asset_id TEXT DEFAULT NULL,
      asset_name TEXT NOT NULL DEFAULT '',
      task_id TEXT DEFAULT NULL,
      version_number INTEGER NOT NULL DEFAULT 1,
      file_name TEXT NOT NULL,
      r2_key TEXT NOT NULL,
      mime_type TEXT NOT NULL DEFAULT 'application/pdf',
      size_bytes INTEGER NOT NULL DEFAULT 0,
      uploaded_by TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (workshop_id) REFERENCES mp_workshops(id) ON DELETE CASCADE
    )`,
    `CREATE INDEX IF NOT EXISTS idx_mp_documents_user ON mp_documents(user_id, created_at DESC)`,

    `CREATE TABLE IF NOT EXISTS mp_audit_events (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      workshop_id TEXT NOT NULL,
      actor_name TEXT NOT NULL DEFAULT '',
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL DEFAULT '',
      summary TEXT NOT NULL,
      meta_json TEXT NOT NULL DEFAULT '{}',
      created_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    )`,
    `CREATE INDEX IF NOT EXISTS idx_mp_audit_user ON mp_audit_events(user_id, created_at DESC)`,

    `CREATE TABLE IF NOT EXISTS mp_workboards (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL UNIQUE,
      workshop_id TEXT NOT NULL,
      payload_json TEXT NOT NULL DEFAULT '{}',
      size_bytes INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (workshop_id) REFERENCES mp_workshops(id) ON DELETE CASCADE
    )`,

    `CREATE TABLE IF NOT EXISTS mp_rate_limits (
      key TEXT PRIMARY KEY,
      count INTEGER NOT NULL DEFAULT 0,
      window_start INTEGER NOT NULL
    )`,

    `CREATE TABLE IF NOT EXISTS mp_notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      workshop_id TEXT NOT NULL,
      alert_key TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'INFO',
      category TEXT NOT NULL DEFAULT 'GENERAL',
      title TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '',
      section TEXT NOT NULL DEFAULT 'dashboard',
      entity_id TEXT DEFAULT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      UNIQUE(user_id, alert_key),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (workshop_id) REFERENCES mp_workshops(id) ON DELETE CASCADE
    )`,
    `CREATE INDEX IF NOT EXISTS idx_mp_notifications_user ON mp_notifications(user_id, updated_at DESC)`,

    `CREATE TABLE IF NOT EXISTS mp_ai_conversations (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      workshop_id TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT 'Nouvelle discussion',
      model_id TEXT NOT NULL DEFAULT '@cf/google/gemma-4-26b-a4b-it',
      message_count INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (workshop_id) REFERENCES mp_workshops(id) ON DELETE CASCADE
    )`,
    `CREATE INDEX IF NOT EXISTS idx_mp_ai_conv_user ON mp_ai_conversations(user_id, updated_at DESC)`,

    `CREATE TABLE IF NOT EXISTS mp_ai_messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      model_id TEXT NOT NULL DEFAULT '',
      model_label TEXT NOT NULL DEFAULT '',
      provider TEXT NOT NULL DEFAULT '',
      sources_json TEXT NOT NULL DEFAULT '[]',
      draft_json TEXT NOT NULL DEFAULT 'null',
      data_limits_json TEXT NOT NULL DEFAULT '[]',
      uncertainty TEXT NOT NULL DEFAULT 'FAIBLE',
      blocked_by_safety INTEGER NOT NULL DEFAULT 0,
      tokens_used INTEGER NOT NULL DEFAULT 0,
      credits_used REAL NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (conversation_id) REFERENCES mp_ai_conversations(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    )`,
    `CREATE INDEX IF NOT EXISTS idx_mp_ai_msg_conv ON mp_ai_messages(conversation_id, user_id, created_at ASC)`,
  ];

  await db.batch(newTables.map((sql) => db.prepare(sql)));

  // 2. Colonnes additives sûres sur les tables existantes (compatibilité totale 100%)
  await Promise.all([
    ensureColumn(db, 'mp_assets', 'site_id', "TEXT DEFAULT NULL"),
    ensureColumn(db, 'mp_assets', 'parent_asset_id', "TEXT DEFAULT NULL"),
    ensureColumn(db, 'mp_assets', 'criticality', "TEXT NOT NULL DEFAULT 'B'"),
    ensureColumn(db, 'mp_assets', 'commissioning_date', "TEXT NOT NULL DEFAULT ''"),
    ensureColumn(db, 'mp_assets', 'warranty_until', "TEXT NOT NULL DEFAULT ''"),
    ensureColumn(db, 'mp_assets', 'acquisition_cost_fcfa', "REAL NOT NULL DEFAULT 0"),
    ensureColumn(db, 'mp_assets', 'supplier_id', "TEXT DEFAULT NULL"),
    ensureColumn(db, 'mp_assets', 'qr_token', "TEXT DEFAULT NULL"),
    ensureColumn(db, 'mp_assets', 'archived_at', "INTEGER DEFAULT NULL"),

    ensureColumn(db, 'mp_tasks', 'work_order_number', "TEXT NOT NULL DEFAULT ''"),
    ensureColumn(db, 'mp_tasks', 'maintenance_type', "TEXT NOT NULL DEFAULT 'CORRECTIF'"),
    ensureColumn(db, 'mp_tasks', 'site_id', "TEXT DEFAULT NULL"),
    ensureColumn(db, 'mp_tasks', 'request_id', "TEXT DEFAULT NULL"),
    ensureColumn(db, 'mp_tasks', 'plan_id', "TEXT DEFAULT NULL"),
    ensureColumn(db, 'mp_tasks', 'symptom', "TEXT NOT NULL DEFAULT ''"),
    ensureColumn(db, 'mp_tasks', 'root_cause', "TEXT NOT NULL DEFAULT ''"),
    ensureColumn(db, 'mp_tasks', 'resolution_notes', "TEXT NOT NULL DEFAULT ''"),
    ensureColumn(db, 'mp_tasks', 'validated_by', "TEXT DEFAULT NULL"),
    ensureColumn(db, 'mp_tasks', 'validated_at', "INTEGER DEFAULT NULL"),
    ensureColumn(db, 'mp_tasks', 'labor_cost_fcfa', "REAL NOT NULL DEFAULT 0"),
    ensureColumn(db, 'mp_tasks', 'parts_cost_fcfa', "REAL NOT NULL DEFAULT 0"),

    ensureColumn(db, 'mp_team_members', 'site_id', "TEXT DEFAULT NULL"),
    ensureColumn(db, 'mp_team_members', 'email', "TEXT NOT NULL DEFAULT ''"),
    ensureColumn(db, 'mp_team_members', 'hourly_rate_fcfa', "REAL NOT NULL DEFAULT 0"),
    ensureColumn(db, 'mp_team_members', 'skills_json', "TEXT NOT NULL DEFAULT '[]'"),
    ensureColumn(db, 'mp_team_members', 'certifications_json', "TEXT NOT NULL DEFAULT '[]'"),

    ensureColumn(db, 'mp_stock_parts', 'site_id', "TEXT DEFAULT NULL"),
    ensureColumn(db, 'mp_stock_parts', 'supplier_id', "TEXT DEFAULT NULL"),
    ensureColumn(db, 'mp_stock_parts', 'unit', "TEXT NOT NULL DEFAULT 'unité'"),

    ensureColumn(db, 'mp_workshops', 'annual_budget_fcfa', "REAL NOT NULL DEFAULT 0"),
    ensureColumn(db, 'mp_workshops', 'notifications_enabled', "INTEGER NOT NULL DEFAULT 1"),
    ensureColumn(db, 'mp_workshops', 'dismissed_alerts_json', "TEXT NOT NULL DEFAULT '[]'"),

    ensureColumn(db, 'mp_ai_messages', 'actions_json', "TEXT NOT NULL DEFAULT '[]'"),
    ensureColumn(db, 'mp_ai_messages', 'web_sources_json', "TEXT NOT NULL DEFAULT '[]'"),
    ensureColumn(db, 'mp_ai_messages', 'attachments_json', "TEXT NOT NULL DEFAULT '[]'"),
    ensureColumn(db, 'mp_ai_messages', 'followups_json', "TEXT NOT NULL DEFAULT '[]'"),
  ]);

  try {
    await db
      .prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_mp_assets_qr_token ON mp_assets(qr_token) WHERE qr_token IS NOT NULL')
      .run();
  } catch {
    // Index peut déjà exister ou SQLite sans index partiel
    try {
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_mp_assets_qr_token_idx ON mp_assets(qr_token)').run();
    } catch {}
  }

  upgradedCmmsDbs.add(db);
}

/**
 * Rate limiting D1 atomique (ON CONFLICT DO UPDATE ... RETURNING) — anti-TOCTOU.
 * Supporte `failClosed = true` pour les routes publiques non authentifiées (QR).
 */
export async function checkMaintProRateLimit(
  db: any,
  key: string,
  limit: number,
  windowSec = 60,
  failClosed = false
): Promise<{ allowed: boolean; remaining: number; retryAfterSec: number }> {
  try {
    const nowSec = Math.floor(Date.now() / 1000);
    const row: any = await db
      .prepare(
        `INSERT INTO mp_rate_limits (key, count, window_start) VALUES (?, 1, ?)
         ON CONFLICT(key) DO UPDATE SET
           count = CASE WHEN ? - mp_rate_limits.window_start >= ? THEN 1 ELSE mp_rate_limits.count + 1 END,
           window_start = CASE WHEN ? - mp_rate_limits.window_start >= ? THEN ? ELSE mp_rate_limits.window_start END
         RETURNING count, window_start`
      )
      .bind(key, nowSec, nowSec, windowSec, nowSec, windowSec, nowSec)
      .first();

    // Nettoyage opportuniste des fenêtres expirées (> 2h) pour éviter toute croissance infinie
    if (nowSec % 67 === 0) {
      db.prepare('DELETE FROM mp_rate_limits WHERE window_start < ?').bind(nowSec - 7200).run().catch(() => {});
    }

    const currentCount = Number(row?.count ?? 1);
    const winStart = Number(row?.window_start ?? nowSec);
    if (currentCount > limit) {
      const retryAfterSec = Math.max(1, windowSec - (nowSec - winStart));
      return { allowed: false, remaining: 0, retryAfterSec };
    }
    return { allowed: true, remaining: Math.max(0, limit - currentCount), retryAfterSec: windowSec };
  } catch {
    if (failClosed) {
      return { allowed: false, remaining: 0, retryAfterSec: windowSec };
    }
    return { allowed: true, remaining: limit, retryAfterSec: windowSec };
  }
}

/**
 * Journalisation append-only immuable dans mp_audit_events (aucune route UPDATE/DELETE exposée).
 */
export async function logMaintProAudit(
  db: any,
  params: {
    userId: string;
    workshopId: string;
    actorName: string;
    action: string;
    entityType: string;
    entityId?: string;
    summary: string;
    meta?: Record<string, any>;
  }
): Promise<void> {
  try {
    const rand = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
    const id = `aud_${Date.now().toString(36)}_${rand}`;
    await db
      .prepare(
        `INSERT INTO mp_audit_events (
          id, user_id, workshop_id, actor_name, action, entity_type, entity_id, summary, meta_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        params.userId,
        params.workshopId,
        cleanStr(params.actorName, 120),
        cleanStr(params.action, 60),
        cleanStr(params.entityType, 60),
        cleanStr(params.entityId || '', 100),
        cleanStr(params.summary, 300),
        JSON.stringify(params.meta || {}).slice(0, 2000),
        Date.now()
      )
      .run();
  } catch {
    // Audit logging should never crash a valid committed action
  }
}

/**
 * Calcule les alertes opérationnelles réelles depuis les données D1 du tenant (§17).
 */
export function computeMaintProAlerts(data: {
  assets: any[];
  tasks: any[];
  pmPlans: any[];
  requests: any[];
  stockParts: any[];
  team: any[];
  todayIso?: string;
}): Array<{
  id: string;
  severity: 'CRITIQUE' | 'ATTENTION' | 'INFO';
  category: 'PANNE' | 'RETARD' | 'PREVENTIF' | 'STOCK' | 'DEMANDE' | 'HABILITATION';
  title: string;
  detail: string;
  section: string;
  entityId?: string;
}> {
  const todayIso = data.todayIso || new Date().toISOString().slice(0, 10);
  const soonIso = new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10);
  const alerts: Array<{
    id: string;
    severity: 'CRITIQUE' | 'ATTENTION' | 'INFO';
    category: 'PANNE' | 'RETARD' | 'PREVENTIF' | 'STOCK' | 'DEMANDE' | 'HABILITATION';
    title: string;
    detail: string;
    section: string;
    entityId?: string;
  }> = [];

  for (const a of data.assets || []) {
    if (a.status === 'A_LARRET' && !a.archivedAt) {
      alerts.push({
        id: `al_asset_${a.id}`,
        severity: 'CRITIQUE',
        category: 'PANNE',
        title: `Équipement à l’arrêt : ${a.name}`,
        detail: `${a.code} · ${a.location || 'Emplacement non renseigné'}`,
        section: 'assets',
        entityId: a.id,
      });
    }
  }

  for (const t of data.tasks || []) {
    if (t.status !== 'RESOLUE' && t.status !== 'CLOTUREE' && t.status !== 'ANNULEE') {
      if (t.dueDate && t.dueDate < todayIso) {
        alerts.push({
          id: `al_overdue_${t.id}`,
          severity: t.priority === 'URGENTE' ? 'CRITIQUE' : 'ATTENTION',
          category: 'RETARD',
          title: `OT en retard : ${t.title}`,
          detail: `${t.assetName} · Échéance ${t.dueDate}`,
          section: 'schedule',
          entityId: t.id,
        });
      }
    }
  }

  for (const p of data.pmPlans || []) {
    if (p.active && p.nextDueDate && p.nextDueDate <= todayIso) {
      alerts.push({
        id: `al_pm_${p.id}`,
        severity: 'ATTENTION',
        category: 'PREVENTIF',
        title: `Préventif à déclencher : ${p.title}`,
        detail: `${p.assetName || p.code} · Échéance ${p.nextDueDate}`,
        section: 'preventive',
        entityId: p.id,
      });
    }
  }

  for (const r of data.requests || []) {
    if (r.status === 'SOUMISE' || r.status === 'A_QUALIFIER') {
      alerts.push({
        id: `al_req_${r.id}`,
        severity: r.priority === 'URGENTE' ? 'CRITIQUE' : 'INFO',
        category: 'DEMANDE',
        title: `DI à qualifier (${r.number}) : ${r.title}`,
        detail: `${r.assetName || r.location || 'Site'} · par ${r.requesterName || 'Demandeur'}`,
        section: 'requests',
        entityId: r.id,
      });
    }
  }

  for (const s of data.stockParts || []) {
    if (Number(s.quantity || 0) <= Number(s.minQuantity || 0)) {
      alerts.push({
        id: `al_stk_${s.id}`,
        severity: Number(s.quantity || 0) === 0 ? 'CRITIQUE' : 'ATTENTION',
        category: 'STOCK',
        title: `${Number(s.quantity || 0) === 0 ? 'Rupture de stock' : 'Seuil mini atteint'} : ${s.name}`,
        detail: `Réf. ${s.reference} · Restant : ${s.quantity} (seuil ${s.minQuantity})`,
        section: 'vouchers',
        entityId: s.id,
      });
    }
  }

  for (const m of data.team || []) {
    const certs = Array.isArray(m.certifications) ? m.certifications : [];
    for (const c of certs) {
      if (c?.expiresAt && String(c.expiresAt) <= soonIso) {
        alerts.push({
          id: `al_cert_${m.id}_${c.name || 'c'}`,
          severity: String(c.expiresAt) < todayIso ? 'CRITIQUE' : 'ATTENTION',
          category: 'HABILITATION',
          title: `Habilitation ${String(c.expiresAt) < todayIso ? 'expirée' : 'à renouveler'} : ${m.name}`,
          detail: `${c.name || 'Habilitation'} · Échéance ${c.expiresAt}`,
          section: 'team',
          entityId: m.id,
        });
      }
    }
  }

  const order = { CRITIQUE: 0, ATTENTION: 1, INFO: 2 };
  return alerts.sort((a, b) => order[a.severity] - order[b.severity]).slice(0, 40);
}

/**
 * Synchronise les alertes actives avec la table D1 `mp_notifications` (100 % base de données,
 * respect des suppressions par l'utilisateur via `dismissed_alerts_json` et comptabilisé dans le stockage).
 */
export async function syncAndLoadMaintProNotifications(params: {
  db: any;
  userId: string;
  workshopId: string;
  notificationsEnabled: boolean;
  dismissedAlertsJson: any;
  liveAlerts: Array<{
    id: string;
    severity: 'CRITIQUE' | 'ATTENTION' | 'INFO';
    category: string;
    title: string;
    detail: string;
    section: string;
    entityId?: string;
  }>;
}) {
  const { db, userId, workshopId, notificationsEnabled, liveAlerts } = params;
  let dismissedList: string[] = [];
  try {
    const raw =
      typeof params.dismissedAlertsJson === 'string'
        ? JSON.parse(params.dismissedAlertsJson)
        : Array.isArray(params.dismissedAlertsJson)
        ? params.dismissedAlertsJson
        : [];
    if (Array.isArray(raw)) {
      dismissedList = raw.map((x) => cleanStr(x, 120)).filter(Boolean).slice(0, 120);
    }
  } catch {
    dismissedList = [];
  }

  const liveKeySet = new Set(liveAlerts.map((a) => a.id));
  // Nettoyer automatiquement les clés masquées dont la panne/alerte a été résolue entre-temps
  const prunedDismissed = dismissedList.filter((k) => liveKeySet.has(k));
  if (prunedDismissed.length !== dismissedList.length) {
    await db
      .prepare('UPDATE mp_workshops SET dismissed_alerts_json = ? WHERE user_id = ?')
      .bind(JSON.stringify(prunedDismissed), userId)
      .run()
      .catch(() => {});
  }
  const dismissedSet = new Set(prunedDismissed);

  if (!notificationsEnabled) {
    return { alerts: [], dismissedCount: prunedDismissed.length };
  }

  const activeAlerts = liveAlerts.filter((a) => !dismissedSet.has(a.id));
  const existingRows = await db
    .prepare('SELECT id, alert_key FROM mp_notifications WHERE user_id = ?')
    .bind(userId)
    .all()
    .catch(() => ({ results: [] }));
  const existingByKey = new Map<string, string>(
    (existingRows.results || []).map((r: any) => [String(r.alert_key), String(r.id)])
  );

  const now = Date.now();
  const stmts: any[] = [];
  const activeKeySet = new Set(activeAlerts.map((a) => a.id));

  // Supprimer les notifications devenues obsolètes (résolues ou masquées)
  for (const [k, rowId] of existingByKey.entries()) {
    if (!activeKeySet.has(k)) {
      stmts.push(db.prepare('DELETE FROM mp_notifications WHERE id = ? AND user_id = ?').bind(rowId, userId));
    }
  }

  // Insérer ou mettre à jour les notifications actives en D1
  for (const a of activeAlerts) {
    const rowId = existingByKey.get(a.id) || `ntf_${a.id}`;
    stmts.push(
      db
        .prepare(
          `INSERT INTO mp_notifications (
            id, user_id, workshop_id, alert_key, severity, category, title, detail, section, entity_id, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(user_id, alert_key) DO UPDATE SET
            severity = excluded.severity,
            category = excluded.category,
            title = excluded.title,
            detail = excluded.detail,
            section = excluded.section,
            entity_id = excluded.entity_id,
            updated_at = excluded.updated_at`
        )
        .bind(
          rowId,
          userId,
          workshopId,
          a.id,
          a.severity,
          a.category,
          cleanStr(a.title, 200),
          cleanStr(a.detail, 260),
          a.section,
          a.entityId || null,
          now,
          now
        )
    );
  }

  if (stmts.length > 0) {
    await db.batch(stmts).catch(() => {});
  }

  const persisted = await db
    .prepare('SELECT * FROM mp_notifications WHERE user_id = ? ORDER BY updated_at DESC LIMIT 40')
    .bind(userId)
    .all()
    .catch(() => ({ results: [] }));

  const order: Record<string, number> = { CRITIQUE: 0, ATTENTION: 1, INFO: 2 };
  const alerts = (persisted.results || [])
    .map((r: any) => ({
      id: String(r.id),
      alertKey: String(r.alert_key || r.id),
      severity: (r.severity === 'CRITIQUE' || r.severity === 'ATTENTION' ? r.severity : 'INFO') as
        | 'CRITIQUE'
        | 'ATTENTION'
        | 'INFO',
      category: String(r.category || 'GENERAL'),
      title: String(r.title || ''),
      detail: String(r.detail || ''),
      section: String(r.section || 'dashboard'),
      entityId: r.entity_id || undefined,
      createdAt: new Date(Number(r.created_at) || now).toISOString(),
    }))
    .sort((a: any, b: any) => (order[a.severity] ?? 2) - (order[b.severity] ?? 2));

  return { alerts, dismissedCount: prunedDismissed.length };
}

/**
 * Routes publiques/contrôlées QR code (avant auth stricte JWT) :
 * - GET /api/maintpro/qr/:token : expose UNIQUEMENT une fiche simplifiée autorisée (jamais de coûts, emails ni données sensibles)
 * - POST /api/maintpro/qr/:token/request : soumet une demande d'intervention contrôlée & rate-limitée
 */
export async function handlePublicQrRoutes(
  request: Request,
  path: string,
  method: string,
  deps: {
    db: any;
    origin: string;
    jsonResponse: (data: any, status?: number, origin?: string) => Response;
    errorResponse: (message: string, status?: number, origin?: string) => Response;
    ensureTables?: () => Promise<void>;
    checkStorageQuota?: (userId: string, incomingBytes?: number) => Promise<{ allowed: boolean; error?: string }>;
  }
): Promise<Response | null> {
  const qrLookup = /^\/api\/maintpro\/qr\/([^/]+)$/.exec(path);
  const qrReport = /^\/api\/maintpro\/qr\/([^/]+)\/request$/.exec(path);
  if (!qrLookup && !qrReport) return null;

  if (deps.ensureTables) await deps.ensureTables();
  await ensureMaintProCmmsSchema(deps.db);

  const clientIp =
    request.headers.get('cf-connecting-ip') ||
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'unknown';
  const ipLimit = qrReport && method === 'POST' ? 5 : 30;
  const rl = await checkMaintProRateLimit(deps.db, `qr:${method}:${clientIp}`, ipLimit, 60, true);
  if (!rl.allowed) {
    return deps.errorResponse('Trop de requêtes QR. Réessayez dans une minute.', 429, deps.origin);
  }

  const rawToken = qrLookup ? qrLookup[1] : qrReport![1];
  const token = safeDecodeSegment(rawToken);
  if (!token || !/^[a-f0-9]{24,64}$/i.test(token)) {
    return deps.errorResponse('Jeton QR invalide.', 400, deps.origin);
  }

  const asset: any = await deps.db
    .prepare(
      `SELECT id, user_id, workshop_id, code, name, category, location, status, site_id
       FROM mp_assets WHERE qr_token = ? AND archived_at IS NULL LIMIT 1`
    )
    .bind(token)
    .first();

  if (!asset) {
    return deps.errorResponse('Équipement QR introuvable ou inactif.', 404, deps.origin);
  }

  if (qrLookup && method === 'GET') {
    return deps.jsonResponse(
      {
        success: true,
        asset: {
          code: asset.code,
          name: asset.name,
          category: asset.category,
          location: asset.location,
          status: asset.status,
        },
      },
      200,
      deps.origin
    );
  }

  if (qrReport && method === 'POST') {
    // Double verrou anti-spam : par jeton QR (5 / 10 min) et par atelier (20 / heure), fail-closed
    const tokRl = await checkMaintProRateLimit(deps.db, `qr_tok:${token.slice(0, 24)}`, 5, 600, true);
    if (!tokRl.allowed) {
      return deps.errorResponse('Trop de signalements récents sur cet équipement. Patientez quelques minutes.', 429, deps.origin);
    }
    const tenantRl = await checkMaintProRateLimit(deps.db, `qr_uid:${asset.user_id}`, 20, 3600, true);
    if (!tenantRl.allowed) {
      return deps.errorResponse('Limite horaire de signalements QR atteinte pour cet atelier.', 429, deps.origin);
    }

    // Plafond strict de demandes QR ouvertes non traitées (anti-flood quota)
    const openQrRow: any = await deps.db
      .prepare("SELECT COUNT(*) as cnt FROM mp_requests WHERE user_id = ? AND source = 'QR' AND status IN ('SOUMISE', 'A_QUALIFIER')")
      .bind(asset.user_id)
      .first();
    if (Number(openQrRow?.cnt || 0) >= 25) {
      return deps.errorResponse('La file de signalements QR est temporairement pleine. Contactez le chef maintenance.', 429, deps.origin);
    }

    const parsedBody = await readJsonBodyLimited(request, 16 * 1024);
    if (!parsedBody.ok) {
      return deps.errorResponse(parsedBody.error, parsedBody.status, deps.origin);
    }
    const body = parsedBody.data;
    const title = cleanStr(body.title, 180);
    const requesterName = cleanStr(body.requesterName, 100);
    if (!title || !requesterName) {
      return deps.errorResponse('Nom du demandeur et description du problème requis.', 400, deps.origin);
    }

    if (deps.checkStorageQuota) {
      const qCheck = await deps.checkStorageQuota(asset.user_id, 2048);
      if (!qCheck.allowed) {
        return deps.errorResponse('Espace atelier temporairement plein. Contactez le responsable maintenance.', 503, deps.origin);
      }
    }

    const now = Date.now();
    const rand = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
    const id = `req_${now.toString(36)}_${rand}`;
    const receiptRef = `QR-${rand.slice(0, 6).toUpperCase()}`;
    // Un signalement QR anonyme ne peut jamais forcer 'URGENTE' directement (max HAUTE avant qualification chef)
    const rawPrio = String(body.priority || '').trim().toUpperCase();
    const priority = rawPrio === 'NORMALE' ? 'NORMALE' : 'HAUTE';

    await deps.db
      .prepare(
        `INSERT INTO mp_requests (
          id, user_id, workshop_id, number, site_id, asset_id, asset_name, location,
          title, description, category, priority, status, requester_name, requester_contact,
          source, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SOUMISE', ?, ?, 'QR', ?, ?)`
      )
      .bind(
        id,
        asset.user_id,
        asset.workshop_id,
        receiptRef,
        asset.site_id || null,
        asset.id,
        asset.name,
        asset.location || '',
        title,
        cleanStr(body.description, 1200),
        cleanStr(body.category || 'Signalement QR', 80),
        priority,
        requesterName,
        cleanStr(body.requesterContact, 80),
        now,
        now
      )
      .run();

    await logMaintProAudit(deps.db, {
      userId: asset.user_id,
      workshopId: asset.workshop_id,
      actorName: `${requesterName} (QR)`,
      action: 'REQUEST_CREATED_QR',
      entityType: 'request',
      entityId: id,
      summary: `Signalement QR ${receiptRef} sur ${asset.code} : ${title}`,
    });

    return deps.jsonResponse({ success: true, receipt: receiptRef }, 201, deps.origin);
  }

  return null;
}

/**
 * Routeur authentifié pour toutes les nouvelles routes CMMS/EAM.
 */
export async function handleMaintProCmmsRoutes(
  request: Request,
  url: URL,
  path: string,
  method: string,
  ctx: CmmsRouteContext
): Promise<Response | null> {
  const {
    db,
    origin,
    baseUrl,
    jwtSecret,
    userId,
    workshopId,
    actorName,
    jsonResponse,
    errorResponse,
    enforceQuota,
    syncBillingStorage,
    getPrimaryBucket,
    deleteR2KeySafe,
    generateId,
    estimateJsonBytes,
    safeJsonParse,
    verifyOwnedRef,
  } = ctx;

  // --------------------------------------------------------------------------
  // 1. SITES & EMPLACEMENTS (/api/maintpro/sites)
  // --------------------------------------------------------------------------
  if (path === '/api/maintpro/sites' && method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as any;
    const name = cleanStr(body.name, 120);
    if (!name) return errorResponse('Nom du site requis.', 400, origin);
    const quotaErr = await enforceQuota(estimateJsonBytes(body));
    if (quotaErr) return quotaErr;

    const id = generateId('sit');
    const now = Date.now();
    const countRow: any = await db.prepare('SELECT COUNT(*) as cnt FROM mp_sites WHERE user_id = ?').bind(userId).first();
    const code = cleanStr(body.code, 40).toUpperCase() || `SITE-${String(Number(countRow?.cnt || 0) + 1).padStart(2, '0')}`;

    await db
      .prepare(
        `INSERT INTO mp_sites (id, user_id, workshop_id, code, name, building, zone, address, manager_name, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        userId,
        workshopId,
        code,
        name,
        cleanStr(body.building, 100),
        cleanStr(body.zone, 100),
        cleanStr(body.address, 220),
        cleanStr(body.managerName, 100),
        now,
        now
      )
      .run();

    await logMaintProAudit(db, {
      userId,
      workshopId,
      actorName,
      action: 'SITE_CREATED',
      entityType: 'site',
      entityId: id,
      summary: `Site créé : ${code} — ${name}`,
    });
    syncBillingStorage();
    return jsonResponse(
      {
        success: true,
        id,
        item: {
          id,
          code,
          name,
          building: cleanStr(body.building, 100),
          zone: cleanStr(body.zone, 100),
          address: cleanStr(body.address, 220),
          managerName: cleanStr(body.managerName, 100),
        },
      },
      201,
      origin
    );
  }

  const siteMatch = /^\/api\/maintpro\/sites\/([^/]+)$/.exec(path);
  if (siteMatch) {
    const siteId = safeDecodeSegment(siteMatch[1]);
    if (!siteId) return errorResponse('Identifiant site invalide.', 400, origin);

    if (method === 'PUT') {
      const existing: any = await db.prepare('SELECT * FROM mp_sites WHERE id = ? AND user_id = ?').bind(siteId, userId).first();
      if (!existing) return errorResponse('Site introuvable.', 404, origin);
      const body = (await request.json().catch(() => ({}))) as any;
      const quotaErr = await enforceQuota(estimateJsonBytes(body));
      if (quotaErr) return quotaErr;

      await db
        .prepare(
          `UPDATE mp_sites SET code = ?, name = ?, building = ?, zone = ?, address = ?, manager_name = ?, updated_at = ?
           WHERE id = ? AND user_id = ?`
        )
        .bind(
          cleanStr(body.code ?? existing.code, 40).toUpperCase() || existing.code,
          cleanStr(body.name ?? existing.name, 120) || existing.name,
          cleanStr(body.building ?? existing.building, 100),
          cleanStr(body.zone ?? existing.zone, 100),
          cleanStr(body.address ?? existing.address, 220),
          cleanStr(body.managerName ?? existing.manager_name, 100),
          Date.now(),
          siteId,
          userId
        )
        .run();
      syncBillingStorage();
      return jsonResponse({ success: true }, 200, origin);
    }

    if (method === 'DELETE') {
      await db.prepare('UPDATE mp_assets SET site_id = NULL WHERE site_id = ? AND user_id = ?').bind(siteId, userId).run();
      await db.prepare('DELETE FROM mp_sites WHERE id = ? AND user_id = ?').bind(siteId, userId).run();
      await logMaintProAudit(db, {
        userId,
        workshopId,
        actorName,
        action: 'SITE_DELETED',
        entityType: 'site',
        entityId: siteId,
        summary: `Site supprimé (${siteId})`,
      });
      syncBillingStorage();
      return jsonResponse({ success: true }, 200, origin);
    }
  }

  // --------------------------------------------------------------------------
  // 2. DEMANDES D'INTERVENTION (DI) + CONVERSION EN ORDRE DE TRAVAIL (OT)
  // --------------------------------------------------------------------------
  if (path === '/api/maintpro/requests' && method === 'POST') {
    const parsed = await readJsonBodyLimited(request, 64 * 1024);
    if (!parsed.ok) return errorResponse(parsed.error, parsed.status, origin);
    const body = parsed.data;
    const title = cleanStr(body.title, 200);
    if (!title) return errorResponse('Objet de la demande requis.', 400, origin);
    const quotaErr = await enforceQuota(estimateJsonBytes(body));
    if (quotaErr) return quotaErr;

    const siteId = body.siteId ? cleanStr(body.siteId, 100) : null;
    if (siteId && !(await verifyOwnedRef('mp_sites', siteId))) {
      return errorResponse('Site associé introuvable.', 400, origin);
    }

    let assetId: string | null = body.assetId && body.assetId !== 'custom' ? cleanStr(body.assetId, 100) : null;
    let assetName = cleanStr(body.assetName, 160);
    if (assetId) {
      const ownedAsset: any = await db.prepare('SELECT id, name FROM mp_assets WHERE id = ? AND user_id = ?').bind(assetId, userId).first();
      if (!ownedAsset) return errorResponse('Équipement associé introuvable.', 400, origin);
      if (!assetName) assetName = ownedAsset.name;
    }

    const id = generateId('req');
    const now = Date.now();
    const countRow: any = await db.prepare('SELECT COUNT(*) as cnt FROM mp_requests WHERE user_id = ?').bind(userId).first();
    const number = `DI-${new Date().getFullYear()}-${String(Number(countRow?.cnt || 0) + 1).padStart(4, '0')}`;
    const status = validateEnum(body.status, REQUEST_STATUSES, 'SOUMISE');
    const priority = validateEnum(body.priority, TASK_PRIORITIES, 'NORMALE');

    await db
      .prepare(
        `INSERT INTO mp_requests (
          id, user_id, workshop_id, number, site_id, asset_id, asset_name, location,
          title, description, category, priority, status, requester_name, requester_contact,
          source, decision_note, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'WEB', '', ?, ?)`
      )
      .bind(
        id,
        userId,
        workshopId,
        number,
        siteId,
        assetId,
        assetName,
        cleanStr(body.location, 140),
        title,
        cleanStr(body.description, 2000),
        cleanStr(body.category || 'Correctif', 80),
        priority,
        status,
        cleanStr(body.requesterName || actorName, 120),
        cleanStr(body.requesterContact, 80),
        now,
        now
      )
      .run();

    await logMaintProAudit(db, {
      userId,
      workshopId,
      actorName,
      action: 'REQUEST_CREATED',
      entityType: 'request',
      entityId: id,
      summary: `DI ${number} créée : ${title}`,
    });
    syncBillingStorage();
    return jsonResponse(
      {
        success: true,
        id,
        item: {
          id,
          number,
          siteId: body.siteId || undefined,
          assetId: assetId || undefined,
          assetName,
          location: cleanStr(body.location, 140),
          title,
          description: cleanStr(body.description, 2000),
          category: cleanStr(body.category || 'Correctif', 80),
          priority,
          status,
          requesterName: cleanStr(body.requesterName || actorName, 120),
          requesterContact: cleanStr(body.requesterContact, 80),
          source: 'WEB',
          decisionNote: '',
          createdAt: new Date(now).toISOString(),
        },
      },
      201,
      origin
    );
  }

  const reqConvertMatch = /^\/api\/maintpro\/requests\/([^/]+)\/convert$/.exec(path);
  if (reqConvertMatch && method === 'POST') {
    const reqId = safeDecodeSegment(reqConvertMatch[1]);
    if (!reqId) return errorResponse('Identifiant demande invalide.', 400, origin);

    const existing: any = await db
      .prepare('SELECT * FROM mp_requests WHERE id = ? AND user_id = ?')
      .bind(reqId, userId)
      .first();
    if (!existing) return errorResponse('Demande introuvable.', 404, origin);
    if (existing.converted_task_id) {
      return errorResponse('Cette demande a déjà été convertie en ordre de travail.', 409, origin);
    }

    const parsed = await readJsonBodyLimited(request, 64 * 1024);
    if (!parsed.ok) return errorResponse(parsed.error, parsed.status, origin);
    const body = parsed.data;
    const quotaErr = await enforceQuota(estimateJsonBytes(body) + 512);
    if (quotaErr) return quotaErr;

    const taskId = generateId('tsk');
    const now = Date.now();
    const todayIso = new Date().toISOString().slice(0, 10);
    const taskCountRow: any = await db.prepare('SELECT COUNT(*) as cnt FROM mp_tasks WHERE user_id = ?').bind(userId).first();
    const woNumber = `OT-${new Date().getFullYear()}-${String(Number(taskCountRow?.cnt || 0) + 1).padStart(4, '0')}`;
    const priority = validateEnum(body.priority ?? existing.priority, TASK_PRIORITIES, 'NORMALE');
    const scheduledDate = sanitizeIsoDate(body.scheduledDate, todayIso);
    const dueDate = sanitizeIsoDate(body.dueDate, scheduledDate);
    const rawTechIds = Array.isArray(body.technicianIds)
      ? body.technicianIds.slice(0, 15).map((x: any) => cleanStr(x, 80)).filter(Boolean)
      : [];
    const techIds: string[] = [];
    for (const tid of rawTechIds) {
      if (await verifyOwnedRef('mp_team_members', tid)) techIds.push(tid);
    }
    const assetId = existing.asset_id || 'custom';
    const assetName = existing.asset_name || existing.location || 'Équipement à préciser';

    const batchStmts = [
      db
        .prepare(
          `INSERT INTO mp_tasks (
            id, user_id, workshop_id, work_order_number, maintenance_type, site_id, request_id,
            asset_id, asset_name, scheduled_date, due_date, title, description, symptom,
            priority, status, technician_ids_json, hse_checks_json, created_at, updated_at
          ) VALUES (?, ?, ?, ?, 'CORRECTIF', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'A_FAIRE', ?, '{}', ?, ?)`
        )
        .bind(
          taskId,
          userId,
          workshopId,
          woNumber,
          existing.site_id || null,
          reqId,
          assetId,
          assetName,
          scheduledDate,
          dueDate,
          existing.title,
          cleanStr(body.description ?? existing.description, 2000),
          cleanStr(existing.description, 500),
          priority,
          JSON.stringify(techIds),
          now,
          now
        ),
      db
        .prepare(
          `UPDATE mp_requests SET status = 'CONVERTIE', converted_task_id = ?, decision_note = ?, updated_at = ?
           WHERE id = ? AND user_id = ?`
        )
        .bind(taskId, cleanStr(body.decisionNote || `Convertie en ${woNumber}`, 300), now, reqId, userId),
    ];

    if (priority === 'URGENTE' && assetId !== 'custom') {
      batchStmts.push(
        db
          .prepare("UPDATE mp_assets SET status = 'A_LARRET', updated_at = ? WHERE id = ? AND user_id = ?")
          .bind(now, assetId, userId)
      );
    }

    await db.batch(batchStmts);
    await logMaintProAudit(db, {
      userId,
      workshopId,
      actorName,
      action: 'REQUEST_CONVERTED_TO_WO',
      entityType: 'request',
      entityId: reqId,
      summary: `DI ${existing.number} convertie en ${woNumber}`,
      meta: { taskId, woNumber },
    });
    syncBillingStorage();
    return jsonResponse({ success: true, taskId, workOrderNumber: woNumber }, 201, origin);
  }

  const reqMatch = /^\/api\/maintpro\/requests\/([^/]+)$/.exec(path);
  if (reqMatch) {
    const reqId = safeDecodeSegment(reqMatch[1]);
    if (!reqId) return errorResponse('Identifiant demande invalide.', 400, origin);

    if (method === 'PUT') {
      const existing: any = await db.prepare('SELECT * FROM mp_requests WHERE id = ? AND user_id = ?').bind(reqId, userId).first();
      if (!existing) return errorResponse('Demande introuvable.', 404, origin);
      const parsed = await readJsonBodyLimited(request, 64 * 1024);
      if (!parsed.ok) return errorResponse(parsed.error, parsed.status, origin);
      const body = parsed.data;
      const quotaErr = await enforceQuota(estimateJsonBytes(body));
      if (quotaErr) return quotaErr;

      const nextAssetId =
        body.assetId !== undefined ? (body.assetId && body.assetId !== 'custom' ? cleanStr(body.assetId, 100) : null) : existing.asset_id;
      if (nextAssetId && !(await verifyOwnedRef('mp_assets', nextAssetId))) {
        return errorResponse('Équipement associé introuvable.', 400, origin);
      }

      const nextStatus = validateEnum(body.status ?? existing.status, REQUEST_STATUSES, existing.status);
      const nextPriority = validateEnum(body.priority ?? existing.priority, TASK_PRIORITIES, existing.priority);
      await db
        .prepare(
          `UPDATE mp_requests SET
            title = ?, description = ?, category = ?, priority = ?, status = ?,
            asset_id = ?, asset_name = ?, location = ?, decision_note = ?, updated_at = ?
           WHERE id = ? AND user_id = ?`
        )
        .bind(
          cleanStr(body.title ?? existing.title, 200) || existing.title,
          cleanStr(body.description ?? existing.description, 2000),
          cleanStr(body.category ?? existing.category, 80),
          nextPriority,
          nextStatus,
          nextAssetId,
          cleanStr(body.assetName ?? existing.asset_name, 160),
          cleanStr(body.location ?? existing.location, 140),
          cleanStr(body.decisionNote ?? existing.decision_note, 400),
          Date.now(),
          reqId,
          userId
        )
        .run();

      await logMaintProAudit(db, {
        userId,
        workshopId,
        actorName,
        action: 'REQUEST_UPDATED',
        entityType: 'request',
        entityId: reqId,
        summary: `DI ${existing.number} → statut ${nextStatus}`,
      });
      syncBillingStorage();
      return jsonResponse({ success: true }, 200, origin);
    }

    if (method === 'DELETE') {
      await db.prepare('DELETE FROM mp_requests WHERE id = ? AND user_id = ?').bind(reqId, userId).run();
      await logMaintProAudit(db, {
        userId,
        workshopId,
        actorName,
        action: 'REQUEST_DELETED',
        entityType: 'request',
        entityId: reqId,
        summary: `Demande d’intervention supprimée (${reqId})`,
      });
      syncBillingStorage();
      return jsonResponse({ success: true }, 200, origin);
    }
  }

  // --------------------------------------------------------------------------
  // 3. PLANS DE MAINTENANCE PRÉVENTIVE, COMPTEURS & CONDITIONNELLE (/api/maintpro/pm-plans)
  // --------------------------------------------------------------------------
  if (path === '/api/maintpro/pm-plans' && method === 'POST') {
    const parsed = await readJsonBodyLimited(request, 64 * 1024);
    if (!parsed.ok) return errorResponse(parsed.error, parsed.status, origin);
    const body = parsed.data;
    const title = cleanStr(body.title, 200);
    if (!title) return errorResponse('Titre du plan préventif requis.', 400, origin);
    const quotaErr = await enforceQuota(estimateJsonBytes(body));
    if (quotaErr) return quotaErr;

    const siteId = body.siteId ? cleanStr(body.siteId, 100) : null;
    const assetId = body.assetId && body.assetId !== 'custom' ? cleanStr(body.assetId, 100) : null;
    const assignedTechId = body.assignedTechId ? cleanStr(body.assignedTechId, 100) : null;
    if (siteId && !(await verifyOwnedRef('mp_sites', siteId))) return errorResponse('Site associé introuvable.', 400, origin);
    if (assetId && !(await verifyOwnedRef('mp_assets', assetId))) return errorResponse('Équipement associé introuvable.', 400, origin);
    if (assignedTechId && !(await verifyOwnedRef('mp_team_members', assignedTechId))) return errorResponse('Technicien assigné introuvable.', 400, origin);

    const id = generateId('pmp');
    const now = Date.now();
    const countRow: any = await db.prepare('SELECT COUNT(*) as cnt FROM mp_pm_plans WHERE user_id = ?').bind(userId).first();
    const code = cleanStr(body.code, 40).toUpperCase() || `PM-${String(Number(countRow?.cnt || 0) + 1).padStart(3, '0')}`;
    const triggerType = validateEnum(body.triggerType, PM_TRIGGER_TYPES, 'CALENDAIRE');
    const intervalDays = Math.round(clampNum(body.intervalDays, 1, 3650, 30));
    const nextDueDate = sanitizeIsoDate(
      body.nextDueDate,
      new Date(Date.now() + intervalDays * 86400_000).toISOString().slice(0, 10)
    );
    const checklist = Array.isArray(body.checklist)
      ? body.checklist.slice(0, 30).map((x: any) => cleanStr(x, 200)).filter(Boolean)
      : [];

    await db
      .prepare(
        `INSERT INTO mp_pm_plans (
          id, user_id, workshop_id, code, title, site_id, asset_id, asset_name, trigger_type,
          interval_days, meter_unit, meter_threshold, current_meter, condition_metric, condition_threshold,
          estimated_minutes, assigned_tech_id, checklist_json, next_due_date, active, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
      )
      .bind(
        id,
        userId,
        workshopId,
        code,
        title,
        siteId,
        assetId,
        cleanStr(body.assetName, 160),
        triggerType,
        intervalDays,
        cleanStr(body.meterUnit || 'heures', 30),
        clampNum(body.meterThreshold, 0, 10_000_000, 0),
        clampNum(body.currentMeter, 0, 10_000_000, 0),
        cleanStr(body.conditionMetric, 80),
        cleanStr(body.conditionThreshold, 80),
        Math.round(clampNum(body.estimatedMinutes, 5, 10000, 60)),
        assignedTechId,
        JSON.stringify(checklist),
        nextDueDate,
        cleanStr(body.notes, 1000),
        now,
        now
      )
      .run();

    await logMaintProAudit(db, {
      userId,
      workshopId,
      actorName,
      action: 'PM_PLAN_CREATED',
      entityType: 'pm_plan',
      entityId: id,
      summary: `Plan préventif ${code} créé : ${title}`,
    });
    syncBillingStorage();
    return jsonResponse({ success: true, id, code }, 201, origin);
  }

  const pmTriggerMatch = /^\/api\/maintpro\/pm-plans\/([^/]+)\/trigger$/.exec(path);
  if (pmTriggerMatch && method === 'POST') {
    const planId = safeDecodeSegment(pmTriggerMatch[1]);
    if (!planId) return errorResponse('Identifiant plan invalide.', 400, origin);
    const plan: any = await db.prepare('SELECT * FROM mp_pm_plans WHERE id = ? AND user_id = ?').bind(planId, userId).first();
    if (!plan) return errorResponse('Plan préventif introuvable.', 404, origin);

    const quotaErr = await enforceQuota(1024);
    if (quotaErr) return quotaErr;

    const now = Date.now();
    const todayIso = new Date().toISOString().slice(0, 10);
    const nextDue = new Date(Date.now() + Math.max(1, Number(plan.interval_days || 30)) * 86400_000).toISOString().slice(0, 10);
    const taskId = generateId('tsk');
    const taskCountRow: any = await db.prepare('SELECT COUNT(*) as cnt FROM mp_tasks WHERE user_id = ?').bind(userId).first();
    const woNumber = `OT-${new Date().getFullYear()}-${String(Number(taskCountRow?.cnt || 0) + 1).padStart(4, '0')}`;
    const checklist = safeJsonParse<string[]>(plan.checklist_json, []);
    const descParts = [
      `Plan préventif ${plan.code} (${plan.trigger_type})`,
      checklist.length ? `Gamme : ${checklist.join(' · ')}` : '',
      plan.notes || '',
    ].filter(Boolean);

    await db.batch([
      db
        .prepare(
          `INSERT INTO mp_tasks (
            id, user_id, workshop_id, work_order_number, maintenance_type, site_id, plan_id,
            asset_id, asset_name, scheduled_date, due_date, title, description,
            priority, status, technician_ids_json, hse_checks_json, created_at, updated_at
          ) VALUES (?, ?, ?, ?, 'PREVENTIF', ?, ?, ?, ?, ?, ?, ?, ?, 'NORMALE', 'PLANIFIE', ?, '{}', ?, ?)`
        )
        .bind(
          taskId,
          userId,
          workshopId,
          woNumber,
          plan.site_id || null,
          planId,
          plan.asset_id || 'custom',
          plan.asset_name || 'Parc atelier',
          todayIso,
          todayIso,
          `[Préventif] ${plan.title}`,
          descParts.join('\n').slice(0, 2000),
          JSON.stringify(plan.assigned_tech_id ? [plan.assigned_tech_id] : []),
          now,
          now
        ),
      db
        .prepare('UPDATE mp_pm_plans SET next_due_date = ?, last_triggered_at = ?, updated_at = ? WHERE id = ? AND user_id = ?')
        .bind(nextDue, now, now, planId, userId),
    ]);

    await logMaintProAudit(db, {
      userId,
      workshopId,
      actorName,
      action: 'PM_TRIGGERED_WO',
      entityType: 'pm_plan',
      entityId: planId,
      summary: `Plan ${plan.code} déclenché → ${woNumber} (prochaine échéance ${nextDue})`,
    });
    syncBillingStorage();
    return jsonResponse({ success: true, taskId, workOrderNumber: woNumber, nextDueDate: nextDue }, 201, origin);
  }

  const pmMatch = /^\/api\/maintpro\/pm-plans\/([^/]+)$/.exec(path);
  if (pmMatch) {
    const planId = safeDecodeSegment(pmMatch[1]);
    if (!planId) return errorResponse('Identifiant plan invalide.', 400, origin);

    if (method === 'PUT') {
      const existing: any = await db.prepare('SELECT * FROM mp_pm_plans WHERE id = ? AND user_id = ?').bind(planId, userId).first();
      if (!existing) return errorResponse('Plan préventif introuvable.', 404, origin);
      const parsed = await readJsonBodyLimited(request, 64 * 1024);
      if (!parsed.ok) return errorResponse(parsed.error, parsed.status, origin);
      const body = parsed.data;
      const quotaErr = await enforceQuota(estimateJsonBytes(body));
      if (quotaErr) return quotaErr;

      const nextAssignedTechId =
        body.assignedTechId !== undefined ? (body.assignedTechId ? cleanStr(body.assignedTechId, 100) : null) : existing.assigned_tech_id;
      if (nextAssignedTechId && !(await verifyOwnedRef('mp_team_members', nextAssignedTechId))) {
        return errorResponse('Technicien assigné introuvable.', 400, origin);
      }

      const nextDueDate = body.nextDueDate !== undefined ? sanitizeIsoDate(body.nextDueDate, existing.next_due_date) : existing.next_due_date;
      await db
        .prepare(
          `UPDATE mp_pm_plans SET
            title = ?, trigger_type = ?, interval_days = ?, meter_unit = ?, meter_threshold = ?,
            current_meter = ?, condition_metric = ?, condition_threshold = ?, estimated_minutes = ?,
            assigned_tech_id = ?, checklist_json = ?, next_due_date = ?, active = ?, notes = ?, updated_at = ?
           WHERE id = ? AND user_id = ?`
        )
        .bind(
          cleanStr(body.title ?? existing.title, 200) || existing.title,
          validateEnum(body.triggerType ?? existing.trigger_type, PM_TRIGGER_TYPES, existing.trigger_type),
          Math.round(clampNum(body.intervalDays ?? existing.interval_days, 1, 3650, 30)),
          cleanStr(body.meterUnit ?? existing.meter_unit, 30),
          clampNum(body.meterThreshold ?? existing.meter_threshold, 0, 10_000_000, 0),
          clampNum(body.currentMeter ?? existing.current_meter, 0, 10_000_000, 0),
          cleanStr(body.conditionMetric ?? existing.condition_metric, 80),
          cleanStr(body.conditionThreshold ?? existing.condition_threshold, 80),
          Math.round(clampNum(body.estimatedMinutes ?? existing.estimated_minutes, 5, 10000, 60)),
          nextAssignedTechId,
          Array.isArray(body.checklist)
            ? JSON.stringify(body.checklist.slice(0, 30).map((x: any) => cleanStr(x, 200)).filter(Boolean))
            : existing.checklist_json,
          nextDueDate,
          body.active !== undefined ? (body.active ? 1 : 0) : existing.active,
          cleanStr(body.notes ?? existing.notes, 1000),
          Date.now(),
          planId,
          userId
        )
        .run();

      if (nextDueDate !== existing.next_due_date) {
        await logMaintProAudit(db, {
          userId,
          workshopId,
          actorName,
          action: 'PM_RESCHEDULED',
          entityType: 'pm_plan',
          entityId: planId,
          summary: `Replanification ${existing.code} : ${existing.next_due_date} → ${nextDueDate}`,
          meta: { reason: cleanStr(body.rescheduleReason || '', 200) },
        });
      }
      syncBillingStorage();
      return jsonResponse({ success: true }, 200, origin);
    }

    if (method === 'DELETE') {
      await db.prepare('DELETE FROM mp_pm_plans WHERE id = ? AND user_id = ?').bind(planId, userId).run();
      await logMaintProAudit(db, {
        userId,
        workshopId,
        actorName,
        action: 'PM_PLAN_DELETED',
        entityType: 'pm_plan',
        entityId: planId,
        summary: `Plan préventif supprimé (${planId})`,
      });
      syncBillingStorage();
      return jsonResponse({ success: true }, 200, origin);
    }
  }

  // --------------------------------------------------------------------------
  // 4. INSPECTIONS & RONDES (/api/maintpro/inspections)
  // --------------------------------------------------------------------------
  if (path === '/api/maintpro/inspections' && method === 'POST') {
    const parsed = await readJsonBodyLimited(request, 64 * 1024);
    if (!parsed.ok) return errorResponse(parsed.error, parsed.status, origin);
    const body = parsed.data;
    const title = cleanStr(body.title, 200);
    if (!title) return errorResponse('Titre de l’inspection requis.', 400, origin);
    const quotaErr = await enforceQuota(estimateJsonBytes(body));
    if (quotaErr) return quotaErr;

    const siteId = body.siteId ? cleanStr(body.siteId, 100) : null;
    const assetId = body.assetId && body.assetId !== 'custom' ? cleanStr(body.assetId, 100) : null;
    if (siteId && !(await verifyOwnedRef('mp_sites', siteId))) return errorResponse('Site associé introuvable.', 400, origin);
    if (assetId && !(await verifyOwnedRef('mp_assets', assetId))) return errorResponse('Équipement associé introuvable.', 400, origin);

    const id = generateId('ins');
    const now = Date.now();
    const countRow: any = await db.prepare('SELECT COUNT(*) as cnt FROM mp_inspections WHERE user_id = ?').bind(userId).first();
    const code = `INSP-${new Date().getFullYear()}-${String(Number(countRow?.cnt || 0) + 1).padStart(4, '0')}`;
    const items = Array.isArray(body.items)
      ? body.items.slice(0, 40).map((it: any, idx: number) => ({
          id: cleanStr(it?.id || `pt_${idx + 1}`, 40),
          label: cleanStr(it?.label, 180),
          expected: cleanStr(it?.expected, 80),
          unit: cleanStr(it?.unit, 30),
          measured: cleanStr(it?.measured, 80),
          result: ['CONFORME', 'ANOMALIE', 'NA'].includes(String(it?.result || '').toUpperCase())
            ? String(it.result).toUpperCase()
            : 'NA',
          comment: cleanStr(it?.comment, 240),
        }))
      : [];
    const hasAnomaly = items.some((i: any) => i.result === 'ANOMALIE');
    const status = validateEnum(body.status || (hasAnomaly ? 'ANOMALIE' : 'PLANIFIEE'), INSPECTION_STATUSES, 'PLANIFIEE');

    await db
      .prepare(
        `INSERT INTO mp_inspections (
          id, user_id, workshop_id, code, title, site_id, asset_id, asset_name,
          inspector_name, scheduled_date, completed_at, status, items_json, summary, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        userId,
        workshopId,
        code,
        title,
        siteId,
        assetId,
        cleanStr(body.assetName, 160),
        cleanStr(body.inspectorName || actorName, 120),
        sanitizeIsoDate(body.scheduledDate),
        status === 'TERMINEE' || status === 'ANOMALIE' ? now : null,
        status,
        JSON.stringify(items),
        cleanStr(body.summary, 1000),
        now,
        now
      )
      .run();

    await logMaintProAudit(db, {
      userId,
      workshopId,
      actorName,
      action: 'INSPECTION_CREATED',
      entityType: 'inspection',
      entityId: id,
      summary: `Inspection ${code} enregistrée (${status}) : ${title}`,
    });
    syncBillingStorage();
    return jsonResponse({ success: true, id, code }, 201, origin);
  }

  const inspMatch = /^\/api\/maintpro\/inspections\/([^/]+)$/.exec(path);
  if (inspMatch) {
    const inspId = safeDecodeSegment(inspMatch[1]);
    if (!inspId) return errorResponse('Identifiant inspection invalide.', 400, origin);

    if (method === 'PUT') {
      const existing: any = await db.prepare('SELECT * FROM mp_inspections WHERE id = ? AND user_id = ?').bind(inspId, userId).first();
      if (!existing) return errorResponse('Inspection introuvable.', 404, origin);
      const body = (await request.json().catch(() => ({}))) as any;
      const quotaErr = await enforceQuota(estimateJsonBytes(body));
      if (quotaErr) return quotaErr;

      const items = Array.isArray(body.items)
        ? body.items.slice(0, 40).map((it: any, idx: number) => ({
            id: cleanStr(it?.id || `pt_${idx + 1}`, 40),
            label: cleanStr(it?.label, 180),
            expected: cleanStr(it?.expected, 80),
            unit: cleanStr(it?.unit, 30),
            measured: cleanStr(it?.measured, 80),
            result: ['CONFORME', 'ANOMALIE', 'NA'].includes(String(it?.result || '').toUpperCase())
              ? String(it.result).toUpperCase()
              : 'NA',
            comment: cleanStr(it?.comment, 240),
          }))
        : safeJsonParse(existing.items_json, []);
      const nextStatus = validateEnum(body.status ?? existing.status, INSPECTION_STATUSES, existing.status);
      const now = Date.now();
      const completedAt = nextStatus === 'TERMINEE' || nextStatus === 'ANOMALIE' ? (existing.completed_at || now) : null;

      await db
        .prepare(
          `UPDATE mp_inspections SET
            title = ?, inspector_name = ?, scheduled_date = ?, completed_at = ?,
            status = ?, items_json = ?, summary = ?, updated_at = ?
           WHERE id = ? AND user_id = ?`
        )
        .bind(
          cleanStr(body.title ?? existing.title, 200) || existing.title,
          cleanStr(body.inspectorName ?? existing.inspector_name, 120),
          sanitizeIsoDate(body.scheduledDate, existing.scheduled_date),
          completedAt,
          nextStatus,
          JSON.stringify(items),
          cleanStr(body.summary ?? existing.summary, 1000),
          now,
          inspId,
          userId
        )
        .run();
      syncBillingStorage();
      return jsonResponse({ success: true }, 200, origin);
    }

    if (method === 'DELETE') {
      await db.prepare('DELETE FROM mp_inspections WHERE id = ? AND user_id = ?').bind(inspId, userId).run();
      syncBillingStorage();
      return jsonResponse({ success: true }, 200, origin);
    }
  }

  // --------------------------------------------------------------------------
  // 5. FOURNISSEURS (/api/maintpro/suppliers)
  // --------------------------------------------------------------------------
  if (path === '/api/maintpro/suppliers' && method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as any;
    const name = cleanStr(body.name, 140);
    if (!name) return errorResponse('Nom du fournisseur requis.', 400, origin);
    const quotaErr = await enforceQuota(estimateJsonBytes(body));
    if (quotaErr) return quotaErr;

    const id = generateId('sup');
    const now = Date.now();
    await db
      .prepare(
        `INSERT INTO mp_suppliers (
          id, user_id, workshop_id, name, category, contact_name, phone, email,
          lead_time_days, contract_ref, rating, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        userId,
        workshopId,
        name,
        cleanStr(body.category || 'Pièces détachées', 80),
        cleanStr(body.contactName, 120),
        cleanStr(body.phone, 60),
        cleanStr(body.email, 140),
        Math.round(clampNum(body.leadTimeDays, 0, 365, 3)),
        cleanStr(body.contractRef, 100),
        Math.round(clampNum(body.rating, 1, 5, 4)),
        cleanStr(body.notes, 800),
        now,
        now
      )
      .run();
    await logMaintProAudit(db, {
      userId,
      workshopId,
      actorName,
      action: 'SUPPLIER_CREATED',
      entityType: 'supplier',
      entityId: id,
      summary: `Fournisseur ajouté : ${name}`,
    });
    syncBillingStorage();
    return jsonResponse({ success: true, id }, 201, origin);
  }

  const supMatch = /^\/api\/maintpro\/suppliers\/([^/]+)$/.exec(path);
  if (supMatch) {
    const supId = safeDecodeSegment(supMatch[1]);
    if (!supId) return errorResponse('Identifiant fournisseur invalide.', 400, origin);

    if (method === 'PUT') {
      const existing: any = await db.prepare('SELECT * FROM mp_suppliers WHERE id = ? AND user_id = ?').bind(supId, userId).first();
      if (!existing) return errorResponse('Fournisseur introuvable.', 404, origin);
      const body = (await request.json().catch(() => ({}))) as any;
      const quotaErr = await enforceQuota(estimateJsonBytes(body));
      if (quotaErr) return quotaErr;

      await db
        .prepare(
          `UPDATE mp_suppliers SET
            name = ?, category = ?, contact_name = ?, phone = ?, email = ?,
            lead_time_days = ?, contract_ref = ?, rating = ?, notes = ?, updated_at = ?
           WHERE id = ? AND user_id = ?`
        )
        .bind(
          cleanStr(body.name ?? existing.name, 140) || existing.name,
          cleanStr(body.category ?? existing.category, 80),
          cleanStr(body.contactName ?? existing.contact_name, 120),
          cleanStr(body.phone ?? existing.phone, 60),
          cleanStr(body.email ?? existing.email, 140),
          Math.round(clampNum(body.leadTimeDays ?? existing.lead_time_days, 0, 365, 3)),
          cleanStr(body.contractRef ?? existing.contract_ref, 100),
          Math.round(clampNum(body.rating ?? existing.rating, 1, 5, 4)),
          cleanStr(body.notes ?? existing.notes, 800),
          Date.now(),
          supId,
          userId
        )
        .run();
      syncBillingStorage();
      return jsonResponse({ success: true }, 200, origin);
    }

    if (method === 'DELETE') {
      await db.prepare('DELETE FROM mp_suppliers WHERE id = ? AND user_id = ?').bind(supId, userId).run();
      syncBillingStorage();
      return jsonResponse({ success: true }, 200, origin);
    }
  }

  // --------------------------------------------------------------------------
  // 6. CONSOMMATION TRANSACTIONNELLE DE PIÈCES SUR UN ORDRE DE TRAVAIL
  // --------------------------------------------------------------------------
  const taskConsumeMatch = /^\/api\/maintpro\/tasks\/([^/]+)\/consume-part$/.exec(path);
  if (taskConsumeMatch && method === 'POST') {
    const taskId = safeDecodeSegment(taskConsumeMatch[1]);
    if (!taskId) return errorResponse('Identifiant OT invalide.', 400, origin);
    const parsed = await readJsonBodyLimited(request, 32 * 1024);
    if (!parsed.ok) return errorResponse(parsed.error, parsed.status, origin);
    const body = parsed.data;
    const stockPartId = cleanStr(body.stockPartId, 100);
    const rawQty = Number(body.quantity);
    if (!stockPartId || !Number.isFinite(rawQty) || rawQty <= 0 || rawQty > 100_000) {
      return errorResponse('Pièce et quantité strictement positive requises.', 400, origin);
    }
    const qty = Math.round(rawQty * 100) / 100;
    const quotaErr = await enforceQuota(512);
    if (quotaErr) return quotaErr;

    const [task, part]: any[] = await Promise.all([
      db.prepare('SELECT id, title, work_order_number FROM mp_tasks WHERE id = ? AND user_id = ?').bind(taskId, userId).first(),
      db.prepare('SELECT * FROM mp_stock_parts WHERE id = ? AND user_id = ?').bind(stockPartId, userId).first(),
    ]);
    if (!task) return errorResponse('Ordre de travail introuvable.', 404, origin);
    if (!part) return errorResponse('Référence stock introuvable.', 404, origin);
    if (Number(part.quantity || 0) < qty) {
      return errorResponse(`Stock insuffisant (${part.quantity} disponible pour ${qty} demandé).`, 409, origin);
    }

    const now = Date.now();
    const mvtId = generateId('mvt');
    const partsCostDelta = Math.min(100_000_000_000, Math.round(qty * Number(part.unit_cost_fcfa || 0)));

    // Mise à jour atomique conditionnelle (anti-race condition)
    const upd = await db
      .prepare('UPDATE mp_stock_parts SET quantity = quantity - ?, updated_at = ? WHERE id = ? AND user_id = ? AND quantity >= ?')
      .bind(qty, now, stockPartId, userId, qty)
      .run();
    if (!upd?.meta?.changes) {
      return errorResponse('Stock insuffisant suite à une mise à jour concurrente.', 409, origin);
    }

    const updatedPart: any = await db
      .prepare('SELECT quantity FROM mp_stock_parts WHERE id = ? AND user_id = ?')
      .bind(stockPartId, userId)
      .first();
    const qtyAfter = Number(updatedPart?.quantity ?? 0);

    try {
      await db.batch([
        db
          .prepare(
            `INSERT INTO mp_stock_movements (
              id, user_id, workshop_id, stock_part_id, part_name, part_reference,
              movement_type, delta, quantity_after, unit_cost_fcfa, task_id, technician_name, reason, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, 'SORTIE_OT', ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            mvtId,
            userId,
            workshopId,
            stockPartId,
            part.name,
            part.reference,
            -qty,
            qtyAfter,
            Number(part.unit_cost_fcfa || 0),
            taskId,
            cleanStr(body.technicianName || actorName, 120),
            cleanStr(body.reason || `Consommation sur ${task.work_order_number || task.title}`, 240),
            now
          ),
        db
          .prepare(
            'UPDATE mp_tasks SET parts_cost_fcfa = MIN(1000000000000, COALESCE(parts_cost_fcfa, 0) + ?), updated_at = ? WHERE id = ? AND user_id = ?'
          )
          .bind(partsCostDelta, now, taskId, userId),
      ]);
    } catch (err) {
      // Compensation stock si le batch mouvement échoue
      await db
        .prepare('UPDATE mp_stock_parts SET quantity = quantity + ?, updated_at = ? WHERE id = ? AND user_id = ?')
        .bind(qty, Date.now(), stockPartId, userId)
        .run()
        .catch(() => {});
      throw err;
    }

    await logMaintProAudit(db, {
      userId,
      workshopId,
      actorName,
      action: 'STOCK_CONSUMED_WO',
      entityType: 'stock',
      entityId: stockPartId,
      summary: `Sortie de ${qty} × ${part.name} sur OT ${task.work_order_number || taskId}`,
    });
    syncBillingStorage();
    return jsonResponse({ success: true, quantityAfter: qtyAfter, partsCostDelta, movementId: mvtId }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // 7. IMPORT CSV ÉQUIPEMENTS AVEC VALIDATION & RAPPORT (§7)
  // --------------------------------------------------------------------------
  if (path === '/api/maintpro/assets/import' && method === 'POST') {
    const parsed = await readJsonBodyLimited(request, 256 * 1024);
    if (!parsed.ok) return errorResponse(parsed.error, parsed.status, origin);
    const body = parsed.data;
    const rows = Array.isArray(body.rows) ? body.rows : [];
    if (rows.length === 0 || rows.length > 250) {
      return errorResponse('Import CSV : entre 1 et 250 lignes autorisées par lot.', 400, origin);
    }
    const quotaErr = await enforceQuota(estimateJsonBytes(rows));
    if (quotaErr) return quotaErr;

    const existingRes = await db.prepare('SELECT UPPER(code) as code FROM mp_assets WHERE user_id = ?').bind(userId).all();
    const existingCodes = new Set<string>((existingRes.results || []).map((r: any) => String(r.code || '')));
    const now = Date.now();
    const todayIso = new Date().toISOString().slice(0, 10);
    const imported: any[] = [];
    const rejected: Array<{ line: number; code: string; reason: string }> = [];
    const stmts: any[] = [];

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i] || {};
      const code = sanitizeCsvImportStr(r.code, 60).toUpperCase();
      const name = sanitizeCsvImportStr(r.name, 160);
      if (!code || !name) {
        rejected.push({ line: i + 1, code, reason: 'Code et nom obligatoires.' });
        continue;
      }
      if (existingCodes.has(code)) {
        rejected.push({ line: i + 1, code, reason: 'Doublon détecté (code déjà présent).' });
        continue;
      }
      existingCodes.add(code);
      const id = generateId('ast');
      const qrToken = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '').slice(0, 8);
      const crit = validateEnum(r.criticality, ASSET_CRITICALITIES, 'B');
      stmts.push(
        db
          .prepare(
            `INSERT INTO mp_assets (
              id, user_id, workshop_id, code, name, category, brand_model, serial_number,
              location, status, criticality, preventive_every_days, last_maintenance_date,
              notes, qr_token, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'EN_MARCHE', ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            id,
            userId,
            workshopId,
            code,
            name,
            sanitizeCsvImportStr(r.category || 'Équipements', 80),
            sanitizeCsvImportStr(r.brandModel, 120),
            sanitizeCsvImportStr(r.serialNumber, 100),
            sanitizeCsvImportStr(r.location, 120),
            crit,
            Math.round(clampNum(r.preventiveEveryDays, 1, 3650, 30)),
            sanitizeIsoDate(r.lastMaintenanceDate, todayIso),
            sanitizeCsvImportStr(r.notes, 800),
            qrToken,
            now,
            now
          )
      );
      imported.push({ id, code, name });
    }

    if (stmts.length > 0) {
      await db.batch(stmts);
      await logMaintProAudit(db, {
        userId,
        workshopId,
        actorName,
        action: 'ASSETS_CSV_IMPORTED',
        entityType: 'asset',
        entityId: '',
        summary: `Import CSV : ${imported.length} équipement(s) importé(s), ${rejected.length} rejeté(s)`,
      });
      syncBillingStorage();
    }

    return jsonResponse({ success: true, importedCount: imported.length, rejectedCount: rejected.length, imported, rejected }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // 8. DOCUMENTS TECHNIQUES GED PRIVÉS (R2 + URL SIGNÉE ?st= + VERSIONNING §16)
  // --------------------------------------------------------------------------
  if (path === '/api/maintpro/documents' && method === 'POST') {
    const rl = await checkMaintProRateLimit(db, `doc:${userId}`, 20, 60);
    if (!rl.allowed) return errorResponse('Limite d’envoi de documents atteinte. Réessayez dans 1 minute.', 429, origin);

    const parsed = await readJsonBodyLimited(request, 14 * 1024 * 1024);
    if (!parsed.ok) return errorResponse(parsed.error, parsed.status, origin);
    const body = parsed.data;
    const title = cleanStr(body.title, 180);
    const fileName = cleanStr(body.fileName, 180);
    if (!title || !fileName) return errorResponse('Titre et nom de fichier requis.', 400, origin);

    const assetId = body.assetId && body.assetId !== 'custom' ? cleanStr(body.assetId, 100) : null;
    const taskId = body.taskId ? cleanStr(body.taskId, 100) : null;
    if (assetId && !(await verifyOwnedRef('mp_assets', assetId))) return errorResponse('Équipement associé introuvable.', 400, origin);
    if (taskId && !(await verifyOwnedRef('mp_tasks', taskId))) return errorResponse('OT associé introuvable.', 400, origin);

    const decoded = decodeBase64DataUrlSafe(String(body.dataUrl || ''), MAX_DOCUMENT_BYTES);
    if (!decoded) return errorResponse('Fichier encodé invalide ou trop volumineux (max 10 Mo).', 400, origin);

    const valid = validateTechnicalDocumentStrict(fileName, decoded.mime, decoded.bytes);
    if (!valid.ok) return errorResponse(valid.reason || 'Format de document non autorisé.', 400, origin);

    const quotaErr = await enforceQuota(decoded.bytes.byteLength + 512);
    if (quotaErr) return quotaErr;

    const bucket = getPrimaryBucket();
    if (!bucket) return errorResponse('Espace de stockage temporairement indisponible.', 503, origin);

    const docId = generateId('doc');
    const r2Key = `maintpro/${userId}/documents/${docId}.${valid.ext}`;
    const category = validateEnum(body.category, DOC_CATEGORIES, 'NOTICE');
    const now = Date.now();

    // Versionning auto si un document du même titre existe déjà sur le même actif
    const prevVer: any = await db
      .prepare('SELECT MAX(version_number) as maxv FROM mp_documents WHERE user_id = ? AND LOWER(title) = LOWER(?) AND COALESCE(asset_id, \'\') = ?')
      .bind(userId, title, assetId || '')
      .first();
    const versionNumber = Number(prevVer?.maxv || 0) + 1;

    await bucket.put(r2Key, decoded.bytes, { httpMetadata: { contentType: valid.mime } });
    try {
      await db
        .prepare(
          `INSERT INTO mp_documents (
            id, user_id, workshop_id, title, category, asset_id, asset_name, task_id,
            version_number, file_name, r2_key, mime_type, size_bytes, uploaded_by, notes, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          docId,
          userId,
          workshopId,
          title,
          category,
          assetId,
          cleanStr(body.assetName, 160),
          taskId,
          versionNumber,
          valid.safeName,
          r2Key,
          valid.mime,
          decoded.bytes.byteLength,
          actorName,
          cleanStr(body.notes, 800),
          now,
          now
        )
        .run();
    } catch (err) {
      await deleteR2KeySafe(r2Key);
      throw err;
    }

    await logMaintProAudit(db, {
      userId,
      workshopId,
      actorName,
      action: 'DOCUMENT_UPLOADED',
      entityType: 'document',
      entityId: docId,
      summary: `Document technique v${versionNumber} ajouté : ${title} (${valid.safeName})`,
    });
    syncBillingStorage();

    const downloadUrl = await buildMaintProSignedMediaUrl(baseUrl, r2Key, userId, jwtSecret);
    return jsonResponse(
      {
        success: true,
        id: docId,
        item: {
          id: docId,
          title,
          category,
          assetId: body.assetId || undefined,
          assetName: cleanStr(body.assetName, 160),
          taskId: body.taskId || undefined,
          versionNumber,
          fileName: valid.safeName,
          mimeType: valid.mime,
          sizeBytes: decoded.bytes.byteLength,
          uploadedBy: actorName,
          notes: cleanStr(body.notes, 800),
          downloadUrl,
          createdAt: new Date(now).toISOString(),
        },
      },
      201,
      origin
    );
  }

  const docMatch = /^\/api\/maintpro\/documents\/([^/]+)$/.exec(path);
  if (docMatch && method === 'DELETE') {
    const docId = safeDecodeSegment(docMatch[1]);
    if (!docId) return errorResponse('Identifiant document invalide.', 400, origin);
    const existing: any = await db
      .prepare('SELECT id, title, r2_key FROM mp_documents WHERE id = ? AND user_id = ?')
      .bind(docId, userId)
      .first();
    if (existing) {
      await db.prepare('DELETE FROM mp_documents WHERE id = ? AND user_id = ?').bind(docId, userId).run();
      if (isSafeUserR2Key(existing.r2_key, userId)) {
        await deleteR2KeySafe(existing.r2_key);
      }
      await logMaintProAudit(db, {
        userId,
        workshopId,
        actorName,
        action: 'DOCUMENT_DELETED',
        entityType: 'document',
        entityId: docId,
        summary: `Document supprimé : ${existing.title}`,
      });
      syncBillingStorage();
    }
    return jsonResponse({ success: true }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // 9. TABLEAUX TRAVAUX 3D SYNCHRONISÉS D1 (/api/maintpro/workboards)
  // --------------------------------------------------------------------------
  if (path === '/api/maintpro/workboards' && method === 'GET') {
    const row: any = await db
      .prepare('SELECT payload_json, updated_at FROM mp_workboards WHERE user_id = ?')
      .bind(userId)
      .first();
    return jsonResponse(
      {
        success: true,
        workbook: row ? safeJsonParse(row.payload_json, null) : null,
        updatedAt: row ? Number(row.updated_at || 0) : null,
      },
      200,
      origin
    );
  }

  if (path === '/api/maintpro/workboards' && method === 'PUT') {
    const parsed = await readJsonBodyLimited(request, 2 * 1024 * 1024);
    if (!parsed.ok) return errorResponse(parsed.error, parsed.status, origin);
    const body = parsed.data;
    const sanitized = sanitizeWorkboardPayload(body.workbook, 1_500_000);
    if (!sanitized.ok) {
      return errorResponse(sanitized.error, sanitized.error.includes('1.5 Mo') ? 413 : 400, origin);
    }

    // Ne facturer au contrôle quota que l'augmentation nette (delta) par rapport à la sauvegarde existante
    const existingWb: any = await db
      .prepare('SELECT size_bytes FROM mp_workboards WHERE user_id = ?')
      .bind(userId)
      .first();
    const prevBytes = Number(existingWb?.size_bytes || 0);
    const deltaBytes = Math.max(0, sanitized.sizeBytes - prevBytes);
    if (deltaBytes > 0) {
      const quotaErr = await enforceQuota(deltaBytes);
      if (quotaErr) return quotaErr;
    }

    const now = Date.now();
    await db
      .prepare(
        `INSERT INTO mp_workboards (id, user_id, workshop_id, payload_json, size_bytes, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           payload_json = excluded.payload_json,
           size_bytes = excluded.size_bytes,
           updated_at = excluded.updated_at`
      )
      .bind(generateId('wb'), userId, workshopId, sanitized.json, sanitized.sizeBytes, now)
      .run();

    syncBillingStorage();
    return jsonResponse({ success: true, updatedAt: now, sizeBytes: sanitized.sizeBytes }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // 10. KPIS FILTRÉS (/api/maintpro/kpis) & JOURNAL D'AUDIT (/api/maintpro/audit)
  // --------------------------------------------------------------------------
  if (path === '/api/maintpro/kpis' && method === 'GET') {
    const periodDays = clampNum(url.searchParams.get('periodDays'), 7, 365, 30);
    const siteId = url.searchParams.get('siteId') || null;
    const [assetsRes, tasksRes, pmRes, reqRes, stockRes, vouchersRes, teamRes] = await Promise.all([
      db.prepare('SELECT * FROM mp_assets WHERE user_id = ?').bind(userId).all(),
      db.prepare('SELECT * FROM mp_tasks WHERE user_id = ?').bind(userId).all(),
      db.prepare('SELECT * FROM mp_pm_plans WHERE user_id = ?').bind(userId).all(),
      db.prepare('SELECT * FROM mp_requests WHERE user_id = ?').bind(userId).all(),
      db.prepare('SELECT * FROM mp_stock_parts WHERE user_id = ?').bind(userId).all(),
      db.prepare('SELECT * FROM mp_vouchers WHERE user_id = ?').bind(userId).all(),
      db.prepare('SELECT * FROM mp_team_members WHERE user_id = ?').bind(userId).all(),
    ]);

    const kpis = computeMaintProKpis({
      assets: assetsRes.results || [],
      tasks: tasksRes.results || [],
      pmPlans: pmRes.results || [],
      requests: reqRes.results || [],
      stockParts: stockRes.results || [],
      vouchers: vouchersRes.results || [],
      team: (teamRes.results || []).map((m: any) => ({
        ...m,
        certifications: safeJsonParse(m.certifications_json, []),
      })),
      periodDays,
      siteId,
    });
    return jsonResponse({ success: true, kpis }, 200, origin);
  }

  if (path === '/api/maintpro/audit' && method === 'GET') {
    const limit = Math.round(clampNum(url.searchParams.get('limit'), 1, 200, 80));
    const entityType = cleanStr(url.searchParams.get('entityType') || '', 60);
    const rows = entityType
      ? await db
          .prepare('SELECT * FROM mp_audit_events WHERE user_id = ? AND entity_type = ? ORDER BY created_at DESC LIMIT ?')
          .bind(userId, entityType, limit)
          .all()
      : await db
          .prepare('SELECT * FROM mp_audit_events WHERE user_id = ? ORDER BY created_at DESC LIMIT ?')
          .bind(userId, limit)
          .all();

    return jsonResponse(
      {
        success: true,
        events: (rows.results || []).map((e: any) => ({
          id: e.id,
          actorName: e.actor_name,
          action: e.action,
          entityType: e.entity_type,
          entityId: e.entity_id,
          summary: e.summary,
          meta: safeJsonParse(e.meta_json, {}),
          createdAt: new Date(Number(e.created_at) || Date.now()).toISOString(),
        })),
      },
      200,
      origin
    );
  }

  // Interdiction explicite de toute altération/suppression du journal d'audit
  if (path.startsWith('/api/maintpro/audit') && method !== 'GET') {
    return errorResponse('Le journal d’audit est strictement en lecture seule et non modifiable.', 405, origin);
  }

  // --------------------------------------------------------------------------
  // 11. NOTIFICATIONS PERSISTÉES D1 (SUPPRESSION UNITAIRE, TOUT VIDER & RESTAURATION)
  // --------------------------------------------------------------------------
  if (path === '/api/maintpro/notifications' && method === 'DELETE') {
    const existingRows = await db
      .prepare('SELECT alert_key FROM mp_notifications WHERE user_id = ?')
      .bind(userId)
      .all()
      .catch(() => ({ results: [] }));
    const wsRow: any = await db
      .prepare('SELECT dismissed_alerts_json FROM mp_workshops WHERE user_id = ? LIMIT 1')
      .bind(userId)
      .first()
      .catch(() => null);
    const prevDismissed = safeJsonParse<string[]>(wsRow?.dismissed_alerts_json, []);
    const nextDismissedSet = new Set<string>(prevDismissed);
    for (const r of existingRows.results || []) {
      if (r?.alert_key) nextDismissedSet.add(String(r.alert_key));
    }
    const nextDismissed = Array.from(nextDismissedSet).slice(-120);

    await db.batch([
      db.prepare('DELETE FROM mp_notifications WHERE user_id = ?').bind(userId),
      db
        .prepare('UPDATE mp_workshops SET dismissed_alerts_json = ?, updated_at = ? WHERE user_id = ?')
        .bind(JSON.stringify(nextDismissed), Date.now(), userId),
    ]);

    syncBillingStorage();
    return jsonResponse(
      { success: true, deletedCount: (existingRows.results || []).length },
      200,
      origin
    );
  }

  if (path === '/api/maintpro/notifications/restore' && method === 'POST') {
    await db
      .prepare("UPDATE mp_workshops SET dismissed_alerts_json = '[]', updated_at = ? WHERE user_id = ?")
      .bind(Date.now(), userId)
      .run();
    syncBillingStorage();
    return jsonResponse({ success: true }, 200, origin);
  }

  const notifDeleteMatch = /^\/api\/maintpro\/notifications\/([^/]+)$/.exec(path);
  if (notifDeleteMatch && method === 'DELETE') {
    const notifId = safeDecodeSegment(notifDeleteMatch[1]);
    if (!notifId) return errorResponse('Identifiant notification invalide.', 400, origin);
    const existing: any = await db
      .prepare('SELECT id, alert_key FROM mp_notifications WHERE (id = ? OR alert_key = ?) AND user_id = ? LIMIT 1')
      .bind(notifId, notifId, userId)
      .first();
    const alertKey = String(existing?.alert_key || notifId.replace(/^ntf_/, '')).trim();
    const wsRow: any = await db
      .prepare('SELECT dismissed_alerts_json FROM mp_workshops WHERE user_id = ? LIMIT 1')
      .bind(userId)
      .first()
      .catch(() => null);
    const prevDismissed = safeJsonParse<string[]>(wsRow?.dismissed_alerts_json, []);
    const nextDismissed = Array.from(new Set([...prevDismissed, alertKey].filter(Boolean))).slice(-120);

    await db.batch([
      db.prepare('DELETE FROM mp_notifications WHERE (id = ? OR alert_key = ?) AND user_id = ?').bind(notifId, alertKey, userId),
      db
        .prepare('UPDATE mp_workshops SET dismissed_alerts_json = ?, updated_at = ? WHERE user_id = ?')
        .bind(JSON.stringify(nextDismissed), Date.now(), userId),
    ]);

    syncBillingStorage();
    return jsonResponse({ success: true, deletedId: notifId }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // 12. IA MAINTENANCE — CHAT D1 MULTI-MODÈLES (HUB TABLEAU DE BORD) & LECTURE SEULE
  // --------------------------------------------------------------------------
  if (path.startsWith('/api/maintpro/ai')) {
    const aiRes = await handleMaintProAiRoutes(path, method, request, url, ctx);
    if (aiRes) return aiRes;
  }

  return null;
}
