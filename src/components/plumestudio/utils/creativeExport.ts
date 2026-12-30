import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import type { BlockTextStyle, CreativeDocument, DocBlock, TextRun } from '../types/studio';
import { resolveBlockRuns } from './richTextRuns';

function sanitizeWinAnsi(text: string): string {
  return text
    .replace(/\u2018|\u2019/g, "'")
    .replace(/\u201C|\u201D/g, '"')
    .replace(/\u2013|\u2014/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u0153/g, 'oe')
    .replace(/\u0152/g, 'OE')
    .replace(/\u00A0|\u202F/g, ' ')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, ' ');
}

function hexToRgb01(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return { r: 0.12, g: 0.23, b: 0.54 };
  const num = parseInt(clean, 16);
  return {
    r: ((num >> 16) & 255) / 255,
    g: ((num >> 8) & 255) / 255,
    b: (num & 255) / 255,
  };
}

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const safe = sanitizeWinAnsi(text);
  const paragraphs = safe.split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let current = words[0];
    for (let i = 1; i < words.length; i++) {
      const candidate = `${current} ${words[i]}`;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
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

async function rasterizeDataUrlToPngBytes(
  dataUrl: string,
  maxDim = 1200
): Promise<{ bytes: Uint8Array; width: number; height: number } | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const srcW = img.naturalWidth || 800;
        const srcH = img.naturalHeight || 600;
        const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
        const w = Math.max(1, Math.round(srcW * scale));
        const h = Math.max(1, Math.round(srcH * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        const pngDataUrl = canvas.toDataURL('image/png');
        const b64 = pngDataUrl.split(',')[1] ?? '';
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) {
          bytes[i] = bin.charCodeAt(i);
        }
        resolve({ bytes, width: w, height: h });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

function drawDoubleBorder(
  page: PDFPage,
  width: number,
  height: number,
  accent: { r: number; g: number; b: number },
  ceremonial: boolean
) {
  const mOuter = ceremonial ? 26 : 22;
  const mInner = ceremonial ? 33 : 25;
  const outerColor = ceremonial ? rgb(accent.r, accent.g, accent.b) : rgb(0.18, 0.2, 0.24);
  const innerColor = ceremonial ? rgb(0.62, 0.52, 0.24) : rgb(0.42, 0.45, 0.5);

  page.drawRectangle({
    x: mOuter,
    y: mOuter,
    width: width - mOuter * 2,
    height: height - mOuter * 2,
    borderColor: outerColor,
    borderWidth: ceremonial ? 2.2 : 1.1,
  });
  page.drawRectangle({
    x: mInner,
    y: mInner,
    width: width - mInner * 2,
    height: height - mInner * 2,
    borderColor: innerColor,
    borderWidth: ceremonial ? 0.9 : 0.45,
  });
}

export async function exportCreativeToPdf(doc: CreativeDocument): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const isSerif = doc.theme === 'livre' || doc.theme === 'editorial' || doc.theme === 'certificat';
  const fontRegular = await pdf.embedFont(
    isSerif ? StandardFonts.TimesRoman : StandardFonts.Helvetica
  );
  const fontBold = await pdf.embedFont(
    isSerif ? StandardFonts.TimesRomanBold : StandardFonts.HelveticaBold
  );
  const fontItalic = await pdf.embedFont(
    isSerif ? StandardFonts.TimesRomanItalic : StandardFonts.HelveticaOblique
  );
  const fontBoldItalic = await pdf.embedFont(
    isSerif ? StandardFonts.TimesRomanBoldItalic : StandardFonts.HelveticaBoldOblique
  );

  const pickPdfFont = (bold?: boolean, italic?: boolean): PDFFont => {
    if (bold && italic) return fontBoldItalic;
    if (bold) return fontBold;
    if (italic) return fontItalic;
    return fontRegular;
  };

  const pageWidth = doc.orientation === 'landscape' ? 841.89 : 595.28;
  const pageHeight = doc.orientation === 'landscape' ? 595.28 : 841.89;
  const marginX = doc.category === 'certificat' ? 68 : 54;
  const marginTop = 58;
  const marginBottom = 56;
  const contentWidth = pageWidth - marginX * 2;
  const accent = hexToRgb01(doc.accentColor || '#1E3A8A');
  const accentRgb = rgb(accent.r, accent.g, accent.b);
  const inkRgb = rgb(0.08, 0.1, 0.14);
  const mutedRgb = rgb(0.38, 0.42, 0.48);

  const addFreshPage = (withBorder: boolean) => {
    const p = pdf.addPage([pageWidth, pageHeight]);
    if (withBorder) {
      drawDoubleBorder(p, pageWidth, pageHeight, accent, doc.category === 'certificat');
    }
    return p;
  };

  // Optional Cover Page
  if (doc.showCover && doc.category !== 'certificat') {
    const cover = addFreshPage(false);
    cover.drawRectangle({
      x: 0,
      y: pageHeight - 10,
      width: pageWidth,
      height: 10,
      color: accentRgb,
    });

    let cursorY = pageHeight - 78;

    if (doc.organization) {
      const orgText = sanitizeWinAnsi(doc.organization).toUpperCase();
      cover.drawText(orgText, {
        x: marginX,
        y: cursorY,
        size: 10,
        font: fontBold,
        color: mutedRgb,
      });
      cursorY -= 36;
    }

    const titleLines = wrapText(doc.title, fontBold, 28, contentWidth);
    for (const line of titleLines) {
      cover.drawText(line, {
        x: marginX,
        y: cursorY,
        size: 28,
        font: fontBold,
        color: inkRgb,
      });
      cursorY -= 34;
    }

    if (doc.subtitle) {
      cursorY -= 6;
      const subLines = wrapText(doc.subtitle, fontRegular, 13.5, contentWidth);
      for (const line of subLines) {
        cover.drawText(line, {
          x: marginX,
          y: cursorY,
          size: 13.5,
          font: fontRegular,
          color: mutedRgb,
        });
        cursorY -= 19;
      }
    }

    cursorY -= 16;
    cover.drawLine({
      start: { x: marginX, y: cursorY },
      end: { x: marginX + 90, y: cursorY },
      thickness: 2.5,
      color: accentRgb,
    });
    cursorY -= 26;

    if (doc.coverImageUrl) {
      const raster = await rasterizeDataUrlToPngBytes(doc.coverImageUrl, 1200);
      if (raster) {
        const embedded = await pdf.embedPng(raster.bytes);
        const maxImgH = Math.max(160, cursorY - 120);
        const scale = Math.min(contentWidth / raster.width, maxImgH / raster.height, 1);
        const drawW = raster.width * scale;
        const drawH = raster.height * scale;
        cover.drawImage(embedded, {
          x: marginX + (contentWidth - drawW) / 2,
          y: cursorY - drawH,
          width: drawW,
          height: drawH,
        });
      }
    }

    const footerY = 76;
    if (doc.author) {
      cover.drawText(sanitizeWinAnsi(doc.author), {
        x: marginX,
        y: footerY,
        size: 12,
        font: fontBold,
        color: inkRgb,
      });
    }
    if (doc.dateLabel) {
      cover.drawText(sanitizeWinAnsi(doc.dateLabel), {
        x: marginX,
        y: footerY - 18,
        size: 10.5,
        font: fontRegular,
        color: mutedRgb,
      });
    }
  }

  // Dedicated Certificate Single-Page Layout
  if (doc.category === 'certificat') {
    const page = addFreshPage(true);
    let y = pageHeight - 78;

    const drawCentered = (text: string, font: PDFFont, size: number, color = inkRgb, gap = 22) => {
      const lines = wrapText(text, font, size, contentWidth - 40);
      for (const line of lines) {
        const w = font.widthOfTextAtSize(line, size);
        page.drawText(line, {
          x: (pageWidth - w) / 2,
          y,
          size,
          font,
          color,
        });
        y -= gap;
      }
    };

    if (doc.organization) {
      drawCentered(doc.organization.toUpperCase(), fontBold, 11, mutedRgb, 24);
    }

    if (doc.coverImageUrl) {
      const raster = await rasterizeDataUrlToPngBytes(doc.coverImageUrl, 500);
      if (raster) {
        const embedded = await pdf.embedPng(raster.bytes);
        const maxH = 74;
        const s = Math.min(110 / raster.width, maxH / raster.height, 1);
        const dw = raster.width * s;
        const dh = raster.height * s;
        page.drawImage(embedded, {
          x: (pageWidth - dw) / 2,
          y: y - dh + 12,
          width: dw,
          height: dh,
        });
        y -= dh + 8;
      }
    }

    drawCentered(doc.title, fontBold, 28, accentRgb, 34);
    if (doc.subtitle) {
      drawCentered(doc.subtitle, fontItalic, 13.5, mutedRgb, 24);
    }

    y -= 6;
    page.drawLine({
      start: { x: pageWidth / 2 - 70, y },
      end: { x: pageWidth / 2 + 70, y },
      thickness: 1.5,
      color: rgb(0.62, 0.52, 0.24),
    });
    y -= 26;

    const firstSection = doc.sections[0];
    if (firstSection) {
      for (const block of firstSection.blocks) {
        if (y < 95) break;
        if (block.type === 'heading' && block.text) {
          drawCentered(block.text, fontBold, 20, inkRgb, 26);
        } else if (block.type === 'paragraph' && block.text) {
          drawCentered(block.text, fontRegular, 12.5, inkRgb, 19);
          y -= 4;
        } else if (block.type === 'quote' && block.text) {
          drawCentered(`« ${block.text} »`, fontItalic, 12, accentRgb, 20);
          y -= 6;
        } else if (block.type === 'signature' && block.signature) {
          const sig = block.signature;
          const sigY = Math.min(y - 16, 122);
          if (sig.placeAndDate) {
            const pd = sanitizeWinAnsi(sig.placeAndDate);
            const w = fontItalic.widthOfTextAtSize(pd, 10.5);
            page.drawText(pd, {
              x: (pageWidth - w) / 2,
              y: sigY + 34,
              size: 10.5,
              font: fontItalic,
              color: mutedRgb,
            });
          }
          const leftX = marginX + 35;
          const rightX = pageWidth - marginX - 215;
          page.drawLine({
            start: { x: leftX, y: sigY },
            end: { x: leftX + 180, y: sigY },
            thickness: 0.75,
            color: mutedRgb,
          });
          page.drawText(sanitizeWinAnsi(sig.leftLabel), {
            x: leftX,
            y: sigY - 15,
            size: 10,
            font: fontRegular,
            color: mutedRgb,
          });
          page.drawText(sanitizeWinAnsi(sig.leftName), {
            x: leftX,
            y: sigY - 30,
            size: 11,
            font: fontBold,
            color: inkRgb,
          });

          page.drawLine({
            start: { x: rightX, y: sigY },
            end: { x: rightX + 180, y: sigY },
            thickness: 0.75,
            color: mutedRgb,
          });
          page.drawText(sanitizeWinAnsi(sig.rightLabel), {
            x: rightX,
            y: sigY - 15,
            size: 10,
            font: fontRegular,
            color: mutedRgb,
          });
          page.drawText(sanitizeWinAnsi(sig.rightName), {
            x: rightX,
            y: sigY - 30,
            size: 11,
            font: fontBold,
            color: inkRgb,
          });
        }
      }
    }

    return pdf.save();
  }

  // Standard Multi-Page Flow (E-book, Fiction, Rapport, CV, Devis)
  let page = addFreshPage(doc.showBorder);
  let y = pageHeight - marginTop;

  const ensureSpace = (needed: number) => {
    if (y - needed < marginBottom) {
      page = addFreshPage(doc.showBorder);
      y = pageHeight - marginTop;
    }
  };

  // Document header when no cover page (e.g. CV or Devis)
  if (!doc.showCover) {
    const titleLines = wrapText(doc.title, fontBold, 20, contentWidth);
    for (const line of titleLines) {
      page.drawText(line, { x: marginX, y, size: 20, font: fontBold, color: accentRgb });
      y -= 24;
    }
    if (doc.subtitle) {
      const subLines = wrapText(doc.subtitle, fontRegular, 11, contentWidth);
      for (const line of subLines) {
        page.drawText(line, { x: marginX, y, size: 11, font: fontRegular, color: mutedRgb });
        y -= 15;
      }
    }
    const metaLine = [doc.author, doc.organization, doc.dateLabel].filter(Boolean).join('  ·  ');
    if (metaLine) {
      y -= 2;
      page.drawText(sanitizeWinAnsi(metaLine), {
        x: marginX,
        y,
        size: 9.5,
        font: fontRegular,
        color: mutedRgb,
      });
      y -= 12;
    }
    page.drawLine({
      start: { x: marginX, y },
      end: { x: pageWidth - marginX, y },
      thickness: 1.2,
      color: accentRgb,
    });
    y -= 22;
  }

  const drawRichBlock = (
    runs: TextRun[],
    options: {
      x: number;
      maxWidth: number;
      size: number;
      lineHeight: number;
      defaultBold?: boolean;
      defaultItalic?: boolean;
      defaultColor?: { r: number; g: number; b: number };
      align?: BlockTextStyle['align'];
    }
  ) => {
    interface StyledToken {
      text: string;
      font: PDFFont;
      bold: boolean;
      italic: boolean;
      underline: boolean;
      color: { r: number; g: number; b: number };
      highlight?: { r: number; g: number; b: number };
      width: number;
      newline?: boolean;
    }

    const baseColor = options.defaultColor ?? { r: 0.08, g: 0.1, b: 0.14 };
    const tokens: StyledToken[] = [];

    for (const run of runs) {
      const safe = sanitizeWinAnsi(run.text);
      const bold = Boolean(run.bold || options.defaultBold);
      const italic = Boolean(run.italic || options.defaultItalic);
      const underline = Boolean(run.underline);
      const font = pickPdfFont(bold, italic);
      const color = run.color ? hexToRgb01(run.color) : baseColor;
      const highlight = run.highlight ? hexToRgb01(run.highlight) : undefined;

      const segments = safe.split('\n');
      segments.forEach((seg, segIdx) => {
        if (segIdx > 0) {
          tokens.push({
            text: '',
            font,
            bold,
            italic,
            underline,
            color,
            highlight,
            width: 0,
            newline: true,
          });
        }
        const parts = seg.match(/\S+|\s+/g) ?? [];
        for (const part of parts) {
          tokens.push({
            text: part,
            font,
            bold,
            italic,
            underline,
            color,
            highlight,
            width: font.widthOfTextAtSize(part, options.size),
          });
        }
      });
    }

    // Wrap styled tokens into lines
    const visualLines: StyledToken[][] = [];
    let currentLine: StyledToken[] = [];
    let currentWidth = 0;

    for (const tok of tokens) {
      if (tok.newline) {
        visualLines.push(currentLine);
        currentLine = [];
        currentWidth = 0;
        continue;
      }
      if (currentLine.length === 0 && /^\s+$/.test(tok.text)) continue;
      if (currentWidth + tok.width > options.maxWidth && currentLine.length > 0) {
        visualLines.push(currentLine);
        currentLine = /^\s+$/.test(tok.text) ? [] : [tok];
        currentWidth = currentLine.length > 0 ? tok.width : 0;
      } else {
        currentLine.push(tok);
        currentWidth += tok.width;
      }
    }
    if (currentLine.length > 0) visualLines.push(currentLine);

    for (const line of visualLines) {
      ensureSpace(options.lineHeight + 2);
      const lineWidth = line.reduce((sum, t) => sum + t.width, 0);
      let cursorX = options.x;
      if (options.align === 'center') {
        cursorX = options.x + Math.max(0, (options.maxWidth - lineWidth) / 2);
      } else if (options.align === 'right') {
        cursorX = options.x + Math.max(0, options.maxWidth - lineWidth);
      }

      for (const tok of line) {
        if (tok.highlight && tok.width > 0) {
          page.drawRectangle({
            x: cursorX - 0.5,
            y: y - 2.5,
            width: tok.width + 1,
            height: options.size + 3,
            color: rgb(tok.highlight.r, tok.highlight.g, tok.highlight.b),
          });
        }
        if (tok.text) {
          page.drawText(tok.text, {
            x: cursorX,
            y,
            size: options.size,
            font: tok.font,
            color: rgb(tok.color.r, tok.color.g, tok.color.b),
          });
        }
        if (tok.underline && tok.width > 0 && tok.text.trim().length > 0) {
          page.drawLine({
            start: { x: cursorX, y: y - 1.8 },
            end: { x: cursorX + tok.width, y: y - 1.8 },
            thickness: 0.7,
            color: rgb(tok.color.r, tok.color.g, tok.color.b),
          });
        }
        cursorX += tok.width;
      }
      y -= options.lineHeight;
    }
  };

  const drawBlock = async (block: DocBlock) => {
    if (block.type === 'heading' && block.text) {
      const runs = resolveBlockRuns(block.text, block.runs);
      ensureSpace(32);
      y -= 6;
      drawRichBlock(runs, {
        x: marginX,
        maxWidth: contentWidth,
        size: 13,
        lineHeight: 18,
        defaultBold: true,
        defaultColor: block.style?.color ? hexToRgb01(block.style.color) : { r: 0.08, g: 0.1, b: 0.14 },
        align: block.style?.align,
      });
      y -= 4;
    } else if (block.type === 'paragraph' && block.text) {
      const runs = resolveBlockRuns(block.text, block.runs);
      drawRichBlock(runs, {
        x: marginX,
        maxWidth: contentWidth,
        size: 11,
        lineHeight: 15.5,
        defaultBold: block.style?.bold,
        defaultItalic: block.style?.italic,
        defaultColor: block.style?.color ? hexToRgb01(block.style.color) : { r: 0.08, g: 0.1, b: 0.14 },
        align: block.style?.align,
      });
      y -= 6;
    } else if (block.type === 'bullets' && block.items?.length) {
      for (const item of block.items) {
        const lines = wrapText(item, fontRegular, 10.5, contentWidth - 18);
        ensureSpace(lines.length * 15 + 4);
        lines.forEach((line, idx) => {
          if (idx === 0) {
            page.drawText('-', { x: marginX + 4, y, size: 10.5, font: fontBold, color: accentRgb });
          }
          page.drawText(line, { x: marginX + 16, y, size: 10.5, font: fontRegular, color: inkRgb });
          y -= 15;
        });
        y -= 2;
      }
      y -= 5;
    } else if (block.type === 'quote' && block.text) {
      const runs = resolveBlockRuns(block.text, block.runs);
      const lines = wrapText(block.text, fontItalic, 11, contentWidth - 28);
      const boxH = lines.length * 16 + 16;
      ensureSpace(boxH + 10);
      page.drawRectangle({
        x: marginX,
        y: y - boxH + 10,
        width: contentWidth,
        height: boxH,
        color: rgb(0.96, 0.97, 0.99),
        borderColor: rgb(0.82, 0.85, 0.9),
        borderWidth: 0.7,
      });
      y -= 6;
      drawRichBlock(runs, {
        x: marginX + 14,
        maxWidth: contentWidth - 28,
        size: 11,
        lineHeight: 16,
        defaultItalic: true,
        defaultColor: block.style?.color ? hexToRgb01(block.style.color) : { r: 0.15, g: 0.18, b: 0.24 },
        align: block.style?.align,
      });
      y -= 14;
    } else if (block.type === 'dialogue') {
      const speaker = sanitizeWinAnsi((block.speaker || 'PERSONNAGE').toUpperCase());
      const direction = block.stageDirection ? ` (${sanitizeWinAnsi(block.stageDirection)})` : '';
      ensureSpace(34);
      page.drawText(`${speaker}${direction}`, {
        x: marginX,
        y,
        size: 10.5,
        font: fontBold,
        color: accentRgb,
      });
      y -= 15;
      if (block.text) {
        const runs = resolveBlockRuns(block.text, block.runs);
        drawRichBlock(runs, {
          x: marginX + 14,
          maxWidth: contentWidth - 14,
          size: 11,
          lineHeight: 15.5,
          defaultColor: block.style?.color ? hexToRgb01(block.style.color) : { r: 0.08, g: 0.1, b: 0.14 },
          align: block.style?.align,
        });
      }
      y -= 7;
    } else if (block.type === 'table' && block.table && block.table.headers.length > 0) {
      const { headers, rows } = block.table;
      const colCount = headers.length;
      const colW = contentWidth / colCount;
      const drawRow = (cells: string[], isHeader: boolean) => {
        const wrappedCells = cells.map((cell) =>
          wrapText(cell || '', isHeader ? fontBold : fontRegular, 9.5, colW - 10)
        );
        const maxLines = Math.max(1, ...wrappedCells.map((c) => c.length));
        const rowH = maxLines * 13 + 10;
        ensureSpace(rowH + 4);
        const topY = y + 4;
        const bottomY = topY - rowH;

        if (isHeader) {
          page.drawRectangle({
            x: marginX,
            y: bottomY,
            width: contentWidth,
            height: rowH,
            color: rgb(0.92, 0.94, 0.97),
          });
        }

        for (let c = 0; c < colCount; c++) {
          const cellX = marginX + c * colW;
          page.drawRectangle({
            x: cellX,
            y: bottomY,
            width: colW,
            height: rowH,
            borderColor: rgb(0.15, 0.15, 0.15),
            borderWidth: 0.7,
          });
          let textY = topY - 13;
          for (const line of wrappedCells[c] || []) {
            page.drawText(line, {
              x: cellX + 5,
              y: textY,
              size: 9.5,
              font: isHeader ? fontBold : fontRegular,
              color: inkRgb,
            });
            textY -= 13;
          }
        }
        y = bottomY - 4;
      };

      drawRow(headers, true);
      for (const row of rows) {
        drawRow(row, false);
      }
      y -= 10;
    } else if (block.type === 'image' && block.imageUrl) {
      const raster = await rasterizeDataUrlToPngBytes(block.imageUrl, 1100);
      if (raster) {
        const embedded = await pdf.embedPng(raster.bytes);
        const maxH = 240;
        const s = Math.min(contentWidth / raster.width, maxH / raster.height, 1);
        const dw = raster.width * s;
        const dh = raster.height * s;
        ensureSpace(dh + 32);
        page.drawImage(embedded, {
          x: marginX + (contentWidth - dw) / 2,
          y: y - dh,
          width: dw,
          height: dh,
        });
        y -= dh + 14;
        if (block.caption) {
          const cap = sanitizeWinAnsi(block.caption);
          const w = fontItalic.widthOfTextAtSize(cap, 9.5);
          page.drawText(cap, {
            x: marginX + Math.max(0, (contentWidth - w) / 2),
            y,
            size: 9.5,
            font: fontItalic,
            color: mutedRgb,
          });
          y -= 18;
        }
      }
    } else if (block.type === 'signature' && block.signature) {
      ensureSpace(78);
      y -= 14;
      const sig = block.signature;
      if (sig.placeAndDate) {
        page.drawText(sanitizeWinAnsi(sig.placeAndDate), {
          x: marginX,
          y,
          size: 10,
          font: fontItalic,
          color: mutedRgb,
        });
        y -= 20;
      }
      const leftX = marginX;
      const rightX = marginX + contentWidth / 2 + 12;
      page.drawText(sanitizeWinAnsi(sig.leftLabel), {
        x: leftX,
        y,
        size: 10,
        font: fontRegular,
        color: mutedRgb,
      });
      page.drawText(sanitizeWinAnsi(sig.leftName), {
        x: leftX,
        y: y - 16,
        size: 10.5,
        font: fontBold,
        color: inkRgb,
      });
      page.drawText(sanitizeWinAnsi(sig.rightLabel), {
        x: rightX,
        y,
        size: 10,
        font: fontRegular,
        color: mutedRgb,
      });
      page.drawText(sanitizeWinAnsi(sig.rightName), {
        x: rightX,
        y: y - 16,
        size: 10.5,
        font: fontBold,
        color: inkRgb,
      });
      y -= 42;
    }
  };

  for (let sIdx = 0; sIdx < doc.sections.length; sIdx++) {
    const section = doc.sections[sIdx];
    const startOnNewPage =
      sIdx > 0 && (doc.category === 'ebook' || doc.category === 'fiction' || doc.category === 'rapport');

    if (startOnNewPage) {
      page = addFreshPage(doc.showBorder);
      y = pageHeight - marginTop;
    } else {
      ensureSpace(54);
    }

    const secLines = wrapText(section.title, fontBold, 16, contentWidth);
    for (const line of secLines) {
      page.drawText(line, { x: marginX, y, size: 16, font: fontBold, color: accentRgb });
      y -= 21;
    }
    if (section.subtitle) {
      const subLines = wrapText(section.subtitle, fontItalic, 10.5, contentWidth);
      for (const line of subLines) {
        page.drawText(line, { x: marginX, y, size: 10.5, font: fontItalic, color: mutedRgb });
        y -= 15;
      }
    }
    page.drawLine({
      start: { x: marginX, y: y + 4 },
      end: { x: pageWidth - marginX, y: y + 4 },
      thickness: 0.7,
      color: rgb(0.84, 0.86, 0.9),
    });
    y -= 14;

    for (const block of section.blocks) {
      await drawBlock(block);
    }
    y -= 8;
  }

  // Page numbers on content pages
  const allPages = pdf.getPages();
  const startIdx = doc.showCover ? 1 : 0;
  for (let i = startIdx; i < allPages.length; i++) {
    const p = allPages[i];
    const numStr = String(i - startIdx + 1);
    const w = fontRegular.widthOfTextAtSize(numStr, 9.5);
    p.drawText(numStr, {
      x: (pageWidth - w) / 2,
      y: 31,
      size: 9.5,
      font: fontRegular,
      color: mutedRgb,
    });
  }

  return pdf.save();
}

// --- Pure-TS minimal ZIP + Valid OOXML (.docx) exporter ---

function xmlEsc(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildZipBytes(entries: Array<{ name: string; data: Uint8Array }>): Uint8Array {
  const enc = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = enc.encode(entry.name);
    const crc = crc32(entry.data);
    const size = entry.data.length;

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0, true);
    lv.setUint16(8, 0, true); // store
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, entry.data);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);
    centralParts.push(centralHeader);

    offset += localHeader.length + size;
  }

  const centralSize = centralParts.reduce((sum, p) => sum + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLen = offset + centralSize + eocd.length;
  const output = new Uint8Array(totalLen);
  let pos = 0;
  for (const part of localParts) {
    output.set(part, pos);
    pos += part.length;
  }
  for (const part of centralParts) {
    output.set(part, pos);
    pos += part.length;
  }
  output.set(eocd, pos);
  return output;
}

export async function exportCreativeToDocx(doc: CreativeDocument): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const accentHex = (doc.accentColor || '#1E3A8A').replace('#', '').toUpperCase();
  const mediaEntries: Array<{ name: string; data: Uint8Array; rId: string }> = [];
  let imgCounter = 0;

  const contentWidthTwips = doc.orientation === 'landscape' ? 14570 : 9638;

  const embedImageParagraph = async (
    dataUrl: string,
    caption?: string,
    opts?: { widthCm?: number; maxHeightCm?: number; align?: 'left' | 'center' | 'right' }
  ): Promise<string> => {
    const raster = await rasterizeDataUrlToPngBytes(dataUrl, 1100);
    if (!raster) return '';
    imgCounter += 1;
    const rId = `rIdImg${imgCounter}`;
    const mediaPath = `word/media/image${imgCounter}.png`;
    mediaEntries.push({ name: mediaPath, data: raster.bytes, rId });

    const maxWidthEmu = doc.orientation === 'landscape' ? 6_200_000 : 5_400_000;
    const requestedWidthEmu =
      typeof opts?.widthCm === 'number' && Number.isFinite(opts.widthCm)
        ? Math.max(1_260_000, Math.min(maxWidthEmu, Math.round(opts.widthCm * 360_000)))
        : maxWidthEmu;
    const maxHeightEmu =
      typeof opts?.maxHeightCm === 'number' && Number.isFinite(opts.maxHeightCm)
        ? Math.max(1_080_000, Math.min(5_400_000, Math.round(opts.maxHeightCm * 360_000)))
        : 3_780_000;
    const aspect = raster.width / Math.max(1, raster.height);
    let cx = requestedWidthEmu;
    let cy = Math.round(cx / aspect);
    if (cy > maxHeightEmu) {
      cy = maxHeightEmu;
      cx = Math.round(cy * aspect);
    }

    const jcVal = opts?.align === 'left' ? 'left' : opts?.align === 'right' ? 'right' : 'center';
    const drawXml = `<w:p><w:pPr><w:jc w:val="${jcVal}"/>${caption ? '<w:keepNext/>' : ''}<w:keepLines/><w:spacing w:before="80" w:after="60"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${imgCounter}" name="Image ${imgCounter}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${imgCounter}" name="image${imgCounter}.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rId}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;

    const capXml = caption
      ? `<w:p><w:pPr><w:jc w:val="${jcVal}"/><w:spacing w:before="40" w:after="60"/></w:pPr><w:r><w:rPr><w:i/><w:color w:val="475569"/><w:sz w:val="19"/></w:rPr><w:t xml:space="preserve">${xmlEsc(caption)}</w:t></w:r></w:p>`
      : '';
    // Conteneur verrouillé en ligne (tableau sans bordures insécable) — Secret n°3
    return `<w:tbl><w:tblPr><w:tblW w:w="${contentWidthTwips}" w:type="dxa"/><w:jc w:val="${jcVal}"/><w:tblLayout w:type="fixed"/><w:tblBorders><w:top w:val="none"/><w:left w:val="none"/><w:bottom w:val="none"/><w:right w:val="none"/><w:insideH w:val="none"/><w:insideV w:val="none"/></w:tblBorders></w:tblPr><w:tblGrid><w:gridCol w:w="${contentWidthTwips}"/></w:tblGrid><w:tr><w:trPr><w:cantSplit/></w:trPr><w:tc><w:tcPr><w:tcW w:w="${contentWidthTwips}" w:type="dxa"/></w:tcPr>${drawXml}${capXml}</w:tc></w:tr></w:tbl><w:p><w:pPr><w:spacing w:after="100"/></w:pPr></w:p>`;
  };

  const bodyParts: string[] = [];
  const pCentered = (text: string, sizeHalfPt: number, bold = false, color = '0F172A', italic = false, after = 140, keepNext = false) =>
    `<w:p><w:pPr>${keepNext ? '<w:keepNext/><w:keepLines/>' : ''}<w:jc w:val="center"/><w:spacing w:after="${after}"/></w:pPr><w:r><w:rPr>${bold ? '<w:b/>' : ''}${italic ? '<w:i/>' : ''}<w:color w:val="${color}"/><w:sz w:val="${sizeHalfPt}"/></w:rPr><w:t xml:space="preserve">${xmlEsc(text)}</w:t></w:r></w:p>`;

  const pNormal = (text: string, sizeHalfPt = 22, bold = false, color = '111827', italic = false, before = 0, after = 120, pageBreakBefore = false, keepNext = false) =>
    `<w:p><w:pPr>${pageBreakBefore ? '<w:pageBreakBefore/>' : ''}${keepNext ? '<w:keepNext/><w:keepLines/>' : ''}<w:spacing w:before="${before}" w:after="${after}" w:line="276" w:lineRule="auto"/></w:pPr><w:r><w:rPr>${bold ? '<w:b/>' : ''}${italic ? '<w:i/>' : ''}<w:color w:val="${color}"/><w:sz w:val="${sizeHalfPt}"/></w:rPr><w:t xml:space="preserve">${xmlEsc(text)}</w:t></w:r></w:p>`;

  const pRichRuns = (
    runs: TextRun[],
    sizeHalfPt = 22,
    defaultBold = false,
    defaultColor = '111827',
    defaultItalic = false,
    before = 0,
    after = 120,
    align?: BlockTextStyle['align'],
    keepNext = false
  ) => {
    const jc =
      align === 'center'
        ? '<w:jc w:val="center"/>'
        : align === 'right'
          ? '<w:jc w:val="right"/>'
          : align === 'justify'
            ? '<w:jc w:val="both"/>'
            : '';
    const runXml = runs
      .map((r) => {
        const isBold = Boolean(r.bold || defaultBold);
        const isItalic = Boolean(r.italic || defaultItalic);
        const isUnderline = Boolean(r.underline);
        const col = (r.color ? r.color.replace('#', '') : defaultColor).toUpperCase();
        const shd = r.highlight
          ? `<w:shd w:val="clear" w:color="auto" w:fill="${r.highlight.replace('#', '').toUpperCase()}"/>`
          : '';
        const textParts = r.text.split('\n');
        const inner = textParts
          .map((seg, idx) => `${idx > 0 ? '<w:br/>' : ''}<w:t xml:space="preserve">${xmlEsc(seg)}</w:t>`)
          .join('');
        return `<w:r><w:rPr>${isBold ? '<w:b/>' : ''}${isItalic ? '<w:i/>' : ''}${isUnderline ? '<w:u w:val="single"/>' : ''}<w:color w:val="${col}"/>${shd}<w:sz w:val="${sizeHalfPt}"/></w:rPr>${inner}</w:r>`;
      })
      .join('');
    return `<w:p><w:pPr>${keepNext ? '<w:keepNext/><w:keepLines/>' : ''}${jc}<w:spacing w:before="${before}" w:after="${after}" w:line="276" w:lineRule="auto"/></w:pPr>${runXml}</w:p>`;
  };

  if (doc.showCover && doc.category !== 'certificat') {
    if (doc.organization) {
      bodyParts.push(pNormal(doc.organization.toUpperCase(), 20, true, '64748B', false, 200, 200));
    }
    bodyParts.push(pNormal(doc.title, 52, true, accentHex, false, 160, 140));
    if (doc.subtitle) {
      bodyParts.push(pNormal(doc.subtitle, 26, false, '475569', false, 0, 240));
    }
    if (doc.coverImageUrl) {
      bodyParts.push(await embedImageParagraph(doc.coverImageUrl));
    }
    const meta = [doc.author, doc.dateLabel].filter(Boolean).join(' — ');
    if (meta) {
      bodyParts.push(pNormal(meta, 22, true, '1E293B', false, 360, 120));
    }
    bodyParts.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
  } else if (doc.category === 'certificat') {
    if (doc.organization) bodyParts.push(pCentered(doc.organization.toUpperCase(), 22, true, '64748B', false, 180));
    if (doc.coverImageUrl) bodyParts.push(await embedImageParagraph(doc.coverImageUrl));
    bodyParts.push(pCentered(doc.title, 52, true, accentHex, false, 140));
    if (doc.subtitle) bodyParts.push(pCentered(doc.subtitle, 26, false, '475569', true, 240));
  } else {
    bodyParts.push(pNormal(doc.title, 40, true, accentHex, false, 0, 100));
    if (doc.subtitle) bodyParts.push(pNormal(doc.subtitle, 23, false, '475569', false, 0, 80));
    const meta = [doc.author, doc.organization, doc.dateLabel].filter(Boolean).join(' · ');
    if (meta) bodyParts.push(pNormal(meta, 19, false, '64748B', false, 0, 200));
  }

  for (let sIdx = 0; sIdx < doc.sections.length; sIdx++) {
    const sec = doc.sections[sIdx];
    const breakBefore =
      sIdx > 0 && (doc.category === 'ebook' || doc.category === 'fiction' || doc.category === 'rapport');

    if (doc.category !== 'certificat') {
      bodyParts.push(pNormal(sec.title, 32, true, accentHex, false, 160, 80, breakBefore, true));
      if (sec.subtitle) {
        bodyParts.push(pNormal(sec.subtitle, 21, false, '64748B', true, 0, 120, false, true));
      }
    }

    for (const blk of sec.blocks) {
      if (blk.type === 'heading' && blk.text) {
        const runs = resolveBlockRuns(blk.text, blk.runs);
        const col = blk.style?.color ? blk.style.color.replace('#', '') : '0F172A';
        bodyParts.push(
          pRichRuns(
            runs,
            doc.category === 'certificat' ? 38 : 26,
            true,
            col,
            Boolean(blk.style?.italic),
            doc.category === 'certificat' ? 0 : 140,
            doc.category === 'certificat' ? 160 : 80,
            doc.category === 'certificat' ? 'center' : blk.style?.align,
            true
          )
        );
      } else if (blk.type === 'paragraph' && blk.text) {
        const runs = resolveBlockRuns(blk.text, blk.runs);
        const col = blk.style?.color
          ? blk.style.color.replace('#', '')
          : doc.category === 'certificat'
            ? '1E293B'
            : '111827';
        bodyParts.push(
          pRichRuns(
            runs,
            doc.category === 'certificat' ? 24 : 22,
            Boolean(blk.style?.bold),
            col,
            Boolean(blk.style?.italic),
            0,
            doc.category === 'certificat' ? 140 : 120,
            doc.category === 'certificat' ? 'center' : blk.style?.align
          )
        );
      } else if (blk.type === 'bullets' && blk.items?.length) {
        for (const item of blk.items) {
          bodyParts.push(pNormal(`•  ${item}`, 21, false, '111827', false, 0, 70));
        }
      } else if (blk.type === 'quote' && blk.text) {
        const runs = resolveBlockRuns(blk.text, blk.runs);
        const col = blk.style?.color
          ? blk.style.color.replace('#', '')
          : doc.category === 'certificat'
            ? accentHex
            : '334155';
        bodyParts.push(
          pRichRuns(
            runs,
            doc.category === 'certificat' ? 24 : 22,
            Boolean(blk.style?.bold),
            col,
            true,
            doc.category === 'certificat' ? 0 : 100,
            doc.category === 'certificat' ? 180 : 140,
            doc.category === 'certificat' ? 'center' : blk.style?.align
          )
        );
      } else if (blk.type === 'dialogue') {
        const head = `${(blk.speaker || 'PERSONNAGE').toUpperCase()}${blk.stageDirection ? ` (${blk.stageDirection})` : ''}`;
        bodyParts.push(pNormal(head, 21, true, accentHex, false, 120, 40, false, true));
        if (blk.text) {
          const runs = resolveBlockRuns(blk.text, blk.runs);
          const col = blk.style?.color ? blk.style.color.replace('#', '') : '111827';
          bodyParts.push(pRichRuns(runs, 22, false, col, false, 0, 120, blk.style?.align));
        }
      } else if (blk.type === 'table' && blk.table && blk.table.headers.length > 0) {
        const { headers, rows, highlightRows, highlightColor, title } = blk.table;
        const colCount = headers.length;
        const baseW = Math.floor(contentWidthTwips / colCount);
        const colWidths = Array.from({ length: colCount }, (_, i) =>
          i === colCount - 1 ? contentWidthTwips - baseW * (colCount - 1) : baseW
        );
        const hlSet = new Set(Array.isArray(highlightRows) ? highlightRows : []);
        const hlHex = (highlightColor || '#FEF08A').replace('#', '').toUpperCase();
        if (title) {
          bodyParts.push(pNormal(title, 22, true, accentHex, false, 120, 60, false, true));
        }
        const makeRow = (cells: string[], isHeader: boolean, rowIdx = -1) => {
          const isHl = !isHeader && hlSet.has(rowIdx);
          const fill = isHeader ? accentHex : isHl ? hlHex : rowIdx % 2 === 1 ? 'F8FAFC' : 'FFFFFF';
          const textColor = isHeader ? 'FFFFFF' : '111827';
          const trPr = isHeader ? '<w:trPr><w:tblHeader/><w:cantSplit/></w:trPr>' : '<w:trPr><w:cantSplit/></w:trPr>';
          return `<w:tr>${trPr}${Array.from({ length: colCount }, (_, cIdx) => {
            const c = cells[cIdx] || '';
            return `<w:tc><w:tcPr><w:tcW w:w="${colWidths[cIdx]}" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${fill}"/><w:tcMar><w:top w:w="90" w:type="dxa"/><w:bottom w:w="90" w:type="dxa"/><w:left w:w="120" w:type="dxa"/><w:right w:w="120" w:type="dxa"/></w:tcMar></w:tcPr><w:p><w:r><w:rPr>${isHeader || isHl ? '<w:b/>' : ''}<w:color w:val="${textColor}"/><w:sz w:val="20"/></w:rPr><w:t xml:space="preserve">${xmlEsc(c)}</w:t></w:r></w:p></w:tc>`;
          }).join('')}</w:tr>`;
        };

        const tblGrid = `<w:tblGrid>${colWidths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`;
        const tblXml = `<w:tbl><w:tblPr><w:tblW w:w="${contentWidthTwips}" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblBorders><w:top w:val="single" w:sz="8" w:color="${accentHex}"/><w:left w:val="single" w:sz="4" w:color="CBD5E1"/><w:bottom w:val="single" w:sz="8" w:color="${accentHex}"/><w:right w:val="single" w:sz="4" w:color="CBD5E1"/><w:insideH w:val="single" w:sz="4" w:color="CBD5E1"/><w:insideV w:val="single" w:sz="4" w:color="CBD5E1"/></w:tblBorders></w:tblPr>${tblGrid}${makeRow(headers, true)}${rows.map((r, rIdx) => makeRow(r, false, rIdx)).join('')}</w:tbl>`;
        bodyParts.push(tblXml);
        bodyParts.push('<w:p><w:pPr><w:spacing w:after="100"/></w:pPr></w:p>');
      } else if (blk.type === 'image' && blk.imageUrl) {
        bodyParts.push(
          await embedImageParagraph(blk.imageUrl, blk.caption, {
            widthCm: blk.widthCm,
            maxHeightCm: blk.maxHeightCm,
            align: blk.align,
          })
        );
      } else if (blk.type === 'signature' && blk.signature) {
        const sig = blk.signature;
        if (sig.placeAndDate) {
          bodyParts.push(pCentered(sig.placeAndDate, 20, false, '64748B', true, 160));
        }
        bodyParts.push(
          `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders><w:top w:val="none"/><w:left w:val="none"/><w:bottom w:val="none"/><w:right w:val="none"/><w:insideH w:val="none"/><w:insideV w:val="none"/></w:tblBorders></w:tblPr><w:tr><w:tc><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:color w:val="64748B"/><w:sz w:val="20"/></w:rPr><w:t>${xmlEsc(sig.leftLabel)}</w:t></w:r></w:p><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="22"/></w:rPr><w:t>${xmlEsc(sig.leftName)}</w:t></w:r></w:p></w:tc><w:tc><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:color w:val="64748B"/><w:sz w:val="20"/></w:rPr><w:t>${xmlEsc(sig.rightLabel)}</w:t></w:r></w:p><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="22"/></w:rPr><w:t>${xmlEsc(sig.rightName)}</w:t></w:r></w:p></w:tc></w:tr></w:tbl>`
        );
      }
    }
  }

  const pgSz =
    doc.orientation === 'landscape'
      ? '<w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/>'
      : '<w:pgSz w:w="11906" w:h="16838"/>';
  const pgBorders = doc.showBorder
    ? `<w:pgBorders w:offsetFrom="page"><w:top w:val="double" w:sz="6" w:space="24" w:color="${doc.category === 'certificat' ? accentHex : '1F2937'}"/><w:left w:val="double" w:sz="6" w:space="24" w:color="${doc.category === 'certificat' ? accentHex : '1F2937'}"/><w:bottom w:val="double" w:sz="6" w:space="24" w:color="${doc.category === 'certificat' ? accentHex : '1F2937'}"/><w:right w:val="double" w:sz="6" w:space="24" w:color="${doc.category === 'certificat' ? accentHex : '1F2937'}"/></w:pgBorders>`
    : '';

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <w:body>
    ${bodyParts.join('\n    ')}
    <w:sectPr>
      ${pgSz}
      <w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="708" w:footer="708" w:gutter="0"/>
      ${pgBorders}
    </w:sectPr>
  </w:body>
</w:document>`;

  const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const docRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${mediaEntries
    .map(
      (m) =>
        `<Relationship Id="${m.rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${m.name.replace('word/', '')}"/>`
    )
    .join('\n  ')}
</Relationships>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

  const entries: Array<{ name: string; data: Uint8Array }> = [
    { name: '[Content_Types].xml', data: enc.encode(contentTypesXml) },
    { name: '_rels/.rels', data: enc.encode(relsXml) },
    { name: 'word/document.xml', data: enc.encode(documentXml) },
    { name: 'word/_rels/document.xml.rels', data: enc.encode(docRelsXml) },
    ...mediaEntries.map((m) => ({ name: m.name, data: m.data })),
  ];

  return buildZipBytes(entries);
}

export function triggerFileDownload(bytes: Uint8Array, filename: string, mimeType: string): void {
  const safeCopy = new Uint8Array(bytes);
  const blob = new Blob([safeCopy], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 15000);
}
