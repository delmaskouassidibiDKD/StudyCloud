/**
 * ============================================================================
 * PLUME STUDIO — COMPILATEUR SERVEUR OOXML PRO (.docx) + HTML5 @page
 * ============================================================================
 * Implémente côté Cloudflare Worker (100 % Edge, zéro dépendance native) les
 * règles de fabrication professionnelle :
 *  - Bordures double filet natives Word (`w:pgBorders`) & marges configurables
 *  - En-têtes de tableaux répétés sur chaque page (`w:tblHeader`), lignes
 *    insécables (`w:cantSplit`), largeurs verrouillées (`w:tblLayout="fixed"`
 *    + `<w:tblGrid>`), surlignage de lignes totaux (`w:shd`)
 *  - Anti-titres orphelins (`w:keepNext` + `w:keepLines`) sur tous les titres
 *  - Images verrouillées en ligne (`wp:inline`, JAMAIS flottantes `wp:anchor`)
 *    dans un tableau invisible centré avec hauteur maximale fixe et légende
 *    attachée (`w:keepNext`) pour éviter tout décalage
 *  - Encadrés / cartes mises en valeur (`w:shd` + bordure gauche épaisse)
 *  - Extraction des médias embarqués (`word/media/*`) d'un `.docx` importé
 */
import JSZip from 'jszip';

export interface CompilerTextRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  color?: string;
  highlight?: string;
}

export interface CompilerBlockStyle {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  color?: string;
  highlight?: string;
  align?: 'left' | 'center' | 'right' | 'justify';
}

export interface CompilerTableData {
  headers: string[];
  rows: string[][];
  highlightRows?: number[];
  highlightColor?: string;
  title?: string;
}

export interface CompilerDocBlock {
  id: string;
  type: 'heading' | 'paragraph' | 'bullets' | 'quote' | 'dialogue' | 'table' | 'image' | 'signature';
  text?: string;
  title?: string;
  runs?: CompilerTextRun[];
  style?: CompilerBlockStyle;
  speaker?: string;
  stageDirection?: string;
  items?: string[];
  table?: CompilerTableData;
  imageUrl?: string;
  imageId?: string;
  widthCm?: number;
  maxHeightCm?: number;
  align?: 'left' | 'center' | 'right';
  caption?: string;
  accentColor?: string;
  signature?: {
    leftLabel: string;
    leftName: string;
    rightLabel: string;
    rightName: string;
    placeAndDate?: string;
  };
}

export interface CompilerDocSection {
  id: string;
  title: string;
  subtitle?: string;
  blocks: CompilerDocBlock[];
}

export interface CompilerCreativeDocument {
  title: string;
  subtitle?: string;
  author?: string;
  organization?: string;
  dateLabel?: string;
  category?: string;
  theme?: string;
  orientation?: 'portrait' | 'landscape';
  showBorder?: boolean;
  borderStyle?: 'double' | 'single' | 'none';
  showCover?: boolean;
  accentColor?: string;
  secondaryColor?: string;
  fontFamily?: string;
  marginsCm?: { top: number; right: number; bottom: number; left: number } | number;
  coverImageUrl?: string;
  sections: CompilerDocSection[];
}

export interface ResolvedImageBinary {
  bytes: Uint8Array;
  mimeType: string; // image/png | image/jpeg
  width: number;
  height: number;
  dataUrl?: string;
}

export interface ExtractedDocxMedia {
  fileName: string;
  mimeType: string;
  bytes: Uint8Array;
  width: number;
  height: number;
}

const EMU_PER_CM = 360_000;
const TWIPS_PER_CM = 567;

function xmlEsc(text: string): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function htmlEsc(text: string): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function cleanHex(color: unknown, fallback = '1E3A8A'): string {
  if (typeof color !== 'string') return fallback;
  const s = color.trim().replace(/^#/, '');
  return /^[0-9a-fA-F]{6}$/.test(s) ? s.toUpperCase() : fallback;
}

function resolveMarginsCm(raw: CompilerCreativeDocument['marginsCm']): {
  top: number;
  right: number;
  bottom: number;
  left: number;
} {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const c = Math.max(1.0, Math.min(4.0, raw));
    return { top: c, right: c, bottom: c, left: c };
  }
  if (raw && typeof raw === 'object') {
    const clamp = (v: unknown, fb: number) =>
      typeof v === 'number' && Number.isFinite(v) ? Math.max(1.0, Math.min(4.0, v)) : fb;
    return {
      top: clamp(raw.top, 2.0),
      right: clamp(raw.right, 2.0),
      bottom: clamp(raw.bottom, 2.0),
      left: clamp(raw.left, 2.0),
    };
  }
  return { top: 2.0, right: 2.0, bottom: 2.0, left: 2.0 };
}

function resolveFontFamily(doc: CompilerCreativeDocument): { wordFont: string; cssFont: string } {
  const requested = String(doc.fontFamily || '').trim();
  if (requested) {
    const safe = requested.replace(/[^a-zA-Z0-9\s-]/g, '').slice(0, 40) || 'Carlito';
    return {
      wordFont: safe,
      cssFont: `'${safe}', 'Carlito', 'Calibri', 'Liberation Sans', 'Inter', system-ui, sans-serif`,
    };
  }
  if (doc.theme === 'livre' || doc.theme === 'certificat' || doc.theme === 'editorial') {
    return {
      wordFont: 'Caladea',
      cssFont: `'Caladea', 'Georgia', 'Liberation Serif', 'Times New Roman', serif`,
    };
  }
  return {
    wordFont: 'Carlito',
    cssFont: `'Carlito', 'Calibri', 'Liberation Sans', 'Inter', system-ui, sans-serif`,
  };
}

/**
 * Détecte les dimensions d'une image PNG ou JPEG sans DOM ni Canvas (100 % pure JS / Edge).
 */
export function detectRasterDimensions(bytes: Uint8Array): { mimeType: string; width: number; height: number } | null {
  if (!bytes || bytes.length < 16) return null;

  // PNG: signature 89 50 4E 47 0D 0A 1A 0A, IHDR width@16..19, height@20..23
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes.length >= 24) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const width = Math.max(1, view.getUint32(16, false));
    const height = Math.max(1, view.getUint32(20, false));
    return { mimeType: 'image/png', width, height };
  }

  // JPEG: FF D8 FF ... scan SOF0 (C0), SOF1 (C1), SOF2 (C2)
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) {
        offset++;
        continue;
      }
      const marker = bytes[offset + 1];
      if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
        const height = (bytes[offset + 5] << 8) | bytes[offset + 6];
        const width = (bytes[offset + 7] << 8) | bytes[offset + 8];
        return { mimeType: 'image/jpeg', width: Math.max(1, width), height: Math.max(1, height) };
      }
      const segLen = (bytes[offset + 2] << 8) | bytes[offset + 3];
      if (segLen < 2) break;
      offset += 2 + segLen;
    }
    return { mimeType: 'image/jpeg', width: 1000, height: 660 };
  }

  // WebP
  if (
    bytes.length >= 30 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { mimeType: 'image/webp', width: 1000, height: 660 };
  }

  return null;
}

export function decodeDataUrlBinary(dataUrl: string): ResolvedImageBinary | null {
  const m = String(dataUrl || '').match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!m) return null;
  try {
    const rawBin = atob(m[2].replace(/\s+/g, ''));
    const bytes = new Uint8Array(rawBin.length);
    for (let i = 0; i < rawBin.length; i++) bytes[i] = rawBin.charCodeAt(i);
    const detected = detectRasterDimensions(bytes);
    if (!detected) return null;
    return {
      bytes,
      mimeType: detected.mimeType,
      width: detected.width,
      height: detected.height,
      dataUrl,
    };
  } catch {
    return null;
  }
}

export function bytesToDataUrl(bytes: Uint8Array, mimeType: string): string {
  let bin = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(bytes.length, i + chunkSize));
    bin += String.fromCharCode(...slice);
  }
  return `data:${mimeType};base64,${btoa(bin)}`;
}

/**
 * Extrait toutes les images embarquées (`word/media/*`) d'un fichier `.docx`
 * pour les sauvegarder dans R2 (`plume_assets`) avec un `image_id` stable
 * réutilisable par l'utilisateur et les outils IA (`move_or_resize_image`).
 */
export async function extractDocxEmbeddedImages(
  docxBytes: Uint8Array,
  maxImages = 25
): Promise<ExtractedDocxMedia[]> {
  const zip = await JSZip.loadAsync(docxBytes);
  const mediaKeys = Object.keys(zip.files)
    .filter((k) => /^word\/media\/[^/]+$/i.test(k) && !zip.files[k].dir)
    .sort()
    .slice(0, maxImages);

  const extracted: ExtractedDocxMedia[] = [];
  for (const key of mediaKeys) {
    const bytes = new Uint8Array(await zip.files[key].async('uint8array'));
    if (bytes.byteLength === 0 || bytes.byteLength > 6 * 1024 * 1024) continue;
    const info = detectRasterDimensions(bytes);
    if (!info) continue;
    const fileName = key.split('/').pop() || `media_${extracted.length + 1}`;
    extracted.push({
      fileName,
      mimeType: info.mimeType,
      bytes,
      width: info.width,
      height: info.height,
    });
  }
  return extracted;
}

/**
 * Compile un `CreativeDocument` structuré en un vrai `.docx` OOXML Pro côté serveur.
 */
export async function compileCreativeDocToDocx(
  doc: CompilerCreativeDocument,
  resolvedImages?: Map<string, ResolvedImageBinary>
): Promise<Uint8Array> {
  const accentHex = cleanHex(doc.accentColor, '1E3A8A');
  const isLandscape = doc.orientation === 'landscape';
  const margins = resolveMarginsCm(doc.marginsCm);
  const { wordFont } = resolveFontFamily(doc);
  const pageWidthTwips = isLandscape ? 16838 : 11906;
  const pageHeightTwips = isLandscape ? 11906 : 16838;
  const marginTopTwips = Math.round(margins.top * TWIPS_PER_CM);
  const marginRightTwips = Math.round(margins.right * TWIPS_PER_CM);
  const marginBottomTwips = Math.round(margins.bottom * TWIPS_PER_CM);
  const marginLeftTwips = Math.round(margins.left * TWIPS_PER_CM);
  const contentWidthTwips = Math.max(4000, pageWidthTwips - marginLeftTwips - marginRightTwips);
  const contentWidthCm = contentWidthTwips / TWIPS_PER_CM;

  const mediaEntries: Array<{ name: string; data: Uint8Array; rId: string; ext: string }> = [];
  let imgCounter = 0;

  const lookupImage = (url?: string, imageId?: string): ResolvedImageBinary | null => {
    if (imageId && resolvedImages?.has(imageId)) return resolvedImages.get(imageId) || null;
    if (url && resolvedImages?.has(url)) return resolvedImages.get(url) || null;
    if (url && url.startsWith('data:image/')) return decodeDataUrlBinary(url);
    return null;
  };

  /**
   * SECRET N°3 : Verrouillage strict des images dans un tableau invisible centré
   * avec `wp:inline` (JAMAIS flottant `wp:anchor`), hauteur maximale fixe et
   * légende attachée par `w:keepNext` + `w:cantSplit` !
   */
  const buildLockedInlineImageXml = (
    img: ResolvedImageBinary,
    opts: { caption?: string; widthCm?: number; maxHeightCm?: number; align?: 'left' | 'center' | 'right' }
  ): string => {
    // Word OOXML accepte PNG et JPEG nativement
    if (img.mimeType !== 'image/png' && img.mimeType !== 'image/jpeg') return '';
    imgCounter += 1;
    const ext = img.mimeType === 'image/jpeg' ? 'jpeg' : 'png';
    const rId = `rIdImg${imgCounter}`;
    const mediaPath = `word/media/image${imgCounter}.${ext}`;
    mediaEntries.push({ name: mediaPath, data: img.bytes, rId, ext });

    const maxAllowedWidthCm = Math.max(4, contentWidthCm - 0.6);
    const requestedW =
      typeof opts.widthCm === 'number' && Number.isFinite(opts.widthCm)
        ? Math.max(3.5, Math.min(maxAllowedWidthCm, opts.widthCm))
        : Math.min(13.5, maxAllowedWidthCm);
    const maxHeightCm =
      typeof opts.maxHeightCm === 'number' && Number.isFinite(opts.maxHeightCm)
        ? Math.max(3.0, Math.min(15.0, opts.maxHeightCm))
        : 10.5;

    const aspect = Math.max(0.2, img.width / Math.max(1, img.height));
    let cx = Math.round(requestedW * EMU_PER_CM);
    let cy = Math.round(cx / aspect);
    const maxCy = Math.round(maxHeightCm * EMU_PER_CM);
    if (cy > maxCy) {
      cy = maxCy;
      cx = Math.round(cy * aspect);
    }

    const jcVal = opts.align === 'left' ? 'left' : opts.align === 'right' ? 'right' : 'center';
    const captionParagraph = opts.caption
      ? `<w:p><w:pPr><w:jc w:val="${jcVal}"/><w:spacing w:before="60" w:after="60"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="${xmlEsc(wordFont)}" w:hAnsi="${xmlEsc(wordFont)}"/><w:i/><w:color w:val="475569"/><w:sz w:val="19"/></w:rPr><w:t xml:space="preserve">${xmlEsc(opts.caption)}</w:t></w:r></w:p>`
      : '';

    const imgParagraph = `<w:p><w:pPr><w:jc w:val="${jcVal}"/>${opts.caption ? '<w:keepNext/>' : ''}<w:keepLines/><w:spacing w:before="60" w:after="60"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${imgCounter}" name="Image ${imgCounter}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${imgCounter}" name="image${imgCounter}.${ext}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rId}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;

    // Conteneur tableau sans bordures, centré, insécable (`w:cantSplit`) + largeur fixe verrouillée
    return `<w:tbl><w:tblPr><w:tblW w:w="${contentWidthTwips}" w:type="dxa"/><w:jc w:val="${jcVal}"/><w:tblLayout w:type="fixed"/><w:tblBorders><w:top w:val="none"/><w:left w:val="none"/><w:bottom w:val="none"/><w:right w:val="none"/><w:insideH w:val="none"/><w:insideV w:val="none"/></w:tblBorders></w:tblPr><w:tblGrid><w:gridCol w:w="${contentWidthTwips}"/></w:tblGrid><w:tr><w:trPr><w:cantSplit/></w:trPr><w:tc><w:tcPr><w:tcW w:w="${contentWidthTwips}" w:type="dxa"/><w:tcMar><w:top w:w="80" w:type="dxa"/><w:bottom w:w="80" w:type="dxa"/><w:left w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tcMar></w:tcPr>${imgParagraph}${captionParagraph}</w:tc></w:tr></w:tbl><w:p><w:pPr><w:spacing w:after="100"/></w:pPr></w:p>`;
  };

  const pSimple = (
    text: string,
    opts: {
      sizeHalfPt?: number;
      bold?: boolean;
      italic?: boolean;
      color?: string;
      before?: number;
      after?: number;
      align?: 'left' | 'center' | 'right' | 'justify';
      pageBreakBefore?: boolean;
      keepNext?: boolean;
    } = {}
  ) => {
    const jc =
      opts.align === 'center'
        ? '<w:jc w:val="center"/>'
        : opts.align === 'right'
          ? '<w:jc w:val="right"/>'
          : opts.align === 'justify'
            ? '<w:jc w:val="both"/>'
            : '';
    const keepXml = opts.keepNext ? '<w:keepNext/><w:keepLines/>' : '';
    const breakXml = opts.pageBreakBefore ? '<w:pageBreakBefore/>' : '';
    const col = cleanHex(opts.color, '111827');
    const sz = opts.sizeHalfPt ?? 22;
    const lines = String(text || '').split('\n');
    const inner = lines
      .map((line, i) => `${i > 0 ? '<w:br/>' : ''}<w:t xml:space="preserve">${xmlEsc(line)}</w:t>`)
      .join('');
    return `<w:p><w:pPr>${breakXml}${keepXml}${jc}<w:spacing w:before="${opts.before ?? 0}" w:after="${opts.after ?? 120}" w:line="276" w:lineRule="auto"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="${xmlEsc(wordFont)}" w:hAnsi="${xmlEsc(wordFont)}" w:cs="${xmlEsc(wordFont)}"/>${opts.bold ? '<w:b/>' : ''}${opts.italic ? '<w:i/>' : ''}<w:color w:val="${col}"/><w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr>${inner}</w:r></w:p>`;
  };

  const pRich = (
    runs: CompilerTextRun[],
    opts: {
      sizeHalfPt?: number;
      defaultBold?: boolean;
      defaultItalic?: boolean;
      defaultColor?: string;
      before?: number;
      after?: number;
      align?: 'left' | 'center' | 'right' | 'justify';
      keepNext?: boolean;
    } = {}
  ) => {
    const jc =
      opts.align === 'center'
        ? '<w:jc w:val="center"/>'
        : opts.align === 'right'
          ? '<w:jc w:val="right"/>'
          : opts.align === 'justify'
            ? '<w:jc w:val="both"/>'
            : '';
    const keepXml = opts.keepNext ? '<w:keepNext/><w:keepLines/>' : '';
    const sz = opts.sizeHalfPt ?? 22;
    const runXml = runs
      .map((r) => {
        const isBold = Boolean(r.bold ?? opts.defaultBold);
        const isItalic = Boolean(r.italic ?? opts.defaultItalic);
        const isUnderline = Boolean(r.underline);
        const col = cleanHex(r.color, opts.defaultColor || '111827');
        const shd = r.highlight
          ? `<w:shd w:val="clear" w:color="auto" w:fill="${cleanHex(r.highlight, 'FEF08A')}"/>`
          : '';
        const parts = String(r.text || '').split('\n');
        const inner = parts
          .map((seg, i) => `${i > 0 ? '<w:br/>' : ''}<w:t xml:space="preserve">${xmlEsc(seg)}</w:t>`)
          .join('');
        return `<w:r><w:rPr><w:rFonts w:ascii="${xmlEsc(wordFont)}" w:hAnsi="${xmlEsc(wordFont)}" w:cs="${xmlEsc(wordFont)}"/>${isBold ? '<w:b/>' : ''}${isItalic ? '<w:i/>' : ''}${isUnderline ? '<w:u w:val="single"/>' : ''}<w:color w:val="${col}"/>${shd}<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr>${inner}</w:r>`;
      })
      .join('');
    return `<w:p><w:pPr>${keepXml}${jc}<w:spacing w:before="${opts.before ?? 0}" w:after="${opts.after ?? 120}" w:line="276" w:lineRule="auto"/></w:pPr>${runXml}</w:p>`;
  };

  const buildCalloutCardXml = (text: string, cardTitle?: string, cardAccent?: string) => {
    const col = cleanHex(cardAccent, accentHex);
    const titleXml = cardTitle
      ? `<w:p><w:pPr><w:keepNext/><w:spacing w:before="0" w:after="60"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="${xmlEsc(wordFont)}" w:hAnsi="${xmlEsc(wordFont)}"/><w:b/><w:color w:val="${col}"/><w:sz w:val="22"/></w:rPr><w:t xml:space="preserve">${xmlEsc(cardTitle)}</w:t></w:r></w:p>`
      : '';
    const lines = String(text || '').split('\n');
    const bodyInner = lines
      .map((l, i) => `${i > 0 ? '<w:br/>' : ''}<w:t xml:space="preserve">${xmlEsc(l)}</w:t>`)
      .join('');
    const bodyXml = `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="276" w:lineRule="auto"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="${xmlEsc(wordFont)}" w:hAnsi="${xmlEsc(wordFont)}"/><w:color w:val="1E293B"/><w:sz w:val="21"/></w:rPr>${bodyInner}</w:r></w:p>`;
    return `<w:tbl><w:tblPr><w:tblW w:w="${contentWidthTwips}" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblBorders><w:top w:val="single" w:sz="4" w:color="CBD5E1"/><w:bottom w:val="single" w:sz="4" w:color="CBD5E1"/><w:right w:val="single" w:sz="4" w:color="CBD5E1"/><w:left w:val="single" w:sz="24" w:color="${col}"/><w:insideH w:val="none"/><w:insideV w:val="none"/></w:tblBorders></w:tblPr><w:tblGrid><w:gridCol w:w="${contentWidthTwips}"/></w:tblGrid><w:tr><w:trPr><w:cantSplit/></w:trPr><w:tc><w:tcPr><w:tcW w:w="${contentWidthTwips}" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="F8FAFC"/><w:tcMar><w:top w:w="140" w:type="dxa"/><w:bottom w:w="140" w:type="dxa"/><w:left w:w="200" w:type="dxa"/><w:right w:w="180" w:type="dxa"/></w:tcMar></w:tcPr>${titleXml}${bodyXml}</w:tc></w:tr></w:tbl><w:p><w:pPr><w:spacing w:after="100"/></w:pPr></w:p>`;
  };

  const buildProTableXml = (tbl: CompilerTableData): string => {
    const headers = Array.isArray(tbl.headers) ? tbl.headers.slice(0, 10) : [];
    if (headers.length === 0) return '';
    const rows = Array.isArray(tbl.rows) ? tbl.rows : [];
    const colCount = headers.length;
    const baseColW = Math.floor(contentWidthTwips / colCount);
    const colWidths = Array.from({ length: colCount }, (_, idx) =>
      idx === colCount - 1 ? contentWidthTwips - baseColW * (colCount - 1) : baseColW
    );
    const highlightSet = new Set(Array.isArray(tbl.highlightRows) ? tbl.highlightRows : []);
    const highlightFill = cleanHex(tbl.highlightColor, 'FEF08A');

    const titleXml = tbl.title
      ? pSimple(tbl.title, { sizeHalfPt: 22, bold: true, color: accentHex, before: 120, after: 60, keepNext: true })
      : '';

    const gridXml = `<w:tblGrid>${colWidths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`;

    const headerRowXml = `<w:tr><w:trPr><w:tblHeader/><w:cantSplit/></w:trPr>${headers
      .map(
        (h, cIdx) =>
          `<w:tc><w:tcPr><w:tcW w:w="${colWidths[cIdx]}" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${accentHex}"/><w:tcMar><w:top w:w="100" w:type="dxa"/><w:bottom w:w="100" w:type="dxa"/><w:left w:w="120" w:type="dxa"/><w:right w:w="120" w:type="dxa"/></w:tcMar></w:tcPr><w:p><w:pPr><w:spacing w:before="0" w:after="0"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="${xmlEsc(wordFont)}" w:hAnsi="${xmlEsc(wordFont)}"/><w:b/><w:color w:val="FFFFFF"/><w:sz w:val="20"/></w:rPr><w:t xml:space="preserve">${xmlEsc(h || '')}</w:t></w:r></w:p></w:tc>`
      )
      .join('')}</w:tr>`;

    const bodyRowsXml = rows
      .map((row, rIdx) => {
        const isHighlighted = highlightSet.has(rIdx);
        const fillHex = isHighlighted ? highlightFill : rIdx % 2 === 1 ? 'F8FAFC' : 'FFFFFF';
        const cells = Array.from({ length: colCount }, (_, cIdx) => String(row?.[cIdx] ?? ''));
        return `<w:tr><w:trPr><w:cantSplit/></w:trPr>${cells
          .map((c, cIdx) => {
            const isNumeric = /^[\s€$£+-]*\d[\d\s.,%]*(\s*(fcfa|xof|€|\$|%))?$/i.test(c.trim());
            const jc = isNumeric ? '<w:jc w:val="right"/>' : '';
            return `<w:tc><w:tcPr><w:tcW w:w="${colWidths[cIdx]}" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${fillHex}"/><w:tcMar><w:top w:w="85" w:type="dxa"/><w:bottom w:w="85" w:type="dxa"/><w:left w:w="120" w:type="dxa"/><w:right w:w="120" w:type="dxa"/></w:tcMar></w:tcPr><w:p><w:pPr>${jc}<w:spacing w:before="0" w:after="0"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="${xmlEsc(wordFont)}" w:hAnsi="${xmlEsc(wordFont)}"/>${isHighlighted ? '<w:b/>' : ''}<w:color w:val="111827"/><w:sz w:val="20"/></w:rPr><w:t xml:space="preserve">${xmlEsc(c)}</w:t></w:r></w:p></w:tc>`;
          })
          .join('')}</w:tr>`;
      })
      .join('');

    return `${titleXml}<w:tbl><w:tblPr><w:tblW w:w="${contentWidthTwips}" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblBorders><w:top w:val="single" w:sz="8" w:color="${accentHex}"/><w:bottom w:val="single" w:sz="8" w:color="${accentHex}"/><w:left w:val="single" w:sz="4" w:color="CBD5E1"/><w:right w:val="single" w:sz="4" w:color="CBD5E1"/><w:insideH w:val="single" w:sz="4" w:color="CBD5E1"/><w:insideV w:val="single" w:sz="4" w:color="CBD5E1"/></w:tblBorders></w:tblPr>${gridXml}${headerRowXml}${bodyRowsXml}</w:tbl><w:p><w:pPr><w:spacing w:after="110"/></w:pPr></w:p>`;
  };

  const bodyParts: string[] = [];

  // 1. Page de garde / En-tête document
  if (doc.showCover && doc.category !== 'certificat') {
    if (doc.organization) {
      bodyParts.push(
        pSimple(doc.organization.toUpperCase(), {
          sizeHalfPt: 20,
          bold: true,
          color: '64748B',
          before: 240,
          after: 200,
          keepNext: true,
        })
      );
    }
    bodyParts.push(
      pSimple(doc.title, {
        sizeHalfPt: 52,
        bold: true,
        color: accentHex,
        before: 200,
        after: 160,
        keepNext: true,
      })
    );
    if (doc.subtitle) {
      bodyParts.push(pSimple(doc.subtitle, { sizeHalfPt: 26, color: '475569', before: 0, after: 260 }));
    }
    const coverImg = lookupImage(doc.coverImageUrl);
    if (coverImg) {
      bodyParts.push(buildLockedInlineImageXml(coverImg, { widthCm: 13.5, maxHeightCm: 9.5, align: 'center' }));
    }
    const meta = [doc.author, doc.dateLabel].filter(Boolean).join(' — ');
    if (meta) {
      bodyParts.push(pSimple(meta, { sizeHalfPt: 22, bold: true, color: '1E293B', before: 320, after: 120 }));
    }
    bodyParts.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
  } else if (doc.category === 'certificat') {
    if (doc.organization) {
      bodyParts.push(
        pSimple(doc.organization.toUpperCase(), {
          sizeHalfPt: 22,
          bold: true,
          color: '64748B',
          align: 'center',
          after: 160,
          keepNext: true,
        })
      );
    }
    const coverImg = lookupImage(doc.coverImageUrl);
    if (coverImg) {
      bodyParts.push(buildLockedInlineImageXml(coverImg, { widthCm: 6.5, maxHeightCm: 4.5, align: 'center' }));
    }
    bodyParts.push(
      pSimple(doc.title, {
        sizeHalfPt: 52,
        bold: true,
        color: accentHex,
        align: 'center',
        after: 140,
        keepNext: true,
      })
    );
    if (doc.subtitle) {
      bodyParts.push(
        pSimple(doc.subtitle, { sizeHalfPt: 26, italic: true, color: '475569', align: 'center', after: 220 })
      );
    }
  } else {
    bodyParts.push(pSimple(doc.title, { sizeHalfPt: 40, bold: true, color: accentHex, after: 100, keepNext: true }));
    if (doc.subtitle) {
      bodyParts.push(pSimple(doc.subtitle, { sizeHalfPt: 23, color: '475569', after: 80, keepNext: true }));
    }
    const meta = [doc.author, doc.organization, doc.dateLabel].filter(Boolean).join(' · ');
    if (meta) {
      bodyParts.push(pSimple(meta, { sizeHalfPt: 19, color: '64748B', after: 200 }));
    }
  }

  // 2. Sections & blocs
  const sections = Array.isArray(doc.sections) ? doc.sections : [];
  for (let sIdx = 0; sIdx < sections.length; sIdx++) {
    const sec = sections[sIdx];
    const breakBefore =
      sIdx > 0 && (doc.category === 'ebook' || doc.category === 'fiction' || doc.category === 'rapport');

    if (doc.category !== 'certificat') {
      bodyParts.push(
        pSimple(sec.title || `Section ${sIdx + 1}`, {
          sizeHalfPt: 30,
          bold: true,
          color: accentHex,
          before: 160,
          after: 80,
          pageBreakBefore: breakBefore,
          keepNext: true,
        })
      );
      if (sec.subtitle) {
        bodyParts.push(
          pSimple(sec.subtitle, { sizeHalfPt: 21, italic: true, color: '64748B', after: 120, keepNext: true })
        );
      }
    }

    for (const blk of sec.blocks || []) {
      if (blk.type === 'heading' && (blk.text || blk.runs?.length)) {
        const runs = blk.runs?.length ? blk.runs : [{ text: blk.text || '' }];
        bodyParts.push(
          pRich(runs, {
            sizeHalfPt: doc.category === 'certificat' ? 36 : 26,
            defaultBold: true,
            defaultItalic: Boolean(blk.style?.italic),
            defaultColor: cleanHex(blk.style?.color, '0F172A'),
            before: 140,
            after: 70,
            align: doc.category === 'certificat' ? 'center' : blk.style?.align,
            keepNext: true,
          })
        );
      } else if (blk.type === 'paragraph' && (blk.text || blk.runs?.length)) {
        const runs = blk.runs?.length ? blk.runs : [{ text: blk.text || '', ...blk.style }];
        bodyParts.push(
          pRich(runs, {
            sizeHalfPt: doc.category === 'certificat' ? 24 : 22,
            defaultBold: Boolean(blk.style?.bold),
            defaultItalic: Boolean(blk.style?.italic),
            defaultColor: cleanHex(blk.style?.color, '111827'),
            after: 120,
            align: doc.category === 'certificat' ? 'center' : blk.style?.align,
          })
        );
      } else if (blk.type === 'bullets' && blk.items?.length) {
        for (const item of blk.items) {
          bodyParts.push(pSimple(`•  ${item}`, { sizeHalfPt: 21, color: '111827', after: 70 }));
        }
      } else if (blk.type === 'quote' && blk.text) {
        if (doc.category === 'certificat') {
          bodyParts.push(
            pSimple(blk.text, {
              sizeHalfPt: 24,
              italic: true,
              color: cleanHex(blk.style?.color, accentHex),
              align: 'center',
              after: 160,
            })
          );
        } else {
          bodyParts.push(buildCalloutCardXml(blk.text, blk.title, blk.accentColor || blk.style?.color));
        }
      } else if (blk.type === 'dialogue') {
        const head = `${(blk.speaker || 'PERSONNAGE').toUpperCase()}${blk.stageDirection ? ` (${blk.stageDirection})` : ''}`;
        bodyParts.push(pSimple(head, { sizeHalfPt: 21, bold: true, color: accentHex, before: 120, after: 40, keepNext: true }));
        if (blk.text) {
          bodyParts.push(pSimple(blk.text, { sizeHalfPt: 22, color: '111827', after: 110 }));
        }
      } else if (blk.type === 'table' && blk.table && blk.table.headers?.length > 0) {
        bodyParts.push(buildProTableXml(blk.table));
      } else if (blk.type === 'image') {
        const img = lookupImage(blk.imageUrl, blk.imageId);
        if (img) {
          bodyParts.push(
            buildLockedInlineImageXml(img, {
              caption: blk.caption,
              widthCm: blk.widthCm,
              maxHeightCm: blk.maxHeightCm,
              align: blk.align || 'center',
            })
          );
        } else if (blk.caption) {
          bodyParts.push(
            buildCalloutCardXml(`[Figure : ${blk.caption}]`, 'Illustration liée', accentHex)
          );
        }
      } else if (blk.type === 'signature' && blk.signature) {
        const sig = blk.signature;
        const halfW = Math.floor(contentWidthTwips / 2);
        if (sig.placeAndDate) {
          bodyParts.push(pSimple(sig.placeAndDate, { sizeHalfPt: 20, italic: true, color: '64748B', align: 'center', after: 140, keepNext: true }));
        }
        bodyParts.push(
          `<w:tbl><w:tblPr><w:tblW w:w="${contentWidthTwips}" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblBorders><w:top w:val="none"/><w:left w:val="none"/><w:bottom w:val="none"/><w:right w:val="none"/><w:insideH w:val="none"/><w:insideV w:val="none"/></w:tblBorders></w:tblPr><w:tblGrid><w:gridCol w:w="${halfW}"/><w:gridCol w:w="${contentWidthTwips - halfW}"/></w:tblGrid><w:tr><w:trPr><w:cantSplit/></w:trPr><w:tc><w:tcPr><w:tcW w:w="${halfW}" w:type="dxa"/></w:tcPr>${pSimple(sig.leftLabel, { sizeHalfPt: 20, color: '64748B', align: 'center', after: 60 })}${pSimple(sig.leftName, { sizeHalfPt: 22, bold: true, color: '111827', align: 'center', after: 40 })}</w:tc><w:tc><w:tcPr><w:tcW w:w="${contentWidthTwips - halfW}" w:type="dxa"/></w:tcPr>${pSimple(sig.rightLabel, { sizeHalfPt: 20, color: '64748B', align: 'center', after: 60 })}${pSimple(sig.rightName, { sizeHalfPt: 22, bold: true, color: '111827', align: 'center', after: 40 })}</w:tc></w:tr></w:tbl>`
        );
      }
    }
  }

  const borderMode = doc.borderStyle || (doc.showBorder ? 'double' : 'none');
  const borderColor = doc.category === 'certificat' ? accentHex : '1F2937';
  const pgBorders =
    borderMode !== 'none'
      ? `<w:pgBorders w:offsetFrom="page"><w:top w:val="${borderMode === 'single' ? 'single' : 'double'}" w:sz="6" w:space="24" w:color="${borderColor}"/><w:left w:val="${borderMode === 'single' ? 'single' : 'double'}" w:sz="6" w:space="24" w:color="${borderColor}"/><w:bottom w:val="${borderMode === 'single' ? 'single' : 'double'}" w:sz="6" w:space="24" w:color="${borderColor}"/><w:right w:val="${borderMode === 'single' ? 'single' : 'double'}" w:sz="6" w:space="24" w:color="${borderColor}"/></w:pgBorders>`
      : '';

  const pgSz = isLandscape
    ? `<w:pgSz w:w="${pageWidthTwips}" w:h="${pageHeightTwips}" w:orient="landscape"/>`
    : `<w:pgSz w:w="${pageWidthTwips}" w:h="${pageHeightTwips}"/>`;

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <w:body>
    ${bodyParts.join('\n    ')}
    <w:sectPr>
      ${pgSz}
      <w:pgMar w:top="${marginTopTwips}" w:right="${marginRightTwips}" w:bottom="${marginBottomTwips}" w:left="${marginLeftTwips}" w:header="708" w:footer="708" w:gutter="0"/>
      ${pgBorders}
    </w:sectPr>
  </w:body>
</w:document>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr>
        <w:rFonts w:ascii="${xmlEsc(wordFont)}" w:hAnsi="${xmlEsc(wordFont)}" w:cs="${xmlEsc(wordFont)}"/>
        <w:sz w:val="22"/>
        <w:szCs w:val="22"/>
        <w:lang w:val="fr-FR"/>
      </w:rPr>
    </w:rPrDefault>
  </w:docDefaults>
</w:styles>`;

  const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const docRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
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
  <Default Extension="jpeg" ContentType="image/jpeg"/>
  <Default Extension="jpg" ContentType="image/jpeg"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`;

  const zip = new JSZip();
  zip.file('[Content_Types].xml', contentTypesXml);
  zip.file('_rels/.rels', relsXml);
  zip.file('word/document.xml', documentXml);
  zip.file('word/styles.xml', stylesXml);
  zip.file('word/_rels/document.xml.rels', docRelsXml);
  for (const m of mediaEntries) {
    zip.file(m.name, m.data);
  }

  return new Uint8Array(await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }));
}

/**
 * Génère le HTML5 + CSS `@page` haute fidélité destiné au moteur Chromium Headless
 * (Cloudflare Browser Rendering) ou WeasyPrint (LOT 2) :
 *  - Pagination A4 exacte + marges configurables + double cadre élégant
 *  - En-têtes de tableaux répétés (`thead { display: table-header-group; }`)
 *  - Lignes et cartes insécables (`break-inside: avoid`)
 *  - Anti-titres orphelins (`break-after: avoid`)
 *  - Figures centrées verrouillées avec hauteur maximale + légende collée
 */
export function buildRichDocumentHtml(
  doc: CompilerCreativeDocument,
  resolvedImages?: Map<string, ResolvedImageBinary>
): string {
  const accent = `#${cleanHex(doc.accentColor, '1E3A8A')}`;
  const isLandscape = doc.orientation === 'landscape';
  const margins = resolveMarginsCm(doc.marginsCm);
  const { cssFont } = resolveFontFamily(doc);
  const borderMode = doc.borderStyle || (doc.showBorder ? 'double' : 'none');

  const resolveImgSrc = (url?: string, imageId?: string): string | null => {
    const found =
      (imageId && resolvedImages?.get(imageId)) ||
      (url && resolvedImages?.get(url)) ||
      null;
    if (found) return found.dataUrl || bytesToDataUrl(found.bytes, found.mimeType);
    if (url && url.startsWith('data:image/')) return url;
    return null;
  };

  const renderRunsHtml = (blk: CompilerDocBlock): string => {
    const runs = blk.runs?.length ? blk.runs : [{ text: blk.text || '', ...blk.style }];
    return runs
      .map((r) => {
        const styles: string[] = [];
        if (r.bold) styles.push('font-weight:700');
        if (r.italic) styles.push('font-style:italic');
        if (r.underline) styles.push('text-decoration:underline');
        if (r.color) styles.push(`color:#${cleanHex(r.color, '111827')}`);
        if (r.highlight) styles.push(`background:#${cleanHex(r.highlight, 'FEF08A')};padding:0 3px;border-radius:2px`);
        const safeText = htmlEsc(r.text || '').replace(/\n/g, '<br/>');
        return styles.length ? `<span style="${styles.join(';')}">${safeText}</span>` : safeText;
      })
      .join('');
  };

  const blocksHtml = (sections: CompilerDocSection[]) =>
    sections
      .map((sec, sIdx) => {
        const breakClass =
          sIdx > 0 && (doc.category === 'ebook' || doc.category === 'fiction' || doc.category === 'rapport')
            ? 'section-break'
            : '';
        const secHead =
          doc.category !== 'certificat'
            ? `<h2 class="sec-title">${htmlEsc(sec.title || `Section ${sIdx + 1}`)}</h2>${
                sec.subtitle ? `<p class="sec-sub">${htmlEsc(sec.subtitle)}</p>` : ''
              }`
            : '';

        const inner = (sec.blocks || [])
          .map((blk) => {
            const alignCss = blk.style?.align ? `text-align:${blk.style.align};` : '';
            if (blk.type === 'heading') {
              return `<h3 class="blk-heading" style="${alignCss}">${renderRunsHtml(blk)}</h3>`;
            }
            if (blk.type === 'paragraph') {
              return `<p class="blk-p" style="${alignCss}">${renderRunsHtml(blk)}</p>`;
            }
            if (blk.type === 'bullets' && blk.items?.length) {
              return `<ul class="blk-ul">${blk.items.map((it) => `<li>${htmlEsc(it)}</li>`).join('')}</ul>`;
            }
            if (blk.type === 'quote' && blk.text) {
              const cardCol = `#${cleanHex(blk.accentColor || blk.style?.color, cleanHex(doc.accentColor, '1E3A8A'))}`;
              return `<div class="callout-card" style="border-left-color:${cardCol}">${
                blk.title ? `<div class="callout-title" style="color:${cardCol}">${htmlEsc(blk.title)}</div>` : ''
              }<div>${htmlEsc(blk.text).replace(/\n/g, '<br/>')}</div></div>`;
            }
            if (blk.type === 'dialogue') {
              return `<div class="dialogue"><div class="speaker">${htmlEsc((blk.speaker || 'PERSONNAGE').toUpperCase())}${
                blk.stageDirection ? ` <span>(${htmlEsc(blk.stageDirection)})</span>` : ''
              }</div><p class="blk-p">${htmlEsc(blk.text || '')}</p></div>`;
            }
            if (blk.type === 'table' && blk.table?.headers?.length) {
              const hlSet = new Set(blk.table.highlightRows || []);
              const hlBg = `#${cleanHex(blk.table.highlightColor, 'FEF08A')}`;
              return `<div class="table-wrap">${
                blk.table.title ? `<div class="table-title">${htmlEsc(blk.table.title)}</div>` : ''
              }<table class="pro-table"><thead><tr>${blk.table.headers
                .map((h) => `<th>${htmlEsc(h)}</th>`)
                .join('')}</tr></thead><tbody>${(blk.table.rows || [])
                .map((row, rIdx) => {
                  const styleAttr = hlSet.has(rIdx) ? ` style="background:${hlBg};font-weight:700;"` : '';
                  return `<tr${styleAttr}>${blk.table!.headers
                    .map((_, cIdx) => {
                      const val = String(row?.[cIdx] ?? '');
                      const numCls = /^[\s€$£+-]*\d[\d\s.,%]*(\s*(fcfa|xof|€|\$|%))?$/i.test(val.trim())
                        ? ' class="num"'
                        : '';
                      return `<td${numCls}>${htmlEsc(val)}</td>`;
                    })
                    .join('')}</tr>`;
                })
                .join('')}</tbody></table></div>`;
            }
            if (blk.type === 'image') {
              const src = resolveImgSrc(blk.imageUrl, blk.imageId);
              if (!src) return '';
              const wStyle = blk.widthCm ? `width:${Math.max(3.5, Math.min(17, blk.widthCm))}cm;` : 'max-width:14cm;';
              const maxH = blk.maxHeightCm ? `${Math.max(3, Math.min(15, blk.maxHeightCm))}cm` : '10.5cm';
              const justify =
                blk.align === 'left' ? 'flex-start' : blk.align === 'right' ? 'flex-end' : 'center';
              return `<figure class="locked-figure" style="align-items:${justify}"><img src="${src}" alt="${htmlEsc(
                blk.caption || 'Illustration'
              )}" style="${wStyle}max-width:100%;max-height:${maxH};object-fit:contain;" />${
                blk.caption ? `<figcaption>${htmlEsc(blk.caption)}</figcaption>` : ''
              }</figure>`;
            }
            if (blk.type === 'signature' && blk.signature) {
              return `<div class="sig-block">${
                blk.signature.placeAndDate ? `<div class="sig-place">${htmlEsc(blk.signature.placeAndDate)}</div>` : ''
              }<div class="sig-grid"><div><div class="sig-role">${htmlEsc(blk.signature.leftLabel)}</div><div class="sig-name">${htmlEsc(
                blk.signature.leftName
              )}</div></div><div><div class="sig-role">${htmlEsc(blk.signature.rightLabel)}</div><div class="sig-name">${htmlEsc(
                blk.signature.rightName
              )}</div></div></div></div>`;
            }
            return '';
          })
          .join('\n');

        return `<section class="doc-section ${breakClass}">${secHead}${inner}</section>`;
      })
      .join('\n');

  const coverSrc = resolveImgSrc(doc.coverImageUrl);
  const coverHtml =
    doc.showCover && doc.category !== 'certificat'
      ? `<div class="cover-page">
          <div class="cover-bar"></div>
          ${doc.organization ? `<div class="cover-org">${htmlEsc(doc.organization.toUpperCase())}</div>` : ''}
          <h1 class="cover-title">${htmlEsc(doc.title)}</h1>
          ${doc.subtitle ? `<p class="cover-sub">${htmlEsc(doc.subtitle)}</p>` : ''}
          ${coverSrc ? `<div class="cover-img-wrap"><img src="${coverSrc}" alt="Couverture" /></div>` : ''}
          <div class="cover-footer">
            ${doc.author ? `<div><strong>${htmlEsc(doc.author)}</strong></div>` : ''}
            ${doc.dateLabel ? `<div>${htmlEsc(doc.dateLabel)}</div>` : ''}
          </div>
        </div>`
      : `<header class="doc-header ${doc.category === 'certificat' ? 'cert-header' : ''}">
          ${doc.organization ? `<div class="header-org">${htmlEsc(doc.organization.toUpperCase())}</div>` : ''}
          ${coverSrc && doc.category === 'certificat' ? `<img class="cert-seal" src="${coverSrc}" alt="Sceau" />` : ''}
          <h1>${htmlEsc(doc.title)}</h1>
          ${doc.subtitle ? `<p class="header-sub">${htmlEsc(doc.subtitle)}</p>` : ''}
          ${
            doc.author || doc.dateLabel
              ? `<div class="header-meta">${htmlEsc([doc.author, doc.dateLabel].filter(Boolean).join(' · '))}</div>`
              : ''
          }
        </header>`;

  const frameCss =
    borderMode === 'double'
      ? `body::before { content: ''; position: fixed; inset: 0.7cm; border: 3px double ${doc.category === 'certificat' ? accent : '#1F2937'}; pointer-events: none; z-index: 10; }`
      : borderMode === 'single'
        ? `body::before { content: ''; position: fixed; inset: 0.7cm; border: 1.5px solid ${doc.category === 'certificat' ? accent : '#1F2937'}; pointer-events: none; z-index: 10; }`
        : '';

  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8" />
<title>${htmlEsc(doc.title)}</title>
<style>
  @page {
    size: A4 ${isLandscape ? 'landscape' : 'portrait'};
    margin: ${margins.top}cm ${margins.right}cm ${margins.bottom}cm ${margins.left}cm;
  }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  html, body { margin: 0; padding: 0; font-family: ${cssFont}; font-size: 11pt; line-height: 1.5; color: #111827; background: #FFFFFF; }
  ${frameCss}
  .cover-page {
    min-height: ${isLandscape ? '16.5cm' : '25cm'};
    display: flex;
    flex-direction: column;
    justify-content: center;
    padding: 1.2cm 0.6cm;
    page-break-after: always;
    break-after: page;
  }
  .cover-bar { width: 4.5cm; height: 6px; background: ${accent}; border-radius: 3px; margin-bottom: 1cm; }
  .cover-org { font-size: 10pt; font-weight: 700; letter-spacing: 0.14em; color: #64748B; margin-bottom: 0.6cm; }
  .cover-title { font-size: 28pt; line-height: 1.15; color: ${accent}; margin: 0 0 0.5cm 0; }
  .cover-sub { font-size: 13.5pt; color: #475569; margin: 0 0 1cm 0; }
  .cover-img-wrap { margin: 0.6cm 0 1cm 0; text-align: center; }
  .cover-img-wrap img { max-width: 100%; max-height: 9.5cm; object-fit: contain; border-radius: 6px; }
  .cover-footer { margin-top: auto; padding-top: 0.8cm; border-top: 1px solid #E2E8F0; display: flex; justify-content: space-between; font-size: 10.5pt; color: #334155; }
  .doc-header { margin-bottom: 0.8cm; padding-bottom: 0.45cm; border-bottom: 2px solid ${accent}; }
  .doc-header h1 { margin: 0 0 0.2cm 0; font-size: 22pt; color: ${accent}; }
  .header-org { font-size: 9.5pt; font-weight: 700; letter-spacing: 0.12em; color: #64748B; margin-bottom: 0.25cm; }
  .header-sub { margin: 0; font-size: 12pt; color: #475569; }
  .header-meta { margin-top: 0.25cm; font-size: 9.5pt; color: #64748B; }
  .cert-header { text-align: center; border-bottom: none; margin-top: 0.8cm; }
  .cert-seal { max-height: 3.5cm; margin: 0 auto 0.4cm auto; display: block; }
  .section-break { page-break-before: always; break-before: page; }
  .sec-title { font-size: 15.5pt; color: ${accent}; margin: 0.5cm 0 0.25cm 0; padding-bottom: 0.12cm; border-bottom: 1px solid #E2E8F0; break-after: avoid; page-break-after: avoid; }
  .sec-sub { font-size: 10.5pt; font-style: italic; color: #64748B; margin: 0 0 0.35cm 0; break-after: avoid; page-break-after: avoid; }
  .blk-heading { font-size: 12.5pt; font-weight: 700; color: #0F172A; margin: 0.45cm 0 0.18cm 0; break-after: avoid; page-break-after: avoid; }
  .blk-p { margin: 0 0 0.28cm 0; text-align: left; orphans: 3; widows: 3; }
  .blk-ul { margin: 0 0 0.32cm 0; padding-left: 0.65cm; }
  .blk-ul li { margin-bottom: 0.12cm; }
  .callout-card { background: #F8FAFC; border: 1px solid #CBD5E1; border-left: 4px solid ${accent}; border-radius: 4px; padding: 0.35cm 0.45cm; margin: 0.35cm 0; break-inside: avoid; page-break-inside: avoid; }
  .callout-title { font-weight: 700; margin-bottom: 0.12cm; font-size: 10.5pt; }
  .dialogue { margin: 0.25cm 0; break-inside: avoid; }
  .speaker { font-weight: 700; color: ${accent}; font-size: 10.5pt; }
  .speaker span { font-weight: 400; font-style: italic; color: #64748B; }
  .table-wrap { margin: 0.38cm 0; }
  .table-title { font-weight: 700; color: ${accent}; margin-bottom: 0.14cm; font-size: 10.5pt; break-after: avoid; page-break-after: avoid; }
  .pro-table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 9.8pt; }
  .pro-table thead { display: table-header-group; }
  .pro-table tr { break-inside: avoid; page-break-inside: avoid; }
  .pro-table th { background: ${accent}; color: #FFFFFF; font-weight: 700; text-align: left; padding: 6px 8px; border: 1px solid ${accent}; word-wrap: break-word; }
  .pro-table td { padding: 6px 8px; border: 1px solid #CBD5E1; vertical-align: top; word-wrap: break-word; }
  .pro-table tbody tr:nth-child(even) { background: #F8FAFC; }
  .pro-table td.num { text-align: right; font-variant-numeric: tabular-nums; }
  .locked-figure { display: flex; flex-direction: column; margin: 0.42cm 0; break-inside: avoid; page-break-inside: avoid; }
  .locked-figure figcaption { margin-top: 0.18cm; font-size: 9.5pt; font-style: italic; color: #475569; text-align: center; }
  .sig-block { margin-top: 0.8cm; break-inside: avoid; page-break-inside: avoid; }
  .sig-place { text-align: center; font-style: italic; color: #64748B; margin-bottom: 0.45cm; }
  .sig-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 1cm; text-align: center; }
  .sig-role { font-size: 9.5pt; color: #64748B; margin-bottom: 0.8cm; }
  .sig-name { font-weight: 700; color: #0F172A; border-top: 1px solid #CBD5E1; padding-top: 0.18cm; display: inline-block; min-width: 4.5cm; }
</style>
</head>
<body>
  ${coverHtml}
  ${blocksHtml(doc.sections || [])}
</body>
</html>`;
}
