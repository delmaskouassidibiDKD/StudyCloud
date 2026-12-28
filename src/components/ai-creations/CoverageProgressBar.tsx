import { ArrowRight, CheckCircle2, Layers, Sparkles } from 'lucide-react';

export interface ProgressiveCoverageInfo {
  partIndex: number;
  totalParts: number;
  partLabel: string;
  rangeLabel: string;
  coveredParts: number[];
  coveredPartsCount: number;
  nextPartIndex: number | null;
  hasMoreParts: boolean;
  allPartsCovered: boolean;
  isTransversalPass: boolean;
  styleId: string;
  styleLabel: string;
  nextStyleLabel: string;
  generationNumber: number;
  maxQuestions: number;
}

export interface CoverageProgressBarProps {
  coverage?: ProgressiveCoverageInfo | null;
  toolType:
    | 'questionnaire'
    | 'questionnaire-test'
    | 'vrai-ou-faux'
    | 'vrai-ou-faux-test'
    | 'carte-memoire';
  isDark?: boolean;
}

export function extractCoverageFromData(data: any): ProgressiveCoverageInfo | null {
  if (!data || typeof data !== 'object') return null;
  const raw = data._coverage || data.content?._coverage || data.data?._coverage;
  if (!raw || typeof raw !== 'object') return null;
  if (!raw.partLabel && !raw.styleLabel) return null;
  return raw as ProgressiveCoverageInfo;
}

export function CoverageProgressBar({ coverage, toolType, isDark = true }: CoverageProgressBarProps) {
  if (!coverage) return null;

  const totalParts = Math.max(1, Number(coverage.totalParts || 1));
  const coveredSet = new Set<number>(Array.isArray(coverage.coveredParts) ? coverage.coveredParts : [coverage.partIndex]);
  const hasNextPart = Boolean(coverage.hasMoreParts && coverage.nextPartIndex);
  const buttonLabel = hasNextPart
    ? `Analyser la Partie ${coverage.nextPartIndex}/${totalParts}`
    : `Nouvelles questions (${coverage.nextStyleLabel || 'autre style'})`;

  const handleNextPart = () => {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(
      new CustomEvent('studycloud-launch-next-creation-part', {
        detail: {
          toolType,
          nextPartIndex: hasNextPart ? coverage.nextPartIndex : null,
          partLabel: hasNextPart ? `Partie ${coverage.nextPartIndex}/${totalParts}` : 'Synthèse transversale',
          nextStyleLabel: coverage.nextStyleLabel || '',
        },
      })
    );
  };

  return (
    <div
      className={`mb-4 rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs ${
        isDark
          ? 'bg-slate-900/75 border-slate-700/80 text-slate-200'
          : 'bg-sky-50/80 border-sky-200 text-slate-800'
      }`}
    >
      <div className="flex flex-wrap items-center gap-2 min-w-0">
        <span
          className={`inline-flex items-center gap-1.5 font-semibold px-2.5 py-1 rounded-lg border ${
            isDark
              ? 'bg-sky-500/15 border-sky-400/35 text-sky-200'
              : 'bg-white border-sky-300 text-sky-800'
          }`}
        >
          <Layers className="w-3.5 h-3.5 shrink-0" />
          <span>{coverage.partLabel || `Partie ${coverage.partIndex}/${totalParts}`}</span>
        </span>

        {coverage.styleLabel && (
          <span
            className={`inline-flex items-center gap-1 font-medium px-2.5 py-1 rounded-lg border ${
              isDark
                ? 'bg-violet-500/15 border-violet-400/35 text-violet-200'
                : 'bg-violet-50 border-violet-200 text-violet-800'
            }`}
          >
            <Sparkles className="w-3 h-3 shrink-0" />
            <span>Format : {coverage.styleLabel}</span>
          </span>
        )}

        {totalParts > 1 && (
          <div className="inline-flex items-center gap-1" title="Parties du document déjà analysées">
            {Array.from({ length: totalParts }, (_, i) => {
              const p = i + 1;
              const isCurrent = p === coverage.partIndex && !coverage.isTransversalPass;
              const isDone = coveredSet.has(p);
              return (
                <span
                  key={p}
                  className={`inline-flex items-center justify-center h-5 min-w-[20px] px-1 rounded-md text-[10px] font-bold border ${
                    isCurrent
                      ? isDark
                        ? 'bg-sky-500 text-white border-sky-400'
                        : 'bg-sky-600 text-white border-sky-600'
                      : isDone
                      ? isDark
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                        : 'bg-emerald-100 text-emerald-800 border-emerald-300'
                      : isDark
                      ? 'bg-slate-800/80 text-slate-400 border-slate-700'
                      : 'bg-white text-slate-400 border-slate-200'
                  }`}
                >
                  {isDone && !isCurrent ? <CheckCircle2 className="w-3 h-3" /> : p}
                </span>
              );
            })}
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={handleNextPart}
        className={`inline-flex items-center gap-1.5 font-semibold px-3 py-1.5 rounded-lg transition-colors cursor-pointer shrink-0 ${
          isDark
            ? 'bg-sky-500 hover:bg-sky-400 text-slate-950'
            : 'bg-sky-600 hover:bg-sky-700 text-white'
        }`}
      >
        <span>{buttonLabel}</span>
        <ArrowRight className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
