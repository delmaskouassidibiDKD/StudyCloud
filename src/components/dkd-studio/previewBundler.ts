/**
 * ============================================================================
 * DKD STUDIO — MOTEUR DE COMPILATION & APERÇU TEMPS RÉEL (WEB / REACT / TAILWIND)
 * ============================================================================
 * Produit un document HTML autonome exécutable aussi bien :
 *  - dans l'iframe de prévisualisation temps réel (avec pont Console/Erreurs)
 *  - qu'en publication publique 1 clic sur Cloudflare R2 (sans pont interne)
 * ============================================================================
 */

export interface BundlePreviewOptions {
  files: Record<string, string>;
  projectName?: string;
  includeConsoleBridge?: boolean;
}

function escapeScriptClose(str: string): string {
  return str.replace(/<\/script>/gi, '<\\/script>');
}

function isReactProject(files: Record<string, string>): boolean {
  const keys = Object.keys(files);
  return keys.some((k) =>
    /^(src\/)?(App|main|index)\.(tsx|jsx)$/i.test(k) ||
    /\.tsx$/i.test(k) ||
    /\.jsx$/i.test(k)
  );
}

function isPythonOnlyProject(files: Record<string, string>): boolean {
  const keys = Object.keys(files);
  const hasPy = keys.some((k) => k.endsWith('.py'));
  const hasWeb = keys.some((k) =>
    /\.(html|tsx|jsx)$/i.test(k) || k === 'index.html' || k === 'src/App.tsx'
  );
  return hasPy && !hasWeb;
}

function buildConsoleBridgeScript(): string {
  return `<script>
(function() {
  function serializeArg(arg) {
    if (typeof arg === 'string') return arg;
    if (arg instanceof Error) return arg.stack || arg.message || String(arg);
    try { return JSON.stringify(arg, null, 2); } catch (e) { return String(arg); }
  }
  function send(level, args, source) {
    try {
      var text = Array.prototype.map.call(args, serializeArg).join(' ');
      window.parent.postMessage({
        type: 'DKD_PREVIEW_CONSOLE',
        level: level,
        text: text.slice(0, 4000),
        source: source || 'preview'
      }, '*');
    } catch (e) {}
  }
  ['log', 'info', 'warn', 'error'].forEach(function(lvl) {
    var orig = console[lvl];
    console[lvl] = function() {
      send(lvl, arguments, 'console');
      if (orig) orig.apply(console, arguments);
    };
  });
  window.addEventListener('error', function(e) {
    var msg = (e && e.message) ? e.message : 'Erreur JavaScript';
    if (String(msg).indexOf('ResizeObserver loop') !== -1) return;
    if (e && e.lineno) msg += ' (ligne ' + e.lineno + ')';
    send('error', [msg], 'runtime');
  });
  window.addEventListener('unhandledrejection', function(e) {
    var reason = e && e.reason ? (e.reason.stack || e.reason.message || String(e.reason)) : 'Promesse rejetée';
    send('error', ['UnhandledRejection: ' + reason], 'promise');
  });
})();
</script>`;
}

function buildDesignModeBridgeScript(): string {
  return `<script>
(function() {
  if (window.__DKD_DESIGN_BRIDGE__) return;
  window.__DKD_DESIGN_BRIDGE__ = true;
  var designEnabled = false;
  var hoverEl = null;
  var selectedEl = null;
  var overlayBox = null;
  var overlayLabel = null;

  function ensureOverlay() {
    if (overlayBox || !document.body) return;
    overlayBox = document.createElement('div');
    overlayBox.setAttribute('data-dkd-design-overlay', 'true');
    overlayBox.style.cssText =
      'position:fixed;pointer-events:none;z-index:2147483646;border:2px solid #38bdf8;background:rgba(56,189,248,0.10);border-radius:6px;display:none;transition:all 60ms ease;';
    overlayLabel = document.createElement('div');
    overlayLabel.style.cssText =
      'position:absolute;top:-22px;left:0;background:#0284c7;color:#fff;font:600 10px/1.2 ui-monospace,monospace;padding:3px 6px;border-radius:4px;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.25);';
    overlayBox.appendChild(overlayLabel);
    document.body.appendChild(overlayBox);
  }

  function paintOverlay(el) {
    ensureOverlay();
    if (!overlayBox || !overlayLabel) return;
    if (!el || !designEnabled) {
      overlayBox.style.display = 'none';
      return;
    }
    var r = el.getBoundingClientRect();
    overlayBox.style.display = 'block';
    overlayBox.style.top = r.top + 'px';
    overlayBox.style.left = r.left + 'px';
    overlayBox.style.width = r.width + 'px';
    overlayBox.style.height = r.height + 'px';
    overlayLabel.textContent = el.tagName.toLowerCase();
  }

  function getDirectText(el) {
    var t = (el.innerText || el.textContent || '').trim().replace(/\\s+/g, ' ');
    return t.slice(0, 220);
  }

  document.addEventListener('mousemove', function(ev) {
    if (!designEnabled) return;
    var t = ev.target;
    if (!t || !t.closest || t.closest('[data-dkd-design-overlay]')) return;
    hoverEl = t;
    paintOverlay(t);
  }, true);

  document.addEventListener('click', function(ev) {
    if (!designEnabled) return;
    var t = ev.target;
    if (!t || !t.closest || t.closest('[data-dkd-design-overlay]')) return;
    ev.preventDefault();
    ev.stopPropagation();
    selectedEl = t;
    paintOverlay(t);
    var cs = window.getComputedStyle(t);
    try {
      window.parent.postMessage({
        type: 'DKD_DESIGN_ELEMENT_SELECTED',
        element: {
          tagName: t.tagName.toLowerCase(),
          text: getDirectText(t),
          className: typeof t.className === 'string' ? t.className.slice(0, 300) : '',
          color: cs.color,
          backgroundColor: cs.backgroundColor,
          fontSize: cs.fontSize,
          padding: cs.padding,
          borderRadius: cs.borderRadius
        }
      }, '*');
    } catch (e) {}
  }, true);

  window.addEventListener('message', function(ev) {
    var data = ev.data;
    if (!data || typeof data !== 'object') return;
    if (data.type === 'DKD_DESIGN_MODE_SET') {
      designEnabled = Boolean(data.enabled);
      document.documentElement.style.cursor = designEnabled ? 'crosshair' : '';
      if (!designEnabled) {
        hoverEl = null;
        selectedEl = null;
        paintOverlay(null);
      }
    } else if (data.type === 'DKD_DESIGN_LIVE_STYLE' && selectedEl) {
      if (typeof data.text === 'string' && selectedEl.children.length === 0) {
        selectedEl.textContent = data.text;
      }
      if (typeof data.color === 'string' && data.color) selectedEl.style.color = data.color;
      if (typeof data.backgroundColor === 'string' && data.backgroundColor) {
        selectedEl.style.backgroundColor = data.backgroundColor;
      }
      if (typeof data.padding === 'string' && data.padding) selectedEl.style.padding = data.padding;
      if (typeof data.borderRadius === 'string' && data.borderRadius) {
        selectedEl.style.borderRadius = data.borderRadius;
      }
      if (typeof data.fontSize === 'string' && data.fontSize) {
        selectedEl.style.fontSize = data.fontSize;
      }
      paintOverlay(selectedEl);
    } else if (data.type === 'DKD_DESIGN_THEME_TOKENS' && data.tokens) {
      var root = document.documentElement;
      var tk = data.tokens;
      if (tk.bg) root.style.setProperty('--brand-bg', tk.bg);
      if (tk.surface) root.style.setProperty('--brand-surface', tk.surface);
      if (tk.ink) root.style.setProperty('--brand-ink', tk.ink);
      if (tk.muted) root.style.setProperty('--brand-muted', tk.muted);
      if (tk.border) root.style.setProperty('--brand-border', tk.border);
      if (tk.primary) root.style.setProperty('--brand-primary', tk.primary);
      if (tk.primaryFg) root.style.setProperty('--brand-primary-fg', tk.primaryFg);
      if (tk.accent) root.style.setProperty('--brand-accent', tk.accent);
      if (tk.accentFg) root.style.setProperty('--brand-accent-fg', tk.accentFg);
      if (tk.secondary) root.style.setProperty('--brand-secondary', tk.secondary);
      if (tk.displayFont) root.style.setProperty('--font-display', '"' + tk.displayFont + '"');
      if (tk.bodyFont) root.style.setProperty('--font-body', '"' + tk.bodyFont + '"');
    }
  });

  window.addEventListener('scroll', function() {
    if (designEnabled && (selectedEl || hoverEl)) paintOverlay(selectedEl || hoverEl);
  }, true);
})();
</script>`;
}

function buildPythonPlaceholderHtml(projectName: string, files: Record<string, string>): string {
  const pyFiles = Object.keys(files).filter((f) => f.endsWith('.py'));
  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${projectName.replace(/</g, '&lt;')} — Python</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      min-height: 100vh; display: flex; align-items: center; justify-content: center;
      background: radial-gradient(circle at top, #182034 0%, #0b0e17 70%);
      color: #f1f5f9; font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      padding: 24px;
    }
    .card {
      max-width: 460px; width: 100%; background: rgba(15, 23, 42, 0.85);
      border: 1px solid rgba(255,255,255,0.1); border-radius: 20px; padding: 28px; text-align: center;
      box-shadow: 0 24px 60px rgba(0,0,0,0.45);
    }
    .pill {
      display: inline-flex; align-items: center; gap: 6px; padding: 5px 12px; border-radius: 999px;
      background: rgba(56, 189, 248, 0.14); border: 1px solid rgba(56, 189, 248, 0.35);
      color: #7dd3fc; font-size: 12px; font-weight: 700; margin-bottom: 14px;
    }
    h1 { font-size: 20px; margin-bottom: 8px; }
    p { font-size: 13px; color: #94a3b8; line-height: 1.6; }
    .files { margin-top: 16px; display: flex; flex-wrap: wrap; gap: 6px; justify-content: center; }
    .file {
      font-family: ui-monospace, monospace; font-size: 11px; padding: 4px 10px; border-radius: 8px;
      background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.1); color: #e2e8f0;
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="pill">🐍 Python 3 (Pyodide WebAssembly)</div>
    <h1>${projectName.replace(/</g, '&lt;')}</h1>
    <p>Ce projet contient du code Python exécutable directement dans le navigateur. Cliquez sur le bouton vert <strong>Exécuter ▶</strong> dans la barre supérieure pour voir la sortie dans le Terminal.</p>
    <div class="files">${pyFiles.map((f) => `<span class="file">${f.replace(/</g, '&lt;')}</span>`).join('')}</div>
  </div>
</body>
</html>`;
}

function buildHtmlProjectBundle(
  files: Record<string, string>,
  projectName: string,
  includeConsoleBridge: boolean
): string {
  const htmlKey = Object.keys(files).find((k) => /(^|\/)index\.html$/i.test(k))
    || Object.keys(files).find((k) => /\.html$/i.test(k));
  let html = htmlKey ? String(files[htmlKey] || '') : '';

  if (!html.trim()) {
    html = `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${projectName.replace(/</g, '&lt;')}</title></head><body></body></html>`;
  }

  // Résoudre les <link rel="stylesheet" href="..."> locaux
  html = html.replace(
    /<link\b[^>]*rel=["']stylesheet["'][^>]*href=["']([^"']+)["'][^>]*\/?>/gi,
    (fullMatch, href) => {
      if (/^https?:\/\//i.test(href)) return fullMatch;
      const clean = href.replace(/^\.?\//, '');
      const matched = files[clean] ?? files[`src/${clean}`];
      if (matched !== undefined) {
        return `<style data-source="${clean}">\n${matched}\n</style>`;
      }
      return fullMatch;
    }
  );

  // Résoudre les <script src="..."></script> locaux
  html = html.replace(
    /<script\b[^>]*src=["']([^"']+)["'][^>]*><\/script>/gi,
    (fullMatch, src) => {
      if (/^https?:\/\//i.test(src)) return fullMatch;
      const clean = src.replace(/^\.?\//, '');
      const matched = files[clean] ?? files[`src/${clean}`];
      if (matched !== undefined) {
        return `<script data-source="${clean}">\n${escapeScriptClose(matched)}\n</script>`;
      }
      return fullMatch;
    }
  );

  // Injecter les fichiers .css orphelins s'ils n'étaient pas déjà inclus
  const extraCss = Object.entries(files)
    .filter(([k]) => k.endsWith('.css') && !html.includes(`data-source="${k}"`) && !html.includes(k))
    .map(([k, v]) => `<style data-source="${k}">\n${v}\n</style>`)
    .join('\n');

  const bridge = includeConsoleBridge ? `${buildConsoleBridgeScript()}\n${buildDesignModeBridgeScript()}` : '';
  const headInsert = `${bridge}\n${extraCss}`;

  if (/<head[^>]*>/i.test(html)) {
    html = html.replace(/<head[^>]*>/i, (m) => `${m}\n${headInsert}`);
  } else {
    html = `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">${headInsert}</head><body>${html}</body></html>`;
  }

  return html;
}

function buildReactProjectBundle(
  files: Record<string, string>,
  projectName: string,
  includeConsoleBridge: boolean
): string {
  const allCss = Object.entries(files)
    .filter(([k]) => k.endsWith('.css'))
    .map(([, v]) => v)
    .join('\n\n');

  const codeFiles: Record<string, string> = {};
  for (const [k, v] of Object.entries(files)) {
    if (/\.(tsx|ts|jsx|js|json)$/i.test(k)) {
      codeFiles[k.replace(/^\/+/, '')] = v;
    }
  }

  // Identifier le point d'entrée
  const entryCandidates = [
    'src/App.tsx',
    'src/App.jsx',
    'App.tsx',
    'App.jsx',
    'src/index.tsx',
    'src/main.tsx',
  ];
  const entryFile =
    entryCandidates.find((c) => codeFiles[c] !== undefined) ||
    Object.keys(codeFiles).find((k) => /\.(tsx|jsx)$/i.test(k)) ||
    Object.keys(codeFiles)[0] ||
    'src/App.tsx';

  const serializedFiles = escapeScriptClose(JSON.stringify(codeFiles));
  const serializedEntry = JSON.stringify(entryFile);
  const safeTitle = String(projectName || 'DKD Studio App').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const bridge = includeConsoleBridge ? `${buildConsoleBridgeScript()}\n${buildDesignModeBridgeScript()}` : '';

  const hasTailwindDirectives = /@(tailwind|layer|apply)\b/.test(allCss);
  const styleTag = hasTailwindDirectives
    ? `<style type="text/tailwindcss">\n    ${allCss}\n  </style>`
    : `<style>\n    ${allCss}\n  </style>`;

  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle}</title>
  ${bridge}
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@500;600;700;800&family=DM+Sans:wght@400;500;600;700&family=Instrument+Serif:ital@0;1&family=Inter:wght@400;500;600;700;800;900&family=JetBrains+Mono:wght@400;500;600&family=Outfit:wght@400;500;600;700&family=Playfair+Display:ital,wght@0,600;0,700;1,600&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Space+Grotesk:wght@500;600;700&family=Syne:wght@600;700;800&display=swap" rel="stylesheet" />
  <script src="https://cdn.tailwindcss.com"></script>
  <script>
    if (window.tailwind) {
      window.tailwind.config = {
        theme: {
          extend: {
            fontFamily: {
              display: ['var(--font-display)', '"Space Grotesk"', '"Plus Jakarta Sans"', 'system-ui', 'sans-serif'],
              serif: ['"Playfair Display"', '"Instrument Serif"', 'Georgia', 'serif'],
              sans: ['var(--font-body)', '"Plus Jakarta Sans"', '"DM Sans"', 'system-ui', 'sans-serif'],
              mono: ['"JetBrains Mono"', 'monospace']
            },
            colors: {
              brand: {
                bg: 'color-mix(in srgb, var(--brand-bg, #F6F8FC) calc(<alpha-value> * 100%), transparent)',
                surface: 'color-mix(in srgb, var(--brand-surface, #FFFFFF) calc(<alpha-value> * 100%), transparent)',
                surfaceTint: 'color-mix(in srgb, var(--brand-surface-tint, #EFF6FF) calc(<alpha-value> * 100%), transparent)',
                ink: 'color-mix(in srgb, var(--brand-ink, #0F172A) calc(<alpha-value> * 100%), transparent)',
                muted: 'color-mix(in srgb, var(--brand-muted, #475569) calc(<alpha-value> * 100%), transparent)',
                primary: 'color-mix(in srgb, var(--brand-primary, #2563EB) calc(<alpha-value> * 100%), transparent)',
                primaryFg: 'color-mix(in srgb, var(--brand-primary-fg, #FFFFFF) calc(<alpha-value> * 100%), transparent)',
                accent: 'color-mix(in srgb, var(--brand-accent, #0D9488) calc(<alpha-value> * 100%), transparent)',
                accentFg: 'color-mix(in srgb, var(--brand-accent-fg, #FFFFFF) calc(<alpha-value> * 100%), transparent)',
                secondary: 'color-mix(in srgb, var(--brand-secondary, #7C3AED) calc(<alpha-value> * 100%), transparent)',
                secondaryFg: 'color-mix(in srgb, var(--brand-secondary-fg, #FFFFFF) calc(<alpha-value> * 100%), transparent)',
                tertiary: 'color-mix(in srgb, var(--brand-tertiary, #F59E0B) calc(<alpha-value> * 100%), transparent)',
                border: 'color-mix(in srgb, var(--brand-border, #E2E8F0) calc(<alpha-value> * 100%), transparent)'
              },
              chart: {
                1: 'var(--chart-1, #2563EB)',
                2: 'var(--chart-2, #0D9488)',
                3: 'var(--chart-3, #7C3AED)',
                4: 'var(--chart-4, #F59E0B)',
                5: 'var(--chart-5, #EC4899)'
              }
            }
          }
        }
      };
    }
  </script>
  <script crossorigin src="https://unpkg.com/react@18.3.1/umd/react.production.min.js"></script>
  <script crossorigin src="https://unpkg.com/react-dom@18.3.1/umd/react-dom.production.min.js"></script>
  <script src="https://unpkg.com/@babel/standalone@7.26.10/babel.min.js" onerror="var s=document.createElement('script');s.src='https://cdn.jsdelivr.net/npm/@babel/standalone@7.26.10/babel.min.js';document.head.appendChild(s);"></script>
  <script src="https://unpkg.com/lucide@0.469.0/dist/umd/lucide.min.js"></script>
  <style>
    :root {
      --font-display: "Space Grotesk";
      --font-body: "Plus Jakarta Sans";
      --brand-bg: #F6F8FC;
      --brand-surface: #FFFFFF;
      --brand-ink: #0F172A;
      --brand-muted: #475569;
      --brand-primary: #2563EB;
      --brand-primary-fg: #FFFFFF;
      --brand-accent: #0D9488;
      --brand-border: #E2E8F0;
    }
    html, body, #root { min-height: 100%; margin: 0; }
    body { font-family: var(--font-body), 'Inter', 'Plus Jakarta Sans', system-ui, -apple-system, sans-serif; background-color: var(--brand-bg); color: var(--brand-ink); -webkit-font-smoothing: antialiased; }
    .bg-atmosphere {
      background-image:
        radial-gradient(at 14% 8%, color-mix(in srgb, var(--brand-primary) 18%, transparent) 0px, transparent 52%),
        radial-gradient(at 88% 16%, color-mix(in srgb, var(--brand-accent) 16%, transparent) 0px, transparent 48%);
    }
    .glass-surface {
      background-color: color-mix(in srgb, var(--brand-surface) 78%, transparent);
      backdrop-filter: blur(16px);
      -webkit-backdrop-filter: blur(16px);
    }
    .glass-card {
      background-color: color-mix(in srgb, var(--brand-surface) 64%, transparent);
      backdrop-filter: blur(18px);
      -webkit-backdrop-filter: blur(18px);
      border: 1px solid color-mix(in srgb, var(--brand-ink) 12%, transparent);
    }
    @keyframes dkd-marquee {
      0% { transform: translateX(0%); }
      100% { transform: translateX(-50%); }
    }
    .animate-dkd-marquee {
      display: flex;
      width: max-content;
      animation: dkd-marquee var(--marquee-duration, 28s) linear infinite;
    }
    .animate-dkd-marquee:hover { animation-play-state: paused; }
  </style>
  ${styleTag}
</head>
<body>
  <div id="root"></div>
  <script>
  (function() {
    var VFS = ${serializedFiles};
    var ENTRY = ${serializedEntry};

    function showFatalError(title, detail) {
      console.error(title + ': ' + detail);
      var root = document.getElementById('root');
      if (!root) return;
      root.innerHTML = '<div style="min-height:100vh;background:#0b0e17;color:#f8fafc;padding:24px;font-family:Inter,sans-serif;display:flex;align-items:center;justify-content:center;">'
        + '<div style="max-width:560px;width:100%;background:#151925;border:1px solid rgba(244,63,94,0.4);border-radius:16px;padding:20px;">'
        + '<div style="font-size:13px;font-weight:700;color:#fb7185;margin-bottom:8px;">⚠️ ' + String(title).replace(/</g,'&lt;') + '</div>'
        + '<pre style="white-space:pre-wrap;word-break:break-word;font-size:12px;color:#e2e8f0;background:#0c101b;padding:12px;border-radius:10px;overflow:auto;max-height:300px;">' + String(detail).replace(/</g,'&lt;') + '</pre>'
        + '</div></div>';
    }

    function bootPreview() {
    if (!window.React || !window.ReactDOM || !window.Babel) {
      showFatalError('Moteur de prévisualisation indisponible', 'Vérifiez votre connexion Internet pour charger React/Tailwind/Babel.');
      return;
    }

    // Détection automatique Babel 7 vs Babel 8 (Babel 8 a supprimé .isTSX et .allExtensions sur @babel/preset-typescript)
    var babelMajor = parseInt(String(window.Babel.version || '7').split('.')[0], 10) || 7;
    function getBabelOptions(filename) {
      var isTsx = /\\.(tsx|jsx)$/i.test(filename);
      if (babelMajor >= 8) {
        return {
          filename: filename,
          presets: [
            ['typescript', { ignoreExtensions: true }],
            ['react', { runtime: 'classic' }]
          ],
          plugins: ['transform-modules-commonjs']
        };
      }
      return {
        filename: filename,
        presets: [
          ['typescript', { isTSX: isTsx, allExtensions: true }],
          ['react', { runtime: 'classic' }]
        ],
        plugins: ['transform-modules-commonjs']
      };
    }

    // Proxy React automatique pour lucide-react basé sur window.lucide.icons
    var lucideProxy = new Proxy({}, {
      get: function(_target, prop) {
        if (prop === '__esModule') return true;
        if (typeof prop !== 'string') return undefined;
        return function LucideReactShim(props) {
          var p = props || {};
          var size = p.size || 20;
          var color = p.color || 'currentColor';
          var strokeWidth = p.strokeWidth || 2;
          var className = p.className || '';
          var style = p.style;
          var lucideLib = window.lucide && window.lucide.icons ? window.lucide.icons : {};
          var cleanName = prop.replace(/Icon$/, '');
          var iconNode = lucideLib[cleanName] || lucideLib[prop];
          if (!iconNode) {
            return React.createElement('svg', {
              xmlns: 'http://www.w3.org/2000/svg', width: size, height: size, viewBox: '0 0 24 24',
              fill: 'none', stroke: color, strokeWidth: strokeWidth, strokeLinecap: 'round', strokeLinejoin: 'round',
              className: className, style: style
            }, React.createElement('circle', { cx: 12, cy: 12, r: 9 }));
          }
          var children = Array.isArray(iconNode)
            ? iconNode.map(function(entry, idx) {
                if (Array.isArray(entry) && typeof entry[0] === 'string') {
                  return React.createElement(entry[0], Object.assign({ key: idx }, entry[1] || {}));
                }
                return null;
              })
            : null;
          return React.createElement('svg', {
            xmlns: 'http://www.w3.org/2000/svg', width: size, height: size, viewBox: '0 0 24 24',
            fill: 'none', stroke: color, strokeWidth: strokeWidth, strokeLinecap: 'round', strokeLinejoin: 'round',
            className: className, style: style
          }, children);
        };
      }
    });

    // Shim léger pour motion/react ou framer-motion afin d'éviter tout crash
    var motionTagProxy = new Proxy({}, {
      get: function(_t, tag) {
        return React.forwardRef(function MotionShim(props, ref) {
          var clean = {};
          for (var k in props) {
            if (['initial','animate','exit','transition','whileHover','whileTap','whileInView','viewport','layout','layoutId','variants'].indexOf(k) === -1) {
              clean[k] = props[k];
            }
          }
          clean.ref = ref;
          return React.createElement(typeof tag === 'string' ? tag : 'div', clean);
        });
      }
    });
    var motionShimModule = {
      __esModule: true,
      motion: motionTagProxy,
      m: motionTagProxy,
      AnimatePresence: function(props) { return props.children || null; },
      MotionConfig: function(props) { return props.children || null; },
      LayoutGroup: function(props) { return props.children || null; },
      useReducedMotion: function() { return false; },
      useMotionValue: function(init) { return { get: function() { return init; }, set: function() {} }; },
      useSpring: function(val) { return val; },
      useAnimation: function() { return { start: function() { return Promise.resolve(); }, stop: function() {} }; },
      useScroll: function() { return { scrollY: { get: function() { return 0; } }, scrollYProgress: { get: function() { return 0; } } }; },
      useTransform: function() { return 0; },
      useInView: function() { return true; }
    };

    var rechartsProxy = new Proxy({}, {
      get: function(_t, prop) {
        if (prop === '__esModule') return true;
        if (typeof prop !== 'string') return undefined;
        return function RechartsShim(props) {
          if (prop === 'ResponsiveContainer') {
            return React.createElement('div', { style: { width: '100%', minHeight: props.height || 220 } }, props.children || null);
          }
          if (/Chart$/i.test(prop)) {
            return React.createElement('div', {
              style: { width: '100%', minHeight: 180, borderRadius: 12, border: '1px dashed rgba(148,163,184,0.35)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, opacity: 0.75, padding: 16 }
            }, 'Graphique interactif prêt sur le serveur Linux en direct');
          }
          return null;
        };
      }
    });

    // Shims utilitaires courants (clsx, tailwind-merge)
    function clsxShim() {
      var out = [];
      for (var i = 0; i < arguments.length; i++) {
        var arg = arguments[i];
        if (!arg) continue;
        if (typeof arg === 'string' || typeof arg === 'number') out.push(String(arg));
        else if (Array.isArray(arg)) out.push(clsxShim.apply(null, arg));
        else if (typeof arg === 'object') {
          for (var k in arg) { if (arg[k]) out.push(k); }
        }
      }
      return out.join(' ');
    }
    var clsxModule = { __esModule: true, default: clsxShim, clsx: clsxShim };
    var twMergeModule = { __esModule: true, twMerge: clsxShim, default: clsxShim };

    var moduleCache = {};

    function normalizePath(basePath, relPath) {
      var baseParts = basePath.split('/').slice(0, -1);
      var relParts = relPath.split('/');
      for (var i = 0; i < relParts.length; i++) {
        var part = relParts[i];
        if (!part || part === '.') continue;
        if (part === '..') baseParts.pop();
        else baseParts.push(part);
      }
      return baseParts.join('/');
    }

    function resolveVirtualFile(specifier, fromPath) {
      var rawSpec = String(specifier || '').trim();
      if (rawSpec.startsWith('@/')) {
        rawSpec = 'src/' + rawSpec.slice(2);
      }
      var candidates = [];
      if (fromPath && rawSpec.startsWith('.')) {
        candidates.push(normalizePath(fromPath, rawSpec));
      }
      candidates.push(rawSpec.replace(/^\\.\\/+/, '').replace(/^\\/+/, ''));

      for (var c = 0; c < candidates.length; c++) {
        var base = candidates[c];
        if (!base) continue;
        var tries = [
          base,
          base + '.tsx',
          base + '.ts',
          base + '.jsx',
          base + '.js',
          base + '.json',
          base + '/index.tsx',
          base + '/index.ts',
          base + '/index.jsx',
          base + '/index.js'
        ];
        for (var i = 0; i < tries.length; i++) {
          if (Object.prototype.hasOwnProperty.call(VFS, tries[i])) {
            return tries[i];
          }
        }
      }
      return null;
    }

    function requireModule(specifier, fromPath) {
      if (specifier === 'react') return window.React;
      if (specifier === 'react-dom') return window.ReactDOM;
      if (specifier === 'react-dom/client') return window.ReactDOM;
      if (specifier === 'lucide-react') return lucideProxy;
      if (specifier === 'framer-motion' || specifier === 'motion/react') return motionShimModule;
      if (specifier === 'recharts') return rechartsProxy;
      if (specifier === 'clsx') return clsxModule;
      if (specifier === 'tailwind-merge') return twMergeModule;
      if (/\\.css$/i.test(specifier)) return {};

      var resolved = resolveVirtualFile(specifier, fromPath || '');
      if (!resolved) {
        throw new Error('Module introuvable : "' + specifier + '"' + (fromPath ? ' (depuis ' + fromPath + ')' : ''));
      }
      if (moduleCache[resolved]) return moduleCache[resolved].exports;

      var source = VFS[resolved];
      var mod = { exports: {} };
      moduleCache[resolved] = mod;

      if (/\\.json$/i.test(resolved)) {
        mod.exports = JSON.parse(source || '{}');
        return mod.exports;
      }

      var compiled = window.Babel.transform(source, getBabelOptions(resolved)).code;

      var localRequire = function(reqSpec) { return requireModule(reqSpec, resolved); };
      var fn = new Function('require', 'module', 'exports', 'React', 'ReactDOM', compiled);
      fn(localRequire, mod, mod.exports, window.React, window.ReactDOM);

      // Parité Phase 8 : si un ancien projet importe GlassCard / AmbientGlow depuis @/components/ui, injecter un fallback propre
      if (/^src\\/components\\/ui(\\/index)?\\.(tsx|ts|jsx|js)$/i.test(resolved) && mod.exports && typeof mod.exports === 'object') {
        if (!mod.exports.GlassCard) {
          mod.exports.GlassCard = function FallbackGlassCard(props) {
            var p = props || {};
            var variant = p.variant || 'auto';
            var variantCls = variant === 'dark-overlay'
              ? 'bg-slate-950/60 backdrop-blur-xl border border-white/15 text-white shadow-2xl'
              : variant === 'light-overlay'
              ? 'bg-white/75 backdrop-blur-xl border border-white/60 text-slate-900 shadow-xl'
              : 'glass-card text-brand-ink shadow-xl';
            var rest = Object.assign({}, p);
            delete rest.variant;
            rest.className = ('rounded-2xl p-6 transition-all duration-200 ' + variantCls + ' ' + (p.className || '')).trim();
            return React.createElement('div', rest, p.children);
          };
        }
        if (!mod.exports.AmbientGlow) {
          mod.exports.AmbientGlow = function FallbackAmbientGlow(props) {
            var p = props || {};
            var pos = p.position === 'top-left' ? '-top-24 -left-24'
              : p.position === 'center' ? 'top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2'
              : p.position === 'bottom' ? '-bottom-28 left-1/2 -translate-x-1/2'
              : '-top-24 -right-24';
            var bg = p.color === 'accent' ? 'var(--brand-accent)' : 'var(--brand-primary)';
            return React.createElement('div', {
              'aria-hidden': 'true',
              className: ('pointer-events-none absolute h-80 w-80 rounded-full blur-3xl opacity-20 ' + pos + ' ' + (p.className || '')).trim(),
              style: { background: 'radial-gradient(circle, ' + bg + ' 0%, transparent 70%)' }
            });
          };
        }
      }
      return mod.exports;
    }

    class PreviewErrorBoundary extends React.Component {
      constructor(props) {
        super(props);
        this.state = { error: null };
      }
      static getDerivedStateFromError(error) {
        return { error: error };
      }
      componentDidCatch(error) {
        console.error('Erreur React:', error && (error.stack || error.message) || String(error));
      }
      render() {
        if (this.state.error) {
          var msgStr = String(this.state.error.message || this.state.error);
          var stackStr = String(this.state.error.stack || '').slice(0, 600);
          var fullErr = stackStr ? ('Erreur React: ' + msgStr + '\\n' + stackStr) : ('Erreur React: ' + msgStr);
          var showAutofix = ${includeConsoleBridge ? 'Boolean(window.parent && window.parent !== window)' : 'false'};
          return React.createElement('div', {
            style: { minHeight: '100vh', background: '#0b0e17', color: '#f8fafc', padding: '24px', display: 'flex', alignItems: 'center', justifyContent: 'center' }
          }, React.createElement('div', {
            style: { maxWidth: '520px', width: '100%', background: '#151925', border: '1px solid rgba(244,63,94,0.4)', borderRadius: '16px', padding: '20px' }
          },
            React.createElement('div', { style: { fontSize: '13px', fontWeight: 700, color: '#fb7185', marginBottom: '8px' } }, 'Erreur d’exécution React'),
            React.createElement('pre', { style: { whiteSpace: 'pre-wrap', fontSize: '12px', color: '#e2e8f0', background: '#0c101b', padding: '12px', borderRadius: '10px', overflow: 'auto', marginBottom: '12px' } }, msgStr),
            showAutofix ? React.createElement('button', {
              type: 'button',
              onClick: function() { try { window.parent.postMessage({ type: 'DKD_PREVIEW_AUTOFIX', error: fullErr }, '*'); } catch(e) {} },
              style: { padding: '8px 14px', borderRadius: '10px', background: '#2563eb', color: '#ffffff', fontSize: '12px', fontWeight: 600, border: 'none', cursor: 'pointer' }
            }, 'Corriger avec Agent Delmas') : null
          ));
        }
        return this.props.children;
      }
    }

    try {
      var entryMod = requireModule(ENTRY, '');
      var RootComponent = entryMod.default || entryMod.App || Object.values(entryMod).find(function(v) { return typeof v === 'function'; });
      if (!RootComponent) {
        // Si le point d'entrée a monté lui-même via createRoot
        return;
      }
      var container = document.getElementById('root');
      var root = ReactDOM.createRoot(container);
      root.render(React.createElement(PreviewErrorBoundary, null, React.createElement(RootComponent)));
    } catch (err) {
      showFatalError('Erreur de compilation / exécution', (err && (err.stack || err.message)) || String(err));
    }
    }

    var bootAttempts = 0;
    function waitAndBoot() {
      if (window.React && window.ReactDOM && window.Babel) {
        bootPreview();
        return;
      }
      bootAttempts++;
      if (bootAttempts < 35) {
        setTimeout(waitAndBoot, 120);
      } else {
        bootPreview();
      }
    }
    waitAndBoot();
  })();
  </script>
</body>
</html>`;
}

export function bundleProjectToHtml(options: BundlePreviewOptions): string {
  const { files, projectName = 'Mon Projet DKD', includeConsoleBridge = true } = options;

  if (isPythonOnlyProject(files)) {
    return buildPythonPlaceholderHtml(projectName, files);
  }

  if (isReactProject(files)) {
    return buildReactProjectBundle(files, projectName, includeConsoleBridge);
  }

  return buildHtmlProjectBundle(files, projectName, includeConsoleBridge);
}
