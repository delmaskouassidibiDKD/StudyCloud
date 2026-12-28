import { useState, useEffect, useMemo, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  CheckCircle2,
  XCircle,
  RotateCcw,
  Award,
  ChevronRight,
  HelpCircle,
  Flame,
  Sun,
  Moon,
  AlertTriangle,
  Sparkles,
  Keyboard,
  Download,
  Check,
  Loader2,
  Clock
} from 'lucide-react';
import { exportHtmlElementToPdf } from '../../utils/exportStudyPdf';
import {
  computeStableDeckKey,
  getFsrsDeckStats,
  loadFsrsDeckStore,
  rateFsrsCardInStore,
  saveFsrsDeckStore,
  type FsrsDeckStore
} from '../../utils/fsrsStudyEngine';
import { QuestionQCM } from './types';
import { MathText } from '../MathText';
import { CoverageProgressBar, extractCoverageFromData } from './CoverageProgressBar';
import {
  shuffleOptionsWithCorrectIndex,
  cleanExplanationOfStaticLetterPrefixes
} from '../../services/aiCreationGenerator';

const THEME_STORAGE_KEY = 'studycloud-creation-theme';
const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

function extractOptionsFromText(text: string): { questionText: string; extractedOptions: string[] } {
  const regexPattern = /(?:^|\n|\s+)(?:[A-Da-d][\)\.\:\-]|\([A-Da-d]\))\s+([^\n]+)/g;
  const matches: string[] = [];
  let match;
  while ((match = regexPattern.exec(text)) !== null) {
    if (match[1] && match[1].trim()) {
      matches.push(match[1].trim());
    }
  }

  if (matches.length >= 2) {
    const firstOptionIndex = text.search(/(?:^|\n|\s+)(?:[A-Da-d][\)\.\:\-]|\([A-Da-d]\))\s+/);
    const cleanedQuestion = firstOptionIndex > 10 ? text.substring(0, firstOptionIndex).trim() : text;
    return { questionText: cleanedQuestion, extractedOptions: matches };
  }

  return { questionText: text, extractedOptions: [] };
}

function isPlaceholderOption(opt: string): boolean {
  if (!opt) return true;
  const s = opt.trim().toLowerCase();
  return /^(?:option|choix|proposition)?\s*([a-d]|1|2|3|4)\.?$/i.test(s);
}

function normalizeQuestions(input: any): QuestionQCM[] {
  if (!input) return [];
  const list = Array.isArray(input)
    ? input
    : Array.isArray(input?.questions)
    ? input.questions
    : Array.isArray(input?.data?.questions)
    ? input.data.questions
    : Array.isArray(input?.data)
    ? input.data
    : Array.isArray(input?.qcm)
    ? input.qcm
    : [];

  if (!Array.isArray(list) || list.length === 0) return [];

  return list
    .map((q: any, idx: number) => {
      let rawQuestion = String(
        q.question || q.texte || q.title || q.enonce || q.statement || `Question n°${idx + 1}`
      );

      let candidates: any[] = [];
      const optProp = q.options || q.choices || q.propositions || q.reponses || q.answers || q.choix;
      if (Array.isArray(optProp)) {
        candidates = optProp;
      } else if (optProp && typeof optProp === 'object') {
        const keys = [
          'A',
          'B',
          'C',
          'D',
          'a',
          'b',
          'c',
          'd',
          'optionA',
          'optionB',
          'optionC',
          'optionD',
          '1',
          '2',
          '3',
          '4'
        ];
        const found: any[] = [];
        for (const k of keys) {
          if (optProp[k] !== undefined) found.push(optProp[k]);
        }
        candidates = found.length >= 2 ? found : Object.values(optProp);
      }

      if (candidates.length < 2) {
        const directProps = [
          q.optionA ?? q.option_a ?? q.A ?? q.a ?? q.propA ?? q.choixA,
          q.optionB ?? q.option_b ?? q.B ?? q.b ?? q.propB ?? q.choixB,
          q.optionC ?? q.option_c ?? q.C ?? q.c ?? q.propC ?? q.choixC,
          q.optionD ?? q.option_d ?? q.D ?? q.d ?? q.propD ?? q.choixD
        ].filter((v) => v !== undefined && v !== null);
        if (directProps.length >= 2) {
          candidates = directProps;
        }
      }

      let cleanOptions = candidates
        .map((item) => {
          if (typeof item === 'string') return item.trim();
          if (typeof item === 'number' || typeof item === 'boolean') return String(item);
          if (item && typeof item === 'object') {
            return String(
              item.text ??
                item.texte ??
                item.label ??
                item.valeur ??
                item.value ??
                item.content ??
                item.proposition ??
                item.reponse ??
                item.description ??
                JSON.stringify(item)
            ).trim();
          }
          return '';
        })
        .filter(Boolean);

      const allPlaceholders = cleanOptions.length === 0 || cleanOptions.every(isPlaceholderOption);
      if (allPlaceholders) {
        const extracted = extractOptionsFromText(rawQuestion);
        if (extracted.extractedOptions.length >= 2) {
          rawQuestion = extracted.questionText;
          cleanOptions = extracted.extractedOptions;
        }
      }

      if (cleanOptions.length < 2 || cleanOptions.every(isPlaceholderOption)) {
        return null;
      }

      let corrIdx = 0;
      if (typeof q.correctIndex === 'number') corrIdx = q.correctIndex;
      else if (typeof q.correct_index === 'number') corrIdx = q.correct_index;
      else if (typeof q.correctAnswer === 'number') corrIdx = q.correctAnswer;
      else if (typeof q.bonneReponse === 'number') corrIdx = q.bonneReponse;
      else if (typeof q.correctIndex === 'string') corrIdx = parseInt(q.correctIndex, 10) || 0;
      else if (
        typeof q.correctAnswer === 'boolean' ||
        typeof q.correct_answer === 'boolean' ||
        typeof q.isTrue === 'boolean'
      ) {
        const boolVal =
          typeof q.correctAnswer === 'boolean'
            ? q.correctAnswer
            : typeof q.correct_answer === 'boolean'
            ? q.correct_answer
            : q.isTrue;
        corrIdx = boolVal ? 0 : 1;
      } else if (typeof q.correctAnswer === 'string' || typeof q.correct_answer === 'string') {
        const rawAns = String(q.correctAnswer || q.correct_answer).trim();
        const letterIdx = ['a', 'b', 'c', 'd'].indexOf(rawAns.toLowerCase());
        if (letterIdx !== -1 && letterIdx < cleanOptions.length) {
          corrIdx = letterIdx;
        } else {
          const foundIdx = cleanOptions.findIndex(
            (o: string) => o.trim().toLowerCase() === rawAns.toLowerCase()
          );
          if (foundIdx !== -1) corrIdx = foundIdx;
        }
      }

      let explText = '';
      if (typeof q.explanation === 'string') {
        explText = q.explanation;
      } else if (q.explanation && typeof q.explanation === 'object') {
        const parts: string[] = [];
        if (q.explanation.theory) parts.push(q.explanation.theory);
        if (Array.isArray(q.explanation.examples) && q.explanation.examples.length > 0) {
          parts.push(
            q.explanation.examples
              .map((ex: string, i: number) => `• Exemple ${i + 1} : ${ex}`)
              .join('\n')
          );
        }
        explText = parts.join('\n\n') || JSON.stringify(q.explanation);
      } else {
        explText = q.explication || q.justification || '';
      }

      const { shuffledOptions, newCorrectIndex } = shuffleOptionsWithCorrectIndex(cleanOptions, corrIdx);
      const sanitizedExpl = cleanExplanationOfStaticLetterPrefixes(explText);

      return {
        id: q.id || `q_${idx + 1}`,
        question: rawQuestion,
        options: shuffledOptions,
        correctIndex: newCorrectIndex,
        explanation: sanitizedExpl || explText
      };
    })
    .filter((item): item is QuestionQCM => Boolean(item));
}

function getGradeMention(percent: number): { label: string; colorDark: string; colorLight: string } {
  if (percent >= 90) {
    return {
      label: 'Maîtrise exceptionnelle',
      colorDark: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
      colorLight: 'bg-emerald-50 text-emerald-800 border-emerald-200'
    };
  }
  if (percent >= 75) {
    return {
      label: 'Très bon niveau',
      colorDark: 'bg-sky-500/15 text-sky-300 border-sky-500/40',
      colorLight: 'bg-sky-50 text-sky-800 border-sky-200'
    };
  }
  if (percent >= 50) {
    return {
      label: 'Bases acquises',
      colorDark: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
      colorLight: 'bg-amber-50 text-amber-800 border-amber-200'
    };
  }
  return {
    label: 'À consolider',
    colorDark: 'bg-rose-500/15 text-rose-300 border-rose-500/40',
    colorLight: 'bg-rose-50 text-rose-800 border-rose-200'
  };
}

export default function Questionnaire({ data }: { data?: any }) {
  const allQuestions = useMemo(() => normalizeQuestions(data), [data]);

  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'light' || saved === 'dark') return saved;
    }
    return 'dark';
  });

  const [activeIds, setActiveIds] = useState<string[] | null>(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [downloadedPdf, setDownloadedPdf] = useState(false);

  const handleDownloadPdf = useCallback(async () => {
    if (isExportingPdf || allQuestions.length === 0) return;
    try {
      setIsExportingPdf(true);
      await new Promise((r) => setTimeout(r, 90));
      const el = document.getElementById('questionnaire-printable-sheet');
      if (el) {
        await exportHtmlElementToPdf(el, data?.title || 'Questionnaire_QCM', {
          backgroundColor: theme === 'dark' ? '#0B0F1A' : '#ffffff',
        });
        setDownloadedPdf(true);
        setTimeout(() => setDownloadedPdf(false), 2500);
      }
    } catch (err) {
      console.error('Erreur export PDF QCM:', err);
    } finally {
      setIsExportingPdf(false);
    }
  }, [isExportingPdf, allQuestions.length, data?.title, theme]);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [showResult, setShowResult] = useState(false);
  const [answersMap, setAnswersMap] = useState<Record<string, number>>({});
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [isFinished, setIsFinished] = useState(false);

  const fsrsDeckKey = useMemo(
    () =>
      allQuestions.length > 0
        ? computeStableDeckKey(
            'qcm',
            allQuestions.map((q) => ({ id: q.id, text: q.question }))
          )
        : '',
    [allQuestions]
  );
  const [fsrsStore, setFsrsStore] = useState<FsrsDeckStore>({});

  const isDark = theme === 'dark';

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {}
      return next;
    });
  }, []);

  useEffect(() => {
    setActiveIds(null);
    setCurrentIndex(0);
    setSelectedOption(null);
    setShowResult(false);
    setAnswersMap({});
    setScore(0);
    setStreak(0);
    setBestStreak(0);
    setIsFinished(false);
    setFsrsStore(fsrsDeckKey ? loadFsrsDeckStore(fsrsDeckKey) : {});
  }, [data, fsrsDeckKey]);

  const fsrsStats = useMemo(
    () => getFsrsDeckStats(fsrsStore, allQuestions.map((q) => q.id)),
    [fsrsStore, allQuestions]
  );

  const questions: QuestionQCM[] = useMemo(() => {
    if (!activeIds) return allQuestions;
    const set = new Set(activeIds);
    const filtered = allQuestions.filter((q) => set.has(q.id));
    return filtered.length > 0 ? filtered : allQuestions;
  }, [allQuestions, activeIds]);

  const currentQ = questions[currentIndex] || questions[0];

  const handleSelect = useCallback(
    (index: number) => {
      if (!currentQ || selectedOption !== null || isFinished) return;
      if (index < 0 || index >= currentQ.options.length) return;
      setSelectedOption(index);
      setShowResult(true);
      setAnswersMap((prev) => ({ ...prev, [currentQ.id]: index }));
      const isCorrect = index === currentQ.correctIndex;
      const { nextStore } = rateFsrsCardInStore(fsrsStore, currentQ.id, isCorrect ? 3 : 1);
      setFsrsStore(nextStore);
      if (fsrsDeckKey) {
        saveFsrsDeckStore(fsrsDeckKey, nextStore);
      }
      if (isCorrect) {
        setScore((prev) => prev + 1);
        setStreak((prev) => {
          const next = prev + 1;
          setBestStreak((b) => Math.max(b, next));
          return next;
        });
      } else {
        setStreak(0);
      }
    },
    [currentQ, selectedOption, isFinished, fsrsStore, fsrsDeckKey]
  );

  const handleNext = useCallback(() => {
    if (questions.length === 0) return;
    if (currentIndex < questions.length - 1) {
      setCurrentIndex((prev) => prev + 1);
      setSelectedOption(null);
      setShowResult(false);
    } else {
      setIsFinished(true);
    }
  }, [currentIndex, questions.length]);

  const handleReset = useCallback(() => {
    setActiveIds(null);
    setCurrentIndex(0);
    setSelectedOption(null);
    setShowResult(false);
    setAnswersMap({});
    setScore(0);
    setStreak(0);
    setBestStreak(0);
    setIsFinished(false);
  }, []);

  const missedQuestions = useMemo(
    () =>
      questions.filter(
        (q) => answersMap[q.id] !== undefined && answersMap[q.id] !== q.correctIndex
      ),
    [questions, answersMap]
  );

  const handleRetryMistakes = useCallback(() => {
    if (missedQuestions.length === 0) return;
    setActiveIds(missedQuestions.map((q) => q.id));
    setCurrentIndex(0);
    setSelectedOption(null);
    setShowResult(false);
    setAnswersMap({});
    setScore(0);
    setStreak(0);
    setBestStreak(0);
    setIsFinished(false);
  }, [missedQuestions]);

  const handleReviewDueFsrs = useCallback(() => {
    if (fsrsStats.dueCardIds.length === 0) return;
    setActiveIds(fsrsStats.dueCardIds);
    setCurrentIndex(0);
    setSelectedOption(null);
    setShowResult(false);
    setAnswersMap({});
    setScore(0);
    setStreak(0);
    setBestStreak(0);
    setIsFinished(false);
  }, [fsrsStats.dueCardIds]);

  // Raccourcis clavier sécurisés (ignorés si le focus est dans un champ texte / chat)
  useEffect(() => {
    if (questions.length === 0 || isFinished) return;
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

      if (!showResult) {
        const keyLower = e.key.toLowerCase();
        const numIdx = ['1', '2', '3', '4', '5', '6'].indexOf(keyLower);
        const letterIdx = ['a', 'b', 'c', 'd', 'e', 'f'].indexOf(keyLower);
        const chosen = numIdx !== -1 ? numIdx : letterIdx;
        if (chosen !== -1 && currentQ && chosen < currentQ.options.length) {
          e.preventDefault();
          handleSelect(chosen);
        }
      } else if (e.key === 'Enter' || e.key === 'ArrowRight') {
        e.preventDefault();
        handleNext();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [questions.length, isFinished, showResult, currentQ, handleSelect, handleNext]);

  // État en cours de génération ou vide
  if (allQuestions.length === 0) {
    const isError = Boolean(data?.error);
    const errorMsg = data?.errorMessage;
    const isGenerating = Boolean(
      data?.status === 'generating' ||
        data?.status === 'queued' ||
        data?.content?.status === 'generating' ||
        data?.content?.status === 'queued'
    );

    if (isGenerating) {
      return (
        <div id="module-questionnaire" className="w-full max-w-4xl mx-auto p-4 sm:p-6 md:p-8 space-y-6">
          <div
            id="questionnaire-generating-card"
            className="w-full bg-[#141824] border border-orange-500/30 rounded-2xl p-8 md:p-12 text-center space-y-5 shadow-lg animate-pulse"
          >
            <div className="w-16 h-16 mx-auto rounded-2xl border border-orange-500/30 bg-orange-500/10 flex items-center justify-center text-orange-400">
              <RotateCcw className="w-8 h-8 animate-spin" />
            </div>
            <div className="space-y-2">
              <h3 className="text-xl md:text-2xl font-bold text-white">
                {data?.status === 'queued' || data?.content?.status === 'queued'
                  ? 'En attente dans la file...'
                  : 'Conception du questionnaire en cours...'}
              </h3>
              <p className="text-slate-400 text-sm md:text-base max-w-lg mx-auto leading-relaxed">
                L'agent IA analyse votre document et génère les questions interactives avec leurs explications détaillées.
              </p>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div id="module-questionnaire" className="w-full max-w-4xl mx-auto p-4 sm:p-6 md:p-8 space-y-6">
        <div
          id="questionnaire-empty-card"
          className={`w-full rounded-2xl p-8 md:p-12 text-center space-y-5 border shadow-sm ${
            isDark
              ? 'bg-[#141824] border-slate-700/80 text-slate-100'
              : 'bg-white border-stone-200 text-stone-900'
          }`}
        >
          <div
            className={`w-16 h-16 mx-auto rounded-2xl border flex items-center justify-center ${
              isError
                ? isDark
                  ? 'bg-rose-500/15 border-rose-500/40 text-rose-400'
                  : 'bg-rose-50 border-rose-200 text-rose-600'
                : isDark
                ? 'bg-slate-800 border-slate-700 text-orange-400'
                : 'bg-stone-100 border-stone-200 text-stone-600'
            }`}
          >
            {isError ? <XCircle className="w-8 h-8" /> : <HelpCircle className="w-8 h-8" />}
          </div>
          <div className="space-y-2">
            <h3 className="text-xl md:text-2xl font-bold">
              {isError ? "La génération n'a pas pu aboutir" : 'Questionnaire QCM interactif'}
            </h3>
            <p
              className={`text-sm md:text-base max-w-lg mx-auto leading-relaxed ${
                isDark ? 'text-slate-400' : 'text-stone-500'
              }`}
            >
              {isError
                ? errorMsg || "Une erreur est survenue lors de la communication avec l'assistant IA."
                : 'Espace prêt à recevoir vos questions interactives. Cliquez ci-dessous pour lancer la conception automatique.'}
            </p>
          </div>
          <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                window.dispatchEvent(
                  new CustomEvent('trigger-creation-generate', { detail: { type: 'questionnaire' } })
                );
              }}
              className="px-5 py-2.5 bg-orange-500 hover:bg-orange-600 active:scale-95 text-white font-semibold rounded-xl text-sm transition-all shadow-sm cursor-pointer flex items-center gap-2"
            >
              <RotateCcw className="w-4 h-4" />
              {isError ? 'Relancer la génération' : 'Générer le questionnaire maintenant'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const answeredSoFar = Object.keys(answersMap).length;
  const accuracy = answeredSoFar > 0 ? Math.round((score / answeredSoFar) * 100) : 0;
  const finalPercent = Math.round((score / questions.length) * 100);
  const noteSur20 = ((score / questions.length) * 20).toFixed(1).replace(/\.0$/, '');
  const mention = getGradeMention(finalPercent);

  return (
    <div
      id="module-questionnaire"
      data-theme={theme}
      className="w-full max-w-4xl mx-auto p-4 sm:p-6 md:p-8 space-y-5"
    >
      <CoverageProgressBar coverage={extractCoverageFromData(data)} toolType="questionnaire" isDark={isDark} />
      {/* Barre supérieure compacte */}
      <div id="questionnaire-header" className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div
            id="questionnaire-progress-badge"
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs font-semibold ${
              isDark
                ? 'bg-[#141824] border-slate-700 text-slate-200'
                : 'bg-stone-100 border-stone-300 text-stone-700'
            }`}
          >
            <HelpCircle className="w-3.5 h-3.5 text-orange-400" />
            <span>
              Question {Math.min(currentIndex + 1, questions.length)} / {questions.length}
            </span>
          </div>

          {activeIds && (
            <div
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-semibold ${
                isDark
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                  : 'bg-amber-50 border-amber-300 text-amber-800'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>Révision des erreurs</span>
            </div>
          )}

          {streak >= 2 && !isFinished && (
            <motion.div
              initial={{ scale: 0.85, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full border text-xs font-bold ${
                isDark
                  ? 'bg-orange-500/15 border-orange-500/40 text-orange-300'
                  : 'bg-orange-50 border-orange-300 text-orange-700'
              }`}
            >
              <Flame className="w-3.5 h-3.5 text-orange-500" />
              <span>Série ×{streak}</span>
            </motion.div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div
            id="questionnaire-score-badge"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-semibold ${
              isDark
                ? 'bg-[#141824] border-slate-700 text-slate-200'
                : 'bg-stone-100 border-stone-300 text-stone-800'
            }`}
          >
            <span>Score :</span>
            <span className={isDark ? 'font-bold text-white' : 'font-bold text-stone-900'}>
              {score} / {answeredSoFar}
            </span>
            {answeredSoFar > 0 && (
              <span className={isDark ? 'text-emerald-400 font-bold' : 'text-emerald-700 font-bold'}>
                ({accuracy}%)
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={isExportingPdf}
            title="Télécharger toutes les questions et corrections en PDF"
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
                ? 'bg-[#141824] border-slate-700 text-slate-300 hover:text-white hover:border-slate-500'
                : 'bg-white border-stone-300 text-stone-700 hover:bg-stone-50'
            }`}
          >
            {isDark ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-slate-600" />}
            <span className="hidden sm:inline">{isDark ? 'Clair' : 'Sombre'}</span>
          </button>
        </div>
      </div>

      {/* Barre de progression segmentée */}
      <div
        id="questionnaire-segmented-progress"
        className="flex items-center gap-1.5 w-full"
        aria-label="Progression du questionnaire"
      >
        {questions.map((q, idx) => {
          const ans = answersMap[q.id];
          const isAnswered = ans !== undefined;
          const isRight = isAnswered && ans === q.correctIndex;
          const isCurrent = !isFinished && idx === currentIndex;

          let segClass = isDark ? 'bg-slate-800' : 'bg-stone-200';
          if (isAnswered) {
            segClass = isRight ? 'bg-emerald-500' : 'bg-rose-500';
          } else if (isCurrent) {
            segClass = 'bg-orange-400';
          }

          return (
            <div
              key={q.id}
              className={`h-2 flex-1 rounded-full transition-all duration-300 ${segClass} ${
                isCurrent ? 'ring-2 ring-orange-400/35' : ''
              }`}
              title={`Question ${idx + 1}`}
            />
          );
        })}
      </div>

      {isFinished ? (
        <motion.div
          id="questionnaire-finished-panel"
          initial={{ opacity: 0, scale: 0.97 }}
          animate={{ opacity: 1, scale: 1 }}
          className="space-y-6"
        >
          {/* Carte de bilan principal */}
          <div
            className={`rounded-2xl p-6 sm:p-8 border text-center space-y-6 shadow-lg ${
              isDark
                ? 'bg-[#141824] border-slate-700/80 text-slate-100'
                : 'bg-white border-stone-200 text-stone-900'
            }`}
          >
            <div className="flex flex-col items-center space-y-3">
              <div
                id="questionnaire-award-icon"
                className={`w-16 h-16 rounded-2xl border flex items-center justify-center ${
                  isDark
                    ? 'bg-orange-500/15 border-orange-500/35 text-orange-400'
                    : 'bg-amber-50 border-amber-200 text-amber-600'
                }`}
              >
                <Award className="w-8 h-8" />
              </div>

              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border ${
                  isDark ? mention.colorDark : mention.colorLight
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                {mention.label}
              </span>

              <h3 id="questionnaire-final-score-title" className="text-2xl sm:text-3xl font-extrabold">
                {activeIds ? 'Révision des erreurs terminée !' : 'Questionnaire complété !'}
              </h3>
            </div>

            {/* Indicateurs chiffrés */}
            <div className="grid grid-cols-3 gap-3 max-w-lg mx-auto">
              <div
                className={`rounded-xl p-3.5 border ${
                  isDark ? 'bg-[#1B2131] border-slate-700/70' : 'bg-stone-50 border-stone-200'
                }`}
              >
                <div className="text-2xl sm:text-3xl font-black text-orange-400">{noteSur20}/20</div>
                <div className={`text-[11px] font-semibold mt-0.5 ${isDark ? 'text-slate-400' : 'text-stone-500'}`}>
                  Note estimée
                </div>
              </div>
              <div
                className={`rounded-xl p-3.5 border ${
                  isDark ? 'bg-[#1B2131] border-slate-700/70' : 'bg-stone-50 border-stone-200'
                }`}
              >
                <div className="text-2xl sm:text-3xl font-black text-emerald-400">
                  {score}/{questions.length}
                </div>
                <div className={`text-[11px] font-semibold mt-0.5 ${isDark ? 'text-slate-400' : 'text-stone-500'}`}>
                  Réussite ({finalPercent}%)
                </div>
              </div>
              <div
                className={`rounded-xl p-3.5 border ${
                  isDark ? 'bg-[#1B2131] border-slate-700/70' : 'bg-stone-50 border-stone-200'
                }`}
              >
                <div className="text-2xl sm:text-3xl font-black text-amber-400">×{bestStreak}</div>
                <div className={`text-[11px] font-semibold mt-0.5 ${isDark ? 'text-slate-400' : 'text-stone-500'}`}>
                  Meilleure série
                </div>
              </div>
            </div>

            <p id="questionnaire-final-score-desc" className={`text-sm max-w-md mx-auto ${isDark ? 'text-slate-400' : 'text-stone-600'}`}>
              {missedQuestions.length === 0
                ? 'Sans faute ! Toutes les notions de cette série sont parfaitement maîtrisées.'
                : `Vous avez ${missedQuestions.length} erreur${missedQuestions.length > 1 ? 's' : ''} à retravailler ci-dessous pour viser 100 %.`}
            </p>

            {/* Suivi de rétention mémoire espacée */}
            {fsrsStats.reviewedCount > 0 && (
              <div
                className={`max-w-lg mx-auto rounded-lg border px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs ${
                  isDark
                    ? 'bg-[#121726] border-sky-500/30 text-slate-200'
                    : 'bg-sky-50/70 border-sky-200 text-stone-700'
                }`}
              >
                <span className="inline-flex items-center gap-1.5 font-bold text-sky-400">
                  <Clock className="w-3.5 h-3.5" />
                  <span>Suivi mémoire espacé</span>
                </span>
                <div className="flex flex-wrap items-center gap-3 font-semibold">
                  <span>Rétention : <strong className="text-emerald-400">{fsrsStats.avgRetentionPercent}%</strong></span>
                  <span>À consolider : <strong className="text-amber-400">{fsrsStats.dueCount}</strong></span>
                </div>
              </div>
            )}

            {/* Boutons d'action */}
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              {missedQuestions.length > 0 && (
                <button
                  id="btn-questionnaire-retry-mistakes"
                  type="button"
                  onClick={handleRetryMistakes}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-sm font-bold shadow-md shadow-orange-500/20 transition-all active:scale-95 cursor-pointer"
                >
                  <AlertTriangle className="w-4 h-4" />
                  <span>Refaire uniquement mes erreurs ({missedQuestions.length})</span>
                </button>
              )}

              {fsrsStats.reviewedCount > 0 && fsrsStats.dueCount > 0 && missedQuestions.length === 0 && fsrsStats.dueCount < allQuestions.length && (
                <button
                  type="button"
                  onClick={handleReviewDueFsrs}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-sm font-bold shadow-md shadow-sky-600/20 transition-all active:scale-95 cursor-pointer"
                >
                  <Clock className="w-4 h-4" />
                  <span>Réviser les notions à consolider ({fsrsStats.dueCount})</span>
                </button>
              )}

              <button
                id="btn-questionnaire-restart"
                type="button"
                onClick={handleReset}
                className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold border transition-all active:scale-95 cursor-pointer ${
                  isDark
                    ? 'bg-[#1B2131] border-slate-600 text-slate-100 hover:bg-slate-700'
                    : 'bg-stone-900 border-stone-900 text-white hover:bg-stone-800'
                }`}
              >
                <RotateCcw className="w-4 h-4" />
                <span>Tout recommencer</span>
              </button>
            </div>
          </div>

          {/* Récapitulatif ciblé des erreurs */}
          {missedQuestions.length > 0 && (
            <div className="space-y-3">
              <h4
                className={`text-sm font-bold uppercase tracking-wider flex items-center gap-2 ${
                  isDark ? 'text-rose-300' : 'text-rose-700'
                }`}
              >
                <XCircle className="w-4 h-4" />
                <span>Points à revoir ({missedQuestions.length})</span>
              </h4>

              <div className="space-y-3">
                {missedQuestions.map((q) => {
                  const chosenIdx = answersMap[q.id];
                  return (
                    <div
                      key={q.id}
                      className={`rounded-2xl p-5 border space-y-3 ${
                        isDark
                          ? 'bg-[#141824] border-rose-500/30 text-slate-100'
                          : 'bg-white border-rose-200 text-stone-900'
                      }`}
                    >
                      <div className="font-semibold text-base leading-relaxed break-words">
                        <MathText text={q.question} />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-sm">
                        <div
                          className={`p-3 rounded-xl border ${
                            isDark
                              ? 'bg-rose-500/10 border-rose-500/35 text-rose-200'
                              : 'bg-rose-50 border-rose-200 text-rose-900'
                          }`}
                        >
                          <div className="text-[11px] font-bold uppercase opacity-80 mb-1">Votre choix</div>
                          <MathText text={q.options[chosenIdx] || '—'} inline={true} />
                        </div>
                        <div
                          className={`p-3 rounded-xl border ${
                            isDark
                              ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-200'
                              : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                          }`}
                        >
                          <div className="text-[11px] font-bold uppercase opacity-80 mb-1">Bonne réponse</div>
                          <MathText text={q.options[q.correctIndex] || '—'} inline={true} />
                        </div>
                      </div>
                      {q.explanation && (
                        <div
                          className={`p-3.5 rounded-xl text-xs sm:text-sm leading-relaxed border ${
                            isDark
                              ? 'bg-[#1B2131] border-slate-700/70 text-slate-300'
                              : 'bg-stone-50 border-stone-200 text-stone-700'
                          }`}
                        >
                          <MathText text={q.explanation} />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </motion.div>
      ) : (
        <div id="questionnaire-body" className="space-y-5">
          <motion.div
            key={currentQ.id}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2 }}
            id="question-card"
            className={`w-full h-auto min-h-fit rounded-2xl p-5 sm:p-7 md:p-8 space-y-6 border shadow-lg flex flex-col justify-start ${
              isDark
                ? 'bg-[#141824] border-slate-700/80 text-slate-100'
                : 'bg-white border-stone-200 text-stone-900'
            }`}
          >
            {/* Énoncé */}
            <div className="space-y-2.5">
              <span
                className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-bold uppercase tracking-wider ${
                  isDark
                    ? 'bg-orange-500/15 text-orange-300 border border-orange-500/30'
                    : 'bg-orange-50 text-orange-700 border border-orange-200'
                }`}
              >
                Question {String(currentIndex + 1).padStart(2, '0')}
              </span>
              <div
                id="question-text"
                className="w-full h-auto text-left text-lg md:text-xl font-bold leading-relaxed break-words whitespace-normal"
              >
                <MathText text={currentQ.question} />
              </div>
            </div>

            {/* Propositions A / B / C / D */}
            <div id="question-options-list" className="space-y-3 w-full">
              {currentQ.options.map((option, idx) => {
                const isSelected = selectedOption === idx;
                const isCorrect = idx === currentQ.correctIndex;
                const letter = LETTERS[idx] || String(idx + 1);

                let optionStyle = isDark
                  ? 'border-slate-700/80 bg-[#1B2131] hover:bg-[#222A3E] hover:border-orange-400/70 text-slate-100'
                  : 'border-stone-200 bg-stone-50/70 hover:bg-stone-100 hover:border-orange-400 text-stone-800';

                let badgeStyle = isDark
                  ? 'bg-slate-800 border-slate-600 text-slate-300'
                  : 'bg-white border-stone-300 text-stone-700';

                if (showResult) {
                  if (isCorrect) {
                    optionStyle = isDark
                      ? 'border-emerald-500 bg-emerald-500/15 text-emerald-100 ring-1 ring-emerald-500/40'
                      : 'border-emerald-500 bg-emerald-50 text-emerald-950 ring-1 ring-emerald-500/30';
                    badgeStyle = 'bg-emerald-500 border-emerald-400 text-white';
                  } else if (isSelected) {
                    optionStyle = isDark
                      ? 'border-rose-500 bg-rose-500/15 text-rose-100 ring-1 ring-rose-500/40'
                      : 'border-rose-500 bg-rose-50 text-rose-950 ring-1 ring-rose-500/30';
                    badgeStyle = 'bg-rose-500 border-rose-400 text-white';
                  } else {
                    optionStyle = isDark
                      ? 'border-slate-800 bg-[#141824] opacity-45 text-slate-400'
                      : 'border-stone-200 bg-white opacity-55 text-stone-500';
                    badgeStyle = isDark
                      ? 'bg-slate-800/70 border-slate-700 text-slate-500'
                      : 'bg-stone-100 border-stone-200 text-stone-400';
                  }
                }

                return (
                  <button
                    key={idx}
                    type="button"
                    id={`btn-option-${currentIndex}-${idx}`}
                    onClick={() => handleSelect(idx)}
                    disabled={selectedOption !== null}
                    className={`w-full h-auto min-h-[58px] text-left p-4 sm:p-4.5 rounded-xl border text-sm md:text-base font-medium flex items-center gap-3.5 transition-all ${
                      selectedOption === null ? 'cursor-pointer active:scale-[0.995]' : 'cursor-default'
                    } ${optionStyle}`}
                  >
                    <span
                      className={`w-7 h-7 rounded-lg border text-xs font-extrabold flex items-center justify-center shrink-0 transition-colors ${badgeStyle}`}
                    >
                      {letter}
                    </span>
                    <span className="flex-1 min-w-0 text-left leading-relaxed break-words whitespace-normal">
                      <MathText text={option} inline={true} />
                    </span>
                    {showResult && isCorrect && (
                      <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                    )}
                    {showResult && isSelected && !isCorrect && (
                      <XCircle className="w-5 h-5 text-rose-400 shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Explication didactique */}
            <AnimatePresence>
              {showResult && (
                <motion.div
                  id="question-explanation-box"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  className={`w-full h-auto p-4 sm:p-5 rounded-xl border text-sm space-y-2 leading-relaxed break-words whitespace-normal ${
                    selectedOption === currentQ.correctIndex
                      ? isDark
                        ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-100'
                        : 'bg-emerald-50/80 border-emerald-200 text-emerald-950'
                      : isDark
                      ? 'bg-rose-500/10 border-rose-500/35 text-rose-100'
                      : 'bg-rose-50/80 border-rose-200 text-rose-950'
                  }`}
                >
                  <div className="flex items-center gap-2 font-bold">
                    {selectedOption === currentQ.correctIndex ? (
                      <>
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                        <span>Exact ! Explication didactique</span>
                      </>
                    ) : (
                      <>
                        <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
                        <span>
                          Bonne réponse : {LETTERS[currentQ.correctIndex] || currentQ.correctIndex + 1} — Explication
                        </span>
                      </>
                    )}
                  </div>
                  <div
                    className={`text-sm leading-relaxed break-words whitespace-normal ${
                      isDark ? 'text-slate-200' : 'text-stone-800'
                    }`}
                  >
                    <MathText text={currentQ.explanation} />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>

          {/* Barre d'actions inférieure */}
          <div id="questionnaire-footer-actions" className="flex items-center justify-between gap-3">
            <div
              className={`hidden sm:inline-flex items-center gap-1.5 text-xs ${
                isDark ? 'text-slate-500' : 'text-stone-400'
              }`}
            >
              <Keyboard className="w-3.5 h-3.5" />
              <span>
                {!showResult
                  ? 'Raccourcis : touches 1–4 ou A–D pour répondre'
                  : 'Appuyez sur Entrée ou → pour continuer'}
              </span>
            </div>

            {showResult && (
              <button
                id="btn-questionnaire-next"
                type="button"
                onClick={handleNext}
                className="ml-auto inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-sm font-bold shadow-md shadow-orange-500/20 transition-all active:scale-95 cursor-pointer"
              >
                <span>{currentIndex < questions.length - 1 ? 'Question suivante' : 'Voir le bilan'}</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* FEUILLE COMPLÈTE 1..N FIDÈLE À L'UI — MONTÉE UNIQUEMENT PENDANT L'EXPORT PDF */}
      {isExportingPdf && (
        <div
          id="questionnaire-printable-sheet"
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
            <div className="flex items-center justify-between gap-3">
              <span
                className={`text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full border ${
                  isDark
                    ? 'bg-orange-500/15 text-orange-300 border-orange-500/35'
                    : 'bg-orange-50 text-orange-700 border-orange-200'
                }`}
              >
                Questionnaire QCM • {allQuestions.length} questions
              </span>
              {answeredSoFar > 0 && (
                <span
                  className={`text-xs font-extrabold px-3 py-1 rounded-full border ${
                    isDark
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                      : 'bg-emerald-50 text-emerald-800 border-emerald-300'
                  }`}
                >
                  Score : {score} / {answeredSoFar} ({accuracy}%)
                </span>
              )}
            </div>
            <h1 className="text-xl font-black tracking-tight">
              <MathText text={data?.title || 'Questionnaire QCM'} inline />
            </h1>
          </header>

          {allQuestions.map((q, qIdx) => {
            const userAns = answersMap[q.id];
            const isAnsweredQ = userAns !== undefined;
            const revealAnswer = isFinished || isAnsweredQ;
            return (
              <div
                key={q.id}
                data-pdf-block="true"
                className={`rounded-2xl p-5 border space-y-3.5 ${
                  isDark
                    ? 'bg-[#141824] border-slate-700/80 text-slate-100'
                    : 'bg-white border-stone-200 text-stone-900'
                }`}
              >
                <div className="space-y-1">
                  <span
                    className={`text-[11px] font-bold uppercase tracking-wider ${
                      isDark ? 'text-orange-300' : 'text-orange-600'
                    }`}
                  >
                    Question {qIdx + 1} / {allQuestions.length}
                  </span>
                  <div className="text-sm sm:text-base font-bold leading-snug">
                    <MathText text={q.question} />
                  </div>
                </div>

                <div className="space-y-2">
                  {q.options.map((opt, optIdx) => {
                    const isChosen = userAns === optIdx;
                    const isCorrectOpt = optIdx === q.correctIndex;
                    let cls = isDark
                      ? 'bg-[#0F1420] border-slate-700/70 text-slate-200'
                      : 'bg-stone-50 border-stone-200 text-stone-800';
                    if (revealAnswer) {
                      if (isCorrectOpt) {
                        cls = isDark
                          ? 'bg-emerald-500/15 border-emerald-500/60 text-emerald-100 font-semibold'
                          : 'bg-emerald-50 border-emerald-400 text-emerald-950 font-semibold';
                      } else if (isChosen) {
                        cls = isDark
                          ? 'bg-rose-500/15 border-rose-500/60 text-rose-200 line-through'
                          : 'bg-rose-50 border-rose-300 text-rose-950 line-through';
                      }
                    }
                    return (
                      <div key={optIdx} className={`p-3 rounded-xl border text-xs sm:text-sm flex items-start gap-2.5 ${cls}`}>
                        <span className="font-mono font-bold shrink-0">
                          {LETTERS[optIdx] || optIdx + 1}.
                        </span>
                        <div className="flex-1 min-w-0">
                          <MathText text={opt} inline />
                        </div>
                      </div>
                    );
                  })}
                </div>

                {q.explanation && (
                  <div
                    className={`p-3.5 rounded-xl border text-xs leading-relaxed ${
                      isDark
                        ? 'bg-[#1B2131] border-slate-700/80 text-slate-200'
                        : 'bg-stone-100 border-stone-200 text-stone-800'
                    }`}
                  >
                    <strong className={`block text-[10px] uppercase tracking-wider mb-1 ${isDark ? 'text-emerald-300' : 'text-emerald-800'}`}>
                      Réponse {LETTERS[q.correctIndex] || q.correctIndex + 1} • Explication
                    </strong>
                    <MathText text={q.explanation} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
