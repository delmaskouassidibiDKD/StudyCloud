import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  Handle,
  Position,
  MarkerType,
  useNodesState,
  useEdgesState,
  useReactFlow,
  type Node,
  type Edge,
  type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import dagre from '@dagrejs/dagre';
import html2canvas from 'html2canvas';
import {
  Maximize2,
  Minimize2,
  RotateCcw,
  Download,
  Image as ImageIcon,
  Palette,
  Crosshair,
  LayoutGrid,
  ListTree,
  Search,
  ChevronDown,
  ChevronRight,
  Sun,
  Moon,
  Loader2,
  ArrowDownUp,
  ArrowLeftRight,
  Edit2,
  Check,
  X,
  ChevronsDownUp,
  ChevronsUpDown,
} from 'lucide-react';
import { MathText } from '../MathText';
import { safeJsonParse } from '../../services/api';
import { downloadStudyCreation } from '../../utils/creationDownloader';

const THEME_STORAGE_KEY = 'studycloud-creation-theme';

export interface ConceptCard {
  id: string;
  parentId: string | null;
  level: 0 | 1 | 2;
  pillTitle: string;
  description: string;
  formula?: string;
  relationLabel?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  pillWidth: number;
  color: string;
  shadowColor?: string;
  collapsed?: boolean;
}

export interface ConceptRelationEdge {
  id: string;
  source: string;
  target: string;
  label?: string;
  color: string;
}

export interface ConceptMapDataset {
  id: string;
  name: string;
  badge: string;
  rootTitle: string;
  rootColor: string;
  cards: ConceptCard[];
  edges: ConceptRelationEdge[];
}

interface ConceptFlowNodeData extends Record<string, unknown> {
  pillTitle: string;
  description: string;
  formula?: string;
  level: 0 | 1 | 2;
  color: string;
  isDark: boolean;
  direction: 'TB' | 'LR';
  hasChildren: boolean;
  isCollapsed: boolean;
  hiddenCount: number;
  isHighlighted: boolean;
  isSelected: boolean;
  onToggleCollapse: (id: string) => void;
  onSelect: (id: string) => void;
}

const PRESET_PALETTES = [
  { name: 'Studio Vif', colors: ['#0891B2', '#059669', '#DB2777', '#2563EB', '#D97706', '#7C3AED'] },
  { name: 'Océan Pro', colors: ['#0284C7', '#0D9488', '#4F46E5', '#0369A1', '#0891B2', '#6D28D9'] },
  { name: 'Ambre & Feu', colors: ['#EA580C', '#D97706', '#DC2626', '#2563EB', '#059669', '#9333EA'] },
];

function cleanConceptText(text: any): string {
  if (!text) return '';
  if (typeof text !== 'string') return String(text);
  const cleaned = text.trim();
  if (
    cleaned.startsWith('{') ||
    cleaned.startsWith('[') ||
    cleaned.includes('"noeud_central"') ||
    cleaned.includes('"connecteurs"') ||
    cleaned.includes('":')
  ) {
    return '';
  }
  if (/^voici\s+(?:votre\s+)?(?:carte|synthèse|schéma)/i.test(cleaned)) {
    return '';
  }
  // Préserver absolument les underscores "_" pour les indices mathématiques (I_N, V_1, \varphi_1)
  return cleaned
    .replace(/^[\s*#\-–—]+/, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/[*#`]/g, '')
    .trim();
}

function formatFormulaClean(rawFormula: string): { formula: string; trailingNote: string } {
  const trimmed = String(rawFormula || '').trim();
  if (!trimmed) return { formula: '', trailingNote: '' };
  const trailingNoteMatch = trimmed.match(/^(.*?)(\s*\([a-zA-ZÀ-ÿ]{3,}(?:\s+[a-zA-ZÀ-ÿ'’]{2,})+\)\s*)$/);
  if (!trimmed.includes('$') && trailingNoteMatch && trailingNoteMatch[1].trim().length >= 3) {
    return {
      formula: `$${trailingNoteMatch[1].trim()}$`,
      trailingNote: trailingNoteMatch[2].trim(),
    };
  }
  return {
    formula: trimmed.includes('$') ? trimmed : `$${trimmed}$`,
    trailingNote: '',
  };
}

export function computeConceptCardHeight(
  desc: string,
  colWidth: number,
  isHeader = false,
  hasFormula = false
): number {
  const text = (desc || '').trim();
  if (!text && !hasFormula) return isHeader ? 86 : 96;

  const totalFracCount = (text.match(/\\+(?:d?frac)/g) || []).length;
  const sqrtCount = (text.match(/\\+sqrt/g) || []).length;
  const cleanChars = text
    .replace(/\\+[a-zA-Z]+/g, ' ')
    .replace(/[{}$_^]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  const explicitLines = text.split(/\r?\n/).length;
  const innerWidth = Math.max(180, colWidth - 32);
  const charsPerLine = Math.max(24, Math.floor(innerWidth / 7.2));
  const estimatedLines = Math.max(explicitLines, Math.ceil(cleanChars.length / charsPerLine));

  const baseH = estimatedLines * 22 + totalFracCount * 22 + sqrtCount * 16 + (hasFormula ? 46 : 0);
  const headerOverhead = isHeader ? 54 : 58;
  return Math.max(isHeader ? 92 : 112, Math.min(390, Math.round(baseH + headerOverhead)));
}

function normalizeConceptGraph(data: any, fallbackTitle?: string, paletteColors = PRESET_PALETTES[0].colors): ConceptMapDataset | null {
  if (!data) return null;
  let raw = data;
  if (typeof raw === 'string') {
    const parsed = safeJsonParse(raw);
    if (parsed) raw = parsed;
  }
  let actualData =
    raw && typeof raw === 'object'
      ? raw.creation_data || raw.content || raw.mind_map || raw.mindmap || raw.mindMap || raw
      : raw;
  if (typeof actualData === 'string') {
    const parsed = safeJsonParse(actualData);
    if (parsed) actualData = parsed.creation_data || parsed.content || parsed;
  }
  if (!actualData || typeof actualData !== 'object') return null;

  const rootColor = actualData.rootColor || '#EA580C';

  // Format 1 : Legacy cards array déjà structuré
  if (Array.isArray(actualData.cards) && actualData.cards.length > 0) {
    const validCards = actualData.cards.filter(
      (c: any) => c && (c.pillTitle || c.title) && !String(c.pillTitle || c.title).startsWith('{')
    );
    if (validCards.length > 0) {
      const rootTitle = cleanConceptText(
        actualData.root_title || actualData.rootTitle || actualData.title || fallbackTitle || 'CARTE CONCEPTUELLE'
      );
      const hasRootCard = validCards.some((c: any) => c.level === 0 || !c.parentId);
      const cards: ConceptCard[] = [];
      const edges: ConceptRelationEdge[] = [];

      if (!hasRootCard) {
        cards.push({
          id: 'root',
          parentId: null,
          level: 0,
          pillTitle: rootTitle,
          description: '',
          x: 0,
          y: 0,
          width: 320,
          height: 82,
          pillWidth: 280,
          color: rootColor,
        });
      }

      validCards.forEach((c: any, idx: number) => {
        const lvl: 0 | 1 | 2 = c.level === 0 ? 0 : c.level === 1 ? 1 : 2;
        const color = c.color || paletteColors[idx % paletteColors.length];
        const desc = cleanConceptText(c.description || '');
        const w = lvl === 0 ? 320 : lvl === 1 ? 280 : 300;
        const h = computeConceptCardHeight(desc, w, lvl <= 1, Boolean(c.formula));
        const pId = c.parentId || (lvl === 0 ? null : 'root');
        cards.push({
          id: String(c.id || `card_${idx}`),
          parentId: pId ? String(pId) : null,
          level: lvl,
          pillTitle: cleanConceptText(c.pillTitle || c.title || `Concept ${idx + 1}`),
          description: desc,
          formula: c.formula ? String(c.formula) : undefined,
          x: 0,
          y: 0,
          width: w,
          height: h,
          pillWidth: w - 20,
          color,
        });
        if (pId) {
          edges.push({
            id: `e_${pId}_${c.id || idx}`,
            source: String(pId),
            target: String(c.id || `card_${idx}`),
            label: c.relationLabel || undefined,
            color,
          });
        }
      });

      return {
        id: 'ai-concept-cards',
        name: actualData.name || actualData.title || fallbackTitle || 'Carte Conceptuelle',
        badge: 'Graphe Conceptuel',
        rootTitle,
        rootColor,
        cards,
        edges,
      };
    }
  }

  // Format 2 : noeud_central + noeuds + connecteurs (vrais liens relationnels !)
  if (actualData.noeud_central || Array.isArray(actualData.noeuds)) {
    const ncTitle = cleanConceptText(
      actualData.noeud_central?.nom ||
        actualData.noeud_central?.label ||
        actualData.noeud_central?.title ||
        actualData.titre ||
        actualData.title ||
        fallbackTitle ||
        'CARTE CONCEPTUELLE'
    );
    const ncDesc = cleanConceptText(actualData.noeud_central?.description || actualData.noeud_central?.resume || '');
    const rawNodes: any[] = Array.isArray(actualData.noeuds) ? actualData.noeuds : [];
    const rawConnectors: any[] = Array.isArray(actualData.connecteurs) ? actualData.connecteurs : [];

    const rootId = String(actualData.noeud_central?.id || 'NC');
    const cards: ConceptCard[] = [
      {
        id: rootId,
        parentId: null,
        level: 0,
        pillTitle: ncTitle || 'CARTE CONCEPTUELLE',
        description: ncDesc,
        x: 0,
        y: 0,
        width: 330,
        height: computeConceptCardHeight(ncDesc, 330, true),
        pillWidth: 300,
        color: rootColor,
      },
    ];
    const edges: ConceptRelationEdge[] = [];
    const nodeColorMap = new Map<string, string>();
    nodeColorMap.set(rootId, rootColor);

    const topNodes = rawNodes.filter((n) => {
      const p = n.parent || n.parentId;
      return !p || p === rootId || p === 'NC' || p === 'root' || p === 'noeud_central' || ['catégorie', 'pilier', 'branche'].includes(String(n.type || '').toLowerCase());
    });
    const topIds = new Set(topNodes.map((n, i) => String(n.id || `n_top_${i}`)));

    topNodes.forEach((tl, idx) => {
      const id = String(tl.id || `n_top_${idx}`);
      const color = paletteColors[idx % paletteColors.length];
      nodeColorMap.set(id, color);
      const desc = cleanConceptText(tl.description || tl.role || tl.desc || '');
      const { formula, trailingNote } = formatFormulaClean(tl.formula || tl.formule || '');
      const fullDesc = trailingNote ? `${desc}${desc ? ' ' : ''}${trailingNote}` : desc;
      cards.push({
        id,
        parentId: rootId,
        level: 1,
        pillTitle: cleanConceptText(tl.nom || tl.label || tl.title || id),
        description: fullDesc,
        formula: formula || undefined,
        x: 0,
        y: 0,
        width: 285,
        height: computeConceptCardHeight(fullDesc, 285, true, Boolean(formula)),
        pillWidth: 260,
        color,
      });
    });

    rawNodes.forEach((n, idx) => {
      const id = String(n.id || `n_sub_${idx}`);
      if (topIds.has(id) || id === rootId) return;
      const rawParent = String(n.parent || n.parentId || '').trim();
      const connectorFrom = rawConnectors.find((c) => String(c.cible || c.target) === id);
      const resolvedParent = rawParent || (connectorFrom ? String(connectorFrom.source || rootId) : rootId);
      const color = nodeColorMap.get(resolvedParent) || paletteColors[idx % paletteColors.length];
      nodeColorMap.set(id, color);
      const desc = cleanConceptText(n.description || n.desc || n.details || '');
      const { formula, trailingNote } = formatFormulaClean(n.formula || n.formule || '');
      const normDesc = desc.replace(/[\s$]+/g, '');
      const normForm = formula.replace(/[\s$]+/g, '');
      const dedupFormula = normForm.length >= 6 && normDesc.includes(normForm.slice(0, 14)) ? '' : formula;
      const fullDesc = trailingNote ? `${desc}${desc ? ' ' : ''}${trailingNote}` : desc;
      cards.push({
        id,
        parentId: resolvedParent,
        level: 2,
        pillTitle: cleanConceptText(n.nom || n.label || n.title || id),
        description: fullDesc,
        formula: dedupFormula || undefined,
        x: 0,
        y: 0,
        width: 300,
        height: computeConceptCardHeight(fullDesc, 300, false, Boolean(dedupFormula)),
        pillWidth: 270,
        color,
      });
    });

    const cardIds = new Set(cards.map((c) => c.id));
    const edgeKeys = new Set<string>();

    // Connecteurs explicites avec libellé sémantique ("provoque", "dépend de", ...)
    rawConnectors.forEach((conn, idx) => {
      const src = String(conn.source || conn.from || '').trim();
      const tgt = String(conn.cible || conn.target || conn.to || '').trim();
      if (!src || !tgt || !cardIds.has(src) || !cardIds.has(tgt) || src === tgt) return;
      const key = `${src}->${tgt}`;
      if (edgeKeys.has(key)) return;
      edgeKeys.add(key);
      edges.push({
        id: `conn_${idx}_${src}_${tgt}`,
        source: src,
        target: tgt,
        label: cleanConceptText(conn.relation || conn.label || '') || undefined,
        color: nodeColorMap.get(tgt) || nodeColorMap.get(src) || '#0891B2',
      });
    });

    // Assurer la connectivité hiérarchique pour tout nœud sans connecteur explicite
    cards.forEach((c) => {
      if (!c.parentId || !cardIds.has(c.parentId)) return;
      const key = `${c.parentId}->${c.id}`;
      if (edgeKeys.has(key)) return;
      edgeKeys.add(key);
      edges.push({
        id: `hier_${c.parentId}_${c.id}`,
        source: c.parentId,
        target: c.id,
        color: c.color,
      });
    });

    if (cards.length > 1) {
      return {
        id: 'ai-concept-noeuds',
        name: ncTitle || fallbackTitle || 'Carte Conceptuelle',
        badge: 'Graphe Conceptuel',
        rootTitle: ncTitle || 'CARTE CONCEPTUELLE',
        rootColor,
        cards,
        edges,
      };
    }
  }

  // Format 3 : columns / piliers / branches / root.children / children / categories
  const rawCols: any[] = Array.isArray(actualData.columns)
    ? actualData.columns
    : Array.isArray(actualData.piliers)
    ? actualData.piliers
    : Array.isArray(actualData.branches)
    ? actualData.branches
    : Array.isArray(actualData.root?.children)
    ? actualData.root.children
    : Array.isArray(actualData.children)
    ? actualData.children
    : Array.isArray(actualData.categories)
    ? actualData.categories
    : [];

  const cols = rawCols.filter((col: any) => {
    if (!col) return false;
    const t = typeof col === 'string' ? col : col.branch_title || col.title || col.name || col.label || '';
    return typeof t === 'string' && !t.startsWith('{') && !t.includes('":');
  });

  if (cols.length === 0) return null;

  const rootTitle = cleanConceptText(
    actualData.root_title ||
      actualData.rootTitle ||
      actualData.root?.label ||
      actualData.title ||
      actualData.name ||
      fallbackTitle ||
      'CARTE CONCEPTUELLE'
  );
  const rootDesc = cleanConceptText(actualData.subtitle || actualData.overview || actualData.root?.details || '');

  const cards: ConceptCard[] = [
    {
      id: 'root',
      parentId: null,
      level: 0,
      pillTitle: rootTitle,
      description: rootDesc,
      x: 0,
      y: 0,
      width: 340,
      height: computeConceptCardHeight(rootDesc, 340, true),
      pillWidth: 310,
      color: rootColor,
    },
  ];
  const edges: ConceptRelationEdge[] = [];

  cols.forEach((col: any, colIdx: number) => {
    const colId = `col_${colIdx + 1}`;
    const color = paletteColors[colIdx % paletteColors.length];
    const colTitle = cleanConceptText(
      typeof col === 'string' ? col : col.branch_title || col.title || col.label || col.name || `Axe ${colIdx + 1}`
    );
    const items: any[] =
      typeof col === 'object'
        ? col.items || col.cards || col.children || col.concepts || col.nodes || col.sub_concepts || []
        : [];
    const colDesc = cleanConceptText(typeof col === 'object' ? col.description || col.subtitle || col.summary || col.details || '' : '');
    const colW = 290;

    cards.push({
      id: colId,
      parentId: 'root',
      level: 1,
      pillTitle: colTitle,
      description: colDesc,
      x: 0,
      y: 0,
      width: colW,
      height: computeConceptCardHeight(colDesc, colW, true),
      pillWidth: colW - 24,
      color,
    });
    edges.push({
      id: `e_root_${colId}`,
      source: 'root',
      target: colId,
      label: typeof col === 'object' ? cleanConceptText(col.relation || '') || undefined : undefined,
      color,
    });

    items.forEach((item: any, iIdx: number) => {
      const cardId = `${colId}_c_${iIdx + 1}`;
      const rawTitle =
        typeof item === 'string'
          ? `Concept ${iIdx + 1}`
          : item.title || item.pillTitle || item.label || item.concept || item.name || `Concept ${iIdx + 1}`;
      const cardTitle = cleanConceptText(rawTitle) || `Concept ${iIdx + 1}`;
      const rawDesc =
        typeof item === 'string'
          ? item
          : item.description || item.desc || item.body || item.details || item.content || '';
      let cardDesc = cleanConceptText(rawDesc);

      const rawFormula =
        typeof item === 'object' ? String(item.formula || item.formule || item.math || item.equation || '').trim() : '';
      let cleanFormula = '';
      if (rawFormula) {
        const parsedF = formatFormulaClean(rawFormula);
        const normDesc = cardDesc.replace(/[\s$]+/g, '');
        const normForm = parsedF.formula.replace(/[\s$]+/g, '');
        if (!(normForm.length >= 6 && normDesc.includes(normForm.slice(0, 14)))) {
          cleanFormula = parsedF.formula;
        }
        if (parsedF.trailingNote && !cardDesc.includes(parsedF.trailingNote)) {
          cardDesc = cardDesc ? `${cardDesc}\n${parsedF.trailingNote}` : parsedF.trailingNote;
        }
      }

      if (typeof item === 'object' && Array.isArray(item.children) && item.children.length > 0) {
        const subLines = item.children
          .map((c: any) => {
            if (typeof c === 'string') return cleanConceptText(c);
            const lbl = cleanConceptText(c.label || c.title || c.name || c.description || '');
            const f = c.formula || c.formule ? formatFormulaClean(c.formula || c.formule).formula : '';
            return f ? `${lbl} ${f}` : lbl;
          })
          .filter(Boolean);
        if (subLines.length > 0) {
          cardDesc = cardDesc ? `${cardDesc}\n\n${subLines.map((s: string) => `- ${s}`).join('\n')}` : subLines.map((s: string) => `- ${s}`).join('\n');
        }
      }

      const cardW = cleanFormula || cardDesc.length > 130 ? 320 : 295;
      cards.push({
        id: cardId,
        parentId: colId,
        level: 2,
        pillTitle: cardTitle,
        description: cardDesc,
        formula: cleanFormula || undefined,
        x: 0,
        y: 0,
        width: cardW,
        height: computeConceptCardHeight(cardDesc, cardW, false, Boolean(cleanFormula)),
        pillWidth: cardW - 24,
        color,
      });
      edges.push({
        id: `e_${colId}_${cardId}`,
        source: colId,
        target: cardId,
        label: typeof item === 'object' ? cleanConceptText(item.relation || '') || undefined : undefined,
        color,
      });
    });
  });

  return {
    id: 'ai-concept-columns',
    name: rootTitle || fallbackTitle || 'Carte Conceptuelle',
    badge: 'Graphe Conceptuel',
    rootTitle,
    rootColor,
    cards,
    edges,
  };
}

function layoutWithDagre(
  cards: ConceptCard[],
  edges: ConceptRelationEdge[],
  direction: 'TB' | 'LR',
  collapsedIds: Set<string>
): { visibleCards: ConceptCard[]; visibleEdges: ConceptRelationEdge[]; positions: Map<string, { x: number; y: number }> } {
  // Déterminer tous les descendants masqués des nœuds repliés
  const childrenByParent = new Map<string, string[]>();
  cards.forEach((c) => {
    if (c.parentId) {
      const list = childrenByParent.get(c.parentId) || [];
      list.push(c.id);
      childrenByParent.set(c.parentId, list);
    }
  });

  const hiddenIds = new Set<string>();
  const hideDescendants = (id: string) => {
    const kids = childrenByParent.get(id) || [];
    for (const k of kids) {
      if (!hiddenIds.has(k)) {
        hiddenIds.add(k);
        hideDescendants(k);
      }
    }
  };
  collapsedIds.forEach((id) => hideDescendants(id));

  const visibleCards = cards.filter((c) => !hiddenIds.has(c.id));
  const visibleSet = new Set(visibleCards.map((c) => c.id));
  const visibleEdges = edges.filter((e) => visibleSet.has(e.source) && visibleSet.has(e.target));

  const g = new dagre.graphlib.Graph().setDefaultEdgeLabel(() => ({}));
  g.setGraph({
    rankdir: direction,
    nodesep: direction === 'TB' ? 38 : 28,
    ranksep: direction === 'TB' ? 76 : 96,
    marginx: 40,
    marginy: 40,
  });

  visibleCards.forEach((c) => {
    g.setNode(c.id, { width: c.width, height: c.height });
  });
  visibleEdges.forEach((e) => {
    g.setEdge(e.source, e.target);
  });

  dagre.layout(g);

  const positions = new Map<string, { x: number; y: number }>();
  visibleCards.forEach((c) => {
    const pos = g.node(c.id);
    if (pos) {
      positions.set(c.id, {
        x: Math.round(pos.x - c.width / 2),
        y: Math.round(pos.y - c.height / 2),
      });
    } else {
      positions.set(c.id, { x: 0, y: 0 });
    }
  });

  return { visibleCards, visibleEdges, positions };
}

const ConceptFlowNode = React.memo(({ id, data }: NodeProps<Node<ConceptFlowNodeData>>) => {
  const isRoot = data.level === 0;
  const isPillar = data.level === 1;
  const targetPos = data.direction === 'TB' ? Position.Top : Position.Left;
  const sourcePos = data.direction === 'TB' ? Position.Bottom : Position.Right;

  return (
    <div
      onClick={() => data.onSelect(id)}
      style={{
        borderColor: data.isSelected || data.isHighlighted ? '#F97316' : isRoot ? data.color : data.isDark ? '#2A344B' : '#CBD5E1',
        boxShadow: data.isHighlighted
          ? '0 0 0 3px rgba(249,115,22,0.45)'
          : data.isSelected
            ? '0 0 0 2px rgba(249,115,22,0.75)'
            : data.isDark
              ? '0 10px 24px -8px rgba(0,0,0,0.55)'
              : '0 8px 20px -8px rgba(15,23,42,0.14)',
      }}
      className={`group rounded-lg border transition-all select-text cursor-pointer overflow-hidden ${
        isRoot
          ? data.isDark
            ? 'bg-gradient-to-br from-[#1F2436] to-[#131724] text-white border-2'
            : 'bg-gradient-to-br from-orange-600 to-amber-600 text-white border-2'
          : data.isDark
            ? 'bg-[#141A29] text-slate-100'
            : 'bg-white text-slate-900'
      }`}
    >
      {!isRoot && (
        <Handle
          type="target"
          position={targetPos}
          style={{ background: data.color, width: 8, height: 8, border: '2px solid #0f172a' }}
        />
      )}

      {/* Bande supérieure d'accent couleur */}
      {!isRoot && (
        <div
          className="h-1 w-full"
          style={{ backgroundColor: data.color }}
        />
      )}

      <div className="p-3 sm:p-3.5 space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div
            className={`font-extrabold leading-snug break-words min-w-0 flex-1 ${
              isRoot
                ? 'text-sm sm:text-[15px] uppercase tracking-wide text-center'
                : isPillar
                  ? 'text-[12.5px] uppercase tracking-wide'
                  : 'text-[11.5px] uppercase tracking-wider'
            }`}
            style={!isRoot ? { color: data.isDark ? '#F8FAFC' : '#0F172A' } : undefined}
          >
            {!isRoot && (
              <span
                className="inline-block w-2 h-2 rounded-xs mr-1.5 align-middle"
                style={{ backgroundColor: data.color }}
              />
            )}
            <MathText text={data.pillTitle} inline />
          </div>

          {data.hasChildren && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                data.onToggleCollapse(id);
              }}
              title={data.isCollapsed ? 'Déplier cette branche' : 'Replier cette branche'}
              className={`shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border text-[10px] font-bold cursor-pointer transition-colors ${
                isRoot
                  ? 'bg-white/15 border-white/30 text-white hover:bg-white/25'
                  : data.isDark
                    ? 'bg-slate-800 border-slate-700 text-slate-300 hover:border-orange-400'
                    : 'bg-slate-100 border-slate-300 text-slate-700 hover:border-orange-500'
              }`}
            >
              {data.isCollapsed ? (
                <>
                  <ChevronRight className="w-3 h-3" />
                  <span>+{data.hiddenCount}</span>
                </>
              ) : (
                <ChevronDown className="w-3 h-3" />
              )}
            </button>
          )}
        </div>

        {data.description && (
          <div
            className={`text-[12px] leading-relaxed break-words ${
              isRoot
                ? 'text-white/90 text-center'
                : data.isDark
                  ? 'text-slate-300'
                  : 'text-slate-700'
            }`}
          >
            <MathText text={data.description} />
          </div>
        )}

        {data.formula && (
          <div
            className={`rounded-md px-2.5 py-1.5 border text-[12px] overflow-x-auto ${
              data.isDark
                ? 'bg-[#0C101B] border-slate-700/80 text-sky-200'
                : 'bg-slate-50 border-slate-200 text-slate-900'
            }`}
          >
            <MathText text={data.formula} />
          </div>
        )}
      </div>

      {data.hasChildren && (
        <Handle
          type="source"
          position={sourcePos}
          style={{ background: data.color, width: 8, height: 8, border: '2px solid #0f172a' }}
        />
      )}
    </div>
  );
});

ConceptFlowNode.displayName = 'ConceptFlowNode';
const NODE_TYPES = { conceptNode: ConceptFlowNode };

function ConceptMapFlowInner({ data, title }: { data?: any; title?: string }) {
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'light' || saved === 'dark') return saved;
    } catch {}
    return 'dark';
  });
  const isDark = theme === 'dark';

  const [paletteIdx, setPaletteIdx] = useState(0);
  const [direction, setDirection] = useState<'TB' | 'LR'>('TB');
  const [viewMode, setViewMode] = useState<'graph' | 'outline'>('graph');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set());
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [editingCardId, setEditingCardId] = useState<string | null>(null);
  const [editTitleDraft, setEditTitleDraft] = useState('');
  const [editDescDraft, setEditDescDraft] = useState('');
  const [customEdits, setCustomEdits] = useState<Record<string, { pillTitle: string; description: string }>>({});
  const [isExporting, setIsExporting] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const flowWrapperRef = useRef<HTMLDivElement>(null);
  const { fitView } = useReactFlow();

  const palette = PRESET_PALETTES[paletteIdx];

  const baseDataset = useMemo(
    () => normalizeConceptGraph(data, title, palette.colors),
    [data, title, palette.colors]
  );

  const cardsWithEdits = useMemo(() => {
    if (!baseDataset) return [];
    return baseDataset.cards.map((c) => {
      const ov = customEdits[c.id];
      if (!ov) return c;
      const newH = computeConceptCardHeight(ov.description, c.width, c.level <= 1, Boolean(c.formula));
      return { ...c, pillTitle: ov.pillTitle, description: ov.description, height: newH };
    });
  }, [baseDataset, customEdits]);

  const childrenCountMap = useMemo(() => {
    const counts = new Map<string, number>();
    const direct = new Map<string, string[]>();
    cardsWithEdits.forEach((c) => {
      if (c.parentId) {
        const list = direct.get(c.parentId) || [];
        list.push(c.id);
        direct.set(c.parentId, list);
      }
    });
    const countAll = (id: string): number => {
      const kids = direct.get(id) || [];
      return kids.reduce((acc, k) => acc + 1 + countAll(k), 0);
    };
    cardsWithEdits.forEach((c) => counts.set(c.id, countAll(c.id)));
    return counts;
  }, [cardsWithEdits]);

  const toggleCollapse = useCallback((id: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleSelectCard = useCallback((id: string) => {
    setSelectedCardId(id);
    setEditingCardId(null);
  }, []);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const { flowNodes, flowEdges } = useMemo(() => {
    if (!baseDataset || cardsWithEdits.length === 0) {
      return { flowNodes: [] as Node<ConceptFlowNodeData>[], flowEdges: [] as Edge[] };
    }
    const { visibleCards, visibleEdges, positions } = layoutWithDagre(
      cardsWithEdits,
      baseDataset.edges,
      direction,
      collapsedIds
    );

    const nodes: Node<ConceptFlowNodeData>[] = visibleCards.map((c) => {
      const pos = positions.get(c.id) || { x: 0, y: 0 };
      const match = Boolean(
        normalizedQuery &&
          (c.pillTitle.toLowerCase().includes(normalizedQuery) ||
            c.description.toLowerCase().includes(normalizedQuery) ||
            (c.formula || '').toLowerCase().includes(normalizedQuery))
      );
      const hiddenCount = childrenCountMap.get(c.id) || 0;
      return {
        id: c.id,
        type: 'conceptNode',
        position: pos,
        style: { width: c.width },
        data: {
          pillTitle: c.pillTitle,
          description: c.description,
          formula: c.formula,
          level: c.level,
          color: c.color,
          isDark,
          direction,
          hasChildren: hiddenCount > 0,
          isCollapsed: collapsedIds.has(c.id),
          hiddenCount,
          isHighlighted: match,
          isSelected: selectedCardId === c.id,
          onToggleCollapse: toggleCollapse,
          onSelect: handleSelectCard,
        },
      };
    });

    const edges: Edge[] = visibleEdges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      type: 'smoothstep',
      label: e.label,
      animated: false,
      style: {
        stroke: e.color,
        strokeWidth: 2,
        opacity: isDark ? 0.85 : 0.78,
      },
      labelStyle: {
        fill: isDark ? '#F8FAFC' : '#0F172A',
        fontSize: 11,
        fontWeight: 700,
      },
      labelBgStyle: {
        fill: isDark ? '#1E293B' : '#FFFFFF',
        fillOpacity: 0.94,
        stroke: e.color,
        strokeWidth: 1,
      },
      labelBgPadding: [6, 3] as [number, number],
      labelBgBorderRadius: 6,
      markerEnd: {
        type: MarkerType.ArrowClosed,
        width: 16,
        height: 16,
        color: e.color,
      },
    }));

    return { flowNodes: nodes, flowEdges: edges };
  }, [
    baseDataset,
    cardsWithEdits,
    direction,
    collapsedIds,
    normalizedQuery,
    childrenCountMap,
    isDark,
    selectedCardId,
    toggleCollapse,
    handleSelectCard,
  ]);

  const [nodes, setNodes, onNodesChange] = useNodesState<Node<ConceptFlowNodeData>>(flowNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(flowEdges);

  useEffect(() => {
    setNodes(flowNodes);
    setEdges(flowEdges);
  }, [flowNodes, flowEdges, setNodes, setEdges]);

  useEffect(() => {
    if (viewMode !== 'graph') return;
    const t = window.setTimeout(() => {
      try {
        fitView({ padding: 0.14, duration: 280 });
      } catch {}
    }, 60);
    return () => window.clearTimeout(t);
  }, [direction, collapsedIds, viewMode, baseDataset?.id, fitView]);

  useEffect(() => {
    if (!normalizedQuery || viewMode !== 'graph') return;
    const matched = nodes.filter((n) => n.data.isHighlighted);
    if (matched.length > 0) {
      try {
        fitView({ nodes: matched, padding: 0.35, duration: 320 });
      } catch {}
    }
  }, [normalizedQuery, viewMode, nodes, fitView]);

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

  const handleExportPng = useCallback(async () => {
    if (!flowWrapperRef.current || isExporting) return;
    setIsExporting(true);
    try {
      fitView({ padding: 0.12, duration: 0 });
      await new Promise((r) => setTimeout(r, 120));
      const canvas = await html2canvas(flowWrapperRef.current, {
        scale: 2,
        backgroundColor: isDark ? '#0B0F1A' : '#F8FAFC',
        useCORS: true,
        logging: false,
      });
      const link = document.createElement('a');
      link.download = `carte-conceptuelle-${Date.now()}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    } catch (err) {
      console.error('[CarteConceptuelle] Erreur export PNG:', err);
    } finally {
      setIsExporting(false);
    }
  }, [fitView, isDark, isExporting]);

  const handleExportHtml = useCallback(async () => {
    if (!baseDataset) return;
    await downloadStudyCreation({
      title: baseDataset.name,
      toolType: 'carte-mentale-2',
      data,
    });
  }, [baseDataset, data]);

  const selectedCard = useMemo(
    () => cardsWithEdits.find((c) => c.id === selectedCardId) || null,
    [cardsWithEdits, selectedCardId]
  );

  if (!baseDataset) {
    return (
      <div className={`w-full h-full min-h-[360px] flex items-center justify-center p-6 ${isDark ? 'bg-[#0B0F1A] text-slate-300' : 'bg-stone-50 text-stone-700'}`}>
        <p className="text-sm font-medium">Aucune donnée structurée trouvée pour cette carte conceptuelle.</p>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={`w-full h-full min-h-[540px] flex flex-col overflow-hidden ${
        isDark ? 'bg-[#0B0F1A] text-slate-100' : 'bg-slate-50 text-slate-900'
      }`}
    >
      {/* Barre d'outils pro */}
      <div
        className={`shrink-0 px-3 sm:px-4 py-2.5 border-b flex flex-wrap items-center justify-between gap-2 ${
          isDark ? 'bg-[#111726] border-slate-800' : 'bg-white border-slate-200'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="px-2 py-0.5 rounded bg-orange-500/15 border border-orange-500/35 text-orange-400 text-[10px] font-mono font-bold uppercase tracking-wider shrink-0">
            Carte Conceptuelle
          </span>
          <h2 className="text-xs sm:text-sm font-extrabold truncate max-w-[200px] sm:max-w-xs">
            <MathText text={baseDataset.rootTitle} inline />
          </h2>
          <span className={`hidden sm:inline text-[11px] font-mono ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            ({cardsWithEdits.length} nœuds • {baseDataset.edges.length} liens)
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

          {/* Direction Dagre TB / LR */}
          {viewMode === 'graph' && (
            <button
              type="button"
              onClick={() => setDirection((d) => (d === 'TB' ? 'LR' : 'TB'))}
              title={direction === 'TB' ? 'Passer en flux horizontal' : 'Passer en arbre vertical'}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-xs font-semibold cursor-pointer ${
                isDark
                  ? 'bg-[#1A2236] border-slate-700 text-slate-200 hover:border-orange-400'
                  : 'bg-white border-slate-300 text-slate-700 hover:border-orange-500'
              }`}
            >
              {direction === 'TB' ? <ArrowDownUp className="w-3.5 h-3.5 text-orange-400" /> : <ArrowLeftRight className="w-3.5 h-3.5 text-sky-400" />}
              <span className="hidden md:inline">{direction === 'TB' ? 'Vertical' : 'Horizontal'}</span>
            </button>
          )}

          {/* Vue Graphe / Plan */}
          <button
            type="button"
            onClick={() => setViewMode((v) => (v === 'graph' ? 'outline' : 'graph'))}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-xs font-semibold cursor-pointer ${
              isDark
                ? 'bg-[#1A2236] border-slate-700 text-slate-200 hover:border-orange-400'
                : 'bg-white border-slate-300 text-slate-700 hover:border-orange-500'
            }`}
            title={viewMode === 'graph' ? 'Afficher en plan structuré' : 'Afficher le graphe interactif'}
          >
            {viewMode === 'graph' ? <ListTree className="w-3.5 h-3.5" /> : <LayoutGrid className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{viewMode === 'graph' ? 'Plan' : 'Graphe'}</span>
          </button>

          {/* Replier / Déplier branches */}
          {viewMode === 'graph' && (
            <button
              type="button"
              onClick={() => {
                if (collapsedIds.size > 0) {
                  setCollapsedIds(new Set());
                } else {
                  setCollapsedIds(new Set(cardsWithEdits.filter((c) => c.level === 1).map((c) => c.id)));
                }
              }}
              title={collapsedIds.size > 0 ? 'Tout déplier' : 'Replier les branches'}
              className={`p-1.5 rounded-md border cursor-pointer ${
                isDark ? 'bg-[#1A2236] border-slate-700 text-slate-200 hover:border-orange-400' : 'bg-white border-slate-300 text-slate-700'
              }`}
            >
              {collapsedIds.size > 0 ? <ChevronsUpDown className="w-3.5 h-3.5" /> : <ChevronsDownUp className="w-3.5 h-3.5" />}
            </button>
          )}

          {/* Recentrer */}
          {viewMode === 'graph' && (
            <button
              type="button"
              onClick={() => fitView({ padding: 0.14, duration: 300 })}
              title="Recentrer toute la carte"
              className={`p-1.5 rounded-md border cursor-pointer ${
                isDark ? 'bg-[#1A2236] border-slate-700 text-slate-200 hover:border-orange-400' : 'bg-white border-slate-300 text-slate-700'
              }`}
            >
              <Crosshair className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Palette */}
          <button
            type="button"
            onClick={() => setPaletteIdx((i) => (i + 1) % PRESET_PALETTES.length)}
            title={`Palette : ${palette.name}`}
            className={`p-1.5 rounded-md border cursor-pointer ${
              isDark ? 'bg-[#1A2236] border-slate-700 text-slate-200 hover:border-orange-400' : 'bg-white border-slate-300 text-slate-700'
            }`}
          >
            <Palette className="w-3.5 h-3.5" />
          </button>

          {/* Export PNG */}
          <button
            type="button"
            disabled={isExporting}
            onClick={handleExportPng}
            title="Exporter en image PNG HD"
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-xs font-semibold cursor-pointer disabled:opacity-50 ${
              isDark ? 'bg-[#1A2236] border-slate-700 text-slate-200 hover:border-orange-400' : 'bg-white border-slate-300 text-slate-700'
            }`}
          >
            {isExporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ImageIcon className="w-3.5 h-3.5" />}
            <span className="hidden lg:inline">PNG</span>
          </button>

          {/* Export HTML KaTeX */}
          <button
            type="button"
            onClick={handleExportHtml}
            title="Télécharger la fiche complète avec formules KaTeX"
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-xs font-semibold cursor-pointer ${
              isDark ? 'bg-[#1A2236] border-slate-700 text-slate-200 hover:border-orange-400' : 'bg-white border-slate-300 text-slate-700'
            }`}
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Fiche</span>
          </button>

          {/* Thème */}
          <button
            type="button"
            onClick={toggleTheme}
            title={isDark ? 'Mode papier clair' : 'Mode sombre Studio'}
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
              setCollapsedIds(new Set());
              setSearchQuery('');
              setSelectedCardId(null);
              fitView({ padding: 0.14, duration: 300 });
            }}
            title="Réinitialiser la vue"
            className={`p-1.5 rounded-md border cursor-pointer ${
              isDark ? 'bg-[#1A2236] border-slate-700 text-slate-300' : 'bg-white border-slate-300 text-slate-700'
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Zone principale : React Flow (@xyflow/react) OU Plan structuré */}
      <div className="flex-1 min-h-0 relative flex flex-col">
        {viewMode === 'graph' ? (
          <div ref={flowWrapperRef} className="w-full h-full min-h-[460px] flex-1">
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={NODE_TYPES}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onPaneClick={() => setSelectedCardId(null)}
              fitView
              fitViewOptions={{ padding: 0.14 }}
              minZoom={0.2}
              maxZoom={2.2}
              proOptions={{ hideAttribution: true }}
              className={isDark ? 'bg-[#0B0F1A]' : 'bg-slate-50'}
            >
              <Background
                variant={BackgroundVariant.Dots}
                gap={20}
                size={1.2}
                color={isDark ? '#1E293B' : '#CBD5E1'}
              />
              <Controls
                showInteractive={false}
                className={isDark ? '[&_button]:!bg-[#141A29] [&_button]:!border-slate-700 [&_button]:!text-slate-200 [&_button:hover]:!bg-slate-800' : ''}
              />
              <MiniMap
                pannable
                zoomable
                nodeColor={(n) => String((n.data as ConceptFlowNodeData)?.color || '#0891B2')}
                maskColor={isDark ? 'rgba(11,15,26,0.72)' : 'rgba(241,245,249,0.72)'}
                style={{
                  backgroundColor: isDark ? '#111726' : '#FFFFFF',
                  border: isDark ? '1px solid #334155' : '1px solid #CBD5E1',
                  borderRadius: 8,
                }}
              />
            </ReactFlow>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 max-w-4xl w-full mx-auto space-y-4">
            {cardsWithEdits
              .filter((c) => c.level === 1)
              .map((pillar) => {
                const subCards = cardsWithEdits.filter((s) => s.parentId === pillar.id);
                return (
                  <div
                    key={pillar.id}
                    className={`rounded-lg border overflow-hidden ${
                      isDark ? 'bg-[#141A29] border-slate-700/80' : 'bg-white border-slate-200'
                    }`}
                  >
                    <div className="px-4 py-2.5 border-b flex items-center gap-2 font-extrabold text-xs sm:text-sm uppercase tracking-wide" style={{ borderColor: isDark ? '#1E293B' : '#E2E8F0' }}>
                      <span className="w-2.5 h-2.5 rounded-xs shrink-0" style={{ backgroundColor: pillar.color }} />
                      <MathText text={pillar.pillTitle} inline />
                    </div>
                    <div className="p-4 space-y-3">
                      {pillar.description && (
                        <div className={`text-xs sm:text-sm ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
                          <MathText text={pillar.description} />
                        </div>
                      )}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {subCards.map((sc) => (
                          <div
                            key={sc.id}
                            className={`p-3 rounded-md border space-y-1.5 ${
                              isDark ? 'bg-[#0C101B] border-slate-800' : 'bg-slate-50 border-slate-200'
                            }`}
                          >
                            <div className="text-xs font-extrabold uppercase tracking-wider" style={{ color: pillar.color }}>
                              <MathText text={sc.pillTitle} inline />
                            </div>
                            {sc.description && (
                              <div className="text-xs leading-relaxed">
                                <MathText text={sc.description} />
                              </div>
                            )}
                            {sc.formula && (
                              <div className={`mt-1 p-2 rounded border text-xs overflow-x-auto ${isDark ? 'bg-[#141A29] border-slate-700' : 'bg-white border-slate-200'}`}>
                                <MathText text={sc.formula} />
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })}
          </div>
        )}

        {/* Panneau d'inspection / édition rapide du concept sélectionné */}
        {selectedCard && viewMode === 'graph' && (
          <div
            className={`shrink-0 border-t px-4 py-3 flex flex-col gap-2 ${
              isDark ? 'bg-[#111726] border-slate-800' : 'bg-white border-slate-200'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2.5 h-2.5 rounded-xs shrink-0" style={{ backgroundColor: selectedCard.color }} />
                {editingCardId === selectedCard.id ? (
                  <input
                    value={editTitleDraft}
                    onChange={(e) => setEditTitleDraft(e.target.value)}
                    className={`px-2 py-0.5 text-xs font-bold rounded border flex-1 ${
                      isDark ? 'bg-[#0B0F1A] border-slate-700 text-white' : 'bg-slate-50 border-slate-300 text-slate-900'
                    }`}
                  />
                ) : (
                  <h3 className="text-xs sm:text-sm font-extrabold uppercase tracking-wide truncate">
                    <MathText text={selectedCard.pillTitle} inline />
                  </h3>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {editingCardId === selectedCard.id ? (
                  <button
                    type="button"
                    onClick={() => {
                      setCustomEdits((prev) => ({
                        ...prev,
                        [selectedCard.id]: {
                          pillTitle: editTitleDraft.trim() || selectedCard.pillTitle,
                          description: editDescDraft,
                        },
                      }));
                      setEditingCardId(null);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Enregistrer</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingCardId(selectedCard.id);
                      setEditTitleDraft(selectedCard.pillTitle);
                      setEditDescDraft(selectedCard.description);
                    }}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-xs font-semibold cursor-pointer ${
                      isDark ? 'bg-slate-800 border-slate-700 text-slate-200' : 'bg-slate-100 border-slate-300 text-slate-700'
                    }`}
                  >
                    <Edit2 className="w-3 h-3" />
                    <span>Modifier</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCardId(null);
                    setEditingCardId(null);
                  }}
                  className={`p-1 rounded cursor-pointer ${isDark ? 'hover:bg-slate-800 text-slate-400' : 'hover:bg-slate-100 text-slate-500'}`}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {editingCardId === selectedCard.id ? (
              <textarea
                rows={3}
                value={editDescDraft}
                onChange={(e) => setEditDescDraft(e.target.value)}
                className={`w-full p-2 text-xs rounded border focus:outline-none focus:border-orange-500 ${
                  isDark ? 'bg-[#0B0F1A] border-slate-700 text-slate-100' : 'bg-slate-50 border-slate-300 text-slate-900'
                }`}
              />
            ) : (
              <div className="max-h-36 overflow-y-auto space-y-1.5 text-xs sm:text-sm leading-relaxed">
                {selectedCard.description && <MathText text={selectedCard.description} />}
                {selectedCard.formula && (
                  <div className={`p-2 rounded border overflow-x-auto ${isDark ? 'bg-[#0B0F1A] border-slate-700' : 'bg-slate-50 border-slate-200'}`}>
                    <MathText text={selectedCard.formula} />
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default function CarteMentaleConceptuelle({ data, title }: { data?: any; title?: string }) {
  return (
    <ReactFlowProvider>
      <ConceptMapFlowInner data={data} title={title} />
    </ReactFlowProvider>
  );
}
