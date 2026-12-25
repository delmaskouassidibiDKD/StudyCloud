import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Send, Copy, Check, X, ThumbsUp, ThumbsDown, Trash2, Square, Lock } from 'lucide-react';
import { DelmasRobot } from './DelmasRobot';
import { MathText } from './MathText';
import { AiModelPowerSelector } from './AiModelPowerSelector';
import { sendDelmasChatMessage, getUserAiCreditsLive } from '../services/api';
import {
  fetchAppAiModels,
  getStarredDefaultModel,
  loadSavedAppAiSelection,
  resolveInitialAppAiSelection,
  saveAppAiSelection,
  type AiPowerLevel,
  type AppAiModelOption,
} from '../services/appAiModelsService';

interface Message {
  id: string;
  sender: 'user' | 'delmas';
  text: string;
  model?: string;
  reaction?: 'like' | 'dislike' | null;
  timestamp: string;
  isStreaming?: boolean;
}

interface DelmasChatProps {
  onClose: () => void;
}

export const DelmasChat: React.FC<DelmasChatProps> = ({ onClose }) => {
  // État 100% en mémoire locale (éphémère : détruit dès que le composant est fermé/démonté)
  const [messages, setMessages] = useState<Message[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [appModels, setAppModels] = useState<AppAiModelOption[]>([]);
  const [selectedModelId, setSelectedModelId] = useState<string>(
    () => loadSavedAppAiSelection('assistant-delmas').modelId || ''
  );
  const [powerLevel, setPowerLevel] = useState<AiPowerLevel>(
    () => loadSavedAppAiSelection('assistant-delmas').powerLevel
  );
  const [purchasedCredits, setPurchasedCredits] = useState<number>(0);
  const [paidAlertModel, setPaidAlertModel] = useState<string | null>(null);

  const activeModel = useMemo(
    () =>
      appModels.find((m) => m.id === selectedModelId || m.model_id === selectedModelId) ||
      appModels.find((m) => m.is_default === 1) ||
      appModels[0] ||
      null,
    [appModels, selectedModelId]
  );

  const activeModelLabel = useMemo(
    () => String(activeModel?.nickname || activeModel?.name || 'Delmas IA').trim() || 'Delmas IA',
    [activeModel]
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      let paid = 0;
      try {
        const uid = localStorage.getItem('unifolder_user_id') || localStorage.getItem('studycloud_user_id') || '';
        if (uid && uid !== 'default-user') {
          const live = await getUserAiCreditsLive(uid);
          if (live?.success && live.credits) {
            paid = Math.max(0, Number(live.credits.purchased_remaining ?? 0));
          }
        }
      } catch {}
      if (!cancelled) setPurchasedCredits(paid);

      const list = await fetchAppAiModels('assistant-delmas', { force: true }).catch(() => []);
      if (cancelled || list.length === 0) return;
      setAppModels(list);
      const initial = resolveInitialAppAiSelection('assistant-delmas', list, paid > 0);
      if (initial.model) {
        setSelectedModelId(initial.model.model_id || initial.model.id);
        setPowerLevel(initial.powerLevel);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Message d'accueil tapé en direct devant l'utilisateur (effet machine à écrire / streaming)
  const [displayedWelcomeTitle, setDisplayedWelcomeTitle] = useState('');
  const [isTypingWelcome, setIsTypingWelcome] = useState(true);
  const welcomeAnimTimeoutRef = useRef<any[]>([]);

  useEffect(() => {
    welcomeAnimTimeoutRef.current.forEach(clearTimeout);
    welcomeAnimTimeoutRef.current = [];

    if (messages.length > 0) return;

    setDisplayedWelcomeTitle('');
    setIsTypingWelcome(true);

    const hour = new Date().getHours();
    const greeting = hour >= 5 && hour < 18 ? 'Bonjour' : 'Bonsoir';
    const fullText = `${greeting} ! Je suis ${activeModelLabel}, votre assistant StudyCloud.`;

    for (let i = 1; i <= fullText.length; i++) {
      const t = setTimeout(() => {
        setDisplayedWelcomeTitle(fullText.slice(0, i));
        if (i === fullText.length) {
          setIsTypingWelcome(false);
        }
      }, i * 22);
      welcomeAnimTimeoutRef.current.push(t);
    }

    return () => {
      welcomeAnimTimeoutRef.current.forEach(clearTimeout);
      welcomeAnimTimeoutRef.current = [];
    };
  }, [messages.length === 0, activeModelLabel]);

  // Gestion ultra-précise du clavier virtuel mobile (0ms de décalage avec le visualViewport)
  const [keyboardOffset, setKeyboardOffset] = useState(0);
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const typingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Détection en temps réel de l'ouverture et de la hauteur exacte du clavier sur smartphone
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleScrollLock = () => {
      if (window.scrollY !== 0) window.scrollTo(0, 0);
      if (document.body.scrollTop !== 0) document.body.scrollTop = 0;
      if (document.documentElement.scrollTop !== 0) document.documentElement.scrollTop = 0;
    };

    const updateKeyboardMetrics = () => {
      if (window.visualViewport) {
        // En mode interactive-widget=overlays-content :
        // window.innerHeight est la hauteur fixe du layout
        // visualViewport.height rétrécit exactement de la hauteur du clavier virtuel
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

    if ('virtualKeyboard' in navigator) {
      try {
        (navigator as any).virtualKeyboard.overlaysContent = true;
        (navigator as any).virtualKeyboard.addEventListener('geometrychange', (e: any) => {
          const h = e.target.boundingRect?.height || 0;
          if (h > 75) {
            setKeyboardOffset(Math.round(h));
            setIsKeyboardOpen(true);
          } else {
            setKeyboardOffset(0);
            setIsKeyboardOpen(false);
          }
        });
      } catch {}
    }

    window.addEventListener('scroll', handleScrollLock, { passive: true });
    window.visualViewport?.addEventListener('resize', updateKeyboardMetrics);
    window.visualViewport?.addEventListener('scroll', updateKeyboardMetrics);

    return () => {
      window.removeEventListener('scroll', handleScrollLock);
      window.visualViewport?.removeEventListener('resize', updateKeyboardMetrics);
      window.visualViewport?.removeEventListener('scroll', updateKeyboardMetrics);
    };
  }, []);

  // Auto-scroll fluide vers le bas dès qu'un message ou caractère arrive
  useEffect(() => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = scrollContainerRef.current.scrollHeight;
    }
  }, [messages, isLoading]);

  // Focus automatique du champ au démarrage
  useEffect(() => {
    textareaRef.current?.focus();
  }, []);

  // Nettoyage complet à la fermeture ou au démontage
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleStopGeneration();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      if (typingTimerRef.current) clearInterval(typingTimerRef.current);
      if (abortControllerRef.current) abortControllerRef.current.abort();
    };
  }, [onClose]);

  // Arrêter immédiatement la génération et l'écriture en cours
  const handleStopGeneration = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    if (typingTimerRef.current) {
      clearInterval(typingTimerRef.current);
      typingTimerRef.current = null;
    }
    setMessages((prev) =>
      prev.map((m) => (m.isStreaming ? { ...m, isStreaming: false } : m))
    );
    setIsLoading(false);
  };

  // Envoi d'un message avec animation d'écriture progressive (typewriter)
  const handleSendMessage = async (textToSend?: string) => {
    const text = (textToSend || inputValue).trim();
    if (!text || isLoading) return;

    if (activeModel?.paid_credits_only && purchasedCredits <= 0) {
      setPaidAlertModel(activeModel.nickname || activeModel.name);
      return;
    }

    // Arrêter toute animation précédente
    if (typingTimerRef.current) {
      clearInterval(typingTimerRef.current);
      typingTimerRef.current = null;
    }

    const userMessage: Message = {
      id: `user-${Date.now()}`,
      sender: 'user',
      text,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const delmasMsgId = `delmas-${Date.now()}`;
    const initialDelmasMessage: Message = {
      id: delmasMsgId,
      sender: 'delmas',
      text: '',
      isStreaming: true,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const newMessages = [...messages, userMessage, initialDelmasMessage];
    setMessages(newMessages);
    setInputValue('');
    setIsLoading(true);

    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      // Historique court pour le contexte
      const historyPayload = messages.slice(-6).map((m) => ({
        role: m.sender === 'user' ? 'user' : 'assistant',
        content: m.text,
      }));

      const res = await sendDelmasChatMessage({
        message: text,
        history: historyPayload,
        selectedModel: activeModel?.model_id,
        assistantName: activeModelLabel,
        powerLevel: activeModel?.supports_power_levels ? powerLevel : 'standard',
        delmasMode:
          activeModel?.source === 'openrouter' || (activeModel?.model_id && !activeModel.model_id.startsWith('@cf/'))
            ? 'powerful'
            : 'standard',
        signal: controller.signal,
      });

      const fullResponseText = res.response || "Je suis à votre écoute !";
      const modelName = activeModelLabel || res.model || 'Delmas IA';

      // Animation dactylographique fluide ("il répond en écrivant")
      let charIdx = 0;
      const chunkSize = 4; // 4 caractères par cycle pour une vitesse de frappe ultra vive
      const tickSpeed = 14; // 14ms par cycle

      typingTimerRef.current = setInterval(() => {
        charIdx += chunkSize;
        if (charIdx >= fullResponseText.length) {
          if (typingTimerRef.current) clearInterval(typingTimerRef.current);
          typingTimerRef.current = null;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === delmasMsgId
                ? { ...m, text: fullResponseText, model: modelName, isStreaming: false }
                : m
            )
          );
          setIsLoading(false);
        } else {
          const partial = fullResponseText.slice(0, charIdx);
          setMessages((prev) =>
            prev.map((m) =>
              m.id === delmasMsgId
                ? { ...m, text: partial, model: modelName }
                : m
            )
          );
        }
      }, tickSpeed);

    } catch (err: any) {
      if (err?.name === 'AbortError' || err?.message?.includes('interrompue') || controller.signal.aborted) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === delmasMsgId
              ? { ...m, text: m.text ? `${m.text} \n\n⏹️ *Réponse arrêtée.*` : "⏹️ *Réponse arrêtée par l'utilisateur.*", isStreaming: false }
              : m
          )
        );
      } else if (err?.code === 'PURCHASED_CREDITS_REQUIRED' || err?.isPurchasedCreditsRequired) {
        setMessages((prev) => prev.filter((m) => m.id !== delmasMsgId));
        setPaidAlertModel(activeModel?.nickname || activeModel?.name || 'Modèle IA');
      } else {
        const cleanErrMsg = (err?.message || 'Connexion impossible').trim();
        const errorPrompt = cleanErrMsg.toLowerCase().includes('réessayer')
          ? `Désolé, une erreur est survenue : ${cleanErrMsg}`
          : `Désolé, une erreur est survenue : ${cleanErrMsg}. Veuillez réessayer.`;
        setMessages((prev) =>
          prev.map((m) =>
            m.id === delmasMsgId
              ? {
                  ...m,
                  text: errorPrompt,
                  isStreaming: false,
                }
              : m
          )
        );
      }
      setIsLoading(false);
    } finally {
      abortControllerRef.current = null;
      setTimeout(() => textareaRef.current?.focus(), 50);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleReaction = (id: string, reaction: 'like' | 'dislike') => {
    setMessages((prev) =>
      prev.map((m) => (m.id === id ? { ...m, reaction: m.reaction === reaction ? null : reaction } : m))
    );
  };

  const handleClearChat = () => {
    handleStopGeneration();
    setMessages([]);
    setInputValue('');
  };

  return (
    <div className="flex flex-col h-full w-full bg-[#16181d] text-zinc-100 select-text overflow-hidden relative font-sans">
      {/* Halo d'ambiance Bleu en arrière-plan */}
      <div className="absolute top-0 left-1/4 w-96 h-48 bg-blue-600/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute top-0 right-1/4 w-96 h-48 bg-indigo-600/10 rounded-full blur-3xl pointer-events-none" />

      {/* EN-TÊTE : Robot Bleu, Titre, Sélecteur IA & Puissance, Bouton Fermer */}
      <div className="flex flex-nowrap items-center justify-between gap-1.5 sm:gap-2 px-2.5 sm:px-5 py-2.5 sm:py-3 border-b border-zinc-800/80 bg-[#1a1d24]/90 backdrop-blur-md shrink-0 z-20">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 shrink-0">
          <div className="relative shrink-0">
            <div className="absolute -inset-1 rounded-full bg-blue-500/30 opacity-60 blur-xs" />
            <DelmasRobot size={30} variant="blue" className="relative" />
          </div>
          <div className="flex flex-col min-w-0">
            <span className="font-black text-xs sm:text-base tracking-wide bg-gradient-to-r from-blue-400 via-sky-300 to-indigo-300 bg-clip-text text-transparent truncate">
              DELMAS IA
            </span>
            <span className="hidden sm:block text-[11px] text-zinc-400 font-medium truncate">
              Assistant StudyCloud
            </span>
          </div>
        </div>

        <div className="flex flex-nowrap items-center justify-end gap-1.5 sm:gap-2 min-w-0 flex-1">
          <AiModelPowerSelector
            models={appModels}
            selectedModelId={activeModel?.id || selectedModelId}
            powerLevel={powerLevel}
            hasPurchasedCredits={purchasedCredits > 0}
            disabled={isLoading}
            direction="down"
            align="right"
            theme="dark"
            compact
            fallbackLabel="Delmas IA"
            onSelectModel={(model, nextPower) => {
              const starredId = getStarredDefaultModel(appModels)?.model_id || null;
              setSelectedModelId(model.model_id || model.id);
              setPowerLevel(nextPower);
              saveAppAiSelection('assistant-delmas', model.model_id || model.id, nextPower, starredId);
              setPaidAlertModel(null);
            }}
            onSelectPowerLevel={(level) => {
              const starredId = getStarredDefaultModel(appModels)?.model_id || null;
              setPowerLevel(level);
              saveAppAiSelection('assistant-delmas', activeModel?.model_id || activeModel?.id || selectedModelId, level, starredId);
            }}
            onRequirePaidCredits={(model) => {
              setPaidAlertModel(model.nickname || model.name);
            }}
          />

          {messages.length > 0 && (
            <button
              onClick={handleClearChat}
              className="h-7 sm:h-8 px-1.5 sm:px-2.5 rounded-lg text-zinc-400 hover:text-red-400 hover:bg-zinc-800/80 text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer shrink-0"
              title="Effacer la discussion actuelle"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Effacer</span>
            </button>
          )}

          <button
            onClick={onClose}
            className="h-7 sm:h-8 px-2 sm:px-3 rounded-lg sm:rounded-xl bg-zinc-800/90 hover:bg-zinc-700 text-zinc-300 hover:text-white border border-zinc-700/60 text-xs font-bold flex items-center gap-1 transition-all active:scale-95 cursor-pointer shadow-sm shrink-0"
            title="Fermer la fenêtre (tout s'efface)"
          >
            <X className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            <span className="hidden sm:inline">Fermer</span>
          </button>
        </div>
      </div>

      {paidAlertModel && (
        <div className="mx-3 mt-2 px-3 py-2 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-200 text-xs flex items-center justify-between gap-2 z-20 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="truncate">
              « {paidAlertModel} » nécessite des crédits IA payants.
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setPaidAlertModel(null);
                onClose();
                window.dispatchEvent(new CustomEvent('studycloud_open_authentic_pricing', { detail: { tab: 'ai' } }));
              }}
              className="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[11px] cursor-pointer"
            >
              Acheter
            </button>
            <button
              type="button"
              onClick={() => setPaidAlertModel(null)}
              className="p-1 text-amber-300 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* ZONE CENTRALE : Messages ou Écran d'Accueil Bleu */}
      <div
        ref={scrollContainerRef}
        className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-5 flex flex-col relative z-10"
        style={{
          paddingBottom: keyboardOffset > 0 ? `${keyboardOffset + 24}px` : undefined,
          transition: 'padding-bottom 0.18s ease-out',
        }}
      >
        {messages.length === 0 ? (
          /* ÉCRAN DE BIENVENUE AVEC ROBOT BLEU (Message tapé en direct devant l'utilisateur) */
          <div className="flex-1 flex flex-col items-center justify-center text-center my-auto py-6 sm:py-10 max-w-xl mx-auto w-full animate-fadeIn select-none">
            {/* Robot Delmas Bleu imposant avec halo lumineux */}
            <div className="relative mb-6 flex items-center justify-center">
              <div 
                className="absolute w-28 h-28 rounded-full pointer-events-none transition-all duration-700"
                style={{
                  background: 'radial-gradient(circle, rgba(37,99,235,0.35) 0%, rgba(59,130,246,0.18) 50%, transparent 75%)',
                  filter: 'blur(16px)',
                }}
              />
              <div className="p-1.5 rounded-full ring-2 ring-blue-500/40 shadow-[0_0_25px_rgba(37,99,235,0.4)]">
                <DelmasRobot size={68} variant="blue" />
              </div>
            </div>

            {/* Titre écrit en temps réel par Delmas devant l'utilisateur */}
            <h1 className="text-xl sm:text-2xl md:text-3xl font-black mb-2 tracking-tight min-h-[64px] flex items-center justify-center text-center px-4">
              <span className="bg-gradient-to-r from-blue-400 via-sky-300 to-indigo-300 bg-clip-text text-transparent leading-snug">
                {displayedWelcomeTitle || `${new Date().getHours() >= 5 && new Date().getHours() < 18 ? 'Bonjour' : 'Bonsoir'} ! Je suis ${activeModelLabel}, votre assistant StudyCloud.`}
              </span>
              {isTypingWelcome && (
                <span className="inline-block w-0.5 sm:w-1 h-5 sm:h-7 bg-blue-400 ml-1.5 animate-pulse align-middle rounded-full shadow-[0_0_8px_rgba(96,165,250,0.8)]" />
              )}
            </h1>
          </div>
        ) : (
          /* LISTE DES MESSAGES DU CHAT DIRECT */
          messages.map((msg) => (
            <div key={msg.id} className="w-full shrink-0 flex flex-col">
              {msg.sender === 'user' ? (
                /* Message de l'utilisateur (aligné à droite) */
                <div className="flex justify-end w-full">
                  <div className="max-w-[85%] sm:max-w-[75%] rounded-2xl rounded-tr-xs bg-[#242730] border border-zinc-700/60 px-4 py-3 text-[13px] sm:text-sm text-zinc-100 shadow-md leading-relaxed whitespace-pre-wrap break-words">
                    <MathText text={msg.text} inline={true} />
                    <div className="text-[10px] text-zinc-500 text-right mt-1.5 font-medium">
                      {msg.timestamp}
                    </div>
                  </div>
                </div>
              ) : (
                /* Réponse de l'IA sélectionnée (alignée à gauche avec robot bleu) */
                <div className="flex flex-col w-full max-w-full">
                  {/* Entête du message */}
                  <div className="flex items-center gap-2 mb-1.5 pl-1">
                    <DelmasRobot size={22} variant="blue" />
                    <span className="text-xs font-bold bg-gradient-to-r from-blue-400 to-sky-300 bg-clip-text text-transparent">
                      {msg.model || activeModelLabel}
                    </span>
                    <span className="text-[10px] text-zinc-500 ml-auto font-medium">
                      {msg.timestamp}
                    </span>
                  </div>

                  {/* Corps du message avec écriture progressive en direct */}
                  <div className="rounded-2xl rounded-tl-xs bg-[#1a1c22] border border-zinc-800/90 px-4 py-3.5 text-[13px] sm:text-sm text-zinc-200 shadow-sm leading-relaxed min-h-[46px] flex flex-col justify-center">
                    {msg.isStreaming && !msg.text ? (
                      <div className="flex items-center gap-2 text-zinc-400 py-1">
                        <span className="flex h-2.5 w-2.5 relative">
                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75" />
                          <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-blue-500" />
                        </span>
                        <span className="text-xs font-medium text-blue-300/90">{activeModelLabel} est en train d'écrire...</span>
                      </div>
                    ) : (
                      <DelmasMessageRenderer text={msg.text} isStreaming={msg.isStreaming} />
                    )}
                  </div>

                  {/* Actions sous le message (affichées une fois que Delmas a terminé d'écrire) */}
                  {!msg.isStreaming && msg.text && (
                    <div className="flex items-center gap-2 mt-1.5 pl-2 text-zinc-400 animate-fadeIn">
                      <button
                        onClick={() => handleCopy(msg.text, msg.id)}
                        className="p-1 rounded-md hover:bg-zinc-800 hover:text-zinc-200 text-xs font-medium flex items-center gap-1 transition-colors cursor-pointer"
                        title="Copier la réponse"
                      >
                        {copiedId === msg.id ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                            <span className="text-[11px] text-emerald-400">Copié</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span className="text-[11px]">Copier</span>
                          </>
                        )}
                      </button>

                      <div className="h-3 w-px bg-zinc-800" />

                      <button
                        onClick={() => handleReaction(msg.id, 'like')}
                        className={`p-1 rounded-md transition-colors cursor-pointer ${
                          msg.reaction === 'like'
                            ? 'text-emerald-400 bg-emerald-500/20'
                            : 'hover:bg-zinc-800 hover:text-zinc-200'
                        }`}
                        title="Bonne réponse"
                      >
                        <ThumbsUp className="w-3.5 h-3.5" />
                      </button>

                      <button
                        onClick={() => handleReaction(msg.id, 'dislike')}
                        className={`p-1 rounded-md transition-colors cursor-pointer ${
                          msg.reaction === 'dislike'
                            ? 'text-rose-400 bg-rose-500/20'
                            : 'hover:bg-zinc-800 hover:text-zinc-200'
                        }`}
                        title="Réponse à améliorer"
                      >
                        <ThumbsDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {/* ZONE DE SAISIE EN BAS AVEC BOUTON D'ENVOI / ARRÊT INTÉGRÉ */}
      <div 
        className={`px-3 sm:px-5 pt-1.5 shrink-0 relative z-30 transition-all duration-150 ${
          isKeyboardOpen ? 'pb-1' : 'pb-3.5 sm:pb-5'
        }`}
        style={{
          transform: keyboardOffset > 0 ? `translateY(-${keyboardOffset}px)` : undefined,
          transition: 'transform 0.18s cubic-bezier(0.2, 0, 0, 1), padding-bottom 0.15s ease-out',
        }}
      >
        <div className="relative mx-auto max-w-full rounded-2xl sm:rounded-3xl p-[1.5px] overflow-hidden bg-zinc-700/60 shadow-xl group">
          {/* Liseré subtil bleu Delmas */}
          <div
            className="absolute -inset-[250%] pointer-events-none animate-rainbow-spin"
            style={{
              background: 'conic-gradient(from 0deg at 50% 50%, transparent 0deg, transparent 160deg, #3b82f6 210deg, #60a5fa 240deg, #93c5fd 270deg, #6366f1 300deg, #818cf8 330deg, transparent 360deg)',
              animation: 'rainbowBorderSpin 5s linear infinite',
            }}
          />
          <div className="relative flex items-end gap-2 bg-[#20232c] rounded-[20px] sm:rounded-[22.5px] p-2 sm:p-2.5 transition-all">
          <textarea
            ref={textareaRef}
            rows={1}
            value={inputValue}
            onChange={(e) => {
              setInputValue(e.target.value);
              e.target.style.height = 'auto';
              e.target.style.height = `${Math.min(e.target.scrollHeight, 140)}px`;
            }}
            onKeyDown={handleKeyDown}
            onFocus={() => {
              setIsKeyboardOpen(true);
              window.scrollTo(0, 0);
              document.body.scrollTop = 0;
              document.documentElement.scrollTop = 0;
              setTimeout(() => {
                window.scrollTo(0, 0);
                document.body.scrollTop = 0;
                document.documentElement.scrollTop = 0;
                if (scrollContainerRef.current) {
                  scrollContainerRef.current.scrollTop = scrollContainerRef.current.scrollHeight;
                }
              }, 80);
            }}
            onBlur={() => {
              window.scrollTo(0, 0);
            }}
            placeholder="Posez votre question à Delmas (ex: cours, formules, méthode)..."
            className="flex-1 bg-transparent resize-none text-[13px] sm:text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none max-h-36 py-1 px-2 leading-relaxed"
          />

          {/* Bouton unique : Envoi quand inactif, Arrêt immédiat (Stop) quand en train de générer/écrire */}
          {isLoading ? (
            <button
              type="button"
              onClick={handleStopGeneration}
              className="p-2.5 rounded-xl bg-zinc-800 hover:bg-red-500/20 text-red-400 hover:text-red-300 border border-red-500/40 transition-all flex items-center justify-center shrink-0 cursor-pointer shadow-sm active:scale-95 group animate-pulse"
              title="Arrêter la réponse"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => handleSendMessage()}
              disabled={!inputValue.trim()}
              className={`p-2.5 rounded-xl transition-all flex items-center justify-center shrink-0 cursor-pointer ${
                inputValue.trim()
                  ? 'bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white shadow-[0_2px_12px_rgba(37,99,235,0.4)] active:scale-95'
                  : 'bg-zinc-800 text-zinc-500 cursor-not-allowed opacity-50'
              }`}
              title="Envoyer le message (Entrée)"
            >
              <Send className="w-4 h-4" />
            </button>
          )}
        </div>

        </div>

        {/* Note de précaution sous le champ */}
        {!isKeyboardOpen && (
          <div className="flex items-center justify-center gap-1.5 mt-2 text-[11px] text-zinc-400 font-medium text-center">
            <span>L'assistant Delmas peut se tromper.</span>
          </div>
        )}
      </div>
    </div>
  );
};

// Helper interne pour afficher proprement le Markdown et le LaTeX avec curseur d'écriture en temps réel
const DelmasMessageRenderer: React.FC<{ text: string; isStreaming?: boolean }> = ({ text, isStreaming }) => {
  const lines = useMemo(() => {
    if (!text) return [];
    return text.split('\n');
  }, [text]);

  return (
    <div className="space-y-2 text-left w-full leading-relaxed font-normal">
      {lines.map((line, idx) => {
        const isLastLine = idx === lines.length - 1;
        const trimmed = line.trim();

        // Titres H3
        if (trimmed.startsWith('### ')) {
          return (
            <h3 key={idx} className="text-sm font-bold text-blue-300 pt-2 pb-0.5 border-b border-zinc-800/80">
              <MathText text={trimmed.slice(4)} inline={true} />
              {isStreaming && isLastLine && (
                <span className="inline-block w-2 h-3.5 ml-1 bg-blue-400 animate-pulse align-middle rounded-xs" />
              )}
            </h3>
          );
        }
        // Titres H2
        if (trimmed.startsWith('## ')) {
          return (
            <h2 key={idx} className="text-base font-bold text-white pt-2.5 pb-1 border-b border-zinc-800">
              <MathText text={trimmed.slice(3)} inline={true} />
              {isStreaming && isLastLine && (
                <span className="inline-block w-2 h-4 ml-1 bg-blue-400 animate-pulse align-middle rounded-xs" />
              )}
            </h2>
          );
        }
        // Titres H1
        if (trimmed.startsWith('# ')) {
          return (
            <h1 key={idx} className="text-lg font-black bg-gradient-to-r from-blue-400 to-sky-300 bg-clip-text text-transparent pt-3 pb-1">
              <MathText text={trimmed.slice(2)} inline={true} />
              {isStreaming && isLastLine && (
                <span className="inline-block w-2 h-4.5 ml-1 bg-blue-400 animate-pulse align-middle rounded-xs" />
              )}
            </h1>
          );
        }
        // Puces de listes (- ou *)
        if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-2">
              <span className="text-blue-400 mt-1.5 text-xs">•</span>
              <div className="flex-1 break-words">
                <MathText text={trimmed.slice(2)} inline={true} />
                {isStreaming && isLastLine && (
                  <span className="inline-block w-2 h-3.5 ml-1 bg-blue-400 animate-pulse align-middle rounded-xs" />
                )}
              </div>
            </div>
          );
        }

        // Ligne normale avec KaTeX
        return (
          <div key={idx} className="whitespace-pre-wrap break-words">
            <MathText text={line} inline={true} />
            {isStreaming && isLastLine && (
              <span className="inline-block w-2 h-3.5 ml-1 bg-blue-400 animate-pulse align-middle rounded-xs" />
            )}
          </div>
        );
      })}
    </div>
  );
};
