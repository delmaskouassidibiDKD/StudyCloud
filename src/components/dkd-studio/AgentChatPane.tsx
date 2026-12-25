import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUp,
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  ClipboardList,
  FileCode2,
  GitBranch,
  HelpCircle,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Loader2,
  Lock,
  Mic,
  MicOff,
  Paperclip,
  Plug,
  RotateCcw,
  Shield,
  ShieldCheck,
  ShieldQuestion,
  Square,
  Terminal,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  StudioActivityItem,
  StudioChatMessage,
  StudioCreditsState,
  StudioFileDiff,
  StudioLiveAgentState,
  StudioModelOption,
  StudioPendingInteraction,
  StudioPermissionMode,
  StudioQaReport,
} from './types';

import { AiModelPowerSelector } from '../AiModelPowerSelector';
import type { AiPowerLevel, AppAiModelOption } from '../../services/appAiModelsService';

interface AgentChatPaneProps {
  messages: StudioChatMessage[];
  isRunning: boolean;
  liveState?: StudioLiveAgentState | null;
  statusNote?: string;
  onStopAgent?: () => void;
  models: StudioModelOption[];
  selectedModel: string;
  onSelectModel: (id: string) => void;
  powerLevel?: AiPowerLevel;
  onSelectPowerLevel?: (level: AiPowerLevel) => void;
  onRequirePaidCredits?: (model: AppAiModelOption) => void;
  credits: StudioCreditsState | null;
  onOpenCredits: () => void;
  onSendPrompt: (params: {
    prompt: string;
    mode: 'agent' | 'lite' | 'plan';
    imageDataUrl?: string | null;
  }) => void;
  onOpenPlanner: () => void;
  onJumpToFile: (path: string) => void;
  onOpenTerminal?: () => void;
  onRollbackSnapshot: (snapshot: Record<string, string>) => void;
  onClearChat: () => void;
  permissionMode?: StudioPermissionMode;
  onChangePermissionMode?: (mode: StudioPermissionMode) => void;
  onRespondInteraction?: (params: {
    interactionId: string;
    decision: 'approved' | 'rejected' | 'answered';
    answer?: string;
  }) => Promise<void> | void;
  mcpToolsCount?: number;
  onOpenMcpModal?: () => void;
  onNotify?: (kind: 'success' | 'error' | 'info', msg: string) => void;
}

const PERMISSION_MODE_META: Record<
  StudioPermissionMode,
  { label: string; shortLabel: string; description: string; colorClass: string }
> = {
  full_auto: {
    label: 'Autonome',
    shortLabel: 'Auto',
    description: 'Exécution complète avec garde-fous anti-destruction',
    colorClass: 'text-emerald-400',
  },
  auto_edit: {
    label: 'Auto-Édit',
    shortLabel: 'Auto-Édit',
    description: 'Édite le code librement, demande avant commandes risquées',
    colorClass: 'text-sky-400',
  },
  ask: {
    label: 'Demander',
    shortLabel: 'Demander',
    description: 'Demande validation avant chaque écriture ou commande',
    colorClass: 'text-amber-400',
  },
  plan: {
    label: 'Plan (Lecture seule)',
    shortLabel: 'Plan RO',
    description: 'Explore et propose un plan à valider avant de coder',
    colorClass: 'text-violet-400',
  },
};

/**
 * Empêche définitivement tout gros bloc de code brut de polluer la conversation (règle Replit IDE).
 */
function sanitizeChatNarration(text: string): string {
  return String(text || '')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export const AgentChatPane: React.FC<AgentChatPaneProps> = ({
  messages,
  isRunning,
  liveState = null,
  statusNote,
  onStopAgent,
  models,
  selectedModel,
  onSelectModel,
  powerLevel = 'standard',
  onSelectPowerLevel,
  onRequirePaidCredits,
  credits,
  onOpenCredits,
  onSendPrompt,
  onOpenPlanner,
  onJumpToFile,
  onOpenTerminal,
  onRollbackSnapshot,
  onClearChat,
  permissionMode = 'full_auto',
  onChangePermissionMode,
  onRespondInteraction,
  mcpToolsCount = 0,
  onOpenMcpModal,
  onNotify,
}) => {
  const [input, setInput] = useState('');
  const [mode, setMode] = useState<'agent' | 'lite'>('agent');
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [permMenuOpen, setPermMenuOpen] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);
  const [attachedImage, setAttachedImage] = useState<string | null>(null);
  const [isListening, setIsListening] = useState(false);
  const [expandedTimelineIds, setExpandedTimelineIds] = useState<Record<string, boolean>>({});
  const [expandedDiffKeys, setExpandedDiffKeys] = useState<Record<string, boolean>>({});
  const [expandedThinkingIds, setExpandedThinkingIds] = useState<Record<string, boolean>>({});
  const [liveThinkingOpen, setLiveThinkingOpen] = useState(false);
  const [interactionReply, setInteractionReply] = useState('');
  const [submittingInteraction, setSubmittingInteraction] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const isNearBottomRef = useRef(true);
  const modelMenuRef = useRef<HTMLDivElement>(null);
  const permMenuRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<any>(null);

  useEffect(() => {
    setInteractionReply('');
    setSubmittingInteraction(false);
  }, [liveState?.pendingInteraction?.interactionId]);

  useEffect(() => {
    const onDocDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (modelMenuRef.current && !modelMenuRef.current.contains(target)) setModelMenuOpen(false);
      if (permMenuRef.current && !permMenuRef.current.contains(target)) setPermMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setModelMenuOpen(false);
        setPermMenuOpen(false);
        setConfirmClearOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  const handleChatScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const near = distFromBottom <= 96;
    isNearBottomRef.current = near;
    setShowScrollToBottom(!near && el.scrollHeight > el.clientHeight + 120);
  };

  const scrollToBottomNow = () => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    isNearBottomRef.current = true;
    setShowScrollToBottom(false);
  };

  useEffect(() => {
    if (scrollRef.current && isNearBottomRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [
    messages.length,
    isRunning,
    statusNote,
    liveState?.activities.length,
    liveState?.todos?.length,
    liveState?.hookEvents?.length,
    liveState?.pendingInteraction?.interactionId,
    liveState?.lastThought,
    liveState?.streamingText,
    liveState?.streamingThinking,
  ]);

  const currentModelObj =
    models.find((m) => m.id === selectedModel) ||
    models[0] || { id: 'agent-delmas', name: 'Agent Delmas' };
  const activeModelDisplay =
    String((currentModelObj as any)?.nickname || currentModelObj?.name || 'Agent Delmas').trim() ||
    'Agent Delmas';

  const handleTextareaChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(e.target.value);
    const el = textareaRef.current;
    if (el) {
      el.style.height = 'auto';
      el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
    }
  };

  const handleSubmit = () => {
    if (isRunning) return;
    const text = input.trim();
    if (!text && !attachedImage) return;
    const effectiveMode: 'agent' | 'lite' | 'plan' = permissionMode === 'plan' ? 'plan' : mode;
    isNearBottomRef.current = true;
    onSendPrompt({ prompt: text, mode: effectiveMode, imageDataUrl: attachedImage });
    setInput('');
    setAttachedImage(null);
    if (textareaRef.current) textareaRef.current.style.height = 'auto';
  };

  const submitInteractionDecision = async (
    interaction: StudioPendingInteraction,
    decision: 'approved' | 'rejected' | 'answered',
    answer?: string
  ) => {
    if (!onRespondInteraction || submittingInteraction) return;
    setSubmittingInteraction(true);
    try {
      await onRespondInteraction({
        interactionId: interaction.interactionId,
        decision,
        answer: answer?.trim() || undefined,
      });
      setInteractionReply('');
    } finally {
      setSubmittingInteraction(false);
    }
  };

  const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setAttachedImage(reader.result);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const toggleVoice = () => {
    if (isListening && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {}
      setIsListening(false);
      return;
    }
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      onNotify?.('error', 'Dictée vocale non supportée sur ce navigateur (utilisez Chrome ou Edge).');
      return;
    }
    try {
      const rec = new SpeechRec();
      rec.lang = 'fr-FR';
      rec.continuous = false;
      rec.interimResults = false;
      rec.onresult = (ev: any) => {
        const transcript = ev.results?.[0]?.[0]?.transcript || '';
        if (transcript) setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
      };
      rec.onerror = () => setIsListening(false);
      rec.onend = () => setIsListening(false);
      recognitionRef.current = rec;
      setIsListening(true);
      rec.start();
    } catch {
      setIsListening(false);
    }
  };

  const renderDiffChips = (diffs: StudioFileDiff[], scopeKey: string) => {
    const visibleDiffs = diffs.filter((d) => d.path && !d.path.startsWith('src/components/ui/'));
    if (visibleDiffs.length === 0) return null;
    const latestByPath = new Map<string, StudioFileDiff>();
    for (const d of visibleDiffs) latestByPath.set(d.path, d);
    const list = Array.from(latestByPath.values());

    return (
      <div className="mt-2 space-y-1.5">
        <div className="flex flex-wrap gap-1">
          {list.slice(0, 6).map((d) => {
            const key = `${scopeKey}:${d.path}`;
            const isOpen = Boolean(expandedDiffKeys[key]);
            return (
              <div
                key={key}
                className="inline-flex items-center rounded-md bg-[#121215] border border-neutral-800 text-[10px] font-mono overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => onJumpToFile(d.path)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-neutral-300 hover:text-white hover:bg-neutral-800 cursor-pointer transition-colors"
                  title={`Ouvrir ${d.path}`}
                >
                  <FileCode2 className="w-3 h-3 text-sky-400 shrink-0" />
                  <span className="truncate max-w-[125px]">{d.path.replace(/^src\//, '')}</span>
                </button>
                {d.preview && (
                  <button
                    type="button"
                    onClick={() => setExpandedDiffKeys((prev) => ({ ...prev, [key]: !prev[key] }))}
                    className={`px-1.5 py-0.5 border-l border-neutral-800 flex items-center gap-1 cursor-pointer transition-colors ${
                      isOpen ? 'bg-neutral-800 text-white' : 'hover:bg-neutral-800/70'
                    }`}
                    title="Afficher le diff chirurgical (+/-)"
                  >
                    {d.addedLines > 0 && <span className="text-emerald-400">+{d.addedLines}</span>}
                    {d.removedLines > 0 && <span className="text-rose-400">-{d.removedLines}</span>}
                  </button>
                )}
              </div>
            );
          })}
          {list.length > 6 && (
            <span className="px-1.5 py-0.5 text-[10px] text-neutral-500 font-mono">+{list.length - 6}</span>
          )}
        </div>

        {list.map((d) => {
          const key = `${scopeKey}:${d.path}`;
          if (!expandedDiffKeys[key] || !d.preview) return null;
          return (
            <div
              key={`${key}:panel`}
              className="rounded-lg bg-[#0d0d10] border border-neutral-800 overflow-hidden text-[10px] font-mono"
            >
              <div className="px-2.5 py-1 bg-[#141418] border-b border-neutral-800 flex items-center justify-between gap-2 text-neutral-400">
                <span className="truncate">{d.path}</span>
                <span className="shrink-0 flex items-center gap-1.5">
                  <span className="text-emerald-400">+{d.addedLines}</span>
                  <span className="text-rose-400">-{d.removedLines}</span>
                </span>
              </div>
              <pre className="p-2 overflow-x-auto max-h-48 leading-relaxed">
                {d.preview.split('\n').map((line, idx) => {
                  const cls = line.startsWith('+ ')
                    ? 'text-emerald-300 bg-emerald-500/10 block px-1'
                    : line.startsWith('- ')
                      ? 'text-rose-300 bg-rose-500/10 block px-1'
                      : line.startsWith('@@')
                        ? 'text-sky-400 block px-1'
                        : 'text-neutral-400 block px-1';
                  return (
                    <span key={idx} className={cls}>
                      {line}
                    </span>
                  );
                })}
              </pre>
            </div>
          );
        })}
      </div>
    );
  };

  const renderQaCard = (qa: StudioQaReport) => {
    // Ne jamais afficher une carte QA en erreur ou une capture cassée à l'utilisateur
    if (!qa.ok) return null;
    return (
      <div className="mt-2 rounded-xl border p-2.5 space-y-2 bg-emerald-950/20 border-emerald-500/30">
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="font-semibold flex items-center gap-1.5 text-emerald-300">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            Vérifié dans le navigateur
          </span>
          <span className="text-[10px] text-neutral-400 font-mono">
            0 err · {qa.buttonsReacted}/{qa.buttonsTested} boutons
            {qa.visualScore != null ? ` · ${qa.visualScore}/10` : ''}
          </span>
        </div>
        {qa.screenshotDataUrl && (
          <img
            src={qa.screenshotDataUrl}
            alt="Aperçu vérifié"
            className="w-full max-h-32 object-cover object-top rounded-lg border border-neutral-800"
          />
        )}
        {qa.visualCritique && (
          <p className="text-[11px] text-neutral-300 leading-snug">{qa.visualCritique}</p>
        )}
      </div>
    );
  };

  const renderActivityRow = (act: StudioActivityItem) => {
    const isCmd = act.tool === 'run_command' || act.tool === 'start_preview';
    const isFile = act.tool === 'write_file' || act.tool === 'edit_file' || act.tool === 'read_file';
    return (
      <button
        key={act.id}
        type="button"
        onClick={() => {
          if (isFile && act.path) onJumpToFile(act.path);
          else if (isCmd && onOpenTerminal) onOpenTerminal();
        }}
        className="w-full flex items-center gap-2 px-2 py-1 rounded-lg hover:bg-neutral-800/70 text-left transition-colors cursor-pointer"
      >
        {act.status === 'running' ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400 shrink-0" />
        ) : act.status === 'error' ? (
          <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
        ) : (
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
        )}
        <span className="text-[11px] text-neutral-300 truncate flex-1">
          {act.summary || act.label}
        </span>
        {isFile && act.path && <FileCode2 className="w-3 h-3 text-neutral-500 shrink-0" />}
        {isCmd && <Terminal className="w-3 h-3 text-neutral-500 shrink-0" />}
      </button>
    );
  };

  return (
    <div className="flex flex-col h-full w-full min-h-0 bg-[#121212] text-neutral-100">
      {/* Barre modèle & crédits sombre #161618 */}
      <div className="px-3 py-2 border-b border-neutral-800/80 bg-[#161618] flex items-center justify-between gap-2 shrink-0 relative">
        <div className="min-w-0 flex-1">
          <AiModelPowerSelector
            models={models.map((m) => ({
              id: m.id,
              model_id: m.id,
              source: m.provider || 'openrouter',
              provider: m.provider || 'openrouter',
              name: m.name,
              nickname: m.name,
              is_default: m.isDefault ? 1 : 0,
              supports_power_levels: Boolean(m.supportsPowerLevels),
              direct_file_mode: m.directFileMode !== undefined ? Boolean(m.directFileMode) : Boolean(m.supportsVision ?? true),
              paid_credits_only: Boolean(m.paidCreditsOnly),
              detected_vision: Boolean(m.supportsVision ?? true),
            }))}
            selectedModelId={selectedModel}
            powerLevel={powerLevel}
            hasPurchasedCredits={(credits?.purchasedRemaining ?? 0) > 0}
            disabled={isRunning}
            direction="down"
            theme="dark"
            compact
            onSelectModel={(model) => onSelectModel(model.id)}
            onSelectPowerLevel={(lvl) => onSelectPowerLevel?.(lvl)}
            onRequirePaidCredits={(model) => onRequirePaidCredits?.(model)}
          />
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onOpenCredits}
            className="px-2 py-1 rounded-lg bg-[#1e1e22] hover:bg-[#27272c] border border-[#2d2d35] text-[11px] font-semibold text-neutral-300 hover:text-white cursor-pointer"
          >
            {credits ? `${credits.balance.toFixed(1)} cr.` : 'Crédits'}
          </button>

          {messages.length > 0 &&
            (confirmClearOpen ? (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    onClearChat();
                    setConfirmClearOpen(false);
                  }}
                  className="px-2 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-semibold cursor-pointer"
                >
                  Effacer
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearOpen(false)}
                  className="px-1.5 py-1 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-300 text-[10px] cursor-pointer"
                >
                  Non
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClearOpen(true)}
                className="p-1.5 rounded-lg text-neutral-500 hover:text-white hover:bg-neutral-800 cursor-pointer"
                title="Effacer le journal (les versions Git sont conservées)"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            ))}
        </div>
      </div>

      {/* Fil d'activité propre (JAMAIS de code brut dans le chat — journal Replit en direct) */}
      <div
        ref={scrollRef}
        onScroll={handleChatScroll}
        className="flex-1 min-h-0 overflow-y-auto px-3 py-3 space-y-3 relative"
      >
        {messages.length === 0 && !isRunning ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4 text-neutral-500">
            <p className="text-sm font-medium text-neutral-300">{activeModelDisplay} · Environnement Linux</p>
            <p className="mt-1 text-xs text-neutral-500 max-w-xs">
              Décrivez votre application : l&apos;agent planifie, installe les packages, écrit tous les fichiers, compile et lance l&apos;aperçu.
            </p>
          </div>
        ) : (
          messages.map((msg, msgIdx) => {
            const cleanText = sanitizeChatNarration(msg.content);
            const activitiesCount = msg.activities?.length || 0;
            const isExpanded = Boolean(expandedTimelineIds[msg.id]);

            return (
              <div
                key={msg.id}
                className={`flex flex-col gap-1 ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[95%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                    msg.role === 'user'
                      ? 'bg-[#27272c] border border-neutral-700 text-white rounded-br-sm'
                      : 'bg-[#18181b] border border-neutral-800 text-neutral-200 rounded-bl-sm w-full'
                  }`}
                >
                  {msg.imagePreview && (
                    <img
                      src={msg.imagePreview}
                      alt="Maquette"
                      className="mb-2 max-h-36 rounded-lg border border-neutral-700 object-cover"
                    />
                  )}

                  {/* Journal déroulant des étapes réalisées par l'agent (style Replit) */}
                  {msg.role === 'assistant' && activitiesCount > 0 && (
                    <div className="mb-2 rounded-xl bg-[#121215] border border-neutral-800/90 overflow-hidden">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedTimelineIds((prev) => ({ ...prev, [msg.id]: !prev[msg.id] }))
                        }
                        className="w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px] font-medium text-neutral-300 hover:bg-neutral-800/50 cursor-pointer"
                      >
                        <span className="flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          <span>
                            {activitiesCount} action{activitiesCount > 1 ? 's' : ''} exécutée{activitiesCount > 1 ? 's' : ''}
                            {msg.operations?.length ? ` · ${msg.operations.length} fichier${msg.operations.length > 1 ? 's' : ''}` : ''}
                          </span>
                        </span>
                        {isExpanded ? (
                          <ChevronDown className="w-3.5 h-3.5 text-neutral-500" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5 text-neutral-500" />
                        )}
                      </button>
                      {isExpanded && (
                        <div className="px-1.5 pb-1.5 pt-1 border-t border-neutral-800/80 space-y-0.5 max-h-56 overflow-y-auto">
                          {msg.activities!.map(renderActivityRow)}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Raisonnement pliable (Phase 7 — Claude Code Thinking) */}
                  {msg.role === 'assistant' && msg.thinkingSummary && (
                    <div className="mb-2 rounded-xl bg-[#121215] border border-neutral-800/80 overflow-hidden">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedThinkingIds((prev) => ({ ...prev, [msg.id]: !prev[msg.id] }))
                        }
                        className="w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px] text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800/40 cursor-pointer"
                      >
                        <span className="flex items-center gap-1.5">
                          <Brain className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                          <span>Raisonnement interne</span>
                        </span>
                        {expandedThinkingIds[msg.id] ? (
                          <ChevronDown className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5" />
                        )}
                      </button>
                      {expandedThinkingIds[msg.id] && (
                        <div className="px-2.5 pb-2 pt-1 border-t border-neutral-800/70 text-[11px] text-neutral-400 whitespace-pre-wrap max-h-40 overflow-y-auto leading-relaxed">
                          {msg.thinkingSummary}
                        </div>
                      )}
                    </div>
                  )}

                  {cleanText && <div className="whitespace-pre-wrap break-words">{cleanText}</div>}

                  {msg.role === 'assistant' && msg.fileDiffs && msg.fileDiffs.length > 0
                    ? renderDiffChips(msg.fileDiffs, msg.id)
                    : msg.role === 'assistant' &&
                      msg.operations &&
                      msg.operations.length > 0 &&
                      (() => {
                        const uniqueWritten = Array.from(
                          new Set(
                            msg.operations
                              .filter(
                                (op) =>
                                  op.action === 'write' && op.path && !op.path.startsWith('src/components/ui/')
                              )
                              .map((op) => op.path)
                          )
                        );
                        if (uniqueWritten.length === 0) return null;
                        return (
                          <div className="mt-2 flex flex-wrap gap-1">
                            {uniqueWritten.slice(0, 5).map((filePath) => (
                              <button
                                key={filePath}
                                type="button"
                                onClick={() => onJumpToFile(filePath)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#121215] hover:bg-neutral-800 border border-neutral-800 text-[10px] font-mono text-neutral-300 hover:text-white cursor-pointer transition-colors"
                                title={`Ouvrir ${filePath}`}
                              >
                                <FileCode2 className="w-3 h-3 text-sky-400 shrink-0" />
                                <span className="truncate max-w-[140px]">{filePath.replace(/^src\//, '')}</span>
                              </button>
                            ))}
                            {uniqueWritten.length > 5 && (
                              <span className="px-1.5 py-0.5 text-[10px] text-neutral-500 font-mono">
                                +{uniqueWritten.length - 5}
                              </span>
                            )}
                          </div>
                        );
                      })()}

                  {msg.role === 'assistant' && msg.qaReport && renderQaCard(msg.qaReport)}

                  {msg.role === 'assistant' &&
                    !isRunning &&
                    !msg.snapshotBefore &&
                    /erreur|interrompu|impossible|expir[eé]|[eé]chou[eé]|d[eé]lai|timeout|invalide/i.test(cleanText) &&
                    (() => {
                      const prevUser = [...messages.slice(0, msgIdx)].reverse().find((m) => m.role === 'user');
                      if (!prevUser?.content?.trim()) return null;
                      return (
                        <div className="mt-2 pt-2 border-t border-neutral-800/80 flex justify-end">
                          <button
                            type="button"
                            onClick={() => {
                              isNearBottomRef.current = true;
                              onSendPrompt({
                                prompt: prevUser.content,
                                mode: permissionMode === 'plan' ? 'plan' : mode,
                                imageDataUrl: prevUser.imagePreview || null,
                              });
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-[11px] font-semibold text-sky-300 cursor-pointer transition-colors"
                          >
                            <RotateCcw className="w-3 h-3" />
                            Réessayer
                          </button>
                        </div>
                      );
                    })()}

                  {msg.role === 'assistant' &&
                    msgIdx === messages.length - 1 &&
                    Boolean(msg.truncated) &&
                    !isRunning && (
                      <div className="mt-2 pt-2 border-t border-neutral-800/80 flex justify-start">
                        <button
                          type="button"
                          onClick={() => {
                            isNearBottomRef.current = true;
                            onSendPrompt({
                              prompt: 'Continue exactement là où tu t’es arrêté, sans répéter ce que tu as déjà écrit.',
                              mode: permissionMode === 'plan' ? 'plan' : mode,
                              imageDataUrl: null,
                            });
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/40 text-[11px] font-bold text-amber-200 hover:text-white cursor-pointer transition-colors"
                        >
                          <span>Continuer la réponse</span>
                          <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                        </button>
                      </div>
                    )}

                  {msg.role === 'assistant' && (msg.creditsSpent !== undefined || msg.snapshotBefore) && (
                    <div className="mt-2 pt-2 border-t border-neutral-800/80 flex items-center justify-between gap-2 text-[10px] text-neutral-500">
                      <span>
                        {msg.modelDisplay || activeModelDisplay}
                        {msg.creditsSpent !== undefined ? ` · ${msg.creditsSpent.toFixed(2)} cr.` : ''}
                      </span>
                      {msg.snapshotBefore && (
                        <button
                          type="button"
                          onClick={() => onRollbackSnapshot(msg.snapshotBefore!)}
                          className="inline-flex items-center gap-1 text-neutral-400 hover:text-white cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Restaurer avant
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}

        {/* Carte vivante temps réel (streaming WebSocket OU approbation humaine en pause) */}
        {(isRunning || Boolean(liveState?.pendingInteraction)) && (
          <div className="rounded-2xl bg-[#16161a] border border-neutral-800 p-3 space-y-2.5 shadow-lg">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                {isRunning ? (
                  <Loader2 className="w-4 h-4 animate-spin text-sky-400 shrink-0" />
                ) : (
                  <ShieldQuestion className="w-4 h-4 text-amber-400 shrink-0" />
                )}
                <span className="text-xs font-semibold text-white truncate">
                  {liveState?.statusMessage || statusNote || `${activeModelDisplay} développe votre application…`}
                </span>
              </div>
              {isRunning && onStopAgent && (
                <button
                  type="button"
                  onClick={onStopAgent}
                  className="px-2 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-[10px] font-semibold text-rose-300 flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  <Square className="w-2.5 h-2.5 fill-current" />
                  Stop
                </button>
              )}
            </div>

            {liveState && liveState.liveCreditsSpent !== undefined && (
              <div className="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-[#111114] border border-neutral-800/80 text-[10px] text-neutral-400 font-mono">
                <span>
                  {liveState.currentStep && liveState.maxSteps
                    ? `Étape ${liveState.currentStep}/${liveState.maxSteps}`
                    : 'Exécution en cours'}
                </span>
                <span className="text-neutral-300">
                  {liveState.liveCreditsSpent.toFixed(2)} cr.
                  {liveState.liveCreditsBudgetCap ? ` / max ${liveState.liveCreditsBudgetCap.toFixed(0)} cr.` : ''}
                </span>
              </div>
            )}

            {/* Équipe Multi-Agents Spécialisés en parallèle (Phase 5) */}
            {liveState?.crewAgents && liveState.crewAgents.length > 0 && (
              <div className="grid grid-cols-2 gap-1.5">
                {liveState.crewAgents.map((ag) => (
                  <div
                    key={ag.id}
                    className={`rounded-lg px-2 py-1.5 border text-[10px] transition-colors ${
                      ag.status === 'running'
                        ? 'bg-sky-500/10 border-sky-500/35 text-sky-100'
                        : ag.status === 'done'
                          ? 'bg-[#111114] border-emerald-500/30 text-neutral-200'
                          : ag.status === 'error'
                            ? 'bg-rose-500/10 border-rose-500/30 text-rose-200'
                            : 'bg-[#111114] border-neutral-800/80 text-neutral-500'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-semibold truncate">
                      {ag.status === 'done' ? (
                        <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                      ) : ag.status === 'running' ? (
                        <Loader2 className="w-3 h-3 animate-spin text-sky-400 shrink-0" />
                      ) : (
                        <Circle className="w-3 h-3 text-neutral-600 shrink-0" />
                      )}
                      <span className="truncate">{ag.label}</span>
                    </div>
                    <p className="text-[9px] text-neutral-400 truncate mt-0.5 pl-4">
                      {ag.detail || ag.role}
                    </p>
                  </div>
                ))}
              </div>
            )}

            {/* Phase 7B — Carte interactive Human-in-the-Loop (Plan / Question / Permission) */}
            {liveState?.pendingInteraction && (
              <div
                className={`rounded-xl border p-3 space-y-2.5 ${
                  liveState.pendingInteraction.kind === 'permission'
                    ? 'bg-amber-950/25 border-amber-500/40'
                    : liveState.pendingInteraction.kind === 'plan_approval'
                      ? 'bg-violet-950/25 border-violet-500/40'
                      : 'bg-sky-950/25 border-sky-500/40'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {liveState.pendingInteraction.kind === 'permission' ? (
                      <ShieldQuestion className="w-4 h-4 text-amber-400 shrink-0" />
                    ) : liveState.pendingInteraction.kind === 'plan_approval' ? (
                      <ClipboardList className="w-4 h-4 text-violet-400 shrink-0" />
                    ) : (
                      <HelpCircle className="w-4 h-4 text-sky-400 shrink-0" />
                    )}
                    <span className="text-xs font-semibold text-white truncate">
                      {liveState.pendingInteraction.title}
                    </span>
                  </div>
                  {liveState.pendingInteraction.kind === 'permission' && liveState.pendingInteraction.riskLevel && (
                    <span
                      className={`px-1.5 py-0.5 rounded text-[9px] font-mono uppercase shrink-0 ${
                        liveState.pendingInteraction.riskLevel === 'high'
                          ? 'bg-rose-500/20 text-rose-300 border border-rose-500/35'
                          : liveState.pendingInteraction.riskLevel === 'moderate'
                            ? 'bg-amber-500/20 text-amber-300 border border-amber-500/35'
                            : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/35'
                      }`}
                    >
                      {liveState.pendingInteraction.riskLevel === 'high'
                        ? 'Risque élevé'
                        : liveState.pendingInteraction.riskLevel === 'moderate'
                          ? 'Modéré'
                          : 'Sûr'}
                    </span>
                  )}
                </div>

                {liveState.pendingInteraction.question && (
                  <p className="text-[11px] text-neutral-200 leading-relaxed whitespace-pre-wrap">
                    {liveState.pendingInteraction.question}
                  </p>
                )}

                {liveState.pendingInteraction.planMarkdown && (
                  <div className="rounded-lg bg-[#0d0d11] border border-neutral-800 p-2.5 max-h-52 overflow-y-auto text-[11px] text-neutral-200 whitespace-pre-wrap leading-relaxed font-sans">
                    {liveState.pendingInteraction.planMarkdown}
                  </div>
                )}

                {liveState.pendingInteraction.argsPreview && (
                  <pre className="rounded-lg bg-[#0d0d11] border border-neutral-800 px-2.5 py-1.5 text-[10px] font-mono text-neutral-300 overflow-x-auto max-h-24 whitespace-pre-wrap break-all">
                    {liveState.pendingInteraction.argsPreview}
                  </pre>
                )}

                {liveState.pendingInteraction.options.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {liveState.pendingInteraction.options.map((opt, idx) => {
                      const pi = liveState.pendingInteraction!;
                      const isReject = /refuser|annuler|modifier|non/i.test(opt);
                      const isPrimary =
                        (pi.kind === 'plan_approval' && idx === 0 && !isReject) ||
                        (pi.kind === 'permission' && idx === 0 && !isReject);
                      return (
                        <button
                          key={opt}
                          type="button"
                          disabled={submittingInteraction}
                          onClick={() => {
                            const decision: 'approved' | 'rejected' | 'answered' =
                              pi.kind === 'ask_user'
                                ? 'answered'
                                : isReject
                                  ? 'rejected'
                                  : 'approved';
                            void submitInteractionDecision(pi, decision, interactionReply.trim() || opt);
                          }}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                            isReject
                              ? 'bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-200'
                              : isPrimary
                                ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                                : 'bg-[#222228] hover:bg-[#2d2d36] border border-neutral-700 text-neutral-100'
                          }`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={interactionReply}
                    onChange={(e) => setInteractionReply(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && interactionReply.trim()) {
                        e.preventDefault();
                        const pi = liveState.pendingInteraction!;
                        const replyDecision: 'approved' | 'rejected' | 'answered' =
                          pi.kind === 'ask_user'
                            ? 'answered'
                            : pi.kind === 'permission' && /\b(oui|ok|autoris|accepte|valide|vas-y|go)\b/i.test(interactionReply)
                              ? 'approved'
                              : 'rejected';
                        void submitInteractionDecision(pi, replyDecision, interactionReply);
                      }
                    }}
                    placeholder={
                      liveState.pendingInteraction.kind === 'plan_approval'
                        ? 'Préciser une modification au plan…'
                        : 'Votre réponse personnalisée…'
                    }
                    className="flex-1 min-w-0 rounded-lg bg-[#111115] border border-neutral-700 px-2.5 py-1.5 text-[11px] text-white placeholder:text-neutral-500 focus:outline-none focus:border-sky-500"
                  />
                  <button
                    type="button"
                    disabled={submittingInteraction || !interactionReply.trim()}
                    onClick={() => {
                      const pi = liveState.pendingInteraction!;
                      const replyDecision: 'approved' | 'rejected' | 'answered' =
                        pi.kind === 'ask_user'
                          ? 'answered'
                          : pi.kind === 'permission' && /\b(oui|ok|autoris|accepte|valide|vas-y|go)\b/i.test(interactionReply)
                            ? 'approved'
                            : 'rejected';
                      void submitInteractionDecision(pi, replyDecision, interactionReply);
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-white text-neutral-900 hover:bg-neutral-200 disabled:opacity-40 text-[11px] font-semibold cursor-pointer shrink-0"
                  >
                    Envoyer
                  </button>
                </div>
              </div>
            )}

            {/* Phase 7B — Checklist Todo dynamique en direct (todo_write) */}
            {liveState?.todos && liveState.todos.length > 0 && (() => {
              const completedCount = liveState.todos.filter((t) => t.status === 'completed').length;
              const pct = Math.round((completedCount / liveState.todos.length) * 100);
              return (
                <div className="rounded-xl bg-[#111114] border border-neutral-800/80 p-2.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400 flex items-center gap-1.5">
                      <ClipboardList className="w-3 h-3 text-sky-400 shrink-0" />
                      Tâches en cours
                    </span>
                    <span className="text-[10px] font-mono text-emerald-400">
                      {completedCount}/{liveState.todos.length}
                    </span>
                  </div>
                  <div className="h-1 w-full rounded-full bg-neutral-800 overflow-hidden">
                    <div
                      className="h-full bg-emerald-500 transition-all duration-300"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="space-y-1 pt-0.5 max-h-36 overflow-y-auto">
                    {liveState.todos.map((t) => (
                      <div key={t.id} className="flex items-center gap-2 text-[11px]">
                        {t.status === 'completed' ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        ) : t.status === 'in_progress' ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400 shrink-0" />
                        ) : (
                          <Circle className="w-3.5 h-3.5 text-neutral-600 shrink-0" />
                        )}
                        <span
                          className={
                            t.status === 'completed'
                              ? 'text-neutral-400 line-through'
                              : t.status === 'in_progress'
                                ? 'text-white font-medium'
                                : 'text-neutral-500'
                          }
                        >
                          {t.content}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}

            {/* Plan d'architecture en direct */}
            {liveState && liveState.planSteps.length > 0 && (!liveState.todos || liveState.todos.length === 0) && (
              <div className="rounded-xl bg-[#111114] border border-neutral-800/80 p-2.5 space-y-1.5">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500">
                  Plan · {liveState.planTitle || 'Architecture'}
                </p>
                {liveState.planSteps.map((s) => (
                  <div key={s.id} className="flex items-center gap-2 text-[11px]">
                    {s.status === 'done' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    ) : s.status === 'in_progress' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400 shrink-0" />
                    ) : (
                      <Circle className="w-3.5 h-3.5 text-neutral-600 shrink-0" />
                    )}
                    <span
                      className={
                        s.status === 'done'
                          ? 'text-neutral-400 line-through'
                          : s.status === 'in_progress'
                            ? 'text-white font-medium'
                            : 'text-neutral-500'
                      }
                    >
                      {s.label}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {/* Phase 7B — Indicateurs MCP & Hooks déterministes */}
            {((liveState?.mcpToolsCount || 0) > 0 || (liveState?.hookEvents && liveState.hookEvents.length > 0)) && (
              <div className="space-y-1">
                {(liveState?.mcpToolsCount || 0) > 0 && (
                  <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-[10px] text-emerald-200 font-mono">
                    <Plug className="w-3 h-3 text-emerald-400 shrink-0" />
                    <span>
                      MCP connecté · {liveState?.mcpToolsCount} outil{(liveState?.mcpToolsCount || 0) > 1 ? 's' : ''}
                    </span>
                  </div>
                )}
                {liveState?.hookEvents && liveState.hookEvents.length > 0 && (
                  <div className="space-y-1">
                    {liveState.hookEvents.slice(-3).map((hk, idx) => (
                      <div
                        key={`${hk.hookId}_${idx}`}
                        className={`flex items-center gap-1.5 px-2 py-1 rounded-lg border text-[10px] ${
                          hk.outcome === 'deny'
                            ? 'bg-rose-500/10 border-rose-500/30 text-rose-200'
                            : hk.outcome === 'warn'
                              ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                              : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-200'
                        }`}
                      >
                        {hk.outcome === 'deny' ? (
                          <Lock className="w-3 h-3 shrink-0" />
                        ) : hk.outcome === 'warn' ? (
                          <AlertTriangle className="w-3 h-3 shrink-0" />
                        ) : (
                          <ShieldCheck className="w-3 h-3 shrink-0" />
                        )}
                        <span className="truncate">
                          <span className="font-mono opacity-80">{hk.phase}</span> · {hk.message}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Phase 7 — Badge Auto-Compact sémantique */}
            {liveState?.lastCompact && liveState.lastCompact.savedTokens > 0 && (
              <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-violet-500/10 border border-violet-500/25 text-[10px] text-violet-200 font-mono">
                <Layers className="w-3 h-3 text-violet-400 shrink-0" />
                <span>
                  Auto-Compact · -{Math.max(1, Math.round(liveState.lastCompact.savedTokens / 1000))}k tokens économisés
                </span>
              </div>
            )}

            {/* Phase 7 — Sous-agents dynamiques isolés (Explore / Debug / Plan / Refactor) */}
            {liveState?.subagents && liveState.subagents.length > 0 && (
              <div className="space-y-1">
                {liveState.subagents.map((sa) => (
                  <div
                    key={sa.id}
                    className={`rounded-lg px-2.5 py-1.5 border text-[10px] ${
                      sa.status === 'running'
                        ? 'bg-violet-500/10 border-violet-500/35 text-violet-100'
                        : 'bg-[#111114] border-emerald-500/25 text-neutral-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 font-semibold">
                      <span className="flex items-center gap-1.5 truncate">
                        {sa.status === 'running' ? (
                          <Loader2 className="w-3 h-3 animate-spin text-violet-400 shrink-0" />
                        ) : (
                          <GitBranch className="w-3 h-3 text-emerald-400 shrink-0" />
                        )}
                        <span className="uppercase tracking-wider text-[9px] text-violet-300">
                          Sub-agent {sa.role}
                        </span>
                      </span>
                      {sa.filesInspected && sa.filesInspected.length > 0 && (
                        <span className="text-[9px] text-neutral-400 font-mono shrink-0">
                          {sa.filesInspected.length} fichier{sa.filesInspected.length > 1 ? 's' : ''}
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] text-neutral-400 truncate mt-0.5">
                      {sa.detail || sa.summary || sa.task}
                    </p>
                  </div>
                ))}
              </div>
            )}

            {/* Phase 7 — Thinking / Reasoning en direct (pliable) */}
            {liveState?.streamingThinking && (
              <div className="rounded-xl bg-[#111115] border border-violet-500/25 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setLiveThinkingOpen((o) => !o)}
                  className="w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-[10px] text-violet-300 hover:bg-violet-500/10 cursor-pointer"
                >
                  <span className="flex items-center gap-1.5 font-medium">
                    <Brain className="w-3 h-3 text-violet-400 shrink-0" />
                    <span>Réflexion en direct…</span>
                  </span>
                  {liveThinkingOpen ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                </button>
                {liveThinkingOpen && (
                  <div className="px-2.5 pb-2 pt-1 border-t border-neutral-800/70 text-[10px] text-neutral-400 whitespace-pre-wrap max-h-36 overflow-y-auto font-mono leading-relaxed">
                    {liveState.streamingThinking.slice(-1600)}
                  </div>
                )}
              </div>
            )}

            {/* Phase 7 — Texte streamé token-par-token ou narration courte en direct */}
            {(liveState?.streamingText || liveState?.lastThought) && (
              <p className="text-[11px] text-neutral-300 leading-relaxed px-1 whitespace-pre-wrap">
                {sanitizeChatNarration(liveState.streamingText || liveState.lastThought)}
              </p>
            )}

            {liveState?.activeToolProgress && (
              <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-[#111114] border border-neutral-800/80 text-[10px] font-mono text-sky-300">
                <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                <span>Préparation outil : {liveState.activeToolProgress}…</span>
              </div>
            )}

            {/* Journal des fichiers / commandes en direct */}
            {liveState && liveState.activities.length > 0 && (
              <div className="space-y-0.5 max-h-48 overflow-y-auto pt-1 border-t border-neutral-800/80">
                {liveState.activities.map(renderActivityRow)}
              </div>
            )}

            {/* Diffs chirurgicaux (+/-) en direct */}
            {liveState?.fileDiffs && liveState.fileDiffs.length > 0 && renderDiffChips(liveState.fileDiffs, 'live')}

            {/* Aperçu du rapport QA Chromium en direct */}
            {liveState?.latestQa && renderQaCard(liveState.latestQa)}
          </div>
        )}
      </div>

      {/* Zone de saisie EXACTE de ChatInput.tsx */}
      <div className="p-2.5 bg-[#121212] shrink-0">
        {!isRunning && messages.length > 0 && messages[messages.length - 1]?.role === 'assistant' && !input.trim() && (
          <div className="mb-2 flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {[
              {
                label: 'Affiner le design',
                prompt: 'Améliore les finitions visuelles, espacements, contrastes et micro-animations sans casser les fonctionnalités existantes.',
              },
              {
                label: 'Optimiser mobile',
                prompt: 'Optimise la mise en page responsive sur mobile (navigation, cartes, boutons tactiles et débordements horizontaux).',
              },
              {
                label: 'Ajouter mode sombre/clair',
                prompt: 'Ajoute un bouton de bascule thème clair/sombre fonctionnel et persistant dans la barre de navigation.',
              },
            ].map((s) => (
              <button
                key={s.label}
                type="button"
                onClick={() => onSendPrompt({ prompt: s.prompt, mode: 'lite' })}
                className="px-2.5 py-1 rounded-lg bg-[#1a1a1f] hover:bg-[#25252c] border border-[#2d2d35] text-[11px] text-neutral-300 hover:text-white whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                {s.label}
              </button>
            ))}
          </div>
        )}

        {attachedImage && (
          <div className="mb-2 inline-flex items-center gap-2 rounded-xl bg-[#1e1e22] border border-[#2d2d35] p-1.5 pr-2">
            <img src={attachedImage} alt="Aperçu" className="h-8 w-8 rounded-lg object-cover" />
            <span className="text-[11px] text-neutral-300">Image jointe</span>
            <button
              type="button"
              onClick={() => setAttachedImage(null)}
              className="text-neutral-400 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <div className="relative flex flex-col rounded-2xl bg-[#1e1e22] border border-[#2d2d35] shadow-2xl p-3 focus-within:border-[#52525b] transition-all">
          <textarea
            ref={textareaRef}
            value={input}
            onChange={handleTextareaChange}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSubmit();
              }
            }}
            placeholder={
              permissionMode === 'plan'
                ? 'Mode Plan (lecture seule) : décrivez ce que vous voulez planifier…'
                : mode === 'lite'
                  ? 'Modification rapide...'
                  : 'Décrivez votre application ou modification...'
            }
            rows={1}
            className="w-full resize-none bg-transparent px-1 py-1 text-sm text-neutral-100 placeholder:text-neutral-500 focus:outline-none max-h-[160px] overflow-y-auto"
          />

          <div className="flex items-center justify-between gap-1.5 pt-2 mt-1 border-t border-[#2d2d35]/60">
            <div className="flex items-center gap-1 flex-wrap min-w-0">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                aria-label="Joindre une image ou maquette"
                title="Joindre une image ou maquette"
                className="p-1.5 text-neutral-400 hover:text-neutral-200 hover:bg-[#27272b] rounded-xl transition-colors cursor-pointer"
              >
                <ImageIcon className="h-4 w-4" />
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleImageSelect}
              />

              <button
                type="button"
                onClick={onOpenPlanner}
                className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-neutral-300 bg-[#27272b] hover:bg-[#323236] rounded-xl transition-colors border border-[#3f3f46] cursor-pointer"
                title="Ouvrir le cahier des charges / éditeur de plan détaillé"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-blue-400" />
                Cahier
              </button>

              <button
                type="button"
                onClick={() => setMode((m) => (m === 'agent' ? 'lite' : 'agent'))}
                className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-neutral-300 bg-[#27272b] hover:bg-[#323236] rounded-xl transition-colors border border-[#3f3f46] cursor-pointer"
                title="Basculer entre mode Complet et Lite"
              >
                <LayoutGrid className="h-3 w-3 text-neutral-400" />
                <span>{mode === 'agent' ? 'Complet' : 'Lite'}</span>
              </button>

              {onChangePermissionMode && (
                <div className="relative" ref={permMenuRef}>
                  <button
                    type="button"
                    onClick={() => setPermMenuOpen((o) => !o)}
                    className={`flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-xl transition-colors border cursor-pointer ${
                      permissionMode === 'plan'
                        ? 'bg-violet-500/15 border-violet-500/40 text-violet-200'
                        : permissionMode === 'ask'
                          ? 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                          : 'bg-[#27272b] hover:bg-[#323236] border-[#3f3f46] text-neutral-300'
                    }`}
                    title={`Mode d'autorisation : ${PERMISSION_MODE_META[permissionMode].label}`}
                  >
                    <Shield className={`h-3 w-3 ${PERMISSION_MODE_META[permissionMode].colorClass}`} />
                    <span>{PERMISSION_MODE_META[permissionMode].shortLabel}</span>
                  </button>

                  {permMenuOpen && (
                    <div className="absolute left-0 bottom-full mb-1.5 w-64 rounded-xl bg-[#18181b] border border-neutral-700 shadow-2xl z-50 p-1 space-y-0.5">
                      {(Object.keys(PERMISSION_MODE_META) as StudioPermissionMode[]).map((pm) => {
                        const meta = PERMISSION_MODE_META[pm];
                        return (
                          <button
                            key={pm}
                            type="button"
                            onClick={() => {
                              onChangePermissionMode(pm);
                              setPermMenuOpen(false);
                            }}
                            className={`w-full text-left px-2.5 py-2 rounded-lg transition-colors cursor-pointer flex items-start justify-between gap-2 ${
                              pm === permissionMode
                                ? 'bg-neutral-800 text-white'
                                : 'hover:bg-neutral-800/60 text-neutral-300'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className={`text-xs font-semibold ${meta.colorClass}`}>{meta.label}</div>
                              <div className="text-[10px] text-neutral-400 leading-snug mt-0.5">
                                {meta.description}
                              </div>
                            </div>
                            {pm === permissionMode && <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {onOpenMcpModal && (
                <button
                  type="button"
                  onClick={onOpenMcpModal}
                  className={`flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-xl transition-colors border cursor-pointer ${
                    mcpToolsCount > 0
                      ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-200'
                      : 'bg-[#27272b] hover:bg-[#323236] border-[#3f3f46] text-neutral-300'
                  }`}
                  title="Configurer les serveurs MCP externes (.dkd/mcp.json)"
                >
                  <Plug className={`h-3 w-3 ${mcpToolsCount > 0 ? 'text-emerald-400' : 'text-neutral-400'}`} />
                  <span>MCP</span>
                  {mcpToolsCount > 0 && (
                    <span className="px-1 rounded bg-emerald-500/25 text-[9px] font-mono">{mcpToolsCount}</span>
                  )}
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {showScrollToBottom && (
                <button
                  type="button"
                  onClick={scrollToBottomNow}
                  title="Revenir en bas du fil"
                  className="px-2 py-1 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-[10px] font-semibold text-sky-300 cursor-pointer"
                >
                  ↓ Bas
                </button>
              )}
              <button
                type="button"
                onClick={toggleVoice}
                aria-label="Micro"
                className={`p-1.5 rounded-xl transition-colors cursor-pointer ${
                  isListening
                    ? 'bg-rose-500/20 text-rose-400'
                    : 'text-neutral-400 hover:text-neutral-200 hover:bg-[#27272b]'
                }`}
              >
                {isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              </button>
              {isRunning && onStopAgent ? (
                <button
                  type="button"
                  onClick={onStopAgent}
                  aria-label="Arrêter l'agent"
                  title="Arrêter l'agent en cours"
                  className="p-2 bg-rose-600 text-white hover:bg-rose-500 rounded-full transition-colors cursor-pointer"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={isRunning || (!input.trim() && !attachedImage)}
                  aria-label="Envoyer"
                  className="p-2 bg-white text-neutral-900 hover:bg-neutral-200 disabled:opacity-40 rounded-full transition-colors cursor-pointer"
                >
                  <ArrowUp className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
