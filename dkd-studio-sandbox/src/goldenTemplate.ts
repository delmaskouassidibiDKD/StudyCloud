/**
 * ============================================================================
 * DKD STUDIO — TEMPLATE DORÉ THÉMABLE + 15 COMPOSANTS SHADCN / MAGIC UI
 * ============================================================================
 * Injecté automatiquement dans /workspace pour tout nouveau projet Web React :
 *  - Vite 5 + React 18 + TypeScript + Tailwind CSS v3 + framer-motion + Lucide + Recharts
 *  - Variables CSS de thème dynamiques (--brand-bg, --brand-surface, --brand-primary, --brand-accent)
 *    avec support natif des opacités Tailwind v3 via color-mix()
 *  - 9 Polices Google Fonts de caractère (Playfair Display, Instrument Serif, Space Grotesk,
 *    Bricolage Grotesque, Syne, Outfit, Plus Jakarta Sans, DM Sans, JetBrains Mono)
 *  - 15 Composants « Waouh » pré-installés (shadcn/ui + Magic UI + Aceternity UI)
 * ============================================================================
 */

export interface BrandThemeTokens {
  displayFont: string;
  bodyFont: string;
  bg: string;
  surface: string;
  ink: string;
  muted: string;
  primary: string;
  primaryFg: string;
  accent: string;
  accentFg?: string;
  secondary?: string;
  secondaryFg?: string;
  tertiary?: string;
  surfaceTint?: string;
  chartColors?: [string, string, string, string, string];
  border: string;
}

export function hexLuminance(hex: string): number {
  const clean = String(hex || "").trim().replace(/^#/, "");
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return 0.5;
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;
  const toLin = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
}

/**
 * Calcule automatiquement une couleur de texte à fort contraste WCAG AA (#09090B ou #FFFFFF)
 * sur n'importe quelle couleur hex (seuil 0.22 = équilibre WCAG réel ; évite blanc illisible sur cyan/vert/orange/rose/jaune).
 */
export function pickContrastingTextHex(bgHex: string): string {
  return hexLuminance(bgHex) > 0.22 ? "#09090B" : "#FFFFFF";
}

export const DEFAULT_BRAND_THEME: BrandThemeTokens = {
  displayFont: "Space Grotesk",
  bodyFont: "Plus Jakarta Sans",
  bg: "#F8FAFC",
  surface: "#FFFFFF",
  ink: "#0F172A",
  muted: "#475569",
  primary: "#2563EB",
  primaryFg: "#FFFFFF",
  accent: "#0D9488",
  accentFg: "#FFFFFF",
  secondary: "#7C3AED",
  secondaryFg: "#FFFFFF",
  tertiary: "#F59E0B",
  surfaceTint: "#EFF6FF",
  chartColors: ["#2563EB", "#0D9488", "#7C3AED", "#F59E0B", "#EC4899"],
  border: "#E2E8F0",
};

export function buildThemedIndexCss(theme: BrandThemeTokens): string {
  const safeDisplay = String(theme.displayFont || "Space Grotesk").replace(/["';\n]/g, "").trim();
  const safeBody = String(theme.bodyFont || "Plus Jakarta Sans").replace(/["';\n]/g, "").trim();
  const darkBg = hexLuminance(theme.bg) < 0.28;
  const primaryFg = theme.primaryFg || pickContrastingTextHex(theme.primary);
  const accentFg = theme.accentFg || pickContrastingTextHex(theme.accent);
  const secondary = theme.secondary || (darkBg ? "#A78BFA" : "#6366F1");
  const secondaryFg = theme.secondaryFg || pickContrastingTextHex(secondary);
  const tertiary = theme.tertiary || (darkBg ? "#FBBF24" : "#F59E0B");
  const surfaceTint =
    theme.surfaceTint ||
    `color-mix(in srgb, ${theme.primary} ${darkBg ? "14%" : "7%"}, ${theme.surface})`;
  const charts = theme.chartColors || [
    theme.primary,
    theme.accent,
    secondary,
    tertiary,
    darkBg ? "#FB7185" : "#EC4899",
  ];
  const semSuccess = darkBg ? "#34D399" : "#059669";
  const semWarning = darkBg ? "#FBBF24" : "#D97706";
  const semDanger = darkBg ? "#FB7185" : "#E11D48";
  const semInfo = darkBg ? "#38BDF8" : "#0284C7";

  return `@tailwind base;
@tailwind components;
@tailwind utilities;

:root {
  --font-display: "${safeDisplay}";
  --font-body: "${safeBody}";
  --brand-bg: ${theme.bg};
  --brand-surface: ${theme.surface};
  --brand-surface-tint: ${surfaceTint};
  --brand-ink: ${theme.ink};
  --brand-muted: ${theme.muted};
  --brand-primary: ${theme.primary};
  --brand-primary-fg: ${primaryFg};
  --brand-accent: ${theme.accent};
  --brand-accent-fg: ${accentFg};
  --brand-secondary: ${secondary};
  --brand-secondary-fg: ${secondaryFg};
  --brand-tertiary: ${tertiary};
  --brand-border: ${theme.border};
  --chart-1: ${charts[0]};
  --chart-2: ${charts[1]};
  --chart-3: ${charts[2]};
  --chart-4: ${charts[3]};
  --chart-5: ${charts[4]};
  --sem-success: ${semSuccess};
  --sem-warning: ${semWarning};
  --sem-danger: ${semDanger};
  --sem-info: ${semInfo};
}

@layer base {
  html {
    scroll-behavior: smooth;
    font-family: var(--font-body), "Plus Jakarta Sans", system-ui, sans-serif;
  }
  body {
    margin: 0;
    min-height: 100vh;
    background-color: var(--brand-bg);
    color: var(--brand-ink);
    overflow-x: hidden;
  }
  h1, h2, h3, .font-display {
    font-family: var(--font-display), "Space Grotesk", system-ui, sans-serif;
    text-wrap: balance;
  }
}

.bg-atmosphere {
  background-image:
    radial-gradient(at 14% 8%, color-mix(in srgb, var(--brand-primary) 18%, transparent) 0px, transparent 52%),
    radial-gradient(at 88% 16%, color-mix(in srgb, var(--brand-accent) 16%, transparent) 0px, transparent 48%),
    radial-gradient(at 52% 92%, color-mix(in srgb, var(--brand-secondary) 12%, transparent) 0px, transparent 54%);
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

.animate-dkd-marquee:hover {
  animation-play-state: paused;
}

@keyframes dkd-border-flow {
  0% { background-position: 0% 50%; }
  50% { background-position: 100% 50%; }
  100% { background-position: 0% 50%; }
}

.animate-border-flow {
  background-size: 220% 220%;
  animation: dkd-border-flow 6s ease infinite;
}
`;
}

/**
 * Catalogue unifié & ultra-clair injecté dans le System Prompt.
 * TOUS les 15 composants s'importent depuis UNE SEULE LIGNE : `from "@/components/ui"`.
 */
export const PREINSTALLED_COMPONENTS_CATALOG = `### COMPOSANTS UI & MAGIC PRÉ-INSTALLÉS — IMPORT UNIQUE : \`from "@/components/ui"\`
Importe TOUJOURS depuis \`"@/components/ui"\` (jamais \`./ui/...\` ni \`../ui/...\`) :
- **UI** : \`Button\` (\`variant="primary"|"accent"|"glow"|"secondary"|"outline"|"ghost"|"danger"\`, \`size="sm"|"md"|"lg"\`, \`isLoading?\`), \`Card\`, \`CardHeader\`, \`CardTitle\`, \`CardDescription\`, \`CardContent\`, \`CardFooter\`, \`Badge\` (\`variant="primary"|"accent"|"secondary"|"tertiary"|"neutral"|"success"|"warning"|"danger"|"info"\`, \`dot?\`), \`Input\` (\`label?\`, \`error?\`, \`icon?\`), \`Textarea\`, \`Select\` (\`options: {value,label}[] | string[]\`), \`Tabs\` (\`value?\`, \`defaultValue?\`, \`onValueChange?\`), \`TabsList\`, \`TabsTrigger\`, \`TabsContent\`, \`Modal\` (\`open\`, \`onClose\`, \`title?\`, \`size?\`), \`Drawer\` (\`open\`, \`onClose\`, \`title?\`, \`side?\`, \`footer?\`), \`Accordion\` (\`items: {id?,question,answer}[]\`), \`useToastState()\` (\`const toast = useToastState(); toast.show("Message", "success")\`), \`ToastBanner\` (\`<ToastBanner />\`), \`EmptyState\` (\`icon?\`, \`title?\`, \`description?\`, \`actionLabel?\`, \`onAction?\`), \`StatCard\` (\`label?\`, \`value\`, \`prefix?\`, \`suffix?\`, \`trend?\`, \`trendUp?\`, \`icon?\`), \`Skeleton\`
- **Magic UI & Profondeur** : \`BentoGrid\`, \`BentoCard\` (\`colSpan?: 4|5|6|7|8|12\`, \`title?\`, \`description?\`, \`badge?\`, \`image?\`, \`icon?\`, \`cta?\`, \`onClick?\`), \`GlassCard\` (\`variant?: "auto"|"dark-overlay"|"light-overlay"\`), \`AmbientGlow\` (\`position?: "top-left"|"top-right"|"center"|"bottom"\`, \`color?: "primary"|"accent"\`), \`SpotlightCard\`, \`BorderBeamCard\`, \`GridPatternBackground\` (\`variant?: "grid"|"dots"\`, \`children?\`), \`Marquee\` (\`items: Array<ReactNode | string | { icon?: ReactNode; text: string }>\`, \`durationSeconds?\`), \`NumberTicker\` (\`value: number\`, \`prefix?\`, \`suffix?\`), \`GradientText\`, \`FadeInSection\`, \`StaggerGrid\`, \`StaggerItem\`, \`HoverLiftCard\`
- **Tokens multi-couleurs Tailwind prêts** : \`bg-brand-bg\`, \`bg-brand-surface\`, \`bg-brand-surfaceTint\`, \`text-brand-ink\`, \`text-brand-muted\`, \`bg-brand-primary\`, \`text-brand-primaryFg\`, \`bg-brand-accent\`, \`text-brand-accentFg\`, \`bg-brand-secondary\`, \`text-brand-secondaryFg\`, \`bg-brand-tertiary\`, \`border-brand-border\`, et graphiques \`var(--chart-1)\` à \`var(--chart-5)\``;

export function getGoldenReactTemplateFiles(projectName: string): Record<string, string> {
  const safeTitle = String(projectName || "DKD Studio App").replace(/[<>"]/g, "").slice(0, 60);

  return {
    "package.json": JSON.stringify(
      {
        name: "dkd-studio-app",
        private: true,
        version: "1.0.0",
        type: "module",
        scripts: {
          dev: "vite --host 0.0.0.0 --port 5173",
          typecheck: "tsc --noEmit",
          build: "vite build",
          preview: "vite preview --host 0.0.0.0 --port 4173",
        },
        dependencies: {
          clsx: "^2.1.1",
          "framer-motion": "^11.15.0",
          "lucide-react": "^0.468.0",
          react: "^18.3.1",
          "react-dom": "^18.3.1",
          recharts: "^2.13.3",
          "tailwind-merge": "^2.5.4",
        },
        devDependencies: {
          "@types/react": "^18.3.12",
          "@types/react-dom": "^18.3.1",
          "@vitejs/plugin-react": "^4.3.4",
          autoprefixer: "^10.4.20",
          postcss: "^8.4.49",
          tailwindcss: "^3.4.15",
          typescript: "^5.6.3",
          vite: "^5.4.11",
        },
      },
      null,
      2
    ),

    "vite.config.ts": `import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": "/src",
    },
  },
  server: {
    host: true,
    allowedHosts: true,
  },
});
`,

    "tsconfig.json": JSON.stringify(
      {
        compilerOptions: {
          target: "ES2020",
          useDefineForClassFields: true,
          lib: ["ES2020", "DOM", "DOM.Iterable"],
          module: "ESNext",
          skipLibCheck: true,
          moduleResolution: "bundler",
          allowImportingTsExtensions: true,
          isolatedModules: true,
          moduleDetection: "force",
          noEmit: true,
          jsx: "react-jsx",
          strict: false,
          noImplicitAny: false,
          strictNullChecks: false,
          noUnusedLocals: false,
          noUnusedParameters: false,
          baseUrl: ".",
          paths: {
            "@/*": ["./src/*"],
          },
        },
        include: ["src"],
      },
      null,
      2
    ),

    "tailwind.config.js": `/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        display: ["var(--font-display)", '"Space Grotesk"', '"Plus Jakarta Sans"', "system-ui", "sans-serif"],
        serif: ['"Playfair Display"', '"Instrument Serif"', "Georgia", "serif"],
        sans: ["var(--font-body)", '"Plus Jakarta Sans"', '"DM Sans"', "system-ui", "sans-serif"],
        mono: ['"JetBrains Mono"', "monospace"],
      },
      colors: {
        brand: {
          bg: "color-mix(in srgb, var(--brand-bg) calc(<alpha-value> * 100%), transparent)",
          surface: "color-mix(in srgb, var(--brand-surface) calc(<alpha-value> * 100%), transparent)",
          surfaceTint: "color-mix(in srgb, var(--brand-surface-tint) calc(<alpha-value> * 100%), transparent)",
          ink: "color-mix(in srgb, var(--brand-ink) calc(<alpha-value> * 100%), transparent)",
          muted: "color-mix(in srgb, var(--brand-muted) calc(<alpha-value> * 100%), transparent)",
          primary: "color-mix(in srgb, var(--brand-primary) calc(<alpha-value> * 100%), transparent)",
          primaryFg: "color-mix(in srgb, var(--brand-primary-fg) calc(<alpha-value> * 100%), transparent)",
          accent: "color-mix(in srgb, var(--brand-accent) calc(<alpha-value> * 100%), transparent)",
          accentFg: "color-mix(in srgb, var(--brand-accent-fg) calc(<alpha-value> * 100%), transparent)",
          secondary: "color-mix(in srgb, var(--brand-secondary) calc(<alpha-value> * 100%), transparent)",
          secondaryFg: "color-mix(in srgb, var(--brand-secondary-fg) calc(<alpha-value> * 100%), transparent)",
          tertiary: "color-mix(in srgb, var(--brand-tertiary) calc(<alpha-value> * 100%), transparent)",
          border: "color-mix(in srgb, var(--brand-border) calc(<alpha-value> * 100%), transparent)",
        },
        chart: {
          1: "var(--chart-1)",
          2: "var(--chart-2)",
          3: "var(--chart-3)",
          4: "var(--chart-4)",
          5: "var(--chart-5)",
        },
      },
    },
  },
  plugins: [],
};
`,

    "postcss.config.js": `export default {
  plugins: {
    tailwindcss: {},
    autoprefixer: {},
  },
};
`,

    "index.html": `<!doctype html>
<html lang="fr">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${safeTitle}</title>
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link
      href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@500;600;700;800&family=DM+Sans:wght@400;500;600;700&family=Instrument+Serif:ital@0;1&family=JetBrains+Mono:wght@400;500;600&family=Outfit:wght@400;500;600;700&family=Playfair+Display:ital,wght@0,600;0,700;1,600&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Space+Grotesk:wght@500;600;700&family=Syne:wght@600;700;800&display=swap"
      rel="stylesheet"
    />
    <script>
      (function () {
        window.addEventListener("error", function (ev) {
          var msg = String((ev && (ev.error && ev.error.message || ev.message)) || "");
          if (!msg || msg.indexOf("ResizeObserver loop") !== -1) return;
          if (!window.__DKD_RUNTIME_ERROR__) {
            window.__DKD_RUNTIME_ERROR__ = { message: msg, stack: String((ev && ev.error && ev.error.stack) || "").slice(0, 900) };
          }
          try {
            if (window.parent && window.parent !== window) {
              window.parent.postMessage({ type: "DKD_PREVIEW_CONSOLE", level: "error", text: msg.slice(0, 2000), source: "preboot" }, "*");
            }
          } catch (e) {}
        });
      })();
    </script>
  </head>
  <body class="antialiased">
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`,

    "src/index.css": buildThemedIndexCss(DEFAULT_BRAND_THEME),

    "src/main.tsx": `import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./index.css";

declare global {
  interface Window {
    __DKD_RUNTIME_ERROR__?: {
      message: string;
      stack?: string;
      componentStack?: string;
    };
  }
}

function notifyStudioParentError(message: string, source: string) {
  try {
    if (typeof window !== "undefined" && window.parent && window.parent !== window) {
      window.parent.postMessage(
        {
          type: "DKD_PREVIEW_CONSOLE",
          level: "error",
          text: String(message || "Erreur d'exécution").slice(0, 2000),
          source,
        },
        "*"
      );
    }
  } catch {}
}

window.addEventListener("error", (ev) => {
  const msg = String(ev.error?.message || ev.message || "Erreur JavaScript");
  // Ignorer le bruit bénin ResizeObserver loop (fréquent avec Recharts ResponsiveContainer)
  if (msg.includes("ResizeObserver loop")) return;
  if (!window.__DKD_RUNTIME_ERROR__) {
    window.__DKD_RUNTIME_ERROR__ = {
      message: msg,
      stack: String(ev.error?.stack || "").slice(0, 900),
    };
  }
  notifyStudioParentError(msg, "vite-runtime");
});

// Relayer aussi console.error vers PreviewPane (parité avec previewBundler, hors bruit bénin)
const __dkdOrigConsoleError = console.error.bind(console);
console.error = (...args: any[]) => {
  try {
    const joined = args.map((a) => (a instanceof Error ? a.stack || a.message : typeof a === "string" ? a : JSON.stringify(a))).join(" ");
    if (
      joined &&
      !joined.includes("ResizeObserver loop") &&
      !joined.includes("Consider adding an error boundary") &&
      !joined.includes("React will try to recreate this component tree")
    ) {
      notifyStudioParentError(joined, "vite-console");
    }
  } catch {}
  __dkdOrigConsoleError(...args);
};

window.addEventListener("unhandledrejection", (ev) => {
  const reason: any = ev.reason;
  const msg = String(reason?.message || reason || "Promesse rejetée");
  if (!window.__DKD_RUNTIME_ERROR__) {
    window.__DKD_RUNTIME_ERROR__ = {
      message: msg,
      stack: String(reason?.stack || "").slice(0, 900),
    };
  }
  notifyStudioParentError("UnhandledRejection: " + msg, "vite-promise");
});

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error, info: React.ErrorInfo) {
    const msg = String(error?.message || error || "Erreur de rendu React");
    window.__DKD_RUNTIME_ERROR__ = {
      message: msg,
      stack: String(error?.stack || "").slice(0, 900),
      componentStack: String(info?.componentStack || "").slice(0, 900),
    };
    notifyStudioParentError("Erreur React: " + msg, "react-boundary");
    setTimeout(() => notifyStudioParentError("Erreur React: " + msg, "react-boundary"), 450);
  }
  render() {
    if (this.state.error) {
      const errMsg = String(this.state.error?.message || "Erreur d'exécution dans le composant").slice(0, 260);
      const isEmbedded = typeof window !== "undefined" && window.parent && window.parent !== window;
      return (
        <div
          data-dkd-runtime-error="true"
          className="min-h-screen flex items-center justify-center bg-brand-bg text-brand-ink p-6"
        >
          <div className="max-w-lg w-full rounded-2xl border border-rose-500/30 bg-brand-surface p-6 text-left space-y-4 shadow-xl">
            <div className="space-y-1">
              <h2 className="text-base font-display font-bold">Erreur d&apos;affichage détectée</h2>
              <p className="text-xs text-brand-muted">
                Un composant a rencontré une erreur d&apos;exécution et empêche le rendu de cette vue.
              </p>
            </div>
            <pre className="text-[11px] font-mono bg-black/10 border border-brand-border rounded-xl p-3 overflow-x-auto whitespace-pre-wrap break-words text-rose-500">
              {errMsg}
            </pre>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {isEmbedded && (
                <button
                  type="button"
                  onClick={() => {
                    try {
                      const rt = window.__DKD_RUNTIME_ERROR__;
                      const diag = [
                        "Erreur React: " + errMsg,
                        rt?.componentStack ? "Composants:\\n" + rt.componentStack.slice(0, 500) : "",
                        rt?.stack ? "Stack:\\n" + rt.stack.slice(0, 500) : "",
                      ]
                        .filter(Boolean)
                        .join("\\n");
                      window.parent.postMessage(
                        { type: "DKD_PREVIEW_AUTOFIX", error: diag },
                        "*"
                      );
                    } catch {}
                  }}
                  className="inline-flex items-center justify-center px-4 py-2 rounded-xl bg-brand-primary text-brand-primaryFg text-xs font-semibold cursor-pointer"
                >
                  Corriger avec Agent Delmas
                </button>
              )}
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="inline-flex items-center justify-center px-3.5 py-2 rounded-xl border border-brand-border bg-transparent text-brand-ink text-xs font-semibold cursor-pointer"
              >
                Recharger
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// Phase 9 — Pont Mode Design Visuel (inactif par défaut, 0 surcharge au chargement)
(function initDkdVisualDesignBridge() {
  if (typeof window === "undefined" || window.parent === window) return;
  let designEnabled = false;
  let hoverEl: HTMLElement | null = null;
  let selectedEl: HTMLElement | null = null;
  let overlayBox: HTMLDivElement | null = null;
  let overlayLabel: HTMLDivElement | null = null;

  const ensureOverlay = () => {
    if (overlayBox) return;
    overlayBox = document.createElement("div");
    overlayBox.setAttribute("data-dkd-design-overlay", "true");
    overlayBox.style.cssText =
      "position:fixed;pointer-events:none;z-index:2147483646;border:2px solid #38bdf8;background:rgba(56,189,248,0.10);border-radius:6px;display:none;transition:all 60ms ease;";
    overlayLabel = document.createElement("div");
    overlayLabel.style.cssText =
      "position:absolute;top:-22px;left:0;background:#0284c7;color:#fff;font:600 10px/1.2 ui-monospace,monospace;padding:3px 6px;border-radius:4px;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.25);";
    overlayBox.appendChild(overlayLabel);
    document.body.appendChild(overlayBox);
  };

  const paintOverlay = (el: HTMLElement | null) => {
    ensureOverlay();
    if (!overlayBox || !overlayLabel) return;
    if (!el || !designEnabled) {
      overlayBox.style.display = "none";
      return;
    }
    const r = el.getBoundingClientRect();
    overlayBox.style.display = "block";
    overlayBox.style.top = r.top + "px";
    overlayBox.style.left = r.left + "px";
    overlayBox.style.width = r.width + "px";
    overlayBox.style.height = r.height + "px";
    overlayLabel.textContent = el.tagName.toLowerCase();
  };

  const getDirectText = (el: HTMLElement): string => {
    const t = (el.innerText || el.textContent || "").trim().replace(/\s+/g, " ");
    return t.slice(0, 220);
  };

  const onMouseMove = (ev: MouseEvent) => {
    if (!designEnabled) return;
    const t = ev.target as HTMLElement | null;
    if (!t || t.closest("[data-dkd-design-overlay]")) return;
    hoverEl = t;
    paintOverlay(t);
  };

  const onClick = (ev: MouseEvent) => {
    if (!designEnabled) return;
    const t = ev.target as HTMLElement | null;
    if (!t || t.closest("[data-dkd-design-overlay]")) return;
    ev.preventDefault();
    ev.stopPropagation();
    selectedEl = t;
    paintOverlay(t);
    const cs = window.getComputedStyle(t);
    try {
      window.parent.postMessage(
        {
          type: "DKD_DESIGN_ELEMENT_SELECTED",
          element: {
            tagName: t.tagName.toLowerCase(),
            text: getDirectText(t),
            className: typeof t.className === "string" ? t.className.slice(0, 300) : "",
            color: cs.color,
            backgroundColor: cs.backgroundColor,
            fontSize: cs.fontSize,
            padding: cs.padding,
            borderRadius: cs.borderRadius,
          },
        },
        "*"
      );
    } catch {}
  };

  window.addEventListener("message", (ev) => {
    const data: any = ev.data;
    if (!data || typeof data !== "object") return;
    if (data.type === "DKD_DESIGN_MODE_SET") {
      designEnabled = Boolean(data.enabled);
      document.documentElement.style.cursor = designEnabled ? "crosshair" : "";
      if (!designEnabled) {
        hoverEl = null;
        selectedEl = null;
        paintOverlay(null);
      }
    } else if (data.type === "DKD_DESIGN_LIVE_STYLE" && selectedEl) {
      if (typeof data.text === "string" && selectedEl.children.length === 0) {
        selectedEl.textContent = data.text;
      }
      if (typeof data.color === "string" && data.color) selectedEl.style.color = data.color;
      if (typeof data.backgroundColor === "string" && data.backgroundColor) {
        selectedEl.style.backgroundColor = data.backgroundColor;
      }
      if (typeof data.padding === "string" && data.padding) selectedEl.style.padding = data.padding;
      if (typeof data.borderRadius === "string" && data.borderRadius) {
        selectedEl.style.borderRadius = data.borderRadius;
      }
      if (typeof data.fontSize === "string" && data.fontSize) {
        selectedEl.style.fontSize = data.fontSize;
      }
      paintOverlay(selectedEl);
    } else if (data.type === "DKD_DESIGN_THEME_TOKENS" && data.tokens) {
      const root = document.documentElement;
      const tk = data.tokens as Record<string, string>;
      if (tk.bg) root.style.setProperty("--brand-bg", tk.bg);
      if (tk.surface) root.style.setProperty("--brand-surface", tk.surface);
      if (tk.ink) root.style.setProperty("--brand-ink", tk.ink);
      if (tk.muted) root.style.setProperty("--brand-muted", tk.muted);
      if (tk.border) root.style.setProperty("--brand-border", tk.border);
      if (tk.primary) root.style.setProperty("--brand-primary", tk.primary);
      if (tk.primaryFg) root.style.setProperty("--brand-primary-fg", tk.primaryFg);
      if (tk.accent) root.style.setProperty("--brand-accent", tk.accent);
      if (tk.accentFg) root.style.setProperty("--brand-accent-fg", tk.accentFg);
      if (tk.secondary) root.style.setProperty("--brand-secondary", tk.secondary);
      if (tk.displayFont) root.style.setProperty("--font-display", '"' + tk.displayFont + '"');
      if (tk.bodyFont) root.style.setProperty("--font-body", '"' + tk.bodyFont + '"');
    }
  });

  document.addEventListener("mousemove", onMouseMove, true);
  document.addEventListener("click", onClick, true);
  window.addEventListener("scroll", () => {
    if (designEnabled && (selectedEl || hoverEl)) paintOverlay(selectedEl || hoverEl);
  }, true);
})();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </React.StrictMode>
);
`,

    "src/lib/cn.ts": `import React from "react";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

function isReactComponentType(val: any): boolean {
  if (typeof val === "function") return true;
  if (val && typeof val === "object" && typeof val.$$typeof === "symbol") {
    if (typeof val.render === "function" || typeof val.type === "function") return true;
  }
  return false;
}

export function renderSafeIcon(icon: any, className = "w-4 h-4 shrink-0"): React.ReactNode {
  if (icon == null || typeof icon === "boolean") return null;
  if (React.isValidElement(icon)) return icon;
  if (typeof icon === "string" || typeof icon === "number") {
    return React.createElement("span", { className: "inline-flex items-center justify-center leading-none" }, String(icon));
  }
  if (isReactComponentType(icon)) {
    return React.createElement(icon, { className });
  }
  return null;
}

export function renderSafeNode(node: any): React.ReactNode {
  if (node == null || typeof node === "boolean") return null;
  if (typeof node === "string" || typeof node === "number") return node;
  if (React.isValidElement(node)) return node;
  if (Array.isArray(node)) {
    return node.map((item, i) => React.createElement(React.Fragment, { key: i }, renderSafeNode(item)));
  }
  if (isReactComponentType(node)) {
    return React.createElement(node, { className: "w-4 h-4 shrink-0" });
  }
  if (typeof node === "object") {
    const iconEl = "icon" in node ? renderSafeIcon(node.icon, "w-4 h-4 text-brand-primary shrink-0") : null;
    const primary =
      node.text ?? node.label ?? node.title ?? node.name ?? node.headline ?? node.question ?? "";
    const secondary =
      node.subtext ?? node.subtitle ?? node.value ?? node.badge ?? node.description ?? "";
    const parts: React.ReactNode[] = [];
    if (iconEl) parts.push(React.createElement("span", { key: "ic", className: "shrink-0 inline-flex" }, iconEl));
    if (primary !== "" && primary != null) {
      parts.push(React.createElement("span", { key: "p", className: "font-medium" }, renderSafeNode(primary)));
    }
    if (secondary !== "" && secondary != null) {
      parts.push(React.createElement("span", { key: "s", className: "text-brand-muted text-xs" }, renderSafeNode(secondary)));
    }
    if (parts.length > 0) {
      return React.createElement(
        "span",
        {
          className:
            "inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full border border-brand-border bg-brand-surface text-brand-ink text-xs sm:text-sm whitespace-nowrap shadow-sm",
        },
        ...parts
      );
    }
    const vals = Object.values(node).filter((v) => typeof v === "string" || typeof v === "number");
    return vals.length > 0 ? vals.join(" · ") : null;
  }
  return String(node);
}
`,

    // 1. Button (shadcn + glow + loading — tolérant aux alias standard)
    "src/components/ui/Button.tsx": `import React from "react";
import { Loader2 } from "lucide-react";
import { cn } from "../../lib/cn";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "accent" | "glow" | "secondary" | "outline" | "ghost" | "danger" | "default" | "destructive" | "link" | (string & {});
  size?: "sm" | "md" | "lg" | "icon" | "default" | (string & {});
  isLoading?: boolean;
  loading?: boolean;
  fullWidth?: boolean;
  asChild?: boolean;
  leftIcon?: any;
  rightIcon?: any;
}

export const Button: React.FC<ButtonProps> = ({
  variant = "primary",
  size = "md",
  isLoading = false,
  loading = false,
  fullWidth = false,
  asChild: _asChild,
  leftIcon: _leftIcon,
  rightIcon: _rightIcon,
  disabled,
  className,
  children,
  ...props
}) => {
  const busy = Boolean(isLoading || loading);
  const sizes: Record<string, string> = {
    sm: "h-8 px-3.5 text-xs rounded-lg gap-1.5",
    md: "h-10 px-4 text-sm rounded-xl gap-2",
    default: "h-10 px-4 text-sm rounded-xl gap-2",
    lg: "h-12 px-6 text-sm rounded-xl gap-2",
    icon: "h-10 w-10 p-0 text-sm rounded-xl",
  };
  const variantClasses: Record<string, string> = {
    primary: "bg-brand-primary text-brand-primaryFg hover:opacity-90 shadow-md shadow-brand-primary/20 border border-transparent",
    default: "bg-brand-primary text-brand-primaryFg hover:opacity-90 shadow-md shadow-brand-primary/20 border border-transparent",
    accent: "bg-brand-accent text-brand-accentFg hover:opacity-90 shadow-md shadow-brand-accent/20 border border-transparent",
    glow: "bg-gradient-to-r from-brand-primary via-brand-secondary to-brand-accent text-brand-primaryFg hover:opacity-95 shadow-lg shadow-brand-primary/30 border border-transparent",
    secondary: "bg-brand-surface text-brand-ink hover:opacity-90 border border-brand-border shadow-sm",
    outline: "bg-transparent text-brand-ink hover:bg-brand-primary/10 border border-brand-border",
    ghost: "bg-transparent text-brand-ink hover:bg-brand-primary/10 border border-transparent",
    link: "bg-transparent text-brand-primary underline-offset-4 hover:underline border border-transparent px-1",
    danger: "bg-rose-600 text-white hover:bg-rose-700 border border-rose-600",
    destructive: "bg-rose-600 text-white hover:bg-rose-700 border border-rose-600",
  };
  return (
    <button
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={cn(
        "inline-flex items-center justify-center font-semibold transition-all duration-200 cursor-pointer active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary focus-visible:ring-offset-2 focus-visible:ring-offset-brand-bg disabled:opacity-50 disabled:pointer-events-none",
        variantClasses[variant] || variantClasses.primary,
        sizes[size] || sizes.md,
        fullWidth && "w-full",
        className
      )}
      {...props}
    >
      {busy && <Loader2 className="w-4 h-4 animate-spin shrink-0" />}
      {children}
    </button>
  );
};
`,

    // 2. Card
    "src/components/ui/Card.tsx": `import React from "react";
import { cn } from "../../lib/cn";

export const Card: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className,
  children,
  ...props
}) => (
  <div
    className={cn(
      "rounded-2xl border border-brand-border bg-brand-surface text-brand-ink shadow-sm transition-shadow duration-200",
      className
    )}
    {...props}
  >
    {children}
  </div>
);

export const CardHeader: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className,
  children,
  ...props
}) => (
  <div className={cn("px-5 py-4 border-b border-brand-border/80", className)} {...props}>
    {children}
  </div>
);

export const CardTitle: React.FC<React.HTMLAttributes<HTMLHeadingElement>> = ({
  className,
  children,
  ...props
}) => (
  <h3 className={cn("text-base font-display font-bold text-brand-ink tracking-tight", className)} {...props}>
    {children}
  </h3>
);

export const CardDescription: React.FC<React.HTMLAttributes<HTMLParagraphElement>> = ({
  className,
  children,
  ...props
}) => (
  <p className={cn("text-sm text-brand-muted mt-0.5", className)} {...props}>
    {children}
  </p>
);

export const CardContent: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className,
  children,
  ...props
}) => (
  <div className={cn("p-5", className)} {...props}>
    {children}
  </div>
);

export const CardFooter: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className,
  children,
  ...props
}) => (
  <div className={cn("px-5 py-3.5 border-t border-brand-border/80 flex items-center justify-between gap-3", className)} {...props}>
    {children}
  </div>
);
`,

    // 3. Badge
    "src/components/ui/Badge.tsx": `import React from "react";
import { cn } from "../../lib/cn";

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: "primary" | "accent" | "neutral" | "success" | "warning" | "danger" | "info" | "default" | "secondary" | "outline" | "destructive" | (string & {});
  dot?: boolean;
}

export const Badge: React.FC<BadgeProps> = ({
  variant = "primary",
  dot = false,
  className,
  children,
  ...props
}) => {
  const styles: Record<string, string> = {
    primary: "bg-brand-primary/15 text-brand-primary border-brand-primary/25",
    default: "bg-brand-primary/15 text-brand-primary border-brand-primary/25",
    accent: "bg-brand-accent/15 text-brand-accent border-brand-accent/30",
    secondary: "bg-brand-secondary/15 text-brand-secondary border-brand-secondary/30",
    tertiary: "bg-brand-tertiary/15 text-brand-tertiary border-brand-tertiary/30",
    neutral: "bg-brand-surface text-brand-muted border-brand-border",
    outline: "bg-transparent text-brand-ink border-brand-border",
    success: "bg-emerald-500/15 text-[color:var(--sem-success)] border-emerald-500/30",
    warning: "bg-amber-500/15 text-[color:var(--sem-warning)] border-amber-500/30",
    danger: "bg-rose-500/15 text-[color:var(--sem-danger)] border-rose-500/30",
    destructive: "bg-rose-500/15 text-[color:var(--sem-danger)] border-rose-500/30",
    info: "bg-sky-500/15 text-[color:var(--sem-info)] border-sky-500/30",
  };
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border",
        styles[variant] || styles.primary,
        className
      )}
      {...props}
    >
      {dot && <span className="w-1.5 h-1.5 rounded-full bg-current shrink-0" />}
      {children}
    </span>
  );
};
`,

    // 4. Input / Textarea / Select
    "src/components/ui/Input.tsx": `import React from "react";
import { cn, renderSafeIcon } from "../../lib/cn";

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  icon?: any;
  leftIcon?: any;
  rightIcon?: any;
}

export const Input: React.FC<InputProps> = ({ label, error, icon, leftIcon, rightIcon, className, id, ...props }) => {
  const inputId = id || (label ? \`input-\${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}\` : undefined);
  const safeIcon = renderSafeIcon(icon ?? leftIcon, "w-4 h-4 shrink-0");
  const safeRightIcon = renderSafeIcon(rightIcon, "w-4 h-4 shrink-0");
  return (
    <div className="w-full space-y-1.5">
      {label && (
        <label htmlFor={inputId} className="block text-xs font-semibold text-brand-ink">
          {label}
        </label>
      )}
      <div className="relative flex items-center">
        {safeIcon && <span className="absolute left-3 text-brand-muted pointer-events-none">{safeIcon}</span>}
        <input
          id={inputId}
          aria-invalid={Boolean(error) || undefined}
          className={cn(
            "w-full h-10 rounded-xl border border-brand-border bg-brand-surface px-3.5 text-sm text-brand-ink placeholder:text-brand-muted/70 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40 focus-visible:border-brand-primary",
            safeIcon && "pl-9",
            safeRightIcon && "pr-9",
            error && "border-rose-500 focus-visible:ring-rose-500/30",
            className
          )}
          {...props}
        />
        {safeRightIcon && <span className="absolute right-3 text-brand-muted pointer-events-none">{safeRightIcon}</span>}
      </div>
      {error && <p className="text-xs text-rose-500 font-medium">{error}</p>}
    </div>
  );
};

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
}

export const Textarea: React.FC<TextareaProps> = ({ label, error, className, id, ...props }) => {
  const areaId = id || (label ? \`area-\${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}\` : undefined);
  return (
    <div className="w-full space-y-1.5">
      {label && (
        <label htmlFor={areaId} className="block text-xs font-semibold text-brand-ink">
          {label}
        </label>
      )}
      <textarea
        id={areaId}
        aria-invalid={Boolean(error) || undefined}
        className={cn(
          "w-full min-h-[96px] rounded-xl border border-brand-border bg-brand-surface p-3.5 text-sm text-brand-ink placeholder:text-brand-muted/70 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40 focus-visible:border-brand-primary",
          error && "border-rose-500 focus-visible:ring-rose-500/30",
          className
        )}
        {...props}
      />
      {error && <p className="text-xs text-rose-500 font-medium">{error}</p>}
    </div>
  );
};

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
  options?: Array<{ value: string; label: string } | string>;
  onValueChange?: (value: string) => void;
}

export const Select: React.FC<SelectProps> = ({
  label,
  error,
  options = [],
  onValueChange,
  onChange,
  className,
  id,
  children,
  ...props
}) => {
  const selId = id || (label ? \`sel-\${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}\` : undefined);
  const normalized = Array.isArray(options)
    ? options.map((o) => (typeof o === "string" ? { value: o, label: o } : { value: String(o?.value ?? ""), label: String(o?.label ?? o?.value ?? "") }))
    : [];
  return (
    <div className="w-full space-y-1.5">
      {label && (
        <label htmlFor={selId} className="block text-xs font-semibold text-brand-ink">
          {label}
        </label>
      )}
      <select
        id={selId}
        aria-invalid={Boolean(error) || undefined}
        onChange={(e) => {
          onChange?.(e);
          onValueChange?.(e.target.value);
        }}
        className={cn(
          "w-full h-10 rounded-xl border border-brand-border bg-brand-surface px-3.5 text-sm text-brand-ink transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40 focus-visible:border-brand-primary cursor-pointer",
          error && "border-rose-500",
          className
        )}
        {...props}
      >
        {normalized.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
        {children}
      </select>
      {error && <p className="text-xs text-rose-500 font-medium">{error}</p>}
    </div>
  );
};
`,

    // 5. Tabs (Animated Framer Motion sliding pill — controlled ou uncontrolled)
    "src/components/ui/Tabs.tsx": `import React, { createContext, useContext, useId, useState } from "react";
import { motion } from "framer-motion";
import { cn } from "../../lib/cn";

interface TabsCtx {
  value: string;
  onValueChange: (val: string) => void;
  groupId: string;
}

const TabsContext = createContext<TabsCtx | null>(null);

function findFirstTabValue(node: React.ReactNode): string {
  let found = "";
  React.Children.forEach(node, (child) => {
    if (found || !React.isValidElement(child)) return;
    const p: any = child.props;
    if (typeof p?.value === "string" && p.value) {
      found = p.value;
      return;
    }
    if (p?.children) {
      found = findFirstTabValue(p.children);
    }
  });
  return found;
}

export const Tabs: React.FC<{
  value?: string;
  defaultValue?: string;
  onValueChange?: (val: string) => void;
  onChange?: (val: string) => void;
  className?: string;
  children?: React.ReactNode;
}> = ({ value, defaultValue = "", onValueChange, onChange, className, children }) => {
  const groupId = useId();
  const [internalVal, setInternalVal] = useState(() => defaultValue || findFirstTabValue(children));
  const currentVal = value !== undefined ? value : internalVal;
  const handleChange = (next: string) => {
    setInternalVal(next);
    onValueChange?.(next);
    onChange?.(next);
  };
  return (
    <TabsContext.Provider value={{ value: currentVal, onValueChange: handleChange, groupId }}>
      <div className={cn("w-full", className)}>{children}</div>
    </TabsContext.Provider>
  );
};

export const TabsList: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({ className, children, ...props }) => (
  <div
    role="tablist"
    className={cn(
      "inline-flex flex-wrap items-center gap-1 rounded-xl border border-brand-border bg-brand-surface p-1",
      className
    )}
    {...props}
  >
    {children}
  </div>
);

export const TabsTrigger: React.FC<
  Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "value"> & {
    value: string;
    children?: React.ReactNode;
  }
> = ({ value, className, children, onClick, ...props }) => {
  const ctx = useContext(TabsContext);
  const active = ctx ? ctx.value === value : false;
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={(e) => {
        ctx?.onValueChange(value);
        onClick?.(e);
      }}
      className={cn(
        "relative px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-lg transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary",
        active ? "text-brand-primaryFg" : "text-brand-muted hover:text-brand-ink",
        className
      )}
      {...props}
    >
      {active && ctx && (
        <motion.span
          layoutId={\`tab-pill-\${ctx.groupId}\`}
          transition={{ type: "spring", stiffness: 420, damping: 32 }}
          className="absolute inset-0 rounded-lg bg-brand-primary shadow-sm"
        />
      )}
      <span className="relative z-10 inline-flex items-center gap-1.5">{children}</span>
    </button>
  );
};

export const TabsContent: React.FC<{
  value: string;
  className?: string;
  children?: React.ReactNode;
}> = ({ value, className, children }) => {
  const ctx = useContext(TabsContext);
  if (!ctx || ctx.value !== value) return null;
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      role="tabpanel"
      className={cn("mt-4", className)}
    >
      {children}
    </motion.div>
  );
};
`,

    // 6. Modal (Animated Framer Motion Dialog — tolérant open/isOpen & onClose/onOpenChange)
    "src/components/ui/Modal.tsx": `import React, { useEffect } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import { cn } from "../../lib/cn";

export interface ModalProps {
  open?: boolean;
  isOpen?: boolean;
  onClose?: () => void;
  onOpenChange?: (open: boolean) => void;
  title?: React.ReactNode;
  description?: React.ReactNode;
  size?: "sm" | "md" | "lg" | "xl" | (string & {});
  className?: string;
  children?: React.ReactNode;
}

export const Modal: React.FC<ModalProps> = ({
  open,
  isOpen,
  onClose,
  onOpenChange,
  title,
  description,
  size = "md",
  className,
  children,
}) => {
  const visible = Boolean(open ?? isOpen);
  const closeRef = React.useRef(() => {
    onClose?.();
    onOpenChange?.(false);
  });
  closeRef.current = () => {
    onClose?.();
    onOpenChange?.(false);
  };
  const handleClose = () => closeRef.current();
  useEffect(() => {
    if (!visible) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [visible]);

  const widths: Record<string, string> = { sm: "max-w-md", md: "max-w-lg", lg: "max-w-2xl", xl: "max-w-4xl" };

  return (
    <AnimatePresence>
      {visible && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm"
            onClick={handleClose}
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ duration: 0.2 }}
            className={cn(
              "relative z-10 w-full max-h-[90vh] overflow-y-auto rounded-2xl bg-brand-surface text-brand-ink border border-brand-border shadow-2xl",
              widths[size] || widths.md,
              className
            )}
          >
            <div className="px-5 py-4 border-b border-brand-border flex items-start justify-between gap-3">
              <div>
                {title && <h3 className="text-base font-display font-bold">{title}</h3>}
                {description && <p className="text-xs text-brand-muted mt-0.5">{description}</p>}
              </div>
              <button
                type="button"
                onClick={handleClose}
                aria-label="Fermer"
                className="p-1.5 rounded-lg text-brand-muted hover:bg-brand-primary/10 hover:text-brand-ink cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5">{children}</div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
`,

    // 7. Drawer (Slide-over panel for Cart, Filters, Mobile Nav)
    "src/components/ui/Drawer.tsx": `import React, { useEffect } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import { cn } from "../../lib/cn";

export interface DrawerProps {
  open?: boolean;
  isOpen?: boolean;
  onClose?: () => void;
  onOpenChange?: (open: boolean) => void;
  title?: React.ReactNode;
  side?: "right" | "left";
  footer?: React.ReactNode;
  className?: string;
  children?: React.ReactNode;
}

export const Drawer: React.FC<DrawerProps> = ({
  open,
  isOpen,
  onClose,
  onOpenChange,
  title,
  side = "right",
  footer,
  className,
  children,
}) => {
  const visible = Boolean(open ?? isOpen);
  const closeRef = React.useRef(() => {
    onClose?.();
    onOpenChange?.(false);
  });
  closeRef.current = () => {
    onClose?.();
    onOpenChange?.(false);
  };
  const handleClose = () => closeRef.current();
  useEffect(() => {
    if (!visible) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [visible]);

  const initialX = side === "right" ? "100%" : "-100%";

  return (
    <AnimatePresence>
      {visible && (
        <div className="fixed inset-0 z-50 flex" role="dialog" aria-modal="true">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={handleClose}
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm"
          />
          <motion.aside
            initial={{ x: initialX }}
            animate={{ x: 0 }}
            exit={{ x: initialX }}
            transition={{ type: "spring", stiffness: 360, damping: 34 }}
            className={cn(
              "relative z-10 flex flex-col w-full max-w-md h-full bg-brand-surface text-brand-ink border-brand-border shadow-2xl",
              side === "right" ? "ml-auto border-l" : "mr-auto border-r",
              className
            )}
          >
            <div className="px-5 py-4 border-b border-brand-border flex items-center justify-between gap-3 shrink-0">
              <h3 className="text-base font-display font-bold">{title || ""}</h3>
              <button
                type="button"
                onClick={handleClose}
                aria-label="Fermer le panneau"
                className="p-1.5 rounded-lg text-brand-muted hover:bg-brand-primary/10 hover:text-brand-ink cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5">{children}</div>
            {footer && <div className="px-5 py-4 border-t border-brand-border shrink-0">{footer}</div>}
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
};
`,

    // 8. Accordion (FAQ & Collapsible details)
    "src/components/ui/Accordion.tsx": `import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronDown } from "lucide-react";
import { cn, renderSafeNode } from "../../lib/cn";

export interface AccordionItem {
  id?: string;
  question?: React.ReactNode;
  answer?: React.ReactNode;
  title?: React.ReactNode;
  content?: React.ReactNode;
}

export const Accordion: React.FC<{ items?: AccordionItem[]; className?: string; children?: React.ReactNode }> = ({
  items = [],
  className,
  children,
}) => {
  const normalized = (Array.isArray(items) ? items : []).map((it, idx) => ({
    id: String(it?.id ?? \`acc-\${idx}\`),
    question: renderSafeNode(it?.question ?? it?.title ?? ""),
    answer: renderSafeNode(it?.answer ?? it?.content ?? ""),
  }));
  const [openId, setOpenId] = useState<string | null>(normalized[0]?.id ?? null);

  return (
    <div className={cn("space-y-3", className)}>
      {normalized.map((item) => {
        const isOpen = openId === item.id;
        return (
          <div
            key={item.id}
            className="rounded-2xl border border-brand-border bg-brand-surface overflow-hidden transition-colors"
          >
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => setOpenId(isOpen ? null : item.id)}
              className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left font-semibold text-sm sm:text-base text-brand-ink hover:bg-brand-primary/5 cursor-pointer"
            >
              <span>{item.question}</span>
              <ChevronDown
                className={cn(
                  "w-4 h-4 text-brand-muted shrink-0 transition-transform duration-200",
                  isOpen && "rotate-180 text-brand-primary"
                )}
              />
            </button>
            <AnimatePresence initial={false}>
              {isOpen && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.22 }}
                  className="overflow-hidden"
                >
                  <div className="px-5 pb-4 text-sm text-brand-muted leading-relaxed border-t border-brand-border/60 pt-3">
                    {item.answer}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        );
      })}
      {children}
    </div>
  );
};
`,

    // 9. Toast (DKD_UI_V2 — Store global synchronisé + alias universels show/showToast/success/error/info + <ToastBanner /> sans props)
    "src/components/ui/Toast.tsx": `import React, { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { CheckCircle2, Info, AlertCircle, X } from "lucide-react";

// Marqueur DKD_UI_V2 pour mise à niveau automatique des projets existants
export const DKD_UI_V2 = true;

export type ToastVariant = "success" | "info" | "error" | "warning" | (string & {});

export interface ToastItem {
  id: string;
  message: string;
  variant?: ToastVariant;
  type?: ToastVariant;
}

type ToastListener = (items: ToastItem[]) => void;
let globalToasts: ToastItem[] = [];
const toastListeners = new Set<ToastListener>();

function emitGlobalToasts() {
  const snapshot = [...globalToasts];
  toastListeners.forEach((fn) => {
    try { fn(snapshot); } catch {}
  });
}

function pushGlobalToast(message: string, variant: ToastVariant = "success") {
  const id = \`t_\${Date.now()}_\${Math.random().toString(36).slice(2, 6)}\`;
  const text = typeof message === "string" ? message : String((message as any)?.message ?? (message as any)?.title ?? message ?? "");
  globalToasts = [...globalToasts.slice(-3), { id, message: text, variant }];
  emitGlobalToasts();
  if (typeof window !== "undefined") {
    window.setTimeout(() => {
      dismissGlobalToast(id);
    }, 3600);
  }
  return id;
}

function dismissGlobalToast(id: string) {
  globalToasts = globalToasts.filter((t) => t.id !== id);
  emitGlobalToasts();
}

function clearGlobalToasts() {
  globalToasts = [];
  emitGlobalToasts();
}

export function useToastState() {
  const [toasts, setToasts] = useState<ToastItem[]>(() => [...globalToasts]);

  useEffect(() => {
    const listener: ToastListener = (next) => setToasts(next);
    toastListeners.add(listener);
    return () => {
      toastListeners.delete(listener);
    };
  }, []);

  const dismissToast = useCallback((id: string) => {
    dismissGlobalToast(id);
  }, []);

  const showToast = useCallback((message: any, variant: ToastVariant = "success") => {
    if (message && typeof message === "object" && !Array.isArray(message)) {
      const msg = String(message.message ?? message.title ?? message.description ?? "");
      const v = message.variant ?? message.type ?? variant;
      return pushGlobalToast(msg, v);
    }
    return pushGlobalToast(String(message ?? ""), variant);
  }, []);

  const success = useCallback((message: string) => pushGlobalToast(message, "success"), []);
  const info = useCallback((message: string) => pushGlobalToast(message, "info"), []);
  const error = useCallback((message: string) => pushGlobalToast(message, "error"), []);
  const warning = useCallback((message: string) => pushGlobalToast(message, "warning"), []);
  const clear = useCallback(() => clearGlobalToasts(), []);

  return {
    toasts,
    showToast,
    show: showToast,
    toast: showToast,
    addToast: showToast,
    notify: showToast,
    success,
    info,
    error,
    warning,
    dismissToast,
    dismiss: dismissToast,
    onDismiss: dismissToast,
    removeToast: dismissToast,
    clear,
  };
}

export interface ToastBannerProps {
  toasts?: ToastItem[];
  onDismiss?: (id: string) => void;
  dismissToast?: (id: string) => void;
  dismiss?: (id: string) => void;
  message?: string;
  variant?: ToastVariant;
  className?: string;
}

export const ToastBanner: React.FC<ToastBannerProps> = ({
  toasts: propToasts,
  onDismiss,
  dismissToast,
  dismiss,
  message,
  variant = "success",
}) => {
  const [subscribed, setSubscribed] = useState<ToastItem[]>(() => [...globalToasts]);

  useEffect(() => {
    if (propToasts !== undefined) return;
    const listener: ToastListener = (next) => setSubscribed(next);
    toastListeners.add(listener);
    setSubscribed([...globalToasts]);
    return () => {
      toastListeners.delete(listener);
    };
  }, [propToasts]);

  const items: ToastItem[] =
    propToasts !== undefined
      ? propToasts
      : message
        ? [{ id: "inline-toast", message, variant }]
        : subscribed;

  const handleDismiss = onDismiss || dismissToast || dismiss || dismissGlobalToast;

  return (
    <div
      aria-live="polite"
      className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)] pointer-events-none"
    >
      <AnimatePresence>
        {items.map((t) => {
          const v = t.variant || t.type || "success";
          return (
            <motion.div
              key={t.id}
              initial={{ opacity: 0, y: 16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.96 }}
              className="pointer-events-auto flex items-center gap-2.5 rounded-xl border border-brand-border bg-brand-surface text-brand-ink px-4 py-3 shadow-xl"
            >
              {v === "error" || v === "danger" ? (
                <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
              ) : v === "info" || v === "warning" ? (
                <Info className="w-4 h-4 text-brand-primary shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
              )}
              <span className="text-xs sm:text-sm font-medium flex-1">{t.message}</span>
              <button
                type="button"
                onClick={() => handleDismiss(t.id)}
                aria-label="Fermer la notification"
                className="p-1 text-brand-muted hover:text-brand-ink cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
};
`,

    // 10. EmptyState (Senior Frontend standard)
    "src/components/ui/EmptyState.tsx": `import React from "react";
import { Inbox } from "lucide-react";
import { Button } from "./Button";
import { cn, renderSafeIcon } from "../../lib/cn";

export const EmptyState: React.FC<{
  icon?: any;
  title?: React.ReactNode;
  description?: React.ReactNode;
  actionLabel?: string;
  onAction?: () => void;
  action?: React.ReactNode;
  className?: string;
  children?: React.ReactNode;
}> = ({ icon, title = "Aucun résultat", description = "", actionLabel, onAction, action, className, children }) => {
  const safeIcon = renderSafeIcon(icon, "w-6 h-6 shrink-0");
  return (
    <div
      className={cn(
        "rounded-2xl border border-dashed border-brand-border bg-brand-surface/70 px-6 py-12 text-center flex flex-col items-center justify-center gap-3",
        className
      )}
    >
      <div className="w-12 h-12 rounded-2xl bg-brand-primary/15 text-brand-primary flex items-center justify-center">
        {safeIcon || <Inbox className="w-6 h-6" />}
      </div>
      <div className="space-y-1 max-w-sm">
        {title && <h3 className="text-base font-display font-bold text-brand-ink">{title}</h3>}
        {description && <p className="text-sm text-brand-muted">{description}</p>}
      </div>
      {actionLabel && onAction && (
        <Button variant="primary" size="sm" onClick={onAction} className="mt-1">
          {actionLabel}
        </Button>
      )}
      {action}
      {children}
    </div>
  );
};
`,

    // 11. StatCard (SaaS KPI with animated NumberTicker)
    "src/components/ui/StatCard.tsx": `import React from "react";
import { TrendingUp, TrendingDown } from "lucide-react";
import { NumberTicker } from "./MagicEffects";
import { cn, renderSafeIcon } from "../../lib/cn";

export const StatCard: React.FC<{
  label?: React.ReactNode;
  title?: React.ReactNode;
  value?: number | string;
  prefix?: string;
  suffix?: string;
  trend?: string | number;
  change?: string | number;
  trendUp?: boolean;
  icon?: any;
  subtitle?: string;
  description?: string;
  className?: string;
}> = ({
  label,
  title,
  value = 0,
  prefix,
  suffix,
  trend,
  change,
  trendUp = true,
  icon,
  subtitle,
  description,
  className,
}) => {
  const safeIcon = renderSafeIcon(icon, "w-5 h-5 shrink-0");
  const displayLabel = label ?? title ?? "";
  const displayTrend = trend ?? change;
  const displaySub = subtitle ?? description;
  return (
    <div
      className={cn(
        "rounded-2xl border border-brand-border bg-brand-surface p-5 shadow-sm hover:border-brand-primary/40 transition-colors",
        className
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <span className="text-xs font-semibold uppercase tracking-wider text-brand-muted">{displayLabel}</span>
        {safeIcon && (
          <span className="w-9 h-9 rounded-xl bg-brand-primary/15 text-brand-primary flex items-center justify-center shrink-0">
            {safeIcon}
          </span>
        )}
      </div>
      <div className="mt-3 flex items-baseline gap-2.5 flex-wrap">
        <span className="text-2xl sm:text-3xl font-display font-bold tracking-tight text-brand-ink font-mono">
          {typeof value === "number" && Number.isFinite(value) ? (
            <NumberTicker value={value} prefix={prefix} suffix={suffix} />
          ) : (
            \`\${prefix || ""}\${value ?? ""}\${suffix || ""}\`
          )}
        </span>
        {displayTrend !== undefined && displayTrend !== "" && (
          <span
            className={cn(
              "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold",
              trendUp
                ? "bg-emerald-500/15 text-[color:var(--sem-success)]"
                : "bg-rose-500/15 text-[color:var(--sem-danger)]"
            )}
          >
            {trendUp ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
            {String(displayTrend)}
          </span>
        )}
      </div>
      {displaySub && <p className="mt-1.5 text-xs text-brand-muted">{displaySub}</p>}
    </div>
  );
};
`,

    // 12. BentoGrid (Magic UI / Aceternity asymmetric grid)
    "src/components/ui/BentoGrid.tsx": `import React from "react";
import { ArrowUpRight } from "lucide-react";
import { cn, renderSafeIcon } from "../../lib/cn";
import { Badge } from "./Badge";

export const BentoGrid: React.FC<React.HTMLAttributes<HTMLDivElement> & { children?: React.ReactNode }> = ({
  children,
  className,
  ...props
}) => (
  <div className={cn("grid grid-cols-1 md:grid-cols-12 gap-5", className)} {...props}>
    {children}
  </div>
);

const SPAN_CLASSES: Record<number, string> = {
  2: "md:col-span-8",
  3: "md:col-span-3",
  4: "md:col-span-4",
  5: "md:col-span-5",
  6: "md:col-span-6",
  7: "md:col-span-7",
  8: "md:col-span-8",
  9: "md:col-span-9",
  12: "md:col-span-12",
};

export const BentoCard: React.FC<{
  colSpan?: number;
  rowSpan?: number;
  title?: React.ReactNode;
  description?: React.ReactNode;
  badge?: string;
  image?: string;
  icon?: any;
  cta?: string;
  onClick?: () => void;
  className?: string;
  children?: React.ReactNode;
}> = ({ colSpan = 6, rowSpan, title, description, badge, image, icon, cta, onClick, className, children }) => {
  const safeIcon = renderSafeIcon(icon, "w-5 h-5 shrink-0");
  return (
    <article
      onClick={onClick}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
      className={cn(
        "group relative overflow-hidden rounded-2xl border border-brand-border bg-brand-surface flex flex-col justify-between transition-all duration-300 hover:-translate-y-1 hover:border-brand-primary/50 hover:shadow-xl hover:shadow-brand-primary/10",
        SPAN_CLASSES[colSpan] || "md:col-span-6",
        rowSpan === 2 && "md:row-span-2",
        onClick && "cursor-pointer",
        className
      )}
    >
      {image && (
        <div className="relative h-48 sm:h-56 w-full overflow-hidden border-b border-brand-border/60">
          <img
            src={image}
            alt={typeof title === "string" ? title : "Visuel"}
            className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-brand-surface/70 via-transparent to-transparent" />
        </div>
      )}
      <div className="p-6 flex-1 flex flex-col justify-between gap-4">
        <div className="space-y-2.5">
          {(safeIcon || badge) && (
            <div className="flex items-center justify-between gap-2">
              {safeIcon && (
                <span className="w-10 h-10 rounded-xl bg-brand-primary/15 text-brand-primary flex items-center justify-center">
                  {safeIcon}
                </span>
              )}
              {badge && <Badge variant="accent">{badge}</Badge>}
            </div>
          )}
          {title && <h3 className="text-lg sm:text-xl font-display font-bold text-brand-ink tracking-tight">{title}</h3>}
          {description && <p className="text-sm text-brand-muted leading-relaxed">{description}</p>}
          {children}
        </div>
        {cta && (
          <div className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-primary">
            <span>{cta}</span>
            <ArrowUpRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
          </div>
        )}
      </div>
    </article>
  );
};
`,

    // 13. MagicEffects (SpotlightCard, BorderBeamCard, GridPatternBackground, Marquee, NumberTicker, GradientText)
    "src/components/ui/MagicEffects.tsx": `import React, { useEffect, useRef, useState } from "react";
import { useInView } from "framer-motion";
import { cn, renderSafeNode } from "../../lib/cn";

export const SpotlightCard: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className,
  children,
  onMouseMove,
  ...props
}) => {
  const [pos, setPos] = useState({ x: 50, y: 50, active: false });

  return (
    <div
      onMouseMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        setPos({ x: e.clientX - rect.left, y: e.clientY - rect.top, active: true });
        onMouseMove?.(e);
      }}
      onMouseLeave={() => setPos((p) => ({ ...p, active: false }))}
      className={cn(
        "relative overflow-hidden rounded-2xl border border-brand-border bg-brand-surface text-brand-ink transition-colors duration-200 hover:border-brand-primary/50",
        className
      )}
      {...props}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-px transition-opacity duration-300"
        style={{
          opacity: pos.active ? 1 : 0,
          background: \`radial-gradient(380px circle at \${pos.x}px \${pos.y}px, color-mix(in srgb, var(--brand-primary) 16%, transparent), transparent 65%)\`,
        }}
      />
      <div className="relative z-10">{children}</div>
    </div>
  );
};

export const BorderBeamCard: React.FC<React.HTMLAttributes<HTMLDivElement> & { children?: React.ReactNode }> = ({
  children,
  className,
  ...props
}) => (
  <div
    className={cn(
      "relative rounded-2xl p-[1.5px] bg-gradient-to-r from-brand-primary via-brand-accent to-brand-primary animate-border-flow shadow-lg shadow-brand-primary/15",
      className
    )}
    {...props}
  >
    <div className="rounded-[14.5px] bg-brand-surface text-brand-ink h-full w-full overflow-hidden">{children}</div>
  </div>
);

export const GridPatternBackground: React.FC<
  React.HTMLAttributes<HTMLDivElement> & {
    variant?: "grid" | "dots" | (string & {});
    children?: React.ReactNode;
  }
> = ({ variant = "grid", className, children, ...props }) => {
  const patternStyle =
    variant === "dots"
      ? {
          backgroundImage: "radial-gradient(var(--brand-border) 1.2px, transparent 1.2px)",
          backgroundSize: "24px 24px",
          maskImage: "radial-gradient(ellipse 80% 70% at 50% 30%, black 40%, transparent 100%)",
        }
      : {
          backgroundImage:
            "linear-gradient(to right, var(--brand-border) 1px, transparent 1px), linear-gradient(to bottom, var(--brand-border) 1px, transparent 1px)",
          backgroundSize: "44px 44px",
          maskImage: "radial-gradient(ellipse 85% 75% at 50% 25%, black 35%, transparent 100%)",
        };

  // Mode calque auto-fermant (<GridPatternBackground variant="dots" className="absolute inset-0" />)
  if (children === undefined || children === null) {
    return (
      <div
        aria-hidden="true"
        className={cn("pointer-events-none absolute inset-0 opacity-40", className)}
        style={patternStyle}
        {...props}
      />
    );
  }

  return (
    <div className={cn("relative overflow-hidden", className)} {...props}>
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-40" style={patternStyle} />
      <div className="relative z-10">{children}</div>
    </div>
  );
};

export const Marquee: React.FC<{
  items?: any[];
  durationSeconds?: number;
  className?: string;
  children?: React.ReactNode;
}> = ({ items = [], durationSeconds = 26, className, children }) => {
  const safeItems = Array.isArray(items) ? items : [];
  if (safeItems.length === 0 && !children) return null;
  return (
    <div
      className={cn("relative overflow-hidden w-full", className)}
      style={{
        maskImage: "linear-gradient(to right, transparent, black 8%, black 92%, transparent)",
      }}
    >
      <div
        className="animate-dkd-marquee gap-4 items-center"
        style={{ ["--marquee-duration" as any]: \`\${durationSeconds}s\` }}
      >
        {safeItems.length > 0 ? (
          [...safeItems, ...safeItems].map((item, idx) => (
            <div key={idx} className="shrink-0">
              {typeof item === "string" || typeof item === "number" ? (
                <span className="inline-flex items-center px-3.5 py-1.5 rounded-full border border-brand-border bg-brand-surface text-brand-ink text-xs sm:text-sm font-medium whitespace-nowrap shadow-sm">
                  {item}
                </span>
              ) : (
                renderSafeNode(item)
              )}
            </div>
          ))
        ) : (
          <>
            <div className="flex items-center gap-4 shrink-0">{children}</div>
            <div className="flex items-center gap-4 shrink-0">{children}</div>
          </>
        )}
      </div>
    </div>
  );
};

export const NumberTicker: React.FC<{
  value?: number | string;
  prefix?: string;
  suffix?: string;
  decimals?: number;
  className?: string;
}> = ({ value = 0, prefix = "", suffix = "", decimals, className }) => {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, amount: "some" });
  const numericTarget = typeof value === "number" ? value : Number(String(value ?? "0").replace(/[^0-9.-]/g, ""));
  const safeTarget = Number.isFinite(numericTarget) ? numericTarget : 0;
  const inferredDecimals =
    typeof decimals === "number"
      ? decimals
      : Number.isInteger(safeTarget)
        ? 0
        : Math.min(2, (String(safeTarget).split(".")[1] || "").length || 1);
  const [display, setDisplay] = useState(0);

  useEffect(() => {
    if (!inView) return;
    const duration = 900;
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(safeTarget * eased);
      if (progress < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [inView, safeTarget]);

  const formatted = display.toLocaleString("fr-FR", {
    minimumFractionDigits: inferredDecimals,
    maximumFractionDigits: inferredDecimals,
  });

  return (
    <span ref={ref} className={className}>
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
};

export const GradientText: React.FC<React.HTMLAttributes<HTMLSpanElement> & { children?: React.ReactNode }> = ({
  children,
  className,
  ...props
}) => (
  <span
    className={cn(
      "bg-gradient-to-r from-brand-primary via-brand-accent to-brand-primary bg-clip-text text-transparent",
      className
    )}
    {...props}
  >
    {children}
  </span>
);

export const GlassCard: React.FC<
  React.HTMLAttributes<HTMLDivElement> & {
    variant?: "auto" | "dark-overlay" | "light-overlay";
    children?: React.ReactNode;
  }
> = ({ variant = "auto", className, children, ...props }) => {
  const variantCls =
    variant === "dark-overlay"
      ? "bg-white/10 backdrop-blur-md border border-white/15 text-white shadow-2xl shadow-black/25"
      : variant === "light-overlay"
        ? "bg-white/80 backdrop-blur-md border border-black/10 text-slate-900 shadow-xl shadow-black/5"
        : "glass-card text-brand-ink shadow-xl shadow-brand-primary/5";
  return (
    <div className={cn("relative overflow-hidden rounded-2xl p-6 transition-all duration-300", variantCls, className)} {...props}>
      {children}
    </div>
  );
};

export const AmbientGlow: React.FC<{
  position?: "top-left" | "top-right" | "center" | "bottom";
  color?: "primary" | "accent";
  className?: string;
}> = ({ position = "top-right", color = "primary", className }) => {
  const posCls =
    position === "top-left"
      ? "-top-24 -left-24"
      : position === "bottom"
        ? "-bottom-28 left-1/2 -translate-x-1/2"
        : position === "center"
          ? "top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2"
          : "-top-24 -right-24";
  const colorVar = color === "accent" ? "var(--brand-accent)" : "var(--brand-primary)";
  return (
    <div
      aria-hidden="true"
      className={cn("pointer-events-none absolute w-[420px] h-[420px] rounded-full blur-3xl opacity-20", posCls, className)}
      style={{
        background: \`radial-gradient(circle, \${colorVar} 0%, transparent 70%)\`,
      }}
    />
  );
};
`,

    // 14. MotionPrimitives (reduced-motion safe)
    "src/components/ui/MotionPrimitives.tsx": `import React from "react";
import { motion, useReducedMotion } from "framer-motion";
import { cn } from "../../lib/cn";

export const FadeInSection: React.FC<{
  children?: React.ReactNode;
  className?: string;
  delay?: number;
  id?: string;
  style?: React.CSSProperties;
}> = ({ children, className, delay = 0, id, style }) => {
  const reduced = useReducedMotion();
  return (
    <motion.div
      id={id}
      style={style}
      initial={reduced ? { opacity: 1 } : { opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: "some" }}
      transition={{ duration: reduced ? 0 : 0.48, delay, ease: [0.22, 1, 0.36, 1] }}
      className={className}
    >
      {children}
    </motion.div>
  );
};

export const StaggerGrid: React.FC<{
  children?: React.ReactNode;
  className?: string;
  id?: string;
  style?: React.CSSProperties;
}> = ({ children, className, id, style }) => (
  <motion.div
    id={id}
    style={style}
    initial="hidden"
    whileInView="visible"
    viewport={{ once: true, amount: "some" }}
    variants={{
      hidden: {},
      visible: { transition: { staggerChildren: 0.065 } },
    }}
    className={className}
  >
    {children}
  </motion.div>
);

export const StaggerItem: React.FC<{
  children?: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
}> = ({ children, className, style }) => (
  <motion.div
    style={style}
    variants={{
      hidden: { opacity: 0, y: 16 },
      visible: { opacity: 1, y: 0, transition: { duration: 0.4, ease: [0.22, 1, 0.36, 1] } },
    }}
    className={className}
  >
    {children}
  </motion.div>
);

export const HoverLiftCard: React.FC<{
  children?: React.ReactNode;
  className?: string;
  onClick?: () => void;
  style?: React.CSSProperties;
}> = ({ children, className, onClick, style }) => (
  <motion.div
    style={style}
    whileHover={{ y: -4 }}
    transition={{ type: "spring", stiffness: 320, damping: 24 }}
    onClick={onClick}
    className={cn(
      "rounded-2xl border border-brand-border bg-brand-surface text-brand-ink shadow-sm hover:shadow-xl hover:shadow-brand-primary/10 transition-shadow",
      className
    )}
  >
    {children}
  </motion.div>
);
`,

    // 15. Skeleton
    "src/components/ui/Skeleton.tsx": `import React from "react";
import { cn } from "../../lib/cn";

export const Skeleton: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({ className, ...props }) => (
  <div className={cn("animate-pulse rounded-xl bg-brand-border/60", className)} {...props} />
);
`,

    // Barrel unique @/components/ui (élimine 100 % des erreurs TS2307 sur les chemins relatifs)
    "src/components/ui/index.ts": `export { Button } from "./Button";
export type { ButtonProps } from "./Button";
export { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from "./Card";
export { Badge } from "./Badge";
export type { BadgeProps } from "./Badge";
export { Input, Textarea, Select } from "./Input";
export type { InputProps, TextareaProps, SelectProps } from "./Input";
export { Tabs, TabsList, TabsTrigger, TabsContent } from "./Tabs";
export { Modal } from "./Modal";
export { Drawer } from "./Drawer";
export { Accordion } from "./Accordion";
export type { AccordionItem } from "./Accordion";
export { ToastBanner, useToastState } from "./Toast";
export type { ToastItem } from "./Toast";
export { EmptyState } from "./EmptyState";
export { StatCard } from "./StatCard";
export { BentoGrid, BentoCard } from "./BentoGrid";
export {
  SpotlightCard,
  BorderBeamCard,
  GridPatternBackground,
  Marquee,
  NumberTicker,
  GradientText,
  GlassCard,
  AmbientGlow,
} from "./MagicEffects";
export { FadeInSection, StaggerGrid, StaggerItem, HoverLiftCard } from "./MotionPrimitives";
export { Skeleton } from "./Skeleton";
`,

    "src/App.tsx": `import React from "react";

export default function App() {
  return (
    <div className="min-h-screen bg-brand-bg bg-atmosphere text-brand-ink flex items-center justify-center p-6">
      <div className="text-center space-y-2">
        <h1 className="text-2xl font-display font-bold">${safeTitle}</h1>
        <p className="text-sm text-brand-muted">Initialisation de votre application…</p>
      </div>
    </div>
  );
}
`,
  };
}
