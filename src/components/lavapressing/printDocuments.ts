/**
 * ============================================================================
 * LAVA PRESSING — IMPRESSION & EXPORTATION DOCUMENTS (A4, TICKETS 80/58MM,
 * ÉTIQUETTES VÊTEMENTS QR, PREUVE DE RETRAIT, CSV & EXCEL XLSX)
 * ============================================================================
 */
import QRCode from 'qrcode';
import * as XLSX from 'xlsx';
import { formatDateFr, formatFCFA, LP_ASSETS, PAYMENT_METHOD_LABELS } from './assets';
import { LpOrder, LpOrderItem, LpTenant } from './types';

function escapeHtml(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safePrintImageUrl(raw: unknown, fallback: string): string {
  const s = String(raw ?? '').trim();
  if (!s || /[\u0000-\u001f\u007f\s<>"'`]/.test(s)) return fallback;
  if (s.startsWith('/assets/') || s.startsWith('/api/pressing/media/')) {
    return s.includes('..') || s.includes('\\') ? fallback : s;
  }
  try {
    const u = new URL(s);
    if (u.protocol === 'https:') return u.toString();
  } catch {}
  return fallback;
}

function safeHexColor(raw: unknown, fallback: string): string {
  const s = String(raw ?? '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(s) ? s.toUpperCase() : fallback;
}

function sanitizeSpreadsheetCell(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const trimmedStart = value.replace(/^[\u0000-\u001f]+/, '');
  if (/^[=+\-@\t\r]/.test(trimmedStart)) {
    return `'${value}`;
  }
  return value;
}

function maskPhone(phone?: string): string {
  const clean = String(phone || '').replace(/\s+/g, '');
  if (clean.length <= 4) return '****';
  return clean.slice(0, Math.min(4, clean.length - 4)) + '••••' + clean.slice(-2);
}

function openPrintWindow(title: string, htmlBody: string, extraCss = '') {
  const w = window.open('', '_blank', 'width=860,height=780');
  if (!w) {
    alert('Veuillez autoriser les fenêtres contextuelles pour imprimer ce document.');
    return;
  }
  w.document.write(`<!doctype html><html lang="fr"><head><meta charset="utf-8" /><title>${escapeHtml(title)}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif; color: #172033; margin: 0; padding: 20px; background: #fff; }
    .muted { color: #64748B; }
    .right { text-align: right; }
    .center { text-align: center; }
    table { width: 100%; border-collapse: collapse; }
    th, td { padding: 8px 6px; border-bottom: 1px solid #E5E7EB; font-size: 13px; text-align: left; }
    th { background: #F8FAFC; font-weight: 600; color: #334155; }
    .no-print { margin-bottom: 16px; display: flex; gap: 8px; justify-content: flex-end; }
    .btn { background: #F97316; color: #fff; border: none; border-radius: 8px; padding: 9px 16px; font-weight: 600; cursor: pointer; font-size: 13px; }
    .btn-sec { background: #F1F5F9; color: #111827; }
    @media print { .no-print { display: none !important; } body { padding: 0; } }
    ${extraCss}
  </style></head><body>
  <div class="no-print">
    <button class="btn" onclick="window.print()">Imprimer / Enregistrer en PDF</button>
    <button class="btn btn-sec" onclick="window.close()">Fermer</button>
  </div>
  ${htmlBody}
  </body></html>`);
  w.document.close();
}

/**
 * Facture A4 officielle ou Ticket thermique 80mm / 58mm
 */
export async function printOrderDocument(params: {
  tenant: LpTenant;
  order: LpOrder;
  items: LpOrderItem[];
  invoiceNumber?: string;
  format: 'a4' | 'thermal80' | 'thermal58';
}) {
  const { tenant, order, items, invoiceNumber, format } = params;
  const qrDataUrl = await QRCode.toDataURL(order.order_ref, { width: 160, margin: 1 }).catch(() => '');
  const logoSrc = safePrintImageUrl(tenant.logo_url, LP_ASSETS.logoMono);
  const custName = `${order.customer_first_name || ''} ${order.customer_last_name || ''}`.trim() || 'Client';

  if (format === 'thermal80' || format === 'thermal58') {
    const widthMm = format === 'thermal58' ? '58mm' : '80mm';
    const html = `
      <div class="ticket">
        <div class="center">
          <img src="${escapeHtml(logoSrc)}" alt="${escapeHtml(tenant.name)}" style="height:28px;object-fit:contain;margin-bottom:4px;" />
          <div style="font-weight:800;font-size:15px;">${escapeHtml(tenant.name)}</div>
          ${tenant.phone ? `<div style="font-size:11px;">Tél : ${escapeHtml(tenant.phone)}</div>` : ''}
          ${tenant.address ? `<div style="font-size:10px;" class="muted">${escapeHtml(tenant.address)}</div>` : ''}
        </div>
        <hr/>
        <div style="font-size:11px;line-height:1.5;">
          <div><strong>Ticket :</strong> ${escapeHtml(order.order_ref)}</div>
          ${invoiceNumber ? `<div><strong>Facture :</strong> ${escapeHtml(invoiceNumber)}</div>` : ''}
          <div><strong>Date :</strong> ${escapeHtml(formatDateFr(order.deposited_at, true))}</div>
          <div><strong>Retrait prévu :</strong> ${escapeHtml(formatDateFr(order.expected_ready_at))}</div>
          <div><strong>Client :</strong> ${escapeHtml(custName)}</div>
          ${order.customer_phone ? `<div><strong>Tél :</strong> ${escapeHtml(order.customer_phone)}</div>` : ''}
        </div>
        <hr/>
        <table class="t-table">
          <thead><tr><th>Article</th><th class="center">Qté</th><th class="right">Total</th></tr></thead>
          <tbody>
            ${items
              .map(
                (it) =>
                  `<tr><td>${escapeHtml(it.garment_name)}<br/><span style="font-size:10px;color:#64748B;">${escapeHtml(it.service_name)}</span></td><td class="center">${it.quantity}</td><td class="right">${it.line_total_xof.toLocaleString('fr-FR')}</td></tr>`
              )
              .join('')}
          </tbody>
        </table>
        <hr/>
        <div style="font-size:12px;line-height:1.6;">
          <div class="row"><span>Sous-total</span><span>${escapeHtml(formatFCFA(order.subtotal_xof, tenant.currency))}</span></div>
          ${order.extra_fees_xof > 0 ? `<div class="row"><span>Frais suppl.</span><span>${escapeHtml(formatFCFA(order.extra_fees_xof, tenant.currency))}</span></div>` : ''}
          ${order.discount_xof > 0 ? `<div class="row"><span>Remise</span><span>-${escapeHtml(formatFCFA(order.discount_xof, tenant.currency))}</span></div>` : ''}
          <div class="row" style="font-weight:800;font-size:14px;border-top:1px dashed #94A3B8;padding-top:4px;margin-top:4px;"><span>TOTAL</span><span>${escapeHtml(formatFCFA(order.total_xof, tenant.currency))}</span></div>
          <div class="row"><span>Payé</span><span>${escapeHtml(formatFCFA(order.paid_xof, tenant.currency))}</span></div>
          <div class="row" style="font-weight:700;"><span>RESTE À PAYER</span><span>${escapeHtml(formatFCFA(order.balance_xof, tenant.currency))}</span></div>
        </div>
        ${qrDataUrl ? `<div class="center" style="margin-top:10px;"><img src="${qrDataUrl}" style="width:96px;height:96px;" /><div style="font-size:10px;">${escapeHtml(order.order_ref)}</div></div>` : ''}
        ${tenant.receipt_footer ? `<p class="center" style="font-size:10px;color:#475569;margin-top:8px;">${escapeHtml(tenant.receipt_footer)}</p>` : ''}
      </div>
    `;
    openPrintWindow(
      `Ticket ${order.order_ref}`,
      html,
      `.ticket { width: ${widthMm}; margin: 0 auto; border: 1px solid #E5E7EB; padding: 10px; }
       hr { border: none; border-top: 1px dashed #94A3B8; margin: 8px 0; }
       .t-table th, .t-table td { font-size: 11px; padding: 4px 2px; border-bottom: 1px dotted #E5E7EB; }
       .row { display: flex; justify-content: space-between; }
       @media print { @page { size: ${widthMm} auto; margin: 2mm; } .ticket { border: none; width: 100%; padding: 0; } }`
    );
    return;
  }

  // Format A4 Professionnel
  const html = `
    <div style="max-width:760px;margin:0 auto;border:1px solid #E2E8F0;border-radius:14px;overflow:hidden;">
      <div style="background:${safeHexColor(tenant.secondary_color, '#111827')};color:#fff;padding:24px 28px;display:flex;justify-content:space-between;align-items:center;">
        <div>
          <div style="font-size:22px;font-weight:800;letter-spacing:-0.3px;">${escapeHtml(tenant.name)}</div>
          <div style="font-size:12px;color:#FB923C;margin-top:2px;">${escapeHtml(tenant.tagline)}</div>
          <div style="font-size:12px;color:#CBD5E1;margin-top:8px;">
            ${escapeHtml(tenant.address || '')} ${tenant.phone ? ' • Tél : ' + escapeHtml(tenant.phone) : ''}
          </div>
        </div>
        <div style="text-align:right;">
          <div style="font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#94A3B8;">Facture / Reçu</div>
          <div style="font-size:18px;font-weight:700;margin-top:2px;">${escapeHtml(invoiceNumber || order.order_ref)}</div>
          <div style="font-size:12px;color:#CBD5E1;">Réf. commande : ${escapeHtml(order.order_ref)}</div>
        </div>
      </div>

      <div style="padding:24px 28px;">
        <div style="display:flex;justify-content:space-between;gap:16px;margin-bottom:22px;padding:14px 16px;background:#F8FAFC;border-radius:10px;border:1px solid #E2E8F0;">
          <div>
            <div style="font-size:11px;text-transform:uppercase;color:#64748B;font-weight:600;">Client</div>
            <div style="font-size:15px;font-weight:700;margin-top:3px;">${escapeHtml(custName)}</div>
            ${order.customer_code ? `<div style="font-size:12px;color:#64748B;">Code : ${escapeHtml(order.customer_code)}</div>` : ''}
            ${order.customer_phone ? `<div style="font-size:12px;color:#475569;">Tél : ${escapeHtml(order.customer_phone)}</div>` : ''}
          </div>
          <div style="text-align:right;font-size:12px;line-height:1.7;">
            <div><strong>Date de dépôt :</strong> ${escapeHtml(formatDateFr(order.deposited_at, true))}</div>
            <div><strong>Retrait prévu :</strong> ${escapeHtml(formatDateFr(order.expected_ready_at))}</div>
            <div><strong>Articles :</strong> ${order.items_count} pièce(s)</div>
          </div>
        </div>

        <table>
          <thead>
            <tr>
              <th>Étiquette</th>
              <th>Vêtement</th>
              <th>Service</th>
              <th class="center">Qté</th>
              <th class="right">Prix unitaire</th>
              <th class="right">Total</th>
            </tr>
          </thead>
          <tbody>
            ${items
              .map(
                (it) => `
              <tr>
                <td style="font-family:monospace;font-size:11px;">${escapeHtml(it.item_tag_code)}</td>
                <td><strong>${escapeHtml(it.garment_name)}</strong>${it.color ? ` <span class="muted">(${escapeHtml(it.color)})</span>` : ''}${it.stains || it.defects ? `<div style="font-size:11px;color:#B45309;">${escapeHtml([it.stains, it.defects].filter(Boolean).join(' • '))}</div>` : ''}</td>
                <td>${escapeHtml(it.service_name)}</td>
                <td class="center">${it.quantity}</td>
                <td class="right">${escapeHtml(formatFCFA(it.unit_price_xof, tenant.currency))}</td>
                <td class="right"><strong>${escapeHtml(formatFCFA(it.line_total_xof, tenant.currency))}</strong></td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>

        <div style="display:flex;justify-content:space-between;align-items:flex-end;margin-top:24px;gap:20px;">
          <div style="display:flex;align-items:center;gap:12px;">
            ${qrDataUrl ? `<img src="${qrDataUrl}" style="width:90px;height:90px;border:1px solid #E2E8F0;border-radius:8px;padding:4px;" />` : ''}
            <div style="font-size:11px;color:#64748B;max-width:260px;">
              Présentez ce reçu ou votre QR Code personnel lors du retrait de vos vêtements.<br/>
              ${escapeHtml(tenant.opening_hours || '')}
            </div>
          </div>

          <div style="min-width:260px;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:10px;padding:14px 16px;font-size:13px;line-height:1.8;">
            <div style="display:flex;justify-content:space-between;"><span class="muted">Sous-total</span><span>${escapeHtml(formatFCFA(order.subtotal_xof, tenant.currency))}</span></div>
            ${order.extra_fees_xof > 0 ? `<div style="display:flex;justify-content:space-between;"><span class="muted">Frais supplémentaires</span><span>${escapeHtml(formatFCFA(order.extra_fees_xof, tenant.currency))}</span></div>` : ''}
            ${order.discount_xof > 0 ? `<div style="display:flex;justify-content:space-between;"><span class="muted">Remise</span><span>-${escapeHtml(formatFCFA(order.discount_xof, tenant.currency))}</span></div>` : ''}
            <div style="display:flex;justify-content:space-between;font-weight:800;font-size:16px;border-top:1px solid #CBD5E1;padding-top:6px;margin-top:6px;">
              <span>Total</span><span>${escapeHtml(formatFCFA(order.total_xof, tenant.currency))}</span>
            </div>
            <div style="display:flex;justify-content:space-between;color:#15803D;"><span>Montant payé</span><strong>${escapeHtml(formatFCFA(order.paid_xof, tenant.currency))}</strong></div>
            <div style="display:flex;justify-content:space-between;color:${order.balance_xof > 0 ? '#DC2626' : '#15803D'};font-weight:700;">
              <span>Solde restant</span><span>${escapeHtml(formatFCFA(order.balance_xof, tenant.currency))}</span>
            </div>
          </div>
        </div>

        ${tenant.receipt_footer ? `<div style="margin-top:22px;padding-top:12px;border-top:1px solid #E2E8F0;font-size:11px;color:#64748B;text-align:center;">${escapeHtml(tenant.receipt_footer)}</div>` : ''}
      </div>
    </div>
  `;
  openPrintWindow(`Facture ${invoiceNumber || order.order_ref}`, html);
}

/**
 * Planche d'étiquettes vêtements imprimables avec QR Code individuel (Section 8.3)
 */
export async function printGarmentTags(tenant: LpTenant, order: LpOrder, items: LpOrderItem[]) {
  const custShort = `${order.customer_first_name || ''} ${(order.customer_last_name || '').slice(0, 1)}.`.trim();
  const masked = maskPhone(order.customer_phone);

  const cards = await Promise.all(
    items.map(async (it) => {
      const qr = await QRCode.toDataURL(it.item_tag_code, { width: 110, margin: 1 }).catch(() => '');
      return `
        <div class="tag">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
            <div>
              <div style="font-size:10px;font-weight:700;color:#F97316;text-transform:uppercase;">${escapeHtml(tenant.name)}</div>
              <div style="font-size:13px;font-weight:800;font-family:monospace;">${escapeHtml(it.item_tag_code)}</div>
              <div style="font-size:12px;font-weight:700;margin-top:3px;">${escapeHtml(it.garment_name)} ×${it.quantity}</div>
              <div style="font-size:11px;color:#475569;">${escapeHtml(it.service_name)}</div>
              <div style="font-size:11px;margin-top:4px;"><strong>${escapeHtml(custShort)}</strong> • ${escapeHtml(masked)}</div>
              <div style="font-size:10px;color:#64748B;">Cmd: ${escapeHtml(order.order_ref)}</div>
            </div>
            ${qr ? `<img src="${qr}" style="width:70px;height:70px;" />` : ''}
          </div>
        </div>
      `;
    })
  );

  openPrintWindow(
    `Étiquettes ${order.order_ref}`,
    `<h2 style="font-size:16px;margin-bottom:12px;">Étiquettes vêtements — ${escapeHtml(order.order_ref)}</h2>
     <div class="grid">${cards.join('')}</div>`,
    `.grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; }
     .tag { border: 1.5px dashed #334155; border-radius: 8px; padding: 10px 12px; page-break-inside: avoid; }`
  );
}

/**
 * Reçu de vente boutique (Section 13.3)
 */
export function printBoutiqueReceipt(tenant: LpTenant, sale: any, items: any[], receiptNumber: string) {
  const html = `
    <div style="width:80mm;margin:0 auto;border:1px solid #E5E7EB;padding:12px;">
      <div class="center">
        <div style="font-weight:800;font-size:15px;">${escapeHtml(tenant.name)}</div>
        <div style="font-size:11px;color:#64748B;">Reçu Boutique • ${escapeHtml(receiptNumber)}</div>
        <div style="font-size:11px;">${escapeHtml(formatDateFr(sale.created_at, true))}</div>
      </div>
      <hr style="border:none;border-top:1px dashed #94A3B8;margin:8px 0;"/>
      <table>
        <thead><tr><th>Produit</th><th class="center">Qté</th><th class="right">Total</th></tr></thead>
        <tbody>
          ${items
            .map(
              (it) =>
                `<tr><td>${escapeHtml(it.name || it.product_name)}</td><td class="center">${it.qty || it.quantity}</td><td class="right">${Number(it.line_total_xof || 0).toLocaleString('fr-FR')}</td></tr>`
            )
            .join('')}
        </tbody>
      </table>
      <div style="margin-top:10px;font-size:13px;font-weight:800;display:flex;justify-content:space-between;">
        <span>TOTAL PAYÉ</span><span>${escapeHtml(formatFCFA(sale.total_xof, tenant.currency))}</span>
      </div>
      <div style="font-size:11px;color:#475569;margin-top:4px;">Mode : ${escapeHtml(PAYMENT_METHOD_LABELS[sale.payment_method] || sale.payment_method)}</div>
      ${tenant.receipt_footer ? `<p class="center" style="font-size:10px;color:#64748B;margin-top:10px;">${escapeHtml(tenant.receipt_footer)}</p>` : ''}
    </div>
  `;
  openPrintWindow(`Reçu ${receiptNumber}`, html);
}

/**
 * Export réel CSV ou Excel (.xlsx) avec la bibliothèque `xlsx`
 */
export function exportRowsToSpreadsheet(rows: Record<string, any>[], fileBaseName: string, format: 'csv' | 'xlsx') {
  const baseRows = rows.length > 0 ? rows : [{ Information: 'Aucune donnée sur la période sélectionnée' }];
  const safeRows = baseRows.map((row) => {
    const cleanRow: Record<string, any> = {};
    for (const [k, v] of Object.entries(row)) {
      cleanRow[k] = sanitizeSpreadsheetCell(v);
    }
    return cleanRow;
  });
  const ws = XLSX.utils.json_to_sheet(safeRows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'LavaPressing');

  if (format === 'csv') {
    const csv = XLSX.utils.sheet_to_csv(ws, { FS: ';' });
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${fileBaseName}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    return;
  }

  XLSX.writeFile(wb, `${fileBaseName}.xlsx`);
}
