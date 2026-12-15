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
  /** '' = suivre la langue du menu ; 'auto' = écoute 99 langues (Silero VAD + Whisper) ; ou code ISO ('fr', 'en', 'de', 'zh', 'ja', ...). */
  voiceLanguage: string;
  /** Adapte automatiquement l'écoute, la voix TTS et l'IA quand l'utilisateur parle dans une autre langue. */
  autoDetectLanguage: boolean;
  /** Active Silero VAD v5 (réseau neuronal local sur l'appareil) pour la détection vocale et le barge-in. */
  useSileroVad: boolean;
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
  autoDetectLanguage: true,
  useSileroVad: true,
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
      voiceLanguage: typeof parsed?.voiceLanguage === 'string' ? parsed.voiceLanguage : '',
      autoDetectLanguage:
        typeof parsed?.autoDetectLanguage === 'boolean' ? parsed.autoDetectLanguage : true,
      useSileroVad: typeof parsed?.useSileroVad === 'boolean' ? parsed.useSileroVad : true,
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
  { code: 'en', regex: /\b(?:parle(?:-moi)?|réponds(?:-moi)?|explique(?:-moi)?|dis-moi|switch|speak|talk|answer)\s+(?:en\s+|in\s+)?(?:anglais|english)\b/i },
  { code: 'fr', regex: /\b(?:speak|talk|answer|switch|sprich|habla|parle(?:-moi)?|réponds(?:-moi)?)\s+(?:in\s+|auf\s+|en\s+)?(?:french|français|francais|französisch|francés)\b/i },
  { code: 'de', regex: /\b(?:parle(?:-moi)?|réponds(?:-moi)?|speak|talk|switch|sprich|antworte)\s+(?:en\s+|in\s+|auf\s+)?(?:allemand|german|deutsch)\b/i },
  { code: 'es', regex: /\b(?:parle(?:-moi)?|réponds(?:-moi)?|speak|talk|switch|habla|responde)\s+(?:en\s+|in\s+)?(?:espagnol|spanish|español|espanol)\b/i },
  { code: 'zh', regex: /(?:(?:parle(?:-moi)?|réponds(?:-moi)?|speak|talk|switch)\s+(?:en\s+|in\s+)?(?:chinois|mandarin|chinese)\b|用中文|说中文|讲中文)/i },
  { code: 'ja', regex: /(?:(?:parle(?:-moi)?|réponds(?:-moi)?|speak|talk|switch)\s+(?:en\s+|in\s+)?(?:japonais|japanese)\b|日本語で)/i },
  { code: 'ar', regex: /(?:(?:parle(?:-moi)?|réponds(?:-moi)?|speak|talk|switch)\s+(?:en\s+|in\s+)?(?:arabe|arabic)\b|بالعربية|تحدث بالعربية)/i },
  { code: 'pt', regex: /\b(?:parle(?:-moi)?|réponds(?:-moi)?|speak|talk|fala|fale)\s+(?:en\s+|in\s+|em\s+)?(?:portugais|portuguese|português|portugues)\b/i },
  { code: 'it', regex: /\b(?:parle(?:-moi)?|réponds(?:-moi)?|speak|talk|parla)\s+(?:en\s+|in\s+)?(?:italien|italian|italiano)\b/i },
  { code: 'ru', regex: /(?:(?:parle(?:-moi)?|réponds(?:-moi)?|speak|talk)\s+(?:en\s+|in\s+)?(?:russe|russian)\b|по-русски)/i },
  { code: 'ko', regex: /(?:(?:parle(?:-moi)?|réponds(?:-moi)?|speak|talk)\s+(?:en\s+|in\s+)?(?:coréen|coreen|korean)\b|한국어로)/i },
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
 */
const MULTILINGUAL_INTERRUPT_REGEX =
  /^(?:(?:stop|stopp|attends|attend|attendez|arrete|arrête|silence|non|oui|ok|eh|hey|excuse|pardon|minute|wait|hold on|pause|quiet|warte|halt|moment|espera|para|oye|aspetta|ferma|fala)(?=$|\s|[^\p{L}\p{N}])|待って|止めて|ちょっと|等等|停|توقف|انتظر|подожди|стоп|잠깐|멈춰)/iu;

export function isLikelyAiSpeakerEcho(heard: string, aiSpokenWindow: string): boolean {
  const normHeard = normalizeSpeechCompare(heard);
  if (!normHeard || normHeard.length < 2) return true;
  const normAi = normalizeSpeechCompare(aiSpokenWindow);
  if (!normAi) return false;

  if (MULTILINGUAL_INTERRUPT_REGEX.test(normHeard)) {
    return false;
  }

  if (normHeard.length >= 4 && normAi.includes(normHeard)) {
    return true;
  }

  // Pour les écritures sans espaces (chinois/japonais/thaï), comparer par trigrammes
  if (/[\u3040-\u30FF\u4E00-\u9FFF\u0E00-\u0E7F]/.test(normHeard)) {
    const compactHeard = normHeard.replace(/\s+/g, '');
    const compactAi = normAi.replace(/\s+/g, '');
    if (compactHeard.length >= 3 && compactAi.includes(compactHeard)) return true;
    let hits = 0;
    let total = 0;
    for (let i = 0; i <= compactHeard.length - 2; i++) {
      total++;
      if (compactAi.includes(compactHeard.slice(i, i + 2))) hits++;
    }
    return total > 0 && hits / total >= 0.7;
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

/**
 * Lecteur vocal en streaming phrase par phrase (multilingue : Latin, CJK, Arabe, Cyrillique) :
 * commence à parler dès la première phrase complète pendant que l'IA génère la suite,
 * et adapte automatiquement sa voix TTS si la réponse de l'IA bascule dans une autre langue.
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
    this.language = normalizeVoiceLanguageCode(options.language || 'fr');
    this.onSpeakingChange = options.onSpeakingChange;
    this.onAllFinished = options.onAllFinished;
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

    // Premier démarrage ultra-réactif : parler dès la première proposition (, : ; — ou saut de ligne)
    // au lieu d'attendre la fin complète d'une longue phrase de 120 caractères !
    if (consumed === 0 && this.spokenCursor === 0 && unseen.length >= 20) {
      const firstClause = /^[^,;:—\n，、]{16,110}[,;:—\n，、]\s*/.exec(unseen);
      if (firstClause) {
        const chunk = firstClause[0].trim();
        if (chunk.length >= 16) {
          this.queue.push(chunk);
          consumed = firstClause[0].length;
        }
      }
    }

    // Si une très longue phrase sans ponctuation dépasse 130 caractères, couper proprement
    if (consumed === 0 && unseen.length > 130) {
      const cutIdx = Math.max(
        unseen.lastIndexOf(',', 120),
        unseen.lastIndexOf('，', 120),
        unseen.lastIndexOf('、', 120),
        unseen.lastIndexOf(' ', 120)
      );
      if (cutIdx > 25) {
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
  const filename = blob.type.includes('wav') ? 'voice-input.wav' : 'voice-input.webm';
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
      if (res.ok && data?.success && typeof data?.text === 'string' && data.text.trim()) {
        const rawLang = typeof data.detectedLanguage === 'string' && data.detectedLanguage.trim()
          ? normalizeVoiceLanguageCode(data.detectedLanguage)
          : null;
        return {
          text: String(data.text).trim(),
          detectedLanguage: rawLang && rawLang !== 'auto' ? rawLang : null,
          model: data.model,
        };
      }
    } catch {
      // Bascule transparente sur le worker StudyCloud principal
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
