import React, { useState, useEffect, useRef, useCallback } from 'react';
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
} from 'lucide-react';
import {
  StreamingVoiceSpeaker,
  VOICE_LANGUAGE_CATALOG,
  cleanTextForOralSpeech,
  detectSpokenLanguage,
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
  transcribeAudioBlobWithCloudflare,
  unlockMobileVoiceAudio,
  type LiveVoicePreferences,
  type VoiceOptionInfo,
} from '../services/liveVoiceEngine';
import {
  createSileroVadSession,
  type SileroVadSession,
} from '../services/sileroVadService';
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
  activeDocumentName?: string | null;
  language: string;
  messages: LiveVoiceMessageSnapshot[];
  isAiBusy: boolean;
  aiActivityText?: string;
  onSendVoiceMessage: (transcript: string, detectedLanguage?: string) => void;
  onInterruptAi: () => void;
}

type VoicePhase = 'idle' | 'listening' | 'transcribing' | 'thinking' | 'speaking' | 'paused';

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
  language,
  messages,
  isAiBusy,
  aiActivityText,
  onSendVoiceMessage,
  onInterruptAi,
}) => {
  const [prefs, setPrefs] = useState<LiveVoicePreferences>(() => loadLiveVoicePreferences());
  const [voices, setVoices] = useState<VoiceOptionInfo[]>([]);
  const [showSettings, setShowSettings] = useState(false);
  const [showTranscriptLog, setShowTranscriptLog] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  // Interruption vocale naturelle activée par défaut (protégée par AEC matériel + filtre anti-écho intégral)
  const [autoBargeIn, setAutoBargeIn] = useState(true);

  const menuLangCode = normalizeVoiceLanguageCode(language || 'fr');
  const [activeSpokenLang, setActiveSpokenLang] = useState<string>(() => {
    const saved = loadLiveVoicePreferences().voiceLanguage;
    if (saved && saved !== 'auto') return normalizeVoiceLanguageCode(saved);
    return menuLangCode === 'auto' ? 'fr' : menuLangCode;
  });

  const [phase, setPhase] = useState<VoicePhase>('idle');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [lastUserUtterance, setLastUserUtterance] = useState('');
  const [currentSpokenPhrase, setCurrentSpokenPhrase] = useState('');
  const [latestAiDisplayText, setLatestAiDisplayText] = useState('');
  const [micLevel, setMicLevel] = useState(0);
  const [sileroReady, setSileroReady] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [isFallbackRecording, setIsFallbackRecording] = useState(false);

  const isMobileDevice = isMobileVoiceDevice();
  const nativeSttSupported = isNativeSpeechRecognitionSupported();
  // Sur smartphone (Android/iOS), ouvrir SpeechRecognition + getUserMedia en même temps provoque
  // un conflit matériel micro et bloque la capture. On utilise donc un seul flux micro propre
  // (Silero VAD / VAD énergie + Cloudflare Whisper 99 langues) sur mobile, Firefox et mode Auto.
  const isWhisperHandsFreeMode = isMobileDevice || !nativeSttSupported || prefs.voiceLanguage === 'auto';

  // Refs synchronisées pour éviter les closures obsolètes dans les callbacks audio/VAD/STT
  const prefsRef = useRef<LiveVoicePreferences>(prefs);
  prefsRef.current = prefs;
  const isOpenRef = useRef<boolean>(isOpen);
  isOpenRef.current = isOpen;
  const phaseRef = useRef<VoicePhase>(phase);
  phaseRef.current = phase;
  const isAiBusyRef = useRef<boolean>(isAiBusy);
  isAiBusyRef.current = isAiBusy;
  const autoBargeInRef = useRef<boolean>(autoBargeIn);
  autoBargeInRef.current = autoBargeIn;
  const activeSpokenLangRef = useRef<string>(activeSpokenLang);
  activeSpokenLangRef.current = activeSpokenLang;
  const isWhisperModeRef = useRef<boolean>(isWhisperHandsFreeMode);
  isWhisperModeRef.current = isWhisperHandsFreeMode;

  const speakerRef = useRef<StreamingVoiceSpeaker | null>(null);
  const recognitionRef = useRef<any>(null);
  const recognitionLangRef = useRef<string>('');
  const isRecRunningRef = useRef<boolean>(false);
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bufferedTranscriptRef = useRef<string>('');
  const isSubmittingTurnRef = useRef<boolean>(false);

  // Mémoire de reprise instantanée (« continue ce que tu étais en train de faire »)
  const interruptedRemainderRef = useRef<{ text: string; at: number } | null>(null);

  // Refs Silero VAD v5 + anti-écho & détection vocale instantanée (barge-in)
  const sileroSessionRef = useRef<SileroVadSession | null>(null);
  const sileroLoadingRef = useRef<boolean>(false);
  const sileroReadyRef = useRef<boolean>(false);
  const isTranscribingWhisperRef = useRef<boolean>(false);
  const sttFailedFallbackRef = useRef<boolean>(false);
  const speechStartedAtRef = useRef<number>(0);
  const aiFinishedSpeakingAtRef = useRef<number>(0);
  const thinkingStartedAtRef = useRef<number>(0);
  const currentSpokenPhraseRef = useRef<string>('');
  const latestAiCleanTextRef = useRef<string>('');
  const vadSpeechStartMsRef = useRef<number>(0);
  const lastBargeInAtRef = useRef<number>(0);

  // Refs pour l'analyseur micro temps réel (AudioContext + echoCancellation + VAD énergie secours mobile)
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRafRef = useRef<number | null>(null);
  const autoEnergyRecRef = useRef<MediaRecorder | null>(null);
  const autoEnergyChunksRef = useRef<Blob[]>([]);
  const autoEnergySpeechStartRef = useRef<number>(0);
  const autoEnergySilenceStartRef = useRef<number>(0);

  // Refs secours manuel MediaRecorder -> Cloudflare Whisper (si Silero VAD et VAD énergie indisponibles)
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  // Suivi strict du tour IA actif par ID (impossible de relire la réponse du tour précédent)
  const trackedAiMsgIdRef = useRef<string | null>(null);
  const baselineLastAiIdRef = useRef<string | null>(null);
  const waitingForAiReplyRef = useRef<boolean>(false);
  const hasFlushedTrackedMsgRef = useRef<boolean>(false);
  const lastSubmittedTranscriptRef = useRef<{ text: string; at: number }>({ text: '', at: 0 });

  // Synchroniser automatiquement avec la langue du menu StudyCloud si l'utilisateur n'a pas fixé une langue vocale spécifique
  useEffect(() => {
    if (!prefsRef.current.voiceLanguage) {
      const nextCode = menuLangCode === 'auto' ? 'fr' : menuLangCode;
      setActiveSpokenLang(nextCode);
      activeSpokenLangRef.current = nextCode;
      speakerRef.current?.setActiveLanguage(nextCode);
    }
  }, [menuLangCode]);

  // Charger les voix système/naturelles disponibles pour la langue parlée active
  const refreshVoices = useCallback(() => {
    const targetLang = activeSpokenLangRef.current || menuLangCode || 'fr';
    const list = getAvailableSpeechVoices(targetLang, prefsRef.current.showAllLanguages);
    setVoices(list);
    const savedForLang = prefsRef.current.voiceURIsByLang?.[targetLang];
    if (list.length > 0 && !savedForLang && !prefsRef.current.voiceURI) {
      const next: LiveVoicePreferences = {
        ...prefsRef.current,
        voiceURI: list[0].voiceURI,
        voiceURIsByLang: {
          ...prefsRef.current.voiceURIsByLang,
          [targetLang]: list[0].voiceURI,
        },
      };
      setPrefs(next);
      saveLiveVoicePreferences(next);
    }
  }, [menuLangCode]);

  useEffect(() => {
    refreshVoices();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const handler = () => refreshVoices();
      window.speechSynthesis.addEventListener?.('voiceschanged', handler);
      const t = setTimeout(refreshVoices, 400);
      return () => {
        clearTimeout(t);
        window.speechSynthesis.removeEventListener?.('voiceschanged', handler);
      };
    }
    return undefined;
  }, [refreshVoices, prefs.showAllLanguages, activeSpokenLang]);

  const updatePrefs = useCallback(
    (patch: Partial<LiveVoicePreferences>) => {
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
        speakerRef.current?.updateConfig(next, activeSpokenLangRef.current || menuLangCode || 'fr');
        return next;
      });
    },
    [menuLangCode]
  );

  // Applique une langue nouvellement détectée ou choisie (met à jour TTS + STT + voix)
  const applyActiveLanguage = useCallback(
    (nextLangCode: string, restartSttIfRunning = false) => {
      const normalized = normalizeVoiceLanguageCode(nextLangCode);
      if (!normalized || normalized === 'auto') return;
      if (normalized !== activeSpokenLangRef.current) {
        activeSpokenLangRef.current = normalized;
        setActiveSpokenLang(normalized);
        speakerRef.current?.setActiveLanguage(normalized);
        if (restartSttIfRunning && recognitionRef.current && isRecRunningRef.current) {
          try {
            recognitionRef.current.stop();
          } catch {}
        }
      }
    },
    []
  );

  // Interruption vocale immédiate (« Barge-in ») : mémorise le reste non prononcé puis coupe l'IA
  const triggerBargeIn = useCallback(
    (initialSpokenText?: string) => {
      const now = Date.now();
      if (now - lastBargeInAtRef.current < 320) return;
      lastBargeInAtRef.current = now;

      // Mémoriser les phrases non encore lues pour pouvoir dire « continue ce que tu étais en train de faire »
      const remaining = speakerRef.current?.getRemainingUnspokenText() || '';
      if (remaining.length >= 6) {
        interruptedRemainderRef.current = { text: remaining, at: now };
      }

      speakerRef.current?.stop(false);
      waitingForAiReplyRef.current = false;
      trackedAiMsgIdRef.current = null;
      hasFlushedTrackedMsgRef.current = true;
      currentSpokenPhraseRef.current = '';
      setCurrentSpokenPhrase('');

      if (isAiBusyRef.current) {
        onInterruptAi();
      }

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
    },
    [onInterruptAi]
  );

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

  // Envoi d'une phrase vocale captée vers CreationAgent (ou reprise instantanée 0 ms si « continue »)
  const submitSpokenPrompt = useCallback(
    (rawTranscript: string, whisperDetectedLang?: string | null) => {
      const cleaned = String(rawTranscript || '').trim();
      if (cleaned.length < 2 || isSubmittingTurnRef.current) return;

      // Anti-doublon strict si SpeechRecognition réémet la même phrase finale
      const now = Date.now();
      if (
        normalizeSpeechCompare(cleaned) === normalizeSpeechCompare(lastSubmittedTranscriptRef.current.text) &&
        now - lastSubmittedTranscriptRef.current.at < 2500
      ) {
        return;
      }
      lastSubmittedTranscriptRef.current = { text: cleaned, at: now };
      isSubmittingTurnRef.current = true;

      if (silenceTimerRef.current) {
        clearTimeout(silenceTimerRef.current);
        silenceTimerRef.current = null;
      }
      bufferedTranscriptRef.current = '';
      setInterimTranscript('');
      setLastUserUtterance(cleaned);
      setVoiceError(null);

      // REPRISE INSTANTANÉE (0 ms) : si l'utilisateur a interrompu l'IA et dit « continue ce que tu faisais »
      const savedRemainder = interruptedRemainderRef.current;
      if (
        savedRemainder &&
        now - savedRemainder.at < 90_000 &&
        savedRemainder.text.length >= 6 &&
        isResumeContinuationCommand(cleaned)
      ) {
        interruptedRemainderRef.current = null;
        if (!autoBargeInRef.current || !prefsRef.current.handsFree || isWhisperModeRef.current) {
          stopSpeechRecognitionOnly();
        }
        waitingForAiReplyRef.current = false;
        hasFlushedTrackedMsgRef.current = true;
        setPhase('speaking');
        phaseRef.current = 'speaking';
        speechStartedAtRef.current = Date.now();
        speakerRef.current?.speakRemainderNow(savedRemainder.text);
        setTimeout(() => {
          isSubmittingTurnRef.current = false;
        }, 350);
        return;
      }

      // Nouvelle question -> effacer l'éventuel reste interrompu précédent
      interruptedRemainderRef.current = null;

      // Adaptation automatique de la langue si l'utilisateur commence à parler dans une autre langue
      let turnLanguage = activeSpokenLangRef.current || menuLangCode || 'fr';
      if (prefsRef.current.autoDetectLanguage) {
        const textDetection = detectSpokenLanguage(cleaned, turnLanguage);
        if (textDetection.explicitRequest) {
          turnLanguage = textDetection.code;
          applyActiveLanguage(turnLanguage, false);
        } else if (whisperDetectedLang && whisperDetectedLang !== 'auto') {
          const wLang = normalizeVoiceLanguageCode(whisperDetectedLang);
          if (wLang && wLang !== 'auto') {
            turnLanguage = wLang;
            applyActiveLanguage(turnLanguage, false);
          }
        } else if (
          (textDetection.confidence === 'high' || textDetection.confidence === 'medium') &&
          textDetection.code !== turnLanguage
        ) {
          turnLanguage = textDetection.code;
          applyActiveLanguage(turnLanguage, false);
        }
      }

      setLatestAiDisplayText('');
      setCurrentSpokenPhrase('');
      currentSpokenPhraseRef.current = '';
      latestAiCleanTextRef.current = '';

      // Si on n'est pas en mode interruption continue, on coupe STT pendant la réponse
      if (!autoBargeInRef.current || !prefsRef.current.handsFree || isWhisperModeRef.current) {
        stopSpeechRecognitionOnly();
      }

      // Capturer l'ID exact du dernier message IA AVANT cet envoi
      const prevAiMsgs = messages.filter((m) => m.sender === 'ai');
      baselineLastAiIdRef.current = prevAiMsgs.length > 0 ? prevAiMsgs[prevAiMsgs.length - 1].id : null;
      trackedAiMsgIdRef.current = null;
      waitingForAiReplyRef.current = true;
      hasFlushedTrackedMsgRef.current = false;
      speakerRef.current?.setActiveLanguage(turnLanguage);
      speakerRef.current?.resetForNewTurn();

      thinkingStartedAtRef.current = Date.now();
      setPhase('thinking');
      phaseRef.current = 'thinking';

      const dispatchNow = () => {
        onSendVoiceMessage(cleaned, turnLanguage);
        setTimeout(() => {
          isSubmittingTurnRef.current = false;
        }, 400);
      };

      // Si une requête précédente tournait encore, l'annuler proprement puis envoyer sans collision
      if (isAiBusyRef.current) {
        onInterruptAi();
        setTimeout(dispatchNow, 150);
      } else {
        dispatchNow();
      }
    },
    [applyActiveLanguage, menuLangCode, messages, onInterruptAi, onSendVoiceMessage, stopSpeechRecognitionOnly]
  );

  // Ref toujours à jour pour le callback Silero VAD / VAD énergie `onSpeechEnd`
  const submitSpokenPromptRef = useRef(submitSpokenPrompt);
  submitSpokenPromptRef.current = submitSpokenPrompt;

  const stopSileroVad = useCallback(() => {
    sileroReadyRef.current = false;
    setSileroReady(false);
    sileroLoadingRef.current = false;
    if (sileroSessionRef.current) {
      const sess = sileroSessionRef.current;
      sileroSessionRef.current = null;
      void sess.destroy();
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

  const stopAudioMeter = useCallback(() => {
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
    vadSpeechStartMsRef.current = 0;
    setMicLevel(0);
  }, [stopAutoEnergyRecorder, stopSileroVad]);

  // Flux micro avec annulation d'écho + Silero VAD v5 neural local (barge-in + segmentation Whisper 99 langues)
  const startAudioMeter = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) return;

    const ensureSileroOnStream = async (stream: MediaStream) => {
      if (!prefsRef.current.useSileroVad || sileroSessionRef.current || sileroLoadingRef.current) {
        return;
      }
      sileroLoadingRef.current = true;
      const session = await createSileroVadSession({
        stream,
        positiveSpeechThreshold: 0.62,
        negativeSpeechThreshold: 0.35,
        redemptionMs: 760,
        minSpeechMs: 260,
        onProbability: (prob) => {
          if (!isOpenRef.current) return;
          if (prob > 0.2) {
            setMicLevel((prev) => Math.max(prev, Math.min(1, prob)));
          }
        },
        onSpeechRealStart: () => {
          if (!isOpenRef.current) return;
          // Déclencher le barge-in neuronal Silero VAD UNIQUEMENT quand l'audio IA passe par <audio>
          // (AEC matériel du navigateur actif -> 0 % de boucle d'écho sur haut-parleurs PC & smartphone !)
          if (
            !autoBargeInRef.current ||
            !prefsRef.current.handsFree ||
            !speakerRef.current?.isUsingBrowserAecAudio()
          ) {
            return;
          }
          const nowMs = Date.now();
          const canBargeSpeaking =
            phaseRef.current === 'speaking' && nowMs - speechStartedAtRef.current > 420;
          const canBargeThinking =
            phaseRef.current === 'thinking' && nowMs - thinkingStartedAtRef.current > 2400;
          if (canBargeSpeaking || canBargeThinking) {
            triggerBargeIn();
          }
        },
        onSpeechEnd: async (wavBlob, durationMs) => {
          if (!isOpenRef.current) return;
          // En mode Whisper mains libres (Smartphone Android/iOS, Firefox, Auto 99 langues, OU secours auto STT),
          // Silero VAD découpe et envoie automatiquement vers Cloudflare Whisper !
          if (!isWhisperModeRef.current && !sttFailedFallbackRef.current) return;
          if (phaseRef.current !== 'listening' || isTranscribingWhisperRef.current || durationMs < 240) {
            return;
          }
          // Délai court anti-réverbération haut-parleur (150 ms si AEC matériel, 480 ms sinon)
          const echoGuardMs = speakerRef.current?.isUsingBrowserAecAudio() ? 150 : 480;
          if (Date.now() - aiFinishedSpeakingAtRef.current < echoGuardMs) {
            return;
          }
          isTranscribingWhisperRef.current = true;
          setPhase('transcribing');
          phaseRef.current = 'transcribing';
          setVoiceError(null);
          try {
            const hint = prefsRef.current.voiceLanguage === 'auto' ? null : activeSpokenLangRef.current;
            const result = await transcribeAudioBlobWithCloudflare(wavBlob, hint);
            if (!isOpenRef.current) return;
            if (result.text && result.text.length >= 2) {
              // Filtre anti-écho sur l'intégralité de la réponse IA récente
              const aiWindow = `${currentSpokenPhraseRef.current} ${latestAiCleanTextRef.current}`;
              if (
                (Date.now() - speechStartedAtRef.current < 2500 ||
                  Date.now() - aiFinishedSpeakingAtRef.current < 2800) &&
                isLikelyAiSpeakerEcho(result.text, aiWindow)
              ) {
                setPhase('listening');
                phaseRef.current = 'listening';
              } else {
                submitSpokenPromptRef.current(result.text, result.detectedLanguage);
              }
            } else {
              setPhase('listening');
              phaseRef.current = 'listening';
            }
          } catch (err: any) {
            if (isOpenRef.current) {
              setVoiceError(err?.message || "Je n'ai pas bien entendu. Reprenez la parole.");
              setPhase('listening');
              phaseRef.current = 'listening';
            }
          } finally {
            isTranscribingWhisperRef.current = false;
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
        setSileroReady(true);
      }
    };

    if (mediaStreamRef.current) {
      if (audioCtxRef.current?.state === 'suspended') {
        void audioCtxRef.current.resume().catch(() => {});
      }
      void ensureSileroOnStream(mediaStreamRef.current);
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

      // Démarrer Silero VAD v5 en parallèle sur le même flux micro
      void ensureSileroOnStream(stream);

      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.6;
      source.connect(analyser);

      const timeData = new Uint8Array(analyser.frequencyBinCount);
      const freqData = new Uint8Array(analyser.frequencyBinCount);

      const pickMobileSafeMime = (): string => {
        if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
          return '';
        }
        const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
        for (const c of candidates) {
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
        const normalized = Math.min(1, rms * 4.5);
        setMicLevel(normalized);

        const nowPerf = performance.now();

        // Secours mains-libres universel (notamment smartphones anciens si Silero WASM ne charge pas) :
        // détecte automatiquement début/fin de parole par énergie micro + envoie vers Cloudflare Whisper !
        if (
          !sileroReadyRef.current &&
          !sileroLoadingRef.current &&
          (isWhisperModeRef.current || sttFailedFallbackRef.current) &&
          phaseRef.current === 'listening' &&
          !isTranscribingWhisperRef.current &&
          mediaStreamRef.current &&
          typeof MediaRecorder !== 'undefined'
        ) {
          const sinceAiEnd = Date.now() - aiFinishedSpeakingAtRef.current;
          if (sinceAiEnd > 500) {
            if (!autoEnergyRecRef.current) {
              if (rms > 0.045) {
                if (autoEnergySpeechStartRef.current === 0) {
                  autoEnergySpeechStartRef.current = nowPerf;
                } else if (nowPerf - autoEnergySpeechStartRef.current > 160) {
                  try {
                    const mime = pickMobileSafeMime();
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
                      if (!isOpenRef.current || phaseRef.current !== 'listening' || isTranscribingWhisperRef.current) {
                        return;
                      }
                      const blob = new Blob(chunks, { type: rec.mimeType || mime || 'audio/webm' });
                      if (blob.size < 1400) return;
                      isTranscribingWhisperRef.current = true;
                      setPhase('transcribing');
                      phaseRef.current = 'transcribing';
                      try {
                        const hint =
                          prefsRef.current.voiceLanguage === 'auto' ? null : activeSpokenLangRef.current;
                        const result = await transcribeAudioBlobWithCloudflare(blob, hint);
                        if (!isOpenRef.current) return;
                        if (result.text && result.text.length >= 2) {
                          submitSpokenPromptRef.current(result.text, result.detectedLanguage);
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
                        isTranscribingWhisperRef.current = false;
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
              // En cours d'enregistrement : envoyer dès 950 ms de silence ou 18 s max
              if (rms < 0.026) {
                if (autoEnergySilenceStartRef.current === 0) {
                  autoEnergySilenceStartRef.current = nowPerf;
                } else if (nowPerf - autoEnergySilenceStartRef.current > 950) {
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
        } else if (autoEnergyRecRef.current && phaseRef.current !== 'listening') {
          stopAutoEnergyRecorder();
        }

        // Secours spectral Web Audio pour barge-in UNIQUEMENT quand AEC matériel <audio> est actif
        if (
          !sileroReadyRef.current &&
          autoBargeInRef.current &&
          prefsRef.current.handsFree &&
          speakerRef.current?.isUsingBrowserAecAudio() &&
          phaseRef.current === 'speaking' &&
          Date.now() - speechStartedAtRef.current > 450
        ) {
          analyser.getByteFrequencyData(freqData);
          let voiceSum = 0;
          const startBin = 2;
          const endBin = Math.min(18, freqData.length - 1);
          for (let b = startBin; b <= endBin; b++) {
            voiceSum += freqData[b];
          }
          const avgVoiceBand = voiceSum / Math.max(1, endBin - startBin + 1) / 255;

          if (rms > 0.13 && avgVoiceBand > 0.28) {
            if (vadSpeechStartMsRef.current === 0) {
              vadSpeechStartMsRef.current = nowPerf;
            } else if (nowPerf - vadSpeechStartMsRef.current > 280) {
              vadSpeechStartMsRef.current = 0;
              triggerBargeIn();
            }
          } else {
            vadSpeechStartMsRef.current = 0;
          }
        } else {
          vadSpeechStartMsRef.current = 0;
        }

        analyserRafRef.current = requestAnimationFrame(tick);
      };
      analyserRafRef.current = requestAnimationFrame(tick);
    } catch {
      if (isWhisperModeRef.current) {
        setVoiceError("Autorisez l'accès au microphone dans votre navigateur pour parler à voix haute.");
        setPhase('idle');
        phaseRef.current = 'idle';
      }
    }
  }, [stopAutoEnergyRecorder, triggerBargeIn]);

  const stopAllMic = useCallback(() => {
    stopSpeechRecognitionOnly();
    stopAudioMeter();
  }, [stopAudioMeter, stopSpeechRecognitionOnly]);

  // Démarre (ou maintient active) l'écoute continue (Web Speech API 60+ langues OU Silero VAD + Whisper 99 langues)
  const ensureListeningActive = useCallback(
    (forceSwitchToListeningPhase = true) => {
      if (!isOpenRef.current) return;
      setVoiceError(null);

      void startAudioMeter();

      if (forceSwitchToListeningPhase) {
        speakerRef.current?.stop(false);
        setPhase('listening');
        phaseRef.current = 'listening';
      }

      // En mode Whisper mains libres (Auto 99 langues ou navigateur sans SpeechRecognition),
      // Silero VAD segmente automatiquement la parole sans lancer SpeechRecognition.
      if (isWhisperModeRef.current) {
        stopSpeechRecognitionOnly();
        return;
      }

      const desiredBcp47 = getBcp47ForLanguage(activeSpokenLangRef.current || menuLangCode || 'fr');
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
          if (!isOpenRef.current || isWhisperModeRef.current) return;

          let finalChunk = '';
          let interimChunk = '';
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const res = event.results[i];
            const text = String(res?.[0]?.transcript || '');
            if (res.isFinal) {
              finalChunk += text + ' ';
            } else {
              interimChunk += text;
            }
          }

          const freshlyHeard = `${finalChunk} ${interimChunk}`.trim();
          if (!freshlyHeard) return;

          // CAS 1 : L'IA est en train de parler ou de réfléchir -> vérifier si c'est une VRAIE interruption humaine !
          if (phaseRef.current === 'speaking' || phaseRef.current === 'thinking') {
            if (!autoBargeInRef.current || !prefsRef.current.handsFree) {
              return;
            }
            const nowMs = Date.now();
            if (phaseRef.current === 'thinking') {
              // Ignorer la ré-émission tardive (isFinal) de la phrase que l'utilisateur vient juste d'envoyer
              if (nowMs - thinkingStartedAtRef.current < 1800) {
                return;
              }
              const normHeard = normalizeSpeechCompare(freshlyHeard);
              const normLastSent = normalizeSpeechCompare(lastSubmittedTranscriptRef.current.text);
              if (
                normHeard &&
                normLastSent &&
                nowMs - lastSubmittedTranscriptRef.current.at < 5000 &&
                (normLastSent.includes(normHeard) || normHeard.includes(normLastSent))
              ) {
                return;
              }
            }
            const usingAec = Boolean(speakerRef.current?.isUsingBrowserAecAudio());
            if (phaseRef.current === 'speaking' && nowMs - speechStartedAtRef.current < (usingAec ? 260 : 480)) {
              return;
            }
            if (
              phaseRef.current === 'speaking' &&
              !isGenuineHumanBargeIn(
                freshlyHeard,
                latestAiCleanTextRef.current,
                currentSpokenPhraseRef.current,
                usingAec
              )
            ) {
              return;
            }

            triggerBargeIn(freshlyHeard);

            if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
            silenceTimerRef.current = setTimeout(() => {
              const toSend = bufferedTranscriptRef.current.trim();
              if (toSend.length >= 2 && phaseRef.current === 'listening') {
                submitSpokenPrompt(toSend);
              }
            }, 680);
            return;
          }

          // CAS 2 : En attente / pause -> ne pas déclencher d'envoi fantôme
          if (phaseRef.current !== 'listening') {
            return;
          }

          // Anti-écho résiduel après la fin de parole de l'IA (empêche l'IA de se répondre à elle-même)
          const sinceAiDone = Date.now() - aiFinishedSpeakingAtRef.current;
          const postSpeechGuardMs = speakerRef.current?.isUsingBrowserAecAudio() ? 150 : 420;
          if (sinceAiDone < postSpeechGuardMs) {
            return;
          }
          if (sinceAiDone < 2800) {
            const fullAiWindow = `${currentSpokenPhraseRef.current} ${latestAiCleanTextRef.current}`;
            if (isLikelyAiSpeakerEcho(freshlyHeard, fullAiWindow)) {
              return;
            }
          }

          if (finalChunk.trim()) {
            bufferedTranscriptRef.current = `${bufferedTranscriptRef.current} ${finalChunk}`.trim();
          }
          const combined = `${bufferedTranscriptRef.current} ${interimChunk}`.trim();
          setInterimTranscript(combined);

          if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
          if (combined.length >= 2) {
            // Envoi quasi instantané : 350 ms si la phrase est déjà finalisée par le navigateur, 550 ms sinon
            const waitMs = finalChunk.trim() ? 350 : 550;
            silenceTimerRef.current = setTimeout(() => {
              const toSend = `${bufferedTranscriptRef.current} ${interimChunk}`.trim();
              bufferedTranscriptRef.current = '';
              if (toSend.length >= 2 && phaseRef.current === 'listening') {
                submitSpokenPrompt(toSend);
              }
            }, waitMs);
          }
        };

        rec.onerror = (ev: any) => {
          const code = String(ev?.error || '');
          if (code === 'aborted' || code === 'no-speech') return;
          if (code === 'not-allowed' || code === 'service-not-allowed') {
            setVoiceError("Accès au microphone refusé. Autorisez le micro dans votre navigateur pour parler.");
            stopAllMic();
            setPhase('idle');
            return;
          }
          isRecRunningRef.current = false;
          // Si Web Speech API échoue (ex: conflit micro Android/mobile ou coupure réseau Google STT),
          // basculer automatiquement sur Silero VAD + Cloudflare Whisper pour ne jamais rester muet !
          if (code === 'audio-capture' || code === 'network' || code === 'language-not-supported') {
            sttFailedFallbackRef.current = true;
            stopSpeechRecognitionOnly();
          }
        };

        rec.onend = () => {
          isRecRunningRef.current = false;
          if (!isOpenRef.current || isWhisperModeRef.current) return;

          const leftover = bufferedTranscriptRef.current.trim();
          if (leftover.length >= 2 && phaseRef.current === 'listening' && !waitingForAiReplyRef.current) {
            bufferedTranscriptRef.current = '';
            submitSpokenPrompt(leftover);
            return;
          }

          const shouldStayAlive =
            phaseRef.current === 'listening' ||
            (prefsRef.current.handsFree &&
              autoBargeInRef.current &&
              (phaseRef.current === 'speaking' || phaseRef.current === 'thinking'));

          if (shouldStayAlive) {
            setTimeout(() => {
              if (!isOpenRef.current || isRecRunningRef.current || isWhisperModeRef.current) return;
              const nextBcp = getBcp47ForLanguage(activeSpokenLangRef.current || menuLangCode || 'fr');
              if (nextBcp !== recognitionLangRef.current) {
                ensureListeningActive(phaseRef.current === 'listening');
                return;
              }
              try {
                rec.start();
                isRecRunningRef.current = true;
              } catch {
                // Re-création propre au prochain cycle si le navigateur refuse le restart direct
              }
            }, 200);
          }
        };

        recognitionRef.current = rec;
        rec.start();
      } catch {
        setVoiceError("Impossible de démarrer le micro. Vérifiez les permissions du navigateur.");
        setPhase('idle');
      }
    },
    [
      menuLangCode,
      startAudioMeter,
      stopAllMic,
      stopSpeechRecognitionOnly,
      submitSpokenPrompt,
      triggerBargeIn,
    ]
  );

  // Re-synchroniser le mode d'écoute si l'utilisateur change de langue vocale (ex: passer en "Auto 99 langues" ou "Allemand")
  useEffect(() => {
    if (!isOpen) return;
    if (phaseRef.current === 'listening') {
      ensureListeningActive(true);
    }
  }, [isOpen, prefs.voiceLanguage, activeSpokenLang, ensureListeningActive]);

  // Activer / désactiver Silero VAD à chaud si l'utilisateur bascule l'interrupteur dans les réglages
  useEffect(() => {
    if (!isOpen) return;
    if (!prefs.useSileroVad) {
      stopSileroVad();
    } else if (mediaStreamRef.current && !sileroSessionRef.current) {
      void startAudioMeter();
    }
  }, [isOpen, prefs.useSileroVad, startAudioMeter, stopSileroVad]);

  // Secours manuel (uniquement si ni Web Speech API ni Silero VAD ne sont disponibles sur l'appareil)
  const toggleManualFallbackRecording = useCallback(async () => {
    if (isFallbackRecording && mediaRecorderRef.current) {
      try {
        mediaRecorderRef.current.stop();
      } catch {}
      setIsFallbackRecording(false);
      return;
    }

    setVoiceError(null);
    speakerRef.current?.stop(false);

    try {
      const stream =
        mediaStreamRef.current ||
        (await navigator.mediaDevices.getUserMedia({
          audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        }));
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];
      let preferredMime = '';
      if (typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function') {
        for (const c of ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus']) {
          if (MediaRecorder.isTypeSupported(c)) {
            preferredMime = c;
            break;
          }
        }
      }
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) audioChunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || preferredMime || 'audio/webm' });
        audioChunksRef.current = [];
        if (blob.size < 800) {
          setPhase('idle');
          phaseRef.current = 'idle';
          return;
        }
        setPhase('transcribing');
        phaseRef.current = 'transcribing';
        try {
          const hint = prefsRef.current.voiceLanguage === 'auto' ? null : activeSpokenLangRef.current;
          const result = await transcribeAudioBlobWithCloudflare(blob, hint);
          if (result.text) {
            submitSpokenPrompt(result.text, result.detectedLanguage);
          } else {
            setVoiceError("Je n'ai pas entendu clairement. Essayez à nouveau.");
            setPhase('idle');
            phaseRef.current = 'idle';
          }
        } catch (err: any) {
          setVoiceError(err?.message || "Erreur lors de la transcription vocale.");
          setPhase('idle');
          phaseRef.current = 'idle';
        }
      };

      recorder.start(250);
      setIsFallbackRecording(true);
      setPhase('listening');
      phaseRef.current = 'listening';
      void startAudioMeter();
    } catch {
      setVoiceError("Autorisez le microphone pour discuter à voix haute.");
      setPhase('idle');
    }
  }, [isFallbackRecording, startAudioMeter, submitSpokenPrompt]);

  // Initialiser le moteur vocal à l'ouverture et nettoyer intégralement à la fermeture
  useEffect(() => {
    if (!isOpen) {
      stopAllMic();
      if (mediaRecorderRef.current && isFallbackRecording) {
        try {
          mediaRecorderRef.current.stop();
        } catch {}
        setIsFallbackRecording(false);
      }
      speakerRef.current?.stop(false);
      speakerRef.current = null;
      waitingForAiReplyRef.current = false;
      trackedAiMsgIdRef.current = null;
      setPhase('idle');
      setInterimTranscript('');
      setVoiceError(null);
      setShowSettings(false);
      setShowTranscriptLog(false);
      return;
    }

    try {
      documentSpeechService.pause();
    } catch {}

    const initialLang =
      prefsRef.current.voiceLanguage && prefsRef.current.voiceLanguage !== 'auto'
        ? normalizeVoiceLanguageCode(prefsRef.current.voiceLanguage)
        : menuLangCode === 'auto'
        ? 'fr'
        : menuLangCode;
    activeSpokenLangRef.current = initialLang;
    setActiveSpokenLang(initialLang);

    const speaker = new StreamingVoiceSpeaker({
      prefs: prefsRef.current,
      language: initialLang,
      onSpeakingChange: (speaking, phrase) => {
        if (!isOpenRef.current) return;
        if (speaking) {
          if (phaseRef.current !== 'speaking') {
            speechStartedAtRef.current = Date.now();
          }
          setPhase('speaking');
          phaseRef.current = 'speaking';
          if (phrase) {
            currentSpokenPhraseRef.current = phrase;
            setCurrentSpokenPhrase(phrase);
          }
          if (prefsRef.current.handsFree && autoBargeInRef.current && !isWhisperModeRef.current) {
            ensureListeningActive(false);
          } else {
            stopSpeechRecognitionOnly();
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
        waitingForAiReplyRef.current = false;
        currentSpokenPhraseRef.current = '';
        setCurrentSpokenPhrase('');

        // CRITIQUE : sortir immédiatement de la phase 'speaking' avant le timer de réouverture micro,
        // sinon le bouton « Interrompre » reste bloqué et le micro ne se rouvre jamais tout seul !
        setPhase('idle');
        phaseRef.current = 'idle';

        if (prefsRef.current.handsFree && !isAiBusyRef.current) {
          const reopenDelayMs = usedAec ? 180 : 420;
          setTimeout(() => {
            if (isOpenRef.current && !waitingForAiReplyRef.current && phaseRef.current !== 'speaking') {
              ensureListeningActive(true);
            }
          }, reopenDelayMs);
        }
      },
    });
    speakerRef.current = speaker;

    const openTimer = setTimeout(() => {
      if (isOpenRef.current) {
        ensureListeningActive(true);
      }
    }, 220);

    return () => {
      clearTimeout(openTimer);
      stopAllMic();
      speaker.stop(false);
    };
  }, [isOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  // Lire en streaming phrase par phrase UNIQUEMENT le nouveau message IA créé pour CE tour
  useEffect(() => {
    if (!isOpen || !waitingForAiReplyRef.current) return;

    let targetAiMsg: LiveVoiceMessageSnapshot | undefined;
    if (trackedAiMsgIdRef.current) {
      targetAiMsg = messages.find((m) => m.id === trackedAiMsgIdRef.current);
    } else {
      const lastAi = [...messages].reverse().find((m) => m.sender === 'ai');
      if (lastAi && lastAi.id !== baselineLastAiIdRef.current) {
        targetAiMsg = lastAi;
        trackedAiMsgIdRef.current = lastAi.id;
      }
    }

    if (!targetAiMsg) return;

    if (targetAiMsg.isError) {
      if (!hasFlushedTrackedMsgRef.current) {
        hasFlushedTrackedMsgRef.current = true;
        waitingForAiReplyRef.current = false;
        setVoiceError("Connexion momentanément lente. Reprenez la parole quand vous voulez.");
        setPhase('idle');
        phaseRef.current = 'idle';
      }
      return;
    }

    const text = String(targetAiMsg.text || '');
    if (text) {
      setLatestAiDisplayText(text);
      latestAiCleanTextRef.current = cleanTextForOralSpeech(text, activeSpokenLangRef.current);

      // Si l'IA a adapté sa réponse vers une autre langue, synchroniser immédiatement l'indicateur et la voix active
      if (prefsRef.current.autoDetectLanguage && text.length >= 20) {
        const aiLang = detectSpokenLanguage(text.slice(0, 220), activeSpokenLangRef.current);
        if (aiLang.confidence === 'high' && aiLang.code !== activeSpokenLangRef.current) {
          applyActiveLanguage(aiLang.code, false);
        }
      }
    }

    const stillStreaming = Boolean(targetAiMsg.isStreaming) || isAiBusy;

    if (stillStreaming) {
      if (text) {
        speakerRef.current?.feedStreamingText(text);
      }
    } else if (!hasFlushedTrackedMsgRef.current) {
      hasFlushedTrackedMsgRef.current = true;
      if (text) {
        speakerRef.current?.flushFinal(text);
      } else {
        waitingForAiReplyRef.current = false;
        setPhase('idle');
      }
    }
  }, [isOpen, messages, isAiBusy, applyActiveLanguage]);

  // Bouton central : Parler / Envoyer / Interrompre immédiatement
  const handlePrimaryMicAction = () => {
    // Déverrouiller audio/TTS sur geste tactile mobile (iOS Safari / Android Chrome)
    unlockMobileVoiceAudio();
    if (audioCtxRef.current?.state === 'suspended') {
      void audioCtxRef.current.resume().catch(() => {});
    }

    if (phase === 'speaking' || phase === 'thinking' || phase === 'paused') {
      const wasSpeaking = phase === 'speaking';
      triggerBargeIn();
      if (wasSpeaking) {
        aiFinishedSpeakingAtRef.current = Date.now() - 400;
      }
      const resumeListen = () => {
        if (!isOpenRef.current) return;
        ensureListeningActive(true);
      };
      if (wasSpeaking) {
        setTimeout(resumeListen, 200);
      } else {
        resumeListen();
      }
      return;
    }

    if (phase === 'listening') {
      if (isFallbackRecording && mediaRecorderRef.current) {
        void toggleManualFallbackRecording();
        return;
      }
      if (autoEnergyRecRef.current && autoEnergyRecRef.current.state !== 'inactive') {
        try {
          autoEnergyRecRef.current.stop();
        } catch {}
        return;
      }
      const pendingText = (interimTranscript || bufferedTranscriptRef.current || '').trim();
      bufferedTranscriptRef.current = '';
      if (pendingText.length >= 2) {
        submitSpokenPrompt(pendingText);
      } else {
        stopSpeechRecognitionOnly();
        stopAutoEnergyRecorder();
        setPhase('idle');
        phaseRef.current = 'idle';
      }
      return;
    }

    ensureListeningActive(true);
  };

  const handleTogglePauseSpeech = () => {
    unlockMobileVoiceAudio();
    if (phase === 'speaking') {
      speakerRef.current?.pause();
      setPhase('paused');
      phaseRef.current = 'paused';
    } else if (phase === 'paused') {
      speakerRef.current?.resume();
      setPhase('speaking');
      phaseRef.current = 'speaking';
    }
  };

  const handleToggleMute = () => {
    const nextMuted = !prefs.muted;
    updatePrefs({ muted: nextMuted });
    if (nextMuted && (phase === 'speaking' || phase === 'paused')) {
      speakerRef.current?.stop(false);
      setPhase('idle');
      phaseRef.current = 'idle';
    }
  };

  const handleHangUp = () => {
    stopAllMic();
    speakerRef.current?.stop(false);
    waitingForAiReplyRef.current = false;
    setIsFullscreen(false);
    onClose();
  };

  const handleVoiceLanguageSelect = (val: string) => {
    if (val === 'auto') {
      updatePrefs({ voiceLanguage: 'auto', autoDetectLanguage: true });
      return;
    }
    if (val === '') {
      const target = menuLangCode === 'auto' ? 'fr' : menuLangCode;
      updatePrefs({ voiceLanguage: '' });
      applyActiveLanguage(target, true);
      return;
    }
    const normalized = normalizeVoiceLanguageCode(val);
    updatePrefs({ voiceLanguage: normalized });
    applyActiveLanguage(normalized, true);
  };

  const handleSelectVoiceUri = (uri: string) => {
    const langKey = activeSpokenLangRef.current || 'fr';
    updatePrefs({
      voiceURI: uri,
      voiceURIsByLang: {
        ...prefsRef.current.voiceURIsByLang,
        [langKey]: uri,
      },
    });
  };

  if (!isOpen) return null;

  const activeLangMeta = getVoiceLanguageMeta(activeSpokenLang);
  const menuLangMeta = getVoiceLanguageMeta(menuLangCode);
  const preferredUriForActiveLang = prefs.voiceURIsByLang?.[activeSpokenLang] || prefs.voiceURI;
  const activeVoiceObj =
    voices.find((v) => v.voiceURI === preferredUriForActiveLang) || voices[0] || null;
  const usingManualFallback = isFallbackRecording;

  const orbScale =
    phase === 'listening'
      ? 1 + Math.min(0.24, micLevel * 0.32)
      : phase === 'speaking'
      ? 1.06
      : phase === 'thinking'
      ? 1.03
      : 1;

  const statusMeta: Record<VoicePhase, { title: string; subtitle: string; ringColor: string; textColor: string }> = {
    idle: {
      title: 'Prêt à discuter',
      subtitle: usingManualFallback
        ? 'Appuyez sur le micro, parlez, puis appuyez pour envoyer.'
        : 'Appuyez sur le micro pour parler librement dans votre langue.',
      ringColor: 'border-slate-600/80',
      textColor: 'text-slate-300',
    },
    listening: {
      title: 'Je vous écoute',
      subtitle: usingManualFallback
        ? 'Enregistrement en cours… Appuyez pour envoyer.'
        : prefs.voiceLanguage === 'auto'
        ? 'Mode 99 langues actif — parlez dans n’importe quelle langue.'
        : 'Parlez naturellement, j’envoie dès que vous marquez une courte pause.',
      ringColor: 'border-sky-400/90',
      textColor: 'text-sky-300',
    },
    transcribing: {
      title: 'Écoute de votre voix',
      subtitle: 'Transcription multilingue en cours…',
      ringColor: 'border-amber-400/80',
      textColor: 'text-amber-300',
    },
    thinking: {
      title: assistantName,
      subtitle:
        aiActivityText && /document|fichier|création|qcm|fiche|carte|exercice/i.test(aiActivityText)
          ? aiActivityText
          : 'En ligne…',
      ringColor: 'border-sky-400/80',
      textColor: 'text-sky-200',
    },
    speaking: {
      title: `${assistantName} parle`,
      subtitle: autoBargeIn && !isMobileDevice
        ? 'Parlez librement pour l’interrompre, ou dites « continue » pour reprendre.'
        : 'Le micro se rouvre automatiquement dès la fin de sa phrase.',
      ringColor: 'border-emerald-400/90',
      textColor: 'text-emerald-300',
    },
    paused: {
      title: 'En pause',
      subtitle: 'Reprenez la lecture ou parlez directement.',
      ringColor: 'border-slate-500',
      textColor: 'text-slate-300',
    },
  };

  const currentStatus = statusMeta[phase];
  const recentExchanges = messages.slice(-6);

  return (
    <div
      className={`${
        isFullscreen
          ? 'fixed inset-0 z-[1300] h-[100dvh]'
          : 'max-sm:fixed max-sm:inset-0 max-sm:z-[1300] max-sm:h-[100dvh] sm:absolute sm:inset-0 sm:z-[90]'
      } bg-[#0B1120]/98 backdrop-blur-md text-slate-100 flex flex-col justify-between overflow-hidden transition-all duration-200`}
      role="dialog"
      aria-modal={isFullscreen || isMobileDevice}
      aria-label="Discussion vocale en direct"
      onTouchStart={() => unlockMobileVoiceAudio()}
    >
      {/* Barre supérieure compacte et claire */}
      <header className="flex items-center justify-between gap-2 px-4 sm:px-5 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 border-b border-slate-800/80 shrink-0">
        <div className="min-w-0 flex items-center gap-2 text-xs sm:text-sm">
          <span className="font-semibold text-white whitespace-nowrap shrink-0">{assistantName}</span>
          <span className="text-slate-600" aria-hidden="true">·</span>
          <span className="text-slate-400 truncate">
            {activeDocumentName ? activeDocumentName : 'Mode vocal'}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              setShowTranscriptLog((v) => !v);
              setShowSettings(false);
            }}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              showTranscriptLog
                ? 'bg-slate-800 text-white border border-slate-700'
                : 'text-slate-300 hover:text-white hover:bg-slate-800/60 border border-transparent'
            }`}
            title="Voir la transcription écrite"
          >
            <MessageSquareText className="w-3.5 h-3.5 shrink-0" />
            <span className={isFullscreen ? 'inline' : 'hidden xl:inline'}>Texte</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setShowSettings((v) => !v);
              setShowTranscriptLog(false);
              refreshVoices();
            }}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              showSettings
                ? 'bg-sky-500/15 text-sky-300 border border-sky-500/40'
                : 'text-slate-300 hover:text-white hover:bg-slate-800/60 border border-slate-800'
            }`}
            title="Choisir la langue, la voix et régler la vitesse"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
            <span>Voix</span>
          </button>

          {/* Bouton Zoom Plein écran / Réduire dans le chat */}
          <button
            type="button"
            onClick={() => setIsFullscreen((v) => !v)}
            className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800/80 transition-colors cursor-pointer shrink-0"
            title={isFullscreen ? 'Revenir dans le cadre du chat' : 'Agrandir en plein écran'}
            aria-label={isFullscreen ? 'Réduire dans le chat' : 'Agrandir en plein écran'}
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={handleHangUp}
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/80 transition-colors cursor-pointer shrink-0"
            aria-label="Fermer la discussion vocale"
            title="Fermer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Scène centrale acoustique + tiroirs internes */}
      <div className="flex-1 min-h-0 flex relative overflow-hidden">
        <main className="flex-1 flex flex-col items-center justify-center px-5 py-4 text-center overflow-y-auto">
          {/* Orbe acoustique proportionné (compact dans le chat, plus ample en plein écran) */}
          <div
            className={`relative flex items-center justify-center ${
              isFullscreen ? 'w-52 h-52 sm:w-60 sm:h-60 mb-6' : 'w-36 h-36 sm:w-44 sm:h-44 mb-4'
            } select-none`}
          >
            <div
              className={`absolute inset-0 rounded-full border ${currentStatus.ringColor} opacity-25 transition-transform duration-150 ease-out`}
              style={{ transform: `scale(${orbScale * 1.12})` }}
            />
            <div
              className={`absolute inset-3 rounded-full border ${currentStatus.ringColor} opacity-45 transition-transform duration-150 ease-out`}
              style={{ transform: `scale(${orbScale * 1.04})` }}
            />
            <button
              type="button"
              onClick={handlePrimaryMicAction}
              className={`relative ${
                isFullscreen ? 'w-36 h-36 sm:w-40 sm:h-40' : 'w-26 h-26 sm:w-32 sm:h-32'
              } rounded-full bg-[#131B2E] border-2 ${currentStatus.ringColor} shadow-[0_0_40px_rgba(14,165,233,0.12)] flex flex-col items-center justify-center gap-2 transition-transform duration-150 ease-out cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400`}
              style={{ transform: `scale(${orbScale})` }}
              aria-label={phase === 'listening' ? 'Envoyer ou arrêter le micro' : 'Parler maintenant'}
            >
              {phase === 'transcribing' ? (
                <Loader2 className="w-8 h-8 text-amber-300 animate-spin" />
              ) : phase === 'thinking' ? (
                <div className="flex items-center gap-1.5 h-9" aria-hidden="true">
                  {[0, 1, 2].map((idx) => (
                    <span
                      key={idx}
                      className="w-2.5 h-2.5 rounded-full bg-sky-400 animate-pulse"
                      style={{ animationDelay: `${idx * 140}ms` }}
                    />
                  ))}
                </div>
              ) : phase === 'speaking' ? (
                <div className="flex items-end gap-1.5 h-9" aria-hidden="true">
                  {[0.55, 0.95, 0.7, 1, 0.6].map((h, idx) => (
                    <span
                      key={idx}
                      className="w-1.5 rounded-full bg-emerald-400 animate-pulse"
                      style={{
                        height: `${Math.round(h * 32)}px`,
                        animationDelay: `${idx * 120}ms`,
                      }}
                    />
                  ))}
                </div>
              ) : phase === 'listening' ? (
                <div className="flex items-end gap-1.5 h-9" aria-hidden="true">
                  {[0.4, 0.85, 1, 0.75, 0.45].map((weight, idx) => {
                    const barScale = Math.max(0.25, Math.min(1, 0.28 + micLevel * weight * 1.1));
                    return (
                      <span
                        key={idx}
                        className="w-1.5 h-9 rounded-full bg-sky-400 origin-bottom transition-transform duration-75"
                        style={{ transform: `scaleY(${barScale})` }}
                      />
                    );
                  })}
                </div>
              ) : (
                <Mic className="w-8 h-8 text-slate-300" />
              )}
            </button>
          </div>

          <h2 className={`${isFullscreen ? 'text-xl sm:text-2xl' : 'text-lg sm:text-xl'} font-semibold tracking-tight ${currentStatus.textColor}`}>
            {currentStatus.title}
          </h2>
          <p className="mt-1 text-xs sm:text-sm text-slate-400 max-w-md leading-relaxed">
            {currentStatus.subtitle}
          </p>

          <div className="mt-2.5 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[11px] text-slate-400">
            <button
              type="button"
              onClick={() => {
                setShowSettings(true);
                setShowTranscriptLog(false);
                refreshVoices();
              }}
              className="inline-flex items-center gap-1 text-sky-300 hover:text-sky-200 cursor-pointer"
              title="Changer la langue ou la voix"
            >
              <Globe className="w-3 h-3 shrink-0" />
              <span>
                {prefs.voiceLanguage === 'auto'
                  ? `Auto (${activeLangMeta.nativeName})`
                  : activeLangMeta.nativeName}
              </span>
            </button>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span className="text-slate-500">Voix : {activeVoiceObj ? activeVoiceObj.name : 'Automatique'}</span>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span className="text-slate-500 tabular-nums">{prefs.rate.toFixed(2).replace(/\.00$/, '')}×</span>
            {sileroReady && (
              <>
                <span className="text-slate-600" aria-hidden="true">·</span>
                <span className="text-emerald-400/90">Silero VAD actif</span>
              </>
            )}
          </div>

          {/* Zone de sous-titres en direct */}
          <div className="mt-4 w-full max-w-xl min-h-[84px] flex flex-col items-center justify-start gap-2.5">
            {voiceError && (
              <div className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                <span>{voiceError}</span>
              </div>
            )}

            {(interimTranscript || lastUserUtterance) && (
              <div className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900/70 border border-slate-800 text-left">
                <div className="text-[11px] font-medium text-sky-400 mb-0.5">
                  {interimTranscript ? 'Vous dites…' : 'Vous'}
                </div>
                <p className="text-xs sm:text-sm text-slate-100 leading-relaxed line-clamp-3">
                  {interimTranscript || lastUserUtterance}
                </p>
              </div>
            )}

            {(currentSpokenPhrase || latestAiDisplayText) && (
              <div className="w-full px-3.5 py-2.5 rounded-xl bg-[#131B2E] border border-slate-800 text-left">
                <div className="text-[11px] font-medium text-emerald-400 mb-0.5">
                  {assistantName}
                </div>
                <p className="text-xs sm:text-sm text-slate-100 leading-relaxed line-clamp-3">
                  {currentSpokenPhrase || latestAiDisplayText}
                </p>
              </div>
            )}
          </div>
        </main>

        {/* Tiroir de choix de langue, voix & réglages */}
        {showSettings && (
          <aside
            className={`${
              isFullscreen ? 'w-full sm:w-[360px] absolute sm:relative inset-0 sm:inset-auto' : 'absolute inset-0'
            } bg-[#111827] border-l border-slate-800 p-5 overflow-y-auto shrink-0 flex flex-col gap-4 z-20`}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Langue et voix</h3>
              <button
                type="button"
                onClick={() => setShowSettings(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                aria-label="Fermer les réglages"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Sélecteur multilingue (Suivre le menu / Auto 99 langues / 23+ langues) */}
            <div className="space-y-1.5">
              <label htmlFor="live-voice-lang-select" className="text-xs font-medium text-slate-300 flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5 text-sky-400" />
                <span>Langue d’écoute et de réponse</span>
              </label>
              <select
                id="live-voice-lang-select"
                value={prefs.voiceLanguage}
                onChange={(e) => handleVoiceLanguageSelect(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs sm:text-sm text-white focus:outline-none focus:border-sky-400"
              >
                <option value="">Suivre le menu ({menuLangMeta.name})</option>
                <option value="auto">Automatique — 99 langues (Silero VAD + Whisper)</option>
                {VOICE_LANGUAGE_CATALOG.map((langItem) => (
                  <option key={langItem.code} value={langItem.code}>
                    {langItem.name} ({langItem.nativeName})
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                En mode Automatique, parlez librement en français, anglais, allemand, chinois, japonais, arabe ou espagnol sans rien régler.
              </p>
            </div>

            {/* Voix de synthèse pour la langue active */}
            <div className="space-y-2 pt-2 border-t border-slate-800">
              <div className="flex items-center justify-between">
                <label htmlFor="live-voice-select" className="text-xs font-medium text-slate-300">
                  Voix ({activeLangMeta.name} · {voices.length})
                </label>
                <button
                  type="button"
                  onClick={() => updatePrefs({ showAllLanguages: !prefs.showAllLanguages })}
                  className="text-xs text-sky-400 hover:text-sky-300 cursor-pointer"
                >
                  {prefs.showAllLanguages ? `${activeLangMeta.name} uniquement` : 'Toutes les voix'}
                </button>
              </div>

              {voices.length > 0 ? (
                <>
                  <select
                    id="live-voice-select"
                    value={activeVoiceObj?.voiceURI || ''}
                    onChange={(e) => handleSelectVoiceUri(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs sm:text-sm text-white focus:outline-none focus:border-sky-400"
                  >
                    {voices.map((v) => (
                      <option key={v.voiceURI} value={v.voiceURI}>
                        {v.name} — {v.lang}{v.isNatural ? ' (Naturelle)' : ''}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={() =>
                      previewSpeechVoice(
                        activeVoiceObj?.voiceURI || '',
                        prefs.rate,
                        prefs.pitch,
                        activeSpokenLang,
                        prefs.voiceURIsByLang
                      )
                    }
                    className="w-full py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <Volume2 className="w-3.5 h-3.5 text-sky-400" />
                    <span>Écouter un aperçu ({activeLangMeta.nativeName})</span>
                  </button>
                </>
              ) : (
                <p className="text-xs text-slate-400 leading-relaxed">
                  Votre appareil utilisera sa voix {activeLangMeta.name.toLowerCase()} par défaut.
                </p>
              )}
            </div>

            <div className="space-y-2">
              <div className="text-xs font-medium text-slate-300">Vitesse de parole</div>
              <div className="grid grid-cols-4 gap-1.5 p-1 bg-slate-900 rounded-lg border border-slate-800">
                {SPEED_PRESETS.map((preset) => {
                  const active = Math.abs(prefs.rate - preset.value) < 0.04;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => updatePrefs({ rate: preset.value })}
                      className={`py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer tabular-nums ${
                        active ? 'bg-sky-500 text-slate-950 font-semibold' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-medium text-slate-300">Tonalité</div>
              <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-900 rounded-lg border border-slate-800">
                {PITCH_PRESETS.map((preset) => {
                  const active = Math.abs(prefs.pitch - preset.value) < 0.05;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => updatePrefs({ pitch: preset.value })}
                      className={`py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                        active ? 'bg-sky-500 text-slate-950 font-semibold' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Adaptation automatique de la langue */}
            <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-800">
              <div>
                <div className="text-xs font-medium text-slate-200">Adaptation auto de la langue</div>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Bascule la voix et l’IA si vous commencez à parler une autre langue.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={prefs.autoDetectLanguage}
                onClick={() => updatePrefs({ autoDetectLanguage: !prefs.autoDetectLanguage })}
                className={`w-11 h-6 rounded-full transition-colors p-0.5 cursor-pointer shrink-0 ${
                  prefs.autoDetectLanguage ? 'bg-sky-500' : 'bg-slate-700'
                }`}
              >
                <span
                  className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                    prefs.autoDetectLanguage ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {/* Silero VAD neuronal local */}
            <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-800">
              <div>
                <div className="text-xs font-medium text-slate-200">Détection vocale Silero VAD</div>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Filtre les bruits ambiants localement (0 €) dans toutes les langues.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={prefs.useSileroVad}
                onClick={() => updatePrefs({ useSileroVad: !prefs.useSileroVad })}
                className={`w-11 h-6 rounded-full transition-colors p-0.5 cursor-pointer shrink-0 ${
                  prefs.useSileroVad ? 'bg-sky-500' : 'bg-slate-700'
                }`}
              >
                <span
                  className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                    prefs.useSileroVad ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-800">
              <div>
                <div className="text-xs font-medium text-slate-200">Interruption vocale naturelle</div>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Coupez la parole à l’IA simplement en parlant, et dites « continue » si vous voulez qu’elle reprenne.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={autoBargeIn}
                onClick={() => setAutoBargeIn((v) => !v)}
                className={`w-11 h-6 rounded-full transition-colors p-0.5 cursor-pointer shrink-0 ${
                  autoBargeIn ? 'bg-sky-500' : 'bg-slate-700'
                }`}
              >
                <span
                  className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                    autoBargeIn ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-800">
              <div>
                <div className="text-xs font-medium text-slate-200">Conversation mains libres</div>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Enchaîne automatiquement l’écoute après chaque réponse.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={prefs.handsFree}
                onClick={() => updatePrefs({ handsFree: !prefs.handsFree })}
                className={`w-11 h-6 rounded-full transition-colors p-0.5 cursor-pointer shrink-0 ${
                  prefs.handsFree ? 'bg-sky-500' : 'bg-slate-700'
                }`}
              >
                <span
                  className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                    prefs.handsFree ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="mt-auto pt-3 border-t border-slate-800 text-xs text-slate-400 leading-relaxed flex items-start gap-2">
              <Sparkles className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
              <span>
                Mode vocal mains libres PC &amp; smartphone (AEC matériel + Silero VAD local + Whisper Cloudflare 99 langues).
              </span>
            </div>
          </aside>
        )}

        {/* Tiroir historique écrit */}
        {showTranscriptLog && (
          <aside
            className={`${
              isFullscreen ? 'w-full sm:w-[380px] absolute sm:relative inset-0 sm:inset-auto' : 'absolute inset-0'
            } bg-[#111827] border-l border-slate-800 p-5 overflow-y-auto shrink-0 flex flex-col gap-3 z-20`}
          >
            <div className="flex items-center justify-between pb-2 border-b border-slate-800">
              <h3 className="text-sm font-semibold text-white">Échanges récents</h3>
              <button
                type="button"
                onClick={() => setShowTranscriptLog(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                aria-label="Fermer la transcription"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {recentExchanges.length === 0 ? (
              <p className="text-xs text-slate-400 py-6 text-center">
                Vos échanges vocaux apparaîtront ici et resteront enregistrés dans la discussion.
              </p>
            ) : (
              recentExchanges.map((msg) => (
                <div
                  key={msg.id}
                  className={`p-3 rounded-xl text-xs leading-relaxed border ${
                    msg.sender === 'user'
                      ? 'bg-sky-500/10 border-sky-500/25 text-slate-100'
                      : 'bg-slate-900/90 border-slate-800 text-slate-200'
                  }`}
                >
                  <div className="font-semibold mb-1 text-[11px] text-slate-400">
                    {msg.sender === 'user' ? 'Vous' : assistantName}
                  </div>
                  <p className="whitespace-pre-wrap">{msg.text}</p>
                </div>
              ))
            )}
          </aside>
        )}
      </div>

      {/* Barre de contrôles principale */}
      <footer className="px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-slate-800/80 bg-[#0B1120] shrink-0">
        <div className="max-w-md mx-auto flex items-center justify-center gap-3 sm:gap-5">
          <button
            type="button"
            onClick={handleToggleMute}
            className={`w-11 h-11 rounded-full flex items-center justify-center border transition-colors cursor-pointer shrink-0 ${
              prefs.muted
                ? 'bg-slate-800 border-slate-700 text-slate-400'
                : 'bg-slate-900 border-slate-700 text-slate-200 hover:bg-slate-800'
            }`}
            title={prefs.muted ? 'Réactiver la voix de l’IA' : 'Couper la voix de l’IA'}
            aria-label={prefs.muted ? 'Réactiver la voix' : 'Couper la voix'}
          >
            {prefs.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>

          {(phase === 'speaking' || phase === 'paused') && (
            <button
              type="button"
              onClick={handleTogglePauseSpeech}
              className="w-11 h-11 rounded-full flex items-center justify-center bg-slate-900 border border-slate-700 text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
              title={phase === 'paused' ? 'Reprendre' : 'Mettre en pause'}
              aria-label={phase === 'paused' ? 'Reprendre' : 'Pause'}
            >
              {phase === 'paused' ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
            </button>
          )}

          <button
            type="button"
            onClick={handlePrimaryMicAction}
            className={`h-12 px-5 rounded-full flex items-center justify-center gap-2 font-semibold text-xs sm:text-sm transition-all active:scale-95 cursor-pointer whitespace-nowrap shrink-0 ${
              phase === 'listening'
                ? 'bg-sky-400 hover:bg-sky-300 text-slate-950 shadow-[0_0_20px_rgba(56,189,248,0.3)]'
                : phase === 'speaking' || phase === 'thinking'
                ? 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                : 'bg-white hover:bg-slate-100 text-slate-950'
            }`}
          >
            {phase === 'listening' ? (
              <>
                {usingManualFallback ? <Square className="w-3.5 h-3.5 fill-current" /> : <Mic className="w-4 h-4" />}
                <span>{usingManualFallback ? 'Terminer' : 'Envoyer'}</span>
              </>
            ) : phase === 'speaking' || phase === 'thinking' ? (
              <>
                <Mic className="w-4 h-4" />
                <span>Interrompre</span>
              </>
            ) : (
              <>
                <MicOff className="w-4 h-4" />
                <span>Parler</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleHangUp}
            className="w-11 h-11 rounded-full flex items-center justify-center bg-rose-600 hover:bg-rose-500 text-white transition-colors cursor-pointer shrink-0"
            title="Quitter la discussion vocale"
            aria-label="Raccrocher"
          >
            <PhoneOff className="w-4 h-4" />
          </button>
        </div>
      </footer>
    </div>
  );
};

export default LiveVoiceOverlay;
