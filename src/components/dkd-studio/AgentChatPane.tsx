import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  FileCode2,
  Image as ImageIcon,
  LayoutGrid,
  Loader2,
  Mic,
  MicOff,
  Paperclip,
  RotateCcw,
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
  StudioLiveAgentState,
  StudioModelOption,
  StudioQaReport,
} from './types';

interface AgentChatPaneProps {
  messages: StudioChatMessage[];
  isRunning: boolean;
  liveState?: StudioLiveAgentState | null;
  statusNote?: string;
  onStopAgent?: () => void;
  models: StudioModelOption[];
  selectedModel: string;
  onSelectModel: (id: string) => void;
  credits: StudioCreditsState | null;
  onOpenCredits: () => void;
  onSendPrompt: (params: {
    prompt: string;
    mode: 'agent' | 'lite';
    imageDataUrl?: string | null;
  }) => void;
  onOpenPlanner: () => void;
  onJumpToFile: (path: string) => void;
  onOpenTerminal?: () => void;
  onRollbackSnapshot: (snapshot: Record<string, string>) => void;
  onClearChat: () => void;
}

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
  credits,
  onOpenCredits,
  onSendPrompt,
  onOpenPlanner,
  onJumpToFile,
  onOpenTerminal,
  onRollbackSnapshot,
  onClearChat,
}) => {
  const [input, setInput] = useState('');
  const [mode, setMode] = useState<'agent' | 'lite'>('agent');
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [attachedImage, setAttachedImage] = useState<string | null>(null);
  const [isListening, setIsListening] = useState(false);
  const [expandedTimelineIds, setExpandedTimelineIds] = useState<Record<string, boolean>>({});
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<any>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages.length, isRunning, statusNote, liveState?.activities.length, liveState?.lastThought]);

  const currentModelObj =
    models.find((m) => m.id === selectedModel) ||
    models[0] || { id: 'agent-delmas', name: 'Agent Delmas' };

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
    onSendPrompt({ prompt: text, mode, imageDataUrl: attachedImage });
    setInput('');
    setAttachedImage(null);
    if (textareaRef.current) textareaRef.current.style.height = 'auto';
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
    if (!SpeechRec) return;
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
        <div className="relative min-w-0 flex-1">
          <button
            type="button"
            onClick={() => setModelMenuOpen((o) => !o)}
            className="flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#1e1e22] hover:bg-[#27272c] border border-[#2d2d35] text-xs font-medium text-neutral-200 max-w-full cursor-pointer transition-colors"
          >
            <span className="truncate">{currentModelObj.name}</span>
            <ChevronDown className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
          </button>

          {modelMenuOpen && (
            <div className="absolute left-0 top-full mt-1.5 w-72 max-w-[85vw] rounded-xl bg-[#18181b] border border-neutral-700 shadow-2xl z-50 p-1 space-y-0.5">
              {models.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    onSelectModel(m.id);
                    setModelMenuOpen(false);
                  }}
                  className={`w-full text-left px-2.5 py-2 rounded-lg transition-colors cursor-pointer flex items-center justify-between gap-2 text-xs ${
                    m.id === selectedModel
                      ? 'bg-neutral-800 text-white font-semibold'
                      : 'hover:bg-neutral-800/60 text-neutral-300'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="truncate">{m.name}</div>
                    {m.badge && <div className="text-[10px] text-neutral-500">{m.badge}</div>}
                  </div>
                  {m.id === selectedModel && <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onOpenCredits}
            className="px-2 py-1 rounded-lg bg-[#1e1e22] hover:bg-[#27272c] border border-[#2d2d35] text-[11px] font-semibold text-neutral-300 hover:text-white cursor-pointer"
          >
            {credits ? `${credits.balance.toFixed(1)} cr.` : 'Crédits'}
          </button>

          {messages.length > 0 && (
            <button
              type="button"
              onClick={onClearChat}
              className="p-1.5 rounded-lg text-neutral-500 hover:text-white hover:bg-neutral-800 cursor-pointer"
              title="Effacer le journal"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Fil d'activité propre (JAMAIS de code brut dans le chat — journal Replit en direct) */}
      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto px-3 py-3 space-y-3">
        {messages.length === 0 && !isRunning ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4 text-neutral-500">
            <p className="text-sm font-medium text-neutral-300">Agent Delmas · Environnement Linux</p>
            <p className="mt-1 text-xs text-neutral-500 max-w-xs">
              Décrivez votre application : l&apos;agent planifie, installe les packages, écrit tous les fichiers, compile et lance l&apos;aperçu.
            </p>
          </div>
        ) : (
          messages.map((msg) => {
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

                  {cleanText && <div className="whitespace-pre-wrap break-words">{cleanText}</div>}

                  {msg.role === 'assistant' && msg.operations && msg.operations.length > 0 && (() => {
                    const uniqueWritten = Array.from(
                      new Set(
                        msg.operations
                          .filter((op) => op.action === 'write' && op.path && !op.path.startsWith('src/components/ui/'))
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

                  {msg.role === 'assistant' && (msg.creditsSpent !== undefined || msg.snapshotBefore) && (
                    <div className="mt-2 pt-2 border-t border-neutral-800/80 flex items-center justify-between gap-2 text-[10px] text-neutral-500">
                      <span>
                        {msg.modelDisplay || 'Agent Delmas'}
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

        {/* Carte vivante temps réel pendant que l'Agent travaille dans le conteneur Linux */}
        {isRunning && (
          <div className="rounded-2xl bg-[#16161a] border border-neutral-800 p-3 space-y-2.5 shadow-lg">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Loader2 className="w-4 h-4 animate-spin text-sky-400 shrink-0" />
                <span className="text-xs font-semibold text-white truncate">
                  {liveState?.statusMessage || statusNote || 'Agent Delmas développe votre application…'}
                </span>
              </div>
              {onStopAgent && (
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

            {/* Plan d'architecture en direct */}
            {liveState && liveState.planSteps.length > 0 && (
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

            {/* Narration courte en direct */}
            {liveState?.lastThought && (
              <p className="text-[11px] text-neutral-400 italic leading-relaxed px-1">
                {sanitizeChatNarration(liveState.lastThought)}
              </p>
            )}

            {/* Journal des fichiers / commandes en direct */}
            {liveState && liveState.activities.length > 0 && (
              <div className="space-y-0.5 max-h-48 overflow-y-auto pt-1 border-t border-neutral-800/80">
                {liveState.activities.map(renderActivityRow)}
              </div>
            )}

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
            placeholder={mode === 'lite' ? 'Modification rapide...' : 'Décrivez votre application ou modification...'}
            rows={1}
            className="w-full resize-none bg-transparent px-1 py-1 text-sm text-neutral-100 placeholder:text-neutral-500 focus:outline-none max-h-[160px] overflow-y-auto"
          />

          <div className="flex items-center justify-between pt-2 mt-1 border-t border-[#2d2d35]/60">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                aria-label="Joindre fichier"
                className="p-1.5 text-neutral-400 hover:text-neutral-200 hover:bg-[#27272b] rounded-xl transition-colors cursor-pointer"
              >
                <Paperclip className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                aria-label="Insérer image"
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
                className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-neutral-300 bg-[#27272b] hover:bg-[#323236] rounded-xl transition-colors border border-[#3f3f46] cursor-pointer"
              >
                <span className="w-2 h-2 rounded-full bg-blue-400" />
                Plan
              </button>

              <button
                type="button"
                onClick={() => setMode((m) => (m === 'agent' ? 'lite' : 'agent'))}
                className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-neutral-300 bg-[#27272b] hover:bg-[#323236] rounded-xl transition-colors border border-[#3f3f46] cursor-pointer"
              >
                <LayoutGrid className="h-3.5 w-3.5 text-neutral-400" />
                <span>{mode === 'agent' ? 'Complet' : 'Lite'}</span>
              </button>
            </div>

            <div className="flex items-center gap-1.5">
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
              <button
                type="button"
                onClick={handleSubmit}
                disabled={isRunning || (!input.trim() && !attachedImage)}
                aria-label="Envoyer"
                className="p-2 bg-white text-neutral-900 hover:bg-neutral-200 disabled:opacity-40 rounded-full transition-colors cursor-pointer"
              >
                {isRunning ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4" />}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
