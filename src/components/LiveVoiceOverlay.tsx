import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  Mic,
  MicOff,
  PhoneOff,
  Volume2,
  VolumeX,
  SlidersHorizontal,
  Play,
  Pause,
  X,
  MessageSquareText,
  Sparkles,
  AlertCircle,
  Loader2,
  Square,
  Maximize2,
  Minimize2,
  Globe,
  CheckCircle2,
  Download,
} from 'lucide-react';
import {
  StreamingVoiceSpeaker,
  VOICE_LANGUAGE_CATALOG,
  cleanTextForOralSpeech,
  formatReadableVoiceDocTitle,
  getAvailableSpeechVoices,
  getBcp47ForLanguage,
  getVoiceLanguageMeta,
  isGenuineHumanBargeIn,
  isLikelyAiSpeakerEcho,
  isMobileVoiceDevice,
  isNativeSpeechRecognitionSupported,
  isResumeContinuationCommand,
  loadLiveVoicePreferences,
  normalizeSpeechCompare,
  normalizeVoiceLanguageCode,
  previewSpeechVoice,
  saveLiveVoicePreferences,
  generateStudyImage,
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
import { registerImageCreation } from '../services/imageCreationStore';
import { getCurrentUserId } from '../services/userSync';

/** Détecte une demande vocale de génération d'image / infographie. */
function matchVoiceImageIntent(transcript: string): { prompt: string; kind: 'image' | 'infographic' } | null {
  const raw = String(transcript || '').trim();
  if (!raw) return null;
  const infographicWord = /\b(infographie|infographic)\b/i.test(raw);
  const m = raw.match(
    /\b(?:génère|genere|cré[eé]|crée|dessine|fais|faire|produis)(?:-moi)?\s+(?:une\s+|un\s+|l['’]?\s*)?(image|illustration|infographie|visuel|schéma|schema|photo)\b(.*)$/i
  );
  if (!m) {
    if (infographicWord) {
      const topic = raw
        .replace(/.*?\binfographie\b/i, '')
        .replace(/^\s*(du|de la|de|sur|pour)\s+/i, '')
        .trim();
      return { prompt: (topic || raw).slice(0, 300), kind: 'infographic' };
    }
    return null;
  }
  const rest = String(m[2] || '')
    .replace(/^\s*(de|du|des|sur|pour|en)\s+/i, '')
    .trim();
  return {
    prompt: (rest || raw).slice(0, 300),
    kind: infographicWord || /infographie/i.test(m[1] || '') ? 'infographic' : 'image',
  };
}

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

export const LiveVoiceOverlay: React.FC<LiveVoiceOverlayProps> = ({
  isOpen,
  onClose,
  assistantName,
  activeDocumentName,
  activeDocumentSummary,
  conversationId,
  priorityFileId,
  voiceFiles,
  onPrepareVoiceFiles,
  language,
  messages,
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
  // Sur smartphone (Android/iOS) et Firefox, on utilise un seul flux micro propre + Silero VAD + Whisper verrouillé
  const useWhisperVadMode = isMobileDevice || !nativeSttSupported;

  // Langue strictement verrouillée (ex: français par défaut -> zéro mélange de langues)
  const menuLangCode = normalizeVoiceLanguageCode(language || 'fr');
  const activeLang = useMemo(() => {
    const chosen = normalizeVoiceLanguageCode(prefs.voiceLanguage || '');
    if (prefs.voiceLanguage && chosen && chosen !== 'auto') return chosen;
    return menuLangCode === 'auto' ? 'fr' : menuLangCode;
  }, [prefs.voiceLanguage, menuLangCode]);

  const piperVoicesForLang = useMemo(() => getPiperVoicesForLanguage(activeLang), [activeLang]);
  const activePiperVoiceId = useMemo(() => {
    if (!prefs.usePiperNeural) return null;
    if (prefs.piperVoiceId && piperVoicesForLang.some((v) => v.id === prefs.piperVoiceId)) {
      return prefs.piperVoiceId;
    }
    return getDefaultPiperVoiceId(activeLang, isMobileDevice);
  }, [prefs.usePiperNeural, prefs.piperVoiceId, piperVoicesForLang, activeLang, isMobileDevice]);

  const [phase, setPhase] = useState<VoicePhase>('idle');
  const [voicePaused, setVoicePaused] = useState(false);
  const [lightboxImageUrl, setLightboxImageUrl] = useState<string | null>(null);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [lastUserUtterance, setLastUserUtterance] = useState('');
  const [currentSpokenPhrase, setCurrentSpokenPhrase] = useState('');
  const [latestAiText, setLatestAiText] = useState('');
  const [micLevel, setMicLevel] = useState(0);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [sessionTurns, setSessionTurns] = useState<LocalVoiceTurn[]>([]);

  // Refs synchronisées pour éviter toute closure obsolète
  const isOpenRef = useRef(isOpen);
  isOpenRef.current = isOpen;
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const phaseRef = useRef<VoicePhase>(phase);
  phaseRef.current = phase;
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
  const onSyncVoiceTurnRef = useRef(onSyncVoiceTurn);
  onSyncVoiceTurnRef.current = onSyncVoiceTurn;

  const speakerRef = useRef<StreamingVoiceSpeaker | null>(null);
  const chatAbortRef = useRef<AbortController | null>(null);
  const recognitionRef = useRef<any>(null);
  const recognitionLangRef = useRef<string>('');
  const isRecRunningRef = useRef(false);
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bufferedTranscriptRef = useRef('');
  const isSubmittingTurnRef = useRef(false);
  const lastSubmittedRef = useRef<{ text: string; at: number }>({ text: '', at: 0 });
  const interruptedRemainderRef = useRef<{ text: string; at: number } | null>(null);
  const speechStartedAtRef = useRef(0);
  const aiFinishedSpeakingAtRef = useRef(0);
  const lastBargeInAtRef = useRef(0);
  const pendingSpokenRef = useRef('');
  const vadSegmentStartedDuringSpeechRef = useRef(false);
  const lastBargeProbeAtRef = useRef(0);
  const pendingVoiceImageKindRef = useRef<null | 'image' | 'infographic'>(null);
  const aiTurnSyncedRef = useRef(false);
  const aecEnabledRef = useRef<boolean | null>(null);
  const currentSpokenPhraseRef = useRef('');
  const latestAiCleanTextRef = useRef('');
  const sttFallbackToWhisperRef = useRef(false);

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

  const stopSpeechRecognitionOnly = useCallback(() => {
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
        recognitionRef.current.stop();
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

  // Interruption immédiate (mémorise les phrases non encore lues pour reprise 0 ms sur « continue »)
  const triggerInterrupt = useCallback(
    (initialSpokenText?: string) => {
      const now = Date.now();
      if (now - lastBargeInAtRef.current < 260) return;
      lastBargeInAtRef.current = now;

      const remaining = speakerRef.current?.getRemainingUnspokenText() || '';
      if (remaining.length >= 6) {
        interruptedRemainderRef.current = { text: remaining, at: now };
      }

      abortActiveChat();
      speakerRef.current?.stop(false);
      onInterruptAi();
      // Réarmer la garde anti-écho : la queue de réverbération de l'IA ne doit
      // pas être transcrite comme une parole de l'étudiant (auto-réponse).
      aiFinishedSpeakingAtRef.current = Date.now();
      vadSegmentStartedDuringSpeechRef.current = false;
      setVoicePaused(false);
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
        bufferedTranscriptRef.current = cleanStart;
        setInterimTranscript(cleanStart);
      } else {
        bufferedTranscriptRef.current = '';
        setInterimTranscript('');
      }

      if (!userMicMutedRef.current) {
        ensureListeningRef.current(false);
      }
    },
    [abortActiveChat, onInterruptAi]
  );

  // Envoyer une phrase parlée directement vers `/api/voice/chat` (réponse streaming immédiate, zéro spinner agent)
  const submitSpokenPrompt = useCallback(
    async (rawTranscript: string) => {
      const cleaned = String(rawTranscript || '').trim();
      if (cleaned.length < 2) return;
      if (isSubmittingTurnRef.current) {
        // Ne pas perdre la parole de l'étudiant pendant la génération :
        // le dernier énoncé sera rejoué dès la fin du tour en cours.
        pendingSpokenRef.current = cleaned;
        return;
      }

      // Garde finale anti-auto-réponse : quand l'IA vient de parler (< 3 s) ou
      // parle encore, un transcript quasi identique à sa propre parole est un
      // écho haut-parleur — on le jette sans l'envoyer au modèle (c'est lui qui
      // bouclait en se répondant à lui-même, rarement mais parfois).
      // Les commandes « continue » sont exemptées (reprise locale du reste).
      const sinceAiEndForGate = Date.now() - aiFinishedSpeakingAtRef.current;
      if (
        (phaseRef.current === 'speaking' || phaseRef.current === 'thinking' || sinceAiEndForGate < 3000) &&
        !isResumeContinuationCommand(cleaned)
      ) {
        const heardWordCount = cleaned.split(/\s+/).filter(Boolean).length;
        const gateWindow =
          heardWordCount <= 3
            ? currentSpokenPhraseRef.current
            : `${currentSpokenPhraseRef.current} ${latestAiCleanTextRef.current}`;
        if (gateWindow.trim() && isLikelyAiSpeakerEcho(cleaned, gateWindow, true)) {
          bufferedTranscriptRef.current = '';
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

      // Génération d'image demandée vocalement (« génère une image de… »,
      // « fais une infographie du cours… ») : Flux/SDXL côté sandbox, l'image
      // s'affiche dans les échanges et l'assistant l'annonce à voix haute.
      // Demande vague (pas de sujet) : l'assistant demande des précisions au
      // lieu de générer au hasard, et la réponse suivante sert de sujet.
      const isEnhanceRequest = /\b(améliore|améliorer|corrige|embellis|retouche)\b[^.]{0,40}\b(photo|image)\b/i.test(cleaned);
      const imageIntentDirect = matchVoiceImageIntent(cleaned);
      const pendingKind = pendingVoiceImageKindRef.current;
      const imageIntent =
        imageIntentDirect ||
        (pendingKind && !isResumeContinuationCommand(cleaned) ? { prompt: cleaned, kind: pendingKind } : null);
      if (isEnhanceRequest && !imageIntentDirect) {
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
      if (imageIntent) {
        pendingVoiceImageKindRef.current = null;
        interruptedRemainderRef.current = null;
        setSessionTurns((prev) => [...prev, { id: `u-${now}`, role: 'user' as const, text: cleaned }]);
        onSyncVoiceTurnRef.current?.('user', cleaned);
        abortActiveChat();
        setPhase('thinking');
        phaseRef.current = 'thinking';
        try {
          const promptWords = imageIntent.prompt.trim().split(/\s+/).filter(Boolean);
          const isVagueImagePrompt =
            promptWords.length < 2 || /^(une|un|la|le)?\s*(image|illustration|visuel|infographie)$/i.test(imageIntent.prompt.trim());
          const isVagueInfographic =
            imageIntent.kind === 'infographic' &&
            promptWords.length < 3 &&
            !activeDocNameRef.current &&
            !activeDocSummaryRef.current;
          if (isVagueImagePrompt || isVagueInfographic) {
            pendingVoiceImageKindRef.current = imageIntent.kind;
            const clarifyText =
              imageIntent.kind === 'infographic'
                ? "Avec plaisir ! Sur quel cours ou sujet voulez-vous l'infographie ? Sélectionnez d'abord votre document ou décrivez-moi la leçon."
                : "Avec plaisir ! Qu'est-ce que vous voulez comme image ? Décrivez-moi le sujet ou l'idée, par exemple : un schéma du cœur, un paysage, un personnage…";
            setSessionTurns((prev) => [...prev, { id: `a-img-${now}`, role: 'assistant' as const, text: clarifyText }]);
            onSyncVoiceTurnRef.current?.('ai', clarifyText);
            speakerRef.current?.setActiveLanguage(activeLangRef.current || 'fr');
            speakerRef.current?.resetForNewTurn();
            speakerRef.current?.feedStreamingText(clarifyText);
            speakerRef.current?.flushFinal(clarifyText);
          } else {
            const priorityVoiceFile =
              (voiceFilesRef.current || []).find((f) => f.isPriority) ||
              (preparedVoiceFilesRef.current || []).find((f) => f.isPriority) ||
              (voiceFilesRef.current || [])[0];
            const voiceContext =
              imageIntent.kind === 'infographic'
                ? priorityVoiceFile?.extractedText?.slice(0, 12000) || activeDocSummaryRef.current || activeDocNameRef.current || undefined
                : undefined;
            const imgUrl = await generateStudyImage({ prompt: imageIntent.prompt, kind: imageIntent.kind, context: voiceContext });
            try {
              registerImageCreation({
                id: `img-${now}`,
                userId: getCurrentUserId() || '',
                conversationId: conversationIdRef.current || '',
                toolType: imageIntent.kind === 'infographic' ? 'infographie-image' : 'image-generation',
                title:
                  imageIntent.kind === 'infographic'
                    ? `Infographie : ${activeDocNameRef.current || imageIntent.prompt}`
                    : `Image : ${imageIntent.prompt}`,
                imageUrl: imgUrl,
                prompt: imageIntent.prompt,
                kind: imageIntent.kind,
                sourceFileName: activeDocNameRef.current || undefined,
              });
            } catch {}
            const aiText = imageIntent.kind === 'infographic' ? 'Voici ton infographie.' : "Voici l'image générée.";
            setSessionTurns((prev) => [...prev, { id: `a-img-${now}`, role: 'assistant' as const, text: aiText, imageUrl: imgUrl }]);
            onSyncVoiceTurnRef.current?.('ai', `${aiText} [${imageIntent.prompt}]`);
            speakerRef.current?.setActiveLanguage(activeLangRef.current || 'fr');
            speakerRef.current?.resetForNewTurn();
            speakerRef.current?.feedStreamingText(aiText);
            speakerRef.current?.flushFinal(aiText);
          }
        } catch (err: any) {
          setVoiceError(err?.message || "Impossible de générer l'image pour le moment.");
          setPhase('listening');
          phaseRef.current = 'listening';
          if (!userMicMutedRef.current) {
            ensureListeningRef.current(false);
          }
        } finally {
          isSubmittingTurnRef.current = false;
        }
        return;
      }

      interruptedRemainderRef.current = null;

      // Ajouter le tour utilisateur localement + synchroniser dans le chat principal StudyCloud
      const userTurn: LocalVoiceTurn = {
        id: `u-${now}`,
        role: 'user',
        text: cleaned,
      };
      setSessionTurns((prev) => [...prev, userTurn]);
      onSyncVoiceTurnRef.current?.('user', cleaned);

      // Annuler une éventuelle génération précédente
      abortActiveChat();
      const ac = new AbortController();
      chatAbortRef.current = ac;

      const langCode = activeLangRef.current || 'fr';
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
          conversationId: conversationIdRef.current || '',
          priorityFileId: priorityFileIdRef.current || '',
          fallbackFiles,
          documentName: activeDocNameRef.current || '',
          documentSummary: activeDocSummaryRef.current || '',
          history: combinedHistory,
          signal: ac.signal,
          onTextUpdate: (partial) => {
            if (!isOpenRef.current || ac.signal.aborted) return;
            setLatestAiText(partial);
            latestAiCleanTextRef.current = cleanTextForOralSpeech(partial, langCode);
            speakerRef.current?.feedStreamingText(partial);
          },
        });

        if (!isOpenRef.current || ac.signal.aborted) return;

        if (finalReply) {
          setLatestAiText(finalReply);
          latestAiCleanTextRef.current = cleanTextForOralSpeech(finalReply, langCode);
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
    [abortActiveChat]
  );

  const submitSpokenPromptRef = useRef(submitSpokenPrompt);
  submitSpokenPromptRef.current = submitSpokenPrompt;

  // Flux micro unique (echoCancellation + Silero VAD v5 + Whisper verrouillé sur la langue choisie)
  const startAudioPipeline = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) return;

    const attachSilero = async (stream: MediaStream) => {
      if (!prefsRef.current.useSileroVad || sileroSessionRef.current || sileroLoadingRef.current) return;
      sileroLoadingRef.current = true;
      const session = await createSileroVadSession({
        stream,
        positiveSpeechThreshold: 0.62,
        negativeSpeechThreshold: 0.35,
        redemptionMs: 650,
        minSpeechMs: 200,
        onProbability: (prob) => {
          if (!isOpenRef.current || userMicMutedRef.current) return;
          if (prob > 0.2) setMicLevel((prev) => Math.max(prev, Math.min(1, prob)));
        },
        onSpeechRealStart: () => {
          if (!isOpenRef.current || userMicMutedRef.current) return;
          if (phaseRef.current === 'speaking') {
            vadSegmentStartedDuringSpeechRef.current = true;
          }
          // Barge-in neuronal mains libres UNIQUEMENT quand Piper WAV (<audio> AEC matériel) joue
          // En mode SpeechRecognition natif, le barge-in est géré par le texte SR
          // (validation anti-écho) : ne pas couper ici sans transcript.
          const srOwnsBargeIn = !useWhisperVadRef.current && !sttFallbackToWhisperRef.current;
          if (
            !srOwnsBargeIn &&
            aecEnabledRef.current !== false &&
            phaseRef.current === 'speaking' &&
            speakerRef.current?.isUsingBrowserAecAudio() &&
            Date.now() - speechStartedAtRef.current > 420
          ) {
            triggerInterrupt();
          }
        },
        onSpeechEnd: async (wavBlob, durationMs) => {
          if (!isOpenRef.current || userMicMutedRef.current) return;
          if (!useWhisperVadRef.current && !sttFallbackToWhisperRef.current) return;
          const overlappedSpeaking = vadSegmentStartedDuringSpeechRef.current;
          vadSegmentStartedDuringSpeechRef.current = false;
          const segmentPhase = phaseRef.current;

          // Pendant que l'IA parle : valider le segment comme interruption humaine
          // réelle (transcript anti-écho) au lieu de le jeter. Le barge-in vocal
          // devient ainsi possible même en voix OS / sans AEC, sans boucle d'auto-réponse.
          if (segmentPhase === 'speaking') {
            if (isTranscribingRef.current || durationMs < 400) return;
            if (Date.now() - lastBargeProbeAtRef.current < 1500) return;
            lastBargeProbeAtRef.current = Date.now();
            isTranscribingRef.current = true;
            try {
              const res = await transcribeAudioBlobWithCloudflare(wavBlob, activeLangRef.current || 'fr');
              if (!isOpenRef.current || phaseRef.current !== 'speaking') return;
              if (
                res.text &&
                res.text.length >= 2 &&
                isGenuineHumanBargeIn(
                  res.text,
                  latestAiCleanTextRef.current,
                  currentSpokenPhraseRef.current,
                  Boolean(speakerRef.current?.isUsingBrowserAecAudio())
                )
              ) {
                const genuineText = res.text;
                triggerInterrupt();
                void submitSpokenPromptRef.current(genuineText);
              }
            } catch {
              // Segment IA/écho non concluant : l'IA continue, on ne change rien.
            } finally {
              isTranscribingRef.current = false;
            }
            return;
          }

          if (segmentPhase !== 'listening' || isTranscribingRef.current || durationMs < 240) return;
          const echoGuardMs = speakerRef.current?.isUsingBrowserAecAudio() ? 160 : 420;
          if (Date.now() - aiFinishedSpeakingAtRef.current < echoGuardMs && !overlappedSpeaking) return;

          isTranscribingRef.current = true;
          setPhase('transcribing');
          phaseRef.current = 'transcribing';
          try {
            // LANGUE STRICTEMENT VERROUILLÉE : Whisper ne mélange jamais les langues
            const res = await transcribeAudioBlobWithCloudflare(wavBlob, activeLangRef.current || 'fr');
            if (!isOpenRef.current) return;
            if (res.text && res.text.length >= 2) {
              const heardWordCount = res.text.trim().split(/\s+/).filter(Boolean).length;
              const aiWindow =
                heardWordCount <= 3
                  ? currentSpokenPhraseRef.current
                  : `${currentSpokenPhraseRef.current} ${latestAiCleanTextRef.current}`;
              if (
                (overlappedSpeaking || Date.now() - aiFinishedSpeakingAtRef.current < 2400) &&
                isLikelyAiSpeakerEcho(res.text, aiWindow, overlappedSpeaking)
              ) {
                setPhase('listening');
                phaseRef.current = 'listening';
              } else {
                void submitSpokenPromptRef.current(res.text);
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

        // Secours universel mobile par énergie micro si Silero WASM ne charge pas sur un appareil ancien
        if (
          !sileroReadyRef.current &&
          !sileroLoadingRef.current &&
          !userMicMutedRef.current &&
          (useWhisperVadRef.current || sttFallbackToWhisperRef.current) &&
          phaseRef.current === 'listening' &&
          !isTranscribingRef.current &&
          mediaStreamRef.current &&
          typeof MediaRecorder !== 'undefined'
        ) {
          if (Date.now() - aiFinishedSpeakingAtRef.current > 450) {
            if (!autoEnergyRecRef.current) {
              if (rms > 0.045) {
                if (autoEnergySpeechStartRef.current === 0) {
                  autoEnergySpeechStartRef.current = nowPerf;
                } else if (nowPerf - autoEnergySpeechStartRef.current > 150) {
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
                      if (blob.size < 1400) return;
                      isTranscribingRef.current = true;
                      setPhase('transcribing');
                      phaseRef.current = 'transcribing';
                      try {
                        const res = await transcribeAudioBlobWithCloudflare(blob, activeLangRef.current || 'fr');
                        if (!isOpenRef.current) return;
                        if (res.text && res.text.length >= 2) {
                          const heardWordCount = res.text.trim().split(/\s+/).filter(Boolean).length;
                          const aiWindow =
                            heardWordCount <= 3
                              ? currentSpokenPhraseRef.current
                              : `${currentSpokenPhraseRef.current} ${latestAiCleanTextRef.current}`;
                          if (
                            Date.now() - aiFinishedSpeakingAtRef.current < 2400 &&
                            isLikelyAiSpeakerEcho(res.text, aiWindow, true)
                          ) {
                            setPhase('listening');
                            phaseRef.current = 'listening';
                          } else {
                            void submitSpokenPromptRef.current(res.text);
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
              if (rms < 0.025) {
                if (autoEnergySilenceStartRef.current === 0) {
                  autoEnergySilenceStartRef.current = nowPerf;
                } else if (nowPerf - autoEnergySilenceStartRef.current > 620) {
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
  }, [stopAutoEnergyRecorder, triggerInterrupt]);

  // Démarrer / maintenir l'écoute verrouillée sur la langue choisie
  const ensureListeningActive = useCallback(
    (forceSwitchPhase = true) => {
      if (!isOpenRef.current || userMicMutedRef.current) return;
      setVoiceError(null);
      void startAudioPipeline();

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

      const w = window as any;
      const SpeechRec = w.SpeechRecognition || w.webkitSpeechRecognition;
      if (!SpeechRec) return;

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
          if (!isOpenRef.current || userMicMutedRef.current || useWhisperVadRef.current) return;

          let finalChunk = '';
          let interimChunk = '';
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const res = event.results[i];
            const text = String(res?.[0]?.transcript || '');
            if (res.isFinal) finalChunk += text + ' ';
            else interimChunk += text;
          }

          const freshlyHeard = `${finalChunk} ${interimChunk}`.trim();
          if (!freshlyHeard) return;

          // Pendant que l'IA parle : autoriser une vraie interruption humaine validée par transcript anti-écho (avec ou sans AEC)
          if (phaseRef.current === 'speaking') {
            const usingAec = Boolean(speakerRef.current?.isUsingBrowserAecAudio());
            if (Date.now() - speechStartedAtRef.current < 320) return;
            if (
              !isGenuineHumanBargeIn(
                freshlyHeard,
                latestAiCleanTextRef.current,
                currentSpokenPhraseRef.current,
                usingAec
              )
            ) {
              return;
            }
            triggerInterrupt(freshlyHeard);
            if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
            silenceTimerRef.current = setTimeout(() => {
              const toSend = bufferedTranscriptRef.current.trim();
              if (toSend.length >= 2 && phaseRef.current === 'listening') {
                void submitSpokenPromptRef.current(toSend);
              }
            }, 600);
            return;
          }

          if (phaseRef.current !== 'listening') return;

          // Courte garde anti-réverbération après fin de parole IA
          const sinceAiEnd = Date.now() - aiFinishedSpeakingAtRef.current;
          const postGuard = speakerRef.current?.isUsingBrowserAecAudio() ? 160 : 380;
          if (sinceAiEnd < postGuard) return;
          if (sinceAiEnd < 2400) {
            const aiWindow = `${currentSpokenPhraseRef.current} ${latestAiCleanTextRef.current}`;
            if (isLikelyAiSpeakerEcho(freshlyHeard, aiWindow)) return;
          }

          if (finalChunk.trim()) {
            bufferedTranscriptRef.current = `${bufferedTranscriptRef.current} ${finalChunk}`.trim();
          }
          const combined = `${bufferedTranscriptRef.current} ${interimChunk}`.trim();
          setInterimTranscript(combined);

          if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
          if (combined.length >= 2) {
            // Envoi après courte pause : 300 ms après finalisation, 450 ms sinon (évite de soumettre un fragment quand l'étudiant marque une pause pour réfléchir)
            const waitMs = finalChunk.trim() ? 300 : 450;
            silenceTimerRef.current = setTimeout(() => {
              const toSend = `${bufferedTranscriptRef.current} ${interimChunk}`.trim();
              bufferedTranscriptRef.current = '';
              if (toSend.length >= 2 && phaseRef.current === 'listening') {
                void submitSpokenPromptRef.current(toSend);
              }
            }, waitMs);
          }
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
          }
        };

        rec.onend = () => {
          isRecRunningRef.current = false;
          if (!isOpenRef.current || userMicMutedRef.current || useWhisperVadRef.current) return;

          const leftover = bufferedTranscriptRef.current.trim();
          if (leftover.length >= 2 && phaseRef.current === 'listening' && !isSubmittingTurnRef.current) {
            bufferedTranscriptRef.current = '';
            void submitSpokenPromptRef.current(leftover);
            return;
          }

          const shouldRestart =
            phaseRef.current === 'listening' ||
            (phaseRef.current === 'speaking');

          if (shouldRestart) {
            setTimeout(() => {
              if (!isOpenRef.current || userMicMutedRef.current || isRecRunningRef.current) return;
              const nextBcp = getBcp47ForLanguage(activeLangRef.current || 'fr');
              if (nextBcp !== recognitionLangRef.current) {
                ensureListeningRef.current(phaseRef.current === 'listening');
                return;
              }
              try {
                rec.start();
                isRecRunningRef.current = true;
              } catch {}
            }, 180);
          }
        };

        recognitionRef.current = rec;
        rec.start();
      } catch {
        sttFallbackToWhisperRef.current = true;
      }
    },
    [startAudioPipeline, stopAudioPipeline, stopSpeechRecognitionOnly, triggerInterrupt]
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
            setCurrentSpokenPhrase(phrase);
          }
          // Garder l'écoute active pendant la parole de l'IA dans tous les cas : le barge-in vocal est validé sur le transcript anti-écho (isGenuineHumanBargeIn), jamais sur la seule énergie du micro.
          // Si Piper WAV (<audio> avec AEC matériel), garder l'écoute active pour interruption naturelle !
          if (!userMicMutedRef.current && !useWhisperVadRef.current) {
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
        setVoicePaused(false);
        currentSpokenPhraseRef.current = '';
        setCurrentSpokenPhrase('');
        setPhase('listening');
        phaseRef.current = 'listening';
        if (!userMicMutedRef.current) {
          setTimeout(() => {
            if (isOpenRef.current && phaseRef.current === 'listening' && !userMicMutedRef.current) {
              ensureListeningRef.current(false);
            }
          }, usedAec ? 120 : 220);
        }
      },
    });
    speakerRef.current = speaker;

    // Démarrer immédiatement l'écoute sans attendre
    ensureListeningActive(true);

    return () => {
      abortActiveChat();
      stopSpeechRecognitionOnly();
      stopAudioPipeline();
      speaker.stop(false);
      speakerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // Mettre à jour le speaker et le micro si l'utilisateur change manuellement la langue
  useEffect(() => {
    if (!isOpen) return;
    speakerRef.current?.setActiveLanguage(activeLang);
    if (phaseRef.current === 'listening' && !userMicMutedRef.current) {
      ensureListeningActive(false);
    }
  }, [isOpen, activeLang, ensureListeningActive]);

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
  const piperIsReady = Boolean(activePiperVoiceId && piperNeuralTts.isReadyForVoice(activePiperVoiceId));
  const piperIsDownloading =
    Boolean(prefs.usePiperNeural && activePiperVoiceId) &&
    piperStatus.state === 'downloading' &&
    piperStatus.voiceId === activePiperVoiceId;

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

      {/* En-tête */}
      <header className="relative z-10 flex items-center justify-between gap-2 px-4 sm:px-6 py-3.5 border-b border-white/10 bg-slate-950/50 backdrop-blur-md">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-indigo-500 to-cyan-500 flex items-center justify-center shrink-0 shadow-md">
            <Sparkles className="w-4 h-4 text-white" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-bold text-white truncate">{assistantName}</span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-400/25">
                {activeLangMeta.nativeName}
              </span>
              {piperIsReady && (
                <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-indigo-500/15 text-indigo-200 border border-indigo-400/25">
                  <CheckCircle2 className="w-3 h-3 text-indigo-300" />
                  Voix Piper 0 €
                </span>
              )}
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

      {/* Barre discrète uniquement lors du tout premier téléchargement de la voix gratuite Piper (mise en cache définitive ensuite) */}
      {piperIsDownloading && (
        <div className="relative z-10 px-4 py-2 bg-indigo-950/60 border-b border-indigo-400/20 flex items-center justify-center gap-3 text-[11px] text-indigo-200">
          <Download className="w-3.5 h-3.5 text-indigo-300 shrink-0" />
          <span>
            Préparation de la voix neuronale gratuite ({piperStatus.progress} %) — vous pouvez déjà parler
          </span>
          <div className="w-24 h-1.5 rounded-full bg-white/10 overflow-hidden shrink-0">
            <div
              className="h-full bg-indigo-400 transition-all duration-200"
              style={{ width: `${piperStatus.progress}%` }}
            />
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
                triggerInterrupt();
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
          Parlez librement en {activeLangMeta.nativeName} · vous pouvez interrompre à tout moment
        </p>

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

      {/* Panneau latéral : Réglages Voix Open Source Piper & Langue Verrouillée */}
      {showSettings && (
        <aside className="absolute right-0 top-[57px] bottom-[80px] z-20 w-full sm:w-96 bg-slate-950/95 border-l border-white/10 backdrop-blur-xl flex flex-col overflow-y-auto">
          <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
              Voix gratuite & Langue verrouillée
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
            {/* Langue strictement verrouillée */}
            <div className="space-y-1.5">
              <label className="flex items-center gap-1.5 font-semibold text-slate-200">
                <Globe className="w-3.5 h-3.5 text-cyan-400" />
                Langue verrouillée (zéro mélange)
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
                {VOICE_LANGUAGE_CATALOG.map((langItem) => (
                  <option key={langItem.code} value={langItem.code}>
                    {langItem.name} — {langItem.nativeName}
                  </option>
                ))}
              </select>
            </div>

            {/* Voix neuronale open source Piper (100 % gratuite dans le navigateur) */}
            {piperVoicesForLang.length > 0 && (
              <div className="space-y-2.5 rounded-xl bg-indigo-500/10 border border-indigo-400/25 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold text-indigo-100">Voix neuronale open source (0 €)</p>
                    <p className="text-[11px] text-indigo-200/75">
                      Piper local · Naturelle · Anti-écho matériel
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
                          ? 'Voix prête en cache local'
                          : piperIsDownloading
                          ? `Mise en cache (${piperStatus.progress} %)...`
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
          </div>
        </aside>
      )}

      {/* Barre inférieure */}
      <footer className="relative z-10 flex items-center justify-center gap-3 sm:gap-4 px-4 py-4 border-t border-white/10 bg-slate-950/60 backdrop-blur-md">
        <button
          type="button"
          onClick={() => {
            const nextMuted = !prefs.muted;
            updatePrefs({ muted: nextMuted });
            if (nextMuted) speakerRef.current?.stop(false);
          }}
          className={`w-12 h-12 rounded-full flex items-center justify-center border transition-colors cursor-pointer ${
            prefs.muted
              ? 'bg-amber-500/20 border-amber-400/40 text-amber-200'
              : 'bg-white/5 hover:bg-white/10 border-white/15 text-slate-200'
          }`}
          title={prefs.muted ? 'Réactiver le son' : 'Couper le son'}
        >
          {prefs.muted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
        </button>

        <button
          type="button"
          onClick={handleToggleUserMic}
          className={`h-12 px-6 rounded-full font-bold text-sm flex items-center gap-2 shadow-lg transition-colors cursor-pointer ${
            userMicMuted
              ? 'bg-slate-700 hover:bg-slate-600 text-white'
              : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
          }`}
        >
          {userMicMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          {userMicMuted ? 'Micro coupé' : 'Micro actif'}
        </button>
        <button
          type="button"
          disabled={phase !== 'speaking'}
          onClick={() => {
            if (voicePaused) {
              speakerRef.current?.resume();
              setVoicePaused(false);
            } else {
              speakerRef.current?.pause();
              setVoicePaused(true);
            }
          }}
          className={`h-12 px-5 rounded-full bg-white/10 border border-white/15 text-white font-bold text-sm flex items-center gap-2 shadow-lg transition-colors ${
            phase === 'speaking' ? 'cursor-pointer hover:bg-white/20' : 'opacity-40 cursor-not-allowed'
          }`}
          title={voicePaused ? 'Reprendre la lecture' : 'Mettre la lecture en pause pour écouter/réfléchir'}
        >
          {voicePaused ? <Play className="w-4 h-4 fill-current" /> : <Pause className="w-4 h-4 fill-current" />}
          {voicePaused ? 'Reprendre' : 'Pause'}
        </button>
        <button
          type="button"
          disabled={!(phase === 'speaking' || phase === 'thinking')}
          onClick={() => triggerInterrupt()}
          className={`h-12 px-6 rounded-full font-bold text-sm flex items-center gap-2 shadow-lg transition-colors ${
            phase === 'speaking' || phase === 'thinking'
              ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer'
              : 'bg-slate-700 text-slate-400 cursor-not-allowed'
          }`}
        >
          <Square className="w-4 h-4 fill-current" />
          Interrompre
        </button>

        <button
          type="button"
          onClick={handleHangup}
          className="w-12 h-12 rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center shadow-lg transition-colors cursor-pointer"
          title="Raccrocher"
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
