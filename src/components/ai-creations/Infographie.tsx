import React, { useState, useMemo, useCallback, useEffect } from 'react';
import {
  Download,
  Image as ImageIcon,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Check,
  Sparkles,
  TrendingUp,
  Lightbulb,
  AlertTriangle,
  Info,
  Layers,
  ArrowDown,
  ArrowRight,
  Palette,
  Loader2,
  Sun,
  Moon,
  LayoutGrid,
  List,
  CheckCircle2,
  Maximize2,
  Minimize2,
  X,
  FileText,
  Zap,
  Cpu,
  FlaskConical,
  Atom,
  BookOpen,
  Scale,
  BarChart3,
  Wrench,
  ShieldCheck,
  Globe,
  Brain,
  Target,
  Compass,
  Clock,
  Play,
  Pause,
  Table2,
  FunctionSquare,
  BookmarkCheck,
  LayoutTemplate,
} from 'lucide-react';
import { exportHtmlElementToPdf, exportElementToPng } from '../../utils/exportStudyPdf';
import { MathText } from '../MathText';
import { sanitizeSvg } from '../../utils/sanitizeHtml';
import { resolveFreshSandboxImageUrl } from '../../services/liveVoiceEngine';

const THEME_STORAGE_KEY = 'studycloud-creation-theme';

interface InfographicStep {
  number: number;
  title: string;
  summary: string;
  points: string[];
  description: string;
  badge?: string;
  icon?: string;
  formula?: string;
  example?: string;
  connectionLabel?: string;
  imageUrl?: string;
  color: string;
}

interface InfographicMetric {
  value: string;
  label: string;
  color?: string;
}

interface InfographicFlowNode {
  label: string;
  detail?: string;
}

interface InfographicComparison {
  title?: string;
  columns: string[];
  rows: string[][];
}

interface InfographicHighlight {
  type: 'tip' | 'warning' | 'info';
  title?: string;
  text: string;
}

interface NormalizedInfographic {
  title: string;
  subtitle: string;
  subject?: string;
  sourceFiles: string[];
  heroImageUrl?: string;
  svgDrawing?: string;
  metrics: InfographicMetric[];
  flowChain: InfographicFlowNode[];
  steps: InfographicStep[];
  comparison?: InfographicComparison;
  highlights: InfographicHighlight[];
  conclusion?: string;
}

interface AccentTheme {
  id: string;
  label: string;
  primary: string;
  palette: string[];
}

const ACCENT_THEMES: AccentTheme[] = [
  {
    id: 'orange',
    label: 'StudyCloud',
    primary: '#F97316',
    palette: ['#F97316', '#3B82F6', '#10B981', '#8B5CF6', '#EC4899', '#06B6D4', '#F59E0B', '#14B8A6'],
  },
  {
    id: 'ocean',
    label: 'Océan',
    primary: '#0EA5E9',
    palette: ['#0EA5E9', '#2563EB', '#06B6D4', '#0D9488', '#4F46E5', '#0284C7', '#14B8A6', '#6366F1'],
  },
  {
    id: 'emerald',
    label: 'Émeraude',
    primary: '#10B981',
    palette: ['#10B981', '#059669', '#0D9488', '#3B82F6', '#14B8A6', '#22C55E', '#0891B2', '#65A30D'],
  },
  {
    id: 'royal',
    label: 'Royal',
    primary: '#8B5CF6',
    palette: ['#8B5CF6', '#EC4899', '#6366F1', '#A855F7', '#F43F5E', '#3B82F6', '#D946EF', '#14B8A6'],
  },
];

function renderSemanticIcon(iconKey: string | undefined, className = 'w-5 h-5') {
  const key = String(iconKey || '').toLowerCase().trim();
  switch (key) {
    case 'zap':
    case 'electric':
    case 'energy':
      return <Zap className={className} />;
    case 'cpu':
    case 'circuit':
    case 'tech':
      return <Cpu className={className} />;
    case 'flask':
    case 'chemistry':
    case 'lab':
      return <FlaskConical className={className} />;
    case 'atom':
    case 'physics':
    case 'science':
      return <Atom className={className} />;
    case 'scale':
    case 'law':
    case 'balance':
      return <Scale className={className} />;
    case 'chart':
    case 'stats':
    case 'graph':
      return <BarChart3 className={className} />;
    case 'wrench':
    case 'tool':
    case 'engineering':
      return <Wrench className={className} />;
    case 'shield':
    case 'security':
    case 'protection':
      return <ShieldCheck className={className} />;
    case 'globe':
    case 'world':
    case 'geo':
      return <Globe className={className} />;
    case 'brain':
    case 'mind':
    case 'logic':
      return <Brain className={className} />;
    case 'target':
    case 'goal':
    case 'exam':
      return <Target className={className} />;
    case 'compass':
    case 'guide':
    case 'method':
      return <Compass className={className} />;
    case 'clock':
    case 'time':
    case 'history':
      return <Clock className={className} />;
    case 'layers':
    case 'structure':
      return <Layers className={className} />;
    case 'book':
    default:
      return <BookOpen className={className} />;
  }
}

/**
 * Illustration vectorielle élégante générée instantanément pour une section
 * lorsqu'aucune vignette IA raster n'est associée (zéro boîte vide).
 */
function SectionVectorVignette({
  color,
  iconKey,
  stepNumber,
  isDark,
  animated,
}: {
  color: string;
  iconKey?: string;
  stepNumber: number;
  isDark: boolean;
  animated: boolean;
}) {
  return (
    <div
      className={`relative w-full h-28 sm:h-32 rounded-2xl overflow-hidden border flex items-center justify-center shrink-0 ${
        isDark ? 'bg-[#0E1320] border-slate-700/70' : 'bg-stone-50 border-stone-200/90'
      }`}
    >
      <svg
        viewBox="0 0 260 120"
        className="absolute inset-0 w-full h-full pointer-events-none"
        aria-hidden="true"
      >
        <defs>
          <radialGradient id={`vgrad-${stepNumber}`} cx="50%" cy="50%" r="60%">
            <stop offset="0%" stopColor={color} stopOpacity={isDark ? '0.28' : '0.18'} />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect width="260" height="120" fill={`url(#vgrad-${stepNumber})`} />
        <path
          d="M16 96 Q 80 28, 130 62 T 244 26"
          fill="none"
          stroke={color}
          strokeOpacity={isDark ? '0.35' : '0.28'}
          strokeWidth="2"
          strokeDasharray="6 6"
          className={animated ? 'infog-dash-flow' : ''}
        />
        <circle cx="34" cy="30" r="14" fill={color} fillOpacity="0.12" />
        <circle cx="224" cy="88" r="18" fill={color} fillOpacity="0.1" />
        <rect
          x="196"
          y="20"
          width="36"
          height="10"
          rx="5"
          fill={color}
          fillOpacity="0.18"
        />
        <rect
          x="26"
          y="82"
          width="48"
          height="8"
          rx="4"
          fill={color}
          fillOpacity="0.15"
        />
      </svg>

      <div
        className={`relative z-10 w-14 h-14 rounded-2xl flex items-center justify-center text-white shadow-lg transition-transform duration-300 ${
          animated ? 'group-hover:scale-110' : ''
        }`}
        style={{
          backgroundColor: color,
          boxShadow: `0 10px 26px ${color}45`,
        }}
      >
        {renderSemanticIcon(iconKey, 'w-7 h-7')}
      </div>

      <span
        className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider"
        style={{
          backgroundColor: `${color}22`,
          color: isDark ? '#F8FAFC' : color,
          border: `1px solid ${color}45`,
        }}
      >
        #{String(stepNumber).padStart(2, '0')}
      </span>
    </div>
  );
}

/**
 * Illustration héroïque vectorielle animée (utilisée si l'image IA de couverture
 * n'est pas fournie ou n'a pas pu charger).
 */
function HeroVectorBackdrop({
  primaryColor,
  palette,
  isDark,
  animated,
  stepsCount,
}: {
  primaryColor: string;
  palette: string[];
  isDark: boolean;
  animated: boolean;
  stepsCount: number;
}) {
  return (
    <div
      className={`relative w-full h-36 sm:h-44 rounded-2xl overflow-hidden border flex items-center justify-center ${
        isDark ? 'bg-[#0D1322] border-slate-700/80' : 'bg-stone-50 border-stone-200'
      }`}
    >
      <svg viewBox="0 0 640 180" className="w-full h-full" aria-hidden="true">
        <defs>
          <linearGradient id="heroFlowLine" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor={palette[0] || primaryColor} />
            <stop offset="50%" stopColor={palette[1] || '#3B82F6'} />
            <stop offset="100%" stopColor={palette[2] || '#10B981'} />
          </linearGradient>
        </defs>
        <path
          d="M 48 90 C 140 28, 220 152, 320 90 C 420 28, 500 152, 592 90"
          fill="none"
          stroke="url(#heroFlowLine)"
          strokeWidth="3.5"
          strokeDasharray="10 8"
          className={animated ? 'infog-dash-flow' : ''}
        />
        {[
          { cx: 88, cy: 74, c: palette[0] || primaryColor, r: 22 },
          { cx: 210, cy: 112, c: palette[1] || '#3B82F6', r: 20 },
          { cx: 320, cy: 90, c: palette[2] || '#10B981', r: 28 },
          { cx: 432, cy: 68, c: palette[3] || '#8B5CF6', r: 20 },
          { cx: 552, cy: 104, c: palette[4] || '#EC4899', r: 22 },
        ].map((n, i) => (
          <g key={i}>
            <circle
              cx={n.cx}
              cy={n.cy}
              r={n.r + 10}
              fill={n.c}
              fillOpacity={isDark ? '0.14' : '0.12'}
              className={animated ? 'infog-pulse-soft' : ''}
            />
            <circle cx={n.cx} cy={n.cy} r={n.r} fill={n.c} fillOpacity="0.92" />
            <text
              x={n.cx}
              y={n.cy + 5}
              textAnchor="middle"
              fill="#FFFFFF"
              fontSize="13"
              fontWeight="800"
              fontFamily="system-ui, sans-serif"
            >
              {i + 1}
            </text>
          </g>
        ))}
      </svg>
      <div
        className={`absolute bottom-2.5 right-3 px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
          isDark
            ? 'bg-[#141824]/90 border-slate-700 text-slate-300'
            : 'bg-white/90 border-stone-200 text-stone-700'
        }`}
      >
        Vue synoptique • {stepsCount} parties reliées
      </div>
    </div>
  );
}

/**
 * Image IA avec re-signature dynamique du jeton StudyCloud et repli propre sans écran noir.
 */
function SafeAiIllustration({
  rawUrl,
  alt,
  className,
  fallback,
  onZoom,
}: {
  rawUrl?: string;
  alt: string;
  className?: string;
  fallback: React.ReactNode;
  onZoom?: (resolvedUrl: string, caption: string) => void;
}) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const resolvedUrl = useMemo(() => (rawUrl ? resolveFreshSandboxImageUrl(rawUrl) : ''), [rawUrl]);

  useEffect(() => {
    setFailed(false);
    setLoaded(false);
  }, [resolvedUrl]);

  if (!resolvedUrl || failed) {
    return <>{fallback}</>;
  }

  return (
    <div
      className={`relative overflow-hidden group/img ${onZoom ? 'cursor-zoom-in' : ''}`}
      onClick={() => onZoom && onZoom(resolvedUrl, alt)}
    >
      {!loaded && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-900/40 animate-pulse z-10">
          <Loader2 className="w-5 h-5 animate-spin text-orange-400" />
        </div>
      )}
      <img
        src={resolvedUrl}
        alt={alt}
        crossOrigin="anonymous"
        className={className}
        onLoad={() => setLoaded(true)}
        onError={() => setFailed(true)}
      />
      {onZoom && loaded && (
        <div className="absolute bottom-2 right-2 px-2 py-1 rounded-lg bg-black/65 text-white text-[10px] font-bold flex items-center gap-1 opacity-0 group-hover/img:opacity-100 transition-opacity">
          <Maximize2 className="w-3 h-3" />
          <span>Agrandir</span>
        </div>
      )}
    </div>
  );
}

function normalizeInfographicData(data: any, defaultTitle?: string): NormalizedInfographic | null {
  if (!data) return null;

  let parsedRoot = data;
  if (typeof data === 'string') {
    try {
      parsedRoot = JSON.parse(data);
    } catch {
      return null;
    }
  }
  if (!parsedRoot || typeof parsedRoot !== 'object') return null;

  const raw =
    parsedRoot.infographic && typeof parsedRoot.infographic === 'object'
      ? parsedRoot.infographic
      : parsedRoot.content && typeof parsedRoot.content === 'object'
      ? parsedRoot.content
      : parsedRoot;

  const title = raw.title || raw.mainTitle || defaultTitle;
  const subtitle = raw.subtitle || raw.description || raw.overview || raw.desc || '';
  const subject = raw.subject || raw.discipline || undefined;
  const svgDrawing = raw.svg_drawing || raw.svgDrawing || raw.svg || undefined;
  const heroImageUrl = raw.heroImageUrl || raw.imageUrl || parsedRoot.heroImageUrl || parsedRoot.imageUrl || undefined;

  const sourceFiles: string[] = Array.isArray(raw.sourceFiles)
    ? raw.sourceFiles.map((f: any) => String(f || '').trim()).filter(Boolean)
    : raw.sourceFileName
    ? [String(raw.sourceFileName)]
    : [];

  const defaultColors = ACCENT_THEMES[0].palette;

  const rawMetricsCandidates = [raw.metrics, raw.key_figures, parsedRoot?.metrics, parsedRoot?.key_figures];
  const foundMetrics = rawMetricsCandidates.find((m) => Array.isArray(m) && m.length > 0) || [];
  const metrics: InfographicMetric[] = (foundMetrics as any[])
    .map((m: any, idx: number) => ({
      value: String(m.value || m.val || m.chiffre || ''),
      label: String(m.label || m.titre || m.title || m.nom || ''),
      color: m.color || defaultColors[idx % defaultColors.length],
    }))
    .filter((m: InfographicMetric) => m.value || m.label);

  const rawStepsCandidates = [
    raw.sections,
    raw.steps,
    raw.outline,
    raw.etapes,
    raw.branches,
    raw.keyConcepts,
    raw.points,
    raw.keyPoints,
    parsedRoot?.sections,
    parsedRoot?.steps,
  ];
  const foundSteps = rawStepsCandidates.find((arr) => Array.isArray(arr) && arr.length > 0);
  const steps: InfographicStep[] = [];

  if (Array.isArray(foundSteps) && foundSteps.length > 0) {
    foundSteps.forEach((s: any, idx: number) => {
      const num = Number(s?.step || s?.step_number || s?.number || s?.etape) || idx + 1;
      const color = s?.color || defaultColors[idx % defaultColors.length];
      if (typeof s === 'string') {
        steps.push({
          number: num,
          title: `Partie ${num}`,
          summary: s,
          points: [],
          description: s,
          color,
        });
      } else if (s && typeof s === 'object') {
        const pts: string[] = Array.isArray(s.points)
          ? s.points.map((p: any) => String(p || '').trim()).filter(Boolean)
          : Array.isArray(s.bulletPoints)
          ? s.bulletPoints.map((p: any) => String(p || '').trim()).filter(Boolean)
          : Array.isArray(s.nodes)
          ? s.nodes.map((p: any) => String(p || '').trim()).filter(Boolean)
          : Array.isArray(s.subsections)
          ? s.subsections
              .map((sub: any) =>
                typeof sub === 'string'
                  ? sub
                  : [sub?.name || sub?.title, sub?.description || sub?.content].filter(Boolean).join(' : ')
              )
              .filter(Boolean)
          : [];
        const summary = String(s.summary || s.description || s.desc || s.body || s.content || '').trim();
        const desc = summary || pts.map((p) => `• ${p}`).join('\n');
        steps.push({
          number: num,
          title: String(s.heading || s.title || s.titre || s.branch_title || s.pillTitle || `Partie ${num}`).trim(),
          summary,
          points: pts,
          description: desc,
          badge: s.badge || s.tag || undefined,
          icon: s.icon || undefined,
          formula: s.formula ? String(s.formula).trim() : undefined,
          example: s.example ? String(s.example).trim() : undefined,
          connectionLabel: s.connectionLabel ? String(s.connectionLabel).trim() : undefined,
          imageUrl: s.imageUrl ? String(s.imageUrl).trim() : undefined,
          color,
        });
      }
    });
  }

  if (steps.length === 0 && metrics.length === 0 && !heroImageUrl) {
    return null;
  }

  const rawFlow = Array.isArray(raw.flowChain)
    ? raw.flowChain
    : Array.isArray(raw.flow)
    ? raw.flow
    : [];
  const flowChain: InfographicFlowNode[] =
    rawFlow.length >= 2
      ? rawFlow
          .map((n: any) =>
            typeof n === 'string'
              ? { label: n }
              : { label: String(n?.label || n?.title || '').trim(), detail: n?.detail ? String(n.detail).trim() : undefined }
          )
          .filter((n: InfographicFlowNode) => n.label)
      : steps.slice(0, 6).map((st) => ({
          label: st.title,
          detail: st.badge || `Partie ${st.number}`,
        }));

  const rawComp = raw.comparison;
  const comparison: InfographicComparison | undefined =
    rawComp &&
    typeof rawComp === 'object' &&
    Array.isArray(rawComp.columns) &&
    rawComp.columns.length >= 2 &&
    Array.isArray(rawComp.rows) &&
    rawComp.rows.length >= 1
      ? {
          title: rawComp.title ? String(rawComp.title).trim() : 'Tableau Comparatif',
          columns: rawComp.columns.map((c: any) => String(c || '')),
          rows: rawComp.rows
            .filter((r: any) => Array.isArray(r) && r.length > 0)
            .map((r: any[]) => r.map((cell: any) => String(cell ?? ''))),
        }
      : undefined;

  const rawHighlights =
    Array.isArray(raw.highlights) && raw.highlights.length > 0
      ? raw.highlights
      : Array.isArray(raw.key_takeaways)
      ? raw.key_takeaways.map((kt: any) =>
          typeof kt === 'string' ? { type: 'tip', title: 'Point essentiel', text: kt } : kt
        )
      : [];
  const highlights: InfographicHighlight[] = rawHighlights
    .map((h: any) => ({
      type: (h?.type === 'tip' || h?.type === 'success'
        ? 'tip'
        : h?.type === 'warning'
        ? 'warning'
        : 'info') as 'tip' | 'warning' | 'info',
      title: h?.title || h?.heading || undefined,
      text: String(h?.text || h?.message || h?.content || '').trim(),
    }))
    .filter((h: InfographicHighlight) => h.text);

  const conclusion =
    raw.conclusion || raw.key_takeaway || raw.takeaway || raw.bilan || raw.summaryBox || '';

  return {
    title: title || 'Infographie Pédagogique',
    subtitle,
    subject,
    sourceFiles,
    heroImageUrl,
    svgDrawing,
    metrics,
    flowChain,
    steps,
    comparison,
    highlights,
    conclusion,
  };
}

export default function Infographie({ data, title }: { data?: any; title?: string }) {
  const dynamicInfo = useMemo(() => normalizeInfographicData(data, title), [data, title]);

  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'light' || saved === 'dark') return saved;
    }
    return 'light';
  });
  const [accentId, setAccentId] = useState<string>('orange');
  const [layoutMode, setLayoutMode] = useState<'poster' | 'timeline' | 'bento'>('poster');
  const [zoomLevel, setZoomLevel] = useState(100);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [animationsEnabled, setAnimationsEnabled] = useState(true);
  const [checkedSteps, setCheckedSteps] = useState<Set<number>>(new Set());
  const [showPalettePicker, setShowPalettePicker] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isExportingPng, setIsExportingPng] = useState(false);
  const [downloadedType, setDownloadedType] = useState<'pdf' | 'png' | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{ url: string; caption: string } | null>(null);

  useEffect(() => {
    setCheckedSteps(new Set());
  }, [data]);

  useEffect(() => {
    if (!isFullscreen && !lightboxImage) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (lightboxImage) setLightboxImage(null);
        else setIsFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullscreen, lightboxImage]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {}
      return next;
    });
  }, []);

  const toggleStepDone = useCallback((stepNum: number) => {
    setCheckedSteps((prev) => {
      const next = new Set(prev);
      if (next.has(stepNum)) next.delete(stepNum);
      else next.add(stepNum);
      return next;
    });
  }, []);

  const scrollToSection = useCallback((index: number) => {
    const el = document.getElementById(`infographie-section-${index}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, []);

  const activeAccent = useMemo(
    () => ACCENT_THEMES.find((t) => t.id === accentId) || ACCENT_THEMES[0],
    [accentId]
  );

  const isDarkUi = theme === 'dark';
  const isExporting = isExportingPdf || isExportingPng;
  const activeAnimations = animationsEnabled && !isExporting;

  const handleDownloadPdf = async () => {
    if (!dynamicInfo || isExportingPdf) return;
    const prevZoom = zoomLevel;
    try {
      setIsExportingPdf(true);
      setZoomLevel(100);
      await new Promise((r) => setTimeout(r, 80));
      await exportHtmlElementToPdf('infographie-printable-card', dynamicInfo.title || 'Infographie', {
        backgroundColor: isDarkUi ? '#141824' : '#ffffff',
      });
      setDownloadedType('pdf');
      setTimeout(() => setDownloadedType(null), 2500);
    } catch (err) {
      console.error('Erreur export PDF infographie:', err);
    } finally {
      setZoomLevel(prevZoom);
      setIsExportingPdf(false);
    }
  };

  const handleDownloadPng = async () => {
    if (!dynamicInfo || isExportingPng) return;
    const prevZoom = zoomLevel;
    try {
      setIsExportingPng(true);
      setZoomLevel(100);
      await new Promise((r) => setTimeout(r, 120));
      await exportElementToPng(
        'infographie-printable-card',
        dynamicInfo.title || 'Infographie',
        isDarkUi ? '#141824' : '#ffffff'
      );
      setDownloadedType('png');
      setTimeout(() => setDownloadedType(null), 2500);
    } catch (err) {
      console.error('Erreur export PNG infographie:', err);
    } finally {
      setZoomLevel(prevZoom);
      setIsExportingPng(false);
    }
  };

  // États génération / vide
  if (!dynamicInfo) {
    const isGenerating = Boolean(
      data?.status === 'generating' ||
        data?.status === 'queued' ||
        data?.content?.status === 'generating' ||
        data?.content?.status === 'queued'
    );

    if (isGenerating) {
      return (
        <div id="module-infographie" className="w-full max-w-4xl mx-auto p-4 sm:p-6 md:p-8">
          <div className="w-full bg-[#141824] rounded-3xl p-8 sm:p-12 shadow-xl border border-orange-500/35 text-center space-y-4 animate-pulse">
            <div className="w-16 h-16 rounded-2xl bg-orange-500/15 border border-orange-500/35 text-orange-400 flex items-center justify-center mx-auto">
              <RotateCcw className="w-8 h-8 animate-spin" />
            </div>
            <h2 className="text-lg sm:text-xl font-bold text-white">
              Conception de votre grande infographie visuelle...
            </h2>
            <p className="text-xs sm:text-sm text-slate-400 max-w-md mx-auto leading-relaxed">
              L'agent IA analyse tous vos fichiers, structure toutes les parties du cours et génère les illustrations.
            </p>
          </div>
        </div>
      );
    }

    return (
      <div id="module-infographie" className="w-full max-w-4xl mx-auto p-4 sm:p-6 md:p-8">
        <div className="w-full bg-[#141824] rounded-3xl p-8 sm:p-12 shadow-xl border border-slate-700/80 text-center space-y-5">
          <div className="w-14 h-14 rounded-2xl bg-orange-500/15 border border-orange-500/30 text-orange-400 flex items-center justify-center mx-auto">
            <Layers className="w-7 h-7" />
          </div>
          <div className="space-y-1.5 max-w-md mx-auto">
            <h2 className="text-lg sm:text-xl font-bold text-white tracking-tight">
              Infographie non disponible
            </h2>
            <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
              Aucune infographie n'a encore été générée pour ce document. Lancez la création ci-dessous.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              window.dispatchEvent(
                new CustomEvent('trigger-creation-generate', { detail: { type: 'infographie-image' } })
              );
            }}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-sm font-semibold transition-all active:scale-95 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Générer l'infographie</span>
          </button>
        </div>
      </div>
    );
  }

  const completedStepsCount = checkedSteps.size;
  const totalSteps = dynamicInfo.steps.length;
  const baseWidthPx = isFullscreen ? 1280 : 980;
  const cardMaxWidthPx = Math.round((baseWidthPx * zoomLevel) / 100);

  const posterContent = (
    <div
      id="module-infographie"
      data-theme={theme}
      className={`w-full flex flex-col items-center space-y-4 ${
        isFullscreen
          ? `fixed inset-0 z-[9999] overflow-y-auto px-3 sm:px-8 pt-3 pb-16 ${
              isDarkUi ? 'bg-[#090C14]' : 'bg-stone-100'
            }`
          : 'max-w-7xl mx-auto px-3 sm:px-6 pt-3 pb-16'
      }`}
    >
      {/* Keyframes légers dédiés aux flèches animées et aux pulsations douces */}
      <style>{`
        @keyframes infogDashFlow {
          to { stroke-dashoffset: -36; }
        }
        @keyframes infogPulseSoft {
          0%, 100% { opacity: 0.7; transform: scale(1); }
          50% { opacity: 1; transform: scale(1.06); }
        }
        @keyframes infogArrowBounceX {
          0%, 100% { transform: translateX(0px); }
          50% { transform: translateX(4px); }
        }
        @keyframes infogArrowBounceY {
          0%, 100% { transform: translateY(0px); }
          50% { transform: translateY(4px); }
        }
        .infog-dash-flow {
          animation: infogDashFlow 1.8s linear infinite;
        }
        .infog-pulse-soft {
          transform-box: fill-box;
          transform-origin: center;
          animation: infogPulseSoft 2.8s ease-in-out infinite;
        }
        .infog-arrow-x {
          animation: infogArrowBounceX 1.6s ease-in-out infinite;
        }
        .infog-arrow-y {
          animation: infogArrowBounceY 1.6s ease-in-out infinite;
        }
      `}</style>

      {/* Barre d'outils Studio collante */}
      <div
        id="infographie-toolbar"
        className={`sticky top-2 z-30 w-full max-w-5xl flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-2xl border backdrop-blur-md shadow-lg ${
          isDarkUi
            ? 'bg-[#141824]/95 border-slate-700/90 text-slate-100'
            : 'bg-white/95 border-stone-200 text-stone-800'
        }`}
      >
        {/* Switch Mise en page (Affiche Globale / Chronologie / Bento) + progression */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            className={`inline-flex items-center p-0.5 rounded-xl border ${
              isDarkUi ? 'bg-[#0B0F1A] border-slate-700' : 'bg-stone-100 border-stone-200'
            }`}
          >
            <button
              type="button"
              onClick={() => setLayoutMode('poster')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                layoutMode === 'poster'
                  ? 'bg-orange-500 text-white'
                  : isDarkUi
                  ? 'text-slate-400 hover:text-white'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
              title="Vue Grande Affiche Globale illustrée"
            >
              <LayoutTemplate className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Affiche</span>
            </button>
            <button
              type="button"
              onClick={() => setLayoutMode('timeline')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                layoutMode === 'timeline'
                  ? 'bg-orange-500 text-white'
                  : isDarkUi
                  ? 'text-slate-400 hover:text-white'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
              title="Vue Chronologie verticale"
            >
              <List className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Parcours</span>
            </button>
            <button
              type="button"
              onClick={() => setLayoutMode('bento')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                layoutMode === 'bento'
                  ? 'bg-orange-500 text-white'
                  : isDarkUi
                  ? 'text-slate-400 hover:text-white'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
              title="Vue Grille Bento"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Grille</span>
            </button>
          </div>

          {totalSteps > 0 && completedStepsCount > 0 && (
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold border ${
                completedStepsCount === totalSteps
                  ? isDarkUi
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    : 'bg-emerald-50 border-emerald-300 text-emerald-800'
                  : isDarkUi
                  ? 'bg-orange-500/15 border-orange-500/35 text-orange-300'
                  : 'bg-orange-50 border-orange-200 text-orange-800'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>
                {completedStepsCount}/{totalSteps}
              </span>
            </span>
          )}
        </div>

        {/* Contrôles Plein Écran, Animations, Zoom, Palette, Thème et Exports */}
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Bouton Plein Écran */}
          <button
            type="button"
            onClick={() => setIsFullscreen((f) => !f)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
              isFullscreen
                ? 'bg-orange-500 border-orange-500 text-white'
                : isDarkUi
                ? 'bg-[#1B2131] border-slate-600 hover:border-orange-400 text-slate-100'
                : 'bg-stone-100 border-stone-300 hover:border-orange-400 text-stone-800'
            }`}
            title={isFullscreen ? 'Quitter le plein écran (Échap)' : 'Afficher l’infographie en plein écran'}
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5 text-orange-400" />}
            <span className="hidden md:inline">{isFullscreen ? 'Réduire' : 'Plein écran'}</span>
          </button>

          {/* Toggle Animations */}
          <button
            type="button"
            onClick={() => setAnimationsEnabled((a) => !a)}
            className={`p-1.5 rounded-xl border transition-colors cursor-pointer ${
              animationsEnabled
                ? isDarkUi
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-emerald-50 border-emerald-300 text-emerald-700'
                : isDarkUi
                ? 'bg-[#1B2131] border-slate-700 text-slate-400'
                : 'bg-white border-stone-200 text-stone-500'
            }`}
            title={animationsEnabled ? 'Mettre en pause les animations' : 'Activer les animations des flèches'}
          >
            {animationsEnabled ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
          </button>

          {/* Zoom */}
          <div
            className={`hidden sm:flex items-center rounded-xl p-0.5 border text-xs ${
              isDarkUi ? 'bg-[#0B0F1A] border-slate-700' : 'bg-stone-100 border-stone-200'
            }`}
          >
            <button
              id="btn-infographie-zoom-out"
              type="button"
              onClick={() => setZoomLevel((z) => Math.max(70, z - 10))}
              className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                isDarkUi ? 'hover:bg-slate-800 text-slate-300' : 'hover:bg-stone-200 text-stone-700'
              }`}
              title="Réduire"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="px-1.5 font-mono font-bold min-w-[38px] text-center">{zoomLevel}%</span>
            <button
              id="btn-infographie-zoom-in"
              type="button"
              onClick={() => setZoomLevel((z) => Math.min(150, z + 10))}
              className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                isDarkUi ? 'hover:bg-slate-800 text-slate-300' : 'hover:bg-stone-200 text-stone-700'
              }`}
              title="Agrandir"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            {zoomLevel !== 100 && (
              <button
                id="btn-infographie-zoom-reset"
                type="button"
                onClick={() => setZoomLevel(100)}
                className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                  isDarkUi ? 'hover:bg-slate-800 text-slate-400' : 'hover:bg-stone-200 text-stone-500'
                }`}
                title="Réinitialiser à 100 %"
              >
                <RotateCcw className="w-3 h-3" />
              </button>
            )}
          </div>

          {/* Palette */}
          <button
            type="button"
            onClick={() => setShowPalettePicker((s) => !s)}
            className={`p-1.5 rounded-xl border transition-colors cursor-pointer ${
              showPalettePicker
                ? 'bg-orange-500/20 border-orange-500/40 text-orange-300'
                : isDarkUi
                ? 'bg-[#1B2131] border-slate-700 text-slate-300 hover:text-white'
                : 'bg-white border-stone-200 text-stone-700 hover:bg-stone-50'
            }`}
            title="Changer la palette visuelle"
          >
            <Palette className="w-4 h-4" />
          </button>

          {/* Thème Sombre / Clair */}
          <button
            type="button"
            onClick={toggleTheme}
            className={`p-1.5 rounded-xl border transition-colors cursor-pointer ${
              isDarkUi
                ? 'bg-[#1B2131] border-slate-700 text-amber-300 hover:border-slate-500'
                : 'bg-white border-stone-200 text-indigo-600 hover:bg-stone-50'
            }`}
            title={isDarkUi ? 'Passer en mode clair affiche' : 'Passer en mode sombre Studio'}
          >
            {isDarkUi ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          {/* Export Grande Image PNG HD */}
          <button
            id="btn-download-infographie-png"
            type="button"
            onClick={handleDownloadPng}
            disabled={isExportingPng}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition-all active:scale-95 cursor-pointer disabled:opacity-50 ${
              isDarkUi
                ? 'bg-[#1B2131] border-slate-600 hover:bg-slate-700 text-slate-100'
                : 'bg-stone-100 border-stone-300 hover:bg-stone-200 text-stone-800'
            }`}
            title="Télécharger toute l'affiche en grande image PNG HD"
          >
            {downloadedType === 'png' ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                <span>PNG prêt</span>
              </>
            ) : isExportingPng ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <>
                <ImageIcon className="w-3.5 h-3.5 text-orange-400" />
                <span>Image PNG</span>
              </>
            )}
          </button>

          {/* Export PDF A4 */}
          <button
            id="btn-download-infographie"
            type="button"
            onClick={handleDownloadPdf}
            disabled={isExportingPdf}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold transition-all shadow-xs active:scale-95 cursor-pointer"
            title="Télécharger l'infographie en PDF"
          >
            {downloadedType === 'pdf' ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-300" />
                <span>PDF prêt</span>
              </>
            ) : isExportingPdf ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>PDF...</span>
              </>
            ) : (
              <>
                <Download className="w-3.5 h-3.5" />
                <span>PDF</span>
              </>
            )}
          </button>
        </div>

        {/* Sélecteur de palettes */}
        {showPalettePicker && (
          <div
            className={`w-full pt-2 border-t flex flex-wrap items-center gap-2 ${
              isDarkUi ? 'border-slate-700/80' : 'border-stone-200'
            }`}
          >
            <span className={`text-[11px] font-bold uppercase tracking-wider ${isDarkUi ? 'text-slate-400' : 'text-stone-500'}`}>
              Style :
            </span>
            {ACCENT_THEMES.map((t) => {
              const active = t.id === accentId;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setAccentId(t.id);
                    setShowPalettePicker(false);
                  }}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold transition-all cursor-pointer ${
                    active
                      ? 'border-orange-400 bg-orange-500/15 text-orange-300'
                      : isDarkUi
                      ? 'border-slate-700 bg-[#0B0F1A] text-slate-300 hover:border-slate-500'
                      : 'border-stone-200 bg-stone-50 text-stone-700 hover:border-stone-400'
                  }`}
                >
                  <span className="flex items-center -space-x-1">
                    {t.palette.slice(0, 3).map((hex) => (
                      <span
                        key={hex}
                        className="w-3 h-3 rounded-full border border-white/60"
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </span>
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Grande Affiche / Poster Infographique */}
      <div className="w-full flex justify-center">
        <div
          id="infographie-image-wrapper"
          style={{ maxWidth: `${cardMaxWidthPx}px` }}
          className="w-full transition-all duration-200"
        >
          <div
            id="infographie-printable-card"
            className={`w-full rounded-3xl p-5 sm:p-8 md:p-10 shadow-2xl border space-y-7 transition-colors ${
              isDarkUi
                ? 'bg-[#121723] border-slate-700/80 text-slate-100'
                : 'bg-white border-stone-200 text-stone-900'
            }`}
          >
            {/* 1. BANNIÈRE HÉROÏQUE + ILLUSTRATION GLOBALE IA */}
            <div
              className={`rounded-3xl p-5 sm:p-7 border relative overflow-hidden ${
                isDarkUi
                  ? 'bg-gradient-to-br from-[#192236] via-[#131A2A] to-[#171B2A] border-slate-700/80'
                  : 'bg-gradient-to-br from-stone-50 via-white to-orange-50/50 border-stone-200'
              }`}
              style={{ borderTop: `5px solid ${activeAccent.primary}` }}
            >
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
                <div className="lg:col-span-7 space-y-3.5 text-left">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-extrabold uppercase tracking-wider border"
                      style={{
                        backgroundColor: `${activeAccent.primary}1A`,
                        color: isDarkUi ? '#FDBA74' : activeAccent.primary,
                        borderColor: `${activeAccent.primary}45`,
                      }}
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>{dynamicInfo.subject || 'Infographie Globale du Cours'}</span>
                    </span>
                    {dynamicInfo.sourceFiles.length > 0 && (
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                          isDarkUi
                            ? 'bg-slate-800/80 border-slate-700 text-slate-300'
                            : 'bg-white border-stone-200 text-stone-600'
                        }`}
                      >
                        <FileText className="w-3 h-3 text-sky-400" />
                        <span>
                          {dynamicInfo.sourceFiles.length > 1
                            ? `${dynamicInfo.sourceFiles.length} fichiers inclus`
                            : dynamicInfo.sourceFiles[0]}
                        </span>
                      </span>
                    )}
                  </div>

                  <h1 className="text-2xl sm:text-3xl md:text-4xl font-black tracking-tight leading-tight">
                    <MathText text={dynamicInfo.title} />
                  </h1>

                  {dynamicInfo.subtitle && (
                    <p
                      className={`text-sm sm:text-base leading-relaxed ${
                        isDarkUi ? 'text-slate-300' : 'text-stone-600'
                      }`}
                    >
                      <MathText text={dynamicInfo.subtitle} />
                    </p>
                  )}

                  {dynamicInfo.sourceFiles.length > 1 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {dynamicInfo.sourceFiles.map((fName, idx) => (
                        <span
                          key={idx}
                          className={`text-[10px] font-medium px-2 py-0.5 rounded-md border ${
                            isDarkUi
                              ? 'bg-[#0E1320] border-slate-700/80 text-slate-400'
                              : 'bg-stone-100 border-stone-200 text-stone-600'
                          }`}
                        >
                          {fName}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Illustration IA de couverture (avec repli vectoriel animé) */}
                <div className="lg:col-span-5">
                  <SafeAiIllustration
                    rawUrl={dynamicInfo.heroImageUrl}
                    alt={dynamicInfo.title}
                    className="w-full h-44 sm:h-52 object-cover rounded-2xl border border-white/10 shadow-xl"
                    onZoom={(url, caption) => setLightboxImage({ url, caption })}
                    fallback={
                      <HeroVectorBackdrop
                        primaryColor={activeAccent.primary}
                        palette={activeAccent.palette}
                        isDark={isDarkUi}
                        animated={activeAnimations}
                        stepsCount={totalSteps}
                      />
                    }
                  />
                </div>
              </div>
            </div>

            {/* 2. CHAÎNE VISUELLE ANIMÉE À FLÈCHES (VUE GLOBALE DU PARCOURS) */}
            {dynamicInfo.flowChain.length >= 2 && (
              <div
                className={`rounded-2xl p-4 sm:p-5 border space-y-3 ${
                  isDarkUi
                    ? 'bg-[#171E2E]/90 border-slate-700/80'
                    : 'bg-stone-50/90 border-stone-200'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 ${
                      isDarkUi ? 'text-sky-300' : 'text-sky-700'
                    }`}
                  >
                    <Compass className="w-3.5 h-3.5" />
                    <span>Architecture globale du cours (cliquez une étape)</span>
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-y-3 gap-x-1.5">
                  {dynamicInfo.flowChain.map((node, idx) => {
                    const nodeColor = activeAccent.palette[idx % activeAccent.palette.length];
                    const isLast = idx === dynamicInfo.flowChain.length - 1;
                    return (
                      <React.Fragment key={idx}>
                        <button
                          type="button"
                          onClick={() => scrollToSection(idx)}
                          className={`group inline-flex items-center gap-2 px-3 py-2 rounded-xl border text-left transition-all hover:-translate-y-0.5 cursor-pointer ${
                            isDarkUi
                              ? 'bg-[#101522] border-slate-700/90 hover:border-slate-500 text-slate-100'
                              : 'bg-white border-stone-200 hover:border-stone-400 text-stone-800 shadow-2xs'
                          }`}
                        >
                          <span
                            className="w-6 h-6 rounded-lg flex items-center justify-center text-white text-xs font-black shrink-0"
                            style={{ backgroundColor: nodeColor }}
                          >
                            {idx + 1}
                          </span>
                          <div className="min-w-0">
                            <div className="text-xs font-bold leading-tight truncate max-w-[175px]">
                              {node.label}
                            </div>
                            {node.detail && (
                              <div
                                className={`text-[10px] truncate max-w-[175px] ${
                                  isDarkUi ? 'text-slate-400' : 'text-stone-500'
                                }`}
                              >
                                {node.detail}
                              </div>
                            )}
                          </div>
                        </button>
                        {!isLast && (
                          <div className="flex items-center px-0.5" aria-hidden="true">
                            <ArrowRight
                              className={`w-4 h-4 shrink-0 ${activeAnimations ? 'infog-arrow-x' : ''}`}
                              style={{ color: nodeColor }}
                            />
                          </div>
                        )}
                      </React.Fragment>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 3. SCHÉMA SVG VECTORIEL DIRECT SI PRÉSENT */}
            {dynamicInfo.svgDrawing && (
              <div
                className={`w-full rounded-2xl p-4 border flex flex-col items-center justify-center overflow-hidden ${
                  isDarkUi ? 'bg-white border-slate-700' : 'bg-stone-50 border-stone-200'
                }`}
              >
                <div className="text-xs font-bold text-stone-600 uppercase tracking-wider mb-2">
                  Schéma Vectoriel
                </div>
                <div
                  className="w-full max-h-[420px] flex items-center justify-center overflow-auto"
                  dangerouslySetInnerHTML={{ __html: sanitizeSvg(dynamicInfo.svgDrawing) }}
                />
              </div>
            )}

            {/* 4. BANDEAU DE CHIFFRES CLÉS / REPÈRES / LOIS */}
            {dynamicInfo.metrics.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                {dynamicInfo.metrics.map((m, idx) => {
                  const accentColor = activeAccent.palette[idx % activeAccent.palette.length];
                  return (
                    <div
                      key={idx}
                      className={`rounded-2xl p-4 border flex flex-col items-center justify-center text-center transition-all hover:-translate-y-0.5 ${
                        isDarkUi
                          ? 'bg-[#192030] border-slate-700/75 hover:border-slate-500'
                          : 'bg-stone-50 border-stone-200 hover:bg-stone-100/80'
                      }`}
                      style={{ borderTop: `4px solid ${accentColor}` }}
                    >
                      <div className="text-lg sm:text-2xl font-black mb-1 leading-tight" style={{ color: accentColor }}>
                        <MathText text={m.value} />
                      </div>
                      <span
                        className={`text-xs font-semibold leading-snug ${
                          isDarkUi ? 'text-slate-300' : 'text-stone-600'
                        }`}
                      >
                        <MathText text={m.label} />
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            {/* 5. TOUTES LES PARTIES DU COURS (AFFICHE ILLUSTRÉE / PARCOURS / GRILLE) */}
            {dynamicInfo.steps.length > 0 && (
              <div
                className={
                  layoutMode === 'bento'
                    ? 'grid grid-cols-1 md:grid-cols-2 gap-4'
                    : 'space-y-4'
                }
              >
                {dynamicInfo.steps.map((step, idx) => {
                  const isLast = idx === dynamicInfo.steps.length - 1;
                  const stepColor = activeAccent.palette[idx % activeAccent.palette.length];
                  const isChecked = checkedSteps.has(step.number);
                  const isPosterWide = layoutMode === 'poster';

                  return (
                    <div
                      id={`infographie-section-${idx}`}
                      key={`${step.number}-${idx}`}
                      className="relative flex flex-col"
                    >
                      <div
                        className={`group w-full h-full rounded-2xl border p-5 sm:p-6 transition-all ${
                          isDarkUi
                            ? isChecked
                              ? 'bg-emerald-500/10 border-emerald-500/45'
                              : 'bg-[#181F2F] border-slate-700/75 hover:border-slate-500'
                            : isChecked
                            ? 'bg-emerald-50/70 border-emerald-300'
                            : 'bg-stone-50/70 border-stone-200 hover:bg-white hover:shadow-md'
                        }`}
                        style={{ borderLeft: `5px solid ${isChecked ? '#10B981' : stepColor}` }}
                      >
                        <div className={isPosterWide ? 'grid grid-cols-1 md:grid-cols-12 gap-5 items-start' : 'space-y-4'}>
                          {/* Vignette visuelle (petite image IA OU vignette SVG thématique) */}
                          <div className={isPosterWide ? 'md:col-span-4 lg:col-span-3' : 'w-full'}>
                            <SafeAiIllustration
                              rawUrl={step.imageUrl}
                              alt={step.title}
                              className="w-full h-36 sm:h-40 object-cover rounded-2xl border border-white/10 shadow-md"
                              onZoom={(url, caption) => setLightboxImage({ url, caption })}
                              fallback={
                                <SectionVectorVignette
                                  color={isChecked ? '#10B981' : stepColor}
                                  iconKey={step.icon}
                                  stepNumber={step.number}
                                  isDark={isDarkUi}
                                  animated={activeAnimations}
                                />
                              }
                            />
                          </div>

                          {/* Contenu pédagogique détaillé */}
                          <div className={`${isPosterWide ? 'md:col-span-8 lg:col-span-9' : ''} space-y-3 min-w-0`}>
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2 min-w-0">
                                <span
                                  className="w-7 h-7 rounded-xl flex items-center justify-center text-white font-black text-xs shrink-0"
                                  style={{ backgroundColor: isChecked ? '#10B981' : stepColor }}
                                >
                                  {isChecked ? <Check className="w-4 h-4" /> : step.number}
                                </span>
                                <h3 className="font-extrabold text-base sm:text-lg leading-snug">
                                  <MathText text={step.title} />
                                </h3>
                                {step.badge && (
                                  <span
                                    className="text-[10px] font-extrabold px-2.5 py-0.5 rounded-full uppercase tracking-wider"
                                    style={{
                                      backgroundColor: `${stepColor}20`,
                                      color: isDarkUi ? '#F8FAFC' : stepColor,
                                      border: `1px solid ${stepColor}50`,
                                    }}
                                  >
                                    {step.badge}
                                  </span>
                                )}
                              </div>

                              {!isExporting && (
                                <button
                                  type="button"
                                  onClick={() => toggleStepDone(step.number)}
                                  title={isChecked ? 'Marquer à relire' : 'Marquer cette partie comme comprise'}
                                  className={`shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${
                                    isChecked
                                      ? 'bg-emerald-500/20 border-emerald-500/45 text-emerald-400'
                                      : isDarkUi
                                      ? 'bg-slate-800/80 border-slate-700 text-slate-400 hover:text-emerald-300 hover:border-emerald-500/40'
                                      : 'bg-white border-stone-200 text-stone-500 hover:text-emerald-700 hover:border-emerald-400'
                                  }`}
                                >
                                  {isChecked ? 'Compris' : 'Valider'}
                                </button>
                              )}
                            </div>

                            {/* Résumé de la partie */}
                            {step.summary && (
                              <p
                                className={`text-xs sm:text-sm leading-relaxed font-medium ${
                                  isDarkUi ? 'text-slate-200' : 'text-stone-700'
                                }`}
                              >
                                <MathText text={step.summary} />
                              </p>
                            )}

                            {/* Points détaillés structurés */}
                            {step.points.length > 0 ? (
                              <ul className="space-y-1.5 pt-0.5">
                                {step.points.map((pt, pIdx) => (
                                  <li
                                    key={pIdx}
                                    className={`flex items-start gap-2 text-xs sm:text-sm leading-relaxed ${
                                      isDarkUi ? 'text-slate-300' : 'text-stone-700'
                                    }`}
                                  >
                                    <span
                                      className="w-1.5 h-1.5 rounded-full mt-2 shrink-0"
                                      style={{ backgroundColor: stepColor }}
                                    />
                                    <span className="min-w-0 flex-1">
                                      <MathText text={pt} />
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              !step.summary &&
                              step.description && (
                                <div
                                  className={`text-xs sm:text-sm leading-relaxed whitespace-pre-line break-words ${
                                    isDarkUi ? 'text-slate-300' : 'text-stone-700'
                                  }`}
                                >
                                  <MathText text={step.description} />
                                </div>
                              )
                            )}

                            {/* Formule / Règle clé */}
                            {step.formula && (
                              <div
                                className={`rounded-xl px-3.5 py-2.5 border flex items-start gap-2.5 ${
                                  isDarkUi
                                    ? 'bg-[#0E1320] border-indigo-500/35 text-indigo-200'
                                    : 'bg-indigo-50/70 border-indigo-200 text-indigo-950'
                                }`}
                              >
                                <FunctionSquare className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
                                <div className="text-xs sm:text-sm font-semibold min-w-0 flex-1">
                                  <MathText text={step.formula} />
                                </div>
                              </div>
                            )}

                            {/* Exemple concret */}
                            {step.example && (
                              <div
                                className={`rounded-xl px-3.5 py-2.5 border flex items-start gap-2.5 ${
                                  isDarkUi
                                    ? 'bg-emerald-500/8 border-emerald-500/30 text-emerald-100'
                                    : 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                                }`}
                              >
                                <BookmarkCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                                <div className="text-xs leading-relaxed min-w-0 flex-1">
                                  <strong className="font-bold mr-1">Exemple :</strong>
                                  <MathText text={step.example} />
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Flèche directionnelle animée reliant vers la partie suivante */}
                      {layoutMode !== 'bento' && !isLast && (
                        <div className="flex flex-col items-center justify-center py-2">
                          <div className="flex items-center gap-2">
                            <svg width="24" height="28" viewBox="0 0 24 28" aria-hidden="true">
                              <line
                                x1="12"
                                y1="2"
                                x2="12"
                                y2="22"
                                stroke={stepColor}
                                strokeWidth="2.5"
                                strokeDasharray="4 4"
                                className={activeAnimations ? 'infog-dash-flow' : ''}
                              />
                              <path
                                d="M6 17 L12 24 L18 17"
                                fill="none"
                                stroke={stepColor}
                                strokeWidth="2.5"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                className={activeAnimations ? 'infog-arrow-y' : ''}
                              />
                            </svg>
                            {step.connectionLabel && (
                              <span
                                className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${
                                  isDarkUi
                                    ? 'bg-[#141A29] border-slate-700 text-slate-300'
                                    : 'bg-stone-100 border-stone-200 text-stone-600'
                                }`}
                              >
                                {step.connectionLabel}
                              </span>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* 6. TABLEAU COMPARATIF VISUEL (SI PRÉSENT DANS LE COURS) */}
            {dynamicInfo.comparison && (
              <div className="space-y-3 pt-1">
                <div
                  className={`flex items-center gap-2 text-xs font-black uppercase tracking-wider pl-1 ${
                    isDarkUi ? 'text-sky-300' : 'text-sky-800'
                  }`}
                >
                  <Table2 className="w-4 h-4 text-sky-400" />
                  <span>{dynamicInfo.comparison.title || 'Tableau Comparatif'}</span>
                </div>
                <div
                  className={`w-full overflow-x-auto rounded-2xl border ${
                    isDarkUi ? 'border-slate-700/80 bg-[#171E2E]' : 'border-stone-200 bg-white'
                  }`}
                >
                  <table className="w-full text-left border-collapse text-xs sm:text-sm">
                    <thead>
                      <tr
                        className={
                          isDarkUi ? 'bg-[#101522] text-slate-200' : 'bg-stone-100 text-stone-800'
                        }
                      >
                        {dynamicInfo.comparison.columns.map((col, cIdx) => (
                          <th
                            key={cIdx}
                            className={`px-4 py-3 font-extrabold border-b ${
                              isDarkUi ? 'border-slate-700/80' : 'border-stone-200'
                            }`}
                          >
                            <MathText text={col} />
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {dynamicInfo.comparison.rows.map((row, rIdx) => (
                        <tr
                          key={rIdx}
                          className={
                            isDarkUi
                              ? rIdx % 2 === 0
                                ? 'bg-[#171E2E]'
                                : 'bg-[#141A28]'
                              : rIdx % 2 === 0
                              ? 'bg-white'
                              : 'bg-stone-50/70'
                          }
                        >
                          {row.map((cell, cIdx) => (
                            <td
                              key={cIdx}
                              className={`px-4 py-2.5 border-b leading-relaxed ${
                                isDarkUi
                                  ? 'border-slate-800 text-slate-300'
                                  : 'border-stone-200/80 text-stone-700'
                              } ${cIdx === 0 ? 'font-bold' : ''}`}
                            >
                              <MathText text={cell} />
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* 7. POINTS D'ATTENTION & RÈGLES D'OR */}
            {dynamicInfo.highlights.length > 0 && (
              <div className="space-y-3 pt-1">
                <div
                  className={`flex items-center gap-2 text-xs font-black uppercase tracking-wider pl-1 ${
                    isDarkUi ? 'text-orange-300' : 'text-stone-700'
                  }`}
                >
                  <TrendingUp className="w-4 h-4 text-orange-500" />
                  <span>Points d'Attention & Règles d'Or</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {dynamicInfo.highlights.map((h, idx) => {
                    const isTip = h.type === 'tip';
                    const isWarn = h.type === 'warning';
                    const boxClass = isDarkUi
                      ? isTip
                        ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-100'
                        : isWarn
                        ? 'border-amber-500/35 bg-amber-500/10 text-amber-100'
                        : 'border-sky-500/35 bg-sky-500/10 text-sky-100'
                      : isTip
                      ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
                      : isWarn
                      ? 'border-amber-200 bg-amber-50/70 text-amber-900'
                      : 'border-blue-200 bg-blue-50/70 text-blue-900';

                    const IconComp = isTip ? Lightbulb : isWarn ? AlertTriangle : Info;

                    return (
                      <div key={idx} className={`p-4 rounded-2xl border flex items-start gap-3 ${boxClass}`}>
                        <IconComp className="w-4 h-4 shrink-0 mt-0.5" />
                        <div className="text-xs sm:text-sm leading-relaxed min-w-0 flex-1">
                          {h.title && (
                            <strong className="block font-bold mb-1">
                              <MathText text={h.title} />
                            </strong>
                          )}
                          <MathText text={h.text} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 8. SYNTHÈSE CLÉ */}
            {dynamicInfo.conclusion && (
              <div
                className={`rounded-2xl p-5 border flex items-start gap-3.5 ${
                  isDarkUi
                    ? 'bg-orange-500/10 border-orange-500/35 text-slate-100'
                    : 'bg-gradient-to-r from-orange-50 via-amber-50 to-orange-50 border-orange-200/80 text-stone-800'
                }`}
              >
                <Sparkles className="w-5 h-5 text-orange-400 shrink-0 mt-0.5" />
                <div className="text-xs sm:text-sm font-medium leading-relaxed min-w-0 flex-1">
                  <strong
                    className={`block font-bold mb-0.5 ${isDarkUi ? 'text-orange-300' : 'text-orange-950'}`}
                  >
                    Synthèse Globale
                  </strong>
                  <MathText text={dynamicInfo.conclusion} />
                </div>
              </div>
            )}

            {/* Pied de page officiel */}
            <div
              className={`pt-4 border-t flex flex-wrap items-center justify-between gap-2 text-xs font-medium ${
                isDarkUi ? 'border-slate-700/70 text-slate-400' : 'border-stone-200 text-stone-500'
              }`}
            >
              <span>StudyCloud • Studio Infographique Visuel</span>
              <span className={isDarkUi ? 'font-bold text-slate-200' : 'font-bold text-stone-700'}>
                {totalSteps > 0 ? `${totalSteps} Parties Complètes` : 'Généré par IA'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Lightbox zoom sur une illustration IA */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-[10000] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setLightboxImage(null)}
        >
          <div
            className="relative max-w-4xl w-full flex flex-col items-center gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setLightboxImage(null)}
              className="self-end p-2 rounded-xl bg-zinc-900/90 border border-zinc-700 text-white hover:bg-zinc-800 cursor-pointer"
              title="Fermer"
            >
              <X className="w-5 h-5" />
            </button>
            <img
              src={lightboxImage.url}
              alt={lightboxImage.caption}
              className="max-h-[80vh] max-w-full object-contain rounded-2xl shadow-2xl border border-white/10"
            />
            <p className="text-xs sm:text-sm text-zinc-300 font-semibold text-center">
              {lightboxImage.caption}
            </p>
          </div>
        </div>
      )}
    </div>
  );

  return posterContent;
}
