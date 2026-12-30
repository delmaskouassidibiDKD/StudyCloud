import JSZip from 'jszip';
import * as pdfjsLib from 'pdfjs-dist';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { CreativeDocument, DocBlock, DocSection, TextRun } from '../types/studio';
import { normalizeRuns, sanitizeHexColor } from './richTextRuns';

const WORD_HIGHLIGHT_MAP: Record<string, string> = {
  yellow: '#FEF08A',
  green: '#BBF7D0',
  cyan: '#BAE6FD',
  magenta: '#FBCFE8',
  pink: '#FBCFE8',
  blue: '#BFDBFE',
  red: '#FECACA',
  lightGray: '#E2E8F0',
  darkYellow: '#FDE047',
};

function cleanFilenameTitle(fileName: string): string {
  return fileName
    .replace(/\.(pdf|docx)$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function makeId(prefix: string, idx: number): string {
  return `${prefix}-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`;
}

/**
 * Render Page 1 of a PDF into a lightweight JPEG thumbnail data URL
 * so `Mes créations` shows the real imported document cover/page.
 */
export async function renderPdfFirstPageThumbnail(
  pdfDoc: PDFDocumentProxy
): Promise<string | undefined> {
  try {
    const page = await pdfDoc.getPage(1);
    const baseVp = page.getViewport({ scale: 1 });
    const targetWidth = 280;
    const scale = Math.min(1.2, Math.max(0.25, targetWidth / Math.max(1, baseVp.width)));
    const vp = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(vp.width));
    canvas.height = Math.max(1, Math.floor(vp.height));
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    return canvas.toDataURL('image/jpeg', 0.72);
  } catch {
    return undefined;
  }
}

interface PositionedLine {
  y: number;
  fontSize: number;
  text: string;
}

/**
 * Extract structured sections (headings, paragraphs, bullet lists) from an open PDFDocumentProxy
 * into a lightweight, immediately editable CreativeDocument.
 */
export async function extractPdfToEditableDocument(
  pdfDoc: PDFDocumentProxy,
  fileName: string,
  maxPages = 60
): Promise<CreativeDocument> {
  const title = cleanFilenameTitle(fileName) || 'Document PDF importé';
  const pageLimit = Math.min(pdfDoc.numPages, maxPages);
  const sections: DocSection[] = [];

  for (let p = 1; p <= pageLimit; p++) {
    const page = await pdfDoc.getPage(p);
    const textContent = await page.getTextContent();

    // Group PDF text items into horizontal visual lines by Y coordinate
    const lines: PositionedLine[] = [];
    for (const rawItem of textContent.items) {
      if (!('str' in rawItem) || !('transform' in rawItem)) continue;
      const str = rawItem.str;
      if (!str || !str.trim()) continue;
      const t = rawItem.transform as number[];
      const y = Math.round(t[5]);
      const fontSize = Math.max(8, Math.round(Math.hypot(t[0], t[1]) || rawItem.height || 11));

      const existing = lines.find((l) => Math.abs(l.y - y) <= Math.max(3, fontSize * 0.45));
      if (existing) {
        existing.text = `${existing.text} ${str.trim()}`.replace(/\s+/g, ' ').trim();
        existing.fontSize = Math.max(existing.fontSize, fontSize);
      } else {
        lines.push({ y, fontSize, text: str.trim() });
      }
    }

    // Sort top-to-bottom (PDF Y grows upward)
    lines.sort((a, b) => b.y - a.y);

    // Compute median body font size for this page to detect headings accurately
    const sizes = lines.map((l) => l.fontSize).sort((a, b) => a - b);
    const medianSize = sizes.length > 0 ? sizes[Math.floor(sizes.length / 2)] : 11;

    const blocks: DocBlock[] = [];
    let currentParagraph: string[] = [];
    let currentBullets: string[] = [];
    let prevY: number | null = null;
    let detectedPageTitle = '';

    const flushParagraph = () => {
      if (currentParagraph.length > 0) {
        const text = currentParagraph.join(' ').replace(/\s+/g, ' ').trim();
        if (text) {
          blocks.push({
            id: makeId(`p${p}-par`, blocks.length),
            type: 'paragraph',
            text,
          });
        }
        currentParagraph = [];
      }
    };

    const flushBullets = () => {
      if (currentBullets.length > 0) {
        blocks.push({
          id: makeId(`p${p}-bul`, blocks.length),
          type: 'bullets',
          items: [...currentBullets],
        });
        currentBullets = [];
      }
    };

    for (const line of lines) {
      const text = line.text.trim();
      if (!text) continue;

      // Skip standalone page numbers at very bottom
      if (/^\d{1,3}$/.test(text) && line.y < 75) continue;

      const isBullet = /^[•●▪◦\-–—*]\s+/.test(text);
      const isHeading =
        !isBullet &&
        text.length <= 120 &&
        (line.fontSize >= medianSize * 1.22 ||
          (/^(CHAPITRE|PARTIE|SECTION|INTRODUCTION|CONCLUSION|SOMMAIRE|RÉSUMÉ|ANNEXE|[IVX]+\.|[0-9]+\.[0-9]*\s+[A-ZÀ-Ü])/i.test(
            text
          ) &&
            text.length <= 95));

      const bigVerticalGap = prevY !== null && Math.abs(prevY - line.y) > medianSize * 2.1;
      prevY = line.y;

      if (isHeading) {
        flushParagraph();
        flushBullets();
        if (!detectedPageTitle && blocks.length === 0) {
          detectedPageTitle = text;
        } else {
          blocks.push({
            id: makeId(`p${p}-hd`, blocks.length),
            type: 'heading',
            text,
          });
        }
      } else if (isBullet) {
        flushParagraph();
        currentBullets.push(text.replace(/^[•●▪◦\-–—*]\s+/, '').trim());
      } else {
        flushBullets();
        if (bigVerticalGap && currentParagraph.length > 0) {
          flushParagraph();
        }
        currentParagraph.push(text);
      }
    }

    flushParagraph();
    flushBullets();

    if (blocks.length === 0 && !detectedPageTitle) {
      blocks.push({
        id: makeId(`p${p}-empty`, 0),
        type: 'paragraph',
        text: `Page ${p} (page illustrée ou sans texte détecté — cliquez ici pour saisir du contenu).`,
      });
    } else if (blocks.length === 0 && detectedPageTitle) {
      blocks.push({
        id: makeId(`p${p}-solo`, 0),
        type: 'paragraph',
        text: detectedPageTitle,
      });
    }

    sections.push({
      id: makeId(`sec-pdf-${p}`, p),
      title: detectedPageTitle || `Page ${p}`,
      blocks,
    });
  }

  if (pdfDoc.numPages > maxPages) {
    sections.push({
      id: makeId('sec-pdf-note', maxPages + 1),
      title: 'Suite du document',
      blocks: [
        {
          id: makeId('blk-note', 0),
          type: 'paragraph',
          text: `Les ${maxPages} premières pages ont été converties pour une édition fluide. Le fichier complet (${pdfDoc.numPages} pages) reste accessible dans l’onglet Original.`,
        },
      ],
    });
  }

  return {
    title,
    subtitle: `Importé depuis ${fileName} (${pdfDoc.numPages} pages)`,
    author: 'Plume Studio',
    organization: '',
    dateLabel: new Date().toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }),
    category: 'rapport',
    theme: 'moderne',
    orientation: 'portrait',
    showBorder: false,
    showCover: false,
    accentColor: '#1E3A8A',
    sections:
      sections.length > 0
        ? sections
        : [
            {
              id: makeId('sec-default', 0),
              title: 'Page 1',
              blocks: [{ id: makeId('blk-default', 0), type: 'paragraph', text: '' }],
            },
          ],
  };
}

function getLocalTagName(el: Element): string {
  const idx = el.tagName.indexOf(':');
  return idx >= 0 ? el.tagName.slice(idx + 1) : el.tagName;
}

function findDirectChild(parent: Element, localName: string): Element | null {
  for (let i = 0; i < parent.children.length; i++) {
    const child = parent.children[i];
    if (getLocalTagName(child) === localName) return child;
  }
  return null;
}

function getAttr(el: Element | null, localAttr: string): string | null {
  if (!el) return null;
  for (let i = 0; i < el.attributes.length; i++) {
    const attr = el.attributes[i];
    const name = attr.name.includes(':') ? attr.name.split(':')[1] : attr.name;
    if (name === localAttr) return attr.value;
  }
  return null;
}

function extractRunsFromWordParagraph(pEl: Element): {
  runs: TextRun[];
  plainText: string;
  align?: 'left' | 'center' | 'right' | 'justify';
  isHeading: boolean;
  isListItem: boolean;
  hasPageBreak: boolean;
} {
  const pPr = findDirectChild(pEl, 'pPr');
  const pStyleVal = getAttr(pPr ? findDirectChild(pPr, 'pStyle') : null, 'val') || '';
  const jcVal = getAttr(pPr ? findDirectChild(pPr, 'jc') : null, 'val') || '';
  const hasNumPr = Boolean(pPr && findDirectChild(pPr, 'numPr'));
  const hasPageBreakBefore = Boolean(pPr && findDirectChild(pPr, 'pageBreakBefore'));

  const isHeading = /^(Heading|Titre|Title|Subtitle|Sous-titre|H[1-4])/i.test(pStyleVal);
  const align: 'left' | 'center' | 'right' | 'justify' | undefined =
    jcVal === 'center'
      ? 'center'
      : jcVal === 'right'
        ? 'right'
        : jcVal === 'both' || jcVal === 'distribute'
          ? 'justify'
          : jcVal === 'left'
            ? 'left'
            : undefined;

  const rawRuns: TextRun[] = [];
  let hasPageBreak = hasPageBreakBefore;

  const walkNode = (node: Element) => {
    const tag = getLocalTagName(node);
    if (tag === 'r') {
      const rPr = findDirectChild(node, 'rPr');
      const bold = Boolean(rPr && findDirectChild(rPr, 'b') && getAttr(findDirectChild(rPr, 'b'), 'val') !== '0');
      const italic = Boolean(rPr && findDirectChild(rPr, 'i') && getAttr(findDirectChild(rPr, 'i'), 'val') !== '0');
      const uEl = rPr ? findDirectChild(rPr, 'u') : null;
      const underline = Boolean(uEl && getAttr(uEl, 'val') !== 'none');
      const colorVal = getAttr(rPr ? findDirectChild(rPr, 'color') : null, 'val');
      const color =
        colorVal && colorVal.toLowerCase() !== 'auto'
          ? sanitizeHexColor(`#${colorVal.replace('#', '')}`)
          : undefined;
      const hiVal = getAttr(rPr ? findDirectChild(rPr, 'highlight') : null, 'val');
      const shdFill = getAttr(rPr ? findDirectChild(rPr, 'shd') : null, 'fill');
      const highlight =
        (hiVal && WORD_HIGHLIGHT_MAP[hiVal]) ||
        (shdFill && shdFill.toLowerCase() !== 'auto' && shdFill.toUpperCase() !== 'FFFFFF'
          ? sanitizeHexColor(`#${shdFill.replace('#', '')}`)
          : undefined);

      let chunk = '';
      for (let i = 0; i < node.children.length; i++) {
        const ch = node.children[i];
        const chTag = getLocalTagName(ch);
        if (chTag === 't') {
          chunk += ch.textContent ?? '';
        } else if (chTag === 'tab') {
          chunk += '    ';
        } else if (chTag === 'br') {
          if (getAttr(ch, 'type') === 'page') {
            hasPageBreak = true;
          } else {
            chunk += '\n';
          }
        }
      }
      if (chunk) {
        rawRuns.push({
          text: chunk,
          ...(bold ? { bold: true } : {}),
          ...(italic ? { italic: true } : {}),
          ...(underline ? { underline: true } : {}),
          ...(color ? { color } : {}),
          ...(highlight ? { highlight } : {}),
        });
      }
      return;
    }

    if (tag === 'hyperlink' || tag === 'ins' || tag === 'smartTag') {
      for (let i = 0; i < node.children.length; i++) {
        walkNode(node.children[i]);
      }
    }
  };

  for (let i = 0; i < pEl.children.length; i++) {
    walkNode(pEl.children[i]);
  }

  const normalized = normalizeRuns(rawRuns);
  const plainText = normalized.map((r) => r.text).join('').trim();

  return {
    runs: normalized,
    plainText,
    align,
    isHeading,
    isListItem: hasNumPr,
    hasPageBreak,
  };
}

/**
 * Parse a Word (.docx) binary file directly in the browser using JSZip + DOMParser
 * into a lightweight, immediately editable CreativeDocument preserving text styling & tables.
 */
export async function extractDocxToEditableDocument(
  bytes: Uint8Array,
  fileName: string
): Promise<CreativeDocument> {
  const zip = await JSZip.loadAsync(bytes);
  const docXmlFile = zip.file('word/document.xml');
  if (!docXmlFile) {
    throw new Error('Fichier Word (.docx) invalide ou corrompu.');
  }

  const xmlText = await docXmlFile.async('string');
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(xmlText, 'application/xml');
  const parseError = xmlDoc.querySelector('parsererror');
  if (parseError) {
    throw new Error('Impossible d’analyser le contenu XML de ce fichier Word.');
  }

  const body = Array.from(xmlDoc.documentElement.children).find(
    (el) => getLocalTagName(el) === 'body'
  );
  if (!body) {
    throw new Error('Contenu du document Word introuvable.');
  }

  const fallbackTitle = cleanFilenameTitle(fileName) || 'Document Word importé';
  const sections: DocSection[] = [];
  let currentSection: DocSection = {
    id: makeId('sec-docx', 0),
    title: fallbackTitle,
    blocks: [],
  };
  let bulletBuffer: string[] = [];
  let detectedDocTitle = '';

  const flushBullets = () => {
    if (bulletBuffer.length > 0) {
      currentSection.blocks.push({
        id: makeId('blk-docx-bul', currentSection.blocks.length),
        type: 'bullets',
        items: [...bulletBuffer],
      });
      bulletBuffer = [];
    }
  };

  const pushCurrentSectionIfNeeded = (nextTitle: string) => {
    flushBullets();
    if (currentSection.blocks.length > 0) {
      sections.push(currentSection);
      currentSection = {
        id: makeId('sec-docx', sections.length),
        title: nextTitle,
        blocks: [],
      };
    } else {
      currentSection.title = nextTitle;
    }
  };

  for (let i = 0; i < body.children.length; i++) {
    const child = body.children[i];
    const tag = getLocalTagName(child);

    if (tag === 'p') {
      const info = extractRunsFromWordParagraph(child);
      if (info.hasPageBreak && currentSection.blocks.length > 0) {
        pushCurrentSectionIfNeeded(info.plainText || `Page ${sections.length + 2}`);
        if (info.isHeading && info.plainText) continue;
      }

      if (!info.plainText) continue;

      if (!detectedDocTitle && sections.length === 0 && currentSection.blocks.length === 0 && info.plainText.length <= 110) {
        detectedDocTitle = info.plainText;
        currentSection.title = info.plainText;
        continue;
      }

      if (info.isHeading) {
        if (currentSection.blocks.length >= 6) {
          pushCurrentSectionIfNeeded(info.plainText);
        } else {
          flushBullets();
          currentSection.blocks.push({
            id: makeId('blk-docx-hd', currentSection.blocks.length),
            type: 'heading',
            text: info.plainText,
            runs: info.runs,
            style: info.align ? { align: info.align } : undefined,
          });
        }
      } else if (info.isListItem || /^[•●▪◦\-–—*]\s+/.test(info.plainText)) {
        bulletBuffer.push(info.plainText.replace(/^[•●▪◦\-–—*]\s+/, '').trim());
      } else {
        flushBullets();
        currentSection.blocks.push({
          id: makeId('blk-docx-par', currentSection.blocks.length),
          type: 'paragraph',
          text: info.plainText,
          runs: info.runs,
          style: info.align ? { align: info.align } : undefined,
        });
      }
    } else if (tag === 'tbl') {
      flushBullets();
      const rows: string[][] = [];
      for (let r = 0; r < child.children.length; r++) {
        const tr = child.children[r];
        if (getLocalTagName(tr) !== 'tr') continue;
        const cells: string[] = [];
        for (let c = 0; c < tr.children.length; c++) {
          const tc = tr.children[c];
          if (getLocalTagName(tc) !== 'tc') continue;
          const cellParts: string[] = [];
          for (let k = 0; k < tc.children.length; k++) {
            const p = tc.children[k];
            if (getLocalTagName(p) === 'p') {
              const t = extractRunsFromWordParagraph(p).plainText;
              if (t) cellParts.push(t);
            }
          }
          cells.push(cellParts.join(' '));
        }
        if (cells.length > 0) rows.push(cells);
      }
      if (rows.length > 0) {
        const colCount = Math.max(...rows.map((r) => r.length));
        const normalizedRows = rows.map((r) =>
          Array.from({ length: colCount }, (_, idx) => r[idx] ?? '')
        );
        const [headers, ...bodyRows] = normalizedRows;
        currentSection.blocks.push({
          id: makeId('blk-docx-tbl', currentSection.blocks.length),
          type: 'table',
          table: {
            headers,
            rows: bodyRows.length > 0 ? bodyRows : [headers.map(() => '')],
          },
        });
      }
    }
  }

  flushBullets();
  if (currentSection.blocks.length > 0 || sections.length === 0) {
    if (currentSection.blocks.length === 0) {
      currentSection.blocks.push({
        id: makeId('blk-docx-empty', 0),
        type: 'paragraph',
        text: 'Document Word importé — cliquez ici pour commencer à modifier.',
      });
    }
    sections.push(currentSection);
  }

  return {
    title: detectedDocTitle || fallbackTitle,
    subtitle: `Importé depuis ${fileName}`,
    author: 'Plume Studio',
    organization: '',
    dateLabel: new Date().toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }),
    category: 'rapport',
    theme: 'moderne',
    orientation: 'portrait',
    showBorder: false,
    showCover: false,
    accentColor: '#1E3A8A',
    sections,
  };
}
