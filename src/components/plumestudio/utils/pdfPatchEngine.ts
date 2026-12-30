import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';

export interface TextPatchOperation {
  id: string;
  /** 1-indexed PDF page number */
  page: number;
  /** Coordinates in PDF points from top-left (converted to pdf-lib bottom-left automatically) */
  x: number;
  yFromTop: number;
  width: number;
  height: number;
  newText: string;
  fontSize?: number;
  bold?: boolean;
  color?: [number, number, number];
  backgroundColor?: [number, number, number];
}

// Active live PDF patch operations (updated directly when edits are requested)
export const ACTIVE_PDF_PATCHES: TextPatchOperation[] = [];

/**
 * Fetches the base PDF and applies any active live patches via pdf-lib.
 * Returns raw Uint8Array bytes suitable for both pdf.js rendering and file download.
 */
export async function buildCurrentPdfBytes(sourceUrl: string): Promise<Uint8Array> {
  const response = await fetch(sourceUrl, { cache: 'no-store' });
  if (!response.ok) {
    throw new Error(`Impossible de charger le fichier PDF (${response.status}).`);
  }

  const sourceBytes = new Uint8Array(await response.arrayBuffer());

  if (ACTIVE_PDF_PATCHES.length === 0) {
    return sourceBytes;
  }

  const pdfDoc = await PDFDocument.load(sourceBytes);
  const regularFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const pages = pdfDoc.getPages();

  for (const patch of ACTIVE_PDF_PATCHES) {
    const pageIndex = patch.page - 1;
    if (pageIndex < 0 || pageIndex >= pages.length) continue;

    const page = pages[pageIndex];
    const { height: pageHeight } = page.getSize();
    const yBottom = pageHeight - patch.yFromTop - patch.height;
    const bg = patch.backgroundColor ?? [1, 1, 1];
    const fg = patch.color ?? [0.06, 0.09, 0.16];
    const fontSize = patch.fontSize ?? 11;

    page.drawRectangle({
      x: patch.x,
      y: yBottom,
      width: patch.width,
      height: patch.height,
      color: rgb(bg[0], bg[1], bg[2]),
    });

    if (patch.newText.trim().length > 0) {
      page.drawText(patch.newText, {
        x: patch.x + 2,
        y: yBottom + Math.max(2, (patch.height - fontSize) / 2),
        size: fontSize,
        font: patch.bold ? boldFont : regularFont,
        color: rgb(fg[0], fg[1], fg[2]),
      });
    }
  }

  return pdfDoc.save();
}

export function triggerPdfDownload(bytes: Uint8Array, filename: string): void {
  const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
    type: 'application/pdf',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
