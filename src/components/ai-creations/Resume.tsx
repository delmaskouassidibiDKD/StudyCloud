import { useState, useMemo, useCallback, useEffect } from 'react';
import {
  Copy,
  Check,
  Download,
  FileText,
  AlertTriangle,
  Lightbulb,
  Loader2,
  Printer,
  Sun,
  Moon,
  Search,
  X,
  Eye,
  EyeOff,
  RotateCcw,
  BookOpen,
  Sparkles,
  CheckCircle2
} from 'lucide-react';
import { exportResumePdf } from '../../utils/exportStudyPdf';
import { MathText } from '../MathText';
import {
  SummaryFormula,
  SummaryComparisonTable,
  SummaryTrapOrTip,
  SummaryPracticalExample,
  SummaryKeyDefinition
} from './types';
import { safeJsonParse } from '../../services/api';

const THEME_STORAGE_KEY = 'studycloud-creation-theme';

interface ResumeProps {
  data?: any;
  title?: string;
  sourceFileName?: string;
}

function cleanDisplayThemeTitle(titleCandidate: string, themeCandidate?: string): string {
  let cleaned = (titleCandidate || '').trim();
  cleaned = cleaned.replace(/^Fiche de R[ée]sum[ée]\s*:\s*/i, '');
  cleaned = cleaned.replace(/\.(?:pdf|docx|pptx|txt|xlsx|png|jpg|jpeg)\b/gi, '');
  cleaned = cleaned.replace(/\s*\(\d+\)/g, '');
  cleaned = cleaned.replace(/[_]/g, ' ');

  if (themeCandidate && typeof themeCandidate === 'string') {
    let cleanTheme = themeCandidate.trim();
    cleanTheme = cleanTheme.replace(/\.(?:pdf|docx|pptx|txt)\b/gi, '');
    cleanTheme = cleanTheme.replace(/\s*\(\d+\)/g, '');
    cleanTheme = cleanTheme.replace(/[_]/g, ' ');
    if (cleanTheme && cleanTheme.length > 3 && !/\b(?:pdf|docx)\b/i.test(cleanTheme)) {
      if (/^CH\s*[0-9IVXLCDM]+\s+/i.test(cleaned) || cleaned.length < 5) {
        return cleanTheme.charAt(0).toUpperCase() + cleanTheme.slice(1);
      }
    }
  }

  cleaned = cleaned.replace(/^CH(?:\s*[0-9IVXLCDM]+)?\s*[:\s\-–—]\s*/i, '');
  cleaned = cleaned.replace(/^CHAPITRE\s*[0-9IVXLCDM]+\s*[:\s\-–—]\s*/i, '');
  cleaned = cleaned.replace(/^TD\s*[0-9IVXLCDM]*\s*[:\s\-–—]\s*/i, '');
  cleaned = cleaned.replace(/\s+/g, ' ').trim();

  if (!cleaned || cleaned.length < 3) {
    return themeCandidate && themeCandidate.length > 3 && !/\.pdf/i.test(themeCandidate)
      ? themeCandidate
      : 'Fiche de Synthèse & Révision';
  }

  if (cleaned === cleaned.toUpperCase() && cleaned.length > 3) {
    cleaned = cleaned.toLowerCase().replace(/(?:^|\s)\S/g, (a) => a.toUpperCase());
  }

  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

function cleanOverviewText(text?: string): string {
  if (!text) return '';
  let cleaned = text;
  cleaned = cleaned.replace(
    /^L['’]étudiant\s+a\s+dit\s+["«][^"»]+["»]\s+et\s+le\s+système\s+me\s+demande\s+de\s+créer[^\n.—–—]*[—–—.:\n]*/i,
    ''
  );
  cleaned = cleaned.replace(
    /^L['’]étudiant\s+(?:souhaite|veut|demande|a\s+demandé)[^\n.—–—]*[—–—.:\n]*/i,
    ''
  );
  cleaned = cleaned.replace(
    /^(?:Le\s+système\s+me\s+demande\s+de\s+créer[^\n.—–—]*[—–—.:\n]*)/i,
    ''
  );
  return cleaned.trim();
}

function cleanFormulaLatex(latex?: any): string {
  if (!latex) return '';
  const str =
    typeof latex === 'string'
      ? latex
      : typeof latex === 'object' && latex.latex
      ? String(latex.latex)
      : String(latex);
  return str.replace(/(?<!\\)\$/g, '').trim();
}

function isFillerText(str?: string): boolean {
  if (!str) return true;
  return /^(?:application directe du cours|selon les lois fondamentales|d[eé]monstration par application des lois fondamentales|selon le cours|application du cours|n\/a)$/i.test(
    str.trim()
  );
}

function cleanMarkdown(md: string): string {
  if (!md) return '';
  let cleaned = md.replace(/(?:```|""")(?:json)?[\s\S]*?(?:```|""")/gi, '').trim();
  if (cleaned.startsWith('{') && cleaned.endsWith('}')) return '';
  if (
    cleaned.includes('"decision"') ||
    cleaned.includes('"creation_type"') ||
    cleaned.includes('"creation_data"')
  ) {
    cleaned = cleaned.replace(/\{[\s\S]*\}/g, '').trim();
  }
  cleaned = cleaned
    .replace(/^(?:```|""")[a-z0-9_-]*\s*/i, '')
    .replace(/(?:```|""")$/, '')
    .trim();
  if (/^json\s+/i.test(cleaned)) {
    cleaned = cleaned.replace(/^json\s+/i, '').trim();
  }
  return cleaned;
}

function extractStructuredSummary(input: any): any {
  if (!input) return {};

  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (
      trimmed.includes('{') ||
      trimmed.includes('"""json') ||
      trimmed.includes('```json') ||
      trimmed.includes('"decision"') ||
      trimmed.includes('"creation_data"') ||
      trimmed.includes('"key_definitions"') ||
      trimmed.includes('"formulas"')
    ) {
      const parsed = safeJsonParse(trimmed);
      if (parsed && typeof parsed === 'object') {
        return extractStructuredSummary(parsed);
      }
    }
    return input;
  }

  if (typeof input === 'object') {
    if (input.creation_data) {
      const cd =
        typeof input.creation_data === 'string'
          ? safeJsonParse(input.creation_data)
          : input.creation_data;
      if (cd && typeof cd === 'object') {
        return extractStructuredSummary(cd);
      }
    }

    if (input.summary && typeof input.summary === 'object') {
      return extractStructuredSummary(input.summary);
    }
    if (input.data && typeof input.data === 'object') {
      return extractStructuredSummary(input.data);
    }

    const stringCandidates = [input.content, input.response, input.text, input.markdown];
    for (const cand of stringCandidates) {
      if (typeof cand === 'string') {
        const trimmed = cand.trim();
        if (
          trimmed.includes('{') ||
          trimmed.includes('"""json') ||
          trimmed.includes('```json') ||
          trimmed.includes('"decision"') ||
          trimmed.includes('"creation_data"') ||
          trimmed.includes('"key_definitions"') ||
          trimmed.includes('"formulas"')
        ) {
          const parsed = safeJsonParse(trimmed);
          if (parsed && typeof parsed === 'object') {
            return extractStructuredSummary(parsed);
          }
        }
      }
    }

    return input;
  }

  return input;
}

export default function Resume({ data, title, sourceFileName }: ResumeProps) {
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'light' || saved === 'dark') return saved;
    }
    return 'dark';
  });
  const [copied, setCopied] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [forceLightForPdf, setForceLightForPdf] = useState(false);
  const [revealedAnswers, setRevealedAnswers] = useState<Record<number, boolean>>({});
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    setRevealedAnswers({});
    setSearchQuery('');
    setShowSearch(false);
  }, [data]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {}
      return next;
    });
  }, []);

  const toggleAnswer = useCallback((idx: number) => {
    setRevealedAnswers((prev) => ({ ...prev, [idx]: !prev[idx] }));
  }, []);

  const parsedSummary = useMemo(() => {
    const raw: any = extractStructuredSummary(data);

    let rawMarkdown: string =
      typeof raw?.markdown === 'string'
        ? raw.markdown
        : typeof raw?.text === 'string'
        ? raw.text
        : typeof raw?.content === 'string'
        ? raw.content
        : typeof data?.markdown === 'string'
        ? data.markdown
        : '';

    rawMarkdown = cleanMarkdown(rawMarkdown);

    const rawTitleCandidate =
      raw?.title ||
      data?.title ||
      title ||
      (sourceFileName ? String(sourceFileName).replace(/\.[^/.]+$/, '') : 'Fiche de Résumé');

    let safeTitle =
      typeof rawTitleCandidate === 'string'
        ? rawTitleCandidate
        : typeof rawTitleCandidate === 'object' && rawTitleCandidate?.title
        ? String(rawTitleCandidate.title)
        : 'Fiche de Résumé';

    safeTitle = safeTitle.replace(/^Fiche de R[ée]sum[ée]\s*:\s*/i, '').trim();

    let safeTheme = raw?.theme || raw?.domaine || data?.theme || safeTitle;
    safeTheme = typeof safeTheme === 'string' ? safeTheme : String(safeTheme || safeTitle);

    if (rawMarkdown) {
      const titleMatch = rawMarkdown.match(/^#\s*📑?\s*\[?([^\]\n]+)\]?/m);
      if (titleMatch && titleMatch[1]) {
        safeTitle = String(titleMatch[1] || '').replace(/^Fiche de R[ée]sum[ée]\s*:\s*/i, '').trim();
      }
      const themeMatch = rawMarkdown.match(/\((?:Domaine|Thème)\s*[:–—\-]?\s*([^\)]+)\)/i);
      if (themeMatch && themeMatch[1]) {
        safeTheme = themeMatch[1].trim();
      }
    }

    safeTitle = cleanDisplayThemeTitle(safeTitle, safeTheme);

    const rawOverview =
      raw?.overview ||
      (typeof raw?.summary === 'string' ? raw.summary : '') ||
      raw?.description ||
      '';
    let safeOverview = typeof rawOverview === 'string' ? rawOverview : '';
    safeOverview = cleanOverviewText(safeOverview);
    const isCompanion = /^(?:j'ai\s+con[çc]u|j'ai\s+cr[ée][ée]|voici\s+votre|✨|\*\(Le calcul)/i.test(
      safeOverview.trim()
    );
    if (isCompanion) safeOverview = '';

    // 1. Définitions
    const candidateDefs = Array.isArray(raw?.key_definitions)
      ? raw.key_definitions
      : Array.isArray(raw?.definitions)
      ? raw.definitions
      : Array.isArray(raw?.notions)
      ? raw.notions
      : Array.isArray(data?.key_definitions)
      ? data.key_definitions
      : Array.isArray(data?.definitions)
      ? data.definitions
      : [];

    const rawKeyDefs: SummaryKeyDefinition[] = [];
    candidateDefs.forEach((d: any) => {
      if (!d) return;
      if (typeof d === 'string') {
        const trimmed = d.replace(/^[-*•\d\.\s]+/, '').trim();
        if (!trimmed) return;
        const splitIdx = trimmed.search(/[:–—]/);
        if (splitIdx > 0) {
          rawKeyDefs.push({
            concept: trimmed.slice(0, splitIdx).replace(/^\*{1,2}|\*{1,2}$/g, '').trim() || 'Notion clé',
            definition: trimmed.slice(splitIdx + 1).trim(),
            objective: ''
          });
        } else {
          rawKeyDefs.push({ concept: 'Notion clé', definition: trimmed, objective: '' });
        }
      } else if (typeof d === 'object') {
        const concept =
          d.concept ?? d.term ?? d.notion ?? d.title ?? d.titre ?? d.name ?? d.key ?? 'Notion clé';
        const definition =
          d.definition ?? d.desc ?? d.description ?? d.explication ?? d.meaning ?? d.value ?? '';
        const objective = d.objective ?? d.application ?? d.objectif ?? d.utilite ?? '';
        rawKeyDefs.push({
          concept: typeof concept === 'string' ? concept : String(concept ?? 'Notion clé'),
          definition: typeof definition === 'string' ? definition : String(definition ?? ''),
          objective: typeof objective === 'string' ? objective : String(objective ?? '')
        });
      }
    });

    if (rawKeyDefs.length === 0 && rawMarkdown) {
      const defLines = rawMarkdown.match(
        /(?:^|\n)\s*[-*•]\s*\*{1,2}([^*:\n]+)\*{1,2}\s*[:–—\-]\s*([^\n]+)/g
      );
      if (defLines) {
        for (const line of defLines) {
          const m = line.match(/(?:^|\n)\s*[-*•]\s*\*{1,2}([^*:\n]+)\*{1,2}\s*[:–—\-]\s*([^\n]+)/);
          if (m && m[1].trim() && m[2].trim()) {
            rawKeyDefs.push({ concept: m[1].trim(), definition: m[2].trim(), objective: '' });
          }
        }
      }
    }

    // 2. Formules
    const rawFormulas = Array.isArray(raw?.formulas)
      ? raw.formulas
      : Array.isArray(data?.formulas)
      ? data.formulas
      : [];
    const formulas: SummaryFormula[] = rawFormulas.map((f: any, idx: number) => ({
      name: typeof f?.name === 'string' ? f.name : String(f?.nom || f?.title || `Formule ${idx + 1}`),
      latex: cleanFormulaLatex(f?.latex || f?.formula || ''),
      target_goal:
        typeof f?.target_goal === 'string'
          ? f.target_goal
          : typeof f?.when_to_use === 'string'
          ? f.when_to_use
          : undefined,
      when_to_use:
        typeof f?.when_to_use === 'string'
          ? f.when_to_use
          : typeof f?.target_goal === 'string'
          ? f.target_goal
          : undefined,
      variables:
        typeof f?.variables === 'string'
          ? f.variables
          : Array.isArray(f?.variables)
          ? f.variables.join(', ')
          : undefined,
      how_to_derive: isFillerText(f?.how_to_derive)
        ? undefined
        : typeof f?.how_to_derive === 'string'
        ? f.how_to_derive
        : undefined,
      demonstration_steps: Array.isArray(f?.demonstration_steps)
        ? f.demonstration_steps.map((s: any) => (typeof s === 'string' ? s : String(s?.text || s || '')))
        : undefined,
      exam_trap:
        typeof f?.exam_trap === 'string'
          ? f.exam_trap
          : typeof f?.trap === 'string'
          ? f.trap
          : undefined
    }));

    if (formulas.length === 0 && rawMarkdown) {
      const formulaRegex =
        /(?:####?\s*🔹?\s*([^\n$]+)\n+)?(?:\*\s*\*\*Formule\s*:\*\*\s*)?(\$\$[\s\S]*?\$\$)/g;
      for (const m of rawMarkdown.matchAll(formulaRegex)) {
        const detectedName = m[1] ? String(m[1]).replace(/^[\s#*🔹\-\d\.]+/g, '').trim() : '';
        const cleanLatex = cleanFormulaLatex(m[2].trim());
        if (cleanLatex && !formulas.some((f) => cleanFormulaLatex(f.latex) === cleanLatex)) {
          formulas.push({ name: detectedName || 'Formule Fondamentale', latex: cleanLatex });
        }
      }
    }

    // 3. Tableau comparatif
    let comparisonTable: SummaryComparisonTable | null = null;
    const rawTable = raw?.comparison_table || data?.comparison_table;
    if (rawTable && Array.isArray(rawTable.headers) && Array.isArray(rawTable.rows)) {
      comparisonTable = {
        headers: rawTable.headers.map((h: any) => (typeof h === 'string' ? h : String(h ?? ''))),
        rows: rawTable.rows.map((row: any) =>
          Array.isArray(row)
            ? row.map((cell: any) => (typeof cell === 'string' ? cell : String(cell ?? '')))
            : [String(row ?? '')]
        )
      };
    }

    if (!comparisonTable && rawMarkdown) {
      const tableLines = rawMarkdown
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.startsWith('|') && l.endsWith('|'));
      if (tableLines.length >= 3) {
        const headers = tableLines[0].split('|').map((c) => c.trim()).filter(Boolean);
        const rows = tableLines
          .slice(2)
          .map((r) => r.split('|').map((c) => c.trim()).filter(Boolean))
          .filter((row) => row.length > 0);
        if (headers.length > 0 && rows.length > 0) {
          comparisonTable = { headers, rows };
        }
      }
    }

    // 4. Pièges & Astuces
    const rawTraps = Array.isArray(raw?.traps_and_tips)
      ? raw.traps_and_tips
      : Array.isArray(data?.traps_and_tips)
      ? data.traps_and_tips
      : [];
    const trapsAndTips: SummaryTrapOrTip[] = rawTraps.map((tt: any) => ({
      type: tt?.type === 'trap' || /pi[èe]ge/i.test(tt?.type || tt?.title || '') ? 'trap' : 'tip',
      title: typeof tt?.title === 'string' ? tt.title : String(tt?.title || ''),
      content:
        typeof tt?.content === 'string'
          ? tt.content
          : String(tt?.content || tt?.description || tt?.text || '')
    }));

    if (trapsAndTips.length === 0 && rawMarkdown) {
      const calloutMatches = rawMarkdown.matchAll(
        />\s*(🚨|💡|\*\*PIÈGE|\*\*ASTUCE)[^\n]*(?:\n>[^\n]*)*/gi
      );
      for (const m of calloutMatches) {
        const block = m[0].replace(/^>\s*/gm, '').trim();
        if (/🚨|PI[ÈE]GE/i.test(block)) {
          trapsAndTips.push({
            type: 'trap',
            title: 'PIÈGE CLASSIQUE',
            content: block
              .replace(
                /^(?:🚨\s*)?(?:\*{1,2}PI[ÈE]GE(?:\s+CLASSIQUE)?\s*:\*{1,2}|\*{1,2}ATTENTION\s*:\*{1,2})\s*/i,
                ''
              )
              .trim()
          });
        } else if (/💡|ASTUCE|NB/i.test(block)) {
          trapsAndTips.push({
            type: 'tip',
            title: 'ASTUCE (NB)',
            content: block
              .replace(
                /^(?:💡\s*)?(?:\*{1,2}ASTUCE(?:\s*\(NB\))?\s*:\*{1,2}|\*{1,2}NB\s*:\*{1,2})\s*/i,
                ''
              )
              .trim()
          });
        }
      }
    }

    // 5. Exemple pratique
    let practicalExample: SummaryPracticalExample | null = null;
    const rawPe = raw?.practical_example || data?.practical_example;
    if (rawPe && typeof rawPe === 'object') {
      const statement =
        typeof rawPe.statement === 'string'
          ? rawPe.statement
          : String(rawPe.enonce || rawPe.statement || '');
      const rawSteps = Array.isArray(rawPe.resolution_steps)
        ? rawPe.resolution_steps
        : Array.isArray(rawPe.steps)
        ? rawPe.steps
        : [];
      const resolution_steps = rawSteps
        .map((s: any) => (typeof s === 'string' ? s : String(s?.text || s?.step || s || '')))
        .filter(Boolean);
      if (statement || resolution_steps.length > 0) {
        practicalExample = { statement, resolution_steps };
      }
    }

    const rawKeyPoints = (
      Array.isArray(raw?.keyPoints)
        ? raw.keyPoints
        : Array.isArray(raw?.key_points)
        ? raw.key_points
        : Array.isArray(data?.keyPoints)
        ? data.keyPoints
        : []
    ).map((kp: any) => (typeof kp === 'string' ? kp : String(kp || '')));

    const candidateSections =
      raw?.sections ||
      data?.sections ||
      raw?.piliers ||
      data?.piliers ||
      raw?.parts ||
      data?.parts ||
      null;

    const sections = Array.isArray(candidateSections)
      ? candidateSections.map((sec: any, idx: number) => ({
          number: sec.number || idx + 1,
          heading:
            typeof (sec.section_title || sec.sectionTitle || sec.heading || sec.title || sec.titre) ===
            'string'
              ? sec.section_title || sec.sectionTitle || sec.heading || sec.title || sec.titre
              : `Développement ${idx + 1}`,
          body:
            typeof (sec.content || sec.body || sec.texte) === 'string'
              ? sec.content || sec.body || sec.texte
              : String(sec.content || sec.body || sec.texte || ''),
          points: (Array.isArray(sec.points)
            ? sec.points
            : Array.isArray(sec.keyPoints)
            ? sec.keyPoints
            : Array.isArray(sec.key_takeaways)
            ? sec.key_takeaways
            : []
          ).map((p: any) => (typeof p === 'string' ? p : String(p || '')))
        }))
      : [];

    const rawActiveRecall = (
      Array.isArray(raw?.active_recall)
        ? raw.active_recall
        : Array.isArray(raw?.activeRecall)
        ? raw.activeRecall
        : Array.isArray(data?.active_recall)
        ? data.active_recall
        : Array.isArray(data?.activeRecall)
        ? data.activeRecall
        : []
    )
      .map((ar: any) => ({
        question: typeof ar?.question === 'string' ? ar.question : String(ar?.q || ar?.title || ''),
        answer:
          typeof ar?.answer === 'string'
            ? ar.answer
            : String(ar?.a || ar?.response || ar?.reponse || ar?.solution || '')
      }))
      .filter((ar: any) => ar.question && ar.question.trim().length > 0);

    const rawKeyTakeaways = (
      Array.isArray(raw?.key_takeaways)
        ? raw.key_takeaways
        : Array.isArray(raw?.keyTakeaways)
        ? raw.keyTakeaways
        : Array.isArray(data?.key_takeaways)
        ? data.key_takeaways
        : Array.isArray(data?.keyTakeaways)
        ? data.keyTakeaways
        : []
    )
      .map((kt: any) => (typeof kt === 'string' ? kt : String(kt || '')))
      .filter(Boolean);

    const hasData = Boolean(
      safeOverview ||
        rawKeyDefs.length > 0 ||
        formulas.length > 0 ||
        comparisonTable ||
        trapsAndTips.length > 0 ||
        practicalExample ||
        sections.length > 0 ||
        rawActiveRecall.length > 0 ||
        rawKeyPoints.length > 0 ||
        (rawMarkdown && rawMarkdown.length > 50)
    );

    return {
      hasData,
      title: safeTitle,
      theme: safeTheme,
      overview: safeOverview,
      keyDefinitions: rawKeyDefs,
      formulas,
      comparisonTable,
      trapsAndTips,
      practicalExample,
      activeRecall: rawActiveRecall,
      keyTakeaways: rawKeyTakeaways,
      keyPoints: rawKeyPoints,
      sections,
      markdown:
        rawMarkdown && rawMarkdown.length > 50 && !rawMarkdown.includes('```json')
          ? rawMarkdown
          : ''
    };
  }, [data, title, sourceFileName]);

  const keyTakeaways = useMemo(() => {
    if (parsedSummary.keyTakeaways.length > 0) return parsedSummary.keyTakeaways;
    if (parsedSummary.keyPoints.length > 0) return parsedSummary.keyPoints;
    const collected: string[] = [];
    for (const sec of parsedSummary.sections) {
      if (Array.isArray(sec.points)) {
        for (const p of sec.points) {
          if (p && !collected.includes(p)) collected.push(p);
        }
      }
    }
    if (collected.length > 0) return collected.slice(0, 5);
    return parsedSummary.trapsAndTips
      .map((t) => `${t.title ? `${t.title} : ` : ''}${t.content}`)
      .slice(0, 4);
  }, [parsedSummary]);

  // Sommaire dynamique des sections présentes
  const tocItems = useMemo(() => {
    const items: Array<{ id: string; label: string }> = [];
    if (parsedSummary.keyDefinitions.length > 0)
      items.push({ id: 'resume-sec-defs', label: `Définitions (${parsedSummary.keyDefinitions.length})` });
    if (parsedSummary.sections.length > 0)
      items.push({ id: 'resume-sec-cours', label: `Cours (${parsedSummary.sections.length})` });
    if (parsedSummary.comparisonTable)
      items.push({ id: 'resume-sec-table', label: 'Tableau' });
    if (parsedSummary.formulas.length > 0)
      items.push({ id: 'resume-sec-formulas', label: `Formules (${parsedSummary.formulas.length})` });
    if (parsedSummary.trapsAndTips.length > 0)
      items.push({ id: 'resume-sec-traps', label: 'Pièges & Astuces' });
    if (parsedSummary.practicalExample)
      items.push({ id: 'resume-sec-example', label: 'Exemple résolu' });
    if (parsedSummary.activeRecall.length > 0)
      items.push({ id: 'resume-sec-recall', label: `Auto-évaluation (${parsedSummary.activeRecall.length})` });
    if (keyTakeaways.length > 0)
      items.push({ id: 'resume-sec-takeaways', label: 'À retenir' });
    return items;
  }, [parsedSummary, keyTakeaways.length]);

  const fullText = useMemo(() => {
    if (!parsedSummary.hasData) return '';
    let out = `${parsedSummary.title.toUpperCase()}\n`;
    if (parsedSummary.theme) out += `Thème : ${parsedSummary.theme}\n\n`;
    if (parsedSummary.overview) out += `${parsedSummary.overview}\n\n`;

    if (parsedSummary.keyDefinitions.length > 0) {
      out += `I. DÉFINITIONS & NOTIONS CLÉS :\n`;
      parsedSummary.keyDefinitions.forEach((kd) => {
        out += `• ${String(kd.concept || '').replace(/[:\s]+$/, '')} : ${String(kd.definition || '').replace(/^[:\s]+/, '')}\n`;
      });
      out += `\n`;
    }

    if (parsedSummary.sections.length > 0) {
      parsedSummary.sections.forEach((sec) => {
        out += `--- ${sec.number}. ${sec.heading} ---\n${sec.body}\n`;
        if (sec.points?.length) out += sec.points.map((p: string) => `  • ${p}`).join('\n') + '\n';
        out += `\n`;
      });
    }

    if (parsedSummary.formulas.length > 0) {
      out += `FORMULAIRE :\n`;
      parsedSummary.formulas.forEach((f, idx) => {
        out += `[${idx + 1}] ${f.name} : ${f.latex}\n`;
        if (f.variables) out += `   Variables : ${f.variables}\n`;
      });
      out += `\n`;
    }

    if (parsedSummary.trapsAndTips.length > 0) {
      out += `PIÈGES & ASTUCES :\n`;
      parsedSummary.trapsAndTips.forEach((tt) => {
        out += `• ${tt.title ? `${tt.title} : ` : ''}${tt.content}\n`;
      });
      out += `\n`;
    }

    if (keyTakeaways.length > 0) {
      out += `À RETENIR :\n${keyTakeaways.map((k) => `✓ ${k}`).join('\n')}\n`;
    }
    return out;
  }, [parsedSummary, keyTakeaways]);

  const handleCopy = useCallback(() => {
    if (!fullText) return;
    navigator.clipboard.writeText(fullText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, [fullText]);

  const isDarkUi = theme === 'dark';
  const isDarkCard = isDarkUi && !forceLightForPdf;

  const handleDownload = async () => {
    if (!parsedSummary.hasData || isExportingPdf) return;
    const prevSearch = searchQuery;
    const prevRevealed = { ...revealedAnswers };
    try {
      setIsExportingPdf(true);
      if (prevSearch) setSearchQuery('');
      // Révéler toutes les réponses du rappel actif pour un PDF 100 % complet
      if (parsedSummary.activeRecall.length > 0) {
        const allOpen: Record<number, boolean> = {};
        parsedSummary.activeRecall.forEach((_, idx) => {
          allOpen[idx] = true;
        });
        setRevealedAnswers(allOpen);
      }
      await new Promise((r) => setTimeout(r, 80));
      const contentEl = document.getElementById('resume-document-content');
      await exportResumePdf(parsedSummary, contentEl);
      setDownloaded(true);
      setTimeout(() => setDownloaded(false), 2500);
    } catch (err) {
      console.error('Erreur export PDF résumé:', err);
    } finally {
      if (prevSearch) setSearchQuery(prevSearch);
      setRevealedAnswers(prevRevealed);
      setIsExportingPdf(false);
    }
  };

  const allRecallRevealed =
    parsedSummary.activeRecall.length > 0 &&
    parsedSummary.activeRecall.every((_, idx) => Boolean(revealedAnswers[idx]));

  const toggleAllRecall = useCallback(() => {
    if (allRecallRevealed) {
      setRevealedAnswers({});
    } else {
      const next: Record<number, boolean> = {};
      parsedSummary.activeRecall.forEach((_, idx) => {
        next[idx] = true;
      });
      setRevealedAnswers(next);
    }
  }, [allRecallRevealed, parsedSummary.activeRecall]);

  const qLower = searchQuery.trim().toLowerCase();
  const matchesQuery = useCallback(
    (txt?: string) => !qLower || (txt || '').toLowerCase().includes(qLower),
    [qLower]
  );

  // États génération / vide
  if (!parsedSummary.hasData) {
    const isGenerating = Boolean(
      data?.status === 'generating' ||
        data?.status === 'queued' ||
        data?.content?.status === 'generating' ||
        data?.content?.status === 'queued'
    );

    if (isGenerating) {
      return (
        <div id="module-resume" className="w-full max-w-4xl mx-auto p-4 sm:p-6 md:p-8">
          <div className="w-full bg-[#141824] rounded-3xl p-8 sm:p-12 shadow-xl border border-orange-500/35 text-center space-y-4 animate-pulse">
            <div className="w-16 h-16 rounded-2xl bg-orange-500/15 border border-orange-500/35 text-orange-400 flex items-center justify-center mx-auto">
              <RotateCcw className="w-8 h-8 animate-spin" />
            </div>
            <h3 className="text-lg sm:text-xl font-bold text-white">
              Rédaction de votre fiche de synthèse...
            </h3>
            <p className="text-xs sm:text-sm text-slate-400 max-w-md mx-auto leading-relaxed">
              L'agent IA extrait les définitions, formules, tableaux comparatifs et questions d'auto-évaluation.
            </p>
          </div>
        </div>
      );
    }

    return (
      <div id="module-resume" className="w-full max-w-4xl mx-auto p-4 sm:p-6 md:p-8">
        <div
          id="resume-empty-card"
          className="w-full bg-[#141824] rounded-3xl p-8 sm:p-12 shadow-xl border border-slate-700/80 text-center space-y-5"
        >
          <div className="w-14 h-14 rounded-2xl bg-purple-500/15 border border-purple-500/35 text-purple-400 flex items-center justify-center mx-auto">
            <FileText className="w-7 h-7" />
          </div>
          <div className="space-y-1.5 max-w-md mx-auto">
            <h3 className="text-lg sm:text-xl font-bold text-white">Fiche de Résumé non disponible</h3>
            <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
              Aucune fiche de synthèse n'a encore été générée pour ce document.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              window.dispatchEvent(
                new CustomEvent('trigger-creation-generate', { detail: { type: 'resume' } })
              );
            }}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-sm font-semibold transition-all active:scale-95 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Générer la fiche de résumé</span>
          </button>
        </div>
      </div>
    );
  }

  let secIndex = 0;
  const nextSecNum = () => {
    secIndex += 1;
    return secIndex;
  };

  return (
    <div
      id="module-resume"
      data-theme={theme}
      className={`w-full min-h-full flex flex-col font-sans transition-colors ${
        isDarkUi ? 'bg-[#0D1017]' : 'bg-slate-100'
      }`}
    >
      {/* Barre supérieure sticky Studio */}
      <div
        id="resume-sticky-actions"
        className={`sticky top-0 z-30 w-full px-3 sm:px-6 py-2.5 backdrop-blur-md border-b shadow-sm shrink-0 no-print ${
          isDarkUi
            ? 'bg-[#141824]/95 border-slate-700/90 text-slate-100'
            : 'bg-white/95 border-stone-200 text-stone-800'
        }`}
      >
        <div className="max-w-4xl mx-auto space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs sm:text-sm font-bold min-w-0">
              <BookOpen className="w-4 h-4 text-purple-400 shrink-0" />
              <span className="truncate max-w-[180px] sm:max-w-xs">{parsedSummary.title}</span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setShowSearch((s) => !s)}
                className={`p-1.5 rounded-xl border transition-colors cursor-pointer ${
                  showSearch || searchQuery
                    ? 'bg-orange-500/20 border-orange-500/40 text-orange-300'
                    : isDarkUi
                    ? 'bg-[#1B2131] border-slate-700 text-slate-300 hover:text-white'
                    : 'bg-white border-stone-300 text-stone-700 hover:bg-stone-50'
                }`}
                title="Filtrer dans la fiche"
              >
                <Search className="w-3.5 h-3.5" />
              </button>

              <button
                id="btn-copy-resume"
                type="button"
                onClick={handleCopy}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-semibold transition-all active:scale-95 cursor-pointer ${
                  isDarkUi
                    ? 'bg-[#1B2131] border-slate-700 hover:bg-slate-700 text-slate-200'
                    : 'bg-white border-stone-300 hover:bg-stone-50 text-stone-800'
                }`}
                title="Copier le texte intégral"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-emerald-400 font-bold">Copié</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Copier</span>
                  </>
                )}
              </button>

              <button
                id="btn-print-resume"
                type="button"
                onClick={() => window.print()}
                className={`p-1.5 rounded-xl border transition-colors cursor-pointer ${
                  isDarkUi
                    ? 'bg-[#1B2131] border-slate-700 hover:bg-slate-700 text-slate-300'
                    : 'bg-white border-stone-300 hover:bg-stone-50 text-stone-700'
                }`}
                title="Imprimer"
              >
                <Printer className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={toggleTheme}
                className={`p-1.5 rounded-xl border transition-colors cursor-pointer ${
                  isDarkUi
                    ? 'bg-[#1B2131] border-slate-700 text-amber-300 hover:border-slate-500'
                    : 'bg-white border-stone-300 text-indigo-600 hover:bg-stone-50'
                }`}
                title={isDarkUi ? 'Passer en mode clair papier' : 'Passer en mode sombre Studio'}
              >
                {isDarkUi ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              </button>

              <button
                id="btn-download-resume"
                type="button"
                onClick={handleDownload}
                disabled={isExportingPdf}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white text-xs font-bold transition-all active:scale-95 cursor-pointer"
                title="Télécharger la fiche en PDF A4 propre"
              >
                {downloaded ? (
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
            </div>
          </div>

          {/* Barre de recherche interne */}
          {showSearch && (
            <div
              className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border ${
                isDarkUi
                  ? 'bg-[#0B0F1A] border-slate-700 text-white'
                  : 'bg-stone-50 border-stone-300 text-stone-900'
              }`}
            >
              <Search className="w-3.5 h-3.5 text-orange-400 shrink-0" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filtrer les notions, formules, pièges..."
                autoFocus
                className="flex-1 bg-transparent text-xs outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}

          {/* Sommaire rapide cliquable */}
          {tocItems.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {tocItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    document.getElementById(item.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }}
                  className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer ${
                    isDarkUi
                      ? 'bg-[#1B2131] border-slate-700/80 text-slate-300 hover:border-purple-400 hover:text-white'
                      : 'bg-stone-100 border-stone-200 text-stone-700 hover:bg-purple-50 hover:border-purple-300 hover:text-purple-900'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Corps principal de la Fiche */}
      <div className="flex-1 w-full px-2 sm:px-6 md:px-10 py-6 sm:py-8 flex justify-center print:bg-white print:p-0">
        <article
          id="resume-document-content"
          className={`w-full max-w-4xl shadow-xl border rounded-2xl sm:rounded-3xl p-5 sm:p-9 md:p-12 space-y-7 sm:space-y-8 print:shadow-none print:border-none print:p-0 print:max-w-none print:rounded-none font-sans transition-colors ${
            isDarkCard
              ? 'bg-[#141824] border-slate-700/80 text-slate-100'
              : 'bg-white border-stone-200/90 text-stone-900'
          }`}
        >
          {/* En-tête élégant */}
          <header
            className={`w-full flex flex-col items-center justify-center text-center pb-5 border-b ${
              isDarkCard ? 'border-slate-700/80' : 'border-stone-200'
            }`}
          >
            <div
              className={`inline-flex items-center justify-center gap-2 px-5 sm:px-7 py-2 sm:py-2.5 rounded-2xl border-2 max-w-2xl ${
                isDarkCard
                  ? 'border-purple-500/40 bg-purple-500/15 text-purple-200'
                  : 'border-purple-200 bg-purple-50/70 text-[#581c87]'
              }`}
            >
              <Sparkles className="w-4 h-4 shrink-0 text-purple-400" />
              <h1 className="text-base sm:text-xl font-black tracking-tight leading-snug">
                <MathText text={parsedSummary.title} inline={true} />
              </h1>
            </div>
            {parsedSummary.theme &&
              parsedSummary.theme !== parsedSummary.title &&
              !/\.(?:pdf|docx|txt)/i.test(parsedSummary.theme) && (
                <p
                  className={`text-xs sm:text-sm font-semibold mt-2 ${
                    isDarkCard ? 'text-slate-400' : 'text-stone-500'
                  }`}
                >
                  <MathText text={parsedSummary.theme} inline={true} />
                </p>
              )}
          </header>

          {/* Vue d'ensemble */}
          {parsedSummary.overview && matchesQuery(parsedSummary.overview) && (
            <div
              className={`text-sm sm:text-base leading-relaxed border-l-4 pl-4 py-1 rounded-r-lg ${
                isDarkCard
                  ? 'border-purple-500 bg-purple-500/10 text-slate-200'
                  : 'border-purple-400 bg-purple-50/40 text-stone-700'
              }`}
            >
              <MathText text={parsedSummary.overview} />
            </div>
          )}

          {/* 1. Définitions */}
          {parsedSummary.keyDefinitions.length > 0 && (
            <section id="resume-sec-defs" className="space-y-3.5 pt-1 scroll-mt-28">
              <h2
                className={`text-base sm:text-lg font-extrabold flex items-baseline gap-2 ${
                  isDarkCard ? 'text-purple-300' : 'text-[#581c87]'
                }`}
              >
                <span>{nextSecNum()}.</span>
                <span>Définitions & Notions clés</span>
              </h2>

              <div className="space-y-3">
                {parsedSummary.keyDefinitions
                  .filter((kd) => matchesQuery(`${kd.concept} ${kd.definition} ${kd.objective || ''}`))
                  .map((kd, kidx) => {
                    const cleanConcept = String(kd.concept || 'Notion clé').replace(/[:\s]+$/, '').trim();
                    const cleanDef = String(kd.definition || '').replace(/^[:\s]+/, '').trim();
                    return (
                      <div
                        key={kidx}
                        className={`rounded-xl p-4 border space-y-1 ${
                          isDarkCard
                            ? 'bg-[#1B2131] border-slate-700/75'
                            : 'bg-stone-50/70 border-stone-200/80'
                        }`}
                      >
                        <h3
                          className={`text-sm sm:text-base font-bold ${
                            isDarkCard ? 'text-purple-300' : 'text-[#6b21a8]'
                          }`}
                        >
                          <MathText text={cleanConcept} inline={true} />
                        </h3>
                        <p
                          className={`text-sm sm:text-base leading-relaxed ${
                            isDarkCard ? 'text-slate-200' : 'text-stone-700'
                          }`}
                        >
                          <MathText text={cleanDef} />
                        </p>
                        {kd.objective && (
                          <p
                            className={`text-xs italic pt-0.5 ${
                              isDarkCard ? 'text-slate-400' : 'text-stone-500'
                            }`}
                          >
                            Objectif : <MathText text={kd.objective} inline={true} />
                          </p>
                        )}
                      </div>
                    );
                  })}
              </div>
            </section>
          )}

          {/* 2. Développements du cours */}
          {parsedSummary.sections.length > 0 && (
            <div id="resume-sec-cours" className="space-y-6 scroll-mt-28">
              {parsedSummary.sections
                .filter((sec) => matchesQuery(`${sec.heading} ${sec.body} ${(sec.points || []).join(' ')}`))
                .map((sec, sidx) => {
                  const headingText = String(sec.heading || `Développement ${sidx + 1}`)
                    .replace(/^\s*\d+[\.\-\)]\s*/, '')
                    .trim();
                  return (
                    <section key={sidx} className="space-y-2.5 pt-1">
                      <h2
                        className={`text-base sm:text-lg font-extrabold flex items-baseline gap-2 ${
                          isDarkCard ? 'text-purple-300' : 'text-[#581c87]'
                        }`}
                      >
                        <span>{nextSecNum()}.</span>
                        <span>
                          <MathText text={headingText} inline={true} />
                        </span>
                      </h2>

                      {sec.body && (
                        <div
                          className={`text-sm sm:text-base leading-relaxed whitespace-pre-line pl-0.5 ${
                            isDarkCard ? 'text-slate-200' : 'text-stone-700'
                          }`}
                        >
                          <MathText text={sec.body} />
                        </div>
                      )}

                      {sec.points && sec.points.length > 0 && (
                        <ul className="space-y-1.5 pt-1 pl-1">
                          {sec.points.map((pt: string, pidx: number) => (
                            <li
                              key={pidx}
                              className={`flex items-start gap-2.5 text-sm sm:text-base leading-relaxed ${
                                isDarkCard ? 'text-slate-200' : 'text-stone-800'
                              }`}
                            >
                              <span className="text-orange-400 font-bold shrink-0 mt-0.5">•</span>
                              <div className="flex-1">
                                <MathText text={pt} inline={true} />
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>
                  );
                })}
            </div>
          )}

          {/* 3. Tableau comparatif */}
          {parsedSummary.comparisonTable && (
            <section id="resume-sec-table" className="space-y-3 pt-1 scroll-mt-28">
              <h2
                className={`text-base sm:text-lg font-extrabold flex items-baseline gap-2 ${
                  isDarkCard ? 'text-purple-300' : 'text-[#581c87]'
                }`}
              >
                <span>{nextSecNum()}.</span>
                <span>Tableau synthétique comparatif</span>
              </h2>

              <div
                className={`w-full overflow-x-auto rounded-xl border print:overflow-visible ${
                  isDarkCard ? 'border-emerald-500/35' : 'border-emerald-200'
                }`}
              >
                <table className="w-full text-left border-collapse text-xs sm:text-sm">
                  <thead>
                    <tr
                      className={
                        isDarkCard
                          ? 'bg-emerald-500/20 text-emerald-200'
                          : 'bg-[#cbf3e4] text-[#065f46]'
                      }
                    >
                      {parsedSummary.comparisonTable.headers.map((h, hidx) => (
                        <th key={hidx} className="py-2.5 px-3.5 font-bold text-xs sm:text-sm">
                          <MathText text={h} inline={true} />
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className={isDarkCard ? 'divide-y divide-slate-700/70' : 'divide-y divide-emerald-100'}>
                    {parsedSummary.comparisonTable.rows.map((row, ridx) => (
                      <tr
                        key={ridx}
                        className={
                          isDarkCard
                            ? ridx % 2 === 1
                              ? 'bg-[#1B2131]'
                              : 'bg-[#141824]'
                            : ridx % 2 === 1
                            ? 'bg-[#f4fbf8]'
                            : 'bg-white'
                        }
                      >
                        {row.map((cell, cidx) => (
                          <td
                            key={cidx}
                            className={`py-2.5 px-3.5 leading-relaxed ${
                              cidx === 0
                                ? isDarkCard
                                  ? 'font-bold text-emerald-300'
                                  : 'font-bold text-[#065f46]'
                                : isDarkCard
                                ? 'text-slate-200'
                                : 'text-stone-700'
                            }`}
                          >
                            <MathText text={cell} inline={true} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* 4. Formulaire */}
          {parsedSummary.formulas.length > 0 && (
            <section id="resume-sec-formulas" className="space-y-3.5 pt-1 scroll-mt-28">
              <h2
                className={`text-base sm:text-lg font-extrabold flex items-baseline gap-2 ${
                  isDarkCard ? 'text-purple-300' : 'text-[#581c87]'
                }`}
              >
                <span>{nextSecNum()}.</span>
                <span>Formules & relations fondamentales</span>
              </h2>

              <div className="space-y-4">
                {parsedSummary.formulas
                  .filter((f) => matchesQuery(`${f.name} ${f.latex} ${f.variables || ''} ${f.target_goal || ''}`))
                  .map((formula, fidx) => {
                    const cleanedLatex = cleanFormulaLatex(formula.latex);
                    const hasObjective = Boolean(
                      formula.target_goal || (!isFillerText(formula.when_to_use) ? formula.when_to_use : null)
                    );
                    const hasSteps = Boolean(formula.demonstration_steps?.length);
                    const hasDerivation = Boolean(formula.how_to_derive && !isFillerText(formula.how_to_derive));

                    return (
                      <div
                        key={fidx}
                        className={`rounded-2xl p-4 sm:p-5 border space-y-2.5 ${
                          isDarkCard
                            ? 'bg-[#1B2131] border-slate-700/80'
                            : 'bg-stone-50/70 border-stone-200'
                        }`}
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`text-xs font-black uppercase tracking-wider px-2 py-0.5 rounded-md ${
                              isDarkCard
                                ? 'bg-purple-500/20 text-purple-300'
                                : 'bg-purple-100 text-purple-800'
                            }`}
                          >
                            Formule {fidx + 1}
                          </span>
                          <h3 className="text-sm sm:text-base font-bold">
                            <MathText text={formula.name || `Relation ${fidx + 1}`} inline={true} />
                          </h3>
                        </div>

                        {cleanedLatex && (
                          <div
                            className={`py-3 px-4 rounded-xl text-center overflow-x-auto print:overflow-visible ${
                              isDarkCard
                                ? 'bg-[#0D1017] border border-purple-500/35 text-purple-100'
                                : 'bg-[#f5f3ff] border border-purple-200 text-purple-950'
                            }`}
                          >
                            <div className="text-lg sm:text-xl font-bold inline-block max-w-full">
                              <MathText text={`$$ ${cleanedLatex} $$`} />
                            </div>
                          </div>
                        )}

                        {hasObjective && (
                          <p className={`text-xs sm:text-sm ${isDarkCard ? 'text-slate-300' : 'text-stone-700'}`}>
                            <strong className={isDarkCard ? 'text-purple-300' : 'text-purple-900'}>
                              Utilité :{' '}
                            </strong>
                            <MathText text={formula.target_goal || formula.when_to_use || ''} inline={true} />
                          </p>
                        )}

                        {formula.variables && (
                          <p className={`text-xs sm:text-sm ${isDarkCard ? 'text-slate-300' : 'text-stone-600'}`}>
                            <strong className={isDarkCard ? 'text-slate-100' : 'text-stone-800'}>
                              Variables :{' '}
                            </strong>
                            <MathText text={formula.variables} inline={true} />
                          </p>
                        )}

                        {(hasSteps || hasDerivation) && (
                          <div className={`text-xs sm:text-sm space-y-1 ${isDarkCard ? 'text-slate-300' : 'text-stone-700'}`}>
                            <span className="font-bold">Démonstration & étapes :</span>
                            {hasSteps ? (
                              <ol className="space-y-1 pl-3">
                                {formula.demonstration_steps!.map((step, sidx) => (
                                  <li key={sidx} className="flex items-start gap-2">
                                    <span className="font-bold text-purple-400">{sidx + 1}.</span>
                                    <div className="flex-1">
                                      <MathText text={step} inline={true} />
                                    </div>
                                  </li>
                                ))}
                              </ol>
                            ) : (
                              <p className="pl-3">
                                <MathText text={formula.how_to_derive!} inline={true} />
                              </p>
                            )}
                          </div>
                        )}

                        {formula.exam_trap && (
                          <div
                            className={`pl-3 py-1.5 border-l-2 rounded-r text-xs sm:text-sm ${
                              isDarkCard
                                ? 'border-rose-400 bg-rose-500/10 text-rose-200'
                                : 'border-rose-400 bg-rose-50/70 text-rose-900'
                            }`}
                          >
                            <strong>Piège d'examen : </strong>
                            <MathText text={formula.exam_trap} inline={true} />
                          </div>
                        )}
                      </div>
                    );
                  })}
              </div>
            </section>
          )}

          {/* 5. Pièges & Astuces */}
          {parsedSummary.trapsAndTips.length > 0 && (
            <section id="resume-sec-traps" className="space-y-2.5 pt-1 scroll-mt-28">
              <h2
                className={`text-base sm:text-lg font-extrabold flex items-baseline gap-2 ${
                  isDarkCard ? 'text-purple-300' : 'text-[#581c87]'
                }`}
              >
                <span>{nextSecNum()}.</span>
                <span>Points de vigilance & astuces</span>
              </h2>

              <div className="space-y-2.5">
                {parsedSummary.trapsAndTips
                  .filter((item) => matchesQuery(`${item.title || ''} ${item.content}`))
                  .map((item, tidx) => {
                    const isTrap = item.type === 'trap' || /pi[èe]ge/i.test(item.title || '');
                    return (
                      <div
                        key={tidx}
                        className={`p-3.5 border-l-4 rounded-r-xl ${
                          isTrap
                            ? isDarkCard
                              ? 'border-rose-500 bg-rose-500/10 text-rose-100'
                              : 'border-rose-400 bg-rose-50/60 text-stone-800'
                            : isDarkCard
                            ? 'border-amber-400 bg-amber-500/10 text-amber-100'
                            : 'border-amber-400 bg-amber-50/60 text-stone-800'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 font-extrabold text-xs uppercase tracking-wider mb-1">
                          {isTrap ? (
                            <span className={isDarkCard ? 'text-rose-300 flex items-center gap-1' : 'text-rose-700 flex items-center gap-1'}>
                              <AlertTriangle className="w-3.5 h-3.5" />
                              {item.title || 'Piège classique'}
                            </span>
                          ) : (
                            <span className={isDarkCard ? 'text-amber-300 flex items-center gap-1' : 'text-amber-700 flex items-center gap-1'}>
                              <Lightbulb className="w-3.5 h-3.5" />
                              {item.title || 'Astuce méthodologique'}
                            </span>
                          )}
                        </div>
                        <p className={`text-xs sm:text-sm leading-relaxed ${isDarkCard ? 'text-slate-200' : 'text-stone-700'}`}>
                          <MathText text={item.content} inline={true} />
                        </p>
                      </div>
                    );
                  })}
              </div>
            </section>
          )}

          {/* 6. Exemple pratique résolu */}
          {parsedSummary.practicalExample && (
            <section id="resume-sec-example" className="space-y-3 pt-1 scroll-mt-28">
              <h2
                className={`text-base sm:text-lg font-extrabold flex items-baseline gap-2 ${
                  isDarkCard ? 'text-purple-300' : 'text-[#581c87]'
                }`}
              >
                <span>{nextSecNum()}.</span>
                <span>Exemple pratique résolu</span>
              </h2>

              <div className="space-y-3">
                <div
                  className={`border-l-4 p-4 rounded-r-xl text-xs sm:text-sm ${
                    isDarkCard
                      ? 'bg-emerald-500/10 border-emerald-500 text-emerald-100'
                      : 'bg-[#f0fdf4] border-emerald-500 text-stone-800'
                  }`}
                >
                  <span className={`font-bold block mb-0.5 ${isDarkCard ? 'text-emerald-300' : 'text-emerald-900'}`}>
                    Énoncé :
                  </span>
                  <MathText text={parsedSummary.practicalExample.statement} inline={true} />
                </div>

                {parsedSummary.practicalExample.resolution_steps.length > 0 && (
                  <ol className="space-y-2 pl-1 text-xs sm:text-sm">
                    {parsedSummary.practicalExample.resolution_steps.map((step, sidx) => (
                      <li
                        key={sidx}
                        className={`flex items-start gap-2.5 ${isDarkCard ? 'text-slate-200' : 'text-stone-700'}`}
                      >
                        <span className="w-5 h-5 rounded-full bg-emerald-600 text-white text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                          {sidx + 1}
                        </span>
                        <div className="flex-1 leading-relaxed">
                          <MathText text={String(step).replace(/^\s*\d+[\.\-\)]\s*/, '')} inline={true} />
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </section>
          )}

          {/* 7. Auto-évaluation active avec Tout révéler / Tout masquer */}
          {parsedSummary.activeRecall.length > 0 && (
            <section id="resume-sec-recall" className="space-y-3 pt-1 scroll-mt-28">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
                <h2
                  className={`text-base sm:text-lg font-extrabold flex items-baseline gap-2 ${
                    isDarkCard ? 'text-purple-300' : 'text-[#581c87]'
                  }`}
                >
                  <span>{nextSecNum()}.</span>
                  <span>Mémorisation active (Auto-évaluation)</span>
                </h2>

                <button
                  type="button"
                  onClick={toggleAllRecall}
                  className={`inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1 rounded-full border transition-colors cursor-pointer ${
                    isDarkCard
                      ? 'bg-[#1B2131] border-purple-500/40 text-purple-300 hover:bg-purple-500/20'
                      : 'bg-purple-50 border-purple-200 text-purple-800 hover:bg-purple-100'
                  }`}
                >
                  {allRecallRevealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  <span>{allRecallRevealed ? 'Tout masquer' : 'Tout révéler'}</span>
                </button>
              </div>

              <div className="space-y-2.5">
                {parsedSummary.activeRecall.map((ar, aidx) => {
                  const isRevealed = Boolean(revealedAnswers[aidx]);
                  return (
                    <div
                      key={aidx}
                      className={`border rounded-xl p-3.5 sm:p-4 space-y-2.5 ${
                        isDarkCard
                          ? 'bg-[#1B2131] border-purple-500/30'
                          : 'bg-purple-50/40 border-purple-100'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5 flex-1 text-xs sm:text-sm font-bold leading-snug">
                          <span className="w-5 h-5 rounded-full bg-purple-600 text-white text-[10px] font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                            {aidx + 1}
                          </span>
                          <div className="flex-1">
                            <MathText text={ar.question} inline={true} />
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => toggleAnswer(aidx)}
                          className={`shrink-0 text-[11px] font-bold px-2.5 py-1 rounded-lg border transition-all cursor-pointer select-none ${
                            isDarkCard
                              ? 'bg-[#0D1017] border-slate-700 hover:border-purple-400 text-purple-300'
                              : 'bg-white border-purple-200 hover:bg-purple-50 text-purple-800'
                          }`}
                        >
                          {isRevealed ? 'Masquer' : 'Voir la réponse'}
                        </button>
                      </div>

                      {isRevealed && (
                        <div
                          className={`p-3 rounded-lg border-l-2 text-xs sm:text-sm leading-relaxed ${
                            isDarkCard
                              ? 'bg-[#0D1017] border-emerald-500 text-slate-200'
                              : 'bg-white border-emerald-500 text-stone-700'
                          }`}
                        >
                          <span
                            className={`font-bold block text-[11px] uppercase tracking-wider mb-0.5 ${
                              isDarkCard ? 'text-emerald-400' : 'text-emerald-800'
                            }`}
                          >
                            Réponse attendue :
                          </span>
                          <MathText text={ar.answer} />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* 8. Idées clés à retenir */}
          {keyTakeaways.length > 0 && (
            <section id="resume-sec-takeaways" className="space-y-2.5 pt-1 scroll-mt-28">
              <h2
                className={`text-base sm:text-lg font-extrabold flex items-baseline gap-2 ${
                  isDarkCard ? 'text-purple-300' : 'text-[#581c87]'
                }`}
              >
                <span>{nextSecNum()}.</span>
                <span>Idées clés à retenir</span>
              </h2>

              <ul className="space-y-2">
                {keyTakeaways.map((kp, kidx) => (
                  <li
                    key={kidx}
                    className={`flex items-start gap-2.5 text-xs sm:text-sm leading-relaxed ${
                      isDarkCard ? 'text-slate-200' : 'text-stone-800'
                    }`}
                  >
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                    <div className="flex-1 font-medium">
                      <MathText text={kp.replace(/^✅\s*/, '')} inline={true} />
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Repli Markdown propre */}
          {parsedSummary.markdown &&
            parsedSummary.sections.length === 0 &&
            parsedSummary.formulas.length === 0 &&
            parsedSummary.keyDefinitions.length === 0 && (
              <div className="space-y-4 leading-relaxed text-sm sm:text-base">
                <MathText text={parsedSummary.markdown} />
              </div>
            )}
        </article>
      </div>
    </div>
  );
}
