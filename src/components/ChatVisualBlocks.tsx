import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  Check,
  Copy,
  Download,
  LineChart as LineIcon,
  Maximize2,
  Minimize2,
  PieChart as PieIcon,
  RotateCw,
  Sparkles,
  X,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

const STUDYCLOUD_CHART_PALETTE = [
  '#f97316', // Orange StudyCloud
  '#38bdf8', // Bleu cyan lumineux
  '#34d399', // Émeraude
  '#a78bfa', // Violet
  '#f43f5e', // Rose corail
  '#facc15', // Or
];

export interface ChatChartSpec {
  title?: string;
  subtitle?: string;
  chartType?: 'line' | 'bar' | 'area' | 'pie';
  xKey?: string;
  xLabel?: string;
  yLabel?: string;
  dataKeys?: string[];
  colors?: string[];
  data: Array<Record<string, any>>;
}

function tryParseChartSpec(raw: string): ChatChartSpec | null {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^```(?:chart|graph|json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) return null;
  try {
    const parsed = JSON.parse(cleaned);
    if (!parsed || typeof parsed !== 'object') return null;
    const data = Array.isArray(parsed.data)
      ? parsed.data
      : Array.isArray(parsed.points)
      ? parsed.points
      : Array.isArray(parsed)
      ? parsed
      : null;
    if (!data || data.length === 0) return null;
    return {
      title: typeof parsed.title === 'string' ? parsed.title.slice(0, 140) : undefined,
      subtitle: typeof parsed.subtitle === 'string' ? parsed.subtitle.slice(0, 200) : undefined,
      chartType:
        parsed.chartType === 'bar' ||
        parsed.chartType === 'area' ||
        parsed.chartType === 'pie' ||
        parsed.chartType === 'line'
          ? parsed.chartType
          : parsed.type === 'bar' || parsed.type === 'area' || parsed.type === 'pie' || parsed.type === 'line'
          ? parsed.type
          : 'line',
      xKey: typeof parsed.xKey === 'string' ? parsed.xKey : undefined,
      xLabel: typeof parsed.xLabel === 'string' ? parsed.xLabel : undefined,
      yLabel: typeof parsed.yLabel === 'string' ? parsed.yLabel : undefined,
      dataKeys: Array.isArray(parsed.dataKeys) ? parsed.dataKeys.map(String) : undefined,
      colors: Array.isArray(parsed.colors) ? parsed.colors.map(String) : undefined,
      data,
    };
  } catch {
    return null;
  }
}

export const ChatInteractiveChartCard: React.FC<{
  rawContent: string;
  isStreaming?: boolean;
}> = ({ rawContent, isStreaming }) => {
  const spec = useMemo(() => tryParseChartSpec(rawContent), [rawContent]);
  const [chartType, setChartType] = useState<'line' | 'bar' | 'area' | 'pie'>(spec?.chartType || 'line');
  const [copied, setCopied] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    if (spec?.chartType) setChartType(spec.chartType);
  }, [spec?.chartType]);

  const prepared = useMemo(() => {
    if (!spec) return null;
    const items = spec.data.filter((d) => d && typeof d === 'object');
    if (items.length === 0) return null;
    const first = items[0];
    const keys = Object.keys(first);
    const xKey =
      spec.xKey && keys.includes(spec.xKey)
        ? spec.xKey
        : keys.find((k) => ['x', 'label', 'name', 'nom', 't', 'temps', 'mois', 'categorie'].includes(k.toLowerCase())) ||
          keys.find((k) => typeof first[k] === 'string') ||
          keys[0] ||
          'x';
    const numericKeys =
      spec.dataKeys && spec.dataKeys.length > 0
        ? spec.dataKeys.filter((k) => k !== xKey)
        : keys.filter((k) => k !== xKey && Number.isFinite(Number(first[k])));
    const seriesKeys = numericKeys.length > 0 ? numericKeys : [keys.find((k) => k !== xKey) || 'y'];
    const normalized = items.map((row) => {
      const out: Record<string, any> = {
        [xKey]: typeof row[xKey] === 'number' ? row[xKey] : String(row[xKey] ?? ''),
      };
      for (const k of seriesKeys) {
        const val = Number(row[k]);
        out[k] = Number.isFinite(val) ? val : 0;
      }
      return out;
    });
    const palette =
      spec.colors && spec.colors.length > 0 ? spec.colors : STUDYCLOUD_CHART_PALETTE;
    return { xKey, seriesKeys, normalized, palette };
  }, [spec]);

  if (!spec || !prepared) {
    if (isStreaming) {
      return (
        <div className="my-4 rounded-2xl border border-orange-500/30 bg-[#0d111a] p-4 flex items-center gap-3 text-xs sm:text-sm text-zinc-300">
          <span className="w-2.5 h-2.5 rounded-full bg-orange-400 animate-pulse shrink-0" />
          <span>Tracé de la courbe / du graphique interactif en cours…</span>
        </div>
      );
    }
    return null;
  }

  const handleCopyJson = () => {
    navigator.clipboard.writeText(rawContent).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const renderChartBody = (heightPx: number) => (
    <div style={{ width: '100%', height: heightPx }} className="min-w-0">
      <ResponsiveContainer width="100%" height="100%">
        {chartType === 'bar' ? (
          <BarChart data={prepared.normalized} margin={{ top: 12, right: 18, left: 4, bottom: 10 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" />
            <XAxis
              dataKey={prepared.xKey}
              stroke="#94a3b8"
              tick={{ fill: '#cbd5e1', fontSize: 11 }}
              label={
                spec.xLabel
                  ? { value: spec.xLabel, position: 'insideBottom', offset: -4, fill: '#94a3b8', fontSize: 11 }
                  : undefined
              }
            />
            <YAxis
              stroke="#94a3b8"
              tick={{ fill: '#cbd5e1', fontSize: 11 }}
              label={
                spec.yLabel
                  ? { value: spec.yLabel, angle: -90, position: 'insideLeft', fill: '#94a3b8', fontSize: 11 }
                  : undefined
              }
            />
            <Tooltip
              contentStyle={{
                backgroundColor: '#0f172a',
                border: '1px solid rgba(249,115,22,0.45)',
                borderRadius: '12px',
                color: '#f8fafc',
                fontSize: '12px',
              }}
            />
            {prepared.seriesKeys.length > 1 && <Legend wrapperStyle={{ fontSize: '12px', color: '#e2e8f0' }} />}
            {prepared.seriesKeys.map((k, idx) => (
              <Bar
                key={k}
                dataKey={k}
                fill={prepared.palette[idx % prepared.palette.length]}
                radius={[6, 6, 0, 0]}
                animationDuration={650}
              />
            ))}
          </BarChart>
        ) : chartType === 'area' ? (
          <AreaChart data={prepared.normalized} margin={{ top: 12, right: 18, left: 4, bottom: 10 }}>
            <defs>
              {prepared.seriesKeys.map((k, idx) => {
                const c = prepared.palette[idx % prepared.palette.length];
                return (
                  <linearGradient key={k} id={`scAreaGrad_${idx}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={c} stopOpacity={0.45} />
                    <stop offset="95%" stopColor={c} stopOpacity={0.03} />
                  </linearGradient>
                );
              })}
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" />
            <XAxis dataKey={prepared.xKey} stroke="#94a3b8" tick={{ fill: '#cbd5e1', fontSize: 11 }} />
            <YAxis stroke="#94a3b8" tick={{ fill: '#cbd5e1', fontSize: 11 }} />
            <Tooltip
              contentStyle={{
                backgroundColor: '#0f172a',
                border: '1px solid rgba(56,189,248,0.45)',
                borderRadius: '12px',
                color: '#f8fafc',
                fontSize: '12px',
              }}
            />
            {prepared.seriesKeys.length > 1 && <Legend wrapperStyle={{ fontSize: '12px', color: '#e2e8f0' }} />}
            {prepared.seriesKeys.map((k, idx) => {
              const c = prepared.palette[idx % prepared.palette.length];
              return (
                <Area
                  key={k}
                  type="monotone"
                  dataKey={k}
                  stroke={c}
                  strokeWidth={2.5}
                  fill={`url(#scAreaGrad_${idx})`}
                  animationDuration={700}
                />
              );
            })}
          </AreaChart>
        ) : chartType === 'pie' ? (
          <PieChart>
            <Tooltip
              contentStyle={{
                backgroundColor: '#0f172a',
                border: '1px solid rgba(249,115,22,0.45)',
                borderRadius: '12px',
                color: '#f8fafc',
                fontSize: '12px',
              }}
            />
            <Legend wrapperStyle={{ fontSize: '12px', color: '#e2e8f0' }} />
            <Pie
              data={prepared.normalized}
              dataKey={prepared.seriesKeys[0]}
              nameKey={prepared.xKey}
              cx="50%"
              cy="50%"
              innerRadius={45}
              outerRadius={Math.min(115, Math.floor(heightPx * 0.34))}
              paddingAngle={3}
              animationDuration={650}
            >
              {prepared.normalized.map((_, idx) => (
                <Cell key={idx} fill={prepared.palette[idx % prepared.palette.length]} />
              ))}
            </Pie>
          </PieChart>
        ) : (
          <LineChart data={prepared.normalized} margin={{ top: 12, right: 18, left: 4, bottom: 10 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" />
            <XAxis
              dataKey={prepared.xKey}
              stroke="#94a3b8"
              tick={{ fill: '#cbd5e1', fontSize: 11 }}
              label={
                spec.xLabel
                  ? { value: spec.xLabel, position: 'insideBottom', offset: -4, fill: '#94a3b8', fontSize: 11 }
                  : undefined
              }
            />
            <YAxis
              stroke="#94a3b8"
              tick={{ fill: '#cbd5e1', fontSize: 11 }}
              label={
                spec.yLabel
                  ? { value: spec.yLabel, angle: -90, position: 'insideLeft', fill: '#94a3b8', fontSize: 11 }
                  : undefined
              }
            />
            <Tooltip
              contentStyle={{
                backgroundColor: '#0f172a',
                border: '1px solid rgba(249,115,22,0.45)',
                borderRadius: '12px',
                color: '#f8fafc',
                fontSize: '12px',
              }}
            />
            {prepared.seriesKeys.length > 1 && <Legend wrapperStyle={{ fontSize: '12px', color: '#e2e8f0' }} />}
            {prepared.seriesKeys.map((k, idx) => (
              <Line
                key={k}
                type="monotone"
                dataKey={k}
                stroke={prepared.palette[idx % prepared.palette.length]}
                strokeWidth={2.75}
                dot={prepared.normalized.length <= 28 ? { r: 3.2, strokeWidth: 1.5 } : false}
                activeDot={{ r: 5.5 }}
                animationDuration={750}
              />
            ))}
          </LineChart>
        )}
      </ResponsiveContainer>
    </div>
  );

  const cardInner = (isModal: boolean) => (
    <div
      className={`${
        isModal
          ? 'w-full max-w-4xl rounded-2xl border border-orange-500/40 bg-[#0d111a] shadow-2xl overflow-hidden'
          : 'my-4 rounded-2xl border border-orange-500/35 bg-[#0d111a] shadow-xl overflow-hidden w-full'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-[#151a26] border-b border-zinc-800">
        <div className="min-w-0 flex items-center gap-2">
          <LineIcon className="w-4 h-4 text-orange-400 shrink-0" />
          <div className="min-w-0">
            <div className="text-xs sm:text-sm font-bold text-white truncate">
              {spec.title || 'Courbe & Graphique interactif'}
            </div>
            {spec.subtitle && (
              <div className="text-[11px] text-zinc-400 truncate">{spec.subtitle}</div>
            )}
          </div>
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          <div className="flex items-center gap-0.5 bg-[#0c1018] p-0.5 rounded-lg border border-zinc-800">
            {(
              [
                { id: 'line', label: 'Courbe', icon: LineIcon },
                { id: 'area', label: 'Aire', icon: Activity },
                { id: 'bar', label: 'Bâtons', icon: BarChart3 },
                { id: 'pie', label: 'Secteurs', icon: PieIcon },
              ] as const
            ).map((btn) => {
              const Icon = btn.icon;
              return (
                <button
                  key={btn.id}
                  type="button"
                  title={btn.label}
                  onClick={() => setChartType(btn.id)}
                  className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                    chartType === btn.id
                      ? 'bg-orange-500 text-white'
                      : 'text-zinc-400 hover:text-white hover:bg-zinc-800'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={handleCopyJson}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
            title="Copier les données du graphique"
          >
            {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
          </button>
          <button
            type="button"
            onClick={() => setFullscreen(!isModal)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
            title={isModal ? 'Fermer le plein écran' : 'Agrandir'}
          >
            {isModal ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>
      <div className="p-3 sm:p-4">{renderChartBody(isModal ? 440 : 285)}</div>
    </div>
  );

  return (
    <>
      {cardInner(false)}
      {fullscreen && (
        <div
          className="fixed inset-0 z-[120] bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6"
          onClick={() => setFullscreen(false)}
        >
          <div className="w-full max-w-4xl" onClick={(e) => e.stopPropagation()}>
            {cardInner(true)}
          </div>
        </div>
      )}
    </>
  );
};

/**
 * Durcit le code HTML/CSS/SVG/JS d'un widget interactif avant exécution dans une iframe isolée
 * (`sandbox="allow-scripts"` SANS `allow-same-origin` + CSP `default-src 'none'`).
 */
export function sanitizeAndWrapInteractiveWidget(rawCode: string, widgetId: string): {
  title: string;
  srcDoc: string;
} {
  let body = String(rawCode || '').trim().slice(0, 65_000);
  const titleMatch =
    body.match(/<title[^>]*>([^<]{2,100})<\/title>/i) ||
    body.match(/<!--\s*title\s*:\s*([^\n-]{2,90})\s*-->/i) ||
    body.match(/<h[1-3][^>]*>([^<]{2,90})<\/h[1-3]>/i);
  const title = (titleMatch?.[1] || 'Schéma & Animation interactive').replace(/\s+/g, ' ').trim();

  // Supprimer toute tentative d'accès réseau externe, de stockage parent ou d'iframe imbriquée
  body = body
    .replace(/<script\b[^>]*\bsrc\s*=[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<link\b[^>]*\bhref\s*=\s*["']https?:[^>]*>/gi, '')
    .replace(/<iframe\b[\s\S]*?<\/iframe>/gi, '')
    .replace(/<object\b[\s\S]*?<\/object>/gi, '')
    .replace(/<embed\b[^>]*>/gi, '')
    .replace(/\b(?:window\.top|top\.location|parent\.document|parent\.localStorage|document\.cookie)\b/gi, 'undefined');

  const hasHtmlShell = /<!doctype\s+html|<html\b/i.test(body);
  const cspMeta = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:;">`;
  const resizeBridge = `<script>(function(){var id=${JSON.stringify(widgetId)};function send(){try{var h=Math.max(260,Math.min(680,Math.ceil(document.documentElement.scrollHeight||document.body.scrollHeight||340)));parent.postMessage({type:'sc-interactive-height',id:id,height:h},'*');}catch(e){}}window.addEventListener('load',function(){send();setTimeout(send,250);setTimeout(send,900);});window.addEventListener('resize',send);if(typeof ResizeObserver!=='undefined'){try{new ResizeObserver(send).observe(document.body);}catch(e){}}})();</script>`;

  if (hasHtmlShell) {
    let injected = body;
    if (/<head\b[^>]*>/i.test(injected)) {
      injected = injected.replace(/<head\b[^>]*>/i, (m) => `${m}\n${cspMeta}`);
    } else {
      injected = `${cspMeta}\n${injected}`;
    }
    if (/<\/body>/i.test(injected)) {
      injected = injected.replace(/<\/body>/i, `${resizeBridge}\n</body>`);
    } else {
      injected = `${injected}\n${resizeBridge}`;
    }
    return { title, srcDoc: injected };
  }

  const wrapped = `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
${cspMeta}
<style>
  *, *::before, *::after { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    background: #0c101b;
    color: #f1f5f9;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
    overflow-x: hidden;
  }
  body { padding: 14px; }
  svg, canvas { max-width: 100%; height: auto; display: block; margin: 0 auto; }
  button {
    cursor: pointer;
    font-family: inherit;
  }
  input[type="range"] {
    accent-color: #f97316;
  }
</style>
</head>
<body>
${body}
${resizeBridge}
</body>
</html>`;

  return { title, srcDoc: wrapped };
}

export const ChatInteractiveVisualCard: React.FC<{
  rawCode: string;
  isStreaming?: boolean;
}> = ({ rawCode, isStreaming }) => {
  const widgetIdRef = useRef(`scw_${Math.random().toString(36).slice(2, 10)}`);
  const [replayKey, setReplayKey] = useState(0);
  const [iframeHeight, setIframeHeight] = useState(360);
  const [fullscreen, setFullscreen] = useState(false);

  const { title, srcDoc } = useMemo(
    () => sanitizeAndWrapInteractiveWidget(rawCode, widgetIdRef.current),
    [rawCode]
  );

  useEffect(() => {
    const onMsg = (ev: MessageEvent) => {
      const data = ev.data;
      if (
        data &&
        typeof data === 'object' &&
        data.type === 'sc-interactive-height' &&
        data.id === widgetIdRef.current &&
        typeof data.height === 'number'
      ) {
        const clamped = Math.max(260, Math.min(640, Math.round(data.height)));
        setIframeHeight(clamped);
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, []);

  if (isStreaming) {
    return (
      <div className="my-4 rounded-2xl border border-cyan-500/35 bg-[#0c101b] p-4 flex items-center gap-3 text-xs sm:text-sm text-cyan-100">
        <Sparkles className="w-4 h-4 text-cyan-400 animate-spin shrink-0" />
        <span>Construction de l&apos;animation et du schéma interactif en direct…</span>
      </div>
    );
  }

  const handleDownloadHtml = () => {
    try {
      const blob = new Blob([srcDoc], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `animation_studycloud_${Date.now()}.html`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {}
  };

  const renderCard = (isModal: boolean) => (
    <div
      className={
        isModal
          ? 'w-full max-w-5xl h-[86vh] flex flex-col rounded-2xl border border-cyan-500/45 bg-[#0c101b] shadow-2xl overflow-hidden'
          : 'my-4 rounded-2xl border border-cyan-500/35 bg-[#0c101b] shadow-xl overflow-hidden w-full'
      }
    >
      <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 bg-[#141a29] border-b border-zinc-800 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="w-4 h-4 text-cyan-400 shrink-0" />
          <span className="text-xs sm:text-sm font-bold text-white truncate">{title}</span>
          <span className="hidden sm:inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold bg-cyan-500/15 text-cyan-300 border border-cyan-400/30">
            Interactif
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setReplayKey((k) => k + 1)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
            title="Rejouer l'animation"
          >
            <RotateCw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Rejouer</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadHtml}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
            title="Télécharger l'animation HTML"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setFullscreen(!isModal)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
            title={isModal ? 'Fermer' : 'Plein écran'}
          >
            {isModal ? <X className="w-4 h-4" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>
      <iframe
        key={`${widgetIdRef.current}_${replayKey}_${isModal ? 'fs' : 'inline'}`}
        title={title}
        srcDoc={srcDoc}
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        style={isModal ? { width: '100%', flex: 1, border: 0 } : { width: '100%', height: `${iframeHeight}px`, border: 0 }}
        className="bg-[#0c101b] block"
      />
    </div>
  );

  return (
    <>
      {renderCard(false)}
      {fullscreen && (
        <div
          className="fixed inset-0 z-[120] bg-black/85 backdrop-blur-sm flex items-center justify-center p-2 sm:p-5"
          onClick={() => setFullscreen(false)}
        >
          <div className="w-full max-w-5xl" onClick={(e) => e.stopPropagation()}>
            {renderCard(true)}
          </div>
        </div>
      )}
    </>
  );
};
