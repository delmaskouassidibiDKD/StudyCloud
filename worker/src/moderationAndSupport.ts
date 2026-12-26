/**
 * StudyCloud — Étape 3 : Module Modération, Signalements, Observation (Ressources / Boutiques / Liens publics),
 * Blocages Temps Réel, Centre de Notifications (Miroir Emails) & Service Client (Support avec Images).
 */

export type ReportTargetType = 'product' | 'shop' | 'resource' | 'public_link';
export type ReportStatus = 'pending' | 'quarantined' | 'resolved' | 'dismissed';

export interface QuarantineThresholds {
  product: number;
  resource: number;
  public_link: number;
}

export interface ModerationContext {
  db: any;
  bucket?: any;
  rawEnv: Record<string, any>;
  origin: string;
  getAuthUser: (req: Request) => Promise<any | null>;
  extractUserId?: () => Promise<string | null>;
  jsonResponse: (data: any, status?: number, origin?: string) => Response;
  errorResponse: (message: string, status?: number, origin?: string) => Response;
  fetchFn?: typeof fetch;
}

const APP_BASE_URL = 'https://studycloud.dkd-technologies.com';
const WORKER_PUBLIC_BASE_URL = 'https://api-worker.dkd-technologies.com';
const FROM_EMAIL = 'StudyCloud <noreply@dkd-technologies.com>';
const REPLY_TO_EMAIL = 'StudyClouddkd@gmail.com';
const MAX_SUPPORT_IMAGE_BYTES = 5 * 1024 * 1024; // 5 Mo strict max

export const PUBLIC_LINK_BLOCKED_MESSAGE =
  "Ce lien n'est pas autorisé à être rendu public suite à une violation des règles d'utilisation de StudyCloud.";

export const DEFAULT_SHOP_BLOCKED_MESSAGE =
  "Votre boutique a été bloquée suite à un manquement à nos conditions d'utilisation. Si vous pensez qu'il s'agit d'une erreur, veuillez contacter notre service client.";

let moderationSchemaReady = false;

export function resetModerationSchemaCacheForTests(): void {
  moderationSchemaReady = false;
}

function escHtml(v: unknown): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function constantTimeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function verifyModerationAdminAuth(request: Request, rawEnv: Record<string, any>): boolean {
  const secret = String(rawEnv?.ADMIN_API_SECRET || rawEnv?.STUDYCLOUD_ADMIN_SECRET || '').trim();
  if (!secret) return false;
  const provided = String(request.headers.get('X-Admin-Key') || request.headers.get('x-admin-key') || '').trim();
  if (!provided) return false;
  return constantTimeEqual(provided, secret);
}

/**
 * Validation stricte des pièces jointes Support : UNIQUEMENT JPEG, PNG ou WEBP.
 * Vérifie à la fois la taille (<= 5 Mo), le type MIME déclaré et les octets magiques réels.
 * Bloque tout autre format (PDF, ZIP, SVG, HTML, vidéo, audio, script, etc.).
 */
export function validateSupportImageUpload(
  bytes: Uint8Array,
  declaredMime?: string,
  fileName?: string
): { valid: boolean; mimeType?: string; ext?: string; error?: string } {
  if (!bytes || bytes.byteLength === 0) {
    return { valid: false, error: 'Image vide ou invalide.' };
  }
  if (bytes.byteLength > MAX_SUPPORT_IMAGE_BYTES) {
    return { valid: false, error: 'Image trop volumineuse (maximum 5 Mo autorisé).' };
  }

  const lowerMime = String(declaredMime || '').toLowerCase().trim();
  const lowerName = String(fileName || '').toLowerCase().trim();

  // Bloquer explicitement SVG / HTML / scripts déguisés en image
  if (lowerMime.includes('svg') || lowerName.endsWith('.svg') || lowerMime.includes('html')) {
    return {
      valid: false,
      error: 'Format refusé : seules les images JPG, PNG ou WEBP sont autorisées.',
    };
  }

  // Détection par signature binaire réelle (magic bytes)
  const isJpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isPng =
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a;
  const isWebp =
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50;

  if (isJpeg) return { valid: true, mimeType: 'image/jpeg', ext: 'jpg' };
  if (isPng) return { valid: true, mimeType: 'image/png', ext: 'png' };
  if (isWebp) return { valid: true, mimeType: 'image/webp', ext: 'webp' };

  return {
    valid: false,
    error: 'Seules les images (JPG, PNG, WEBP) sont autorisées. Tout autre type de fichier est bloqué.',
  };
}

function decodeBase64DataUrl(dataUrl: string): { bytes: Uint8Array; mimeType: string } | null {
  const m = String(dataUrl || '').match(/^data:([^;]+);base64,(.+)$/);
  if (!m) return null;
  try {
    const mimeType = m[1].trim().toLowerCase();
    const bin = atob(m[2]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return { bytes, mimeType };
  } catch {
    return null;
  }
}

export async function ensureModerationAndSupportTables(db: any): Promise<void> {
  if (!db || moderationSchemaReady) return;

  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS content_reports (
        id TEXT PRIMARY KEY,
        target_type TEXT NOT NULL,
        target_id TEXT NOT NULL,
        target_title TEXT DEFAULT '',
        target_owner_id TEXT DEFAULT '',
        target_owner_name TEXT DEFAULT '',
        target_owner_email TEXT DEFAULT '',
        reporter_id TEXT NOT NULL,
        reporter_name TEXT DEFAULT '',
        reporter_email TEXT DEFAULT '',
        reason_code TEXT DEFAULT 'other',
        reason_label TEXT DEFAULT '',
        details TEXT DEFAULT '',
        snapshot_json TEXT DEFAULT '{}',
        status TEXT DEFAULT 'pending',
        admin_action TEXT DEFAULT '',
        admin_note TEXT DEFAULT '',
        resolved_at TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )`
    )
    .run();

  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS moderation_settings (
        setting_key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      )`
    )
    .run();

  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS user_moderation_restrictions (
        user_id TEXT PRIMARY KEY,
        shop_blocked INTEGER DEFAULT 0,
        shop_block_reason TEXT DEFAULT '',
        shop_blocked_at TEXT,
        resource_publish_blocked INTEGER DEFAULT 0,
        resource_block_reason TEXT DEFAULT '',
        resource_blocked_at TEXT,
        public_link_blocked INTEGER DEFAULT 0,
        public_link_block_reason TEXT DEFAULT '',
        public_link_blocked_at TEXT,
        removed_content_count INTEGER DEFAULT 0,
        moderation_history_json TEXT DEFAULT '[]',
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      )`
    )
    .run();

  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS support_conversations (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        user_name TEXT DEFAULT '',
        user_email TEXT DEFAULT '',
        subject TEXT DEFAULT 'Demande au service client',
        category TEXT DEFAULT 'support',
        status TEXT DEFAULT 'open',
        related_report_id TEXT,
        last_message_preview TEXT DEFAULT '',
        last_message_at TEXT DEFAULT CURRENT_TIMESTAMP,
        last_admin_replied_at TEXT,
        admin_seen_at TEXT,
        unread_by_admin INTEGER DEFAULT 0,
        unread_by_user INTEGER DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      )`
    )
    .run();

  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS support_messages (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL,
        sender_role TEXT NOT NULL,
        sender_id TEXT DEFAULT '',
        sender_name TEXT DEFAULT '',
        body TEXT DEFAULT '',
        image_r2_key TEXT DEFAULT '',
        image_url TEXT DEFAULT '',
        sent_email INTEGER DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )`
    )
    .run();

  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS notifications (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        item_ref TEXT,
        type TEXT DEFAULT 'general',
        is_read INTEGER DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )`
    )
    .run();

  // Indexes
  const indexes = [
    'CREATE INDEX IF NOT EXISTS idx_reports_target ON content_reports(target_type, target_id)',
    'CREATE INDEX IF NOT EXISTS idx_reports_owner ON content_reports(target_owner_id)',
    'CREATE INDEX IF NOT EXISTS idx_reports_reporter ON content_reports(reporter_id)',
    'CREATE INDEX IF NOT EXISTS idx_reports_status ON content_reports(status)',
    'CREATE INDEX IF NOT EXISTS idx_support_conv_user ON support_conversations(user_id)',
    'CREATE INDEX IF NOT EXISTS idx_support_conv_status ON support_conversations(status)',
    'CREATE INDEX IF NOT EXISTS idx_support_msg_conv ON support_messages(conversation_id)',
  ];
  for (const sql of indexes) {
    try {
      await db.prepare(sql).run();
    } catch {}
  }

  // Colonnes idempotentes sur tables existantes
  const alterStatements = [
    "ALTER TABLE published_documents ADD COLUMN moderation_status TEXT DEFAULT 'active'",
    "ALTER TABLE published_documents ADD COLUMN moderation_reason TEXT DEFAULT ''",
    'ALTER TABLE published_documents ADD COLUMN moderated_at TEXT',
    "ALTER TABLE products ADD COLUMN moderation_status TEXT DEFAULT 'active'",
    "ALTER TABLE products ADD COLUMN moderation_reason TEXT DEFAULT ''",
    'ALTER TABLE products ADD COLUMN moderated_at TEXT',
    "ALTER TABLE shared_folders ADD COLUMN moderation_status TEXT DEFAULT 'active'",
    'ALTER TABLE shared_folders ADD COLUMN public_blocked INTEGER DEFAULT 0',
    "ALTER TABLE shared_folders ADD COLUMN public_block_reason TEXT DEFAULT ''",
    'ALTER TABLE shared_folders ADD COLUMN moderated_at TEXT',
    'ALTER TABLE shop_profiles ADD COLUMN is_blocked INTEGER DEFAULT 0',
    "ALTER TABLE shop_profiles ADD COLUMN block_reason TEXT DEFAULT ''",
    'ALTER TABLE shop_profiles ADD COLUMN blocked_at TEXT',
    "ALTER TABLE notifications ADD COLUMN category TEXT DEFAULT 'general'",
    "ALTER TABLE notifications ADD COLUMN meta_json TEXT DEFAULT '{}'",
    "ALTER TABLE notifications ADD COLUMN source_email_subject TEXT DEFAULT ''",
    "ALTER TABLE support_conversations ADD COLUMN thread_type TEXT DEFAULT 'personal_issue'",
  ];
  for (const sql of alterStatements) {
    try {
      await db.prepare(sql).run();
    } catch {}
  }

  moderationSchemaReady = true;
}

export async function getModerationSettings(db: any): Promise<{
  quarantineThresholds: QuarantineThresholds;
  supportAutoExpireDays: number;
}> {
  await ensureModerationAndSupportTables(db);
  const rowsRes = await db
    .prepare('SELECT setting_key, value_json FROM moderation_settings')
    .all()
    .catch(() => ({ results: [] }));
  const map = new Map<string, any>();
  for (const r of rowsRes?.results || []) {
    map.set(String(r.setting_key), safeJsonParse(r.value_json, null));
  }
  const rawThresh = map.get('quarantine_thresholds') || {};
  const rawExpire = map.get('support_auto_expire_days') || {};
  return {
    quarantineThresholds: {
      product: Math.max(0, Math.min(500, Math.floor(Number(rawThresh.product || 0)))),
      resource: Math.max(0, Math.min(500, Math.floor(Number(rawThresh.resource || 0)))),
      public_link: Math.max(0, Math.min(500, Math.floor(Number(rawThresh.public_link || 0)))),
    },
    supportAutoExpireDays: Math.max(0, Math.min(365, Math.floor(Number(rawExpire.days || 0)))),
  };
}

export async function saveModerationSettings(
  db: any,
  input: {
    quarantineThresholds?: Partial<QuarantineThresholds>;
    supportAutoExpireDays?: number;
  }
): Promise<{ quarantineThresholds: QuarantineThresholds; supportAutoExpireDays: number }> {
  await ensureModerationAndSupportTables(db);
  const current = await getModerationSettings(db);
  const nextThresholds: QuarantineThresholds = {
    product:
      input.quarantineThresholds?.product !== undefined
        ? Math.max(0, Math.min(500, Math.floor(Number(input.quarantineThresholds.product) || 0)))
        : current.quarantineThresholds.product,
    resource:
      input.quarantineThresholds?.resource !== undefined
        ? Math.max(0, Math.min(500, Math.floor(Number(input.quarantineThresholds.resource) || 0)))
        : current.quarantineThresholds.resource,
    public_link:
      input.quarantineThresholds?.public_link !== undefined
        ? Math.max(0, Math.min(500, Math.floor(Number(input.quarantineThresholds.public_link) || 0)))
        : current.quarantineThresholds.public_link,
  };
  const nextExpireDays =
    input.supportAutoExpireDays !== undefined
      ? Math.max(0, Math.min(365, Math.floor(Number(input.supportAutoExpireDays) || 0)))
      : current.supportAutoExpireDays;

  await db
    .prepare(
      `INSERT INTO moderation_settings (setting_key, value_json, updated_at)
       VALUES ('quarantine_thresholds', ?, CURRENT_TIMESTAMP)
       ON CONFLICT(setting_key) DO UPDATE SET value_json = excluded.value_json, updated_at = CURRENT_TIMESTAMP`
    )
    .bind(JSON.stringify(nextThresholds))
    .run();

  await db
    .prepare(
      `INSERT INTO moderation_settings (setting_key, value_json, updated_at)
       VALUES ('support_auto_expire_days', ?, CURRENT_TIMESTAMP)
       ON CONFLICT(setting_key) DO UPDATE SET value_json = excluded.value_json, updated_at = CURRENT_TIMESTAMP`
    )
    .bind(JSON.stringify({ days: nextExpireDays }))
    .run();

  return { quarantineThresholds: nextThresholds, supportAutoExpireDays: nextExpireDays };
}

/**
 * Enregistre une notification propre dans D1 (avec catégorie + miroir email automatique).
 */
export async function insertUserNotification(
  db: any,
  params: {
    userId?: string;
    toEmail?: string;
    title: string;
    description: string;
    category?: 'email' | 'moderation' | 'support' | 'team' | 'billing' | 'general';
    type?: string;
    itemRef?: string | null;
    meta?: Record<string, any>;
    sourceEmailSubject?: string;
  }
): Promise<string | null> {
  if (!db) return null;
  await ensureModerationAndSupportTables(db);

  let targetUserId = String(params.userId || '').trim();
  if (!targetUserId && params.toEmail) {
    const row = await db
      .prepare('SELECT id FROM users WHERE LOWER(TRIM(email)) = LOWER(TRIM(?)) LIMIT 1')
      .bind(params.toEmail)
      .first()
      .catch(() => null);
    if (row?.id) targetUserId = String(row.id);
  }
  if (!targetUserId) return null;

  const id = `notif_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const category = params.category || 'general';
  const type = params.type || category;
  await db
    .prepare(
      `INSERT INTO notifications (id, user_id, title, description, item_ref, type, category, meta_json, source_email_subject, is_read, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, CURRENT_TIMESTAMP)`
    )
    .bind(
      id,
      targetUserId,
      String(params.title || 'Notification StudyCloud').slice(0, 220),
      String(params.description || '').slice(0, 4000),
      params.itemRef ? String(params.itemRef).slice(0, 240) : null,
      type,
      category,
      JSON.stringify(params.meta || {}),
      String(params.sourceEmailSubject || '').slice(0, 220)
    )
    .run()
    .catch(() => {});

  return id;
}

function buildDirectBrandedEmailHtml(params: {
  title: string;
  badgeText: string;
  badgeBg?: string;
  badgeColor?: string;
  userName?: string;
  messageBody: string;
  detailsRows?: Array<{ label: string; value: string }>;
  ctaLabel?: string;
  ctaUrl?: string;
}): string {
  const rowsHtml = (params.detailsRows || [])
    .map(
      (r) => `
      <tr>
        <td style="padding:9px 0;border-bottom:1px solid #f1f5f9;color:#64748b;font-size:13px;">${escHtml(r.label)}</td>
        <td style="padding:9px 0;border-bottom:1px solid #f1f5f9;color:#0f172a;font-size:13px;font-weight:700;text-align:right;">${escHtml(r.value)}</td>
      </tr>`
    )
    .join('');

  const bodyHtml = escHtml(params.messageBody || '')
    .split('\n')
    .map((line) => (line.trim() ? `<p style="margin:0 0 10px 0;color:#334155;font-size:14px;line-height:1.6;">${line}</p>` : '<div style="height:6px;"></div>'))
    .join('');

  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escHtml(params.title)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color:#f1f5f9;padding:28px 14px;">
    <tr>
      <td align="center">
        <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border-radius:20px;overflow:hidden;box-shadow:0 10px 30px rgba(15,23,42,0.08);">
          <tr>
            <td style="background:linear-gradient(135deg,#0f172a 0%,#1e293b 100%);padding:26px 24px;text-align:center;">
              <h1 style="margin:0;font-size:24px;font-weight:900;letter-spacing:-0.4px;">
                <span style="color:#f97316;">Study</span><span style="color:#38bdf8;">Cloud</span>
              </h1>
              <p style="margin:4px 0 0 0;color:#f59e0b;font-size:10px;font-weight:800;letter-spacing:2px;text-transform:uppercase;">
                DKD TECHNOLOGIES
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:26px 26px 22px 26px;">
              <div style="display:inline-block;padding:6px 14px;border-radius:999px;background:${params.badgeBg || '#fff7ed'};color:${params.badgeColor || '#c2410c'};font-size:12px;font-weight:800;margin-bottom:14px;">
                ${escHtml(params.badgeText)}
              </div>
              <h2 style="margin:0 0 10px 0;color:#0f172a;font-size:19px;font-weight:800;line-height:1.3;">
                ${escHtml(params.title)}
              </h2>
              <p style="margin:0 0 12px 0;color:#334155;font-size:14px;line-height:1.6;">
                ${params.userName ? `Bonjour <strong>${escHtml(params.userName)}</strong>,` : 'Bonjour,'}
              </p>
              <div style="margin:0 0 16px 0;">${bodyHtml}</div>
              ${
                rowsHtml
                  ? `<table width="100%" border="0" cellspacing="0" cellpadding="0" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;padding:8px 16px;margin-bottom:18px;">${rowsHtml}</table>`
                  : ''
              }
              <div style="text-align:center;margin-top:20px;">
                <a href="${escHtml(params.ctaUrl || `${APP_BASE_URL}/?view=notifications`)}" style="display:inline-block;padding:12px 26px;border-radius:12px;background:linear-gradient(135deg,#f97316,#ea580c);color:#ffffff;font-size:14px;font-weight:800;text-decoration:none;">
                  ${escHtml(params.ctaLabel || 'Ouvrir mes notifications StudyCloud')}
                </a>
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 22px;background:#f8fafc;border-top:1px solid #e2e8f0;text-align:center;">
              <p style="margin:0;color:#64748b;font-size:11px;line-height:1.5;">
                Une copie de ce message est disponible dans votre cloche Notifications sur StudyCloud.<br/>
                Support client : <a href="mailto:${REPLY_TO_EMAIL}" style="color:#ea580c;text-decoration:none;font-weight:700;">${REPLY_TO_EMAIL}</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export async function sendStudyCloudDirectEmail(
  db: any,
  rawEnv: Record<string, any>,
  params: {
    userId?: string;
    toEmail?: string;
    userName?: string;
    subject: string;
    badgeText: string;
    badgeBg?: string;
    badgeColor?: string;
    title: string;
    messageBody: string;
    detailsRows?: Array<{ label: string; value: string }>;
    ctaLabel?: string;
    ctaUrl?: string;
    sendEmail?: boolean;
    alsoNotifyInApp?: boolean;
    notificationCategory?: 'email' | 'moderation' | 'support' | 'team' | 'billing' | 'general';
    itemRef?: string | null;
    meta?: Record<string, any>;
    fetchFn?: typeof fetch;
  }
): Promise<{ emailSent: boolean; emailError?: string; notificationId: string | null }> {
  const fetchFn = params.fetchFn || fetch;
  let toEmail = String(params.toEmail || '').trim();
  let userName = String(params.userName || '').trim();
  const userId = String(params.userId || '').trim();

  if (db && userId && (!toEmail || !userName)) {
    const u = await db
      .prepare('SELECT name, email FROM users WHERE id = ? LIMIT 1')
      .bind(userId)
      .first()
      .catch(() => null);
    if (u) {
      if (!toEmail && u.email) toEmail = String(u.email).trim();
      if (!userName && u.name) userName = String(u.name).trim();
    }
  }

  let emailSent = false;
  let emailError: string | undefined;

  if (params.sendEmail !== false && toEmail && toEmail.includes('@')) {
    const resendApiKey = String(rawEnv?.RESEND_API_KEY || '').trim();
    if (!resendApiKey) {
      emailError = 'RESEND_API_KEY non configurée';
    } else {
      try {
        const html = buildDirectBrandedEmailHtml({
          title: params.title,
          badgeText: params.badgeText,
          badgeBg: params.badgeBg,
          badgeColor: params.badgeColor,
          userName,
          messageBody: params.messageBody,
          detailsRows: params.detailsRows,
          ctaLabel: params.ctaLabel,
          ctaUrl: params.ctaUrl,
        });
        const resp = await fetchFn('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${resendApiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: String(rawEnv?.RESEND_FROM_EMAIL || FROM_EMAIL),
            to: [toEmail],
            reply_to: REPLY_TO_EMAIL,
            subject: params.subject,
            html,
          }),
        });
        if (resp.ok) {
          emailSent = true;
        } else {
          const j: any = await resp.json().catch(() => ({}));
          emailError = String(j?.message || j?.error || `HTTP ${resp.status}`);
        }
      } catch (err: any) {
        emailError = String(err?.message || 'Erreur réseau Resend');
      }
    }
  }

  let notificationId: string | null = null;
  if (params.alsoNotifyInApp !== false) {
    const detailsText = (params.detailsRows || []).length
      ? '\n\n' + (params.detailsRows || []).map((r) => `• ${r.label} : ${r.value}`).join('\n')
      : '';
    notificationId = await insertUserNotification(db, {
      userId,
      toEmail,
      title: params.title,
      description: `${params.messageBody}${detailsText}`,
      category: params.notificationCategory || (emailSent ? 'email' : 'team'),
      type: params.notificationCategory || 'team',
      itemRef: params.itemRef || null,
      sourceEmailSubject: emailSent ? params.subject : '',
      meta: {
        ...(params.meta || {}),
        viaEmail: emailSent,
        badgeText: params.badgeText,
      },
    });
  }

  return { emailSent, emailError, notificationId };
}

// ============================================================================
// CONTRÔLES DE BLOCAGE TEMPS RÉEL (BOUTIQUES, RESSOURCES, LIENS PUBLICS)
// ============================================================================

export async function getUserModerationRestrictions(db: any, userId: string): Promise<{
  shopBlocked: boolean;
  shopBlockReason: string;
  shopBlockedAt: string | null;
  resourcePublishBlocked: boolean;
  resourceBlockReason: string;
  publicLinkBlocked: boolean;
  publicLinkBlockReason: string;
  removedContentCount: number;
  history: any[];
}> {
  if (!db || !userId || userId === 'default-user') {
    return {
      shopBlocked: false,
      shopBlockReason: '',
      shopBlockedAt: null,
      resourcePublishBlocked: false,
      resourceBlockReason: '',
      publicLinkBlocked: false,
      publicLinkBlockReason: '',
      removedContentCount: 0,
      history: [],
    };
  }
  await ensureModerationAndSupportTables(db);
  const [r, shopRow] = await Promise.all([
    db.prepare('SELECT * FROM user_moderation_restrictions WHERE user_id = ? LIMIT 1').bind(userId).first().catch(() => null),
    db.prepare('SELECT is_blocked, block_reason, blocked_at FROM shop_profiles WHERE user_id = ? LIMIT 1').bind(userId).first().catch(() => null),
  ]);

  const shopBlocked = Number(r?.shop_blocked || 0) === 1 || Number(shopRow?.is_blocked || 0) === 1;
  const shopBlockReason = String(r?.shop_block_reason || shopRow?.block_reason || '').trim();
  const shopBlockedAt = r?.shop_blocked_at || shopRow?.blocked_at || null;

  return {
    shopBlocked,
    shopBlockReason: shopBlocked ? shopBlockReason || DEFAULT_SHOP_BLOCKED_MESSAGE : '',
    shopBlockedAt,
    resourcePublishBlocked: Number(r?.resource_publish_blocked || 0) === 1,
    resourceBlockReason: String(r?.resource_block_reason || '').trim(),
    publicLinkBlocked: Number(r?.public_link_blocked || 0) === 1,
    publicLinkBlockReason: String(r?.public_link_block_reason || '').trim(),
    removedContentCount: Number(r?.removed_content_count || 0),
    history: safeJsonParse<any[]>(r?.moderation_history_json, []),
  };
}

export async function isUserShopBlocked(
  db: any,
  userId: string
): Promise<{ blocked: boolean; reason: string; blockedAt: string | null }> {
  const res = await getUserModerationRestrictions(db, userId);
  return { blocked: res.shopBlocked, reason: res.shopBlockReason, blockedAt: res.shopBlockedAt };
}

export async function isSharedFolderPublicBlocked(
  db: any,
  shareId: string
): Promise<{ blocked: boolean; reason: string }> {
  if (!db || !shareId) return { blocked: false, reason: '' };
  await ensureModerationAndSupportTables(db);
  const row = await db
    .prepare('SELECT public_blocked, public_block_reason, user_id FROM shared_folders WHERE id = ? LIMIT 1')
    .bind(shareId)
    .first()
    .catch(() => null);
  if (!row) return { blocked: false, reason: '' };
  if (Number(row.public_blocked || 0) === 1) {
    return {
      blocked: true,
      reason: String(row.public_block_reason || '').trim() || PUBLIC_LINK_BLOCKED_MESSAGE,
    };
  }
  if (row.user_id) {
    const userRestr = await getUserModerationRestrictions(db, String(row.user_id));
    if (userRestr.publicLinkBlocked) {
      return {
        blocked: true,
        reason: userRestr.publicLinkBlockReason || PUBLIC_LINK_BLOCKED_MESSAGE,
      };
    }
  }
  return { blocked: false, reason: '' };
}

async function appendModerationHistory(
  db: any,
  userId: string,
  entry: { action: string; targetType?: string; targetId?: string; targetTitle?: string; reason?: string },
  options?: {
    incrementRemovedCount?: boolean;
    shopBlocked?: boolean;
    shopBlockReason?: string;
    resourcePublishBlocked?: boolean;
    resourceBlockReason?: string;
    publicLinkBlocked?: boolean;
    publicLinkBlockReason?: string;
  }
): Promise<void> {
  if (!db || !userId) return;
  await ensureModerationAndSupportTables(db);
  const existing = await db
    .prepare('SELECT * FROM user_moderation_restrictions WHERE user_id = ? LIMIT 1')
    .bind(userId)
    .first()
    .catch(() => null);

  const nowIso = new Date().toISOString();
  const prevHistory = safeJsonParse<any[]>(existing?.moderation_history_json, []);
  const nextHistory = [{ ...entry, at: nowIso }, ...prevHistory].slice(0, 60);

  const nextShopBlocked =
    options?.shopBlocked !== undefined ? (options.shopBlocked ? 1 : 0) : Number(existing?.shop_blocked || 0);
  const nextShopReason =
    options?.shopBlocked !== undefined
      ? options.shopBlocked
        ? String(options.shopBlockReason || DEFAULT_SHOP_BLOCKED_MESSAGE)
        : ''
      : String(existing?.shop_block_reason || '');
  const nextShopBlockedAt =
    options?.shopBlocked !== undefined ? (options.shopBlocked ? nowIso : null) : existing?.shop_blocked_at || null;

  const nextResBlocked =
    options?.resourcePublishBlocked !== undefined
      ? options.resourcePublishBlocked
        ? 1
        : 0
      : Number(existing?.resource_publish_blocked || 0);
  const nextResReason =
    options?.resourcePublishBlocked !== undefined
      ? options.resourcePublishBlocked
        ? String(options.resourceBlockReason || '')
        : ''
      : String(existing?.resource_block_reason || '');
  const nextResAt =
    options?.resourcePublishBlocked !== undefined
      ? options.resourcePublishBlocked
        ? nowIso
        : null
      : existing?.resource_blocked_at || null;

  const nextLinkBlocked =
    options?.publicLinkBlocked !== undefined
      ? options.publicLinkBlocked
        ? 1
        : 0
      : Number(existing?.public_link_blocked || 0);
  const nextLinkReason =
    options?.publicLinkBlocked !== undefined
      ? options.publicLinkBlocked
        ? String(options.publicLinkBlockReason || '')
        : ''
      : String(existing?.public_link_block_reason || '');
  const nextLinkAt =
    options?.publicLinkBlocked !== undefined
      ? options.publicLinkBlocked
        ? nowIso
        : null
      : existing?.public_link_blocked_at || null;

  const nextRemoved = Number(existing?.removed_content_count || 0) + (options?.incrementRemovedCount ? 1 : 0);

  await db
    .prepare(
      `INSERT INTO user_moderation_restrictions (
         user_id, shop_blocked, shop_block_reason, shop_blocked_at,
         resource_publish_blocked, resource_block_reason, resource_blocked_at,
         public_link_blocked, public_link_block_reason, public_link_blocked_at,
         removed_content_count, moderation_history_json, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(user_id) DO UPDATE SET
         shop_blocked = excluded.shop_blocked,
         shop_block_reason = excluded.shop_block_reason,
         shop_blocked_at = excluded.shop_blocked_at,
         resource_publish_blocked = excluded.resource_publish_blocked,
         resource_block_reason = excluded.resource_block_reason,
         resource_blocked_at = excluded.resource_blocked_at,
         public_link_blocked = excluded.public_link_blocked,
         public_link_block_reason = excluded.public_link_block_reason,
         public_link_blocked_at = excluded.public_link_blocked_at,
         removed_content_count = excluded.removed_content_count,
         moderation_history_json = excluded.moderation_history_json,
         updated_at = CURRENT_TIMESTAMP`
    )
    .bind(
      userId,
      nextShopBlocked,
      nextShopReason,
      nextShopBlockedAt,
      nextResBlocked,
      nextResReason,
      nextResAt,
      nextLinkBlocked,
      nextLinkReason,
      nextLinkAt,
      nextRemoved,
      JSON.stringify(nextHistory)
    )
    .run();

  if (options?.shopBlocked !== undefined) {
    await db
      .prepare('UPDATE shop_profiles SET is_blocked = ?, block_reason = ?, blocked_at = ?, updated_at = CURRENT_TIMESTAMP WHERE user_id = ?')
      .bind(nextShopBlocked, nextShopReason, nextShopBlockedAt, userId)
      .run()
      .catch(() => {});
  }
}

// ============================================================================
// NETTOYAGE AUTOMATIQUE DES CONVERSATIONS SUPPORT VUES & RÉPONDUES
// ============================================================================

export async function cleanupExpiredSupportConversations(db: any, bucket?: any): Promise<number> {
  if (!db) return 0;
  await ensureModerationAndSupportTables(db);
  const { supportAutoExpireDays } = await getModerationSettings(db);
  if (!supportAutoExpireDays || supportAutoExpireDays <= 0) return 0;

  const cutoffModifier = `-${supportAutoExpireDays} days`;
  const expiredRes = await db
    .prepare(
      `SELECT id FROM support_conversations
       WHERE admin_seen_at IS NOT NULL
         AND last_admin_replied_at IS NOT NULL
         AND datetime(last_admin_replied_at) <= datetime('now', ?)`
    )
    .bind(cutoffModifier)
    .all()
    .catch(() => ({ results: [] }));

  const expiredIds = (expiredRes?.results || []).map((r: any) => String(r.id)).filter(Boolean);
  if (expiredIds.length === 0) return 0;

  for (const convId of expiredIds) {
    await deleteSupportConversationWithR2(db, bucket, convId);
  }
  return expiredIds.length;
}

async function deleteSupportConversationWithR2(db: any, bucket: any, convId: string): Promise<void> {
  const msgsRes = await db
    .prepare('SELECT image_r2_key FROM support_messages WHERE conversation_id = ? AND image_r2_key != ""')
    .bind(convId)
    .all()
    .catch(() => ({ results: [] }));
  if (bucket && msgsRes?.results?.length) {
    for (const m of msgsRes.results) {
      if (m.image_r2_key) {
        await bucket.delete(String(m.image_r2_key)).catch(() => {});
      }
    }
  }
  await db.prepare('DELETE FROM support_messages WHERE conversation_id = ?').bind(convId).run().catch(() => {});
  await db.prepare('DELETE FROM support_conversations WHERE id = ?').bind(convId).run().catch(() => {});
}

// ============================================================================
// SNAPSHOTS & SUPPRESSION RÉELLE DES CONTENUS (RESSOURCES / PRODUITS / LIENS)
// ============================================================================

async function resolveTargetSnapshot(
  db: any,
  targetType: ReportTargetType,
  targetId: string
): Promise<{
  found: boolean;
  title: string;
  ownerId: string;
  ownerName: string;
  ownerEmail: string;
  snapshot: Record<string, any>;
}> {
  if (targetType === 'resource') {
    const doc = await db.prepare('SELECT * FROM published_documents WHERE id = ? LIMIT 1').bind(targetId).first().catch(() => null);
    if (!doc) return { found: false, title: '', ownerId: '', ownerName: '', ownerEmail: '', snapshot: {} };
    const u = doc.user_id
      ? await db.prepare('SELECT name, email FROM users WHERE id = ? LIMIT 1').bind(doc.user_id).first().catch(() => null)
      : null;
    return {
      found: true,
      title: String(doc.title || doc.file_name || 'Ressource sans titre'),
      ownerId: String(doc.user_id || ''),
      ownerName: String(u?.name || doc.author_name || 'Utilisateur'),
      ownerEmail: String(u?.email || ''),
      snapshot: {
        id: doc.id,
        title: doc.title || '',
        description: doc.description || '',
        file_name: doc.file_name || '',
        file_type: doc.file_type || '',
        file_size: Number(doc.file_size || 0),
        file_url: doc.file_url || (doc.r2_key ? `${WORKER_PUBLIC_BASE_URL}/api/storage/file/${encodeURIComponent(doc.r2_key)}` : ''),
        thumb_url: doc.file_url
          ? `${doc.file_url}_thumb.png`
          : doc.r2_key
          ? `${WORKER_PUBLIC_BASE_URL}/api/storage/file/${encodeURIComponent(`${doc.r2_key}_thumb.png`)}`
          : '',
        r2_key: doc.r2_key || '',
        category: doc.category || '',
        school: doc.school || '',
        filiere: doc.filiere || '',
        matiere_name: doc.matiere_name || '',
        level: doc.level || '',
        country: doc.country || '',
        author_name: doc.author_name || u?.name || '',
        moderation_status: doc.moderation_status || 'active',
        created_at: doc.created_at || '',
      },
    };
  }

  if (targetType === 'product') {
    const prod = await db.prepare('SELECT * FROM products WHERE id = ? LIMIT 1').bind(targetId).first().catch(() => null);
    if (!prod) return { found: false, title: '', ownerId: '', ownerName: '', ownerEmail: '', snapshot: {} };
    const [u, shop] = await Promise.all([
      prod.seller_id ? db.prepare('SELECT name, email FROM users WHERE id = ? LIMIT 1').bind(prod.seller_id).first().catch(() => null) : null,
      prod.seller_id ? db.prepare('SELECT shop_name, is_blocked FROM shop_profiles WHERE user_id = ? LIMIT 1').bind(prod.seller_id).first().catch(() => null) : null,
    ]);
    const images = safeJsonParse<string[]>(prod.image_urls_json, []);
    return {
      found: true,
      title: String(prod.title || 'Produit sans titre'),
      ownerId: String(prod.seller_id || ''),
      ownerName: String(shop?.shop_name || prod.seller_name || u?.name || 'Vendeur'),
      ownerEmail: String(u?.email || ''),
      snapshot: {
        id: prod.id,
        title: prod.title || '',
        description: prod.description || '',
        price: prod.price || '',
        currency: prod.currency || 'FCFA',
        category: prod.category || '',
        images,
        image_endpoint: `${WORKER_PUBLIC_BASE_URL}/api/products/${encodeURIComponent(prod.id)}/image`,
        seller_id: prod.seller_id || '',
        seller_name: prod.seller_name || shop?.shop_name || u?.name || '',
        seller_phone: prod.seller_phone || '',
        seller_whatsapp: prod.seller_whatsapp || '',
        seller_school: prod.seller_school || '',
        seller_filiere: prod.seller_filiere || '',
        shop_blocked: Number(shop?.is_blocked || 0) === 1,
        moderation_status: prod.moderation_status || 'active',
        created_at: prod.created_at || '',
      },
    };
  }

  if (targetType === 'shop') {
    const [shop, u, prodCountRow] = await Promise.all([
      db.prepare('SELECT * FROM shop_profiles WHERE user_id = ? LIMIT 1').bind(targetId).first().catch(() => null),
      db.prepare('SELECT id, name, email, school, filiere, phone FROM users WHERE id = ? LIMIT 1').bind(targetId).first().catch(() => null),
      db.prepare('SELECT COUNT(*) as cnt FROM products WHERE seller_id = ?').bind(targetId).first().catch(() => ({ cnt: 0 })),
    ]);
    if (!shop && !u) return { found: false, title: '', ownerId: '', ownerName: '', ownerEmail: '', snapshot: {} };
    const sampleProdsRes = await db
      .prepare('SELECT id, title, price, category, image_urls_json FROM products WHERE seller_id = ? ORDER BY created_at DESC LIMIT 6')
      .bind(targetId)
      .all()
      .catch(() => ({ results: [] }));
    const shopName = String(shop?.shop_name || u?.name || 'Boutique');
    return {
      found: true,
      title: `Boutique : ${shopName}`,
      ownerId: String(targetId),
      ownerName: String(u?.name || shopName),
      ownerEmail: String(u?.email || ''),
      snapshot: {
        user_id: targetId,
        shop_name: shopName,
        shop_category: shop?.shop_category || '',
        shop_phone: shop?.shop_phone || u?.phone || '',
        shop_whatsapp: shop?.shop_whatsapp || '',
        shop_avatar_url: shop?.shop_avatar_url || '',
        is_blocked: Number(shop?.is_blocked || 0) === 1,
        products_count: Number(prodCountRow?.cnt || 0),
        sample_products: (sampleProdsRes?.results || []).map((p: any) => ({
          id: p.id,
          title: p.title,
          price: p.price,
          category: p.category,
          image: safeJsonParse<string[]>(p.image_urls_json, [])[0] || '',
        })),
      },
    };
  }

  // public_link
  const folder = await db.prepare('SELECT * FROM shared_folders WHERE id = ? LIMIT 1').bind(targetId).first().catch(() => null);
  if (!folder) return { found: false, title: '', ownerId: '', ownerName: '', ownerEmail: '', snapshot: {} };
  const [u, filesRes] = await Promise.all([
    folder.user_id ? db.prepare('SELECT name, email FROM users WHERE id = ? LIMIT 1').bind(folder.user_id).first().catch(() => null) : null,
    db.prepare('SELECT id, name, size, type, r2_key, file_url FROM shared_folder_files WHERE shared_folder_id = ? LIMIT 50').bind(targetId).all().catch(() => ({ results: [] })),
  ]);
  return {
    found: true,
    title: String(folder.title || 'Lien partagé public'),
    ownerId: String(folder.user_id || ''),
    ownerName: String(u?.name || folder.author_name || 'Utilisateur'),
    ownerEmail: String(u?.email || ''),
    snapshot: {
      id: folder.id,
      title: folder.title || '',
      description: folder.description || '',
      share_code: folder.share_code || '',
      share_url: folder.share_url || (folder.share_code ? `${APP_BASE_URL}/s/${folder.share_code}` : ''),
      category: folder.category || '',
      school: folder.school || '',
      country: folder.country || '',
      is_public: Number(folder.is_public || 0) === 1,
      public_blocked: Number(folder.public_blocked || 0) === 1,
      moderation_status: folder.moderation_status || 'active',
      downloads_count: Number(folder.downloads_count || 0),
      files: (filesRes?.results || []).map((f: any) => ({
        id: f.id,
        name: f.name || '',
        size: Number(f.size || 0),
        type: f.type || '',
        r2_key: f.r2_key || '',
        file_url: f.file_url || (f.r2_key ? `${WORKER_PUBLIC_BASE_URL}/api/storage/file/${encodeURIComponent(f.r2_key)}` : ''),
      })),
    },
  };
}

async function permanentlyDeleteTarget(
  db: any,
  bucket: any,
  targetType: ReportTargetType,
  targetId: string
): Promise<boolean> {
  if (targetType === 'resource') {
    const doc = await db.prepare('SELECT r2_key FROM published_documents WHERE id = ? LIMIT 1').bind(targetId).first().catch(() => null);
    if (doc?.r2_key && bucket) {
      await bucket.delete(String(doc.r2_key)).catch(() => {});
      await bucket.delete(`${String(doc.r2_key)}_thumb.png`).catch(() => {});
    }
    await db.prepare('DELETE FROM user_document_interactions WHERE document_id = ?').bind(targetId).run().catch(() => {});
    await db.prepare('DELETE FROM published_documents WHERE id = ?').bind(targetId).run().catch(() => {});
    return true;
  }

  if (targetType === 'product') {
    await db.prepare('DELETE FROM user_product_interactions WHERE product_id = ?').bind(targetId).run().catch(() => {});
    await db.prepare('DELETE FROM cart_items WHERE product_id = ?').bind(targetId).run().catch(() => {});
    await db.prepare('DELETE FROM products WHERE id = ?').bind(targetId).run().catch(() => {});
    return true;
  }

  if (targetType === 'public_link') {
    const filesRes = await db
      .prepare('SELECT r2_key FROM shared_folder_files WHERE shared_folder_id = ?')
      .bind(targetId)
      .all()
      .catch(() => ({ results: [] }));
    if (bucket && filesRes?.results?.length) {
      const protectedPrefixes = ['published/', 'marketplace/', 'avatars/', 'payment-methods/', 'dkd-store/', 'dkd-store-logos/', 'dkd-store-promo-images/', 'company/'];
      const refTables = ['files', 'document_files', 'classeur_files', 'image_files', 'video_files', 'audio_files', 'download_files', 'secure_files', 'trash_files', 'study_imported_files', 'published_documents', 'dp_files', 'dp_file_versions', 'mp_task_photos', 'mp_documents'];
      for (const f of filesRes.results) {
        const rk = String(f.r2_key || '').trim();
        if (!rk || protectedPrefixes.some((p) => rk.startsWith(p))) continue;
        const otherShare = await db
          .prepare('SELECT COUNT(*) as cnt FROM shared_folder_files WHERE shared_folder_id != ? AND r2_key = ?')
          .bind(targetId, rk)
          .first()
          .catch(() => ({ cnt: 1 }));
        let totalRefs = Number(otherShare?.cnt || 0);
        if (totalRefs === 0) {
          for (const tbl of refTables) {
            const row = await db
              .prepare(`SELECT COUNT(*) as cnt FROM ${tbl} WHERE r2_key = ?`)
              .bind(rk)
              .first()
              .catch(() => ({ cnt: 0 }));
            totalRefs += Number(row?.cnt || 0);
            if (totalRefs > 0) break;
          }
        }
        if (totalRefs === 0) {
          await bucket.delete(rk).catch(() => {});
        }
      }
    }
    await db.prepare('DELETE FROM shared_folder_files WHERE shared_folder_id = ?').bind(targetId).run().catch(() => {});
    await db.prepare('DELETE FROM shared_folder_downloads WHERE shared_folder_id = ?').bind(targetId).run().catch(() => {});
    await db.prepare('DELETE FROM shared_folders WHERE id = ?').bind(targetId).run().catch(() => {});
    return true;
  }

  return false;
}

async function setTargetModerationStatus(
  db: any,
  targetType: ReportTargetType,
  targetId: string,
  status: 'active' | 'hidden' | 'quarantined',
  reason: string
): Promise<void> {
  if (targetType === 'resource') {
    await db
      .prepare('UPDATE published_documents SET moderation_status = ?, moderation_reason = ?, moderated_at = CURRENT_TIMESTAMP WHERE id = ?')
      .bind(status, reason, targetId)
      .run()
      .catch(() => {});
  } else if (targetType === 'product') {
    await db
      .prepare('UPDATE products SET moderation_status = ?, moderation_reason = ?, moderated_at = CURRENT_TIMESTAMP WHERE id = ?')
      .bind(status, reason, targetId)
      .run()
      .catch(() => {});
  } else if (targetType === 'public_link') {
    await db
      .prepare('UPDATE shared_folders SET moderation_status = ?, moderated_at = CURRENT_TIMESTAMP WHERE id = ?')
      .bind(status, targetId)
      .run()
      .catch(() => {});
  }
}

async function extractSafeUser(request: Request, url: URL, ctx: ModerationContext, bodyUserId?: string): Promise<{
  userId: string;
  userName: string;
  userEmail: string;
} | null> {
  const authHeader = String(request.headers.get('Authorization') || '').trim();
  const hasBearer = authHeader.toLowerCase().startsWith('bearer ') && authHeader.length > 10;

  let user: any = null;
  try {
    user = await ctx.getAuthUser(request);
  } catch {}
  let uid = String(user?.userId || user?.id || '').trim();

  // Sécurité anti-IDOR stricte : si un jeton Bearer a été fourni mais refusé/révoqué, on rejette immédiatement
  if (hasBearer && !uid) {
    return null;
  }

  if (!uid && ctx.extractUserId) {
    try {
      uid = String((await ctx.extractUserId()) || '').trim();
    } catch {}
  }
  if (!uid || uid === 'default-user') return null;

  let userName = String(user?.name || '').trim();
  let userEmail = String(user?.email || '').trim();
  if (ctx.db && (!userName || !userEmail)) {
    const row = await ctx.db
      .prepare('SELECT name, email FROM users WHERE id = ? LIMIT 1')
      .bind(uid)
      .first()
      .catch(() => null);
    if (row) {
      userName = userName || String(row.name || '').trim();
      userEmail = userEmail || String(row.email || '').trim();
    }
  }
  return { userId: uid, userName: userName || 'Utilisateur', userEmail };
}

function getTargetTypeLabelFr(t: string): string {
  if (t === 'product') return 'Produit en vente';
  if (t === 'shop') return 'Boutique';
  if (t === 'resource') return 'Fichier Ressource';
  if (t === 'public_link') return 'Lien partagé public';
  return 'Contenu';
}

function getSupportSigningSecret(rawEnv: Record<string, any>): string {
  return String(
    rawEnv?.JWT_SECRET ||
      rawEnv?.STUDYCLOUD_JWT_SECRET ||
      rawEnv?.ADMIN_API_SECRET ||
      rawEnv?.STUDYCLOUD_ADMIN_SECRET ||
      ''
  ).trim();
}

function isTrustedSupportCorsOrigin(origin?: string | null): boolean {
  if (!origin) return false;
  const o = origin.trim();
  return (
    /^https:\/\/([a-z0-9-]+\.)?dkd-technologies\.com$/i.test(o) ||
    /^https:\/\/([a-z0-9-]+\.)?delmaskouassidibi\.workers\.dev$/i.test(o) ||
    /^https:\/\/([a-z0-9-]+\.)?studycloud\.workers\.dev$/i.test(o) ||
    /^https?:\/\/localhost(:\d+)?$/i.test(o) ||
    /^https?:\/\/127\.0\.0\.1(:\d+)?$/i.test(o)
  );
}

async function computeSupportHmacHex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('');
}

function constantTimeHexEq(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function signSupportAttachmentUrl(
  rawUrl: string,
  r2Key: string,
  rawEnv: Record<string, any>,
  ttlMs = 24 * 3600 * 1000
): Promise<string> {
  if (!rawUrl || !r2Key) return rawUrl;
  const secret = getSupportSigningSecret(rawEnv);
  if (!secret) return rawUrl;
  const cleanUrl = rawUrl.split('?')[0];
  const exp = String(Date.now() + ttlMs);
  const sig = await computeSupportHmacHex(secret, `support-att:${r2Key}:${exp}`);
  return `${cleanUrl}?exp=${exp}&sig=${sig}`;
}

async function verifySupportAttachmentSig(
  r2Key: string,
  expStr: string,
  sig: string,
  rawEnv: Record<string, any>
): Promise<boolean> {
  const secret = getSupportSigningSecret(rawEnv);
  if (!secret || !r2Key || !expStr || !sig) return false;
  const expMs = Number(expStr);
  if (!Number.isFinite(expMs) || expMs <= Date.now()) return false;
  const expected = await computeSupportHmacHex(secret, `support-att:${r2Key}:${expStr}`);
  return constantTimeHexEq(sig.trim().toLowerCase(), expected.toLowerCase());
}

async function signSupportMessagesList(messages: any[], rawEnv: Record<string, any>): Promise<any[]> {
  if (!Array.isArray(messages) || messages.length === 0) return [];
  return Promise.all(
    messages.map(async (m) => {
      if (m && m.image_url && m.image_r2_key) {
        const signed = await signSupportAttachmentUrl(String(m.image_url), String(m.image_r2_key), rawEnv);
        return { ...m, image_url: signed };
      }
      return m;
    })
  );
}

// ============================================================================
// ROUTEUR PRINCIPAL MODÉRATION, OBSERVATION & SUPPORT
// ============================================================================

export async function handleModerationAndSupportRoutes(
  request: Request,
  url: URL,
  path: string,
  method: string,
  ctx: ModerationContext
): Promise<Response | null> {
  const { db, bucket, rawEnv, origin, jsonResponse, errorResponse, fetchFn } = ctx;
  if (!db) return null;

  // --------------------------------------------------------------------------
  // 1. SERVIR LES PIÈCES JOINTES IMAGES DU SERVICE CLIENT (AUTH / HMAC STRICT)
  // --------------------------------------------------------------------------
  if (path.startsWith('/api/support/attachments/') && method === 'GET') {
    let key = '';
    try {
      key = decodeURIComponent(path.replace('/api/support/attachments/', ''));
    } catch {
      return errorResponse('Pièce jointe invalide', 400, origin);
    }
    if (!key || !key.startsWith('support-attachments/') || key.includes('..') || key.includes('\\')) {
      return errorResponse('Pièce jointe invalide', 400, origin);
    }

    // Sécurité anti-IDOR : exige une signature HMAC valide (?exp=&sig=), une clé admin valide, OU le JWT du propriétaire
    const expStr = url.searchParams.get('exp') || '';
    const sigStr = url.searchParams.get('sig') || '';
    let authorized = await verifySupportAttachmentSig(key, expStr, sigStr, rawEnv);
    if (!authorized && verifyModerationAdminAuth(request, rawEnv)) {
      authorized = true;
    }
    if (!authorized) {
      const authUser = await extractSafeUser(request, url, ctx);
      if (authUser?.userId && key.startsWith(`support-attachments/${authUser.userId}/`)) {
        authorized = true;
      }
    }
    if (!authorized) {
      return errorResponse('Authentification requise pour accéder à cette pièce jointe.', 401, origin);
    }

    if (!bucket) return errorResponse('Stockage indisponible', 503, origin);
    const obj = await bucket.get(key).catch(() => null);
    if (!obj) return errorResponse('Image introuvable', 404, origin);
    const rawCt = String(obj.httpMetadata?.contentType || 'image/jpeg').toLowerCase();
    const safeCt = ['image/jpeg', 'image/png', 'image/webp'].includes(rawCt) ? rawCt : 'image/jpeg';
    const headers = new Headers();
    headers.set('Content-Type', safeCt);
    headers.set('Content-Disposition', 'inline');
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('Content-Security-Policy', "default-src 'none'; sandbox");
    headers.set('Cross-Origin-Resource-Policy', 'cross-origin');
    headers.set('Cache-Control', 'private, max-age=3600');
    if (origin && isTrustedSupportCorsOrigin(origin)) {
      headers.set('Access-Control-Allow-Origin', origin);
      headers.set('Vary', 'Origin');
    }
    return new Response(obj.body, { status: 200, headers });
  }

  // --------------------------------------------------------------------------
  // 2. ROUTES UTILISATEUR : SIGNALEMENTS, STATUT BLOCAGE & SUPPORT
  // --------------------------------------------------------------------------

  // GET /api/moderation/my-status
  if (path === '/api/moderation/my-status' && method === 'GET') {
    await ensureModerationAndSupportTables(db);
    const auth = await extractSafeUser(request, url, ctx);
    if (!auth) {
      return jsonResponse({
        success: true,
        shopBlocked: false,
        shopBlockReason: '',
        resourcePublishBlocked: false,
        publicLinkBlocked: false,
        unreadNotifications: 0,
        unreadSupport: 0,
        unreadIssues: 0,
        totalUnread: 0,
        latestUnreadKey: '',
      }, 200, origin);
    }
    await cleanupExpiredSupportConversations(db, bucket).catch(() => {});

    const [restrictions, unreadNotifRow, unreadChatRow, unreadIssueRow, latestNotifRow, latestConvRow] = await Promise.all([
      getUserModerationRestrictions(db, auth.userId),
      db
        .prepare('SELECT COUNT(*) as cnt FROM notifications WHERE user_id = ? AND is_read = 0')
        .bind(auth.userId)
        .first()
        .catch(() => ({ cnt: 0 })),
      db
        .prepare("SELECT COALESCE(SUM(unread_by_user), 0) as cnt FROM support_conversations WHERE user_id = ? AND unread_by_user > 0 AND (COALESCE(thread_type, 'chat') IN ('chat', 'admin_direct') OR category IN ('chat', 'admin_direct'))")
        .bind(auth.userId)
        .first()
        .catch(() => ({ cnt: 0 })),
      db
        .prepare("SELECT COUNT(*) as cnt FROM support_conversations WHERE user_id = ? AND unread_by_user > 0 AND COALESCE(thread_type, 'personal_issue') = 'personal_issue' AND category NOT IN ('chat', 'admin_direct')")
        .bind(auth.userId)
        .first()
        .catch(() => ({ cnt: 0 })),
      db
        .prepare('SELECT id, created_at FROM notifications WHERE user_id = ? AND is_read = 0 ORDER BY created_at DESC LIMIT 1')
        .bind(auth.userId)
        .first()
        .catch(() => null),
      db
        .prepare('SELECT id, last_message_at FROM support_conversations WHERE user_id = ? AND unread_by_user > 0 ORDER BY last_message_at DESC LIMIT 1')
        .bind(auth.userId)
        .first()
        .catch(() => null),
    ]);

    const unreadNotifications = Number(unreadNotifRow?.cnt || 0);
    const unreadSupport = Number(unreadChatRow?.cnt || 0);
    const unreadIssues = Number(unreadIssueRow?.cnt || 0);
    const totalUnread = unreadNotifications + unreadSupport + unreadIssues;
    const latestUnreadKey = totalUnread > 0
      ? `${latestNotifRow?.id || ''}:${latestNotifRow?.created_at || ''}|${latestConvRow?.id || ''}:${latestConvRow?.last_message_at || ''}|${totalUnread}`
      : '';

    return jsonResponse(
      {
        success: true,
        shopBlocked: restrictions.shopBlocked,
        shopBlockReason: restrictions.shopBlockReason,
        shopBlockedAt: restrictions.shopBlockedAt,
        resourcePublishBlocked: restrictions.resourcePublishBlocked,
        resourceBlockReason: restrictions.resourceBlockReason,
        publicLinkBlocked: restrictions.publicLinkBlocked,
        publicLinkBlockReason: restrictions.publicLinkBlockReason,
        unreadNotifications,
        unreadSupport,
        unreadIssues,
        totalUnread,
        latestUnreadKey,
      },
      200,
      origin
    );
  }

  // POST /api/reports — Soumettre un signalement (produit, boutique, ressource, lien public)
  if (path === '/api/reports' && method === 'POST') {
    await ensureModerationAndSupportTables(db);
    const body: any = await request.json().catch(() => ({}));
    const auth = await extractSafeUser(request, url, ctx, body.reporterId || body.userId);
    if (!auth) return errorResponse('Vous devez être connecté pour envoyer un signalement.', 401, origin);

    // Protection anti-spam : maximum 10 signalements par heure par utilisateur
    const rateRow = await db
      .prepare("SELECT COUNT(*) as cnt FROM content_reports WHERE reporter_id = ? AND created_at >= datetime('now', '-1 hour')")
      .bind(auth.userId)
      .first()
      .catch(() => ({ cnt: 0 }));
    if (Number(rateRow?.cnt || 0) >= 10) {
      return errorResponse('Trop de signalements envoyés en peu de temps. Merci de patienter avant de réessayer.', 429, origin);
    }

    const targetType = String(body.targetType || '').trim() as ReportTargetType;
    const targetId = String(body.targetId || '').trim();
    const reasonCode = String(body.reasonCode || 'other').trim().slice(0, 80);
    const reasonLabel = String(body.reasonLabel || '').trim().slice(0, 200);
    const details = String(body.details || '').trim().slice(0, 2000);

    if (!['product', 'shop', 'resource', 'public_link'].includes(targetType)) {
      return errorResponse('Type de contenu signalé invalide.', 400, origin);
    }
    if (!targetId) return errorResponse('Identifiant du contenu manquant.', 400, origin);
    if (!reasonLabel && !details) {
      return errorResponse('Veuillez sélectionner un motif ou décrire le problème.', 400, origin);
    }

    const resolved = await resolveTargetSnapshot(db, targetType, targetId);
    if (!resolved.found) {
      return errorResponse('Cet élément est introuvable ou a déjà été supprimé.', 404, origin);
    }

    if (resolved.ownerId && resolved.ownerId === auth.userId) {
      return errorResponse(
        'Vous ne pouvez pas signaler votre propre contenu. Vous pouvez le modifier ou le supprimer directement.',
        400,
        origin
      );
    }

    // Anti-doublon par utilisateur sur un même élément actif
    const existingReport = await db
      .prepare(
        `SELECT id FROM content_reports
         WHERE target_type = ? AND target_id = ? AND reporter_id = ? AND status IN ('pending', 'quarantined')
         LIMIT 1`
      )
      .bind(targetType, targetId, auth.userId)
      .first()
      .catch(() => null);

    if (existingReport) {
      return jsonResponse(
        {
          success: false,
          alreadyReported: true,
          error: 'Vous avez déjà signalé cet élément. Notre équipe de modération l’examine.',
        },
        409,
        origin
      );
    }

    const reportId = `rep_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    await db
      .prepare(
        `INSERT INTO content_reports (
          id, target_type, target_id, target_title, target_owner_id, target_owner_name, target_owner_email,
          reporter_id, reporter_name, reporter_email, reason_code, reason_label, details, snapshot_json, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', CURRENT_TIMESTAMP)`
      )
      .bind(
        reportId,
        targetType,
        targetId,
        resolved.title,
        resolved.ownerId,
        resolved.ownerName,
        resolved.ownerEmail,
        auth.userId,
        auth.userName,
        auth.userEmail,
        reasonCode,
        reasonLabel || 'Signalement utilisateur',
        details,
        JSON.stringify(resolved.snapshot)
      )
      .run();

    // Vérifier le seuil de quarantaine automatique configuré par l'admin selon le type
    const { quarantineThresholds } = await getModerationSettings(db);
    let autoQuarantined = false;
    const threshold =
      targetType === 'product'
        ? quarantineThresholds.product
        : targetType === 'resource'
        ? quarantineThresholds.resource
        : targetType === 'public_link'
        ? quarantineThresholds.public_link
        : 0;

    if (threshold > 0) {
      const cntRow = await db
        .prepare(
          `SELECT COUNT(DISTINCT reporter_id) as cnt
           FROM content_reports
           WHERE target_type = ? AND target_id = ? AND status IN ('pending', 'quarantined')`
        )
        .bind(targetType, targetId)
        .first()
        .catch(() => ({ cnt: 0 }));

      if (Number(cntRow?.cnt || 0) >= threshold) {
        autoQuarantined = true;
        const qReason = `Mis en quarantaine automatiquement après ${cntRow.cnt} signalements d'utilisateurs distincts.`;
        await setTargetModerationStatus(db, targetType, targetId, 'quarantined', qReason);
        await db
          .prepare(
            `UPDATE content_reports
             SET status = 'quarantined', admin_note = CASE WHEN admin_note = '' THEN ? ELSE admin_note END
             WHERE target_type = ? AND target_id = ? AND status = 'pending'`
          )
          .bind(qReason, targetType, targetId)
          .run()
          .catch(() => {});

        if (resolved.ownerId) {
          await sendStudyCloudDirectEmail(db, rawEnv, {
            userId: resolved.ownerId,
            toEmail: resolved.ownerEmail,
            userName: resolved.ownerName,
            subject: `⚠️ Contenu mis en vérification — ${resolved.title}`,
            badgeText: 'Mise en vérification',
            badgeBg: '#fef3c7',
            badgeColor: '#92400e',
            title: `Votre contenu « ${resolved.title} » est temporairement masqué`,
            messageBody:
              "Suite à plusieurs signalements de la communauté, cet élément a été placé temporairement en vérification par notre système automatique. Notre équipe de modération l'examinera rapidement.",
            detailsRows: [
              { label: 'Type', value: getTargetTypeLabelFr(targetType) },
              { label: 'Élément', value: resolved.title },
              { label: 'Statut', value: 'En vérification (Quarantaine)' },
            ],
            sendEmail: true,
            notificationCategory: 'moderation',
            itemRef: resolved.title,
            meta: { reportId, targetType, targetId },
            fetchFn,
          });
        }
      }
    }

    // Confirmation au signaleur dans son Centre de Notifications
    await insertUserNotification(db, {
      userId: auth.userId,
      title: `Signalement envoyé — ${resolved.title}`,
      description: `Merci pour votre vigilance. Votre signalement (${reasonLabel || 'Signalement'}) concernant « ${resolved.title} » a bien été transmis à l'équipe StudyCloud.`,
      category: 'moderation',
      type: 'report_submitted',
      itemRef: resolved.title,
      meta: { reportId, targetType, targetId, status: autoQuarantined ? 'quarantined' : 'pending' },
    });

    return jsonResponse(
      {
        success: true,
        id: reportId,
        autoQuarantined,
        message: 'Votre signalement a bien été envoyé à l’équipe de modération. Merci !',
      },
      201,
      origin
    );
  }

  // GET /api/reports/my — Signalements envoyés par l'utilisateur + décisions sur ses propres contenus
  if (path === '/api/reports/my' && method === 'GET') {
    await ensureModerationAndSupportTables(db);
    const auth = await extractSafeUser(request, url, ctx);
    if (!auth) return errorResponse('Authentification requise', 401, origin);

    const [sentRes, receivedRes] = await Promise.all([
      db
        .prepare(
          `SELECT id, target_type, target_id, target_title, reason_label, details, status, admin_action, admin_note, resolved_at, created_at
           FROM content_reports
           WHERE reporter_id = ?
           ORDER BY created_at DESC LIMIT 80`
        )
        .bind(auth.userId)
        .all()
        .catch(() => ({ results: [] })),
      db
        .prepare(
          `SELECT id, target_type, target_id, target_title, reason_label, status, admin_action, admin_note, resolved_at, created_at
           FROM content_reports
           WHERE target_owner_id = ? AND status IN ('quarantined', 'resolved')
           ORDER BY created_at DESC LIMIT 50`
        )
        .bind(auth.userId)
        .all()
        .catch(() => ({ results: [] })),
    ]);

    return jsonResponse(
      {
        success: true,
        sentReports: sentRes?.results || [],
        moderationDecisions: receivedRes?.results || [],
      },
      200,
      origin
    );
  }

  // GET /api/support/chat — Fil continu style WhatsApp (Service client direct)
  if (path === '/api/support/chat' && method === 'GET') {
    await ensureModerationAndSupportTables(db);
    const auth = await extractSafeUser(request, url, ctx);
    if (!auth) return errorResponse('Authentification requise', 401, origin);
    await cleanupExpiredSupportConversations(db, bucket).catch(() => {});

    const convRes = await db
      .prepare(
        `SELECT * FROM support_conversations
         WHERE user_id = ?
           AND (COALESCE(thread_type, 'chat') IN ('chat', 'admin_direct') OR category IN ('chat', 'admin_direct'))
         ORDER BY created_at ASC LIMIT 20`
      )
      .bind(auth.userId)
      .all()
      .catch(() => ({ results: [] }));

    const chatConvs: any[] = convRes?.results || [];
    const mergedMessages: any[] = [];
    let unreadCount = 0;
    for (const c of chatConvs) {
      unreadCount += Number(c.unread_by_user || 0);
      const mRes = await db
        .prepare('SELECT * FROM support_messages WHERE conversation_id = ? ORDER BY created_at ASC LIMIT 300')
        .bind(c.id)
        .all()
        .catch(() => ({ results: [] }));
      for (const m of mRes?.results || []) {
        mergedMessages.push(m);
      }
    }
    mergedMessages.sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')));

    const primaryConv = chatConvs[chatConvs.length - 1] || null;
    const { supportAutoExpireDays } = await getModerationSettings(db);
    const signedMessages = await signSupportMessagesList(mergedMessages, rawEnv);

    return jsonResponse(
      {
        success: true,
        conversationId: primaryConv?.id || null,
        status: primaryConv?.status || 'open',
        unreadCount,
        messages: signedMessages,
        supportAutoExpireDays,
      },
      200,
      origin
    );
  }

  // POST /api/support/chat/read — Marquer tout le chat Service client comme lu
  if (path === '/api/support/chat/read' && method === 'POST') {
    await ensureModerationAndSupportTables(db);
    const body: any = await request.json().catch(() => ({}));
    const auth = await extractSafeUser(request, url, ctx, body.userId);
    if (!auth) return errorResponse('Authentification requise', 401, origin);

    await db
      .prepare(
        `UPDATE support_conversations
         SET unread_by_user = 0
         WHERE user_id = ?
           AND (COALESCE(thread_type, 'chat') IN ('chat', 'admin_direct') OR category IN ('chat', 'admin_direct'))`
      )
      .bind(auth.userId)
      .run()
      .catch(() => {});

    return jsonResponse({ success: true }, 200, origin);
  }

  // POST /api/support/chat/send — Envoyer un message dans le chat WhatsApp Service client (image JPG/PNG/WEBP uniquement)
  if (path === '/api/support/chat/send' && method === 'POST') {
    await ensureModerationAndSupportTables(db);
    const parsed = await parseSupportPayload(request);
    if (parsed.error) return errorResponse(parsed.error, 400, origin);

    const auth = await extractSafeUser(request, url, ctx, parsed.userId);
    if (!auth) return errorResponse('Authentification requise pour discuter avec le service client.', 401, origin);

    if (!parsed.body && !parsed.imageBytes) {
      return errorResponse('Veuillez écrire un message ou joindre une image.', 400, origin);
    }

    // Protection anti-spam : max 30 messages / 10 minutes
    const rateRow = await db
      .prepare("SELECT COUNT(*) as cnt FROM support_messages WHERE sender_id = ? AND sender_role = 'user' AND created_at >= datetime('now', '-10 minutes')")
      .bind(auth.userId)
      .first()
      .catch(() => ({ cnt: 0 }));
    if (Number(rateRow?.cnt || 0) >= 30) {
      return errorResponse('Vous envoyez des messages trop rapidement. Patientez quelques instants.', 429, origin);
    }

    let existingConv = await db
      .prepare(
        `SELECT * FROM support_conversations
         WHERE user_id = ?
           AND (COALESCE(thread_type, 'chat') IN ('chat', 'admin_direct') OR category IN ('chat', 'admin_direct'))
         ORDER BY last_message_at DESC LIMIT 1`
      )
      .bind(auth.userId)
      .first()
      .catch(() => null);

    let convId = existingConv?.id ? String(existingConv.id) : '';
    const msgId = `smsg_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    let imageR2Key = '';
    let imageUrl = '';
    const preview = (parsed.body || '📷 Photo').slice(0, 180);

    if (!convId) {
      convId = `chat_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
      await db
        .prepare(
          `INSERT INTO support_conversations (
            id, user_id, user_name, user_email, subject, category, thread_type, status,
            last_message_preview, last_message_at, unread_by_admin, unread_by_user, created_at, updated_at
          ) VALUES (?, ?, ?, ?, 'Discussion Service client', 'chat', 'chat', 'open', ?, CURRENT_TIMESTAMP, 1, 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
        )
        .bind(convId, auth.userId, auth.userName, auth.userEmail, preview)
        .run();
    } else {
      await db
        .prepare(
          `UPDATE support_conversations
           SET status = 'open',
               thread_type = 'chat',
               user_name = ?,
               user_email = ?,
               last_message_preview = ?,
               last_message_at = CURRENT_TIMESTAMP,
               unread_by_admin = COALESCE(unread_by_admin, 0) + 1,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`
        )
        .bind(auth.userName, auth.userEmail, preview, convId)
        .run();
    }

    if (parsed.imageBytes && bucket) {
      imageR2Key = `support-attachments/${auth.userId}/${convId}/${msgId}.${parsed.imageExt || 'jpg'}`;
      await bucket.put(imageR2Key, parsed.imageBytes, {
        httpMetadata: { contentType: parsed.imageMime || 'image/jpeg' },
      });
      imageUrl = `${WORKER_PUBLIC_BASE_URL}/api/support/attachments/${encodeURIComponent(imageR2Key)}`;
    }

    await db
      .prepare(
        `INSERT INTO support_messages (
          id, conversation_id, sender_role, sender_id, sender_name, body, image_r2_key, image_url, sent_email, created_at
        ) VALUES (?, ?, 'user', ?, ?, ?, ?, ?, 0, CURRENT_TIMESTAMP)`
      )
      .bind(msgId, convId, auth.userId, auth.userName, parsed.body.slice(0, 4000), imageR2Key, imageUrl)
      .run();

    const signedImageUrl = imageUrl && imageR2Key ? await signSupportAttachmentUrl(imageUrl, imageR2Key, rawEnv) : imageUrl;

    return jsonResponse(
      {
        success: true,
        conversationId: convId,
        message: {
          id: msgId,
          conversation_id: convId,
          sender_role: 'user',
          sender_id: auth.userId,
          sender_name: auth.userName,
          body: parsed.body.slice(0, 4000),
          image_url: signedImageUrl,
          created_at: new Date().toISOString(),
        },
      },
      201,
      origin
    );
  }

  // GET /api/support/conversations — Conversations support / Problèmes personnels de l'utilisateur
  if (path === '/api/support/conversations' && method === 'GET') {
    await ensureModerationAndSupportTables(db);
    const auth = await extractSafeUser(request, url, ctx);
    if (!auth) return errorResponse('Authentification requise', 401, origin);

    await cleanupExpiredSupportConversations(db, bucket).catch(() => {});
    const reqThreadType = String(url.searchParams.get('threadType') || 'all').trim();

    const convRes = await db
      .prepare('SELECT * FROM support_conversations WHERE user_id = ? ORDER BY last_message_at DESC LIMIT 60')
      .bind(auth.userId)
      .all()
      .catch(() => ({ results: [] }));

    let convs: any[] = convRes?.results || [];
    if (reqThreadType === 'personal_issue') {
      convs = convs.filter((c) => c.thread_type !== 'chat' && c.category !== 'chat' && c.category !== 'admin_direct');
    } else if (reqThreadType === 'chat') {
      convs = convs.filter((c) => c.thread_type === 'chat' || c.category === 'chat' || c.category === 'admin_direct');
    }

    const withMessages: any[] = [];
    for (const c of convs) {
      const mRes = await db
        .prepare('SELECT * FROM support_messages WHERE conversation_id = ? ORDER BY created_at ASC LIMIT 200')
        .bind(c.id)
        .all()
        .catch(() => ({ results: [] }));
      const signedMsgs = await signSupportMessagesList(mRes?.results || [], rawEnv);
      withMessages.push({ ...c, messages: signedMsgs });
    }

    const { supportAutoExpireDays } = await getModerationSettings(db);
    return jsonResponse(
      {
        success: true,
        data: withMessages,
        supportAutoExpireDays,
      },
      200,
      origin
    );
  }

  // Helper extraction message + image optionnelle (strictement image JPG/PNG/WEBP)
  async function parseSupportPayload(req: Request): Promise<{
    subject: string;
    category: string;
    body: string;
    userId?: string;
    relatedReportId?: string;
    imageBytes?: Uint8Array;
    imageMime?: string;
    imageExt?: string;
    error?: string;
  }> {
    const ct = (req.headers.get('Content-Type') || '').toLowerCase();
    if (ct.includes('multipart/form-data')) {
      const fd = await req.formData();
      const subject = String(fd.get('subject') || '').trim();
      const category = String(fd.get('category') || 'support').trim();
      const bodyText = String(fd.get('body') || fd.get('message') || '').trim();
      const userId = String(fd.get('userId') || '').trim() || undefined;
      const relatedReportId = String(fd.get('relatedReportId') || '').trim() || undefined;
      const fileEntry = fd.get('image') || fd.get('file');
      if (fileEntry && typeof fileEntry !== 'string') {
        const ab = await (fileEntry as File).arrayBuffer();
        const bytes = new Uint8Array(ab);
        const check = validateSupportImageUpload(bytes, (fileEntry as File).type, (fileEntry as File).name);
        if (!check.valid) return { subject, category, body: bodyText, userId, error: check.error };
        return {
          subject,
          category,
          body: bodyText,
          userId,
          relatedReportId,
          imageBytes: bytes,
          imageMime: check.mimeType,
          imageExt: check.ext,
        };
      }
      return { subject, category, body: bodyText, userId, relatedReportId };
    }

    const json: any = await req.json().catch(() => ({}));
    const subject = String(json.subject || '').trim();
    const category = String(json.category || 'support').trim();
    const bodyText = String(json.body || json.message || '').trim();
    const userId = String(json.userId || '').trim() || undefined;
    const relatedReportId = String(json.relatedReportId || '').trim() || undefined;

    if (json.imageBase64) {
      const decoded = decodeBase64DataUrl(String(json.imageBase64));
      if (!decoded) {
        return {
          subject,
          category,
          body: bodyText,
          userId,
          error: 'Format d’image invalide. Seules les images JPG, PNG ou WEBP sont autorisées.',
        };
      }
      const check = validateSupportImageUpload(decoded.bytes, decoded.mimeType, json.imageName);
      if (!check.valid) return { subject, category, body: bodyText, userId, error: check.error };
      return {
        subject,
        category,
        body: bodyText,
        userId,
        relatedReportId,
        imageBytes: decoded.bytes,
        imageMime: check.mimeType,
        imageExt: check.ext,
      };
    }

    return { subject, category, body: bodyText, userId, relatedReportId };
  }

  // POST /api/support/conversations — Créer un signalement de problème personnel (image uniquement autorisée)
  if (path === '/api/support/conversations' && method === 'POST') {
    await ensureModerationAndSupportTables(db);
    const parsed = await parseSupportPayload(request);
    if (parsed.error) return errorResponse(parsed.error, 400, origin);

    const auth = await extractSafeUser(request, url, ctx, parsed.userId);
    if (!auth) return errorResponse('Authentification requise pour envoyer votre demande.', 401, origin);

    if (!parsed.body && !parsed.imageBytes) {
      return errorResponse('Veuillez décrire le problème ou joindre une capture d’écran.', 400, origin);
    }

    // Protection anti-spam : max 6 nouveaux tickets / heure
    const rateRow = await db
      .prepare("SELECT COUNT(*) as cnt FROM support_conversations WHERE user_id = ? AND created_at >= datetime('now', '-1 hour')")
      .bind(auth.userId)
      .first()
      .catch(() => ({ cnt: 0 }));
    if (Number(rateRow?.cnt || 0) >= 6) {
      return errorResponse('Vous avez envoyé trop de demandes récemment. Merci de patienter avant d’en créer une nouvelle.', 429, origin);
    }

    const convId = `issue_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const msgId = `smsg_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    let imageR2Key = '';
    let imageUrl = '';

    if (parsed.imageBytes && bucket) {
      imageR2Key = `support-attachments/${auth.userId}/${convId}/${msgId}.${parsed.imageExt || 'jpg'}`;
      await bucket.put(imageR2Key, parsed.imageBytes, {
        httpMetadata: { contentType: parsed.imageMime || 'image/jpeg' },
      });
      imageUrl = `${WORKER_PUBLIC_BASE_URL}/api/support/attachments/${encodeURIComponent(imageR2Key)}`;
    }

    const cleanSubject = (parsed.subject || 'Signalement de problème personnel').slice(0, 160);
    const cleanCategory = ['support', 'moderation', 'billing', 'bug', 'shop', 'storage', 'account', 'other'].includes(parsed.category)
      ? parsed.category
      : 'other';
    const preview = (parsed.body || '[Capture image]').slice(0, 180);

    await db
      .prepare(
        `INSERT INTO support_conversations (
          id, user_id, user_name, user_email, subject, category, thread_type, status, related_report_id,
          last_message_preview, last_message_at, unread_by_admin, unread_by_user, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'personal_issue', 'open', ?, ?, CURRENT_TIMESTAMP, 1, 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
      )
      .bind(
        convId,
        auth.userId,
        auth.userName,
        auth.userEmail,
        cleanSubject,
        cleanCategory,
        parsed.relatedReportId || null,
        preview
      )
      .run();

    await db
      .prepare(
        `INSERT INTO support_messages (
          id, conversation_id, sender_role, sender_id, sender_name, body, image_r2_key, image_url, sent_email, created_at
        ) VALUES (?, ?, 'user', ?, ?, ?, ?, ?, 0, CURRENT_TIMESTAMP)`
      )
      .bind(msgId, convId, auth.userId, auth.userName, parsed.body.slice(0, 4000), imageR2Key, imageUrl)
      .run();

    const signedImageUrl = imageUrl && imageR2Key ? await signSupportAttachmentUrl(imageUrl, imageR2Key, rawEnv) : imageUrl;

    return jsonResponse(
      {
        success: true,
        conversationId: convId,
        messageId: msgId,
        imageUrl: signedImageUrl,
        message: 'Votre message a bien été envoyé au service client StudyCloud.',
      },
      201,
      origin
    );
  }

  // POST /api/support/conversations/:id/messages — Réponse utilisateur dans une conversation existante
  if (path.match(/^\/api\/support\/conversations\/[^/]+\/messages$/) && method === 'POST') {
    await ensureModerationAndSupportTables(db);
    const convId = decodeURIComponent(path.split('/')[4]);
    const parsed = await parseSupportPayload(request);
    if (parsed.error) return errorResponse(parsed.error, 400, origin);

    const auth = await extractSafeUser(request, url, ctx, parsed.userId);
    if (!auth) return errorResponse('Authentification requise', 401, origin);

    const conv = await db
      .prepare('SELECT * FROM support_conversations WHERE id = ? AND user_id = ? LIMIT 1')
      .bind(convId, auth.userId)
      .first()
      .catch(() => null);
    if (!conv) return errorResponse('Conversation introuvable', 404, origin);

    if (!parsed.body && !parsed.imageBytes) {
      return errorResponse('Message ou image requis.', 400, origin);
    }

    // Protection anti-spam : max 30 messages / 10 minutes
    const rateRow = await db
      .prepare("SELECT COUNT(*) as cnt FROM support_messages WHERE sender_id = ? AND sender_role = 'user' AND created_at >= datetime('now', '-10 minutes')")
      .bind(auth.userId)
      .first()
      .catch(() => ({ cnt: 0 }));
    if (Number(rateRow?.cnt || 0) >= 30) {
      return errorResponse('Vous envoyez des messages trop rapidement. Patientez quelques instants.', 429, origin);
    }

    const msgId = `smsg_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    let imageR2Key = '';
    let imageUrl = '';
    if (parsed.imageBytes && bucket) {
      imageR2Key = `support-attachments/${auth.userId}/${convId}/${msgId}.${parsed.imageExt || 'jpg'}`;
      await bucket.put(imageR2Key, parsed.imageBytes, {
        httpMetadata: { contentType: parsed.imageMime || 'image/jpeg' },
      });
      imageUrl = `${WORKER_PUBLIC_BASE_URL}/api/support/attachments/${encodeURIComponent(imageR2Key)}`;
    }

    await db
      .prepare(
        `INSERT INTO support_messages (
          id, conversation_id, sender_role, sender_id, sender_name, body, image_r2_key, image_url, sent_email, created_at
        ) VALUES (?, ?, 'user', ?, ?, ?, ?, ?, 0, CURRENT_TIMESTAMP)`
      )
      .bind(msgId, convId, auth.userId, auth.userName, parsed.body.slice(0, 4000), imageR2Key, imageUrl)
      .run();

    await db
      .prepare(
        `UPDATE support_conversations
         SET status = 'open',
             last_message_preview = ?,
             last_message_at = CURRENT_TIMESTAMP,
             unread_by_admin = COALESCE(unread_by_admin, 0) + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      )
      .bind((parsed.body || '[Capture image]').slice(0, 180), convId)
      .run();

    const signedImageUrl = imageUrl && imageR2Key ? await signSupportAttachmentUrl(imageUrl, imageR2Key, rawEnv) : imageUrl;

    return jsonResponse({ success: true, messageId: msgId, imageUrl: signedImageUrl }, 201, origin);
  }

  // POST /api/support/conversations/:id/read — Marquer la conversation comme lue côté utilisateur
  if (path.match(/^\/api\/support\/conversations\/[^/]+\/read$/) && method === 'POST') {
    await ensureModerationAndSupportTables(db);
    const convId = decodeURIComponent(path.split('/')[4]);
    const body: any = await request.json().catch(() => ({}));
    const auth = await extractSafeUser(request, url, ctx, body.userId);
    if (!auth) return errorResponse('Authentification requise', 401, origin);

    await db
      .prepare('UPDATE support_conversations SET unread_by_user = 0 WHERE id = ? AND user_id = ?')
      .bind(convId, auth.userId)
      .run()
      .catch(() => {});

    return jsonResponse({ success: true }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // 3. ROUTES ADMIN (PROTÉGÉES PAR X-Admin-Key)
  // --------------------------------------------------------------------------
  if (path.startsWith('/api/admin/moderation/') || path.startsWith('/api/admin/support/')) {
    if (!verifyModerationAdminAuth(request, rawEnv)) {
      return errorResponse('Accès administrateur refusé (X-Admin-Key invalide).', 403, origin);
    }
    await ensureModerationAndSupportTables(db);

    // 3.1 PARAMÈTRES MODÉRATION & AUTO-SUPPRESSION SUPPORT
    if (path === '/api/admin/moderation/settings') {
      if (method === 'GET') {
        const settings = await getModerationSettings(db);
        return jsonResponse({ success: true, ...settings }, 200, origin);
      }
      if (method === 'PUT' || method === 'POST') {
        const body: any = await request.json().catch(() => ({}));
        const saved = await saveModerationSettings(db, {
          quarantineThresholds: body.quarantineThresholds,
          supportAutoExpireDays: body.supportAutoExpireDays,
        });
        return jsonResponse({ success: true, ...saved }, 200, origin);
      }
    }

    // 3.2 LISTE DES SIGNALEMENTS REGROUPÉS + KPIS + APERÇU LIVE
    if (path === '/api/admin/moderation/reports' && method === 'GET') {
      const search = String(url.searchParams.get('search') || '').trim().toLowerCase();
      const targetType = String(url.searchParams.get('targetType') || 'all').trim();
      const status = String(url.searchParams.get('status') || 'all').trim();

      const allReportsRes = await db
        .prepare('SELECT * FROM content_reports ORDER BY created_at DESC LIMIT 600')
        .all()
        .catch(() => ({ results: [] }));
      const allReports: any[] = allReportsRes?.results || [];

      const kpis = {
        total: allReports.length,
        pending: allReports.filter((r) => r.status === 'pending').length,
        quarantined: allReports.filter((r) => r.status === 'quarantined').length,
        resolved: allReports.filter((r) => r.status === 'resolved').length,
        dismissed: allReports.filter((r) => r.status === 'dismissed').length,
      };

      const filtered = allReports.filter((r) => {
        if (targetType !== 'all' && r.target_type !== targetType) return false;
        if (status !== 'all' && r.status !== status) return false;
        if (search) {
          const hay = [
            r.target_title,
            r.target_owner_name,
            r.target_owner_email,
            r.reporter_name,
            r.reporter_email,
            r.reason_label,
            r.details,
            r.target_id,
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(search)) return false;
        }
        return true;
      });

      // Regrouper par (target_type, target_id)
      const groupsMap = new Map<string, any>();
      for (const r of filtered) {
        const key = `${r.target_type}::${r.target_id}`;
        if (!groupsMap.has(key)) {
          groupsMap.set(key, {
            groupKey: key,
            target_type: r.target_type,
            target_id: r.target_id,
            target_title: r.target_title,
            target_owner_id: r.target_owner_id,
            target_owner_name: r.target_owner_name,
            target_owner_email: r.target_owner_email,
            latest_created_at: r.created_at,
            status: r.status,
            admin_action: r.admin_action,
            admin_note: r.admin_note,
            snapshot: safeJsonParse(r.snapshot_json, {}),
            reports: [],
            distinct_reporters: new Set<string>(),
          });
        }
        const g = groupsMap.get(key);
        g.reports.push({
          id: r.id,
          reporter_id: r.reporter_id,
          reporter_name: r.reporter_name,
          reporter_email: r.reporter_email,
          reason_code: r.reason_code,
          reason_label: r.reason_label,
          details: r.details,
          status: r.status,
          admin_action: r.admin_action,
          admin_note: r.admin_note,
          created_at: r.created_at,
          resolved_at: r.resolved_at,
        });
        if (r.reporter_id) g.distinct_reporters.add(String(r.reporter_id));
        if (r.status === 'pending' && g.status !== 'quarantined') g.status = 'pending';
        if (r.status === 'quarantined') g.status = 'quarantined';
      }

      // Enrichir chaque groupe avec l'état en direct de l'élément + le nombre de sanctions passées de l'auteur
      const groups: any[] = [];
      for (const g of groupsMap.values()) {
        const [live, ownerRestr] = await Promise.all([
          resolveTargetSnapshot(db, g.target_type, g.target_id),
          g.target_owner_id ? getUserModerationRestrictions(db, g.target_owner_id) : null,
        ]);
        groups.push({
          groupKey: g.groupKey,
          target_type: g.target_type,
          target_id: g.target_id,
          target_title: live.found ? live.title : g.target_title,
          target_exists: live.found,
          target_owner_id: g.target_owner_id || live.ownerId,
          target_owner_name: live.ownerName || g.target_owner_name,
          target_owner_email: live.ownerEmail || g.target_owner_email,
          owner_removed_count: ownerRestr?.removedContentCount || 0,
          owner_shop_blocked: ownerRestr?.shopBlocked || false,
          owner_resource_blocked: ownerRestr?.resourcePublishBlocked || false,
          owner_link_blocked: ownerRestr?.publicLinkBlocked || false,
          report_count: g.reports.length,
          distinct_reporters_count: g.distinct_reporters.size,
          status: g.status,
          admin_action: g.admin_action,
          admin_note: g.admin_note,
          latest_created_at: g.latest_created_at,
          live_data: live.found ? live.snapshot : null,
          snapshot: g.snapshot,
          reports: g.reports,
        });
      }

      // Prioriser les plus signalés en attente / quarantaine
      groups.sort((a, b) => {
        const prio = (s: string) => (s === 'quarantined' ? 3 : s === 'pending' ? 2 : 1);
        const dp = prio(b.status) - prio(a.status);
        if (dp !== 0) return dp;
        if (b.report_count !== a.report_count) return b.report_count - a.report_count;
        return String(b.latest_created_at).localeCompare(String(a.latest_created_at));
      });

      const settings = await getModerationSettings(db);
      return jsonResponse({ success: true, kpis, settings, groups }, 200, origin);
    }

    // 3.3 ACTIONS ADMIN SUR UN SIGNALEMENT / GROUPE DE SIGNALEMENTS
    if (path === '/api/admin/moderation/reports/action' && method === 'POST') {
      const body: any = await request.json().catch(() => ({}));
      const action = String(body.action || '').trim();
      const targetType = String(body.targetType || '').trim() as ReportTargetType;
      const targetId = String(body.targetId || '').trim();
      const reason = String(body.reason || body.message || '').trim();
      const sendEmail = body.sendEmail !== false;
      const reporterIdSpecific = String(body.reporterId || '').trim();

      if (!action || !targetType || !targetId) {
        return errorResponse('action, targetType et targetId sont requis.', 400, origin);
      }

      const reportsRes = await db
        .prepare('SELECT * FROM content_reports WHERE target_type = ? AND target_id = ?')
        .bind(targetType, targetId)
        .all()
        .catch(() => ({ results: [] }));
      const groupReports: any[] = reportsRes?.results || [];
      const live = await resolveTargetSnapshot(db, targetType, targetId);
      const ownerId = live.ownerId || groupReports[0]?.target_owner_id || '';
      const ownerName = live.ownerName || groupReports[0]?.target_owner_name || 'Utilisateur';
      const ownerEmail = live.ownerEmail || groupReports[0]?.target_owner_email || '';
      const targetTitle = live.title || groupReports[0]?.target_title || 'Contenu';

      const notifyReporters = async (msgTitle: string, msgBody: string) => {
        const notified = new Set<string>();
        for (const r of groupReports) {
          if (!r.reporter_id || notified.has(r.reporter_id)) continue;
          if (reporterIdSpecific && r.reporter_id !== reporterIdSpecific) continue;
          notified.add(r.reporter_id);
          await sendStudyCloudDirectEmail(db, rawEnv, {
            userId: r.reporter_id,
            toEmail: r.reporter_email,
            userName: r.reporter_name,
            subject: msgTitle,
            badgeText: 'Suivi de signalement',
            badgeBg: '#ecfdf5',
            badgeColor: '#065f46',
            title: msgTitle,
            messageBody: msgBody,
            detailsRows: [
              { label: 'Élément signalé', value: targetTitle },
              { label: 'Type', value: getTargetTypeLabelFr(targetType) },
            ],
            sendEmail,
            notificationCategory: 'moderation',
            itemRef: targetTitle,
            meta: { targetType, targetId, action },
            fetchFn,
          });
        }
      };

      if (action === 'delete_content') {
        const finalReason = reason || "Non-respect des conditions d'utilisation de StudyCloud.";
        await permanentlyDeleteTarget(db, bucket, targetType, targetId);
        await db
          .prepare(
            `UPDATE content_reports
             SET status = 'resolved', admin_action = 'deleted', admin_note = ?, resolved_at = CURRENT_TIMESTAMP
             WHERE target_type = ? AND target_id = ?`
          )
          .bind(finalReason, targetType, targetId)
          .run();

        if (ownerId) {
          await appendModerationHistory(
            db,
            ownerId,
            { action: 'content_deleted', targetType, targetId, targetTitle, reason: finalReason },
            { incrementRemovedCount: true }
          );
          await sendStudyCloudDirectEmail(db, rawEnv, {
            userId: ownerId,
            toEmail: ownerEmail,
            userName: ownerName,
            subject: `⚠️ Suppression d'un contenu — ${targetTitle}`,
            badgeText: 'Décision de modération',
            badgeBg: '#fef2f2',
            badgeColor: '#991b1b',
            title: `Votre ${getTargetTypeLabelFr(targetType).toLowerCase()} a été retiré(e)`,
            messageBody: `Votre élément « ${targetTitle} » a été supprimé par l'équipe de modération StudyCloud.\n\nMotif : ${finalReason}\n\nSi vous pensez qu'il s'agit d'une erreur, vous pouvez nous écrire depuis votre espace Notifications > Service client.`,
            detailsRows: [
              { label: 'Type', value: getTargetTypeLabelFr(targetType) },
              { label: 'Élément', value: targetTitle },
              { label: 'Motif', value: finalReason },
            ],
            sendEmail,
            notificationCategory: 'moderation',
            itemRef: targetTitle,
            meta: { targetType, targetId, action: 'deleted' },
            fetchFn,
          });
        }
        await notifyReporters(
          `✅ Signalement traité — ${targetTitle}`,
          `Merci pour votre signalement. Après vérification par notre équipe, l'élément « ${targetTitle} » a été retiré de la plateforme.`
        );
        return jsonResponse({ success: true, message: 'Contenu supprimé et utilisateurs informés.' }, 200, origin);
      }

      if (action === 'hide_content') {
        const finalReason = reason || 'Mis en pause / masqué temporairement par la modération.';
        await setTargetModerationStatus(db, targetType, targetId, 'hidden', finalReason);
        await db
          .prepare(
            `UPDATE content_reports
             SET status = 'quarantined', admin_action = 'hidden', admin_note = ?
             WHERE target_type = ? AND target_id = ?`
          )
          .bind(finalReason, targetType, targetId)
          .run();
        if (ownerId) {
          await appendModerationHistory(db, ownerId, {
            action: 'content_hidden',
            targetType,
            targetId,
            targetTitle,
            reason: finalReason,
          });
          await sendStudyCloudDirectEmail(db, rawEnv, {
            userId: ownerId,
            toEmail: ownerEmail,
            userName: ownerName,
            subject: `⏸️ Contenu masqué temporairement — ${targetTitle}`,
            badgeText: 'Modération',
            badgeBg: '#fef3c7',
            badgeColor: '#92400e',
            title: `Votre élément « ${targetTitle} » a été masqué`,
            messageBody: `Votre élément a été masqué de la Bibliothèque par l'équipe de modération.\n\nMotif : ${finalReason}`,
            detailsRows: [
              { label: 'Type', value: getTargetTypeLabelFr(targetType) },
              { label: 'Motif', value: finalReason },
            ],
            sendEmail,
            notificationCategory: 'moderation',
            itemRef: targetTitle,
            fetchFn,
          });
        }
        return jsonResponse({ success: true, message: 'Contenu masqué de la Bibliothèque.' }, 200, origin);
      }

      if (action === 'approve_content' || action === 'dismiss') {
        const finalReason = reason || 'Vérifié et jugé conforme aux règles StudyCloud.';
        if (live.found) {
          await setTargetModerationStatus(db, targetType, targetId, 'active', '');
        }
        await db
          .prepare(
            `UPDATE content_reports
             SET status = 'dismissed', admin_action = 'approved', admin_note = ?, resolved_at = CURRENT_TIMESTAMP
             WHERE target_type = ? AND target_id = ? AND status IN ('pending', 'quarantined')`
          )
          .bind(finalReason, targetType, targetId)
          .run();
        if (action === 'dismiss') {
          await notifyReporters(
            `ℹ️ Suivi de votre signalement — ${targetTitle}`,
            `Après examen, notre équipe a vérifié l'élément « ${targetTitle} » et l'a maintenu en ligne. ${reason ? `\n\nNote : ${reason}` : ''}`
          );
        }
        return jsonResponse({ success: true, message: 'Contenu approuvé et signalements classés.' }, 200, origin);
      }

      if (action === 'make_link_private' || action === 'block_link_public' || action === 'unblock_link_public') {
        if (targetType !== 'public_link') {
          return errorResponse('Action réservée aux liens publics.', 400, origin);
        }
        if (action === 'unblock_link_public') {
          await db
            .prepare("UPDATE shared_folders SET public_blocked = 0, public_block_reason = '', moderation_status = 'active', moderated_at = CURRENT_TIMESTAMP WHERE id = ?")
            .bind(targetId)
            .run();
          if (ownerId) {
            await appendModerationHistory(db, ownerId, { action: 'link_public_unblocked', targetType, targetId, targetTitle, reason });
          }
          return jsonResponse({ success: true, message: 'Lien débloqué : il peut à nouveau être rendu public.' }, 200, origin);
        }
        const isBlock = action === 'block_link_public';
        const finalReason = reason || PUBLIC_LINK_BLOCKED_MESSAGE;
        await db
          .prepare(
            `UPDATE shared_folders
             SET is_public = 0,
                 public_blocked = CASE WHEN ? = 1 THEN 1 ELSE public_blocked END,
                 public_block_reason = CASE WHEN ? = 1 THEN ? ELSE public_block_reason END,
                 moderated_at = CURRENT_TIMESTAMP
             WHERE id = ?`
          )
          .bind(isBlock ? 1 : 0, isBlock ? 1 : 0, finalReason, targetId)
          .run();
        await db
          .prepare(
            `UPDATE content_reports
             SET status = 'resolved', admin_action = ?, admin_note = ?, resolved_at = CURRENT_TIMESTAMP
             WHERE target_type = 'public_link' AND target_id = ?`
          )
          .bind(isBlock ? 'public_blocked' : 'made_private', finalReason, targetId)
          .run();
        if (ownerId) {
          await appendModerationHistory(db, ownerId, {
            action: isBlock ? 'link_public_blocked' : 'link_made_private',
            targetType,
            targetId,
            targetTitle,
            reason: finalReason,
          });
          await sendStudyCloudDirectEmail(db, rawEnv, {
            userId: ownerId,
            toEmail: ownerEmail,
            userName: ownerName,
            subject: isBlock
              ? `🔒 Lien bloqué en mode privé — ${targetTitle}`
              : `🔒 Lien retiré de la Bibliothèque publique — ${targetTitle}`,
            badgeText: 'Modération Lien public',
            badgeBg: '#fef2f2',
            badgeColor: '#991b1b',
            title: isBlock
              ? `Votre lien « ${targetTitle} » ne peut plus être rendu public`
              : `Votre lien « ${targetTitle} » a été repassé en privé`,
            messageBody: isBlock
              ? `${finalReason}\n\nCe lien reste privé et le passage en public est désormais verrouillé.`
              : `Votre lien partagé « ${targetTitle} » a été retiré de la Bibliothèque publique et repassé en privé.\n\nMotif : ${finalReason}`,
            detailsRows: [
              { label: 'Lien', value: targetTitle },
              { label: 'Décision', value: isBlock ? 'Privé + Passage public bloqué' : 'Repassé en privé' },
            ],
            sendEmail,
            notificationCategory: 'moderation',
            itemRef: targetTitle,
            fetchFn,
          });
        }
        await notifyReporters(
          `✅ Signalement traité — ${targetTitle}`,
          `Le lien public « ${targetTitle} » a été retiré de la Bibliothèque publique par notre équipe.`
        );
        return jsonResponse(
          {
            success: true,
            message: isBlock ? 'Lien repassé en privé et bloqué contre toute republication publique.' : 'Lien repassé en privé.',
          },
          200,
          origin
        );
      }

      if (action === 'block_shop' || action === 'unblock_shop') {
        const sellerId = targetType === 'shop' ? targetId : ownerId;
        if (!sellerId) return errorResponse('Vendeur introuvable.', 404, origin);
        const isBlock = action === 'block_shop';
        const finalReason = reason || DEFAULT_SHOP_BLOCKED_MESSAGE;

        await appendModerationHistory(
          db,
          sellerId,
          { action: isBlock ? 'shop_blocked' : 'shop_unblocked', targetType: 'shop', targetId: sellerId, targetTitle, reason: finalReason },
          { shopBlocked: isBlock, shopBlockReason: finalReason }
        );
        if (isBlock) {
          await db
            .prepare(
              `UPDATE content_reports
               SET status = 'resolved', admin_action = 'shop_blocked', admin_note = ?, resolved_at = CURRENT_TIMESTAMP
               WHERE (target_type = 'shop' AND target_id = ?) OR (target_type = 'product' AND target_owner_id = ?)`
            )
            .bind(finalReason, sellerId, sellerId)
            .run()
            .catch(() => {});
        }
        await sendStudyCloudDirectEmail(db, rawEnv, {
          userId: sellerId,
          toEmail: ownerEmail,
          userName: ownerName,
          subject: isBlock ? '🚫 Votre boutique StudyCloud a été bloquée' : '✅ Votre boutique StudyCloud a été débloquée',
          badgeText: isBlock ? 'Boutique bloquée' : 'Boutique réactivée',
          badgeBg: isBlock ? '#fef2f2' : '#ecfdf5',
          badgeColor: isBlock ? '#991b1b' : '#065f46',
          title: isBlock ? 'Accès à votre boutique suspendu' : 'Votre boutique est de nouveau active',
          messageBody: isBlock
            ? `Votre boutique a été bloquée par l'équipe StudyCloud et vos produits sont temporairement mis en pause dans le Marketplace.\n\nMotif : ${finalReason}\n\nSi vous pensez qu'il s'agit d'une erreur, contactez notre service client depuis votre cloche Notifications.`
            : `Bonne nouvelle ! Votre boutique StudyCloud a été débloquée. Vous pouvez à nouveau y accéder et vos produits actifs sont remis en ligne.${reason ? `\n\nMessage de l'équipe : ${reason}` : ''}`,
          detailsRows: [{ label: 'Statut boutique', value: isBlock ? 'Bloquée (produits en pause)' : 'Active' }],
          sendEmail,
          notificationCategory: 'moderation',
          itemRef: 'Ma Boutique',
          meta: { shopBlocked: isBlock },
          fetchFn,
        });
        return jsonResponse(
          { success: true, message: isBlock ? 'Boutique bloquée et ventes mises en pause.' : 'Boutique débloquée.' },
          200,
          origin
        );
      }

      if (action === 'message_owner') {
        if (!ownerId) return errorResponse('Auteur introuvable.', 404, origin);
        if (!reason) return errorResponse('Veuillez saisir un message.', 400, origin);
        await sendStudyCloudDirectEmail(db, rawEnv, {
          userId: ownerId,
          toEmail: ownerEmail,
          userName: ownerName,
          subject: `📩 Message de modération StudyCloud — ${targetTitle}`,
          badgeText: 'Message StudyCloud',
          badgeBg: '#eff6ff',
          badgeColor: '#1d4ed8',
          title: `Concernant : ${targetTitle}`,
          messageBody: reason,
          detailsRows: [
            { label: 'Type', value: getTargetTypeLabelFr(targetType) },
            { label: 'Élément', value: targetTitle },
          ],
          sendEmail,
          notificationCategory: 'moderation',
          itemRef: targetTitle,
          fetchFn,
        });
        return jsonResponse({ success: true, message: "Message envoyé à l'auteur." }, 200, origin);
      }

      if (action === 'message_reporter') {
        if (!reason) return errorResponse('Veuillez saisir une réponse.', 400, origin);
        await notifyReporters(`💬 Réponse à votre signalement — ${targetTitle}`, reason);
        return jsonResponse({ success: true, message: 'Réponse envoyée au(x) signaleur(s).' }, 200, origin);
      }

      return errorResponse(`Action non reconnue : ${action}`, 400, origin);
    }

    // 3.4 SUPPRIMER / VIDER DES SIGNALEMENTS
    if (path === '/api/admin/moderation/reports' && method === 'DELETE') {
      const id = url.searchParams.get('id');
      const targetType = url.searchParams.get('targetType');
      const targetId = url.searchParams.get('targetId');
      const clearResolved = url.searchParams.get('clearResolved') === 'true';
      const clearAll = url.searchParams.get('clearAll') === 'true';

      if (clearAll) {
        await db.prepare('DELETE FROM content_reports').run();
        return jsonResponse({ success: true, message: 'Tous les signalements ont été vidés.' }, 200, origin);
      }
      if (clearResolved) {
        await db.prepare("DELETE FROM content_reports WHERE status IN ('resolved', 'dismissed')").run();
        return jsonResponse({ success: true, message: 'Les signalements traités ont été vidés.' }, 200, origin);
      }
      if (targetType && targetId) {
        await db.prepare('DELETE FROM content_reports WHERE target_type = ? AND target_id = ?').bind(targetType, targetId).run();
        return jsonResponse({ success: true, message: 'Groupe de signalements supprimé.' }, 200, origin);
      }
      if (id) {
        await db.prepare('DELETE FROM content_reports WHERE id = ?').bind(id).run();
        return jsonResponse({ success: true, message: 'Signalement supprimé.' }, 200, origin);
      }
      return errorResponse('Paramètre de suppression manquant.', 400, origin);
    }

    // 3.5 MENU « UTILISATEURS SIGNALÉS » (AVEC COMPTEUR & RESTRICTIONS)
    if (path === '/api/admin/moderation/reported-users' && method === 'GET') {
      const search = String(url.searchParams.get('search') || '').trim().toLowerCase();
      const rowsRes = await db
        .prepare(
          `SELECT
             target_owner_id as user_id,
             MAX(target_owner_name) as owner_name,
             MAX(target_owner_email) as owner_email,
             COUNT(*) as total_reports,
             SUM(CASE WHEN status IN ('pending','quarantined') THEN 1 ELSE 0 END) as active_reports,
             SUM(CASE WHEN admin_action = 'deleted' THEN 1 ELSE 0 END) as deleted_items,
             MAX(created_at) as last_reported_at
           FROM content_reports
           WHERE target_owner_id != ''
           GROUP BY target_owner_id
           ORDER BY total_reports DESC, last_reported_at DESC`
        )
        .all()
        .catch(() => ({ results: [] }));

      const users: any[] = [];
      for (const r of rowsRes?.results || []) {
        const [u, restr] = await Promise.all([
          db.prepare('SELECT name, email, phone, school FROM users WHERE id = ? LIMIT 1').bind(r.user_id).first().catch(() => null),
          getUserModerationRestrictions(db, String(r.user_id)),
        ]);
        const name = String(u?.name || r.owner_name || 'Utilisateur');
        const email = String(u?.email || r.owner_email || '');
        if (search && !`${name} ${email} ${r.user_id}`.toLowerCase().includes(search)) continue;
        users.push({
          user_id: r.user_id,
          name,
          email,
          phone: u?.phone || '',
          school: u?.school || '',
          total_reports: Number(r.total_reports || 0),
          active_reports: Number(r.active_reports || 0),
          deleted_items: Math.max(Number(r.deleted_items || 0), restr.removedContentCount),
          last_reported_at: r.last_reported_at,
          shop_blocked: restr.shopBlocked,
          shop_block_reason: restr.shopBlockReason,
          resource_publish_blocked: restr.resourcePublishBlocked,
          public_link_blocked: restr.publicLinkBlocked,
          history: restr.history.slice(0, 10),
        });
      }

      return jsonResponse({ success: true, data: users }, 200, origin);
    }

    // 3.6 APPLIQUER / LEVER UNE RESTRICTION UTILISATEUR (BOUTIQUE / RESSOURCES / LIENS PUBLICS)
    if (path === '/api/admin/moderation/users/restriction' && method === 'POST') {
      const body: any = await request.json().catch(() => ({}));
      const userId = String(body.userId || '').trim();
      const restrictionType = String(body.restrictionType || '').trim(); // 'shop' | 'resource' | 'public_link'
      const blocked = Boolean(body.blocked);
      const reason = String(body.reason || '').trim();
      const sendEmail = body.sendEmail !== false;

      if (!userId || !['shop', 'resource', 'public_link'].includes(restrictionType)) {
        return errorResponse('userId et restrictionType (shop|resource|public_link) requis.', 400, origin);
      }

      const opts: any = {};
      if (restrictionType === 'shop') {
        opts.shopBlocked = blocked;
        opts.shopBlockReason = reason || DEFAULT_SHOP_BLOCKED_MESSAGE;
      } else if (restrictionType === 'resource') {
        opts.resourcePublishBlocked = blocked;
        opts.resourceBlockReason = reason || "La publication de ressources publiques est suspendue suite à une violation des conditions d'utilisation.";
      } else if (restrictionType === 'public_link') {
        opts.publicLinkBlocked = blocked;
        opts.publicLinkBlockReason = reason || PUBLIC_LINK_BLOCKED_MESSAGE;
      }

      await appendModerationHistory(
        db,
        userId,
        { action: `${restrictionType}_${blocked ? 'blocked' : 'unblocked'}`, reason: reason || '' },
        opts
      );

      const labelMap: Record<string, string> = {
        shop: 'Boutique Marketplace',
        resource: 'Publication de Ressources',
        public_link: 'Partage de Liens publics',
      };
      await sendStudyCloudDirectEmail(db, rawEnv, {
        userId,
        subject: blocked
          ? `🔒 Restriction de compte : ${labelMap[restrictionType]}`
          : `✅ Accès rétabli : ${labelMap[restrictionType]}`,
        badgeText: blocked ? 'Restriction activée' : 'Accès rétabli',
        badgeBg: blocked ? '#fef2f2' : '#ecfdf5',
        badgeColor: blocked ? '#991b1b' : '#065f46',
        title: blocked
          ? `${labelMap[restrictionType]} suspendu(e)`
          : `${labelMap[restrictionType]} rétabli(e)`,
        messageBody: blocked
          ? `Votre accès à « ${labelMap[restrictionType]} » a été suspendu.\n\nMotif : ${reason || "Manquement aux conditions d'utilisation."}\n\nSi vous pensez qu'il s'agit d'une erreur, contactez le service client depuis vos Notifications.`
          : `Votre accès à « ${labelMap[restrictionType]} » a été rétabli par notre équipe.`,
        sendEmail,
        notificationCategory: 'moderation',
        itemRef: labelMap[restrictionType],
        fetchFn,
      });

      return jsonResponse({ success: true, blocked, restrictionType }, 200, origin);
    }

    // ------------------------------------------------------------------------
    // 3.6B LECTURE SÉCURISÉE R2 POUR L'ADMIN (FICHIERS EN ATTENTE, PUBLIÉS, LIENS)
    // ------------------------------------------------------------------------
    if (path === '/api/admin/moderation/file-preview' && (method === 'GET' || method === 'HEAD')) {
      const rawKey = String(url.searchParams.get('key') || '').trim();
      let key = rawKey;
      try {
        while (key.includes('%')) {
          const next = decodeURIComponent(key);
          if (next === key) break;
          key = next;
        }
      } catch {}
      if (
        !key ||
        key.includes('..') ||
        key.includes('\\') ||
        key.includes('\0') ||
        key.startsWith('/') ||
        key.includes('/secure/') ||
        (!key.startsWith('published/files/') && !key.startsWith('shared-links/files/'))
      ) {
        return errorResponse('Clé de fichier non autorisée pour aperçu modération.', 400, origin);
      }

      const candidateBuckets = [
        bucket,
        rawEnv?.BUCKET,
        rawEnv?.BUCKET_DOCUMENTS,
        rawEnv?.BUCKET_MES_FICHIERS,
        rawEnv?.BUCKET_IMAGES,
        rawEnv?.BUCKET_VIDEOS,
        rawEnv?.BUCKET_AUDIO,
      ].filter(Boolean);
      const seenBuckets = new Set<any>();
      let obj: any = null;
      for (const b of candidateBuckets) {
        if (seenBuckets.has(b)) continue;
        seenBuckets.add(b);
        try {
          obj = method === 'HEAD' ? await b.head(key) : await b.get(key);
          if (obj) break;
        } catch {}
      }
      if (!obj) {
        return errorResponse('Fichier introuvable dans R2.', 404, origin);
      }

      const lowerKey = key.toLowerCase();
      let contentType = String(obj.httpMetadata?.contentType || '').trim();
      if (!contentType || contentType === 'application/octet-stream') {
        if (lowerKey.endsWith('.pdf')) contentType = 'application/pdf';
        else if (lowerKey.endsWith('.png')) contentType = 'image/png';
        else if (lowerKey.endsWith('.jpg') || lowerKey.endsWith('.jpeg')) contentType = 'image/jpeg';
        else if (lowerKey.endsWith('.webp')) contentType = 'image/webp';
        else if (lowerKey.endsWith('.gif')) contentType = 'image/gif';
        else if (lowerKey.endsWith('.mp4')) contentType = 'video/mp4';
        else if (lowerKey.endsWith('.webm')) contentType = 'video/webm';
        else if (lowerKey.endsWith('.mp3')) contentType = 'audio/mpeg';
        else if (lowerKey.endsWith('.wav')) contentType = 'audio/wav';
        else if (lowerKey.endsWith('.txt') || lowerKey.endsWith('.md') || lowerKey.endsWith('.csv')) contentType = 'text/plain; charset=utf-8';
        else contentType = 'application/octet-stream';
      }
      // Sécurité XSS : ne jamais rendre du HTML/SVG brut exécutable inline
      if (contentType.toLowerCase().includes('html') || contentType.toLowerCase().includes('svg') || contentType.toLowerCase().includes('javascript')) {
        contentType = 'text/plain; charset=utf-8';
      }

      const headers = new Headers();
      headers.set('Content-Type', contentType);
      headers.set('Content-Disposition', 'inline');
      headers.set('Cache-Control', 'private, no-store');
      headers.set('X-Content-Type-Options', 'nosniff');
      if (typeof obj.size === 'number' && obj.size >= 0) {
        headers.set('Content-Length', String(obj.size));
      }
      return new Response(method === 'HEAD' ? null : obj.body, { status: 200, headers });
    }

    // ------------------------------------------------------------------------
    // 3.7 OBSERVATION 1 : RESSOURCES PUBLIÉES & FILE DE VALIDATION
    // ------------------------------------------------------------------------
    if (path === '/api/admin/moderation/observe/resources' && method === 'GET') {
      const search = String(url.searchParams.get('search') || '').trim();
      const status = String(url.searchParams.get('status') || 'all').trim();
      const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10) || 1);
      const limit = Math.max(1, Math.min(80, parseInt(url.searchParams.get('limit') || '24', 10) || 24));
      const offset = (page - 1) * limit;

      let where = 'WHERE 1=1';
      const params: any[] = [];
      if (status !== 'all') {
        where += " AND COALESCE(d.moderation_status, 'active') = ?";
        params.push(status);
      }
      if (search) {
        where += ` AND (
          LOWER(COALESCE(d.title, '')) LIKE LOWER(?) OR
          LOWER(COALESCE(d.file_name, '')) LIKE LOWER(?) OR
          LOWER(COALESCE(d.author_name, '')) LIKE LOWER(?) OR
          LOWER(COALESCE(u.name, '')) LIKE LOWER(?) OR
          LOWER(COALESCE(u.email, '')) LIKE LOWER(?) OR
          LOWER(COALESCE(d.school, '')) LIKE LOWER(?) OR
          LOWER(COALESCE(d.filiere, '')) LIKE LOWER(?) OR
          LOWER(COALESCE(d.matiere_name, '')) LIKE LOWER(?) OR
          LOWER(COALESCE(d.category, '')) LIKE LOWER(?)
        )`;
        const s = `%${search}%`;
        params.push(s, s, s, s, s, s, s, s, s);
      }

      const countRow: any = await db
        .prepare(`SELECT COUNT(*) as cnt FROM published_documents d LEFT JOIN users u ON u.id = d.user_id ${where}`)
        .bind(...params)
        .first()
        .catch(() => ({ cnt: 0 }));

      const rowsRes = await db
        .prepare(
          `SELECT d.*, u.name as user_real_name, u.email as user_email, u.phone as user_phone,
                  COALESCE(r.resource_publish_blocked, 0) as author_resource_blocked,
                  (SELECT COUNT(*) FROM content_reports cr WHERE cr.target_type = 'resource' AND cr.target_id = d.id) as reports_count
           FROM published_documents d
           LEFT JOIN users u ON u.id = d.user_id
           LEFT JOIN user_moderation_restrictions r ON r.user_id = d.user_id
           ${where}
           ORDER BY CASE WHEN COALESCE(d.moderation_status, 'active') = 'pending' THEN 0 ELSE 1 END ASC, d.created_at DESC
           LIMIT ? OFFSET ?`
        )
        .bind(...params, limit, offset)
        .all()
        .catch(() => ({ results: [] }));

      const statsRow: any = await db
        .prepare(
          `SELECT
             COUNT(*) as total,
             SUM(CASE WHEN COALESCE(moderation_status, 'active') = 'pending' THEN 1 ELSE 0 END) as pending_cnt,
             SUM(CASE WHEN COALESCE(moderation_status, 'active') = 'active' THEN 1 ELSE 0 END) as active_cnt,
             SUM(CASE WHEN moderation_status = 'hidden' THEN 1 ELSE 0 END) as hidden_cnt,
             SUM(CASE WHEN moderation_status = 'quarantined' THEN 1 ELSE 0 END) as quarantined_cnt
           FROM published_documents`
        )
        .first()
        .catch(() => ({ total: 0, pending_cnt: 0, active_cnt: 0, hidden_cnt: 0, quarantined_cnt: 0 }));

      return jsonResponse(
        {
          success: true,
          stats: {
            total: Number(statsRow?.total || 0),
            pending: Number(statsRow?.pending_cnt || 0),
            active: Number(statsRow?.active_cnt || 0),
            hidden: Number(statsRow?.hidden_cnt || 0),
            quarantined: Number(statsRow?.quarantined_cnt || 0),
          },
          pagination: { page, limit, total: Number(countRow?.cnt || 0), hasMore: offset + limit < Number(countRow?.cnt || 0) },
          data: (rowsRes?.results || []).map((doc: any) => {
            const key = String(doc.r2_key || '').trim();
            return {
              ...doc,
              file_url: doc.file_url || (key ? `${WORKER_PUBLIC_BASE_URL}/api/storage/file/${encodeURIComponent(key)}` : ''),
              thumb_url: key
                ? `${WORKER_PUBLIC_BASE_URL}/api/storage/file/${encodeURIComponent(`${key}_thumb.png`)}`
                : doc.file_url
                ? `${doc.file_url}_thumb.png`
                : '',
              preview_url: key ? `/api/admin/moderation/file-preview?key=${encodeURIComponent(key)}` : '',
              preview_thumb_url: key ? `/api/admin/moderation/file-preview?key=${encodeURIComponent(`${key}_thumb.png`)}` : '',
            };
          }),
        },
        200,
        origin
      );
    }

    if (path === '/api/admin/moderation/observe/resources/action' && method === 'POST') {
      const body: any = await request.json().catch(() => ({}));
      const docId = String(body.id || '').trim();
      const action = String(body.action || '').trim(); // 'approve' | 'edit' | 'hide' | 'show' | 'delete' | 'message'
      const reason = String(body.reason || body.message || '').trim();
      const sendEmail = body.sendEmail !== false;
      if (!docId || !action) return errorResponse('id et action requis.', 400, origin);

      const live = await resolveTargetSnapshot(db, 'resource', docId);
      if (!live.found && action !== 'delete') return errorResponse('Ressource introuvable.', 404, origin);

      if (action === 'edit') {
        const fields = body.fields && typeof body.fields === 'object' ? body.fields : body;
        const cleanTitle = String(fields.title ?? live.snapshot?.title ?? '').trim().slice(0, 220);
        if (!cleanTitle) return errorResponse('Le titre est obligatoire.', 400, origin);
        const cleanDesc = String(fields.description ?? live.snapshot?.description ?? '').trim().slice(0, 2000);
        const cleanSchool = String(fields.school ?? live.snapshot?.school ?? '').trim().slice(0, 140);
        const cleanFiliere = String(fields.filiere ?? live.snapshot?.filiere ?? '').trim().slice(0, 140);
        const cleanMatiere = String(fields.matiere_name ?? fields.matiereName ?? live.snapshot?.matiere_name ?? '').trim().slice(0, 140);
        const cleanLevel = String(fields.level ?? live.snapshot?.level ?? '').trim().slice(0, 80);
        const cleanCategory = String(fields.category ?? live.snapshot?.category ?? "Pas d'informations").trim().slice(0, 80);
        const cleanCountry = String(fields.country ?? live.snapshot?.country ?? "Côte d'Ivoire").trim().slice(0, 80);
        const cleanAuthor = String(fields.author_name ?? fields.authorName ?? live.snapshot?.author_name ?? 'Étudiant').trim().slice(0, 120);
        let cleanTagsJson = String(live.snapshot?.tags_json || '[]');
        if (fields.tags !== undefined || fields.tags_json !== undefined) {
          const rawTags = fields.tags !== undefined ? fields.tags : fields.tags_json;
          if (Array.isArray(rawTags)) {
            cleanTagsJson = JSON.stringify(rawTags.map((t: any) => String(t || '').trim().slice(0, 40)).filter(Boolean).slice(0, 12));
          } else if (typeof rawTags === 'string') {
            const trimmed = rawTags.trim();
            if (trimmed.startsWith('[')) {
              try {
                const parsed = JSON.parse(trimmed);
                if (Array.isArray(parsed)) {
                  cleanTagsJson = JSON.stringify(parsed.map((t: any) => String(t || '').trim().slice(0, 40)).filter(Boolean).slice(0, 12));
                }
              } catch {
                cleanTagsJson = JSON.stringify(trimmed.split(',').map((t) => t.trim().slice(0, 40)).filter(Boolean).slice(0, 12));
              }
            } else {
              cleanTagsJson = JSON.stringify(trimmed.split(',').map((t) => t.trim().slice(0, 40)).filter(Boolean).slice(0, 12));
            }
          }
        }
        const shouldApprove = Boolean(body.approve);

        await db
          .prepare(
            `UPDATE published_documents
             SET title = ?, description = ?, school = ?, filiere = ?, matiere_name = ?, level = ?,
                 category = ?, country = ?, author_name = ?, tags_json = ?,
                 moderation_status = CASE WHEN ? = 1 THEN 'active' ELSE moderation_status END,
                 is_public = CASE WHEN ? = 1 THEN 1 ELSE is_public END,
                 moderation_reason = CASE WHEN ? = 1 THEN '' ELSE moderation_reason END,
                 moderated_at = CURRENT_TIMESTAMP,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = ?`
          )
          .bind(
            cleanTitle,
            cleanDesc,
            cleanSchool,
            cleanFiliere,
            cleanMatiere,
            cleanLevel,
            cleanCategory,
            cleanCountry,
            cleanAuthor,
            cleanTagsJson,
            shouldApprove ? 1 : 0,
            shouldApprove ? 1 : 0,
            shouldApprove ? 1 : 0,
            docId
          )
          .run();

        if (shouldApprove && live.ownerId) {
          await sendStudyCloudDirectEmail(db, rawEnv, {
            userId: live.ownerId,
            toEmail: live.ownerEmail,
            userName: live.ownerName,
            subject: `✅ Ressource validée et publiée — ${cleanTitle}`,
            badgeText: 'Publication validée',
            badgeBg: '#ecfdf5',
            badgeColor: '#065f46',
            title: `Votre fichier « ${cleanTitle} » est maintenant en ligne`,
            messageBody: `Bonne nouvelle ! Votre document a été vérifié et validé par l'administration StudyCloud. Il est désormais visible et disponible pour toute la communauté dans le menu Ressources.`,
            sendEmail: false,
            notificationCategory: 'document',
            itemRef: cleanTitle,
            fetchFn,
          });
        }
        return jsonResponse(
          { success: true, message: shouldApprove ? 'Informations enregistrées et ressource publiée en direct.' : 'Informations de la ressource mises à jour.' },
          200,
          origin
        );
      }

      if (action === 'hide') {
        const finalReason = reason || 'Retirée de l’affichage public par un administrateur StudyCloud.';
        await setTargetModerationStatus(db, 'resource', docId, 'hidden', finalReason);
        if (live.ownerId) {
          await appendModerationHistory(db, live.ownerId, { action: 'resource_hidden', targetType: 'resource', targetId: docId, targetTitle: live.title, reason: finalReason });
          if (reason) {
            await sendStudyCloudDirectEmail(db, rawEnv, {
              userId: live.ownerId,
              toEmail: live.ownerEmail,
              userName: live.ownerName,
              subject: `⏸️ Ressource masquée — ${live.title}`,
              badgeText: 'Modération Ressources',
              badgeBg: '#fef3c7',
              badgeColor: '#92400e',
              title: `Votre fichier « ${live.title} » a été masqué`,
              messageBody: `Votre document a été retiré temporairement de l'affichage public dans Ressources.\n\nMotif : ${finalReason}`,
              sendEmail,
              notificationCategory: 'moderation',
              itemRef: live.title,
              fetchFn,
            });
          }
        }
        return jsonResponse({ success: true, message: 'Fichier retiré de Ressources.' }, 200, origin);
      }

      if (action === 'show' || action === 'approve') {
        const wasPending = String(live.snapshot?.moderation_status || '').toLowerCase() === 'pending';
        await db
          .prepare("UPDATE published_documents SET moderation_status = 'active', is_public = 1, moderation_reason = '', moderated_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?")
          .bind(docId)
          .run();
        await db
          .prepare("UPDATE content_reports SET status = 'dismissed', admin_action = 'approved', resolved_at = CURRENT_TIMESTAMP WHERE target_type = 'resource' AND target_id = ? AND status IN ('pending','quarantined')")
          .bind(docId)
          .run()
          .catch(() => {});
        if ((action === 'approve' || wasPending) && live.ownerId) {
          await sendStudyCloudDirectEmail(db, rawEnv, {
            userId: live.ownerId,
            toEmail: live.ownerEmail,
            userName: live.ownerName,
            subject: `✅ Ressource validée et publiée — ${live.title}`,
            badgeText: 'Publication validée',
            badgeBg: '#ecfdf5',
            badgeColor: '#065f46',
            title: `Votre fichier « ${live.title} » est maintenant en ligne`,
            messageBody: `Bonne nouvelle ! Votre document a été vérifié et validé par l'administration StudyCloud. Il est désormais visible et disponible pour tous dans le menu Ressources.`,
            sendEmail: false,
            notificationCategory: 'document',
            itemRef: live.title,
            fetchFn,
          });
        }
        return jsonResponse({ success: true, message: 'Ressource validée et publiée en direct dans Ressources.' }, 200, origin);
      }

      if (action === 'delete') {
        const finalReason = reason || "Non-respect des règles de publication StudyCloud.";
        await permanentlyDeleteTarget(db, bucket, 'resource', docId);
        await db
          .prepare("UPDATE content_reports SET status = 'resolved', admin_action = 'deleted', admin_note = ?, resolved_at = CURRENT_TIMESTAMP WHERE target_type = 'resource' AND target_id = ?")
          .bind(finalReason, docId)
          .run()
          .catch(() => {});
        if (live.ownerId) {
          await appendModerationHistory(
            db,
            live.ownerId,
            { action: 'resource_deleted', targetType: 'resource', targetId: docId, targetTitle: live.title, reason: finalReason },
            { incrementRemovedCount: true }
          );
          await sendStudyCloudDirectEmail(db, rawEnv, {
            userId: live.ownerId,
            toEmail: live.ownerEmail,
            userName: live.ownerName,
            subject: `🗑️ Fichier retiré de Ressources — ${live.title}`,
            badgeText: 'Suppression Ressource',
            badgeBg: '#fef2f2',
            badgeColor: '#991b1b',
            title: `Votre fichier « ${live.title} » a été supprimé`,
            messageBody: `Votre fichier publié dans Ressources a été supprimé définitivement par l'administration.\n\nMotif : ${finalReason}`,
            sendEmail,
            notificationCategory: 'moderation',
            itemRef: live.title,
            fetchFn,
          });
        }
        return jsonResponse({ success: true, message: 'Fichier supprimé définitivement.' }, 200, origin);
      }

      if (action === 'message') {
        if (!live.ownerId) return errorResponse('Auteur introuvable.', 404, origin);
        if (!reason) return errorResponse('Message requis.', 400, origin);
        await sendStudyCloudDirectEmail(db, rawEnv, {
          userId: live.ownerId,
          toEmail: live.ownerEmail,
          userName: live.ownerName,
          subject: `📩 À propos de votre fichier « ${live.title} »`,
          badgeText: 'Équipe StudyCloud',
          badgeBg: '#eff6ff',
          badgeColor: '#1d4ed8',
          title: `Message concernant « ${live.title} »`,
          messageBody: reason,
          sendEmail,
          notificationCategory: 'team',
          itemRef: live.title,
          fetchFn,
        });
        return jsonResponse({ success: true, message: "Message envoyé à l'auteur." }, 200, origin);
      }

      return errorResponse('Action invalide.', 400, origin);
    }

    // ------------------------------------------------------------------------
    // 3.8 OBSERVATION 2 : BOUTIQUES & PRODUITS MARKETPLACE
    // ------------------------------------------------------------------------
    if (path === '/api/admin/moderation/observe/shops' && method === 'GET') {
      const view = String(url.searchParams.get('view') || 'products').trim(); // 'products' | 'shops'
      const search = String(url.searchParams.get('search') || '').trim();
      const status = String(url.searchParams.get('status') || 'all').trim();
      const shopUserId = String(url.searchParams.get('shopUserId') || '').trim();
      const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10) || 1);
      const limit = Math.max(1, Math.min(80, parseInt(url.searchParams.get('limit') || '24', 10) || 24));
      const offset = (page - 1) * limit;

      const statsRow: any = await db
        .prepare(
          `SELECT
             (SELECT COUNT(*) FROM products) as total_products,
             (SELECT COUNT(*) FROM shop_profiles) as total_shops,
             (SELECT COUNT(*) FROM user_moderation_restrictions WHERE shop_blocked = 1) as blocked_shops,
             (SELECT COUNT(*) FROM products WHERE moderation_status IN ('hidden','quarantined')) as paused_products`
        )
        .first()
        .catch(() => ({ total_products: 0, total_shops: 0, blocked_shops: 0, paused_products: 0 }));

      if (view === 'shops') {
        // Liste consolidée des boutiques (depuis shop_profiles + vendeurs présents dans products)
        const shopsRes = await db
          .prepare(
            `SELECT sp.user_id, sp.shop_name, sp.shop_phone, sp.shop_whatsapp, sp.shop_avatar_url, sp.shop_category,
                    sp.is_blocked as sp_blocked, sp.block_reason as sp_block_reason, sp.blocked_at as sp_blocked_at, sp.updated_at,
                    u.name as user_name, u.email as user_email, u.school as user_school, u.filiere as user_filiere,
                    COALESCE(r.shop_blocked, 0) as r_blocked, r.shop_block_reason as r_block_reason, r.shop_blocked_at as r_blocked_at,
                    COALESCE(r.removed_content_count, 0) as removed_count,
                    (SELECT COUNT(*) FROM products p WHERE p.seller_id = sp.user_id) as products_count,
                    (SELECT COUNT(*) FROM content_reports cr WHERE (cr.target_type = 'shop' AND cr.target_id = sp.user_id) OR (cr.target_type = 'product' AND cr.target_owner_id = sp.user_id)) as reports_count
             FROM shop_profiles sp
             LEFT JOIN users u ON u.id = sp.user_id
             LEFT JOIN user_moderation_restrictions r ON r.user_id = sp.user_id
             ORDER BY products_count DESC, sp.updated_at DESC`
          )
          .all()
          .catch(() => ({ results: [] }));

        let list = (shopsRes?.results || []).map((s: any) => {
          const isBlocked = Number(s.r_blocked || 0) === 1 || Number(s.sp_blocked || 0) === 1;
          return {
            user_id: s.user_id,
            shop_name: s.shop_name || s.user_name || 'Boutique',
            shop_phone: s.shop_phone || '',
            shop_whatsapp: s.shop_whatsapp || '',
            shop_avatar_url: s.shop_avatar_url || '',
            shop_category: s.shop_category || '',
            user_name: s.user_name || '',
            user_email: s.user_email || '',
            user_school: s.user_school || '',
            user_filiere: s.user_filiere || '',
            is_blocked: isBlocked,
            block_reason: s.r_block_reason || s.sp_block_reason || '',
            blocked_at: s.r_blocked_at || s.sp_blocked_at || null,
            products_count: Number(s.products_count || 0),
            reports_count: Number(s.reports_count || 0),
            removed_count: Number(s.removed_count || 0),
          };
        });

        if (status === 'blocked') list = list.filter((s: any) => s.is_blocked);
        if (status === 'active') list = list.filter((s: any) => !s.is_blocked);
        if (search) {
          const q = search.toLowerCase();
          list = list.filter((s: any) =>
            `${s.shop_name} ${s.user_name} ${s.user_email} ${s.shop_phone} ${s.shop_category}`.toLowerCase().includes(q)
          );
        }

        const total = list.length;
        return jsonResponse(
          {
            success: true,
            view: 'shops',
            stats: statsRow,
            pagination: { page, limit, total, hasMore: offset + limit < total },
            data: list.slice(offset, offset + limit),
          },
          200,
          origin
        );
      }

      // Vue 'products' (tous les produits Marketplace ou produits d'une boutique précise)
      let where = 'WHERE 1=1';
      const params: any[] = [];
      if (shopUserId) {
        where += ' AND p.seller_id = ?';
        params.push(shopUserId);
      }
      if (status === 'blocked_shop') {
        where += ' AND (COALESCE(r.shop_blocked, 0) = 1 OR COALESCE(sp.is_blocked, 0) = 1)';
      } else if (status !== 'all') {
        where += " AND COALESCE(p.moderation_status, 'active') = ?";
        params.push(status);
      }
      if (search) {
        where += ` AND (
          LOWER(COALESCE(p.title, '')) LIKE LOWER(?) OR
          LOWER(COALESCE(p.description, '')) LIKE LOWER(?) OR
          LOWER(COALESCE(p.seller_name, '')) LIKE LOWER(?) OR
          LOWER(COALESCE(sp.shop_name, '')) LIKE LOWER(?) OR
          LOWER(COALESCE(u.name, '')) LIKE LOWER(?) OR
          LOWER(COALESCE(u.email, '')) LIKE LOWER(?)
        )`;
        const s = `%${search}%`;
        params.push(s, s, s, s, s, s);
      }

      const countRow: any = await db
        .prepare(
          `SELECT COUNT(*) as cnt
           FROM products p
           LEFT JOIN users u ON u.id = p.seller_id
           LEFT JOIN shop_profiles sp ON sp.user_id = p.seller_id
           LEFT JOIN user_moderation_restrictions r ON r.user_id = p.seller_id
           ${where}`
        )
        .bind(...params)
        .first()
        .catch(() => ({ cnt: 0 }));

      const prodsRes = await db
        .prepare(
          `SELECT p.*, u.name as user_real_name, u.email as user_email,
                  sp.shop_name, sp.shop_avatar_url,
                  (CASE WHEN COALESCE(r.shop_blocked, 0) = 1 OR COALESCE(sp.is_blocked, 0) = 1 THEN 1 ELSE 0 END) as shop_is_blocked,
                  COALESCE(r.shop_block_reason, sp.block_reason, '') as shop_block_reason,
                  (SELECT COUNT(*) FROM content_reports cr WHERE cr.target_type = 'product' AND cr.target_id = p.id) as reports_count
           FROM products p
           LEFT JOIN users u ON u.id = p.seller_id
           LEFT JOIN shop_profiles sp ON sp.user_id = p.seller_id
           LEFT JOIN user_moderation_restrictions r ON r.user_id = p.seller_id
           ${where}
           ORDER BY p.created_at DESC
           LIMIT ? OFFSET ?`
        )
        .bind(...params, limit, offset)
        .all()
        .catch(() => ({ results: [] }));

      const shopHeader = shopUserId
        ? await db
            .prepare(
              `SELECT sp.*, u.name as user_name, u.email as user_email,
                      COALESCE(r.shop_blocked, sp.is_blocked, 0) as effective_blocked,
                      COALESCE(r.shop_block_reason, sp.block_reason, '') as effective_block_reason
               FROM shop_profiles sp
               LEFT JOIN users u ON u.id = sp.user_id
               LEFT JOIN user_moderation_restrictions r ON r.user_id = sp.user_id
               WHERE sp.user_id = ? LIMIT 1`
            )
            .bind(shopUserId)
            .first()
            .catch(() => null)
        : null;

      return jsonResponse(
        {
          success: true,
          view: 'products',
          stats: statsRow,
          shopHeader,
          pagination: { page, limit, total: Number(countRow?.cnt || 0), hasMore: offset + limit < Number(countRow?.cnt || 0) },
          data: (prodsRes?.results || []).map((p: any) => ({
            ...p,
            images: safeJsonParse<string[]>(p.image_urls_json, []),
            shop_is_blocked: Number(p.shop_is_blocked || 0) === 1,
          })),
        },
        200,
        origin
      );
    }

    if (path === '/api/admin/moderation/observe/shops/action' && method === 'POST') {
      const body: any = await request.json().catch(() => ({}));
      const action = String(body.action || '').trim();
      const productId = String(body.productId || body.id || '').trim();
      const sellerIdInput = String(body.sellerId || body.userId || '').trim();
      const reason = String(body.reason || body.message || '').trim();
      const sendEmail = body.sendEmail !== false;

      if (action === 'block_shop' || action === 'unblock_shop') {
        const sellerId = sellerIdInput;
        if (!sellerId) return errorResponse('sellerId requis.', 400, origin);
        const isBlock = action === 'block_shop';
        const finalReason = reason || DEFAULT_SHOP_BLOCKED_MESSAGE;
        await appendModerationHistory(
          db,
          sellerId,
          { action: isBlock ? 'shop_blocked' : 'shop_unblocked', targetType: 'shop', targetId: sellerId, reason: finalReason },
          { shopBlocked: isBlock, shopBlockReason: finalReason }
        );
        await sendStudyCloudDirectEmail(db, rawEnv, {
          userId: sellerId,
          subject: isBlock ? '🚫 Votre boutique StudyCloud a été bloquée' : '✅ Votre boutique StudyCloud a été débloquée',
          badgeText: isBlock ? 'Boutique bloquée' : 'Boutique réactivée',
          badgeBg: isBlock ? '#fef2f2' : '#ecfdf5',
          badgeColor: isBlock ? '#991b1b' : '#065f46',
          title: isBlock ? 'Votre boutique a été suspendue' : 'Votre boutique est à nouveau active',
          messageBody: isBlock
            ? `Votre boutique a été bloquée suite à un manquement à nos conditions d'utilisation. Vos ventes et produits sont mis en pause jusqu'à déblocage.\n\nMotif : ${finalReason}\n\nSi vous pensez qu'il s'agit d'une erreur, contactez le service client depuis vos Notifications.`
            : `Votre boutique StudyCloud a été débloquée par notre équipe. Vos produits actifs sont de nouveau visibles dans le Marketplace.`,
          sendEmail,
          notificationCategory: 'moderation',
          itemRef: 'Ma Boutique',
          meta: { shopBlocked: isBlock },
          fetchFn,
        });
        return jsonResponse({ success: true, blocked: isBlock, message: isBlock ? 'Boutique bloquée.' : 'Boutique débloquée.' }, 200, origin);
      }

      if (action === 'message_seller') {
        const sellerId = sellerIdInput;
        if (!sellerId || !reason) return errorResponse('sellerId et message requis.', 400, origin);
        await sendStudyCloudDirectEmail(db, rawEnv, {
          userId: sellerId,
          subject: '📩 Message de StudyCloud concernant votre boutique',
          badgeText: 'Équipe Marketplace',
          badgeBg: '#eff6ff',
          badgeColor: '#1d4ed8',
          title: 'Message concernant votre boutique StudyCloud',
          messageBody: reason,
          sendEmail,
          notificationCategory: 'team',
          itemRef: 'Ma Boutique',
          fetchFn,
        });
        return jsonResponse({ success: true, message: 'Message envoyé au vendeur.' }, 200, origin);
      }

      if (!productId) return errorResponse('productId requis.', 400, origin);
      const live = await resolveTargetSnapshot(db, 'product', productId);

      if (action === 'hide_product') {
        const finalReason = reason || 'Produit mis en pause par la modération.';
        await setTargetModerationStatus(db, 'product', productId, 'hidden', finalReason);
        if (live.ownerId && reason) {
          await sendStudyCloudDirectEmail(db, rawEnv, {
            userId: live.ownerId,
            toEmail: live.ownerEmail,
            userName: live.ownerName,
            subject: `⏸️ Produit mis en pause — ${live.title}`,
            badgeText: 'Modération Marketplace',
            badgeBg: '#fef3c7',
            badgeColor: '#92400e',
            title: `Votre produit « ${live.title} » a été masqué`,
            messageBody: `Votre annonce a été temporairement masquée du Marketplace.\n\nMotif : ${finalReason}`,
            sendEmail,
            notificationCategory: 'moderation',
            itemRef: live.title,
            fetchFn,
          });
        }
        return jsonResponse({ success: true, message: 'Produit masqué du Marketplace.' }, 200, origin);
      }

      if (action === 'show_product') {
        await setTargetModerationStatus(db, 'product', productId, 'active', '');
        await db
          .prepare("UPDATE content_reports SET status = 'dismissed', admin_action = 'approved', resolved_at = CURRENT_TIMESTAMP WHERE target_type = 'product' AND target_id = ? AND status IN ('pending','quarantined')")
          .bind(productId)
          .run()
          .catch(() => {});
        return jsonResponse({ success: true, message: 'Produit réactivé dans le Marketplace.' }, 200, origin);
      }

      if (action === 'delete_product') {
        const finalReason = reason || "Annonce contraire aux conditions d'utilisation du Marketplace StudyCloud.";
        await permanentlyDeleteTarget(db, bucket, 'product', productId);
        await db
          .prepare("UPDATE content_reports SET status = 'resolved', admin_action = 'deleted', admin_note = ?, resolved_at = CURRENT_TIMESTAMP WHERE target_type = 'product' AND target_id = ?")
          .bind(finalReason, productId)
          .run()
          .catch(() => {});
        if (live.ownerId) {
          await appendModerationHistory(
            db,
            live.ownerId,
            { action: 'product_deleted', targetType: 'product', targetId: productId, targetTitle: live.title, reason: finalReason },
            { incrementRemovedCount: true }
          );
          await sendStudyCloudDirectEmail(db, rawEnv, {
            userId: live.ownerId,
            toEmail: live.ownerEmail,
            userName: live.ownerName,
            subject: `🗑️ Produit retiré de votre boutique — ${live.title}`,
            badgeText: 'Suppression Produit',
            badgeBg: '#fef2f2',
            badgeColor: '#991b1b',
            title: `Votre produit « ${live.title} » a été supprimé`,
            messageBody: `Votre produit a été retiré définitivement du Marketplace StudyCloud.\n\nMotif : ${finalReason}`,
            sendEmail,
            notificationCategory: 'moderation',
            itemRef: live.title,
            fetchFn,
          });
        }
        return jsonResponse({ success: true, message: 'Produit supprimé et vendeur notifié.' }, 200, origin);
      }

      return errorResponse('Action boutique invalide.', 400, origin);
    }

    // ------------------------------------------------------------------------
    // 3.9 OBSERVATION 3 : LIENS PUBLICS (EXCLUSIVEMENT PUBLICS / EN ATTENTE — JAMAIS STAGING NI PRIVÉS)
    // ------------------------------------------------------------------------
    if (path === '/api/admin/moderation/observe/public-links' && method === 'GET') {
      const search = String(url.searchParams.get('search') || '').trim();
      const status = String(url.searchParams.get('status') || 'all').trim(); // 'all' | 'pending' | 'public' | 'blocked' | 'quarantined'
      const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10) || 1);
      const limit = Math.max(1, Math.min(80, parseInt(url.searchParams.get('limit') || '24', 10) || 24));
      const offset = (page - 1) * limit;

      const basePrivacyClause = "sf.id NOT LIKE 'staging_%' AND COALESCE(sf.share_code, '') NOT LIKE 'staging_%'";
      let where = `WHERE ${basePrivacyClause} AND (sf.is_public = 1 OR COALESCE(sf.public_blocked, 0) = 1 OR sf.moderation_status IN ('pending', 'hidden', 'quarantined'))`;
      const params: any[] = [];
      if (status === 'pending') {
        where = `WHERE ${basePrivacyClause} AND sf.is_public = 1 AND COALESCE(sf.public_blocked, 0) = 0 AND sf.moderation_status = 'pending'`;
      } else if (status === 'public' || status === 'active') {
        where = `WHERE ${basePrivacyClause} AND sf.is_public = 1 AND COALESCE(sf.public_blocked, 0) = 0 AND COALESCE(sf.moderation_status, 'active') = 'active'`;
      } else if (status === 'blocked') {
        where = `WHERE ${basePrivacyClause} AND COALESCE(sf.public_blocked, 0) = 1`;
      } else if (status === 'quarantined' || status === 'hidden') {
        where = `WHERE ${basePrivacyClause} AND sf.moderation_status IN ('hidden', 'quarantined')`;
      }
      if (search) {
        where += ` AND (
          LOWER(COALESCE(sf.title, '')) LIKE LOWER(?) OR
          LOWER(COALESCE(sf.description, '')) LIKE LOWER(?) OR
          LOWER(COALESCE(sf.share_code, '')) LIKE LOWER(?) OR
          LOWER(COALESCE(sf.author_name, '')) LIKE LOWER(?) OR
          LOWER(COALESCE(u.name, '')) LIKE LOWER(?) OR
          LOWER(COALESCE(u.email, '')) LIKE LOWER(?)
        )`;
        const s = `%${search}%`;
        params.push(s, s, s, s, s, s);
      }

      const countRow: any = await db
        .prepare(`SELECT COUNT(*) as cnt FROM shared_folders sf LEFT JOIN users u ON u.id = sf.user_id ${where}`)
        .bind(...params)
        .first()
        .catch(() => ({ cnt: 0 }));

      const rowsRes = await db
        .prepare(
          `SELECT sf.*, u.name as user_real_name, u.email as user_email,
                  COALESCE(r.public_link_blocked, 0) as author_link_blocked,
                  (SELECT COUNT(*) FROM content_reports cr WHERE cr.target_type = 'public_link' AND cr.target_id = sf.id) as reports_count
           FROM shared_folders sf
           LEFT JOIN users u ON u.id = sf.user_id
           LEFT JOIN user_moderation_restrictions r ON r.user_id = sf.user_id
           ${where}
           ORDER BY CASE WHEN sf.moderation_status = 'pending' THEN 0 ELSE 1 END ASC, sf.created_at DESC
           LIMIT ? OFFSET ?`
        )
        .bind(...params, limit, offset)
        .all()
        .catch(() => ({ results: [] }));

      const linksWithFiles: any[] = [];
      for (const sf of rowsRes?.results || []) {
        const fRes = await db
          .prepare('SELECT id, name, size, type, r2_key, file_url FROM shared_folder_files WHERE shared_folder_id = ? LIMIT 40')
          .bind(sf.id)
          .all()
          .catch(() => ({ results: [] }));
        const { password_hash: _strippedPwdHash, ...safeSf } = sf || {};
        linksWithFiles.push({
          ...safeSf,
          is_public: Number(sf.is_public || 0) === 1,
          public_blocked: Number(sf.public_blocked || 0) === 1,
          files: (fRes?.results || []).map((f: any) => {
            const fKey = String(f.r2_key || '').trim();
            return {
              id: f.id,
              name: f.name,
              size: Number(f.size || 0),
              type: f.type || '',
              r2_key: fKey,
              file_url: f.file_url || (fKey ? `${WORKER_PUBLIC_BASE_URL}/api/storage/file/${encodeURIComponent(fKey)}` : ''),
              preview_url: fKey ? `/api/admin/moderation/file-preview?key=${encodeURIComponent(fKey)}` : '',
            };
          }),
        });
      }

      const statsRow: any = await db
        .prepare(
          `SELECT
             SUM(CASE WHEN is_public = 1 AND COALESCE(public_blocked, 0) = 0 AND moderation_status = 'pending' THEN 1 ELSE 0 END) as pending_cnt,
             SUM(CASE WHEN is_public = 1 AND COALESCE(public_blocked, 0) = 0 AND COALESCE(moderation_status,'active') = 'active' THEN 1 ELSE 0 END) as public_cnt,
             SUM(CASE WHEN COALESCE(public_blocked, 0) = 1 THEN 1 ELSE 0 END) as blocked_cnt,
             SUM(CASE WHEN moderation_status IN ('hidden','quarantined') THEN 1 ELSE 0 END) as hidden_cnt
           FROM shared_folders
           WHERE id NOT LIKE 'staging_%' AND COALESCE(share_code, '') NOT LIKE 'staging_%'`
        )
        .first()
        .catch(() => ({ pending_cnt: 0, public_cnt: 0, blocked_cnt: 0, hidden_cnt: 0 }));

      return jsonResponse(
        {
          success: true,
          stats: {
            pending: Number(statsRow?.pending_cnt || 0),
            public: Number(statsRow?.public_cnt || 0),
            blocked: Number(statsRow?.blocked_cnt || 0),
            hidden: Number(statsRow?.hidden_cnt || 0),
          },
          pagination: { page, limit, total: Number(countRow?.cnt || 0), hasMore: offset + limit < Number(countRow?.cnt || 0) },
          data: linksWithFiles,
        },
        200,
        origin
      );
    }

    if (path === '/api/admin/moderation/observe/public-links/action' && method === 'POST') {
      const body: any = await request.json().catch(() => ({}));
      const shareId = String(body.id || '').trim();
      const action = String(body.action || '').trim();
      const reason = String(body.reason || body.message || '').trim();
      const sendEmail = body.sendEmail !== false;
      if (!shareId || !action || shareId.startsWith('staging_')) return errorResponse('id et action requis.', 400, origin);

      const live = await resolveTargetSnapshot(db, 'public_link', shareId);
      if (!live.found && action !== 'delete') return errorResponse('Lien public introuvable.', 404, origin);

      if (action === 'approve') {
        await db
          .prepare(
            `UPDATE shared_folders
             SET is_public = 1,
                 public_blocked = 0,
                 public_block_reason = '',
                 moderation_status = 'active',
                 moderated_at = CURRENT_TIMESTAMP,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = ? AND id NOT LIKE 'staging_%'`
          )
          .bind(shareId)
          .run();
        await db
          .prepare("UPDATE content_reports SET status = 'dismissed', admin_action = 'approved', resolved_at = CURRENT_TIMESTAMP WHERE target_type = 'public_link' AND target_id = ? AND status IN ('pending','quarantined')")
          .bind(shareId)
          .run()
          .catch(() => {});
        if (live.ownerId) {
          await sendStudyCloudDirectEmail(db, rawEnv, {
            userId: live.ownerId,
            toEmail: live.ownerEmail,
            userName: live.ownerName,
            subject: `✅ Lien public validé — ${live.title}`,
            badgeText: 'Lien public validé',
            badgeBg: '#ecfdf5',
            badgeColor: '#065f46',
            title: `Votre lien « ${live.title} » est maintenant en ligne`,
            messageBody: `Bonne nouvelle ! Votre lien partagé a été vérifié et validé par l'administration StudyCloud. Il est désormais visible dans Explorer → Liens publics.`,
            sendEmail: false,
            notificationCategory: 'moderation',
            itemRef: live.title,
            fetchFn,
          });
        }
        return jsonResponse({ success: true, message: 'Lien validé et publié en direct dans Explorer.' }, 200, origin);
      }

      if (action === 'edit') {
        const fields = body.fields && typeof body.fields === 'object' ? body.fields : body;
        const cleanTitle = String(fields.title ?? live.snapshot?.title ?? '').trim().slice(0, 180);
        if (!cleanTitle) return errorResponse('Le titre du lien est obligatoire.', 400, origin);
        const cleanDesc = String(fields.description ?? live.snapshot?.description ?? '').trim().slice(0, 1500);
        const cleanCat = String(fields.category ?? live.snapshot?.category ?? 'Cours').trim().slice(0, 80);
        const cleanSchool = String(fields.school ?? live.snapshot?.school ?? '').trim().slice(0, 120);
        const cleanCountry = String(fields.country ?? live.snapshot?.country ?? "Côte d'Ivoire").trim().slice(0, 80);
        const cleanAuthor = String(fields.author_name ?? fields.authorName ?? live.snapshot?.author_name ?? 'Étudiant').trim().slice(0, 100);
        const shouldApprove = Boolean(body.approve);

        await db
          .prepare(
            `UPDATE shared_folders
             SET title = ?, description = ?, category = ?, school = ?, country = ?, author_name = ?,
                 is_public = CASE WHEN ? = 1 THEN 1 ELSE is_public END,
                 public_blocked = CASE WHEN ? = 1 THEN 0 ELSE public_blocked END,
                 public_block_reason = CASE WHEN ? = 1 THEN '' ELSE public_block_reason END,
                 moderation_status = CASE WHEN ? = 1 THEN 'active' ELSE moderation_status END,
                 moderated_at = CURRENT_TIMESTAMP,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = ? AND id NOT LIKE 'staging_%'`
          )
          .bind(
            cleanTitle,
            cleanDesc,
            cleanCat,
            cleanSchool,
            cleanCountry,
            cleanAuthor,
            shouldApprove ? 1 : 0,
            shouldApprove ? 1 : 0,
            shouldApprove ? 1 : 0,
            shouldApprove ? 1 : 0,
            shareId
          )
          .run();

        if (shouldApprove && live.ownerId) {
          await sendStudyCloudDirectEmail(db, rawEnv, {
            userId: live.ownerId,
            toEmail: live.ownerEmail,
            userName: live.ownerName,
            subject: `✅ Lien public validé — ${cleanTitle}`,
            badgeText: 'Lien public validé',
            badgeBg: '#ecfdf5',
            badgeColor: '#065f46',
            title: `Votre lien « ${cleanTitle} » est maintenant en ligne`,
            messageBody: `Bonne nouvelle ! Votre lien partagé a été vérifié et validé par l'administration StudyCloud. Il est désormais visible dans Explorer → Liens publics.`,
            sendEmail: false,
            notificationCategory: 'moderation',
            itemRef: cleanTitle,
            fetchFn,
          });
        }
        return jsonResponse(
          { success: true, message: shouldApprove ? 'Informations enregistrées et lien publié en direct.' : 'Informations du lien mises à jour.' },
          200,
          origin
        );
      }

      if (action === 'make_private' || action === 'block_public') {
        const isBlock = action === 'block_public';
        const finalReason = reason || PUBLIC_LINK_BLOCKED_MESSAGE;
        await db
          .prepare(
            `UPDATE shared_folders
             SET is_public = 0,
                 moderation_status = CASE WHEN ? = 1 THEN 'hidden' ELSE 'active' END,
                 public_blocked = CASE WHEN ? = 1 THEN 1 ELSE public_blocked END,
                 public_block_reason = CASE WHEN ? = 1 THEN ? ELSE public_block_reason END,
                 moderated_at = CURRENT_TIMESTAMP
             WHERE id = ? AND id NOT LIKE 'staging_%'`
          )
          .bind(isBlock ? 1 : 0, isBlock ? 1 : 0, isBlock ? 1 : 0, finalReason, shareId)
          .run();
        if (live.ownerId) {
          await appendModerationHistory(db, live.ownerId, {
            action: isBlock ? 'link_public_blocked' : 'link_made_private',
            targetType: 'public_link',
            targetId: shareId,
            targetTitle: live.title,
            reason: finalReason,
          });
          await sendStudyCloudDirectEmail(db, rawEnv, {
            userId: live.ownerId,
            toEmail: live.ownerEmail,
            userName: live.ownerName,
            subject: isBlock ? `🔒 Lien bloqué en privé — ${live.title}` : `🔒 Lien retiré de la Bibliothèque — ${live.title}`,
            badgeText: 'Modération Lien public',
            badgeBg: '#fef2f2',
            badgeColor: '#991b1b',
            title: isBlock ? `Passage en public interdit pour « ${live.title} »` : `Votre lien « ${live.title} » est repassé en privé`,
            messageBody: isBlock
              ? `${finalReason}\n\nCe lien a été retiré de la Bibliothèque publique et ne peut plus être rendu public.`
              : `Votre lien a été retiré de la Bibliothèque publique.\n\nMotif : ${finalReason}`,
            sendEmail,
            notificationCategory: 'moderation',
            itemRef: live.title,
            fetchFn,
          });
        }
        return jsonResponse({ success: true, message: isBlock ? 'Lien repassé privé et bloqué.' : 'Lien retiré du public.' }, 200, origin);
      }

      if (action === 'unblock_public') {
        await db
          .prepare("UPDATE shared_folders SET public_blocked = 0, public_block_reason = '', moderation_status = 'active', moderated_at = CURRENT_TIMESTAMP WHERE id = ? AND id NOT LIKE 'staging_%'")
          .bind(shareId)
          .run();
        return jsonResponse({ success: true, message: 'Blocage levé : ce lien peut être remis en public.' }, 200, origin);
      }

      if (action === 'delete') {
        const finalReason = reason || "Lien supprimé pour non-respect des conditions d'utilisation.";
        await permanentlyDeleteTarget(db, bucket, 'public_link', shareId);
        await db
          .prepare("UPDATE content_reports SET status = 'resolved', admin_action = 'deleted', admin_note = ?, resolved_at = CURRENT_TIMESTAMP WHERE target_type = 'public_link' AND target_id = ?")
          .bind(finalReason, shareId)
          .run()
          .catch(() => {});
        if (live.ownerId) {
          await appendModerationHistory(
            db,
            live.ownerId,
            { action: 'link_deleted', targetType: 'public_link', targetId: shareId, targetTitle: live.title, reason: finalReason },
            { incrementRemovedCount: true }
          );
          await sendStudyCloudDirectEmail(db, rawEnv, {
            userId: live.ownerId,
            toEmail: live.ownerEmail,
            userName: live.ownerName,
            subject: `🗑️ Lien partagé supprimé — ${live.title}`,
            badgeText: 'Suppression Lien',
            badgeBg: '#fef2f2',
            badgeColor: '#991b1b',
            title: `Votre lien partagé « ${live.title} » a été supprimé`,
            messageBody: `Votre lien partagé a été supprimé définitivement par l'administration.\n\nMotif : ${finalReason}`,
            sendEmail,
            notificationCategory: 'moderation',
            itemRef: live.title,
            fetchFn,
          });
        }
        return jsonResponse({ success: true, message: 'Lien supprimé définitivement.' }, 200, origin);
      }

      if (action === 'message_owner') {
        if (!live.ownerId || !reason) return errorResponse('Destinataire ou message manquant.', 400, origin);
        await sendStudyCloudDirectEmail(db, rawEnv, {
          userId: live.ownerId,
          toEmail: live.ownerEmail,
          userName: live.ownerName,
          subject: `📩 Concernant votre lien public « ${live.title} »`,
          badgeText: 'Équipe StudyCloud',
          badgeBg: '#eff6ff',
          badgeColor: '#1d4ed8',
          title: `À propos de « ${live.title} »`,
          messageBody: reason,
          sendEmail,
          notificationCategory: 'team',
          itemRef: live.title,
          fetchFn,
        });
        return jsonResponse({ success: true, message: "Message envoyé à l'auteur." }, 200, origin);
      }

      return errorResponse('Action lien invalide.', 400, origin);
    }

    // ------------------------------------------------------------------------
    // 3.10 MESSAGERIE UTILISATEURS (CHAT) & PROBLÈMES PERSONNELS (ADMIN)
    // ------------------------------------------------------------------------
    if (path === '/api/admin/support/conversations' && method === 'GET') {
      await cleanupExpiredSupportConversations(db, bucket).catch(() => {});
      const search = String(url.searchParams.get('search') || '').trim().toLowerCase();
      const status = String(url.searchParams.get('status') || 'all').trim();
      const threadType = String(url.searchParams.get('threadType') || 'all').trim(); // 'chat' | 'personal_issue' | 'all'
      const categoryFilter = String(url.searchParams.get('category') || 'all').trim();

      const convRes = await db
        .prepare('SELECT * FROM support_conversations ORDER BY unread_by_admin DESC, last_message_at DESC LIMIT 250')
        .all()
        .catch(() => ({ results: [] }));

      const allConvs: any[] = convRes?.results || [];
      const isChatConv = (c: any) =>
        c.thread_type === 'chat' || c.thread_type === 'admin_direct' || c.category === 'chat' || c.category === 'admin_direct';

      const unreadChatTotal = allConvs.filter((c) => isChatConv(c) && Number(c.unread_by_admin || 0) > 0).length;
      const unreadIssuesTotal = allConvs.filter((c) => !isChatConv(c) && Number(c.unread_by_admin || 0) > 0).length;

      let convs = allConvs;
      if (threadType === 'chat') {
        convs = convs.filter((c) => isChatConv(c));
      } else if (threadType === 'personal_issue') {
        convs = convs.filter((c) => !isChatConv(c));
      }
      if (status !== 'all') convs = convs.filter((c) => c.status === status);
      if (categoryFilter !== 'all') convs = convs.filter((c) => c.category === categoryFilter);
      if (search) {
        convs = convs.filter((c) =>
          `${c.user_name} ${c.user_email} ${c.subject} ${c.category} ${c.last_message_preview}`.toLowerCase().includes(search)
        );
      }

      const settings = await getModerationSettings(db);
      return jsonResponse(
        {
          success: true,
          supportAutoExpireDays: settings.supportAutoExpireDays,
          unreadTotal: unreadChatTotal + unreadIssuesTotal,
          unreadChatTotal,
          unreadIssuesTotal,
          data: convs,
        },
        200,
        origin
      );
    }

    if (path.match(/^\/api\/admin\/support\/conversations\/[^/]+$/) && method === 'GET') {
      const convId = decodeURIComponent(path.split('/')[5]);
      const conv = await db
        .prepare('SELECT * FROM support_conversations WHERE id = ? LIMIT 1')
        .bind(convId)
        .first()
        .catch(() => null);
      if (!conv) return errorResponse('Conversation introuvable.', 404, origin);

      // Marquer vu par l'admin
      await db
        .prepare('UPDATE support_conversations SET unread_by_admin = 0, admin_seen_at = COALESCE(admin_seen_at, CURRENT_TIMESTAMP) WHERE id = ?')
        .bind(convId)
        .run()
        .catch(() => {});

      const msgsRes = await db
        .prepare('SELECT * FROM support_messages WHERE conversation_id = ? ORDER BY created_at ASC LIMIT 300')
        .bind(convId)
        .all()
        .catch(() => ({ results: [] }));

      const restr = conv.user_id ? await getUserModerationRestrictions(db, String(conv.user_id)) : null;
      const signedAdminMessages = await signSupportMessagesList(msgsRes?.results || [], rawEnv);

      return jsonResponse(
        {
          success: true,
          conversation: { ...conv, unread_by_admin: 0 },
          messages: signedAdminMessages,
          userRestrictions: restr,
        },
        200,
        origin
      );
    }

    if (path.match(/^\/api\/admin\/support\/conversations\/[^/]+\/reply$/) && method === 'POST') {
      const convId = decodeURIComponent(path.split('/')[5]);
      const body: any = await request.json().catch(() => ({}));
      const replyText = String(body.body || body.message || '').trim();
      const sendEmail = body.sendEmail !== false;
      if (!replyText) return errorResponse('Le message de réponse est requis.', 400, origin);

      const conv = await db
        .prepare('SELECT * FROM support_conversations WHERE id = ? LIMIT 1')
        .bind(convId)
        .first()
        .catch(() => null);
      if (!conv) return errorResponse('Conversation introuvable.', 404, origin);

      const msgId = `smsg_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
      const emailRes = await sendStudyCloudDirectEmail(db, rawEnv, {
        userId: conv.user_id,
        toEmail: conv.user_email,
        userName: conv.user_name,
        subject: `💬 Réponse du support StudyCloud — ${conv.subject}`,
        badgeText: 'Réponse Service Client',
        badgeBg: '#eff6ff',
        badgeColor: '#1d4ed8',
        title: `Réponse à : ${conv.subject}`,
        messageBody: replyText,
        sendEmail,
        alsoNotifyInApp: true,
        notificationCategory: 'support',
        itemRef: conv.subject,
        meta: { conversationId: convId },
        fetchFn,
      });

      await db
        .prepare(
          `INSERT INTO support_messages (
            id, conversation_id, sender_role, sender_id, sender_name, body, image_r2_key, image_url, sent_email, created_at
          ) VALUES (?, ?, 'admin', 'admin', 'Équipe StudyCloud', ?, '', '', ?, CURRENT_TIMESTAMP)`
        )
        .bind(msgId, convId, replyText.slice(0, 4000), emailRes.emailSent ? 1 : 0)
        .run();

      await db
        .prepare(
          `UPDATE support_conversations
           SET status = 'replied',
               last_message_preview = ?,
               last_message_at = CURRENT_TIMESTAMP,
               last_admin_replied_at = CURRENT_TIMESTAMP,
               admin_seen_at = CURRENT_TIMESTAMP,
               unread_by_admin = 0,
               unread_by_user = COALESCE(unread_by_user, 0) + 1,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`
        )
        .bind(replyText.slice(0, 180), convId)
        .run();

      return jsonResponse({ success: true, messageId: msgId, emailSent: emailRes.emailSent }, 201, origin);
    }

    if (path.match(/^\/api\/admin\/support\/conversations\/[^/]+\/status$/) && method === 'POST') {
      const convId = decodeURIComponent(path.split('/')[5]);
      const body: any = await request.json().catch(() => ({}));
      const nextStatus = ['open', 'replied', 'resolved'].includes(body.status) ? body.status : 'resolved';
      await db
        .prepare('UPDATE support_conversations SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
        .bind(nextStatus, convId)
        .run();
      return jsonResponse({ success: true, status: nextStatus }, 200, origin);
    }

    if (path === '/api/admin/support/conversations' && method === 'DELETE') {
      const id = url.searchParams.get('id');
      const clearResolved = url.searchParams.get('clearResolved') === 'true';
      const clearAll = url.searchParams.get('clearAll') === 'true';
      const threadType = String(url.searchParams.get('threadType') || 'all').trim();

      if (id) {
        await deleteSupportConversationWithR2(db, bucket, id);
        return jsonResponse({ success: true, message: 'Conversation supprimée.' }, 200, origin);
      }
      if (clearResolved || clearAll) {
        let where = clearAll ? 'WHERE 1=1' : "WHERE status = 'resolved'";
        if (threadType === 'chat') {
          where += " AND (COALESCE(thread_type, 'chat') IN ('chat', 'admin_direct') OR category IN ('chat', 'admin_direct'))";
        } else if (threadType === 'personal_issue') {
          where += " AND COALESCE(thread_type, 'personal_issue') = 'personal_issue' AND category NOT IN ('chat', 'admin_direct')";
        }
        const rows = await db.prepare(`SELECT id FROM support_conversations ${where}`).all().catch(() => ({ results: [] }));
        for (const r of rows?.results || []) {
          await deleteSupportConversationWithR2(db, bucket, String(r.id));
        }
        return jsonResponse(
          {
            success: true,
            deletedCount: (rows?.results || []).length,
            message: clearAll ? 'Tous les éléments ont été supprimés.' : 'Éléments résolus vidés.',
          },
          200,
          origin
        );
      }
      return errorResponse('Paramètre manquant.', 400, origin);
    }

    // 3.11 ENVOI MESSAGE DIRECT (1 UTILISATEUR) OU ANNONCE GLOBALE (TOUS) + OPTION EMAIL
    if (path === '/api/admin/support/direct-message' && method === 'POST') {
      const body: any = await request.json().catch(() => ({}));
      const audience = String(body.audience || 'single').trim(); // 'single' | 'all'
      const targetUserId = String(body.userId || '').trim();
      const title = String(body.title || body.subject || 'Message de StudyCloud').trim().slice(0, 180);
      const messageBody = String(body.body || body.message || '').trim().slice(0, 4000);
      const sendEmail = Boolean(body.sendEmail);

      if (!messageBody) return errorResponse('Le message ne peut pas être vide.', 400, origin);

      if (audience === 'all') {
        const usersRes = await db
          .prepare('SELECT id, name, email FROM users WHERE email IS NOT NULL LIMIT 2000')
          .all()
          .catch(() => ({ results: [] }));
        const usersList: any[] = usersRes?.results || [];
        let notifCount = 0;
        let emailCount = 0;

        for (const u of usersList) {
          if (!u.id) continue;
          const res = await sendStudyCloudDirectEmail(db, rawEnv, {
            userId: String(u.id),
            toEmail: String(u.email || ''),
            userName: String(u.name || ''),
            subject: `📢 ${title}`,
            badgeText: 'Annonce StudyCloud',
            badgeBg: '#fff7ed',
            badgeColor: '#c2410c',
            title,
            messageBody,
            sendEmail,
            alsoNotifyInApp: true,
            notificationCategory: 'team',
            itemRef: 'Annonce officielle StudyCloud',
            meta: { broadcast: true },
            fetchFn,
          });
          if (res.notificationId) notifCount++;
          if (res.emailSent) emailCount++;
        }

        return jsonResponse(
          {
            success: true,
            audience: 'all',
            notifiedCount: notifCount,
            emailedCount: emailCount,
            message: `Annonce envoyée à ${notifCount} utilisateur(s)${sendEmail ? ` (${emailCount} email(s) envoyé(s))` : ''}.`,
          },
          201,
          origin
        );
      }

      if (!targetUserId) return errorResponse('Veuillez sélectionner un utilisateur.', 400, origin);
      const user = await db
        .prepare('SELECT id, name, email FROM users WHERE id = ? LIMIT 1')
        .bind(targetUserId)
        .first()
        .catch(() => null);
      if (!user) return errorResponse('Utilisateur introuvable.', 404, origin);

      // Utiliser le fil Chat WhatsApp continu de l'utilisateur (ou en créer un) pour qu'il réponde directement dans Service client
      const existingChat = await db
        .prepare(
          `SELECT id FROM support_conversations
           WHERE user_id = ?
             AND (COALESCE(thread_type, 'chat') IN ('chat', 'admin_direct') OR category IN ('chat', 'admin_direct'))
           ORDER BY last_message_at DESC LIMIT 1`
        )
        .bind(user.id)
        .first()
        .catch(() => null);

      const convId = existingChat?.id
        ? String(existingChat.id)
        : `chat_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
      const msgId = `smsg_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;

      const emailRes = await sendStudyCloudDirectEmail(db, rawEnv, {
        userId: String(user.id),
        toEmail: String(user.email || ''),
        userName: String(user.name || ''),
        subject: `📩 ${title}`,
        badgeText: 'Message StudyCloud',
        badgeBg: '#eff6ff',
        badgeColor: '#1d4ed8',
        title,
        messageBody,
        sendEmail,
        alsoNotifyInApp: true,
        notificationCategory: 'team',
        itemRef: title,
        meta: { conversationId: convId, openChat: true },
        fetchFn,
      });

      const formattedBody = title && title !== 'Message de StudyCloud' && title !== "Message de l'équipe StudyCloud"
        ? `${title}\n${messageBody}`
        : messageBody;

      if (existingChat?.id) {
        await db
          .prepare(
            `UPDATE support_conversations
             SET status = 'replied',
                 thread_type = 'chat',
                 last_message_preview = ?,
                 last_message_at = CURRENT_TIMESTAMP,
                 last_admin_replied_at = CURRENT_TIMESTAMP,
                 admin_seen_at = CURRENT_TIMESTAMP,
                 unread_by_admin = 0,
                 unread_by_user = COALESCE(unread_by_user, 0) + 1,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = ?`
          )
          .bind(formattedBody.slice(0, 180), convId)
          .run();
      } else {
        await db
          .prepare(
            `INSERT INTO support_conversations (
              id, user_id, user_name, user_email, subject, category, thread_type, status,
              last_message_preview, last_message_at, last_admin_replied_at, admin_seen_at,
              unread_by_admin, unread_by_user, created_at, updated_at
            ) VALUES (?, ?, ?, ?, 'Discussion Service client', 'chat', 'chat', 'replied', ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 0, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
          )
          .bind(convId, user.id, user.name || 'Utilisateur', user.email || '', formattedBody.slice(0, 180))
          .run();
      }

      await db
        .prepare(
          `INSERT INTO support_messages (
            id, conversation_id, sender_role, sender_id, sender_name, body, image_r2_key, image_url, sent_email, created_at
          ) VALUES (?, ?, 'admin', 'admin', 'Équipe StudyCloud', ?, '', '', ?, CURRENT_TIMESTAMP)`
        )
        .bind(msgId, convId, formattedBody.slice(0, 4000), emailRes.emailSent ? 1 : 0)
        .run();

      return jsonResponse(
        {
          success: true,
          conversationId: convId,
          emailSent: emailRes.emailSent,
          message: `Message envoyé à ${user.name || user.email}${emailRes.emailSent ? ' (+ email)' : ''}.`,
        },
        201,
        origin
      );
    }

    // 3.12 RECHERCHE RAPIDE UTILISATEURS POUR ENVOI MESSAGE DIRECT
    if (path === '/api/admin/support/users-lookup' && method === 'GET') {
      const q = String(url.searchParams.get('q') || '').trim();
      let sql = 'SELECT id, name, email, phone, school FROM users';
      const params: any[] = [];
      if (q) {
        sql += ' WHERE LOWER(COALESCE(name, "")) LIKE LOWER(?) OR LOWER(COALESCE(email, "")) LIKE LOWER(?) OR LOWER(COALESCE(phone, "")) LIKE LOWER(?)';
        const s = `%${q}%`;
        params.push(s, s, s);
      }
      sql += ' ORDER BY created_at DESC LIMIT 80';
      const res = await db.prepare(sql).bind(...params).all().catch(() => ({ results: [] }));
      return jsonResponse({ success: true, data: res?.results || [] }, 200, origin);
    }
  }

  return null;
}
