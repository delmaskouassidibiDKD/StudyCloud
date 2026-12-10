import { useState, useMemo, useCallback, useEffect } from 'react';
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
  Palette,
  Loader2,
  Sun,
  Moon,
  LayoutGrid,
  List,
  CheckCircle2
} from 'lucide-react';
import { exportHtmlElementToPdf, exportElementToPng } from '../../utils/exportStudyPdf';
import { MathText } from '../MathText';
import { sanitizeSvg } from '../../utils/sanitizeHtml';

const THEME_STORAGE_KEY = 'studycloud-creation-theme';

interface InfographicStep {
  number: number;
  title: string;
  description: string;
  badge?: string;
  color: string;
}

interface InfographicMetric {
  value: string;
  label: string;
  color?: string;
}

interface InfographicHighlight {
  type: 'tip' | 'warning' | 'info';
  title?: string;
  text: string;
}

interface NormalizedInfographic {
  title: string;
  subtitle: string;
  svgDrawing?: string;
  metrics: InfographicMetric[];
  steps: InfographicStep[];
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
    palette: ['#F97316', '#3B82F6', '#10B981', '#8B5CF6', '#EC4899', '#06B6D4', '#F59E0B', '#14B8A6']
  },
  {
    id: 'ocean',
    label: 'Océan',
    primary: '#0EA5E9',
    palette: ['#0EA5E9', '#2563EB', '#06B6D4', '#0D9488', '#4F46E5', '#0284C7', '#14B8A6', '#6366F1']
  },
  {
    id: 'emerald',
    label: 'Émeraude',
    primary: '#10B981',
    palette: ['#10B981', '#059669', '#0D9488', '#3B82F6', '#14B8A6', '#22C55E', '#0891B2', '#65A30D']
  },
  {
    id: 'royal',
    label: 'Royal',
    primary: '#8B5CF6',
    palette: ['#8B5CF6', '#EC4899', '#6366F1', '#A855F7', '#F43F5E', '#3B82F6', '#D946EF', '#14B8A6']
  }
];

function normalizeInfographicData(data: any, defaultTitle?: string): NormalizedInfographic | null {
  if (!data || typeof data !== 'object') return null;

  const raw =
    data.infographic && typeof data.infographic === 'object'
      ? data.infographic
      : data.content && typeof data.content === 'object'
      ? data.content
      : data;

  const title = raw.title || raw.mainTitle || defaultTitle;
  const subtitle = raw.subtitle || raw.description || raw.overview || raw.desc || '';
  const svgDrawing = raw.svg_drawing || raw.svgDrawing || raw.svg || undefined;

  const defaultColors = ACCENT_THEMES[0].palette;

  const rawMetricsCandidates = [raw.metrics, raw.key_figures, data?.metrics, data?.key_figures];
  const foundMetrics = rawMetricsCandidates.find((m) => Array.isArray(m) && m.length > 0) || [];
  const metrics: InfographicMetric[] = (foundMetrics as any[])
    .map((m: any, idx: number) => ({
      value: String(m.value || m.val || m.chiffre || ''),
      label: String(m.label || m.titre || m.title || m.nom || ''),
      color: m.color || defaultColors[idx % defaultColors.length]
    }))
    .filter((m: InfographicMetric) => m.value || m.label);

  const rawStepsCandidates = [
    raw.steps,
    raw.sections,
    raw.etapes,
    raw.branches,
    raw.keyConcepts,
    raw.points,
    raw.keyPoints,
    data?.steps,
    data?.sections
  ];
  const foundSteps = rawStepsCandidates.find((arr) => Array.isArray(arr) && arr.length > 0);
  const steps: InfographicStep[] = [];

  if (Array.isArray(foundSteps) && foundSteps.length > 0) {
    foundSteps.forEach((s: any, idx: number) => {
      const num = s.step || s.step_number || s.number || s.etape || idx + 1;
      const color = s.color || defaultColors[idx % defaultColors.length];
      if (typeof s === 'string') {
        steps.push({
          number: num,
          title: `Étape ${num}`,
          description: s,
          color
        });
      } else if (s && typeof s === 'object') {
        steps.push({
          number: num,
          title: s.heading || s.title || s.titre || s.branch_title || s.pillTitle || `Étape ${num}`,
          description:
            s.description ||
            s.desc ||
            s.body ||
            s.content ||
            (Array.isArray(s.nodes) ? s.nodes.join('\n\n') : '') ||
            '',
          badge: s.badge || s.tag || undefined,
          color
        });
      }
    });
  }

  if (steps.length === 0 && metrics.length === 0) {
    return null;
  }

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
      type: (h.type === 'tip' || h.type === 'success'
        ? 'tip'
        : h.type === 'warning'
        ? 'warning'
        : 'info') as 'tip' | 'warning' | 'info',
      title: h.title || h.heading || undefined,
      text: h.text || h.message || h.content || ''
    }))
    .filter((h: InfographicHighlight) => h.text);

  const conclusion =
    raw.conclusion || raw.key_takeaway || raw.takeaway || raw.bilan || raw.summaryBox || '';

  return {
    title: title || 'Infographie Pédagogique',
    subtitle,
    svgDrawing,
    metrics,
    steps,
    highlights,
    conclusion
  };
}

export default function Infographie({ data, title }: { data?: any; title?: string }) {
  const dynamicInfo = useMemo(() => normalizeInfographicData(data, title), [data, title]);

  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'light' || saved === 'dark') return saved;
    }
    return 'dark';
  });
  const [accentId, setAccentId] = useState<string>('orange');
  const [layoutMode, setLayoutMode] = useState<'timeline' | 'bento'>('timeline');
  const [zoomLevel, setZoomLevel] = useState(100);
  const [checkedSteps, setCheckedSteps] = useState<Set<number>>(new Set());
  const [showPalettePicker, setShowPalettePicker] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isExportingPng, setIsExportingPng] = useState(false);
  const [downloadedType, setDownloadedType] = useState<'pdf' | 'png' | null>(null);
  const [forceLightForPdf, setForceLightForPdf] = useState(false);

  useEffect(() => {
    setCheckedSteps(new Set());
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

  const toggleStepDone = useCallback((stepNum: number) => {
    setCheckedSteps((prev) => {
      const next = new Set(prev);
      if (next.has(stepNum)) next.delete(stepNum);
      else next.add(stepNum);
      return next;
    });
  }, []);

  const activeAccent = useMemo(
    () => ACCENT_THEMES.find((t) => t.id === accentId) || ACCENT_THEMES[0],
    [accentId]
  );

  const isDarkUi = theme === 'dark';
  const isDarkCard = isDarkUi && !forceLightForPdf;

  const handleDownloadPdf = async () => {
    if (!dynamicInfo || isExportingPdf) return;
    const prevZoom = zoomLevel;
    try {
      setIsExportingPdf(true);
      setZoomLevel(100);
      if (isDarkUi) {
        setForceLightForPdf(true);
      }
      await new Promise((r) => setTimeout(r, 120));
      await exportHtmlElementToPdf('infographie-printable-card', dynamicInfo.title || 'Infographie');
      setDownloadedType('pdf');
      setTimeout(() => setDownloadedType(null), 2500);
    } catch (err) {
      console.error('Erreur export PDF infographie:', err);
    } finally {
      setForceLightForPdf(false);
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
      await new Promise((r) => setTimeout(r, 100));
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
              Conception de votre infographie visuelle...
            </h2>
            <p className="text-xs sm:text-sm text-slate-400 max-w-md mx-auto leading-relaxed">
              L'agent IA extrait les chiffres clés, les étapes et les points essentiels de votre document.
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
                new CustomEvent('trigger-creation-generate', { detail: { type: 'infographie' } })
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
  const cardMaxWidthPx = Math.round((860 * zoomLevel) / 100);

  return (
    <div
      id="module-infographie"
      data-theme={theme}
      className="w-full max-w-6xl mx-auto px-3 sm:px-6 pt-3 pb-16 flex flex-col items-center space-y-5"
    >
      {/* Barre d'outils Studio collante */}
      <div
        id="infographie-toolbar"
        className={`sticky top-2 z-30 w-full max-w-4xl flex flex-wrap items-center justify-between gap-2.5 p-2.5 rounded-2xl border backdrop-blur-md shadow-lg ${
          isDarkUi
            ? 'bg-[#141824]/95 border-slate-700/90 text-slate-100'
            : 'bg-white/95 border-stone-200 text-stone-800'
        }`}
      >
        {/* Switch Mise en page (Chronologie / Bento) + progression */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            className={`inline-flex items-center p-0.5 rounded-xl border ${
              isDarkUi ? 'bg-[#0B0F1A] border-slate-700' : 'bg-stone-100 border-stone-200'
            }`}
          >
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
              <span className="hidden sm:inline">Chronologie</span>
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
              title="Vue Grille Bento 2 colonnes"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Bento</span>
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

        {/* Contrôles Zoom, Palette, Thème et Exports */}
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Zoom propre sans coupure gauche */}
          <div
            className={`hidden sm:flex items-center rounded-xl p-0.5 border text-xs ${
              isDarkUi ? 'bg-[#0B0F1A] border-slate-700' : 'bg-stone-100 border-stone-200'
            }`}
          >
            <button
              id="btn-infographie-zoom-out"
              type="button"
              onClick={() => setZoomLevel((z) => Math.max(75, z - 10))}
              className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                isDarkUi ? 'hover:bg-slate-800 text-slate-300' : 'hover:bg-stone-200 text-stone-700'
              }`}
              title="Réduire la largeur"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="px-1.5 font-mono font-bold min-w-[38px] text-center">{zoomLevel}%</span>
            <button
              id="btn-infographie-zoom-in"
              type="button"
              onClick={() => setZoomLevel((z) => Math.min(130, z + 10))}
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
            title={isDarkUi ? 'Passer en mode clair papier' : 'Passer en mode sombre Studio'}
          >
            {isDarkUi ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          {/* Export PNG HD */}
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
            title="Télécharger en image PNG HD"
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
                <span>PNG</span>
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
            title="Télécharger l'infographie en PDF A4 propre"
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

      {/* Affiche / Poster Infographique */}
      <div className="w-full flex justify-center">
        <div
          id="infographie-image-wrapper"
          style={{ maxWidth: `${cardMaxWidthPx}px` }}
          className="w-full transition-all duration-200"
        >
          <div
            id="infographie-printable-card"
            className={`w-full rounded-3xl p-5 sm:p-8 md:p-10 shadow-2xl border space-y-7 transition-colors ${
              isDarkCard
                ? 'bg-[#141824] border-slate-700/80 text-slate-100'
                : 'bg-white border-stone-200 text-stone-900'
            }`}
          >
            {/* Bannière héroïque de l'affiche */}
            <div
              className={`rounded-2xl p-6 sm:p-7 border text-center space-y-3 relative overflow-hidden ${
                isDarkCard
                  ? 'bg-gradient-to-br from-[#1B2235] via-[#151C2C] to-[#1A1D2B] border-slate-700/80'
                  : 'bg-gradient-to-br from-stone-50 via-white to-orange-50/40 border-stone-200'
              }`}
              style={{ borderTop: `5px solid ${activeAccent.primary}` }}
            >
              <div
                className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full text-xs font-extrabold uppercase tracking-wider border"
                style={{
                  backgroundColor: `${activeAccent.primary}1A`,
                  color: isDarkCard ? '#FDBA74' : activeAccent.primary,
                  borderColor: `${activeAccent.primary}45`
                }}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Infographie Pédagogique</span>
              </div>

              <h1 className="text-2xl sm:text-3xl font-black tracking-tight leading-tight">
                <MathText text={dynamicInfo.title} />
              </h1>

              {dynamicInfo.subtitle && (
                <p
                  className={`text-sm sm:text-base max-w-2xl mx-auto leading-relaxed ${
                    isDarkCard ? 'text-slate-300' : 'text-stone-600'
                  }`}
                >
                  <MathText text={dynamicInfo.subtitle} />
                </p>
              )}
            </div>

            {/* Schéma SVG vectoriel direct si présent */}
            {dynamicInfo.svgDrawing && (
              <div
                className={`w-full rounded-2xl p-4 border flex flex-col items-center justify-center overflow-hidden ${
                  isDarkCard ? 'bg-white border-slate-700' : 'bg-stone-50 border-stone-200'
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

            {/* Bandeau de chiffres clés / repères visuels */}
            {dynamicInfo.metrics.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                {dynamicInfo.metrics.map((m, idx) => {
                  const accentColor = activeAccent.palette[idx % activeAccent.palette.length];
                  return (
                    <div
                      key={idx}
                      className={`rounded-2xl p-4 border flex flex-col items-center justify-center text-center transition-all ${
                        isDarkCard
                          ? 'bg-[#1B2131] border-slate-700/75 hover:border-slate-500'
                          : 'bg-stone-50 border-stone-200 hover:bg-stone-100/70'
                      }`}
                      style={{ borderTop: `4px solid ${accentColor}` }}
                    >
                      <div className="text-xl sm:text-2xl font-black mb-1" style={{ color: accentColor }}>
                        <MathText text={m.value} />
                      </div>
                      <span
                        className={`text-xs font-bold leading-snug ${
                          isDarkCard ? 'text-slate-300' : 'text-stone-600'
                        }`}
                      >
                        <MathText text={m.label} />
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Étapes : Chronologie verticale OU Grille Bento 2 colonnes */}
            {dynamicInfo.steps.length > 0 && (
              <div
                className={
                  layoutMode === 'bento'
                    ? 'grid grid-cols-1 md:grid-cols-2 gap-4'
                    : 'space-y-3.5'
                }
              >
                {dynamicInfo.steps.map((step, idx) => {
                  const isLast = idx === dynamicInfo.steps.length - 1;
                  const stepColor = activeAccent.palette[idx % activeAccent.palette.length];
                  const isChecked = checkedSteps.has(step.number);

                  return (
                    <div key={`${step.number}-${idx}`} className="relative flex flex-col">
                      <div
                        className={`w-full h-full flex items-start gap-4 p-5 rounded-2xl border transition-all ${
                          isDarkCard
                            ? isChecked
                              ? 'bg-emerald-500/10 border-emerald-500/45'
                              : 'bg-[#1B2131] border-slate-700/75 hover:border-slate-500'
                            : isChecked
                            ? 'bg-emerald-50/60 border-emerald-300'
                            : 'bg-stone-50/80 border-stone-200 hover:bg-stone-100/80'
                        }`}
                        style={{ borderLeft: `5px solid ${isChecked ? '#10B981' : stepColor}` }}
                      >
                        <div
                          className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl flex items-center justify-center text-white font-black text-base sm:text-lg shadow-sm shrink-0"
                          style={{ backgroundColor: isChecked ? '#10B981' : stepColor }}
                        >
                          {isChecked ? <Check className="w-5 h-5" /> : step.number}
                        </div>

                        <div className="flex-1 space-y-2 min-w-0">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2 min-w-0">
                              <h3 className="font-bold text-base sm:text-lg leading-snug">
                                <MathText text={step.title} />
                              </h3>
                              {step.badge && (
                                <span
                                  className="text-[11px] font-bold px-2.5 py-0.5 rounded-full uppercase tracking-wider"
                                  style={{
                                    backgroundColor: `${stepColor}20`,
                                    color: isDarkCard ? '#F8FAFC' : stepColor,
                                    border: `1px solid ${stepColor}50`
                                  }}
                                >
                                  {step.badge}
                                </span>
                              )}
                            </div>

                            {!isExportingPdf && !isExportingPng && (
                              <button
                                type="button"
                                onClick={() => toggleStepDone(step.number)}
                                title={isChecked ? 'Marquer à relire' : 'Marquer cette étape comme comprise'}
                                className={`shrink-0 px-2 py-1 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${
                                  isChecked
                                    ? 'bg-emerald-500/20 border-emerald-500/45 text-emerald-400'
                                    : isDarkCard
                                    ? 'bg-slate-800/80 border-slate-700 text-slate-400 hover:text-emerald-300 hover:border-emerald-500/40'
                                    : 'bg-white border-stone-200 text-stone-500 hover:text-emerald-700 hover:border-emerald-400'
                                }`}
                              >
                                {isChecked ? 'Compris' : 'Valider'}
                              </button>
                            )}
                          </div>

                          <div
                            className={`text-xs sm:text-sm leading-relaxed whitespace-pre-line break-words ${
                              isDarkCard ? 'text-slate-300' : 'text-stone-700'
                            }`}
                          >
                            <MathText text={step.description} />
                          </div>
                        </div>
                      </div>

                      {layoutMode === 'timeline' && !isLast && (
                        <div className="flex justify-center py-1">
                          <div
                            className={`w-0.5 h-5 flex items-center justify-center ${
                              isDarkCard ? 'bg-slate-700' : 'bg-stone-300'
                            }`}
                          >
                            <ArrowDown
                              className={`w-3 h-3 mt-5 ${isDarkCard ? 'text-slate-500' : 'text-stone-400'}`}
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Points d'attention & règles d'or */}
            {dynamicInfo.highlights.length > 0 && (
              <div className="space-y-3 pt-1">
                <div
                  className={`flex items-center gap-2 text-xs font-black uppercase tracking-wider pl-1 ${
                    isDarkCard ? 'text-orange-300' : 'text-stone-700'
                  }`}
                >
                  <TrendingUp className="w-4 h-4 text-orange-500" />
                  <span>Points d'Attention & Règles d'Or</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {dynamicInfo.highlights.map((h, idx) => {
                    const isTip = h.type === 'tip';
                    const isWarn = h.type === 'warning';
                    const boxClass = isDarkCard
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

            {/* Synthèse clé */}
            {dynamicInfo.conclusion && (
              <div
                className={`rounded-2xl p-5 border flex items-start gap-3.5 ${
                  isDarkCard
                    ? 'bg-orange-500/10 border-orange-500/35 text-slate-100'
                    : 'bg-gradient-to-r from-orange-50 via-amber-50 to-orange-50 border-orange-200/80 text-stone-800'
                }`}
              >
                <Sparkles className="w-5 h-5 text-orange-400 shrink-0 mt-0.5" />
                <div className="text-xs sm:text-sm font-medium leading-relaxed min-w-0 flex-1">
                  <strong
                    className={`block font-bold mb-0.5 ${isDarkCard ? 'text-orange-300' : 'text-orange-950'}`}
                  >
                    Synthèse Clé
                  </strong>
                  <MathText text={dynamicInfo.conclusion} />
                </div>
              </div>
            )}

            {/* Pied de page officiel */}
            <div
              className={`pt-4 border-t flex items-center justify-between text-xs font-medium ${
                isDarkCard ? 'border-slate-700/70 text-slate-400' : 'border-stone-200 text-stone-500'
              }`}
            >
              <span>StudyCloud • Studio Pédagogique Visuel</span>
              <span className={isDarkCard ? 'font-bold text-slate-200' : 'font-bold text-stone-700'}>
                {totalSteps > 0 ? `${totalSteps} Étapes Structurées` : 'Généré par IA'}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
