/**
 * Gestionnaire en mémoire (durée de session StudyCloud) pour les tâches IA en arrière-plan
 * dans MaintPro et Axio, avec isolation stricte par compte utilisateur.
 *
 * Comportement garanti :
 * 1. Chaque compte utilisateur dispose de son propre espace isolé (clé liée à l'ID utilisateur).
 * 2. Tout changement de compte ou déconnexion purge instantanément toute la mémoire IA.
 * 3. Les requêtes IA continuent de tourner même si l'utilisateur change de menu ou de conversation
 *    au sein de son propre compte.
 * 4. Une réponse tardive d'un ancien compte ne peut jamais écrire dans la session du nouveau compte.
 */

export interface AiRunningTask {
  convKey: string;
  label: string;
  startedAt: number;
  tempUserId: string;
  draftTitle: string;
}

export interface AiConvError {
  message: string;
  isInsufficientCredits?: boolean;
  isBillingBlocked?: boolean;
  restorePrompt?: string;
}

export interface AiScopeState<TConv, TMsg> {
  activeConvKey: string | null;
  conversations: TConv[];
  conversationsLoaded: boolean;
  messagesByConv: Record<string, TMsg[]>;
  runningByConv: Record<string, AiRunningTask>;
  errorByConv: Record<string, AiConvError | null>;
  actionStatesByMsg: Record<string, any>;
  dismissedActionsByMsg: Record<string, boolean>;
  selectedModelId: string;
}

type Listener = () => void;

const scopes = new Map<string, AiScopeState<any, any>>();
const listenersByScope = new Map<string, Set<Listener>>();
const sessionSections = new Map<string, string>();
let activeOwnerUserId: string | null = null;

/**
 * Retourne l'identifiant du compte utilisateur actuellement authentifié dans la session navigateur.
 */
export function getActiveSessionUserId(): string {
  if (typeof localStorage === 'undefined') return 'anon';
  try {
    const rawUser = localStorage.getItem('sc_auth_user');
    if (rawUser) {
      const parsed = JSON.parse(rawUser);
      if (parsed && parsed.id) return String(parsed.id);
    }
  } catch {}
  try {
    const uid =
      localStorage.getItem('unifolder_user_id') ||
      localStorage.getItem('studycloud_user_id') ||
      '';
    if (uid && uid.trim()) return uid.trim();
  } catch {}
  return 'anon';
}

/**
 * Purge complètement l'état en mémoire des conversations/tâches IA lors d'une déconnexion
 * ou d'un changement de compte utilisateur.
 */
export function resetAiSessionStore(): void {
  scopes.clear();
  sessionSections.clear();
  activeOwnerUserId = null;
  for (const [, set] of Array.from(listenersByScope.entries())) {
    for (const fn of Array.from(set)) {
      try {
        fn();
      } catch {}
    }
  }
}

/**
 * Garantit qu'aucune donnée résiduelle d'un compte précédent ne subsiste si l'utilisateur a changé.
 */
function ensureSessionOwnerSync(): string {
  const currentUid = getActiveSessionUserId();
  if (activeOwnerUserId !== null && activeOwnerUserId !== currentUid) {
    scopes.clear();
    sessionSections.clear();
  }
  activeOwnerUserId = currentUid;
  return currentUid;
}

function isForeignScopedKey(scopeKey: string, currentUid: string): boolean {
  const idx = scopeKey.indexOf('::uid:');
  if (idx < 0) return false;
  const embeddedUid = scopeKey.slice(idx + 6).trim();
  return Boolean(embeddedUid && embeddedUid !== currentUid);
}

export function buildUserScopedAiKey(baseKey: string, explicitUserId?: string | null): string {
  const uid = String(explicitUserId || '').trim() || getActiveSessionUserId();
  return `${baseKey}::uid:${uid}`;
}

export function getSessionAppSection(appKey: string): string | null {
  ensureSessionOwnerSync();
  return sessionSections.get(appKey) || null;
}

export function setSessionAppSection(appKey: string, section: string): void {
  const currentUid = ensureSessionOwnerSync();
  if (!appKey || !section || isForeignScopedKey(appKey, currentUid)) return;
  sessionSections.set(appKey, section);
}

export function getRunningTaskCount(scopeKey: string): number {
  const currentUid = ensureSessionOwnerSync();
  if (isForeignScopedKey(scopeKey, currentUid)) return 0;
  const state = scopes.get(scopeKey);
  if (!state) return 0;
  return Object.keys(state.runningByConv).length;
}

function createEmptyScope<TConv, TMsg>(): AiScopeState<TConv, TMsg> {
  return {
    activeConvKey: null,
    conversations: [],
    conversationsLoaded: false,
    messagesByConv: {},
    runningByConv: {},
    errorByConv: {},
    actionStatesByMsg: {},
    dismissedActionsByMsg: {},
    selectedModelId: '',
  };
}

export function getAiScopeState<TConv, TMsg>(scopeKey: string): AiScopeState<TConv, TMsg> {
  const currentUid = ensureSessionOwnerSync();
  if (isForeignScopedKey(scopeKey, currentUid)) {
    return createEmptyScope<TConv, TMsg>();
  }
  let state = scopes.get(scopeKey);
  if (!state) {
    state = createEmptyScope<TConv, TMsg>();
    scopes.set(scopeKey, state);
  }
  return state as AiScopeState<TConv, TMsg>;
}

export function emitAiScopeChange(scopeKey: string): void {
  const set = listenersByScope.get(scopeKey);
  if (!set) return;
  for (const fn of Array.from(set)) {
    try {
      fn();
    } catch {}
  }
}

export function updateAiScopeState<TConv, TMsg>(
  scopeKey: string,
  updater: (prev: AiScopeState<TConv, TMsg>) => AiScopeState<TConv, TMsg>
): AiScopeState<TConv, TMsg> {
  const currentUid = ensureSessionOwnerSync();
  if (isForeignScopedKey(scopeKey, currentUid)) {
    return createEmptyScope<TConv, TMsg>();
  }
  const prev = getAiScopeState<TConv, TMsg>(scopeKey);
  const next = updater(prev);
  scopes.set(scopeKey, next);
  emitAiScopeChange(scopeKey);
  return next;
}

export function subscribeAiScope(scopeKey: string, listener: Listener): () => void {
  let set = listenersByScope.get(scopeKey);
  if (!set) {
    set = new Set();
    listenersByScope.set(scopeKey, set);
  }
  set.add(listener);
  return () => {
    set?.delete(listener);
  };
}

export function isDraftConvKey(convKey: string | null | undefined): boolean {
  return Boolean(convKey && convKey.startsWith('draft_'));
}

export function createDraftConvKey(): string {
  return `draft_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Migre une conversation brouillon (draft_xxx) vers son véritable ID renvoyé par le serveur,
 * sans interrompre ni perturber l'utilisateur s'il consulte déjà une autre conversation.
 */
export function migrateDraftConvKey<TConv, TMsg>(
  scopeKey: string,
  fromKey: string,
  toConvId: string
): void {
  const currentUid = ensureSessionOwnerSync();
  if (!fromKey || !toConvId || fromKey === toConvId || isForeignScopedKey(scopeKey, currentUid)) return;
  updateAiScopeState<TConv, TMsg>(scopeKey, (prev) => {
    const nextMessagesByConv = { ...prev.messagesByConv };
    const existingTarget = nextMessagesByConv[toConvId] || [];
    const draftMsgs = nextMessagesByConv[fromKey] || [];
    if (draftMsgs.length > 0) {
      const seen = new Set(existingTarget.map((m: any) => m?.id));
      nextMessagesByConv[toConvId] = [
        ...existingTarget,
        ...draftMsgs.filter((m: any) => !seen.has(m?.id)),
      ];
    }
    delete nextMessagesByConv[fromKey];

    const nextRunning = { ...prev.runningByConv };
    if (nextRunning[fromKey]) {
      nextRunning[toConvId] = { ...nextRunning[fromKey], convKey: toConvId };
      delete nextRunning[fromKey];
    }

    const nextErrors = { ...prev.errorByConv };
    if (nextErrors[fromKey] !== undefined) {
      nextErrors[toConvId] = nextErrors[fromKey];
      delete nextErrors[fromKey];
    }

    return {
      ...prev,
      activeConvKey: prev.activeConvKey === fromKey ? toConvId : prev.activeConvKey,
      messagesByConv: nextMessagesByConv,
      runningByConv: nextRunning,
      errorByConv: nextErrors,
    };
  });
}
