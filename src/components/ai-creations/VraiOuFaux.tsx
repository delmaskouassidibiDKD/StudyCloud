import { useState, useEffect, useMemo, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Check,
  X,
  RotateCcw,
  HelpCircle,
  CheckCircle2,
  AlertCircle,
  Flame,
  Sun,
  Moon,
  Award,
  AlertTriangle,
  Sparkles,
  ChevronRight,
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
  rateFsrsCardInStore,
  saveFsrsDeckStore,
  type FsrsDeckStore
} from '../../utils/fsrsStudyEngine';
import { AffirmationVraiFaux } from './types';
import { MathText } from '../MathText';
import { CoverageProgressBar, extractCoverageFromData } from './CoverageProgressBar';

const THEME_STORAGE_KEY = 'studycloud-creation-theme';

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
        id: a?.id || `vf_${idx + 1}`,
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

function getReflexMention(percent: number): { label: string; darkClass: string; lightClass: string } {
  if (percent >= 90) {
    return {
      label: 'Réflexes parfaits',
      darkClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
      lightClass: 'bg-emerald-50 text-emerald-800 border-emerald-200'
    };
  }
  if (percent >= 75) {
    return {
      label: 'Très bon flair',
      darkClass: 'bg-sky-500/15 text-sky-300 border-sky-500/40',
      lightClass: 'bg-sky-50 text-sky-800 border-sky-200'
    };
  }
  if (percent >= 50) {
    return {
      label: 'En bonne voie',
      darkClass: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
      lightClass: 'bg-amber-50 text-amber-800 border-amber-200'
    };
  }
  return {
    label: 'Pièges à déjouer',
    darkClass: 'bg-rose-500/15 text-rose-300 border-rose-500/40',
    lightClass: 'bg-rose-50 text-rose-800 border-rose-200'
  };
}

export default function VraiOuFaux({ data }: { data?: any }) {
  const allAffirmations = useMemo(() => normalizeAffirmations(data), [data]);

  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'light' || saved === 'dark') return saved;
    }
    return 'dark';
  });

  const [activeIds, setActiveIds] = useState<string[] | null>(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [userChoice, setUserChoice] = useState<boolean | null>(null);
  const [answersMap, setAnswersMap] = useState<Record<string, boolean>>({});
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [completed, setCompleted] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [downloadedPdf, setDownloadedPdf] = useState(false);

  const fsrsDeckKey = useMemo(
    () =>
      allAffirmations.length > 0
        ? computeStableDeckKey(
            'vf',
            allAffirmations.map((a) => ({ id: a.id, text: a.statement }))
          )
        : '',
    [allAffirmations]
  );
  const [fsrsStore, setFsrsStore] = useState<FsrsDeckStore>({});

  const isDark = theme === 'dark';

  const handleDownloadPdf = useCallback(async () => {
    if (isExportingPdf || allAffirmations.length === 0) return;
    try {
      setIsExportingPdf(true);
      await new Promise((r) => setTimeout(r, 90));
      const el = document.getElementById('vrai-faux-printable-sheet');
      if (el) {
        await exportHtmlElementToPdf(el, data?.title || 'Vrai_ou_Faux', {
          backgroundColor: isDark ? '#0B0F1A' : '#ffffff',
        });
        setDownloadedPdf(true);
        setTimeout(() => setDownloadedPdf(false), 2500);
      }
    } catch (err) {
      console.error('Erreur export PDF Vrai ou Faux:', err);
    } finally {
      setIsExportingPdf(false);
    }
  }, [isExportingPdf, allAffirmations.length, data?.title, isDark]);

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
    setUserChoice(null);
    setAnswersMap({});
    setScore(0);
    setStreak(0);
    setBestStreak(0);
    setCompleted(false);
    setFsrsStore(fsrsDeckKey ? loadFsrsDeckStore(fsrsDeckKey) : {});
  }, [data, fsrsDeckKey]);

  const fsrsStats = useMemo(
    () => getFsrsDeckStats(fsrsStore, allAffirmations.map((a) => a.id)),
    [fsrsStore, allAffirmations]
  );

  const affirmations: AffirmationVraiFaux[] = useMemo(() => {
    if (!activeIds) return allAffirmations;
    const set = new Set(activeIds);
    const filtered = allAffirmations.filter((a) => set.has(a.id));
    return filtered.length > 0 ? filtered : allAffirmations;
  }, [allAffirmations, activeIds]);

  const current = affirmations[currentIndex] || affirmations[0];

  const handleAnswer = useCallback(
    (choice: boolean) => {
      if (!current || userChoice !== null || completed) return;
      setUserChoice(choice);
      setAnswersMap((prev) => ({ ...prev, [current.id]: choice }));
      const isCorrect = choice === current.isTrue;
      const { nextStore } = rateFsrsCardInStore(fsrsStore, current.id, isCorrect ? 3 : 1);
      setFsrsStore(nextStore);
      if (fsrsDeckKey) {
        saveFsrsDeckStore(fsrsDeckKey, nextStore);
      }
      if (isCorrect) {
        setScore((s) => s + 1);
        setStreak((s) => {
          const next = s + 1;
          setBestStreak((b) => Math.max(b, next));
          return next;
        });
      } else {
        setStreak(0);
      }
    },
    [current, userChoice, completed, fsrsStore, fsrsDeckKey]
  );

  const handleNext = useCallback(() => {
    if (affirmations.length === 0) return;
    if (currentIndex < affirmations.length - 1) {
      setCurrentIndex((i) => i + 1);
      setUserChoice(null);
    } else {
      setCompleted(true);
    }
  }, [currentIndex, affirmations.length]);

  const handleReset = useCallback(() => {
    setActiveIds(null);
    setCurrentIndex(0);
    setUserChoice(null);
    setAnswersMap({});
    setScore(0);
    setStreak(0);
    setBestStreak(0);
    setCompleted(false);
  }, []);

  const missedAffirmations = useMemo(
    () =>
      affirmations.filter(
        (a) => answersMap[a.id] !== undefined && answersMap[a.id] !== a.isTrue
      ),
    [affirmations, answersMap]
  );

  const handleRetryTraps = useCallback(() => {
    if (missedAffirmations.length === 0) return;
    setActiveIds(missedAffirmations.map((a) => a.id));
    setCurrentIndex(0);
    setUserChoice(null);
    setAnswersMap({});
    setScore(0);
    setStreak(0);
    setBestStreak(0);
    setCompleted(false);
  }, [missedAffirmations]);

  const handleReviewDueFsrs = useCallback(() => {
    if (fsrsStats.dueCardIds.length === 0) return;
    setActiveIds(fsrsStats.dueCardIds);
    setCurrentIndex(0);
    setUserChoice(null);
    setAnswersMap({});
    setScore(0);
    setStreak(0);
    setBestStreak(0);
    setCompleted(false);
  }, [fsrsStats.dueCardIds]);

  // Raccourcis clavier sécurisés (V / ← = Vrai, F / → = Faux, Entrée / Espace = Suivant)
  useEffect(() => {
    if (affirmations.length === 0 || completed) return;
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
      if (userChoice === null) {
        if (keyLower === 'v' || e.key === 'ArrowLeft') {
          e.preventDefault();
          handleAnswer(true);
        } else if (keyLower === 'f' || e.key === 'ArrowRight') {
          e.preventDefault();
          handleAnswer(false);
        }
      } else if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight') {
        e.preventDefault();
        handleNext();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [affirmations.length, completed, userChoice, handleAnswer, handleNext]);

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
        <div id="module-vrai-ou-faux" className="w-full max-w-4xl mx-auto p-4 sm:p-6 md:p-8 space-y-6">
          <div
            id="vrai-faux-generating-card"
            className="w-full bg-[#141824] border border-orange-500/30 rounded-2xl p-8 md:p-12 text-center space-y-5 shadow-lg animate-pulse"
          >
            <div className="w-16 h-16 mx-auto rounded-2xl border border-orange-500/30 bg-orange-500/10 flex items-center justify-center text-orange-400">
              <RotateCcw className="w-8 h-8 animate-spin" />
            </div>
            <div className="space-y-2">
              <h3 className="text-xl md:text-2xl font-bold text-white">
                {data?.status === 'queued' || data?.content?.status === 'queued'
                  ? 'En attente dans la file...'
                  : 'Conception des affirmations Vrai ou Faux...'}
              </h3>
              <p className="text-slate-400 text-sm md:text-base max-w-lg mx-auto leading-relaxed">
                L'agent IA analyse votre document et prépare les affirmations avec leurs justifications détaillées.
              </p>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div id="module-vrai-ou-faux" className="w-full max-w-4xl mx-auto p-4 sm:p-6 md:p-8 space-y-6">
        <div
          id="vrai-faux-empty-card"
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
            <HelpCircle className="w-8 h-8" />
          </div>
          <div className="space-y-2">
            <h3 className="text-xl md:text-2xl font-bold">Vrai ou Faux non disponible</h3>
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
                new CustomEvent('trigger-creation-generate', { detail: { type: 'vrai-ou-faux' } })
              );
            }}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-orange-500 hover:bg-orange-600 active:scale-95 text-white font-semibold rounded-xl text-sm transition-all shadow-sm cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Générer la série Vrai ou Faux</span>
          </button>
        </div>
      </div>
    );
  }

  const answeredSoFar = Object.keys(answersMap).length;
  const accuracy = answeredSoFar > 0 ? Math.round((score / answeredSoFar) * 100) : 0;
  const finalPercent = Math.round((score / affirmations.length) * 100);
  const noteSur20 = ((score / affirmations.length) * 20).toFixed(1).replace(/\.0$/, '');
  const mention = getReflexMention(finalPercent);

  return (
    <div
      id="module-vrai-ou-faux"
      data-theme={theme}
      className="w-full max-w-4xl mx-auto p-4 sm:p-6 md:p-8 space-y-5"
    >
      <CoverageProgressBar coverage={extractCoverageFromData(data)} toolType="vrai-ou-faux" isDark={isDark} />
      {/* En-tête */}
      <div id="vrai-faux-header" className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div
            id="vrai-faux-progress"
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs font-semibold ${
              isDark
                ? 'bg-[#141824] border-slate-700 text-slate-200'
                : 'bg-stone-100 border-stone-300 text-stone-700'
            }`}
          >
            <HelpCircle className="w-3.5 h-3.5 text-orange-400" />
            <span>
              Affirmation {Math.min(currentIndex + 1, affirmations.length)} / {affirmations.length}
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
              <span>Pièges ratés</span>
            </div>
          )}

          {streak >= 2 && !completed && (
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
            id="vrai-faux-score-badge"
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
            title="Télécharger toutes les affirmations et justifications en PDF"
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
      <div className="flex items-center gap-1.5 w-full" aria-label="Progression Vrai ou Faux">
        {affirmations.map((a, idx) => {
          const ans = answersMap[a.id];
          const isAnswered = ans !== undefined;
          const isRight = isAnswered && ans === a.isTrue;
          const isCurrent = !completed && idx === currentIndex;

          let segClass = isDark ? 'bg-slate-800' : 'bg-stone-200';
          if (isAnswered) {
            segClass = isRight ? 'bg-emerald-500' : 'bg-rose-500';
          } else if (isCurrent) {
            segClass = 'bg-orange-400';
          }

          return (
            <div
              key={a.id}
              className={`h-2 flex-1 rounded-full transition-all duration-300 ${segClass} ${
                isCurrent ? 'ring-2 ring-orange-400/35' : ''
              }`}
              title={`Affirmation ${idx + 1}`}
            />
          );
        })}
      </div>

      {completed ? (
        <motion.div
          id="vrai-faux-result-panel"
          initial={{ opacity: 0, scale: 0.97 }}
          animate={{ opacity: 1, scale: 1 }}
          className="space-y-6"
        >
          <div
            className={`rounded-2xl p-6 sm:p-8 border text-center space-y-6 shadow-lg ${
              isDark
                ? 'bg-[#141824] border-slate-700/80 text-slate-100'
                : 'bg-white border-stone-200 text-stone-900'
            }`}
          >
            <div className="flex flex-col items-center space-y-3">
              <div
                id="vrai-faux-result-icon"
                className={`w-16 h-16 rounded-2xl border flex items-center justify-center ${
                  isDark
                    ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-400'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-600'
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

              <h3 id="vrai-faux-result-heading" className="text-2xl sm:text-3xl font-extrabold">
                {activeIds ? 'Révision des pièges terminée !' : 'Session Vrai ou Faux terminée !'}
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
                  Note estimée
                </div>
              </div>
              <div
                className={`rounded-xl p-3.5 border ${
                  isDark ? 'bg-[#1B2131] border-slate-700/70' : 'bg-stone-50 border-stone-200'
                }`}
              >
                <div className="text-2xl sm:text-3xl font-black text-emerald-400">
                  {score}/{affirmations.length}
                </div>
                <div className={`text-[11px] font-semibold mt-0.5 ${isDark ? 'text-slate-400' : 'text-stone-500'}`}>
                  Précision ({finalPercent}%)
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

            <p id="vrai-faux-result-text" className={`text-sm max-w-md mx-auto ${isDark ? 'text-slate-400' : 'text-stone-600'}`}>
              {missedAffirmations.length === 0
                ? 'Bravo ! Aucun piège ne vous a échappé sur cette série.'
                : `${missedAffirmations.length} affirmation${missedAffirmations.length > 1 ? 's' : ''} mérite${missedAffirmations.length > 1 ? 'nt' : ''} un second passage ciblé.`}
            </p>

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

            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              {missedAffirmations.length > 0 && (
                <button
                  id="btn-vrai-faux-retry-traps"
                  type="button"
                  onClick={handleRetryTraps}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-sm font-bold shadow-md shadow-orange-500/20 transition-all active:scale-95 cursor-pointer"
                >
                  <AlertTriangle className="w-4 h-4" />
                  <span>Rejouer les pièges ratés ({missedAffirmations.length})</span>
                </button>
              )}

              {fsrsStats.reviewedCount > 0 && fsrsStats.dueCount > 0 && missedAffirmations.length === 0 && fsrsStats.dueCount < allAffirmations.length && (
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
                id="btn-vrai-faux-restart"
                type="button"
                onClick={handleReset}
                className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border text-sm font-semibold transition-all active:scale-95 cursor-pointer ${
                  isDark
                    ? 'bg-[#1B2131] border-slate-600 text-slate-100 hover:bg-slate-700'
                    : 'bg-stone-900 border-stone-900 text-white hover:bg-stone-800'
                }`}
              >
                <RotateCcw className="w-4 h-4" />
                <span>Recommencer toute la série</span>
              </button>
            </div>
          </div>

          {/* Récapitulatif des pièges ratés */}
          {missedAffirmations.length > 0 && (
            <div className="space-y-3">
              <h4
                className={`text-sm font-bold uppercase tracking-wider flex items-center gap-2 ${
                  isDark ? 'text-rose-300' : 'text-rose-700'
                }`}
              >
                <AlertCircle className="w-4 h-4" />
                <span>Pièges à retenir ({missedAffirmations.length})</span>
              </h4>

              <div className="space-y-3">
                {missedAffirmations.map((a) => (
                  <div
                    key={a.id}
                    className={`rounded-2xl p-5 border space-y-3 ${
                      isDark
                        ? 'bg-[#141824] border-rose-500/30 text-slate-100'
                        : 'bg-white border-rose-200 text-stone-900'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-extrabold ${
                          a.isTrue
                            ? isDark
                              ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35'
                              : 'bg-emerald-100 text-emerald-900'
                            : isDark
                            ? 'bg-rose-500/15 text-rose-300 border border-rose-500/35'
                            : 'bg-rose-100 text-rose-900'
                        }`}
                      >
                        Réponse attendue : {a.isTrue ? 'VRAI' : 'FAUX'}
                      </span>
                      <span className={`text-xs ${isDark ? 'text-slate-400' : 'text-stone-500'}`}>
                        Votre choix : <strong>{answersMap[a.id] ? 'VRAI' : 'FAUX'}</strong>
                      </span>
                    </div>
                    <div className="font-semibold text-base leading-relaxed break-words">
                      « <MathText text={a.statement} inline={true} /> »
                    </div>
                    {a.explanation && (
                      <div
                        className={`p-3.5 rounded-xl text-xs sm:text-sm leading-relaxed border ${
                          isDark
                            ? 'bg-[#1B2131] border-slate-700/70 text-slate-300'
                            : 'bg-stone-50 border-stone-200 text-stone-700'
                        }`}
                      >
                        <MathText text={a.explanation} />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </motion.div>
      ) : (
        <div id="vrai-faux-interactive-card" className="space-y-5">
          <motion.div
            key={current.id}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2 }}
            className={`w-full h-auto min-h-fit rounded-2xl p-5 sm:p-7 md:p-8 space-y-7 border shadow-lg flex flex-col justify-start ${
              isDark
                ? 'bg-[#141824] border-slate-700/80 text-slate-100'
                : 'bg-white border-stone-200 text-stone-900'
            }`}
          >
            <div className="flex items-center justify-center">
              <span
                className={`inline-flex items-center px-3 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider border ${
                  isDark
                    ? 'bg-orange-500/15 text-orange-300 border-orange-500/30'
                    : 'bg-orange-50 text-orange-700 border-orange-200'
                }`}
              >
                Affirmation {String(currentIndex + 1).padStart(2, '0')}
              </span>
            </div>

            <div
              id="affirmation-container"
              className="w-full h-auto py-3 px-2 flex items-center justify-center text-center"
            >
              <blockquote
                id="affirmation-text"
                className="text-lg sm:text-xl md:text-2xl font-bold w-full leading-relaxed break-words whitespace-normal"
              >
                « <MathText text={current.statement} inline={true} /> »
              </blockquote>
            </div>

            <div id="vrai-faux-buttons-grid" className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 w-full">
              <button
                id="btn-choice-vrai"
                type="button"
                onClick={() => handleAnswer(true)}
                disabled={userChoice !== null}
                className={`w-full py-4 sm:py-5 px-6 rounded-2xl border-2 text-base sm:text-lg font-extrabold flex items-center justify-center gap-3 transition-all ${
                  userChoice === null
                    ? isDark
                      ? 'border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 hover:border-emerald-400 text-emerald-200 cursor-pointer active:scale-[0.98]'
                      : 'border-emerald-300 bg-emerald-50/70 hover:bg-emerald-100 hover:border-emerald-500 text-emerald-900 cursor-pointer active:scale-[0.98]'
                    : current.isTrue
                    ? isDark
                      ? 'border-emerald-400 bg-emerald-500/25 text-emerald-100 ring-2 ring-emerald-500/35'
                      : 'border-emerald-500 bg-emerald-100 text-emerald-950 ring-2 ring-emerald-500/25'
                    : userChoice === true
                    ? isDark
                      ? 'border-rose-500 bg-rose-500/25 text-rose-100'
                      : 'border-rose-500 bg-rose-100 text-rose-950'
                    : isDark
                    ? 'border-slate-800 bg-[#1B2131] opacity-40 text-slate-500'
                    : 'border-stone-200 bg-stone-50 opacity-40 text-stone-400'
                }`}
              >
                <span className="w-8 h-8 rounded-xl bg-emerald-500/20 flex items-center justify-center">
                  <Check className="w-5 h-5 text-emerald-400" />
                </span>
                <span>VRAI</span>
              </button>

              <button
                id="btn-choice-faux"
                type="button"
                onClick={() => handleAnswer(false)}
                disabled={userChoice !== null}
                className={`w-full py-4 sm:py-5 px-6 rounded-2xl border-2 text-base sm:text-lg font-extrabold flex items-center justify-center gap-3 transition-all ${
                  userChoice === null
                    ? isDark
                      ? 'border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 hover:border-rose-400 text-rose-200 cursor-pointer active:scale-[0.98]'
                      : 'border-rose-300 bg-rose-50/70 hover:bg-rose-100 hover:border-rose-500 text-rose-900 cursor-pointer active:scale-[0.98]'
                    : !current.isTrue
                    ? isDark
                      ? 'border-emerald-400 bg-emerald-500/25 text-emerald-100 ring-2 ring-emerald-500/35'
                      : 'border-emerald-500 bg-emerald-100 text-emerald-950 ring-2 ring-emerald-500/25'
                    : userChoice === false
                    ? isDark
                      ? 'border-rose-500 bg-rose-500/25 text-rose-100'
                      : 'border-rose-500 bg-rose-100 text-rose-950'
                    : isDark
                    ? 'border-slate-800 bg-[#1B2131] opacity-40 text-slate-500'
                    : 'border-stone-200 bg-stone-50 opacity-40 text-stone-400'
                }`}
              >
                <span className="w-8 h-8 rounded-xl bg-rose-500/20 flex items-center justify-center">
                  <X className="w-5 h-5 text-rose-400" />
                </span>
                <span>FAUX</span>
              </button>
            </div>

            <AnimatePresence>
              {userChoice !== null && (
                <motion.div
                  id="vrai-faux-feedback"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  className={`p-4 sm:p-5 rounded-xl border flex items-start gap-3 w-full h-auto leading-relaxed break-words whitespace-normal ${
                    userChoice === current.isTrue
                      ? isDark
                        ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-100'
                        : 'bg-emerald-50/80 border-emerald-200 text-emerald-950'
                      : isDark
                      ? 'bg-rose-500/10 border-rose-500/35 text-rose-100'
                      : 'bg-rose-50/80 border-rose-200 text-rose-950'
                  }`}
                >
                  {userChoice === current.isTrue ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
                  )}
                  <div className="space-y-1.5 text-sm sm:text-base flex-1 min-w-0">
                    <p className="font-bold">
                      {userChoice === current.isTrue
                        ? `Exact ! L'affirmation est bien ${current.isTrue ? 'VRAIE' : 'FAUSSE'}.`
                        : `Piège ! L'affirmation était ${current.isTrue ? 'VRAIE' : 'FAUSSE'}.`}
                    </p>
                    {current.explanation && (
                      <div
                        className={`text-sm leading-relaxed break-words whitespace-normal ${
                          isDark ? 'text-slate-200' : 'text-stone-800'
                        }`}
                      >
                        <MathText text={current.explanation} />
                      </div>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>

          <div id="vrai-faux-controls" className="flex items-center justify-between gap-3">
            <div
              className={`hidden sm:inline-flex items-center gap-1.5 text-xs ${
                isDark ? 'text-slate-500' : 'text-stone-400'
              }`}
            >
              <Keyboard className="w-3.5 h-3.5" />
              <span>
                {userChoice === null
                  ? 'Raccourcis : V / ← (Vrai) • F / → (Faux)'
                  : 'Appuyez sur Entrée ou Espace pour continuer'}
              </span>
            </div>

            {userChoice !== null && (
              <button
                id="btn-vrai-faux-next"
                type="button"
                onClick={handleNext}
                className="ml-auto inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-sm font-bold shadow-md shadow-orange-500/20 transition-all active:scale-95 cursor-pointer"
              >
                <span>{currentIndex < affirmations.length - 1 ? 'Affirmation suivante' : 'Voir le bilan'}</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* FEUILLE COMPLÈTE 1..N FIDÈLE À L'UI — MONTÉE UNIQUEMENT PENDANT L'EXPORT PDF */}
      {isExportingPdf && (
        <div
          id="vrai-faux-printable-sheet"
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
                Vrai ou Faux • {allAffirmations.length} affirmations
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
              <MathText text={data?.title || 'Vrai ou Faux'} inline />
            </h1>
          </header>

          {allAffirmations.map((aff, idx) => (
            <div
              key={aff.id}
              data-pdf-block="true"
              className={`rounded-2xl p-5 border space-y-3 ${
                isDark
                  ? 'bg-[#141824] border-slate-700/80 text-slate-100'
                  : 'bg-white border-stone-200 text-stone-900'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1 flex-1 min-w-0">
                  <span className={`text-[11px] font-bold uppercase tracking-wider ${isDark ? 'text-orange-300' : 'text-orange-600'}`}>
                    Affirmation {idx + 1} / {allAffirmations.length}
                  </span>
                  <div className="text-sm sm:text-base font-bold leading-snug">
                    <MathText text={aff.statement} />
                  </div>
                </div>
                <span
                  className={`shrink-0 px-3 py-1 rounded-lg text-xs font-extrabold border ${
                    aff.isTrue
                      ? isDark
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                        : 'bg-emerald-50 text-emerald-800 border-emerald-300'
                      : isDark
                      ? 'bg-rose-500/15 text-rose-300 border-rose-500/40'
                      : 'bg-rose-50 text-rose-800 border-rose-300'
                  }`}
                >
                  {aff.isTrue ? 'VRAI' : 'FAUX'}
                </span>
              </div>

              {aff.explanation && (
                <div
                  className={`p-3.5 rounded-xl border text-xs leading-relaxed ${
                    isDark
                      ? 'bg-[#1B2131] border-slate-700/80 text-slate-200'
                      : 'bg-stone-100 border-stone-200 text-stone-800'
                  }`}
                >
                  <MathText text={aff.explanation} />
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
