import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Coins,
  Copy,
  Edit3,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Globe,
  History,
  Image as ImageIcon,
  Languages,
  Lock,
  MessageSquare,
  Mic,
  MicOff,
  Paperclip,
  Plus,
  Search,
  Send,
  Sparkles,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { DelmasRobot } from '../DelmasRobot';
import { AiBreathingLoader } from '../AiBreathingLoader';
import { AiModelPowerSelector } from '../AiModelPowerSelector';
import { MaintAiRichContent } from '../maintpro/MaintAiRichContent';
import { isNativeSpeechRecognitionSupported, transcribeAudioBlobWithCloudflare } from '../../services/liveVoiceEngine';
import {
  getStarredDefaultModel,
  loadSavedAppAiSelection,
  resolveInitialAppAiSelection,
  saveAppAiSelection,
  type AiPowerLevel,
  type AppAiModelOption,
} from '../../services/appAiModelsService';
import { studyHrApi } from '../../services/studyHrApi';
import {
  buildUserScopedAiKey,
  createDraftConvKey,
  getAiScopeState,
  isDraftConvKey,
  migrateDraftConvKey,
  subscribeAiScope,
  updateAiScopeState,
} from '../../services/aiBackgroundSessionStore';
import type {
  AxioAiAttachmentInput,
  AxioAiChatMessage,
  AxioAiConversation,
  AxioAiModelOption,
  AxioAiProposedAction,
  StudyHrSection,
  StudyHrWorkspacePayload,
} from './types';
import {
  ASSISTANT_MULTIMODAL_ACCEPT,
  extractFilesFromClipboard,
  prepareAssistantAttachmentFast,
} from '../../utils/assistantMultimodalExtractor';

export interface ActionExecutionResult {
  action: AxioAiProposedAction;
  ok: boolean;
  message: string;
  targetSection?: StudyHrSection;
}

interface StudyHrAiChatViewProps {
  tenantId: string;
  workspace: StudyHrWorkspacePayload;
  onExecuteProposedActions: (actions: AxioAiProposedAction[]) => Promise<ActionExecutionResult[]>;
  onNavigate?: (section: StudyHrSection) => void;
  onOpenPricing?: (tab?: 'storage' | 'ai') => void;
  onToast?: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

const MAX_PROMPT_WORDS = 1500;
const MAX_ATTACHMENTS = 4;
const MAX_FILE_CHARS = 24000;

const LANGUAGES: Array<{ code: string; short: string; label: string; speechLang: string }> = [
  { code: 'fr', short: 'FR', label: 'Français', speechLang: 'fr-FR' },
  { code: 'en', short: 'EN', label: 'English', speechLang: 'en-US' },
  { code: 'es', short: 'ES', label: 'Español', speechLang: 'es-ES' },
  { code: 'pt', short: 'PT', label: 'Português', speechLang: 'pt-PT' },
  { code: 'ar', short: 'AR', label: 'العربية', speechLang: 'ar-SA' },
  { code: 'de', short: 'DE', label: 'Deutsch', speechLang: 'de-DE' },
  { code: 'it', short: 'IT', label: 'Italiano', speechLang: 'it-IT' },
  { code: 'zh', short: 'ZH', label: '中文', speechLang: 'zh-CN' },
];

const QUICK_PROMPTS: Array<{ shortLabel: string; prompt: string }> = [
  {
    shortLabel: 'Bilan caisse & dépenses',
    prompt: 'Fais-moi un bilan complet de la caisse, des entrées et des dépenses de ce mois.',
  },
  {
    shortLabel: 'Masse salariale',
    prompt: 'Analyse notre masse salariale mensuelle et trace un graphique des effectifs par service.',
  },
  {
    shortLabel: 'Échéances & factures',
    prompt: 'Quelles factures impayées, contrats ou documents arrivent bientôt à échéance ?',
  },
  {
    shortLabel: 'Planifier la semaine',
    prompt: 'Aide-moi à organiser mon planning de visites et rappels prioritaires pour cette semaine.',
  },
];

function countWords(text: string): number {
  const cleaned = String(text || '').trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

/**
 * Calcule un libellé honnête correspondant à l'action réellement en cours par l'Assistant Axio.
 */
function resolveAxioThinkingLabel(
  text: string,
  atts: AxioAiAttachmentInput[],
  webSearchOn: boolean
): string {
  const norm = String(text || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

  if (atts.length > 0) {
    if (atts.some((a) => a.kind === 'image')) return 'Analyse de l’image importée en cours…';
    if (atts.some((a) => a.kind === 'audio')) return 'Écoute et transcription de l’audio…';
    if (atts.some((a) => a.kind === 'video')) return 'Analyse visuelle de la vidéo…';
    return 'Lecture et analyse du document importé…';
  }

  if (
    !webSearchOn &&
    norm.length <= 85 &&
    /^(salut|bonjour|bonsoir|coucou|hello|hi|hey|merci|ok|d'accord|super|parfait|ca va|comment vas[- ]tu|qui es[- ]tu)[\s!?.]*$/i.test(
      norm
    )
  ) {
    return 'En train de vous répondre…';
  }

  if (webSearchOn || /\b(cherche[rz]?\s+sur\s+(internet|le\s+web|google)|recherche\s+(internet|web))\b/i.test(norm)) {
    return 'Recherche d’informations sur Internet…';
  }
  if (/\b(redige[rz]?|ecris|ecrire|annonce|convocation|message|notifie[rz]?|prevenir|lettre|note de service)\b/i.test(norm)) {
    return 'Rédaction de votre message en cours…';
  }
  if (/\b(enregistre[rz]?|ajoute[rz]?|cree[rz]?|inscris|inscrire|modifie[rz]?|supprime[rz]?|mets?\s+a\s+jour|deplace[rz]?)\b/i.test(norm)) {
    return 'Préparation des enregistrements et modifications…';
  }
  if (/\b(courbe|graphique|diagramme|camembert|tableau|statistique|bilan|rapport|resume)\b/i.test(norm)) {
    return 'Calcul et mise en forme de votre analyse…';
  }
  if (/\b(pointage|present|retard|absent|horaire|conge|permission|paie|salaire|contrat)\b/i.test(norm)) {
    return 'Analyse des données de votre entreprise…';
  }
  return 'En train d’écrire sa réponse…';
}

function formatShortTime(ts?: number): string {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function formatConvDate(ts?: number): string {
  if (!ts) return '';
  try {
    const d = new Date(ts);
    const now = new Date();
    if (d.toDateString() === now.toDateString()) {
      return d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    }
    return d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' });
  } catch {
    return '';
  }
}

async function compressImageForAi(file: File): Promise<AxioAiAttachmentInput> {
  if (file.size > 10 * 1024 * 1024) {
    throw new Error('Image trop volumineuse (max 10 Mo avant compression).');
  }
  const buf = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  const isJpg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isWebp = buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46;
  if (!isPng && !isJpg && !isWebp) {
    throw new Error('Format d’image non pris en charge (PNG, JPG ou WebP uniquement).');
  }

  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Impossible de lire cette image.'));
      el.src = bitmapUrl;
    });

    const maxSide = 1100;
    const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Compression image indisponible.');
    ctx.drawImage(img, 0, 0, w, h);

    let quality = 0.8;
    let dataUrl = canvas.toDataURL('image/jpeg', quality);
    while (dataUrl.length > 680_000 && quality > 0.38) {
      quality -= 0.12;
      dataUrl = canvas.toDataURL('image/jpeg', quality);
    }
    const approxBytes = Math.round((dataUrl.length * 3) / 4);
    if (approxBytes > 560 * 1024) {
      throw new Error('Image encore trop lourde après compression. Essayez une photo plus légère.');
    }

    return {
      name: file.name,
      kind: 'image',
      mimeType: 'image/jpeg',
      sizeBytes: approxBytes,
      dataUrl,
    };
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

async function extractDocumentTextForAi(file: File): Promise<AxioAiAttachmentInput> {
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('Fichier trop volumineux (max 15 Mo).');
  }
  const lower = file.name.toLowerCase();
  const ext = lower.includes('.') ? lower.slice(lower.lastIndexOf('.') + 1) : '';
  let extracted = '';

  if (ext === 'txt' || ext === 'csv' || ext === 'md') {
    extracted = await file.text();
  } else if (ext === 'pdf') {
    const pdfjs: any = await import('pdfjs-dist');
    if (pdfjs?.GlobalWorkerOptions && !pdfjs.GlobalWorkerOptions.workerSrc) {
      pdfjs.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjs.version || '3.11.174'}/pdf.worker.min.js`;
    }
    const ab = await file.arrayBuffer();
    const doc = await pdfjs.getDocument({ data: ab }).promise;
    const pages = Math.min(doc.numPages || 1, 20);
    const chunks: string[] = [];
    for (let i = 1; i <= pages; i++) {
      const p = await doc.getPage(i);
      const tc = await p.getTextContent();
      chunks.push(`--- Page ${i} ---\n` + tc.items.map((it: any) => it.str || '').join(' '));
      if (chunks.join('\n').length >= MAX_FILE_CHARS) break;
    }
    extracted = chunks.join('\n\n');
  } else if (ext === 'docx') {
    const mammoth: any = await import('mammoth');
    const ab = await file.arrayBuffer();
    const res = await mammoth.extractRawText({ arrayBuffer: ab });
    extracted = String(res?.value || '');
  } else if (ext === 'xlsx' || ext === 'xls') {
    const XLSX: any = await import('xlsx');
    const ab = await file.arrayBuffer();
    const wb = XLSX.read(ab, { type: 'array' });
    const parts: string[] = [];
    for (const sName of wb.SheetNames.slice(0, 5)) {
      const sheet = wb.Sheets[sName];
      const csv = XLSX.utils.sheet_to_csv(sheet);
      parts.push(`--- Feuille : ${sName} ---\n${csv}`);
      if (parts.join('\n').length >= MAX_FILE_CHARS) break;
    }
    extracted = parts.join('\n\n');
  } else {
    throw new Error('Format de fichier non pris en charge (PDF, Word .docx, Excel, CSV, TXT, PNG/JPG/WebP).');
  }

  const trimmed = extracted.replace(/\u0000/g, '').trim().slice(0, MAX_FILE_CHARS);
  if (!trimmed) {
    throw new Error('Impossible d’extraire du texte lisible de ce fichier.');
  }
  return {
    name: file.name,
    kind: 'file',
    mimeType: file.type || 'text/plain',
    sizeBytes: trimmed.length,
    textContent: trimmed,
  };
}

export const StudyHrAiChatView: React.FC<StudyHrAiChatViewProps> = ({
  tenantId,
  workspace,
  onExecuteProposedActions,
  onNavigate,
  onOpenPricing,
  onToast,
}) => {
  const scopeKey = buildUserScopedAiKey(`axio:${tenantId}`);
  const [, setStoreTick] = useState(0);
  useEffect(() => subscribeAiScope(scopeKey, () => setStoreTick((t) => t + 1)), [scopeKey]);
  const scopeState = getAiScopeState<AxioAiConversation, AxioAiChatMessage>(scopeKey);

  const [models, setModels] = useState<AxioAiModelOption[]>([]);
  const selectedModelId = scopeState.selectedModelId;
  const setSelectedModelId = useCallback(
    (next: string | ((prev: string) => string)) => {
      updateAiScopeState<AxioAiConversation, AxioAiChatMessage>(scopeKey, (prev) => ({
        ...prev,
        selectedModelId: typeof next === 'function' ? next(prev.selectedModelId) : next,
      }));
    },
    [scopeKey]
  );

  const [creditsBalance, setCreditsBalance] = useState<number | null>(null);
  const [purchasedCredits, setPurchasedCredits] = useState<number>(0);
  const [powerLevel, setPowerLevel] = useState<AiPowerLevel>(() => loadSavedAppAiSelection('studyhr').powerLevel);
  const [paidCreditsAlert, setPaidCreditsAlert] = useState<{ open: boolean; modelName: string; message?: string }>({
    open: false,
    modelName: '',
  });
  const [creditAlert, setCreditAlert] = useState<{ message: string; isBillingBlocked?: boolean } | null>(null);

  useEffect(() => {
    const onCreditsUpdated = (evt: Event) => {
      const detail = (evt as CustomEvent)?.detail;
      if (detail && typeof detail.balance === 'number') {
        setCreditsBalance(detail.balance);
      }
      if (detail && typeof detail.purchased === 'number') {
        setPurchasedCredits(Math.max(0, Number(detail.purchased)));
      }
    };
    window.addEventListener('studycloud_user_credits_updated', onCreditsUpdated);
    return () => window.removeEventListener('studycloud_user_credits_updated', onCreditsUpdated);
  }, []);

  const [language, setLanguage] = useState<string>(() => {
    try {
      return localStorage.getItem('axio_ai_lang') || 'fr';
    } catch {
      return 'fr';
    }
  });
  const [webSearch, setWebSearch] = useState<boolean>(false);

  const conversations = scopeState.conversations;
  const activeConvId = scopeState.activeConvKey;
  const messages = activeConvId ? scopeState.messagesByConv[activeConvId] || [] : [];
  const activeRunningTask = activeConvId ? scopeState.runningByConv[activeConvId] || null : null;
  const sending = Boolean(activeRunningTask);
  const thinkingLabel = activeRunningTask?.label || 'En train d’écrire sa réponse…';
  const activeConvError = activeConvId ? scopeState.errorByConv[activeConvId] || null : null;
  const actionStates = scopeState.actionStatesByMsg as Record<
    string,
    { status: 'idle' | 'running' | 'done' | 'rejected'; results?: ActionExecutionResult[] }
  >;

  const [loadingConvs, setLoadingConvs] = useState<boolean>(() => !scopeState.conversationsLoaded);
  const [loadingMsgs, setLoadingMsgs] = useState<boolean>(false);
  const [historyOpen, setHistoryOpen] = useState<boolean>(false);
  const [historySearch, setHistorySearch] = useState<string>('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState<string>('');
  const [confirmClearAll, setConfirmClearAll] = useState<boolean>(false);

  const [prompt, setPrompt] = useState<string>('');
  const [attachments, setAttachments] = useState<AxioAiAttachmentInput[]>([]);
  const [attaching, setAttaching] = useState<boolean>(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expandedUserMsgs, setExpandedUserMsgs] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (activeConvError?.isInsufficientCredits) {
      setCreditAlert({
        message: activeConvError.message,
        isBillingBlocked: activeConvError.isBillingBlocked,
      });
    }
  }, [activeConvError]);

  // Dictée vocale (Web Speech API + secours Cloudflare Whisper)
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [isTranscribing, setIsTranscribing] = useState<boolean>(false);
  const speechRecRef = useRef<any>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  // Gestion clavier mobile (copie exacte du Menu Création : overlays-content + translateY fluide)
  const [isKeyboardOpen, setIsKeyboardOpen] = useState<boolean>(false);
  const [keyboardOffset, setKeyboardOffset] = useState<number>(0);
  const [showScrollBottomBtn, setShowScrollBottomBtn] = useState<boolean>(false);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const currentLangObj = useMemo(() => LANGUAGES.find((l) => l.code === language) || LANGUAGES[0], [language]);
  const promptWords = useMemo(() => countWords(prompt), [prompt]);

  const handleMessagesScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollBottomBtn(distanceFromBottom > 120);
  }, []);

  const scrollToBottom = useCallback((smooth = true) => {
    window.requestAnimationFrame(() => {
      const el = scrollContainerRef.current;
      if (el) {
        try {
          el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
        } catch {
          el.scrollTop = el.scrollHeight;
        }
      } else {
        messagesEndRef.current?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'end' });
      }
      setShowScrollBottomBtn(false);
    });
  }, []);

  // Clavier mobile fluide identique au Menu Création (AssistantChat)
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleScrollLock = () => {
      if (window.innerWidth >= 1024) return;
      if (window.scrollY !== 0) window.scrollTo(0, 0);
      if (document.body.scrollTop !== 0) document.body.scrollTop = 0;
      if (document.documentElement.scrollTop !== 0) document.documentElement.scrollTop = 0;
    };

    const updateKeyboardMetrics = () => {
      if (window.innerWidth >= 1024) {
        setKeyboardOffset(0);
        setIsKeyboardOpen(false);
        return;
      }
      if (window.visualViewport) {
        const layoutH = window.innerHeight;
        const visualH = window.visualViewport.height;
        const offsetTop = window.visualViewport.offsetTop || 0;
        const diff = Math.max(0, Math.round(layoutH - visualH - offsetTop));

        if (diff > 75) {
          setKeyboardOffset(diff);
          setIsKeyboardOpen(true);
        } else {
          setKeyboardOffset(0);
          setIsKeyboardOpen(false);
        }
      }
      handleScrollLock();
    };

    const onVkGeometry = (e: any) => {
      if (window.innerWidth >= 1024) return;
      const h = e?.target?.boundingRect?.height || 0;
      if (h > 75) {
        setKeyboardOffset(Math.round(h));
        setIsKeyboardOpen(true);
      } else {
        setKeyboardOffset(0);
        setIsKeyboardOpen(false);
      }
    };

    if ('virtualKeyboard' in navigator) {
      try {
        (navigator as any).virtualKeyboard.overlaysContent = true;
        (navigator as any).virtualKeyboard.addEventListener('geometrychange', onVkGeometry);
      } catch {}
    }

    window.addEventListener('scroll', handleScrollLock, { passive: true });
    window.visualViewport?.addEventListener('resize', updateKeyboardMetrics);
    window.visualViewport?.addEventListener('scroll', updateKeyboardMetrics);

    return () => {
      window.removeEventListener('scroll', handleScrollLock);
      window.visualViewport?.removeEventListener('resize', updateKeyboardMetrics);
      window.visualViewport?.removeEventListener('scroll', updateKeyboardMetrics);
      if ('virtualKeyboard' in navigator) {
        try {
          (navigator as any).virtualKeyboard.removeEventListener('geometrychange', onVkGeometry);
        } catch {}
      }
    };
  }, []);

  const loadModelsAndConversations = useCallback(async () => {
    if (!tenantId) return;
    const current = getAiScopeState<AxioAiConversation, AxioAiChatMessage>(scopeKey);
    if (!current.conversationsLoaded) setLoadingConvs(true);
    try {
      const [mRes, cRes] = await Promise.all([
        studyHrApi
          .getAiModels(tenantId)
          .catch(() => ({ models: [], hasExplicitAssignments: false, creditsBalance: 0, purchasedCredits: 0 })),
        studyHrApi.listAiConversations(tenantId).catch(() => ({ conversations: [] })),
      ]);
      const fetchedModels = mRes.models || [];
      const fetchedPurchased = Math.max(0, Number((mRes as any).purchasedCredits ?? 0));
      setModels(fetchedModels);
      setCreditsBalance(typeof mRes.creditsBalance === 'number' ? mRes.creditsBalance : null);
      setPurchasedCredits(fetchedPurchased);
      if (fetchedModels.length > 0) {
        const mapped: AppAiModelOption[] = fetchedModels.map((m) => {
          const label = m.nickname || m.name || m.model_id;
          return {
            id: m.id || m.model_id,
            model_id: m.model_id || m.id,
            name: label,
            nickname: label,
            source: m.source || 'robot_rouge',
            provider: m.provider || (m.source === 'openrouter' ? 'openrouter' : 'cloudflare'),
            is_default: Number(m.is_default || 0) === 1 ? 1 : 0,
            supports_power_levels: Boolean(m.supports_power_levels),
            direct_file_mode: m.direct_file_mode !== false,
            paid_credits_only: Boolean(m.paid_credits_only),
            detected_vision: Boolean(m.detected_vision ?? m.supports_vision),
          };
        });
        const initial = resolveInitialAppAiSelection('studyhr', mapped, fetchedPurchased > 0);
        if (initial.model) {
          setSelectedModelId(initial.model.model_id || initial.model.id);
          setPowerLevel(initial.powerLevel);
        }
      }
      const list = cRes.conversations || [];
      updateAiScopeState<AxioAiConversation, AxioAiChatMessage>(scopeKey, (prev) => ({
        ...prev,
        conversations: list,
        conversationsLoaded: true,
      }));

      // Si une conversation était déjà ouverte pendant cette session, on la recharge uniquement si non en cache & pas en cours
      const after = getAiScopeState<AxioAiConversation, AxioAiChatMessage>(scopeKey);
      const currentKey = after.activeConvKey;
      if (
        currentKey &&
        !isDraftConvKey(currentKey) &&
        !after.runningByConv[currentKey] &&
        (!after.messagesByConv[currentKey] || after.messagesByConv[currentKey].length === 0)
      ) {
        setLoadingMsgs(true);
        try {
          const msgRes = await studyHrApi.getAiConversationMessages(tenantId, currentKey);
          updateAiScopeState<AxioAiConversation, AxioAiChatMessage>(scopeKey, (prev) => ({
            ...prev,
            messagesByConv: {
              ...prev.messagesByConv,
              [currentKey]: msgRes.messages || [],
            },
          }));
        } catch {
          // conserve l'état existant
        } finally {
          setLoadingMsgs(false);
        }
      }
    } finally {
      setLoadingConvs(false);
    }
  }, [tenantId, scopeKey, setSelectedModelId]);

  useEffect(() => {
    void loadModelsAndConversations();
  }, [loadModelsAndConversations]);

  const selectConversation = async (convId: string) => {
    updateAiScopeState<AxioAiConversation, AxioAiChatMessage>(scopeKey, (prev) => ({
      ...prev,
      activeConvKey: convId,
    }));
    setCreditAlert(null);
    setHistoryOpen(false);
    const cur = getAiScopeState<AxioAiConversation, AxioAiChatMessage>(scopeKey);
    // Si c'est un brouillon en cours ou si une tâche tourne déjà sur cette conversation, on affiche le cache en direct
    if (isDraftConvKey(convId) || cur.runningByConv[convId]) {
      scrollToBottom(false);
      return;
    }
    setLoadingMsgs(!(cur.messagesByConv[convId]?.length > 0));
    try {
      const res = await studyHrApi.getAiConversationMessages(tenantId, convId);
      updateAiScopeState<AxioAiConversation, AxioAiChatMessage>(scopeKey, (prev) => {
        // Ne pas écraser si une tâche a démarré entre-temps sur cette conversation
        if (prev.runningByConv[convId]) return prev;
        return {
          ...prev,
          messagesByConv: {
            ...prev.messagesByConv,
            [convId]: res.messages || [],
          },
        };
      });
      scrollToBottom(false);
    } catch (e: any) {
      onToast?.(e?.message || 'Impossible de charger cette conversation.', 'error');
    } finally {
      setLoadingMsgs(false);
    }
  };

  const handleNewConversation = () => {
    // Ne coupe JAMAIS les tâches IA qui tournent en arrière-plan sur d'autres conversations
    updateAiScopeState<AxioAiConversation, AxioAiChatMessage>(scopeKey, (prev) => ({
      ...prev,
      activeConvKey: null,
    }));
    setAttachments([]);
    setCreditAlert(null);
    setHistoryOpen(false);
    textareaRef.current?.focus();
  };

  const handleDeleteConversation = async (convId: string) => {
    try {
      if (!isDraftConvKey(convId)) {
        await studyHrApi.deleteAiConversation(tenantId, convId);
      }
      updateAiScopeState<AxioAiConversation, AxioAiChatMessage>(scopeKey, (prev) => {
        const nextMsgs = { ...prev.messagesByConv };
        delete nextMsgs[convId];
        const nextRun = { ...prev.runningByConv };
        delete nextRun[convId];
        return {
          ...prev,
          conversations: prev.conversations.filter((c) => c.id !== convId),
          activeConvKey: prev.activeConvKey === convId ? null : prev.activeConvKey,
          messagesByConv: nextMsgs,
          runningByConv: nextRun,
        };
      });
      onToast?.('Conversation supprimée et stockage libéré.', 'success');
    } catch (e: any) {
      onToast?.(e?.message || 'Suppression impossible.', 'error');
    }
  };

  const handleClearAllConversations = async () => {
    try {
      await studyHrApi.clearAllAiConversations(tenantId);
      updateAiScopeState<AxioAiConversation, AxioAiChatMessage>(scopeKey, (prev) => ({
        ...prev,
        conversations: [],
        activeConvKey: null,
        messagesByConv: {},
        runningByConv: {},
        errorByConv: {},
      }));
      setConfirmClearAll(false);
      onToast?.('Historique IA entièrement vidé et stockage libéré.', 'success');
    } catch (e: any) {
      onToast?.(e?.message || 'Impossible de vider l’historique.', 'error');
    }
  };

  const handleRenameSubmit = async (convId: string) => {
    const clean = renameDraft.trim();
    if (!clean) {
      setRenamingId(null);
      return;
    }
    try {
      await studyHrApi.renameAiConversation(tenantId, convId, clean);
      updateAiScopeState<AxioAiConversation, AxioAiChatMessage>(scopeKey, (prev) => ({
        ...prev,
        conversations: prev.conversations.map((c) => (c.id === convId ? { ...c, title: clean } : c)),
      }));
      setRenamingId(null);
    } catch (e: any) {
      onToast?.(e?.message || 'Renommage impossible.', 'error');
    }
  };

  const [isDragOverComposer, setIsDragOverComposer] = useState(false);

  const processIncomingFiles = async (files: File[]) => {
    if (!files.length) return;
    if (attachments.length + files.length > MAX_ATTACHMENTS) {
      onToast?.(`Maximum ${MAX_ATTACHMENTS} pièces jointes par message.`, 'error');
      return;
    }
    setAttaching(true);
    try {
      const added: AxioAiAttachmentInput[] = [];
      for (const file of files) {
        if (file.size === 0) {
          onToast?.(`Le fichier « ${file.name} » est vide.`, 'error');
          continue;
        }
        const prepared = await prepareAssistantAttachmentFast(file);
        added.push({
          name: prepared.name,
          kind: prepared.kind,
          mimeType: prepared.mimeType,
          sizeBytes: prepared.sizeBytes,
          dataUrl: prepared.dataUrl,
          previewUrl: prepared.previewUrl,
          textContent: prepared.textContent,
          documentImages: prepared.documentImages,
          videoFrames: prepared.videoFrames,
          audioDataUrl: prepared.audioDataUrl,
          audioMimeType: prepared.audioMimeType,
          visualPagesCount: prepared.visualPagesCount,
        });
      }
      if (added.length > 0) {
        setAttachments((prev) => [...prev, ...added].slice(0, MAX_ATTACHMENTS));
      }
    } catch (err: any) {
      onToast?.(err?.message || 'Fichier non pris en charge.', 'error');
    } finally {
      setAttaching(false);
    }
  };

  const handlePickFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    await processIncomingFiles(files);
  };

  const handleComposerPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const pastedFiles = extractFilesFromClipboard(e.clipboardData);
    if (pastedFiles.length === 0) return;
    const plainText = e.clipboardData?.getData('text/plain')?.trim() || '';
    if (!plainText) {
      e.preventDefault();
    }
    void processIncomingFiles(pastedFiles);
  };

  const handleComposerDragOver = (e: React.DragEvent<HTMLFormElement>) => {
    if (e.dataTransfer?.types && Array.from(e.dataTransfer.types).includes('Files')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      if (!isDragOverComposer) setIsDragOverComposer(true);
    }
  };

  const handleComposerDragLeave = (e: React.DragEvent<HTMLFormElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setIsDragOverComposer(false);
    }
  };

  const handleComposerDrop = (e: React.DragEvent<HTMLFormElement>) => {
    e.preventDefault();
    setIsDragOverComposer(false);
    const dropped = Array.from(e.dataTransfer?.files || []);
    if (dropped.length > 0) {
      void processIncomingFiles(dropped);
    }
  };

  const toggleVoiceRecording = async () => {
    if (isRecording) {
      try {
        speechRecRef.current?.stop?.();
      } catch {}
      try {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
        }
      } catch {}
      setIsRecording(false);
      return;
    }

    if (isNativeSpeechRecognitionSupported()) {
      const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      if (SR) {
        try {
          const rec = new SR();
          rec.lang = currentLangObj.speechLang;
          rec.interimResults = false;
          rec.maxAlternatives = 1;
          rec.onresult = (ev: any) => {
            const transcript = String(ev?.results?.[0]?.[0]?.transcript || '').trim();
            if (transcript) {
              setPrompt((prev) => (prev ? `${prev} ${transcript}` : transcript));
            }
          };
          rec.onerror = () => setIsRecording(false);
          rec.onend = () => setIsRecording(false);
          speechRecRef.current = rec;
          rec.start();
          setIsRecording(true);
          return;
        } catch {}
      }
    }

    // Secours : enregistrement audio -> transcription Cloudflare Whisper
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      audioChunksRef.current = [];
      mr.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        if (blob.size < 200) return;
        setIsTranscribing(true);
        try {
          const res = await transcribeAudioBlobWithCloudflare(blob, currentLangObj.code);
          const text = String(res?.text || '').trim();
          if (text) setPrompt((prev) => (prev ? `${prev} ${text}` : text));
        } catch {
          onToast?.('Impossible de transcrire votre voix. Réessayez.', 'error');
        } finally {
          setIsTranscribing(false);
        }
      };
      mediaRecorderRef.current = mr;
      mr.start();
      setIsRecording(true);
    } catch {
      onToast?.('Accès au microphone refusé ou indisponible.', 'error');
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1800);
    } catch {
      onToast?.('Copie impossible sur cet appareil.', 'error');
    }
  };

  const handleSend = async (overrideText?: string) => {
    const textToSend = (overrideText !== undefined ? overrideText : prompt).trim();
    const attsToSend = overrideText !== undefined ? [] : attachments;
    if (!textToSend && attsToSend.length === 0) return;

    const currentScope = getAiScopeState<AxioAiConversation, AxioAiChatMessage>(scopeKey);
    const existingActiveKey = currentScope.activeConvKey;
    if (existingActiveKey && currentScope.runningByConv[existingActiveKey]) return;

    if (countWords(textToSend) > MAX_PROMPT_WORDS) {
      onToast?.(`Votre message dépasse la limite de ${MAX_PROMPT_WORDS} mots.`, 'error');
      return;
    }

    const activeSelModel =
      models.find((m) => m.id === selectedModelId || m.model_id === selectedModelId) ||
      models.find((m) => m.is_default === 1) ||
      models[0] ||
      null;
    if (activeSelModel?.paid_credits_only && purchasedCredits <= 0) {
      setPaidCreditsAlert({
        open: true,
        modelName: activeSelModel.nickname || activeSelModel.name || 'Modèle IA',
        message: 'Ce modèle est réservé aux crédits IA payants. Achetez des crédits ou sélectionnez un modèle gratuit.',
      });
      return;
    }

    const targetConvKey = existingActiveKey || createDraftConvKey();
    const serverConvIdForApi = isDraftConvKey(targetConvKey) ? null : targetConvKey;
    const liveLabel = resolveAxioThinkingLabel(textToSend, attsToSend, webSearch);
    const draftTitle = (textToSend || attsToSend[0]?.name || 'Nouvelle discussion').slice(0, 64);

    setCreditAlert(null);
    if (overrideText === undefined) {
      setPrompt('');
      setAttachments([]);
    }

    const tempUserId = `tmp_u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const optimisticUser: AxioAiChatMessage = {
      id: tempUserId,
      role: 'user',
      content: textToSend || '[Pièce jointe]',
      attachments: attsToSend.map((a) => ({
        name: a.name,
        kind: a.kind,
        mimeType: a.mimeType,
        sizeBytes: a.sizeBytes,
      })),
      createdAt: Date.now(),
    };

    updateAiScopeState<AxioAiConversation, AxioAiChatMessage>(scopeKey, (prev) => ({
      ...prev,
      activeConvKey: targetConvKey,
      messagesByConv: {
        ...prev.messagesByConv,
        [targetConvKey]: [...(prev.messagesByConv[targetConvKey] || []), optimisticUser],
      },
      runningByConv: {
        ...prev.runningByConv,
        [targetConvKey]: {
          convKey: targetConvKey,
          label: liveLabel,
          startedAt: Date.now(),
          tempUserId,
          draftTitle,
        },
      },
      errorByConv: {
        ...prev.errorByConv,
        [targetConvKey]: null,
      },
    }));
    scrollToBottom();

    const runTenantId = tenantId;
    const runScopeKey = scopeKey;
    const runModelId = selectedModelId || undefined;
    const runPowerLevel: AiPowerLevel = activeSelModel?.supports_power_levels ? powerLevel : 'standard';
    const runLanguage = language;
    const runWebSearch = webSearch;

    // Exécution détachée avec streaming temps réel mot-par-mot : continue même si l'utilisateur change de menu ou lance une autre conversation
    const tempStreamId = `stream_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    let streamedAccum = '';

    void (async () => {
      try {
        const res = await studyHrApi.askAi(
          runTenantId,
          {
            prompt: textToSend,
            conversationId: serverConvIdForApi,
            modelId: runModelId,
            powerLevel: runPowerLevel,
            language: runLanguage,
            webSearch: runWebSearch,
            attachments: attsToSend,
          },
          {
            onStreamDelta: (chunk) => {
              if (!chunk) return;
              streamedAccum += chunk;
              const liveText = streamedAccum;
              updateAiScopeState<AxioAiConversation, AxioAiChatMessage>(runScopeKey, (prev) => {
                const list = prev.messagesByConv[targetConvKey] || [];
                const idx = list.findIndex((m) => m.id === tempStreamId);
                let nextList: AxioAiChatMessage[];
                if (idx >= 0) {
                  nextList = list.map((m) => (m.id === tempStreamId ? { ...m, content: liveText } : m));
                } else {
                  const streamingMsg: AxioAiChatMessage = {
                    id: tempStreamId,
                    role: 'assistant',
                    content: liveText,
                    sources: [],
                    proposedActions: [],
                    followUpQuestions: [],
                    modelUsed: selectedModelLabel,
                    createdAt: Date.now(),
                  };
                  nextList = [...list, streamingMsg];
                }
                return {
                  ...prev,
                  messagesByConv: {
                    ...prev.messagesByConv,
                    [targetConvKey]: nextList,
                  },
                };
              });
            },
          }
        );

        const assistantMsg: AxioAiChatMessage = {
          id: res.assistantMessageId || `asst_${Date.now()}`,
          role: 'assistant',
          content: res.answer,
          sources: res.sources || [],
          proposedActions: res.proposedActions || [],
          followUpQuestions: res.followUpQuestions || [],
          modelUsed: res.modelUsed,
          intent: res.intent,
          creditsUsed: res.creditsUsed,
          truncated: Boolean(res.truncated),
          createdAt: Date.now(),
        };

        const resolvedConvId = res.conversationId || serverConvIdForApi;
        if (resolvedConvId && isDraftConvKey(targetConvKey)) {
          migrateDraftConvKey<AxioAiConversation, AxioAiChatMessage>(runScopeKey, targetConvKey, resolvedConvId);
        }
        const finalKey = resolvedConvId || targetConvKey;

        updateAiScopeState<AxioAiConversation, AxioAiChatMessage>(runScopeKey, (prev) => {
          const prevList = prev.messagesByConv[finalKey] || [];
          const nextMsgs = [
            ...prevList
              .filter((m) => m.id !== tempStreamId)
              .map((m) => (m.id === tempUserId ? { ...m, id: res.userMessageId || tempUserId } : m)),
            assistantMsg,
          ];
          const nextRunning = { ...prev.runningByConv };
          const finishedTask = nextRunning[finalKey] || nextRunning[targetConvKey];
          delete nextRunning[finalKey];
          delete nextRunning[targetConvKey];

          let nextConvs = prev.conversations;
          if (resolvedConvId) {
            const exists = prev.conversations.find((c) => c.id === resolvedConvId);
            const nowMs = Date.now();
            const previewText = String(res.answer || '').replace(/\s+/g, ' ').trim().slice(0, 90);
            const updatedConv: AxioAiConversation = exists
              ? {
                  ...exists,
                  last_message_preview: previewText || exists.last_message_preview,
                  message_count: (exists.message_count || 0) + 2,
                  updated_at: nowMs,
                }
              : {
                  id: resolvedConvId,
                  title:
                    finishedTask?.draftTitle ||
                    textToSend.trim().slice(0, 60) ||
                    'Nouvelle conversation',
                  model_id: runModelId || '',
                  language: runLanguage || 'fr',
                  last_message_preview: previewText,
                  message_count: 2,
                  created_at: finishedTask?.startedAt || nowMs,
                  updated_at: nowMs,
                };
            nextConvs = [updatedConv, ...prev.conversations.filter((c) => c.id !== resolvedConvId)];
          }

          return {
            ...prev,
            conversations: nextConvs,
            messagesByConv: {
              ...prev.messagesByConv,
              [finalKey]: nextMsgs,
            },
            runningByConv: nextRunning,
          };
        });

        if (typeof res.creditsRemaining === 'number') {
          window.dispatchEvent(
            new CustomEvent('studycloud_user_credits_updated', { detail: { balance: res.creditsRemaining } })
          );
        }

        // Rafraîchir la liste des conversations en arrière-plan
        studyHrApi
          .listAiConversations(runTenantId)
          .then((r) => {
            updateAiScopeState<AxioAiConversation, AxioAiChatMessage>(runScopeKey, (prev) => ({
              ...prev,
              conversations: r.conversations || [],
              conversationsLoaded: true,
            }));
          })
          .catch(() => {});
      } catch (err: any) {
        const isPaidOnlyErr = err?.code === 'PURCHASED_CREDITS_REQUIRED';
        const isCreditErr =
          !isPaidOnlyErr &&
          (err?.status === 402 || err?.code === 'INSUFFICIENT_AI_CREDITS' || err?.code === 'BILLING_AI_BLOCKED');
        updateAiScopeState<AxioAiConversation, AxioAiChatMessage>(runScopeKey, (prev) => {
          const nextRunning = { ...prev.runningByConv };
          delete nextRunning[targetConvKey];
          const remaining = (prev.messagesByConv[targetConvKey] || []).filter(
            (m) => m.id !== tempUserId && m.id !== tempStreamId
          );
          return {
            ...prev,
            messagesByConv: {
              ...prev.messagesByConv,
              [targetConvKey]: remaining,
            },
            runningByConv: nextRunning,
            errorByConv: {
              ...prev.errorByConv,
              [targetConvKey]: {
                message: err?.message || 'Impossible de contacter l’Assistant Axio.',
                isInsufficientCredits: isCreditErr,
                isBillingBlocked: err?.code === 'BILLING_AI_BLOCKED',
                restorePrompt: overrideText === undefined ? textToSend : undefined,
              },
            },
          };
        });
        if (isPaidOnlyErr) {
          setPaidCreditsAlert({
            open: true,
            modelName: selectedModelLabel,
            message:
              err?.message ||
              'Ce modèle est réservé aux crédits IA payants. Achetez des crédits ou choisissez un modèle gratuit.',
          });
        } else if (isCreditErr) {
          window.dispatchEvent(new CustomEvent('studycloud_insufficient_credits', { detail: { message: err?.message } }));
        } else {
          onToast?.(err?.message || 'Impossible de contacter l’Assistant Axio.', 'error');
        }
      }
    })();
  };

  const handleAcceptActions = async (msgId: string, actions: AxioAiProposedAction[]) => {
    const convKeyAtStart = getAiScopeState<AxioAiConversation, AxioAiChatMessage>(scopeKey).activeConvKey;
    updateAiScopeState<AxioAiConversation, AxioAiChatMessage>(scopeKey, (prev) => ({
      ...prev,
      actionStatesByMsg: { ...prev.actionStatesByMsg, [msgId]: { status: 'running' } },
    }));
    try {
      const results = await onExecuteProposedActions(actions);
      const okItems = results.filter((r) => r.ok);
      const failItems = results.filter((r) => !r.ok);

      if (okItems.length === results.length) {
        onToast?.(`${okItems.length} action(s) appliquée(s) dans Axio.`, 'success');
      } else {
        onToast?.(`${okItems.length}/${results.length} action(s) appliquée(s). Vérifiez le détail ci-dessous.`, 'info');
      }

      const summaryLines = results.map((r) => `- ${r.ok ? '✅' : '⚠️'} ${r.message}`).join('\n');
      const replyContent =
        failItems.length === 0
          ? `Vos modifications ont bien été enregistrées avec succès :\n\n${summaryLines}\n\nQue souhaitez-vous faire ensuite ?`
          : okItems.length > 0
          ? `Une partie des modifications a été enregistrée (${okItems.length}/${results.length}) :\n\n${summaryLines}\n\nSouhaitez-vous que je corrige ou complète les éléments restants ?`
          : `Aucune modification n’a pu être enregistrée :\n\n${summaryLines}\n\nSouhaitez-vous vérifier les informations ou essayer autrement ?`;

      const followUpMsg: AxioAiChatMessage = {
        id: `asst_confirm_${Date.now()}`,
        role: 'assistant',
        content: replyContent,
        modelUsed: selectedModelLabel,
        followUpQuestions: [
          'Afficher le résumé actualisé de mon entreprise',
          'Envoyer une annonce ou notification aux collaborateurs',
          'Vérifier les présences et pointages du jour',
        ],
        createdAt: Date.now(),
      };
      updateAiScopeState<AxioAiConversation, AxioAiChatMessage>(scopeKey, (prev) => {
        const key = convKeyAtStart || prev.activeConvKey;
        return {
          ...prev,
          actionStatesByMsg: { ...prev.actionStatesByMsg, [msgId]: { status: 'done', results } },
          messagesByConv: key
            ? { ...prev.messagesByConv, [key]: [...(prev.messagesByConv[key] || []), followUpMsg] }
            : prev.messagesByConv,
        };
      });
      scrollToBottom(true);
    } catch (e: any) {
      updateAiScopeState<AxioAiConversation, AxioAiChatMessage>(scopeKey, (prev) => ({
        ...prev,
        actionStatesByMsg: { ...prev.actionStatesByMsg, [msgId]: { status: 'idle' } },
      }));
      onToast?.(e?.message || 'Erreur lors de l’exécution des actions.', 'error');
    }
  };

  const handleRejectActions = (msgId: string) => {
    const cancelMsg: AxioAiChatMessage = {
      id: `asst_cancel_${Date.now()}`,
      role: 'assistant',
      content:
        'Votre action a été annulée — aucune modification n’a été appliquée dans Axio.\n\nQue souhaitez-vous faire à la place ?',
      modelUsed: selectedModelLabel,
      followUpQuestions: [
        'Modifier les détails de cette proposition',
        'Consulter les effectifs et sections actuels',
        'Voir les présences et retards d’aujourd’hui',
      ],
      createdAt: Date.now(),
    };
    updateAiScopeState<AxioAiConversation, AxioAiChatMessage>(scopeKey, (prev) => {
      const key = prev.activeConvKey;
      return {
        ...prev,
        actionStatesByMsg: { ...prev.actionStatesByMsg, [msgId]: { status: 'rejected' } },
        messagesByConv: key
          ? { ...prev.messagesByConv, [key]: [...(prev.messagesByConv[key] || []), cancelMsg] }
          : prev.messagesByConv,
      };
    });
    scrollToBottom(true);
  };

  // Combiner les nouvelles conversations brouillons en cours de traitement avec l'historique enregistré
  const runningDraftItems = useMemo<AxioAiConversation[]>(() => {
    return Object.values(scopeState.runningByConv)
      .filter((t) => isDraftConvKey(t.convKey))
      .map((t) => ({
        id: t.convKey,
        title: t.draftTitle,
        model_id: selectedModelId || '',
        language: language || 'fr',
        last_message_preview: t.label,
        message_count: (scopeState.messagesByConv[t.convKey] || []).length,
        updated_at: t.startedAt,
        created_at: t.startedAt,
      }));
  }, [scopeState.runningByConv, scopeState.messagesByConv, selectedModelId, language]);

  const filteredConversations = useMemo(() => {
    const merged = [...runningDraftItems, ...conversations];
    const q = historySearch.trim().toLowerCase();
    if (!q) return merged;
    return merged.filter(
      (c) => c.title.toLowerCase().includes(q) || (c.last_message_preview || '').toLowerCase().includes(q)
    );
  }, [runningDraftItems, conversations, historySearch]);

  const selectedModel = useMemo(
    () =>
      models.find((m) => m.id === selectedModelId || m.model_id === selectedModelId) ||
      models.find((m) => m.is_default === 1) ||
      models[0] ||
      null,
    [models, selectedModelId]
  );
  const selectedModelLabel = selectedModel?.nickname || selectedModel?.name || 'Agent Delmas';

  const selectorModels = useMemo<AppAiModelOption[]>(
    () =>
      models.map((m) => {
        const label = m.nickname || m.name || m.model_id;
        return {
          id: m.id || m.model_id,
          model_id: m.model_id || m.id,
          name: label,
          nickname: label,
          source: m.source || 'robot_rouge',
          provider: m.provider || (m.source === 'openrouter' ? 'openrouter' : 'cloudflare'),
          is_default: m.is_default === 1 ? 1 : 0,
          supports_power_levels: Boolean(m.supports_power_levels),
          direct_file_mode: m.direct_file_mode !== false,
          paid_credits_only: Boolean(m.paid_credits_only),
          detected_vision: Boolean(m.detected_vision ?? m.supports_vision),
        };
      }),
    [models]
  );

  return (
    <div
      className="relative flex h-full min-h-0 w-full overflow-hidden bg-slate-50 dark:bg-[#050814]"
      data-kb-self-managed="true"
    >
      {/* Sidebar historique (desktop fixe + drawer mobile) */}
      <aside
        className={`${
          historyOpen ? 'fixed inset-y-0 left-0 z-40 flex' : 'hidden lg:flex'
        } w-[280px] shrink-0 flex-col border-r border-slate-200 bg-white dark:border-white/10 dark:bg-[#090E22]`}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-3.5 py-3 dark:border-white/10">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            <span className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
              Conversations ({conversations.length})
            </span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleNewConversation}
              title="Nouvelle conversation"
              className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-600 text-white hover:bg-indigo-700"
            >
              <Plus className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setHistoryOpen(false)}
              className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 lg:hidden dark:text-slate-300 dark:hover:bg-white/10"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="border-b border-slate-200 p-2.5 dark:border-white/10">
          <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-white/10 dark:bg-white/[0.04]">
            <Search className="h-3.5 w-3.5 text-slate-400" />
            <input
              value={historySearch}
              onChange={(e) => setHistorySearch(e.target.value)}
              placeholder="Rechercher..."
              className="w-full bg-transparent text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none dark:text-white"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {loadingConvs ? (
            <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-400">
              <AiBreathingLoader size="sm" tone="indigo" />
              <span>Chargement...</span>
            </div>
          ) : filteredConversations.length === 0 ? (
            <div className="px-3 py-8 text-center text-xs text-slate-400">
              Aucune conversation enregistrée pour le moment.
            </div>
          ) : (
            filteredConversations.map((conv) => {
              const isActive = conv.id === activeConvId;
              const isRenaming = renamingId === conv.id;
              const isConvRunning = Boolean(scopeState.runningByConv[conv.id]);
              const isDraft = isDraftConvKey(conv.id);
              return (
                <div
                  key={conv.id}
                  onClick={() => !isRenaming && selectConversation(conv.id)}
                  className={`group flex cursor-pointer items-start justify-between gap-2 rounded-xl px-2.5 py-2 transition ${
                    isActive
                      ? 'bg-indigo-50 text-indigo-900 border border-indigo-200 dark:bg-indigo-500/15 dark:text-white dark:border-indigo-400/30'
                      : 'text-slate-700 hover:bg-slate-100 border border-transparent dark:text-slate-300 dark:hover:bg-white/[0.05]'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    {isRenaming ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          handleRenameSubmit(conv.id);
                        }}
                        onClick={(e) => e.stopPropagation()}
                        className="flex items-center gap-1"
                      >
                        <input
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          autoFocus
                          className="w-full rounded border border-indigo-400 bg-white px-1.5 py-0.5 text-xs text-slate-900 dark:bg-[#0D142E] dark:text-white"
                        />
                        <button type="submit" className="text-emerald-600">
                          <Check className="h-3.5 w-3.5" />
                        </button>
                      </form>
                    ) : (
                      <>
                        <div className="flex items-center gap-1.5">
                          {isConvRunning && <AiBreathingLoader size="sm" tone="indigo" />}
                          <div className="truncate text-xs font-semibold">{conv.title}</div>
                        </div>
                        <div className="mt-0.5 flex items-center justify-between gap-2 text-[10px] text-slate-400">
                          <span className="truncate">
                            {isConvRunning
                              ? scopeState.runningByConv[conv.id]?.label || 'En cours…'
                              : conv.last_message_preview || `${conv.message_count} msg`}
                          </span>
                          <span className="shrink-0">{formatConvDate(conv.updated_at)}</span>
                        </div>
                      </>
                    )}
                  </div>
                  {!isRenaming && !isDraft && (
                    <div
                      className="flex shrink-0 items-center gap-0.5 opacity-80 sm:opacity-0 sm:group-hover:opacity-100"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setRenamingId(conv.id);
                          setRenameDraft(conv.title);
                        }}
                        title="Renommer"
                        className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700 dark:hover:bg-white/10 dark:hover:text-white"
                      >
                        <Edit3 className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteConversation(conv.id)}
                        title="Supprimer"
                        className="rounded p-1 text-slate-400 hover:bg-rose-100 hover:text-rose-600 dark:hover:bg-rose-500/20 dark:hover:text-rose-300"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        <div className="border-t border-slate-200 p-2.5 dark:border-white/10">
          {confirmClearAll ? (
            <div className="flex items-center justify-between gap-2 rounded-xl bg-rose-50 px-2.5 py-2 text-[11px] dark:bg-rose-500/15">
              <span className="font-semibold text-rose-700 dark:text-rose-300">Tout effacer ?</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={handleClearAllConversations}
                  className="rounded-lg bg-rose-600 px-2 py-1 text-[10px] font-bold text-white"
                >
                  Oui
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(false)}
                  className="rounded-lg bg-slate-200 px-2 py-1 text-[10px] font-bold text-slate-700 dark:bg-white/10 dark:text-white"
                >
                  Non
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              disabled={conversations.length === 0}
              onClick={() => setConfirmClearAll(true)}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-[11px] font-semibold text-slate-600 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40 dark:border-white/10 dark:text-slate-300 dark:hover:bg-rose-500/10 dark:hover:text-rose-300"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Vider l’historique (libérer stockage)
            </button>
          )}
        </div>
      </aside>

      {historyOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/50 lg:hidden"
          onClick={() => setHistoryOpen(false)}
        />
      )}

      {/* Colonne principale du Chat */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Barre d'en-tête IA unifiée (une seule ligne compacte sur mobile et desktop) */}
        <div className="flex flex-nowrap items-center justify-between gap-1.5 sm:gap-2 border-b border-slate-200 bg-white px-2.5 py-2 sm:px-4 dark:border-white/10 dark:bg-[#090E22]">
          <div className="flex min-w-0 shrink-0 items-center gap-1.5 sm:gap-2.5">
            <button
              type="button"
              onClick={() => setHistoryOpen(true)}
              className="flex h-7 w-7 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-lg sm:rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 lg:hidden dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/10"
              title="Historique des conversations"
            >
              <History className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
            </button>
            <div className="shrink-0 flex items-center">
              <DelmasRobot size={22} variant="blue" floating />
            </div>
            <h2 className="hidden md:block truncate text-sm font-bold text-slate-900 dark:text-white">
              Assistant IA Axio
            </h2>
          </div>

          <div className="flex min-w-0 flex-1 flex-nowrap items-center justify-end gap-1 sm:gap-1.5">
            {/* Sélecteur multi-modèles + niveaux de puissance dans l'en-tête */}
            <AiModelPowerSelector
              models={selectorModels}
              selectedModelId={selectedModel?.id || selectedModelId}
              powerLevel={powerLevel}
              hasPurchasedCredits={purchasedCredits > 0}
              disabled={sending}
              onSelectModel={(model, nextPower) => {
                const starredId = getStarredDefaultModel(selectorModels)?.model_id || null;
                setSelectedModelId(model.model_id || model.id);
                setPowerLevel(nextPower);
                saveAppAiSelection('studyhr', model.model_id || model.id, nextPower, starredId);
              }}
              onSelectPowerLevel={(lvl) => {
                const starredId = getStarredDefaultModel(selectorModels)?.model_id || null;
                setPowerLevel(lvl);
                saveAppAiSelection('studyhr', selectedModel?.model_id || selectedModel?.id || selectedModelId, lvl, starredId);
              }}
              onRequirePaidCredits={(m) =>
                setPaidCreditsAlert({
                  open: true,
                  modelName: m.nickname || m.name,
                  message:
                    'Ce modèle est réservé aux crédits IA payants. Achetez des crédits ou choisissez un modèle gratuit.',
                })
              }
              direction="down"
              align="right"
              theme="adaptive"
              compact
              fallbackLabel={selectedModelLabel}
            />

            {/* Sélecteur de langue compact */}
            <div className="flex h-7 sm:h-8 shrink-0 items-center gap-1 rounded-lg sm:rounded-xl border border-slate-200 bg-slate-50 px-1.5 sm:px-2 dark:border-white/10 dark:bg-white/[0.06]">
              <Languages className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-indigo-500 shrink-0" />
              <select
                value={language}
                onChange={(e) => {
                  setLanguage(e.target.value);
                  try {
                    localStorage.setItem('axio_ai_lang', e.target.value);
                  } catch {}
                }}
                className="bg-transparent text-[10px] sm:text-[11px] font-bold text-slate-700 focus:outline-none dark:text-slate-200 max-w-[34px] sm:max-w-none"
                title="Langue de réponse"
              >
                {LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code} className="bg-white dark:bg-[#0B122A] text-slate-900 dark:text-slate-100">
                    {l.short} · {l.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Crédits IA StudyCloud */}
            {creditsBalance !== null && (
              <button
                type="button"
                onClick={() => onOpenPricing?.('ai')}
                className="flex h-7 sm:h-8 shrink-0 items-center gap-1 rounded-lg sm:rounded-xl border border-amber-300/60 bg-amber-50 px-1.5 sm:px-2.5 text-[10px] sm:text-[11px] font-bold text-amber-800 hover:bg-amber-100 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-200 whitespace-nowrap"
                title="Solde crédits IA"
              >
                <Coins className="h-3 w-3 sm:h-3.5 sm:w-3.5 shrink-0" />
                <span>{creditsBalance.toFixed(1)}</span>
                <span className="hidden sm:inline">cr.</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleNewConversation}
              className="flex h-7 sm:h-8 shrink-0 items-center gap-1 rounded-lg sm:rounded-xl bg-indigo-600 px-2 sm:px-2.5 text-[11px] font-semibold text-white hover:bg-indigo-700"
              title="Nouveau chat"
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Nouveau</span>
            </button>
          </div>
        </div>

        {/* Alerte crédits / facturation */}
        {creditAlert && (
          <div className="mx-3 mt-2 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-100">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-300" />
              <span>{creditAlert.message}</span>
            </div>
            {onOpenPricing && (
              <button
                type="button"
                onClick={() => onOpenPricing('ai')}
                className="rounded-xl bg-amber-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-amber-700"
              >
                Recharger mes crédits
              </button>
            )}
          </div>
        )}

        {/* Zone des messages scrollable */}
        <div
          ref={scrollContainerRef}
          data-ai-chat-scroll="true"
          onScroll={handleMessagesScroll}
          className="flex-1 min-h-0 overflow-y-auto px-3 py-4 sm:px-6 space-y-4"
          style={keyboardOffset > 0 ? { paddingBottom: `${keyboardOffset + 24}px` } : undefined}
        >
          {loadingMsgs ? (
            <div className="flex h-full items-center justify-center gap-2.5 text-sm text-slate-400">
              <AiBreathingLoader size="md" tone="indigo" />
              <span>Chargement de la conversation...</span>
            </div>
          ) : messages.length === 0 ? (
            <div className="mx-auto flex max-w-2xl flex-col items-center justify-center py-2.5 sm:py-6 text-center">
              <div className="mb-1.5 sm:mb-3 flex h-12 w-12 sm:h-16 sm:w-16 items-center justify-center scale-75 sm:scale-100">
                <DelmasRobot size={56} variant="blue" floating />
              </div>
              <h3 className="text-sm sm:text-lg font-extrabold text-slate-900 dark:text-white leading-snug">
                Que souhaitez-vous accomplir dans {workspace.organization.name} ?
              </h3>
              <p className="mt-1 sm:mt-1.5 max-w-lg text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 line-clamp-2 sm:line-clamp-none">
                Posez une question en direct sur les présences ou les effectifs, envoyez une photo ou un tableau Excel/PDF pour enregistrer des employés automatiquement, demandez une courbe ou pilotez tous vos menus.
              </p>
              <div className="mt-3 sm:mt-6 grid w-full grid-cols-2 gap-1.5 sm:gap-2.5">
                {QUICK_PROMPTS.map((q) => (
                  <button
                    key={q.prompt}
                    type="button"
                    onClick={() => handleSend(q.prompt)}
                    className="rounded-xl sm:rounded-3xl border border-slate-300/80 bg-white px-2.5 py-2 sm:px-5 sm:py-3.5 text-left text-[11px] sm:text-[13px] font-semibold sm:font-medium leading-tight sm:leading-snug text-slate-800 shadow-[0_2px_8px_rgba(15,23,42,0.05)] transition-all hover:-translate-y-0.5 hover:border-indigo-500 hover:bg-indigo-50/70 hover:text-indigo-900 hover:shadow-md cursor-pointer dark:border-white/15 dark:bg-[#131C3A] dark:text-slate-100 dark:shadow-none dark:hover:border-indigo-400/70 dark:hover:bg-indigo-500/15 dark:hover:text-white"
                  >
                    <span className="sm:hidden line-clamp-2">{q.shortLabel}</span>
                    <span className="hidden sm:inline">{q.prompt}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              const isUser = msg.role === 'user';
              const isLongUser = isUser && msg.content.length > 260;
              const isExpanded = Boolean(expandedUserMsgs[msg.id]);
              const actState = actionStates[msg.id] || { status: 'idle' };

              return (
                <div key={msg.id} className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
                  <div
                    className={`max-w-[92%] sm:max-w-[82%] ${
                      isUser
                        ? 'rounded-2xl rounded-br-md bg-indigo-600 px-3.5 py-2.5 text-white shadow-sm'
                        : 'w-full rounded-2xl rounded-bl-md border border-slate-200 bg-white px-4 py-3.5 text-slate-800 shadow-sm dark:border-white/10 dark:bg-[#0B122A] dark:text-slate-100'
                    }`}
                  >
                    {/* En-tête message assistant */}
                    {!isUser && (
                      <div className="mb-2 flex items-center justify-between gap-2 border-b border-slate-100 pb-1.5 dark:border-white/10">
                        <div className="flex items-center gap-1.5 text-[11px] font-bold text-indigo-600 dark:text-indigo-300">
                          <Bot className="h-3.5 w-3.5" />
                          <span>{msg.modelUsed || selectedModelLabel}</span>
                          <span className="font-normal text-slate-400">· {formatShortTime(msg.createdAt)}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCopy(msg.id, msg.content)}
                          className="flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
                          title="Copier la réponse"
                        >
                          {copiedId === msg.id ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-emerald-500" />
                              <span className="text-emerald-600 dark:text-emerald-400">Copié</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" />
                              <span>Copier</span>
                            </>
                          )}
                        </button>
                      </div>
                    )}

                    {/* Pièces jointes sur message utilisateur */}
                    {isUser && msg.attachments && msg.attachments.length > 0 && (
                      <div className="mb-2 flex flex-wrap gap-1.5">
                        {msg.attachments.map((att, idx) => (
                          <span
                            key={`${att.name}-${idx}`}
                            className="inline-flex items-center gap-1 rounded-lg bg-white/15 px-2 py-0.5 text-[11px] font-medium"
                          >
                            {att.kind === 'image' ? <ImageIcon className="h-3 w-3" /> : <FileText className="h-3 w-3" />}
                            <span className="max-w-[160px] truncate">{att.name}</span>
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Corps du message */}
                    {isUser ? (
                      <div>
                        <p className="whitespace-pre-wrap text-sm leading-relaxed">
                          {isLongUser && !isExpanded ? `${msg.content.slice(0, 260)}…` : msg.content}
                        </p>
                        {isLongUser && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedUserMsgs((prev) => ({ ...prev, [msg.id]: !prev[msg.id] }))
                            }
                            className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-100 underline"
                          >
                            {isExpanded ? (
                              <>
                                Réduire <ChevronUp className="h-3 w-3" />
                              </>
                            ) : (
                              <>
                                Afficher tout <ChevronDown className="h-3 w-3" />
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    ) : (
                      <MaintAiRichContent content={msg.content} />
                    )}

                    {/* Sources Internet */}
                    {!isUser && msg.sources && msg.sources.length > 0 && (
                      <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-2.5 dark:border-white/10 dark:bg-white/[0.03]">
                        <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300">
                          <Globe className="h-3.5 w-3.5 text-cyan-500" />
                          Sources consultées
                        </div>
                        <div className="space-y-1">
                          {msg.sources.map((src, i) => (
                            <a
                              key={i}
                              href={src.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex items-center gap-1.5 text-[11px] text-indigo-600 hover:underline dark:text-indigo-300"
                            >
                              <ExternalLink className="h-3 w-3 shrink-0" />
                              <span className="truncate">{src.title}</span>
                            </a>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Carte de confirmation des actions Axio proposées */}
                    {!isUser && msg.proposedActions && msg.proposedActions.length > 0 && (
                      <div className="mt-3 rounded-2xl border border-indigo-200 bg-indigo-50/70 p-3.5 dark:border-indigo-400/30 dark:bg-indigo-500/10">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-xs font-extrabold text-indigo-900 dark:text-indigo-200">
                            <Sparkles className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                            <span>
                              {msg.proposedActions.length} action(s) prête(s) à enregistrer dans Axio
                            </span>
                          </div>
                        </div>

                        <div className="mt-2.5 space-y-2">
                          {msg.proposedActions.map((act, idx) => (
                            <div
                              key={idx}
                              className={`rounded-xl border px-3 py-2 text-xs ${
                                act.destructive
                                  ? 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-100'
                                  : 'border-slate-200 bg-white text-slate-800 dark:border-white/10 dark:bg-[#090E22] dark:text-slate-100'
                              }`}
                            >
                              <div className="flex items-center gap-2 font-bold">
                                {act.destructive && <AlertTriangle className="h-3.5 w-3.5 text-rose-500" />}
                                <span>{act.label}</span>
                              </div>
                              <p className="mt-0.5 text-[11px] opacity-85">{act.summary}</p>
                            </div>
                          ))}
                        </div>

                        {actState.status === 'idle' && (
                          <div className="mt-3 space-y-2.5">
                            <p className="text-[11.5px] font-medium text-indigo-800 dark:text-indigo-200/90">
                              J’attends votre confirmation pour effectuer {msg.proposedActions.length > 1 ? 'ces tâches' : 'cette tâche'}.
                            </p>
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => handleAcceptActions(msg.id, msg.proposedActions!)}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 cursor-pointer"
                              >
                                <CheckCircle2 className="h-4 w-4" />
                                Accepter et enregistrer
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRejectActions(msg.id)}
                                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-white/15 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10 cursor-pointer"
                              >
                                <XCircle className="h-4 w-4" />
                                Refuser
                              </button>
                            </div>
                          </div>
                        )}

                        {actState.status === 'running' && (
                          <div className="mt-3 flex items-center gap-2.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                            <AiBreathingLoader size="sm" tone="indigo" />
                            <span>Enregistrement de vos modifications en cours dans Axio…</span>
                          </div>
                        )}

                        {actState.status === 'rejected' && (
                          <div className="mt-2.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                            Action annulée — aucune modification appliquée.
                          </div>
                        )}

                        {actState.status === 'done' && actState.results && (
                          <div className="mt-3 space-y-1.5">
                            {actState.results.map((r, i) => (
                              <div
                                key={i}
                                className={`flex items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-[11px] font-semibold ${
                                  r.ok
                                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200'
                                    : 'bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-200'
                                }`}
                              >
                                <span className="truncate">
                                  {r.ok ? '✓ ' : '✕ '}
                                  {r.message}
                                </span>
                                {r.ok && r.targetSection && onNavigate && (
                                  <button
                                    type="button"
                                    onClick={() => onNavigate(r.targetSection!)}
                                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-white/80 px-2 py-0.5 text-[10px] font-bold text-indigo-700 hover:bg-white dark:bg-white/15 dark:text-white cursor-pointer"
                                  >
                                    Voir <ArrowRight className="h-3 w-3" />
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Bouton Continuer la réponse — affiché STRICTEMENT si la limite de tokens a été atteinte */}
                    {!isUser &&
                      msg.id === messages[messages.length - 1]?.id &&
                      Boolean(msg.truncated) &&
                      !sending && (
                        <div className="mt-3 pt-2 border-t border-slate-100 dark:border-white/10">
                          <button
                            type="button"
                            onClick={() =>
                              handleSend(
                                'Continue exactement là où tu t’es arrêté, sans répéter ce que tu as déjà écrit.'
                              )
                            }
                            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/60 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800 transition hover:bg-amber-100 dark:border-amber-500/50 dark:bg-amber-500/15 dark:text-amber-200 dark:hover:bg-amber-500/25 cursor-pointer"
                          >
                            <span>Continuer la réponse</span>
                            <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                          </button>
                        </div>
                      )}

                    {/* Questions de suivi cliquables (masquées tant qu'une confirmation d'action est en attente) */}
                    {!isUser &&
                      !(msg.proposedActions && msg.proposedActions.length > 0 && actState.status === 'idle') &&
                      msg.followUpQuestions &&
                      msg.followUpQuestions.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-1.5 border-t border-slate-100 pt-2.5 dark:border-white/10">
                          {msg.followUpQuestions.map((fq, idx) => (
                            <button
                              key={idx}
                              type="button"
                              disabled={sending}
                              onClick={() => handleSend(fq)}
                              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-left text-[11px] font-medium text-slate-700 transition hover:border-indigo-400 hover:bg-indigo-50 hover:text-indigo-700 disabled:opacity-50 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300 dark:hover:border-indigo-400/50 dark:hover:bg-indigo-500/15 dark:hover:text-white cursor-pointer"
                            >
                              <MessageSquare className="h-3 w-3 shrink-0 text-indigo-500" />
                              <span>{fq}</span>
                            </button>
                          ))}
                        </div>
                      )}
                  </div>
                </div>
              );
            })
          )}

          {sending && (
            <div className="flex justify-start">
              <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs font-semibold text-slate-700 shadow-sm dark:border-white/10 dark:bg-[#0B122A] dark:text-slate-200">
                <DelmasRobot size={24} variant="blue" floating />
                <span>{thinkingLabel}</span>
                <AiBreathingLoader size="md" tone="indigo" />
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Barre de saisie (parité exacte MaintPro + remontée clavier Menu Création) */}
        <div
          data-kb-self-managed="true"
          className={`shrink-0 px-3 sm:px-6 pt-1.5 relative z-30 bg-white dark:bg-[#090E22] ${
            isKeyboardOpen ? 'pb-1.5' : 'pb-2.5 sm:pb-3'
          }`}
          style={{
            transform: keyboardOffset > 0 ? `translateY(-${keyboardOffset}px)` : undefined,
            transition: 'transform 0.18s cubic-bezier(0.2, 0, 0, 1), padding-bottom 0.15s ease-out',
          }}
        >
          {/* Bouton compact "Descendre en bas" positionné juste au-dessus du champ */}
          {showScrollBottomBtn && (
            <div className="pointer-events-none absolute -top-11 inset-x-0 flex justify-center z-30">
              <button
                type="button"
                onClick={() => scrollToBottom(true)}
                aria-label="Revenir en bas de la conversation"
                title="Revenir en bas"
                className="pointer-events-auto w-8 h-8 rounded-full bg-white dark:bg-[#141D38] text-slate-700 dark:text-slate-100 border border-slate-300 dark:border-white/20 shadow-md hover:bg-indigo-600 hover:text-white hover:border-indigo-600 dark:hover:bg-indigo-500 dark:hover:border-indigo-500 flex items-center justify-center cursor-pointer transition-all active:scale-90"
              >
                <ChevronDown className="w-4 h-4 stroke-[2.5]" />
              </button>
            </div>
          )}

          <div className="max-w-3xl mx-auto space-y-2">
            {/* Aperçu des pièces jointes */}
            {attachments.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {attachments.map((att, idx) => (
                  <div
                    key={`${att.name}-${idx}`}
                    className="inline-flex items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-800 dark:border-indigo-400/30 dark:bg-indigo-500/15 dark:text-indigo-200"
                  >
                    {att.previewUrl ? (
                      <img
                        src={att.previewUrl}
                        alt={att.name}
                        className="h-7 w-7 rounded object-cover border border-indigo-200 dark:border-indigo-400/30 shrink-0"
                      />
                    ) : att.kind === 'image' ? (
                      <ImageIcon className="h-3.5 w-3.5" />
                    ) : att.name.match(/\.xlsx?$/i) ? (
                      <FileSpreadsheet className="h-3.5 w-3.5" />
                    ) : (
                      <FileText className="h-3.5 w-3.5" />
                    )}
                    <span className="max-w-[165px] truncate">
                      {att.name}
                      {att.kind === 'audio'
                        ? ' · Audio'
                        : att.kind === 'video'
                          ? ` · Vidéo (${att.visualPagesCount || 1} vues)`
                          : att.visualPagesCount
                            ? ` · Vision (${att.visualPagesCount} p.)`
                            : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                      className="rounded-full p-0.5 hover:bg-indigo-200/70 dark:hover:bg-white/15 cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSend();
              }}
              onDragOver={handleComposerDragOver}
              onDragLeave={handleComposerDragLeave}
              onDrop={handleComposerDrop}
              className={`rounded-2xl bg-slate-100 dark:bg-[#141D38] shadow-[0_2px_14px_rgba(15,23,42,0.08)] dark:shadow-[0_4px_20px_rgba(0,0,0,0.35)] ring-1 transition-all p-2.5 space-y-1.5 ${
                isDragOverComposer
                  ? 'ring-2 ring-indigo-500 dark:ring-indigo-400 bg-indigo-50/70 dark:bg-[#19264B]'
                  : 'ring-slate-200 dark:ring-white/15 focus-within:ring-indigo-500/80 dark:focus-within:ring-indigo-400/70'
              }`}
            >
              <textarea
                ref={textareaRef}
                rows={2}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onPaste={handleComposerPaste}
                onFocus={() => {
                  if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                    window.scrollTo(0, 0);
                    document.body.scrollTop = 0;
                    document.documentElement.scrollTop = 0;
                    window.setTimeout(() => {
                      window.scrollTo(0, 0);
                      scrollToBottom(false);
                    }, 120);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleSend();
                  }
                }}
                placeholder={
                  isRecording
                    ? 'Parlez maintenant, votre voix est transcrite en direct…'
                    : isTranscribing
                      ? 'Transcription de votre voix en cours…'
                      : `Écrivez, collez (Ctrl+V) ou déposez une image / un fichier pour ${selectedModelLabel}…`
                }
                className="sc-ai-composer-textarea w-full min-h-[42px] max-h-36 bg-transparent px-1.5 py-1 text-[14px] leading-relaxed text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-400 outline-none resize-none"
              />

              <div className="flex flex-nowrap items-center justify-between gap-1.5 sm:gap-2 pt-0.5">
                <div className="flex min-w-0 flex-nowrap items-center gap-1.5">
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept={ASSISTANT_MULTIMODAL_ACCEPT}
                    onChange={handlePickFiles}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={attaching || sending || attachments.length >= MAX_ATTACHMENTS}
                    onClick={() => fileInputRef.current?.click()}
                    title="Joindre une image, PDF (même scanné), Word, Excel, PowerPoint, audio ou vidéo"
                    className="inline-flex items-center gap-1.5 h-7 sm:h-8 px-2 sm:px-2.5 rounded-lg border border-slate-200 dark:border-white/15 bg-white dark:bg-[#0D142B] hover:bg-slate-100 dark:hover:bg-[#1B274A] disabled:opacity-45 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer shrink-0"
                  >
                    {attaching ? (
                      <AiBreathingLoader size="sm" tone="indigo" />
                    ) : (
                      <Paperclip className="w-3.5 h-3.5" />
                    )}
                    <span className="hidden sm:inline">Fichier / Média</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setWebSearch((w) => !w)}
                    title="Activer ou désactiver la recherche sur Internet"
                    className={`inline-flex items-center gap-1.5 h-7 sm:h-8 px-2 sm:px-2.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer shrink-0 ${
                      webSearch
                        ? 'bg-indigo-50 dark:bg-indigo-500/20 border-indigo-500 dark:border-indigo-400 text-indigo-700 dark:text-indigo-200'
                        : 'border-slate-200 dark:border-white/15 bg-white dark:bg-[#0D142B] hover:bg-slate-100 dark:hover:bg-[#1B274A] text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Globe className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Internet</span>
                  </button>

                  {promptWords > 800 && (
                    <span
                      className={`text-[11px] font-medium tabular-nums px-1.5 shrink-0 ${
                        promptWords > MAX_PROMPT_WORDS ? 'text-rose-500 font-bold' : 'text-slate-400'
                      }`}
                    >
                      {promptWords}/{MAX_PROMPT_WORDS} mots
                    </span>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                  <button
                    type="button"
                    onClick={toggleVoiceRecording}
                    disabled={isTranscribing}
                    title={isRecording ? 'Arrêter la dictée vocale' : 'Parler au micro pour écrire'}
                    aria-label={isRecording ? 'Arrêter la dictée vocale' : 'Dictée vocale'}
                    className={`h-7 sm:h-8 px-2 sm:px-2.5 rounded-lg border inline-flex items-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
                      isRecording
                        ? 'bg-rose-600 hover:bg-rose-700 border-rose-600 text-white animate-pulse'
                        : 'border-slate-200 dark:border-white/15 bg-white dark:bg-[#0D142B] hover:bg-slate-100 dark:hover:bg-[#1B274A] text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {isTranscribing ? (
                      <AiBreathingLoader size="sm" tone="indigo" />
                    ) : isRecording ? (
                      <MicOff className="w-3.5 h-3.5" />
                    ) : (
                      <Mic className="w-3.5 h-3.5" />
                    )}
                    <span className="hidden sm:inline">
                      {isTranscribing ? 'Transcription…' : isRecording ? 'Arrêter' : 'Micro'}
                    </span>
                  </button>

                  <button
                    type="submit"
                    disabled={sending || promptWords > MAX_PROMPT_WORDS || (!prompt.trim() && attachments.length === 0)}
                    className="h-7 sm:h-8 px-2.5 sm:px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-45 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors shrink-0"
                    title="Envoyer"
                  >
                    {sending ? <AiBreathingLoader size="sm" tone="white" /> : <Send className="w-3.5 h-3.5" />}
                    <span className="hidden xs:inline sm:inline">Envoyer</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      </div>

      {/* Alerte modèle réservé aux crédits IA payants */}
      {paidCreditsAlert.open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={() => setPaidCreditsAlert({ open: false, modelName: '' })}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-amber-300/60 dark:border-amber-500/30 bg-white dark:bg-[#0D142B] p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 dark:bg-amber-500/20 text-amber-600 dark:text-amber-300">
                <Lock className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Crédits IA payants requis
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {paidCreditsAlert.message ||
                    `Le modèle « ${paidCreditsAlert.modelName} » nécessite des crédits IA achetés. Les crédits gratuits ne peuvent pas être utilisés sur ce modèle.`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPaidCreditsAlert({ open: false, modelName: '' })}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPaidCreditsAlert({ open: false, modelName: '' })}
                className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-white/15 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10"
              >
                Fermer
              </button>
              {onOpenPricing && (
                <button
                  type="button"
                  onClick={() => {
                    setPaidCreditsAlert({ open: false, modelName: '' });
                    onOpenPricing('ai');
                  }}
                  className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-sm"
                >
                  Acheter des crédits IA
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
