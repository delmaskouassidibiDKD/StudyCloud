/**
 * ============================================================================
 * STUDYCLOUD - PURGE COMPLÈTE D'UNE CONVERSATION D'ÉTUDE (D1 + R2 + STOCKAGE)
 * ============================================================================
 * Règles produit & sécurité strictes :
 *   1. SUPPRIME TOUTES les données éphémères liées à la conversation :
 *      - `conversations` + `messages` + `ai_reactions` liés aux messages
 *      - `ai_creations` (ombres de chat de cette conversation)
 *      - `conversation_documents` + leurs fichiers texte extraits R2 (`session-docs/{user}/{hash}.txt` si non référencés ailleurs)
 *      - `creation_visual_assets` + TOUS les visuels privés R2 (`users/{user}/creation-visuals/{convId}/...`)
 *      - `ai_document_perceptions` liés à cette conversation
 *      - Caches d'analyse orphelins (`ai_document_ingestions`, `ai_document_blueprints`, `ai_document_section_coverage`)
 *        des documents qui n'existent plus dans aucune autre conversation active de l'utilisateur
 *   2. CONSERVE STRICTEMENT les actifs précieux de l'utilisateur :
 *      - Créations déjà générées (`ai_generated_contents` + `ai_creation_runs`) -> uniquement détachées (`conversation_id = NULL`)
 *      - Fichiers originaux importés (`study_imported_files` + leurs fichiers R2 originaux)
 *      - Historique financier & facturation IA (`payment_transactions`, `ai_usage_logs`, `ai_credit_reservations`, `user_ai_credits`)
 *   3. LIBÈRE IMMÉDIATEMENT le stockage facturé (`user_storage_usage` : octets D1 + R2).
 * ============================================================================
 */

export interface ConversationPurgeSummary {
  found: boolean;
  authorized: boolean;
  conversationId: string;
  userId: string;
  freedD1Bytes: number;
  freedR2Bytes: number;
  freedR2FilesCount: number;
  deletedMessages: number;
  deletedSessionDocs: number;
  deletedVisualR2Keys: number;
  deletedPerceptions: number;
  deletedOrphanCaches: number;
  detachedSavedCreations: number;
}

function sanitizeOwnerSegment(userId: string): string {
  return String(userId || "").replace(/[^a-zA-Z0-9._-]/g, "_");
}

function sanitizeSessionUserSegment(userId: string): string {
  return String(userId || "anon").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 64);
}

export async function purgeConversationEphemeralData(params: {
  db: any;
  bucket: any;
  conversationId: string;
  userId: string;
}): Promise<ConversationPurgeSummary> {
  const { db, bucket, conversationId, userId } = params;
  const base: ConversationPurgeSummary = {
    found: false,
    authorized: false,
    conversationId,
    userId,
    freedD1Bytes: 0,
    freedR2Bytes: 0,
    freedR2FilesCount: 0,
    deletedMessages: 0,
    deletedSessionDocs: 0,
    deletedVisualR2Keys: 0,
    deletedPerceptions: 0,
    deletedOrphanCaches: 0,
    detachedSavedCreations: 0,
  };

  if (!db || !conversationId || !userId || userId === "default-user") {
    return base;
  }

  const ownerRow: any = await db
    .prepare("SELECT user_id, LENGTH(COALESCE(title, '')) AS tLen FROM conversations WHERE id = ? LIMIT 1")
    .bind(conversationId)
    .first()
    .catch(() => null);

  if (!ownerRow) {
    return { ...base, found: false, authorized: true };
  }
  if (!ownerRow.user_id || String(ownerRow.user_id) !== userId) {
    return { ...base, found: true, authorized: false };
  }

  base.found = true;
  base.authorized = true;

  // 1. Inventaire D1 & R2 avant suppression pour libérer le quota facturé avec précision
  const [msgBytesRow, creaBytesRow, percBytesRow, sessionDocRowsRes, visualRowsRes]: any[] = await Promise.all([
    db
      .prepare(
        "SELECT COUNT(*) AS cnt, COALESCE(SUM(LENGTH(COALESCE(content, '')) + LENGTH(COALESCE(metadata, ''))), 0) AS bytes FROM messages WHERE conversation_id = ?"
      )
      .bind(conversationId)
      .first()
      .catch(() => ({ cnt: 0, bytes: 0 })),
    db
      .prepare(
        "SELECT COUNT(*) AS cnt, COALESCE(SUM(LENGTH(COALESCE(content, '')) + LENGTH(COALESCE(title, ''))), 0) AS bytes FROM ai_creations WHERE conversation_id = ?"
      )
      .bind(conversationId)
      .first()
      .catch(() => ({ cnt: 0, bytes: 0 })),
    db
      .prepare(
        "SELECT COUNT(*) AS cnt, COALESCE(SUM(LENGTH(COALESCE(perception_report, '')) + LENGTH(COALESCE(file_name, '')) + LENGTH(COALESCE(file_signature, ''))), 0) AS bytes FROM ai_document_perceptions WHERE user_id = ? AND conversation_id = ?"
      )
      .bind(userId, conversationId)
      .first()
      .catch(() => ({ cnt: 0, bytes: 0 })),
    db
      .prepare(
        "SELECT file_name, extracted_text_r2_key, char_count, LENGTH(COALESCE(file_name, '')) + LENGTH(COALESCE(extracted_preview, '')) + LENGTH(COALESCE(keywords_json, '')) + LENGTH(COALESCE(extracted_text_r2_key, '')) AS metaBytes FROM conversation_documents WHERE conversation_id = ? AND user_id = ?"
      )
      .bind(conversationId, userId)
      .all()
      .catch(() => ({ results: [] })),
    db
      .prepare(
        "SELECT r2_key, size_bytes, LENGTH(COALESCE(r2_key, '')) + LENGTH(COALESCE(conversation_id, '')) + LENGTH(COALESCE(file_id, '')) AS metaBytes FROM creation_visual_assets WHERE conversation_id = ? AND user_id = ?"
      )
      .bind(conversationId, userId)
      .all()
      .catch(() => ({ results: [] })),
  ]);

  const sessionDocs: any[] = Array.isArray(sessionDocRowsRes?.results) ? sessionDocRowsRes.results : [];
  const visualRows: any[] = Array.isArray(visualRowsRes?.results) ? visualRowsRes.results : [];

  base.deletedMessages = Number(msgBytesRow?.cnt || 0);
  base.deletedPerceptions = Number(percBytesRow?.cnt || 0);
  base.deletedSessionDocs = sessionDocs.length;

  let freedD1Bytes =
    Number(ownerRow?.tLen || 0) +
    160 +
    Number(msgBytesRow?.bytes || 0) +
    Number(msgBytesRow?.cnt || 0) * 160 +
    Number(creaBytesRow?.bytes || 0) +
    Number(creaBytesRow?.cnt || 0) * 160 +
    Number(percBytesRow?.bytes || 0) +
    Number(percBytesRow?.cnt || 0) * 160;

  for (const sd of sessionDocs) {
    freedD1Bytes += Number(sd?.metaBytes || 0) + 160;
  }
  for (const vr of visualRows) {
    freedD1Bytes += Number(vr?.metaBytes || 0) + 160;
  }

  let freedR2Bytes = 0;
  let freedR2FilesCount = 0;

  // 2. Collecte & purge R2 des visuels privés de cette conversation (strictement scopés `users/{safeOwner}/creation-visuals/`)
  const safeOwner = sanitizeOwnerSegment(userId);
  const safeConv = conversationId.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80);
  const ownerVisualsRoot = `users/${safeOwner}/creation-visuals/`;
  const convVisualsPrefix = `${ownerVisualsRoot}${safeConv}/`;
  const visualKeySizeMap = new Map<string, number>();

  for (const vr of visualRows) {
    const key = String(vr?.r2_key || "").trim();
    if (key && key.startsWith(ownerVisualsRoot)) {
      visualKeySizeMap.set(key, Math.max(0, Number(vr?.size_bytes || 0)));
    }
  }

  if (bucket && typeof bucket.list === "function") {
    try {
      let cursor: string | undefined;
      for (let page = 0; page < 5; page++) {
        const listed: any = await bucket
          .list({ prefix: convVisualsPrefix, limit: 200, ...(cursor ? { cursor } : {}) })
          .catch(() => null);
        const objs = Array.isArray(listed?.objects) ? listed.objects : [];
        for (const o of objs) {
          const k = String(o?.key || "").trim();
          if (k && k.startsWith(ownerVisualsRoot)) {
            const prev = visualKeySizeMap.get(k) || 0;
            visualKeySizeMap.set(k, Math.max(prev, Number(o?.size || 0)));
          }
        }
        if (!listed?.truncated || !listed?.cursor) break;
        cursor = String(listed.cursor);
      }
    } catch {}
  }

  if (bucket && typeof bucket.delete === "function" && visualKeySizeMap.size > 0) {
    const keysToDelete = Array.from(visualKeySizeMap.keys());
    await Promise.allSettled(keysToDelete.map((k) => bucket.delete(k).catch(() => {})));
    base.deletedVisualR2Keys = keysToDelete.length;
    freedR2FilesCount += keysToDelete.length;
    for (const sz of visualKeySizeMap.values()) {
      freedR2Bytes += sz;
    }
  }

  // 3. Suppression D1 des données de la conversation + détachement SÛR des créations sauvegardées (`ai_generated_contents`)
  await db
    .prepare(
      "DELETE FROM ai_reactions WHERE user_id = ? AND content_id IN (SELECT id FROM messages WHERE conversation_id = ?)"
    )
    .bind(userId, conversationId)
    .run()
    .catch(() => {});

  const detachRes: any = await db
    .prepare("UPDATE ai_generated_contents SET conversation_id = NULL WHERE conversation_id = ? AND user_id = ?")
    .bind(conversationId, userId)
    .run()
    .catch(() => null);
  base.detachedSavedCreations = Number(detachRes?.meta?.changes || 0);

  await Promise.all([
    db.prepare("DELETE FROM messages WHERE conversation_id = ?").bind(conversationId).run().catch(() => {}),
    db.prepare("DELETE FROM ai_creations WHERE conversation_id = ?").bind(conversationId).run().catch(() => {}),
    db
      .prepare("DELETE FROM ai_document_perceptions WHERE user_id = ? AND conversation_id = ?")
      .bind(userId, conversationId)
      .run()
      .catch(() => {}),
    db
      .prepare("DELETE FROM creation_visual_assets WHERE user_id = ? AND conversation_id = ?")
      .bind(userId, conversationId)
      .run()
      .catch(() => {}),
    db
      .prepare("DELETE FROM conversation_documents WHERE conversation_id = ? AND user_id = ?")
      .bind(conversationId, userId)
      .run()
      .catch(() => {}),
    db
      .prepare("DELETE FROM conversations WHERE id = ? AND user_id = ?")
      .bind(conversationId, userId)
      .run()
      .catch(() => {}),
  ]);

  // 4. Purge R2 des textes extraits de session (`session-docs/{safeUser}/{hash}.txt`) uniquement si aucune autre conversation ne les référence
  const safeSessionPrefix = `session-docs/${sanitizeSessionUserSegment(userId)}/`;
  const sessionKeyMap = new Map<string, number>();
  for (const sd of sessionDocs) {
    const key = String(sd?.extracted_text_r2_key || "").trim();
    if (key && key.startsWith(safeSessionPrefix)) {
      const prev = sessionKeyMap.get(key) || 0;
      sessionKeyMap.set(key, Math.max(prev, Number(sd?.char_count || 0)));
    }
  }
  if (bucket && typeof bucket.delete === "function" && sessionKeyMap.size > 0) {
    for (const [key, approxBytes] of sessionKeyMap.entries()) {
      const refRow: any = await db
        .prepare("SELECT COUNT(*) AS cnt FROM conversation_documents WHERE extracted_text_r2_key = ?")
        .bind(key)
        .first()
        .catch(() => ({ cnt: 1 }));
      if (Number(refRow?.cnt || 0) === 0) {
        await bucket.delete(key).catch(() => {});
        freedR2Bytes += approxBytes;
      }
    }
  }

  // 5. Nettoyage des caches d'analyse orphelins (`ai_document_ingestions`, `ai_document_blueprints`, `ai_document_section_coverage`)
  //    pour les documents qui n'appartiennent plus à aucune autre conversation active de cet utilisateur.
  const deletedDocNames = Array.from(
    new Set(
      sessionDocs
        .map((sd) => String(sd?.file_name || "").trim().toLowerCase())
        .filter((n) => n.length >= 2)
    )
  );

  const [remainingDocsRes, remainingConvsRow]: any[] = await Promise.all([
    db
      .prepare("SELECT DISTINCT LOWER(TRIM(file_name)) AS normName FROM conversation_documents WHERE user_id = ?")
      .bind(userId)
      .all()
      .catch(() => ({ results: [] })),
    db
      .prepare("SELECT COUNT(*) AS cnt FROM conversations WHERE user_id = ?")
      .bind(userId)
      .first()
      .catch(() => ({ cnt: 1 })),
  ]);

  const stillReferencedNames = new Set<string>(
    Array.isArray(remainingDocsRes?.results)
      ? remainingDocsRes.results.map((r: any) => String(r?.normName || "").trim()).filter(Boolean)
      : []
  );
  const orphanDocNames = deletedDocNames.filter((n) => !stillReferencedNames.has(n));

  for (const normDocName of orphanDocNames) {
    const [ingStat, bpStat, covStat]: any[] = await Promise.all([
      db
        .prepare(
          "SELECT COUNT(*) AS cnt, COALESCE(SUM(LENGTH(COALESCE(doc_name, '')) + LENGTH(COALESCE(vision_ocr_text, '')) + LENGTH(COALESCE(blueprint_json, ''))), 0) AS bytes FROM ai_document_ingestions WHERE owner_user_id = ? AND LOWER(TRIM(doc_name)) = ?"
        )
        .bind(userId, normDocName)
        .first()
        .catch(() => ({ cnt: 0, bytes: 0 })),
      db
        .prepare(
          "SELECT COUNT(*) AS cnt, COALESCE(SUM(LENGTH(COALESCE(doc_name, '')) + LENGTH(COALESCE(blueprint_json, '')) + LENGTH(COALESCE(model_used, ''))), 0) AS bytes FROM ai_document_blueprints WHERE user_id = ? AND LOWER(TRIM(doc_name)) = ?"
        )
        .bind(userId, normDocName)
        .first()
        .catch(() => ({ cnt: 0, bytes: 0 })),
      db
        .prepare(
          "SELECT COUNT(*) AS cnt, COALESCE(SUM(LENGTH(COALESCE(doc_name, '')) + LENGTH(COALESCE(covered_parts_json, '')) + LENGTH(COALESCE(used_styles_json, '')) + LENGTH(COALESCE(covered_concepts_json, ''))), 0) AS bytes FROM ai_document_section_coverage WHERE user_id = ? AND LOWER(TRIM(doc_name)) = ?"
        )
        .bind(userId, normDocName)
        .first()
        .catch(() => ({ cnt: 0, bytes: 0 })),
    ]);

    const cacheCount =
      Number(ingStat?.cnt || 0) + Number(bpStat?.cnt || 0) + Number(covStat?.cnt || 0);
    if (cacheCount > 0) {
      base.deletedOrphanCaches += cacheCount;
      freedD1Bytes +=
        Number(ingStat?.bytes || 0) +
        Number(bpStat?.bytes || 0) +
        Number(covStat?.bytes || 0) +
        cacheCount * 160;
      await Promise.all([
        db
          .prepare("DELETE FROM ai_document_ingestions WHERE owner_user_id = ? AND LOWER(TRIM(doc_name)) = ?")
          .bind(userId, normDocName)
          .run()
          .catch(() => {}),
        db
          .prepare("DELETE FROM ai_document_blueprints WHERE user_id = ? AND LOWER(TRIM(doc_name)) = ?")
          .bind(userId, normDocName)
          .run()
          .catch(() => {}),
        db
          .prepare("DELETE FROM ai_document_section_coverage WHERE user_id = ? AND LOWER(TRIM(doc_name)) = ?")
          .bind(userId, normDocName)
          .run()
          .catch(() => {}),
      ]);
    }
  }

  // Si l'utilisateur n'a plus AUCUNE conversation active, purger aussi tout cache d'analyse orphelin résiduel
  if (Number(remainingConvsRow?.cnt || 0) === 0 && stillReferencedNames.size === 0) {
    const [ingRem, bpRem, covRem]: any[] = await Promise.all([
      db
        .prepare(
          "SELECT COUNT(*) AS cnt, COALESCE(SUM(LENGTH(COALESCE(doc_name, '')) + LENGTH(COALESCE(vision_ocr_text, '')) + LENGTH(COALESCE(blueprint_json, ''))), 0) AS bytes FROM ai_document_ingestions WHERE owner_user_id = ?"
        )
        .bind(userId)
        .first()
        .catch(() => ({ cnt: 0, bytes: 0 })),
      db
        .prepare(
          "SELECT COUNT(*) AS cnt, COALESCE(SUM(LENGTH(COALESCE(doc_name, '')) + LENGTH(COALESCE(blueprint_json, '')) + LENGTH(COALESCE(model_used, ''))), 0) AS bytes FROM ai_document_blueprints WHERE user_id = ?"
        )
        .bind(userId)
        .first()
        .catch(() => ({ cnt: 0, bytes: 0 })),
      db
        .prepare(
          "SELECT COUNT(*) AS cnt, COALESCE(SUM(LENGTH(COALESCE(doc_name, '')) + LENGTH(COALESCE(covered_parts_json, '')) + LENGTH(COALESCE(used_styles_json, '')) + LENGTH(COALESCE(covered_concepts_json, ''))), 0) AS bytes FROM ai_document_section_coverage WHERE user_id = ?"
        )
        .bind(userId)
        .first()
        .catch(() => ({ cnt: 0, bytes: 0 })),
    ]);
    const remCount = Number(ingRem?.cnt || 0) + Number(bpRem?.cnt || 0) + Number(covRem?.cnt || 0);
    if (remCount > 0) {
      base.deletedOrphanCaches += remCount;
      freedD1Bytes +=
        Number(ingRem?.bytes || 0) +
        Number(bpRem?.bytes || 0) +
        Number(covRem?.bytes || 0) +
        remCount * 160;
      await Promise.all([
        db.prepare("DELETE FROM ai_document_ingestions WHERE owner_user_id = ?").bind(userId).run().catch(() => {}),
        db.prepare("DELETE FROM ai_document_blueprints WHERE user_id = ?").bind(userId).run().catch(() => {}),
        db.prepare("DELETE FROM ai_document_section_coverage WHERE user_id = ?").bind(userId).run().catch(() => {}),
      ]);
    }
  }

  base.freedD1Bytes = Math.max(0, Math.round(freedD1Bytes));
  base.freedR2Bytes = Math.max(0, Math.round(freedR2Bytes));
  base.freedR2FilesCount = Math.max(0, freedR2FilesCount);

  // 6. Libération immédiate du quota facturé D1 + R2 dans `user_storage_usage`
  if (base.freedD1Bytes > 0 || base.freedR2Bytes > 0 || base.freedR2FilesCount > 0) {
    await db
      .prepare(`
        UPDATE user_storage_usage
        SET
          total_d1_database_bytes = MAX(1024, COALESCE(total_d1_database_bytes, 0) - ?),
          total_r2_compressed_bytes = MAX(0, COALESCE(total_r2_compressed_bytes, 0) - ?),
          total_original_bytes = MAX(0, COALESCE(total_original_bytes, 0) - ?),
          total_files_count = MAX(0, COALESCE(total_files_count, 0) - ?),
          updated_at = CURRENT_TIMESTAMP
        WHERE user_id = ?
      `)
      .bind(base.freedD1Bytes, base.freedR2Bytes, base.freedR2Bytes, base.freedR2FilesCount, userId)
      .run()
      .catch(() => {});
  }

  return base;
}
