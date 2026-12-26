import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  GitBranch,
  Loader2,
  Maximize2,
  Minimize2,
  Moon,
  RotateCcw,
  Sun,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

interface ChatMermaidCardProps {
  code: string;
  title?: string;
  isStreaming?: boolean;
  defaultTheme?: 'dark' | 'light';
}

let mermaidRenderCounter = 0;
let mermaidLoadPromise: Promise<any> | null = null;

/**
 * Charge le moteur vectoriel officiel Mermaid pré-compilé depuis notre propre origine
 * (/vendor/mermaid.min.js) uniquement à la demande, sans aucun CDN tiers ni alourdissement du bundle initial.
 */
function loadMermaidRuntime(): Promise<any> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Mermaid requires browser DOM'));
  }
  const existing = (window as any).mermaid;
  if (existing && typeof existing.render === 'function') {
    return Promise.resolve(existing);
  }
  if (mermaidLoadPromise) return mermaidLoadPromise;

  mermaidLoadPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = '/vendor/mermaid.min.js';
    script.async = true;
    const timeoutId = window.setTimeout(() => {
      mermaidLoadPromise = null;
      reject(new Error('Timeout chargement moteur schémas'));
    }, 15000);
    script.onload = () => {
      window.clearTimeout(timeoutId);
      const api = (window as any).mermaid;
      if (api && typeof api.render === 'function') {
        resolve(api);
      } else {
        mermaidLoadPromise = null;
        reject(new Error('Mermaid API indisponible'));
      }
    };
    script.onerror = () => {
      window.clearTimeout(timeoutId);
      mermaidLoadPromise = null;
      reject(new Error('Échec chargement /vendor/mermaid.min.js'));
    };
    document.head.appendChild(script);
  });

  return mermaidLoadPromise;
}

/**
 * Normalise et répare les petites erreurs de syntaxe fréquentes générées par les LLM
 * (parenthèses non protégées dans les libellés, balises <br>, directives click dangereuses).
 */
export function sanitizeMermaidSource(raw: string, aggressiveRepair = false): string {
  let src = String(raw || '')
    .replace(/\r\n/g, '\n')
    .replace(/^```(?:mermaid)?\s*\n?/i, '')
    .replace(/\n?```\s*$/i, '')
    .trim();

  if (!src) return '';

  // Bloquer toute directive `click` vers javascript: ou URL suspecte (défense en profondeur)
  src = src
    .split('\n')
    .filter((line) => !/^\s*click\s+[^\n]*(?:javascript:|vbscript:|data:)/i.test(line))
    .join('\n');

  // Remplacer les <br> / <br/> par des retours ligne Mermaid natifs (car htmlLabels: false)
  src = src.replace(/<br\s*\/?>/gi, '\\n');

  if (aggressiveRepair) {
    // Protéger les libellés rectangulaires contenant des parenthèses, deux-points ou guillemets
    // Ex: A[Tension (230 V)] -> A["Tension (230 V)"]
    src = src.replace(
      /\b([A-Za-z0-9_]+)\[([^\]"\n]+)\]/g,
      (_m, id, label) => {
        const cleaned = String(label).replace(/"/g, "'").trim();
        return `${id}["${cleaned}"]`;
      }
    );
    // Protéger les losanges de décision contenant des caractères spéciaux
    src = src.replace(
      /\b([A-Za-z0-9_]+)\{([^\}"\n]+)\}/g,
      (_m, id, label) => {
        const cleaned = String(label).replace(/"/g, "'").trim();
        return `${id}{"${cleaned}"}`;
      }
    );
    // Protéger les nœuds arrondis simples avec parenthèses internes ou caractères spéciaux
    src = src.replace(
      /\b([A-Za-z0-9_]+)\(([^()"\n]*[:/°%][^()"\n]*)\)/g,
      (_m, id, label) => {
        const cleaned = String(label).replace(/"/g, "'").trim();
        return `${id}("${cleaned}")`;
      }
    );
  }

  return src;
}

/**
 * Défense en profondeur sur le SVG produit par Mermaid (en complément de securityLevel: 'strict').
 * Préserve les styles vectoriels scopés par Mermaid tout en neutralisant scripts et handlers.
 */
export function scrubMermaidSvg(svg: string): string {
  if (!svg || typeof svg !== 'string') return '';
  return svg
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<(?:iframe|object|embed|applet|form)\b[\s\S]*?<\/(?:iframe|object|embed|applet|form)>/gi, '')
    .replace(/<(?:iframe|object|embed|applet)\b[^>]*\/?>/gi, '')
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(?:href|xlink:href)\s*=\s*(?:"\s*(?:javascript|vbscript|data):[^"]*"|'\s*(?:javascript|vbscript|data):[^']*')/gi, '');
}

function detectDiagramLabel(code: string): string {
  const first = (code.trim().split('\n')[0] || '').toLowerCase();
  if (first.startsWith('sequencediagram')) return 'Diagramme de séquence';
  if (first.startsWith('statediagram')) return 'Diagramme d’états & transitions';
  if (first.startsWith('classdiagram')) return 'Diagramme de structure';
  if (first.startsWith('erdiagram')) return 'Schéma relationnel';
  if (first.startsWith('pie')) return 'Répartition proportionnelle';
  if (first.startsWith('timeline')) return 'Frise chronologique';
  if (first.startsWith('mindmap')) return 'Arborescence structurée';
  if (first.startsWith('flowchart') || first.startsWith('graph')) return 'Organigramme & processus';
  return 'Schéma vectoriel';
}

export const ChatMermaidCard: React.FC<ChatMermaidCardProps> = ({
  code,
  title,
  isStreaming = false,
  defaultTheme = 'dark',
}) => {
  const [theme, setTheme] = useState<'dark' | 'light'>(defaultTheme);
  const [svgHtml, setSvgHtml] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(!isStreaming);
  const [renderError, setRenderError] = useState<boolean>(false);
  const [zoom, setZoom] = useState<number>(1);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);
  const [showSource, setShowSource] = useState<boolean>(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const normalizedCode = useMemo(() => sanitizeMermaidSource(code, false), [code]);
  const displayTitle = title || detectDiagramLabel(normalizedCode);
  const isDark = theme === 'dark';

  useEffect(() => {
    if (isStreaming || !normalizedCode) {
      setLoading(isStreaming);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setRenderError(false);

    (async () => {
      try {
        const mermaid = await loadMermaidRuntime();

        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          suppressErrorRendering: true,
          theme: isDark ? 'dark' : 'default',
          themeVariables: isDark
            ? {
                primaryColor: '#1e293b',
                primaryTextColor: '#f8fafc',
                primaryBorderColor: '#f97316',
                lineColor: '#38bdf8',
                secondaryColor: '#0f172a',
                tertiaryColor: '#1e1b4b',
                background: '#0e111a',
                mainBkg: '#161d2f',
                nodeBorder: '#f97316',
                clusterBkg: '#111827',
                clusterBorder: '#334155',
                titleColor: '#f8fafc',
                edgeLabelBackground: '#0f172a',
              }
            : {
                primaryColor: '#fff7ed',
                primaryTextColor: '#0f172a',
                primaryBorderColor: '#ea580c',
                lineColor: '#0284c7',
                secondaryColor: '#f8fafc',
                tertiaryColor: '#eef2ff',
                background: '#ffffff',
                mainBkg: '#fff7ed',
                nodeBorder: '#ea580c',
                clusterBkg: '#f8fafc',
                clusterBorder: '#cbd5e1',
                titleColor: '#0f172a',
                edgeLabelBackground: '#ffffff',
              },
          flowchart: {
            htmlLabels: false,
            curve: 'basis',
            useMaxWidth: true,
            padding: 14,
          },
          sequence: {
            useMaxWidth: true,
          },
          fontFamily: 'Inter, system-ui, -apple-system, sans-serif',
        });

        const uniqueId = `sc-mermaid-${Date.now()}-${++mermaidRenderCounter}`;
        let renderedSvg = '';

        try {
          const result = await mermaid.render(uniqueId, normalizedCode);
          renderedSvg = result?.svg || '';
        } catch {
          // Deuxième tentative avec réparation automatique des libellés non protégés
          const repaired = sanitizeMermaidSource(code, true);
          const retryId = `sc-mermaid-retry-${Date.now()}-${++mermaidRenderCounter}`;
          const retryResult = await mermaid.render(retryId, repaired);
          renderedSvg = retryResult?.svg || '';
        }

        if (!cancelled) {
          const clean = scrubMermaidSvg(renderedSvg);
          if (clean && clean.includes('<svg')) {
            setSvgHtml(clean);
            setRenderError(false);
          } else {
            setRenderError(true);
          }
          setLoading(false);
        }
      } catch {
        if (!cancelled) {
          setRenderError(true);
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [normalizedCode, code, isDark, isStreaming]);

  useEffect(() => {
    if (!isFullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsFullscreen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isFullscreen]);

  const handleCopy = () => {
    navigator.clipboard.writeText(normalizedCode || code).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleDownloadSvg = () => {
    if (!svgHtml) return;
    try {
      const blob = new Blob([svgHtml], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const slug = displayTitle
        .toLowerCase()
        .replace(/[^a-z0-9]+/gi, '_')
        .replace(/^_|_$/g, '');
      a.download = `StudyCloud_${slug || 'schema'}.svg`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {}
  };

  const cardShellClass = isFullscreen
    ? 'fixed inset-3 sm:inset-6 z-[120] flex flex-col rounded-xl shadow-2xl border overflow-hidden'
    : 'my-4 rounded-xl border shadow-lg overflow-hidden w-full';

  return (
    <>
      {isFullscreen && (
        <div
          className="fixed inset-0 z-[115] bg-black/75 backdrop-blur-xs"
          onClick={() => setIsFullscreen(false)}
          aria-hidden="true"
        />
      )}

      <div
        ref={containerRef}
        className={`${cardShellClass} ${
          isDark
            ? 'bg-[#0e111a] border-slate-700/80 text-slate-100'
            : 'bg-white border-stone-300 text-stone-900'
        }`}
      >
        {/* Barre d'outils professionnelle */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 border-b text-xs ${
            isDark
              ? 'bg-[#151a27] border-slate-800 text-slate-200'
              : 'bg-stone-50 border-stone-200 text-stone-700'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <GitBranch className="w-3.5 h-3.5 text-orange-400 shrink-0" />
            <span className="font-bold tracking-tight truncate">{displayTitle}</span>
          </div>

          <div className="flex items-center gap-1 flex-wrap">
            {!renderError && !loading && !isStreaming && !showSource && (
              <>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.55, Number((z - 0.15).toFixed(2))))}
                  title="Dézoomer"
                  className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                    isDark ? 'hover:bg-slate-800 text-slate-300' : 'hover:bg-stone-200 text-stone-600'
                  }`}
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoom(1)}
                  title="Réinitialiser le zoom"
                  className={`px-1.5 py-0.5 rounded-md text-[11px] font-semibold tabular-nums transition-colors cursor-pointer ${
                    isDark ? 'hover:bg-slate-800 text-slate-300' : 'hover:bg-stone-200 text-stone-600'
                  }`}
                >
                  {Math.round(zoom * 100)}%
                </button>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.15).toFixed(2))))}
                  title="Zoomer"
                  className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                    isDark ? 'hover:bg-slate-800 text-slate-300' : 'hover:bg-stone-200 text-stone-600'
                  }`}
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                {zoom !== 1 && (
                  <button
                    type="button"
                    onClick={() => setZoom(1)}
                    title="Recentrage"
                    className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                      isDark ? 'hover:bg-slate-800 text-slate-400' : 'hover:bg-stone-200 text-stone-500'
                    }`}
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                )}
              </>
            )}

            <button
              type="button"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              title={isDark ? 'Fond clair' : 'Fond sombre'}
              className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                isDark ? 'hover:bg-slate-800 text-amber-300' : 'hover:bg-stone-200 text-stone-600'
              }`}
            >
              {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>

            {svgHtml && !renderError && (
              <button
                type="button"
                onClick={handleDownloadSvg}
                title="Télécharger le schéma vectoriel (SVG)"
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                  isDark ? 'hover:bg-slate-800 text-sky-300' : 'hover:bg-stone-200 text-sky-700'
                }`}
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">SVG</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowSource((v) => !v)}
              className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                showSource
                  ? 'bg-orange-500/20 text-orange-400'
                  : isDark
                  ? 'hover:bg-slate-800 text-slate-400'
                  : 'hover:bg-stone-200 text-stone-500'
              }`}
            >
              {showSource ? 'Schéma' : 'Source'}
            </button>

            <button
              type="button"
              onClick={handleCopy}
              title="Copier le code du schéma"
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                isDark ? 'hover:bg-slate-800 text-slate-300' : 'hover:bg-stone-200 text-stone-600'
              }`}
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{copied ? 'Copié' : 'Copier'}</span>
            </button>

            <button
              type="button"
              onClick={() => setIsFullscreen((f) => !f)}
              title={isFullscreen ? 'Quitter le plein écran' : 'Agrandir en plein écran'}
              className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                isDark ? 'hover:bg-slate-800 text-slate-300' : 'hover:bg-stone-200 text-stone-600'
              }`}
            >
              {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        {/* Zone d'affichage vectorielle */}
        <div
          className={`overflow-auto custom-scrollbar ${
            isFullscreen ? 'flex-1 p-6' : 'p-4 max-h-[560px]'
          } ${isDark ? 'bg-[#0b0f19]' : 'bg-white'}`}
        >
          {isStreaming || loading ? (
            <div className="flex items-center justify-center gap-2.5 py-10 text-xs sm:text-sm opacity-80">
              <Loader2 className="w-4 h-4 animate-spin text-orange-400" />
              <span>Construction du schéma vectoriel...</span>
            </div>
          ) : showSource || renderError || !svgHtml ? (
            <div className="space-y-2">
              {renderError && !showSource && (
                <p className={`text-xs ${isDark ? 'text-amber-300' : 'text-amber-700'}`}>
                  Affichage structuré du schéma :
                </p>
              )}
              <pre
                className={`p-3 rounded-lg border overflow-x-auto font-mono text-xs leading-relaxed whitespace-pre ${
                  isDark
                    ? 'bg-[#121725] border-slate-800 text-sky-100'
                    : 'bg-stone-50 border-stone-200 text-stone-800'
                }`}
              >
                {normalizedCode || code}
              </pre>
            </div>
          ) : (
            <div className="w-full flex justify-center items-start">
              <div
                style={{
                  transform: `scale(${zoom})`,
                  transformOrigin: 'top center',
                  transition: 'transform 150ms ease',
                }}
                className="inline-block max-w-full [&_svg]:max-w-full [&_svg]:h-auto [&_svg]:mx-auto"
                dangerouslySetInnerHTML={{ __html: svgHtml }}
              />
            </div>
          )}
        </div>
      </div>
    </>
  );
};

export default ChatMermaidCard;
