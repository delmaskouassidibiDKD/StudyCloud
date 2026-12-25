/**
 * Axio (StudyCloud Entreprise) — Générateur client-side d'exports PDF (pdf-lib) et Excel (.xlsx)
 * Déclenché en 1 clic par l'Assistant IA Axio (action GENERATE_EXPORT_FILE).
 */

import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import * as XLSX from 'xlsx';
import type { StudyHrWorkspacePayload } from './types';

export type AxioExportKind =
  | 'payroll_slip'
  | 'invoice_pdf'
  | 'company_report_pdf'
  | 'cashflow_excel'
  | 'employees_excel'
  | 'payroll_excel';

function normText(v: unknown): string {
  return String(v || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/**
 * Normalise une chaîne pour les polices StandardFonts (WinAnsi) de pdf-lib
 * afin d'éviter toute exception sur les espaces insécables, tirets longs, œ ou emojis.
 */
function toWinAnsiSafe(input: unknown): string {
  return String(input ?? '')
    .replace(/\u202F|\u00A0/g, ' ')
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/…/g, '...')
    .replace(/œ/g, 'oe')
    .replace(/Œ/g, 'OE')
    .replace(/€/g, 'EUR')
    .replace(/[^\x20-\x7E\xA1-\xFF]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function fmtMoney(amount: unknown, currency: string): string {
  const n = Math.round(Number(amount || 0));
  const formatted = n.toLocaleString('fr-FR').replace(/\u202F|\u00A0/g, ' ');
  return `${formatted} ${currency || 'XOF'}`;
}

function sanitizeFileSlug(raw: string): string {
  return (
    normText(raw)
      .replace(/[^a-z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 48) || 'axio'
  );
}

function triggerBlobDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    try {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {}
  }, 1500);
}

async function createBrandedPdfBase(orgName: string, docTitle: string, subtitle: string) {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([595.28, 841.89]); // A4
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const navy = rgb(0.086, 0.141, 0.18); // #16242E
  const gold = rgb(0.839, 0.655, 0.369); // #D6A75E
  const slate = rgb(0.38, 0.43, 0.49);
  const ink = rgb(0.1, 0.12, 0.16);
  const softBg = rgb(0.955, 0.96, 0.97);
  const lineCol = rgb(0.86, 0.88, 0.91);

  // Header banner
  page.drawRectangle({ x: 0, y: 748, width: 595.28, height: 94, color: navy });
  page.drawRectangle({ x: 0, y: 744, width: 595.28, height: 4, color: gold });

  page.drawText(toWinAnsiSafe(orgName || 'Axio Entreprise'), {
    x: 42,
    y: 804,
    size: 16,
    font: fontBold,
    color: rgb(1, 1, 1),
  });
  page.drawText(toWinAnsiSafe(docTitle), {
    x: 42,
    y: 780,
    size: 13,
    font: fontBold,
    color: gold,
  });
  page.drawText(toWinAnsiSafe(subtitle), {
    x: 42,
    y: 762,
    size: 9.5,
    font: fontRegular,
    color: rgb(0.82, 0.87, 0.92),
  });

  // Footer
  page.drawLine({ start: { x: 42, y: 44 }, end: { x: 553, y: 44 }, thickness: 0.7, color: lineCol });
  page.drawText(
    toWinAnsiSafe(`Document genere via Axio · ${orgName} · ${new Date().toLocaleDateString('fr-FR')}`),
    {
      x: 42,
      y: 28,
      size: 8.5,
      font: fontRegular,
      color: slate,
    }
  );

  return { pdfDoc, page, fontRegular, fontBold, colors: { navy, gold, slate, ink, softBg, lineCol } };
}

export async function generateAndDownloadAxioExport(params: {
  workspace: StudyHrWorkspacePayload;
  exportKind: AxioExportKind;
  employeeName?: string;
  periodMonth?: string;
  dealTitle?: string;
  dealReference?: string;
  monthFilter?: string;
  title?: string;
}): Promise<{ fileName: string; summary: string }> {
  const { workspace, exportKind } = params;
  const org = workspace.organization;
  const currency = org.currency || 'XOF';
  const todayIso = workspace.serverLocalDate || new Date().toISOString().slice(0, 10);
  const currentMonth = todayIso.slice(0, 7);
  const deptById = new Map((workspace.departments || []).map((d) => [d.id, d.name]));
  const empById = new Map((workspace.employees || []).map((e) => [e.id, e]));
  const contactById = new Map((workspace.businessContacts || []).map((c) => [c.id, c]));

  // -------------------------------------------------------------------------
  // 1. BULLETIN DE PAIE PDF
  // -------------------------------------------------------------------------
  if (exportKind === 'payroll_slip') {
    const q = normText(params.employeeName);
    const emp =
      (q
        ? workspace.employees.find(
            (e) =>
              normText(`${e.firstName} ${e.lastName}`) === q ||
              normText(`${e.lastName} ${e.firstName}`) === q ||
              normText(`${e.firstName} ${e.lastName} ${e.matricule}`).includes(q)
          )
        : workspace.employees[0]) || null;
    if (!emp) {
      throw new Error('Employé introuvable pour générer ce bulletin de paie.');
    }
    const period = params.periodMonth || currentMonth;
    const payRow =
      (workspace.payrollVariables || []).find((r) => r.employeeId === emp.id && r.periodMonth === period) ||
      (workspace.payrollVariables || []).find((r) => r.employeeId === emp.id) ||
      null;

    const baseSalary = payRow ? Number(payRow.baseSalary || 0) : Number(emp.baseSalary || 0);
    const bonus = payRow ? Number(payRow.bonusAmount || 0) : 0;
    const allowance = payRow ? Number(payRow.allowanceAmount || 0) : 0;
    const overtime = payRow ? Number(payRow.overtimeAmount || 0) : 0;
    const deduction = payRow ? Number(payRow.deductionAmount || 0) : 0;
    const net = Math.max(0, baseSalary + bonus + allowance + overtime - deduction);
    const statusLabel =
      payRow?.status === 'paid' ? 'Paye' : payRow?.status === 'validated' ? 'Valide' : 'Brouillon / Estimation';

    const { pdfDoc, page, fontRegular, fontBold, colors } = await createBrandedPdfBase(
      org.name,
      `BULLETIN DE PAIE - ${payRow?.periodMonth || period}`,
      `${org.country || ''} · Devise : ${currency}`
    );

    // Employee info box
    page.drawRectangle({ x: 42, y: 632, width: 511, height: 92, color: colors.softBg, borderColor: colors.lineCol, borderWidth: 1 });
    page.drawText(toWinAnsiSafe(`${emp.firstName} ${emp.lastName}`), {
      x: 56,
      y: 702,
      size: 13,
      font: fontBold,
      color: colors.navy,
    });
    page.drawText(toWinAnsiSafe(`Matricule : ${emp.matricule || '-'}   |   Poste : ${emp.jobTitle || '-'}`), {
      x: 56,
      y: 682,
      size: 10,
      font: fontRegular,
      color: colors.ink,
    });
    page.drawText(
      toWinAnsiSafe(`Service : ${(emp.departmentId && deptById.get(emp.departmentId)) || 'Non assigne'}   |   Statut paie : ${statusLabel}`),
      {
        x: 56,
        y: 664,
        size: 10,
        font: fontRegular,
        color: colors.slate,
      }
    );
    page.drawText(toWinAnsiSafe(`Periode : ${payRow?.periodMonth || period}   |   Date d'edition : ${todayIso}`), {
      x: 56,
      y: 646,
      size: 9.5,
      font: fontRegular,
      color: colors.slate,
    });

    // Earnings table
    const rows: Array<[string, string]> = [
      ['Salaire de base', fmtMoney(baseSalary, currency)],
      ['Primes', fmtMoney(bonus, currency)],
      ['Indemnites & avantages', fmtMoney(allowance, currency)],
      ['Heures supplementaires', fmtMoney(overtime, currency)],
      ['Retenues / avances', `- ${fmtMoney(deduction, currency)}`],
    ];

    let y = 598;
    page.drawRectangle({ x: 42, y: y - 6, width: 511, height: 26, color: colors.navy });
    page.drawText('Rubrique', { x: 56, y: y + 3, size: 10, font: fontBold, color: rgb(1, 1, 1) });
    page.drawText('Montant', { x: 430, y: y + 3, size: 10, font: fontBold, color: rgb(1, 1, 1) });
    y -= 30;

    for (const [label, val] of rows) {
      page.drawText(toWinAnsiSafe(label), { x: 56, y, size: 10.5, font: fontRegular, color: colors.ink });
      page.drawText(toWinAnsiSafe(val), { x: 410, y, size: 10.5, font: fontBold, color: colors.ink });
      page.drawLine({ start: { x: 42, y: y - 8 }, end: { x: 553, y: y - 8 }, thickness: 0.5, color: colors.lineCol });
      y -= 28;
    }

    // Net box
    y -= 10;
    page.drawRectangle({ x: 42, y: y - 10, width: 511, height: 38, color: colors.navy });
    page.drawText('NET A PAYER', { x: 56, y: y + 4, size: 12, font: fontBold, color: colors.gold });
    page.drawText(toWinAnsiSafe(fmtMoney(net, currency)), { x: 385, y: y + 4, size: 13, font: fontBold, color: rgb(1, 1, 1) });

    if (payRow?.notes) {
      page.drawText(toWinAnsiSafe(`Notes : ${payRow.notes}`), {
        x: 42,
        y: y - 34,
        size: 9.5,
        font: fontRegular,
        color: colors.slate,
      });
    }

    const bytes = await pdfDoc.save();
    const fileName = `bulletin_paie_${sanitizeFileSlug(`${emp.firstName}_${emp.lastName}`)}_${payRow?.periodMonth || period}.pdf`;
    triggerBlobDownload(new Blob([bytes], { type: 'application/pdf' }), fileName);
    return {
      fileName,
      summary: `Bulletin de paie PDF téléchargé (${fileName}) — Net : ${fmtMoney(net, currency)}.`,
    };
  }

  // -------------------------------------------------------------------------
  // 2. FACTURE / DEVIS / COMMANDE PDF
  // -------------------------------------------------------------------------
  if (exportKind === 'invoice_pdf') {
    const qRef = normText(params.dealReference);
    const qTitle = normText(params.dealTitle || params.title);
    const deal =
      (workspace.commercialDeals || []).find(
        (d) =>
          (qRef && normText(d.reference) === qRef) ||
          (qTitle && (normText(d.title) === qTitle || normText(`${d.reference} ${d.title}`).includes(qTitle)))
      ) ||
      (workspace.commercialDeals || [])[0] ||
      null;
    if (!deal) {
      throw new Error('Aucune facture, devis ou commande trouvé(e) à exporter en PDF.');
    }
    const contact = contactById.get(deal.contactId);
    const kindLbl = deal.kind === 'quote' ? 'DEVIS' : deal.kind === 'order' ? 'BON DE COMMANDE' : 'FACTURE';
    const balance = Math.max(0, Number(deal.totalAmount || 0) - Number(deal.paidAmount || 0));

    const { pdfDoc, page, fontRegular, fontBold, colors } = await createBrandedPdfBase(
      org.name,
      `${kindLbl}${deal.reference ? ` N° ${deal.reference}` : ''}`,
      `Emission : ${deal.issueDate || todayIso}${deal.dueDate ? `  |  Echeance : ${deal.dueDate}` : ''}`
    );

    page.drawRectangle({ x: 42, y: 634, width: 511, height: 88, color: colors.softBg, borderColor: colors.lineCol, borderWidth: 1 });
    page.drawText('Destinataire / Client', { x: 56, y: 702, size: 9, font: fontBold, color: colors.slate });
    page.drawText(toWinAnsiSafe(contact?.name || 'Client'), { x: 56, y: 684, size: 12.5, font: fontBold, color: colors.navy });
    page.drawText(
      toWinAnsiSafe([contact?.companyName, contact?.phone, contact?.email].filter(Boolean).join(' · ') || 'Coordonnees non renseignees'),
      { x: 56, y: 664, size: 9.5, font: fontRegular, color: colors.ink }
    );
    if (contact?.address) {
      page.drawText(toWinAnsiSafe(contact.address), { x: 56, y: 646, size: 9.5, font: fontRegular, color: colors.slate });
    }

    let y = 594;
    page.drawRectangle({ x: 42, y: y - 6, width: 511, height: 26, color: colors.navy });
    page.drawText('Designation', { x: 56, y: y + 3, size: 10, font: fontBold, color: rgb(1, 1, 1) });
    page.drawText('Montant', { x: 420, y: y + 3, size: 10, font: fontBold, color: rgb(1, 1, 1) });
    y -= 34;

    page.drawText(toWinAnsiSafe(deal.title).slice(0, 68), { x: 56, y, size: 11, font: fontBold, color: colors.ink });
    page.drawText(toWinAnsiSafe(fmtMoney(deal.totalAmount, deal.currency || currency)), {
      x: 405,
      y,
      size: 11,
      font: fontBold,
      color: colors.ink,
    });
    y -= 28;
    page.drawLine({ start: { x: 42, y }, end: { x: 553, y }, thickness: 0.6, color: colors.lineCol });
    y -= 28;

    page.drawText('Montant total', { x: 300, y, size: 10.5, font: fontRegular, color: colors.slate });
    page.drawText(toWinAnsiSafe(fmtMoney(deal.totalAmount, deal.currency || currency)), { x: 410, y, size: 10.5, font: fontBold, color: colors.ink });
    y -= 24;
    page.drawText('Deja encaisse / paye', { x: 300, y, size: 10.5, font: fontRegular, color: colors.slate });
    page.drawText(toWinAnsiSafe(fmtMoney(deal.paidAmount, deal.currency || currency)), { x: 410, y, size: 10.5, font: fontBold, color: colors.ink });
    y -= 34;

    page.drawRectangle({ x: 286, y: y - 8, width: 267, height: 34, color: colors.navy });
    page.drawText('RESTE A PAYER', { x: 300, y: y + 4, size: 11, font: fontBold, color: colors.gold });
    page.drawText(toWinAnsiSafe(fmtMoney(balance, deal.currency || currency)), {
      x: 410,
      y: y + 4,
      size: 11.5,
      font: fontBold,
      color: rgb(1, 1, 1),
    });

    if (deal.notes) {
      page.drawText(toWinAnsiSafe(`Notes : ${deal.notes}`).slice(0, 95), {
        x: 42,
        y: y - 36,
        size: 9.5,
        font: fontRegular,
        color: colors.slate,
      });
    }

    const bytes = await pdfDoc.save();
    const fileName = `${sanitizeFileSlug(kindLbl)}_${sanitizeFileSlug(deal.reference || deal.title)}.pdf`;
    triggerBlobDownload(new Blob([bytes], { type: 'application/pdf' }), fileName);
    return {
      fileName,
      summary: `${kindLbl} PDF téléchargé (${fileName}) — Total ${fmtMoney(deal.totalAmount, currency)}.`,
    };
  }

  // -------------------------------------------------------------------------
  // 3. BILAN COMPLET SOCIÉTÉ PDF
  // -------------------------------------------------------------------------
  if (exportKind === 'company_report_pdf') {
    const activeEmps = (workspace.employees || []).filter((e) => ['active', 'intern', 'probation', 'onboarding'].includes(e.status));
    const payrollMass = activeEmps.reduce((s, e) => s + Number(e.baseSalary || 0), 0);
    const finances = workspace.financeEntries || [];
    const totalIncome = finances.filter((f) => f.kind === 'income').reduce((s, f) => s + Number(f.amount || 0), 0);
    const totalExpense = finances.filter((f) => f.kind === 'expense').reduce((s, f) => s + Number(f.amount || 0), 0);
    const balance = totalIncome - totalExpense;
    const deals = workspace.commercialDeals || [];
    const unpaidDeals = deals.filter((d) => d.status !== 'paid');
    const unpaidTotal = unpaidDeals.reduce((s, d) => s + Math.max(0, Number(d.totalAmount || 0) - Number(d.paidAmount || 0)), 0);

    const { pdfDoc, page, fontRegular, fontBold, colors } = await createBrandedPdfBase(
      org.name,
      params.title || 'BILAN DE GESTION ENTREPRISE',
      `Edition du ${todayIso} · ${org.country || ''} · Devise : ${currency}`
    );

    const kpis: Array<[string, string]> = [
      ['Effectif actif', `${activeEmps.length} collaborateur(s) (${(workspace.departments || []).length} services)`],
      ['Masse salariale mensuelle (base)', fmtMoney(payrollMass, currency)],
      ['Total entrees en caisse', fmtMoney(totalIncome, currency)],
      ['Total depenses / sorties', fmtMoney(totalExpense, currency)],
      ['Solde net de caisse', fmtMoney(balance, currency)],
      ['Creances / factures impayees', `${fmtMoney(unpaidTotal, currency)} (${unpaidDeals.length} dossier(s))`],
      ['Clients & fournisseurs', `${(workspace.businessContacts || []).length} contact(s) enregistre(s)`],
      ['Documents & recus archives', `${(workspace.documents || []).length} fichier(s)`],
    ];

    let y = 708;
    page.drawText('1. Indicateurs cles de la societe', { x: 42, y, size: 12, font: fontBold, color: colors.navy });
    y -= 24;
    for (const [k, v] of kpis) {
      page.drawText(toWinAnsiSafe(k), { x: 50, y, size: 10, font: fontRegular, color: colors.slate });
      page.drawText(toWinAnsiSafe(v), { x: 270, y, size: 10.5, font: fontBold, color: colors.ink });
      page.drawLine({ start: { x: 42, y: y - 6 }, end: { x: 553, y: y - 6 }, thickness: 0.4, color: colors.lineCol });
      y -= 22;
    }

    y -= 16;
    page.drawText('2. Derniers mouvements de caisse', { x: 42, y, size: 12, font: fontBold, color: colors.navy });
    y -= 22;
    for (const f of finances.slice(0, 10)) {
      if (y < 80) break;
      const sign = f.kind === 'income' ? '+' : '-';
      page.drawText(toWinAnsiSafe(`${f.entryDate} · ${f.title}`).slice(0, 56), {
        x: 50,
        y,
        size: 9.5,
        font: fontRegular,
        color: colors.ink,
      });
      page.drawText(toWinAnsiSafe(`${sign} ${fmtMoney(f.amount, currency)}`), {
        x: 410,
        y,
        size: 9.5,
        font: fontBold,
        color: f.kind === 'income' ? rgb(0.05, 0.5, 0.3) : rgb(0.7, 0.15, 0.15),
      });
      y -= 18;
    }

    const bytes = await pdfDoc.save();
    const fileName = `bilan_${sanitizeFileSlug(org.name)}_${todayIso}.pdf`;
    triggerBlobDownload(new Blob([bytes], { type: 'application/pdf' }), fileName);
    return {
      fileName,
      summary: `Bilan complet PDF téléchargé (${fileName}).`,
    };
  }

  // -------------------------------------------------------------------------
  // 4. EXCEL CAISSE & DÉPENSES
  // -------------------------------------------------------------------------
  if (exportKind === 'cashflow_excel') {
    const all = workspace.financeEntries || [];
    const filtered =
      params.monthFilter && /^\d{4}-\d{2}$/.test(params.monthFilter)
        ? all.filter((f) => String(f.entryDate || '').startsWith(params.monthFilter!))
        : all;

    const rows = filtered.map((f) => ({
      Date: f.entryDate,
      Type: f.kind === 'income' ? 'Entrée' : 'Dépense',
      Catégorie: f.category,
      Libellé: f.title,
      Montant: Number(f.amount || 0),
      Devise: f.currency || currency,
      'Mode de paiement': f.paymentMethod || '',
      Notes: f.notes || '',
    }));

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows.length > 0 ? rows : [{ Information: 'Aucune écriture de caisse trouvée' }]);
    XLSX.utils.book_append_sheet(wb, ws, 'Caisse');
    const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    const fileName = `caisse_${sanitizeFileSlug(org.name)}_${params.monthFilter || todayIso}.xlsx`;
    triggerBlobDownload(
      new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
      fileName
    );
    return {
      fileName,
      summary: `Fichier Excel de caisse téléchargé (${fileName} — ${filtered.length} écriture(s)).`,
    };
  }

  // -------------------------------------------------------------------------
  // 5. EXCEL EMPLOYÉS & SALAIRES
  // -------------------------------------------------------------------------
  if (exportKind === 'employees_excel') {
    const rows = (workspace.employees || []).map((e) => ({
      Matricule: e.matricule,
      Prénom: e.firstName,
      Nom: e.lastName,
      Service: (e.departmentId && deptById.get(e.departmentId)) || '',
      Poste: e.jobTitle || '',
      Statut: e.status,
      Téléphone: e.phone || '',
      'E-mail': e.email || '',
      "Date d'embauche": e.hireDate || '',
      'Salaire de base': e.baseSalary ?? '',
      Devise: e.salaryCurrency || currency,
    }));

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows.length > 0 ? rows : [{ Information: 'Aucun employé enregistré' }]);
    XLSX.utils.book_append_sheet(wb, ws, 'Employés');
    const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    const fileName = `employes_${sanitizeFileSlug(org.name)}_${todayIso}.xlsx`;
    triggerBlobDownload(
      new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
      fileName
    );
    return {
      fileName,
      summary: `Fichier Excel des employés téléchargé (${fileName} — ${rows.length} collaborateur(s)).`,
    };
  }

  // -------------------------------------------------------------------------
  // 6. EXCEL ÉTAT DE PAIE MENSUEL
  // -------------------------------------------------------------------------
  const allPay = workspace.payrollVariables || [];
  const payFiltered =
    params.periodMonth && /^\d{4}-\d{2}$/.test(params.periodMonth)
      ? allPay.filter((r) => r.periodMonth === params.periodMonth)
      : allPay;

  const payRows = payFiltered.map((r) => {
    const emp = empById.get(r.employeeId);
    return {
      Période: r.periodMonth,
      Matricule: emp?.matricule || '',
      Employé: emp ? `${emp.firstName} ${emp.lastName}` : r.employeeId,
      'Salaire de base': Number(r.baseSalary || 0),
      Primes: Number(r.bonusAmount || 0),
      Indemnités: Number(r.allowanceAmount || 0),
      'Heures sup.': Number(r.overtimeAmount || 0),
      Retenues: Number(r.deductionAmount || 0),
      'Net estimé': Number(r.netEstimate || 0),
      Statut: r.status,
      Notes: r.notes || '',
    };
  });

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(payRows.length > 0 ? payRows : [{ Information: 'Aucune fiche de paie enregistrée' }]);
  XLSX.utils.book_append_sheet(wb, ws, 'Paie');
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const fileName = `paie_${sanitizeFileSlug(org.name)}_${params.periodMonth || todayIso}.xlsx`;
  triggerBlobDownload(
    new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    fileName
  );
  return {
    fileName,
    summary: `État de paie Excel téléchargé (${fileName} — ${payRows.length} ligne(s)).`,
  };
}
