import { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Camera,
  Check,
  CheckCircle2,
  Play,
  Wrench,
  Copy,
  Feather,
  ImagePlus,
  Loader2,
  MessageSquarePlus,
  Mic,
  MicOff,
  Palette,
  PenLine,
  Plus,
  Quote,
  Square,
  ThumbsDown,
  ThumbsUp,
  X,
} from 'lucide-react';
import type {
  CreativeDocument,
  PlumeAiProposedAction,
  ProjectVersion,
  StudioAsset,
  WorkspaceTheme,
} from '../types/studio';
import type { PlumeActionExecOutcome } from '../utils/plumeAiActionExecutor';

import heroFeatherImg from '../assets/images/plume_hero_feather_1798568092867.jpg';
import { AiModelPowerSelector } from '../../AiModelPowerSelector';
import type { AiPowerLevel, AppAiModelOption } from '../../../services/appAiModelsService';
import { plumeStudioApi, type PlumeCreditsInfo } from '../../../services/plumeStudioApi';

const HERO_FEATHER_SRC = heroFeatherImg;

export interface PendingVersionRequest {
  id: number;
  instruction: string;
  label?: string;
}

export interface PendingDocumentSelection {
  id: number;
  text: string;
  pageNumber: number;
  sectionTitle?: string;
  immediateAction?: 'correct' | 'improve';
}

const NEW_VERSION_INTENT_REGEX =
  /\b(?:cr[ée]e?r?|fais|faites|g[ée]n[èe]re?r?|ajoute?r?|pr[ée]pare?r?|produi(?:s|re)|donne)\b.{0,45}\b(?:nouvelle\s+version|autre\s+version|version\s+(?:courte|longue|condens[ée]e?|r[ée]sum[ée]e?|synth[ée]tique|anglaise?|francaise?|fran[çc]aise?|jury|pro|commerciale?|alternative|bis|2|3|4))\b|\bnouvelle\s+version\b/i;

export interface AssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
  attachedLabel?: string;
  attachedPreviewUrl?: string;
  attachedQuote?: {
    pageNumber: number;
    sectionTitle?: string;
    text: string;
  };
  generatedVisual?: {
    dataUrl: string;
    label: string;
    aspectRatio: '3:4' | '16:9' | '1:1';
  };
  proposedActions?: PlumeAiProposedAction[];
  attachedImageForAction?: PendingImageAttachment;
  feedback?: 'up' | 'down' | null;
  error?: boolean;
  errorCode?: string;
}

export interface PendingImageAttachment {
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  data: string;
  previewUrl: string;
  label: string;
}

interface AssistantPanelProps {
  mode: 'creative' | 'pdf';
  documentMode?: 'pdf-faithful' | 'docx-faithful' | 'creative';
  isViewingOriginal?: boolean;
  onExecuteAiActions?: (
    actions: PlumeAiProposedAction[],
    attachedImage?: PendingImageAttachment | null
  ) => Promise<PlumeActionExecOutcome[]>;
  theme?: WorkspaceTheme;
  documentId: string;
  documentTitle: string;
  currentPage: number;
  totalPages: number;
  getCurrentPageText: () => Promise<string>;
  getDocumentOutline: () => string;
  captureCurrentPageImage?: () => Promise<PendingImageAttachment | null>;
  onJumpToPage: (page: number) => void;
  onAddNoteFromAssistant?: (page: number, text: string) => void;
  // Creative Studio live edit & visual callbacks
  creativeDocument?: CreativeDocument;
  onApplyCreativeDocument?: (nextDoc: CreativeDocument) => void;
  onSaveGeneratedAsset?: (asset: StudioAsset) => void;
  onApplyVisualToCover?: (dataUrl: string) => void;
  onInsertVisualInCurrentSection?: (dataUrl: string, caption: string) => void;
  // Multi-version creation callbacks (works for both PDF & Creative projects)
  pendingVersionRequest?: PendingVersionRequest | null;
  onConsumePendingVersionRequest?: () => void;
  onCreateVersionReady?: (version: ProjectVersion) => void;
  onVersionCreatingChange?: (busy: boolean) => void;
  // Highlighted passage sent from active document
  pendingSelection?: PendingDocumentSelection | null;
  onConsumePendingSelection?: () => void;
  // StudyCloud Unified AI SDK & Credits
  aiModels?: AppAiModelOption[];
  selectedModelId?: string;
  powerLevel?: AiPowerLevel;
  onSelectModel?: (model: AppAiModelOption, nextPowerLevel: AiPowerLevel) => void;
  onSelectPowerLevel?: (level: AiPowerLevel) => void;
  creditsInfo?: PlumeCreditsInfo | null;
  onCreditsUpdated?: (remaining: number | null) => void;
  onOpenPricing?: (tab?: 'storage' | 'ai') => void;
}

interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

// Historique des échanges 100 % stocké dans D1 (/api/plume/projects/:id/chat)

function renderInlineTokens(
  text: string,
  totalPages: number,
  onJumpToPage: (page: number) => void,
  keyPrefix: string,
  isLight: boolean
): React.ReactNode[] {
  const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`|\b(?:Pages?|p\.)\s*(\d{1,3})\b)/gi;
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const full = match[0];
    if (full.startsWith('**') && full.endsWith('**')) {
      nodes.push(
        <strong
          key={`${keyPrefix}-b-${idx++}`}
          className={`font-semibold ${isLight ? 'text-slate-950' : 'text-white'}`}
        >
          {full.slice(2, -2)}
        </strong>
      );
    } else if (full.startsWith('`') && full.endsWith('`')) {
      nodes.push(
        <code
          key={`${keyPrefix}-c-${idx++}`}
          className={`px-1.5 py-0.5 rounded font-mono text-[12px] ${
            isLight ? 'bg-slate-100 text-slate-900' : 'bg-white/[0.08] text-zinc-100'
          }`}
        >
          {full.slice(1, -1)}
        </code>
      );
    } else if (match[2]) {
      const pageNum = parseInt(match[2], 10);
      if (pageNum >= 1 && pageNum <= totalPages) {
        nodes.push(
          <button
            key={`${keyPrefix}-p-${idx++}`}
            type="button"
            onClick={() => onJumpToPage(pageNum)}
            className={`inline font-medium underline underline-offset-2 transition-colors cursor-pointer ${
              isLight
                ? 'text-sky-700 hover:text-sky-900 decoration-sky-500/50'
                : 'text-cyan-300 hover:text-cyan-200 decoration-cyan-400/50'
            }`}
          >
            {full}
          </button>
        );
      } else {
        nodes.push(full);
      }
    } else {
      nodes.push(full);
    }

    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

function FormattedAssistantText({
  text,
  totalPages,
  onJumpToPage,
  isLight,
}: {
  text: string;
  totalPages: number;
  onJumpToPage: (page: number) => void;
  isLight: boolean;
}) {
  const lines = text.split('\n');
  const blocks: React.ReactNode[] = [];

  lines.forEach((rawLine, lineIdx) => {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      blocks.push(<div key={`sp-${lineIdx}`} className="h-2" />);
      return;
    }

    const headingMatch = trimmed.match(/^#{1,3}\s+(.+)$/);
    if (headingMatch) {
      blocks.push(
        <p
          key={`h-${lineIdx}`}
          className={`font-semibold text-[13.5px] pt-1.5 pb-0.5 ${
            isLight ? 'text-slate-950' : 'text-white'
          }`}
        >
          {renderInlineTokens(headingMatch[1], totalPages, onJumpToPage, `h-${lineIdx}`, isLight)}
        </p>
      );
      return;
    }

    const numMatch = trimmed.match(/^(\d+\.)\s+(.+)$/);
    if (numMatch) {
      blocks.push(
        <div key={`ol-${lineIdx}`} className="flex items-start gap-2 pl-0.5">
          <span
            className={`font-semibold tabular-nums shrink-0 ${
              isLight ? 'text-slate-800' : 'text-zinc-200'
            }`}
          >
            {numMatch[1]}
          </span>
          <span className="flex-1">
            {renderInlineTokens(numMatch[2], totalPages, onJumpToPage, `ol-${lineIdx}`, isLight)}
          </span>
        </div>
      );
      return;
    }

    const bulletMatch = trimmed.match(/^[-•*]\s+(.+)$/);
    if (bulletMatch) {
      blocks.push(
        <div key={`ul-${lineIdx}`} className="flex items-start gap-2 pl-1">
          <span className={`${isLight ? 'text-slate-400' : 'text-zinc-400'} shrink-0 leading-relaxed`}>
            •
          </span>
          <span className="flex-1">
            {renderInlineTokens(bulletMatch[1], totalPages, onJumpToPage, `ul-${lineIdx}`, isLight)}
          </span>
        </div>
      );
      return;
    }

    blocks.push(
      <p key={`p-${lineIdx}`} className="leading-[1.6]">
        {renderInlineTokens(trimmed, totalPages, onJumpToPage, `p-${lineIdx}`, isLight)}
      </p>
    );
  });

  return (
    <div
      className={`space-y-1 text-[13px] tracking-[0.005em] ${
        isLight ? 'text-slate-700' : 'text-[#E4E6EB]'
      }`}
    >
      {blocks}
    </div>
  );
}

export function AssistantPanel({
  mode,
  documentMode = mode === 'creative' ? 'creative' : 'pdf-faithful',
  isViewingOriginal = false,
  onExecuteAiActions,
  theme = 'dark',
  documentId,
  documentTitle,
  currentPage,
  totalPages,
  getCurrentPageText,
  getDocumentOutline,
  captureCurrentPageImage,
  onJumpToPage,
  onAddNoteFromAssistant,
  creativeDocument,
  onApplyCreativeDocument,
  onSaveGeneratedAsset,
  onApplyVisualToCover,
  onInsertVisualInCurrentSection,
  pendingVersionRequest,
  onConsumePendingVersionRequest,
  onCreateVersionReady,
  onVersionCreatingChange,
  pendingSelection,
  onConsumePendingSelection,
  aiModels = [],
  selectedModelId = '',
  powerLevel = 'standard',
  onSelectModel,
  onSelectPowerLevel,
  creditsInfo = null,
  onCreditsUpdated,
  onOpenPricing,
}: AssistantPanelProps) {
  const isLight = theme === 'light';
  const hasPurchasedCredits = creditsInfo ? creditsInfo.paid > 0 : true;
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [creatingVersion, setCreatingVersion] = useState(false);
  const [autoApplyArms, setAutoApplyArms] = useState(false);
  const [selectedActionsByMsg, setSelectedActionsByMsg] = useState<Record<string, Record<string, boolean>>>({});
  const [executingMsgId, setExecutingMsgId] = useState<string | null>(null);
  const [actionResultsByMsg, setActionResultsByMsg] = useState<Record<string, PlumeActionExecOutcome[]>>({});
  const [dismissedActionsByMsg, setDismissedActionsByMsg] = useState<Record<string, boolean>>({});
  const [includePageContext, setIncludePageContext] = useState(true);
  const [attachment, setAttachment] = useState<PendingImageAttachment | null>(null);
  const [selectedPassage, setSelectedPassage] = useState<{
    pageNumber: number;
    sectionTitle?: string;
    text: string;
  } | null>(null);
  const [capturingPage, setCapturingPage] = useState(false);

  // Bespoke visual generator popover inside composer
  const [visualDrawerOpen, setVisualDrawerOpen] = useState(false);
  const [visualPrompt, setVisualPrompt] = useState('');
  const [visualRatio, setVisualRatio] = useState<'3:4' | '16:9' | '1:1'>('3:4');
  const [generatingVisual, setGeneratingVisual] = useState(false);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [notedId, setNotedId] = useState<string | null>(null);
  const [listening, setListening] = useState(false);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const handledVersionReqIdRef = useRef<number | null>(null);
  const handledSelectionReqIdRef = useRef<number | null>(null);

  useEffect(() => {
    let active = true;
    abortControllerRef.current?.abort();
    setStreaming(false);
    setAttachment(null);
    setSelectedPassage(null);
    setVisualDrawerOpen(false);
    setMessages([]);
    setSelectedActionsByMsg({});
    setActionResultsByMsg({});
    setDismissedActionsByMsg({});

    if (documentId) {
      plumeStudioApi
        .loadChatHistory(documentId)
        .then((res) => {
          if (!active) return;
          const loaded: AssistantMessage[] = (res.messages || []).map((m: any) => ({
            id: String(m.id || `msg-${Math.random()}`),
            role: m.role === 'user' ? 'user' : 'assistant',
            text: String(m.text || ''),
            proposedActions: Array.isArray(m.proposedActions) ? m.proposedActions : undefined,
            createdAt: String(m.createdAt || new Date().toISOString()),
            feedback: null,
          }));
          setMessages(loaded);
        })
        .catch(() => {
          if (active) setMessages([]);
        });
    }
    return () => {
      active = false;
    };
  }, [documentId, mode]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, streaming, generatingVisual]);

  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(140, Math.max(40, ta.scrollHeight))}px`;
  }, [input]);

  const speechSupported =
    typeof window !== 'undefined' &&
    Boolean(
      (window as unknown as { SpeechRecognition?: SpeechRecognitionCtor }).SpeechRecognition ||
        (window as unknown as { webkitSpeechRecognition?: SpeechRecognitionCtor })
          .webkitSpeechRecognition
    );

  const toggleVoiceInput = () => {
    if (!speechSupported) return;
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }
    const Ctor =
      (window as unknown as { SpeechRecognition?: SpeechRecognitionCtor }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: SpeechRecognitionCtor })
        .webkitSpeechRecognition;
    if (!Ctor) return;

    const recognition = new Ctor();
    recognition.lang = 'fr-FR';
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript?.trim();
      if (transcript) {
        setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    recognition.onerror = () => setListening(false);
    recognition.onend = () => setListening(false);
    recognitionRef.current = recognition;
    setListening(true);
    recognition.start();
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) return;
    if (file.size > 5 * 1024 * 1024) return;

    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      if (commaIdx === -1) return;
      setAttachment({
        mimeType: file.type as PendingImageAttachment['mimeType'],
        data: result.slice(commaIdx + 1),
        previewUrl: result,
        label: file.name,
      });
    };
    reader.readAsDataURL(file);
  };

  const handleCaptureCurrentPage = async () => {
    if (!captureCurrentPageImage || capturingPage) return;
    setCapturingPage(true);
    try {
      const captured = await captureCurrentPageImage();
      if (captured) setAttachment(captured);
    } finally {
      setCapturingPage(false);
    }
  };

  const handleGenerateVisual = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = visualPrompt.trim();
    if (!cleaned || generatingVisual) return;

    const userMsg: AssistantMessage = {
      id: `u-vis-${Date.now()}`,
      role: 'user',
      text: `Créer un visuel (${visualRatio}) : ${cleaned}`,
      createdAt: new Date().toISOString(),
    };
    const assistantId = `a-vis-${Date.now() + 1}`;
    setMessages((prev) => [
      ...prev,
      userMsg,
      { id: assistantId, role: 'assistant', text: '', createdAt: new Date().toISOString() },
    ]);
    setVisualPrompt('');
    setVisualDrawerOpen(false);
    setGeneratingVisual(true);

    try {
      const data = await plumeStudioApi.generateVisual({
        prompt: cleaned,
        aspectRatio: visualRatio,
        documentTitle,
        projectId: documentId,
        modelId: selectedModelId || undefined,
        powerLevel,
      });
      if (data.creditsRemaining !== undefined) {
        onCreditsUpdated?.(data.creditsRemaining);
      }

      const asset: StudioAsset = {
        id: data.id || `vis-${Date.now()}`,
        label: data.label || cleaned.slice(0, 50),
        prompt: cleaned,
        dataUrl: data.dataUrl || data.inlineDataUrl || '',
        aspectRatio: data.aspectRatio || visualRatio,
        createdAt: new Date().toISOString(),
      };
      onSaveGeneratedAsset?.(asset);

      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                text: 'Voici votre visuel enregistré dans le cloud. Vous pouvez le placer en couverture ou l’insérer directement dans la page active.',
                generatedVisual: {
                  dataUrl: asset.dataUrl,
                  label: asset.label,
                  aspectRatio: asset.aspectRatio,
                },
              }
            : m
        )
      );
    } catch (err: any) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                text: err?.message || 'Erreur lors de la création du visuel.',
                error: true,
                errorCode: err?.code,
              }
            : m
        )
      );
    } finally {
      setGeneratingVisual(false);
    }
  };

  const handleStopStreaming = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setStreaming(false);
    setCreatingVersion(false);
    onVersionCreatingChange?.(false);
  };

  const runCreateVersionFlow = async (instruction: string, requestedLabel?: string) => {
    const cleaned = instruction.trim();
    if (!cleaned || streaming) return;

    const displayPrompt = requestedLabel
      ? `Créer une nouvelle version « ${requestedLabel} » : ${cleaned}`
      : `Créer une nouvelle version : ${cleaned}`;

    const userMsg: AssistantMessage = {
      id: `u-ver-${Date.now()}`,
      role: 'user',
      text: displayPrompt,
      createdAt: new Date().toISOString(),
    };
    const assistantId = `a-ver-${Date.now() + 1}`;
    setMessages((prev) => [
      ...prev,
      userMsg,
      { id: assistantId, role: 'assistant', text: '', createdAt: new Date().toISOString(), feedback: null },
    ]);
    setInput('');
    setAttachment(null);
    setStreaming(true);
    setCreatingVersion(true);
    onVersionCreatingChange?.(true);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const pageText = !creativeDocument ? await getCurrentPageText() : '';
      const outline = !creativeDocument ? getDocumentOutline() : '';

      const data = await plumeStudioApi.createVersion({
        instruction: cleaned,
        versionLabel: requestedLabel,
        document: creativeDocument ?? undefined,
        sourceTitle: documentTitle,
        sourceOutline: outline,
        sourceExcerpt: pageText,
        modelId: selectedModelId || undefined,
        powerLevel,
      });
      if (data.creditsRemaining !== undefined) {
        onCreditsUpdated?.(data.creditsRemaining);
      }

      const newVersion: ProjectVersion = {
        id: `ver_${Date.now()}`,
        label: data.versionLabel || requestedLabel || 'Nouvelle version',
        description: cleaned,
        createdAt: new Date().toISOString(),
        document: data.document,
      };
      onCreateVersionReady?.(newVersion);

      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                text: `**Nouvelle version « ${newVersion.label} » créée et ouverte**\n\n${data.summaryNote || 'Vous pouvez basculer entre vos versions depuis la barre en haut et la télécharger en Word ou en PDF.'}`,
              }
            : m
        )
      );
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  text: err?.message || 'Impossible de créer cette version. Réessayez.',
                  error: true,
                  errorCode: err?.code,
                }
              : m
          )
        );
      }
    } finally {
      abortControllerRef.current = null;
      setStreaming(false);
      setCreatingVersion(false);
      onVersionCreatingChange?.(false);
    }
  };

  // Trigger version creation automatically when sent from the "+" popover next to Versions
  useEffect(() => {
    if (!pendingVersionRequest) return;
    if (handledVersionReqIdRef.current === pendingVersionRequest.id) return;
    handledVersionReqIdRef.current = pendingVersionRequest.id;
    onConsumePendingVersionRequest?.();
    void runCreateVersionFlow(pendingVersionRequest.instruction, pendingVersionRequest.label);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingVersionRequest]);

  // Handle highlighted passage sent from the active document
  useEffect(() => {
    if (!pendingSelection) return;
    if (handledSelectionReqIdRef.current === pendingSelection.id) return;
    handledSelectionReqIdRef.current = pendingSelection.id;
    onConsumePendingSelection?.();

    const quote = {
      pageNumber: pendingSelection.pageNumber,
      sectionTitle: pendingSelection.sectionTitle,
      text: pendingSelection.text,
    };

    if (pendingSelection.immediateAction === 'correct') {
      void sendMessage(
        'Corrige les fautes d’orthographe, de grammaire et améliore la clarté de ce passage, puis propose une version propre.',
        undefined,
        quote
      );
      return;
    }

    if (pendingSelection.immediateAction === 'improve') {
      void sendMessage(
        'Analyse ce passage et propose des formulations plus professionnelles et percutantes.',
        undefined,
        quote
      );
      return;
    }

    setSelectedPassage(quote);
    window.setTimeout(() => {
      textareaRef.current?.focus();
    }, 40);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingSelection]);

  const handleExecuteMessageActions = async (
    msgId: string,
    actions: PlumeAiProposedAction[],
    attachedImg?: PendingImageAttachment | null
  ) => {
    if (!onExecuteAiActions || actions.length === 0 || executingMsgId) return;
    setExecutingMsgId(msgId);
    try {
      const outcomes = await onExecuteAiActions(actions, attachedImg || null);
      setActionResultsByMsg((prev) => ({ ...prev, [msgId]: outcomes }));
    } finally {
      setExecutingMsgId(null);
    }
  };

  const sendMessage = async (
    overrideText?: string,
    _forceEdit?: boolean,
    overrideQuote?: { pageNumber: number; sectionTitle?: string; text: string } | null
  ) => {
    const activeQuote = overrideQuote !== undefined ? overrideQuote : selectedPassage;
    const rawText = (overrideText ?? input).trim();
    const text =
      rawText || (activeQuote ? 'Analyse ce passage et propose des améliorations.' : '');
    if (!text || streaming) return;

    const currentAttachment = attachment;

    const userMsg: AssistantMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text,
      createdAt: new Date().toISOString(),
      attachedLabel: currentAttachment?.label,
      attachedPreviewUrl: currentAttachment?.previewUrl,
      attachedQuote: activeQuote ?? undefined,
    };

    const assistantId = `a-${Date.now() + 1}`;
    const nextHistory = [...messages, userMsg];
    setMessages([
      ...nextHistory,
      { id: assistantId, role: 'assistant', text: '', createdAt: new Date().toISOString(), feedback: null },
    ]);
    setInput('');
    setAttachment(null);
    setSelectedPassage(null);
    setStreaming(true);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const pageText = includePageContext ? await getCurrentPageText() : '';
      const documentOutline = getDocumentOutline();
      let accumulated = '';
      let receivedActions: PlumeAiProposedAction[] = [];

      await plumeStudioApi.streamAssistantChat(
        {
          projectId: documentId,
          documentMode,
          isViewingOriginal,
          messages: nextHistory.slice(-16).map((m) => ({
            role: m.role,
            text: m.attachedQuote
              ? `[Passage sélectionné — Page ${m.attachedQuote.pageNumber}${
                  m.attachedQuote.sectionTitle ? ` · ${m.attachedQuote.sectionTitle}` : ''
                }]\n« ${m.attachedQuote.text} »\n\nDemande : ${m.text}`
              : m.text,
          })),
          documentTitle,
          currentPage: activeQuote?.pageNumber ?? currentPage,
          totalPages,
          pageText,
          documentOutline,
          imageAttachment: currentAttachment
            ? {
                mimeType: currentAttachment.mimeType,
                data: currentAttachment.data,
                label: currentAttachment.label,
              }
            : null,
          modelId: selectedModelId || undefined,
          powerLevel,
        },
        {
          onDelta: (chunk) => {
            accumulated += chunk;
            const snapshot = accumulated;
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, text: snapshot } : m))
            );
          },
          onActions: (actions) => {
            receivedActions = actions;
            const selMap: Record<string, boolean> = {};
            actions.forEach((a) => {
              selMap[a.id] = true;
            });
            setSelectedActionsByMsg((prev) => ({ ...prev, [assistantId]: selMap }));
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      proposedActions: actions,
                      attachedImageForAction: currentAttachment ?? undefined,
                      text:
                        m.text ||
                        'J’ai préparé les actions ci-dessous pour modifier votre document sans toucher à l’Original.',
                    }
                  : m
              )
            );
          },
          onDone: (meta) => {
            if (meta.creditsRemaining !== undefined) {
              onCreditsUpdated?.(meta.creditsRemaining);
            }
            if (autoApplyArms && receivedActions.length > 0 && onExecuteAiActions) {
              void handleExecuteMessageActions(assistantId, receivedActions, currentAttachment);
            }
          },
          onError: (errMsg, errCode) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      text: accumulated ? `${accumulated}\n\n${errMsg}` : errMsg,
                      error: true,
                      errorCode: errCode,
                    }
                  : m
              )
            );
          },
        },
        controller.signal
      );
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  text: err?.message || 'Impossible de joindre l’assistant. Vérifiez votre connexion et réessayez.',
                  error: true,
                  errorCode: err?.code,
                }
              : m
          )
        );
      }
    } finally {
      abortControllerRef.current = null;
      setStreaming(false);
    }
  };

  const handleResetChat = () => {
    abortControllerRef.current?.abort();
    setStreaming(false);
    setMessages([]);
    setAttachment(null);
    if (documentId) {
      plumeStudioApi.clearChatHistory(documentId).catch(() => {});
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1800);
  };

  const handleSaveAsNote = (id: string, text: string) => {
    if (!onAddNoteFromAssistant) return;
    const summary = text.replace(/\*\*/g, '').replace(/\s+/g, ' ').trim().slice(0, 220);
    onAddNoteFromAssistant(currentPage, summary);
    setNotedId(id);
    window.setTimeout(() => setNotedId((curr) => (curr === id ? null : curr)), 1800);
  };

  const handleFeedback = (id: string, vote: 'up' | 'down') => {
    setMessages((prev) =>
      prev.map((m) => (m.id === id ? { ...m, feedback: m.feedback === vote ? null : vote } : m))
    );
  };

  return (
    <aside
      className={`flex flex-col h-full bg-transparent select-none ${
        isLight ? 'text-slate-800' : 'text-[#E6E9F0]'
      }`}
    >
      {/* Sculpted Left-Pane Header */}
      <div
        className={`h-12 px-4 flex items-center justify-between shrink-0 border-b ${
          isLight ? 'border-slate-200' : 'border-white/[0.07]'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`w-7 h-7 rounded-lg border flex items-center justify-center overflow-hidden shrink-0 ${
              isLight
                ? 'bg-slate-900 border-slate-800 shadow-xs'
                : 'bg-[#141A24] border-white/[0.11] shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_4px_12px_rgba(0,0,0,0.45)]'
            }`}
          >
            <img
              src={HERO_FEATHER_SRC}
              alt="Plume Studio"
              referrerPolicy="no-referrer"
              className="w-6 h-6 object-contain mix-blend-screen"
            />
          </div>
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`text-[13px] font-semibold tracking-tight truncate ${
                isLight ? 'text-slate-900' : 'text-white'
              }`}
            >
              Assistant Plume
            </span>
            <span className={isLight ? 'text-slate-300 text-xs' : 'text-zinc-600 text-xs'} aria-hidden="true">
              ·
            </span>
            <span
              className={`text-[11px] font-mono tabular-nums whitespace-nowrap shrink-0 ${
                isLight ? 'text-slate-500' : 'text-zinc-400'
              }`}
            >
              Page {currentPage}/{totalPages}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={handleResetChat}
          title="Nouvelle discussion"
          aria-label="Nouvelle discussion"
          className={`w-7 h-7 rounded-lg border flex items-center justify-center transition-all ${
            isLight
              ? 'bg-white hover:bg-slate-100 border-slate-200 text-slate-600 hover:text-slate-900 shadow-xs'
              : 'bg-gradient-to-b from-[#1A202D] to-[#121620] hover:from-[#222939] hover:to-[#171C28] border-white/[0.11] shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_4px_10px_rgba(0,0,0,0.4)] text-zinc-300 hover:text-white'
          }`}
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Conversation Thread */}
      <div
        ref={scrollRef}
        className={`flex-1 overflow-y-auto px-4 py-4 space-y-5 ${isLight ? '' : 'dark-scroll'}`}
      >
        {messages.map((msg, idx) => {
            const isLastWorking =
              (streaming || generatingVisual) &&
              idx === messages.length - 1 &&
              msg.role === 'assistant';

            if (msg.role === 'user') {
              return (
                <div key={msg.id} className="flex flex-col items-end gap-1.5">
                  {msg.attachedPreviewUrl && (
                    <img
                      src={msg.attachedPreviewUrl}
                      alt={msg.attachedLabel || 'Pièce jointe'}
                      className={`max-w-[160px] max-h-[120px] rounded-xl border object-cover shadow-md ${
                        isLight ? 'border-slate-200' : 'border-white/15'
                      }`}
                    />
                  )}
                  {msg.attachedQuote && (
                    <div
                      className={`max-w-[90%] rounded-[2px] border-l-2 px-2.5 py-2 text-[11.5px] space-y-1 ${
                        isLight
                          ? 'bg-sky-50/90 border-sky-600 text-slate-700'
                          : 'bg-[#121826] border-cyan-400 text-zinc-300'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onJumpToPage(msg.attachedQuote!.pageNumber)}
                        className={`inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.08em] hover:underline ${
                          isLight ? 'text-sky-700' : 'text-cyan-300'
                        }`}
                      >
                        <Quote className="w-2.5 h-2.5" />
                        <span>
                          Page {msg.attachedQuote.pageNumber}
                          {msg.attachedQuote.sectionTitle
                            ? ` · ${msg.attachedQuote.sectionTitle}`
                            : ''}
                        </span>
                      </button>
                      <p className="italic line-clamp-3 leading-snug">
                        « {msg.attachedQuote.text} »
                      </p>
                    </div>
                  )}
                  <div
                    className={`max-w-[90%] rounded-2xl rounded-tr-sm px-3.5 py-2.5 text-[13px] leading-relaxed whitespace-pre-wrap border ${
                      isLight
                        ? 'bg-slate-900 text-white border-slate-800 shadow-sm'
                        : 'bg-gradient-to-b from-[#1E2534] to-[#161C28] border-white/[0.11] shadow-[inset_0_1px_0_rgba(255,255,255,0.10),0_8px_20px_rgba(0,0,0,0.4)] text-zinc-100'
                    }`}
                  >
                    {msg.text}
                  </div>
                </div>
              );
            }

            return (
              <div key={msg.id} className="space-y-2.5">
                {msg.text ? (
                  <div
                    className={
                      msg.error
                        ? isLight
                          ? 'text-red-700 bg-red-50 border border-red-200 rounded-xl p-3 text-[13px]'
                          : 'text-red-300 bg-red-950/35 border border-red-500/25 rounded-xl p-3 text-[13px]'
                        : ''
                    }
                  >
                    {msg.error ? (
                      <div className="space-y-2">
                        <p className="leading-relaxed">{msg.text}</p>
                        {onOpenPricing &&
                          (msg.errorCode === 'INSUFFICIENT_CREDITS' ||
                            msg.errorCode === 'PAID_CREDITS_REQUIRED') && (
                            <button
                              type="button"
                              onClick={() => onOpenPricing('ai')}
                              className="inline-flex items-center px-3 py-1.5 rounded-lg bg-amber-400 text-slate-950 font-semibold text-xs hover:bg-amber-300 transition-colors"
                            >
                              Recharger mes crédits IA
                            </button>
                          )}
                      </div>
                    ) : (
                      <FormattedAssistantText
                        text={msg.text}
                        totalPages={totalPages}
                        onJumpToPage={onJumpToPage}
                        isLight={isLight}
                      />
                    )}
                  </div>
                ) : (
                  <div
                    className={`flex items-center gap-2 text-xs py-1 ${
                      isLight ? 'text-slate-500' : 'text-zinc-400'
                    }`}
                  >
                    <Loader2
                      className={`w-3.5 h-3.5 animate-spin ${
                        isLight ? 'text-sky-600' : 'text-cyan-300'
                      }`}
                    />
                    <span>
                      {creatingVersion
                        ? 'Création de la nouvelle version en cours…'
                        : generatingVisual
                          ? 'Création du visuel éditorial…'
                          : `Analyse de la page ${currentPage} en cours…`}
                    </span>
                  </div>
                )}

                {msg.proposedActions && msg.proposedActions.length > 0 && !dismissedActionsByMsg[msg.id] && (() => {
                  const proposed = msg.proposedActions!;
                  const selMap = selectedActionsByMsg[msg.id] || {};
                  const isChecked = (aid: string) => selMap[aid] !== false;
                  const chosenActs = proposed.filter((a) => isChecked(a.id));
                  const execOutcomes = actionResultsByMsg[msg.id];
                  const isRunning = executingMsgId === msg.id;

                  return (
                    <div
                      className={`rounded-2xl border p-3 space-y-2.5 ${
                        isLight
                          ? 'bg-slate-50 border-sky-200 shadow-xs'
                          : 'bg-[#111826] border-cyan-400/25 shadow-[0_10px_28px_rgba(0,0,0,0.45)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <Wrench className={`w-3.5 h-3.5 ${isLight ? 'text-sky-600' : 'text-cyan-300'}`} />
                          <span className={`text-[11.5px] font-semibold ${isLight ? 'text-slate-900' : 'text-white'}`}>
                            Actions prêtes ({proposed.length})
                          </span>
                        </div>
                        <span className={`text-[10px] ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                          Original préservé à droite
                        </span>
                      </div>

                      <div className="space-y-1.5">
                        {proposed.map((act) => {
                          const outcome = execOutcomes?.find((r) => r.actionId === act.id);
                          return (
                            <label
                              key={act.id}
                              className={`flex items-start gap-2 p-2 rounded-xl border text-left transition-colors ${
                                execOutcomes ? 'cursor-default' : 'cursor-pointer'
                              } ${
                                isLight
                                  ? 'bg-white border-slate-200'
                                  : 'bg-[#0B101A] border-white/[0.08]'
                              }`}
                            >
                              {!execOutcomes ? (
                                <input
                                  type="checkbox"
                                  checked={isChecked(act.id)}
                                  onChange={(e) =>
                                    setSelectedActionsByMsg((prev) => ({
                                      ...prev,
                                      [msg.id]: {
                                        ...(prev[msg.id] || {}),
                                        [act.id]: e.target.checked,
                                      },
                                    }))
                                  }
                                  className="mt-0.5 accent-cyan-500 shrink-0"
                                />
                              ) : (
                                <CheckCircle2
                                  className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${
                                    outcome?.ok ? 'text-emerald-400' : 'text-rose-400'
                                  }`}
                                />
                              )}
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-2">
                                  <span className={`text-[11.5px] font-semibold truncate ${isLight ? 'text-slate-900' : 'text-zinc-100'}`}>
                                    {act.label}
                                  </span>
                                  {act.page && (
                                    <span className={`text-[10px] font-mono shrink-0 ${isLight ? 'text-sky-700' : 'text-cyan-300'}`}>
                                      p.{act.page}
                                    </span>
                                  )}
                                </div>
                                <p className={`text-[11px] leading-snug mt-0.5 ${isLight ? 'text-slate-600' : 'text-zinc-400'}`}>
                                  {outcome ? outcome.message : act.summary}
                                </p>
                              </div>
                            </label>
                          );
                        })}
                      </div>

                      {!execOutcomes && onExecuteAiActions && (
                        <div className="flex items-center gap-2 pt-0.5">
                          <button
                            type="button"
                            disabled={isRunning || chosenActs.length === 0}
                            onClick={() =>
                              void handleExecuteMessageActions(
                                msg.id,
                                chosenActs,
                                msg.attachedImageForAction
                              )
                            }
                            className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors disabled:opacity-45 ${
                              isLight
                                ? 'bg-sky-600 hover:bg-sky-700 text-white'
                                : 'bg-cyan-400 hover:bg-cyan-300 text-slate-950'
                            }`}
                          >
                            {isRunning ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Play className="w-3 h-3 fill-current" />
                            )}
                            <span>
                              {isRunning
                                ? 'Application…'
                                : chosenActs.length === proposed.length
                                  ? `Appliquer (${proposed.length})`
                                  : `Appliquer la sélection (${chosenActs.length})`}
                            </span>
                          </button>
                          <button
                            type="button"
                            disabled={isRunning}
                            onClick={() =>
                              setDismissedActionsByMsg((prev) => ({ ...prev, [msg.id]: true }))
                            }
                            className={`px-2.5 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
                              isLight
                                ? 'bg-white border-slate-200 text-slate-600 hover:text-slate-900'
                                : 'bg-white/[0.04] border-white/[0.10] text-zinc-400 hover:text-white'
                            }`}
                          >
                            Ignorer
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {msg.generatedVisual && (
                  <div
                    className={`rounded-2xl overflow-hidden border ${
                      isLight
                        ? 'border-slate-200 bg-white shadow-sm'
                        : 'border-white/[0.11] bg-[#141923] shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_12px_28px_rgba(0,0,0,0.5)]'
                    }`}
                  >
                    <img
                      src={msg.generatedVisual.dataUrl}
                      alt={msg.generatedVisual.label}
                      className="w-full max-h-[240px] object-contain bg-white"
                    />
                    {(onApplyVisualToCover || onInsertVisualInCurrentSection) && (
                      <div
                        className={`p-2.5 flex items-center gap-2 border-t ${
                          isLight ? 'border-slate-200' : 'border-white/[0.08]'
                        }`}
                      >
                        {mode === 'creative' && onApplyVisualToCover && (
                        <button
                          type="button"
                          onClick={() => onApplyVisualToCover?.(msg.generatedVisual!.dataUrl)}
                          className={`flex-1 px-2.5 py-1.5 rounded-xl border text-[11.5px] font-medium transition-all ${
                            isLight
                              ? 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-700'
                              : 'bg-gradient-to-b from-[#1D2432] to-[#151A25] hover:from-[#252D3F] hover:to-[#1A202E] border-white/[0.10] text-zinc-100'
                          }`}
                        >
                          Mettre en couverture
                        </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            onInsertVisualInCurrentSection?.(
                              msg.generatedVisual!.dataUrl,
                              msg.generatedVisual!.label
                            )
                          }
                          className={`flex-1 px-2.5 py-1.5 rounded-xl text-[11.5px] font-semibold transition-colors ${
                            isLight
                              ? 'bg-slate-900 hover:bg-slate-800 text-white'
                              : 'bg-white hover:bg-zinc-100 text-[#0B0E14] shadow-[0_4px_12px_rgba(255,255,255,0.14)]'
                          }`}
                        >
                          Insérer dans la page
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {!isLastWorking && msg.text && !msg.error && (
                  <div
                    className={`flex items-center gap-1 pt-0.5 ${
                      isLight ? 'text-slate-400' : 'text-zinc-500'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleFeedback(msg.id, 'up')}
                      title="Utile"
                      aria-label="Marquer comme utile"
                      className={`p-1.5 rounded-lg transition-colors ${
                        msg.feedback === 'up'
                          ? isLight
                            ? 'text-sky-600 bg-sky-50'
                            : 'text-cyan-300 bg-white/[0.08]'
                          : isLight
                            ? 'hover:text-slate-700 hover:bg-slate-100'
                            : 'hover:text-zinc-200 hover:bg-white/[0.06]'
                      }`}
                    >
                      <ThumbsUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleFeedback(msg.id, 'down')}
                      title="À améliorer"
                      aria-label="Marquer comme à améliorer"
                      className={`p-1.5 rounded-lg transition-colors ${
                        msg.feedback === 'down'
                          ? isLight
                            ? 'text-amber-600 bg-amber-50'
                            : 'text-amber-400 bg-white/[0.08]'
                          : isLight
                            ? 'hover:text-slate-700 hover:bg-slate-100'
                            : 'hover:text-zinc-200 hover:bg-white/[0.06]'
                      }`}
                    >
                      <ThumbsDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopy(msg.id, msg.text)}
                      title="Copier"
                      aria-label="Copier la réponse"
                      className={`p-1.5 rounded-lg transition-colors ${
                        isLight
                          ? 'hover:text-slate-700 hover:bg-slate-100'
                          : 'hover:text-zinc-200 hover:bg-white/[0.06]'
                      }`}
                    >
                      {copiedId === msg.id ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                    {onAddNoteFromAssistant && (
                      <button
                        type="button"
                        onClick={() => handleSaveAsNote(msg.id, msg.text)}
                        title={`Enregistrer comme note sur la page ${currentPage}`}
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] transition-colors ml-1 ${
                          isLight
                            ? 'hover:text-slate-700 hover:bg-slate-100'
                            : 'hover:text-zinc-200 hover:bg-white/[0.06]'
                        }`}
                      >
                        {notedId === msg.id ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-500" />
                            <span className="text-emerald-500">Ajoutée</span>
                          </>
                        ) : (
                          <>
                            <MessageSquarePlus className="w-3 h-3" />
                            <span>En note</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
      </div>

      {/* Inline Visual Generator Drawer (when opened in Creative mode) */}
      {visualDrawerOpen && (
        <form
          onSubmit={handleGenerateVisual}
          className={`mx-3.5 mb-2 p-3.5 rounded-2xl border space-y-2.5 shrink-0 ${
            isLight
              ? 'bg-white border-slate-200 shadow-lg'
              : 'bg-gradient-to-b from-[#1A202D] to-[#131722] border-white/[0.11] shadow-[inset_0_1px_0_rgba(255,255,255,0.10),0_14px_32px_rgba(0,0,0,0.55)]'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className={`text-xs font-semibold ${isLight ? 'text-slate-900' : 'text-white'}`}>
              Créer une illustration / couverture
            </span>
            <button
              type="button"
              onClick={() => setVisualDrawerOpen(false)}
              aria-label="Fermer"
              className={`p-1 rounded-lg ${
                isLight
                  ? 'text-slate-400 hover:text-slate-700 hover:bg-slate-100'
                  : 'text-zinc-400 hover:text-white hover:bg-white/[0.07]'
              }`}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <input
            type="text"
            value={visualPrompt}
            onChange={(e) => setVisualPrompt(e.target.value)}
            placeholder="Ex. : Couverture élégante bleu nuit et or sur le commerce digital…"
            className={`w-full px-3 py-2 rounded-xl border text-xs focus:outline-none ${
              isLight
                ? 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400 focus:border-sky-500'
                : 'bg-[#0D1119] border-white/[0.10] text-zinc-100 placeholder:text-zinc-500 focus:border-cyan-400/50'
            }`}
          />
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              {(
                [
                  ['3:4', 'Couverture'],
                  ['16:9', 'Bannière'],
                  ['1:1', 'Sceau'],
                ] as const
              ).map(([r, label]) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setVisualRatio(r)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors border ${
                    visualRatio === r
                      ? isLight
                        ? 'bg-sky-50 text-sky-800 border-sky-200'
                        : 'bg-cyan-400/15 text-cyan-100 border-cyan-300/35'
                      : isLight
                        ? 'text-slate-600 hover:text-slate-900 bg-slate-100 border-slate-200'
                        : 'text-zinc-400 hover:text-zinc-200 bg-white/[0.05] border-white/[0.07]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              type="submit"
              disabled={!visualPrompt.trim() || generatingVisual}
              className={`px-3.5 py-1.5 rounded-xl disabled:opacity-40 text-xs font-semibold transition-colors ${
                isLight
                  ? 'bg-slate-900 hover:bg-slate-800 text-white'
                  : 'bg-white hover:bg-zinc-100 text-[#0B0E14] shadow-[0_4px_12px_rgba(255,255,255,0.14)]'
              }`}
            >
              Générer
            </button>
          </div>
        </form>
      )}

      {/* Bottom Docked Heavy Sculpted Composer */}
      <div className="p-3.5 pt-2 shrink-0">
        <div
          className={`rounded-[18px] border transition-colors px-3.5 py-3 ${
            isLight
              ? 'bg-white border-slate-200 focus-within:border-sky-500 shadow-[0_8px_24px_rgba(15,23,42,0.08)]'
              : 'bg-gradient-to-b from-[#181D27]/95 to-[#131720]/95 border-white/[0.11] focus-within:border-cyan-400/45 shadow-[inset_0_1px_0_rgba(255,255,255,0.10),0_16px_40px_rgba(0,0,0,0.55)]'
          }`}
        >
          {attachment && (
            <div
              className={`mb-2.5 flex items-center gap-2 rounded-xl p-1.5 pr-2 border ${
                isLight
                  ? 'bg-slate-50 border-slate-200'
                  : 'bg-[#0F131C] border-white/[0.09]'
              }`}
            >
              <img
                src={attachment.previewUrl}
                alt={attachment.label}
                className="w-9 h-9 rounded-lg object-cover shrink-0 border border-white/10"
              />
              <span className={`text-xs truncate flex-1 ${isLight ? 'text-slate-700' : 'text-zinc-200'}`}>
                {attachment.label}
              </span>
              <button
                type="button"
                onClick={() => setAttachment(null)}
                aria-label="Retirer l’image"
                className={`p-1 rounded-md transition-colors ${
                  isLight
                    ? 'text-slate-400 hover:text-slate-700 hover:bg-slate-200'
                    : 'text-zinc-400 hover:text-white hover:bg-white/10'
                }`}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {selectedPassage && (
            <div
              className={`mb-2.5 rounded-[2px] border-l-2 border border-white/[0.08] px-2.5 py-2 flex items-start justify-between gap-2 ${
                isLight
                  ? 'bg-sky-50 border-slate-200 border-l-sky-600'
                  : 'bg-[#101624] border-l-cyan-400'
              }`}
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-1.5">
                  <Quote
                    className={`w-3 h-3 shrink-0 ${isLight ? 'text-sky-600' : 'text-cyan-300'}`}
                  />
                  <span
                    className={`text-[10.5px] font-semibold uppercase tracking-[0.07em] truncate ${
                      isLight ? 'text-sky-700' : 'text-cyan-300'
                    }`}
                  >
                    Page {selectedPassage.pageNumber}
                    {selectedPassage.sectionTitle ? ` · ${selectedPassage.sectionTitle}` : ''}
                  </span>
                </div>
                <p
                  className={`text-[11.5px] italic line-clamp-2 leading-snug ${
                    isLight ? 'text-slate-700' : 'text-zinc-300'
                  }`}
                >
                  « {selectedPassage.text} »
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPassage(null)}
                aria-label="Retirer le passage sélectionné"
                className={`p-1 rounded-[2px] shrink-0 transition-colors ${
                  isLight
                    ? 'text-slate-400 hover:text-slate-700 hover:bg-slate-200'
                    : 'text-zinc-400 hover:text-white hover:bg-white/10'
                }`}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <div className="flex items-start gap-2.5">
            <Feather
              className={`w-3.5 h-3.5 mt-1 shrink-0 ${
                isLight ? 'text-sky-600' : 'text-cyan-300'
              }`}
            />
            <textarea
              ref={textareaRef}
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  sendMessage();
                }
              }}
              placeholder="Discutez ou demandez à l’IA de modifier, dessiner, coller une image ou créer une version…"
              className={`w-full resize-none bg-transparent text-[13px] focus:outline-none leading-relaxed max-h-[140px] ${
                isLight
                  ? 'text-slate-900 placeholder:text-slate-400'
                  : 'text-zinc-100 placeholder:text-zinc-500'
              }`}
            />
          </div>

          {aiModels.length > 0 && onSelectModel && onSelectPowerLevel && (
            <div className="mt-2 flex items-center justify-between gap-2">
              <AiModelPowerSelector
                models={aiModels}
                selectedModelId={selectedModelId}
                powerLevel={powerLevel}
                onSelectModel={onSelectModel}
                onSelectPowerLevel={onSelectPowerLevel}
                hasPurchasedCredits={hasPurchasedCredits}
                onRequirePaidCredits={() => onOpenPricing?.('ai')}
                disabled={streaming}
                direction="up"
                align="left"
                compact
                theme={isLight ? 'adaptive' : 'dark'}
                fallbackLabel="IA Plume"
              />
            </div>
          )}

          <div className="mt-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleImageUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                title="Joindre une image"
                aria-label="Joindre une image"
                className={`w-7 h-7 rounded-full border flex items-center justify-center transition-colors shrink-0 ${
                  isLight
                    ? 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-600 hover:text-slate-900'
                    : 'bg-white/[0.06] hover:bg-white/[0.12] border-white/[0.10] shadow-[inset_0_1px_0_rgba(255,255,255,0.09)] text-zinc-300 hover:text-white'
                }`}
              >
                <ImagePlus className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => setVisualDrawerOpen((v) => !v)}
                title="Générer un visuel / schéma / couverture IA"
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  visualDrawerOpen
                    ? isLight
                      ? 'bg-sky-50 border-sky-200 text-sky-800'
                      : 'bg-cyan-400/15 border-cyan-300/35 text-cyan-100'
                    : isLight
                      ? 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200'
                      : 'bg-white/[0.05] border-white/[0.09] text-zinc-300 hover:text-white hover:bg-white/[0.10]'
                }`}
              >
                <Palette className="w-3 h-3" />
                <span>Visuel</span>
              </button>

              <button
                type="button"
                onClick={() => setAutoApplyArms((v) => !v)}
                title={
                  autoApplyArms
                    ? 'Bras IA en mode automatique : applique directement les modifications sur la Version modifiée'
                    : 'Bras IA avec validation : propose les actions à confirmer en 1 clic'
                }
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  autoApplyArms
                    ? isLight
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                      : 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                    : isLight
                      ? 'bg-slate-100 border-slate-200 text-slate-600 hover:text-slate-900'
                      : 'bg-white/[0.05] border-white/[0.09] text-zinc-300 hover:text-white hover:bg-white/[0.10]'
                }`}
              >
                <Wrench className="w-3 h-3" />
                <span>{autoApplyArms ? 'Bras auto' : 'Validation'}</span>
              </button>

              {captureCurrentPageImage && (
                <button
                  type="button"
                  onClick={handleCaptureCurrentPage}
                  disabled={capturingPage}
                  title={`Capturer visuellement la page ${currentPage} pour que l’IA la voie`}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-full border text-[11px] font-medium disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 ${
                    isLight
                      ? 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-700'
                      : 'bg-white/[0.05] hover:bg-white/[0.10] border-white/[0.09] text-zinc-200 hover:text-white'
                  }`}
                >
                  {capturingPage ? (
                    <Loader2 className={`w-3 h-3 animate-spin ${isLight ? 'text-sky-600' : 'text-cyan-300'}`} />
                  ) : (
                    <Camera className={`w-3 h-3 ${isLight ? 'text-slate-500' : 'text-zinc-400'}`} />
                  )}
                  <span className="hidden sm:inline">Voir p.{currentPage}</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {speechSupported && (
                <button
                  type="button"
                  onClick={toggleVoiceInput}
                  title={listening ? 'Arrêter la dictée' : 'Dicter au micro'}
                  aria-label={listening ? 'Arrêter la dictée' : 'Dicter au micro'}
                  className={`w-7 h-7 rounded-full border flex items-center justify-center transition-colors ${
                    listening
                      ? 'bg-red-500/20 border-red-400/40 text-red-400'
                      : isLight
                        ? 'bg-slate-100 border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-200'
                        : 'bg-white/[0.05] border-white/[0.09] text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.11]'
                  }`}
                >
                  {listening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                </button>
              )}

              {streaming ? (
                <button
                  type="button"
                  onClick={handleStopStreaming}
                  title="Arrêter"
                  aria-label="Arrêter"
                  className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors ${
                    isLight
                      ? 'bg-slate-900 text-white hover:bg-slate-800'
                      : 'bg-white text-[#0B0E14] hover:bg-zinc-200 shadow-[0_4px_14px_rgba(255,255,255,0.2)]'
                  }`}
                >
                  <Square className="w-3 h-3 fill-current" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => sendMessage()}
                  disabled={!input.trim() && !selectedPassage}
                  title="Envoyer"
                  aria-label="Envoyer le message"
                  className={`w-8 h-8 rounded-full flex items-center justify-center transition-all ${
                    isLight
                      ? 'bg-slate-900 text-white hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400'
                      : 'bg-white text-[#0B0E14] hover:bg-zinc-100 disabled:bg-white/[0.08] disabled:text-zinc-600 shadow-[0_4px_14px_rgba(255,255,255,0.18)] disabled:shadow-none'
                  }`}
                >
                  <ArrowUp className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}
