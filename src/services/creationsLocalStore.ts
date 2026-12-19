/**
 * Stockage local résilient pour les créations IA (StudyCloud) :
 * - IndexedDB : stocke les contenus complets (QCM, cartes mentales, infographies, résumés)
 *   sans jamais saturer la limite ~5 Mo de localStorage.
 * - localStorage : ne conserve qu'un résumé léger de métadonnées (< 30 Ko)
 *   pour un affichage instantané au démarrage sans risque de QuotaExceededError.
 */

const IDB_NAME = 'studycloud_creations_idb_v1';
const IDB_STORE = 'creations';
const IDB_VERSION = 1;
const MAX_IDB_ITEMS = 150;
const MAX_SUMMARY_ITEMS = 60;
const MAX_LOCALSTORAGE_ACTIVE_BYTES = 180_000;

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openCreationsDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = window.indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          const store = db.createObjectStore(IDB_STORE, { keyPath: 'id' });
          store.createIndex('savedAt', 'savedAt', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

/**
 * Produit un résumé léger (sans payload JSON volumineux ni base64)
 * sûr pour localStorage même avec des dizaines de créations riches.
 */
export function toLightweightCreationSummary(item: any): any {
  if (!item || typeof item !== 'object') return item;
  const hasContent = Boolean(item.content || item.data || item.content_json || item.contentJson);
  return {
    id: item.id,
    userId: item.userId || item.user_id,
    conversationId: item.conversationId || item.conversation_id,
    fileId: item.fileId || item.file_id || null,
    title: item.title,
    toolType: item.toolType || item.tool_type || item.type,
    type: item.type || item.toolType || item.tool_type,
    status: item.status || 'ready',
    stage: item.stage,
    progressPercent: item.progressPercent,
    progressText: item.progressText,
    errorText: item.errorText,
    tokens: item.tokens,
    credits: item.credits,
    sourceFileName: item.sourceFileName || item.source_file_name,
    isPinned: Boolean(item.isPinned || item.is_pinned),
    createdAt: item.createdAt || item.created_at,
    updatedAt: item.updatedAt || item.updated_at,
    hasCachedPayload: hasContent || Boolean(item.hasCachedPayload),
    content: null,
    data: null,
  };
}

/**
 * Enregistre une liste de créations complètes dans IndexedDB (asynchrone, non bloquant)
 * et purge les plus anciennes au-delà de MAX_IDB_ITEMS.
 */
export async function saveCreationsToIdb(items: any[]): Promise<void> {
  if (!Array.isArray(items) || items.length === 0) return;
  const db = await openCreationsDb();
  if (!db) return;

  const payloads = items.filter(
    (it) => it && it.id && (it.content || it.data || it.content_json || it.contentJson)
  );
  if (payloads.length === 0) return;

  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      const now = Date.now();
      for (let i = 0; i < payloads.length; i++) {
        const it = payloads[i];
        store.put({
          ...it,
          id: String(it.id),
          savedAt: now - i,
        });
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });

    // Nettoyage opportuniste si la base dépasse MAX_IDB_ITEMS
    const txPrune = db.transaction(IDB_STORE, 'readwrite');
    const storePrune = txPrune.objectStore(IDB_STORE);
    const countReq = storePrune.count();
    countReq.onsuccess = () => {
      const total = countReq.result || 0;
      if (total <= MAX_IDB_ITEMS) return;
      const toRemove = total - MAX_IDB_ITEMS;
      let removed = 0;
      const idx = storePrune.index('savedAt');
      const cursorReq = idx.openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor && removed < toRemove) {
          storePrune.delete(cursor.primaryKey);
          removed++;
          cursor.continue();
        }
      };
    };
  } catch {
    // Ignorer silencieusement en mode navigation privée stricte
  }
}

/**
 * Récupère le contenu complet d'une création depuis IndexedDB par son ID,
 * en vérifiant strictement qu'elle appartient à l'utilisateur connecté.
 */
export async function getCreationFromIdb(id: string, activeUid?: string | null): Promise<any | null> {
  if (!id) return null;
  const db = await openCreationsDb();
  if (!db) return null;

  return new Promise<any | null>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(String(id));
      req.onsuccess = () => {
        const rec = req.result || null;
        if (!rec) return resolve(null);
        const owner = rec.userId || rec.user_id || null;
        if (activeUid && owner && String(owner) !== String(activeUid)) {
          return resolve(null);
        }
        resolve(rec);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Supprime une création d'IndexedDB lors de la suppression par l'étudiant.
 */
export async function deleteCreationFromIdb(id: string): Promise<void> {
  if (!id) return;
  const db = await openCreationsDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(String(id));
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {}
}

/**
 * Purge complète des créations locales (IndexedDB + clés localStorage)
 * lors d'une déconnexion ou d'un changement de compte pour garantir zéro fuite entre comptes.
 */
export async function clearCreationsLocalCache(): Promise<void> {
  try {
    localStorage.removeItem('studycloud_saved_creations_cache');
    localStorage.removeItem('unifolder_ai_history');
    localStorage.removeItem('studycloud_active_creation');
    localStorage.removeItem('studycloud_conversations_cache');
  } catch {}
  const db = await openCreationsDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch {}
}

/**
 * Écrit les résumés légers dans localStorage (toujours < 30 Ko) et les contenus complets dans IndexedDB.
 */
export function persistCreationsHybrid(cacheKey: string, items: any[], activeUid?: string | null): void {
  const trimmed = (Array.isArray(items) ? items.slice(0, MAX_SUMMARY_ITEMS) : []).map((it) =>
    activeUid && it && !it.userId ? { ...it, userId: activeUid } : it
  );

  // 1. Contenus complets -> IndexedDB (asynchrone, capacité dizaines de Mo)
  void saveCreationsToIdb(trimmed);

  // 2. Résumés légers uniquement -> localStorage (zéro risque de dépassement 5 Mo)
  try {
    const summaries = trimmed.map(toLightweightCreationSummary);
    localStorage.setItem(cacheKey, JSON.stringify(summaries));
    // Purger l'ancien doublon volumineux qui doublait la consommation localStorage
    if (localStorage.getItem('unifolder_ai_history')) {
      localStorage.removeItem('unifolder_ai_history');
    }
  } catch (err) {
    // Secours ultime : réduire à 20 résumés si localStorage est déjà presque plein par d'autres apps
    try {
      const tiny = trimmed.slice(0, 20).map(toLightweightCreationSummary);
      localStorage.setItem(cacheKey, JSON.stringify(tiny));
    } catch {
      console.warn('[creationsLocalStore] localStorage saturé, bascule IndexedDB uniquement:', err);
    }
  }
}

/**
 * Persiste la création actuellement ouverte de façon sûre (IndexedDB + localStorage borné).
 */
export function persistActiveCreationSafe(creation: any | null): void {
  try {
    if (!creation) {
      localStorage.removeItem('studycloud_active_creation');
      return;
    }
    void saveCreationsToIdb([creation]);
    const serialized = JSON.stringify(creation);
    if (serialized.length <= MAX_LOCALSTORAGE_ACTIVE_BYTES) {
      localStorage.setItem('studycloud_active_creation', serialized);
    } else {
      localStorage.setItem(
        'studycloud_active_creation',
        JSON.stringify(toLightweightCreationSummary(creation))
      );
    }
  } catch {
    try {
      if (creation) {
        localStorage.setItem(
          'studycloud_active_creation',
          JSON.stringify(toLightweightCreationSummary(creation))
        );
      }
    } catch {}
  }
}
