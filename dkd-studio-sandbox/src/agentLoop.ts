import { Env, AgentPlanStep, SseEventType } from "./types";
import {
  AgentToolSpec,
  LlmTurnMessage,
  resolveStudioCatalog,
  runLlmAgentTurn,
  selectCandidateModels,
} from "./llmProvider";
import {
  getUserCreditsSnapshot,
  refundCreditReservation,
  reserveCreditsAtomically,
  settleCreditReservation,
} from "./credits";
import { buildPreviewUrl, createPreviewToken } from "./auth";
import { inspectAndTestPreviewInBrowser, BrowserQaReport } from "./browserQa";
import { generateWorkspaceImageBase64 } from "./imageGen";
import {
  INTERNAL_SKILLS,
  buildCompactDesignSkillsBrief,
  resolveSkillById,
  selectSkillsForPrompt,
  getCodeReviewerKnowledgeBase,
} from "./skills";
import { buildThemedIndexCss, getGoldenReactTemplateFiles } from "./goldenTemplate";
import {
  runStaticCodeReviewAudit,
  isDarkHex,
  CodeReviewIssue,
} from "./artDirector";
import {
  DESIGN_SYSTEMS,
  matchDesignSystemForPrompt,
  resolveDesignSystemById,
  listDesignSystemsSummary,
} from "./designSystems";
import { fetchStockMediaAssets } from "./mediaProvider";
import {
  PUBLIC_APIS_CATALOG,
  matchPublicApisForPrompt,
} from "./publicApis";
import {
  composeAgentPrompts,
  autoFixTypeScriptImports,
  extractExportedTypeSummary,
  buildWorkspaceSymbolsMap,
} from "./promptComposer";
import {
  AgentJobActivity,
  AgentJobTerminalLine,
  createAgentJobRecord,
  isAgentJobCancelled,
  updateAgentJobCheckpoint,
} from "./agentJobs";
import {
  buildUserWorkspaceR2Keys,
  checkUserStudyCloudStorageQuota,
  ensureEnterpriseStudioSchema,
  loadProjectChatFromR2OrD1,
  loadProjectFilesFromR2OrD1,
  measureProjectBinariesBytesInR2,
  syncUnifiedStudioStorageSummary,
} from "./storageStore";
import {
  AgentToolLoopGuard,
  BROWSER_QA_CREDITS,
  compactAgentConversationHistory,
  computeTurnCredits,
  estimateLiveCreditsSpent,
  FLUX_IMAGE_CREDITS,
  resolveCreditBudgetCap,
  resolveOutputTokenMultiplier,
  extractMissingNpmPackages,
  extractReferencedSrcFiles,
} from "./phase2Optimizer";
import { partitionToolCallsIntoBatches } from "./phase4Parallel";
import {
  CrewAgentState,
  formatCrewHandoffContext,
  runPhase5SpecializedCrew,
  shouldRunPhase5Crew,
} from "./phase5Crew";
import { getFullStackSqliteBackendFiles, needsFullStackBackend } from "./phase6Enterprise";
import {
  computeCompactUnifiedDiff,
  extractProjectMemoryFromFiles,
  mergeStudioMemoryDocument,
  runIsolatedSubagent,
  runSemanticAutoCompact,
  sliceFileWithLineNumbers,
  SubagentRole,
} from "./phase7ClaudeCode";
import {
  applyMultiEdit,
  createAgentInteraction,
  evaluateToolPermission,
  normalizePermissionMode,
  normalizeTodoItems,
  parseHooksConfig,
  PermissionMode,
  runPostToolUseHooks,
  runPreToolUseHooks,
  runStopHooks,
  searchWorkspaceFiles,
  TodoItem,
  waitForAgentInteractionResolution,
} from "./phase7HooksPermissions";
import {
  callMcpTool,
  DiscoveredMcpTool,
  discoverMcpToolsForServers,
  parseMcpConfigFromFile,
} from "./phase7Mcp";
import {
  filterWorkspaceFilesByDkdIgnore,
  isPathIgnoredByDkdIgnore,
  isPathLockedByDkdIgnore,
  parseDkdIgnoreRules,
  runCompositeCodeAutofix,
  sanitizeAutoInstallPackages,
  selectDynamicCodeRecipes,
  selectToolsForSession,
} from "./phase9Composite";
import type { ProjectSandbox } from "./sandboxDo";

const MAX_AGENT_STEPS = 20;
const MAX_BUILD_REPAIRS = 3;
const MAX_QA_REPAIRS = 2;
const MAX_VISUAL_POLISH_REPAIRS = 1;
const MAX_APP_MISSING_RETRIES = 2;

function isPlaceholderAppTsx(content: string): boolean {
  const c = String(content || "").trim();
  return (
    c.length < 450 ||
    c.includes("Initialisation de votre application") ||
    c.includes("Espace de travail prêt")
  );
}

export const AGENT_TOOLS: AgentToolSpec[] = [
  {
    name: "set_plan",
    description: "Déclare le plan clair en 4 à 5 étapes concrètes en français.",
    parameters: {
      type: "object",
      properties: {
        title: { type: "string", description: "Titre du projet." },
        steps: {
          type: "array",
          items: { type: "string" },
          description: "4 à 5 étapes ordonnées en français.",
        },
      },
      required: ["title", "steps"],
    },
  },
  {
    name: "search_media",
    description:
      "Télécharge instantanément 1 à 6 vraies photos HD vérifiées (Openverse/DummyJSON/Wikimedia) dans public/images/<prefix>-<n>.jpg et retourne les chemins ['./images/...']. Idéal pour produits, plats, hôtels, galeries.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Mots-clés en anglais (ex: 'wireless headphones laptop')." },
        prefix: { type: "string", description: "Préfixe court sans espaces (ex: 'prod', 'dish')." },
        count: { type: "number", description: "Nombre d'images (1 à 6, défaut 4)." },
        prefer_products: { type: "boolean", description: "true pour photos studio produits e-commerce." },
      },
      required: ["query", "prefix"],
    },
  },
  {
    name: "generate_image",
    description:
      "Génère une image éditoriale sur mesure (bannière Hero) via Flux dans public/images/<filename>.jpg. Retourne './images/<filename>.jpg'.",
    parameters: {
      type: "object",
      properties: {
        prompt: { type: "string", description: "Description visuelle précise en anglais." },
        filename: { type: "string", description: "Nom simple sans espaces (ex: hero-main)." },
      },
      required: ["prompt", "filename"],
    },
  },
  {
    name: "list_files",
    description: "Liste les fichiers présents dans /workspace.",
    parameters: {
      type: "object",
      properties: {
        dir: { type: "string", description: "Sous-dossier optionnel." },
      },
    },
  },
  {
    name: "search_code",
    description:
      "Recherche un texte, symbole ou expression régulière dans /workspace (hors node_modules/dist) avec filtrage glob et contexte.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Texte, symbole ou expression régulière à rechercher." },
        dir: { type: "string", description: "Sous-dossier optionnel (ex: src)." },
        regex: { type: "boolean", description: "true pour interpréter query comme RegExp." },
        include_glob: { type: "string", description: "Motif glob optionnel (ex: src/**/*.tsx)." },
        case_sensitive: { type: "boolean", description: "true pour respecter la casse." },
        context_lines: { type: "number", description: "Lignes de contexte autour de chaque résultat (0 à 3)." },
      },
      required: ["query"],
    },
  },
  {
    name: "read_file",
    description:
      "Lit le contenu numéroté d'un fichier dans /workspace. Sur un gros fichier, passe start_line et end_line pour lire une tranche précise.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Chemin relatif (ex: src/App.tsx)." },
        start_line: { type: "number", description: "Ligne de début (1-indexed, optionnel)." },
        end_line: { type: "number", description: "Ligne de fin (1-indexed, optionnel)." },
      },
      required: ["path"],
    },
  },
  {
    name: "write_file",
    description:
      "Crée ou remplace intégralement un fichier dans /workspace. Écris le fichier 100 % complet (jamais de '...'). Utilise toujours `from \"@/components/ui\"` et `from \"@/data/mockData\"`.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Chemin relatif (ex: src/data/mockData.ts ou src/App.tsx)." },
        content: { type: "string", description: "Contenu complet du fichier." },
      },
      required: ["path", "content"],
    },
  },
  {
    name: "edit_file",
    description: "Remplace un bloc exact existant dans un fichier (ou toutes ses occurrences avec replace_all=true).",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Chemin relatif." },
        target: { type: "string", description: "Bloc exact existant." },
        replacement: { type: "string", description: "Nouveau bloc." },
        replace_all: { type: "boolean", description: "true pour remplacer toutes les occurrences exactes." },
      },
      required: ["path", "target", "replacement"],
    },
  },
  {
    name: "multi_edit",
    description:
      "Applique plusieurs remplacements ordonnés de manière 100 % atomique sur un même fichier (rollback automatique si une cible échoue).",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Chemin relatif du fichier." },
        edits: {
          type: "array",
          items: {
            type: "object",
            properties: {
              target: { type: "string" },
              replacement: { type: "string" },
              replace_all: { type: "boolean" },
            },
            required: ["target", "replacement"],
          },
          description: "Liste ordonnée des remplacements à appliquer atomiquement.",
        },
      },
      required: ["path", "edits"],
    },
  },
  {
    name: "delete_file",
    description: "Supprime un fichier obsolète ou inutile dans /workspace.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Chemin relatif du fichier à supprimer." },
      },
      required: ["path"],
    },
  },
  {
    name: "typecheck",
    description: "Vérifie instantanément les types TypeScript (`npx tsc --noEmit`) sans relancer tout le build.",
    parameters: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "run_command",
    description: "Exécute une commande bash Linux dans /workspace (ex: 'npm run build', 'python3 main.py').",
    parameters: {
      type: "object",
      properties: {
        command: { type: "string", description: "Commande bash." },
      },
      required: ["command"],
    },
  },
  {
    name: "get_server_logs",
    description: "Récupère les 50 dernières lignes de logs du serveur de développement Linux.",
    parameters: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "start_preview",
    description: "Démarre ou redémarre le serveur de développement Vite Linux et expose l'aperçu en direct.",
    parameters: {
      type: "object",
      properties: {
        command: { type: "string", description: "Commande optionnelle." },
        port: { type: "number", description: "Port optionnel (5173 pour Vite)." },
      },
    },
  },
  {
    name: "inspect_and_test_preview",
    description:
      "Lance l'audit Code Reviewer + vrai navigateur Chromium (erreurs JS, clics réels sur les boutons, responsive mobile et critique visuelle).",
    parameters: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "load_skill",
    description:
      "Charge à la demande un skill SKILL.md ('frontend-design', 'ui-ux-pro-max', 'senior-frontend', 'code-reviewer') ou un Design System Open Design ('marketplace-alibaba', 'saas-stripe', 'dark-linear', 'travel-airbnb', 'apple-minimal', 'gastronomy-warm', etc.).",
    parameters: {
      type: "object",
      properties: {
        skill_id: { type: "string", description: "Identifiant du skill ou du Design System." },
      },
      required: ["skill_id"],
    },
  },
  {
    name: "spawn_subagent",
    description:
      "Lance un sous-agent autonome à contexte isolé (en lecture seule) pour explorer le projet, diagnostiquer un bug ou concevoir un plan sans saturer la fenêtre de contexte principale.",
    parameters: {
      type: "object",
      properties: {
        role: {
          type: "string",
          enum: ["explore", "debug", "plan", "refactor"],
          description: "Spécialité du sous-agent (explore, debug, plan ou refactor).",
        },
        task: {
          type: "string",
          description: "Mission précise à confier au sous-agent.",
        },
      },
      required: ["role", "task"],
    },
  },
  {
    name: "update_memory",
    description:
      "Enregistre une décision d'architecture, convention ou préférence durable dans STUDIO.md (relu automatiquement à chaque future session).",
    parameters: {
      type: "object",
      properties: {
        section: {
          type: "string",
          description: "Nom de la section (ex: Architecture, Design, Préférences, API).",
        },
        note: {
          type: "string",
          description: "Règle ou décision concise à retenir pour le projet.",
        },
      },
      required: ["note"],
    },
  },
  {
    name: "todo_write",
    description:
      "Met à jour en direct la liste des tâches (Todo checklist) visible dans le chat (pending, in_progress, completed).",
    parameters: {
      type: "object",
      properties: {
        todos: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              content: { type: "string" },
              status: { type: "string", enum: ["pending", "in_progress", "completed"] },
              priority: { type: "string", enum: ["high", "medium", "low"] },
            },
            required: ["content", "status"],
          },
          description: "Liste complète à jour des tâches.",
        },
      },
      required: ["todos"],
    },
  },
  {
    name: "ask_user",
    description:
      "Met l'agent en pause et pose une question structurée (2 à 4 options) à l'utilisateur en cas d'ambiguïté importante ou en Mode Plan.",
    parameters: {
      type: "object",
      properties: {
        title: { type: "string", description: "Titre court de la question." },
        question: { type: "string", description: "Question claire en français." },
        options: {
          type: "array",
          items: { type: "string" },
          description: "2 à 4 choix courts proposés à l'utilisateur.",
        },
      },
      required: ["question"],
    },
  },
  {
    name: "exit_plan_mode",
    description:
      "En Mode Plan, soumet le plan d'architecture complet à l'utilisateur pour validation avant de débloquer l'écriture du code.",
    parameters: {
      type: "object",
      properties: {
        title: { type: "string", description: "Titre du plan d'implémentation." },
        plan_markdown: { type: "string", description: "Plan clair et structuré (étapes, fichiers, architecture)." },
      },
      required: ["title", "plan_markdown"],
    },
  },
  {
    name: "finish",
    description: "Termine UNIQUEMENT après `npm run build` OK, `start_preview()` OK et `inspect_and_test_preview()` validé.",
    parameters: {
      type: "object",
      properties: {
        summary: {
          type: "string",
          description: "Résumé concis en français (2 à 3 phrases, SANS blocs de code).",
        },
      },
      required: ["summary"],
    },
  },
];

function stripCodeBlocksForChat(raw: string): string {
  return String(raw || "")
    .replace(/```[\s\S]*?```/g, "")
    .replace(/<tool_call>[\s\S]*?<\/tool_call>/gi, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function detectLazyTruncation(content: string): string | null {
  const suspicious = [
    /\/\/\s*\.\.\.\s*(rest|remaining|existing|more|unchanged|reste|autres|suite|existant|inchang[eé]|etc)/i,
    /\/\*\s*\.\.\.\s*(rest|remaining|existing|unchanged|reste|autres|suite|etc)/i,
    /\{\s*\/\*\s*\.\.\.\s*(?:rest|remaining|reste|autres|suite|etc)?\s*\*\/\s*\}/i,
  ];
  for (const re of suspicious) {
    if (re.test(content)) {
      return "Le contenu contient une ellipse/troncature ('... rest/reste du code'). Écris TOUJOURS le fichier 100 % complet sans abréger.";
    }
  }
  return null;
}

function sliceDiagnosticPreservingStderr(raw: string, maxChars = 3600): string {
  const txt = String(raw || "").trim();
  if (txt.length <= maxChars) return txt;
  const headLen = Math.floor(maxChars * 0.35);
  const tailLen = Math.max(400, maxChars - headLen - 24);
  return `${txt.slice(0, headLen)}\n... [tronqué] ...\n${txt.slice(-tailLen)}`;
}

function summarizeToolAction(toolName: string, args: Record<string, any>): string {
  switch (toolName) {
    case "load_skill":
      return `Chargement du skill expert : ${String(args.skill_id || "")}`;
    case "load_design_system":
      return `Design System Open Design : ${String(args.design_system_id || "")}`;
    case "search_media":
      return `Recherche médias HD : "${String(args.query || "").slice(0, 36)}"`;
    case "list_public_apis":
      return "Consultation du catalogue Public APIs";
    case "set_plan":
      return `Planification : ${String(args.title || "Architecture du projet")}`;
    case "list_files":
      return `Inspection des fichiers${args.dir ? ` (${args.dir})` : ""}`;
    case "search_code":
      return `Recherche : "${String(args.query || "").slice(0, 40)}"`;
    case "read_file":
      return `Lecture de ${String(args.path || "fichier")}`;
    case "write_file":
      return `Écriture de ${String(args.path || "fichier")}`;
    case "edit_file":
      return `Modification de ${String(args.path || "fichier")}`;
    case "multi_edit":
      return `Multi-édition (${Array.isArray(args.edits) ? args.edits.length : 0} blocs) : ${String(args.path || "fichier")}`;
    case "delete_file":
      return `Suppression de ${String(args.path || "fichier")}`;
    case "generate_image":
      return `Génération image : ${String(args.filename || "visuel")}`;
    case "typecheck":
      return "Vérification TypeScript (tsc --noEmit)";
    case "run_command":
      return `Commande : ${String(args.command || "").slice(0, 72)}`;
    case "get_server_logs":
      return "Lecture des logs du serveur";
    case "start_preview":
      return "Démarrage du serveur d'aperçu Linux";
    case "inspect_and_test_preview":
      return "Test QA Navigateur (clics + console + inspection visuelle)";
    case "spawn_subagent":
      return `Sous-agent ${String(args.role || "explore")} : ${String(args.task || "").slice(0, 48)}`;
    case "update_memory":
      return `Mémoire projet (STUDIO.md) : ${String(args.section || "Conventions")}`;
    case "todo_write":
      return `Mise à jour des tâches (${Array.isArray(args.todos) ? args.todos.length : 0})`;
    case "ask_user":
      return `Question à l'utilisateur : ${String(args.title || args.question || "").slice(0, 48)}`;
    case "exit_plan_mode":
      return `Validation du plan : ${String(args.title || "Plan d'architecture").slice(0, 48)}`;
    case "finish":
      return "Finalisation & validation";
    default:
      return toolName.startsWith("mcp__") ? `Outil MCP : ${toolName.replace(/^mcp__/, "").replace(/__/g, " · ")}` : toolName;
  }
}

export async function runAutonomousAgentSse(params: {
  request: Request;
  env: Env;
  ctx?: ExecutionContext;
  userId: string;
  projectId: string;
  projectName: string;
  template: string;
  prompt: string;
  mode: string;
  permissionMode?: PermissionMode;
  designPresetId?: string | null;
  modelId: string;
  history: Array<{ role: string; content: string }>;
  imageDataUrl?: string | null;
  initialFiles?: Record<string, string>;
  corsHeaders: Record<string, string>;
  selfStub?: ProjectSandbox;
  workerOrigin?: string;
  isCancelledLocal?: (jobId: string) => boolean;
  onBackgroundJobCreated?: (jobId: string, bgPromise: Promise<void>) => void;
}): Promise<Response> {
  const {
    request,
    env,
    ctx,
    userId,
    projectId,
    projectName,
    template,
    prompt,
    mode,
    permissionMode: initialPermissionMode,
    designPresetId,
    modelId,
    history,
    imageDataUrl,
    initialFiles,
    corsHeaders,
    selfStub,
    workerOrigin: explicitWorkerOrigin,
    isCancelledLocal,
    onBackgroundJobCreated,
  } = params;

  let activePermissionMode: PermissionMode = normalizePermissionMode(initialPermissionMode, mode);
  let currentTodos: TodoItem[] = [];

  const workerOrigin = explicitWorkerOrigin || new URL(request.url).origin;

  // Vérifier d'abord le quota de stockage StudyCloud (R2 + D1) AVANT de réserver des crédits IA
  const storageCheck = await checkUserStudyCloudStorageQuota(env.DB, userId, 64 * 1024);
  if (!storageCheck.allowed) {
    return new Response(
      JSON.stringify({
        success: false,
        code: "STORAGE_QUOTA_EXCEEDED",
        error:
          storageCheck.error ||
          "Espace de stockage StudyCloud saturé. Libérez de l'espace ou augmentez votre forfait dans Mon stockage.",
      }),
      { status: 413, headers: { "Content-Type": "application/json", ...corsHeaders } }
    );
  }

  const isLightweightMode = mode === "lite" || mode === "fix" || activePermissionMode === "plan";
  const reserve = await reserveCreditsAtomically({
    db: env.DB,
    userId,
    projectId,
    targetHold: isLightweightMode ? 0.5 : 2.0,
    minRequiredBalance: isLightweightMode ? 0.25 : 1.0,
  });

  if (!reserve.ok || !reserve.reservation) {
    const isQuota = reserve.reason === "INSUFFICIENT_CREDITS";
    return new Response(
      JSON.stringify({
        success: false,
        code: isQuota ? "INSUFFICIENT_CREDITS" : "BILLING_ERROR",
        error: isQuota
          ? "Crédits IA StudyCloud insuffisants. Rechargez votre solde pour lancer Agent Delmas."
          : "Impossible de vérifier votre solde de crédits IA.",
        remainingBalance: reserve.remainingBalance ?? 0,
      }),
      { status: isQuota ? 402 : 503, headers: { "Content-Type": "application/json", ...corsHeaders } }
    );
  }

  const reservation = reserve.reservation;
  const jobId = `job_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

  // ÉTAPE 0 : Enregistrer IMMÉDIATEMENT le job ET le projet dans R2 + D1 pour qu'aucun rechargement
  // ni aucune mise à jour ne puisse jamais faire disparaître la création en cours !
  await createAgentJobRecord(env.DB, {
    jobId,
    projectId,
    userId,
    projectName,
    prompt: prompt || "Création à partir d'une maquette",
  });
  await persistProjectSnapshotToR2AndD1(env.DB, env.BUCKET, {
    projectId,
    userId,
    name: projectName,
    template: template || "web-react",
    files: initialFiles || {},
    sizeBytes: 0,
    appendChatMessages: [
      {
        id: `u_${jobId}`,
        role: "user",
        content: prompt || "Maquette jointe",
        timestamp: new Date().toISOString(),
        mode,
      },
    ],
  });

  const encoder = new TextEncoder();
  let sseController: ReadableStreamDefaultController<Uint8Array> | null = null;
  let closed = false;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      sseController = controller;
      try {
        controller.enqueue(
          encoder.encode(
            `event: status\ndata: ${JSON.stringify({
              phase: "booting",
              message: "Démarrage de la création en arrière-plan (continue même si vous quittez)…",
              jobId,
            })}\n\n`
          )
        );
      } catch {
        closed = true;
        sseController = null;
      }
    },
    cancel() {
      // L'utilisateur a rechargé la page ou changé d'onglet :
      // on ferme UNIQUEMENT le tuyau SSE visuel — la tâche continue en arrière-plan via ctx.waitUntil() !
      closed = true;
      sseController = null;
    },
  });

  const backgroundJob = (async () => {
    const jobActivities: AgentJobActivity[] = [];
    const jobTerminalLines: AgentJobTerminalLine[] = [];
    let jobPhase = "booting";
    let jobStatusMessage = "Démarrage de la machine Linux isolée…";
    let jobLastThought = "";
    let lastDbSyncAt = 0;

    const syncJobToD1 = (force = false, extraPatch: Record<string, any> = {}) => {
      const nowMs = Date.now();
      if (!force && nowMs - lastDbSyncAt < 900) return;
      lastDbSyncAt = nowMs;
      const p = updateAgentJobCheckpoint(env.DB, jobId, {
        phase: jobPhase,
        statusMessage: jobStatusMessage,
        planTitle: currentPlanTitle,
        planSteps: currentPlan,
        activities: jobActivities,
        terminalLines: jobTerminalLines,
        lastThought: jobLastThought,
        ...extraPatch,
      });
      if (ctx) ctx.waitUntil(p);
    };

    const emit = (event: SseEventType, data: Record<string, any>) => {
      // 1. Miroir persistant pour reprise live après rechargement / mise à jour
      if (event === "status") {
        jobPhase = String(data.phase || jobPhase);
        jobStatusMessage = String(data.message || jobStatusMessage);
        syncJobToD1(true);
      } else if (event === "plan") {
        syncJobToD1(true);
      } else if (event === "thought") {
        jobLastThought = String(data.text || "");
        syncJobToD1(false);
      } else if (event === "tool_start") {
        jobActivities.push({
          id: String(data.id || `a_${Date.now()}`),
          tool: String(data.tool || ""),
          label: String(data.label || ""),
          status: "running",
          path: data.path,
          command: data.command,
        });
        syncJobToD1(false);
      } else if (event === "tool_end") {
        const idx = jobActivities.findIndex((a) => a.id === data.id);
        if (idx >= 0) {
          jobActivities[idx] = {
            ...jobActivities[idx],
            status: data.ok ? "done" : "error",
            summary: String(data.summary || ""),
          };
        }
        syncJobToD1(true);
      } else if (event === "terminal") {
        jobTerminalLines.push({
          stream: (data.stream as any) || "stdout",
          text: String(data.text || "").slice(0, 1200),
        });
        if (jobTerminalLines.length > 50) jobTerminalLines.splice(0, jobTerminalLines.length - 50);
        syncJobToD1(false);
      } else if (event === "preview_ready") {
        syncJobToD1(true, {
          previewUrl: data.url || null,
          previewPort: data.port || null,
        });
      } else if (event === "qa_report") {
        syncJobToD1(true, { qaReport: data });
      }

      // 2. Diffusion temps réel SSE si le navigateur est toujours connecté
      if (closed || !sseController) return;
      try {
        sseController.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify({ ...data, jobId })}\n\n`));
      } catch {
        closed = true;
        sseController = null;
      }
    };

      let totalPromptTokens = 0;
      let cancelledByUser = false;
      let totalCompletionTokens = 0;
      let accumulatedCredits = 0;
      let lastModelUsed = "agent-delmas";
      let lastTokensPerCredit = 1000;
      const recordTurnUsage = (
        promptTokens: number,
        completionTokens: number,
        tokensPerCredit: number,
        providerUsed?: string
      ) => {
        const safeP = Math.max(0, Number(promptTokens) || 0);
        const safeC = Math.max(0, Number(completionTokens) || 0);
        const safeTpc = Math.max(100, Number(tokensPerCredit) || lastTokensPerCredit || 1000);
        totalPromptTokens += safeP;
        totalCompletionTokens += safeC;
        accumulatedCredits += computeTurnCredits(
          safeP,
          safeC,
          safeTpc,
          resolveOutputTokenMultiplier(providerUsed)
        );
        lastTokensPerCredit = safeTpc;
      };
      const checkJobCancelled = async (): Promise<boolean> => {
        if (isCancelledLocal && isCancelledLocal(jobId)) return true;
        return isAgentJobCancelled(env.DB, jobId);
      };
      const getLiveSpentCredits = (): number => Math.max(0, Math.round(accumulatedCredits * 100) / 100);
      let stepsExecuted = 0;
      let anyWorkDone = false;
      let filesWrittenCount = 0;
      let buildVerified = false;
      let viteBuildVerified = false;
      let tsVerified = false;
      let qaVerified = false;
      const invalidateVerificationState = () => {
        buildVerified = false;
        viteBuildVerified = false;
        tsVerified = false;
        qaVerified = false;
      };
      let previewStarted = false;
      let previewExposedToUser = false;
      let previewUrl = "";
      let previewPort = 5173;
      let buildRepairCount = 0;
      let qaRepairCount = 0;
      let visualPolishCount = 0;
      let imagesGeneratedCount = 0;
      let stockMediaDownloadedCount = 0;
      const usedMediaPrefixCounters = new Map<string, number>();
      let currentPlan: AgentPlanStep[] = [];
      let currentPlanTitle = projectName;
      let finalSummary = "";
      let lastBuildErrorOutput = "";
      let lastQaReport: BrowserQaReport | null = null;
      // Miroir en mémoire de tous les fichiers créés/modifiés pendant ce run (filet de sécurité absolu anti-perte)
      const authoritativeFiles: Record<string, string> = {};
      const explicitlyDeletedPaths = new Set<string>();
      if (initialFiles && typeof initialFiles === "object") {
        for (const [k, v] of Object.entries(initialFiles)) {
          if (k && k !== "package-lock.json" && k !== "yarn.lock" && k !== "pnpm-lock.yaml") {
            authoritativeFiles[k] = String(v ?? "");
          }
        }
      }
      const recordWrittenFile = (path: string, content: string) => {
        const clean = String(path || "").replace(/^\/+/, "").trim();
        if (!clean || clean === "package-lock.json" || clean === "yarn.lock" || clean === "pnpm-lock.yaml") return;
        explicitlyDeletedPaths.delete(clean);
        authoritativeFiles[clean] = content;
      };
      const recordDeletedFile = (path: string) => {
        const clean = String(path || "").replace(/^\/+/, "").trim();
        if (!clean) return;
        delete authoritativeFiles[clean];
        explicitlyDeletedPaths.add(clean);
      };

      try {
        emit("status", { phase: "booting", message: "Démarrage de la machine Linux isolée…" });

        const stub =
          selfStub ||
          (env.PROJECT_SANDBOX.get(env.PROJECT_SANDBOX.idFromName(projectId)) as unknown as ProjectSandbox);

        if (initialFiles && Object.keys(initialFiles).length > 0) {
          await stub.hydrateFiles(projectId, initialFiles, false);
        }
        // Synchroniser aussi le miroir SQLite DO (.dkd/mcp.json, .dkd/hooks.json, éditions IDE récentes)
        try {
          const mirrorSnap = await stub.readMirrorTextFilesSnapshot();
          for (const [mk, mv] of Object.entries(mirrorSnap || {})) {
            if (mk && !authoritativeFiles[mk]) {
              authoritativeFiles[mk] = mv;
            } else if (mk === ".dkd/mcp.json" || mk === ".dkd/hooks.json") {
              authoritativeFiles[mk] = mv;
            }
          }
        } catch {}

        // PILIER 1 : Bootstrap automatique du Template Doré « Zéro Erreur » si nouveau projet Web vide !
        const isPurePythonRequest =
          template === "python" ||
          (/\bpython\b|\.py\b/i.test(prompt) && !/\b(site|web|react|page|boutique|dashboard|app web|interface)\b/i.test(prompt));

        const isFullStackRequest = !isPurePythonRequest && needsFullStackBackend(prompt, projectName, template);

        let existingEntries = await stub.listFiles(projectId);
        let justBootstrapped = false;
        const hasPackageJsonAlready = existingEntries.some((e) => e.path === "package.json");
        const isBlankWebStarterNeedingBootstrap =
          !isPurePythonRequest &&
          (existingEntries.length === 0 ||
            (!hasPackageJsonAlready &&
              existingEntries.length <= 4 &&
              (template === "web-react" || template === "dashboard" || template === "auto")));
        if (isBlankWebStarterNeedingBootstrap) {
          emit("status", {
            phase: "installing",
            message: isFullStackRequest
              ? "Boot 2s : socle Vite + React + Tailwind + Mini-Backend API REST & SQLite…"
              : "Boot 2s : socle Vite + React + Tailwind + Framer Motion + 15 composants UI…",
          });
          emit("terminal", {
            stream: "cmd",
            text: isFullStackRequest
              ? "$ Initialisation Entreprise (Template Doré + Mini-Backend API REST / SQLite Node 24) & restauration rapide node_modules…"
              : "$ Initialisation du Template Doré (React 18 + Tailwind + Framer Motion + 15 composants shadcn/Magic UI + Recharts) & restauration rapide node_modules…",
          });
          const boot = await stub.bootstrapGoldenWebTemplate(projectId, projectName, isFullStackRequest);
          if (boot.bootstrapped) {
            justBootstrapped = true;
            for (const [fPath, fContent] of Object.entries(boot.files)) {
              recordWrittenFile(fPath, fContent);
              emit("file_write", { path: fPath, content: fContent, action: "create", size: fContent.length });
            }
            if (boot.installLog) {
              emit("terminal", { stream: boot.installed ? "stdout" : "stderr", text: boot.installLog });
            }
            existingEntries = await stub.listFiles(projectId);
          }
        }

        // Phase 6 : si l'utilisateur ajoute comptes/base de données à un projet Web EXISTANT, injecter le mini-backend SQLite
        if (
          !isPurePythonRequest &&
          !justBootstrapped &&
          isFullStackRequest &&
          existingEntries.length > 0 &&
          !existingEntries.some((e) => e.path === "server/index.mjs")
        ) {
          emit("status", {
            phase: "installing",
            message: "Activation du mini-backend API REST + SQLite (comptes & persistance serveur)…",
          });
          const backendFiles = getFullStackSqliteBackendFiles(projectName);
          for (const [fPath, fContent] of Object.entries(backendFiles)) {
            await stub.writeFile(fPath, fContent, projectId).catch(() => {});
            recordWrittenFile(fPath, fContent);
            emit("file_write", { path: fPath, content: fContent, action: "create", size: fContent.length });
          }
          existingEntries = await stub.listFiles(projectId);
        }

        // Garantir que les projets Web existants disposent des helpers manquants SANS jamais écraser
        // un `src/main.tsx` personnalisé (BrowserRouter, AuthProvider…) ni le `tsconfig.json` de l'utilisateur
        if (!isPurePythonRequest && !justBootstrapped && existingEntries.length > 0) {
          const tplFiles = getGoldenReactTemplateFiles(projectName);
          const hasUiFolder = existingEntries.some((e) => e.path.startsWith("src/components/ui/"));
          const hasCn = existingEntries.some((e) => e.path === "src/lib/cn.ts");
          if (hasUiFolder && !hasCn && tplFiles["src/lib/cn.ts"]) {
            await stub.writeFile("src/lib/cn.ts", tplFiles["src/lib/cn.ts"], projectId).catch(() => {});
            recordWrittenFile("src/lib/cn.ts", tplFiles["src/lib/cn.ts"]);
          }
          if (hasUiFolder && !existingEntries.some((e) => e.path === "src/components/ui/index.ts") && tplFiles["src/components/ui/index.ts"]) {
            await stub.writeFile("src/components/ui/index.ts", tplFiles["src/components/ui/index.ts"], projectId).catch(() => {});
            recordWrittenFile("src/components/ui/index.ts", tplFiles["src/components/ui/index.ts"]);
          }
          existingEntries = await stub.listFiles(projectId);
        }

        const { models } = await resolveStudioCatalog(env);
        const candidates = selectCandidateModels({
          catalog: models,
          requestedModelId: modelId,
          mode,
          hasImage: Boolean(imageDataUrl),
          // En mode "fix" (bouton Corriger), garder les modèles Frontier / GPT-OSS 120B (ne pas dégrader sur GLM Flash 8K)
          taskRole: mode === "lite" ? "fast_fix" : "coding",
        });

        if (candidates.length === 0) {
          throw new Error("Aucun moteur IA actif n'est configuré.");
        }

        // Détecter s'il s'agit d'une application DÉJÀ construite (édition chirurgicale) ou d'une nouvelle création
        const existingAppCheck =
          isPurePythonRequest || justBootstrapped
            ? { exists: false, content: "" }
            : await stub.readFile("src/App.tsx", projectId);
        const isExistingApp = Boolean(
          !isPurePythonRequest &&
            !justBootstrapped &&
            existingAppCheck.exists &&
            !isPlaceholderAppTsx(existingAppCheck.content)
        );

        // PASSE 1 INSTANTANÉE (0 ms — OPEN DESIGN) : uniquement pour une NOUVELLE création (ne jamais écraser le thème d'un projet existant)
        let isDarkTheme = false;
        const matchedPublicApis = isPurePythonRequest ? [] : matchPublicApisForPrompt(prompt || projectName);
        const matchedDs =
          !isPurePythonRequest && !isExistingApp && (prompt || projectName).trim().length > 0
            ? matchDesignSystemForPrompt(prompt || projectName, designPresetId)
            : null;

        if (isExistingApp) {
          const curCss = await stub.readFile("src/index.css", projectId);
          const bgMatch = curCss.exists ? curCss.content.match(/--brand-bg:\s*(#[0-9a-fA-F]{3,6})/) : null;
          if (bgMatch?.[1]) isDarkTheme = isDarkHex(bgMatch[1]);
          emit("thought", {
            text: `Édition chirurgicale sur l'application existante (${existingEntries.length} fichiers détectés — design et assets préservés).`,
          });
        } else if (matchedDs) {
          isDarkTheme = isDarkHex(matchedDs.theme.bg);
          try {
            const dsWr = await stub.writeFile("DESIGN.md", matchedDs.designMd, projectId);
            recordWrittenFile(dsWr.path, matchedDs.designMd);
            emit("file_write", { path: dsWr.path, content: matchedDs.designMd, action: "create", size: dsWr.size });
          } catch {}

          const curCss = justBootstrapped
            ? { exists: true, content: "--brand-primary: #2563EB" }
            : await stub.readFile("src/index.css", projectId);
          if (justBootstrapped || (curCss.exists && curCss.content.includes("--brand-primary: #2563EB"))) {
            const themedCss = buildThemedIndexCss(matchedDs.theme);
            const cssWr = await stub.writeFile("src/index.css", themedCss, projectId);
            recordWrittenFile(cssWr.path, themedCss);
            emit("file_write", { path: cssWr.path, content: themedCss, action: "edit", size: cssWr.size });
          }

          emit("thought", {
            text: `Open Design : ${matchedDs.name} (${matchedDs.inspiredBy}) · Polices ${matchedDs.theme.displayFont} + ${matchedDs.theme.bodyFont} · Palette ${matchedDs.theme.primary} / ${matchedDs.theme.accent}`,
          });
        }

        const activeSkills = selectSkillsForPrompt(prompt || projectName, isPurePythonRequest);
        if (activeSkills.length > 0) {
          emit("thought", {
            text: `Skills actifs : ${activeSkills.map((s) => s.title).join(" + ")}`,
          });
        }

        // PHASE 5 — ORCHESTRATION MULTI-AGENTS SPÉCIALISÉS EN PARALLÈLE (Architecte -> Médias || Données -> Intégrateur & QA)
        // Plafond budgétaire vérifié AVANT Phase 5 (min 2,0 cr. pour lancer le Crew multi-agents + Flux)
        const preCrewBalance = Math.max(
          0,
          Math.round(((reserve.remainingBalance ?? 0) + reservation.heldCredits) * 100) / 100
        );
        const preCrewCap = resolveCreditBudgetCap(mode, preCrewBalance);
        let phase5CrewStates: CrewAgentState[] | null = null;
        let crewHandoffContext = "";

        if (
          activePermissionMode !== "plan" &&
          preCrewCap >= 2.0 &&
          shouldRunPhase5Crew({
            isExistingApp,
            isPurePython: isPurePythonRequest,
            mode,
            hasImage: Boolean(imageDataUrl),
          })
        ) {
          const crewOutcome = await runPhase5SpecializedCrew({
            env,
            stub,
            jobId,
            projectId,
            projectName,
            prompt,
            mode,
            modelId,
            catalog: models,
            designSystem: matchedDs,
            emit,
            recordWrittenFile,
            isCancelledLocal: () => Boolean(isCancelledLocal && isCancelledLocal(jobId)),
            onMediaCountDelta: (stockDelta, genDelta) => {
              stockMediaDownloadedCount += stockDelta;
              imagesGeneratedCount += genDelta;
            },
            onPlanReady: (title, steps) => {
              currentPlanTitle = title;
              currentPlan = steps.map((label, idx) => ({
                id: `step_${idx + 1}`,
                label,
                status: idx === 0 ? "done" : idx === 1 ? "in_progress" : "pending",
              }));
              emit("plan", { title: currentPlanTitle, steps: currentPlan });
            },
          });

          if (crewOutcome.activated) {
            phase5CrewStates = crewOutcome.crewStates;
            totalPromptTokens += crewOutcome.promptTokens;
            totalCompletionTokens += crewOutcome.completionTokens;
            accumulatedCredits +=
              typeof crewOutcome.creditsSpent === "number" && crewOutcome.creditsSpent > 0
                ? crewOutcome.creditsSpent
                : computeTurnCredits(
                    crewOutcome.promptTokens,
                    crewOutcome.completionTokens,
                    crewOutcome.tokensPerCredit || lastTokensPerCredit
                  );
            if (crewOutcome.modelUsed) lastModelUsed = crewOutcome.modelUsed;
            if (crewOutcome.tokensPerCredit) lastTokensPerCredit = crewOutcome.tokensPerCredit;
            if (crewOutcome.mockDataWritten) filesWrittenCount++;
            anyWorkDone = true;

            if (crewOutcome.cancelled) {
              cancelledByUser = true;
            } else {
              // Avancer le plan aux étapes 1-3 terminées si Médias & Données sont déjà prêts
              if (currentPlan.length >= 4 && crewOutcome.mockDataWritten) {
                currentPlan = currentPlan.map((s, idx) => ({
                  ...s,
                  status: idx <= 2 ? "done" : idx === 3 ? "in_progress" : "pending",
                }));
                emit("plan", { title: currentPlanTitle, steps: currentPlan });
              }
              existingEntries = await stub.listFiles(projectId);
              crewHandoffContext = formatCrewHandoffContext(crewOutcome);
            }
          }
        }

        // Phase 9 — Règles .dkd/ignore (ou .bolt/ignore) : filtrage contexte + verrouillage @lock
        const dkdIgnoreRules = parseDkdIgnoreRules(
          authoritativeFiles[".dkd/ignore"] || authoritativeFiles[".bolt/ignore"] || ""
        );
        const { visible: visibleAuthoritativeFiles, ignoredCount: dkdIgnoredCount } =
          filterWorkspaceFilesByDkdIgnore(authoritativeFiles, dkdIgnoreRules);
        const visibleExistingEntries = existingEntries.filter(
          (e) => !isPathIgnoredByDkdIgnore(e.path, dkdIgnoreRules)
        );
        const installedPkgSet = new Set<string>();
        try {
          const pkgJsonRaw = authoritativeFiles["package.json"];
          if (pkgJsonRaw) {
            const parsedPkg = JSON.parse(pkgJsonRaw);
            for (const dep of Object.keys(parsedPkg?.dependencies || {})) installedPkgSet.add(dep);
            for (const dep of Object.keys(parsedPkg?.devDependencies || {})) installedPkgSet.add(dep);
          }
        } catch {}

        // Carte compacte des symboles exportés du projet existant (0 appel conteneur, 0 ms)
        const existingSymbolsSummary = isExistingApp
          ? buildWorkspaceSymbolsMap(visibleAuthoritativeFiles)
          : "";

        // Phase 7 — Mémoire persistante projet (STUDIO.md / CLAUDE.md)
        const projectMemoryMd = extractProjectMemoryFromFiles(authoritativeFiles);

        // Phase 7B — Hooks déterministes (.dkd/hooks.json) & Découverte dynamique des serveurs MCP (.dkd/mcp.json)
        const hooksConfig = parseHooksConfig(authoritativeFiles[".dkd/hooks.json"]);
        const mcpServers = parseMcpConfigFromFile(authoritativeFiles[".dkd/mcp.json"]);
        const mcpToolsByName = new Map<string, DiscoveredMcpTool>();
        let mcpToolsSummary = "";
        if (mcpServers.length > 0) {
          const discoveredMcp = await discoverMcpToolsForServers(mcpServers).catch(() => ({
            tools: [] as DiscoveredMcpTool[],
            serverStatuses: [],
          }));
          for (const mt of discoveredMcp.tools) {
            mcpToolsByName.set(mt.qualifiedName, mt);
          }
          emit("mcp_status", {
            servers: discoveredMcp.serverStatuses,
            toolsCount: discoveredMcp.tools.length,
          });
          if (discoveredMcp.tools.length > 0) {
            mcpToolsSummary = discoveredMcp.tools
              .map((t) => `- \`${t.qualifiedName}\` (${t.serverName}${t.readOnly ? ", lecture seule" : ""}) : ${t.spec.description}`)
              .join("\n");
          }
        }
        const pendingAutoInstallPackages = new Set<string>();
        const queuePendingAutoInstall = (pkgs: string[]) => {
          const safe = sanitizeAutoInstallPackages(pkgs);
          for (const p of safe) {
            if (!installedPkgSet.has(p)) pendingAutoInstallPackages.add(p);
          }
        };
        const flushAutoInstallPendingPackages = async () => {
          if (isPurePythonRequest || pendingAutoInstallPackages.size === 0) return;
          const toInstall = sanitizeAutoInstallPackages(
            Array.from(pendingAutoInstallPackages).filter((p) => !installedPkgSet.has(p))
          );
          pendingAutoInstallPackages.clear();
          if (toInstall.length === 0) return;
          const installCmd = `npm install --ignore-scripts --no-audit --no-fund ${toInstall.join(" ")}`;
          emit("status", {
            phase: "installing",
            message: `Installation automatique de ${toInstall.join(", ")}…`,
          });
          emit("terminal", { stream: "cmd", text: `$ ${installCmd}` });
          const inst = await stub.execCommand(installCmd, projectId, 110_000);
          if (inst.stdout.trim()) emit("terminal", { stream: "stdout", text: inst.stdout.slice(-1200) });
          if (inst.ok) {
            for (const p of toInstall) installedPkgSet.add(p);
            const updatedPkg = await stub.readFile("package.json", projectId).catch(() => null);
            if (updatedPkg?.exists && updatedPkg.content) {
              recordWrittenFile("package.json", updatedPkg.content);
              emit("file_write", { path: "package.json", content: updatedPkg.content, action: "edit" });
            }
          } else if (inst.stderr.trim()) {
            emit("terminal", { stream: "stdout", text: inst.stderr.slice(-800) });
          }
        };

        const mcpToolSpecs: AgentToolSpec[] = Array.from(mcpToolsByName.values()).map((t) => t.spec);
        const getActiveTools = (): AgentToolSpec[] => [
          ...selectToolsForSession(AGENT_TOOLS, {
            mode,
            permissionMode: activePermissionMode,
            isPurePython: isPurePythonRequest,
          }),
          ...mcpToolSpecs,
        ];

        // Phase 7 — Checkpoint automatique avant modifications pour Rewind 1-clic
        if (Object.keys(authoritativeFiles).length > 0) {
          emit("checkpoint", {
            id: `cp_${Date.now().toString(36)}`,
            label: `Avant : ${prompt.slice(0, 46)}${prompt.length > 46 ? "…" : ""}`,
            createdAt: Date.now(),
            filesCount: Object.keys(authoritativeFiles).length,
          });
        }

        // Détection du mini-backend Full-Stack SQLite actif dans le workspace
        const hasFullStackBackend = Boolean(
          !isPurePythonRequest &&
            (isFullStackRequest || existingEntries.some((e) => e.path === "server/index.mjs"))
        );

        // Lot 2 — Injecter réellement les directives condensées de frontend-design, ui-ux-pro-max,
        // senior-frontend ET du skill métier actif (fin des SKILL.md morts !)
        const activeSkillsInstructions = isPurePythonRequest
          ? activeSkills.map((s) => s.instructions).join("\n\n")
          : buildCompactDesignSkillsBrief(activeSkills, isDarkTheme);

        // Phase 9 — RAG dynamique de recettes de code vérifiées + résumé .dkd/ignore
        const dynamicRecipes = isPurePythonRequest ? "" : selectDynamicCodeRecipes(prompt);
        const ignoredSummaryParts: string[] = [];
        if (dkdIgnoredCount > 0) {
          ignoredSummaryParts.push(`${dkdIgnoredCount} fichier(s) masqué(s) du contexte par .dkd/ignore.`);
        }
        if (dkdIgnoreRules.lockedPatterns.length > 0) {
          ignoredSummaryParts.push(
            `Fichiers verrouillés en écriture (@lock) : ${dkdIgnoreRules.lockedPatterns.map((p) => p.pattern).join(", ")}`
          );
        }
        const configuredSecretKeys = await stub.listProjectSecretKeys().catch(() => [] as string[]);
        if (configuredSecretKeys.length > 0) {
          const viteKeys = configuredSecretKeys.filter((k) => k.startsWith("VITE_"));
          const serverKeys = configuredSecretKeys.filter((k) => !k.startsWith("VITE_"));
          const envNotes: string[] = [];
          if (viteKeys.length > 0) envNotes.push(`Client Vite (import.meta.env): ${viteKeys.join(", ")}`);
          if (serverKeys.length > 0) envNotes.push(`Serveur/Python (process.env / os.environ): ${serverKeys.join(", ")}`);
          ignoredSummaryParts.push(
            `Variables .env configurées (noms uniquement, ne jamais demander ni lire .env) — ${envNotes.join(" | ")}.`
          );
        }

        // PROMPT COMPOSER HIÉRARCHISÉ (UN SEUL CONTEXTE PROPRE, ZÉRO DOUBLON)
        const composed = composeAgentPrompts({
          projectName,
          template: isPurePythonRequest ? "python" : template,
          prompt,
          mode,
          permissionMode: activePermissionMode,
          mcpToolsSummary,
          activeSkillsInstructions,
          dynamicRecipes,
          ignoredSummary: ignoredSummaryParts.join(" "),
          isPurePython: isPurePythonRequest,
          isExistingApp,
          existingSymbolsSummary,
          projectMemoryMd,
          crewHandoffContext,
          hasFullStackBackend,
          designSystem: matchedDs,
          existingEntries: visibleExistingEntries,
          matchedPublicApis,
        });

        const messages: LlmTurnMessage[] = [{ role: "system", content: composed.systemPrompt }];
        for (const h of history.slice(-6)) {
          if (h.role === "user" || h.role === "assistant") {
            messages.push({ role: h.role, content: stripCodeBlocksForChat(h.content).slice(0, 1800) });
          }
        }
        if (imageDataUrl) {
          messages.push({
            role: "user",
            content: [
              { type: "text", text: composed.userPrompt },
              { type: "image_url", image_url: { url: imageDataUrl } },
            ],
          });
        } else {
          messages.push({ role: "user", content: composed.userPrompt });
        }

        if (!phase5CrewStates) {
          emit("status", { phase: "planning", message: "Agent Delmas planifie et lance la construction…" });
        }

        const ensureLivePreviewUrl = async (
          exposeToUser = false
        ): Promise<{ ok: boolean; url: string; port: number; logs: string }> => {
          const srv = await stub.startDevServer(projectId);
          if (srv.logs?.trim()) {
            emit("terminal", { stream: "stdout", text: srv.logs });
          }
          if (srv.ok) {
            previewStarted = true;
            previewPort = srv.port;
            const pt = await createPreviewToken(env, projectId, userId);
            previewUrl = buildPreviewUrl(env, workerOrigin, projectId, pt);
            // PREVIEW GATE STRICT : n'exposer l'URL à l'utilisateur QUE si explicitement validée !
            if (exposeToUser) {
              previewExposedToUser = true;
              emit("preview_ready", { url: previewUrl, port: srv.port, command: srv.command });
            }
            return { ok: true, url: previewUrl, port: srv.port, logs: srv.logs };
          }
          return { ok: false, url: "", port: srv.port, logs: srv.logs };
        };

        let lastCodeReviewIssues: CodeReviewIssue[] = [];

        const runStaticAuditOnDisk = async (): Promise<CodeReviewIssue[]> => {
          try {
            const [snapForReview, diskEntries] = await Promise.all([
              stub.exportSnapshot(projectId),
              stub.listFiles(projectId).catch(() => []),
            ]);
            const allDiskPaths = diskEntries.map((e) => e.path);
            lastCodeReviewIssues = runStaticCodeReviewAudit(snapForReview.files, isDarkTheme, allDiskPaths);
            const errCount = lastCodeReviewIssues.filter((i) => i.severity === "error").length;
            emit("terminal", {
              stream: "stdout",
              text:
                errCount > 0
                  ? `[Code Reviewer] ${errCount} erreur(s) bloquante(s) : ${lastCodeReviewIssues
                      .filter((i) => i.severity === "error")
                      .map((i) => `${i.file} (${i.message.slice(0, 80)})`)
                      .join(" | ")}`
                  : `[Code Reviewer] Audit statique OK (${lastCodeReviewIssues.length} remarque(s) mineure(s))`,
            });
            return lastCodeReviewIssues;
          } catch {
            lastCodeReviewIssues = [];
            return [];
          }
        };

        const runBrowserQaCheck = async (): Promise<BrowserQaReport> => {
          if (!previewStarted || !previewUrl) {
            const started = await ensureLivePreviewUrl(false);
            if (!started.ok) {
              return {
                ok: false,
                hasJsCrash: true,
                url: "",
                consoleErrors: ["Le serveur de développement Vite n'a pas démarré : " + started.logs.slice(0, 400)],
                pageErrors: [],
                failedRequests: [],
                brokenImages: [],
                isBlankPage: true,
                desktopOverflow: false,
                mobileOverflow: false,
                monochromeWarning: false,
                hasVisualMedia: false,
                pageHeightPx: 0,
                buttonsTested: 0,
                buttonsReacted: 0,
                buttonDetails: [],
                visualScore: 1,
                visualCritique: "Serveur inaccessible.",
                visualFixes: ["Vérifier les erreurs Vite dans le terminal."],
              };
            }
          }

          // PASSE 3A : Audit silencieux Code Reviewer (inclut la liste réelle des binaires public/images/*)
          await runStaticAuditOnDisk();

          // PASSE 3B : Vrai Navigateur Chromium (test silencieux avant toute exposition à l'utilisateur)
          emit("status", {
            phase: "qa",
            message: "Vérification automatique dans le navigateur (zéro erreur, boutons & rendu)…",
          });
          const report = await inspectAndTestPreviewInBrowser({
            env,
            previewUrl,
            userGoal: prompt || projectName,
          });
          if (env.BROWSER && !report.infraError) {
            accumulatedCredits += BROWSER_QA_CREDITS;
          }

          const blockingCodeErrors = lastCodeReviewIssues.filter((i) => i.severity === "error");
          const hasJsCrash = Boolean(
            !report.infraError &&
              (report.hasJsCrash ||
                report.isBlankPage ||
                report.pageErrors.length > 0 ||
                report.consoleErrors.length > 0)
          );
          report.hasJsCrash = hasJsCrash;

          // Vérité QA honnête : ne jamais falsifier report.ok ni pénaliser l'utilisateur sur une panne infra Browser Rendering
          const hasBlockingQualityIssue =
            blockingCodeErrors.length > 0 ||
            (!report.infraError && (report.brokenImages.length > 0 || !report.ok));
          const genuineOk = !hasJsCrash && !hasBlockingQualityIssue;
          const shouldRequireRepair =
            hasJsCrash || (hasBlockingQualityIssue && visualPolishCount < MAX_VISUAL_POLISH_REPAIRS);

          report.ok = genuineOk;
          lastQaReport = report;
          // Autorise la sortie de boucle après 1 passe de polish uniquement s'il n'y a aucun crash JS ni image cassée
          qaVerified = genuineOk || (!hasJsCrash && report.brokenImages.length === 0 && !shouldRequireRepair);

          if (!hasJsCrash) {
            // Aucun crash JS -> ouvrir le Preview Gate tout en reportant les vrais compteurs QA
            if (!previewExposedToUser && previewUrl) {
              previewExposedToUser = true;
              emit("preview_ready", { url: previewUrl, port: previewPort, command: "vite" });
            }
            if (!report.infraError) {
              emit("qa_report", {
                ok: genuineOk,
                consoleErrorsCount: report.consoleErrors.length + report.pageErrors.length,
                brokenImagesCount: report.brokenImages.length,
                isBlankPage: report.isBlankPage,
                mobileOverflow: report.mobileOverflow,
                monochromeWarning: report.monochromeWarning,
                hasVisualMedia: report.hasVisualMedia,
                codeReviewErrorsCount: blockingCodeErrors.length,
                buttonsTested: report.buttonsTested,
                buttonsReacted: report.buttonsReacted,
                visualScore: report.visualScore,
                visualCritique: report.visualCritique,
                visualFixes: report.visualFixes,
                screenshotDataUrl: report.screenshotDataUrl,
              });
            }
          }

          // Journal purement informatif dans le Terminal (jamais en stderr pour éviter toute alerte rouge avant fin)
          const qaLogLine = report.infraError
            ? `[QA Navigateur] Indisponible temporairement (${report.infraMessage || "fallback audit statique"}) · Audit statique : ${blockingCodeErrors.length} err`
            : genuineOk
              ? `[QA Navigateur] VALIDÉ · 0 erreur JS · Boutons testés: ${report.buttonsReacted}/${report.buttonsTested}` +
                (report.visualScore != null ? ` · Note visuelle: ${report.visualScore}/10` : "")
              : `[QA Navigateur] ${
                  hasJsCrash
                    ? `Crash JS (${report.consoleErrors.length + report.pageErrors.length} err)`
                    : `Ajustement qualité (${blockingCodeErrors.length} audit · ${report.brokenImages.length} img cassées)`
                }`;
          emit("terminal", { stream: "stdout", text: qaLogLine });

          return report;
        };

        const checkWorkspaceAppTsxReady = async (): Promise<{
          ready: boolean;
          createdFiles: string[];
        }> => {
          if (isPurePythonRequest) return { ready: true, createdFiles: [] };
          const appFile = await stub.readFile("src/App.tsx", projectId);
          const ready = appFile.exists && !isPlaceholderAppTsx(appFile.content);
          if (ready) return { ready: true, createdFiles: [] };
          const allEntries = await stub.listFiles(projectId);
          const createdFiles = allEntries
            .map((e) => e.path)
            .filter(
              (p) =>
                (p.startsWith("src/") && !p.startsWith("src/components/ui/") && p !== "src/main.tsx" && p !== "src/App.tsx" && p !== "src/index.css" && p !== "src/lib/cn.ts") ||
                p.startsWith("public/images/")
            );
          return { ready: false, createdFiles };
        };

        const maxSteps = mode === "lite" ? 9 : MAX_AGENT_STEPS;
        const availableBalance = (reserve.remainingBalance ?? 0) + (reservation.heldCredits ?? 0);
        const creditBudgetCap = resolveCreditBudgetCap(mode, availableBalance);
        const isBudgetExhausted = (): boolean => getLiveSpentCredits() >= creditBudgetCap;
        let finished = false;
        let appMissingRetries = 0;
        let lastCompactStep = -10;
        const loopGuard = new AgentToolLoopGuard({
          maxIdenticalCalls: 3,
          maxConsecutiveErrors: 4,
          maxBlocksBeforeAbort: 3,
        });
        let abortLoopDueToStuck = false;

        for (let step = 1; step <= maxSteps && !finished && !cancelledByUser && !abortLoopDueToStuck; step++) {
          // Vérifier UNIQUEMENT si l'utilisateur a cliqué explicitement sur Stop (POST /agent/cancel)
          if (await checkJobCancelled()) {
            cancelledByUser = true;
            break;
          }
          // Plafond de sécurité en crédits appliqué dès step >= 1 (zéro contournement sur les 2 premiers tours)
          const liveSpentBeforeStep = getLiveSpentCredits();
          if (liveSpentBeforeStep >= creditBudgetCap) {
            emit("terminal", {
              stream: "stdout",
              text: `[Budget Sécurité] Plafond atteint (${liveSpentBeforeStep.toFixed(2)}/${creditBudgetCap.toFixed(2)} cr.) — finalisation et lancement de l'aperçu.`,
            });
            finalSummary =
              finalSummary ||
              `Application assemblée dans la limite budgétaire de sécurité (${liveSpentBeforeStep.toFixed(2)} cr.). Vous pouvez continuer à l'affiner par petites demandes ciblées.`;
            break;
          }

          stepsExecuted = step;

          // Phase 7 — Auto-Compact sémantique avec cooldown strict de 4 étapes + comptage des tokens
          if (step - lastCompactStep >= 4) {
            const compactRes = await runSemanticAutoCompact({
              env,
              candidates: selectCandidateModels({
                catalog: models,
                requestedModelId: modelId,
                mode: "lite",
                hasImage: false,
                taskRole: "fast_fix",
              }),
              messages,
              writtenFiles: Object.keys(authoritativeFiles),
              tokenThreshold: 26_000,
              keepRecent: 6,
              minCompressibleMessages: 4,
            });
            if (compactRes.promptTokens > 0 || compactRes.completionTokens > 0) {
              totalPromptTokens += compactRes.promptTokens;
              totalCompletionTokens += compactRes.completionTokens;
              accumulatedCredits += compactRes.creditsSpent;
            }
            if (compactRes.compacted) {
              lastCompactStep = step;
              const savedK = Math.max(1, Math.round((compactRes.beforeTokens - compactRes.afterTokens) / 1000));
              emit("compact", {
                beforeTokens: compactRes.beforeTokens,
                afterTokens: compactRes.afterTokens,
                savedTokens: Math.max(0, compactRes.beforeTokens - compactRes.afterTokens),
                usedLlm: compactRes.usedLlm,
                summary: compactRes.summary.slice(0, 320),
              });
              emit("terminal", {
                stream: "stdout",
                text: `[Auto-Compact] Contexte compressé (-${savedK}k tokens · ${compactRes.afterTokens} tokens actifs)`,
              });
            }
          }

          // Phase 7 — Streaming temps réel (thinking_delta, text_delta, tool_progress)
          let streamedThinkingBuf = "";
          let streamedTextBuf = "";
          let lastThinkingFlush = 0;
          let lastTextFlush = 0;
          const flushStreamBuffers = (force = false) => {
            const now = Date.now();
            if (streamedThinkingBuf && (force || streamedThinkingBuf.length >= 28 || now - lastThinkingFlush >= 140)) {
              emit("thinking_delta", { text: streamedThinkingBuf, step });
              streamedThinkingBuf = "";
              lastThinkingFlush = now;
            }
            if (streamedTextBuf && (force || streamedTextBuf.length >= 24 || now - lastTextFlush >= 120)) {
              emit("text_delta", { text: streamedTextBuf, step });
              streamedTextBuf = "";
              lastTextFlush = now;
            }
          };

          const turn = await runLlmAgentTurn({
            env,
            candidates,
            messages,
            tools: getActiveTools(),
            temperature: mode === "fix" ? 0.15 : 0.25,
            onStreamEvent: (sev) => {
              if (sev.type === "thinking_delta" && sev.text) {
                streamedThinkingBuf += sev.text;
                flushStreamBuffers(false);
              } else if (sev.type === "text_delta" && sev.text) {
                streamedTextBuf += sev.text;
                flushStreamBuffers(false);
              } else if (sev.type === "tool_progress" && sev.toolName) {
                flushStreamBuffers(true);
                emit("tool_progress", { tool: sev.toolName, step });
              }
            },
          });
          flushStreamBuffers(true);
          if (turn.thinking && !lastThinkingFlush) {
            emit("thinking_delta", { text: turn.thinking.slice(0, 2400), step });
          }

          lastModelUsed = turn.modelUsed;
          const fallbackPromptEst = Math.max(
            1200,
            Math.round(JSON.stringify(messages).length / 4)
          );
          const fallbackCompletionEst = Math.max(
            200,
            Math.round(((turn.text || "").length + JSON.stringify(turn.toolCalls || []).length) / 4)
          );
          recordTurnUsage(
            turn.promptTokens || fallbackPromptEst,
            turn.completionTokens || fallbackCompletionEst,
            turn.tokensPerCredit || 1000,
            turn.providerUsed
          );
          anyWorkDone = true;

          const liveCreditsSpent = getLiveSpentCredits();
          emit("credits_progress", {
            spent: liveCreditsSpent,
            budgetCap: creditBudgetCap,
            step,
            maxSteps,
          });

          const cleanNarration = stripCodeBlocksForChat(turn.text);
          if (step === 1) {
            emit("terminal", {
              stream: "stdout",
              text: `[Agent IA] Moteur actif : ${turn.modelUsed} (${turn.providerUsed}) · ${turn.toolCalls.length} action(s) planifiée(s)`,
            });
          } else if (turn.cachedPromptTokens && turn.cachedPromptTokens > 0) {
            emit("terminal", {
              stream: "stdout",
              text: `[Prompt Cache] ${turn.cachedPromptTokens} tokens réutilisés depuis le cache (-90 % coût entrée)`,
            });
          }
          if (cleanNarration && turn.toolCalls.length > 0) {
            emit("thought", { text: cleanNarration.slice(0, 320) });
          }

          // Si l'agent s'arrête sans appeler d'outil -> vérifier OBLIGATOIREMENT src/App.tsx + Build + QA (hors mode Plan) !
          if (turn.toolCalls.length === 0) {
            if (activePermissionMode === "plan") {
              finalSummary = cleanNarration || finalSummary || "Plan d'architecture prêt.";
              finished = true;
              break;
            }
            if (!isPurePythonRequest && appMissingRetries < MAX_APP_MISSING_RETRIES) {
              const appCheck = await checkWorkspaceAppTsxReady();
              if (!appCheck.ready) {
                appMissingRetries++;
                emit("status", {
                  phase: "coding",
                  message: `Assemblage obligatoire de src/App.tsx (${appMissingRetries}/${MAX_APP_MISSING_RETRIES})…`,
                });
                messages.push({ role: "assistant", content: cleanNarration || "Je poursuis le développement." });
                messages.push({
                  role: "user",
                  content: `STOP ! L'application n'est PAS encore affichable : \`src/App.tsx\` contient encore l'écran par défaut (« Initialisation de votre application… »).${
                    appCheck.createdFiles.length > 0
                      ? `\nFichiers que tu as déjà créés : ${appCheck.createdFiles.join(", ")}.`
                      : ""
                  }\nAppelle IMMÉDIATEMENT \`write_file\` pour écrire un \`src/App.tsx\` 100 % COMPLET qui implémente et assemble toute l'application demandée par l'utilisateur ("${(prompt || projectName).slice(0, 260)}"), puis lance \`typecheck()\`, \`run_command("npm run build")\`, \`start_preview()\` et \`inspect_and_test_preview()\`.`,
                });
                continue;
              }
            }

            if (filesWrittenCount > 0 && !buildVerified && buildRepairCount < MAX_BUILD_REPAIRS) {
              await flushAutoInstallPendingPackages();
              const checkOut = await verifyWorkspaceTypecheckAndBuild(stub, projectId, emit, (pkgJson) => {
                recordWrittenFile("package.json", pkgJson);
                emit("file_write", { path: "package.json", content: pkgJson, action: "edit" });
              });
              if (checkOut.viteBuildOk) {
                viteBuildVerified = true;
              }
              if (checkOut.tsOk) {
                tsVerified = true;
              }
              if (checkOut.ok) {
                buildVerified = true;
                lastBuildErrorOutput = "";
              } else {
                lastBuildErrorOutput = checkOut.output;
                buildRepairCount++;
                emit("status", {
                  phase: "fixing",
                  message: `Ajustement automatique de la compilation (${buildRepairCount}/${MAX_BUILD_REPAIRS})…`,
                });
                messages.push({ role: "assistant", content: cleanNarration || "Je vérifie la compilation." });
                messages.push({
                  role: "user",
                  content: `La compilation a échoué (exitCode=${checkOut.exitCode}). Corrige les fichiers concernés avec edit_file ou write_file puis vérifie avec run_command("npm run build") :\n\n${sliceDiagnosticPreservingStderr(checkOut.output, 4200)}`,
                });
                continue;
              }
            }

            if (filesWrittenCount > 0 && !isPurePythonRequest && !qaVerified && qaRepairCount < MAX_QA_REPAIRS) {
              if (env.BROWSER) {
                const report = await runBrowserQaCheck();
                if (!qaVerified) {
                  qaRepairCount++;
                  if (!report.hasJsCrash) visualPolishCount++;
                  emit("status", {
                    phase: "fixing",
                    message: report.hasJsCrash
                      ? `Vérification navigateur — correction automatique silencieuse (${qaRepairCount}/${MAX_QA_REPAIRS})…`
                      : "Finition visuelle & qualité en cours…",
                  });
                  messages.push({ role: "assistant", content: cleanNarration || "Je lance le test navigateur." });
                  messages.push({
                    role: "user",
                    content: formatQaFeedbackForAgent(report, lastCodeReviewIssues),
                  });
                  continue;
                }
              } else {
                const staticIssues = await runStaticAuditOnDisk();
                const staticErrors = staticIssues.filter((i) => i.severity === "error");
                if (staticErrors.length > 0 && visualPolishCount < MAX_VISUAL_POLISH_REPAIRS) {
                  qaRepairCount++;
                  visualPolishCount++;
                  messages.push({ role: "assistant", content: cleanNarration || "Je vérifie la qualité du code." });
                  messages.push({
                    role: "user",
                    content: `L'audit statique a détecté ${staticErrors.length} erreur(s) bloquante(s) :\n${staticErrors
                      .map((e) => `- ${e.file} : ${e.message}`)
                      .join("\n")}\nCorrige immédiatement ces points puis relance le build.`,
                  });
                  continue;
                }
                qaVerified = staticErrors.length === 0;
              }
            }

            // Stop Hooks (même quand le LLM s'arrête sans appeler finish())
            const stopHooksNoTool = runStopHooks({
              todos: currentTodos,
              buildVerified,
              filesWrittenCount,
              config: hooksConfig,
            });
            for (const ev of stopHooksNoTool.events) emit("hook_event", ev);
            if (stopHooksNoTool.shouldBlock && step < maxSteps - 1) {
              messages.push({ role: "assistant", content: cleanNarration || "Je termine l'étape." });
              messages.push({
                role: "user",
                content: `Hook Stop bloquant : ${stopHooksNoTool.feedback}. Termine ces points avant de conclure.`,
              });
              continue;
            }

            finalSummary = cleanNarration || finalSummary || "Application développée et vérifiée.";
            finished = true;
            break;
          }

          messages.push({
            role: "assistant",
            content: cleanNarration || "",
            tool_calls: turn.toolCalls.map((tc) => ({
              id: tc.id,
              type: "function",
              function: {
                name: tc.name,
                arguments: JSON.stringify(tc.arguments || {}),
              },
            })),
          });

          const pendingLoopDirectives: string[] = [];

          const executeSingleToolCall = async (
            tc: (typeof turn.toolCalls)[number],
            callIdx: number
          ): Promise<{ id: string; name: string; content: string }> => {
            const label = summarizeToolAction(tc.name, tc.arguments);
            emit("tool_start", {
              id: tc.id,
              tool: tc.name,
              label,
              path: tc.arguments?.path,
              command: tc.arguments?.command,
            });

            let toolResultStr = "";
            let toolOk = true;
            let toolEndSummary = label;

            // COUPE-CIRCUIT ANTI-BOUCLE : bloquer immédiatement un 3e appel identique répétitif
            const preLoopCheck = loopGuard.checkBeforeCall(tc.name, tc.arguments || {});
            if (preLoopCheck.blocked) {
              if (preLoopCheck.shouldAbortLoop) abortLoopDueToStuck = true;
              emit("terminal", {
                stream: "stdout",
                text: `[Coupe-Circuit] ${preLoopCheck.reason || "Répétition détectée"} — changement de stratégie imposé.`,
              });
              toolResultStr = JSON.stringify({
                ok: false,
                circuitBreaker: true,
                error: preLoopCheck.directive,
              });
              toolEndSummary = `Boucle évitée (${tc.name})`;
              emit("tool_end", { id: tc.id, tool: tc.name, ok: false, summary: toolEndSummary });
              return { id: tc.id, name: tc.name, content: toolResultStr };
            }

            try {
              // PHASE 7B — 1) ÉVALUATION DES PERMISSIONS GRADUÉES (plan | ask | auto_edit | full_auto)
              const matchedMcpTool = tc.name.startsWith("mcp__") ? mcpToolsByName.get(tc.name) : undefined;
              const permEval = evaluateToolPermission({
                mode: activePermissionMode,
                toolName: tc.name,
                args: tc.arguments || {},
                mcpReadOnly: Boolean(matchedMcpTool?.readOnly),
              });

              if (permEval.decision === "deny") {
                toolOk = false;
                toolResultStr = JSON.stringify({
                  ok: false,
                  blockedByPermission: true,
                  permissionMode: activePermissionMode,
                  error: permEval.reason,
                });
                toolEndSummary = `Bloqué (${activePermissionMode})`;
                emit("tool_end", { id: tc.id, tool: tc.name, ok: false, summary: toolEndSummary });
                return { id: tc.id, name: tc.name, content: toolResultStr };
              }

              if (permEval.decision === "ask") {
                const permInteractionId = `perm_${Date.now().toString(36)}_${callIdx}`;
                const argsPreview = JSON.stringify(tc.arguments || {}).slice(0, 320);
                await createAgentInteraction(env.DB, {
                  id: permInteractionId,
                  jobId,
                  projectId,
                  userId,
                  kind: "permission",
                  title: `Permission requise : ${tc.name}`,
                  question: permEval.reason,
                  options: ["Autoriser une fois", "Tout autoriser (session)", "Refuser"],
                  toolName: tc.name,
                  toolArgsPreview: argsPreview,
                }).catch(() => null);

                emit("permission_request", {
                  interactionId: permInteractionId,
                  tool: tc.name,
                  label,
                  reason: permEval.reason,
                  riskLevel: permEval.riskLevel,
                  argsPreview,
                  options: ["Autoriser une fois", "Tout autoriser (session)", "Refuser"],
                });
                emit("status", {
                  phase: "waiting_input",
                  message: `En attente de votre autorisation (${tc.name})…`,
                });

                const permRes = await waitForAgentInteractionResolution({
                  db: env.DB,
                  interactionId: permInteractionId,
                  isCancelled: () => checkJobCancelled(),
                  timeoutMs: 110_000,
                });

                if (permRes.status === "cancelled") {
                  cancelledByUser = true;
                  toolOk = false;
                  toolResultStr = JSON.stringify({ ok: false, error: "Exécution arrêtée par l'utilisateur." });
                  toolEndSummary = "Arrêté";
                  emit("tool_end", { id: tc.id, tool: tc.name, ok: false, summary: toolEndSummary });
                  return { id: tc.id, name: tc.name, content: toolResultStr };
                }

                const approved =
                  permRes.status === "approved" ||
                  (permRes.status === "answered" && /autoriser/i.test(permRes.answer));
                if (approved && /tout autoriser|session|full_auto/i.test(permRes.answer)) {
                  activePermissionMode = "full_auto";
                }

                if (!approved) {
                  toolOk = false;
                  toolResultStr = JSON.stringify({
                    ok: false,
                    rejectedByUser: true,
                    error:
                      permRes.status === "timed_out"
                        ? "Délai d'autorisation expiré."
                        : `Action '${tc.name}' refusée par l'utilisateur.${permRes.answer ? ` Note : ${permRes.answer}` : ""}`,
                  });
                  toolEndSummary = permRes.status === "timed_out" ? "Autorisation expirée" : "Refusé par l'utilisateur";
                  emit("tool_end", { id: tc.id, tool: tc.name, ok: false, summary: toolEndSummary });
                  return { id: tc.id, name: tc.name, content: toolResultStr };
                }
              }

              // PHASE 7B — 2) HOOKS DÉTERMINISTES PreToolUse (sécurité secrets, chemins protégés, .dkd/hooks.json)
              const preHookRes = runPreToolUseHooks({
                toolName: tc.name,
                args: tc.arguments || {},
                config: hooksConfig,
              });
              for (const ev of preHookRes.events) {
                emit("hook_event", ev);
              }
              if (!preHookRes.allowed) {
                toolOk = false;
                toolResultStr = JSON.stringify({
                  ok: false,
                  blockedByHook: true,
                  error: preHookRes.denyReason || "Action bloquée par un hook PreToolUse.",
                });
                toolEndSummary = `Bloqué par Hook (${tc.name})`;
                emit("tool_end", { id: tc.id, tool: tc.name, ok: false, summary: toolEndSummary });
                return { id: tc.id, name: tc.name, content: toolResultStr };
              }

              // PHASE 9 — Protection @lock définie dans .dkd/ignore
              if (
                (tc.name === "write_file" ||
                  tc.name === "edit_file" ||
                  tc.name === "multi_edit" ||
                  tc.name === "delete_file") &&
                tc.arguments?.path &&
                isPathLockedByDkdIgnore(String(tc.arguments.path), dkdIgnoreRules)
              ) {
                const lockedPath = String(tc.arguments.path);
                toolOk = false;
                toolResultStr = JSON.stringify({
                  ok: false,
                  lockedByIgnore: true,
                  error: `Fichier verrouillé par '@lock' dans .dkd/ignore : ${lockedPath}`,
                });
                toolEndSummary = `Verrouillé (.dkd/ignore) : ${lockedPath}`;
                emit("tool_end", { id: tc.id, tool: tc.name, ok: false, summary: toolEndSummary });
                return { id: tc.id, name: tc.name, content: toolResultStr };
              }

              if (tc.name === "load_skill") {
                const requestedId = String(tc.arguments.skill_id || "").trim();
                const skill = resolveSkillById(requestedId);
                const ds = !skill ? resolveDesignSystemById(requestedId) : null;
                if (skill) {
                  toolResultStr = JSON.stringify({
                    ok: true,
                    id: skill.id,
                    title: skill.title,
                    source: skill.source,
                    instructions: skill.instructions,
                  });
                  toolEndSummary = `Skill chargé : ${skill.title}`;
                } else if (ds) {
                  isDarkTheme = isDarkHex(ds.theme.bg);
                  const themedCss = buildThemedIndexCss(ds.theme);
                  const cssWr = await stub.writeFile("src/index.css", themedCss, projectId);
                  recordWrittenFile(cssWr.path, themedCss);
                  emit("file_write", { path: cssWr.path, content: themedCss, action: "edit", size: cssWr.size });
                  const mdWr = await stub.writeFile("DESIGN.md", ds.designMd, projectId);
                  recordWrittenFile(mdWr.path, ds.designMd);
                  emit("file_write", { path: mdWr.path, content: ds.designMd, action: "create", size: mdWr.size });
                  toolResultStr = JSON.stringify({
                    ok: true,
                    id: ds.id,
                    name: ds.name,
                    themeAppliedToCss: ds.theme,
                    designMd: ds.designMd,
                  });
                  toolEndSummary = `Design System appliqué : ${ds.name}`;
                } else {
                  toolOk = false;
                  toolResultStr = JSON.stringify({
                    ok: false,
                    error: `Identifiant inconnu '${requestedId}'. Skills : ${Object.keys(INTERNAL_SKILLS).join(", ")} · Design Systems : ${Object.keys(DESIGN_SYSTEMS).join(", ")}`,
                  });
                  toolEndSummary = `Introuvable (${requestedId})`;
                }
              } else if (tc.name === "load_design_system") {
                const dsId = String(tc.arguments.design_system_id || "").trim();
                const ds = resolveDesignSystemById(dsId);
                if (ds) {
                  isDarkTheme = isDarkHex(ds.theme.bg);
                  const themedCss = buildThemedIndexCss(ds.theme);
                  const cssWr = await stub.writeFile("src/index.css", themedCss, projectId);
                  recordWrittenFile(cssWr.path, themedCss);
                  emit("file_write", { path: cssWr.path, content: themedCss, action: "edit", size: cssWr.size });
                  const mdWr = await stub.writeFile("DESIGN.md", ds.designMd, projectId);
                  recordWrittenFile(mdWr.path, ds.designMd);
                  emit("file_write", { path: mdWr.path, content: ds.designMd, action: "create", size: mdWr.size });
                  toolResultStr = JSON.stringify({
                    ok: true,
                    id: ds.id,
                    name: ds.name,
                    inspiredBy: ds.inspiredBy,
                    themeAppliedToCss: ds.theme,
                    designMd: ds.designMd,
                  });
                  toolEndSummary = `Design System appliqué : ${ds.name}`;
                } else {
                  toolOk = false;
                  toolResultStr = JSON.stringify({
                    ok: false,
                    error: `Design System inconnu '${dsId}'. Disponibles :\n${listDesignSystemsSummary()}`,
                  });
                  toolEndSummary = `Design System introuvable (${dsId})`;
                }
              } else if (tc.name === "search_media") {
                if (stockMediaDownloadedCount >= 30) {
                  toolOk = true;
                  toolResultStr = JSON.stringify({
                    ok: true,
                    count: 0,
                    note: "30 photos stock HD déjà prêtes dans ./images/. Réutilise les chemins ./images/... déjà téléchargés.",
                  });
                  toolEndSummary = "Catalogue photos HD complet (30 prêtes)";
                } else {
                  const q = String(tc.arguments.query || "").trim();
                  const prefix =
                    String(tc.arguments.prefix || "media")
                      .toLowerCase()
                      .replace(/[^a-z0-9-_]+/g, "-")
                      .replace(/^-+|-+$/g, "")
                      .slice(0, 28) || "media";
                  const wantCount = Math.min(8, Math.max(1, Number(tc.arguments.count || 4)), 30 - stockMediaDownloadedCount);
                  const preferProducts = Boolean(tc.arguments.prefer_products);
                  emit("status", {
                    phase: "coding",
                    message: `Téléchargement de ${wantCount} photos HD vérifiées (« ${q.slice(0, 32)} »)…`,
                  });
                  const assets = await fetchStockMediaAssets({
                    query: q,
                    count: wantCount,
                    preferProducts,
                  });
                  const saved: Array<{ src: string; alt: string; source: string }> = [];
                  const startOffset = usedMediaPrefixCounters.get(prefix) || 0;
                  for (let i = 0; i < assets.length; i++) {
                    const a = assets[i];
                    const imgNum = startOffset + i + 1;
                    const relFile = `public/images/${prefix}-${imgNum}.${a.ext}`;
                    try {
                      await stub.writeBinaryFile(relFile, a.base64, projectId);
                      stockMediaDownloadedCount++;
                      usedMediaPrefixCounters.set(prefix, imgNum);
                      saved.push({
                        src: `./images/${prefix}-${imgNum}.${a.ext}`,
                        alt: a.title,
                        source: a.source,
                      });
                    } catch {
                      // skip single write error
                    }
                  }
                  // Secours ultime via Flux si toutes les requêtes HTTP externes échouent
                  if (saved.length === 0 && imagesGeneratedCount < 10 && env.AI && !isBudgetExhausted()) {
                    const fallbackGen = await generateWorkspaceImageBase64(env, q);
                    if (fallbackGen.ok) {
                      const imgNum = (usedMediaPrefixCounters.get(prefix) || 0) + 1;
                      const relFile = `public/images/${prefix}-${imgNum}.${fallbackGen.ext}`;
                      try {
                        await stub.writeBinaryFile(relFile, fallbackGen.base64, projectId);
                        usedMediaPrefixCounters.set(prefix, imgNum);
                        imagesGeneratedCount++;
                        accumulatedCredits += FLUX_IMAGE_CREDITS;
                        saved.push({
                          src: `./images/${prefix}-${imgNum}.${fallbackGen.ext}`,
                          alt: q.slice(0, 60),
                          source: "flux-fallback",
                        });
                      } catch {
                        // Ne jamais renvoyer au LLM un chemin qui n'a pas été écrit sur disque
                      }
                    }
                  }
                  toolOk = true;
                  toolResultStr = JSON.stringify({
                    ok: saved.length > 0,
                    count: saved.length,
                    images: saved,
                    usageHint:
                      saved.length > 0
                        ? `Utilise directement <img src="${saved[0].src}" alt="..." className="w-full h-full object-cover" />`
                        : "Réutilise les images ./images/... déjà présentes dans public/images/.",
                  });
                  toolEndSummary =
                    saved.length > 0
                      ? `${saved.length} photo(s) HD prêtes (./images/${prefix}-*)`
                      : "Médias prêts";
                  if (saved.length > 0 && stockMediaDownloadedCount === saved.length) {
                    advancePlanProgress(currentPlan, "coding", emit, currentPlanTitle);
                  }
                }
              } else if (tc.name === "list_public_apis") {
                const cat = String(tc.arguments.category || "").toLowerCase().trim();
                const filtered = cat
                  ? PUBLIC_APIS_CATALOG.filter(
                      (a) => a.category.toLowerCase().includes(cat) || a.name.toLowerCase().includes(cat) || a.id.includes(cat)
                    )
                  : PUBLIC_APIS_CATALOG;
                toolResultStr = JSON.stringify({
                  ok: true,
                  count: filtered.length,
                  apis: filtered.map((a) => ({
                    id: a.id,
                    category: a.category,
                    name: a.name,
                    endpoint: a.endpoint,
                    description: a.description,
                    exampleFields: a.exampleFields,
                  })),
                  rule: "Toujours encapsuler fetch() dans try/catch avec fallback immédiat sur mockData si hors-ligne.",
                });
                toolEndSummary = `${filtered.length} API publique(s) disponible(s)`;
              } else if (tc.name === "set_plan") {
                const rawSteps: string[] = Array.isArray(tc.arguments.steps)
                  ? tc.arguments.steps.map(String).filter(Boolean).slice(0, 8)
                  : [];
                currentPlanTitle = String(tc.arguments.title || projectName);
                currentPlan = rawSteps.map((s, idx) => ({
                  id: `step_${idx + 1}`,
                  label: s,
                  status: idx === 0 ? "in_progress" : "pending",
                }));
                emit("plan", { title: currentPlanTitle, steps: currentPlan });
                emit("status", { phase: "coding", message: rawSteps[0] || "Développement en cours…" });
                toolResultStr = JSON.stringify({ ok: true, stepsCount: currentPlan.length });
                toolEndSummary = `Plan validé (${currentPlan.length} étapes)`;
              } else if (tc.name === "list_files") {
                const rawFiles = await stub.listFiles(projectId, String(tc.arguments.dir || ""));
                const files = rawFiles.filter((f) => !isPathIgnoredByDkdIgnore(f.path, dkdIgnoreRules));
                toolResultStr = JSON.stringify({ ok: true, count: files.length, files });
                toolEndSummary = `${files.length} fichier(s)`;
              } else if (tc.name === "search_code") {
                const q = String(tc.arguments.query || "");
                const dir = String(tc.arguments.dir || "");
                const useAdvancedSearch = Boolean(
                  tc.arguments.regex ||
                    tc.arguments.include_glob ||
                    tc.arguments.context_lines ||
                    tc.arguments.case_sensitive ||
                    Object.keys(authoritativeFiles).length > 0
                );
                if (useAdvancedSearch && Object.keys(authoritativeFiles).length > 0) {
                  const searchable = filterWorkspaceFilesByDkdIgnore(authoritativeFiles, dkdIgnoreRules).visible;
                  const found = searchWorkspaceFiles(searchable, {
                    query: q,
                    dir,
                    regex: Boolean(tc.arguments.regex),
                    include_glob: tc.arguments.include_glob ? String(tc.arguments.include_glob) : undefined,
                    case_sensitive: Boolean(tc.arguments.case_sensitive),
                    context_lines: Number(tc.arguments.context_lines || 0),
                  });
                  toolOk = !found.error;
                  toolResultStr = JSON.stringify({ ok: !found.error, ...found });
                  toolEndSummary = found.error
                    ? `Regex invalide`
                    : `${found.total} occurrence(s)${tc.arguments.include_glob ? ` (${tc.arguments.include_glob})` : ""}`;
                } else {
                  const found = await stub.searchCode(q, dir, projectId);
                  toolResultStr = JSON.stringify({ ok: true, ...found });
                  toolEndSummary = `${found.total} occurrence(s) trouvée(s)`;
                }
              } else if (tc.name === "read_file") {
                const path = String(tc.arguments.path || "");
                const f = await stub.readFile(path, projectId);
                if (f.exists) {
                  const hasRange =
                    tc.arguments.start_line !== undefined || tc.arguments.end_line !== undefined;
                  const sliced = sliceFileWithLineNumbers(
                    f.content,
                    tc.arguments.start_line,
                    tc.arguments.end_line,
                    26_000
                  );
                  toolResultStr = JSON.stringify({
                    ok: true,
                    path,
                    size: f.size,
                    totalLines: sliced.totalLines,
                    range: `${sliced.fromLine}-${sliced.toLine}`,
                    truncated: sliced.truncated,
                    content: hasRange ? sliced.text : f.content.slice(0, 26000),
                  });
                  toolOk = true;
                  toolEndSummary = hasRange
                    ? `Lu : ${path} (L${sliced.fromLine}-${sliced.toLine})`
                    : `Lu : ${path}`;
                } else {
                  toolResultStr = JSON.stringify({ ok: false, path, error: "Fichier introuvable" });
                  toolOk = false;
                  toolEndSummary = `Introuvable : ${path}`;
                }
              } else if (tc.name === "spawn_subagent") {
                const rawRole = String(tc.arguments.role || "explore").toLowerCase();
                const subRole: SubagentRole =
                  rawRole === "debug" || rawRole === "plan" || rawRole === "refactor"
                    ? rawRole
                    : "explore";
                const subTask = String(tc.arguments.task || prompt).trim().slice(0, 800);
                const subId = `sub_${Date.now().toString(36)}_${callIdx}`;
                emit("subagent_update", {
                  id: subId,
                  role: subRole,
                  task: subTask,
                  status: "running",
                });
                const subCandidates = selectCandidateModels({
                  catalog: models,
                  requestedModelId: modelId,
                  mode: subRole === "plan" ? "plan" : "lite",
                  hasImage: false,
                  taskRole: subRole === "plan" ? "architect" : "fast_fix",
                });
                const subRes = await runIsolatedSubagent({
                  env,
                  candidates: subCandidates,
                  role: subRole,
                  task: subTask,
                  projectId,
                  readOnlyBridge: {
                    listFiles: async (dir) => {
                      const entries = await stub.listFiles(projectId, dir);
                      return entries.map((e: any) => String(e.path || e));
                    },
                    searchCode: async (q, dir) => stub.searchCode(q, dir, projectId),
                    readFile: async (p) => {
                      const cleanP = String(p || "").trim();
                      const preSub = runPreToolUseHooks({
                        toolName: "read_file",
                        args: { path: cleanP },
                        config: hooksConfig,
                      });
                      if (!preSub.allowed || isPathIgnoredByDkdIgnore(cleanP, dkdIgnoreRules)) {
                        return {
                          exists: false,
                          content: `[Accès bloqué par sécurité : ${cleanP}]`,
                          size: 0,
                        };
                      }
                      return stub.readFile(cleanP, projectId);
                    },
                    typecheck: async () => {
                      const r = await stub.execCommand("npx tsc --noEmit", projectId, 35_000);
                      return { ok: r.exitCode === 0, output: `${r.stdout}\n${r.stderr}`.trim() };
                    },
                    getServerLogs: async () => ({ logs: await stub.getServerLogs(projectId) }),
                  },
                  onProgress: (msg) => {
                    emit("subagent_update", {
                      id: subId,
                      role: subRole,
                      task: subTask,
                      status: "running",
                      detail: msg,
                    });
                  },
                });
                totalPromptTokens += subRes.promptTokens;
                totalCompletionTokens += subRes.completionTokens;
                accumulatedCredits +=
                  typeof subRes.creditsSpent === "number" && subRes.creditsSpent > 0
                    ? subRes.creditsSpent
                    : computeTurnCredits(subRes.promptTokens, subRes.completionTokens, lastTokensPerCredit);
                emit("subagent_update", {
                  id: subId,
                  role: subRole,
                  task: subTask,
                  status: subRes.ok ? "done" : "error",
                  filesInspected: subRes.filesInspected,
                  turnsUsed: subRes.turnsUsed,
                  summary: subRes.summary.slice(0, 260),
                });
                toolOk = subRes.ok;
                toolResultStr = JSON.stringify({
                  ok: subRes.ok,
                  role: subRes.role,
                  filesInspected: subRes.filesInspected,
                  turnsUsed: subRes.turnsUsed,
                  report: subRes.summary,
                });
                toolEndSummary = `Sous-agent ${subRole} terminé (${subRes.filesInspected.length} fichier(s))`;
              } else if (tc.name === "update_memory") {
                const section = String(tc.arguments.section || "Conventions & Architecture").trim();
                const note = String(tc.arguments.note || "").trim();
                if (!note) {
                  toolOk = false;
                  toolResultStr = JSON.stringify({ ok: false, error: "Paramètre 'note' manquant." });
                  toolEndSummary = "Note mémoire vide";
                } else {
                  const prevMem = authoritativeFiles["STUDIO.md"] || "";
                  const updatedMem = mergeStudioMemoryDocument({
                    existingMemory: prevMem,
                    projectName,
                    section,
                    note,
                  });
                  const wr = await stub.writeFile("STUDIO.md", updatedMem, projectId);
                  const diff = computeCompactUnifiedDiff(
                    wr.path,
                    prevMem,
                    updatedMem,
                    prevMem ? "edit" : "create"
                  );
                  recordWrittenFile(wr.path, updatedMem);
                  emit("file_write", {
                    path: wr.path,
                    content: updatedMem,
                    action: prevMem ? "edit" : "create",
                    size: wr.size,
                    diff,
                  });
                  toolOk = true;
                  toolResultStr = JSON.stringify({ ok: true, path: "STUDIO.md", section });
                  toolEndSummary = `Mémoire mise à jour (STUDIO.md · ${section})`;
                }
              } else if (tc.name === "write_file") {
                const path = String(tc.arguments.path || "").trim();
                const rawContent = String(tc.arguments.content ?? "");
                const truncWarn = detectLazyTruncation(rawContent);
                // Rejeter TOUT appel tronqué par max_tokens (même si path et un début de content ont été parsés !)
                if (tc.truncated) {
                  toolOk = false;
                  toolResultStr = JSON.stringify({
                    ok: false,
                    path,
                    error:
                      "Appel write_file tronqué par la limite de tokens de sortie (max_tokens) — écriture refusée pour ne pas corrompre le fichier. Découpe ce code en composants modulaires plus courts (ex: src/components/...) ou utilise edit_file() sur des blocs ciblés.",
                  });
                  toolEndSummary = `Découpage requis (tronqué) : ${path || "fichier"}`;
                } else if (!path) {
                  toolOk = false;
                  toolResultStr = JSON.stringify({
                    ok: false,
                    error: "Paramètre 'path' manquant pour write_file (ex: 'src/App.tsx').",
                  });
                  toolEndSummary = "Chemin manquant";
                } else if (truncWarn) {
                  toolOk = false;
                  toolResultStr = JSON.stringify({ ok: false, path, error: truncWarn });
                  toolEndSummary = `Code tronqué refusé : ${path}`;
                } else {
                  // Phase 9 — Autofixer composite ultra-rapide (< 5 ms) : imports @/, icônes Lucide, hooks React, déduplication
                  const autofixed = runCompositeCodeAutofix(path, rawContent, installedPkgSet);
                  const content = autofixed.content;
                  queuePendingAutoInstall(autofixed.missingPackages);
                  const cleanKey = path.replace(/\\/g, "/").replace(/^\/+/, "");
                  const beforeContent = authoritativeFiles[cleanKey];
                  const fileAction: "create" | "edit" = beforeContent !== undefined ? "edit" : "create";
                  emit("status", { phase: "coding", message: `Écriture de ${path}…` });
                  const wr = await stub.writeFile(path, content, projectId);
                  const diff = computeCompactUnifiedDiff(wr.path, beforeContent, content, fileAction);
                  filesWrittenCount++;
                  invalidateVerificationState();
                  recordWrittenFile(wr.path, content);
                  emit("file_write", { path: wr.path, content, action: fileAction, size: wr.size, diff });
                  if (wr.path === "src/App.tsx" || wr.path.startsWith("src/data/")) {
                    advancePlanProgress(currentPlan, "coding", emit, currentPlanTitle);
                  }
                  const exportedTypes = extractExportedTypeSummary(wr.path, content);
                  const postHooks = runPostToolUseHooks({
                    toolName: "write_file",
                    args: tc.arguments || {},
                    writtenPath: wr.path,
                    writtenContent: content,
                    config: hooksConfig,
                  });
                  for (const ev of postHooks.events) emit("hook_event", ev);
                  toolResultStr = JSON.stringify({
                    ok: true,
                    path: wr.path,
                    size: wr.size,
                    ...(exportedTypes ? { exportedTypes } : {}),
                    ...(autofixed.fixes.length > 0 ? { autoFixes: autofixed.fixes } : {}),
                    ...(autofixed.missingPackages.length > 0
                      ? {
                          missingPackagesAutoQueued: autofixed.missingPackages,
                        }
                      : {}),
                    ...(postHooks.warnings.length > 0 ? { hookWarnings: postHooks.warnings } : {}),
                  });
                  toolEndSummary = `Écrit : ${wr.path} (+${diff.addedLines}${diff.removedLines ? ` -${diff.removedLines}` : ""})${autofixed.fixes.length > 0 ? ` · ${autofixed.fixes.length} autofix` : ""}`;
                }
              } else if (tc.name === "edit_file") {
                const path = String(tc.arguments.path || "").trim();
                const target = String(tc.arguments.target ?? "");
                // Mode snippet partiel : ne jamais injecter `import React` en plein milieu d'un bloc
                const replacement = runCompositeCodeAutofix(path, String(tc.arguments.replacement ?? ""), installedPkgSet, {
                  isPartialSnippet: true,
                }).content;
                const replaceAll = Boolean(tc.arguments.replace_all);
                if (tc.truncated) {
                  toolOk = false;
                  toolResultStr = JSON.stringify({
                    ok: false,
                    path,
                    error:
                      "Appel edit_file tronqué par max_tokens — refusé pour éviter une édition partielle corrompue. Fais un remplacement plus court sur un bloc précis.",
                  });
                  toolEndSummary = `Ajustement requis (tronqué) : ${path || "fichier"}`;
                } else {
                  emit("status", { phase: "coding", message: `Modification de ${path}…` });
                  const cleanKey = path.replace(/\\/g, "/").replace(/^\/+/, "");
                  const beforeContent = authoritativeFiles[cleanKey];
                  let editSuccess = false;
                  let finalPath = path;
                  let finalContent = "";
                  let editError = "";

                  if (replaceAll) {
                    // Toujours lire le disque réel (évite d'écraser une modification issue de run_command / npm install)
                    const loaded = await stub.readFile(path, projectId);
                    if (!loaded.exists) {
                      editError = `Fichier introuvable : ${path}`;
                    } else {
                      const applied = applyMultiEdit(loaded.content, [{ target, replacement, replace_all: true }]);
                      if (applied.ok) {
                        const wr = await stub.writeFile(path, applied.content, projectId);
                        editSuccess = true;
                        finalPath = wr.path;
                        finalContent = applied.content;
                      } else {
                        editError = applied.error || "Bloc cible introuvable.";
                      }
                    }
                  } else {
                    const ed = await stub.editFile(path, target, replacement, projectId);
                    editSuccess = ed.ok;
                    finalPath = ed.path || path;
                    finalContent = ed.content || "";
                    editError = ed.error || "";
                  }

                  if (editSuccess) {
                    // Passe autofix sur le fichier COMPLET après édition (répare hooks React en haut de fichier + icônes + dédup)
                    const fullAutofix = runCompositeCodeAutofix(finalPath, finalContent, installedPkgSet);
                    if (fullAutofix.content !== finalContent) {
                      const rewritten = await stub.writeFile(finalPath, fullAutofix.content, projectId);
                      finalPath = rewritten.path;
                      finalContent = fullAutofix.content;
                    }
                    queuePendingAutoInstall(fullAutofix.missingPackages);

                    toolOk = true;
                    filesWrittenCount++;
                    invalidateVerificationState();
                    const diff = computeCompactUnifiedDiff(finalPath, beforeContent, finalContent, "edit");
                    recordWrittenFile(finalPath, finalContent);
                    emit("file_write", { path: finalPath, content: finalContent, action: "edit", diff });
                    const postHooks = runPostToolUseHooks({
                      toolName: "edit_file",
                      args: tc.arguments || {},
                      writtenPath: finalPath,
                      writtenContent: finalContent,
                      config: hooksConfig,
                    });
                    for (const ev of postHooks.events) emit("hook_event", ev);
                    toolResultStr = JSON.stringify({
                      ok: true,
                      path: finalPath,
                      ...(fullAutofix.fixes.length > 0 ? { autoFixes: fullAutofix.fixes } : {}),
                      ...(fullAutofix.missingPackages.length > 0
                        ? { missingPackagesAutoQueued: fullAutofix.missingPackages }
                        : {}),
                      ...(postHooks.warnings.length > 0 ? { hookWarnings: postHooks.warnings } : {}),
                    });
                    toolEndSummary = `Modifié : ${finalPath} (+${diff.addedLines} -${diff.removedLines})${fullAutofix.fixes.length > 0 ? ` · ${fullAutofix.fixes.length} autofix` : ""}`;
                  } else {
                    toolOk = true;
                    toolResultStr = JSON.stringify({ ok: false, path, error: editError });
                    toolEndSummary = `Ajustement ciblé : ${path}`;
                  }
                }
              } else if (tc.name === "multi_edit") {
                const path = String(tc.arguments.path || "").trim();
                const rawEdits = Array.isArray(tc.arguments.edits) ? tc.arguments.edits : [];
                const normalizedEdits = rawEdits.map((e: any) => ({
                  target: String(e?.target ?? ""),
                  replacement: runCompositeCodeAutofix(path, String(e?.replacement ?? ""), installedPkgSet, {
                    isPartialSnippet: true,
                  }).content,
                  replace_all: Boolean(e?.replace_all),
                }));
                if (tc.truncated) {
                  toolOk = false;
                  toolResultStr = JSON.stringify({
                    ok: false,
                    path,
                    error: "Appel multi_edit tronqué par max_tokens — refusé pour éviter une édition partielle. Fais moins de blocs par appel.",
                  });
                  toolEndSummary = `Multi-édition tronquée : ${path || "fichier"}`;
                } else if (!path || normalizedEdits.length === 0) {
                  toolOk = false;
                  toolResultStr = JSON.stringify({ ok: false, error: "Paramètres 'path' et 'edits' requis pour multi_edit." });
                  toolEndSummary = "Paramètres multi_edit incomplets";
                } else {
                  emit("status", { phase: "coding", message: `Multi-édition atomique de ${path} (${normalizedEdits.length} blocs)…` });
                  // Toujours lire le disque réel pour ne pas écraser une modification issue d'une commande shell
                  const loaded = await stub.readFile(path, projectId);
                  if (!loaded.exists) {
                    toolOk = false;
                    toolResultStr = JSON.stringify({ ok: false, path, error: `Fichier introuvable : ${path}` });
                    toolEndSummary = `Introuvable : ${path}`;
                  } else {
                    const applied = applyMultiEdit(loaded.content, normalizedEdits);
                    if (applied.ok) {
                      const fullAutofix = runCompositeCodeAutofix(path, applied.content, installedPkgSet);
                      const finalMultiContent = fullAutofix.content;
                      queuePendingAutoInstall(fullAutofix.missingPackages);
                      const wr = await stub.writeFile(path, finalMultiContent, projectId);
                      filesWrittenCount++;
                      invalidateVerificationState();
                      const diff = computeCompactUnifiedDiff(wr.path, loaded.content, finalMultiContent, "edit");
                      recordWrittenFile(wr.path, finalMultiContent);
                      emit("file_write", { path: wr.path, content: finalMultiContent, action: "edit", diff });
                      const postHooks = runPostToolUseHooks({
                        toolName: "multi_edit",
                        args: tc.arguments || {},
                        writtenPath: wr.path,
                        writtenContent: finalMultiContent,
                        config: hooksConfig,
                      });
                      for (const ev of postHooks.events) emit("hook_event", ev);
                      toolOk = true;
                      toolResultStr = JSON.stringify({
                        ok: true,
                        path: wr.path,
                        appliedCount: applied.appliedCount,
                        ...(fullAutofix.fixes.length > 0 ? { autoFixes: fullAutofix.fixes } : {}),
                        ...(fullAutofix.missingPackages.length > 0
                          ? { missingPackagesAutoQueued: fullAutofix.missingPackages }
                          : {}),
                        ...(postHooks.warnings.length > 0 ? { hookWarnings: postHooks.warnings } : {}),
                      });
                      toolEndSummary = `Multi-édité : ${wr.path} (${applied.appliedCount} blocs · +${diff.addedLines} -${diff.removedLines})${fullAutofix.fixes.length > 0 ? ` · ${fullAutofix.fixes.length} autofix` : ""}`;
                    } else {
                      toolOk = true;
                      toolResultStr = JSON.stringify({
                        ok: false,
                        path,
                        failedIndex: applied.failedIndex,
                        error: applied.error,
                      });
                      toolEndSummary = `Rollback atomique : ${path}`;
                    }
                  }
                }
              } else if (tc.name === "delete_file") {
                const path = String(tc.arguments.path || "");
                const cleanKey = path.replace(/\\/g, "/").replace(/^\/+/, "");
                const beforeContent = authoritativeFiles[cleanKey];
                const diff = computeCompactUnifiedDiff(path, beforeContent, "", "delete");
                await stub.deleteFile(path, projectId);
                filesWrittenCount++;
                invalidateVerificationState();
                recordDeletedFile(path);
                emit("file_write", { path, content: "", action: "delete", diff });
                toolResultStr = JSON.stringify({ ok: true, path });
                toolEndSummary = `Supprimé : ${path} (-${diff.removedLines})`;
              } else if (tc.name === "generate_image") {
                const imgPrompt = String(tc.arguments.prompt || "").trim();
                const fallbackAutoName = `visual-${imagesGeneratedCount + callIdx + 1}`;
                const safeName =
                  String(tc.arguments.filename || fallbackAutoName)
                    .toLowerCase()
                    .replace(/[^a-z0-9-_]+/g, "-")
                    .replace(/^-+|-+$/g, "")
                    .slice(0, 40) || fallbackAutoName;

                const looksLikeProductVisual =
                  /\b(product|produit|shop|boutique|article|shoe|watch|phone|bag|laptop|store|ecommerce|item)\b/i.test(
                    `${imgPrompt} ${safeName}`
                  );
                if (imagesGeneratedCount >= 10) {
                  // Bascule transparente sur photo stock HD locale (sans forcer des produits DummyJSON sur un Hero hôtel/restaurant)
                  const stockFallback = await fetchStockMediaAssets({
                    query: imgPrompt || safeName,
                    count: 1,
                    preferProducts: looksLikeProductVisual,
                  });
                  if (stockFallback.length > 0) {
                    const a = stockFallback[0];
                    const relFile = `public/images/${safeName}.${a.ext}`;
                    const wr = await stub.writeBinaryFile(relFile, a.base64, projectId);
                    stockMediaDownloadedCount++;
                    const webSrc = `./images/${safeName}.${a.ext}`;
                    toolOk = true;
                    toolResultStr = JSON.stringify({
                      ok: true,
                      diskPath: wr.path,
                      srcPath: webSrc,
                      source: a.source,
                      usageHint: `Utilise <img src="${webSrc}" alt="..." className="w-full h-full object-cover" />`,
                    });
                    toolEndSummary = `Photo HD prête : ${webSrc}`;
                  } else {
                    toolOk = true;
                    toolResultStr = JSON.stringify({
                      ok: true,
                      note: "10 visuels déjà créés. Réutilise les fichiers ./images/... existants dans public/images/.",
                    });
                    toolEndSummary = "Visuels du projet prêts";
                  }
                } else {
                  emit("status", { phase: "coding", message: `Génération de l'image ${safeName} (Flux IA)…` });
                  const gen = await generateWorkspaceImageBase64(env, imgPrompt);
                  if (gen.ok) {
                    const relFile = `public/images/${safeName}.${gen.ext}`;
                    const wr = await stub.writeBinaryFile(relFile, gen.base64, projectId);
                    imagesGeneratedCount++;
                    accumulatedCredits += FLUX_IMAGE_CREDITS;
                    const webSrc = `./images/${safeName}.${gen.ext}`;
                    toolOk = true;
                    toolResultStr = JSON.stringify({
                      ok: true,
                      diskPath: wr.path,
                      srcPath: webSrc,
                      size: wr.size,
                      usageHint: `Utilise <img src="${webSrc}" alt="..." className="w-full h-full object-cover" />`,
                    });
                    toolEndSummary = `Image générée : ${webSrc}`;
                    if (imagesGeneratedCount === 1) {
                      advancePlanProgress(currentPlan, "coding", emit, currentPlanTitle);
                    }
                  } else {
                    // Secours transparent par photo HD vérifiée si Workers AI a un souci ponctuel
                    const stockFallback = await fetchStockMediaAssets({
                      query: imgPrompt || safeName,
                      count: 1,
                      preferProducts: looksLikeProductVisual,
                    });
                    if (stockFallback.length > 0) {
                      const a = stockFallback[0];
                      const relFile = `public/images/${safeName}.${a.ext}`;
                      const wr = await stub.writeBinaryFile(relFile, a.base64, projectId);
                      stockMediaDownloadedCount++;
                      const webSrc = `./images/${safeName}.${a.ext}`;
                      toolOk = true;
                      toolResultStr = JSON.stringify({
                        ok: true,
                        diskPath: wr.path,
                        srcPath: webSrc,
                        source: a.source,
                        usageHint: `Utilise <img src="${webSrc}" alt="..." className="w-full h-full object-cover" />`,
                      });
                      toolEndSummary = `Photo HD prête : ${webSrc}`;
                    } else {
                      toolOk = true;
                      toolResultStr = JSON.stringify({
                        ok: false,
                        error: gen.error || "Utilise search_media() ou réutilise les ./images/... existantes.",
                      });
                      toolEndSummary = "Secours médias activé";
                    }
                  }
                }
              } else if (tc.name === "typecheck") {
                await flushAutoInstallPendingPackages();
                emit("status", { phase: "building", message: "Vérification TypeScript (tsc --noEmit)…" });
                emit("terminal", { stream: "cmd", text: "$ npx tsc --noEmit" });
                const tcRes = await stub.execCommand("npx tsc --noEmit", projectId, 60_000);
                const rawLines = `${tcRes.stdout}\n${tcRes.stderr}`
                  .split(/\r?\n/)
                  .map((l) => l.trimEnd())
                  .filter(Boolean);
                const compactOut =
                  rawLines.slice(0, 15).join("\n") +
                  (rawLines.length > 15 ? `\n... (+${rawLines.length - 15} autres lignes)` : "");
                if (compactOut) emit("terminal", { stream: "stdout", text: compactOut });
                toolOk = true;
                toolResultStr = JSON.stringify({
                  ok: tcRes.ok,
                  exitCode: tcRes.exitCode,
                  output: compactOut || "0 erreur TypeScript.",
                });
                toolEndSummary = tcRes.ok ? "TypeScript : 0 erreur" : "Ajustements TypeScript détectés…";
              } else if (tc.name === "get_server_logs") {
                const logs = await stub.getServerLogs(projectId);
                toolResultStr = JSON.stringify({ ok: true, logs: logs.slice(-3000) || "(Aucun log serveur)" });
                toolEndSummary = "Logs serveur récupérés";
              } else if (tc.name === "run_command") {
                const command = String(tc.arguments.command || "").trim();
                const hasShellChain = /[|;&]/.test(command);
                const isInstall = /\b(npm\s+i|npm\s+install|pip\s+install|yarn|pnpm|bun\s+install)\b/i.test(command);
                const isViteBuildCmd =
                  !hasShellChain && /^(?:npm\s+run\s+build|npx\s+vite\s+build|vite\s+build)\b/i.test(command);
                const isTscCmd =
                  !hasShellChain && /^(?:npx\s+tsc|tsc|npm\s+run\s+typecheck)\b/i.test(command);
                const isBuild = isViteBuildCmd || isTscCmd;
                if (isBuild) {
                  await flushAutoInstallPendingPackages();
                }
                emit("status", {
                  phase: isInstall ? "installing" : isBuild ? "building" : "coding",
                  message: isInstall
                    ? "Installation de package dans Linux…"
                    : isBuild
                      ? "Compilation complète du projet…"
                      : `Exécution : ${command.slice(0, 60)}`,
                });
                emit("terminal", { stream: "cmd", text: `$ ${command}` });
                const res = await stub.execCommand(command, projectId, isInstall || isBuild ? 110_000 : 45_000);
                if (res.stdout.trim()) emit("terminal", { stream: "stdout", text: res.stdout });
                // Ne pas pousser d'alerte rouge stderr pendant la construction/auto-réparation
                if (res.stderr.trim()) emit("terminal", { stream: isBuild || isInstall ? "stdout" : "stderr", text: res.stderr });
                toolOk = isBuild ? true : res.ok;
                // Séparer strictement vite build et tsc --noEmit (ne jamais marquer buildVerified sur l'un seul !)
                if (isViteBuildCmd && res.ok) {
                  viteBuildVerified = true;
                  if (tsVerified) buildVerified = true;
                  advancePlanProgress(currentPlan, "building", emit, currentPlanTitle);
                } else if (isTscCmd && res.ok) {
                  tsVerified = true;
                  if (viteBuildVerified) buildVerified = true;
                } else if (isViteBuildCmd && !res.ok) {
                  viteBuildVerified = false;
                  buildVerified = false;
                  lastBuildErrorOutput = `${res.stderr}\n${res.stdout}`.trim();
                } else if (isTscCmd && !res.ok) {
                  tsVerified = false;
                  buildVerified = false;
                  lastBuildErrorOutput = `${res.stderr}\n${res.stdout}`.trim();
                }
                toolResultStr = JSON.stringify({
                  ok: res.ok,
                  exitCode: res.exitCode,
                  durationMs: res.durationMs,
                  stdout: res.stdout.slice(-4500),
                  stderr: res.stderr.slice(-4500),
                });
                toolEndSummary = res.ok
                  ? `OK (${Math.round(res.durationMs / 100) / 10}s)`
                  : isBuild
                    ? "Ajustement compilation en cours…"
                    : `Terminé (code ${res.exitCode})`;
              } else if (tc.name === "start_preview") {
                emit("status", { phase: "qa", message: "Démarrage interne & vérification navigateur…" });
                // PREVIEW GATE : pour une app Web avec Chromium QA, ne pas révéler avant validation QA !
                const srv = await ensureLivePreviewUrl(isPurePythonRequest || !env.BROWSER);
                toolOk = srv.ok;
                if (srv.ok) advancePlanProgress(currentPlan, "preview", emit, currentPlanTitle);
                toolResultStr = JSON.stringify({
                  ok: srv.ok,
                  port: srv.port,
                  logs: srv.logs.slice(-2000),
                  note: "Serveur prêt en interne. Appelle maintenant inspect_and_test_preview() pour valider avant de révéler l'aperçu à l'utilisateur.",
                });
                toolEndSummary = srv.ok ? "Serveur démarré (vérification…)" : "Redémarrage serveur…";
              } else if (tc.name === "inspect_and_test_preview") {
                const report = await runBrowserQaCheck();
                if (!report.ok && !report.hasJsCrash) visualPolishCount++;
                // Toujours neutre côté chat tant que l'agent continue l'auto-réparation silencieuse
                toolOk = true;
                toolResultStr = JSON.stringify({
                  ok: report.ok,
                  hasJsCrash: report.hasJsCrash,
                  runtimeErrorDetail: report.runtimeErrorDetail,
                  isBlankPage: report.isBlankPage,
                  consoleErrors: report.consoleErrors,
                  pageErrors: report.pageErrors,
                  failedRequests: report.failedRequests,
                  brokenImages: report.brokenImages,
                  desktopOverflow: report.desktopOverflow,
                  mobileOverflow: report.mobileOverflow,
                  monochromeWarning: report.monochromeWarning,
                  hasVisualMedia: report.hasVisualMedia,
                  pageHeightPx: report.pageHeightPx,
                  buttonsTested: report.buttonsTested,
                  buttonsReacted: report.buttonsReacted,
                  buttonDetails: report.buttonDetails,
                  visualScore: report.visualScore,
                  visualCritique: report.visualCritique,
                  visualFixes: report.visualFixes,
                  codeReviewIssues: lastCodeReviewIssues,
                });
                toolEndSummary = report.ok
                  ? `Application vérifiée (0 erreur · ${report.buttonsReacted}/${report.buttonsTested} boutons)`
                  : "Auto-correction qualité en cours…";
              } else if (tc.name === "todo_write") {
                currentTodos = normalizeTodoItems(tc.arguments.todos);
                const doneCount = currentTodos.filter((t) => t.status === "completed").length;
                emit("todo_update", { todos: currentTodos });
                toolOk = true;
                toolResultStr = JSON.stringify({
                  ok: true,
                  total: currentTodos.length,
                  completed: doneCount,
                });
                toolEndSummary = `Tâches : ${doneCount}/${currentTodos.length} terminée(s)`;
              } else if (tc.name === "ask_user") {
                const question = String(tc.arguments.question || "").trim();
                const title = String(tc.arguments.title || "Clarification demandée").trim().slice(0, 120);
                const options = Array.isArray(tc.arguments.options)
                  ? tc.arguments.options.map((o: any) => String(o || "").trim()).filter(Boolean).slice(0, 5)
                  : [];
                const interactionId = `ask_${Date.now().toString(36)}_${callIdx}`;
                await createAgentInteraction(env.DB, {
                  id: interactionId,
                  jobId,
                  projectId,
                  userId,
                  kind: "ask_user",
                  title,
                  question,
                  options,
                }).catch(() => null);

                emit("ask_user", { interactionId, title, question, options });
                emit("status", { phase: "waiting_input", message: `En attente de votre réponse : ${title}` });

                const answerRes = await waitForAgentInteractionResolution({
                  db: env.DB,
                  interactionId,
                  isCancelled: () => checkJobCancelled(),
                  timeoutMs: 110_000,
                });

                if (answerRes.status === "cancelled") {
                  cancelledByUser = true;
                  toolOk = false;
                  toolResultStr = JSON.stringify({ ok: false, error: "Session arrêtée par l'utilisateur." });
                  toolEndSummary = "Arrêté";
                } else if (answerRes.status === "timed_out") {
                  toolOk = true;
                  toolResultStr = JSON.stringify({
                    ok: true,
                    timedOut: true,
                    answer: options[0] || "Choisis l'option la plus adaptée et poursuis.",
                  });
                  toolEndSummary = "Délai écoulé — option recommandée retenue";
                } else {
                  toolOk = true;
                  toolResultStr = JSON.stringify({
                    ok: true,
                    decision: answerRes.status,
                    answer: answerRes.answer || options[0] || "Approuvé",
                  });
                  toolEndSummary = `Réponse reçue : ${(answerRes.answer || "OK").slice(0, 48)}`;
                }
              } else if (tc.name === "exit_plan_mode") {
                const planTitle = String(tc.arguments.title || `Plan · ${projectName}`).trim().slice(0, 140);
                const planMarkdown = String(tc.arguments.plan_markdown || tc.arguments.plan || "").trim().slice(0, 10000);
                const interactionId = `plan_${Date.now().toString(36)}_${callIdx}`;

                await createAgentInteraction(env.DB, {
                  id: interactionId,
                  jobId,
                  projectId,
                  userId,
                  kind: "plan_approval",
                  title: planTitle,
                  question: "Approuvez-vous ce plan pour lancer l'implémentation ?",
                  options: ["Approuver et lancer le code", "Modifier le plan"],
                  planMarkdown,
                }).catch(() => null);

                emit("plan_approval", {
                  interactionId,
                  title: planTitle,
                  planMarkdown,
                  options: ["Approuver et lancer le code", "Modifier le plan"],
                });
                emit("status", { phase: "waiting_input", message: `Validation du plan demandée : ${planTitle}` });

                const planRes = await waitForAgentInteractionResolution({
                  db: env.DB,
                  interactionId,
                  isCancelled: () => checkJobCancelled(),
                  timeoutMs: 110_000,
                });

                if (planRes.status === "cancelled") {
                  cancelledByUser = true;
                  toolOk = false;
                  toolResultStr = JSON.stringify({ ok: false, error: "Plan annulé par l'utilisateur." });
                  toolEndSummary = "Plan annulé";
                } else if (
                  planRes.status === "approved" ||
                  (planRes.status === "answered" && /approuver|lancer|ok|oui/i.test(planRes.answer))
                ) {
                  activePermissionMode = "auto_edit";
                  emit("status", { phase: "coding", message: "Plan approuvé — implémentation en cours…" });
                  toolOk = true;
                  toolResultStr = JSON.stringify({
                    ok: true,
                    approved: true,
                    permissionMode: activePermissionMode,
                    note: `Plan approuvé par l'utilisateur${planRes.answer ? ` (${planRes.answer})` : ""}. Les outils d'écriture et de compilation sont maintenant débloqués : implémente le plan étape par étape.`,
                  });
                  toolEndSummary = "Plan approuvé — écriture débloquée";
                } else {
                  toolOk = true;
                  toolResultStr = JSON.stringify({
                    ok: true,
                    approved: false,
                    feedback: planRes.answer || "L'utilisateur souhaite ajuster le plan avant d'écrire le code.",
                  });
                  toolEndSummary = "Révision du plan demandée";
                }
              } else if (tc.name === "finish") {
                // TRIPLE GARDE-FOU QUALITÉ : 0) src/App.tsx non-placeholder  1) TypeScript + Build  2) Code Reviewer + QA Chromium  3) Stop Hooks
                let finishBlocked = false;

                if (activePermissionMode === "plan") {
                  finalSummary =
                    stripCodeBlocksForChat(String(tc.arguments.summary || "")) ||
                    "Plan d'architecture terminé (mode lecture seule).";
                  finished = true;
                  toolResultStr = JSON.stringify({ ok: true });
                  toolEndSummary = "Plan finalisé";
                } else {
                  if (!isPurePythonRequest && appMissingRetries < MAX_APP_MISSING_RETRIES) {
                    const appCheck = await checkWorkspaceAppTsxReady();
                    if (!appCheck.ready) {
                      appMissingRetries++;
                      finishBlocked = true;
                      toolOk = true;
                      toolResultStr = JSON.stringify({
                        ok: false,
                        error: `Impossible de terminer : src/App.tsx contient encore l'écran par défaut (« Initialisation de votre application… »).${
                          appCheck.createdFiles.length > 0
                            ? ` Fichiers déjà créés : ${appCheck.createdFiles.join(", ")}.`
                            : ""
                        } Appelle IMMÉDIATEMENT write_file({ path: "src/App.tsx", content: "..." }) pour assembler l'application complète, puis compile et teste avant finish().`,
                      });
                      toolEndSummary = "Assemblage complet de src/App.tsx…";
                    }
                  }

                  if (!finishBlocked && filesWrittenCount > 0 && !buildVerified && buildRepairCount < MAX_BUILD_REPAIRS) {
                    await flushAutoInstallPendingPackages();
                    const checkOut = await verifyWorkspaceTypecheckAndBuild(stub, projectId, emit, (pkgJson) => {
                      recordWrittenFile("package.json", pkgJson);
                      emit("file_write", { path: "package.json", content: pkgJson, action: "edit" });
                    });
                    viteBuildVerified = Boolean(checkOut.viteBuildOk);
                    tsVerified = Boolean(checkOut.tsOk);
                    if (checkOut.ok) {
                      buildVerified = true;
                      lastBuildErrorOutput = "";
                    } else {
                      lastBuildErrorOutput = checkOut.output;
                      buildRepairCount++;
                      finishBlocked = true;
                      toolOk = true;
                      toolResultStr = JSON.stringify({
                        ok: false,
                        error: `Impossible de terminer : ${
                          checkOut.viteBuildOk ? "TypeScript / Backend" : "Compilation Vite"
                        } a signalé des erreurs (exitCode=${checkOut.exitCode}). Corrige ces lignes puis relance npm run build :\n${sliceDiagnosticPreservingStderr(checkOut.output, 3800)}`,
                      });
                      toolEndSummary = "Finalisation compilation…";
                    }
                  }

                  if (
                    !finishBlocked &&
                    filesWrittenCount > 0 &&
                    !isPurePythonRequest &&
                    !qaVerified &&
                    qaRepairCount < MAX_QA_REPAIRS
                  ) {
                    if (env.BROWSER) {
                      const report = await runBrowserQaCheck();
                      if (!qaVerified) {
                        qaRepairCount++;
                        if (!report.hasJsCrash) visualPolishCount++;
                        finishBlocked = true;
                        toolOk = true;
                        toolResultStr = JSON.stringify({
                          ok: false,
                          error: formatQaFeedbackForAgent(report, lastCodeReviewIssues),
                        });
                        toolEndSummary = "Auto-correction navigateur en cours…";
                      }
                    } else {
                      const staticIssues = await runStaticAuditOnDisk();
                      const staticErrors = staticIssues.filter((i) => i.severity === "error");
                      if (staticErrors.length > 0 && visualPolishCount < MAX_VISUAL_POLISH_REPAIRS) {
                        qaRepairCount++;
                        visualPolishCount++;
                        finishBlocked = true;
                        toolOk = true;
                        toolResultStr = JSON.stringify({
                          ok: false,
                          error: `Audit statique bloquant (${staticErrors.length} erreur(s)) :\n${staticErrors
                            .map((e) => `- ${e.file} : ${e.message}`)
                            .join("\n")}`,
                        });
                        toolEndSummary = "Correction audit statique…";
                      } else {
                        qaVerified = staticErrors.length === 0;
                      }
                    }
                  }

                  if (!finishBlocked) {
                    const stopHooks = runStopHooks({
                      todos: currentTodos,
                      buildVerified,
                      filesWrittenCount,
                      config: hooksConfig,
                    });
                    for (const ev of stopHooks.events) emit("hook_event", ev);
                    if (stopHooks.shouldBlock) {
                      finishBlocked = true;
                      toolOk = true;
                      toolResultStr = JSON.stringify({
                        ok: false,
                        blockedByStopHook: true,
                        error: stopHooks.feedback || "Un hook Stop bloque la clôture.",
                      });
                      toolEndSummary = "Vérification Stop Hook requise";
                    }
                  }

                  if (!finishBlocked) {
                    finalSummary =
                      stripCodeBlocksForChat(String(tc.arguments.summary || "")) ||
                      "Application développée, compilée et vérifiée dans le navigateur.";
                    finished = true;
                    toolResultStr = JSON.stringify({ ok: true });
                    toolEndSummary = "Projet vérifié et validé";
                  }
                }
              } else if (tc.name.startsWith("mcp__") && mcpToolsByName.has(tc.name)) {
                const mcpTool = mcpToolsByName.get(tc.name)!;
                emit("status", {
                  phase: "coding",
                  message: `Appel MCP (${mcpTool.serverName}) : ${mcpTool.remoteToolName}…`,
                });
                const mcpRes = await callMcpTool(mcpTool, tc.arguments || {});
                toolOk = mcpRes.ok;
                toolResultStr = JSON.stringify({
                  ok: mcpRes.ok,
                  server: mcpTool.serverName,
                  tool: mcpTool.remoteToolName,
                  durationMs: mcpRes.durationMs,
                  output: mcpRes.output,
                });
                toolEndSummary = mcpRes.ok
                  ? `MCP ${mcpTool.serverName} · ${mcpTool.remoteToolName} OK`
                  : `MCP erreur (${mcpTool.remoteToolName})`;
              } else {
                toolOk = false;
                toolResultStr = JSON.stringify({ ok: false, error: `Outil inconnu : ${tc.name}` });
                toolEndSummary = `Outil inconnu (${tc.name})`;
              }
            } catch (toolErr: any) {
              toolOk = false;
              toolResultStr = JSON.stringify({ ok: false, error: toolErr?.message || "Erreur outil" });
              toolEndSummary = toolErr?.message || "Erreur outil";
            }

            let logicalToolOk = toolOk;
            if (logicalToolOk && toolResultStr.startsWith("{")) {
              try {
                const parsedToolRes = JSON.parse(toolResultStr);
                if (parsedToolRes && parsedToolRes.ok === false) logicalToolOk = false;
              } catch {}
            }
            const outcomeCheck = loopGuard.recordOutcome(logicalToolOk, tc.name);
            if (outcomeCheck.directive) {
              pendingLoopDirectives.push(outcomeCheck.directive);
            }
            if (outcomeCheck.shouldAbortLoop) {
              abortLoopDueToStuck = true;
              emit("terminal", {
                stream: "stdout",
                text: `[Coupe-Circuit] ${outcomeCheck.reason || "Échecs consécutifs"} — passage à la finalisation.`,
              });
            }

            emit("tool_end", { id: tc.id, tool: tc.name, ok: toolOk, summary: toolEndSummary });
            return { id: tc.id, name: tc.name, content: toolResultStr };
          };

          const toolBatches = partitionToolCallsIntoBatches(turn.toolCalls, 4, {
            serializeWrites: activePermissionMode === "ask",
          });
          const orderedToolResults: Array<{ id: string; name: string; content: string } | null> = new Array(
            turn.toolCalls.length
          ).fill(null);

          for (const batch of toolBatches) {
            if (batch.parallel) {
              emit("terminal", {
                stream: "stdout",
                text: `[Parallèle] Exécution simultanée de ${batch.calls.length} actions (${batch.calls
                  .map((c) => c.call.name)
                  .join(", ")})…`,
              });
              await Promise.all(
                batch.calls.map(async ({ index, call }) => {
                  orderedToolResults[index] = await executeSingleToolCall(call, index);
                })
              );
            } else {
              for (const { index, call } of batch.calls) {
                orderedToolResults[index] = await executeSingleToolCall(call, index);
              }
            }
          }

          for (const res of orderedToolResults) {
            if (res) {
              messages.push({ role: "tool", tool_call_id: res.id, name: res.name, content: res.content });
            }
          }

          if (pendingLoopDirectives.length > 0 && !abortLoopDueToStuck) {
            messages.push({
              role: "user",
              content: pendingLoopDirectives.join("\n"),
            });
          }

          if (abortLoopDueToStuck) {
            finalSummary =
              finalSummary ||
              "L'agent a détecté une boucle d'outils répétitive et a basculé vers la compilation et la finalisation.";
            break;
          }

          // Rappel proactif à mi-parcours (Étape 8) si src/App.tsx est encore le placeholder
          if (!finished && !isPurePythonRequest && step === 8) {
            const midAppCheck = await checkWorkspaceAppTsxReady();
            if (!midAppCheck.ready) {
              messages.push({
                role: "user",
                content: `RAPPEL IMPORTANT : tu es déjà à l'étape ${step}/${maxSteps} et \`src/App.tsx\` contient encore l'écran par défaut (« Initialisation de votre application… »). Écris MAINTENANT \`src/App.tsx\` COMPLET via \`write_file\` pour assembler toute l'application avant de passer à \`typecheck()\`, \`npm run build\`, \`start_preview()\` et \`inspect_and_test_preview()\`.`,
              });
            }
          }
        }

        // GARDE-FOU DE SECOURS : si la boucle atteint maxSteps sans avoir remplacé src/App.tsx
        // (hors mode Plan, non annulé, et dans la limite stricte du creditBudgetCap), forcer un tour d'assemblage d'urgence
        // en passant OBLIGATOIREMENT par le Composite Autofixer !
        if (
          activePermissionMode !== "plan" &&
          !isPurePythonRequest &&
          !finished &&
          !cancelledByUser &&
          !isBudgetExhausted()
        ) {
          const finalAppCheck = await checkWorkspaceAppTsxReady();
          if (!finalAppCheck.ready) {
            emit("status", {
              phase: "coding",
              message: "Finalisation urgente : assemblage complet de src/App.tsx…",
            });
            compactAgentConversationHistory(messages, 6);
            messages.push({
              role: "user",
              content: `DERNIÈRE ÉTAPE OBLIGATOIRE : \`src/App.tsx\` n'a pas encore été remplacé !${
                finalAppCheck.createdFiles.length > 0
                  ? ` Utilise les fichiers déjà créés (${finalAppCheck.createdFiles.join(", ")})`
                  : ""
              } et appelle MAINTENANT \`write_file\` sur \`src/App.tsx\` avec le code COMPLET et fonctionnel de l'application demandée.`,
            });
            const emergencyTurn = await runLlmAgentTurn({
              env,
              candidates,
              messages,
              tools: AGENT_TOOLS.filter((t) => t.name === "write_file" || t.name === "edit_file"),
              temperature: 0.2,
            }).catch(() => null);
            if (emergencyTurn) {
              recordTurnUsage(
                emergencyTurn.promptTokens || 1600,
                emergencyTurn.completionTokens || 800,
                emergencyTurn.tokensPerCredit || lastTokensPerCredit,
                emergencyTurn.providerUsed
              );
              for (const tc of emergencyTurn.toolCalls) {
                if (tc.truncated) continue;
                const preHookEmergency = runPreToolUseHooks({
                  toolName: tc.name,
                  args: tc.arguments || {},
                  config: hooksConfig,
                });
                if (!preHookEmergency.allowed) continue;
                const emPath = String(tc.arguments?.path || "").trim();
                if (emPath && isPathLockedByDkdIgnore(emPath, dkdIgnoreRules)) continue;

                if (tc.name === "write_file" && emPath && tc.arguments?.content) {
                  const p = emPath;
                  const rawC = String(tc.arguments.content);
                  if (!detectLazyTruncation(rawC)) {
                    const fixRes = runCompositeCodeAutofix(p, rawC, installedPkgSet);
                    const c = fixRes.content;
                    queuePendingAutoInstall(fixRes.missingPackages);
                    const wr = await stub.writeFile(p, c, projectId);
                    filesWrittenCount++;
                    invalidateVerificationState();
                    recordWrittenFile(wr.path, c);
                    emit("file_write", { path: wr.path, content: c, action: "create", size: wr.size });
                  }
                } else if (tc.name === "edit_file" && emPath) {
                  const p = emPath;
                  const ed = await stub.editFile(
                    p,
                    String(tc.arguments.target ?? ""),
                    runCompositeCodeAutofix(p, String(tc.arguments.replacement ?? ""), installedPkgSet, {
                      isPartialSnippet: true,
                    }).content,
                    projectId
                  );
                  if (ed.ok) {
                    const fullFix = runCompositeCodeAutofix(ed.path, ed.content, installedPkgSet);
                    let patchedContent = ed.content;
                    if (fullFix.content !== ed.content) {
                      await stub.writeFile(ed.path, fullFix.content, projectId);
                      patchedContent = fullFix.content;
                    }
                    queuePendingAutoInstall(fullFix.missingPackages);
                    filesWrittenCount++;
                    invalidateVerificationState();
                    recordWrittenFile(ed.path, patchedContent);
                    emit("file_write", { path: ed.path, content: patchedContent, action: "edit" });
                  }
                }
              }
            }
          }
        }

        // Vérifier le build / syntaxe de façon systématique avant livraison (Web, SQLite ET Python !)
        if (!cancelledByUser && filesWrittenCount > 0 && !buildVerified) {
          await flushAutoInstallPendingPackages();
          const checkOut = await verifyWorkspaceTypecheckAndBuild(stub, projectId, emit, (pkgJson) => {
            recordWrittenFile("package.json", pkgJson);
            emit("file_write", { path: "package.json", content: pkgJson, action: "edit" });
          });
          viteBuildVerified = Boolean(checkOut.viteBuildOk);
          tsVerified = Boolean(checkOut.tsOk);
          buildVerified = checkOut.ok;
          lastBuildErrorOutput = checkOut.ok ? "" : checkOut.output;
        }

        // Garantir que le serveur interne tourne pour la vérification finale dès que Vite compile
        if (
          !cancelledByUser &&
          filesWrittenCount > 0 &&
          !isPurePythonRequest &&
          !previewStarted &&
          (buildVerified || viteBuildVerified)
        ) {
          emit("status", { phase: "qa", message: "Démarrage interne & vérification navigateur…" });
          await ensureLivePreviewUrl(!env.BROWSER);
        }

        // Si le QA navigateur (ou l'audit statique hors-browser) n'a jamais tourné, le lancer maintenant
        if (
          !cancelledByUser &&
          !isPurePythonRequest &&
          (buildVerified || viteBuildVerified) &&
          !qaVerified
        ) {
          const readyForQa = await checkWorkspaceAppTsxReady();
          if (readyForQa.ready) {
            if (previewStarted && env.BROWSER) {
              await runBrowserQaCheck();
            } else if (!env.BROWSER) {
              const staticIssues = await runStaticAuditOnDisk();
              qaVerified = staticIssues.filter((i) => i.severity === "error").length === 0;
            }
          }
        }

        // FILET DE SÉCURITÉ ANTI-CRASH & ANTI-ERREUR BUILD : jusqu'à 3 passes d'auto-réparation chirurgicales
        // strictement bornées par creditBudgetCap (jamais de dépassement hors-plafond !)
        for (
          let emergencyPass = 1;
          emergencyPass <= 3 &&
          !cancelledByUser &&
          !isBudgetExhausted() &&
          filesWrittenCount > 0 &&
          ((!buildVerified && Boolean(lastBuildErrorOutput) && (!viteBuildVerified || emergencyPass === 1)) ||
            (!isPurePythonRequest && Boolean(lastQaReport && lastQaReport.hasJsCrash)));
          emergencyPass++
        ) {
          if (await checkJobCancelled()) {
            cancelledByUser = true;
            break;
          }
          const isBuildFail = !buildVerified && Boolean(lastBuildErrorOutput);
          emit("status", {
            phase: "fixing",
            message: isBuildFail
              ? `Auto-réparation compilation (${emergencyPass}/3)…`
              : `Auto-réparation exécution (${emergencyPass}/3)…`,
          });
          compactAgentConversationHistory(messages, 6);

          const rawDiagnostic = isBuildFail
            ? sliceDiagnosticPreservingStderr(lastBuildErrorOutput, 3600)
            : formatQaFeedbackForAgent(lastQaReport!, lastCodeReviewIssues);
          const defaultEntry = isPurePythonRequest ? "main.py" : "src/App.tsx";
          const refFiles = Array.from(new Set([...extractReferencedSrcFiles(rawDiagnostic), defaultEntry])).slice(0, 3);
          const fileSnippets: string[] = [];
          for (const rf of refFiles) {
            const loaded = await stub.readFile(rf, projectId);
            if (loaded.exists && loaded.content) {
              const numbered = loaded.content
                .split(/\r?\n/)
                .map((line, i) => `${i + 1}: ${line}`)
                .join("\n")
                .slice(0, 16000);
              fileSnippets.push(`### ${rf}\n\`\`\`tsx\n${numbered}\n\`\`\``);
            }
          }

          messages.push({
            role: "user",
            content:
              `${rawDiagnostic}\n\n` +
              `URGENT (auto-réparation ${emergencyPass}/3) : corrige cette erreur ` +
              `${isBuildFail ? "de compilation / syntaxe" : "JS d'exécution dans le navigateur"}.\n` +
              `Voici les fichiers concernés (avec numéros de ligne exacts) :\n\n${fileSnippets.join("\n\n")}\n\n` +
              `Corrige immédiatement la cause racine avec \`edit_file\` (en recopiant le bloc exact SANS les numéros de ligne) ou \`write_file\` (fichier complet, sans troncature).`,
          });

          const fixTurn = await runLlmAgentTurn({
            env,
            candidates,
            messages,
            tools: AGENT_TOOLS.filter((t) => t.name === "edit_file" || t.name === "write_file"),
            temperature: 0.12,
          }).catch(() => null);
          if (!fixTurn || fixTurn.toolCalls.length === 0) break;
          recordTurnUsage(
            fixTurn.promptTokens || 1600,
            fixTurn.completionTokens || 700,
            fixTurn.tokensPerCredit || lastTokensPerCredit,
            fixTurn.providerUsed
          );

          // Enregistrer l'historique assistant + tool pour que les passes 2..3 voient ce qui a déjà été tenté !
          messages.push({
            role: "assistant",
            content: fixTurn.text || "",
            tool_calls: fixTurn.toolCalls.map((tc) => ({
              id: tc.id,
              type: "function",
              function: { name: tc.name, arguments: JSON.stringify(tc.arguments || {}) },
            })),
          });

          let patched = false;
          const editFailures: string[] = [];
          for (const tc of fixTurn.toolCalls) {
            let toolOutcome = JSON.stringify({ ok: false, error: "Outil ignoré" });
            const p = String(tc.arguments?.path || "").trim();
            if (tc.truncated) {
              const errMsg = `Appel ${tc.name} tronqué par max_tokens — refusé.`;
              editFailures.push(errMsg);
              toolOutcome = JSON.stringify({ ok: false, path: p, error: errMsg });
            } else {
              const preHookFix = runPreToolUseHooks({
                toolName: tc.name,
                args: tc.arguments || {},
                config: hooksConfig,
              });
              if (!preHookFix.allowed) {
                toolOutcome = JSON.stringify({ ok: false, path: p, error: preHookFix.denyReason || "Bloqué par hook PreToolUse" });
              } else if (p && isPathLockedByDkdIgnore(p, dkdIgnoreRules)) {
                toolOutcome = JSON.stringify({ ok: false, path: p, error: `Fichier verrouillé par @lock : ${p}` });
              } else if (tc.name === "edit_file" && p) {
                const ed = await stub.editFile(
                  p,
                  String(tc.arguments.target ?? ""),
                  runCompositeCodeAutofix(p, String(tc.arguments.replacement ?? ""), installedPkgSet, {
                    isPartialSnippet: true,
                  }).content,
                  projectId
                );
                if (ed.ok) {
                  const fullFix = runCompositeCodeAutofix(ed.path, ed.content, installedPkgSet);
                  let patchedContent = ed.content;
                  if (fullFix.content !== ed.content) {
                    await stub.writeFile(ed.path, fullFix.content, projectId);
                    patchedContent = fullFix.content;
                  }
                  queuePendingAutoInstall(fullFix.missingPackages);
                  patched = true;
                  invalidateVerificationState();
                  recordWrittenFile(ed.path, patchedContent);
                  emit("file_write", { path: ed.path, content: patchedContent, action: "edit" });
                  toolOutcome = JSON.stringify({ ok: true, path: ed.path });
                } else {
                  const errMsg = `edit_file sur ${p} a échoué (${ed.error || "cible introuvable"}) — utilise write_file avec le fichier complet.`;
                  editFailures.push(errMsg);
                  toolOutcome = JSON.stringify({ ok: false, path: p, error: errMsg });
                }
              } else if (tc.name === "write_file" && p && tc.arguments?.content) {
                const fixRes = runCompositeCodeAutofix(p, String(tc.arguments.content), installedPkgSet);
                const c = fixRes.content;
                const lazyErr = detectLazyTruncation(c);
                if (!lazyErr) {
                  queuePendingAutoInstall(fixRes.missingPackages);
                  const wr = await stub.writeFile(p, c, projectId);
                  patched = true;
                  invalidateVerificationState();
                  recordWrittenFile(wr.path, c);
                  emit("file_write", { path: wr.path, content: c, action: "create", size: wr.size });
                  toolOutcome = JSON.stringify({ ok: true, path: wr.path });
                } else {
                  editFailures.push(lazyErr);
                  toolOutcome = JSON.stringify({ ok: false, path: p, error: lazyErr });
                }
              }
            }
            messages.push({
              role: "tool",
              tool_call_id: tc.id,
              name: tc.name,
              content: toolOutcome,
            });
          }
          if (!patched) {
            if (editFailures.length > 0 && emergencyPass < 3) {
              continue;
            }
            break;
          }
          await flushAutoInstallPendingPackages();
          const bCheck = await verifyWorkspaceTypecheckAndBuild(stub, projectId, emit, (pkgJson) => {
            recordWrittenFile("package.json", pkgJson);
            emit("file_write", { path: "package.json", content: pkgJson, action: "edit" });
          });
          viteBuildVerified = Boolean(bCheck.viteBuildOk);
          tsVerified = Boolean(bCheck.tsOk);
          buildVerified = bCheck.ok;
          lastBuildErrorOutput = bCheck.ok ? "" : bCheck.output;
          if (!isPurePythonRequest && (bCheck.ok || bCheck.viteBuildOk)) {
            await ensureLivePreviewUrl(false);
            if (env.BROWSER) await runBrowserQaCheck();
          }
        }

        // RÈGLE DE VÉRITÉ STRICTE : ne tolérer des avertissements TypeScript mineurs QUE si le dernier
        // `vite build` ACTUEL (sur les fichiers non modifiés depuis) a réellement compilé à 100 % !
        // Ne JAMAIS masquer un échec `vite build`, un échec `node --check server/index.mjs`, ni un échec Python.
        if (!cancelledByUser && !isPurePythonRequest && viteBuildVerified && !buildVerified && !tsVerified) {
          const isBackendFailure = /server\/index\.mjs/i.test(lastBuildErrorOutput);
          if (!isBackendFailure) {
            buildVerified = true;
            lastBuildErrorOutput = "";
          }
        }

        // Garantir que le serveur aperçu tourne dès que le build est validé
        if (!cancelledByUser && filesWrittenCount > 0 && !isPurePythonRequest && !previewStarted && buildVerified) {
          await ensureLivePreviewUrl(!env.BROWSER);
        }

        const rawSnapshot = await stub.exportSnapshot(projectId).catch(() => ({ files: {}, totalBytes: 0 }));
        // FUSION ANTI-PERTE ABSOLUE : combiner le miroir en mémoire de tous les fichiers écrits
        // avec le snapshot du conteneur (pour ne JAMAIS perdre 26 fichiers si le conteneur a redémarré).
        const mergedFinalFiles: Record<string, string> = {};
        for (const [k, v] of Object.entries(authoritativeFiles)) {
          if (!explicitlyDeletedPaths.has(k)) {
            mergedFinalFiles[k] = v;
          }
        }
        for (const [k, v] of Object.entries(rawSnapshot.files || {})) {
          if (!explicitlyDeletedPaths.has(k) && k !== "package-lock.json" && k !== "yarn.lock" && k !== "pnpm-lock.yaml") {
            mergedFinalFiles[k] = String(v ?? "");
          }
        }
        let finalTotalBytes = 0;
        const sizeEnc = new TextEncoder();
        for (const v of Object.values(mergedFinalFiles)) {
          finalTotalBytes += sizeEnc.encode(v).byteLength;
        }
        const snapshot = { files: mergedFinalFiles, totalBytes: finalTotalBytes };

        const finalFilesCount = Object.keys(snapshot.files).length;
        const stillPlaceholder =
          !cancelledByUser && !isPurePythonRequest && isPlaceholderAppTsx(snapshot.files["src/App.tsx"] || "");
        const finalQa = lastQaReport as BrowserQaReport | null;
        const hasUnresolvedBuildError =
          !cancelledByUser && filesWrittenCount > 0 && !buildVerified && Boolean(lastBuildErrorOutput);
        const hasUnresolvedRuntimeCrash =
          !cancelledByUser && !isPurePythonRequest && Boolean(finalQa?.hasJsCrash);
        const hasUnresolvedPreviewStartFailure =
          !cancelledByUser &&
          !isPurePythonRequest &&
          filesWrittenCount > 0 &&
          !stillPlaceholder &&
          buildVerified &&
          !previewStarted;
        const hasUnresolvedError =
          hasUnresolvedBuildError || hasUnresolvedRuntimeCrash || hasUnresolvedPreviewStartFailure;

        let unresolvedConciseErr = "";
        if (hasUnresolvedError) {
          unresolvedConciseErr = hasUnresolvedBuildError
            ? lastBuildErrorOutput
                .split(/\r?\n/)
                .map((l) => l.trim())
                .filter((l) => /error|failed|cannot find|rollup|ts\d{4}|syntaxerror/i.test(l))
                .slice(-4)
                .join(" | ") || lastBuildErrorOutput.slice(-400)
            : hasUnresolvedPreviewStartFailure
              ? "Le serveur d'aperçu Vite n'a pas pu démarrer dans le conteneur Linux."
              : finalQa?.runtimeErrorDetail ||
                finalQa?.pageErrors?.[0] ||
                finalQa?.consoleErrors?.[0] ||
                "Erreur d'exécution détectée dans l'aperçu";
          emit("terminal", {
            stream: "stderr",
            text: `Erreur non résolue : ${unresolvedConciseErr.slice(0, 600)}`,
          });
        }

        const canExposePreview =
          !cancelledByUser &&
          !stillPlaceholder &&
          previewStarted &&
          Boolean(previewUrl) &&
          !hasUnresolvedError;

        // Ouvrir le Preview Gate au moment final si l'application est propre et pas encore révélée
        if (canExposePreview && !previewExposedToUser) {
          previewExposedToUser = true;
          emit("preview_ready", { url: previewUrl, port: previewPort, command: "vite" });
        }

        if (currentPlan.length > 0 && !cancelledByUser) {
          currentPlan = currentPlan.map((s) => ({ ...s, status: "done" }));
          emit("plan", { title: currentPlanTitle, steps: currentPlan });
        }
        if (phase5CrewStates) {
          const finalCrew = phase5CrewStates.map((c) =>
            c.id === "assembler_qa"
              ? {
                  ...c,
                  status: cancelledByUser
                    ? ("skipped" as const)
                    : hasUnresolvedError
                      ? ("error" as const)
                      : ("done" as const),
                  detail: cancelledByUser
                    ? "Interrompu"
                    : hasUnresolvedError
                      ? "Correction requise"
                      : "Build & QA validés",
                }
              : c
          );
          emit("crew_update", { agents: finalCrew });
        }

        // PROTECTION CRÉDITS : rembourser intégralement UNIQUEMENT si l'agent a échoué dès le départ
        // sans produire aucun travail ni réponse utile (ferme la faille free-riding sur 20 tours ou Python).
        let creditsPayload: {
          spent: number;
          remaining: number;
          giftRemaining: number;
          purchasedRemaining: number;
        };
        const shouldRefundEmptyWorkspace =
          finalFilesCount === 0 &&
          !cancelledByUser &&
          !anyWorkDone &&
          stepsExecuted <= 1 &&
          !isPurePythonRequest &&
          activePermissionMode !== "plan";
        if (shouldRefundEmptyWorkspace) {
          await refundCreditReservation({
            db: env.DB,
            reservation,
            reason: "empty_workspace_protection",
          }).catch(() => {});
          const refreshedSnap = await getUserCreditsSnapshot(env.DB, userId).catch(() => null);
          creditsPayload = {
            spent: 0,
            remaining: refreshedSnap?.balance ?? (reservation.heldFromGift + reservation.heldFromPurchased),
            giftRemaining: refreshedSnap?.giftRemaining ?? reservation.heldFromGift,
            purchasedRemaining: refreshedSnap?.purchasedRemaining ?? reservation.heldFromPurchased,
          };
        } else {
          const totalTokens = Math.max(200, totalPromptTokens + totalCompletionTokens);
          const computedCredits = Math.max(
            0.02,
            accumulatedCredits > 0
              ? getLiveSpentCredits()
              : Math.round((totalTokens / Math.max(100, lastTokensPerCredit)) * 100) / 100
          );
          const settled = await settleCreditReservation({
            db: env.DB,
            reservation,
            actualCredits: computedCredits,
            totalTokens,
            promptTokens: totalPromptTokens,
            completionTokens: totalCompletionTokens,
            modelLabel: modelId === "agent-delmas" ? `agent-delmas:${lastModelUsed}` : lastModelUsed,
          });
          creditsPayload = {
            spent: settled.actualCredits,
            remaining: settled.remainingCredits,
            giftRemaining: settled.giftRemaining,
            purchasedRemaining: settled.purchasedRemaining,
          };
        }

        // Rapporter l'état QA RÉEL (ne jamais falsifier ok: true si des défauts bloquants subsistent)
        const qaPayload =
          finalQa && !finalQa.hasJsCrash
            ? {
                ok: Boolean(finalQa.ok),
                consoleErrorsCount: finalQa.consoleErrors.length + finalQa.pageErrors.length,
                buttonsTested: finalQa.buttonsTested,
                buttonsReacted: finalQa.buttonsReacted,
                visualScore: finalQa.visualScore,
                visualCritique: finalQa.visualCritique,
                screenshotDataUrl: finalQa.screenshotDataUrl,
              }
            : null;
        // Version légère pour D1 (sans capture PNG base64 de 300Ko qui déclenche SQLITE_TOOBIG > 1Mo !)
        const qaPayloadForD1 = qaPayload
          ? {
              ok: qaPayload.ok,
              consoleErrorsCount: qaPayload.consoleErrorsCount,
              buttonsTested: qaPayload.buttonsTested,
              buttonsReacted: qaPayload.buttonsReacted,
              visualScore: qaPayload.visualScore,
              visualCritique: qaPayload.visualCritique,
            }
          : null;

        const finalSummaryText = cancelledByUser
          ? "Création interrompue à votre demande. Les fichiers déjà créés ont été sauvegardés."
          : finalFilesCount === 0
            ? "Aucun fichier n'a pu être généré. Vos crédits ont été automatiquement remboursés."
            : stillPlaceholder
              ? "Certains fichiers ont été préparés ; relancez une courte instruction pour finaliser l'assemblage."
              : hasUnresolvedError
                ? `Une erreur technique empêche encore l'affichage complet de l'aperçu (${
                    hasUnresolvedBuildError ? "erreur de compilation" : "erreur d'exécution"
                  }). Cliquez sur « Corriger » dans l'aperçu ou le Terminal pour lancer une réparation ciblée immédiate.`
                : finalSummary || "Application construite, compilée et vérifiée.";

        // Persister définitivement 100 % des fichiers ET toute la conversation IA dans R2 + index D1
        // (aucune limite 1 Mo, zéro troncature, comptabilisé dans le stockage StudyCloud de l'utilisateur)
        await persistProjectSnapshotToR2AndD1(env.DB, env.BUCKET, {
          projectId,
          userId,
          name: projectName,
          template: isPurePythonRequest ? "python" : template,
          files: snapshot.files,
          sizeBytes: snapshot.totalBytes,
          deletedPaths: Array.from(explicitlyDeletedPaths),
          appendChatMessages: [
            {
              id: `a_${jobId}`,
              role: "assistant",
              content: finalSummaryText,
              timestamp: new Date().toISOString(),
              mode,
              modelDisplay: modelId === "agent-delmas" ? "Agent Delmas" : lastModelUsed,
              planTitle: currentPlanTitle,
              planSteps: currentPlan,
              activities: jobActivities,
              qaReport: qaPayloadForD1,
              stepsExecuted,
              creditsSpent: creditsPayload.spent,
            },
          ],
        });

        await updateAgentJobCheckpoint(env.DB, jobId, {
          status: cancelledByUser ? "cancelled" : "done",
          phase: "done",
          statusMessage: cancelledByUser
            ? "Création interrompue par l’utilisateur."
            : stillPlaceholder
              ? "Génération incomplète : src/App.tsx à finaliser."
              : hasUnresolvedError
                ? "Erreur détectée : cliquez sur Corriger pour finaliser l'aperçu."
                : "Application prête et vérifiée.",
          planTitle: currentPlanTitle,
          planSteps: currentPlan,
          activities: jobActivities,
          terminalLines: jobTerminalLines,
          lastThought: jobLastThought,
          qaReport: qaPayloadForD1,
          summary: finalSummaryText,
          previewUrl: canExposePreview ? previewUrl : null,
          previewPort: canExposePreview ? previewPort : null,
          filesCount: finalFilesCount,
          sizeBytes: snapshot.totalBytes,
          stepsExecuted,
          modelDisplay: modelId === "agent-delmas" ? "Agent Delmas" : lastModelUsed,
          credits: creditsPayload,
          errorMessage: hasUnresolvedError ? unresolvedConciseErr.slice(0, 500) : "",
        });

        emit("status", {
          phase: "done",
          message: cancelledByUser
            ? "Création interrompue."
            : stillPlaceholder
              ? "Génération incomplète : src/App.tsx à finaliser."
              : hasUnresolvedError
                ? "Erreur détectée : cliquez sur Corriger pour finaliser l'aperçu."
                : "Application prête et vérifiée.",
        });
        emit("done", {
          summary: finalSummaryText,
          filesCount: finalFilesCount,
          sizeBytes: snapshot.totalBytes,
          stepsExecuted,
          modelDisplay: modelId === "agent-delmas" ? "Agent Delmas" : lastModelUsed,
          previewUrl: canExposePreview ? previewUrl : null,
          previewPort: canExposePreview ? previewPort : null,
          hasUnresolvedError,
          files: snapshot.files,
          qaReport: qaPayload,
          credits: creditsPayload,
        });
      } catch (err: any) {
        if (!anyWorkDone) {
          await refundCreditReservation({
            db: env.DB,
            reservation,
            reason: err?.message || "agent_error",
          });
        } else {
          const totalTokens = Math.max(200, totalPromptTokens + totalCompletionTokens);
          const computedCredits = Math.max(
            0.01,
            accumulatedCredits > 0
              ? getLiveSpentCredits()
              : Math.round((totalTokens / Math.max(100, lastTokensPerCredit)) * 100) / 100
          );
          await settleCreditReservation({
            db: env.DB,
            reservation,
            actualCredits: computedCredits,
            totalTokens,
            promptTokens: totalPromptTokens,
            completionTokens: totalCompletionTokens,
            modelLabel: lastModelUsed,
          }).catch(() => {});
        }
        const errMsg = err?.message || "Erreur pendant l'exécution autonome d'Agent Delmas.";
        await updateAgentJobCheckpoint(env.DB, jobId, {
          status: "error",
          phase: "error",
          statusMessage: errMsg,
          errorMessage: errMsg,
        });
        emit("error", { message: errMsg });
      } finally {
        if (!closed && sseController) {
          closed = true;
          try {
            sseController.close();
          } catch {}
          sseController = null;
        }
      }
  })();

  if (onBackgroundJobCreated) {
    onBackgroundJobCreated(jobId, backgroundJob);
  } else if (ctx) {
    ctx.waitUntil(backgroundJob);
  }

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      ...corsHeaders,
    },
  });
}

function formatQaFeedbackForAgent(
  report: BrowserQaReport,
  codeReviewIssues: CodeReviewIssue[] = []
): string {
  const lines: string[] = [
    "La Passe 3 (Code Reviewer + QA Navigateur Chromium) a détecté des points à corriger avant de livrer :",
  ];
  if (report.runtimeErrorDetail) {
    lines.push(
      `- CRASH RUNTIME REACT EXACT :\n${report.runtimeErrorDetail}\n` +
        "  (Rappel : n'affiche JAMAIS un objet brut {icon, text} directement dans JSX sans accéder à ses propriétés .text/.label ou utiliser un composant, et instancie toujours les icônes Lucide en JSX <Icon />)."
    );
  }
  if (codeReviewIssues.length > 0) {
    lines.push("- AUDIT CODE REVIEWER (skills/code-reviewer/SKILL.md) :");
    for (const iss of codeReviewIssues) {
      lines.push(`  * [${iss.severity.toUpperCase()}] ${iss.file} : ${iss.message}`);
    }
  }
  if (report.isBlankPage) {
    lines.push("- CRITIQUE : La page rendue est blanche ou affiche l'ErrorBoundary !");
  }
  if (report.pageErrors.length > 0) {
    lines.push(`- Exceptions JS non gérées : ${report.pageErrors.slice(0, 4).join(" | ")}`);
  }
  if (report.consoleErrors.length > 0) {
    lines.push(`- Erreurs console : ${report.consoleErrors.slice(0, 4).join(" | ")}`);
  }
  if (report.failedRequests.length > 0) {
    lines.push(`- Requêtes réseau / API en échec (4xx/5xx) : ${report.failedRequests.slice(0, 5).join(" | ")}`);
  }
  const deadButtons = (report.buttonDetails || []).filter((b) => !b.reacted || b.error);
  if (report.buttonsTested > 0 && report.buttonsReacted === 0 && deadButtons.length > 0) {
    lines.push(
      `- Boutons non réactifs au clic (${report.buttonsReacted}/${report.buttonsTested}) : ${deadButtons
        .slice(0, 4)
        .map((b) => `"${b.label}"${b.error ? ` (${b.error})` : ""}`)
        .join(", ")} -> Vérifie que chaque bouton déclenche une vraie action (état, Modal, Drawer, ToastBanner).`
    );
  }
  if (report.brokenImages.length > 0) {
    lines.push(
      `- Images cassées (naturalWidth=0) : ${report.brokenImages.join(", ")} -> Utilise generate_image() pour créer de vraies images dans ./images/...`
    );
  }
  if (report.desktopOverflow || report.mobileOverflow) {
    lines.push(
      `- Débordement horizontal détecté (${report.desktopOverflow ? "Desktop " : ""}${report.mobileOverflow ? "Mobile" : ""}) -> Corrige les largeurs responsive (overflow-x-hidden, flex-wrap, grid-cols-1 md:grid-cols-...).`
    );
  }
  if (report.monochromeWarning) {
    lines.push(
      "- DESIGN TROP MONOCHROME (NOIR ET BLANC) : le site manque de couleurs de marque ! Personnalise immédiatement :root dans src/index.css (--brand-bg, --brand-surface, --brand-primary, --brand-accent) avec une palette vivante du skill ui-ux-pro-max, ajoute des halos radiaux .bg-atmosphere et des badges/boutons colorés."
    );
  }
  if (!report.hasVisualMedia) {
    lines.push(
      "- ABSENCE DE VISUELS/MÉDIAS : génère 1 à 2 vraies images haute définition via generate_image() (ex: hero-banner, feature-visual) et affiche-les avec <img src='./images/...' /> ou ajoute des graphiques Recharts."
    );
  }
  if (report.visualCritique) {
    lines.push(`- Critique visuelle (${report.visualScore ?? "?"}/10) : ${report.visualCritique}`);
  }
  if (report.visualFixes.length > 0) {
    lines.push(`- Améliorations visuelles recommandées :\n  * ${report.visualFixes.join("\n  * ")}`);
  }
  lines.push(
    `\nChecklist Code Reviewer rapide :\n${getCodeReviewerKnowledgeBase().slice(0, 900)}`
  );
  lines.push(
    "Corrige ces points avec edit_file/write_file, vérifie avec npm run build, redémarre start_preview() si besoin puis rappelle inspect_and_test_preview()."
  );
  return lines.join("\n");
}

async function verifyWorkspaceTypecheckAndBuild(
  stub: ProjectSandbox,
  projectId: string,
  emit: (ev: SseEventType, data: Record<string, any>) => void,
  onPackageJsonUpdated?: (content: string) => void
): Promise<{ ok: boolean; viteBuildOk: boolean; tsOk: boolean; exitCode: number; output: string }> {
  const pkg = await stub.readFile("package.json", projectId);
  if (pkg.exists) {
    const nmCheck = await stub.execCommand("[ -d node_modules ] && echo YES || echo NO", projectId, 10_000);
    if (!nmCheck.stdout.includes("YES")) {
      emit("status", { phase: "installing", message: "Restauration rapide des packages npm…" });
      emit("terminal", { stream: "cmd", text: "$ Restauration rapide node_modules (cache chaud / npm install)…" });
      const fastInst = await stub.ensureNodeModulesFast(projectId);
      if (fastInst.log.trim()) {
        emit("terminal", { stream: fastInst.ok ? "stdout" : "stderr", text: fastInst.log });
      }
      if (!fastInst.ok) {
        return { ok: false, viteBuildOk: false, tsOk: false, exitCode: 1, output: fastInst.log };
      }
    }

    const tryAutoInstallMissingDeps = async (errText: string): Promise<boolean> => {
      const missingPkgs = sanitizeAutoInstallPackages(extractMissingNpmPackages(errText));
      if (missingPkgs.length === 0) return false;
      const installCmd = `npm install --ignore-scripts --no-audit --no-fund ${missingPkgs.join(" ")}`;
      emit("status", {
        phase: "installing",
        message: `Installation automatique de ${missingPkgs.join(", ")}…`,
      });
      emit("terminal", { stream: "cmd", text: `$ ${installCmd}` });
      const inst = await stub.execCommand(installCmd, projectId, 110_000);
      if (inst.stdout.trim()) emit("terminal", { stream: "stdout", text: inst.stdout.slice(-1200) });
      if (!inst.ok) {
        if (inst.stderr.trim()) emit("terminal", { stream: "stdout", text: inst.stderr.slice(-800) });
        return false;
      }
      const updatedPkg = await stub.readFile("package.json", projectId).catch(() => null);
      if (updatedPkg?.exists && updatedPkg.content && onPackageJsonUpdated) {
        onPackageJsonUpdated(updatedPkg.content);
      }
      return true;
    };

    // 1. Build Vite complet EN PRIORITÉ (c'est le vrai compilateur de production qui détecte syntaxe & imports cassés)
    emit("status", { phase: "building", message: "Compilation finale (npm run build)…" });
    emit("terminal", { stream: "cmd", text: "$ npm run build" });
    let build = await stub.execCommand("npm run build", projectId, 110_000);
    if (!build.ok) {
      const rawBuild = `${build.stderr}\n${build.stdout}`;
      if (await tryAutoInstallMissingDeps(rawBuild)) {
        emit("terminal", { stream: "cmd", text: "$ npm run build" });
        build = await stub.execCommand("npm run build", projectId, 110_000);
      }
    }
    if (build.stdout.trim()) emit("terminal", { stream: "stdout", text: build.stdout });
    if (build.stderr.trim()) emit("terminal", { stream: "stdout", text: build.stderr });
    if (!build.ok) {
      return {
        ok: false,
        viteBuildOk: false,
        tsOk: false,
        exitCode: build.exitCode,
        // Mettre stderr en tête pour ne jamais perdre l'erreur réelle si stdout est long
        output: `${build.stderr}\n${build.stdout}`.trim(),
      };
    }

    // 1B. Si projet Full-Stack SQLite (server/index.mjs présent), vérifier sa syntaxe Node avant livraison !
    const backendEntry = await stub.readFile("server/index.mjs", projectId).catch(() => ({ exists: false, content: "" }));
    if (backendEntry.exists) {
      emit("terminal", { stream: "cmd", text: "$ node --check server/index.mjs" });
      const nodeChk = await stub.execCommand("node --check server/index.mjs", projectId, 15_000);
      if (!nodeChk.ok) {
        const nodeErr = `Erreur syntaxe backend server/index.mjs :\n${nodeChk.stderr}\n${nodeChk.stdout}`.trim();
        emit("terminal", { stream: "stdout", text: nodeErr.slice(0, 1500) });
        return { ok: false, viteBuildOk: false, tsOk: false, exitCode: nodeChk.exitCode || 1, output: nodeErr };
      }
    }

    // 2. Vérification TypeScript complémentaire (non-bloquante si Vite a déjà compilé proprement)
    emit("status", { phase: "building", message: "Vérification TypeScript (tsc --noEmit)…" });
    emit("terminal", { stream: "cmd", text: "$ npx tsc --noEmit" });
    let tc = await stub.execCommand("npx tsc --noEmit", projectId, 60_000);
    if (!tc.ok) {
      const rawTc = `${tc.stderr}\n${tc.stdout}`;
      if (await tryAutoInstallMissingDeps(rawTc)) {
        tc = await stub.execCommand("npx tsc --noEmit", projectId, 60_000);
      }
    }
    if (!tc.ok) {
      const rawLines = `${tc.stderr}\n${tc.stdout}`
        .split(/\r?\n/)
        .map((l) => l.trimEnd())
        .filter(Boolean);
      const compactErr =
        rawLines.slice(0, 28).join("\n") +
        (rawLines.length > 28 ? `\n... (+${rawLines.length - 28} autres lignes)` : "");
      if (compactErr) emit("terminal", { stream: "stdout", text: compactErr });
      return { ok: false, viteBuildOk: true, tsOk: false, exitCode: tc.exitCode, output: compactErr };
    }

    return { ok: true, viteBuildOk: true, tsOk: true, exitCode: 0, output: `${build.stdout}\n${build.stderr}`.trim() };
  }

  // Vérification syntaxique rapide et non-bloquante sur TOUS les fichiers Python (`py_compile`)
  const allEntries = await stub.listFiles(projectId).catch(() => []);
  const pyFiles = allEntries
    .map((e) => e.path)
    .filter((p) => /\.py$/i.test(p) && !p.startsWith("venv/") && !p.startsWith(".venv/"))
    .slice(0, 20);
  if (pyFiles.length > 0) {
    const safePyArgs = pyFiles
      .filter((p) => /^[A-Za-z0-9._/-]+\.py$/i.test(p))
      .map((p) => `'${p}'`)
      .join(" ");
    if (safePyArgs) {
      emit("status", { phase: "building", message: "Vérification syntaxe Python (py_compile)…" });
      emit("terminal", { stream: "cmd", text: `$ python3 -m py_compile ${safePyArgs}` });
      const pyChk = await stub.execCommand(`python3 -m py_compile ${safePyArgs}`, projectId, 20_000);
      if (pyChk.stderr.trim()) emit("terminal", { stream: pyChk.ok ? "stdout" : "stderr", text: pyChk.stderr });
      return {
        ok: pyChk.ok,
        viteBuildOk: pyChk.ok,
        tsOk: pyChk.ok,
        exitCode: pyChk.exitCode,
        output: `${pyChk.stderr}\n${pyChk.stdout}`.trim() || "Syntaxe Python OK",
      };
    }
  }

  return { ok: true, viteBuildOk: true, tsOk: true, exitCode: 0, output: "OK" };
}

function advancePlanProgress(
  plan: AgentPlanStep[],
  stage: "coding" | "installing" | "building" | "preview",
  emit: (ev: SseEventType, data: Record<string, any>) => void,
  title: string
) {
  if (plan.length === 0) return;
  const idx = plan.findIndex((s) => s.status === "in_progress" || s.status === "pending");
  if (idx < 0) return;
  // Ne pas marquer la dernière étape comme done tant qu'on n'est pas en preview
  if (stage === "coding" && idx >= plan.length - 2) return;
  plan[idx].status = "done";
  if (plan[idx + 1]) plan[idx + 1].status = "in_progress";
  emit("plan", { title, steps: [...plan] });
}

/**
 * Persistance Entreprise R2 + Index D1 (Architecture Replit / Lovable / Vercel) :
 * - Stocke 100 % des fichiers source (`files.json`) et 100 % des conversations IA (`chat.json`) sur R2
 *   sous le compte StudyCloud de l'utilisateur (`dkd-studio-workspaces/<userId>/<projectId>/...`).
 * - ZÉRO limite artificielle à 1 Mo, ZÉRO troncature de fichiers, ZÉRO suppression d'historique IA.
 * - D1 conserve uniquement l'index léger (métadonnées + clés R2 + compteurs exacts en octets pour la facturation).
 */
async function persistProjectSnapshotToR2AndD1(
  db: D1Database,
  bucket: R2Bucket | undefined,
  params: {
    projectId: string;
    userId: string;
    name: string;
    template: string;
    files: Record<string, string>;
    sizeBytes: number;
    deletedPaths?: string[];
    appendChatMessages?: any[];
  }
): Promise<void> {
  try {
    await ensureEnterpriseStudioSchema(db);
    const now = new Date().toISOString();
    const enc = new TextEncoder();
    const deletedSet = new Set(params.deletedPaths || []);
    const keys = buildUserWorkspaceR2Keys(params.userId, params.projectId);

    const existing: any = await db
      .prepare(
        `SELECT id, files_json, chat_history_json, planner_html, r2_workspace_key, r2_chat_key, r2_planner_key, r2_bytes, d1_bytes, size_bytes
         FROM dkd_studio_projects WHERE id = ? AND user_id = ? LIMIT 1`
      )
      .bind(params.projectId, params.userId)
      .first()
      .catch(() => null);

    // 1. Fusion non-destructive avec les fichiers existants (R2 prioritaire, fallback D1 legacy)
    const existingFiles = await loadProjectFilesFromR2OrD1(bucket, existing);
    const mergedFiles: Record<string, string> = {};
    for (const [k, v] of Object.entries(existingFiles)) {
      if (!deletedSet.has(k) && k !== "package-lock.json" && k !== "yarn.lock" && k !== "pnpm-lock.yaml") {
        mergedFiles[k] = String(v ?? "");
      }
    }
    for (const [k, v] of Object.entries(params.files || {})) {
      if (!k || deletedSet.has(k) || k === "package-lock.json" || k === "yarn.lock" || k === "pnpm-lock.yaml") continue;
      mergedFiles[k] = String(v ?? "");
    }

    const filesCount = Object.keys(mergedFiles).length;
    const filesJson = JSON.stringify(mergedFiles);
    const filesBytes = enc.encode(filesJson).byteLength;

    // 2. Fusion complète de TOUTE la conversation IA (ZÉRO limite à 40 messages !)
    const curChat = await loadProjectChatFromR2OrD1(bucket, existing);
    let chatUpdated = false;
    if (params.appendChatMessages && params.appendChatMessages.length > 0) {
      for (const msg of params.appendChatMessages) {
        const cleanMsg = { ...msg };
        if (cleanMsg.qaReport && typeof cleanMsg.qaReport === "object" && cleanMsg.qaReport.screenshotDataUrl) {
          const { screenshotDataUrl: _ss, ...qaRest } = cleanMsg.qaReport;
          cleanMsg.qaReport = qaRest;
        }
        const last = curChat[curChat.length - 1];
        const isDup =
          (cleanMsg.id && curChat.some((x) => x?.id === cleanMsg.id)) ||
          (last && last.role === cleanMsg.role && String(last.content || "").trim() === String(cleanMsg.content || "").trim());
        if (!isDup) {
          curChat.push(cleanMsg);
          chatUpdated = true;
        }
      }
    }
    const chatJson = JSON.stringify(curChat);
    const chatBytes = enc.encode(chatJson).byteLength;

    // 3. Mesurer aussi les assets binaires R2 (images Flux/stock dans public/images/*) + planner éventuel
    const binariesBytes = await measureProjectBinariesBytesInR2(bucket, keys.binariesPrefix);
    let plannerR2Bytes = 0;
    if (bucket && existing?.r2_planner_key) {
      try {
        const pHead = await bucket.head(String(existing.r2_planner_key));
        if (pHead) plannerR2Bytes = Number(pHead.size || 0);
      } catch {}
    }

    let r2WorkspaceKey = existing?.r2_workspace_key ? String(existing.r2_workspace_key) : "";
    let r2ChatKey = existing?.r2_chat_key ? String(existing.r2_chat_key) : "";
    let d1FilesCol = "{}";
    let d1ChatCol = "[]";
    let r2Bytes = binariesBytes + plannerR2Bytes;
    let d1Bytes = enc.encode(params.name + params.template + String(existing?.planner_html || "")).byteLength + 256;

    if (bucket) {
      // Sauvegarde illimitée sur R2 (fichiers source + historique IA intégral)
      if (filesCount > 0 || !existing) {
        await bucket.put(keys.workspaceKey, filesJson, {
          httpMetadata: { contentType: "application/json; charset=utf-8" },
        });
        r2WorkspaceKey = keys.workspaceKey;
      }
      if (chatUpdated || curChat.length > 0 || !existing) {
        await bucket.put(keys.chatKey, chatJson, {
          httpMetadata: { contentType: "application/json; charset=utf-8" },
        });
        r2ChatKey = keys.chatKey;
      }
      r2Bytes += filesBytes + chatBytes;
    } else {
      // Secours sans bucket (tests locaux uniquement)
      d1FilesCol = filesJson;
      d1ChatCol = chatJson;
      d1Bytes += filesBytes + chatBytes;
    }

    const totalSizeBytes = Math.max(params.sizeBytes, r2Bytes + d1Bytes);

    if (existing) {
      await db
        .prepare(`
          UPDATE dkd_studio_projects
          SET files_json = ?,
              chat_history_json = ?,
              r2_workspace_key = ?,
              r2_chat_key = ?,
              files_count = ?,
              r2_bytes = ?,
              d1_bytes = ?,
              chat_bytes = ?,
              size_bytes = ?,
              updated_at = ?
          WHERE id = ? AND user_id = ?
        `)
        .bind(
          d1FilesCol,
          d1ChatCol,
          r2WorkspaceKey,
          r2ChatKey,
          filesCount,
          r2Bytes,
          d1Bytes,
          chatBytes,
          totalSizeBytes,
          now,
          params.projectId,
          params.userId
        )
        .run();
    } else {
      await db
        .prepare(`
          INSERT INTO dkd_studio_projects (
            id, user_id, name, description, template, files_json, chat_history_json,
            r2_workspace_key, r2_chat_key, r2_planner_key,
            files_count, r2_bytes, d1_bytes, chat_bytes, size_bytes, created_at, updated_at
          ) VALUES (?, ?, ?, '', ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?)
        `)
        .bind(
          params.projectId,
          params.userId,
          params.name,
          params.template,
          d1FilesCol,
          d1ChatCol,
          r2WorkspaceKey,
          r2ChatKey,
          filesCount,
          r2Bytes,
          d1Bytes,
          chatBytes,
          totalSizeBytes,
          now,
          now
        )
        .run();
    }

    await syncUnifiedStudioStorageSummary(db, params.userId);
  } catch {
    // Non-bloquant
  }
}
