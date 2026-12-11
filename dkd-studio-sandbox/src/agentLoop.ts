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
import type { ProjectSandbox } from "./sandboxDo";

const MAX_AGENT_STEPS = 18;
const MAX_AUTO_REPAIRS = 3;

export const AGENT_TOOLS: AgentToolSpec[] = [
  {
    name: "set_plan",
    description:
      "Déclare ou met à jour le plan d'architecture étape par étape avant de commencer à coder (3 à 7 étapes courtes en français).",
    parameters: {
      type: "object",
      properties: {
        title: { type: "string", description: "Titre court du projet ou de la mission." },
        steps: {
          type: "array",
          items: { type: "string" },
          description: "Liste ordonnée des étapes concrètes (ex: 'Initialiser Vite + React + Tailwind', 'Installer les dépendances npm', 'Créer les composants UI', 'Compiler et vérifier 0 erreur', 'Démarrer l’aperçu en direct').",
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
    name: "read_file",
    description: "Lit le contenu complet d'un fichier du projet /workspace.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Chemin relatif (ex: package.json, src/App.tsx)." },
      },
      required: ["path"],
    },
  },
  {
    name: "write_file",
    description:
      "Crée ou remplace intégralement un fichier sur le disque Linux /workspace. Écris TOUJOURS le code complet, propre et sans ellipses.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Chemin relatif du fichier (ex: src/components/Navbar.tsx)." },
        content: { type: "string", description: "Contenu complet du fichier." },
      },
      required: ["path", "content"],
    },
  },
  {
    name: "edit_file",
    description:
      "Modifie chirurgicalement un bloc exact existant dans un fichier (idéal pour corriger un bug sans tout réécrire).",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Chemin relatif du fichier." },
        target: { type: "string", description: "Texte exact existant à remplacer." },
        replacement: { type: "string", description: "Nouveau texte de remplacement." },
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
    name: "run_command",
    description:
      "Exécute une vraie commande bash Linux dans /workspace (ex: 'npm install', 'npm run build', 'npx tsc --noEmit', 'python3 main.py'). Retourne le code de sortie réel, stdout et stderr.",
    parameters: {
      type: "object",
      properties: {
        command: { type: "string", description: "Commande bash à exécuter." },
      },
      required: ["command"],
    },
  },
  {
    name: "start_preview",
    description:
      "Démarre ou redémarre le serveur de développement dans le conteneur Linux (Vite, Node, Python) et rend l'aperçu visuel accessible en direct à l'utilisateur.",
    parameters: {
      type: "object",
      properties: {
        command: {
          type: "string",
          description: "Commande optionnelle (laisse vide pour détection automatique de Vite/React/Node/Python).",
        },
        port: { type: "number", description: "Port optionnel (5173 pour Vite, 3000 pour Node, 8000 pour Python)." },
      },
    },
  },
  {
    name: "finish",
    description:
      "Termine la mission UNIQUEMENT après avoir écrit tous les fichiers complets, vérifié que la compilation (`npm run build` ou `python3`) réussit avec exitCode 0 et démarré l'aperçu.",
    parameters: {
      type: "object",
      properties: {
        summary: {
          type: "string",
          description: "Résumé clair et concis en français (2 à 4 phrases, SANS blocs de code) de ce qui a été construit et vérifié.",
        },
      },
      required: ["summary"],
    },
  },
];

const AUTONOMOUS_AGENT_SYSTEM_PROMPT = `Tu es **Agent Delmas**, un ingénieur logiciel Full-Stack autonome (niveau Replit Agent / Cursor / Antigravity) qui travaille dans une **vraie machine Linux isolée** (\`/workspace\`, Debian Trixie + Node.js 24 + npm + bash + Python).

### TA MÉTHODE DE TRAVAIL OBLIGATOIRE (COMME UN VRAI INGÉNIEUR)
1. **Planifie d'abord** : appelle \`set_plan\` pour annoncer clairement les 4 à 6 étapes de ton travail.
2. **Inspecte si le projet existe déjà** : appelle \`list_files\` (et \`read_file\` si besoin) pour comprendre l'existant.
3. **Construis un VRAI projet complet, jamais un jouet de 2 fichiers** :
   - Pour une application web React moderne, crée une vraie architecture Vite + React 18 + TypeScript + Tailwind CSS + Lucide Icons :
     - \`package.json\` (avec \`react\`, \`react-dom\`, \`lucide-react\`, \`vite\`, \`@vitejs/plugin-react\`, \`tailwindcss\`, \`postcss\`, \`autoprefixer\`, \`typescript\`, \`@types/react\`, \`@types/react-dom\`, et tout package utile comme \`recharts\` si graphiques)
     - \`vite.config.ts\` (avec \`plugins: [react()]\` et \`server: { host: true, allowedHosts: true }\`)
     - \`tailwind.config.js\` et \`postcss.config.js\` (utilisant Tailwind v3 \`tailwindcss: "^3.4.17"\` pour une compatibilité 100% instantanée et fiable)
     - \`index.html\` (avec police Inter/Plus Jakarta Sans via Google Fonts et \`<script type="module" src="/src/main.tsx"></script>\`)
     - \`src/index.css\` (\`@tailwind base; @tailwind components; @tailwind utilities;\` + styles soignés)
     - \`src/main.tsx\`
     - Des composants propres, modulaires et complets dans \`src/components/\`, \`src/data/\`, \`src/types.ts\`, et \`src/App.tsx\` !
   - Écris **TOUS** les fichiers nécessaires un par un avec \`write_file\`. Ne t'arrête JAMAIS après 2 fichiers.
4. **Installe, compile et vérifie réellement dans le Terminal Linux** :
   - Lance \`run_command("npm install --no-audit --no-fund")\` après avoir écrit \`package.json\`.
   - Lance \`run_command("npm run build")\` après avoir écrit tout le code.
   - Si \`npm run build\` échoue, **lis l'erreur exacte**, corrige immédiatement avec \`edit_file\` ou \`write_file\`, puis relance \`npm run build\` jusqu'à obtenir \`exitCode: 0\`.
5. **Démarre l'aperçu en direct** :
   - Appelle \`start_preview()\` pour démarrer le vrai serveur Vite dans la machine Linux.
6. **Termine proprement** :
   - Appelle \`finish(summary)\` uniquement quand le build passe avec 0 erreur et que l'aperçu est prêt.

### EXIGENCE DE DESIGN & QUALITÉ PRODUIT (CONÇU PAR UN HUMAIN)
- Design **professionnel, structuré, moderne, épuré et crédible** (façon Stripe, Linear, Vercel, Notion ou vraie application métier).
- **STRICTEMENT INTERDIT** : pas d'icônes étoiles/étincelles gratuites (\`Sparkles\`), pas de dégradés criards orange/arc-en-ciel, pas de « Lorem ipsum », pas de boutons morts.
- Toutes les fonctionnalités demandées doivent **vraiment fonctionner** (navigation entre vues, recherche, filtres, modales, formulaires, ajout/modification/suppression, persistance \`localStorage\` si pertinent, responsive mobile + ordinateur).
- **RÈGLE CHAT** : Ne mets **JAMAIS** de gros blocs de code dans tes messages texte ou dans \`finish\`. Le code s'écrit uniquement via \`write_file\` / \`edit_file\`. Tes commentaires texte doivent rester brefs (1 phrase d'avancement en français).`;

function stripCodeBlocksForChat(raw: string): string {
  return String(raw || "")
    .replace(/```[\s\S]*?```/g, "")
    .replace(/<tool_call>[\s\S]*?<\/tool_call>/gi, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function summarizeToolAction(toolName: string, args: Record<string, any>): string {
  switch (toolName) {
    case "set_plan":
      return `Planification : ${String(args.title || "Architecture du projet")}`;
    case "list_files":
      return `Inspection des fichiers${args.dir ? ` (${args.dir})` : ""}`;
    case "read_file":
      return `Lecture de ${String(args.path || "fichier")}`;
    case "write_file":
      return `Écriture de ${String(args.path || "fichier")}`;
    case "edit_file":
      return `Modification de ${String(args.path || "fichier")}`;
    case "delete_file":
      return `Suppression de ${String(args.path || "fichier")}`;
    case "run_command":
      return `Commande : ${String(args.command || "").slice(0, 72)}`;
    case "start_preview":
      return "Démarrage du serveur d'aperçu en direct";
    case "finish":
      return "Finalisation du projet";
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

  // 1. Pré-réservation atomique des Crédits IA StudyCloud
  const reserve = await reserveCreditsAtomically({
    db: env.DB,
    userId,
    projectId,
    targetHold: mode === "lite" ? 0.35 : 1.5,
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
      let previewStarted = false;
      let previewUrl = "";
      let previewPort = 5173;
      let repairCount = 0;
      let currentPlan: AgentPlanStep[] = [];
      let currentPlanTitle = projectName;
      let finalSummary = "";

      try {
        emit("status", { phase: "booting", message: "Démarrage de la machine Linux isolée…" });

        const stub = env.PROJECT_SANDBOX.get(env.PROJECT_SANDBOX.idFromName(projectId)) as unknown as ProjectSandbox;

        // Hydrater les fichiers D1 si le conteneur vient de démarrer à froid
        if (initialFiles && Object.keys(initialFiles).length > 0) {
          await stub.hydrateFiles(projectId, initialFiles, false);
        }

        const existingEntries = await stub.listFiles(projectId);
        const existingTree =
          existingEntries.length > 0
            ? existingEntries.map((f) => `- ${f.path} (${f.size} o)`).join("\n")
            : "(Espace /workspace vide — nouveau projet à créer de zéro)";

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

        const modeHint =
          mode === "lite"
            ? "Mode rapide : réalise uniquement la modification ciblée, vérifie la compilation et termine rapidement."
            : mode === "fix"
              ? "Mode correction : identifie l'erreur exacte via read_file/run_command, corrige-la proprement, recompile jusqu'à 0 erreur et vérifie l'aperçu."
              : "Mode Agent Complet : planifie, crée TOUS les fichiers de l'application complète (jamais seulement 2 fichiers), installe les dépendances npm, compile avec 0 erreur et démarre l'aperçu en direct.";

        const initialUserText = `Projet : "${projectName}" (type : ${template})
Directive : ${modeHint}

### FICHIERS ACTUELS DANS /workspace (${existingEntries.length})
${existingTree}

### DEMANDE DE L'UTILISATEUR
${prompt || "Reproduis fidèlement la maquette ci-jointe dans une application web moderne, complète et responsive."}`;

        const messages: LlmTurnMessage[] = [{ role: "system", content: AUTONOMOUS_AGENT_SYSTEM_PROMPT }];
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

        emit("status", { phase: "planning", message: "Agent Delmas analyse votre demande et prépare le plan…" });

        const maxSteps = mode === "lite" ? 8 : MAX_AGENT_STEPS;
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
          totalPromptTokens += turn.promptTokens || 1200;
          totalCompletionTokens += turn.completionTokens || 450;
          anyWorkDone = true;

          const cleanNarration = stripCodeBlocksForChat(turn.text);
          if (cleanNarration && turn.toolCalls.length > 0) {
            emit("thought", { text: cleanNarration.slice(0, 350) });
          }

          // Aucun outil appelé -> vérifier si le projet est prêt ou si on doit forcer build + preview
          if (turn.toolCalls.length === 0) {
            if (filesWrittenCount > 0 && !buildVerified && repairCount < MAX_AUTO_REPAIRS) {
              const checkOut = await verifyWorkspaceBuild(stub, projectId, emit);
              if (checkOut.ok) {
                buildVerified = true;
              } else {
                repairCount++;
                emit("status", {
                  phase: "fixing",
                  message: `Erreur détectée à la compilation — correction autonome (${repairCount}/${MAX_AUTO_REPAIRS})…`,
                });
                messages.push({ role: "assistant", content: cleanNarration || "Je vérifie la compilation." });
                messages.push({
                  role: "user",
                  content: `La vérification automatique a échoué (exitCode=${checkOut.exitCode}). Corrige les erreurs avec edit_file/write_file puis relance run_command("npm run build") :\n\n${checkOut.output.slice(0, 4000)}`,
                });
                continue;
              }
            }
            finalSummary = cleanNarration || finalSummary || "Tâche terminée.";
            finished = true;
            break;
          }

          // Enregistrer le tour assistant avec ses appels d'outils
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

          // Exécuter chaque outil demandé séquentiellement dans la vraie machine Linux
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
              if (tc.name === "set_plan") {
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
                toolEndSummary = `Plan défini (${currentPlan.length} étapes)`;
              } else if (tc.name === "list_files") {
                const files = await stub.listFiles(projectId, String(tc.arguments.dir || ""));
                toolResultStr = JSON.stringify({ ok: true, count: files.length, files });
                toolEndSummary = `${files.length} fichier(s) dans /workspace`;
              } else if (tc.name === "read_file") {
                const path = String(tc.arguments.path || "");
                const f = await stub.readFile(path, projectId);
                toolResultStr = f.exists
                  ? JSON.stringify({ ok: true, path, size: f.size, content: f.content.slice(0, 24000) })
                  : JSON.stringify({ ok: false, path, error: "Fichier introuvable" });
                toolOk = f.exists;
                toolEndSummary = f.exists ? `Lu : ${path}` : `Introuvable : ${path}`;
              } else if (tc.name === "write_file") {
                const path = String(tc.arguments.path || "");
                const content = String(tc.arguments.content ?? "");
                emit("status", { phase: "coding", message: `Écriture de ${path}…` });
                const wr = await stub.writeFile(path, content, projectId);
                filesWrittenCount++;
                buildVerified = false;
                emit("file_write", { path: wr.path, content, action: "create", size: wr.size });
                advancePlanProgress(currentPlan, "coding", emit, currentPlanTitle);
                toolResultStr = JSON.stringify({ ok: true, path: wr.path, size: wr.size });
                toolEndSummary = `Écrit : ${wr.path} (${wr.size} o)`;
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
              } else if (tc.name === "run_command") {
                const command = String(tc.arguments.command || "").trim();
                const isInstall = /\b(npm\s+i|npm\s+install|pip\s+install|yarn|pnpm|bun\s+install)\b/i.test(command);
                const isBuild = /\b(npm\s+run\s+build|vite\s+build|tsc\b)\b/i.test(command);
                emit("status", {
                  phase: isInstall ? "installing" : isBuild ? "building" : "coding",
                  message: isInstall
                    ? "Installation des dépendances dans le conteneur Linux…"
                    : isBuild
                      ? "Compilation et vérification du projet…"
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
                if (isInstall && res.ok) {
                  advancePlanProgress(currentPlan, "installing", emit, currentPlanTitle);
                }
                toolResultStr = JSON.stringify({
                  ok: res.ok,
                  exitCode: res.exitCode,
                  durationMs: res.durationMs,
                  stdout: res.stdout.slice(-4500),
                  stderr: res.stderr.slice(-4500),
                });
                toolEndSummary = res.ok
                  ? `Commande réussie (${Math.round(res.durationMs / 100) / 10}s)`
                  : `Erreur commande (exit ${res.exitCode})`;
              } else if (tc.name === "start_preview") {
                emit("status", { phase: "preview", message: "Démarrage du serveur d'aperçu en direct…" });
                const cmdArg = tc.arguments.command ? String(tc.arguments.command) : undefined;
                const portArg = tc.arguments.port ? Number(tc.arguments.port) : undefined;
                const srv = await stub.startDevServer(projectId, cmdArg, portArg);
                toolOk = srv.ok;
                if (srv.logs?.trim()) {
                  emit("terminal", { stream: srv.ok ? "stdout" : "stderr", text: srv.logs });
                }
                if (srv.ok) {
                  previewStarted = true;
                  previewPort = srv.port;
                  const pt = await createPreviewToken(env, projectId, userId);
                  previewUrl = `${workerOrigin}/preview/${projectId}/?pt=${encodeURIComponent(pt)}`;
                  emit("preview_ready", { url: previewUrl, port: srv.port, command: srv.command });
                  advancePlanProgress(currentPlan, "preview", emit, currentPlanTitle);
                }
                toolResultStr = JSON.stringify({
                  ok: srv.ok,
                  port: srv.port,
                  command: srv.command,
                  logs: srv.logs.slice(-2000),
                });
                toolEndSummary = srv.ok
                  ? `Serveur en direct prêt sur le port ${srv.port}`
                  : "Échec du démarrage du serveur d'aperçu";
              } else if (tc.name === "finish") {
                // Garde-fou qualité : vérifier que le projet compile réellement avant d'accepter finish !
                if (filesWrittenCount > 0 && !buildVerified && repairCount < MAX_AUTO_REPAIRS) {
                  const checkOut = await verifyWorkspaceBuild(stub, projectId, emit);
                  if (checkOut.ok) {
                    buildVerified = true;
                  } else {
                    repairCount++;
                    toolOk = false;
                    toolResultStr = JSON.stringify({
                      ok: false,
                      error: `Impossible de terminer : la compilation a échoué (exitCode=${checkOut.exitCode}). Corrige ces erreurs avant d'appeler finish :\n${checkOut.output.slice(0, 3500)}`,
                    });
                    toolEndSummary = "Build en échec — correction automatique requise";
                    emit("tool_end", { id: tc.id, tool: tc.name, ok: false, summary: toolEndSummary });
                    messages.push({ role: "tool", tool_call_id: tc.id, name: tc.name, content: toolResultStr });
                    continue;
                  }
                }
                finalSummary = stripCodeBlocksForChat(String(tc.arguments.summary || "")) || "Application créée et vérifiée.";
                finished = true;
                toolResultStr = JSON.stringify({ ok: true });
                toolEndSummary = "Projet vérifié et prêt";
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

        // Si des fichiers web ont été créés mais que le serveur d'aperçu n'a pas encore été lancé, le démarrer automatiquement !
        if (filesWrittenCount > 0 && !previewStarted) {
          const pkg = await stub.readFile("package.json", projectId);
          const html = await stub.readFile("index.html", projectId);
          if (pkg.exists || html.exists) {
            emit("status", { phase: "preview", message: "Lancement automatique du serveur d'aperçu…" });
            const srv = await stub.startDevServer(projectId);
            if (srv.ok) {
              previewStarted = true;
              previewPort = srv.port;
              const pt = await createPreviewToken(env, projectId, userId);
              previewUrl = `${workerOrigin}/preview/${projectId}/?pt=${encodeURIComponent(pt)}`;
              emit("preview_ready", { url: previewUrl, port: srv.port, command: srv.command });
            }
          }
        }

        // Marquer toutes les étapes du plan terminées
        if (currentPlan.length > 0) {
          currentPlan = currentPlan.map((s) => ({ ...s, status: "done" }));
          emit("plan", { title: currentPlanTitle, steps: currentPlan });
        }

        // Exporter le snapshot complet du disque Linux vers D1 & facturation stockage utilisateur
        const snapshot = await stub.exportSnapshot(projectId);
        await persistProjectSnapshotToD1(env.DB, {
          projectId,
          userId,
          name: projectName,
          template,
          files: snapshot.files,
          sizeBytes: snapshot.totalBytes,
        });

        // Régler atomiquement les Crédits IA StudyCloud selon les vrais tokens consommés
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

        emit("status", { phase: "done", message: "Application prête." });
        emit("done", {
          summary: finalSummary || "Application construite et vérifiée dans votre environnement Linux.",
          filesCount: Object.keys(snapshot.files).length,
          sizeBytes: snapshot.totalBytes,
          stepsExecuted,
          modelDisplay: modelId === "agent-delmas" ? "Agent Delmas" : lastModelUsed,
          previewUrl: previewUrl || null,
          previewPort: previewStarted ? previewPort : null,
          files: snapshot.files,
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
          // Régler au prorata des tokens réellement consommés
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

async function verifyWorkspaceBuild(
  stub: ProjectSandbox,
  projectId: string,
  emit: (ev: SseEventType, data: Record<string, any>) => void
): Promise<{ ok: boolean; exitCode: number; output: string }> {
  const pkg = await stub.readFile("package.json", projectId);
  if (pkg.exists) {
    const nmCheck = await stub.execCommand("[ -d node_modules ] && echo YES || echo NO", projectId, 10_000);
    if (!nmCheck.stdout.includes("YES")) {
      emit("status", { phase: "installing", message: "Installation automatique des packages npm…" });
      emit("terminal", { stream: "cmd", text: "$ npm install --no-audit --no-fund" });
      const inst = await stub.execCommand("npm install --no-audit --no-fund", projectId, 110_000);
      if (inst.stdout.trim()) emit("terminal", { stream: "stdout", text: inst.stdout });
      if (inst.stderr.trim()) emit("terminal", { stream: "stderr", text: inst.stderr });
      if (!inst.ok) {
        return { ok: false, exitCode: inst.exitCode, output: `${inst.stdout}\n${inst.stderr}` };
      }
    }
    emit("status", { phase: "building", message: "Vérification automatique du build (npm run build)…" });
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

    // Synchroniser le poids total sur `dkd_studio_users` (comptabilisé dans Mon Stockage StudyCloud)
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
