/**
 * StudyCloud — Module Messagerie ClipTok (Clients <-> Boutiques & Contacts)
 * Messagerie temps réel persistée sur Cloudflare D1 + Pièces jointes images validées sur R2.
 */

export interface ClipTokContext {
  db: any;
  bucket?: any;
  rawEnv: Record<string, any>;
  origin: string;
  getAuthUser: (req: Request) => Promise<any | null>;
  extractUserId?: () => Promise<string | null>;
  jsonResponse: (data: any, status?: number, origin?: string) => Response;
  errorResponse: (message: string, status?: number, origin?: string) => Response;
  checkStorageQuota?: (userId: string, incomingBytes?: number) => Promise<{
    allowed: boolean;
    error?: string;
    totalAllowedMb?: number;
    totalUsedMb?: number;
  }>;
  recalculateUserStorage?: (userId: string) => Promise<any>;
  waitUntil?: (promise: Promise<any>) => void;
}

const WORKER_PUBLIC_BASE_URL = 'https://api-worker.dkd-technologies.com';
const MAX_CLIPTOK_IMAGE_BYTES = 5 * 1024 * 1024; // 5 Mo strict max

let cliptokSchemaReady = false;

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

function validateClipTokImage(
  bytes: Uint8Array,
  declaredMime?: string,
  fileName?: string
): { valid: boolean; mimeType?: string; ext?: string; error?: string } {
  if (!bytes || bytes.byteLength === 0) {
    return { valid: false, error: 'Image vide ou invalide.' };
  }
  if (bytes.byteLength > MAX_CLIPTOK_IMAGE_BYTES) {
    return { valid: false, error: 'Image trop volumineuse (5 Mo maximum).' };
  }
  const lowerMime = String(declaredMime || '').toLowerCase().trim();
  const lowerName = String(fileName || '').toLowerCase().trim();
  if (lowerMime.includes('svg') || lowerName.endsWith('.svg') || lowerMime.includes('html')) {
    return { valid: false, error: 'Seules les images JPG, PNG ou WEBP sont autorisées.' };
  }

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

  return { valid: false, error: 'Format refusé : seules les images JPG, PNG et WEBP sont autorisées.' };
}

function makeDeterministicConversationId(idA: string, idB: string): string {
  const [first, second] = [idA.trim(), idB.trim()].sort();
  return `ct_${first}__${second}`;
}

export async function ensureClipTokTables(db: any): Promise<void> {
  if (!db || cliptokSchemaReady) return;

  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS cliptok_conversations (
        id TEXT PRIMARY KEY,
        participant_a TEXT NOT NULL,
        participant_b TEXT NOT NULL,
        participant_a_name TEXT DEFAULT '',
        participant_b_name TEXT DEFAULT '',
        participant_a_avatar TEXT DEFAULT '',
        participant_b_avatar TEXT DEFAULT '',
        participant_a_phone TEXT DEFAULT '',
        participant_b_phone TEXT DEFAULT '',
        participant_a_role TEXT DEFAULT 'client',
        participant_b_role TEXT DEFAULT 'boutique',
        product_id TEXT DEFAULT '',
        product_title TEXT DEFAULT '',
        product_price TEXT DEFAULT '',
        product_image TEXT DEFAULT '',
        last_message_text TEXT DEFAULT '',
        last_message_type TEXT DEFAULT 'text',
        last_message_sender_id TEXT DEFAULT '',
        last_message_at TEXT DEFAULT CURRENT_TIMESTAMP,
        unread_a INTEGER DEFAULT 0,
        unread_b INTEGER DEFAULT 0,
        favorite_a INTEGER DEFAULT 0,
        favorite_b INTEGER DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      )`
    )
    .run();

  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS cliptok_messages (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL,
        sender_id TEXT NOT NULL,
        sender_name TEXT DEFAULT '',
        receiver_id TEXT NOT NULL,
        body TEXT DEFAULT '',
        message_type TEXT DEFAULT 'text',
        image_key TEXT DEFAULT '',
        image_url TEXT DEFAULT '',
        product_id TEXT DEFAULT '',
        product_title TEXT DEFAULT '',
        product_price TEXT DEFAULT '',
        product_image TEXT DEFAULT '',
        is_read INTEGER DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )`
    )
    .run();

  await db
    .prepare('CREATE INDEX IF NOT EXISTS idx_cliptok_conv_a ON cliptok_conversations(participant_a, last_message_at)')
    .run()
    .catch(() => {});
  await db
    .prepare('CREATE INDEX IF NOT EXISTS idx_cliptok_conv_b ON cliptok_conversations(participant_b, last_message_at)')
    .run()
    .catch(() => {});
  await db
    .prepare('CREATE INDEX IF NOT EXISTS idx_cliptok_msg_conv ON cliptok_messages(conversation_id, created_at)')
    .run()
    .catch(() => {});

  cliptokSchemaReady = true;
}

async function resolveClipTokActor(
  request: Request,
  url: URL,
  ctx: ClipTokContext,
  bodyUserId?: string
): Promise<{
  userId: string;
  userName: string;
  userEmail: string;
  userAvatar: string;
  userPhone: string;
} | null> {
  let user: any = null;
  try {
    user = await ctx.getAuthUser(request);
  } catch {}

  let uid = String(user?.id || '').trim();
  if (!uid && ctx.extractUserId) {
    try {
      uid = String((await ctx.extractUserId()) || '').trim();
    } catch {}
  }
  if (!uid) {
    const claimed = String(bodyUserId || url.searchParams.get('userId') || request.headers.get('x-user-id') || '').trim();
    if (claimed && claimed !== 'default-user') {
      if (ctx.db) {
        const activeSess = await ctx.db
          .prepare('SELECT id FROM auth_sessions WHERE user_id = ? LIMIT 1')
          .bind(claimed)
          .first()
          .catch(() => null);
        if (activeSess) {
          return null;
        }
      }
      uid = claimed;
    }
  }
  if (!uid || uid === 'default-user') return null;

  let userName = String(user?.name || '').trim();
  let userEmail = String(user?.email || '').trim();
  let userAvatar = String(user?.avatar_url || '').trim();
  let userPhone = String(user?.phone || '').trim();

  if (ctx.db && (!userName || !userAvatar || !userPhone)) {
    const row = await ctx.db
      .prepare('SELECT name, email, avatar_url, phone FROM users WHERE id = ? LIMIT 1')
      .bind(uid)
      .first()
      .catch(() => null);
    if (row) {
      userName = userName || String(row.name || '').trim();
      userEmail = userEmail || String(row.email || '').trim();
      userAvatar = userAvatar || String(row.avatar_url || '').trim();
      userPhone = userPhone || String(row.phone || '').trim();
    }
  }

  return {
    userId: uid,
    userName: userName || 'Client StudyCloud',
    userEmail,
    userAvatar,
    userPhone,
  };
}

function formatConversationForActor(row: any, actorId: string) {
  const isA = String(row.participant_a) === actorId;
  const isSelf = String(row.participant_a) === String(row.participant_b);

  const peerId = isA ? String(row.participant_b) : String(row.participant_a);
  const rawPeerName = isA ? String(row.participant_b_name || '') : String(row.participant_a_name || '');
  const peerAvatar = isA ? String(row.participant_b_avatar || '') : String(row.participant_a_avatar || '');
  const peerPhone = isA ? String(row.participant_b_phone || '') : String(row.participant_a_phone || '');
  const peerRole = isA ? String(row.participant_b_role || 'boutique') : String(row.participant_a_role || 'client');
  const unreadCount = isA ? Number(row.unread_a || 0) : Number(row.unread_b || 0);
  const isFavorite = isA ? Number(row.favorite_a || 0) === 1 : Number(row.favorite_b || 0) === 1;

  return {
    id: String(row.id),
    peerId,
    peerName: isSelf ? `${rawPeerName || 'Moi'} (vous)` : rawPeerName || 'Contact StudyCloud',
    peerAvatar,
    peerPhone,
    peerRole: isSelf ? 'vous' : peerRole,
    isSelf,
    unreadCount,
    isFavorite,
    lastMessageText: String(row.last_message_text || ''),
    lastMessageType: String(row.last_message_type || 'text'),
    lastMessageSenderId: String(row.last_message_sender_id || ''),
    lastMessageAt: String(row.last_message_at || row.updated_at || row.created_at || ''),
    productId: String(row.product_id || ''),
    productTitle: String(row.product_title || ''),
    productPrice: String(row.product_price || ''),
    productImage: String(row.product_image || ''),
  };
}

export async function handleClipTokRoutes(
  request: Request,
  url: URL,
  path: string,
  method: string,
  ctx: ClipTokContext
): Promise<Response | null> {
  const { db, bucket, origin, jsonResponse, errorResponse } = ctx;
  if (!db) return null;

  // --------------------------------------------------------------------------
  // 1. SERVIR LES IMAGES CLIPTOK DEPUIS R2 (SÉCURISÉ STRICT)
  // --------------------------------------------------------------------------
  if (path.startsWith('/api/cliptok/media/') && method === 'GET') {
    let key = '';
    try {
      key = decodeURIComponent(path.replace('/api/cliptok/media/', ''));
    } catch {
      return errorResponse('Média invalide', 400, origin);
    }
    if (!key || !key.startsWith('cliptok-media/') || key.includes('..') || key.includes('\\')) {
      return errorResponse('Média invalide', 400, origin);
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
    return new Response(obj.body, { status: 200, headers });
  }

  await ensureClipTokTables(db);

  // --------------------------------------------------------------------------
  // 2. LISTER LES CONVERSATIONS CLIPTOK DE L'UTILISATEUR CONNECTÉ
  // --------------------------------------------------------------------------
  if (path === '/api/cliptok/conversations' && method === 'GET') {
    const actor = await resolveClipTokActor(request, url, ctx);
    if (!actor) return errorResponse('Connexion requise pour accéder à ClipTok.', 401, origin);

    const rowsRes = await db
      .prepare(
        `SELECT * FROM cliptok_conversations
         WHERE participant_a = ? OR participant_b = ?
         ORDER BY datetime(last_message_at) DESC, datetime(updated_at) DESC
         LIMIT 100`
      )
      .bind(actor.userId, actor.userId)
      .all()
      .catch(() => ({ results: [] }));

    const conversations = (rowsRes.results || []).map((row: any) =>
      formatConversationForActor(row, actor.userId)
    );
    const totalUnread = conversations.reduce((sum: number, c: any) => sum + (c.unreadCount || 0), 0);

    return jsonResponse(
      {
        success: true,
        me: {
          id: actor.userId,
          name: actor.userName,
          avatar: actor.userAvatar,
          phone: actor.userPhone,
        },
        totalUnread,
        conversations,
      },
      200,
      origin
    );
  }

  // --------------------------------------------------------------------------
  // 3. RECHERCHER DES CONTACTS / BOUTIQUES / CLIENTS STUDYCLOUD
  // --------------------------------------------------------------------------
  if (path === '/api/cliptok/contacts' && method === 'GET') {
    const actor = await resolveClipTokActor(request, url, ctx);
    if (!actor) return errorResponse('Connexion requise.', 401, origin);

    const q = String(url.searchParams.get('q') || '').trim().toLowerCase();
    const likePattern = `%${q}%`;

    const usersRes = q
      ? await db
          .prepare(
            `SELECT id, name, avatar_url, phone, school, filiere, is_seller, shop_name
             FROM users
             WHERE id != 'default-user'
               AND (LOWER(COALESCE(name, '')) LIKE ? OR LOWER(COALESCE(shop_name, '')) LIKE ? OR LOWER(COALESCE(phone, '')) LIKE ? OR LOWER(COALESCE(email, '')) LIKE ?)
             ORDER BY COALESCE(is_seller, 0) DESC, name ASC
             LIMIT 35`
          )
          .bind(likePattern, likePattern, likePattern, likePattern)
          .all()
          .catch(() => ({ results: [] }))
      : await db
          .prepare(
            `SELECT id, name, avatar_url, phone, school, filiere, is_seller, shop_name
             FROM users
             WHERE id != 'default-user'
             ORDER BY COALESCE(is_seller, 0) DESC, name ASC
             LIMIT 30`
          )
          .all()
          .catch(() => ({ results: [] }));

    const contacts = (usersRes.results || []).map((u: any) => ({
      id: String(u.id),
      name: String(u.shop_name || u.name || 'Utilisateur StudyCloud').trim(),
      ownerName: String(u.name || '').trim(),
      avatar: String(u.avatar_url || '').trim(),
      phone: String(u.phone || '').trim(),
      school: String(u.school || '').trim(),
      filiere: String(u.filiere || '').trim(),
      role: Number(u.is_seller || 0) === 1 || u.shop_name ? 'boutique' : 'client',
      isSelf: String(u.id) === actor.userId,
    }));

    return jsonResponse({ success: true, contacts }, 200, origin);
  }

  // --------------------------------------------------------------------------
  // 4. OUVRIR OU CRÉER UNE CONVERSATION CLIPTOK AVEC UN VENDEUR OU CLIENT
  // --------------------------------------------------------------------------
  if (path === '/api/cliptok/conversations/open' && method === 'POST') {
    let body: any = {};
    try {
      body = await request.json();
    } catch {
      return errorResponse('Corps JSON invalide', 400, origin);
    }

    const actor = await resolveClipTokActor(request, url, ctx, body?.userId);
    if (!actor) return errorResponse('Connexion requise pour démarrer une discussion ClipTok.', 401, origin);

    const targetUserId = String(body?.targetUserId || '').trim();
    if (!targetUserId) {
      return errorResponse('Destinataire manquant.', 400, origin);
    }

    // Enrichir les infos du destinataire depuis la table users si disponibles
    let targetName = String(body?.targetName || '').trim();
    let targetAvatar = String(body?.targetAvatar || '').trim();
    let targetPhone = String(body?.targetPhone || '').trim();
    let targetRole = String(body?.targetRole || 'boutique').trim();

    const targetRow = await db
      .prepare('SELECT id, name, shop_name, avatar_url, phone, is_seller FROM users WHERE id = ? LIMIT 1')
      .bind(targetUserId)
      .first()
      .catch(() => null);

    if (targetRow) {
      targetName = targetName || String(targetRow.shop_name || targetRow.name || 'Contact StudyCloud').trim();
      targetAvatar = targetAvatar || String(targetRow.avatar_url || '').trim();
      targetPhone = targetPhone || String(targetRow.phone || '').trim();
      if (!body?.targetRole) {
        targetRole = Number(targetRow.is_seller || 0) === 1 || targetRow.shop_name ? 'boutique' : 'client';
      }
    }

    const convId = makeDeterministicConversationId(actor.userId, targetUserId);
    const [pA, pB] = [actor.userId, targetUserId].sort();
    const actorIsA = pA === actor.userId;

    const pAName = actorIsA ? actor.userName : targetName || 'Contact StudyCloud';
    const pBName = actorIsA ? targetName || 'Contact StudyCloud' : actor.userName;
    const pAAvatar = actorIsA ? actor.userAvatar : targetAvatar;
    const pBAvatar = actorIsA ? targetAvatar : actor.userAvatar;
    const pAPhone = actorIsA ? actor.userPhone : targetPhone;
    const pBPhone = actorIsA ? targetPhone : actor.userPhone;
    const pARole = actorIsA ? 'client' : targetRole;
    const pBRole = actorIsA ? targetRole : 'client';

    const productId = String(body?.productId || '').trim();
    const productTitle = String(body?.productTitle || '').trim().slice(0, 180);
    const productPrice = String(body?.productPrice || '').trim().slice(0, 60);
    const productImage = String(body?.productImage || '').trim().slice(0, 500);

    const existing = await db
      .prepare('SELECT * FROM cliptok_conversations WHERE id = ? LIMIT 1')
      .bind(convId)
      .first()
      .catch(() => null);

    if (!existing) {
      const nowIso = new Date().toISOString();
      await db
        .prepare(
          `INSERT INTO cliptok_conversations (
            id, participant_a, participant_b,
            participant_a_name, participant_b_name,
            participant_a_avatar, participant_b_avatar,
            participant_a_phone, participant_b_phone,
            participant_a_role, participant_b_role,
            product_id, product_title, product_price, product_image,
            last_message_text, last_message_type, last_message_sender_id, last_message_at,
            unread_a, unread_b, favorite_a, favorite_b, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', 'text', '', ?, 0, 0, 0, 0, ?, ?)`
        )
        .bind(
          convId,
          pA,
          pB,
          pAName,
          pBName,
          pAAvatar,
          pBAvatar,
          pAPhone,
          pBPhone,
          pARole,
          pBRole,
          productId,
          productTitle,
          productPrice,
          productImage,
          nowIso,
          nowIso,
          nowIso
        )
        .run();
    } else {
      // Mettre à jour le produit consulté ou les infos profil fraîchement résolues
      await db
        .prepare(
          `UPDATE cliptok_conversations
           SET participant_a_name = CASE WHEN ? != '' THEN ? ELSE participant_a_name END,
               participant_b_name = CASE WHEN ? != '' THEN ? ELSE participant_b_name END,
               participant_a_avatar = CASE WHEN ? != '' THEN ? ELSE participant_a_avatar END,
               participant_b_avatar = CASE WHEN ? != '' THEN ? ELSE participant_b_avatar END,
               participant_a_phone = CASE WHEN ? != '' THEN ? ELSE participant_a_phone END,
               participant_b_phone = CASE WHEN ? != '' THEN ? ELSE participant_b_phone END,
               product_id = CASE WHEN ? != '' THEN ? ELSE product_id END,
               product_title = CASE WHEN ? != '' THEN ? ELSE product_title END,
               product_price = CASE WHEN ? != '' THEN ? ELSE product_price END,
               product_image = CASE WHEN ? != '' THEN ? ELSE product_image END,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`
        )
        .bind(
          pAName, pAName,
          pBName, pBName,
          pAAvatar, pAAvatar,
          pBAvatar, pBAvatar,
          pAPhone, pAPhone,
          pBPhone, pBPhone,
          productId, productId,
          productTitle, productTitle,
          productPrice, productPrice,
          productImage, productImage,
          convId
        )
        .run();
    }

    const fresh = await db
      .prepare('SELECT * FROM cliptok_conversations WHERE id = ? LIMIT 1')
      .bind(convId)
      .first();

    return jsonResponse(
      {
        success: true,
        conversation: formatConversationForActor(fresh, actor.userId),
      },
      200,
      origin
    );
  }

  // --------------------------------------------------------------------------
  // 5. MESSAGES D'UNE CONVERSATION (GET + MARK AS READ) / ENVOI (POST)
  // --------------------------------------------------------------------------
  const msgMatch = path.match(/^\/api\/cliptok\/conversations\/([^/]+)\/messages$/);
  if (msgMatch) {
    const convId = decodeURIComponent(msgMatch[1]);

    if (method === 'GET') {
      const actor = await resolveClipTokActor(request, url, ctx);
      if (!actor) return errorResponse('Connexion requise.', 401, origin);

      const conv = await db
        .prepare('SELECT * FROM cliptok_conversations WHERE id = ? LIMIT 1')
        .bind(convId)
        .first()
        .catch(() => null);
      if (!conv) return errorResponse('Conversation introuvable.', 404, origin);
      if (String(conv.participant_a) !== actor.userId && String(conv.participant_b) !== actor.userId) {
        return errorResponse('Accès refusé à cette discussion.', 403, origin);
      }

      // Marquer les messages reçus comme lus et remettre le compteur non-lus à 0
      const isA = String(conv.participant_a) === actor.userId;
      await db
        .prepare('UPDATE cliptok_messages SET is_read = 1 WHERE conversation_id = ? AND receiver_id = ? AND is_read = 0')
        .bind(convId, actor.userId)
        .run()
        .catch(() => {});
      await db
        .prepare(
          isA
            ? 'UPDATE cliptok_conversations SET unread_a = 0 WHERE id = ?'
            : 'UPDATE cliptok_conversations SET unread_b = 0 WHERE id = ?'
        )
        .bind(convId)
        .run()
        .catch(() => {});

      const msgsRes = await db
        .prepare(
          `SELECT * FROM cliptok_messages
           WHERE conversation_id = ?
           ORDER BY datetime(created_at) ASC, rowid ASC
           LIMIT 250`
        )
        .bind(convId)
        .all()
        .catch(() => ({ results: [] }));

      return jsonResponse(
        {
          success: true,
          conversation: formatConversationForActor({ ...conv, ...(isA ? { unread_a: 0 } : { unread_b: 0 }) }, actor.userId),
          messages: msgsRes.results || [],
        },
        200,
        origin
      );
    }

    if (method === 'POST') {
      let body: any = {};
      try {
        body = await request.json();
      } catch {
        return errorResponse('Corps JSON invalide', 400, origin);
      }

      const actor = await resolveClipTokActor(request, url, ctx, body?.userId);
      if (!actor) return errorResponse('Connexion requise.', 401, origin);

      const conv = await db
        .prepare('SELECT * FROM cliptok_conversations WHERE id = ? LIMIT 1')
        .bind(convId)
        .first()
        .catch(() => null);
      if (!conv) return errorResponse('Conversation introuvable.', 404, origin);
      if (String(conv.participant_a) !== actor.userId && String(conv.participant_b) !== actor.userId) {
        return errorResponse('Accès refusé à cette discussion.', 403, origin);
      }

      const textBody = String(body?.body || '').trim().slice(0, 4000);
      const imageBase64 = String(body?.imageBase64 || '').trim();
      const imageName = String(body?.imageName || '').trim();
      const productId = String(body?.productId || '').trim();
      const productTitle = String(body?.productTitle || '').trim().slice(0, 180);
      const productPrice = String(body?.productPrice || '').trim().slice(0, 60);
      const productImage = String(body?.productImage || '').trim().slice(0, 500);

      if (!textBody && !imageBase64 && !productTitle) {
        return errorResponse('Votre message ne peut pas être vide.', 400, origin);
      }

      const msgId = `ctm_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
      let imageKey = '';
      let imageUrl = '';
      let messageType: 'text' | 'image' | 'product' = 'text';
      let decodedImage: { bytes: Uint8Array; mimeType: string; ext?: string } | null = null;

      if (imageBase64) {
        if (!bucket) return errorResponse('Stockage images indisponible.', 503, origin);
        const decoded = decodeBase64DataUrl(imageBase64);
        if (!decoded) return errorResponse('Format image invalide.', 400, origin);
        const validation = validateClipTokImage(decoded.bytes, decoded.mimeType, imageName);
        if (!validation.valid) {
          return errorResponse(validation.error || 'Image refusée.', 400, origin);
        }
        decodedImage = { bytes: decoded.bytes, mimeType: validation.mimeType || 'image/jpeg', ext: validation.ext };
      }

      // Contrôle strict du quota de stockage (texte D1 + image R2)
      if (ctx.checkStorageQuota) {
        const textBytes = new TextEncoder().encode(textBody + productTitle + productImage).byteLength;
        const incomingBytes = textBytes + (decodedImage ? decodedImage.bytes.byteLength : 0) + 160;
        const quota = await ctx.checkStorageQuota(actor.userId, incomingBytes);
        if (!quota.allowed) {
          return jsonResponse(
            {
              success: false,
              code: 'STORAGE_LIMIT_EXCEEDED',
              isStorageLimitExceeded: true,
              error: quota.error || "Votre espace de stockage StudyCloud est plein. Libérez de l'espace ou augmentez votre forfait.",
            },
            413,
            origin
          );
        }
      }

      if (decodedImage) {
        imageKey = `cliptok-media/${convId}/${msgId}.${decodedImage.ext || 'jpg'}`;
        await bucket.put(imageKey, decodedImage.bytes, {
          httpMetadata: { contentType: decodedImage.mimeType },
        });
        imageUrl = `${WORKER_PUBLIC_BASE_URL}/api/cliptok/media/${encodeURIComponent(imageKey)}`;
        messageType = 'image';
      } else if (productTitle) {
        messageType = 'product';
      }

      const isA = String(conv.participant_a) === actor.userId;
      const isSelf = String(conv.participant_a) === String(conv.participant_b);
      const receiverId = isA ? String(conv.participant_b) : String(conv.participant_a);
      const nowIso = new Date().toISOString();

      await db
        .prepare(
          `INSERT INTO cliptok_messages (
            id, conversation_id, sender_id, sender_name, receiver_id,
            body, message_type, image_key, image_url,
            product_id, product_title, product_price, product_image,
            is_read, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          msgId,
          convId,
          actor.userId,
          actor.userName,
          receiverId,
          textBody,
          messageType,
          imageKey,
          imageUrl,
          productId,
          productTitle,
          productPrice,
          productImage,
          isSelf ? 1 : 0,
          nowIso
        )
        .run();

      const preview = textBody
        ? textBody.slice(0, 140)
        : messageType === 'image'
        ? '📷 Photo'
        : `🛍️ ${productTitle}`;

      const unreadUpdateSql = isSelf
        ? 'unread_a = 0, unread_b = 0'
        : isA
        ? 'unread_b = COALESCE(unread_b, 0) + 1'
        : 'unread_a = COALESCE(unread_a, 0) + 1';

      await db
        .prepare(
          `UPDATE cliptok_conversations
           SET last_message_text = ?,
               last_message_type = ?,
               last_message_sender_id = ?,
               last_message_at = ?,
               ${unreadUpdateSql},
               updated_at = ?
           WHERE id = ?`
        )
        .bind(preview, messageType, actor.userId, nowIso, nowIso, convId)
        .run();

      // Recalcul temps réel de la consommation de l'expéditeur (D1 + R2)
      if (ctx.recalculateUserStorage) {
        const p = ctx.recalculateUserStorage(actor.userId).catch(() => {});
        if (ctx.waitUntil) ctx.waitUntil(p);
      }

      return jsonResponse(
        {
          success: true,
          message: {
            id: msgId,
            conversation_id: convId,
            sender_id: actor.userId,
            sender_name: actor.userName,
            receiver_id: receiverId,
            body: textBody,
            message_type: messageType,
            image_key: imageKey,
            image_url: imageUrl,
            product_id: productId,
            product_title: productTitle,
            product_price: productPrice,
            product_image: productImage,
            is_read: isSelf ? 1 : 0,
            created_at: nowIso,
          },
        },
        200,
        origin
      );
    }
  }

  // --------------------------------------------------------------------------
  // 6. BASCULER UNE DISCUSSION EN FAVORI
  // --------------------------------------------------------------------------
  const favMatch = path.match(/^\/api\/cliptok\/conversations\/([^/]+)\/favorite$/);
  if (favMatch && method === 'POST') {
    const convId = decodeURIComponent(favMatch[1]);
    const actor = await resolveClipTokActor(request, url, ctx);
    if (!actor) return errorResponse('Connexion requise.', 401, origin);

    const conv = await db
      .prepare('SELECT * FROM cliptok_conversations WHERE id = ? LIMIT 1')
      .bind(convId)
      .first()
      .catch(() => null);
    if (!conv) return errorResponse('Conversation introuvable.', 404, origin);
    if (String(conv.participant_a) !== actor.userId && String(conv.participant_b) !== actor.userId) {
      return errorResponse('Accès refusé.', 403, origin);
    }

    const isA = String(conv.participant_a) === actor.userId;
    const nextFav = (isA ? Number(conv.favorite_a || 0) : Number(conv.favorite_b || 0)) === 1 ? 0 : 1;

    await db
      .prepare(
        isA
          ? 'UPDATE cliptok_conversations SET favorite_a = ? WHERE id = ?'
          : 'UPDATE cliptok_conversations SET favorite_b = ? WHERE id = ?'
      )
      .bind(nextFav, convId)
      .run();

    return jsonResponse({ success: true, isFavorite: nextFav === 1 }, 200, origin);
  }

  return null;
}
