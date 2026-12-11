/**
 * ============================================================================
 * DKD STUDIO — TEMPLATE DORÉ THÉMABLE « ZÉRO ERREUR » (NIVEAU CLAUDE / LOVABLE)
 * ============================================================================
 * Injecté automatiquement dans /workspace pour tout nouveau projet Web React :
 *  - Vite 5 + React 18 + TypeScript + Tailwind CSS v3 + framer-motion + Lucide + Recharts
 *  - Variables CSS de thème dynamiques (--brand-bg, --brand-surface, --brand-primary, --brand-accent)
 *    pour que TOUS les composants UI adoptent automatiquement la palette du site (fini le noir & blanc !)
 *  - Polices Google Fonts de caractère (Space Grotesk, Playfair Display, Plus Jakarta Sans, DM Sans)
 *  - Primitives d'animation fluides (FadeInSection, StaggerGrid, StaggerItem, HoverLiftCard)
 * ============================================================================
 */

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
          strict: true,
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
        serif: ['"Playfair Display"', "Georgia", "serif"],
        sans: ["var(--font-body)", '"Plus Jakarta Sans"', '"DM Sans"', "system-ui", "sans-serif"],
        mono: ['"JetBrains Mono"', "monospace"],
      },
      colors: {
        brand: {
          bg: "color-mix(in srgb, var(--brand-bg) calc(<alpha-value> * 100%), transparent)",
          surface: "color-mix(in srgb, var(--brand-surface) calc(<alpha-value> * 100%), transparent)",
          ink: "color-mix(in srgb, var(--brand-ink) calc(<alpha-value> * 100%), transparent)",
          muted: "color-mix(in srgb, var(--brand-muted) calc(<alpha-value> * 100%), transparent)",
          primary: "color-mix(in srgb, var(--brand-primary) calc(<alpha-value> * 100%), transparent)",
          primaryFg: "color-mix(in srgb, var(--brand-primary-fg) calc(<alpha-value> * 100%), transparent)",
          accent: "color-mix(in srgb, var(--brand-accent) calc(<alpha-value> * 100%), transparent)",
          border: "color-mix(in srgb, var(--brand-border) calc(<alpha-value> * 100%), transparent)",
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
      href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Playfair+Display:ital,wght@0,600;0,700;1,600&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Space+Grotesk:wght@500;600;700&display=swap"
      rel="stylesheet"
    />
  </head>
  <body class="antialiased">
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`,

    "src/index.css": `@tailwind base;
@tailwind components;
@tailwind utilities;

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
  }
  h1, h2, h3, .font-display {
    font-family: var(--font-display), "Space Grotesk", system-ui, sans-serif;
  }
}

.bg-atmosphere {
  background-image:
    radial-gradient(at 15% 10%, color-mix(in srgb, var(--brand-primary) 16%, transparent) 0px, transparent 52%),
    radial-gradient(at 88% 18%, color-mix(in srgb, var(--brand-accent) 14%, transparent) 0px, transparent 48%);
}

.glass-surface {
  background-color: color-mix(in srgb, var(--brand-surface) 82%, transparent);
  backdrop-filter: blur(14px);
}
`,

    "src/main.tsx": `import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./index.css";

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
  render() {
    if (this.state.error) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-slate-950 text-slate-100 p-6">
          <div className="max-w-lg w-full rounded-xl border border-rose-500/40 bg-slate-900 p-6 space-y-3">
            <h2 className="text-base font-bold text-rose-400">Erreur d&apos;exécution détectée</h2>
            <pre className="text-xs font-mono text-rose-200 whitespace-pre-wrap bg-slate-950 p-3 rounded-lg overflow-auto">
              {this.state.error.message}
            </pre>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </React.StrictMode>
);
`,

    "src/lib/cn.ts": `import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
`,

    "src/components/ui/Button.tsx": `import React from "react";
import { cn } from "../../lib/cn";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "accent" | "secondary" | "outline" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
}

export const Button: React.FC<ButtonProps> = ({
  variant = "primary",
  size = "md",
  className,
  style,
  children,
  ...props
}) => {
  const sizes = {
    sm: "h-8 px-3.5 text-xs rounded-lg gap-1.5",
    md: "h-10 px-4 text-sm rounded-xl gap-2",
    lg: "h-12 px-6 text-sm rounded-xl gap-2",
  };
  const variantClasses: Record<string, string> = {
    primary: "bg-brand-primary text-brand-primaryFg hover:opacity-90 shadow-md shadow-brand-primary/20 border border-transparent",
    accent: "bg-brand-accent text-white hover:opacity-90 shadow-md shadow-brand-accent/20 border border-transparent",
    secondary: "bg-brand-surface text-brand-ink hover:opacity-90 border border-brand-border shadow-sm",
    outline: "bg-transparent text-brand-ink hover:bg-brand-primary/10 border border-brand-border",
    ghost: "bg-transparent text-brand-ink hover:bg-brand-primary/10 border border-transparent",
    danger: "bg-rose-600 text-white hover:bg-rose-700 border border-rose-600",
  };
  return (
    <button
      style={style}
      className={cn(
        "inline-flex items-center justify-center font-semibold transition-all duration-200 cursor-pointer active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none",
        variantClasses[variant],
        sizes[size],
        className
      )}
      {...props}
    >
      {children}
    </button>
  );
};
`,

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

export const CardContent: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className,
  children,
  ...props
}) => (
  <div className={cn("p-5", className)} {...props}>
    {children}
  </div>
);
`,

    "src/components/ui/Badge.tsx": `import React from "react";
import { cn } from "../../lib/cn";

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: "primary" | "accent" | "neutral" | "success" | "warning" | "danger" | "info";
}

export const Badge: React.FC<BadgeProps> = ({
  variant = "primary",
  className,
  children,
  ...props
}) => {
  const styles = {
    primary: "bg-brand-primary/15 text-brand-primary border-brand-primary/25",
    accent: "bg-brand-accent/15 text-brand-accent border-brand-accent/30",
    neutral: "bg-brand-surface text-brand-muted border-brand-border",
    success: "bg-emerald-500/15 text-emerald-600 border-emerald-500/30",
    warning: "bg-amber-500/15 text-amber-600 border-amber-500/30",
    danger: "bg-rose-500/15 text-rose-600 border-rose-500/30",
    info: "bg-sky-500/15 text-sky-600 border-sky-500/30",
  };
  return (
    <span
      className={cn(
        "inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border",
        styles[variant],
        className
      )}
      {...props}
    >
      {children}
    </span>
  );
};
`,

    "src/components/ui/Modal.tsx": `import React, { useEffect } from "react";
import { X } from "lucide-react";

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}

export const Modal: React.FC<ModalProps> = ({ open, onClose, title, children }) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm" onClick={onClose} />
      <div className="relative z-10 w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl bg-brand-surface text-brand-ink border border-brand-border shadow-2xl">
        <div className="px-5 py-4 border-b border-brand-border flex items-center justify-between gap-3">
          <h3 className="text-base font-bold">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="p-1.5 rounded-lg text-brand-muted hover:bg-brand-primary/10 hover:text-brand-ink cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
};
`,

    "src/components/ui/MotionPrimitives.tsx": `import React from "react";
import { motion } from "framer-motion";
import { cn } from "../../lib/cn";

export const FadeInSection: React.FC<{
  children: React.ReactNode;
  className?: string;
  delay?: number;
}> = ({ children, className, delay = 0 }) => (
  <motion.div
    initial={{ opacity: 0, y: 18 }}
    whileInView={{ opacity: 1, y: 0 }}
    viewport={{ once: true, amount: "some" }}
    transition={{ duration: 0.5, delay, ease: [0.22, 1, 0.36, 1] }}
    className={className}
  >
    {children}
  </motion.div>
);

export const StaggerGrid: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className }) => (
  <motion.div
    initial="hidden"
    whileInView="visible"
    viewport={{ once: true, amount: "some" }}
    variants={{
      hidden: {},
      visible: { transition: { staggerChildren: 0.07 } },
    }}
    className={className}
  >
    {children}
  </motion.div>
);

export const StaggerItem: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className }) => (
  <motion.div
    variants={{
      hidden: { opacity: 0, y: 16 },
      visible: { opacity: 1, y: 0, transition: { duration: 0.42, ease: [0.22, 1, 0.36, 1] } },
    }}
    className={className}
  >
    {children}
  </motion.div>
);

export const HoverLiftCard: React.FC<{
  children: React.ReactNode;
  className?: string;
  onClick?: () => void;
}> = ({ children, className, onClick }) => (
  <motion.div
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
