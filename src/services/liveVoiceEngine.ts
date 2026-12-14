/**
 * ============================================================================
 * STUDYCLOUD — MOTEUR VOCAL EN DIRECT (OPTION 1 : STANDARD GRATUIT)
 * ============================================================================
 * Permet à l'étudiant de discuter à voix haute en direct avec son assistant IA
 * (façon Jarvis) :
 *  1. Choix libre parmi les voix disponibles sur l'appareil (Natural/Google/Système)
 *     + aperçu instantané + vitesse + tonalité persistés dans localStorage.
 *  2. Lecture en streaming phrase par phrase dès les premiers mots générés
 *     par CreationAgent, avec nettoyage oral du Markdown et des formules LaTeX.
 *  3. Écoute micro temps réel (Web Speech API avec détection de fin de phrase
 *     mains libres + secours MediaRecorder -> Cloudflare Whisper si absent).
 *  4. Analyse du niveau sonore réel du micro pour l'animation acoustique.
 * ============================================================================
 */

import { getWorkerApiUrl } from './api';
import { getAuthHeaders } from './cloudStorageService';

export interface VoiceOptionInfo {
  voiceURI: string;
  name: string;
  lang: string;
  isNatural: boolean;
  isLocal: boolean;
  qualityRank: number;
}

export interface LiveVoicePreferences {
  voiceURI: string;
  rate: number;
  pitch: number;
  handsFree: boolean;
  muted: boolean;
  showAllLanguages: boolean;
}

const PREFS_STORAGE_KEY = 'studycloud_live_voice_prefs_v1';

export const DEFAULT_LIVE_VOICE_PREFS: LiveVoicePreferences = {
  voiceURI: '',
  rate: 1.02,
  pitch: 1.0,
  handsFree: true,
  muted: false,
  showAllLanguages: false,
};

export function loadLiveVoicePreferences(): LiveVoicePreferences {
  if (typeof window === 'undefined') return { ...DEFAULT_LIVE_VOICE_PREFS };
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_LIVE_VOICE_PREFS };
    const parsed = JSON.parse(raw);
    return {
      voiceURI: typeof parsed?.voiceURI === 'string' ? parsed.voiceURI : '',
      rate:
        typeof parsed?.rate === 'number' && parsed.rate >= 0.7 && parsed.rate <= 1.6
          ? parsed.rate
          : DEFAULT_LIVE_VOICE_PREFS.rate,
      pitch:
        typeof parsed?.pitch === 'number' && parsed.pitch >= 0.75 && parsed.pitch <= 1.35
          ? parsed.pitch
          : DEFAULT_LIVE_VOICE_PREFS.pitch,
      handsFree: typeof parsed?.handsFree === 'boolean' ? parsed.handsFree : true,
      muted: typeof parsed?.muted === 'boolean' ? parsed.muted : false,
      showAllLanguages: typeof parsed?.showAllLanguages === 'boolean' ? parsed.showAllLanguages : false,
    };
  } catch {
    return { ...DEFAULT_LIVE_VOICE_PREFS };
  }
}

export function saveLiveVoicePreferences(prefs: LiveVoicePreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Non-bloquant
  }
}

/**
 * Classe les voix système disponibles en mettant les voix naturelles/neuronales en tête.
 */
function scoreVoiceQuality(v: SpeechSynthesisVoice, targetLangPrefix: string): number {
  const name = (v.name || '').toLowerCase();
  const lang = (v.lang || '').toLowerCase();
  let score = 0;

  if (lang === `${targetLangPrefix}-${targetLangPrefix}` || lang === 'fr-fr' || lang === 'en-us') {
    score += 40;
  } else if (lang.startsWith(targetLangPrefix)) {
    score += 30;
  }

  if (name.includes('natural') || name.includes('neural') || name.includes('online')) score += 50;
  if (name.includes('google')) score += 35;
  if (name.includes('enhanced') || name.includes('premium') || name.includes('siri')) score += 30;
  if (name.includes('denise') || name.includes('henri') || name.includes('eloise') || name.includes('thomas') || name.includes('amelie') || name.includes('audrey')) {
    score += 20;
  }
  if (v.default) score += 5;
  return score;
}

export function getAvailableSpeechVoices(
  language = 'fr',
  includeAllLanguages = false
): VoiceOptionInfo[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  const raw = window.speechSynthesis.getVoices() || [];
  if (raw.length === 0) return [];

  const langPrefix = String(language || 'fr').toLowerCase().slice(0, 2);

  const filtered = includeAllLanguages
    ? raw
    : raw.filter((v) => (v.lang || '').toLowerCase().startsWith(langPrefix));

  const sourceList = filtered.length > 0 ? filtered : raw;

  return sourceList
    .map((v) => {
      const lowerName = (v.name || '').toLowerCase();
      const isNatural =
        lowerName.includes('natural') ||
        lowerName.includes('neural') ||
        lowerName.includes('online') ||
        lowerName.includes('google') ||
        lowerName.includes('enhanced') ||
        lowerName.includes('premium');
      return {
        voiceURI: v.voiceURI,
        name: v.name
          .replace(/^Microsoft\s+/i, '')
          .replace(/\s+Online\s+\(Natural\)\s*-\s*French\s*\([^)]+\)/i, ' (Naturelle)')
          .replace(/\s+\(Natural\)/i, ' (Naturelle)')
          .trim(),
        lang: v.lang || langPrefix,
        isNatural,
        isLocal: Boolean(v.localService),
        qualityRank: scoreVoiceQuality(v, langPrefix),
      };
    })
    .sort((a, b) => b.qualityRank - a.qualityRank || a.name.localeCompare(b.name));
}

export function resolveSpeechSynthesisVoice(
  voiceURI: string,
  language = 'fr'
): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices() || [];
  if (voices.length === 0) return null;

  if (voiceURI) {
    const exact = voices.find((v) => v.voiceURI === voiceURI);
    if (exact) return exact;
  }

  const langPrefix = String(language || 'fr').toLowerCase().slice(0, 2);
  const matching = voices.filter((v) => (v.lang || '').toLowerCase().startsWith(langPrefix));
  const pool = matching.length > 0 ? matching : voices;
  return [...pool].sort(
    (a, b) => scoreVoiceQuality(b, langPrefix) - scoreVoiceQuality(a, langPrefix)
  )[0] || null;
}

/**
 * Transforme du texte Markdown + LaTeX en français (ou langue cible) agréable à écouter.
 */
export function cleanTextForOralSpeech(rawText: string): string {
  if (!rawText) return '';
  let text = String(rawText);

  // Remplacer les blocs de code longs par une indication naturelle
  text = text.replace(/```[\s\S]*?```/g, ' Voici un exemple affiché à l’écran. ');

  // Nettoyer les formules LaTeX les plus fréquentes pour une lecture fluide
  text = text.replace(/\\boxed\{([^{}]+)\}/g, '$1');
  text = text.replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, '$1 sur $2');
  text = text.replace(/\\sqrt\{([^{}]+)\}/g, 'racine de $1');
  text = text.replace(/\\times/g, ' fois ');
  text = text.replace(/\\cdot/g, ' multiplié par ');
  text = text.replace(/\\div/g, ' divisé par ');
  text = text.replace(/\\pm/g, ' plus ou moins ');
  text = text.replace(/\\leq|\\le/g, ' inférieur ou égal à ');
  text = text.replace(/\\geq|\\ge/g, ' supérieur ou égal à ');
  text = text.replace(/\\neq/g, ' différent de ');
  text = text.replace(/\\approx/g, ' environ égal à ');
  text = text.replace(/\\infty/g, ' l’infini ');
  text = text.replace(/\\pi\b/g, ' pi ');
  text = text.replace(/\\Delta\b/g, ' delta ');
  text = text.replace(/\\alpha\b/g, ' alpha ');
  text = text.replace(/\\beta\b/g, ' bêta ');
  text = text.replace(/\\theta\b/g, ' thêta ');
  text = text.replace(/\\lambda\b/g, ' lambda ');
  text = text.replace(/\\rightarrow|\\to/g, ' donne ');
  text = text.replace(/\\Rightarrow/g, ' implique ');
  text = text.replace(/\\Leftrightarrow/g, ' équivaut à ');
  text = text.replace(/\^2\b/g, ' au carré');
  text = text.replace(/\^3\b/g, ' au cube');
  text = text.replace(/\\text\{([^{}]+)\}/g, '$1');
  text = text.replace(/\\(?:left|right|mathrm|mathbf|mathbb|displaystyle|quad|qquad|,|;)\b/g, ' ');
  text = text.replace(/\$\$?/g, ' ');
  text = text.replace(/[{}]/g, ' ');

  // Nettoyer le Markdown
  text = text.replace(/!\[[^\]]*\]\([^)]*\)/g, '');
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  text = text.replace(/^#{1,6}\s+/gm, '');
  text = text.replace(/(\*\*|__|\*|_|~~|`)/g, '');
  text = text.replace(/^>\s?/gm, '');
  text = text.replace(/^\s*[-*•]\s+/gm, '');
  text = text.replace(/\|/g, ', ');

  // Retirer les emojis / pictogrammes pour éviter qu'ils ne soient épelés à voix haute
  text = text.replace(
    /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu,
    ''
  );

  // Normaliser espaces et sauts de ligne
  text = text.replace(/\n+/g, '. ');
  text = text.replace(/\.\s*\./g, '.');
  text = text.replace(/\s{2,}/g, ' ').trim();

  return text;
}

/**
 * Lit un court extrait de démonstration pour permettre à l'étudiant de tester une voix.
 */
export function previewSpeechVoice(
  voiceURI: string,
  rate: number,
  pitch: number,
  language = 'fr'
): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const sample =
      language.startsWith('en')
        ? 'Hello! I am ready to explain your course clearly, step by step.'
        : 'Bonjour ! Je suis prêt à vous expliquer votre cours clairement, étape par étape.';
    const u = new SpeechSynthesisUtterance(sample);
    const voice = resolveSpeechSynthesisVoice(voiceURI, language);
    if (voice) {
      u.voice = voice;
      u.lang = voice.lang;
    } else {
      u.lang = language.startsWith('en') ? 'en-US' : 'fr-FR';
    }
    u.rate = rate;
    u.pitch = pitch;
    window.speechSynthesis.speak(u);
  } catch {
    // Non-bloquant
  }
}

/**
 * Lecteur vocal en streaming phrase par phrase :
 * commence à parler dès la première phrase complète pendant que l'IA génère la suite.
 */
export class StreamingVoiceSpeaker {
  private queue: string[] = [];
  private spokenCursor = 0;
  private isSpeakingNow = false;
  private isPaused = false;
  private isFlushed = false;
  private prefs: LiveVoicePreferences;
  private language: string;
  private chromeResumeTimer: ReturnType<typeof setInterval> | null = null;
  private activeUtterance: SpeechSynthesisUtterance | null = null;
  private onSpeakingChange?: (speaking: boolean, currentPhrase: string) => void;
  private onAllFinished?: () => void;

  constructor(options: {
    prefs: LiveVoicePreferences;
    language: string;
    onSpeakingChange?: (speaking: boolean, currentPhrase: string) => void;
    onAllFinished?: () => void;
  }) {
    this.prefs = options.prefs;
    this.language = options.language || 'fr';
    this.onSpeakingChange = options.onSpeakingChange;
    this.onAllFinished = options.onAllFinished;
  }

  public updateConfig(prefs: LiveVoicePreferences, language: string): void {
    this.prefs = prefs;
    this.language = language || 'fr';
    if (prefs.muted && this.isSpeakingNow) {
      this.stop(false);
    }
  }

  public resetForNewTurn(): void {
    this.stop(false);
    this.spokenCursor = 0;
    this.isFlushed = false;
  }

  public feedStreamingText(rawFullText: string): void {
    if (this.prefs.muted) return;
    const clean = cleanTextForOralSpeech(rawFullText);
    if (clean.length <= this.spokenCursor) return;

    const unseen = clean.slice(this.spokenCursor);
    // Chercher la dernière fin de phrase complète dans la partie non encore mise en file
    const sentenceRegex = /[^.!?\n]+[.!?]+(?:\s+|$)/g;
    let match: RegExpExecArray | null = null;
    let consumed = 0;

    while ((match = sentenceRegex.exec(unseen)) !== null) {
      const chunk = match[0].trim();
      if (chunk.length >= 4) {
        this.queue.push(chunk);
      }
      consumed = match.index + match[0].length;
    }

    // Si une très longue phrase sans ponctuation dépasse 160 caractères, couper à une virgule/espace pour ne pas bloquer
    if (consumed === 0 && unseen.length > 160) {
      const cutIdx = Math.max(unseen.lastIndexOf(',', 150), unseen.lastIndexOf(' ', 150));
      if (cutIdx > 40) {
        const chunk = unseen.slice(0, cutIdx + 1).trim();
        if (chunk) this.queue.push(chunk);
        consumed = cutIdx + 1;
      }
    }

    if (consumed > 0) {
      this.spokenCursor += consumed;
      this.pumpQueue();
    }
  }

  public flushFinal(rawFullText: string): void {
    this.isFlushed = true;
    if (this.prefs.muted) {
      this.onSpeakingChange?.(false, '');
      this.onAllFinished?.();
      return;
    }

    const clean = cleanTextForOralSpeech(rawFullText);
    if (clean.length > this.spokenCursor) {
      const tail = clean.slice(this.spokenCursor).trim();
      this.spokenCursor = clean.length;
      if (tail.length >= 2) {
        // Découper le reste en morceaux confortables (< 220 car.) pour éviter la limite Chrome
        const parts = tail.match(/[^.!?]+[.!?]*\s*/g) || [tail];
        for (const p of parts) {
          const trimmed = p.trim();
          if (trimmed.length >= 2) this.queue.push(trimmed);
        }
      }
    }

    if (!this.isSpeakingNow && this.queue.length === 0) {
      this.onSpeakingChange?.(false, '');
      this.onAllFinished?.();
    } else {
      this.pumpQueue();
    }
  }

  public pause(): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (this.isSpeakingNow && !this.isPaused) {
      this.isPaused = true;
      try {
        window.speechSynthesis.pause();
      } catch {}
    }
  }

  public resume(): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (this.isPaused) {
      this.isPaused = false;
      try {
        window.speechSynthesis.resume();
      } catch {}
    }
  }

  public stop(notifyFinish = false): void {
    this.queue = [];
    this.isSpeakingNow = false;
    this.isPaused = false;
    this.activeUtterance = null;
    this.clearChromeKeepAlive();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
    this.onSpeakingChange?.(false, '');
    if (notifyFinish) {
      this.onAllFinished?.();
    }
  }

  private startChromeKeepAlive(): void {
    this.clearChromeKeepAlive();
    // Contournement classique du bug Chromium où speechSynthesis se fige au bout de ~15s
    this.chromeResumeTimer = setInterval(() => {
      if (
        !this.isPaused &&
        this.isSpeakingNow &&
        typeof window !== 'undefined' &&
        'speechSynthesis' in window &&
        window.speechSynthesis.speaking
      ) {
        try {
          window.speechSynthesis.pause();
          window.speechSynthesis.resume();
        } catch {}
      }
    }, 10_000);
  }

  private clearChromeKeepAlive(): void {
    if (this.chromeResumeTimer) {
      clearInterval(this.chromeResumeTimer);
      this.chromeResumeTimer = null;
    }
  }

  private pumpQueue(): void {
    if (this.isSpeakingNow || this.isPaused || this.prefs.muted) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      if (this.isFlushed) this.onAllFinished?.();
      return;
    }

    const nextPhrase = this.queue.shift();
    if (!nextPhrase) {
      this.clearChromeKeepAlive();
      this.onSpeakingChange?.(false, '');
      if (this.isFlushed) {
        this.onAllFinished?.();
      }
      return;
    }

    this.isSpeakingNow = true;
    this.onSpeakingChange?.(true, nextPhrase);

    const utterance = new SpeechSynthesisUtterance(nextPhrase);
    const voice = resolveSpeechSynthesisVoice(this.prefs.voiceURI, this.language);
    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang;
    } else {
      utterance.lang = this.language.startsWith('en') ? 'en-US' : 'fr-FR';
    }
    utterance.rate = this.prefs.rate;
    utterance.pitch = this.prefs.pitch;
    utterance.volume = 1;

    this.activeUtterance = utterance;
    this.startChromeKeepAlive();

    const finishCurrent = () => {
      if (this.activeUtterance !== utterance) return;
      this.activeUtterance = null;
      this.isSpeakingNow = false;
      this.pumpQueue();
    };

    utterance.onend = finishCurrent;
    utterance.onerror = (ev: SpeechSynthesisErrorEvent) => {
      if (ev?.error === 'canceled' || ev?.error === 'interrupted') {
        this.activeUtterance = null;
        this.isSpeakingNow = false;
        this.clearChromeKeepAlive();
        return;
      }
      finishCurrent();
    };

    try {
      window.speechSynthesis.speak(utterance);
    } catch {
      finishCurrent();
    }
  }
}

/**
 * Vérifie si la reconnaissance vocale native du navigateur est disponible.
 */
export function isNativeSpeechRecognitionSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as any;
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

/**
 * Transcrit un enregistrement audio via Cloudflare Whisper (secours pour navigateurs sans SpeechRecognition).
 */
export async function transcribeAudioBlobWithCloudflare(blob: Blob): Promise<string> {
  const formData = new FormData();
  formData.append('audio', blob, 'voice-input.webm');
  const headers = getAuthHeaders() as Record<string, string>;
  delete headers['Content-Type'];

  const workerUrl = getWorkerApiUrl();
  const res = await fetch(`${workerUrl}/api/ai/transcribe`, {
    method: 'POST',
    headers,
    body: formData,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.text) {
    throw new Error(data?.error || 'Impossible de transcrire la voix.');
  }
  return String(data.text || '').trim();
}
