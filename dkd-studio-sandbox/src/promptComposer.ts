/**
 * ============================================================================
 * DKD STUDIO — PROMPT COMPOSER HIÉRARCHISÉ & AUTO-CORRECTEUR D'IMPORTS
 * ============================================================================
 * Point d'entrée UNIQUE qui assemble un contexte propre, ordonné et sans aucun
 * doublon entre :
 *  1. Le Design System Open Design actif (`DESIGN.md` + `src/index.css`)
 *  2. Les règles condensées de nos fichiers `skills/*.md`
 *  3. Le catalogue unifié `@/components/ui` (import en 1 ligne)
 *  4. Les Public APIs pertinentes (uniquement si utiles)
 *
 * Contient aussi :
 *  - `autoFixTypeScriptImports()` : corrige automatiquement les chemins relatifs
 *    cassés (`./ui/...`, `../data/...`) en alias `@/...` avant écriture sur disque.
 *  - `extractExportedTypeSummary()` : renvoie à l'agent les interfaces & exports
 *    exacts de `mockData.ts` / `types.ts` pour éliminer les erreurs TS2339.
 * ============================================================================
 */

import { DesignSystemPreset } from "./designSystems";
import { PREINSTALLED_COMPONENTS_CATALOG } from "./goldenTemplate";
import { PublicApiEntry, formatPublicApisSummary } from "./publicApis";
import { buildFullStackBackendPromptContext } from "./phase6Enterprise";

export interface WorkspaceFileSummaryItem {
  path: string;
  size: number;
}

export interface ComposedPrompts {
  systemPrompt: string;
  userPrompt: string;
}

const PREINSTALLED_UI_MODULE_NAMES = new Set([
  "index",
  "Button",
  "Card",
  "Badge",
  "Input",
  "Tabs",
  "Modal",
  "Drawer",
  "Accordion",
  "Toast",
  "EmptyState",
  "StatCard",
  "Skeleton",
  "BentoGrid",
  "MagicEffects",
  "MotionPrimitives",
]);

/**
 * Corrige automatiquement les erreurs d'import relatif classiques (`./ui/Modal`, `../data/mockData`)
 * avant même d'écrire le fichier sur disque Linux -> 0 erreur TS2307 !
 * Préserve les composants personnalisés que l'agent crée dans `src/components/ui/MonWidget.tsx`.
 */
export function autoFixTypeScriptImports(relPath: string, content: string): string {
  if (!/\.(tsx?|jsx?)$/i.test(relPath)) return content;
  if (relPath.startsWith("src/components/ui/")) return content;

  let fixed = content;

  // 1. Corriger uniquement les imports ES vers les 15 composants pré-installés (ou le barrel ui) -> "@/components/ui"
  // Préserve intact tout composant personnalisé (ex: `./ui/ThemeToggle` dans un projet existant)
  fixed = fixed.replace(
    /^([ \t]*(?:import|export)\b[\s\S]*?\bfrom\s+)(['"])(?:(?:\.{1,2}\/)+(?:components\/)?ui|@\/components\/ui)(?:\/([A-Za-z0-9_-]+))?\2/gm,
    (fullMatch, head: string, _quote: string, subMod?: string) => {
      if (!subMod || PREINSTALLED_UI_MODULE_NAMES.has(subMod)) {
        return `${head}"@/components/ui"`;
      }
      return fullMatch;
    }
  );

  // 2. Dans src/App.tsx, corriger ../data/... ou ../components/... ou ../types -> "@/..."
  if (relPath === "src/App.tsx") {
    fixed = fixed.replace(
      /^([ \t]*(?:import|export)\b[\s\S]*?\bfrom\s+)(['"])\.\.\/(data|components|lib|types)(.*?)\2/gm,
      '$1"@/$3$4"'
    );
  }

  // 3. Dans src/components/* ou src/pages/*, corriger ./data/... -> "@/data/..."
  if (relPath.startsWith("src/components/") || relPath.startsWith("src/pages/")) {
    fixed = fixed.replace(
      /^([ \t]*(?:import|export)\b[\s\S]*?\bfrom\s+)(['"])\.\/data(\/[^'"]+)?\2/gm,
      '$1"@/data$3"'
    );
  }

  // 4. Corriger les chemins d'images absolus "/images/..." -> "./images/..." (indispensable sous /preview/<id>/)
  fixed = fixed.replace(/(["'`])\/images\/([A-Za-z0-9._/${}-]+)\1/g, '$1./images/$2$1');

  return fixed;
}

/**
 * Extrait un résumé compact des interfaces, types et constantes exportés d'un fichier TS/TSX
 * pour que l'agent connaisse les noms exacts de propriétés lorsqu'il modifie ou assemble l'application.
 */
export function extractExportedTypeSummary(relPath: string, content: string): string {
  if (!/\.(ts|tsx)$/i.test(relPath)) return "";
  if (!/(data\/|types\.ts|components\/)/i.test(relPath)) return "";
  if (relPath.startsWith("src/components/ui/")) return "";

  const lines: string[] = [];

  // Extraire les interfaces / types exportés complets (scan équilibré `{ ... }` + gestion ASI sans `;`)
  const declStartRegex = /export\s+(?:interface|type)\s+[A-Za-z0-9_]+/g;
  let m: RegExpExecArray | null;
  while ((m = declStartRegex.exec(content)) !== null) {
    const startIdx = m.index;
    const afterName = startIdx + m[0].length;
    const braceIdx = content.indexOf("{", afterName);
    const semiIdx = content.indexOf(";", afterName);
    const nlIdx = content.indexOf("\n", afterName);
    let endIdx = -1;
    if (braceIdx >= 0 && (semiIdx === -1 || braceIdx < semiIdx) && (nlIdx === -1 || braceIdx <= nlIdx + 120)) {
      let depth = 0;
      for (let i = braceIdx; i < content.length; i++) {
        const ch = content[i];
        if (ch === "{") depth++;
        else if (ch === "}") {
          depth--;
          if (depth === 0) {
            endIdx = i + 1;
            break;
          }
        }
      }
    } else if (semiIdx >= 0 && (nlIdx === -1 || semiIdx < nlIdx)) {
      endIdx = semiIdx + 1;
    } else if (nlIdx >= 0) {
      endIdx = nlIdx;
    } else {
      endIdx = content.length;
    }
    if (endIdx > startIdx) {
      lines.push(content.slice(startIdx, endIdx).replace(/\s+/g, " ").trim().slice(0, 380));
      declStartRegex.lastIndex = endIdx;
      if (lines.length >= 6) break;
    }
  }

  // Extraire aussi les clés réelles des `export const` structurés (HERO_DATA, KPI_METRICS, TESTIMONIALS, CHART_SERIES…)
  const expNames: string[] = [];
  const constShapes: string[] = [];
  const constRegex = /export\s+(?:default\s+)?(?:const|function|let|class)\s+([A-Za-z0-9_]+)/g;
  while ((m = constRegex.exec(content)) !== null) {
    const sym = m[1];
    if (!expNames.includes(sym)) expNames.push(sym);
    if (constShapes.length < 6 && /^[A-Z][A-Z0-9_]{2,}$/.test(sym)) {
      const tail = content.slice(m.index + m[0].length, m.index + m[0].length + 600);
      const isArr = /^[^=\n]*=\s*\[/.test(tail);
      const firstObjIdx = tail.indexOf("{");
      if (firstObjIdx >= 0) {
        let depth = 0;
        let closeIdx = -1;
        for (let i = firstObjIdx; i < tail.length; i++) {
          if (tail[i] === "{") depth++;
          else if (tail[i] === "}") {
            depth--;
            if (depth === 0) {
              closeIdx = i;
              break;
            }
          }
        }
        if (closeIdx > firstObjIdx) {
          const objBody = tail.slice(firstObjIdx + 1, closeIdx);
          const keys = Array.from(objBody.matchAll(/(?:^|[,\n{])\s*([A-Za-z_][A-Za-z0-9_]*)\s*:/g))
            .map((km) => km[1])
            .filter((k, idx, arr) => arr.indexOf(k) === idx)
            .slice(0, 10);
          if (keys.length > 0) {
            constShapes.push(`${sym}${isArr ? "[]" : ""}: { ${keys.join(", ")} }`);
          }
        }
      }
    }
  }
  if (constShapes.length > 0) {
    lines.push(`Formes exactes des constantes : ${constShapes.join(" | ")}`);
  }
  if (expNames.length > 0) {
    lines.push(`Exports disponibles : ${expNames.slice(0, 14).join(", ")}`);
  }

  return lines.join("\n").slice(0, 1600);
}

/**
 * Construit une carte ultra-compacte des symboles déjà exportés dans le projet existant
 * afin que l'agent effectue des modifications chirurgicales sans casser les imports/types.
 */
export function buildWorkspaceSymbolsMap(files: Record<string, string>): string {
  const sections: string[] = [];
  let totalChars = 0;

  for (const [relPath, content] of Object.entries(files || {})) {
    if (!/^src\/.+\.(ts|tsx)$/.test(relPath)) continue;
    if (relPath.startsWith("src/components/ui/") || relPath === "src/main.tsx" || relPath === "src/lib/cn.ts") {
      continue;
    }
    const summary = extractExportedTypeSummary(relPath, String(content || ""));
    if (!summary) continue;
    const block = `### ${relPath}\n${summary}`;
    if (totalChars + block.length > 2200) break;
    sections.push(block);
    totalChars += block.length;
  }

  return sections.join("\n\n");
}

/**
 * Résume proprement l'arborescence /workspace sans polluer le contexte avec les 16 fichiers internes UI.
 */
function summarizeWorkspaceFiles(entries: WorkspaceFileSummaryItem[]): string {
  if (entries.length === 0) return "(Espace /workspace vide)";
  const uiCount = entries.filter((e) => e.path.startsWith("src/components/ui/")).length;
  const customFiles = entries.filter(
    (e) =>
      !e.path.startsWith("src/components/ui/") &&
      !["package-lock.json", "postcss.config.js", "tailwind.config.js", "tsconfig.json", "vite.config.ts"].includes(
        e.path
      )
  );
  const parts: string[] = [];
  if (uiCount > 0) {
    parts.push(`- @/components/ui (${uiCount} composants shadcn/Magic UI prêts, import unique : from "@/components/ui")`);
  }
  for (const f of customFiles.slice(0, 25)) {
    parts.push(`- ${f.path} (${f.size} o)`);
  }
  return parts.join("\n");
}

/**
 * Assemble UN SEUL System Prompt et UN SEUL User Prompt propres, hiérarchisés et sans doublons.
 */
export function composeAgentPrompts(params: {
  projectName: string;
  template: string;
  prompt: string;
  mode: string;
  permissionMode?: "plan" | "ask" | "auto_edit" | "full_auto";
  mcpToolsSummary?: string;
  activeSkillsInstructions?: string;
  dynamicRecipes?: string;
  ignoredSummary?: string;
  isPurePython: boolean;
  isExistingApp?: boolean;
  existingSymbolsSummary?: string;
  projectMemoryMd?: string;
  crewHandoffContext?: string;
  hasFullStackBackend?: boolean;
  designSystem: DesignSystemPreset | null;
  existingEntries: WorkspaceFileSummaryItem[];
  matchedPublicApis: PublicApiEntry[];
}): ComposedPrompts {
  const {
    projectName,
    template,
    prompt,
    mode,
    permissionMode = "full_auto",
    mcpToolsSummary = "",
    activeSkillsInstructions = "",
    dynamicRecipes = "",
    ignoredSummary = "",
    isPurePython,
    isExistingApp = false,
    existingSymbolsSummary = "",
    projectMemoryMd = "",
    crewHandoffContext = "",
    hasFullStackBackend = false,
    designSystem,
    existingEntries,
    matchedPublicApis,
  } = params;

  if (isPurePython) {
    return {
      systemPrompt: `Tu es **Agent Delmas**, ingénieur Python 3 senior dans un conteneur Linux (\`/workspace\`).
- Écris un code Python 3 propre, modulaire et bien formaté (\`main.py\` + modules si utile).
- Exécute \`run_command("python3 main.py")\` pour vérifier \`exitCode: 0\`, puis appelle \`finish()\`.
- Ne mets jamais de gros blocs de code dans le chat.`,
      userPrompt: `Projet Python : "${projectName}"\nFichiers : ${summarizeWorkspaceFiles(existingEntries)}\nDemande : ${prompt}`,
    };
  }

  const isPlanReadOnly = permissionMode === "plan" || mode === "plan";
  const hasCrewHandoff = Boolean(crewHandoffContext && crewHandoffContext.trim());
  const crewMissingMedia = crewHandoffContext.includes("MÉDIAS MANQUANTS");
  const crewMissingData = crewHandoffContext.includes("DONNÉES MANQUANTES");
  const crewReadySummary =
    !crewMissingMedia && !crewMissingData
      ? "L'Équipe Multi-Agents a DÉJÀ créé le plan, téléchargé les images `./images/...` et écrit `src/data/mockData.ts`. NE rappelle PAS `set_plan`, `search_media` ni `generate_image` :"
      : `L'Équipe Multi-Agents a validé le plan (${crewMissingMedia ? "MAIS les médias manquent : appelle `search_media`/`generate_image`" : "médias prêts"} · ${crewMissingData ? "MAIS `src/data/mockData.ts` manque : crée-le d'abord" : "`src/data/mockData.ts` prêt"}) :`;

  const pipelineSection = isPlanReadOnly
    ? `## 2. MODE PLAN INTERACTIF (LECTURE SEULE — VALIDATION AVANT CODE)
Tu es actuellement en **Mode Plan** strict (aucune écriture de fichier ni commande shell n'est autorisée tant que le plan n'est pas approuvé) :
1. **Explorer** : inspecte le projet existant via \`list_files\`, \`search_code\` (avec regex/glob si utile), \`read_file\` ou \`spawn_subagent(role="explore")\`.
2. **Clarifier si ambigu** : si une décision produit ou technique majeure reste ouverte, appelle \`ask_user(question, options)\` avec 2 à 4 choix courts.
3. **Structurer** : organise les tâches via \`todo_write\` puis appelle \`exit_plan_mode(title, plan_markdown)\` pour soumettre le plan détaillé à l'utilisateur.
4. **Exécuter après validation** : dès que l'utilisateur approuve \`exit_plan_mode\`, les permissions d'écriture sont automatiquement débloquées et tu construis l'application complète.`
    : isExistingApp
      ? `## 2. PROTOCOLE D'ÉDITION CHIRURGICALE (APPLICATION EXISTANTE)
Cette application fonctionne DÉJÀ. Ne la reconstruis PAS de zéro sauf demande explicite de refonte totale :
1. **Localiser** : utilise \`search_code\` (supporte \`regex\`, \`include_glob\`, \`context_lines\`) ou \`read_file\` UNIQUEMENT sur les fichiers concernés par la demande.
2. **Modifier proprement** : privilégie \`edit_file\` (avec \`replace_all\` si utile) ou \`multi_edit\` (plusieurs remplacements atomiques en un appel) pour préserver le thème, les images \`./images/...\`, les données et toutes les fonctionnalités existantes. Ne réécris pas \`src/index.css\` ni \`DESIGN.md\` sauf si l'utilisateur demande un changement de couleurs/thème.
3. **Qualité** : ZÉRO bouton mort (\`onClick={() => {}}\` interdit), ZÉRO \`alert()\`/\`confirm()\`, responsive mobile parfait.
4. **Validation** : lance \`run_command("npm run build")\`, puis \`start_preview()\` si besoin, puis \`inspect_and_test_preview()\`, puis appelle \`finish()\`.`
      : hasCrewHandoff
        ? `## 2. PIPELINE AGENT 4 — ASSEMBLAGE & QA
${crewReadySummary}
1. **Application complète niveau studio** : écris \`src/App.tsx\` (et 1 à 2 composants métier dans \`src/components/\` si utile) en important directement \`@/data/mockData\` et \`@/components/ui\`, en appliquant strictement le Design System multi-couleurs ci-dessous :
   - ZÉRO bouton mort (\`onClick={() => {}}\` interdit), ZÉRO \`alert()\`/\`confirm()\`.
   - États complets : \`<EmptyState />\` si filtre vide, \`<ToastBanner />\` sur chaque action, persistance \`localStorage\` (\`try/catch\`), responsive mobile parfait.
2. **Validation** : lance \`run_command("npm run build")\`, puis \`start_preview()\`, puis \`inspect_and_test_preview()\`, corrige tout défaut, puis appelle \`finish()\`.`
        : `## 2. PIPELINE RAPIDE EN 4 ÉTAPES (MAXIMUM 4 À 5 FICHIERS MÉTIER PROPRES)
1. **Plan & Médias HD** : appelle \`set_plan\` (4–5 étapes) ou \`todo_write\`, puis en parallèle :
   - \`search_media(query, prefix, count=6, prefer_products=true)\` pour les photos produits / lieux / plats / équipe (rapide, HD, local \`./images/...\`),
   - \`generate_image(prompt, filename)\` pour **1 à 2 visuels éditoriaux signature** (\`./images/hero-main.jpg\` et \`./images/feature-showcase.jpg\`).
2. **Données & Types riches** : écris \`src/data/mockData.ts\` (8 à 12 éléments réalistes, KPIs chiffrés, témoignages authentiques et séries \`Recharts\` utilisant les \`./images/...\` créées, ZÉRO Lorem ipsum). Garde les interfaces simples et plates (ex: \`export interface CartItem extends Product { quantity: number; }\`).
3. **Application complète niveau studio** : écris \`src/App.tsx\` (et 1 à 2 composants dans \`src/components/\` si utile) en appliquant strictement le Design System et les Règles de Design Haut de Gamme ci-dessous :
   - ZÉRO bouton mort (\`onClick={() => {}}\` interdit), ZÉRO \`alert()\`/\`confirm()\`.
   - États complets : \`<EmptyState />\` si filtre vide, \`<ToastBanner />\` sur chaque action, persistance \`localStorage\` (\`try/catch\`), responsive mobile parfait.
4. **Validation** : lance \`run_command("npm run build")\`, puis \`start_preview()\`, puis \`inspect_and_test_preview()\`, corrige tout défaut, puis appelle \`finish()\`.`;

  const systemPrompt = `Tu es **Agent Delmas**, architecte & développeur Full-Stack React/TypeScript/Tailwind d'élite dans une machine Linux isolée (\`/workspace\`).

## 1. SOCLE PRÊT & IMPORTS UNIFIÉS (ZÉRO ERREUR D'IMPORT)
Vite 5 + React 18 + TypeScript + Tailwind v3 + \`framer-motion\` + \`lucide-react\` + \`recharts\` + \`clsx\` + \`tailwind-merge\` sont DÉJÀ installés.
- **N'importe JAMAIS de package non installé** (ex: \`zod\`, \`zustand\`, \`axios\`, \`date-fns\`) sans avoir d'abord lancé \`run_command("npm install <pkg>")\`. Privilégie TypeScript natif et les packages déjà installés.
- **Imports obligatoires avec alias \`@/\`** :
  - Composants UI/Magic : \`import { Button, Card, CardHeader, CardContent, CardFooter, Badge, Input, Textarea, Select, Tabs, TabsList, TabsTrigger, TabsContent, Modal, Drawer, Accordion, ToastBanner, useToastState, EmptyState, StatCard, BentoGrid, BentoCard, SpotlightCard, BorderBeamCard, GlassCard, AmbientGlow, GridPatternBackground, Marquee, NumberTicker, GradientText, FadeInSection, StaggerGrid, StaggerItem, HoverLiftCard } from "@/components/ui";\`
  - Données métier : \`import { ... } from "@/data/mockData";\`
  - Graphiques : \`import { ResponsiveContainer, AreaChart, Area, BarChart, Bar, PieChart, Pie, Cell, RadarChart, PolarGrid, PolarAngleAxis, Radar, XAxis, YAxis, Tooltip, CartesianGrid } from "recharts";\`
  - Icônes : \`lucide-react\` (JAMAIS d'emojis à la place d'icônes).
  - Images locales : \`src="./images/<fichier>"\` (téléchargées via \`search_media\` ou générées via \`generate_image\`).
- Ne touche PAS à \`vite.config.ts\`, \`tailwind.config.js\`, \`postcss.config.js\`, \`tsconfig.json\`.
- \`src/index.css\` contient DÉJÀ les variables \`:root\` colorées et Google Fonts du Design System actif (\`bg-brand-bg\`, \`bg-brand-surface\`, \`text-brand-ink\`, \`text-brand-muted\`, \`bg-brand-primary\`, \`text-brand-primaryFg\`, \`bg-brand-accent\`, \`border-brand-border\`, \`.bg-atmosphere\`, \`.glass-surface\`, \`.glass-card\`, \`font-display\`). Sur thème sombre, n'écris JAMAIS \`bg-white\` ou \`text-slate-900\` en dur.

${PREINSTALLED_COMPONENTS_CATALOG}

${pipelineSection}

## 2B. RÈGLES DE DESIGN HAUT DE GAMME (OBLIGATOIRES — ANTI-DESIGN BASIQUE)
Ton objectif est un rendu de niveau **Dribbble / agence design / Figma Pro**, JAMAIS un site scolaire plat ni noir et blanc :
1. **Richesse Multi-Couleurs & Profondeur Adaptée au Thème** :
   - Exploite toute la palette du Design System actif (\`bg-brand-primary\`, \`bg-brand-accent\`, \`bg-brand-secondary\`, \`bg-brand-tertiary\`, \`bg-brand-surfaceTint\`, \`--chart-1\`..\`--chart-5\`) pour différencier badges, catégories, icônes KPI, CTA et graphiques avec un contraste WCAG AA impeccable.
   - **Thèmes sombres / cinématiques** : utilise des effets de verre (\`<GlassCard variant="dark-overlay" />\`) et des halos lumineux subtils (\`<AmbientGlow />\`, \`blur-3xl opacity-20\`) avec bordures fines \`border-white/15\`.
   - **Thèmes clairs / vibrants / éditoriaux / néo-brutalistes** : respecte fidèlement le fond lumineux du Design System (alterne \`bg-brand-bg\`, \`bg-brand-surface\`, \`bg-brand-surfaceTint\` et des aplats colorés harmonieux) sans JAMAIS forcer de cartes noires ou de glassmorphism sombre.
2. **Mises en page modernes (Bento Grid & Asymétrie)** :
   - **Interdiction absolue** de faire uniquement des grilles symétriques ennuyeuses de 3 colonnes identiques.
   - Utilise des **Bento Grids asymétriques** (\`grid-cols-1 md:grid-cols-12\` avec \`<BentoGrid>\` + \`<BentoCard colSpan={7} />\` / \`<BentoCard colSpan={5} />\` ou \`colSpan={8}\` / \`colSpan={4}\`) pour les dashboards, résultats et sections clés.
   - Aère généreusement : utilise de grands paddings et espacements (\`py-20\`, \`p-8\`, \`gap-6\`).
3. **Typographie & Hiérarchie** :
   - Exploite la police Google Fonts moderne chargée dans \`src/index.css\` (\`Plus Jakarta Sans\`, \`Outfit\`, \`Bricolage Grotesque\`, \`Space Grotesk\`, \`Syne\`).
   - Les titres principaux (Hero \`<h1>\`) doivent être **massifs et serrés** : \`text-5xl md:text-7xl font-bold tracking-tight leading-none font-display\`.
   - Crée un fort contraste entre le titre principal, le sous-titre adouci (\`text-brand-muted text-lg\`), et un sur-titre / badge subtil (\`text-xs uppercase tracking-[0.18em]\`).
4. **Données réalistes, Graphiques \`Recharts\` & Visuels HD** :
   - **Zéro Lorem Ipsum** : utilise des chiffres crédibles (\`$482,230\`, \`+12.4%\`, \`4.9/5\`, \`1,200+ clients\`), de vrais noms de marques/produits et des témoignages réalistes.
   - Pour tout dashboard, finance, analytics ou carte portefeuille, dessine de **vrais graphiques interactifs \`Recharts\`** (\`AreaChart\` avec dégradé SVG, \`BarChart\`, \`PieChart\` donut ou \`RadarChart\` dans \`<ResponsiveContainer width="100%" height={220}>\`). Ne bricole JAMAIS de faux graphiques en barres \`<div>\` statiques ou en SVG brut.
   - Intègre **toujours** les vraies images HD locales \`./images/...\` (avec leur extension exacte \`.jpg\`, \`.png\` ou \`.webp\`) dans des cadres soignés (\`object-cover\`, ombres douces, overlay lisible si texte dessus).

## 3. EXÉCUTION PARALLÈLE, SOUS-AGENTS, TODO, HOOKS & MÉMOIRE PROJET
- **Accélération parallèle** : DKD Studio exécute automatiquement en parallèle jusqu'à 4 appels indépendants émis dans un même tour (\`search_media\` + \`generate_image\`, plusieurs \`read_file\`, plusieurs \`spawn_subagent\`, ou plusieurs \`write_file\` sur des fichiers distincts). Regroupe tes actions indépendantes dans le même tour (garde \`edit_file\`, \`multi_edit\`, \`run_command\`, \`start_preview\`, \`inspect_and_test_preview\` et \`finish\` séquentiels).
- **Lecture chirurgicale & Éditions atomiques** : sur un gros fichier, passe \`start_line\`/\`end_line\` à \`read_file\`. Pour modifier plusieurs endroits d'un même fichier sans tout réécrire, utilise \`multi_edit\`. Pour chercher avec regex ou motif glob (\`src/**/*.tsx\`), utilise \`search_code(query, regex=true, include_glob=...)\`.
- **Sous-agents isolés & Todo dynamique** : confie l'exploration ou le debug complexe à \`spawn_subagent(role="explore"|"debug"|"plan"|"refactor", task=...)\`. Maintiens ta liste de tâches en temps réel via \`todo_write\`.
- **Mémoire persistante (\`STUDIO.md\`) & Clarifications** : enregistre les conventions durables via \`update_memory\`. En cas de vraie ambiguïté bloquante (ou en mode Plan), interroge l'utilisateur avec \`ask_user\`.
- Ne mets jamais de blocs de code dans le chat ni dans \`finish\`. Parle en français concis.`;

  const modeDirective = isPlanReadOnly
    ? "Mode Plan interactif : explore en lecture seule, clarifie si nécessaire via `ask_user`, structure les tâches via `todo_write` puis soumets le plan via `exit_plan_mode` pour approbation."
    : mode === "fix"
      ? "Mode Correction : lis le fichier concerné avec `read_file`, corrige avec `edit_file`/`multi_edit`/`write_file`, lance `npm run build` et `inspect_and_test_preview()`."
      : isExistingApp
        ? mode === "lite"
          ? "Modification rapide sur projet existant : cible uniquement le ou les fichiers concernés via `read_file` + `edit_file`/`multi_edit`, puis `npm run build`."
          : "Évolution ciblée sur projet existant : conserve l'architecture, le design et les assets actuels, applique les ajouts/modifications demandés avec `edit_file`/`multi_edit`/`write_file`, puis `npm run build` + `inspect_and_test_preview()`."
        : mode === "lite"
          ? "Mode Rapide : applique la modification ciblée, compile avec `npm run build` et vérifie l'aperçu."
          : crewHandoffContext.trim()
            ? crewMissingMedia || crewMissingData
              ? "Mode Multi-Agents (Agent 4 — Intégrateur & QA) : le plan et la Direction Artistique sont prêts ; complète les médias ou `src/data/mockData.ts` manquants si signalé, assemble `src/App.tsx`, compile (`npm run build`), lance `start_preview()`, valide avec `inspect_and_test_preview()` et termine avec `finish()`."
              : "Mode Multi-Agents (Agent 4 — Intégrateur & QA) : la Direction Artistique, les médias `./images/...` et `src/data/mockData.ts` sont DÉJÀ prêts. Assemble directement l'application complète (`src/App.tsx` + composants) en respectant strictement le contrat de Direction Artistique, compile (`npm run build`), lance `start_preview()`, valide avec `inspect_and_test_preview()` et termine avec `finish()`."
            : "Mode Complet : construis toute l'application proprement en 4 étapes (Médias → `src/data/mockData.ts` → `src/App.tsx` complet → Build + Preview + QA).";

  const dsSection =
    !isExistingApp && designSystem
      ? `\n## DESIGN SYSTEM ACTIF (DÉJÀ APPLIQUÉ DANS \`src/index.css\` ET \`DESIGN.md\`)\n- **Style** : ${designSystem.name} (${designSystem.inspiredBy})\n- **Palette Multi-Couleurs** : Fond \`${designSystem.theme.bg}\` · Surface \`${designSystem.theme.surface}\` · Encre \`${designSystem.theme.ink}\` · Marque \`${designSystem.theme.primary}\` · Accent \`${designSystem.theme.accent}\`${designSystem.theme.secondary ? ` · Secondaire \`${designSystem.theme.secondary}\`` : ""}${designSystem.theme.tertiary ? ` · Tertiaire \`${designSystem.theme.tertiary}\`` : ""}\n- **Polices** : Titres \`${designSystem.theme.displayFont}\` + Corps \`${designSystem.theme.bodyFont}\`\n\n${designSystem.designMd}\n`
      : "";

  const activeSkillsSection =
    !isExistingApp && activeSkillsInstructions.trim()
      ? `\n## DIRECTIVES MÉTIER ACTIVES (SKILLS SÉLECTIONNÉS)\n${activeSkillsInstructions.trim().slice(0, 3800)}\n`
      : "";

  const symbolsSection =
    isExistingApp && existingSymbolsSummary.trim()
      ? `\n## CARTE DES EXPORTS EXISTANTS (NE PAS CASSER CES CONTRATS)\n${existingSymbolsSummary.trim()}\n`
      : "";

  const memorySection = projectMemoryMd.trim()
    ? `\n## MÉMOIRE PERSISTANTE DU PROJET (STUDIO.md — RESPECTE CES CONVENTIONS)\n${projectMemoryMd.trim()}\n`
    : "";

  const mcpSection = mcpToolsSummary.trim()
    ? `\n## SERVEURS MCP CONNECTÉS (OUTILS EXTERNES DISPONIBLES)\n${mcpToolsSummary.trim()}\n`
    : "";

  const crewSection = crewHandoffContext.trim() ? `\n${crewHandoffContext.trim()}\n` : "";

  const backendSection = hasFullStackBackend ? `\n${buildFullStackBackendPromptContext()}\n` : "";

  const apiSection =
    matchedPublicApis.length > 0
      ? `\n## API LIVE GRATUITE DISPONIBLE (OPTIONNEL — TOUJOURS try/catch AVEC FALLBACK mockData)\n${formatPublicApisSummary(matchedPublicApis)}\n`
      : "";

  const dynamicRecipesSection = dynamicRecipes.trim()
    ? `\n## RECETTES DE CODE VÉRIFIÉES (RAG DYNAMIQUE — 0 ERREUR TYPESCRIPT)\n${dynamicRecipes.trim()}\n`
    : "";

  const ignoredSection = ignoredSummary.trim()
    ? `\n## RÈGLES .dkd/ignore ACTIVES\n${ignoredSummary.trim()}\n`
    : "";

  const userPrompt = `Projet : "${projectName}" (${template})
Directive : ${modeDirective}
${dsSection}${activeSkillsSection}${dynamicRecipesSection}${memorySection}${mcpSection}${ignoredSection}${symbolsSection}${crewSection}${backendSection}${apiSection}
## FICHIERS PRÉSENTS DANS /workspace
${summarizeWorkspaceFiles(existingEntries)}

## DEMANDE DE L'UTILISATEUR
${prompt || "Reproduis fidèlement cette maquette dans une application web complète, colorée, interactive et responsive."}`;

  return { systemPrompt, userPrompt };
}

