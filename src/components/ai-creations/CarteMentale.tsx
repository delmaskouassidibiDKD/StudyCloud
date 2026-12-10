import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import {
  ZoomIn,
  ZoomOut,
  Maximize2,
  Minimize2,
  RotateCcw,
  Download,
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
  Moon
} from 'lucide-react';
import { exportSvgToPdf } from '../../utils/exportStudyPdf';
import { MathText } from '../MathText';
import { safeJsonParse } from '../../services/api';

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
 * Calcule dynamiquement et intelligemment la largeur et la hauteur optimales
 * d'un rectangle de nœud pour que TOUTES les informations (formules KaTeX complexes,
 * fractions superposées, fractions simples, textes descriptifs longs) s'affichent
 * parfaitement sans jamais être coupées ni serrées.
 */
export function computeNodeDimensions(
  rawText: string,
  level: number = 2,
  isCentral: boolean = false
): { width: number; height: number } {
  const text = (rawText || '').trim();
  if (!text) {
    return {
      width: isCentral ? 260 : (level === 1 ? 210 : 170),
      height: isCentral ? 72 : (level === 1 ? 54 : 48)
    };
  }

  // 1. Nœud central (Sujet principal)
  if (isCentral) {
    const lines = text.split(/\r?\n|\\{2,}(?![a-zA-Z])|\n/);
    const lineCount = lines.length;
    const cleanChars = text
      .replace(/\\+[a-zA-Z]+/g, ' ')
      .replace(/[\{\}\$\_^]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    const maxLineLen = Math.max(...lines.map(l => l.length), cleanChars.length);
    const width = Math.min(540, Math.max(240, Math.round(maxLineLen * 9.8 + 64)));
    const height = Math.max(76, lineCount > 1 ? lineCount * 28 + 42 : 72);
    return { width, height };
  }

  // 2. Analyse précise des formules LaTeX / KaTeX
  const totalFracMatches = text.match(/\\+(?:d?frac)/g) || [];
  const totalFracCount = totalFracMatches.length;
  // Détection des fractions multi-étages / imbriquées (ex: \frac{... \frac ...} ou dénominateur complexe avec fraction)
  const nestedFracMatches = text.match(/\\+(?:d?frac)\s*\{[^{}]*\\+(?:d?frac)/g) || [];
  const nestedFracCount = nestedFracMatches.length;
  const sqrtMatches = text.match(/\\+sqrt/g) || [];
  const sqrtCount = sqrtMatches.length;
  const bigMathMatches = text.match(/\\+(?:sum|int|prod|oint|bigcap|bigcup|matrix|pmatrix|bmatrix|cases)/g) || [];
  const bigMathCount = bigMathMatches.length;

  // Analyse textuelle (sans les balises et commandes LaTeX pour quantifier la prose réelle)
  const cleanChars = text
    .replace(/\\+[a-zA-Z]+/g, ' ')
    .replace(/[\{\}\$\_^]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Découpage strict selon les retours à la ligne réels (en évitant de découper sur un simple antislash LaTeX !)
  const lines = text.split(/\r?\n|\\{2,}(?![a-zA-Z])|\n/);
  const explicitLineCount = lines.length;

  // Largeur dynamique intelligente : s'adapte pour que les formules développées et les définitions respirent
  let width = 170;
  if (nestedFracCount >= 2 || (nestedFracCount >= 1 && cleanChars.length > 110) || cleanChars.length > 190) {
    // Cas lourd : plusieurs formules d'ordre supérieur ou paragraphes explicatifs détaillés
    width = Math.min(620, Math.max(480, Math.round(cleanChars.length * 6.2 + 250)));
  } else if (nestedFracCount >= 1 || totalFracCount >= 2 || cleanChars.length > 85) {
    // Cas intermédiaire : formule développée ou phrase d'explication de cours
    width = Math.min(540, Math.max(360, Math.round(cleanChars.length * 7.2 + 150)));
  } else if (totalFracCount >= 1 || sqrtCount >= 1 || cleanChars.length > 40) {
    // Cas formule simple ou court descriptif
    width = Math.min(460, Math.max(280, Math.round(cleanChars.length * 8.0 + 80)));
  } else {
    // Nœud court classique
    width = level === 1
      ? Math.min(360, Math.max(180, Math.round(cleanChars.length * 8.8 + 48)))
      : Math.min(320, Math.max(150, Math.round(cleanChars.length * 8.4 + 38)));
  }

  // Calcul dynamique de la hauteur selon le volume réel et la hauteur intrinsèque des composants KaTeX
  const innerWidth = width - 32;
  const charsPerLine = Math.max(24, Math.floor(innerWidth / 7.2));
  const estimatedWrappedLines = Math.ceil(cleanChars.length / charsPerLine);
  const lineCount = Math.max(explicitLineCount, estimatedWrappedLines);

  // Hauteur de base des lignes de texte (~22px par ligne)
  const baseTextH = lineCount * 22;

  // Surcoût vertical des fractions imbriquées (chaque étage supplémentaire de fraction nécessite ~48px)
  const extraNestedH = nestedFracCount * 48;
  // Surcoût des fractions simples (~22px en plus du texte de base)
  const simpleFracCount = Math.max(0, totalFracCount - nestedFracCount * 2);
  const extraSimpleFracH = simpleFracCount * 22;
  // Surcoût des racines carrées et symboles mathématiques volumineux
  const extraSqrtH = sqrtCount * 28;
  const extraBigMathH = bigMathCount * 32;

  // Marge de respiration interne (padding haut + bas + marge de sécurité)
  const paddingH = 36;
  const minH = level === 1 ? 54 : 48;

  let calculatedH = baseTextH + extraNestedH + extraSimpleFracH + extraSqrtH + extraBigMathH + paddingH;

  // Planchers de sécurité selon les types de formules pour garantir un affichage 100% net sans coupure
  if (nestedFracCount >= 2) {
    calculatedH = Math.max(calculatedH, 215);
  } else if (nestedFracCount >= 1) {
    calculatedH = Math.max(calculatedH, 140);
  } else if (totalFracCount >= 1 || sqrtCount >= 1) {
    calculatedH = Math.max(calculatedH, 92);
  }

  return { width, height: Math.round(calculatedH) };
}

// Nodes with layout precisely matching Box / Card containers
const RAW_INITIAL_NODES: Omit<MindNode, 'width' | 'height'>[] = [
  // Nœud central dynamique neutre
  {
    id: 'root',
    parentId: null,
    text: 'Sujet Principal',
    x: 1220,
    y: 640,
    color: '#334155',
    side: 'center',
    isCentral: true,
    level: 0
  },
  // Branche 1 (Haut gauche)
  {
    id: 'b_l_0',
    parentId: 'root',
    text: 'Axe 1 : Notions Fondamentales',
    x: 900,
    y: 460,
    color: '#0E5EBA',
    side: 'left',
    level: 1
  },
  {
    id: 'b_l_0_sub_0',
    parentId: 'b_l_0',
    text: 'Définitions et principes clés',
    x: 580,
    y: 425,
    color: '#0E5EBA',
    side: 'left',
    level: 2
  },
  {
    id: 'b_l_0_sub_1',
    parentId: 'b_l_0',
    text: 'Hypothèses d’application',
    x: 580,
    y: 495,
    color: '#0E5EBA',
    side: 'left',
    level: 2
  },
  // Branche 2 (Bas gauche)
  {
    id: 'b_l_1',
    parentId: 'root',
    text: 'Axe 2 : Méthodes & Formules',
    x: 900,
    y: 820,
    color: '#D11928',
    side: 'left',
    level: 1
  },
  {
    id: 'b_l_1_sub_0',
    parentId: 'b_l_1',
    text: 'Équations directrices',
    x: 580,
    y: 785,
    color: '#D11928',
    side: 'left',
    level: 2
  },
  {
    id: 'b_l_1_sub_1',
    parentId: 'b_l_1',
    text: 'Conditions de validité',
    x: 580,
    y: 855,
    color: '#D11928',
    side: 'left',
    level: 2
  },
  // Branche 3 (Haut droite)
  {
    id: 'b_r_0',
    parentId: 'root',
    text: 'Axe 3 : Applications Pratiques',
    x: 1540,
    y: 460,
    color: '#1E8238',
    side: 'right',
    level: 1
  },
  {
    id: 'b_r_0_sub_0',
    parentId: 'b_r_0',
    text: 'Cas d’étude concret',
    x: 1860,
    y: 425,
    color: '#1E8238',
    side: 'right',
    level: 2
  },
  {
    id: 'b_r_0_sub_1',
    parentId: 'b_r_0',
    text: 'Exemple d’application',
    x: 1860,
    y: 495,
    color: '#1E8238',
    side: 'right',
    level: 2
  },
  // Branche 4 (Bas droite)
  {
    id: 'b_r_1',
    parentId: 'root',
    text: 'Axe 4 : Limites & Synthèse',
    x: 1540,
    y: 820,
    color: '#7B1FA2',
    side: 'right',
    level: 1
  },
  {
    id: 'b_r_1_sub_0',
    parentId: 'b_r_1',
    text: 'Pièges fréquents à éviter',
    x: 1860,
    y: 785,
    color: '#7B1FA2',
    side: 'right',
    level: 2
  },
  {
    id: 'b_r_1_sub_1',
    parentId: 'b_r_1',
    text: 'Points à retenir pour examen',
    x: 1860,
    y: 855,
    color: '#7B1FA2',
    side: 'right',
    level: 2
  }
];

const INITIAL_NODES: MindNode[] = RAW_INITIAL_NODES.map((node) => {
  const dims = computeNodeDimensions(node.text, node.level || 2, !!node.isCentral);
  return {
    ...node,
    width: dims.width,
    height: dims.height
  };
});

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

function getInitialView() {
  const winW = typeof window !== 'undefined' && window.innerWidth ? window.innerWidth : 1000;
  const winH = typeof window !== 'undefined' && window.innerHeight ? window.innerHeight - 64 : 700;

  const bounds = calculateMindMapBounds(INITIAL_NODES);
  const padX = winW < 640 ? 16 : 48;
  const padY = winW < 640 ? 24 : 48;

  const scaleX = (winW - padX * 2) / bounds.width;
  const scaleY = (winH - padY * 2) / bounds.height;
  const initialZoom = Math.min(Math.max(Math.min(scaleX, scaleY), 0.12), 1.2);

  const centerX = (bounds.minX + bounds.maxX) / 2;
  const centerY = (bounds.minY + bounds.maxY) / 2;

  return {
    zoom: initialZoom,
    pan: {
      x: winW / 2 - centerX * initialZoom,
      y: winH / 2 - centerY * initialZoom
    }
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

  // 1. Libellé / Notion / Concept principal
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

  // 2. Formule mathématique ou scientifique
  const rawFormula = (
    sub.formula ||
    sub.formule ||
    sub.math ||
    sub.equation ||
    ''
  ).trim();

  let formattedFormula = '';
  if (rawFormula) {
    formattedFormula = rawFormula.startsWith('$') ? rawFormula : `$${rawFormula}$`;
  }

  // 3. Fusion notion + formule
  if (main && formattedFormula) {
    if (main.includes('$') || main.includes(rawFormula)) {
      return main;
    }
    return `${main} : ${formattedFormula}`;
  }

  if (formattedFormula) {
    return formattedFormula;
  }

  if (main) {
    return main;
  }

  // 4. Recherche de toute propriété textuelle signifiante (anti-placeholder "Sous-notion X")
  const anyStr = Object.entries(sub).find(
    ([k, v]) => typeof v === 'string' && (v as string).trim() && !k.toLowerCase().includes('id') && !k.toLowerCase().includes('color')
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
  const selfH = nodeDim.height + 26; // Hauteur dynamique réelle + espacement vertical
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
    const childX = Math.round(side === 'right'
      ? parentX + parentW / 2 + gapX + childW / 2
      : parentX - parentW / 2 - gapX - childW / 2);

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
    if (trimmed.startsWith('{') || trimmed.includes('```json') || (trimmed.includes('{') && trimmed.includes('}'))) {
      const jsonMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i) || trimmed.match(/(\{[\s\S]*\})/);
      const parsed = safeJsonParse(jsonMatch ? (jsonMatch[1] || jsonMatch[0]) : trimmed);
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

  const unnested = actualData?.mind_map || actualData?.mindmap || actualData?.mindMap || actualData?.creation_data || actualData;
  if (!unnested) return [];

  let rootText = unnested.label || unnested.root_title || unnested.rootTitle || unnested.title || unnested.root?.text || unnested.root?.label || unnested.root?.title || fallbackTitle || 'Carte Mentale';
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

  if (rawChildren.length === 0) {
    return [];
  }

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
    '#0E5EBA', // Cobalt Blue
    '#D11928', // Crimson Red
    '#F57C00', // Amber
    '#1E8238', // Forest Green
    '#00AEC7', // Cyan
    '#7B1FA2', // Purple
    '#008EB0', // Teal
    '#C2185B'  // Magenta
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

  // Layout left branches & subtrees
  if (leftBranches.length > 0) {
    const totalLeftH = leftBranches.reduce((acc, b) => acc + measureSubtree(b.item, 1), 0) + (leftBranches.length - 1) * 32;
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

  // Layout right branches & subtrees
  if (rightBranches.length > 0) {
    const totalRightH = rightBranches.reduce((acc, b) => acc + measureSubtree(b.item, 1), 0) + (rightBranches.length - 1) * 32;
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
  if (!Array.isArray(nodeList) || nodeList.length <= 22) return {};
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

export default function CarteMentale({ data, title }: { data?: any; title?: string }) {
  const dynamicNodes = useMemo(() => buildMindNodes(data, title), [data, title]);
  const initialView = useMemo(() => getInitialView(), []);
  const [nodes, setNodes] = useState<MindNode[]>(dynamicNodes);
  const [zoom, setZoom] = useState(initialView.zoom);
  const [pan, setPan] = useState(initialView.pan);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [collapsedNodes, setCollapsedNodes] = useState<Record<string, boolean>>(() =>
    computeInitialCollapsed(dynamicNodes)
  );
  const [editingNodeId, setEditingNodeId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isDarkCanvas, setIsDarkCanvas] = useState(true);

  useEffect(() => {
    setNodes(dynamicNodes);
    setCollapsedNodes(computeInitialCollapsed(dynamicNodes));
  }, [dynamicNodes]);

  const containerRef = useRef<HTMLDivElement>(null);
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

  // Map of nodes
  const nodeMap = useMemo(() => {
    const map = new Map<string, MindNode>();
    nodes.forEach((n) => map.set(n.id, n));
    return map;
  }, [nodes]);

  // Children mapping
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

  // Visibility check
  const isNodeVisible = useCallback(
    (node: MindNode): boolean => {
      if (node.isCentral) return true;
      let curr = node;
      while (curr.parentId) {
        if (collapsedNodes[curr.parentId]) {
          return false;
        }
        const parent = nodeMap.get(curr.parentId);
        if (!parent) break;
        curr = parent;
      }
      return true;
    },
    [collapsedNodes, nodeMap]
  );

  // Descendants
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

  // Fit to screen calculation - Always keeps text crisp & readable (never blurry 10% micro-zoom)
  const fitToScreen = useCallback(
    (
      force = false,
      targetNodes: MindNode[] = nodes,
      collapsedOverride?: Record<string, boolean>,
      allowWideFit = false
    ) => {
      if (!containerRef.current) return;
      if (!force && hasUserInteractedRef.current) return;
      if (force) {
        hasUserInteractedRef.current = false;
      }
      const rect = containerRef.current.getBoundingClientRect();
      const containerW = rect.width || window.innerWidth;
      const containerH = rect.height || (window.innerHeight - 64);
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

      // Plancher de lisibilité nette : jamais 10 % flou et illisible !
      const minReadableZoom = allowWideFit
        ? (containerW < 640 ? 0.36 : 0.44)
        : (containerW < 640 ? 0.46 : 0.58);
      const newZoom = Math.min(Math.max(idealZoom, minReadableZoom), 1.15);

      const rootNode = nodesToMeasure.find((n) => n.isCentral);
      const centerX = idealZoom < minReadableZoom && rootNode ? rootNode.x : (bounds.minX + bounds.maxX) / 2;
      const centerY = idealZoom < minReadableZoom && rootNode ? rootNode.y : (bounds.minY + bounds.maxY) / 2;

      const newPanX = containerW / 2 - centerX * newZoom;
      const newPanY = containerH / 2 - centerY * newZoom + 14;

      setZoom(newZoom);
      setPan({ x: newPanX, y: newPanY });
    },
    [nodes, collapsedNodes]
  );

  // Initial fit without intrusive ResizeObserver that resets zoom on selection
  useEffect(() => {
    const initCollapsed = computeInitialCollapsed(dynamicNodes);
    fitToScreen(true, dynamicNodes, initCollapsed, false);

    const t1 = setTimeout(() => fitToScreen(true, dynamicNodes, initCollapsed, false), 90);
    const t2 = setTimeout(() => fitToScreen(true, dynamicNodes, initCollapsed, false), 280);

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
  }, [dynamicNodes]);

  // Zoom buttons with expanded max zoom to 3.5 (350%)
  const handleZoom = (delta: number) => {
    hasUserInteractedRef.current = true;
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const centerX = rect.width / 2;
    const centerY = rect.height / 2;

    const nextZoom = Math.min(Math.max(zoom + delta, 0.20), 3.5);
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
    setTimeout(() => fitToScreen(true, dynamicNodes, initCollapsed, false), 20);
  };

  // Toggle collapse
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

  // Mouse wheel zoom with preservation
  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    hasUserInteractedRef.current = true;
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;

    const zoomFactor = e.deltaY < 0 ? 1.15 : 0.88;
    const nextZoom = Math.min(Math.max(zoom * zoomFactor, 0.10), 3.5);

    const newPanX = mouseX - (mouseX - pan.x) * (nextZoom / zoom);
    const newPanY = mouseY - (mouseY - pan.y) * (nextZoom / zoom);

    setZoom(nextZoom);
    setPan({ x: newPanX, y: newPanY });
  };

  // Pointer dragging
  const handlePointerDown = (e: React.PointerEvent) => {
    if (editingNodeId) return;
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // Multi-touch pinch-to-zoom init
    if (activePointersRef.current.size === 2) {
      hasUserInteractedRef.current = true;
      isDraggingCanvasRef.current = false;
      isDraggingNodeRef.current = false;
      const pts = Array.from(activePointersRef.current.values()) as { x: number; y: number }[];
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      initialPinchDistRef.current = dist;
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
      isDraggingCanvasRef.current = false;
      draggedNodeIdRef.current = nodeId;
      dragStartPosRef.current = { x: e.clientX, y: e.clientY };
      initialNodesStateRef.current = [...nodes];
      setSelectedNodeId(nodeId);
    }
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // Multi-touch pinch gesture
    if (activePointersRef.current.size === 2 && initialPinchDistRef.current) {
      const pts = Array.from(activePointersRef.current.values()) as { x: number; y: number }[];
      const currentDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const ratio = currentDist / initialPinchDistRef.current;
      const nextZoom = Math.min(Math.max(initialPinchZoomRef.current * ratio, 0.12), 2.5);

      if (containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        const midX = (pts[0].x + pts[1].x) / 2 - rect.left;
        const midY = (pts[0].y + pts[1].y) / 2 - rect.top;
        const newPanX = midX - (midX - pan.x) * (nextZoom / zoom);
        const newPanY = midY - (midY - pan.y) * (nextZoom / zoom);
        setZoom(nextZoom);
        setPan({ x: newPanX, y: newPanY });
      }
      return;
    }

    // Canvas panning
    if (isDraggingCanvasRef.current) {
      const dx = e.clientX - dragStartPosRef.current.x;
      const dy = e.clientY - dragStartPosRef.current.y;
      setPan({
        x: initialPanRef.current.x + dx,
        y: initialPanRef.current.y + dy
      });
      return;
    }

    // Node dragging
    if (isDraggingNodeRef.current && draggedNodeIdRef.current) {
      const dx = (e.clientX - dragStartPosRef.current.x) / zoom;
      const dy = (e.clientY - dragStartPosRef.current.y) / zoom;

      const targetId = draggedNodeIdRef.current;
      const targetNode = nodeMap.get(targetId);
      if (!targetNode) return;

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

  // Node editing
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
      prev.map((n) => {
        if (descendantIds.has(n.id)) {
          return { ...n, color };
        }
        return n;
      })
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
    const newW = dims.width;
    const offsetX = side === 'left' ? -(parentW / 2 + 85 + newW / 2) : (parentW / 2 + 85 + newW / 2);
    const newChild: MindNode = {
      id: newId,
      parentId: parent.id,
      text: 'Nouvelle idée',
      x: parent.x + offsetX,
      y: parent.y + 40,
      color: parent.color,
      side,
      width: newW,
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
    if (selectedNodeId === 'root') return;

    const toDelete = new Set(getDescendantIds(selectedNodeId));
    toDelete.add(selectedNodeId);

    setNodes((prev) => prev.filter((n) => !toDelete.has(n.id)));
    setSelectedNodeId(null);
  };

  const [isExportingPdf, setIsExportingPdf] = useState(false);

  const handleExportPDF = async () => {
    if (isExportingPdf) return;
    try {
      setIsExportingPdf(true);
      const rootTitle = nodes.find((n) => n.isCentral)?.text || title || 'Carte_Mentale';
      await exportSvgToPdf('mindmap-svg-canvas', rootTitle);
    } catch (err) {
      console.error('Erreur export PDF carte mentale:', err);
    } finally {
      setIsExportingPdf(false);
    }
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      containerRef.current?.requestFullscreen();
      setIsFullscreen(true);
    } else {
      document.exitFullscreen();
      setIsFullscreen(false);
    }
  };

  const selectedNode = selectedNodeId ? nodeMap.get(selectedNodeId) : null;
  const hasCollapsedAny = Object.values(collapsedNodes).some(Boolean);

  if (nodes.length === 0) {
    return (
      <div className="w-full h-full min-h-[420px] bg-[#0B0F1A] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-3xl bg-[#151B2B] border border-slate-700/80 p-8 text-center space-y-3 shadow-xl">
          <h3 className="text-lg font-bold text-white">Carte mentale non disponible</h3>
          <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
            Cette création n'a pas pu être générée à partir de votre document. Relancez la création depuis le Studio de Créations.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      id="module-carte-mentale-view"
      ref={containerRef}
      className={`relative w-full overflow-hidden select-none transition-colors duration-200 ${
        isDarkCanvas ? 'bg-[#0B0F1A]' : 'bg-[#F8FAFC]'
      } ${isFullscreen ? 'h-screen' : 'h-full min-h-[520px]'}`}
      style={{
        touchAction: 'none',
        backgroundImage: isDarkCanvas
          ? 'radial-gradient(rgba(148,163,184,0.22) 1.25px, transparent 1.25px)'
          : 'radial-gradient(rgba(100,116,139,0.24) 1.25px, transparent 1.25px)',
        backgroundSize: '24px 24px',
      }}
      onWheel={handleWheel}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      {/* 
        FIXED TOP CONTROLS: Elevated, stationary, never moves during panning/zooming.
        Row 1: Main toolbar.
        Row 2: Selected node action bar directly below it, disappearing when nothing is selected.
      */}
      <div
        id="mindmap-top-controls-wrapper"
        onPointerDown={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        className="absolute top-2.5 sm:top-3 left-1/2 -translate-x-1/2 z-40 flex flex-col items-center gap-1.5 pointer-events-auto max-w-[96%]"
      >
        {/* Row 1: Main Toolbar */}
        <div
          id="mindmap-fixed-toolbar"
          className={`flex items-center gap-0.5 sm:gap-1 px-2 py-1 sm:px-2.5 sm:py-1.5 rounded-xl border shadow-xl overflow-x-auto max-w-full ${
            isDarkCanvas
              ? 'bg-[#151B2B]/95 border-slate-700/90 text-slate-100'
              : 'bg-white/98 border-slate-300 text-slate-800'
          }`}
        >
          {/* Zoom Out */}
          <button
            id="btn-mm-zoom-out"
            onClick={() => handleZoom(-0.15)}
            className={`p-1.5 rounded-lg transition-colors active:scale-95 cursor-pointer ${
              isDarkCanvas ? 'hover:bg-slate-800 text-slate-200' : 'hover:bg-slate-100 text-slate-700'
            }`}
            title="Zoom arrière"
          >
            <ZoomOut className="w-4 h-4" />
          </button>

          {/* Zoom Level Indicator */}
          <span
            className={`text-xs font-mono font-bold px-1 min-w-[42px] text-center ${
              isDarkCanvas ? 'text-orange-300' : 'text-slate-900'
            }`}
          >
            {Math.round(zoom * 100)}%
          </span>

          {/* Zoom In */}
          <button
            id="btn-mm-zoom-in"
            onClick={() => handleZoom(0.15)}
            className={`p-1.5 rounded-lg transition-colors active:scale-95 cursor-pointer ${
              isDarkCanvas ? 'hover:bg-slate-800 text-slate-200' : 'hover:bg-slate-100 text-slate-700'
            }`}
            title="Zoom avant"
          >
            <ZoomIn className="w-4 h-4" />
          </button>

          <div className={`h-4 w-px mx-0.5 ${isDarkCanvas ? 'bg-slate-700' : 'bg-slate-200'}`} />

          {/* Fit to Screen ("Ajuster") */}
          <button
            id="btn-mm-fit"
            onClick={() => fitToScreen(true, nodes, collapsedNodes, true)}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-semibold transition-colors active:scale-95 cursor-pointer ${
              isDarkCanvas ? 'hover:bg-slate-800 text-slate-100' : 'hover:bg-slate-100 text-slate-800'
            }`}
            title="Recentrer et adapter la carte à l'écran"
          >
            <Crosshair className="w-3.5 h-3.5 text-orange-400" />
            <span className="hidden sm:inline">Ajuster</span>
          </button>

          {/* Reset Positions */}
          <button
            id="btn-mm-reset"
            onClick={handleResetPositions}
            className={`p-1.5 rounded-lg transition-colors active:scale-95 cursor-pointer ${
              isDarkCanvas ? 'hover:bg-slate-800 text-slate-200' : 'hover:bg-slate-100 text-slate-700'
            }`}
            title="Remettre les positions d'origine"
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          <div className={`h-4 w-px mx-0.5 ${isDarkCanvas ? 'bg-slate-700' : 'bg-slate-200'}`} />

          {/* Expand / Collapse All (always accessible on mobile & desktop) */}
          <button
            id="btn-mm-expand"
            onClick={hasCollapsedAny ? handleExpandAll : handleCollapseAll}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-semibold transition-colors active:scale-95 cursor-pointer ${
              hasCollapsedAny
                ? 'bg-orange-500/20 text-orange-300 hover:bg-orange-500/30 border border-orange-500/40'
                : isDarkCanvas
                ? 'hover:bg-slate-800 text-slate-200'
                : 'hover:bg-slate-100 text-slate-700'
            }`}
            title={hasCollapsedAny ? 'Tout déplier' : 'Replier les sous-branches'}
          >
            {hasCollapsedAny ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            <span className="hidden md:inline">{hasCollapsedAny ? 'Tout déplier' : 'Replier'}</span>
          </button>

          {/* Theme Toggle (Sombre Studio / Papier Clair) */}
          <button
            id="btn-mm-theme"
            onClick={() => setIsDarkCanvas((prev) => !prev)}
            className={`p-1.5 rounded-lg transition-colors active:scale-95 cursor-pointer ${
              isDarkCanvas ? 'hover:bg-slate-800 text-amber-300' : 'hover:bg-slate-100 text-indigo-600'
            }`}
            title={isDarkCanvas ? 'Passer en fond clair' : 'Passer en fond sombre haute netteté'}
          >
            {isDarkCanvas ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          <div className={`h-4 w-px mx-0.5 ${isDarkCanvas ? 'bg-slate-700' : 'bg-slate-200'}`} />

          {/* Download PDF */}
          <button
            id="btn-mm-export"
            onClick={handleExportPDF}
            disabled={isExportingPdf}
            className={`p-1.5 rounded-lg disabled:opacity-50 transition-colors active:scale-95 cursor-pointer ${
              isDarkCanvas ? 'hover:bg-slate-800 text-slate-200' : 'hover:bg-slate-100 text-slate-700'
            }`}
            title="Télécharger la carte mentale en PDF"
          >
            {isExportingPdf ? <Loader2 className="w-4 h-4 animate-spin text-orange-400" /> : <Download className="w-4 h-4" />}
          </button>

          {/* Fullscreen */}
          <button
            id="btn-mm-fullscreen"
            onClick={toggleFullscreen}
            className={`p-1.5 rounded-lg transition-colors active:scale-95 cursor-pointer ${
              isDarkCanvas ? 'hover:bg-slate-800 text-slate-200' : 'hover:bg-slate-100 text-slate-700'
            }`}
            title={isFullscreen ? 'Quitter plein écran' : 'Plein écran'}
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>

          {/* Delete selected branch */}
          {selectedNode && !selectedNode.isCentral && (
            <>
              <div className={`h-4 w-px mx-0.5 ${isDarkCanvas ? 'bg-slate-700' : 'bg-slate-200'}`} />
              <button
                id="btn-node-delete"
                onClick={handleDeleteNode}
                className="p-1.5 rounded-lg hover:bg-rose-500/15 text-rose-500 transition-colors active:scale-95 cursor-pointer animate-in fade-in zoom-in-95 duration-150"
                title="Supprimer cette branche"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </>
          )}
        </div>

        {/* Row 2: Selected Node Bar */}
        {selectedNode && (
          <div
            id="mindmap-selected-node-bar"
            className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border shadow-xl animate-in fade-in slide-in-from-top-1 duration-150 max-w-[95vw] overflow-x-auto ${
              isDarkCanvas
                ? 'bg-[#151B2B]/98 border-slate-700 text-slate-100'
                : 'bg-white/98 border-slate-300 text-slate-900'
            }`}
          >
            <div className={`flex items-center gap-1.5 pr-2 border-r shrink-0 ${isDarkCanvas ? 'border-slate-700' : 'border-slate-200'}`}>
              <span
                className="w-3 h-3 rounded-full shrink-0"
                style={{ backgroundColor: selectedNode.color }}
              />
              <span className={`text-xs sm:text-sm font-bold max-w-[130px] sm:max-w-[200px] truncate ${isDarkCanvas ? 'text-white' : 'text-slate-900'}`}>
                {selectedNode.text.replace('\n', ' ')}
              </span>
            </div>

            <button
              id="btn-node-edit"
              onClick={() => startEditing(selectedNode)}
              className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold rounded-lg transition-colors shrink-0 active:scale-95 cursor-pointer ${
                isDarkCanvas ? 'bg-slate-800 hover:bg-slate-700 text-slate-100' : 'bg-slate-100 hover:bg-slate-200 text-slate-800'
              }`}
            >
              <Edit2 className="w-3.5 h-3.5" />
              <span>Modifier</span>
            </button>

            <button
              id="btn-node-add-child"
              onClick={handleAddChild}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg bg-orange-500 hover:bg-orange-600 text-white transition-colors shrink-0 active:scale-95 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Ajouter</span>
            </button>

            <div className={`hidden sm:flex items-center gap-1 pl-1 border-r shrink-0 pr-1.5 ${isDarkCanvas ? 'border-slate-700' : 'border-slate-200'}`}>
              <Palette className="w-3 h-3 text-slate-400 mr-0.5" />
              {PRESET_COLORS.slice(0, 4).map((c) => (
                <button
                  key={c}
                  onClick={() => handleColorChange(c)}
                  className="w-3.5 h-3.5 rounded-full border border-slate-400 hover:scale-125 transition-transform cursor-pointer"
                  style={{ backgroundColor: c }}
                  title="Changer couleur"
                />
              ))}
            </div>

            <button
              id="btn-node-close"
              onClick={() => setSelectedNodeId(null)}
              className={`p-1 rounded-lg transition-colors shrink-0 cursor-pointer ${
                isDarkCanvas ? 'hover:bg-slate-800 text-slate-400 hover:text-white' : 'hover:bg-slate-100 text-slate-400 hover:text-slate-600'
              }`}
              title="Fermer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Inline Text Editor Modal */}
      {editingNodeId && (
        <div className="absolute inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className={`rounded-2xl border p-5 shadow-2xl max-w-sm w-full space-y-3 ${isDarkCanvas ? 'bg-[#151B2B] border-slate-700' : 'bg-white border-slate-200'}`}>
            <h4 className={`text-sm font-bold ${isDarkCanvas ? 'text-white' : 'text-slate-900'}`}>Modifier le texte</h4>
            <textarea
              value={editText}
              onChange={(e) => setEditText(e.target.value)}
              rows={3}
              className={`w-full p-2.5 rounded-xl border text-sm focus:outline-none focus:ring-2 focus:ring-orange-500 resize-none font-medium ${
                isDarkCanvas ? 'bg-[#0B0F1A] border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
              }`}
              autoFocus
            />
            <div className="flex items-center justify-end gap-2">
              <button
                onClick={() => setEditingNodeId(null)}
                className={`px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                  isDarkCanvas ? 'border-slate-700 text-slate-300 hover:bg-slate-800' : 'border-slate-300 text-slate-700 hover:bg-slate-100'
                }`}
              >
                Annuler
              </button>
              <button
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

      {/* 
        Main SVG Interactive Rendering Stage (Crisp vector rendering, ZERO raster feDropShadow blur!)
      */}
      <svg
        id="mindmap-svg-canvas"
        shapeRendering="geometricPrecision"
        textRendering="geometricPrecision"
        className="w-full h-full block cursor-grab active:cursor-grabbing select-none"
      >
        <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
          {/* Connecting Curved Bezier Branches */}
          <g id="mindmap-connections-group">
            {nodes.map((node) => {
              if (!node.parentId) return null;
              if (!isNodeVisible(node)) return null;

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
              const ctrl1X = startX + dx * 0.5;
              const ctrl1Y = startY;
              const ctrl2X = endX - dx * 0.5;
              const ctrl2Y = endY;

              const pathData = `M ${startX} ${startY} C ${ctrl1X} ${ctrl1Y}, ${ctrl2X} ${ctrl2Y}, ${endX} ${endY}`;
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

          {/* Nodes and Container Boxes */}
          <g id="mindmap-nodes-group">
            {nodes.map((node) => {
              if (!isNodeVisible(node)) return null;

              const isSelected = selectedNodeId === node.id;
              const children = childrenMap.get(node.id) || [];
              const hasChildren = children.length > 0;
              const isCollapsed = collapsedNodes[node.id];
              const hiddenDescCount = isCollapsed ? getDescendantIds(node.id).length : 0;
              const fallbackDims = computeNodeDimensions(node.text, node.level, !!node.isCentral);
              const boxW = Math.max(node.width || 0, fallbackDims.width);
              const boxH = Math.max(node.height || 0, fallbackDims.height);
              const isRightSide = node.side === 'right';

              const cardFill = node.isCentral
                ? (isDarkCanvas ? '#C2410C' : '#0F172A')
                : node.level === 1
                ? (isDarkCanvas ? '#172033' : '#FFFFFF')
                : (isDarkCanvas ? '#111827' : '#FFFFFF');

              const cardStroke = isSelected
                ? (isDarkCanvas ? '#FBBF24' : '#0F172A')
                : node.isCentral
                ? '#FB923C'
                : node.color;

              const cardStrokeW = isSelected ? 3.2 : (node.isCentral ? 3 : (node.level === 1 ? 2.6 : 1.9));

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
                  {/* Selection Outline Glow */}
                  {isSelected && (
                    <rect
                      x={-boxW / 2 - 5}
                      y={-boxH / 2 - 5}
                      width={boxW + 10}
                      height={boxH + 10}
                      rx={node.isCentral ? 20 : (node.level === 1 ? 16 : 13)}
                      fill="none"
                      stroke={isDarkCanvas ? '#FBBF24' : (node.color || '#0F172A')}
                      strokeWidth={2.2}
                      strokeDasharray="5 3"
                    />
                  )}

                  {/* Crisp Solid High-Contrast Card Box */}
                  <rect
                    x={-boxW / 2}
                    y={-boxH / 2}
                    width={boxW}
                    height={boxH}
                    rx={node.isCentral ? 16 : (node.level === 1 ? 12 : 10)}
                    fill={cardFill}
                    stroke={cardStroke}
                    strokeWidth={cardStrokeW}
                  />

                  {/* Vivid Colored Accent Strip for non-central nodes */}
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

                  {/* Crisp High-Contrast Text & Math formula inside the Card Box */}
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
                            ? `font-bold text-[13.5px] tracking-tight ${isDarkCanvas ? 'text-white' : 'text-slate-900'}`
                            : `font-semibold text-[12.5px] ${isDarkCanvas ? 'text-slate-100' : 'text-slate-800'}`
                        }`}
                        style={{ lineHeight: '1.35' }}
                      >
                        <MathText text={node.text} inline />
                      </div>
                    </div>
                  </foreignObject>

                  {/* Crisp Fold/Unfold Pill showing exact +N hidden children count */}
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
                        fill={isCollapsed ? node.color : (isDarkCanvas ? '#1E293B' : '#FFFFFF')}
                        stroke={node.color}
                        strokeWidth={2}
                      />
                      <text
                        textAnchor="middle"
                        dominantBaseline="central"
                        y={0}
                        fill={isCollapsed ? '#FFFFFF' : (isDarkCanvas ? '#F8FAFC' : '#0F172A')}
                        style={{ fontSize: isCollapsed ? '10.5px' : '12px', fontWeight: 800, pointerEvents: 'none', userSelect: 'none' }}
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

      {/* Bottom subtle hint bar for large collapsed trees */}
      {hasCollapsedAny && (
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
