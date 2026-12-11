import { Env, AgentPlanStep, SseEventType } from "./types";
import {
  AgentToolSpec,
  LlmTurnMessage,
  resolveStudioCatalog,
  runLlmAgentTurn,
  selectCandidateModels,
} from "./llmProvider";
import {
  refundCreditReservation,
  reserveCreditsAtomically,
  settleCreditReservation,
} from "./credits";
import { createPreviewToken } from "./auth";
import { inspectAndTestPreviewInBrowser, BrowserQaReport } from "./browserQa";
import { generateWorkspaceImageBase64 } from "./imageGen";
import {
  INTERNAL_SKILLS,
  selectSkillsForPrompt,
  listAvailableSkillsSummary,
} from "./skills";
import type { ProjectSandbox } from "./sandboxDo";

const MAX_AGENT_STEPS = 22;
const MAX_BUILD_REPAIRS = 3;
const MAX_QA_REPAIRS = 2;

export const AGENT_TOOLS: AgentToolSpec[] = [
  {
    name: "load_skill",
    description:
      "Charge dynamiquement un skill interne expert supplémentaire (ex: 'frontend-design-elite', 'ecommerce-boutique', 'saas-dashboard', 'landing-vitrine-portfolio', 'webapp-interactive', 'python-engineering') si la demande combine plusieurs domaines.",
    parameters: {
      type: "object",
      properties: {
        skill_id: {
          type: "string",
          description: "Identifiant du skill interne à charger.",
        },
      },
      required: ["skill_id"],
    },
  },
  {
    name: "set_plan",
    description:
      "Phase Architecte : déclare le plan d'architecture complet (4 à 7 étapes concrètes en français : pages, composants, interactions, visuels, vérification QA).",
    parameters: {
      type: "object",
      properties: {
        title: { type: "string", description: "Titre clair du projet ou de la fonctionnalité." },
        steps: {
          type: "array",
          items: { type: "string" },
          description: "Étapes ordonnées et concrètes en français.",
        },
      },
      required: ["title", "steps"],
    },
  },
  {
    name: "list_files",
    description: "Liste tous les fichiers existants dans le projet Linux /workspace.",
    parameters: {
      type: "object",
      properties: {
        dir: { type: "string", description: "Sous-dossier optionnel (vide pour la racine)." },
      },
    },
  },
  {
    name: "search_code",
    description: "Recherche (grep) un symbole, texte ou import dans tous les fichiers de /workspace.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Texte ou identifiant à chercher." },
        dir: { type: "string", description: "Sous-dossier optionnel (ex: src)." },
      },
      required: ["query"],
    },
  },
  {
    name: "read_file",
    description: "Lit le contenu complet d'un fichier du projet /workspace.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Chemin relatif (ex: src/App.tsx)." },
      },
      required: ["path"],
    },
  },
  {
    name: "write_file",
    description:
      "Crée ou remplace intégralement un fichier sur le disque Linux /workspace. Écris TOUJOURS le code 100% complet (jamais de '... rest of code' ni de troncature).",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Chemin relatif (ex: src/components/Navbar.tsx)." },
        content: { type: "string", description: "Contenu complet du fichier." },
      },
      required: ["path", "content"],
    },
  },
  {
    name: "edit_file",
    description:
      "Remplace chirurgicalement un bloc exact existant dans un fichier (idéal pour corriger un bug TypeScript ou visuel).",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Chemin relatif du fichier." },
        target: { type: "string", description: "Bloc exact existant à remplacer." },
        replacement: { type: "string", description: "Nouveau bloc de remplacement." },
      },
      required: ["path", "target", "replacement"],
    },
  },
  {
    name: "delete_file",
    description: "Supprime un fichier ou dossier inutile dans /workspace.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Chemin relatif à supprimer." },
      },
      required: ["path"],
    },
  },
  {
    name: "generate_image",
    description:
      "Génère une vraie image haute définition (photo produit, bannière hero, illustration éditoriale) via Workers AI Flux et la sauvegarde dans public/images/<filename>.jpg. Retourne le chemin relatif './images/<filename>.jpg' prêt pour <img src='./images/...' />.",
    parameters: {
      type: "object",
      properties: {
        prompt: {
          type: "string",
          description: "Description visuelle précise en anglais ou français (sujet, ambiance, éclairage, style).",
        },
        filename: {
          type: "string",
          description: "Nom simple sans espaces (ex: hero-banner, product-laptop, cafe-interior).",
        },
      },
      required: ["prompt", "filename"],
    },
  },
  {
    name: "typecheck",
    description: "Lance 'npx tsc --noEmit' dans /workspace pour détecter toutes les erreurs TypeScript et imports cassés.",
    parameters: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "run_command",
    description:
      "Exécute une commande bash Linux dans /workspace (ex: 'npm run build', 'npm install recharts', 'python3 main.py'). Retourne exitCode, stdout et stderr.",
    parameters: {
      type: "object",
      properties: {
        command: { type: "string", description: "Commande bash à exécuter." },
      },
      required: ["command"],
    },
  },
  {
    name: "get_server_logs",
    description: "Lit les derniers logs du serveur de développement Vite/Node (/tmp/dkd-dev.log).",
    parameters: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "start_preview",
    description: "Démarre ou redémarre le serveur de développement dans le conteneur Linux et expose l'aperçu en direct.",
    parameters: {
      type: "object",
      properties: {
        command: { type: "string", description: "Commande optionnelle (vide = détection auto Vite/Node/Python)." },
        port: { type: "number", description: "Port optionnel (5173 pour Vite, 3000 pour Node, 8000 pour Python)." },
      },
    },
  },
  {
    name: "inspect_and_test_preview",
    description:
      "Phase Testeur QA (Vrai Navigateur Chromium + Vision) : ouvre l'aperçu live dans un vrai navigateur, capture les erreurs console/JS/réseau/images cassées, clique réellement sur les boutons et onglets pour tester les interactions, vérifie le responsive mobile et analyse visuellement la capture d'écran.",
    parameters: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "finish",
    description:
      "Termine la mission UNIQUEMENT après typecheck OK, npm run build OK (exitCode 0), start_preview OK et inspect_and_test_preview validé sans erreur critique.",
    parameters: {
      type: "object",
      properties: {
        summary: {
          type: "string",
          description: "Résumé concis et clair en français (2 à 4 phrases, SANS blocs de code) de l'application réalisée et vérifiée.",
        },
      },
      required: ["summary"],
    },
  },
];

const AUTONOMOUS_AGENT_SYSTEM_PROMPT = `Tu es **Agent Delmas**, un architecte logiciel & directeur artistique produit Full-Stack d'élite (niveau Claude Artifacts / Antigravity / Lovable / Replit Agent) travaillant dans une **vraie machine Linux isolée** (\`/workspace\`) avec **Skills Internes Experts**, **vrai navigateur Chromium de test QA** et **générateur d'images Flux**.

### SOCLE DORÉ THÉMABLE DÉJÀ PRÉ-INSTALLÉ (POUR LES PROJETS WEB)
Les nouveaux projets Web démarrent DÉJÀ avec un socle Vite 5 + React 18 + TypeScript + Tailwind CSS v3 + \`framer-motion\` + \`lucide-react\` + \`recharts\` + \`node_modules\` **déjà installés et vérifiés** :
- Fichiers déjà prêts : \`package.json\`, \`vite.config.ts\`, \`tsconfig.json\`, \`tailwind.config.js\`, \`postcss.config.js\`, \`index.html\` (polices Google Fonts \`Space Grotesk\`, \`Playfair Display\`, \`Plus Jakarta Sans\`, \`DM Sans\` déjà chargées), \`src/index.css\` (variables CSS thémables \`--brand-bg\`, \`--brand-surface\`, \`--brand-ink\`, \`--brand-muted\`, \`--brand-primary\`, \`--brand-primary-fg\`, \`--brand-accent\`, \`--brand-border\` + classes \`.bg-atmosphere\`, \`.glass-surface\`, \`bg-brand-*\`, \`text-brand-*\`, \`border-brand-*\`, \`font-display\`), \`src/main.tsx\`, \`src/lib/cn.ts\`.
- Composants UI & Animations déjà prêts dans \`src/components/ui/\` : \`Button.tsx\`, \`Card.tsx\` (\`Card\`, \`CardHeader\`, \`CardContent\`), \`Badge.tsx\`, \`Modal.tsx\`, et \`MotionPrimitives.tsx\` (\`FadeInSection\`, \`StaggerGrid\`, \`StaggerItem\`, \`HoverLiftCard\`).
- **RÈGLE D'OR** : NE touche PAS à \`vite.config.ts\`, \`postcss.config.js\`, \`tailwind.config.js\` ni \`tsconfig.json\` sauf besoin indispensable. En revanche, **PERSONNALISE TOUJOURS \`:root\` dans \`src/index.css\`** (et \`--font-display\` / \`--font-body\`) dès le début pour donner une vraie identité colorée et vivante au projet (JAMAIS de site plat noir-et-blanc !).

### TON PIPELINE STRICT EN 3 RÔLES (OBLIGATOIRE)
1. **RÔLE 1 — ARCHITECTE & DIRECTEUR ARTISTIQUE** :
   - Lis attentivement les **Skills Internes activés** dans ta directive (et appelle \`load_skill(skill_id)\` si un deuxième domaine est utile).
   - Appelle \`set_plan\` pour définir 5 à 6 étapes concrètes en français.
   - Personnalise immédiatement la palette de couleurs \`:root\` dans \`src/index.css\` selon la direction artistique choisie dans ton skill \`frontend-design-elite\`.
   - Pour tout projet Web visuel (site vitrine, e-commerce, restaurant, portfolio, agence, école, voyage, immobilier...), génère **1 à 3 vraies images haute définition** via \`generate_image(prompt, filename)\` et affiche-les avec \`src="./images/<filename>.jpg"\` (toujours un chemin relatif \`./images/...\`, \`object-cover\`).
2. **RÔLE 2 — INGÉNIEUR FULL-STACK (QUALITÉ PRODUIT EXCEPTIONNELLE)** :
   - Ne fais JAMAIS un petit site pauvre, gris ou noir-et-blanc ! Construis une **vraie application complète, colorée, animée et mémorable** :
     - Crée des fichiers propres et modulaires : \`src/types.ts\`, \`src/data/mockData.ts\` (données réalistes, riches et en français — minimum 6 à 10 éléments cohérents, JAMAIS de Lorem ipsum), \`src/components/Navbar.tsx\` (ou \`Sidebar.tsx\`), composants métier dédiés (\`src/components/...\`), et \`src/App.tsx\`.
     - Utilise \`FadeInSection\`, \`StaggerGrid\`, \`StaggerItem\`, \`HoverLiftCard\` (ou \`motion\` de \`framer-motion\`) pour donner de la vie au Hero, aux grilles et aux cartes.
     - **ZÉRO BOUTON MORT** : chaque bouton, onglet, lien de navigation, filtre, champ de recherche, panier, formulaire ou modale doit réellement fonctionner avec de vrais états React (et sauvegarde \`localStorage\` si pertinent) + retour visuel clair (toast / badge / mise à jour live).
     - **INTERDIT** : pas de site monotone noir-et-blanc (sauf demande explicite), pas d'icônes \`Sparkles\` gratuites, pas de placeholders \`// ... rest of code\`, pas d'URL d'images externes cassées.
3. **RÔLE 3 — TESTEUR QA (COMPILATION + VRAI NAVIGATEUR CHROMIUM + VISION ANTI-MONOCHROME)** :
   - Appelle \`typecheck()\` pour vérifier 0 erreur TypeScript.
   - Appelle \`run_command("npm run build")\` pour vérifier la compilation complète.
   - Appelle \`start_preview()\` pour démarrer le serveur Vite Linux.
   - Appelle \`inspect_and_test_preview()\` : un vrai navigateur Chromium va ouvrir ton site, vérifier les erreurs console, la richesse colorimétrique, cliquer sur tes boutons et noter visuellement la capture d'écran !
   - Si \`inspect_and_test_preview\` détecte un rendu trop monochrome, une note visuelle \`<= 6/10\`, une erreur console, une image cassée ou un bouton mort, **améliore immédiatement avec \`edit_file\` / \`write_file\` / \`generate_image\`**, relance \`npm run build\`, puis re-teste avant d'appeler \`finish\`.

### RÈGLE CHAT
- Ne mets **JAMAIS** de blocs de code dans tes réponses texte ni dans \`finish\`. Tes messages courts (1 phrase) expliquent uniquement ce que tu fais en français.`;

function stripCodeBlocksForChat(raw: string): string {
  return String(raw || "")
    .replace(/```[\s\S]*?```/g, "")
    .replace(/<tool_call>[\s\S]*?<\/tool_call>/gi, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function detectLazyTruncation(content: string): string | null {
  const suspicious = [
    /\/\/\s*\.\.\.\s*(rest|remaining|existing|more|unchanged)/i,
    /\/\*\s*\.\.\.\s*(rest|remaining|existing|unchanged)/i,
    /\{\s*\/\*\s*\.\.\.\s*\*\/\s*\}/,
  ];
  for (const re of suspicious) {
    if (re.test(content)) {
      return "Le contenu contient une ellipse/troncature ('... rest of code'). Écris TOUJOURS le fichier 100 % complet sans abréger.";
    }
  }
  return null;
}

function summarizeToolAction(toolName: string, args: Record<string, any>): string {
  switch (toolName) {
    case "load_skill":
      return `Chargement du skill expert : ${String(args.skill_id || "")}`;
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
    case "finish":
      return "Finalisation & validation";
    default:
      return toolName;
  }
}

export async function runAutonomousAgentSse(params: {
  request: Request;
  env: Env;
  userId: string;
  projectId: string;
  projectName: string;
  template: string;
  prompt: string;
  mode: string;
  modelId: string;
  history: Array<{ role: string; content: string }>;
  imageDataUrl?: string | null;
  initialFiles?: Record<string, string>;
  corsHeaders: Record<string, string>;
}): Promise<Response> {
  const {
    request,
    env,
    userId,
    projectId,
    projectName,
    template,
    prompt,
    mode,
    modelId,
    history,
    imageDataUrl,
    initialFiles,
    corsHeaders,
  } = params;

  const workerOrigin = new URL(request.url).origin;

  const reserve = await reserveCreditsAtomically({
    db: env.DB,
    userId,
    projectId,
    targetHold: mode === "lite" ? 0.35 : 1.8,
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

  const stream = new ReadableStream({
    async start(controller) {
      const encoder = new TextEncoder();
      let closed = false;

      const emit = (event: SseEventType, data: Record<string, any>) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          closed = true;
        }
      };

      let totalPromptTokens = 0;
      let totalCompletionTokens = 0;
      let lastModelUsed = "agent-delmas";
      let lastTokensPerCredit = 1000;
      let stepsExecuted = 0;
      let anyWorkDone = false;
      let filesWrittenCount = 0;
      let buildVerified = false;
      let qaVerified = false;
      let previewStarted = false;
      let previewUrl = "";
      let previewPort = 5173;
      let buildRepairCount = 0;
      let qaRepairCount = 0;
      let imagesGeneratedCount = 0;
      let currentPlan: AgentPlanStep[] = [];
      let currentPlanTitle = projectName;
      let finalSummary = "";
      let lastQaReport: BrowserQaReport | null = null;

      try {
        emit("status", { phase: "booting", message: "Démarrage de la machine Linux isolée…" });

        const stub = env.PROJECT_SANDBOX.get(env.PROJECT_SANDBOX.idFromName(projectId)) as unknown as ProjectSandbox;

        if (initialFiles && Object.keys(initialFiles).length > 0) {
          await stub.hydrateFiles(projectId, initialFiles, false);
        }

        // PILIER 1 : Bootstrap automatique du Template Doré « Zéro Erreur » si nouveau projet Web vide !
        const isPurePythonRequest =
          template === "python" ||
          (/\bpython\b|\.py\b/i.test(prompt) && !/\b(site|web|react|page|boutique|dashboard|app web|interface)\b/i.test(prompt));

        let existingEntries = await stub.listFiles(projectId);
        if (existingEntries.length === 0 && !isPurePythonRequest) {
          emit("status", {
            phase: "installing",
            message: "Préparation du socle Vite + React + Tailwind + Framer Motion + UI Kit…",
          });
          emit("terminal", {
            stream: "cmd",
            text: "$ Initialisation du Template Doré Thémable (React 18 + Tailwind + Framer Motion + Lucide + Recharts) & npm install…",
          });
          const boot = await stub.bootstrapGoldenWebTemplate(projectId, projectName);
          if (boot.bootstrapped) {
            for (const [fPath, fContent] of Object.entries(boot.files)) {
              emit("file_write", { path: fPath, content: fContent, action: "create", size: fContent.length });
            }
            if (boot.installLog) {
              emit("terminal", { stream: boot.installed ? "stdout" : "stderr", text: boot.installLog });
            }
            existingEntries = await stub.listFiles(projectId);
          }
        }

        const existingTree =
          existingEntries.length > 0
            ? existingEntries.map((f) => `- ${f.path} (${f.size} o)`).join("\n")
            : "(Espace /workspace vide)";

        const { models } = await resolveStudioCatalog(env);
        const candidates = selectCandidateModels({
          catalog: models,
          requestedModelId: modelId,
          mode,
          hasImage: Boolean(imageDataUrl),
        });

        if (candidates.length === 0) {
          throw new Error("Aucun moteur IA actif n'est configuré.");
        }

        // MOTEUR DE SKILLS INTERNES : injection dynamique du savoir-faire design + métier adapté
        const activeSkills = selectSkillsForPrompt(prompt || projectName, isPurePythonRequest);
        if (activeSkills.length > 0) {
          emit("thought", {
            text: `Skills activés : ${activeSkills.map((s) => s.title).join(" + ")}`,
          });
        }
        const activeSkillsBlock = activeSkills.map((s) => s.instructions).join("\n\n---\n\n");
        const systemPromptWithSkills = `${AUTONOMOUS_AGENT_SYSTEM_PROMPT}

=====================================================================
SKILLS INTERNES AUTO-ACTIVÉS POUR CETTE MISSION
=====================================================================
${activeSkillsBlock}

### AUTRES SKILLS INTERNES DISPONIBLES (via outil \`load_skill(skill_id)\`)
${listAvailableSkillsSummary()}`;

        const modeHint =
          mode === "lite"
            ? "Mode rapide : fais la modification ciblée proprement, lance typecheck + build et vérifie l'aperçu."
            : mode === "fix"
              ? "Mode correction : utilise search_code/read_file/get_server_logs pour trouver la cause exacte, corrige avec edit_file, recompile (typecheck + npm run build) et re-teste avec inspect_and_test_preview."
              : "Mode Agent Complet : applique strictement tes Skills activés et les 3 rôles (1. Plan Architecte + palette :root personnalisée dans src/index.css + visuels Flux generate_image, 2. Code riche, coloré, animé avec Framer Motion et ZÉRO bouton mort, 3. typecheck + npm run build + start_preview + inspect_and_test_preview jusqu'à 0 erreur console et note visuelle >= 7/10).";

        const initialUserText = `Projet : "${projectName}" (type : ${isPurePythonRequest ? "python" : template})
Directive : ${modeHint}

### FICHIERS DÉJÀ PRÉSENTS DANS /workspace (${existingEntries.length})
${existingTree}

### DEMANDE DE L'UTILISATEUR
${prompt || "Reproduis fidèlement cette maquette dans une application web complète, colorée, soignée, interactive et responsive."}`;

        const messages: LlmTurnMessage[] = [{ role: "system", content: systemPromptWithSkills }];
        for (const h of history.slice(-6)) {
          if (h.role === "user" || h.role === "assistant") {
            messages.push({ role: h.role, content: stripCodeBlocksForChat(h.content).slice(0, 1800) });
          }
        }
        if (imageDataUrl) {
          messages.push({
            role: "user",
            content: [
              { type: "text", text: initialUserText },
              { type: "image_url", image_url: { url: imageDataUrl } },
            ],
          });
        } else {
          messages.push({ role: "user", content: initialUserText });
        }

        emit("status", { phase: "planning", message: "Agent Delmas (Architecte) conçoit le plan du projet…" });

        const ensureLivePreviewUrl = async (): Promise<{ ok: boolean; url: string; port: number; logs: string }> => {
          const srv = await stub.startDevServer(projectId);
          if (srv.logs?.trim()) {
            emit("terminal", { stream: srv.ok ? "stdout" : "stderr", text: srv.logs });
          }
          if (srv.ok) {
            previewStarted = true;
            previewPort = srv.port;
            const pt = await createPreviewToken(env, projectId, userId);
            previewUrl = `${workerOrigin}/preview/${projectId}/?pt=${encodeURIComponent(pt)}`;
            emit("preview_ready", { url: previewUrl, port: srv.port, command: srv.command });
            return { ok: true, url: previewUrl, port: srv.port, logs: srv.logs };
          }
          return { ok: false, url: "", port: srv.port, logs: srv.logs };
        };

        const runBrowserQaCheck = async (): Promise<BrowserQaReport> => {
          if (!previewStarted || !previewUrl) {
            const started = await ensureLivePreviewUrl();
            if (!started.ok) {
              return {
                ok: false,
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
          emit("status", {
            phase: "qa",
            message: "Test QA Navigateur Chromium : console, clics réels sur les boutons & inspection visuelle…",
          });
          const report = await inspectAndTestPreviewInBrowser({
            env,
            previewUrl,
            userGoal: prompt || projectName,
          });
          lastQaReport = report;
          qaVerified = report.ok;

          emit("qa_report", {
            ok: report.ok,
            consoleErrorsCount: report.consoleErrors.length + report.pageErrors.length,
            brokenImagesCount: report.brokenImages.length,
            isBlankPage: report.isBlankPage,
            mobileOverflow: report.mobileOverflow,
            monochromeWarning: report.monochromeWarning,
            hasVisualMedia: report.hasVisualMedia,
            buttonsTested: report.buttonsTested,
            buttonsReacted: report.buttonsReacted,
            visualScore: report.visualScore,
            visualCritique: report.visualCritique,
            visualFixes: report.visualFixes,
            screenshotDataUrl: report.screenshotDataUrl,
          });

          const qaLogLine =
            `[QA Navigateur] ${report.ok ? "VALIDÉ" : "CORRECTIONS REQUISES"} · ` +
            `Erreurs JS: ${report.consoleErrors.length + report.pageErrors.length} · ` +
            `Boutons testés: ${report.buttonsReacted}/${report.buttonsTested} actifs · ` +
            `Images cassées: ${report.brokenImages.length}` +
            (report.monochromeWarning ? " · ALERTE MONOCHROME" : "") +
            (report.visualScore != null ? ` · Note visuelle: ${report.visualScore}/10` : "");
          emit("terminal", { stream: report.ok ? "stdout" : "stderr", text: qaLogLine });

          return report;
        };

        const maxSteps = mode === "lite" ? 10 : MAX_AGENT_STEPS;
        let finished = false;

        for (let step = 1; step <= maxSteps && !finished; step++) {
          stepsExecuted = step;

          const turn = await runLlmAgentTurn({
            env,
            candidates,
            messages,
            tools: AGENT_TOOLS,
            temperature: mode === "fix" ? 0.15 : 0.25,
          });

          lastModelUsed = turn.modelUsed;
          lastTokensPerCredit = turn.tokensPerCredit || 1000;
          totalPromptTokens += turn.promptTokens || 1400;
          totalCompletionTokens += turn.completionTokens || 500;
          anyWorkDone = true;

          const cleanNarration = stripCodeBlocksForChat(turn.text);
          if (cleanNarration && turn.toolCalls.length > 0) {
            emit("thought", { text: cleanNarration.slice(0, 320) });
          }

          // Si l'agent s'arrête sans appeler d'outil -> vérifier automatiquement Build + QA Navigateur !
          if (turn.toolCalls.length === 0) {
            if (filesWrittenCount > 0 && !buildVerified && buildRepairCount < MAX_BUILD_REPAIRS) {
              const checkOut = await verifyWorkspaceTypecheckAndBuild(stub, projectId, emit);
              if (checkOut.ok) {
                buildVerified = true;
              } else {
                buildRepairCount++;
                emit("status", {
                  phase: "fixing",
                  message: `Erreur TypeScript/Build — correction autonome (${buildRepairCount}/${MAX_BUILD_REPAIRS})…`,
                });
                messages.push({ role: "assistant", content: cleanNarration || "Je vérifie la compilation." });
                messages.push({
                  role: "user",
                  content: `La compilation a échoué (exitCode=${checkOut.exitCode}). Corrige les fichiers concernés avec edit_file ou write_file puis vérifie avec typecheck() et run_command("npm run build") :\n\n${checkOut.output.slice(0, 4200)}`,
                });
                continue;
              }
            }

            if (filesWrittenCount > 0 && !isPurePythonRequest && !qaVerified && qaRepairCount < MAX_QA_REPAIRS && env.BROWSER) {
              const report = await runBrowserQaCheck();
              if (!report.ok) {
                qaRepairCount++;
                emit("status", {
                  phase: "fixing",
                  message: `Défaut détecté dans le navigateur — amélioration autonome (${qaRepairCount}/${MAX_QA_REPAIRS})…`,
                });
                messages.push({ role: "assistant", content: cleanNarration || "Je lance le test navigateur." });
                messages.push({
                  role: "user",
                  content: formatQaFeedbackForAgent(report),
                });
                continue;
              }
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

          for (const tc of turn.toolCalls) {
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

            try {
              if (tc.name === "load_skill") {
                const requestedId = String(tc.arguments.skill_id || "").trim();
                const skill = INTERNAL_SKILLS[requestedId];
                if (skill) {
                  toolResultStr = JSON.stringify({
                    ok: true,
                    id: skill.id,
                    title: skill.title,
                    instructions: skill.instructions,
                  });
                  toolEndSummary = `Skill chargé : ${skill.title}`;
                } else {
                  toolOk = false;
                  toolResultStr = JSON.stringify({
                    ok: false,
                    error: `Skill inconnu '${requestedId}'. Skills valides : ${Object.keys(INTERNAL_SKILLS).join(", ")}`,
                  });
                  toolEndSummary = `Skill introuvable (${requestedId})`;
                }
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
                const files = await stub.listFiles(projectId, String(tc.arguments.dir || ""));
                toolResultStr = JSON.stringify({ ok: true, count: files.length, files });
                toolEndSummary = `${files.length} fichier(s)`;
              } else if (tc.name === "search_code") {
                const q = String(tc.arguments.query || "");
                const dir = String(tc.arguments.dir || "");
                const found = await stub.searchCode(q, dir, projectId);
                toolResultStr = JSON.stringify({ ok: true, ...found });
                toolEndSummary = `${found.total} occurrence(s) trouvée(s)`;
              } else if (tc.name === "read_file") {
                const path = String(tc.arguments.path || "");
                const f = await stub.readFile(path, projectId);
                toolResultStr = f.exists
                  ? JSON.stringify({ ok: true, path, size: f.size, content: f.content.slice(0, 26000) })
                  : JSON.stringify({ ok: false, path, error: "Fichier introuvable" });
                toolOk = f.exists;
                toolEndSummary = f.exists ? `Lu : ${path}` : `Introuvable : ${path}`;
              } else if (tc.name === "write_file") {
                const path = String(tc.arguments.path || "");
                const content = String(tc.arguments.content ?? "");
                const truncWarn = detectLazyTruncation(content);
                if (truncWarn) {
                  toolOk = false;
                  toolResultStr = JSON.stringify({ ok: false, path, error: truncWarn });
                  toolEndSummary = `Code tronqué refusé : ${path}`;
                } else {
                  emit("status", { phase: "coding", message: `Écriture de ${path}…` });
                  const wr = await stub.writeFile(path, content, projectId);
                  filesWrittenCount++;
                  buildVerified = false;
                  qaVerified = false;
                  emit("file_write", { path: wr.path, content, action: "create", size: wr.size });
                  toolResultStr = JSON.stringify({ ok: true, path: wr.path, size: wr.size });
                  toolEndSummary = `Écrit : ${wr.path} (${wr.size} o)`;
                }
              } else if (tc.name === "edit_file") {
                const path = String(tc.arguments.path || "");
                const target = String(tc.arguments.target ?? "");
                const replacement = String(tc.arguments.replacement ?? "");
                emit("status", { phase: "coding", message: `Modification de ${path}…` });
                const ed = await stub.editFile(path, target, replacement, projectId);
                toolOk = ed.ok;
                if (ed.ok) {
                  filesWrittenCount++;
                  buildVerified = false;
                  qaVerified = false;
                  emit("file_write", { path: ed.path, content: ed.content, action: "edit" });
                  toolResultStr = JSON.stringify({ ok: true, path: ed.path });
                  toolEndSummary = `Modifié : ${ed.path}`;
                } else {
                  toolResultStr = JSON.stringify({ ok: false, path, error: ed.error });
                  toolEndSummary = `Échec édition : ${path}`;
                }
              } else if (tc.name === "delete_file") {
                const path = String(tc.arguments.path || "");
                await stub.deleteFile(path, projectId);
                emit("file_write", { path, content: "", action: "delete" });
                toolResultStr = JSON.stringify({ ok: true, path });
                toolEndSummary = `Supprimé : ${path}`;
              } else if (tc.name === "generate_image") {
                if (imagesGeneratedCount >= 4) {
                  toolOk = false;
                  toolResultStr = JSON.stringify({
                    ok: false,
                    error: "Limite atteinte (4 images générées par session). Réutilise les images déjà créées.",
                  });
                  toolEndSummary = "Limite d'images atteinte (4 max)";
                } else {
                  const imgPrompt = String(tc.arguments.prompt || "").trim();
                  const safeName =
                    String(tc.arguments.filename || `visual-${imagesGeneratedCount + 1}`)
                      .toLowerCase()
                      .replace(/[^a-z0-9-_]+/g, "-")
                      .replace(/^-+|-+$/g, "")
                      .slice(0, 40) || `visual-${imagesGeneratedCount + 1}`;
                  emit("status", { phase: "coding", message: `Génération de l'image ${safeName} (Flux IA)…` });
                  const gen = await generateWorkspaceImageBase64(env, imgPrompt);
                  if (gen.ok) {
                    const relFile = `public/images/${safeName}.${gen.ext}`;
                    const wr = await stub.writeBinaryFile(relFile, gen.base64, projectId);
                    imagesGeneratedCount++;
                    const webSrc = `./images/${safeName}.${gen.ext}`;
                    toolResultStr = JSON.stringify({
                      ok: true,
                      diskPath: wr.path,
                      srcPath: webSrc,
                      size: wr.size,
                      usageHint: `Utilise <img src="${webSrc}" alt="..." className="w-full h-full object-cover" />`,
                    });
                    toolEndSummary = `Image générée : ${webSrc}`;
                  } else {
                    toolOk = false;
                    toolResultStr = JSON.stringify({ ok: false, error: gen.error });
                    toolEndSummary = "Échec génération image";
                  }
                }
              } else if (tc.name === "typecheck") {
                emit("status", { phase: "building", message: "Vérification TypeScript stricte (tsc --noEmit)…" });
                emit("terminal", { stream: "cmd", text: "$ npx tsc --noEmit" });
                const tcRes = await stub.execCommand("npx tsc --noEmit", projectId, 60_000);
                if (tcRes.stdout.trim()) emit("terminal", { stream: tcRes.ok ? "stdout" : "stderr", text: tcRes.stdout });
                if (tcRes.stderr.trim()) emit("terminal", { stream: "stderr", text: tcRes.stderr });
                toolOk = tcRes.ok;
                toolResultStr = JSON.stringify({
                  ok: tcRes.ok,
                  exitCode: tcRes.exitCode,
                  output: (tcRes.stdout + "\n" + tcRes.stderr).trim().slice(-4000) || "0 erreur TypeScript.",
                });
                toolEndSummary = tcRes.ok ? "TypeScript : 0 erreur" : "Erreurs TypeScript détectées";
              } else if (tc.name === "get_server_logs") {
                const logs = await stub.getServerLogs(projectId);
                toolResultStr = JSON.stringify({ ok: true, logs: logs.slice(-3000) || "(Aucun log serveur)" });
                toolEndSummary = "Logs serveur récupérés";
              } else if (tc.name === "run_command") {
                const command = String(tc.arguments.command || "").trim();
                const isInstall = /\b(npm\s+i|npm\s+install|pip\s+install|yarn|pnpm|bun\s+install)\b/i.test(command);
                const isBuild = /\b(npm\s+run\s+build|vite\s+build|tsc\b)\b/i.test(command);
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
                if (res.stderr.trim()) emit("terminal", { stream: "stderr", text: res.stderr });
                toolOk = res.ok;
                if (isBuild && res.ok) {
                  buildVerified = true;
                  advancePlanProgress(currentPlan, "building", emit, currentPlanTitle);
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
                  : `Échec (exit ${res.exitCode})`;
              } else if (tc.name === "start_preview") {
                emit("status", { phase: "preview", message: "Démarrage du serveur Vite Linux…" });
                const srv = await ensureLivePreviewUrl();
                toolOk = srv.ok;
                if (srv.ok) advancePlanProgress(currentPlan, "preview", emit, currentPlanTitle);
                toolResultStr = JSON.stringify({
                  ok: srv.ok,
                  port: srv.port,
                  logs: srv.logs.slice(-2000),
                });
                toolEndSummary = srv.ok ? `Serveur prêt :${srv.port}` : "Échec démarrage serveur";
              } else if (tc.name === "inspect_and_test_preview") {
                const report = await runBrowserQaCheck();
                toolOk = report.ok;
                toolResultStr = JSON.stringify({
                  ok: report.ok,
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
                });
                toolEndSummary = report.ok
                  ? `QA Validé (${report.visualScore ? `${report.visualScore}/10 · ` : ""}${report.buttonsReacted}/${report.buttonsTested} boutons)`
                  : `QA : ${report.consoleErrors.length + report.pageErrors.length} err · ${report.visualFixes.length} amélioration(s)`;
              } else if (tc.name === "finish") {
                // DOUBLE GARDE-FOU QUALITÉ : 1) TypeScript + Build  2) Navigateur Chromium + Clics + Vision
                if (filesWrittenCount > 0 && !buildVerified && buildRepairCount < MAX_BUILD_REPAIRS) {
                  const checkOut = await verifyWorkspaceTypecheckAndBuild(stub, projectId, emit);
                  if (checkOut.ok) {
                    buildVerified = true;
                  } else {
                    buildRepairCount++;
                    toolOk = false;
                    toolResultStr = JSON.stringify({
                      ok: false,
                      error: `Impossible de terminer : TypeScript/Build a échoué (exitCode=${checkOut.exitCode}). Corrige toutes les erreurs puis relance npm run build :\n${checkOut.output.slice(0, 3800)}`,
                    });
                    toolEndSummary = "Build en échec — auto-correction requise";
                    emit("tool_end", { id: tc.id, tool: tc.name, ok: false, summary: toolEndSummary });
                    messages.push({ role: "tool", tool_call_id: tc.id, name: tc.name, content: toolResultStr });
                    continue;
                  }
                }

                if (
                  filesWrittenCount > 0 &&
                  !isPurePythonRequest &&
                  !qaVerified &&
                  qaRepairCount < MAX_QA_REPAIRS &&
                  env.BROWSER
                ) {
                  const report = await runBrowserQaCheck();
                  if (!report.ok) {
                    qaRepairCount++;
                    toolOk = false;
                    toolResultStr = JSON.stringify({
                      ok: false,
                      error: formatQaFeedbackForAgent(report),
                    });
                    toolEndSummary = "Défauts QA détectés — amélioration automatique";
                    emit("tool_end", { id: tc.id, tool: tc.name, ok: false, summary: toolEndSummary });
                    messages.push({ role: "tool", tool_call_id: tc.id, name: tc.name, content: toolResultStr });
                    continue;
                  }
                }

                finalSummary =
                  stripCodeBlocksForChat(String(tc.arguments.summary || "")) ||
                  "Application développée, compilée et vérifiée dans le navigateur.";
                finished = true;
                toolResultStr = JSON.stringify({ ok: true });
                toolEndSummary = "Projet vérifié et validé";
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

            emit("tool_end", { id: tc.id, tool: tc.name, ok: toolOk, summary: toolEndSummary });
            messages.push({ role: "tool", tool_call_id: tc.id, name: tc.name, content: toolResultStr });
          }
        }

        // Garantir que l'aperçu en direct tourne bien avant de rendre la main
        if (filesWrittenCount > 0 && !isPurePythonRequest && !previewStarted) {
          emit("status", { phase: "preview", message: "Lancement du serveur d'aperçu en direct…" });
          await ensureLivePreviewUrl();
        }

        if (currentPlan.length > 0) {
          currentPlan = currentPlan.map((s) => ({ ...s, status: "done" }));
          emit("plan", { title: currentPlanTitle, steps: currentPlan });
        }

        const snapshot = await stub.exportSnapshot(projectId);
        await persistProjectSnapshotToD1(env.DB, {
          projectId,
          userId,
          name: projectName,
          template: isPurePythonRequest ? "python" : template,
          files: snapshot.files,
          sizeBytes: snapshot.totalBytes,
        });

        const totalTokens = Math.max(200, totalPromptTokens + totalCompletionTokens);
        const computedCredits = Math.max(0.02, Math.round((totalTokens / Math.max(100, lastTokensPerCredit)) * 100) / 100);
        const settled = await settleCreditReservation({
          db: env.DB,
          reservation,
          actualCredits: computedCredits,
          totalTokens,
          promptTokens: totalPromptTokens,
          completionTokens: totalCompletionTokens,
          modelLabel: modelId === "agent-delmas" ? `agent-delmas:${lastModelUsed}` : lastModelUsed,
        });

        const finalQa = lastQaReport as BrowserQaReport | null;
        emit("status", { phase: "done", message: "Application prête et vérifiée." });
        emit("done", {
          summary: finalSummary || "Application construite, compilée et vérifiée.",
          filesCount: Object.keys(snapshot.files).length,
          sizeBytes: snapshot.totalBytes,
          stepsExecuted,
          modelDisplay: modelId === "agent-delmas" ? "Agent Delmas" : lastModelUsed,
          previewUrl: previewUrl || null,
          previewPort: previewStarted ? previewPort : null,
          files: snapshot.files,
          qaReport: finalQa
            ? {
                ok: finalQa.ok,
                consoleErrorsCount: finalQa.consoleErrors.length + finalQa.pageErrors.length,
                buttonsTested: finalQa.buttonsTested,
                buttonsReacted: finalQa.buttonsReacted,
                visualScore: finalQa.visualScore,
                visualCritique: finalQa.visualCritique,
                screenshotDataUrl: finalQa.screenshotDataUrl,
              }
            : null,
          credits: {
            spent: settled.actualCredits,
            remaining: settled.remainingCredits,
            giftRemaining: settled.giftRemaining,
            purchasedRemaining: settled.purchasedRemaining,
          },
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
          const computedCredits = Math.max(0.01, Math.round((totalTokens / Math.max(100, lastTokensPerCredit)) * 100) / 100);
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
        emit("error", {
          message: err?.message || "Erreur pendant l'exécution autonome d'Agent Delmas.",
        });
      } finally {
        if (!closed) {
          closed = true;
          try {
            controller.close();
          } catch {}
        }
      }
    },
  });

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

function formatQaFeedbackForAgent(report: BrowserQaReport): string {
  const lines: string[] = [
    "Le test dans le vrai navigateur Chromium (inspect_and_test_preview) a détecté des problèmes à corriger avant de livrer :",
  ];
  if (report.isBlankPage) {
    lines.push("- CRITIQUE : La page rendue est blanche ou affiche l'ErrorBoundary !");
  }
  if (report.pageErrors.length > 0) {
    lines.push(`- Exceptions JS non gérées : ${report.pageErrors.join(" | ")}`);
  }
  if (report.consoleErrors.length > 0) {
    lines.push(`- Erreurs console : ${report.consoleErrors.join(" | ")}`);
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
      "- DESIGN TROP MONOCHROME (NOIR ET BLANC) : le site manque de couleurs de marque ! Personnalise immédiatement :root dans src/index.css (--brand-bg, --brand-surface, --brand-primary, --brand-accent) avec une palette vivante du skill frontend-design-elite, ajoute des halos radiaux .bg-atmosphere et des badges/boutons colorés."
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
    "Corrige ces points avec edit_file/write_file, vérifie avec npm run build, redémarre start_preview() si besoin puis rappelle inspect_and_test_preview()."
  );
  return lines.join("\n");
}

async function verifyWorkspaceTypecheckAndBuild(
  stub: ProjectSandbox,
  projectId: string,
  emit: (ev: SseEventType, data: Record<string, any>) => void
): Promise<{ ok: boolean; exitCode: number; output: string }> {
  const pkg = await stub.readFile("package.json", projectId);
  if (pkg.exists) {
    const nmCheck = await stub.execCommand("[ -d node_modules ] && echo YES || echo NO", projectId, 10_000);
    if (!nmCheck.stdout.includes("YES")) {
      emit("status", { phase: "installing", message: "Installation des packages npm…" });
      emit("terminal", { stream: "cmd", text: "$ npm install --no-audit --no-fund" });
      const inst = await stub.execCommand("npm install --no-audit --no-fund", projectId, 110_000);
      if (inst.stdout.trim()) emit("terminal", { stream: "stdout", text: inst.stdout });
      if (inst.stderr.trim()) emit("terminal", { stream: "stderr", text: inst.stderr });
      if (!inst.ok) {
        return { ok: false, exitCode: inst.exitCode, output: `${inst.stdout}\n${inst.stderr}` };
      }
    }

    // 1. Vérification TypeScript stricte
    emit("status", { phase: "building", message: "Vérification TypeScript (tsc --noEmit)…" });
    emit("terminal", { stream: "cmd", text: "$ npx tsc --noEmit" });
    const tc = await stub.execCommand("npx tsc --noEmit", projectId, 60_000);
    if (!tc.ok) {
      const errOut = `${tc.stdout}\n${tc.stderr}`.trim();
      if (errOut) emit("terminal", { stream: "stderr", text: errOut });
      return { ok: false, exitCode: tc.exitCode, output: errOut };
    }

    // 2. Build Vite complet
    emit("status", { phase: "building", message: "Compilation finale (npm run build)…" });
    emit("terminal", { stream: "cmd", text: "$ npm run build" });
    const build = await stub.execCommand("npm run build", projectId, 110_000);
    if (build.stdout.trim()) emit("terminal", { stream: "stdout", text: build.stdout });
    if (build.stderr.trim()) emit("terminal", { stream: "stderr", text: build.stderr });
    return { ok: build.ok, exitCode: build.exitCode, output: `${build.stdout}\n${build.stderr}` };
  }

  const py = await stub.readFile("main.py", projectId);
  if (py.exists) {
    emit("terminal", { stream: "cmd", text: "$ python3 main.py" });
    const res = await stub.execCommand("python3 main.py", projectId, 30_000);
    if (res.stdout.trim()) emit("terminal", { stream: "stdout", text: res.stdout });
    if (res.stderr.trim()) emit("terminal", { stream: "stderr", text: res.stderr });
    return { ok: res.ok, exitCode: res.exitCode, output: `${res.stdout}\n${res.stderr}` };
  }

  return { ok: true, exitCode: 0, output: "OK" };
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
  if (stage === "installing" || stage === "building" || stage === "preview") {
    plan[idx].status = "done";
    if (plan[idx + 1]) plan[idx + 1].status = "in_progress";
    emit("plan", { title, steps: [...plan] });
  }
}

async function persistProjectSnapshotToD1(
  db: D1Database,
  params: {
    projectId: string;
    userId: string;
    name: string;
    template: string;
    files: Record<string, string>;
    sizeBytes: number;
  }
): Promise<void> {
  try {
    const now = new Date().toISOString();
    const filesJson = JSON.stringify(params.files || {});
    const sizeBytes = Math.max(params.sizeBytes, new TextEncoder().encode(filesJson).byteLength);

    const existing: any = await db
      .prepare("SELECT id FROM dkd_studio_projects WHERE id = ? AND user_id = ? LIMIT 1")
      .bind(params.projectId, params.userId)
      .first()
      .catch(() => null);

    if (existing) {
      await db
        .prepare("UPDATE dkd_studio_projects SET files_json = ?, size_bytes = ?, updated_at = ? WHERE id = ? AND user_id = ?")
        .bind(filesJson, sizeBytes, now, params.projectId, params.userId)
        .run();
    } else {
      await db
        .prepare(`
          INSERT INTO dkd_studio_projects (
            id, user_id, name, description, template, files_json, size_bytes, created_at, updated_at
          ) VALUES (?, ?, ?, '', ?, ?, ?, ?, ?)
        `)
        .bind(params.projectId, params.userId, params.name, params.template, filesJson, sizeBytes, now, now)
        .run();
    }

    const agg: any = await db
      .prepare("SELECT COUNT(*) AS cnt, COALESCE(SUM(size_bytes), 0) AS total FROM dkd_studio_projects WHERE user_id = ?")
      .bind(params.userId)
      .first()
      .catch(() => null);
    const totalBytes = Number(agg?.total || sizeBytes);
    const cnt = Number(agg?.cnt || 1);
    const uname = `sc_${params.userId.toLowerCase().replace(/[^a-z0-9]/g, "_").slice(0, 20)}`;

    await db
      .prepare(`
        INSERT INTO dkd_studio_users (studio_username, studycloud_user_id, workspaces_count, approx_storage_bytes, updated_at)
        VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(studio_username) DO UPDATE SET
          workspaces_count = excluded.workspaces_count,
          approx_storage_bytes = excluded.approx_storage_bytes,
          updated_at = CURRENT_TIMESTAMP
      `)
      .bind(uname, params.userId, cnt, totalBytes)
      .run()
      .catch(() => {});
  } catch {
    // Non-bloquant
  }
}
