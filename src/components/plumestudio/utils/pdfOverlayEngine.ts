import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { PdfInsertedPage, PdfOverlayItem, TableBlockData } from '../types/studio';

function multiplyPdfTransform(m1: number[], m2: number[]): number[] {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

export interface LocatedPdfTextBox {
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  fontSizePt: number;
  matchedText: string;
}

function hexToRgbTuple(hex?: string, fallback: [number, number, number] = [0.09, 0.12, 0.2]): [number, number, number] {
  if (!hex) return fallback;
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return fallback;
  return [
    parseInt(clean.slice(0, 2), 16) / 255,
    parseInt(clean.slice(2, 4), 16) / 255,
    parseInt(clean.slice(4, 6), 16) / 255,
  ];
}

function toWinAnsiSafe(text: string): string {
  return String(text || '')
    .replace(/[\u2018\u2019\u201A]/g, "'")
    .replace(/[\u201C\u201D\u201E]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00A0|\u202F/g, ' ')
    .replace(/\u2022/g, '-')
    .replace(/[^\x09\x0A\x0D\x20-\xFF]/g, ' ');
}

function normalizeForMatch(s: string): string {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Localise automatiquement la zone exacte (xPct, yPct, wPct, hPct, fontSizePt)
 * d'une phrase ou d'un mot sur une vraie page PDF via pdfjs-dist.
 * Permet à l'IA et à l'utilisateur de remplacer un texte en place sans toucher au reste du design.
 */
export async function findTextBoxOnPdfPage(
  pdfDoc: PDFDocumentProxy,
  pageNumber: number,
  searchText: string
): Promise<LocatedPdfTextBox | null> {
  const cleanSearch = searchText.trim();
  if (!cleanSearch || pageNumber < 1 || pageNumber > pdfDoc.numPages) return null;

  try {
    const page = await pdfDoc.getPage(pageNumber);
    const viewport = page.getViewport({ scale: 1 });
    const pageW = Math.max(1, viewport.width);
    const pageH = Math.max(1, viewport.height);
    const content = await page.getTextContent();

    interface SpanRect {
      str: string;
      left: number;
      top: number;
      right: number;
      bottom: number;
      fontSize: number;
    }

    const spans: SpanRect[] = [];
    for (const rawItem of content.items) {
      if (!('str' in rawItem) || !rawItem.str || !rawItem.str.trim()) continue;
      const tx = multiplyPdfTransform(viewport.transform, rawItem.transform);
      const fontSize = Math.max(7, Math.hypot(tx[2], tx[3]) || rawItem.height || 11);
      const left = tx[4];
      const top = tx[5] - fontSize * 0.92;
      const width = Math.max(4, rawItem.width || rawItem.str.length * fontSize * 0.52);
      const height = fontSize * 1.25;
      spans.push({
        str: rawItem.str,
        left,
        top,
        right: left + width,
        bottom: top + height,
        fontSize,
      });
    }

    if (spans.length === 0) return null;

    const targetNorm = normalizeForMatch(cleanSearch);
    if (!targetNorm) return null;

    // 1. Direct single-span match (fastest and most precise)
    for (const sp of spans) {
      const spNorm = normalizeForMatch(sp.str);
      if (spNorm.includes(targetNorm)) {
        const ratioStart = spNorm.indexOf(targetNorm) / Math.max(1, spNorm.length);
        const ratioLen = Math.min(1, targetNorm.length / Math.max(1, spNorm.length));
        const spW = sp.right - sp.left;
        const subLeft = sp.left + spW * ratioStart;
        const subW = Math.max(24, spW * ratioLen + 6);
        return {
          xPct: Math.max(0, Math.min(96, ((subLeft - 2) / pageW) * 100)),
          yPct: Math.max(0, Math.min(96, ((sp.top - 1) / pageH) * 100)),
          wPct: Math.max(4, Math.min(98, ((subW + 4) / pageW) * 100)),
          hPct: Math.max(1.8, Math.min(40, (((sp.bottom - sp.top) + 3) / pageH) * 100)),
          fontSizePt: Number(sp.fontSize.toFixed(1)),
          matchedText: sp.str,
        };
      }
    }

    // 2. Multi-span sliding window match (handles words split across adjacent PDF text items)
    let joined = '';
    const charToSpan: number[] = [];
    for (let i = 0; i < spans.length; i++) {
      const sNorm = normalizeForMatch(spans[i].str);
      if (!sNorm) continue;
      if (joined.length > 0) {
        joined += ' ';
        charToSpan.push(i);
      }
      for (let c = 0; c < sNorm.length; c++) {
        joined += sNorm[c];
        charToSpan.push(i);
      }
    }

    const matchPos = joined.indexOf(targetNorm);
    if (matchPos >= 0) {
      const startSpanIdx = charToSpan[matchPos] ?? 0;
      const endSpanIdx = charToSpan[Math.min(charToSpan.length - 1, matchPos + targetNorm.length - 1)] ?? startSpanIdx;
      const involved = spans.slice(startSpanIdx, endSpanIdx + 1);
      if (involved.length > 0) {
        const minL = Math.min(...involved.map((s) => s.left)) - 2;
        const minT = Math.min(...involved.map((s) => s.top)) - 1;
        const maxR = Math.max(...involved.map((s) => s.right)) + 4;
        const maxB = Math.max(...involved.map((s) => s.bottom)) + 2;
        const avgFont = involved.reduce((a, s) => a + s.fontSize, 0) / involved.length;
        return {
          xPct: Math.max(0, Math.min(96, (minL / pageW) * 100)),
          yPct: Math.max(0, Math.min(96, (minT / pageH) * 100)),
          wPct: Math.max(5, Math.min(98, ((maxR - minL) / pageW) * 100)),
          hPct: Math.max(2, Math.min(50, ((maxB - minT) / pageH) * 100)),
          fontSizePt: Number(avgFont.toFixed(1)),
          matchedText: involved.map((s) => s.str).join(' '),
        };
      }
    }

    // 3. Best keyword line fallback (if exact string had minor OCR differences)
    const keywords = targetNorm.split(' ').filter((w) => w.length >= 4);
    if (keywords.length > 0) {
      let bestIdx = -1;
      let bestScore = 0;
      for (let i = 0; i < spans.length; i++) {
        const spNorm = normalizeForMatch(spans[i].str);
        const hits = keywords.filter((kw) => spNorm.includes(kw)).length;
        if (hits > bestScore) {
          bestScore = hits;
          bestIdx = i;
        }
      }
      if (bestIdx >= 0 && bestScore >= Math.max(1, Math.ceil(keywords.length * 0.5))) {
        const sp = spans[bestIdx];
        return {
          xPct: Math.max(0, Math.min(95, ((sp.left - 2) / pageW) * 100)),
          yPct: Math.max(0, Math.min(95, ((sp.top - 1) / pageH) * 100)),
          wPct: Math.max(12, Math.min(96, ((sp.right - sp.left + 8) / pageW) * 100)),
          hPct: Math.max(2.2, Math.min(40, ((sp.bottom - sp.top + 3) / pageH) * 100)),
          fontSizePt: Number(sp.fontSize.toFixed(1)),
          matchedText: sp.str,
        };
      }
    }

    return null;
  } catch {
    return null;
  }
}

async function fetchImageBytesAsPngOrJpg(urlOrDataUrl: string): Promise<{ bytes: Uint8Array; kind: 'png' | 'jpg' } | null> {
  try {
    // Handle direct data URL or signed StudyCloud R2 URL
    const resp = await fetch(urlOrDataUrl);
    if (!resp.ok) return null;
    const ct = (resp.headers.get('content-type') || '').toLowerCase();
    const rawBuf = new Uint8Array(await resp.arrayBuffer());

    if (ct.includes('image/jpeg') || ct.includes('image/jpg') || (rawBuf[0] === 0xff && rawBuf[1] === 0xd8)) {
      return { bytes: rawBuf, kind: 'jpg' };
    }
    if (ct.includes('image/png') || (rawBuf[0] === 0x89 && rawBuf[1] === 0x50)) {
      return { bytes: rawBuf, kind: 'png' };
    }

    // Rasterize SVG or WebP to high-DPI PNG using browser Canvas so pdf-lib embeds it crisply
    if (typeof document !== 'undefined') {
      const blob = new Blob([rawBuf], { type: ct || 'image/svg+xml' });
      const objUrl = URL.createObjectURL(blob);
      try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.crossOrigin = 'anonymous';
          el.onload = () => resolve(el);
          el.onerror = reject;
          el.src = objUrl;
        });
        const w = Math.max(120, Math.min(1600, img.naturalWidth || 800));
        const h = Math.max(120, Math.min(1600, img.naturalHeight || 600));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;
        ctx.drawImage(img, 0, 0, w, h);
        const pngDataUrl = canvas.toDataURL('image/png');
        const b64 = pngDataUrl.split(',')[1] || '';
        const bin = atob(b64);
        const out = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        return { bytes: out, kind: 'png' };
      } finally {
        URL.revokeObjectURL(objUrl);
      }
    }
    return null;
  } catch {
    return null;
  }
}

function wrapTextLines(
  text: string,
  font: any,
  fontSize: number,
  maxWidth: number
): string[] {
  const safe = toWinAnsiSafe(text);
  const paragraphs = safe.split(/\r?\n/);
  const lines: string[] = [];
  const limit = Math.max(20, maxWidth);

  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let current = words[0];
    for (let i = 1; i < words.length; i++) {
      const candidate = `${current} ${words[i]}`;
      if (font.widthOfTextAtSize(candidate, fontSize) <= limit) {
        current = candidate;
      } else {
        lines.push(current);
        current = words[i];
      }
    }
    lines.push(current);
  }
  return lines;
}

function drawTableOnPdfPage(
  page: any,
  table: TableBlockData,
  x: number,
  yTop: number,
  width: number,
  pageH: number,
  regularFont: any,
  boldFont: any,
  accentHex = '#1E3A8A'
) {
  const cols = Math.max(1, table.headers.length);
  const colW = width / cols;
  const rowH = 20;
  const accent = hexToRgbTuple(accentHex, [0.12, 0.23, 0.54]);

  // Header row
  const headerYBottom = pageH - yTop - rowH;
  page.drawRectangle({
    x,
    y: headerYBottom,
    width,
    height: rowH,
    color: rgb(accent[0], accent[1], accent[2]),
  });
  for (let c = 0; c < cols; c++) {
    const txt = toWinAnsiSafe(table.headers[c] || '').slice(0, 32);
    page.drawText(txt, {
      x: x + c * colW + 5,
      y: headerYBottom + 6,
      size: 8.5,
      font: boldFont,
      color: rgb(1, 1, 1),
    });
  }

  // Body rows
  const rows = Array.isArray(table.rows) ? table.rows.slice(0, 20) : [];
  for (let r = 0; r < rows.length; r++) {
    const rowYBottom = headerYBottom - (r + 1) * rowH;
    if (rowYBottom < 24) break;
    page.drawRectangle({
      x,
      y: rowYBottom,
      width,
      height: rowH,
      color: r % 2 === 0 ? rgb(1, 1, 1) : rgb(0.96, 0.97, 0.99),
      borderColor: rgb(0.84, 0.87, 0.92),
      borderWidth: 0.5,
    });
    for (let c = 0; c < cols; c++) {
      const cell = toWinAnsiSafe(rows[r]?.[c] || '').slice(0, 36);
      page.drawText(cell, {
        x: x + c * colW + 5,
        y: rowYBottom + 6,
        size: 8,
        font: regularFont,
        color: rgb(0.12, 0.16, 0.23),
      });
    }
  }
}

/**
 * Fusionne le VRAI PDF original avec toutes les modifications visuelles de la
 * Version modifiée (patchs texte, zones de texte, dessins, formes, tableaux,
 * images collées/générées et pages insérées) sans JAMAIS déformer les pages d'origine.
 */
/**
 * Extrait le texte d'une page PDF ligne par ligne (en regroupant les spans par coordonnée Y)
 * pour que l'assistant IA lise le PDF exactement comme un humain et puisse cibler
 * précisément n'importe quelle phrase dans `REPLACE_TEXT`.
 */
export async function extractStructuredPdfPageText(
  pdfDoc: PDFDocumentProxy,
  pageNumber: number
): Promise<string> {
  if (pageNumber < 1 || pageNumber > pdfDoc.numPages) return '';
  try {
    const page = await pdfDoc.getPage(pageNumber);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();

    interface LineItem {
      str: string;
      x: number;
      y: number;
      fs: number;
    }
    const items: LineItem[] = [];
    for (const raw of content.items) {
      if (!('str' in raw) || !raw.str || !raw.str.trim()) continue;
      const tx = multiplyPdfTransform(viewport.transform, raw.transform);
      const fs = Math.max(6, Math.hypot(tx[2], tx[3]) || raw.height || 11);
      items.push({ str: raw.str, x: tx[4], y: tx[5], fs });
    }
    if (items.length === 0) return '';

    items.sort((a, b) => (Math.abs(a.y - b.y) > Math.max(a.fs, b.fs) * 0.55 ? a.y - b.y : a.x - b.x));

    const lines: string[] = [];
    let currentLine: LineItem[] = [];
    for (const it of items) {
      const prev = currentLine[currentLine.length - 1];
      if (!prev || Math.abs(it.y - prev.y) <= Math.max(prev.fs, it.fs) * 0.55) {
        currentLine.push(it);
      } else {
        currentLine.sort((a, b) => a.x - b.x);
        lines.push(currentLine.map((s) => s.str).join(' ').replace(/\s+/g, ' ').trim());
        currentLine = [it];
      }
    }
    if (currentLine.length > 0) {
      currentLine.sort((a, b) => a.x - b.x);
      lines.push(currentLine.map((s) => s.str).join(' ').replace(/\s+/g, ' ').trim());
    }
    return lines.filter(Boolean).join('\n');
  } catch {
    return '';
  }
}

/**
 * Construit un aperçu multi-pages du PDF (jusqu'à 12 pages) pour que l'IA puisse
 * naviguer et manipuler toutes les pages du document et pas seulement la page courante.
 */
export async function extractMultiPagePdfOutline(
  pdfDoc: PDFDocumentProxy,
  maxPages = 12
): Promise<string> {
  const count = Math.min(pdfDoc.numPages, maxPages);
  const parts: string[] = [];
  for (let p = 1; p <= count; p++) {
    const txt = await extractStructuredPdfPageText(pdfDoc, p);
    const snippet = txt.split('\n').slice(0, 6).join(' | ').slice(0, 320);
    parts.push(`Page ${p}: ${snippet || '(page visuelle / image sans texte brut)'}`);
  }
  if (pdfDoc.numPages > count) {
    parts.push(`... (${pdfDoc.numPages - count} page(s) supplémentaires)`);
  }
  return parts.join('\n');
}

export async function exportPatchedPdfWithOverlays(
  originalPdfBytes: Uint8Array,
  overlays: PdfOverlayItem[],
  insertedPages: PdfInsertedPage[] = []
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.load(originalPdfBytes, { ignoreEncryption: true });
  const regularFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const italicFont = await pdfDoc.embedFont(StandardFonts.HelveticaOblique);
  const boldItalicFont = await pdfDoc.embedFont(StandardFonts.HelveticaBoldOblique);
  const serifRegular = await pdfDoc.embedFont(StandardFonts.TimesRoman);
  const serifBold = await pdfDoc.embedFont(StandardFonts.TimesRomanBold);
  const serifItalic = await pdfDoc.embedFont(StandardFonts.TimesRomanItalic);
  const monoRegular = await pdfDoc.embedFont(StandardFonts.Courier);
  const monoBold = await pdfDoc.embedFont(StandardFonts.CourierBold);

  const pickPdfFont = (ov: PdfOverlayItem) => {
    const fam = String(ov.fontFamily || '').toLowerCase();
    if (fam.includes('times') || fam.includes('georgia') || fam.includes('cambria') || fam.includes('garamond')) {
      return ov.bold ? serifBold : ov.italic ? serifItalic : serifRegular;
    }
    if (fam.includes('courier') || fam.includes('mono')) {
      return ov.bold ? monoBold : monoRegular;
    }
    if (ov.bold && ov.italic) return boldItalicFont;
    return ov.bold ? boldFont : ov.italic ? italicFont : regularFont;
  };

  const originalPages = pdfDoc.getPages();

  // 1. Appliquer chaque couche visuelle sur sa page d'origine (coordonnées normalisées %)
  for (const ov of overlays) {
    const pageIndex = Math.round(Number(ov.page || 1)) - 1;
    if (pageIndex < 0 || pageIndex >= originalPages.length) continue;
    const page = originalPages[pageIndex];
    const { width: pageW, height: pageH } = page.getSize();

    const x = (Math.max(0, Math.min(100, ov.xPct)) / 100) * pageW;
    const yTop = (Math.max(0, Math.min(100, ov.yPct)) / 100) * pageH;
    const w = (Math.max(1, Math.min(100, ov.wPct)) / 100) * pageW;
    const h = (Math.max(1, Math.min(100, ov.hPct)) / 100) * pageH;
    const yBottom = pageH - yTop - h;
    const opacity = ov.opacity !== undefined ? Math.max(0.05, Math.min(1, ov.opacity)) : 1;

    if (ov.kind === 'highlight') {
      const c = hexToRgbTuple(ov.bgColor || '#FEF08A', [1, 0.94, 0.54]);
      page.drawRectangle({
        x,
        y: yBottom,
        width: w,
        height: h,
        color: rgb(c[0], c[1], c[2]),
        opacity: ov.opacity !== undefined ? opacity : 0.42,
      });
      continue;
    }

    if (ov.kind === 'rect') {
      const fill = ov.bgColor && ov.bgColor !== 'transparent' ? hexToRgbTuple(ov.bgColor, [0.95, 0.97, 1]) : null;
      const border = ov.borderColor ? hexToRgbTuple(ov.borderColor, [0.12, 0.23, 0.54]) : null;
      page.drawRectangle({
        x,
        y: yBottom,
        width: w,
        height: h,
        ...(fill ? { color: rgb(fill[0], fill[1], fill[2]), opacity } : {}),
        ...(border ? { borderColor: rgb(border[0], border[1], border[2]), borderWidth: ov.borderWidth ?? 1.5 } : {}),
      });
      if (ov.text && ov.text.trim()) {
        const font = ov.bold ? boldFont : ov.italic ? italicFont : regularFont;
        const size = Math.max(7, Math.min(36, ov.fontSize || 10.5));
        const fg = hexToRgbTuple(ov.color || '#0F172A', [0.06, 0.09, 0.16]);
        const lines = wrapTextLines(ov.text, font, size, w - 12);
        let cursorY = pageH - yTop - size - 6;
        for (const line of lines) {
          if (cursorY < yBottom + 2) break;
          page.drawText(line, { x: x + 6, y: cursorY, size, font, color: rgb(fg[0], fg[1], fg[2]) });
          cursorY -= size * 1.32;
        }
      }
      continue;
    }

    if (ov.kind === 'line' || ov.kind === 'arrow') {
      const c = hexToRgbTuple(ov.color || '#EA580C', [0.92, 0.35, 0.05]);
      const startX = x;
      const startY = pageH - yTop;
      const endX = x + w;
      const endY = pageH - (yTop + h);
      page.drawLine({
        start: { x: startX, y: startY },
        end: { x: endX, y: endY },
        thickness: ov.strokeWidth || 2,
        color: rgb(c[0], c[1], c[2]),
        opacity,
      });
      continue;
    }

    if (ov.kind === 'freehand' && Array.isArray(ov.points) && ov.points.length >= 2) {
      const c = hexToRgbTuple(ov.color || '#1E3A8A', [0.12, 0.23, 0.54]);
      const thickness = Math.max(1, Math.min(12, ov.strokeWidth || 2.2));
      for (let i = 1; i < ov.points.length; i++) {
        const p0 = ov.points[i - 1];
        const p1 = ov.points[i];
        page.drawLine({
          start: { x: (p0.xPct / 100) * pageW, y: pageH - (p0.yPct / 100) * pageH },
          end: { x: (p1.xPct / 100) * pageW, y: pageH - (p1.yPct / 100) * pageH },
          thickness,
          color: rgb(c[0], c[1], c[2]),
          opacity,
        });
      }
      continue;
    }

    if (ov.kind === 'image' && ov.imageUrl) {
      const imgData = await fetchImageBytesAsPngOrJpg(ov.imageUrl);
      if (imgData) {
        const embedded =
          imgData.kind === 'jpg'
            ? await pdfDoc.embedJpg(imgData.bytes)
            : await pdfDoc.embedPng(imgData.bytes);
        page.drawImage(embedded, {
          x,
          y: yBottom,
          width: w,
          height: h,
          opacity,
        });
      }
      continue;
    }

    if (ov.kind === 'table' && ov.table) {
      drawTableOnPdfPage(page, ov.table, x, yTop, w, pageH, regularFont, boldFont, ov.borderColor || '#1E3A8A');
      continue;
    }

    if (ov.kind === 'replace_text' || ov.kind === 'text_box') {
      const shouldFillBg = ov.kind === 'replace_text' || (ov.bgColor && ov.bgColor !== 'transparent');
      if (shouldFillBg) {
        const bg = hexToRgbTuple(ov.bgColor || '#FFFFFF', [1, 1, 1]);
        page.drawRectangle({
          x,
          y: yBottom,
          width: w,
          height: h,
          color: rgb(bg[0], bg[1], bg[2]),
          opacity,
          ...(ov.borderColor
            ? {
                borderColor: rgb(...hexToRgbTuple(ov.borderColor, [0.8, 0.85, 0.9])),
                borderWidth: ov.borderWidth ?? 1,
              }
            : {}),
        });
      }
      const txt = ov.text ?? '';
      if (txt.trim().length > 0) {
        const font = pickPdfFont(ov);
        const size = Math.max(7, Math.min(42, ov.fontSize || (ov.kind === 'replace_text' ? 10.5 : 11.5)));
        const fg = hexToRgbTuple(ov.color || '#0F172A', [0.06, 0.09, 0.16]);
        const padX = ov.kind === 'replace_text' ? 2 : 6;
        const padY = ov.kind === 'replace_text' ? 2 : 5;
        const lines = wrapTextLines(txt, font, size, Math.max(24, w - padX * 2));
        let cursorY = pageH - yTop - size - padY;
        for (const line of lines) {
          if (cursorY < 8) break;
          const lw = font.widthOfTextAtSize(line, size);
          let drawX = x + padX;
          if (ov.align === 'center') {
            drawX = x + Math.max(padX, (w - lw) / 2);
          } else if (ov.align === 'right') {
            drawX = x + Math.max(padX, w - lw - padX);
          }
          page.drawText(line, {
            x: drawX,
            y: cursorY,
            size,
            font,
            color: rgb(fg[0], fg[1], fg[2]),
          });
          if (ov.underline) {
            page.drawLine({
              start: { x: drawX, y: cursorY - 1.5 },
              end: { x: drawX + lw, y: cursorY - 1.5 },
              thickness: Math.max(0.6, size * 0.06),
              color: rgb(fg[0], fg[1], fg[2]),
            });
          }
          if (ov.strikethrough) {
            page.drawLine({
              start: { x: drawX, y: cursorY + size * 0.32 },
              end: { x: drawX + lw, y: cursorY + size * 0.32 },
              thickness: Math.max(0.6, size * 0.06),
              color: rgb(fg[0], fg[1], fg[2]),
            });
          }
          cursorY -= size * 1.28;
        }
      }
    }
  }

  // 2. Insérer les nouvelles pages créées par l'utilisateur ou l'IA (page de garde, bilan, etc.)
  if (insertedPages.length > 0) {
    const safeAfter = (np: PdfInsertedPage) => {
      const n = Number(np.insertAfterPage);
      return Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0;
    };
    const sorted = [...insertedPages].sort((a, b) => safeAfter(a) - safeAfter(b));
    let offset = 0;
    for (const np of sorted) {
      const targetIdx = Math.max(0, Math.min(pdfDoc.getPageCount(), safeAfter(np) + offset));
      const newPage = pdfDoc.insertPage(targetIdx, [595.28, 841.89]); // Standard A4
      offset += 1;

      const { width: pw, height: ph } = newPage.getSize();
      const accent = hexToRgbTuple(np.accentColor || '#1E3A8A', [0.12, 0.23, 0.54]);

      if (np.isCover) {
        // Page de garde institutionnelle propre
        newPage.drawRectangle({ x: 0, y: ph - 110, width: pw, height: 110, color: rgb(accent[0], accent[1], accent[2]) });
        newPage.drawRectangle({ x: 36, y: 36, width: pw - 72, height: ph - 72, borderColor: rgb(accent[0], accent[1], accent[2]), borderWidth: 1.5 });
        if (np.organization) {
          newPage.drawText(toWinAnsiSafe(np.organization).toUpperCase().slice(0, 70), {
            x: 56,
            y: ph - 66,
            size: 11,
            font: boldFont,
            color: rgb(1, 1, 1),
          });
        }
        const titleLines = wrapTextLines(np.title || 'Nouveau Document', boldFont, 24, pw - 120);
        let ty = ph * 0.58;
        for (const l of titleLines.slice(0, 4)) {
          const lw = boldFont.widthOfTextAtSize(l, 24);
          newPage.drawText(l, { x: (pw - lw) / 2, y: ty, size: 24, font: boldFont, color: rgb(0.06, 0.1, 0.2) });
          ty -= 32;
        }
        if (np.subtitle) {
          const subLines = wrapTextLines(np.subtitle, regularFont, 13, pw - 140);
          ty -= 12;
          for (const l of subLines.slice(0, 4)) {
            const lw = regularFont.widthOfTextAtSize(l, 13);
            newPage.drawText(l, { x: (pw - lw) / 2, y: ty, size: 13, font: regularFont, color: rgb(0.32, 0.38, 0.48) });
            ty -= 20;
          }
        }
        if (np.author || np.dateLabel) {
          const footer = toWinAnsiSafe([np.author, np.dateLabel].filter(Boolean).join('  •  '));
          const fw = regularFont.widthOfTextAtSize(footer, 11);
          newPage.drawText(footer, { x: (pw - fw) / 2, y: 74, size: 11, font: regularFont, color: rgb(0.3, 0.35, 0.45) });
        }
      } else {
        // Page de contenu structurée (titre, texte, puces, tableau, image)
        newPage.drawRectangle({ x: 48, y: ph - 66, width: pw - 96, height: 3, color: rgb(accent[0], accent[1], accent[2]) });
        newPage.drawText(toWinAnsiSafe(np.title || 'Nouvelle page').slice(0, 80), {
          x: 48,
          y: ph - 58,
          size: 17,
          font: boldFont,
          color: rgb(accent[0], accent[1], accent[2]),
        });
        let cursorY = ph - 96;
        if (np.subtitle) {
          newPage.drawText(toWinAnsiSafe(np.subtitle).slice(0, 100), {
            x: 48,
            y: cursorY,
            size: 11,
            font: italicFont,
            color: rgb(0.35, 0.42, 0.52),
          });
          cursorY -= 24;
        }
        if (np.body) {
          const lines = wrapTextLines(np.body, regularFont, 10.5, pw - 96);
          for (const line of lines) {
            if (cursorY < 64) break;
            newPage.drawText(line, { x: 48, y: cursorY, size: 10.5, font: regularFont, color: rgb(0.1, 0.14, 0.22) });
            cursorY -= 15.5;
          }
          cursorY -= 10;
        }
        if (Array.isArray(np.bullets) && np.bullets.length > 0) {
          for (const item of np.bullets) {
            const lines = wrapTextLines(`- ${item}`, regularFont, 10, pw - 110);
            for (const l of lines) {
              if (cursorY < 64) break;
              newPage.drawText(l, { x: 56, y: cursorY, size: 10, font: regularFont, color: rgb(0.12, 0.16, 0.24) });
              cursorY -= 14.5;
            }
          }
          cursorY -= 12;
        }
        if (np.table && cursorY > 120) {
          drawTableOnPdfPage(newPage, np.table, 48, ph - cursorY, pw - 96, ph, regularFont, boldFont, np.accentColor);
        }
        if (np.imageUrl && cursorY > 180) {
          const imgData = await fetchImageBytesAsPngOrJpg(np.imageUrl);
          if (imgData) {
            const emb = imgData.kind === 'jpg' ? await pdfDoc.embedJpg(imgData.bytes) : await pdfDoc.embedPng(imgData.bytes);
            const imgW = Math.min(pw - 120, 380);
            const imgH = Math.min(220, (imgW * emb.height) / Math.max(1, emb.width));
            newPage.drawImage(emb, { x: (pw - imgW) / 2, y: Math.max(54, cursorY - imgH - 8), width: imgW, height: imgH });
          }
        }
      }
    }
  }

  return pdfDoc.save();
}
