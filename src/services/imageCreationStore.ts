import { StudyCloudAPI } from './api';
import { getCurrentUserId } from './userSync';

/**
 * Enregistre une image générée (ou améliorée) comme création officielle
 * StudyCloud : liée au compte utilisateur (userId) et à la conversation
 * courante, persistée en D1 (saveAiContent + saveAiCreationRecord), mise en
 * cache locale, puis diffusée au menu Création (« Mes Créations ») via les
 * mêmes événements que les autres créations.
 */
export function registerImageCreation(params: {
  id: string;
  userId: string;
  conversationId: string;
  toolType: 'image-generation' | 'infographie-image' | 'image-enhance';
  title: string;
  imageUrl: string;
  prompt: string;
  kind: 'image' | 'infographic' | 'enhance';
  sourceFileName?: string;
  fileId?: string | null;
}): void {
  const resolvedUserId =
    (params.userId && params.userId !== 'default-user' ? params.userId : '') ||
    getCurrentUserId() ||
    (typeof window !== 'undefined'
      ? localStorage.getItem('studycloud_user_id') || localStorage.getItem('unifolder_user_id') || ''
      : '');

  const content = {
    imageUrl: params.imageUrl,
    prompt: params.prompt,
    kind: params.kind,
    sourceFileName: params.sourceFileName,
  };
  const creation: any = {
    id: params.id,
    userId: resolvedUserId || params.userId,
    fileId: params.fileId || undefined,
    conversationId: params.conversationId,
    toolType: params.toolType,
    title: params.title,
    content,
    sourceFileName: params.sourceFileName,
    createdAt: new Date().toISOString(),
    version: 1,
    status: 'ready',
  };
  const creationWithCloudFlag = { ...creation, persistedToCloud: true };

  try {
    const convKey = `studycloud_conv_creations_${params.conversationId}`;
    const convRaw = localStorage.getItem(convKey);
    const convList: any[] = convRaw ? JSON.parse(convRaw) || [] : [];
    localStorage.setItem(convKey, JSON.stringify([creation, ...convList.filter((c: any) => c.id !== creation.id)]));
    const cachedRaw = localStorage.getItem('studycloud_saved_creations_cache');
    const currentList: any[] = cachedRaw ? JSON.parse(cachedRaw) : [];
    const updatedList = [creation, ...(Array.isArray(currentList) ? currentList.filter((c: any) => c.id !== creation.id) : [])].slice(0, 50);
    localStorage.setItem('studycloud_saved_creations_cache', JSON.stringify(updatedList));
    localStorage.setItem('unifolder_ai_history', JSON.stringify(updatedList));
  } catch {}

  StudyCloudAPI.saveAiCreationRecord({
    id: params.id,
    conversationId: params.conversationId,
    type: params.toolType,
    title: params.title,
    content,
  }).catch(() => {});

  if (typeof window === 'undefined') return;
  const dispatchSaved = () => {
    window.dispatchEvent(new CustomEvent('studycloud-creation-saved', { detail: { id: params.id, creation: creationWithCloudFlag } }));
  };
  if (resolvedUserId && resolvedUserId !== 'default-user') {
    StudyCloudAPI.saveAiContent({
      id: params.id,
      userId: resolvedUserId,
      fileId: params.fileId || null,
      conversationId: params.conversationId,
      toolType: params.toolType,
      title: params.title,
      contentJson: content,
      sourceFileName: params.sourceFileName,
      isPinned: false,
    })
      .then(dispatchSaved)
      .catch(() => dispatchSaved());
  } else {
    dispatchSaved();
  }
  window.dispatchEvent(
    new CustomEvent('studycloud-creation-status-changed', { detail: { creationId: params.id, status: 'ready', creation: creationWithCloudFlag } })
  );
  window.dispatchEvent(new CustomEvent('ai-creation-ready', { detail: { creation: creationWithCloudFlag } }));
}
