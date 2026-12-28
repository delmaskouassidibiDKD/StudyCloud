import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Maximize, Minimize, ArrowLeftRight, X, Menu, ChevronRight, History, Brain,
  Trash2, Search, RefreshCw, FolderOpen, AlertCircle, Clock, BookOpen, Layers, CheckCircle2,
  FileText, Loader2, Zap, RotateCw, AlertTriangle, Pencil, Check, HardDrive, Download
} from 'lucide-react';
import { UniversalContentRenderer } from './universal-render/UniversalContentRenderer';
import { VisualCreationVerifyModal, type VisualToolType, type VisualVerifyConfirmPayload } from './VisualCreationVerifyModal';
import { downloadStudyCreation } from '../utils/creationDownloader';
import DotField from './DotField';
import MagicRings from './MagicRings';
import { SkeletonWaveBox } from './SkeletonWave';
import { getCurrentUserId } from '../services/userSync';
import { StudyCloudAPI, formatConsumedCreditsDisplay, convertTokensToCredits, getActiveTokensPerCredit, getAiBillingConfig, getUserAiCreditsLive, computeEffectiveAiCreditBalance } from '../services/api';
import { aiBackgroundManager } from '../services/aiBackgroundManager';
import {
  subscribeSessionDocuments,
  getSessionDocumentsSnapshot,
  resolveItemStableFileId,
  type SessionDocumentsSnapshot,
} from '../services/sessionDocumentService';
import { useStudyLanguage, getLocalizedCreationCardTitle } from '../utils/studyTranslations';
import {
  persistCreationsHybrid,
  persistActiveCreationSafe,
  getCreationFromIdb,
  deleteCreationFromIdb,
} from '../services/creationsLocalStore';

export type CreationPhase = 'idle' | 'thinking' | 'creating';

interface RightMenuProps {
  isRightFullscreen: boolean;
  setIsRightFullscreen: (v: boolean) => void;
  isCenterFullscreen: boolean;
  mobilePreviewTab: number;
  activePreviewItem?: any;
  isMobileScreen?: boolean;
  setIsResizingRight?: (v: boolean) => void;
}

interface CreationProposalCard {
  id: string;
  title: string;
  badge?: string;
  iconColor: string;
  icon: React.ReactNode;
  toolType: string;
  getPrompt: (docName: string) => string;
}

const CREATION_NAME_MAP: Record<string, string> = {
  'questionnaire': 'Questionnaire QCM',
  'quiz': 'Questionnaire QCM',
  'qcm': 'Questionnaire QCM',
  'questionnaire-test': 'Questionnaire Test',
  'test': 'Questionnaire Test',
  'carte-mentale': 'Carte Mentale',
  'mindmap': 'Carte Mentale',
  'carte-mentale-2': 'Carte Conceptuelle',
  'carte-mentale-conceptuelle': 'Carte Conceptuelle',
  'mindmap2': 'Carte Conceptuelle',
  'carte-memoire': 'Cartes Mémoires',
  'flashcards': 'Cartes Mémoires',
  'resume': 'Fiche de Résumé',
  'summary': 'Fiche de Résumé',
  'pdf': 'Document PDF',
  'document': 'Document PDF',
  'vrai-faux': 'Vrai ou Faux',
  'vrai-ou-faux': 'Vrai ou Faux',
  'vrai-ou-faux-test': 'Vrai ou Faux Test',
  'vf-test': 'Vrai ou Faux Test',
  'exercices': 'Exercices Écrits',
  'exercices-ecrits': 'Exercices Écrits',
  'devoir': 'Devoir Complet',
  'devoir-complet': 'Devoir Complet',
  'infographie': 'Infographie',
  'infographic': 'Infographie',
  'infographie-image': 'Infographie Visuelle',
  'image-generation': 'Image IA',
  'image-enhance': 'Image Améliorée'
};

function getCreationBadgeLabel(title?: string): string {
  if (!title || title.trim() === '') return "Création en cours...";
  const clean = title.trim();
  const lower = clean.toLowerCase();
  const elision = lower.startsWith('d') || lower.startsWith('e') || lower.startsWith('i') || lower.startsWith('a') || lower.startsWith('o') || lower.startsWith('u') || lower.startsWith('é') || lower.startsWith('è');
  return `Création ${elision ? "d'" : "de "}${clean} en cours`;
}

// Clé de stockage local persistant pour les créations Studio (style historique des conversations)
const CREATIONS_CACHE_KEY = 'studycloud_saved_creations_cache';

const normalizeCreationItem = (it: any) => {
  if (!it) return null;
  let parsedContent = it.content !== undefined ? it.content : (it.data !== undefined ? it.data : (it.content_json !== undefined ? it.content_json : it.contentJson));
  if (typeof parsedContent === 'string') {
    try { parsedContent = JSON.parse(parsedContent); } catch {}
  }
  return {
    ...it,
    id: it.id || ('ai-' + Math.random().toString(36).substring(2, 9)),
    title: it.title || 'Création Studio',
    toolType: it.toolType || it.tool_type || it.type || 'creation',
    type: it.type || it.toolType || it.tool_type || 'creation',
    createdAt: it.createdAt || it.created_at || (it.dateStr ? new Date().toISOString() : new Date().toISOString()),
    content: parsedContent,
    data: parsedContent,
    contentJson: parsedContent,
    sourceFileName: it.sourceFileName || it.source_file_name,
    isPinned: Boolean(it.isPinned || it.is_pinned || it.pinned),
  };
};

const getActiveAccountUserId = (): string => {
  try {
    const uid =
      getCurrentUserId() ||
      localStorage.getItem('studycloud_user_id') ||
      localStorage.getItem('unifolder_user_id') ||
      '';
    return uid && uid !== 'default-user' ? uid : '';
  } catch {
    return '';
  }
};

const getStoredCreations = (): any[] => {
  const activeUid = getActiveAccountUserId();
  const filterForUser = (list: any[]) =>
    list
      .map(normalizeCreationItem)
      .filter((it: any) => {
        if (!it) return false;
        const itemUid = it.userId || it.user_id || '';
        if (activeUid && itemUid && itemUid !== 'default-user' && itemUid !== activeUid) {
          return false;
        }
        return true;
      });
  try {
    const raw = localStorage.getItem(CREATIONS_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return filterForUser(parsed);
      }
    }
  } catch {}
  try {
    const historyRaw = localStorage.getItem('unifolder_ai_history');
    if (historyRaw) {
      const parsed = JSON.parse(historyRaw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return filterForUser(parsed);
      }
    }
  } catch {}
  return [];
};

const persistCreationsLocally = (items: any[]) => {
  try {
    const activeUid = getActiveAccountUserId();
    persistCreationsHybrid(CREATIONS_CACHE_KEY, items, activeUid);
    window.dispatchEvent(new Event('studycloud_creations_updated'));
  } catch (err) {
    console.warn('[RightMenu] Erreur persistance locale créations:', err);
  }
};

export function RightMenu({
  isRightFullscreen,
  setIsRightFullscreen,
  isCenterFullscreen,
  mobilePreviewTab,
  activePreviewItem,
  isMobileScreen,
  setIsResizingRight
}: RightMenuProps) {
  const { t: tStudy, getLocalizedModuleTitle, getLocalizedCreationCardTitle: localizeCardTitle, lang: studyLang } = useStudyLanguage();
  const [activeCreation, setActiveCreation] = useState<any>(() => {
    try {
      const saved = localStorage.getItem('studycloud_active_creation');
      if (saved) {
        const parsed = JSON.parse(saved);
        const activeUid = getActiveAccountUserId();
        const ownerUid = parsed?.userId || parsed?.user_id;
        if (!ownerUid || !activeUid || String(ownerUid) === String(activeUid)) {
          return parsed;
        }
      }
    } catch {}
    return null;
  });

  useEffect(() => {
    persistActiveCreationSafe(activeCreation);
  }, [activeCreation]);

  // Si la création active restaurée au démarrage provenait d'un résumé léger localStorage,
  // hydrater son contenu complet depuis IndexedDB (vérifié par userId) ou D1 par ID unique.
  useEffect(() => {
    if (!activeCreation?.id) return;
    const isReadyWithoutContent =
      activeCreation.status === 'ready' && !activeCreation.content && !activeCreation.data;
    if (!isReadyWithoutContent) return;
    let cancelled = false;
    (async () => {
      const uid = getCurrentUserId() || localStorage.getItem('studycloud_user_id');
      const cached = await getCreationFromIdb(activeCreation.id, uid);
      if (!cancelled && cached && (cached.content || cached.data)) {
        setActiveCreation((prev: any) => (prev && prev.id === activeCreation.id ? { ...prev, ...cached } : prev));
        return;
      }
      if (!uid || uid === 'default-user') return;
      const single = await StudyCloudAPI.getAiContentById(uid, activeCreation.id).catch(() => null);
      const item = single?.item || (Array.isArray(single?.data) ? single.data[0] : null);
      if (!cancelled && item && item.content) {
        setActiveCreation((prev: any) => (prev && prev.id === activeCreation.id ? { ...prev, ...item, data: item.content } : prev));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeCreation?.id]);

  const [creationPhase, setCreationPhase] = useState<CreationPhase>('idle');
  const isGenerating = creationPhase === 'creating';
  const [generatingToolTitle, setGeneratingToolTitle] = useState<string>('');
  const [liveStatusText, setLiveStatusText] = useState<string>('Étape 1/4 • Analyse du document...');
  const [liveStage, setLiveStage] = useState<number>(1);
  const [livePercent, setLivePercent] = useState<number>(18);
  const [isRightDrawerOpen, setIsRightDrawerOpen] = useState<boolean>(false);
  const [savedCreations, setSavedCreations] = useState<any[]>([]);
  const [isLoadingCreations, setIsLoadingCreations] = useState<boolean>(true);
  const [isDrawerSkeletonVisible, setIsDrawerSkeletonVisible] = useState<boolean>(true);
  const [creationSearch, setCreationSearch] = useState<string>('');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState<string>('');
  const [savingRenameId, setSavingRenameId] = useState<string | null>(null);
  const [openCreditsCreationIds, setOpenCreditsCreationIds] = useState<Set<string>>(new Set());
  const [retryingCreationId, setRetryingCreationId] = useState<string | null>(null);
  const [creditAlertCreationId, setCreditAlertCreationId] = useState<string | null>(null);
  const [downloadingCreationId, setDownloadingCreationId] = useState<string | null>(null);
  const [pendingVisualVerify, setPendingVisualVerify] = useState<{
    toolType: VisualToolType;
    cardTitle?: string;
    initialPrompt?: string;
    initialSourceMode?: 'file' | 'custom';
  } | null>(null);

  useEffect(() => {
    const onOpenVisualVerify = (e: any) => {
      const detail = e?.detail || {};
      const t = detail.toolType as VisualToolType;
      if (!t) return;
      setActiveCreation(null);
      setCreationPhase('idle');
      setPendingVisualVerify({
        toolType: t,
        cardTitle: typeof detail.cardTitle === 'string' ? detail.cardTitle : undefined,
        initialPrompt: typeof detail.initialPrompt === 'string' ? detail.initialPrompt : '',
        initialSourceMode: detail.sourceMode === 'file' || detail.sourceMode === 'custom' ? detail.sourceMode : undefined,
      });
    };
    window.addEventListener('studycloud-open-visual-verify', onOpenVisualVerify as any);
    return () => window.removeEventListener('studycloud-open-visual-verify', onOpenVisualVerify as any);
  }, []);

  const handleRetryCreationWithCredits = async (item: any) => {
    const uid = getCurrentUserId() || (typeof window !== 'undefined' ? localStorage.getItem('unifolder_user_id') : null) || 'default-user';
    setRetryingCreationId(item.id);

    try {
      // 1. Vérification du solde de crédits en direct dans D1
      const creditRes = await getUserAiCreditsLive(uid);
      const balance = creditRes?.credits ? computeEffectiveAiCreditBalance(creditRes.credits) : 0;

      if (creditRes?.success && balance <= 0) {
        // Le solde est CONFIRMÉ insuffisant en base : on réaffiche le message en rouge avec pulsation
        setCreditAlertCreationId(item.id);
        setTimeout(() => setCreditAlertCreationId(null), 3000);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('studycloud_insufficient_credits', {
            detail: { verifiedZero: true, error: "Votre solde de crédits IA est insuffisant (0 crédit restant)." }
          }));
        }
        return;
      }

      // 2. Le solde est suffisant (ou vérifié côté serveur lors de l'exécution) : relancer la création suspendue
      setSavedCreations(prev => prev.map(c => c.id === item.id ? { ...c, creditError: false, status: 'generating', progressText: 'Création en cours...' } : c));
      aiBackgroundManager.retryTask(item.taskId || item.id);
      aiBackgroundManager.resumeQueue();
    } catch (e) {
      console.warn('[RightMenu] Erreur relance création:', e);
    } finally {
      setRetryingCreationId(null);
    }
  };

  const toggleCreditsCreation = (id: string) => {
    setOpenCreditsCreationIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const [tokensPerCredit, setTokensPerCredit] = useState<number>(() => getActiveTokensPerCredit());

  useEffect(() => {
    getAiBillingConfig().then(res => {
      if (res && res.success && res.config?.tokens_per_credit) {
        setTokensPerCredit(Number(res.config.tokens_per_credit));
      }
    }).catch(() => {});

    const handleConfigUpdate = (e: any) => {
      if (e.detail?.tokens_per_credit) {
        setTokensPerCredit(Number(e.detail.tokens_per_credit));
      }
    };
    window.addEventListener('studycloud_billing_config_updated', handleConfigUpdate);
    return () => window.removeEventListener('studycloud_billing_config_updated', handleConfigUpdate);
  }, []);

  const getCreationTokens = (item: any): number => {
    if (typeof item.tokens === 'number' && item.tokens > 0) return item.tokens;
    if (typeof item.data?.tokens === 'number' && item.data.tokens > 0) return item.data.tokens;
    if (typeof item.content?.tokens === 'number' && item.content.tokens > 0) return item.content.tokens;
    if (typeof item.content_json?.tokens === 'number' && item.content_json.tokens > 0) return item.content_json.tokens;

    // Calcul précis basé sur la charge utile textuelle de la tâche en arrière-plan
    const str = typeof item.content === 'string'
      ? item.content
      : (typeof item.data === 'string' ? item.data : JSON.stringify(item.content || item.data || item.content_json || item));
    return Math.max(90, Math.ceil(str.length / 3.8));
  };

  const getCreationCreditsDisplay = (item: any): string => {
    if (item.status === 'generating' || item.status === 'queued' || (item.content && item.content.status === 'generating')) {
      return "En cours de génération...";
    }
    if (item.status === 'error' || item.status === 'failed' || item.content?.status === 'failed' || item.content?.refunded) {
      return "0 crédit (remboursé)";
    }
    const rawTokens = getCreationTokens(item);
    const normLang = (studyLang || 'fr').toLowerCase();
    const getUnit = (val: number) => {
      if (normLang.startsWith('zh')) return '积分';
      if (normLang.startsWith('ja')) return 'クレジット';
      if (normLang.startsWith('ar')) return 'رصيد';
      if (normLang.startsWith('en')) return val <= 1 ? 'credit' : 'credits';
      if (normLang.startsWith('de')) return val <= 1 ? 'Credit' : 'Credits';
      if (normLang.startsWith('es')) return val <= 1 ? 'crédito' : 'créditos';
      if (normLang.startsWith('pt')) return val <= 1 ? 'crédito' : 'créditos';
      if (normLang.startsWith('it')) return val <= 1 ? 'credito' : 'crediti';
      if (normLang.startsWith('ru')) return val <= 1 ? 'кредит' : 'кредита';
      return val <= 1 ? 'crédit' : 'crédits';
    };

    const rawCredits = item.credits || item.data?.credits || item.content?.credits || item.content_json?.credits || item.credits_deducted;
    if (typeof rawCredits === 'number' && rawCredits > 0 && rawCredits < rawTokens && rawCredits < 30) {
      const fmt = rawCredits.toLocaleString('fr-FR', { maximumFractionDigits: 2 });
      return `${fmt} ${getUnit(rawCredits)}`;
    }
    return formatConsumedCreditsDisplay(rawTokens, tokensPerCredit, studyLang);
  };

  const fetchCreationsInFlightRef = useRef(false);
  const lastFetchCreationsAtRef = useRef(0);

  const fetchUserCreations = async (opts?: { force?: boolean; showSkeleton?: boolean } | any) => {
    const force = Boolean(
      (opts && typeof opts === 'object' && opts.force === true) ||
      (opts && typeof opts === 'object' && opts.type === 'click')
    );
    const showSkeleton = Boolean(
      (opts && typeof opts === 'object' && opts.showSkeleton === true) ||
      (opts && typeof opts === 'object' && opts.type === 'click')
    );
    const nowTs = Date.now();
    if (fetchCreationsInFlightRef.current) return;
    if (!force && nowTs - lastFetchCreationsAtRef.current < 2000) return;

    const uid = getCurrentUserId() || localStorage.getItem('studycloud_user_id');
    if (!uid || uid === 'default-user') {
      setSavedCreations([]);
      setIsLoadingCreations(false);
      setIsDrawerSkeletonVisible(false);
      return;
    }
    fetchCreationsInFlightRef.current = true;
    lastFetchCreationsAtRef.current = nowTs;
    try {
      setIsLoadingCreations(true);
      if (showSkeleton) {
        setIsDrawerSkeletonVisible(true);
      }
      const res = await StudyCloudAPI.getAiContents(uid);
      if (res && res.success && Array.isArray(res.data)) {
        // Relire le cache local et les tâches actives APRES la réponse réseau pour éviter d'écraser les tâches lancées entre-temps
        const latestLocalItems = getStoredCreations();
        const activeBgTasks = aiBackgroundManager.getActiveTasks();

        const unwrapReadyPayload = (raw: any) => {
          let cur: any = raw;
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
        };

        const d1Items = res.data.map((item: any) => {
          let parsedContent = item.content || item.data || item.content_json || item.contentJson;
          if (typeof parsedContent === 'string') {
            try { parsedContent = JSON.parse(parsedContent); } catch {}
          }
          let itemStatus = item.status || (parsedContent && typeof parsedContent === 'object' && parsedContent.status) || 'ready';
          if (itemStatus === 'running') {
            itemStatus = 'generating';
          } else if (itemStatus === 'failed') {
            itemStatus = 'error';
          }
          // Si une création est restée bloquée en cours depuis plus de 10 minutes, marquer en échec
          if (itemStatus === 'generating' || itemStatus === 'queued') {
            const ageMs = Date.now() - new Date(item.created_at || item.createdAt || 0).getTime();
            if (ageMs > 10 * 60 * 1000) {
              itemStatus = 'error';
            }
          }
          const tokens = item.tokens || (parsedContent && typeof parsedContent === 'object' && (parsedContent.tokens || parsedContent.credits)) || undefined;
          const srvStage = parsedContent && typeof parsedContent === 'object' && typeof parsedContent.stage === 'number' && parsedContent.stage > 0
            ? parsedContent.stage
            : (itemStatus === 'ready' ? 4 : 0);
          const srvPercent = parsedContent && typeof parsedContent === 'object' && typeof parsedContent.progressPercent === 'number' && parsedContent.progressPercent > 0
            ? parsedContent.progressPercent
            : (itemStatus === 'ready' ? 100 : 0);
          const srvProgressText = parsedContent && typeof parsedContent === 'object' && typeof parsedContent.progressText === 'string' && parsedContent.progressText.trim()
            ? parsedContent.progressText.trim()
            : undefined;
          const cleanContent = itemStatus === 'ready' ? unwrapReadyPayload(parsedContent) : parsedContent;
          return {
            ...item,
            id: item.id,
            title: item.title,
            toolType: item.tool_type || item.toolType || item.type,
            type: item.tool_type || item.toolType || item.type,
            content: cleanContent,
            data: cleanContent,
            status: itemStatus,
            stage: srvStage,
            progressPercent: srvPercent,
            progressText: srvProgressText || item.progressText,
            tokens,
            credits: tokens,
            sourceFileName: item.source_file_name || item.sourceFileName,
            createdAt: item.created_at || item.createdAt,
            isPinned: Boolean(item.is_pinned || item.isPinned),
          };
        });

        const map = new Map<string, any>();
        d1Items.forEach((it: any) => map.set(it.id, it));

        // Fusionner intelligemment avec le cache local le plus récent pour ne jamais perdre les tâches 2, 3, 4+ ni faire reculer l'étape
        const now = Date.now();
        latestLocalItems.forEach((it: any) => {
          const age = now - new Date(it.createdAt || 0).getTime();
          if (!map.has(it.id)) {
            if (((it.status === 'generating' || it.status === 'queued') && age < 10 * 60 * 1000) || (it.status === 'ready' && age < 120 * 1000)) {
              map.set(it.id, it);
            }
          } else {
            const d1It = map.get(it.id);
            // Si la tâche vient de se terminer localement mais que D1 avait encore 'generating'/'queued'
            if (it.status === 'ready' && it.content && (d1It.status === 'generating' || d1It.status === 'queued')) {
              map.set(it.id, it);
            } else if (d1It.status === 'generating' || (it.status === 'generating' && d1It.status === 'queued')) {
              const d1Stage = Number(d1It.stage || 0);
              const localStage = Number(it.stage || 0);
              const d1Pct = Number(d1It.progressPercent || 0);
              const localPct = Number(it.progressPercent || 0);
              const bestStage = Math.max(d1Stage, localStage);
              const bestPct = Math.max(d1Pct, localPct);
              const d1IsAhead = d1Stage > localStage || (d1Stage === localStage && d1Pct >= localPct && Boolean(d1It.progressText));
              map.set(it.id, {
                ...d1It,
                status: 'generating',
                stage: bestStage || undefined,
                progressPercent: bestPct || undefined,
                progressText: d1IsAhead
                  ? (d1It.progressText || it.progressText || 'Analyse du sujet et des sources…')
                  : (it.progressText || d1It.progressText || 'Analyse du sujet et des sources…'),
              });
            }
          }
        });

        // S'assurer que toutes les tâches actives du gestionnaire des 3 agents sont présentes avec leur palier monotone le plus avancé
        activeBgTasks.forEach(task => {
          if (!task.creationId || (task.status !== 'running' && task.status !== 'queued')) return;
          const mappedStatus = task.status === 'running' ? 'generating' : 'queued';
          if (!map.has(task.creationId)) {
            if (now - Number(task.enqueuedAt || now) > 10 * 60 * 1000) return;
            map.set(task.creationId, {
              id: task.creationId,
              conversationId: task.conversationId,
              title: task.title || 'Création Studio',
              toolType: task.toolType || task.requestedType || 'creation',
              type: task.toolType || task.requestedType || 'creation',
              sourceFileName: task.mainDocName,
              createdAt: new Date(task.enqueuedAt || now).toISOString(),
              status: mappedStatus,
              stage: Number(task.stage || 0) || (mappedStatus === 'generating' ? 1 : 0),
              progressPercent: Number(task.progressPercent || 0) || (mappedStatus === 'generating' ? 14 : 6),
              progressText: task.progressText || (mappedStatus === 'queued' ? 'En attente...' : 'Analyse du sujet et des sources…'),
              content: null,
            });
          } else {
            const existing = map.get(task.creationId);
            if (existing.status === 'generating' || (mappedStatus === 'generating' && existing.status === 'queued')) {
              const exStage = Number(existing.stage || 0);
              const tStage = Number(task.stage || 0);
              const exPct = Number(existing.progressPercent || 0);
              const tPct = Number(task.progressPercent || 0);
              const bestStage = Math.max(exStage, tStage);
              const bestPct = Math.max(exPct, tPct);
              const taskIsAhead = tStage > exStage || (tStage === exStage && tPct > exPct);
              map.set(task.creationId, {
                ...existing,
                status: 'generating',
                stage: bestStage || existing.stage,
                progressPercent: bestPct || existing.progressPercent,
                progressText: taskIsAhead
                  ? (task.progressText || existing.progressText)
                  : (existing.progressText || task.progressText || 'Analyse du sujet et des sources…'),
              });
            }
          }
        });

        const merged = Array.from(map.values()).sort((a, b) => {
          const da = new Date(a.createdAt || 0).getTime();
          const db = new Date(b.createdAt || 0).getTime();
          return db - da;
        });

        setSavedCreations(merged);
        persistCreationsLocally(merged);

        // Phase 3 : Synchroniser en direct l'écran de progression 4 étapes de manière strictement monotone (ne recule jamais)
        setActiveCreation((prev) => {
          if (!prev) return prev;
          const updatedActive = merged.find((m: any) => m.id === prev.id);
          if (!updatedActive) return prev;
          if (updatedActive.status === 'generating') {
            const prevStage = Number(prev.stage || 0);
            const prevPct = Number(prev.progressPercent || 0);
            const updStage = Number(updatedActive.stage || 0);
            const updPct = Number(updatedActive.progressPercent || 0);
            const nextStage = Math.max(prevStage, updStage);
            const nextPct = Math.max(prevPct, updPct);
            const advanced = updStage > prevStage || updPct > prevPct;

            if (nextStage > 0) {
              setLiveStage((cur) => Math.max(cur, nextStage));
            }
            if (nextPct > 0) {
              setLivePercent((cur) => Math.max(cur, nextPct));
            }
            if (
              updatedActive.progressText &&
              (advanced || (updStage >= prevStage && updatedActive.progressText !== 'Création en cours...'))
            ) {
              setLiveStatusText(updatedActive.progressText);
            }
            return {
              ...prev,
              ...updatedActive,
              stage: nextStage || prev.stage,
              progressPercent: nextPct || prev.progressPercent,
              progressText: advanced
                ? (updatedActive.progressText || prev.progressText)
                : (prev.progressText || updatedActive.progressText),
            };
          }
          if (updatedActive.status === 'ready' && (prev.status === 'generating' || prev.status === 'queued' || !prev.content)) {
            setLiveStage(4);
            setLivePercent(100);
            setCreationPhase('idle');
            return updatedActive;
          }
          if (updatedActive.status === 'error' || updatedActive.status === 'failed' || updatedActive.content?.status === 'failed') {
            setCreationPhase('idle');
            return { ...prev, ...updatedActive, status: 'error' };
          }
          return prev;
        });
      }
    } catch (err) {
      console.warn('[RightMenu] Erreur synchronisation créations D1:', err);
    } finally {
      fetchCreationsInFlightRef.current = false;
      setIsLoadingCreations(false);
      setIsDrawerSkeletonVisible(false);
    }
  };

  // Synchronisation initiale + réveil unique (focus, retour sur l'onglet, reconnexion réseau)
  // Un seul écouteur protégé par anti-doublon (cooldown 2s + in-flight guard) évite les rafales D1
  useEffect(() => {
    fetchUserCreations({ force: true, showSkeleton: true });

    const handleWakeSync = () => {
      // Si aiBackgroundManager suit déjà activement des tâches en cours, il pousse déjà les événements à RightMenu
      if (aiBackgroundManager.getRunningCount() > 0) return;
      fetchUserCreations();
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') handleWakeSync();
    };

    window.addEventListener('focus', handleWakeSync);
    window.addEventListener('online', handleWakeSync);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.removeEventListener('focus', handleWakeSync);
      window.removeEventListener('online', handleWakeSync);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  useEffect(() => {
    if (isRightDrawerOpen) {
      fetchUserCreations({ force: true, showSkeleton: true });
    }
  }, [isRightDrawerOpen]);

  // Polling de secours UNIQUEMENT si une création est en cours dans D1 sans que aiBackgroundManager ne la suive déjà
  // (ex. lancée depuis un autre appareil). Dépendance booléenne stable pour ne jamais recréer l'intervalle en boucle.
  const hasGeneratingCreations = useMemo(
    () =>
      savedCreations.some(
        c =>
          c.status === 'generating' ||
          c.status === 'queued' ||
          (c.content && (c.content.status === 'generating' || c.content.status === 'queued'))
      ),
    [savedCreations]
  );

  useEffect(() => {
    if (!hasGeneratingCreations) return;

    const interval = setInterval(() => {
      // Éviter tout doublon D1 lorsque le poller central aiBackgroundManager est déjà actif
      if (aiBackgroundManager.getRunningCount() > 0) return;
      fetchUserCreations();
    }, 6000);

    return () => clearInterval(interval);
  }, [hasGeneratingCreations]);

  useEffect(() => {
    const handleCreationsUpdated = () => {
      setSavedCreations(getStoredCreations());
    };
    const handleAccountRestored = () => {
      const uid = getCurrentUserId() || localStorage.getItem('studycloud_user_id');
      if (!uid || uid === 'default-user') {
        setSavedCreations([]);
        setActiveCreation(null);
        return;
      }
      setSavedCreations([]);
      setIsDrawerSkeletonVisible(true);
      fetchUserCreations({ force: true, showSkeleton: true });
    };
    window.addEventListener('studycloud_creations_updated', handleCreationsUpdated);
    window.addEventListener('unifolder_data_restored', handleAccountRestored);
    return () => {
      window.removeEventListener('studycloud_creations_updated', handleCreationsUpdated);
      window.removeEventListener('unifolder_data_restored', handleAccountRestored);
    };
  }, []);

  useEffect(() => {
    const handleSaved = (e: any) => {
      if (e?.detail?.creation) {
        const item = e.detail.creation;
        setSavedCreations(prev => {
          const updated = [item, ...prev.filter(c => c.id !== item.id)];
          persistCreationsLocally(updated);
          return updated;
        });
      }
      fetchUserCreations({ force: true });
    };
    window.addEventListener('studycloud-creation-saved', handleSaved);
    return () => window.removeEventListener('studycloud-creation-saved', handleSaved);
  }, []);

  useEffect(() => {
    const handleRestored = () => {
      setSavedCreations(getStoredCreations());
      fetchUserCreations({ force: true });
    };
    window.addEventListener('unifolder_data_restored', handleRestored);
    return () => window.removeEventListener('unifolder_data_restored', handleRestored);
  }, []);

  const [sessionDocSnap, setSessionDocSnap] = useState<SessionDocumentsSnapshot>(() =>
    getSessionDocumentsSnapshot()
  );

  useEffect(() => {
    return subscribeSessionDocuments((snap) => {
      setSessionDocSnap(snap);
    });
  }, []);

  const resolvedDocName = useMemo(() => {
    return activePreviewItem?.name || activePreviewItem?.title || activePreviewItem?.fileName || '';
  }, [activePreviewItem]);

  const activeDocSessionState = useMemo(() => {
    if (!activePreviewItem) return null;
    const stableId = resolveItemStableFileId(activePreviewItem);
    const normName = resolvedDocName.trim().toLowerCase();
    return (
      sessionDocSnap.documents.find(
        (d) =>
          (stableId && (d.fileId === stableId || d.id === stableId)) ||
          (normName && d.fileName.trim().toLowerCase() === normName)
      ) || null
    );
  }, [activePreviewItem, resolvedDocName, sessionDocSnap.documents]);

  const isActiveDocIndexing = Boolean(
    activeDocSessionState?.status === 'extracting' ||
    activeDocSessionState?.status === 'indexing' ||
    (!activePreviewItem && sessionDocSnap.isAnyProcessing)
  );

  // Bloquer et rendre transparentes les cartes du Studio de Créations UNIQUEMENT pendant que l'IA répond en direct dans le chat
  // (rester 100% cliquable si seuls des agents de création travaillent en arrière-plan).
  const [isChatAiBusy, setIsChatAiBusy] = useState<boolean>(() =>
    typeof window !== 'undefined' ? Boolean((window as any).__studycloudChatBusy) : false
  );

  useEffect(() => {
    const onChatBusyChanged = (ev: any) => {
      setIsChatAiBusy(Boolean(ev?.detail?.isChatBusy));
    };
    window.addEventListener('studycloud-chat-busy-changed', onChatBusyChanged as any);
    return () => {
      window.removeEventListener('studycloud-chat-busy-changed', onChatBusyChanged as any);
    };
  }, []);

  const isStudioCardsBlocked = isActiveDocIndexing || isChatAiBusy;

  const effectivePrimarySessionDoc = useMemo(() => {
    return (
      sessionDocSnap.primaryDocument ||
      sessionDocSnap.readyDocuments[sessionDocSnap.readyDocuments.length - 1] ||
      null
    );
  }, [sessionDocSnap.primaryDocument, sessionDocSnap.readyDocuments]);

  const effectiveDocName = useMemo(() => {
    return resolvedDocName || effectivePrimarySessionDoc?.fileName || '';
  }, [resolvedDocName, effectivePrimarySessionDoc]);

  // Effet machine à écrire pour le titre de proposition IA (comme quand l'IA écrit à l'arrivée dans le chat)
  const [displayedSubtitle, setDisplayedSubtitle] = useState<string>('');
  const [isTypingSubtitle, setIsTypingSubtitle] = useState<boolean>(true);
  const typewriterTimeoutRef = useRef<any[]>([]);

  useEffect(() => {
    typewriterTimeoutRef.current.forEach(clearTimeout);
    typewriterTimeoutRef.current = [];

    const fullSubtitle = effectiveDocName
      ? `${tStudy('interactive_for_doc_prefix', 'Créations interactives pour')} « ${effectiveDocName} » :`
      : tStudy('custom_interactive_creations', "Créations interactives sur mesure :");

    setDisplayedSubtitle('');
    setIsTypingSubtitle(true);

    for (let i = 1; i <= fullSubtitle.length; i++) {
      const t = setTimeout(() => {
        setDisplayedSubtitle(fullSubtitle.slice(0, i));
        if (i === fullSubtitle.length) {
          setIsTypingSubtitle(false);
        }
      }, i * 16);
      typewriterTimeoutRef.current.push(t);
    }

    return () => {
      typewriterTimeoutRef.current.forEach(clearTimeout);
      typewriterTimeoutRef.current = [];
    };
  }, [effectiveDocName, studyLang]);

  // Définition des cartes de créations réelles StudyCloud (exactement comme sur le schéma d'architecture)
  const proposalCards: CreationProposalCard[] = useMemo(() => [
    {
      id: 'questionnaire',
      title: getLocalizedModuleTitle('questionnaire'),
      iconColor: '#06b6d4',
      icon: (
        <div className="flex items-center justify-center w-5 h-5 text-[#06b6d4]">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
            <rect width="15" height="15" x="4.5" y="4.5" rx="3.5" />
            <path d="M9.5 9a2.5 2.5 0 0 1 4.5 1.5c0 1.5-2 2-2 2" />
            <circle cx="12" cy="15.5" r="0.75" fill="currentColor" />
          </svg>
        </div>
      ),
      toolType: 'questionnaire',
      getPrompt: (doc) => doc
        ? `Conçois un Questionnaire Quiz QCM interactif sur « ${doc} » avec 4 options par question et explications pédagogiques.`
        : "Conçois un Questionnaire Quiz QCM interactif avec 4 options par question et explications pédagogiques pour tester mes connaissances."
    },
    {
      id: 'questionnaire-test',
      title: getLocalizedModuleTitle('questionnaire-test'),
      badge: tStudy('badge_graded_test', 'Test Noté'),
      iconColor: '#fb923c',
      icon: (
        <div className="flex items-center justify-center w-5 h-5 text-[#fb923c]">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
            <circle cx="12" cy="12" r="9" />
            <polyline points="12 6 12 12 16 14" />
          </svg>
        </div>
      ),
      toolType: 'questionnaire-test',
      getPrompt: (doc) => doc
        ? `Prépare une Épreuve de Questionnaire Test noté avec chronomètre et barème sur « ${doc} » pour évaluer mes acquis en conditions réelles.`
        : "Prépare une Épreuve de Questionnaire Test noté avec chronomètre et barème pour évaluer mes acquis en conditions réelles."
    },
    {
      id: 'vrai-ou-faux',
      title: getLocalizedModuleTitle('vrai-ou-faux'),
      iconColor: '#10b981',
      icon: (
        <div className="flex items-center justify-center w-5 h-5 text-[#10b981]">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
            <circle cx="12" cy="12" r="9" />
            <path d="m9 12 2 2 4-4" />
          </svg>
        </div>
      ),
      toolType: 'vrai-ou-faux',
      getPrompt: (doc) => doc
        ? `Crée une série d'affirmations interactives Vrai ou Faux avec justifications détaillées et pièges fréquents sur « ${doc} ».`
        : "Crée une série d'affirmations interactives Vrai ou Faux avec justifications détaillées et pièges fréquents."
    },
    {
      id: 'vrai-ou-faux-test',
      title: getLocalizedModuleTitle('vrai-ou-faux-test'),
      badge: tStudy('badge_exam', 'Épreuve'),
      iconColor: '#14b8a6',
      icon: (
        <div className="flex items-center justify-center w-5 h-5 text-[#14b8a6]">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
            <path d="m9 11 3 3L22 4" />
            <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
            <path d="m6 8 3 3" />
            <path d="m9 8-3 3" />
          </svg>
        </div>
      ),
      toolType: 'vrai-ou-faux-test',
      getPrompt: (doc) => doc
        ? `Prépare une Épreuve de Vrai ou Faux Test notée sur « ${doc} » où toutes les réponses sont validées ensemble avec score et corrigé détaillé.`
        : "Prépare une Épreuve de Vrai ou Faux Test notée où toutes les réponses sont validées ensemble avec score et corrigé détaillé."
    },
    {
      id: 'carte-mentale',
      title: getLocalizedModuleTitle('carte-mentale'),
      iconColor: '#0ea5e9',
      icon: (
        <div className="flex items-center justify-center w-5 h-5 text-[#0ea5e9]">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
            <rect width="5" height="5" x="3" y="10" rx="1" />
            <rect width="5" height="5" x="16" y="5" rx="1" />
            <rect width="5" height="5" x="16" y="14" rx="1" />
            <path d="M8 12.5h4v-5h4M12 12.5v4h4" />
          </svg>
        </div>
      ),
      toolType: 'carte-mentale',
      getPrompt: (doc) => doc
        ? `Conçois une Carte Mentale interactive et arborescente des concepts fondamentaux de « ${doc} » avec thème central et branches hiérarchiques.`
        : "Conçois une Carte Mentale interactive et arborescente des concepts fondamentaux avec branches hiérarchiques."
    },
    {
      id: 'carte-mentale-2',
      title: getLocalizedModuleTitle('carte-mentale-2'),
      badge: tStudy('badge_conceptual', 'Conceptuelle'),
      iconColor: '#0284c7',
      icon: (
        <div className="flex items-center justify-center w-5 h-5 text-[#0284c7]">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
            <rect width="6" height="4" x="2" y="3" rx="1" />
            <rect width="6" height="4" x="9" y="17" rx="1" />
            <rect width="6" height="4" x="16" y="3" rx="1" />
            <path d="M5 7v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7" />
            <path d="M12 13v4" />
          </svg>
        </div>
      ),
      toolType: 'carte-mentale-2',
      getPrompt: (doc) => doc
        ? `Conçois une Carte Conceptuelle modélisant l'architecture et les relations de « ${doc} » en blocs hiérarchiques et connecteurs.`
        : "Conçois une Carte Conceptuelle modélisant l'architecture et les relations clés en blocs hiérarchiques et connecteurs."
    },
    {
      id: 'carte-memoire',
      title: getLocalizedModuleTitle('carte-memoire'),
      iconColor: '#f59e0b',
      icon: (
        <div className="flex items-center justify-center w-5 h-5 text-[#f59e0b]">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
            <rect width="11" height="14" x="4" y="6" rx="2" />
            <path d="M8 3h7a2 2 0 0 1 2 2v11" />
          </svg>
        </div>
      ),
      toolType: 'carte-memoire',
      getPrompt: (doc) => doc
        ? `Crée un jeu complet de Cartes Mémoires interactives (Flashcards) pour réviser et mémoriser « ${doc} » (recto question/notion, verso réponse/détail).`
        : "Crée un jeu complet de Cartes Mémoires interactives (Flashcards) pour réviser et mémoriser les notions clés."
    },
    {
      id: 'resume',
      title: getLocalizedModuleTitle('resume'),
      iconColor: '#ec4899',
      icon: (
        <div className="flex items-center justify-center w-5 h-5 text-[#ec4899]">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
            <polyline points="14 2 14 8 20 8" />
            <line x1="16" y1="13" x2="8" y2="13" />
            <line x1="16" y1="17" x2="8" y2="17" />
          </svg>
        </div>
      ),
      toolType: 'resume',
      getPrompt: (doc) => doc
        ? `Extrais l'ensemble des 4 paliers thématiques, concepts, figures, schémas, illustrations et formules mathématiques en KaTeX du document « ${doc} » pour rédiger une Fiche de Résumé et Synthèse complète, explicative et approfondie (style masterclass du chat), avec le thème bien encadré, grands piliers développés, définitions clés, formulaire exhaustif avec fractions verticales, tableau comparatif, pièges d'examen et exemple d'application pas-à-pas.`
        : "Extrais et structure l'ensemble des 4 paliers thématiques, concepts et formules mathématiques en KaTeX pour rédiger une Fiche de Résumé et Synthèse complète, explicative et approfondie (style masterclass du chat), avec le thème bien encadré, grands piliers développés, définitions clés, formulaire exhaustif avec fractions verticales, tableau comparatif, pièges d'examen et exemple d'application pas-à-pas."
    },
    {
      id: 'exercices-ecrits',
      title: getLocalizedModuleTitle('exercices-ecrits'),
      iconColor: '#f59e0b',
      icon: (
        <div className="flex items-center justify-center w-5 h-5 text-[#f59e0b]">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
            <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
            <path d="m15 5 4 4" />
          </svg>
        </div>
      ),
      toolType: 'exercices-ecrits',
      getPrompt: (doc) => doc
        ? `Extrais l'ensemble des piliers thématiques, concepts, figures, schémas, illustrations et formules mathématiques en KaTeX du document « ${doc} » pour concevoir une épreuve d'Exercices Écrits complète de 8 à 10 questions progressives, avec barème sur 20 points, énoncés rigoureux et corrigé pas-à-pas détaillé.`
        : "Extrais et structure l'ensemble des piliers thématiques, concepts et formules mathématiques en KaTeX pour concevoir une épreuve d'Exercices Écrits complète de 8 à 10 questions progressives, avec barème sur 20 points, énoncés rigoureux et corrigé pas-à-pas détaillé."
    },
    {
      id: 'devoir-complet',
      title: getLocalizedModuleTitle('devoir-complet'),
      badge: tStudy('badge_official_exam', 'Examen'),
      iconColor: '#f43f5e',
      icon: (
        <div className="flex items-center justify-center w-5 h-5 text-[#f43f5e]">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
            <path d="M22 10v6M2 10l10-5 10 5-10 5z" />
            <path d="M6 12v5c3 3 9 3 12 0v-5" />
          </svg>
        </div>
      ),
      toolType: 'devoir-complet',
      getPrompt: (doc) => doc
        ? `Extrais l'ensemble des piliers thématiques, concepts, figures, schémas, illustrations et formules mathématiques en KaTeX du document « ${doc} » pour concevoir une Épreuve Complète de Devoir d'Examen sur 20 points découpée en 3 Exercices officiels (Problème analytique 8 pts, QCM 6 pts, Vrai ou Faux 6 pts) avec barème strict et corrigé pas-à-pas détaillé.`
        : "Extrais et structure l'ensemble des piliers thématiques, concepts et formules mathématiques en KaTeX pour concevoir une Épreuve Complète de Devoir d'Examen sur 20 points découpée en 3 Exercices officiels (Problème analytique 8 pts, QCM 6 pts, Vrai ou Faux 6 pts) avec barème strict et corrigé pas-à-pas détaillé."
    },
    {
      id: 'image-generation',
      title: 'Créer une image',
      iconColor: '#22d3ee',
      icon: (
        <div className="flex items-center justify-center w-5 h-5 text-[#22d3ee]">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
            <rect width="15" height="15" x="4.5" y="4.5" rx="3.5" />
            <circle cx="9" cy="9" r="1.6" />
            <path d="m6 17 4-4 3 3 4-4 1.5 1.5" />
          </svg>
        </div>
      ),
      toolType: 'image-generation',
      getPrompt: (doc) => doc
        ? `Crée une image fidèle au cours « ${doc} » : analyse d'abord le document avec tes outils de lecture, puis génère l'image dans Mes Créations.`
        : "Crée une image"
    },
    {
      id: 'image-enhance',
      title: 'Améliorer une image',
      iconColor: '#f472b6',
      icon: (
        <div className="flex items-center justify-center w-5 h-5 text-[#f472b6]">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
            <path d="m5 19 10-10" />
            <path d="m14.5 3.5 1 2.5 2.5 1-2.5 1-1 2.5-1-2.5-2.5-1 2.5-1z" />
            <path d="M19 15l.7 1.8 1.8.7-1.8.7L19 20l-.7-1.8-1.8-.7 1.8-.7z" />
          </svg>
        </div>
      ),
      toolType: 'image-enhance',
      getPrompt: () => "Améliore et corrige la photo sélectionnée ou jointe (netteté, couleurs, éclairage) sans changer le sujet."
    }
  ], []);

  // Déclenchement de la création lors de l'appui sur une carte (avec option Partie suivante progressive)
  const handleSelectCard = (
    card: CreationProposalCard,
    extraOptions?: { requestedPartIndex?: number | null; partLabel?: string; nextStyleLabel?: string }
  ) => {
    // 0. Si pas de connexion Internet : le menu reste normal avec les cartes
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setCreationPhase('idle');
      setActiveCreation(null);
      return;
    }

    // 0b. Empêcher le lancement pendant l'indexation d'un document ou tant que l'IA répond en direct dans le chat
    if (isStudioCardsBlocked) {
      return;
    }

    const promptToSend = card.getPrompt(effectiveDocName);
    const hasDoc = Boolean(effectiveDocName && effectiveDocName.trim().length > 0);

    // VÉRIFICATION OBLIGATOIRE avant toute génération d'image / infographie / retouche photo :
    // Ne jamais lancer automatiquement (évite toute dépense involontaire et permet de choisir
    // entre fichier joint, idée libre / imaginaire ou photo à retoucher).
    if (
      card.toolType === 'infographie-image' ||
      card.toolType === 'image-generation' ||
      card.toolType === 'image-enhance'
    ) {
      setActiveCreation(null);
      setCreationPhase('idle');
      setPendingVisualVerify({
        toolType: card.toolType as VisualToolType,
        cardTitle: card.title,
        initialPrompt: '',
      });
      return;
    }

    // Cas spécial 'pdf' :
    // On bascule dans le chat pour que l'IA engage la proposition interactive avec [QUESTIONS_SUGGÉRÉES]
    if (card.id === 'pdf') {
      window.dispatchEvent(new CustomEvent('open-assistant-chat'));
      window.dispatchEvent(new CustomEvent('switch-mobile-tab', { detail: { tab: 0 } }));
      setActiveCreation(null);
      setCreationPhase('idle');
      window.dispatchEvent(new CustomEvent('studycloud-trigger-creation', {
        detail: {
          prompt: promptToSend,
          toolType: card.id === 'pdf' ? undefined : card.toolType,
          cardTitle: card.title,
          docName: effectiveDocName,
          isCreation: false,
          hasDocument: hasDoc,
          source: 'right-menu-cards'
        }
      }));
      return;
    }

    // Si aucun document n'est ouvert ni en mémoire de session :
    // Ouvrir la même fenêtre de création propre pour tous les autres modèles (sujet libre)
    if (!hasDoc) {
      setActiveCreation(null);
      setCreationPhase('idle');
      setPendingVisualVerify({
        toolType: card.toolType as VisualToolType,
        cardTitle: card.title,
        initialPrompt: '',
        initialSourceMode: 'custom',
      });
      return;
    }

    // Document actif (ou mémorisé dans la session) détecté : déclenchement DIRECT et INSTANTANÉ de l'agent de création
    // Sans basculer l'onglet mobile vers le chat, afin que l'utilisateur voie immédiatement la progression 4 étapes !
    setActiveCreation(null);
    setCreationPhase('creating');
    setGeneratingToolTitle(card.title);
    setLiveStage(1);
    setLivePercent(14);
    setLiveStatusText(
      extraOptions?.partLabel
        ? `Analyse ciblée (${extraOptions.partLabel})…`
        : "Analyse du document et préparation..."
    );

    const effectivePrimaryFileId =
      (activePreviewItem ? resolveItemStableFileId(activePreviewItem) : '') ||
      effectivePrimarySessionDoc?.fileId ||
      '';

    window.dispatchEvent(new CustomEvent('studycloud-trigger-creation', {
      detail: {
        prompt: promptToSend,
        toolType: card.toolType,
        cardTitle: card.title,
        docName: effectiveDocName,
        primaryFileId: effectivePrimaryFileId || undefined,
        requestedPartIndex:
          typeof extraOptions?.requestedPartIndex === 'number' && extraOptions.requestedPartIndex >= 1
            ? extraOptions.requestedPartIndex
            : undefined,
        isCreation: true,
        hasDocument: true,
        directLaunch: true,
        source: 'right-menu-cards'
      }
    }));
  };

  // Confirmation explicite depuis la fenêtre de création (tous les modèles : visuels & pédagogiques)
  const handleConfirmVisualVerify = (payload: VisualVerifyConfirmPayload) => {
    setPendingVisualVerify(null);
    const matchingCard = proposalCards.find((c) => c.toolType === payload.toolType);
    const cardTitle =
      matchingCard?.title ||
      (payload.toolType === 'infographie-image'
        ? 'Infographie'
        : payload.toolType === 'image-enhance'
        ? 'Améliorer une image'
        : payload.toolType === 'image-generation'
        ? 'Créer une image'
        : CREATION_NAME_MAP[payload.toolType] || 'Création');

    const isVisual =
      payload.toolType === 'infographie-image' ||
      payload.toolType === 'image-generation' ||
      payload.toolType === 'image-enhance';

    const effectiveSourceMode: 'file' | 'custom' =
      payload.toolType === 'image-generation' ? 'custom' : payload.sourceMode;

    let composedPrompt = '';
    if (payload.toolType === 'infographie-image') {
      composedPrompt =
        effectiveSourceMode === 'file'
          ? payload.userPrompt
            ? `Crée une infographie EN IMAGE du cours « ${payload.docName} ». Sujet : ${payload.userPrompt}`
            : `Crée une infographie EN IMAGE complète du cours « ${payload.docName} » couvrant toutes les parties.`
          : `Crée une infographie EN IMAGE. Sujet : ${payload.userPrompt}`;
    } else if (payload.toolType === 'image-enhance') {
      composedPrompt = payload.userPrompt || "Améliorer la netteté, l'éclairage et les couleurs sans changer le sujet.";
    } else if (payload.toolType === 'image-generation') {
      composedPrompt = `Crée une image. Sujet : ${payload.userPrompt}`;
    } else {
      const basePrompt = matchingCard
        ? matchingCard.getPrompt(effectiveSourceMode === 'file' ? payload.docName : payload.userPrompt)
        : `Crée ${cardTitle} sur : ${payload.userPrompt || payload.docName}`;
      composedPrompt =
        effectiveSourceMode === 'file'
          ? payload.userPrompt
            ? `${basePrompt} Précision demandée : ${payload.userPrompt}`
            : basePrompt
          : `${basePrompt} Sujet précis demandé par l'utilisateur : ${payload.userPrompt}`;
    }

    setActiveCreation(null);
    setCreationPhase('creating');
    setGeneratingToolTitle(cardTitle);
    setLiveStage(1);
    setLivePercent(16);
    setLiveStatusText(
      payload.toolType === 'infographie-image'
        ? "Analyse du sujet et préparation de l'infographie..."
        : payload.toolType === 'image-enhance'
        ? 'Analyse de la photo et préparation de la retouche...'
        : payload.toolType === 'image-generation'
        ? "Préparation et génération de l'image..."
        : isVisual
        ? 'Préparation de la création...'
        : 'Analyse du sujet et structuration du contenu...'
    );

    const trimmedUserPrompt = String(payload.userPrompt || '').trim();
    window.dispatchEvent(
      new CustomEvent('studycloud-trigger-creation', {
        detail: {
          prompt: composedPrompt,
          userPrompt: trimmedUserPrompt,
          toolType: payload.toolType,
          cardTitle,
          docName: effectiveSourceMode === 'file' ? payload.docName : '',
          customTitle:
            effectiveSourceMode === 'custom'
              ? trimmedUserPrompt.slice(0, 72)
              : undefined,
          sourceMode: effectiveSourceMode,
          customImageBase64: payload.customImageBase64,
          customImageName: payload.customImageName,
          verifiedByUser: true,
          isCreation: true,
          hasDocument: effectiveSourceMode === 'file',
          directLaunch: true,
          source: 'right-menu-cards',
        },
      })
    );
  };

  const detectedEnhanceImageInfo = useMemo(() => {
    const isImg = (it: any) => {
      if (!it) return false;
      const mime = String(it.mimeType || it.type || '').toLowerCase();
      const name = String(it.name || it.fileName || '').toLowerCase();
      if (mime.includes('svg') || /\.svg$/i.test(name)) return false;
      return Boolean(
        (mime.startsWith('image/') && !mime.includes('svg')) ||
          /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(name)
      );
    };
    if (isImg(activePreviewItem)) {
      return {
        name: String(activePreviewItem?.name || activePreviewItem?.fileName || 'Photo ouverte'),
        previewUrl: String(activePreviewItem?.url || activePreviewItem?.previewUrl || ''),
      };
    }
    const sessImg = (sessionDocSnap.documents || []).find((d: any) => isImg(d));
    if (sessImg) {
      return {
        name: String(sessImg.fileName || 'Photo jointe'),
        previewUrl: '',
      };
    }
    return { name: '', previewUrl: '' };
  }, [activePreviewItem, sessionDocSnap.documents]);

  const handleDownloadCreationFromList = async (e: React.MouseEvent, item: any) => {
    e.stopPropagation();
    if (!item || downloadingCreationId === item.id) return;
    setDownloadingCreationId(item.id);
    try {
      await downloadStudyCreation(item);
    } finally {
      setTimeout(() => setDownloadingCreationId(null), 500);
    }
  };

  // Annulation manuelle de la création depuis l'écran de chargement (Bouton "✕ Annuler" de l'Image 2)
  const handleCancelGeneration = () => {
    const targetId = activeCreation?.id || savedCreations.find(c => c.status === 'generating' || c.status === 'queued')?.id;

    // 1. Fermeture immédiate de l'écran MagicRings (Image 2)
    setCreationPhase('idle');
    setActiveCreation(null);
    setGeneratingToolTitle('');
    setLiveStatusText('');

    if (targetId) {
      aiBackgroundManager.clearTask(targetId);
      window.dispatchEvent(new CustomEvent('studycloud-cancel-creation', { detail: { creationId: targetId } }));

      // 3. Retrait immédiat de la liste locale
      setSavedCreations(prev => {
        const updated = prev.filter(c => c.id !== targetId);
        persistCreationsLocally(updated);
        return updated;
      });

      // 4. Suppression définitive dans Cloudflare D1
      const uid = getCurrentUserId() || localStorage.getItem('studycloud_user_id');
      if (uid && uid !== 'default-user') {
        StudyCloudAPI.deleteAiContent(targetId, uid).catch(err => {
          console.warn('[RightMenu] Erreur suppression annulation D1:', err);
        });
      }
    } else {
      window.dispatchEvent(new CustomEvent('studycloud-cancel-creation'));
    }
  };

  // Utilitaires d'affichage pour les créations
  const getCreationIcon = (toolType?: string) => {
    const norm = (toolType || '').toLowerCase().replace(/_/g, '-');
    const matched = proposalCards.find(c => c.toolType === norm || c.id === norm);
    if (matched) return matched.icon;

    if (norm.includes('quiz') || norm.includes('qcm') || norm.includes('questionnaire')) {
      return (
        <div className="flex items-center justify-center w-5 h-5 text-[#38bdf8]">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
            <circle cx="12" cy="12" r="9" />
            <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
            <path d="M12 17h.01" />
          </svg>
        </div>
      );
    }
    if (norm.includes('mindmap') || norm.includes('mentale')) {
      return (
        <div className="flex items-center justify-center w-5 h-5 text-[#0ea5e9]">
          <Brain className="w-4 h-4" />
        </div>
      );
    }
    if (norm.includes('flashcard') || norm.includes('memoire')) {
      return (
        <div className="flex items-center justify-center w-5 h-5 text-[#f59e0b]">
          <Layers className="w-4 h-4" />
        </div>
      );
    }
    if (norm.includes('resume') || norm.includes('summary')) {
      return (
        <div className="flex items-center justify-center w-5 h-5 text-[#ec4899]">
          <FileText className="w-4 h-4" />
        </div>
      );
    }
    return (
      <div className="flex items-center justify-center w-5 h-5 text-orange-400">
        <Layers className="w-4 h-4" />
      </div>
    );
  };

  const formatCreationDate = (dateStr?: string) => {
    if (!dateStr) return '';
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return '';
      return d.toLocaleDateString('fr-FR', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch {
      return '';
    }
  };

  const handleDeleteCreation = async (e: React.MouseEvent, creationId: string) => {
    e.stopPropagation();
    if (!creationId) return;

    if (!window.confirm('Voulez-vous vraiment supprimer cette création de votre compte ?')) {
      return;
    }

    aiBackgroundManager.clearTask(creationId);
    window.dispatchEvent(new CustomEvent('studycloud-cancel-creation', { detail: { creationId } }));

    // 2. Si c'était la création en cours affichée sur l'écran (Image 2), refermer et réinitialiser immédiatement
    if (activeCreation?.id === creationId || creationPhase === 'creating') {
      setActiveCreation(null);
      setCreationPhase('idle');
      setGeneratingToolTitle('');
      setLiveStatusText('');
    }

    // 3. Suppression immédiate du state, du cache local et d'IndexedDB
    void deleteCreationFromIdb(creationId);
    setSavedCreations(prev => {
      const updated = prev.filter(c => c.id !== creationId);
      persistCreationsLocally(updated);
      return updated;
    });

    // 4. Suppression définitive dans Cloudflare D1
    const uid = getCurrentUserId() || localStorage.getItem('studycloud_user_id');
    if (uid && uid !== 'default-user') {
      try {
        setDeletingId(creationId);
        await StudyCloudAPI.deleteAiContent(creationId, uid);
      } catch (err) {
        console.error('[RightMenu] Erreur suppression création D1:', err);
      } finally {
        setDeletingId(null);
      }
    }
  };

  const formatCreationSizeBadge = (item: any): string => {
    try {
      const rawContent = typeof item?.content === 'string' ? item.content : JSON.stringify(item?.content || {});
      const totalBytes = new TextEncoder().encode(`${item?.title || ''}${rawContent}${item?.sourceFileName || ''}`).length + 160;
      if (totalBytes < 1024) return `${totalBytes} o`;
      if (totalBytes < 1024 * 1024) return `${(totalBytes / 1024).toFixed(1)} Ko`;
      return `${(totalBytes / (1024 * 1024)).toFixed(2)} Mo`;
    } catch {
      return '';
    }
  };

  const handleStartRenameCreation = (e: React.MouseEvent, item: any) => {
    e.stopPropagation();
    setRenamingId(item.id);
    setRenameDraft(localizeCardTitle(item.title || 'Création sans titre', item.toolType || item.type));
  };

  const handleCancelRenameCreation = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setRenamingId(null);
    setRenameDraft('');
  };

  const handleConfirmRenameCreation = async (e: React.MouseEvent | React.FormEvent, creationId: string) => {
    e.stopPropagation();
    if ('preventDefault' in e) e.preventDefault();
    const trimmed = renameDraft.trim().slice(0, 180);
    if (!trimmed) {
      setRenamingId(null);
      return;
    }
    setSavedCreations(prev => {
      const updated = prev.map(c => c.id === creationId ? { ...c, title: trimmed } : c);
      persistCreationsLocally(updated);
      return updated;
    });
    if (activeCreation?.id === creationId) {
      setActiveCreation((prev: any) => prev ? { ...prev, title: trimmed } : prev);
    }
    setRenamingId(null);
    const uid = getCurrentUserId() || localStorage.getItem('studycloud_user_id');
    if (uid && uid !== 'default-user') {
      try {
        setSavingRenameId(creationId);
        await StudyCloudAPI.renameAiContent(creationId, trimmed);
      } catch (err) {
        console.warn('[RightMenu] Erreur renommage création D1:', err);
      } finally {
        setSavingRenameId(null);
      }
    }
  };

  const handleOpenSavedCreation = (item: any) => {
    setIsRightDrawerOpen(false);

    const hasInlinePayload = Boolean(item.content || item.data || item.contentJson || item.content_json);

    // Si la création est marquée prête mais provient du résumé léger localStorage (contenu stocké dans IndexedDB/D1),
    // hydrater le contenu complet sans afficher l'écran de génération !
    const isSummaryReadyWithoutPayload =
      !hasInlinePayload &&
      item.status !== 'generating' &&
      item.status !== 'queued' &&
      item.status !== 'error' &&
      item.status !== 'failed';

    if (isSummaryReadyWithoutPayload && item.id) {
      setActiveCreation(item);
      setCreationPhase('idle');
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('switch-mobile-tab', { detail: { tab: 2 } }));
      }
      void (async () => {
        const uid = getCurrentUserId() || localStorage.getItem('studycloud_user_id');
        const cached = await getCreationFromIdb(item.id, uid);
        if (cached && (cached.content || cached.data)) {
          handleOpenSavedCreation({ ...item, ...cached });
          return;
        }
        if (!uid || uid === 'default-user') return;
        const single = await StudyCloudAPI.getAiContentById(uid, item.id).catch(() => null);
        const full = single?.item || (Array.isArray(single?.data) ? single.data[0] : null);
        if (full && full.content) {
          handleOpenSavedCreation({ ...item, ...full, data: full.content });
        }
      })();
      return;
    }

    // Si la création est encore en cours de génération ou en attente dans la file
    const isStillGenerating =
      item.status === 'generating' ||
      item.status === 'queued' ||
      !hasInlinePayload ||
      item.content?.status === 'generating' ||
      item.content?.status === 'queued';

    if (isStillGenerating) {
      setActiveCreation(item);
      const title = item.title || CREATION_NAME_MAP[item.toolType || item.type] || 'Création Studio';
      setGeneratingToolTitle(title);
      const isQueuedItem = item.status === 'queued' || item.content?.status === 'queued';
      setLiveStage(isQueuedItem ? 0 : Number(item.stage || item.content?.stage || 1));
      setLivePercent(isQueuedItem ? 8 : Number(item.progressPercent || item.content?.progressPercent || 18));
      setLiveStatusText(
        isQueuedItem
          ? "En attente... Démarrage dès qu'une création se termine"
          : (item.progressText || item.content?.progressText || "Étape 1/4 • Analyse du document...")
      );
      setCreationPhase('creating');

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('switch-mobile-tab', { detail: { tab: 2 } }));
      }
      return;
    }

    let parsedContent = item.content || item.data || item.contentJson || item.content_json;
    if (typeof parsedContent === 'string') {
      try {
        parsedContent = JSON.parse(parsedContent);
      } catch {}
    }

    const isFailedItem =
      item.status === 'error' ||
      item.status === 'failed' ||
      item.content?.status === 'failed';

    if (
      !isFailedItem &&
      parsedContent &&
      typeof parsedContent === 'object' &&
      !Array.isArray(parsedContent) &&
      parsedContent.data &&
      typeof parsedContent.data === 'object' &&
      (parsedContent.status === 'ready' || typeof parsedContent.stage === 'number' || typeof parsedContent.progressPercent === 'number')
    ) {
      parsedContent = parsedContent.data;
    }
    if (
      !isFailedItem &&
      parsedContent &&
      typeof parsedContent === 'object' &&
      !Array.isArray(parsedContent) &&
      parsedContent.creation_data &&
      typeof parsedContent.creation_data === 'object'
    ) {
      parsedContent = parsedContent.creation_data;
    }

    const creationToLoad = {
      ...item,
      id: item.id,
      title: item.title || 'Création Studio',
      toolType: item.toolType || item.tool_type || item.type || 'creation',
      type: item.toolType || item.tool_type || item.type || 'creation',
      content: parsedContent,
      data: parsedContent,
      contentJson: parsedContent,
      sourceFileName: item.sourceFileName || item.source_file_name,
      createdAt: item.createdAt || item.created_at,
      status: isFailedItem ? 'error' : 'ready',
    };
    setCreationPhase('idle');
    setActiveCreation(creationToLoad);

    // Basculer sur l'onglet Création si sur mobile
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('switch-mobile-tab', { detail: { tab: 2 } }));
    }
  };

  const filteredCreations = useMemo(() => {
    if (!creationSearch.trim()) return savedCreations;
    const q = creationSearch.toLowerCase().trim();
    return savedCreations.filter(c => {
      const titleMatch = (c.title || '').toLowerCase().includes(q);
      const toolMatch = (c.toolType || c.type || '').toLowerCase().includes(q);
      const docMatch = (c.sourceFileName || '').toLowerCase().includes(q);
      const labelMatch = (CREATION_NAME_MAP[c.toolType] || '').toLowerCase().includes(q);
      return titleMatch || toolMatch || docMatch || labelMatch;
    });
  }, [savedCreations, creationSearch]);

  // Écouteurs d'événements pour le statut en direct de l'IA et la réception de la création
  useEffect(() => {
    const handleCreationReady = (e: any) => {
      const creation = e.detail?.creation || e.detail;
      if (creation) {
        let parsedContent = creation.content || creation.data || creation.contentJson;
        if (typeof parsedContent === 'string') {
          try { parsedContent = JSON.parse(parsedContent); } catch {}
        }

        const normalizedCreation = {
          ...creation,
          id: creation.id || ('ai-' + Date.now()),
          conversationId: creation.conversationId || undefined,
          title: creation.title || 'Création Studio',
          toolType: creation.toolType || creation.type || 'creation',
          type: creation.toolType || creation.type || 'creation',
          content: parsedContent,
          data: parsedContent,
          contentJson: parsedContent,
          tokens: creation.tokens || (parsedContent && typeof parsedContent === 'object' && parsedContent.tokens) || undefined,
          credits: creation.credits || (parsedContent && typeof parsedContent === 'object' && (parsedContent.credits || parsedContent.tokens)) || undefined,
          sourceFileName: creation.sourceFileName || resolvedDocName || undefined,
          createdAt: creation.createdAt || creation.created_at || new Date().toISOString(),
          isPinned: Boolean(creation.isPinned),
          status: 'ready',
        };

        // Si l'utilisateur regardait l'écran d'attente (MagicRings) ou avait ouvert cette création spécifique :
        // on désactive l'écran d'attente et on affiche la création générée.
        // Si l'utilisateur est en train d'étudier une autre création, on ne l'interrompt pas !
        setActiveCreation(prev => {
          if (!prev || prev.id === normalizedCreation.id) {
            setCreationPhase('idle');
            return normalizedCreation;
          }
          return prev;
        });

        // Enregistrement immédiat dans la liste locale de créations (remplace le placeholder "En cours" par la création prête)
        setSavedCreations(prev => {
          const updated = [normalizedCreation, ...prev.filter(c => c.id !== normalizedCreation.id)];
          persistCreationsLocally(updated);
          return updated;
        });

        // Sauvegarde systématique dans la base D1
        const uid = getCurrentUserId() || localStorage.getItem('studycloud_user_id');
        if (uid && uid !== 'default-user' && parsedContent) {
          StudyCloudAPI.saveAiContent({
            id: normalizedCreation.id,
            userId: uid,
            fileId: normalizedCreation.fileId || activePreviewItem?.id || null,
            conversationId: normalizedCreation.conversationId || null,
            toolType: normalizedCreation.toolType,
            title: normalizedCreation.title,
            contentJson: parsedContent,
            sourceFileName: normalizedCreation.sourceFileName,
            isPinned: Boolean(normalizedCreation.isPinned),
          }).then(() => {
            fetchUserCreations();
          }).catch(err => {
            console.warn('[RightMenu] Erreur sauvegarde création D1:', err);
          });
        }
      }
    };

    const handleCreationEnqueued = (e: any) => {
      const detail = e.detail;
      if (!detail) return;
      const placeholder = {
        id: detail.id || detail.creationId,
        conversationId: detail.conversationId,
        title: detail.title || 'Création Studio',
        toolType: detail.toolType || 'creation',
        type: detail.toolType || 'creation',
        sourceFileName: detail.sourceFileName || resolvedDocName || undefined,
        createdAt: detail.createdAt || new Date().toISOString(),
        status: detail.status || (detail.isQueued ? 'queued' : 'generating'),
        progressText: detail.progressText || (detail.status === 'queued' ? 'En attente...' : 'Création en cours...'),
        content: null,
      };

      setSavedCreations(prev => {
        const updated = [placeholder, ...prev.filter(c => c.id !== placeholder.id)];
        persistCreationsLocally(updated);
        return updated;
      });

      // Si c'est une création en arrière-plan (ex: lancée depuis le chat pendant que l'utilisateur discute),
      // L'ESPACE CRÉATION NE DOIT PAS BOUGER ! On ne bascule pas l'écran, les tâches tournent discrètement.
      if (detail.isBackground) {
        return;
      }

      // Si l'utilisateur a directement déclenché la création depuis les cartes de RightMenu
      setActiveCreation(prev => {
        if (prev && prev.id === placeholder.id && prev.status === 'generating') {
          return prev;
        }
        if (!prev || prev.status === 'generating' || prev.status === 'queued' || !prev.content) {
          setGeneratingToolTitle(placeholder.title);
          setLiveStage(placeholder.status === 'queued' ? 0 : 1);
          setLivePercent(placeholder.status === 'queued' ? 6 : 12);
          setLiveStatusText(
            placeholder.status === 'queued'
              ? "En attente... Démarrage dès qu'une création se termine"
              : (placeholder.progressText || 'Analyse du sujet et des sources…')
          );
          setCreationPhase('creating');
          return {
            ...placeholder,
            stage: placeholder.status === 'queued' ? 0 : 1,
            progressPercent: placeholder.status === 'queued' ? 6 : 12,
          };
        }
        return prev;
      });
    };

    const handleCreationStatusChanged = (e: any) => {
      const { creationId, status, progressText, stage, progressPercent, creation, title, toolType, errorText } = e.detail || {};
      if (!creationId) return;

      const hasExplicitStage = typeof stage === 'number' && stage > 0;
      const hasExplicitPercent = typeof progressPercent === 'number' && progressPercent > 0;
      const resolvedStage = hasExplicitStage ? stage : (status === 'ready' ? 4 : 0);
      const resolvedPercent = hasExplicitPercent ? progressPercent : (status === 'ready' ? 100 : 0);

      setSavedCreations(prev => {
        const exists = prev.some(c => c.id === creationId);
        let updated: any[];
        if (exists) {
          updated = prev.map(c => {
            if (c.id === creationId) {
              const newContent = creation?.content || creation?.data || c.content;
              const nextStage = status === 'ready' ? 4 : Math.max(Number(c.stage || 0), resolvedStage);
              const nextPercent = status === 'ready' ? 100 : Math.max(Number(c.progressPercent || 0), resolvedPercent);
              return {
                ...c,
                title: title || creation?.title || c.title,
                status,
                stage: nextStage || c.stage,
                progressPercent: nextPercent || c.progressPercent,
                tokens: creation?.tokens || (creation?.content && creation.content.tokens) || c.tokens,
                credits: creation?.credits || (creation?.content && (creation.content.credits || creation.content.tokens)) || c.credits,
                progressText: (hasExplicitStage || hasExplicitPercent || status !== 'generating')
                  ? (progressText || (status === 'queued' ? 'En attente...' : status === 'ready' ? 'Prêt' : status === 'generating' ? c.progressText : 'Échec • 0 crédit'))
                  : (c.progressText || progressText || 'Analyse du sujet et des sources…'),
                errorText: errorText || c.errorText,
                content: status === 'ready' ? (newContent || c.content) : status === 'error' ? { ...(c.content || {}), status: 'failed', refunded: true, credits: 0, error: errorText || c.content?.error } : c.content,
              };
            }
            return c;
          });
        } else if (title || creation) {
          const newContent = creation?.content || creation?.data || null;
          const newItem = {
            id: creationId,
            title: title || creation?.title || 'Création Studio',
            toolType: toolType || creation?.toolType || creation?.type || 'creation',
            type: toolType || creation?.toolType || creation?.type || 'creation',
            sourceFileName: creation?.sourceFileName || resolvedDocName || undefined,
            createdAt: creation?.createdAt || new Date().toISOString(),
            status,
            stage: resolvedStage || (status === 'generating' ? 1 : 0),
            progressPercent: resolvedPercent || (status === 'generating' ? 12 : 0),
            tokens: creation?.tokens || (creation?.content && creation.content.tokens),
            credits: creation?.credits || (creation?.content && (creation.content.credits || creation.content.tokens)),
            progressText: progressText || (status === 'queued' ? 'En attente...' : status === 'generating' ? 'Analyse du sujet et des sources…' : status === 'ready' ? 'Prêt' : 'Erreur'),
            content: status === 'ready' ? newContent : null,
          };
          updated = [newItem, ...prev];
        } else {
          updated = prev;
        }
        persistCreationsLocally(updated);
        return updated;
      });

      setActiveCreation(prev => {
        if (!prev && (status === 'ready' || status === 'error')) {
          setCreationPhase('idle');
        }
        if (prev && prev.id === creationId) {
          if (status === 'generating') {
            setCreationPhase('creating');
            if (title) setGeneratingToolTitle(title);
            const nextStage = Math.max(Number(prev.stage || 0), resolvedStage || 1);
            const nextPercent = Math.max(Number(prev.progressPercent || 0), resolvedPercent || 12);
            setLiveStage((cur) => Math.max(cur, nextStage));
            setLivePercent((cur) => Math.max(cur, nextPercent));
            if (progressText && (hasExplicitStage || hasExplicitPercent || !prev.progressText || prev.progressText === 'Création en cours...')) {
              setLiveStatusText(progressText);
            }
            return {
              ...prev,
              status: 'generating',
              stage: nextStage,
              progressPercent: nextPercent,
              progressText: (hasExplicitStage || hasExplicitPercent) ? (progressText || prev.progressText) : (prev.progressText || progressText),
            };
          } else if (status === 'queued') {
            setCreationPhase('creating');
            setGeneratingToolTitle(title || prev.title);
            setLiveStage(0);
            setLivePercent(6);
            setLiveStatusText(progressText || "En attente... Démarrage dès qu'une création se termine");
            return { ...prev, status: 'queued', progressText: progressText || 'En attente...' };
          } else if (status === 'ready') {
            let finalContent = creation?.content || creation?.data;
            if (
              finalContent &&
              typeof finalContent === 'object' &&
              !Array.isArray(finalContent) &&
              finalContent.data &&
              typeof finalContent.data === 'object' &&
              (finalContent.status === 'ready' || typeof finalContent.stage === 'number' || typeof finalContent.progressPercent === 'number')
            ) {
              finalContent = finalContent.data;
            }
            if (finalContent && typeof finalContent === 'object' && !Array.isArray(finalContent) && finalContent.creation_data && typeof finalContent.creation_data === 'object') {
              finalContent = finalContent.creation_data;
            }
            setLiveStage(4);
            setLivePercent(100);
            setCreationPhase('idle');
            return {
              ...prev,
              ...(creation || {}),
              content: finalContent || prev.content,
              data: finalContent || prev.data,
              status: 'ready',
            };
          } else if (status === 'insufficient_credits') {
            setCreationPhase('idle');
            setLiveStatusText(errorText || 'Crédit IA insuffisant');
            return null;
          } else if (status === 'error' || status === 'failed') {
            setCreationPhase('idle');
            setLiveStatusText(errorText || "Création non finalisée (0 crédit prélevé)");
            return {
              ...prev,
              status: 'error',
              errorText: errorText || prev.errorText || "La génération n'a pas pu produire un support fiable. Aucun crédit n'a été prélevé (remboursement automatique à 100 %).",
              content: { ...(prev.content || {}), status: 'failed', refunded: true, credits: 0, error: errorText || prev.content?.error },
            };
          }
        } else if (status === 'ready' && creation && creation.content && !prev) {
          // Si aucune autre création n'était ouverte à l'écran, afficher celle qui vient de se terminer
          setCreationPhase('idle');
          return creation;
        }
        return prev;
      });
    };

    const handleOpenCreation = (e: any) => {
      const creation = e.detail?.creation || e.detail?.item || (e.detail?.content || e.detail?.data ? e.detail : null);
      if (creation) {
        handleOpenSavedCreation(creation);
        return;
      }
      const targetId = e.detail?.creationId || e.detail?.id;
      if (targetId) {
        const stored = getStoredCreations();
        const found = stored.find((c: any) => c.id === targetId);
        if (found) {
          handleOpenSavedCreation(found);
        } else {
          fetchUserCreations();
          setIsRightDrawerOpen(true);
        }
      }
    };

    const handleClearCreation = () => {
      setActiveCreation(null);
      setCreationPhase('idle');
    };

    const handleCreationStatus = (e: any) => {
      const detail = e.detail || {};

      // Les événements qui ne concernent pas les créations sont totalement ignorés par RightMenu
      if (detail.isCreation === false && !detail.isCreating && !detail.toolType && detail.phase !== 'thinking' && detail.phase !== 'creating') {
        return;
      }

      // 1. Réinitialisation explicite (IA ne crée pas / pose question / répond en chat / erreur / annulation / fin)
      if (detail.resetToPrompts || detail.isError || detail.isCancelled || detail.phase === 'idle') {
        setCreationPhase('idle');
        if (detail.resetToPrompts || detail.isError || detail.isCancelled) {
          setActiveCreation(null);
        }
        return;
      }

      // 2. Si le chargement est terminé sans création, DÉSACTIVER immédiatement l'animation d'attente
      if (detail.isLoading === false) {
        setCreationPhase('idle');
        return;
      }

      // 3. Phase de réflexion de l'IA ("Réflexion en cours...")
      if (detail.phase === 'thinking' || detail.isThinking) {
        setCreationPhase('thinking');
        if (detail.toolType) {
          const matched = proposalCards.find(c => c.toolType === detail.toolType || c.id === detail.toolType);
          if (matched) {
            setGeneratingToolTitle(matched.title);
          } else if (CREATION_NAME_MAP[detail.toolType]) {
            setGeneratingToolTitle(CREATION_NAME_MAP[detail.toolType]);
          }
        }
        setLiveStatusText(detail.statusText || "Réflexion en cours...");
        return;
      }

      // 4. Phase de création active déclenchée par l'IA ("Création en cours...")
      if (detail.phase === 'creating' || detail.isCreating || (detail.isLoading === true && (detail.isCreation || detail.toolType))) {
        setCreationPhase('creating');
        if (detail.toolType) {
          const matched = proposalCards.find(c => c.toolType === detail.toolType || c.id === detail.toolType);
          if (matched) {
            setGeneratingToolTitle(matched.title);
          } else if (CREATION_NAME_MAP[detail.toolType]) {
            setGeneratingToolTitle(CREATION_NAME_MAP[detail.toolType]);
          }
        }
        if (detail.statusText) {
          setLiveStatusText(detail.statusText);
        }
        return;
      }
    };

    const handleCreationError = () => {
      setCreationPhase('idle');
      setActiveCreation(null);
    };

    const handleOffline = () => {
      setCreationPhase('idle');
      setActiveCreation(null);
    };

    const handleTriggerCreationGenerate = (e: any) => {
      const type = e.detail?.type;
      if (!type) return;
      const matched = proposalCards.find(c => c.toolType === type || c.id === type);
      if (matched) {
        handleSelectCard(matched);
      }
    };

    const handleLaunchNextCreationPart = (e: any) => {
      const toolType = e.detail?.toolType || e.detail?.type;
      if (!toolType) return;
      const matched = proposalCards.find(c => c.toolType === toolType || c.id === toolType);
      if (matched) {
        handleSelectCard(matched, {
          requestedPartIndex: typeof e.detail?.nextPartIndex === 'number' ? e.detail.nextPartIndex : null,
          partLabel: typeof e.detail?.partLabel === 'string' ? e.detail.partLabel : undefined,
          nextStyleLabel: typeof e.detail?.nextStyleLabel === 'string' ? e.detail.nextStyleLabel : undefined,
        });
      }
    };

    window.addEventListener('ai-creation-ready', handleCreationReady as any);
    window.addEventListener('studycloud-creation-enqueued', handleCreationEnqueued as any);
    window.addEventListener('studycloud-creation-status-changed', handleCreationStatusChanged as any);
    window.addEventListener('studycloud-open-creation', handleOpenCreation as any);
    window.addEventListener('studycloud-clear-creation', handleClearCreation as any);
    window.addEventListener('ai-creation-status-update', handleCreationStatus as any);
    window.addEventListener('ai-creation-error', handleCreationError as any);
    window.addEventListener('trigger-creation-generate', handleTriggerCreationGenerate as any);
    window.addEventListener('studycloud-launch-next-creation-part', handleLaunchNextCreationPart as any);
    window.addEventListener('offline', handleOffline);

    // Si l'utilisateur vient de toucher une bannière "Création prête" depuis un autre menu,
    // ouvrir immédiatement la création dès le montage du Studio.
    try {
      const pending = (window as any).__studycloudPendingOpenCreation;
      if (pending && Date.now() - Number(pending.ts || 0) < 15000) {
        (window as any).__studycloudPendingOpenCreation = null;
        handleOpenCreation({ detail: pending });
      }
    } catch {}

    return () => {
      window.removeEventListener('ai-creation-ready', handleCreationReady as any);
      window.removeEventListener('studycloud-creation-enqueued', handleCreationEnqueued as any);
      window.removeEventListener('studycloud-creation-status-changed', handleCreationStatusChanged as any);
      window.removeEventListener('studycloud-open-creation', handleOpenCreation as any);
      window.removeEventListener('studycloud-clear-creation', handleClearCreation as any);
      window.removeEventListener('ai-creation-status-update', handleCreationStatus as any);
      window.removeEventListener('ai-creation-error', handleCreationError as any);
      window.removeEventListener('trigger-creation-generate', handleTriggerCreationGenerate as any);
      window.removeEventListener('studycloud-launch-next-creation-part', handleLaunchNextCreationPart as any);
      window.removeEventListener('offline', handleOffline);
    };
  }, [proposalCards, resolvedDocName]);

  // Fermeture du menu latéral avec la touche Échap
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isRightDrawerOpen) {
        setIsRightDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isRightDrawerOpen]);

  return (
    <div
      className={`w-full h-full pointer-events-auto relative bg-[#131417] flex-col pt-[44px] overflow-hidden ${
        isCenterFullscreen
          ? 'hidden'
          : isMobileScreen
          ? mobilePreviewTab === 2 || isRightFullscreen
            ? 'flex'
            : 'hidden'
          : 'flex'
      }`}
    >
      {/* Poignée de redimensionnement entre CenterMenu et RightMenu */}
      {setIsResizingRight && !isRightFullscreen && (
        <div
          className="hidden md:flex absolute -left-[9px] top-0 bottom-0 w-[18px] cursor-col-resize z-50 justify-center items-center group select-none"
          onMouseDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setIsResizingRight(true);
          }}
          onTouchStart={(e) => {
            e.stopPropagation();
            setIsResizingRight(true);
          }}
          title="Glisser pour redimensionner l'espace de droite"
        >
          <div className="w-[3px] h-full bg-transparent group-hover:bg-orange-500 group-active:bg-orange-500 transition-colors" />
          <div className="absolute top-1/2 -translate-y-1/2 w-4 h-8 bg-white dark:bg-stone-800 border border-stone-400 dark:border-stone-600 rounded-full shadow-md flex items-center justify-center opacity-0 group-hover:opacity-100 group-active:opacity-100 transition-opacity pointer-events-none">
            <ArrowLeftRight className="w-2.5 h-2.5 text-stone-600 dark:text-stone-300" />
          </div>
        </div>
      )}

      {/* Barre d'outils supérieure : Bouton Zoom jaune à gauche, Titre au milieu sans logo étoiles, Bouton 3 traits à droite */}
      <div className={`w-full relative flex items-center justify-between px-3 py-1.5 ${
        creationPhase === 'creating'
          ? 'bg-black border-zinc-900'
          : creationPhase === 'thinking'
          ? 'bg-[#18181b]/95 border-zinc-800'
          : activeCreation
          ? 'bg-[#18181b]/95 border-zinc-800'
          : 'bg-[#131417]/95 border-zinc-800'
      } border-b shrink-0 z-30 shadow-xs backdrop-blur-sm transition-colors`}>
        {/* Côté gauche : Bouton Zoom jaune (uniquement sur ordinateur, masqué sur téléphone) */}
        <div className="hidden md:flex items-center gap-2">
          <button
            type="button"
            onClick={() => setIsRightFullscreen(!isRightFullscreen)}
            className="p-1.5 bg-yellow-400 rounded-lg border-2 border-stone-800 shadow-[1px_1px_0px_0px_#1c1917] hover:bg-yellow-300 active:translate-x-0.5 active:translate-y-0.5 transition-all cursor-pointer text-stone-900 flex items-center justify-center shrink-0"
            title={isRightFullscreen ? 'Réduire' : 'Plein écran'}
          >
            {isRightFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
          </button>
        </div>

        {/* Centre : Titre repoussé vers le milieu, sans logo étoile */}
        <div className="absolute left-1/2 -translate-x-1/2 flex items-center justify-center pointer-events-none text-xs sm:text-[13px] font-semibold text-zinc-200 select-none max-w-[55%] truncate text-center">
          {creationPhase === 'thinking' ? (
            <span className="text-zinc-200 truncate font-medium">
              Préparation en cours...
            </span>
          ) : creationPhase === 'creating' ? (
            <span className="text-zinc-200 truncate font-medium">
              {generatingToolTitle || 'Création en cours'}
            </span>
          ) : activeCreation ? (
            <span className="text-zinc-200 truncate">
              {activeCreation.title || 'Création IA'}
            </span>
          ) : (
            <span className="text-zinc-200 tracking-wide font-medium">
              {tStudy("studio_title", "Studio de Créations")}
            </span>
          )}
        </div>

        {/* Côté droit : Bouton 3 traits pour ouvrir le menu latéral (toujours à droite même sur téléphone grâce à ml-auto) */}
        <div className="flex items-center gap-2 ml-auto">
          <button
            type="button"
            onClick={() => setIsRightDrawerOpen((prev) => !prev)}
            className="p-1.5 rounded-lg bg-zinc-800/80 hover:bg-zinc-700/90 border border-zinc-700/70 text-zinc-200 hover:text-white transition-all cursor-pointer flex items-center justify-center shrink-0 active:scale-95 shadow-xs"
            title="Menu latéral du Studio"
            aria-label="Ouvrir le menu latéral"
          >
            <Menu className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Zone principale */}
      <div className="flex-1 w-full h-full min-h-0 overflow-hidden relative bg-[#131417]">
        {/* Fond animé WebGL2 avec les petits points (non-bloquant pour les clics) */}
        <div className="absolute inset-0 z-0 w-full h-full pointer-events-none">
          <DotField
            gradientFrom="#ea580c"
            gradientTo="#f59e0b"
            dotRadius={1.5}
            dotSpacing={14}
            cursorRadius={240}
            bulgeStrength={0.6}
            glowRadius={160}
            pattern="grid"
            glowColor="#ffffff"
            gradientAngle={135}
            twist={0}
            glowIntensity={0.8}
            baseOpacity={0.55}
            waveAmplitude={0}
            speed={1}
            sparkle={false}
            interactive
            holdToZoom
            intro
            lightMode={false}
          />
        </div>

        {/* Grille des cartes carrées proposées par l'IA */}
        {!activeCreation && creationPhase === 'idle' && (
          <div className="absolute inset-0 z-10 overflow-y-auto px-4 py-6 flex flex-col items-center justify-center custom-scrollbar animate-fadeIn select-none">
            {/* Titre spontané écrit par l'IA */}
            <div className="w-full max-w-[420px] mb-4 text-left space-y-2">
              <p className="text-xs sm:text-[13px] font-medium text-zinc-300 min-h-[22px] flex items-center">
                <span>{displayedSubtitle}</span>
                {isTypingSubtitle && (
                  <span className="inline-block w-0.5 h-3.5 bg-zinc-400 ml-1 animate-pulse" />
                )}
              </p>

              {isActiveDocIndexing && (
                <div className="inline-flex items-center gap-2 text-zinc-400 text-[11px] font-medium">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-300 shrink-0" />
                  <span>Préparation du document...</span>
                </div>
              )}

              {!isActiveDocIndexing && activeDocSessionState?.status === 'error' && (
                <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-rose-500/15 border border-rose-500/35 text-rose-200 text-[11px] font-medium">
                  <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                  <span>Document illisible — utilisez le bouton réessayer dans le chat.</span>
                </div>
              )}
            </div>

            {/* Cartes : 2 par ligne, compactes, simples et élégantes */}
            <div
              className={`grid grid-cols-2 gap-2.5 w-full max-w-[420px] transition-opacity duration-200 ${
                isStudioCardsBlocked ? 'opacity-35 pointer-events-none select-none' : ''
              }`}
              aria-disabled={isStudioCardsBlocked}
            >
              {proposalCards.map((card) => (
                <button
                  key={card.id}
                  type="button"
                  disabled={isStudioCardsBlocked}
                  onClick={() => handleSelectCard(card)}
                  className="group relative flex items-center gap-2.5 px-3.5 py-3 rounded-[20px] bg-[#18181b]/90 hover:bg-[#232328] border border-zinc-800/80 hover:border-zinc-700/90 shadow-sm transition-all duration-200 cursor-pointer disabled:cursor-not-allowed active:scale-[0.98] text-left"
                >
                  <div className="shrink-0 transition-transform duration-200 group-hover:scale-110">
                    {card.icon}
                  </div>
                  <span className="text-xs sm:text-[13px] font-semibold text-zinc-100 group-hover:text-white truncate">
                    {card.title}
                  </span>
                  {card.badge && (
                    <span className="ml-auto text-[10px] font-bold px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-300 group-hover:text-amber-300 border border-zinc-700/60 shrink-0">
                      {card.badge}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* FENÊTRE DE CRÉATION / VÉRIFICATION (tous les modèles) */}
        {pendingVisualVerify && (
          <VisualCreationVerifyModal
            toolType={pendingVisualVerify.toolType}
            cardTitle={pendingVisualVerify.cardTitle}
            initialPrompt={pendingVisualVerify.initialPrompt}
            initialSourceMode={pendingVisualVerify.initialSourceMode}
            effectiveDocName={effectiveDocName}
            sessionFileNames={sessionDocSnap.readyDocuments.map((d) => d.fileName)}
            detectedImageName={detectedEnhanceImageInfo.name}
            detectedImagePreviewUrl={detectedEnhanceImageInfo.previewUrl}
            onCancel={() => setPendingVisualVerify(null)}
            onConfirm={handleConfirmVisualVerify}
          />
        )}

        {/* ÉCRAN D'AVANCEMENT PROFESSIONNEL ET ÉPURÉ */}
        {(creationPhase === 'thinking' || creationPhase === 'creating') && (() => {
          const isQueued = activeCreation?.status === 'queued';
          const isThinking = creationPhase === 'thinking';
          const displayPercent = isThinking ? 12 : Math.min(99, Math.max(12, livePercent));
          const steps = [
            { n: 1, label: 'Analyse du sujet et des sources' },
            { n: 2, label: 'Structuration pédagogique' },
            { n: 3, label: 'Conception et mise en forme' },
            { n: 4, label: 'Contrôle et finalisation' },
          ];
          const cleanStatus = (liveStatusText || '')
            .replace(/^Étape\s*\d+\/\d+\s*[•·\-]\s*/i, '')
            .trim();

          return (
            <div className="absolute inset-0 z-30 bg-[#050608] flex flex-col items-center justify-center p-6 sm:p-8 overflow-y-auto animate-fadeIn select-none">
              {/* Vagues animées subtiles dans le fond noir */}
              <div className="pointer-events-none absolute inset-0 z-0 opacity-40">
                <MagicRings
                  color="#f97316"
                  colorTwo="#f59e0b"
                  ringCount={6}
                  motion="ripple"
                  speed={0.75}
                  lineThickness={1.6}
                  glow={0.9}
                  opacity={0.55}
                  followMouse={false}
                  clickBurst={false}
                  theme="dark"
                />
              </div>

              {/* Petit bouton croix en haut à droite pour quitter l'écran d'avancement sans annuler la création */}
              <button
                type="button"
                onClick={() => {
                  setCreationPhase('idle');
                  setActiveCreation(null);
                }}
                title="Revenir aux propositions (la création continue en arrière-plan)"
                aria-label="Quitter l'écran d'avancement"
                className="absolute top-3.5 right-3.5 z-20 p-1.5 rounded-lg bg-zinc-900/90 hover:bg-zinc-800 text-zinc-400 hover:text-white border border-zinc-800 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
              <div className="relative z-10 w-full max-w-md space-y-6">
                {/* En-tête minimaliste */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs font-medium text-zinc-400">
                      {isQueued ? 'En file d’attente' : 'Génération en cours'}
                    </span>
                    {!isQueued && (
                      <span className="text-xs font-mono font-semibold tabular-nums text-zinc-100">
                        {displayPercent}%
                      </span>
                    )}
                  </div>
                  <h3 className="text-lg sm:text-xl font-semibold tracking-tight text-white leading-snug">
                    {generatingToolTitle || 'Création en cours'}
                  </h3>
                  <p className="text-xs sm:text-[13px] text-zinc-400 leading-relaxed">
                    {isQueued
                      ? 'Démarrage automatique dès qu’une place se libère.'
                      : isThinking
                      ? 'Analyse de votre demande et préparation du contenu…'
                      : cleanStatus || 'Préparation de votre support…'}
                  </p>
                </div>

                {/* Barre de progression fine et nette */}
                <div className="w-full h-1.5 rounded-full bg-zinc-800/90 overflow-hidden">
                  <div
                    className={`h-full rounded-full bg-white transition-all duration-700 ease-out ${
                      isQueued ? 'w-1/4 animate-pulse' : ''
                    }`}
                    style={isQueued ? undefined : { width: `${displayPercent}%` }}
                  />
                </div>

                {/* Progression par étapes sobre (sans cartes ni badges gadgets) */}
                {!isQueued && (
                  <div className="divide-y divide-zinc-800/80 border-y border-zinc-800/80">
                    {steps.map((step) => {
                      const effectiveStage = isThinking ? 1 : (liveStage || 1);
                      const isDone = effectiveStage > step.n;
                      const isCurrent = effectiveStage === step.n;
                      return (
                        <div
                          key={step.n}
                          className="flex items-center justify-between py-2.5 text-xs sm:text-[13px]"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span
                              className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-semibold shrink-0 transition-colors ${
                                isDone
                                  ? 'bg-white text-zinc-950'
                                  : isCurrent
                                  ? 'border-2 border-white text-white'
                                  : 'border border-zinc-700 text-zinc-500'
                              }`}
                            >
                              {isDone ? <Check className="w-3 h-3" /> : step.n}
                            </span>
                            <span
                              className={`truncate ${
                                isDone
                                  ? 'text-zinc-400'
                                  : isCurrent
                                  ? 'font-semibold text-white'
                                  : 'text-zinc-500'
                              }`}
                            >
                              {step.label}
                            </span>
                          </div>
                          {isCurrent && (
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-100 shrink-0" />
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Pied discret + bouton Annuler */}
                <div className="flex items-center justify-between gap-4 pt-1">
                  <p className="text-[11px] text-zinc-400 leading-snug">
                    Vous pouvez continuer à naviguer, la création se poursuit en arrière-plan.
                  </p>
                  <button
                    type="button"
                    onClick={handleCancelGeneration}
                    className="px-4 py-2 rounded-lg bg-zinc-900/90 hover:bg-zinc-800 text-zinc-100 border border-zinc-700 text-xs font-semibold transition-colors cursor-pointer shrink-0"
                  >
                    Annuler
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

        {/* Si une création active a échoué / été rejetée par le contrôle qualité : message honnête + 0 crédit prélevé */}
        {activeCreation && creationPhase === 'idle' && (activeCreation.status === 'error' || activeCreation.status === 'failed' || activeCreation.content?.status === 'failed') && (
          <div className="absolute inset-0 z-20 overflow-y-auto flex flex-col items-center justify-center p-6 bg-[#0D1017] text-center animate-fadeIn">
            <div className="max-w-md w-full rounded-2xl border border-rose-500/30 bg-[#151924] p-6 shadow-2xl space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-400 flex items-center justify-center mx-auto">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                  0 crédit prélevé • Remboursement automatique 100 %
                </span>
                <h3 className="text-base font-bold text-white pt-1">
                  Création non finalisée
                </h3>
                <p className="text-xs text-zinc-300 leading-relaxed">
                  {activeCreation.content?.error ||
                    activeCreation.errorText ||
                    "La génération n'a pas pu produire un support fiable et exploitable à partir de ce document. Vos crédits n'ont pas été débités."}
                </p>
              </div>
              <div className="flex items-center justify-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setActiveCreation(null)}
                  className="px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-white text-xs font-bold transition-colors cursor-pointer"
                >
                  Retour au Studio
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Si une création est active et prête : UniversalContentRenderer sur fond opaque net (zéro flou DotField) */}
        {activeCreation && creationPhase === 'idle' && activeCreation.status !== 'error' && activeCreation.status !== 'failed' && activeCreation.content?.status !== 'failed' && (
          <div className="absolute inset-0 z-20 overflow-hidden flex flex-col bg-[#0D1017]">
            <UniversalContentRenderer
              item={activeCreation}
              onClose={() => setActiveCreation(null)}
              isFullscreen={isRightFullscreen}
            />
          </div>
        )}
      </div>

      {/* Toile de fond (Backdrop) pour refermer le menu latéral en cliquant à côté */}
      <div
        onClick={() => setIsRightDrawerOpen(false)}
        className={`absolute top-[44px] left-0 right-0 bottom-0 z-50 bg-black/60 backdrop-blur-xs transition-opacity duration-300 ease-in-out ${
          isRightDrawerOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
      />

      {/* Menu latéral droit glissant : Volet "Mes Créations" connectées à la base D1 */}
      <aside
        className={`absolute top-[44px] right-0 bottom-0 z-50 bg-[#18181b]/98 backdrop-blur-md border-l border-zinc-800 shadow-[-16px_0_40px_rgba(0,0,0,0.7)] flex flex-col transition-transform duration-300 ease-in-out will-change-transform ${
          isRightFullscreen ? 'w-full sm:w-1/3 md:w-1/3' : 'w-[88%] sm:w-[65%] max-w-[360px]'
        } ${
          isRightDrawerOpen ? 'translate-x-0 pointer-events-auto' : 'translate-x-full pointer-events-none'
        }`}
      >
        {/* En-tête du volet latéral avec titre "Mes Créations", compteur et bouton rafraîchir / fermer */}
        <div className="flex items-center justify-between px-3.5 py-3 border-b border-zinc-800 bg-[#161619]/95 shrink-0">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-orange-500 animate-pulse" />
            <span className="text-xs sm:text-[13px] font-bold text-white tracking-wide">
              {tStudy("my_creations", "Mes Créations")}
            </span>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-orange-500/15 text-orange-300 border border-orange-500/30 font-semibold">
              {savedCreations.length}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            {/* Bouton rafraîchir la liste depuis la base D1 */}
            <button
              type="button"
              onClick={() => fetchUserCreations({ force: true, showSkeleton: true })}
              disabled={isLoadingCreations}
              className="p-1.5 rounded-lg bg-zinc-800/90 hover:bg-zinc-700 text-zinc-300 hover:text-white border border-zinc-700/60 transition-all cursor-pointer flex items-center justify-center active:scale-95 shadow-xs disabled:opacity-50"
              title="Actualiser les créations depuis la base de données"
              aria-label="Actualiser"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingCreations ? 'animate-spin text-orange-400' : ''}`} />
            </button>

            {/* Bouton croix pour fermer le volet */}
            <button
              type="button"
              onClick={() => setIsRightDrawerOpen(false)}
              className="p-1.5 rounded-lg bg-zinc-800/90 hover:bg-zinc-700 text-zinc-300 hover:text-white border border-zinc-700/60 transition-all cursor-pointer flex items-center justify-center active:scale-95 shadow-xs"
              title="Fermer le volet"
              aria-label="Fermer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Barre de recherche dans les créations */}
        <div className="px-3.5 pt-3 pb-2 shrink-0 border-b border-zinc-800/50">
          <div className="relative flex items-center">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 pointer-events-none" />
            <input
              type="text"
              value={creationSearch}
              onChange={(e) => setCreationSearch(e.target.value)}
              placeholder={tStudy("search_creation", "Rechercher une création...")}
              className="w-full pl-8 pr-7 py-1.5 rounded-xl bg-zinc-900/80 border border-zinc-800 focus:border-orange-500 focus:outline-none text-zinc-200 placeholder-zinc-500 text-xs transition-colors"
            />
            {creationSearch && (
              <button
                type="button"
                onClick={() => setCreationSearch('')}
                className="absolute right-2 text-zinc-400 hover:text-white cursor-pointer"
                title="Effacer la recherche"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>

        {/* Corps défilable : Liste des créations de l'utilisateur enregistrées en BDD */}
        <div className="flex-1 overflow-y-auto p-3.5 space-y-2 custom-scrollbar text-xs">
          {/* État de chargement — squelettes animés sombres style Study Market */}
          {(isLoadingCreations && savedCreations.length === 0) || isDrawerSkeletonVisible ? (
            <div className="skeleton-wave-dark space-y-2.5 py-1" aria-busy="true" aria-label="Chargement des créations">
              <SkeletonWaveBox className="h-2.5 w-32 rounded-md ml-1 mb-2" />
              {[
                { w1: 'w-4/5', w2: 'w-2/5', w3: 'w-16' },
                { w1: 'w-3/4', w2: 'w-1/2', w3: 'w-14' },
                { w1: 'w-5/6', w2: 'w-1/3', w3: 'w-16' },
                { w1: 'w-2/3', w2: 'w-2/5', w3: 'w-12' },
                { w1: 'w-4/5', w2: 'w-1/2', w3: 'w-14' },
                { w1: 'w-3/5', w2: 'w-1/3', w3: 'w-16' },
              ].map((card, idx) => (
                <div
                  key={idx}
                  className="p-2.5 rounded-xl bg-[#202024] border border-zinc-800/90 flex items-start gap-2.5"
                >
                  <SkeletonWaveBox className="w-8 h-8 rounded-lg shrink-0 mt-0.5" />
                  <div className="flex-1 min-w-0 space-y-2">
                    <SkeletonWaveBox className={`h-3.5 ${card.w1} rounded-md`} />
                    <div className="flex items-center gap-2">
                      <SkeletonWaveBox className={`h-2.5 ${card.w2} rounded-md opacity-80`} />
                      <SkeletonWaveBox className={`h-2.5 ${card.w3} rounded-md opacity-60`} />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : savedCreations.length === 0 ? (
            /* État vide si aucune création n'est enregistrée - Éléments entourés en rouge retirés ! */
            <div className="py-12 px-4 text-center">
              <p className="font-semibold text-zinc-300 text-xs">{tStudy("no_creations_saved", "Aucune création enregistrée")}</p>
            </div>
          ) : filteredCreations.length === 0 ? (
            /* Aucun résultat de recherche */
            <div className="py-10 px-4 text-center space-y-2 text-zinc-400">
              <Search className="w-5 h-5 mx-auto text-zinc-500" />
              <p className="text-xs font-medium text-zinc-300">Aucun résultat trouvé</p>
              <p className="text-[11px] text-zinc-500">Aucune création ne correspond à « {creationSearch} »</p>
            </div>
          ) : (
            /* Liste des créations de l'utilisateur - Style identique à l'historique des discussions */
            <div className="space-y-2">
              <p className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider px-1">
                {tStudy("all_your_creations", "Toutes vos créations")} ({filteredCreations.length})
              </p>
              {filteredCreations.map((item) => {
                const isItemActive = activeCreation && activeCreation.id === item.id;
                const displayType = getLocalizedModuleTitle(item.toolType || item.type);
                const dateDisplay = formatCreationDate(item.createdAt || item.created_at);
                const isCreditsOpen = openCreditsCreationIds.has(item.id);
                const isReadyCard = item.status !== 'generating' && item.status !== 'queued' && item.status !== 'error' && item.status !== 'failed' && item.content?.status !== 'failed';
                const sizeBadge = isReadyCard ? formatCreationSizeBadge(item) : '';
                const isRenamingThis = renamingId === item.id;

                return (
                  <div
                    key={item.id}
                    onClick={() => { if (!isRenamingThis) handleOpenSavedCreation(item); }}
                    className={`group w-full p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-start gap-2.5 ${
                      isItemActive
                        ? 'bg-orange-500/10 border-orange-500/50 text-white shadow-sm ring-1 ring-orange-500/30'
                        : 'bg-[#202024] hover:bg-[#27272c] border-zinc-800 text-zinc-300 hover:border-zinc-700'
                    }`}
                  >
                    {/* Icône du type de création */}
                    <div className="mt-0.5 shrink-0 p-1.5 rounded-lg bg-zinc-900/80 border border-zinc-800 group-hover:scale-105 transition-transform">
                      {getCreationIcon(item.toolType || item.type)}
                    </div>

                    {/* Informations de la création */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        {isRenamingThis ? (
                          <form
                            onSubmit={(e) => handleConfirmRenameCreation(e, item.id)}
                            onClick={(e) => e.stopPropagation()}
                            className="flex items-center gap-1 flex-1 min-w-0"
                          >
                            <input
                              type="text"
                              value={renameDraft}
                              onChange={(e) => setRenameDraft(e.target.value)}
                              onKeyDown={(e) => { if (e.key === 'Escape') handleCancelRenameCreation(); }}
                              autoFocus
                              maxLength={180}
                              className="flex-1 min-w-0 px-2 py-0.5 text-xs bg-zinc-900 text-white border border-orange-500/60 rounded-md focus:outline-none focus:ring-1 focus:ring-orange-400"
                            />
                            <button
                              type="submit"
                              className="p-1 rounded-md bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30 border border-emerald-500/30 cursor-pointer"
                              title="Valider le nouveau nom"
                            >
                              <Check className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={handleCancelRenameCreation}
                              className="p-1 rounded-md bg-zinc-800 text-zinc-400 hover:text-white border border-zinc-700 cursor-pointer"
                              title="Annuler"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </form>
                        ) : (
                          <p className={`font-semibold text-xs truncate ${isItemActive ? 'text-orange-300' : 'text-zinc-200 group-hover:text-white'}`}>
                            {localizeCardTitle(item.title || "Création sans titre", item.toolType || item.type)}
                          </p>
                        )}
                        {item.status === 'generating' ? (
                          <span className="shrink-0 text-[9px] px-1.5 py-0.5 rounded-full bg-orange-500/20 text-orange-300 border border-orange-500/40 font-semibold flex items-center gap-1 animate-pulse">
                            <Loader2 className="w-2.5 h-2.5 animate-spin text-orange-400" />
                            {tStudy("status_generating", "En cours")}
                          </span>
                        ) : (item.status === 'queued' || item.status === 'insufficient_credits' || item.creditError || item.content?.status === 'insufficient_credits') ? (
                          <span className="shrink-0 text-[9px] px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 font-semibold flex items-center gap-1">
                            <Clock className="w-2.5 h-2.5 text-amber-400" />
                            {tStudy("status_queued", "En attente")}
                          </span>
                        ) : (item.status === 'error' || item.status === 'failed' || item.content?.status === 'failed') ? (
                          <span className="shrink-0 text-[9px] px-1.5 py-0.5 rounded-full bg-rose-500/15 text-rose-300 border border-rose-500/30 font-semibold flex items-center gap-1">
                            {tStudy("status_error", "Échec")} • 0 crédit</span>
                        ) : isItemActive ? (
                          <span className="shrink-0 text-[9px] px-1.5 py-0.2 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-semibold flex items-center gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                            {tStudy("status_active", "Affiché")}
                          </span>
                        ) : null}
                      </div>

                      <div className="flex items-center gap-2 mt-1 flex-wrap text-[10px]">
                        <span className={`px-1.5 py-0.5 rounded-md font-medium border ${
                          isItemActive
                            ? 'bg-orange-500/20 text-orange-300 border-orange-500/30'
                            : 'bg-zinc-800/80 text-zinc-400 border-zinc-700/60'
                        }`}>
                          {displayType}
                        </span>
                        {dateDisplay && (
                          <span className="text-zinc-500 flex items-center gap-1">
                            <Clock className="w-2.5 h-2.5" />
                            {dateDisplay}
                          </span>
                        )}
                        {sizeBadge && (
                          <span className="text-zinc-500 flex items-center gap-1" title="Espace occupé en base de données D1">
                            <HardDrive className="w-2.5 h-2.5" />
                            {sizeBadge}
                          </span>
                        )}
                      </div>

                      {item.sourceFileName && (
                        <p className="text-[10px] text-zinc-400 truncate mt-1 flex items-center gap-1">
                          <BookOpen className="w-2.5 h-2.5 text-zinc-500 shrink-0" />
                          <span className="truncate">{item.sourceFileName}</span>
                        </p>
                      )}

                      {/* Phase 3 : Barre de progression temps réel 4 étapes dans le tiroir Mes Créations */}
                      {item.status === 'generating' && (
                        <div className="mt-1.5 space-y-1">
                          <div className="w-full h-1 rounded-full bg-zinc-800 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-orange-500 to-amber-400 transition-all duration-700"
                              style={{ width: `${Math.min(96, Math.max(18, Number(item.progressPercent || item.content?.progressPercent || 22)))}%` }}
                            />
                          </div>
                          <p className="text-[10px] text-orange-300/90 truncate">
                            {item.progressText || item.content?.progressText || 'Étape 1/4 • Analyse du document...'}
                          </p>
                        </div>
                      )}

                      {/* Consommation de la création dépliée : UNIQUEMENT pour les créations prêtes/terminées */}
                      {isCreditsOpen && item.status !== 'generating' && item.status !== 'queued' && (
                        <div className="mt-1.5 px-2 py-0.5 rounded-md bg-zinc-900/90 border border-amber-500/35 text-amber-300 inline-flex items-center gap-1.5 text-[10px] animate-fadeIn w-fit shadow-xs">
                          <Zap className="w-2.5 h-2.5 text-amber-400 shrink-0" />
                          <span className="text-zinc-400">{tStudy("consumption_label", "Consommation :")}</span>
                          <span className="font-bold text-amber-300">{getCreationCreditsDisplay(item)}</span>
                        </div>
                      )}
                    </div>

                    {/* Actions : Renommer & Supprimer en haut, Bouton Crédits en bas à droite (UNIQUEMENT pour créations terminées) */}
                    <div className="shrink-0 flex flex-col items-end justify-between self-stretch gap-1.5 ml-1">
                      <div className="flex items-center gap-0.5">
                        {isReadyCard && !isRenamingThis && (
                          <button
                            type="button"
                            onClick={(e) => handleDownloadCreationFromList(e, item)}
                            disabled={downloadingCreationId === item.id}
                            className="p-1.5 rounded-lg text-zinc-500 hover:text-sky-300 hover:bg-sky-950/30 transition-colors cursor-pointer"
                            title="Télécharger cette création"
                            aria-label="Télécharger"
                          >
                            {downloadingCreationId === item.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400" />
                            ) : (
                              <Download className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}
                        {isReadyCard && !isRenamingThis && (
                          <button
                            type="button"
                            onClick={(e) => handleStartRenameCreation(e, item)}
                            disabled={savingRenameId === item.id}
                            className="p-1.5 rounded-lg text-zinc-500 hover:text-amber-300 hover:bg-amber-950/30 transition-colors cursor-pointer"
                            title="Renommer cette création"
                            aria-label="Renommer"
                          >
                            {savingRenameId === item.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
                            ) : (
                              <Pencil className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(e) => handleDeleteCreation(e, item.id)}
                          disabled={deletingId === item.id}
                          className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-rose-950/30 transition-colors cursor-pointer"
                          title="Supprimer cette création"
                          aria-label="Supprimer"
                        >
                          {deletingId === item.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-rose-400" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>

                      {/* Bouton Crédits ou Alerte Crédit Insuffisant en rouge avec bouton Réessayer devant */}
                      {(item.creditError || item.status === 'insufficient_credits' || item.content?.status === 'insufficient_credits') ? (
                        <div className="flex items-center gap-1.5 animate-fadeIn">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleRetryCreationWithCredits(item);
                            }}
                            disabled={retryingCreationId === item.id}
                            className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-zinc-800 hover:bg-zinc-700 text-zinc-200 hover:text-white border border-zinc-600 transition-all cursor-pointer flex items-center gap-1 shadow-xs active:scale-95 disabled:opacity-50"
                            title="Vérifier le solde et relancer cette création"
                          >
                            <RotateCw className={`w-2.5 h-2.5 text-orange-400 ${retryingCreationId === item.id ? 'animate-spin' : ''}`} />
                            <span>{tStudy("retry", "Réessayer")}</span>
                          </button>
                          <span className={`text-[10px] font-bold text-rose-400 flex items-center gap-1 bg-rose-500/15 border border-rose-500/30 px-1.5 py-0.5 rounded-md select-none ${creditAlertCreationId === item.id ? 'animate-bounce ring-1 ring-rose-400' : ''}`}>
                            <AlertTriangle className="w-2.5 h-2.5 text-rose-400 shrink-0" />
                            <span>Crédit insuffisant</span>
                          </span>
                        </div>
                      ) : (item.status !== 'generating' && item.status !== 'queued' && item.status !== 'error' && item.status !== 'failed' && item.content?.status !== 'failed' && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleCreditsCreation(item.id);
                          }}
                          className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold transition-all cursor-pointer flex items-center gap-1 border ${
                            isCreditsOpen
                              ? 'bg-amber-500/20 text-amber-300 border-amber-500/40 shadow-xs'
                              : 'bg-zinc-800/80 text-zinc-400 border-zinc-700/60 hover:text-amber-300 hover:border-amber-500/30 hover:bg-zinc-800'
                          }`}
                          title="Afficher/masquer la consommation en crédits"
                        >
                          <Zap className="w-2.5 h-2.5 text-amber-400 shrink-0" />
                          <span>{tStudy("credits_title_caps", "Crédits")}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
export default RightMenu;
