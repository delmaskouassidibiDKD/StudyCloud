import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  ChevronDown,
  FileCode2,
  Image as ImageIcon,
  LayoutGrid,
  Loader2,
  Mic,
  MicOff,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import {
  StudioChatMessage,
  StudioCreditsState,
  StudioModelOption,
} from './types';

interface AgentChatPaneProps {
  messages: StudioChatMessage[];
  isRunning: boolean;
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
  onRollbackSnapshot: (snapshot: Record<string, string>) => void;
  onClearChat: () => void;
}

const STARTER_PROMPTS = [
  {
    label: 'Site portfolio étudiant moderne',
    prompt: 'Crée un site portfolio moderne en français avec section Hero, projets filtrables, compétences et formulaire de contact fonctionnel.',
  },
  {
    label: 'Boutique e-commerce avec panier',
    prompt: 'Crée une boutique e-commerce élégante avec catalogue produits, filtres par catégorie, recherche instantanée et panier interactif avec total.',
  },
  {
    label: 'Application de révision & Pomodoro',
    prompt: 'Crée une application étudiante avec minuteur Pomodoro fonctionnel, liste de tâches par matière et statistiques de productivité sauvegardées.',
  },
  {
    label: 'Programme Python calcul & stats',
    prompt: 'Crée un script Python propre dans main.py qui analyse une liste de notes d’examen (moyenne, médiane, écart-type, classement et graphique ASCII).',
  },
];

export const AgentChatPane: React.FC<AgentChatPaneProps> = ({
  messages,
  isRunning,
  models,
  selectedModel,
  onSelectModel,
  credits,
  onOpenCredits,
  onSendPrompt,
  onOpenPlanner,
  onJumpToFile,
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
  }, [messages.length, isRunning]);

  const currentModelObj =
    models.find((m) => m.id === selectedModel) ||
    models[0] || { id: 'agent-delmas', name: 'Agent Delmas (Auto Code & Design)' };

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
    onSendPrompt({
      prompt: text,
      mode,
      imageDataUrl: attachedImage,
    });
    setInput('');
    setAttachedImage(null);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  };

  const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setAttachedImage(reader.result);
      }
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
        if (transcript) {
          setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
        }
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
    <div className="flex flex-col h-full w-full min-h-0 bg-[#121216] text-neutral-100">
      {/* En-tête Agent Delmas + Sélecteur modèle + Crédits IA */}
      <div className="px-3 py-2 border-b border-white/10 bg-[#151720] flex items-center justify-between gap-2 shrink-0 relative">
        <div className="relative min-w-0 flex-1">
          <button
            type="button"
            onClick={() => setModelMenuOpen((o) => !o)}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-xs font-semibold text-white max-w-full cursor-pointer transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5 text-orange-400 shrink-0" />
            <span className="truncate">{currentModelObj.name}</span>
            <ChevronDown className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
          </button>

          {modelMenuOpen && (
            <div className="absolute left-0 top-full mt-1.5 w-72 max-w-[85vw] rounded-2xl bg-[#181b25] border border-white/15 shadow-2xl z-50 p-1.5 space-y-0.5">
              <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-neutral-500">
                Moteurs IA StudyCloud
              </div>
              {models.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    onSelectModel(m.id);
                    setModelMenuOpen(false);
                  }}
                  className={`w-full text-left px-2.5 py-2 rounded-xl transition-colors cursor-pointer ${
                    m.id === selectedModel
                      ? 'bg-orange-500/15 border border-orange-500/35 text-orange-200'
                      : 'hover:bg-white/[0.05] text-neutral-200 border border-transparent'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold truncate">{m.name}</span>
                    {m.badge && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-white/10 text-neutral-300 shrink-0">
                        {m.badge}
                      </span>
                    )}
                  </div>
                  {m.description && (
                    <p className="mt-0.5 text-[10px] text-neutral-400 line-clamp-2">{m.description}</p>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onOpenCredits}
            className="flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-300 hover:bg-amber-500/20 text-[11px] font-bold cursor-pointer transition-colors"
            title="Voir ou recharger vos Crédits IA StudyCloud"
          >
            <Zap className="w-3 h-3" />
            <span>{credits ? `${credits.balance.toFixed(1)} cr.` : 'Crédits IA'}</span>
          </button>

          {messages.length > 0 && (
            <button
              type="button"
              onClick={onClearChat}
              className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-white/10 cursor-pointer"
              title="Effacer la conversation"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Historique de discussion */}
      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto px-3 py-3 space-y-3">
        {messages.length === 0 ? (
          <div className="py-4 px-1 space-y-4">
            <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-[#181b26] to-[#12131a] p-4">
              <div className="flex items-center gap-2 text-xs font-bold text-orange-400">
                <Sparkles className="w-4 h-4" />
                Agent Delmas Codeur — DKD Studio
              </div>
              <p className="mt-1.5 text-xs text-neutral-300 leading-relaxed">
                Décrivez le site web, l'application React/Tailwind ou le script Python que vous souhaitez créer. Je conçois le design, j'écris tous les fichiers et j'affiche le résultat en direct.
              </p>
            </div>

            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500 px-1">
                Idées rapides
              </p>
              {STARTER_PROMPTS.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => setInput(item.prompt)}
                  className="w-full text-left px-3 py-2.5 rounded-xl bg-[#191b23] hover:bg-[#222530] border border-white/5 hover:border-orange-500/30 text-xs text-neutral-200 transition-colors cursor-pointer"
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col gap-1.5 ${
                msg.role === 'user' ? 'items-end' : 'items-start'
              }`}
            >
              <div
                className={`max-w-[94%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                  msg.role === 'user'
                    ? 'bg-orange-500 text-white rounded-br-md shadow-lg shadow-orange-500/15'
                    : 'bg-[#1a1d27] border border-white/10 text-neutral-100 rounded-bl-md'
                }`}
              >
                {msg.imagePreview && (
                  <img
                    src={msg.imagePreview}
                    alt="Maquette jointe"
                    className="mb-2 max-h-36 rounded-lg border border-white/15 object-cover"
                  />
                )}
                <div className="whitespace-pre-wrap break-words">{msg.content}</div>

                {/* Fichiers créés / modifiés par l'Agent */}
                {msg.operations && msg.operations.length > 0 && (
                  <div className="mt-2.5 pt-2 border-t border-white/10 flex flex-wrap gap-1.5">
                    {msg.operations.map((op, idx) => (
                      <button
                        key={`${op.path}-${idx}`}
                        type="button"
                        onClick={() => op.action === 'write' && onJumpToFile(op.path)}
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-mono font-semibold border cursor-pointer transition-colors ${
                          op.action === 'delete'
                            ? 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                            : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/20'
                        }`}
                      >
                        <FileCode2 className="w-3 h-3" />
                        <span>{op.action === 'delete' ? `Supprimé ${op.path}` : op.path}</span>
                      </button>
                    ))}
                  </div>
                )}

                {/* Pied de message Agent (modèle, crédits, rollback) */}
                {msg.role === 'assistant' && (msg.creditsSpent !== undefined || msg.snapshotBefore) && (
                  <div className="mt-2 flex items-center justify-between gap-2 text-[10px] text-neutral-400">
                    <span>
                      {msg.modelDisplay || 'Agent Delmas'}
                      {msg.creditsSpent !== undefined ? ` • -${msg.creditsSpent.toFixed(2)} cr.` : ''}
                    </span>
                    {msg.snapshotBefore && (
                      <button
                        type="button"
                        onClick={() => onRollbackSnapshot(msg.snapshotBefore!)}
                        className="inline-flex items-center gap-1 text-neutral-300 hover:text-orange-300 cursor-pointer"
                        title="Revenir à l'état des fichiers avant cette génération"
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
          <div className="flex items-center gap-2.5 rounded-2xl bg-[#1a1d27] border border-orange-500/30 px-3.5 py-2.5 text-xs text-orange-200">
            <Loader2 className="w-4 h-4 animate-spin text-orange-400 shrink-0" />
            <span>Agent Delmas conçoit et écrit le code de votre projet…</span>
          </div>
        )}
      </div>

      {/* Zone de saisie style Replit Mobile/Desktop (reprise fidèle de ChatInput.tsx) */}
      <div className="p-2.5 border-t border-white/10 bg-[#121216] shrink-0">
        {attachedImage && (
          <div className="mb-2 inline-flex items-center gap-2 rounded-xl bg-[#1e1e26] border border-white/10 p-1.5 pr-2.5">
            <img src={attachedImage} alt="Aperçu" className="h-9 w-9 rounded-lg object-cover" />
            <span className="text-[11px] text-neutral-300">Maquette / capture jointe</span>
            <button
              type="button"
              onClick={() => setAttachedImage(null)}
              className="p-0.5 text-neutral-400 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <div className="relative flex flex-col rounded-2xl bg-[#1e1e22] border border-[#2d2d35] shadow-xl p-2.5 focus-within:border-orange-500/60 transition-all">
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
                ? 'Modification rapide (couleurs, texte, petit ajout)...'
                : 'Décrivez le site, l’app ou le script Python à créer...'
            }
            rows={1}
            className="w-full resize-none bg-transparent px-1 py-1 text-xs sm:text-sm text-neutral-100 placeholder:text-neutral-500 focus:outline-none max-h-[160px] overflow-y-auto"
          />

          <div className="flex items-center justify-between pt-2 mt-1 border-t border-[#2d2d35]/70 gap-1">
            <div className="flex items-center gap-1 flex-wrap">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                aria-label="Joindre une image ou maquette"
                title="Joindre une capture d'écran / maquette UI"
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
                className="flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-neutral-200 bg-[#27272b] hover:bg-[#323236] rounded-xl transition-colors border border-[#3f3f46] cursor-pointer"
                title="Ouvrir le Studio de Plan & Architecture"
              >
                <span className="w-2 h-2 rounded-full bg-blue-400" />
                Plan
              </button>

              <button
                type="button"
                onClick={() => setMode((m) => (m === 'agent' ? 'lite' : 'agent'))}
                className={`flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-xl transition-colors border cursor-pointer ${
                  mode === 'agent'
                    ? 'bg-orange-500/15 border-orange-500/40 text-orange-300'
                    : 'bg-[#27272b] border-[#3f3f46] text-neutral-300 hover:bg-[#323236]'
                }`}
                title="Basculer entre mode Agent Complet (120B) et Lite Rapide"
              >
                <LayoutGrid className="h-3 w-3" />
                <span>{mode === 'agent' ? 'Agent' : 'Lite'}</span>
              </button>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={toggleVoice}
                aria-label="Dictée vocale"
                title={isListening ? 'Arrêter la dictée' : 'Dicter au micro'}
                className={`p-1.5 rounded-xl transition-colors cursor-pointer ${
                  isListening
                    ? 'bg-rose-500/20 text-rose-400 animate-pulse'
                    : 'text-neutral-400 hover:text-neutral-200 hover:bg-[#27272b]'
                }`}
              >
                {isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              </button>

              <button
                type="button"
                onClick={handleSubmit}
                disabled={isRunning || (!input.trim() && !attachedImage)}
                aria-label="Envoyer à Agent Delmas"
                className="p-2 bg-white text-neutral-900 hover:bg-neutral-200 disabled:opacity-40 disabled:cursor-not-allowed rounded-full transition-colors cursor-pointer"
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
