const fs = require('fs');
const path = require('path');

/**
 * Patch idempotent de html2canvas 1.4.1 pour support natif à 100 % de Tailwind CSS v4 :
 * - oklch(...), oklab(...), lab(...), lch(...), hwb(...), color(display-p3 ...)
 * - color-mix(in oklab, oklch(...) 60%, transparent) imbriqué récursivement
 * - Résolution RGBA exacte via un unique canvas 1x1 mis en cache (corrige le bug où
 *   ctx.fillStyle renvoie '#rrggbb' hex au lieu de 'rgb(...)', rendant toutes les
 *   couleurs opaques invisibles / transparentes !)
 * - Support des gradients CSS Color 4 : linear-gradient(to right in oklab, ...)
 */
const targetFiles = [
  path.join(__dirname, 'node_modules', 'html2canvas', 'dist', 'html2canvas.esm.js'),
  path.join(__dirname, 'node_modules', 'html2canvas', 'dist', 'html2canvas.js'),
  path.join(__dirname, 'node_modules', 'html2canvas', 'dist', 'lib', 'css', 'types', 'color.js'),
  path.join(__dirname, 'node_modules', 'html2canvas', 'dist', 'lib', 'css', 'types', 'angle.js'),
  path.join(__dirname, 'node_modules', 'html2canvas', 'dist', 'lib', 'css', 'types', 'functions', 'linear-gradient.js'),
  path.join(__dirname, 'node_modules', 'html2canvas', 'dist', 'lib', 'render', 'font-metrics.js'),
];

const COLOR_PATCH_MARKER = '/* STUDYCLOUD_H2C_V2_COLOR */';
const FONT_METRICS_MARKER = '/* STUDYCLOUD_H2C_V3_FONT_METRICS */';

const colorFallbackBlock = `if (typeof colorFunction === 'undefined') { ${COLOR_PATCH_MARKER}
                try {
                    if (typeof document !== 'undefined') {
                        var __g = typeof globalThis !== 'undefined' ? globalThis : window;
                        if (!__g.__scH2cColorCtx) {
                            var __cv = document.createElement('canvas');
                            __cv.width = 1;
                            __cv.height = 1;
                            __g.__scH2cColorCtx = __cv.getContext('2d', { willReadFrequently: true });
                            __g.__scH2cColorCache = new Map();
                        }
                        var __ser = function(toks) {
                            if (!toks || !toks.length) return '';
                            var out = '';
                            for (var __i = 0; __i < toks.length; __i++) {
                                var t = toks[__i];
                                if (!t) continue;
                                if (t.type === 31) out += ' ';
                                else if (t.type === 4) out += ', ';
                                else if (t.type === 5) out += '#' + t.value;
                                else if (t.type === 6) out += t.value;
                                else if (t.type === 15) out += String(t.number) + (t.unit || '');
                                else if (t.type === 16) out += String(t.number) + '%';
                                else if (t.type === 17) out += String(t.number);
                                else if (t.type === 18) out += t.name + '(' + __ser(t.values) + ')';
                                else if (t.type === 20) out += t.value;
                                else if (t.value !== undefined) out += String(t.value);
                                else if (t.number !== undefined) out += String(t.number);
                            }
                            return out;
                        };
                        var __cssColor = value.name + '(' + __ser(value.values) + ')';
                        var __cached = __g.__scH2cColorCache.get(__cssColor);
                        if (__cached !== undefined) return __cached;
                        var __ctx = __g.__scH2cColorCtx;
                        var __packFn = typeof pack === 'function' ? pack : (typeof exports !== 'undefined' && exports && exports.pack ? exports.pack : null);
                        if (__ctx && __packFn) {
                            __ctx.clearRect(0, 0, 1, 1);
                            __ctx.fillStyle = 'rgba(0, 0, 0, 0)';
                            __ctx.fillStyle = __cssColor;
                            __ctx.fillRect(0, 0, 1, 1);
                            var __px = __ctx.getImageData(0, 0, 1, 1).data;
                            var __packed = __packFn(__px[0], __px[1], __px[2], __px[3] / 255);
                            if (__g.__scH2cColorCache.size > 1500) __g.__scH2cColorCache.clear();
                            __g.__scH2cColorCache.set(__cssColor, __packed);
                            return __packed;
                        }
                    }
                } catch(e) {}
                return 0;
            }`;

// Match BOTH original html2canvas throw block AND previously patched v1 block
const origColorPattern = /if\s*\(\s*typeof\s+colorFunction\s*===\s*'undefined'\s*\)\s*\{[\s\S]*?throw\s+new\s+Error\([^\)]*unsupported color function[^\)]*\);\s*\}/g;
const v1ColorPattern = /if\s*\(\s*typeof\s+colorFunction\s*===\s*'undefined'\s*\)\s*\{\s*try\s*\{\s*if\s*\(\s*typeof\s+document\s*!==\s*'undefined'\s*\)\s*\{\s*var\s+c\s*=\s*document\.createElement\('canvas'\);[\s\S]*?return\s+0;\s*\}/g;
const v2ColorPattern = /if\s*\(\s*typeof\s+colorFunction\s*===\s*'undefined'\s*\)\s*\{\s*\/\*\s*STUDYCLOUD_H2C_V2_COLOR\s*\*\/[\s\S]*?return\s+0;\s*\}/g;

// Patch parseNamedSide to strip CSS Color 4 "in oklab" / "in oklch" / "in srgb" suffixes
const namedSidePattern = /var\s+sideOrCorner\s*=\s*tokens\s*\.filter\(isIdentToken\)\s*\.map\(function\s*\(ident\)\s*\{\s*return\s+ident\.value;\s*\}\)\s*\.join\(' '\);/g;
const namedSideReplacement = `var sideOrCorner = tokens
        .filter(isIdentToken)
        .map(function (ident) { return ident.value; })
        .join(' ')
        .replace(/\\s+in\\s+.*$/, '')
        .trim();`;

// Patch linearGradient to skip standalone "in oklab" / "in oklch" first argument
const linearGradFirstTokenPattern = /if\s*\(\s*firstToken\.type\s*===\s*20\s*(?:\/\*[^*]*\*\/\s*)?&&\s*firstToken\.value\s*===\s*'to'\s*\)\s*\{\s*angle(?:\$1)?\s*=\s*parseNamedSide\(arg\);\s*return;\s*\}/g;
const linearGradReplacement = `if (firstToken.type === 20 /* IDENT_TOKEN */ && firstToken.value === 'in') {
                return;
            }
            if (firstToken.type === 20 /* IDENT_TOKEN */ && firstToken.value === 'to') {
                angle$1 = parseNamedSide(arg);
                return;
            }`;

// Patch FontMetrics.parseMetrics to defeat Tailwind v4 Preflight (`img { display: block }` + `html { line-height: 1.5 }`)
// Without `img.style.display = 'inline'`, html2canvas shifts ALL text (including KaTeX numerators/denominators)
// downward by 8-12px so fraction bars slice straight through the middle of numerators!
const fontMetricsPattern = /FontMetrics\.prototype\.parseMetrics\s*=\s*function\s*\(fontFamily,\s*fontSize\)\s*\{[\s\S]*?img\.src\s*=\s*([A-Za-z0-9_$.]+);[\s\S]*?return\s*\{\s*baseline:\s*baseline,\s*middle:\s*middle\s*\};\s*\};/g;
const buildFontMetricsReplacement = (smallImgIdent) => `FontMetrics.prototype.parseMetrics = function (fontFamily, fontSize) { ${FONT_METRICS_MARKER}
        var container = this._document.createElement('div');
        var img = this._document.createElement('img');
        var span = this._document.createElement('span');
        var body = this._document.body;
        container.style.cssText = 'position:fixed;top:-9999px;left:-9999px;visibility:hidden;margin:0;padding:0;border:0;white-space:nowrap;line-height:normal;display:block;pointer-events:none;';
        container.style.fontFamily = fontFamily;
        container.style.fontSize = fontSize;
        body.appendChild(container);
        img.src = ${smallImgIdent};
        img.width = 1;
        img.height = 1;
        img.style.cssText = 'display:inline !important;width:1px !important;height:1px !important;max-width:none !important;min-width:0 !important;min-height:0 !important;margin:0 !important;padding:0 !important;border:0 !important;vertical-align:baseline !important;';
        span.style.cssText = 'display:inline !important;margin:0 !important;padding:0 !important;border:0 !important;line-height:normal !important;';
        span.style.fontFamily = fontFamily;
        span.style.fontSize = fontSize;
        var textNode = this._document.createTextNode(SAMPLE_TEXT);
        span.appendChild(textNode);
        container.appendChild(span);
        container.appendChild(img);
        var baseline = 0;
        try {
            var range = this._document.createRange();
            range.selectNodeContents(textNode);
            var textRect = range.getBoundingClientRect();
            var spanRect = span.getBoundingClientRect();
            var imgRect = img.getBoundingClientRect();
            var refTop = textRect && textRect.height > 0 ? textRect.top : spanRect.top;
            if (imgRect && imgRect.height > 0 && isFinite(refTop)) {
                baseline = imgRect.bottom - refTop;
            }
        } catch (e) {}
        if (!(baseline > 0 && baseline < 500)) {
            baseline = img.offsetTop - span.offsetTop + 1;
        }
        var middle = baseline * 0.65;
        try {
            img.style.setProperty('vertical-align', 'middle', 'important');
            var spanRect2 = span.getBoundingClientRect();
            var imgMidRect = img.getBoundingClientRect();
            if (imgMidRect && spanRect2 && imgMidRect.bottom > spanRect2.top) {
                middle = imgMidRect.bottom - spanRect2.top;
            }
        } catch (e) {}
        body.removeChild(container);
        return { baseline: baseline, middle: middle };
    };`;

for (const filePath of targetFiles) {
  if (!fs.existsSync(filePath)) continue;
  let content = fs.readFileSync(filePath, 'utf8');
  let changed = false;

  v2ColorPattern.lastIndex = 0;
  v1ColorPattern.lastIndex = 0;
  origColorPattern.lastIndex = 0;
  namedSidePattern.lastIndex = 0;
  linearGradFirstTokenPattern.lastIndex = 0;
  fontMetricsPattern.lastIndex = 0;

  if (v2ColorPattern.test(content)) {
    content = content.replace(v2ColorPattern, colorFallbackBlock);
    changed = true;
  } else if (v1ColorPattern.test(content)) {
    content = content.replace(v1ColorPattern, colorFallbackBlock);
    changed = true;
  } else if (origColorPattern.test(content)) {
    content = content.replace(origColorPattern, colorFallbackBlock);
    changed = true;
  }

  if (namedSidePattern.test(content)) {
    content = content.replace(namedSidePattern, namedSideReplacement);
    changed = true;
  }

  if (content.includes('var angle$1 = deg(180);') && !content.includes("firstToken.value === 'in'")) {
    const updated = content.replace(linearGradFirstTokenPattern, linearGradReplacement);
    if (updated !== content) {
      content = updated;
      changed = true;
    }
  } else if (content.includes('var angle = deg(180);') && !content.includes("firstToken.value === 'in'")) {
    const updated = content.replace(
      linearGradFirstTokenPattern,
      linearGradReplacement.replace('angle$1', 'angle')
    );
    if (updated !== content) {
      content = updated;
      changed = true;
    }
  }

  if (fontMetricsPattern.test(content)) {
    content = content.replace(fontMetricsPattern, (_m, smallImgIdent) => buildFontMetricsReplacement(smallImgIdent));
    changed = true;
  }

  if (changed) {
    fs.writeFileSync(filePath, content, 'utf8');
    console.log('[patch-html2canvas] Patched v3 (Tailwind Color 4/5 + FontMetrics baseline):', filePath);
  } else {
    console.log('[patch-html2canvas] Up to date or not applicable:', filePath);
  }
}
