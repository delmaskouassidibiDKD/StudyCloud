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
  Sparkles,
  AlertCircle,
  Loader2,
  Square,
  Maximize2,
  Minimize2,
  Globe,
  Headphones,
} from 'lucide-react';
import { useVoiceAgent } from 'agents/voice/react';
import {
  StreamingVoiceSpeaker,
  VOICE_LANGUAGE_CATALOG,
  cleanTextForOralSpeech,
  getAvailableSpeechVoices,
  getVoiceLanguageMeta,
  loadLiveVoicePreferences,
  normalizeVoiceLanguageCode,
  previewSpeechVoice,
  saveLiveVoicePreferences,
  unlockMobileVoiceAudio,
  type LiveVoicePreferences,
  type VoiceOptionInfo,
} from '../services/liveVoiceEngine';
import { documentSpeechService } from '../services/documentSpeechService';
import { getStudyCloudSessionToken, SANDBOX_WORKER_URL } from './dkd-studio/sandboxClient';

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
  language: string;
  messages: LiveVoiceMessageSnapshot[];
  isAiBusy: boolean;
  aiActivityText?: string;
  onSendVoiceMessage: (transcript: string, detectedLanguage?: string) => void;
  onInterruptAi: () => void;
  onSyncVoiceTurn?: (role: 'user' | 'ai', text: string) => void;
}

type UiVoicePhase = 'connecting' | 'idle' | 'listening' | 'thinking' | 'speaking';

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

const NOVA3_SINGLE_LANGS = new Set([
  'fr', 'en', 'es', 'de', 'pt', 'it', 'nl', 'ru', 'ja', 'ko', 'hi',
  'tr', 'pl', 'uk', 'sv', 'da', 'no', 'fi', 'id', 'vi', 'zh', 'ar',
  'el', 'cs', 'ro', 'hu', 'bg', 'ca', 'ms', 'sk', 'hr', 'th',
]);

function resolveNova3Language(voiceLanguage: string, fallbackMenuLang: string): string {
  const pref = String(voiceLanguage || '').trim().toLowerCase();
  if (pref === 'auto' || pref === 'multi') return 'multi';
  const normalized = normalizeVoiceLanguageCode(pref || fallbackMenuLang || 'fr');
  if (!normalized || normalized === 'auto') return 'multi';
  return NOVA3_SINGLE_LANGS.has(normalized) ? normalized : 'multi';
}

export const LiveVoiceOverlay: React.FC<LiveVoiceOverlayProps> = ({
  isOpen,
  onClose,
  assistantName,
  activeDocumentName,
  activeDocumentSummary,
  conversationId,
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
  // Mode casque (optionnel) : laisse le micro ouvert même pendant la synthèse vocale navigateur
  const [headphoneFullDuplex, setHeadphoneFullDuplex] = useState(false);
  const [userManualMuted, setUserManualMuted] = useState(false);

  const menuLangCode = normalizeVoiceLanguageCode(language || 'fr');
  const [activeSpokenLang, setActiveSpokenLang] = useState<string>(() => {
    const saved = loadLiveVoicePreferences().voiceLanguage;
    if (saved && saved !== 'auto') return normalizeVoiceLanguageCode(saved);
    return menuLangCode === 'auto' ? 'fr' : menuLangCode;
  });

  const [ttsMode, setTtsMode] = useState<'server_audio' | 'browser_tts' | null>(null);
  const [isBrowserSpeaking, setIsBrowserSpeaking] = useState(false);
  const [currentSpokenPhrase, setCurrentSpokenPhrase] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [needsTapToStart, setNeedsTapToStart] = useState(false);

  const sessionToken = useMemo(() => (isOpen ? getStudyCloudSessionToken() : ''), [isOpen]);
  const voiceHost = useMemo(() => {
    try {
      return new URL(SANDBOX_WORKER_URL).host;
    } catch {
      return '';
    }
  }, []);

  const novaLang = useMemo(
    () => resolveNova3Language(prefs.voiceLanguage, menuLangCode),
    [prefs.voiceLanguage, menuLangCode]
  );

  const voiceSessionName = useMemo(() => {
    const raw = String(conversationId || 'live').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48);
    return raw || 'live';
  }, [conversationId]);

  const voiceQuery = useMemo(() => {
    if (!sessionToken) return undefined;
    return { token: sessionToken, lang: novaLang };
  }, [sessionToken, novaLang]);

  // Client vocal natif Cloudflare Agents (`useVoiceAgent` -> Durable Object `StudyVoiceAgent` + `@cf/deepgram/nova-3`)
  const voiceAgent = useVoiceAgent({
    enabled: isOpen && Boolean(sessionToken && voiceHost),
    agent: 'StudyVoiceAgent',
    name: voiceSessionName,
    host: voiceHost,
    query: voiceQuery,
    interruptThreshold: 0.06,
    interruptChunks: 2,
    silenceThreshold: 0.035,
    silenceDurationMs: 420,
  });

  // Refs synchronisées pour éviter toute closure obsolète dans les callbacks audio/WebSocket
  const isOpenRef = useRef(isOpen);
  isOpenRef.current = isOpen;
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const activeSpokenLangRef = useRef(activeSpokenLang);
  activeSpokenLangRef.current = activeSpokenLang;
  const headphoneFullDuplexRef = useRef(headphoneFullDuplex);
  headphoneFullDuplexRef.current = headphoneFullDuplex;
  const userManualMutedRef = useRef(userManualMuted);
  userManualMutedRef.current = userManualMuted;
  const voiceIsMutedRef = useRef(voiceAgent.isMuted);
  voiceIsMutedRef.current = voiceAgent.isMuted;
  const voiceToggleMuteRef = useRef(voiceAgent.toggleMute);
  voiceToggleMuteRef.current = voiceAgent.toggleMute;
  const ttsModeRef = useRef<'server_audio' | 'browser_tts' | null>(ttsMode);
  ttsModeRef.current = ttsMode;

  const browserSpeakerRef = useRef<StreamingVoiceSpeaker | null>(null);
  const autoMutedForBrowserTtsRef = useRef(false);
  const unmuteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasAutoStartedRef = useRef(false);
  const activeAssistantTsRef = useRef<number | null>(null);
  const flushedAssistantTsRef = useRef<number | null>(null);
  const syncedTurnKeysRef = useRef<Set<string>>(new Set());
  const prevStatusRef = useRef(voiceAgent.status);

  const clearUnmuteTimer = useCallback(() => {
    if (unmuteTimerRef.current) {
      clearTimeout(unmuteTimerRef.current);
      unmuteTimerRef.current = null;
    }
  }, []);

  const muteMicForBrowserTts = useCallback(() => {
    clearUnmuteTimer();
    if (headphoneFullDuplexRef.current) return;
    if (!voiceIsMutedRef.current) {
      autoMutedForBrowserTtsRef.current = true;
      voiceToggleMuteRef.current();
    }
  }, [clearUnmuteTimer]);

  const releaseAutoMuteForBrowserTts = useCallback(
    (delayMs = 220) => {
      clearUnmuteTimer();
      if (!autoMutedForBrowserTtsRef.current) return;
      const runUnmute = () => {
        if (!isOpenRef.current) return;
        if (autoMutedForBrowserTtsRef.current) {
          autoMutedForBrowserTtsRef.current = false;
          if (!userManualMutedRef.current && voiceIsMutedRef.current) {
            voiceToggleMuteRef.current();
          }
        }
      };
      if (delayMs <= 0) {
        runUnmute();
      } else {
        unmuteTimerRef.current = setTimeout(runUnmute, delayMs);
      }
    },
    [clearUnmuteTimer]
  );

  // Synchroniser la langue active avec le menu StudyCloud si aucune langue fixe n'est choisie
  useEffect(() => {
    if (!prefsRef.current.voiceLanguage) {
      const nextCode = menuLangCode === 'auto' ? 'fr' : menuLangCode;
      setActiveSpokenLang(nextCode);
      activeSpokenLangRef.current = nextCode;
      browserSpeakerRef.current?.setActiveLanguage(nextCode);
    }
  }, [menuLangCode]);

  // Charger les voix disponibles de l'appareil (utilisées en relais navigateur si TTS serveur absent)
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
        browserSpeakerRef.current?.updateConfig(next, activeSpokenLangRef.current || menuLangCode || 'fr');
        return next;
      });
    },
    [menuLangCode]
  );

  // Initialiser / nettoyer le lecteur navigateur de secours à l'ouverture / fermeture
  useEffect(() => {
    if (!isOpen) {
      clearUnmuteTimer();
      autoMutedForBrowserTtsRef.current = false;
      hasAutoStartedRef.current = false;
      activeAssistantTsRef.current = null;
      flushedAssistantTsRef.current = null;
      syncedTurnKeysRef.current.clear();
      browserSpeakerRef.current?.stop(false);
      browserSpeakerRef.current = null;
      setIsBrowserSpeaking(false);
      setCurrentSpokenPhrase('');
      setTtsMode(null);
      setLocalError(null);
      setNeedsTapToStart(false);
      setUserManualMuted(false);
      setShowSettings(false);
      setShowTranscriptLog(false);
      voiceAgent.endCall();
      return;
    }

    // Couper la lecture audio de document éventuelle + déverrouiller audio mobile
    try {
      documentSpeechService.pause();
    } catch {}
    unlockMobileVoiceAudio();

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
      browserOnly: true,
      onSpeakingChange: (speaking, phrase) => {
        if (!isOpenRef.current) return;
        setIsBrowserSpeaking(speaking);
        if (speaking) {
          muteMicForBrowserTts();
          if (phrase) setCurrentSpokenPhrase(phrase);
        } else {
          setCurrentSpokenPhrase('');
        }
      },
      onAllFinished: () => {
        if (!isOpenRef.current) return;
        setIsBrowserSpeaking(false);
        setCurrentSpokenPhrase('');
        // Rouvrir automatiquement le micro 220 ms après la fin de la voix navigateur (0 écho, 0 clic)
        releaseAutoMuteForBrowserTts(220);
      },
    });
    browserSpeakerRef.current = speaker;

    return () => {
      clearUnmuteTimer();
      speaker.stop(false);
      browserSpeakerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // Synchroniser le contexte StudyCloud (document actif + historique récent) dès que le WebSocket est connecté
  useEffect(() => {
    if (!isOpen || !voiceAgent.connected) return;
    const recentMessages = messages
      .filter((m) => !m.isError && m.text && m.text.trim().length > 0)
      .slice(-8)
      .map((m) => ({
        role: m.sender === 'ai' ? 'assistant' : 'user',
        content: m.text.slice(0, 600),
      }));

    voiceAgent.sendJSON({
      type: 'studycloud_context',
      assistantName: assistantName || 'Agent Delmas',
      documentName: activeDocumentName || '',
      documentSummary: activeDocumentSummary || '',
      language: novaLang,
      recentMessages,
    });
  }, [
    isOpen,
    voiceAgent.connected,
    voiceAgent.sendJSON,
    assistantName,
    activeDocumentName,
    activeDocumentSummary,
    novaLang,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    messages.length,
  ]);

  // Démarrage automatique dès connexion WebSocket (avec repli tactile propre sur iOS Safari si nécessaire)
  const handleStartCall = useCallback(async () => {
    setLocalError(null);
    setNeedsTapToStart(false);
    unlockMobileVoiceAudio();
    try {
      await voiceAgent.startCall();
    } catch (err: any) {
      const msg = String(err?.message || err || '');
      if (/NotAllowedError|Permission|denied/i.test(msg)) {
        setLocalError("Autorisez l'accès au microphone dans votre navigateur pour parler.");
      } else {
        setNeedsTapToStart(true);
      }
    }
  }, [voiceAgent]);

  useEffect(() => {
    if (!isOpen || !voiceAgent.connected || hasAutoStartedRef.current) return;
    hasAutoStartedRef.current = true;
    void handleStartCall();
  }, [isOpen, voiceAgent.connected, handleStartCall]);

  // Si le client revient en état idle après une reconnexion ou un refus autoplay mobile, proposer le tap direct
  useEffect(() => {
    if (!isOpen || !voiceAgent.connected) return;
    if (voiceAgent.status === 'idle' && hasAutoStartedRef.current) {
      const t = setTimeout(() => {
        if (isOpenRef.current && voiceAgent.status === 'idle') {
          setNeedsTapToStart(true);
        }
      }, 900);
      return () => clearTimeout(t);
    }
    if (voiceAgent.status !== 'idle') {
      setNeedsTapToStart(false);
    }
    return undefined;
  }, [isOpen, voiceAgent.connected, voiceAgent.status]);

  // Traiter les signaux personnalisés envoyés par StudyVoiceAgent (mode audio serveur vs navigateur + interruption)
  useEffect(() => {
    if (!isOpen || !voiceAgent.lastCustomMessage || typeof voiceAgent.lastCustomMessage !== 'object') {
      return;
    }
    const msg = voiceAgent.lastCustomMessage as Record<string, any>;

    if (msg.type === 'studycloud_tts_mode' && msg.mode === 'server_audio') {
      ttsModeRef.current = 'server_audio';
      setTtsMode('server_audio');
      // Audio neuronal natif joué par VoiceClient (AEC matériel) -> stopper secours navigateur & laisser micro ouvert !
      browserSpeakerRef.current?.stop(false);
      setIsBrowserSpeaking(false);
      releaseAutoMuteForBrowserTts(0);
      if (typeof msg.language === 'string' && msg.language) {
        const norm = normalizeVoiceLanguageCode(msg.language);
        if (norm && norm !== 'auto') {
          activeSpokenLangRef.current = norm;
          setActiveSpokenLang(norm);
        }
      }
    } else if (msg.type === 'studycloud_browser_tts') {
      ttsModeRef.current = 'browser_tts';
      setTtsMode('browser_tts');
      if (typeof msg.language === 'string' && msg.language) {
        const norm = normalizeVoiceLanguageCode(msg.language);
        if (norm && norm !== 'auto') {
          activeSpokenLangRef.current = norm;
          setActiveSpokenLang(norm);
          browserSpeakerRef.current?.setActiveLanguage(norm);
        }
      }
      // Si aucun transcript assistant n'a encore été nourri (cas exceptionnel), lancer immédiatement
      const latestAssistant = [...voiceAgent.transcript].reverse().find((t) => t.role === 'assistant');
      if (latestAssistant && latestAssistant.text && !prefsRef.current.muted) {
        if (activeAssistantTsRef.current !== latestAssistant.timestamp) {
          activeAssistantTsRef.current = latestAssistant.timestamp;
          flushedAssistantTsRef.current = null;
          browserSpeakerRef.current?.resetForNewTurn();
        }
        browserSpeakerRef.current?.feedStreamingText(latestAssistant.text);
        if (
          (voiceAgent.status === 'listening' || voiceAgent.status === 'idle') &&
          flushedAssistantTsRef.current !== latestAssistant.timestamp
        ) {
          flushedAssistantTsRef.current = latestAssistant.timestamp;
          browserSpeakerRef.current?.flushFinal(latestAssistant.text);
        }
      }
    } else if (msg.type === 'studycloud_interrupted') {
      browserSpeakerRef.current?.stop(false);
      setIsBrowserSpeaking(false);
      setCurrentSpokenPhrase('');
      releaseAutoMuteForBrowserTts(0);
    }
  }, [isOpen, voiceAgent.lastCustomMessage, voiceAgent.transcript, voiceAgent.status, releaseAutoMuteForBrowserTts]);

  // Lecture streaming temps réel sans aucune phrase perdue lorsque le relais navigateur est actif
  useEffect(() => {
    if (!isOpen || ttsModeRef.current !== 'browser_tts' || prefs.muted) return;
    const lastEntry = voiceAgent.transcript[voiceAgent.transcript.length - 1];
    if (!lastEntry || lastEntry.role !== 'assistant' || !lastEntry.text) return;

    if (activeAssistantTsRef.current !== lastEntry.timestamp) {
      activeAssistantTsRef.current = lastEntry.timestamp;
      flushedAssistantTsRef.current = null;
      browserSpeakerRef.current?.resetForNewTurn();
    }

    const cleaned = cleanTextForOralSpeech(lastEntry.text, activeSpokenLangRef.current || 'fr');
    if (cleaned) {
      browserSpeakerRef.current?.feedStreamingText(lastEntry.text);
      if (
        (voiceAgent.status === 'listening' || voiceAgent.status === 'idle') &&
        flushedAssistantTsRef.current !== lastEntry.timestamp
      ) {
        flushedAssistantTsRef.current = lastEntry.timestamp;
        browserSpeakerRef.current?.flushFinal(lastEntry.text);
      }
    }
  }, [isOpen, voiceAgent.transcript, voiceAgent.status, ttsMode, prefs.muted]);

  // Finaliser la dernière phrase du relais navigateur dès que le serveur termine sa génération
  useEffect(() => {
    if (!isOpen) return;
    const prev = prevStatusRef.current;
    prevStatusRef.current = voiceAgent.status;

    if (voiceAgent.status === 'thinking') {
      // Nouveau tour : réinitialiser le mode TTS pour détecter proprement serveur vs navigateur
      ttsModeRef.current = null;
      setTtsMode(null);
      browserSpeakerRef.current?.stop(false);
      setIsBrowserSpeaking(false);
    }

    if (
      ttsModeRef.current === 'browser_tts' &&
      (voiceAgent.status === 'listening' || voiceAgent.status === 'idle') &&
      (prev === 'speaking' || prev === 'thinking' || voiceAgent.turnMetrics)
    ) {
      const lastEntry = voiceAgent.transcript[voiceAgent.transcript.length - 1];
      if (
        lastEntry &&
        lastEntry.role === 'assistant' &&
        lastEntry.text &&
        flushedAssistantTsRef.current !== lastEntry.timestamp
      ) {
        flushedAssistantTsRef.current = lastEntry.timestamp;
        browserSpeakerRef.current?.flushFinal(lastEntry.text);
      }
    }
  }, [isOpen, voiceAgent.status, voiceAgent.transcript, voiceAgent.turnMetrics]);

  // Synchroniser les tours vocaux terminés dans l'historique écrit du chat principal StudyCloud
  useEffect(() => {
    if (!isOpen || !onSyncVoiceTurn || voiceAgent.transcript.length === 0) return;

    voiceAgent.transcript.forEach((item, idx) => {
      const text = String(item.text || '').trim();
      if (!text) return;
      const isLast = idx === voiceAgent.transcript.length - 1;
      const turnKey = `${item.role}:${item.timestamp}`;

      if (item.role === 'user') {
        if (!syncedTurnKeysRef.current.has(turnKey)) {
          syncedTurnKeysRef.current.add(turnKey);
          onSyncVoiceTurn('user', text);
        }
      } else if (item.role === 'assistant') {
        const isAssistantDone =
          !isLast || (voiceAgent.status !== 'speaking' && voiceAgent.status !== 'thinking');
        if (isAssistantDone && !syncedTurnKeysRef.current.has(turnKey)) {
          syncedTurnKeysRef.current.add(turnKey);
          onSyncVoiceTurn('ai', text);
        }
      }
    });
  }, [isOpen, voiceAgent.transcript, voiceAgent.status, onSyncVoiceTurn]);

  // Interruption manuelle immédiate (clic sur l'orbe ou le bouton "Interrompre")
  const handleManualInterrupt = useCallback(() => {
    unlockMobileVoiceAudio();
    const remainingText = browserSpeakerRef.current?.getRemainingUnspokenText() || '';
    if (remainingText.length >= 6 && voiceAgent.connected) {
      voiceAgent.sendJSON({ type: 'studycloud_save_remainder', text: remainingText });
    }
    browserSpeakerRef.current?.stop(false);
    setIsBrowserSpeaking(false);
    setCurrentSpokenPhrase('');
    voiceAgent.sendJSON({ type: 'interrupt' });
    releaseAutoMuteForBrowserTts(0);
    onInterruptAi();
  }, [voiceAgent, releaseAutoMuteForBrowserTts, onInterruptAi]);

  // Basculer le micro manuellement (utilisateur)
  const handleToggleUserMute = useCallback(() => {
    unlockMobileVoiceAudio();
    const nextMuted = !userManualMuted;
    setUserManualMuted(nextMuted);
    userManualMutedRef.current = nextMuted;
    autoMutedForBrowserTtsRef.current = false;
    clearUnmuteTimer();
    if (nextMuted !== voiceAgent.isMuted) {
      voiceAgent.toggleMute();
    }
  }, [userManualMuted, voiceAgent, clearUnmuteTimer]);

  // Raccrocher et revenir au chat écrit
  const handleHangup = useCallback(() => {
    clearUnmuteTimer();
    browserSpeakerRef.current?.stop(false);
    voiceAgent.endCall();
    onClose();
  }, [clearUnmuteTimer, voiceAgent, onClose]);

  // Changement de langue vocale en direct
  const handleLanguageChange = useCallback(
    (nextPrefLang: string) => {
      updatePrefs({ voiceLanguage: nextPrefLang });
      const resolved = resolveNova3Language(nextPrefLang, menuLangCode);
      const displayLang =
        resolved === 'multi'
          ? menuLangCode === 'auto'
            ? 'fr'
            : menuLangCode
          : resolved;
      activeSpokenLangRef.current = displayLang;
      setActiveSpokenLang(displayLang);
      browserSpeakerRef.current?.setActiveLanguage(displayLang);
      if (voiceAgent.connected) {
        voiceAgent.sendJSON({ type: 'studycloud_set_language', language: resolved });
      }
    },
    [menuLangCode, updatePrefs, voiceAgent]
  );

  if (!isOpen) return null;

  // Phase visuelle unifiée
  const isActuallySpeaking = isBrowserSpeaking || voiceAgent.status === 'speaking';
  const uiPhase: UiVoicePhase = !voiceAgent.connected
    ? 'connecting'
    : isActuallySpeaking
    ? 'speaking'
    : voiceAgent.status === 'thinking'
    ? 'thinking'
    : voiceAgent.status === 'listening'
    ? 'listening'
    : 'idle';

  const latestUserMsg = [...voiceAgent.transcript].reverse().find((m) => m.role === 'user');
  const latestAiMsg = [...voiceAgent.transcript].reverse().find((m) => m.role === 'assistant');

  const displayError =
    localError ||
    (!sessionToken ? 'Reconnectez-vous à votre compte StudyCloud pour démarrer la discussion vocale.' : null) ||
    voiceAgent.error;

  const activeLangMeta = getVoiceLanguageMeta(activeSpokenLang);
  const effectiveAudioLevel = Math.min(1, voiceAgent.audioLevel * 4.2);
  const orbScale =
    uiPhase === 'listening' && !userManualMuted
      ? 1 + effectiveAudioLevel * 0.24
      : uiPhase === 'speaking'
      ? 1.08
      : 1;

  const phaseTitle =
    uiPhase === 'connecting'
      ? 'Connexion en direct...'
      : uiPhase === 'speaking'
      ? `${assistantName} parle`
      : uiPhase === 'thinking'
      ? 'Réponse en cours...'
      : uiPhase === 'listening'
      ? userManualMuted
        ? 'Micro en pause'
        : 'Je vous écoute'
      : needsTapToStart
      ? 'Appuyez pour démarrer'
      : 'Prêt à discuter';

  const phaseSubtitle =
    uiPhase === 'connecting'
      ? 'Connexion vocale Cloudflare Nova-3...'
      : uiPhase === 'speaking'
      ? ttsMode === 'server_audio'
        ? 'Audio neuronal · Parlez naturellement pour interrompre'
        : headphoneFullDuplex
        ? 'Mode casque · Parlez pour interrompre'
        : 'Appuyez sur Interrompre ou attendez la fin (micro auto)'
      : uiPhase === 'thinking'
      ? 'Génération vocale temps réel...'
      : uiPhase === 'listening'
      ? userManualMuted
        ? 'Appuyez sur le micro pour reprendre'
        : novaLang === 'multi'
        ? 'Parlez dans la langue de votre choix — Nova-3 détecte tout seul'
        : `Parlez librement en ${activeLangMeta.nativeName} — réponse immédiate`
      : 'Touchez le cercle central pour ouvrir le micro';

  const orbColors =
    uiPhase === 'speaking'
      ? 'from-indigo-500 via-violet-500 to-fuchsia-500 shadow-[0_0_80px_rgba(129,140,248,0.5)]'
      : uiPhase === 'thinking'
      ? 'from-amber-400 via-orange-500 to-rose-500 shadow-[0_0_70px_rgba(245,158,11,0.42)]'
      : uiPhase === 'listening' && !userManualMuted
      ? 'from-emerald-400 via-teal-500 to-cyan-500 shadow-[0_0_80px_rgba(16,185,129,0.48)]'
      : 'from-slate-600 via-slate-700 to-slate-800 shadow-[0_0_45px_rgba(100,116,139,0.25)]';

  const selectedVoiceInfo = voices.find((v) => v.voiceURI === prefs.voiceURI) || voices[0];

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
      {/* Halo ambiant discret */}
      <div
        className="pointer-events-none absolute inset-0 opacity-35 transition-all duration-700"
        style={{
          background:
            uiPhase === 'speaking'
              ? 'radial-gradient(circle at 50% 42%, rgba(99,102,241,0.34), transparent 62%)'
              : uiPhase === 'listening' && !userManualMuted
              ? 'radial-gradient(circle at 50% 42%, rgba(16,185,129,0.30), transparent 62%)'
              : uiPhase === 'thinking'
              ? 'radial-gradient(circle at 50% 42%, rgba(245,158,11,0.24), transparent 62%)'
              : 'radial-gradient(circle at 50% 42%, rgba(51,65,85,0.22), transparent 62%)',
        }}
      />

      {/* En-tête épuré */}
      <header className="relative z-10 flex items-center justify-between gap-2 px-4 sm:px-6 py-3.5 border-b border-white/10 bg-slate-950/50 backdrop-blur-md">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-indigo-500 to-cyan-500 flex items-center justify-center shrink-0 shadow-md">
            <Sparkles className="w-4 h-4 text-white" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold text-white truncate">{assistantName}</span>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold uppercase tracking-wide ${
                  voiceAgent.connected
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/25'
                    : 'bg-amber-500/15 text-amber-300 border border-amber-400/25'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    voiceAgent.connected ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
                  }`}
                />
                {voiceAgent.connected ? 'Nova-3 Direct' : 'Connexion'}
              </span>
            </div>
            {activeDocumentName && (
              <p className="text-[11px] text-slate-400 truncate max-w-[220px] sm:max-w-[360px]">
                {activeDocumentName}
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
            title="Afficher la transcription"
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
            title="Réglages de la voix et langue"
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
            title="Fermer la discussion vocale"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Corps principal */}
      <div className="relative z-10 flex-1 flex flex-col items-center justify-center px-5 py-6 overflow-y-auto">
        {/* Orbe vocal interactif */}
        <div className="relative flex items-center justify-center mb-7">
          {uiPhase === 'listening' && !userManualMuted && (
            <>
              <span
                className="absolute w-44 h-44 rounded-full border border-emerald-400/25 transition-transform duration-100"
                style={{ transform: `scale(${1 + effectiveAudioLevel * 0.48})` }}
              />
              <span
                className="absolute w-36 h-36 rounded-full border border-cyan-400/35 transition-transform duration-100"
                style={{ transform: `scale(${1 + effectiveAudioLevel * 0.3})` }}
              />
            </>
          )}
          {uiPhase === 'speaking' && (
            <>
              <span className="absolute w-44 h-44 rounded-full border border-indigo-400/30 animate-ping" />
              <span className="absolute w-36 h-36 rounded-full border border-violet-400/40 animate-pulse" />
            </>
          )}

          <button
            type="button"
            onClick={() => {
              if (uiPhase === 'speaking' || uiPhase === 'thinking') {
                handleManualInterrupt();
              } else if (uiPhase === 'idle' || needsTapToStart) {
                void handleStartCall();
              } else if (uiPhase === 'listening') {
                handleToggleUserMute();
              }
            }}
            className={`relative w-32 h-32 sm:w-36 sm:h-36 rounded-full bg-gradient-to-br ${orbColors} flex items-center justify-center transition-all duration-150 cursor-pointer focus:outline-none focus:ring-4 focus:ring-indigo-400/40`}
            style={{ transform: `scale(${orbScale})` }}
            aria-label={phaseTitle}
          >
            {uiPhase === 'connecting' || uiPhase === 'thinking' ? (
              <Loader2 className="w-11 h-11 text-white animate-spin" />
            ) : uiPhase === 'speaking' ? (
              <Volume2 className="w-11 h-11 text-white animate-pulse" />
            ) : uiPhase === 'listening' && !userManualMuted ? (
              <Mic className="w-11 h-11 text-white" />
            ) : uiPhase === 'idle' || needsTapToStart ? (
              <Play className="w-11 h-11 text-white ml-1" />
            ) : (
              <MicOff className="w-11 h-11 text-slate-200" />
            )}
          </button>
        </div>

        {/* Statut clair */}
        <h2 className="text-lg sm:text-xl font-bold text-white tracking-tight text-center">
          {phaseTitle}
        </h2>
        <p className="mt-1 text-xs sm:text-sm text-slate-400 text-center max-w-md">
          {phaseSubtitle}
        </p>

        {/* Bouton d'activation tactile explicite si le navigateur mobile attend un geste */}
        {needsTapToStart && voiceAgent.connected && (
          <button
            type="button"
            onClick={() => void handleStartCall()}
            className="mt-4 px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm shadow-lg transition-colors cursor-pointer"
          >
            Activer le micro et parler
          </button>
        )}

        {/* Bannière d'erreur propre */}
        {displayError && (
          <div className="mt-4 max-w-md w-full rounded-xl border border-rose-500/35 bg-rose-950/40 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-rose-200">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
            <div className="flex-1">
              <p>{displayError}</p>
            </div>
          </div>
        )}

        {/* Sous-titres en direct (parole utilisateur Nova-3 + réponse IA) */}
        <div className="mt-6 w-full max-w-xl space-y-2.5">
          {(voiceAgent.interimTranscript || latestUserMsg?.text) && (
            <div className="rounded-xl bg-white/[0.04] border border-white/10 px-4 py-2.5">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-emerald-300/90 mb-0.5">
                Vous
              </p>
              <p className="text-sm text-slate-100 leading-relaxed">
                {voiceAgent.interimTranscript ? (
                  <span className="italic text-emerald-100">{voiceAgent.interimTranscript}</span>
                ) : (
                  latestUserMsg?.text
                )}
              </p>
            </div>
          )}

          {(currentSpokenPhrase || latestAiMsg?.text) && (
            <div className="rounded-xl bg-indigo-500/10 border border-indigo-400/20 px-4 py-2.5">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-indigo-300 mb-0.5">
                {assistantName}
              </p>
              <p className="text-sm text-indigo-50 leading-relaxed line-clamp-4">
                {currentSpokenPhrase || latestAiMsg?.text}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Panneau latéral : Transcription de la session vocale */}
      {showTranscriptLog && (
        <aside className="absolute right-0 top-[57px] bottom-[84px] z-20 w-full sm:w-96 bg-slate-950/95 border-l border-white/10 backdrop-blur-xl flex flex-col">
          <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
              Transcription en direct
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
            {voiceAgent.transcript.length === 0 ? (
              <p className="text-xs text-slate-400 text-center mt-8">
                Commencez à parler : vos échanges apparaîtront ici et dans le chat principal.
              </p>
            ) : (
              voiceAgent.transcript.map((item, idx) => (
                <div
                  key={`${item.role}-${item.timestamp}-${idx}`}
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
                </div>
              ))
            )}
          </div>
        </aside>
      )}

      {/* Panneau latéral : Réglages Langue & Voix */}
      {showSettings && (
        <aside className="absolute right-0 top-[57px] bottom-[84px] z-20 w-full sm:w-96 bg-slate-950/95 border-l border-white/10 backdrop-blur-xl flex flex-col overflow-y-auto">
          <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
              Voix & Langue (Cloudflare Nova-3)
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
            {/* Sélecteur de langue Nova-3 */}
            <div className="space-y-1.5">
              <label className="flex items-center gap-1.5 font-semibold text-slate-200">
                <Globe className="w-3.5 h-3.5 text-cyan-400" />
                Langue de reconnaissance & réponse
              </label>
              <select
                value={prefs.voiceLanguage || ''}
                onChange={(e) => handleLanguageChange(e.target.value)}
                className="w-full rounded-lg bg-slate-900 border border-white/15 px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-indigo-400"
              >
                <option value="">Suivre le menu ({getVoiceLanguageMeta(menuLangCode).nativeName})</option>
                <option value="auto">Multilingue Automatique (Nova-3 Multi)</option>
                {VOICE_LANGUAGE_CATALOG.map((langItem) => (
                  <option key={langItem.code} value={langItem.code}>
                    {langItem.name} — {langItem.nativeName}
                    {langItem.code === 'en' || langItem.code === 'es' ? ' (Voix Aura-2)' : ''}
                  </option>
                ))}
              </select>
            </div>

            {/* Mode Casque / Écouteurs */}
            <div className="flex items-center justify-between gap-3 rounded-xl bg-white/[0.04] border border-white/10 p-3">
              <div className="flex items-start gap-2.5">
                <Headphones className="w-4 h-4 text-indigo-300 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold text-slate-100">Mode écouteurs / casque</p>
                  <p className="text-[11px] text-slate-400">
                    Laisse le micro toujours ouvert pour couper la voix navigateur en parlant (sans écho).
                  </p>
                </div>
              </div>
              <input
                type="checkbox"
                checked={headphoneFullDuplex}
                onChange={(e) => {
                  const enabled = e.target.checked;
                  setHeadphoneFullDuplex(enabled);
                  headphoneFullDuplexRef.current = enabled;
                  if (enabled) releaseAutoMuteForBrowserTts(0);
                }}
                className="h-4 w-4 accent-indigo-500 cursor-pointer"
              />
            </div>

            {/* Sélection de la voix locale (utilisée quand pas de voix neuronale serveur sur la langue) */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-200">
                  Voix de l'appareil ({activeLangMeta.nativeName})
                </span>
                <button
                  type="button"
                  onClick={() =>
                    previewSpeechVoice(
                      selectedVoiceInfo?.voiceURI || '',
                      prefs.rate,
                      prefs.pitch,
                      activeSpokenLang,
                      prefs.voiceURIsByLang
                    )
                  }
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-200 text-[11px] font-semibold cursor-pointer"
                >
                  <Play className="w-3 h-3" />
                  Tester
                </button>
              </div>
              <select
                value={prefs.voiceURIsByLang?.[activeSpokenLang] || prefs.voiceURI || ''}
                onChange={(e) => {
                  const uri = e.target.value;
                  updatePrefs({
                    voiceURI: uri,
                    voiceURIsByLang: { [activeSpokenLang]: uri },
                  });
                }}
                className="w-full rounded-lg bg-slate-900 border border-white/15 px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-indigo-400"
              >
                {voices.length === 0 ? (
                  <option value="">Voix par défaut du système</option>
                ) : (
                  voices.map((v) => (
                    <option key={v.voiceURI} value={v.voiceURI}>
                      {v.name} ({v.lang})
                    </option>
                  ))
                )}
              </select>
            </div>

            {/* Vitesse de parole */}
            <div className="space-y-1.5">
              <span className="font-semibold text-slate-200">Vitesse de parole</span>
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

            {/* Tonalité */}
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

      {/* Barre de contrôle inférieure */}
      <footer className="relative z-10 flex items-center justify-center gap-3 sm:gap-4 px-4 py-4 border-t border-white/10 bg-slate-950/60 backdrop-blur-md">
        {/* Couper / réactiver le haut-parleur */}
        <button
          type="button"
          onClick={() => {
            const nextMuted = !prefs.muted;
            updatePrefs({ muted: nextMuted });
            if (nextMuted) {
              browserSpeakerRef.current?.stop(false);
              setIsBrowserSpeaking(false);
              releaseAutoMuteForBrowserTts(0);
            }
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

        {/* Bouton central dynamique : Interrompre OU Micro */}
        {uiPhase === 'speaking' || uiPhase === 'thinking' ? (
          <button
            type="button"
            onClick={handleManualInterrupt}
            className="h-12 px-6 rounded-full bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm flex items-center gap-2 shadow-lg transition-colors cursor-pointer"
          >
            <Square className="w-4 h-4 fill-current" />
            Interrompre
          </button>
        ) : uiPhase === 'idle' || needsTapToStart ? (
          <button
            type="button"
            onClick={() => void handleStartCall()}
            disabled={!voiceAgent.connected}
            className="h-12 px-6 rounded-full bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-bold text-sm flex items-center gap-2 shadow-lg transition-colors cursor-pointer"
          >
            <Mic className="w-4 h-4" />
            Démarrer
          </button>
        ) : (
          <button
            type="button"
            onClick={handleToggleUserMute}
            className={`h-12 px-6 rounded-full font-bold text-sm flex items-center gap-2 shadow-lg transition-colors cursor-pointer ${
              userManualMuted
                ? 'bg-slate-700 hover:bg-slate-600 text-white'
                : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
            }`}
          >
            {userManualMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            {userManualMuted ? 'Micro coupé' : 'Micro actif'}
          </button>
        )}

        {/* Raccrocher */}
        <button
          type="button"
          onClick={handleHangup}
          className="w-12 h-12 rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center shadow-lg transition-colors cursor-pointer"
          title="Terminer l'appel vocal"
        >
          <PhoneOff className="w-5 h-5" />
        </button>
      </footer>
    </div>
  );
};

export default LiveVoiceOverlay;
