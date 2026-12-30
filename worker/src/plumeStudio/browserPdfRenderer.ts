/**
 * ============================================================================
 * PLUME STUDIO — MOTEUR PDF CHROMIUM HEADLESS (CLOUDFLARE BROWSER RENDERING)
 * ============================================================================
 * Client CDP pur Edge (ZÉRO dépendance npm) pilotant `env.BROWSER` sur Cloudflare
 * Workers pour compiler du HTML5 + CSS `@page` en véritable PDF vectoriel haute
 * fidélité (`Page.printToPDF`) ET générer des captures PNG (`Page.captureScreenshot`)
 * destinées à la boucle de contrôle qualité visuel (Secret n°5).
 * Inclut un fallback autonome `pdf-lib` si `env.BROWSER` n'est pas configuré.
 */
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { CompilerCreativeDocument } from './ooxmlCompiler';

export interface BrowserPdfRenderResult {
  pdfBytes: Uint8Array;
  pagePreviewsPngBase64: string[];
  engine: 'cloudflare-chromium' | 'edge-pdflib-fallback';
  warning?: string;
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function sanitizeWinAnsi(text: string): string {
  return String(text || '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2013|\u2014/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u2022/g, '-')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, ' ');
}

function hexToRgbTuple(hex: string | undefined): [number, number, number] {
  const s = String(hex || '#1E3A8A').replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(s)) return [30 / 255, 58 / 255, 138 / 255];
  return [
    parseInt(s.slice(0, 2), 16) / 255,
    parseInt(s.slice(2, 4), 16) / 255,
    parseInt(s.slice(4, 6), 16) / 255,
  ];
}

/**
 * Fallback Edge autonome `pdf-lib` garanti sans crash si `env.BROWSER` est absent
 * (ex: tests unitaires locaux ou quota Browser Rendering saturé).
 */
export async function compileCreativeDocFallbackPdf(doc: CompilerCreativeDocument): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const isLandscape = doc.orientation === 'landscape';
  const pageW = isLandscape ? 842 : 595;
  const pageH = isLandscape ? 595 : 842;
  const margin = 52;
  const usableW = pageW - margin * 2;
  const [ar, ag, ab] = hexToRgbTuple(doc.accentColor);
  const accentCol = rgb(ar, ag, ab);
  const inkCol = rgb(0.08, 0.1, 0.15);
  const mutedCol = rgb(0.38, 0.44, 0.52);

  let page = pdfDoc.addPage([pageW, pageH]);
  let y = pageH - margin;

  const drawBorderIfNeeded = (p: any) => {
    if (!doc.showBorder && doc.borderStyle !== 'double' && doc.borderStyle !== 'single') return;
    p.drawRectangle({
      x: 24,
      y: 24,
      width: pageW - 48,
      height: pageH - 48,
      borderColor: accentCol,
      borderWidth: 1.5,
    });
    if (doc.borderStyle !== 'single') {
      p.drawRectangle({
        x: 28,
        y: 28,
        width: pageW - 56,
        height: pageH - 56,
        borderColor: mutedCol,
        borderWidth: 0.7,
      });
    }
  };
  drawBorderIfNeeded(page);

  const ensureSpace = (needed: number) => {
    if (y - needed < margin) {
      page = pdfDoc.addPage([pageW, pageH]);
      drawBorderIfNeeded(page);
      y = pageH - margin;
    }
  };

  const drawWrapped = (text: string, size: number, bold = false, color = inkCol, lineGap = 4) => {
    const font = bold ? fontBold : fontRegular;
    const paragraphs = sanitizeWinAnsi(text).split('\n');
    for (const para of paragraphs) {
      const words = para.split(/\s+/).filter(Boolean);
      if (words.length === 0) {
        y -= size * 0.6;
        continue;
      }
      let line = '';
      for (const word of words) {
        const test = line ? `${line} ${word}` : word;
        const w = font.widthOfTextAtSize(test, size);
        if (w > usableW && line) {
          ensureSpace(size + lineGap);
          page.drawText(line, { x: margin, y: y - size, size, font, color });
          y -= size + lineGap;
          line = word;
        } else {
          line = test;
        }
      }
      if (line) {
        ensureSpace(size + lineGap);
        page.drawText(line, { x: margin, y: y - size, size, font, color });
        y -= size + lineGap;
      }
    }
  };

  if (doc.organization) drawWrapped(doc.organization.toUpperCase(), 9.5, true, mutedCol, 4);
  drawWrapped(doc.title || 'Document Plume Studio', 20, true, accentCol, 6);
  if (doc.subtitle) drawWrapped(doc.subtitle, 12, false, mutedCol, 6);
  const meta = [doc.author, doc.dateLabel].filter(Boolean).join(' - ');
  if (meta) drawWrapped(meta, 10, false, mutedCol, 8);
  y -= 10;

  for (const sec of doc.sections || []) {
    ensureSpace(48);
    drawWrapped(sec.title || 'Section', 14, true, accentCol, 6);
    if (sec.subtitle) drawWrapped(sec.subtitle, 10.5, false, mutedCol, 4);
    y -= 4;
    for (const blk of sec.blocks || []) {
      if (blk.type === 'heading' && blk.text) {
        ensureSpace(34);
        drawWrapped(blk.text, 12, true, inkCol, 5);
      } else if ((blk.type === 'paragraph' || blk.type === 'quote' || blk.type === 'dialogue') && blk.text) {
        drawWrapped(blk.text, 10.5, false, inkCol, 4.5);
        y -= 4;
      } else if (blk.type === 'bullets' && blk.items?.length) {
        for (const it of blk.items) {
          drawWrapped(`- ${it}`, 10.5, false, inkCol, 4);
        }
        y -= 4;
      } else if (blk.type === 'table' && blk.table?.headers?.length) {
        const hdr = blk.table.headers.join(' | ');
        ensureSpace(32);
        drawWrapped(hdr, 9.5, true, accentCol, 4);
        for (const r of blk.table.rows || []) {
          drawWrapped((Array.isArray(r) ? r : []).join(' | '), 9.5, false, inkCol, 3.5);
        }
        y -= 6;
      } else if (blk.type === 'image' && blk.caption) {
        drawWrapped(`[Figure : ${blk.caption}]`, 9.5, false, mutedCol, 5);
      }
    }
    y -= 8;
  }

  return new Uint8Array(await pdfDoc.save());
}

/**
 * Exécute Chromium Headless via Cloudflare Browser Rendering (`env.BROWSER`)
 * pour convertir du HTML5 + CSS `@page` en PDF vectoriel pro + captures PNG.
 */
export async function renderHtmlToPdfViaCloudflareBrowser(params: {
  browserBinding: any;
  html: string;
  landscape?: boolean;
  captureScreenshots?: boolean;
  timeoutMs?: number;
}): Promise<BrowserPdfRenderResult> {
  const { browserBinding, html, landscape = false, captureScreenshots = true, timeoutMs = 20_000 } = params;
  if (!browserBinding || typeof browserBinding.fetch !== 'function') {
    throw new Error('CLOUDFLARE_BROWSER_BINDING_UNAVAILABLE');
  }

  // 1. Acquérir une session DevTools Cloudflare Browser Rendering
  const acquireRes = await browserBinding.fetch('https://fake.host/v1/devtools/browser', {
    method: 'POST',
  });
  if (!acquireRes.ok) {
    throw new Error(`BROWSER_ACQUIRE_FAILED_${acquireRes.status}`);
  }
  const { sessionId: browserSessionId } = (await acquireRes.json()) as { sessionId?: string };
  if (!browserSessionId) {
    throw new Error('BROWSER_MISSING_SESSION_ID');
  }

  // 2. Ouvrir le tunnel WebSocket CDP natif Workers
  const wsRes = await browserBinding.fetch(`https://fake.host/v1/devtools/browser/${browserSessionId}`, {
    headers: { Upgrade: 'websocket' },
  });
  const ws: WebSocket | undefined = (wsRes as any)?.webSocket;
  if (!ws || typeof (ws as any).accept !== 'function') {
    throw new Error('BROWSER_WS_UPGRADE_FAILED');
  }
  (ws as any).accept();

  let nextId = 1;
  const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void; timer: any }>();

  ws.addEventListener('message', (event: MessageEvent) => {
    try {
      const msg = JSON.parse(typeof event.data === 'string' ? event.data : '');
      if (typeof msg?.id === 'number' && pending.has(msg.id)) {
        const entry = pending.get(msg.id)!;
        pending.delete(msg.id);
        clearTimeout(entry.timer);
        if (msg.error) {
          entry.reject(new Error(msg.error.message || 'CDP_ERROR'));
        } else {
          entry.resolve(msg.result);
        }
      }
    } catch {}
  });

  ws.addEventListener('close', () => {
    for (const [id, entry] of pending.entries()) {
      clearTimeout(entry.timer);
      entry.reject(new Error('CDP_WS_CLOSED'));
      pending.delete(id);
    }
  });

  const cdpSend = (method: string, cmdParams: Record<string, any> = {}, sessionId?: string) =>
    new Promise<any>((resolve, reject) => {
      const id = nextId++;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`CDP_TIMEOUT_${method}`));
      }, timeoutMs);
      pending.set(id, { resolve, reject, timer });
      const payload: Record<string, any> = { id, method, params: cmdParams };
      if (sessionId) payload.sessionId = sessionId;
      ws.send(JSON.stringify(payload));
    });

  try {
    const { targetId } = await cdpSend('Target.createTarget', { url: 'about:blank' });
    const { sessionId: pageSessionId } = await cdpSend('Target.attachToTarget', {
      targetId,
      flatten: true,
    });

    await cdpSend('Page.enable', {}, pageSessionId);
    await cdpSend(
      'Emulation.setDeviceMetricsOverride',
      {
        width: landscape ? 1123 : 794,
        height: landscape ? 794 : 1123,
        deviceScaleFactor: 1.5,
        mobile: false,
      },
      pageSessionId
    );

    const frameTree = await cdpSend('Page.getFrameTree', {}, pageSessionId);
    const frameId = frameTree?.frameTree?.frame?.id;
    if (!frameId) throw new Error('CDP_NO_ROOT_FRAME');

    await cdpSend('Page.setDocumentContent', { frameId, html }, pageSessionId);

    // Attendre la fin du chargement des images inline + polices
    await cdpSend(
      'Runtime.evaluate',
      {
        expression:
          'Promise.all([document.fonts ? document.fonts.ready : Promise.resolve(), ...Array.from(document.images).map(i => i.complete ? Promise.resolve() : new Promise(r => { i.onload = r; i.onerror = r; setTimeout(r, 1500); }))]).then(() => true)',
        awaitPromise: true,
        returnByValue: true,
      },
      pageSessionId
    ).catch(() => {});

    // Impression PDF A4 haute fidélité
    const pdfRes = await cdpSend(
      'Page.printToPDF',
      {
        landscape,
        displayHeaderFooter: false,
        printBackground: true,
        preferCSSPageSize: true,
        paperWidth: landscape ? 11.69 : 8.27,
        paperHeight: landscape ? 8.27 : 11.69,
        marginTop: 0,
        marginBottom: 0,
        marginLeft: 0,
        marginRight: 0,
      },
      pageSessionId
    );

    if (!pdfRes?.data) throw new Error('CDP_EMPTY_PDF');
    const pdfBytes = base64ToBytes(String(pdfRes.data));

    const previews: string[] = [];
    if (captureScreenshots) {
      try {
        const shot = await cdpSend(
          'Page.captureScreenshot',
          { format: 'png', fromSurface: true },
          pageSessionId
        );
        if (shot?.data) previews.push(String(shot.data));
      } catch {}
    }

    return {
      pdfBytes,
      pagePreviewsPngBase64: previews,
      engine: 'cloudflare-chromium',
    };
  } finally {
    try {
      await cdpSend('Browser.close', {}).catch(() => {});
    } catch {}
    try {
      ws.close();
    } catch {}
  }
}
