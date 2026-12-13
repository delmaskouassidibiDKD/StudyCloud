import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUp,
  ChevronDown,
  Code2,
  Clock,
  FolderKanban,
  Globe,
  Image as ImageIcon,
  LayoutGrid,
  Menu,
  Mic,
  MicOff,
  Paperclip,
  Plus,
  Settings,
  Terminal,
  Trash2,
  X,
  Check,
  ExternalLink,
  BookOpen,
  CreditCard,
  FileText,
} from 'lucide-react';
import {
  StudioCreditsState,
  StudioModelOption,
  StudioProjectSummary,
  StudioTemplateId,
} from './types';
import { ActiveSandboxJobSummary } from './sandboxClient';
import { StudioExpandControls } from './StudioExpandControls';

interface StudioHomeScreenProps {
  projects: StudioProjectSummary[];
  activeJobs?: ActiveSandboxJobSummary[];
  isLoadingProjects: boolean;
  models: StudioModelOption[];
  selectedModel: string;
  onSelectModel: (id: string) => void;
  credits: StudioCreditsState | null;
  onBackToStudyCloud: () => void;
  onStartFromPrompt: (params: {
    prompt: string;
    templateHint: StudioTemplateId;
    mode: 'agent' | 'lite';
    designPresetId?: string | null;
    imageDataUrl?: string | null;
  }) => void;
  onOpenProject: (projectId: string) => void;
  onDeleteProject: (projectId: string) => void;
  onCreateBlankProject: (template: StudioTemplateId) => void;
  onOpenPlanner: () => void;
  onOpenCredits: () => void;
  onOpenTools: () => void;
}

const STARTER_PILLS: Array<{
  label: string;
  template: StudioTemplateId;
  prompt: string;
  icon: 'globe' | 'code' | 'terminal' | 'grid';
}> = [
  {
    label: 'Créer un site web',
    template: 'web-react',
    icon: 'globe',
    prompt: 'Crée un site web moderne et responsive avec une barre de navigation, une présentation claire et un formulaire de contact fonctionnel.',
  },
  {
    label: 'Application interactive',
    template: 'web-react',
    icon: 'code',
    prompt: 'Crée une application web interactive complète avec recherche, filtres et sauvegarde locale.',
  },
  {
    label: 'Programme Python',
    template: 'python',
    icon: 'terminal',
    prompt: 'Écris un programme Python propre dans main.py avec fonctions réutilisables et exécute-le dans le terminal.',
  },
  {
    label: 'Tableau de bord',
    template: 'dashboard',
    icon: 'grid',
    prompt: 'Crée un tableau de bord clair avec indicateurs clés, recherche et tableau de suivi.',
  },
];

const DESIGN_VIBE_PRESETS: Array<{
  id: string;
  label: string;
  swatches: [string, string, string];
}> = [
  { id: 'auto', label: 'Auto (IA)', swatches: ['#2563EB', '#10B981', '#F59E0B'] },
  { id: 'vibrant-pop-studio', label: 'Pop Multicolore', swatches: ['#FF4D6D', '#2563EB', '#F59E0B'] },
  { id: 'pastel-creative', label: 'Pastel Doux', swatches: ['#7C3AED', '#FB7185', '#06B6D4'] },
  { id: 'saas-multi-accent', label: 'SaaS Clair', swatches: ['#2563EB', '#059669', '#7C3AED'] },
  { id: 'editorial-warm', label: 'Éditorial Chaud', swatches: ['#FBF8F3', '#C2410C', '#15803D'] },
  { id: 'neo-brutalist-bold', label: 'Néo-Brutaliste', swatches: ['#FF2E93', '#FACC15', '#06B6D4'] },
  { id: 'afrotech-solar', label: 'Afro-Tech Solaire', swatches: ['#047857', '#EA580C', '#EAB308'] },
  { id: 'beauty-atelier-rose', label: 'Beauté Rose', swatches: ['#FFF8F6', '#BE185D', '#EA580C'] },
  { id: 'agency-bili', label: 'Cinéma Sombre', swatches: ['#0B0908', '#F97316', '#FAF6F2'] },
];

export const StudioHomeScreen: React.FC<StudioHomeScreenProps> = ({
  projects,
  activeJobs = [],
  isLoadingProjects,
  models,
  selectedModel,
  onSelectModel,
  credits,
  onBackToStudyCloud,
  onStartFromPrompt,
  onOpenProject,
  onDeleteProject,
  onCreateBlankProject,
  onOpenPlanner,
  onOpenCredits,
  onOpenTools,
}) => {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [activeSection, setActiveSection] = useState<'new' | 'apps' | 'history'>('new');
  const [prompt, setPrompt] = useState('');
  const [mode, setMode] = useState<'agent' | 'lite'>('agent');
  const [designPresetId, setDesignPresetId] = useState<string>('auto');
  const [templateHint, setTemplateHint] = useState<StudioTemplateId>('web-react');
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [attachedImage, setAttachedImage] = useState<string | null>(null);
  const [isListening, setIsListening] = useState(false);
  const [voiceWarning, setVoiceWarning] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const modelMenuRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<any>(null);

  useEffect(() => {
    const onDocDown = (e: MouseEvent) => {
      if (modelMenuRef.current && !modelMenuRef.current.contains(e.target as Node)) {
        setModelMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModelMenuOpen(false);
    };
    document.addEventListener('mousedown', onDocDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  const currentModel =
    models.find((m) => m.id === selectedModel) ||
    models[0] || { id: 'agent-delmas', name: 'Agent Delmas' };

  const handleTextareaChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setPrompt(e.target.value);
    const el = textareaRef.current;
    if (el) {
      el.style.height = 'auto';
      el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
    }
  };

  const handleSubmit = () => {
    const clean = prompt.trim();
    if (!clean && !attachedImage) return;
    const isPy = /\bpython\b|\.py\b/i.test(clean);
    onStartFromPrompt({
      prompt: clean,
      templateHint: isPy ? 'python' : templateHint,
      mode,
      designPresetId: designPresetId === 'auto' ? null : designPresetId,
      imageDataUrl: attachedImage,
    });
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
    if (!SpeechRec) {
      setVoiceWarning('Dictée vocale non supportée sur ce navigateur (utilisez Chrome ou Edge).');
      window.setTimeout(() => setVoiceWarning(null), 3500);
      return;
    }
    try {
      const rec = new SpeechRec();
      rec.lang = 'fr-FR';
      rec.continuous = false;
      rec.interimResults = false;
      rec.onresult = (ev: any) => {
        const transcript = ev.results?.[0]?.[0]?.transcript || '';
        if (transcript) setPrompt((prev) => (prev ? `${prev} ${transcript}` : transcript));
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

  const renderPillIcon = (kind: 'globe' | 'code' | 'terminal' | 'grid') => {
    if (kind === 'globe') return <Globe className="w-3.5 h-3.5 text-sky-400" />;
    if (kind === 'code') return <Code2 className="w-3.5 h-3.5 text-emerald-400" />;
    if (kind === 'terminal') return <Terminal className="w-3.5 h-3.5 text-amber-400" />;
    return <LayoutGrid className="w-3.5 h-3.5 text-indigo-400" />;
  };

  return (
    <div className="flex flex-col h-full w-full bg-[#121212] text-neutral-100 relative overflow-hidden">
      {/* Tiroir latéral gauche (cadré dans DKD Studio — jamais caché derrière la barre latérale StudyCloud) */}
      {sidebarOpen && (
        <div className="absolute inset-0 z-50 flex">
          <div
            className="absolute inset-0 bg-black/60"
            onClick={() => setSidebarOpen(false)}
          />
          <aside className="relative z-10 w-72 max-w-[85%] h-full bg-[#18181b] border-r border-neutral-800 flex flex-col text-neutral-200 shadow-2xl">
            <div className="px-4 py-3.5 border-b border-neutral-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-lg bg-neutral-800 border border-neutral-700 flex items-center justify-center text-xs font-black text-white">
                  DKD
                </div>
                <span className="text-sm font-bold text-white tracking-tight">DKD Studio</span>
              </div>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                className="p-1.5 rounded-lg hover:bg-neutral-800 text-neutral-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-5">
              {/* Section CRÉER */}
              <div className="space-y-1">
                <p className="px-3 text-[10px] font-semibold uppercase tracking-wider text-neutral-500">
                  Créer
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setActiveSection('new');
                    setSidebarOpen(false);
                  }}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium cursor-pointer transition-colors ${
                    activeSection === 'new'
                      ? 'bg-neutral-800 text-white'
                      : 'text-neutral-300 hover:bg-neutral-800/60'
                  }`}
                >
                  <Plus className="w-4 h-4" />
                  Nouvelle application
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveSection('apps');
                    setSidebarOpen(false);
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium cursor-pointer transition-colors ${
                    activeSection === 'apps'
                      ? 'bg-neutral-800 text-white'
                      : 'text-neutral-300 hover:bg-neutral-800/60'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <FolderKanban className="w-4 h-4" />
                    Mes applications
                  </span>
                  <span className="text-xs text-neutral-400">{projects.length}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveSection('history');
                    setSidebarOpen(false);
                  }}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium cursor-pointer transition-colors ${
                    activeSection === 'history'
                      ? 'bg-neutral-800 text-white'
                      : 'text-neutral-300 hover:bg-neutral-800/60'
                  }`}
                >
                  <Clock className="w-4 h-4" />
                  Historique
                </button>
              </div>

              {/* Section GÉRER */}
              <div className="space-y-1">
                <p className="px-3 text-[10px] font-semibold uppercase tracking-wider text-neutral-500">
                  Gérer
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSidebarOpen(false);
                    onOpenPlanner();
                  }}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-neutral-300 hover:bg-neutral-800/60 cursor-pointer"
                >
                  <FileText className="w-4 h-4 text-neutral-400" />
                  Plan &amp; Conception
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSidebarOpen(false);
                    onOpenCredits();
                  }}
                  className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium text-neutral-300 hover:bg-neutral-800/60 cursor-pointer"
                >
                  <span className="flex items-center gap-3">
                    <CreditCard className="w-4 h-4 text-neutral-400" />
                    Crédits &amp; Stockage
                  </span>
                  {credits && (
                    <span className="text-xs text-neutral-400">{credits.balance.toFixed(1)} cr.</span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSidebarOpen(false);
                    onOpenTools();
                  }}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-neutral-300 hover:bg-neutral-800/60 cursor-pointer"
                >
                  <BookOpen className="w-4 h-4 text-neutral-400" />
                  Outils &amp; Guide
                </button>
              </div>
            </div>

            <div className="p-3 border-t border-neutral-800">
              <button
                type="button"
                onClick={onBackToStudyCloud}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-xs font-semibold text-neutral-300 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                Retour à StudyCloud
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Barre supérieure épurée + boutons de zoom / plein écran StudyCloud toujours visibles */}
      <header className="px-3 sm:px-5 py-2.5 border-b border-neutral-800/70 bg-[#121212] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            className="h-8 w-8 sm:h-9 sm:w-9 rounded-xl bg-[#1c1c1e] hover:bg-[#27272a] border border-[#2d2d35] flex items-center justify-center text-neutral-200 cursor-pointer transition-colors shrink-0"
            title="Menu DKD Studio"
          >
            <Menu className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onBackToStudyCloud}
            className="h-8 sm:h-9 px-2.5 sm:px-3 rounded-xl bg-[#1c1c1e] hover:bg-[#27272a] border border-[#2d2d35] flex items-center gap-1.5 text-xs font-medium text-neutral-300 hover:text-white cursor-pointer transition-colors shrink-0"
            title="Retour à StudyCloud"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">StudyCloud</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {projects.length > 0 && activeSection === 'new' && (
            <button
              type="button"
              onClick={() => setActiveSection('apps')}
              className="h-8 sm:h-9 px-2.5 sm:px-3 rounded-xl bg-[#1c1c1e] hover:bg-[#27272a] border border-[#2d2d35] flex items-center gap-1.5 text-xs font-medium text-neutral-300 hover:text-white cursor-pointer shrink-0"
            >
              <FolderKanban className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Mes apps ({projects.length})</span>
              <span className="sm:hidden">{projects.length}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onOpenCredits}
            className="h-8 sm:h-9 px-2.5 sm:px-3 rounded-xl bg-[#1c1c1e] hover:bg-[#27272a] border border-[#2d2d35] text-xs font-semibold text-neutral-300 hover:text-white cursor-pointer shrink-0"
            title="Crédits IA StudyCloud"
          >
            {credits ? `${credits.balance.toFixed(1)} cr.` : 'Crédits'}
          </button>
          <button
            type="button"
            onClick={onOpenTools}
            className="h-8 w-8 sm:h-9 sm:w-9 rounded-xl bg-[#1c1c1e] hover:bg-[#27272a] border border-[#2d2d35] flex items-center justify-center text-neutral-300 hover:text-white cursor-pointer shrink-0"
            title="Paramètres & Outils"
          >
            <Settings className="w-4 h-4" />
          </button>

          {/* Boutons Zoom progressif & Plein écran (masquer barre supérieure / barre latérale gauche) */}
          <StudioExpandControls />
        </div>
      </header>

      {/* Corps principal */}
      <main className="flex-1 min-h-0 overflow-y-auto px-4 pb-8 flex flex-col">
        {activeSection === 'new' ? (
          <div className="my-auto w-full max-w-2xl mx-auto flex flex-col items-center py-6">
            {/* Identité discrète & titre central */}
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#1c1c1f] border border-[#2d2d35] text-xs text-neutral-300 mb-5">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              <span>DKD Studio · Agent Delmas</span>
            </div>

            <h1 className="text-2xl sm:text-4xl font-semibold tracking-tight text-white text-center mb-7">
              Que voulez-vous construire aujourd&apos;hui ?
            </h1>

            {/* Boîte de saisie exacte de l'application d'origine (ChatInput.tsx) */}
            <div className="w-full relative flex flex-col rounded-2xl bg-[#1e1e22] border border-[#2d2d35] shadow-2xl p-3.5 focus-within:border-neutral-500 transition-all">
              {attachedImage && (
                <div className="mb-2 inline-flex items-center gap-2 rounded-xl bg-[#27272b] border border-neutral-700 p-1.5 pr-2.5 self-start">
                  <img src={attachedImage} alt="Maquette" className="h-9 w-9 rounded-lg object-cover" />
                  <span className="text-xs text-neutral-300">Image jointe</span>
                  <button
                    type="button"
                    onClick={() => setAttachedImage(null)}
                    className="text-neutral-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <textarea
                ref={textareaRef}
                value={prompt}
                onChange={handleTextareaChange}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSubmit();
                  }
                }}
                placeholder="Décrivez votre site, application ou script Python..."
                rows={2}
                className="w-full resize-none bg-transparent px-1 py-1 text-sm sm:text-base text-neutral-100 placeholder:text-neutral-500 focus:outline-none max-h-[180px] overflow-y-auto"
              />

              <div className="flex items-center justify-between pt-2.5 mt-2 border-t border-[#2d2d35]/70 gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    title="Joindre une image ou capture d'écran"
                    aria-label="Joindre une image ou capture d'écran"
                    className="p-2 text-neutral-400 hover:text-neutral-200 hover:bg-[#27272b] rounded-xl transition-colors cursor-pointer"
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
                    title="Rédiger un cahier des charges / plan détaillé"
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-neutral-300 bg-[#27272b] hover:bg-[#323236] rounded-xl transition-colors border border-[#3f3f46] cursor-pointer"
                  >
                    <span className="w-2 h-2 rounded-full bg-blue-400" />
                    Cahier
                  </button>

                  {/* Sélecteur de modèle */}
                  <div className="relative" ref={modelMenuRef}>
                    <button
                      type="button"
                      onClick={() => setModelMenuOpen((o) => !o)}
                      className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-neutral-300 bg-[#27272b] hover:bg-[#323236] rounded-xl transition-colors border border-[#3f3f46] cursor-pointer max-w-[180px]"
                    >
                      <span className="truncate">{currentModel.name}</span>
                      <ChevronDown className="h-3 w-3 text-neutral-400 shrink-0" />
                    </button>

                    {modelMenuOpen && (
                      <div className="absolute left-0 bottom-full mb-1.5 w-72 max-h-72 overflow-y-auto rounded-xl bg-[#18181b] border border-neutral-700 shadow-2xl z-50 p-1.5 space-y-0.5">
                        {models.map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => {
                              onSelectModel(m.id);
                              setModelMenuOpen(false);
                            }}
                            className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left text-xs cursor-pointer ${
                              m.id === selectedModel
                                ? 'bg-neutral-800 text-white font-semibold'
                                : 'text-neutral-300 hover:bg-neutral-800/60'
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

                  <button
                    type="button"
                    onClick={() => setMode((m) => (m === 'agent' ? 'lite' : 'agent'))}
                    className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-neutral-300 bg-[#27272b] hover:bg-[#323236] rounded-xl transition-colors border border-[#3f3f46] cursor-pointer"
                  >
                    <LayoutGrid className="h-3.5 w-3.5 text-neutral-400" />
                    <span>{mode === 'agent' ? 'Complet' : 'Lite'}</span>
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={toggleVoice}
                    aria-label="Dictée vocale"
                    className={`p-2 rounded-xl transition-colors cursor-pointer ${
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
                    disabled={!prompt.trim() && !attachedImage}
                    aria-label="Démarrer"
                    className="p-2 bg-white text-neutral-900 hover:bg-neutral-200 disabled:opacity-40 rounded-full transition-colors cursor-pointer"
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                </div>
              </div>
              {voiceWarning && (
                <p className="mt-2 text-[11px] text-amber-300 px-1">{voiceWarning}</p>
              )}
            </div>

            {/* Sélecteur rapide d'ambiance & palette de couleurs */}
            <div className="mt-3.5 w-full flex flex-col items-center gap-1.5">
              <div className="flex items-center justify-center gap-1.5 flex-wrap">
                {DESIGN_VIBE_PRESETS.map((vibe) => {
                  const active = designPresetId === vibe.id;
                  return (
                    <button
                      key={vibe.id}
                      type="button"
                      onClick={() => setDesignPresetId(vibe.id)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors cursor-pointer ${
                        active
                          ? 'bg-white/10 border-sky-400/70 text-white'
                          : 'bg-[#18181c] border-[#292932] text-neutral-400 hover:text-neutral-200 hover:border-neutral-600'
                      }`}
                    >
                      <span className="inline-flex items-center -space-x-1">
                        {vibe.swatches.map((hex, i) => (
                          <span
                            key={i}
                            className="w-2.5 h-2.5 rounded-full border border-black/40"
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </span>
                      <span>{vibe.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Pilules de démarrage rapide (exact Image 2) */}
            <div className="mt-4 w-full flex items-center justify-center gap-2 flex-wrap">
              {STARTER_PILLS.map((pill) => (
                <button
                  key={pill.label}
                  type="button"
                  onClick={() => {
                    setTemplateHint(pill.template);
                    setPrompt(pill.prompt);
                    textareaRef.current?.focus();
                  }}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-[#1c1c1f] hover:bg-[#27272a] border border-[#2d2d35] text-xs font-medium text-neutral-300 hover:text-white transition-colors cursor-pointer"
                >
                  {renderPillIcon(pill.icon)}
                  <span>{pill.label}</span>
                </button>
              ))}
            </div>

            {/* Bannière tâches en cours en arrière-plan (clic pour reprendre le suivi en direct) */}
            {activeJobs.length > 0 && (
              <div className="mt-5 w-full max-w-2xl space-y-2">
                {activeJobs.map((job) => (
                  <button
                    key={job.jobId}
                    type="button"
                    onClick={() => onOpenProject(job.projectId)}
                    className="w-full flex items-center justify-between gap-3 px-4 py-2.5 rounded-2xl bg-sky-500/10 hover:bg-sky-500/15 border border-sky-500/30 text-left transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-2.5 h-2.5 rounded-full bg-sky-400 animate-pulse shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-sky-200 truncate">
                          Création en cours : {job.projectName || 'Application'}
                        </div>
                        <div className="text-[11px] text-sky-300/80 truncate">
                          {job.statusMessage || 'Traitement en arrière-plan…'}
                        </div>
                      </div>
                    </div>
                    <span className="text-[11px] font-semibold text-sky-300 shrink-0">Reprendre →</span>
                  </button>
                ))}
              </div>
            )}

            {/* Lien discret pour ouvrir un éditeur vierge directement */}
            <div className="mt-6 flex items-center gap-3 text-xs text-neutral-500">
              <button
                type="button"
                onClick={() => onCreateBlankProject('web-react')}
                className="hover:text-neutral-200 underline underline-offset-4 cursor-pointer"
              >
                Ouvrir un espace de code vide
              </button>
              <span>·</span>
              <button
                type="button"
                onClick={() => onCreateBlankProject('python')}
                className="hover:text-neutral-200 underline underline-offset-4 cursor-pointer"
              >
                Nouveau script Python
              </button>
            </div>
          </div>
        ) : (
          /* Vue « Mes applications » / « Historique » */
          <div className="w-full max-w-4xl mx-auto py-4 space-y-4">
            <div className="flex items-center justify-between gap-3 border-b border-neutral-800 pb-3">
              <div>
                <h2 className="text-lg font-semibold text-white">
                  {activeSection === 'history' ? 'Historique récent' : 'Mes applications'}
                </h2>
                <p className="text-xs text-neutral-400">
                  Sauvegardées sur votre compte StudyCloud ({projects.length})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveSection('new')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white text-neutral-900 hover:bg-neutral-200 text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Nouvelle app
              </button>
            </div>

            {isLoadingProjects ? (
              <div className="py-12 text-center text-xs text-neutral-400">
                Chargement de vos applications…
              </div>
            ) : projects.length === 0 ? (
              <div className="rounded-2xl border border-neutral-800 bg-[#18181b] p-10 text-center space-y-3">
                <p className="text-sm font-medium text-neutral-200">Aucune application pour le moment</p>
                <p className="text-xs text-neutral-400">
                  Décrivez votre première idée sur l&apos;accueil pour la créer automatiquement.
                </p>
                <button
                  type="button"
                  onClick={() => setActiveSection('new')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white text-neutral-900 text-xs font-semibold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Créer une application
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {projects.map((p) => (
                  <div
                    key={p.id}
                    onClick={() => onOpenProject(p.id)}
                    className="group rounded-2xl border border-neutral-800 bg-[#18181b] hover:border-neutral-600 p-4 flex flex-col justify-between gap-3 cursor-pointer transition-colors"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <h3 className="text-sm font-semibold text-white truncate">{p.name}</h3>
                          {activeJobs.some((j) => j.projectId === p.id) && (
                            <span className="mt-1 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-sky-500/15 border border-sky-500/30 text-[10px] font-semibold text-sky-300">
                              <span className="w-1.5 h-1.5 rounded-full bg-sky-400 animate-pulse" />
                              En cours en arrière-plan…
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteProject(p.id);
                          }}
                          className="p-1 text-neutral-500 hover:text-rose-400 rounded cursor-pointer"
                          title="Supprimer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <p className="mt-1 text-xs text-neutral-400">
                        {p.filesCount} fichier{p.filesCount > 1 ? 's' : ''} · {p.template}
                      </p>
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-neutral-800/80 text-[11px] text-neutral-500">
                      <span>{new Date(p.updatedAt).toLocaleDateString('fr-FR')}</span>
                      {p.isPublished && p.publishedUrl ? (
                        <a
                          href={p.publishedUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1 text-emerald-400 hover:underline font-medium"
                        >
                          En ligne <ExternalLink className="w-3 h-3" />
                        </a>
                      ) : (
                        <span className="text-neutral-400 group-hover:text-white">Ouvrir →</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
};
