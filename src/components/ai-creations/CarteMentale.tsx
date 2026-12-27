import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import {
  ZoomIn,
  ZoomOut,
  Maximize2,
  Minimize2,
  RotateCcw,
  Download,
  Image as ImageIcon,
  Plus,
  Trash2,
  Eye,
  EyeOff,
  Edit2,
  Check,
  X,
  Palette,
  Crosshair,
  Loader2,
  Sun,
  Moon,
  Search,
  ChevronUp,
  ChevronDown,
  ChevronRight,
  ListTree,
  Network
} from 'lucide-react';
import { exportSvgToPdf, exportSvgToPng } from '../../utils/exportStudyPdf';
import { MathText } from '../MathText';
import { safeJsonParse } from '../../services/api';

const THEME_STORAGE_KEY = 'studycloud-creation-theme';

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

/**
 * Calcule dynamiquement la largeur et la hauteur optimales d'un nœud
 * pour afficher nettement textes longs et formules KaTeX sans coupure.
 */
export function computeNodeDimensions(
  rawText: string,
  level: number = 2,
  isCentral: boolean = false
): { width: number; height: number } {
  const text = (rawText || '').trim();
  if (!text) {
    return {
      width: isCentral ? 260 : level === 1 ? 210 : 170,
      height: isCentral ? 72 : level === 1 ? 54 : 48
    };
  }

  if (isCentral) {
    const lines = text.split(/\r?\n|\\{2,}(?![a-zA-Z])|\n/);
    const lineCount = lines.length;
    const cleanChars = text
      .replace(/\\+[a-zA-Z]+/g, ' ')
      .replace(/[\{\}\$\_^]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    const maxLineLen = Math.max(...lines.map((l) => l.length), cleanChars.length);
    const width = Math.min(540, Math.max(240, Math.round(maxLineLen * 9.8 + 64)));
    const height = Math.max(76, lineCount > 1 ? lineCount * 28 + 42 : 72);
    return { width, height };
  }

  const totalFracMatches = text.match(/\\+(?:d?frac)/g) || [];
  const totalFracCount = totalFracMatches.length;
  const nestedFracMatches = text.match(/\\+(?:d?frac)\s*\{[^{}]*\\+(?:d?frac)/g) || [];
  const nestedFracCount = nestedFracMatches.length;
  const sqrtMatches = text.match(/\\+sqrt/g) || [];
  const sqrtCount = sqrtMatches.length;
  const bigMathMatches =
    text.match(/\\+(?:sum|int|prod|oint|bigcap|bigcup|matrix|pmatrix|bmatrix|cases)/g) || [];
  const bigMathCount = bigMathMatches.length;

  const cleanChars = text
    .replace(/\\+[a-zA-Z]+/g, ' ')
    .replace(/[\{\}\$\_^]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  const lines = text.split(/\r?\n|\\{2,}(?![a-zA-Z])|\n/);
  const explicitLineCount = lines.length;

  let width = 170;
  if (nestedFracCount >= 2 || (nestedFracCount >= 1 && cleanChars.length > 110) || cleanChars.length > 190) {
    width = Math.min(620, Math.max(480, Math.round(cleanChars.length * 6.2 + 250)));
  } else if (nestedFracCount >= 1 || totalFracCount >= 2 || cleanChars.length > 85) {
    width = Math.min(540, Math.max(360, Math.round(cleanChars.length * 7.2 + 150)));
  } else if (totalFracCount >= 1 || sqrtCount >= 1 || cleanChars.length > 40) {
    width = Math.min(460, Math.max(280, Math.round(cleanChars.length * 8.0 + 80)));
  } else {
    width =
      level === 1
        ? Math.min(360, Math.max(180, Math.round(cleanChars.length * 8.8 + 48)))
        : Math.min(320, Math.max(150, Math.round(cleanChars.length * 8.4 + 38)));
  }

  const innerWidth = width - 32;
  const charsPerLine = Math.max(24, Math.floor(innerWidth / 7.2));
  const estimatedWrappedLines = Math.ceil(cleanChars.length / charsPerLine);
  const lineCount = Math.max(explicitLineCount, estimatedWrappedLines);

  const baseTextH = lineCount * 22;
  const extraNestedH = nestedFracCount * 48;
  const simpleFracCount = Math.max(0, totalFracCount - nestedFracCount * 2);
  const extraSimpleFracH = simpleFracCount * 22;
  const extraSqrtH = sqrtCount * 28;
  const extraBigMathH = bigMathCount * 32;
  const paddingH = 36;
  const minH = level === 1 ? 54 : 48;

  let calculatedH = Math.max(
    minH,
    baseTextH + extraNestedH + extraSimpleFracH + extraSqrtH + extraBigMathH + paddingH
  );

  if (nestedFracCount >= 2) {
    calculatedH = Math.max(calculatedH, 215);
  } else if (nestedFracCount >= 1) {
    calculatedH = Math.max(calculatedH, 140);
  } else if (totalFracCount >= 1 || sqrtCount >= 1) {
    calculatedH = Math.max(calculatedH, 92);
  }

  return { width, height: Math.round(calculatedH) };
}

const PRESET_COLORS = [
  '#008EB0',
  '#0070DF',
  '#00AEC7',
  '#1E8238',
  '#1B6327',
  '#7B1FA2',
  '#F57C00',
  '#D11928',
  '#0E5EBA',
  '#334155'
];

function calculateMindMapBounds(nodeList: MindNode[]) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  nodeList.forEach((n) => {
    const halfW = (n.width || 160) / 2 + 35;
    const halfH = (n.height || 50) / 2 + 35;
    minX = Math.min(minX, n.x - halfW);
    maxX = Math.max(maxX, n.x + halfW);
    minY = Math.min(minY, n.y - halfH);
    maxY = Math.max(maxY, n.y + halfH);
  });

  return {
    minX: Number.isFinite(minX) ? minX : 300,
    maxX: Number.isFinite(maxX) ? maxX : 2140,
    minY: Number.isFinite(minY) ? minY : 150,
    maxY: Number.isFinite(maxY) ? maxY : 1130,
    width: Number.isFinite(maxX - minX) ? Math.max(maxX - minX, 800) : 1840,
    height: Number.isFinite(maxY - minY) ? Math.max(maxY - minY, 500) : 980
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

    let text = trimmed
      .replace(/^root\s*/i, '')
      .replace(/^[\(\[\{]{1,2}/, '')
      .replace(/[\)\]\}]{1,2}$/, '')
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

  if (branches.length > 0) {
    return {
      root_title: rootTitle,
      branches
    };
  }
  return null;
}

export function extractSubNodeText(sub: any, sIdx: number): string {
  if (typeof sub === 'string') return sub.trim();
  if (typeof sub === 'number') return String(sub);
  if (!sub || typeof sub !== 'object') return `Sous-notion ${sIdx + 1}`;

  const main = (
    sub.title ||
    sub.label ||
    sub.text ||
    sub.concept ||
    sub.notion ||
    sub.name ||
    sub.keyword ||
    sub.content ||
    sub.description ||
    sub.value ||
    sub.definition ||
    ''
  ).trim();

  const rawFormula = (sub.formula || sub.formule || sub.math || sub.equation || '').trim();
  let formattedFormula = '';
  if (rawFormula) {
    formattedFormula = rawFormula.startsWith('$') ? rawFormula : `$${rawFormula}$`;
  }

  if (main && formattedFormula) {
    if (main.includes('$') || main.includes(rawFormula)) {
      return main;
    }
    return `${main} : ${formattedFormula}`;
  }

  if (formattedFormula) return formattedFormula;
  if (main) return main;

  const anyStr = Object.entries(sub).find(
    ([k, v]) =>
      typeof v === 'string' &&
      (v as string).trim() &&
      !k.toLowerCase().includes('id') &&
      !k.toLowerCase().includes('color')
  )?.[1] as string;

  return anyStr ? anyStr.trim() : `Sous-notion ${sIdx + 1}`;
}

export function extractSubList(item: any): any[] {
  if (!item || typeof item !== 'object') return [];
  if (Array.isArray(item.nodes) && item.nodes.length > 0) return item.nodes;
  if (Array.isArray(item.children) && item.children.length > 0) return item.children;
  if (Array.isArray(item.subBranches) && item.subBranches.length > 0) return item.subBranches;
  if (Array.isArray(item.sub_branches) && item.sub_branches.length > 0) return item.sub_branches;
  if (Array.isArray(item.subbranches) && item.subbranches.length > 0) return item.subbranches;
  if (Array.isArray(item.subConcepts) && item.subConcepts.length > 0) return item.subConcepts;
  if (Array.isArray(item.sub_concepts) && item.sub_concepts.length > 0) return item.sub_concepts;
  if (Array.isArray(item.subconcepts) && item.subconcepts.length > 0) return item.subconcepts;
  if (Array.isArray(item.items) && item.items.length > 0) return item.items;
  if (Array.isArray(item.notions) && item.notions.length > 0) return item.notions;
  if (Array.isArray(item.points) && item.points.length > 0) return item.points;
  if (Array.isArray(item.elements) && item.elements.length > 0) return item.elements;
  if (Array.isArray(item.formulas) && item.formulas.length > 0) return item.formulas;
  if (Array.isArray(item.details) && item.details.length > 0) return item.details;
  return [];
}

export interface TreeItem {
  id: string;
  text: string;
  children: TreeItem[];
}

export function extractTreeItem(raw: any, defaultId: string): TreeItem {
  const text = extractSubNodeText(raw, 0);
  const subRaw = extractSubList(raw);
  const children = subRaw.map((s, idx) => extractTreeItem(s, `${defaultId}_${idx}`));
  return {
    id: raw?.id ? String(raw.id) : defaultId,
    text,
    children
  };
}

function measureSubtree(item: TreeItem, level: number = 2): number {
  const nodeDim = computeNodeDimensions(item.text, level, false);
  const selfH = nodeDim.height + 26;
  if (!item.children || item.children.length === 0) {
    return selfH;
  }
  let sumH = 0;
  for (const child of item.children) {
    sumH += measureSubtree(child, level + 1);
  }
  return Math.max(sumH, selfH);
}

function layoutChildren(
  parentX: number,
  parentY: number,
  parentW: number,
  parentH: number,
  parentId: string,
  children: TreeItem[],
  side: 'left' | 'right',
  level: number,
  branchColor: string,
  resultNodes: MindNode[]
) {
  if (!children || children.length === 0) return;

  const totalChildrenH = children.reduce((acc, c) => acc + measureSubtree(c, level), 0);
  let childCurrentY = parentY - totalChildrenH / 2;

  children.forEach((child, cIdx) => {
    const childH_span = measureSubtree(child, level);
    const childY = Math.round(childCurrentY + childH_span / 2);
    childCurrentY += childH_span;

    const childDim = computeNodeDimensions(child.text, level, false);
    const childW = childDim.width;
    const childBoxH = childDim.height;

    const gapX = 85;
    const childX = Math.round(
      side === 'right'
        ? parentX + parentW / 2 + gapX + childW / 2
        : parentX - parentW / 2 - gapX - childW / 2
    );

    const childId = child.id || `${parentId}_sub_${cIdx}`;
    resultNodes.push({
      id: childId,
      parentId,
      text: child.text,
      x: childX,
      y: childY,
      color: branchColor,
      side,
      width: childW,
      height: childBoxH,
      level
    });

    if (child.children && child.children.length > 0) {
      layoutChildren(
        childX,
        childY,
        childW,
        childBoxH,
        childId,
        child.children,
        side,
        level + 1,
        branchColor,
        resultNodes
      );
    }
  });
}

export function buildMindNodes(data: any, fallbackTitle?: string): MindNode[] {
  if (!data) return [];
  if (Array.isArray(data.nodes) && data.nodes.length > 0) {
    return data.nodes.map((node: MindNode) => {
      const dims = computeNodeDimensions(node.text, node.level || 2, !!node.isCentral);
      return {
        ...node,
        width: Math.max(node.width || 0, dims.width),
        height: Math.max(node.height || 0, dims.height)
      };
    });
  }

  let actualData = data;
  if (typeof actualData === 'string') {
    const trimmed = actualData.trim();
    if (
      trimmed.startsWith('{') ||
      trimmed.includes('```json') ||
      (trimmed.includes('{') && trimmed.includes('}'))
    ) {
      const jsonMatch =
        trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i) || trimmed.match(/(\{[\s\S]*\})/);
      const parsed = safeJsonParse(jsonMatch ? jsonMatch[1] || jsonMatch[0] : trimmed);
      if (parsed) actualData = parsed;
    }
    if (typeof actualData === 'string' && trimmed.includes('mindmap')) {
      const parsedMermaid = parseMermaidMindmap(trimmed);
      if (parsedMermaid) actualData = parsedMermaid;
    }
  }

  if (actualData && typeof actualData === 'object') {
    const possibleMermaid = actualData.mermaid || actualData.mermaidCode || actualData.code;
    if (typeof possibleMermaid === 'string' && possibleMermaid.includes('mindmap')) {
      const parsed = parseMermaidMindmap(possibleMermaid);
      if (parsed) actualData = parsed;
    }
  }

  const unnested =
    actualData?.mind_map ||
    actualData?.mindmap ||
    actualData?.mindMap ||
    actualData?.creation_data ||
    actualData;
  if (!unnested) return [];

  let rootText =
    unnested.label ||
    unnested.root_title ||
    unnested.rootTitle ||
    unnested.title ||
    unnested.root?.text ||
    unnested.root?.label ||
    unnested.root?.title ||
    fallbackTitle ||
    'Carte Mentale';
  let rawChildren: any[] = [];

  if (Array.isArray(unnested.children) && unnested.children.length > 0) {
    rawChildren = unnested.children;
  } else if (Array.isArray(unnested.branches) && unnested.branches.length > 0) {
    rawChildren = unnested.branches;
  } else if (Array.isArray(unnested.root?.children) && unnested.root.children.length > 0) {
    rawChildren = unnested.root.children;
  } else if (Array.isArray(unnested.concepts) && unnested.concepts.length > 0) {
    rawChildren = unnested.concepts;
  } else if (Array.isArray(unnested.themes) && unnested.themes.length > 0) {
    rawChildren = unnested.themes;
  } else if (Array.isArray(unnested.cards) && unnested.cards.length > 0) {
    rawChildren = unnested.cards;
  } else if (Array.isArray(unnested)) {
    rawChildren = unnested;
  }

  if (rawChildren.length === 0) return [];

  const treeBranches: TreeItem[] = rawChildren.map((item, idx) => extractTreeItem(item, `b_${idx}`));

  const result: MindNode[] = [];
  const rootId = unnested.id || 'root';
  const rootDim = computeNodeDimensions(rootText, 0, true);
  const rootWidth = rootDim.width;
  const rootHeight = rootDim.height;

  result.push({
    id: rootId,
    parentId: null,
    text: rootText,
    x: 1220,
    y: 640,
    color: '#334155',
    side: 'center',
    isCentral: true,
    width: rootWidth,
    height: rootHeight,
    level: 0
  });

  const branchColors = [
    '#0E5EBA',
    '#D11928',
    '#F57C00',
    '#1E8238',
    '#00AEC7',
    '#7B1FA2',
    '#008EB0',
    '#C2185B'
  ];

  const leftBranches: { item: TreeItem; origIdx: number }[] = [];
  const rightBranches: { item: TreeItem; origIdx: number }[] = [];

  treeBranches.forEach((item, idx) => {
    if (treeBranches.length === 1) {
      rightBranches.push({ item, origIdx: idx });
    } else if (idx % 2 === 0) {
      leftBranches.push({ item, origIdx: idx });
    } else {
      rightBranches.push({ item, origIdx: idx });
    }
  });

  if (leftBranches.length > 0) {
    const totalLeftH =
      leftBranches.reduce((acc, b) => acc + measureSubtree(b.item, 1), 0) +
      (leftBranches.length - 1) * 32;
    let currentLeftY = 640 - totalLeftH / 2;

    leftBranches.forEach(({ item, origIdx }) => {
      const bH_span = measureSubtree(item, 1);
      const branchY = Math.round(currentLeftY + bH_span / 2);
      currentLeftY += bH_span + 32;

      const branchColor = branchColors[origIdx % branchColors.length];
      const branchDim = computeNodeDimensions(item.text, 1, false);
      const branchWidth = branchDim.width;
      const branchHeight = branchDim.height;
      const branchX = Math.round(1220 - rootWidth / 2 - 95 - branchWidth / 2);
      const branchId = item.id || `b_l_${origIdx}`;

      result.push({
        id: branchId,
        parentId: rootId,
        text: item.text,
        x: branchX,
        y: branchY,
        color: branchColor,
        side: 'left',
        width: branchWidth,
        height: branchHeight,
        level: 1
      });

      if (item.children && item.children.length > 0) {
        layoutChildren(
          branchX,
          branchY,
          branchWidth,
          branchHeight,
          branchId,
          item.children,
          'left',
          2,
          branchColor,
          result
        );
      }
    });
  }

  if (rightBranches.length > 0) {
    const totalRightH =
      rightBranches.reduce((acc, b) => acc + measureSubtree(b.item, 1), 0) +
      (rightBranches.length - 1) * 32;
    let currentRightY = 640 - totalRightH / 2;

    rightBranches.forEach(({ item, origIdx }) => {
      const bH_span = measureSubtree(item, 1);
      const branchY = Math.round(currentRightY + bH_span / 2);
      currentRightY += bH_span + 32;

      const branchColor = branchColors[origIdx % branchColors.length];
      const branchDim = computeNodeDimensions(item.text, 1, false);
      const branchWidth = branchDim.width;
      const branchHeight = branchDim.height;
      const branchX = Math.round(1220 + rootWidth / 2 + 95 + branchWidth / 2);
      const branchId = item.id || `b_r_${origIdx}`;

      result.push({
        id: branchId,
        parentId: rootId,
        text: item.text,
        x: branchX,
        y: branchY,
        color: branchColor,
        side: 'right',
        width: branchWidth,
        height: branchHeight,
        level: 1
      });

      if (item.children && item.children.length > 0) {
        layoutChildren(
          branchX,
          branchY,
          branchWidth,
          branchHeight,
          branchId,
          item.children,
          'right',
          2,
          branchColor,
          result
        );
      }
    });
  }

  return result;
}

function computeInitialCollapsed(nodeList: MindNode[]): Record<string, boolean> {
  // Les cartes standard (<= 52 nœuds) s'ouvrent entièrement dépliées pour une lecture directe complète.
  // Seules les très grandes arborescences (> 52 nœuds) replient les feuilles de niveau 2+ par défaut.
  if (!Array.isArray(nodeList) || nodeList.length <= 52) return {};
  const parentHasChildren = new Set<string>();
  nodeList.forEach((n) => {
    if (n.parentId) parentHasChildren.add(n.parentId);
  });
  const collapsed: Record<string, boolean> = {};
  nodeList.forEach((n) => {
    if (!n.isCentral && (n.level ?? 0) >= 2 && parentHasChildren.has(n.id)) {
      collapsed[n.id] = true;
    }
  });
  return collapsed;
}

const ROMAN_NUMERALS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
function toRomanIndex(idx: number): string {
  return ROMAN_NUMERALS[idx] || String(idx + 1);
}

export default function CarteMentale({ data, title }: { data?: any; title?: string }) {
  const dynamicNodes = useMemo(() => buildMindNodes(data, title), [data, title]);

  const [nodes, setNodes] = useState<MindNode[]>(dynamicNodes);
  const [zoom, setZoom] = useState(0.75);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [collapsedNodes, setCollapsedNodes] = useState<Record<string, boolean>>(() =>
    computeInitialCollapsed(dynamicNodes)
  );
  const [editingNodeId, setEditingNodeId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isDarkCanvas, setIsDarkCanvas] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      return window.localStorage.getItem(THEME_STORAGE_KEY) !== 'light';
    }
    return true;
  });
  const [viewMode, setViewMode] = useState<'canvas' | 'outline'>('canvas');
  const [outlineCollapsed, setOutlineCollapsed] = useState<Record<string, boolean>>({});
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isExportingPng, setIsExportingPng] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const pendingFocusNodeIdRef = useRef<string | null>(null);
  const hasUserInteractedRef = useRef(false);
  const isDraggingCanvasRef = useRef(false);
  const isDraggingNodeRef = useRef(false);
  const draggedNodeIdRef = useRef<string | null>(null);
  const dragStartPosRef = useRef({ x: 0, y: 0 });
  const initialPanRef = useRef({ x: 0, y: 0 });
  const initialNodesStateRef = useRef<MindNode[]>([]);
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const initialPinchDistRef = useRef<number | null>(null);
  const initialPinchZoomRef = useRef<number>(1);

  const toggleCanvasTheme = useCallback(() => {
    setIsDarkCanvas((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, next ? 'dark' : 'light');
      } catch {}
      return next;
    });
  }, []);

  useEffect(() => {
    setNodes(dynamicNodes);
    setCollapsedNodes(computeInitialCollapsed(dynamicNodes));
    setOutlineCollapsed({});
    setSelectedNodeId(null);
    setSearchQuery('');
    setShowSearch(false);
  }, [dynamicNodes]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const nodeMap = useMemo(() => {
    const map = new Map<string, MindNode>();
    nodes.forEach((n) => map.set(n.id, n));
    return map;
  }, [nodes]);

  const childrenMap = useMemo(() => {
    const map = new Map<string, MindNode[]>();
    nodes.forEach((n) => {
      if (n.parentId) {
        const arr = map.get(n.parentId) || [];
        arr.push(n);
        map.set(n.parentId, arr);
      }
    });
    return map;
  }, [nodes]);

  const isNodeVisible = useCallback(
    (node: MindNode): boolean => {
      if (node.isCentral) return true;
      let curr = node;
      while (curr.parentId) {
        if (collapsedNodes[curr.parentId]) return false;
        const parent = nodeMap.get(curr.parentId);
        if (!parent) break;
        curr = parent;
      }
      return true;
    },
    [collapsedNodes, nodeMap]
  );

  const getDescendantIds = useCallback(
    (nodeId: string): string[] => {
      const result: string[] = [];
      const queue = [nodeId];
      while (queue.length > 0) {
        const currentId = queue.shift()!;
        const children = childrenMap.get(currentId) || [];
        for (const child of children) {
          result.push(child.id);
          queue.push(child.id);
        }
      }
      return result;
    },
    [childrenMap]
  );

  const matchedNodeIds = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return nodes.filter((n) => n.text.toLowerCase().includes(q)).map((n) => n.id);
  }, [nodes, searchQuery]);

  const matchedSet = useMemo(() => new Set(matchedNodeIds), [matchedNodeIds]);

  const focusNode = useCallback(
    (nodeId: string) => {
      const target = nodeMap.get(nodeId);
      if (!target) return;

      // Déplier automatiquement tous les ancêtres du nœud trouvé
      const ancestorsToOpen: Record<string, boolean> = {};
      let curr: MindNode | undefined = target;
      while (curr?.parentId) {
        ancestorsToOpen[curr.parentId] = false;
        curr = nodeMap.get(curr.parentId);
      }
      if (Object.keys(ancestorsToOpen).length > 0) {
        setCollapsedNodes((prev) => ({ ...prev, ...ancestorsToOpen }));
      }

      setSelectedNodeId(nodeId);
      if (!containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const targetZoom = Math.max(zoom, rect.width < 640 ? 0.65 : 0.85);
      hasUserInteractedRef.current = true;
      setZoom(targetZoom);
      setPan({
        x: rect.width / 2 - target.x * targetZoom,
        y: rect.height / 2 - target.y * targetZoom + 16
      });
    },
    [nodeMap, zoom]
  );

  useEffect(() => {
    if (matchedNodeIds.length > 0) {
      setActiveMatchIdx(0);
      if (viewMode === 'canvas') {
        focusNode(matchedNodeIds[0]);
      } else {
        // En mode Plan, déplier automatiquement les branches contenant un résultat et défiler vers le 1er résultat
        const toOpen: Record<string, boolean> = {};
        matchedNodeIds.forEach((mid) => {
          let curr = nodeMap.get(mid);
          while (curr?.parentId) {
            toOpen[curr.parentId] = false;
            curr = nodeMap.get(curr.parentId);
          }
        });
        if (Object.keys(toOpen).length > 0) {
          setOutlineCollapsed((prev) => ({ ...prev, ...toOpen }));
        }
        setTimeout(() => {
          const el = document.getElementById(`outline-node-${matchedNodeIds[0]}`);
          if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 60);
      }
    }
  }, [searchQuery]);

  const cycleMatch = useCallback(
    (dir: 1 | -1) => {
      if (matchedNodeIds.length === 0) return;
      const next = (activeMatchIdx + dir + matchedNodeIds.length) % matchedNodeIds.length;
      setActiveMatchIdx(next);
      if (viewMode === 'canvas') {
        focusNode(matchedNodeIds[next]);
      } else {
        const targetId = matchedNodeIds[next];
        const el = document.getElementById(`outline-node-${targetId}`);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    },
    [matchedNodeIds, activeMatchIdx, focusNode, viewMode]
  );

  const fitToScreen = useCallback(
    (
      force = false,
      targetNodes: MindNode[] = nodes,
      collapsedOverride?: Record<string, boolean>,
      allowWideFit = false
    ) => {
      if (!containerRef.current || targetNodes.length === 0) return;
      if (!force && hasUserInteractedRef.current) return;
      if (force) {
        hasUserInteractedRef.current = false;
      }
      const rect = containerRef.current.getBoundingClientRect();
      const containerW = rect.width || window.innerWidth;
      const containerH = rect.height || window.innerHeight - 64;
      if (containerW <= 10 || containerH <= 10) return;

      const activeCollapsed = collapsedOverride ?? collapsedNodes;
      const localMap = new Map<string, MindNode>();
      targetNodes.forEach((n) => localMap.set(n.id, n));

      const visibleNodes = targetNodes.filter((node) => {
        if (node.isCentral) return true;
        let curr = node;
        while (curr.parentId) {
          if (activeCollapsed[curr.parentId]) return false;
          const p = localMap.get(curr.parentId);
          if (!p) break;
          curr = p;
        }
        return true;
      });

      const nodesToMeasure = visibleNodes.length > 0 ? visibleNodes : targetNodes;
      const bounds = calculateMindMapBounds(nodesToMeasure);
      const padX = containerW < 640 ? 20 : 44;
      const padY = containerW < 640 ? 58 : 72;

      const availableW = Math.max(containerW - padX * 2, 220);
      const availableH = Math.max(containerH - padY * 2, 220);

      const scaleX = availableW / bounds.width;
      const scaleY = availableH / bounds.height;
      const idealZoom = Math.min(scaleX, scaleY);

      const minReadableZoom = allowWideFit
        ? containerW < 640
          ? 0.36
          : 0.44
        : containerW < 640
        ? 0.46
        : 0.58;
      const newZoom = Math.min(Math.max(idealZoom, minReadableZoom), 1.15);

      const rootNode = nodesToMeasure.find((n) => n.isCentral);
      const centerX =
        idealZoom < minReadableZoom && rootNode ? rootNode.x : (bounds.minX + bounds.maxX) / 2;
      const centerY =
        idealZoom < minReadableZoom && rootNode ? rootNode.y : (bounds.minY + bounds.maxY) / 2;

      setZoom(newZoom);
      setPan({
        x: containerW / 2 - centerX * newZoom,
        y: containerH / 2 - centerY * newZoom + 14
      });
    },
    [nodes, collapsedNodes]
  );

  useEffect(() => {
    if (viewMode !== 'canvas' || dynamicNodes.length === 0) return;

    // Si l'utilisateur vient de cliquer « Localiser sur le schéma » depuis le Plan,
    // centrer sur ce nœud précis sans que fitToScreen vienne écraser le zoom 280 ms plus tard !
    if (pendingFocusNodeIdRef.current) {
      const targetId = pendingFocusNodeIdRef.current;
      pendingFocusNodeIdRef.current = null;
      const tFocus = setTimeout(() => focusNode(targetId), 50);
      return () => clearTimeout(tFocus);
    }

    fitToScreen(true, nodes.length > 0 ? nodes : dynamicNodes, collapsedNodes, false);

    const t1 = setTimeout(() => {
      if (!hasUserInteractedRef.current) {
        fitToScreen(true, nodes.length > 0 ? nodes : dynamicNodes, collapsedNodes, false);
      }
    }, 90);
    const t2 = setTimeout(() => {
      if (!hasUserInteractedRef.current) {
        fitToScreen(true, nodes.length > 0 ? nodes : dynamicNodes, collapsedNodes, false);
      }
    }, 280);

    const handleWindowResize = () => {
      if (!hasUserInteractedRef.current) {
        fitToScreen(true);
      }
    };

    window.addEventListener('resize', handleWindowResize);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      window.removeEventListener('resize', handleWindowResize);
    };
  }, [dynamicNodes, viewMode]);

  const handleZoom = (delta: number) => {
    hasUserInteractedRef.current = true;
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const centerX = rect.width / 2;
    const centerY = rect.height / 2;

    const nextZoom = Math.min(Math.max(zoom + delta, 0.2), 3.5);
    const newPanX = centerX - (centerX - pan.x) * (nextZoom / zoom);
    const newPanY = centerY - (centerY - pan.y) * (nextZoom / zoom);

    setZoom(nextZoom);
    setPan({ x: newPanX, y: newPanY });
  };

  const handleResetPositions = () => {
    hasUserInteractedRef.current = false;
    const initCollapsed = computeInitialCollapsed(dynamicNodes);
    setNodes(dynamicNodes);
    setCollapsedNodes(initCollapsed);
    setTimeout(() => fitToScreen(true, dynamicNodes, initCollapsed, false), 25);
  };

  const handleToggleCollapse = (nodeId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setCollapsedNodes((prev) => ({
      ...prev,
      [nodeId]: !prev[nodeId]
    }));
  };

  const handleCollapseAll = () => {
    const next: Record<string, boolean> = {};
    nodes.forEach((n) => {
      const hasChildren = (childrenMap.get(n.id) || []).length > 0;
      if (hasChildren && !n.isCentral) {
        next[n.id] = true;
      }
    });
    setCollapsedNodes(next);
    setTimeout(() => fitToScreen(true, nodes, next, false), 30);
  };

  const handleExpandAll = () => {
    setCollapsedNodes({});
    setTimeout(() => fitToScreen(true, nodes, {}, true), 30);
  };

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    hasUserInteractedRef.current = true;
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;

    const zoomFactor = e.deltaY < 0 ? 1.15 : 0.88;
    const nextZoom = Math.min(Math.max(zoom * zoomFactor, 0.15), 3.5);

    const newPanX = mouseX - (mouseX - pan.x) * (nextZoom / zoom);
    const newPanY = mouseY - (mouseY - pan.y) * (nextZoom / zoom);

    setZoom(nextZoom);
    setPan({ x: newPanX, y: newPanY });
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (editingNodeId || viewMode !== 'canvas') return;
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointersRef.current.size === 2) {
      hasUserInteractedRef.current = true;
      isDraggingCanvasRef.current = false;
      isDraggingNodeRef.current = false;
      const pts = Array.from(activePointersRef.current.values());
      initialPinchDistRef.current = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      initialPinchZoomRef.current = zoom;
      return;
    }

    if (!isDraggingNodeRef.current) {
      hasUserInteractedRef.current = true;
      isDraggingCanvasRef.current = true;
      dragStartPosRef.current = { x: e.clientX, y: e.clientY };
      initialPanRef.current = { ...pan };
    }
  };

  const handleNodePointerDown = (nodeId: string, e: React.PointerEvent) => {
    e.stopPropagation();
    isDraggingCanvasRef.current = false;
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointersRef.current.size === 1) {
      isDraggingNodeRef.current = true;
      draggedNodeIdRef.current = nodeId;
      dragStartPosRef.current = { x: e.clientX, y: e.clientY };
      initialNodesStateRef.current = [...nodes];
      setSelectedNodeId(nodeId);
    }
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointersRef.current.size === 2 && initialPinchDistRef.current) {
      const pts = Array.from(activePointersRef.current.values());
      const currentDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const ratio = currentDist / initialPinchDistRef.current;
      const nextZoom = Math.min(Math.max(initialPinchZoomRef.current * ratio, 0.15), 2.8);

      if (containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        const midX = (pts[0].x + pts[1].x) / 2 - rect.left;
        const midY = (pts[0].y + pts[1].y) / 2 - rect.top;
        setZoom(nextZoom);
        setPan({
          x: midX - (midX - pan.x) * (nextZoom / zoom),
          y: midY - (midY - pan.y) * (nextZoom / zoom)
        });
      }
      return;
    }

    if (isDraggingCanvasRef.current) {
      const dx = e.clientX - dragStartPosRef.current.x;
      const dy = e.clientY - dragStartPosRef.current.y;
      setPan({
        x: initialPanRef.current.x + dx,
        y: initialPanRef.current.y + dy
      });
      return;
    }

    if (isDraggingNodeRef.current && draggedNodeIdRef.current) {
      const dx = (e.clientX - dragStartPosRef.current.x) / zoom;
      const dy = (e.clientY - dragStartPosRef.current.y) / zoom;

      const targetId = draggedNodeIdRef.current;
      if (!nodeMap.has(targetId)) return;

      const descendantIds = new Set(getDescendantIds(targetId));
      descendantIds.add(targetId);

      const initialMap = new Map<string, MindNode>();
      initialNodesStateRef.current.forEach((n) => initialMap.set(n.id, n));

      setNodes((prevNodes) =>
        prevNodes.map((n) => {
          if (descendantIds.has(n.id)) {
            const initial = initialMap.get(n.id);
            if (!initial) return n;
            return {
              ...n,
              x: Math.round(initial.x + dx),
              y: Math.round(initial.y + dy)
            };
          }
          return n;
        })
      );
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    activePointersRef.current.delete(e.pointerId);
    if (activePointersRef.current.size < 2) {
      initialPinchDistRef.current = null;
    }
    if (activePointersRef.current.size === 0) {
      isDraggingCanvasRef.current = false;
      isDraggingNodeRef.current = false;
      draggedNodeIdRef.current = null;
    }
  };

  const startEditing = (node: MindNode) => {
    setEditingNodeId(node.id);
    setEditText(node.text);
  };

  const saveEditing = () => {
    if (editingNodeId && editText.trim()) {
      setNodes((prev) =>
        prev.map((n) => {
          if (n.id === editingNodeId) {
            const trimmed = editText.trim();
            const dims = computeNodeDimensions(trimmed, n.level || 2, !!n.isCentral);
            return {
              ...n,
              text: trimmed,
              width: dims.width,
              height: dims.height
            };
          }
          return n;
        })
      );
    }
    setEditingNodeId(null);
  };

  const handleColorChange = (color: string) => {
    if (!selectedNodeId) return;
    const descendantIds = new Set(getDescendantIds(selectedNodeId));
    descendantIds.add(selectedNodeId);

    setNodes((prev) =>
      prev.map((n) => (descendantIds.has(n.id) ? { ...n, color } : n))
    );
  };

  const handleAddChild = () => {
    if (!selectedNodeId) return;
    const parent = nodeMap.get(selectedNodeId);
    if (!parent) return;

    const newId = `custom-${Date.now()}`;
    const side = parent.side === 'center' ? 'right' : parent.side;
    const parentW = parent.width || 180;
    const childLevel = (parent.level || 0) + 1;
    const dims = computeNodeDimensions('Nouvelle idée', childLevel, false);
    const offsetX =
      side === 'left'
        ? -(parentW / 2 + 85 + dims.width / 2)
        : parentW / 2 + 85 + dims.width / 2;
    const newChild: MindNode = {
      id: newId,
      parentId: parent.id,
      text: 'Nouvelle idée',
      x: parent.x + offsetX,
      y: parent.y + 40,
      color: parent.color,
      side,
      width: dims.width,
      height: dims.height,
      level: childLevel
    };

    setNodes((prev) => [...prev, newChild]);
    setCollapsedNodes((prev) => ({ ...prev, [parent.id]: false }));
    setSelectedNodeId(newId);
    startEditing(newChild);
  };

  const handleDeleteNode = () => {
    if (!selectedNodeId) return;
    const target = nodeMap.get(selectedNodeId);
    if (!target || target.isCentral) return;

    const toDelete = new Set(getDescendantIds(selectedNodeId));
    toDelete.add(selectedNodeId);

    setNodes((prev) => prev.filter((n) => !toDelete.has(n.id)));
    setSelectedNodeId(null);
  };

  const getVisibleBounds = useCallback(() => {
    const visible = nodes.filter(isNodeVisible);
    return calculateMindMapBounds(visible.length > 0 ? visible : nodes);
  }, [nodes, isNodeVisible]);

  const handleExportPDF = async () => {
    if (isExportingPdf) return;
    try {
      setIsExportingPdf(true);
      if (viewMode !== 'canvas') setViewMode('canvas');
      await new Promise((r) => setTimeout(r, 80));
      const rootTitle = nodes.find((n) => n.isCentral)?.text || title || 'Carte_Mentale';
      await exportSvgToPdf('mindmap-svg-canvas', rootTitle, {
        bounds: getVisibleBounds(),
        isDarkCanvas,
        preserveDarkBackground: isDarkCanvas
      });
    } catch (err) {
      console.error('Erreur export PDF carte mentale:', err);
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleExportPNG = async () => {
    if (isExportingPng) return;
    try {
      setIsExportingPng(true);
      if (viewMode !== 'canvas') setViewMode('canvas');
      await new Promise((r) => setTimeout(r, 80));
      const rootTitle = nodes.find((n) => n.isCentral)?.text || title || 'Carte_Mentale';
      await exportSvgToPng('mindmap-svg-canvas', rootTitle, {
        bounds: getVisibleBounds(),
        isDarkCanvas,
        preserveDarkBackground: isDarkCanvas
      });
    } catch (err) {
      console.error('Erreur export PNG carte mentale:', err);
    } finally {
      setIsExportingPng(false);
    }
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      containerRef.current?.requestFullscreen?.();
    } else {
      document.exitFullscreen?.();
    }
  };

  const selectedNode = selectedNodeId ? nodeMap.get(selectedNodeId) : null;
  const hasCollapsedAny = Object.values(collapsedNodes).some(Boolean);
  const rootNode = nodes.find((n) => n.isCentral) || nodes[0];

  // État en cours de génération / vide
  if (nodes.length === 0) {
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
            <h3 className="text-lg font-bold text-white">Construction de la carte mentale...</h3>
            <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
              L'agent IA hiérarchise les axes clés et sous-notions de votre document.
            </p>
          </div>
        </div>
      );
    }

    return (
      <div className="w-full h-full min-h-[420px] bg-[#0B0F1A] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-3xl bg-[#141824] border border-slate-700/80 p-8 text-center space-y-4 shadow-xl">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-slate-800 border border-slate-700 text-orange-400 flex items-center justify-center">
            <Network className="w-7 h-7" />
          </div>
          <h3 className="text-lg font-bold text-white">Carte mentale non disponible</h3>
          <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
            Cette création n'a pas encore été générée pour votre document.
          </p>
          <button
            type="button"
            onClick={() => {
              window.dispatchEvent(
                new CustomEvent('trigger-creation-generate', { detail: { type: 'carte-mentale' } })
              );
            }}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-sm font-semibold transition-all active:scale-95 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Générer la carte mentale</span>
          </button>
        </div>
      </div>
    );
  }

  const outlineBranches = childrenMap.get(rootNode?.id || 'root') || [];
  const hasOutlineCollapsedAny = Object.values(outlineCollapsed).some(Boolean);

  const handleToggleOutlineNode = (nodeId: string) => {
    setOutlineCollapsed((prev) => ({
      ...prev,
      [nodeId]: !prev[nodeId],
    }));
  };

  const handleOutlineCollapseAll = () => {
    const next: Record<string, boolean> = {};
    outlineBranches.forEach((b) => {
      if ((childrenMap.get(b.id) || []).length > 0) {
        next[b.id] = true;
      }
    });
    setOutlineCollapsed(next);
  };

  const handleOutlineExpandAll = () => {
    setOutlineCollapsed({});
  };

  const jumpToNodeInSchema = (nodeId: string) => {
    pendingFocusNodeIdRef.current = nodeId;
    setViewMode('canvas');
  };

  const scrollToOutlinePillar = (pillarId: string) => {
    setOutlineCollapsed((prev) => ({ ...prev, [pillarId]: false }));
    setTimeout(() => {
      const el = document.getElementById(`outline-node-${pillarId}`);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 40);
  };

  // Rendu hiérarchique épuré pour le mode Plan (Outline View) :
  // - Niveau 1 (Pilier I, II, III...) : section accordéon lisible avec compteur de notions et localisation optionnelle
  // - Niveau 2 (Sous-concepts)       : sous-sections structurées à l'intérieur du pilier (dépliables sur place)
  // - Niveau 3+ (Feuilles / détails) : liste à puces propre et aérée (zéro empilement de 35 mini-boîtes !)
  const renderOutlineSubNode = (node: MindNode, depth: number, subIndex: number) => {
    const kids = childrenMap.get(node.id) || [];
    const isMatch = matchedSet.has(node.id);
    const isSubCollapsed = Boolean(outlineCollapsed[node.id]);

    if (depth === 2) {
      return (
        <div
          key={node.id}
          id={`outline-node-${node.id}`}
          className={`pl-3.5 border-l-2 py-1.5 transition-colors ${
            isMatch
              ? isDarkCanvas
                ? 'bg-amber-500/15 rounded-r-lg pr-2'
                : 'bg-amber-50 rounded-r-lg pr-2'
              : ''
          }`}
          style={{ borderColor: `${node.color}70` }}
        >
          <div className="flex items-start justify-between gap-2">
            <button
              type="button"
              onClick={() => kids.length > 0 && handleToggleOutlineNode(node.id)}
              className={`flex items-start gap-2 text-left flex-1 min-w-0 ${
                kids.length > 0 ? 'cursor-pointer group' : 'cursor-default'
              }`}
            >
              {kids.length > 0 ? (
                <span
                  className={`mt-0.5 shrink-0 p-0.5 rounded transition-colors ${
                    isDarkCanvas ? 'text-slate-400 group-hover:text-white' : 'text-slate-500 group-hover:text-slate-900'
                  }`}
                >
                  {isSubCollapsed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </span>
              ) : (
                <span
                  className="mt-2 w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: node.color }}
                />
              )}
              <div className="min-w-0 flex-1">
                <span
                  className={`text-xs sm:text-sm font-bold leading-snug break-words ${
                    isDarkCanvas ? 'text-slate-100' : 'text-slate-800'
                  }`}
                >
                  <span className="opacity-60 mr-1.5">{subIndex + 1}.</span>
                  <MathText text={node.text} inline />
                </span>
                {isSubCollapsed && kids.length > 0 && (
                  <span
                    className={`ml-2 inline-block text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                      isDarkCanvas ? 'bg-slate-800 text-slate-300' : 'bg-slate-200/80 text-slate-600'
                    }`}
                  >
                    +{kids.length} point{kids.length > 1 ? 's' : ''}
                  </span>
                )}
              </div>
            </button>
            <button
              type="button"
              onClick={() => jumpToNodeInSchema(node.id)}
              className={`shrink-0 p-1 rounded transition-colors cursor-pointer opacity-60 hover:opacity-100 ${
                isDarkCanvas ? 'hover:bg-slate-800 text-slate-300' : 'hover:bg-slate-200 text-slate-600'
              }`}
              title="Localiser cette sous-notion sur le schéma"
            >
              <Crosshair className="w-3.5 h-3.5" />
            </button>
          </div>

          {kids.length > 0 && !isSubCollapsed && (
            <ul className="mt-2 ml-5 space-y-1.5">
              {kids.map((leaf, leafIdx) => renderOutlineSubNode(leaf, depth + 1, leafIdx))}
            </ul>
          )}
        </div>
      );
    }

    // Niveau 3+ : puce propre, lisible, sans encadré redondant
    return (
      <li
        key={node.id}
        id={`outline-node-${node.id}`}
        className={`flex flex-col gap-1 rounded-md px-2 py-1 transition-colors ${
          isMatch
            ? isDarkCanvas
              ? 'bg-amber-500/20 text-amber-100 ring-1 ring-amber-400/50'
              : 'bg-amber-100/80 text-slate-900 ring-1 ring-amber-400/60'
            : isDarkCanvas
            ? 'text-slate-300 hover:bg-slate-800/50'
            : 'text-slate-700 hover:bg-slate-100/80'
        }`}
      >
        <div className="flex items-start gap-2">
          <span
            className="mt-[7px] w-1.5 h-1.5 rounded-full shrink-0"
            style={{ backgroundColor: node.color }}
          />
          <div className="text-xs sm:text-[13px] leading-relaxed break-words flex-1">
            <MathText text={node.text} inline />
          </div>
        </div>
        {kids.length > 0 && (
          <ul className="ml-4 mt-1 space-y-1 border-l pl-2.5 border-slate-700/40">
            {kids.map((grandChild, gIdx) => renderOutlineSubNode(grandChild, depth + 1, gIdx))}
          </ul>
        )}
      </li>
    );
  };

  const renderOutlinePillar = (pillar: MindNode, pillarIdx: number) => {
    const kids = childrenMap.get(pillar.id) || [];
    const totalSubItems = getDescendantIds(pillar.id).length;
    const isCollapsed = Boolean(outlineCollapsed[pillar.id]);
    const isMatch = matchedSet.has(pillar.id);

    return (
      <section
        key={pillar.id}
        id={`outline-node-${pillar.id}`}
        className={`rounded-lg border overflow-hidden transition-all shadow-sm ${
          isMatch
            ? isDarkCanvas
              ? 'bg-[#151C2C] border-amber-400/80'
              : 'bg-amber-50/40 border-amber-400'
            : isDarkCanvas
            ? 'bg-[#131927] border-slate-700/80'
            : 'bg-white border-slate-200'
        }`}
        style={{ borderLeft: `4px solid ${pillar.color}` }}
      >
        {/* En-tête accordéon du pilier */}
        <div
          className={`flex items-center justify-between gap-2 px-3.5 sm:px-4 py-3 ${
            isDarkCanvas ? 'hover:bg-slate-800/40' : 'hover:bg-slate-50'
          } transition-colors`}
        >
          <button
            type="button"
            onClick={() => kids.length > 0 && handleToggleOutlineNode(pillar.id)}
            className={`flex items-center gap-2.5 flex-1 min-w-0 text-left ${
              kids.length > 0 ? 'cursor-pointer' : 'cursor-default'
            }`}
          >
            <span
              className="w-7 h-7 rounded-md text-xs font-black text-white flex items-center justify-center shrink-0 shadow-sm"
              style={{ backgroundColor: pillar.color }}
            >
              {toRomanIndex(pillarIdx)}
            </span>
            <div className="min-w-0 flex-1">
              <h3
                className={`font-extrabold text-sm sm:text-base leading-snug break-words ${
                  isDarkCanvas ? 'text-white' : 'text-slate-900'
                }`}
              >
                <MathText text={pillar.text} inline />
              </h3>
              {totalSubItems > 0 && (
                <p className={`text-[11px] mt-0.5 ${isDarkCanvas ? 'text-slate-400' : 'text-slate-500'}`}>
                  {kids.length} sous-thème{kids.length > 1 ? 's' : ''} · {totalSubItems} notion{totalSubItems > 1 ? 's' : ''}
                </p>
              )}
            </div>
            {kids.length > 0 && (
              <span
                className={`p-1 rounded shrink-0 ${
                  isDarkCanvas ? 'text-slate-400' : 'text-slate-500'
                }`}
                title={isCollapsed ? 'Déplier ce pilier' : 'Replier ce pilier'}
              >
                {isCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => jumpToNodeInSchema(pillar.id)}
            className={`shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer ${
              isDarkCanvas
                ? 'bg-slate-800/80 border-slate-700 hover:bg-slate-700 text-slate-200'
                : 'bg-slate-50 border-slate-200 hover:bg-slate-100 text-slate-700'
            }`}
            title="Localiser ce pilier sur le schéma interactif"
          >
            <Crosshair className="w-3 h-3 text-orange-400" />
            <span className="hidden sm:inline">Schéma</span>
          </button>
        </div>

        {/* Corps structuré du pilier (lisible directement sur place) */}
        {kids.length > 0 && !isCollapsed && (
          <div
            className={`px-3.5 sm:px-5 py-3.5 space-y-3 border-t ${
              isDarkCanvas ? 'border-slate-800/90 bg-[#0F1420]/60' : 'border-slate-100 bg-slate-50/40'
            }`}
          >
            {kids.map((child, childIdx) => renderOutlineSubNode(child, 2, childIdx))}
          </div>
        )}
      </section>
    );
  };

  return (
    <div
      id="module-carte-mentale-view"
      ref={containerRef}
      className={`relative w-full overflow-hidden select-none transition-colors duration-200 ${
        isDarkCanvas ? 'bg-[#0B0F1A]' : 'bg-[#F8FAFC]'
      } ${isFullscreen ? 'h-screen' : 'h-full min-h-[540px]'}`}
      style={{
        touchAction: viewMode === 'canvas' ? 'none' : 'auto',
        backgroundImage:
          viewMode === 'canvas'
            ? isDarkCanvas
              ? 'radial-gradient(rgba(148,163,184,0.22) 1.25px, transparent 1.25px)'
              : 'radial-gradient(rgba(100,116,139,0.24) 1.25px, transparent 1.25px)'
            : undefined,
        backgroundSize: '24px 24px'
      }}
      onWheel={viewMode === 'canvas' ? handleWheel : undefined}
      onPointerDown={viewMode === 'canvas' ? handlePointerDown : undefined}
      onPointerMove={viewMode === 'canvas' ? handlePointerMove : undefined}
      onPointerUp={viewMode === 'canvas' ? handlePointerUp : undefined}
      onPointerCancel={viewMode === 'canvas' ? handlePointerUp : undefined}
    >
      {/* BARRE D'OUTILS SUPÉRIEURE FIXE */}
      <div
        id="mindmap-top-controls-wrapper"
        onPointerDown={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        className="absolute top-2.5 sm:top-3 left-1/2 -translate-x-1/2 z-40 flex flex-col items-center gap-1.5 pointer-events-auto max-w-[96%]"
      >
        <div
          id="mindmap-fixed-toolbar"
          className={`flex items-center gap-0.5 sm:gap-1 px-2 py-1 sm:px-2.5 sm:py-1.5 rounded-xl border shadow-xl overflow-x-auto max-w-full ${
            isDarkCanvas
              ? 'bg-[#151B2B]/95 border-slate-700/90 text-slate-100'
              : 'bg-white/98 border-slate-300 text-slate-800'
          }`}
        >
          {/* Switch Schéma / Plan */}
          <div
            className={`inline-flex items-center p-0.5 rounded-lg border mr-0.5 ${
              isDarkCanvas ? 'bg-[#0B0F1A] border-slate-700' : 'bg-slate-100 border-slate-200'
            }`}
          >
            <button
              type="button"
              onClick={() => setViewMode('canvas')}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-bold transition-all cursor-pointer ${
                viewMode === 'canvas'
                  ? 'bg-orange-500 text-white'
                  : isDarkCanvas
                  ? 'text-slate-400 hover:text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
              title="Vue Schéma interactif"
            >
              <Network className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Schéma</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('outline')}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-bold transition-all cursor-pointer ${
                viewMode === 'outline'
                  ? 'bg-orange-500 text-white'
                  : isDarkCanvas
                  ? 'text-slate-400 hover:text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
              title="Vue Plan structuré (idéal mobile)"
            >
              <ListTree className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Plan</span>
            </button>
          </div>

          {viewMode === 'canvas' && (
            <>
              <button
                id="btn-mm-zoom-out"
                type="button"
                onClick={() => handleZoom(-0.15)}
                className={`p-1.5 rounded-lg transition-colors active:scale-95 cursor-pointer ${
                  isDarkCanvas ? 'hover:bg-slate-800 text-slate-200' : 'hover:bg-slate-100 text-slate-700'
                }`}
                title="Zoom arrière"
              >
                <ZoomOut className="w-4 h-4" />
              </button>

              <span
                className={`text-xs font-mono font-bold px-1 min-w-[42px] text-center ${
                  isDarkCanvas ? 'text-orange-300' : 'text-slate-900'
                }`}
              >
                {Math.round(zoom * 100)}%
              </span>

              <button
                id="btn-mm-zoom-in"
                type="button"
                onClick={() => handleZoom(0.15)}
                className={`p-1.5 rounded-lg transition-colors active:scale-95 cursor-pointer ${
                  isDarkCanvas ? 'hover:bg-slate-800 text-slate-200' : 'hover:bg-slate-100 text-slate-700'
                }`}
                title="Zoom avant"
              >
                <ZoomIn className="w-4 h-4" />
              </button>

              <div className={`h-4 w-px mx-0.5 ${isDarkCanvas ? 'bg-slate-700' : 'bg-slate-200'}`} />

              <button
                id="btn-mm-fit"
                type="button"
                onClick={() => fitToScreen(true, nodes, collapsedNodes, true)}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-semibold transition-colors active:scale-95 cursor-pointer ${
                  isDarkCanvas ? 'hover:bg-slate-800 text-slate-100' : 'hover:bg-slate-100 text-slate-800'
                }`}
                title="Recentrer et adapter la carte à l'écran"
              >
                <Crosshair className="w-3.5 h-3.5 text-orange-400" />
                <span className="hidden sm:inline">Ajuster</span>
              </button>

              <button
                id="btn-mm-reset"
                type="button"
                onClick={handleResetPositions}
                className={`p-1.5 rounded-lg transition-colors active:scale-95 cursor-pointer ${
                  isDarkCanvas ? 'hover:bg-slate-800 text-slate-200' : 'hover:bg-slate-100 text-slate-700'
                }`}
                title="Remettre la disposition d'origine"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            </>
          )}

          {/* Bouton Déplier / Replier fonctionnel dans les DEUX modes (Schéma & Plan) */}
          <button
            id="btn-mm-expand"
            type="button"
            onClick={() => {
              if (viewMode === 'outline') {
                if (hasOutlineCollapsedAny) handleOutlineExpandAll();
                else handleOutlineCollapseAll();
              } else {
                if (hasCollapsedAny) handleExpandAll();
                else handleCollapseAll();
              }
            }}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-semibold transition-colors active:scale-95 cursor-pointer ${
              (viewMode === 'outline' ? hasOutlineCollapsedAny : hasCollapsedAny)
                ? 'bg-orange-500/20 text-orange-300 hover:bg-orange-500/30 border border-orange-500/40'
                : isDarkCanvas
                ? 'hover:bg-slate-800 text-slate-200'
                : 'hover:bg-slate-100 text-slate-700'
            }`}
            title={
              (viewMode === 'outline' ? hasOutlineCollapsedAny : hasCollapsedAny)
                ? 'Tout déplier'
                : 'Replier les branches'
            }
          >
            {(viewMode === 'outline' ? hasOutlineCollapsedAny : hasCollapsedAny) ? (
              <Eye className="w-3.5 h-3.5" />
            ) : (
              <EyeOff className="w-3.5 h-3.5" />
            )}
            <span className="hidden lg:inline">
              {(viewMode === 'outline' ? hasOutlineCollapsedAny : hasCollapsedAny) ? 'Déplier' : 'Replier'}
            </span>
          </button>

          <div className={`h-4 w-px mx-0.5 ${isDarkCanvas ? 'bg-slate-700' : 'bg-slate-200'}`} />

          {/* Recherche rapide */}
          <button
            id="btn-mm-search"
            type="button"
            onClick={() => setShowSearch((s) => !s)}
            className={`p-1.5 rounded-lg transition-colors active:scale-95 cursor-pointer ${
              showSearch || searchQuery
                ? 'bg-orange-500/20 text-orange-300 border border-orange-500/40'
                : isDarkCanvas
                ? 'hover:bg-slate-800 text-slate-200'
                : 'hover:bg-slate-100 text-slate-700'
            }`}
            title="Rechercher un concept dans la carte"
          >
            <Search className="w-4 h-4" />
          </button>

          {/* Thème Sombre / Clair */}
          <button
            id="btn-mm-theme"
            type="button"
            onClick={toggleCanvasTheme}
            className={`p-1.5 rounded-lg transition-colors active:scale-95 cursor-pointer ${
              isDarkCanvas ? 'hover:bg-slate-800 text-amber-300' : 'hover:bg-slate-100 text-indigo-600'
            }`}
            title={isDarkCanvas ? 'Passer en mode clair' : 'Passer en mode sombre Studio'}
          >
            {isDarkCanvas ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          <div className={`h-4 w-px mx-0.5 ${isDarkCanvas ? 'bg-slate-700' : 'bg-slate-200'}`} />

          {/* Export PNG HD */}
          <button
            id="btn-mm-export-png"
            type="button"
            onClick={handleExportPNG}
            disabled={isExportingPng}
            className={`p-1.5 rounded-lg disabled:opacity-50 transition-colors active:scale-95 cursor-pointer ${
              isDarkCanvas ? 'hover:bg-slate-800 text-slate-200' : 'hover:bg-slate-100 text-slate-700'
            }`}
            title="Télécharger l'image PNG haute définition"
          >
            {isExportingPng ? (
              <Loader2 className="w-4 h-4 animate-spin text-orange-400" />
            ) : (
              <ImageIcon className="w-4 h-4" />
            )}
          </button>

          {/* Export PDF A4 */}
          <button
            id="btn-mm-export"
            type="button"
            onClick={handleExportPDF}
            disabled={isExportingPdf}
            className={`p-1.5 rounded-lg disabled:opacity-50 transition-colors active:scale-95 cursor-pointer ${
              isDarkCanvas ? 'hover:bg-slate-800 text-slate-200' : 'hover:bg-slate-100 text-slate-700'
            }`}
            title="Télécharger la carte complète en PDF A4"
          >
            {isExportingPdf ? (
              <Loader2 className="w-4 h-4 animate-spin text-orange-400" />
            ) : (
              <Download className="w-4 h-4" />
            )}
          </button>

          {/* Plein écran */}
          <button
            id="btn-mm-fullscreen"
            type="button"
            onClick={toggleFullscreen}
            className={`p-1.5 rounded-lg transition-colors active:scale-95 cursor-pointer ${
              isDarkCanvas ? 'hover:bg-slate-800 text-slate-200' : 'hover:bg-slate-100 text-slate-700'
            }`}
            title={isFullscreen ? 'Quitter plein écran' : 'Plein écran'}
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>

          {selectedNode && !selectedNode.isCentral && viewMode === 'canvas' && (
            <>
              <div className={`h-4 w-px mx-0.5 ${isDarkCanvas ? 'bg-slate-700' : 'bg-slate-200'}`} />
              <button
                id="btn-node-delete"
                type="button"
                onClick={handleDeleteNode}
                className="p-1.5 rounded-lg hover:bg-rose-500/15 text-rose-500 transition-colors active:scale-95 cursor-pointer"
                title="Supprimer cette branche"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </>
          )}
        </div>

        {/* Barre de recherche rapide */}
        {showSearch && (
          <div
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border shadow-xl max-w-[92vw] ${
              isDarkCanvas
                ? 'bg-[#151B2B]/98 border-slate-700 text-slate-100'
                : 'bg-white/98 border-slate-300 text-slate-900'
            }`}
          >
            <Search className="w-3.5 h-3.5 text-orange-400 shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') cycleMatch(1);
                if (e.key === 'Escape') {
                  setSearchQuery('');
                  setShowSearch(false);
                }
              }}
              placeholder="Rechercher un concept ou une formule..."
              autoFocus
              className={`bg-transparent text-xs font-medium outline-none w-44 sm:w-60 ${
                isDarkCanvas ? 'text-white placeholder:text-slate-500' : 'text-slate-900 placeholder:text-slate-400'
              }`}
            />
            {searchQuery.trim() && (
              <span className="text-[11px] font-mono font-bold text-orange-400 px-1 shrink-0">
                {matchedNodeIds.length > 0 ? `${activeMatchIdx + 1}/${matchedNodeIds.length}` : '0'}
              </span>
            )}
            {matchedNodeIds.length > 1 && viewMode === 'canvas' && (
              <>
                <button
                  type="button"
                  onClick={() => cycleMatch(-1)}
                  className="p-0.5 rounded hover:bg-slate-700/40 cursor-pointer"
                  title="Résultat précédent"
                >
                  <ChevronUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => cycleMatch(1)}
                  className="p-0.5 rounded hover:bg-slate-700/40 cursor-pointer"
                  title="Résultat suivant"
                >
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setShowSearch(false);
              }}
              className="p-0.5 rounded hover:bg-slate-700/40 text-slate-400 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Barre contextuelle du nœud sélectionné */}
        {selectedNode && viewMode === 'canvas' && (
          <div
            id="mindmap-selected-node-bar"
            className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border shadow-xl max-w-[95vw] overflow-x-auto ${
              isDarkCanvas
                ? 'bg-[#151B2B]/98 border-slate-700 text-slate-100'
                : 'bg-white/98 border-slate-300 text-slate-900'
            }`}
          >
            <div
              className={`flex items-center gap-1.5 pr-2 border-r shrink-0 ${
                isDarkCanvas ? 'border-slate-700' : 'border-slate-200'
              }`}
            >
              <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: selectedNode.color }} />
              <span
                className={`text-xs sm:text-sm font-bold max-w-[130px] sm:max-w-[200px] truncate ${
                  isDarkCanvas ? 'text-white' : 'text-slate-900'
                }`}
              >
                {selectedNode.text.replace('\n', ' ')}
              </span>
            </div>

            <button
              id="btn-node-edit"
              type="button"
              onClick={() => startEditing(selectedNode)}
              className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold rounded-lg transition-colors shrink-0 active:scale-95 cursor-pointer ${
                isDarkCanvas
                  ? 'bg-slate-800 hover:bg-slate-700 text-slate-100'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-800'
              }`}
            >
              <Edit2 className="w-3.5 h-3.5" />
              <span>Modifier</span>
            </button>

            <button
              id="btn-node-add-child"
              type="button"
              onClick={handleAddChild}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg bg-orange-500 hover:bg-orange-600 text-white transition-colors shrink-0 active:scale-95 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Ajouter</span>
            </button>

            <div
              className={`hidden sm:flex items-center gap-1 pl-1 border-r shrink-0 pr-1.5 ${
                isDarkCanvas ? 'border-slate-700' : 'border-slate-200'
              }`}
            >
              <Palette className="w-3 h-3 text-slate-400 mr-0.5" />
              {PRESET_COLORS.slice(0, 5).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => handleColorChange(c)}
                  className="w-3.5 h-3.5 rounded-full border border-slate-400 hover:scale-125 transition-transform cursor-pointer"
                  style={{ backgroundColor: c }}
                  title="Changer la couleur de la branche"
                />
              ))}
            </div>

            <button
              id="btn-node-close"
              type="button"
              onClick={() => setSelectedNodeId(null)}
              className={`p-1 rounded-lg transition-colors shrink-0 cursor-pointer ${
                isDarkCanvas
                  ? 'hover:bg-slate-800 text-slate-400 hover:text-white'
                  : 'hover:bg-slate-100 text-slate-400 hover:text-slate-600'
              }`}
              title="Fermer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Modale d'édition d'un nœud */}
      {editingNodeId && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            className={`rounded-2xl border p-5 shadow-2xl max-w-sm w-full space-y-3 ${
              isDarkCanvas ? 'bg-[#151B2B] border-slate-700' : 'bg-white border-slate-200'
            }`}
          >
            <h4 className={`text-sm font-bold ${isDarkCanvas ? 'text-white' : 'text-slate-900'}`}>
              Modifier le nœud
            </h4>
            <textarea
              value={editText}
              onChange={(e) => setEditText(e.target.value)}
              rows={3}
              className={`w-full p-2.5 rounded-xl border text-sm focus:outline-none focus:ring-2 focus:ring-orange-500 resize-none font-medium ${
                isDarkCanvas
                  ? 'bg-[#0B0F1A] border-slate-700 text-white'
                  : 'bg-white border-slate-300 text-slate-900'
              }`}
              autoFocus
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingNodeId(null)}
                className={`px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                  isDarkCanvas
                    ? 'border-slate-700 text-slate-300 hover:bg-slate-800'
                    : 'border-slate-300 text-slate-700 hover:bg-slate-100'
                }`}
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={saveEditing}
                className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-orange-500 text-white text-xs font-semibold hover:bg-orange-600 cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Enregistrer</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* VUE PLAN STRUCTURÉ (OUTLINE HIÉRARCHIQUE LISIBLE) */}
      {viewMode === 'outline' ? (
        <div className="w-full h-full overflow-y-auto pt-20 pb-14 px-3.5 sm:px-6 select-text">
          <div className="max-w-4xl mx-auto space-y-5">
            {rootNode && (
              <div
                className={`rounded-xl p-4 sm:p-5 border shadow-sm space-y-4 ${
                  isDarkCanvas
                    ? 'bg-[#131927] border-slate-700/80 text-white'
                    : 'bg-white border-slate-200 text-slate-900'
                }`}
                style={{ borderTop: '4px solid #F97316' }}
              >
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-orange-400 mb-1">
                      Plan structuré · {outlineBranches.length} pilier{outlineBranches.length > 1 ? 's' : ''} · {Math.max(0, nodes.length - 1)} notions
                    </div>
                    <h2 className="text-lg sm:text-xl font-extrabold leading-tight break-words">
                      <MathText text={rootNode.text} inline />
                    </h2>
                  </div>

                  {/* Contrôles directs Tout déplier / Tout replier dans le Plan */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={handleOutlineExpandAll}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-semibold border transition-colors cursor-pointer ${
                        !hasOutlineCollapsedAny
                          ? 'bg-orange-500/15 border-orange-500/40 text-orange-400'
                          : isDarkCanvas
                          ? 'bg-slate-800/80 border-slate-700 hover:bg-slate-700 text-slate-200'
                          : 'bg-slate-50 border-slate-200 hover:bg-slate-100 text-slate-700'
                      }`}
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Tout déplier</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleOutlineCollapseAll}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-semibold border transition-colors cursor-pointer ${
                        hasOutlineCollapsedAny
                          ? 'bg-orange-500/15 border-orange-500/40 text-orange-400'
                          : isDarkCanvas
                          ? 'bg-slate-800/80 border-slate-700 hover:bg-slate-700 text-slate-200'
                          : 'bg-slate-50 border-slate-200 hover:bg-slate-100 text-slate-700'
                      }`}
                    >
                      <EyeOff className="w-3.5 h-3.5" />
                      <span>Tout replier</span>
                    </button>
                  </div>
                </div>

                {/* Sommaire rapide cliquable (navigue directement DANS le Plan sans jamais éjecter vers le Schéma) */}
                {outlineBranches.length > 1 && (
                  <div
                    className={`flex flex-wrap items-center gap-1.5 pt-3 border-t ${
                      isDarkCanvas ? 'border-slate-800' : 'border-slate-100'
                    }`}
                  >
                    {outlineBranches.map((pillar, idx) => (
                      <button
                        key={pillar.id}
                        type="button"
                        onClick={() => scrollToOutlinePillar(pillar.id)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold border transition-colors cursor-pointer max-w-full ${
                          isDarkCanvas
                            ? 'bg-[#0F1420] border-slate-700/80 hover:border-slate-500 text-slate-200'
                            : 'bg-slate-50 border-slate-200 hover:border-slate-300 text-slate-800'
                        }`}
                      >
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: pillar.color }}
                        />
                        <span className="font-bold opacity-70">{toRomanIndex(idx)}.</span>
                        <span className="truncate max-w-[180px] sm:max-w-[230px]">{pillar.text}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="space-y-3.5">
              {outlineBranches.map((branch, idx) => renderOutlinePillar(branch, idx))}
            </div>
          </div>
        </div>
      ) : (
        /* SCÈNE SVG VECTORIELLE HAUTE NETTETÉ */
        <svg
          id="mindmap-svg-canvas"
          shapeRendering="geometricPrecision"
          textRendering="geometricPrecision"
          className="w-full h-full block cursor-grab active:cursor-grabbing select-none"
        >
          <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
            {/* Courbes de Bézier */}
            <g id="mindmap-connections-group">
              {nodes.map((node) => {
                if (!node.parentId || !isNodeVisible(node)) return null;
                const parent = nodeMap.get(node.parentId);
                if (!parent) return null;

                const isRight = node.side === 'right';
                const parentW = parent.width || 180;
                const nodeW = node.width || 150;

                const startX = isRight ? parent.x + parentW / 2 : parent.x - parentW / 2;
                const startY = parent.y;
                const endX = isRight ? node.x - nodeW / 2 : node.x + nodeW / 2;
                const endY = node.y;

                const dx = endX - startX;
                const pathData = `M ${startX} ${startY} C ${startX + dx * 0.5} ${startY}, ${endX - dx * 0.5} ${endY}, ${endX} ${endY}`;
                const strokeWidth = parent.isCentral ? 4.2 : 2.8;

                return (
                  <g key={`branch-${node.id}`}>
                    <path
                      d={pathData}
                      fill="none"
                      stroke="transparent"
                      strokeWidth={18}
                      className="cursor-pointer"
                      onClick={() => setSelectedNodeId(node.id)}
                    />
                    <path
                      d={pathData}
                      fill="none"
                      stroke={node.color}
                      strokeWidth={strokeWidth}
                      strokeOpacity={isDarkCanvas ? 0.92 : 0.95}
                      strokeLinecap="round"
                    />
                  </g>
                );
              })}
            </g>

            {/* Nœuds */}
            <g id="mindmap-nodes-group">
              {nodes.map((node) => {
                if (!isNodeVisible(node)) return null;

                const isSelected = selectedNodeId === node.id;
                const isSearchHit = matchedSet.has(node.id);
                const children = childrenMap.get(node.id) || [];
                const hasChildren = children.length > 0;
                const isCollapsed = collapsedNodes[node.id];
                const hiddenDescCount = isCollapsed ? getDescendantIds(node.id).length : 0;
                const fallbackDims = computeNodeDimensions(node.text, node.level, !!node.isCentral);
                const boxW = Math.max(node.width || 0, fallbackDims.width);
                const boxH = Math.max(node.height || 0, fallbackDims.height);
                const isRightSide = node.side === 'right';

                const cardFill = node.isCentral
                  ? isDarkCanvas
                    ? '#C2410C'
                    : '#0F172A'
                  : node.level === 1
                  ? isDarkCanvas
                    ? '#172033'
                    : '#FFFFFF'
                  : isDarkCanvas
                  ? '#111827'
                  : '#FFFFFF';

                const cardStroke =
                  isSelected || isSearchHit
                    ? '#FBBF24'
                    : node.isCentral
                    ? '#FB923C'
                    : node.color;

                const cardStrokeW =
                  isSelected || isSearchHit
                    ? 3.4
                    : node.isCentral
                    ? 3
                    : node.level === 1
                    ? 2.6
                    : 1.9;

                return (
                  <g
                    key={node.id}
                    id={`node-${node.id}`}
                    transform={`translate(${node.x}, ${node.y})`}
                    onPointerDown={(e) => handleNodePointerDown(node.id, e)}
                    onDoubleClick={() => startEditing(node)}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedNodeId(node.id);
                    }}
                    className="cursor-pointer select-none group"
                  >
                    {(isSelected || isSearchHit) && (
                      <rect
                        x={-boxW / 2 - 5}
                        y={-boxH / 2 - 5}
                        width={boxW + 10}
                        height={boxH + 10}
                        rx={node.isCentral ? 20 : node.level === 1 ? 16 : 13}
                        fill="none"
                        stroke={isSearchHit ? '#F59E0B' : isDarkCanvas ? '#FBBF24' : node.color || '#0F172A'}
                        strokeWidth={2.4}
                        strokeDasharray={isSearchHit ? undefined : '5 3'}
                      />
                    )}

                    <rect
                      x={-boxW / 2}
                      y={-boxH / 2}
                      width={boxW}
                      height={boxH}
                      rx={node.isCentral ? 16 : node.level === 1 ? 12 : 10}
                      fill={cardFill}
                      stroke={cardStroke}
                      strokeWidth={cardStrokeW}
                    />

                    {!node.isCentral && (
                      <rect
                        x={isRightSide ? -boxW / 2 + 1 : boxW / 2 - (node.level === 1 ? 7 : 5)}
                        y={-boxH / 2 + 3}
                        width={node.level === 1 ? 6 : 4}
                        height={boxH - 6}
                        rx={3}
                        fill={node.color}
                      />
                    )}

                    <foreignObject
                      x={-boxW / 2 + (node.level === 1 ? 12 : 9)}
                      y={-boxH / 2 + 3}
                      width={boxW - (node.level === 1 ? 24 : 18)}
                      height={boxH - 6}
                      className="pointer-events-none select-none"
                      style={{ overflow: 'visible' }}
                    >
                      <div
                        style={{
                          width: '100%',
                          height: '100%',
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: boxH > 75 ? 'flex-start' : 'center',
                          justifyContent: 'center',
                          textAlign: 'center',
                          padding: boxH > 75 ? '8px 6px 6px 6px' : '2px 4px',
                          userSelect: 'none',
                          boxSizing: 'border-box'
                        }}
                      >
                        <div
                          className={`w-full flex items-center justify-center flex-wrap break-words ${
                            node.isCentral
                              ? 'font-extrabold text-[15px] text-white tracking-tight'
                              : node.level === 1
                              ? `font-bold text-[13.5px] tracking-tight ${
                                  isDarkCanvas ? 'text-white' : 'text-slate-900'
                                }`
                              : `font-semibold text-[12.5px] ${
                                  isDarkCanvas ? 'text-slate-100' : 'text-slate-800'
                                }`
                          }`}
                          style={{ lineHeight: '1.35' }}
                        >
                          <MathText text={node.text} inline />
                        </div>
                      </div>
                    </foreignObject>

                    {hasChildren && (
                      <g
                        transform={`translate(${isRightSide ? boxW / 2 + 15 : -boxW / 2 - 15}, 0)`}
                        onClick={(e) => handleToggleCollapse(node.id, e)}
                        className="cursor-pointer"
                      >
                        <rect
                          x={isCollapsed ? -14 : -10}
                          y={-10}
                          width={isCollapsed ? 28 : 20}
                          height={20}
                          rx={10}
                          fill={isCollapsed ? node.color : isDarkCanvas ? '#1E293B' : '#FFFFFF'}
                          stroke={node.color}
                          strokeWidth={2}
                        />
                        <text
                          textAnchor="middle"
                          dominantBaseline="central"
                          y={0}
                          fill={isCollapsed ? '#FFFFFF' : isDarkCanvas ? '#F8FAFC' : '#0F172A'}
                          style={{
                            fontSize: isCollapsed ? '10.5px' : '12px',
                            fontWeight: 800,
                            pointerEvents: 'none',
                            userSelect: 'none'
                          }}
                        >
                          {isCollapsed ? `+${hiddenDescCount}` : '−'}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}
            </g>
          </g>
        </svg>
      )}

      {/* Indication discrète en bas lorsque des branches sont repliées */}
      {viewMode === 'canvas' && hasCollapsedAny && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute bottom-3 left-1/2 -translate-x-1/2 z-30 pointer-events-auto"
        >
          <button
            type="button"
            onClick={handleExpandAll}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-semibold border shadow-lg transition-all cursor-pointer active:scale-95 ${
              isDarkCanvas
                ? 'bg-[#151B2B]/95 border-orange-500/40 text-orange-200 hover:bg-orange-500/20'
                : 'bg-white/95 border-slate-300 text-slate-800 hover:bg-slate-100'
            }`}
          >
            <Eye className="w-3.5 h-3.5 text-orange-400" />
            <span>Cliquez sur +N pour explorer une branche ou tout déplier</span>
          </button>
        </div>
      )}
    </div>
  );
}
