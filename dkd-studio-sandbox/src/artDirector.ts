/**
 * ============================================================================
 * DKD STUDIO — PASSE 1 : DIRECTEUR ARTISTIQUE + PASSE 3 : CODE REVIEWER
 * ============================================================================
 * Méthode professionnelle en 2 temps (+ seconde passe d'audit silencieuse) :
 *  - Passe 1 (Directeur Artistique) : conçoit un Blueprint JSON complet
 *    (style ui-ux-pro-max, palette hex WCAG AA, paire Google Fonts, sections,
 *    vrais textes marketing français, visuels Flux, composants Magic UI/shadcn)
 *    AVANT que l'agent ne commence à coder.
 *  - Passe 3 (Code Reviewer) : audite automatiquement le code généré selon
 *    skills/code-reviewer/SKILL.md & skills/senior-frontend/SKILL.md (boutons
 *    morts, Lorem ipsum, alert(), URLs externes, contrastes cassés).
 * ============================================================================
 */

import { Env, StudioModelConfig } from "./types";
import { runLlmAgentTurn } from "./llmProvider";
import { BrandThemeTokens, DEFAULT_BRAND_THEME } from "./goldenTemplate";
import { DesignSystemPreset } from "./designSystems";
import { getArtDirectorKnowledgeBase } from "./skills";

export interface DesignSectionBrief {
  name: string;
  headline: string;
  subcopy: string;
  cta?: string;
}

export interface DesignImageBrief {
  filename: string;
  prompt: string;
}

export interface DesignBlueprint {
  brandName: string;
  visualDirection: string;
  signatureElement: string;
  theme: BrandThemeTokens;
  sections: DesignSectionBrief[];
  microInteractions: string[];
  imagesToGenerate: DesignImageBrief[];
  recommendedComponents: string[];
}

export interface ArtDirectorResult {
  blueprint: DesignBlueprint;
  formattedMarkdown: string;
  promptTokens: number;
  completionTokens: number;
  modelUsed: string;
  tokensPerCredit: number;
}

const ALLOWED_GOOGLE_FONTS = new Set([
  "Playfair Display",
  "Instrument Serif",
  "Space Grotesk",
  "Bricolage Grotesque",
  "Syne",
  "Outfit",
  "Plus Jakarta Sans",
  "DM Sans",
  "JetBrains Mono",
]);

function isValidHex(hex: unknown): hex is string {
  return typeof hex === "string" && /^#[0-9a-fA-F]{6}$/.test(hex.trim());
}

function hexChroma(hex: string): number {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return Math.max(r, g, b) - Math.min(r, g, b);
}

export function isDarkHex(hex: string): boolean {
  if (!isValidHex(hex)) return false;
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luma < 110;
}

function pickFallbackPaletteForPrompt(prompt: string): BrandThemeTokens {
  const p = String(prompt || "").toLowerCase();
  if (/\b(restaurant|caf[eé]|boulangerie|cuisine|plat|food|immobilier|archi|artisan)\b/i.test(p)) {
    return {
      displayFont: "Playfair Display",
      bodyFont: "Plus Jakarta Sans",
      bg: "#FAF6F0",
      surface: "#FFFFFF",
      ink: "#291D16",
      muted: "#6E5A4F",
      primary: "#C2410C",
      primaryFg: "#FFFFFF",
      accent: "#0D9488",
      border: "#E8DFD5",
    };
  }
  if (/\b(finance|banque|budget|comptab|investissement|[eé]cologie|agri|bio|sant[eé]|clinique)\b/i.test(p)) {
    return {
      displayFont: "Space Grotesk",
      bodyFont: "DM Sans",
      bg: "#06130E",
      surface: "#0C2119",
      ink: "#ECFDF5",
      muted: "#86B3A0",
      primary: "#10B981",
      primaryFg: "#042F2E",
      accent: "#F59E0B",
      border: "#1B3B2E",
    };
  }
  if (/\b(mode|luxe|bijou|beaut[eé]|parfum|cosm[eé]tique|h[oô]tel|mariage)\b/i.test(p)) {
    return {
      displayFont: "Playfair Display",
      bodyFont: "DM Sans",
      bg: "#140D10",
      surface: "#1F1519",
      ink: "#FDF8F6",
      muted: "#BCA8AE",
      primary: "#BE123C",
      primaryFg: "#FFFFFF",
      accent: "#EAB308",
      border: "#36242B",
    };
  }
  if (/\b(dashboard|saas|analytics|ia|tech|dev|agence|startup|crm|erp|stock)\b/i.test(p)) {
    return {
      displayFont: "Space Grotesk",
      bodyFont: "DM Sans",
      bg: "#070B14",
      surface: "#0F172A",
      ink: "#F8FAFC",
      muted: "#94A3B8",
      primary: "#3B82F6",
      primaryFg: "#FFFFFF",
      accent: "#06B6D4",
      border: "#1E293B",
    };
  }
  if (/\b(boutique|shop|e-?commerce|magasin|panier|sport|voyage|tourisme)\b/i.test(p)) {
    return {
      displayFont: "Bricolage Grotesque",
      bodyFont: "Plus Jakarta Sans",
      bg: "#F6F8FC",
      surface: "#FFFFFF",
      ink: "#0F172A",
      muted: "#475569",
      primary: "#1D4ED8",
      primaryFg: "#FFFFFF",
      accent: "#F43F5E",
      border: "#E2E8F0",
    };
  }
  return { ...DEFAULT_BRAND_THEME };
}

function sanitizeFont(raw: unknown, fallback: string): string {
  const s = String(raw || "").replace(/["']/g, "").trim();
  if (ALLOWED_GOOGLE_FONTS.has(s)) return s;
  for (const allowed of ALLOWED_GOOGLE_FONTS) {
    if (allowed.toLowerCase() === s.toLowerCase()) return allowed;
  }
  return fallback;
}

function validateAndNormalizeTheme(
  rawPalette: any,
  rawTypo: any,
  prompt: string,
  presetTheme?: BrandThemeTokens
): BrandThemeTokens {
  const fb = presetTheme || pickFallbackPaletteForPrompt(prompt);
  const userWantsMono = /\b(noir et blanc|black and white|monochrome|n&b)\b/i.test(prompt);

  const bg = isValidHex(rawPalette?.bg) ? rawPalette.bg.trim() : fb.bg;
  const surface = isValidHex(rawPalette?.surface) ? rawPalette.surface.trim() : fb.surface;
  const ink = isValidHex(rawPalette?.ink) ? rawPalette.ink.trim() : fb.ink;
  const muted = isValidHex(rawPalette?.muted) ? rawPalette.muted.trim() : fb.muted;
  let primary = isValidHex(rawPalette?.primary) ? rawPalette.primary.trim() : fb.primary;
  let primaryFg = isValidHex(rawPalette?.primaryFg) ? rawPalette.primaryFg.trim() : fb.primaryFg;
  let accent = isValidHex(rawPalette?.accent) ? rawPalette.accent.trim() : fb.accent;
  const border = isValidHex(rawPalette?.border) ? rawPalette.border.trim() : fb.border;

  // Garde-fou anti-monochrome : si le modèle choisit un primary gris/noir/blanc alors que l'utilisateur n'a pas demandé N&B
  if (!userWantsMono && hexChroma(primary) < 55) {
    primary = fb.primary;
    primaryFg = fb.primaryFg;
  }
  if (!userWantsMono && hexChroma(accent) < 45) {
    accent = fb.accent;
  }

  // Garde-fou cohérence fond / texte (évite texte foncé sur fond foncé ou clair sur fond clair)
  const bgDark = isDarkHex(bg);
  const inkDark = isDarkHex(ink);
  const safeInk = bgDark === inkDark ? (bgDark ? "#F8FAFC" : "#0F172A") : ink;
  const safeSurface = isDarkHex(surface) !== bgDark ? (bgDark ? "#111827" : "#FFFFFF") : surface;

  return {
    displayFont: sanitizeFont(rawTypo?.displayFont, fb.displayFont),
    bodyFont: sanitizeFont(rawTypo?.bodyFont, fb.bodyFont),
    bg,
    surface: safeSurface,
    ink: safeInk,
    muted,
    primary,
    primaryFg,
    accent,
    border,
  };
}

function formatBlueprintForDeveloper(bp: DesignBlueprint): string {
  const sectionsText =
    bp.sections.length > 0
      ? bp.sections
          .map(
            (s, i) =>
              `${i + 1}. **${s.name}** — Titre : « ${s.headline} » | Texte : ${s.subcopy}${s.cta ? ` | CTA : [${s.cta}]` : ""}`
          )
          .join("\n")
      : "1. Hero immersif → 2. Preuve sociale Marquee → 3. Bento Grid / Catalogue → 4. Détails interactifs → 5. FAQ / Contact → 6. Footer";

  const imagesText =
    bp.imagesToGenerate.length > 0
      ? bp.imagesToGenerate
          .map((img) => `- \`generate_image(filename: "${img.filename}", prompt: "${img.prompt}")\` → \`src="./images/${img.filename}.jpg"\``)
          .join("\n")
      : '- Génère 2 visuels Flux cohérents (`hero-main`, `showcase-1`) via `generate_image`.';

  return `### PLAN DIRECTEUR ARTISTIQUE (VERROUILLÉ — DÉJÀ APPLIQUÉ DANS \`src/index.css\`)
- **Marque / Projet** : ${bp.brandName}
- **Direction Artistique** : ${bp.visualDirection}
- **Élément Différenciateur Waouh** : ${bp.signatureElement}
- **Palette \`:root\` active** : Fond \`${bp.theme.bg}\` · Surface \`${bp.theme.surface}\` · Texte \`${bp.theme.ink}\` · Marque \`${bp.theme.primary}\` · Accent \`${bp.theme.accent}\` · Bordure \`${bp.theme.border}\`
- **Typographie active** : Titres \`${bp.theme.displayFont}\` (\`font-display\`) + Corps \`${bp.theme.bodyFont}\`
- **Composants UI/Magic pré-installés à utiliser prioritairement** : ${bp.recommendedComponents.join(", ")}

#### Architecture & Vrais Textes Marketing (Zéro Lorem Ipsum)
${sectionsText}

#### Micro-Interactions Obligatoires (Zéro Bouton Mort)
${bp.microInteractions.map((m) => `- ${m}`).join("\n")}

#### Visuels Flux à Générer
${imagesText}`;
}

/**
 * PASSE 1 INVISIBLE : Directeur Artistique (rapide, JSON strict, coût très faible).
 */
export async function runArtDirectorPass(params: {
  env: Env;
  candidates: StudioModelConfig[];
  userPrompt: string;
  projectName: string;
  designSystem?: DesignSystemPreset;
}): Promise<ArtDirectorResult | null> {
  const { env, candidates, userPrompt, projectName, designSystem } = params;
  if (!candidates.length) return null;

  const knowledge = getArtDirectorKnowledgeBase();
  const dsAnchor = designSystem
    ? `\n### DESIGN SYSTEM OPEN DESIGN VERROUILLÉ POUR CE PROJET (${designSystem.name} — inspiré de ${designSystem.inspiredBy})\n${designSystem.designMd}\nPalette de référence : ${JSON.stringify(designSystem.theme)}\nRespecte cette direction visuelle et ses tokens (tu peux affiner légèrement si pertinent, mais reste fidèle au style demandé par l'utilisateur).\n`
    : "";

  const sysPrompt = `Tu es un **Directeur Artistique Senior (style Open Design / Stripe / Linear / Airbnb / Claude Frontend-Design)**.
Ta mission unique : concevoir le **Blueprint de Design** précis en JSON STRICT avant que l'ingénieur ne code l'application.
${dsAnchor}
${knowledge}

### POLICES GOOGLE FONTS AUTORISÉES UNIQUEMENT (JAMAIS Inter, Roboto, Arial)
"Playfair Display", "Instrument Serif", "Space Grotesk", "Bricolage Grotesque", "Syne", "Outfit", "Plus Jakarta Sans", "DM Sans", "JetBrains Mono"

### COMPOSANTS PRÉ-INSTALLÉS DISPONIBLES
Button, Card, Badge, Input, Tabs, Modal, Drawer, Accordion, ToastBanner, EmptyState, StatCard, BentoGrid, BentoCard, SpotlightCard, BorderBeamCard, GridPatternBackground, Marquee, NumberTicker, GradientText, FadeInSection, StaggerGrid, HoverLiftCard

Réponds UNIQUEMENT par un objet JSON valide (sans markdown, sans texte autour) respectant ce schéma exact :
{
  "brandName": "Nom de marque crédible",
  "visualDirection": "Nom du style + ambiance (ex: Marketplace Haute Densité Orange & Encre)",
  "signatureElement": "Le point focal visuel mémorable (1 phrase)",
  "palette": {
    "bg": "#HEX6",
    "surface": "#HEX6",
    "ink": "#HEX6",
    "muted": "#HEX6",
    "primary": "#HEX6",
    "primaryFg": "#HEX6",
    "accent": "#HEX6",
    "border": "#HEX6"
  },
  "typography": {
    "displayFont": "Space Grotesk",
    "bodyFont": "Plus Jakarta Sans"
  },
  "sections": [
    { "name": "Hero", "headline": "Titre percutant en français", "subcopy": "Sous-titre concret", "cta": "Action principale" }
  ],
  "microInteractions": ["Interaction réelle 1", "Interaction réelle 2", "Interaction réelle 3"],
  "imagesToGenerate": [
    { "filename": "hero-main", "prompt": "Detailed editorial photography prompt in English, crisp lighting, ultra-clean composition" }
  ],
  "recommendedComponents": ["GridPatternBackground", "BentoGrid", "SpotlightCard", "Tabs", "Drawer", "NumberTicker", "ToastBanner"]
}`;

  try {
    const turn = await runLlmAgentTurn({
      env,
      candidates,
      messages: [
        { role: "system", content: sysPrompt },
        {
          role: "user",
          content: `Projet : "${projectName}"\nDemande de l'utilisateur : "${userPrompt.slice(0, 1500)}"\n\nGénère le Blueprint de Design JSON complet (5 à 6 sections avec vrais textes français, 2 à 3 prompts d'images Flux en anglais, palette WCAG AA colorée adaptée au secteur).`,
        },
      ],
      tools: [],
      temperature: 0.35,
    });

    const raw = String(turn.text || "").trim();
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    let parsed: any = null;
    if (start >= 0 && end > start) {
      try {
        parsed = JSON.parse(raw.slice(start, end + 1));
      } catch {
        parsed = null;
      }
    }

    const theme = validateAndNormalizeTheme(parsed?.palette, parsed?.typography, userPrompt, designSystem?.theme);
    const sections: DesignSectionBrief[] = Array.isArray(parsed?.sections)
      ? parsed.sections
          .filter((s: any) => s && (s.name || s.headline))
          .slice(0, 7)
          .map((s: any) => ({
            name: String(s.name || "Section").slice(0, 50),
            headline: String(s.headline || "").slice(0, 140),
            subcopy: String(s.subcopy || "").slice(0, 220),
            cta: s.cta ? String(s.cta).slice(0, 50) : undefined,
          }))
      : [];

    const microInteractions: string[] = Array.isArray(parsed?.microInteractions)
      ? parsed.microInteractions.map(String).filter(Boolean).slice(0, 6)
      : [
          "Filtres / onglets interactifs avec Tabs animés et EmptyState si 0 résultat",
          "Modale ou tiroir latéral Drawer entièrement fonctionnel avec persistance localStorage",
          "Notifications ToastBanner sur chaque action utilisateur",
        ];

    const imagesToGenerate: DesignImageBrief[] = Array.isArray(parsed?.imagesToGenerate)
      ? parsed.imagesToGenerate
          .filter((img: any) => img?.prompt)
          .slice(0, 3)
          .map((img: any, idx: number) => ({
            filename:
              String(img.filename || `visual-${idx + 1}`)
                .toLowerCase()
                .replace(/[^a-z0-9-]+/g, "-")
                .replace(/^-+|-+$/g, "")
                .slice(0, 32) || `visual-${idx + 1}`,
            prompt: String(img.prompt).slice(0, 320),
          }))
      : [];

    const recommendedComponents: string[] = Array.isArray(parsed?.recommendedComponents)
      ? parsed.recommendedComponents.map(String).filter(Boolean).slice(0, 10)
      : designSystem?.recommendedComponents || [
          "GridPatternBackground",
          "BentoGrid",
          "SpotlightCard",
          "Tabs",
          "Modal",
          "Drawer",
          "NumberTicker",
          "ToastBanner",
        ];

    const blueprint: DesignBlueprint = {
      brandName: String(parsed?.brandName || projectName || "DKD Studio").slice(0, 60),
      visualDirection: String(
        parsed?.visualDirection || (designSystem ? `${designSystem.name} (${designSystem.inspiredBy})` : "Direction Artistique Moderne & Colorée")
      ).slice(0, 120),
      signatureElement: String(
        parsed?.signatureElement || "Hero éditorial asymétrique avec visuel HD et composants interactifs animés"
      ).slice(0, 200),
      theme,
      sections,
      microInteractions,
      imagesToGenerate,
      recommendedComponents,
    };

    return {
      blueprint,
      formattedMarkdown: formatBlueprintForDeveloper(blueprint),
      promptTokens: turn.promptTokens || 900,
      completionTokens: turn.completionTokens || 420,
      modelUsed: turn.modelUsed,
      tokensPerCredit: turn.tokensPerCredit || 1000,
    };
  } catch {
    // Fallback déterministe non-bloquant : applique toujours la palette du Design System Open Design détecté
    const theme = designSystem?.theme || pickFallbackPaletteForPrompt(userPrompt);
    const blueprint: DesignBlueprint = {
      brandName: projectName || "Studio App",
      visualDirection: designSystem
        ? `${designSystem.name} (${designSystem.inspiredBy})`
        : "Design Produit Moderne & Coloré",
      signatureElement: "Hero immersif avec visuels HD, grille moderne et interactions complètes",
      theme,
      sections: [],
      microInteractions: [
        "Filtres et onglets Tabs en temps réel avec EmptyState",
        "Modale / Drawer interactif avec persistance localStorage",
        "Feedback immédiat via ToastBanner",
      ],
      imagesToGenerate: [],
      recommendedComponents: designSystem?.recommendedComponents || [
        "GridPatternBackground",
        "BentoGrid",
        "SpotlightCard",
        "Tabs",
        "Drawer",
        "ToastBanner",
      ],
    };
    return {
      blueprint,
      formattedMarkdown: formatBlueprintForDeveloper(blueprint),
      promptTokens: 0,
      completionTokens: 0,
      modelUsed: "fallback-art-director",
      tokensPerCredit: 1000,
    };
  }
}

export interface CodeReviewIssue {
  severity: "error" | "warning";
  file: string;
  message: string;
}

/**
 * PASSE 3 SILENCIEUSE (0 token) : Audit statique inspiré de skills/code-reviewer/SKILL.md
 * & skills/senior-frontend/SKILL.md pour intercepter les vrais défauts avant livraison.
 */
export function runStaticCodeReviewAudit(
  files: Record<string, string>,
  isDarkTheme: boolean
): CodeReviewIssue[] {
  const issues: CodeReviewIssue[] = [];
  let userCodeFiles = 0;
  let usesPreinstalledUi = false;

  for (const [path, content] of Object.entries(files)) {
    if (!/^src\/.+\.(tsx|ts)$/.test(path)) continue;
    if (path.startsWith("src/components/ui/") || path === "src/main.tsx" || path === "src/lib/cn.ts") continue;

    userCodeFiles++;
    const code = String(content || "");

    if (
      /from\s+["']\.{1,2}\/.*components\/ui(?:\/|["'])/.test(code) ||
      /from\s+["']@\/components\/ui(?:\/|["'])/.test(code)
    ) {
      usesPreinstalledUi = true;
    }

    if (/lorem\s+ipsum/i.test(code)) {
      issues.push({
        severity: "error",
        file: path,
        message: "Texte 'Lorem ipsum' détecté : remplace par du vrai contenu métier en français.",
      });
    }

    if (/onClick=\{\s*\(\s*\)\s*=>\s*\{\s*\}\s*\}/.test(code)) {
      issues.push({
        severity: "error",
        file: path,
        message: "Bouton mort détecté (`onClick={() => {}}`) : câble une vraie action (état, Modal, Drawer ou ToastBanner).",
      });
    }

    if (/\bwindow\.(alert|confirm|prompt)\s*\(/.test(code) || /(?<!\w)(alert|confirm)\s*\(/.test(code)) {
      issues.push({
        severity: "warning",
        file: path,
        message: "Boîte de dialogue native `alert()`/`confirm()` détectée : utilise `<Modal />` ou `<ToastBanner />`.",
      });
    }

    if (/https?:\/\/(images\.unsplash\.com|via\.placeholder\.com|picsum\.photos|source\.unsplash\.com)/i.test(code)) {
      issues.push({
        severity: "error",
        file: path,
        message: "URL d'image externe placeholder détectée : utilise `generate_image()` et `src=\"./images/<nom>.jpg\"`.",
      });
    }

    if (isDarkTheme && /\bbg-white\b/.test(code) && !/\bbg-white\/\d/.test(code)) {
      issues.push({
        severity: "error",
        file: path,
        message: "Thème sombre actif mais `bg-white` en dur détecté : remplace par `bg-brand-surface` et `text-brand-ink` pour éviter un bloc blanc cassé.",
      });
    }
  }

  if (userCodeFiles > 0 && !usesPreinstalledUi) {
    issues.push({
      severity: "warning",
      file: "src/App.tsx",
      message: "Aucun composant pré-installé de `src/components/ui/` n'est importé : utilise Button, Card, Tabs, Drawer, BentoGrid, SpotlightCard ou ToastBanner.",
    });
  }

  return issues.slice(0, 8);
}
