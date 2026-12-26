import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { Transformer, builtInPlugins } from 'markmap-lib';
import { Markmap, deriveOptions } from 'markmap-view';
import katex from 'katex';
import {
  ZoomIn,
  ZoomOut,
  Maximize2,
  Minimize2,
  RotateCcw,
  Download,
  Image as ImageIcon,
  Palette,
  Crosshair,
  Loader2,
  Sun,
  Moon,
  Search,
  ListTree,
  Network,
  ChevronsDownUp,
  ChevronsUpDown,
  X,
} from 'lucide-react';
import { exportSvgToPdf, exportSvgToPng } from '../../utils/exportStudyPdf';
import { MathText } from '../MathText';
import { safeJsonParse } from '../../services/api';
import { sanitizeLatexInput, repairCommonLatexTypos, latexToReadableUnicode } from '../../utils/latexRepair';

const THEME_STORAGE_KEY = 'studycloud-creation-theme';

export interface TreeItem {
  id: string;
  text: string;
  details?: string;
  formula?: string;
  children: TreeItem[];
}

export interface MindNode {
  id: string;
  parentId: string | null;
  text: string;
  x: number;
  y: number;
  color: string;
  side: 'left' | 'right' | 'center';
  isCentral?: boolean;
  width?: number;
  height?: number;
  level?: number;
  type?: string;
}

const PRESET_PALETTES = [
  { name: 'StudyCloud Pro', colors: ['#EA580C', '#0284C7', '#059669', '#7C3AED', '#DB2777', '#D97706'] },
  { name: 'Océan & Tech', colors: ['#0EA5E9', '#14B8A6', '#6366F1', '#2563EB', '#06B6D4', '#8B5CF6'] },
  { name: 'Sciences & Bio', colors: ['#10B981', '#F59E0B', '#EC4899', '#3B82F6', '#84CC16', '#EF4444'] },
];

// Transformer Markmap configuré sans le plugin CDN katex : nous compilons KaTeX 100 % localement !
const markmapTransformer = new Transformer(builtInPlugins.filter((p) => p.name !== 'katex'));

export function computeNodeDimensions(
  rawText: string,
  level = 2,
  isCentral = false
): { width: number; height: number } {
  const len = (rawText || '').trim().length;
  if (isCentral) return { width: Math.min(480, Math.max(220, len * 9 + 64)), height: 72 };
  return {
    width: Math.min(420, Math.max(level === 1 ? 180 : 150, len * 8 + 48)),
    height: Math.max(48, Math.ceil(len / 34) * 24 + 28),
  };
}

export function parseMermaidMindmap(code: string): any {
  if (!code || typeof code !== 'string') return null;
  const lines = code.split('\n');
  let rootTitle = 'Carte Mentale';
  const branches: Array<{ title: string; children: any[] }> = [];
  let currentBranch: { title: string; children: any[] } | null = null;
  let inMindmap = false;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('%%')) continue;
    if (trimmed.startsWith('mindmap')) {
      inMindmap = true;
      continue;
    }
    if (!inMindmap) continue;

    const indentMatch = rawLine.match(/^(\s+)/);
    const indent = indentMatch ? indentMatch[1].length : 0;
    const text = trimmed
      .replace(/^root\s*/i, '')
      .replace(/^[([{]{1,2}/, '')
      .replace(/[)\]}]{1,2}$/, '')
      .replace(/^[-*]\s*/, '')
      .trim();
    if (!text) continue;

    if (indent <= 2 && branches.length === 0 && (!currentBranch || currentBranch.title !== text)) {
      rootTitle = text;
      continue;
    }
    if (indent <= 6) {
      currentBranch = { title: text, children: [] };
      branches.push(currentBranch);
    } else if (currentBranch) {
      currentBranch.children.push({ title: text });
    }
  }

  return branches.length > 0 ? { root_title: rootTitle, branches } : null;
}

export function extractSubList(item: any): any[] {
  if (!item || typeof item !== 'object') return [];
  const keys = [
    'children',
    'nodes',
    'subBranches',
    'sub_branches',
    'subbranches',
    'subConcepts',
    'sub_concepts',
    'subconcepts',
    'items',
    'notions',
    'points',
    'elements',
    'cards',
  ];
  for (const k of keys) {
    if (Array.isArray(item[k]) && item[k].length > 0) return item[k];
  }
  return [];
}

export function extractSubNodeText(sub: any, sIdx: number): string {
  if (typeof sub === 'string') return sub.trim();
  if (typeof sub === 'number') return String(sub);
  if (!sub || typeof sub !== 'object') return `Notion ${sIdx + 1}`;
  const main = String(
    sub.label || sub.title || sub.text || sub.concept || sub.notion || sub.name || sub.keyword || sub.content || ''
  ).trim();
  return main || `Notion ${sIdx + 1}`;
}

export function extractTreeItem(raw: any, defaultId: string): TreeItem {
  const text = extractSubNodeText(raw, 0);
  const details =
    raw && typeof raw === 'object'
      ? String(raw.details || raw.description || raw.desc || raw.explanation || raw.summary || '').trim()
      : '';
  const formula =
    raw && typeof raw === 'object'
      ? String(raw.formula || raw.formule || raw.math || raw.equation || '').trim()
      : '';
  const subRaw = extractSubList(raw);
  const children = subRaw.map((s, idx) => extractTreeItem(s, `${defaultId}_${idx}`));
  return {
    id: raw?.id ? String(raw.id) : defaultId,
    text,
    details: details && details !== text ? details : undefined,
    formula: formula || undefined,
    children,
  };
}

function normalizeMindMapToTree(data: any, fallbackTitle?: string): TreeItem | null {
  if (!data) return null;
  let raw = data;
  if (typeof raw === 'string') {
    const mermaidParsed = parseMermaidMindmap(raw);
    if (mermaidParsed) raw = mermaidParsed;
    else {
      const parsed = safeJsonParse(raw);
      if (parsed) raw = parsed;
    }
  }
  let actual =
    raw && typeof raw === 'object'
      ? raw.creation_data || raw.content || raw.mind_map || raw.mindmap || raw.mindMap || raw
      : raw;
  if (typeof actual === 'string') {
    const mermaidParsed = parseMermaidMindmap(actual);
    if (mermaidParsed) actual = mermaidParsed;
    else {
      const parsed = safeJsonParse(actual);
      if (parsed) actual = parsed.creation_data || parsed.content || parsed;
    }
  }
  if (!actual || typeof actual !== 'object') return null;

  // Format 1 : actual.root avec children
  if (actual.root && typeof actual.root === 'object') {
    return extractTreeItem(actual.root, 'root');
  }

  // Format 2 : noeud_central + noeuds
  if (actual.noeud_central && Array.isArray(actual.noeuds)) {
    const rootTitle = extractSubNodeText(actual.noeud_central, 0) || fallbackTitle || 'Carte Mentale';
    const rootId = String(actual.noeud_central.id || 'NC');
    const nodes: any[] = actual.noeuds;
    const topNodes = nodes.filter((n) => !n.parent || n.parent === rootId || n.parent === 'NC' || n.parent === 'root');
    const children: TreeItem[] = topNodes.map((tn, idx) => {
      const tnId = String(tn.id || `b_${idx}`);
      const sub = nodes.filter((n) => String(n.parent || n.parentId) === tnId);
      return {
        id: tnId,
        text: extractSubNodeText(tn, idx),
        details: String(tn.description || tn.details || '').trim() || undefined,
        formula: String(tn.formula || tn.formule || '').trim() || undefined,
        children: sub.map((s, sIdx) => extractTreeItem(s, `${tnId}_${sIdx}`)),
      };
    });
    return { id: rootId, text: rootTitle, children };
  }

  // Format 3 : branches / columns / piliers / children
  const rawBranches =
    actual.branches || actual.columns || actual.piliers || actual.categories || actual.children || actual.nodes || [];
  if (Array.isArray(rawBranches) && rawBranches.length > 0) {
    const rootTitle = String(
      actual.root_title || actual.rootTitle || actual.title || actual.name || actual.label || fallbackTitle || 'Carte Mentale'
    ).trim();
    return {
      id: 'root',
      text: rootTitle,
      details: String(actual.subtitle || actual.description || '').trim() || undefined,
      children: rawBranches.map((b: any, idx: number) => extractTreeItem(b, `b_${idx}`)),
    };
  }

  return null;
}

function escapeHtmlAttr(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderInlineKatexHtml(rawText: string): string {
  const sanitized = sanitizeLatexInput(String(rawText || '').replace(/\r?\n+/g, ' ').trim(), true);
  if (!sanitized) return '';
  const parts = sanitized.split(/(\$\$[\s\S]+?\$\$|\$[^\$\n\r]+?\$)/g);
  return parts
    .map((part) => {
      if ((part.startsWith('$$') && part.endsWith('$$') && part.length > 4) || (part.startsWith('$') && part.endsWith('$') && part.length > 2)) {
        const expr = (part.startsWith('$$') ? part.slice(2, -2) : part.slice(1, -1)).trim();
        const repaired = repairCommonLatexTypos(expr, true).replace(/\\frac\b/g, '\\dfrac');
        try {
          const html = katex.renderToString(repaired, {
            displayMode: false,
            throwOnError: false,
            strict: false,
            output: 'htmlAndMathml',
          });
          if (!html.includes('katex-error') && !html.includes('#cc0000')) {
            return html;
          }
        } catch {}
        return escapeHtmlAttr(latexToReadableUnicode(repaired));
      }
      return escapeHtmlAttr(part).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    })
    .join('');
}

function treeToMarkmapMarkdown(
  node: TreeItem,
  depth = 1,
  indexMap?: Map<string, TreeItem>,
  searchTerm = ''
): string {
  if (indexMap) indexMap.set(node.id, node);
  const labelHtml = renderInlineKatexHtml(node.text);
  const formulaInline =
    node.formula && !node.text.includes(node.formula.slice(0, 10))
      ? ` — ${renderInlineKatexHtml(node.formula.includes('$') ? node.formula : `$${node.formula}$`)}`
      : '';
  const isMatch =
    Boolean(searchTerm) &&
    (node.text.toLowerCase().includes(searchTerm) ||
      (node.details || '').toLowerCase().includes(searchTerm) ||
      (node.formula || '').toLowerCase().includes(searchTerm));

  const spanContent = `<span class="sc-mm-node${isMatch ? ' sc-mm-match' : ''}" data-node-id="${escapeHtmlAttr(node.id)}">${labelHtml}${formulaInline}</span>`;
  const prefix = depth <= 6 ? `${'#'.repeat(depth)} ` : `${'  '.repeat(depth - 7)}- `;
  const lines = [`${prefix}${spanContent}`];

  for (const child of node.children || []) {
    lines.push(treeToMarkmapMarkdown(child, depth + 1, indexMap, searchTerm));
  }
  return lines.join('\n');
}

function countTreeNodes(node: TreeItem): number {
  return 1 + (node.children || []).reduce((acc, c) => acc + countTreeNodes(c), 0);
}

export default function CarteMentale({ data, title }: { data?: any; title?: string }) {
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'light' || saved === 'dark') return saved;
    } catch {}
    return 'dark';
  });
  const isDark = theme === 'dark';

  const [paletteIdx, setPaletteIdx] = useState(0);
  const [viewMode, setViewMode] = useState<'map' | 'outline'>('map');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [expandLevel, setExpandLevel] = useState<number>(-1); // -1 = tout déplié
  const [selectedNode, setSelectedNode] = useState<TreeItem | null>(null);
  const [isExporting, setIsExporting] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const mmRef = useRef<Markmap | null>(null);

  const palette = PRESET_PALETTES[paletteIdx];
  const tree = useMemo(() => normalizeMindMapToTree(data, title), [data, title]);
  const totalNodes = useMemo(() => (tree ? countTreeNodes(tree) : 0), [tree]);
  const normalizedQuery = searchQuery.trim().toLowerCase();

  const { markmapRoot, nodeIndex } = useMemo(() => {
    const idx = new Map<string, TreeItem>();
    if (!tree) return { markmapRoot: null, nodeIndex: idx };
    const md = treeToMarkmapMarkdown(tree, 1, idx, normalizedQuery);
    const { root } = markmapTransformer.transform(md);
    return { markmapRoot: root, nodeIndex: idx };
  }, [tree, normalizedQuery]);

  // Monter et mettre à jour l'instance Markmap
  useEffect(() => {
    if (viewMode !== 'map' || !svgRef.current || !markmapRoot) return;
    const options = deriveOptions({
      color: palette.colors,
      duration: 320,
      maxWidth: 320,
      spacingHorizontal: 90,
      spacingVertical: 10,
      paddingX: 14,
      initialExpandLevel: expandLevel,
      pan: true,
      zoom: true,
    });

    if (!mmRef.current) {
      mmRef.current = Markmap.create(svgRef.current, options, markmapRoot);
    } else {
      mmRef.current.setOptions(options);
      mmRef.current.setData(markmapRoot);
    }

    const fitTimer = window.setTimeout(() => {
      try {
        mmRef.current?.fit();
      } catch {}
    }, 90);

    return () => window.clearTimeout(fitTimer);
  }, [markmapRoot, palette.colors, expandLevel, viewMode]);

  useEffect(() => {
    return () => {
      try {
        mmRef.current?.destroy();
      } catch {}
      mmRef.current = null;
    };
  }, []);

  // Clic sur un nœud Markmap -> ouvrir sa fiche détaillée (details + formule KaTeX)
  const handleSvgClick = useCallback(
    (e: React.MouseEvent<SVGSVGElement>) => {
      const target = e.target as HTMLElement | null;
      const nodeEl = target?.closest?.('[data-node-id]') as HTMLElement | null;
      if (!nodeEl) return;
      const nid = nodeEl.getAttribute('data-node-id');
      if (nid && nodeIndex.has(nid)) {
        setSelectedNode(nodeIndex.get(nid) || null);
      }
    },
    [nodeIndex]
  );

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      try {
        localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {}
      return next;
    });
  }, []);

  const handleToggleFullscreen = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      el.requestFullscreen?.().then(() => setIsFullscreen(true)).catch(() => setIsFullscreen((v) => !v));
    } else {
      document.exitFullscreen?.().then(() => setIsFullscreen(false)).catch(() => setIsFullscreen(false));
    }
  }, []);

  const handleExportSvg = useCallback(() => {
    if (!svgRef.current) return;
    const serializer = new XMLSerializer();
    const source = serializer.serializeToString(svgRef.current);
    const blob = new Blob([source], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `carte-mentale-${Date.now()}.svg`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }, []);

  const handleExportPng = useCallback(async () => {
    if (!svgRef.current || isExporting) return;
    setIsExporting(true);
    try {
      await exportSvgToPng(svgRef.current, tree?.text || 'carte-mentale');
    } catch (err) {
      console.error('[CarteMentale] Erreur export PNG:', err);
    } finally {
      setIsExporting(false);
    }
  }, [tree?.text, isExporting]);

  const handleExportPdf = useCallback(async () => {
    if (!svgRef.current || isExporting) return;
    setIsExporting(true);
    try {
      await exportSvgToPdf(svgRef.current, tree?.text || 'carte-mentale');
    } catch (err) {
      console.error('[CarteMentale] Erreur export PDF:', err);
    } finally {
      setIsExporting(false);
    }
  }, [tree?.text, isExporting]);

  if (!tree) {
    return (
      <div className={`w-full h-full min-h-[360px] flex items-center justify-center p-6 ${isDark ? 'bg-[#0B0F1A] text-slate-300' : 'bg-stone-50 text-stone-700'}`}>
        <p className="text-sm font-medium">Aucune donnée structurée trouvée pour cette carte mentale.</p>
      </div>
    );
  }

  const renderOutlineNode = (node: TreeItem, depth: number) => (
    <div key={node.id} className={depth > 0 ? 'ml-4 pl-3 border-l border-slate-700/50 space-y-2' : 'space-y-3'}>
      <div
        className={`p-3 rounded-lg border ${
          isDark ? 'bg-[#141A29] border-slate-700/80' : 'bg-white border-slate-200'
        }`}
      >
        <div className="flex items-center gap-2 font-bold text-xs sm:text-sm">
          <span
            className="w-2 h-2 rounded-xs shrink-0"
            style={{ backgroundColor: palette.colors[depth % palette.colors.length] }}
          />
          <MathText text={node.text} inline />
        </div>
        {node.details && (
          <div className={`mt-1.5 text-xs leading-relaxed ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
            <MathText text={node.details} />
          </div>
        )}
        {node.formula && (
          <div className={`mt-1.5 p-2 rounded border text-xs overflow-x-auto ${isDark ? 'bg-[#0B0F1A] border-slate-700' : 'bg-slate-50 border-slate-200'}`}>
            <MathText text={node.formula.includes('$') ? node.formula : `$${node.formula}$`} />
          </div>
        )}
      </div>
      {node.children.length > 0 && (
        <div className="space-y-2">{node.children.map((c) => renderOutlineNode(c, depth + 1))}</div>
      )}
    </div>
  );

  return (
    <div
      ref={containerRef}
      className={`w-full h-full min-h-[540px] flex flex-col overflow-hidden ${
        isDark ? 'bg-[#0B0F1A] text-slate-100' : 'bg-slate-50 text-slate-900'
      }`}
    >
      {/* Style dédié Markmap (thème sombre / clair + surbrillance recherche) */}
      <style>{`
        .studycloud-markmap-svg { font-family: inherit; }
        .studycloud-markmap-svg .markmap-foreign { color: ${isDark ? '#F1F5F9' : '#0F172A'}; font-size: 13px; line-height: 1.45; }
        .studycloud-markmap-svg .markmap-node-circle { cursor: pointer; }
        .studycloud-markmap-svg .sc-mm-node { cursor: pointer; display: inline-block; padding: 2px 4px; border-radius: 4px; transition: background 0.15s; }
        .studycloud-markmap-svg .sc-mm-node:hover { background: ${isDark ? 'rgba(249,115,22,0.18)' : 'rgba(249,115,22,0.12)'}; }
        .studycloud-markmap-svg .sc-mm-match { background: rgba(249,115,22,0.35) !important; outline: 1px solid #F97316; font-weight: 700; }
      `}</style>

      {/* Barre d'outils Markmap Pro */}
      <div
        className={`shrink-0 px-3 sm:px-4 py-2.5 border-b flex flex-wrap items-center justify-between gap-2 ${
          isDark ? 'bg-[#111726] border-slate-800' : 'bg-white border-slate-200'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="px-2 py-0.5 rounded bg-sky-500/15 border border-sky-500/35 text-sky-400 text-[10px] font-mono font-bold uppercase tracking-wider shrink-0">
            Carte Mentale
          </span>
          <h2 className="text-xs sm:text-sm font-extrabold truncate max-w-[190px] sm:max-w-xs">
            <MathText text={tree.text} inline />
          </h2>
          <span className={`hidden sm:inline text-[11px] font-mono ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            ({totalNodes} notions)
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Recherche */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Rechercher..."
              className={`pl-7 pr-2.5 py-1 text-xs rounded-md border w-28 sm:w-40 focus:outline-none focus:border-orange-500 ${
                isDark
                  ? 'bg-[#0B0F1A] border-slate-700 text-slate-100 placeholder:text-slate-500'
                  : 'bg-slate-50 border-slate-300 text-slate-900 placeholder:text-slate-400'
              }`}
            />
          </div>

          {/* Zoom +/- & Fit */}
          {viewMode === 'map' && (
            <>
              <button
                type="button"
                onClick={() => mmRef.current?.rescale(1.25)}
                title="Zoom avant"
                className={`p-1.5 rounded-md border cursor-pointer ${
                  isDark ? 'bg-[#1A2236] border-slate-700 text-slate-200 hover:border-orange-400' : 'bg-white border-slate-300 text-slate-700'
                }`}
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => mmRef.current?.rescale(0.8)}
                title="Zoom arrière"
                className={`p-1.5 rounded-md border cursor-pointer ${
                  isDark ? 'bg-[#1A2236] border-slate-700 text-slate-200 hover:border-orange-400' : 'bg-white border-slate-300 text-slate-700'
                }`}
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => mmRef.current?.fit()}
                title="Ajuster à l'écran"
                className={`p-1.5 rounded-md border cursor-pointer ${
                  isDark ? 'bg-[#1A2236] border-slate-700 text-slate-200 hover:border-orange-400' : 'bg-white border-slate-300 text-slate-700'
                }`}
              >
                <Crosshair className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setExpandLevel((l) => (l === 2 ? -1 : 2))}
                title={expandLevel === 2 ? 'Tout déplier' : 'Replier au niveau 2'}
                className={`p-1.5 rounded-md border cursor-pointer ${
                  isDark ? 'bg-[#1A2236] border-slate-700 text-slate-200 hover:border-orange-400' : 'bg-white border-slate-300 text-slate-700'
                }`}
              >
                {expandLevel === 2 ? <ChevronsUpDown className="w-3.5 h-3.5" /> : <ChevronsDownUp className="w-3.5 h-3.5" />}
              </button>
            </>
          )}

          {/* Vue Carte / Plan */}
          <button
            type="button"
            onClick={() => setViewMode((v) => (v === 'map' ? 'outline' : 'map'))}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-xs font-semibold cursor-pointer ${
              isDark ? 'bg-[#1A2236] border-slate-700 text-slate-200 hover:border-orange-400' : 'bg-white border-slate-300 text-slate-700'
            }`}
          >
            {viewMode === 'map' ? <ListTree className="w-3.5 h-3.5" /> : <Network className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{viewMode === 'map' ? 'Plan' : 'Carte'}</span>
          </button>

          {/* Palette */}
          <button
            type="button"
            onClick={() => setPaletteIdx((i) => (i + 1) % PRESET_PALETTES.length)}
            title={`Palette : ${palette.name}`}
            className={`p-1.5 rounded-md border cursor-pointer ${
              isDark ? 'bg-[#1A2236] border-slate-700 text-slate-200' : 'bg-white border-slate-300 text-slate-700'
            }`}
          >
            <Palette className="w-3.5 h-3.5" />
          </button>

          {/* Exports SVG / PNG / PDF */}
          {viewMode === 'map' && (
            <>
              <button
                type="button"
                onClick={handleExportSvg}
                title="Exporter en SVG vectoriel"
                className={`px-2 py-1 rounded-md border text-xs font-semibold cursor-pointer ${
                  isDark ? 'bg-[#1A2236] border-slate-700 text-slate-200 hover:border-orange-400' : 'bg-white border-slate-300 text-slate-700'
                }`}
              >
                SVG
              </button>
              <button
                type="button"
                disabled={isExporting}
                onClick={handleExportPng}
                title="Exporter en PNG HD"
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-xs font-semibold cursor-pointer disabled:opacity-50 ${
                  isDark ? 'bg-[#1A2236] border-slate-700 text-slate-200 hover:border-orange-400' : 'bg-white border-slate-300 text-slate-700'
                }`}
              >
                {isExporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ImageIcon className="w-3.5 h-3.5" />}
                <span className="hidden lg:inline">PNG</span>
              </button>
              <button
                type="button"
                disabled={isExporting}
                onClick={handleExportPdf}
                title="Exporter en PDF"
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-xs font-semibold cursor-pointer disabled:opacity-50 ${
                  isDark ? 'bg-[#1A2236] border-slate-700 text-slate-200 hover:border-orange-400' : 'bg-white border-slate-300 text-slate-700'
                }`}
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden lg:inline">PDF</span>
              </button>
            </>
          )}

          {/* Thème */}
          <button
            type="button"
            onClick={toggleTheme}
            title={isDark ? 'Papier clair' : 'Mode sombre Studio'}
            className={`p-1.5 rounded-md border cursor-pointer ${
              isDark ? 'bg-[#1A2236] border-slate-700 text-amber-300' : 'bg-white border-slate-300 text-indigo-600'
            }`}
          >
            {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>

          {/* Plein écran */}
          <button
            type="button"
            onClick={handleToggleFullscreen}
            title={isFullscreen ? 'Quitter le plein écran' : 'Plein écran'}
            className={`p-1.5 rounded-md border cursor-pointer ${
              isDark ? 'bg-[#1A2236] border-slate-700 text-slate-200' : 'bg-white border-slate-300 text-slate-700'
            }`}
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>

          {/* Reset */}
          <button
            type="button"
            onClick={() => {
              setExpandLevel(-1);
              setSearchQuery('');
              setSelectedNode(null);
              mmRef.current?.fit();
            }}
            title="Réinitialiser"
            className={`p-1.5 rounded-md border cursor-pointer ${
              isDark ? 'bg-[#1A2236] border-slate-700 text-slate-300' : 'bg-white border-slate-300 text-slate-700'
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Zone interactive Markmap OU Plan */}
      <div className="flex-1 min-h-0 relative flex flex-col">
        {viewMode === 'map' ? (
          <div className="flex-1 min-h-[460px] w-full relative">
            <svg
              ref={svgRef}
              onClick={handleSvgClick}
              className="studycloud-markmap-svg w-full h-full block"
            />
            <div
              className={`pointer-events-none absolute bottom-3 left-3 px-2.5 py-1 rounded border text-[11px] font-medium ${
                isDark
                  ? 'bg-[#111726]/90 border-slate-800 text-slate-400'
                  : 'bg-white/90 border-slate-200 text-slate-500'
              }`}
            >
              Cliquez sur un rond pour plier/déplier une branche • Cliquez sur un texte pour lire ses détails
            </div>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 max-w-4xl w-full mx-auto">
            {renderOutlineNode(tree, 0)}
          </div>
        )}

        {/* Barre d'explication détaillée du nœud cliqué */}
        {selectedNode && viewMode === 'map' && (
          <div
            className={`shrink-0 border-t px-4 py-3 space-y-1.5 ${
              isDark ? 'bg-[#111726] border-slate-800' : 'bg-white border-slate-200'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs sm:text-sm font-extrabold text-orange-400">
                <MathText text={selectedNode.text} inline />
              </h3>
              <button
                type="button"
                onClick={() => setSelectedNode(null)}
                className={`p-1 rounded cursor-pointer ${isDark ? 'hover:bg-slate-800 text-slate-400' : 'hover:bg-slate-100 text-slate-500'}`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {selectedNode.details ? (
              <div className="text-xs sm:text-sm leading-relaxed max-h-32 overflow-y-auto">
                <MathText text={selectedNode.details} />
              </div>
            ) : (
              <p className={`text-xs italic ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                {selectedNode.children.length > 0
                  ? `Cette branche regroupe ${selectedNode.children.length} sous-notion(s).`
                  : 'Notion clé de la carte mentale.'}
              </p>
            )}
            {selectedNode.formula && (
              <div className={`p-2 rounded border text-xs overflow-x-auto ${isDark ? 'bg-[#0B0F1A] border-slate-700' : 'bg-slate-50 border-slate-200'}`}>
                <MathText text={selectedNode.formula.includes('$') ? selectedNode.formula : `$${selectedNode.formula}$`} />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
