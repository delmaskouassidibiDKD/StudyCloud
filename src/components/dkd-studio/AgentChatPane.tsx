import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Check,
  ChevronDown,
  FileCode2,
  FileText,
  Image as ImageIcon,
  Loader2,
  Mic,
  MicOff,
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

const QUICK_EXAMPLES = [
  'Créer un site vitrine professionnel avec navigation et formulaire de contact',
  'Construire une application de gestion de tâches avec filtres et sauvegarde locale',
  'Écrire et exécuter un script Python d’analyse de notes dans main.py',
];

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
      el.style.height = `${Math.min(el.scrollHeight, 150)}px`;
    }
  };

  const handleSubmit = () => {
    if (isRunning) return;
    const text = input.trim();
    if (!text && !attachedImage) return;
    onSendPrompt({
      prompt: text,
      mode,
      imageDataUrl: attachedImage,
    });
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
    <div className="flex flex-col h-full w-full min-h-0 bg-white dark:bg-[#0f1420] text-slate-800 dark:text-slate-100">
      {/* Barre modèle & solde crédits — sobre et structurée */}
      <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#131927] flex items-center justify-between gap-2 shrink-0 relative">
        <div className="relative min-w-0 flex-1">
          <button
            type="button"
            onClick={() => setModelMenuOpen((o) => !o)}
            className="flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-md bg-white dark:bg-[#192133] hover:bg-slate-100 dark:hover:bg-[#1f293f] border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-100 max-w-full cursor-pointer transition-colors"
          >
            <span className="truncate">{currentModelObj.name}</span>
            <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          </button>

          {modelMenuOpen && (
            <div className="absolute left-0 top-full mt-1 w-72 max-w-[85vw] rounded-lg bg-white dark:bg-[#161d2e] border border-slate-200 dark:border-slate-700 shadow-xl z-50 p-1 space-y-0.5">
              <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Modèles actifs
              </div>
              {models.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    onSelectModel(m.id);
                    setModelMenuOpen(false);
                  }}
                  className={`w-full text-left px-2.5 py-2 rounded-md transition-colors cursor-pointer ${
                    m.id === selectedModel
                      ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-semibold'
                      : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs truncate">{m.name}</span>
                    {m.id === selectedModel && <Check className="w-3.5 h-3.5 shrink-0" />}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onOpenCredits}
            className="px-2 py-1 rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer transition-colors"
            title="Consulter ou recharger vos crédits StudyCloud"
          >
            {credits ? `${credits.balance.toFixed(1)} cr.` : 'Crédits'}
          </button>

          {messages.length > 0 && (
            <button
              type="button"
              onClick={onClearChat}
              className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              title="Nouvelle discussion"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Fil de discussion */}
      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto px-3 py-3 space-y-3">
        {messages.length === 0 ? (
          <div className="py-4 px-1 space-y-4">
            <div className="border-b border-slate-200 dark:border-slate-800 pb-3">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Agent Delmas
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Décrivez ce que vous voulez construire. L’agent écrit les fichiers, vérifie le code dans le Terminal et met à jour l’aperçu.
              </p>
            </div>

            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Exemples
              </p>
              {QUICK_EXAMPLES.map((example) => (
                <button
                  key={example}
                  type="button"
                  onClick={() => setInput(example)}
                  className="w-full text-left px-3 py-2 rounded-md bg-slate-50 dark:bg-[#141a29] hover:bg-slate-100 dark:hover:bg-[#1b2336] border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 transition-colors cursor-pointer"
                >
                  {example}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col gap-1 ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[94%] rounded-lg px-3 py-2.5 text-xs leading-relaxed ${
                  msg.role === 'user'
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-50 dark:bg-[#151c2c] border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100'
                }`}
              >
                {msg.imagePreview && (
                  <img
                    src={msg.imagePreview}
                    alt="Maquette jointe"
                    className="mb-2 max-h-36 rounded border border-white/15 object-cover"
                  />
                )}
                <div className="whitespace-pre-wrap break-words">{msg.content}</div>

                {/* Fichiers modifiés */}
                {msg.operations && msg.operations.length > 0 && (
                  <div className="mt-2 pt-2 border-t border-slate-200 dark:border-slate-700/70 flex flex-wrap gap-1.5">
                    {msg.operations.map((op, idx) => (
                      <button
                        key={`${op.path}-${idx}`}
                        type="button"
                        onClick={() => op.action === 'write' && onJumpToFile(op.path)}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-mono border cursor-pointer transition-colors ${
                          op.action === 'delete'
                            ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                            : 'bg-white dark:bg-[#101522] border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-indigo-500'
                        }`}
                      >
                        <FileCode2 className="w-3 h-3 text-slate-400" />
                        <span>{op.action === 'delete' ? `Supprimé ${op.path}` : op.path}</span>
                      </button>
                    ))}
                  </div>
                )}

                {/* Commandes exécutées dans le Terminal par l'Agent */}
                {msg.commands && msg.commands.length > 0 && (
                  <div className="mt-2 pt-2 border-t border-slate-200 dark:border-slate-700/70 space-y-1">
                    {msg.commands.map((c, idx) => (
                      <button
                        key={`${c.cmd}-${idx}`}
                        type="button"
                        onClick={onOpenTerminal}
                        className="w-full flex items-center justify-between gap-2 px-2 py-1 rounded bg-slate-900 text-slate-200 font-mono text-[11px] text-left hover:bg-slate-800 cursor-pointer"
                        title={c.output || c.cmd}
                      >
                        <span className="flex items-center gap-1.5 truncate">
                          <Terminal className="w-3 h-3 text-slate-400 shrink-0" />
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
                  <div className="mt-2 flex items-center justify-between gap-2 text-[10px] text-slate-400">
                    <span>
                      {msg.modelDisplay || 'Agent Delmas'}
                      {msg.creditsSpent !== undefined ? ` · ${msg.creditsSpent.toFixed(2)} cr.` : ''}
                    </span>
                    {msg.snapshotBefore && (
                      <button
                        type="button"
                        onClick={() => onRollbackSnapshot(msg.snapshotBefore!)}
                        className="inline-flex items-center gap-1 text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer"
                        title="Revenir à l'état précédent des fichiers"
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
          <div className="flex items-center gap-2 rounded-lg bg-slate-100 dark:bg-[#161d2e] border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs text-slate-600 dark:text-slate-300">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-500 shrink-0" />
            <span>{statusNote || 'Exécution en cours…'}</span>
          </div>
        )}
      </div>

      {/* Zone de saisie — propre, plate, professionnelle */}
      <div className="p-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111623] shrink-0">
        {attachedImage && (
          <div className="mb-2 inline-flex items-center gap-2 rounded-md bg-white dark:bg-[#1a2234] border border-slate-200 dark:border-slate-700 p-1.5 pr-2">
            <img src={attachedImage} alt="Aperçu" className="h-8 w-8 rounded object-cover" />
            <span className="text-[11px] text-slate-600 dark:text-slate-300">Image jointe</span>
            <button
              type="button"
              onClick={() => setAttachedImage(null)}
              className="p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <div className="flex flex-col rounded-lg bg-white dark:bg-[#171e2e] border border-slate-300 dark:border-slate-700 p-2 focus-within:border-indigo-500 transition-colors">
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
              mode === 'lite'
                ? 'Modification ciblée...'
                : 'Décrivez la fonctionnalité ou la page à développer...'
            }
            rows={2}
            className="w-full resize-none bg-transparent px-1 py-0.5 text-xs sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none max-h-[150px] overflow-y-auto"
          />

          <div className="flex items-center justify-between pt-2 mt-1 border-t border-slate-200 dark:border-slate-800 gap-1">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                title="Joindre une capture ou maquette"
                className="p-1.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors cursor-pointer"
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
                className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md border border-slate-200 dark:border-slate-700 cursor-pointer"
                title="Rédiger un plan détaillé"
              >
                <FileText className="h-3 w-3" />
                Plan
              </button>

              <button
                type="button"
                onClick={() => setMode((m) => (m === 'agent' ? 'lite' : 'agent'))}
                className={`px-2 py-1 text-[11px] font-medium rounded-md border cursor-pointer transition-colors ${
                  mode === 'agent'
                    ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300'
                    : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
                title="Basculer entre mode Complet et mode Rapide"
              >
                {mode === 'agent' ? 'Complet' : 'Rapide'}
              </button>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={toggleVoice}
                title={isListening ? 'Arrêter la dictée' : 'Dictée vocale'}
                className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                  isListening
                    ? 'bg-rose-100 dark:bg-rose-950 text-rose-600 dark:text-rose-400'
                    : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              </button>

              <button
                type="button"
                onClick={handleSubmit}
                disabled={isRunning || (!input.trim() && !attachedImage)}
                aria-label="Envoyer"
                className="p-1.5 bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-40 disabled:cursor-not-allowed rounded-md transition-colors cursor-pointer"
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
