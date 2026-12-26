/**
 * ============================================================================
 * STUDYCLOUD - SERVICE CLIENT DE MÉMOIRE DE SESSION DOCUMENTAIRE (NOTEBOOKLM)
 * ============================================================================
 * - Indexe automatiquement tout fichier sélectionné ou importé dans la session
 *   de conversation active (extraction locale + envoi au backend D1/R2).
 * - Diffuse l'état temps réel (`extracting` -> `indexing` -> `ready` | `error`)
 *   à AssistantChat et RightMenu.
 * - Restaure la mémoire de session au rechargement (F5) ou changement de
 *   conversation afin que l'IA n'oublie jamais les fichiers déjà étudiés.
 * ============================================================================
 */

import { StudyCloudAPI } from './api';
import {
  extractDocumentDetails,
  isPlaceholderExtractedText,
  resolveImageBase64,
} from './documentTextExtractor';
import { ensureCompactVisualDataUrl } from '../utils/assistantMultimodalExtractor';

export const MAX_CONVERSATION_ATTACHED_FILES = 2;
export const MAX_CONVERSATION_MEMORY_FILES = 20;

export type ClientSessionDocStatus = 'extracting' | 'indexing' | 'ready' | 'error';

export interface ClientSessionDocument {
  id: string;
  conversationId: string;
  fileId: string;
  fileName: string;
  mimeType: string;
  status: ClientSessionDocStatus;
  charCount: number;
  pageCount: number;
  keywords: string[];
  isSelected: boolean;
  errorMessage?: string;
  createdAt?: string;
  updatedAt: string;
}

export interface SessionDocumentsSnapshot {
  conversationId: string;
  documents: ClientSessionDocument[];
  readyDocuments: ClientSessionDocument[];
  processingDocuments: ClientSessionDocument[];
  primaryDocument: ClientSessionDocument | null;
  priorityFileId: string | null;
  isAnyProcessing: boolean;
}

type Listener = (snapshot: SessionDocumentsSnapshot) => void;

const storeByConv = new Map<string, ClientSessionDocument[]>();
const priorityFileByConv = new Map<string, string>();
const extractedTextByKey = new Map<string, string>();
const extractedImagesByKey = new Map<string, Array<{ base64: string; mimeType: string; name?: string }>>();
const listeners = new Set<Listener>();
const inFlightIngest = new Map<string, Promise<ClientSessionDocument | null>>();
let activeConvId = '';

function readPersistedPriorityFileId(conversationId: string): string {
  const clean = String(conversationId || '').trim();
  if (!clean) return '';
  const mem = priorityFileByConv.get(clean);
  if (mem) return mem;
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = String(localStorage.getItem(`studycloud_conv_priority_file_${clean}`) || '').trim();
      if (saved) {
        priorityFileByConv.set(clean, saved);
        return saved;
      }
    }
  } catch {}
  return '';
}

export function getPrioritySessionFileId(conversationId?: string): string {
  const cid = String(conversationId || activeConvId || '').trim();
  if (!cid) return '';
  return readPersistedPriorityFileId(cid);
}

export function setPrioritySessionFileId(conversationId: string, fileId: string | null): void {
  const cleanConv = String(conversationId || '').trim();
  if (!cleanConv) return;
  const cleanFile = String(fileId || '').trim();
  if (cleanFile) {
    priorityFileByConv.set(cleanConv, cleanFile);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(`studycloud_conv_priority_file_${cleanConv}`, cleanFile);
      }
    } catch {}
  } else {
    priorityFileByConv.delete(cleanConv);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(`studycloud_conv_priority_file_${cleanConv}`);
      }
    } catch {}
  }
  notify(cleanConv);
}

export function resolvePrimaryFromList(
  conversationId: string,
  readyDocuments: ClientSessionDocument[]
): ClientSessionDocument | null {
  if (!Array.isArray(readyDocuments) || readyDocuments.length === 0) return null;
  const prioId = readPersistedPriorityFileId(conversationId);
  if (prioId) {
    const byPrio = readyDocuments.find((d) => d.fileId === prioId || d.id === prioId);
    if (byPrio) return byPrio;
  }
  // Sinon, prendre le DERNIER fichier sélectionné (ordre chronologique croissant -> dernier envoyé en tête)
  const selectedReady = readyDocuments.filter((d) => d.isSelected);
  if (selectedReady.length > 0) {
    return selectedReady[selectedReady.length - 1];
  }
  // Sinon, le DERNIER fichier envoyé dans cette conversation
  return readyDocuments[readyDocuments.length - 1];
}

export function getPrimarySessionDocument(conversationId?: string): ClientSessionDocument | null {
  const cid = String(conversationId || activeConvId || '').trim();
  if (!cid) return null;
  return buildSnapshot(cid).primaryDocument;
}

/**
 * Hydrate la mémoire locale `sessionDocumentService` à partir des fichiers persistés
 * dans le Durable Object `CreationAgent` (ex. juste après un F5 ou changement d'appareil),
 * afin que RightMenu, AssistantChat et la barre de fichiers voient immédiatement tous les fichiers liés
 * et cochent automatiquement le fichier principal (prioritaire ou dernier envoyé).
 */
export function hydrateSessionDocumentsFromAgent(
  conversationId: string,
  agentFiles: Array<{
    fileId: string;
    fileName: string;
    mimeType?: string;
    charCount?: number;
    pageCount?: number;
    isPriority?: boolean;
    keywords?: string[];
    addedAt?: number;
    lastUsedAt?: number;
  }>,
  priorityFileId?: string | null
): ClientSessionDocument[] {
  const cleanConv = String(conversationId || '').trim();
  if (!cleanConv || !Array.isArray(agentFiles) || agentFiles.length === 0) {
    return storeByConv.get(cleanConv) || [];
  }
  const current = storeByConv.get(cleanConv) || [];
  const mergedMap = new Map<string, ClientSessionDocument>();
  for (const d of current) {
    const k = String(d.fileId || d.id || '').trim();
    if (k) mergedMap.set(k, d);
  }

  let detectedPrio = String(priorityFileId || '').trim();
  for (let i = 0; i < agentFiles.length; i++) {
    const af = agentFiles[i];
    const fid = String(af?.fileId || '').trim();
    const fname = String(af?.fileName || '').trim();
    if (!fid || !fname) continue;
    if (af.isPriority && !detectedPrio) detectedPrio = fid;
    const addedIso = af.addedAt ? new Date(af.addedAt).toISOString() : new Date(Date.now() - (agentFiles.length - i) * 1000).toISOString();
    const usedIso = af.lastUsedAt ? new Date(af.lastUsedAt).toISOString() : addedIso;
    const prev = mergedMap.get(fid);
    mergedMap.set(fid, {
      id: prev?.id || fid,
      conversationId: cleanConv,
      fileId: fid,
      fileName: fname,
      mimeType: prev?.mimeType || af.mimeType || '',
      status: prev?.status === 'extracting' || prev?.status === 'indexing' ? prev.status : 'ready',
      charCount: Math.max(Number(prev?.charCount || 0), Number(af.charCount || 0)),
      pageCount: Math.max(Number(prev?.pageCount || 0), Number(af.pageCount || 0)),
      keywords: (prev?.keywords && prev.keywords.length > 0) ? prev.keywords : (Array.isArray(af.keywords) ? af.keywords : []),
      isSelected: Boolean(prev?.isSelected || af.isPriority || fid === detectedPrio),
      errorMessage: '',
      createdAt: prev?.createdAt || addedIso,
      updatedAt: usedIso,
    });
  }

  const ordered = sortConversationDocumentsChronologically(Array.from(mergedMap.values())).slice(0, MAX_CONVERSATION_MEMORY_FILES);
  const readyOrdered = ordered.filter((d) => d.status === 'ready');
  // Si aucun prioritaire explicite, le DERNIER fichier envoyé est promu principal par défaut
  const effectivePrio =
    detectedPrio && readyOrdered.some((d) => d.fileId === detectedPrio)
      ? detectedPrio
      : readyOrdered.length > 0
      ? readyOrdered[readyOrdered.length - 1].fileId
      : '';

  if (effectivePrio) {
    priorityFileByConv.set(cleanConv, effectivePrio);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(`studycloud_conv_priority_file_${cleanConv}`, effectivePrio);
      }
    } catch {}
  }

  const normalizedFinal = ordered.map((d) => ({
    ...d,
    isSelected: effectivePrio ? (d.fileId === effectivePrio || d.isSelected) : d.isSelected,
  }));
  storeByConv.set(cleanConv, normalizedFinal);
  notify(cleanConv);
  return normalizedFinal;
}

export function sortConversationDocumentsChronologically(
  docs: ClientSessionDocument[]
): ClientSessionDocument[] {
  const deduped: ClientSessionDocument[] = [];
  const seen = new Set<string>();
  for (const doc of docs || []) {
    if (!doc) continue;
    const key = String(doc.fileId || doc.id || doc.fileName || '').trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    deduped.push(doc);
  }
  return deduped.sort((a, b) => {
    const aTime = Date.parse(a.createdAt || a.updatedAt || '') || 0;
    const bTime = Date.parse(b.createdAt || b.updatedAt || '') || 0;
    if (aTime !== bTime) return aTime - bTime;
    return String(a.fileName || '').localeCompare(String(b.fileName || ''));
  });
}

export function capSessionDocumentsList(
  docs: ClientSessionDocument[],
  preferredIds: string[] = [],
  maxFiles: number = MAX_CONVERSATION_ATTACHED_FILES
): { kept: ClientSessionDocument[]; evicted: ClientSessionDocument[] } {
  const safeMax = Math.max(0, maxFiles);
  const deduped: ClientSessionDocument[] = [];
  const seen = new Set<string>();
  for (const doc of docs || []) {
    if (!doc) continue;
    const key = String(doc.fileId || doc.id || doc.fileName || '').trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    deduped.push(doc);
  }

  const cleanPreferred = preferredIds
    .map((id) => String(id || '').trim())
    .filter(Boolean)
    .slice(0, safeMax);
  const preferredOrder = new Map<string, number>();
  cleanPreferred.forEach((id, idx) => preferredOrder.set(id, idx));

  const getPreferredIndex = (doc: ClientSessionDocument): number => {
    if (doc.fileId && preferredOrder.has(doc.fileId)) return preferredOrder.get(doc.fileId)!;
    if (doc.id && preferredOrder.has(doc.id)) return preferredOrder.get(doc.id)!;
    return -1;
  };

  // Si l'utilisateur a explicitement sélectionné des fichiers (preferredIds),
  // réserver strictement leurs places afin qu'un ancien document désélectionné ne puisse jamais
  // faire dépasser la limite de 2 fichiers pendant l'ingestion du nouveau fichier.
  const reservedSlotsForMissingPreferred = cleanPreferred.filter(
    (pid) => !deduped.some((d) => d.fileId === pid || d.id === pid)
  ).length;
  const effectiveMax = Math.max(0, safeMax - reservedSlotsForMissingPreferred);

  const ranked = [...deduped].sort((a, b) => {
    const aPref = getPreferredIndex(a);
    const bPref = getPreferredIndex(b);
    if (aPref !== -1 && bPref !== -1) return aPref - bPref;
    if (aPref !== -1) return -1;
    if (bPref !== -1) return 1;
    if (a.isSelected !== b.isSelected) return a.isSelected ? -1 : 1;
    const aTime = Date.parse(a.updatedAt || '') || 0;
    const bTime = Date.parse(b.updatedAt || '') || 0;
    return bTime - aTime;
  });

  const kept: ClientSessionDocument[] = [];
  const evicted: ClientSessionDocument[] = [];
  for (const doc of ranked) {
    const isPreferred = getPreferredIndex(doc) !== -1;
    const limit = isPreferred ? safeMax : effectiveMax;
    if (kept.length < limit) {
      kept.push(doc);
    } else {
      evicted.push(doc);
    }
  }
  return { kept, evicted };
}

function cleanupEvictedSessionDocs(
  conversationId: string,
  evicted: ClientSessionDocument[],
  userId?: string
): void {
  if (!conversationId || !Array.isArray(evicted) || evicted.length === 0) return;
  const cleanUser = String(userId || '').trim();
  for (const doc of evicted) {
    const fid = String(doc.fileId || doc.id || '').trim();
    if (!fid) continue;
    extractedTextByKey.delete(`${conversationId}::${fid}`);
    extractedImagesByKey.delete(`${conversationId}::${fid}`);
    if (doc.id && doc.id !== fid) {
      extractedTextByKey.delete(`${conversationId}::${doc.id}`);
      extractedImagesByKey.delete(`${conversationId}::${doc.id}`);
    }
    if (cleanUser && cleanUser !== 'default-user') {
      StudyCloudAPI.deleteSessionDocument(conversationId, fid, cleanUser).catch(() => {});
    }
  }
}

export function getCachedSessionExtractedText(conversationId: string, fileId: string): string {
  return extractedTextByKey.get(`${conversationId}::${fileId}`) || '';
}

export function setCachedSessionExtractedText(conversationId: string, fileId: string, text: string): void {
  const cleanConv = String(conversationId || '').trim();
  const cleanFile = String(fileId || '').trim();
  const cleanText = String(text || '').trim();
  if (!cleanConv || !cleanFile || !cleanText) return;
  extractedTextByKey.set(`${cleanConv}::${cleanFile}`, cleanText);
}

export function markSessionDocumentReadyLocally(params: {
  conversationId: string;
  userId?: string;
  item: any;
  extractedText?: string;
  isSelected?: boolean;
}): ClientSessionDocument | null {
  const cleanConv = String(params.conversationId || '').trim();
  const cleanUser = String(params.userId || '').trim();
  const item = params.item;
  if (!cleanConv || !item) return null;
  const fileId = resolveItemStableFileId(item);
  const fileName = String(item.name || item.title || item.fileName || 'Document').trim();
  if (!fileId || !fileName) return null;
  const cleanText = String(params.extractedText || '').trim();
  if (cleanText) {
    extractedTextByKey.set(`${cleanConv}::${fileId}`, cleanText);
  }
  const existing = getDocumentStatusInSession(cleanConv, item);
  const readyDoc: ClientSessionDocument = {
    id: existing?.id || fileId,
    conversationId: cleanConv,
    fileId,
    fileName,
    mimeType: String(item.type || item.mimeType || existing?.mimeType || ''),
    status: 'ready',
    charCount: Math.max(cleanText.length, existing?.charCount || 0),
    pageCount: Number((item as any)?.pageCount || (item as any)?.totalPages || existing?.pageCount || 0),
    keywords: existing?.keywords || [],
    isSelected: params.isSelected !== false,
    errorMessage: '',
    createdAt: existing?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  upsertLocalDoc(cleanConv, readyDoc, cleanUser);
  if (params.isSelected !== false) {
    setPrioritySessionFileId(cleanConv, fileId);
  }
  return readyDoc;
}

export function getCachedSessionExtractedImages(
  conversationId: string,
  fileId: string
): Array<{ base64: string; mimeType: string; name?: string }> {
  return extractedImagesByKey.get(`${conversationId}::${fileId}`) || [];
}

export function clearSessionDocumentsForConversation(conversationId: string): void {
  const clean = String(conversationId || '').trim();
  if (!clean) return;
  storeByConv.delete(clean);
  priorityFileByConv.delete(clean);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(`studycloud_conv_priority_file_${clean}`);
    }
  } catch {}
  for (const k of Array.from(extractedTextByKey.keys())) {
    if (k.startsWith(`${clean}::`)) extractedTextByKey.delete(k);
  }
  for (const k of Array.from(extractedImagesByKey.keys())) {
    if (k.startsWith(`${clean}::`)) extractedImagesByKey.delete(k);
  }
  notify(clean);
}

function normalizeServerDoc(raw: any, fallbackConvId: string): ClientSessionDocument {
  const statusRaw = String(raw?.status || 'ready');
  const status: ClientSessionDocStatus =
    statusRaw === 'indexing' || statusRaw === 'extracting' || statusRaw === 'error'
      ? statusRaw
      : 'ready';
  const nowIso = new Date().toISOString();
  const createdAt = String(raw?.createdAt || raw?.created_at || raw?.updatedAt || raw?.updated_at || nowIso);
  const updatedAt = String(raw?.updatedAt || raw?.updated_at || createdAt);
  return {
    id: String(raw?.id || raw?.fileId || raw?.file_id || ''),
    conversationId: String(raw?.conversationId || raw?.conversation_id || fallbackConvId),
    fileId: String(raw?.fileId || raw?.file_id || raw?.id || ''),
    fileName: String(raw?.fileName || raw?.file_name || 'Document'),
    mimeType: String(raw?.mimeType || raw?.mime_type || ''),
    status,
    charCount: Number(raw?.charCount ?? raw?.char_count ?? 0),
    pageCount: Number(raw?.pageCount ?? raw?.page_count ?? 0),
    keywords: Array.isArray(raw?.keywords) ? raw.keywords.map((k: any) => String(k)) : [],
    isSelected: raw?.isSelected !== undefined ? Boolean(raw.isSelected) : Number(raw?.is_currently_selected ?? 1) === 1,
    errorMessage: String(raw?.errorMessage || raw?.error_message || ''),
    createdAt,
    updatedAt,
  };
}

function buildSnapshot(conversationId: string): SessionDocumentsSnapshot {
  const docs = sortConversationDocumentsChronologically(
    storeByConv.get(conversationId) || []
  ).slice(0, MAX_CONVERSATION_MEMORY_FILES);
  const readyDocuments = docs.filter((d) => d.status === 'ready');
  const processingDocuments = docs.filter((d) => d.status === 'extracting' || d.status === 'indexing');
  const primaryDocument = resolvePrimaryFromList(conversationId, readyDocuments);
  return {
    conversationId,
    documents: docs,
    readyDocuments,
    processingDocuments,
    primaryDocument,
    priorityFileId: primaryDocument ? primaryDocument.fileId : null,
    isAnyProcessing: processingDocuments.length > 0,
  };
}

function notify(conversationId: string): void {
  const snap = buildSnapshot(conversationId);
  listeners.forEach((fn) => {
    try {
      fn(snap);
    } catch {}
  });
}

function upsertLocalDoc(conversationId: string, doc: ClientSessionDocument, userId?: string): ClientSessionDocument[] {
  const current = storeByConv.get(conversationId) || [];
  const idx = current.findIndex(
    (d) =>
      (doc.fileId && d.fileId === doc.fileId) ||
      (doc.id && d.id === doc.id) ||
      d.fileName.toLowerCase() === doc.fileName.toLowerCase()
  );
  let next: ClientSessionDocument[];
  if (idx >= 0) {
    next = [...current];
    next[idx] = {
      ...next[idx],
      ...doc,
      createdAt: next[idx].createdAt || doc.createdAt || doc.updatedAt,
    };
  } else {
    next = [...current, { ...doc, createdAt: doc.createdAt || doc.updatedAt }];
  }
  const preferred = [doc.fileId || doc.id].filter(Boolean);
  const { kept, evicted } = capSessionDocumentsList(next, preferred, MAX_CONVERSATION_MEMORY_FILES);
  storeByConv.set(conversationId, sortConversationDocumentsChronologically(kept));
  cleanupEvictedSessionDocs(conversationId, evicted, userId);
  notify(conversationId);
  return evicted;
}

export function setActiveSessionConversationId(conversationId: string): void {
  const clean = String(conversationId || '').trim();
  if (clean) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('studycloud_active_conv_id', clean);
      }
    } catch {}
  }
  if (clean && clean !== activeConvId) {
    activeConvId = clean;
    notify(clean);
  }
}

export function getActiveSessionConversationId(): string {
  return activeConvId;
}

export function getSessionDocumentsSnapshot(conversationId?: string): SessionDocumentsSnapshot {
  const cid = String(conversationId || activeConvId || '').trim();
  return buildSnapshot(cid);
}

export function subscribeSessionDocuments(listener: Listener): () => void {
  listeners.add(listener);
  if (activeConvId) {
    try {
      listener(buildSnapshot(activeConvId));
    } catch {}
  }
  return () => {
    listeners.delete(listener);
  };
}

export function resolveItemStableFileId(item: any): string {
  if (!item) return '';
  return String(
    item.id ||
      item.fileId ||
      item.serverFileId ||
      item.r2Key ||
      item.r2_key ||
      item.name ||
      item.title ||
      item.fileName ||
      ''
  ).trim();
}

export function isDocumentReadyInSession(conversationId: string, itemOrFileId: any): boolean {
  if (!conversationId || !itemOrFileId) return false;
  const docs = storeByConv.get(conversationId) || [];
  const targetId = typeof itemOrFileId === 'string' ? itemOrFileId : resolveItemStableFileId(itemOrFileId);
  const targetName =
    typeof itemOrFileId === 'string'
      ? itemOrFileId.toLowerCase()
      : String(itemOrFileId?.name || itemOrFileId?.title || itemOrFileId?.fileName || '').trim().toLowerCase();

  return docs.some(
    (d) =>
      d.status === 'ready' &&
      ((targetId && (d.fileId === targetId || d.id === targetId)) ||
        (targetName && d.fileName.trim().toLowerCase() === targetName))
  );
}

export function getDocumentStatusInSession(
  conversationId: string,
  itemOrFileId: any
): ClientSessionDocument | null {
  if (!conversationId || !itemOrFileId) return null;
  const docs = storeByConv.get(conversationId) || [];
  const targetId = typeof itemOrFileId === 'string' ? itemOrFileId : resolveItemStableFileId(itemOrFileId);
  const targetName =
    typeof itemOrFileId === 'string'
      ? itemOrFileId.toLowerCase()
      : String(itemOrFileId?.name || itemOrFileId?.title || itemOrFileId?.fileName || '').trim().toLowerCase();

  return (
    docs.find(
      (d) =>
        (targetId && (d.fileId === targetId || d.id === targetId)) ||
        (targetName && d.fileName.trim().toLowerCase() === targetName)
    ) || null
  );
}

export async function syncSessionDocumentsFromServer(
  conversationId: string,
  userId: string
): Promise<ClientSessionDocument[]> {
  const cleanConv = String(conversationId || '').trim();
  const cleanUser = String(userId || '').trim();
  if (!cleanConv) return [];
  activeConvId = cleanConv;
  if (!cleanUser || cleanUser === 'default-user') {
    notify(cleanConv);
    return storeByConv.get(cleanConv) || [];
  }

  try {
    const res = await StudyCloudAPI.listSessionDocuments(cleanConv, cleanUser);
    if (res && res.success && Array.isArray(res.data)) {
      const serverDocs = res.data.map((row) => normalizeServerDoc(row, cleanConv));
      const localCurrent = storeByConv.get(cleanConv) || [];
      // Préserver les éléments actuellement en cours d'extraction/indexation locale
      const inProgressLocals = localCurrent.filter(
        (d) =>
          (d.status === 'extracting' || d.status === 'indexing') &&
          !serverDocs.some((s) => s.fileId === d.fileId && s.status === 'ready')
      );
      const merged = [...inProgressLocals, ...serverDocs];
      const { kept, evicted } = capSessionDocumentsList(merged, [], MAX_CONVERSATION_MEMORY_FILES);
      const orderedKept = sortConversationDocumentsChronologically(kept);
      storeByConv.set(cleanConv, orderedKept);
      cleanupEvictedSessionDocs(cleanConv, evicted, cleanUser);
      notify(cleanConv);
      return orderedKept;
    }
  } catch (err) {
    console.warn('[SessionDocService] Erreur syncSessionDocumentsFromServer:', err);
  }
  return storeByConv.get(cleanConv) || [];
}

export async function ingestFileIntoSession(params: {
  conversationId: string;
  userId: string;
  item: any;
  isSelected?: boolean;
  force?: boolean;
}): Promise<ClientSessionDocument | null> {
  const { conversationId, userId, item, isSelected = true, force = false } = params;
  const cleanConv = String(conversationId || '').trim();
  const cleanUser = String(userId || '').trim();
  if (!cleanConv || !item) return null;

  activeConvId = cleanConv;
  const fileId = resolveItemStableFileId(item);
  const fileName = String(item.name || item.title || item.fileName || 'Document').trim();
  if (!fileId || !fileName) return null;

  // Extraction immédiate dès que le Blob local ou l'URL existe — ne plus bloquer en attendant la fin de l'upload R2 !
  const hasLocalBinary = Boolean(item.url || item.blob || item.file || item.id);
  if (item.isUploading && !hasLocalBinary) return null;

  const existing = getDocumentStatusInSession(cleanConv, item);
  if (!force && existing && existing.status === 'ready') {
    if (existing.isSelected !== isSelected) {
      upsertLocalDoc(cleanConv, { ...existing, isSelected }, cleanUser);
    }
    return existing;
  }

  const flightKey = `${cleanConv}::${fileId}`;
  const pending = inFlightIngest.get(flightKey);
  if (pending) return pending;

  const task = (async (): Promise<ClientSessionDocument | null> => {
    const mimeType = String(item.type || item.mimeType || '').trim();
    const r2Key = String(item.r2Key || item.r2_key || '').trim();

    upsertLocalDoc(cleanConv, {
      id: existing?.id || fileId,
      conversationId: cleanConv,
      fileId,
      fileName,
      mimeType,
      status: 'extracting',
      charCount: existing?.charCount || 0,
      pageCount: existing?.pageCount || 0,
      keywords: existing?.keywords || [],
      isSelected,
      errorMessage: '',
      updatedAt: new Date().toISOString(),
    }, cleanUser);

    try {
      // Extraction texte rapide par défaut (avec passe Canvas automatique si PDF scanné pauvre en texte)
      let details = await extractDocumentDetails(item);
      let rawText = isPlaceholderExtractedText(details.textContent)
        ? ''
        : String(details.textContent || '').trim();
      let documentImages = Array.isArray(details.documentImages)
        ? details.documentImages.slice(0, 6)
        : [];
      if (details.fileType === 'pdf' && rawText.length < 20 && documentImages.length === 0) {
        try {
          const visualRetry = await extractDocumentDetails({ ...item, _needsCanvas: true });
          details = visualRetry;
          rawText = isPlaceholderExtractedText(visualRetry.textContent)
            ? ''
            : String(visualRetry.textContent || '').trim();
          documentImages = Array.isArray(visualRetry.documentImages)
            ? visualRetry.documentImages.slice(0, 6)
            : [];
        } catch {}
      }

      let imageBase64 =
        (typeof item?._preparedImage?.base64 === 'string' && item._preparedImage.base64.length > 50
          ? item._preparedImage.base64
          : '') ||
        details.imageBase64 ||
        item.imageBase64 ||
        '';
      if (details.fileType === 'image' && !imageBase64) {
        imageBase64 = await resolveImageBase64(item);
      }
      // Proposition A : toujours normaliser en JPEG propre (< 600 Ko, max 1360px) pour une Vision Cloudflare rapide (2-4s)
      if (imageBase64 && imageBase64.startsWith('data:image/')) {
        const compactImg = await ensureCompactVisualDataUrl(imageBase64, 1360, 600_000);
        if (compactImg && compactImg.length > 50) {
          imageBase64 = compactImg;
          if (typeof item === 'object' && item) {
            item.imageBase64 = compactImg;
            item._preparedImage = { base64: compactImg, mimeType: 'image/jpeg' };
          }
        }
      }
      if (documentImages.length > 0) {
        documentImages = await Promise.all(
          documentImages.map(async (p) => {
            if (!p?.base64 || !p.base64.startsWith('data:image/')) return p;
            const compactPage = await ensureCompactVisualDataUrl(p.base64, 1280, 550_000);
            return { ...p, base64: compactPage, mimeType: 'image/jpeg' };
          })
        );
      }
      const documentBase64 = details.documentBase64 || item.documentBase64 || item.pdfBase64 || '';
      const audioBase64 = details.audioBase64 || item.audioBase64 || '';
      const videoBase64 = details.videoBase64 || item.videoBase64 || '';

      if (rawText) {
        extractedTextByKey.set(`${cleanConv}::${fileId}`, rawText);
      }
      if (documentImages.length > 0) {
        extractedImagesByKey.set(`${cleanConv}::${fileId}`, documentImages);
      }

      const hasExtractableSignal = Boolean(
        rawText.length >= 3 ||
          (imageBase64 && imageBase64.length > 50) ||
          documentImages.length > 0 ||
          (documentBase64 && documentBase64.length > 50) ||
          (audioBase64 && audioBase64.length > 50) ||
          (videoBase64 && videoBase64.length > 50) ||
          (details.fileType === 'video' && Boolean(item.blob || item.url || item.r2Key || item.r2_key))
      );

      if (!hasExtractableSignal) {
        const errDoc: ClientSessionDocument = {
          id: existing?.id || fileId,
          conversationId: cleanConv,
          fileId,
          fileName,
          mimeType,
          status: 'error',
          charCount: 0,
          pageCount: details.totalPages || 0,
          keywords: [],
          isSelected,
          errorMessage:
            "Impossible de lire le contenu de ce fichier. Vérifiez qu'il est bien synchronisé et non protégé.",
          updatedAt: new Date().toISOString(),
        };
        upsertLocalDoc(cleanConv, errDoc, cleanUser);
        return errDoc;
      }

      const buildLocalReadyDoc = (): ClientSessionDocument => ({
        id: existing?.id || fileId,
        conversationId: cleanConv,
        fileId,
        fileName,
        mimeType,
        status: 'ready',
        charCount: rawText.length,
        pageCount: details.totalPages || 0,
        keywords: existing?.keywords || [],
        isSelected,
        errorMessage: '',
        createdAt: existing?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      // Si utilisateur non authentifié ou mode hors-ligne, mémorisation locale prête
      if (!cleanUser || cleanUser === 'default-user' || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
        const localReady = buildLocalReadyDoc();
        upsertLocalDoc(cleanConv, localReady, cleanUser);
        return localReady;
      }

      upsertLocalDoc(cleanConv, {
        id: existing?.id || fileId,
        conversationId: cleanConv,
        fileId,
        fileName,
        mimeType,
        status: 'indexing',
        charCount: rawText.length,
        pageCount: details.totalPages || 0,
        keywords: existing?.keywords || [],
        isSelected,
        errorMessage: '',
        updatedAt: new Date().toISOString(),
      }, cleanUser);

      // Si le média est une vidéo ou un PDF scanné uniquement en Base64 sans texte/images canvas,
      // fournir une description minimale afin que l'endpoint D1 l'accepte sans le marquer "Illisible"
      const fallbackIngestText =
        rawText ||
        (details.fileType === 'video'
          ? `Fichier vidéo prêt pour analyse multimodale : ${fileName}`
          : documentBase64 && documentImages.length === 0
          ? `Document PDF binaire prêt pour lecture directe : ${fileName}`
          : '');

      const res = await StudyCloudAPI.ingestSessionDocument({
        userId: cleanUser,
        conversationId: cleanConv,
        fileId,
        fileName,
        mimeType,
        r2Key,
        extractedText: fallbackIngestText.slice(0, 450_000),
        imageBase64: rawText.length < 180 ? imageBase64 : undefined,
        documentImages: documentImages.length > 0 ? documentImages.slice(0, 4) : undefined,
        audioBase64: rawText.length < 40 ? audioBase64 : undefined,
        pageCount: details.totalPages || 0,
        isSelected,
      }).catch(() => null);

      const hasValidLocalVisual = Boolean(
        (imageBase64 && imageBase64.length > 50) || documentImages.length > 0
      );

      const serverPreview = String(res?.document?.preview || res?.document?.extracted_preview || '').trim();
      if (serverPreview && serverPreview.length >= 20 && !extractedTextByKey.get(`${cleanConv}::${fileId}`)) {
        extractedTextByKey.set(`${cleanConv}::${fileId}`, serverPreview);
      }

      if (res && Array.isArray(res.documents)) {
        const normalized = res.documents.map((d) => {
          const norm = normalizeServerDoc(d, cleanConv);
          // Proposition A : ne JAMAIS bloquer une vraie image compressée en « Illisible » si la pré-OCR a expiré —
          // l'image reste directement lisible par l'IA au moment du message !
          if (hasValidLocalVisual && norm.fileId === fileId && norm.status === 'error') {
            return {
              ...norm,
              status: 'ready' as const,
              errorMessage: '',
            };
          }
          return norm;
        });
        const { kept, evicted } = capSessionDocumentsList(normalized, [fileId], MAX_CONVERSATION_MEMORY_FILES);
        const orderedKept = sortConversationDocumentsChronologically(kept);
        storeByConv.set(cleanConv, orderedKept);
        cleanupEvictedSessionDocs(cleanConv, evicted, cleanUser);
        if (isSelected) {
          priorityFileByConv.set(cleanConv, fileId);
          try {
            if (typeof localStorage !== 'undefined') {
              localStorage.setItem(`studycloud_conv_priority_file_${cleanConv}`, fileId);
            }
          } catch {}
        }
        notify(cleanConv);
        return orderedKept.find((d) => d.fileId === fileId) || (res.document ? normalizeServerDoc(res.document, cleanConv) : null);
      }

      if (res && res.document) {
        const normDoc = normalizeServerDoc(res.document, cleanConv);
        const safeDoc =
          hasValidLocalVisual && normDoc.status === 'error'
            ? { ...normDoc, status: 'ready' as const, errorMessage: '' }
            : normDoc;
        upsertLocalDoc(cleanConv, safeDoc, cleanUser);
        return safeDoc;
      }

      // L'extraction locale a RÉUSSI : ne JAMAIS afficher faussement « Illisible » si l'indexation D1 distante a échoué temporairement
      const gracefulLocalReady = buildLocalReadyDoc();
      upsertLocalDoc(cleanConv, gracefulLocalReady, cleanUser);
      return gracefulLocalReady;
    } catch (err: any) {
      const errDoc: ClientSessionDocument = {
        id: existing?.id || fileId,
        conversationId: cleanConv,
        fileId,
        fileName,
        mimeType,
        status: 'error',
        charCount: 0,
        pageCount: 0,
        keywords: [],
        isSelected,
        errorMessage: err?.message || "Erreur lors de l'analyse du fichier.",
        updatedAt: new Date().toISOString(),
      };
      upsertLocalDoc(cleanConv, errDoc, cleanUser);
      return errDoc;
    } finally {
      inFlightIngest.delete(flightKey);
    }
  })();

  inFlightIngest.set(flightKey, task);
  return task;
}

export async function syncSelectionToServer(
  conversationId: string,
  userId: string,
  selectedFileIds: string[]
): Promise<string[]> {
  const cleanConv = String(conversationId || '').trim();
  const cleanUser = String(userId || '').trim();
  if (!cleanConv) return [];

  const cappedSelectedIds = Array.from(
    new Set(selectedFileIds.map((s) => String(s || '').trim()).filter(Boolean))
  ).slice(0, MAX_CONVERSATION_ATTACHED_FILES);
  const selectedSet = new Set(cappedSelectedIds);
  const evictedIds = new Set<string>();

  const current = storeByConv.get(cleanConv) || [];
  if (current.length > 0) {
    const updated = current.map((d) => ({
      ...d,
      isSelected: selectedSet.has(d.fileId) || selectedSet.has(d.id),
    }));
    const { kept, evicted } = capSessionDocumentsList(updated, cappedSelectedIds, MAX_CONVERSATION_MEMORY_FILES);
    evicted.forEach((d) => {
      const fid = String(d.fileId || d.id || '').trim();
      if (fid) evictedIds.add(fid);
    });
    storeByConv.set(cleanConv, sortConversationDocumentsChronologically(kept));
    cleanupEvictedSessionDocs(cleanConv, evicted, cleanUser);
    notify(cleanConv);
  }

  if (!cleanUser || cleanUser === 'default-user') return Array.from(evictedIds);
  try {
    const res = await StudyCloudAPI.updateSessionDocumentSelection({
      userId: cleanUser,
      conversationId: cleanConv,
      selectedFileIds: cappedSelectedIds,
    });
    if (res && res.success && Array.isArray(res.data)) {
      const localCurrent = storeByConv.get(cleanConv) || [];
      const inProgress = localCurrent.filter((d) => d.status === 'extracting' || d.status === 'indexing');
      const serverDocs = res.data.map((r) => normalizeServerDoc(r, cleanConv));
      const merged = [
        ...inProgress.filter((d) => !serverDocs.some((s) => s.fileId === d.fileId)),
        ...serverDocs,
      ];
      const { kept, evicted } = capSessionDocumentsList(merged, cappedSelectedIds, MAX_CONVERSATION_MEMORY_FILES);
      evicted.forEach((d) => {
        const fid = String(d.fileId || d.id || '').trim();
        if (fid) evictedIds.add(fid);
      });
      storeByConv.set(cleanConv, sortConversationDocumentsChronologically(kept));
      cleanupEvictedSessionDocs(cleanConv, evicted, cleanUser);
      notify(cleanConv);
    }
  } catch {}
  return Array.from(evictedIds);
}

export async function removeSessionDocumentFromMemory(
  conversationId: string,
  docIdOrFileId: string,
  userId: string
): Promise<boolean> {
  const cleanConv = String(conversationId || '').trim();
  const cleanDoc = String(docIdOrFileId || '').trim();
  if (!cleanConv || !cleanDoc) return false;

  const current = storeByConv.get(cleanConv) || [];
  const removed = current.filter((d) => d.id === cleanDoc || d.fileId === cleanDoc);
  const filtered = current.filter((d) => d.id !== cleanDoc && d.fileId !== cleanDoc);
  storeByConv.set(cleanConv, filtered);
  const curPrio = readPersistedPriorityFileId(cleanConv);
  if (curPrio && (curPrio === cleanDoc || removed.some((r) => r.fileId === curPrio || r.id === curPrio))) {
    const readyLeft = filtered.filter((d) => d.status === 'ready');
    const nextPrio = readyLeft.length > 0 ? readyLeft[readyLeft.length - 1].fileId : '';
    if (nextPrio) {
      priorityFileByConv.set(cleanConv, nextPrio);
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(`studycloud_conv_priority_file_${cleanConv}`, nextPrio);
        }
      } catch {}
    } else {
      priorityFileByConv.delete(cleanConv);
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.removeItem(`studycloud_conv_priority_file_${cleanConv}`);
        }
      } catch {}
    }
  }
  extractedTextByKey.delete(`${cleanConv}::${cleanDoc}`);
  extractedImagesByKey.delete(`${cleanConv}::${cleanDoc}`);
  for (const r of removed) {
    if (r.fileId) {
      extractedTextByKey.delete(`${cleanConv}::${r.fileId}`);
      extractedImagesByKey.delete(`${cleanConv}::${r.fileId}`);
    }
    if (r.id) {
      extractedTextByKey.delete(`${cleanConv}::${r.id}`);
      extractedImagesByKey.delete(`${cleanConv}::${r.id}`);
    }
  }
  notify(cleanConv);

  if (!userId || userId === 'default-user') return true;
  try {
    const res = await StudyCloudAPI.deleteSessionDocument(cleanConv, cleanDoc, userId);
    if (res && Array.isArray(res.data)) {
      const normalized = res.data.map((r) => normalizeServerDoc(r, cleanConv));
      const { kept, evicted } = capSessionDocumentsList(normalized, [], MAX_CONVERSATION_MEMORY_FILES);
      storeByConv.set(cleanConv, sortConversationDocumentsChronologically(kept));
      cleanupEvictedSessionDocs(cleanConv, evicted, userId);
      notify(cleanConv);
    }
    return Boolean(res?.success);
  } catch {
    return false;
  }
}
