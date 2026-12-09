/**
 * Defensive client-side HTML / SVG / text sanitization utilities.
 * Uses the browser's native DOMParser so untrusted markup is parsed into an inert
 * document, walked node-by-node against a strict allowlist, and serialized safely.
 */

const BLOCKED_TAGS = new Set([
  'script',
  'style',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'applet',
  'form',
  'input',
  'button',
  'textarea',
  'select',
  'option',
  'base',
  'meta',
  'link',
  'noscript',
  'template',
  'portal',
  'foreignobject',
  'animate',
  'animatemotion',
  'animatetransform',
  'set',
  'handler',
  'listener',
]);

const ALLOWED_HTML_TAGS = new Set([
  'a', 'abbr', 'b', 'blockquote', 'br', 'caption', 'cite', 'code', 'col', 'colgroup',
  'dd', 'del', 'details', 'dfn', 'div', 'dl', 'dt', 'em', 'figcaption', 'figure',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'img', 'ins', 'kbd', 'li', 'mark',
  'ol', 'p', 'pre', 'q', 's', 'samp', 'section', 'small', 'span', 'strong', 'sub',
  'summary', 'sup', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'time', 'tr',
  'u', 'ul', 'var', 'wbr',
  // KaTeX / MathML safe rendering tags
  'math', 'semantics', 'mrow', 'mi', 'mn', 'mo', 'msup', 'msub', 'msubsup', 'mfrac',
  'msqrt', 'mroot', 'mover', 'munder', 'munderover', 'mtable', 'mtr', 'mtd', 'mtext',
  'mspace', 'mpadded', 'mstyle', 'menclose', 'annotation', 'svg', 'path', 'line', 'rect',
]);

const ALLOWED_HTML_ATTRS = new Set([
  'class', 'id', 'title', 'alt', 'src', 'href', 'target', 'rel', 'width', 'height',
  'colspan', 'rowspan', 'scope', 'dir', 'lang', 'role', 'tabindex',
  'xmlns', 'viewbox', 'preserveaspectratio', 'd', 'fill', 'stroke', 'stroke-width',
  'x', 'y', 'x1', 'y1', 'x2', 'y2', 'rx', 'ry', 'mathvariant', 'stretchy', 'fence',
  'separator', 'accent', 'lspace', 'rspace', 'linethickness', 'columnalign', 'encoding',
  'style',
]);

const ALLOWED_SVG_TAGS = new Set([
  'svg', 'g', 'defs', 'symbol', 'use', 'title', 'desc',
  'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon',
  'text', 'tspan', 'textpath', 'lineargradient', 'radialgradient', 'stop',
  'clippath', 'mask', 'pattern', 'marker', 'filter', 'fegaussianblur', 'feoffset',
  'fedropshadow', 'feblend', 'fecolormatrix', 'femerge', 'femergenode', 'image',
]);

const ALLOWED_SVG_ATTRS = new Set([
  'id', 'class', 'xmlns', 'xmlns:xlink', 'version', 'viewbox', 'preserveaspectratio',
  'width', 'height', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry',
  'dx', 'dy', 'd', 'points', 'fill', 'fill-opacity', 'fill-rule', 'stroke',
  'stroke-width', 'stroke-opacity', 'stroke-linecap', 'stroke-linejoin',
  'stroke-dasharray', 'stroke-dashoffset', 'opacity', 'transform', 'style',
  'font-family', 'font-size', 'font-weight', 'font-style', 'text-anchor',
  'dominant-baseline', 'alignment-baseline', 'letter-spacing', 'word-spacing',
  'offset', 'stop-color', 'stop-opacity', 'gradientunits', 'gradienttransform',
  'spreadmethod', 'clip-path', 'clip-rule', 'mask', 'filter', 'marker-start',
  'marker-mid', 'marker-end', 'markerwidth', 'markerheight', 'refx', 'refy',
  'orient', 'markerunits', 'patternunits', 'patterntransform', 'stddeviation',
  'in', 'in2', 'result', 'mode', 'values', 'type', 'flood-color', 'flood-opacity',
  'href', 'xlink:href', 'role', 'aria-label', 'aria-hidden',
]);

const SAFE_URL_PROTOCOLS = /^(?:https?:|mailto:|tel:|#|\/(?!\/))/i;
const SAFE_IMG_DATA_URL = /^data:image\/(?:png|jpeg|jpg|gif|webp);base64,[a-z0-9+/=\s]+$/i;

function isSafeUrl(raw: string, allowImageData = false): boolean {
  const cleaned = raw.replace(/[\u0000-\u001F\u007F\s]+/g, '').trim();
  if (!cleaned) return false;
  if (/^(?:javascript|vbscript|file):/i.test(cleaned)) return false;
  if (/^data:/i.test(cleaned)) {
    return allowImageData && SAFE_IMG_DATA_URL.test(cleaned);
  }
  return SAFE_URL_PROTOCOLS.test(cleaned);
}

function sanitizeInlineStyle(raw: string): string {
  if (!raw) return '';
  // Reject CSS expression(), url(javascript:...), @import, or behavior
  if (/expression\s*\(|javascript\s*:|vbscript\s*:|@import|behavior\s*:|-moz-binding/i.test(raw)) {
    return '';
  }
  // Also reject any url(...) pointing to remote or data scripts
  const safeParts: string[] = [];
  for (const decl of raw.split(';')) {
    const idx = decl.indexOf(':');
    if (idx <= 0) continue;
    const prop = decl.slice(0, idx).trim().toLowerCase();
    const val = decl.slice(idx + 1).trim();
    if (!prop || !val) continue;
    if (/url\s*\(/i.test(val)) continue;
    if (!/^[a-z-]+$/.test(prop)) continue;
    safeParts.push(`${prop}: ${val}`);
  }
  return safeParts.join('; ');
}

function sanitizeNodeTree(
  root: Node,
  allowedTags: Set<string>,
  allowedAttrs: Set<string>,
  isSvgMode: boolean
): void {
  const children = Array.from(root.childNodes);
  for (const child of children) {
    if (child.nodeType === Node.COMMENT_NODE) {
      root.removeChild(child);
      continue;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) {
      continue;
    }

    const el = child as Element;
    const tag = el.tagName.toLowerCase();

    if (BLOCKED_TAGS.has(tag)) {
      root.removeChild(el);
      continue;
    }

    if (!allowedTags.has(tag)) {
      // Unwrap unknown non-dangerous wrapper tags in HTML mode; drop in SVG mode
      if (isSvgMode) {
        root.removeChild(el);
      } else {
        sanitizeNodeTree(el, allowedTags, allowedAttrs, isSvgMode);
        while (el.firstChild) {
          root.insertBefore(el.firstChild, el);
        }
        root.removeChild(el);
      }
      continue;
    }

    // Filter attributes
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      const val = attr.value;

      // Strip all inline event handlers (onclick, onload, onerror, ...)
      if (name.startsWith('on')) {
        el.removeAttribute(attr.name);
        continue;
      }

      const isAllowedAriaOrData =
        name.startsWith('aria-') ||
        (name.startsWith('data-') && /^data-[a-z0-9_-]+$/.test(name));

      if (!allowedAttrs.has(name) && !isAllowedAriaOrData) {
        el.removeAttribute(attr.name);
        continue;
      }

      if (name === 'style') {
        const safeStyle = sanitizeInlineStyle(val);
        if (safeStyle) {
          el.setAttribute('style', safeStyle);
        } else {
          el.removeAttribute('style');
        }
        continue;
      }

      if (name === 'href' || name === 'xlink:href' || name === 'src') {
        const allowImgData = tag === 'img' || (isSvgMode && tag === 'image');
        // For SVG <use href="#id">, allow internal fragment references only
        if (isSvgMode && tag === 'use') {
          if (!/^#[a-zA-Z0-9_-]+$/.test(val.trim())) {
            el.removeAttribute(attr.name);
          }
          continue;
        }
        if (!isSafeUrl(val, allowImgData)) {
          el.removeAttribute(attr.name);
          continue;
        }
      }
    }

    // Harden external links against tabnabbing
    if (tag === 'a') {
      const target = (el.getAttribute('target') || '').toLowerCase();
      if (target === '_blank') {
        el.setAttribute('rel', 'noopener noreferrer');
      }
    }

    sanitizeNodeTree(el, allowedTags, allowedAttrs, isSvgMode);
  }
}

export function escapeHtmlText(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function stripHtmlToText(raw: string): string {
  if (!raw) return '';
  if (typeof DOMParser === 'undefined') {
    return String(raw).replace(/<[^>]*>/g, '');
  }
  const doc = new DOMParser().parseFromString(String(raw), 'text/html');
  return doc.body.textContent || '';
}

export function sanitizeHtml(rawHtml: string): string {
  if (!rawHtml) return '';
  if (typeof DOMParser === 'undefined') {
    return escapeHtmlText(rawHtml);
  }
  const doc = new DOMParser().parseFromString(String(rawHtml), 'text/html');
  sanitizeNodeTree(doc.body, ALLOWED_HTML_TAGS, ALLOWED_HTML_ATTRS, false);
  return doc.body.innerHTML;
}

export function sanitizeSvg(rawSvg: string): string {
  if (!rawSvg) return '';
  if (typeof DOMParser === 'undefined') {
    return '';
  }
  const doc = new DOMParser().parseFromString(String(rawSvg), 'text/html');
  const svgEl = doc.body.querySelector('svg');
  if (!svgEl) return '';
  sanitizeNodeTree(svgEl, ALLOWED_SVG_TAGS, ALLOWED_SVG_ATTRS, true);
  // Also sanitize attributes on the root <svg> itself
  for (const attr of Array.from(svgEl.attributes)) {
    const name = attr.name.toLowerCase();
    if (name.startsWith('on') || (!ALLOWED_SVG_ATTRS.has(name) && !name.startsWith('aria-'))) {
      svgEl.removeAttribute(attr.name);
    } else if (name === 'style') {
      const safeStyle = sanitizeInlineStyle(attr.value);
      if (safeStyle) svgEl.setAttribute('style', safeStyle);
      else svgEl.removeAttribute('style');
    }
  }
  return svgEl.outerHTML;
}
