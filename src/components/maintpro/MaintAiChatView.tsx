import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Edit3,
  ExternalLink,
  FileText,
  Globe,
  Image as ImageIcon,
  Languages,
  MessageSquare,
  Mic,
  MicOff,
  PanelLeftClose,
  PanelLeftOpen,
  Paperclip,
  Plus,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import { DelmasRobot } from '../DelmasRobot';
import { AiBreathingLoader } from '../AiBreathingLoader';
import { AiModelPowerSelector } from '../AiModelPowerSelector';
import {
  getStarredDefaultModel,
  loadSavedAppAiSelection,
  resolveInitialAppAiSelection,
  saveAppAiSelection,
  type AiPowerLevel,
  type AppAiModelOption,
} from '../../services/appAiModelsService';
import { getUserAiCreditsLive } from '../../services/api';
import { MaintProAPI, MaintProApiError } from '../../services/maintProApi';
import {
  buildUserScopedAiKey,
  createDraftConvKey,
  getAiScopeState,
  isDraftConvKey,
  migrateDraftConvKey,
  subscribeAiScope,
  updateAiScopeState,
} from '../../services/aiBackgroundSessionStore';
import {
  isNativeSpeechRecognitionSupported,
  transcribeAudioBlobWithCloudflare,
} from '../../services/liveVoiceEngine';
import { MaintAiRichContent } from './MaintAiRichContent';
import type {
  MaintAiAttachmentInput,
  MaintAiChatMessage,
  MaintAiConversation,
  MaintAiModelOption,
  MaintAiProposedAction,
  MaintSection,
} from './types';
import type { MaintAiChatAttachmentMap } from './maintAiActionExecutor';
import {
  ASSISTANT_MULTIMODAL_ACCEPT,
  extractFilesFromClipboard,
  prepareAssistantAttachmentFast,
} from '../../utils/assistantMultimodalExtractor';

if (typeof window !== 'undefined' && !(pdfjsLib as any).GlobalWorkerOptions?.workerSrc) {
  (pdfjsLib as any).GlobalWorkerOptions.workerSrc = '/pdf.worker.min.js';
}

const MAX_WORDS = 1500;
const MAX_ATTACHMENTS = 4;
const MAX_RAW_FILE_BYTES = 100 * 1024 * 1024; // Jusqu'à 100 Mo : audio > 10 Mo via Uppy R2, vidéo extraite client avec @ffmpeg/ffmpeg
const MAX_IMAGE_DIM = 1520;
const MAX_COMPRESSED_IMAGE_BYTES = 1100 * 1024;
const MAX_EXTRACTED_CHARS = 24000;

const ALLOWED_IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp']);
const ALLOWED_DOC_EXTS = new Set(['pdf', 'docx', 'xlsx', 'xls', 'csv', 'txt', 'md']);
const FORBIDDEN_DOUBLE_EXT_RE =
  /\.(exe|bat|cmd|ps1|sh|js|mjs|cjs|vbs|scr|msi|dll|php|py|rb|pl|html|htm|svg|xml|xlsm|docm|pptm|jar|apk|hta)(\.|$)/i;
const DANGEROUS_TEXT_SIGNATURE_RE =
  /<\s*script\b|javascript\s*:|<\s*iframe\b|<\s*object\b|<\s*embed\b|<\?php\b|\beval\s*\(|powershell\s+-enc/i;

const AI_LANGUAGE_OPTIONS: Array<{
  code: string;
  shortLabel: string;
  label: string;
  speechLang: string;
  whisperLang: string;
}> = [
  { code: 'fr', shortLabel: 'FR', label: 'Français', speechLang: 'fr-FR', whisperLang: 'fr' },
  { code: 'en', shortLabel: 'EN', label: 'English', speechLang: 'en-US', whisperLang: 'en' },
  { code: 'es', shortLabel: 'ES', label: 'Español', speechLang: 'es-ES', whisperLang: 'es' },
  { code: 'pt', shortLabel: 'PT', label: 'Português', speechLang: 'pt-PT', whisperLang: 'pt' },
  { code: 'ar', shortLabel: 'AR', label: 'العربية', speechLang: 'ar-SA', whisperLang: 'ar' },
  { code: 'de', shortLabel: 'DE', label: 'Deutsch', speechLang: 'de-DE', whisperLang: 'de' },
  { code: 'it', shortLabel: 'IT', label: 'Italiano', speechLang: 'it-IT', whisperLang: 'it' },
  { code: 'zh', shortLabel: 'ZH', label: '中文', speechLang: 'zh-CN', whisperLang: 'zh' },
];

async function verifyMagicBytes(file: File, ext: string, kind: 'image' | 'file'): Promise<void> {
  const headerSlice = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  if (kind === 'image') {
    const isPng =
      headerSlice.length >= 4 &&
      headerSlice[0] === 0x89 &&
      headerSlice[1] === 0x50 &&
      headerSlice[2] === 0x4e &&
      headerSlice[3] === 0x47;
    const isJpeg =
      headerSlice.length >= 3 &&
      headerSlice[0] === 0xff &&
      headerSlice[1] === 0xd8 &&
      headerSlice[2] === 0xff;
    const isWebp =
      headerSlice.length >= 12 &&
      headerSlice[0] === 0x52 &&
      headerSlice[1] === 0x49 &&
      headerSlice[2] === 0x46 &&
      headerSlice[3] === 0x46 &&
      headerSlice[8] === 0x57 &&
      headerSlice[9] === 0x45 &&
      headerSlice[10] === 0x42 &&
      headerSlice[11] === 0x50;
    if (!isPng && !isJpeg && !isWebp) {
      throw new Error(`Le fichier « ${file.name} » n’est pas une image PNG, JPEG ou WebP authentique.`);
    }
    return;
  }

  if (ext === 'pdf') {
    const isPdf =
      headerSlice.length >= 4 &&
      headerSlice[0] === 0x25 &&
      headerSlice[1] === 0x50 &&
      headerSlice[2] === 0x44 &&
      headerSlice[3] === 0x46;
    if (!isPdf) {
      throw new Error(`Le fichier « ${file.name} » ne possède pas une signature PDF valide.`);
    }
    return;
  }

  if (ext === 'docx' || ext === 'xlsx') {
    const isZip =
      headerSlice.length >= 4 &&
      headerSlice[0] === 0x50 &&
      headerSlice[1] === 0x4b &&
      (headerSlice[2] === 0x03 || headerSlice[2] === 0x05);
    if (!isZip) {
      throw new Error(`Le fichier « ${file.name} » ne correspond pas à un document Office valide.`);
    }
    return;
  }

  if (ext === 'xls') {
    const isOle =
      headerSlice.length >= 4 &&
      headerSlice[0] === 0xd0 &&
      headerSlice[1] === 0xcf &&
      headerSlice[2] === 0x11 &&
      headerSlice[3] === 0xe0;
    if (!isOle) {
      throw new Error(`Le fichier « ${file.name} » ne correspond pas à un classeur Excel valide.`);
    }
  }
}

function validateClientFileNameAndKind(file: File): { kind: 'image' | 'file'; ext: string } {
  const cleanName = String(file.name || '').replace(/[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, '').trim();
  if (!cleanName || FORBIDDEN_DOUBLE_EXT_RE.test(cleanName)) {
    throw new Error(
      `Fichier « ${file.name} » bloqué par sécurité (exécutables, scripts, macros, HTML et SVG interdits).`
    );
  }
  const parts = cleanName.split('.');
  const ext = parts.length > 1 ? (parts[parts.length - 1] || '').toLowerCase() : '';
  if (ALLOWED_IMAGE_EXTS.has(ext)) return { kind: 'image', ext };
  if (ALLOWED_DOC_EXTS.has(ext)) return { kind: 'file', ext };
  throw new Error(
    'Format non autorisé. Formats acceptés : images (PNG, JPG, WebP) ou documents (PDF, DOCX, XLSX, XLS, CSV, TXT, MD).'
  );
}

function cleanExtractedTextStrict(raw: string, fileName: string): string {
  const cleaned = String(raw || '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, '')
    .slice(0, MAX_EXTRACTED_CHARS);
  if (DANGEROUS_TEXT_SIGNATURE_RE.test(cleaned)) {
    throw new Error(`Contenu actif ou script détecté dans « ${fileName} ». Fichier refusé par sécurité.`);
  }
  return cleaned;
}

interface PendingAttachment extends MaintAiAttachmentInput {
  id: string;
  sizeBytes: number;
  previewUrl?: string;
  visualPagesCount?: number;
}

export interface MaintAiActionExecResult {
  actionId: string;
  type?: string;
  label: string;
  ok: boolean;
  detail?: string;
  targetSection?: MaintSection;
  sheetName?: string;
  rowNumbers?: number[];
  entityRef?: string;
  unmappedFields?: string[];
}

interface MaintAiChatViewProps {
  onExecuteActions: (
    actions: MaintAiProposedAction[],
    recentAttachments?: MaintAiChatAttachmentMap
  ) => Promise<MaintAiActionExecResult[]>;
  onNavigate?: (section: MaintSection) => void;
  onOpenAiCredits?: () => void;
  onStorageChanged?: () => void;
  onToast?: (msg: string) => void;
}

const STARTER_SUGGESTIONS: Array<{ label: string; prompt: string }> = [
  {
    label: 'Bilan & graphique de l’atelier',
    prompt: 'Fais-moi un bilan complet de mon atelier avec un tableau récapitulatif et un graphique en bâtons des interventions.',
  },
  {
    label: 'Équipe & habilitations',
    prompt: 'Montre-moi dans un tableau les membres de l’équipe, leurs spécialités et les habilitations à renouveler.',
  },
  {
    label: 'Créer un emploi du temps',
    prompt: 'Propose-moi un emploi du temps hebdomadaire pour l’équipe maintenance dans les Tableaux de suivi.',
  },
  {
    label: 'Stocks critiques & coûts',
    prompt: 'Analyse mes pièces sous le seuil minimum et mes dépenses récentes avec un graphique.',
  },
];

function countWords(text: string): number {
  const t = text.trim();
  if (!t) return 0;
  return t.split(/\s+/).filter(Boolean).length;
}

function formatShortDate(iso: string): string {
  try {
    const d = new Date(iso);
    const now = new Date();
    const sameDay =
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate();
    if (sameDay) {
      return d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    }
    return d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' });
  } catch {
    return '';
  }
}

function formatCompactSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
}

/**
 * Calcule un statut honnête et précis de l'étape réellement exécutée par Agent Delmas
 * (jamais de faux message générique pour un simple "Salut").
 */
function resolveHonestThinkingLabel(
  text: string,
  atts: PendingAttachment[],
  webSearchOn: boolean
): string {
  const norm = text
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
    /^(salut|bonjour|bonsoir|coucou|hello|hi|hey|yo|merci|ok|d'accord|super|parfait|ca va|comment vas[- ]tu|qui es[- ]tu|presente[- ]toi|tu es qui|quel est ton nom|comment tu t'appelles|tu peux faire quoi|que peux[- ]tu faire)[\s!?.]*$/i.test(
      norm
    )
  ) {
    return 'En train de vous répondre…';
  }

  if (
    webSearchOn ||
    /\b(cherche[rz]?\s+sur\s+(internet|le\s+web|google)|recherche\s+(internet|web)|sur\s+internet|norme\s+(nfc|iso)|code\s+(defaut|erreur)|manuel\s+constructeur)\b/i.test(
      norm
    )
  ) {
    return 'Recherche technique sur Internet…';
  }

  if (/\b(redige[rz]?|ecris|ecrire|rapport|compte[- ]rendu|note|procedure)\b/i.test(norm)) {
    return 'Rédaction en cours…';
  }
  if (/\b(ajoute[rz]?|cree[rz]?|enregistre[rz]?|modifie[rz]?|supprime[rz]?|planifie[rz]?|emploi du temps|renseigne[rz]?|inscrire|nouveau tableau)\b/i.test(norm)) {
    return 'Préparation des enregistrements et modifications…';
  }
  if (/\b(devis|facture|cout|budget|depense|montant)\b/i.test(norm)) {
    return 'Analyse des devis, factures et coûts…';
  }
  if (/\b(stock|piece|magasin|bon|fournisseur)\b/i.test(norm)) {
    return 'Analyse du magasin et des pièces…';
  }
  if (/\b(equipe|technicien|travailleur|employe|habilitation|presence)\b/i.test(norm)) {
    return 'Analyse de votre équipe et des habilitations…';
  }
  if (/\b(tableau|suivi|planning|ronde|inspection)\b/i.test(norm)) {
    return 'Analyse des tableaux et suivis en cours…';
  }
  if (/\b(equipement|machine|panne|retard|ot|ordre|di|demande|preventif|statistique|graphique|courbe)\b/i.test(norm)) {
    return 'Analyse des équipements et interventions…';
  }
  return 'En train d’écrire sa réponse…';
}

/**
 * Redimensionne et compresse une image (recadrage proportionnel max 1280px, <= 520 Ko)
 * pour garantir un envoi léger et rapide.
 */
async function compressImageForChat(file: File): Promise<{ dataUrl: string; sizeBytes: number; mimeType: string }> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Impossible de lire cette image.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Image invalide ou format non supporté.'));
    el.src = rawDataUrl;
  });

  let width = img.naturalWidth || img.width;
  let height = img.naturalHeight || img.height;
  if (width > MAX_IMAGE_DIM || height > MAX_IMAGE_DIM) {
    if (width >= height) {
      height = Math.max(1, Math.round((height * MAX_IMAGE_DIM) / width));
      width = MAX_IMAGE_DIM;
    } else {
      width = Math.max(1, Math.round((width * MAX_IMAGE_DIM) / height));
      height = MAX_IMAGE_DIM;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Traitement image indisponible.');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  let quality = 0.8;
  let dataUrl = canvas.toDataURL('image/jpeg', quality);
  let approxBytes = Math.ceil((dataUrl.length - 'data:image/jpeg;base64,'.length) * 0.75);

  while (approxBytes > MAX_COMPRESSED_IMAGE_BYTES && quality > 0.35) {
    quality -= 0.12;
    dataUrl = canvas.toDataURL('image/jpeg', quality);
    approxBytes = Math.ceil((dataUrl.length - 'data:image/jpeg;base64,'.length) * 0.75);
  }

  if (approxBytes > MAX_COMPRESSED_IMAGE_BYTES) {
    const scale = 0.72;
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx2 = canvas.getContext('2d');
    if (ctx2) {
      ctx2.fillStyle = '#FFFFFF';
      ctx2.fillRect(0, 0, canvas.width, canvas.height);
      ctx2.drawImage(img, 0, 0, canvas.width, canvas.height);
      dataUrl = canvas.toDataURL('image/jpeg', 0.65);
      approxBytes = Math.ceil((dataUrl.length - 'data:image/jpeg;base64,'.length) * 0.75);
    }
  }

  return { dataUrl, sizeBytes: approxBytes, mimeType: 'image/jpeg' };
}

/**
 * Extrait proprement le texte d'un fichier importé (PDF, DOCX, XLSX, CSV, TXT) avec plafond strict.
 */
async function extractTextFromUploadedFile(file: File, ext: string): Promise<string> {
  if (ext === 'txt' || ext === 'csv' || ext === 'md') {
    const text = await file.text();
    return cleanExtractedTextStrict(text, file.name);
  }
  const arrayBuf = await file.arrayBuffer();
  if (ext === 'pdf') {
    const pdf = await pdfjsLib.getDocument({ data: arrayBuf }).promise;
    const chunks: string[] = [];
    const maxPages = Math.min(pdf.numPages, 12);
    for (let p = 1; p <= maxPages; p++) {
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent();
      const line = tc.items.map((it: any) => String(it?.str || '')).join(' ').trim();
      if (line) chunks.push(`[Page ${p}] ${line}`);
      if (chunks.join('\n').length >= MAX_EXTRACTED_CHARS) break;
    }
    return cleanExtractedTextStrict(chunks.join('\n'), file.name);
  }
  if (ext === 'docx') {
    const res = await mammoth.extractRawText({ arrayBuffer: arrayBuf });
    return cleanExtractedTextStrict(String(res.value || ''), file.name);
  }
  if (ext === 'xlsx' || ext === 'xls') {
    const wb = XLSX.read(arrayBuf, { type: 'array', sheetRows: 400 });
    const parts: string[] = [];
    for (const sheetName of wb.SheetNames.slice(0, 4)) {
      const csv = XLSX.utils.sheet_to_csv(wb.Sheets[sheetName]);
      if (csv.trim()) parts.push(`[Feuille: ${sheetName}]\n${csv}`);
      if (parts.join('\n').length >= MAX_EXTRACTED_CHARS) break;
    }
    return cleanExtractedTextStrict(parts.join('\n\n'), file.name);
  }
  throw new Error('Format non pris en charge. Utilisez une image (JPG, PNG, WebP) ou un fichier PDF, Word, Excel, CSV ou TXT.');
}

/**
 * Bulle utilisateur pliable lorsque le message est long (identique Menu Création).
 */
const CollapsibleUserBubble: React.FC<{
  content: string;
  attachments?: Array<{ name: string; kind: 'image' | 'file' | 'audio' | 'video'; sizeBytes?: number }>;
}> = ({ content, attachments }) => {
  const isLong = content.length > 260 || content.split('\n').length > 4;
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="max-w-[88%] sm:max-w-[76%] rounded-2xl rounded-tr-sm bg-[#2457D6] text-white px-4 py-3 text-[14px] leading-[1.6] shadow-xs space-y-2">
      {attachments && attachments.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {attachments.map((att, idx) => (
            <span
              key={idx}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white/15 text-[11.5px] font-medium"
            >
              {att.kind === 'image' ? <ImageIcon className="w-3.5 h-3.5" /> : <FileText className="w-3.5 h-3.5" />}
              <span className="truncate max-w-[180px]">{att.name}</span>
            </span>
          ))}
        </div>
      )}
      <div
        className={`whitespace-pre-wrap break-words ${
          isLong && !expanded ? 'line-clamp-4 overflow-hidden' : ''
        }`}
      >
        {content}
      </div>
      {isLong && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-blue-100 hover:text-white underline underline-offset-2 cursor-pointer"
        >
          {expanded ? (
            <>
              <ChevronUp className="w-3.5 h-3.5" />
              <span>Réduire</span>
            </>
          ) : (
            <>
              <ChevronDown className="w-3.5 h-3.5" />
              <span>Voir tout le message</span>
            </>
          )}
        </button>
      )}
    </div>
  );
};

export const MaintAiChatView: React.FC<MaintAiChatViewProps> = ({
  onExecuteActions,
  onNavigate,
  onOpenAiCredits,
  onStorageChanged,
  onToast,
}) => {
  const scopeKey = buildUserScopedAiKey('maintpro');
  const [scopeState, setScopeState] = useState(() =>
    getAiScopeState<MaintAiConversation, MaintAiChatMessage>(scopeKey)
  );

  useEffect(() => {
    setScopeState(getAiScopeState<MaintAiConversation, MaintAiChatMessage>(scopeKey));
    return subscribeAiScope(scopeKey, () => {
      setScopeState(getAiScopeState<MaintAiConversation, MaintAiChatMessage>(scopeKey));
    });
  }, [scopeKey]);

  const [models, setModels] = useState<MaintAiModelOption[]>([]);
  const [powerLevel, setPowerLevel] = useState<AiPowerLevel>(() => loadSavedAppAiSelection('maintpro').powerLevel);
  const [purchasedCredits, setPurchasedCredits] = useState<number>(0);
  const [paidCreditsAlert, setPaidCreditsAlert] = useState<{ open: boolean; modelName: string; message?: string }>({
    open: false,
    modelName: '',
  });
  const selectedModelId = scopeState.selectedModelId;
  const setSelectedModelId = useCallback(
    (valOrUpdater: string | ((prev: string) => string)) => {
      updateAiScopeState<MaintAiConversation, MaintAiChatMessage>(scopeKey, (prev) => {
        const nextVal =
          typeof valOrUpdater === 'function' ? valOrUpdater(prev.selectedModelId) : valOrUpdater;
        return { ...prev, selectedModelId: nextVal };
      });
    },
    [scopeKey]
  );

  const selectorModels = useMemo<AppAiModelOption[]>(
    () =>
      models.map((m) => ({
        id: m.model_id || m.id,
        model_id: m.model_id || m.id,
        source: m.source || 'robot_rouge',
        provider: m.provider || 'cloudflare',
        name: m.nickname || m.name || m.model_id,
        nickname: m.nickname || m.name || '',
        technical_name: m.technical_name || m.model_id,
        is_default: Number(m.is_default || 0) === 1 ? 1 : 0,
        supports_power_levels: Boolean(m.supports_power_levels),
        direct_file_mode: m.direct_file_mode !== undefined ? Boolean(m.direct_file_mode) : true,
        paid_credits_only: Boolean(m.paid_credits_only),
        detected_vision: Boolean((m as any).detected_vision ?? true),
        billing_mode: m.billing_mode,
        tokens_per_credit: m.tokens_per_credit,
        min_credits_per_call: m.min_credits_per_call,
        fixed_credits_per_call: m.fixed_credits_per_call,
      })),
    [models]
  );

  useEffect(() => {
    const uid =
      (typeof window !== 'undefined' &&
        (localStorage.getItem('unifolder_user_id') || localStorage.getItem('studycloud_user_id'))) ||
      '';
    if (!uid || uid === 'default-user') return;
    let cancelled = false;
    const refreshPaid = () => {
      getUserAiCreditsLive(uid)
        .then((res) => {
          if (cancelled || !res?.success || !res.credits) return;
          setPurchasedCredits(Math.max(0, Number(res.credits.purchased_remaining ?? 0)));
        })
        .catch(() => {});
    };
    refreshPaid();
    window.addEventListener('studycloud_user_credits_updated', refreshPaid);
    window.addEventListener('studycloud-credits-updated', refreshPaid);
    return () => {
      cancelled = true;
      window.removeEventListener('studycloud_user_credits_updated', refreshPaid);
      window.removeEventListener('studycloud-credits-updated', refreshPaid);
    };
  }, []);

  const conversations = scopeState.conversations;
  const activeConvId = scopeState.activeConvKey;
  const messages = activeConvId ? scopeState.messagesByConv[activeConvId] || [] : [];
  const activeRunningTask = activeConvId ? scopeState.runningByConv[activeConvId] || null : null;
  const sending = Boolean(activeRunningTask);
  const thinkingLabel = activeRunningTask?.label || 'Agent Delmas répond…';
  const activeConvError = activeConvId ? scopeState.errorByConv[activeConvId] || null : null;

  const [loadingInit, setLoadingInit] = useState<boolean>(() => !scopeState.conversationsLoaded);
  const [loadingMsgs, setLoadingMsgs] = useState<boolean>(false);

  const [input, setInput] = useState<string>('');
  const [selectedLanguage, setSelectedLanguage] = useState<string>('fr');
  const [webSearchEnabled, setWebSearchEnabled] = useState<boolean>(false);
  const [pendingAttachments, setPendingAttachments] = useState<PendingAttachment[]>([]);
  const [processingFile, setProcessingFile] = useState<boolean>(false);

  const activeLangOption = useMemo(
    () => AI_LANGUAGE_OPTIONS.find((l) => l.code === selectedLanguage) || AI_LANGUAGE_OPTIONS[0],
    [selectedLanguage]
  );

  // Dictée vocale (identique Menu Création : SpeechRecognition natif + fallback Whisper)
  const [isDictating, setIsDictating] = useState<boolean>(false);
  const [isTranscribing, setIsTranscribing] = useState<boolean>(false);
  const [dictationError, setDictationError] = useState<string | null>(null);
  const dictationRecRef = useRef<any>(null);
  const dictationMediaRecorderRef = useRef<MediaRecorder | null>(null);
  const dictationStreamRef = useRef<MediaStream | null>(null);
  const dictationChunksRef = useRef<Blob[]>([]);
  const dictationBaseTextRef = useRef<string>('');

  // Historique latéral
  const [searchConv, setSearchConv] = useState<string>('');
  const [historyOpen, setHistoryOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [insufficientCredits, setInsufficientCredits] = useState<boolean>(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  // Cache mémoire léger (12 derniers fichiers envoyés) pour ATTACH_CHAT_IMAGE_TO_TASK et ARCHIVE_CHAT_ATTACHMENT_TO_GED
  const recentAttachmentsRef = useRef<MaintAiChatAttachmentMap>({});
  // Sélection par action dans les cartes de proposition multi-étapes (cochées par défaut)
  const [uncheckedActionIdsByMsg, setUncheckedActionIdsByMsg] = useState<Record<string, Record<string, boolean>>>({});

  const rememberChatAttachment = useCallback(
    (name: string, mimeType: string, dataUrl: string | undefined, kind: string) => {
      if (!name || !dataUrl) return;
      const cache = recentAttachmentsRef.current;
      cache[name] = { name, mimeType: mimeType || 'application/octet-stream', dataUrl, kind };
      const keys = Object.keys(cache);
      if (keys.length > 12) {
        delete cache[keys[0]];
      }
    },
    []
  );
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState<string>('');
  const [confirmClearAll, setConfirmClearAll] = useState<boolean>(false);

  useEffect(() => {
    if (activeConvError) {
      setErrorMsg(activeConvError.message);
      setInsufficientCredits(Boolean(activeConvError.isInsufficientCredits));
    } else {
      setErrorMsg(null);
      setInsufficientCredits(false);
    }
  }, [activeConvId, activeConvError]);

  // État d'exécution des propositions d'actions par message
  const [executingMsgId, setExecutingMsgId] = useState<string | null>(null);
  const actionResultsByMsg = scopeState.actionStatesByMsg as Record<string, MaintAiActionExecResult[]>;
  const dismissedActionsByMsg = scopeState.dismissedActionsByMsg;

  const chatRootRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Remontée fluide du champ de saisie au-dessus du clavier virtuel mobile (copie exacte du Menu Création)
  const [keyboardOffset, setKeyboardOffset] = useState<number>(0);
  const [isKeyboardOpen, setIsKeyboardOpen] = useState<boolean>(false);
  const [showScrollBottomBtn, setShowScrollBottomBtn] = useState<boolean>(false);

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

  const wordCount = useMemo(() => countWords(input), [input]);
  const isOverWordLimit = wordCount > MAX_WORDS;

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

  const releaseDictationStream = useCallback(() => {
    if (dictationStreamRef.current) {
      dictationStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
      dictationStreamRef.current = null;
    }
  }, []);

  const stopDictation = useCallback(() => {
    if (dictationRecRef.current) {
      try {
        dictationRecRef.current.stop();
      } catch {}
      dictationRecRef.current = null;
    }
    if (dictationMediaRecorderRef.current && dictationMediaRecorderRef.current.state !== 'inactive') {
      try {
        dictationMediaRecorderRef.current.stop();
      } catch {}
    } else {
      releaseDictationStream();
      setIsDictating(false);
    }
  }, [releaseDictationStream]);

  useEffect(() => {
    return () => {
      if (dictationRecRef.current) {
        try {
          dictationRecRef.current.stop();
        } catch {}
      }
      if (dictationMediaRecorderRef.current && dictationMediaRecorderRef.current.state !== 'inactive') {
        try {
          dictationMediaRecorderRef.current.stop();
        } catch {}
      }
      releaseDictationStream();
    };
  }, [releaseDictationStream]);

  const showTransientDictationError = useCallback((msg: string) => {
    setDictationError(msg);
    window.setTimeout(() => {
      setDictationError((curr) => (curr === msg ? null : curr));
    }, 4500);
  }, []);

  const startWhisperFallbackDictation = useCallback(async () => {
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        showTransientDictationError('Le micro n’est pas disponible sur ce navigateur.');
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      dictationStreamRef.current = stream;
      const mimeTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
      const chosenMime =
        typeof MediaRecorder !== 'undefined'
          ? mimeTypes.find((m) => MediaRecorder.isTypeSupported(m)) || ''
          : '';
      const recorder = chosenMime ? new MediaRecorder(stream, { mimeType: chosenMime }) : new MediaRecorder(stream);
      dictationChunksRef.current = [];
      dictationMediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) dictationChunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        const chunks = dictationChunksRef.current.slice();
        dictationChunksRef.current = [];
        dictationMediaRecorderRef.current = null;
        releaseDictationStream();
        setIsDictating(false);
        if (chunks.length === 0) return;

        const blob = new Blob(chunks, { type: chosenMime || 'audio/webm' });
        if (blob.size < 250) return;

        setIsTranscribing(true);
        try {
          const res = await transcribeAudioBlobWithCloudflare(blob, activeLangOption.whisperLang);
          const transcript = String(res?.text || '').trim();
          if (transcript) {
            const base = dictationBaseTextRef.current.trim();
            setInput(base ? `${base} ${transcript}` : transcript);
            window.setTimeout(() => textareaRef.current?.focus(), 40);
          } else {
            showTransientDictationError('Aucune parole détectée. Réessayez plus près du micro.');
          }
        } catch {
          showTransientDictationError('Transcription vocale momentanément indisponible.');
        } finally {
          setIsTranscribing(false);
        }
      };

      setIsDictating(true);
      recorder.start(250);
    } catch {
      releaseDictationStream();
      setIsDictating(false);
      showTransientDictationError('Autorisez l’accès au micro dans votre navigateur pour parler.');
    }
  }, [activeLangOption.whisperLang, releaseDictationStream, showTransientDictationError]);

  const toggleDictation = useCallback(() => {
    if (isTranscribing) return;
    if (isDictating) {
      stopDictation();
      return;
    }

    setDictationError(null);
    dictationBaseTextRef.current = input;

    if (isNativeSpeechRecognitionSupported()) {
      try {
        const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
        const rec = new SpeechRec();
        rec.lang = activeLangOption.speechLang;
        rec.continuous = true;
        rec.interimResults = true;

        rec.onresult = (ev: any) => {
          let finalPart = '';
          let interimPart = '';
          for (let i = 0; i < ev.results.length; i++) {
            const seg = String(ev.results[i]?.[0]?.transcript || '');
            if (ev.results[i]?.isFinal) finalPart += seg;
            else interimPart += seg;
          }
          const spoken = `${finalPart}${interimPart}`.replace(/\s+/g, ' ').trim();
          const base = dictationBaseTextRef.current.trim();
          setInput(base ? (spoken ? `${base} ${spoken}` : base) : spoken);
        };

        rec.onerror = (ev: any) => {
          const errCode = String(ev?.error || '');
          dictationRecRef.current = null;
          if (errCode === 'not-allowed' || errCode === 'permission-denied') {
            setIsDictating(false);
            showTransientDictationError('Autorisez l’accès au micro dans votre navigateur pour parler.');
            return;
          }
          if (errCode === 'service-not-allowed' || errCode === 'network' || errCode === 'audio-capture') {
            void startWhisperFallbackDictation();
            return;
          }
          setIsDictating(false);
        };

        rec.onend = () => {
          dictationRecRef.current = null;
          setIsDictating(false);
          window.setTimeout(() => textareaRef.current?.focus(), 40);
        };

        dictationRecRef.current = rec;
        setIsDictating(true);
        rec.start();
        return;
      } catch {
        dictationRecRef.current = null;
      }
    }

    void startWhisperFallbackDictation();
  }, [
    activeLangOption.speechLang,
    isDictating,
    isTranscribing,
    input,
    stopDictation,
    startWhisperFallbackDictation,
    showTransientDictationError,
  ]);

  // Chargement initial de l'historique et des choix disponibles (reprend la conversation active en session, sinon accueil prompts)
  const loadInitial = useCallback(async () => {
    const current = getAiScopeState<MaintAiConversation, MaintAiChatMessage>(scopeKey);
    if (!current.conversationsLoaded) setLoadingInit(true);
    setErrorMsg(null);
    try {
      const uid =
        (typeof window !== 'undefined' &&
          (localStorage.getItem('unifolder_user_id') || localStorage.getItem('studycloud_user_id'))) ||
        '';
      const [modelsRes, convsRes, liveCreditsRes] = await Promise.all([
        MaintProAPI.getAiModels(),
        MaintProAPI.listAiConversations(),
        uid && uid !== 'default-user' ? getUserAiCreditsLive(uid).catch(() => null) : Promise.resolve(null),
      ]);
      let livePaid = 0;
      if (liveCreditsRes?.success && liveCreditsRes.credits) {
        livePaid = Math.max(0, Number(liveCreditsRes.credits.purchased_remaining ?? 0));
        setPurchasedCredits(livePaid);
      }
      const mList = modelsRes.models || [];
      setModels(mList);
      if (mList.length > 0) {
        const mapped: AppAiModelOption[] = mList.map((m) => ({
          id: m.model_id || m.id,
          model_id: m.model_id || m.id,
          source: m.source || 'robot_rouge',
          provider: m.provider || 'cloudflare',
          name: m.nickname || m.name || m.model_id,
          nickname: m.nickname || m.name || '',
          technical_name: m.technical_name || m.model_id,
          is_default: Number(m.is_default || 0) === 1 ? 1 : 0,
          supports_power_levels: Boolean(m.supports_power_levels),
          direct_file_mode: m.direct_file_mode !== undefined ? Boolean(m.direct_file_mode) : true,
          paid_credits_only: Boolean(m.paid_credits_only),
          detected_vision: Boolean((m as any).detected_vision ?? true),
        }));
        const initial = resolveInitialAppAiSelection('maintpro', mapped, livePaid > 0);
        if (initial.model) {
          setSelectedModelId(initial.model.model_id || initial.model.id);
          setPowerLevel(initial.powerLevel);
        }
      }
      const cList = convsRes.conversations || [];
      updateAiScopeState<MaintAiConversation, MaintAiChatMessage>(scopeKey, (prev) => ({
        ...prev,
        conversations: cList,
        conversationsLoaded: true,
      }));

      // Si l'utilisateur revenait d'un autre menu sur une conversation déjà ouverte sans cache, on charge ses messages
      const after = getAiScopeState<MaintAiConversation, MaintAiChatMessage>(scopeKey);
      const currentKey = after.activeConvKey;
      if (
        currentKey &&
        !isDraftConvKey(currentKey) &&
        !after.runningByConv[currentKey] &&
        (!after.messagesByConv[currentKey] || after.messagesByConv[currentKey].length === 0)
      ) {
        setLoadingMsgs(true);
        try {
          const msgRes = await MaintProAPI.getAiConversationMessages(currentKey);
          updateAiScopeState<MaintAiConversation, MaintAiChatMessage>(scopeKey, (prev) => ({
            ...prev,
            messagesByConv: {
              ...prev.messagesByConv,
              [currentKey]: msgRes.messages || [],
            },
          }));
        } finally {
          setLoadingMsgs(false);
        }
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Impossible de charger vos discussions.');
    } finally {
      setLoadingInit(false);
    }
  }, [scopeKey, setSelectedModelId]);

  useEffect(() => {
    void loadInitial();
  }, [loadInitial]);

  useEffect(() => {
    if (messages.length > 0) scrollToBottom();
  }, [messages.length, sending, scrollToBottom]);

  const openConversation = async (convId: string) => {
    updateAiScopeState<MaintAiConversation, MaintAiChatMessage>(scopeKey, (prev) => ({
      ...prev,
      activeConvKey: convId,
    }));
    setErrorMsg(null);
    setInsufficientCredits(false);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setHistoryOpen(false);
    }
    const cur = getAiScopeState<MaintAiConversation, MaintAiChatMessage>(scopeKey);
    if (isDraftConvKey(convId) || cur.runningByConv[convId]) {
      scrollToBottom(false);
      return;
    }
    setLoadingMsgs(!(cur.messagesByConv[convId]?.length > 0));
    try {
      const res = await MaintProAPI.getAiConversationMessages(convId);
      updateAiScopeState<MaintAiConversation, MaintAiChatMessage>(scopeKey, (prev) => {
        if (prev.runningByConv[convId]) return prev;
        return {
          ...prev,
          messagesByConv: {
            ...prev.messagesByConv,
            [convId]: res.messages || [],
          },
        };
      });
    } catch (err: any) {
      setErrorMsg(err?.message || 'Impossible d’ouvrir cette discussion.');
    } finally {
      setLoadingMsgs(false);
    }
  };

  const handleNewConversation = () => {
    // Ne coupe JAMAIS les tâches en cours sur d'autres conversations
    updateAiScopeState<MaintAiConversation, MaintAiChatMessage>(scopeKey, (prev) => ({
      ...prev,
      activeConvKey: null,
    }));
    setPendingAttachments([]);
    setErrorMsg(null);
    setInsufficientCredits(false);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setHistoryOpen(false);
    }
    window.setTimeout(() => textareaRef.current?.focus(), 60);
  };

  const handleDeleteConversation = async (convId: string) => {
    try {
      if (!isDraftConvKey(convId)) {
        await MaintProAPI.deleteAiConversation(convId);
      }
      updateAiScopeState<MaintAiConversation, MaintAiChatMessage>(scopeKey, (prev) => {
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
      onStorageChanged?.();
      onToast?.('Discussion supprimée.');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Impossible de supprimer la discussion.');
    }
  };

  const handleClearAllConversations = async () => {
    try {
      await MaintProAPI.clearAllAiConversations();
      updateAiScopeState<MaintAiConversation, MaintAiChatMessage>(scopeKey, (prev) => ({
        ...prev,
        conversations: [],
        activeConvKey: null,
        messagesByConv: {},
        runningByConv: {},
        errorByConv: {},
      }));
      setConfirmClearAll(false);
      onStorageChanged?.();
      onToast?.('Historique vidé.');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Impossible de vider les discussions.');
    }
  };

  const handleSaveRename = async (convId: string) => {
    const clean = renameValue.trim();
    setRenamingId(null);
    if (!clean) return;
    try {
      await MaintProAPI.renameAiConversation(convId, clean);
      updateAiScopeState<MaintAiConversation, MaintAiChatMessage>(scopeKey, (prev) => ({
        ...prev,
        conversations: prev.conversations.map((c) => (c.id === convId ? { ...c, title: clean } : c)),
      }));
    } catch (err: any) {
      setErrorMsg(err?.message || 'Impossible de renommer cette discussion.');
    }
  };

  const [isDragOverComposer, setIsDragOverComposer] = useState(false);

  // Import multimodal rapide : sélection, copier-coller (Ctrl+V) ou glisser-déposer d'images, PDF, Office, audio et vidéo
  const processIncomingFiles = async (files: File[]) => {
    if (files.length === 0) return;

    const remainingSlots = MAX_ATTACHMENTS - pendingAttachments.length;
    if (remainingSlots <= 0) {
      setErrorMsg(`Vous pouvez joindre au maximum ${MAX_ATTACHMENTS} fichiers par message.`);
      return;
    }

    setProcessingFile(true);
    setErrorMsg(null);
    const added: PendingAttachment[] = [];

    try {
      for (const file of files.slice(0, remainingSlots)) {
        if (file.size === 0) {
          setErrorMsg(`Le fichier « ${file.name} » est vide.`);
          continue;
        }
        if (file.size > MAX_RAW_FILE_BYTES) {
          setErrorMsg(`« ${file.name} » dépasse la taille maximale autorisée.`);
          continue;
        }
        const prepared = await prepareAssistantAttachmentFast(file);
        if (prepared.dataUrl) {
          rememberChatAttachment(prepared.name, prepared.mimeType, prepared.dataUrl, prepared.kind);
        } else if (file.size <= 12 * 1024 * 1024) {
          try {
            const rawDataUrl = await new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
              reader.onerror = () => reject(new Error('read failed'));
              reader.readAsDataURL(file);
            });
            if (rawDataUrl) {
              rememberChatAttachment(prepared.name, prepared.mimeType || file.type, rawDataUrl, prepared.kind);
            }
          } catch {
            // ignore non-critical local cache failure
          }
        }
        added.push({
          id: prepared.id,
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
        setPendingAttachments((prev) => [...prev, ...added].slice(0, MAX_ATTACHMENTS));
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Impossible de préparer ce fichier.');
    } finally {
      setProcessingFile(false);
    }
  };

  const handleSelectFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    await processIncomingFiles(files);
  };

  const handleComposerPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const pastedFiles = extractFilesFromClipboard(e.clipboardData);
    if (pastedFiles.length === 0) return;
    // Si le presse-papiers contient uniquement des images/fichiers (pas de texte utile), bloquer le collage brut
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

  const handleSend = async (overridePrompt?: string) => {
    if (isDictating) stopDictation();
    const text = (overridePrompt ?? input).trim();
    const attsToSend = overridePrompt ? [] : pendingAttachments;

    if ((!text && attsToSend.length === 0) || processingFile) return;

    const currentScope = getAiScopeState<MaintAiConversation, MaintAiChatMessage>(scopeKey);
    const existingActiveKey = currentScope.activeConvKey;
    if (existingActiveKey && currentScope.runningByConv[existingActiveKey]) return;

    if (countWords(text) > MAX_WORDS) {
      setErrorMsg(`Votre message dépasse la limite de ${MAX_WORDS} mots.`);
      return;
    }

    const activeRunModelPre = selectorModels.find((m) => m.id === selectedModelId || m.model_id === selectedModelId);
    if (activeRunModelPre?.paid_credits_only && purchasedCredits <= 0) {
      setPaidCreditsAlert({
        open: true,
        modelName: activeRunModelPre.name,
        message: `Le modèle « ${activeRunModelPre.name} » est réservé aux crédits IA payants. Rechargez votre compte pour l'utiliser.`,
      });
      return;
    }

    const targetConvKey = existingActiveKey || createDraftConvKey();
    const serverConvIdForApi = isDraftConvKey(targetConvKey) ? undefined : targetConvKey;
    const liveLabel = resolveHonestThinkingLabel(text, attsToSend, webSearchEnabled);
    const draftTitle = (text || attsToSend[0]?.name || 'Nouvelle discussion').slice(0, 72);

    if (!overridePrompt) {
      setInput('');
      setPendingAttachments([]);
    }
    setErrorMsg(null);
    setInsufficientCredits(false);

    const tempUserId = `tmp_u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const optimisticUser: MaintAiChatMessage = {
      id: tempUserId,
      conversationId: serverConvIdForApi || targetConvKey,
      role: 'user',
      content: text || `Document importé : ${attsToSend.map((a) => a.name).join(', ')}`,
      modelId: selectedModelId,
      modelLabel: activeModelLabel,
      provider: '',
      sources: [],
      webSources: [],
      attachments: attsToSend.map((a) => ({
        name: a.name,
        kind: a.kind,
        mimeType: a.mimeType,
        sizeBytes: a.sizeBytes,
      })),
      proposedActions: [],
      draft: null,
      dataLimits: [],
      uncertainty: 'FAIBLE',
      blockedBySafety: false,
      tokensUsed: 0,
      creditsUsed: 0,
      createdAt: new Date().toISOString(),
    };

    updateAiScopeState<MaintAiConversation, MaintAiChatMessage>(scopeKey, (prev) => ({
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

    const runModelId = selectedModelId || undefined;
    const activeRunModel = selectorModels.find((m) => m.id === runModelId || m.model_id === runModelId);
    const runPowerLevel: AiPowerLevel = activeRunModel?.supports_power_levels ? powerLevel : 'standard';
    const runLanguage = selectedLanguage;
    const runWebSearch = webSearchEnabled;

    // Exécution détachée avec streaming temps réel mot-par-mot : continue même si on change de menu ou de conversation
    const tempStreamId = `stream_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    let streamedAccum = '';

    void (async () => {
      try {
        const res = await MaintProAPI.askLia(
          {
            prompt: text,
            conversationId: serverConvIdForApi,
            modelId: runModelId,
            powerLevel: runPowerLevel,
            language: runLanguage,
            webSearch: runWebSearch,
            attachments: attsToSend.map((a) => ({
              name: a.name,
              kind: a.kind,
              mimeType: a.mimeType,
              sizeBytes: a.sizeBytes,
              dataUrl: a.dataUrl,
              textContent: a.textContent,
              documentImages: a.documentImages,
              videoFrames: a.videoFrames,
              audioDataUrl: a.audioDataUrl,
              audioMimeType: a.audioMimeType,
            })),
          },
          {
            onStatus: (st) => {
              if (!st?.label) return;
              updateAiScopeState<MaintAiConversation, MaintAiChatMessage>(scopeKey, (prev) => {
                const existingRun = prev.runningByConv[targetConvKey];
                if (!existingRun) return prev;
                return {
                  ...prev,
                  runningByConv: {
                    ...prev.runningByConv,
                    [targetConvKey]: { ...existingRun, label: st.label! },
                  },
                };
              });
            },
            onStreamDelta: (chunk) => {
              if (!chunk) return;
              streamedAccum += chunk;
              const liveText = streamedAccum;
              updateAiScopeState<MaintAiConversation, MaintAiChatMessage>(scopeKey, (prev) => {
                const list = prev.messagesByConv[targetConvKey] || [];
                const idx = list.findIndex((m) => m.id === tempStreamId);
                let nextList: MaintAiChatMessage[];
                if (idx >= 0) {
                  nextList = list.map((m) => (m.id === tempStreamId ? { ...m, content: liveText } : m));
                } else {
                  const streamingMsg: MaintAiChatMessage = {
                    id: tempStreamId,
                    conversationId: serverConvIdForApi || 'draft',
                    role: 'assistant',
                    content: liveText,
                    modelId: runModelId || '',
                    modelLabel: activeModelLabel,
                    provider: '',
                    sources: [],
                    webSources: [],
                    proposedActions: [],
                    followUpQuestions: [],
                    draft: null,
                    dataLimits: [],
                    uncertainty: 'FAIBLE',
                    blockedBySafety: false,
                    tokensUsed: 0,
                    creditsUsed: 0,
                    createdAt: new Date().toISOString(),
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

        const resolvedConvId = res.conversationId || serverConvIdForApi;
        const resolvedTitle = res.conversationTitle || draftTitle;

        const finalUserMsg: MaintAiChatMessage = res.userMessage || {
          ...optimisticUser,
          conversationId: resolvedConvId || 'conv',
        };
        const finalAiMsg: MaintAiChatMessage = res.assistantMessage
          ? {
              ...res.assistantMessage,
              toolTraces: res.toolTraces || res.assistantMessage.toolTraces || [],
              truncated: Boolean(res.truncated || res.assistantMessage.truncated),
            }
          : {
              id: `ai_${Date.now()}`,
              conversationId: resolvedConvId || 'conv',
              role: 'assistant',
              content: res.answer,
              modelId: res.modelId || runModelId || '',
              modelLabel: res.modelLabel || activeModelLabel,
              provider: res.provider || '',
              sources: res.sources || [],
              webSources: res.webSources || [],
              proposedActions: res.proposedActions || [],
              toolTraces: res.toolTraces || [],
              followUpQuestions: res.followUpQuestions || [],
              draft: null,
              dataLimits: [],
              uncertainty: 'FAIBLE',
              blockedBySafety: Boolean(res.blockedBySafety),
              tokensUsed: Number(res.tokensUsed || 0),
              creditsUsed: Number(res.creditsUsed || 0),
              truncated: Boolean(res.truncated),
              createdAt: new Date().toISOString(),
            };

        if (resolvedConvId && isDraftConvKey(targetConvKey)) {
          migrateDraftConvKey<MaintAiConversation, MaintAiChatMessage>(scopeKey, targetConvKey, resolvedConvId);
        }
        const finalKey = resolvedConvId || targetConvKey;

        updateAiScopeState<MaintAiConversation, MaintAiChatMessage>(scopeKey, (prev) => {
          const prevMsgs = prev.messagesByConv[finalKey] || [];
          const nextMsgs = [
            ...prevMsgs.filter((m) => m.id !== tempUserId && m.id !== tempStreamId),
            finalUserMsg,
            finalAiMsg,
          ];
          const nextRunning = { ...prev.runningByConv };
          delete nextRunning[finalKey];
          delete nextRunning[targetConvKey];

          let nextConvs = prev.conversations;
          if (resolvedConvId) {
            const exists = prev.conversations.find((c) => c.id === resolvedConvId);
            const nowIso = new Date().toISOString();
            const updatedItem: MaintAiConversation = exists
              ? {
                  ...exists,
                  title: resolvedTitle,
                  messageCount: exists.messageCount + 2,
                  updatedAt: nowIso,
                }
              : {
                  id: resolvedConvId,
                  title: resolvedTitle,
                  modelId: res.modelId || runModelId || '',
                  messageCount: 2,
                  createdAt: nowIso,
                  updatedAt: nowIso,
                };
            nextConvs = [updatedItem, ...prev.conversations.filter((c) => c.id !== resolvedConvId)];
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
          try {
            window.dispatchEvent(
              new CustomEvent('studycloud_user_credits_updated', {
                detail: {
                  credits_deducted: Number(res.creditsUsed || 0),
                  remaining_balance: Number(res.creditsRemaining),
                  tokens_consumed: Number(res.tokensUsed || 0),
                },
              })
            );
          } catch {}
        }

        onStorageChanged?.();
      } catch (err: any) {
        const isCreditErr =
          err instanceof MaintProApiError &&
          (err.status === 402 ||
            err.code === 'INSUFFICIENT_AI_CREDITS' ||
            err.code === 'BILLING_AI_BLOCKED');

        updateAiScopeState<MaintAiConversation, MaintAiChatMessage>(scopeKey, (prev) => {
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
                message: err?.message || 'Impossible de joindre Agent Delmas pour le moment.',
                isInsufficientCredits: isCreditErr,
                isBillingBlocked: err?.code === 'BILLING_AI_BLOCKED',
              },
            },
          };
        });

        if (err instanceof MaintProApiError && err.code === 'PURCHASED_CREDITS_REQUIRED') {
          setPaidCreditsAlert({
            open: true,
            modelName: activeModelLabel,
            message:
              err.message ||
              `Le modèle « ${activeModelLabel} » nécessite des crédits IA payants. Rechargez votre compte pour l'utiliser.`,
          });
        }
        if (isCreditErr && (err.status === 402 || err.code === 'INSUFFICIENT_AI_CREDITS')) {
          try {
            window.dispatchEvent(
              new CustomEvent('studycloud_insufficient_credits', {
                detail: { balance: err.payload?.creditsBalance ?? 0 },
              })
            );
          } catch {}
        }
      }
    })();
  };

  const handleAcceptActions = async (msgId: string, actions: MaintAiProposedAction[]) => {
    if (executingMsgId || actions.length === 0) return;
    const convKeyAtStart = getAiScopeState<MaintAiConversation, MaintAiChatMessage>(scopeKey).activeConvKey;
    setExecutingMsgId(msgId);
    try {
      const results = await onExecuteActions(actions, { ...recentAttachmentsRef.current });
      const okItems = results.filter((r) => r.ok);
      const failItems = results.filter((r) => !r.ok);
      if (okItems.length > 0) {
        onToast?.(`${okItems.length} action(s) enregistrée(s) avec succès.`);
      }

      const summaryLines = results
        .map((r) => {
          const matchedAct = actions.find((a) => a.id === r.actionId);
          const unmappedNote =
            r.unmappedFields && r.unmappedFields.length > 0
              ? ` (données sans colonne correspondante : ${r.unmappedFields.join(', ')})`
              : '';
          return `- [${r.ok ? 'Enregistré' : 'Échec'}] ${r.detail || matchedAct?.label || 'Action'}${unmappedNote}`;
        })
        .join('\n');

      const hasUnmapped = results.some((r) => (r.unmappedFields?.length || 0) > 0);
      const replyContent =
        failItems.length === 0
          ? `Vos modifications ont bien été enregistrées :\n\n${summaryLines}${
              hasUnmapped
                ? '\n\nCertaines données n’avaient pas de colonne exacte dans le tableau — indiquez-moi où les placer ou si je dois créer une colonne dédiée.'
                : ''
            }\n\nSi vous remarquez une erreur ou un ajustement à faire, dites-le-moi directement.`
          : okItems.length > 0
          ? `Une partie des modifications a été enregistrée (${okItems.length}/${results.length}) :\n\n${summaryLines}\n\nSouhaitez-vous que je complète ou corrige les éléments restants ?`
          : `Aucune modification n’a pu être enregistrée :\n\n${summaryLines}\n\nSouhaitez-vous réessayer ou ajuster les détails ?`;

      const followUpQuestions = hasUnmapped
        ? [
            'Créer les colonnes manquantes et compléter ces données',
            'Corriger une ligne que tu viens d’enregistrer',
            'Afficher le tableau mis à jour',
          ]
        : [
            'Corriger un détail sur ce que tu viens d’enregistrer',
            'Voir l’état actualisé de mes interventions',
            'Afficher les statistiques et graphiques de l’atelier',
          ];

      const execStatus: 'applied' | 'partial' | 'failed' =
        failItems.length === 0 ? 'applied' : okItems.length > 0 ? 'partial' : 'failed';

      const followUpMsg: MaintAiChatMessage = {
        id: `ai_confirm_${Date.now()}`,
        conversationId: convKeyAtStart || 'conv',
        role: 'assistant',
        content: replyContent,
        modelId: selectedModelId,
        modelLabel: activeModelLabel,
        provider: '',
        sources: [],
        webSources: [],
        proposedActions: [],
        followUpQuestions,
        draft: null,
        dataLimits: [],
        uncertainty: 'FAIBLE',
        blockedBySafety: false,
        tokensUsed: 0,
        creditsUsed: 0,
        createdAt: new Date().toISOString(),
      };
      updateAiScopeState<MaintAiConversation, MaintAiChatMessage>(scopeKey, (prev) => {
        const key = convKeyAtStart || prev.activeConvKey;
        return {
          ...prev,
          actionStatesByMsg: { ...prev.actionStatesByMsg, [msgId]: results },
          messagesByConv: key
            ? { ...prev.messagesByConv, [key]: [...(prev.messagesByConv[key] || []), followUpMsg] }
            : prev.messagesByConv,
        };
      });
      scrollToBottom(true);

      // Persister la trace exacte d'exécution dans D1 pour qu'Agent Delmas garde la mémoire complète au tour suivant
      if (convKeyAtStart && !isDraftConvKey(convKeyAtStart)) {
        void MaintProAPI.logAiActionExecution(convKeyAtStart, {
          status: execStatus,
          sourceMessageId: msgId,
          replyContent,
          modelId: selectedModelId,
          modelLabel: activeModelLabel,
          followUpQuestions,
          items: results.map((r) => {
            const matchedAct = actions.find((a) => a.id === r.actionId);
            return {
              actionId: r.actionId,
              type: r.type || matchedAct?.type || '',
              label: r.label || matchedAct?.label || 'Action',
              ok: r.ok,
              detail: r.detail,
              targetSection: r.targetSection || matchedAct?.targetSection,
              sheetName: r.sheetName,
              rowNumbers: r.rowNumbers,
              entityRef: r.entityRef,
              unmappedFields: r.unmappedFields,
            };
          }),
        }).catch(() => {});
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Erreur lors de l’enregistrement des actions.');
    } finally {
      setExecutingMsgId(null);
    }
  };

  const handleRejectActions = (msgId: string) => {
    const convKeyAtReject = getAiScopeState<MaintAiConversation, MaintAiChatMessage>(scopeKey).activeConvKey;
    const cancelContent =
      'Votre action a été annulée — aucune modification n’a été appliquée.\n\nQue souhaitez-vous ajuster ou faire à la place ?';
    const cancelFollowUps = [
      'Modifier les détails de cette proposition',
      'Consulter mes équipements et pannes en cours',
      'Vérifier les pièces en stock au magasin',
    ];
    const cancelMsg: MaintAiChatMessage = {
      id: `ai_cancel_${Date.now()}`,
      conversationId: convKeyAtReject || activeConvId || 'conv',
      role: 'assistant',
      content: cancelContent,
      modelId: selectedModelId,
      modelLabel: activeModelLabel,
      provider: '',
      sources: [],
      webSources: [],
      proposedActions: [],
      followUpQuestions: cancelFollowUps,
      draft: null,
      dataLimits: [],
      uncertainty: 'FAIBLE',
      blockedBySafety: false,
      tokensUsed: 0,
      creditsUsed: 0,
      createdAt: new Date().toISOString(),
    };
    updateAiScopeState<MaintAiConversation, MaintAiChatMessage>(scopeKey, (prev) => {
      const key = prev.activeConvKey;
      return {
        ...prev,
        dismissedActionsByMsg: { ...prev.dismissedActionsByMsg, [msgId]: true },
        messagesByConv: key
          ? { ...prev.messagesByConv, [key]: [...(prev.messagesByConv[key] || []), cancelMsg] }
          : prev.messagesByConv,
      };
    });
    scrollToBottom(true);

    if (convKeyAtReject && !isDraftConvKey(convKeyAtReject)) {
      const targetMsg = messages.find((m) => m.id === msgId);
      const cancelledActs = targetMsg?.proposedActions || [];
      void MaintProAPI.logAiActionExecution(convKeyAtReject, {
        status: 'cancelled',
        sourceMessageId: msgId,
        replyContent: cancelContent,
        modelId: selectedModelId,
        modelLabel: activeModelLabel,
        followUpQuestions: cancelFollowUps,
        items: cancelledActs.slice(0, 15).map((a) => ({
          actionId: a.id,
          type: a.type,
          label: a.label,
          ok: false,
          detail: 'Annulée par l’utilisateur',
          targetSection: a.targetSection,
        })),
      }).catch(() => {});
    }
  };

  const handleCopy = (id: string, content: string) => {
    try {
      void navigator.clipboard.writeText(content);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1800);
    } catch {}
  };

  const runningDraftItems = useMemo<MaintAiConversation[]>(() => {
    return Object.values(scopeState.runningByConv)
      .filter((t) => isDraftConvKey(t.convKey))
      .map((t) => ({
        id: t.convKey,
        title: t.draftTitle,
        modelId: selectedModelId,
        messageCount: (scopeState.messagesByConv[t.convKey] || []).length,
        createdAt: new Date(t.startedAt).toISOString(),
        updatedAt: new Date(t.startedAt).toISOString(),
      }));
  }, [scopeState.runningByConv, scopeState.messagesByConv, selectedModelId]);

  const filteredConversations = useMemo(() => {
    const merged = [...runningDraftItems, ...conversations];
    const q = searchConv.trim().toLowerCase();
    if (!q) return merged;
    return merged.filter((c) => c.title.toLowerCase().includes(q));
  }, [runningDraftItems, conversations, searchConv]);

  const activeModel = useMemo(
    () =>
      models.find((m) => m.model_id === selectedModelId || m.id === selectedModelId) ||
      models.find((m) => m.is_default === 1) ||
      models[0] ||
      null,
    [models, selectedModelId]
  );
  const activeModelLabel = activeModel?.nickname || activeModel?.name || 'Agent Delmas';

  const activeConversation = useMemo(
    () =>
      runningDraftItems.find((c) => c.id === activeConvId) ||
      conversations.find((c) => c.id === activeConvId) ||
      null,
    [runningDraftItems, conversations, activeConvId]
  );

  return (
    <div ref={chatRootRef} className="w-full h-full flex overflow-hidden relative bg-white dark:bg-[#141E27]">
      {/* =================================================================== */}
      {/* 1. HISTORIQUE DES DISCUSSIONS (REPLIABLE)                           */}
      {/* =================================================================== */}
      {historyOpen && (
        <aside className="absolute lg:static inset-y-0 left-0 z-30 w-[264px] max-w-[84vw] shrink-0 bg-slate-50 dark:bg-[#18222D] border-r border-slate-200 dark:border-[#293746] flex flex-col shadow-xl lg:shadow-none">
          <div className="px-3 py-3 border-b border-slate-200 dark:border-[#293746] flex items-center justify-between gap-2">
            <span className="text-xs font-bold tracking-tight text-slate-700 dark:text-[#E7EDF2]">
              Discussions ({conversations.length})
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleNewConversation}
                title="Nouvelle discussion"
                className="h-7 px-2 rounded-md bg-[#2457D6] hover:bg-[#1D46B3] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Nouvelle</span>
              </button>
              <button
                type="button"
                onClick={() => setHistoryOpen(false)}
                className="lg:hidden w-7 h-7 rounded-md border border-slate-200 dark:border-[#293746] flex items-center justify-center text-slate-500 cursor-pointer"
                aria-label="Fermer l’historique"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="px-2.5 py-2 border-b border-slate-200 dark:border-[#293746]">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchConv}
                onChange={(e) => setSearchConv(e.target.value)}
                placeholder="Rechercher..."
                className="w-full h-8 pl-8 pr-2.5 rounded-md border border-slate-200 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs outline-none focus:border-[#2457D6]"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            {loadingInit ? (
              <div className="py-10 flex items-center justify-center text-slate-400 text-xs gap-2">
                <AiBreathingLoader size="sm" tone="blue" />
                <span>Chargement…</span>
              </div>
            ) : filteredConversations.length === 0 ? (
              <div className="py-10 px-3 text-center text-xs text-slate-500 dark:text-[#7E94A6]">
                {searchConv ? 'Aucune discussion trouvée.' : 'Vos échanges apparaîtront ici.'}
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
                    className={`group rounded-md border transition-colors ${
                      isActive
                        ? 'bg-[#EFF4FF] dark:bg-[#223344] border-[#2457D6]/35 dark:border-blue-500/35'
                        : 'border-transparent hover:bg-slate-200/60 dark:hover:bg-[#1F2C39]'
                    }`}
                  >
                    {isRenaming ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void handleSaveRename(conv.id);
                        }}
                        className="p-1.5 flex items-center gap-1"
                      >
                        <input
                          type="text"
                          value={renameValue}
                          onChange={(e) => setRenameValue(e.target.value)}
                          autoFocus
                          className="flex-1 min-w-0 h-7 px-2 rounded border border-[#2457D6] bg-white dark:bg-[#141E27] text-xs outline-none"
                        />
                        <button
                          type="submit"
                          className="w-6 h-6 rounded bg-[#2457D6] text-white flex items-center justify-center shrink-0 cursor-pointer"
                        >
                          <Check className="w-3 h-3" />
                        </button>
                      </form>
                    ) : (
                      <div className="flex items-center gap-1.5 px-2.5 py-2">
                        <button
                          type="button"
                          onClick={() => void openConversation(conv.id)}
                          className="flex-1 min-w-0 text-left cursor-pointer"
                        >
                          <div className="flex items-center gap-1.5">
                            {isConvRunning ? (
                              <AiBreathingLoader size="sm" tone="blue" />
                            ) : (
                              <MessageSquare className="w-3.5 h-3.5 text-[#2457D6] dark:text-blue-400 shrink-0" />
                            )}
                            <span className="text-xs font-semibold truncate">{conv.title}</span>
                          </div>
                          <div className="text-[10.5px] text-slate-500 dark:text-[#7E94A6] mt-0.5 truncate">
                            {isConvRunning
                              ? scopeState.runningByConv[conv.id]?.label || 'En cours…'
                              : formatShortDate(conv.updatedAt)}
                          </div>
                        </button>
                        {!isDraft && (
                          <div className="flex items-center gap-0.5 opacity-80 lg:opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setRenamingId(conv.id);
                                setRenameValue(conv.title);
                              }}
                              title="Renommer"
                              className="w-6 h-6 rounded hover:bg-slate-200 dark:hover:bg-[#2A3B4C] text-slate-500 hover:text-slate-800 dark:hover:text-white flex items-center justify-center cursor-pointer"
                            >
                              <Edit3 className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteConversation(conv.id)}
                              title="Supprimer"
                              className="w-6 h-6 rounded hover:bg-red-100 dark:hover:bg-red-500/20 text-slate-500 hover:text-red-600 dark:hover:text-red-400 flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {conversations.length > 0 && (
            <div className="p-2.5 border-t border-slate-200 dark:border-[#293746]">
              {confirmClearAll ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleClearAllConversations()}
                    className="flex-1 h-7 px-2 rounded-md bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold cursor-pointer"
                  >
                    Confirmer
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(false)}
                    className="h-7 px-2 rounded-md border border-slate-300 dark:border-[#293746] text-[11px] cursor-pointer"
                  >
                    Annuler
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(true)}
                  className="w-full h-8 px-2.5 rounded-md border border-slate-200 dark:border-[#293746] hover:border-red-300 dark:hover:border-red-800 text-[11.5px] font-medium text-slate-600 dark:text-[#9AAAB6] hover:text-red-600 dark:hover:text-red-400 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Tout supprimer</span>
                </button>
              )}
            </div>
          )}
        </aside>
      )}

      {/* =================================================================== */}
      {/* 2. ZONE DE DISCUSSION PRINCIPALE — AÉRÉE, STYLE MENU CRÉATION       */}
      {/* =================================================================== */}
      <div className="flex-1 min-w-0 h-full flex flex-col overflow-hidden">
        {/* Barre supérieure épurée (zéro surcharge, alignée sur une seule ligne même sur téléphone) */}
        <div className="shrink-0 h-12 sm:h-13 px-2 sm:px-6 border-b border-slate-200/80 dark:border-[#293746] flex items-center justify-between gap-1.5 sm:gap-4 flex-nowrap">
          <div className="flex items-center gap-1.5 sm:gap-3 min-w-0 shrink">
            <button
              type="button"
              onClick={() => setHistoryOpen((v) => !v)}
              title={historyOpen ? 'Masquer l’historique' : 'Afficher les discussions'}
              className="w-7 h-7 sm:w-8 sm:h-8 rounded-md border border-slate-200 dark:border-[#293746] hover:bg-slate-100 dark:hover:bg-[#223241] flex items-center justify-center text-slate-600 dark:text-[#9AAAB6] shrink-0 cursor-pointer"
            >
              {historyOpen ? <PanelLeftClose className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> : <PanelLeftOpen className="w-3.5 h-3.5 sm:w-4 sm:h-4" />}
            </button>
            <div className="shrink-0 flex items-center">
              <DelmasRobot size={22} variant="blue" floating />
            </div>
            <span className="hidden md:inline text-sm font-bold tracking-tight truncate text-slate-900 dark:text-white">
              {activeConversation ? activeConversation.title : activeModelLabel}
            </span>
          </div>

          <div className="flex items-center gap-1 sm:gap-2 shrink-0 flex-nowrap min-w-0">
            {/* Sélecteur unifié multi-modèles & niveaux de puissance directement dans l'en-tête */}
            <AiModelPowerSelector
              models={selectorModels}
              selectedModelId={selectedModelId}
              powerLevel={powerLevel}
              hasPurchasedCredits={purchasedCredits > 0}
              disabled={sending}
              direction="down"
              align="right"
              theme="adaptive"
              compact
              fallbackLabel={activeModelLabel}
              onSelectModel={(model, nextPower) => {
                const starredId = getStarredDefaultModel(selectorModels)?.model_id || null;
                setSelectedModelId(model.model_id || model.id);
                setPowerLevel(nextPower);
                saveAppAiSelection('maintpro', model.model_id || model.id, nextPower, starredId);
              }}
              onSelectPowerLevel={(level) => {
                const starredId = getStarredDefaultModel(selectorModels)?.model_id || null;
                setPowerLevel(level);
                saveAppAiSelection('maintpro', selectedModelId, level, starredId);
              }}
              onRequirePaidCredits={(model) => {
                setPaidCreditsAlert({
                  open: true,
                  modelName: model.name,
                  message: `Le modèle « ${model.name} » est réservé aux crédits IA payants. Rechargez votre compte pour l'utiliser.`,
                });
              }}
            />

            {/* Sélecteur de langue compact */}
            <div
              className="inline-flex items-center h-7 sm:h-8 px-1 sm:px-2 rounded-md border border-slate-200 dark:border-[#293746] bg-slate-50 dark:bg-[#1B2632] gap-0.5 sm:gap-1 shrink-0"
              title="Langue de réponse de l’assistant"
            >
              <Languages className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#2457D6] dark:text-blue-400 shrink-0" />
              <select
                value={selectedLanguage}
                onChange={(e) => setSelectedLanguage(e.target.value)}
                aria-label="Choisir la langue de réponse"
                className="bg-transparent text-[10.5px] sm:text-xs font-semibold text-slate-700 dark:text-[#E7EDF2] outline-none cursor-pointer pr-0.5 max-w-[54px] sm:max-w-none"
              >
                {AI_LANGUAGE_OPTIONS.map((opt) => (
                  <option
                    key={opt.code}
                    value={opt.code}
                    className="bg-white dark:bg-[#1B2632] text-slate-900 dark:text-[#E7EDF2]"
                  >
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={handleNewConversation}
              title="Nouvelle discussion"
              className="h-7 sm:h-8 px-1.5 sm:px-3 rounded-md border border-slate-200 dark:border-[#293746] hover:bg-slate-100 dark:hover:bg-[#223241] text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Nouvelle</span>
            </button>
          </div>
        </div>

        {/* Flux des messages : réponses IA écrites directement sur le fond, sans boîte entourée */}
        <div
          ref={scrollContainerRef}
          data-ai-chat-scroll="true"
          onScroll={handleMessagesScroll}
          className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-8 py-5 sm:py-6"
          style={keyboardOffset > 0 ? { paddingBottom: `${keyboardOffset + 24}px` } : undefined}
        >
          {loadingMsgs ? (
            <div className="h-full flex items-center justify-center text-sm text-slate-500 gap-2.5">
              <AiBreathingLoader size="md" tone="blue" />
              <span>Ouverture de la discussion…</span>
            </div>
          ) : messages.length === 0 ? (
            <div className="max-w-2xl mx-auto py-3 sm:py-16 text-center space-y-3.5 sm:space-y-7">
              <div className="flex flex-col items-center gap-2 sm:gap-4">
                <div className="scale-75 sm:scale-100 -my-2 sm:my-0">
                  <DelmasRobot size={62} variant="blue" floating />
                </div>
                <div className="space-y-1 sm:space-y-2">
                  <h2 className="text-base sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                    {activeModelLabel}
                  </h2>
                  <p className="text-[11px] sm:text-sm text-slate-500 dark:text-[#9AAAB6] max-w-md mx-auto leading-snug sm:leading-relaxed line-clamp-2 sm:line-clamp-none">
                    Votre assistant technique StudyCloud Maintenance. Posez une question, parlez au micro, importez un devis ou une fiche, ou demandez un tableau et des graphiques.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5 sm:gap-3 text-left">
                {STARTER_SUGGESTIONS.map((s) => (
                  <button
                    key={s.label}
                    type="button"
                    onClick={() => void handleSend(s.prompt)}
                    className="px-2.5 py-2 sm:p-4 rounded-lg sm:rounded-xl border border-slate-200 dark:border-[#293746] bg-slate-50/60 dark:bg-[#1B2632]/70 hover:border-[#2457D6] dark:hover:border-blue-400 transition-colors cursor-pointer space-y-0 sm:space-y-1"
                  >
                    <div className="text-[11px] sm:text-[13px] font-bold leading-tight text-slate-800 dark:text-[#E7EDF2] line-clamp-2 sm:line-clamp-none">{s.label}</div>
                    <div className="hidden sm:block text-xs text-slate-500 dark:text-[#9AAAB6] line-clamp-2 leading-relaxed">
                      {s.prompt}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="max-w-3xl mx-auto space-y-8 pb-4">
              {messages.map((msg) => {
                const isUser = msg.role === 'user';
                if (isUser) {
                  return (
                    <div key={msg.id} className="flex justify-end">
                      <CollapsibleUserBubble content={msg.content} attachments={msg.attachments} />
                    </div>
                  );
                }

                const proposed = msg.proposedActions || [];
                const execResults = actionResultsByMsg[msg.id];
                const isDismissed = Boolean(dismissedActionsByMsg[msg.id]);

                return (
                  <div key={msg.id} className="space-y-2.5">
                    {/* En-tête épuré : Robot bleu + Agent Delmas SEULEMENT */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <DelmasRobot size={24} variant="blue" />
                        <span className="text-sm font-bold text-slate-900 dark:text-white">
                          {msg.modelLabel || activeModelLabel}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopy(msg.id, msg.content)}
                        className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer transition-colors"
                      >
                        {copiedId === msg.id ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                            <span>Copié</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copier</span>
                          </>
                        )}
                      </button>
                    </div>

                    {/* Texte de réponse écrit directement sur le fond (AUCUN cadre entouré) */}
                    <div className="pl-0 sm:pl-8 space-y-4">
                      <MaintAiRichContent
                        content={msg.content}
                        isSafetyBlocked={msg.blockedBySafety}
                      />

                      {/* Sources Internet si une recherche web a été effectuée */}
                      {msg.webSources && msg.webSources.length > 0 && (
                        <div className="pt-2 space-y-1.5">
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-[#9AAAB6]">
                            <Globe className="w-3.5 h-3.5 text-[#2457D6] dark:text-blue-400" />
                            <span>Sources Internet consultées</span>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {msg.webSources.map((ws, wi) => (
                              <a
                                key={wi}
                                href={ws.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-200 dark:border-[#293746] bg-slate-50 dark:bg-[#1B2632] hover:border-[#2457D6] text-xs text-slate-700 dark:text-[#C6D4DF] max-w-[280px]"
                              >
                                <span className="truncate">{ws.title}</span>
                                <ExternalLink className="w-3 h-3 shrink-0 text-[#2457D6] dark:text-blue-400" />
                              </a>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Proposition d'actions avec accord explicite et sélection unitaire */}
                      {proposed.length > 0 && !isDismissed && (() => {
                        const uncheckedMap = uncheckedActionIdsByMsg[msg.id] || {};
                        const selectedActions = proposed.filter((a) => !uncheckedMap[a.id]);
                        const selectedCount = selectedActions.length;
                        const isMulti = proposed.length > 1;
                        const isActionDestructive = (a: { type: string; destructive?: boolean }) =>
                          Boolean(a.destructive) || a.type.startsWith('DELETE_') || a.type === 'CLEAR_DAY_TASKS';
                        const hasDestructive = proposed.some(isActionDestructive);
                        const hasSelectedDestructive = selectedActions.some(isActionDestructive);

                        const toggleActionCheck = (actionId: string) => {
                          setUncheckedActionIdsByMsg((prev) => {
                            const cur = prev[msg.id] || {};
                            return {
                              ...prev,
                              [msg.id]: { ...cur, [actionId]: !cur[actionId] },
                            };
                          });
                        };

                        return (
                          <div
                            className={`rounded-xl border p-4 space-y-3 ${
                              hasDestructive
                                ? 'border-rose-400/50 dark:border-rose-500/45 bg-rose-50/75 dark:bg-rose-950/25'
                                : 'border-[#2457D6]/30 dark:border-blue-500/35 bg-blue-50/60 dark:bg-[#1B2A3C]'
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span
                                className={`inline-flex items-center gap-1.5 text-[13px] font-bold ${
                                  hasDestructive
                                    ? 'text-rose-700 dark:text-rose-300'
                                    : 'text-[#1D46B3] dark:text-blue-300'
                                }`}
                              >
                                {hasDestructive && <AlertTriangle className="w-4 h-4 shrink-0" />}
                                <span>
                                  {hasDestructive
                                    ? `Confirmation de suppression (${proposed.length} action${proposed.length > 1 ? 's' : ''})`
                                    : `Proposition d’actions (${proposed.length} action${proposed.length > 1 ? 's' : ''})`}
                                </span>
                              </span>
                              {!execResults && isMulti && (
                                <span
                                  className={`text-[11px] font-semibold ${
                                    hasDestructive
                                      ? 'text-rose-700/80 dark:text-rose-200/80'
                                      : 'text-slate-600 dark:text-blue-200/80'
                                  }`}
                                >
                                  {selectedCount}/{proposed.length} sélectionnée{selectedCount > 1 ? 's' : ''}
                                </span>
                              )}
                            </div>

                            <div className="space-y-2">
                              {proposed.map((act) => {
                                const resItem = execResults?.find((r) => r.actionId === act.id);
                                const isChecked = !uncheckedMap[act.id];
                                const wasSkipped = Boolean(execResults) && !resItem;
                                const actDestructive = isActionDestructive(act);

                                return (
                                  <div
                                    key={act.id}
                                    className={`p-2.5 rounded-lg border flex items-start justify-between gap-3 transition-opacity ${
                                      wasSkipped || (!execResults && !isChecked)
                                        ? 'bg-white/50 dark:bg-[#141E27]/50 border-slate-200/60 dark:border-[#293746]/60 opacity-60'
                                        : actDestructive
                                        ? 'bg-white/95 dark:bg-[#1E151B] border-rose-300/80 dark:border-rose-500/40'
                                        : 'bg-white/95 dark:bg-[#141E27] border-slate-200/80 dark:border-[#293746]'
                                    }`}
                                  >
                                    <div className="flex items-start gap-2.5 min-w-0">
                                      {!execResults && isMulti && (
                                        <button
                                          type="button"
                                          onClick={() => toggleActionCheck(act.id)}
                                          disabled={executingMsgId === msg.id}
                                          aria-label={isChecked ? 'Désélectionner cette action' : 'Sélectionner cette action'}
                                          className={`mt-0.5 w-4.5 h-4.5 rounded border flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                                            isChecked
                                              ? actDestructive
                                                ? 'bg-rose-600 border-rose-600 text-white'
                                                : 'bg-[#2457D6] border-[#2457D6] text-white'
                                              : 'bg-white dark:bg-[#1B2632] border-slate-300 dark:border-[#3A4D60]'
                                          }`}
                                        >
                                          {isChecked && <Check className="w-3 h-3 stroke-[2.8]" />}
                                        </button>
                                      )}
                                      <div className="min-w-0 space-y-0.5">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          {actDestructive && (
                                            <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950/70 border border-rose-300/80 dark:border-rose-500/50 text-[10px] font-bold uppercase tracking-wide text-rose-700 dark:text-rose-300">
                                              Suppression définitive
                                            </span>
                                          )}
                                          {act.category && (
                                            <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#223244] text-[10px] font-bold uppercase tracking-wide text-slate-600 dark:text-blue-200">
                                              {act.category}
                                            </span>
                                          )}
                                          {act.changePreview && (
                                            <span
                                              className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[10.5px] font-semibold ${
                                                actDestructive
                                                  ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-200/80 dark:border-rose-700/50 text-rose-700 dark:text-rose-300'
                                                  : 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200/80 dark:border-emerald-700/50 text-emerald-700 dark:text-emerald-300'
                                              }`}
                                            >
                                              {act.changePreview}
                                            </span>
                                          )}
                                        </div>
                                        <div className="text-[13px] font-semibold text-slate-800 dark:text-[#E7EDF2]">
                                          {act.label}
                                        </div>
                                        <div className="text-xs text-slate-500 dark:text-[#9AAAB6]">
                                          {resItem ? resItem.detail || act.summary : wasSkipped ? 'Ignorée par votre sélection' : act.summary}
                                        </div>
                                      </div>
                                    </div>
                                    {resItem && (
                                      <div className="flex items-center gap-2 shrink-0">
                                        <span
                                          className={`inline-flex items-center gap-1 text-xs font-semibold ${
                                            resItem.ok
                                              ? 'text-emerald-600 dark:text-emerald-400'
                                              : 'text-red-600 dark:text-red-400'
                                          }`}
                                        >
                                          {resItem.ok ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
                                          <span>{resItem.ok ? (actDestructive ? 'Supprimé' : 'Enregistré') : 'Échec'}</span>
                                        </span>
                                        {resItem.ok && onNavigate && resItem.targetSection && (
                                          <button
                                            type="button"
                                            onClick={() => onNavigate(resItem.targetSection!)}
                                            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-slate-200 dark:border-[#293746] text-xs font-semibold text-[#2457D6] dark:text-blue-300 hover:bg-slate-50 dark:hover:bg-[#1B2632] cursor-pointer"
                                          >
                                            <span>Voir</span>
                                            <ArrowRight className="w-3 h-3" />
                                          </button>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>

                            {!execResults && (
                              <div className="space-y-2.5 pt-1">
                                <p
                                  className={`text-[11.5px] font-medium ${
                                    hasSelectedDestructive
                                      ? 'text-rose-700 dark:text-rose-200/90'
                                      : 'text-[#1D46B3] dark:text-blue-200/90'
                                  }`}
                                >
                                  {hasSelectedDestructive
                                    ? 'Attention : cette suppression est définitive. Vérifiez la sélection puis confirmez pour exécuter dans MaintPro.'
                                    : isMulti
                                    ? 'Décochez une ligne si nécessaire, puis confirmez pour exécuter dans MaintPro.'
                                    : 'J’attends votre confirmation pour effectuer cette tâche.'}
                                </p>
                                <div className="flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    disabled={executingMsgId === msg.id || selectedCount === 0}
                                    onClick={() => void handleAcceptActions(msg.id, selectedActions)}
                                    className={`inline-flex items-center gap-1.5 h-9 px-4 rounded-md disabled:opacity-50 text-white text-xs font-semibold cursor-pointer transition-colors ${
                                      hasSelectedDestructive
                                        ? 'bg-rose-600 hover:bg-rose-700'
                                        : 'bg-emerald-600 hover:bg-emerald-700'
                                    }`}
                                  >
                                    {executingMsgId === msg.id ? (
                                      <AiBreathingLoader size="sm" tone="white" />
                                    ) : hasSelectedDestructive ? (
                                      <AlertTriangle className="w-4 h-4" />
                                    ) : (
                                      <CheckCircle2 className="w-4 h-4" />
                                    )}
                                    <span>
                                      {executingMsgId === msg.id
                                        ? 'Exécution en cours…'
                                        : hasSelectedDestructive
                                        ? !isMulti
                                          ? 'Confirmer la suppression'
                                          : `Confirmer la suppression (${selectedCount}/${proposed.length})`
                                        : !isMulti
                                        ? 'Accepter et enregistrer'
                                        : selectedCount === proposed.length
                                        ? `Tout exécuter (${proposed.length})`
                                        : `Exécuter la sélection (${selectedCount}/${proposed.length})`}
                                    </span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={executingMsgId === msg.id}
                                    onClick={() => handleRejectActions(msg.id)}
                                    className="h-9 px-3.5 rounded-md border border-slate-300 dark:border-[#354857] bg-white dark:bg-[#141E27] hover:bg-slate-50 dark:hover:bg-[#1F2C39] text-xs font-semibold text-slate-700 dark:text-[#C6D4DF] cursor-pointer"
                                  >
                                    Refuser
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })()}

                      {/* Bouton Continuer la réponse — affiché STRICTEMENT si la limite de tokens a été atteinte */}
                      {msg.id === messages[messages.length - 1]?.id && Boolean(msg.truncated) && !sending && (
                        <div className="pt-2">
                          <button
                            type="button"
                            onClick={() =>
                              void handleSend(
                                'Continue exactement là où tu t’es arrêté, sans répéter ce que tu as déjà écrit.'
                              )
                            }
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-amber-400/60 dark:border-amber-500/50 bg-amber-50 dark:bg-amber-500/15 hover:bg-amber-100 dark:hover:bg-amber-500/25 text-xs font-bold text-amber-800 dark:text-amber-200 transition-colors cursor-pointer"
                          >
                            <span>Continuer la réponse</span>
                            <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                          </button>
                        </div>
                      )}

                      {/* 2 à 3 questions de suivi cliquables (masquées tant qu'une confirmation d'action est en attente) */}
                      {!(proposed.length > 0 && !execResults && !isDismissed) &&
                        msg.followUpQuestions &&
                        msg.followUpQuestions.length > 0 &&
                        !msg.blockedBySafety && (
                          <div className="pt-2 space-y-2">
                            <div className="text-[11.5px] font-semibold text-slate-500 dark:text-[#9AAAB6]">
                              Questions suggérées pour continuer
                            </div>
                            <div className="flex flex-wrap gap-2">
                              {msg.followUpQuestions.slice(0, 3).map((q, qi) => (
                                <button
                                  key={`${msg.id}_fq_${qi}`}
                                  type="button"
                                  disabled={sending}
                                  onClick={() => void handleSend(q)}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-[#293746] bg-slate-50/80 dark:bg-[#1B2632] hover:border-[#2457D6] dark:hover:border-blue-400 hover:text-[#2457D6] dark:hover:text-blue-300 disabled:opacity-50 text-left text-xs font-medium text-slate-700 dark:text-[#C6D4DF] transition-colors cursor-pointer"
                                >
                                  <span>{q}</span>
                                  <ArrowRight className="w-3 h-3 shrink-0 opacity-70" />
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                    </div>
                  </div>
                );
              })}

              {/* Indicateur d'étape honnête pendant le traitement */}
              {sending && (
                <div className="space-y-2">
                  <div className="flex items-center gap-2.5">
                    <DelmasRobot size={24} variant="blue" floating />
                    <span className="text-sm font-bold text-slate-900 dark:text-white">{activeModelLabel}</span>
                  </div>
                  <div className="pl-0 sm:pl-8 inline-flex items-center gap-2.5 text-sm font-medium text-slate-600 dark:text-[#C6D4DF]">
                    <AiBreathingLoader size="md" tone="blue" />
                    <span>{thinkingLabel}</span>
                  </div>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>
          )}
        </div>

        {/* =================================================================== */}
        {/* 3. CHAMP D'ENVOI FLOTTANT (REMONTE AVEC LE CLAVIER MOBILE, SOLIDE)  */}
        {/* =================================================================== */}
        <div
          data-kb-self-managed="true"
          className={`shrink-0 px-3 sm:px-6 pt-1.5 relative z-30 bg-white dark:bg-[#141E27] ${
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
                className="pointer-events-auto w-8 h-8 rounded-full bg-white dark:bg-[#1B2632] text-slate-700 dark:text-[#E7EDF2] border border-slate-300 dark:border-[#344658] shadow-md hover:bg-[#2457D6] hover:text-white hover:border-[#2457D6] dark:hover:bg-blue-500 dark:hover:border-blue-500 flex items-center justify-center cursor-pointer transition-all active:scale-90"
              >
                <ChevronDown className="w-4 h-4 stroke-[2.5]" />
              </button>
            </div>
          )}

          <div className="max-w-3xl mx-auto space-y-2">
            {(errorMsg || dictationError) && (
              <div className="rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 px-3.5 py-2 text-xs text-red-700 dark:text-red-300 flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>{errorMsg || dictationError}</span>
                </span>
                {insufficientCredits && onOpenAiCredits && (
                  <button
                    type="button"
                    onClick={onOpenAiCredits}
                    className="h-7 px-3 rounded-md bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold cursor-pointer"
                  >
                    Recharger mes crédits
                  </button>
                )}
              </div>
            )}

            {/* Aperçu des images recadrées ou fichiers prêts à envoyer */}
            {pendingAttachments.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {pendingAttachments.map((att) => (
                  <div
                    key={att.id}
                    className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#293746] bg-slate-50 dark:bg-[#1B2632] text-xs"
                  >
                    {att.previewUrl ? (
                      <img
                        src={att.previewUrl}
                        alt={att.name}
                        className="w-8 h-8 rounded object-cover border border-slate-200 dark:border-[#293746]"
                      />
                    ) : (
                      <FileText className="w-4 h-4 text-[#2457D6] dark:text-blue-400 shrink-0" />
                    )}
                    <div className="min-w-0 max-w-[175px]">
                      <div className="font-semibold truncate text-[11.5px]">{att.name}</div>
                      <div className="text-[10px] text-slate-500">
                        {formatCompactSize(att.sizeBytes)}
                        {att.kind === 'audio'
                          ? ' · Audio'
                          : att.kind === 'video'
                            ? ` · Vidéo (${att.visualPagesCount || 1} vues)`
                            : att.visualPagesCount
                              ? ` · Vision (${att.visualPagesCount} p.)`
                              : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setPendingAttachments((prev) => prev.filter((x) => x.id !== att.id))
                      }
                      className="w-5 h-5 rounded hover:bg-slate-200 dark:hover:bg-[#293746] flex items-center justify-center text-slate-500 cursor-pointer"
                      aria-label="Retirer ce fichier"
                    >
                      <X className="w-3.5 h-3.5" />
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
              className={`rounded-2xl bg-slate-100 dark:bg-[#1B2632] shadow-[0_2px_14px_rgba(15,23,42,0.08)] dark:shadow-[0_4px_20px_rgba(0,0,0,0.35)] ring-1 transition-all p-2.5 space-y-1.5 ${
                isDragOverComposer
                  ? 'ring-2 ring-[#2457D6] dark:ring-blue-400 bg-blue-50/70 dark:bg-[#1E3148]'
                  : 'ring-slate-200 dark:ring-[#293746] focus-within:ring-[#2457D6]/80 dark:focus-within:ring-blue-400/70'
              }`}
            >
              <textarea
                ref={textareaRef}
                rows={2}
                value={input}
                onChange={(e) => setInput(e.target.value)}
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
                  isDictating
                    ? 'Parlez maintenant, votre voix est transcrite en direct…'
                    : isTranscribing
                    ? 'Transcription de votre voix en cours…'
                    : `Écrivez, collez (Ctrl+V) ou déposez une image / un fichier pour ${activeModelLabel}…`
                }
                className="sc-ai-composer-textarea w-full min-h-[42px] max-h-36 bg-transparent px-1.5 py-1 text-[14px] leading-relaxed text-slate-900 dark:text-[#E7EDF2] placeholder:text-slate-400 dark:placeholder:text-[#7E94A6] outline-none resize-none"
              />

              <div className="flex items-center justify-between gap-1.5 sm:gap-2 pt-0.5 flex-nowrap">
                <div className="flex items-center gap-1.5 min-w-0 flex-nowrap">
                  {/* Importer image, PDF visuel, Office, audio ou vidéo */}
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept={ASSISTANT_MULTIMODAL_ACCEPT}
                    onChange={(e) => void handleSelectFiles(e)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={processingFile || pendingAttachments.length >= MAX_ATTACHMENTS}
                    onClick={() => fileInputRef.current?.click()}
                    title="Importer une image, PDF (même scanné), Word, Excel, PowerPoint, audio ou vidéo"
                    className="inline-flex items-center gap-1.5 h-7 sm:h-8 px-2 sm:px-2.5 rounded-lg border border-slate-200 dark:border-[#293746] bg-white dark:bg-[#141E27] hover:bg-slate-100 dark:hover:bg-[#223241] disabled:opacity-45 text-xs font-medium text-slate-700 dark:text-[#C6D4DF] shrink-0 cursor-pointer"
                  >
                    {processingFile ? (
                      <AiBreathingLoader size="sm" tone="blue" />
                    ) : (
                      <Paperclip className="w-3.5 h-3.5" />
                    )}
                    <span className="hidden sm:inline">Fichier / Média</span>
                  </button>

                  {/* Recherche sur Internet */}
                  <button
                    type="button"
                    onClick={() => setWebSearchEnabled((v) => !v)}
                    title="Activer ou désactiver la recherche sur Internet"
                    className={`inline-flex items-center gap-1.5 h-7 sm:h-8 px-2 sm:px-2.5 rounded-lg border text-xs font-medium transition-colors shrink-0 cursor-pointer ${
                      webSearchEnabled
                        ? 'bg-[#EFF4FF] dark:bg-blue-500/20 border-[#2457D6] dark:border-blue-400 text-[#2457D6] dark:text-blue-300'
                        : 'border-slate-200 dark:border-[#293746] bg-white dark:bg-[#141E27] hover:bg-slate-100 dark:hover:bg-[#223241] text-slate-600 dark:text-[#9AAAB6]'
                    }`}
                  >
                    <Globe className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Internet</span>
                  </button>

                  {wordCount > 800 && (
                    <span
                      className={`text-[11px] font-medium tabular-nums px-1 shrink-0 ${
                        isOverWordLimit ? 'text-red-600 dark:text-red-400 font-bold' : 'text-slate-400'
                      }`}
                    >
                      {wordCount}/{MAX_WORDS} mots
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 flex-nowrap">
                  {/* Micro dictée vocale (comme dans le Menu Création) */}
                  <button
                    type="button"
                    disabled={isTranscribing}
                    onClick={toggleDictation}
                    title={isDictating ? 'Arrêter la dictée vocale' : 'Parler au micro pour écrire'}
                    aria-label={isDictating ? 'Arrêter la dictée vocale' : 'Dictée vocale'}
                    className={`h-7 sm:h-8 px-2 sm:px-2.5 rounded-lg border inline-flex items-center gap-1.5 text-xs font-semibold transition-colors shrink-0 cursor-pointer ${
                      isDictating
                        ? 'bg-red-600 hover:bg-red-700 border-red-600 text-white animate-pulse'
                        : 'border-slate-200 dark:border-[#293746] bg-white dark:bg-[#141E27] hover:bg-slate-100 dark:hover:bg-[#223241] text-slate-700 dark:text-[#C6D4DF]'
                    }`}
                  >
                    {isTranscribing ? (
                      <AiBreathingLoader size="sm" tone="blue" />
                    ) : isDictating ? (
                      <MicOff className="w-3.5 h-3.5" />
                    ) : (
                      <Mic className="w-3.5 h-3.5" />
                    )}
                    <span className="hidden sm:inline">
                      {isTranscribing ? 'Transcription…' : isDictating ? 'Arrêter' : 'Micro'}
                    </span>
                  </button>

                  {/* Envoyer */}
                  <button
                    type="submit"
                    disabled={
                      sending ||
                      processingFile ||
                      isOverWordLimit ||
                      (!input.trim() && pendingAttachments.length === 0)
                    }
                    className="h-8 px-3.5 rounded-lg bg-[#2457D6] hover:bg-[#1D46B3] disabled:opacity-45 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    {sending ? <AiBreathingLoader size="sm" tone="white" /> : <Send className="w-3.5 h-3.5" />}
                    <span>Envoyer</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      </div>

      {paidCreditsAlert.open && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-[99995] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
          onClick={() => setPaidCreditsAlert({ open: false, modelName: '' })}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-amber-500/40 bg-white dark:bg-[#141E27] p-5 shadow-2xl space-y-3.5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400 font-bold text-sm">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>Crédits IA payants requis</span>
              </div>
              <button
                type="button"
                onClick={() => setPaidCreditsAlert({ open: false, modelName: '' })}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-white cursor-pointer"
                aria-label="Fermer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs leading-relaxed text-slate-600 dark:text-[#B9C8D5]">
              {paidCreditsAlert.message ||
                `Le modèle « ${paidCreditsAlert.modelName} » nécessite des crédits IA payants (les crédits gratuits ne sont pas acceptés pour ce modèle).`}
            </p>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPaidCreditsAlert({ open: false, modelName: '' })}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1F2D3A] cursor-pointer"
              >
                Fermer
              </button>
              {onOpenAiCredits && (
                <button
                  type="button"
                  onClick={() => {
                    setPaidCreditsAlert({ open: false, modelName: '' });
                    onOpenAiCredits();
                  }}
                  className="px-3.5 py-1.5 rounded-lg text-xs font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer"
                >
                  Recharger mes crédits
                </button>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};
