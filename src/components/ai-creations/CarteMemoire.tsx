import { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { motion } from 'motion/react';
import {
  RotateCw,
  ChevronLeft,
  ChevronRight,
  Check,
  BookmarkCheck,
  GraduationCap,
  Award,
  CheckCircle2,
  XCircle,
  ArrowRight,
  RotateCcw,
  Sun,
  Moon,
  Shuffle,
  Flame,
  AlertTriangle,
  Sparkles,
  Tag,
  Keyboard,
  Download,
  Loader2,
  Clock
} from 'lucide-react';
import { exportHtmlElementToPdf } from '../../utils/exportStudyPdf';
import {
  computeStableDeckKey,
  getFsrsDeckStats,
  loadFsrsDeckStore,
  previewFsrsCardIntervals,
  rateFsrsCardInStore,
  resetFsrsDeck,
  saveFsrsDeckStore,
  type FsrsDeckStore,
  type FsrsGrade
} from '../../utils/fsrsStudyEngine';
import { Flashcard } from './types';
import { MathText } from '../MathText';
import { CoverageProgressBar, extractCoverageFromData } from './CoverageProgressBar';

const THEME_STORAGE_KEY = 'studycloud-creation-theme';
const LETTERS = ['A', 'B', 'C', 'D'];

type MasteryLevel = 'hard' | 'medium' | 'mastered';

interface TestQuestion {
  cardId: string;
  front: string;
  correctAnswer: string;
  options: string[];
}

function hashDeckKey(cards: Flashcard[]): string {
  const sig = cards
    .slice(0, 12)
    .map((c) => `${c.id}:${c.front.slice(0, 24)}`)
    .join('|');
  let h = 2166136261;
  for (let i = 0; i < sig.length; i++) {
    h ^= sig.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `studycloud-flashcards-v1-${(h >>> 0).toString(36)}`;
}

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function normalizeCards(input: any): Flashcard[] {
  if (!input) return [];
  const actualData = input?.flashcards || input?.cards || input?.data || input;
  const list = Array.isArray(actualData) ? actualData : [];
  if (list.length === 0) return [];

  return list
    .map((c: any, i: number) => {
      let backText = '';
      let definition = '';
      let examples: string[] = [];

      if (typeof c.back === 'string') {
        backText = c.back;
        definition = c.back;
      } else if (c.back && typeof c.back === 'object') {
        definition = c.back.definition || c.back.answer || c.back.explication || '';
        if (Array.isArray(c.back.examples)) {
          examples = c.back.examples.filter((e: any) => typeof e === 'string' && e.trim().length > 0);
        }
        const exs = examples
          .map((ex: string) => (ex.startsWith('•') || ex.startsWith('Exemple') ? ex : `• ${ex}`))
          .join('\n\n');
        backText = [definition, exs].filter(Boolean).join('\n\n');
      } else if (typeof c.verso === 'string') {
        backText = c.verso;
        definition = c.verso;
      } else if (c.verso && typeof c.verso === 'object') {
        definition = c.verso.definition || c.verso.answer || c.verso.explication || '';
        if (Array.isArray(c.verso.examples)) {
          examples = c.verso.examples.filter((e: any) => typeof e === 'string' && e.trim().length > 0);
        }
        const exs = examples
          .map((ex: string) => (ex.startsWith('•') || ex.startsWith('Exemple') ? ex : `• ${ex}`))
          .join('\n\n');
        backText = [definition, exs].filter(Boolean).join('\n\n');
      } else {
        backText = c.answer || c.definition || c.explication || '';
        definition = backText;
      }

      const front = String(c.front || c.recto || c.question || c.term || c.concept || '').trim();
      if (!front && !backText) return null;

      return {
        id: String(c.id || `fc_${i + 1}`),
        front: front || `Notion ${i + 1}`,
        back: backText,
        tag: String(c.tag || c.theme || c.category || 'Mémorisation').trim() || 'Mémorisation',
        hint: c.hint ? String(c.hint) : undefined,
        definition,
        examples
      } as Flashcard;
    })
    .filter((item): item is Flashcard => Boolean(item));
}

export default function CarteMemoire({ data }: { data?: any }) {
  const cards = useMemo(() => normalizeCards(data), [data]);
  const storageKey = useMemo(() => (cards.length > 0 ? hashDeckKey(cards) : ''), [cards]);
  const fsrsDeckKey = useMemo(
    () =>
      cards.length > 0
        ? computeStableDeckKey(
            'flashcards',
            cards.map((c) => ({ id: c.id, text: c.front }))
          )
        : '',
    [cards]
  );

  // Tous les hooks déclarés en haut du composant (respect strict des Rules of Hooks)
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'light' || saved === 'dark') return saved;
    }
    return 'dark';
  });

  const [cardLevels, setCardLevels] = useState<Record<string, MasteryLevel>>({});
  const [fsrsStore, setFsrsStore] = useState<FsrsDeckStore>({});
  const [selectedTag, setSelectedTag] = useState<string>('ALL');
  const [studyQueue, setStudyQueue] = useState<string[]>([]);
  const [queueIndex, setQueueIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [requeueToast, setRequeueToast] = useState<string | null>(null);

  // État du Mode Quiz
  const [isTesting, setIsTesting] = useState(false);
  const [testQuestions, setTestQuestions] = useState<TestQuestion[]>([]);
  const [testIndex, setTestIndex] = useState(0);
  const [selectedOption, setSelectedOption] = useState<string | null>(null);
  const [isAnswerSubmitted, setIsAnswerSubmitted] = useState(false);
  const [testScore, setTestScore] = useState(0);
  const [testMissedIds, setTestMissedIds] = useState<string[]>([]);
  const [testFinished, setTestFinished] = useState(false);

  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const isDark = theme === 'dark';
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [downloadedPdf, setDownloadedPdf] = useState(false);

  const handleDownloadPdf = useCallback(async () => {
    if (isExportingPdf || cards.length === 0) return;
    try {
      setIsExportingPdf(true);
      await new Promise((r) => setTimeout(r, 90));
      const el = document.getElementById('flashcards-printable-sheet');
      if (el) {
        await exportHtmlElementToPdf(el, data?.title || 'Cartes_Memoires', {
          backgroundColor: isDark ? '#0B0F1A' : '#ffffff',
        });
        setDownloadedPdf(true);
        setTimeout(() => setDownloadedPdf(false), 2500);
      }
    } catch (err) {
      console.error('Erreur export PDF flashcards:', err);
    } finally {
      setIsExportingPdf(false);
    }
  }, [isExportingPdf, cards.length, data?.title, isDark]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {}
      return next;
    });
  }, []);

  const cardsById = useMemo(() => {
    const map = new Map<string, Flashcard>();
    cards.forEach((c) => map.set(c.id, c));
    return map;
  }, [cards]);

  const uniqueTags = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    cards.forEach((c) => {
      if (c.tag && !seen.has(c.tag)) {
        seen.add(c.tag);
        out.push(c.tag);
      }
    });
    return out;
  }, [cards]);

  // Chargement de la progression sauvegardée quand un deck change
  useEffect(() => {
    setSelectedTag('ALL');
    setIsFlipped(false);
    setIsTesting(false);
    setTestFinished(false);
    setQueueIndex(0);

    if (!storageKey || cards.length === 0) {
      setCardLevels({});
      setFsrsStore({});
      setStudyQueue([]);
      return;
    }

    let restored: Record<string, MasteryLevel> = {};
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          const validIds = new Set(cards.map((c) => c.id));
          for (const [k, v] of Object.entries(parsed)) {
            if (validIds.has(k) && (v === 'hard' || v === 'medium' || v === 'mastered')) {
              restored[k] = v;
            }
          }
        }
      }
    } catch {}

    setCardLevels(restored);
    setFsrsStore(fsrsDeckKey ? loadFsrsDeckStore(fsrsDeckKey) : {});
    setStudyQueue(cards.map((c) => c.id));
  }, [storageKey, fsrsDeckKey, cards]);

  // Sauvegarde automatique dans localStorage à chaque évaluation
  useEffect(() => {
    if (!storageKey || cards.length === 0) return;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(cardLevels));
    } catch {}
  }, [storageKey, cardLevels, cards.length]);

  const fsrsStats = useMemo(
    () => getFsrsDeckStats(fsrsStore, cards.map((c) => c.id)),
    [fsrsStore, cards]
  );

  // Reconstruire la file lors d'un changement de filtre tag / À revoir / À réviser (FSRS)
  const applyFilter = useCallback(
    (tagValue: string) => {
      setSelectedTag(tagValue);
      setIsFlipped(false);
      setQueueIndex(0);
      let matching: Flashcard[] = cards;
      if (tagValue === 'DUE_NOW') {
        const dueSet = new Set(fsrsStats.dueCardIds);
        matching = cards.filter((c) => dueSet.has(c.id));
      } else if (tagValue === 'TO_REVIEW') {
        matching = cards.filter((c) => cardLevels[c.id] !== 'mastered');
      } else if (tagValue !== 'ALL') {
        matching = cards.filter((c) => c.tag === tagValue);
      }
      if (matching.length === 0) matching = cards;
      setStudyQueue(matching.map((c) => c.id));
    },
    [cards, cardLevels, fsrsStats.dueCardIds]
  );

  const activeQueue = studyQueue.length > 0 ? studyQueue : cards.map((c) => c.id);
  const safeQueueIndex = activeQueue.length > 0 ? Math.min(queueIndex, activeQueue.length - 1) : 0;
  const currentCardId = activeQueue[safeQueueIndex];
  const current = (currentCardId ? cardsById.get(currentCardId) : cards[0]) || cards[0];

  const currentIntervals = useMemo(
    () =>
      current
        ? previewFsrsCardIntervals(fsrsStore, current.id)
        : { 1: '< 1 min', 2: '6 min', 3: '10 min', 4: '4 j' },
    [fsrsStore, current]
  );

  const stats = useMemo(() => {
    let mastered = 0;
    let medium = 0;
    let hard = 0;
    cards.forEach((c) => {
      const lvl = cardLevels[c.id];
      if (lvl === 'mastered') mastered++;
      else if (lvl === 'medium') medium++;
      else if (lvl === 'hard') hard++;
    });
    const unseen = Math.max(0, cards.length - mastered - medium - hard);
    return { mastered, medium, hard, unseen };
  }, [cards, cardLevels]);

  const allMastered = cards.length > 0 && stats.mastered === cards.length;

  const toggleFlip = useCallback(() => {
    setIsFlipped((f) => !f);
  }, []);

  const handleNext = useCallback(() => {
    if (activeQueue.length === 0) return;
    setIsFlipped(false);
    setQueueIndex((prev) => (prev + 1) % activeQueue.length);
  }, [activeQueue.length]);

  const handlePrev = useCallback(() => {
    if (activeQueue.length === 0) return;
    setIsFlipped(false);
    setQueueIndex((prev) => (prev - 1 + activeQueue.length) % activeQueue.length);
  }, [activeQueue.length]);

  const handleShuffleDeck = useCallback(() => {
    setIsFlipped(false);
    setQueueIndex(0);
    setStudyQueue((prev) => shuffleArray(prev.length > 0 ? prev : cards.map((c) => c.id)));
  }, [cards]);

  const handleResetProgress = useCallback(() => {
    setCardLevels({});
    setFsrsStore({});
    setSelectedTag('ALL');
    setStudyQueue(cards.map((c) => c.id));
    setQueueIndex(0);
    setIsFlipped(false);
    if (storageKey) {
      try {
        window.localStorage.removeItem(storageKey);
      } catch {}
    }
    if (fsrsDeckKey) {
      resetFsrsDeck(fsrsDeckKey);
    }
  }, [cards, storageKey, fsrsDeckKey]);

  // Moteur scientifique de répétition espacée FSRS (4 niveaux : À revoir / Difficile / Bien / Facile)
  const rateCard = useCallback(
    (grade: FsrsGrade) => {
      if (!current) return;
      const mappedLevel: MasteryLevel =
        grade === 1 ? 'hard' : grade === 2 ? 'medium' : 'mastered';
      setCardLevels((prev) => ({ ...prev, [current.id]: mappedLevel }));

      const { nextStore, nextIntervalLabel } = rateFsrsCardInStore(fsrsStore, current.id, grade);
      setFsrsStore(nextStore);
      if (fsrsDeckKey) {
        saveFsrsDeckStore(fsrsDeckKey, nextStore);
      }

      setIsFlipped(false);

      if (grade === 1 && activeQueue.length >= 2) {
        setStudyQueue((prev) => {
          const base = prev.length > 0 ? [...prev] : cards.map((c) => c.id);
          const insertAt = Math.min(safeQueueIndex + 3, base.length);
          const soonSlice = base.slice(safeQueueIndex + 1, insertAt + 1);
          if (!soonSlice.includes(current.id)) {
            base.splice(insertAt, 0, current.id);
          }
          return base;
        });
        setRequeueToast(`Carte reprogrammée dans 2 cartes (prochain rappel : ${nextIntervalLabel})`);
        window.setTimeout(() => setRequeueToast(null), 2100);
        setQueueIndex((prev) => prev + 1);
      } else {
        setRequeueToast(`Prochaine révision planifiée : ${nextIntervalLabel}`);
        window.setTimeout(() => setRequeueToast(null), 1600);
        setQueueIndex((prev) => (prev + 1) % Math.max(1, activeQueue.length));
      }
    },
    [current, fsrsStore, fsrsDeckKey, activeQueue.length, cards, safeQueueIndex]
  );

  // Lancement du Mode Quiz (accessible à tout moment, 4 options max garanties !)
  const startTest = useCallback(
    (subsetIds?: string[]) => {
      if (cards.length === 0) return;
      const pool =
        subsetIds && subsetIds.length > 0
          ? cards.filter((c) => subsetIds.includes(c.id))
          : cards;
      if (pool.length === 0) return;

      const generated: TestQuestion[] = pool.map((card) => {
        const cardAnswer = (card.definition || card.back || '').trim();
        // Sélectionner au maximum 3 distracteurs uniques aléatoires -> 4 choix max !
        const otherAnswers = Array.from(
          new Set(
            cards
              .filter((c) => c.id !== card.id)
              .map((c) => (c.definition || c.back || '').trim())
              .filter((ans) => ans.length > 0 && ans !== cardAnswer)
          )
        );
        const pickedDistractors = shuffleArray(otherAnswers).slice(0, 3);
        const shuffledOptions = shuffleArray([...pickedDistractors, cardAnswer]);
        return {
          cardId: card.id,
          front: card.front,
          correctAnswer: cardAnswer,
          options: shuffledOptions
        };
      });

      setTestQuestions(shuffleArray(generated));
      setTestIndex(0);
      setSelectedOption(null);
      setIsAnswerSubmitted(false);
      setTestScore(0);
      setTestMissedIds([]);
      setTestFinished(false);
      setIsTesting(true);
    },
    [cards]
  );

  const handleValidateTestAnswer = useCallback(() => {
    if (!selectedOption || isAnswerSubmitted) return;
    const currentQ = testQuestions[testIndex];
    if (!currentQ) return;
    if (selectedOption === currentQ.correctAnswer) {
      setTestScore((prev) => prev + 1);
    } else {
      setTestMissedIds((prev) => (prev.includes(currentQ.cardId) ? prev : [...prev, currentQ.cardId]));
    }
    setIsAnswerSubmitted(true);
  }, [selectedOption, isAnswerSubmitted, testQuestions, testIndex]);

  const handleNextTestQuestion = useCallback(() => {
    if (testIndex + 1 < testQuestions.length) {
      setTestIndex((prev) => prev + 1);
      setSelectedOption(null);
      setIsAnswerSubmitted(false);
    } else {
      setTestFinished(true);
    }
  }, [testIndex, testQuestions.length]);

  const exitTest = useCallback(() => {
    setIsTesting(false);
    setTestFinished(false);
  }, []);

  // Raccourcis clavier sécurisés (mode Cartes + mode Quiz)
  useEffect(() => {
    if (cards.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (isTesting) {
        if (testFinished) return;
        const currentQ = testQuestions[testIndex];
        if (!currentQ) return;
        if (!isAnswerSubmitted) {
          const keyLower = e.key.toLowerCase();
          const numIdx = ['1', '2', '3', '4'].indexOf(keyLower);
          const letterIdx = ['a', 'b', 'c', 'd'].indexOf(keyLower);
          const chosen = numIdx !== -1 ? numIdx : letterIdx;
          if (chosen !== -1 && chosen < currentQ.options.length) {
            e.preventDefault();
            setSelectedOption(currentQ.options[chosen]);
          } else if (e.key === 'Enter' && selectedOption) {
            e.preventDefault();
            handleValidateTestAnswer();
          }
        } else if (e.key === 'Enter' || e.key === 'ArrowRight') {
          e.preventDefault();
          handleNextTestQuestion();
        }
        return;
      }

      // Mode révision cartes mémoires
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        toggleFlip();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleNext();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handlePrev();
      } else if (e.key === '1') {
        e.preventDefault();
        rateCard(1);
      } else if (e.key === '2') {
        e.preventDefault();
        rateCard(2);
      } else if (e.key === '3') {
        e.preventDefault();
        rateCard(3);
      } else if (e.key === '4') {
        e.preventDefault();
        rateCard(4);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    cards.length,
    isTesting,
    testFinished,
    testQuestions,
    testIndex,
    isAnswerSubmitted,
    selectedOption,
    handleValidateTestAnswer,
    handleNextTestQuestion,
    toggleFlip,
    handleNext,
    handlePrev,
    rateCard
  ]);

  // États génération / vide
  if (cards.length === 0) {
    const isGenerating = Boolean(
      data?.status === 'generating' ||
        data?.status === 'queued' ||
        data?.content?.status === 'generating' ||
        data?.content?.status === 'queued'
    );

    if (isGenerating) {
      return (
        <div id="module-carte-memoire" className="w-full max-w-4xl mx-auto p-4 sm:p-6 md:p-8 space-y-6">
          <div
            id="carte-memoire-generating-card"
            className="w-full bg-[#141824] border border-orange-500/30 rounded-2xl p-8 md:p-12 text-center space-y-5 shadow-lg animate-pulse"
          >
            <div className="w-16 h-16 mx-auto rounded-2xl border border-orange-500/30 bg-orange-500/10 flex items-center justify-center text-orange-400">
              <RotateCcw className="w-8 h-8 animate-spin" />
            </div>
            <div className="space-y-2">
              <h3 className="text-xl md:text-2xl font-bold text-white">
                {data?.status === 'queued' || data?.content?.status === 'queued'
                  ? 'En attente dans la file...'
                  : 'Création des cartes mémoire en cours...'}
              </h3>
              <p className="text-slate-400 text-sm md:text-base max-w-lg mx-auto leading-relaxed">
                L'agent IA extrait les définitions, formules et notions clés de votre document pour concevoir vos cartes mémoires.
              </p>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div id="module-carte-memoire" className="w-full max-w-4xl mx-auto p-4 sm:p-6 md:p-8 space-y-6">
        <div
          id="carte-memoire-empty-card"
          className={`w-full rounded-2xl p-8 md:p-12 text-center space-y-5 border shadow-sm ${
            isDark
              ? 'bg-[#141824] border-slate-700/80 text-slate-100'
              : 'bg-white border-stone-200 text-stone-900'
          }`}
        >
          <div
            className={`w-16 h-16 mx-auto rounded-2xl border flex items-center justify-center ${
              isDark
                ? 'bg-slate-800 border-slate-700 text-orange-400'
                : 'bg-stone-100 border-stone-200 text-stone-600'
            }`}
          >
            <GraduationCap className="w-8 h-8" />
          </div>
          <div className="space-y-2">
            <h3 className="text-xl md:text-2xl font-bold">Cartes Mémoire non disponibles</h3>
            <p
              className={`text-sm md:text-base max-w-lg mx-auto leading-relaxed ${
                isDark ? 'text-slate-400' : 'text-stone-500'
              }`}
            >
              Aucune carte de mémorisation n'a encore été générée pour ce document. Lancez la création ci-dessous.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              window.dispatchEvent(
                new CustomEvent('trigger-creation-generate', { detail: { type: 'carte-memoire' } })
              );
            }}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-orange-500 hover:bg-orange-600 active:scale-95 text-white font-semibold rounded-xl text-sm transition-all shadow-sm cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Générer les cartes mémoire</span>
          </button>
        </div>
      </div>
    );
  }

  // MODE QUIZ INTERACTIF (4 options max)
  if (isTesting) {
    const currentQ = testQuestions[testIndex];
    const quizPercent = Math.round((testScore / Math.max(1, testQuestions.length)) * 100);
    const quizNote20 = ((testScore / Math.max(1, testQuestions.length)) * 20).toFixed(1).replace(/\.0$/, '');

    return (
      <div
        id="module-carte-memoire-test"
        data-theme={theme}
        className="w-full max-w-3xl mx-auto p-4 sm:p-6 md:p-8 space-y-5"
      >
        {/* En-tête Quiz */}
        <div
          className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4 border shadow-sm ${
            isDark
              ? 'bg-[#141824] border-slate-700/80 text-slate-100'
              : 'bg-white border-stone-200 text-stone-900'
          }`}
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-orange-500/15 border border-orange-500/35 text-orange-400 flex items-center justify-center font-bold">
              <GraduationCap className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold">Mode Quiz • Cartes Mémoires</h2>
              <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-stone-500'}`}>
                Évaluez votre rappel actif sur {testQuestions.length} notion{testQuestions.length > 1 ? 's' : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              className={`p-2 rounded-xl border transition-colors cursor-pointer ${
                isDark
                  ? 'bg-[#1B2131] border-slate-700 text-slate-300 hover:text-white'
                  : 'bg-stone-50 border-stone-200 text-stone-700'
              }`}
              title={isDark ? 'Mode clair' : 'Mode sombre'}
            >
              {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={exitTest}
              className={`px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                isDark
                  ? 'border-slate-600 bg-[#1B2131] hover:bg-slate-700 text-slate-200'
                  : 'border-stone-300 hover:bg-stone-50 text-stone-700'
              }`}
            >
              Retour aux cartes
            </button>
          </div>
        </div>

        {!testFinished && currentQ ? (
          <div className="space-y-5">
            <div className="space-y-2">
              <div
                className={`flex justify-between items-center text-xs font-semibold ${
                  isDark ? 'text-slate-300' : 'text-stone-600'
                }`}
              >
                <span>
                  Question {testIndex + 1} / {testQuestions.length}
                </span>
                <span>
                  Score : <strong className="text-emerald-400">{testScore}</strong> /{' '}
                  {testIndex + (isAnswerSubmitted ? 1 : 0)}
                </span>
              </div>
              <div className={`w-full h-2 rounded-full overflow-hidden ${isDark ? 'bg-slate-800' : 'bg-stone-200'}`}>
                <div
                  className="h-full bg-orange-500 transition-all duration-300 rounded-full"
                  style={{ width: `${((testIndex + 1) / testQuestions.length) * 100}%` }}
                />
              </div>
            </div>

            <div
              className={`rounded-2xl p-5 sm:p-7 border shadow-lg space-y-6 ${
                isDark
                  ? 'bg-[#141824] border-slate-700/80 text-slate-100'
                  : 'bg-white border-stone-200 text-stone-900'
              }`}
            >
              <div
                className={`text-center py-3 border-b ${
                  isDark ? 'border-slate-700/70' : 'border-stone-100'
                }`}
              >
                <span
                  className={`inline-block text-[11px] font-bold tracking-wider uppercase px-2.5 py-0.5 rounded-full mb-2.5 border ${
                    isDark
                      ? 'bg-orange-500/15 text-orange-300 border-orange-500/35'
                      : 'bg-amber-50 text-amber-700 border-amber-200'
                  }`}
                >
                  Quelle est la définition / réponse ?
                </span>
                <div className="text-lg sm:text-xl md:text-2xl font-bold leading-relaxed break-words whitespace-normal">
                  <MathText text={currentQ.front} />
                </div>
              </div>

              <div className="space-y-3 w-full">
                {currentQ.options.map((option, idx) => {
                  const isSelected = selectedOption === option;
                  const isCorrect = option === currentQ.correctAnswer;
                  const letter = LETTERS[idx] || String(idx + 1);

                  let optionStyle = isDark
                    ? 'border-slate-700/80 bg-[#1B2131] hover:border-orange-400/70 text-slate-100'
                    : 'border-stone-200 hover:border-orange-400 bg-stone-50/60 text-stone-800';

                  let badgeStyle = isDark
                    ? 'bg-slate-800 border-slate-600 text-slate-300'
                    : 'bg-white border-stone-300 text-stone-700';

                  if (isAnswerSubmitted) {
                    if (isCorrect) {
                      optionStyle = isDark
                        ? 'border-emerald-500 bg-emerald-500/15 text-emerald-100 font-medium'
                        : 'border-emerald-500 bg-emerald-50 text-emerald-950 font-medium';
                      badgeStyle = 'bg-emerald-500 border-emerald-400 text-white';
                    } else if (isSelected && !isCorrect) {
                      optionStyle = isDark
                        ? 'border-rose-500 bg-rose-500/15 text-rose-100'
                        : 'border-rose-400 bg-rose-50 text-rose-950';
                      badgeStyle = 'bg-rose-500 border-rose-400 text-white';
                    } else {
                      optionStyle = isDark
                        ? 'border-slate-800 bg-[#141824] opacity-45 text-slate-400'
                        : 'border-stone-200 opacity-50 bg-white text-stone-500';
                    }
                  } else if (isSelected) {
                    optionStyle = isDark
                      ? 'border-orange-500 bg-orange-500/15 text-white ring-1 ring-orange-500/50 font-medium'
                      : 'border-orange-500 bg-orange-50 text-stone-950 ring-1 ring-orange-500 font-medium';
                    badgeStyle = 'bg-orange-500 border-orange-400 text-white';
                  }

                  return (
                    <button
                      key={idx}
                      type="button"
                      disabled={isAnswerSubmitted}
                      onClick={() => setSelectedOption(option)}
                      className={`w-full h-auto min-h-[56px] text-left p-4 rounded-xl border transition-all flex items-start gap-3 ${
                        isAnswerSubmitted ? 'cursor-default' : 'cursor-pointer active:scale-[0.995]'
                      } ${optionStyle}`}
                    >
                      <span
                        className={`w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 text-xs font-extrabold mt-0.5 ${badgeStyle}`}
                      >
                        {letter}
                      </span>
                      <span className="text-sm sm:text-base leading-relaxed flex-1 min-w-0 text-left break-words whitespace-normal">
                        <MathText text={option} inline={true} />
                      </span>
                      {isAnswerSubmitted && isCorrect && (
                        <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                      )}
                      {isAnswerSubmitted && isSelected && !isCorrect && (
                        <XCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="pt-2 flex items-center justify-between gap-3">
                <span className={`hidden sm:inline text-xs ${isDark ? 'text-slate-500' : 'text-stone-400'}`}>
                  {!isAnswerSubmitted ? 'Touches 1–4 puis Entrée' : 'Appuyez sur Entrée pour continuer'}
                </span>

                {!isAnswerSubmitted ? (
                  <button
                    type="button"
                    disabled={!selectedOption}
                    onClick={handleValidateTestAnswer}
                    className="ml-auto px-6 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold text-sm transition-all cursor-pointer"
                  >
                    Valider la réponse
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleNextTestQuestion}
                    className="ml-auto inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white font-bold text-sm transition-all cursor-pointer"
                  >
                    <span>{testIndex + 1 === testQuestions.length ? 'Voir les résultats' : 'Suivante'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div
            className={`rounded-2xl p-6 sm:p-8 border shadow-lg text-center space-y-6 ${
              isDark
                ? 'bg-[#141824] border-slate-700/80 text-slate-100'
                : 'bg-white border-stone-200 text-stone-900'
            }`}
          >
            <div
              className={`w-16 h-16 rounded-2xl border mx-auto flex items-center justify-center ${
                isDark
                  ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-400'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-600'
              }`}
            >
              <Award className="w-8 h-8" />
            </div>

            <div className="space-y-1.5">
              <h3 className="text-2xl font-black">
                {testScore === testQuestions.length
                  ? 'Parfaite maîtrise !'
                  : testScore >= testQuestions.length / 2
                  ? 'Solide mémorisation !'
                  : 'Entraînement terminé !'}
              </h3>
              <p className={`text-sm max-w-md mx-auto ${isDark ? 'text-slate-400' : 'text-stone-600'}`}>
                {testMissedIds.length === 0
                  ? 'Toutes les définitions de vos cartes mémoires sont parfaitement ancrées.'
                  : `${testMissedIds.length} notion${testMissedIds.length > 1 ? 's' : ''} mérite${testMissedIds.length > 1 ? 'nt' : ''} un second passage rapide.`}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 max-w-xs mx-auto">
              <div
                className={`p-3.5 rounded-xl border ${
                  isDark ? 'bg-[#1B2131] border-slate-700' : 'bg-stone-50 border-stone-200'
                }`}
              >
                <div className="text-2xl font-black text-orange-400">{quizNote20}/20</div>
                <div className={`text-[11px] font-semibold ${isDark ? 'text-slate-400' : 'text-stone-500'}`}>
                  Note estimée
                </div>
              </div>
              <div
                className={`p-3.5 rounded-xl border ${
                  isDark ? 'bg-[#1B2131] border-slate-700' : 'bg-stone-50 border-stone-200'
                }`}
              >
                <div className="text-2xl font-black text-emerald-400">
                  {testScore}/{testQuestions.length}
                </div>
                <div className={`text-[11px] font-semibold ${isDark ? 'text-slate-400' : 'text-stone-500'}`}>
                  Score ({quizPercent}%)
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-3 justify-center pt-2">
              {testMissedIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => startTest(testMissedIds)}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white font-bold text-sm transition-all cursor-pointer"
                >
                  <AlertTriangle className="w-4 h-4" />
                  <span>Rejouer les erreurs ({testMissedIds.length})</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => startTest()}
                className={`inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl border font-semibold text-sm transition-colors cursor-pointer ${
                  isDark
                    ? 'border-slate-600 bg-[#1B2131] hover:bg-slate-700 text-slate-100'
                    : 'border-stone-300 hover:bg-stone-50 text-stone-800'
                }`}
              >
                <RotateCcw className="w-4 h-4" />
                <span>Recommencer</span>
              </button>
              <button
                type="button"
                onClick={exitTest}
                className={`inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl font-semibold text-sm transition-colors cursor-pointer ${
                  isDark
                    ? 'bg-slate-700 hover:bg-slate-600 text-white'
                    : 'bg-stone-900 hover:bg-stone-800 text-white'
                }`}
              >
                <span>Retourner aux cartes</span>
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  const currentLevel = cardLevels[current.id];
  const masteredPct = (stats.mastered / cards.length) * 100;
  const mediumPct = (stats.medium / cards.length) * 100;
  const hardPct = (stats.hard / cards.length) * 100;

  return (
    <div
      id="module-carte-memoire"
      data-theme={theme}
      className="w-full max-w-4xl mx-auto p-4 sm:p-6 md:p-8 space-y-5"
    >
      <CoverageProgressBar coverage={extractCoverageFromData(data)} toolType="carte-memoire" isDark={isDark} />
      {/* En-tête : Compteurs 3 niveaux + Mélanger + Mode Quiz + Thème */}
      <div id="carte-memoire-header" className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span
            id="carte-memoire-progress-count"
            className={`inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-full border transition-all ${
              allMastered
                ? isDark
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-emerald-50 border-emerald-300 text-emerald-800'
                : isDark
                ? 'bg-[#141824] border-slate-700 text-slate-200'
                : 'bg-stone-100 border-stone-300 text-stone-700'
            }`}
          >
            <BookmarkCheck className="w-3.5 h-3.5 text-emerald-400" />
            <span>
              {stats.mastered} / {cards.length} maîtrisée{stats.mastered > 1 ? 's' : ''}
            </span>
          </span>

          {stats.medium > 0 && (
            <span
              className={`text-xs font-semibold px-2.5 py-1 rounded-full border ${
                isDark
                  ? 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                  : 'bg-amber-50 border-amber-200 text-amber-800'
              }`}
            >
              {stats.medium} moyenne{stats.medium > 1 ? 's' : ''}
            </span>
          )}

          {stats.hard > 0 && (
            <span
              className={`text-xs font-semibold px-2.5 py-1 rounded-full border ${
                isDark
                  ? 'bg-rose-500/15 border-rose-500/35 text-rose-300'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              {stats.hard} à revoir
            </span>
          )}

          {fsrsStats.reviewedCount > 0 && (
            <span
              title="Taux de mémorisation estimé selon votre historique de révision"
              className={`inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full border ${
                isDark
                  ? 'bg-sky-500/15 border-sky-500/35 text-sky-300'
                  : 'bg-sky-50 border-sky-200 text-sky-800'
              }`}
            >
              <Clock className="w-3 h-3" />
              <span>Rétention {fsrsStats.avgRetentionPercent}%</span>
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleShuffleDeck}
            title="Mélanger l'ordre des cartes"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-semibold transition-colors cursor-pointer ${
              isDark
                ? 'bg-[#141824] border-slate-700 text-slate-300 hover:text-white hover:border-slate-500'
                : 'bg-white border-stone-300 text-stone-700 hover:bg-stone-50'
            }`}
          >
            <Shuffle className="w-3.5 h-3.5 text-orange-400" />
            <span className="hidden sm:inline">Mélanger</span>
          </button>

          {Object.keys(cardLevels).length > 0 && (
            <button
              type="button"
              onClick={handleResetProgress}
              title="Réinitialiser votre progression sauvegardée"
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full border text-xs font-semibold transition-colors cursor-pointer ${
                isDark
                  ? 'bg-[#141824] border-slate-700 text-slate-400 hover:text-rose-300 hover:border-rose-500/40'
                  : 'bg-white border-stone-300 text-stone-500 hover:text-rose-700'
              }`}
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}

          {cards.length >= 2 && (
            <button
              id="btn-start-mastery-test"
              type="button"
              onClick={() => startTest()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold shadow-sm shadow-orange-500/25 transition-all active:scale-95 cursor-pointer"
            >
              <GraduationCap className="w-3.5 h-3.5" />
              <span>Mode Quiz</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={isExportingPdf}
            title="Télécharger toutes les cartes mémoires (Recto / Verso) en PDF"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold transition-all cursor-pointer"
          >
            {downloadedPdf ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-300" />
                <span>PDF prêt</span>
              </>
            ) : isExportingPdf ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Export...</span>
              </>
            ) : (
              <>
                <Download className="w-3.5 h-3.5" />
                <span>PDF</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            title={isDark ? 'Passer en mode clair' : 'Passer en mode sombre'}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border text-xs font-semibold transition-colors cursor-pointer ${
              isDark
                ? 'bg-[#141824] border-slate-700 text-slate-300 hover:text-white'
                : 'bg-white border-stone-300 text-stone-700 hover:bg-stone-50'
            }`}
          >
            {isDark ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-slate-600" />}
            <span className="hidden sm:inline">{isDark ? 'Clair' : 'Sombre'}</span>
          </button>
        </div>
      </div>

      {/* Barre empilée 3 niveaux */}
      <div
        className={`w-full h-2 rounded-full overflow-hidden flex ${isDark ? 'bg-slate-800' : 'bg-stone-200'}`}
        title={`Maîtrisées: ${stats.mastered} • Moyennes: ${stats.medium} • Difficiles: ${stats.hard}`}
      >
        {masteredPct > 0 && (
          <div className="h-full bg-emerald-500 transition-all duration-300" style={{ width: `${masteredPct}%` }} />
        )}
        {mediumPct > 0 && (
          <div className="h-full bg-amber-400 transition-all duration-300" style={{ width: `${mediumPct}%` }} />
        )}
        {hardPct > 0 && (
          <div className="h-full bg-rose-500 transition-all duration-300" style={{ width: `${hardPct}%` }} />
        )}
      </div>

      {/* Filtres par thèmes / À réviser / À revoir */}
      {(uniqueTags.length > 1 || fsrsStats.reviewedCount > 0 || (stats.mastered > 0 && stats.mastered < cards.length)) && (
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => applyFilter('ALL')}
            className={`inline-flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
              selectedTag === 'ALL'
                ? 'bg-orange-500 border-orange-400 text-white'
                : isDark
                ? 'bg-[#141824] border-slate-700 text-slate-300 hover:border-slate-500'
                : 'bg-white border-stone-200 text-stone-600 hover:bg-stone-50'
            }`}
          >
            <span>Toutes ({cards.length})</span>
          </button>

          {fsrsStats.reviewedCount > 0 && fsrsStats.dueCount > 0 && fsrsStats.dueCount < cards.length && (
            <button
              type="button"
              onClick={() => applyFilter('DUE_NOW')}
              className={`inline-flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                selectedTag === 'DUE_NOW'
                  ? 'bg-sky-600 border-sky-400 text-white'
                  : isDark
                  ? 'bg-[#141824] border-sky-500/40 text-sky-300 hover:bg-sky-500/10'
                  : 'bg-sky-50 border-sky-200 text-sky-700 hover:bg-sky-100'
              }`}
            >
              <Clock className="w-3 h-3" />
              <span>À réviser aujourd’hui ({fsrsStats.dueCount})</span>
            </button>
          )}

          {stats.mastered > 0 && stats.mastered < cards.length && (
            <button
              type="button"
              onClick={() => applyFilter('TO_REVIEW')}
              className={`inline-flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                selectedTag === 'TO_REVIEW'
                  ? 'bg-rose-500 border-rose-400 text-white'
                  : isDark
                  ? 'bg-[#141824] border-rose-500/35 text-rose-300 hover:bg-rose-500/10'
                  : 'bg-rose-50 border-rose-200 text-rose-700 hover:bg-rose-100'
              }`}
            >
              <Flame className="w-3 h-3" />
              <span>Non maîtrisées ({cards.length - stats.mastered})</span>
            </button>
          )}

          {uniqueTags.length > 1 &&
            uniqueTags.map((tag) => {
              const count = cards.filter((c) => c.tag === tag).length;
              const active = selectedTag === tag;
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => applyFilter(tag)}
                  className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-semibold border transition-all cursor-pointer ${
                    active
                      ? 'bg-orange-500 border-orange-400 text-white'
                      : isDark
                      ? 'bg-[#141824] border-slate-700 text-slate-300 hover:border-slate-500'
                      : 'bg-white border-stone-200 text-stone-600 hover:bg-stone-50'
                  }`}
                >
                  <Tag className="w-3 h-3 opacity-70" />
                  <span>
                    {tag} ({count})
                  </span>
                </button>
              );
            })}
        </div>
      )}

      {/* Bannière de célébration 100 % maîtrisé */}
      {allMastered && (
        <div
          id="carte-memoire-mastery-banner"
          className={`flex flex-col sm:flex-row items-center justify-between gap-3 p-4 rounded-2xl border ${
            isDark
              ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-100'
              : 'bg-emerald-50 border-emerald-200 text-emerald-950'
          }`}
        >
          <div className="flex items-center gap-2.5 text-center sm:text-left">
            <Sparkles className="w-5 h-5 text-emerald-400 shrink-0" />
            <p className="text-xs sm:text-sm font-semibold">
              Deck maîtrisé à 100 % ! Validez définitivement vos acquis avec le Mode Quiz.
            </p>
          </div>
          <button
            type="button"
            onClick={() => startTest()}
            className="shrink-0 inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-all active:scale-95 cursor-pointer"
          >
            <GraduationCap className="w-3.5 h-3.5" />
            <span>Lancer le Quiz final</span>
          </button>
        </div>
      )}

      {/* Scène principale de la Flashcard 3D avec swipe tactile */}
      <div id="flashcard-stage" className="flex flex-col items-center justify-center space-y-5 py-2">
        <div
          id="flashcard-interactive-box"
          onClick={toggleFlip}
          onTouchStart={(e) => {
            const t = e.touches[0];
            if (t) touchStartRef.current = { x: t.clientX, y: t.clientY };
          }}
          onTouchEnd={(e) => {
            const start = touchStartRef.current;
            touchStartRef.current = null;
            const t = e.changedTouches[0];
            if (!start || !t) return;
            const dx = t.clientX - start.x;
            const dy = t.clientY - start.y;
            if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.4) {
              if (dx < 0) handleNext();
              else handlePrev();
            }
          }}
          className="w-full max-w-2xl min-h-[320px] h-auto cursor-pointer perspective-1000 select-none group"
        >
          <motion.div
            id="flashcard-motion-wrapper"
            animate={{ rotateY: isFlipped ? 180 : 0 }}
            transition={{ duration: 0.42, ease: 'easeInOut' }}
            className={`w-full h-auto min-h-[320px] relative rounded-2xl border p-6 sm:p-8 shadow-xl flex flex-col justify-between transform-style-3d transition-colors ${
              isDark
                ? isFlipped
                  ? 'bg-[#171E2E] border-orange-500/45 text-slate-100'
                  : 'bg-[#141824] border-slate-700/80 hover:border-slate-500 text-slate-100'
                : isFlipped
                ? 'bg-orange-50/30 border-orange-300 text-stone-900'
                : 'bg-white border-stone-200 hover:border-stone-300 text-stone-900'
            }`}
          >
            {/* En-tête de la carte (Recto / Verso + Tag + Statut) */}
            <div
              className={`flex items-center justify-between gap-2 pb-3 border-b text-xs ${
                isDark ? 'border-slate-700/70' : 'border-stone-100'
              } ${isFlipped ? '[transform:rotateY(180deg)]' : ''}`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={`px-2.5 py-0.5 rounded-md text-[11px] font-extrabold uppercase tracking-wider ${
                    isFlipped
                      ? isDark
                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35'
                        : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                      : isDark
                      ? 'bg-orange-500/15 text-orange-300 border border-orange-500/35'
                      : 'bg-orange-50 text-orange-700 border border-orange-200'
                  }`}
                >
                  {isFlipped ? 'Verso • Réponse' : 'Recto • Notion'}
                </span>
                {current.tag && (
                  <span
                    className={`truncate text-[11px] font-semibold px-2 py-0.5 rounded-md ${
                      isDark ? 'bg-slate-800 text-slate-300' : 'bg-stone-100 text-stone-600'
                    }`}
                  >
                    {current.tag}
                  </span>
                )}
              </div>

              {currentLevel && (
                <span
                  className={`shrink-0 text-[11px] font-bold px-2 py-0.5 rounded-full ${
                    currentLevel === 'mastered'
                      ? isDark
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : 'bg-emerald-100 text-emerald-800'
                      : currentLevel === 'medium'
                      ? isDark
                        ? 'bg-amber-500/15 text-amber-300'
                        : 'bg-amber-100 text-amber-800'
                      : isDark
                      ? 'bg-rose-500/15 text-rose-300'
                      : 'bg-rose-100 text-rose-800'
                  }`}
                >
                  {currentLevel === 'mastered'
                    ? 'Maîtrisée'
                    : currentLevel === 'medium'
                    ? 'Moyenne'
                    : 'Difficile'}
                </span>
              )}
            </div>

            {/* Contenu principal Recto / Verso */}
            <div className="my-auto py-6 w-full">
              {!isFlipped ? (
                <div
                  id="flashcard-front-text"
                  className="text-xl sm:text-2xl font-bold text-center leading-relaxed break-words whitespace-normal"
                >
                  <MathText text={current.front} />
                </div>
              ) : (
                <div
                  id="flashcard-back-text"
                  className="text-base md:text-lg font-normal leading-relaxed break-words [transform:rotateY(180deg)] text-left space-y-4"
                >
                  {current.definition && (
                    <div className="leading-relaxed font-medium">
                      <MathText text={current.definition} />
                    </div>
                  )}
                  {current.examples && current.examples.length > 0 && (
                    <div
                      className={`space-y-2.5 pt-3 border-t ${
                        isDark ? 'border-slate-700/70' : 'border-stone-200'
                      }`}
                    >
                      {current.examples.map((ex, exIdx) => (
                        <div
                          key={exIdx}
                          className={`p-3.5 rounded-xl border text-xs sm:text-sm leading-relaxed ${
                            isDark
                              ? 'bg-orange-500/10 border-orange-500/30 text-slate-200'
                              : 'bg-amber-50/70 border-amber-200/80 text-stone-800'
                          }`}
                        >
                          <MathText text={ex} />
                        </div>
                      ))}
                    </div>
                  )}
                  {!current.definition && (!current.examples || current.examples.length === 0) && (
                    <div className="whitespace-pre-line">
                      <MathText text={current.back} />
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Pied de carte */}
            <div
              className={`flex items-center justify-between text-xs pt-3 border-t ${
                isDark ? 'border-slate-700/70 text-slate-400' : 'border-stone-100 text-stone-400'
              } ${isFlipped ? '[transform:rotateY(180deg)]' : ''}`}
            >
              <span>
                Carte {safeQueueIndex + 1} / {activeQueue.length}
              </span>
              <span className="inline-flex items-center gap-1.5 opacity-80">
                <RotateCw className="w-3.5 h-3.5" />
                <span>{isFlipped ? 'Évaluez votre rappel ci-dessous' : 'Cliquer pour voir la réponse'}</span>
              </span>
            </div>
          </motion.div>
        </div>

        {/* Notification discrète de planification de rappel espacé */}
        {requeueToast && (
          <motion.div
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            className={`text-xs font-semibold px-3 py-1 rounded-lg border ${
              isDark
                ? 'bg-sky-500/15 border-sky-500/35 text-sky-200'
                : 'bg-sky-50 border-sky-200 text-sky-800'
            }`}
          >
            {requeueToast}
          </motion.div>
        )}

        {/* Boutons d'auto-évaluation scientifique à 4 niveaux avec intervalle de révision calculé */}
        <div
          id="flashcard-evaluation-row"
          className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5 w-full max-w-2xl"
        >
          <button
            id="btn-card-again"
            type="button"
            onClick={() => rateCard(1)}
            className={`py-2.5 px-3 rounded-lg border text-xs sm:text-sm font-bold flex flex-col items-center justify-center gap-0.5 transition-all active:scale-95 cursor-pointer ${
              isDark
                ? 'border-rose-500/45 bg-rose-500/15 hover:bg-rose-500/25 text-rose-200'
                : 'border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-800'
            }`}
            title="Raccourci : touche 1 (reprogramme immédiatement)"
          >
            <span>À revoir</span>
            <span className="text-[10px] opacity-80 font-medium">{currentIntervals[1]}</span>
          </button>

          <button
            id="btn-card-hard"
            type="button"
            onClick={() => rateCard(2)}
            className={`py-2.5 px-3 rounded-lg border text-xs sm:text-sm font-bold flex flex-col items-center justify-center gap-0.5 transition-all active:scale-95 cursor-pointer ${
              isDark
                ? 'border-amber-500/45 bg-amber-500/15 hover:bg-amber-500/25 text-amber-200'
                : 'border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800'
            }`}
            title="Raccourci : touche 2"
          >
            <span>Difficile</span>
            <span className="text-[10px] opacity-80 font-medium">{currentIntervals[2]}</span>
          </button>

          <button
            id="btn-card-good"
            type="button"
            onClick={() => rateCard(3)}
            className={`py-2.5 px-3 rounded-lg border text-xs sm:text-sm font-bold flex flex-col items-center justify-center gap-0.5 transition-all active:scale-95 cursor-pointer ${
              isDark
                ? 'border-sky-500/50 bg-sky-600/90 hover:bg-sky-500 text-white shadow-sm shadow-sky-600/20'
                : 'border-sky-600 bg-sky-600 hover:bg-sky-700 text-white shadow-xs'
            }`}
            title="Raccourci : touche 3"
          >
            <span>Bien</span>
            <span className="text-[10px] opacity-90 font-medium">{currentIntervals[3]}</span>
          </button>

          <button
            id="btn-card-mastered"
            type="button"
            onClick={() => rateCard(4)}
            className={`py-2.5 px-3 rounded-lg border text-xs sm:text-sm font-bold flex flex-col items-center justify-center gap-0.5 transition-all active:scale-95 cursor-pointer ${
              isDark
                ? 'border-emerald-500/50 bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm shadow-emerald-600/20'
                : 'border-emerald-600 bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs'
            }`}
            title="Raccourci : touche 4"
          >
            <span className="inline-flex items-center gap-1">
              <Check className="w-3.5 h-3.5 hidden sm:inline" />
              <span>Facile</span>
            </span>
            <span className="text-[10px] opacity-90 font-medium">{currentIntervals[4]}</span>
          </button>
        </div>

        {/* Navigation & Retourner + Aide clavier */}
        <div id="flashcard-nav-controls" className="flex flex-wrap items-center justify-center gap-3">
          <button
            id="btn-card-prev"
            type="button"
            onClick={handlePrev}
            className={`p-2.5 rounded-xl border transition-colors active:scale-95 cursor-pointer ${
              isDark
                ? 'border-slate-700 bg-[#141824] hover:bg-slate-800 text-slate-200'
                : 'border-stone-200 bg-white hover:bg-stone-100 text-stone-700'
            }`}
            title="Carte précédente (←)"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>

          <button
            id="btn-card-flip"
            type="button"
            onClick={toggleFlip}
            className={`px-4 py-2 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors active:scale-95 cursor-pointer ${
              isDark
                ? 'border-slate-700 bg-[#1B2131] hover:bg-slate-700 text-slate-100'
                : 'border-stone-200 bg-stone-100 hover:bg-stone-200 text-stone-800'
            }`}
          >
            <RotateCw className="w-4 h-4 text-orange-400" />
            <span>Retourner</span>
          </button>

          <button
            id="btn-card-next"
            type="button"
            onClick={handleNext}
            className={`p-2.5 rounded-xl border transition-colors active:scale-95 cursor-pointer ${
              isDark
                ? 'border-slate-700 bg-[#141824] hover:bg-slate-800 text-slate-200'
                : 'border-stone-200 bg-white hover:bg-stone-100 text-stone-700'
            }`}
            title="Carte suivante (→)"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>

        <div
          className={`hidden sm:inline-flex items-center gap-1.5 text-xs ${
            isDark ? 'text-slate-500' : 'text-stone-400'
          }`}
        >
          <Keyboard className="w-3.5 h-3.5" />
          <span>Espace : retourner • ← → : naviguer • 1 À revoir • 2 Difficile • 3 Bien • 4 Facile</span>
        </div>
      </div>

      {/* FEUILLE COMPLÈTE DES CARTES MÉMOIRES (RECTO / VERSO) — MONTÉE UNIQUEMENT PENDANT L'EXPORT PDF */}
      {isExportingPdf && (
        <div
          id="flashcards-printable-sheet"
          style={{
            position: 'fixed',
            left: '-99999px',
            top: 0,
            width: '860px',
            zIndex: -9999,
            pointerEvents: 'none',
            backgroundColor: isDark ? '#0B0F1A' : '#ffffff'
          }}
          className={`p-7 space-y-5 ${
            isDark ? 'bg-[#0B0F1A] text-slate-100' : 'bg-white text-stone-900'
          }`}
          aria-hidden="true"
        >
          <header
            data-pdf-block="true"
            className={`rounded-2xl p-6 border space-y-2 ${
              isDark
                ? 'bg-[#141824] border-slate-700/80 text-white'
                : 'bg-stone-50 border-stone-200 text-stone-900'
            }`}
          >
            <span
              className={`inline-block text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full border ${
                isDark
                  ? 'bg-orange-500/15 text-orange-300 border-orange-500/35'
                  : 'bg-orange-50 text-orange-700 border-orange-200'
              }`}
            >
              Cartes Mémoires (Flashcards) • {cards.length} cartes
            </span>
            <h1 className="text-xl font-black tracking-tight">
              <MathText text={data?.title || 'Cartes Mémoires'} inline />
            </h1>
          </header>

          <div className="space-y-4">
            {cards.map((card, idx) => (
              <div
                key={card.id}
                data-pdf-block="true"
                className={`rounded-2xl p-5 border space-y-3 ${
                  isDark
                    ? 'bg-[#141824] border-slate-700/80 text-slate-100'
                    : 'bg-white border-stone-200 text-stone-900'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className={`text-[11px] font-bold uppercase tracking-wider ${isDark ? 'text-orange-300' : 'text-orange-600'}`}>
                    Carte {idx + 1} / {cards.length}
                  </span>
                  {card.tag && (
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                        isDark
                          ? 'bg-indigo-500/15 text-indigo-300 border-indigo-500/35'
                          : 'bg-indigo-50 text-indigo-700 border-indigo-200'
                      }`}
                    >
                      {card.tag}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  <div
                    className={`rounded-xl p-4 border space-y-1.5 ${
                      isDark
                        ? 'bg-[#0F1420] border-slate-700/70'
                        : 'bg-stone-50 border-stone-200'
                    }`}
                  >
                    <span className={`block text-[10px] font-extrabold uppercase tracking-wider ${isDark ? 'text-slate-400' : 'text-stone-500'}`}>
                      Recto • Question / Notion
                    </span>
                    <div className="text-sm font-bold leading-snug">
                      <MathText text={card.front} />
                    </div>
                    {card.hint && (
                      <p className={`text-xs italic pt-1 ${isDark ? 'text-amber-300/90' : 'text-amber-700'}`}>
                        Indice : <MathText text={card.hint} inline />
                      </p>
                    )}
                  </div>

                  <div
                    className={`rounded-xl p-4 border space-y-1.5 ${
                      isDark
                        ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-100'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-950'
                    }`}
                  >
                    <span className={`block text-[10px] font-extrabold uppercase tracking-wider ${isDark ? 'text-emerald-300' : 'text-emerald-800'}`}>
                      Verso • Réponse & Explication
                    </span>
                    <div className="text-xs sm:text-sm leading-relaxed">
                      <MathText text={card.back} />
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
