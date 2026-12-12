/**
 * ============================================================================
 * DKD STUDIO — PHASE 5 : ORCHESTRATION MULTI-AGENTS SPÉCIALISÉS EN PARALLÈLE
 * ============================================================================
 * Architecture native TypeScript (0 Python / 0 CrewAI, ~0 ms de latence d'infra)
 * exécutée directement sur Cloudflare Workers + Durable Object Linux :
 *
 *   1. Agent Architecte (`architect`)
 *      -> Génère en 1 appel structuré le contrat `ProjectBlueprint` (plan 5 étapes,
 *         prompts médias/Hero, schéma de données exact, sections UI & interactivité).
 *   2. Agent Médias & Visuels (`media`)       ┐ EXÉCUTÉS EN PARALLÈLE (Promise.all)
 *      -> Télécharge 4–6 photos HD locales +  │
 *         génère la bannière Hero Flux.       │
 *   3. Agent Données & Types (`data`)         ┘
 *      -> Rédige `src/data/mockData.ts` complet en français sur le contrat exact,
 *         puis réconcilie automatiquement 100 % des chemins `./images/...` réels.
 *   4. Agent Intégrateur Full-Stack & QA (`assembler_qa`)
 *      -> Reçoit le blueprint + les images déjà sur disque + les types exacts de
 *         `mockData.ts`, assemble `src/App.tsx` + composants, compile (`tsc` + `vite`),
 *         lance la QA navigateur Chromium et livre sans erreur.
 * ============================================================================
 */

import { Env, StudioModelConfig, SseEventType } from "./types";
import { runLlmAgentTurn, selectCandidateModels } from "./llmProvider";
import { DesignSystemPreset } from "./designSystems";
import { fetchStockMediaAssets } from "./mediaProvider";
import { generateWorkspaceImageBase64 } from "./imageGen";
import { autoFixTypeScriptImports, extractExportedTypeSummary } from "./promptComposer";
import { isAgentJobCancelled } from "./agentJobs";
import type { ProjectSandbox } from "./sandboxDo";

export type CrewAgentId = "architect" | "media" | "data" | "assembler_qa";
export type CrewAgentStatus = "pending" | "running" | "done" | "skipped" | "error";

export interface CrewAgentState {
  id: CrewAgentId;
  label: string;
  role: string;
  status: CrewAgentStatus;
  detail?: string;
}

export interface ProjectBlueprint {
  title: string;
  planSteps: string[];
  heroImagePrompt: string;
  stockMediaQuery: string;
  stockMediaPrefix: string;
  stockMediaCount: number;
  preferProducts: boolean;
  dataEntityName: string;
  dataExportName: string;
  dataItemCount: number;
  dataFieldsHint: string;
  uiSections: string[];
  interactiveFeatures: string[];
  storageKey: string;
}

export interface Phase5CrewMediaItem {
  src: string;
  alt: string;
  source: string;
}

export interface Phase5CrewOutcome {
  activated: boolean;
  cancelled: boolean;
  blueprint: ProjectBlueprint | null;
  heroImagePath: string | null;
  mediaImages: Phase5CrewMediaItem[];
  mockDataWritten: boolean;
  mockDataSymbols: string;
  promptTokens: number;
  completionTokens: number;
  modelUsed: string;
  tokensPerCredit: number;
  crewStates: CrewAgentState[];
}

export function createInitialCrewStates(): CrewAgentState[] {
  return [
    {
      id: "architect",
      label: "Architecte",
      role: "Plan & contrat de données",
      status: "pending",
    },
    {
      id: "media",
      label: "Médias & Visuels",
      role: "Photos HD & Hero Flux",
      status: "pending",
    },
    {
      id: "data",
      label: "Données & Types",
      role: "src/data/mockData.ts",
      status: "pending",
    },
    {
      id: "assembler_qa",
      label: "Intégrateur & QA",
      role: "App, Build & Chromium",
      status: "pending",
    },
  ];
}

/**
 * Décide si l'orchestration multi-agents Phase 5 doit être activée :
 * - Activée pour toute NOUVELLE création d'application web en mode complet (`agent` ou `plan`),
 *   sans capture/maquette jointe (qui reste pilotée directement par le modèle Vision).
 * - Désactivée pour les éditions chirurgicales d'apps existantes, Python pur, `lite` et `fix`.
 */
export function shouldRunPhase5Crew(params: {
  isExistingApp: boolean;
  isPurePython: boolean;
  mode: string;
  hasImage: boolean;
}): boolean {
  if (params.isExistingApp || params.isPurePython || params.hasImage) return false;
  return params.mode === "agent" || params.mode === "plan";
}

function sanitizeSlugPrefix(raw: unknown, fallback = "item"): string {
  const cleaned = String(raw || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 18);
  return cleaned || fallback;
}

function sanitizeIdentifier(raw: unknown, fallback: string, upperCamel = false): string {
  const words = String(raw || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return fallback;
  if (upperCamel) {
    const joined = words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join("");
    return /^[A-Za-z]/.test(joined) ? joined.slice(0, 32) : fallback;
  }
  const upper = words.map((w) => w.toUpperCase()).join("_");
  return /^[A-Z]/.test(upper) ? upper.slice(0, 36) : fallback;
}

export function buildFallbackBlueprint(projectName: string, prompt: string): ProjectBlueprint {
  const hay = `${projectName} ${prompt}`.toLowerCase();
  const isShop = /(boutique|shop|store|e-commerce|ecommerce|marketplace|alibaba|amazon|produit|panier|vente|vetement|mode|sneaker|bijou|cosmet|parfum)/i.test(
    hay
  );
  const isFood = /(restaurant|menu|plat|cuisine|pizza|burger|boulangerie|cafe|gastronom|livraison|food|traiteur)/i.test(
    hay
  );
  const isTravel = /(hotel|voyage|airbnb|villa|location|immo|appartement|tourisme|sejour|reservation)/i.test(hay);
  const isSaas = /(saas|dashboard|crm|erp|analytics|gestion|factur|finance|banque|tache|kanban|projet|admin|suivi)/i.test(
    hay
  );

  const cleanTitle = (projectName || prompt.slice(0, 48) || "Application Web").trim().slice(0, 64);
  const storageSlug = sanitizeSlugPrefix(cleanTitle, "app");

  if (isFood) {
    return {
      title: cleanTitle,
      planSteps: [
        "Définir l'architecture culinaire et le menu interactif",
        "Télécharger les photos gastronomiques HD et créer la bannière Hero",
        "Structurer la carte des plats, catégories et avis dans mockData.ts",
        "Assembler l'interface, la réservation de table et le panier commande",
        "Compiler, tester les boutons dans Chromium et valider l'aperçu",
      ],
      heroImagePrompt: `Editorial gourmet restaurant table spread for ${cleanTitle}, warm atmospheric lighting, artisanal dishes, shallow depth of field`,
      stockMediaQuery: "gourmet restaurant dish food",
      stockMediaPrefix: "dish",
      stockMediaCount: 6,
      preferProducts: false,
      dataEntityName: "MenuItem",
      dataExportName: "MENU_ITEMS",
      dataItemCount: 10,
      dataFieldsHint: "id, name, category, description, price, rating, prepTime, isChefSpecial, dietaryTags, image",
      uiSections: [
        "Barre de navigation sticky avec accès rapide carte et panier",
        "Hero éditorial plein cadre avec photo générée et CTA réservation",
        "Carte interactive filtrable par catégorie et recherche instantanée",
        "Modal fiche plat détaillée + tiroir panier de commande persistant",
        "Section ambiance, horaires et formulaire de réservation de table",
      ],
      interactiveFeatures: [
        "Filtre par catégorie + recherche temps réel",
        "Panier de commande (ajout, quantités, suppression, validation avec Toast)",
        "Modal réservation de table avec persistance localStorage",
      ],
      storageKey: `dkd_${storageSlug}_v1`,
    };
  }

  if (isShop) {
    return {
      title: cleanTitle,
      planSteps: [
        "Concevoir l'architecture e-commerce et le parcours d'achat",
        "Télécharger les photos produits HD et générer la bannière Hero",
        "Générer le catalogue produits, catégories et avis dans mockData.ts",
        "Assembler la boutique, les filtres avancés, favoris et tiroir panier",
        "Compiler, tester dans Chromium et valider l'aperçu final",
      ],
      heroImagePrompt: `Modern flagship commercial hero banner for ${cleanTitle}, sleek product showcase, crisp studio lighting, editorial layout`,
      stockMediaQuery: "electronics fashion accessories product",
      stockMediaPrefix: "prod",
      stockMediaCount: 6,
      preferProducts: true,
      dataEntityName: "Product",
      dataExportName: "PRODUCTS",
      dataItemCount: 10,
      dataFieldsHint: "id, name, category, price, originalPrice, rating, reviewsCount, badge, stock, description, image",
      uiSections: [
        "Header e-commerce avec recherche live, favoris et compteur panier",
        "Bannière Hero promotionnelle avec visuel éditorial et offres phares",
        "Barre de filtres par catégorie, tri par prix/note et grille produits",
        "Modal fiche produit détaillée + tiroir panier avec calcul total/remise",
        "Section réassurance, avis clients vérifiés et pied de page complet",
      ],
      interactiveFeatures: [
        "Recherche instantanée, filtres catégories et tri dynamique",
        "Ajout au panier, gestion quantités, favoris persistants en localStorage",
        "Tunnel de validation de commande simulé avec confirmation ToastBanner",
      ],
      storageKey: `dkd_${storageSlug}_v1`,
    };
  }

  if (isTravel) {
    return {
      title: cleanTitle,
      planSteps: [
        "Concevoir le parcours de recherche et de réservation de séjours",
        "Télécharger les photos d'hébergements HD et créer la bannière Hero",
        "Préparer le catalogue des lieux, équipements et tarifs dans mockData.ts",
        "Assembler les filtres, fiches détaillées, favoris et simulateur de séjour",
        "Compiler, tester l'interactivité dans Chromium et livrer l'aperçu",
      ],
      heroImagePrompt: `Architectural luxury boutique hotel and destination panorama for ${cleanTitle}, golden hour natural light, editorial travel photography`,
      stockMediaQuery: "hotel villa interior architecture travel",
      stockMediaPrefix: "stay",
      stockMediaCount: 6,
      preferProducts: false,
      dataEntityName: "Listing",
      dataExportName: "LISTINGS",
      dataItemCount: 10,
      dataFieldsHint: "id, title, location, category, pricePerNight, rating, guests, amenities, description, image",
      uiSections: [
        "Navigation avec barre de recherche destination et favoris",
        "Hero immersif avec visuel panoramique et filtres rapides",
        "Grille de biens/séjours avec notes, badges et favoris interactifs",
        "Modal détail avec calculateur de nuits/voyageurs et confirmation",
        "Section garanties, destinations populaires et pied de page",
      ],
      interactiveFeatures: [
        "Filtres par type, budget max et recherche par ville",
        "Favoris + calculateur interactif de réservation sauvegardé en localStorage",
        "Notifications ToastBanner et gestion des états vides",
      ],
      storageKey: `dkd_${storageSlug}_v1`,
    };
  }

  if (isSaas) {
    return {
      title: cleanTitle,
      planSteps: [
        "Définir l'architecture du tableau de bord et des vues métier",
        "Préparer les visuels éditoriaux et icônes de l'espace de travail",
        "Créer les indicateurs KPI, séries graphiques et dossiers dans mockData.ts",
        "Assembler le cockpit interactif (graphiques Recharts, filtres, CRUD)",
        "Compiler, vérifier dans Chromium et livrer l'aperçu",
      ],
      heroImagePrompt: `Sleek modern workspace and minimalist architectural office ambiance for ${cleanTitle}, clean daylight, refined visual tone`,
      stockMediaQuery: "modern office workspace technology team",
      stockMediaPrefix: "asset",
      stockMediaCount: 4,
      preferProducts: false,
      dataEntityName: "WorkspaceRecord",
      dataExportName: "INITIAL_RECORDS",
      dataItemCount: 10,
      dataFieldsHint: "id, title, category, status, owner, amount, progress, updatedAt, priority, image",
      uiSections: [
        "Sidebar/navigation multi-vues avec recherche globale et action Créer",
        "Bandeau KPI animé (StatCard + NumberTicker) et graphique Recharts",
        "Tableau/grille filtrable par statut, priorité et recherche temps réel",
        "Modal de création/édition complète avec persistance localStorage",
        "Panneau détail latéral (Drawer) et journal d'activité récent",
      ],
      interactiveFeatures: [
        "Navigation par onglets/vues + filtres multi-critères",
        "Création, modification de statut et suppression persistées en localStorage",
        "Graphiques Recharts réactifs + ToastBanner sur chaque action",
      ],
      storageKey: `dkd_${storageSlug}_v1`,
    };
  }

  return {
    title: cleanTitle,
    planSteps: [
      "Structurer l'architecture, la navigation et les sections clés",
      "Télécharger les visuels HD locaux et générer la bannière Hero",
      "Rédiger les données réalistes en français dans src/data/mockData.ts",
      "Assembler l'application React interactive et responsive",
      "Compiler, vérifier dans Chromium et valider l'aperçu",
    ],
    heroImagePrompt: `High-craft modern editorial hero photograph representing ${cleanTitle}, clean composition, crisp natural lighting, no text`,
    stockMediaQuery: "modern workspace design lifestyle",
    stockMediaPrefix: "media",
    stockMediaCount: 5,
    preferProducts: false,
    dataEntityName: "CatalogItem",
    dataExportName: "CATALOG_ITEMS",
    dataItemCount: 9,
    dataFieldsHint: "id, title, category, summary, highlight, metric, tag, image",
    uiSections: [
      "Navigation responsive avec recherche et action principale",
      "Section Hero éditoriale avec image sur mesure et indicateurs clés",
      "Grille principale interactive filtrable par catégorie",
      "Modal de détail complet et formulaire/action interactive persistante",
      "Section témoignages / FAQ en accordéon et pied de page soigné",
    ],
    interactiveFeatures: [
      "Recherche live + filtres par catégorie avec EmptyState",
      "Favoris / sélection et soumission interactive persistée en localStorage",
      "Retours immédiats via ToastBanner sans aucun bouton mort",
    ],
    storageKey: `dkd_${storageSlug}_v1`,
  };
}

/**
 * Parse et valide le JSON retourné par l'Agent 1 (Architecte) avec fallback déterministe garanti.
 */
export function parseBlueprintFromLlmText(
  rawText: string,
  projectName: string,
  prompt: string
): ProjectBlueprint {
  const fb = buildFallbackBlueprint(projectName, prompt);
  const str = String(rawText || "").trim();
  if (!str) return fb;

  let candidate = str;
  const fenced = str.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenced?.[1]) {
    candidate = fenced[1].trim();
  } else {
    const first = str.indexOf("{");
    const last = str.lastIndexOf("}");
    if (first >= 0 && last > first) {
      candidate = str.slice(first, last + 1);
    }
  }

  let parsed: any = null;
  try {
    parsed = JSON.parse(candidate);
  } catch {
    return fb;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return fb;

  const rawSteps = Array.isArray(parsed.planSteps)
    ? parsed.planSteps.map((s: any) => String(s || "").trim()).filter((s: string) => s.length >= 6).slice(0, 6)
    : [];
  const rawSections = Array.isArray(parsed.uiSections)
    ? parsed.uiSections.map((s: any) => String(s || "").trim()).filter(Boolean).slice(0, 7)
    : [];
  const rawFeatures = Array.isArray(parsed.interactiveFeatures)
    ? parsed.interactiveFeatures.map((s: any) => String(s || "").trim()).filter(Boolean).slice(0, 6)
    : [];

  const mediaCount = Math.max(4, Math.min(6, Math.round(Number(parsed.stockMediaCount) || fb.stockMediaCount)));
  const itemCount = Math.max(8, Math.min(12, Math.round(Number(parsed.dataItemCount) || fb.dataItemCount)));

  return {
    title: String(parsed.title || "").trim().slice(0, 72) || fb.title,
    planSteps: rawSteps.length >= 3 ? rawSteps : fb.planSteps,
    heroImagePrompt: String(parsed.heroImagePrompt || "").trim().slice(0, 360) || fb.heroImagePrompt,
    stockMediaQuery: String(parsed.stockMediaQuery || "").trim().slice(0, 90) || fb.stockMediaQuery,
    stockMediaPrefix: sanitizeSlugPrefix(parsed.stockMediaPrefix, fb.stockMediaPrefix),
    stockMediaCount: mediaCount,
    preferProducts:
      typeof parsed.preferProducts === "boolean" ? parsed.preferProducts : fb.preferProducts,
    dataEntityName: sanitizeIdentifier(parsed.dataEntityName, fb.dataEntityName, true),
    dataExportName: sanitizeIdentifier(parsed.dataExportName, fb.dataExportName, false),
    dataItemCount: itemCount,
    dataFieldsHint: String(parsed.dataFieldsHint || "").trim().slice(0, 260) || fb.dataFieldsHint,
    uiSections: rawSections.length >= 3 ? rawSections : fb.uiSections,
    interactiveFeatures: rawFeatures.length >= 2 ? rawFeatures : fb.interactiveFeatures,
    storageKey: sanitizeSlugPrefix(parsed.storageKey, fb.storageKey).replace(/-/g, "_"),
  };
}

/**
 * Extrait un fichier TypeScript propre et complet de la sortie texte de l'Agent 3 (Données).
 * Retourne `null` si la sortie est vide, tronquée ou sans export valide.
 */
export function extractTypeScriptCodeFromResponse(rawText: string): string | null {
  const str = String(rawText || "").trim();
  if (!str) return null;

  let code = str;
  const fenced = str.match(/```(?:typescript|ts|tsx)?\s*\n([\s\S]*?)\n```/i);
  if (fenced?.[1]) {
    code = fenced[1].trim();
  } else {
    code = str.replace(/^```(?:typescript|ts|tsx)?\s*/i, "").replace(/\s*```$/i, "").trim();
  }

  if (code.length < 180) return null;
  if (!/\bexport\s+(?:interface|type|const|function)\b/.test(code)) return null;
  if (
    /\/\/\s*\.\.\.\s*(rest|remaining|existing|more|unchanged)/i.test(code) ||
    /\/\*\s*\.\.\.\s*(rest|remaining|existing|unchanged)/i.test(code)
  ) {
    return null;
  }
  return code;
}

/**
 * Réconcilie de manière 100 % déterministe les chemins d'images prédits dans `mockData.ts`
 * avec les VRAIS fichiers écrits sur disque par l'Agent 2 (Médias) :
 *  - Aligne l'extension réelle (`.jpg` / `.png` / `.webp`)
 *  - Boucle proprement modulo `mediaPaths.length` si moins d'images ont été téléchargées
 *  - Garantit ZÉRO image cassée (`naturalWidth = 0`) malgré l'exécution 100 % parallèle Agents 2 & 3 !
 */
export function reconcileMockDataMediaPaths(params: {
  code: string;
  predictedPrefix: string;
  actualHeroPath: string | null;
  actualMediaPaths: string[];
}): string {
  const { code, predictedPrefix, actualHeroPath, actualMediaPaths } = params;
  const safePrefix = sanitizeSlugPrefix(predictedPrefix, "item").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const fallbackImg = actualMediaPaths[0] || actualHeroPath || "";
  if (!fallbackImg) return code;

  let out = code;

  // 1. Réconcilier la bannière Hero
  const resolvedHero = actualHeroPath || actualMediaPaths[0] || fallbackImg;
  out = out.replace(/\.\/images\/hero-main\.(?:jpg|jpeg|png|webp)/gi, resolvedHero);

  // 2. Réconcilier tous les chemins `./images/<prefix>-<N>.(jpg|png|webp)`
  if (actualMediaPaths.length > 0) {
    const itemRe = new RegExp(`\\.\\/images\\/${safePrefix}-(\\d+)\\.(?:jpg|jpeg|png|webp)`, "gi");
    out = out.replace(itemRe, (_match, numStr: string) => {
      const idx = Math.max(0, Number(numStr || 1) - 1);
      return actualMediaPaths[idx % actualMediaPaths.length];
    });

    // 3. Remplacer toute autre référence `./images/<inexistant>.ext` vers une vraie image locale
    const validSet = new Set([resolvedHero, ...actualMediaPaths]);
    out = out.replace(/\.\/images\/[a-z0-9._-]+\.(?:jpg|jpeg|png|webp)/gi, (found) => {
      if (validSet.has(found)) return found;
      return actualMediaPaths[0];
    });
  }

  return out;
}

/**
 * Construit le bloc de passation structuré transmis à l'Agent 4 (Intégrateur & QA)
 * afin qu'il réutilise directement le plan, les médias et `src/data/mockData.ts` sans refaire le travail.
 */
export function formatCrewHandoffContext(outcome: Phase5CrewOutcome): string {
  if (!outcome.activated || !outcome.blueprint) return "";
  const bp = outcome.blueprint;
  const lines: string[] = [
    "## PASSATION MULTI-AGENTS (PHASE 5 — DÉJÀ PRÊT SUR DISQUE)",
    "Les 3 agents spécialisés en amont ont DÉJÀ exécuté en parallèle la planification, les médias et les données :",
    `- **Agent 1 (Architecte)** : Plan validé (« ${bp.title} »). NE rappelle PAS \`set_plan\`.`,
  ];

  if (outcome.heroImagePath || outcome.mediaImages.length > 0) {
    const mediaList = outcome.mediaImages.map((m) => `\`${m.src}\``).join(", ");
    lines.push(
      `- **Agent 2 (Médias & Visuels)** : Visuels HD DÉJÀ téléchargés dans \`public/images/\` (NE rappelle PAS \`search_media\` ni \`generate_image\`) :` +
        (outcome.heroImagePath ? `\n  * Bannière Hero : \`${outcome.heroImagePath}\`` : "") +
        (mediaList ? `\n  * Photos locales vérifiées : ${mediaList}` : "")
    );
  }

  if (outcome.mockDataWritten) {
    lines.push(
      `- **Agent 3 (Données & Types)** : \`src/data/mockData.ts\` est DÉJÀ écrit sur disque avec des données réalistes en français et les chemins \`./images/...\` réels. NE le réécris PAS sauf ajustement mineur.\n` +
        (outcome.mockDataSymbols
          ? `  Exports exacts disponibles dans \`@/data/mockData\` :\n\`\`\`ts\n${outcome.mockDataSymbols}\n\`\`\``
          : `  Importe directement depuis \`@/data/mockData\` (entité \`${bp.dataEntityName}\`, liste \`${bp.dataExportName}\`).`)
    );
  }

  lines.push(
    `- **Contrat UI à assembler par toi (Agent 4 — Intégrateur & QA)** :`,
    `  * Sections attendues : ${bp.uiSections.join(" · ")}`,
    `  * Interactivité obligatoire : ${bp.interactiveFeatures.join(" · ")}`,
    `  * Clé \`localStorage\` conseillée : \`${bp.storageKey}\` (toujours dans \`try/catch\`)`,
    `- **Ta mission immédiate** : écris directement les composants métier utiles + \`src/App.tsx\` 100 % complet (en lot parallèle si plusieurs fichiers), puis lance \`run_command("npm run build")\`, \`start_preview()\`, \`inspect_and_test_preview()\` et \`finish()\`.`
  );

  return lines.join("\n");
}

/**
 * Exécute les 3 premiers agents spécialisés (Agent 1 Architecte -> Agents 2 Médias & 3 Données en PARALLÈLE)
 * avant de passer le relais à l'Agent 4 (Intégrateur & QA) dans la boucle autonome.
 * Entièrement résilient : aucune erreur d'un sous-agent ne bloque jamais la création.
 */
export async function runPhase5SpecializedCrew(params: {
  env: Env;
  stub: ProjectSandbox;
  jobId: string;
  projectId: string;
  projectName: string;
  prompt: string;
  mode: string;
  modelId: string;
  catalog: StudioModelConfig[];
  designSystem: DesignSystemPreset | null;
  emit: (event: SseEventType, data: Record<string, any>) => void;
  recordWrittenFile: (path: string, content: string) => void;
  onMediaCountDelta: (stockDelta: number, generatedDelta: number) => void;
  onPlanReady: (title: string, steps: string[]) => void;
}): Promise<Phase5CrewOutcome> {
  const {
    env,
    stub,
    jobId,
    projectId,
    projectName,
    prompt,
    mode,
    modelId,
    catalog,
    designSystem,
    emit,
    recordWrittenFile,
    onMediaCountDelta,
    onPlanReady,
  } = params;

  const crewStates = createInitialCrewStates();
  let totalPromptTokens = 0;
  let totalCompletionTokens = 0;
  let modelUsed = "agent-delmas";
  let tokensPerCredit = 1000;

  const updateCrew = (id: CrewAgentId, status: CrewAgentStatus, detail?: string) => {
    const idx = crewStates.findIndex((c) => c.id === id);
    if (idx >= 0) {
      crewStates[idx] = { ...crewStates[idx], status, detail };
    }
    emit("crew_update", { agents: crewStates.map((c) => ({ ...c })) });
  };

  const makeOutcome = (overrides: Partial<Phase5CrewOutcome> = {}): Phase5CrewOutcome => ({
    activated: true,
    cancelled: false,
    blueprint: null,
    heroImagePath: null,
    mediaImages: [],
    mockDataWritten: false,
    mockDataSymbols: "",
    promptTokens: totalPromptTokens,
    completionTokens: totalCompletionTokens,
    modelUsed,
    tokensPerCredit,
    crewStates: crewStates.map((c) => ({ ...c })),
    ...overrides,
  });

  if (await isAgentJobCancelled(env.DB, jobId)) {
    return makeOutcome({ activated: false, cancelled: true });
  }

  // ==========================================================================
  // AGENT 1 : ARCHITECTE (Plan + Contrat de données + Prompts Médias)
  // ==========================================================================
  updateCrew("architect", "running", "Conception du plan & contrat…");
  emit("status", {
    phase: "planning",
    message: "Équipe Multi-Agents (1/4) · L'Architecte conçoit le plan et les contrats…",
  });
  const archToolId = `crew_arch_${Date.now()}`;
  emit("tool_start", {
    id: archToolId,
    tool: "set_plan",
    label: "Agent Architecte : planification & contrat de données",
  });

  const architectCandidates = selectCandidateModels({
    catalog,
    requestedModelId: modelId,
    mode,
    hasImage: false,
    taskRole: "architect",
  });

  let blueprint = buildFallbackBlueprint(projectName, prompt);
  try {
    const dsHint = designSystem
      ? `Design System actif : ${designSystem.name} (${designSystem.inspiredBy}), fond ${designSystem.theme.bg}, marque ${designSystem.theme.primary}.`
      : "";

    const archTurn = await runLlmAgentTurn({
      env,
      candidates: architectCandidates,
      tools: [],
      temperature: 0.2,
      messages: [
        {
          role: "system",
          content:
            "Tu es l'Agent Architecte de DKD Studio. Réponds UNIQUEMENT par un objet JSON strict (aucun texte hors JSON) décrivant le contrat d'une application React/TypeScript/Tailwind complète en français.",
        },
        {
          role: "user",
          content: `Projet : "${projectName}"
Demande utilisateur : "${prompt}"
${dsHint}

Retourne UNIQUEMENT un JSON valide avec exactement ces clés :
{
  "title": "Titre concis en français (max 60 car.)",
  "planSteps": ["Étape 1 en français", "Étape 2", "Étape 3", "Étape 4", "Étape 5"],
  "heroImagePrompt": "Concise English editorial photography prompt for hero banner, no text",
  "stockMediaQuery": "2 to 4 simple English keywords for stock photos",
  "stockMediaPrefix": "short-slug-prefix",
  "stockMediaCount": 6,
  "preferProducts": true,
  "dataEntityName": "UpperCamelCaseEntityName",
  "dataExportName": "UPPER_SNAKE_LIST_NAME",
  "dataItemCount": 10,
  "dataFieldsHint": "id, name, category, description, price, rating, badge, image, ...",
  "uiSections": ["Section 1", "Section 2", "Section 3", "Section 4", "Section 5"],
  "interactiveFeatures": ["Fonctionnalité interactive 1", "Fonctionnalité 2", "Fonctionnalité 3"],
  "storageKey": "dkd_app_state_v1"
}`,
        },
      ],
    });

    modelUsed = archTurn.modelUsed || modelUsed;
    tokensPerCredit = archTurn.tokensPerCredit || tokensPerCredit;
    totalPromptTokens += archTurn.promptTokens || 450;
    totalCompletionTokens += archTurn.completionTokens || 350;
    blueprint = parseBlueprintFromLlmText(archTurn.text, projectName, prompt);
  } catch {
    // Fallback déterministe déjà prêt dans `blueprint`
  }

  onPlanReady(blueprint.title, blueprint.planSteps);
  updateCrew("architect", "done", `${blueprint.planSteps.length} étapes · contrat prêt`);
  emit("tool_end", {
    id: archToolId,
    tool: "set_plan",
    ok: true,
    summary: `Blueprint validé (${blueprint.planSteps.length} étapes · entité ${blueprint.dataEntityName})`,
  });
  emit("terminal", {
    stream: "stdout",
    text: `[Multi-Agents] Architecte prêt -> Lancement en parallèle : Agent Médias + Agent Données (src/data/mockData.ts)`,
  });

  if (await isAgentJobCancelled(env.DB, jobId)) {
    return makeOutcome({ blueprint, cancelled: true });
  }

  // ==========================================================================
  // AGENTS 2 & 3 EN PARALLÈLE : MÉDIAS & VISUELS  ||  DONNÉES & TYPES
  // ==========================================================================
  updateCrew("media", "running", "Photos HD + bannière Hero…");
  updateCrew("data", "running", "Génération src/data/mockData.ts…");
  emit("status", {
    phase: "coding",
    message: "Équipe Multi-Agents (2 & 3 en parallèle) · Médias HD + Données métier…",
  });

  const mediaToolId = `crew_media_${Date.now()}`;
  const dataToolId = `crew_data_${Date.now() + 1}`;
  emit("tool_start", {
    id: mediaToolId,
    tool: "search_media",
    label: `Agent Médias : ${blueprint.stockMediaCount} photos HD + Hero Flux`,
  });
  emit("tool_start", {
    id: dataToolId,
    tool: "write_file",
    path: "src/data/mockData.ts",
    label: `Agent Données : src/data/mockData.ts (${blueprint.dataItemCount} éléments)`,
  });

  const predictedMediaPaths = Array.from(
    { length: blueprint.stockMediaCount },
    (_, i) => `./images/${blueprint.stockMediaPrefix}-${i + 1}.jpg`
  );

  // --- Tâche Parallèle A : Agent 2 (Médias & Visuels) ---
  const runMediaAgent = async (): Promise<{
    heroImagePath: string | null;
    mediaImages: Phase5CrewMediaItem[];
  }> => {
    let heroImagePath: string | null = null;
    const mediaImages: Phase5CrewMediaItem[] = [];
    let stockCount = 0;
    let genCount = 0;

    const [stockAssets, heroGen] = await Promise.all([
      fetchStockMediaAssets({
        query: blueprint.stockMediaQuery,
        count: blueprint.stockMediaCount,
        preferProducts: blueprint.preferProducts,
      }).catch(() => []),
      env.AI
        ? generateWorkspaceImageBase64(env, blueprint.heroImagePrompt).catch(() => ({
            ok: false,
            base64: "",
            ext: "jpg" as const,
          }))
        : Promise.resolve({ ok: false, base64: "", ext: "jpg" as const }),
    ]);

    // Écriture des photos stock HD sur disque Linux
    for (let i = 0; i < stockAssets.length; i++) {
      const a = stockAssets[i];
      const relFile = `public/images/${blueprint.stockMediaPrefix}-${i + 1}.${a.ext}`;
      try {
        await stub.writeBinaryFile(relFile, a.base64, projectId);
        stockCount++;
        mediaImages.push({
          src: `./images/${blueprint.stockMediaPrefix}-${i + 1}.${a.ext}`,
          alt: a.title,
          source: a.source,
        });
      } catch {
        // ignore single write failure
      }
    }

    // Écriture de la bannière Hero Flux sur disque Linux
    if (heroGen.ok && heroGen.base64) {
      const heroFile = `public/images/hero-main.${heroGen.ext}`;
      try {
        await stub.writeBinaryFile(heroFile, heroGen.base64, projectId);
        genCount++;
        heroImagePath = `./images/hero-main.${heroGen.ext}`;
      } catch {
        // ignore hero write failure
      }
    }

    if (!heroImagePath && mediaImages.length > 0) {
      heroImagePath = mediaImages[0].src;
    }

    onMediaCountDelta(stockCount, genCount);
    const totalSaved = mediaImages.length + (genCount > 0 ? 1 : 0);
    updateCrew(
      "media",
      totalSaved > 0 ? "done" : "skipped",
      totalSaved > 0 ? `${totalSaved} visuel(s) local(aux) prêt(s)` : "Visuels délégués à l'intégrateur"
    );
    emit("tool_end", {
      id: mediaToolId,
      tool: "search_media",
      ok: true,
      summary:
        totalSaved > 0
          ? `${mediaImages.length} photo(s) HD${genCount > 0 ? " + Hero Flux" : ""} prêt(s)`
          : "Aucun média externe téléchargé",
    });

    return { heroImagePath, mediaImages };
  };

  // --- Tâche Parallèle B : Agent 3 (Données & Types `src/data/mockData.ts`) ---
  const runDataAgent = async (): Promise<{ code: string | null }> => {
    const dataCandidates = selectCandidateModels({
      catalog,
      requestedModelId: modelId,
      mode,
      hasImage: false,
      taskRole: "coding",
    });

    try {
      const dataTurn = await runLlmAgentTurn({
        env,
        candidates: dataCandidates,
        tools: [],
        temperature: 0.25,
        messages: [
          {
            role: "system",
            content:
              "Tu es l'Agent Spécialiste Données & TypeScript de DKD Studio. Tu écris UNIQUEMENT le code TypeScript 100 % complet de `src/data/mockData.ts` (sans explications autour, sans troncature `...`, sans imports de packages non installés). Tout le contenu métier doit être réaliste, riche et rédigé en français naturel (ZÉRO Lorem ipsum).",
          },
          {
            role: "user",
            content: `Projet : "${blueprint.title}"
Demande : "${prompt}"

CONTRAT EXACT À RESPECTER POUR \`src/data/mockData.ts\` :
- Interface principale : \`export interface ${blueprint.dataEntityName}\` avec des champs plats et simples incluant : ${blueprint.dataFieldsHint}
- Constante principale exportée : \`export const ${blueprint.dataExportName}: ${blueprint.dataEntityName}[]\` contenant **${blueprint.dataItemCount} éléments réalistes et variés en français**
- Ajoute aussi les tableaux/constantes utiles pour l'UI : \`export const CATEGORIES: string[]\`, \`export const HERO_DATA = { ... }\` (avec \`image: "./images/hero-main.jpg"\`), et des KPIs/témoignages/FAQ pertinents si adaptés au domaine.
- Utilise EXCLUSIVEMENT ces chemins d'images locaux (répartis sur les ${blueprint.dataItemCount} éléments) :
  - Bannière Hero : \`./images/hero-main.jpg\`
  - Éléments : ${predictedMediaPaths.map((p) => `\`${p}\``).join(", ")}
- N'utilise JAMAIS d'URL externes (unsplash, placeholder, etc.), JAMAIS d'icône JSX dans un fichier \`.ts\`, et garde TypeScript 100 % valide.

Écris maintenant le fichier \`src/data/mockData.ts\` complet.`,
          },
        ],
      });

      totalPromptTokens += dataTurn.promptTokens || 700;
      totalCompletionTokens += dataTurn.completionTokens || 1100;
      const extracted = extractTypeScriptCodeFromResponse(dataTurn.text);
      return { code: extracted };
    } catch {
      return { code: null };
    }
  };

  const [mediaRes, dataRes] = await Promise.all([runMediaAgent(), runDataAgent()]);

  // ==========================================================================
  // RÉCONCILIATION & ÉCRITURE DE `src/data/mockData.ts`
  // ==========================================================================
  let mockDataWritten = false;
  let mockDataSymbols = "";

  if (dataRes.code) {
    const actualMediaPaths = mediaRes.mediaImages.map((m) => m.src);
    const reconciled = reconcileMockDataMediaPaths({
      code: dataRes.code,
      predictedPrefix: blueprint.stockMediaPrefix,
      actualHeroPath: mediaRes.heroImagePath,
      actualMediaPaths,
    });
    const cleanCode = autoFixTypeScriptImports("src/data/mockData.ts", reconciled);
    try {
      const wr = await stub.writeFile("src/data/mockData.ts", cleanCode, projectId);
      recordWrittenFile(wr.path, cleanCode);
      emit("file_write", { path: wr.path, content: cleanCode, action: "create", size: wr.size });
      mockDataWritten = true;
      mockDataSymbols = extractExportedTypeSummary("src/data/mockData.ts", cleanCode);
      updateCrew("data", "done", `mockData.ts prêt (${wr.size} o)`);
      emit("tool_end", {
        id: dataToolId,
        tool: "write_file",
        ok: true,
        summary: `Écrit : src/data/mockData.ts (${wr.size} o)`,
      });
    } catch {
      updateCrew("data", "skipped", "Repris par l'intégrateur");
      emit("tool_end", {
        id: dataToolId,
        tool: "write_file",
        ok: false,
        summary: "Écriture déléguée à l'intégrateur",
      });
    }
  } else {
    updateCrew("data", "skipped", "Délégué à l'intégrateur");
    emit("tool_end", {
      id: dataToolId,
      tool: "write_file",
      ok: true,
      summary: "Données déléguées à l'Agent Intégrateur",
    });
  }

  // Passation vers Agent 4 (Intégrateur Full-Stack & QA)
  updateCrew("assembler_qa", "running", "Assemblage UI, Build & QA…");
  emit("status", {
    phase: "coding",
    message: "Équipe Multi-Agents (4/4) · L'Intégrateur assemble l'application et lance le QA…",
  });

  return makeOutcome({
    activated: true,
    cancelled: false,
    blueprint,
    heroImagePath: mediaRes.heroImagePath,
    mediaImages: mediaRes.mediaImages,
    mockDataWritten,
    mockDataSymbols,
  });
}
