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
  LayoutGrid,
  ListTree,
  Search,
  ChevronUp,
  ChevronDown,
  Sun,
  Moon,
  Loader2
} from 'lucide-react';
import { exportSvgToPdf, exportSvgToPng } from '../../utils/exportStudyPdf';
import { MathText } from '../MathText';
import { safeJsonParse } from '../../services/api';

const THEME_STORAGE_KEY = 'studycloud-creation-theme';

export interface ConceptCard {
  id: string;
  parentId: string | null;
  level: 0 | 1 | 2;
  pillTitle: string;
  description: string;
  x: number;
  y: number;
  width: number;
  height: number;
  pillWidth: number;
  color: string;
  shadowColor?: string;
  collapsed?: boolean;
}

export interface ConceptMapDataset {
  id: string;
  name: string;
  badge: string;
  rootTitle: string;
  rootColor: string;
  cards: ConceptCard[];
}

const PRESET_PALETTES = [
  { name: 'Studio Vif', colors: ['#0891B2', '#059669', '#DB2777', '#2563EB', '#D97706', '#7C3AED'] },
  { name: 'Océan Pro', colors: ['#0284C7', '#0D9488', '#4F46E5', '#0369A1', '#0891B2', '#6D28D9'] },
  { name: 'Ambre & Feu', colors: ['#EA580C', '#D97706', '#DC2626', '#2563EB', '#059669', '#9333EA'] }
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
  // IMPORTANT : NE JAMAIS supprimer les underscores "_" car ils servent aux indices mathématiques (I_N, V_1, \varphi_1) !
  return cleaned
    .replace(/^[\s*#\-–—]+/, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/[*#`]/g, '')
    .trim();
}

export function computeConceptCardHeight(
  desc: string,
  colWidth: number,
  isHeader: boolean = false
): number {
  const text = (desc || '').trim();
  if (!text) return isHeader ? 90 : 130;

  const totalFracMatches = text.match(/\\+(?:d?frac)/g) || [];
  const totalFracCount = totalFracMatches.length;
  const nestedFracMatches = text.match(/\\+(?:d?frac)\s*\{[^{}]*\\+(?:d?frac)/g) || [];
  const nestedFracCount = nestedFracMatches.length;
  const sqrtMatches = text.match(/\\+sqrt/g) || [];
  const sqrtCount = sqrtMatches.length;
  const bigMathMatches =
    text.match(/\\+(?:sum|int|prod|oint|bigcap|bigcup|matrix|pmatrix|bmatrix|cases)/g) || [];
  const bigMathCount = bigMathMatches.length;
  const bulletCount = (text.match(/•/g) || []).length;

  const cleanChars = text
    .replace(/\\+[a-zA-Z]+/g, ' ')
    .replace(/[\{\}\$\_^]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  const explicitLines = text.split(/\r?\n|\\{2,}(?![a-zA-Z])|\n/).length;
  const innerWidth = colWidth - 32;
  const charsPerLine = Math.max(20, Math.floor(innerWidth / 7.2));
  const estimatedWrappedLines = Math.ceil(cleanChars.length / charsPerLine);
  const lineCount = Math.max(explicitLines, estimatedWrappedLines);

  const baseTextH = lineCount * 22;
  const extraNestedH = nestedFracCount * 48;
  const simpleFracCount = Math.max(0, totalFracCount - nestedFracCount * 2);
  const extraSimpleFracH = simpleFracCount * 22;
  const extraSqrtH = sqrtCount * 28;
  const extraBigMathH = bigMathCount * 32;
  const extraBulletsH = bulletCount * 8;
  const clearance = isHeader ? 50 : 72;
  const minH = isHeader ? 94 : 132;

  let calculatedH =
    baseTextH +
    extraNestedH +
    extraSimpleFracH +
    extraSqrtH +
    extraBigMathH +
    extraBulletsH +
    clearance;

  if (!isHeader) {
    if (nestedFracCount >= 2) {
      calculatedH = Math.max(calculatedH, 230);
    } else if (nestedFracCount >= 1) {
      calculatedH = Math.max(calculatedH, 165);
    } else if (totalFracCount >= 1 || sqrtCount >= 1) {
      calculatedH = Math.max(calculatedH, 145);
    }
  }

  return Math.max(minH, Math.round(calculatedH));
}

function buildConceptMapDataset(data: any, fallbackTitle?: string): ConceptMapDataset | null {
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

  if (actualData.cards && Array.isArray(actualData.cards) && actualData.cards.length > 0) {
    const validCards = actualData.cards.filter(
      (c: any) => c && c.pillTitle && !String(c.pillTitle).startsWith('{')
    );
    if (validCards.length > 0) {
      return {
        id: 'ai-dataset',
        name: actualData.name || actualData.title || fallbackTitle || 'Carte Conceptuelle',
        badge: 'Généré par IA',
        rootTitle: String(
          actualData.root_title || actualData.rootTitle || actualData.title || fallbackTitle || 'CARTE CONCEPTUELLE'
        ).toUpperCase(),
        rootColor: actualData.rootColor || '#EA580C',
        cards: validCards.map((c: any) => {
          const autoH = computeConceptCardHeight(c.description, c.width || 240, c.level === 1);
          return {
            ...c,
            height: Math.max(c.height || 0, autoH)
          };
        })
      };
    }
  }

  if (actualData.noeud_central || Array.isArray(actualData.noeuds)) {
    const ncTitle = cleanConceptText(
      actualData.noeud_central?.nom ||
        actualData.noeud_central?.label ||
        actualData.noeud_central?.title ||
        actualData.titre ||
        fallbackTitle ||
        'CARTE CONCEPTUELLE'
    );
    const nodes = Array.isArray(actualData.noeuds) ? actualData.noeuds : [];
    const topLevelNodes = nodes.filter((n: any) => {
      const p = n.parent || n.parentId;
      return (
        !p ||
        p === 'NC' ||
        p === 'root' ||
        p === 'noeud_central' ||
        n.type === 'catégorie' ||
        n.type === 'pilier' ||
        n.type === 'branche'
      );
    });
    const subNodes = nodes.filter((n: any) => !topLevelNodes.includes(n));

    if (topLevelNodes.length > 0) {
      actualData = {
        root_title: ncTitle || 'CARTE CONCEPTUELLE',
        columns: topLevelNodes.map((tl: any) => {
          const childrenOfTl = subNodes.filter((sn: any) => (sn.parent || sn.parentId) === tl.id);
          return {
            title: cleanConceptText(tl.nom || tl.label || tl.title || tl.id),
            description: cleanConceptText(tl.description || tl.role || tl.desc || 'Pilier conceptuel'),
            children: childrenOfTl.map((c: any) => ({
              title: cleanConceptText(c.nom || c.label || c.title || c.id),
              description: cleanConceptText(c.description || c.desc || c.formule || c.details || ''),
              formula: c.formula || c.formule || ''
            }))
          };
        })
      };
    }
  }

  let cols: any[] = Array.isArray(actualData.columns)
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

  cols = cols.filter((col: any) => {
    if (!col) return false;
    if (typeof col === 'string') {
      return !col.startsWith('{') && !col.includes('":') && !/^voici\s+(?:votre\s+)?carte/i.test(col);
    }
    const t = col.branch_title || col.title || col.name || col.label || '';
    if (typeof t === 'string' && (t.startsWith('{') || t.includes('":') || /^voici\s+(?:votre\s+)?carte/i.test(t))) {
      return false;
    }
    return true;
  });

  if (cols.length === 0) return null;

  let rawRoot =
    actualData.root_title ||
    actualData.rootTitle ||
    actualData.title ||
    actualData.root?.label ||
    actualData.root?.title ||
    actualData.label ||
    actualData.name ||
    fallbackTitle ||
    'CARTE CONCEPTUELLE';
  if (typeof rawRoot === 'string' && (rawRoot.startsWith('{') || rawRoot.includes('":') || /^voici/i.test(rawRoot))) {
    rawRoot = fallbackTitle || 'CARTE CONCEPTUELLE';
  }
  const rootTitle = String(rawRoot).toUpperCase();
  const palette = PRESET_PALETTES[0].colors;
  const generatedCards: ConceptCard[] = [];

  interface PreparedCol {
    colId: string;
    colColor: string;
    colTitle: string;
    colDesc: string;
    colWidth: number;
    colHeight: number;
    colPillW: number;
    childCards: Array<{
      id: string;
      title: string;
      desc: string;
      cardH: number;
      pillW: number;
    }>;
  }

  const preparedCols: PreparedCol[] = cols.slice(0, 6).map((col: any, cIdx: number) => {
    const colId = `col_${cIdx + 1}`;
    const colColor = palette[cIdx % palette.length];
    const rawTitle = col.branch_title || col.title || col.name || col.label || `Pilier ${cIdx + 1}`;
    const colTitle = (cleanConceptText(rawTitle) || `PILIER ${cIdx + 1}`).toUpperCase();

    const items = Array.isArray(col.nodes)
      ? col.nodes
      : Array.isArray(col.cards)
      ? col.cards
      : Array.isArray(col.items)
      ? col.items
      : Array.isArray(col.children)
      ? col.children
      : Array.isArray(col.subBranches)
      ? col.subBranches
      : Array.isArray(col.sub_branches)
      ? col.sub_branches
      : Array.isArray(col.subConcepts)
      ? col.subConcepts
      : [];

    let colDesc = cleanConceptText(col.description || col.subtitle || col.summary || '');
    if (!colDesc && items.length > 0) {
      const subLabels = items
        .map((it: any) => cleanConceptText(typeof it === 'string' ? it : it.label || it.title || it.name || ''))
        .filter(Boolean);
      if (subLabels.length > 0) {
        colDesc = subLabels.slice(0, 3).join(' • ');
      }
    }
    if (!colDesc) {
      colDesc = 'Axe thématique fondamental';
    }

    const neededColPillW = Math.max(170, Math.min(360, Math.ceil(colTitle.length * 9.5 + 48)));
    let maxW = Math.max(290, neededColPillW + 28);

    const childCards = items.map((item: any, iIdx: number) => {
      const rawItemTitle =
        typeof item === 'string'
          ? `Point ${iIdx + 1}`
          : item.title || item.pillTitle || item.pillText || item.label || item.concept || item.name || `Point ${iIdx + 1}`;
      const cardTitle = (cleanConceptText(rawItemTitle) || `Point ${iIdx + 1}`).toUpperCase();
      const rawItemDesc =
        typeof item === 'string'
          ? item
          : item.description || item.desc || item.body || item.details || item.content || item.title || item.label || '';
      let cardDesc = cleanConceptText(rawItemDesc);
      const itemFormula =
        typeof item === 'object' ? String(item.formula || item.formule || item.math || item.equation || '').trim() : '';
      if (itemFormula) {
        // Éviter de dupliquer une formule déjà présente dans la description
        const normDesc = cardDesc.replace(/[\s$]+/g, '');
        const normFormula = itemFormula.replace(/[\s$]+/g, '');
        const alreadyInDesc = normFormula.length >= 6 && normDesc.includes(normFormula.slice(0, 16));
        if (!alreadyInDesc) {
          // Ne jamais enfermer une note en français "(valable seulement...)" à l'intérieur des $...$ !
          const trailingNoteMatch = itemFormula.match(/^(.*?)(\s*\([a-zA-ZÀ-ÿ]{3,}(?:\s+[a-zA-ZÀ-ÿ'’]{2,})+\)\s*)$/);
          let cleanFormula = '';
          if (itemFormula.includes('$')) {
            cleanFormula = itemFormula;
          } else if (trailingNoteMatch && trailingNoteMatch[1].trim().length >= 3) {
            cleanFormula = `$${trailingNoteMatch[1].trim()}$ ${trailingNoteMatch[2].trim()}`;
          } else {
            cleanFormula = `$${itemFormula}$`;
          }
          cardDesc = cardDesc ? `${cardDesc}\n${cleanFormula}` : cleanFormula;
        }
      }

      if (typeof item === 'object' && Array.isArray(item.children) && item.children.length > 0) {
        const subDetails = item.children
          .map((c: any) => {
            if (typeof c === 'string') return cleanConceptText(c);
            const cLabel = cleanConceptText(c.label || c.title || c.name || c.description || '');
            const cFormula = c.formula || c.formule || '';
            if (cFormula) {
              const f = cFormula.startsWith('$') ? cFormula : `$${cFormula}$`;
              return cLabel ? `${cLabel} (${f})` : f;
            }
            return cLabel;
          })
          .filter(Boolean);

        if (subDetails.length > 0) {
          const formattedSub = subDetails.map((s: string) => `• ${s}`).join('\n');
          cardDesc = cardDesc ? `${cardDesc}\n\n${formattedSub}` : formattedSub;
        }
      }

      const neededCardPillW = Math.max(150, Math.min(340, Math.ceil(cardTitle.length * 9.2 + 42)));
      maxW = Math.max(maxW, neededCardPillW + 26);
      if (cardDesc.includes('\\frac') || cardDesc.includes('\\sqrt') || cardDesc.length > 120) {
        maxW = Math.max(maxW, Math.min(460, Math.max(340, Math.round(cardDesc.length * 1.4 + 180))));
      } else if (cardDesc.length > 70 || cardDesc.includes('$')) {
        maxW = Math.max(maxW, 310);
      }

      const cardH = computeConceptCardHeight(cardDesc, maxW, false);

      return {
        id: `${colId}_c_${iIdx + 1}`,
        title: cardTitle,
        desc: cardDesc,
        cardH,
        pillW: neededCardPillW
      };
    });

    const colWidth = maxW;
    const colPillW = Math.max(160, Math.min(colWidth - 20, neededColPillW));
    const colHeight = computeConceptCardHeight(colDesc, colWidth, true);

    return {
      colId,
      colColor,
      colTitle,
      colDesc,
      colWidth,
      colHeight,
      colPillW,
      childCards
    };
  });

  const colCount = preparedCols.length;
  const colGap = 56;
  const totalGridWidth =
    preparedCols.reduce((sum, col) => sum + col.colWidth, 0) + (colCount - 1) * colGap;
  let currentX = Math.max(80, (1500 - totalGridWidth) / 2);

  preparedCols.forEach((col) => {
    const lvl1Y = 250;

    generatedCards.push({
      id: col.colId,
      parentId: 'root',
      level: 1,
      pillTitle: col.colTitle,
      description: col.colDesc,
      x: currentX + col.colWidth / 2,
      y: lvl1Y,
      width: col.colWidth,
      height: col.colHeight,
      pillWidth: col.colPillW,
      color: col.colColor,
      shadowColor: col.colColor
    });

    let curY = lvl1Y + col.colHeight / 2 + 58;
    col.childCards.forEach((child) => {
      const cardPillW = Math.max(140, Math.min(col.colWidth - 18, child.pillW));

      generatedCards.push({
        id: child.id,
        parentId: col.colId,
        level: 2,
        pillTitle: child.title,
        description: child.desc,
        x: currentX + col.colWidth / 2,
        y: curY + child.cardH / 2,
        width: col.colWidth,
        height: child.cardH,
        pillWidth: cardPillW,
        color: col.colColor,
        shadowColor: col.colColor
      });
      curY += child.cardH + 38;
    });

    currentX += col.colWidth + colGap;
  });

  return {
    id: 'ai-dataset',
    name: rootTitle,
    badge: 'Généré par IA',
    rootTitle,
    rootColor: '#EA580C',
    cards: generatedCards
  };
}

export default function CarteMentaleConceptuelle({ data, title }: { data?: any; title?: string }) {
  const dynamicDataset = useMemo(() => buildConceptMapDataset(data, title), [data, title]);

  const [dataset, setDataset] = useState<ConceptMapDataset | null>(dynamicDataset);
  const [zoom, setZoom] = useState(0.75);
  const [pan, setPan] = useState({ x: 40, y: 30 });
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [editingCardId, setEditingCardId] = useState<string | null>(null);
  const [editPill, setEditPill] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isDarkCanvas, setIsDarkCanvas] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      return window.localStorage.getItem(THEME_STORAGE_KEY) !== 'light';
    }
    return true;
  });
  const [viewMode, setViewMode] = useState<'canvas' | 'columns'>('canvas');
  const [showPaletteMenu, setShowPaletteMenu] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const [collapsedParents, setCollapsedParents] = useState<Record<string, boolean>>({});
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isExportingPng, setIsExportingPng] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const pendingFocusCardIdRef = useRef<string | null>(null);
  const hasUserInteractedRef = useRef(false);
  const isDraggingCanvasRef = useRef(false);
  const isDraggingCardRef = useRef(false);
  const draggedCardIdRef = useRef<string | null>(null);
  const dragStartPosRef = useRef({ x: 0, y: 0 });
  const initialPanRef = useRef({ x: 0, y: 0 });
  const initialCardsStateRef = useRef<ConceptCard[]>([]);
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
    setDataset(dynamicDataset ? JSON.parse(JSON.stringify(dynamicDataset)) : null);
    setCollapsedParents({});
    setSelectedCardId(null);
    setSearchQuery('');
    setShowSearch(false);
  }, [dynamicDataset]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const cards = dataset?.cards || [];

  const childrenMap = useMemo(() => {
    const map = new Map<string, ConceptCard[]>();
    cards.forEach((c) => {
      const arr = map.get(c.parentId || 'root') || [];
      arr.push(c);
      map.set(c.parentId || 'root', arr);
    });
    return map;
  }, [cards]);

  const cardMap = useMemo(() => {
    const map = new Map<string, ConceptCard>();
    cards.forEach((c) => map.set(c.id, c));
    return map;
  }, [cards]);

  const rootBox = useMemo(() => {
    const level1Cards = childrenMap.get('root') || [];
    const minX = level1Cards.length > 0 ? Math.min(...level1Cards.map((c) => c.x)) : 400;
    const maxX = level1Cards.length > 0 ? Math.max(...level1Cards.map((c) => c.x)) : 1000;
    const centerX = (minX + maxX) / 2;

    const titleText = (dataset?.rootTitle || '').trim();
    const titleLen = titleText.length;

    let rootW: number;
    let rootH: number;

    if (titleLen <= 22) {
      rootW = Math.max(320, Math.round(titleLen * 14 + 64));
      rootH = 68;
    } else if (titleLen <= 42) {
      rootW = Math.max(400, Math.min(700, Math.round(titleLen * 13.5 + 76)));
      rootH = 74;
    } else {
      rootW = Math.max(480, Math.min(780, Math.round(Math.ceil(titleLen / 2) * 14.5 + 84)));
      rootH = 92;
    }

    return {
      x: centerX,
      y: 65,
      width: rootW,
      height: rootH
    };
  }, [childrenMap, dataset?.rootTitle]);

  const isCardVisible = useCallback(
    (card: ConceptCard): boolean => {
      if (card.level === 1) return true;
      if (card.parentId && collapsedParents[card.parentId]) return false;
      return true;
    },
    [collapsedParents]
  );

  const matchedCardIds = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return cards
      .filter(
        (c) =>
          c.pillTitle.toLowerCase().includes(q) || (c.description || '').toLowerCase().includes(q)
      )
      .map((c) => c.id);
  }, [cards, searchQuery]);

  const matchedSet = useMemo(() => new Set(matchedCardIds), [matchedCardIds]);

  const focusCard = useCallback(
    (cardId: string) => {
      const target = cardMap.get(cardId);
      if (!target) return;
      if (target.parentId && collapsedParents[target.parentId]) {
        setCollapsedParents((prev) => ({ ...prev, [target.parentId!]: false }));
      }
      setSelectedCardId(cardId);
      if (!containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const targetZoom = Math.max(zoom, rect.width < 640 ? 0.62 : 0.82);
      hasUserInteractedRef.current = true;
      setZoom(targetZoom);
      setPan({
        x: rect.width / 2 - target.x * targetZoom,
        y: rect.height / 2 - target.y * targetZoom + 20
      });
    },
    [cardMap, collapsedParents, zoom]
  );

  useEffect(() => {
    if (matchedCardIds.length > 0) {
      setActiveMatchIdx(0);
      if (viewMode === 'canvas') {
        focusCard(matchedCardIds[0]);
      }
    }
  }, [searchQuery]);

  const cycleMatch = useCallback(
    (dir: 1 | -1) => {
      if (matchedCardIds.length === 0) return;
      const next = (activeMatchIdx + dir + matchedCardIds.length) % matchedCardIds.length;
      setActiveMatchIdx(next);
      focusCard(matchedCardIds[next]);
    },
    [matchedCardIds, activeMatchIdx, focusCard]
  );

  const calculateBounds = useCallback(() => {
    const visibleCards = cards.filter(isCardVisible);
    if (visibleCards.length === 0) {
      return { minX: 0, maxX: 1200, minY: 0, maxY: 700, width: 1200, height: 700 };
    }
    let minX = rootBox.x - rootBox.width / 2;
    let maxX = rootBox.x + rootBox.width / 2;
    let minY = rootBox.y - rootBox.height / 2;
    let maxY = rootBox.y + rootBox.height / 2;

    visibleCards.forEach((c) => {
      minX = Math.min(minX, c.x - c.width / 2 - 20);
      maxX = Math.max(maxX, c.x + c.width / 2 + 25);
      minY = Math.min(minY, c.y - c.height / 2 - 30);
      maxY = Math.max(maxY, c.y + c.height / 2 + 30);
    });

    return {
      minX,
      maxX,
      minY,
      maxY,
      width: Math.max(maxX - minX, 600),
      height: Math.max(maxY - minY, 500)
    };
  }, [cards, rootBox, isCardVisible]);

  const fitToScreen = useCallback(
    (force = false) => {
      if (!containerRef.current || cards.length === 0) return;
      if (!force && hasUserInteractedRef.current) return;
      if (force) {
        hasUserInteractedRef.current = false;
      }
      const rect = containerRef.current.getBoundingClientRect();
      const containerW = rect.width || window.innerWidth;
      const containerH = rect.height || window.innerHeight - 64;
      if (containerW <= 10 || containerH <= 10) return;

      const bounds = calculateBounds();
      const padX = containerW < 640 ? 20 : 48;
      const padY = containerW < 640 ? 48 : 64;

      const scaleX = (containerW - padX * 2) / bounds.width;
      const scaleY = (containerH - padY * 2) / bounds.height;
      const idealZoom = Math.min(scaleX, scaleY);
      const minReadableZoom = containerW < 640 ? 0.42 : 0.52;
      const newZoom = Math.min(Math.max(idealZoom, minReadableZoom), 1.15);

      const centerX = idealZoom < minReadableZoom ? rootBox.x : (bounds.minX + bounds.maxX) / 2;
      const centerY = idealZoom < minReadableZoom ? rootBox.y + 150 : (bounds.minY + bounds.maxY) / 2;

      setZoom(newZoom);
      setPan({
        x: containerW / 2 - centerX * newZoom,
        y: containerH / 2 - centerY * newZoom + 18
      });
    },
    [calculateBounds, cards.length, rootBox]
  );

  useEffect(() => {
    if (viewMode !== 'canvas' || !dynamicDataset) return;
    if (pendingFocusCardIdRef.current) {
      const targetId = pendingFocusCardIdRef.current;
      pendingFocusCardIdRef.current = null;
      const tFocus = setTimeout(() => focusCard(targetId), 50);
      return () => clearTimeout(tFocus);
    }
    fitToScreen(true);
    const t = setTimeout(() => {
      if (!hasUserInteractedRef.current) {
        fitToScreen(true);
      }
    }, 120);
    return () => clearTimeout(t);
  }, [dynamicDataset, viewMode]);

  const handleZoom = (delta: number) => {
    hasUserInteractedRef.current = true;
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const centerX = rect.width / 2;
    const centerY = rect.height / 2;

    const nextZoom = Math.min(Math.max(zoom + delta, 0.15), 3.5);
    setZoom(nextZoom);
    setPan({
      x: centerX - (centerX - pan.x) * (nextZoom / zoom),
      y: centerY - (centerY - pan.y) * (nextZoom / zoom)
    });
  };

  // Réinitialise proprement sur la vraie carte IA (JAMAIS un modèle statique en dur !)
  const handleReset = () => {
    if (!dynamicDataset) return;
    hasUserInteractedRef.current = false;
    setDataset(JSON.parse(JSON.stringify(dynamicDataset)));
    setCollapsedParents({});
    setSelectedCardId(null);
    setTimeout(() => fitToScreen(true), 40);
  };

  const hasCollapsedAny = Object.values(collapsedParents).some(Boolean);

  const handleCollapseAll = () => {
    const next: Record<string, boolean> = {};
    cards.forEach((c) => {
      if (c.level === 1 && (childrenMap.get(c.id) || []).length > 0) {
        next[c.id] = true;
      }
    });
    setCollapsedParents(next);
    setTimeout(() => fitToScreen(true), 40);
  };

  const handleExpandAll = () => {
    setCollapsedParents({});
    setTimeout(() => fitToScreen(true), 40);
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

    setZoom(nextZoom);
    setPan({
      x: mouseX - (mouseX - pan.x) * (nextZoom / zoom),
      y: mouseY - (mouseY - pan.y) * (nextZoom / zoom)
    });
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (editingCardId || viewMode !== 'canvas') return;
    setShowPaletteMenu(false);
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointersRef.current.size === 2) {
      hasUserInteractedRef.current = true;
      isDraggingCanvasRef.current = false;
      isDraggingCardRef.current = false;
      const pts = Array.from(activePointersRef.current.values());
      initialPinchDistRef.current = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      initialPinchZoomRef.current = zoom;
      return;
    }

    if (!isDraggingCardRef.current) {
      hasUserInteractedRef.current = true;
      isDraggingCanvasRef.current = true;
      dragStartPosRef.current = { x: e.clientX, y: e.clientY };
      initialPanRef.current = { ...pan };
    }
  };

  const handleCardPointerDown = (cardId: string, e: React.PointerEvent) => {
    e.stopPropagation();
    setShowPaletteMenu(false);
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointersRef.current.size === 1) {
      isDraggingCardRef.current = true;
      isDraggingCanvasRef.current = false;
      draggedCardIdRef.current = cardId;
      dragStartPosRef.current = { x: e.clientX, y: e.clientY };
      initialCardsStateRef.current = [...cards];
      setSelectedCardId(cardId);
    }
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointersRef.current.size === 2 && initialPinchDistRef.current) {
      const pts = Array.from(activePointersRef.current.values());
      const currentDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const ratio = currentDist / initialPinchDistRef.current;
      const nextZoom = Math.min(Math.max(initialPinchZoomRef.current * ratio, 0.18), 2.5);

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
      setPan({
        x: initialPanRef.current.x + (e.clientX - dragStartPosRef.current.x),
        y: initialPanRef.current.y + (e.clientY - dragStartPosRef.current.y)
      });
      return;
    }

    if (isDraggingCardRef.current && draggedCardIdRef.current) {
      const dx = (e.clientX - dragStartPosRef.current.x) / zoom;
      const dy = (e.clientY - dragStartPosRef.current.y) / zoom;
      const targetId = draggedCardIdRef.current;
      const initial = initialCardsStateRef.current.find((c) => c.id === targetId);
      if (!initial) return;

      setDataset((prev) =>
        prev
          ? {
              ...prev,
              cards: prev.cards.map((c) =>
                c.id === targetId
                  ? { ...c, x: Math.round(initial.x + dx), y: Math.round(initial.y + dy) }
                  : c
              )
            }
          : prev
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
      isDraggingCardRef.current = false;
      draggedCardIdRef.current = null;
    }
  };

  const startEditingCard = (card: ConceptCard) => {
    setEditingCardId(card.id);
    setEditPill(card.pillTitle);
    setEditDesc(card.description);
  };

  const saveEditingCard = () => {
    if (editingCardId && editPill.trim()) {
      setDataset((prev) =>
        prev
          ? {
              ...prev,
              cards: prev.cards.map((c) => {
                if (c.id === editingCardId) {
                  const newDesc = editDesc.trim();
                  const newHeight = computeConceptCardHeight(newDesc, c.width, c.level === 1);
                  return {
                    ...c,
                    pillTitle: editPill.trim().toUpperCase(),
                    description: newDesc,
                    height: Math.max(c.height, newHeight),
                    pillWidth: Math.min(c.width - 16, Math.max(editPill.trim().length * 9.5 + 42, 150))
                  };
                }
                return c;
              })
            }
          : prev
      );
    }
    setEditingCardId(null);
  };

  const handleAddCard = (parentCard: ConceptCard) => {
    const newId = `card-custom-${Date.now()}`;
    const parentId = parentCard.level === 1 ? parentCard.id : parentCard.parentId || parentCard.id;
    const parentRef = cardMap.get(parentId) || parentCard;
    const siblings = cards.filter((c) => c.parentId === parentRef.id);
    const lowestY =
      siblings.length > 0
        ? Math.max(...siblings.map((s) => s.y + s.height / 2))
        : parentRef.y + parentRef.height / 2;

    const newCard: ConceptCard = {
      id: newId,
      parentId: parentRef.id,
      level: 2,
      pillTitle: 'NOUVEAU BLOC',
      description: 'Cliquez sur Modifier pour personnaliser ce concept.',
      x: parentRef.x,
      y: lowestY + 115,
      width: parentRef.width,
      height: 150,
      pillWidth: Math.min(parentRef.width - 20, 175),
      color: parentRef.color,
      shadowColor: parentRef.shadowColor || parentRef.color
    };

    setDataset((prev) => (prev ? { ...prev, cards: [...prev.cards, newCard] } : prev));
    setCollapsedParents((prev) => ({ ...prev, [parentRef.id]: false }));
    setSelectedCardId(newId);
    startEditingCard(newCard);
  };

  const handleDeleteCard = (cardId: string) => {
    setDataset((prev) => {
      if (!prev) return prev;
      const toDelete = new Set<string>([cardId]);
      prev.cards.forEach((c) => {
        if (c.parentId === cardId) toDelete.add(c.id);
      });
      return {
        ...prev,
        cards: prev.cards.filter((c) => !toDelete.has(c.id))
      };
    });
    setSelectedCardId(null);
  };

  const toggleCollapse = (cardId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setCollapsedParents((prev) => ({
      ...prev,
      [cardId]: !prev[cardId]
    }));
  };

  const applyPalette = (colors: string[]) => {
    setDataset((prev) => {
      if (!prev) return prev;
      const level1Cards = prev.cards.filter((c) => c.level === 1);
      const colorMap: Record<string, string> = {};
      level1Cards.forEach((c, i) => {
        colorMap[c.id] = colors[i % colors.length];
      });
      return {
        ...prev,
        cards: prev.cards.map((c) => {
          const targetColor =
            c.level === 1 ? colorMap[c.id] : c.parentId ? colorMap[c.parentId] : undefined;
          return targetColor ? { ...c, color: targetColor, shadowColor: targetColor } : c;
        })
      };
    });
    setShowPaletteMenu(false);
  };

  const handleExportPDF = async () => {
    if (isExportingPdf || !dataset) return;
    try {
      setIsExportingPdf(true);
      if (viewMode !== 'canvas') setViewMode('canvas');
      await new Promise((r) => setTimeout(r, 80));
      await exportSvgToPdf('concept-map-svg-stage', dataset.rootTitle || title || 'Carte_Conceptuelle', {
        bounds: calculateBounds(),
        isDarkCanvas,
        preserveDarkBackground: isDarkCanvas
      });
    } catch (err) {
      console.error('Erreur export PDF carte conceptuelle:', err);
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleExportPNG = async () => {
    if (isExportingPng || !dataset) return;
    try {
      setIsExportingPng(true);
      if (viewMode !== 'canvas') setViewMode('canvas');
      await new Promise((r) => setTimeout(r, 80));
      await exportSvgToPng('concept-map-svg-stage', dataset.rootTitle || title || 'Carte_Conceptuelle', {
        bounds: calculateBounds(),
        isDarkCanvas,
        preserveDarkBackground: isDarkCanvas
      });
    } catch (err) {
      console.error('Erreur export PNG carte conceptuelle:', err);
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

  const selectedCard = selectedCardId ? cardMap.get(selectedCardId) : null;
  const level1Pillars = useMemo(() => cards.filter((c) => c.level === 1), [cards]);

  // États génération / vide
  if (!dataset || cards.length === 0) {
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
            <h3 className="text-lg font-bold text-white">Architecture de la carte conceptuelle...</h3>
            <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
              L'agent IA organise les piliers thématiques et relie les concepts clés de votre cours.
            </p>
          </div>
        </div>
      );
    }

    return (
      <div className="w-full h-full min-h-[420px] bg-[#0B0F1A] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-3xl bg-[#141824] border border-slate-700/80 p-8 text-center space-y-4 shadow-xl">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-slate-800 border border-slate-700 text-orange-400 flex items-center justify-center">
            <LayoutGrid className="w-7 h-7" />
          </div>
          <h3 className="text-lg font-bold text-white">Carte conceptuelle non disponible</h3>
          <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
            Cette création n'a pas encore été générée pour votre document.
          </p>
          <button
            type="button"
            onClick={() => {
              window.dispatchEvent(
                new CustomEvent('trigger-creation-generate', { detail: { type: 'carte-mentale-2' } })
              );
            }}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-sm font-semibold transition-all active:scale-95 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Générer la carte conceptuelle</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      id="module-carte-mentale-conceptuelle"
      ref={containerRef}
      className={`relative w-full overflow-hidden select-none font-sans transition-colors duration-200 ${
        isDarkCanvas ? 'bg-[#0B0F1A]' : 'bg-[#F8FAFC]'
      } ${isFullscreen ? 'h-screen' : 'h-[calc(100vh-64px)] min-h-[560px]'}`}
      style={{
        touchAction: viewMode === 'canvas' ? 'none' : 'auto',
        backgroundImage:
          viewMode === 'canvas'
            ? isDarkCanvas
              ? 'radial-gradient(rgba(148,163,184,0.22) 1.2px, transparent 1.2px)'
              : 'radial-gradient(rgba(100,116,139,0.22) 1.2px, transparent 1.2px)'
            : undefined,
        backgroundSize: '24px 24px'
      }}
      onWheel={viewMode === 'canvas' ? handleWheel : undefined}
      onPointerDown={viewMode === 'canvas' ? handlePointerDown : undefined}
      onPointerMove={viewMode === 'canvas' ? handlePointerMove : undefined}
      onPointerUp={viewMode === 'canvas' ? handlePointerUp : undefined}
      onPointerCancel={viewMode === 'canvas' ? handlePointerUp : undefined}
    >
      {/* BARRE D'OUTILS SUPÉRIEURE */}
      <div
        id="concept-map-top-controls-wrapper"
        onPointerDown={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        className="absolute top-2.5 sm:top-3 left-1/2 -translate-x-1/2 z-40 flex flex-col items-center gap-1.5 pointer-events-auto max-w-[96%]"
      >
        <div
          id="concept-map-toolbar-actions"
          className={`flex items-center gap-0.5 sm:gap-1 px-2 py-1 sm:px-2.5 sm:py-1.5 rounded-xl border shadow-xl overflow-x-auto max-w-full ${
            isDarkCanvas
              ? 'bg-[#151B2B]/95 border-slate-700/90 text-slate-100'
              : 'bg-white/98 border-slate-300 text-slate-800'
          }`}
        >
          {/* Switch Schéma / Colonnes */}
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
              title="Vue Schéma conceptuel"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Schéma</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('columns')}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-bold transition-all cursor-pointer ${
                viewMode === 'columns'
                  ? 'bg-orange-500 text-white'
                  : isDarkCanvas
                  ? 'text-slate-400 hover:text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
              title="Vue Colonnes lisibles (idéal mobile)"
            >
              <ListTree className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Colonnes</span>
            </button>
          </div>

          {viewMode === 'canvas' && (
            <>
              <button
                id="btn-cm-zoom-out"
                type="button"
                onClick={() => handleZoom(-0.15)}
                className={`p-1.5 rounded-lg transition-colors active:scale-95 cursor-pointer ${
                  isDarkCanvas ? 'hover:bg-slate-800 text-slate-200' : 'hover:bg-slate-100 text-slate-800'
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
                id="btn-cm-zoom-in"
                type="button"
                onClick={() => handleZoom(0.15)}
                className={`p-1.5 rounded-lg transition-colors active:scale-95 cursor-pointer ${
                  isDarkCanvas ? 'hover:bg-slate-800 text-slate-200' : 'hover:bg-slate-100 text-slate-800'
                }`}
                title="Zoom avant"
              >
                <ZoomIn className="w-4 h-4" />
              </button>

              <div className={`h-4 w-px mx-0.5 ${isDarkCanvas ? 'bg-slate-700' : 'bg-slate-200'}`} />

              <button
                id="btn-cm-fit"
                type="button"
                onClick={() => fitToScreen(true)}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-semibold transition-colors active:scale-95 cursor-pointer ${
                  isDarkCanvas ? 'hover:bg-slate-800 text-slate-100' : 'hover:bg-slate-100 text-slate-800'
                }`}
                title="Recentrer et adapter la carte"
              >
                <Crosshair className="w-3.5 h-3.5 text-orange-400" />
                <span className="hidden sm:inline">Ajuster</span>
              </button>

              <button
                id="btn-cm-reset"
                type="button"
                onClick={handleReset}
                className={`p-1.5 rounded-lg transition-colors active:scale-95 cursor-pointer ${
                  isDarkCanvas ? 'hover:bg-slate-800 text-slate-200' : 'hover:bg-slate-100 text-slate-800'
                }`}
                title="Restaurer la disposition générée"
              >
                <RotateCcw className="w-4 h-4" />
              </button>

              <button
                id="btn-cm-expand"
                type="button"
                onClick={hasCollapsedAny ? handleExpandAll : handleCollapseAll}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-semibold transition-colors active:scale-95 cursor-pointer ${
                  hasCollapsedAny
                    ? 'bg-orange-500/20 text-orange-300 border border-orange-500/40'
                    : isDarkCanvas
                    ? 'hover:bg-slate-800 text-slate-200'
                    : 'hover:bg-slate-100 text-slate-700'
                }`}
                title={hasCollapsedAny ? 'Déplier toutes les colonnes' : 'Replier les détails'}
              >
                {hasCollapsedAny ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                <span className="hidden lg:inline">{hasCollapsedAny ? 'Déplier' : 'Replier'}</span>
              </button>
            </>
          )}

          <div className={`h-4 w-px mx-0.5 ${isDarkCanvas ? 'bg-slate-700' : 'bg-slate-200'}`} />

          {/* Recherche */}
          <button
            type="button"
            onClick={() => setShowSearch((s) => !s)}
            className={`p-1.5 rounded-lg transition-colors active:scale-95 cursor-pointer ${
              showSearch || searchQuery
                ? 'bg-orange-500/20 text-orange-300 border border-orange-500/40'
                : isDarkCanvas
                ? 'hover:bg-slate-800 text-slate-200'
                : 'hover:bg-slate-100 text-slate-800'
            }`}
            title="Rechercher un concept"
          >
            <Search className="w-4 h-4" />
          </button>

          {/* Palette de couleurs */}
          <button
            type="button"
            onClick={() => setShowPaletteMenu((s) => !s)}
            className={`p-1.5 rounded-lg transition-colors active:scale-95 cursor-pointer ${
              showPaletteMenu
                ? 'bg-orange-500/20 text-orange-300 border border-orange-500/40'
                : isDarkCanvas
                ? 'hover:bg-slate-800 text-slate-200'
                : 'hover:bg-slate-100 text-slate-800'
            }`}
            title="Changer la palette de couleurs des piliers"
          >
            <Palette className="w-4 h-4" />
          </button>

          {/* Thème Sombre / Clair */}
          <button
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

          {/* Export PNG */}
          <button
            id="btn-cm-export-png"
            type="button"
            onClick={handleExportPNG}
            disabled={isExportingPng}
            className={`p-1.5 rounded-lg disabled:opacity-50 transition-colors active:scale-95 cursor-pointer ${
              isDarkCanvas ? 'hover:bg-slate-800 text-slate-200' : 'hover:bg-slate-100 text-slate-800'
            }`}
            title="Télécharger en image PNG HD"
          >
            {isExportingPng ? (
              <Loader2 className="w-4 h-4 animate-spin text-orange-400" />
            ) : (
              <ImageIcon className="w-4 h-4" />
            )}
          </button>

          {/* Export PDF */}
          <button
            id="btn-cm-export"
            type="button"
            onClick={handleExportPDF}
            disabled={isExportingPdf}
            className={`p-1.5 rounded-lg disabled:opacity-50 transition-colors active:scale-95 cursor-pointer ${
              isDarkCanvas ? 'hover:bg-slate-800 text-slate-200' : 'hover:bg-slate-100 text-slate-800'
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
            id="btn-cm-fullscreen"
            type="button"
            onClick={toggleFullscreen}
            className={`p-1.5 rounded-lg transition-colors active:scale-95 cursor-pointer ${
              isDarkCanvas ? 'hover:bg-slate-800 text-slate-200' : 'hover:bg-slate-100 text-slate-800'
            }`}
            title={isFullscreen ? 'Quitter plein écran' : 'Plein écran'}
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>

          {selectedCard && viewMode === 'canvas' && (
            <>
              <div className={`h-4 w-px mx-0.5 ${isDarkCanvas ? 'bg-slate-700' : 'bg-slate-200'}`} />
              <button
                id="btn-card-delete"
                type="button"
                onClick={() => handleDeleteCard(selectedCard.id)}
                className="p-1.5 rounded-lg hover:bg-rose-500/15 text-rose-500 transition-colors active:scale-95 cursor-pointer"
                title="Supprimer ce bloc"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </>
          )}
        </div>

        {/* Menu Palettes */}
        {showPaletteMenu && (
          <div
            className={`flex flex-wrap items-center gap-2 px-3 py-2 rounded-xl border shadow-xl ${
              isDarkCanvas
                ? 'bg-[#151B2B]/98 border-slate-700 text-slate-100'
                : 'bg-white/98 border-slate-300 text-slate-900'
            }`}
          >
            {PRESET_PALETTES.map((pal) => (
              <button
                key={pal.name}
                type="button"
                onClick={() => applyPalette(pal.colors)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold transition-all cursor-pointer ${
                  isDarkCanvas
                    ? 'bg-[#0B0F1A] border-slate-700 hover:border-orange-400 text-slate-200'
                    : 'bg-slate-50 border-slate-200 hover:border-slate-400 text-slate-800'
                }`}
              >
                <span className="flex items-center -space-x-1">
                  {pal.colors.slice(0, 3).map((hex) => (
                    <span
                      key={hex}
                      className="w-3 h-3 rounded-full border border-white/60"
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </span>
                <span>{pal.name}</span>
              </button>
            ))}
          </div>
        )}

        {/* Barre de recherche */}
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
              placeholder="Rechercher un concept ou détail..."
              autoFocus
              className={`bg-transparent text-xs font-medium outline-none w-44 sm:w-60 ${
                isDarkCanvas ? 'text-white placeholder:text-slate-500' : 'text-slate-900 placeholder:text-slate-400'
              }`}
            />
            {searchQuery.trim() && (
              <span className="text-[11px] font-mono font-bold text-orange-400 px-1 shrink-0">
                {matchedCardIds.length > 0 ? `${activeMatchIdx + 1}/${matchedCardIds.length}` : '0'}
              </span>
            )}
            {matchedCardIds.length > 1 && viewMode === 'canvas' && (
              <>
                <button
                  type="button"
                  onClick={() => cycleMatch(-1)}
                  className="p-0.5 rounded hover:bg-slate-700/40 cursor-pointer"
                >
                  <ChevronUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => cycleMatch(1)}
                  className="p-0.5 rounded hover:bg-slate-700/40 cursor-pointer"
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

        {/* Barre contextuelle de la carte sélectionnée */}
        {selectedCard && viewMode === 'canvas' && (
          <div
            id="concept-map-selected-card-bar"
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
              <span className="w-3.5 h-3.5 rounded-full shrink-0" style={{ backgroundColor: selectedCard.color }} />
              <span className="text-xs sm:text-sm font-extrabold max-w-[140px] sm:max-w-[200px] truncate">
                {selectedCard.pillTitle}
              </span>
            </div>

            <button
              id="btn-card-edit"
              type="button"
              onClick={() => startEditingCard(selectedCard)}
              className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold rounded-lg transition-colors shrink-0 active:scale-95 cursor-pointer ${
                isDarkCanvas
                  ? 'bg-slate-800 hover:bg-slate-700 text-slate-100'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-900'
              }`}
            >
              <Edit2 className="w-3.5 h-3.5" />
              <span>Modifier</span>
            </button>

            <button
              id="btn-card-add"
              type="button"
              onClick={() => handleAddCard(selectedCard)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold rounded-lg bg-orange-500 text-white hover:bg-orange-600 transition-colors shrink-0 active:scale-95 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Ajouter</span>
            </button>

            <button
              id="btn-card-close"
              type="button"
              onClick={() => setSelectedCardId(null)}
              className={`p-1 rounded-lg transition-colors shrink-0 cursor-pointer ${
                isDarkCanvas
                  ? 'hover:bg-slate-800 text-slate-400 hover:text-white'
                  : 'hover:bg-slate-100 text-slate-400 hover:text-slate-700'
              }`}
              title="Fermer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Modale d'édition */}
      {editingCardId && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            className={`rounded-2xl border p-5 shadow-2xl max-w-md w-full space-y-4 ${
              isDarkCanvas
                ? 'bg-[#151B2B] border-slate-700 text-slate-100'
                : 'bg-white border-slate-300 text-slate-900'
            }`}
          >
            <div
              className={`flex items-center justify-between border-b pb-2 ${
                isDarkCanvas ? 'border-slate-700' : 'border-slate-200'
              }`}
            >
              <h4 className="text-sm font-extrabold uppercase tracking-wide">Modifier le bloc conceptuel</h4>
              <button
                type="button"
                onClick={() => setEditingCardId(null)}
                className="p-1 text-slate-400 hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-bold opacity-80 mb-1">Titre du badge</label>
              <input
                type="text"
                value={editPill}
                onChange={(e) => setEditPill(e.target.value)}
                className={`w-full p-2.5 rounded-xl border text-sm font-bold uppercase tracking-wider focus:outline-none focus:ring-2 focus:ring-orange-500 ${
                  isDarkCanvas
                    ? 'bg-[#0B0F1A] border-slate-700 text-white'
                    : 'bg-white border-slate-300 text-slate-900'
                }`}
              />
            </div>

            <div>
              <label className="block text-xs font-bold opacity-80 mb-1">Description / Formules</label>
              <textarea
                value={editDesc}
                onChange={(e) => setEditDesc(e.target.value)}
                rows={4}
                className={`w-full p-2.5 rounded-xl border text-sm font-medium focus:outline-none focus:ring-2 focus:ring-orange-500 resize-none leading-relaxed ${
                  isDarkCanvas
                    ? 'bg-[#0B0F1A] border-slate-700 text-white'
                    : 'bg-white border-slate-300 text-slate-900'
                }`}
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingCardId(null)}
                className={`px-3.5 py-1.5 rounded-xl border text-xs font-bold cursor-pointer ${
                  isDarkCanvas
                    ? 'border-slate-700 text-slate-300 hover:bg-slate-800'
                    : 'border-slate-300 text-slate-700 hover:bg-slate-50'
                }`}
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={saveEditingCard}
                className="inline-flex items-center gap-1 px-4 py-1.5 rounded-xl bg-orange-500 text-white text-xs font-bold hover:bg-orange-600 shadow-md cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Enregistrer</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* VUE COLONNES LISIBLES (IDÉALE MOBILE & RÉVISION RAPIDE) */}
      {viewMode === 'columns' ? (
        <div className="w-full h-full overflow-y-auto pt-20 pb-12 px-4 sm:px-6 select-text">
          <div className="max-w-6xl mx-auto space-y-6">
            <div
              className={`rounded-2xl p-5 border text-center shadow-lg ${
                isDarkCanvas
                  ? 'bg-gradient-to-r from-orange-600/20 via-[#151C2C] to-orange-600/20 border-orange-500/40 text-white'
                  : 'bg-white border-orange-300 text-slate-900'
              }`}
            >
              <div className="text-[11px] font-bold uppercase tracking-wider text-orange-400 mb-1">
                Carte Conceptuelle • {level1Pillars.length} Piliers
              </div>
              <h2 className="text-lg sm:text-2xl font-black tracking-tight">{dataset.rootTitle}</h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {level1Pillars.map((pillar) => {
                const subCards = childrenMap.get(pillar.id) || [];
                const pillarMatched = matchedSet.has(pillar.id);

                return (
                  <div
                    key={pillar.id}
                    className={`rounded-2xl border p-4 sm:p-5 space-y-4 shadow-md ${
                      isDarkCanvas
                        ? 'bg-[#141824] border-slate-700/80 text-slate-100'
                        : 'bg-white border-slate-200 text-slate-900'
                    }`}
                    style={{ borderTop: `4px solid ${pillar.color}` }}
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <span
                          className="inline-block px-3 py-1 rounded-full text-xs font-extrabold uppercase tracking-wider text-white"
                          style={{ backgroundColor: pillar.color }}
                        >
                          {pillar.pillTitle}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            pendingFocusCardIdRef.current = pillar.id;
                            setViewMode('canvas');
                          }}
                          className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-1 rounded-md border cursor-pointer transition-colors ${
                            isDarkCanvas
                              ? 'bg-slate-800/80 border-slate-700 hover:bg-slate-700 text-slate-200'
                              : 'bg-slate-50 border-slate-200 hover:bg-slate-100 text-slate-700'
                          }`}
                          title="Localiser ce pilier sur le schéma"
                        >
                          <Crosshair className="w-3 h-3 text-orange-400" />
                          <span>Schéma</span>
                        </button>
                      </div>
                      <div
                        className={`text-xs sm:text-sm leading-relaxed rounded-xl p-3 border ${
                          pillarMatched
                            ? 'border-amber-400 bg-amber-500/15'
                            : isDarkCanvas
                            ? 'border-slate-700/60 bg-[#1B2131] text-slate-300'
                            : 'border-slate-100 bg-slate-50 text-slate-700'
                        }`}
                      >
                        <MathText text={pillar.description} />
                      </div>
                    </div>

                    {subCards.length > 0 && (
                      <div className="space-y-3 pt-1">
                        {subCards.map((sc) => {
                          const isHit = matchedSet.has(sc.id);
                          return (
                            <div
                              key={sc.id}
                              className={`rounded-xl p-3.5 border space-y-1.5 transition-all ${
                                isHit
                                  ? 'border-amber-400 bg-amber-500/15'
                                  : isDarkCanvas
                                  ? 'bg-[#1B2131] border-slate-700/70 text-slate-100'
                                  : 'bg-slate-50/70 border-slate-200 text-slate-900'
                              }`}
                              style={{ borderLeft: `3px solid ${sc.color}` }}
                            >
                              <div className="font-extrabold text-xs uppercase tracking-wide" style={{ color: isDarkCanvas ? '#F8FAFC' : sc.color }}>
                                {sc.pillTitle}
                              </div>
                              <div className={`text-xs sm:text-sm leading-relaxed whitespace-pre-line ${isDarkCanvas ? 'text-slate-300' : 'text-slate-700'}`}>
                                <MathText text={sc.description} />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        /* SCÈNE SVG VECTORIELLE HAUTE NETTETÉ */
        <svg
          id="concept-map-svg-stage"
          shapeRendering="geometricPrecision"
          textRendering="geometricPrecision"
          className="w-full h-full block cursor-grab active:cursor-grabbing select-none"
        >
          <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
            {/* Connecteurs orthogonaux */}
            <g
              id="concept-map-connector-lines"
              stroke={isDarkCanvas ? '#64748B' : '#334155'}
              strokeWidth={2.2}
              fill="none"
            >
              {(() => {
                const level1 = cards.filter((c) => c.level === 1);
                if (level1.length === 0) return null;

                const rootBottomY = rootBox.y + rootBox.height / 2;
                const minPillTopY = Math.min(...level1.map((c) => c.y - c.height / 2 - 18));
                const busY = Math.round((rootBottomY + minPillTopY) / 2);
                const minX = Math.min(...level1.map((c) => c.x));
                const maxX = Math.max(...level1.map((c) => c.x));

                return (
                  <g key="root-to-level1">
                    <line x1={rootBox.x} y1={rootBottomY} x2={rootBox.x} y2={busY} />
                    <line x1={minX} y1={busY} x2={maxX} y2={busY} />
                    {level1.map((card) => (
                      <line
                        key={`drop-lvl1-${card.id}`}
                        x1={card.x}
                        y1={busY}
                        x2={card.x}
                        y2={card.y - card.height / 2 - 18}
                        stroke={card.color}
                      />
                    ))}
                  </g>
                );
              })()}

              {cards
                .filter((c) => c.level === 1 && !collapsedParents[c.id])
                .map((parent) => {
                  const children = (childrenMap.get(parent.id) || []).filter(isCardVisible);
                  if (children.length === 0) return null;

                  const parentBottomY = parent.y + parent.height / 2;
                  const sorted = [...children].sort((a, b) => a.y - b.y);
                  const lastChild = sorted[sorted.length - 1];

                  return (
                    <g key={`branch-parent-${parent.id}`} stroke={parent.color} strokeOpacity={0.75}>
                      <line
                        x1={parent.x}
                        y1={parentBottomY}
                        x2={parent.x}
                        y2={lastChild.y - lastChild.height / 2 - 18}
                      />
                    </g>
                  );
                })}
            </g>

            {/* Nœud racine */}
            <g
              id="concept-map-root-box"
              transform={`translate(${rootBox.x}, ${rootBox.y})`}
              className="cursor-pointer"
            >
              <rect
                x={-rootBox.width / 2 + 5}
                y={-rootBox.height / 2 + 5}
                width={rootBox.width}
                height={rootBox.height}
                rx={20}
                fill={dataset.rootColor}
                opacity={isDarkCanvas ? 0.45 : 0.9}
              />
              <rect
                x={-rootBox.width / 2}
                y={-rootBox.height / 2}
                width={rootBox.width}
                height={rootBox.height}
                rx={20}
                fill={isDarkCanvas ? '#C2410C' : '#0F172A'}
                stroke="#FB923C"
                strokeWidth={2.4}
              />
              <foreignObject
                x={-rootBox.width / 2 + 16}
                y={-rootBox.height / 2}
                width={rootBox.width - 32}
                height={rootBox.height}
                data-pill="true"
                className="pointer-events-none select-none"
              >
                <div className="w-full h-full flex items-center justify-center text-center px-2">
                  <span className="font-black text-[16px] sm:text-[18px] tracking-wide text-white leading-snug select-none">
                    {dataset.rootTitle}
                  </span>
                </div>
              </foreignObject>
            </g>

            {/* Cartes conceptuelles Niveau 1 et 2 */}
            <g id="concept-map-cards-group">
              {cards.map((card) => {
                if (!isCardVisible(card)) return null;

                const isSelected = selectedCardId === card.id;
                const isSearchHit = matchedSet.has(card.id);
                const children = childrenMap.get(card.id) || [];
                const hasChildren = children.length > 0;
                const isCollapsed = collapsedParents[card.id];
                const halfW = card.width / 2;
                const halfH = card.height / 2;
                const pillW = Math.min(card.width - 16, Math.max(card.pillWidth, 160));
                const pillHalfW = pillW / 2;
                const pillH = card.pillTitle.length > 26 ? 42 : 34;

                return (
                  <g
                    key={card.id}
                    id={`card-node-${card.id}`}
                    transform={`translate(${card.x}, ${card.y})`}
                    onPointerDown={(e) => handleCardPointerDown(card.id, e)}
                    onDoubleClick={() => startEditingCard(card)}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedCardId(card.id);
                    }}
                    className="cursor-grab active:cursor-grabbing"
                  >
                    {(isSelected || isSearchHit) && (
                      <rect
                        x={-halfW - 6}
                        y={-halfH - pillH / 2 - 6}
                        width={card.width + 12}
                        height={card.height + pillH / 2 + 16}
                        rx={22}
                        fill="none"
                        stroke="#FBBF24"
                        strokeWidth={2.5}
                        strokeDasharray={isSearchHit ? undefined : '6 4'}
                      />
                    )}

                    {/* Accent d'ombre décalée */}
                    <rect
                      x={-halfW + 5}
                      y={-halfH + 5}
                      width={card.width}
                      height={card.height}
                      rx={16}
                      fill={card.color}
                      opacity={isDarkCanvas ? 0.35 : 0.85}
                    />

                    {/* Corps de carte haute netteté */}
                    <rect
                      x={-halfW}
                      y={-halfH}
                      width={card.width}
                      height={card.height}
                      rx={16}
                      fill={isDarkCanvas ? '#151C2C' : '#FFFFFF'}
                      stroke={isSelected || isSearchHit ? '#FBBF24' : card.color}
                      strokeWidth={isSelected || isSearchHit ? 2.8 : 2}
                    />

                    {/* Pilule d'en-tête colorée + texte blanc contrasté */}
                    <rect
                      x={-pillHalfW}
                      y={-halfH - pillH / 2}
                      width={pillW}
                      height={pillH}
                      rx={pillH / 2}
                      fill={card.color}
                      stroke={isDarkCanvas ? '#0B0F1A' : '#1E293B'}
                      strokeWidth={2}
                    />

                    <foreignObject
                      x={-pillHalfW + 8}
                      y={-halfH - pillH / 2}
                      width={pillW - 16}
                      height={pillH}
                      data-pill="true"
                      className="pointer-events-none select-none"
                    >
                      <div className="w-full h-full flex items-center justify-center text-center px-1">
                        <span className="font-extrabold text-[11px] uppercase tracking-wider text-white leading-tight line-clamp-2 select-none">
                          {card.pillTitle}
                        </span>
                      </div>
                    </foreignObject>

                    {/* Corps de texte & formules KaTeX */}
                    <foreignObject
                      x={-halfW + 12}
                      y={-halfH + pillH / 2 + 6}
                      width={card.width - 24}
                      height={card.height - pillH / 2 - 14}
                      className="pointer-events-none select-none"
                      style={{ overflow: 'visible' }}
                    >
                      <div
                        className={`w-full h-full flex ${
                          card.height > 140 || card.description?.includes('•') || card.description?.includes('\n')
                            ? 'items-start pt-1 justify-start text-left'
                            : 'items-center justify-center text-center'
                        } px-1`}
                      >
                        <div
                          className={`w-full text-[12.5px] leading-relaxed font-medium select-none whitespace-pre-line break-words ${
                            isDarkCanvas ? 'text-slate-100' : 'text-slate-800'
                          } ${
                            card.height > 140 || card.description?.includes('•') || card.description?.includes('\n')
                              ? 'text-left'
                              : 'text-center'
                          }`}
                        >
                          <MathText text={card.description} />
                        </div>
                      </div>
                    </foreignObject>

                    {/* Pastille +N / − sur les piliers Niveau 1 */}
                    {hasChildren && card.level === 1 && (
                      <g
                        transform={`translate(0, ${halfH + 4})`}
                        onClick={(e) => toggleCollapse(card.id, e)}
                        className="cursor-pointer"
                      >
                        <rect
                          x={isCollapsed ? -16 : -11}
                          y={-11}
                          width={isCollapsed ? 32 : 22}
                          height={22}
                          rx={11}
                          fill={isCollapsed ? card.color : isDarkCanvas ? '#1E293B' : '#FFFFFF'}
                          stroke={card.color}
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
                          {isCollapsed ? `+${children.length}` : '−'}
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
    </div>
  );
}
