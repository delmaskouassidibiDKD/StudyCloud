import {
  BillingDocument,
  MaintAsset,
  MaintProState,
  MaintTask,
  MaintVoucher,
  WorkshopSettings,
  computeBillingTotals,
  formatFcfa,
  formatFrDate,
  isTaskClosedStatus,
} from '../components/maintpro/types';

function cleanPdfText(raw: string | number | undefined | null): string {
  return String(raw ?? '')
    .replace(/\u2019|\u2018/g, "'")
    .replace(/\u201C|\u201D/g, '"')
    .replace(/\u2014|\u2013/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u0153/g, 'oe')
    .replace(/\u0152/g, 'OE')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x20-\xFF]/g, ' ')
    .trim();
}

function sanitizeDownloadFileName(raw: string): string {
  return String(raw || 'document')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/\.{2,}/g, '_')
    .slice(0, 120);
}

function sanitizeExcelFormulaCell(raw: unknown): string | number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  const s = String(raw ?? '');
  if (!s) return '';
  if (/^[\s\u0000-\u001F]*[=+\-@]/.test(s)) {
    if (/^-\d+(?:[.,]\d+)?$/.test(s.trim())) return s;
    return `'${s}`;
  }
  return s;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = sanitizeDownloadFileName(filename);
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(',')[1] || '';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function loadImageBytesForPdf(src: string): Promise<{ bytes: Uint8Array; isPng: boolean } | null> {
  try {
    let bytes: Uint8Array;
    if (src.startsWith('data:')) {
      bytes = dataUrlToUint8Array(src);
    } else if (/^https?:\/\//i.test(src)) {
      const res = await fetch(src);
      if (!res.ok) return null;
      bytes = new Uint8Array(await res.arrayBuffer());
    } else {
      return null;
    }
    if (bytes.length < 8) return null;
    const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
    return { bytes, isPng };
  } catch {
    return null;
  }
}

function wrapText(text: string, maxChars: number): string[] {
  const cleaned = cleanPdfText(text);
  if (!cleaned) return [''];
  const words = cleaned.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    if ((current + ' ' + w).trim().length <= maxChars) {
      current = (current + ' ' + w).trim();
    } else {
      if (current) lines.push(current);
      current = w.length > maxChars ? w.slice(0, maxChars) : w;
    }
  }
  if (current) lines.push(current);
  return lines;
}

const STATUS_LABELS: Record<string, string> = {
  NOUVELLE: 'Nouvelle',
  PLANIFIEE: 'Planifiee',
  A_FAIRE: 'A faire',
  EN_COURS: 'En cours',
  BLOQUEE_PIECE: 'Bloquee piece',
  EN_ATTENTE_PIECE: 'Attente piece',
  RESOLUE: 'Resolue',
  TERMINEE: 'Terminee',
  CLOTUREE: 'Cloturee',
  ANNULEE: 'Annulee',
};

const VOUCHER_STEP_LABELS: Record<string, string> = {
  RECU: 'Recu operateur',
  SIGNE: 'Signe maintenancier',
  DEPOSE_CAISSE: 'Depose a la caisse',
  PIECES_RECUPEREES: 'Pieces recuperees',
};

/**
 * 1. Export PDF de l'Emploi du temps journalier des pannes & activités
 */
export async function exportDailySchedulePdf(params: {
  dateIso: string;
  tasks: Array<MaintTask & { isCarriedOver?: boolean }>;
  settings: WorkshopSettings;
  teamMap: Record<string, string>;
}): Promise<void> {
  const { dateIso, tasks, settings, teamMap } = params;
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdf.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 841.89; // A4 Paysage
  const pageHeight = 595.28;
  let page = pdf.addPage([pageWidth, pageHeight]);
  let y = pageHeight - 40;

  const drawHeader = () => {
    page.drawRectangle({ x: 32, y: pageHeight - 78, width: pageWidth - 64, height: 46, color: rgb(0.95, 0.97, 1), borderColor: rgb(0.8, 0.85, 0.92), borderWidth: 1 });
    page.drawText(cleanPdfText(settings.workshopName.toUpperCase()), { x: 44, y: pageHeight - 50, size: 13, font: fontBold, color: rgb(0, 0.32, 0.76) });
    page.drawText(cleanPdfText(`Emploi du temps des pannes et activites - Journee du ${formatFrDate(dateIso)}`), { x: 44, y: pageHeight - 66, size: 10, font, color: rgb(0.15, 0.2, 0.28) });
    const doneCount = tasks.filter((t) => isTaskClosedStatus(t.status)).length;
    page.drawText(cleanPdfText(`Resolues : ${doneCount}/${tasks.length}`), { x: pageWidth - 170, y: pageHeight - 58, size: 10.5, font: fontBold, color: rgb(0.08, 0.14, 0.24) });
    y = pageHeight - 98;

    // En-tête du tableau
    const cols = [
      { label: 'Fait', x: 32, w: 36 },
      { label: 'Machine / Equipement', x: 68, w: 160 },
      { label: 'Panne / Activite', x: 228, w: 260 },
      { label: 'Technicien(s)', x: 488, w: 118 },
      { label: 'Fin prevue', x: 606, w: 74 },
      { label: 'Statut', x: 680, w: 130 },
    ];
    page.drawRectangle({ x: 32, y: y - 16, width: pageWidth - 64, height: 22, color: rgb(0.06, 0.11, 0.2) });
    for (const c of cols) {
      page.drawText(c.label, { x: c.x + 6, y: y - 10, size: 9, font: fontBold, color: rgb(1, 1, 1) });
    }
    y -= 22;
  };

  drawHeader();

  for (let i = 0; i < tasks.length; i++) {
    const t = tasks[i];
    if (y < 60) {
      page = pdf.addPage([pageWidth, pageHeight]);
      drawHeader();
    }
    const rowH = 26;
    if (i % 2 === 1) {
      page.drawRectangle({ x: 32, y: y - rowH + 6, width: pageWidth - 64, height: rowH, color: rgb(0.97, 0.98, 0.99) });
    }
    page.drawLine({ start: { x: 32, y: y - rowH + 6 }, end: { x: pageWidth - 32, y: y - rowH + 6 }, thickness: 0.6, color: rgb(0.84, 0.87, 0.91) });

    // Case à cocher
    const boxX = 43;
    const boxY = y - 11;
    page.drawRectangle({ x: boxX, y: boxY, width: 11, height: 11, borderColor: rgb(0.3, 0.35, 0.45), borderWidth: 1 });
    if (isTaskClosedStatus(t.status)) {
      page.drawText('X', { x: boxX + 2.5, y: boxY + 2, size: 8.5, font: fontBold, color: rgb(0.08, 0.55, 0.28) });
    }

    const machineLabel = cleanPdfText(t.assetName).slice(0, 28);
    const titleLabel = cleanPdfText((t.isCarriedOver ? `[Reporte ${formatFrDate(t.scheduledDate)}] ` : '') + t.title).slice(0, 50);
    const techs = cleanPdfText(t.technicianIds.map((id) => teamMap[id] || '').filter(Boolean).join(', ') || 'Non assigne').slice(0, 20);

    page.drawText(machineLabel, { x: 74, y: y - 9, size: 8.8, font: fontBold, color: rgb(0.08, 0.13, 0.22) });
    page.drawText(titleLabel, { x: 234, y: y - 9, size: 8.8, font, color: rgb(0.15, 0.2, 0.28) });
    page.drawText(techs, { x: 494, y: y - 9, size: 8.5, font, color: rgb(0.25, 0.3, 0.38) });
    page.drawText(cleanPdfText(formatFrDate(t.dueDate)), { x: 612, y: y - 9, size: 8.5, font, color: rgb(0.15, 0.2, 0.28) });
    page.drawText(cleanPdfText(STATUS_LABELS[t.status] || t.status), {
      x: 686,
      y: y - 9,
      size: 8.5,
      font: fontBold,
      color: isTaskClosedStatus(t.status) ? rgb(0.08, 0.55, 0.28) : t.priority === 'URGENTE' ? rgb(0.8, 0.14, 0.14) : rgb(0.15, 0.22, 0.35),
    });

    y -= rowH;
  }

  page.drawText(cleanPdfText(`Chef Maintenancier : ${settings.chiefName}  |  Genere via StudyCloud MaintPro`), {
    x: 32,
    y: 22,
    size: 8,
    font,
    color: rgb(0.45, 0.5, 0.58),
  });

  const bytes = await pdf.save();
  triggerBlobDownload(new Blob([bytes], { type: 'application/pdf' }), `Programme_Pannes_${dateIso}.pdf`);
}

/**
 * 2. Export PDF A4 d'un Devis ou d'une Facture (FCFA + TVA + QR de vérification)
 */
export async function exportBillingDocPdf(doc: BillingDocument, settings: WorkshopSettings): Promise<void> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const QRCode = (await import('qrcode')).default;
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const page = pdf.addPage([595.28, 841.89]); // A4 Portrait
  const { subtotalHt, vatAmount, totalTtc } = computeBillingTotals(doc);

  // Bandeau haut
  page.drawRectangle({ x: 36, y: 742, width: 523, height: 66, color: rgb(0.96, 0.97, 0.99), borderColor: rgb(0.82, 0.86, 0.92), borderWidth: 1 });
  page.drawText(cleanPdfText(settings.workshopName), { x: 48, y: 786, size: 14, font: fontBold, color: rgb(0, 0.32, 0.76) });
  page.drawText(cleanPdfText(`${settings.companyName} - ${settings.address}`), { x: 48, y: 769, size: 8.5, font, color: rgb(0.3, 0.35, 0.45) });
  page.drawText(cleanPdfText(`Tel : ${settings.phone}  |  Chef : ${settings.chiefName}`), { x: 48, y: 755, size: 8.5, font, color: rgb(0.3, 0.35, 0.45) });

  const docLabel = doc.type === 'DEVIS' ? 'DEVIS INTERVENTION' : 'FACTURE MAINTENANCE';
  page.drawText(docLabel, { x: 392, y: 786, size: 12.5, font: fontBold, color: rgb(0.08, 0.13, 0.22) });
  page.drawText(cleanPdfText(`N° ${doc.number}`), { x: 392, y: 769, size: 10, font: fontBold, color: rgb(0, 0.32, 0.76) });
  page.drawText(cleanPdfText(`Date : ${formatFrDate(doc.date)}`), { x: 392, y: 755, size: 8.5, font, color: rgb(0.3, 0.35, 0.45) });

  // Bloc destinataire & équipement
  page.drawRectangle({ x: 36, y: 662, width: 523, height: 66, borderColor: rgb(0.84, 0.87, 0.92), borderWidth: 0.9 });
  page.drawText('DESTINATAIRE / SERVICE', { x: 48, y: 712, size: 8, font: fontBold, color: rgb(0.45, 0.5, 0.58) });
  page.drawText(cleanPdfText(doc.clientOrService), { x: 48, y: 697, size: 10.5, font: fontBold, color: rgb(0.08, 0.13, 0.22) });
  if (doc.contactPhone) {
    page.drawText(cleanPdfText(`Contact : ${doc.contactPhone}`), { x: 48, y: 682, size: 8.5, font, color: rgb(0.3, 0.35, 0.45) });
  }
  page.drawText(cleanPdfText(`Objet : ${doc.subject}`), { x: 48, y: 669, size: 8.8, font: fontBold, color: rgb(0.15, 0.2, 0.28) });
  if (doc.assetName) {
    page.drawText(cleanPdfText(`Machine : ${doc.assetName}`), { x: 335, y: 697, size: 9, font: fontBold, color: rgb(0.15, 0.2, 0.28) });
  }
  if (doc.validUntil) {
    page.drawText(cleanPdfText(`Valide jusqu'au : ${formatFrDate(doc.validUntil)}`), { x: 335, y: 682, size: 8.5, font, color: rgb(0.3, 0.35, 0.45) });
  }

  // En-tête tableau lignes
  let y = 636;
  page.drawRectangle({ x: 36, y: y - 16, width: 523, height: 22, color: rgb(0.06, 0.11, 0.2) });
  page.drawText('Designation', { x: 44, y: y - 10, size: 9, font: fontBold, color: rgb(1, 1, 1) });
  page.drawText('Type', { x: 315, y: y - 10, size: 9, font: fontBold, color: rgb(1, 1, 1) });
  page.drawText('Qte', { x: 382, y: y - 10, size: 9, font: fontBold, color: rgb(1, 1, 1) });
  page.drawText('P.U.', { x: 422, y: y - 10, size: 9, font: fontBold, color: rgb(1, 1, 1) });
  page.drawText('Total', { x: 492, y: y - 10, size: 9, font: fontBold, color: rgb(1, 1, 1) });
  y -= 24;

  for (let i = 0; i < doc.lines.length; i++) {
    const line = doc.lines[i];
    const rowTotal = (line.quantity || 0) * (line.unitPriceFcfa || 0);
    const kindText = line.kind === 'MAIN_DOEUVRE' ? 'Main-oeuvre' : line.kind === 'PIECE' ? 'Piece' : 'Autre';
    const descLines = wrapText(line.description, 44);
    const rowH = Math.max(22, descLines.length * 12 + 10);

    if (i % 2 === 1) {
      page.drawRectangle({ x: 36, y: y - rowH + 8, width: 523, height: rowH, color: rgb(0.97, 0.98, 0.99) });
    }
    page.drawLine({ start: { x: 36, y: y - rowH + 8 }, end: { x: 559, y: y - rowH + 8 }, thickness: 0.6, color: rgb(0.86, 0.89, 0.93) });

    descLines.forEach((dl, idx) => {
      page.drawText(dl, { x: 44, y: y - 4 - idx * 12, size: 8.8, font, color: rgb(0.1, 0.15, 0.24) });
    });
    page.drawText(kindText, { x: 315, y: y - 4, size: 8.4, font, color: rgb(0.32, 0.37, 0.46) });
    page.drawText(String(line.quantity), { x: 386, y: y - 4, size: 8.8, font, color: rgb(0.1, 0.15, 0.24) });
    page.drawText(cleanPdfText(formatFcfa(line.unitPriceFcfa, '')), { x: 422, y: y - 4, size: 8.6, font, color: rgb(0.1, 0.15, 0.24) });
    page.drawText(cleanPdfText(formatFcfa(rowTotal, '')), { x: 492, y: y - 4, size: 8.8, font: fontBold, color: rgb(0.08, 0.13, 0.22) });

    y -= rowH;
  }

  // Totaux
  y -= 18;
  page.drawRectangle({ x: 345, y: y - 62, width: 214, height: 74, color: rgb(0.96, 0.97, 0.99), borderColor: rgb(0.8, 0.85, 0.92), borderWidth: 1 });
  page.drawText('Sous-total HT', { x: 357, y: y - 6, size: 9, font, color: rgb(0.3, 0.35, 0.45) });
  page.drawText(cleanPdfText(formatFcfa(subtotalHt, settings.currency)), { x: 455, y: y - 6, size: 9, font: fontBold, color: rgb(0.1, 0.15, 0.24) });
  page.drawText(cleanPdfText(doc.applyVat ? `TVA (${doc.vatRate}%)` : 'TVA (Exonere)'), { x: 357, y: y - 24, size: 9, font, color: rgb(0.3, 0.35, 0.45) });
  page.drawText(cleanPdfText(formatFcfa(vatAmount, settings.currency)), { x: 455, y: y - 24, size: 9, font: fontBold, color: rgb(0.1, 0.15, 0.24) });
  page.drawLine({ start: { x: 355, y: y - 35 }, end: { x: 549, y: y - 35 }, thickness: 0.9, color: rgb(0.75, 0.8, 0.88) });
  page.drawText('TOTAL TTC', { x: 357, y: y - 52, size: 10.5, font: fontBold, color: rgb(0, 0.32, 0.76) });
  page.drawText(cleanPdfText(formatFcfa(totalTtc, settings.currency)), { x: 446, y: y - 52, size: 10.5, font: fontBold, color: rgb(0, 0.32, 0.76) });

  // QR de vérification + Bloc signature
  try {
    const qrDataUrl = await QRCode.toDataURL(
      `MAINTPRO|${doc.number}|${doc.type}|${totalTtc} ${settings.currency}|${doc.date}`,
      { width: 120, margin: 1 }
    );
    const qrImg = await pdf.embedPng(dataUrlToUint8Array(qrDataUrl));
    page.drawImage(qrImg, { x: 42, y: y - 62, width: 68, height: 68 });
    page.drawText('Verification document', { x: 118, y: y - 24, size: 8, font: fontBold, color: rgb(0.25, 0.3, 0.38) });
    page.drawText(cleanPdfText(doc.number), { x: 118, y: y - 38, size: 8, font, color: rgb(0.4, 0.45, 0.55) });
  } catch {
    // Ignorer si échec QR
  }

  if (doc.notes) {
    const noteY = Math.max(130, y - 94);
    page.drawText('Observations :', { x: 36, y: noteY, size: 8.5, font: fontBold, color: rgb(0.2, 0.25, 0.34) });
    wrapText(doc.notes, 90).forEach((ln, idx) => {
      page.drawText(ln, { x: 36, y: noteY - 14 - idx * 12, size: 8.5, font, color: rgb(0.32, 0.37, 0.46) });
    });
  }

  // Cadre Visa & Cachet
  page.drawRectangle({ x: 360, y: 54, width: 199, height: 62, borderColor: rgb(0.8, 0.84, 0.9), borderWidth: 0.8 });
  page.drawText('Visa & Cachet Chef Maintenance', { x: 372, y: 102, size: 8, font: fontBold, color: rgb(0.35, 0.4, 0.5) });
  page.drawText(cleanPdfText(settings.chiefName), { x: 372, y: 64, size: 8.5, font, color: rgb(0.2, 0.25, 0.34) });

  const bytes = await pdf.save();
  triggerBlobDownload(new Blob([bytes], { type: 'application/pdf' }), `${doc.number}.pdf`);
}

/**
 * 3. Export PDF d'un Bon de demande de pièce (avec signature tactile intégrée)
 */
export async function exportVoucherPdf(voucher: MaintVoucher, settings: WorkshopSettings): Promise<void> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const page = pdf.addPage([595.28, 841.89]);

  page.drawRectangle({ x: 36, y: 748, width: 523, height: 60, color: rgb(0.95, 0.97, 1), borderColor: rgb(0.8, 0.85, 0.92), borderWidth: 1 });
  page.drawText(cleanPdfText(settings.workshopName), { x: 48, y: 788, size: 13, font: fontBold, color: rgb(0, 0.32, 0.76) });
  page.drawText(cleanPdfText(`BON DE DEMANDE DE PIECE - N° ${voucher.number}`), { x: 48, y: 768, size: 10.5, font: fontBold, color: rgb(0.08, 0.13, 0.22) });
  page.drawText(cleanPdfText(`Date : ${formatFrDate(voucher.date)}  |  Etape : ${VOUCHER_STEP_LABELS[voucher.step] || voucher.step}`), { x: 48, y: 754, size: 8.5, font, color: rgb(0.3, 0.36, 0.46) });

  let y = 720;
  page.drawText(cleanPdfText(`Machine : ${voucher.assetName}`), { x: 40, y, size: 10, font: fontBold, color: rgb(0.1, 0.15, 0.24) });
  y -= 18;
  page.drawText(cleanPdfText(`Operateur demandeur : ${voucher.operatorName || '-'}`), { x: 40, y, size: 9, font, color: rgb(0.25, 0.3, 0.4) });
  page.drawText(cleanPdfText(`Maintenancier : ${voucher.technicianName || '-'}`), { x: 310, y, size: 9, font, color: rgb(0.25, 0.3, 0.4) });
  y -= 16;
  page.drawText(cleanPdfText(`Depot caisse / magasin : ${voucher.caisseRecipient || 'Caisse / Magasin'}`), { x: 40, y, size: 9, font, color: rgb(0.25, 0.3, 0.4) });
  y -= 24;

  // Lignes de pièces
  page.drawRectangle({ x: 36, y: y - 14, width: 523, height: 20, color: rgb(0.06, 0.11, 0.2) });
  page.drawText('Reference', { x: 44, y: y - 8, size: 8.8, font: fontBold, color: rgb(1, 1, 1) });
  page.drawText('Designation piece', { x: 160, y: y - 8, size: 8.8, font: fontBold, color: rgb(1, 1, 1) });
  page.drawText('Quantite', { x: 485, y: y - 8, size: 8.8, font: fontBold, color: rgb(1, 1, 1) });
  y -= 22;

  for (const line of voucher.lines) {
    page.drawLine({ start: { x: 36, y: y - 10 }, end: { x: 559, y: y - 10 }, thickness: 0.6, color: rgb(0.86, 0.89, 0.93) });
    page.drawText(cleanPdfText(line.ref || '-'), { x: 44, y: y - 4, size: 8.8, font, color: rgb(0.2, 0.25, 0.35) });
    page.drawText(cleanPdfText(line.designation), { x: 160, y: y - 4, size: 8.8, font: fontBold, color: rgb(0.1, 0.15, 0.24) });
    page.drawText(String(line.quantity), { x: 498, y: y - 4, size: 9, font: fontBold, color: rgb(0.1, 0.15, 0.24) });
    y -= 22;
  }

  if (voucher.notes) {
    y -= 10;
    page.drawText(cleanPdfText(`Notes : ${voucher.notes}`), { x: 40, y, size: 8.8, font, color: rgb(0.3, 0.35, 0.45) });
    y -= 20;
  }

  // Photo du bon papier si présente (supporte data URL et URL signée R2)
  if (voucher.photoDataUrl) {
    try {
      const loaded = await loadImageBytesForPdf(voucher.photoDataUrl);
      if (loaded) {
        const img = loaded.isPng ? await pdf.embedPng(loaded.bytes) : await pdf.embedJpg(loaded.bytes);
        const dims = img.scaleToFit(240, 210);
        page.drawText('Scan / Photo du bon papier original :', { x: 40, y: y - 8, size: 8.5, font: fontBold, color: rgb(0.25, 0.3, 0.4) });
        page.drawImage(img, { x: 40, y: y - 20 - dims.height, width: dims.width, height: dims.height });
      }
    } catch {
      // ignore invalid image
    }
  }

  // Cadre signature maintenancier
  page.drawRectangle({ x: 325, y: 120, width: 234, height: 110, borderColor: rgb(0.75, 0.8, 0.88), borderWidth: 1 });
  page.drawText('Signature Maintenancier', { x: 337, y: 214, size: 8.5, font: fontBold, color: rgb(0.2, 0.25, 0.34) });
  if (voucher.signedAt) {
    page.drawText(cleanPdfText(`Signe le ${voucher.signedAt}`), { x: 337, y: 201, size: 7.8, font, color: rgb(0.08, 0.55, 0.28) });
  }
  if (voucher.signatureDataUrl) {
    try {
      const loadedSig = await loadImageBytesForPdf(voucher.signatureDataUrl);
      if (loadedSig) {
        const sigImg = loadedSig.isPng ? await pdf.embedPng(loadedSig.bytes) : await pdf.embedJpg(loadedSig.bytes);
        const dims = sigImg.scaleToFit(200, 68);
        page.drawImage(sigImg, { x: 340, y: 128, width: dims.width, height: dims.height });
      }
    } catch {
      // ignore
    }
  }

  const bytes = await pdf.save();
  triggerBlobDownload(new Blob([bytes], { type: 'application/pdf' }), `${voucher.number}.pdf`);
}

/**
 * 4. Export PDF Étiquette QR Code (1 machine OU Planche A4 complète de l'atelier)
 */
export async function exportAssetQrSheetPdf(assets: MaintAsset[], settings: WorkshopSettings): Promise<void> {
  if (assets.length === 0) return;
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const QRCode = (await import('qrcode')).default;
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdf.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const cols = 2;
  const rows = 4;
  const perPage = cols * rows;
  const marginX = 36;
  const marginY = 48;
  const gapX = 18;
  const gapY = 16;
  const cardW = (pageWidth - marginX * 2 - gapX) / cols;
  const cardH = (pageHeight - marginY * 2 - gapY * (rows - 1) - 34) / rows;

  for (let idx = 0; idx < assets.length; idx++) {
    const slot = idx % perPage;
    if (slot === 0) {
      const page = pdf.addPage([pageWidth, pageHeight]);
      page.drawText(cleanPdfText(`${settings.workshopName} - Planche Etiquettes QR Machines`), {
        x: marginX,
        y: pageHeight - 32,
        size: 11,
        font: fontBold,
        color: rgb(0, 0.32, 0.76),
      });
    }
    const page = pdf.getPages()[pdf.getPageCount() - 1];
    const col = slot % cols;
    const row = Math.floor(slot / cols);
    const x = marginX + col * (cardW + gapX);
    const y = pageHeight - marginY - 26 - (row + 1) * cardH - row * gapY;
    const asset = assets[idx];

    page.drawRectangle({ x, y, width: cardW, height: cardH, borderColor: rgb(0.72, 0.78, 0.86), borderWidth: 1, color: rgb(1, 1, 1) });
    page.drawRectangle({ x, y: y + cardH - 22, width: cardW, height: 22, color: rgb(0.06, 0.11, 0.2) });
    page.drawText(cleanPdfText(asset.code), { x: x + 10, y: y + cardH - 15, size: 9.5, font: fontBold, color: rgb(1, 1, 1) });
    page.drawText(cleanPdfText(asset.category).slice(0, 22), { x: x + cardW - 110, y: y + cardH - 15, size: 7.5, font, color: rgb(0.75, 0.85, 1) });

    const qrPayload = asset.qrToken
      ? `${typeof window !== 'undefined' ? window.location.origin : 'https://studycloud.app'}/?maintpro_qr=${encodeURIComponent(asset.qrToken)}`
      : `MAINTPRO://asset/${asset.code}|${asset.name}`;
    const qrUrl = await QRCode.toDataURL(qrPayload, { width: 160, margin: 1 });
    const qrImg = await pdf.embedPng(dataUrlToUint8Array(qrUrl));
    const qrSize = Math.min(92, cardH - 36);
    page.drawImage(qrImg, { x: x + 10, y: y + 12, width: qrSize, height: qrSize });

    const textX = x + qrSize + 20;
    const nameLines = wrapText(asset.name, 19).slice(0, 2);
    nameLines.forEach((ln, li) => {
      page.drawText(ln, { x: textX, y: y + cardH - 42 - li * 13, size: 9.5, font: fontBold, color: rgb(0.08, 0.13, 0.22) });
    });
    page.drawText(cleanPdfText(asset.location).slice(0, 22), { x: textX, y: y + cardH - 74, size: 8, font, color: rgb(0.32, 0.37, 0.46) });
    page.drawText(cleanPdfText(`S/N: ${asset.serialNumber || '-'}`).slice(0, 22), { x: textX, y: y + cardH - 88, size: 7.5, font, color: rgb(0.45, 0.5, 0.58) });
    page.drawText('Scanner pour signaler une panne', { x: textX, y: y + 14, size: 7, font: fontBold, color: rgb(0, 0.32, 0.76) });
  }

  const bytes = await pdf.save();
  const filename = assets.length === 1 ? `QR_${assets[0].code}.pdf` : `Planche_QR_Atelier.pdf`;
  triggerBlobDownload(new Blob([bytes], { type: 'application/pdf' }), filename);
}

/**
 * 5. Export PDF du Bilan Hebdomadaire Direction (KPIs + Disponibilité + MTTR + Top pannes)
 */
export async function exportWeeklyReportPdf(state: MaintProState): Promise<void> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const page = pdf.addPage([595.28, 841.89]);

  const totalAssets = state.assets.length;
  const runningAssets = state.assets.filter((a) => a.status === 'EN_MARCHE').length;
  const availabilityLabel = totalAssets > 0 ? `${Math.round((runningAssets / totalAssets) * 100)}%` : 'N/D';
  const resolvedTasks = state.tasks.filter((t) => isTaskClosedStatus(t.status));
  const openTasks = state.tasks.filter((t) => !isTaskClosedStatus(t.status) && t.status !== 'ANNULEE');
  const mttrSamples = resolvedTasks
    .map((t) => t.downtimeMinutes || Math.round(t.elapsedSeconds / 60))
    .filter((v) => v > 0);
  const avgMttrLabel = mttrSamples.length
    ? `${Math.round(mttrSamples.reduce((s, v) => s + v, 0) / mttrSamples.length)} min`
    : 'N/D';
  const totalCost = state.tasks.reduce((s, t) => s + (t.estimatedCostFcfa || 0), 0);

  page.drawRectangle({ x: 36, y: 744, width: 523, height: 64, color: rgb(0.95, 0.97, 1), borderColor: rgb(0.8, 0.85, 0.92), borderWidth: 1 });
  page.drawText(cleanPdfText(state.settings.workshopName), { x: 48, y: 787, size: 14, font: fontBold, color: rgb(0, 0.32, 0.76) });
  page.drawText('BILAN HEBDOMADAIRE MAINTENANCE & DIRECTION', { x: 48, y: 768, size: 10.5, font: fontBold, color: rgb(0.08, 0.13, 0.22) });
  page.drawText(cleanPdfText(`Chef Maintenancier : ${state.settings.chiefName}  |  Edite le ${formatFrDate(new Date().toISOString().slice(0, 10))}`), {
    x: 48,
    y: 754,
    size: 8.5,
    font,
    color: rgb(0.32, 0.37, 0.46),
  });

  // 4 cartes KPI
  const kpis = [
    { label: 'Disponibilite parc', value: availabilityLabel },
    { label: 'OT clotures', value: `${resolvedTasks.length}/${state.tasks.length}` },
    { label: 'MTTR moyen', value: avgMttrLabel },
    { label: 'Cout estime', value: formatFcfa(totalCost, state.settings.currency) },
  ];
  const cardW = 124;
  kpis.forEach((k, i) => {
    const x = 36 + i * (cardW + 9);
    page.drawRectangle({ x, y: 668, width: cardW, height: 58, borderColor: rgb(0.82, 0.86, 0.92), borderWidth: 1, color: rgb(1, 1, 1) });
    page.drawText(cleanPdfText(k.label), { x: x + 10, y: 709, size: 8, font, color: rgb(0.4, 0.45, 0.54) });
    page.drawText(cleanPdfText(k.value), { x: x + 10, y: 685, size: 12.5, font: fontBold, color: rgb(0.08, 0.13, 0.22) });
  });

  // Top machines en panne
  let y = 640;
  page.drawText('1. Activite par machine (interventions et temps d arret)', { x: 36, y, size: 10.5, font: fontBold, color: rgb(0.08, 0.13, 0.22) });
  y -= 18;
  page.drawRectangle({ x: 36, y: y - 14, width: 523, height: 20, color: rgb(0.06, 0.11, 0.2) });
  page.drawText('Machine', { x: 44, y: y - 8, size: 8.8, font: fontBold, color: rgb(1, 1, 1) });
  page.drawText('Statut actuel', { x: 260, y: y - 8, size: 8.8, font: fontBold, color: rgb(1, 1, 1) });
  page.drawText('Pannes', { x: 380, y: y - 8, size: 8.8, font: fontBold, color: rgb(1, 1, 1) });
  page.drawText('Arret (min)', { x: 440, y: y - 8, size: 8.8, font: fontBold, color: rgb(1, 1, 1) });
  page.drawText('Cout', { x: 505, y: y - 8, size: 8.8, font: fontBold, color: rgb(1, 1, 1) });
  y -= 22;

  for (const asset of state.assets) {
    const assetTasks = state.tasks.filter((t) => t.assetId === asset.id);
    const downMin = assetTasks.reduce((s, t) => s + (t.downtimeMinutes || 0), 0);
    const cost = assetTasks.reduce((s, t) => s + (t.estimatedCostFcfa || 0), 0);
    page.drawLine({ start: { x: 36, y: y - 10 }, end: { x: 559, y: y - 10 }, thickness: 0.6, color: rgb(0.86, 0.89, 0.93) });
    page.drawText(cleanPdfText(asset.name).slice(0, 34), { x: 44, y: y - 4, size: 8.8, font: fontBold, color: rgb(0.1, 0.15, 0.24) });
    page.drawText(cleanPdfText(asset.status.replace('_', ' ')), { x: 260, y: y - 4, size: 8.5, font, color: rgb(0.25, 0.3, 0.4) });
    page.drawText(String(assetTasks.length), { x: 392, y: y - 4, size: 8.8, font, color: rgb(0.1, 0.15, 0.24) });
    page.drawText(`${downMin}`, { x: 452, y: y - 4, size: 8.8, font, color: rgb(0.1, 0.15, 0.24) });
    page.drawText(cleanPdfText(formatFcfa(cost, '')), { x: 505, y: y - 4, size: 8.6, font: fontBold, color: rgb(0.1, 0.15, 0.24) });
    y -= 22;
  }

  // Pannes en suspens / reportées
  y -= 18;
  page.drawText(`2. Pannes en cours ou reportees (${openTasks.length})`, { x: 36, y, size: 10.5, font: fontBold, color: rgb(0.08, 0.13, 0.22) });
  y -= 18;
  for (const t of openTasks.slice(0, 8)) {
    page.drawText(cleanPdfText(`- [${formatFrDate(t.dueDate)}] ${t.assetName} : ${t.title} (${STATUS_LABELS[t.status] || t.status})`).slice(0, 96), {
      x: 42,
      y,
      size: 8.6,
      font,
      color: rgb(0.18, 0.23, 0.32),
    });
    y -= 16;
  }

  // Pièces manquantes
  const pendingParts = state.missingParts.filter((p) => p.status !== 'MONTEE');
  y -= 12;
  page.drawText(`3. Pieces manquantes a suivre (${pendingParts.length})`, { x: 36, y, size: 10.5, font: fontBold, color: rgb(0.08, 0.13, 0.22) });
  y -= 18;
  for (const p of pendingParts.slice(0, 6)) {
    page.drawText(cleanPdfText(`- ${p.name} (x${p.quantity}) - ${p.assetName} [${p.status}]`).slice(0, 96), {
      x: 42,
      y,
      size: 8.6,
      font,
      color: rgb(0.18, 0.23, 0.32),
    });
    y -= 16;
  }

  const bytes = await pdf.save();
  triggerBlobDownload(new Blob([bytes], { type: 'application/pdf' }), `Bilan_Hebdo_Maintenance_${new Date().toISOString().slice(0, 10)}.pdf`);
}

/**
 * 6. Export Excel (.xlsx) complet des activités, machines, bons et devis/factures
 */
export async function exportWorkshopExcel(state: MaintProState): Promise<void> {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();
  const teamMap = Object.fromEntries(state.team.map((m) => [m.id, m.name]));

  const tasksSheet = XLSX.utils.json_to_sheet(
    state.tasks.map((t) => ({
      Date_Prevue: sanitizeExcelFormulaCell(formatFrDate(t.scheduledDate)),
      Date_Fin_Prevue: sanitizeExcelFormulaCell(formatFrDate(t.dueDate)),
      Machine: sanitizeExcelFormulaCell(t.assetName),
      Panne_Activite: sanitizeExcelFormulaCell(t.title),
      Priorite: sanitizeExcelFormulaCell(t.priority),
      Statut: sanitizeExcelFormulaCell(STATUS_LABELS[t.status] || t.status),
      Techniciens: sanitizeExcelFormulaCell(t.technicianIds.map((id) => teamMap[id] || '').filter(Boolean).join(', ')),
      Arret_Minutes: Number(t.downtimeMinutes) || 0,
      Cout_Estime: Number(t.estimatedCostFcfa) || 0,
    }))
  );
  XLSX.utils.book_append_sheet(wb, tasksSheet, 'Programme_Pannes');

  const assetsSheet = XLSX.utils.json_to_sheet(
    state.assets.map((a) => ({
      Code: sanitizeExcelFormulaCell(a.code),
      Machine: sanitizeExcelFormulaCell(a.name),
      Categorie: sanitizeExcelFormulaCell(a.category),
      Marque_Modele: sanitizeExcelFormulaCell(a.brandModel),
      Zone: sanitizeExcelFormulaCell(a.location),
      Statut: sanitizeExcelFormulaCell(a.status),
      Preventif_Jours: Number(a.preventiveEveryDays) || 0,
    }))
  );
  XLSX.utils.book_append_sheet(wb, assetsSheet, 'Equipements');

  const billingSheet = XLSX.utils.json_to_sheet(
    state.billingDocs.map((d) => {
      const totals = computeBillingTotals(d);
      return {
        Numero: sanitizeExcelFormulaCell(d.number),
        Type: sanitizeExcelFormulaCell(d.type),
        Date: sanitizeExcelFormulaCell(formatFrDate(d.date)),
        Destinataire: sanitizeExcelFormulaCell(d.clientOrService),
        Machine: sanitizeExcelFormulaCell(d.assetName || ''),
        Objet: sanitizeExcelFormulaCell(d.subject),
        Total_HT: Number(totals.subtotalHt) || 0,
        TVA: Number(totals.vatAmount) || 0,
        Total_TTC: Number(totals.totalTtc) || 0,
        Statut: sanitizeExcelFormulaCell(d.status),
      };
    })
  );
  XLSX.utils.book_append_sheet(wb, billingSheet, 'Devis_Factures');

  const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  triggerBlobDownload(
    new Blob([wbout], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    `Suivi_Maintenance_${new Date().toISOString().slice(0, 10)}.xlsx`
  );
}

/**
 * 7. Texte prêt pour partage WhatsApp
 */
export function buildWhatsAppSummary(state: MaintProState): string {
  const today = new Date().toISOString().slice(0, 10);
  const stopped = state.assets.filter((a) => a.status === 'A_LARRET');
  const openTasks = state.tasks.filter((t) => !isTaskClosedStatus(t.status) && t.status !== 'ANNULEE');
  const resolvedToday = state.tasks.filter(
    (t) => isTaskClosedStatus(t.status) && (t.completedDate === today || t.scheduledDate === today)
  );
  const pendingVouchers = state.vouchers.filter((v) => v.step !== 'PIECES_RECUPEREES');

  const lines = [
    `*${state.settings.workshopName}* — Point Maintenance du ${formatFrDate(today)}`,
    `• Machines en marche : ${state.assets.filter((a) => a.status === 'EN_MARCHE').length}/${state.assets.length}`,
    `• Machines à l'arrêt : ${stopped.length}${stopped.length ? ` (${stopped.map((s) => s.name).join(', ')})` : ''}`,
    `• Pannes résolues aujourd'hui : ${resolvedToday.length}`,
    `• Pannes en cours / reportées : ${openTasks.length}`,
    `• Bons à suivre (signature / caisse) : ${pendingVouchers.length}`,
  ];
  if (openTasks.length > 0) {
    lines.push('', '*Priorités en cours :*');
    openTasks.slice(0, 5).forEach((t) => {
      lines.push(`- ${t.assetName} : ${t.title} (échéance ${formatFrDate(t.dueDate)})`);
    });
  }
  return lines.join('\n');
}
