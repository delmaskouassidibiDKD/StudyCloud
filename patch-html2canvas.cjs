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
];

const COLOR_PATCH_MARKER = '/* STUDYCLOUD_H2C_V2_COLOR */';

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

for (const filePath of targetFiles) {
  if (!fs.existsSync(filePath)) continue;
  let content = fs.readFileSync(filePath, 'utf8');
  let changed = false;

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

  if (changed) {
    fs.writeFileSync(filePath, content, 'utf8');
    console.log('[patch-html2canvas] Patched v2 Tailwind Color 4/5:', filePath);
  } else {
    console.log('[patch-html2canvas] Up to date or not applicable:', filePath);
  }
}
