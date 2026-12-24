import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  Mic,
  MicOff,
  PhoneOff,
  Volume2,
  VolumeX,
  SlidersHorizontal,
  Play,
  X,
  MessageSquareText,
  AlertCircle,
  Loader2,
  Maximize2,
  Minimize2,
  Globe,
  Download,
} from 'lucide-react';
import {
  StreamingVoiceSpeaker,
  VOICE_LANGUAGE_CATALOG,
  cleanTextForOralSpeech,
  computeNaturalEndOfTurnDelayMs,
  detectSpokenLanguage,
  detectVoiceCreationRequest,
  formatReadableVoiceDocTitle,
  getAvailableSpeechVoices,
  getBcp47ForLanguage,
  getVoiceLanguageMeta,
  isGenuineHumanBargeIn,
  isLikelyAiSpeakerEcho,
  isMobileVoiceDevice,
  isNativeSpeechRecognitionSupported,
  isPureStopCommand,
  isResumeContinuationCommand,
  isStrictBargeInCommand,
  isWhisperHallucinationOrNoise,
  loadLiveVoicePreferences,
  normalizeSpeechCompare,
  normalizeVoiceLanguageCode,
  previewSpeechVoice,
  saveLiveVoicePreferences,
  streamDirectVoiceChat,
  transcribeAudioBlobWithCloudflare,
  unlockMobileVoiceAudio,
  type LiveVoicePreferences,
  type VoiceFallbackFilePayload,
  type VoiceOptionInfo,
} from '../services/liveVoiceEngine';
import {
  getDefaultPiperVoiceId,
  getPiperVoicesForLanguage,
  piperNeuralTts,
  type PiperStatusSnapshot,
} from '../services/piperNeuralTts';
import { createSileroVadSession, type SileroVadSession } from '../services/sileroVadService';
import { documentSpeechService } from '../services/documentSpeechService';



export interface LiveVoiceMessageSnapshot {
  id: string;
  sender: 'user' | 'ai';
  text: string;
  isStreaming?: boolean;
  isError?: boolean;
}

interface LiveVoiceOverlayProps {
  isOpen: boolean;
  onClose: () => void;
  assistantName: string;
  selectedModel?: string;
  powerLevel?: string;
  activeDocumentName?: string | null;
  activeDocumentSummary?: string | null;
  conversationId?: string | null;
  priorityFileId?: string | null;
  voiceFiles?: VoiceFallbackFilePayload[];
  onPrepareVoiceFiles?: () => Promise<VoiceFallbackFilePayload[]>;
  language: string;
  messages: LiveVoiceMessageSnapshot[];
  isAiBusy: boolean;
  aiActivityText?: string;
  onSendVoiceMessage: (transcript: string, detectedLanguage?: string) => void;
  onInterruptAi: () => void;
  onSyncVoiceTurn?: (role: 'user' | 'ai', text: string) => void;
}

type VoicePhase = 'idle' | 'listening' | 'transcribing' | 'thinking' | 'speaking';

interface LocalVoiceTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  imageUrl?: string;
}

const SPEED_PRESETS = [
  { label: '0.85×', value: 0.85 },
  { label: '1.0×', value: 1.02 },
  { label: '1.15×', value: 1.15 },
  { label: '1.3×', value: 1.3 },
];

const PITCH_PRESETS = [
  { label: 'Grave', value: 0.88 },
  { label: 'Normale', value: 1.0 },
  { label: 'Claire', value: 1.12 },
];

const SILENCE_GRACE_PRESETS = [
  { label: 'Rapide (1,2 s)', value: 1200 },
  { label: 'Confort (1,8 s)', value: 1800 },
  { label: 'Patient (2,6 s)', value: 2600 },
];

export const LiveVoiceOverlay: React.FC<LiveVoiceOverlayProps> = ({
  isOpen,
  onClose,
  assistantName,
  selectedModel,
  powerLevel,
  activeDocumentName,
  activeDocumentSummary,
  conversationId,
  priorityFileId,
  voiceFiles,
  onPrepareVoiceFiles,
  language,
  messages,
  isAiBusy,
  aiActivityText,
  onSendVoiceMessage,
  onInterruptAi,
  onSyncVoiceTurn,
}) => {
  const [prefs, setPrefs] = useState<LiveVoicePreferences>(() => loadLiveVoicePreferences());
  const [voices, setVoices] = useState<VoiceOptionInfo[]>([]);
  const [showSettings, setShowSettings] = useState(false);
  const [showTranscriptLog, setShowTranscriptLog] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [userMicMuted, setUserMicMuted] = useState(false);
  const [piperStatus, setPiperStatus] = useState<PiperStatusSnapshot>(() => piperNeuralTts.getStatus());

  const isMobileDevice = useMemo(() => isMobileVoiceDevice(), []);
  const nativeSttSupported = useMemo(() => isNativeSpeechRecognitionSupported(), []);

  const menuLangCode = normalizeVoiceLanguageCode(language || 'fr');
  const isAutoLangMode = prefs.voiceLanguage === 'auto';
  const [detectedVoiceLang, setDetectedVoiceLang] = useState<string>(() =>
    menuLangCode === 'auto' ? 'fr' : menuLangCode
  );

  // En mode Automatique (toutes langues), utiliser Whisper multilingue (99 langues sans verrou).
  // Sinon, utiliser en priorité la reconnaissance vocale native (même technologie fiable que le micro du chat)
  // avec bascule automatique dès que l'utilisateur change de langue ou le demande à la voix.
  const useWhisperVadMode = !nativeSttSupported || isAutoLangMode;

  const activeLang = useMemo(() => {
    if (isAutoLangMode) return detectedVoiceLang || (menuLangCode === 'auto' ? 'fr' : menuLangCode);
    const chosen = normalizeVoiceLanguageCode(prefs.voiceLanguage || '');
    if (prefs.voiceLanguage && chosen && chosen !== 'auto') return chosen;
    return menuLangCode === 'auto' ? 'fr' : menuLangCode;
  }, [isAutoLangMode, detectedVoiceLang, prefs.voiceLanguage, menuLangCode]);

  const piperVoicesForLang = useMemo(() => getPiperVoicesForLanguage(activeLang), [activeLang]);
  const activePiperVoiceId = useMemo(() => {
    if (!prefs.usePiperNeural) return null;
    if (prefs.piperVoiceId && piperVoicesForLang.some((v) => v.id === prefs.piperVoiceId)) {
      return prefs.piperVoiceId;
    }
    return getDefaultPiperVoiceId(activeLang, isMobileDevice);
  }, [prefs.usePiperNeural, prefs.piperVoiceId, piperVoicesForLang, activeLang, isMobileDevice]);

  const piperIsReady = Boolean(activePiperVoiceId && piperNeuralTts.isReadyForVoice(activePiperVoiceId));
  const piperIsDownloading =
    Boolean(prefs.usePiperNeural && activePiperVoiceId) &&
    piperStatus.state === 'downloading' &&
    piperStatus.voiceId === activePiperVoiceId;
  const isVoicePreparing = Boolean(
    isOpen &&
      prefs.usePiperNeural &&
      activePiperVoiceId &&
      !piperIsReady &&
      !(piperStatus.state === 'error' && piperStatus.voiceId === activePiperVoiceId)
  );

  const [phase, setPhase] = useState<VoicePhase>('idle');
  const [lightboxImageUrl, setLightboxImageUrl] = useState<string | null>(null);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [lastUserUtterance, setLastUserUtterance] = useState('');
  const [currentSpokenPhrase, setCurrentSpokenPhrase] = useState('');
  const [latestAiText, setLatestAiText] = useState('');
  const [micLevel, setMicLevel] = useState(0);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [sessionTurns, setSessionTurns] = useState<LocalVoiceTurn[]>([]);
  const [voiceCreationActiveLabel, setVoiceCreationActiveLabel] = useState<string | null>(null);

  // Refs synchronisées pour éviter toute closure obsolète
  const isOpenRef = useRef(isOpen);
  isOpenRef.current = isOpen;
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const phaseRef = useRef<VoicePhase>(phase);
  phaseRef.current = phase;
  const isAutoLangModeRef = useRef(isAutoLangMode);
  isAutoLangModeRef.current = isAutoLangMode;
  const activeLangRef = useRef(activeLang);
  activeLangRef.current = activeLang;
  const userMicMutedRef = useRef(userMicMuted);
  userMicMutedRef.current = userMicMuted;
  const useWhisperVadRef = useRef(useWhisperVadMode);
  useWhisperVadRef.current = useWhisperVadMode;
  const sessionTurnsRef = useRef<LocalVoiceTurn[]>(sessionTurns);
  sessionTurnsRef.current = sessionTurns;
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const activeDocNameRef = useRef(activeDocumentName);
  activeDocNameRef.current = activeDocumentName;
  const activeDocSummaryRef = useRef(activeDocumentSummary);
  activeDocSummaryRef.current = activeDocumentSummary;
  const conversationIdRef = useRef(conversationId);
  conversationIdRef.current = conversationId;
  const priorityFileIdRef = useRef(priorityFileId);
  priorityFileIdRef.current = priorityFileId;
  const voiceFilesRef = useRef<VoiceFallbackFilePayload[]>(voiceFiles || []);
  voiceFilesRef.current = voiceFiles || [];
  const preparedVoiceFilesRef = useRef<VoiceFallbackFilePayload[]>([]);
  const prepareVoiceFilesPromiseRef = useRef<Promise<VoiceFallbackFilePayload[]> | null>(null);
  const onPrepareVoiceFilesRef = useRef(onPrepareVoiceFiles);
  onPrepareVoiceFilesRef.current = onPrepareVoiceFiles;
  const assistantNameRef = useRef(assistantName);
  assistantNameRef.current = assistantName;
  const selectedModelRef = useRef(selectedModel || '');
  selectedModelRef.current = selectedModel || '';
  const powerLevelRef = useRef(powerLevel || 'standard');
  powerLevelRef.current = powerLevel || 'standard';
  const isVoiceDownloadingRef = useRef(isVoicePreparing);
  isVoiceDownloadingRef.current = isVoicePreparing;
  const onSendVoiceMessageRef = useRef(onSendVoiceMessage);
  onSendVoiceMessageRef.current = onSendVoiceMessage;
  const onSyncVoiceTurnRef = useRef(onSyncVoiceTurn);
  onSyncVoiceTurnRef.current = onSyncVoiceTurn;
  const voiceCreationPendingRef = useRef<{ startedAt: number; baselineMsgCount: number; announced: boolean } | null>(null);
  const prevIsAiBusyRef = useRef(isAiBusy);

  const speakerRef = useRef<StreamingVoiceSpeaker | null>(null);
  const chatAbortRef = useRef<AbortController | null>(null);
  const recognitionRef = useRef<any>(null);
  const recognitionLangRef = useRef<string>('');
  const isRecRunningRef = useRef(false);
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bufferedTranscriptRef = useRef('');
  const latestInterimRef = useRef('');
  const isSubmittingTurnRef = useRef(false);
  const lastSubmittedRef = useRef<{ text: string; at: number }>({ text: '', at: 0 });
  const interruptedRemainderRef = useRef<{ text: string; at: number } | null>(null);
  const speechStartedAtRef = useRef(0);
  const aiFinishedSpeakingAtRef = useRef(0);
  const lastBargeInAtRef = useRef(0);
  const bargeInGraceUntilRef = useRef(0);
  const pendingSpokenRef = useRef('');
  const vadSegmentStartedDuringSpeechRef = useRef(false);
  const lastBargeProbeAtRef = useRef(0);
  const aiTurnSyncedRef = useRef(false);
  const aecEnabledRef = useRef<boolean | null>(null);
  const currentSpokenPhraseRef = useRef('');
  const latestAiCleanTextRef = useRef('');
  const recentAiSpokenRef = useRef('');
  const sttFallbackToWhisperRef = useRef(false);

  const appendRecentAiSpeech = useCallback((chunk: string) => {
    const clean = String(chunk || '').trim();
    if (!clean) return;
    const prev = recentAiSpokenRef.current;
    if (prev.endsWith(clean)) return;
    const next = `${prev} ${clean}`.trim();
    recentAiSpokenRef.current = next.length > 900 ? next.slice(-900) : next;
  }, []);

  // Refs audio / Silero VAD / fallback énergie mobile
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRafRef = useRef<number | null>(null);
  const sileroSessionRef = useRef<SileroVadSession | null>(null);
  const sileroLoadingRef = useRef(false);
  const sileroReadyRef = useRef(false);
  const isTranscribingRef = useRef(false);
  const autoEnergyRecRef = useRef<MediaRecorder | null>(null);
  const autoEnergyChunksRef = useRef<Blob[]>([]);
  const autoEnergySpeechStartRef = useRef(0);
  const autoEnergySilenceStartRef = useRef(0);

  // Suivre l'état de chargement de la voix neuronale open source Piper
  useEffect(() => {
    return piperNeuralTts.subscribe(setPiperStatus);
  }, []);

  // Précharger automatiquement la voix neuronale Piper (en arrière-plan, sans jamais bloquer l'appel)
  useEffect(() => {
    if (!isOpen || !prefs.usePiperNeural || !activePiperVoiceId) return;
    void piperNeuralTts.preloadVoice(activePiperVoiceId);
  }, [isOpen, prefs.usePiperNeural, activePiperVoiceId]);

  // Synchroniser immédiatement les fichiers sélectionnés / liés vers le SDK CreationAgent dès l'ouverture
  useEffect(() => {
    if (!isOpen || !onPrepareVoiceFilesRef.current) return;
    let cancelled = false;
    const task = onPrepareVoiceFilesRef.current()
      .then((files) => {
        if (!cancelled && Array.isArray(files) && files.length > 0) {
          preparedVoiceFilesRef.current = files;
        }
        return Array.isArray(files) ? files : [];
      })
      .catch(() => [] as VoiceFallbackFilePayload[])
      .finally(() => {
        if (prepareVoiceFilesPromiseRef.current === task) {
          prepareVoiceFilesPromiseRef.current = null;
        }
      });
    prepareVoiceFilesPromiseRef.current = task;
    return () => {
      cancelled = true;
    };
  }, [isOpen, conversationId, priorityFileId, activeDocumentName]);

  // Charger les voix de l'appareil (utilisées en secours instantané pendant le 1er cache Piper)
  const refreshVoices = useCallback(() => {
    const list = getAvailableSpeechVoices(activeLangRef.current || 'fr', prefsRef.current.showAllLanguages);
    setVoices(list);
    const savedForLang = prefsRef.current.voiceURIsByLang?.[activeLangRef.current];
    if (list.length > 0 && !savedForLang && !prefsRef.current.voiceURI) {
      const next: LiveVoicePreferences = {
        ...prefsRef.current,
        voiceURI: list[0].voiceURI,
        voiceURIsByLang: {
          ...prefsRef.current.voiceURIsByLang,
          [activeLangRef.current]: list[0].voiceURI,
        },
      };
      setPrefs(next);
      saveLiveVoicePreferences(next);
    }
  }, []);

  useEffect(() => {
    refreshVoices();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const handler = () => refreshVoices();
      window.speechSynthesis.addEventListener?.('voiceschanged', handler);
      const t = setTimeout(refreshVoices, 350);
      return () => {
        clearTimeout(t);
        window.speechSynthesis.removeEventListener?.('voiceschanged', handler);
      };
    }
    return undefined;
  }, [refreshVoices, activeLang, prefs.showAllLanguages]);

  const updatePrefs = useCallback((patch: Partial<LiveVoicePreferences>) => {
    setPrefs((prev) => {
      const next: LiveVoicePreferences = {
        ...prev,
        ...patch,
        voiceURIsByLang: {
          ...(prev.voiceURIsByLang || {}),
          ...(patch.voiceURIsByLang || {}),
        },
      };
      prefsRef.current = next;
      saveLiveVoicePreferences(next);
      speakerRef.current?.updateConfig(next, activeLangRef.current || 'fr');
      return next;
    });
  }, []);

  const stopSpeechRecognitionOnly = useCallback((abort = false) => {
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    isRecRunningRef.current = false;
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onresult = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onend = null;
        if (abort && typeof recognitionRef.current.abort === 'function') {
          recognitionRef.current.abort();
        } else {
          recognitionRef.current.stop();
        }
      } catch {}
      recognitionRef.current = null;
    }
  }, []);

  const stopAutoEnergyRecorder = useCallback(() => {
    if (autoEnergyRecRef.current) {
      try {
        autoEnergyRecRef.current.ondataavailable = null;
        autoEnergyRecRef.current.onstop = null;
        if (autoEnergyRecRef.current.state !== 'inactive') {
          autoEnergyRecRef.current.stop();
        }
      } catch {}
      autoEnergyRecRef.current = null;
    }
    autoEnergyChunksRef.current = [];
    autoEnergySpeechStartRef.current = 0;
    autoEnergySilenceStartRef.current = 0;
  }, []);

  const stopSileroVad = useCallback(() => {
    sileroReadyRef.current = false;
    sileroLoadingRef.current = false;
    if (sileroSessionRef.current) {
      const sess = sileroSessionRef.current;
      sileroSessionRef.current = null;
      void sess.destroy();
    }
  }, []);

  const stopAudioPipeline = useCallback(() => {
    stopAutoEnergyRecorder();
    stopSileroVad();
    if (analyserRafRef.current !== null) {
      cancelAnimationFrame(analyserRafRef.current);
      analyserRafRef.current = null;
    }
    if (audioCtxRef.current) {
      try {
        audioCtxRef.current.close();
      } catch {}
      audioCtxRef.current = null;
    }
    if (mediaStreamRef.current) {
      try {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      } catch {}
      mediaStreamRef.current = null;
    }
    setMicLevel(0);
  }, [stopAutoEnergyRecorder, stopSileroVad]);

  const abortActiveChat = useCallback(() => {
    if (chatAbortRef.current) {
      try {
        chatAbortRef.current.abort();
      } catch {}
      chatAbortRef.current = null;
    }
  }, []);

  // Forward ref pour permettre aux callbacks d'appeler ensureListeningActive proprement
  const ensureListeningRef = useRef<(switchPhase?: boolean) => void>(() => {});

  // Parler une courte annonce orale locale (ex: confirmation ou fin de création lancée par la voix)
  const speakShortOralNotice = useCallback(
    (text: string, imageUrl?: string) => {
      const clean = String(text || '').trim();
      if (!clean || !isOpenRef.current) return;
      const langCode = activeLangRef.current || 'fr';
      const oralClean = cleanTextForOralSpeech(clean, langCode);
      setLatestAiText(clean);
      latestAiCleanTextRef.current = oralClean;
      appendRecentAiSpeech(oralClean);
      setSessionTurns((prev) => [
        ...prev,
        { id: `a-notice-${Date.now()}`, role: 'assistant', text: clean, imageUrl },
      ]);
      speakerRef.current?.setActiveLanguage(langCode);
      speakerRef.current?.resetForNewTurn();
      speakerRef.current?.feedStreamingText(clean);
      speakerRef.current?.flushFinal(clean);
    },
    [appendRecentAiSpeech]
  );

  // Déléguer une demande vocale de création au vrai CreationAgent (modèle choisi + outils Mes Créations)
  const launchVoiceCreation = useCallback(
    (userRequest: string, label: string, skipLocalUserTurn = false) => {
      const langCode = activeLangRef.current || 'fr';
      const now = Date.now();
      if (!skipLocalUserTurn) {
        setSessionTurns((prev) => [...prev, { id: `u-crea-${now}`, role: 'user', text: userRequest }]);
      }
      voiceCreationPendingRef.current = {
        startedAt: now,
        baselineMsgCount: messagesRef.current.length,
        announced: false,
      };
      setVoiceCreationActiveLabel(label || 'ta création');

      const confirmText =
        langCode === 'en'
          ? `Got it, I am starting your creation right now in My Creations with your selected model. I will let you know as soon as it is ready.`
          : `D'accord, je lance la création de ${label || 'ton support'} dans Mes Créations avec ton modèle. Je te préviens dès que c'est prêt.`;
      speakShortOralNotice(confirmText);
      onSendVoiceMessageRef.current?.(userRequest, langCode);
    },
    [speakShortOralNotice]
  );

  // Annoncer oralement dès qu'une création lancée par la voix est prête dans Mes Créations
  useEffect(() => {
    if (!isOpen) return;
    const handleCreationReady = (ev: Event) => {
      if (!isOpenRef.current) return;
      const pending = voiceCreationPendingRef.current;
      if (!pending || pending.announced || Date.now() - pending.startedAt > 240_000) return;
      pending.announced = true;
      voiceCreationPendingRef.current = null;
      setVoiceCreationActiveLabel(null);
      const detail = (ev as CustomEvent)?.detail;
      const creation = detail?.creation;
      const title = String(creation?.title || '').trim();
      const imageUrl =
        typeof creation?.content?.imageUrl === 'string' ? creation.content.imageUrl : undefined;
      const langCode = activeLangRef.current || 'fr';
      const readyMsg =
        langCode === 'en'
          ? `It is ready! ${title ? `“${title}”` : 'Your creation'} is now available in My Creations.`
          : `C'est prêt ! ${title ? `« ${title} »` : 'Ta création'} est maintenant disponible dans Mes Créations.`;
      speakShortOralNotice(readyMsg, imageUrl);
    };
    window.addEventListener('ai-creation-ready', handleCreationReady);
    return () => {
      window.removeEventListener('ai-creation-ready', handleCreationReady);
    };
  }, [isOpen, speakShortOralNotice]);

  // Si CreationAgent demande une précision (ex: sujet manquant pour une image) au lieu de créer directement,
  // lire sa question à voix haute pour que l'utilisateur puisse répondre immédiatement en vocal !
  useEffect(() => {
    const wasBusy = prevIsAiBusyRef.current;
    prevIsAiBusyRef.current = isAiBusy;
    if (!isOpen) return;
    const pending = voiceCreationPendingRef.current;
    if (!pending || pending.announced) return;
    if (wasBusy && !isAiBusy && Date.now() - pending.startedAt > 1200) {
      const latestMessages = messagesRef.current;
      const newAiMsgs = latestMessages
        .slice(pending.baselineMsgCount)
        .filter((m) => m.sender === 'ai' && !m.isStreaming && m.text && m.text.trim().length > 4);
      const lastAi = newAiMsgs[newAiMsgs.length - 1];
      voiceCreationPendingRef.current = null;
      setVoiceCreationActiveLabel(null);
      if (lastAi?.text) {
        const cleanReply = cleanTextForOralSpeech(lastAi.text, activeLangRef.current || 'fr');
        if (cleanReply.length >= 6) {
          speakShortOralNotice(cleanReply);
        }
      }
    }
  }, [isOpen, isAiBusy, messages, speakShortOralNotice]);

  // Interruption immédiate (mémorise les phrases non encore lues pour reprise 0 ms sur « continue »)
  const triggerInterrupt = useCallback(
    (
      initialSpokenText?: string,
      options?: { fromHumanSpeech?: boolean; initialIsInterim?: boolean }
    ) => {
      const now = Date.now();
      if (now - lastBargeInAtRef.current < 220) return;
      lastBargeInAtRef.current = now;

      const remaining = speakerRef.current?.getRemainingUnspokenText() || '';
      if (remaining.length >= 6) {
        interruptedRemainderRef.current = { text: remaining, at: now };
      }

      abortActiveChat();
      speakerRef.current?.stop(false);
      onInterruptAi();
      // Quand l'utilisateur vient de couper la voix en parlant (barge-in humain vérifié) ou par tap,
      // ouvrir une courte fenêtre de grâce (1,8 s) pour éviter de jeter ses premiers mots,
      // tout en conservant TOUJOURS le filtre anti-écho strict actif.
      aiFinishedSpeakingAtRef.current = Date.now();
      if (options?.fromHumanSpeech) {
        bargeInGraceUntilRef.current = Date.now() + 1800;
      }
      vadSegmentStartedDuringSpeechRef.current = false;
      // Synchroniser la réponse partielle déjà streamée/énoncée pour que
      // « continue » retombe sur un contexte cohérent (sinon l'historique vocal
      // ne contient que le tour de l'étudiant).
      const partialAi = latestAiCleanTextRef.current.trim();
      if (!aiTurnSyncedRef.current && partialAi.length >= 20) {
        aiTurnSyncedRef.current = true;
        setSessionTurns((prev) => [...prev, { id: `a-partial-${now}`, role: 'assistant', text: partialAi }]);
        onSyncVoiceTurnRef.current?.('ai', partialAi);
      }

      currentSpokenPhraseRef.current = '';
      setCurrentSpokenPhrase('');
      setPhase('listening');
      phaseRef.current = 'listening';

      if (initialSpokenText && initialSpokenText.trim()) {
        const cleanStart = initialSpokenText.trim();
        if (options?.initialIsInterim) {
          bufferedTranscriptRef.current = '';
          latestInterimRef.current = cleanStart;
        } else {
          bufferedTranscriptRef.current = cleanStart;
          latestInterimRef.current = '';
        }
        setInterimTranscript(cleanStart);
      } else {
        // Interruption manuelle ou sans texte : purger le tampon audio accumulé pendant la voix IA
        stopSpeechRecognitionOnly(true);
        bufferedTranscriptRef.current = '';
        latestInterimRef.current = '';
        setInterimTranscript('');
      }

      // Ne pas redémarrer la reconnaissance si elle tourne déjà en continu avec le texte humain en cours
      if (!userMicMutedRef.current && !isRecRunningRef.current) {
        ensureListeningRef.current(false);
      }
    },
    [abortActiveChat, onInterruptAi, stopSpeechRecognitionOnly]
  );

  // Envoyer une phrase parlée directement vers `/api/voice/chat` (réponse streaming immédiate, zéro spinner agent)
  const submitSpokenPrompt = useCallback(
    async (rawTranscript: string, whisperDetectedLang?: string) => {
      if (isVoiceDownloadingRef.current) return;
      const cleaned = String(rawTranscript || '').trim();
      if (cleaned.length < 2) return;
      if (isWhisperHallucinationOrNoise(cleaned)) {
        bufferedTranscriptRef.current = '';
        latestInterimRef.current = '';
        setInterimTranscript('');
        if (phaseRef.current !== 'speaking' && phaseRef.current !== 'thinking') {
          setPhase('listening');
          phaseRef.current = 'listening';
        }
        return;
      }
      if (isPureStopCommand(cleaned)) {
        bufferedTranscriptRef.current = '';
        latestInterimRef.current = '';
        setInterimTranscript('');
        setPhase('listening');
        phaseRef.current = 'listening';
        return;
      }
      if (isSubmittingTurnRef.current) {
        // Ne pas perdre la parole de l'étudiant pendant la génération :
        // le dernier énoncé sera rejoué dès la fin du tour en cours.
        pendingSpokenRef.current = cleaned;
        return;
      }

      // Garde finale anti-auto-réponse : quand l'IA vient de parler (< 7,5 s) ou
      // parle encore, tout transcript proche de sa propre parole (même déformé par
      // la réverbération de la pièce ou limité à 1-2 mots) est un écho haut-parleur — on le rejette.
      // Les commandes « continue » sont exemptées (reprise locale du reste).
      const sinceAiEndForGate = Date.now() - aiFinishedSpeakingAtRef.current;
      if (
        (phaseRef.current === 'speaking' || phaseRef.current === 'thinking' || sinceAiEndForGate < 7500) &&
        !isResumeContinuationCommand(cleaned)
      ) {
        const recentWindow = recentAiSpokenRef.current || latestAiCleanTextRef.current;
        const gateWindow = `${currentSpokenPhraseRef.current} ${recentWindow}`.trim();
        if (gateWindow && isLikelyAiSpeakerEcho(cleaned, gateWindow, true)) {
          bufferedTranscriptRef.current = '';
          latestInterimRef.current = '';
          setInterimTranscript('');
          setPhase('listening');
          phaseRef.current = 'listening';
          return;
        }
      }

      const now = Date.now();
      if (
        normalizeSpeechCompare(cleaned) === normalizeSpeechCompare(lastSubmittedRef.current.text) &&
        now - lastSubmittedRef.current.at < 2400
      ) {
        return;
      }
      lastSubmittedRef.current = { text: cleaned, at: now };
      isSubmittingTurnRef.current = true;

      if (silenceTimerRef.current) {
        clearTimeout(silenceTimerRef.current);
        silenceTimerRef.current = null;
      }
      bufferedTranscriptRef.current = '';
      setInterimTranscript('');
      setLastUserUtterance(cleaned);
      setVoiceError(null);

      // 1. REPRISE INSTANTANÉE (0 ms) si l'utilisateur dit « continue ce que tu étais en train de faire »
      const savedRem = interruptedRemainderRef.current;
      if (
        savedRem &&
        now - savedRem.at < 300_000 &&
        savedRem.text.length >= 6 &&
        isResumeContinuationCommand(cleaned)
      ) {
        interruptedRemainderRef.current = null;
        setPhase('speaking');
        phaseRef.current = 'speaking';
        speechStartedAtRef.current = Date.now();
        speakerRef.current?.speakRemainderNow(savedRem.text);
        setTimeout(() => {
          isSubmittingTurnRef.current = false;
        }, 300);
        return;
      }

      // Amélioration de photo en vocal : la retouche se fait depuis le chat
      // (photo jointe). Les demandes d'image / d'infographie partent vers
      // l'agent de création vocal : il analyse le fichier, demande des
      // précisions s'il n'y a ni fichier ni sujet, puis crée dans
      // Mes Créations via ses outils, comme les autres formats.
      const isEnhanceRequest = /\b(améliore|améliorer|corrige|embellis|retouche)\b[^.]{0,40}\b(photo|image)\b/i.test(cleaned);
      if (isEnhanceRequest) {
        interruptedRemainderRef.current = null;
        setSessionTurns((prev) => [...prev, { id: `u-${now}`, role: 'user' as const, text: cleaned }]);
        onSyncVoiceTurnRef.current?.('user', cleaned);
        const clarifyText = "Pour améliorer une photo, joignez-la dans le chat principal avec le bouton « Améliorer une image » du menu Création.";
        setSessionTurns((prev) => [...prev, { id: `a-img-${now}`, role: 'assistant' as const, text: clarifyText }]);
        onSyncVoiceTurnRef.current?.('ai', clarifyText);
        speakerRef.current?.setActiveLanguage(activeLangRef.current || 'fr');
        speakerRef.current?.resetForNewTurn();
        speakerRef.current?.feedStreamingText(clarifyText);
        speakerRef.current?.flushFinal(clarifyText);
        isSubmittingTurnRef.current = false;
        return;
      }

      interruptedRemainderRef.current = null;

      // 2. DÉLÉGATION DIRECTE AUX CRÉATIONS (QCM, Flashcards, Fiche, Carte Mentale, Infographie, Image, PDF...)
      // Utilise le vrai CreationAgent avec le modèle choisi par l'utilisateur au lieu de réciter à l'oral !
      const creationIntent = detectVoiceCreationRequest(cleaned);
      if (creationIntent.isCreation && onSendVoiceMessageRef.current) {
        launchVoiceCreation(cleaned, creationIntent.label, false);
        isSubmittingTurnRef.current = false;
        return;
      }

      // Ajouter le tour utilisateur localement + synchroniser dans le chat principal StudyCloud
      const userTurn: LocalVoiceTurn = {
        id: `u-${now}`,
        role: 'user',
        text: cleaned,
      };
      setSessionTurns((prev) => [...prev, userTurn]);
      onSyncVoiceTurnRef.current?.('user', cleaned);

      // Détection / bascule automatique de langue (demande vocale « parle en anglais », phrase en langue étrangère ou Whisper auto)
      let langCode = activeLangRef.current || 'fr';
      const spokenLang = detectSpokenLanguage(cleaned, langCode);
      const normWhisperLang =
        whisperDetectedLang && whisperDetectedLang !== 'auto'
          ? normalizeVoiceLanguageCode(whisperDetectedLang)
          : '';
      if (spokenLang.explicitRequest && spokenLang.code && spokenLang.code !== 'auto') {
        langCode = spokenLang.code;
        activeLangRef.current = langCode;
        setDetectedVoiceLang(langCode);
        if (!isAutoLangModeRef.current && prefsRef.current.voiceLanguage !== langCode) {
          updatePrefs({ voiceLanguage: langCode, piperVoiceId: '' });
        }
      } else if (
        isAutoLangModeRef.current &&
        normWhisperLang &&
        normWhisperLang !== 'auto' &&
        normWhisperLang !== langCode
      ) {
        langCode = normWhisperLang;
        activeLangRef.current = langCode;
        setDetectedVoiceLang(langCode);
      } else if (
        spokenLang.confidence === 'high' &&
        spokenLang.code &&
        spokenLang.code !== 'auto' &&
        spokenLang.code !== langCode
      ) {
        langCode = spokenLang.code;
        activeLangRef.current = langCode;
        setDetectedVoiceLang(langCode);
        if (!isAutoLangModeRef.current && prefsRef.current.voiceLanguage !== langCode) {
          updatePrefs({ voiceLanguage: langCode, piperVoiceId: '' });
        }
      }

      // Annuler une éventuelle génération précédente
      abortActiveChat();
      const ac = new AbortController();
      chatAbortRef.current = ac;

      speakerRef.current?.setActiveLanguage(langCode);
      speakerRef.current?.resetForNewTurn();
      setLatestAiText('');
      setCurrentSpokenPhrase('');
      currentSpokenPhraseRef.current = '';
      latestAiCleanTextRef.current = '';
      aiTurnSyncedRef.current = false;

      setPhase('thinking');
      phaseRef.current = 'thinking';

      // Construire un historique concis (chat existant + session vocale en cours)
      const baseHistory = messagesRef.current
        .filter((m) => !m.isError && m.text && m.text.trim().length > 0)
        .slice(-6)
        .map((m) => ({
          role: m.sender === 'ai' ? ('assistant' as const) : ('user' as const),
          content: m.text.slice(0, 500),
        }));
      const liveHistory = sessionTurnsRef.current.slice(-6).map((t) => ({
        role: t.role,
        content: t.text.slice(0, 500),
      }));
      const combinedHistory = [...baseHistory, ...liveHistory].slice(-10);

      try {
        // Si l'extraction d'un fichier fraîchement sélectionné est encore en cours, lui laisser le temps de finir
        const hasAnyPriorityText = [...(voiceFilesRef.current || []), ...(preparedVoiceFilesRef.current || [])].some(
          (f) => f?.isPriority && (f.extractedText?.length || 0) >= 40
        );
        if (!hasAnyPriorityText && prepareVoiceFilesPromiseRef.current) {
          await Promise.race([
            prepareVoiceFilesPromiseRef.current,
            new Promise<void>((resolve) => setTimeout(resolve, 4500)),
          ]);
        }

        // Fusionner les fichiers live (prioritaire + liés) avec les textes fraîchement extraits si pas encore en DO
        const mergedMap = new Map<string, VoiceFallbackFilePayload>();
        for (const f of [...(voiceFilesRef.current || []), ...(preparedVoiceFilesRef.current || [])]) {
          if (!f?.fileId || !f?.fileName) continue;
          const prev = mergedMap.get(f.fileId);
          if (!prev || ((f.extractedText?.length || 0) > (prev.extractedText?.length || 0))) {
            mergedMap.set(f.fileId, {
              ...prev,
              ...f,
              isPriority: Boolean(f.isPriority || prev?.isPriority || (priorityFileIdRef.current && f.fileId === priorityFileIdRef.current)),
            });
          } else if (f.isPriority && !prev.isPriority) {
            mergedMap.set(f.fileId, { ...prev, isPriority: true });
          }
        }
        const fallbackFiles = Array.from(mergedMap.values())
          .sort((a, b) => Number(Boolean(b.isPriority)) - Number(Boolean(a.isPriority)))
          .slice(0, 4);

        const finalReply = await streamDirectVoiceChat({
          message: cleaned,
          language: langCode,
          assistantName: assistantNameRef.current || 'Agent Delmas',
          modelId: selectedModelRef.current || '',
          powerLevel: powerLevelRef.current || 'standard',
          conversationId: conversationIdRef.current || '',
          priorityFileId: priorityFileIdRef.current || '',
          fallbackFiles,
          documentName: activeDocNameRef.current || '',
          documentSummary: activeDocSummaryRef.current || '',
          history: combinedHistory,
          signal: ac.signal,
          onTextUpdate: (partial) => {
            if (!isOpenRef.current || ac.signal.aborted) return;
            const trimmedPartial = partial.trim();
            // Si le modèle émet le jeton [[LAUNCH_CREATION]], ne pas le prononcer à l'oral !
            if (trimmedPartial.startsWith('[') || trimmedPartial.includes('[[LAUNCH_CREATION')) {
              return;
            }
            setLatestAiText(partial);
            const cleanPartial = cleanTextForOralSpeech(partial, langCode);
            latestAiCleanTextRef.current = cleanPartial;
            appendRecentAiSpeech(cleanPartial);
            speakerRef.current?.feedStreamingText(partial);
          },
        });

        if (!isOpenRef.current || ac.signal.aborted) return;

        // Relais intelligent déclenché par l'IA elle-même pour les formulations indirectes de création
        if (finalReply && finalReply.includes('[[LAUNCH_CREATION]]') && onSendVoiceMessageRef.current) {
          launchVoiceCreation(cleaned, 'ta création', true);
          return;
        }

        if (finalReply) {
          setLatestAiText(finalReply);
          const cleanFinal = cleanTextForOralSpeech(finalReply, langCode);
          latestAiCleanTextRef.current = cleanFinal;
          appendRecentAiSpeech(cleanFinal);
          aiTurnSyncedRef.current = true;
          setSessionTurns((prev) => [
            ...prev,
            { id: `a-${Date.now()}`, role: 'assistant', text: finalReply },
          ]);
          onSyncVoiceTurnRef.current?.('ai', finalReply);
          speakerRef.current?.flushFinal(finalReply);
        } else {
          setPhase('listening');
          phaseRef.current = 'listening';
          if (!userMicMutedRef.current) {
            ensureListeningRef.current(false);
          }
        }
      } catch (err: any) {
        if (ac.signal.aborted || !isOpenRef.current) return;
        setVoiceError(err?.message || 'Impossible de recevoir la réponse vocale.');
        setPhase('listening');
        phaseRef.current = 'listening';
        if (!userMicMutedRef.current) {
          ensureListeningRef.current(false);
        }
      } finally {
        if (chatAbortRef.current === ac) {
          chatAbortRef.current = null;
        }
        isSubmittingTurnRef.current = false;
        const pending = pendingSpokenRef.current.trim();
        if (pending && isOpenRef.current) {
          pendingSpokenRef.current = '';
          void submitSpokenPrompt(pending);
        }
      }
    },
    [abortActiveChat, appendRecentAiSpeech, launchVoiceCreation, updatePrefs]
  );

  const submitSpokenPromptRef = useRef(submitSpokenPrompt);
  submitSpokenPromptRef.current = submitSpokenPrompt;

  // Flux micro unique (echoCancellation + Silero VAD v5 + Whisper en secours ou barge-in AEC bureau)
  const startAudioPipeline = useCallback(async () => {
    if (isVoiceDownloadingRef.current) return;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) return;
    // Sur mobile avec SpeechRecognition natif actif, ne pas ouvrir un second flux getUserMedia :
    // Android/iOS coupent ou affaiblissent la capture à distance quand deux flux micro se concurrencent.
    if (isMobileDevice && !useWhisperVadRef.current && !sttFallbackToWhisperRef.current) {
      return;
    }

    const attachSilero = async (stream: MediaStream) => {
      if (!prefsRef.current.useSileroVad || sileroSessionRef.current || sileroLoadingRef.current) return;
      sileroLoadingRef.current = true;
      const graceMs = Math.max(1200, prefsRef.current.silenceGraceMs || 1800);
      const session = await createSileroVadSession({
        stream,
        // Seuils équilibrés : capte bien la voix humaine sans déclencher sur des micro-bruits / éclats haut-parleur
        positiveSpeechThreshold: 0.5,
        negativeSpeechThreshold: 0.28,
        redemptionMs: graceMs,
        minSpeechMs: 280,
        onProbability: (prob) => {
          if (!isOpenRef.current || userMicMutedRef.current) return;
          if (prob > 0.2) setMicLevel((prev) => Math.max(prev, Math.min(1, prob)));
        },
        onSpeechRealStart: () => {
          if (!isOpenRef.current || userMicMutedRef.current) return;
          if (phaseRef.current === 'speaking') {
            vadSegmentStartedDuringSpeechRef.current = true;
          }
          // NE PAS déclencher d'interruption aveugle uniquement sur le niveau VAD :
          // la réverbération de la voix de l'IA dans la pièce déclenche Silero même avec AEC.
          // L'interruption vocale est validée sur le texte transcrit (isGenuineHumanBargeIn).
        },
        onSpeechEnd: async (wavBlob, durationMs) => {
          if (!isOpenRef.current || userMicMutedRef.current || isVoiceDownloadingRef.current) return;
          if (!useWhisperVadRef.current && !sttFallbackToWhisperRef.current) return;
          const overlappedSpeaking = vadSegmentStartedDuringSpeechRef.current;
          vadSegmentStartedDuringSpeechRef.current = false;
          const segmentPhase = phaseRef.current;

          // Pendant que l'IA parle : en mode anti-écho maximal ou sur mobile sans AEC, ignorer ;
          // sinon valider strictement l'interruption humaine sur le texte transcrit.
          if (segmentPhase === 'speaking') {
            if (prefsRef.current.strictAntiEcho) return;
            if (isMobileDevice && !speakerRef.current?.isUsingBrowserAecAudio()) return;
            if (isTranscribingRef.current || durationMs < 420) return;
            if (Date.now() - speechStartedAtRef.current < 550) return;
            if (Date.now() - lastBargeProbeAtRef.current < 1500) return;
            lastBargeProbeAtRef.current = Date.now();
            isTranscribingRef.current = true;
            try {
              const res = await transcribeAudioBlobWithCloudflare(
                wavBlob,
                isAutoLangModeRef.current ? null : activeLangRef.current || 'fr'
              );
              if (!isOpenRef.current || phaseRef.current !== 'speaking') return;
              if (
                res.text &&
                !isWhisperHallucinationOrNoise(res.text) &&
                isGenuineHumanBargeIn(
                  res.text,
                  recentAiSpokenRef.current || latestAiCleanTextRef.current,
                  currentSpokenPhraseRef.current,
                  Boolean(speakerRef.current?.isUsingBrowserAecAudio())
                )
              ) {
                const genuineText = res.text;
                triggerInterrupt();
                if (!isPureStopCommand(genuineText)) {
                  void submitSpokenPromptRef.current(genuineText, res.detectedLanguage || undefined);
                }
              }
            } catch {
              // Segment IA/écho non concluant : l'IA continue, on ne change rien.
            } finally {
              isTranscribingRef.current = false;
            }
            return;
          }

          if (segmentPhase !== 'listening' || isTranscribingRef.current || durationMs < 280) return;
          const echoGuardMs = speakerRef.current?.isUsingBrowserAecAudio() ? 650 : 1200;
          if (Date.now() - aiFinishedSpeakingAtRef.current < echoGuardMs && !overlappedSpeaking) return;

          isTranscribingRef.current = true;
          setPhase('transcribing');
          phaseRef.current = 'transcribing';
          try {
            const res = await transcribeAudioBlobWithCloudflare(
              wavBlob,
              isAutoLangModeRef.current ? null : activeLangRef.current || 'fr'
            );
            if (!isOpenRef.current) return;
            if (res.text && !isWhisperHallucinationOrNoise(res.text)) {
              if (isPureStopCommand(res.text)) {
                setPhase('listening');
                phaseRef.current = 'listening';
              } else {
                const recentWindow = recentAiSpokenRef.current || latestAiCleanTextRef.current;
                const aiWindow = `${currentSpokenPhraseRef.current} ${recentWindow}`.trim();
                const sinceEnd = Date.now() - aiFinishedSpeakingAtRef.current;
                const isEcho =
                  (overlappedSpeaking || sinceEnd < 7500) &&
                  Boolean(aiWindow) &&
                  isLikelyAiSpeakerEcho(res.text, aiWindow, true);
                const failedOverlapGate =
                  overlappedSpeaking &&
                  sinceEnd < 1800 &&
                  !isGenuineHumanBargeIn(
                    res.text,
                    recentWindow,
                    currentSpokenPhraseRef.current,
                    Boolean(speakerRef.current?.isUsingBrowserAecAudio())
                  );
                if (isEcho || failedOverlapGate) {
                  setPhase('listening');
                  phaseRef.current = 'listening';
                } else {
                  void submitSpokenPromptRef.current(res.text, res.detectedLanguage || undefined);
                }
              }
            } else {
              setPhase('listening');
              phaseRef.current = 'listening';
            }
          } catch (err: any) {
            if (isOpenRef.current) {
              setVoiceError(err?.message || "Je n'ai pas bien entendu. Parlez à nouveau.");
              setPhase('listening');
              phaseRef.current = 'listening';
            }
          } finally {
            isTranscribingRef.current = false;
          }
        },
      });
      sileroLoadingRef.current = false;
      if (!isOpenRef.current) {
        await session?.destroy();
        return;
      }
      if (session) {
        sileroSessionRef.current = session;
        sileroReadyRef.current = true;
      }
    };

    if (mediaStreamRef.current) {
      if (audioCtxRef.current?.state === 'suspended') {
        void audioCtxRef.current.resume().catch(() => {});
      }
      void attachSilero(mediaStreamRef.current);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      if (!isOpenRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      mediaStreamRef.current = stream;
      // Vérifier si l'AEC navigateur est réellement actif (sinon, le barge-in
      // instantané sur simple détection VAD couperait l'IA à chaque écho).
      const aecSetting = stream.getAudioTracks()[0]?.getSettings?.().echoCancellation;
      aecEnabledRef.current = typeof aecSetting === 'boolean' ? aecSetting : null;
      void attachSilero(stream);

      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.6;
      source.connect(analyser);

      const timeData = new Uint8Array(analyser.frequencyBinCount);

      const pickMobileMime = (): string => {
        if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
          return '';
        }
        for (const c of ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus']) {
          if (MediaRecorder.isTypeSupported(c)) return c;
        }
        return '';
      };

      const tick = () => {
        if (!isOpenRef.current || !audioCtxRef.current) return;
        analyser.getByteTimeDomainData(timeData);
        let sum = 0;
        for (let i = 0; i < timeData.length; i++) {
          const v = (timeData[i] - 128) / 128;
          sum += v * v;
        }
        const rms = Math.sqrt(sum / timeData.length);
        setMicLevel(userMicMutedRef.current ? 0 : Math.min(1, rms * 4.5));

        const nowPerf = performance.now();

        // Secours universel par énergie micro si Silero WASM ne charge pas sur un appareil ancien
        if (
          !sileroReadyRef.current &&
          !sileroLoadingRef.current &&
          !userMicMutedRef.current &&
          !isVoiceDownloadingRef.current &&
          (useWhisperVadRef.current || sttFallbackToWhisperRef.current) &&
          phaseRef.current === 'listening' &&
          !isTranscribingRef.current &&
          mediaStreamRef.current &&
          typeof MediaRecorder !== 'undefined'
        ) {
          if (Date.now() - aiFinishedSpeakingAtRef.current > 1200) {
            if (!autoEnergyRecRef.current) {
              if (rms > 0.025) {
                if (autoEnergySpeechStartRef.current === 0) {
                  autoEnergySpeechStartRef.current = nowPerf;
                } else if (nowPerf - autoEnergySpeechStartRef.current > 180) {
                  try {
                    const mime = pickMobileMime();
                    const rec = mime
                      ? new MediaRecorder(mediaStreamRef.current, { mimeType: mime })
                      : new MediaRecorder(mediaStreamRef.current);
                    autoEnergyChunksRef.current = [];
                    rec.ondataavailable = (ev) => {
                      if (ev.data && ev.data.size > 0) autoEnergyChunksRef.current.push(ev.data);
                    };
                    rec.onstop = async () => {
                      const chunks = autoEnergyChunksRef.current;
                      autoEnergyChunksRef.current = [];
                      autoEnergyRecRef.current = null;
                      if (!isOpenRef.current || phaseRef.current !== 'listening' || isTranscribingRef.current) return;
                      const blob = new Blob(chunks, { type: rec.mimeType || mime || 'audio/webm' });
                      if (blob.size < 1800) return;
                      isTranscribingRef.current = true;
                      setPhase('transcribing');
                      phaseRef.current = 'transcribing';
                      try {
                        const res = await transcribeAudioBlobWithCloudflare(
                          blob,
                          isAutoLangModeRef.current ? null : activeLangRef.current || 'fr'
                        );
                        if (!isOpenRef.current) return;
                        if (res.text && !isWhisperHallucinationOrNoise(res.text)) {
                          if (isPureStopCommand(res.text)) {
                            setPhase('listening');
                            phaseRef.current = 'listening';
                          } else {
                            const recentWindow = recentAiSpokenRef.current || latestAiCleanTextRef.current;
                            const aiWindow = `${currentSpokenPhraseRef.current} ${recentWindow}`.trim();
                            if (
                              Date.now() - aiFinishedSpeakingAtRef.current < 7500 &&
                              aiWindow &&
                              isLikelyAiSpeakerEcho(res.text, aiWindow, true)
                            ) {
                              setPhase('listening');
                              phaseRef.current = 'listening';
                            } else {
                              void submitSpokenPromptRef.current(res.text, res.detectedLanguage || undefined);
                            }
                          }
                        } else {
                          setPhase('listening');
                          phaseRef.current = 'listening';
                        }
                      } catch {
                        if (isOpenRef.current) {
                          setPhase('listening');
                          phaseRef.current = 'listening';
                        }
                      } finally {
                        isTranscribingRef.current = false;
                      }
                    };
                    autoEnergyRecRef.current = rec;
                    autoEnergySilenceStartRef.current = 0;
                    rec.start(250);
                  } catch {
                    autoEnergySpeechStartRef.current = 0;
                  }
                }
              } else {
                autoEnergySpeechStartRef.current = 0;
              }
            } else {
              const energySilenceMs = Math.max(1100, prefsRef.current.silenceGraceMs || 1800);
              if (rms < 0.014) {
                if (autoEnergySilenceStartRef.current === 0) {
                  autoEnergySilenceStartRef.current = nowPerf;
                } else if (nowPerf - autoEnergySilenceStartRef.current > energySilenceMs) {
                  const recToStop = autoEnergyRecRef.current;
                  autoEnergySpeechStartRef.current = 0;
                  autoEnergySilenceStartRef.current = 0;
                  try {
                    if (recToStop && recToStop.state !== 'inactive') recToStop.stop();
                  } catch {}
                }
              } else {
                autoEnergySilenceStartRef.current = 0;
              }
            }
          }
        } else if (autoEnergyRecRef.current && (phaseRef.current !== 'listening' || userMicMutedRef.current)) {
          stopAutoEnergyRecorder();
        }

        analyserRafRef.current = requestAnimationFrame(tick);
      };
      analyserRafRef.current = requestAnimationFrame(tick);
    } catch {
      setVoiceError("Autorisez l'accès au microphone dans votre navigateur pour parler.");
      setPhase('idle');
      phaseRef.current = 'idle';
    }
  }, [isMobileDevice, stopAutoEnergyRecorder, triggerInterrupt]);

  // Démarrer / maintenir l'écoute verrouillée sur la langue choisie (même moteur natif fiable que le micro du chat)
  const ensureListeningActive = useCallback(
    (forceSwitchPhase = true) => {
      if (!isOpenRef.current || userMicMutedRef.current || isVoiceDownloadingRef.current) return;
      setVoiceError(null);

      // Si la protection anti-écho maximale est active OU sur mobile sans AEC pendant que l'IA parle,
      // on met le micro en pause (.abort()) jusqu'à la fin de sa phrase (zéro risque d'auto-réponse).
      const mustPauseDuringAiSpeech =
        prefsRef.current.strictAntiEcho ||
        (isMobileDevice && !speakerRef.current?.isUsingBrowserAecAudio());
      if (mustPauseDuringAiSpeech && phaseRef.current === 'speaking' && !forceSwitchPhase) {
        stopSpeechRecognitionOnly(true);
        return;
      }

      if (!isMobileDevice || useWhisperVadRef.current || sttFallbackToWhisperRef.current) {
        void startAudioPipeline();
      }

      if (forceSwitchPhase) {
        aiFinishedSpeakingAtRef.current = Date.now();
        speakerRef.current?.stop(false);
        setPhase('listening');
        phaseRef.current = 'listening';
      }

      if (useWhisperVadRef.current || sttFallbackToWhisperRef.current) {
        stopSpeechRecognitionOnly();
        return;
      }

      const desiredBcp47 = getBcp47ForLanguage(activeLangRef.current || 'fr');
      if (isRecRunningRef.current && recognitionRef.current && recognitionLangRef.current === desiredBcp47) {
        return;
      }

      stopSpeechRecognitionOnly();
      bufferedTranscriptRef.current = '';
      latestInterimRef.current = '';

      const w = window as any;
      const SpeechRec = w.SpeechRecognition || w.webkitSpeechRecognition;
      if (!SpeechRec) return;

      const scheduleSubmission = (combinedText: string, isFinalChunk: boolean) => {
        if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
        if (!combinedText || isWhisperHallucinationOrNoise(combinedText)) return;
        const waitMs = computeNaturalEndOfTurnDelayMs(
          combinedText,
          prefsRef.current.silenceGraceMs || 1800,
          isFinalChunk
        );
        silenceTimerRef.current = setTimeout(() => {
          const toSend = `${bufferedTranscriptRef.current} ${latestInterimRef.current}`.trim();
          bufferedTranscriptRef.current = '';
          latestInterimRef.current = '';
          if (!toSend || phaseRef.current !== 'listening') return;
          if (isPureStopCommand(toSend) || isWhisperHallucinationOrNoise(toSend)) {
            setInterimTranscript('');
            return;
          }
          // Ultime contrôle anti-écho avant soumission
          if (Date.now() - aiFinishedSpeakingAtRef.current < 7500 && !isResumeContinuationCommand(toSend)) {
            const aiWindow = `${currentSpokenPhraseRef.current} ${recentAiSpokenRef.current || latestAiCleanTextRef.current}`.trim();
            if (aiWindow && isLikelyAiSpeakerEcho(toSend, aiWindow, true)) {
              setInterimTranscript('');
              return;
            }
          }
          void submitSpokenPromptRef.current(toSend);
        }, waitMs);
      };

      try {
        const rec = new SpeechRec();
        rec.lang = desiredBcp47;
        recognitionLangRef.current = desiredBcp47;
        rec.continuous = true;
        rec.interimResults = true;
        rec.maxAlternatives = 1;

        rec.onstart = () => {
          if (!isOpenRef.current) return;
          isRecRunningRef.current = true;
          setVoiceError(null);
        };

        rec.onresult = (event: any) => {
          if (!isOpenRef.current || userMicMutedRef.current || useWhisperVadRef.current || isVoiceDownloadingRef.current) return;

          // Pendant la réflexion du serveur : vider tout résidu pour éviter qu'un bruit ne parte après coup
          if (phaseRef.current === 'thinking') {
            bufferedTranscriptRef.current = '';
            latestInterimRef.current = '';
            return;
          }

          let finalChunk = '';
          let interimChunk = '';
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const res = event.results[i];
            const text = String(res?.[0]?.transcript || '');
            if (res.isFinal) finalChunk += text + ' ';
            else interimChunk += text;
          }

          const freshlyHeard = `${finalChunk} ${interimChunk}`.trim();
          if (!freshlyHeard || isWhisperHallucinationOrNoise(freshlyHeard)) return;

          // Pendant que l'IA parle : couper sa voix UNIQUEMENT sur une vraie interruption humaine vérifiée
          // (jamais sur 2 lettres, un écho haut-parleur ou une voix OS mobile sans AEC).
          if (phaseRef.current === 'speaking') {
            if (prefsRef.current.strictAntiEcho) return;
            const usingAec = Boolean(speakerRef.current?.isUsingBrowserAecAudio());
            if (isMobileDevice && !usingAec) return;
            if (Date.now() - speechStartedAtRef.current < 550) return;

            const cleanFinal = finalChunk.trim();
            const cleanInterim = interimChunk.trim();
            const compactLen = freshlyHeard.replace(/[^\p{L}\p{N}]/gu, '').length;
            const isExplicitStopCmd = isStrictBargeInCommand(freshlyHeard);
            // Ignorer les courts interims instables pendant que l'IA parle (évite les faux déclenchements sur 2 syllabes)
            if (!isExplicitStopCmd && !cleanFinal && compactLen < 10) {
              return;
            }
            if (
              !isGenuineHumanBargeIn(
                freshlyHeard,
                recentAiSpokenRef.current || latestAiCleanTextRef.current,
                currentSpokenPhraseRef.current,
                usingAec
              )
            ) {
              return;
            }
            if (isPureStopCommand(freshlyHeard)) {
              triggerInterrupt('', { fromHumanSpeech: true });
              return;
            }
            triggerInterrupt(cleanFinal || cleanInterim, {
              fromHumanSpeech: true,
              initialIsInterim: !cleanFinal,
            });
            if (cleanFinal && cleanInterim) {
              latestInterimRef.current = cleanInterim;
              setInterimTranscript(`${cleanFinal} ${cleanInterim}`.trim());
            }
            scheduleSubmission(freshlyHeard, Boolean(cleanFinal));
            return;
          }

          if (phaseRef.current !== 'listening') return;

          // Garde anti-réverbération après fin de parole IA :
          // bloque les derniers mots/échos de la voix de l'IA qui arrivent avec latence du haut-parleur.
          const usingAec = Boolean(speakerRef.current?.isUsingBrowserAecAudio());
          const sinceAiEnd = Date.now() - aiFinishedSpeakingAtRef.current;
          const inHumanBargeIn = Date.now() < bargeInGraceUntilRef.current;
          const postGuard = usingAec ? 650 : 1200;
          if (!inHumanBargeIn && sinceAiEnd < postGuard) return;
          const echoCheckWindowMs = usingAec ? 6500 : 8000;
          if (sinceAiEnd < echoCheckWindowMs && !isResumeContinuationCommand(freshlyHeard)) {
            const aiWindow = `${currentSpokenPhraseRef.current} ${recentAiSpokenRef.current || latestAiCleanTextRef.current}`.trim();
            if (aiWindow && isLikelyAiSpeakerEcho(freshlyHeard, aiWindow, true)) return;
          }

          const cleanFinal = finalChunk.trim();
          if (cleanFinal) {
            const prevNorm = normalizeSpeechCompare(bufferedTranscriptRef.current);
            const nextNorm = normalizeSpeechCompare(cleanFinal);
            if (!prevNorm) {
              bufferedTranscriptRef.current = cleanFinal;
            } else if (nextNorm.startsWith(prevNorm)) {
              bufferedTranscriptRef.current = cleanFinal;
            } else if (!prevNorm.endsWith(nextNorm)) {
              bufferedTranscriptRef.current = `${bufferedTranscriptRef.current} ${cleanFinal}`.trim();
            }
          }
          latestInterimRef.current = interimChunk.trim();
          const combined = `${bufferedTranscriptRef.current} ${latestInterimRef.current}`.trim();
          if (!combined || isWhisperHallucinationOrNoise(combined)) return;
          setInterimTranscript(combined);

          scheduleSubmission(combined, Boolean(cleanFinal));
        };

        rec.onerror = (ev: any) => {
          const code = String(ev?.error || '');
          if (code === 'aborted' || code === 'no-speech') return;
          if (code === 'not-allowed' || code === 'service-not-allowed') {
            setVoiceError("Accès au microphone refusé. Autorisez le micro dans votre navigateur.");
            stopSpeechRecognitionOnly();
            stopAudioPipeline();
            setPhase('idle');
            phaseRef.current = 'idle';
            return;
          }
          isRecRunningRef.current = false;
          if (code === 'audio-capture' || code === 'network' || code === 'language-not-supported') {
            sttFallbackToWhisperRef.current = true;
            stopSpeechRecognitionOnly();
            void startAudioPipeline();
          }
        };

        rec.onend = () => {
          isRecRunningRef.current = false;
          if (!isOpenRef.current || userMicMutedRef.current || useWhisperVadRef.current || sttFallbackToWhisperRef.current) return;

          // NE PAS soumettre immédiatement la phrase sur rec.onend !
          // Sur mobile/Chrome, la reconnaissance se coupe après 1 à 2 s de respiration :
          // on conserve le texte en cours et on laisse le délai naturel (silenceTimerRef) décider.
          if (latestInterimRef.current && phaseRef.current === 'listening') {
            const prevNorm = normalizeSpeechCompare(bufferedTranscriptRef.current);
            const intNorm = normalizeSpeechCompare(latestInterimRef.current);
            if (!prevNorm || !prevNorm.endsWith(intNorm)) {
              bufferedTranscriptRef.current = `${bufferedTranscriptRef.current} ${latestInterimRef.current}`.trim();
            }
            latestInterimRef.current = '';
          }

          const buffered = bufferedTranscriptRef.current.trim();
          if (
            buffered &&
            !isWhisperHallucinationOrNoise(buffered) &&
            phaseRef.current === 'listening' &&
            !silenceTimerRef.current &&
            !isSubmittingTurnRef.current
          ) {
            scheduleSubmission(buffered, true);
          }

          const pauseRecWhileSpeaking =
            prefsRef.current.strictAntiEcho ||
            (isMobileDevice && !speakerRef.current?.isUsingBrowserAecAudio());
          const shouldRestart =
            phaseRef.current === 'listening' ||
            (phaseRef.current === 'speaking' && !pauseRecWhileSpeaking);

          if (shouldRestart) {
            setTimeout(() => {
              if (
                !isOpenRef.current ||
                userMicMutedRef.current ||
                isRecRunningRef.current ||
                sttFallbackToWhisperRef.current
              ) {
                return;
              }
              const mustPauseNow =
                prefsRef.current.strictAntiEcho ||
                (isMobileDevice && !speakerRef.current?.isUsingBrowserAecAudio());
              if (phaseRef.current === 'speaking' && mustPauseNow) return;
              const nextBcp = getBcp47ForLanguage(activeLangRef.current || 'fr');
              if (nextBcp !== recognitionLangRef.current) {
                ensureListeningRef.current(phaseRef.current === 'listening');
                return;
              }
              try {
                rec.start();
                isRecRunningRef.current = true;
              } catch {}
            }, 120);
          }
        };

        recognitionRef.current = rec;
        rec.start();
      } catch {
        sttFallbackToWhisperRef.current = true;
        void startAudioPipeline();
      }
    },
    [isMobileDevice, startAudioPipeline, stopAudioPipeline, stopSpeechRecognitionOnly, triggerInterrupt]
  );

  ensureListeningRef.current = ensureListeningActive;

  // Initialisation à l'ouverture & nettoyage total à la fermeture
  useEffect(() => {
    if (!isOpen) {
      abortActiveChat();
      stopSpeechRecognitionOnly();
      stopAudioPipeline();
      speakerRef.current?.stop(false);
      speakerRef.current = null;
      interruptedRemainderRef.current = null;
      isSubmittingTurnRef.current = false;
      sttFallbackToWhisperRef.current = false;
      recentAiSpokenRef.current = '';
      latestInterimRef.current = '';
      bargeInGraceUntilRef.current = 0;
      voiceCreationPendingRef.current = null;
      setVoiceCreationActiveLabel(null);
      setPhase('idle');
      phaseRef.current = 'idle';
      setInterimTranscript('');
      setLastUserUtterance('');
      setCurrentSpokenPhrase('');
      setLatestAiText('');
      setVoiceError(null);
      setUserMicMuted(false);
      setSessionTurns([]);
      setShowSettings(false);
      setShowTranscriptLog(false);
      return;
    }

    try {
      documentSpeechService.pause();
    } catch {}
    unlockMobileVoiceAudio();

    const speaker = new StreamingVoiceSpeaker({
      prefs: prefsRef.current,
      language: activeLangRef.current || 'fr',
      browserOnly: true,
      onSpeakingChange: (speaking, phrase) => {
        if (!isOpenRef.current) return;
        if (speaking) {
          if (phrase && phrase !== currentSpokenPhraseRef.current) {
            speechStartedAtRef.current = Date.now();
          } else if (phaseRef.current !== 'speaking') {
            speechStartedAtRef.current = Date.now();
          }
          setPhase('speaking');
          phaseRef.current = 'speaking';
          if (phrase) {
            currentSpokenPhraseRef.current = phrase;
            appendRecentAiSpeech(phrase);
            setCurrentSpokenPhrase(phrase);
          }
          // Vider tout tampon résiduel dès que l'IA commence à parler
          bufferedTranscriptRef.current = '';
          latestInterimRef.current = '';
          setInterimTranscript('');
          // Si la protection anti-écho maximale est active OU sur mobile sans AEC matériel (voix OS),
          // on coupe immédiatement le micro (.abort()) pendant que l'IA parle -> zéro risque d'auto-écoute.
          const mustPauseMic =
            prefsRef.current.strictAntiEcho ||
            (isMobileDevice && !speakerRef.current?.isUsingBrowserAecAudio());
          if (mustPauseMic) {
            stopSpeechRecognitionOnly(true);
          } else if (!userMicMutedRef.current && !useWhisperVadRef.current && !sttFallbackToWhisperRef.current) {
            ensureListeningRef.current(false);
          }
        } else {
          currentSpokenPhraseRef.current = '';
          setCurrentSpokenPhrase('');
        }
      },
      onAllFinished: () => {
        if (!isOpenRef.current) return;
        const usedAec = Boolean(speakerRef.current?.isUsingBrowserAecAudio());
        aiFinishedSpeakingAtRef.current = Date.now();
        currentSpokenPhraseRef.current = '';
        setCurrentSpokenPhrase('');
        bufferedTranscriptRef.current = '';
        latestInterimRef.current = '';
        setInterimTranscript('');
        setPhase('listening');
        phaseRef.current = 'listening';
        // Purger immédiatement (.abort()) le tampon de reconnaissance accumulé pendant la lecture IA
        // avant de réouvrir l'écoute, afin que la fin de la voix de l'IA ne soit JAMAIS finalisée comme parole humaine.
        if (!useWhisperVadRef.current && !sttFallbackToWhisperRef.current) {
          stopSpeechRecognitionOnly(true);
        }
        if (!userMicMutedRef.current) {
          const reopenDelayMs = prefsRef.current.strictAntiEcho
            ? usedAec
              ? 650
              : 1250
            : usedAec
            ? 550
            : 1150;
          setTimeout(() => {
            if (isOpenRef.current && phaseRef.current === 'listening' && !userMicMutedRef.current) {
              ensureListeningRef.current(false);
            }
          }, reopenDelayMs);
        }
      },
    });
    speakerRef.current = speaker;

    // Démarrer l'écoute immédiatement uniquement si la voix est déjà prête (sinon attente fin de téléchargement)
    if (!isVoiceDownloadingRef.current) {
      ensureListeningActive(true);
    } else {
      stopSpeechRecognitionOnly(true);
      stopAudioPipeline();
      bufferedTranscriptRef.current = '';
      latestInterimRef.current = '';
      setInterimTranscript('');
      setPhase('idle');
      phaseRef.current = 'idle';
    }

    return () => {
      abortActiveChat();
      stopSpeechRecognitionOnly();
      stopAudioPipeline();
      speaker.stop(false);
      speakerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // Bloquer totalement l'enregistrement pendant le téléchargement de la voix et lancer le micro automatiquement dès que c'est prêt
  useEffect(() => {
    if (!isOpen) return;
    if (isVoicePreparing) {
      stopSpeechRecognitionOnly(true);
      stopAudioPipeline();
      bufferedTranscriptRef.current = '';
      latestInterimRef.current = '';
      setInterimTranscript('');
      setPhase('idle');
      phaseRef.current = 'idle';
      return;
    }
    if (!userMicMutedRef.current && phaseRef.current === 'idle') {
      ensureListeningActive(true);
    }
  }, [isOpen, isVoicePreparing, ensureListeningActive, stopSpeechRecognitionOnly, stopAudioPipeline]);

  // Mettre à jour le speaker et le micro si l'utilisateur change de langue ou bascule en mode Auto
  useEffect(() => {
    if (!isOpen) return;
    speakerRef.current?.setActiveLanguage(activeLang);
    if (!isVoiceDownloadingRef.current && phaseRef.current === 'listening' && !userMicMutedRef.current) {
      ensureListeningActive(false);
    }
  }, [isOpen, activeLang, useWhisperVadMode, ensureListeningActive]);

  const handleToggleUserMic = useCallback(() => {
    unlockMobileVoiceAudio();
    const nextMuted = !userMicMuted;
    setUserMicMuted(nextMuted);
    userMicMutedRef.current = nextMuted;
    if (nextMuted) {
      stopSpeechRecognitionOnly();
      stopAutoEnergyRecorder();
      setMicLevel(0);
    } else if (phaseRef.current === 'listening' || phaseRef.current === 'idle') {
      ensureListeningActive(true);
    }
  }, [userMicMuted, stopSpeechRecognitionOnly, stopAutoEnergyRecorder, ensureListeningActive]);

  const handlePreviewVoice = useCallback(async () => {
    unlockMobileVoiceAudio();
    const meta = getVoiceLanguageMeta(activeLang);
    if (prefs.usePiperNeural && activePiperVoiceId && piperNeuralTts.isReadyForVoice(activePiperVoiceId)) {
      const blob = await piperNeuralTts.synthesizeIfReady(meta.samplePhrase, activePiperVoiceId);
      if (blob) {
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audio.playbackRate = Math.max(0.8, Math.min(1.35, prefs.rate || 1));
        audio.onended = () => URL.revokeObjectURL(url);
        void audio.play().catch(() => URL.revokeObjectURL(url));
        return;
      }
    }
    previewSpeechVoice(prefs.voiceURI, prefs.rate, prefs.pitch, activeLang, prefs.voiceURIsByLang);
  }, [activeLang, activePiperVoiceId, prefs]);

  const handleHangup = useCallback(() => {
    abortActiveChat();
    stopSpeechRecognitionOnly();
    stopAudioPipeline();
    speakerRef.current?.stop(false);
    onClose();
  }, [abortActiveChat, stopSpeechRecognitionOnly, stopAudioPipeline, onClose]);

  if (!isOpen) return null;

  const activeLangMeta = getVoiceLanguageMeta(activeLang);

  // Visuel volontairement stable : aucun changement de taille/couleur/icône
  // selon les tours de parole (évite l'effet « à vous / à moi » clignotant,
  // qui donne une impression de lenteur et fatigue l'œil).





  const orbColors = 'from-sky-500 via-cyan-500 to-blue-600 shadow-[0_0_80px_rgba(56,189,248,0.45)]';

  return (
    <div
      className={`${
        isFullscreen
          ? 'fixed inset-0 z-[1300] h-[100dvh]'
          : 'absolute inset-0 z-[80] max-sm:fixed max-sm:inset-0 max-sm:z-[1300] max-sm:h-[100dvh]'
      } flex flex-col bg-[#0B1120] text-slate-100 select-none overflow-hidden`}
      role="dialog"
      aria-modal="true"
      aria-label="Discussion vocale en direct"
    >
      {/* Halo ambiant */}
      <div
        className="pointer-events-none absolute inset-0 opacity-35"
        style={{
          background: 'radial-gradient(circle at 50% 42%, rgba(56,189,248,0.28), transparent 62%)',
        }}
      />

      {/* En-tête épuré */}
      <header className="relative z-50 flex items-center justify-between gap-2 px-4 sm:px-6 py-3.5 border-b border-white/10 bg-slate-950/50 backdrop-blur-md">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-bold text-white truncate">{assistantName}</span>
            </div>
            {activeDocumentName && (
              <p className="text-[11px] text-slate-400 truncate max-w-[220px] sm:max-w-[360px]">
                {formatReadableVoiceDocTitle(activeDocumentName) || activeDocumentName}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setShowTranscriptLog((v) => !v);
              setShowSettings(false);
            }}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
              showTranscriptLog
                ? 'bg-indigo-500/25 text-indigo-200 border border-indigo-400/40'
                : 'bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10'
            }`}
          >
            <MessageSquareText className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Texte</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setShowSettings((v) => !v);
              setShowTranscriptLog(false);
            }}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
              showSettings
                ? 'bg-indigo-500/25 text-indigo-200 border border-indigo-400/40'
                : 'bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Voix</span>
          </button>

          <button
            type="button"
            onClick={() => setIsFullscreen((v) => !v)}
            className="hidden sm:inline-flex p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 transition-colors cursor-pointer"
            title={isFullscreen ? 'Réduire' : 'Plein écran'}
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={handleHangup}
            className="p-1.5 rounded-lg bg-white/5 hover:bg-rose-500/25 text-slate-300 hover:text-rose-200 border border-white/10 transition-colors cursor-pointer"
            title="Fermer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Écran centré de téléchargement de la voix : bloque toute capture vocale jusqu'à 100 % */}
      {isVoicePreparing && (
        <div
          className="absolute inset-0 z-40 flex items-center justify-center p-6 bg-[#0B1120]/92 backdrop-blur-md"
          role="status"
          aria-live="polite"
        >
          <div className="w-full max-w-sm rounded-2xl border border-indigo-400/25 bg-slate-900/95 shadow-2xl px-6 py-7 flex flex-col items-center text-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-indigo-500/15 border border-indigo-400/30 flex items-center justify-center text-indigo-300">
              {piperIsDownloading ? (
                <Download className="w-6 h-6 animate-pulse" />
              ) : (
                <Loader2 className="w-6 h-6 animate-spin" />
              )}
            </div>
            <div className="space-y-1.5">
              <h3 className="text-base font-bold text-white">
                Téléchargement de la voix en cours…
              </h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                Veuillez patienter quelques secondes avant de parler. Le micro s&apos;activera automatiquement dès que la voix sera prête.
              </p>
            </div>
            <div className="w-full space-y-1.5">
              <div className="w-full h-2.5 rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-indigo-400 via-cyan-400 to-sky-400 transition-all duration-200"
                  style={{ width: `${Math.max(5, Math.min(100, piperStatus.progress || 5))}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] font-medium text-indigo-200">
                <span>Chargement vocal</span>
                <span>{Math.max(0, Math.min(100, piperStatus.progress || 0))} %</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Corps central */}
      <div className="relative z-10 flex-1 flex flex-col items-center justify-center px-5 py-6 overflow-y-auto">
        <div className="relative flex items-center justify-center mb-7">

          <button
            type="button"
            onClick={() => {
              unlockMobileVoiceAudio();
              if (phase === 'speaking' || phase === 'thinking') {
                triggerInterrupt('', { fromHumanSpeech: true });
              } else if (phase === 'idle') {
                setUserMicMuted(false);
                userMicMutedRef.current = false;
                ensureListeningActive(true);
              } else {
                handleToggleUserMic();
              }
            }}
            className={`relative w-32 h-32 sm:w-36 sm:h-36 rounded-full bg-gradient-to-br ${orbColors} flex items-center justify-center cursor-pointer focus:outline-none focus:ring-4 focus:ring-cyan-400/40`}
            aria-label={assistantName}
          >
            <span className="absolute inset-3 rounded-full border border-cyan-200/40" />
            <span className="absolute inset-6 rounded-full border border-dashed border-cyan-300/60" />
            <span className="absolute inset-10 rounded-full border border-cyan-400/70" />
            <span className="relative w-9 h-9 rounded-full bg-cyan-200 shadow-[0_0_28px_rgba(165,243,252,0.95)]" />
          </button>
        </div>

        <h2 className="text-lg sm:text-xl font-bold text-white tracking-tight text-center">
          {assistantName}
        </h2>
        <p className="mt-1 text-xs sm:text-sm text-slate-400 text-center max-w-md">
          {isAutoLangMode
            ? prefs.strictAntiEcho
              ? 'Parlez dans la langue de votre choix · touchez le cercle pour interrompre'
              : 'Parlez dans la langue de votre choix · vous pouvez interrompre à tout moment'
            : prefs.strictAntiEcho
            ? `Parlez librement en ${activeLangMeta.nativeName} · touchez le cercle pour interrompre`
            : `Parlez librement en ${activeLangMeta.nativeName} · vous pouvez interrompre à tout moment`}
        </p>

        {voiceCreationActiveLabel && (
          <div className="mt-4 max-w-md w-full rounded-xl border border-indigo-400/35 bg-indigo-950/55 px-3.5 py-2.5 flex items-center gap-2.5 text-xs text-indigo-100">
            <Loader2 className="w-4 h-4 shrink-0 text-cyan-300 animate-spin" />
            <p className="flex-1 truncate">
              {aiActivityText || `Création en cours (${voiceCreationActiveLabel}) dans Mes Créations…`}
            </p>
          </div>
        )}

        {voiceError && (
          <div className="mt-4 max-w-md w-full rounded-xl border border-rose-500/35 bg-rose-950/40 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-rose-200">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
            <p className="flex-1">{voiceError}</p>
          </div>
        )}

        {/* Sous-titres temps réel */}
        <div className="mt-6 w-full max-w-xl space-y-2.5">
          {(interimTranscript || lastUserUtterance) && (
            <div className="rounded-xl bg-white/[0.04] border border-white/10 px-4 py-2.5">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-emerald-300/90 mb-0.5">
                Vous
              </p>
              <p className="text-sm text-slate-100 leading-relaxed">
                {interimTranscript ? (
                  <span className="italic text-emerald-100">{interimTranscript}</span>
                ) : (
                  lastUserUtterance
                )}
              </p>
            </div>
          )}

          {(currentSpokenPhrase || latestAiText) && (
            <div className="rounded-xl bg-indigo-500/10 border border-indigo-400/20 px-4 py-2.5">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-indigo-300 mb-0.5">
                {assistantName}
              </p>
              <p className="text-sm text-indigo-50 leading-relaxed line-clamp-4">
                {currentSpokenPhrase || latestAiText}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Panneau latéral : Transcription */}
      {showTranscriptLog && (
        <aside className="absolute right-0 top-[57px] bottom-[80px] z-20 w-full sm:w-96 bg-slate-950/95 border-l border-white/10 backdrop-blur-xl flex flex-col">
          <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
              Échanges vocaux
            </span>
            <button
              type="button"
              onClick={() => setShowTranscriptLog(false)}
              className="p-1 rounded-lg hover:bg-white/10 text-slate-400 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {sessionTurns.length === 0 ? (
              <p className="text-xs text-slate-400 text-center mt-8">
                Parlez librement : vos échanges s'affichent ici et dans le chat principal.
              </p>
            ) : (
              sessionTurns.map((item) => (
                <div
                  key={item.id}
                  className={`rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                    item.role === 'user'
                      ? 'bg-emerald-500/15 border border-emerald-400/25 text-emerald-50 ml-6'
                      : 'bg-white/5 border border-white/10 text-slate-100 mr-6'
                  }`}
                >
                  <p className="text-[10px] font-bold uppercase tracking-wider opacity-70 mb-1">
                    {item.role === 'user' ? 'Vous' : assistantName}
                  </p>
                  <p className="whitespace-pre-wrap">{item.text}</p>
                  {item.imageUrl && (
                    <img
                      src={item.imageUrl}
                      alt={item.text}
                      onClick={() => setLightboxImageUrl(item.imageUrl!)}
                      className="mt-2 w-full rounded-lg border border-white/10 cursor-zoom-in"
                      loading="lazy"
                    />
                  )}
                </div>
              ))
            )}
          </div>
        </aside>
      )}

      {/* Panneau latéral : Réglages Voix & Langue */}
      {showSettings && (
        <aside className="absolute right-0 top-[57px] bottom-[80px] z-20 w-full sm:w-96 bg-slate-950/95 border-l border-white/10 backdrop-blur-xl flex flex-col overflow-y-auto">
          <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
              Réglages de la voix
            </span>
            <button
              type="button"
              onClick={() => setShowSettings(false)}
              className="p-1 rounded-lg hover:bg-white/10 text-slate-400 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-4 space-y-5 text-xs">
            {/* Langue de la conversation */}
            <div className="space-y-1.5">
              <label className="flex items-center gap-1.5 font-semibold text-slate-200">
                <Globe className="w-3.5 h-3.5 text-cyan-400" />
                Langue de la conversation
              </label>
              <select
                value={prefs.voiceLanguage || ''}
                onChange={(e) => {
                  const nextLang = e.target.value;
                  updatePrefs({ voiceLanguage: nextLang, piperVoiceId: '' });
                }}
                className="w-full rounded-lg bg-slate-900 border border-white/15 px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-indigo-400"
              >
                <option value="">Suivre le menu ({getVoiceLanguageMeta(menuLangCode).nativeName})</option>
                <option value="auto">Automatique (toutes les langues)</option>
                {VOICE_LANGUAGE_CATALOG.map((langItem) => (
                  <option key={langItem.code} value={langItem.code}>
                    {langItem.name} — {langItem.nativeName}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-slate-400 leading-snug">
                Vous pouvez aussi simplement dire « parle en anglais » (ou une autre langue) pendant la discussion.
              </p>
            </div>

            {/* Voix naturelle haute qualité */}
            {piperVoicesForLang.length > 0 && (
              <div className="space-y-2.5 rounded-xl bg-indigo-500/10 border border-indigo-400/25 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold text-indigo-100">Voix naturelle haute qualité</p>
                    <p className="text-[11px] text-indigo-200/75">
                      Voix plus fluide et claire
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={prefs.usePiperNeural}
                    onChange={(e) => updatePrefs({ usePiperNeural: e.target.checked })}
                    className="h-4 w-4 accent-indigo-500 cursor-pointer"
                  />
                </div>

                {prefs.usePiperNeural && (
                  <>
                    <select
                      value={activePiperVoiceId || ''}
                      onChange={(e) => updatePrefs({ piperVoiceId: e.target.value })}
                      className="w-full rounded-lg bg-slate-900 border border-white/15 px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-indigo-400"
                    >
                      {piperVoicesForLang.map((pv) => (
                        <option key={pv.id} value={pv.id}>
                          {pv.label}
                        </option>
                      ))}
                    </select>

                    <div className="flex items-center justify-between">
                      <span className="text-[11px] text-slate-300">
                        {piperIsReady
                          ? 'Voix prête'
                          : piperIsDownloading
                          ? `Téléchargement en cours (${piperStatus.progress} %)...`
                          : 'Prête au chargement'}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handlePreviewVoice()}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-indigo-500/30 hover:bg-indigo-500/40 text-indigo-100 text-[11px] font-semibold cursor-pointer"
                      >
                        <Play className="w-3 h-3" />
                        Tester
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* Voix système de secours */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-200">
                  Voix système ({activeLangMeta.nativeName})
                </span>
                <button
                  type="button"
                  onClick={() =>
                    previewSpeechVoice(
                      prefs.voiceURI,
                      prefs.rate,
                      prefs.pitch,
                      activeLang,
                      prefs.voiceURIsByLang
                    )
                  }
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white/10 hover:bg-white/15 text-slate-200 text-[11px] font-semibold cursor-pointer"
                >
                  <Play className="w-3 h-3" />
                  Tester
                </button>
              </div>
              <select
                value={prefs.voiceURIsByLang?.[activeLang] || prefs.voiceURI || ''}
                onChange={(e) => {
                  const uri = e.target.value;
                  updatePrefs({
                    voiceURI: uri,
                    voiceURIsByLang: { [activeLang]: uri },
                  });
                }}
                className="w-full rounded-lg bg-slate-900 border border-white/15 px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-indigo-400"
              >
                {voices.length === 0 ? (
                  <option value="">Voix par défaut</option>
                ) : (
                  voices.map((v) => (
                    <option key={v.voiceURI} value={v.voiceURI}>
                      {v.name} ({v.lang})
                    </option>
                  ))
                )}
              </select>
            </div>

            {/* Vitesse */}
            <div className="space-y-1.5">
              <span className="font-semibold text-slate-200">Vitesse</span>
              <div className="grid grid-cols-4 gap-1.5">
                {SPEED_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => updatePrefs({ rate: preset.value })}
                    className={`py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                      Math.abs(prefs.rate - preset.value) < 0.04
                        ? 'bg-indigo-500/30 border-indigo-400 text-white'
                        : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Tonalité (voix système) */}
            <div className="space-y-1.5">
              <span className="font-semibold text-slate-200">Tonalité</span>
              <div className="grid grid-cols-3 gap-1.5">
                {PITCH_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => updatePrefs({ pitch: preset.value })}
                    className={`py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                      Math.abs(prefs.pitch - preset.value) < 0.04
                        ? 'bg-indigo-500/30 border-indigo-400 text-white'
                        : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Temps d'écoute avant réponse (évite de couper pendant une respiration) */}
            <div className="space-y-1.5">
              <span className="font-semibold text-slate-200">Temps d'écoute avant réponse</span>
              <p className="text-[11px] text-slate-400">
                Vous laisse respirer et finir vos phrases avant que l'IA ne réponde.
              </p>
              <div className="grid grid-cols-3 gap-1.5">
                {SILENCE_GRACE_PRESETS.map((preset) => (
                  <button
                    key={preset.value}
                    type="button"
                    onClick={() => {
                      updatePrefs({ silenceGraceMs: preset.value });
                      if (sileroSessionRef.current) {
                        stopSileroVad();
                        void startAudioPipeline();
                      }
                    }}
                    className={`py-1.5 px-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                      Math.abs((prefs.silenceGraceMs || 1800) - preset.value) < 150
                        ? 'bg-emerald-500/25 border-emerald-400 text-emerald-100'
                        : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Protection anti-écho maximale */}
            <div className="rounded-xl bg-white/[0.04] border border-white/10 p-3 flex items-start justify-between gap-3">
              <div className="space-y-0.5">
                <p className="font-semibold text-slate-200">Protection anti-écho maximale</p>
                <p className="text-[11px] text-slate-400 leading-snug">
                  Met le micro en pause pendant que l'IA parle (idéal sur haut-parleur fort). Appuyez sur le cercle central pour couper sa parole.
                </p>
              </div>
              <input
                type="checkbox"
                checked={Boolean(prefs.strictAntiEcho)}
                onChange={(e) => {
                  const nextStrict = e.target.checked;
                  updatePrefs({ strictAntiEcho: nextStrict });
                  if (nextStrict && phaseRef.current === 'speaking') {
                    stopSpeechRecognitionOnly();
                  } else if (!nextStrict && phaseRef.current === 'speaking' && !userMicMutedRef.current) {
                    ensureListeningRef.current(false);
                  }
                }}
                className="h-4 w-4 mt-0.5 accent-emerald-500 cursor-pointer shrink-0"
              />
            </div>
          </div>
        </aside>
      )}

      {/* Barre inférieure épurée et adaptée au téléphone */}
      <footer className="relative z-10 flex items-center justify-center gap-4 sm:gap-5 px-4 pt-3.5 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-white/10 bg-slate-950/60 backdrop-blur-md">
        <button
          type="button"
          onClick={() => {
            const nextMuted = !prefs.muted;
            updatePrefs({ muted: nextMuted });
            if (nextMuted) speakerRef.current?.stop(false);
          }}
          className={`w-12 h-12 rounded-full flex items-center justify-center border transition-colors cursor-pointer shrink-0 ${
            prefs.muted
              ? 'bg-amber-500/20 border-amber-400/40 text-amber-200'
              : 'bg-white/5 hover:bg-white/10 border-white/15 text-slate-200'
          }`}
          title={prefs.muted ? 'Réactiver le son' : 'Couper le son'}
          aria-label={prefs.muted ? 'Réactiver le son' : 'Couper le son'}
        >
          {prefs.muted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
        </button>

        <button
          type="button"
          onClick={handleToggleUserMic}
          className={`h-12 px-6 rounded-full font-bold text-sm flex items-center justify-center gap-2 whitespace-nowrap shrink-0 shadow-lg transition-colors cursor-pointer ${
            userMicMuted
              ? 'bg-slate-700 hover:bg-slate-600 text-white'
              : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
          }`}
        >
          {userMicMuted ? <MicOff className="w-4 h-4 shrink-0" /> : <Mic className="w-4 h-4 shrink-0" />}
          <span>{userMicMuted ? 'Micro coupé' : 'Micro actif'}</span>
        </button>

        <button
          type="button"
          onClick={handleHangup}
          className="w-12 h-12 rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center shadow-lg transition-colors cursor-pointer shrink-0"
          title="Raccrocher"
          aria-label="Raccrocher"
        >
          <PhoneOff className="w-5 h-5" />
        </button>
      </footer>
      {lightboxImageUrl && (
        <div className="fixed inset-0 z-[1400] bg-black/95 flex items-center justify-center p-4 cursor-zoom-out" onClick={() => setLightboxImageUrl(null)}>
          <img src={lightboxImageUrl} alt="Image agrandie" className="max-w-full max-h-full object-contain" />
        </div>
      )}
    </div>
  );
};

export default LiveVoiceOverlay;
