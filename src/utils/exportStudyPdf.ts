import { PDFDocument, StandardFonts, rgb, type PDFFont } from 'pdf-lib';
import html2canvas from 'html2canvas';

export interface StudyDocSection {
  heading: string;
  body: string;
  points?: string[];
}

export interface StudyDocPage {
  pageNumber: number;
  title: string;
  sections: StudyDocSection[];
}

export interface StudyDocumentData {
  docTitle: string;
  docSubtitle: string;
  objective: string;
  pages: StudyDocPage[];
  totalPages: number;
}

export interface HtmlToPdfOptions {
  filename?: string;
  orientation?: 'portrait' | 'landscape';
  marginPt?: number;
  scale?: number;
  backgroundColor?: string;
  captureWidthPx?: number;
  preserveUiTheme?: boolean;
}

export interface SvgExportOptions {
  bounds?: { minX: number; minY: number; width: number; height: number };
  isDarkCanvas?: boolean;
  preserveDarkBackground?: boolean;
}

export interface UniversalPdfItem {
  type: 'heading' | 'subheading' | 'text' | 'bullet' | 'box';
  text?: string;
  points?: string[];
  title?: string;
  color?: any;
  bgColor?: any;
  borderColor?: any;
}

// ============================================================================
// UTILITAIRES DE TÉLÉCHARGEMENT, COULEURS & TEXTE
// ============================================================================

function triggerBrowserDownload(blobOrDataUrl: Blob | string, filename: string): void {
  const isBlob = blobOrDataUrl instanceof Blob;
  const url = isBlob ? URL.createObjectURL(blobOrDataUrl) : blobOrDataUrl;
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    try {
      document.body.removeChild(link);
      if (isBlob) URL.revokeObjectURL(url);
    } catch {}
  }, 4000);
}

function makeSafeFilename(raw: string, fallback = 'Document_StudyCloud', ext = 'pdf'): string {
  const safe = (raw || fallback)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_\-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 52);
  return `${safe || fallback}.${ext}`;
}

/**
 * Résout n'importe quelle couleur CSS (oklch, oklab, color-mix, hex, rgb...) en RGBA exact [0..255]
 */
let _colorProbeCtx: CanvasRenderingContext2D | null = null;
function resolveCssColorToRgba(cssColor: string): [number, number, number, number] {
  if (!cssColor || typeof document === 'undefined') return [255, 255, 255, 255];
  try {
    if (!_colorProbeCtx) {
      const c = document.createElement('canvas');
      c.width = 1;
      c.height = 1;
      _colorProbeCtx = c.getContext('2d', { willReadFrequently: true });
    }
    if (!_colorProbeCtx) return [255, 255, 255, 255];
    _colorProbeCtx.clearRect(0, 0, 1, 1);
    _colorProbeCtx.fillStyle = 'rgba(0, 0, 0, 0)';
    _colorProbeCtx.fillStyle = cssColor;
    _colorProbeCtx.fillRect(0, 0, 1, 1);
    const d = _colorProbeCtx.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2], d[3]];
  } catch {
    return [255, 255, 255, 255];
  }
}

function rgbToHex(r: number, g: number, b: number): string {
  const h = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`;
}

/**
 * Détecte la véritable couleur de fond visible d'un élément DOM (mode sombre ou clair)
 * pour garantir un PDF 100 % identique à ce que l'utilisateur voit à l'écran.
 */
function detectEffectiveBackground(
  el: HTMLElement,
  overrideHex?: string
): { hex: string; r: number; g: number; b: number; isDark: boolean } {
  if (overrideHex) {
    const [r, g, b] = resolveCssColorToRgba(overrideHex);
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    return { hex: rgbToHex(r, g, b), r, g, b, isDark: lum < 0.45 };
  }

  let cur: HTMLElement | null = el;
  while (cur && cur !== document.documentElement) {
    try {
      const bg = window.getComputedStyle(cur).backgroundColor;
      if (bg && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)') {
        const [r, g, b, a] = resolveCssColorToRgba(bg);
        if (a > 200) {
          const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
          return { hex: rgbToHex(r, g, b), r, g, b, isDark: lum < 0.45 };
        }
      }
    } catch {}
    cur = cur.parentElement;
  }

  return { hex: '#ffffff', r: 255, g: 255, b: 255, isDark: false };
}

function isNoPrintNode(node: Element | null): boolean {
  if (!node || node.nodeType !== Node.ELEMENT_NODE) return false;
  const el = node as HTMLElement;
  if (
    el.classList?.contains('no-print') ||
    el.getAttribute('data-no-print') === 'true' ||
    el.classList?.contains('print:hidden')
  ) {
    return true;
  }
  const tag = el.tagName?.toLowerCase();
  if (tag === 'button') {
    const txt = (el.textContent || '').trim();
    if (
      /^(?:t[eé]l[eé]charger|pdf|png|copier|imprimer|recommencer|r[eé]initialiser|exporter)/i.test(txt)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Normalise rapidement les feuilles de style et le sous-arbre cloné dans html2canvas :
 * - Supprime les mots-clés CSS Color 4 "in oklab / in oklch" des gradients (< 2 ms, 0 reflow)
 * - Convertit les <textarea> / <input> en <div> auto-extensibles (0 ligne tronquée !)
 * - Supprime les barres de défilement, rétablit opacity: 1 / position: static si hors-écran
 * - Renforce les barres de fractions KaTeX et évite le débordement des formules larges
 */
function prepareClonedDocFast(
  clonedDoc: Document,
  clonedTarget: HTMLElement | null,
  captureWidthPx: number,
  bgHex: string,
  liveTarget?: HTMLElement | null
): void {
  // 1. Nettoyer rapidement les gradients CSS Color 4 ("in oklab", "in oklch") dans les <style>
  try {
    const styleTags = clonedDoc.querySelectorAll('style');
    styleTags.forEach((st) => {
      if (st.textContent && /\bin\s+(?:oklab|oklch|srgb|srgb-linear|lab|lch|hsl|hwb)\b/i.test(st.textContent)) {
        st.textContent = st.textContent.replace(
          /\s+in\s+(?:oklab|oklch|srgb|srgb-linear|lab|lch|hsl|hwb)\b/gi,
          ''
        );
      }
    });
  } catch {}

  // 2. Feuille de style légère de stabilisation visuelle (KaTeX, scrollbars, backdrop-filter)
  try {
    const fixStyle = clonedDoc.createElement('style');
    fixStyle.textContent = `
      * {
        scrollbar-width: none !important;
        -ms-overflow-style: none !important;
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
        animation: none !important;
        transition: none !important;
      }
      *::-webkit-scrollbar {
        display: none !important;
        width: 0 !important;
        height: 0 !important;
      }
      .katex-mathml {
        display: none !important;
      }
      .katex .mfrac .frac-line,
      .katex .katex-overline .overline-line,
      .katex .katex-underline .underline-line {
        border-bottom-width: 1.15px !important;
        min-height: 1.15px !important;
      }
      .katex .hide-tail {
        overflow: hidden !important;
      }
      .katex-display {
        overflow: visible !important;
        margin: 0.45em 0 !important;
        padding: 3px 0 !important;
      }
      .overflow-x-auto, .overflow-y-auto, [class*="overflow-x-"], [class*="overflow-y-"] {
        overflow: visible !important;
        max-height: none !important;
      }
      .no-print, [data-no-print="true"], .print\\:hidden {
        display: none !important;
      }
    `;
    clonedDoc.head?.appendChild(fixStyle);
  } catch {}

  if (!clonedTarget) return;

  // 3. Stabiliser la racine de capture (rendre visible un conteneur hors-écran si besoin)
  try {
    // S'assurer que tous les ancêtres ne rognent pas la hauteur ou la visibilité
    let p: HTMLElement | null = clonedTarget.parentElement;
    while (p && p !== clonedDoc.documentElement) {
      p.style.overflow = 'visible';
      p.style.maxHeight = 'none';
      p.style.height = 'auto';
      p.style.transform = 'none';
      p = p.parentElement;
    }

    clonedTarget.style.position = 'static';
    clonedTarget.style.left = '0';
    clonedTarget.style.top = '0';
    clonedTarget.style.zIndex = '1';
    clonedTarget.style.opacity = '1';
    clonedTarget.style.visibility = 'visible';
    clonedTarget.style.transform = 'none';
    clonedTarget.style.width = `${captureWidthPx}px`;
    clonedTarget.style.maxWidth = `${captureWidthPx}px`;
    clonedTarget.style.minWidth = `${captureWidthPx}px`;
    clonedTarget.style.height = 'auto';
    clonedTarget.style.maxHeight = 'none';
    clonedTarget.style.overflow = 'visible';
    clonedTarget.style.margin = '0';
    clonedTarget.style.boxSizing = 'border-box';
    if (!clonedTarget.style.backgroundColor) {
      clonedTarget.style.backgroundColor = bgHex;
    }
  } catch {}

  // 4. Remplacer les <textarea> et <input> par des <div> complets sans troncature de scroll
  try {
    const liveTextareas = liveTarget ? Array.from(liveTarget.querySelectorAll('textarea')) : [];
    const clonedTextareas = Array.from(clonedTarget.querySelectorAll('textarea'));
    clonedTextareas.forEach((ta, idx) => {
      const val = liveTextareas[idx]?.value ?? ta.value ?? ta.textContent ?? '';
      const placeholder = ta.getAttribute('placeholder') || '';
      const mirror = clonedDoc.createElement('div');
      mirror.className = ta.className;
      mirror.style.whiteSpace = 'pre-wrap';
      mirror.style.wordBreak = 'break-word';
      mirror.style.overflow = 'visible';
      mirror.style.height = 'auto';
      mirror.style.minHeight = '44px';
      if (val.trim()) {
        mirror.textContent = val;
      } else {
        mirror.textContent = placeholder || ' ';
        mirror.style.opacity = '0.45';
        mirror.style.fontStyle = 'italic';
      }
      ta.parentNode?.replaceChild(mirror, ta);
    });

    const liveInputs = liveTarget
      ? Array.from(liveTarget.querySelectorAll<HTMLInputElement>('input[type="text"], input:not([type])'))
      : [];
    const clonedInputs = Array.from(
      clonedTarget.querySelectorAll<HTMLInputElement>('input[type="text"], input:not([type])')
    );
    clonedInputs.forEach((inp, idx) => {
      const val = liveInputs[idx]?.value ?? inp.value ?? '';
      if (inp.closest('.no-print') || inp.getAttribute('data-no-print') === 'true') {
        inp.remove();
        return;
      }
      const mirror = clonedDoc.createElement('div');
      mirror.className = inp.className;
      mirror.style.whiteSpace = 'pre-wrap';
      mirror.style.wordBreak = 'break-word';
      mirror.style.minHeight = '28px';
      mirror.textContent = val || inp.getAttribute('placeholder') || '';
      if (!val) mirror.style.opacity = '0.45';
      inp.parentNode?.replaceChild(mirror, inp);
    });
  } catch {}

  // 5. Stabiliser les formules KaTeX pour html2canvas (supprimer .katex-mathml, colorer les SVG \sqrt/flèches, adapter la largeur)
  try {
    clonedTarget.querySelectorAll('.katex-mathml').forEach((n) => n.remove());

    const view = clonedDoc.defaultView;
    clonedTarget.querySelectorAll<SVGElement>('.katex svg').forEach((svg) => {
      const katexHost = (svg.closest('.katex') as HTMLElement | null) || svg.parentElement;
      const computedColor =
        (katexHost && view?.getComputedStyle(katexHost)?.color) ||
        view?.getComputedStyle(svg)?.color ||
        '';
      if (computedColor && computedColor !== 'rgba(0, 0, 0, 0)') {
        svg.setAttribute('fill', computedColor);
        svg.setAttribute('color', computedColor);
        (svg as unknown as HTMLElement).style.fill = computedColor;
        (svg as unknown as HTMLElement).style.color = computedColor;
        svg.querySelectorAll('path').forEach((p) => {
          const curFill = p.getAttribute('fill');
          if (!curFill || curFill === 'currentColor') {
            p.setAttribute('fill', computedColor);
          }
        });
      }
    });

    const maxMathW = captureWidthPx - 80;
    clonedTarget.querySelectorAll<HTMLElement>('.katex-display').forEach((m) => {
      m.style.overflow = 'visible';
      if (m.scrollWidth > maxMathW) {
        const ratio = Math.max(0.65, maxMathW / m.scrollWidth);
        m.style.fontSize = `${Math.floor(ratio * 100)}%`;
      }
    });
  } catch {}

  // 6. Retirer les filtres SVG incompatibles avec html2canvas
  try {
    clonedTarget.querySelectorAll('filter').forEach((f) => f.remove());
    clonedTarget.querySelectorAll('[filter]').forEach((el) => el.removeAttribute('filter'));
  } catch {}
}

interface BreakBox {
  top: number;
  bottom: number;
  isHeading: boolean;
}

/**
 * Mesure en une seule passe (0 écriture DOM -> 0 reflow) les coordonnées Y de tous les
 * blocs atomiques (cartes, questions, lignes de tableau, formules, en-têtes) pour couper
 * proprement entre deux blocs sans jamais trancher une ligne ou un titre en deux.
 */
function collectBreakBoxes(root: HTMLElement): BreakBox[] {
  const rootRect = root.getBoundingClientRect();
  if (!rootRect || rootRect.height <= 0) return [];
  const rootTop = rootRect.top;

  const selector = [
    '[data-pdf-block]',
    'section',
    'article',
    'header',
    'tr',
    '.katex-display',
    'h1',
    'h2',
    'h3',
    '[class*="rounded-2xl"]',
    '[class*="rounded-xl"]',
    '[class*="rounded-3xl"]',
    '[id^="question-card-"]',
    '[id^="statement-card-"]',
    '[id^="card-"]',
  ].join(',');

  const nodes = Array.from(root.querySelectorAll<HTMLElement>(selector));
  const boxes: BreakBox[] = [];

  for (const el of nodes) {
    if (isNoPrintNode(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.height < 14 || r.width < 20) continue;
    const top = Math.max(0, r.top - rootTop);
    const bottom = Math.max(top, r.bottom - rootTop);
    if (bottom - top < 14) continue;
    const tag = el.tagName.toLowerCase();
    const isHeading = tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'header';
    boxes.push({ top, bottom, isHeading });
  }

  // Trier par top croissant, puis par hauteur décroissante
  boxes.sort((a, b) => a.top - b.top || (b.bottom - b.top) - (a.bottom - a.top));
  return boxes;
}

/**
 * Calcule des tranches verticales [startY, endY] propres sur le canvas haute définition
 * en évitant de couper au milieu d'une carte, d'une question, d'une ligne de tableau ou d'une formule,
 * et sans JAMAIS supprimer ni rogner un seul pixel de contenu.
 */
function computeSmartPageSlices(
  canvasHeight: number,
  pageSliceHeightPx: number,
  domHeightPx: number,
  domBoxes: BreakBox[]
): Array<{ startY: number; endY: number }> {
  if (canvasHeight <= pageSliceHeightPx + 12) {
    return [{ startY: 0, endY: canvasHeight }];
  }

  const ratioY = domHeightPx > 0 ? canvasHeight / domHeightPx : 1;
  const scaledBoxes = domBoxes.map((b) => ({
    top: b.top * ratioY,
    bottom: b.bottom * ratioY,
    height: (b.bottom - b.top) * ratioY,
    isHeading: b.isHeading,
  }));

  const slices: Array<{ startY: number; endY: number }> = [];
  let currentY = 0;
  let guard = 0;

  while (currentY < canvasHeight - 4 && guard < 120) {
    guard++;
    const idealEndY = currentY + pageSliceHeightPx;
    if (idealEndY >= canvasHeight - 8) {
      slices.push({ startY: currentY, endY: canvasHeight });
      break;
    }

    // Chercher le meilleur point de coupure juste au-dessus d'un bloc qui chevauche idealEndY
    const minCutY = currentY + pageSliceHeightPx * 0.35;
    let bestCutY = idealEndY;

    // 1. D'abord, les blocs entiers (cartes/questions/tableaux) qui tiennent sur 1 page et chevauchent idealEndY
    const straddlingFit = scaledBoxes.filter(
      (b) =>
        b.top < idealEndY &&
        b.bottom > idealEndY &&
        b.height <= pageSliceHeightPx * 0.88 &&
        b.top >= minCutY
    );

    if (straddlingFit.length > 0) {
      // Prendre le bloc le plus haut qui chevauche (ex: la carte entière plutôt qu'un petit badge dedans)
      const highestTop = Math.min(...straddlingFit.map((b) => b.top));
      bestCutY = Math.max(minCutY, Math.floor(highestTop) - Math.round(6 * ratioY));
    }

    // 2. Éviter les titres orphelins collés tout en bas de la page
    const orphanHeading = scaledBoxes.find(
      (b) =>
        b.isHeading &&
        b.top >= bestCutY - pageSliceHeightPx * 0.12 &&
        b.top < bestCutY &&
        b.top >= minCutY
    );
    if (orphanHeading) {
      bestCutY = Math.max(minCutY, Math.floor(orphanHeading.top) - Math.round(6 * ratioY));
    }

    if (bestCutY <= currentY + 40) {
      bestCutY = idealEndY;
    }

    slices.push({ startY: currentY, endY: Math.min(canvasHeight, Math.round(bestCutY)) });
    currentY = Math.min(canvasHeight, Math.round(bestCutY));
  }

  return slices;
}

/**
 * Capture ultra-rapide en 1 passe d'un élément DOM avec isolation complète du reste de la SPA.
 */
async function captureElementSinglePass(
  target: HTMLElement,
  options: {
    captureWidthPx: number;
    backgroundColor: string | null;
    scale?: number;
  }
): Promise<{ canvas: HTMLCanvasElement; domHeightPx: number; breakBoxes: BreakBox[] }> {
  if (typeof document !== 'undefined' && 'fonts' in document) {
    try {
      await (document as any).fonts.ready;
    } catch {}
  }

  // Mesure initiale pour calibrer le facteur de résolution
  const rect = target.getBoundingClientRect();
  const liveHeight = Math.max(target.scrollHeight || 0, rect.height || 0, 100);
  let breakBoxes = collectBreakBoxes(target);
  let measuredHeightPx = liveHeight;

  // Calcul intelligent du facteur de résolution pour rester net (Retina) ET sous les limites GPU mobiles (< 14000px)
  const requestedScale = options.scale ?? 1.75;
  const maxSafeCanvasHeight = 14000;
  const adaptiveScale = Math.max(
    1.15,
    Math.min(requestedScale, maxSafeCanvasHeight / Math.max(liveHeight, 1))
  );

  // Construire le Set des ancêtres de target pour l'isolation ultra-rapide dans ignoreElements
  const allowedAncestors = new Set<Node>();
  let anc: Node | null = target;
  while (anc) {
    allowedAncestors.add(anc);
    anc = anc.parentNode;
  }

  const bgHex = options.backgroundColor ?? '#ffffff';

  const canvas = await html2canvas(target, {
    scale: adaptiveScale,
    useCORS: true,
    allowTaint: false,
    backgroundColor: options.backgroundColor,
    logging: false,
    scrollX: 0,
    scrollY: 0,
    windowWidth: Math.max(options.captureWidthPx + 40, 920),
    ignoreElements: (el) => {
      if (!el) return false;
      // Toujours conserver html / head / style / link / body / ancêtres de target
      if (allowedAncestors.has(el)) return false;
      const tag = el.tagName?.toUpperCase();
      if (tag === 'HTML' || tag === 'HEAD' || tag === 'STYLE' || tag === 'LINK' || tag === 'META') {
        return false;
      }
      // Si l'élément est DANS target, n'ignorer que les boutons / badges no-print
      if (target.contains(el)) {
        return isNoPrintNode(el);
      }
      // Ignorer TOUT le reste de StudyCloud (LeftMenu, AssistantChat, CenterMenu, modales...) -> 5x à 10x plus rapide !
      return true;
    },
    onclone: (clonedDoc, clonedElement) => {
      const clonedTarget =
        (clonedElement as HTMLElement) ||
        (target.id ? clonedDoc.getElementById(target.id) : null);
      prepareClonedDocFast(clonedDoc, clonedTarget, options.captureWidthPx, bgHex, target);
      if (clonedTarget) {
        try {
          const cRect = clonedTarget.getBoundingClientRect();
          const cHeight = Math.max(clonedTarget.scrollHeight || 0, cRect.height || 0);
          const cBoxes = collectBreakBoxes(clonedTarget);
          if (cHeight > 50 && cBoxes.length > 0) {
            measuredHeightPx = cHeight;
            breakBoxes = cBoxes;
          }
        } catch {}
      }
    },
  });

  const finalDomHeight = canvas.height / adaptiveScale;
  return {
    canvas,
    domHeightPx: measuredHeightPx > 50 ? measuredHeightPx : finalDomHeight,
    breakBoxes,
  };
}

/**
 * ============================================================================
 * MOTEUR PRINCIPAL : EXPORT HTML PIXEL-IDENTIQUE VERS PDF MULTI-PAGES A4
 * ============================================================================
 * - 1 seule passe html2canvas (5x à 8x plus rapide, 0 gel de l'interface)
 * - Zéro suppression d'éléments, zéro troncature verticale, zéro texte invisible oklch
 * - Préserve exactement le thème affiché à l'écran (Sombre ou Clair)
 * - Découpage intelligent entre les cartes, questions, lignes de tableaux et formules KaTeX
 */
export async function exportHtmlElementToPdf(
  elementOrId: string | HTMLElement,
  docTitle: string,
  options?: HtmlToPdfOptions
): Promise<void> {
  const target = typeof elementOrId === 'string' ? document.getElementById(elementOrId) : elementOrId;
  if (!target) {
    console.error(`[PDF Export] Élément "${elementOrId}" introuvable.`);
    throw new Error(`Élément "${elementOrId}" introuvable pour export.`);
  }

  const orientation = options?.orientation || 'portrait';
  const isLandscape = orientation === 'landscape';
  const pageWidthPt = isLandscape ? 841.89 : 595.28;
  const pageHeightPt = isLandscape ? 595.28 : 841.89;
  const marginPt = options?.marginPt ?? 22;
  const footerHeightPt = 22;
  const usableWidthPt = pageWidthPt - 2 * marginPt;
  const usableHeightPt = pageHeightPt - 2 * marginPt - footerHeightPt;

  const detectedBg = detectEffectiveBackground(target, options?.backgroundColor);
  const captureWidthPx = options?.captureWidthPx || (isLandscape ? 1120 : 860);

  // 1. Capture haute fidélité en 1 passe unique
  const { canvas: fullCanvas, domHeightPx, breakBoxes } = await captureElementSinglePass(target, {
    captureWidthPx,
    backgroundColor: detectedBg.hex,
    scale: options?.scale ?? 1.75,
  });

  if (!fullCanvas || fullCanvas.width < 10 || fullCanvas.height < 10) {
    throw new Error('La capture visuelle du document est vide.');
  }

  // 2. Calcul des tranches A4 intelligentes (respecte les cartes, questions et formules)
  const pageSliceHeightPx = Math.floor(fullCanvas.width * (usableHeightPt / usableWidthPt));
  const slices = computeSmartPageSlices(fullCanvas.height, pageSliceHeightPx, domHeightPx, breakBoxes);

  // 3. Assemblage ultra-rapide dans pdf-lib avec compression JPEG haute qualité (0.93)
  const pdfDoc = await PDFDocument.create();
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const totalPages = slices.length;

  const pageBgRgb = rgb(detectedBg.r / 255, detectedBg.g / 255, detectedBg.b / 255);
  const footerLineRgb = detectedBg.isDark ? rgb(0.22, 0.27, 0.38) : rgb(0.84, 0.86, 0.9);
  const footerMutedRgb = detectedBg.isDark ? rgb(0.62, 0.68, 0.78) : rgb(0.45, 0.48, 0.54);
  const footerStrongRgb = detectedBg.isDark ? rgb(0.92, 0.95, 0.99) : rgb(0.18, 0.22, 0.28);

  const sliceCanvas = document.createElement('canvas');
  const sliceCtx = sliceCanvas.getContext('2d');
  if (!sliceCtx) throw new Error('Impossible de créer le contexte canvas PDF.');

  for (let i = 0; i < totalPages; i++) {
    const { startY, endY } = slices[i];
    const sliceH = Math.max(1, endY - startY);

    sliceCanvas.width = fullCanvas.width;
    sliceCanvas.height = sliceH;
    sliceCtx.fillStyle = detectedBg.hex;
    sliceCtx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
    sliceCtx.drawImage(
      fullCanvas,
      0,
      startY,
      fullCanvas.width,
      sliceH,
      0,
      0,
      sliceCanvas.width,
      sliceH
    );

    const jpgDataUrl = sliceCanvas.toDataURL('image/jpeg', 0.93);
    const embeddedJpg = await pdfDoc.embedJpg(jpgDataUrl);

    const pdfPage = pdfDoc.addPage([pageWidthPt, pageHeightPt]);

    // Fond de page identique au thème UI (sombre ou clair)
    pdfPage.drawRectangle({
      x: 0,
      y: 0,
      width: pageWidthPt,
      height: pageHeightPt,
      color: pageBgRgb,
    });

    const drawWidthPt = usableWidthPt;
    const drawHeightPt = Math.min(usableHeightPt, (sliceH / fullCanvas.width) * usableWidthPt);

    pdfPage.drawImage(embeddedJpg, {
      x: marginPt,
      y: pageHeightPt - marginPt - drawHeightPt,
      width: drawWidthPt,
      height: drawHeightPt,
    });

    // Pied de page discret et harmonisé
    pdfPage.drawLine({
      start: { x: marginPt, y: 20 },
      end: { x: pageWidthPt - marginPt, y: 20 },
      thickness: 0.5,
      color: footerLineRgb,
    });

    const safeFooterTitle = sanitizeForPdf(docTitle || 'StudyCloud').slice(0, 56);
    pdfPage.drawText(`StudyCloud  •  ${safeFooterTitle}`, {
      x: marginPt,
      y: 9.5,
      size: 7.2,
      font: fontRegular,
      color: footerMutedRgb,
    });

    const pageNumText = `Page ${i + 1} / ${totalPages}`;
    const pageNumWidth = fontBold.widthOfTextAtSize(pageNumText, 7.5);
    pdfPage.drawText(pageNumText, {
      x: pageWidthPt - marginPt - pageNumWidth,
      y: 9.5,
      size: 7.5,
      font: fontBold,
      color: footerStrongRgb,
    });
  }

  const pdfBytes = await pdfDoc.save();
  const blob = new Blob([pdfBytes], { type: 'application/pdf' });
  triggerBrowserDownload(blob, makeSafeFilename(options?.filename || docTitle, 'Document_StudyCloud', 'pdf'));
}

/**
 * Capture rapide et pixel-identique de plusieurs pages HTML A4 (#pdf-page-1, #pdf-page-2...)
 * avec pagination automatique si une page est plus haute qu'une feuille A4.
 */
export async function exportPagesToPdf(
  pageElementIds: string[],
  docTitle: string,
  filename?: string
): Promise<void> {
  if (typeof document !== 'undefined' && document.fonts && document.fonts.ready) {
    try {
      await document.fonts.ready;
    } catch {}
  }

  const pdfDoc = await PDFDocument.create();
  const pageWidthPt = 595.28;
  const pageHeightPt = 841.89;
  const marginPt = 16;
  const usableWidthPt = pageWidthPt - marginPt * 2;
  const usableHeightPt = pageHeightPt - marginPt * 2;

  const sliceCanvas = document.createElement('canvas');
  const sliceCtx = sliceCanvas.getContext('2d');
  if (!sliceCtx) throw new Error('Impossible de créer le contexte canvas PDF.');

  for (const pageId of pageElementIds) {
    const el = document.getElementById(pageId);
    if (!el) continue;

    const detectedBg = detectEffectiveBackground(el);
    const { canvas, domHeightPx, breakBoxes } = await captureElementSinglePass(el, {
      captureWidthPx: 840,
      backgroundColor: detectedBg.hex,
      scale: 1.75,
    });

    if (!canvas || canvas.width < 10 || canvas.height < 10) continue;

    const pageBgRgb = rgb(detectedBg.r / 255, detectedBg.g / 255, detectedBg.b / 255);
    const maxSinglePagePx = Math.floor(canvas.width * (usableHeightPt / usableWidthPt));

    // Si la page tient sur 1 feuille A4 (marge de tolérance 8 %), la poser intacte sans couper
    const slices =
      canvas.height <= maxSinglePagePx * 1.08
        ? [{ startY: 0, endY: canvas.height }]
        : computeSmartPageSlices(canvas.height, maxSinglePagePx, domHeightPx, breakBoxes);

    for (const sl of slices) {
      const sliceH = Math.max(1, sl.endY - sl.startY);
      sliceCanvas.width = canvas.width;
      sliceCanvas.height = sliceH;
      sliceCtx.fillStyle = detectedBg.hex;
      sliceCtx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
      sliceCtx.drawImage(canvas, 0, sl.startY, canvas.width, sliceH, 0, 0, sliceCanvas.width, sliceH);

      const jpgData = sliceCanvas.toDataURL('image/jpeg', 0.93);
      const embeddedImg = await pdfDoc.embedJpg(jpgData);
      const pdfPage = pdfDoc.addPage([pageWidthPt, pageHeightPt]);

      pdfPage.drawRectangle({
        x: 0,
        y: 0,
        width: pageWidthPt,
        height: pageHeightPt,
        color: pageBgRgb,
      });

      const drawAspect = sliceH / canvas.width;
      const availAspect = usableHeightPt / usableWidthPt;

      let drawW = usableWidthPt;
      let drawH = usableWidthPt * drawAspect;
      if (drawAspect > availAspect) {
        drawH = usableHeightPt;
        drawW = usableHeightPt / drawAspect;
      }

      const drawX = marginPt + (usableWidthPt - drawW) / 2;
      const drawY = pageHeightPt - marginPt - drawH;

      pdfPage.drawImage(embeddedImg, {
        x: drawX,
        y: drawY,
        width: drawW,
        height: drawH,
      });
    }
  }

  if (pdfDoc.getPageCount() === 0) {
    throw new Error('Aucune page valide à exporter.');
  }

  const pdfBytes = await pdfDoc.save();
  const blob = new Blob([pdfBytes], { type: 'application/pdf' });
  triggerBrowserDownload(blob, makeSafeFilename(filename || docTitle, 'Document_StudyCloud', 'pdf'));
}

// ============================================================================
// EXPORT SVG COMPOSITE 2 COUCHES (CARTES MENTALES & CONCEPTUELLES IDENTIQUES UI)
// ============================================================================
// Couche 1 : Courbes de Bézier, cartes arrondies, barres d'accent et pilules SVG natifs
// Couche 2 : Overlay HTML/KaTeX exact à la coordonnée réelle de chaque <foreignObject>
//            capturé en 1 seule passe html2canvas (préserve 100 % des fractions KaTeX,
//            couleurs, puces, police et thème sombre/clair sans aucune troncature !)

function parseSvgTransformTranslate(transformStr: string | null): { tx: number; ty: number } {
  if (!transformStr) return { tx: 0, ty: 0 };
  let tx = 0;
  let ty = 0;
  const regex = /translate\(\s*([-\d.]+)(?:[\s,]+([-\d.]+))?\s*\)/gi;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(transformStr)) !== null) {
    tx += parseFloat(m[1] || '0') || 0;
    ty += parseFloat(m[2] || '0') || 0;
  }
  return { tx, ty };
}

function getForeignObjectCoordsInTopGroup(
  fo: Element,
  topGroup: Element | null
): { x: number; y: number; w: number; h: number } {
  let x = parseFloat(fo.getAttribute('x') || '0') || 0;
  let y = parseFloat(fo.getAttribute('y') || '0') || 0;
  const w = Math.max(40, parseFloat(fo.getAttribute('width') || '160') || 160);
  const h = Math.max(20, parseFloat(fo.getAttribute('height') || '44') || 44);

  let cur: Element | null = fo.parentElement;
  while (cur && cur !== topGroup && cur.tagName.toLowerCase() !== 'svg') {
    const { tx, ty } = parseSvgTransformTranslate(cur.getAttribute('transform'));
    x += tx;
    y += ty;
    cur = cur.parentElement;
  }
  return { x, y, w, h };
}

function wrapSvgLinesFallback(text: string, maxCharsPerLine: number, maxLines: number): string[] {
  const cleaned = cleanLatexMathString(text).replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const words = cleaned.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxCharsPerLine) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      if (lines.length >= maxLines) {
        current = '';
        break;
      }
      current = word.length > maxCharsPerLine ? `${word.slice(0, maxCharsPerLine - 1)}…` : word;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  return lines;
}

async function renderSvgElementToImage(
  svgElementId: string,
  options?: SvgExportOptions & { outputFormat?: 'png' | 'jpeg' }
): Promise<{ dataUrl: string; width: number; height: number; bgHex: string; isDark: boolean }> {
  const svgEl = document.getElementById(svgElementId) as unknown as SVGSVGElement | null;
  if (!svgEl) {
    throw new Error(`SVG element with id '${svgElementId}' not found.`);
  }

  if (typeof document !== 'undefined' && 'fonts' in document) {
    try {
      await (document as any).fonts.ready;
    } catch {}
  }

  // Préserver le thème exact affiché à l'écran par défaut (identique à l'UI !)
  const isDark =
    options?.preserveDarkBackground !== undefined
      ? Boolean(options.preserveDarkBackground)
      : Boolean(options?.isDarkCanvas);
  const bgHex = isDark ? '#0B0F1A' : '#FFFFFF';

  const liveTopGroup = svgEl.querySelector(':scope > g') as SVGGElement | null;
  const clone = svgEl.cloneNode(true) as SVGSVGElement;
  const cloneTopGroup = clone.querySelector(':scope > g');
  if (cloneTopGroup) {
    cloneTopGroup.removeAttribute('transform');
  }

  // 1. Calcul exact de l'emprise complète de la carte (indépendant du pan/zoom actuel)
  let minX = 0;
  let minY = 0;
  let width = 1400;
  let height = 900;

  if (options?.bounds && options.bounds.width > 10 && options.bounds.height > 10) {
    const pad = 44;
    minX = Math.floor(options.bounds.minX - pad);
    minY = Math.floor(options.bounds.minY - pad);
    width = Math.ceil(options.bounds.width + pad * 2);
    height = Math.ceil(options.bounds.height + pad * 2);
  } else {
    try {
      const bbox = liveTopGroup ? liveTopGroup.getBBox() : svgEl.getBBox();
      if (bbox && bbox.width > 10 && bbox.height > 10) {
        const pad = 48;
        minX = Math.floor(bbox.x - pad);
        minY = Math.floor(bbox.y - pad);
        width = Math.ceil(bbox.width + pad * 2);
        height = Math.ceil(bbox.height + pad * 2);
      }
    } catch {
      if (svgEl.viewBox?.baseVal && svgEl.viewBox.baseVal.width > 0) {
        width = svgEl.viewBox.baseVal.width;
        height = svgEl.viewBox.baseVal.height;
      } else if (svgEl.clientWidth > 0 && svgEl.clientHeight > 0) {
        width = svgEl.clientWidth;
        height = svgEl.clientHeight;
      }
    }
  }

  // Si mode papier blanc demandé explicitement sur un canevas sombre
  if (options?.isDarkCanvas && !isDark) {
    const darkFills = new Set(['#111827', '#172033', '#151c2c', '#141824', '#151b2b', '#1e293b', '#0b0f1a']);
    clone.querySelectorAll('rect').forEach((rect) => {
      const fill = (rect.getAttribute('fill') || '').trim().toLowerCase();
      if (darkFills.has(fill)) rect.setAttribute('fill', '#FFFFFF');
    });
    clone.querySelectorAll('text').forEach((t) => {
      const fill = (t.getAttribute('fill') || '').trim().toLowerCase();
      if (fill === '#f8fafc' || fill === '#f1f5f9' || fill === '#e2e8f0') {
        t.setAttribute('fill', '#0F172A');
      }
    });
  }

  // 2. Construire l'overlay HTML exact des <foreignObject> (vrai KaTeX, badges, puces, couleurs)
  const liveForeignObjects = Array.from(svgEl.querySelectorAll('foreignObject'));
  let overlayCanvas: HTMLCanvasElement | null = null;

  // Plafond de résolution net et rapide en préservant strictement le ratio width/height
  const maxSide = 3600;
  const minScale = width < 700 || height < 500 ? 1.8 : 1.15;
  const scale = Math.max(minScale, Math.min(2.1, maxSide / Math.max(width, height, 1)));
  const outW = Math.max(100, Math.round(width * scale));
  const outH = Math.max(100, Math.round(height * scale));

  if (liveForeignObjects.length > 0) {
    const overlayHost = document.createElement('div');
    overlayHost.id = 'studycloud-svg-fo-overlay';
    overlayHost.style.position = 'fixed';
    overlayHost.style.left = '-99999px';
    overlayHost.style.top = '0';
    overlayHost.style.width = `${width}px`;
    overlayHost.style.height = `${height}px`;
    overlayHost.style.pointerEvents = 'none';
    overlayHost.style.overflow = 'visible';
    overlayHost.style.background = 'transparent';
    overlayHost.style.zIndex = '-9999';

    for (const fo of liveForeignObjects) {
      const { x, y, w, h } = getForeignObjectCoordsInTopGroup(fo, liveTopGroup);
      const box = document.createElement('div');
      box.style.position = 'absolute';
      box.style.left = `${x - minX}px`;
      box.style.top = `${y - minY}px`;
      box.style.width = `${w}px`;
      box.style.height = `${h}px`;
      box.style.overflow = 'visible';
      box.style.boxSizing = 'border-box';
      box.innerHTML = fo.innerHTML;

      // Si on force un export clair depuis un canevas sombre, adapter uniquement le texte clair non-pilule
      if (options?.isDarkCanvas && !isDark && fo.getAttribute('data-pill') !== 'true') {
        const parentRect = fo.parentElement?.querySelector('rect');
        const parentFill = (parentRect?.getAttribute('fill') || '').toLowerCase();
        const isVivid = parentFill === '#c2410c' || parentFill === '#ea580c' || parentFill === '#0f172a';
        if (!isVivid) {
          box.querySelectorAll<HTMLElement>('.text-white, .text-slate-100, .text-slate-200').forEach((n) => {
            n.style.color = '#0F172A';
          });
        }
      }

      overlayHost.appendChild(box);
    }

    document.body.appendChild(overlayHost);

    try {
      const allowedAncestors = new Set<Node>();
      let anc: Node | null = overlayHost;
      while (anc) {
        allowedAncestors.add(anc);
        anc = anc.parentNode;
      }

      overlayCanvas = await html2canvas(overlayHost, {
        scale,
        useCORS: true,
        allowTaint: false,
        backgroundColor: null,
        logging: false,
        width,
        height,
        windowWidth: width + 40,
        windowHeight: height + 40,
        scrollX: 0,
        scrollY: 0,
        ignoreElements: (el) => {
          if (!el) return false;
          if (allowedAncestors.has(el)) return false;
          const tag = el.tagName?.toUpperCase();
          if (tag === 'HTML' || tag === 'HEAD' || tag === 'STYLE' || tag === 'LINK') return false;
          if (overlayHost.contains(el)) return false;
          return true;
        },
        onclone: (clonedDoc, clonedEl) => {
          prepareClonedDocFast(clonedDoc, clonedEl as HTMLElement, width, 'transparent', overlayHost);
          if (clonedEl) {
            (clonedEl as HTMLElement).style.backgroundColor = 'transparent';
            (clonedEl as HTMLElement).style.height = `${height}px`;
            (clonedEl as HTMLElement).style.position = 'relative';
          }
        },
      });
    } catch (overlayErr) {
      console.warn('[SVG Export] Overlay KaTeX échoué, repli texte SVG:', overlayErr);
      overlayCanvas = null;
    } finally {
      try {
        document.body.removeChild(overlayHost);
      } catch {}
    }
  }

  // 3. Si l'overlay HTML/KaTeX a réussi, retirer simplement les <foreignObject> du squelette SVG ;
  //    sinon, fallback propre vers <text><tspan> multi-lignes.
  const clonedForeignObjects = Array.from(clone.querySelectorAll('foreignObject'));
  if (overlayCanvas) {
    clonedForeignObjects.forEach((fo) => fo.remove());
  } else {
    clonedForeignObjects.forEach((fo) => {
      const x = parseFloat(fo.getAttribute('x') || '0');
      const y = parseFloat(fo.getAttribute('y') || '0');
      const w = Math.max(60, parseFloat(fo.getAttribute('width') || '160'));
      const h = Math.max(24, parseFloat(fo.getAttribute('height') || '44'));
      const rawText = (fo.textContent || '').trim().replace(/\s+/g, ' ');
      const siblingFill = (fo.parentElement?.querySelector('rect')?.getAttribute('fill') || '').toLowerCase();
      const isVivid =
        siblingFill === '#c2410c' ||
        siblingFill === '#0f172a' ||
        siblingFill === '#ea580c' ||
        fo.getAttribute('data-pill') === 'true' ||
        isDark;
      const textColor = isVivid ? '#FFFFFF' : '#0F172A';
      const fontSize = h <= 38 ? 11.5 : 12;
      const maxChars = Math.max(12, Math.floor((w - 14) / (fontSize * 0.56)));
      const lineHeight = fontSize * 1.32;
      const maxLines = Math.max(1, Math.floor((h - 8) / lineHeight));
      const lines = wrapSvgLinesFallback(rawText, maxChars, maxLines);

      const textEl = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      textEl.setAttribute('x', String(x + w / 2));
      textEl.setAttribute('text-anchor', 'middle');
      textEl.setAttribute('fill', textColor);
      textEl.setAttribute('font-family', 'Inter, Segoe UI, Arial, sans-serif');
      textEl.setAttribute('font-weight', h <= 46 ? '700' : '600');
      textEl.setAttribute('font-size', `${fontSize}px`);

      const totalTextH = lines.length * lineHeight;
      const startY = y + (h - totalTextH) / 2 + fontSize * 0.85;
      lines.forEach((line, idx) => {
        const tspan = document.createElementNS('http://www.w3.org/2000/svg', 'tspan');
        tspan.setAttribute('x', String(x + w / 2));
        tspan.setAttribute('y', String(startY + idx * lineHeight));
        tspan.textContent = line;
        textEl.appendChild(tspan);
      });
      fo.parentNode?.replaceChild(textEl, fo);
    });
  }

  // 4. Dessiner Couche 1 (SVG vectoriel) + Couche 2 (HTML/KaTeX overlay) sur le canvas final
  clone.setAttribute('viewBox', `${minX} ${minY} ${width} ${height}`);
  clone.setAttribute('width', String(width));
  clone.setAttribute('height', String(height));
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.style.backgroundColor = bgHex;

  const svgString = new XMLSerializer().serializeToString(clone);
  const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  const svgUrl = URL.createObjectURL(svgBlob);

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = outW;
        canvas.height = outH;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Cannot get canvas 2d context');

        ctx.fillStyle = bgHex;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        if (overlayCanvas) {
          ctx.drawImage(overlayCanvas, 0, 0, canvas.width, canvas.height);
        }
        URL.revokeObjectURL(svgUrl);

        resolve(
          options?.outputFormat === 'jpeg'
            ? canvas.toDataURL('image/jpeg', 0.94)
            : canvas.toDataURL('image/png')
        );
      } catch (err) {
        URL.revokeObjectURL(svgUrl);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(svgUrl);
      reject(new Error("Erreur de conversion de l'image SVG vers le Canvas"));
    };
    img.src = svgUrl;
  });

  return { dataUrl, width: outW, height: outH, bgHex, isDark };
}

export async function exportSvgToPng(
  svgElementId: string,
  docTitle: string,
  options?: SvgExportOptions
): Promise<void> {
  const { dataUrl } = await renderSvgElementToImage(svgElementId, {
    ...options,
    preserveDarkBackground: options?.preserveDarkBackground ?? options?.isDarkCanvas,
    outputFormat: 'png',
  });
  triggerBrowserDownload(dataUrl, makeSafeFilename(docTitle, 'Schema_StudyCloud', 'png'));
}

export async function exportElementToPng(
  elementOrId: HTMLElement | string,
  docTitle: string,
  backgroundColor?: string
): Promise<void> {
  const target = typeof elementOrId === 'string' ? document.getElementById(elementOrId) : elementOrId;
  if (!target) {
    throw new Error('Élément HTML introuvable pour export PNG.');
  }
  const detectedBg = detectEffectiveBackground(target, backgroundColor);
  const { canvas } = await captureElementSinglePass(target, {
    captureWidthPx: Math.max(target.clientWidth || 860, 820),
    backgroundColor: detectedBg.hex,
    scale: 2,
  });
  triggerBrowserDownload(canvas.toDataURL('image/png'), makeSafeFilename(docTitle, 'Infographie_StudyCloud', 'png'));
}

export async function exportSvgToPdf(
  svgElementId: string,
  docTitle: string,
  options?: SvgExportOptions
): Promise<void> {
  try {
    // Préserver exactement le thème vu par l'utilisateur (sombre ou clair) !
    const { dataUrl, width, height, bgHex, isDark } = await renderSvgElementToImage(svgElementId, {
      ...options,
      preserveDarkBackground: options?.preserveDarkBackground ?? options?.isDarkCanvas,
      outputFormat: 'jpeg',
    });

    const pdfDoc = await PDFDocument.create();
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const img = await pdfDoc.embedJpg(dataUrl);

    // Format PDF adaptatif haute lisibilité (minimum A4 Paysage, jusqu'à A2 pour les grandes cartes 4 niveaux)
    const imgRatio = width / Math.max(height, 1);
    const isPortraitMap = imgRatio < 0.85;
    const baseLong = Math.min(1580, Math.max(841.89, Math.max(width, height) * 0.45));
    const pageW = isPortraitMap ? Math.max(595.28, baseLong * imgRatio) : baseLong;
    const pageH = isPortraitMap ? baseLong : Math.max(595.28, baseLong / Math.max(imgRatio, 0.7));

    const margin = 26;
    const headerH = 26;
    const footerH = 22;
    const [r, g, b] = resolveCssColorToRgba(bgHex);
    const bgRgb = rgb(r / 255, g / 255, b / 255);
    const lineRgb = isDark ? rgb(0.22, 0.27, 0.38) : rgb(0.85, 0.85, 0.85);
    const titleRgb = isDark ? rgb(0.95, 0.97, 1) : rgb(0.1, 0.14, 0.22);
    const accentRgb = isDark ? rgb(0.98, 0.58, 0.22) : rgb(0.06, 0.41, 0.63);
    const mutedRgb = isDark ? rgb(0.62, 0.68, 0.78) : rgb(0.45, 0.48, 0.54);

    const page = pdfDoc.addPage([pageW, pageH]);
    page.drawRectangle({ x: 0, y: 0, width: pageW, height: pageH, color: bgRgb });

    page.drawText('STUDYCLOUD  •  CARTOGRAPHIE INTERACTIVE', {
      x: margin,
      y: pageH - 20,
      font: fontBold,
      size: 9,
      color: accentRgb,
    });

    const safeTitle = sanitizeForPdf(docTitle).slice(0, 65);
    page.drawText(safeTitle, {
      x: margin + 235,
      y: pageH - 20,
      font: fontBold,
      size: 9,
      color: titleRgb,
    });

    const dateStr = new Date().toLocaleDateString('fr-FR');
    const dateLabel = `Date : ${dateStr}`;
    page.drawText(dateLabel, {
      x: pageW - margin - fontRegular.widthOfTextAtSize(dateLabel, 8),
      y: pageH - 20,
      font: fontRegular,
      size: 8,
      color: mutedRgb,
    });

    page.drawLine({
      start: { x: margin, y: pageH - headerH },
      end: { x: pageW - margin, y: pageH - headerH },
      thickness: 0.6,
      color: lineRgb,
    });

    const availW = pageW - margin * 2;
    const availH = pageH - headerH - footerH - margin;
    const availRatio = availW / Math.max(availH, 1);

    let renderW = availW;
    let renderH = availH;
    if (imgRatio > availRatio) {
      renderH = availW / imgRatio;
    } else {
      renderW = availH * imgRatio;
    }

    const posX = margin + (availW - renderW) / 2;
    const posY = footerH + margin / 2 + (availH - renderH) / 2;

    page.drawImage(img, { x: posX, y: posY, width: renderW, height: renderH });

    page.drawLine({
      start: { x: margin, y: footerH },
      end: { x: pageW - margin, y: footerH },
      thickness: 0.5,
      color: lineRgb,
    });

    page.drawText('Document genere par StudyCloud - Espace de Creation Interactive', {
      x: margin,
      y: 9,
      font: fontRegular,
      size: 7.5,
      color: mutedRgb,
    });

    const pdfBytes = await pdfDoc.save();
    triggerBrowserDownload(new Blob([pdfBytes], { type: 'application/pdf' }), makeSafeFilename(docTitle, 'Carte_Mentale', 'pdf'));
  } catch (svgErr) {
    console.warn('[exportSvgToPdf] Capture SVG composite échouée, repli vectoriel:', svgErr);
    await buildMultiPagePdfDocument({
      title: docTitle || 'Carte Mentale',
      subtitle: 'Arborescence & Cartographie Conceptuelle',
      themeBadge: 'CARTE MENTALE',
      items: [
        { type: 'heading', text: docTitle || 'Carte Mentale' },
        { type: 'text', text: 'Document généré par StudyCloud.' },
      ],
      filename: `${docTitle || 'Carte_Mentale'}_Export`,
    });
  }
}

// ============================================================================
// EXPORTS SPÉCIALISÉS PAR MODULE (TOUS PIXEL-IDENTIQUES À L'UI EN PRIORITÉ !)
// ============================================================================

export async function exportStudyDocumentPdf(doc: StudyDocumentData): Promise<void> {
  if (typeof document !== 'undefined') {
    const pageIds: string[] = [];
    const maxP = Math.max(doc.totalPages || 0, (doc.pages?.length || 0) + 1, 15);
    for (let i = 1; i <= maxP; i++) {
      if (document.getElementById(`pdf-page-${i}`)) {
        pageIds.push(`pdf-page-${i}`);
      }
    }
    if (pageIds.length > 0) {
      await exportPagesToPdf(pageIds, doc.docTitle || 'Document_Etude');
      return;
    }
  }

  // Repli vectoriel multi-pages dynamique (sans jamais couper la fin de page)
  const items: UniversalPdfItem[] = [];
  doc.pages.forEach((p) => {
    items.push({ type: 'heading', text: p.title || `Chapitre ${p.pageNumber}` });
    p.sections.forEach((sec) => {
      if (sec.heading) items.push({ type: 'subheading', text: sec.heading });
      if (sec.body) items.push({ type: 'text', text: sec.body });
      if (sec.points && sec.points.length > 0) items.push({ type: 'bullet', points: sec.points });
    });
  });

  await buildMultiPagePdfDocument({
    title: doc.docTitle || 'Document Etude',
    subtitle: doc.docSubtitle,
    themeBadge: 'POLYCOPIE DE COURS',
    overview: doc.objective,
    items,
    filename: doc.docTitle || 'Document_Etude',
  });
}

export async function exportResumePdf(summary: any, targetElement?: HTMLElement | null): Promise<void> {
  if (typeof document !== 'undefined') {
    const el =
      targetElement ||
      document.getElementById('resume-document-content') ||
      document.getElementById('module-resume');
    if (el) {
      await exportHtmlElementToPdf(el as HTMLElement, summary.title || 'Fiche_Resume');
      return;
    }
  }

  const items: UniversalPdfItem[] = [];
  if (Array.isArray(summary.sections)) {
    summary.sections.forEach((sec: any, idx: number) => {
      items.push({ type: 'heading', text: `${sec.number || idx + 1}. ${sec.heading || `Section ${idx + 1}`}` });
      if (sec.body) items.push({ type: 'text', text: cleanLatexMathString(sec.body) });
      if (Array.isArray(sec.points) && sec.points.length > 0) {
        items.push({ type: 'bullet', points: sec.points.map((p: string) => cleanLatexMathString(p)) });
      }
    });
  }
  await buildMultiPagePdfDocument({
    title: summary.title || 'Fiche de Synthese',
    subtitle: summary.theme || 'Fiche de Revision StudyCloud',
    themeBadge: summary.theme || 'SYNTHESE DU COURS',
    overview: summary.overview,
    items,
    filename: `${summary.title || 'Fiche'}_Resume`,
  });
}

export async function exportExercicesPdf(data: {
  title: string;
  context?: string;
  questions: any[];
  answers?: Record<string, string[]>;
  correction?: any;
  gradingResult?: any;
  isSubmitted?: boolean;
}): Promise<void> {
  if (typeof document !== 'undefined') {
    const el =
      document.getElementById('exercices-printable-sheet') ||
      document.getElementById('module-exercices-ecrits');
    if (el) {
      await exportHtmlElementToPdf(el, data.title || 'Exercices_Ecrits');
      return;
    }
  }

  const items: UniversalPdfItem[] = [];
  if (data.context) items.push({ type: 'text', text: data.context });
  data.questions.forEach((q: any) => {
    items.push({ type: 'subheading', text: `Question ${q.number || ''} (${q.points || 2.5} pts) : ${q.text || ''}` });
    const userLines = (data.answers?.[q.id] || []).filter((l: string) => l && l.trim().length > 0);
    if (userLines.length > 0) {
      items.push({ type: 'box', title: 'Reponse :', text: userLines.join('\n') });
    }
    if (data.isSubmitted && q.sampleAnswer) {
      items.push({ type: 'box', title: 'Corrige officiel :', text: q.sampleAnswer });
    }
  });

  await buildMultiPagePdfDocument({
    title: data.title || 'Exercices Ecrits',
    themeBadge: 'EXERCICES ECRITS',
    items,
    filename: `${data.title || 'Exercices'}_Ecrits`,
  });
}

export async function exportDevoirCompletPdf(data: {
  title: string;
  discipline?: string;
  durationSeconds?: number;
  sections: any[];
  openAnswers?: any;
  choiceAnswers?: any;
  booleanAnswers?: any;
  gradingResult?: any;
  isSubmitted?: boolean;
}): Promise<void> {
  if (typeof document !== 'undefined') {
    const el =
      document.getElementById('exam-printable-full-content') ||
      document.getElementById('exam-sheet-page-1') ||
      document.querySelector('[id^="exam-sheet-page"]') ||
      document.getElementById('module-devoir-complet');
    if (el) {
      await exportHtmlElementToPdf(el as HTMLElement, data.title || 'Devoir_Examen');
      return;
    }
  }

  const items: UniversalPdfItem[] = [];
  data.sections.forEach((sec: any, sIdx: number) => {
    items.push({ type: 'heading', text: sec.title || `EXERCICE ${sIdx + 1}` });
    if (sec.problem_statement) items.push({ type: 'text', text: sec.problem_statement });
    (sec.questions || []).forEach((q: any) => {
      items.push({ type: 'subheading', text: `${q.number || ''} ${q.texte || q.question || ''} (${q.points || 1} pts)` });
      if (data.isSubmitted && q.sampleAnswer) {
        items.push({ type: 'box', title: 'Corrige :', text: q.sampleAnswer });
      }
    });
  });

  await buildMultiPagePdfDocument({
    title: data.title || 'Devoir Complet Examen',
    themeBadge: data.discipline ? `EXAMEN - ${data.discipline.toUpperCase()}` : 'EXAMEN OFFICIEL',
    items,
    filename: `${data.title || 'Devoir'}_Examen`,
  });
}

export async function exportQuestionnaireTestPdf(data: {
  title: string;
  questions: any[];
  userAnswers?: Record<number, number>;
  score?: number;
  isSubmitted?: boolean;
}): Promise<void> {
  if (typeof document !== 'undefined') {
    const el =
      document.getElementById('module-questionnaire-test') ||
      document.getElementById('questionnaire-test-results-panel');
    if (el) {
      await exportHtmlElementToPdf(el, data.title || 'Questionnaire_Test');
      return;
    }
  }

  const items: UniversalPdfItem[] = [];
  data.questions.forEach((q: any, qIdx: number) => {
    items.push({ type: 'subheading', text: `Question ${qIdx + 1} : ${q.question || ''}` });
    const userChoice = data.userAnswers?.[qIdx];
    const optLines = (q.options || []).map((opt: string, optIdx: number) => {
      const isUser = userChoice === optIdx;
      return `${isUser ? '[X]' : '[ ]'} ${String.fromCharCode(65 + optIdx)}. ${opt}`;
    });
    items.push({ type: 'bullet', points: optLines });
    if (data.isSubmitted) {
      items.push({
        type: 'box',
        title: `Reponse attendue : Option ${String.fromCharCode(65 + (q.correctIndex || 0))}`,
        text: q.explanation || '',
      });
    }
  });

  await buildMultiPagePdfDocument({
    title: data.title || 'Questionnaire Test QCM',
    themeBadge: 'TEST QCM',
    items,
    filename: `${data.title || 'Questionnaire'}_Test`,
  });
}

export async function exportVraiOuFauxTestPdf(data: {
  title: string;
  affirmations: Array<{ id: string; statement: string; isTrue: boolean; explanation?: string }>;
  userAnswers?: Record<string, boolean>;
  score?: number;
  isSubmitted?: boolean;
}): Promise<void> {
  if (typeof document !== 'undefined') {
    const el = document.getElementById('module-vrai-ou-faux-test');
    if (el) {
      await exportHtmlElementToPdf(el, data.title || 'Vrai_ou_Faux_Test');
      return;
    }
  }

  const items: UniversalPdfItem[] = [];
  data.affirmations.forEach((a, idx) => {
    items.push({ type: 'subheading', text: `Affirmation ${idx + 1} : ${a.statement || ''}` });
    const userVal = data.userAnswers?.[a.id];
    const userLabel = userVal === true ? 'VRAI' : userVal === false ? 'FAUX' : 'Non repondu';
    items.push({ type: 'text', text: data.isSubmitted ? `Votre reponse : ${userLabel}` : '[ ] VRAI      [ ] FAUX' });
    if (data.isSubmitted) {
      items.push({
        type: 'box',
        title: `Correction : ${a.isTrue ? 'VRAI' : 'FAUX'}`,
        text: a.explanation || '',
      });
    }
  });

  await buildMultiPagePdfDocument({
    title: data.title || 'Vrai ou Faux Test',
    themeBadge: 'TEST VRAI OU FAUX',
    items,
    filename: `${data.title || 'Vrai_ou_Faux'}_Test`,
  });
}

// ============================================================================
// NETTOYAGE TEXTE & MOTEUR VECTORIEL DE SECOURS (SI DOM INDISPONIBLE)
// ============================================================================

function cleanLatexMathString(text: string): string {
  if (!text) return '';
  let str = text;
  let prev = '';
  let depth = 0;
  while (depth < 8 && str !== prev) {
    prev = str;
    str = str
      .replace(/j\s*\\(?:dfrac|frac)/g, 'j * \\dfrac')
      .replace(/\\(?:dfrac|frac)\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, '($1) / ($2)')
      .replace(/\\(?:sqrt)\s*\{([^{}]+)\}/g, 'sqrt($1)')
      .replace(/\\(?:boxed|underline|textbf|textit|mathrm|mathbf|text|operatorname)\s*\{([^{}]+)\}/g, '$1');
    depth++;
  }
  return str
    .replace(/\\(?:implies|Rightarrow)/g, ' => ')
    .replace(/\\(?:iff|Leftrightarrow)/g, ' <=> ')
    .replace(/\\(?:to|rightarrow)/g, ' -> ')
    .replace(/\\(?:varepsillon|varepsilon|epsilon)/g, 'epsilon')
    .replace(/\\in\b/g, ' in ')
    .replace(/\\omega_0/g, 'w0')
    .replace(/\\omega/g, 'w')
    .replace(/\\Omega_0/g, 'Omega_0')
    .replace(/\\Omega/g, 'Ohm')
    .replace(/\\Delta/g, 'Delta')
    .replace(/\\pi/g, 'pi')
    .replace(/\\tau/g, 'tau')
    .replace(/\\theta/g, 'theta')
    .replace(/\\alpha/g, 'alpha')
    .replace(/\\beta/g, 'beta')
    .replace(/\\gamma/g, 'gamma')
    .replace(/\\lambda/g, 'lambda')
    .replace(/\\mu/g, 'micro')
    .replace(/\\sigma/g, 'sigma')
    .replace(/\\phi/g, 'phi')
    .replace(/\\Phi/g, 'Phi')
    .replace(/\\leq/g, '<=')
    .replace(/\\geq/g, '>=')
    .replace(/\\neq/g, '!=')
    .replace(/\\approx/g, '~=')
    .replace(/\\times/g, ' x ')
    .replace(/\\cdot/g, ' * ')
    .replace(/\\pm/g, '+/-')
    .replace(/\\infty/g, 'inf')
    .replace(/\\left\(/g, '(')
    .replace(/\\right\)/g, ')')
    .replace(/\\left\[/g, '[')
    .replace(/\\right\]/g, ']')
    .replace(/_\{([^{}]+)\}/g, '_$1')
    .replace(/\^\{([^{}]+)\}/g, '^$1')
    .replace(/\$\$/g, '')
    .replace(/\$/g, '')
    .replace(/\\[a-zA-Z]+/g, '')
    .replace(/[{}]/g, '');
}

function sanitizeForPdf(str: string): string {
  if (!str) return '';
  const cleaned = cleanLatexMathString(str);
  return cleaned
    .split('')
    .filter((c) => {
      const code = c.charCodeAt(0);
      return (
        code === 10 ||
        (code >= 32 && code <= 126) ||
        (code >= 160 && code <= 255) ||
        [8364, 338, 339, 352, 353, 376, 381, 382, 8211, 8212, 8216, 8217, 8220, 8221, 8226, 8230].includes(code)
      );
    })
    .join('');
}

function wrapPdfText(text: string, font: PDFFont | any, fontSize: number, maxWidth: number): string[] {
  if (!text) return [];
  const lines: string[] = [];
  const paragraphs = text.split('\n');
  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      lines.push('');
      continue;
    }
    const words = trimmed.split(/\s+/);
    let currentLine = '';
    for (const word of words) {
      const testLine = currentLine ? `${currentLine} ${word}` : word;
      let width = 0;
      try {
        width = font.widthOfTextAtSize(testLine, fontSize);
      } catch {
        width = testLine.length * fontSize * 0.6;
      }
      if (width <= maxWidth) {
        currentLine = testLine;
      } else {
        if (currentLine) lines.push(currentLine);
        currentLine = word;
      }
    }
    if (currentLine) lines.push(currentLine);
  }
  return lines;
}

function truncatePdfText(text: string, font: PDFFont | any, fontSize: number, maxWidth: number): string {
  let clean = sanitizeForPdf(text);
  if (!clean) return '';
  try {
    if (font.widthOfTextAtSize(clean, fontSize) <= maxWidth) return clean;
    while (clean.length > 1 && font.widthOfTextAtSize(clean + '...', fontSize) > maxWidth) {
      clean = clean.slice(0, -1);
    }
    return clean + '...';
  } catch {
    return clean.slice(0, Math.max(1, Math.floor(maxWidth / (fontSize * 0.6)))) + '...';
  }
}

export async function buildMultiPagePdfDocument(options: {
  title: string;
  subtitle?: string;
  themeBadge?: string;
  overview?: string;
  items: UniversalPdfItem[];
  filename: string;
}): Promise<void> {
  const pdfDoc = await PDFDocument.create();
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);

  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const marginX = 42;
  const contentWidth = pageWidth - marginX * 2;
  const pages: any[] = [];

  const createNewPage = (isCover = false) => {
    const page = pdfDoc.addPage([pageWidth, pageHeight]);
    pages.push(page);
    page.drawRectangle({ x: 0, y: 0, width: pageWidth, height: pageHeight, color: rgb(1, 1, 1) });
    if (!isCover) {
      page.drawLine({ start: { x: marginX, y: pageHeight - 42 }, end: { x: marginX + contentWidth, y: pageHeight - 42 }, thickness: 0.6, color: rgb(0.85, 0.85, 0.85) });
      page.drawText('STUDYCLOUD', { x: marginX, y: pageHeight - 34, font: fontBold, size: 8.5, color: rgb(0.06, 0.41, 0.63) });
      page.drawText(truncatePdfText(options.title, fontRegular, 8, contentWidth - 140), { x: marginX + 75, y: pageHeight - 34, font: fontRegular, size: 8, color: rgb(0.45, 0.45, 0.45) });
      page.drawLine({ start: { x: marginX, y: 44 }, end: { x: marginX + contentWidth, y: 44 }, thickness: 0.5, color: rgb(0.85, 0.85, 0.85) });
      page.drawText('Document certifie par StudyCloud', { x: marginX, y: 28, font: fontRegular, size: 7.5, color: rgb(0.5, 0.5, 0.5) });
    }
    return page;
  };

  let currentPage = createNewPage(true);
  currentPage.drawRectangle({ x: marginX, y: pageHeight - 92, width: contentWidth, height: 44, color: rgb(0.06, 0.41, 0.63) });
  currentPage.drawText('STUDYCLOUD', { x: marginX + 16, y: pageHeight - 72, font: fontBold, size: 13, color: rgb(0.98, 0.65, 0.2) });
  currentPage.drawText("DKD TECHNOLOGIES - DOCUMENT OFFICIEL D'ETUDE", { x: marginX + 16, y: pageHeight - 84, font: fontBold, size: 7.5, color: rgb(0.9, 0.95, 0.98) });

  let curY = pageHeight - 130;
  const cleanTitle = sanitizeForPdf(options.title.toUpperCase());
  wrapPdfText(cleanTitle, fontBold, 15, contentWidth - 40).forEach((tl) => {
    const tw = fontBold.widthOfTextAtSize(tl, 15);
    currentPage.drawText(tl, { x: marginX + (contentWidth - tw) / 2, y: curY, font: fontBold, size: 15, color: rgb(0.08, 0.1, 0.15) });
    curY -= 20;
  });

  if (options.subtitle) {
    wrapPdfText(sanitizeForPdf(options.subtitle), fontBold, 10, contentWidth - 60).forEach((sl) => {
      const sw = fontBold.widthOfTextAtSize(sl, 10);
      currentPage.drawText(sl, { x: marginX + (contentWidth - sw) / 2, y: curY, font: fontBold, size: 10, color: rgb(0.06, 0.41, 0.63) });
      curY -= 15;
    });
  }
  curY -= 12;

  for (const item of options.items) {
    if (item.type === 'heading' || item.type === 'subheading') {
      const size = item.type === 'heading' ? 11 : 9.5;
      const lines = wrapPdfText(sanitizeForPdf(item.text || ''), fontBold, size, contentWidth - 16);
      if (curY - lines.length * (size + 4) < 65) {
        currentPage = createNewPage();
        curY = pageHeight - 72;
      }
      lines.forEach((l) => {
        currentPage.drawText(l, { x: marginX + 8, y: curY, font: fontBold, size, color: rgb(0.1, 0.14, 0.22) });
        curY -= size + 4;
      });
      curY -= 4;
    } else if (item.type === 'text') {
      const lines = wrapPdfText(sanitizeForPdf(item.text || ''), fontRegular, 8.5, contentWidth - 16);
      for (const l of lines) {
        if (curY < 60) {
          currentPage = createNewPage();
          curY = pageHeight - 72;
        }
        currentPage.drawText(l, { x: marginX + 8, y: curY, font: fontRegular, size: 8.5, color: rgb(0.18, 0.2, 0.25) });
        curY -= 12;
      }
      curY -= 4;
    } else if (item.type === 'bullet') {
      const pts = item.points || (item.text ? [item.text] : []);
      for (const pt of pts) {
        const lines = wrapPdfText(sanitizeForPdf(pt), fontRegular, 8.5, contentWidth - 28);
        for (let i = 0; i < lines.length; i++) {
          if (curY < 60) {
            currentPage = createNewPage();
            curY = pageHeight - 72;
          }
          if (i === 0) currentPage.drawText('-', { x: marginX + 14, y: curY, font: fontBold, size: 8.5, color: rgb(0.06, 0.41, 0.63) });
          currentPage.drawText(lines[i], { x: marginX + 24, y: curY, font: fontRegular, size: 8.5, color: rgb(0.18, 0.2, 0.25) });
          curY -= 12;
        }
      }
      curY -= 4;
    } else if (item.type === 'box') {
      const lines = wrapPdfText(sanitizeForPdf(item.text || ''), fontRegular, 8.5, contentWidth - 28);
      if (item.title) {
        if (curY < 75) {
          currentPage = createNewPage();
          curY = pageHeight - 72;
        }
        currentPage.drawText(sanitizeForPdf(item.title), { x: marginX + 14, y: curY, font: fontBold, size: 9, color: rgb(0.1, 0.22, 0.5) });
        curY -= 13;
      }
      for (const l of lines) {
        if (curY < 60) {
          currentPage = createNewPage();
          curY = pageHeight - 72;
        }
        currentPage.drawText(l, { x: marginX + 14, y: curY, font: fontRegular, size: 8.5, color: rgb(0.16, 0.2, 0.26) });
        curY -= 12;
      }
      curY -= 8;
    }
  }

  const totalPagesCount = pages.length;
  pages.forEach((page, pIdx) => {
    page.drawText(`Page ${pIdx + 1} / ${totalPagesCount}`, {
      x: marginX + contentWidth - 55,
      y: 28,
      font: fontBold,
      size: 7.5,
      color: rgb(0.3, 0.3, 0.3),
    });
  });

  const pdfBytes = await pdfDoc.save();
  triggerBrowserDownload(new Blob([pdfBytes], { type: 'application/pdf' }), makeSafeFilename(options.filename, 'StudyCloud_Document', 'pdf'));
}
