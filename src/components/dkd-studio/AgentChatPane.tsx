import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Check,
  ChevronDown,
  FileCode2,
  Image as ImageIcon,
  LayoutGrid,
  Loader2,
  Mic,
  MicOff,
  Paperclip,
  RotateCcw,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import {
  StudioChatMessage,
  StudioCreditsState,
  StudioModelOption,
} from './types';

interface AgentChatPaneProps {
  messages: StudioChatMessage[];
  isRunning: boolean;
  statusNote?: string;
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

export const AgentChatPane: React.FC<AgentChatPaneProps> = ({
  messages,
  isRunning,
  statusNote,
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
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<any>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages.length, isRunning, statusNote]);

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
      try { recognitionRef.current.stop(); } catch {}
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

  return (
    <div className="flex flex-col h-full w-full min-h-0 bg-[#121212] text-neutral-100">
      {/* Barre modèle & crédits sombre #18181b */}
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
            <div className="absolute left-0 top-full mt-1.5 w-64 max-w-[85vw] rounded-xl bg-[#18181b] border border-neutral-700 shadow-2xl z-50 p-1 space-y-0.5">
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
                  <span className="truncate">{m.name}</span>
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
              title="Effacer le chat"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Fil de discussion */}
      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto px-3 py-3 space-y-3">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4 text-neutral-500">
            <p className="text-sm font-medium text-neutral-300">Agent Delmas prêt</p>
            <p className="mt-1 text-xs text-neutral-500 max-w-xs">
              Demandez une création, une modification ou une commande Terminal.
            </p>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col gap-1 ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[94%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                  msg.role === 'user'
                    ? 'bg-[#27272c] border border-neutral-700 text-white rounded-br-sm'
                    : 'bg-[#18181b] border border-neutral-800 text-neutral-200 rounded-bl-sm'
                }`}
              >
                {msg.imagePreview && (
                  <img
                    src={msg.imagePreview}
                    alt="Maquette"
                    className="mb-2 max-h-36 rounded-lg border border-neutral-700 object-cover"
                  />
                )}
                <div className="whitespace-pre-wrap break-words">{msg.content}</div>

                {msg.operations && msg.operations.length > 0 && (
                  <div className="mt-2 pt-2 border-t border-neutral-800 flex flex-wrap gap-1.5">
                    {msg.operations.map((op, idx) => (
                      <button
                        key={`${op.path}-${idx}`}
                        type="button"
                        onClick={() => op.action === 'write' && onJumpToFile(op.path)}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-mono border cursor-pointer ${
                          op.action === 'delete'
                            ? 'bg-rose-950/40 border-rose-900 text-rose-300'
                            : 'bg-[#121214] border-neutral-700 text-neutral-200 hover:border-neutral-500'
                        }`}
                      >
                        <FileCode2 className="w-3 h-3 text-neutral-400" />
                        <span>{op.action === 'delete' ? `Supprimé ${op.path}` : op.path}</span>
                      </button>
                    ))}
                  </div>
                )}

                {msg.commands && msg.commands.length > 0 && (
                  <div className="mt-2 pt-2 border-t border-neutral-800 space-y-1">
                    {msg.commands.map((c, idx) => (
                      <button
                        key={`${c.cmd}-${idx}`}
                        type="button"
                        onClick={onOpenTerminal}
                        className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#0d0d10] border border-neutral-800 text-neutral-200 font-mono text-[11px] text-left hover:border-neutral-600 cursor-pointer"
                        title={c.output || c.cmd}
                      >
                        <span className="flex items-center gap-1.5 truncate">
                          <Terminal className="w-3 h-3 text-neutral-400 shrink-0" />
                          <span className="truncate">$ {c.cmd}</span>
                        </span>
                        <span
                          className={`text-[10px] font-sans font-semibold shrink-0 ${
                            c.ok ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {c.ok ? 'OK' : 'Erreur'}
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {msg.role === 'assistant' && (msg.creditsSpent !== undefined || msg.snapshotBefore) && (
                  <div className="mt-2 flex items-center justify-between gap-2 text-[10px] text-neutral-500">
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
                        Annuler
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))
        )}

        {isRunning && (
          <div className="flex items-center gap-2 rounded-xl bg-[#18181b] border border-neutral-800 px-3 py-2 text-xs text-neutral-300">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-neutral-400 shrink-0" />
            <span>{statusNote || 'Agent Delmas travaille…'}</span>
          </div>
        )}
      </div>

      {/* Zone de saisie EXACTE de ChatInput.tsx de l'utilisateur */}
      <div className="p-2.5 bg-[#121212] shrink-0">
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
            placeholder={mode === 'lite' ? 'Modifications rapides...' : 'Décrivez ce que vous souhaitez développer...'}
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
