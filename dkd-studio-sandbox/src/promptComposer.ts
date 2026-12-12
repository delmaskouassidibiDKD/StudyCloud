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

export interface WorkspaceFileSummaryItem {
  path: string;
  size: number;
}

export interface ComposedPrompts {
  systemPrompt: string;
  userPrompt: string;
}

/**
 * Corrige automatiquement les erreurs d'import relatif classiques (`./ui/Modal`, `../data/mockData`)
 * avant même d'écrire le fichier sur disque Linux -> 0 erreur TS2307 !
 */
export function autoFixTypeScriptImports(relPath: string, content: string): string {
  if (!/\.(tsx?|jsx?)$/i.test(relPath)) return content;
  if (relPath.startsWith("src/components/ui/")) return content;

  let fixed = content;

  // 1. Tout import pointant vers ./ui/..., ../ui/..., ./components/ui/... ou @/components/ui/... -> "@/components/ui"
  fixed = fixed.replace(
    /from\s+(['"])(?:(?:\.{1,2}\/)+(?:components\/)?ui|@\/components\/ui)(?:\/[A-Za-z0-9_-]+)?\1/g,
    'from "@/components/ui"'
  );

  // 2. Dans src/App.tsx, corriger ../data/... ou ../components/... ou ../types -> "@/..."
  if (relPath === "src/App.tsx") {
    fixed = fixed.replace(/from\s+(['"])\.\.\/(data|components|lib|types)(.*?)\1/g, 'from "@/$2$3"');
  }

  // 3. Dans src/components/*.tsx, corriger ./data/... -> "@/data/..."
  if (relPath.startsWith("src/components/")) {
    fixed = fixed.replace(/from\s+(['"])\.\/data(\/[^'"]+)?\1/g, 'from "@/data$2"');
  }

  // 4. Corriger les chemins d'images absolus "/images/..." -> "./images/..." (indispensable sous /preview/<id>/)
  fixed = fixed.replace(/(["'`])\/images\/([A-Za-z0-9._/-]+)\1/g, '$1./images/$2$1');

  return fixed;
}

/**
 * Extrait un résumé compact des interfaces, types et constantes exportés d'un fichier TS
 * pour que l'agent connaisse les noms exacts de propriétés lorsqu'il écrit `src/App.tsx`.
 */
export function extractExportedTypeSummary(relPath: string, content: string): string {
  if (!/\.(ts|tsx)$/i.test(relPath)) return "";
  if (!/(data\/|types\.ts)/i.test(relPath)) return "";

  const lines: string[] = [];

  // Extraire les interfaces / types exportés
  const ifaceRegex = /export\s+(?:interface|type)\s+[A-Za-z0-9_]+[\s\S]*?(?:\n\}|;)/g;
  let m: RegExpExecArray | null;
  while ((m = ifaceRegex.exec(content)) !== null) {
    lines.push(m[0].replace(/\s+/g, " ").trim().slice(0, 220));
    if (lines.length >= 6) break;
  }

  // Extraire les constantes/fonctions exportées
  const expNames: string[] = [];
  const constRegex = /export\s+(?:const|function|let)\s+([A-Za-z0-9_]+)/g;
  while ((m = constRegex.exec(content)) !== null) {
    expNames.push(m[1]);
  }
  if (expNames.length > 0) {
    lines.push(`Exports disponibles : ${expNames.slice(0, 12).join(", ")}`);
  }

  return lines.join("\n").slice(0, 1100);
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
  isPurePython: boolean;
  designSystem: DesignSystemPreset | null;
  existingEntries: WorkspaceFileSummaryItem[];
  matchedPublicApis: PublicApiEntry[];
}): ComposedPrompts {
  const {
    projectName,
    template,
    prompt,
    mode,
    isPurePython,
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

  const systemPrompt = `Tu es **Agent Delmas**, architecte & développeur Full-Stack React/TypeScript/Tailwind d'élite dans une machine Linux isolée (\`/workspace\`).

## 1. SOCLE PRÊT & IMPORTS UNIFIÉS (ZÉRO ERREUR D'IMPORT)
Vite 5 + React 18 + TypeScript + Tailwind v3 + Framer Motion + Lucide + Recharts sont DÉJÀ installés.
- **Imports obligatoires avec alias \`@/\`** :
  - Composants UI/Magic : \`import { Button, Card, Badge, Input, Tabs, TabsList, TabsTrigger, TabsContent, Modal, Drawer, Accordion, ToastBanner, useToastState, EmptyState, StatCard, BentoGrid, BentoCard, SpotlightCard, BorderBeamCard, GridPatternBackground, Marquee, NumberTicker, GradientText, FadeInSection, HoverLiftCard } from "@/components/ui";\`
  - Données métier : \`import { ... } from "@/data/mockData";\`
  - Icônes : \`lucide-react\` (JAMAIS d'emojis à la place d'icônes).
  - Images locales : \`src="./images/<fichier>"\` (téléchargées via \`search_media\` ou générées via \`generate_image\`).
- Ne touche PAS à \`vite.config.ts\`, \`tailwind.config.js\`, \`postcss.config.js\`, \`tsconfig.json\`.
- \`src/index.css\` contient DÉJÀ les variables \`:root\` colorées et Google Fonts du Design System actif (\`bg-brand-bg\`, \`bg-brand-surface\`, \`text-brand-ink\`, \`text-brand-muted\`, \`bg-brand-primary\`, \`text-brand-primaryFg\`, \`bg-brand-accent\`, \`border-brand-border\`, \`.bg-atmosphere\`, \`.glass-surface\`, \`font-display\`). Sur thème sombre, n'écris JAMAIS \`bg-white\` ou \`text-slate-900\` en dur.

${PREINSTALLED_COMPONENTS_CATALOG}

## 2. PIPELINE RAPIDE EN 4 ÉTAPES (MAXIMUM 4 À 5 FICHIERS MÉTIER PROPRES)
1. **Plan & Médias** : appelle \`set_plan\` (4–5 étapes), puis en parallèle :
   - \`search_media(query, prefix, count=6, prefer_products=true)\` pour les photos produits / lieux / plats (rapide, gratuit, local \`./images/...\`),
   - \`generate_image(prompt, filename)\` pour **1 bannière Hero éditoriale** (\`./images/hero-main.jpg\`).
2. **Données & Types simples** : écris \`src/data/mockData.ts\` (8 à 12 éléments réalistes en français utilisant les \`./images/...\` créées, ZÉRO Lorem ipsum). Garde les interfaces simples et plates (ex: \`export interface CartItem extends Product { quantity: number; }\` pour éviter toute confusion).
3. **Application complète** : écris \`src/App.tsx\` (et 1 à 2 composants dans \`src/components/\` si utile) en suivant strictement le Design System ci-dessous :
   - ZÉRO bouton mort (\`onClick={() => {}}\` interdit), ZÉRO \`alert()\`/\`confirm()\`.
   - États complets : \`<EmptyState />\` si filtre vide, \`<ToastBanner />\` sur chaque action, persistance \`localStorage\` (\`try/catch\`), responsive mobile parfait.
4. **Validation** : lance \`run_command("npm run build")\`, puis \`start_preview()\`, puis \`inspect_and_test_preview()\`, corrige tout défaut, puis appelle \`finish()\`.

## 3. RÈGLE CHAT
Ne mets jamais de blocs de code dans le chat ni dans \`finish\`. Parle en français concis.`;

  const modeDirective =
    mode === "lite"
      ? "Mode Rapide : applique la modification ciblée, compile avec `npm run build` et vérifie l'aperçu."
      : mode === "fix"
        ? "Mode Correction : lis le fichier concerné avec `read_file`, corrige avec `edit_file`/`write_file`, lance `npm run build` et `inspect_and_test_preview()`."
        : "Mode Complet : construis toute l'application proprement en 4 étapes (Médias → `src/data/mockData.ts` → `src/App.tsx` complet → Build + Preview + QA).";

  const dsSection = designSystem
    ? `\n## DESIGN SYSTEM ACTIF (DÉJÀ APPLIQUÉ DANS \`src/index.css\` ET \`DESIGN.md\`)\n- **Style** : ${designSystem.name} (${designSystem.inspiredBy})\n- **Palette** : Fond \`${designSystem.theme.bg}\` · Surface \`${designSystem.theme.surface}\` · Encre \`${designSystem.theme.ink}\` · Marque \`${designSystem.theme.primary}\` · Accent \`${designSystem.theme.accent}\`\n- **Polices** : Titres \`${designSystem.theme.displayFont}\` + Corps \`${designSystem.theme.bodyFont}\`\n\n${designSystem.designMd}\n`
    : "";

  const apiSection =
    matchedPublicApis.length > 0
      ? `\n## API LIVE GRATUITE DISPONIBLE (OPTIONNEL — TOUJOURS try/catch AVEC FALLBACK mockData)\n${formatPublicApisSummary(matchedPublicApis)}\n`
      : "";

  const userPrompt = `Projet : "${projectName}" (${template})
Directive : ${modeDirective}
${dsSection}${apiSection}
## FICHIERS PRÉSENTS DANS /workspace
${summarizeWorkspaceFiles(existingEntries)}

## DEMANDE DE L'UTILISATEUR
${prompt || "Reproduis fidèlement cette maquette dans une application web complète, colorée, interactive et responsive."}`;

  return { systemPrompt, userPrompt };
}
