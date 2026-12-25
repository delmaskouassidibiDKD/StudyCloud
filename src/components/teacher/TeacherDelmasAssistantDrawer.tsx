import React, { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  Clock,
  Plus,
  ChevronDown,
  Globe,
  Check,
  X,
  Search,
  FileText,
  Send,
  FolderOpen,
  Trash2,
  Pin,
  Menu,
  MessageSquare,
  Copy,
  ThumbsUp,
  ThumbsDown,
  Loader2,
  Square,
  CheckCircle2,
  MapPin,
  Image as ImageIcon,
  Volume2,
  ExternalLink,
  Coins,
  Zap,
  ArrowRight,
  AlertCircle,
} from 'lucide-react';
import { DelmasRobot } from '../DelmasRobot';
import { DnaLogo } from '../DnaLogo';
import { MathText } from '../MathText';
import { AiModelPowerSelector } from '../AiModelPowerSelector';
import {
  fetchAppAiModels,
  getStarredDefaultModel,
  resolveInitialAppAiSelection,
  saveAppAiSelection,
  type AiPowerLevel,
  type AppAiModelOption,
} from '../../services/appAiModelsService';
import {
  StudyCloudAPI,
  deductUserAiCredits,
  getGeminiApiKey,
  sendChatMessageToAi,
  getActiveTokensPerCredit,
  convertTokensToCredits,
  formatConsumedCreditsDisplay,
  getAiBillingConfig,
  getUserAiCreditsLive,
  getOpenRouterPublicStatus,
  type OpenRouterPublicStatus,
} from '../../services/api';
import { resetViewerExpand } from '../../utils/viewerExpandManager';
import { buildAiIdentityInstruction, resolveAssistantDisplayName } from '../../utils/aiIdentity';
import {
  extractDocumentDetails,
  resolveImageBase64,
  blobToBase64,
  isPlaceholderExtractedText,
} from '../../services/documentTextExtractor';
import { extractVideoKeyframesFast } from '../../utils/assistantMultimodalExtractor';
import {
  TeacherGradebookAPI,
  compressImageToUpload,
  generateTeacherEntityId,
  getTeacherAuthToken,
  type TeacherDelmasConversationSummary,
  type TeacherDelmasFileRecord,
  type TeacherDelmasMessageRecord,
  type TeacherDelmasWorkspaceSnapshot,
} from '../../services/teacherGradebookApi';
import {
  DEFAULT_TEACHER_DELMAS_KIMI_MODEL,
  DELMAS_UPLOAD_LIMITS,
  SUPPORTED_DELMAS_LANGUAGES,
  buildTeacherDelmasSystemPrompt,
  classifyTeacherDelmasIntent,
  compactHistoryMessageForPrompt,
  computeDelmasVerificationSnapshot,
  filterSafeTeacherDelmasActions,
  looksLikeFalseNoAccessHallucination,
  looksLikeUnfulfilledActionClaim,
  parseSpreadsheetStudentsFromText,
  parseTeacherDelmasAiResponse,
  pickPreferredKimiModel,
  polishTeacherDelmasReply,
  resolveDirectLocalDelmasCommand,
  validateDelmasFileSelection,
  type ResolvedBackgroundModel,
  type TeacherDelmasAction,
  type TeacherDelmasActiveContext,
  type TeacherDelmasExecutionReport,
  type TeacherDelmasSheetBridge,
} from '../../utils/teacherDelmasActionEngine';

export interface TeacherDelmasAssistantRibbonButtonProps {
  isOpen: boolean;
  onToggle: () => void;
  className?: string;
}

/**
 * Bouton du ruban d'outils (placé tout à droite sous les boutons d'agrandissement)
 * Affiche le robot bleu animé qui regarde autour de lui + "Assistant Delmas" écrit en bas.
 */
export const TeacherDelmasAssistantRibbonButton: React.FC<TeacherDelmasAssistantRibbonButtonProps> = ({
  isOpen,
  onToggle,
  className = '',
}) => {
  return (
    <div
      className={`ml-auto pl-2 sm:pl-2.5 pr-1 border-l border-slate-300/80 dark:border-slate-700 flex flex-col items-center justify-center sm:justify-between shrink-0 select-none ${className}`}
    >
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => {
          e.stopPropagation();
          onToggle();
        }}
        className="delmas-ribbon-trigger flex flex-row sm:flex-col items-center justify-center gap-1 sm:gap-0 cursor-pointer group active:scale-95 transition-all select-none shrink-0 outline-none focus:outline-none bg-transparent border-0 p-0"
        title={isOpen ? 'Fermer Assistant Delmas' : 'Ouvrir Assistant Delmas'}
      >
        <div
          className={`relative p-0.5 rounded-full transition-all duration-200 scale-90 sm:scale-100 ${
            isOpen
              ? 'ring-2 ring-blue-500 shadow-[0_0_12px_rgba(37,99,235,0.75)] scale-95 sm:scale-105'
              : 'group-hover:scale-105 shadow-[0_2px_8px_rgba(37,99,235,0.3)]'
          }`}
        >
          <DelmasRobot size={28} variant="blue" />
        </div>
        <span
          className={`text-[10px] font-extrabold tracking-tight sm:mt-0.5 leading-none whitespace-nowrap text-center transition-colors ${
            isOpen
              ? 'text-blue-600 dark:text-blue-300'
              : 'text-blue-600 dark:text-blue-400 group-hover:text-blue-700 dark:group-hover:text-blue-300'
          }`}
        >
          <span className="sm:hidden">Delmas IA</span>
          <span className="hidden sm:inline">Assistant Delmas</span>
        </span>
      </button>
    </div>
  );
};

export interface TeacherDelmasAssistantDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  sheetBridge?: TeacherDelmasSheetBridge;
}

interface UiChatMessage {
  id: string;
  sender: 'user' | 'ai';
  content: string;
  appliedSummaries?: string[];
  actions?: any[];
  attachments?: Array<{
    id: string;
    fileName: string;
    fileType: string;
    mimeType: string;
    sizeBytes?: number;
    url?: string;
    previewDataUrl?: string;
  }>;
  reaction?: 'like' | 'dislike' | null;
  tokens?: number;
  credits?: number;
  credits_deducted?: number;
  isStreaming?: boolean;
  isError?: boolean;
  truncated?: boolean;
  createdAt: number;
}

function formatFileSizeShort(bytes?: number): string {
  const b = Number(bytes) || 0;
  if (b <= 0) return '';
  if (b < 1024) return `${b} o`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} Ko`;
  return `${(b / (1024 * 1024)).toFixed(2)} Mo`;
}

function createSmallImagePreviewDataUrl(file: File): Promise<string | undefined> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        resolve(undefined);
        return;
      }
      const img = new Image();
      img.onload = () => {
        try {
          const maxDim = 220;
          const ratio = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
          const w = Math.max(1, Math.round(img.width * ratio));
          const h = Math.max(1, Math.round(img.height * ratio));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(undefined);
            return;
          }
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/webp', 0.72));
        } catch {
          resolve(undefined);
        }
      };
      img.onerror = () => resolve(undefined);
      img.src = reader.result;
    };
    reader.onerror = () => resolve(undefined);
    reader.readAsDataURL(file);
  });
}

function createVisionReadyImageDataUrl(file: File): Promise<string | undefined> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        resolve(undefined);
        return;
      }
      const img = new Image();
      img.onload = () => {
        try {
          const maxDim = 1360;
          const ratio = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
          const w = Math.max(1, Math.round(img.width * ratio));
          const h = Math.max(1, Math.round(img.height * ratio));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(undefined);
            return;
          }
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          let quality = 0.84;
          let out = canvas.toDataURL('image/jpeg', quality);
          while (out.length > 820_000 && quality > 0.45) {
            quality -= 0.1;
            out = canvas.toDataURL('image/jpeg', quality);
          }
          resolve(out);
        } catch {
          resolve(undefined);
        }
      };
      img.onerror = () => resolve(undefined);
      img.src = reader.result;
    };
    reader.onerror = () => resolve(undefined);
    reader.readAsDataURL(file);
  });
}

function isPlaceholderMediaText(text?: string): boolean {
  if (!text) return true;
  const t = text.trim();
  return !t || isPlaceholderExtractedText(t) || /^\[(?:Image jointe|Enregistrement audio joint)\s*:/i.test(t);
}

/**
 * Exécute un lot d'actions sur le pont actif puis vérifie réellement l'état de l'interface
 * ET la sauvegarde effective en base de données cloud D1 avant toute confirmation à l'utilisateur.
 */
async function executeDelmasActionsWithVerification(
  bridge: TeacherDelmasSheetBridge,
  actions: TeacherDelmasAction[],
  workspaceSnapshot: TeacherDelmasWorkspaceSnapshot | null,
  languageCode: string
): Promise<{ report: TeacherDelmasExecutionReport; displaySummaries: string[] }> {
  const isEn = (languageCode || 'fr').toLowerCase().startsWith('en');
  let report: TeacherDelmasExecutionReport;

  if (typeof bridge.executeActionsVerified === 'function') {
    report = await bridge.executeActionsVerified(actions, workspaceSnapshot);
  } else {
    const before = computeDelmasVerificationSnapshot(bridge.getContext());
    const rawSummaries = await bridge.executeActions(actions, workspaceSnapshot);
    const summaries = Array.isArray(rawSummaries) ? rawSummaries.filter(Boolean) : [];
    const after = computeDelmasVerificationSnapshot(bridge.getContext());
    const changed =
      summaries.length > 0 ||
      before.namedStudents !== after.namedStudents ||
      before.filledNotes !== after.filledNotes ||
      before.noteColumns !== after.noteColumns ||
      before.sortMode !== after.sortMode ||
      before.showMatricule !== after.showMatricule ||
      before.averageScale !== after.averageScale ||
      before.zoomPercent !== after.zoomPercent;
    report = {
      summaries,
      changed,
      uiVerified: changed,
      dbStatus: changed ? 'local_only' : 'not_needed',
      before,
      after,
    };
  }

  const displaySummaries = [...report.summaries];
  if (report.changed) {
    if (report.dbStatus === 'saved') {
      displaySummaries.push(
        isEn
          ? '✓ Verified: table updated & saved to cloud database'
          : '✓ Vérifié : tableau mis à jour et enregistré en base cloud'
      );
    } else if (report.dbStatus === 'offline') {
      displaySummaries.push(
        isEn
          ? '⚠ Table updated (offline: cloud sync pending)'
          : '⚠ Tableau mis à jour (hors ligne : enregistrement cloud en attente)'
      );
    } else if (report.dbStatus === 'error') {
      displaySummaries.push(
        isEn
          ? `⚠ Table updated, cloud save failed (${report.dbError || 'retry'})`
          : `⚠ Tableau mis à jour, mais erreur de sauvegarde cloud (${report.dbError || 'réessayez'})`
      );
    } else if (report.dbStatus === 'local_only') {
      displaySummaries.push(
        isEn ? '✓ Verified: table updated' : '✓ Vérifié : tableau mis à jour'
      );
    }
  }

  return { report, displaySummaries };
}

/**
 * Garde-fou anti-import incomplet : si le LLM n'a émis qu'un échantillon (ex: 2 élèves sur 10)
 * d'un fichier Excel/CSV structuré alors que l'utilisateur n'a pas demandé un sous-ensemble,
 * complète automatiquement le lot avec 100 % des élèves et notes du tableur.
 */
function ensureCompleteSpreadsheetImportActions(
  actions: TeacherDelmasAction[],
  rawUserText: string,
  allConvFiles: TeacherDelmasFileRecord[],
  liveContext: TeacherDelmasActiveContext | null
): TeacherDelmasAction[] {
  if (!liveContext || liveContext.sheetKind !== 'subject' || actions.length === 0) return actions;
  const normUser = String(rawUserText || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  // Si l'utilisateur a explicitement demandé un sous-ensemble ("seulement 2", "uniquement les admis", "sauf..."), respecter son choix !
  if (
    /\b(seulement|uniquement|sauf|hormis|juste\s+(?:les\s+)?\d+|les\s+\d+\s+premiers?|top\s+\d+|filtre\w*|only\s+\d+|except)\b/i.test(
      normUser
    )
  ) {
    return actions;
  }

  const spreadsheetFile = [...allConvFiles]
    .reverse()
    .find(
      (f) =>
        /\.(xlsx|xls|csv)$/i.test(f.fileName || '') &&
        typeof f.extractedText === 'string' &&
        f.extractedText.trim().length > 10
    );
  if (!spreadsheetFile) return actions;

  const fullRows = parseSpreadsheetStudentsFromText(spreadsheetFile.extractedText);
  if (fullRows.length < 2) return actions;

  const hasAddOrSet = actions.some((a) => a.type === 'add_students' || a.type === 'set_students');
  if (!hasAddOrSet) return actions;

  const llmTotalStudents = actions.reduce((sum, a) => {
    if ((a.type === 'add_students' || a.type === 'set_students') && Array.isArray(a.students)) {
      return sum + a.students.length;
    }
    return sum;
  }, 0);

  if (llmTotalStudents >= fullRows.length) return actions;

  // Vérifier qu'au moins un nom émis par le LLM correspond au fichier Excel (pour ne pas écraser une saisie manuelle sans lien avec le fichier)
  const normName = (v: string) =>
    String(v || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();
  const fileNamesSet = new Set(fullRows.map((r) => normName(r.name)));
  const llmMatchedFile = actions.some(
    (a) =>
      (a.type === 'add_students' || a.type === 'set_students') &&
      Array.isArray(a.students) &&
      a.students.some((s: any) => fileNamesSet.has(normName(s?.name || '')))
  );
  if (!llmMatchedFile) return actions;

  const existingNames = new Set(
    (liveContext.students || []).map((s) => normName(s.name || '')).filter(Boolean)
  );
  const completed: TeacherDelmasAction[] = [];
  let replacedOnce = false;
  for (const act of actions) {
    if (!replacedOnce && act.type === 'set_students') {
      completed.push({ type: 'set_students', students: fullRows });
      replacedOnce = true;
      continue;
    }
    if (!replacedOnce && act.type === 'add_students') {
      const toUpdate = fullRows
        .filter((r) => existingNames.has(normName(r.name)))
        .map((r) => ({
          matchName: r.name,
          ...(r.matricule ? { matricule: r.matricule } : {}),
          notes: r.notes,
        }));
      const toAdd = fullRows.filter((r) => !existingNames.has(normName(r.name)));
      if (toUpdate.length > 0) completed.push({ type: 'update_students', updates: toUpdate });
      if (toAdd.length > 0) completed.push({ type: 'add_students', students: toAdd });
      if (toUpdate.length === 0 && toAdd.length === 0) {
        completed.push({ type: 'add_students', students: fullRows });
      }
      replacedOnce = true;
      continue;
    }
    if (act.type === 'add_students' || act.type === 'set_students') {
      continue;
    }
    completed.push(act);
  }
  return completed;
}

function getCachedKimiBackgroundModel(): ResolvedBackgroundModel {
  try {
    const raw = localStorage.getItem('studycloud_active_ai_models_v2');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return pickPreferredKimiModel(parsed, DEFAULT_TEACHER_DELMAS_KIMI_MODEL);
      }
    }
  } catch {}
  return { modelId: DEFAULT_TEACHER_DELMAS_KIMI_MODEL };
}

function getWelcomeCopyForLanguage(langCode: string): {
  title: string;
  subtitle: string;
  placeholder: string;
} {
  const hour = new Date().getHours();
  const isEvening = hour >= 18 || hour < 5;
  switch (langCode) {
    case 'en':
      return {
        title: `${isEvening ? 'Good evening' : 'Hello'}! How can I help you?`,
        subtitle: 'Chat freely, ask a question, or tell me what you need on your sheet.',
        placeholder: 'Write a message or ask for a task...',
      };
    case 'es':
      return {
        title: `${isEvening ? 'Buenas noches' : 'Hola'}! ¿En qué puedo ayudarte?`,
        subtitle: 'Conversa libremente, haz una pregunta o dime qué necesitas en tu tabla.',
        placeholder: 'Escribe un mensaje o pide una tarea...',
      };
    case 'ar':
      return {
        title: 'مرحباً! كيف يمكنني مساعدتك؟',
        subtitle: 'تحدث بحرية، اطرح سؤالك أو أخبرني بما تريد تنفيذه في جدولك.',
        placeholder: 'اكتب رسالتك أو اطلب مهمة...',
      };
    case 'de':
      return {
        title: `${isEvening ? 'Guten Abend' : 'Hallo'}! Wie kann ich Ihnen helfen?`,
        subtitle: 'Sprechen Sie frei, stellen Sie eine Frage oder sagen Sie mir, was in Ihrer Tabelle zu tun ist.',
        placeholder: 'Nachricht schreiben oder eine Aufgabe anfragen...',
      };
    case 'pt':
      return {
        title: `${isEvening ? 'Boa noite' : 'Olá'}! Como posso ajudar?`,
        subtitle: 'Converse livremente, faça uma pergunta ou diga o que precisa na sua tabela.',
        placeholder: 'Escreva uma mensagem ou peça uma tarefa...',
      };
    case 'it':
      return {
        title: `${isEvening ? 'Buonasera' : 'Ciao'}! Come posso aiutarti?`,
        subtitle: 'Parla liberamente, fai una domanda o dimmi cosa fare nella tua tabella.',
        placeholder: 'Scrivi un messaggio o chiedi un’azione...',
      };
    default:
      return {
        title: `${isEvening ? 'Bonsoir' : 'Bonjour'} ! Comment puis-je vous aider ?`,
        subtitle: 'Discutez librement, posez vos questions ou demandez-moi une action sur votre tableau.',
        placeholder: 'Écrivez un message ou demandez une action...',
      };
  }
}

const DELMAS_CONVS_CACHE_PREFIX = 'studycloud_teacher_delmas_convs_v1_';

function getDelmasCachedUserId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const uid =
      localStorage.getItem('unifolder_user_id') ||
      localStorage.getItem('studycloud_user_id') ||
      '';
    return uid && uid !== 'default-user' ? uid : null;
  } catch {
    return null;
  }
}

function readCachedDelmasConversations(
  uid: string | null
): TeacherDelmasConversationSummary[] | null {
  if (!uid || typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(`${DELMAS_CONVS_CACHE_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function writeCachedDelmasConversations(
  uid: string | null,
  list: TeacherDelmasConversationSummary[]
): void {
  if (!uid || typeof window === 'undefined') return;
  try {
    localStorage.setItem(
      `${DELMAS_CONVS_CACHE_PREFIX}${uid}`,
      JSON.stringify(list.slice(0, 100))
    );
  } catch {}
}

// Cache mémoire par compte pour ouvrir instantanément une discussion déjà consultée
const delmasConvDetailsMemCache = new Map<
  string,
  { messages: UiChatMessage[]; files: TeacherDelmasFileRecord[] }
>();

function cacheDelmasConvDetails(
  uid: string | null,
  convId: string,
  messages: UiChatMessage[],
  files: TeacherDelmasFileRecord[]
): void {
  if (!uid || !convId) return;
  const key = `${uid}::${convId}`;
  delmasConvDetailsMemCache.delete(key);
  delmasConvDetailsMemCache.set(key, { messages, files });
  if (delmasConvDetailsMemCache.size > 25) {
    const oldestKey = delmasConvDetailsMemCache.keys().next().value;
    if (oldestKey) delmasConvDetailsMemCache.delete(oldestKey);
  }
}

/**
 * Menu latéral droit coulissant de manière fluide pour l'espace de discussion Assistant Delmas :
 * - Modèle Kimi imposé automatiquement en arrière-plan (aucun sélecteur de modèle affiché)
 * - Sélecteur de langue qui force l'IA à travailler à 100 % dans la langue choisie
 * - Détection fine de l'intention (discussion libre vs analyse vs action sur le tableau)
 * - Réponse écrite en direct caractère par caractère (streaming fluide)
 * - Connaissance en temps réel de la classe, du trimestre et de la matière ouverte (ciblage strict)
 * - Bouton + d'importation de fichiers & images de tout type (photos de notes, Excel, PDF, Word, Audio)
 * - Sauvegarde D1 des conversations + dossier R2 de fichiers liés à chaque conversation
 */
export const TeacherDelmasAssistantDrawer: React.FC<TeacherDelmasAssistantDrawerProps> = ({
  isOpen,
  onClose,
  sheetBridge,
}) => {
  const [chatLanguage, setChatLanguage] = useState<string>(() => {
    try {
      return localStorage.getItem('studycloud_teacher_delmas_lang') || 'fr';
    } catch {
      return 'fr';
    }
  });
  const [isMainLangMenuOpen, setIsMainLangMenuOpen] = useState(false);
  const [isDrawerLangMenuOpen, setIsDrawerLangMenuOpen] = useState(false);
  const [isHistoryDrawerOpen, setIsHistoryDrawerOpen] = useState(false);
  const [historySearch, setHistorySearch] = useState('');
  const [openConvMenuId, setOpenConvMenuId] = useState<string | null>(null);

  // Conversations & dossier de fichiers liés à la conversation active (initialisés depuis le cache local du compte pour un affichage instantané)
  const [conversations, setConversations] = useState<TeacherDelmasConversationSummary[]>(() => {
    const uid = getDelmasCachedUserId();
    return readCachedDelmasConversations(uid) || [];
  });
  const [isLoadingConversations, setIsLoadingConversations] = useState<boolean>(false);
  const [hasLoadedConversationsOnce, setHasLoadedConversationsOnce] = useState<boolean>(() => {
    const uid = getDelmasCachedUserId();
    return Boolean(readCachedDelmasConversations(uid));
  });
  const [isLoadingConversationMessages, setIsLoadingConversationMessages] = useState<boolean>(false);
  const [currentConversationId, setCurrentConversationId] = useState<string>(() =>
    generateTeacherEntityId('tdconv')
  );
  const [currentConversationTitle, setCurrentConversationTitle] =
    useState<string>('Nouvelle discussion');
  const [messages, setMessages] = useState<UiChatMessage[]>([]);
  const [conversationFiles, setConversationFiles] = useState<TeacherDelmasFileRecord[]>([]);
  const [pendingAttachments, setPendingAttachments] = useState<TeacherDelmasFileRecord[]>([]);
  const [isFilesFolderOpen, setIsFilesFolderOpen] = useState(false);
  const [isImportingFiles, setIsImportingFiles] = useState(false);
  const [fileUploadWarning, setFileUploadWarning] = useState<string | null>(null);

  // État d'envoi IA & exécution parallèle multi-conversations (en arrière-plan sans blocage)
  const [inputValue, setInputValue] = useState('');
  const [runningLabelByConv, setRunningLabelByConv] = useState<Record<string, string>>({});
  const [streamingConvIds, setStreamingConvIds] = useState<Set<string>>(() => new Set());
  const [unreadCompletedConvIds, setUnreadCompletedConvIds] = useState<Set<string>>(() => new Set());
  const isThinking = Boolean(runningLabelByConv[currentConversationId]);
  const thinkingLabel =
    runningLabelByConv[currentConversationId] || 'Assistant Delmas réfléchit...';
  const isStreamingReply = streamingConvIds.has(currentConversationId);
  const isGenerating = isThinking || isStreamingReply;
  const otherRunningCount = Object.keys(runningLabelByConv).filter(
    (id) => id !== currentConversationId
  ).length;
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [openCreditsMsgIds, setOpenCreditsMsgIds] = useState<Set<string>>(() => new Set());
  const [tokensPerCredit, setTokensPerCredit] = useState<number>(() => getActiveTokensPerCredit());
  const [isCreditInsufficient, setIsCreditInsufficient] = useState<boolean>(false);
  const [purchasedCredits, setPurchasedCredits] = useState<number | null>(null);
  const purchasedCreditsRef = useRef<number | null>(null);
  const [giftCredits, setGiftCredits] = useState<number | null>(null);
  const [showPaidCreditsModal, setShowPaidCreditsModal] = useState<boolean>(false);
  const [delmasMode, setDelmasMode] = useState<'standard' | 'powerful'>(() => {
    try {
      return localStorage.getItem('studycloud_teacher_delmas_mode') === 'powerful'
        ? 'powerful'
        : 'standard';
    } catch {
      return 'standard';
    }
  });
  const [powerModeStatus, setPowerModeStatus] = useState<OpenRouterPublicStatus>({
    powerModeEnabled: true,
    isBudgetAvailable: true,
    activeModelId: 'google/gemini-4-neon',
    activeModelName: 'Mode Puissant',
    maxImagesPerCall: 6,
    minUserCreditsRequired: 0.5,
  });
  const [powerModeNotice, setPowerModeNotice] = useState<string | null>(null);
  const [workspaceSnapshot, setWorkspaceSnapshot] =
    useState<TeacherDelmasWorkspaceSnapshot | null>(null);
  const [moyennesAppModels, setMoyennesAppModels] = useState<AppAiModelOption[]>([]);
  const [selectedMoyennesModelId, setSelectedMoyennesModelId] = useState<string>('');
  const [moyennesPowerLevel, setMoyennesPowerLevel] = useState<AiPowerLevel>('standard');

  const activeMoyennesModel =
    moyennesAppModels.find((m) => m.id === selectedMoyennesModelId || m.model_id === selectedMoyennesModelId) ||
    moyennesAppModels.find((m) => Number(m.is_default) === 1) ||
    moyennesAppModels[0] ||
    null;

  const handleSelectDelmasMode = (mode: 'standard' | 'powerful') => {
    if (mode === 'powerful' && !powerModeStatus.powerModeEnabled) {
      setPowerModeNotice("Le Mode Puissant est temporairement désactivé par l'administrateur.");
      return;
    }
    setDelmasMode(mode);
    setPowerModeNotice(null);
    try {
      localStorage.setItem('studycloud_teacher_delmas_mode', mode);
    } catch {}
  };

  const toggleCreditsVisibility = (msgId: string) => {
    setOpenCreditsMsgIds((prev) => {
      const next = new Set(prev);
      if (next.has(msgId)) {
        next.delete(msgId);
      } else {
        next.add(msgId);
      }
      return next;
    });
  };

  const resolveActiveUserId = useCallback((): string | undefined => {
    if (typeof window === 'undefined') return undefined;
    try {
      const uid =
        localStorage.getItem('unifolder_user_id') ||
        localStorage.getItem('studycloud_user_id') ||
        '';
      return uid && uid !== 'default-user' ? uid : undefined;
    } catch {
      return undefined;
    }
  }, []);

  // Synchronisation temps réel avec la même base Cloudflare D1 des Crédits IA que le Menu Création
  useEffect(() => {
    getAiBillingConfig()
      .then((res) => {
        if (res && res.success && res.config?.tokens_per_credit) {
          setTokensPerCredit(Number(res.config.tokens_per_credit));
        }
      })
      .catch(() => {});

    const handleConfigUpdate = (e: any) => {
      if (e?.detail?.tokens_per_credit) {
        setTokensPerCredit(Number(e.detail.tokens_per_credit));
      }
    };
    const handleInsufficientCredits = () => {
      setIsCreditInsufficient(true);
    };
    const handlePurchasedCreditsRequired = (e: any) => {
      if (typeof e?.detail?.purchased_remaining === 'number') {
        const paid = Math.max(0, Number(e.detail.purchased_remaining));
        purchasedCreditsRef.current = paid;
        setPurchasedCredits(paid);
      }
      if (typeof e?.detail?.gift_remaining === 'number') {
        setGiftCredits(Math.max(0, Number(e.detail.gift_remaining)));
      }
      setShowPaidCreditsModal(true);
    };
    const handleCreditsUpdated = (e: any) => {
      if (typeof e?.detail?.remaining_balance === 'number') {
        setIsCreditInsufficient(e.detail.remaining_balance <= 0);
      }
      if (typeof e?.detail?.purchased_remaining === 'number') {
        const paid = Math.max(0, Number(e.detail.purchased_remaining));
        purchasedCreditsRef.current = paid;
        setPurchasedCredits(paid);
      }
      if (typeof e?.detail?.gift_remaining === 'number') {
        setGiftCredits(Math.max(0, Number(e.detail.gift_remaining)));
      }
    };

    window.addEventListener('studycloud_billing_config_updated', handleConfigUpdate);
    window.addEventListener('studycloud_insufficient_credits', handleInsufficientCredits);
    window.addEventListener('studycloud_purchased_credits_required', handlePurchasedCreditsRequired);
    window.addEventListener('studycloud_user_credits_updated', handleCreditsUpdated);

    return () => {
      window.removeEventListener('studycloud_billing_config_updated', handleConfigUpdate);
      window.removeEventListener('studycloud_insufficient_credits', handleInsufficientCredits);
      window.removeEventListener('studycloud_purchased_credits_required', handlePurchasedCreditsRequired);
      window.removeEventListener('studycloud_user_credits_updated', handleCreditsUpdated);
    };
  }, []);

  // Contrôle en direct du solde D1 (user_ai_credits : payé vs gratuit) + modèles assignés dans Applications IA -> moyennes
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    const syncMoyennesModelsAndCredits = async () => {
      let paidLive = purchasedCreditsRef.current ?? 0;
      const uid = resolveActiveUserId();
      if (!uid) {
        purchasedCreditsRef.current = 0;
        setPurchasedCredits(0);
        paidLive = 0;
      } else {
        try {
          const res = await getUserAiCreditsLive(uid);
          if (!cancelled && res && res.success && res.credits) {
            const bal = Number(res.credits.balance ?? (res.credits as any).credits_balance ?? 0);
            paidLive = Math.max(0, Number(res.credits.purchased_remaining ?? 0));
            const gift =
              typeof res.credits.gift_remaining === 'number'
                ? Math.max(0, res.credits.gift_remaining)
                : Math.max(0, +(bal - paidLive).toFixed(2));
            purchasedCreditsRef.current = paidLive;
            setPurchasedCredits(paidLive);
            setGiftCredits(gift);
            setIsCreditInsufficient(bal <= 0);
          }
        } catch {}
      }

      fetchAppAiModels('moyennes', { force: true })
        .then((list) => {
          if (cancelled || !Array.isArray(list) || list.length === 0) return;
          setMoyennesAppModels(list);
          const resolved = resolveInitialAppAiSelection('moyennes', list, paidLive > 0);
          if (resolved.model) {
            setSelectedMoyennesModelId(resolved.model.model_id || resolved.model.id);
          }
          setMoyennesPowerLevel(resolved.powerLevel);
        })
        .catch(() => {});

      getOpenRouterPublicStatus()
        .then((st) => {
          if (cancelled) return;
          setPowerModeStatus(st);
          if (!st.powerModeEnabled) {
            setDelmasMode((prev) => (prev === 'powerful' ? 'standard' : prev));
          }
        })
        .catch(() => {});
    };

    void syncMoyennesModelsAndCredits();
    const handleFocusRefresh = () => {
      if (document.visibilityState && document.visibilityState !== 'visible') return;
      void syncMoyennesModelsAndCredits();
    };
    window.addEventListener('focus', handleFocusRefresh);
    document.addEventListener('visibilitychange', handleFocusRefresh);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', handleFocusRefresh);
      document.removeEventListener('visibilitychange', handleFocusRefresh);
    };
  }, [isOpen, resolveActiveUserId]);

  const handleOpenAiSubscriptions = useCallback(() => {
    resetViewerExpand();
    onClose();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('studycloud_open_ai_subscriptions'));
    }
  }, [onClose]);

  const handleOpenAiCreditsPurchase = useCallback(() => {
    resetViewerExpand();
    onClose();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('studycloud_open_authentic_pricing', { detail: { tab: 'ai' } })
      );
    }
  }, [onClose]);

  const getMessageTokens = (msg: UiChatMessage): number => {
    if (typeof msg.tokens === 'number' && msg.tokens > 0) return msg.tokens;
    if (typeof msg.credits === 'number' && msg.credits > 20) return msg.credits;
    return Math.max(55, Math.ceil((msg.content || '').length / 3.8));
  };

  const getMessageCreditsDisplay = (msg: UiChatMessage): string => {
    const rawTokens = getMessageTokens(msg);
    const normLang = (chatLanguage || 'fr').toLowerCase();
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

    if (typeof msg.credits_deducted === 'number' && msg.credits_deducted > 0) {
      const val = msg.credits_deducted;
      const fmt = val.toLocaleString('fr-FR', { maximumFractionDigits: 2 });
      return `${fmt} ${getUnit(val)}`;
    }
    if (
      typeof msg.credits === 'number' &&
      msg.credits > 0 &&
      msg.credits < (msg.tokens || Infinity) &&
      msg.credits < 30
    ) {
      const val = msg.credits;
      const fmt = val.toLocaleString('fr-FR', { maximumFractionDigits: 2 });
      return `${fmt} ${getUnit(val)}`;
    }
    return formatConsumedCreditsDisplay(rawTokens, tokensPerCredit, chatLanguage);
  };

  const creditsUiLabels = (() => {
    const l = (chatLanguage || 'fr').toLowerCase();
    if (l.startsWith('en')) {
      return {
        consumption: 'Consumption:',
        creditsBtn: 'credits',
        insufficientTitle: 'Insufficient AI credits',
        insufficientSub: 'Your AI credit balance is exhausted. Recharge to continue.',
        recharge: 'Recharge',
      };
    }
    if (l.startsWith('es')) {
      return {
        consumption: 'Consumo:',
        creditsBtn: 'créditos',
        insufficientTitle: 'Créditos IA insuficientes',
        insufficientSub: 'Su saldo de créditos se ha agotado. Recargue para continuar.',
        recharge: 'Recargar',
      };
    }
    return {
      consumption: 'Consommation :',
      creditsBtn: 'crédits',
      insufficientTitle: 'Crédit IA insuffisant',
      insufficientSub: 'Votre solde de crédits est épuisé. Rechargez pour continuer.',
      recharge: 'Recharger',
    };
  })();

  // Message d'accueil écrit en direct à l'ouverture (discret et sans pression)
  const welcomeCopy = getWelcomeCopyForLanguage(chatLanguage);
  const [displayedWelcomeTitle, setDisplayedWelcomeTitle] = useState<string>('');
  const [isTypingWelcome, setIsTypingWelcome] = useState<boolean>(false);

  // Redimensionnement horizontal du panneau latéral
  const [drawerWidth, setDrawerWidth] = useState<number>(470);
  const [isResizing, setIsResizing] = useState(false);

  const mainLangMenuRef = useRef<HTMLDivElement>(null);
  const drawerLangMenuRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const messagesScrollRef = useRef<HTMLDivElement>(null);
  const activeControllersByConvRef = useRef<Map<string, AbortController>>(new Map());
  const typingTimersByConvRef = useRef<Map<string, ReturnType<typeof setInterval>>>(new Map());
  const welcomeTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const isUserScrolledUpRef = useRef<boolean>(false);
  const currentConversationIdRef = useRef<string>(currentConversationId);
  const sheetBridgeRef = useRef<TeacherDelmasSheetBridge | null | undefined>(sheetBridge);
  sheetBridgeRef.current = sheetBridge;
  const isMountedRef = useRef<boolean>(true);
  const resolvedKimiModelRef = useRef<ResolvedBackgroundModel>(getCachedKimiBackgroundModel());
  const liveMessagesByConvRef = useRef<Map<string, UiChatMessage[]>>(new Map());
  const pendingStreamsByConvRef = useRef<
    Map<
      string,
      {
        conversationId: string;
        autoTitle: string;
        language: string;
        userMsgId: string;
        aiMsgId: string;
        promptText: string;
        attachmentMetaList: any[];
        userCreatedAt: number;
        appliedSummaries: string[];
        actionsPayload?: any[];
        tokens: number;
        credits: number;
        liveContext: any;
        currentText: string;
        fullText?: string;
        saved: boolean;
      }
    >
  >(new Map());

  useEffect(() => {
    currentConversationIdRef.current = currentConversationId;
  }, [currentConversationId]);

  const currentChatLangObj =
    SUPPORTED_DELMAS_LANGUAGES.find((l) => l.code === chatLanguage) ||
    SUPPORTED_DELMAS_LANGUAGES[0];

  const activeContext = sheetBridge ? sheetBridge.getContext() : null;

  const activeLocationBadge = activeContext
    ? activeContext.sheetKind === 'subject'
      ? `${activeContext.subjectName || 'Matière'} • ${activeContext.className}${
          activeContext.termName ? ` • ${activeContext.termName}` : ''
        }`
      : `${activeContext.averageCardTitle || 'Moyenne générale'} • ${activeContext.className}`
    : '';

  // Écriture fluide du titre d'accueil lors de l'ouverture sur une discussion vide
  useEffect(() => {
    if (welcomeTimerRef.current) {
      clearInterval(welcomeTimerRef.current);
      welcomeTimerRef.current = null;
    }
    if (!isOpen || messages.length > 0) {
      setDisplayedWelcomeTitle(welcomeCopy.title);
      setIsTypingWelcome(false);
      return;
    }
    const target = welcomeCopy.title;
    let idx = 0;
    setDisplayedWelcomeTitle('');
    setIsTypingWelcome(true);
    welcomeTimerRef.current = setInterval(() => {
      idx += 2;
      if (idx >= target.length) {
        setDisplayedWelcomeTitle(target);
        setIsTypingWelcome(false);
        if (welcomeTimerRef.current) {
          clearInterval(welcomeTimerRef.current);
          welcomeTimerRef.current = null;
        }
      } else {
        setDisplayedWelcomeTitle(target.slice(0, idx));
      }
    }, 18);

    return () => {
      if (welcomeTimerRef.current) {
        clearInterval(welcomeTimerRef.current);
        welcomeTimerRef.current = null;
      }
    };
  }, [isOpen, chatLanguage, messages.length === 0]);

  // Nettoyage des timers visuels au démontage (sans annuler les requêtes IA en arrière-plan pour garantir leur sauvegarde D1)
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      typingTimersByConvRef.current.forEach((timer) => clearInterval(timer));
      typingTimersByConvRef.current.clear();
      if (welcomeTimerRef.current) {
        clearInterval(welcomeTimerRef.current);
        welcomeTimerRef.current = null;
      }
    };
  }, []);

  // Auto-scroll fluide vers le bas (respecte si l'utilisateur a défilé vers le haut)
  useEffect(() => {
    if (messagesScrollRef.current && !isUserScrolledUpRef.current) {
      messagesScrollRef.current.scrollTop = messagesScrollRef.current.scrollHeight;
    }
  }, [messages, isThinking, isStreamingReply]);

  const handleMessagesScroll = () => {
    const el = messagesScrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    isUserScrolledUpRef.current = distanceFromBottom > 90;
  };

  // Fermeture des menus déroulants de langue au clic extérieur
  useEffect(() => {
    if (!isMainLangMenuOpen && !isDrawerLangMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (mainLangMenuRef.current && !mainLangMenuRef.current.contains(target)) {
        setIsMainLangMenuOpen(false);
      }
      if (drawerLangMenuRef.current && !drawerLangMenuRef.current.contains(target)) {
        setIsDrawerLangMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isMainLangMenuOpen, isDrawerLangMenuOpen]);

  const hasLoadedModelConfigRef = useRef<boolean>(false);

  // Chargement rapide et indépendant de la liste des discussions (ne jamais bloquer sur le contexte workspace ou la config modèle)
  const refreshConversationsOnly = useCallback(async () => {
    const token = getTeacherAuthToken();
    if (!token) {
      setHasLoadedConversationsOnce(true);
      setIsLoadingConversations(false);
      return;
    }
    setIsLoadingConversations(true);
    try {
      const convRes = await TeacherGradebookAPI.listDelmasConversations().catch(() => null);
      if (convRes?.conversations) {
        setConversations(convRes.conversations);
        writeCachedDelmasConversations(resolveActiveUserId() || null, convRes.conversations);
      }
    } catch {
      // Silencieux hors ligne
    } finally {
      setHasLoadedConversationsOnce(true);
      setIsLoadingConversations(false);
    }
  }, [resolveActiveUserId]);

  // Chargement découplé : les conversations s'affichent immédiatement sans attendre le workspace complet ni le modèle Kimi
  const refreshConversationsAndWorkspace = useCallback(() => {
    const token = getTeacherAuthToken();
    refreshConversationsOnly();

    if (token) {
      TeacherGradebookAPI.getDelmasWorkspaceContext()
        .then((wsRes) => {
          if (wsRes?.workspace) {
            setWorkspaceSnapshot(wsRes.workspace);
          }
        })
        .catch(() => {});
    }

    if (!hasLoadedModelConfigRef.current) {
      StudyCloudAPI.getRobotRougeConfig()
        .then((modelCfg) => {
          if (modelCfg?.success && Array.isArray(modelCfg.models)) {
            resolvedKimiModelRef.current = pickPreferredKimiModel(
              modelCfg.models,
              modelCfg.config?.default_model
            );
            hasLoadedModelConfigRef.current = true;
          }
        })
        .catch(() => {});
    }
  }, [refreshConversationsOnly]);

  // Préchargement silencieux des discussions dès le montage pour une ouverture instantanée
  useEffect(() => {
    if (getTeacherAuthToken()) {
      refreshConversationsOnly();
    }
  }, [refreshConversationsOnly]);

  useEffect(() => {
    if (isOpen) {
      refreshConversationsAndWorkspace();
    }
  }, [isOpen, refreshConversationsAndWorkspace]);

  // Rafraîchir rapidement la liste dès qu'on ouvre le tiroir "Discussions récentes"
  useEffect(() => {
    if (isOpen && isHistoryDrawerOpen) {
      refreshConversationsOnly();
    }
  }, [isOpen, isHistoryDrawerOpen, refreshConversationsOnly]);

  const handleSelectLanguage = (code: string) => {
    setChatLanguage(code);
    try {
      localStorage.setItem('studycloud_teacher_delmas_lang', code);
    } catch {}
    if (
      getTeacherAuthToken() &&
      conversations.some((c) => c.id === currentConversationId)
    ) {
      TeacherGradebookAPI.updateDelmasConversation(currentConversationId, {
        language: code,
      }).catch(() => {});
    }
  };

  const getSheetContextKey = (ctx: any): string =>
    ctx
      ? `${ctx.sheetKind || 'subject'}::${ctx.classId || ''}::${ctx.termId || ''}::${ctx.subjectId || ''}`
      : '';

  const setConvRunningLabel = useCallback((convId: string, label: string | null) => {
    if (!isMountedRef.current) return;
    setRunningLabelByConv((prev) => {
      if (label === null) {
        if (!(convId in prev)) return prev;
        const next = { ...prev };
        delete next[convId];
        return next;
      }
      if (prev[convId] === label) return prev;
      return { ...prev, [convId]: label };
    });
  }, []);

  const setConvStreaming = useCallback((convId: string, active: boolean) => {
    if (!isMountedRef.current) return;
    setStreamingConvIds((prev) => {
      const has = prev.has(convId);
      if (active && has) return prev;
      if (!active && !has) return prev;
      const next = new Set(prev);
      if (active) next.add(convId);
      else next.delete(convId);
      return next;
    });
  }, []);

  const stopConvTypingTimer = useCallback((convId: string) => {
    const timer = typingTimersByConvRef.current.get(convId);
    if (timer) {
      clearInterval(timer);
      typingTimersByConvRef.current.delete(convId);
    }
  }, []);

  const upsertOptimisticConversation = useCallback(
    (convId: string, title: string, liveCtx: any) => {
      if (!isMountedRef.current) return;
      const nowTs = Date.now();
      const uid = resolveActiveUserId() || null;
      setConversations((prev) => {
        const idx = prev.findIndex((c) => c.id === convId);
        let next: TeacherDelmasConversationSummary[];
        if (idx >= 0) {
          const updated = {
            ...prev[idx],
            title: prev[idx].title === 'Nouvelle discussion' ? title : prev[idx].title,
            updatedAt: nowTs,
          };
          next = [updated, ...prev.filter((_, i) => i !== idx)];
        } else {
          const optimistic: TeacherDelmasConversationSummary = {
            id: convId,
            title,
            language: chatLanguage,
            contextYearId: liveCtx?.yearId || null,
            contextSchoolId: liveCtx?.schoolId || null,
            contextClassId: liveCtx?.classId || null,
            contextTermId: liveCtx?.termId || null,
            contextSubjectId: liveCtx?.subjectId || null,
            contextSheetKind: liveCtx?.sheetKind || 'subject',
            isPinned: false,
            pinnedAt: null,
            filesCount: 0,
            createdAt: nowTs,
            updatedAt: nowTs,
          };
          next = [optimistic, ...prev];
        }
        writeCachedDelmasConversations(uid, next);
        return next;
      });
    },
    [chatLanguage, resolveActiveUserId]
  );

  // Si l'utilisateur quitte une conversation en pleine écriture caractère par caractère,
  // finalise instantanément son texte complet en mémoire + D1 sans jamais interrompre les autres tâches !
  const flushVisibleTypingOnSwitch = useCallback(
    (leavingConvId: string) => {
      if (!typingTimersByConvRef.current.has(leavingConvId)) return;
      stopConvTypingTimer(leavingConvId);
      setConvStreaming(leavingConvId, false);
      const meta = pendingStreamsByConvRef.current.get(leavingConvId);
      if (meta && !meta.saved) {
        const completeText = (meta.fullText || meta.currentText || '').trim();
        if (completeText) {
          const prevList = liveMessagesByConvRef.current.get(leavingConvId) || [];
          const finalAiMsg: UiChatMessage = {
            id: meta.aiMsgId,
            sender: 'ai',
            content: completeText,
            actions: meta.actionsPayload || [],
            appliedSummaries: meta.appliedSummaries,
            tokens: meta.tokens,
            credits: meta.credits,
            credits_deducted: meta.credits,
            isStreaming: false,
            createdAt: Date.now(),
          };
          const mergedList = prevList.some((m) => m.id === meta.aiMsgId)
            ? prevList.map((m) => (m.id === meta.aiMsgId ? finalAiMsg : m))
            : [...prevList, finalAiMsg];
          liveMessagesByConvRef.current.set(leavingConvId, mergedList);
          const uid = resolveActiveUserId() || null;
          cacheDelmasConvDetails(uid, leavingConvId, mergedList, conversationFiles);
          // La persistance D1 est déclenchée via la fonction dédiée
          meta.currentText = completeText;
        }
      }
    },
    [conversationFiles, resolveActiveUserId, setConvStreaming, stopConvTypingTimer]
  );

  // Créer une nouvelle discussion (+) — NE JAMAIS annuler les tâches en cours dans les autres discussions !
  const handleStartNewConversation = () => {
    const leavingId = currentConversationIdRef.current;
    flushVisibleTypingOnSwitch(leavingId);
    const pendingMeta = pendingStreamsByConvRef.current.get(leavingId);
    if (pendingMeta && !pendingMeta.saved && pendingMeta.fullText) {
      persistStreamedExchangeToD1(leavingId, pendingMeta.fullText);
    }

    const newId = generateTeacherEntityId('tdconv');
    currentConversationIdRef.current = newId;
    setCurrentConversationId(newId);
    setCurrentConversationTitle('Nouvelle discussion');
    setMessages([]);
    setConversationFiles([]);
    setPendingAttachments([]);
    setFileUploadWarning(null);
    setOpenCreditsMsgIds(new Set());
    setIsLoadingConversationMessages(false);
    setIsFilesFolderOpen(false);
    setIsHistoryDrawerOpen(false);
    setOpenConvMenuId(null);
    setInputValue('');
    isUserScrolledUpRef.current = false;
    setTimeout(() => textareaRef.current?.focus(), 50);
  };

  // Ouvrir une conversation existante depuis l'historique — conserve toutes les autres tâches actives en arrière-plan !
  const handleLoadConversation = async (conv: TeacherDelmasConversationSummary) => {
    const leavingId = currentConversationIdRef.current;
    if (leavingId !== conv.id) {
      flushVisibleTypingOnSwitch(leavingId);
      const pendingMeta = pendingStreamsByConvRef.current.get(leavingId);
      if (pendingMeta && !pendingMeta.saved && pendingMeta.fullText) {
        persistStreamedExchangeToD1(leavingId, pendingMeta.fullText);
      }
    }

    setOpenConvMenuId(null);
    setIsHistoryDrawerOpen(false);
    currentConversationIdRef.current = conv.id;
    setCurrentConversationId(conv.id);
    setCurrentConversationTitle(conv.title);
    if (conv.language) {
      setChatLanguage(conv.language);
    }
    setPendingAttachments([]);
    setFileUploadWarning(null);
    setOpenCreditsMsgIds(new Set());
    setUnreadCompletedConvIds((prev) => {
      if (!prev.has(conv.id)) return prev;
      const next = new Set(prev);
      next.delete(conv.id);
      return next;
    });
    isUserScrolledUpRef.current = false;

    const uid = resolveActiveUserId() || null;
    const liveMemMsgs = liveMessagesByConvRef.current.get(conv.id);
    const cachedDetail = uid ? delmasConvDetailsMemCache.get(`${uid}::${conv.id}`) : undefined;
    const isConvInFlight = activeControllersByConvRef.current.has(conv.id);

    if (liveMemMsgs && liveMemMsgs.length > 0) {
      setMessages(liveMemMsgs);
      if (cachedDetail) setConversationFiles(cachedDetail.files);
      else setConversationFiles([]);
      setIsLoadingConversationMessages(false);
    } else if (cachedDetail) {
      setMessages(cachedDetail.messages);
      setConversationFiles(cachedDetail.files);
      setIsLoadingConversationMessages(false);
    } else {
      setMessages([]);
      setConversationFiles([]);
      setIsLoadingConversationMessages(Boolean(getTeacherAuthToken()));
    }

    if (!getTeacherAuthToken() || isConvInFlight) return;
    try {
      const res = await TeacherGradebookAPI.getDelmasConversation(conv.id);
      if (
        res?.success &&
        currentConversationIdRef.current === conv.id &&
        !activeControllersByConvRef.current.has(conv.id)
      ) {
        const mappedMessages: UiChatMessage[] = (res.messages || []).map(
          (m: TeacherDelmasMessageRecord) => ({
            id: m.id,
            sender: m.sender,
            content: m.content,
            actions: m.actions || [],
            appliedSummaries: Array.isArray(m.actions)
              ? m.actions
                  .map((a: any) => (typeof a?.summary === 'string' ? a.summary : null))
                  .filter(Boolean)
              : [],
            attachments: m.attachments || [],
            reaction: m.reaction || null,
            tokens: Number(m.tokens) || 0,
            credits: Number(m.credits) || 0,
            credits_deducted: Number(m.credits) || 0,
            isStreaming: false,
            createdAt: m.createdAt,
          })
        );
        const mappedFiles = res.files || [];
        // Si une exécution locale vient tout juste d'ajouter des messages en RAM avant D1, ne pas régresser
        const latestLive = liveMessagesByConvRef.current.get(conv.id);
        const bestMessages =
          latestLive && latestLive.length > mappedMessages.length ? latestLive : mappedMessages;
        setMessages(bestMessages);
        setConversationFiles(mappedFiles);
        cacheDelmasConvDetails(uid, conv.id, bestMessages, mappedFiles);
      }
    } catch {
      // Silencieux en cas d'erreur réseau
    } finally {
      if (currentConversationIdRef.current === conv.id) {
        setIsLoadingConversationMessages(false);
      }
    }
  };

  // Épingler / Désépingler une discussion
  const handleTogglePinConversation = async (conv: TeacherDelmasConversationSummary) => {
    const nextPinned = !conv.isPinned;
    const uid = resolveActiveUserId() || null;
    setConversations((prev) => {
      const next = prev.map((c) =>
        c.id === conv.id
          ? { ...c, isPinned: nextPinned, pinnedAt: nextPinned ? Date.now() : null }
          : c
      );
      writeCachedDelmasConversations(uid, next);
      return next;
    });
    if (getTeacherAuthToken()) {
      await TeacherGradebookAPI.updateDelmasConversation(conv.id, {
        isPinned: nextPinned,
      }).catch(() => {});
      refreshConversationsOnly();
    }
  };

  // Supprimer une discussion et son dossier de fichiers R2 (annule uniquement SA tâche si en cours)
  const handleDeleteConversation = async (convId: string) => {
    const ctrl = activeControllersByConvRef.current.get(convId);
    if (ctrl) {
      ctrl.abort();
      activeControllersByConvRef.current.delete(convId);
    }
    stopConvTypingTimer(convId);
    setConvRunningLabel(convId, null);
    setConvStreaming(convId, false);
    pendingStreamsByConvRef.current.delete(convId);
    liveMessagesByConvRef.current.delete(convId);
    setUnreadCompletedConvIds((prev) => {
      if (!prev.has(convId)) return prev;
      const next = new Set(prev);
      next.delete(convId);
      return next;
    });

    const uid = resolveActiveUserId() || null;
    if (uid) {
      delmasConvDetailsMemCache.delete(`${uid}::${convId}`);
    }
    setConversations((prev) => {
      const next = prev.filter((c) => c.id !== convId);
      writeCachedDelmasConversations(uid, next);
      return next;
    });
    if (convId === currentConversationId) {
      handleStartNewConversation();
    }
    if (getTeacherAuthToken()) {
      await TeacherGradebookAPI.deleteDelmasConversation(convId).catch(() => {});
    }
  };

  // Importation de fichiers & images (avec plafonds officiels : max 4/envoi, 1 audio/envoi, 10 Mo img/audio, 15 Mo doc, 25 Mo/envoi, 20/discussion)
  const processImportedFiles = async (fileList: File[]) => {
    if (!fileList || fileList.length === 0) return;

    const { acceptedIndices, rejectedReasons } = validateDelmasFileSelection({
      incomingFiles: fileList.map((f) => ({
        name: f.name,
        type: f.type || '',
        size: Number(f.size) || 0,
      })),
      existingPendingFiles: pendingAttachments,
      existingConversationFilesCount: conversationFiles.length,
    });

    if (rejectedReasons.length > 0) {
      setFileUploadWarning(rejectedReasons.join(' '));
    } else {
      setFileUploadWarning(null);
    }

    if (acceptedIndices.length === 0) return;
    const validFiles = acceptedIndices.map((idx) => fileList[idx]);
    setIsImportingFiles(true);

    try {
      for (const file of validFiles) {
        const origSize = Math.max(0, Number(file.size) || 0);
        const mime = file.type || 'application/octet-stream';
        const isImg =
          mime.startsWith('image/') ||
          /\.(png|jpe?g|webp|gif|bmp|svg)$/i.test(file.name);
        const isAud =
          mime.startsWith('audio/') ||
          /\.(mp3|wav|ogg|m4a|aac|flac|opus)$/i.test(file.name);
        const isVid =
          mime.startsWith('video/') ||
          /\.(mp4|webm|mov|m4v)$/i.test(file.name);

        let extractedText = '';
        let imageBase64: string | undefined = undefined;
        let audioBase64: string | undefined = undefined;
        let documentBase64: string | undefined = undefined;
        let documentImages: Array<{ base64: string; mimeType: string; name?: string }> | undefined =
          undefined;
        let fileType = 'document';
        let fileBlobToUpload: Blob | undefined = undefined;
        let r2DataUrlToUpload: string | undefined = undefined;
        let uploadMime = mime;
        let previewDataUrl: string | undefined = undefined;

        if (isImg) {
          fileType = 'image';
          // 1. Image nette redimensionnée (<= 1600px JPEG 88%) pour une lecture OCR / Vision ultra-rapide et précise
          imageBase64 =
            (await createVisionReadyImageDataUrl(file)) ||
            (await resolveImageBase64(file, `${file.name}_${file.size}`));
          // 2. Miniature légère pour l'aperçu rapide
          previewDataUrl = await createSmallImagePreviewDataUrl(file);
          // 3. Image réellement compressée WebP pour R2 (tout en facturant origSize en Mo dans user_storage_usage !)
          try {
            const compressed = await compressImageToUpload(file, 960, 0.82);
            fileBlobToUpload = compressed.blob;
            r2DataUrlToUpload = compressed.dataUrl;
            uploadMime = compressed.blob.type || 'image/webp';
          } catch {
            r2DataUrlToUpload = imageBase64;
          }
          // Ne pas injecter de texte factice : le contenu réel sera lu par la Vision IA
          extractedText = '';
        } else if (isAud) {
          fileType = 'audio';
          audioBase64 = await blobToBase64(file);
          if (origSize <= 25 * 1024 * 1024) {
            fileBlobToUpload = file;
          }
          extractedText = '';
        } else if (isVid) {
          fileType = 'video';
          const { frames } = await extractVideoKeyframesFast(file, 4);
          if (frames.length > 0) {
            documentImages = frames.map((fr, idx) => ({
              base64: fr.base64,
              mimeType: fr.mimeType || 'image/jpeg',
              name: `${file.name} (frame ${idx + 1} @ ${fr.timestamp ?? 0}s)`,
            }));
            previewDataUrl = frames[0].base64;
          }
          if (origSize <= 25 * 1024 * 1024) {
            fileBlobToUpload = file;
          }
          extractedText = `Vidéo « ${file.name} » (${frames.length} image(s) clé(s) extraites pour analyse Vision rapide).`;
        } else {
          // Extraction complète via documentTextExtractor (PDF avec rendu visuel auto des pages scannées/illustrées, Word, Excel, CSV, PowerPoint, Texte...)
          const details = await extractDocumentDetails({
            id: `local-${Date.now()}-${file.name}`,
            name: file.name,
            type: mime,
            file,
            blob: file,
            _needsCanvas: mime.includes('pdf') || file.name.toLowerCase().endsWith('.pdf'),
          });
          fileType = details.fileType || 'document';
          extractedText = details.textContent || '';
          documentBase64 = details.documentBase64;
          documentImages = details.documentImages;
          if (origSize <= 25 * 1024 * 1024) {
            fileBlobToUpload = file;
          }
        }

        const tempFileId = generateTeacherEntityId('tdfile');
        let savedRecord: TeacherDelmasFileRecord = {
          id: tempFileId,
          conversationId: currentConversationId,
          fileName: file.name,
          mimeType: uploadMime,
          fileType,
          url: previewDataUrl || imageBase64,
          previewDataUrl: previewDataUrl || imageBase64,
          sizeBytes: origSize,
          compressedSizeBytes: fileBlobToUpload?.size || origSize,
          extractedText,
          createdAt: Date.now(),
          imageBase64,
          audioBase64,
          documentBase64,
          documentImages,
        };

        // Enregistrement dans le dossier R2 + table D1 teacher_delmas_files (facturation R2 + D1 immédiate)
        if (getTeacherAuthToken()) {
          try {
            const uploaded = await TeacherGradebookAPI.uploadDelmasConversationFile(
              currentConversationId,
              {
                id: tempFileId,
                fileName: file.name,
                mimeType: uploadMime,
                fileType,
                fileBlob: fileBlobToUpload,
                dataUrl: fileBlobToUpload ? undefined : r2DataUrlToUpload,
                previewDataUrl,
                extractedText,
                originalSizeBytes: origSize,
                sizeBytes: origSize,
                conversationTitle:
                  currentConversationTitle !== 'Nouvelle discussion'
                    ? currentConversationTitle
                    : `Fichier : ${file.name}`,
                language: chatLanguage,
              }
            );
            if (uploaded?.file) {
              savedRecord = {
                ...uploaded.file,
                imageBase64,
                audioBase64,
                documentBase64,
                documentImages,
              };
            }
          } catch (uploadErr: any) {
            // Si le stockage de l'utilisateur est saturé (HTTP 413), le modal d'alerte s'ouvre automatiquement
            if (uploadErr?.isStorageLimitExceeded || uploadErr?.status === 413) {
              throw uploadErr;
            }
            if (uploadErr?.status === 400) {
              setFileUploadWarning(
                uploadErr?.message ||
                  `« ${file.name} » a été refusé par les limites d'envoi.`
              );
              continue;
            }
          }
        }

        setConversationFiles((prev) => [...prev, savedRecord]);
        setPendingAttachments((prev) => [...prev, savedRecord]);
      }

      const uid = resolveActiveUserId() || null;
      if (uid) {
        delmasConvDetailsMemCache.delete(`${uid}::${currentConversationId}`);
      }
      refreshConversationsOnly();
    } catch (err: any) {
      if (err?.isStorageLimitExceeded || err?.status === 413) {
        const quotaMsg: UiChatMessage = {
          id: generateTeacherEntityId('tdmsg'),
          sender: 'ai',
          content:
            err?.message ||
            "Votre espace de stockage est plein. Veuillez libérer de l'espace ou augmenter votre stockage pour importer de nouveaux fichiers.",
          isError: true,
          createdAt: Date.now(),
        };
        setMessages((prev) => [...prev, quotaMsg]);
      }
    } finally {
      setIsImportingFiles(false);
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (files.length > 0) {
      processImportedFiles(files);
    }
  };

  // Support du Collage direct d'image (Ctrl+V) dans la zone de texte
  const handlePasteInTextarea = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const imageFiles: File[] = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type.startsWith('image/')) {
        const f = item.getAsFile();
        if (f) imageFiles.push(f);
      }
    }
    if (imageFiles.length > 0) {
      e.preventDefault();
      processImportedFiles(imageFiles);
    }
  };

  // Supprimer un fichier du dossier de la conversation
  const handleDeleteConversationFile = async (fileId: string) => {
    setConversationFiles((prev) => prev.filter((f) => f.id !== fileId));
    setPendingAttachments((prev) => prev.filter((f) => f.id !== fileId));
    if (getTeacherAuthToken()) {
      await TeacherGradebookAPI.deleteDelmasConversationFile(fileId).catch(() => {});
      const uid = resolveActiveUserId() || null;
      if (uid) {
        delmasConvDetailsMemCache.delete(`${uid}::${currentConversationId}`);
      }
      refreshConversationsOnly();
    }
  };

  const persistStreamedExchangeToD1 = useCallback(
    async (convId: string, finalTextOverride?: string) => {
      const meta = pendingStreamsByConvRef.current.get(convId);
      if (!meta || meta.saved) return;
      meta.saved = true;

      const textToSave = (finalTextOverride ?? meta.currentText ?? '').trim();
      if (!getTeacherAuthToken() || !textToSave) {
        pendingStreamsByConvRef.current.delete(convId);
        return;
      }

      if (isMountedRef.current && currentConversationIdRef.current === meta.conversationId) {
        setCurrentConversationTitle(meta.autoTitle);
      }

      try {
        await TeacherGradebookAPI.saveDelmasMessages(meta.conversationId, {
          title: meta.autoTitle,
          language: meta.language,
          contextYearId: meta.liveContext?.yearId,
          contextSchoolId: meta.liveContext?.schoolId,
          contextClassId: meta.liveContext?.classId,
          contextTermId: meta.liveContext?.termId,
          contextSubjectId: meta.liveContext?.subjectId,
          contextSheetKind: meta.liveContext?.sheetKind || 'subject',
          messages: [
            {
              id: meta.userMsgId,
              sender: 'user',
              content: meta.promptText,
              attachments: meta.attachmentMetaList,
              createdAt: meta.userCreatedAt,
            },
            {
              id: meta.aiMsgId,
              sender: 'ai',
              content: textToSave,
              actions: meta.appliedSummaries.map((s) => ({ summary: s })),
              tokens: meta.tokens,
              credits: meta.credits,
              createdAt: Date.now(),
            },
          ],
        });
      } catch (saveErr: any) {
        if (
          isMountedRef.current &&
          (saveErr?.isStorageLimitExceeded || saveErr?.status === 413) &&
          currentConversationIdRef.current === meta.conversationId
        ) {
          setMessages((prev) => [
            ...prev,
            {
              id: generateTeacherEntityId('tdmsg'),
              sender: 'ai',
              content:
                saveErr?.message ||
                "Votre espace de stockage est plein : cet échange n'a pas pu être archivé dans votre historique cloud. Libérez de l'espace ou augmentez votre stockage.",
              isError: true,
              createdAt: Date.now(),
            },
          ]);
        }
      } finally {
        pendingStreamsByConvRef.current.delete(convId);
      }

      const uid = resolveActiveUserId() || null;
      if (uid && !liveMessagesByConvRef.current.has(meta.conversationId)) {
        delmasConvDetailsMemCache.delete(`${uid}::${meta.conversationId}`);
      }
      if (isMountedRef.current) {
        refreshConversationsOnly();
      }
    },
    [refreshConversationsOnly, resolveActiveUserId]
  );

  // Arrêter UNIQUEMENT la génération de la conversation actuellement affichée (les autres discussions continuent en arrière-plan !)
  const handleStopGeneration = () => {
    const activeConvId = currentConversationIdRef.current;
    const ctrl = activeControllersByConvRef.current.get(activeConvId);
    if (ctrl) {
      ctrl.abort();
      activeControllersByConvRef.current.delete(activeConvId);
    }
    stopConvTypingTimer(activeConvId);
    setMessages((prev) =>
      prev.map((m) => (m.isStreaming ? { ...m, isStreaming: false } : m))
    );
    setConvRunningLabel(activeConvId, null);
    setConvStreaming(activeConvId, false);
    const meta = pendingStreamsByConvRef.current.get(activeConvId);
    if (meta && !meta.saved) {
      persistStreamedExchangeToD1(activeConvId, meta.currentText);
    }
  };

  // Envoi d'un message à l'Assistant Delmas (facturation en crédits IA selon les tokens consommés, identique au Menu Création)
  const handleSendMessage = async (overridePrompt?: string) => {
    const rawText = (typeof overridePrompt === 'string' ? overridePrompt : inputValue).trim();
    if ((!rawText && pendingAttachments.length === 0) || isGenerating || isImportingFiles) {
      return;
    }

    // Garde crédits payants : vérifie soit la case "Crédits payants uniquement" du modèle assigné dans Moyennes, soit le Mode Puissant legacy
    const requiresPaidForThisSend = activeMoyennesModel
      ? Boolean(activeMoyennesModel.paid_credits_only)
      : delmasMode === 'powerful' && powerModeStatus.powerModeEnabled;

    if (requiresPaidForThisSend) {
      const uid = resolveActiveUserId();
      if (!uid) {
        purchasedCreditsRef.current = 0;
        setPurchasedCredits(0);
        setShowPaidCreditsModal(true);
        return;
      }
      let livePaid = purchasedCreditsRef.current;
      if (livePaid === null) {
        try {
          const creditsRes = await getUserAiCreditsLive(uid);
          if (creditsRes && creditsRes.credits) {
            const bal = Number(creditsRes.credits.balance ?? (creditsRes.credits as any).credits_balance ?? 0);
            const paid = Math.max(0, Number(creditsRes.credits.purchased_remaining ?? 0));
            const gift =
              typeof creditsRes.credits.gift_remaining === 'number'
                ? Math.max(0, creditsRes.credits.gift_remaining)
                : Math.max(0, +(bal - paid).toFixed(2));
            purchasedCreditsRef.current = paid;
            setPurchasedCredits(paid);
            setGiftCredits(gift);
            setIsCreditInsufficient(bal <= 0);
            livePaid = paid;
          }
        } catch {}
      }
      const minPaidRequired = Math.max(0.01, Number(powerModeStatus.minUserCreditsRequired || 0.01));
      if (livePaid === null || livePaid <= 0 || livePaid < minPaidRequired) {
        setShowPaidCreditsModal(true);
        return;
      }
    }

    if (isCreditInsufficient) {
      handleOpenAiSubscriptions();
      return;
    }

    const currentAttachments = [...pendingAttachments];
    const hasNewAttachments = currentAttachments.length > 0;
    const hasNewMediaAttachments = currentAttachments.some(
      (f) =>
        f.fileType === 'image' ||
        f.fileType === 'audio' ||
        Boolean(f.imageBase64) ||
        Boolean(f.audioBase64) ||
        Boolean(f.documentBase64) ||
        (f.documentImages && f.documentImages.length > 0)
    );
    const liveContext = sheetBridge ? sheetBridge.getContext() : null;
    const allConvFiles = [
      ...conversationFiles,
      ...currentAttachments.filter(
        (att) => !conversationFiles.some((cf) => cf.id === att.id)
      ),
    ];
    const previousMessages = messages.filter((m) => !m.isError && m.content.trim().length > 0);

    // 0. Résolution déterministe ultra-fiable (effacements exacts, récupération de plainte, import Excel/CSV),
    //    toujours facturée équitablement en tokens/crédits IA dans D1 (sans gaspiller de tokens sur des tableaux inutiles dans le chat)
    const localResolution =
      liveContext && sheetBridge
        ? resolveDirectLocalDelmasCommand({
            message: rawText,
            languageCode: chatLanguage,
            activeContext: liveContext,
            conversationFiles: allConvFiles,
            hasNewAttachments,
            hasNewMediaAttachments,
            recentMessages: previousMessages.slice(-8).map((m) => ({
              sender: m.sender,
              content: m.content,
            })),
          })
        : null;

    const targetConversationId = currentConversationId;
    const targetConversationTitle = currentConversationTitle;
    const targetLanguage = chatLanguage;
    const targetSheetKey = getSheetContextKey(liveContext);

    stopConvTypingTimer(targetConversationId);
    pendingStreamsByConvRef.current.delete(targetConversationId);
    isUserScrolledUpRef.current = false;

    const promptText =
      rawText ||
      (currentAttachments.length === 1
        ? `Peux-tu lire ce fichier « ${currentAttachments[0].fileName} » ?`
        : `Peux-tu lire ces ${currentAttachments.length} fichiers joints ?`);

    const userMsgId = generateTeacherEntityId('tdmsg');
    const aiMsgId = generateTeacherEntityId('tdmsg');
    const now = Date.now();
    const autoTitle =
      targetConversationTitle === 'Nouvelle discussion'
        ? promptText.replace(/\s+/g, ' ').slice(0, 70)
        : targetConversationTitle;

    const attachmentMetaList = currentAttachments.map((f) => ({
      id: f.id,
      fileName: f.fileName,
      fileType: f.fileType,
      mimeType: f.mimeType,
      sizeBytes: f.sizeBytes,
      url: f.url || f.previewDataUrl,
      previewDataUrl: f.previewDataUrl,
    }));

    const userMessage: UiChatMessage = {
      id: userMsgId,
      sender: 'user',
      content: promptText,
      attachments: attachmentMetaList,
      createdAt: now,
    };

    const messagesWithUser = [...messages, userMessage];
    liveMessagesByConvRef.current.set(targetConversationId, messagesWithUser);
    upsertOptimisticConversation(targetConversationId, autoTitle, liveContext);

    setMessages(messagesWithUser);
    if (typeof overridePrompt !== 'string') {
      setInputValue('');
    }
    setPendingAttachments([]);
    setFileUploadWarning(null);

    // Exécution déterministe instantanée + vérification réelle UI & base cloud D1 + facturation tokens/crédits IA
    if (localResolution && sheetBridge) {
      let appliedSummaries: string[] = [];
      let localReport: TeacherDelmasExecutionReport | null = null;
      if (localResolution.actions.length > 0) {
        const verified = await executeDelmasActionsWithVerification(
          sheetBridge,
          localResolution.actions,
          workspaceSnapshot,
          targetLanguage
        );
        localReport = verified.report;
        appliedSummaries = verified.displaySummaries;
      }

      const isEnLocal = (targetLanguage || 'fr').toLowerCase().startsWith('en');
      let finalText = polishTeacherDelmasReply(
        localResolution.chatResponse,
        localReport?.changed ? appliedSummaries.length : 0,
        appliedSummaries
      );
      if (localResolution.actions.length > 0 && localReport && !localReport.changed) {
        finalText = isEnLocal
          ? 'Verification check: no data actually changed in the table.'
          : "Vérification effectuée : aucune donnée n'a changé dans le tableau.";
      } else if (localReport?.changed && localReport.dbStatus === 'error') {
        finalText += isEnLocal
          ? ` (Visible on screen, but cloud save failed: ${localReport.dbError || 'please retry'}.)`
          : ` (Visible à l'écran, mais l'enregistrement en base cloud a échoué : ${localReport.dbError || 'veuillez réessayer'}.)`;
      } else if (localReport?.changed && localReport.dbStatus === 'offline') {
        finalText += isEnLocal
          ? ' (Visible on screen; cloud sync will complete once back online.)'
          : " (Visible à l'écran ; la sauvegarde cloud reprendra dès le retour d'Internet.)";
      }
      const actionsPayload = localResolution.actions.map((a, idx) => ({
        ...a,
        summary: localReport?.summaries[idx] || appliedSummaries[idx] || undefined,
      }));

      // Calcul exact des tokens traités (requête + données/actions traitées + réponse concise, sans aucun tableau inutile)
      const actionsJsonLen = JSON.stringify(localResolution.actions || []).length;
      const billedTokens = Math.max(
        65,
        Math.ceil((promptText.length + actionsJsonLen + finalText.length) / 3.8)
      );
      let billedCredits = convertTokensToCredits(billedTokens, tokensPerCredit);
      const uid = resolveActiveUserId() || null;

      if (uid) {
        try {
          const deductRes = await deductUserAiCredits({
            userId: uid,
            tokens: billedTokens,
            model: 'Assistant Delmas',
            promptPreview: promptText.slice(0, 100),
            responsePreview: finalText.slice(0, 150),
            operationType: 'teacher_gradebook_action',
          });
          if (deductRes?.success && typeof deductRes.credits_deducted === 'number' && deductRes.credits_deducted > 0) {
            billedCredits = deductRes.credits_deducted;
          }
          if (deductRes?.success && typeof deductRes.remaining_balance === 'number' && deductRes.remaining_balance <= 0 && isMountedRef.current) {
            setIsCreditInsufficient(true);
          }
        } catch {}
      }

      const completedAiMsg: UiChatMessage = {
        id: aiMsgId,
        sender: 'ai',
        content: finalText,
        actions: actionsPayload,
        appliedSummaries,
        tokens: billedTokens,
        credits: billedCredits,
        credits_deducted: billedCredits,
        isStreaming: false,
        createdAt: Date.now(),
      };
      const finalConvMessages = [...messagesWithUser, completedAiMsg];
      liveMessagesByConvRef.current.set(targetConversationId, finalConvMessages);
      cacheDelmasConvDetails(uid, targetConversationId, finalConvMessages, allConvFiles);

      pendingStreamsByConvRef.current.set(targetConversationId, {
        conversationId: targetConversationId,
        autoTitle,
        language: targetLanguage,
        userMsgId,
        aiMsgId,
        promptText,
        attachmentMetaList,
        userCreatedAt: now,
        appliedSummaries,
        actionsPayload,
        tokens: billedTokens,
        credits: billedCredits,
        liveContext,
        currentText: finalText,
        fullText: finalText,
        saved: false,
      });

      if (isMountedRef.current && currentConversationIdRef.current === targetConversationId) {
        setMessages(finalConvMessages);
      }
      await persistStreamedExchangeToD1(targetConversationId, finalText);
      return;
    }

    // 1. Détection fine de l'intention réelle (discussion libre vs analyse lecture seule vs action sur le tableau)
    const intentResult = classifyTeacherDelmasIntent({
      message: rawText,
      hasNewAttachments,
      hasConversationFiles: allConvFiles.length > 0,
      activeContext: liveContext,
      workspaceSnapshot,
      recentMessages: previousMessages.slice(-6).map((m) => ({
        sender: m.sender,
        content: m.content,
      })),
    });

    const activeModelIsOpenRouter = activeMoyennesModel
      ? activeMoyennesModel.provider === 'openrouter' ||
        (activeMoyennesModel.id.includes('/') && !activeMoyennesModel.id.startsWith('@cf/'))
      : delmasMode === 'powerful' && powerModeStatus.powerModeEnabled;
    const activeSendMode: 'standard' | 'powerful' = activeModelIsOpenRouter ? 'powerful' : 'standard';
    const effectiveMoyennesPowerLevel: AiPowerLevel =
      activeMoyennesModel?.supports_power_levels ? moyennesPowerLevel : 'standard';
    const effectiveMoyennesModelId = activeMoyennesModel
      ? activeMoyennesModel.id
      : activeSendMode === 'powerful'
      ? powerModeStatus.activeModelId || 'google/gemini-4-neon'
      : resolvedKimiModelRef.current.modelId;

    const activeAssistantDisplayName = resolveAssistantDisplayName(activeMoyennesModel, 'Assistant Delmas');

    setConvRunningLabel(
      targetConversationId,
      activeSendMode === 'powerful'
        ? hasNewAttachments
          ? 'Mode Puissant lit vos fichiers...'
          : intentResult.intent === 'action'
          ? 'Mode Puissant prépare votre tableau...'
          : 'Mode Puissant analyse...'
        : hasNewAttachments
        ? 'Lecture du fichier en cours...'
        : intentResult.intent === 'action'
        ? 'Préparation de votre demande...'
        : intentResult.intent === 'inspect'
        ? 'Analyse en cours...'
        : `${activeAssistantDisplayName} réfléchit...`
    );
    setConvStreaming(targetConversationId, false);

    const controller = new AbortController();
    activeControllersByConvRef.current.set(targetConversationId, controller);

    try {
      const systemPrompt = liveContext
        ? buildTeacherDelmasSystemPrompt({
            languageCode: chatLanguage,
            activeContext: liveContext,
            workspaceSnapshot,
            conversationFiles: allConvFiles,
            intent: intentResult.intent,
            needsWorkspaceDb: intentResult.needsWorkspaceDb,
            referencesActiveFiles: intentResult.referencesActiveFiles,
            assistantName: activeAssistantDisplayName,
          })
        : `Tu es **${activeAssistantDisplayName}**. ${buildAiIdentityInstruction(activeAssistantDisplayName)} ${currentChatLangObj.promptInstruction}`;

      // Historique propre et compact (supprime les anciens tableaux géants pour économiser les crédits !)
      const sanitizedTurns: Array<{ role: 'user' | 'assistant'; content: string }> = [];
      for (const m of previousMessages.slice(-8)) {
        const role: 'user' | 'assistant' = m.sender === 'user' ? 'user' : 'assistant';
        const compactContent = compactHistoryMessageForPrompt(m.content, role);
        const last = sanitizedTurns[sanitizedTurns.length - 1];
        if (last && last.role === role) {
          last.content = `${last.content}\n\n${compactContent}`;
        } else {
          sanitizedTurns.push({ role, content: compactContent });
        }
      }
      const lastTurn = sanitizedTurns[sanitizedTurns.length - 1];
      if (lastTurn && lastTurn.role === 'user') {
        lastTurn.content = `${lastTurn.content}\n\n${promptText}`;
      } else {
        sanitizedTurns.push({ role: 'user', content: promptText });
      }

      const historyPayload = [
        { role: 'system', content: systemPrompt },
        ...sanitizedTurns,
      ];

      // =========================================================================
      // MÉMOIRE PERMANENTE DES FICHIERS DU DOSSIER DE CETTE CONVERSATION
      // (Comme dans le Menu Création, tous les fichiers non supprimés restent connectés !)
      // =========================================================================
      const hasAnyConvFiles = allConvFiles.length > 0;
      const isExplicitReanalysisRequested =
        /(?:r[ée]-?analyse|r[ée]examine|re-?regarde|regarde\s+[àa]\s*nouveau|revois|refais\s+(?:l'|une\s+)?analyse|nouvelle\s+analyse|relis|zoom\s+sur|v[ée]rifie\s+[àa]\s*nouveau|tu\s+(?:ne\s+)?(?:la|le|les)?\s*vois|tu\s+vois\s+pas|vois[- ]tu|as[- ]tu\s+vu|tu\s+as\s+vu|l['’]?image|limage)/i.test(
          rawText
        );

      const imageFilesInConv = [
        ...currentAttachments.filter((f) => f.fileType === 'image' || Boolean(f.imageBase64)),
        ...[...allConvFiles]
          .reverse()
          .filter(
            (f) =>
              (f.fileType === 'image' || Boolean(f.imageBase64)) &&
              !currentAttachments.some((c) => c.id === f.id)
          ),
      ];

      const unanalyzedImageRecord = imageFilesInConv.find((f) =>
        isPlaceholderMediaText(f.extractedText)
      );
      const targetImageRecord =
        unanalyzedImageRecord ||
        (hasNewAttachments || isExplicitReanalysisRequested ? imageFilesInConv[0] : undefined);

      const shouldRunVisionPass = Boolean(
        targetImageRecord &&
          (hasNewAttachments ||
            isExplicitReanalysisRequested ||
            (intentResult.intent !== 'chat' && isPlaceholderMediaText(targetImageRecord.extractedText)))
      );

      // Si une image d'une discussion rechargée n'a plus son base64 en RAM, on la recharge depuis son URL R2 signée
      let resolvedImageBase64 = shouldRunVisionPass ? targetImageRecord?.imageBase64 : undefined;
      if (
        shouldRunVisionPass &&
        targetImageRecord &&
        !resolvedImageBase64 &&
        targetImageRecord.url
      ) {
        try {
          const imgRes = await fetch(targetImageRecord.url);
          if (imgRes.ok) {
            const imgBlob = await imgRes.blob();
            resolvedImageBase64 = await blobToBase64(imgBlob);
          }
        } catch {}
      }

      // Support multi-images & multi-pages PDF dans le même envoi (6 pages en Mode Moyen, 8 en Mode Puissant)
      const maxImagesAllowed =
        activeSendMode === 'powerful'
          ? Math.max(8, powerModeStatus.maxImagesPerCall || 8)
          : 6;

      const extraPendingImages = shouldRunVisionPass
        ? currentAttachments
            .filter(
              (f) =>
                f.id !== targetImageRecord?.id &&
                (f.fileType === 'image' || Boolean(f.imageBase64)) &&
                Boolean(f.imageBase64)
            )
            .slice(0, maxImagesAllowed)
            .map((f) => ({
              base64: f.imageBase64 as string,
              mimeType: f.mimeType || 'image/jpeg',
              name: f.fileName,
            }))
        : [];

      const audioFilesInConv = [
        ...currentAttachments.filter((f) => f.fileType === 'audio' || Boolean(f.audioBase64)),
        ...[...allConvFiles]
          .reverse()
          .filter(
            (f) =>
              (f.fileType === 'audio' || Boolean(f.audioBase64)) &&
              !currentAttachments.some((c) => c.id === f.id)
          ),
      ];
      const targetAudioRecord = audioFilesInConv.find(
        (f) => hasNewAttachments || isPlaceholderMediaText(f.extractedText)
      );
      const shouldRunAudioPass = Boolean(
        targetAudioRecord &&
          targetAudioRecord.audioBase64 &&
          (hasNewAttachments ||
            (intentResult.intent !== 'chat' && isPlaceholderMediaText(targetAudioRecord.extractedText)))
      );

      const isPdfFileRec = (f: TeacherDelmasFileRecord) =>
        f.fileType === 'pdf' ||
        String(f.mimeType || '').toLowerCase().includes('pdf') ||
        String(f.fileName || '').toLowerCase().endsWith('.pdf');

      const firstDoc =
        currentAttachments.find(
          (f) => f.documentBase64 || (f.documentImages && f.documentImages.length > 0) || isPdfFileRec(f)
        ) ||
        [...allConvFiles]
          .reverse()
          .find(
            (f) =>
              (f.documentBase64 || (f.documentImages && f.documentImages.length > 0) || isPdfFileRec(f)) &&
              (isPlaceholderMediaText(f.extractedText) || isExplicitReanalysisRequested)
          );

      // Si un PDF d'une conversation rechargée n'a plus ses images de pages en RAM, on les régénère automatiquement depuis R2
      let resolvedDocBase64 = firstDoc?.documentBase64;
      let resolvedDocImages = firstDoc?.documentImages || [];
      if (
        firstDoc &&
        isPdfFileRec(firstDoc) &&
        resolvedDocImages.length === 0 &&
        firstDoc.url &&
        (hasNewAttachments || isPlaceholderMediaText(firstDoc.extractedText) || isExplicitReanalysisRequested)
      ) {
        try {
          const reloadedPdf = await extractDocumentDetails({
            id: firstDoc.id,
            name: firstDoc.fileName,
            type: firstDoc.mimeType || 'application/pdf',
            url: firstDoc.url,
            _needsCanvas: true,
          });
          if (reloadedPdf.documentImages && reloadedPdf.documentImages.length > 0) {
            resolvedDocImages = reloadedPdf.documentImages;
          }
          if (!resolvedDocBase64 && reloadedPdf.documentBase64) {
            resolvedDocBase64 = reloadedPdf.documentBase64;
          }
        } catch {}
      }

      // Fusionner toutes les pages visuelles des PDF joints dans cet envoi
      const allPendingDocImages = currentAttachments.flatMap((f) =>
        f.id === firstDoc?.id ? resolvedDocImages : f.documentImages || []
      );
      const mergedDocumentImages = [
        ...extraPendingImages,
        ...(allPendingDocImages.length > 0 ? allPendingDocImages : resolvedDocImages),
      ].slice(0, maxImagesAllowed);

      // Économie stricte de tokens : quand liveContext est actif, le texte des fichiers pertinents est déjà dans systemPrompt — ne jamais le dupliquer !
      const combinedDocText =
        !liveContext && hasAnyConvFiles && intentResult.referencesActiveFiles
          ? allConvFiles
              .filter((f) => !isPlaceholderMediaText(f.extractedText))
              .map((f) => `[Fichier: ${f.fileName}]\n${f.extractedText}`)
              .join('\n\n')
          : '';

      const activeAttachedFileName =
        hasAnyConvFiles && (intentResult.referencesActiveFiles || shouldRunVisionPass || shouldRunAudioPass)
          ? currentAttachments.length > 0
            ? currentAttachments.map((f) => f.fileName).join(', ')
            : allConvFiles.map((f) => f.fileName).join(', ')
          : undefined;

      // Modèle Kimi résolu silencieusement en arrière-plan (ex: @cf/moonshotai/kimi-k2.7-code)
      const kimiModel = resolvedKimiModelRef.current || {
        modelId: DEFAULT_TEACHER_DELMAS_KIMI_MODEL,
      };
      const configuredToken = kimiModel.apiToken || undefined;
      const activeUserId = resolveActiveUserId();

      const teacherFilesForLoop = allConvFiles
        .filter((f) => !isPlaceholderMediaText(f.extractedText))
        .map((f) => ({
          fileName: f.fileName,
          fileType: f.fileType,
          extractedText: String(f.extractedText || '').slice(0, 60000),
        }));

      const teacherSheetContextForLoop = liveContext
        ? {
            sheetKind: liveContext.sheetKind,
            classId: liveContext.classId,
            className: liveContext.className,
            termId: liveContext.termId,
            termName: liveContext.termName,
            subjectId: liveContext.subjectId,
            subjectName: liveContext.subjectName,
            sortMode: liveContext.sortMode,
            showMatricule: liveContext.showMatricule,
            averageScale: liveContext.averageScale,
            zoomPercent: liveContext.zoomPercent,
            noteColumns: liveContext.noteColumns,
            students: liveContext.students.slice(0, 200).map((s) => ({
              rowIndex: s.rowIndex,
              id: s.id,
              name: s.name,
              matricule: s.matricule,
              notes: s.notes,
              averageFormatted: s.averageFormatted,
              rank: s.rank,
              mention: s.mention,
            })),
          }
        : undefined;

      const aiRes = await sendChatMessageToAi({
        messages: historyPayload,
        history: historyPayload,
        prompt: promptText,
        message: promptText,
        userId: activeUserId,
        conversationId: targetConversationId,
        appId: 'moyennes',
        delmasMode: activeSendMode,
        powerLevel: effectiveMoyennesPowerLevel,
        model: activeMoyennesModel ? effectiveMoyennesModelId : (activeSendMode === 'powerful' ? (powerModeStatus.activeModelId || 'google/gemini-4-neon') : kimiModel.modelId),
        selectedModel: activeMoyennesModel ? effectiveMoyennesModelId : (activeSendMode === 'powerful' ? (powerModeStatus.activeModelId || 'google/gemini-4-neon') : kimiModel.modelId),
        assistantName: activeAssistantDisplayName,
        apiKey: configuredToken || getGeminiApiKey() || undefined,
        apiToken: configuredToken,
        isOrchestratorChat: false,
        requested_type: undefined,
        skipChatHistory: true,
        assistantContext: 'teacher_gradebook',
        useAgentToolLoop: true,
        teacherIntent: intentResult.intent,
        teacherSheetContext: teacherSheetContextForLoop,
        teacherFiles: teacherFilesForLoop.length > 0 ? teacherFilesForLoop : undefined,
        attachedFileName: activeAttachedFileName,
        attachedFileContent: combinedDocText || undefined,
        imageBase64: resolvedImageBase64,
        mimeType: resolvedImageBase64
          ? (resolvedImageBase64.startsWith('data:image/jpeg') ? 'image/jpeg' : targetImageRecord?.mimeType || 'image/jpeg')
          : firstDoc?.mimeType,
        audioBase64: shouldRunAudioPass ? targetAudioRecord?.audioBase64 : undefined,
        audioMimeType: shouldRunAudioPass ? targetAudioRecord?.mimeType : undefined,
        documentBase64: resolvedDocBase64,
        documentMimeType: firstDoc?.mimeType || (resolvedDocBase64 ? 'application/pdf' : undefined),
        documentImages: mergedDocumentImages.length > 0 ? mergedDocumentImages : undefined,
        videoFrames: (() => {
          const vf = currentAttachments
            .filter((f) => f.fileType === 'video' && Array.isArray(f.documentImages))
            .flatMap((f) => f.documentImages || [])
            .slice(0, 4)
            .map((fr, idx) => ({ base64: fr.base64, mimeType: fr.mimeType || 'image/jpeg', timestamp: idx }));
          return vf.length > 0 ? vf : undefined;
        })(),
        signal: controller.signal,
        abortSignal: controller.signal,
      });

      if (aiRes.power_mode_fallback_reason && isMountedRef.current) {
        setPowerModeNotice(aiRes.power_mode_fallback_reason);
        window.setTimeout(() => {
          if (isMountedRef.current) setPowerModeNotice(null);
        }, 7000);
      }

      // Persister définitivement en D1 (teacher_delmas_files.extracted_text) + en mémoire locale
      // le rapport réel Vision / Whisper pour qu'Assistant Delmas n'oublie JAMAIS ce fichier !
      if (aiRes.perceptionReport && (targetImageRecord || targetAudioRecord || firstDoc)) {
        const targetId = targetImageRecord?.id || targetAudioRecord?.id || firstDoc?.id;
        const cleanReport = String(aiRes.perceptionReport).trim();
        if (targetId && cleanReport) {
          setConversationFiles((prev) =>
            prev.map((cf) =>
              cf.id === targetId ? { ...cf, extractedText: cleanReport } : cf
            )
          );
          if (getTeacherAuthToken()) {
            TeacherGradebookAPI.updateDelmasConversationFile(targetId, {
              extractedText: cleanReport,
            }).catch(() => {});
          }
        }
      }

      // Si l'utilisateur a explicitement cliqué sur Stop / supprimé CETTE conversation : on arrête proprement.
      // En revanche, s'il a simplement changé de conversation ou créé une nouvelle discussion, ON CONTINUE EN ARRIÈRE-PLAN !
      if (controller.signal.aborted) {
        activeControllersByConvRef.current.delete(targetConversationId);
        setConvRunningLabel(targetConversationId, null);
        setConvStreaming(targetConversationId, false);
        return;
      }

      const rawAiOutput =
        aiRes.raw_response || aiRes.rawResponse || aiRes.response || aiRes.chat_response || '';

      // Extraction propre + priorité aux actions natives validées par Zod depuis la boucle agent serveur,
      // avec repli transparent vers le bloc <delmas_actions> si le modèle a utilisé le chemin classique.
      let parsed = parseTeacherDelmasAiResponse(rawAiOutput, {
        allowActions: intentResult.intent === 'action',
      });
      const nativeStructuredActions =
        intentResult.intent === 'action' && Array.isArray(aiRes.structured_actions) && aiRes.structured_actions.length > 0
          ? aiRes.structured_actions
          : [];
      const candidateActions =
        nativeStructuredActions.length > 0 ? nativeStructuredActions : parsed.actions;
      const sourceFileTexts = [
        ...(aiRes.perceptionReport ? [String(aiRes.perceptionReport)] : []),
        ...allConvFiles
          .filter((f) => !isPlaceholderMediaText(f.extractedText))
          .map((f) => String(f.extractedText || '')),
      ];
      const recentUserMessages = previousMessages
        .filter((m) => m.sender === 'user')
        .slice(-5)
        .map((m) => m.content);
      let safeActions = filterSafeTeacherDelmasActions(candidateActions, rawText, {
        hasAttachedFiles: hasAnyConvFiles && (intentResult.referencesActiveFiles || shouldRunVisionPass),
        sourceFileTexts,
        recentUserMessages,
      });

      // Auto-récupération silencieuse si l'IA a affirmé avoir fait l'action (ou nié son accès) sans émettre <delmas_actions>,
      // Y COMPRIS si le routeur initial avait classé le tour en 'inspect'/'chat' (ex: "OUI" après une proposition d'import) !
      const claimedActionWithoutBlock =
        safeActions.length === 0 &&
        Boolean(sheetBridgeRef.current) &&
        Boolean(liveContext) &&
        (looksLikeUnfulfilledActionClaim(parsed.chatResponse) ||
          looksLikeFalseNoAccessHallucination(parsed.chatResponse));

      if (claimedActionWithoutBlock) {
        // 1. Récupération déterministe instantanée si l'IA prétend avoir importé un fichier Excel/CSV présent dans la discussion
        const spreadsheetFileForRecovery =
          liveContext?.sheetKind === 'subject'
            ? [...allConvFiles]
                .reverse()
                .find(
                  (f) =>
                    /\.(xlsx|xls|csv)$/i.test(f.fileName || '') &&
                    typeof f.extractedText === 'string' &&
                    f.extractedText.trim().length > 10
                )
            : undefined;
        const claimsSpreadsheetImport =
          Boolean(spreadsheetFileForRecovery) &&
          /\b(import\w*|excel|xlsx|csv|fichier|eleve\w*|rempli\w*|renseign\w*|ajoute\w*|insere\w*)\b/i.test(
            `${parsed.chatResponse} ${rawText}`
          );

        if (claimsSpreadsheetImport && spreadsheetFileForRecovery) {
          const fullRows = parseSpreadsheetStudentsFromText(spreadsheetFileForRecovery.extractedText);
          if (fullRows.length > 0) {
            const normName = (v: string) =>
              String(v || '')
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
                .toLowerCase()
                .replace(/\s+/g, ' ')
                .trim();
            const existingNames = new Set(
              (liveContext?.students || []).map((s) => normName(s.name || '')).filter(Boolean)
            );
            const toUpdate = fullRows
              .filter((r) => existingNames.has(normName(r.name)))
              .map((r) => ({
                matchName: r.name,
                ...(r.matricule ? { matricule: r.matricule } : {}),
                notes: r.notes,
              }));
            const toAdd = fullRows.filter((r) => !existingNames.has(normName(r.name)));
            const recoveredActions: TeacherDelmasAction[] = [];
            if (toUpdate.length > 0) recoveredActions.push({ type: 'update_students', updates: toUpdate });
            if (toAdd.length > 0) recoveredActions.push({ type: 'add_students', students: toAdd });
            if (recoveredActions.length === 0) {
              recoveredActions.push({ type: 'add_students', students: fullRows });
            }
            safeActions = recoveredActions;
          }
        }

        // 2. Sinon, tentative de récupération ciblée via Kimi avec fichiers COMPLETS (jamais tronqués !)
        if (safeActions.length === 0) {
          try {
            setConvRunningLabel(targetConversationId, 'Application sur le tableau...');
            const recoverySystemPrompt = buildTeacherDelmasSystemPrompt({
              languageCode: targetLanguage,
              activeContext: liveContext!,
              workspaceSnapshot,
              conversationFiles: allConvFiles,
              intent: 'action',
              needsWorkspaceDb: intentResult.needsWorkspaceDb,
              referencesActiveFiles: hasAnyConvFiles,
            });
            const recoveryPrompt = `Demande exacte de l'utilisateur : « ${promptText} »\nRéponse précédente sans exécution réelle : « ${compactHistoryMessageForPrompt(parsed.chatResponse, 'assistant')} »\n\nCONSIGNE STRICTE : Tu ES connecté en direct au tableau. L'action n'a PAS encore été appliquée car le bloc <delmas_actions> manquait. Renvoie UNIQUEMENT le bloc JSON <delmas_actions>[...]</delmas_actions> valide et COMPLET (inclus 100 % de TOUS les élèves/lignes/éléments concernés sans JAMAIS tronquer ni échantillonner) pour exécuter immédiatement cette demande.`;

            const recoveryHistory = [
              { role: 'system', content: recoverySystemPrompt },
              ...sanitizedTurns.slice(-6),
              { role: 'user', content: recoveryPrompt },
            ];
            const recRes = await sendChatMessageToAi({
              messages: recoveryHistory,
              message: recoveryPrompt,
              history: recoveryHistory,
              appId: 'moyennes',
              delmasMode: activeSendMode,
              powerLevel: effectiveMoyennesPowerLevel,
              model: effectiveMoyennesModelId,
              selectedModel: effectiveMoyennesModelId,
              apiKey: resolvedKimiModelRef.current.apiToken || getGeminiApiKey() || undefined,
              userId: resolveActiveUserId(),
              assistantContext: 'teacher_gradebook',
              useAgentToolLoop: true,
              teacherIntent: 'action',
              teacherSheetContext: teacherSheetContextForLoop,
              teacherFiles: teacherFilesForLoop.length > 0 ? teacherFilesForLoop : undefined,
              signal: controller.signal,
              abortSignal: controller.signal,
            });
            const recRaw =
              recRes.raw_response || recRes.rawResponse || recRes.response || recRes.chat_response || '';
            const recParsed = parseTeacherDelmasAiResponse(recRaw, { allowActions: true });
            const recCandidates =
              Array.isArray(recRes.structured_actions) && recRes.structured_actions.length > 0
                ? recRes.structured_actions
                : recParsed.actions;
            const recSafe = filterSafeTeacherDelmasActions(recCandidates, rawText, {
              hasAttachedFiles: hasAnyConvFiles,
              sourceFileTexts,
              recentUserMessages,
            });
            if (recSafe.length > 0) {
              safeActions = recSafe;
            }
          } catch {
            // Échec silencieux de la tentative de récupération : le garde-fou d'honnêteté ci-dessous empêchera tout faux "C'est fait !"
          }
        }
      }

      // Garde-fou anti-import incomplet : garantit que 100 % des élèves d'un Excel/CSV sont bien traités (jamais seulement 2 sur 10)
      if (safeActions.length > 0) {
        safeActions = ensureCompleteSpreadsheetImportActions(
          safeActions,
          rawText,
          allConvFiles,
          liveContext
        );
      }

      if (controller.signal.aborted) {
        activeControllersByConvRef.current.delete(targetConversationId);
        setConvRunningLabel(targetConversationId, null);
        setConvStreaming(targetConversationId, false);
        return;
      }

      // Exécution immédiate des actions demandées sur le tableau cible + VÉRIFICATION RÉELLE interface + base cloud D1 !
      // Sécurité anti-croisement : n'applique les actions QUE si le tableau ouvert correspond toujours au même contexte matière/classe.
      let appliedSummaries: string[] = [];
      let verificationReport: TeacherDelmasExecutionReport | null = null;
      const activeBridge = sheetBridgeRef.current;
      const currentLiveCtx = activeBridge ? activeBridge.getContext() : null;
      const sheetStillMatches =
        Boolean(activeBridge) &&
        (!targetSheetKey || getSheetContextKey(currentLiveCtx) === targetSheetKey);

      if (safeActions.length > 0 && activeBridge && sheetStillMatches) {
        setConvRunningLabel(targetConversationId, 'Vérification du tableau et de la base...');
        const verified = await executeDelmasActionsWithVerification(
          activeBridge,
          safeActions,
          workspaceSnapshot,
          targetLanguage
        );
        verificationReport = verified.report;
        appliedSummaries = verified.displaySummaries;
      }

      if (controller.signal.aborted) {
        activeControllersByConvRef.current.delete(targetConversationId);
        setConvRunningLabel(targetConversationId, null);
        setConvStreaming(targetConversationId, false);
        return;
      }

      // Garde-fou d'honnêteté absolue appuyé sur la vérification réelle (interface + base D1) :
      // Ne JAMAIS afficher un faux "C'est fait !" si aucune modification réelle n'a été vérifiée !
      const verifiedActionCount = verificationReport?.changed ? appliedSummaries.length : 0;
      let fullResponseText = polishTeacherDelmasReply(
        parsed.chatResponse || 'Je suis à votre écoute.',
        verifiedActionCount,
        appliedSummaries
      );
      const l = (targetLanguage || 'fr').toLowerCase();
      if (safeActions.length > 0 && sheetStillMatches && verificationReport && !verificationReport.changed) {
        fullResponseText = l.startsWith('en')
          ? 'Verification check: no value actually changed in the table (the requested entries may already match or were not found).'
          : "Vérification effectuée : aucune donnée n'a réellement changé dans le tableau (les valeurs demandées étaient peut-être déjà en place ou introuvables).";
      } else if (
        verifiedActionCount === 0 &&
        (looksLikeUnfulfilledActionClaim(parsed.chatResponse) ||
          looksLikeFalseNoAccessHallucination(parsed.chatResponse))
      ) {
        fullResponseText = !sheetStillMatches && safeActions.length > 0
          ? l.startsWith('en')
            ? 'The response finished after you navigated away from the original sheet, so no change was applied to another sheet.'
            : "La réponse s'est terminée après votre changement de matière ; aucune modification n'a été appliquée sur un autre tableau."
          : l.startsWith('en')
          ? 'Verification check: no change has been applied to the table yet. Tell me naturally what you want updated in this table and I will apply and verify it right away.'
          : "Vérification effectuée : aucune modification n'a encore été appliquée sur le tableau. Indiquez-moi simplement ce que vous souhaitez changer dans ce tableau et je l'exécute puis je vérifie le résultat.";
      } else if (verificationReport?.changed) {
        if (verificationReport.dbStatus === 'error') {
          fullResponseText += l.startsWith('en')
            ? ` (Table updated on screen, but cloud database save failed: ${verificationReport.dbError || 'please retry'}.)`
            : ` (Tableau mis à jour à l'écran, mais la sauvegarde en base cloud a échoué : ${verificationReport.dbError || 'veuillez réessayer'}.)`;
        } else if (verificationReport.dbStatus === 'offline') {
          fullResponseText += l.startsWith('en')
            ? ' (Table updated on screen; cloud database will sync automatically when back online.)'
            : " (Tableau mis à jour à l'écran ; la sauvegarde cloud se fera dès le retour d'Internet.)";
        }
      }

      const actionsPayload = safeActions.map((a, idx) => ({
        ...a,
        summary: verificationReport?.summaries[idx] || appliedSummaries[idx] || undefined,
      }));

      // Calcul exact de la consommation en tokens / crédits IA renvoyée par D1 (identique au Menu Création)
      const estimatedTokens = Math.max(
        55,
        Math.ceil(((promptText || '').length + (fullResponseText || '').length) / 3.8)
      );
      const respTokens =
        typeof aiRes.tokens === 'number' && aiRes.tokens > 0
          ? aiRes.tokens
          : typeof aiRes.usage?.totalTokens === 'number' && aiRes.usage.totalTokens > 0
          ? aiRes.usage.totalTokens
          : estimatedTokens;
      const respCredits =
        typeof aiRes.credits_deducted === 'number' && aiRes.credits_deducted > 0
          ? aiRes.credits_deducted
          : typeof aiRes.credits === 'number' &&
            aiRes.credits > 0 &&
            aiRes.credits < respTokens &&
            aiRes.credits < 30
          ? aiRes.credits
          : convertTokensToCredits(respTokens, tokensPerCredit);

      pendingStreamsByConvRef.current.set(targetConversationId, {
        conversationId: targetConversationId,
        autoTitle,
        language: targetLanguage,
        userMsgId,
        aiMsgId,
        promptText,
        attachmentMetaList,
        userCreatedAt: now,
        appliedSummaries,
        actionsPayload,
        tokens: respTokens,
        credits: respCredits,
        liveContext,
        currentText: '',
        fullText: fullResponseText,
        saved: false,
      });

      activeControllersByConvRef.current.delete(targetConversationId);
      setConvRunningLabel(targetConversationId, null);

      const finalizeLiveMessage = (finalText: string) => {
        stopConvTypingTimer(targetConversationId);
        setConvStreaming(targetConversationId, false);
        const completedMsg: UiChatMessage = {
          id: aiMsgId,
          sender: 'ai',
          content: finalText,
          actions: actionsPayload,
          appliedSummaries,
          tokens: respTokens,
          credits: respCredits,
          credits_deducted: respCredits,
          isStreaming: false,
          truncated: Boolean(aiRes?.truncated),
          createdAt: Date.now(),
        };
        const baseLive = liveMessagesByConvRef.current.get(targetConversationId) || messagesWithUser;
        const mergedLive = baseLive.some((m) => m.id === aiMsgId)
          ? baseLive.map((m) => (m.id === aiMsgId ? completedMsg : m))
          : [...baseLive, completedMsg];
        liveMessagesByConvRef.current.set(targetConversationId, mergedLive);
        const uid = resolveActiveUserId() || null;
        cacheDelmasConvDetails(uid, targetConversationId, mergedLive, allConvFiles);

        if (isMountedRef.current) {
          if (currentConversationIdRef.current === targetConversationId) {
            setMessages((prev) => {
              const exists = prev.some((m) => m.id === aiMsgId);
              if (!exists) return [...prev, completedMsg];
              return prev.map((m) => (m.id === aiMsgId ? completedMsg : m));
            });
          } else {
            setUnreadCompletedConvIds((prev) => {
              const next = new Set(prev);
              next.add(targetConversationId);
              return next;
            });
          }
        }
        persistStreamedExchangeToD1(targetConversationId, finalText);
      };

      // Si l'utilisateur consulte une AUTRE conversation ou si l'onglet est en arrière-plan : finalisation instantanée en arrière-plan + sauvegarde D1 !
      if (
        !isMountedRef.current ||
        currentConversationIdRef.current !== targetConversationId ||
        (typeof document !== 'undefined' && document.hidden)
      ) {
        finalizeLiveMessage(fullResponseText);
        return;
      }

      // Insertion immédiate de la bulle vide en mode écriture en direct (pour la conversation active)
      setConvStreaming(targetConversationId, true);
      setMessages((prev) => [
        ...prev,
        {
          id: aiMsgId,
          sender: 'ai',
          content: '',
          actions: actionsPayload,
          appliedSummaries,
          tokens: respTokens,
          credits: respCredits,
          credits_deducted: respCredits,
          isStreaming: true,
          createdAt: Date.now(),
        },
      ]);

      // Découpage en graphèmes/points de code Unicode pour ne jamais couper un emoji en deux
      const chars = Array.from(fullResponseText);
      const totalChars = chars.length;
      const tickMs = 16;
      const charsPerTick =
        totalChars <= 220
          ? 2
          : Math.max(
              3,
              Math.ceil(
                totalChars /
                  Math.max(1, Math.floor(Math.min(4000, Math.max(1500, totalChars * 4.5)) / tickMs))
              )
            );
      let cursor = 0;

      const intervalId = setInterval(() => {
        if (!isMountedRef.current || currentConversationIdRef.current !== targetConversationId) {
          finalizeLiveMessage(fullResponseText);
          return;
        }
        cursor += charsPerTick;
        if (cursor >= totalChars) {
          const meta = pendingStreamsByConvRef.current.get(targetConversationId);
          if (meta) meta.currentText = fullResponseText;
          finalizeLiveMessage(fullResponseText);
        } else {
          const partial = chars.slice(0, cursor).join('');
          const meta = pendingStreamsByConvRef.current.get(targetConversationId);
          if (meta) meta.currentText = partial;
          setMessages((prev) =>
            prev.map((m) => (m.id === aiMsgId ? { ...m, content: partial } : m))
          );
        }
      }, tickMs);
      typingTimersByConvRef.current.set(targetConversationId, intervalId);
    } catch (err: any) {
      activeControllersByConvRef.current.delete(targetConversationId);
      setConvRunningLabel(targetConversationId, null);
      setConvStreaming(targetConversationId, false);
      if (err?.name === 'AbortError') return;

      // Rejet serveur strict Mode Puissant (crédit acheté requis) : annule l'envoi du message et ouvre la carte modale carrée
      const isPaidOnlyRequired = Boolean(
        err?.isPurchasedCreditsRequired || err?.code === 'PURCHASED_CREDITS_REQUIRED'
      );
      if (isPaidOnlyRequired) {
        const rolledBack = (liveMessagesByConvRef.current.get(targetConversationId) || messagesWithUser).filter(
          (m) => m.id !== userMsgId && m.id !== aiMsgId
        );
        liveMessagesByConvRef.current.set(targetConversationId, rolledBack);
        if (isMountedRef.current) {
          if (currentConversationIdRef.current === targetConversationId) {
            setMessages(rolledBack);
            setInputValue(rawText);
            if (currentAttachments.length > 0) {
              setPendingAttachments(currentAttachments);
            }
          }
          const paidRem = Math.max(0, Number(err?.purchased_remaining ?? 0));
          purchasedCreditsRef.current = paidRem;
          setPurchasedCredits(paidRem);
          if (typeof err?.gift_remaining === 'number') {
            setGiftCredits(Math.max(0, Number(err.gift_remaining)));
          }
          setShowPaidCreditsModal(true);
        }
        return;
      }

      const isInsufficient = Boolean(
        err?.isInsufficientCredits ||
          err?.code === 'INSUFFICIENT_CREDITS' ||
          err?.status === 402
      );
      if (isInsufficient && isMountedRef.current) {
        setIsCreditInsufficient(true);
      }
      const errMessage: UiChatMessage = {
        id: aiMsgId,
        sender: 'ai',
        content: isInsufficient
          ? err?.message ||
            'Votre solde de crédits IA est épuisé (0 crédit restant). Veuillez recharger vos crédits depuis le menu « Mes Crédits IA » pour continuer.'
          : err?.message ||
            "Une erreur est survenue lors de la communication avec l'Assistant Delmas. Veuillez vérifier votre connexion et réessayer.",
        isError: true,
        isStreaming: false,
        createdAt: Date.now(),
      };
      const baseLive = liveMessagesByConvRef.current.get(targetConversationId) || messagesWithUser;
      liveMessagesByConvRef.current.set(targetConversationId, [...baseLive, errMessage]);
      if (isMountedRef.current && currentConversationIdRef.current === targetConversationId) {
        setMessages((prev) => [...prev, errMessage]);
      }
    }
  };

  // Redimensionnement horizontal fluide du panneau latéral droit sur ordinateur
  const handleStartResize = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsResizing(true);
    const startX = e.clientX;
    const startWidth = drawerWidth;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const deltaX = startX - moveEvent.clientX;
      const nextWidth = Math.min(740, Math.max(360, startWidth + deltaX));
      setDrawerWidth(nextWidth);
    };

    const handleMouseUp = () => {
      setIsResizing(false);
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  const filteredConversations = conversations.filter(
    (c) =>
      !historySearch.trim() ||
      c.title.toLowerCase().includes(historySearch.toLowerCase())
  );

  // Détection mobile (< 640px) + gestion clavier virtuel (identique au menu Création)
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  );
  const [keyboardOffset, setKeyboardOffset] = useState<number>(0);
  const [isKeyboardOpen, setIsKeyboardOpen] = useState<boolean>(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleResize = () => {
      setIsMobileViewport(window.innerWidth < 640);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') {
      setKeyboardOffset(0);
      setIsKeyboardOpen(false);
      return;
    }

    const handleScrollLock = () => {
      if (window.scrollY !== 0) window.scrollTo(0, 0);
      if (document.body.scrollTop !== 0) document.body.scrollTop = 0;
      if (document.documentElement.scrollTop !== 0) document.documentElement.scrollTop = 0;
    };

    const readKeyboardHeight = (): number => {
      let vkH = 0;
      if ('virtualKeyboard' in navigator) {
        try {
          vkH = Math.round((navigator as any).virtualKeyboard?.boundingRect?.height || 0);
        } catch {}
      }
      let vvDiff = 0;
      if (window.visualViewport) {
        const layoutH = window.innerHeight;
        const visualH = window.visualViewport.height;
        const offsetTop = window.visualViewport.offsetTop || 0;
        vvDiff = Math.max(0, Math.round(layoutH - visualH - offsetTop));
      }
      return Math.max(vkH, vvDiff);
    };

    const updateKeyboardMetrics = () => {
      const h = readKeyboardHeight();
      if (h > 60) {
        setKeyboardOffset(h);
        setIsKeyboardOpen(true);
      } else {
        setKeyboardOffset(0);
        setIsKeyboardOpen(false);
      }
      handleScrollLock();
    };

    const onVirtualKeyboardGeometry = (e: any) => {
      const h = Math.round(e?.target?.boundingRect?.height || readKeyboardHeight());
      if (h > 60) {
        setKeyboardOffset(h);
        setIsKeyboardOpen(true);
      } else {
        setKeyboardOffset(0);
        setIsKeyboardOpen(false);
      }
      handleScrollLock();
    };

    if ('virtualKeyboard' in navigator) {
      try {
        (navigator as any).virtualKeyboard.overlaysContent = true;
        (navigator as any).virtualKeyboard.addEventListener('geometrychange', onVirtualKeyboardGeometry);
      } catch {}
    }

    updateKeyboardMetrics();
    window.addEventListener('scroll', handleScrollLock, { passive: true });
    window.visualViewport?.addEventListener('resize', updateKeyboardMetrics);
    window.visualViewport?.addEventListener('scroll', updateKeyboardMetrics);

    return () => {
      window.removeEventListener('scroll', handleScrollLock);
      window.visualViewport?.removeEventListener('resize', updateKeyboardMetrics);
      window.visualViewport?.removeEventListener('scroll', updateKeyboardMetrics);
      if ('virtualKeyboard' in navigator) {
        try {
          (navigator as any).virtualKeyboard.removeEventListener('geometrychange', onVirtualKeyboardGeometry);
        } catch {}
      }
    };
  }, [isOpen]);

  const drawerMarkup = (
    <>
      <style>{`
        @keyframes rainbowBorderSpin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        @keyframes delmasShimmerWave {
          0% { transform: translateX(-100%); }
          100% { transform: translateX(200%); }
        }
        .delmas-shimmer-wave {
          position: relative;
          overflow: hidden;
        }
        .delmas-shimmer-wave::after {
          content: '';
          position: absolute;
          inset: 0;
          background: linear-gradient(
            90deg,
            transparent 0%,
            rgba(255, 255, 255, 0.08) 45%,
            rgba(251, 146, 60, 0.14) 55%,
            transparent 100%
          );
          animation: delmasShimmerWave 1.35s ease-in-out infinite;
        }
      `}</style>

      {/* Input fichier caché pour le bouton + d'importation (Images, PDF, Excel, Word, Audio, Texte — max 4/envoi, 10 Mo img/audio, 15 Mo doc) */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".jpg,.jpeg,.png,.webp,.gif,.bmp,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.md,.ppt,.pptx,.odt,.ods,.rtf,.mp3,.wav,.ogg,.m4a,.aac,.flac,.opus,.mp4,.webm,.mov,.m4v"
        onChange={handleFileInputChange}
        className="hidden"
      />

      {/* Fond discret sur mobile uniquement pour fermer au toucher extérieur */}
      <div
        onClick={onClose}
        className={`sm:hidden fixed inset-0 z-[100010] bg-black/45 backdrop-blur-[1px] transition-opacity duration-300 ${
          isOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
      />

      {/* MENU LATÉRAL DROIT COULISSANT FLUIDE (portail plein écran au-dessus de la barre basse sur mobile) */}
      <aside
        onClick={(e) => e.stopPropagation()}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          const droppedFiles = e.dataTransfer?.files
            ? Array.from(e.dataTransfer.files)
            : [];
          if (droppedFiles.length > 0) {
            processImportedFiles(droppedFiles);
          }
        }}
        style={{
          width: !isMobileViewport ? `${drawerWidth}px` : undefined,
        }}
        className={`fixed inset-0 h-[100dvh] sm:absolute sm:inset-auto sm:top-0 sm:right-0 sm:bottom-0 sm:h-full z-[100015] w-full sm:max-w-[92vw] flex flex-col bg-[#1e2024] text-white font-nunito overflow-hidden border-l border-zinc-700/80 shadow-[-14px_0_38px_rgba(0,0,0,0.55)] select-none transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isOpen ? 'translate-x-0 pointer-events-auto' : 'translate-x-full pointer-events-none'
        }`}
        aria-hidden={!isOpen}
      >
        {/* Poignée latérale gauche sur ordinateur pour élargir/réduire le menu latéral droit */}
        <div
          onMouseDown={handleStartResize}
          className={`hidden sm:block absolute left-0 top-0 bottom-0 w-1.5 z-50 cursor-col-resize transition-colors ${
            isResizing ? 'bg-orange-500/60' : 'hover:bg-orange-500/40'
          }`}
          title="Glisser pour ajuster la largeur du panneau Assistant Delmas"
        />

        {/* =================================================================== */}
        {/* 1. EN-TÊTE SUPÉRIEUR (Historique | + | FR FR | Fermer — SANS MODÈLE) */}
        {/* =================================================================== */}
        <div className="flex items-center justify-between px-2 sm:px-3.5 py-2 bg-[#23252a] border-b border-zinc-700/60 shrink-0 relative z-30 shadow-sm w-full max-w-full flex-nowrap gap-1 sm:gap-1.5">
          {/* Groupe Gauche : Historique, + Nouvelle discussion, Dossier fichiers */}
          <div className="flex items-center gap-1 sm:gap-1.5 min-w-0 flex-nowrap shrink">
            {/* Bouton Historique (avec indicateur discret des tâches en cours/terminées dans d'autres discussions) */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setIsHistoryDrawerOpen(true);
              }}
              className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 hover:text-white text-[11px] sm:text-xs font-bold transition-all cursor-pointer border border-zinc-700 active:scale-95 shrink-0 touch-manipulation"
              title="Historique des discussions"
            >
              <Clock className="w-3.5 h-3.5 text-orange-400 shrink-0" />
              <span className="hidden sm:inline">Historique</span>
              {otherRunningCount > 0 ? (
                <span
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-orange-500/20 border border-orange-500/45 text-[9.5px] font-extrabold text-orange-300"
                  title={`${otherRunningCount} tâche(s) en cours dans une autre discussion`}
                >
                  <Loader2 className="w-2.5 h-2.5 animate-spin" />
                  {otherRunningCount}
                </span>
              ) : unreadCompletedConvIds.size > 0 ? (
                <span
                  className="w-2 h-2 rounded-full bg-emerald-400 shrink-0"
                  title="Une tâche en arrière-plan est terminée"
                />
              ) : null}
            </button>

            {/* Bouton + (Nouvelle discussion) */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleStartNewConversation();
              }}
              className="p-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 hover:text-white transition-all cursor-pointer border border-zinc-700 active:scale-95 shrink-0 flex items-center justify-center touch-manipulation"
              title="Nouvelle discussion"
            >
              <Plus className="w-4 h-4 text-orange-400" />
            </button>

            {/* Bouton Dossier des fichiers liés à cette conversation */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setIsFilesFolderOpen((prev) => !prev);
              }}
              className={`flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] sm:text-xs font-bold transition-all cursor-pointer border active:scale-95 shrink-0 touch-manipulation ${
                isFilesFolderOpen || conversationFiles.length > 0
                  ? 'bg-orange-500/15 border-orange-500/40 text-orange-300 hover:bg-orange-500/25'
                  : 'bg-zinc-800 hover:bg-zinc-700 border-zinc-700 text-zinc-300 hover:text-white'
              }`}
              title="Dossier des fichiers et images liés à cette conversation"
            >
              <FolderOpen className="w-3.5 h-3.5 text-orange-400 shrink-0" />
              <span className="hidden xs:inline">Dossier</span>
              <span className="px-1.5 py-0.2 rounded-full bg-zinc-900/80 text-[10px] font-extrabold text-orange-400">
                {conversationFiles.length}
              </span>
            </button>

            {/* Sélecteur unifié multi-modèles & niveaux de puissance (derrière le bouton Dossier, piloté par Applications IA -> moyennes) */}
            <div className="relative shrink min-w-0">
              <AiModelPowerSelector
                models={moyennesAppModels}
                selectedModelId={activeMoyennesModel?.model_id || selectedMoyennesModelId}
                powerLevel={moyennesPowerLevel}
                hasPurchasedCredits={(purchasedCredits ?? 0) > 0}
                disabled={isGenerating}
                direction="down"
                align="left"
                theme="dark"
                compact
                fallbackLabel={activeMoyennesModel?.nickname || activeMoyennesModel?.name || 'Assistant Delmas'}
                onSelectModel={(model, nextPower) => {
                  const chosenId = model.model_id || model.id;
                  const starredId = getStarredDefaultModel(moyennesAppModels)?.model_id || null;
                  setSelectedMoyennesModelId(chosenId);
                  setMoyennesPowerLevel(nextPower);
                  saveAppAiSelection('moyennes', chosenId, nextPower, starredId);
                  setPowerModeNotice(null);
                }}
                onSelectPowerLevel={(level) => {
                  const starredId = getStarredDefaultModel(moyennesAppModels)?.model_id || null;
                  setMoyennesPowerLevel(level);
                  saveAppAiSelection('moyennes', activeMoyennesModel?.model_id || selectedMoyennesModelId, level, starredId);
                }}
                onRequirePaidCredits={() => {
                  setShowPaidCreditsModal(true);
                }}
              />
            </div>
          </div>

          {/* Groupe Droite : Sélecteur Langue (🌐 FR ⌄) + Bouton [🤖 Fermer] */}
          <div className="flex items-center gap-1 sm:gap-2 shrink-0 flex-nowrap">
            {/* Sélecteur de langue qui force l'IA à travailler dans la langue choisie */}
            <div className="relative" ref={mainLangMenuRef}>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsMainLangMenuOpen((prev) => !prev);
                }}
                className="flex items-center gap-1 px-1.5 sm:px-2.5 py-1 rounded-lg bg-[#282a2f] hover:bg-[#32353b] border border-zinc-700/80 text-zinc-200 text-[10.5px] sm:text-xs font-bold transition-all cursor-pointer shadow-xs active:scale-95 touch-manipulation"
                title={`Langue imposée à l'IA : ${currentChatLangObj.name}`}
              >
                <Globe className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-orange-400 shrink-0 hidden sm:inline" />
                <span className="text-xs">{currentChatLangObj.flag}</span>
                <span className="hidden sm:inline text-[11px] font-semibold">
                  {currentChatLangObj.code.toUpperCase()}
                </span>
                <ChevronDown className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-zinc-400 shrink-0" />
              </button>

              {isMainLangMenuOpen && (
                <div className="absolute right-0 top-full mt-1.5 w-52 max-w-[calc(100vw-32px)] bg-[#181a20] border border-zinc-700 rounded-xl shadow-2xl py-1.5 z-50 animate-fadeIn backdrop-blur-md">
                  <div className="px-3 py-1.5 border-b border-zinc-800/80 text-[10px] font-black text-zinc-400 uppercase tracking-wider flex items-center justify-between">
                    <span>Langue de l&apos;IA</span>
                    <span className="text-[9px] text-orange-400 font-semibold">
                      {currentChatLangObj.name}
                    </span>
                  </div>
                  <div className="max-h-60 overflow-y-auto py-1 custom-scrollbar">
                    {SUPPORTED_DELMAS_LANGUAGES.map((lang) => {
                      const isSelected = chatLanguage === lang.code;
                      return (
                        <button
                          key={lang.code}
                          type="button"
                          onClick={() => {
                            handleSelectLanguage(lang.code);
                            setIsMainLangMenuOpen(false);
                          }}
                          className={`w-full flex items-center justify-between px-3 py-1.5 text-xs text-left cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-orange-500/15 text-orange-400 font-bold'
                              : 'text-zinc-300 hover:bg-zinc-800/80 hover:text-white'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <span className="text-sm">{lang.flag}</span>
                            <span>{lang.name}</span>
                            <span className="text-[10px] text-zinc-500">
                              ({lang.nativeName})
                            </span>
                          </div>
                          {isSelected && (
                            <Check className="w-3.5 h-3.5 text-orange-400 shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Bouton Fermer avec mini robot bleu + texte "Fermer" */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onClose();
              }}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-orange-500/20 border border-orange-500/50 text-orange-400 text-[11px] font-extrabold cursor-pointer hover:bg-orange-500/30 transition-colors shrink-0 touch-manipulation active:scale-95"
              title="Fermer Assistant Delmas"
            >
              <DelmasRobot size={15} variant="blue" />
              <span className="inline text-[11px] font-extrabold text-orange-400 leading-none">
                Fermer
              </span>
            </button>
          </div>
        </div>

        {/* =================================================================== */}
        {/* 1B. BANDEAU D'EMPLACEMENT ACTIF (CLASSE & MATIÈRE ACTUELLEMENT OUVERTES) */}
        {/* =================================================================== */}
        {activeLocationBadge && (
          <div className="px-3 py-1.5 bg-[#191b20] border-b border-zinc-800/80 flex items-center justify-between gap-2 text-[11px] text-zinc-300 shrink-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <MapPin className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              <span className="text-zinc-400 font-medium shrink-0">Tableau actif :</span>
              <span className="font-bold text-sky-300 truncate" title={activeLocationBadge}>
                {activeLocationBadge}
              </span>
            </div>
            <span className="text-[9.5px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-bold shrink-0">
              Connecté
            </span>
          </div>
        )}

        {/* =================================================================== */}
        {/* 1C. DOSSIER DES FICHIERS LIÉS À CETTE CONVERSATION                  */}
        {/* =================================================================== */}
        {isFilesFolderOpen && (
          <div className="bg-[#181a20] border-b border-zinc-700/70 px-3.5 py-2.5 shrink-0 max-h-52 overflow-y-auto animate-fadeIn">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-orange-300">
                <FolderOpen className="w-3.5 h-3.5 text-orange-400" />
                <span>
                  Dossier de la conversation ({conversationFiles.length} /{' '}
                  {DELMAS_UPLOAD_LIMITS.MAX_FILES_PER_CONVERSATION})
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={
                    conversationFiles.length >=
                    DELMAS_UPLOAD_LIMITS.MAX_FILES_PER_CONVERSATION
                  }
                  onClick={() => fileInputRef.current?.click()}
                  className="px-2 py-0.5 rounded-lg bg-orange-500/20 hover:bg-orange-500/30 disabled:opacity-40 disabled:cursor-not-allowed border border-orange-500/40 text-orange-300 text-[10.5px] font-bold flex items-center gap-1 cursor-pointer"
                  title={
                    conversationFiles.length >=
                    DELMAS_UPLOAD_LIMITS.MAX_FILES_PER_CONVERSATION
                      ? `Maximum ${DELMAS_UPLOAD_LIMITS.MAX_FILES_PER_CONVERSATION} fichiers atteint`
                      : 'Ajouter un fichier (max 4/envoi, 10 Mo img/audio, 15 Mo doc)'
                  }
                >
                  <Plus className="w-3 h-3" />
                  <span>Ajouter</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsFilesFolderOpen(false)}
                  className="p-0.5 rounded text-zinc-400 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {conversationFiles.length === 0 ? (
              <div className="text-[11px] text-zinc-500 py-2 text-center">
                Aucun fichier lié à cette discussion. Appuyez sur le bouton <strong>+</strong> en bas pour importer une image, un fichier Excel, PDF, Word ou Audio.
              </div>
            ) : (
              <div className="space-y-1.5">
                {conversationFiles.map((f) => (
                  <div
                    key={f.id}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-[#23252b] border border-zinc-700/70 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      {f.previewDataUrl || (f.fileType === 'image' && f.url) ? (
                        <img
                          src={f.previewDataUrl || f.url}
                          alt={f.fileName}
                          className="w-7 h-7 rounded-md object-cover border border-zinc-600 shrink-0"
                        />
                      ) : f.fileType === 'audio' ? (
                        <Volume2 className="w-4 h-4 text-cyan-400 shrink-0" />
                      ) : (
                        <FileText className="w-4 h-4 text-orange-400 shrink-0" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-zinc-200 truncate text-[11.5px]">
                          {f.fileName}
                        </div>
                        <div className="text-[9.5px] text-zinc-400">
                          {f.fileType.toUpperCase()}{' '}
                          {f.sizeBytes ? `• ${formatFileSizeShort(f.sizeBytes)}` : ''}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {f.url &&
                        (/^https?:\/\//i.test(f.url) ||
                          /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,/i.test(f.url)) && (
                        <a
                          href={f.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-700 transition"
                          title="Ouvrir le fichier"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteConversationFile(f.id)}
                        className="p-1 rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-rose-500/15 transition cursor-pointer"
                        title="Supprimer ce fichier du dossier de la conversation"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* =================================================================== */}
        {/* 2. TIROIR HISTORIQUE COULISSANT INTERNE                             */}
        {/* =================================================================== */}
        {isHistoryDrawerOpen && (
          <div
            className="absolute inset-0 z-50 bg-black/60 backdrop-blur-xs flex animate-fadeIn touch-manipulation"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setIsHistoryDrawerOpen(false);
                setOpenConvMenuId(null);
              }
            }}
          >
            <div
              className="w-full max-w-[315px] sm:max-w-[345px] h-full bg-[#1e2024] border-r border-zinc-800 flex flex-col p-4 shadow-2xl"
              onClick={(e) => {
                e.stopPropagation();
                setOpenConvMenuId(null);
              }}
            >
              <div className="flex flex-col gap-1.5 pb-3 border-b border-zinc-700/60 mb-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {isLoadingConversations ? (
                      <Loader2 className="w-3.5 h-3.5 text-orange-400 animate-spin shrink-0" />
                    ) : (
                      <Clock className="w-3.5 h-3.5 text-orange-400 shrink-0" />
                    )}
                    <h3 className="text-xs sm:text-[13px] font-bold text-white whitespace-nowrap truncate">
                      Discussions récentes
                    </h3>
                  </div>
                  <div
                    className="flex items-center gap-1.5 shrink-0 relative"
                    ref={drawerLangMenuRef}
                  >
                    <button
                      type="button"
                      onClick={() => setIsDrawerLangMenuOpen(!isDrawerLangMenuOpen)}
                      className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700/80 text-zinc-200 text-xs font-bold transition-all cursor-pointer shadow-xs active:scale-95 whitespace-nowrap shrink-0 select-none"
                      title={`Langue de l'IA : ${currentChatLangObj.name}`}
                    >
                      <Globe className="w-3 h-3 text-orange-400 shrink-0" />
                      <span className="inline-flex items-center gap-1 text-xs whitespace-nowrap leading-none shrink-0">
                        <span>{currentChatLangObj.flag}</span>
                        <span className="font-bold tracking-tight">
                          {currentChatLangObj.code.toUpperCase()}
                        </span>
                      </span>
                      <ChevronDown className="w-2.5 h-2.5 text-zinc-400 shrink-0" />
                    </button>

                    {isDrawerLangMenuOpen && (
                      <div className="absolute right-6 top-full mt-1.5 w-52 bg-[#181a20] border border-zinc-700 rounded-xl shadow-2xl py-1.5 z-50 animate-fadeIn backdrop-blur-md">
                        <div className="px-3 py-1.5 border-b border-zinc-800/80 text-[10px] font-black text-zinc-400 uppercase tracking-wider flex items-center justify-between">
                          <span>Langue de l&apos;IA</span>
                          <span className="text-[9px] text-orange-400 font-semibold">
                            {currentChatLangObj.name}
                          </span>
                        </div>
                        <div className="max-h-60 overflow-y-auto py-1 custom-scrollbar">
                          {SUPPORTED_DELMAS_LANGUAGES.map((lang) => {
                            const isSelected = chatLanguage === lang.code;
                            return (
                              <button
                                key={lang.code}
                                type="button"
                                onClick={() => {
                                  handleSelectLanguage(lang.code);
                                  setIsDrawerLangMenuOpen(false);
                                }}
                                className={`w-full flex items-center justify-between px-3 py-1.5 text-xs text-left cursor-pointer transition-colors ${
                                  isSelected
                                    ? 'bg-orange-500/15 text-orange-400 font-bold'
                                    : 'text-zinc-300 hover:bg-zinc-800/80 hover:text-white'
                                }`}
                              >
                                <div className="flex items-center gap-2">
                                  <span className="text-sm">{lang.flag}</span>
                                  <span>{lang.name}</span>
                                  <span className="text-[10px] text-zinc-500">
                                    ({lang.nativeName})
                                  </span>
                                </div>
                                {isSelected && (
                                  <Check className="w-3.5 h-3.5 text-orange-400 shrink-0" />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setIsHistoryDrawerOpen(false);
                        setOpenConvMenuId(null);
                      }}
                      className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {conversations.length > 0 && (
                  <div className="flex items-center gap-1.5 pl-5">
                    <span className="px-2 py-0.5 rounded-full bg-orange-500/20 text-orange-400 text-[10px] font-black border border-orange-500/30">
                      {conversations.length}
                    </span>
                    <span className="text-[11px] font-semibold text-zinc-400">
                      {conversations.length > 1
                        ? 'discussions enregistrées'
                        : 'discussion enregistrée'}
                    </span>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={handleStartNewConversation}
                className="w-full mb-3 flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-gradient-to-r from-orange-500 to-amber-600 text-white font-bold text-xs shadow-md hover:brightness-110 active:scale-98 transition-all cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>+ Nouvelle discussion</span>
              </button>

              <div className="relative mb-3">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400 pointer-events-none" />
                <input
                  type="text"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="Rechercher une discussion..."
                  className="w-full bg-[#282a2f] border border-zinc-700 rounded-xl pl-9 pr-3 py-1.5 text-xs text-white placeholder-zinc-400 outline-none focus:border-orange-500 transition-colors"
                />
              </div>

              <div className="flex-1 overflow-y-auto custom-scrollbar space-y-1.5 pr-1">
                {(isLoadingConversations || !hasLoadedConversationsOnce) &&
                conversations.length === 0 &&
                !historySearch.trim() ? (
                  <div className="space-y-2 py-1" aria-label="Chargement des discussions">
                    <div className="flex items-center justify-center gap-2 py-1.5 text-[11px] font-semibold text-orange-300/90">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-orange-400 shrink-0" />
                      <span>Chargement des discussions…</span>
                    </div>
                    {[0, 1, 2, 3, 4].map((idx) => (
                      <div
                        key={`conv-skel-${idx}`}
                        className="delmas-shimmer-wave p-2.5 rounded-xl bg-[#26282d] border border-zinc-800/90 flex items-center gap-2.5"
                      >
                        <div className="w-4 h-4 rounded-md bg-zinc-700/70 shrink-0" />
                        <div className="flex-1 min-w-0 space-y-1.5">
                          <div
                            className="h-2.5 rounded-full bg-zinc-700/75"
                            style={{ width: `${72 - (idx % 3) * 12}%` }}
                          />
                          <div
                            className="h-2 rounded-full bg-zinc-800"
                            style={{ width: `${42 + (idx % 2) * 14}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : filteredConversations.length === 0 ? (
                  <div className="text-center text-zinc-500 text-xs py-8">
                    Aucune discussion trouvée
                  </div>
                ) : (
                  filteredConversations.map((conv) => {
                    const isActive = conv.id === currentConversationId;
                    const isPinned = Boolean(conv.isPinned);
                    const isMenuOpen = openConvMenuId === conv.id;
                    const isConvRunning = Boolean(runningLabelByConv[conv.id]);
                    const isConvUnreadDone = !isConvRunning && unreadCompletedConvIds.has(conv.id);

                    return (
                      <div
                        key={conv.id}
                        onClick={() => handleLoadConversation(conv)}
                        className={`relative p-2.5 rounded-xl border transition-all cursor-pointer group flex items-center justify-between gap-2 ${
                          isMenuOpen ? 'z-30' : 'z-10'
                        } ${
                          isActive
                            ? 'bg-orange-500/15 border-orange-500/50 text-white shadow-sm'
                            : isPinned
                            ? 'bg-amber-500/10 border-amber-500/35 text-zinc-100 hover:bg-amber-500/15'
                            : 'bg-[#26282d] border-zinc-800 text-zinc-300 hover:bg-[#2c2f35] hover:border-zinc-700'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          {isConvRunning ? (
                            <Loader2 className="w-3.5 h-3.5 text-orange-400 animate-spin shrink-0" />
                          ) : isPinned ? (
                            <Pin className="w-3.5 h-3.5 text-amber-400 fill-amber-400 shrink-0 -rotate-45" />
                          ) : (
                            <MessageSquare
                              className={`w-3.5 h-3.5 shrink-0 ${
                                isActive ? 'text-orange-400' : 'text-zinc-400'
                              }`}
                            />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="text-xs font-bold truncate">{conv.title}</span>
                              {isConvRunning && (
                                <span className="px-1.5 py-0.5 rounded-full bg-orange-500/20 border border-orange-500/40 text-[9px] font-extrabold text-orange-300 shrink-0">
                                  En cours…
                                </span>
                              )}
                              {isConvUnreadDone && (
                                <span className="px-1.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-[9px] font-extrabold text-emerald-300 shrink-0">
                                  Terminé
                                </span>
                              )}
                            </div>
                            {conv.filesCount > 0 && (
                              <div className="text-[10px] text-orange-400/90 flex items-center gap-1 mt-0.5">
                                <FolderOpen className="w-2.5 h-2.5" />
                                <span>
                                  {conv.filesCount} fichier{conv.filesCount > 1 ? 's' : ''} lié
                                  {conv.filesCount > 1 ? 's' : ''}
                                </span>
                              </div>
                            )}
                          </div>
                        </div>

                        <div
                          className="relative shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpenConvMenuId(isMenuOpen ? null : conv.id);
                            }}
                            className={`p-1.5 rounded-lg transition-all cursor-pointer flex items-center justify-center ${
                              isMenuOpen
                                ? 'bg-orange-500/20 text-orange-400 border border-orange-500/40'
                                : 'text-zinc-400 hover:text-white hover:bg-zinc-700/70'
                            }`}
                            title="Options de la discussion"
                          >
                            <Menu className="w-3.5 h-3.5" />
                          </button>

                          {isMenuOpen && (
                            <div className="absolute right-0 top-full mt-1 w-44 bg-[#181a20] border border-zinc-700 rounded-xl shadow-2xl py-1.5 z-50 animate-fadeIn">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setOpenConvMenuId(null);
                                  handleTogglePinConversation(conv);
                                }}
                                className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-zinc-200 hover:bg-amber-500/15 hover:text-amber-300 transition-colors cursor-pointer text-left"
                              >
                                <Pin className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                                <span>{isPinned ? 'Désépingler' : 'Épingler en haut'}</span>
                              </button>
                              <div className="my-1 border-t border-zinc-800/80" />
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setOpenConvMenuId(null);
                                  handleDeleteConversation(conv.id);
                                }}
                                className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-rose-400 hover:bg-rose-500/15 hover:text-rose-300 transition-colors cursor-pointer text-left"
                              >
                                <Trash2 className="w-3.5 h-3.5 shrink-0" />
                                <span>Supprimer</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        )}

        {/* =================================================================== */}
        {/* 3. ZONE CENTRALE : ACCUEIL OU FIL DE DISCUSSION                     */}
        {/* =================================================================== */}
        <div
          ref={messagesScrollRef}
          onScroll={handleMessagesScroll}
          className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-5 flex flex-col select-text"
          style={{
            paddingBottom: keyboardOffset > 0 ? `${keyboardOffset + 24}px` : undefined,
            transition: 'padding-bottom 0.18s ease-out',
          }}
        >
          {isLoadingConversationMessages && messages.length === 0 ? (
            <div className="flex-1 flex flex-col justify-center gap-4 px-2 py-6" aria-label="Chargement de la conversation">
              <div className="flex items-center justify-center gap-2 text-xs font-semibold text-orange-300/90">
                <Loader2 className="w-4 h-4 animate-spin text-orange-400 shrink-0" />
                <span>Chargement de la discussion…</span>
              </div>
              <div className="space-y-3 max-w-md w-full mx-auto">
                <div className="flex justify-end">
                  <div className="delmas-shimmer-wave w-2/3 h-10 rounded-2xl rounded-tr-xs bg-[#2a2b2f] border border-zinc-800" />
                </div>
                <div className="space-y-2">
                  <div className="delmas-shimmer-wave w-4/5 h-3.5 rounded-full bg-zinc-800" />
                  <div className="delmas-shimmer-wave w-full h-3.5 rounded-full bg-zinc-800" />
                  <div className="delmas-shimmer-wave w-3/5 h-3.5 rounded-full bg-zinc-800" />
                </div>
                <div className="flex justify-end">
                  <div className="delmas-shimmer-wave w-1/2 h-9 rounded-2xl rounded-tr-xs bg-[#2a2b2f] border border-zinc-800" />
                </div>
              </div>
            </div>
          ) : messages.length === 0 && !isGenerating ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center max-h-full my-auto pb-8 px-3">
              {/* Logo ADN officiel lumineux */}
              <div className="mb-3.5 relative group">
                <DnaLogo
                  className="w-12 h-12 text-white drop-shadow-[0_0_12px_rgba(255,255,255,0.35)] transition-transform duration-300 group-hover:scale-105"
                  glow={false}
                />
              </div>

              {/* Badge Assistant Delmas (sans aucun nom de modèle visible) */}
              <div className="inline-flex items-center gap-1.5 px-3 py-1 mb-3 rounded-full bg-zinc-800/85 border border-zinc-700/60 shadow-xs">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                <span className="text-[11px] font-semibold text-zinc-300 tracking-wide">
                  Assistant Delmas
                </span>
              </div>

              {/* Titre principal écrit en direct (calme et sans pression) */}
              <h2 className="text-lg sm:text-2xl font-extrabold text-white mb-2.5 tracking-tight leading-snug max-w-md px-2 min-h-[2rem]">
                {displayedWelcomeTitle || welcomeCopy.title}
                {isTypingWelcome && (
                  <span className="inline-block w-[2px] h-[1.05em] bg-orange-400 animate-pulse ml-0.5 align-middle" />
                )}
              </h2>

              {/* Sous-titre discret */}
              <p className="text-xs sm:text-sm font-medium text-white/80 max-w-xs sm:max-w-sm leading-relaxed px-2 text-center">
                {welcomeCopy.subtitle}
              </p>
            </div>
          ) : (
            messages.map((msg) => (
              <div key={msg.id} className="w-full shrink-0">
                {msg.sender === 'user' ? (
                  <div className="flex flex-col items-end w-full gap-1.5">
                    {/* Fichiers / Images joints au message utilisateur */}
                    {msg.attachments && msg.attachments.length > 0 && (
                      <div className="flex flex-wrap justify-end gap-1.5 max-w-[88%]">
                        {msg.attachments.map((att) => (
                          <div
                            key={att.id}
                            className="flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-zinc-800/90 border border-zinc-700 text-xs text-zinc-200"
                          >
                            {att.previewDataUrl ||
                            (att.fileType === 'image' && att.url) ? (
                              <img
                                src={att.previewDataUrl || att.url}
                                alt={att.fileName}
                                className="w-6 h-6 rounded object-cover border border-zinc-600"
                              />
                            ) : (
                              <FileText className="w-3.5 h-3.5 text-orange-400 shrink-0" />
                            )}
                            <span className="truncate max-w-[160px] font-semibold text-[11px]">
                              {att.fileName}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="flex items-center gap-1.5 max-w-[86%] group">
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(msg.content);
                          setCopiedMsgId(msg.id);
                          setTimeout(() => setCopiedMsgId(null), 2000);
                        }}
                        className="opacity-0 group-hover:opacity-100 transition-opacity p-1.5 text-zinc-400 hover:text-white rounded-lg hover:bg-zinc-800 cursor-pointer shrink-0"
                        title="Copier mon message"
                      >
                        {copiedMsgId === msg.id ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <div className="bg-[#2a2b2f] text-zinc-100 px-4 py-2.5 rounded-[22px] rounded-tr-[4px] text-sm break-words shadow-sm">
                        <MathText text={msg.content} />
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col w-full text-zinc-100">
                    <div className="mb-1.5 flex items-center gap-2">
                      <DnaLogo
                        className={`w-5 h-5 drop-shadow-[0_0_2px_rgba(0,0,0,1)] text-orange-500 ${
                          msg.isStreaming ? 'animate-spin' : ''
                        }`}
                        glow={true}
                      />
                      <span className="text-xs font-bold text-orange-400 tracking-wide uppercase">
                        Assistant Delmas
                      </span>
                    </div>

                    {/* Badges de confirmation des actions appliquées en direct sur le tableau */}
                    {msg.appliedSummaries && msg.appliedSummaries.length > 0 && (
                      <div className="mb-2.5 flex flex-col gap-1">
                        {msg.appliedSummaries.map((sum, idx) => (
                          <div
                            key={`${msg.id}-act-${idx}`}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-xs font-bold w-fit"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            <span>{sum}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    <div
                      className={`text-sm sm:text-[15px] leading-relaxed font-normal pl-1 break-words ${
                        msg.isError ? 'text-amber-300' : 'text-zinc-100'
                      }`}
                    >
                      <MathText text={msg.content} />
                      {msg.isStreaming && (
                        <span
                          className="inline-block w-[2px] h-[1.05em] bg-orange-400 animate-pulse ml-0.5 align-middle rounded-full"
                          aria-hidden="true"
                        />
                      )}
                    </div>

                    {!msg.isStreaming && msg.content && !msg.isError && (
                      <div className="flex flex-col mt-2.5 pl-1">
                        {msg.sender === 'ai' &&
                          msg.id === messages[messages.length - 1]?.id &&
                          Boolean(msg.truncated) &&
                          !isGenerating && (
                            <div className="mb-2.5">
                              <button
                                type="button"
                                onClick={() =>
                                  void handleSendMessage(
                                    'Continue exactement là où tu t’es arrêté, sans répéter ce que tu as déjà écrit.'
                                  )
                                }
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/40 text-amber-200 hover:text-white text-xs font-bold transition-colors cursor-pointer"
                              >
                                <span>Continuer la réponse</span>
                                <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                              </button>
                            </div>
                          )}

                        {/* Pastille de consommation en crédits IA (identique au Menu Création) */}
                        {openCreditsMsgIds.has(msg.id) && (
                          <div className="mb-2 px-2.5 py-1 rounded-lg bg-zinc-900/95 border border-amber-500/35 text-amber-300 inline-flex items-center gap-1.5 text-xs animate-fadeIn shadow-xs w-fit">
                            <Zap className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                            <span className="text-[11px] font-medium text-zinc-300">
                              {creditsUiLabels.consumption}
                            </span>
                            <span className="text-xs font-bold text-amber-300">
                              {getMessageCreditsDisplay(msg)}
                            </span>
                          </div>
                        )}

                        <div className="flex items-center gap-1.5 text-zinc-400">
                          <button
                            type="button"
                            onClick={() =>
                              setMessages((prev) =>
                                prev.map((m) =>
                                  m.id === msg.id
                                    ? { ...m, reaction: m.reaction === 'like' ? null : 'like' }
                                    : m
                                )
                              )
                            }
                            className={`p-1.5 rounded-full transition-colors cursor-pointer ${
                              msg.reaction === 'like'
                                ? 'text-emerald-400 bg-emerald-500/20'
                                : 'hover:text-white hover:bg-zinc-800'
                            }`}
                            title="Utile"
                          >
                            <ThumbsUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setMessages((prev) =>
                                prev.map((m) =>
                                  m.id === msg.id
                                    ? {
                                        ...m,
                                        reaction: m.reaction === 'dislike' ? null : 'dislike',
                                      }
                                    : m
                                )
                              )
                            }
                            className={`p-1.5 rounded-full transition-colors cursor-pointer ${
                              msg.reaction === 'dislike'
                                ? 'text-rose-400 bg-rose-500/20'
                                : 'hover:text-white hover:bg-zinc-800'
                            }`}
                            title="À améliorer"
                          >
                            <ThumbsDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(msg.content);
                              setCopiedMsgId(msg.id);
                              setTimeout(() => setCopiedMsgId(null), 2000);
                            }}
                            className="p-1.5 hover:bg-zinc-800 rounded-full transition-colors cursor-pointer hover:text-white flex items-center gap-1"
                            title="Copier la réponse"
                          >
                            {copiedMsgId === msg.id ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-400" />
                                <span className="text-[10px] font-bold text-emerald-400">
                                  Copié
                                </span>
                              </>
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>

                          {/* Bouton Crédits circulaire avec texte 'crédits' en bas (identique au Menu Création) */}
                          <div className="flex flex-col items-center ml-0.5">
                            <button
                              type="button"
                              onClick={() => toggleCreditsVisibility(msg.id)}
                              className={`p-1.5 rounded-full transition-all cursor-pointer flex items-center justify-center ${
                                openCreditsMsgIds.has(msg.id)
                                  ? 'text-amber-400 bg-amber-500/20 hover:bg-amber-500/30 ring-1 ring-amber-500/40'
                                  : 'text-zinc-400 hover:text-amber-300 hover:bg-zinc-800'
                              }`}
                              title="Afficher la consommation en crédits de cette réponse"
                            >
                              <Coins className="w-3.5 h-3.5 text-amber-400" />
                            </button>
                            <span className="text-[8.5px] font-semibold text-zinc-400 -mt-0.5 select-none leading-none">
                              {creditsUiLabels.creditsBtn}
                            </span>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))
          )}

          {isThinking && (
            <div className="flex items-center gap-2.5 bg-[#26282d] px-3.5 py-2.5 rounded-2xl w-fit max-w-[90%] shadow-md animate-fadeIn">
              <DnaLogo
                className="w-5 h-5 animate-spin shrink-0 text-orange-500"
                glow={true}
              />
              <span className="text-xs sm:text-[13px] font-medium text-zinc-200 animate-pulse">
                {thinkingLabel}
              </span>
            </div>
          )}
        </div>

        {/* =================================================================== */}
        {/* 4. ZONE BASSE : CHAMP DE SAISIE + BOUTON + D'IMPORTATION FICHIERS   */}
        {/* =================================================================== */}
        <div
          className={`px-2.5 sm:px-5 pt-1.5 shrink-0 relative z-30 transition-all duration-150 ${
            isKeyboardOpen
              ? 'pb-2'
              : 'pb-[max(0.9rem,env(safe-area-inset-bottom))] sm:pb-6'
          }`}
          style={{
            transform: keyboardOffset > 0 ? `translateY(-${keyboardOffset}px)` : undefined,
            transition: 'transform 0.18s cubic-bezier(0.2, 0, 0, 1), padding-bottom 0.15s ease-out',
          }}
        >
          {/* BANDEAU D'ALERTE PLAFONDS D'ENVOI FICHIERS (taille / nombre / format) */}
          {fileUploadWarning && (
            <div className="mx-1 sm:mx-2 mb-2 px-3 py-2 rounded-xl bg-amber-950/85 border border-amber-500/45 text-amber-200 text-[11px] flex items-start justify-between gap-2 animate-fadeIn">
              <div className="flex items-start gap-2 min-w-0">
                <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                <span className="leading-snug break-words">{fileUploadWarning}</span>
              </div>
              <button
                type="button"
                onClick={() => setFileUploadWarning(null)}
                className="p-0.5 rounded hover:bg-amber-500/20 text-amber-300 hover:text-white cursor-pointer shrink-0"
                title="Fermer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* BANDEAU INFO REPLI MODE PUISSANT (budget/quota temporaire) */}
          {powerModeNotice && (
            <div className="mx-1 sm:mx-2 mb-2 px-3 py-1.5 rounded-xl bg-violet-950/85 border border-violet-500/45 text-violet-200 text-[11px] flex items-center justify-between gap-2 animate-fadeIn">
              <div className="flex items-center gap-1.5 min-w-0">
                <Zap className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span className="leading-snug truncate">{powerModeNotice}</span>
              </div>
              <button
                type="button"
                onClick={() => setPowerModeNotice(null)}
                className="p-0.5 rounded hover:bg-violet-500/20 text-violet-300 hover:text-white cursor-pointer shrink-0"
                title="Fermer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* BANDEAU CRÉDIT IA INSUFFISANT (blocage + accès direct à « Mes Crédits IA ») */}
          {isCreditInsufficient && (
            <div className="mx-1 sm:mx-2 mb-2.5 px-3.5 py-2.5 rounded-2xl bg-[#1e1315]/95 border-2 border-rose-500/50 shadow-[0_4px_20px_rgba(244,63,94,0.25)] flex items-center justify-between gap-2.5 animate-fadeIn z-20">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="p-1.5 rounded-xl bg-rose-500/20 text-rose-400 shrink-0">
                  <Coins className="w-4 h-4 animate-pulse" />
                </div>
                <div className="flex flex-col min-w-0">
                  <span className="text-xs font-bold text-rose-300 truncate">
                    {creditsUiLabels.insufficientTitle}
                  </span>
                  <span className="text-[10px] text-zinc-300 truncate">
                    {creditsUiLabels.insufficientSub}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={handleOpenAiSubscriptions}
                className="shrink-0 px-3 py-1.5 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 text-stone-950 font-black text-xs flex items-center gap-1.5 shadow-md active:scale-95 transition-all cursor-pointer"
                title="Accéder au menu Mes Crédits IA"
              >
                <span>{creditsUiLabels.recharge}</span>
                <ArrowRight className="w-3.5 h-3.5 stroke-[2.5]" />
              </button>
            </div>
          )}

          <div className="relative mx-1 sm:mx-2 rounded-2xl sm:rounded-3xl p-[1.5px] overflow-hidden bg-zinc-700/60 shadow-lg group max-w-full">
            {/* Liseré fin arc-en-ciel rotatif à 360° */}
            <div
              className="absolute -inset-[250%] pointer-events-none"
              style={{
                background:
                  'conic-gradient(from 0deg at 50% 50%, transparent 0deg, transparent 160deg, #ff3b30 200deg, #ff9500 230deg, #ffcc00 260deg, #34c759 290deg, #00c7be 315deg, #007aff 335deg, #af52de 355deg, transparent 360deg)',
                animation: 'rainbowBorderSpin 5s linear infinite',
              }}
            />
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSendMessage();
              }}
              className="relative flex flex-col gap-2 bg-[#282a2f] rounded-[20px] sm:rounded-[22.5px] p-2.5 sm:p-3.5 transition-all w-full h-full max-w-full box-border"
            >
              <textarea
                ref={textareaRef}
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                onFocus={() => {
                  setIsKeyboardOpen(true);
                  window.scrollTo(0, 0);
                  document.body.scrollTop = 0;
                  document.documentElement.scrollTop = 0;
                  setTimeout(() => {
                    window.scrollTo(0, 0);
                    document.body.scrollTop = 0;
                    document.documentElement.scrollTop = 0;
                    let h = 0;
                    if ('virtualKeyboard' in navigator) {
                      try {
                        h = Math.max(h, Math.round((navigator as any).virtualKeyboard?.boundingRect?.height || 0));
                      } catch {}
                    }
                    if (window.visualViewport) {
                      h = Math.max(
                        h,
                        Math.round(window.innerHeight - window.visualViewport.height - (window.visualViewport.offsetTop || 0))
                      );
                    }
                    if (h > 60) {
                      setKeyboardOffset(h);
                      setIsKeyboardOpen(true);
                    }
                    if (messagesScrollRef.current) {
                      messagesScrollRef.current.scrollTop = messagesScrollRef.current.scrollHeight;
                    }
                  }, 120);
                }}
                onBlur={() => {
                  window.scrollTo(0, 0);
                  setTimeout(() => {
                    const activeEl = document.activeElement;
                    if (activeEl !== textareaRef.current) {
                      let h = 0;
                      if ('virtualKeyboard' in navigator) {
                        try {
                          h = Math.max(h, Math.round((navigator as any).virtualKeyboard?.boundingRect?.height || 0));
                        } catch {}
                      }
                      if (window.visualViewport) {
                        h = Math.max(
                          h,
                          Math.round(window.innerHeight - window.visualViewport.height - (window.visualViewport.offsetTop || 0))
                        );
                      }
                      if (h <= 60) {
                        setKeyboardOffset(0);
                        setIsKeyboardOpen(false);
                      }
                    }
                  }, 120);
                }}
                onPaste={handlePasteInTextarea}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSendMessage();
                  }
                }}
                placeholder={welcomeCopy.placeholder}
                rows={2}
                className="w-full bg-transparent text-white placeholder-zinc-400 text-xs sm:text-sm outline-none resize-none overflow-y-auto select-text"
              />

              <div className="flex items-center justify-between pt-0.5 gap-2">
                {/* Gauche : Bouton + d'importation de fichiers/images + Pastilles des fichiers sélectionnés */}
                <div className="flex items-center gap-1.5 overflow-x-auto flex-1 custom-scrollbar pb-0.5">
                  {/* Bouton + pour importer images, photos de notes, Excel, PDF, Word, Audio */}
                  <button
                    type="button"
                    disabled={
                      isImportingFiles ||
                      pendingAttachments.length >= DELMAS_UPLOAD_LIMITS.MAX_FILES_PER_SEND ||
                      conversationFiles.length >= DELMAS_UPLOAD_LIMITS.MAX_FILES_PER_CONVERSATION
                    }
                    onClick={() => fileInputRef.current?.click()}
                    className="flex items-center justify-center w-7 h-7 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 disabled:cursor-not-allowed border border-zinc-600/80 text-orange-400 hover:text-orange-300 transition-all cursor-pointer active:scale-95 shrink-0"
                    title="Importer des fichiers (max 4/envoi • 10 Mo image/audio • 15 Mo PDF/Word/Excel • 25 Mo/envoi • 20/discussion)"
                  >
                    {isImportingFiles ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-orange-400" />
                    ) : (
                      <Plus className="w-4 h-4 stroke-[2.6]" />
                    )}
                  </button>

                  {pendingAttachments.length === 0 ? (
                    <div
                      onClick={() => {
                        if (conversationFiles.length >= DELMAS_UPLOAD_LIMITS.MAX_FILES_PER_CONVERSATION) {
                          setFileUploadWarning(
                            `Dossier plein : maximum ${DELMAS_UPLOAD_LIMITS.MAX_FILES_PER_CONVERSATION} fichiers par discussion (supprimez d'anciens fichiers ou ouvrez une nouvelle discussion).`
                          );
                          return;
                        }
                        fileInputRef.current?.click();
                      }}
                      className="flex items-center gap-1.5 px-2.5 py-1 bg-zinc-800/60 hover:bg-zinc-800 border border-zinc-700/60 rounded-lg text-zinc-400 hover:text-zinc-200 text-[10px] sm:text-[11px] font-medium shrink-0 select-none cursor-pointer transition"
                      title="Cliquer pour importer un fichier ou une image (max 4/envoi • 10 Mo image/audio • 15 Mo doc • 25 Mo/envoi • 20/discussion)"
                    >
                      <FileText className="w-3 h-3 text-zinc-500 shrink-0" />
                      <span>
                        {isImportingFiles
                          ? 'Lecture du fichier...'
                          : conversationFiles.length >= DELMAS_UPLOAD_LIMITS.MAX_FILES_PER_CONVERSATION
                          ? `Dossier plein (${DELMAS_UPLOAD_LIMITS.MAX_FILES_PER_CONVERSATION}/${DELMAS_UPLOAD_LIMITS.MAX_FILES_PER_CONVERSATION})`
                          : 'Aucun fichier sélectionné'}
                      </span>
                    </div>
                  ) : (
                    pendingAttachments.map((att) => (
                      <div
                        key={att.id}
                        className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-blue-500/15 border border-blue-500/40 text-blue-200 text-[10.5px] font-bold shrink-0 max-w-[180px]"
                      >
                        {att.previewDataUrl ? (
                          <img
                            src={att.previewDataUrl}
                            alt={att.fileName}
                            className="w-4 h-4 rounded object-cover shrink-0"
                          />
                        ) : att.fileType === 'image' ? (
                          <ImageIcon className="w-3 h-3 text-blue-400 shrink-0" />
                        ) : (
                          <FileText className="w-3 h-3 text-blue-400 shrink-0" />
                        )}
                        <span className="truncate">{att.fileName}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setPendingAttachments((prev) =>
                              prev.filter((p) => p.id !== att.id)
                            )
                          }
                          className="p-0.5 rounded-full hover:bg-blue-500/30 text-blue-300 hover:text-white cursor-pointer shrink-0"
                          title="Retirer de l'envoi"
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>

                {/* Droite : Bouton Envoyer ou Arrêter (sélecteur IA déplacé dans l'en-tête) */}
                <div className="flex items-center gap-1.5 shrink-0 self-end">
                  {isGenerating ? (
                    <button
                      type="button"
                      onClick={handleStopGeneration}
                      className="px-3 py-1.5 font-bold rounded-full flex items-center gap-1.5 transition-all shadow-md active:scale-95 cursor-pointer bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/40 text-xs shrink-0"
                      title="Arrêter la réponse en cours"
                    >
                      <Square className="w-3 h-3 fill-current text-rose-400" />
                      <span>Arrêter</span>
                    </button>
                  ) : (
                    <button
                      type="submit"
                      disabled={
                        (!inputValue.trim() && pendingAttachments.length === 0) ||
                        isImportingFiles
                      }
                      className="p-2.5 font-bold rounded-full flex items-center justify-center transition-all shadow-md active:scale-95 cursor-pointer disabled:cursor-not-allowed shrink-0 bg-[#70a5ff] hover:bg-blue-400 disabled:bg-zinc-700 disabled:text-zinc-500 text-slate-950"
                      title="Envoyer"
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            </form>
          </div>
        </div>
      </aside>
    </>
  );

  const paidCreditsSquareModal =
    showPaidCreditsModal && typeof document !== 'undefined'
      ? createPortal(
          <div
            className="fixed inset-0 z-[100020] bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4 animate-in fade-in duration-150"
            onClick={() => setShowPaidCreditsModal(false)}
            role="dialog"
            aria-modal="true"
            aria-labelledby="delmas-paid-credits-title"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative w-[316px] sm:w-[356px] min-h-[316px] sm:min-h-[356px] rounded-[28px] bg-[#13151d] border border-amber-400/30 shadow-[0_28px_70px_-14px_rgba(0,0,0,0.88),0_0_40px_-12px_rgba(245,158,11,0.3)] overflow-hidden flex flex-col justify-between p-5 sm:p-6 text-center text-white select-none"
            >
              {/* Ligne lumineuse supérieure */}
              <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-violet-500 via-fuchsia-500 to-amber-400" />
              {/* Halo subtil en arrière-plan */}
              <div className="pointer-events-none absolute -top-16 left-1/2 -translate-x-1/2 w-56 h-36 rounded-full bg-gradient-to-b from-amber-500/20 via-violet-600/15 to-transparent blur-2xl" />

              {/* Bouton fermer discret en haut à droite */}
              <button
                type="button"
                onClick={() => setShowPaidCreditsModal(false)}
                className="absolute top-3.5 right-3.5 w-7 h-7 rounded-full bg-white/5 hover:bg-white/15 border border-white/10 text-zinc-400 hover:text-white flex items-center justify-center transition cursor-pointer"
                title="Fermer"
                aria-label="Fermer"
              >
                <X className="w-3.5 h-3.5" />
              </button>

              {/* En-tête visuel + texte principal */}
              <div className="relative pt-1 flex flex-col items-center">
                <div className="w-13 h-13 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-violet-600 via-fuchsia-600 to-amber-500 p-[1.5px] shadow-[0_10px_28px_-6px_rgba(168,85,247,0.65)] mb-3">
                  <div className="w-full h-full rounded-[14.5px] bg-[#151722]/90 flex items-center justify-center">
                    <Zap className="w-6 h-6 sm:w-7 sm:h-7 text-amber-300 fill-amber-400/90" />
                  </div>
                </div>

                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-500/12 border border-amber-400/25 text-amber-300 text-[9.5px] font-black tracking-wider uppercase mb-2">
                  Mode Puissant
                </span>

                <h3
                  id="delmas-paid-credits-title"
                  className="text-[16px] sm:text-[17px] font-black tracking-tight text-white leading-snug"
                >
                  Crédit acheté requis
                </h3>

                <p className="mt-1.5 text-[12px] sm:text-[12.5px] text-zinc-300 leading-relaxed px-1">
                  Vous n&apos;avez pas de crédit acheté. Le <strong className="text-white">Mode Puissant</strong> ne fonctionne pas avec le crédit gratuit.
                </p>
              </div>

              {/* Mini récapitulatif compact des soldes (Acheté vs Gratuit) */}
              <div className="relative grid grid-cols-2 gap-2 my-3.5">
                <div className="rounded-2xl bg-rose-500/10 border border-rose-500/25 px-2.5 py-2 flex flex-col items-center">
                  <span className="text-[9.5px] font-bold uppercase tracking-wide text-rose-300/90">
                    Crédit acheté
                  </span>
                  <span className="text-sm font-black text-rose-300 mt-0.5">
                    {(purchasedCredits ?? 0).toFixed(2).replace(/\.00$/, '')}
                  </span>
                </div>
                <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/20 px-2.5 py-2 flex flex-col items-center">
                  <span className="text-[9.5px] font-bold uppercase tracking-wide text-emerald-300/90">
                    Crédit gratuit
                  </span>
                  <span className="text-sm font-black text-emerald-300 mt-0.5">
                    {giftCredits !== null ? giftCredits.toFixed(2).replace(/\.00$/, '') : '—'}
                  </span>
                </div>
              </div>

              {/* Bouton principal en bas + option de bascule rapide en Mode Standard */}
              <div className="relative flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowPaidCreditsModal(false);
                    handleOpenAiCreditsPurchase();
                  }}
                  className="w-full py-2.5 sm:py-3 px-4 rounded-2xl bg-gradient-to-r from-amber-500 via-orange-500 to-violet-600 hover:brightness-110 active:scale-[0.98] text-white font-extrabold text-[12px] sm:text-[12.5px] shadow-[0_10px_24px_-6px_rgba(249,115,22,0.55)] flex items-center justify-center gap-2 transition-all cursor-pointer"
                >
                  <Zap className="w-4 h-4 fill-amber-200 text-amber-100 shrink-0" />
                  <span>Acheter du crédit pour plus de puissance</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    handleSelectDelmasMode('standard');
                    setShowPaidCreditsModal(false);
                  }}
                  className="w-full py-1.5 text-[11px] font-semibold text-zinc-400 hover:text-zinc-200 transition cursor-pointer"
                >
                  Passer en Mode Standard (crédit gratuit)
                </button>
              </div>
            </div>
          </div>,
          document.body
        )
      : null;

  if (isMobileViewport && typeof document !== 'undefined') {
    return (
      <>
        {createPortal(drawerMarkup, document.body)}
        {paidCreditsSquareModal}
      </>
    );
  }
  return (
    <>
      {drawerMarkup}
      {paidCreditsSquareModal}
    </>
  );
};
