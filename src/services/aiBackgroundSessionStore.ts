/**
 * Gestionnaire en mémoire (durée de session StudyCloud) pour les tâches IA en arrière-plan
 * dans MaintPro et Axio.
 *
 * Comportement garanti :
 * 1. Les requêtes IA continuent de tourner même si l'utilisateur change de menu ou de conversation.
 * 2. Plusieurs conversations peuvent tourner simultanément en parallèle (y compris de nouvelles discussions).
 * 3. Tant que l'utilisateur reste dans sa session StudyCloud, revenir dans le menu IA rouvre la conversation active.
 * 4. Lors d'un nouveau lancement complet de StudyCloud (mémoire fraîche), l'utilisateur arrive sur l'accueil avec les prompts
 *    et retrouve ses anciennes conversations dans la barre latérale.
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

export function getSessionAppSection(appKey: string): string | null {
  return sessionSections.get(appKey) || null;
}

export function setSessionAppSection(appKey: string, section: string): void {
  if (!appKey || !section) return;
  sessionSections.set(appKey, section);
}

export function getRunningTaskCount(scopeKey: string): number {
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
  if (!fromKey || !toConvId || fromKey === toConvId) return;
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
