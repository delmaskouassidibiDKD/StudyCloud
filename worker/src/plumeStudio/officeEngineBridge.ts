/**
 * ============================================================================
 * PLUME STUDIO — PASSERELLE LOT 2 (MICROSERVICE LINUX LIBREOFFICE + PYMUPDF)
 * ============================================================================
 * Si les secrets `PLUME_OFFICE_ENGINE_URL` et `PLUME_OFFICE_ENGINE_SECRET`
 * sont configurés sur Cloudflare Worker, Plume Studio délègue automatiquement :
 *  - la conversion exacte Word -> PDF (`soffice --headless --convert-to pdf`)
 *    avec les vraies polices Linux (Carlito, Caladea, Liberation, DejaVu)
 *  - la génération de captures PNG de contrôle (`pdftoppm -png -r 150`)
 *  - l'extraction avancée PDF/Word (`PyMuPDF` / `pdfplumber` / `python-docx`)
 * Sinon, bascule de façon 100 % transparente sur le moteur LOT 1 Cloudflare
 * (Chromium Headless Browser Rendering + Compilateur OOXML Edge).
 */

export interface OfficeEnginePdfResponse {
  pdfBytes: Uint8Array;
  pagePreviewsPngBase64: string[];
  pageCount: number;
  blankPagesRemoved: number;
  engine: 'libreoffice-linux' | 'weasyprint-linux';
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, Math.min(bytes.length, i + chunk)));
  }
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export function isOfficeEngineConfigured(rawEnv: any): boolean {
  const url = String(rawEnv?.PLUME_OFFICE_ENGINE_URL || '').trim();
  return /^https?:\/\/.+/.test(url);
}

export async function convertDocxToPdfViaOfficeEngine(
  rawEnv: any,
  docxBytes: Uint8Array,
  opts: { renderPngPreviews?: boolean; maxPreviewPages?: number } = {}
): Promise<OfficeEnginePdfResponse | null> {
  if (!isOfficeEngineConfigured(rawEnv)) return null;
  const baseUrl = String(rawEnv.PLUME_OFFICE_ENGINE_URL).trim().replace(/\/+$/, '');
  const secret = String(rawEnv.PLUME_OFFICE_ENGINE_SECRET || '').trim();

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (secret) headers['Authorization'] = `Bearer ${secret}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 35_000);
  try {
    const res = await fetch(`${baseUrl}/convert-docx-to-pdf`, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        docxBase64: bytesToBase64(docxBytes),
        renderPngPreviews: opts.renderPngPreviews !== false,
        maxPreviewPages: opts.maxPreviewPages ?? 3,
      }),
    });
    if (!res.ok) return null;
    const data: any = await res.json().catch(() => null);
    if (!data?.pdfBase64) return null;
    return {
      pdfBytes: base64ToBytes(String(data.pdfBase64)),
      pagePreviewsPngBase64: Array.isArray(data.pagePreviewsPngBase64)
        ? data.pagePreviewsPngBase64.map((s: any) => String(s))
        : [],
      pageCount: Number(data.pageCount || 1),
      blankPagesRemoved: Number(data.blankPagesRemoved || 0),
      engine: 'libreoffice-linux',
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function renderHtmlViaOfficeEngine(
  rawEnv: any,
  html: string,
  opts: { renderPngPreviews?: boolean; maxPreviewPages?: number } = {}
): Promise<OfficeEnginePdfResponse | null> {
  if (!isOfficeEngineConfigured(rawEnv)) return null;
  const baseUrl = String(rawEnv.PLUME_OFFICE_ENGINE_URL).trim().replace(/\/+$/, '');
  const secret = String(rawEnv.PLUME_OFFICE_ENGINE_SECRET || '').trim();

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (secret) headers['Authorization'] = `Bearer ${secret}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 35_000);
  try {
    const res = await fetch(`${baseUrl}/render-html-pdf`, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        html,
        renderPngPreviews: opts.renderPngPreviews !== false,
        maxPreviewPages: opts.maxPreviewPages ?? 3,
      }),
    });
    if (!res.ok) return null;
    const data: any = await res.json().catch(() => null);
    if (!data?.pdfBase64) return null;
    return {
      pdfBytes: base64ToBytes(String(data.pdfBase64)),
      pagePreviewsPngBase64: Array.isArray(data.pagePreviewsPngBase64)
        ? data.pagePreviewsPngBase64.map((s: any) => String(s))
        : [],
      pageCount: Number(data.pageCount || 1),
      blankPagesRemoved: Number(data.blankPagesRemoved || 0),
      engine: 'weasyprint-linux',
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
