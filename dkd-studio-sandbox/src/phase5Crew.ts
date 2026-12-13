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
import { hexLuminance } from "./goldenTemplate";
import { fetchStockMediaAssets } from "./mediaProvider";
import { generateWorkspaceImageBase64 } from "./imageGen";
import { extractExportedTypeSummary } from "./promptComposer";
import { runCompositeCodeAutofix } from "./phase9Composite";
import { computeTurnCredits, FLUX_IMAGE_CREDITS, resolveOutputTokenMultiplier } from "./phase2Optimizer";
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

export interface ArtDirectionContract {
  visualDepthStyle:
    | "glassmorphism-dark"
    | "editorial-hybrid"
    | "clean-minimal-light"
    | "bento-cockpit"
    | "vibrant-multi-color"
    | "pastel-airy"
    | "editorial-warm"
    | "neo-brutalist";
  heroLayout:
    | "full-bleed-glass-overlay"
    | "split-asymmetric-showcase"
    | "cinematic-portrait"
    | "bento-dashboard-header"
    | "full-bleed-editorial";
  bentoLayoutPlan: string;
  ambientLighting: string;
  typographyRule: string;
  chartsRequired: string[];
  kpiHighlights: string[];
}

export interface ProjectBlueprint {
  title: string;
  planSteps: string[];
  heroImagePrompt: string;
  secondaryImagePrompt: string;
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
  artDirection: ArtDirectionContract;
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
  secondaryImagePath: string | null;
  mediaImages: Phase5CrewMediaItem[];
  mockDataWritten: boolean;
  mockDataSymbols: string;
  promptTokens: number;
  completionTokens: number;
  creditsSpent: number;
  modelUsed: string;
  tokensPerCredit: number;
  crewStates: CrewAgentState[];
}

export function createInitialCrewStates(): CrewAgentState[] {
  return [
    {
      id: "architect",
      label: "Architecte & DA",
      role: "Direction Artistique & contrat",
      status: "pending",
    },
    {
      id: "media",
      label: "Médias & Visuels",
      role: "Photos HD & 2 visuels Flux",
      status: "pending",
    },
    {
      id: "data",
      label: "Données & Types",
      role: "mockData.ts + KPIs/Charts",
      status: "pending",
    },
    {
      id: "assembler_qa",
      label: "Développeur & QA",
      role: "UI Haut de Gamme & Chromium",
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
        "Verrouiller la direction artistique culinaire et l'architecture du menu",
        "Télécharger les photos gastronomiques HD et générer 2 visuels éditoriaux Flux",
        "Structurer la carte des plats, KPIs et avis clients dans mockData.ts",
        "Assembler le Hero éditorial, le Bento Grid signature, la réservation et le panier",
        "Compiler, tester dans Chromium et valider le rendu visuel final",
      ],
      heroImagePrompt: `Editorial gourmet restaurant table spread for ${cleanTitle}, warm atmospheric lighting, artisanal dishes, shallow depth of field, magazine cover quality`,
      secondaryImagePrompt: `Atmospheric chef plating fine dining dish in warm modern restaurant kitchen, shallow depth of field, editorial lighting`,
      stockMediaQuery: "gourmet restaurant dish food",
      stockMediaPrefix: "dish",
      stockMediaCount: 6,
      preferProducts: false,
      dataEntityName: "MenuItem",
      dataExportName: "MENU_ITEMS",
      dataItemCount: 10,
      dataFieldsHint: "id, name, category, description, price, rating, prepTime, isChefSpecial, dietaryTags, image",
      uiSections: [
        "Barre de navigation vitrée (.glass-surface) avec accès carte, réservation et panier",
        "Hero éditorial asymétrique plein impact avec visuel Flux et carte verre flottante",
        "Bento Grid asymétrique (col-span-7 + col-span-5) des spécialités du chef",
        "Carte interactive filtrable par catégorie, recherche live, modal détail et tiroir panier",
        "Bannière ambiance plein cadre (feature-showcase) + avis clients + réservation de table",
      ],
      interactiveFeatures: [
        "Filtre par catégorie + recherche temps réel",
        "Panier de commande (ajout, quantités, suppression, validation avec Toast)",
        "Modal réservation de table avec persistance localStorage",
      ],
      storageKey: `dkd_${storageSlug}_v1`,
      artDirection: {
        visualDepthStyle: "editorial-hybrid",
        heroLayout: "split-asymmetric-showcase",
        bentoLayoutPlan: "Grille 12 colonnes asymétrique : plat signature col-span-7 + duo découvertes col-span-5, espacements py-20 et gap-6",
        ambientLighting: "Fond atmosphérique chaleureux avec halo radial ambre subtil et cartes bordures 1px",
        typographyRule: "Hero massif text-5xl md:text-7xl font-bold tracking-tight leading-none en Playfair Display + corps Plus Jakarta Sans",
        chartsRequired: [],
        kpiHighlights: ["4.9/5 Avis Clients", "18 Plats Signature", "100 % Produits Frais", "12 Ans de Savoir-Faire"],
      },
    };
  }

  if (isShop) {
    return {
      title: cleanTitle,
      planSteps: [
        "Concevoir la direction artistique boutique (style Véora/D2C) et le parcours d'achat",
        "Télécharger les photos produits HD et générer 2 visuels éditoriaux Flux",
        "Générer le catalogue produits, catégories, KPIs et avis dans mockData.ts",
        "Assembler le Hero éditorial, les catégories visuelles, la grille Best Sellers et le tiroir panier",
        "Compiler, tester dans Chromium et valider l'aperçu final",
      ],
      heroImagePrompt: `Modern high-fashion flagship commercial hero photography for ${cleanTitle}, clean studio lighting, sculptural pastel backdrop, editorial lookbook quality`,
      secondaryImagePrompt: `Dark moody editorial brand campaign banner for ${cleanTitle}, two stylish models or flagship products, dramatic soft studio rim light, commercial photography`,
      stockMediaQuery: "electronics fashion accessories product",
      stockMediaPrefix: "prod",
      stockMediaCount: 6,
      preferProducts: true,
      dataEntityName: "Product",
      dataExportName: "PRODUCTS",
      dataItemCount: 10,
      dataFieldsHint: "id, name, category, price, originalPrice, rating, reviewsCount, badge, stock, description, image",
      uiSections: [
        "Header e-commerce épuré avec recherche live, favoris et compteur panier",
        "Hero éditorial 2 colonnes avec titre massif, mot-clé coloré, visuel Flux et bandeau 4 garanties",
        "Section Catégories visuelles cliquables + Grille Best Sellers 4 colonnes avec filtres/tri",
        "Modal fiche produit (variantes/taille/quantité) + tiroir panier avec code promo",
        "Bannière éditoriale sombre plein cadre (feature-showcase) avec 3 KPIs forts + Footer complet",
      ],
      interactiveFeatures: [
        "Recherche instantanée, filtres catégories visuels et tri dynamique",
        "Ajout au panier, gestion quantités, favoris persistants en localStorage",
        "Tunnel de validation de commande simulé avec confirmation ToastBanner",
      ],
      storageKey: `dkd_${storageSlug}_v1`,
      artDirection: {
        visualDepthStyle: "clean-minimal-light",
        heroLayout: "split-asymmetric-showcase",
        bentoLayoutPlan: "Hero split + 4 cartes catégories visuelles + grille produits 4 colonnes aérée (gap-6) + bannière sombre éditoriale 8/4",
        ambientLighting: "Surface porcelaine lumineuse, ombres portées douces et bannière campagne contrastée avec halo subtil",
        typographyRule: "Hero massif text-5xl md:text-7xl font-bold tracking-tight leading-none avec mot-clé accent en brand-primary",
        chartsRequired: [],
        kpiHighlights: ["10K+ Clients Satisfaits", "500+ Pièces Exclusives", "4.9/5 Note Moyenne", "Livraison 48h"],
      },
    };
  }

  if (isTravel) {
    return {
      title: cleanTitle,
      planSteps: [
        "Verrouiller la direction artistique voyage/séjours et le parcours de réservation",
        "Télécharger les photos d'hébergements HD et générer 2 panoramas Flux",
        "Préparer le catalogue des lieux, équipements, KPIs et avis dans mockData.ts",
        "Assembler le Hero immersif, le Bento destinations, les filtres et le simulateur de séjour",
        "Compiler, tester l'interactivité dans Chromium et livrer l'aperçu",
      ],
      heroImagePrompt: `Architectural luxury boutique hotel and alpine/coastal panorama for ${cleanTitle}, golden hour natural light, editorial travel photography`,
      secondaryImagePrompt: `Serene mountain lake landscape overlooking modern sanctuary at sunrise for ${cleanTitle}, atmospheric depth, Leica editorial travel photo`,
      stockMediaQuery: "hotel villa interior architecture travel",
      stockMediaPrefix: "stay",
      stockMediaCount: 6,
      preferProducts: false,
      dataEntityName: "Listing",
      dataExportName: "LISTINGS",
      dataItemCount: 10,
      dataFieldsHint: "id, title, location, category, pricePerNight, rating, guests, amenities, description, image",
      uiSections: [
        "Navigation vitrée avec barre de recherche destination et favoris",
        "Hero panoramique plein cadre avec carte recherche GlassCard flottante",
        "Bento Grid asymétrique des destinations phares + grille filtrable avec favoris",
        "Modal détail avec calculateur interactif de nuits/voyageurs et confirmation",
        "Bannière éditoriale plein cadre (feature-showcase) + avis vérifiés + pied de page",
      ],
      interactiveFeatures: [
        "Filtres par type, budget max et recherche par ville",
        "Favoris + calculateur interactif de réservation sauvegardé en localStorage",
        "Notifications ToastBanner et gestion des états vides",
      ],
      storageKey: `dkd_${storageSlug}_v1`,
      artDirection: {
        visualDepthStyle: "editorial-hybrid",
        heroLayout: "full-bleed-glass-overlay",
        bentoLayoutPlan: "Hero plein cadre + Bento asymétrique (col-span-7 + col-span-5) + grille séjours 3 colonnes aérées (py-20, gap-6)",
        ambientLighting: "Voile contrasté sur photographie panoramique + GlassCard flottante bg-white/10 backdrop-blur-md",
        typographyRule: "Hero massif text-5xl md:text-7xl font-bold tracking-tight leading-none + sous-titres contrastés",
        chartsRequired: [],
        kpiHighlights: ["1 200+ Séjours Vérifiés", "4.9/5 Note Voyageurs", "35+ Destinations", "Support 24/7"],
      },
    };
  }

  if (isSaas) {
    const isFinance = /(finance|banque|budget|patrimoine|wealth|tr[eé]sorerie|invest|portefeuille|d[eé]pense|cashflow)/i.test(hay);
    return {
      title: cleanTitle,
      planSteps: [
        "Définir la direction artistique cockpit Glassmorphism/Bento et les vues métier",
        "Générer les visuels éditoriaux Flux et les assets locaux HD",
        "Créer les KPIs crédibles, séries graphiques Recharts (Area/Bar/Pie/Radar) et dossiers dans mockData.ts",
        "Assembler le cockpit Bento Grid interactif avec graphiques Recharts, filtres, CRUD et toggle thème",
        "Compiler, vérifier dans Chromium et livrer l'aperçu",
      ],
      heroImagePrompt: isFinance
        ? `Dramatic misty mountain summit at twilight deep oceanic teal atmosphere for ${cleanTitle}, cinematic wealth editorial landscape, serene luxury mood`
        : `Sleek dark futuristic architectural workspace and luminous glass surfaces for ${cleanTitle}, ambient cyan glow, editorial photography`,
      secondaryImagePrompt: isFinance
        ? `Person standing on scenic mountain overlook facing calm alpine lake at sunrise for ${cleanTitle}, aspirational financial clarity, editorial photography`
        : `Minimalist executive design team reviewing analytics on wide studio display for ${cleanTitle}, crisp architectural daylight`,
      stockMediaQuery: isFinance ? "mountain landscape architecture finance" : "modern office workspace technology team",
      stockMediaPrefix: "asset",
      stockMediaCount: 4,
      preferProducts: false,
      dataEntityName: "WorkspaceRecord",
      dataExportName: "INITIAL_RECORDS",
      dataItemCount: 10,
      dataFieldsHint: "id, title, category, status, owner, amount, progress, updatedAt, priority, image",
      uiSections: [
        "Topbar / App Shell vitré avec navigation multi-vues, sélecteur de période et action + Nouveau",
        "Bento Grid asymétrique (col-span-4 / col-span-5 / col-span-3) avec GlassCard + AmbientGlow",
        "Suite de graphiques Recharts réactifs (AreaChart dégradé, BarChart mensuel, PieChart donut ou RadarChart)",
        "Tableau métier filtrable/triable avec chiffres tabular-nums, création/édition Modal et Drawer détail",
        "Persistance localStorage complète + notifications ToastBanner sur chaque action",
      ],
      interactiveFeatures: [
        "Sélecteur de période (7j / 30j / 12 mois) recalculant KPIs et graphiques Recharts en direct",
        "Création, modification de statut et suppression persistées en localStorage",
        "Bento Grid interactif avec GlassCard, filtres multi-critères et ToastBanner",
      ],
      storageKey: `dkd_${storageSlug}_v1`,
      artDirection: {
        visualDepthStyle: isFinance ? "bento-cockpit" : "glassmorphism-dark",
        heroLayout: isFinance ? "bento-dashboard-header" : "full-bleed-glass-overlay",
        bentoLayoutPlan: "Bento Grid 12 colonnes asymétrique : Ligne 1 (col-span-4 solde+objectifs | col-span-5 BarChart flux | col-span-3 RadarChart/KPIs) + Ligne 2 (col-span-7 AreaChart + table | col-span-5 PieChart donut), gap-6 et p-6/p-8",
        ambientLighting: "Halos radiaux subtils <AmbientGlow /> (blur-3xl opacity-20) + cartes GlassCard bg-white/10 backdrop-blur-md border border-white/15",
        typographyRule: "Titres massifs tracking-tight leading-none + chiffres KPI en font-mono tabular-nums + sous-titres atténués",
        chartsRequired: [
          "AreaChart (courbe dégradée évolution mensuelle avec Tooltip personnalisé)",
          "BarChart (flux/revenus par mois avec barres arrondies et mois actif mis en valeur)",
          "PieChart (donut répartition par catégorie avec légende chiffrée) ou RadarChart (structure 5 axes)",
        ],
        kpiHighlights: ["$482,230 Volume Total", "+12.4 % Croissance", "93 % Objectifs Atteints", "4.9/5 Score Qualité"],
      },
    };
  }

  return {
    title: cleanTitle,
    planSteps: [
      "Verrouiller la direction artistique studio (profondeur, Bento Grid, typographie massive)",
      "Télécharger les visuels HD locaux et générer 2 visuels éditoriaux Flux",
      "Rédiger les données crédibles, KPIs, réalisations et témoignages dans src/data/mockData.ts",
      "Assembler le Hero cinématique, le Bento Grid asymétrique et les interactions complètes",
      "Compiler, vérifier dans Chromium et valider l'aperçu final",
    ],
    heroImagePrompt: `Cinematic high-craft digital agency editorial hero visual for ${cleanTitle}, warm atmospheric studio rim lighting, sleek modern composition, no text`,
    secondaryImagePrompt: `Creative design team collaborating in architectural glass studio with warm ambient lighting for ${cleanTitle}, editorial photography`,
    stockMediaQuery: "modern workspace design lifestyle",
    stockMediaPrefix: "media",
    stockMediaCount: 5,
    preferProducts: false,
    dataEntityName: "CatalogItem",
    dataExportName: "CATALOG_ITEMS",
    dataItemCount: 9,
    dataFieldsHint: "id, title, category, summary, highlight, metric, tag, image",
    uiSections: [
      "Navigation vitrée (.glass-surface) minimaliste avec liens fluides et CTA principal",
      "Hero cinématique asymétrique avec titre massif, visuel Flux HD et cartes KPI GlassCard flottantes",
      "Ruban de confiance (Marquee) + Bento Grid asymétrique (col-span-5 + col-span-7) des réalisations/offres",
      "Modal étude de cas détaillée + section Tarifs/Devis interactive persistée en localStorage",
      "Bannière CTA plein impact + bandeau 4 KPIs crédibles + FAQ Accordion et Footer complet",
    ],
    interactiveFeatures: [
      "Recherche live + filtres par catégorie avec EmptyState",
      "Études de cas en Modal + formulaire devis/contact persisté en localStorage",
      "Retours immédiats via ToastBanner sans aucun bouton mort",
    ],
    storageKey: `dkd_${storageSlug}_v1`,
    artDirection: {
      visualDepthStyle: "glassmorphism-dark",
      heroLayout: "cinematic-portrait",
      bentoLayoutPlan: "Bento Grid 12 colonnes asymétrique : photo verticale col-span-5 + récit et 2 cartes métriques contrastées col-span-7 (jamais 3 colonnes identiques), py-20 et gap-6",
      ambientLighting: "Halos radiaux <AmbientGlow /> (blur-3xl opacity-20) + GlassCard bg-white/10 backdrop-blur-md border border-white/15",
      typographyRule: "Hero massif text-5xl md:text-7xl font-bold tracking-tight leading-none + fort contraste sous-titres",
      chartsRequired: [],
      kpiHighlights: ["500+ Projets Livrés", "98 % Rétention Client", "4.9/5 Note Moyenne", "8+ Ans d'Expertise"],
    },
  };
}

/**
 * Parse et valide le JSON retourné par l'Agent 1 (Architecte) avec fallback déterministe garanti.
 */
export function parseBlueprintFromLlmText(
  rawText: string,
  projectName: string,
  prompt: string,
  designSystem?: DesignSystemPreset | null
): ProjectBlueprint {
  const fb = buildFallbackBlueprint(projectName, prompt);
  const isLightDs = designSystem ? hexLuminance(designSystem.theme.bg) >= 0.25 : false;
  if (isLightDs && /glassmorphism-dark|dark/i.test(fb.artDirection.visualDepthStyle)) {
    fb.artDirection.visualDepthStyle = "vibrant-multi-color";
    fb.artDirection.heroLayout = "split-asymmetric-showcase";
    fb.artDirection.ambientLighting =
      "Surfaces lumineuses contrastées bg-brand-surfaceTint + aplats multi-couleurs primary/secondary/accent/tertiary";
  }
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

  const rawAd = parsed.artDirection && typeof parsed.artDirection === "object" ? parsed.artDirection : {};
  const allowedDepth = new Set([
    "glassmorphism-dark",
    "editorial-hybrid",
    "clean-minimal-light",
    "bento-cockpit",
    "vibrant-multi-color",
    "pastel-airy",
    "editorial-warm",
    "neo-brutalist",
  ]);
  const allowedHero = new Set([
    "full-bleed-glass-overlay",
    "split-asymmetric-showcase",
    "cinematic-portrait",
    "bento-dashboard-header",
    "full-bleed-editorial",
  ]);
  const rawCharts = Array.isArray(rawAd.chartsRequired)
    ? rawAd.chartsRequired.map((c: any) => String(c || "").trim()).filter(Boolean).slice(0, 5)
    : [];
  const rawKpis = Array.isArray(rawAd.kpiHighlights)
    ? rawAd.kpiHighlights.map((k: any) => String(k || "").trim()).filter(Boolean).slice(0, 6)
    : [];

  const rawDepth = allowedDepth.has(String(rawAd.visualDepthStyle || ""))
    ? (rawAd.visualDepthStyle as ArtDirectionContract["visualDepthStyle"])
    : fb.artDirection.visualDepthStyle;
  // Garde-fou contraste : ne JAMAIS imposer glassmorphism-dark sur un Design System clair !
  const safeDepth: ArtDirectionContract["visualDepthStyle"] =
    isLightDs && /glassmorphism-dark/i.test(rawDepth) ? fb.artDirection.visualDepthStyle : rawDepth;

  return {
    title: String(parsed.title || "").trim().slice(0, 72) || fb.title,
    planSteps: rawSteps.length >= 3 ? rawSteps : fb.planSteps,
    heroImagePrompt: String(parsed.heroImagePrompt || "").trim().slice(0, 360) || fb.heroImagePrompt,
    secondaryImagePrompt: String(parsed.secondaryImagePrompt || "").trim().slice(0, 360) || fb.secondaryImagePrompt,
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
    artDirection: {
      visualDepthStyle: safeDepth,
      heroLayout: allowedHero.has(String(rawAd.heroLayout || ""))
        ? (rawAd.heroLayout as ArtDirectionContract["heroLayout"])
        : fb.artDirection.heroLayout,
      bentoLayoutPlan: String(rawAd.bentoLayoutPlan || "").trim().slice(0, 260) || fb.artDirection.bentoLayoutPlan,
      ambientLighting:
        isLightDs && /glassmorphism-dark/i.test(rawDepth)
          ? fb.artDirection.ambientLighting
          : String(rawAd.ambientLighting || "").trim().slice(0, 220) || fb.artDirection.ambientLighting,
      typographyRule: String(rawAd.typographyRule || "").trim().slice(0, 220) || fb.artDirection.typographyRule,
      chartsRequired: rawCharts.length > 0 ? rawCharts : fb.artDirection.chartsRequired,
      kpiHighlights: rawKpis.length >= 2 ? rawKpis : fb.artDirection.kpiHighlights,
    },
  };
}

function hasBalancedDelimiters(code: string): boolean {
  let braces = 0;
  let brackets = 0;
  let parens = 0;
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = 0; i < code.length; i++) {
    const ch = code[i];
    const next = code[i + 1] || "";
    if (inLineComment) {
      if (ch === "\n") inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === "*" && next === "/") {
        inBlockComment = false;
        i++;
      }
      continue;
    }
    if (inSingle) {
      if (ch === "\\") { i++; continue; }
      if (ch === "'" || ch === "\n") inSingle = false;
      continue;
    }
    if (inDouble) {
      if (ch === "\\") { i++; continue; }
      if (ch === '"' || ch === "\n") inDouble = false;
      continue;
    }
    if (inTemplate) {
      if (ch === "\\") { i++; continue; }
      if (ch === "`") inTemplate = false;
      continue;
    }
    if (ch === "/" && next === "/") { inLineComment = true; i++; continue; }
    if (ch === "/" && next === "*") { inBlockComment = true; i++; continue; }
    if (ch === "'") { inSingle = true; continue; }
    if (ch === '"') { inDouble = true; continue; }
    if (ch === "`") { inTemplate = true; continue; }

    if (ch === "{") braces++;
    else if (ch === "}") { braces--; if (braces < 0) return false; }
    else if (ch === "[") brackets++;
    else if (ch === "]") { brackets--; if (brackets < 0) return false; }
    else if (ch === "(") parens++;
    else if (ch === ")") { parens--; if (parens < 0) return false; }
  }
  return !inSingle && !inDouble && !inTemplate && !inBlockComment && braces === 0 && brackets === 0 && parens === 0;
}

/**
 * Extrait un fichier TypeScript propre et complet de la sortie texte de l'Agent 3 (Données).
 * Retourne `null` si la sortie est vide, tronquée (ellipses FR/EN ou accolades déséquilibrées) ou sans export valide.
 */
export function extractTypeScriptCodeFromResponse(rawText: string): string | null {
  const str = String(rawText || "").trim();
  if (!str) return null;

  let code = str;
  const fenced = str.match(/```(?:typescript|ts|tsx)?\s*\n([\s\S]*?)\n```/i);
  if (fenced?.[1]) {
    code = fenced[1].trim();
  } else {
    // Si une balise ouvrante ```ts est présente SANS fermeture, c'est une sortie tronquée -> rejeter !
    const openFenceIdx = str.search(/```(?:typescript|ts|tsx)?\s*\n/i);
    if (openFenceIdx >= 0) {
      return null;
    }
    code = str.replace(/^```(?:typescript|ts|tsx)?\s*/i, "").replace(/\s*```$/i, "").trim();
  }

  if (code.length < 180) return null;
  if (!/\bexport\s+(?:interface|type|const|function)\b/.test(code)) return null;
  if (
    /\/\/\s*\.\.\.\s*(rest|remaining|existing|more|unchanged|reste|autres|suite|existant|etc)/i.test(code) ||
    /\/\*\s*\.\.\.\s*(rest|remaining|existing|unchanged|reste|autres|suite|etc)/i.test(code)
  ) {
    return null;
  }
  if (!hasBalancedDelimiters(code)) {
    return null;
  }
  return code;
}

/**
 * Réconcilie de manière 100 % déterministe les chemins d'images prédits dans `mockData.ts`
 * avec les VRAIS fichiers écrits sur disque par l'Agent 2 (Médias) :
 *  - Normalise `/images/...` -> `./images/...`
 *  - Aligne l'extension réelle (`.jpg` / `.png` / `.webp`)
 *  - Boucle proprement modulo `effectivePool.length` (même si seul le Hero Flux a réussi)
 *  - Garantit ZÉRO image cassée (`naturalWidth = 0`) malgré l'exécution 100 % parallèle Agents 2 & 3 !
 */
export function reconcileMockDataMediaPaths(params: {
  code: string;
  predictedPrefix: string;
  actualHeroPath: string | null;
  actualSecondaryPath?: string | null;
  actualMediaPaths: string[];
}): string {
  const { code, predictedPrefix, actualHeroPath, actualSecondaryPath = null, actualMediaPaths } = params;
  const safePrefix = sanitizeSlugPrefix(predictedPrefix, "item").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const fallbackImg = actualMediaPaths[0] || actualHeroPath || actualSecondaryPath || "";
  if (!fallbackImg) return code;

  // Normaliser d'abord tout `/images/...` en `./images/...` pour qu'aucun chemin n'échappe à la réconciliation
  let out = code.replace(/(["'`])\/images\/([A-Za-z0-9._/-]+)\1/g, "$1./images/$2$1");

  // 1. Réconcilier la bannière Hero et le visuel éditorial secondaire
  const resolvedHero = actualHeroPath || actualMediaPaths[0] || fallbackImg;
  const resolvedSecondary = actualSecondaryPath || actualMediaPaths[1] || resolvedHero;
  out = out.replace(/\.\/images\/hero-main\.(?:jpg|jpeg|png|webp)/gi, resolvedHero);
  out = out.replace(/\.\/images\/feature-showcase\.(?:jpg|jpeg|png|webp)/gi, resolvedSecondary);

  // 2. Pool effectif (photos stock si présentes, sinon repli sur Hero / Secondary pour zéro 404 !)
  const effectivePool =
    actualMediaPaths.length > 0
      ? actualMediaPaths
      : Array.from(new Set([resolvedHero, resolvedSecondary].filter(Boolean)));

  if (effectivePool.length > 0) {
    const itemRe = new RegExp(`\\.\\/images\\/${safePrefix}-(\\d+)\\.(?:jpg|jpeg|png|webp)`, "gi");
    out = out.replace(itemRe, (_match, numStr: string) => {
      const idx = Math.max(0, Number(numStr || 1) - 1);
      return effectivePool[idx % effectivePool.length];
    });

    // 3. Remplacer toute autre référence `./images/<inexistant>.ext` vers une vraie image locale vérifiée
    const validSet = new Set([resolvedHero, resolvedSecondary, ...effectivePool]);
    out = out.replace(/\.\/images\/[a-z0-9._-]+\.(?:jpg|jpeg|png|webp)/gi, (found) => {
      if (validSet.has(found)) return found;
      return effectivePool[0];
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
  const ad = bp.artDirection;
  const lines: string[] = [
    "## PASSATION MULTI-AGENTS (ARCHITECTURE EN 2 ÉTAPES — DIRECTION ARTISTIQUE VERROUILLÉE)",
    "L'Agent Architecte / Directeur Artistique, l'Agent Médias et l'Agent Données ont DÉJÀ préparé le socle sur disque :",
    `- **Agent 1 (Architecte & Directeur Artistique)** : Plan validé (« ${bp.title} »). NE rappelle PAS \`set_plan\`.`,
    `  * **Style de profondeur imposé** : \`${ad.visualDepthStyle}\` · Layout Hero : \`${ad.heroLayout}\``,
    `  * **Plan Bento Grid (Asymétrie obligatoire)** : ${ad.bentoLayoutPlan}`,
    `  * **Lumière & Profondeur** : ${ad.ambientLighting}`,
    `  * **Typographie** : ${ad.typographyRule}`,
    `  * **KPIs crédibles à mettre en scène** : ${ad.kpiHighlights.join(" · ")}`,
    ...(ad.chartsRequired.length > 0
      ? [`  * **Graphiques \`Recharts\` OBLIGATOIRES** : ${ad.chartsRequired.join(" | ")}`]
      : []),
  ];

  if (outcome.heroImagePath || outcome.secondaryImagePath || outcome.mediaImages.length > 0) {
    const mediaList = outcome.mediaImages.map((m) => `\`${m.src}\``).join(", ");
    lines.push(
      `- **Agent 2 (Médias & Visuels)** : Visuels HD DÉJÀ téléchargés dans \`public/images/\` (NE rappelle PAS \`search_media\` ni \`generate_image\`) :` +
        (outcome.heroImagePath ? `\n  * Bannière Hero : \`${outcome.heroImagePath}\`` : "") +
        (outcome.secondaryImagePath ? `\n  * Visuel Éditorial / Section Mise en Avant : \`${outcome.secondaryImagePath}\`` : "") +
        (mediaList ? `\n  * Photos locales vérifiées : ${mediaList}` : "")
    );
  } else {
    lines.push(
      `- **Agent 2 (MÉDIAS MANQUANTS)** : Aucune image n'a pu être pré-téléchargée. Appelle \`search_media()\` et \`generate_image()\` avant d'afficher des \`<img src="./images/..." />\`.`
    );
  }

  if (outcome.mockDataWritten) {
    lines.push(
      `- **Agent 3 (Données & Types)** : \`src/data/mockData.ts\` est DÉJÀ écrit sur disque avec des données réalistes en français, KPIs, séries graphiques et chemins \`./images/...\` réels. NE le réécris PAS sauf ajustement mineur.\n` +
        (outcome.mockDataSymbols
          ? `  Exports exacts disponibles dans \`@/data/mockData\` :\n\`\`\`ts\n${outcome.mockDataSymbols}\n\`\`\``
          : `  Importe directement depuis \`@/data/mockData\` (entité \`${bp.dataEntityName}\`, liste \`${bp.dataExportName}\`).`)
    );
  } else {
    lines.push(
      `- **Agent 3 (DONNÉES MANQUANTES)** : \`src/data/mockData.ts\` n'a pas pu être généré par l'Agent Données. Écris d'abord \`src/data/mockData.ts\` complet (entité \`${bp.dataEntityName}\`, liste \`${bp.dataExportName}\`) avant \`src/App.tsx\`.`
    );
  }

  const isDarkStyle = /glassmorphism-dark|dark/i.test(ad.visualDepthStyle);
  const styleInstruction = isDarkStyle
    ? "verre `<GlassCard variant=\"dark-overlay\" />`, halos `<AmbientGlow />`, palette riche et contraste élevé"
    : "surfaces lumineuses fidèles au thème (`bg-brand-bg`, `bg-brand-surface`, `bg-brand-surfaceTint`), palette multi-couleurs (`primary`, `accent`, `secondary`, `tertiary`), zéro glassmorphism sombre forcé";
  lines.push(
    `- **Contrat UI à assembler par toi (Agent 4 — Développeur Senior & QA)** :`,
    `  * Sections attendues : ${bp.uiSections.join(" · ")}`,
    `  * Interactivité obligatoire : ${bp.interactiveFeatures.join(" · ")}`,
    `  * Clé \`localStorage\` conseillée : \`${bp.storageKey}\` (toujours dans \`try/catch\`)`,
    `- **Ta mission immédiate** : respecte CHAQUE règle de Direction Artistique ci-dessus (${styleInstruction}, Bento Grid asymétrique \`colSpan={7}\`/\`colSpan={5}\`, typographie massive, vrais graphiques \`Recharts\` aux couleurs \`var(--chart-1..5)\` si demandés, toutes les images locales affichées en \`object-cover\`). Écris les composants métier + \`src/App.tsx\` 100 % complet, puis lance \`run_command("npm run build")\`, \`start_preview()\`, \`inspect_and_test_preview()\` et \`finish()\`.`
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
  isCancelledLocal?: () => boolean;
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
    isCancelledLocal,
  } = params;

  const crewStates = createInitialCrewStates();
  let totalPromptTokens = 0;
  let totalCompletionTokens = 0;
  let totalCreditsSpent = 0;
  let modelUsed = "agent-delmas";
  let tokensPerCredit = 1000;
  let cancelledFlag = false;

  const checkCancelled = async (): Promise<boolean> => {
    if (cancelledFlag) return true;
    if (isCancelledLocal && isCancelledLocal()) {
      cancelledFlag = true;
      return true;
    }
    if (await isAgentJobCancelled(env.DB, jobId)) {
      cancelledFlag = true;
      return true;
    }
    return false;
  };

  const updateCrew = (id: CrewAgentId, status: CrewAgentStatus, detail?: string) => {
    const idx = crewStates.findIndex((c) => c.id === id);
    if (idx >= 0) {
      crewStates[idx] = { ...crewStates[idx], status, detail };
    }
    emit("crew_update", { agents: crewStates.map((c) => ({ ...c })) });
  };

  const makeOutcome = (overrides: Partial<Phase5CrewOutcome> = {}): Phase5CrewOutcome => ({
    activated: true,
    cancelled: cancelledFlag,
    blueprint: null,
    heroImagePath: null,
    secondaryImagePath: null,
    mediaImages: [],
    mockDataWritten: false,
    mockDataSymbols: "",
    promptTokens: totalPromptTokens,
    completionTokens: totalCompletionTokens,
    creditsSpent: totalCreditsSpent,
    modelUsed,
    tokensPerCredit,
    crewStates: crewStates.map((c) => ({ ...c })),
    ...overrides,
  });

  if (await checkCancelled()) {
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

  const isLightDs = designSystem ? hexLuminance(designSystem.theme.bg) >= 0.25 : false;
  let blueprint = parseBlueprintFromLlmText("", projectName, prompt, designSystem);
  try {
    const dsHint = designSystem
      ? `Design System actif (${isLightDs ? "THÈME CLAIR / LUMINEUX — NE PAS imposer de fond noir ou glassmorphism-dark" : "THÈME SOMBRE CINÉMATIQUE"}) : ${designSystem.name} (${designSystem.inspiredBy}).
Palette complète : fond ${designSystem.theme.bg}, surface ${designSystem.theme.surface}, encre ${designSystem.theme.ink}, primaire ${designSystem.theme.primary}, accent ${designSystem.theme.accent}${designSystem.theme.secondary ? `, secondaire ${designSystem.theme.secondary}` : ""}${designSystem.theme.tertiary ? `, tertiaire ${designSystem.theme.tertiary}` : ""}.
Polices : ${designSystem.theme.displayFont} + ${designSystem.theme.bodyFont}.
Extraits DESIGN.md :\n${designSystem.designMd.slice(0, 750)}`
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
            "Tu es l'Agent Architecte & Directeur Artistique Senior de DKD Studio (niveau Dribbble/Figma/v0/Lovable). Avant la moindre ligne de code, tu conçois une Direction Artistique fidèle au Design System actif (clair multi-couleurs, vibrant pop, pastel, éditorial chaleureux, néo-brutaliste OU sombre glassmorphism selon le thème — JAMAIS uniforme), avec Bento Grid asymétrique, typographie massive, graphiques Recharts, KPIs crédibles et 2 prompts visuels Flux. Réponds UNIQUEMENT par un objet JSON strict (aucun texte hors JSON).",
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
  "heroImagePrompt": "Concise English editorial/commercial photography prompt for hero banner, studio lighting, atmospheric depth, no text",
  "secondaryImagePrompt": "Concise English editorial visual prompt for secondary showcase banner or lifestyle section, no text",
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
  "storageKey": "dkd_app_state_v1",
  "artDirection": {
    "visualDepthStyle": "${isLightDs ? "vibrant-multi-color | pastel-airy | editorial-warm | neo-brutalist | clean-minimal-light" : "glassmorphism-dark | bento-cockpit | editorial-hybrid"}",
    "heroLayout": "split-asymmetric-showcase | full-bleed-editorial | bento-dashboard-header | cinematic-portrait",
    "bentoLayoutPlan": "Description précise d'une grille asymétrique colSpan 7/5 ou 8/4 (jamais 3 colonnes identiques)",
    "ambientLighting": "${isLightDs ? "Surfaces lumineuses contrastées bg-brand-surfaceTint + aplats colorés primary/secondary/accent/tertiary" : "Halos radiaux blur-3xl opacity-20 + GlassCard dark-overlay border-white/15"}",
    "typographyRule": "Hero massif text-5xl md:text-7xl font-bold tracking-tight leading-none + fort contraste sous-titres",
    "chartsRequired": ["AreaChart ...", "BarChart ..."],
    "kpiHighlights": ["$482,230 ...", "+12.4 % ...", "4.9/5 ...", "1 200+ ..."]
  }
}`,
        },
      ],
    });

    modelUsed = archTurn.modelUsed || modelUsed;
    const archTpc = archTurn.tokensPerCredit || tokensPerCredit;
    tokensPerCredit = archTpc;
    const archP = archTurn.promptTokens || 450;
    const archC = archTurn.completionTokens || 350;
    totalPromptTokens += archP;
    totalCompletionTokens += archC;
    totalCreditsSpent += computeTurnCredits(
      archP,
      archC,
      archTpc,
      resolveOutputTokenMultiplier(archTurn.providerUsed)
    );
    blueprint = parseBlueprintFromLlmText(archTurn.text, projectName, prompt, designSystem);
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

  // --- Tâche Parallèle A : Agent 2 (Médias & Visuels : Stock HD + 2 Visuels Flux en parallèle) ---
  const runMediaAgent = async (): Promise<{
    heroImagePath: string | null;
    secondaryImagePath: string | null;
    mediaImages: Phase5CrewMediaItem[];
  }> => {
    let heroImagePath: string | null = null;
    let secondaryImagePath: string | null = null;
    const mediaImages: Phase5CrewMediaItem[] = [];
    let stockCount = 0;
    let genCount = 0;

    const emptyGen = Promise.resolve({ ok: false, base64: "", ext: "jpg" as const });

    // Lancer stock HD + Hero Flux + Visuel Secondaire Flux EN PARALLÈLE (-4 à 8s de latence !)
    const [stockAssets, heroGen, secondaryGen] = await Promise.all([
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
        : emptyGen,
      env.AI && blueprint.secondaryImagePrompt
        ? generateWorkspaceImageBase64(env, blueprint.secondaryImagePrompt).catch(() => ({
            ok: false,
            base64: "",
            ext: "jpg" as const,
          }))
        : emptyGen,
    ]);

    if (await checkCancelled()) {
      updateCrew("media", "skipped", "Interrompu");
      emit("tool_end", { id: mediaToolId, tool: "search_media", ok: false, summary: "Interrompu" });
      return { heroImagePath, secondaryImagePath, mediaImages };
    }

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

    // Écriture du visuel éditorial secondaire Flux sur disque Linux
    if (secondaryGen.ok && secondaryGen.base64) {
      const secFile = `public/images/feature-showcase.${secondaryGen.ext}`;
      try {
        await stub.writeBinaryFile(secFile, secondaryGen.base64, projectId);
        genCount++;
        secondaryImagePath = `./images/feature-showcase.${secondaryGen.ext}`;
      } catch {
        // ignore secondary write failure
      }
    }

    if (!heroImagePath && mediaImages.length > 0) {
      heroImagePath = mediaImages[0].src;
    }
    if (!secondaryImagePath) {
      secondaryImagePath = mediaImages[1]?.src || heroImagePath;
    }

    if (genCount > 0) {
      totalCreditsSpent += Number((genCount * FLUX_IMAGE_CREDITS).toFixed(4));
    }
    onMediaCountDelta(stockCount, genCount);
    const totalSaved = mediaImages.length + genCount;
    updateCrew(
      "media",
      totalSaved > 0 ? "done" : "skipped",
      totalSaved > 0 ? `${totalSaved} visuel(s) local(aux) prêt(s)` : "Visuels délégués à l'intégrateur"
    );
    emit("tool_end", {
      id: mediaToolId,
      tool: "search_media",
      ok: totalSaved > 0,
      summary:
        totalSaved > 0
          ? `${mediaImages.length} photo(s) HD${genCount > 0 ? ` + ${genCount} visuel(s) Flux` : ""} prêt(s)`
          : "Aucun média externe téléchargé",
    });

    return { heroImagePath, secondaryImagePath, mediaImages };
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
- Exporte AUSSI :
  1. \`export const CATEGORIES: string[]\`
  2. \`export const HERO_DATA = { ... }\` (avec \`image: "./images/hero-main.jpg"\` et \`secondaryImage: "./images/feature-showcase.jpg"\`)
  3. \`export const KPI_METRICS\` (4 KPIs chiffrés crédibles inspirés de : ${blueprint.artDirection.kpiHighlights.join(" · ")})
  4. \`export const TESTIMONIALS\` (3 témoignages réalistes avec nom complet, rôle, entreprise et résultat chiffré)${
    blueprint.artDirection.chartsRequired.length > 0
      ? `\n  5. \`export const CHART_SERIES\` (12 mois réalistes \`{ month, inflow, outflow, value, target }\` prêts pour Recharts AreaChart/BarChart) et \`export const CATEGORY_BREAKDOWN\` (5–6 postes \`{ name, value, percent, color }\` prêts pour Recharts PieChart/RadarChart)`
      : ""
  }
- Utilise EXCLUSIVEMENT ces chemins d'images locaux (répartis sur les ${blueprint.dataItemCount} éléments) :
  - Bannière Hero : \`./images/hero-main.jpg\`
  - Visuel Éditorial / Mise en avant : \`./images/feature-showcase.jpg\`
  - Éléments : ${predictedMediaPaths.map((p) => `\`${p}\``).join(", ")}
- N'utilise JAMAIS d'URL externes (unsplash, placeholder, etc.), JAMAIS de Lorem Ipsum, JAMAIS d'icône JSX dans un fichier \`.ts\`, et garde TypeScript 100 % valide.

Écris maintenant le fichier \`src/data/mockData.ts\` complet.`,
          },
        ],
      });

      const dataP = dataTurn.promptTokens || 700;
      const dataC = dataTurn.completionTokens || 1100;
      const dataTpc = dataTurn.tokensPerCredit || tokensPerCredit;
      totalPromptTokens += dataP;
      totalCompletionTokens += dataC;
      totalCreditsSpent += computeTurnCredits(
        dataP,
        dataC,
        dataTpc,
        resolveOutputTokenMultiplier(dataTurn.providerUsed)
      );
      const extracted = extractTypeScriptCodeFromResponse(dataTurn.text);
      return { code: extracted };
    } catch {
      return { code: null };
    }
  };

  const [mediaRes, dataRes] = await Promise.all([runMediaAgent(), runDataAgent()]);

  if (await checkCancelled()) {
    updateCrew("data", "skipped", "Interrompu");
    emit("tool_end", { id: dataToolId, tool: "write_file", ok: false, summary: "Interrompu" });
    return makeOutcome({
      blueprint,
      cancelled: true,
      heroImagePath: mediaRes.heroImagePath,
      secondaryImagePath: mediaRes.secondaryImagePath,
      mediaImages: mediaRes.mediaImages,
    });
  }

  // ==========================================================================
  // RÉCONCILIATION & ÉCRITURE DE `src/data/mockData.ts`
  // ==========================================================================
  let mockDataWritten = false;
  let mockDataSymbols = "";

  const totalCrewMediaCount =
    mediaRes.mediaImages.length + (mediaRes.heroImagePath ? 1 : 0) + (mediaRes.secondaryImagePath ? 1 : 0);

  if (dataRes.code && totalCrewMediaCount > 0) {
    const actualMediaPaths = mediaRes.mediaImages.map((m) => m.src);
    // Appliquer d'abord l'autofixer composite, PUIS la réconciliation des chemins d'images (évite `/images/` non réconcilié)
    const autofixedFirst = runCompositeCodeAutofix("src/data/mockData.ts", dataRes.code).content;
    const cleanCode = reconcileMockDataMediaPaths({
      code: autofixedFirst,
      predictedPrefix: blueprint.stockMediaPrefix,
      actualHeroPath: mediaRes.heroImagePath,
      actualSecondaryPath: mediaRes.secondaryImagePath,
      actualMediaPaths,
    });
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
    secondaryImagePath: mediaRes.secondaryImagePath,
    mediaImages: mediaRes.mediaImages,
    mockDataWritten,
    mockDataSymbols,
  });
}
