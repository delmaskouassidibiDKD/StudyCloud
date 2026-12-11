import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Clock,
  AlertCircle,
  RotateCcw,
  Printer,
  Award,
  ChevronLeft,
  ChevronRight,
  Plus,
  Play,
  Pause,
  Check,
  Sparkles,
  Loader2,
  Download,
  Sun,
  Moon,
  Save,
  GraduationCap
} from 'lucide-react';

import { exportDevoirCompletPdf, exportHtmlElementToPdf } from '../../utils/exportStudyPdf';
import { DnaLogo } from '../DnaLogo';
import { MathText } from '../MathText';
import { CertificatExcellence, CertificateData } from './CertificatExcellence';
import { gradeExamPaper } from '../../services/api';
import {
  isGenericOrPlaceholderText,
  cleanExamTitle
} from '../../services/examDomainTemplates';

export { cleanExamTitle, isGenericOrPlaceholderText };

const THEME_STORAGE_KEY = 'studycloud-creation-theme';
const MATH_SYMBOLS = ['²', '³', '√', '±', '×', '÷', '≤', '≥', '≠', '≈', '⇒', 'π', 'Δ', 'Ω', '°'];

function StudyCloudLogo() {
  return (
    <div
      id="studycloud-logo"
      className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#0369A1] text-white shadow-xs border border-sky-800 select-none"
      title="StudyCloud - DKD TECHNOLOGIES"
    >
      <DnaLogo className="w-6 h-6 shrink-0" glow={false} />
      <div className="flex flex-col text-left leading-none">
        <div className="flex items-baseline text-sm sm:text-base font-black tracking-tight font-sans">
          <span className="text-[#F38020]">Study</span>
          <span className="text-[#38BDF8]">Cloud</span>
        </div>
        <span className="text-[7.5px] sm:text-[8px] font-sans font-extrabold tracking-[0.22em] text-sky-100 uppercase mt-0.5">
          DKD TECHNOLOGIES
        </span>
      </div>
    </div>
  );
}

export function parseDurationToSeconds(dureeStr?: string | number): number {
  if (!dureeStr) return 120 * 60;
  if (typeof dureeStr === 'number') return dureeStr * 60;
  const str = String(dureeStr).toLowerCase().trim();

  let hours = 0;
  let minutes = 0;

  const hMatch = str.match(/(\d+)\s*(?:h|heure)/i);
  if (hMatch) hours = parseInt(hMatch[1], 10);

  const mMatch = str.match(/(\d+)\s*(?:m|min|minute)/i);
  if (mMatch) {
    minutes = parseInt(mMatch[1], 10);
  } else if (hMatch) {
    const afterH = str.split(/h|heure/i)[1];
    if (afterH) {
      const num = parseInt(afterH.replace(/\D/g, ''), 10);
      if (!isNaN(num)) minutes = num;
    }
  } else {
    const numMatch = str.match(/^(\d+)/);
    if (numMatch) minutes = parseInt(numMatch[1], 10);
  }

  const total = hours * 3600 + minutes * 60;
  return total > 0 ? total : 120 * 60;
}

export interface NormalizedQuestion {
  id: string;
  number: string;
  type: 'open' | 'true_false' | 'multiple_choice';
  texte: string;
  points: number;
  options?: string[];
  correctIndex?: number;
  correctValue?: boolean;
  sampleAnswer?: string;
  explication?: string;
}

export interface NormalizedSection {
  id: string;
  title: string;
  problem_statement?: string;
  questions: NormalizedQuestion[];
  correction?: {
    steps?: string;
    examples?: string[];
  };
}

export function extractCleanQuestionText(q: any): string {
  if (!q) return '';
  if (typeof q === 'string') return q.trim();
  const text = q.texte || q.question || q.text || q.affirmation || q.statement || q.title || '';
  return String(text).trim();
}

export function normalizeExamData(data: any, title?: string) {
  const source =
    data?.complete_exam ||
    data?.creation_data?.complete_exam ||
    data?.exam ||
    data?.devoir ||
    data?.creation_data?.exam ||
    data?.creation_data?.devoir ||
    data?.creation_data ||
    data ||
    {};

  const rawDiscipline =
    source.title ||
    source.matiere ||
    source.discipline ||
    source.subject ||
    data?.title ||
    data?.matiere ||
    data?.discipline ||
    data?.subject ||
    title ||
    "ÉPREUVE OFFICIELLE D'EXAMEN";

  const discipline = cleanExamTitle(rawDiscipline);

  let rawDuree = source.duree || source.duration || data?.duree || data?.duration;
  if (!rawDuree && (source.duration_minutes || data?.duration_minutes)) {
    const mins = Number(source.duration_minutes || data?.duration_minutes);
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    rawDuree = h > 0 ? (m > 0 ? `${h}h${m.toString().padStart(2, '0')}` : `${h}h00`) : `${mins} min`;
  }
  const formattedDuree = rawDuree
    ? String(rawDuree).toLowerCase().startsWith('durée')
      ? String(rawDuree)
      : `Durée : ${rawDuree}`
    : 'Durée : 2h00';

  const durationSec = parseDurationToSeconds(rawDuree || '2h00');

  const rawSections: any[] = Array.isArray(source.sections)
    ? source.sections
    : Array.isArray(source.parts)
    ? source.parts
    : Array.isArray(source.exercices)
    ? source.exercices
    : Array.isArray(data?.sections)
    ? data.sections
    : Array.isArray(data?.parts)
    ? data.parts
    : Array.isArray(source.children)
    ? source.children
    : Array.isArray(source.root?.children)
    ? source.root.children
    : [];

  const rawEx1 = source.exercice1 || source.problem || source.partie1 || (Array.isArray(source.exercices) && source.exercices[0]);
  const rawEx2 = source.exercice2 || source.qcm || source.partie2 || (Array.isArray(source.exercices) && source.exercices[1]);
  const rawEx3 = source.exercice3 || source.vraiOuFaux || source.vf || source.partie3 || (Array.isArray(source.exercices) && source.exercices[2]);

  const seenQuestionTexts = new Set<string>();
  const normalizeKey = (str: string) => str.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 40);

  // 1. EXERCICE 1 : Questions Ouvertes
  const s1Candidate =
    rawSections.find(
      (s: any) =>
        s?.title?.toLowerCase().includes('exercice 1') ||
        s?.title?.toLowerCase().includes('fiche 1') ||
        s?.title?.toLowerCase().includes('partie 1') ||
        s?.title?.toLowerCase().includes('problème') ||
        s?.section_id === 'sec_1'
    ) ||
    rawSections[0] ||
    rawEx1;

  const rawQ1Candidates = Array.isArray(s1Candidate?.questions)
    ? s1Candidate.questions
    : Array.isArray(rawEx1?.questions)
    ? rawEx1.questions
    : [];

  const validQ1 = rawQ1Candidates.filter((q: any) => {
    const txt = extractCleanQuestionText(q);
    return txt.length >= 10 && !isGenericOrPlaceholderText(txt);
  });

  const fiche1Questions: NormalizedQuestion[] = validQ1.slice(0, 3).map((q: any, i: number) => {
    const text = extractCleanQuestionText(q);
    seenQuestionTexts.add(normalizeKey(text));
    return {
      id: typeof q === 'object' && q.id ? q.id : `p1_q${i + 1}`,
      number: typeof q === 'object' && q.number ? q.number : `${i + 1}.`,
      type: 'open' as const,
      points: Number(q?.points) || (i === 0 ? 3 : i === 1 ? 3 : 2),
      texte: text,
      sampleAnswer:
        typeof q === 'object' ? q.sampleAnswer || q.reponse || q.correction || q.answer || '' : ''
    };
  });

  const rawProblemStatement =
    s1Candidate?.problem_statement ||
    s1Candidate?.enonce ||
    s1Candidate?.context ||
    s1Candidate?.contexte ||
    rawEx1?.enonce ||
    rawEx1?.context ||
    '';
  const fiche1Statement =
    rawProblemStatement && rawProblemStatement.trim().length >= 30 && !isGenericOrPlaceholderText(rawProblemStatement)
      ? rawProblemStatement.trim()
      : '';

  const fiche1Correction =
    s1Candidate?.correction && typeof s1Candidate.correction === 'object'
      ? {
          steps: s1Candidate.correction.steps || s1Candidate.correction.explication || '',
          examples: Array.isArray(s1Candidate.correction.examples) ? s1Candidate.correction.examples : []
        }
      : { steps: '', examples: [] };

  // 2. EXERCICE 2 : QCM
  const s2Candidate =
    rawSections.find(
      (s: any) =>
        s?.title?.toLowerCase().includes('exercice 2') ||
        s?.title?.toLowerCase().includes('fiche 2') ||
        s?.title?.toLowerCase().includes('partie 2') ||
        s?.title?.toLowerCase().includes('qcm') ||
        s?.section_id === 'sec_2'
    ) ||
    rawSections[1] ||
    rawEx2;

  const rawQ2Candidates = Array.isArray(s2Candidate?.questions)
    ? s2Candidate.questions
    : Array.isArray(rawEx2?.questions)
    ? rawEx2.questions
    : [];

  const validQ2 = rawQ2Candidates.filter((q: any) => {
    const txt = extractCleanQuestionText(q);
    const key = normalizeKey(txt);
    return txt.length >= 10 && !isGenericOrPlaceholderText(txt) && !seenQuestionTexts.has(key);
  });

  const fiche2Questions: NormalizedQuestion[] = validQ2
    .slice(0, 4)
    .map((q: any, i: number) => {
      const text = extractCleanQuestionText(q);
      seenQuestionTexts.add(normalizeKey(text));

      const rawOpts =
        Array.isArray(q.options) && q.options.length >= 2
          ? q.options
          : Array.isArray(q.choices) && q.choices.length >= 2
          ? q.choices
          : null;

      if (!rawOpts || rawOpts.some((opt: any) => isGenericOrPlaceholderText(opt))) return null;

      return {
        id: typeof q === 'object' && q.id ? q.id : `p2_q${i + 1}`,
        number: typeof q === 'object' && q.number ? q.number : `${i + 1}.`,
        type: 'multiple_choice' as const,
        points: Number(q?.points) || 1.5,
        texte: text,
        options: rawOpts.map((opt: any) => String(opt).trim()),
        correctIndex:
          typeof q.correctIndex === 'number'
            ? q.correctIndex
            : typeof q.correct_index === 'number'
            ? q.correct_index
            : typeof q.bonne_reponse === 'number'
            ? q.bonne_reponse
            : 0,
        explication: q.explication || q.explanation || q.justification || ''
      };
    })
    .filter((item): item is NormalizedQuestion => Boolean(item));

  const fiche2Correction =
    s2Candidate?.correction && typeof s2Candidate.correction === 'object'
      ? {
          steps: s2Candidate.correction.steps || s2Candidate.correction.explication || '',
          examples: Array.isArray(s2Candidate.correction.examples) ? s2Candidate.correction.examples : []
        }
      : { steps: '', examples: [] };

  // 3. EXERCICE 3 : Vrai ou Faux
  const s3Candidate =
    rawSections.find(
      (s: any) =>
        s?.title?.toLowerCase().includes('exercice 3') ||
        s?.title?.toLowerCase().includes('fiche 3') ||
        s?.title?.toLowerCase().includes('partie 3') ||
        s?.title?.toLowerCase().includes('vrai') ||
        s?.title?.toLowerCase().includes('faux') ||
        s?.section_id === 'sec_3'
    ) ||
    rawSections[2] ||
    rawEx3;

  const rawQ3Candidates = Array.isArray(s3Candidate?.questions)
    ? s3Candidate.questions
    : Array.isArray(s3Candidate?.vraiOuFaux)
    ? s3Candidate.vraiOuFaux
    : Array.isArray(rawEx3?.questions)
    ? rawEx3.questions
    : Array.isArray(source.vraiOuFaux)
    ? source.vraiOuFaux
    : [];

  const validQ3 = rawQ3Candidates.filter((q: any) => {
    const txt = extractCleanQuestionText(q);
    const key = normalizeKey(txt);
    return txt.length >= 10 && !isGenericOrPlaceholderText(txt) && !seenQuestionTexts.has(key);
  });

  const fiche3Questions: NormalizedQuestion[] = validQ3.slice(0, 4).map((q: any, i: number) => {
    const text = extractCleanQuestionText(q);
    seenQuestionTexts.add(normalizeKey(text));
    return {
      id: typeof q === 'object' && q.id ? q.id : `p3_q${i + 1}`,
      number: typeof q === 'object' && q.number ? q.number : `${i + 1}.`,
      type: 'true_false' as const,
      points: Number(q?.points) || 1.5,
      texte: text,
      correctValue:
        typeof q.correctValue === 'boolean'
          ? q.correctValue
          : typeof q.correct_answer === 'boolean'
          ? q.correct_answer
          : typeof q.isTrue === 'boolean'
          ? q.isTrue
          : q.reponse === true || q.reponse === 'VRAI' || q.reponse === 'true' || i % 2 === 0,
      explication: q.explication || q.explanation || ''
    };
  });

  const fiche3Correction =
    s3Candidate?.correction && typeof s3Candidate.correction === 'object'
      ? {
          steps: s3Candidate.correction.steps || s3Candidate.correction.explication || '',
          examples: Array.isArray(s3Candidate.correction.examples) ? s3Candidate.correction.examples : []
        }
      : { steps: '', examples: [] };

  const sections: NormalizedSection[] = [
    ...(fiche1Questions.length > 0
      ? [
          {
            id: 'sec_1',
            title: s1Candidate?.title || 'EXERCICE 1 : PROBLÈME MAJEUR & RÉDACTION (8 POINTS)',
            problem_statement: fiche1Statement,
            questions: fiche1Questions,
            correction: fiche1Correction
          }
        ]
      : []),
    ...(fiche2Questions.length > 0
      ? [
          {
            id: 'sec_2',
            title: s2Candidate?.title || 'EXERCICE 2 : QUESTIONNAIRE À CHOIX MULTIPLES — QCM (6 POINTS)',
            problem_statement: '',
            questions: fiche2Questions,
            correction: fiche2Correction
          }
        ]
      : []),
    ...(fiche3Questions.length > 0
      ? [
          {
            id: 'sec_3',
            title: s3Candidate?.title || 'EXERCICE 3 : VRAI OU FAUX (6 POINTS)',
            problem_statement: '',
            questions: fiche3Questions,
            correction: fiche3Correction
          }
        ]
      : [])
  ];

  const examHeader = {
    institution: source.institution || data?.institution || 'DKD School Numérique',
    sousTitre: source.sousTitre || source.subTitle || data?.sousTitre || "Évaluation Officielle d'Examen",
    duree: formattedDuree,
    durationSeconds: durationSec,
    matiere: discipline,
    mention: `Cette épreuve comporte ${sections.length} exercice${sections.length > 1 ? 's' : ''} structuré${sections.length > 1 ? 's' : ''}.`,
    calculatrice:
      source.calculatrice || data?.calculatrice || 'Tout modèle de calculatrice scientifique est autorisé.',
    baremeTotal: Number(source.baremeTotal || data?.baremeTotal) || 20
  };

  return { examHeader, sections, exercice1: rawEx1, exercice2: rawEx2, exercice3: rawEx3 };
}

function hashExamKey(sections: NormalizedSection[], matiere: string): string {
  const sig = `${matiere}|${sections.map((s) => s.questions.map((q) => q.texte.slice(0, 18)).join(',')).join('|')}`;
  let h = 2166136261;
  for (let i = 0; i < sig.length; i++) {
    h ^= sig.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `studycloud-devoir-draft-v1-${(h >>> 0).toString(36)}`;
}

export default function DevoirComplet({ data, title }: { data?: any; title?: string }) {
  // Mémoïsé : ne recalcule JAMAIS à chaque seconde du chronomètre !
  const activeData = useMemo(() => normalizeExamData(data, title), [data, title]);
  const { examHeader, sections } = activeData;
  const draftKey = useMemo(
    () => (sections.length > 0 ? hashExamKey(sections, examHeader.matiere) : ''),
    [sections, examHeader.matiere]
  );

  const totalPages = Math.max(1, sections.length);

  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'light' || saved === 'dark') return saved;
    }
    return 'dark';
  });
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [secondsLeft, setSecondsLeft] = useState<number>(() => examHeader.durationSeconds);
  const [isTimerRunning, setIsTimerRunning] = useState<boolean>(true);

  const [openAnswers, setOpenAnswers] = useState<Record<string, string[]>>({});
  const [choiceAnswers, setChoiceAnswers] = useState<Record<string, number>>({});
  const [booleanAnswers, setBooleanAnswers] = useState<Record<string, boolean>>({});
  const [draftSavedFlag, setDraftSavedFlag] = useState<boolean>(false);

  const [showConfirmModal, setShowConfirmModal] = useState<boolean>(false);
  const [showResetModal, setShowResetModal] = useState<boolean>(false);
  const [isGrading, setIsGrading] = useState<boolean>(false);
  const [isSubmitted, setIsSubmitted] = useState<boolean>(false);
  const [showCorrectionDetail, setShowCorrectionDetail] = useState<boolean>(false);
  const [gradingResult, setGradingResult] = useState<any>(null);
  const [showCertificateModal, setShowCertificateModal] = useState<boolean>(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [downloadedPdf, setDownloadedPdf] = useState(false);

  const activeFieldRef = useRef<{ qId: string; index: number } | null>(null);
  const isDarkUi = theme === 'dark';

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {}
      return next;
    });
  }, []);

  // Initialisation + restauration automatique du brouillon
  useEffect(() => {
    const initOpen: Record<string, string[]> = {};
    sections.forEach((sec) => {
      sec.questions.forEach((q) => {
        if (q.type === 'open') initOpen[q.id] = ['', '', ''];
      });
    });

    let restoredOpen = initOpen;
    let restoredChoice: Record<string, number> = {};
    let restoredBool: Record<string, boolean> = {};

    if (draftKey) {
      try {
        const raw = window.localStorage.getItem(draftKey);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed?.openAnswers && typeof parsed.openAnswers === 'object') {
            restoredOpen = { ...initOpen, ...parsed.openAnswers };
          }
          if (parsed?.choiceAnswers && typeof parsed.choiceAnswers === 'object') {
            restoredChoice = parsed.choiceAnswers;
          }
          if (parsed?.booleanAnswers && typeof parsed.booleanAnswers === 'object') {
            restoredBool = parsed.booleanAnswers;
          }
        }
      } catch {}
    }

    setOpenAnswers(restoredOpen);
    setChoiceAnswers(restoredChoice);
    setBooleanAnswers(restoredBool);
    setSecondsLeft(examHeader.durationSeconds);
    setIsTimerRunning(true);
    setIsSubmitted(false);
    setShowCorrectionDetail(false);
    setGradingResult(null);
    setShowCertificateModal(false);
    setShowConfirmModal(false);
    setShowResetModal(false);
    setCurrentPage(1);
  }, [activeData, draftKey]);

  // Sauvegarde automatique du brouillon d'examen
  useEffect(() => {
    if (!draftKey || isSubmitted || sections.length === 0) return;
    const hasAny =
      Object.keys(choiceAnswers).length > 0 ||
      Object.keys(booleanAnswers).length > 0 ||
      Object.values(openAnswers).some((arr) => arr.some((l) => l.trim().length > 0));
    if (!hasAny) return;
    const t = window.setTimeout(() => {
      try {
        window.localStorage.setItem(
          draftKey,
          JSON.stringify({ openAnswers, choiceAnswers, booleanAnswers })
        );
        setDraftSavedFlag(true);
        window.setTimeout(() => setDraftSavedFlag(false), 1600);
      } catch {}
    }, 550);
    return () => window.clearTimeout(t);
  }, [openAnswers, choiceAnswers, booleanAnswers, draftKey, isSubmitted, sections.length]);

  const calculateScores = useCallback(() => {
    let totalPointsEarned = 0;
    let totalPossible = 0;

    sections.forEach((sec) => {
      sec.questions.forEach((q) => {
        const maxPts = q.points || 1;
        totalPossible += maxPts;

        if (q.type === 'open') {
          const text = (openAnswers[q.id] || []).join(' ').trim();
          if (text.length >= 60) totalPointsEarned += maxPts;
          else if (text.length >= 25) totalPointsEarned += Math.round(maxPts * 0.6 * 2) / 2;
          else if (text.length > 5) totalPointsEarned += Math.round(maxPts * 0.3 * 2) / 2 || 0.5;
        } else if (q.type === 'multiple_choice') {
          if (choiceAnswers[q.id] === q.correctIndex) totalPointsEarned += maxPts;
        } else if (q.type === 'true_false') {
          if (booleanAnswers[q.id] === q.correctValue) totalPointsEarned += maxPts;
        }
      });
    });

    const scaled =
      totalPossible > 0 ? Math.round((totalPointsEarned / totalPossible) * 20 * 2) / 2 : 0;
    return {
      total: Math.min(20, Math.max(0, scaled)),
      earned: totalPointsEarned,
      possible: totalPossible
    };
  }, [sections, openAnswers, choiceAnswers, booleanAnswers]);

  const triggerGradeExam = useCallback(async () => {
    setIsGrading(true);
    setShowConfirmModal(false);
    setIsTimerRunning(false);

    const userName = localStorage.getItem('unifolder_user_name') || 'Étudiant DKD School Numérique';
    const userId = localStorage.getItem('unifolder_user_id') || 'default-user';

    try {
      const res = await gradeExamPaper({
        exam: activeData,
        answers: {
          openAnswers,
          choiceAnswers,
          booleanAnswers,
          answersP1: openAnswers,
          answersP2: choiceAnswers,
          answersP3: openAnswers,
          answersP4: booleanAnswers,
          ...choiceAnswers,
          ...booleanAnswers
        },
        userId,
        studentName: userName,
        sourceFileName: data?.sourceFileName || data?.fileName || examHeader.matiere,
        sourceFileId: data?.sourceFileId || data?.fileId || null,
        topic: examHeader.matiere
      });

      if (res && typeof res.scoreTotal === 'number') {
        setGradingResult(res);
      } else {
        throw new Error('Format de réponse non standard');
      }
    } catch (err) {
      console.warn('[Grade Exam Fallback]', err);
      const local = calculateScores();
      setGradingResult({
        scoreTotal: local.total,
        feedbackGlobal:
          local.total >= 16
            ? 'Excellente prestation académique ! Vos raisonnements sont rigoureux et bien articulés.'
            : 'Bonne participation. Reprenez attentivement les points clés du corrigé officiel pour progresser.',
        certificateInfo: {
          eligible: local.total >= 16,
          awarded: local.total >= 16,
          alreadyIssued: false,
          certificate:
            local.total >= 16
              ? {
                  topic: examHeader.matiere,
                  score: local.total,
                  max_score: 20,
                  certificate_code: `CERT-DKD-${new Date().getFullYear()}-${Math.random()
                    .toString(36)
                    .substring(2, 7)
                    .toUpperCase()}`,
                  student_name: userName,
                  issued_at: new Date().toISOString()
                }
              : null,
          message: local.total >= 16 ? 'Félicitations pour votre certificat !' : ''
        }
      });
    } finally {
      setIsGrading(false);
      setIsSubmitted(true);
      setShowCorrectionDetail(true);
    }
  }, [activeData, openAnswers, choiceAnswers, booleanAnswers, data, examHeader.matiere, calculateScores]);

  // Chronomètre dégressif
  useEffect(() => {
    if (!isTimerRunning || secondsLeft <= 0 || isSubmitted || sections.length === 0) return;
    const interval = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(interval);
          setIsTimerRunning(false);
          triggerGradeExam();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [isTimerRunning, secondsLeft, isSubmitted, sections.length, triggerGradeExam]);

  const formatTime = (totalSec: number) => {
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    if (hrs > 0) {
      return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  const updateOpenLine = (qId: string, index: number, val: string) => {
    setOpenAnswers((prev) => {
      const current = [...(prev[qId] || ['', '', ''])];
      current[index] = val;
      return { ...prev, [qId]: current };
    });
  };

  const addOpenLine = (qId: string) => {
    setOpenAnswers((prev) => {
      const current = [...(prev[qId] || ['', '', '']), ''];
      const idx = current.length - 1;
      setTimeout(() => {
        document.getElementById(`input-open-${qId}-${idx}`)?.focus();
      }, 40);
      return { ...prev, [qId]: current };
    });
  };

  const insertSymbol = useCallback(
    (sym: string) => {
      if (isSubmitted) return;
      const target = activeFieldRef.current;
      if (!target) return;
      const el = document.getElementById(`input-open-${target.qId}-${target.index}`) as HTMLInputElement | null;
      setOpenAnswers((prev) => {
        const lines = [...(prev[target.qId] || ['', '', ''])];
        const cur = lines[target.index] || '';
        const start = el?.selectionStart ?? cur.length;
        const end = el?.selectionEnd ?? cur.length;
        lines[target.index] = cur.slice(0, start) + sym + cur.slice(end);
        return { ...prev, [target.qId]: lines };
      });
      setTimeout(() => el?.focus(), 20);
    },
    [isSubmitted]
  );

  const confirmResetExam = useCallback(() => {
    const initOpen: Record<string, string[]> = {};
    sections.forEach((sec) => {
      sec.questions.forEach((q) => {
        if (q.type === 'open') initOpen[q.id] = ['', '', ''];
      });
    });
    setOpenAnswers(initOpen);
    setChoiceAnswers({});
    setBooleanAnswers({});
    setSecondsLeft(examHeader.durationSeconds);
    setIsTimerRunning(true);
    setIsSubmitted(false);
    setShowCorrectionDetail(false);
    setGradingResult(null);
    setShowCertificateModal(false);
    setShowResetModal(false);
    setCurrentPage(1);
    if (draftKey) {
      try {
        window.localStorage.removeItem(draftKey);
      } catch {}
    }
  }, [sections, examHeader.durationSeconds, draftKey]);

  const handleDownloadPdf = async () => {
    if (isExportingPdf) return;
    try {
      setIsExportingPdf(true);
      // Laisser le temps au document complet d'examen (exercices 1, 2, 3) de monter avec KaTeX
      await new Promise((r) => setTimeout(r, 110));
      const printableEl =
        document.getElementById('exam-printable-full-content') ||
        document.getElementById(`exam-sheet-page-${currentPage}`) ||
        document.querySelector('[id^="exam-sheet-page"]');

      if (printableEl) {
        await exportHtmlElementToPdf(
          printableEl as HTMLElement,
          title || examHeader.sousTitre || 'Devoir_Complet_Examen',
          { backgroundColor: isDarkUi ? '#0B0F1A' : '#ffffff' }
        );
        setDownloadedPdf(true);
        setTimeout(() => setDownloadedPdf(false), 2500);
        return;
      }

      await exportDevoirCompletPdf({
        title: title || examHeader.sousTitre || 'Devoir Complet Examen',
        discipline: examHeader.matiere,
        durationSeconds: examHeader.durationSeconds,
        sections: activeData.sections,
        openAnswers,
        choiceAnswers,
        booleanAnswers,
        gradingResult,
        isSubmitted
      });
      setDownloadedPdf(true);
      setTimeout(() => setDownloadedPdf(false), 2500);
    } catch (err) {
      console.error('Erreur export PDF examen:', err);
    } finally {
      setIsExportingPdf(false);
    }
  };

  // Compteurs d'avancement par exercice
  const sectionStats = useMemo(
    () =>
      sections.map((sec) => {
        const total = sec.questions.length;
        const answered = sec.questions.filter((q) => {
          if (q.type === 'open') return (openAnswers[q.id] || []).some((l) => l.trim().length > 0);
          if (q.type === 'multiple_choice') return choiceAnswers[q.id] !== undefined;
          return booleanAnswers[q.id] !== undefined;
        }).length;
        return { id: sec.id, answered, total };
      }),
    [sections, openAnswers, choiceAnswers, booleanAnswers]
  );

  const totalQuestionsAll = sectionStats.reduce((a, s) => a + s.total, 0);
  const totalAnsweredAll = sectionStats.reduce((a, s) => a + s.answered, 0);
  const totalUnansweredAll = totalQuestionsAll - totalAnsweredAll;

  const localScores = useMemo(() => calculateScores(), [calculateScores]);
  const finalScore = gradingResult?.scoreTotal ?? localScores.total;

  const effectiveCert: CertificateData | null = useMemo(() => {
    if (gradingResult?.certificateInfo?.certificate) return gradingResult.certificateInfo.certificate;
    if (finalScore >= 16) {
      return {
        topic: examHeader.matiere,
        score: finalScore,
        max_score: 20,
        certificate_code: `CERT-DKD-${new Date().getFullYear()}-${Math.random()
          .toString(36)
          .substring(2, 7)
          .toUpperCase()}`,
        student_name: localStorage.getItem('unifolder_user_name') || 'Étudiant DKD School Numérique',
        issued_at: new Date().toISOString()
      };
    }
    return null;
  }, [gradingResult, finalScore, examHeader.matiere]);

  const activeSection = sections[Math.min(currentPage - 1, sections.length - 1)] || sections[0];

  // États génération / vide
  if (!activeSection || sections.length === 0) {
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
            <h3 className="text-lg font-bold text-white">Composition du devoir complet d'examen...</h3>
            <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
              L'agent IA prépare votre sujet officiel complet (problème rédigé, QCM, Vrai/Faux et barème sur 20).
            </p>
          </div>
        </div>
      );
    }

    return (
      <div className="w-full h-full min-h-[420px] bg-[#0B0F1A] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-3xl bg-[#141824] border border-slate-700/80 p-8 text-center space-y-4 shadow-xl">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-slate-800 border border-slate-700 text-orange-400 flex items-center justify-center">
            <GraduationCap className="w-7 h-7" />
          </div>
          <h3 className="text-lg font-bold text-white">Devoir complet non disponible</h3>
          <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
            Aucune épreuve complète n'a encore été générée pour ce document.
          </p>
          <button
            type="button"
            onClick={() => {
              window.dispatchEvent(
                new CustomEvent('trigger-creation-generate', { detail: { type: 'devoir-complet' } })
              );
            }}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-sm font-semibold transition-all active:scale-95 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Générer le devoir complet</span>
          </button>
        </div>
      </div>
    );
  }

  const hasOpenInActive = activeSection.questions.some((q) => q.type === 'open');

  return (
    <div
      id="module-devoir-complet"
      data-theme={theme}
      className={`w-full min-h-screen relative overflow-x-hidden pb-28 transition-colors ${
        isDarkUi ? 'bg-[#0D1017]' : 'bg-stone-200'
      }`}
    >
      {/* BARRE D'OUTILS STICKY D'EXAMEN */}
      <div
        id="devoir-sticky-toolbar"
        className="sticky top-0 z-30 w-full bg-[#141824]/95 backdrop-blur-md text-slate-100 border-b border-slate-700/90 shadow-md px-3 sm:px-6 py-2.5 shrink-0 no-print"
      >
        <div className="max-w-4xl mx-auto space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            {/* Chronomètre & Brouillon */}
            <div className="flex items-center gap-2">
              <div
                className={`flex items-center gap-1.5 px-3 py-1 rounded-xl border font-mono font-bold text-xs sm:text-sm ${
                  secondsLeft < 300 && !isSubmitted
                    ? 'bg-rose-950/80 border-rose-500 text-rose-300 animate-pulse'
                    : 'bg-[#1B2131] border-slate-700 text-slate-100'
                }`}
              >
                <Clock className="w-3.5 h-3.5 text-orange-400" />
                <span>{formatTime(secondsLeft)}</span>
              </div>

              {!isSubmitted && (
                <button
                  id="btn-timer-toggle"
                  type="button"
                  onClick={() => setIsTimerRunning(!isTimerRunning)}
                  className="p-1.5 rounded-xl bg-[#1B2131] hover:bg-slate-700 border border-slate-700 text-slate-300 transition-colors cursor-pointer"
                  title={isTimerRunning ? 'Suspendre le chronomètre' : 'Reprendre le chronomètre'}
                >
                  {isTimerRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 text-emerald-400" />}
                </button>
              )}

              {draftSavedFlag && !isSubmitted && (
                <span className="hidden md:inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-400">
                  <Save className="w-3 h-3" />
                  Copie sauvée
                </span>
              )}
            </div>

            {/* Onglets d'exercices avec compteurs d'avancement */}
            <div className="flex items-center gap-1">
              <button
                id="btn-prev-page"
                type="button"
                disabled={currentPage === 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="p-1.5 rounded-xl bg-[#1B2131] hover:bg-slate-700 disabled:opacity-40 text-slate-200 transition-colors cursor-pointer"
                title="Exercice précédent"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <div className="flex items-center gap-1 bg-[#0B0F1A] p-1 rounded-xl border border-slate-700">
                {sectionStats.map((st, idx) => {
                  const pNum = idx + 1;
                  const isDone = st.answered === st.total && st.total > 0;
                  return (
                    <button
                      key={st.id}
                      id={`btn-page-tab-${pNum}`}
                      type="button"
                      onClick={() => setCurrentPage(pNum)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                        currentPage === pNum
                          ? 'bg-orange-500 text-white shadow-xs'
                          : 'text-slate-300 hover:text-white hover:bg-slate-800'
                      }`}
                    >
                      <span>Ex. {pNum}</span>
                      <span
                        className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                          currentPage === pNum
                            ? 'bg-white/20 text-white'
                            : isDone
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {st.answered}/{st.total}
                      </span>
                    </button>
                  );
                })}
              </div>

              <button
                id="btn-next-page"
                type="button"
                disabled={currentPage === totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="p-1.5 rounded-xl bg-[#1B2131] hover:bg-slate-700 disabled:opacity-40 text-slate-200 transition-colors cursor-pointer"
                title="Exercice suivant"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {/* Actions */}
            <div className="flex items-center gap-1.5">
              {!isSubmitted && (
                <button
                  id="btn-toolbar-submit-exam"
                  type="button"
                  disabled={isGrading}
                  onClick={() => setShowConfirmModal(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 active:scale-95 text-white text-xs font-bold transition-all cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Soumettre</span>
                </button>
              )}

              <button
                id="btn-download-exam-pdf"
                type="button"
                onClick={handleDownloadPdf}
                disabled={isExportingPdf}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#1B2131] hover:bg-slate-700 border border-slate-700 disabled:opacity-50 text-slate-200 text-xs font-semibold transition-colors cursor-pointer"
                title="Télécharger l'épreuve complète en PDF A4"
              >
                {downloadedPdf ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : isExportingPdf ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-400" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span className="hidden sm:inline">{downloadedPdf ? 'PDF prêt' : 'PDF'}</span>
              </button>

              <button
                type="button"
                onClick={toggleTheme}
                className="p-1.5 rounded-xl bg-[#1B2131] hover:bg-slate-700 border border-slate-700 text-amber-300 transition-colors cursor-pointer"
                title={isDarkUi ? 'Afficher en papier blanc' : 'Passer en mode sombre Studio'}
              >
                {isDarkUi ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5 text-sky-300" />}
              </button>

              <button
                id="btn-print-exam"
                type="button"
                onClick={() => window.print()}
                className="p-1.5 rounded-xl bg-[#1B2131] hover:bg-slate-700 border border-slate-700 text-slate-300 transition-colors cursor-pointer"
                title="Imprimer"
              >
                <Printer className="w-3.5 h-3.5" />
              </button>

              <button
                id="btn-reset-exam"
                type="button"
                onClick={() => setShowResetModal(true)}
                className="p-1.5 rounded-xl bg-[#1B2131] hover:bg-slate-700 border border-slate-700 text-slate-400 hover:text-rose-400 transition-colors cursor-pointer"
                title="Recommencer l'épreuve"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Barre de symboles scientifiques lorsque l'exercice actif contient des questions ouvertes */}
          {!isSubmitted && hasOpenInActive && (
            <div className="flex items-center gap-1 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mr-1 shrink-0">
                Symboles :
              </span>
              {MATH_SYMBOLS.map((sym) => (
                <button
                  key={sym}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => insertSymbol(sym)}
                  className="px-2 py-0.5 rounded-md border border-slate-700 bg-[#1B2131] text-slate-200 hover:border-orange-400 hover:text-orange-300 text-xs font-mono font-bold transition-colors shrink-0 cursor-pointer"
                >
                  {sym}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* BANNIÈRE DE RÉSULTAT & CERTIFICAT */}
      {isSubmitted && (
        <div className="max-w-3xl mx-auto px-4 sm:px-6 pt-6">
          <div
            id="exam-result-banner"
            className={`p-5 sm:p-6 rounded-2xl border shadow-lg flex flex-col gap-4 ${
              isDarkUi
                ? finalScore >= 16
                  ? 'bg-amber-500/15 border-amber-500/45 text-amber-100'
                  : 'bg-[#141824] border-slate-700 text-slate-100'
                : finalScore >= 16
                ? 'bg-gradient-to-r from-amber-50 via-white to-amber-50/80 border-amber-300 text-stone-900'
                : 'bg-white border-stone-300 text-stone-900'
            }`}
          >
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <div
                  className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${
                    finalScore >= 16
                      ? 'bg-gradient-to-br from-amber-400 to-amber-600 text-white'
                      : 'bg-emerald-600 text-white'
                  }`}
                >
                  {finalScore >= 16 ? <Sparkles className="w-6 h-6" /> : <Award className="w-6 h-6" />}
                </div>
                <div>
                  <h3 className="text-base sm:text-lg font-black font-serif">
                    {finalScore >= 16
                      ? `Félicitations ! Note d'Excellence : ${finalScore} / 20`
                      : `Épreuve Déposée • Note Globale : ${finalScore} / 20`}
                  </h3>
                  {gradingResult?.feedbackGlobal && (
                    <p className="text-xs italic mt-1 opacity-90 font-serif">
                      « {gradingResult.feedbackGlobal} »
                    </p>
                  )}
                  {gradingResult?.certificateInfo?.alreadyIssued && (
                    <p className="text-[11px] text-amber-400 font-medium mt-1">
                      Certificat officiel déjà délivré pour ce document.
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0 w-full sm:w-auto justify-end">
                {finalScore >= 16 && (
                  <button
                    id="btn-show-certificate"
                    type="button"
                    onClick={() => setShowCertificateModal(true)}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-stone-950 font-black text-xs sm:text-sm shadow-md transition-all cursor-pointer"
                  >
                    <Award className="w-4 h-4" />
                    <span>Certificat</span>
                  </button>
                )}

                <button
                  id="btn-toggle-correction-view"
                  type="button"
                  onClick={() => setShowCorrectionDetail(!showCorrectionDetail)}
                  className={`w-full sm:w-auto px-3.5 py-2 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                    isDarkUi
                      ? 'bg-[#1B2131] border-slate-600 text-slate-100 hover:bg-slate-700'
                      : 'bg-stone-900 border-stone-900 text-white hover:bg-stone-800'
                  }`}
                >
                  {showCorrectionDetail ? 'Masquer le corrigé' : 'Voir le corrigé'}
                </button>

                <button
                  id="btn-banner-download-exam-pdf"
                  type="button"
                  onClick={handleDownloadPdf}
                  disabled={isExportingPdf}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs shadow-md transition-all cursor-pointer disabled:opacity-50"
                >
                  {isExportingPdf ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                  <span>Copie PDF</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* FEUILLE D'EXAMEN ACTIVE */}
      <div className="max-w-3xl mx-auto px-3 sm:px-6 pt-6">
        <article
          id={`exam-sheet-page-${currentPage}`}
          className={`border rounded-2xl shadow-xl p-5 sm:p-9 md:p-11 space-y-7 min-h-[780px] h-auto flex flex-col justify-between overflow-visible transition-colors ${
            isDarkUi
              ? 'bg-[#141824] border-slate-700/80 text-slate-100'
              : 'bg-white border-stone-300 text-stone-900'
          }`}
        >
          {currentPage === 1 ? (
            <header
              className={`border-b-2 pb-3.5 space-y-2.5 ${
                isDarkUi ? 'border-slate-600' : 'border-stone-900'
              }`}
            >
              <div className="flex items-center justify-between gap-3 text-left">
                <div className="space-y-0.5">
                  <h2 className="font-serif font-black text-xs sm:text-sm tracking-wide uppercase">
                    {examHeader.institution}
                  </h2>
                  <p className={`text-[10px] sm:text-[11px] font-serif ${isDarkUi ? 'text-slate-400' : 'text-stone-600'}`}>
                    {examHeader.sousTitre} • {examHeader.duree}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <StudyCloudLogo />
                </div>
              </div>

              <div className="text-center py-0.5">
                <div
                  className={`inline-block border px-5 sm:px-8 py-1.5 rounded-lg ${
                    isDarkUi ? 'border-orange-500/50 bg-orange-500/10' : 'border-stone-900 bg-stone-50'
                  }`}
                >
                  <h1 className="text-sm sm:text-base md:text-lg font-serif font-black tracking-widest uppercase break-words">
                    {examHeader.matiere}
                  </h1>
                </div>
              </div>

              <div
                className={`text-center text-[10px] sm:text-[11px] font-serif ${
                  isDarkUi ? 'text-slate-400' : 'text-stone-600'
                }`}
              >
                <span>
                  {examHeader.calculatrice} • Barème officiel sur {examHeader.baremeTotal} points.
                </span>
              </div>
            </header>
          ) : (
            <header
              className={`border-b pb-2.5 flex items-center justify-between gap-3 text-left ${
                isDarkUi ? 'border-slate-700' : 'border-stone-300'
              }`}
            >
              <div>
                <span className="text-[10px] font-mono uppercase tracking-widest text-orange-400 font-bold block">
                  StudyCloud • {examHeader.matiere}
                </span>
                <span className="text-xs font-serif font-bold">
                  Exercice {currentPage} / {totalPages} • {examHeader.duree}
                </span>
              </div>
              <span
                className={`text-xs font-serif font-bold px-2.5 py-1 rounded-lg border ${
                  isDarkUi
                    ? 'bg-[#1B2131] border-slate-700 text-slate-200'
                    : 'bg-stone-100 border-stone-200 text-stone-700'
                }`}
              >
                Page {currentPage}/{totalPages}
              </span>
            </header>
          )}

          {/* Contenu de la section active */}
          <div className="flex-1 space-y-7 pt-1">
            <div id={`section-container-${activeSection.id}`} className="space-y-6">
              <div className={`border-b pb-2 ${isDarkUi ? 'border-slate-700' : 'border-stone-300'}`}>
                <div
                  className={`inline-block border px-3 py-1 rounded-lg text-xs sm:text-sm font-serif font-extrabold uppercase tracking-wider ${
                    isDarkUi ? 'border-orange-500/50 text-orange-300 bg-orange-500/10' : 'border-stone-900 text-stone-900'
                  }`}
                >
                  {activeSection.title}
                </div>
              </div>

              {activeSection.problem_statement && (
                <div
                  className={`p-4 sm:p-5 border-l-4 text-xs sm:text-sm font-serif leading-relaxed space-y-2 rounded-r-xl ${
                    isDarkUi
                      ? 'bg-[#1B2131] border-orange-500 text-slate-200'
                      : 'bg-stone-50 border-stone-800 text-stone-900'
                  }`}
                >
                  <span className="font-bold uppercase tracking-wider text-xs block">
                    Énoncé de la situation & données :
                  </span>
                  <div
                    className={`leading-relaxed break-words whitespace-pre-wrap font-sans text-xs sm:text-[13px] p-3.5 rounded-lg border ${
                      isDarkUi
                        ? 'bg-[#141824] border-slate-700 text-slate-200'
                        : 'bg-white border-stone-200 text-stone-800'
                    }`}
                  >
                    <MathText text={activeSection.problem_statement} />
                  </div>
                </div>
              )}

              {/* Questions */}
              <div className="space-y-6">
                {activeSection.questions.map((q) => (
                  <div key={q.id} id={`question-block-${q.id}`} className="space-y-3">
                    <div className="flex items-start gap-2.5 font-serif text-xs sm:text-sm leading-relaxed">
                      <span className="font-bold text-orange-400 shrink-0">{q.number}</span>
                      <div className="flex-1 min-w-0 space-y-1">
                        <MathText text={q.texte} className="font-medium break-words leading-relaxed" />
                        <span
                          className={`text-xs font-sans font-semibold ${
                            isDarkUi ? 'text-slate-400' : 'text-stone-500'
                          }`}
                        >
                          ({q.points} {q.points > 1 ? 'points' : 'point'})
                        </span>
                      </div>
                    </div>

                    {/* Vrai / Faux */}
                    {q.type === 'true_false' && (
                      <div className="pl-5 pt-1 space-y-2.5">
                        <div className="grid grid-cols-2 gap-3 max-w-xs">
                          {([true, false] as const).map((val) => {
                            const selected = booleanAnswers[q.id] === val;
                            return (
                              <button
                                key={String(val)}
                                type="button"
                                disabled={isSubmitted}
                                onClick={() => setBooleanAnswers((prev) => ({ ...prev, [q.id]: val }))}
                                className={`py-2 px-4 rounded-xl border-2 text-xs sm:text-sm font-bold transition-all ${
                                  selected
                                    ? val
                                      ? 'border-emerald-500 bg-emerald-600 text-white'
                                      : 'border-rose-500 bg-rose-600 text-white'
                                    : isDarkUi
                                    ? 'border-slate-700 bg-[#1B2131] hover:border-slate-500 text-slate-200'
                                    : 'border-stone-300 bg-stone-50 hover:bg-stone-100 text-stone-800'
                                } ${isSubmitted ? 'cursor-default opacity-90' : 'cursor-pointer'}`}
                              >
                                {val ? 'VRAI' : 'FAUX'}
                              </button>
                            );
                          })}
                        </div>

                        {showCorrectionDetail && (
                          <div
                            className={`mt-2 text-xs font-sans p-3 rounded-xl border leading-relaxed ${
                              isDarkUi
                                ? 'bg-emerald-500/10 border-emerald-500/35 text-slate-200'
                                : 'bg-emerald-50/70 border-emerald-300 text-stone-800'
                            }`}
                          >
                            <strong className="uppercase text-[11px] block mb-1">
                              Réponse attendue :{' '}
                              <span className={q.correctValue ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                                {q.correctValue ? 'VRAI' : 'FAUX'}
                              </span>
                            </strong>
                            {q.explication && <MathText text={q.explication} />}
                          </div>
                        )}
                      </div>
                    )}

                    {/* QCM */}
                    {q.type === 'multiple_choice' && (
                      <div className="space-y-2 pl-4 sm:pl-6">
                        {(q.options || []).map((opt, optIdx) => {
                          const isChecked = choiceAnswers[q.id] === optIdx;
                          const isCorrect = showCorrectionDetail && optIdx === q.correctIndex;
                          const isWrong = showCorrectionDetail && isChecked && optIdx !== q.correctIndex;

                          return (
                            <label
                              key={optIdx}
                              className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-colors text-xs sm:text-sm font-serif ${
                                isCorrect
                                  ? isDarkUi
                                    ? 'bg-emerald-500/15 border-emerald-500 text-emerald-100 font-semibold'
                                    : 'bg-emerald-50 border-emerald-400 text-emerald-950 font-semibold'
                                  : isWrong
                                  ? isDarkUi
                                    ? 'bg-rose-500/15 border-rose-500 text-rose-100'
                                    : 'bg-rose-50 border-rose-400 text-rose-900'
                                  : isChecked
                                  ? isDarkUi
                                    ? 'bg-orange-500/15 border-orange-500 text-white font-medium'
                                    : 'bg-stone-100 border-stone-900 text-stone-900 font-medium'
                                  : isDarkUi
                                  ? 'bg-[#1B2131] border-slate-700/80 hover:border-slate-500 text-slate-200'
                                  : 'bg-stone-50/50 border-stone-200 hover:bg-stone-100 text-stone-800'
                              }`}
                            >
                              <input
                                type="radio"
                                name={`mc-${q.id}`}
                                disabled={isSubmitted}
                                checked={isChecked}
                                onChange={() => setChoiceAnswers((prev) => ({ ...prev, [q.id]: optIdx }))}
                                className="mt-1 accent-orange-500 cursor-pointer"
                              />
                              <div className="flex-1 min-w-0">
                                <MathText text={opt} className="break-words leading-relaxed" />
                              </div>
                            </label>
                          );
                        })}

                        {showCorrectionDetail && q.explication && (
                          <div
                            className={`mt-1 p-3 border-l-3 rounded-r-lg text-xs font-sans leading-relaxed ${
                              isDarkUi
                                ? 'bg-[#1B2131] border-orange-400 text-slate-200'
                                : 'bg-stone-50 border-stone-700 text-stone-800'
                            }`}
                          >
                            <strong className="block text-[11px] uppercase tracking-wider mb-0.5 text-orange-400">
                              Justification :
                            </strong>
                            <MathText text={q.explication} />
                          </div>
                        )}
                      </div>
                    )}

                    {/* Question Ouverte */}
                    {q.type === 'open' && (
                      <div className="space-y-2.5 pl-2 sm:pl-4">
                        <div className="space-y-2 pl-1">
                          {(openAnswers[q.id] || ['', '', '']).map((lineText, lIdx) => {
                            const lines = openAnswers[q.id] || ['', '', ''];
                            const isLast = lIdx === lines.length - 1;
                            return (
                              <div key={lIdx} className="w-full flex items-center gap-2">
                                <input
                                  id={`input-open-${q.id}-${lIdx}`}
                                  type="text"
                                  value={lineText}
                                  disabled={isSubmitted}
                                  onFocus={() => {
                                    activeFieldRef.current = { qId: q.id, index: lIdx };
                                  }}
                                  onChange={(e) => updateOpenLine(q.id, lIdx, e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' && !isSubmitted) {
                                      e.preventDefault();
                                      if (lIdx < lines.length - 1) {
                                        document.getElementById(`input-open-${q.id}-${lIdx + 1}`)?.focus();
                                      } else {
                                        addOpenLine(q.id);
                                      }
                                    }
                                  }}
                                  placeholder={
                                    lIdx === 0 && lineText === ''
                                      ? 'Rédigez votre réponse ou démonstration ici...'
                                      : ''
                                  }
                                  className={`w-full bg-transparent border-b-2 border-dotted focus:border-blue-500 focus:border-solid focus:outline-hidden py-1.5 text-xs sm:text-sm font-serif tracking-wide placeholder:italic transition-colors ${
                                    isDarkUi
                                      ? 'border-slate-600 text-slate-100 placeholder:text-slate-500 disabled:text-slate-300'
                                      : 'border-stone-400 text-stone-900 placeholder:text-stone-400 disabled:text-stone-700'
                                  }`}
                                />
                                {isLast && !isSubmitted && (
                                  <button
                                    id={`btn-add-line-${q.id}`}
                                    type="button"
                                    onClick={() => addOpenLine(q.id)}
                                    className="w-6 h-6 rounded-full bg-blue-600 hover:bg-blue-500 active:scale-95 text-white flex items-center justify-center shrink-0 cursor-pointer ml-1"
                                    title="Ajouter une ligne"
                                  >
                                    <Plus className="w-4 h-4 stroke-[2.5]" />
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>

                        {showCorrectionDetail && q.sampleAnswer && (
                          <div
                            className={`mt-2.5 p-3.5 border-l-4 text-xs font-sans leading-relaxed rounded-r-xl space-y-1 ${
                              isDarkUi
                                ? 'bg-emerald-500/10 border-emerald-500 text-slate-200'
                                : 'bg-emerald-50/90 border-emerald-600 text-emerald-950'
                            }`}
                          >
                            <strong className="block text-[11px] uppercase tracking-wider text-emerald-400 font-bold">
                              Corrigé type :
                            </strong>
                            <MathText text={q.sampleAnswer} />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* Correction complète de la section */}
              {showCorrectionDetail &&
                activeSection.correction &&
                (activeSection.correction.steps || (activeSection.correction.examples?.length || 0) > 0) && (
                  <div
                    className={`mt-6 p-5 border-2 rounded-2xl space-y-4 ${
                      isDarkUi
                        ? 'bg-emerald-500/10 border-emerald-500/45 text-slate-100'
                        : 'bg-gradient-to-br from-emerald-50 via-teal-50/60 to-emerald-50/40 border-emerald-500/80 text-emerald-950'
                    }`}
                  >
                    <div className="flex items-center gap-2 border-b border-emerald-500/30 pb-2.5">
                      <Sparkles className="w-5 h-5 text-emerald-400 shrink-0" />
                      <h4 className="font-serif font-black text-xs sm:text-sm uppercase tracking-wide">
                        Corrigé Type — {activeSection.title}
                      </h4>
                    </div>

                    {activeSection.correction.steps && (
                      <div
                        className={`text-xs sm:text-sm font-sans leading-relaxed p-3.5 rounded-xl border break-words ${
                          isDarkUi
                            ? 'bg-[#141824] border-slate-700 text-slate-200'
                            : 'bg-white/85 border-emerald-200 text-emerald-950'
                        }`}
                      >
                        <MathText text={activeSection.correction.steps} />
                      </div>
                    )}

                    {Array.isArray(activeSection.correction.examples) &&
                      activeSection.correction.examples.length > 0 && (
                        <div className="space-y-2 pt-1">
                          <strong className="block text-xs uppercase tracking-wider font-bold text-emerald-400">
                            Applications concrètes :
                          </strong>
                          {activeSection.correction.examples.map((exText: string, exIdx: number) => (
                            <div
                              key={exIdx}
                              className={`p-3 border rounded-xl text-xs sm:text-sm leading-relaxed flex items-start gap-2.5 ${
                                isDarkUi
                                  ? 'bg-[#141824] border-slate-700 text-slate-200'
                                  : 'bg-white/90 border-emerald-300/80 text-emerald-950'
                              }`}
                            >
                              <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-emerald-600 text-white text-[10px] font-bold shrink-0 mt-0.5">
                                {exIdx + 1}
                              </span>
                              <div className="flex-1 min-w-0">
                                <MathText text={exText} />
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                  </div>
                )}
            </div>
          </div>

          <footer
            className={`border-t pt-4 text-center ${
              isDarkUi ? 'border-slate-700 text-slate-400' : 'border-stone-300 text-stone-800'
            }`}
          >
            <span className="text-xs sm:text-sm font-serif font-bold tracking-widest">
              {currentPage} / {totalPages}
            </span>
          </footer>
        </article>
      </div>

      {/* Navigation bas de page */}
      <div
        id="exam-bottom-actions"
        className="max-w-3xl mx-auto px-4 sm:px-6 pt-6 pb-4 flex flex-col items-center justify-center gap-3 text-center"
      >
        {!isSubmitted ? (
          <>
            <div className="flex items-center justify-center gap-3 flex-wrap">
              {currentPage > 1 && (
                <button
                  id="btn-bottom-prev-fiche"
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl font-bold text-xs sm:text-sm border transition-all cursor-pointer ${
                    isDarkUi
                      ? 'bg-[#141824] border-slate-700 text-slate-200 hover:bg-slate-800'
                      : 'bg-white border-stone-300 text-stone-800 hover:bg-stone-100'
                  }`}
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>Exercice précédent</span>
                </button>
              )}

              {currentPage < totalPages && (
                <button
                  id="btn-bottom-next-fiche"
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white font-bold text-xs sm:text-sm transition-all cursor-pointer shadow-md"
                >
                  <span>Passer à l'Exercice {currentPage + 1}</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              )}

              <button
                id="btn-submit-exam-paper"
                type="button"
                disabled={isGrading}
                onClick={() => setShowConfirmModal(true)}
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 active:scale-95 disabled:opacity-50 text-white font-bold text-xs sm:text-sm shadow-md cursor-pointer transition-all"
              >
                {isGrading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Correction par l'IA...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>Déposer ma copie ({totalAnsweredAll}/{totalQuestionsAll})</span>
                  </>
                )}
              </button>
            </div>

            <span className={`text-xs ${isDarkUi ? 'text-slate-400' : 'text-stone-600'}`}>
              Temps restant : <strong>{formatTime(secondsLeft)}</strong> • {totalAnsweredAll}/{totalQuestionsAll}{' '}
              questions complétées
            </span>
          </>
        ) : (
          <div className="text-center space-y-3">
            <span className="inline-flex items-center gap-2 text-xs sm:text-sm font-bold text-emerald-300 bg-emerald-500/15 border border-emerald-500/35 px-4 py-1.5 rounded-full">
              <Check className="w-4 h-4" />
              Copie d'examen déposée et corrigée avec succès.
            </span>

            {finalScore >= 16 && (
              <div>
                <button
                  id="btn-bottom-view-certificate"
                  type="button"
                  onClick={() => setShowCertificateModal(true)}
                  className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-stone-950 font-black text-sm shadow-lg transition-all cursor-pointer"
                >
                  <Award className="w-4 h-4" />
                  <span>Consulter votre Certificat d'Excellence</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Modale de confirmation avec bilan complet d'avancement */}
      {showConfirmModal && (
        <div
          id="confirm-submit-modal"
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            className={`rounded-2xl max-w-md w-full p-6 shadow-2xl border space-y-5 ${
              isDarkUi
                ? 'bg-[#141824] border-slate-700 text-slate-100'
                : 'bg-white border-stone-200 text-stone-900'
            }`}
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-400 flex items-center justify-center shrink-0">
                <AlertCircle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold">Déposer définitivement votre copie ?</h3>
                <span className={`text-xs ${isDarkUi ? 'text-slate-400' : 'text-stone-500'}`}>
                  Temps restant : {formatTime(secondsLeft)}
                </span>
              </div>
            </div>

            {/* Bilan par exercice */}
            <div className="space-y-1.5">
              {sectionStats.map((st, idx) => {
                const complete = st.answered === st.total;
                return (
                  <div
                    key={st.id}
                    className={`flex items-center justify-between px-3 py-2 rounded-xl border text-xs font-semibold ${
                      isDarkUi
                        ? 'bg-[#1B2131] border-slate-700/80'
                        : 'bg-stone-50 border-stone-200'
                    }`}
                  >
                    <span>Exercice {idx + 1}</span>
                    <div className="flex items-center gap-2">
                      <span className={complete ? 'text-emerald-400 font-bold' : 'text-amber-400 font-bold'}>
                        {st.answered} / {st.total} répondues
                      </span>
                      {!complete && (
                        <button
                          type="button"
                          onClick={() => {
                            setCurrentPage(idx + 1);
                            setShowConfirmModal(false);
                          }}
                          className="text-orange-400 hover:underline cursor-pointer"
                        >
                          Compléter
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {totalUnansweredAll > 0 && (
              <p className="text-xs text-amber-400 font-medium">
                Attention : {totalUnansweredAll} question{totalUnansweredAll > 1 ? 's' : ''} reste
                {totalUnansweredAll > 1 ? 'nt' : ''} sans réponse.
              </p>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                id="btn-cancel-modal"
                type="button"
                onClick={() => setShowConfirmModal(false)}
                className={`px-4 py-2 rounded-xl border text-xs sm:text-sm font-semibold cursor-pointer ${
                  isDarkUi
                    ? 'border-slate-700 text-slate-300 hover:bg-slate-800'
                    : 'border-stone-300 text-stone-700 hover:bg-stone-100'
                }`}
              >
                Continuer la rédaction
              </button>

              <button
                id="btn-confirm-modal"
                type="button"
                onClick={triggerGradeExam}
                className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 active:scale-95 text-white text-xs sm:text-sm font-bold cursor-pointer"
              >
                Soumettre la copie
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modale propre de réinitialisation */}
      {showResetModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div
            className={`rounded-2xl max-w-sm w-full p-6 border shadow-2xl space-y-4 ${
              isDarkUi
                ? 'bg-[#141824] border-slate-700 text-slate-100'
                : 'bg-white border-stone-200 text-stone-900'
            }`}
          >
            <h3 className="text-base font-bold">Recommencer l'épreuve à zéro ?</h3>
            <p className={`text-xs leading-relaxed ${isDarkUi ? 'text-slate-400' : 'text-stone-600'}`}>
              Toutes vos réponses (rédaction, QCM, Vrai/Faux) et le chronomètre seront réinitialisés.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowResetModal(false)}
                className={`px-3.5 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer ${
                  isDarkUi ? 'border-slate-700 text-slate-300' : 'border-stone-300 text-stone-700'
                }`}
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={confirmResetExam}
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
                Le jury examine vos démonstrations, vérifie vos réponses et calcule votre note sur 20 points.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* DOCUMENT D'EXAMEN COMPLET (EXERCICES 1, 2, 3) FIDÈLE AU THÈME UI — MONTÉ UNIQUEMENT PENDANT L'EXPORT PDF */}
      {isExportingPdf && (
        <div
          id="exam-printable-full-content"
          style={{
            position: 'fixed',
            left: '-99999px',
            top: 0,
            width: '860px',
            zIndex: -9999,
            pointerEvents: 'none',
            backgroundColor: isDarkUi ? '#0B0F1A' : '#ffffff'
          }}
          className={`p-8 space-y-7 ${
            isDarkUi ? 'bg-[#0B0F1A] text-slate-100' : 'bg-white text-stone-900'
          }`}
          aria-hidden="true"
        >
          <header
            data-pdf-block="true"
            className={`rounded-2xl p-6 border space-y-3 ${
              isDarkUi
                ? 'bg-[#141824] border-slate-700/80 text-slate-100'
                : 'bg-stone-50 border-stone-300 text-stone-900'
            }`}
          >
            <div className="flex items-center justify-between gap-3 text-left">
              <div className="space-y-0.5">
                <h2
                  className={`font-serif font-black text-sm tracking-wide uppercase ${
                    isDarkUi ? 'text-orange-400' : 'text-stone-900'
                  }`}
                >
                  {examHeader.institution}
                </h2>
                <p className={`text-xs font-serif ${isDarkUi ? 'text-slate-400' : 'text-stone-600'}`}>
                  {examHeader.sousTitre} • Durée : {examHeader.duree}
                </p>
              </div>
              <div className="text-right shrink-0">
                <StudyCloudLogo />
              </div>
            </div>

            <div className="text-center py-1">
              <div
                className={`inline-block border px-8 py-1.5 rounded-xl ${
                  isDarkUi
                    ? 'border-orange-500/40 bg-orange-500/10 text-white'
                    : 'border-stone-900 bg-white text-stone-900'
                }`}
              >
                <h1 className="text-base sm:text-lg font-serif font-black tracking-widest uppercase break-words">
                  {examHeader.matiere}
                </h1>
              </div>
            </div>

            {isSubmitted && gradingResult && (
              <div
                className={`mt-2 p-3.5 rounded-xl border text-center ${
                  isDarkUi
                    ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-200'
                    : 'bg-emerald-50 border-emerald-300 text-emerald-950'
                }`}
              >
                <span className="font-serif font-black text-sm block">
                  NOTE OBTENUE : {finalScore} / 20 POINTS
                </span>
                {gradingResult.feedbackGlobal && (
                  <p className={`text-xs font-serif italic mt-1 ${isDarkUi ? 'text-slate-300' : 'text-stone-700'}`}>
                    « {gradingResult.feedbackGlobal} »
                  </p>
                )}
              </div>
            )}
          </header>

          {sections.map((sec) => (
            <section
              key={sec.id}
              className={`rounded-2xl p-6 border space-y-5 ${
                isDarkUi
                  ? 'bg-[#141824] border-slate-700/80'
                  : 'bg-white border-stone-200'
              }`}
            >
              <div
                data-pdf-block="true"
                className={`border-b pb-3 ${isDarkUi ? 'border-slate-700/80' : 'border-stone-300'}`}
              >
                <div
                  className={`inline-block border px-3.5 py-1.5 rounded-xl text-sm font-serif font-extrabold uppercase tracking-wider ${
                    isDarkUi
                      ? 'border-orange-500/40 bg-orange-500/15 text-orange-300'
                      : 'border-stone-900 bg-stone-50 text-stone-900'
                  }`}
                >
                  {sec.title}
                </div>
              </div>

              {sec.problem_statement && (
                <div
                  data-pdf-block="true"
                  className={`p-4 border-l-4 rounded-r-xl space-y-2 ${
                    isDarkUi
                      ? 'bg-[#1B2131] border-orange-500 text-slate-200'
                      : 'bg-stone-50 border-stone-800 text-stone-900'
                  }`}
                >
                  <span
                    className={`font-bold uppercase tracking-wider text-xs block ${
                      isDarkUi ? 'text-orange-300' : 'text-stone-800'
                    }`}
                  >
                    Énoncé de la situation & données :
                  </span>
                  <div className="leading-relaxed text-xs sm:text-sm">
                    <MathText text={sec.problem_statement} />
                  </div>
                </div>
              )}

              <div className="space-y-5">
                {sec.questions.map((q, qIdx) => {
                  const qFeedback = gradingResult?.questionsFeedback?.[q.id];
                  return (
                    <div
                      key={q.id || qIdx}
                      data-pdf-block="true"
                      className={`rounded-xl p-4 border space-y-3 ${
                        isDarkUi
                          ? 'bg-[#0F1420] border-slate-700/70'
                          : 'bg-stone-50/60 border-stone-200'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex-1 min-w-0">
                          <span
                            className={`font-bold text-xs uppercase tracking-wide block mb-1 ${
                              isDarkUi ? 'text-orange-300' : 'text-stone-700'
                            }`}
                          >
                            Question {q.number || `${qIdx + 1}.`}
                          </span>
                          <div
                            className={`text-sm font-bold leading-relaxed ${
                              isDarkUi ? 'text-white' : 'text-stone-950'
                            }`}
                          >
                            <MathText text={q.texte} />
                          </div>
                        </div>
                        <span
                          className={`text-[11px] font-mono font-bold px-2.5 py-0.5 rounded-lg border shrink-0 ${
                            isDarkUi
                              ? 'text-orange-300 bg-orange-500/15 border-orange-500/30'
                              : 'text-stone-700 bg-white border-stone-300'
                          }`}
                        >
                          {qFeedback?.score !== undefined ? `${qFeedback.score} / ` : ''}
                          {q.points || 1} pt{(q.points || 1) > 1 ? 's' : ''}
                        </span>
                      </div>

                      {q.type === 'open' && (
                        <div className="space-y-2">
                          {(openAnswers[q.id] || []).filter((l) => l && l.trim()).length > 0 ? (
                            <div
                              className={`p-3 rounded-xl border text-xs font-mono space-y-1 ${
                                isDarkUi
                                  ? 'bg-[#141824] border-slate-700 text-slate-200'
                                  : 'bg-white border-stone-200 text-stone-800'
                              }`}
                            >
                              {(openAnswers[q.id] || [])
                                .filter((l) => l && l.trim())
                                .map((line, lIdx) => (
                                  <p key={lIdx} className="whitespace-pre-wrap">
                                    • {line}
                                  </p>
                                ))}
                            </div>
                          ) : (
                            <div
                              className={`p-2.5 rounded-xl border border-dashed text-[11px] italic ${
                                isDarkUi
                                  ? 'bg-[#141824]/60 border-slate-700 text-slate-500'
                                  : 'bg-white border-stone-300 text-stone-400'
                              }`}
                            >
                              [Espace de rédaction du candidat]
                            </div>
                          )}
                          {(isSubmitted || showCorrectionDetail) && q.sampleAnswer && (
                            <div
                              className={`p-3.5 rounded-xl border-l-4 text-xs space-y-1.5 ${
                                isDarkUi
                                  ? 'bg-emerald-500/10 border-emerald-500 text-emerald-100'
                                  : 'bg-emerald-50 border-emerald-600 text-emerald-950'
                              }`}
                            >
                              <strong
                                className={`block text-[10px] uppercase tracking-wider font-bold ${
                                  isDarkUi ? 'text-emerald-300' : 'text-emerald-800'
                                }`}
                              >
                                Corrigé officiel pas à pas :
                              </strong>
                              {qFeedback?.comment && (
                                <p className="italic opacity-90">{qFeedback.comment}</p>
                              )}
                              <MathText text={q.sampleAnswer} />
                            </div>
                          )}
                        </div>
                      )}

                      {q.type === 'multiple_choice' && (
                        <div className="space-y-2">
                          {(q.options || []).map((opt, optIdx) => {
                            const isChosen = choiceAnswers[q.id] === optIdx;
                            const isCorrect = q.correctIndex === optIdx;
                            let optCls = isDarkUi
                              ? 'bg-[#141824] border-slate-700/80 text-slate-200'
                              : 'bg-white border-stone-200 text-stone-700';
                            if (isSubmitted || showCorrectionDetail) {
                              if (isCorrect) {
                                optCls = isDarkUi
                                  ? 'bg-emerald-500/15 border-emerald-500/60 text-emerald-100 font-semibold'
                                  : 'bg-emerald-50 border-emerald-400 text-emerald-950 font-semibold';
                              } else if (isChosen) {
                                optCls = isDarkUi
                                  ? 'bg-rose-500/15 border-rose-500/60 text-rose-200 line-through'
                                  : 'bg-rose-50 border-rose-300 text-rose-950 line-through';
                              }
                            } else if (isChosen) {
                              optCls = isDarkUi
                                ? 'bg-blue-500/15 border-blue-500/60 text-blue-100 font-semibold'
                                : 'bg-blue-50 border-blue-400 text-blue-950 font-semibold';
                            }
                            return (
                              <div
                                key={optIdx}
                                className={`p-2.5 rounded-xl border text-xs flex items-center gap-2.5 ${optCls}`}
                              >
                                <span className="font-mono font-bold text-[11px] shrink-0">
                                  {isChosen ? '[X]' : '[ ]'} {String.fromCharCode(65 + optIdx)}.
                                </span>
                                <div className="flex-1 min-w-0">
                                  <MathText text={opt} inline={true} />
                                </div>
                              </div>
                            );
                          })}
                          {(isSubmitted || showCorrectionDetail) && q.explication && (
                            <div
                              className={`p-3 rounded-xl border-l-4 text-xs ${
                                isDarkUi
                                  ? 'bg-emerald-500/10 border-emerald-500 text-emerald-100'
                                  : 'bg-emerald-50 border-emerald-600 text-emerald-950'
                              }`}
                            >
                              <strong className="block text-[10px] uppercase tracking-wider font-bold mb-1">
                                Explication :
                              </strong>
                              <MathText text={q.explication} />
                            </div>
                          )}
                        </div>
                      )}

                      {q.type === 'true_false' && (
                        <div className="space-y-2 text-xs">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={isDarkUi ? 'text-slate-300' : 'text-stone-700'}>
                              Votre réponse :{' '}
                              <strong className={isDarkUi ? 'text-white' : 'text-stone-950'}>
                                {booleanAnswers[q.id] === true
                                  ? 'VRAI'
                                  : booleanAnswers[q.id] === false
                                  ? 'FAUX'
                                  : 'Non répondu'}
                              </strong>
                            </span>
                            {(isSubmitted || showCorrectionDetail) && (
                              <span
                                className={`px-2 py-0.5 rounded-md font-bold ${
                                  isDarkUi
                                    ? 'bg-emerald-500/20 text-emerald-300'
                                    : 'bg-emerald-100 text-emerald-800'
                                }`}
                              >
                                Attendu : {q.correctValue ? 'VRAI' : 'FAUX'}
                              </span>
                            )}
                          </div>
                          {(isSubmitted || showCorrectionDetail) && q.explication && (
                            <div
                              className={`p-3 rounded-xl border-l-4 ${
                                isDarkUi
                                  ? 'bg-emerald-500/10 border-emerald-500 text-emerald-100'
                                  : 'bg-emerald-50 border-emerald-600 text-emerald-950'
                              }`}
                            >
                              <MathText text={q.explication} />
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {(isSubmitted || showCorrectionDetail) &&
                sec.correction &&
                (sec.correction.steps || (sec.correction.examples && sec.correction.examples.length > 0)) && (
                  <div
                    data-pdf-block="true"
                    className={`p-4 rounded-xl border text-xs space-y-2 ${
                      isDarkUi
                        ? 'bg-[#1B2131] border-slate-700 text-slate-200'
                        : 'bg-sky-50 border-sky-200 text-sky-950'
                    }`}
                  >
                    <strong className="uppercase tracking-wider text-[11px] block">
                      Méthodologie & repères de correction :
                    </strong>
                    {sec.correction.steps && <MathText text={sec.correction.steps} />}
                    {Array.isArray(sec.correction.examples) && sec.correction.examples.length > 0 && (
                      <ul className="list-disc pl-4 space-y-1">
                        {sec.correction.examples.map((ex, i) => (
                          <li key={i}>
                            <MathText text={ex} inline />
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
            </section>
          ))}

          <footer
            className={`border-t pt-3 text-center text-xs font-serif ${
              isDarkUi ? 'border-slate-800 text-slate-400' : 'border-stone-300 text-stone-500'
            }`}
          >
            <span>Document officiel généré par StudyCloud • Plateforme d'Étude & d'Évaluation Certifiée</span>
          </footer>
        </div>
      )}

      {/* Certificat d'Excellence */}
      {showCertificateModal && effectiveCert && (
        <CertificatExcellence
          certificate={effectiveCert}
          onClose={() => setShowCertificateModal(false)}
        />
      )}
    </div>
  );
}
