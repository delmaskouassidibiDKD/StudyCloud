/**
 * Service de gestion d'exécution et persistance en arrière-plan des tâches IA (StudyCloud)
 * 
 * Règles Clés :
 * 1. Limite stricte : Maximum 3 requêtes en simultané vers le serveur IA.
 * 2. À partir de la 4ème demande, la tâche est automatiquement placée EN ATTENTE (queued).
 * 3. Dès qu'un slot se libère (tâche terminée ou échouée), la file d'attente s'exécute automatiquement.
 * 4. Permet à l'utilisateur de continuer à discuter et naviguer sans aucun blocage.
 */

import { StudyCloudAPI, sendChatMessageToAi } from './api';
import { PushNotificationService } from './pushNotifications';

export const MAX_CONCURRENT_REQUESTS = 3;

export interface BackgroundAiTask {
  taskId: string;
  conversationId: string;
  userId: string;
  userMsgId?: string;
  aiMsgId?: string;
  creationId?: string;
  title?: string;
  toolType?: string;
  prompt: string;
  requestedType?: string;
  mainDocName?: string;
  status: 'queued' | 'running' | 'completed' | 'error';
  startedAt?: number;
  enqueuedAt: number;
  lastUpdated: number;
  progressText?: string;
  stage?: number;
  totalStages?: number;
  progressPercent?: number;
  stageKey?: string;
  resultResponse?: string;
  resultCreation?: any;
  errorText?: string;
  creditError?: boolean;
  cloudDispatched?: boolean;
}

export type TaskExecutor = () => Promise<{ response?: string; creation?: any; async?: boolean; status?: string } | void>;

const STORAGE_KEY = 'studycloud_active_ai_tasks';
const memoryExecutors = new Map<string, TaskExecutor>();
const notifiedCompletedCreations = new Set<string>();
let cloudPollerTimer: any = null;
let isSyncingD1 = false;
let isQueuePausedForCredits = false;
let watchdogTimer: ReturnType<typeof setInterval> | null = null;

function notifyCreationCompleted(creationId: string, title: string, resultCreation?: any): void {
  if (typeof window === 'undefined' || !creationId) return;
  if (notifiedCompletedCreations.has(creationId)) return;
  notifiedCompletedCreations.add(creationId);
  if (notifiedCompletedCreations.size > 40) {
    const first = notifiedCompletedCreations.values().next().value;
    if (first) notifiedCompletedCreations.delete(first);
  }

  const cleanTitle = String(title || 'Création Studio').trim();

  // 1. Alerte Heads-Up in-app cliquable (ouvre directement la création terminée)
  try {
    window.dispatchEvent(
      new CustomEvent('studycloud_headsup_push', {
        detail: {
          id: `hu_crea_${creationId}`,
          title: 'Création prête',
          body: `« ${cleanTitle} » a été finalisée. Touchez pour l'ouvrir.`,
          appLabel: 'Studio de Créations',
          kind: 'ai_creation',
          creationId,
          creationPayload: resultCreation,
          createdAt: Date.now(),
        },
      })
    );
  } catch {}

  // 2. Notification système / PWA native (bandeau en haut du téléphone ou bureau si autorisé)
  try {
    const isHidden = typeof document !== 'undefined' && document.visibilityState !== 'visible';
    if (isHidden || PushNotificationService.getPermission() === 'granted') {
      PushNotificationService.showNotification('Création prête', {
        body: `« ${cleanTitle} » est prête dans votre Studio de Créations.`,
        tag: `studycloud-creation-${creationId}`,
        data: {
          type: 'OPEN_CREATION',
          creationId,
          url: '/',
        },
      }).catch(() => {});
    }
  } catch {}
}

function safeGetStorage(): BackgroundAiTask[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function safeSetStorage(tasks: BackgroundAiTask[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
  } catch (e) {
    console.warn('[aiBackgroundManager] Erreur écriture storage:', e);
  }
}

export const aiBackgroundManager = {
  MAX_CONCURRENT_REQUESTS,

  /**
   * Récupère toutes les tâches valides (moins de 30 minutes)
   */
  getActiveTasks(): BackgroundAiTask[] {
    const tasks = safeGetStorage();
    const now = Date.now();
    const valid = tasks.filter(t => {
      const age = now - (t.enqueuedAt || t.startedAt || now);
      if (age > 15 * 60 * 1000) return false;
      // Si une tâche est marquée 'running' depuis plus de 5 minutes sans réponse, elle est expirée
      if (t.status === 'running' && (now - (t.startedAt || t.enqueuedAt || now)) > 5 * 60 * 1000) {
        return false;
      }
      return true;
    });
    if (valid.length !== tasks.length) safeSetStorage(valid);
    return valid;
  },

  /**
   * Récupère les tâches actuellement en cours d'exécution
   */
  getRunningTasks(): BackgroundAiTask[] {
    return this.getActiveTasks().filter(t => t.status === 'running' && Boolean(t.creationId || t.toolType));
  },

  /**
   * Nombre de tâches en cours d'exécution (serveur)
   */
  getRunningCount(): number {
    return this.getRunningTasks().length;
  },

  /**
   * Récupère les tâches en attente dans la file
   */
  getQueuedTasks(): BackgroundAiTask[] {
    return this.getActiveTasks()
      .filter(t => t.status === 'queued' && Boolean(t.creationId || t.toolType))
      .sort((a, b) => a.enqueuedAt - b.enqueuedAt);
  },

  /**
   * Nombre de tâches en attente
   */
  getQueuedCount(): number {
    return this.getQueuedTasks().length;
  },

  /**
   * Récupère la tâche active pour une conversation spécifique
   */
  getActiveTaskForConversation(conversationId: string): BackgroundAiTask | undefined {
    if (!conversationId) return undefined;
    const tasks = this.getActiveTasks();
    return tasks.find(t => t.conversationId === conversationId && (t.status === 'running' || t.status === 'queued'));
  },

  /**
   * Enregistre et planifie une nouvelle création en arrière-plan avec gestion de file
   */
  enqueueCreationTask(
    taskData: {
      taskId: string;
      conversationId: string;
      userId: string;
      userMsgId?: string;
      aiMsgId?: string;
      creationId: string;
      title: string;
      toolType: string;
      prompt: string;
      mainDocName?: string;
    },
    executor?: TaskExecutor
  ): { status: 'running' | 'queued'; isQueued: boolean } {
    const activeTasks = this.getActiveTasks().filter(t => t.taskId !== taskData.taskId && t.creationId !== taskData.creationId);
    const runningCount = activeTasks.filter(t => t.status === 'running' && Boolean(t.creationId || t.toolType)).length;
    const willRunNow = runningCount < MAX_CONCURRENT_REQUESTS;
    const status: 'running' | 'queued' = willRunNow ? 'running' : 'queued';

    const now = Date.now();
    const newTask: BackgroundAiTask = {
      ...taskData,
      status,
      enqueuedAt: now,
      startedAt: willRunNow ? now : undefined,
      lastUpdated: now,
      progressText: willRunNow ? 'Création en cours...' : 'En attente...',
    };

    activeTasks.push(newTask);
    safeSetStorage(activeTasks);

    // Enregistrement immédiat dans la base Cloudflare D1 avec son statut initial
    if (taskData.userId && taskData.userId !== 'default-user') {
      StudyCloudAPI.saveAiContent({
        id: taskData.creationId,
        userId: taskData.userId,
        fileId: null,
        conversationId: taskData.conversationId || null,
        toolType: taskData.toolType,
        title: taskData.title,
        contentJson: { status: willRunNow ? 'generating' : 'queued', title: taskData.title, sourceFileName: taskData.mainDocName },
        sourceFileName: taskData.mainDocName || undefined,
        isPinned: false,
      }).catch(e => console.warn('[aiBackgroundManager] Erreur init D1:', e));
    }

    if (executor) {
      memoryExecutors.set(newTask.taskId, executor);
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('studycloud-ai-task-enqueued', {
        detail: { task: newTask, isQueued: !willRunNow }
      }));

      window.dispatchEvent(new CustomEvent('studycloud-creation-status-changed', {
        detail: {
          creationId: newTask.creationId,
          taskId: newTask.taskId,
          status: willRunNow ? 'generating' : 'queued',
          title: newTask.title,
          toolType: newTask.toolType,
          progressText: newTask.progressText,
        }
      }));
    }

    if (willRunNow) {
      setTimeout(() => this.executeTask(newTask.taskId), 10);
    }

    return { status, isQueued: !willRunNow };
  },

  /**
   * Lance l'exécution d'une tâche (immédiate ou sortie de file)
   */
  executeTask(taskId: string): void {
    const tasks = safeGetStorage();
    const target = tasks.find(t => t.taskId === taskId);
    if (!target) return;

    if (target.status !== 'running') {
      target.status = 'running';
      target.startedAt = Date.now();
      target.lastUpdated = Date.now();
      target.progressText = 'Création en cours...';
      safeSetStorage(tasks);
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('studycloud-creation-status-changed', {
        detail: {
          creationId: target.creationId,
          taskId: target.taskId,
          status: 'generating',
          title: target.title,
          toolType: target.toolType,
          progressText: 'Création en cours...',
        }
      }));

      window.dispatchEvent(new CustomEvent('studycloud-ai-task-started', {
        detail: {
          conversationId: target.conversationId,
          taskId: target.taskId,
          aiMsgId: target.aiMsgId,
          prompt: target.prompt,
          creationId: target.creationId,
          toolType: target.toolType,
          isCreation: true,
        }
      }));
    }

    const executor = memoryExecutors.get(taskId);
    // Démarrer immédiatement le suivi temps réel (D1 + /api/ai/creation-status) pendant toute l'exécution
    this.ensureCloudPollerStarted();
    if (executor) {
      executor()
        .then((res: any) => {
          if (res?.async || res?.status === 'generating') {
            // OPTION 2 : Le Cloudflare Worker a pris le relais en arrière-plan (ctx.waitUntil) !
            // La tâche reste en cours ('running') côté cloud et libère le slot local pour la suite.
            const latest = safeGetStorage().map((t) =>
              t.taskId === taskId ? { ...t, cloudDispatched: true, lastUpdated: Date.now() } : t
            );
            safeSetStorage(latest);
            this.ensureCloudPollerStarted();
            return;
          }

          this.completeAiTask(
            target.conversationId,
            target.aiMsgId,
            res?.response,
            res?.creation,
            target.taskId
          );
        })
        .catch((err: any) => {
          console.error('[aiBackgroundManager] Échec tâche IA:', err);
          const isCredit = err?.isInsufficientCredits || err?.code === 'INSUFFICIENT_CREDITS' || String(err?.message || '').toLowerCase().includes('crédit');
          if (isCredit) {
            this.handleInsufficientCredits(target.taskId, err?.message || 'Crédit insuffisant');
          } else {
            memoryExecutors.delete(taskId);
            this.failAiTask(target.taskId, err?.message || 'Erreur réseau');
          }
        })
        .finally(() => {
          if (!isQueuePausedForCredits) {
            this.processNextInQueue();
          }
        });
    } else if (target.cloudDispatched) {
      // Reprise post-F5 : le Worker est déjà en cours d'exécution côté serveur, on relance simplement le poller D1
      this.ensureCloudPollerStarted();
    } else if (target.creationId && target.userId && target.userId !== 'default-user') {
      // LOT 4 — Relance autonome post-F5 : la mémoire locale `memoryExecutors` a été effacée par le rechargement,
      // on relance proprement la tâche en mode asynchrone sur le Worker qui dispose déjà des documents de session D1+R2 !
      const marked = safeGetStorage().map((t) =>
        t.taskId === taskId ? { ...t, cloudDispatched: true, lastUpdated: Date.now() } : t
      );
      safeSetStorage(marked);

      sendChatMessageToAi({
        messages: [{ role: 'user', content: target.prompt }],
        async: false,
        isBackground: false,
        isAgentCreationTask: true,
        skipChatHistory: true,
        mode: 'agent_creation',
        userId: target.userId,
        sessionId: target.conversationId,
        conversationId: target.conversationId,
        creationId: target.creationId,
        creationTitle: target.title || 'Création Studio',
        requested_type: target.toolType || target.requestedType || 'questionnaire',
        prompt: target.prompt,
        message: target.prompt,
        attachedFileName: target.mainDocName || undefined,
      })
        .then((res: any) => {
          if (res?.code === 'INSUFFICIENT_CREDITS' || res?.status === 402 || res?.isInsufficientCredits) {
            this.handleInsufficientCredits(target.taskId, res?.error || 'Crédit insuffisant');
            return;
          }
          if (res?.async || res?.status === 'generating') {
            this.ensureCloudPollerStarted();
            return;
          }
          if (res?.creation_data) {
            this.completeAiTask(
              target.conversationId,
              target.aiMsgId,
              res?.response,
              {
                id: target.creationId,
                userId: target.userId,
                conversationId: target.conversationId,
                toolType: res?.creation_type || target.toolType || 'creation',
                title: res?.creation_title || target.title || 'Création Studio',
                content: res.creation_data,
                sourceFileName: target.mainDocName,
                createdAt: new Date().toISOString(),
                status: 'ready',
                persistedToCloud: Boolean(res?.persistedToCloud),
              },
              target.taskId
            );
            return;
          }
          this.ensureCloudPollerStarted();
        })
        .catch((err: any) => {
          const isCredit =
            err?.isInsufficientCredits ||
            err?.code === 'INSUFFICIENT_CREDITS' ||
            String(err?.message || '').toLowerCase().includes('crédit');
          if (isCredit) {
            const unmark = safeGetStorage().map((t) =>
              t.taskId === taskId ? { ...t, cloudDispatched: false } : t
            );
            safeSetStorage(unmark);
            this.handleInsufficientCredits(target.taskId, err?.message || 'Crédit insuffisant');
          } else {
            this.failAiTask(target.taskId, err?.message || 'Erreur lors de la relance');
          }
        });
    }
  },

  /**
   * Coupe-circuit anti-tâches figées : une tâche « running » sans activité
   * depuis trop longtemps (exécuteur perdu après rechargement de la page,
   * appel réseau bloqué, relance cloud sans réponse du serveur) est mise en
   * échec propre et visible au lieu de rester « en cours » indéfiniment
   * (et de bloquer les emplacements de la file pour les créations suivantes).
   */
  checkStuckTasks(): void {
    try {
      const now = Date.now();
      const tasks = safeGetStorage();
      for (const task of tasks) {
        if (task.status !== 'running') continue;
        const updatedAt = Number(task.lastUpdated || task.startedAt || 0);
        if (!updatedAt) continue;
        const hasExecutor = memoryExecutors.has(task.taskId);
        const limitMs = hasExecutor ? 6 * 60_000 : 3 * 60_000;
        if (now - updatedAt > limitMs) {
          console.warn('[aiBackgroundManager] Tâche figée détectée, échec propre:', task.taskId);
          this.failAiTask(task.taskId, 'La création a pris trop de temps et a été interrompue. Relancez-la depuis le menu Création.');
        }
      }
    } catch { }
  },

  /**
   * Vérifie la file d'attente et lance la tâche suivante si un slot est libre
   */
  processNextInQueue(): void {
    if (!watchdogTimer && typeof setInterval !== 'undefined') {
      watchdogTimer = setInterval(() => {
        try { aiBackgroundManager.checkStuckTasks(); } catch { }
      }, 30_000);
    }
    this.checkStuckTasks();
    if (isQueuePausedForCredits) {
      console.warn('[aiBackgroundManager] File d\'attente suspendue : crédits insuffisants.');
      return;
    }
    while (this.getRunningCount() < MAX_CONCURRENT_REQUESTS) {
      const queuedTasks = this.getQueuedTasks();
      if (queuedTasks.length === 0) break;

      const nextTask = queuedTasks[0];
      const tasks = safeGetStorage();
      const target = tasks.find(t => t.taskId === nextTask.taskId);
      if (target) {
        target.status = 'running';
        target.startedAt = Date.now();
        target.lastUpdated = Date.now();
        target.progressText = 'Création en cours...';
        safeSetStorage(tasks);
      }
      this.executeTask(nextTask.taskId);
    }
  },

  /**
   * Marque une tâche comme terminée et diffuse l'événement de complétion
   */
  completeAiTask(
    conversationIdOrTaskId: string,
    aiMsgId?: string,
    resultResponse?: string,
    resultCreation?: any,
    explicitTaskId?: string
  ): void {
    const tasks = safeGetStorage();
    let completedCreationId: string | undefined;

    const updated = tasks.map(t => {
      const match = explicitTaskId
        ? t.taskId === explicitTaskId
        : (
            t.taskId === conversationIdOrTaskId ||
            t.creationId === conversationIdOrTaskId ||
            (!t.creationId && !t.toolType && t.conversationId === conversationIdOrTaskId && (!aiMsgId || t.aiMsgId === aiMsgId))
          );

      if (match) {
        if (!completedCreationId) {
          completedCreationId = t.creationId;
        }
        return {
          ...t,
          status: 'completed' as const,
          lastUpdated: Date.now(),
          resultResponse: resultResponse || t.resultResponse,
          resultCreation: resultCreation || t.resultCreation,
        };
      }
      return t;
    });

    safeSetStorage(updated);

    // Sauvegarde D1 uniquement si le serveur ou un appel précédent ne l'a pas déjà persistée (LOT 4 : zéro écriture redondante)
    const finalCreationId = completedCreationId || resultCreation?.id;
    const finalUserId = resultCreation?.userId || (typeof window !== 'undefined' ? localStorage.getItem('unifolder_user_id') : null);
    if (finalCreationId && finalUserId && finalUserId !== 'default-user' && resultCreation && !resultCreation.persistedToCloud) {
      const parsedContent = resultCreation.content || resultCreation.data || resultCreation;
      StudyCloudAPI.saveAiContent({
        id: finalCreationId,
        userId: finalUserId,
        fileId: resultCreation.fileId || null,
        conversationId: resultCreation.conversationId || (conversationIdOrTaskId !== explicitTaskId ? conversationIdOrTaskId : null),
        toolType: resultCreation.toolType || resultCreation.type || 'creation',
        title: resultCreation.title || 'Création Studio',
        contentJson: parsedContent,
        sourceFileName: resultCreation.sourceFileName || undefined,
        isPinned: Boolean(resultCreation.isPinned),
      }).catch(e => console.warn('[aiBackgroundManager] Erreur sauvegarde D1 dans completeAiTask:', e));
    }

    if (typeof window !== 'undefined') {
      if (completedCreationId || resultCreation) {
        const finalId = completedCreationId || resultCreation?.id;
        const matchedTask = tasks.find(t => t.creationId === finalId || t.taskId === explicitTaskId);
        const finalTitle = resultCreation?.title || matchedTask?.title || 'Création Studio';

        window.dispatchEvent(new CustomEvent('studycloud-creation-status-changed', {
          detail: {
            creationId: finalId,
            status: 'ready',
            stage: 4,
            totalStages: 4,
            progressPercent: 100,
            progressText: 'Création prête !',
            creation: resultCreation,
          }
        }));

        if (finalId) {
          notifyCreationCompleted(finalId, finalTitle, resultCreation);
        }
      }

      window.dispatchEvent(new CustomEvent('studycloud-ai-task-completed', {
        detail: {
          conversationId: conversationIdOrTaskId,
          aiMsgId,
          response: resultResponse,
          creation: resultCreation,
        }
      }));
    }

    // Libère la file et lance la tâche suivante
    this.processNextInQueue();

    // Nettoyage après 15 secondes
    setTimeout(() => {
      const current = safeGetStorage().filter(t => t.status !== 'completed');
      safeSetStorage(current);
    }, 15000);
  },

  /**
   * Signale l'échec d'une tâche
   */
  failAiTask(taskIdOrConvId: string, errorText?: string): void {
    const tasks = safeGetStorage();
    let targetCreationId: string | undefined;
    let targetUserId: string | undefined;
    let targetToolType: string | undefined;
    let targetTitle: string | undefined;
    let targetConvId: string | undefined;

    const updated = tasks.map(t => {
      const match =
        t.taskId === taskIdOrConvId ||
        t.creationId === taskIdOrConvId ||
        (!t.creationId && !t.toolType && t.conversationId === taskIdOrConvId);
      if (match) {
        if (!targetCreationId) {
          targetCreationId = t.creationId;
          targetUserId = t.userId;
          targetToolType = t.toolType || t.requestedType;
          targetTitle = t.title;
          targetConvId = t.conversationId;
        }
        return {
          ...t,
          status: 'error' as const,
          errorText: errorText || 'Erreur lors de la génération',
          lastUpdated: Date.now(),
        };
      }
      return t;
    });

    safeSetStorage(updated);

    // Persister l'échec en base : sans cela, le menu ressuscite l'ancien
    // statut « en cours » depuis D1 à chaque rafraîchissement (tâche fantôme).
    if (targetCreationId && targetUserId && targetUserId !== 'default-user') {
      StudyCloudAPI.saveAiContent({
        id: targetCreationId,
        userId: targetUserId,
        fileId: null,
        conversationId: targetConvId || null,
        toolType: targetToolType || 'creation',
        title: targetTitle || 'Création Studio',
        contentJson: { status: 'failed', error: errorText || 'Erreur lors de la génération' },
        isPinned: false,
      }).catch(() => { });
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('studycloud-creation-status-changed', {
        detail: {
          creationId: targetCreationId,
          status: 'error',
          errorText,
        }
      }));

      window.dispatchEvent(new CustomEvent('studycloud-ai-task-error', {
        detail: {
          taskId: taskIdOrConvId,
          errorText,
        }
      }));
    }

    this.processNextInQueue();
  },

  /**
   * Suspend une tâche pour crédit insuffisant : la tâche RESTE EN ATTENTE ('queued')
   * et affiche l'alerte « Crédit insuffisant » sans jamais générer de contenu improvisé.
   */
  handleInsufficientCredits(taskIdOrConvId: string, errorText?: string): void {
    const tasks = safeGetStorage();
    let targetCreationId: string | undefined;

    const updated = tasks.map(t => {
      const match =
        t.taskId === taskIdOrConvId ||
        t.creationId === taskIdOrConvId ||
        (!t.creationId && !t.toolType && t.conversationId === taskIdOrConvId);
      if (match) {
        targetCreationId = t.creationId;
        return {
          ...t,
          status: 'queued' as const, // Reste en attente !
          creditError: true,
          progressText: 'Crédit insuffisant',
          errorText: errorText || 'Crédit insuffisant',
          lastUpdated: Date.now(),
        };
      }
      return t;
    });

    safeSetStorage(updated);
    isQueuePausedForCredits = true;

    // Mise à jour D1 pour persistance
    const targetUserId = (typeof window !== 'undefined' ? localStorage.getItem('unifolder_user_id') : null) || 'default-user';
    if (targetCreationId && targetUserId && targetUserId !== 'default-user') {
      StudyCloudAPI.saveAiContent({
        id: targetCreationId,
        userId: targetUserId,
        fileId: null,
        toolType: 'creation',
        title: 'Création Studio',
        contentJson: { status: 'insufficient_credits', error: errorText || 'Crédit insuffisant' },
        isPinned: false,
      }).catch(() => {});
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('studycloud_insufficient_credits', {
        detail: {
          taskId: taskIdOrConvId,
          creationId: targetCreationId,
          error: errorText || 'Crédit IA insuffisant',
          code: 'INSUFFICIENT_CREDITS'
        }
      }));

      window.dispatchEvent(new CustomEvent('studycloud-creation-status-changed', {
        detail: {
          creationId: targetCreationId,
          taskId: taskIdOrConvId,
          status: 'insufficient_credits',
          creditError: true,
          progressText: 'Crédit insuffisant',
          errorText: errorText || 'Crédit insuffisant',
        }
      }));
    }
  },

  /**
   * Reprend la file d'attente suite à un rechargement de crédits
   */
  resumeQueue(): void {
    isQueuePausedForCredits = false;
    const tasks = safeGetStorage();
    const cleaned = tasks.map(t => t.creditError ? { ...t, creditError: false, progressText: 'En attente...' } : t);
    safeSetStorage(cleaned);
    this.processNextInQueue();
  },

  /**
   * Relance une tâche suspendue pour crédits après vérification du solde
   */
  retryTask(taskIdOrCreationId: string): void {
    isQueuePausedForCredits = false;
    const tasks = safeGetStorage();
    const target = tasks.find(t => t.taskId === taskIdOrCreationId || t.creationId === taskIdOrCreationId);
    if (!target) return;

    target.creditError = false;
    target.cloudDispatched = false;
    target.status = 'running';
    target.startedAt = Date.now();
    target.lastUpdated = Date.now();
    target.progressText = 'Création en cours...';
    safeSetStorage(tasks);

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('studycloud-creation-status-changed', {
        detail: {
          creationId: target.creationId,
          taskId: target.taskId,
          status: 'generating',
          creditError: false,
          title: target.title,
          toolType: target.toolType,
          progressText: 'Création en cours...',
        }
      }));
    }

    this.executeTask(target.taskId);
  },

  /**
   * Enregistre le lancement d'une tâche IA (compatibilité directe)
   */
  registerAiTask(task: Partial<BackgroundAiTask> & { taskId: string; conversationId: string; prompt: string }): void {
    // Ne jamais écraser les tâches de création d'arrière-plan de la même conversation
    const tasks = this.getActiveTasks().filter(t => t.taskId !== task.taskId && (!task.aiMsgId || t.aiMsgId !== task.aiMsgId));
    const now = Date.now();
    tasks.push({
      ...task,
      status: task.status || 'running',
      enqueuedAt: now,
      startedAt: task.startedAt || now,
      lastUpdated: now,
    });
    safeSetStorage(tasks);

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('studycloud-ai-task-started', {
        detail: {
          conversationId: task.conversationId,
          taskId: task.taskId,
          aiMsgId: task.aiMsgId,
          prompt: task.prompt,
          creationId: task.creationId,
          toolType: task.toolType || task.requestedType,
          isCreation: Boolean(task.creationId || task.toolType || task.requestedType),
        }
      }));
    }
  },

  /**
   * Supprime une tâche en cas d'annulation ou d'erreur
   */
  clearTask(conversationIdOrTaskId: string): void {
    if (!conversationIdOrTaskId) return;
    const tasks = safeGetStorage();
    const matched = tasks.find(t => t.taskId === conversationIdOrTaskId || t.creationId === conversationIdOrTaskId || t.conversationId === conversationIdOrTaskId);
    if (matched) {
      memoryExecutors.delete(matched.taskId);
    }
    memoryExecutors.delete(conversationIdOrTaskId);

    // Supprimer la tâche correspondante (par taskId ou creationId)
    // Si c'est un conversationId, ne nettoyer que les tâches de chat simples sans toucher aux créations en arrière-plan
    const remaining = tasks.filter(t => {
      if (t.taskId === conversationIdOrTaskId) return false;
      if (t.creationId === conversationIdOrTaskId) return false;
      if (t.conversationId === conversationIdOrTaskId && !t.creationId && !t.toolType) return false;
      return true;
    });
    safeSetStorage(remaining);
    this.processNextInQueue();
  },

  /**
   * Publie immédiatement un palier réel d'avancement (monotone, ne recule jamais)
   */
  reportProgress(
    creationId: string,
    update: { stage: number; progressPercent: number; progressText: string; stageKey?: string }
  ): void {
    if (!creationId) return;
    const stored = safeGetStorage();
    const target = stored.find((t) => t.creationId === creationId || t.taskId === creationId);
    const nextStage = Math.max(Number(target?.stage || 0), Math.min(4, Math.max(1, Math.round(update.stage))));
    const nextPercent = Math.max(
      Number(target?.progressPercent || 0),
      Math.min(99, Math.max(8, Math.round(update.progressPercent)))
    );
    const nextText = (update.progressText || target?.progressText || 'Création en cours...').trim();

    if (target) {
      const updatedTasks = stored.map((t) =>
        t.taskId === target.taskId
          ? {
              ...t,
              stage: nextStage,
              totalStages: 4,
              progressPercent: nextPercent,
              stageKey: update.stageKey || t.stageKey,
              progressText: nextText,
              lastUpdated: Date.now(),
            }
          : t
      );
      safeSetStorage(updatedTasks);
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('studycloud-creation-status-changed', {
          detail: {
            creationId,
            taskId: target?.taskId,
            status: 'generating',
            title: target?.title,
            toolType: target?.toolType,
            stage: nextStage,
            totalStages: 4,
            progressPercent: nextPercent,
            stageKey: update.stageKey,
            progressText: nextText,
          },
        })
      );
    }
  },

  /**
   * Démarre la vérification périodique des créations en arrière-plan sur Cloudflare D1
   */
  ensureCloudPollerStarted(): void {
    if (typeof window === 'undefined') return;
    if (!cloudPollerTimer) {
      cloudPollerTimer = setInterval(() => {
        this.syncCloudTasksFromD1();
      }, 1200);
    }
    // Lancer une première vérification rapide
    setTimeout(() => this.syncCloudTasksFromD1(), 500);
  },

  /**
   * Arrête le timer de vérification Cloudflare D1
   */
  stopCloudPoller(): void {
    if (cloudPollerTimer) {
      clearInterval(cloudPollerTimer);
      cloudPollerTimer = null;
    }
  },

  /**
   * Synchronise l'état des créations en cours avec la base Cloudflare D1
   * Essentiel lors du réveil du smartphone (déverrouillage de l'écran, retour sur l'onglet, reconnexion)
   */
  async syncCloudTasksFromD1(): Promise<void> {
    if (isSyncingD1) return;
    const runningTasks = this.getRunningTasks();
    if (runningTasks.length === 0) {
      this.stopCloudPoller();
      return;
    }

    const userId = runningTasks[0]?.userId || (typeof window !== 'undefined' ? localStorage.getItem('unifolder_user_id') : null) || 'default-user';
    if (!userId || userId === 'default-user') return;

    isSyncingD1 = true;
    try {
      const res = await StudyCloudAPI.getAiContents(userId);
      if (res && res.success && Array.isArray(res.data)) {
        const cloudContents = res.data;

        for (const task of runningTasks) {
          const match = cloudContents.find((c: any) => c.id === task.creationId || c.id === task.taskId);
          if (match) {
            const isReady = match.status === 'ready' || (
              match.content &&
              (
                match.content.status === 'ready' ||
                (
                  match.content.status !== 'generating' &&
                  match.content.status !== 'queued' &&
                  match.content.status !== 'running' &&
                  match.content.status !== 'failed' &&
                  Boolean(
                    match.content.questions ||
                    match.content.affirmations ||
                    match.content.cards ||
                    match.content.flashcards ||
                    match.content.root ||
                    match.content.branches ||
                    match.content.columns ||
                    match.content.nodes ||
                    match.content.overview ||
                    match.content.resume ||
                    match.content.written_exercise ||
                    match.content.complete_exam ||
                    match.content.sections ||
                    match.content.chapters ||
                    match.content.metrics ||
                    match.content.imageUrl ||
                    match.content.image_url ||
                    match.content.data
                  )
                )
              )
            );
            const isFailed =
              match.status === 'failed' ||
              match.status === 'refunded' ||
              (match.content && (match.content.status === 'failed' || match.content.status === 'refunded'));
            const isInsufficient =
              match.status === 'insufficient_credits' ||
              (match.content && match.content.status === 'insufficient_credits');

            if (isReady) {
              const rawMatchContent = match.content;
              const unwrappedContent = (() => {
                let cur: any = rawMatchContent;
                if (typeof cur === 'string') {
                  try { cur = JSON.parse(cur); } catch {}
                }
                if (
                  cur &&
                  typeof cur === 'object' &&
                  !Array.isArray(cur) &&
                  cur.data &&
                  typeof cur.data === 'object' &&
                  (cur.status === 'ready' || typeof cur.stage === 'number' || typeof cur.progressPercent === 'number' || typeof cur.qaScore === 'number')
                ) {
                  cur = cur.data;
                }
                if (cur && typeof cur === 'object' && !Array.isArray(cur) && cur.creation_data && typeof cur.creation_data === 'object') {
                  cur = cur.creation_data;
                }
                return cur;
              })();

              const fullCreation = {
                id: match.id,
                type: match.toolType,
                toolType: match.toolType,
                title: (unwrappedContent && typeof unwrappedContent === 'object' && !Array.isArray(unwrappedContent) && unwrappedContent.title) || match.title,
                content: unwrappedContent,
                data: unwrappedContent,
                tokens: (rawMatchContent && typeof rawMatchContent === 'object' && rawMatchContent.tokens) || undefined,
                credits: (rawMatchContent && typeof rawMatchContent === 'object' && rawMatchContent.credits) || undefined,
                createdAt: match.createdAt,
                conversationId: match.conversationId || task.conversationId,
                persistedToCloud: true,
              };

              // Mettre à jour les caches locaux pour que l'interface s'affiche instantanément
              try {
                if (typeof window !== 'undefined') {
                  const savedRaw = localStorage.getItem('studycloud_saved_creations_cache');
                  const list = savedRaw ? JSON.parse(savedRaw) : [];
                  const existingIdx = list.findIndex((x: any) => x.id === match.id);
                  if (existingIdx >= 0) {
                    list[existingIdx] = { ...list[existingIdx], ...fullCreation, status: 'ready' };
                  } else {
                    list.unshift({ ...fullCreation, status: 'ready' });
                  }
                  localStorage.setItem('studycloud_saved_creations_cache', JSON.stringify(list));

                  if (task.conversationId) {
                    const convKey = `studycloud_conv_creations_${task.conversationId}`;
                    const convRaw = localStorage.getItem(convKey);
                    const convList = convRaw ? JSON.parse(convRaw) : [];
                    const cIdx = convList.findIndex((x: any) => x.id === match.id);
                    if (cIdx >= 0) {
                      convList[cIdx] = { ...convList[cIdx], ...fullCreation, status: 'ready' };
                    } else {
                      convList.unshift({ ...fullCreation, status: 'ready' });
                    }
                    localStorage.setItem(convKey, JSON.stringify(convList));
                  }
                }
              } catch (cacheErr) {
                console.warn('[aiBackgroundManager] Erreur mise à jour cache local:', cacheErr);
              }

              this.completeAiTask(task.conversationId, task.aiMsgId, undefined, fullCreation, task.taskId);
            } else if (isInsufficient) {
              this.handleInsufficientCredits(task.taskId, match.content?.error || 'Crédit insuffisant');
            } else if (isFailed) {
              this.failAiTask(task.taskId, match.content?.error || 'Échec de la génération sur le serveur');
            } else {
              // Toujours interroger BOTH `ai_generated_contents` (match.content) ET `/api/ai/creation-status`
              // (`ai_creation_runs`) afin de récupérer en direct les vrais paliers 1 → 2 → 3 → 4 et le % réel !
              let bestStage = Number(match.content && typeof match.content === 'object' ? match.content.stage || 0 : 0);
              let bestPercent = Number(match.content && typeof match.content === 'object' ? match.content.progressPercent || 0 : 0);
              let bestText =
                match.content && typeof match.content === 'object' && typeof match.content.progressText === 'string'
                  ? match.content.progressText
                  : '';
              let bestStageKey =
                match.content && typeof match.content === 'object' && typeof match.content.stageKey === 'string'
                  ? match.content.stageKey
                  : undefined;

              if (task.creationId) {
                try {
                  const statusRes = await StudyCloudAPI.getAiCreationStatus(task.creationId);
                  if (statusRes?.success) {
                    if (statusRes.status === 'insufficient_credits') {
                      this.handleInsufficientCredits(task.taskId, statusRes.error || 'Crédit insuffisant');
                      continue;
                    }
                    if (statusRes.status === 'failed' || statusRes.status === 'refunded') {
                      this.failAiTask(task.taskId, statusRes.error || statusRes.progressText || 'Échec de la génération (crédits remboursés)');
                      continue;
                    }
                    const apiStage = Number(statusRes.stage || 0);
                    const apiPercent = Number(statusRes.progressPercent || (apiStage > 0 ? apiStage * 22 : 0));
                    if (apiStage > bestStage || apiPercent > bestPercent) {
                      if (apiStage > bestStage) bestStage = apiStage;
                      if (apiPercent > bestPercent) bestPercent = apiPercent;
                      if (statusRes.progressText) bestText = statusRes.progressText;
                      if (statusRes.stageKey) bestStageKey = statusRes.stageKey;
                    } else if (!bestText && statusRes.progressText) {
                      bestText = statusRes.progressText;
                    }
                  }
                } catch {}
              }

              const curStage = Number(task.stage || 0);
              const curPercent = Number(task.progressPercent || 0);
              const nextStage = Math.max(curStage, bestStage);
              const nextPercent = Math.max(curPercent, bestPercent || (bestStage > 0 ? bestStage * 22 : 0));
              const hasRealUpdate =
                (nextStage > 0 && nextStage !== curStage) ||
                (nextPercent > 0 && nextPercent !== curPercent) ||
                (bestText && bestText !== task.progressText);

              if (hasRealUpdate) {
                const stored = safeGetStorage();
                const updatedTasks = stored.map((t) =>
                  t.taskId === task.taskId
                    ? {
                        ...t,
                        stage: nextStage || t.stage,
                        totalStages: Number(match.content?.totalStages || 4),
                        progressPercent: nextPercent || t.progressPercent,
                        stageKey: bestStageKey || t.stageKey,
                        progressText: bestText || t.progressText,
                        lastUpdated: Date.now(),
                      }
                    : t
                );
                safeSetStorage(updatedTasks);

                if (typeof window !== 'undefined') {
                  window.dispatchEvent(
                    new CustomEvent('studycloud-creation-status-changed', {
                      detail: {
                        creationId: task.creationId,
                        taskId: task.taskId,
                        status: 'generating',
                        title: task.title,
                        toolType: task.toolType,
                        stage: nextStage || 1,
                        totalStages: Number(match.content?.totalStages || 4),
                        progressPercent: nextPercent || 18,
                        stageKey: bestStageKey,
                        progressText: bestText || task.progressText,
                      },
                    })
                  );
                }
              }
            }
          } else if (task.creationId) {
            // LOT 4 : Secours temps réel via /api/ai/creation-status (`ai_creation_runs`) si absent de ai_generated_contents
            try {
              const statusRes = await StudyCloudAPI.getAiCreationStatus(task.creationId);
              if (statusRes?.success) {
                if (statusRes.status === 'insufficient_credits') {
                  this.handleInsufficientCredits(task.taskId, statusRes.error || 'Crédit insuffisant');
                } else if (statusRes.status === 'failed' || statusRes.status === 'refunded') {
                  this.failAiTask(task.taskId, statusRes.error || statusRes.progressText || 'Échec de la génération (crédits remboursés)');
                } else if (
                  (statusRes.stage && statusRes.stage > 0) ||
                  (statusRes.progressPercent && statusRes.progressPercent > 0)
                ) {
                  const nextStage = Math.max(Number(task.stage || 0), Number(statusRes.stage || 0));
                  const nextPercent = Math.max(
                    Number(task.progressPercent || 0),
                    Number(statusRes.progressPercent || (statusRes.stage ? statusRes.stage * 22 : 0))
                  );
                  if (
                    nextStage !== Number(task.stage || 0) ||
                    nextPercent !== Number(task.progressPercent || 0) ||
                    (statusRes.progressText && statusRes.progressText !== task.progressText)
                  ) {
                    const stored = safeGetStorage();
                    const updatedTasks = stored.map((t) =>
                      t.taskId === task.taskId
                        ? {
                            ...t,
                            stage: nextStage || t.stage,
                            totalStages: statusRes.totalStages || 4,
                            progressPercent: nextPercent || t.progressPercent,
                            stageKey: statusRes.stageKey || t.stageKey,
                            progressText: statusRes.progressText || t.progressText,
                            lastUpdated: Date.now(),
                          }
                        : t
                    );
                    safeSetStorage(updatedTasks);
                    if (typeof window !== 'undefined') {
                      window.dispatchEvent(
                        new CustomEvent('studycloud-creation-status-changed', {
                          detail: {
                            creationId: task.creationId,
                            taskId: task.taskId,
                            status: 'generating',
                            title: task.title,
                            toolType: task.toolType,
                            stage: nextStage || 1,
                            totalStages: statusRes.totalStages || 4,
                            progressPercent: nextPercent || 18,
                            stageKey: statusRes.stageKey,
                            progressText: statusRes.progressText || task.progressText,
                          },
                        })
                      );
                    }
                  }
                }
              }
            } catch {}
          }
        }
      }
    } catch (pollErr) {
      console.warn('[aiBackgroundManager] syncCloudTasksFromD1 avertissement:', pollErr);
    } finally {
      isSyncingD1 = false;
    }

    if (this.getRunningTasks().length === 0) {
      this.stopCloudPoller();
    }
  },
};

// ══════════════════════════════════════════════════════════════════════════════
// OPTION 2 : ÉCOUTEURS GLOBAUX DE SORTIE DE VEILLE DU SMARTPHONE
// Lorsque l'étudiant verrouille son téléphone puis le déverrouille 5 minutes plus tard,
// l'événement visibilitychange (ou window.focus / online) se déclenche aussitôt.
// On interroge immédiatement Cloudflare D1 pour récupérer toutes les créations terminées !
// ══════════════════════════════════════════════════════════════════════════════
if (typeof window !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      aiBackgroundManager.syncCloudTasksFromD1();
    }
  });

  window.addEventListener('focus', () => {
    aiBackgroundManager.syncCloudTasksFromD1();
  });

  window.addEventListener('online', () => {
    aiBackgroundManager.syncCloudTasksFromD1();
  });

  // Écouteur de clic sur une notification système PWA ("Création prête")
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', (event: MessageEvent) => {
      const msg = event?.data;
      if (msg?.type === 'OPEN_CREATION' && msg?.payload?.creationId) {
        window.dispatchEvent(new CustomEvent('switch-mobile-tab', { detail: { tab: 2 } }));
        window.dispatchEvent(
          new CustomEvent('studycloud-open-creation', {
            detail: { creationId: msg.payload.creationId },
          })
        );
      }
    });
  }

  // Vérification de reprise au rechargement de la page si des tâches étaient en cours ou en file d'attente
  setTimeout(() => {
    if (aiBackgroundManager.getRunningCount() > 0) {
      aiBackgroundManager.ensureCloudPollerStarted();
      aiBackgroundManager.syncCloudTasksFromD1();
    }
    if (aiBackgroundManager.getQueuedCount() > 0 && aiBackgroundManager.getRunningCount() < MAX_CONCURRENT_REQUESTS) {
      aiBackgroundManager.processNextInQueue();
    }
  }, 1200);
}
