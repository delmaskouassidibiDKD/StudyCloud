import { useState, useEffect, useMemo, useCallback } from 'react';
import { motion } from 'motion/react';
import {
  Check,
  X,
  RotateCcw,
  CheckCircle2,
  XCircle,
  Award,
  ListFilter,
  Clock,
  Pause,
  Play,
  Download,
  Loader2,
  Sun,
  Moon,
  AlertTriangle,
  Sparkles
} from 'lucide-react';
import { AffirmationVraiFaux } from './types';
import { MathText } from '../MathText';
import { CoverageProgressBar, extractCoverageFromData } from './CoverageProgressBar';
import { exportVraiOuFauxTestPdf } from '../../utils/exportStudyPdf';

const THEME_STORAGE_KEY = 'studycloud-creation-theme';

function formatDuration(totalSec: number): string {
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function normalizeAffirmations(input: any): AffirmationVraiFaux[] {
  if (!input) return [];
  const source = input?.content || input;
  const list = Array.isArray(source)
    ? source
    : Array.isArray(source?.affirmations)
    ? source.affirmations
    : Array.isArray(source?.questions)
    ? source.questions
    : Array.isArray(source?.items)
    ? source.items
    : Array.isArray(source?.statements)
    ? source.statements
    : Array.isArray(source?.propositions)
    ? source.propositions
    : Array.isArray(source?.data)
    ? source.data
    : [];
  if (!Array.isArray(list) || list.length === 0) return [];

  const cleaned = list
    .map((a: any, idx: number) => {
      let isTrueVal = true;
      if (typeof a.is_true === 'boolean') isTrueVal = a.is_true;
      else if (typeof a.isTrue === 'boolean') isTrueVal = a.isTrue;
      else if (typeof a.reponse === 'boolean') isTrueVal = a.reponse;
      else if (typeof a.correctAnswer === 'boolean') isTrueVal = a.correctAnswer;
      else if (typeof a.correct === 'boolean') isTrueVal = a.correct;
      else if (typeof a.is_correct === 'boolean') isTrueVal = a.is_correct;
      else if (typeof a.is_true === 'string')
        isTrueVal = a.is_true.toLowerCase() === 'true' || a.is_true.toLowerCase() === 'vrai';
      else if (typeof a.isTrue === 'string')
        isTrueVal = a.isTrue.toLowerCase() === 'true' || a.isTrue.toLowerCase() === 'vrai';
      else if (typeof a.reponse === 'string')
        isTrueVal = a.reponse.toLowerCase() === 'true' || a.reponse.toLowerCase() === 'vrai';
      else if (typeof a.correctAnswer === 'string')
        isTrueVal = a.correctAnswer.toLowerCase() === 'true' || a.correctAnswer.toLowerCase() === 'vrai';

      let explText = '';
      if (typeof a.explanation === 'string') {
        explText = a.explanation;
      } else if (typeof a.explication === 'string') {
        explText = a.explication;
      } else if (typeof a.justification === 'string') {
        explText = a.justification;
      } else if (a.explanation && typeof a.explanation === 'object') {
        const parts: string[] = [];
        if (a.explanation.theory) parts.push(a.explanation.theory);
        if (Array.isArray(a.explanation.examples) && a.explanation.examples.length > 0) {
          parts.push(
            a.explanation.examples
              .map((ex: string, i: number) =>
                `• ${String(ex).startsWith('Exemple') ? ex : `Exemple ${i + 1} : ${ex}`}`
              )
              .join('\n')
          );
        }
        explText = parts.join('\n\n') || JSON.stringify(a.explanation);
      } else {
        explText = a.explication || a.justification || a.details || a.detail || '';
      }

      let stmt = '';
      if (typeof a === 'string') {
        stmt = a.trim();
      } else if (a && typeof a === 'object') {
        stmt = String(
          a.statement ||
            a.affirmation ||
            a.proposition ||
            a.enonce ||
            a.phrase ||
            a.question ||
            a.claim ||
            a.texte ||
            a.text ||
            a.content ||
            a.item ||
            a.label ||
            a.title ||
            ''
        ).trim();
      }

      if (!stmt || /^Affirmation\s*(?:n°\s*\d+)?$/i.test(stmt)) {
        if (explText && explText.length > 10) {
          stmt = explText;
        }
      }

      return {
        id: a?.id || `vft_${idx + 1}`,
        statement: stmt,
        isTrue: isTrueVal,
        explanation: explText
      };
    })
    .filter(
      (item: any) =>
        item.statement &&
        item.statement.length > 0 &&
        !/^Affirmation\s*(?:n°\s*\d+)?$/i.test(item.statement)
    );

  return cleaned.slice(0, 12);
}

function getExamMention(percent: number): { label: string; darkClass: string; lightClass: string } {
  if (percent >= 85) {
    return {
      label: 'Mention Très Bien',
      darkClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
      lightClass: 'bg-emerald-50 text-emerald-800 border-emerald-200'
    };
  }
  if (percent >= 70) {
    return {
      label: 'Mention Bien',
      darkClass: 'bg-sky-500/15 text-sky-300 border-sky-500/40',
      lightClass: 'bg-sky-50 text-sky-800 border-sky-200'
    };
  }
  if (percent >= 50) {
    return {
      label: 'Admis • Passable',
      darkClass: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
      lightClass: 'bg-amber-50 text-amber-800 border-amber-200'
    };
  }
  return {
    label: 'À retravailler',
    darkClass: 'bg-rose-500/15 text-rose-300 border-rose-500/40',
    lightClass: 'bg-rose-50 text-rose-800 border-rose-200'
  };
}

export default function VraiOuFauxTest({ data, title }: { data?: any; title?: string }) {
  const allAffirmations = useMemo(() => normalizeAffirmations(data), [data]);

  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'light' || saved === 'dark') return saved;
    }
    return 'dark';
  });

  const [activeIds, setActiveIds] = useState<string[] | null>(null);
  const [answers, setAnswers] = useState<Record<string, boolean>>({});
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
    setAnswers({});
    setIsSubmitted(false);
    setElapsedSeconds(0);
    setIsTimerPaused(false);
    setCorrectionFilter('all');
  }, [data]);

  const affirmations: AffirmationVraiFaux[] = useMemo(() => {
    if (!activeIds) return allAffirmations;
    const set = new Set(activeIds);
    const filtered = allAffirmations.filter((a) => set.has(a.id));
    return filtered.length > 0 ? filtered : allAffirmations;
  }, [allAffirmations, activeIds]);

  useEffect(() => {
    if (affirmations.length === 0 || isSubmitted || isTimerPaused) return;
    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [affirmations.length, isSubmitted, isTimerPaused]);

  const handleSelect = useCallback(
    (id: string, choice: boolean) => {
      if (isSubmitted) return;
      setAnswers((prev) => ({
        ...prev,
        [id]: choice
      }));
    },
    [isSubmitted]
  );

  const answeredCount = useMemo(
    () => affirmations.filter((a) => answers[a.id] !== undefined).length,
    [affirmations, answers]
  );
  const isAllAnswered = affirmations.length > 0 && answeredCount === affirmations.length;

  const totalScore = useMemo(
    () => affirmations.reduce((acc, item) => acc + (answers[item.id] === item.isTrue ? 1 : 0), 0),
    [affirmations, answers]
  );

  const missedAffirmations = useMemo(
    () => affirmations.filter((item) => answers[item.id] !== item.isTrue),
    [affirmations, answers]
  );

  const handleSubmit = useCallback(() => {
    if (!isAllAnswered) return;
    setIsSubmitted(true);
    setCorrectionFilter('all');
    const root = document.getElementById('module-vrai-ou-faux-test');
    root?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [isAllAnswered]);

  const handleReset = useCallback(() => {
    setActiveIds(null);
    setAnswers({});
    setIsSubmitted(false);
    setElapsedSeconds(0);
    setIsTimerPaused(false);
    setCorrectionFilter('all');
    const root = document.getElementById('module-vrai-ou-faux-test');
    root?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  const handleRetryMistakes = useCallback(() => {
    if (missedAffirmations.length === 0) return;
    setActiveIds(missedAffirmations.map((a) => a.id));
    setAnswers({});
    setIsSubmitted(false);
    setElapsedSeconds(0);
    setIsTimerPaused(false);
    setCorrectionFilter('all');
    const root = document.getElementById('module-vrai-ou-faux-test');
    root?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [missedAffirmations]);

  const handleScrollToFirstUnanswered = useCallback(() => {
    const first = affirmations.find((a) => answers[a.id] === undefined);
    if (!first) return;
    const el = document.getElementById(`statement-card-${first.id}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [affirmations, answers]);

  const handleDownloadPdf = useCallback(async () => {
    if (isExportingPdf || affirmations.length === 0) return;
    const prevFilter = correctionFilter;
    try {
      setIsExportingPdf(true);
      if (prevFilter !== 'all') setCorrectionFilter('all');
      await new Promise((r) => setTimeout(r, 80));
      await exportVraiOuFauxTestPdf({
        title: title || data?.title || 'Vrai ou Faux Test',
        affirmations,
        userAnswers: answers,
        score: totalScore,
        isSubmitted
      });
      setDownloadedPdf(true);
      setTimeout(() => setDownloadedPdf(false), 2500);
    } catch (err) {
      console.error('Erreur export PDF Vrai ou Faux Test:', err);
    } finally {
      if (prevFilter !== 'all') setCorrectionFilter(prevFilter);
      setIsExportingPdf(false);
    }
  }, [isExportingPdf, affirmations, title, data?.title, answers, totalScore, isSubmitted, correctionFilter]);

  // États génération / vide
  if (allAffirmations.length === 0) {
    const isGenerating = Boolean(
      data?.status === 'generating' ||
        data?.status === 'queued' ||
        data?.content?.status === 'generating' ||
        data?.content?.status === 'queued'
    );

    if (isGenerating) {
      return (
        <div id="module-vrai-ou-faux-test" className="w-full max-w-4xl mx-auto p-4 sm:p-6 md:p-8 space-y-6">
          <div className="w-full bg-[#141824] border border-orange-500/30 rounded-2xl p-8 md:p-12 text-center space-y-5 shadow-lg animate-pulse">
            <div className="w-16 h-16 mx-auto rounded-2xl border border-orange-500/30 bg-orange-500/10 flex items-center justify-center text-orange-400">
              <RotateCcw className="w-8 h-8 animate-spin" />
            </div>
            <div className="space-y-2">
              <h3 className="text-xl md:text-2xl font-bold text-white">
                Préparation du Test Vrai ou Faux...
              </h3>
              <p className="text-slate-400 text-sm md:text-base max-w-lg mx-auto leading-relaxed">
                L'agent IA rédige les affirmations d'évaluation et leurs corrections officielles.
              </p>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div id="module-vrai-ou-faux-test" className="w-full max-w-4xl mx-auto p-4 sm:p-6 md:p-8 space-y-6">
        <div
          id="vrai-faux-test-empty-card"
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
            <ListFilter className="w-8 h-8" />
          </div>
          <div className="space-y-2">
            <h3 className="text-xl md:text-2xl font-bold">Vrai ou Faux Test (Évaluation notée)</h3>
            <p
              className={`text-sm md:text-base max-w-lg mx-auto leading-relaxed ${
                isDark ? 'text-slate-400' : 'text-stone-500'
              }`}
            >
              Aucune affirmation n'a encore été générée pour ce document. Lancez la génération ci-dessous.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              window.dispatchEvent(
                new CustomEvent('trigger-creation-generate', { detail: { type: 'vrai-ou-faux-test' } })
              );
            }}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-orange-500 hover:bg-orange-600 active:scale-95 text-white font-semibold rounded-xl text-sm transition-all shadow-sm cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Générer le test Vrai ou Faux</span>
          </button>
        </div>
      </div>
    );
  }

  const progressPct = Math.round((answeredCount / affirmations.length) * 100);
  const percentage = Math.round((totalScore / affirmations.length) * 100);
  const noteSur20 = ((totalScore / affirmations.length) * 20).toFixed(1).replace(/\.0$/, '');
  const wrongCount = affirmations.length - totalScore;
  const mention = getExamMention(percentage);

  const visibleItems = affirmations
    .map((item, idx) => ({ item, idx, isCorrect: answers[item.id] === item.isTrue }))
    .filter((entry) => {
      if (!isSubmitted) return true;
      if (correctionFilter === 'wrong') return !entry.isCorrect;
      if (correctionFilter === 'correct') return entry.isCorrect;
      return true;
    });

  return (
    <div
      id="module-vrai-ou-faux-test"
      data-theme={theme}
      data-filter={correctionFilter}
      className="w-full max-w-4xl mx-auto p-4 sm:p-6 md:p-8 space-y-5"
    >
      <CoverageProgressBar coverage={extractCoverageFromData(data)} toolType="vrai-ou-faux-test" isDark={isDark} />
      {/* En-tête collant (sticky) avec barre de progression, chrono, PDF et thème */}
      <div
        id="vrai-faux-test-header"
        className={`sticky top-2 z-20 rounded-2xl p-3.5 sm:p-4 border backdrop-blur-md shadow-md space-y-3 ${
          isDark
            ? 'bg-[#141824]/95 border-slate-700/90 text-slate-100'
            : 'bg-white/95 border-stone-200 text-stone-900'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {!isSubmitted ? (
            <div className="flex flex-wrap items-center gap-2">
              <div
                id="vrai-faux-test-progress"
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-bold ${
                  isAllAnswered
                    ? isDark
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      : 'bg-emerald-50 border-emerald-300 text-emerald-800'
                    : isDark
                    ? 'bg-[#1B2131] border-slate-700 text-slate-200'
                    : 'bg-stone-100 border-stone-300 text-stone-700'
                }`}
              >
                <ListFilter className="w-3.5 h-3.5 text-orange-400" />
                <span>
                  {answeredCount} / {affirmations.length} cochée{answeredCount > 1 ? 's' : ''}
                </span>
              </div>

              {activeIds && (
                <div
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-xs font-semibold ${
                    isDark
                      ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                      : 'bg-amber-50 border-amber-300 text-amber-800'
                  }`}
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>Rattrapage</span>
                </div>
              )}

              <button
                type="button"
                onClick={() => setIsTimerPaused((p) => !p)}
                title={isTimerPaused ? 'Reprendre le chronomètre' : 'Mettre en pause'}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-mono font-bold transition-colors cursor-pointer ${
                  isTimerPaused
                    ? isDark
                      ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                      : 'bg-amber-50 border-amber-300 text-amber-800'
                    : isDark
                    ? 'bg-[#1B2131] border-slate-700 text-slate-200 hover:border-slate-500'
                    : 'bg-stone-50 border-stone-300 text-stone-700'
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
                id="vrai-faux-test-finished-badge"
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-600 text-white text-xs font-bold"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Épreuve corrigée</span>
              </div>
              <div
                id="vrai-faux-test-score-badge"
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-semibold ${
                  isDark
                    ? 'bg-[#1B2131] border-slate-700 text-slate-200'
                    : 'bg-stone-100 border-stone-300 text-stone-800'
                }`}
              >
                <span className="font-extrabold text-orange-400">{noteSur20}/20</span>
                <span className="opacity-75">
                  ({totalScore}/{affirmations.length} • {percentage}%)
                </span>
              </div>
            </div>
          )}

          <div data-no-print="true" className="flex items-center gap-2">
            {!isSubmitted && !isAllAnswered && (
              <button
                type="button"
                onClick={handleScrollToFirstUnanswered}
                className="hidden sm:inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold text-orange-400 hover:text-orange-300 underline underline-offset-2 cursor-pointer"
              >
                Voir non cochées ({affirmations.length - answeredCount})
              </button>
            )}

            <button
              id="btn-download-vf-pdf"
              type="button"
              onClick={handleDownloadPdf}
              disabled={isExportingPdf}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold transition-all cursor-pointer"
              title="Télécharger l'évaluation en PDF A4"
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
                  ? 'bg-[#1B2131] border-slate-700 text-slate-300 hover:text-white'
                  : 'bg-white border-stone-300 text-stone-700 hover:bg-stone-50'
              }`}
            >
              {isDark ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-slate-600" />}
              <span className="hidden sm:inline">{isDark ? 'Clair' : 'Sombre'}</span>
            </button>
          </div>
        </div>

        {/* Barre d'avancement fine */}
        {!isSubmitted && (
          <div className={`w-full h-1.5 rounded-full overflow-hidden ${isDark ? 'bg-slate-800' : 'bg-stone-200'}`}>
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                isAllAnswered ? 'bg-emerald-500' : 'bg-orange-500'
              }`}
              style={{ width: `${progressPct}%` }}
            />
          </div>
        )}
      </div>

      {/* Carte de résultats après soumission */}
      {isSubmitted && (
        <motion.div
          id="vrai-faux-test-summary"
          initial={{ opacity: 0, scale: 0.98 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.25 }}
          className={`rounded-2xl p-6 sm:p-8 border text-center space-y-6 shadow-lg ${
            isDark
              ? 'bg-[#141824] border-slate-700/80 text-slate-100'
              : 'bg-white border-stone-200 text-stone-900'
          }`}
        >
          <div className="flex flex-col items-center space-y-3">
            <div
              id="vf-award-icon"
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
                isDark ? mention.darkClass : mention.lightClass
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              {mention.label}
            </span>

            <h3 id="vf-results-heading" className="text-2xl sm:text-3xl font-extrabold">
              Bilan du Test Vrai ou Faux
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
                {totalScore} / {affirmations.length} exactes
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
                Durée totale
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            {wrongCount > 0 && (
              <button
                id="btn-vf-test-retry-mistakes"
                type="button"
                onClick={handleRetryMistakes}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-sm font-bold shadow-md shadow-orange-500/20 transition-all active:scale-95 cursor-pointer"
              >
                <AlertTriangle className="w-4 h-4" />
                <span>Refaire mes erreurs ({wrongCount})</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={isExportingPdf}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-all cursor-pointer disabled:opacity-50"
            >
              {isExportingPdf ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
              <span>Télécharger en PDF</span>
            </button>

            <button
              id="btn-vf-test-restart"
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
        </motion.div>
      )}

      {/* Filtres de correction après soumission */}
      {isSubmitted && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h4 className={`text-base sm:text-lg font-bold ${isDark ? 'text-white' : 'text-stone-900'}`}>
            Correction détaillée
          </h4>
          <div
            className={`inline-flex items-center p-1 rounded-xl border gap-1 ${
              isDark ? 'bg-[#141824] border-slate-700' : 'bg-stone-100 border-stone-200'
            }`}
          >
            {(
              [
                { id: 'all', label: `Toutes (${affirmations.length})` },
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
      )}

      {/* Liste des affirmations */}
      <div id="vrai-faux-test-list" className="space-y-4">
        {visibleItems.length === 0 ? (
          <div
            className={`rounded-2xl p-8 text-center border text-sm ${
              isDark
                ? 'bg-[#141824] border-slate-700/80 text-slate-400'
                : 'bg-white border-stone-200 text-stone-500'
            }`}
          >
            Aucune affirmation dans cette catégorie.
          </div>
        ) : (
          visibleItems.map(({ item, idx: index, isCorrect }) => {
            const userChoice = answers[item.id];
            const hasAnswered = userChoice !== undefined;

            return (
              <div
                key={item.id}
                id={`statement-card-${item.id}`}
                className={`w-full h-auto min-h-fit border rounded-2xl p-5 sm:p-6 transition-all shadow-sm space-y-4 ${
                  isDark
                    ? isSubmitted
                      ? isCorrect
                        ? 'bg-[#141824] border-emerald-500/40 text-slate-100'
                        : 'bg-[#141824] border-rose-500/40 text-slate-100'
                      : hasAnswered
                      ? 'bg-[#141824] border-orange-500/50 text-slate-100'
                      : 'bg-[#141824] border-slate-700/80 text-slate-100 hover:border-slate-600'
                    : isSubmitted
                    ? isCorrect
                      ? 'bg-white border-emerald-200 text-stone-900'
                      : 'bg-white border-rose-200 text-stone-900'
                    : hasAnswered
                    ? 'bg-white border-orange-400 text-stone-900'
                    : 'bg-white border-stone-200 text-stone-900 hover:border-stone-300'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1.5 flex-1 min-w-0">
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold uppercase tracking-wider ${
                        isDark
                          ? 'bg-slate-800 text-slate-300'
                          : 'bg-stone-100 text-stone-600'
                      }`}
                    >
                      Affirmation {String(index + 1).padStart(2, '0')}
                    </span>
                    <div className="text-base sm:text-lg font-bold leading-relaxed break-words whitespace-normal">
                      <MathText text={item.statement} />
                    </div>
                  </div>

                  {isSubmitted && (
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
                  )}
                </div>

                {/* Boutons VRAI / FAUX */}
                <div id={`choices-container-${item.id}`} className="grid grid-cols-2 gap-3 pt-1 w-full">
                  <button
                    type="button"
                    id={`btn-choice-vrai-${item.id}`}
                    disabled={isSubmitted}
                    onClick={() => handleSelect(item.id, true)}
                    className={`p-3.5 sm:p-4 rounded-xl border-2 text-sm sm:text-base font-bold flex items-center justify-center gap-2 transition-all ${
                      userChoice === true
                        ? isSubmitted
                          ? item.isTrue
                            ? isDark
                              ? 'border-emerald-400 bg-emerald-500/20 text-emerald-100'
                              : 'border-emerald-500 bg-emerald-50 text-emerald-950'
                            : isDark
                            ? 'border-rose-400 bg-rose-500/20 text-rose-100'
                            : 'border-rose-500 bg-rose-50 text-rose-950'
                          : 'border-emerald-500 bg-emerald-600 text-white shadow-sm shadow-emerald-600/25'
                        : isSubmitted && item.isTrue
                        ? isDark
                          ? 'border-emerald-400/80 border-dashed bg-emerald-500/10 text-emerald-200'
                          : 'border-emerald-400 border-dashed bg-emerald-50/70 text-emerald-900'
                        : isDark
                        ? 'border-slate-700 bg-[#1B2131] hover:border-emerald-500/60 hover:bg-emerald-500/10 text-slate-200'
                        : 'border-stone-200 bg-stone-50/70 hover:bg-emerald-50 hover:border-emerald-400 text-stone-800'
                    } ${isSubmitted ? 'cursor-default' : 'cursor-pointer active:scale-[0.98]'}`}
                  >
                    <Check className="w-4 h-4 shrink-0" />
                    <span>VRAI</span>
                  </button>

                  <button
                    type="button"
                    id={`btn-choice-faux-${item.id}`}
                    disabled={isSubmitted}
                    onClick={() => handleSelect(item.id, false)}
                    className={`p-3.5 sm:p-4 rounded-xl border-2 text-sm sm:text-base font-bold flex items-center justify-center gap-2 transition-all ${
                      userChoice === false
                        ? isSubmitted
                          ? !item.isTrue
                            ? isDark
                              ? 'border-emerald-400 bg-emerald-500/20 text-emerald-100'
                              : 'border-emerald-500 bg-emerald-50 text-emerald-950'
                            : isDark
                            ? 'border-rose-400 bg-rose-500/20 text-rose-100'
                            : 'border-rose-500 bg-rose-50 text-rose-950'
                          : 'border-rose-500 bg-rose-600 text-white shadow-sm shadow-rose-600/25'
                        : isSubmitted && !item.isTrue
                        ? isDark
                          ? 'border-emerald-400/80 border-dashed bg-emerald-500/10 text-emerald-200'
                          : 'border-emerald-400 border-dashed bg-emerald-50/70 text-emerald-900'
                        : isDark
                        ? 'border-slate-700 bg-[#1B2131] hover:border-rose-500/60 hover:bg-rose-500/10 text-slate-200'
                        : 'border-stone-200 bg-stone-50/70 hover:bg-rose-50 hover:border-rose-400 text-stone-800'
                    } ${isSubmitted ? 'cursor-default' : 'cursor-pointer active:scale-[0.98]'}`}
                  >
                    <X className="w-4 h-4 shrink-0" />
                    <span>FAUX</span>
                  </button>
                </div>

                {/* Correction officielle après soumission */}
                {isSubmitted && (
                  <div
                    id={`explanation-${item.id}`}
                    className={`mt-2 p-4 rounded-xl border text-sm space-y-2 w-full h-auto leading-relaxed break-words whitespace-normal ${
                      isDark
                        ? 'bg-[#1B2131] border-slate-700/70 text-slate-200'
                        : 'bg-stone-100 border-stone-200 text-stone-800'
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`text-xs font-bold uppercase tracking-wider ${
                          isDark ? 'text-orange-300' : 'text-stone-700'
                        }`}
                      >
                        Correction officielle :
                      </span>
                      <span
                        className={`text-xs font-extrabold px-2 py-0.5 rounded ${
                          item.isTrue
                            ? isDark
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-emerald-100 text-emerald-900'
                            : isDark
                            ? 'bg-rose-500/20 text-rose-300'
                            : 'bg-rose-100 text-rose-900'
                        }`}
                      >
                        {item.isTrue ? 'VRAI' : 'FAUX'}
                      </span>
                      <span className={`text-xs ${isDark ? 'text-slate-400' : 'text-stone-500'}`}>
                        • Votre choix : <strong>{userChoice ? 'VRAI' : 'FAUX'}</strong>
                      </span>
                    </div>
                    {item.explanation && (
                      <div className="leading-relaxed text-sm pt-0.5 break-words whitespace-normal">
                        <MathText text={item.explanation} />
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Barre de validation finale */}
      {!isSubmitted && (
        <div
          id="vrai-faux-test-submit-bar"
          data-no-print="true"
          className={`flex flex-col sm:flex-row items-center justify-between gap-4 p-4 rounded-2xl border ${
            isDark
              ? 'bg-[#141824] border-slate-700/80 text-slate-300'
              : 'bg-white border-stone-200 text-stone-600'
          }`}
        >
          <p className="text-xs sm:text-sm font-medium">
            {isAllAnswered
              ? 'Toutes les affirmations ont été cochées. Vous pouvez valider votre copie.'
              : `Il reste ${affirmations.length - answeredCount} affirmation(s) à cocher avant de valider.`}
          </p>

          <button
            id="btn-submit-vrai-faux-test"
            type="button"
            onClick={handleSubmit}
            disabled={!isAllAnswered}
            className={`w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl text-sm font-bold transition-all ${
              isAllAnswered
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-md shadow-emerald-600/25 active:scale-95 cursor-pointer'
                : isDark
                ? 'bg-slate-800 text-slate-500 border border-slate-700 cursor-not-allowed'
                : 'bg-stone-200 text-stone-400 cursor-not-allowed'
            }`}
          >
            <span>Valider et voir la correction</span>
            <Check className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}
