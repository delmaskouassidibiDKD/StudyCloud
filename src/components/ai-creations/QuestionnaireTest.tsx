import { useState, useEffect, useMemo, useCallback } from 'react';
import { motion } from 'motion/react';
import {
  HelpCircle,
  CheckCircle2,
  XCircle,
  RotateCcw,
  Award,
  ChevronRight,
  ChevronLeft,
  Check,
  Download,
  Loader2,
  Clock,
  Flag,
  Sun,
  Moon,
  AlertTriangle,
  Pause,
  Play,
  Sparkles,
  Keyboard
} from 'lucide-react';
import { exportHtmlElementToPdf, exportQuestionnaireTestPdf } from '../../utils/exportStudyPdf';
import { QuestionQCM } from './types';
import { MathText } from '../MathText';
import { CoverageProgressBar, extractCoverageFromData } from './CoverageProgressBar';
import {
  shuffleOptionsWithCorrectIndex,
  cleanExplanationOfStaticLetterPrefixes
} from '../../services/aiCreationGenerator';

const THEME_STORAGE_KEY = 'studycloud-creation-theme';
const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

function formatDuration(totalSec: number): string {
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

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
        id: q.id || `qt_${idx + 1}`,
        question: rawQuestion,
        options: shuffledOptions,
        correctIndex: newCorrectIndex,
        explanation: sanitizedExpl || explText
      };
    })
    .filter((item): item is QuestionQCM => Boolean(item));
}

function getExamMention(percent: number): { label: string; badgeDark: string; badgeLight: string } {
  if (percent >= 85) {
    return {
      label: 'Mention Très Bien',
      badgeDark: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
      badgeLight: 'bg-emerald-50 text-emerald-800 border-emerald-200'
    };
  }
  if (percent >= 70) {
    return {
      label: 'Mention Bien',
      badgeDark: 'bg-sky-500/15 text-sky-300 border-sky-500/40',
      badgeLight: 'bg-sky-50 text-sky-800 border-sky-200'
    };
  }
  if (percent >= 50) {
    return {
      label: 'Admis • Passable',
      badgeDark: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
      badgeLight: 'bg-amber-50 text-amber-800 border-amber-200'
    };
  }
  return {
    label: 'À retravailler',
    badgeDark: 'bg-rose-500/15 text-rose-300 border-rose-500/40',
    badgeLight: 'bg-rose-50 text-rose-800 border-rose-200'
  };
}

export default function QuestionnaireTest({ data, title }: { data?: any; title?: string }) {
  const allQuestions = useMemo(() => normalizeQuestions(data), [data]);

  // Tous les hooks déclarés en haut du composant (respect strict des Rules of Hooks)
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'light' || saved === 'dark') return saved;
    }
    return 'dark';
  });

  const [activeIds, setActiveIds] = useState<string[] | null>(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [flaggedIds, setFlaggedIds] = useState<Set<string>>(new Set());
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [isTimerPaused, setIsTimerPaused] = useState(false);
  const [correctionFilter, setCorrectionFilter] = useState<'all' | 'wrong' | 'correct'>('all');
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [downloadedPdf, setDownloadedPdf] = useState(false);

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
    setAnswers({});
    setFlaggedIds(new Set());
    setIsSubmitted(false);
    setElapsedSeconds(0);
    setIsTimerPaused(false);
    setCorrectionFilter('all');
  }, [data]);

  const questions: QuestionQCM[] = useMemo(() => {
    if (!activeIds) return allQuestions;
    const set = new Set(activeIds);
    const filtered = allQuestions.filter((q) => set.has(q.id));
    return filtered.length > 0 ? filtered : allQuestions;
  }, [allQuestions, activeIds]);

  // Chronomètre d'épreuve (s'arrête automatiquement dès la soumission ou en pause)
  useEffect(() => {
    if (questions.length === 0 || isSubmitted || isTimerPaused) return;
    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [questions.length, isSubmitted, isTimerPaused]);

  const currentQ = questions[currentIndex] || questions[0];

  const handleSelectOption = useCallback(
    (optionIndex: number) => {
      if (isSubmitted || !currentQ) return;
      if (optionIndex < 0 || optionIndex >= currentQ.options.length) return;
      setAnswers((prev) => ({
        ...prev,
        [currentQ.id]: optionIndex
      }));
    },
    [isSubmitted, currentQ]
  );

  const toggleFlag = useCallback((qId: string) => {
    setFlaggedIds((prev) => {
      const next = new Set(prev);
      if (next.has(qId)) next.delete(qId);
      else next.add(qId);
      return next;
    });
  }, []);

  const handleNext = useCallback(() => {
    if (currentIndex < questions.length - 1) {
      setCurrentIndex((prev) => prev + 1);
    }
  }, [currentIndex, questions.length]);

  const handlePrevious = useCallback(() => {
    if (currentIndex > 0) {
      setCurrentIndex((prev) => prev - 1);
    }
  }, [currentIndex]);

  const handleJumpFirstUnanswered = useCallback(() => {
    const firstIdx = questions.findIndex((q) => answers[q.id] === undefined);
    if (firstIdx !== -1) setCurrentIndex(firstIdx);
  }, [questions, answers]);

  const handleSubmit = useCallback(() => {
    setIsSubmitted(true);
    setCorrectionFilter('all');
    setCurrentIndex(0);
  }, []);

  const handleReset = useCallback(() => {
    setActiveIds(null);
    setAnswers({});
    setFlaggedIds(new Set());
    setCurrentIndex(0);
    setIsSubmitted(false);
    setElapsedSeconds(0);
    setIsTimerPaused(false);
    setCorrectionFilter('all');
  }, []);

  const missedQuestions = useMemo(
    () => questions.filter((q) => answers[q.id] !== q.correctIndex),
    [questions, answers]
  );

  const handleRetryMistakes = useCallback(() => {
    if (missedQuestions.length === 0) return;
    setActiveIds(missedQuestions.map((q) => q.id));
    setAnswers({});
    setFlaggedIds(new Set());
    setCurrentIndex(0);
    setIsSubmitted(false);
    setElapsedSeconds(0);
    setIsTimerPaused(false);
    setCorrectionFilter('all');
  }, [missedQuestions]);

  // Raccourcis clavier sécurisés (ignorés dans les champs de saisie)
  useEffect(() => {
    if (questions.length === 0 || isSubmitted) return;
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

      const keyLower = e.key.toLowerCase();
      const numIdx = ['1', '2', '3', '4', '5', '6'].indexOf(keyLower);
      const letterIdx = ['a', 'b', 'c', 'd', 'e', 'f'].indexOf(keyLower);
      const chosen = numIdx !== -1 ? numIdx : letterIdx;

      if (chosen !== -1 && currentQ && chosen < currentQ.options.length) {
        e.preventDefault();
        handleSelectOption(chosen);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleNext();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handlePrevious();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [questions.length, isSubmitted, currentQ, handleSelectOption, handleNext, handlePrevious]);

  const totalScore = useMemo(
    () => questions.reduce((acc, q) => acc + (answers[q.id] === q.correctIndex ? 1 : 0), 0),
    [questions, answers]
  );

  const handleDownloadPdf = useCallback(async () => {
    if (isExportingPdf || questions.length === 0) return;
    try {
      setIsExportingPdf(true);
      await new Promise((r) => setTimeout(r, 100));
      const sheetEl = document.getElementById('questionnaire-test-printable-sheet');
      if (sheetEl) {
        await exportHtmlElementToPdf(
          sheetEl,
          title || data?.title || 'Questionnaire_Test_QCM',
          { backgroundColor: isDark ? '#0B0F1A' : '#ffffff' }
        );
      } else {
        const indexedAnswers: Record<number, number> = {};
        questions.forEach((q, idx) => {
          if (answers[q.id] !== undefined) indexedAnswers[idx] = answers[q.id];
        });
        await exportQuestionnaireTestPdf({
          title: title || data?.title || 'Questionnaire Test QCM',
          questions,
          userAnswers: indexedAnswers,
          score: totalScore,
          isSubmitted
        });
      }
      setDownloadedPdf(true);
      setTimeout(() => setDownloadedPdf(false), 2500);
    } catch (err) {
      console.error('Erreur export PDF questionnaire:', err);
    } finally {
      setIsExportingPdf(false);
    }
  }, [isExportingPdf, questions, answers, title, data?.title, totalScore, isSubmitted, isDark]);

  // Affichage en cas d'erreur, génération ou vide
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
        <div id="module-questionnaire-test" className="w-full max-w-4xl mx-auto p-4 sm:p-6 md:p-8 space-y-6">
          <div className="w-full bg-[#141824] border border-orange-500/30 rounded-2xl p-8 md:p-12 text-center space-y-5 shadow-lg animate-pulse">
            <div className="w-16 h-16 mx-auto rounded-2xl border border-orange-500/30 bg-orange-500/10 flex items-center justify-center text-orange-400">
              <RotateCcw className="w-8 h-8 animate-spin" />
            </div>
            <div className="space-y-2">
              <h3 className="text-xl md:text-2xl font-bold text-white">
                Préparation de l'épreuve QCM notée...
              </h3>
              <p className="text-slate-400 text-sm md:text-base max-w-lg mx-auto leading-relaxed">
                L'agent IA compose votre sujet d'évaluation et prépare le barème détaillé.
              </p>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div id="module-questionnaire-test" className="w-full max-w-4xl mx-auto p-4 sm:p-6 md:p-8 space-y-6">
        <div
          id="questionnaire-test-empty-card"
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
              {isError
                ? "La génération de l'évaluation a rencontré un obstacle"
                : 'Questionnaire Test (Évaluation notée)'}
            </h3>
            <p
              className={`text-sm md:text-base max-w-lg mx-auto leading-relaxed ${
                isDark ? 'text-slate-400' : 'text-stone-500'
              }`}
            >
              {isError
                ? errorMsg || "Une erreur est survenue lors de la communication avec l'assistant IA."
                : "Espace d'évaluation prêt. Cliquez ci-dessous pour lancer la conception du test noté à partir de votre cours."}
            </p>
          </div>
          <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                window.dispatchEvent(
                  new CustomEvent('trigger-creation-generate', { detail: { type: 'questionnaire-test' } })
                );
              }}
              className="px-5 py-2.5 bg-orange-500 hover:bg-orange-600 active:scale-95 text-white font-semibold rounded-xl text-sm transition-all shadow-sm cursor-pointer flex items-center gap-2"
            >
              <RotateCcw className="w-4 h-4" />
              {isError ? 'Relancer le test' : 'Générer le test noté maintenant'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const answeredCount = questions.filter((q) => answers[q.id] !== undefined).length;
  const remainingCount = questions.length - answeredCount;
  const isAllAnswered = answeredCount === questions.length;
  const percentage = Math.round((totalScore / questions.length) * 100);
  const noteSur20 = ((totalScore / questions.length) * 20).toFixed(1).replace(/\.0$/, '');
  const mention = getExamMention(percentage);
  const wrongCount = questions.length - totalScore;

  const filteredCorrection = questions
    .map((q, idx) => ({ q, idx, isCorrect: answers[q.id] === q.correctIndex }))
    .filter((entry) => {
      if (correctionFilter === 'wrong') return !entry.isCorrect;
      if (correctionFilter === 'correct') return entry.isCorrect;
      return true;
    });

  return (
    <div
      id="module-questionnaire-test"
      data-theme={theme}
      data-filter={correctionFilter}
      className="w-full max-w-4xl mx-auto p-4 sm:p-6 md:p-8 space-y-5"
    >
      <CoverageProgressBar coverage={extractCoverageFromData(data)} toolType="questionnaire-test" isDark={isDark} />
      {/* En-tête supérieur avec chronomètre, export PDF et thème */}
      <div id="questionnaire-test-header" className="flex flex-wrap items-center justify-between gap-2.5">
        {!isSubmitted ? (
          <div className="flex flex-wrap items-center gap-2">
            <div
              id="questionnaire-test-progress-badge"
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-semibold ${
                isDark
                  ? 'bg-[#141824] border-slate-700 text-slate-200'
                  : 'bg-stone-100 border-stone-300 text-stone-700'
              }`}
            >
              <HelpCircle className="w-3.5 h-3.5 text-orange-400" />
              <span>
                Q{currentIndex + 1} / {questions.length}
              </span>
            </div>

            <div
              id="questionnaire-test-answered-badge"
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-semibold ${
                isAllAnswered
                  ? isDark
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    : 'bg-emerald-50 border-emerald-300 text-emerald-800'
                  : isDark
                  ? 'bg-[#141824] border-slate-700 text-slate-300'
                  : 'bg-stone-100 border-stone-300 text-stone-700'
              }`}
            >
              <span>
                {answeredCount} / {questions.length} répondue{answeredCount > 1 ? 's' : ''}
              </span>
            </div>

            {activeIds && (
              <div
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full border text-xs font-semibold ${
                  isDark
                    ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                    : 'bg-amber-50 border-amber-300 text-amber-800'
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>Rattrapage</span>
              </div>
            )}

            {/* Chronomètre interactif */}
            <button
              type="button"
              onClick={() => setIsTimerPaused((p) => !p)}
              title={isTimerPaused ? 'Reprendre le chronomètre' : 'Mettre en pause le chronomètre'}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-mono font-bold transition-colors cursor-pointer ${
                isTimerPaused
                  ? isDark
                    ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                    : 'bg-amber-50 border-amber-300 text-amber-800'
                  : isDark
                  ? 'bg-[#141824] border-slate-700 text-slate-200 hover:border-slate-500'
                  : 'bg-white border-stone-300 text-stone-800 hover:bg-stone-50'
              }`}
            >
              <Clock className="w-3.5 h-3.5 text-orange-400" />
              <span>{formatDuration(elapsedSeconds)}</span>
              {isTimerPaused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3 opacity-60" />}
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <div
              id="questionnaire-test-finished-badge"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-600 text-white text-xs font-bold"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Épreuve corrigée</span>
            </div>
            <div
              id="questionnaire-test-score-badge"
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-semibold ${
                isDark
                  ? 'bg-[#141824] border-slate-700 text-slate-200'
                  : 'bg-stone-100 border-stone-300 text-stone-800'
              }`}
            >
              <span className="font-extrabold text-orange-400">{noteSur20}/20</span>
              <span className="opacity-75">
                ({totalScore}/{questions.length} • {percentage}%)
              </span>
            </div>
            <div
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full border text-xs font-mono font-semibold ${
                isDark
                  ? 'bg-[#141824] border-slate-700 text-slate-400'
                  : 'bg-stone-100 border-stone-300 text-stone-600'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>{formatDuration(elapsedSeconds)}</span>
            </div>
          </div>
        )}

        <div className="flex items-center gap-2">
          <button
            id="btn-download-qcm-pdf"
            type="button"
            onClick={handleDownloadPdf}
            disabled={isExportingPdf}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold transition-all shadow-xs cursor-pointer"
            title="Télécharger la copie / sujet en PDF A4 propre"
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

      {!isSubmitted ? (
        <div id="questionnaire-test-body" className="space-y-5">
          {/* Grille compacte de navigation 1..N avec marqueurs */}
          <div
            className={`rounded-2xl p-3.5 sm:p-4 border space-y-3 ${
              isDark
                ? 'bg-[#141824] border-slate-700/80'
                : 'bg-white border-stone-200'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold">
              <span className={isDark ? 'text-slate-400' : 'text-stone-500'}>
                Navigation rapide ({answeredCount}/{questions.length} répondues
                {flaggedIds.size > 0 ? ` • ${flaggedIds.size} marquée${flaggedIds.size > 1 ? 's' : ''}` : ''})
              </span>
              {remainingCount > 0 && (
                <button
                  type="button"
                  onClick={handleJumpFirstUnanswered}
                  className="text-orange-400 hover:text-orange-300 underline underline-offset-2 cursor-pointer"
                >
                  Aller à une question sans réponse ({remainingCount})
                </button>
              )}
            </div>

            <div id="questionnaire-test-stepper" className="flex flex-wrap items-center gap-1.5">
              {questions.map((q, idx) => {
                const isAnswered = answers[q.id] !== undefined;
                const isCurrent = idx === currentIndex;
                const isFlagged = flaggedIds.has(q.id);

                let pillClass = isDark
                  ? 'border-slate-700 bg-[#1B2131] text-slate-400 hover:border-slate-500 hover:text-slate-200'
                  : 'border-stone-200 bg-stone-50 text-stone-600 hover:bg-stone-100';

                if (isCurrent) {
                  pillClass = 'border-orange-400 bg-orange-500 text-white shadow-sm shadow-orange-500/30';
                } else if (isAnswered) {
                  pillClass = isDark
                    ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                    : 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100';
                }

                return (
                  <button
                    key={q.id}
                    type="button"
                    id={`btn-stepper-q-${idx + 1}`}
                    onClick={() => setCurrentIndex(idx)}
                    title={`Question ${idx + 1}${isAnswered ? ' (répondue)' : ''}${isFlagged ? ' • À vérifier' : ''}`}
                    className={`relative w-9 h-9 rounded-lg text-xs font-bold border flex items-center justify-center transition-all cursor-pointer ${pillClass}`}
                  >
                    {idx + 1}
                    {isFlagged && (
                      <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-amber-400 ring-2 ring-[#141824]" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Carte de la question active */}
          <motion.div
            key={currentQ.id}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18 }}
            id="questionnaire-test-card"
            className={`w-full h-auto min-h-fit rounded-2xl p-5 sm:p-7 md:p-8 space-y-6 border shadow-lg flex flex-col justify-start ${
              isDark
                ? 'bg-[#141824] border-slate-700/80 text-slate-100'
                : 'bg-white border-stone-200 text-stone-900'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-2 flex-1 min-w-0">
                <span
                  className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-bold uppercase tracking-wider ${
                    isDark
                      ? 'bg-orange-500/15 text-orange-300 border border-orange-500/30'
                      : 'bg-orange-50 text-orange-700 border border-orange-200'
                  }`}
                >
                  Question {String(currentIndex + 1).padStart(2, '0')} / {questions.length}
                </span>
                <div
                  id="questionnaire-test-question-text"
                  className="w-full h-auto text-left text-lg md:text-xl font-bold leading-relaxed break-words whitespace-normal"
                >
                  <MathText text={currentQ.question} />
                </div>
              </div>

              <button
                type="button"
                onClick={() => toggleFlag(currentQ.id)}
                title="Marquer cette question pour la relire avant de rendre la copie"
                className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                  flaggedIds.has(currentQ.id)
                    ? isDark
                      ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                      : 'bg-amber-50 border-amber-400 text-amber-800'
                    : isDark
                    ? 'bg-[#1B2131] border-slate-700 text-slate-400 hover:text-amber-300 hover:border-amber-500/40'
                    : 'bg-stone-50 border-stone-200 text-stone-500 hover:text-amber-700'
                }`}
              >
                <Flag className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">
                  {flaggedIds.has(currentQ.id) ? 'À vérifier' : 'Marquer'}
                </span>
              </button>
            </div>

            <div id="questionnaire-test-options-list" className="space-y-3 w-full">
              {currentQ.options.map((option, idx) => {
                const isSelected = answers[currentQ.id] === idx;
                const letter = LETTERS[idx] || String(idx + 1);

                return (
                  <button
                    key={idx}
                    type="button"
                    id={`btn-test-option-${currentIndex}-${idx}`}
                    onClick={() => handleSelectOption(idx)}
                    className={`w-full h-auto min-h-[58px] text-left p-4 sm:p-4.5 rounded-xl border text-sm md:text-base font-medium flex items-center gap-3.5 transition-all cursor-pointer active:scale-[0.995] ${
                      isSelected
                        ? isDark
                          ? 'border-orange-500 bg-orange-500/15 text-white ring-1 ring-orange-500/50 shadow-sm'
                          : 'border-orange-500 bg-orange-50 text-stone-950 ring-1 ring-orange-500 shadow-xs'
                        : isDark
                        ? 'border-slate-700/80 bg-[#1B2131] hover:bg-[#222A3E] hover:border-slate-500 text-slate-100'
                        : 'border-stone-200 bg-stone-50/60 hover:bg-stone-100 text-stone-800'
                    }`}
                  >
                    <span
                      className={`w-7 h-7 rounded-lg border text-xs font-extrabold flex items-center justify-center shrink-0 transition-colors ${
                        isSelected
                          ? 'bg-orange-500 border-orange-400 text-white'
                          : isDark
                          ? 'bg-slate-800 border-slate-600 text-slate-300'
                          : 'bg-white border-stone-300 text-stone-700'
                      }`}
                    >
                      {letter}
                    </span>
                    <span className="flex-1 min-w-0 text-left leading-relaxed break-words whitespace-normal">
                      <MathText text={option} inline={true} />
                    </span>
                    <div
                      className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                        isSelected
                          ? 'border-orange-500 bg-orange-500 text-white'
                          : isDark
                          ? 'border-slate-600 bg-slate-800'
                          : 'border-stone-300 bg-white'
                      }`}
                    >
                      {isSelected && <span className="w-2 h-2 rounded-full bg-white" />}
                    </div>
                  </button>
                );
              })}
            </div>
          </motion.div>

          {/* Barre de navigation et soumission */}
          <div id="questionnaire-test-navigation" className="flex flex-wrap items-center justify-between gap-3">
            <button
              id="btn-test-prev"
              type="button"
              onClick={handlePrevious}
              disabled={currentIndex === 0}
              className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border text-sm font-semibold transition-colors ${
                currentIndex === 0
                  ? isDark
                    ? 'border-slate-800 text-slate-600 cursor-not-allowed'
                    : 'border-stone-200 text-stone-300 cursor-not-allowed'
                  : isDark
                  ? 'border-slate-700 bg-[#141824] text-slate-200 hover:bg-slate-800 cursor-pointer'
                  : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-50 cursor-pointer'
              }`}
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Précédente</span>
            </button>

            <div
              className={`hidden md:inline-flex items-center gap-1.5 text-xs ${
                isDark ? 'text-slate-500' : 'text-stone-400'
              }`}
            >
              <Keyboard className="w-3.5 h-3.5" />
              <span>1–4 / A–D : choisir • ← → : naviguer</span>
            </div>

            <div className="flex items-center gap-2.5">
              {currentIndex < questions.length - 1 && (
                <button
                  id="btn-test-next"
                  type="button"
                  onClick={handleNext}
                  className={`inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-sm font-bold transition-all active:scale-95 cursor-pointer ${
                    isDark
                      ? 'bg-[#1B2131] border border-slate-600 text-white hover:bg-slate-700'
                      : 'bg-stone-900 text-white hover:bg-stone-800'
                  }`}
                >
                  <span>Suivante</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              )}

              {(currentIndex === questions.length - 1 || isAllAnswered) && (
                <button
                  id="btn-test-submit"
                  type="button"
                  onClick={handleSubmit}
                  disabled={!isAllAnswered}
                  className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold transition-all ${
                    isAllAnswered
                      ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-md shadow-emerald-600/25 active:scale-95 cursor-pointer'
                      : isDark
                      ? 'bg-slate-800 text-slate-500 border border-slate-700 cursor-not-allowed'
                      : 'bg-stone-200 text-stone-400 cursor-not-allowed'
                  }`}
                  title={
                    !isAllAnswered
                      ? `Il reste ${remainingCount} question(s) sans réponse`
                      : 'Valider votre copie et afficher la correction détaillée'
                  }
                >
                  <span>Corriger ma copie</span>
                  <Check className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* Vue Résultats & Correction détaillée */
        <motion.div
          id="questionnaire-test-results-panel"
          initial={{ opacity: 0, scale: 0.98 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.25 }}
          className="space-y-6"
        >
          {/* Tableau de bord des résultats */}
          <div
            id="test-summary-card"
            className={`rounded-2xl p-6 sm:p-8 border text-center space-y-6 shadow-lg ${
              isDark
                ? 'bg-[#141824] border-slate-700/80 text-slate-100'
                : 'bg-white border-stone-200 text-stone-900'
            }`}
          >
            <div className="flex flex-col items-center space-y-3">
              <div
                id="test-award-icon"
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
                  isDark ? mention.badgeDark : mention.badgeLight
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                {mention.label}
              </span>

              <h3 id="test-results-heading" className="text-2xl sm:text-3xl font-extrabold">
                Bilan du Questionnaire Test
              </h3>
            </div>

            <div className="grid grid-cols-3 gap-3 max-w-lg mx-auto">
              <div
                className={`rounded-xl p-3.5 border ${
                  isDark ? 'bg-[#1B2131] border-slate-700/70' : 'bg-stone-50 border-stone-200'
                }`}
              >
                <div className="text-2xl sm:text-3xl font-black text-orange-400">{noteSur20}/20</div>
                <div className={`text-[11px] font-semibold mt-0.5 ${isDark ? 'text-slate-400' : 'text-stone-500'}`}>
                  Note officielle
                </div>
              </div>
              <div
                className={`rounded-xl p-3.5 border ${
                  isDark ? 'bg-[#1B2131] border-slate-700/70' : 'bg-stone-50 border-stone-200'
                }`}
              >
                <div className="text-2xl sm:text-3xl font-black text-emerald-400">{percentage}%</div>
                <div className={`text-[11px] font-semibold mt-0.5 ${isDark ? 'text-slate-400' : 'text-stone-500'}`}>
                  {totalScore} / {questions.length} exactes
                </div>
              </div>
              <div
                className={`rounded-xl p-3.5 border ${
                  isDark ? 'bg-[#1B2131] border-slate-700/70' : 'bg-stone-50 border-stone-200'
                }`}
              >
                <div className="text-2xl sm:text-3xl font-black font-mono text-sky-400">
                  {formatDuration(elapsedSeconds)}
                </div>
                <div className={`text-[11px] font-semibold mt-0.5 ${isDark ? 'text-slate-400' : 'text-stone-500'}`}>
                  Durée d'épreuve
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              {wrongCount > 0 && (
                <button
                  id="btn-test-retry-mistakes"
                  type="button"
                  onClick={handleRetryMistakes}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-sm font-bold shadow-md shadow-orange-500/20 transition-all active:scale-95 cursor-pointer"
                >
                  <AlertTriangle className="w-4 h-4" />
                  <span>Refaire mes erreurs ({wrongCount})</span>
                </button>
              )}

              <button
                id="btn-test-download-pdf"
                type="button"
                onClick={handleDownloadPdf}
                disabled={isExportingPdf}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-all cursor-pointer disabled:opacity-50 shadow-xs"
              >
                {isExportingPdf ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Génération PDF...</span>
                  </>
                ) : (
                  <>
                    <Download className="w-4 h-4" />
                    <span>Télécharger la copie (PDF)</span>
                  </>
                )}
              </button>

              <button
                id="btn-test-restart"
                type="button"
                onClick={handleReset}
                className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border text-sm font-semibold transition-all cursor-pointer ${
                  isDark
                    ? 'bg-[#1B2131] border-slate-600 text-slate-100 hover:bg-slate-700'
                    : 'bg-stone-900 border-stone-900 text-white hover:bg-stone-800'
                }`}
              >
                <RotateCcw className="w-4 h-4" />
                <span>Recommencer</span>
              </button>
            </div>
          </div>

          {/* Filtres de correction */}
          <div id="test-correction-section" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h4
                id="test-correction-title"
                className={`text-base sm:text-lg font-bold ${isDark ? 'text-white' : 'text-stone-900'}`}
              >
                Correction détaillée
              </h4>

              <div
                className={`inline-flex items-center p-1 rounded-xl border gap-1 ${
                  isDark ? 'bg-[#141824] border-slate-700' : 'bg-stone-100 border-stone-200'
                }`}
              >
                {(
                  [
                    { id: 'all', label: `Toutes (${questions.length})` },
                    { id: 'wrong', label: `Erreurs (${wrongCount})` },
                    { id: 'correct', label: `Réussites (${totalScore})` }
                  ] as const
                ).map((tab) => {
                  const active = correctionFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setCorrectionFilter(tab.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                        active
                          ? 'bg-orange-500 text-white shadow-xs'
                          : isDark
                          ? 'text-slate-400 hover:text-slate-100'
                          : 'text-stone-600 hover:text-stone-900'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {filteredCorrection.length === 0 ? (
              <div
                className={`rounded-2xl p-8 text-center border text-sm ${
                  isDark
                    ? 'bg-[#141824] border-slate-700/80 text-slate-400'
                    : 'bg-white border-stone-200 text-stone-500'
                }`}
              >
                Aucune question dans cette catégorie.
              </div>
            ) : (
              <div id="test-correction-cards-list" className="space-y-4">
                {filteredCorrection.map(({ q, idx: qIndex, isCorrect }) => {
                  const userAnswer = answers[q.id];

                  return (
                    <div
                      key={q.id}
                      id={`correction-card-${qIndex + 1}`}
                      className={`w-full h-auto rounded-2xl p-5 sm:p-6 border space-y-4 shadow-sm ${
                        isDark
                          ? isCorrect
                            ? 'bg-[#141824] border-emerald-500/35 text-slate-100'
                            : 'bg-[#141824] border-rose-500/35 text-slate-100'
                          : isCorrect
                          ? 'bg-white border-emerald-200 text-stone-900'
                          : 'bg-white border-rose-200 text-stone-900'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1.5 flex-1 min-w-0">
                          <span
                            className={`text-xs font-bold uppercase tracking-wider ${
                              isDark ? 'text-slate-400' : 'text-stone-500'
                            }`}
                          >
                            Question {qIndex + 1}
                          </span>
                          <div className="font-bold text-base md:text-lg leading-relaxed break-words whitespace-normal">
                            <MathText text={q.question} />
                          </div>
                        </div>

                        <div
                          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold shrink-0 border ${
                            isCorrect
                              ? isDark
                                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                                : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : isDark
                              ? 'bg-rose-500/15 text-rose-300 border-rose-500/35'
                              : 'bg-rose-50 text-rose-800 border-rose-200'
                          }`}
                        >
                          {isCorrect ? (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>+1 pt</span>
                            </>
                          ) : (
                            <>
                              <XCircle className="w-3.5 h-3.5" />
                              <span>0 pt</span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="space-y-2.5 pt-1 w-full">
                        {q.options.map((option, optIdx) => {
                          const isUserChoice = userAnswer === optIdx;
                          const isCorrectAnswer = optIdx === q.correctIndex;
                          const letter = LETTERS[optIdx] || String(optIdx + 1);

                          let optClass = isDark
                            ? 'border-slate-800 bg-[#1B2131]/60 text-slate-400 opacity-65'
                            : 'border-stone-200 bg-stone-50/40 text-stone-700 opacity-60';

                          if (isCorrectAnswer) {
                            optClass = isDark
                              ? 'border-emerald-500 bg-emerald-500/15 text-emerald-100 font-medium opacity-100'
                              : 'border-emerald-500 bg-emerald-50 text-emerald-950 font-medium opacity-100';
                          } else if (isUserChoice && !isCorrect) {
                            optClass = isDark
                              ? 'border-rose-500 bg-rose-500/15 text-rose-100 font-medium opacity-100'
                              : 'border-rose-500 bg-rose-50 text-rose-950 font-medium opacity-100';
                          }

                          return (
                            <div
                              key={optIdx}
                              className={`p-3.5 rounded-xl border text-sm md:text-base flex items-center justify-between gap-3 w-full h-auto break-words whitespace-normal ${optClass}`}
                            >
                              <div className="flex items-center gap-3 flex-1 min-w-0">
                                <span
                                  className={`w-6 h-6 rounded-md text-xs font-extrabold flex items-center justify-center shrink-0 ${
                                    isCorrectAnswer
                                      ? 'bg-emerald-500 text-white'
                                      : isUserChoice && !isCorrect
                                      ? 'bg-rose-500 text-white'
                                      : isDark
                                      ? 'bg-slate-800 text-slate-400'
                                      : 'bg-stone-200 text-stone-600'
                                  }`}
                                >
                                  {letter}
                                </span>
                                <span className="flex-1 min-w-0 text-left leading-relaxed break-words whitespace-normal">
                                  <MathText text={option} inline={true} />
                                </span>
                              </div>

                              <div className="flex items-center gap-1.5 ml-2 shrink-0">
                                {isUserChoice && !isCorrect && (
                                  <span className="text-xs font-bold flex items-center gap-1 text-rose-400">
                                    <span className="hidden sm:inline">Votre choix</span>
                                    <XCircle className="w-4 h-4" />
                                  </span>
                                )}
                                {isCorrectAnswer && (
                                  <span className="text-xs font-bold flex items-center gap-1 text-emerald-400">
                                    <span className="hidden sm:inline">
                                      {isUserChoice ? 'Correct' : 'Attendu'}
                                    </span>
                                    <CheckCircle2 className="w-4 h-4" />
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {q.explanation && (
                        <div
                          className={`p-4 rounded-xl border text-sm space-y-1.5 w-full h-auto leading-relaxed break-words whitespace-normal ${
                            isDark
                              ? 'bg-[#1B2131] border-slate-700/70 text-slate-200'
                              : 'bg-stone-100 border-stone-200 text-stone-800'
                          }`}
                        >
                          <p
                            className={`font-bold text-xs uppercase tracking-wider ${
                              isDark ? 'text-orange-300' : 'text-stone-900'
                            }`}
                          >
                            Explication didactique
                          </p>
                          <div className="text-sm leading-relaxed break-words whitespace-normal">
                            <MathText text={q.explanation} />
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </motion.div>
      )}

      {/* FEUILLE COMPLÈTE 1..N FIDÈLE À L'UI — MONTÉE UNIQUEMENT PENDANT L'EXPORT PDF */}
      {isExportingPdf && (
        <div
          id="questionnaire-test-printable-sheet"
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
                Questionnaire Test QCM • {questions.length} questions
              </span>
              {isSubmitted && (
                <span
                  className={`text-xs font-extrabold px-3 py-1 rounded-full border ${
                    isDark
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                      : 'bg-emerald-50 text-emerald-800 border-emerald-300'
                  }`}
                >
                  Score : {totalScore} / {questions.length} ({Math.round((totalScore / Math.max(1, questions.length)) * 100)}%)
                </span>
              )}
            </div>
            <h1 className="text-xl font-black tracking-tight">
              <MathText text={title || data?.title || 'Questionnaire Test QCM'} inline />
            </h1>
          </header>

          {questions.map((q, qIdx) => {
            const userChoice = answers[q.id];
            const isCorrectQ = userChoice === q.correctIndex;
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
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1 flex-1 min-w-0">
                    <span
                      className={`text-[11px] font-bold uppercase tracking-wider ${
                        isDark ? 'text-orange-300' : 'text-orange-600'
                      }`}
                    >
                      Question {qIdx + 1} / {questions.length}
                    </span>
                    <div className="text-sm sm:text-base font-bold leading-snug">
                      <MathText text={q.question} />
                    </div>
                  </div>
                  {isSubmitted && (
                    <span
                      className={`shrink-0 px-2.5 py-1 rounded-lg text-xs font-bold border ${
                        isCorrectQ
                          ? isDark
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                            : 'bg-emerald-50 text-emerald-800 border-emerald-300'
                          : isDark
                          ? 'bg-rose-500/15 text-rose-300 border-rose-500/40'
                          : 'bg-rose-50 text-rose-800 border-rose-300'
                      }`}
                    >
                      {isCorrectQ ? 'Correct (+1)' : 'Incorrect (0)'}
                    </span>
                  )}
                </div>

                <div className="space-y-2">
                  {q.options.map((opt, optIdx) => {
                    const isUserChoice = userChoice === optIdx;
                    const isCorrectAnswer = optIdx === q.correctIndex;
                    let cls = isDark
                      ? 'bg-[#0F1420] border-slate-700/70 text-slate-200'
                      : 'bg-stone-50 border-stone-200 text-stone-800';
                    if (isSubmitted) {
                      if (isCorrectAnswer) {
                        cls = isDark
                          ? 'bg-emerald-500/15 border-emerald-500/60 text-emerald-100 font-semibold'
                          : 'bg-emerald-50 border-emerald-400 text-emerald-950 font-semibold';
                      } else if (isUserChoice) {
                        cls = isDark
                          ? 'bg-rose-500/15 border-rose-500/60 text-rose-200 line-through'
                          : 'bg-rose-50 border-rose-300 text-rose-950 line-through';
                      }
                    } else if (isUserChoice) {
                      cls = isDark
                        ? 'bg-orange-500/15 border-orange-500/60 text-orange-100 font-semibold'
                        : 'bg-orange-50 border-orange-400 text-orange-950 font-semibold';
                    }
                    return (
                      <div key={optIdx} className={`p-3 rounded-xl border text-xs sm:text-sm flex items-start gap-2.5 ${cls}`}>
                        <span className="font-mono font-bold shrink-0">
                          {isUserChoice ? '[X]' : '[ ]'} {String.fromCharCode(65 + optIdx)}.
                        </span>
                        <div className="flex-1 min-w-0">
                          <MathText text={opt} inline />
                        </div>
                      </div>
                    );
                  })}
                </div>

                {isSubmitted && q.explanation && (
                  <div
                    className={`p-3.5 rounded-xl border text-xs leading-relaxed ${
                      isDark
                        ? 'bg-[#1B2131] border-slate-700/80 text-slate-200'
                        : 'bg-stone-100 border-stone-200 text-stone-800'
                    }`}
                  >
                    <strong className={`block text-[10px] uppercase tracking-wider mb-1 ${isDark ? 'text-orange-300' : 'text-stone-900'}`}>
                      Explication didactique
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
