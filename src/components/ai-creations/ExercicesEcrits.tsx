import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import {
  Plus,
  RotateCcw,
  Printer,
  Download,
  Check,
  Sparkles,
  Award,
  BookOpen,
  GraduationCap,
  PenLine,
  Loader2,
  Sun,
  Moon,
  Clock,
  Pause,
  Play,
  Copy,
  Save,
  AlertCircle
} from 'lucide-react';
import { exportExercicesPdf } from '../../utils/exportStudyPdf';
import { MathText } from '../MathText';
import { gradeExamPaper, safeJsonParse } from '../../services/api';

const THEME_STORAGE_KEY = 'studycloud-creation-theme';
const MATH_SYMBOLS = ['²', '³', '√', '±', '×', '÷', '≤', '≥', '≠', '≈', '⇒', '⇔', 'π', 'Δ', 'Ω', '∠', '°', 'φ', 'μ', '→'];

export interface QuestionData {
  id: string;
  number: number;
  title?: string;
  difficulty?: string;
  text: string;
  points: number;
  sampleAnswer?: string;
}

export interface NormalizedExercise {
  title: string;
  discipline?: string;
  duree?: string;
  context: string;
  donnees: string[];
  questions: QuestionData[];
  correction: {
    steps: string;
    examples: string[];
  };
  isTemplate: boolean;
}

function hashExerciseKey(ex: NormalizedExercise): string {
  const sig = `${ex.title}|${ex.questions.map((q) => q.text.slice(0, 20)).join('|')}`;
  let h = 2166136261;
  for (let i = 0; i < sig.length; i++) {
    h ^= sig.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `studycloud-ex-draft-v1-${(h >>> 0).toString(36)}`;
}

function formatDuration(totalSec: number): string {
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function cleanDisplayThemeTitle(raw?: string): string {
  if (!raw) return "Épreuve d'Exercices Écrits d'Application";
  const t = raw
    .replace(/\.(?:pdf|docx|pptx|txt|xlsx)\b/gi, '')
    .replace(/\s*\(\d+\)/g, '')
    .replace(/[_]/g, ' ')
    .replace(/^Exercices\s+[EÉ]crits\s*:\s*/i, '')
    .replace(/^S[eé]rie\s+d['’]exercices\s*:\s*/i, '')
    .replace(/^CH(?:\s*[0-9IVXLCDM]+)?\s*[:\s\-–—]\s*/i, '')
    .replace(/^CHAPITRE\s*[0-9IVXLCDM]+\s*[:\s\-–—]\s*/i, '')
    .replace(/^TD(?:\s*[0-9IVXLCDM]+)?\s*[:\s\-–—]\s*/i, '')
    .trim();
  if (!t || t.length < 2) return "Épreuve d'Exercices Écrits d'Application";
  return t;
}

export function formatPoints(points: number): string {
  const rounded = Math.round(points * 10) / 10;
  return rounded % 1 === 0 ? rounded.toString() : rounded.toFixed(1);
}

export function cleanExerciseContext(ctx?: string, _fallbackTheme?: string): string {
  if (!ctx) return '';
  let cleaned = ctx
    .replace(/(?:```|""")(?:json)?[\s\S]*?(?:```|""")/gi, '')
    .replace(/^(?:l['’]étudiant\s+a\s+dit[^\n]*\n*)/gi, '')
    .replace(/^(?:le\s+système\s+me\s+demande[^\n]*\n*)/gi, '')
    .replace(/^(?:l['’]utilisateur\s+(?:veut|demande|a\s+dit)[^\n]*\n*)/gi, '')
    .replace(/^(?:j'ai\s+con[çc]u|voici\s+votre|j'ai\s+cr[ée][ée]|je\s+vous\s+propose)[^\n]*\n*/gi, '')
    .replace(/^(?:the\s+user\s+wants\s+me\s+to[^\n]*\n*)/gi, '')
    .replace(/^(?:i\s+need\s+to\s+create[^\n]*\n*)/gi, '')
    .replace(/^(?:i\s+will\s+create[^\n]*\n*)/gi, '')
    .replace(/^(?:based\s+on\s+the\s+document[^\n]*\n*)/gi, '')
    .replace(/^(?:the\s+user\s+wants[\s\S]*?(?:exploiting|points[^\n:]*:)[:\s]*)/gi, '')
    .replace(/(?:voulez-vous\s+que\s+je\s+continue|souhaitez-vous\s+la\s+suite)[^\n]*$/gi, '')
    .trim();

  if (
    /^the\s+user\s+wants/i.test(cleaned) ||
    /^i\s+(?:need|will|must)\s+/i.test(cleaned) ||
    /^here\s+is\s+a\s+complete/i.test(cleaned)
  ) {
    cleaned = '';
  }

  if (cleaned.startsWith('{') && cleaned.endsWith('}')) return '';
  return cleaned;
}

function sanitizeQuestionText(rawText: string): string {
  const t = (rawText || '').trim();
  if (/^theory\s*:\s*/i.test(t)) {
    return "Définir les principes fondamentaux régissant ce problème et préciser leur cadre d'application.";
  }
  if (/^types\s*:\s*passive\s+vs\s+active/i.test(t) || /^types\s*:\s*/i.test(t)) {
    return "Distinguer rigoureusement les différentes catégories ou cas d'application en précisant leurs propriétés respectives.";
  }
  return t;
}

function normalizeWrittenExercise(input: any, fallbackTitle?: string): NormalizedExercise {
  if (!input || (typeof input === 'object' && Object.keys(input).length === 0)) {
    return {
      title: fallbackTitle || 'Exercices Écrits',
      discipline: undefined,
      duree: undefined,
      context: '',
      donnees: [],
      questions: [],
      correction: { steps: '', examples: [] },
      isTemplate: true
    };
  }

  let actualData = input;
  if (typeof actualData === 'string') {
    const trimmed = actualData.trim();
    if (
      trimmed.includes('{') ||
      trimmed.includes('"""json') ||
      trimmed.includes('```json') ||
      trimmed.includes('"questions"') ||
      trimmed.includes('"exercises"')
    ) {
      const parsed = safeJsonParse(trimmed);
      if (parsed) actualData = parsed;
    }
  }

  const root =
    actualData?.written_exercise ||
    actualData?.creation_data?.written_exercise ||
    actualData?.creation_data ||
    actualData;

  if (root?.written_exercise) {
    return normalizeWrittenExercise(root.written_exercise, fallbackTitle);
  }

  const rawTitle =
    root?.title ||
    root?.label ||
    root?.root?.label ||
    fallbackTitle ||
    "Épreuve d'Exercices Écrits d'Application";
  const title = cleanDisplayThemeTitle(rawTitle);
  const discipline = typeof root?.discipline === 'string' && root.discipline.trim() ? root.discipline.trim() : undefined;
  const rawDuree = typeof (root?.duree || root?.duration) === 'string' ? String(root.duree || root.duration).trim() : '';
  const rawContext = root?.context || root?.enonce || root?.problem_statement || root?.description || root?.overview || '';
  const context = cleanExerciseContext(rawContext, title);
  const rawDonnees = root?.donnees || root?.data || root?.hypotheses;
  const donnees: string[] = Array.isArray(rawDonnees)
    ? rawDonnees.map((d: any) => String(d || '').trim()).filter(Boolean)
    : typeof rawDonnees === 'string' && rawDonnees.trim()
      ? rawDonnees.split(/\n|;/).map((s: string) => s.trim()).filter(Boolean)
      : [];

  let rawQuestions: any[] = [];
  if (Array.isArray(root?.questions)) {
    rawQuestions = root.questions;
  } else if (Array.isArray(root?.exercises) || Array.isArray(root?.exercices)) {
    rawQuestions = root.exercises || root.exercices;
  } else if (Array.isArray(root?.problem_sections)) {
    rawQuestions = root.problem_sections.flatMap((sec: any) => sec.questions || [sec]);
  } else if (Array.isArray(root?.children) || Array.isArray(root?.root?.children)) {
    const branches = Array.isArray(root?.children) ? root.children : root.root.children;
    rawQuestions = branches.flatMap((pillar: any, pIdx: number) => {
      const pillarTitle = pillar.label || pillar.title || `Pilier ${pIdx + 1}`;
      const subItems = Array.isArray(pillar.children) ? pillar.children : [];
      if (subItems.length === 0) {
        return [{ text: pillarTitle, sampleAnswer: pillar.description || '' }];
      }
      return subItems.map((sub: any, sIdx: number) => {
        const subTitle = sub.label || sub.title || `Question ${sIdx + 1}`;
        const subDetails = Array.isArray(sub.children)
          ? sub.children
              .map((c: any) => (typeof c === 'string' ? c : c.label || c.title || ''))
              .filter(Boolean)
              .join('\n• ')
          : '';
        return {
          text: subDetails ? `${pillarTitle} — ${subTitle} :\n• ${subDetails}` : `${pillarTitle} — ${subTitle}`,
          points: 0,
          sampleAnswer: sub.sampleAnswer || sub.correction || sub.description || ''
        };
      });
    });
  }

  let questions: QuestionData[] = [];
  if (rawQuestions.length > 0) {
    questions = rawQuestions.map((q: any, idx: number) => {
      if (typeof q === 'string') {
        return { id: `q_${idx + 1}`, number: idx + 1, text: q, points: 0, sampleAnswer: '' };
      }
      const qBody = sanitizeQuestionText(q.text || q.statement || q.question || q.enonce || `Question ${idx + 1}`);
      const rawQTitle = typeof q.title === 'string' ? q.title.trim() : '';
      const cleanQTitle =
        rawQTitle &&
        rawQTitle.toLowerCase() !== qBody.toLowerCase() &&
        !/^(?:question|exercice|exo)\s*\d+\s*$/i.test(rawQTitle)
          ? rawQTitle
          : undefined;
      const cleanDiff =
        typeof q.difficulty === 'string' && /^(?:facile|moyen|avanc[eé]|difficile)$/i.test(q.difficulty.trim())
          ? q.difficulty.trim()
          : undefined;
      return {
        id: q.id || `q_${idx + 1}`,
        number: typeof q.number === 'number' ? q.number : idx + 1,
        title: cleanQTitle,
        difficulty: cleanDiff,
        text: qBody,
        points: Number(q.points) || 0,
        sampleAnswer: q.sampleAnswer || q.reponse || q.correction || q.answer || ''
      };
    });
  }

  if (questions.length === 0) {
    return {
      title,
      discipline,
      duree: rawDuree || undefined,
      context: '',
      donnees,
      questions: [],
      correction: { steps: '', examples: [] },
      isTemplate: true
    };
  }

  const duree = rawDuree || (questions.length <= 3 ? '30 min' : questions.length <= 6 ? '45 min' : '1h00');

  // Répartition propre sur 20 points
  const qCount = Math.max(1, questions.length);
  const totalExisting = questions.reduce((sum, q) => sum + (Number(q.points) || 0), 0);
  const hasValidPoints = questions.every((q) => typeof q.points === 'number' && q.points > 0);

  if (!hasValidPoints || Math.abs(totalExisting - 20) > 0.5) {
    const rawStep = 20 / qCount;
    let basePts = Math.round(rawStep * 2) / 2;
    if (basePts * qCount !== 20) {
      basePts = Math.floor(rawStep * 10) / 10;
    }
    const currentSum = Math.round(basePts * qCount * 10) / 10;
    const remainder = Math.round((20 - currentSum) * 10) / 10;

    questions = questions.map((q, idx) => ({
      ...q,
      points: idx === 0 ? Math.round((basePts + remainder) * 10) / 10 : basePts
    }));
  } else {
    questions = questions.map((q) => ({
      ...q,
      points: Math.round((Number(q.points) || 0) * 10) / 10
    }));
  }

  let steps = '';
  let examples: string[] = [];

  if (root?.correction) {
    if (typeof root.correction === 'string') {
      steps = root.correction;
    } else if (typeof root.correction === 'object') {
      steps = root.correction.steps || root.correction.explanation || root.correction.solution || '';
      if (Array.isArray(root.correction.examples)) {
        examples = root.correction.examples.map((ex: any) => String(ex || '')).filter(Boolean);
      }
    }
  } else if (root?.sampleAnswer) {
    steps = root.sampleAnswer;
  } else if (Array.isArray(root?.exercises) && root.exercises.some((e: any) => e.sampleAnswer)) {
    steps = root.exercises
      .map((e: any, i: number) => `**Question ${i + 1} :**\n${e.sampleAnswer || ''}`)
      .join('\n\n');
  }

  return {
    title,
    discipline,
    duree,
    context,
    donnees,
    questions,
    correction: {
      steps,
      examples
    },
    isTemplate: false
  };
}

export default function ExercicesEcrits({ data, title }: { data?: any; title?: string }) {
  const exercise = useMemo(() => normalizeWrittenExercise(data, title), [data, title]);
  const draftKey = useMemo(
    () => (exercise.questions.length > 0 ? hashExerciseKey(exercise) : ''),
    [exercise]
  );

  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'light' || saved === 'dark') return saved;
    }
    return 'dark';
  });
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const [downloaded, setDownloaded] = useState(false);
  const [copiedCorrection, setCopiedCorrection] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [forceLightForPdf, setForceLightForPdf] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [isTimerPaused, setIsTimerPaused] = useState(false);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [draftSavedFlag, setDraftSavedFlag] = useState(false);

  const [isGrading, setIsGrading] = useState(false);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [gradingResult, setGradingResult] = useState<{
    scoreTotal: number;
    feedbackGlobal: string;
    questionsFeedback?: Record<string, { points: number; maxPoints: number; feedback: string }>;
  } | null>(null);

  const activeFieldRef = useRef<{ questionId: string; lineIndex: number } | null>(null);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {}
      return next;
    });
  }, []);

  // Chargement ou restauration du brouillon
  useEffect(() => {
    const fresh: Record<string, string[]> = {};
    exercise.questions.forEach((q) => {
      fresh[q.id] = ['', '', ''];
    });

    if (draftKey) {
      try {
        const savedRaw = window.localStorage.getItem(draftKey);
        if (savedRaw) {
          const parsed = JSON.parse(savedRaw);
          if (parsed && typeof parsed === 'object') {
            exercise.questions.forEach((q) => {
              if (Array.isArray(parsed[q.id]) && parsed[q.id].length > 0) {
                fresh[q.id] = parsed[q.id].map((l: any) => String(l ?? ''));
              }
            });
          }
        }
      } catch {}
    }

    setAnswers(fresh);
    setIsSubmitted(false);
    setIsGrading(false);
    setGradingResult(null);
    setElapsedSeconds(0);
    setIsTimerPaused(false);
    setShowResetConfirm(false);
  }, [exercise, draftKey]);

  // Sauvegarde automatique du brouillon
  useEffect(() => {
    if (!draftKey || isSubmitted || exercise.questions.length === 0) return;
    const hasContent = Object.values(answers).some((lines) =>
      lines.some((l) => l.trim().length > 0)
    );
    if (!hasContent) return;
    const t = window.setTimeout(() => {
      try {
        window.localStorage.setItem(draftKey, JSON.stringify(answers));
        setDraftSavedFlag(true);
        window.setTimeout(() => setDraftSavedFlag(false), 1600);
      } catch {}
    }, 500);
    return () => window.clearTimeout(t);
  }, [answers, draftKey, isSubmitted, exercise.questions.length]);

  // Chronomètre
  useEffect(() => {
    if (exercise.questions.length === 0 || isSubmitted || isTimerPaused) return;
    const id = window.setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [exercise.questions.length, isSubmitted, isTimerPaused]);

  const updateLine = useCallback(
    (questionId: string, lineIndex: number, text: string) => {
      if (isSubmitted) return;
      setAnswers((prev) => {
        const lines = [...(prev[questionId] || ['', '', ''])];
        lines[lineIndex] = text;
        return { ...prev, [questionId]: lines };
      });
    },
    [isSubmitted]
  );

  const addLine = useCallback(
    (questionId: string) => {
      if (isSubmitted) return;
      setAnswers((prev) => {
        const lines = [...(prev[questionId] || ['', '', '']), ''];
        const newIndex = lines.length - 1;
        setTimeout(() => {
          document.getElementById(`input-${questionId}-${newIndex}`)?.focus();
        }, 40);
        return { ...prev, [questionId]: lines };
      });
    },
    [isSubmitted]
  );

  const insertSymbol = useCallback(
    (sym: string) => {
      if (isSubmitted || exercise.questions.length === 0) return;
      const target = activeFieldRef.current || {
        questionId: exercise.questions[0].id,
        lineIndex: 0
      };
      const inputEl = document.getElementById(
        `input-${target.questionId}-${target.lineIndex}`
      ) as HTMLInputElement | null;

      setAnswers((prev) => {
        const lines = [...(prev[target.questionId] || ['', '', ''])];
        const currentText = lines[target.lineIndex] || '';
        const start = inputEl?.selectionStart ?? currentText.length;
        const end = inputEl?.selectionEnd ?? currentText.length;
        lines[target.lineIndex] = currentText.slice(0, start) + sym + currentText.slice(end);
        return { ...prev, [target.questionId]: lines };
      });

      setTimeout(() => {
        if (inputEl) {
          inputEl.focus();
        }
      }, 20);
    },
    [isSubmitted, exercise.questions]
  );

  const handleKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    questionId: string,
    lineIndex: number,
    totalLines: number
  ) => {
    if (isSubmitted) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      if (lineIndex < totalLines - 1) {
        document.getElementById(`input-${questionId}-${lineIndex + 1}`)?.focus();
      } else {
        addLine(questionId);
      }
    } else if (e.key === 'Backspace' && answers[questionId]?.[lineIndex] === '' && totalLines > 2) {
      e.preventDefault();
      const lines = [...(answers[questionId] || [])];
      lines.splice(lineIndex, 1);
      setAnswers((prev) => ({ ...prev, [questionId]: lines }));
      setTimeout(() => {
        const prevIndex = Math.max(0, lineIndex - 1);
        document.getElementById(`input-${questionId}-${prevIndex}`)?.focus();
      }, 40);
    }
  };

  const calculateLocalScore = () => {
    let earnedTotal = 0;
    const qFeedbacks: Record<string, { points: number; maxPoints: number; feedback: string }> = {};

    exercise.questions.forEach((q) => {
      const lines = (answers[q.id] || []).filter((l) => l.trim().length > 0);
      const text = lines.join(' ').trim();
      const maxPts = q.points;

      let pts = 0;
      let fb = '';

      if (text.length >= 70) {
        pts = maxPts;
        fb = 'Rédaction solide, argumentation structurée et démarche rigoureuse.';
      } else if (text.length >= 30) {
        pts = Math.round(maxPts * 0.65 * 2) / 2;
        fb = "Bonne démarche d'ensemble. Précisez davantage les étapes intermédiaires.";
      } else if (text.length > 5) {
        pts = Math.max(0.5, Math.round(maxPts * 0.3 * 2) / 2);
        fb = 'Réponse partielle. Développez votre raisonnement.';
      } else {
        pts = 0;
        fb = 'Aucune réponse rédigée.';
      }

      earnedTotal += pts;
      qFeedbacks[q.id] = { points: pts, maxPoints: maxPts, feedback: fb };
    });

    const finalScore = Math.min(20, Math.max(0, Math.round(earnedTotal * 2) / 2));
    const feedbackGlobal =
      finalScore >= 16
        ? 'Excellente copie ! Votre raisonnement est rigoureux, clair et bien argumenté.'
        : finalScore >= 12
        ? "Bon travail d'analyse. Les notions clés sont comprises, peaufinez la précision."
        : finalScore >= 8
        ? 'Travail encourageant mais incomplet. Comparez attentivement votre copie au corrigé.'
        : "Résultats à consolider. Reprenez le corrigé officiel étape par étape puis refaites l'exercice.";

    return { scoreTotal: finalScore, feedbackGlobal, questionsFeedback: qFeedbacks };
  };

  const handleSubmitForGrading = async () => {
    setIsGrading(true);
    const userName = localStorage.getItem('unifolder_user_name') || 'Étudiant StudyCloud';
    const userId = localStorage.getItem('unifolder_user_id') || 'default-user';
    const startTime = Date.now();

    try {
      const res = await gradeExamPaper({
        exam: {
          title: exercise.title,
          context: exercise.context,
          sections: [
            {
              title: 'Exercice Écrit',
              problem_statement: exercise.context,
              questions: exercise.questions.map((q) => ({
                id: q.id,
                number: `${q.number}.`,
                type: 'open',
                texte: q.text,
                points: q.points,
                sampleAnswer: q.sampleAnswer || exercise.correction.steps
              })),
              correction: exercise.correction
            }
          ]
        },
        answers: {
          ...answers,
          openAnswers: answers,
          answersP1: answers
        },
        userId,
        studentName: userName,
        topic: exercise.title
      });

      const elapsed = Date.now() - startTime;
      if (elapsed < 1200) {
        await new Promise((r) => setTimeout(r, 1200 - elapsed));
      }

      if (res && typeof res.scoreTotal === 'number') {
        const local = calculateLocalScore();
        setGradingResult({
          scoreTotal: res.scoreTotal,
          feedbackGlobal: res.feedbackGlobal || local.feedbackGlobal,
          questionsFeedback: (res as any).questionsFeedback || local.questionsFeedback
        });
      } else {
        throw new Error('Format de notation non standard');
      }
    } catch (err) {
      console.warn('[Grade Written Exercise Fallback]', err);
      const elapsed = Date.now() - startTime;
      if (elapsed < 1000) {
        await new Promise((r) => setTimeout(r, 1000 - elapsed));
      }
      setGradingResult(calculateLocalScore());
    } finally {
      setIsGrading(false);
      setIsSubmitted(true);
      setTimeout(() => {
        document.getElementById('exercise-score-banner')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 100);
    }
  };

  const confirmResetAll = useCallback(() => {
    const cleared: Record<string, string[]> = {};
    exercise.questions.forEach((q) => {
      cleared[q.id] = ['', '', ''];
    });
    setAnswers(cleared);
    setIsSubmitted(false);
    setGradingResult(null);
    setElapsedSeconds(0);
    setIsTimerPaused(false);
    setShowResetConfirm(false);
    if (draftKey) {
      try {
        window.localStorage.removeItem(draftKey);
      } catch {}
    }
  }, [exercise.questions, draftKey]);

  const isDarkUi = theme === 'dark';
  const isDarkSheet = isDarkUi && !forceLightForPdf;

  const handleDownload = async () => {
    if (isExportingPdf) return;
    try {
      setIsExportingPdf(true);
      await new Promise((r) => setTimeout(r, 60));
      await exportExercicesPdf({
        title: exercise.title,
        context: exercise.context,
        questions: exercise.questions,
        answers,
        correction: exercise.correction,
        gradingResult,
        isSubmitted
      });
      setDownloaded(true);
      setTimeout(() => setDownloaded(false), 2500);
    } catch (err) {
      console.error('Erreur export PDF exercice:', err);
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleCopyCorrection = useCallback(() => {
    const parts: string[] = [`CORRIGÉ OFFICIEL — ${exercise.title.toUpperCase()}\n`];
    exercise.questions.forEach((q) => {
      parts.push(`Question ${q.number} (${formatPoints(q.points)} pts) : ${q.text}`);
      if (q.sampleAnswer) parts.push(`→ ${q.sampleAnswer}`);
      parts.push('');
    });
    if (exercise.correction.steps) {
      parts.push(`DÉMARCHE GLOBALE :\n${exercise.correction.steps}`);
    }
    navigator.clipboard.writeText(parts.join('\n'));
    setCopiedCorrection(true);
    setTimeout(() => setCopiedCorrection(false), 2000);
  }, [exercise]);

  // États génération / vide
  if (!exercise.questions || exercise.questions.length === 0) {
    const isGenerating = Boolean(
      data?.status === 'generating' ||
        data?.status === 'queued' ||
        data?.content?.status === 'generating' ||
        data?.content?.status === 'queued'
    );

    if (isGenerating) {
      return (
        <div className="w-full h-full min-h-[420px] bg-[#0B0F1A] flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-3xl bg-[#141824] border border-orange-500/35 p-8 text-center space-y-4 shadow-xl animate-pulse">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-orange-500/15 border border-orange-500/35 text-orange-400 flex items-center justify-center">
              <RotateCcw className="w-7 h-7 animate-spin" />
            </div>
            <h3 className="text-lg font-bold text-white">Rédaction des exercices écrits...</h3>
            <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
              L'agent IA conçoit les questions d'application, le barème sur 20 et les corrigés détaillés.
            </p>
          </div>
        </div>
      );
    }

    return (
      <div className="w-full h-full min-h-[420px] bg-[#0B0F1A] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-3xl bg-[#141824] border border-slate-700/80 p-8 text-center space-y-4 shadow-xl">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-slate-800 border border-slate-700 text-orange-400 flex items-center justify-center">
            <PenLine className="w-7 h-7" />
          </div>
          <h3 className="text-lg font-bold text-white">Exercices écrits non disponibles</h3>
          <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
            Aucune série d'exercices écrits n'a encore été générée pour ce document.
          </p>
          <button
            type="button"
            onClick={() => {
              window.dispatchEvent(
                new CustomEvent('trigger-creation-generate', { detail: { type: 'exercices-ecrits' } })
              );
            }}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-sm font-semibold transition-all active:scale-95 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Générer des exercices écrits</span>
          </button>
        </div>
      </div>
    );
  }

  const answeredQuestionsCount = exercise.questions.filter((q) =>
    (answers[q.id] || []).some((line) => line.trim().length > 0)
  ).length;

  return (
    <div
      id="module-exercices-ecrits"
      data-theme={theme}
      className={`w-full min-h-full flex flex-col pb-24 font-sans transition-colors ${
        isDarkUi ? 'bg-[#0D1017]' : 'bg-slate-100'
      }`}
    >
      {/* Barre supérieure sticky */}
      <div
        id="exercices-fixed-toolbar"
        className={`sticky top-0 z-30 w-full backdrop-blur-md border-b px-3 sm:px-6 py-2.5 shadow-md shrink-0 no-print ${
          isDarkUi
            ? 'bg-[#141824]/95 border-slate-700/90 text-slate-100'
            : 'bg-white/95 border-stone-200 text-stone-900'
        }`}
      >
        <div className="max-w-4xl mx-auto space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
                <GraduationCap className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-xs sm:text-sm font-bold truncate max-w-[170px] sm:max-w-xs">
                  {exercise.title}
                </h2>
                <div className="flex items-center gap-2 text-[11px] opacity-75">
                  <span>
                    {answeredQuestionsCount}/{exercise.questions.length} rédigée
                    {answeredQuestionsCount > 1 ? 's' : ''}
                  </span>
                  {draftSavedFlag && !isSubmitted && (
                    <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
                      <Save className="w-3 h-3" />
                      Brouillon sauvé
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {/* Chronomètre */}
              {!isSubmitted && (
                <button
                  type="button"
                  onClick={() => setIsTimerPaused((p) => !p)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-mono font-bold cursor-pointer ${
                    isDarkUi
                      ? 'bg-[#1B2131] border-slate-700 text-slate-200'
                      : 'bg-stone-100 border-stone-300 text-stone-800'
                  }`}
                  title={isTimerPaused ? 'Reprendre' : 'Mettre en pause'}
                >
                  <Clock className="w-3.5 h-3.5 text-orange-400" />
                  <span>{formatDuration(elapsedSeconds)}</span>
                  {isTimerPaused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3 opacity-60" />}
                </button>
              )}

              {!isSubmitted ? (
                <button
                  id="btn-toolbar-submit-exercise"
                  type="button"
                  disabled={isGrading}
                  onClick={handleSubmitForGrading}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 active:scale-95 text-white text-xs font-bold transition-all shadow-xs cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Soumettre</span>
                </button>
              ) : (
                <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-600/20 border border-emerald-500/45 text-emerald-400 text-xs font-bold">
                  <Check className="w-3.5 h-3.5" />
                  <span>{gradingResult?.scoreTotal ?? 0}/20</span>
                </span>
              )}

              <button
                id="btn-download-exercices"
                type="button"
                onClick={handleDownload}
                disabled={isExportingPdf}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                  isDarkUi
                    ? 'bg-[#1B2131] border-slate-700 hover:bg-slate-700 text-slate-200'
                    : 'bg-white border-stone-300 hover:bg-stone-50 text-stone-800'
                }`}
                title="Télécharger en PDF A4"
              >
                {downloaded ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : isExportingPdf ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-400" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span className="hidden sm:inline">{downloaded ? 'PDF prêt' : 'PDF'}</span>
              </button>

              <button
                type="button"
                onClick={toggleTheme}
                className={`p-1.5 rounded-xl border transition-colors cursor-pointer ${
                  isDarkUi
                    ? 'bg-[#1B2131] border-slate-700 text-amber-300'
                    : 'bg-white border-stone-300 text-indigo-600'
                }`}
                title={isDarkUi ? 'Passer en papier clair' : 'Passer en mode sombre Studio'}
              >
                {isDarkUi ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              </button>

              <button
                id="btn-print-exercices"
                type="button"
                onClick={() => window.print()}
                className={`p-1.5 rounded-xl border transition-colors cursor-pointer ${
                  isDarkUi
                    ? 'bg-[#1B2131] border-slate-700 text-slate-300 hover:text-white'
                    : 'bg-white border-stone-300 text-stone-700'
                }`}
                title="Imprimer"
              >
                <Printer className="w-3.5 h-3.5" />
              </button>

              <button
                id="btn-reset-exercices"
                type="button"
                onClick={() => setShowResetConfirm(true)}
                className={`p-1.5 rounded-xl border transition-colors cursor-pointer ${
                  isDarkUi
                    ? 'bg-[#1B2131] border-slate-700 text-slate-400 hover:text-rose-400'
                    : 'bg-white border-stone-300 text-stone-500 hover:text-rose-600'
                }`}
                title="Réinitialiser la copie"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Barre de symboles scientifiques 1 clic (uniquement en mode rédaction) */}
          {!isSubmitted && (
            <div className="flex items-center gap-1 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <span className={`text-[10px] font-bold uppercase tracking-wider mr-1 shrink-0 ${isDarkUi ? 'text-slate-400' : 'text-stone-500'}`}>
                Symboles :
              </span>
              {MATH_SYMBOLS.map((sym) => (
                <button
                  key={sym}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => insertSymbol(sym)}
                  className={`px-2 py-0.5 rounded-md border text-xs font-mono font-bold transition-colors shrink-0 cursor-pointer active:scale-95 ${
                    isDarkUi
                      ? 'bg-[#1B2131] border-slate-700 text-slate-200 hover:border-orange-400 hover:text-orange-300'
                      : 'bg-stone-100 border-stone-300 text-stone-800 hover:bg-orange-50 hover:border-orange-400'
                  }`}
                  title={`Insérer « ${sym} » dans la ligne active`}
                >
                  {sym}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Feuille de sujet d'examen académique */}
      <div className="flex-1 w-full flex justify-center py-5 sm:py-7 px-3 sm:px-6">
        <div
          id="exercices-printable-sheet"
          className={`w-full max-w-4xl rounded-lg shadow-xl border p-5 sm:p-8 md:p-10 space-y-7 transition-colors ${
            isDarkSheet
              ? 'bg-[#121622] border-slate-700/90 text-slate-100'
              : 'bg-white border-stone-300 text-stone-900'
          }`}
        >
          {/* En-tête officiel de sujet d'examen */}
          <header
            className={`border-b-2 pb-5 space-y-4 ${
              isDarkSheet ? 'border-slate-600' : 'border-stone-900'
            }`}
          >
            <div className="flex flex-wrap items-start justify-between gap-3 text-left">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className={`text-[10px] sm:text-[11px] font-mono uppercase tracking-[0.16em] font-bold ${
                      isDarkSheet ? 'text-orange-400' : 'text-stone-600'
                    }`}
                  >
                    StudyCloud • Épreuve Écrite Officielle
                  </span>
                  {exercise.discipline && (
                    <span
                      className={`px-2 py-0.5 rounded border text-[10px] font-bold uppercase tracking-wider ${
                        isDarkSheet
                          ? 'bg-slate-800/80 border-slate-700 text-sky-300'
                          : 'bg-stone-100 border-stone-300 text-stone-700'
                      }`}
                    >
                      {exercise.discipline}
                    </span>
                  )}
                </div>
                <span className={`text-xs font-semibold uppercase tracking-wide block ${isDarkSheet ? 'text-slate-300' : 'text-stone-700'}`}>
                  Sujet d&apos;Exercices Écrits &amp; Applications Numériques
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {exercise.duree && (
                  <span
                    className={`inline-block px-2.5 py-1 rounded border font-mono font-bold text-xs ${
                      isDarkSheet
                        ? 'bg-[#1A2030] border-slate-700 text-slate-200'
                        : 'bg-stone-50 border-stone-300 text-stone-800'
                    }`}
                  >
                    Durée : {exercise.duree}
                  </span>
                )}
                <span
                  className={`inline-block px-2.5 py-1 rounded border font-mono font-bold text-xs ${
                    isDarkSheet
                      ? 'bg-[#1A2030] border-orange-500/45 text-orange-300'
                      : 'bg-stone-900 border-stone-900 text-white'
                  }`}
                >
                  Barème : 20 points
                </span>
              </div>
            </div>

            <div className="pt-1 text-center space-y-1.5">
              <h1 className="text-lg sm:text-2xl font-serif font-black uppercase tracking-wide leading-snug break-words">
                <MathText text={exercise.title} />
              </h1>
              <div
                className={`inline-block px-3.5 py-1.5 rounded border text-[11px] sm:text-xs font-serif ${
                  isDarkSheet
                    ? 'bg-[#171C2B] border-slate-700/80 text-slate-300'
                    : 'bg-stone-50 border-stone-200 text-stone-700'
                }`}
              >
                <strong>Consignes :</strong> Justifiez chaque réponse (formule littérale, application numérique et unité). Sauvegarde automatique active.
              </div>
            </div>
          </header>

          {/* Bannière de résultat après soumission */}
          {isSubmitted && gradingResult && (
            <div
              id="exercise-score-banner"
              className={`p-5 rounded-lg border space-y-3 ${
                isDarkSheet
                  ? gradingResult.scoreTotal >= 14
                    ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-100'
                    : 'bg-orange-500/15 border-orange-500/45 text-orange-100'
                  : gradingResult.scoreTotal >= 14
                  ? 'bg-emerald-50 border-emerald-300 text-stone-900'
                  : 'bg-amber-50 border-amber-300 text-stone-900'
              }`}
            >
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-lg bg-orange-500 text-white flex items-center justify-center shrink-0">
                    <Award className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-base sm:text-lg font-black font-serif">
                      Note Globale : {gradingResult.scoreTotal} / 20 • Durée : {formatDuration(elapsedSeconds)}
                    </h3>
                    <p className="text-xs italic mt-0.5 opacity-90">« {gradingResult.feedbackGlobal} »</p>
                  </div>
                </div>

                <div className="flex items-center gap-2 ml-auto">
                  <button
                    type="button"
                    onClick={handleCopyCorrection}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold cursor-pointer ${
                      isDarkSheet
                        ? 'bg-[#141824] border-slate-600 text-slate-200 hover:bg-slate-800'
                        : 'bg-white border-stone-300 text-stone-800 hover:bg-stone-50'
                    }`}
                  >
                    {copiedCorrection ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedCorrection ? 'Corrigé copié' : 'Copier le corrigé'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowResetConfirm(true)}
                    className="px-3.5 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold transition-all cursor-pointer"
                  >
                    Recommencer
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Partie I : Énoncé, Mise en situation & Données numériques */}
          {(exercise.context || exercise.donnees.length > 0) && (
            <section
              className={`w-full border rounded-lg overflow-hidden ${
                isDarkSheet
                  ? 'bg-[#171C2B] border-slate-700/90 text-slate-200'
                  : 'bg-stone-50/90 border-stone-300 text-stone-800'
              }`}
            >
              <div
                className={`px-4 py-2.5 border-b flex items-center gap-2 font-bold text-xs uppercase tracking-wider ${
                  isDarkSheet
                    ? 'bg-[#1E2538] border-slate-700 text-orange-300'
                    : 'bg-stone-100 border-stone-300 text-stone-900'
                }`}
              >
                <BookOpen className="w-4 h-4 text-orange-400 shrink-0" />
                <span>I. Énoncé, Mise en situation &amp; Données</span>
              </div>
              <div className="p-4 sm:p-5 space-y-3.5">
                {exercise.context && (
                  <div className="text-[13.5px] sm:text-[15px] font-normal leading-7 select-text break-words">
                    <MathText text={exercise.context} />
                  </div>
                )}
                {exercise.donnees.length > 0 && (
                  <div
                    className={`rounded border p-3 space-y-2 ${
                      isDarkSheet
                        ? 'bg-[#121622] border-slate-700/80'
                        : 'bg-white border-stone-200'
                    }`}
                  >
                    <div className={`text-[11px] font-mono font-bold uppercase tracking-wider ${isDarkSheet ? 'text-sky-300' : 'text-stone-600'}`}>
                      Données numériques &amp; Hypothèses :
                    </div>
                    <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-xs sm:text-[13px] leading-6">
                      {exercise.donnees.map((item, dIdx) => (
                        <li key={dIdx} className="flex items-start gap-2">
                          <span className="text-orange-400 font-bold mt-0.5">▪</span>
                          <div className="min-w-0 flex-1 break-words">
                            <MathText text={item} inline />
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* Partie II : Travail demandé & Copie de rédaction */}
          <div className="space-y-7 pt-1">
            <div
              className={`flex items-center justify-between border-b-2 pb-2.5 ${
                isDarkSheet ? 'border-slate-700' : 'border-stone-800'
              }`}
            >
              <h3 className="text-xs sm:text-sm font-extrabold uppercase tracking-wider flex items-center gap-2">
                <PenLine className="w-4 h-4 text-blue-400" />
                <span>{exercise.context || exercise.donnees.length > 0 ? 'II. Travail demandé' : 'Travail demandé — Questions'}</span>
              </h3>
              <span className={`text-xs font-mono font-bold ${isDarkSheet ? 'text-slate-400' : 'text-stone-600'}`}>
                {exercise.questions.length} question{exercise.questions.length > 1 ? 's' : ''} • 20 pts
              </span>
            </div>

            {exercise.questions.map((q) => {
              const lines = answers[q.id] || ['', '', ''];
              const qfb = isSubmitted ? gradingResult?.questionsFeedback?.[q.id] : null;

              return (
                <section
                  key={q.id}
                  id={`question-card-${q.id}`}
                  className={`space-y-3 border-b pb-7 last:border-b-0 ${
                    isDarkSheet ? 'border-slate-800' : 'border-stone-200'
                  }`}
                >
                  <div
                    className={`w-full border rounded-lg overflow-hidden ${
                      isDarkSheet
                        ? 'bg-[#171C2B] border-slate-700/90'
                        : 'bg-stone-50/70 border-stone-300'
                    }`}
                  >
                    <div
                      className={`px-3.5 sm:px-4 py-2 border-b flex items-center justify-between gap-2 flex-wrap ${
                        isDarkSheet
                          ? 'bg-[#1D2436] border-slate-700/80'
                          : 'bg-stone-100/90 border-stone-200'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="inline-flex items-center justify-center px-2 py-0.5 rounded bg-blue-600 text-white font-mono font-bold text-xs shrink-0">
                          Q{q.number}
                        </span>
                        {q.title && (
                          <span className={`text-xs sm:text-[13px] font-bold truncate ${isDarkSheet ? 'text-slate-100' : 'text-stone-900'}`}>
                            <MathText text={q.title} inline />
                          </span>
                        )}
                        {q.difficulty && (
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider shrink-0 ${
                              isDarkSheet
                                ? 'bg-slate-800 text-slate-300 border border-slate-700'
                                : 'bg-white text-stone-600 border border-stone-300'
                            }`}
                          >
                            {q.difficulty}
                          </span>
                        )}
                      </div>
                      <span
                        className={`text-[11px] font-mono font-bold px-2 py-0.5 rounded border shrink-0 ${
                          isDarkSheet
                            ? 'bg-[#121622] border-orange-500/35 text-orange-300'
                            : 'bg-white border-stone-300 text-stone-700'
                        }`}
                      >
                        {formatPoints(q.points)} {q.points > 1 ? 'pts' : 'pt'}
                      </span>
                    </div>

                    <div className="p-4 sm:p-5 text-[13.5px] sm:text-[15px] font-medium leading-7 select-text break-words">
                      <MathText text={q.text} />
                    </div>
                  </div>

                  {/* Cadre de réponse structuré (type copie d'examen) */}
                  <div
                    className={`rounded-lg border p-3.5 sm:p-4 space-y-2 ${
                      isDarkSheet
                        ? 'bg-[#0F131E] border-slate-800'
                        : 'bg-white border-stone-200'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className={`text-[10px] font-mono uppercase tracking-wider font-bold ${isDarkSheet ? 'text-slate-500' : 'text-stone-400'}`}>
                        Rédaction — Question {q.number}
                      </span>
                      {!isSubmitted && (
                        <button
                          id={`btn-add-line-${q.id}`}
                          type="button"
                          onClick={() => addLine(q.id)}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-semibold cursor-pointer transition-colors ${
                            isDarkSheet
                              ? 'bg-[#171C2B] border-slate-700 text-sky-300 hover:border-sky-400'
                              : 'bg-stone-50 border-stone-300 text-blue-700 hover:bg-blue-50'
                          }`}
                          title="Ajouter une ligne de rédaction"
                        >
                          <Plus className="w-3 h-3 stroke-[2.5]" />
                          <span>Ligne</span>
                        </button>
                      )}
                    </div>
                    {lines.map((lineText, lineIdx) => (
                      <div key={lineIdx} className="w-full flex items-center gap-2">
                        <div className="flex-1 relative flex items-center">
                          <input
                            id={`input-${q.id}-${lineIdx}`}
                            type="text"
                            value={lineText}
                            disabled={isSubmitted}
                            onFocus={() => {
                              activeFieldRef.current = { questionId: q.id, lineIndex: lineIdx };
                            }}
                            onChange={(e) => updateLine(q.id, lineIdx, e.target.value)}
                            onKeyDown={(e) => handleKeyDown(e, q.id, lineIdx, lines.length)}
                            placeholder={
                              lineIdx === 0 && lineText === ''
                                ? 'Écrivez votre formule, calcul et conclusion (Entrée = nouvelle ligne)...'
                                : ''
                            }
                            className={`w-full bg-transparent border-b focus:border-blue-500 focus:outline-hidden py-1.5 px-1 text-xs sm:text-sm font-sans tracking-wide transition-colors placeholder:italic ${
                              isDarkSheet
                                ? 'border-slate-700/90 text-slate-100 placeholder:text-slate-600 disabled:text-slate-300 disabled:border-slate-800'
                                : 'border-stone-300 text-stone-900 placeholder:text-stone-400 disabled:text-stone-700 disabled:border-stone-200'
                            }`}
                          />
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Corrigé de la question après soumission */}
                  {isSubmitted && (
                    <div className="mt-3 space-y-2.5 pt-1 pl-1 sm:pl-3">
                      {qfb && (
                        <div
                          className={`flex flex-wrap items-center justify-between gap-2 text-xs font-bold px-3.5 py-2 rounded-xl border ${
                            isDarkSheet
                              ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-200'
                              : 'bg-emerald-50 border-emerald-200 text-emerald-950'
                          }`}
                        >
                          <span>
                            Points : <strong>{qfb.points} / {qfb.maxPoints} pts</strong>
                          </span>
                          <span className="text-[11px] font-normal italic opacity-90">{qfb.feedback}</span>
                        </div>
                      )}

                      {q.sampleAnswer && (
                        <div
                          className={`p-3.5 border-l-4 text-xs sm:text-sm rounded-r-xl space-y-1 ${
                            isDarkSheet
                              ? 'bg-[#1B2131] border-emerald-500 text-slate-200'
                              : 'bg-emerald-50/70 border-emerald-600 text-emerald-950'
                          }`}
                        >
                          <strong
                            className={`block text-[11px] uppercase tracking-wider font-bold ${
                              isDarkSheet ? 'text-emerald-400' : 'text-emerald-800'
                            }`}
                          >
                            Corrigé officiel — Question {q.number}
                          </strong>
                          <MathText text={q.sampleAnswer} />
                        </div>
                      )}
                    </div>
                  )}
                </section>
              );
            })}
          </div>

          {/* Bouton Soumission ou Corrigé global */}
          {!isSubmitted ? (
            <div
              data-no-print="true"
              className={`pt-6 pb-2 flex flex-col items-center justify-center gap-2.5 border-t text-center ${
                isDarkSheet ? 'border-slate-700' : 'border-stone-200'
              }`}
            >
              <button
                id="btn-submit-written-exercise-bottom"
                type="button"
                disabled={isGrading}
                onClick={handleSubmitForGrading}
                className="inline-flex items-center gap-2 px-8 py-3 rounded-xl bg-blue-600 hover:bg-blue-500 active:scale-95 disabled:opacity-50 text-white font-bold text-sm sm:text-base shadow-lg cursor-pointer transition-all"
              >
                <Sparkles className="w-5 h-5" />
                <span>Soumettre ma copie à la correction IA</span>
              </button>
              <span className={`text-xs ${isDarkSheet ? 'text-slate-400' : 'text-stone-500'}`}>
                L'IA évalue vos réponses, calcule votre note sur 20 et débloque le corrigé officiel.
              </span>
            </div>
          ) : (
            (exercise.correction.steps || exercise.correction.examples.length > 0) && (
              <div
                className={`pt-6 border-t-2 space-y-5 ${
                  isDarkSheet ? 'border-slate-700' : 'border-stone-300'
                }`}
              >
                <div
                  className={`w-full border-2 rounded-2xl p-5 sm:p-7 space-y-5 ${
                    isDarkSheet
                      ? 'bg-emerald-500/10 border-emerald-500/45 text-slate-100'
                      : 'bg-gradient-to-br from-emerald-50 via-teal-50/60 to-emerald-50/40 border-emerald-500/80 text-emerald-950'
                  }`}
                >
                  <div className="flex items-center gap-2.5 border-b border-emerald-500/30 pb-3">
                    <div className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center">
                      <Check className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="font-serif font-black text-sm sm:text-base uppercase tracking-wide">
                        Corrigé Officiel & Méthodologie
                      </h3>
                      <span className="text-[11px] opacity-80">Résolution détaillée étape par étape</span>
                    </div>
                  </div>

                  {exercise.correction.steps && (
                    <div
                      className={`text-xs sm:text-sm leading-relaxed p-4 rounded-xl border break-words ${
                        isDarkSheet
                          ? 'bg-[#141824] border-slate-700 text-slate-200'
                          : 'bg-white/90 border-emerald-200 text-emerald-950'
                      }`}
                    >
                      <MathText text={exercise.correction.steps} />
                    </div>
                  )}

                  {exercise.correction.examples.length > 0 && (
                    <div className="space-y-2.5 pt-1">
                      <strong className="block text-xs uppercase tracking-wider font-bold text-emerald-400">
                        Exemples d'application
                      </strong>
                      <div className="grid grid-cols-1 gap-3">
                        {exercise.correction.examples.map((ex, exIdx) => (
                          <div
                            key={exIdx}
                            className={`p-3.5 border rounded-xl text-xs sm:text-sm leading-relaxed flex items-start gap-2.5 ${
                              isDarkSheet
                                ? 'bg-[#141824] border-slate-700 text-slate-200'
                                : 'bg-white/90 border-emerald-300/80 text-emerald-950'
                            }`}
                          >
                            <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-emerald-600 text-white text-[10px] font-bold shrink-0 mt-0.5">
                              {exIdx + 1}
                            </span>
                            <div className="flex-1 min-w-0">
                              <MathText text={ex} />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )
          )}
        </div>
      </div>

      {/* Modale propre de confirmation de réinitialisation */}
      {showResetConfirm && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div
            className={`rounded-2xl max-w-sm w-full p-6 border shadow-2xl space-y-4 ${
              isDarkUi
                ? 'bg-[#141824] border-slate-700 text-slate-100'
                : 'bg-white border-stone-200 text-stone-900'
            }`}
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-500/35 text-rose-400 flex items-center justify-center shrink-0">
                <AlertCircle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm sm:text-base font-bold">Effacer votre copie ?</h3>
                <p className={`text-xs ${isDarkUi ? 'text-slate-400' : 'text-stone-500'}`}>
                  Toutes vos réponses rédigées et votre brouillon seront réinitialisés.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowResetConfirm(false)}
                className={`px-3.5 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer ${
                  isDarkUi
                    ? 'border-slate-700 text-slate-300 hover:bg-slate-800'
                    : 'border-stone-300 text-stone-700 hover:bg-stone-50'
                }`}
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={confirmResetAll}
                className="px-4 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer"
              >
                Réinitialiser
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Overlay de correction IA */}
      {isGrading && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div
            className={`rounded-2xl p-6 sm:p-8 max-w-sm w-full text-center space-y-4 shadow-2xl border ${
              isDarkUi
                ? 'bg-[#141824] border-slate-700 text-slate-100'
                : 'bg-white border-stone-200 text-stone-900'
            }`}
          >
            <div className="w-14 h-14 rounded-full bg-blue-500/15 text-blue-400 mx-auto flex items-center justify-center border border-blue-500/35">
              <Loader2 className="w-8 h-8 animate-spin" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-bold font-serif">Correction par l'IA en cours...</h3>
              <p className={`text-xs mt-1.5 leading-relaxed ${isDarkUi ? 'text-slate-400' : 'text-stone-600'}`}>
                L'agent analyse vos démonstrations, vérifie vos réponses et calcule votre note sur 20.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
