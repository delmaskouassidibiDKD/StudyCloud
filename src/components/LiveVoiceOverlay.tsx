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
} from 'lucide-react';
import {
  StreamingVoiceSpeaker,
  cleanTextForOralSpeech,
  getAvailableSpeechVoices,
  loadLiveVoicePreferences,
  saveLiveVoicePreferences,
  previewSpeechVoice,
  isNativeSpeechRecognitionSupported,
  transcribeAudioBlobWithCloudflare,
  type LiveVoicePreferences,
  type VoiceOptionInfo,
} from '../services/liveVoiceEngine';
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
  onSendVoiceMessage: (transcript: string) => void;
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

function normalizeSpeechCompare(input: string): string {
  return String(input || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Filtre anti-écho : vérifie si le texte capté par le micro pendant que l'IA parle
 * provient simplement du haut-parleur (écho de la phrase IA) ou bien d'une vraie
 * interruption humaine.
 */
function isLikelyAiSpeakerEcho(heard: string, aiSpokenWindow: string): boolean {
  const normHeard = normalizeSpeechCompare(heard);
  if (!normHeard || normHeard.length < 2) return true;
  const normAi = normalizeSpeechCompare(aiSpokenWindow);
  if (!normAi) return false;

  // Mots d'interruption explicites : toujours traités comme une vraie interruption humaine !
  if (/^(stop|attends|attend|arrete|silence|non|oui|ok|eh|hey|excuse|pardon|minute|attendez)\b/.test(normHeard)) {
    return false;
  }

  if (normHeard.length >= 4 && normAi.includes(normHeard)) {
    return true;
  }

  const heardWords = normHeard.split(' ').filter((w) => w.length >= 3);
  if (heardWords.length === 0) return false;
  const aiWordsSet = new Set(normAi.split(' ').filter((w) => w.length >= 3));
  let matched = 0;
  for (const w of heardWords) {
    if (aiWordsSet.has(w)) matched++;
  }
  return matched / heardWords.length >= 0.65;
}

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
  const [autoBargeIn, setAutoBargeIn] = useState(true);

  const [phase, setPhase] = useState<VoicePhase>('idle');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [lastUserUtterance, setLastUserUtterance] = useState('');
  const [currentSpokenPhrase, setCurrentSpokenPhrase] = useState('');
  const [latestAiDisplayText, setLatestAiDisplayText] = useState('');
  const [micLevel, setMicLevel] = useState(0);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [isFallbackRecording, setIsFallbackRecording] = useState(false);

  const nativeSttSupported = isNativeSpeechRecognitionSupported();

  // Refs synchronisées pour éviter les closures obsolètes dans les callbacks audio/STT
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

  const speakerRef = useRef<StreamingVoiceSpeaker | null>(null);
  const recognitionRef = useRef<any>(null);
  const isRecRunningRef = useRef<boolean>(false);
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bufferedTranscriptRef = useRef<string>('');
  const isSubmittingTurnRef = useRef<boolean>(false);

  // Refs anti-écho & détection vocale instantanée (barge-in)
  const speechStartedAtRef = useRef<number>(0);
  const currentSpokenPhraseRef = useRef<string>('');
  const latestAiCleanTextRef = useRef<string>('');
  const vadSpeechStartMsRef = useRef<number>(0);
  const lastBargeInAtRef = useRef<number>(0);

  // Refs pour l'analyseur micro temps réel (AudioContext + echoCancellation)
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRafRef = useRef<number | null>(null);

  // Refs secours MediaRecorder -> Cloudflare Whisper
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  // Suivi strict du tour IA actif par ID (impossible de relire la réponse du tour précédent)
  const trackedAiMsgIdRef = useRef<string | null>(null);
  const baselineLastAiIdRef = useRef<string | null>(null);
  const waitingForAiReplyRef = useRef<boolean>(false);
  const hasFlushedTrackedMsgRef = useRef<boolean>(false);
  const lastSubmittedTranscriptRef = useRef<{ text: string; at: number }>({ text: '', at: 0 });

  // Charger les voix système/naturelles disponibles
  const refreshVoices = useCallback(() => {
    const list = getAvailableSpeechVoices(language || 'fr', prefsRef.current.showAllLanguages);
    setVoices(list);
    if (list.length > 0 && !prefsRef.current.voiceURI) {
      const next = { ...prefsRef.current, voiceURI: list[0].voiceURI };
      setPrefs(next);
      saveLiveVoicePreferences(next);
    }
  }, [language]);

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
  }, [refreshVoices, prefs.showAllLanguages]);

  const updatePrefs = useCallback(
    (patch: Partial<LiveVoicePreferences>) => {
      setPrefs((prev) => {
        const next = { ...prev, ...patch };
        prefsRef.current = next;
        saveLiveVoicePreferences(next);
        speakerRef.current?.updateConfig(next, language || 'fr');
        return next;
      });
    },
    [language]
  );

  // Interruption vocale immédiate (« Barge-in ») : coupe l'IA instantanément pour écouter l'utilisateur
  const triggerBargeIn = useCallback(
    (initialSpokenText?: string) => {
      const now = Date.now();
      if (now - lastBargeInAtRef.current < 350) return;
      lastBargeInAtRef.current = now;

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

  const stopAudioMeter = useCallback(() => {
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
  }, []);

  // Flux micro avec annulation d'écho + détection d'énergie vocale humaine (barge-in ultra-rapide)
  const startAudioMeter = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) return;
    if (mediaStreamRef.current) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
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
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.6;
      source.connect(analyser);

      const timeData = new Uint8Array(analyser.frequencyBinCount);
      const freqData = new Uint8Array(analyser.frequencyBinCount);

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

        // Détection vocale humaine directe (bande 300Hz–3200Hz) pour interrompre l'IA dès que l'utilisateur parle
        if (
          autoBargeInRef.current &&
          prefsRef.current.handsFree &&
          phaseRef.current === 'speaking' &&
          Date.now() - speechStartedAtRef.current > 500
        ) {
          analyser.getByteFrequencyData(freqData);
          // Avec sampleRate ~48kHz et fftSize 256 -> ~187Hz par bin ; bins 2..17 ≈ 370Hz..3200Hz
          let voiceSum = 0;
          const startBin = 2;
          const endBin = Math.min(18, freqData.length - 1);
          for (let b = startBin; b <= endBin; b++) {
            voiceSum += freqData[b];
          }
          const avgVoiceBand = voiceSum / Math.max(1, endBin - startBin + 1) / 255;

          if (rms > 0.13 && avgVoiceBand > 0.28) {
            if (vadSpeechStartMsRef.current === 0) {
              vadSpeechStartMsRef.current = performance.now();
            } else if (performance.now() - vadSpeechStartMsRef.current > 320) {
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
      // Silencieux si l'AudioContext ou le flux est indisponible
    }
  }, [triggerBargeIn]);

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

  const stopAllMic = useCallback(() => {
    stopSpeechRecognitionOnly();
    stopAudioMeter();
  }, [stopAudioMeter, stopSpeechRecognitionOnly]);

  // Envoi d'une phrase vocale captée vers le cerveau CreationAgent (sans doublon ni chevauchement)
  const submitSpokenPrompt = useCallback(
    (rawTranscript: string) => {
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
      setLatestAiDisplayText('');
      setCurrentSpokenPhrase('');
      currentSpokenPhraseRef.current = '';
      latestAiCleanTextRef.current = '';
      setVoiceError(null);

      // Si on n'est pas en mode interruption continue, on coupe STT pendant la réponse
      if (!autoBargeInRef.current || !prefsRef.current.handsFree) {
        stopSpeechRecognitionOnly();
      }

      // Capturer l'ID exact du dernier message IA AVANT cet envoi
      const prevAiMsgs = messages.filter((m) => m.sender === 'ai');
      baselineLastAiIdRef.current = prevAiMsgs.length > 0 ? prevAiMsgs[prevAiMsgs.length - 1].id : null;
      trackedAiMsgIdRef.current = null;
      waitingForAiReplyRef.current = true;
      hasFlushedTrackedMsgRef.current = false;
      speakerRef.current?.resetForNewTurn();

      setPhase('thinking');
      phaseRef.current = 'thinking';

      const dispatchNow = () => {
        onSendVoiceMessage(cleaned);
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
    [messages, onInterruptAi, onSendVoiceMessage, stopSpeechRecognitionOnly]
  );

  // Démarre (ou maintient active) la reconnaissance vocale continue avec barge-in anti-écho
  const ensureListeningActive = useCallback(
    (forceSwitchToListeningPhase = true) => {
      if (!isOpenRef.current) return;
      setVoiceError(null);

      if (!nativeSttSupported) {
        if (forceSwitchToListeningPhase) setPhase('idle');
        return;
      }

      void startAudioMeter();

      if (forceSwitchToListeningPhase) {
        speakerRef.current?.stop(false);
        setPhase('listening');
        phaseRef.current = 'listening';
      }

      if (isRecRunningRef.current && recognitionRef.current) {
        return;
      }

      stopSpeechRecognitionOnly();
      bufferedTranscriptRef.current = '';

      const w = window as any;
      const SpeechRec = w.SpeechRecognition || w.webkitSpeechRecognition;
      if (!SpeechRec) return;

      try {
        const rec = new SpeechRec();
        rec.lang = (language || 'fr').startsWith('en') ? 'en-US' : 'fr-FR';
        rec.continuous = true;
        rec.interimResults = true;
        rec.maxAlternatives = 1;

        rec.onstart = () => {
          if (!isOpenRef.current) return;
          isRecRunningRef.current = true;
          setVoiceError(null);
        };

        rec.onresult = (event: any) => {
          if (!isOpenRef.current) return;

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
            if (phaseRef.current === 'speaking' && Date.now() - speechStartedAtRef.current < 380) {
              return;
            }
            const aiEchoWindow = `${currentSpokenPhraseRef.current} ${latestAiCleanTextRef.current.slice(-220)}`;
            if (phaseRef.current === 'speaking' && isLikelyAiSpeakerEcho(freshlyHeard, aiEchoWindow)) {
              return;
            }
            // Vraie voix humaine détectée : couper l'IA immédiatement et garder ce que l'utilisateur vient de dire !
            triggerBargeIn(freshlyHeard);

            if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
            silenceTimerRef.current = setTimeout(() => {
              const toSend = bufferedTranscriptRef.current.trim();
              if (toSend.length >= 2 && phaseRef.current === 'listening') {
                submitSpokenPrompt(toSend);
              }
            }, 950);
            return;
          }

          // CAS 2 : En attente / pause -> ne pas déclencher d'envoi fantôme
          if (phaseRef.current !== 'listening') {
            return;
          }

          if (finalChunk.trim()) {
            bufferedTranscriptRef.current = `${bufferedTranscriptRef.current} ${finalChunk}`.trim();
          }
          const combined = `${bufferedTranscriptRef.current} ${interimChunk}`.trim();
          setInterimTranscript(combined);

          // Pause naturelle courte (950 ms) : fluide comme une vraie conversation orale
          if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
          if (combined.length >= 2) {
            silenceTimerRef.current = setTimeout(() => {
              const toSend = `${bufferedTranscriptRef.current} ${interimChunk}`.trim();
              bufferedTranscriptRef.current = '';
              if (toSend.length >= 2 && phaseRef.current === 'listening') {
                submitSpokenPrompt(toSend);
              }
            }, 950);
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
        };

        rec.onend = () => {
          isRecRunningRef.current = false;
          if (!isOpenRef.current) return;

          const leftover = bufferedTranscriptRef.current.trim();
          if (leftover.length >= 2 && phaseRef.current === 'listening' && !waitingForAiReplyRef.current) {
            bufferedTranscriptRef.current = '';
            submitSpokenPrompt(leftover);
            return;
          }

          // Maintenir l'écoute continue en mode mains libres (y compris pour le barge-in pendant speaking)
          const shouldStayAlive =
            phaseRef.current === 'listening' ||
            (prefsRef.current.handsFree &&
              autoBargeInRef.current &&
              (phaseRef.current === 'speaking' || phaseRef.current === 'thinking'));

          if (shouldStayAlive) {
            setTimeout(() => {
              if (!isOpenRef.current || isRecRunningRef.current) return;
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
      language,
      nativeSttSupported,
      startAudioMeter,
      stopAllMic,
      stopSpeechRecognitionOnly,
      submitSpokenPrompt,
      triggerBargeIn,
    ]
  );

  // Mode secours universel (Firefox / navigateurs sans SpeechRecognition) : MediaRecorder -> Whisper
  const toggleFallbackRecording = useCallback(async () => {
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
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) audioChunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        stopAudioMeter();
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        audioChunksRef.current = [];
        if (blob.size < 800) {
          setPhase('idle');
          return;
        }
        setPhase('transcribing');
        try {
          const text = await transcribeAudioBlobWithCloudflare(blob);
          if (text) {
            submitSpokenPrompt(text);
          } else {
            setVoiceError("Je n'ai pas entendu clairement. Essayez à nouveau.");
            setPhase('idle');
          }
        } catch (err: any) {
          setVoiceError(err?.message || "Erreur lors de la transcription vocale.");
          setPhase('idle');
        }
      };

      recorder.start();
      setIsFallbackRecording(true);
      setPhase('listening');
      void startAudioMeter();
    } catch {
      setVoiceError("Autorisez le microphone pour discuter à voix haute.");
      setPhase('idle');
    }
  }, [isFallbackRecording, startAudioMeter, stopAudioMeter, submitSpokenPrompt]);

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

    const speaker = new StreamingVoiceSpeaker({
      prefs: prefsRef.current,
      language: language || 'fr',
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
          // Garder l'écoute anti-écho active pendant la parole IA pour permettre l'interruption naturelle !
          if (prefsRef.current.handsFree && autoBargeInRef.current && nativeSttSupported) {
            ensureListeningActive(false);
          }
        }
      },
      onAllFinished: () => {
        if (!isOpenRef.current) return;
        waitingForAiReplyRef.current = false;
        currentSpokenPhraseRef.current = '';
        setCurrentSpokenPhrase('');
        if (prefsRef.current.handsFree && nativeSttSupported && !isAiBusyRef.current) {
          setTimeout(() => {
            if (isOpenRef.current && !waitingForAiReplyRef.current) {
              ensureListeningActive(true);
            }
          }, 260);
        } else {
          setPhase('idle');
          phaseRef.current = 'idle';
        }
      },
    });
    speakerRef.current = speaker;

    const openTimer = setTimeout(() => {
      if (isOpenRef.current && nativeSttSupported) {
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

    // Ne jamais lire un message d'erreur technique brut à voix haute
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
      latestAiCleanTextRef.current = cleanTextForOralSpeech(text);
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
  }, [isOpen, messages, isAiBusy]);

  // Bouton central : Parler / Envoyer / Interrompre immédiatement
  const handlePrimaryMicAction = () => {
    if (phase === 'speaking' || phase === 'thinking' || phase === 'paused') {
      triggerBargeIn();
      if (nativeSttSupported) {
        ensureListeningActive(true);
      } else {
        void toggleFallbackRecording();
      }
      return;
    }

    if (phase === 'listening') {
      if (!nativeSttSupported) {
        void toggleFallbackRecording();
        return;
      }
      const pendingText = (interimTranscript || bufferedTranscriptRef.current || '').trim();
      bufferedTranscriptRef.current = '';
      if (pendingText.length >= 2) {
        submitSpokenPrompt(pendingText);
      } else {
        stopSpeechRecognitionOnly();
        setPhase('idle');
        phaseRef.current = 'idle';
      }
      return;
    }

    if (nativeSttSupported) {
      ensureListeningActive(true);
    } else {
      void toggleFallbackRecording();
    }
  };

  const handleTogglePauseSpeech = () => {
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

  if (!isOpen) return null;

  const activeVoiceObj = voices.find((v) => v.voiceURI === prefs.voiceURI) || voices[0] || null;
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
      subtitle: nativeSttSupported
        ? 'Appuyez sur le micro pour parler librement.'
        : 'Appuyez sur le micro, parlez, puis appuyez pour envoyer.',
      ringColor: 'border-slate-600/80',
      textColor: 'text-slate-300',
    },
    listening: {
      title: 'Je vous écoute',
      subtitle: nativeSttSupported
        ? 'Parlez naturellement, j’envoie dès que vous marquez une courte pause.'
        : 'Enregistrement en cours… Appuyez pour envoyer.',
      ringColor: 'border-sky-400/90',
      textColor: 'text-sky-300',
    },
    transcribing: {
      title: 'Écoute de votre voix',
      subtitle: 'Transcription rapide en cours…',
      ringColor: 'border-amber-400/80',
      textColor: 'text-amber-300',
    },
    thinking: {
      title: 'Un instant…',
      subtitle: aiActivityText || 'Je prépare ma réponse…',
      ringColor: 'border-amber-400/90',
      textColor: 'text-amber-300',
    },
    speaking: {
      title: `${assistantName} parle`,
      subtitle: autoBargeIn
        ? 'Parlez simplement pour l’interrompre à tout moment.'
        : 'Appuyez sur le micro pour reprendre la parole.',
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
        isFullscreen ? 'fixed inset-0 z-[1300]' : 'absolute inset-0 z-[90]'
      } bg-[#0B1120]/98 backdrop-blur-md text-slate-100 flex flex-col justify-between overflow-hidden transition-all duration-200`}
      role="dialog"
      aria-modal={isFullscreen}
      aria-label="Discussion vocale en direct"
    >
      {/* Barre supérieure compacte et claire */}
      <header className="flex items-center justify-between gap-2 px-4 sm:px-5 py-3 border-b border-slate-800/80 shrink-0">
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
            title="Choisir la voix et régler la vitesse"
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
              {phase === 'thinking' || phase === 'transcribing' ? (
                <Loader2 className="w-8 h-8 text-amber-300 animate-spin" />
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

          <div className="mt-2.5 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[11px] text-slate-500">
            <span>Voix : {activeVoiceObj ? activeVoiceObj.name : 'Automatique'}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{prefs.rate.toFixed(2).replace(/\.00$/, '')}×</span>
            <span aria-hidden="true">·</span>
            <span>{autoBargeIn ? 'Interruption vocale active' : 'Interruption manuelle'}</span>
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

        {/* Tiroir de choix de voix & réglages */}
        {showSettings && (
          <aside
            className={`${
              isFullscreen ? 'w-full sm:w-[360px] absolute sm:relative inset-0 sm:inset-auto' : 'absolute inset-0'
            } bg-[#111827] border-l border-slate-800 p-5 overflow-y-auto shrink-0 flex flex-col gap-4 z-20`}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Réglages de la voix</h3>
              <button
                type="button"
                onClick={() => setShowSettings(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                aria-label="Fermer les réglages"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label htmlFor="live-voice-select" className="text-xs font-medium text-slate-300">
                  Choisir une voix ({voices.length})
                </label>
                <button
                  type="button"
                  onClick={() => updatePrefs({ showAllLanguages: !prefs.showAllLanguages })}
                  className="text-xs text-sky-400 hover:text-sky-300 cursor-pointer"
                >
                  {prefs.showAllLanguages ? 'Français uniquement' : 'Toutes les langues'}
                </button>
              </div>

              {voices.length > 0 ? (
                <>
                  <select
                    id="live-voice-select"
                    value={prefs.voiceURI || voices[0]?.voiceURI || ''}
                    onChange={(e) => updatePrefs({ voiceURI: e.target.value })}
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
                        prefs.voiceURI || voices[0]?.voiceURI || '',
                        prefs.rate,
                        prefs.pitch,
                        language || 'fr'
                      )
                    }
                    className="w-full py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <Volume2 className="w-3.5 h-3.5 text-sky-400" />
                    <span>Écouter un aperçu de cette voix</span>
                  </button>
                </>
              ) : (
                <p className="text-xs text-slate-400 leading-relaxed">
                  Votre navigateur utilisera sa voix française par défaut.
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

            <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-800">
              <div>
                <div className="text-xs font-medium text-slate-200">Interruption vocale automatique</div>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  L’IA s’arrête immédiatement dès que vous commencez à parler.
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
                Mode Vocal Standard gratuit (voix de votre appareil). Les voix IA Studio Premium seront bientôt proposées en option.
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
      <footer className="px-4 py-4 border-t border-slate-800/80 bg-[#0B1120] shrink-0">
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
                {nativeSttSupported ? <Mic className="w-4 h-4" /> : <Square className="w-3.5 h-3.5 fill-current" />}
                <span>{nativeSttSupported ? 'Envoyer' : 'Terminer'}</span>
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
