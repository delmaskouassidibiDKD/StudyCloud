/**
 * ============================================================================
 * STUDYCLOUD — MOTEUR VOCAL EN DIRECT (OPTION 1 : MULTILINGUE + SILERO VAD)
 * ============================================================================
 * Permet à l'utilisateur de discuter à voix haute en direct avec son assistant IA
 * dans plus de 60 langues (français, anglais, allemand, chinois, japonais,
 * espagnol, arabe, russe, portugais, italien, coréen, etc.) :
 *  1. 60+ langues BCP-47 synchronisées automatiquement avec la langue du menu
 *     ET détection/adaptation automatique si l'utilisateur change de langue
 *     en plein milieu de la conversation !
 *  2. Choix libre parmi les voix naturelles/neuronales de l'appareil (mémorisées
 *     par langue) + aperçu multilingue instantané + vitesse + tonalité.
 *  3. Lecture en streaming phrase par phrase (ponctuation latine, CJK `。！？`
 *     et arabe `؟`) avec nettoyage oral localisé du Markdown et du LaTeX.
 *  4. Secours universel & mode Auto 99 langues : Cloudflare Workers AI Whisper
 *     (`/api/voice/transcribe` authentifié + repli `/api/ai/transcribe`) qui
 *     retourne le texte ET la langue parlée détectée automatiquement.
 * ============================================================================
 */

import { getWorkerApiUrl } from './api';
import { getAuthHeaders } from './cloudStorageService';
import { getStudyCloudSessionToken, SANDBOX_WORKER_URL } from '../components/dkd-studio/sandboxClient';
import { getDefaultPiperVoiceId, piperNeuralTts } from './piperNeuralTts';

export interface VoiceOptionInfo {
  voiceURI: string;
  name: string;
  lang: string;
  isNatural: boolean;
  isLocal: boolean;
  qualityRank: number;
}

export interface VoiceLanguageMeta {
  code: string;
  bcp47: string;
  name: string;
  nativeName: string;
  samplePhrase: string;
}

export interface LiveVoicePreferences {
  voiceURI: string;
  /** Mémorise la voix préférée par langue (ex: { fr: '...', de: '...', ja: '...' }). */
  voiceURIsByLang: Record<string, string>;
  rate: number;
  pitch: number;
  handsFree: boolean;
  muted: boolean;
  showAllLanguages: boolean;
  /** '' = suivre la langue du menu (verrouillée) ; ou code ISO ('fr', 'en', 'de', ...). */
  voiceLanguage: string;
  /** Désactivé par défaut pour éviter tout mélange involontaire de langues. */
  autoDetectLanguage: boolean;
  /** Active Silero VAD v5 (réseau neuronal local sur l'appareil) pour la détection vocale et le barge-in. */
  useSileroVad: boolean;
  /** Active la voix neuronale open source Piper (0 € dans le navigateur, mise en cache locale). */
  usePiperNeural: boolean;
  /** Identifiant de la voix Piper choisie (ex: 'fr_FR-siwis-medium', 'fr_FR-tom-medium'). */
  piperVoiceId: string;
  /** Temps de silence laissé à l'utilisateur pour respirer/finir sa phrase (ms : 1200, 1800 ou 2600). */
  silenceGraceMs: number;
  /** Si activé, met le micro en pause pendant que l'IA parle (0 % écho sur haut-parleur fort). */
  strictAntiEcho: boolean;
}

export interface DetectedLanguageResult {
  code: string;
  confidence: 'high' | 'medium' | 'low';
  explicitRequest?: boolean;
}

export interface CloudflareTranscribeResult {
  text: string;
  detectedLanguage: string | null;
  model?: string;
}

export interface VoiceFallbackFilePayload {
  fileId: string;
  fileName: string;
  mimeType?: string;
  extractedText?: string;
  isPriority?: boolean;
}

/**
 * Transforme un nom de fichier technique long (ex: "173452_Chapitre_03_Final_v2.pdf")
 * en titre humain propre et lisible, sans extension ni caractères parasites.
 */
export function formatReadableVoiceDocTitle(rawName?: string | null): string {
  const cleaned = String(rawName || '')
    .trim()
    .replace(/\.[a-z0-9]{1,6}$/i, '')
    .replace(/^\d{10,14}[_-]+/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\b(?:final|copie|copy|v\d+|rev\d+|scan|export|download|telechargement)\b/gi, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (!cleaned) return '';
  return cleaned.length > 52 ? cleaned.slice(0, 49).trim() + '…' : cleaned;
}

/**
 * Catalogue des langues principales supportées nativement en écoute + synthèse + adaptation auto
 * (en complément de toutes les 60+ locales BCP-47 exposées par le navigateur/OS).
 */
export const VOICE_LANGUAGE_CATALOG: VoiceLanguageMeta[] = [
  {
    code: 'fr',
    bcp47: 'fr-FR',
    name: 'Français',
    nativeName: 'Français',
    samplePhrase: 'Bonjour ! Je suis prêt à discuter avec vous naturellement, dans votre langue.',
  },
  {
    code: 'en',
    bcp47: 'en-US',
    name: 'Anglais',
    nativeName: 'English',
    samplePhrase: 'Hello! I am ready to talk with you naturally and clearly, step by step.',
  },
  {
    code: 'de',
    bcp47: 'de-DE',
    name: 'Allemand',
    nativeName: 'Deutsch',
    samplePhrase: 'Hallo! Ich bin bereit, klar und natürlich auf Deutsch mit dir zu sprechen.',
  },
  {
    code: 'es',
    bcp47: 'es-ES',
    name: 'Espagnol',
    nativeName: 'Español',
    samplePhrase: '¡Hola! Estoy listo para conversar contigo de forma clara y natural.',
  },
  {
    code: 'zh',
    bcp47: 'zh-CN',
    name: 'Chinois',
    nativeName: '中文',
    samplePhrase: '你好！我已经准备好用清晰自然的中文和你实时对话。',
  },
  {
    code: 'ja',
    bcp47: 'ja-JP',
    name: 'Japonais',
    nativeName: '日本語',
    samplePhrase: 'こんにちは！自然でわかりやすい日本語でお話しする準備ができています。',
  },
  {
    code: 'ar',
    bcp47: 'ar-SA',
    name: 'Arabe',
    nativeName: 'العربية',
    samplePhrase: 'مرحباً! أنا مستعد للتحدث معك بوضوح وبشكل طبيعي باللغة العربية.',
  },
  {
    code: 'pt',
    bcp47: 'pt-PT',
    name: 'Portugais',
    nativeName: 'Português',
    samplePhrase: 'Olá! Estou pronto para conversar contigo de forma clara e natural em português.',
  },
  {
    code: 'it',
    bcp47: 'it-IT',
    name: 'Italien',
    nativeName: 'Italiano',
    samplePhrase: 'Ciao! Sono pronto a parlare con te in modo chiaro e naturale in italiano.',
  },
  {
    code: 'ru',
    bcp47: 'ru-RU',
    name: 'Russe',
    nativeName: 'Русский',
    samplePhrase: 'Привет! Я готов свободно и понятно общаться с тобой на русском языке.',
  },
  {
    code: 'ko',
    bcp47: 'ko-KR',
    name: 'Coréen',
    nativeName: '한국어',
    samplePhrase: '안녕하세요! 자연스럽고 명확한 한국어로 대화할 준비가 되었습니다.',
  },
  {
    code: 'nl',
    bcp47: 'nl-NL',
    name: 'Néerlandais',
    nativeName: 'Nederlands',
    samplePhrase: 'Hallo! Ik ben klaar om duidelijk en natuurlijk in het Nederlands met je te praten.',
  },
  {
    code: 'tr',
    bcp47: 'tr-TR',
    name: 'Turc',
    nativeName: 'Türkçe',
    samplePhrase: 'Merhaba! Seninle Türkçe olarak doğal ve net bir şekilde konuşmaya hazırım.',
  },
  {
    code: 'pl',
    bcp47: 'pl-PL',
    name: 'Polonais',
    nativeName: 'Polski',
    samplePhrase: 'Cześć! Jestem gotowy porozmawiać z Tobą naturalnie po polsku.',
  },
  {
    code: 'hi',
    bcp47: 'hi-IN',
    name: 'Hindi',
    nativeName: 'हिन्दी',
    samplePhrase: 'नमस्ते! मैं आपके साथ स्पष्ट और स्वाभाविक हिंदी में बात करने के लिए तैयार हूँ।',
  },
  {
    code: 'vi',
    bcp47: 'vi-VN',
    name: 'Vietnamien',
    nativeName: 'Tiếng Việt',
    samplePhrase: 'Xin chào! Tôi đã sẵn sàng trò chuyện tự nhiên bằng tiếng Việt với bạn.',
  },
  {
    code: 'id',
    bcp47: 'id-ID',
    name: 'Indonésien',
    nativeName: 'Bahasa Indonesia',
    samplePhrase: 'Halo! Saya siap berbicara dengan jelas dan alami dalam bahasa Indonesia.',
  },
  {
    code: 'uk',
    bcp47: 'uk-UA',
    name: 'Ukrainien',
    nativeName: 'Українська',
    samplePhrase: 'Привіт! Я готовий вільно та природно спілкуватися з тобою українською мовою.',
  },
  {
    code: 'sv',
    bcp47: 'sv-SE',
    name: 'Suédois',
    nativeName: 'Svenska',
    samplePhrase: 'Hej! Jag är redo att prata tydligt och naturligt med dig på svenska.',
  },
  {
    code: 'el',
    bcp47: 'el-GR',
    name: 'Grec',
    nativeName: 'Ελληνικά',
    samplePhrase: 'Γεια σου! Είμαι έτοιμος να συζητήσω μαζί σου φυσικά στα ελληνικά.',
  },
  {
    code: 'he',
    bcp47: 'he-IL',
    name: 'Hébreu',
    nativeName: 'עברית',
    samplePhrase: 'שלום! אני מוכן לשוחח איתך בצורה ברורה וטבעית בעברית.',
  },
  {
    code: 'th',
    bcp47: 'th-TH',
    name: 'Thaï',
    nativeName: 'ไทย',
    samplePhrase: 'สวัสดีครับ ผมพร้อมที่จะพูดคุยกับคุณเป็นภาษาไทยอย่างเป็นธรรมชาติแล้วครับ',
  },
  {
    code: 'sw',
    bcp47: 'sw-KE',
    name: 'Swahili',
    nativeName: 'Kiswahili',
    samplePhrase: 'Habari! Niko tayari kuzungumza nawe kwa uwazi na kwa urahisi kwa Kiswahili.',
  },
];

const EXTRA_BCP47_MAP: Record<string, string> = {
  da: 'da-DK',
  fi: 'fi-FI',
  no: 'nb-NO',
  nb: 'nb-NO',
  cs: 'cs-CZ',
  sk: 'sk-SK',
  hu: 'hu-HU',
  ro: 'ro-RO',
  bg: 'bg-BG',
  hr: 'hr-HR',
  sr: 'sr-RS',
  ca: 'ca-ES',
  ms: 'ms-MY',
  tl: 'fil-PH',
  fil: 'fil-PH',
  fa: 'fa-IR',
  ur: 'ur-PK',
  bn: 'bn-IN',
  ta: 'ta-IN',
  te: 'te-IN',
};

const LANGUAGE_NAME_TO_CODE: Record<string, string> = {
  french: 'fr',
  francais: 'fr',
  français: 'fr',
  english: 'en',
  anglais: 'en',
  german: 'de',
  allemand: 'de',
  deutsch: 'de',
  spanish: 'es',
  espagnol: 'es',
  espanol: 'es',
  español: 'es',
  chinese: 'zh',
  chinois: 'zh',
  mandarin: 'zh',
  japanese: 'ja',
  japonais: 'ja',
  arabic: 'ar',
  arabe: 'ar',
  portuguese: 'pt',
  portugais: 'pt',
  portugues: 'pt',
  italian: 'it',
  italien: 'it',
  italiano: 'it',
  russian: 'ru',
  russe: 'ru',
  korean: 'ko',
  coreen: 'ko',
  coréen: 'ko',
  dutch: 'nl',
  neerlandais: 'nl',
  néerlandais: 'nl',
  turkish: 'tr',
  turc: 'tr',
  polish: 'pl',
  polonais: 'pl',
  hindi: 'hi',
  vietnamese: 'vi',
  vietnamien: 'vi',
  indonesian: 'id',
  indonesien: 'id',
  ukrainian: 'uk',
  ukrainien: 'uk',
  swedish: 'sv',
  suedois: 'sv',
  greek: 'el',
  grec: 'el',
  hebrew: 'he',
  hebreu: 'he',
  thai: 'th',
  swahili: 'sw',
};

export function normalizeVoiceLanguageCode(raw?: string | null): string {
  const clean = String(raw || '').trim().toLowerCase();
  if (!clean) return 'fr';
  if (clean === 'auto') return 'auto';
  if (LANGUAGE_NAME_TO_CODE[clean]) return LANGUAGE_NAME_TO_CODE[clean];
  const primary = clean.split(/[-_]/)[0];
  if (primary === 'cmn' || primary === 'yue' || primary === 'zho') return 'zh';
  if (primary === 'jpn') return 'ja';
  if (primary === 'deu' || primary === 'ger') return 'de';
  if (primary === 'fra' || primary === 'fre') return 'fr';
  if (primary === 'eng') return 'en';
  if (primary === 'spa') return 'es';
  if (primary === 'ara') return 'ar';
  if (primary === 'por') return 'pt';
  if (primary === 'ita') return 'it';
  if (primary === 'rus') return 'ru';
  if (primary === 'kor') return 'ko';
  return primary.slice(0, 3);
}

export function getVoiceLanguageMeta(language?: string | null): VoiceLanguageMeta {
  const code = normalizeVoiceLanguageCode(language);
  const found = VOICE_LANGUAGE_CATALOG.find((l) => l.code === code);
  if (found) return found;
  return {
    code: code === 'auto' ? 'fr' : code,
    bcp47: getBcp47ForLanguage(code),
    name: code.toUpperCase(),
    nativeName: code.toUpperCase(),
    samplePhrase: VOICE_LANGUAGE_CATALOG[0].samplePhrase,
  };
}

export function getBcp47ForLanguage(language?: string | null): string {
  const raw = String(language || '').trim();
  if (/^[a-z]{2,3}-[A-Z]{2}$/.test(raw)) return raw;
  const code = normalizeVoiceLanguageCode(raw);
  const found = VOICE_LANGUAGE_CATALOG.find((l) => l.code === code);
  if (found) return found.bcp47;
  if (EXTRA_BCP47_MAP[code]) return EXTRA_BCP47_MAP[code];
  if (code && code !== 'auto') return `${code}-${code.toUpperCase()}`;
  return 'fr-FR';
}

const PREFS_STORAGE_KEY = 'studycloud_live_voice_prefs_v1';

export const DEFAULT_LIVE_VOICE_PREFS: LiveVoicePreferences = {
  voiceURI: '',
  voiceURIsByLang: {},
  rate: 1.02,
  pitch: 1.0,
  handsFree: true,
  muted: false,
  showAllLanguages: false,
  voiceLanguage: '',
  autoDetectLanguage: false,
  useSileroVad: true,
  usePiperNeural: true,
  piperVoiceId: '',
  silenceGraceMs: 1800,
  strictAntiEcho: false,
};

export function loadLiveVoicePreferences(): LiveVoicePreferences {
  if (typeof window === 'undefined') return { ...DEFAULT_LIVE_VOICE_PREFS };
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_LIVE_VOICE_PREFS };
    const parsed = JSON.parse(raw);
    const voiceURIsByLang: Record<string, string> = {};
    if (parsed?.voiceURIsByLang && typeof parsed.voiceURIsByLang === 'object') {
      for (const [k, v] of Object.entries(parsed.voiceURIsByLang)) {
        if (typeof k === 'string' && typeof v === 'string' && v.trim()) {
          voiceURIsByLang[k.toLowerCase().slice(0, 5)] = v;
        }
      }
    }
    const rawVoiceLang = typeof parsed?.voiceLanguage === 'string' ? parsed.voiceLanguage : '';
    const safeVoiceLang = rawVoiceLang.trim().toLowerCase();
    const parsedGrace =
      typeof parsed?.silenceGraceMs === 'number' && parsed.silenceGraceMs >= 900 && parsed.silenceGraceMs <= 4000
        ? Math.round(parsed.silenceGraceMs)
        : DEFAULT_LIVE_VOICE_PREFS.silenceGraceMs;
    return {
      voiceURI: typeof parsed?.voiceURI === 'string' ? parsed.voiceURI : '',
      voiceURIsByLang,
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
      voiceLanguage: safeVoiceLang,
      autoDetectLanguage:
        typeof parsed?.autoDetectLanguage === 'boolean' ? parsed.autoDetectLanguage : false,
      useSileroVad: typeof parsed?.useSileroVad === 'boolean' ? parsed.useSileroVad : true,
      usePiperNeural: typeof parsed?.usePiperNeural === 'boolean' ? parsed.usePiperNeural : true,
      piperVoiceId: typeof parsed?.piperVoiceId === 'string' ? parsed.piperVoiceId : '',
      silenceGraceMs: parsedGrace,
      strictAntiEcho: typeof parsed?.strictAntiEcho === 'boolean' ? parsed.strictAntiEcho : false,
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
 * Normalisation Unicode multilingue (préserve le chinois, japonais, arabe, russe, coréen, latin accentué).
 */
export function normalizeSpeechCompare(input: string): string {
  return String(input || '')
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Détecte automatiquement la langue d'une phrase parlée ou écrite :
 *  1. Demandes explicites de changement de langue (« parle en allemand », « speak Japanese »...)
 *  2. Scripts non-latins avec certitude immédiate (japonais, chinois, arabe, russe/ukrainien, coréen, hindi, grec, hébreu, thaï)
 *  3. Scoring lexical + diacritiques pour les langues latines (fr, en, de, es, pt, it, nl, tr)
 */
const EXPLICIT_LANG_PATTERNS: Array<{ code: string; regex: RegExp }> = [
  {
    code: 'en',
    regex:
      /\b(?:parle(?:r|z|-moi)?|parlons|r[ée]ponds?(?:-moi)?|explique(?:-moi)?|dis-moi|passe(?:r|z)?|repasse(?:r|z)?|mets(?:-toi)?|change(?:r)?|switch|speak|talk|answer)\s+(?:en\s+|in\s+|to\s+|à\s+l['’]|a\s+l['’])?(?:anglais|english)\b|\ben\s+anglais\s+(?:s['’]il\s+te\s+pla[îi]t|stp|svp)\b/i,
  },
  {
    code: 'fr',
    regex:
      /\b(?:speak|talk|answer|switch|sprich|habla|parle(?:r|z|-moi)?|parlons|r[ée]ponds?(?:-moi)?|passe(?:r|z)?|repasse(?:r|z)?|mets(?:-toi)?)\s+(?:in\s+|to\s+|auf\s+|en\s+|au\s+)?(?:french|fran[çc]ais|franz[öo]sisch|franc[ée]s)\b|\ben\s+fran[çc]ais\s+(?:s['’]il\s+te\s+pla[îi]t|stp|svp)\b/i,
  },
  {
    code: 'de',
    regex:
      /\b(?:parle(?:r|z|-moi)?|parlons|r[ée]ponds?(?:-moi)?|passe(?:r|z)?|speak|talk|switch|sprich|antworte)\s+(?:en\s+|in\s+|to\s+|auf\s+)?(?:allemand|german|deutsch)\b/i,
  },
  {
    code: 'es',
    regex:
      /\b(?:parle(?:r|z|-moi)?|parlons|r[ée]ponds?(?:-moi)?|passe(?:r|z)?|speak|talk|switch|habla|responde)\s+(?:en\s+|in\s+|to\s+)?(?:espagnol|spanish|espa[ñn]ol)\b/i,
  },
  {
    code: 'zh',
    regex:
      /(?:(?:parle(?:r|z|-moi)?|parlons|r[ée]ponds?(?:-moi)?|passe(?:r|z)?|speak|talk|switch)\s+(?:en\s+|in\s+|to\s+)?(?:chinois|mandarin|chinese)\b|用中文|说中文|讲中文)/i,
  },
  {
    code: 'ja',
    regex:
      /(?:(?:parle(?:r|z|-moi)?|parlons|r[ée]ponds?(?:-moi)?|passe(?:r|z)?|speak|talk|switch)\s+(?:en\s+|in\s+|to\s+)?(?:japonais|japanese)\b|日本語で)/i,
  },
  {
    code: 'ar',
    regex:
      /(?:(?:parle(?:r|z|-moi)?|parlons|r[ée]ponds?(?:-moi)?|passe(?:r|z)?|speak|talk|switch)\s+(?:en\s+|in\s+|to\s+)?(?:arabe|arabic)\b|بالعربية|تحدث بالعربية)/i,
  },
  {
    code: 'pt',
    regex:
      /\b(?:parle(?:r|z|-moi)?|parlons|r[ée]ponds?(?:-moi)?|passe(?:r|z)?|speak|talk|switch|fala|fale)\s+(?:en\s+|in\s+|to\s+|em\s+)?(?:portugais|portuguese|portugu[êe]s)\b/i,
  },
  {
    code: 'it',
    regex:
      /\b(?:parle(?:r|z|-moi)?|parlons|r[ée]ponds?(?:-moi)?|passe(?:r|z)?|speak|talk|switch|parla)\s+(?:en\s+|in\s+|to\s+)?(?:italien|italian|italiano)\b/i,
  },
  {
    code: 'ru',
    regex:
      /(?:(?:parle(?:r|z|-moi)?|parlons|r[ée]ponds?(?:-moi)?|passe(?:r|z)?|speak|talk|switch)\s+(?:en\s+|in\s+|to\s+)?(?:russe|russian)\b|по-русски)/i,
  },
  {
    code: 'ko',
    regex:
      /(?:(?:parle(?:r|z|-moi)?|parlons|r[ée]ponds?(?:-moi)?|passe(?:r|z)?|speak|talk|switch)\s+(?:en\s+|in\s+|to\s+)?(?:cor[ée]en|korean)\b|한국어로)/i,
  },
];

const LATIN_STOPWORDS: Record<string, Set<string>> = {
  fr: new Set([
    'je', 'tu', 'il', 'elle', 'nous', 'vous', 'ils', 'elles', 'bonjour', 'salut', 'merci',
    'est', 'suis', 'sont', 'etre', 'avoir', 'avec', 'pour', 'dans', 'mais', 'comment',
    'pourquoi', 'quand', 'quoi', 'oui', 'non', 'peux', 'veux', 'explique', 'cours', 'moi',
    'une', 'des', 'les', 'aux', 'sur', 'pas', 'plus', 'très', 'bien', 'tout', 'fait', 'cette',
    'donc', 'alors', 'parce', 'quel', 'quelle', 'voici', 'voilà', 'beaucoup', 'aujourd',
  ]),
  en: new Set([
    'the', 'and', 'you', 'that', 'this', 'with', 'for', 'from', 'have', 'are', 'was', 'were',
    'what', 'when', 'where', 'why', 'how', 'can', 'could', 'would', 'should', 'will', 'hello',
    'thanks', 'please', 'about', 'explain', 'help', 'want', 'need', 'know', 'think', 'good',
    'great', 'today', 'because', 'understand', 'meaning', 'difference', 'between', 'really',
  ]),
  de: new Set([
    'ich', 'du', 'er', 'sie', 'wir', 'ihr', 'und', 'oder', 'nicht', 'ist', 'sind', 'war',
    'haben', 'kann', 'kannst', 'bitte', 'danke', 'hallo', 'guten', 'wie', 'was', 'warum',
    'wann', 'wo', 'mit', 'für', 'von', 'auf', 'dem', 'den', 'der', 'die', 'das', 'ein',
    'eine', 'einen', 'mir', 'mich', 'dich', 'erkläre', 'verstehe', 'heute', 'aber', 'auch',
    'sehr', 'gut', 'schon', 'noch', 'wenn', 'weil', 'über', 'können', 'möchte',
  ]),
  es: new Set([
    'hola', 'gracias', 'por', 'favor', 'que', 'qué', 'como', 'cómo', 'donde', 'dónde',
    'cuando', 'cuándo', 'porque', 'para', 'con', 'sin', 'pero', 'muy', 'bien', 'bueno',
    'buenos', 'días', 'tardes', 'estoy', 'está', 'están', 'soy', 'eres', 'somos', 'tengo',
    'quiero', 'puedes', 'puede', 'explica', 'explícame', 'ayuda', 'todo', 'todos', 'esta',
    'este', 'esto', 'unas', 'unos', 'los', 'las', 'del', 'también', 'ahora', 'hoy', 'más',
  ]),
  pt: new Set([
    'olá', 'ola', 'obrigado', 'obrigada', 'você', 'voce', 'não', 'nao', 'sim', 'com', 'para',
    'por', 'uma', 'umas', 'uns', 'dos', 'das', 'isso', 'isto', 'aqui', 'muito', 'bem', 'bom',
    'dia', 'tarde', 'noite', 'estou', 'está', 'estão', 'sou', 'tenho', 'quero', 'pode',
    'podes', 'explica', 'ajuda', 'também', 'agora', 'hoje', 'mais', 'porque', 'como', 'tudo',
  ]),
  it: new Set([
    'ciao', 'grazie', 'prego', 'buongiorno', 'buonasera', 'che', 'cosa', 'come', 'dove',
    'quando', 'perché', 'perche', 'con', 'senza', 'per', 'sono', 'sei', 'siamo', 'hanno',
    'puoi', 'posso', 'voglio', 'spiega', 'spiegami', 'aiuto', 'molto', 'bene', 'tutto',
    'questo', 'questa', 'questi', 'degli', 'delle', 'della', 'dello', 'anche', 'oggi', 'allora',
  ]),
  nl: new Set([
    'hallo', 'dank', 'bedankt', 'alsjeblieft', 'het', 'een', 'van', 'voor', 'met', 'zijn',
    'niet', 'maar', 'ook', 'hoe', 'wat', 'waarom', 'wanneer', 'waar', 'kun', 'kunt', 'wil',
    'uitleggen', 'vandaag', 'heel', 'goed', 'deze', 'dat', 'omdat', 'naar', 'over',
  ]),
  tr: new Set([
    'merhaba', 'teşekkür', 'teşekkürler', 'lütfen', 'nasıl', 'neden', 'nedir', 'nerede',
    'evet', 'hayır', 'ben', 'sen', 'biz', 'siz', 'için', 'ile', 'ama', 'çok', 'güzel',
    'anlat', 'yardım', 'bugün', 'şimdi', 'bir', 'bu', 'şu', 'olarak', 'var', 'yok',
  ]),
};

export function detectSpokenLanguage(
  rawText: string,
  currentLanguage = 'fr'
): DetectedLanguageResult {
  const text = String(rawText || '').trim();
  const fallbackCode = normalizeVoiceLanguageCode(currentLanguage) === 'auto'
    ? 'fr'
    : normalizeVoiceLanguageCode(currentLanguage);

  if (text.length < 2) {
    return { code: fallbackCode, confidence: 'low' };
  }

  // 1. Demande explicite de changement de langue
  for (const rule of EXPLICIT_LANG_PATTERNS) {
    if (rule.regex.test(text)) {
      return { code: rule.code, confidence: 'high', explicitRequest: true };
    }
  }

  // 2. Détection par système d'écriture (fiabilité quasi 100 %)
  const jpKanaCount = (text.match(/[\u3040-\u309F\u30A0-\u30FF]/g) || []).length;
  const hanCount = (text.match(/[\u4E00-\u9FFF]/g) || []).length;
  const hangulCount = (text.match(/[\uAC00-\uD7AF\u1100-\u11FF]/g) || []).length;
  const arabicCount = (text.match(/[\u0600-\u06FF]/g) || []).length;
  const cyrillicCount = (text.match(/[\u0400-\u04FF]/g) || []).length;
  const devanagariCount = (text.match(/[\u0900-\u097F]/g) || []).length;
  const greekCount = (text.match(/[\u0370-\u03FF]/g) || []).length;
  const hebrewCount = (text.match(/[\u0590-\u05FF]/g) || []).length;
  const thaiCount = (text.match(/[\u0E00-\u0E7F]/g) || []).length;

  if (jpKanaCount >= 2 || (jpKanaCount >= 1 && hanCount >= 1)) {
    return { code: 'ja', confidence: 'high' };
  }
  if (hanCount >= 2) {
    return { code: 'zh', confidence: 'high' };
  }
  if (hangulCount >= 2) {
    return { code: 'ko', confidence: 'high' };
  }
  if (arabicCount >= 3) {
    return { code: 'ar', confidence: 'high' };
  }
  if (cyrillicCount >= 3) {
    const isUkrainian = /[іїєґ]/i.test(text);
    return { code: isUkrainian ? 'uk' : 'ru', confidence: 'high' };
  }
  if (devanagariCount >= 2) {
    return { code: 'hi', confidence: 'high' };
  }
  if (greekCount >= 3) {
    return { code: 'el', confidence: 'high' };
  }
  if (hebrewCount >= 3) {
    return { code: 'he', confidence: 'high' };
  }
  if (thaiCount >= 3) {
    return { code: 'th', confidence: 'high' };
  }

  // 3. Langues latines : score diacritiques + mots-outils
  const lower = text.toLowerCase();
  const words = lower
    .replace(/[^\p{L}']/gu, ' ')
    .split(/\s+/)
    .flatMap((w) => w.split("'"))
    .filter((w) => w.length >= 2);

  if (words.length === 0) {
    return { code: fallbackCode, confidence: 'low' };
  }

  const scores: Record<string, number> = {
    fr: 0,
    en: 0,
    de: 0,
    es: 0,
    pt: 0,
    it: 0,
    nl: 0,
    tr: 0,
  };

  for (const w of words) {
    for (const [langCode, dict] of Object.entries(LATIN_STOPWORDS)) {
      if (dict.has(w)) {
        scores[langCode] += w.length >= 4 ? 2.2 : 1.3;
      }
    }
  }

  // Indices diacritiques forts
  if (/[ßäöü]/.test(lower)) scores.de += 3.0;
  if (/[ñ¿¡]/.test(lower)) scores.es += 3.2;
  if (/[ãõ]/.test(lower)) scores.pt += 3.2;
  if (/[ğşıİ]/.test(text)) scores.tr += 3.2;
  if (/[œàùçéèê]/.test(lower)) scores.fr += 1.6;
  if (/\b(?:qu'|l'|d'|j'|c'|n'|s')/i.test(lower)) scores.fr += 2.2;
  if (/\b(?:don't|doesn't|isn't|aren't|can't|won't|i'm|you're|it's|we're)\b/i.test(lower)) {
    scores.en += 2.6;
  }

  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const [bestCode, bestScore] = ranked[0];
  const secondScore = ranked[1]?.[1] ?? 0;
  const margin = bestScore - secondScore;

  // Exiger une marge nette pour basculer hors de la langue courante
  if (bestCode === fallbackCode && bestScore >= 1.3) {
    return { code: bestCode, confidence: bestScore >= 3 ? 'high' : 'medium' };
  }
  if (bestScore >= 3.2 && margin >= 1.8) {
    return { code: bestCode, confidence: 'high' };
  }
  if (bestScore >= 2.2 && margin >= 1.4 && words.length >= 3) {
    return { code: bestCode, confidence: 'medium' };
  }

  return { code: fallbackCode, confidence: 'low' };
}

/**
 * Filtre anti-écho multilingue : distingue l'écho du haut-parleur d'une vraie interruption humaine.
 * Commandes strictes d'interruption (ne contient PAS « oui », « non », « ok », « bonjour », « continue »
 * que l'IA prononce fréquemment elle-même dans ses réponses).
 */
const STRICT_BARGE_IN_COMMAND_REGEX =
  /^(?:(?:stop|stopp|attends|attend|attendez|arrete|arrête|arrêtez|silence|excuse[-\s]?moi|excusez[-\s]?moi|pardon|minute|une\s+seconde|un\s+instant|wait|hold\s+on|pause|quiet|shut\s+up|warte|halt|moment|espera|para|aspetta|ferma|coupe|tais\s*toi|chut)(?=$|\s|[^\p{L}\p{N}])|待って|止めて|ちょっと|等等|停|توقف|انتظر|подожди|стоп|잠깐|멈춰)/iu;

/**
 * Détecte une commande explicite d'interruption vocale (« stop », « attends », « arrête », « pardon »...).
 */
export function isStrictBargeInCommand(transcript: string): boolean {
  const norm = normalizeSpeechCompare(transcript);
  if (!norm) return false;
  const wordCount = norm.split(' ').filter(Boolean).length;
  return wordCount <= 3 && STRICT_BARGE_IN_COMMAND_REGEX.test(norm);
}

/**
 * Détecte une pure commande d'arrêt silencieux (« stop », « arrête », « tais-toi », « pause »)
 * sans nouvelle question : l'IA se tait et attend tranquillement la suite sans répondre « stop ».
 */
export function isPureStopCommand(transcript: string): boolean {
  const norm = normalizeSpeechCompare(transcript);
  if (!norm) return false;
  return /^(?:(?:ok|oui|bon|eh|h[ée]|s\s*il\s+te\s+pla[îi]t|svp|stp|please)\s+)?(?:stop|stopp|arr[êe]te(?:\s+de\s+parler)?|arr[êe]tez(?:\s+de\s+parler)?|silence|pause|tais\s*toi|coupe|chut|quiet|shut\s+up|be\s+quiet|halt|para|ferma|止めて|停|توقف|стоп)(?:\s+(?:s\s*il\s+te\s+pla[îi]t|s\s*il\s+vous\s+pla[îi]t|stp|svp|please|un\s+peu|maintenant))?$/i.test(
    norm
  );
}

/**
 * Détecte les hallucinations classiques de Whisper sur un souffle, un silence ou un bruit faible
 * (ex: « Sous-titres réalisés par... », « Merci d'avoir regardé », « Amara.org », ponctuation seule),
 * ainsi que les micro-fragments de 1 à 2 lettres ou 1 à 2 mots purement parasites (« de », « la », « et le », « euh »).
 */
const WHISPER_HALLUCINATION_PATTERNS: RegExp[] = [
  /sous[-\s]?titr(?:es?|age)/i,
  /merci\s+d['’]avoir\s+regard[ée]/i,
  /merci\s+pour\s+votre\s+visionnage/i,
  /abonnez[-\s]?vous/i,
  /cliquez\s+sur\s+la\s+cloche/i,
  /amara\.org/i,
  /radio[-\s]?canada/i,
  /thank\s+you\s+for\s+watching/i,
  /thanks\s+for\s+watching/i,
  /please\s+subscribe/i,
  /subtitles?\s+by/i,
  /captions?\s+by/i,
  /^[\[(]?\s*(?:musique|music|applaudissements|applause|rires|laughter|silence|bruit|noise|♪+)\s*[\])]?$/i,
];

const IDEOGRAPHIC_SCRIPT_REGEX = /[\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF\u0E00-\u0E7F]/;

// Mots purement grammaticaux / hésitations / syllabes parasites qui ne forment jamais
// à eux seuls (1 ou 2 mots isolés) une vraie prise de parole destinée à l'IA.
const MICRO_NOISE_FUNCTION_WORDS = new Set([
  'euh', 'eu', 'hum', 'hmm', 'hm', 'mm', 'mmm', 'ah', 'oh', 'eh', 'he', 'ha', 'bah', 'ben', 'bof',
  'pff', 'hein', 'uh', 'um', 'er', 'erm', 'mh', 'mhm', 'ouf',
  'le', 'la', 'les', 'l', 'un', 'une', 'des', 'du', 'de', 'd', 'au', 'aux', 'a', 'et', 'ou',
  'en', 'y', 'je', 'j', 'tu', 'il', 'elle', 'on', 'nous', 'vous', 'ils', 'elles',
  'ce', 'cet', 'cette', 'ces', 'c', 'se', 's', 'sa', 'son', 'ses', 'ma', 'mon', 'mes',
  'ta', 'ton', 'tes', 'ne', 'n', 'me', 'm', 'te', 't', 'que', 'qui', 'qu', 'dont',
  'si', 'ni', 'car', 'or', 'donc', 'mais', 'par', 'pour', 'sur', 'sous', 'dans', 'avec', 'sans',
  'vers', 'chez', 'est', 'sont', 'etre', 'avoir', 'ca', 'cela', 'ceci',
  'the', 'an', 'of', 'to', 'in', 'at', 'by', 'for', 'and', 'but', 'is', 'it', 'we', 'you', 'they', 'so', 'as', 'if', 'be', 'my',
]);

export function isWhisperHallucinationOrNoise(rawText: string): boolean {
  const text = String(rawText || '').trim();
  if (!text) return true;
  const alnum = text.replace(/[^\p{L}\p{N}]/gu, '');
  const isIdeographic = IDEOGRAPHIC_SCRIPT_REGEX.test(alnum);
  // Bloquer systématiquement les micro-fragments de 1 à 2 lettres (ex: « de », « le », « la », « et », « ah », « un »)
  // qui passent parfois à travers le micro ou un écho résiduel (sauf idéogrammes CJK >= 2 caractères).
  if (isIdeographic ? alnum.length < 2 : alnum.length < 3) {
    return true;
  }
  for (const rx of WHISPER_HALLUCINATION_PATTERNS) {
    if (rx.test(text)) return true;
  }
  const foldedTokens = normalizeSpeechCompare(text)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(' ')
    .filter(Boolean);
  if (foldedTokens.length === 0) return true;

  // Bloquer les micro-fragments de 1 à 2 mots composés uniquement d'articles / pronoms / hésitations
  // (ex: « de la », « et le », « euh », « je ne », « c est », « et donc », « un de »).
  if (!isIdeographic && foldedTokens.length <= 2 && foldedTokens.every((tok) => MICRO_NOISE_FUNCTION_WORDS.has(tok))) {
    return true;
  }

  // Répétition mécanique du même caractère/syllabe (ex: "euh euh euh euh", "a a a a")
  if (foldedTokens.length >= 3 && new Set(foldedTokens).size === 1 && foldedTokens[0].length <= 3) {
    return true;
  }
  if (foldedTokens.length >= 4 && new Set(foldedTokens).size === 1) {
    return true;
  }
  return false;
}

/**
 * Calcule un délai de silence naturel avant d'envoyer la phrase à l'IA :
 *  - Laisse le temps de respirer (par défaut 1,8 s au lieu de 0,3 s).
 *  - Allonge automatiquement le délai (+700 ms) si la phrase est visiblement en cours
 *    (se termine par une conjonction, préposition, hésitation ou virgule : « et », « mais », « donc », « parce que », « euh »...).
 *  - Reste réactif (~950 ms) sur les réponses courtes complètes (« oui », « non », « merci », « bonjour »).
 */
const DANGLING_CONTINUATION_TAIL_REGEX =
  /(?:,|\.{2,}|…|\b(?:et|mais|ou|donc|or|ni|car|que|qui|quoi|qu['’]|parce\s+que|puisque|comme|quand|lorsque|si|alors|ensuite|puis|en\s+fait|du\s+coup|par\s+exemple|c['’]est[- ]à[- ]dire|euh+|hum+|hmm+|ben|bah|genre|pour|avec|sans|dans|sur|sous|vers|chez|de|du|des|d['’]|à|au|aux|un|une|le|la|les|l['’]|mon|ma|mes|ton|ta|tes|son|sa|ses|ce|cet|cette|ces|je|tu|il|elle|on|nous|vous|ils|elles|and|but|or|so|because|that|which|if|when|while|with|for|to|of|in|on|the|a|an|um+|uh+|like|und|aber|oder|weil|dass|wenn|mit|für|y|pero|porque|que|con|para))\s*$/i;

const SHORT_COMPLETE_UTTERANCE_REGEX =
  /^(?:oui|non|ok|d['’]?accord|merci(?:\s+beaucoup)?|bonjour|salut|bonsoir|coucou|super|parfait|tr[èe]s\s+bien|continue|poursuis|reprends|vas[-\s]?y|r[ée]p[èe]te|yes|no|okay|thanks|thank\s+you|hello|hi|go\s+on)$/i;

const HOLD_ON_CUE_REGEX =
  /^(?:attends?(?:\s+un\s+(?:peu|instant|moment))?|attendez|excuse(?:z)?[-\s]?(?:moi)?|pardon|une\s+seconde|un\s+instant|un\s+moment|minute|wait(?:\s+a\s+sec(?:ond)?)?|hold\s+on|one\s+second)$/i;

export function computeNaturalEndOfTurnDelayMs(
  transcript: string,
  baseGraceMs = 1800,
  isFinal = true
): number {
  const safeBase = Math.max(900, Math.min(4000, Math.round(baseGraceMs || 1800)));
  const trimmed = String(transcript || '').trim();
  if (!trimmed) return safeBase;

  // Interjection d'interruption (« attends », « excuse-moi », « une seconde ») :
  // l'utilisateur vient de couper l'IA pour formuler sa vraie question -> laisser un bon délai !
  if (HOLD_ON_CUE_REGEX.test(trimmed)) {
    return Math.min(3600, Math.max(2400, safeBase + 700));
  }

  // Phrase courte et complète (« bonjour », « oui », « merci », « continue ») -> réponse naturelle sans lourdeur
  if (isFinal && SHORT_COMPLETE_UTTERANCE_REGEX.test(trimmed)) {
    return Math.min(safeBase, 1000);
  }

  // Phrase visiblement inachevée / prise de respiration en milieu d'idée -> laisser +700 ms pour continuer !
  if (DANGLING_CONTINUATION_TAIL_REGEX.test(trimmed)) {
    return Math.min(3600, safeBase + 700 + (isFinal ? 0 : 250));
  }

  // Question ou exclamation complète (>= 4 mots) -> légèrement plus réactif tout en restant confortable
  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
  if (isFinal && wordCount >= 4 && /[?!؟！？]$/.test(trimmed)) {
    return Math.max(1150, Math.round(safeBase * 0.8));
  }

  // Si un fragment est encore en cours de stabilisation (interim), laisser un petit coussin supplémentaire
  return isFinal ? safeBase : Math.min(3400, safeBase + 250);
}

/**
 * Détecte si l'utilisateur demande en vocal de LANCER / CRÉER un support dans Mes Créations
 * (QCM, quiz, flashcards, fiche, carte mentale, vrai ou faux, exercices, devoir, infographie,
 * image, schéma ou document PDF) afin de déléguer directement au CreationAgent (modèle choisi).
 */
export function detectVoiceCreationRequest(transcript: string): { isCreation: boolean; label: string } {
  const raw = String(transcript || '').trim();
  if (raw.length < 4) return { isCreation: false, label: '' };
  const folded = normalizeSpeechCompare(raw)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  // Exclure les questions purement explicatives (« c'est quoi un QCM », « comment faire une carte mentale »)
  if (/^(?:c est quoi|qu est ce qu|comment (?:fonctionne|marche)|explique moi ce qu est|definis)\b/.test(folded)) {
    return { isCreation: false, label: '' };
  }

  const hasActionVerb =
    /\b(?:cree|creer|crees|creez|genere|generer|generes|generez|fais|faire|fait|faites|lance|lancer|lances|lancez|prepare|preparer|fabrique|fabriquer|construis|construire|realise|realiser|dessine|dessiner|produis|produire|redige|rediger|donne moi|je veux|je voudrais|j aimerais|peux tu|tu peux|n a qu a|va|allez|create|generate|make|build|launch|start|draw)\b/.test(
      folded
    );

  const targets: Array<{ rx: RegExp; label: string; needsVerb?: boolean }> = [
    { rx: /\b(?:qcm|quiz|quizz|questionnaire|questions a choix multiples)\b/, label: 'ton QCM' },
    { rx: /\b(?:vrai ou faux|vrai faux|true or false)\b/, label: 'ton Vrai ou Faux' },
    { rx: /\b(?:flashcards?|cartes? memoires?)\b/, label: 'tes cartes mémoires' },
    { rx: /\b(?:carte mentale|mind\s*map)\b/, label: 'ta carte mentale' },
    { rx: /\b(?:infographie|affiche pedagogique|poster)\b/, label: 'ton infographie' },
    { rx: /\b(?:fiche de resume|fiche resume|fiche de revision|fiche|resume structure|summary sheet)\b/, label: 'ta fiche de résumé', needsVerb: true },
    { rx: /\b(?:devoir complet|exercices? ecrits?|serie d exercices?|exercices?)\b/, label: 'tes exercices', needsVerb: true },
    { rx: /\b(?:document pdf|fichier pdf|pdf|support pdf)\b/, label: 'ton document PDF', needsVerb: true },
    { rx: /\b(?:image|photo|illustration|schema|dessin|visuel)\b/, label: 'ton image', needsVerb: true },
    { rx: /\b(?:creations?|support pedagogique|module de revision)\b/, label: 'ta création', needsVerb: true },
  ];

  for (const t of targets) {
    if (t.rx.test(folded)) {
      if (!t.needsVerb || hasActionVerb) {
        return { isCreation: true, label: t.label };
      }
    }
  }

  return { isCreation: false, label: '' };
}

/**
 * Détecte si l'appareil est un smartphone / tablette mobile (Android, iPhone, iPad).
 * Permet d'éviter les conflits matériels micro (getUserMedia vs SpeechRecognition)
 * et d'appliquer le déverrouillage audio tactile iOS/Android.
 */
export function isMobileVoiceDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i.test(ua)) {
    return true;
  }
  // iPadOS 13+ se présente comme Macintosh avec écran tactile multi-points
  if (typeof navigator.maxTouchPoints === 'number' && navigator.maxTouchPoints > 1 && /Macintosh/i.test(ua)) {
    return true;
  }
  return false;
}

// Élément <audio> unique réutilisé et déverrouillé sur geste tactile (indispensable sur iOS Safari & Android Chrome)
let sharedVoiceAudioElement: HTMLAudioElement | null = null;
const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

export function getSharedVoiceAudioElement(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  if (!sharedVoiceAudioElement) {
    const el = new Audio();
    el.preload = 'auto';
    (el as any).playsInline = true;
    el.setAttribute?.('playsinline', 'true');
    el.setAttribute?.('webkit-playsinline', 'true');
    sharedVoiceAudioElement = el;
  }
  return sharedVoiceAudioElement;
}

/**
 * Déverrouille SYNCHRONEMENT la lecture audio (<audio> + speechSynthesis) lors d'un clic/tap
 * utilisateur. Sans cet appel synchrone, iOS Safari et Android Chrome bloquent silencieusement
 * toute réponse vocale déclenchée après un appel réseau asynchrone.
 */
export function unlockMobileVoiceAudio(): void {
  if (typeof window === 'undefined') return;
  try {
    const el = getSharedVoiceAudioElement();
    if (el && el.paused) {
      const prevSrc = el.src;
      el.muted = true;
      el.src = SILENT_WAV_DATA_URI;
      const p = el.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          el.pause();
          el.muted = false;
          if (prevSrc && prevSrc !== SILENT_WAV_DATA_URI) {
            el.src = prevSrc;
          }
        }).catch(() => {
          el.muted = false;
        });
      } else {
        el.muted = false;
      }
    }
  } catch {
    // Non-bloquant
  }
  try {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.resume?.();
      if (!window.speechSynthesis.speaking) {
        const silent = new SpeechSynthesisUtterance('');
        silent.volume = 0;
        window.speechSynthesis.speak(silent);
      }
    }
  } catch {
    // Non-bloquant
  }
}

/**
 * Détecte une demande naturelle de reprise après une interruption accidentelle ou volontaire :
 * ex. « continue », « continue ce que tu étais en train de faire », « vas-y poursuis »,
 * « excuse-moi continue », « go on », « keep going », « sigue ».
 */
export function isResumeContinuationCommand(transcript: string): boolean {
  const norm = normalizeSpeechCompare(transcript);
  if (!norm || norm.length < 4) return false;
  const words = norm.split(' ').filter(Boolean);
  if (words.length > 14) return false;

  // Phrases explicites de reprise (« continue ce que tu faisais / disais / étais en train de faire »)
  if (
    /\b(?:continue|continuer|continues|continuez|continuons|poursuis|poursuivre|reprends|reprendre)\b.*\b(?:faisais|disais|expliquais|train de|avant|la suite|ou tu|etais|étais|tu viens|explication|cours|reponse|réponse)\b/i.test(
      norm
    )
  ) {
    return true;
  }

  // Formules courtes de reprise (« continue », « vas-y continue », « pardon continue », « go on »)
  if (words.length <= 7) {
    if (
      /^(?:(?:oui|ok|d accord|daccord|excuse moi|excuse|pardon|desole|désolé|vas y|vasy|allez|tu peux|svp|stp|non rien|rien|c est bon|je voulais pas te couper|je ne voulais pas te couper|te couper)\s+)*(?:continue|continuer|continues|continuez|continuons|poursuis|reprends|vas y|go on|keep going|carry on|continue please|please continue|sigue|continua|weiter|mach weiter)(?:\s+(?:stp|svp|s il te plait|please|la suite|un peu))?$/i.test(
        norm
      )
    ) {
      return true;
    }
  }

  return false;
}

function foldAccentsForEcho(input: string): string {
  return normalizeSpeechCompare(input)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function charTrigramContainment(needle: string, haystack: string): number {
  const a = needle.replace(/\s+/g, ' ').trim();
  const b = haystack.replace(/\s+/g, ' ').trim();
  if (a.length < 5 || b.length < 5) return 0;
  const hayTrigrams = new Set<string>();
  for (let i = 0; i <= b.length - 3; i++) {
    hayTrigrams.add(b.slice(i, i + 3));
  }
  let hits = 0;
  let total = 0;
  for (let i = 0; i <= a.length - 3; i++) {
    total++;
    if (hayTrigrams.has(a.slice(i, i + 3))) hits++;
  }
  return total > 0 ? hits / total : 0;
}

export function isLikelyAiSpeakerEcho(heard: string, aiSpokenWindow: string, strict = false): boolean {
  const normHeard = normalizeSpeechCompare(heard);
  if (!normHeard) return true;
  if (isWhisperHallucinationOrNoise(normHeard)) return true;

  const normAi = normalizeSpeechCompare(aiSpokenWindow);
  if (!normAi) return false;

  const foldedHeard = foldAccentsForEcho(normHeard);
  const foldedAi = foldAccentsForEcho(normAi);

  // Commandes explicites d'arrêt (« stop », « attends », « arrête », « silence ») exonérées
  // UNIQUEMENT si l'IA elle-même n'est pas en train de prononcer ce mot exact.
  if (!strict && isStrictBargeInCommand(normHeard) && !foldedAi.includes(foldedHeard)) {
    return false;
  }

  if (foldedHeard.length >= 3 && (normAi.includes(normHeard) || foldedAi.includes(foldedHeard))) {
    return true;
  }

  // Pour les écritures sans espaces (chinois/japonais/thaï), comparer par bigrammes
  if (IDEOGRAPHIC_SCRIPT_REGEX.test(normHeard)) {
    const compactHeard = normHeard.replace(/\s+/g, '');
    const compactAi = normAi.replace(/\s+/g, '');
    if (compactHeard.length >= 2 && compactAi.includes(compactHeard)) return true;
    let hits = 0;
    let total = 0;
    for (let i = 0; i <= compactHeard.length - 2; i++) {
      total++;
      if (compactAi.includes(compactHeard.slice(i, i + 2))) hits++;
    }
    return total > 0 && hits / total >= (strict ? 0.55 : 0.65);
  }

  const allHeardTokens = foldedHeard.split(' ').filter(Boolean);
  const allAiTokens = foldedAi.split(' ').filter(Boolean);
  const aiAllSet = new Set(allAiTokens);

  const heardWords = allHeardTokens.filter((w) => w.length >= 3);
  if (heardWords.length === 0) {
    // Tous les tokens font <= 2 lettres (ex: « de la », « et le ») : si au moins un apparaît dans la voix IA -> écho
    return allHeardTokens.every((t) => aiAllSet.has(t)) || foldedAi.includes(foldedHeard);
  }

  const aiWordsArr = allAiTokens.filter((w) => w.length >= 3);
  const aiWordsSet = new Set(aiWordsArr);
  let matched = 0;
  for (const w of heardWords) {
    if (aiWordsSet.has(w)) {
      matched += 1;
    } else if (w.length >= 4) {
      // Tolérance aux petites déformations acoustiques (ex: « cours » vs « cour », « transformé » vs « transforme »)
      const prefix = w.slice(0, Math.max(3, w.length - 2));
      if (
        aiWordsArr.some(
          (aw) =>
            aw.length >= 4 &&
            (aw.startsWith(prefix) || w.startsWith(aw.slice(0, Math.max(3, aw.length - 2))))
        )
      ) {
        matched += 0.85;
      }
    }
  }

  // 1 seul mot entendu dans la fenêtre d'écho : s'il figure dans le texte récent de l'IA -> écho garanti
  if (heardWords.length === 1 && matched >= 0.8) return true;
  // 2 mots courts dans la fenêtre stricte (ex: « le cours », « en fait ») : dès qu'un mot significatif colle -> écho
  if (strict && heardWords.length === 2 && matched >= 0.85) return true;
  if (matched / heardWords.length >= (strict ? 0.30 : 0.45)) {
    return true;
  }

  // Comparaison phonétique par trigrammes dès 5 caractères : attrape l'écho déformé par la réverbération de la pièce
  if (foldedHeard.length >= 5) {
    const trigramRatio = charTrigramContainment(foldedHeard, foldedAi);
    if (trigramRatio >= (strict ? 0.48 : 0.62)) {
      return true;
    }
  }

  return false;
}

/**
 * Décide si ce que le micro vient de capter pendant que l'IA parle est une VRAIE interruption
 * humaine (et non l'écho des haut-parleurs ou un micro-fragment parasite de 2 lettres / 2 mots).
 * - Exige TOUJOURS une vérification anti-écho complète (même avec AEC navigateur, qui laisse parfois
 *   passer la réverbération de la pièce ou la fin d'une phrase précédente).
 * - Accepte :
 *     1) Une commande d'arrêt explicite (« stop », « attends », « arrête », « silence », « pardon »)
 *        absente de ce que l'IA vient de dire ; OU
 *     2) Une vraie phrase humaine (>= 2 mots significatifs avec AEC, >= 3 mots sans AEC)
 *        avec recouvrement quasi nul sur le discours de l'IA.
 */
export function isGenuineHumanBargeIn(
  heard: string,
  fullAiText: string,
  currentPhrase: string,
  usingBrowserAec: boolean
): boolean {
  if (isWhisperHallucinationOrNoise(heard)) return false;

  const normHeard = normalizeSpeechCompare(heard);
  const foldedHeard = foldAccentsForEcho(normHeard);
  const compactAlnum = foldedHeard.replace(/\s+/g, '');
  const isIdeographic = IDEOGRAPHIC_SCRIPT_REGEX.test(normHeard);
  if (isIdeographic ? compactAlnum.length < 2 : compactAlnum.length < 3) {
    return false;
  }

  const combinedAi = `${currentPhrase} ${fullAiText}`.trim();
  const foldedRecentAi = foldAccentsForEcho(`${currentPhrase} ${fullAiText.slice(-260)}`.trim());
  const foldedCombinedAi = foldAccentsForEcho(combinedAi);

  // 1. Commande d'interruption explicite (« stop », « attends », « arrête », « pardon »)
  if (isStrictBargeInCommand(normHeard)) {
    if (foldedRecentAi && foldedRecentAi.includes(foldedHeard)) {
      return false;
    }
    return true;
  }

  // 2. Filtre anti-écho strict systématique (y compris avec AEC navigateur)
  if (combinedAi && isLikelyAiSpeakerEcho(normHeard, combinedAi, true)) {
    return false;
  }

  if (isIdeographic) {
    return compactAlnum.length >= (usingBrowserAec ? 3 : 4);
  }

  // 3. Exiger une vraie prise de parole humaine substantielle (jamais 2 lettres ni 1-2 mots d'écho)
  const allTokens = foldedHeard.split(' ').filter(Boolean);
  const meaningfulWords = allTokens.filter((w) => w.length >= 3 && !MICRO_NOISE_FUNCTION_WORDS.has(w));

  if (usingBrowserAec) {
    if (meaningfulWords.length < 2 && compactAlnum.length < 10) {
      return false;
    }
  } else {
    if (meaningfulWords.length < 3 && (meaningfulWords.length < 2 || compactAlnum.length < 14)) {
      return false;
    }
  }

  if (meaningfulWords.length === 0) return false;

  // Vérification finale d'indépendance lexicale et phonétique vis-à-vis de la parole IA
  if (foldedCombinedAi) {
    const aiWordSet = new Set(foldedCombinedAi.split(' ').filter((w) => w.length >= 3));
    let overlap = 0;
    for (const w of meaningfulWords) {
      if (aiWordSet.has(w)) overlap++;
    }
    const maxOverlapRatio = usingBrowserAec ? 0.25 : 0.20;
    if (overlap / meaningfulWords.length > maxOverlapRatio) {
      return false;
    }
    if (foldedHeard.length >= 6) {
      const triRatio = charTrigramContainment(foldedHeard, foldedCombinedAi);
      if (triRatio >= (usingBrowserAec ? 0.45 : 0.38)) {
        return false;
      }
    }
  }

  return true;
}

/**
 * Classe les voix système disponibles en mettant les voix naturelles/neuronales en tête.
 */
function scoreVoiceQuality(v: SpeechSynthesisVoice, targetLangPrefix: string): number {
  const name = (v.name || '').toLowerCase();
  const lang = (v.lang || '').toLowerCase();
  const targetBcp = getBcp47ForLanguage(targetLangPrefix).toLowerCase();
  let score = 0;

  if (lang === targetBcp) {
    score += 45;
  } else if (lang.startsWith(`${targetLangPrefix}-`) || lang === targetLangPrefix) {
    score += 35;
  }

  if (name.includes('natural') || name.includes('neural') || name.includes('online')) score += 50;
  if (name.includes('google')) score += 35;
  if (name.includes('enhanced') || name.includes('premium') || name.includes('siri')) score += 30;
  if (
    name.includes('denise') ||
    name.includes('henri') ||
    name.includes('eloise') ||
    name.includes('thomas') ||
    name.includes('amelie') ||
    name.includes('audrey') ||
    name.includes('aria') ||
    name.includes('guy') ||
    name.includes('katja') ||
    name.includes('conrad') ||
    name.includes('xiaoxiao') ||
    name.includes('nanami') ||
    name.includes('elvira') ||
    name.includes('zariyah')
  ) {
    score += 20;
  }
  if (v.default && lang.startsWith(targetLangPrefix)) score += 6;
  return score;
}

export function getAvailableSpeechVoices(
  language = 'fr',
  includeAllLanguages = false
): VoiceOptionInfo[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  const raw = window.speechSynthesis.getVoices() || [];
  if (raw.length === 0) return [];

  const langPrefix = normalizeVoiceLanguageCode(language);
  const effectivePrefix = langPrefix === 'auto' ? 'fr' : langPrefix;

  const filtered = includeAllLanguages
    ? raw
    : raw.filter((v) => (v.lang || '').toLowerCase().startsWith(effectivePrefix));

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
          .replace(/\s+Online\s+\(Natural\)\s*-\s*[^)]+\)?/i, ' (Naturelle)')
          .replace(/\s+\(Natural\)/i, ' (Naturelle)')
          .trim(),
        lang: v.lang || effectivePrefix,
        isNatural,
        isLocal: Boolean(v.localService),
        qualityRank: scoreVoiceQuality(v, effectivePrefix),
      };
    })
    .sort((a, b) => b.qualityRank - a.qualityRank || a.name.localeCompare(b.name));
}

export function resolveSpeechSynthesisVoice(
  voiceURI: string,
  language = 'fr',
  voiceURIsByLang?: Record<string, string>
): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices() || [];
  if (voices.length === 0) return null;

  const langPrefix = normalizeVoiceLanguageCode(language);
  const effectivePrefix = langPrefix === 'auto' ? 'fr' : langPrefix;

  // 1. Priorité à la voix mémorisée pour CETTE langue précise
  const savedForLang = voiceURIsByLang?.[effectivePrefix];
  if (savedForLang) {
    const exactLangVoice = voices.find((v) => v.voiceURI === savedForLang);
    if (exactLangVoice && (exactLangVoice.lang || '').toLowerCase().startsWith(effectivePrefix)) {
      return exactLangVoice;
    }
  }

  // 2. Utiliser voiceURI si sa langue correspond à la langue parlée active
  // (sinon, en cas de changement de langue automatique, choisir une vraie voix de la nouvelle langue !)
  if (voiceURI) {
    const exact = voices.find((v) => v.voiceURI === voiceURI);
    if (exact && (exact.lang || '').toLowerCase().startsWith(effectivePrefix)) {
      return exact;
    }
  }

  // 3. Meilleure voix naturelle/neuronale disponible pour la langue active
  const matching = voices.filter((v) => (v.lang || '').toLowerCase().startsWith(effectivePrefix));
  if (matching.length > 0) {
    return [...matching].sort(
      (a, b) => scoreVoiceQuality(b, effectivePrefix) - scoreVoiceQuality(a, effectivePrefix)
    )[0] || null;
  }

  // 4. Repli sur voiceURI choisi ou meilleure voix disponible
  if (voiceURI) {
    const fallbackExact = voices.find((v) => v.voiceURI === voiceURI);
    if (fallbackExact) return fallbackExact;
  }
  return [...voices].sort(
    (a, b) => scoreVoiceQuality(b, effectivePrefix) - scoreVoiceQuality(a, effectivePrefix)
  )[0] || null;
}

/**
 * Transforme du texte Markdown + LaTeX en parole fluide et naturelle, localisée selon la langue active.
 */
export function cleanTextForOralSpeech(rawText: string, language = 'fr'): string {
  if (!rawText) return '';
  let text = String(rawText);
  const code = normalizeVoiceLanguageCode(language);

  const codeBlockNotice =
    code === 'en'
      ? ' Here is an example shown on screen. '
      : code === 'de'
      ? ' Hier ist ein Beispiel auf dem Bildschirm. '
      : code === 'es'
      ? ' Aquí tienes un ejemplo en pantalla. '
      : code === 'zh'
      ? ' 屏幕上显示了一个示例。 '
      : code === 'ja'
      ? ' 画面に例を表示しています。 '
      : code === 'ar'
      ? ' إليك مثالاً معروضاً على الشاشة. '
      : code === 'pt'
      ? ' Aqui está um exemplo exibido na tela. '
      : code === 'it'
      ? ' Ecco un esempio mostrato sullo schermo. '
      : code === 'ru'
      ? ' Вот пример на экране. '
      : ' Voici un exemple affiché à l’écran. ';

  text = text.replace(/```[\s\S]*?```/g, codeBlockNotice);

  // Nettoyer les formules LaTeX les plus fréquentes
  const mathWords =
    code === 'en'
      ? { over: 'over', sqrt: 'square root of', times: 'times', div: 'divided by', sq: 'squared', cb: 'cubed', gives: 'gives' }
      : code === 'de'
      ? { over: 'durch', sqrt: 'Wurzel aus', times: 'mal', div: 'geteilt durch', sq: 'zum Quadrat', cb: 'hoch drei', gives: 'ergibt' }
      : code === 'es'
      ? { over: 'sobre', sqrt: 'raíz cuadrada de', times: 'por', div: 'dividido por', sq: 'al cuadrado', cb: 'al cubo', gives: 'da' }
      : { over: 'sur', sqrt: 'racine de', times: 'fois', div: 'divisé par', sq: 'au carré', cb: 'au cube', gives: 'donne' };

  text = text.replace(/\\boxed\{([^{}]+)\}/g, '$1');
  text = text.replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, `$1 ${mathWords.over} $2`);
  text = text.replace(/\\sqrt\{([^{}]+)\}/g, `${mathWords.sqrt} $1`);
  text = text.replace(/\\times|\\cdot/g, ` ${mathWords.times} `);
  text = text.replace(/\\div/g, ` ${mathWords.div} `);
  text = text.replace(/\\pm/g, ' ± ');
  text = text.replace(/\\leq|\\le/g, ' <= ');
  text = text.replace(/\\geq|\\ge/g, ' >= ');
  text = text.replace(/\\neq/g, ' != ');
  text = text.replace(/\\approx/g, ' ≈ ');
  text = text.replace(/\\infty/g, ' ∞ ');
  text = text.replace(/\\pi\b/g, ' pi ');
  text = text.replace(/\\Delta\b/g, ' delta ');
  text = text.replace(/\\alpha\b/g, ' alpha ');
  text = text.replace(/\\beta\b/g, ' beta ');
  text = text.replace(/\\theta\b/g, ' theta ');
  text = text.replace(/\\lambda\b/g, ' lambda ');
  text = text.replace(/\\rightarrow|\\to|\\Rightarrow|\\Leftrightarrow/g, ` ${mathWords.gives} `);
  text = text.replace(/\^2\b/g, ` ${mathWords.sq}`);
  text = text.replace(/\^3\b/g, ` ${mathWords.cb}`);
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

  // Éviter la lecture orale mécanique d'extensions de fichiers ou de chaînes avec underscores
  text = text.replace(/\b([\p{L}\p{N}-]{2,})\.(?:pdf|docx?|pptx?|xlsx?|csv|txt|md|png|jpe?g|webp|mp3|mp4)\b/giu, '$1');
  text = text.replace(/([\p{L}\p{N}])_([\p{L}\p{N}])/gu, '$1 $2');

  // Retirer les emojis / pictogrammes pour éviter qu'ils ne soient épelés à voix haute
  text = text.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, '');

  // Normaliser espaces et sauts de ligne
  const sep = code === 'zh' || code === 'ja' ? '。' : '. ';
  text = text.replace(/\n+/g, sep);
  text = text.replace(/\.\s*\./g, '.');
  text = text.replace(/。+/g, '。');
  text = text.replace(/\s{2,}/g, ' ').trim();

  return text;
}

/**
 * Lit un court extrait de démonstration dans la langue sélectionnée pour tester une voix.
 */
export function previewSpeechVoice(
  voiceURI: string,
  rate: number,
  pitch: number,
  language = 'fr',
  voiceURIsByLang?: Record<string, string>
): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const meta = getVoiceLanguageMeta(language);
    const u = new SpeechSynthesisUtterance(meta.samplePhrase);
    const voice = resolveSpeechSynthesisVoice(voiceURI, meta.code, voiceURIsByLang);
    if (voice) {
      u.voice = voice;
      u.lang = voice.lang;
    } else {
      u.lang = meta.bcp47;
    }
    u.rate = rate;
    u.pitch = pitch;
    window.speechSynthesis.speak(u);
  } catch {
    // Non-bloquant
  }
}

// Cache de session pour éviter tout appel réseau inutile sur une langue sans TTS serveur configuré
const serverTtsFallbackLangs = new Map<string, number>();
const SERVER_TTS_FALLBACK_TTL_MS = 5 * 60 * 1000;

async function fetchServerNeuralTtsBlob(
  text: string,
  language: string,
  speed: number,
  signal: AbortSignal
): Promise<Blob | null> {
  const lang = normalizeVoiceLanguageCode(language || 'fr');
  const cachedFallbackAt = serverTtsFallbackLangs.get(lang);
  if (cachedFallbackAt && Date.now() - cachedFallbackAt < SERVER_TTS_FALLBACK_TTL_MS) {
    return null;
  }
  const sessionToken = getStudyCloudSessionToken();
  if (!SANDBOX_WORKER_URL || !sessionToken) return null;

  try {
    const res = await fetch(`${SANDBOX_WORKER_URL}/api/voice/speak`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sessionToken}`,
      },
      body: JSON.stringify({
        text: text.slice(0, 680),
        language: lang,
        speed,
      }),
      signal,
    });
    if (res.status === 402 || res.status === 403) {
      serverTtsFallbackLangs.set(lang, Date.now());
      return null;
    }
    if (!res.ok) return null;
    const remHdr = res.headers.get('X-Credits-Remaining');
    if (remHdr && typeof window !== 'undefined') {
      const remNum = Number(remHdr);
      if (Number.isFinite(remNum)) {
        window.dispatchEvent(new CustomEvent('studycloud:credits-updated', { detail: { remainingCredits: remNum } }));
      }
    }
    const ct = String(res.headers.get('Content-Type') || '').toLowerCase();
    if (ct.includes('application/json')) {
      const data = await res.json().catch(() => null);
      if (data?.fallbackToBrowserTts) {
        serverTtsFallbackLangs.set(lang, Date.now());
      }
      return null;
    }
    if (ct.startsWith('audio/')) {
      const blob = await res.blob();
      if (blob.size > 128) return blob;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Lecteur vocal en streaming phrase par phrase (multilingue : Latin, CJK, Arabe, Cyrillique) :
 * - Utilise en priorité la voix neurale serveur lue via `<audio>` (active l'annulation d'écho
 *   matérielle AEC du navigateur + préchargement de la phrase N+1 sans coupure).
 * - Bascule automatiquement et à 0 ms de latence sur `window.speechSynthesis` si le serveur
 *   signale le mode navigateur (ex: français sans clé externe) ou hors-ligne.
 * - Intègre un chien de garde anti-blocage Chrome/Mobile (`onend` jamais perdu) et mémorise
 *   le reste non prononcé pour une reprise instantanée (« continue ce que tu faisais »).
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
  private speechWatchdogTimer: ReturnType<typeof setTimeout> | null = null;
  private activeUtterance: SpeechSynthesisUtterance | null = null;
  private activeAudioUrl: string | null = null;
  private activeAudioToken = 0;
  private usingBrowserAec = false;
  private browserOnly = false;
  private currentPhrase = '';
  private currentPhraseStartedAt = 0;
  private prefetchAbort: AbortController | null = null;
  private prefetchedChunk: { text: string; promise: Promise<Blob | null> } | null = null;
  private onSpeakingChange?: (speaking: boolean, currentPhrase: string) => void;
  private onAllFinished?: () => void;

  constructor(options: {
    prefs: LiveVoicePreferences;
    language: string;
    browserOnly?: boolean;
    onSpeakingChange?: (speaking: boolean, currentPhrase: string) => void;
    onAllFinished?: () => void;
  }) {
    this.prefs = options.prefs;
    this.language = normalizeVoiceLanguageCode(options.language || 'fr');
    this.browserOnly = Boolean(options.browserOnly);
    this.onSpeakingChange = options.onSpeakingChange;
    this.onAllFinished = options.onAllFinished;
  }

  public isUsingBrowserAecAudio(): boolean {
    return this.usingBrowserAec;
  }

  /**
   * Retourne les phrases restantes non encore lues afin de permettre une reprise fluide
   * si l'utilisateur interrompt l'IA puis dit « continue ce que tu étais en train de faire ».
   */
  public getRemainingUnspokenText(): string {
    const parts: string[] = [];
    // Phrase en cours : conserver ce qui n'a pas encore été entendu plutôt que
    // de perdre la fin de la phrase (ancien seuil 2200 ms) ou de tout rejouer.
    // - Piper `<audio>` (AEC) : estimer la position lue via currentTime/duration.
    // - Voix OS (speechSynthesis) : pas de position disponible, rejouer la phrase
    //   en cours (répétition bornée à une phrase, préférable à un trou dans la réponse).
    if (this.currentPhrase) {
      const audioEl = getSharedVoiceAudioElement();
      const frac =
        this.usingBrowserAec && audioEl && Number.isFinite(audioEl.duration) && audioEl.duration > 0
          ? audioEl.currentTime / audioEl.duration
          : 0;
      if (frac > 0.05 && frac < 0.92) {
        const words = this.currentPhrase.trim().split(/\s+/).filter(Boolean);
        const rest = words.slice(Math.floor(words.length * frac)).join(' ').trim();
        if (rest.length >= 6) parts.push(rest);
      } else {
        parts.push(this.currentPhrase);
      }
    }
    if (this.queue.length > 0) {
      parts.push(...this.queue);
    }
    return parts.join(' ').trim();
  }

  /**
   * Relit immédiatement un texte restant sauvegardé (0 ms d'attente serveur) suite à « continue ».
   */
  public speakRemainderNow(remainingText: string): void {
    const cleaned = String(remainingText || '').trim();
    if (!cleaned || this.prefs.muted) {
      this.onSpeakingChange?.(false, '');
      this.onAllFinished?.();
      return;
    }
    this.stop(false);
    this.spokenCursor = 0;
    this.isFlushed = true;
    const parts = cleaned.match(/[^.!?。！？؟]+[.!?。！？؟]*\s*/g) || [cleaned];
    for (const p of parts) {
      const trimmed = p.trim();
      if (trimmed.length >= 2) this.queue.push(trimmed);
    }
    if (this.queue.length === 0) {
      this.onSpeakingChange?.(false, '');
      this.onAllFinished?.();
      return;
    }
    this.pumpQueue();
  }

  public updateConfig(prefs: LiveVoicePreferences, language: string): void {
    this.prefs = prefs;
    this.language = normalizeVoiceLanguageCode(language || 'fr');
    if (prefs.muted && this.isSpeakingNow) {
      this.stop(false);
    }
  }

  public setActiveLanguage(language: string): void {
    const code = normalizeVoiceLanguageCode(language);
    if (code && code !== 'auto') {
      this.language = code;
    }
  }

  public resetForNewTurn(): void {
    this.stop(false);
    this.spokenCursor = 0;
    this.isFlushed = false;
  }

  public feedStreamingText(rawFullText: string): void {
    if (this.prefs.muted) return;
    const clean = cleanTextForOralSpeech(rawFullText, this.language);
    if (clean.length <= this.spokenCursor) return;

    // Auto-adapter la voix TTS si l'IA répond dans une autre langue que la langue initiale
    if (this.prefs.autoDetectLanguage && clean.length >= 16) {
      const detected = detectSpokenLanguage(clean.slice(0, 180), this.language);
      if (detected.confidence === 'high' && detected.code !== this.language) {
        this.language = detected.code;
      }
    }

    const unseen = clean.slice(this.spokenCursor);
    // Supporte la ponctuation latine (. ! ?), CJK (。 ！ ？) et arabe (؟)
    const sentenceRegex = /[^.!?\n。！？؟]+[.!?。！？؟]+(?:\s*|$)/g;
    let match: RegExpExecArray | null = null;
    let consumed = 0;

    while ((match = sentenceRegex.exec(unseen)) !== null) {
      const chunk = match[0].trim();
      if (chunk.length >= 2) {
        this.queue.push(chunk);
      }
      consumed = match.index + match[0].length;
    }

    // Premier démarrage ultra-réactif : lancer la synthèse dès la toute première proposition (~3-5 mots)
    if (consumed === 0 && this.spokenCursor === 0 && unseen.length >= 14) {
      const firstClause = /^[^,;:—\n，、]{10,85}[,;:—\n，、]\s*/.exec(unseen);
      if (firstClause) {
        const chunk = firstClause[0].trim();
        if (chunk.length >= 10) {
          this.queue.push(chunk);
          consumed = firstClause[0].length;
        }
      } else if (unseen.length >= 48) {
        const cutFirst = unseen.lastIndexOf(' ', 46);
        if (cutFirst >= 24) {
          const chunk = unseen.slice(0, cutFirst).trim();
          if (chunk) {
            this.queue.push(chunk);
            consumed = cutFirst + 1;
          }
        }
      }
    }

    // Si une très longue phrase sans ponctuation dépasse 120 caractères, couper proprement
    if (consumed === 0 && unseen.length > 120) {
      const cutIdx = Math.max(
        unseen.lastIndexOf(',', 110),
        unseen.lastIndexOf('，', 110),
        unseen.lastIndexOf('、', 110),
        unseen.lastIndexOf(' ', 110)
      );
      if (cutIdx > 25) {
        const chunk = unseen.slice(0, cutIdx + 1).trim();
        if (chunk) this.queue.push(chunk);
        consumed = cutIdx + 1;
      }
    }

    if (consumed > 0) {
      this.spokenCursor += consumed;
      if (this.isSpeakingNow) {
        // Pré-synthétiser immédiatement la phrase suivante pendant que la courante joue -> 0 ms de pause !
        if (!this.prefetchedChunk) {
          this.prefetchNextInQueue();
        }
      } else {
        this.pumpQueue();
      }
    }
  }

  public flushFinal(rawFullText: string): void {
    this.isFlushed = true;
    if (this.prefs.muted) {
      this.onSpeakingChange?.(false, '');
      this.onAllFinished?.();
      return;
    }

    const clean = cleanTextForOralSpeech(rawFullText, this.language);
    if (this.prefs.autoDetectLanguage && clean.length >= 12) {
      const detected = detectSpokenLanguage(clean.slice(0, 200), this.language);
      if (detected.confidence === 'high' && detected.code !== this.language) {
        this.language = detected.code;
      }
    }

    if (clean.length > this.spokenCursor) {
      const tail = clean.slice(this.spokenCursor).trim();
      this.spokenCursor = clean.length;
      if (tail.length >= 2) {
        const parts = tail.match(/[^.!?。！？؟]+[.!?。！？؟]*\s*/g) || [tail];
        for (const p of parts) {
          const trimmed = p.trim();
          if (trimmed.length >= 2) this.queue.push(trimmed);
        }
      }
    }

    if (!this.isSpeakingNow && this.queue.length === 0) {
      this.onSpeakingChange?.(false, '');
      this.onAllFinished?.();
    } else if (this.isSpeakingNow) {
      if (!this.prefetchedChunk && this.queue.length > 0) {
        this.prefetchNextInQueue();
      }
    } else {
      this.pumpQueue();
    }
  }

  public pause(): void {
    if (!this.isSpeakingNow || this.isPaused) return;
    this.isPaused = true;
    this.clearWatchdog();
    const audioEl = getSharedVoiceAudioElement();
    if (this.usingBrowserAec && audioEl) {
      try {
        audioEl.pause();
      } catch {}
      return;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.pause();
      } catch {}
    }
  }

  public resume(): void {
    if (!this.isPaused) return;
    this.isPaused = false;
    const audioEl = getSharedVoiceAudioElement();
    if (this.usingBrowserAec && audioEl) {
      try {
        void audioEl.play();
      } catch {}
      return;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.resume();
      } catch {}
    }
  }

  public stop(notifyFinish = false): void {
    this.activeAudioToken++;
    this.queue = [];
    this.isSpeakingNow = false;
    this.isPaused = false;
    this.activeUtterance = null;
    this.currentPhrase = '';
    this.currentPhraseStartedAt = 0;
    this.usingBrowserAec = false;
    this.clearChromeKeepAlive();
    this.clearWatchdog();

    if (this.prefetchAbort) {
      try {
        this.prefetchAbort.abort();
      } catch {}
      this.prefetchAbort = null;
    }
    this.prefetchedChunk = null;

    const audioEl = getSharedVoiceAudioElement();
    if (audioEl) {
      try {
        audioEl.onended = null;
        audioEl.onerror = null;
        audioEl.pause();
        audioEl.currentTime = 0;
      } catch {}
    }
    if (this.activeAudioUrl) {
      try {
        URL.revokeObjectURL(this.activeAudioUrl);
      } catch {}
      this.activeAudioUrl = null;
    }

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

  private clearWatchdog(): void {
    if (this.speechWatchdogTimer) {
      clearTimeout(this.speechWatchdogTimer);
      this.speechWatchdogTimer = null;
    }
  }

  private armWatchdog(phrase: string, onTimeout: () => void): void {
    this.clearWatchdog();
    const rate = Math.max(0.75, this.prefs.rate || 1);
    const estimatedMs = Math.round((phrase.length / (11 * rate)) * 1000) + 5000;
    const timeoutMs = Math.max(6000, Math.min(35_000, estimatedMs));
    this.speechWatchdogTimer = setTimeout(() => {
      if (!this.isPaused) {
        onTimeout();
      }
    }, timeoutMs);
  }

  private startChromeKeepAlive(): void {
    this.clearChromeKeepAlive();
    // Contournement classique du bug Chromium où speechSynthesis se fige au bout de ~15s
    this.chromeResumeTimer = setInterval(() => {
      if (
        !this.isPaused &&
        this.isSpeakingNow &&
        !this.usingBrowserAec &&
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

  private resolveActivePiperVoiceId(): string | null {
    if (!this.prefs.usePiperNeural) return null;
    const explicit = String(this.prefs.piperVoiceId || '').trim();
    if (explicit && explicit.toLowerCase().startsWith(`${this.language}_`)) {
      return explicit;
    }
    return getDefaultPiperVoiceId(this.language, isMobileVoiceDevice());
  }

  private synthesizeNeuralAudioBlob(
    text: string,
    signal: AbortSignal
  ): Promise<Blob | null> {
    // 1. Priorité 100 % gratuite : voix neuronale open source Piper dans le navigateur (0 € + AEC matériel)
    const piperId = this.resolveActivePiperVoiceId();
    if (piperId && piperNeuralTts.isReadyForVoice(piperId)) {
      return piperNeuralTts.synthesizeIfReady(text, piperId, signal);
    }
    if (this.browserOnly) {
      return Promise.resolve(null);
    }
    // 2. Optionnel : voix serveur uniquement si déjà configurée/disponible
    return fetchServerNeuralTtsBlob(text, this.language, this.prefs.rate, signal);
  }

  private prefetchNextInQueue(): void {
    if (this.queue.length === 0) return;
    const nextText = this.queue[0];
    if (this.prefetchedChunk?.text === nextText) return;

    const piperId = this.resolveActivePiperVoiceId();
    const piperReady = Boolean(piperId && piperNeuralTts.isReadyForVoice(piperId));
    const cachedFallbackAt = serverTtsFallbackLangs.get(this.language);
    const serverSkipped =
      this.browserOnly ||
      Boolean(cachedFallbackAt && Date.now() - cachedFallbackAt < SERVER_TTS_FALLBACK_TTL_MS);

    if (!piperReady && serverSkipped) return;

    const ac = new AbortController();
    this.prefetchAbort = ac;
    this.prefetchedChunk = {
      text: nextText,
      promise: this.synthesizeNeuralAudioBlob(nextText, ac.signal),
    };
  }

  private speakViaBrowserSynthesis(nextPhrase: string, token: number): void {
    if (token !== this.activeAudioToken) return;
    const switchedFromAec = this.usingBrowserAec;
    this.usingBrowserAec = false;
    if (switchedFromAec) {
      // Prévenir l'interface que l'on repasse en voix OS sans AEC -> activer la garde anti-écho micro
      this.onSpeakingChange?.(true, nextPhrase);
    }

    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      this.isSpeakingNow = false;
      this.currentPhrase = '';
      this.pumpQueue();
      return;
    }

    const utterance = new SpeechSynthesisUtterance(nextPhrase);
    const voice = resolveSpeechSynthesisVoice(
      this.prefs.voiceURI,
      this.language,
      this.prefs.voiceURIsByLang
    );
    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang;
    } else {
      utterance.lang = getBcp47ForLanguage(this.language);
    }
    utterance.rate = this.prefs.rate;
    utterance.pitch = this.prefs.pitch;
    utterance.volume = 1;

    this.activeUtterance = utterance;
    this.startChromeKeepAlive();

    const finishCurrent = () => {
      if (token !== this.activeAudioToken || this.activeUtterance !== utterance) return;
      this.clearWatchdog();
      this.activeUtterance = null;
      this.isSpeakingNow = false;
      this.currentPhrase = '';
      this.pumpQueue();
    };

    utterance.onend = finishCurrent;
    utterance.onerror = (ev: SpeechSynthesisErrorEvent) => {
      if (token !== this.activeAudioToken) return;
      this.clearWatchdog();
      if (ev?.error === 'canceled' || ev?.error === 'interrupted') {
        this.activeUtterance = null;
        this.isSpeakingNow = false;
        this.currentPhrase = '';
        this.clearChromeKeepAlive();
        return;
      }
      finishCurrent();
    };

    this.armWatchdog(nextPhrase, () => {
      try {
        window.speechSynthesis.cancel();
      } catch {}
      finishCurrent();
    });

    try {
      window.speechSynthesis.speak(utterance);
    } catch {
      finishCurrent();
    }
  }

  private pumpQueue(): void {
    if (this.isSpeakingNow || this.isPaused || this.prefs.muted) return;

    const nextPhrase = this.queue.shift();
    if (!nextPhrase) {
      this.clearChromeKeepAlive();
      this.clearWatchdog();
      this.currentPhrase = '';
      this.usingBrowserAec = false;
      this.onSpeakingChange?.(false, '');
      if (this.isFlushed) {
        this.onAllFinished?.();
      }
      return;
    }

    const token = ++this.activeAudioToken;

    // Priorité 1 : voix neuronale open source Piper locale (0 € + <audio> AEC matériel !)
    const piperId = this.resolveActivePiperVoiceId();
    const piperReady = Boolean(piperId && piperNeuralTts.isReadyForVoice(piperId));
    const cachedFallbackAt = serverTtsFallbackLangs.get(this.language);
    const skipServerLookup =
      !piperReady &&
      (this.browserOnly ||
        Boolean(cachedFallbackAt && Date.now() - cachedFallbackAt < SERVER_TTS_FALLBACK_TTL_MS));
    const audioEl = !skipServerLookup ? getSharedVoiceAudioElement() : null;

    // Positionner usingBrowserAec AVANT onSpeakingChange pour ne jamais couper le micro pendant Piper WAV
    this.isSpeakingNow = true;
    this.currentPhrase = nextPhrase;
    this.currentPhraseStartedAt = Date.now();
    this.usingBrowserAec = Boolean(!skipServerLookup && audioEl);
    this.onSpeakingChange?.(true, nextPhrase);

    if (skipServerLookup || !audioEl) {
      this.speakViaBrowserSynthesis(nextPhrase, token);
      return;
    }

    const ac = new AbortController();
    this.prefetchAbort = ac;

    const blobPromise =
      this.prefetchedChunk?.text === nextPhrase
        ? this.prefetchedChunk.promise
        : this.synthesizeNeuralAudioBlob(nextPhrase, ac.signal);
    this.prefetchedChunk = null;

    void blobPromise.then((blob) => {
      if (token !== this.activeAudioToken) return;
      if (!blob) {
        this.speakViaBrowserSynthesis(nextPhrase, token);
        return;
      }

      if (this.activeAudioUrl) {
        try {
          URL.revokeObjectURL(this.activeAudioUrl);
        } catch {}
      }
      const objectUrl = URL.createObjectURL(blob);
      this.activeAudioUrl = objectUrl;
      this.usingBrowserAec = true;
      this.clearChromeKeepAlive();

      // Précharger la phrase suivante pendant que celle-ci joue
      this.prefetchNextInQueue();

      const finishAudio = () => {
        if (token !== this.activeAudioToken) return;
        this.clearWatchdog();
        audioEl.onended = null;
        audioEl.onerror = null;
        if (this.activeAudioUrl === objectUrl) {
          try {
            URL.revokeObjectURL(objectUrl);
          } catch {}
          this.activeAudioUrl = null;
        }
        this.isSpeakingNow = false;
        this.currentPhrase = '';
        this.pumpQueue();
      };

      audioEl.onended = finishAudio;
      audioEl.onerror = () => {
        if (token !== this.activeAudioToken) return;
        this.clearWatchdog();
        // Si <audio> échoue (ex: blocage autoplay), basculer immédiatement sur speechSynthesis
        this.speakViaBrowserSynthesis(nextPhrase, token);
      };

      audioEl.src = objectUrl;
      audioEl.playbackRate = Math.max(0.8, Math.min(1.35, this.prefs.rate || 1));
      this.armWatchdog(nextPhrase, finishAudio);

      const playPromise = audioEl.play();
      if (this.isPaused) {
        // Pause demandée pendant la synthèse de cette phrase : ne pas diffuser,
        // resume() rappellera play() sur la même source.
        try {
          audioEl.pause();
        } catch {}
      }
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          if (token !== this.activeAudioToken) return;
          this.clearWatchdog();
          this.speakViaBrowserSynthesis(nextPhrase, token);
        });
      }
    });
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
 * Transcrit un segment audio (WAV/WebM) via Cloudflare Workers AI Whisper (99 langues
 * avec détection automatique de la langue parlée).
 * 1. Tente d'abord notre route authentifiée `SANDBOX_WORKER_URL/api/voice/transcribe`
 *    (`@cf/openai/whisper-large-v3-turbo` -> détection native de la langue).
 * 2. Repli transparent sur `${getWorkerApiUrl()}/api/ai/transcribe` si besoin.
 */
export async function transcribeAudioBlobWithCloudflare(
  blob: Blob,
  languageHint?: string | null
): Promise<CloudflareTranscribeResult> {
  const blobType = String(blob.type || '').toLowerCase();
  const filename = blobType.includes('wav')
    ? 'voice-input.wav'
    : blobType.includes('mp4') || blobType.includes('m4a')
    ? 'voice-input.mp4'
    : blobType.includes('ogg')
    ? 'voice-input.ogg'
    : 'voice-input.webm';
  const normalizedHint = languageHint ? normalizeVoiceLanguageCode(languageHint) : '';
  const validHint = normalizedHint && normalizedHint !== 'auto' && /^[a-z]{2}$/.test(normalizedHint)
    ? normalizedHint
    : '';

  const buildForm = () => {
    const fd = new FormData();
    fd.append('audio', blob, filename);
    if (validHint) fd.append('language', validHint);
    return fd;
  };

  // 1. Route dédiée authentifiée sur dkd-studio-sandbox (Whisper Large v3 Turbo + détection langue)
  const sessionToken = getStudyCloudSessionToken();
  if (SANDBOX_WORKER_URL && sessionToken) {
    try {
      const res = await fetch(`${SANDBOX_WORKER_URL}/api/voice/transcribe`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${sessionToken}`,
        },
        body: buildForm(),
      });
      const data = await res.json().catch(() => null);
      if (res.status === 402 || res.status === 403) {
        throw new Error(data?.error || 'Crédits IA insuffisants pour la transcription vocale.');
      }
      if (res.ok && data?.success && typeof data?.text === 'string' && data.text.trim()) {
        if (typeof data.remainingCredits === 'number' && typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('studycloud:credits-updated', { detail: { remainingCredits: data.remainingCredits } }));
        }
        const rawLang = typeof data.detectedLanguage === 'string' && data.detectedLanguage.trim()
          ? normalizeVoiceLanguageCode(data.detectedLanguage)
          : null;
        return {
          text: String(data.text).trim(),
          detectedLanguage: rawLang && rawLang !== 'auto' ? rawLang : null,
          model: data.model,
        };
      }
    } catch (err: any) {
      // Ne jamais contourner un refus de crédits ou de compte bloqué
      if (err?.message && /crédits ia insuffisants|désactivée|bloqué/i.test(String(err.message))) {
        throw err;
      }
      // Bascule transparente sur le worker StudyCloud principal uniquement en cas de panne réseau
    }
  }

  // 2. Repli sur le Worker principal StudyCloud
  const headers = getAuthHeaders() as Record<string, string>;
  delete headers['Content-Type'];
  const workerUrl = getWorkerApiUrl();
  const res = await fetch(`${workerUrl}/api/ai/transcribe`, {
    method: 'POST',
    headers,
    body: buildForm(),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.text) {
    throw new Error(data?.error || 'Impossible de transcrire la voix.');
  }
  const text = String(data.text || '').trim();
  const rawLang = typeof data?.language === 'string' && data.language.trim()
    ? normalizeVoiceLanguageCode(data.language)
    : null;
  return {
    text,
    detectedLanguage: rawLang && rawLang !== 'auto' ? rawLang : null,
    model: data?.model,
  };
}

/**
 * Vérification de sécurité côté client garantissant que la correction reçue est bien
 * une réécriture corrigée du texte utilisateur (et jamais des questions proposées par l'IA).
 */
function isPlausibleClientProofread(original: string, candidate: string): boolean {
  const orig = original.trim();
  const cand = candidate.trim();
  if (!cand || cand.length < 2) return false;

  const maxLen = orig.length <= 24 ? orig.length * 2.2 + 30 : orig.length * 1.6 + 45;
  const minLen = orig.length <= 16 ? 2 : Math.max(3, Math.floor(orig.length * 0.45) - 6);
  if (cand.length > maxLen || cand.length < minLen) return false;

  const origHasList = /(?:^|\n)\s*(?:[-*•]|\d+[.)])\s+/.test(orig);
  const candHasList = /(?:^|\n)\s*(?:[-*•]|\d+[.)])\s+/.test(cand);
  if (!origHasList && candHasList) return false;

  const origQCount = (orig.match(/\?/g) || []).length;
  const candQCount = (cand.match(/\?/g) || []).length;
  if (candQCount >= 2 && candQCount > origQCount) return false;

  const origNorm = foldAccentsForEcho(orig);
  const candNorm = foldAccentsForEcho(cand);
  const origFirst = origNorm.split(' ')[0] || '';
  if (
    /^(?:bien sur|avec plaisir|voici|voila quelques|voila des|voila le texte|texte corrige|correction|excellente question|je peux vous|je peux t|comment puis je|que souhaitez vous|que voulez vous|voulez vous|souhaitez vous|aimerais tu|veux tu que|n hesitez pas|sur quel sujet|sure|certainly|of course|here is|here are|would you like)/i.test(
      candNorm
    ) &&
    (!origFirst || !candNorm.startsWith(origFirst))
  ) {
    return false;
  }

  if (origNorm.length >= 12) {
    const triA = charTrigramContainment(origNorm, candNorm);
    const triB = charTrigramContainment(candNorm, origNorm);
    if (Math.max(triA, triB) < 0.25) return false;
  }

  return true;
}

/**
 * Correction orthographique, grammaticale et ponctuation ultra-rapide
 * du texte dicté ou saisi dans le champ chat (sans répondre à la question).
 */
export async function proofreadDictatedText(
  text: string,
  languageHint?: string | null
): Promise<{ correctedText: string; changed: boolean }> {
  const clean = String(text || '').trim();
  if (clean.length < 2) {
    return { correctedText: clean, changed: false };
  }
  const sessionToken = getStudyCloudSessionToken();
  if (!SANDBOX_WORKER_URL || !sessionToken) {
    return { correctedText: clean, changed: false };
  }

  const res = await fetch(`${SANDBOX_WORKER_URL}/api/voice/proofread`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${sessionToken}`,
    },
    body: JSON.stringify({
      text: clean,
      language: languageHint || undefined,
    }),
  });

  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success || typeof data?.correctedText !== 'string') {
    throw new Error(data?.error || 'Correction indisponible pour le moment.');
  }
  if (typeof data.remainingCredits === 'number' && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('studycloud:credits-updated', { detail: { remainingCredits: data.remainingCredits } }));
  }

  const candidate = data.correctedText.trim();
  if (!candidate || !isPlausibleClientProofread(clean, candidate)) {
    return { correctedText: clean, changed: false };
  }

  return {
    correctedText: candidate,
    changed: candidate !== clean,
  };
}

/**
 * Flux vocal direct ultra-rapide (`POST /api/voice/chat` en SSE sur dkd-studio-sandbox) :
 *  - Verrouille strictement la langue choisie (fini le mélange de langues)
 *  - Démarre le streaming en ~250-350 ms sans écran « Connexion à l'agent... »
 *  - Interruption instantanée via AbortSignal
 */
export async function streamDirectVoiceChat(options: {
  message: string;
  language: string;
  assistantName: string;
  modelId?: string | null;
  powerLevel?: string | null;
  conversationId?: string | null;
  priorityFileId?: string | null;
  fallbackFiles?: VoiceFallbackFilePayload[];
  documentName?: string | null;
  documentSummary?: string | null;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  signal: AbortSignal;
  onTextUpdate: (fullText: string) => void;
}): Promise<string> {
  const sessionToken = getStudyCloudSessionToken();
  if (!SANDBOX_WORKER_URL || !sessionToken) {
    throw new Error('Reconnectez-vous à votre compte StudyCloud pour discuter à voix haute.');
  }

  let clientTimeZone = 'UTC';
  try {
    clientTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {}

  const res = await fetch(`${SANDBOX_WORKER_URL}/api/voice/chat`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${sessionToken}`,
    },
    body: JSON.stringify({
      message: options.message,
      language: normalizeVoiceLanguageCode(options.language || 'fr'),
      timeZone: clientTimeZone,
      assistantName: options.assistantName || 'Agent Delmas',
      modelId: options.modelId || '',
      powerLevel: options.powerLevel || 'standard',
      conversationId: options.conversationId || '',
      priorityFileId: options.priorityFileId || '',
      fallbackFiles: Array.isArray(options.fallbackFiles) ? options.fallbackFiles.slice(0, 4) : [],
      documentName: options.documentName || '',
      documentSummary: options.documentSummary || '',
      history: options.history.slice(-8),
    }),
    signal: options.signal,
  });

  if (!res.ok) {
    const errBody = await res.json().catch(() => null);
    throw new Error(errBody?.error || `Erreur serveur vocal (${res.status}).`);
  }

  if (!res.body) {
    throw new Error('Flux vocal vide.');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let sseBuffer = '';
  let fullText = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    sseBuffer += decoder.decode(value, { stream: true });
    const lines = sseBuffer.split(/\r?\n/);
    sseBuffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      try {
        const parsed = JSON.parse(payload);
        const token =
          typeof parsed?.response === 'string'
            ? parsed.response
            : typeof parsed?.choices?.[0]?.delta?.content === 'string'
            ? parsed.choices[0].delta.content
            : '';
        if (token) {
          fullText += token;
          options.onTextUpdate(fullText);
        }
      } catch {
        // Ignorer les trames SSE partielles
      }
    }
  }

  return fullText.trim();
}

/**
 * Retire le jeton éphémère `?token=` pour persister une URL propre en base D1 / cache local.
 */
export function stripSandboxImageToken(rawUrl: string): string {
  const s = String(rawUrl || '').trim();
  const idx = s.indexOf('/api/images/');
  if (idx < 0) return s;
  return s.slice(idx).split('?')[0];
}

/**
 * Re-signe dynamiquement toute URL `/api/images/...` avec le jeton de session
 * StudyCloud ACTUEL (évite les 401 et les écrans noirs après reconnexion).
 */
export function resolveFreshSandboxImageUrl(rawUrl: string): string {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  const idx = s.indexOf('/api/images/');
  if (idx < 0) return s;
  const cleanPath = s.slice(idx).split('?')[0];
  const token = getStudyCloudSessionToken() || '';
  if (!SANDBOX_WORKER_URL) return cleanPath;
  return token
    ? `${SANDBOX_WORKER_URL}${cleanPath}?token=${encodeURIComponent(token)}`
    : `${SANDBOX_WORKER_URL}${cleanPath}`;
}

/**
 * Redimensionne côté client une photo trop lourde avant retouche IA
 * (Cloudflare Workers AI FLUX.2 accepte jusqu'à 512×512 sur input_image_0).
 */
export async function downscaleEnhanceImageBase64(
  rawBase64: string,
  maxSide = 512
): Promise<string> {
  const input = String(rawBase64 || '').trim();
  if (!input || typeof window === 'undefined' || typeof document === 'undefined' || typeof Image === 'undefined') {
    return input;
  }
  const dataUrl = input.startsWith('data:image/')
    ? input
    : `data:image/jpeg;base64,${input.replace(/^data:[^;]+;base64,/i, '')}`;
  return new Promise<string>((resolve) => {
    try {
      const img = new Image();
      img.onload = () => {
        try {
          const w = img.naturalWidth || img.width || 0;
          const h = img.naturalHeight || img.height || 0;
          if (!w || !h) {
            resolve(input);
            return;
          }
          const scale = Math.min(1, maxSide / Math.max(w, h));
          const targetW = Math.max(64, Math.round(w * scale));
          const targetH = Math.max(64, Math.round(h * scale));
          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(input);
            return;
          }
          ctx.drawImage(img, 0, 0, targetW, targetH);
          const outUrl = canvas.toDataURL('image/jpeg', 0.9);
          resolve(outUrl || input);
        } catch {
          resolve(input);
        }
      };
      img.onerror = () => resolve(input);
      img.src = dataUrl;
    } catch {
      resolve(input);
    }
  });
}

/**
 * Génération d'image à la demande via le worker sandbox (Flux Workers AI,
 * stockée en R2 privé). Retourne une URL signée par le jeton de session,
 * utilisable telle quelle dans un `<img src>`.
 */
export async function generateStudyImage(options: {
  prompt: string;
  kind?: 'image' | 'infographic' | 'illustration';
  mode?: 'generate' | 'enhance';
  imageBase64?: string;
  context?: string;
  fileName?: string;
  creationId?: string;
  signal?: AbortSignal;
}): Promise<string> {
  const sessionToken = getStudyCloudSessionToken();
  if (!SANDBOX_WORKER_URL || !sessionToken) {
    throw new Error('Reconnectez-vous à votre compte StudyCloud pour générer des images.');
  }
  const signal =
    options.signal ||
    (typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(70_000) : undefined);
  let preparedImageBase64 = options.imageBase64;
  if (options.mode === 'enhance' && preparedImageBase64) {
    preparedImageBase64 = await downscaleEnhanceImageBase64(preparedImageBase64, 512);
  }
  const res = await fetch(`${SANDBOX_WORKER_URL}/api/images/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
    body: JSON.stringify({
      prompt: options.prompt,
      kind: options.kind || 'image',
      mode: options.mode || 'generate',
      imageBase64: preparedImageBase64,
      context: options.context,
      fileName: options.fileName,
      creationId: options.creationId,
    }),
    signal,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.url) {
    throw new Error(data?.error || `Erreur génération d'image (${res.status}).`);
  }
  if (typeof window !== 'undefined') {
    if (typeof data.remainingCredits === 'number') {
      window.dispatchEvent(new CustomEvent('studycloud:credits-updated', { detail: { remainingCredits: data.remainingCredits } }));
    }
    window.dispatchEvent(new CustomEvent('studycloud_refresh_storage_quota'));
  }
  return `${SANDBOX_WORKER_URL}${data.url}?token=${encodeURIComponent(sessionToken)}`;
}

/**
 * Génère UNE grande affiche d'infographie illustrée complète (1024×1408 HD)
 * 100 % sur Cloudflare Workers AI (analyse complète de tout le cours +
 * Leonardo Lucid Origin / FLUX.2), stockée en R2 privé.
 * Retourne l'URL propre sans jeton éphémère + le vrai titre du cours détecté.
 */
export async function generateStudyInfographicPoster(options: {
  prompt: string;
  context?: string;
  images?: Array<{ base64: string; mimeType?: string; name?: string }>;
  creationId?: string;
  signal?: AbortSignal;
}): Promise<{ url: string; title?: string; modelUsed?: string }> {
  const sessionToken = getStudyCloudSessionToken();
  if (!SANDBOX_WORKER_URL || !sessionToken) {
    throw new Error('Reconnectez-vous à votre compte StudyCloud pour générer une infographie.');
  }
  const signal =
    options.signal ||
    (typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(130_000) : undefined);

  const res = await fetch(`${SANDBOX_WORKER_URL}/api/images/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
    body: JSON.stringify({
      prompt: options.prompt,
      kind: 'infographic',
      mode: 'generate',
      context: options.context,
      images: Array.isArray(options.images) && options.images.length > 0 ? options.images.slice(0, 3) : undefined,
      creationId: options.creationId,
    }),
    signal,
  });

  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.url) {
    throw new Error(data?.error || `Erreur génération de l'infographie (${res.status}).`);
  }
  if (typeof window !== 'undefined') {
    if (typeof data.remainingCredits === 'number') {
      window.dispatchEvent(new CustomEvent('studycloud:credits-updated', { detail: { remainingCredits: data.remainingCredits } }));
    }
    window.dispatchEvent(new CustomEvent('studycloud_refresh_storage_quota'));
  }

  return {
    url: stripSandboxImageToken(String(data.url)),
    title: typeof data.title === 'string' && data.title.trim() ? data.title.trim() : undefined,
    modelUsed: typeof data.modelUsed === 'string' && data.modelUsed.trim() ? data.modelUsed.trim() : undefined,
  };
}

