import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  CheckCircle2,
  Copy,
  ImagePlus,
  Loader2,
  MessageSquarePlus,
  Mic,
  MicOff,
  Palette,
  Play,
  Plus,
  Quote,
  Send,
  Square,
  Undo2,
  Wrench,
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
import { AiModelPowerSelector } from '../../AiModelPowerSelector';
import type { AiPowerLevel, AppAiModelOption } from '../../../services/appAiModelsService';
import { plumeStudioApi, type PlumeCreditsInfo } from '../../../services/plumeStudioApi';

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

export interface PendingImageAttachment {
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  data: string;
  previewUrl: string;
  label: string;
}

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
  error?: boolean;
  errorCode?: string;
}

interface AssistantPanelProps {
  mode: 'creative' | 'pdf';
  documentMode?: 'pdf-faithful' | 'docx-faithful' | 'creative';
  isViewingOriginal?: boolean;
  onExecuteAiActions?: (
    actions: PlumeAiProposedAction[],
    attachedImage?: PendingImageAttachment | null
  ) => Promise<PlumeActionExecOutcome[]>;
  onUndoLastAiEdit?: () => void;
  theme?: WorkspaceTheme;
  documentId: string;
  documentTitle: string;
  currentPage: number;
  totalPages: number;
  getCurrentPageText: () => Promise<string>;
  getDocumentOutline: () => string | Promise<string>;
  captureCurrentPageImage?: () => Promise<PendingImageAttachment | null>;
  onJumpToPage: (page: number) => void;
  onAddNoteFromAssistant?: (page: number, text: string) => void;
  creativeDocument?: CreativeDocument;
  onApplyCreativeDocument?: (nextDoc: CreativeDocument) => void;
  onSaveGeneratedAsset?: (asset: StudioAsset) => void;
  onApplyVisualToCover?: (dataUrl: string) => void;
  onInsertVisualInCurrentSection?: (dataUrl: string, caption: string) => void;
  pendingVersionRequest?: PendingVersionRequest | null;
  onConsumePendingVersionRequest?: () => void;
  onCreateVersionReady?: (version: ProjectVersion) => void;
  onVersionCreatingChange?: (busy: boolean) => void;
  pendingSelection?: PendingDocumentSelection | null;
  onConsumePendingSelection?: () => void;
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
    if (match.index > lastIndex) nodes.push(text.slice(lastIndex, match.index));
    const full = match[0];
    if (full.startsWith('**') && full.endsWith('**')) {
      nodes.push(
        <strong key={`${keyPrefix}-b-${idx++}`} className={`font-semibold ${isLight ? 'text-slate-950' : 'text-white'}`}>
          {full.slice(2, -2)}
        </strong>
      );
    } else if (full.startsWith('`') && full.endsWith('`')) {
      nodes.push(
        <code
          key={`${keyPrefix}-c-${idx++}`}
          className={`px-1 py-0.5 rounded font-mono text-[12px] ${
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
            className={`inline font-semibold underline underline-offset-2 cursor-pointer ${
              isLight ? 'text-blue-700 hover:text-blue-900' : 'text-cyan-300 hover:text-cyan-200'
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

  if (lastIndex < text.length) nodes.push(text.slice(lastIndex));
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
      blocks.push(<div key={`sp-${lineIdx}`} className="h-1.5" />);
      return;
    }

    const headingMatch = trimmed.match(/^#{1,3}\s+(.+)$/);
    if (headingMatch) {
      blocks.push(
        <p key={`h-${lineIdx}`} className={`font-bold text-[13.5px] pt-1 ${isLight ? 'text-slate-950' : 'text-white'}`}>
          {renderInlineTokens(headingMatch[1], totalPages, onJumpToPage, `h-${lineIdx}`, isLight)}
        </p>
      );
      return;
    }

    const numMatch = trimmed.match(/^(\d+\.)\s+(.+)$/);
    if (numMatch) {
      blocks.push(
        <div key={`ol-${lineIdx}`} className="flex items-start gap-2">
          <span className={`font-semibold tabular-nums shrink-0 ${isLight ? 'text-slate-800' : 'text-zinc-200'}`}>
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
          <span className={isLight ? 'text-slate-400' : 'text-zinc-400'}>•</span>
          <span className="flex-1">
            {renderInlineTokens(bulletMatch[1], totalPages, onJumpToPage, `ul-${lineIdx}`, isLight)}
          </span>
        </div>
      );
      return;
    }

    blocks.push(
      <p key={`p-${lineIdx}`} className="leading-[1.62]">
        {renderInlineTokens(trimmed, totalPages, onJumpToPage, `p-${lineIdx}`, isLight)}
      </p>
    );
  });

  return (
    <div className={`chat-selectable select-text space-y-1 text-[13.5px] ${isLight ? 'text-slate-800' : 'text-zinc-100'}`}>
      {blocks}
    </div>
  );
}

/**
 * Assistant IA Plume Studio — Messages utilisateur ET réponses IA écrits directement
 * dans le fond de la page (AUCUNE grosse bulle sombre ni boîte autour du texte),
 * champ de saisie sobre ancré en bas avec remontée clavier mobile, Auto-Vision PDF
 * et exécution directe fiable sur la Version modifiée (Original préservé à droite).
 */
export function AssistantPanel({
  mode,
  documentMode = mode === 'creative' ? 'creative' : 'pdf-faithful',
  isViewingOriginal = false,
  onExecuteAiActions,
  onUndoLastAiEdit,
  theme = 'light',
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
  // Action directe activée par défaut pour que l'IA manipule immédiatement la Version modifiée (Original toujours intact!)
  const [autoApplyArms, setAutoApplyArms] = useState(true);
  const [selectedActionsByMsg, setSelectedActionsByMsg] = useState<Record<string, Record<string, boolean>>>({});
  const [executingMsgId, setExecutingMsgId] = useState<string | null>(null);
  const [actionResultsByMsg, setActionResultsByMsg] = useState<Record<string, PlumeActionExecOutcome[]>>({});
  const [dismissedActionsByMsg, setDismissedActionsByMsg] = useState<Record<string, boolean>>({});
  const [attachment, setAttachment] = useState<PendingImageAttachment | null>(null);
  const [selectedPassage, setSelectedPassage] = useState<{
    pageNumber: number;
    sectionTitle?: string;
    text: string;
  } | null>(null);
  const [capturingPage, setCapturingPage] = useState(false);

  const [visualDrawerOpen, setVisualDrawerOpen] = useState(false);
  const [visualPrompt, setVisualPrompt] = useState('');
  const [visualRatio, setVisualRatio] = useState<'3:4' | '16:9' | '1:1'>('16:9');
  const [generatingVisual, setGeneratingVisual] = useState(false);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [notedId, setNotedId] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [keyboardOffset, setKeyboardOffset] = useState(0);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const handledVersionReqIdRef = useRef<number | null>(null);
  const handledSelectionReqIdRef = useRef<number | null>(null);

  // Remontée fluide du champ de saisie au-dessus du clavier virtuel mobile
  useEffect(() => {
    if (typeof window === 'undefined' || !window.visualViewport) return;
    const updateKb = () => {
      if (window.innerWidth >= 1024) {
        setKeyboardOffset(0);
        return;
      }
      const vv = window.visualViewport;
      if (!vv) return;
      const diff = Math.max(0, Math.round(window.innerHeight - vv.height - (vv.offsetTop || 0)));
      setKeyboardOffset(diff > 75 ? diff : 0);
    };
    window.visualViewport.addEventListener('resize', updateKb);
    window.visualViewport.addEventListener('scroll', updateKb);
    return () => {
      window.visualViewport?.removeEventListener('resize', updateKb);
      window.visualViewport?.removeEventListener('scroll', updateKb);
    };
  }, []);

  // Chargement historique D1 du projet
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
    ta.style.height = `${Math.min(132, Math.max(38, ta.scrollHeight))}px`;
  }, [input]);

  const speechSupported =
    typeof window !== 'undefined' &&
    Boolean(
      (window as unknown as { SpeechRecognition?: SpeechRecognitionCtor }).SpeechRecognition ||
        (window as unknown as { webkitSpeechRecognition?: SpeechRecognitionCtor }).webkitSpeechRecognition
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
      (window as unknown as { webkitSpeechRecognition?: SpeechRecognitionCtor }).webkitSpeechRecognition;
    if (!Ctor) return;
    const rec = new Ctor();
    rec.lang = 'fr-FR';
    rec.continuous = false;
    rec.interimResults = false;
    rec.onresult = (event) => {
      const tr = event.results?.[0]?.[0]?.transcript?.trim();
      if (tr) setInput((prev) => (prev ? `${prev} ${tr}` : tr));
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      const idx = res.indexOf(',');
      if (idx === -1) return;
      setAttachment({
        mimeType: file.type as PendingImageAttachment['mimeType'],
        data: res.slice(idx + 1),
        previewUrl: res,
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
      text: `Générer un visuel (${visualRatio}) : ${cleaned}`,
      createdAt: new Date().toISOString(),
    };
    const assistantId = `a-vis-${Date.now() + 1}`;
    setMessages((prev) => [...prev, userMsg, { id: assistantId, role: 'assistant', text: '', createdAt: new Date().toISOString() }]);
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
      if (data.creditsRemaining !== undefined) onCreditsUpdated?.(data.creditsRemaining);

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
                text: 'Visuel créé et sauvegardé dans votre espace cloud. Cliquez ci-dessous pour le placer sur le document.',
                generatedVisual: { dataUrl: asset.dataUrl, label: asset.label, aspectRatio: asset.aspectRatio },
              }
            : m
        )
      );
    } catch (err: any) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? { ...m, text: err?.message || 'Erreur lors de la création du visuel.', error: true, errorCode: err?.code }
            : m
        )
      );
    } finally {
      setGeneratingVisual(false);
    }
  };

  const runCreateVersionFlow = async (instruction: string, requestedLabel?: string) => {
    const cleaned = instruction.trim();
    if (!cleaned || streaming) return;

    const userMsg: AssistantMessage = {
      id: `u-ver-${Date.now()}`,
      role: 'user',
      text: requestedLabel
        ? `Créer une nouvelle version « ${requestedLabel} » : ${cleaned}`
        : `Créer une nouvelle version : ${cleaned}`,
      createdAt: new Date().toISOString(),
    };
    const assistantId = `a-ver-${Date.now() + 1}`;
    setMessages((prev) => [...prev, userMsg, { id: assistantId, role: 'assistant', text: '', createdAt: new Date().toISOString() }]);
    setInput('');
    setAttachment(null);
    setStreaming(true);
    setCreatingVersion(true);
    onVersionCreatingChange?.(true);

    try {
      const pageText = !creativeDocument ? await getCurrentPageText() : '';
      const outline = !creativeDocument ? await Promise.resolve(getDocumentOutline()) : '';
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
      if (data.creditsRemaining !== undefined) onCreditsUpdated?.(data.creditsRemaining);

      const newVersion: ProjectVersion = {
        id: `ver_${Date.now()}`,
        label: data.versionLabel || requestedLabel || 'Nouvelle version',
        description: cleaned,
        createdAt: new Date().toISOString(),
        kind: 'creative',
        document: data.document,
      };
      onCreateVersionReady?.(newVersion);

      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                text: `**Nouvelle version « ${newVersion.label} » créée et affichée à gauche devant l’Original.**\n\n${data.summaryNote || ''}`,
              }
            : m
        )
      );
    } catch (err: any) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? { ...m, text: err?.message || 'Impossible de créer cette version.', error: true, errorCode: err?.code }
            : m
        )
      );
    } finally {
      setStreaming(false);
      setCreatingVersion(false);
      onVersionCreatingChange?.(false);
    }
  };

  useEffect(() => {
    if (!pendingVersionRequest || handledVersionReqIdRef.current === pendingVersionRequest.id) return;
    handledVersionReqIdRef.current = pendingVersionRequest.id;
    onConsumePendingVersionRequest?.();
    void runCreateVersionFlow(pendingVersionRequest.instruction, pendingVersionRequest.label);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingVersionRequest]);

  useEffect(() => {
    if (!pendingSelection || handledSelectionReqIdRef.current === pendingSelection.id) return;
    handledSelectionReqIdRef.current = pendingSelection.id;
    onConsumePendingSelection?.();

    const quote = {
      pageNumber: pendingSelection.pageNumber,
      sectionTitle: pendingSelection.sectionTitle,
      text: pendingSelection.text,
    };
    if (pendingSelection.immediateAction === 'correct') {
      void sendMessage('Corrige les fautes et remplace ce passage directement dans le document.', quote);
      return;
    }
    if (pendingSelection.immediateAction === 'improve') {
      void sendMessage('Reformule ce passage de façon plus claire et professionnelle dans le document.', quote);
      return;
    }
    setSelectedPassage(quote);
    window.setTimeout(() => textareaRef.current?.focus(), 40);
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
    overrideQuote?: { pageNumber: number; sectionTitle?: string; text: string } | null
  ) => {
    const activeQuote = overrideQuote !== undefined ? overrideQuote : selectedPassage;
    const rawText = (overrideText ?? input).trim();
    const text = rawText || (activeQuote ? 'Analyse et améliore ce passage.' : '');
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
    setMessages([...nextHistory, { id: assistantId, role: 'assistant', text: '', createdAt: new Date().toISOString() }]);
    setInput('');
    setAttachment(null);
    setSelectedPassage(null);
    setStreaming(true);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const pageText = await getCurrentPageText();
      const documentOutline = await Promise.resolve(getDocumentOutline());

      // Auto-Vision : si la page PDF active a très peu de texte (scan/image), on la capture automatiquement pour que l'IA la voie !
      let effectiveImage = currentAttachment;
      if (!effectiveImage && documentMode === 'pdf-faithful' && pageText.trim().length < 40 && captureCurrentPageImage) {
        effectiveImage = await captureCurrentPageImage().catch(() => null);
      }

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
          imageAttachment: effectiveImage
            ? { mimeType: effectiveImage.mimeType, data: effectiveImage.data, label: effectiveImage.label }
            : null,
          modelId: selectedModelId || undefined,
          powerLevel,
        },
        {
          onDelta: (chunk) => {
            accumulated += chunk;
            const snapshot = accumulated;
            setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, text: snapshot } : m)));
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
                        `J’ai préparé ${actions.length} modification(s) sur votre Version modifiée.`,
                    }
                  : m
              )
            );
          },
          onDone: (meta) => {
            if (meta.creditsRemaining !== undefined) onCreditsUpdated?.(meta.creditsRemaining);
            if (autoApplyArms && receivedActions.length > 0 && onExecuteAiActions) {
              void handleExecuteMessageActions(assistantId, receivedActions, currentAttachment);
            }
          },
          onError: (errMsg, errCode) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, text: accumulated ? `${accumulated}\n\n${errMsg}` : errMsg, error: true, errorCode: errCode }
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
                  text: err?.message || 'Impossible de joindre l’assistant. Vérifiez votre connexion.',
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
    if (documentId) plumeStudioApi.clearChatHistory(documentId).catch(() => {});
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {}
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1800);
  };

  const handleSaveAsNote = (id: string, text: string) => {
    if (!onAddNoteFromAssistant) return;
    onAddNoteFromAssistant(currentPage, text.replace(/\*\*/g, '').replace(/\s+/g, ' ').trim().slice(0, 220));
    setNotedId(id);
    window.setTimeout(() => setNotedId((curr) => (curr === id ? null : curr)), 1800);
  };

  const pageBg = isLight ? 'bg-white text-slate-800' : 'bg-[#0E131D] text-zinc-100';
  const borderCol = isLight ? 'border-slate-200' : 'border-slate-800';

  return (
    <aside className={`flex flex-col h-full ${pageBg}`}>
      {/* En-tête sobre du panneau Assistant */}
      <div className={`h-11 px-3.5 flex items-center justify-between shrink-0 border-b ${borderCol}`}>
        <div className="flex items-center gap-2 min-w-0">
          <span className={`text-[13px] font-bold tracking-tight truncate ${isLight ? 'text-slate-900' : 'text-white'}`}>
            Assistant Plume
          </span>
          <span className={`text-[11px] font-mono tabular-nums ${isLight ? 'text-slate-400' : 'text-zinc-500'}`}>
            p.{currentPage}/{totalPages}
          </span>
        </div>

        <button
          type="button"
          onClick={handleResetChat}
          title="Nouvelle discussion"
          aria-label="Nouvelle discussion"
          className={`h-7 px-2 rounded-md border text-[11px] font-semibold inline-flex items-center gap-1 transition cursor-pointer ${
            isLight
              ? 'bg-white hover:bg-slate-100 border-slate-300 text-slate-700'
              : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-zinc-200'
          }`}
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Nouveau</span>
        </button>
      </div>

      {/* ===================================================================== */}
      {/* FLUX DE CONVERSATION — ÉCRIT DIRECTEMENT DANS LE FOND DE LA PAGE      */}
      {/* (ZÉRO bulle sombre, ZÉRO boîte autour des messages utilisateur ou IA)  */}
      {/* ===================================================================== */}
      <div
        ref={scrollRef}
        className={`flex-1 min-h-0 overflow-y-auto px-4 py-4 ${isLight ? '' : 'dark-scroll'}`}
        style={keyboardOffset > 0 ? { paddingBottom: `${keyboardOffset + 24}px` } : undefined}
      >
        {messages.length === 0 ? (
          <div className="py-10 px-2 space-y-3">
            <p className={`text-[13.5px] font-semibold ${isLight ? 'text-slate-900' : 'text-white'}`}>
              Comment puis-je vous aider sur « {documentTitle} » ?
            </p>
            <p className={`text-[12.5px] leading-relaxed ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
              Posez une question ou demandez directement de corriger un texte, rédiger un paragraphe,
              insérer un tableau, coller une image ou ajouter une page de garde. Votre{' '}
              <strong>Original</strong> reste toujours intact à droite.
            </p>
            <div className="pt-2 space-y-1.5">
              {[
                'Corrige les fautes et améliore la clarté de cette page',
                'Ajoute une page de garde professionnelle devant ce document',
                'Insère un tableau récapitulatif propre sur cette page',
              ].map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => void sendMessage(s)}
                  className={`block w-full text-left px-2.5 py-2 rounded-md text-[12px] font-medium transition cursor-pointer border ${
                    isLight
                      ? 'border-slate-200 hover:border-blue-400 hover:bg-blue-50/40 text-slate-700'
                      : 'border-slate-800 hover:border-cyan-500/50 hover:bg-white/[0.04] text-zinc-300'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
            {messages.map((msg, idx) => {
              const isLastWorking =
                (streaming || generatingVisual) && idx === messages.length - 1 && msg.role === 'assistant';

              if (msg.role === 'user') {
                return (
                  <div key={msg.id} className="py-3.5 first:pt-0 space-y-1.5">
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-[11px] font-bold uppercase tracking-wider ${
                          isLight ? 'text-blue-700' : 'text-cyan-400'
                        }`}
                      >
                        Vous
                      </span>
                    </div>

                    {msg.attachedPreviewUrl && (
                      <img
                        src={msg.attachedPreviewUrl}
                        alt={msg.attachedLabel || 'Image jointe'}
                        className={`max-w-[160px] max-h-[110px] rounded border object-cover ${borderCol}`}
                      />
                    )}

                    {msg.attachedQuote && (
                      <div
                        className={`border-l-2 pl-2.5 py-0.5 text-[12px] space-y-0.5 ${
                          isLight ? 'border-blue-600 text-slate-600' : 'border-cyan-400 text-zinc-400'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onJumpToPage(msg.attachedQuote!.pageNumber)}
                          className={`inline-flex items-center gap-1 text-[10.5px] font-bold uppercase cursor-pointer hover:underline ${
                            isLight ? 'text-blue-700' : 'text-cyan-300'
                          }`}
                        >
                          <Quote className="w-3 h-3" />
                          <span>Page {msg.attachedQuote.pageNumber}</span>
                        </button>
                        <p className="italic line-clamp-2">« {msg.attachedQuote.text} »</p>
                      </div>
                    )}

                    {/* Message utilisateur écrit directement dans le fond de la page (sans bulle ni boîte) */}
                    <p
                      className={`chat-selectable select-text text-[13.5px] leading-[1.6] whitespace-pre-wrap ${
                        isLight ? 'text-slate-900' : 'text-white'
                      }`}
                    >
                      {msg.text}
                    </p>
                  </div>
                );
              }

              return (
                <div key={msg.id} className="py-3.5 first:pt-0 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-[11px] font-bold uppercase tracking-wider ${
                        isLight ? 'text-slate-500' : 'text-zinc-400'
                      }`}
                    >
                      Assistant Plume
                    </span>
                    {!isLastWorking && msg.text && !msg.error && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleCopy(msg.id, msg.text)}
                          className={`inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded cursor-pointer ${
                            isLight ? 'text-slate-500 hover:text-slate-900' : 'text-zinc-400 hover:text-white'
                          }`}
                        >
                          {copiedId === msg.id ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                          <span>{copiedId === msg.id ? 'Copié' : 'Copier'}</span>
                        </button>
                        {onAddNoteFromAssistant && (
                          <button
                            type="button"
                            onClick={() => handleSaveAsNote(msg.id, msg.text)}
                            className={`inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded cursor-pointer ${
                              isLight ? 'text-slate-500 hover:text-slate-900' : 'text-zinc-400 hover:text-white'
                            }`}
                          >
                            <MessageSquarePlus className="w-3 h-3" />
                            <span>{notedId === msg.id ? 'Ajoutée' : 'Note'}</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Réponse IA écrite directement dans le fond de la page (AUCUN cadre entouré) */}
                  {msg.text ? (
                    msg.error ? (
                      <div className="space-y-2 text-[13px] text-red-600 dark:text-red-400">
                        <p className="leading-relaxed">{msg.text}</p>
                        {onOpenPricing &&
                          (msg.errorCode === 'INSUFFICIENT_CREDITS' || msg.errorCode === 'PAID_CREDITS_REQUIRED') && (
                            <button
                              type="button"
                              onClick={() => onOpenPricing('ai')}
                              className="px-3 py-1.5 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer"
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
                    )
                  ) : (
                    <div className={`flex items-center gap-2 text-xs py-1 ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />
                      <span>
                        {creatingVersion
                          ? 'Création de la nouvelle version…'
                          : generatingVisual
                            ? 'Création du visuel…'
                            : `Analyse et traitement de la page ${currentPage}…`}
                      </span>
                    </div>
                  )}

                  {/* Suivi / Validation des Bras IA exécutés sur le document */}
                  {msg.proposedActions && msg.proposedActions.length > 0 && !dismissedActionsByMsg[msg.id] && (() => {
                    const proposed = msg.proposedActions!;
                    const selMap = selectedActionsByMsg[msg.id] || {};
                    const isChecked = (aid: string) => selMap[aid] !== false;
                    const chosenActs = proposed.filter((a) => isChecked(a.id));
                    const execOutcomes = actionResultsByMsg[msg.id];
                    const isRunning = executingMsgId === msg.id;

                    return (
                      <div
                        className={`rounded-lg border p-2.5 space-y-2 ${
                          isLight ? 'bg-slate-50 border-slate-300' : 'bg-slate-900/70 border-slate-700'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <Wrench className="w-3.5 h-3.5 text-blue-600" />
                            <span className={`text-[11.5px] font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>
                              {execOutcomes
                                ? `Actions appliquées (${execOutcomes.filter((r) => r.ok).length}/${execOutcomes.length})`
                                : `Modifications prêtes (${proposed.length})`}
                            </span>
                          </div>
                          {execOutcomes && onUndoLastAiEdit && (
                            <button
                              type="button"
                              onClick={onUndoLastAiEdit}
                              className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded border cursor-pointer ${
                                isLight
                                  ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                                  : 'bg-slate-800 border-slate-600 text-zinc-200 hover:bg-slate-700'
                              }`}
                            >
                              <Undo2 className="w-3 h-3" />
                              <span>Annuler</span>
                            </button>
                          )}
                        </div>

                        <div className="space-y-1">
                          {proposed.map((act) => {
                            const outcome = execOutcomes?.find((r) => r.actionId === act.id);
                            return (
                              <label
                                key={act.id}
                                className="flex items-start gap-2 text-[12px] py-0.5 cursor-pointer"
                              >
                                {!execOutcomes ? (
                                  <input
                                    type="checkbox"
                                    checked={isChecked(act.id)}
                                    onChange={(e) =>
                                      setSelectedActionsByMsg((prev) => ({
                                        ...prev,
                                        [msg.id]: { ...(prev[msg.id] || {}), [act.id]: e.target.checked },
                                      }))
                                    }
                                    className="mt-0.5 accent-blue-600 shrink-0"
                                  />
                                ) : (
                                  <CheckCircle2
                                    className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${
                                      outcome?.ok ? 'text-emerald-600' : 'text-red-500'
                                    }`}
                                  />
                                )}
                                <div className="min-w-0 flex-1">
                                  <span className={`font-semibold ${isLight ? 'text-slate-900' : 'text-zinc-100'}`}>
                                    {act.label}
                                  </span>
                                  {act.page && (
                                    <span className="ml-1.5 text-[10.5px] font-mono text-blue-600 dark:text-cyan-400">
                                      p.{act.page}
                                    </span>
                                  )}
                                  <p className={`text-[11px] ${isLight ? 'text-slate-600' : 'text-zinc-400'}`}>
                                    {outcome ? outcome.message : act.summary}
                                  </p>
                                </div>
                              </label>
                            );
                          })}
                        </div>

                        {!execOutcomes && onExecuteAiActions && (
                          <div className="flex items-center gap-2 pt-1">
                            <button
                              type="button"
                              disabled={isRunning || chosenActs.length === 0}
                              onClick={() =>
                                void handleExecuteMessageActions(msg.id, chosenActs, msg.attachedImageForAction)
                              }
                              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold disabled:opacity-45 cursor-pointer"
                            >
                              {isRunning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3 h-3 fill-current" />}
                              <span>{isRunning ? 'Application…' : `Appliquer (${chosenActs.length})`}</span>
                            </button>
                            <button
                              type="button"
                              disabled={isRunning}
                              onClick={() => setDismissedActionsByMsg((prev) => ({ ...prev, [msg.id]: true }))}
                              className={`px-2.5 py-1.5 rounded-md text-xs font-semibold border cursor-pointer ${
                                isLight
                                  ? 'bg-white border-slate-300 text-slate-600 hover:bg-slate-100'
                                  : 'bg-slate-800 border-slate-700 text-zinc-300 hover:bg-slate-700'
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
                    <div className={`rounded-lg overflow-hidden border ${borderCol}`}>
                      <img
                        src={msg.generatedVisual.dataUrl}
                        alt={msg.generatedVisual.label}
                        className="w-full max-h-[220px] object-contain bg-white"
                      />
                      {(onApplyVisualToCover || onInsertVisualInCurrentSection) && (
                        <div className={`p-2 flex items-center gap-2 border-t ${borderCol}`}>
                          {mode === 'creative' && onApplyVisualToCover && (
                            <button
                              type="button"
                              onClick={() => onApplyVisualToCover?.(msg.generatedVisual!.dataUrl)}
                              className={`flex-1 px-2.5 py-1.5 rounded-md border text-[11.5px] font-semibold cursor-pointer ${
                                isLight ? 'bg-white border-slate-300 text-slate-700' : 'bg-slate-800 border-slate-700 text-zinc-100'
                              }`}
                            >
                              Couverture
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              onInsertVisualInCurrentSection?.(msg.generatedVisual!.dataUrl, msg.generatedVisual!.label)
                            }
                            className="flex-1 px-2.5 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-[11.5px] font-bold cursor-pointer"
                          >
                            Insérer dans la page
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Générateur de visuel IA dépliable */}
      {visualDrawerOpen && (
        <form onSubmit={handleGenerateVisual} className={`mx-3 mb-2 p-3 rounded-lg border space-y-2 shrink-0 ${borderCol} ${isLight ? 'bg-slate-50' : 'bg-slate-900'}`}>
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold">Générer un visuel / schéma IA</span>
            <button type="button" onClick={() => setVisualDrawerOpen(false)} className="p-1 cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <input
            type="text"
            value={visualPrompt}
            onChange={(e) => setVisualPrompt(e.target.value)}
            placeholder="Décrivez le schéma, la couverture ou l'illustration…"
            className={`w-full px-2.5 py-1.5 rounded border text-xs focus:outline-none focus:border-blue-500 ${
              isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-white'
            }`}
          />
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              {([['16:9', 'Bannière'], ['3:4', 'Couverture'], ['1:1', 'Carré']] as const).map(([r, label]) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setVisualRatio(r)}
                  className={`px-2 py-1 rounded text-[11px] font-semibold border cursor-pointer ${
                    visualRatio === r
                      ? 'bg-blue-600 text-white border-blue-600'
                      : isLight
                        ? 'bg-white border-slate-300 text-slate-700'
                        : 'bg-slate-800 border-slate-700 text-zinc-300'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              type="submit"
              disabled={!visualPrompt.trim() || generatingVisual}
              className="px-3 py-1 rounded bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold disabled:opacity-45 cursor-pointer"
            >
              Créer
            </button>
          </div>
        </form>
      )}

      {/* ===================================================================== */}
      {/* CHAMP DE SAISIE SOBRE ANCRÉ AU BAS DE LA PAGE (STYLE FOND PROPRE)     */}
      {/* ===================================================================== */}
      <div
        className={`shrink-0 border-t px-3 py-2.5 space-y-2 ${borderCol} ${isLight ? 'bg-[#f8fafc]' : 'bg-[#0B0F18]'}`}
        style={{
          transform: keyboardOffset > 0 ? `translateY(-${keyboardOffset}px)` : undefined,
          transition: 'transform 0.16s ease-out',
        }}
      >
        {attachment && (
          <div className={`flex items-center gap-2 rounded-md p-1.5 pr-2 border ${borderCol} ${isLight ? 'bg-white' : 'bg-slate-900'}`}>
            <img src={attachment.previewUrl} alt={attachment.label} className="w-8 h-8 rounded object-cover shrink-0" />
            <span className="text-xs truncate flex-1">{attachment.label}</span>
            <button type="button" onClick={() => setAttachment(null)} className="p-1 cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {selectedPassage && (
          <div className={`flex items-start justify-between gap-2 border-l-2 pl-2 py-0.5 text-xs ${isLight ? 'border-blue-600 text-slate-600' : 'border-cyan-400 text-zinc-300'}`}>
            <p className="italic line-clamp-2 flex-1">
              Page {selectedPassage.pageNumber} : « {selectedPassage.text} »
            </p>
            <button type="button" onClick={() => setSelectedPassage(null)} className="p-0.5 cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <textarea
          ref={textareaRef}
          rows={1}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void sendMessage();
            }
          }}
          placeholder="Écrivez à l’assistant pour modifier, corriger ou enrichir ce document…"
          className={`w-full resize-none bg-transparent text-[13.5px] leading-relaxed focus:outline-none max-h-[132px] ${
            isLight ? 'text-slate-900 placeholder:text-slate-400' : 'text-white placeholder:text-zinc-500'
          }`}
        />

        {aiModels.length > 0 && onSelectModel && onSelectPowerLevel && (
          <div className="flex items-center justify-between gap-2">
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

        <div className="flex items-center justify-between gap-1.5 pt-0.5">
          <div className="flex items-center gap-1 min-w-0">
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
              className={`h-7 px-2 rounded border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                isLight
                  ? 'bg-white hover:bg-slate-100 border-slate-300 text-slate-700'
                  : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-zinc-200'
              }`}
            >
              <ImagePlus className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setVisualDrawerOpen((v) => !v)}
              title="Générer un visuel IA"
              className={`h-7 px-2 rounded border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                visualDrawerOpen
                  ? 'bg-blue-600 border-blue-600 text-white'
                  : isLight
                    ? 'bg-white hover:bg-slate-100 border-slate-300 text-slate-700'
                    : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-zinc-200'
              }`}
            >
              <Palette className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Visuel</span>
            </button>

            <button
              type="button"
              onClick={() => setAutoApplyArms((v) => !v)}
              title={
                autoApplyArms
                  ? 'Action directe activée : l’IA modifie immédiatement la Version modifiée'
                  : 'Validation manuelle : l’IA propose les actions avant d’appliquer'
              }
              className={`h-7 px-2 rounded border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                autoApplyArms
                  ? isLight
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                    : 'bg-emerald-950/60 border-emerald-600 text-emerald-300'
                  : isLight
                    ? 'bg-white border-slate-300 text-slate-600'
                    : 'bg-slate-800 border-slate-700 text-zinc-300'
              }`}
            >
              <Wrench className="w-3 h-3" />
              <span>{autoApplyArms ? 'Direct' : 'Validation'}</span>
            </button>

            {captureCurrentPageImage && (
              <button
                type="button"
                onClick={handleCaptureCurrentPage}
                disabled={capturingPage}
                title={`Envoyer une capture visuelle de la page ${currentPage} à l’IA`}
                className={`h-7 px-2 rounded border text-[11px] font-semibold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer ${
                  isLight
                    ? 'bg-white hover:bg-slate-100 border-slate-300 text-slate-700'
                    : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-zinc-200'
                }`}
              >
                {capturingPage ? <Loader2 className="w-3 h-3 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
                <span className="hidden sm:inline">p.{currentPage}</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {speechSupported && (
              <button
                type="button"
                onClick={toggleVoiceInput}
                title={listening ? 'Arrêter la dictée' : 'Dicter au micro'}
                className={`w-7 h-7 rounded border flex items-center justify-center cursor-pointer ${
                  listening
                    ? 'bg-red-600 border-red-600 text-white'
                    : isLight
                      ? 'bg-white hover:bg-slate-100 border-slate-300 text-slate-700'
                      : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-zinc-200'
                }`}
              >
                {listening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
              </button>
            )}

            {streaming ? (
              <button
                type="button"
                onClick={() => {
                  abortControllerRef.current?.abort();
                  setStreaming(false);
                }}
                title="Arrêter"
                className="h-7 px-3 rounded-md bg-red-600 hover:bg-red-700 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <Square className="w-3 h-3 fill-current" />
                <span>Stop</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void sendMessage()}
                disabled={!input.trim() && !selectedPassage}
                className="h-7 px-3 rounded-md bg-[#2457D6] hover:bg-[#1D46B3] disabled:opacity-40 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <Send className="w-3 h-3" />
                <span>Envoyer</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
}
