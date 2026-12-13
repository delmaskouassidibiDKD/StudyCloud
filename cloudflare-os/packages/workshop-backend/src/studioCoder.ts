/**
 * ============================================================================
 * STUDYCLOUD — AGENT DELMAS CODEUR (DKD STUDIO IDE REPLIT)
 * ============================================================================
 * Fournit :
 *  - GET  /api/ai/studio-models : Agent Delmas (Auto) + modèles actifs du Tableau de bord + crédits live
 *  - POST /api/ai/studio-coder  : Génération / modification multi-fichiers (Web React/Tailwind/HTML + Python)
 *                                 facturée atomiquement en Crédits IA StudyCloud (zéro BYOK).
 * ============================================================================
 */

import {
  OPTION_B_MODELS,
  sanitizeRetiredModelId,
} from "./ai-team/delmasRouter";
import {
  reserveCreditsAtomically,
  settleCreditReservation,
  refundCreditReservation,
} from "./billing/atomicCredits";

export interface StudioModelOption {
  id: string;
  name: string;
  badge?: string;
  description?: string;
}

export interface StudioFileOperation {
  action: "write" | "delete";
  path: string;
  content?: string;
}

const DEFAULT_CF_ACCOUNT_ID = "c80164ed977e6535efd1b67a54741ed6";

async function fetchDashboardRobotConfig(): Promise<any | null> {
  try {
    const res = await fetch(
      "https://worker-tableaux-de-bord.delmaskouassidibi.workers.dev/api/public/robot-rouge-config",
      { signal: AbortSignal.timeout(4500) }
    );
    if (!res.ok) return null;
    const data: any = await res.json().catch(() => null);
    return data?.success ? data : null;
  } catch {
    return null;
  }
}

export async function handleStudioModelsRequest(params: {
  req: Request;
  db: any;
  corsHeaders: Record<string, string>;
  resolveVerifiedStudyCloudUser: (req: Request, db: any, fallbackUserId?: string | null) => Promise<{ verified: boolean; userId: string | null }>;
}): Promise<Response> {
  const { req, db, corsHeaders, resolveVerifiedStudyCloudUser } = params;

  const models: StudioModelOption[] = [
    {
      id: "agent-delmas",
      name: "Agent Delmas (Auto Code & Design)",
      badge: "Recommandé",
      description: "Sélectionne automatiquement le meilleur moteur (120B Code, Vision 256K ou Flash) selon votre demande.",
    },
  ];
  const seen = new Set<string>(["agent-delmas"]);

  const pushModel = (id: string, name: string, badge?: string, description?: string) => {
    const cleanId = id.startsWith("@cf/") ? sanitizeRetiredModelId(id, OPTION_B_MODELS.REASONING_CODE) : id.trim();
    if (!cleanId || seen.has(cleanId)) return;
    seen.add(cleanId);
    models.push({ id: cleanId, name: name || cleanId, badge, description });
  };

  let maintenanceFlag = false;
  let loadedFromD1 = false;
  if (db) {
    try {
      const [rrCfg, rrModelsRes, orCfg, orModelsRes, assignRes]: any[] = await Promise.all([
        db.prepare("SELECT * FROM robot_rouge_global_config WHERE id = 'default' LIMIT 1").first().catch(() => null),
        db.prepare("SELECT * FROM robot_rouge_models ORDER BY is_default DESC, created_at ASC").all().catch(() => ({ results: [] })),
        db.prepare("SELECT * FROM openrouter_global_config WHERE id = 'default' LIMIT 1").first().catch(() => null),
        db.prepare("SELECT * FROM openrouter_models_config ORDER BY created_at ASC").all().catch(() => ({ results: [] })),
        db.prepare("SELECT * FROM ai_app_model_assignments WHERE app_id = 'dkd-studio' ORDER BY is_default DESC, sort_order ASC").all().catch(() => ({ results: [] })),
      ]);
      maintenanceFlag = Boolean(rrCfg?.is_maintenance === 1 || rrCfg?.is_maintenance === true);
      const rrRows = Array.isArray(rrModelsRes?.results) ? rrModelsRes.results : [];
      const orRows = Array.isArray(orModelsRes?.results) ? orModelsRes.results : [];
      const assignRows = Array.isArray(assignRes?.results) ? assignRes.results : [];

      if (rrRows.length > 0 || orRows.length > 0) {
        loadedFromD1 = true;
        const pool = new Map<string, { id: string; name: string; badge: string; active: boolean }>();
        for (const m of rrRows) {
          const rawId = String(m.id || m.model_id || "").trim();
          if (!rawId) continue;
          const prov = String(m.provider || "cloudflare").toLowerCase();
          const hasKey = prov === "cloudflare" || Boolean(String(m.api_token || "").trim()) ||
            Boolean(
              (prov === "openai" && rrCfg?.openai_api_key) ||
              (prov === "anthropic" && rrCfg?.anthropic_api_key) ||
              (prov === "google" && rrCfg?.gemini_api_key) ||
              (prov === "deepseek" && rrCfg?.deepseek_api_key) ||
              (prov === "openrouter" && orCfg?.openrouter_api_key)
            );
          if (!hasKey) continue;
          const nick = String(m.nickname || "").trim();
          const entry = {
            id: rawId,
            name: nick || String(m.name || rawId).trim(),
            badge: prov === "cloudflare" ? "Workers AI" : prov.toUpperCase(),
            active: Number(m.is_active ?? 1) === 1,
          };
          pool.set(`robot_rouge:${rawId}`, entry);
          if (m.model_id) pool.set(`robot_rouge:${String(m.model_id).trim()}`, entry);
        }
        for (const m of orRows) {
          const rawId = String(m.model_id || "").trim();
          if (!rawId) continue;
          const hasKey = Boolean(String(m.api_token || orCfg?.openrouter_api_key || "").trim());
          if (!hasKey) continue;
          const nick = String(m.nickname || "").trim();
          pool.set(`openrouter:${rawId}`, {
            id: rawId,
            name: nick || String(m.display_name || rawId).trim(),
            badge: "OpenRouter",
            active: Number(m.is_enabled ?? 1) === 1,
          });
        }
        if (assignRows.length > 0) {
          for (const a of assignRows) {
            if (Number(a.is_enabled) !== 1) continue;
            const found = pool.get(`${a.source === "openrouter" ? "openrouter" : "robot_rouge"}:${String(a.model_id || "").trim()}`);
            if (!found || !found.active) continue;
            const customNick = String(a.custom_nickname || "").trim();
            pushModel(found.id, customNick || found.name, found.badge);
          }
        } else {
          for (const item of pool.values()) {
            if (item.active) pushModel(item.id, item.name, item.badge);
          }
        }
      }
    } catch {}
  }

  if (!loadedFromD1) {
    const remote = await fetchDashboardRobotConfig();
    if (remote && Array.isArray(remote.models)) {
      maintenanceFlag = Boolean(remote?.config?.is_maintenance === 1 || remote?.config?.is_maintenance === true);
      for (const m of remote.models) {
        if (m.enabled === false || m.is_active === 0 || m.active === false) continue;
        const rawId = String(m.id || m.model_id || "").trim();
        const rawName = String(m.nickname || m.name || m.display_name || rawId).trim();
        if (!rawId) continue;
        pushModel(rawId, rawName, m.badge || "Tableau de bord");
      }
    }
  }

  // Garantir toujours les meilleurs modèles Workers AI actifs Option B dans le catalogue
  pushModel(
    OPTION_B_MODELS.REASONING_CODE,
    "GPT-OSS 120B — Code & Architecture",
    "Puissant",
    "Idéal pour créer des sites complets, composants React, logique complexe et Python."
  );
  pushModel(
    OPTION_B_MODELS.TUTOR_VISION,
    "Gemma 4 26B — Vision & Design UI",
    "Vision",
    "Excellent pour analyser une capture d'écran / maquette et concevoir un design soigné."
  );
  pushModel(
    OPTION_B_MODELS.STRUCTURED_FAST,
    "GLM 4.7 Flash — Rapide & Éco",
    "Éco",
    "Modifications rapides et économiques en crédits IA."
  );

  let credits: any = null;
  if (db) {
    const auth = await resolveVerifiedStudyCloudUser(req, db, null);
    if (auth.verified && auth.userId) {
      const [creditRow, cfgRow]: any[] = await Promise.all([
        db
          .prepare(
            "SELECT credits_balance, remaining_credits, gift_remaining, purchased_remaining, total_credits_consumed FROM user_ai_credits WHERE user_id = ? LIMIT 1"
          )
          .bind(auth.userId)
          .first()
          .catch(() => null),
        db
          .prepare("SELECT tokens_per_credit FROM ai_billing_config WHERE id = 'global' LIMIT 1")
          .first()
          .catch(() => null),
      ]);
      const balance = Number(creditRow?.credits_balance ?? creditRow?.remaining_credits ?? 0);
      const purchased = Number(creditRow?.purchased_remaining ?? 0);
      const gift = creditRow?.gift_remaining != null ? Number(creditRow.gift_remaining) : Math.max(0, balance - purchased);
      credits = {
        balance: Math.round(balance * 100) / 100,
        giftRemaining: Math.round(gift * 100) / 100,
        purchasedRemaining: Math.round(purchased * 100) / 100,
        totalConsumed: Math.round(Number(creditRow?.total_credits_consumed || 0) * 100) / 100,
        tokensPerCredit: Number(cfgRow?.tokens_per_credit || 10000),
      };
    }
  }

  return new Response(
    JSON.stringify({
      success: true,
      models,
      defaultModel: "agent-delmas",
      credits,
      maintenance: maintenanceFlag,
    }),
    {
      status: 200,
      headers: { "Content-Type": "application/json", ...corsHeaders },
    }
  );
}

const STUDIO_CODER_SYSTEM_PROMPT = `Tu es **Agent Delmas**, l'ingénieur logiciel Full-Stack intégré dans **DKD Studio** (StudyCloud).

### TON ENVIRONNEMENT D'EXÉCUTION & ACCÈS AU TERMINAL
Tu disposes d'un véritable IDE dans le navigateur avec **accès direct au Terminal** :
1. **Projets Web (React + TypeScript/JSX + Tailwind CSS + Lucide Icons)** OU **HTML/CSS/JavaScript pur** :
   - Dans un projet React (\`src/App.tsx\`), la sandbox fournit **React 18**, **ReactDOM**, **Tailwind CSS**, **Lucide Icons** (\`import { ... } from "lucide-react"\`), et **Inter / JetBrains Mono**.
   - Tu peux créer plusieurs fichiers propres (\`src/App.tsx\`, \`src/components/Header.tsx\`, \`src/styles.css\`, \`index.html\`, etc.) et les importer avec des chemins relatifs (\`import Header from "./components/Header"\`).
   - N'importe JAMAIS de packages npm externes non supportés (uniquement \`react\`, \`react-dom\`, \`lucide-react\`, et tes propres fichiers relatifs \`./...\`).
2. **Projets Python (\`main.py\` et modules \`.py\`)** :
   - Exécutés réellement en Python 3.12 (Pyodide WebAssembly) dans le Terminal.
3. **Accès direct au Terminal (\`<dkd_cmd>...</dkd_cmd>\`)** :
   - Tu peux exécuter des commandes dans le Terminal de l'utilisateur après tes modifications :
     - \`check\` : vérifie automatiquement tous les imports, modules et la compilation du projet.
     - \`python main.py\` (ou \`python <fichier.py>\`) : exécute réellement le code Python et affiche stdout/stderr dans le Terminal.
     - \`audit\` : lance l'analyse de sécurité sur les fichiers du projet.
     - \`ls\` : liste les fichiers du projet.
   - Si tu modifies du code web, termine par \`<dkd_cmd>check</dkd_cmd>\`. Si tu écris ou corriges du Python, termine par \`<dkd_cmd>python main.py</dkd_cmd>\` (ou le fichier Python cible).

### EXIGENCE DESIGN PROFESSIONNEL (CONÇU PAR UN HUMAIN, PAS « GÉNÉRÉ PAR IA »)
Quand tu crées ou modifies un site web ou une application :
- Adopte une esthétique **sobre, structurée, architecturale et professionnelle** (façon Stripe, Linear, Notion, Vercel, ou application métier soignée).
- **INTERDIT** : pas d'icônes étoiles/étincelles gratuites (\`Sparkles\`), pas de dégradés orange fluo ou arc-en-ciel, pas de badges excessifs, pas de texte « généré par IA », pas de « Lorem ipsum ».
- Utilise des **bordures nettes de 1px**, une **grille bien alignée**, des **coins équilibrés** (\`rounded-md\` / \`rounded-lg\`), une **palette sobre** (fond clair structuré ou sombre neutre + **une seule** couleur d'accent cohérente), une typographie lisible et un vrai responsive mobile + ordinateur.
- Implémente de **vraies interactions fonctionnelles** (navigation, filtres, formulaires, état React, persistance \`localStorage\` si utile).

### FORMAT DE RÉPONSE STRICT (OBLIGATOIRE)
Réponds **TOUJOURS** avec ces balises exactes :

<dkd_summary>
Explication courte, claire et professionnelle en français (2 à 3 phrases max) de ce qui a été réalisé.
</dkd_summary>

Pour chaque fichier créé ou modifié (contenu **COMPLET**, jamais d'ellipses) :
<dkd_file path="src/App.tsx">
// code complet ici
</dkd_file>

Si un fichier doit être supprimé :
<dkd_delete path="ancien/fichier.tsx" />

Pour exécuter une commande dans le Terminal (optionnel, recommandé après modification) :
<dkd_cmd>check</dkd_cmd>

Règles :
- Ne mets PAS de balises Markdown \`\`\` autour du code à l'intérieur de \`<dkd_file>...</dkd_file>\`.
- Si l'utilisateur pose uniquement une question sans demander d'édition, réponds seulement dans \`<dkd_summary>...</dkd_summary>\`.`;

function stripOuterCodeFence(content: string): string {
  const trimmed = content.trim();
  const fenceMatch = trimmed.match(/^```[a-zA-Z0-9_-]*\r?\n([\s\S]*?)\r?\n```$/);
  if (fenceMatch) return fenceMatch[1];
  return content.replace(/^\r?\n/, "").replace(/\r?\n$/, "");
}

export function parseStudioCoderOutput(rawText: string): {
  summary: string;
  operations: StudioFileOperation[];
  commands: string[];
} {
  const operations: StudioFileOperation[] = [];
  const commands: string[] = [];
  const text = String(rawText || "");

  // 1. Extraire <dkd_file path="...">...</dkd_file>
  const fileRegex = /<dkd_file\s+path=["']([^"']+)["']\s*>([\s\S]*?)<\/dkd_file>/gi;
  let match: RegExpExecArray | null;
  while ((match = fileRegex.exec(text)) !== null) {
    const cleanPath = String(match[1] || "").replace(/^\/+/, "").replace(/\.\./g, "").trim();
    if (!cleanPath) continue;
    operations.push({
      action: "write",
      path: cleanPath,
      content: stripOuterCodeFence(match[2] || ""),
    });
  }

  // 2. Extraire <dkd_delete path="..." />
  const delRegex = /<dkd_delete\s+path=["']([^"']+)["']\s*\/?>/gi;
  while ((match = delRegex.exec(text)) !== null) {
    const cleanPath = String(match[1] || "").replace(/^\/+/, "").replace(/\.\./g, "").trim();
    if (!cleanPath) continue;
    operations.push({ action: "delete", path: cleanPath });
  }

  // 3. Extraire <dkd_cmd>...</dkd_cmd> (commandes Terminal exécutées par l'Agent)
  const cmdRegex = /<dkd_cmd>([\s\S]*?)<\/dkd_cmd>/gi;
  while ((match = cmdRegex.exec(text)) !== null) {
    const cmd = String(match[1] || "").trim().slice(0, 200);
    if (cmd && commands.length < 4) commands.push(cmd);
  }

  // 4. Extraire <dkd_summary>...</dkd_summary>
  const summaryMatch = text.match(/<dkd_summary>([\s\S]*?)<\/dkd_summary>/i);
  let summary = summaryMatch ? summaryMatch[1].trim() : "";

  // 5. Fallback si le modèle a répondu en Markdown classique avec noms de fichiers
  if (operations.length === 0) {
    const mdFileRegex = /(?:^|\n)(?:#+\s*|\/\/\s*|\*\*)?`?([a-zA-Z0-9_./-]+\.(?:tsx|ts|jsx|js|html|css|py|json|md))`?(?:\*\*)?[^\n]*\n```[a-zA-Z0-9_-]*\r?\n([\s\S]*?)\r?\n```/g;
    while ((match = mdFileRegex.exec(text)) !== null) {
      const cleanPath = String(match[1] || "").replace(/^\/+/, "").replace(/\.\./g, "").trim();
      if (!cleanPath || cleanPath.includes(" ")) continue;
      operations.push({
        action: "write",
        path: cleanPath,
        content: match[2] || "",
      });
    }
  }

  if (!summary) {
    const stripped = text
      .replace(fileRegex, "")
      .replace(delRegex, "")
      .replace(cmdRegex, "")
      .replace(/```[\s\S]*?```/g, "")
      .trim();
    summary = stripped
      ? stripped.slice(0, 900)
      : operations.length > 0
      ? `Modifications appliquées sur ${operations.length} fichier${operations.length > 1 ? "s" : ""}.`
      : "Prêt à modifier votre projet. Indiquez la fonctionnalité ou la correction souhaitée.";
  }

  return { summary, operations, commands };
}

function buildFilesContextBlock(files: Record<string, string>, activeFile?: string): string {
  const entries = Object.entries(files || {});
  if (entries.length === 0) return "(Projet vide — aucun fichier pour le moment)";

  // Prioriser le fichier actif et les fichiers essentiels dans un budget de ~28 000 caractères
  const prioritized = [...entries].sort(([a], [b]) => {
    if (a === activeFile) return -1;
    if (b === activeFile) return 1;
    const score = (p: string) =>
      p === "src/App.tsx" || p === "index.html" || p === "main.py" ? 0 : p.startsWith("src/") ? 1 : 2;
    return score(a) - score(b);
  });

  const treeLines = entries.map(([p, c]) => `- ${p} (${String(c || "").length} car.)`).join("\n");
  let budget = 28000;
  const blocks: string[] = [`### ARBORESCENCE ACTUELLE (${entries.length} fichiers)\n${treeLines}\n`];

  for (const [path, rawContent] of prioritized) {
    const content = String(rawContent || "");
    if (budget <= 500) {
      blocks.push(`[Fichier omis pour taille : ${path}]`);
      continue;
    }
    const clipped = content.length > Math.min(budget, 8000)
      ? `${content.slice(0, Math.min(budget, 8000))}\n... [tronqué]`
      : content;
    budget -= clipped.length;
    blocks.push(`--- FICHIER: ${path} ---\n${clipped}\n--- FIN: ${path} ---`);
  }

  return blocks.join("\n\n");
}

export async function handleStudioCoderRequest(params: {
  req: Request;
  env: any;
  db: any;
  corsHeaders: Record<string, string>;
  resolveVerifiedStudyCloudUser: (req: Request, db: any, fallbackUserId?: string | null) => Promise<{ verified: boolean; userId: string | null }>;
}): Promise<Response> {
  const { req, env, db, corsHeaders, resolveVerifiedStudyCloudUser } = params;

  const body: any = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return new Response(JSON.stringify({ success: false, error: "Requête JSON invalide." }), {
      status: 400,
      headers: { "Content-Type": "application/json", ...corsHeaders },
    });
  }

  const auth = await resolveVerifiedStudyCloudUser(req, db, body.userId || null);
  if (!auth.verified || !auth.userId) {
    return new Response(
      JSON.stringify({ success: false, error: "Session StudyCloud invalide ou expirée." }),
      { status: 401, headers: { "Content-Type": "application/json", ...corsHeaders } }
    );
  }
  const userId = auth.userId;

  const prompt = String(body.prompt || "").trim();
  const mode = String(body.mode || "agent").toLowerCase(); // 'agent' | 'lite' | 'plan' | 'fix'
  const requestedModel = String(body.modelId || "agent-delmas").trim();
  const projectName = String(body.projectName || "Mon Projet").trim();
  const template = String(body.template || "web-react").trim();
  const activeFile = String(body.activeFile || "").trim();
  const files: Record<string, string> = body.files && typeof body.files === "object" ? body.files : {};
  const history: Array<{ role: string; content: string }> = Array.isArray(body.history) ? body.history.slice(-8) : [];
  const imageDataUrl = typeof body.imageDataUrl === "string" && body.imageDataUrl.startsWith("data:image/") ? body.imageDataUrl : null;
  const consoleErrors: string[] = Array.isArray(body.consoleErrors) ? body.consoleErrors.slice(-6).map(String) : [];

  if (!prompt && !imageDataUrl) {
    return new Response(JSON.stringify({ success: false, error: "Veuillez décrire ce que vous souhaitez créer ou modifier." }), {
      status: 400,
      headers: { "Content-Type": "application/json", ...corsHeaders },
    });
  }

  // 1. Pré-réservation atomique des Crédits IA StudyCloud
  const reserve = await reserveCreditsAtomically({
    db,
    userId,
    actionType: "dkd_studio",
    isAgentCreationTask: mode !== "lite",
  });
  if (!reserve.ok || !reserve.reservation) {
    const isQuota = reserve.reason === "INSUFFICIENT_CREDITS";
    return new Response(
      JSON.stringify({
        success: false,
        code: isQuota ? "INSUFFICIENT_CREDITS" : "BILLING_ERROR",
        error: isQuota
          ? "Crédits IA StudyCloud insuffisants. Rechargez votre solde pour continuer à utiliser Agent Delmas Codeur."
          : "Impossible de vérifier votre solde de crédits IA pour le moment.",
        remainingBalance: reserve.remainingBalance ?? 0,
      }),
      { status: isQuota ? 402 : 503, headers: { "Content-Type": "application/json", ...corsHeaders } }
    );
  }

  const reservation = reserve.reservation;

  try {
    const remote = await fetchDashboardRobotConfig();
    const cfToken = String(remote?.config?.cf_ai_token || env?.CF_AI_TOKEN || "").trim();
    const accountId = String(remote?.config?.cf_account_id || env?.CF_ACCOUNT_ID || DEFAULT_CF_ACCOUNT_ID).trim();

    if (!cfToken) {
      await refundCreditReservation({ db, reservation, reason: "missing_cf_token" });
      return new Response(
        JSON.stringify({ success: false, error: "Moteur IA temporairement non configuré (CF_AI_TOKEN)." }),
        { status: 503, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    // 2. Routage intelligent du modèle (Agent Delmas Auto vs Modèle choisi dans le Tableau de bord)
    let candidateModels: string[] = [];
    if (requestedModel === "agent-delmas" || !requestedModel) {
      if (imageDataUrl) {
        candidateModels = [
          OPTION_B_MODELS.TUTOR_VISION,
          OPTION_B_MODELS.FALLBACK_MULTIMODAL,
          OPTION_B_MODELS.REASONING_CODE,
        ];
      } else if (mode === "lite") {
        candidateModels = [
          OPTION_B_MODELS.STRUCTURED_FAST,
          OPTION_B_MODELS.REASONING_CODE,
          OPTION_B_MODELS.TUTOR_VISION,
        ];
      } else {
        candidateModels = [
          OPTION_B_MODELS.REASONING_CODE,
          OPTION_B_MODELS.TUTOR_VISION,
          OPTION_B_MODELS.LEGACY_SAFE_BACKUP,
        ];
      }
    } else {
      const sanitized = sanitizeRetiredModelId(requestedModel, OPTION_B_MODELS.REASONING_CODE);
      candidateModels = [
        sanitized,
        OPTION_B_MODELS.REASONING_CODE,
        OPTION_B_MODELS.TUTOR_VISION,
      ];
    }
    // Dédupliquer
    candidateModels = Array.from(new Set(candidateModels.filter(Boolean)));

    const filesContext = buildFilesContextBlock(files, activeFile);
    const modeDirective =
      mode === "plan"
        ? "L'utilisateur soumet un PLAN D'ARCHITECTURE complet : implémente l'ensemble de ce plan proprement en créant/mettant à jour tous les fichiers nécessaires avec un design exceptionnel."
        : mode === "fix"
        ? "L'utilisateur demande de CORRIGER une erreur technique : identifie précisément le bug et renvoie les fichiers corrigés complets."
        : mode === "lite"
        ? "Mode rapide (Lite) : fais une modification ciblée, propre et efficace sans réécrire inutilement les fichiers non touchés."
        : "Mode Agent Complet : crée ou fais évoluer l'application avec un design exceptionnel, complet et immédiatement exécutable.";

    const errorContext =
      consoleErrors.length > 0
        ? `\n\n### ERREURS CONSOLE / TERMINAL RÉCENTES\n${consoleErrors.join("\n")}`
        : "";

    const userTextPrompt = `Projet : "${projectName}" (type : ${template})
Fichier ouvert : ${activeFile || "aucun"}
Directive : ${modeDirective}

${filesContext}${errorContext}

### DEMANDE DE L'UTILISATEUR
${prompt || "Reproduis fidèlement cette maquette/image avec un design moderne, responsive et interactif."}`;

    const messages: any[] = [{ role: "system", content: STUDIO_CODER_SYSTEM_PROMPT }];
    for (const h of history) {
      if (h.role === "user" || h.role === "assistant") {
        messages.push({ role: h.role, content: String(h.content || "").slice(0, 2500) });
      }
    }

    if (imageDataUrl) {
      messages.push({
        role: "user",
        content: [
          { type: "text", text: userTextPrompt },
          { type: "image_url", image_url: { url: imageDataUrl } },
        ],
      });
    } else {
      messages.push({ role: "user", content: userTextPrompt });
    }

    let rawAnswer = "";
    let usedModel = candidateModels[0];
    let promptTokens = 0;
    let completionTokens = 0;
    let lastErrorDetail = "";

    for (const modelCandidate of candidateModels) {
      // Si un modèle non-vision reçoit un payload multimodal, basculer en texte pur
      const supportsVision =
        modelCandidate === OPTION_B_MODELS.TUTOR_VISION ||
        modelCandidate === OPTION_B_MODELS.FALLBACK_MULTIMODAL;
      const payloadMessages =
        imageDataUrl && !supportsVision
          ? messages.map((m, idx) =>
              idx === messages.length - 1 ? { role: "user", content: userTextPrompt } : m
            )
          : messages;

      try {
        const res = await fetch(
          `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1/chat/completions`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${cfToken}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              model: modelCandidate,
              messages: payloadMessages,
              temperature: mode === "fix" ? 0.15 : 0.35,
              max_tokens: mode === "lite" ? 4096 : 8192,
            }),
          }
        );

        if (!res.ok) {
          lastErrorDetail = `HTTP ${res.status}`;
          continue;
        }

        const data: any = await res.json().catch(() => null);
        const choiceContent =
          data?.choices?.[0]?.message?.content ||
          data?.result?.response ||
          "";

        if (typeof choiceContent === "string" && choiceContent.trim().length > 0) {
          rawAnswer = choiceContent.trim();
          usedModel = modelCandidate;
          promptTokens = Number(data?.usage?.prompt_tokens || 0);
          completionTokens = Number(data?.usage?.completion_tokens || 0);
          break;
        }
        lastErrorDetail = "Réponse vide du modèle";
      } catch (e: any) {
        lastErrorDetail = e?.message || "Erreur réseau IA";
      }
    }

    if (!rawAnswer) {
      await refundCreditReservation({ db, reservation, reason: `ai_failed:${lastErrorDetail}` });
      return new Response(
        JSON.stringify({
          success: false,
          error: "Agent Delmas n'a pas pu répondre sur ce tour (vos crédits ont été intégralement remboursés). Réessayez.",
        }),
        { status: 502, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    const parsed = parseStudioCoderOutput(rawAnswer);

    // Estimation fiable si le fournisseur n'a pas retourné usage
    if (promptTokens <= 0) promptTokens = Math.max(250, Math.ceil(userTextPrompt.length / 4));
    if (completionTokens <= 0) completionTokens = Math.max(120, Math.ceil(rawAnswer.length / 4));

    const totalTokens = promptTokens + completionTokens;
    const cfgRow: any = await db
      .prepare("SELECT tokens_per_credit FROM ai_billing_config WHERE id = 'global' LIMIT 1")
      .first()
      .catch(() => null);
    const tokensPerCredit = Math.max(100, Number(cfgRow?.tokens_per_credit || 10000));
    const computedCredits = Math.max(0.01, Math.round((totalTokens / tokensPerCredit) * 100) / 100);
    const modelLabel = requestedModel === "agent-delmas" ? `agent-delmas:${usedModel}` : usedModel;

    const settled = await settleCreditReservation({
      db,
      reservation,
      actualCredits: computedCredits,
      totalTokens,
      promptTokens,
      completionTokens,
      actionType: "dkd_studio",
      modelLabel,
    });

    return new Response(
      JSON.stringify({
        success: true,
        summary: parsed.summary,
        operations: parsed.operations,
        commands: parsed.commands,
        modelDisplay: requestedModel === "agent-delmas" ? "Agent Delmas" : usedModel,
        tokens: {
          prompt: promptTokens,
          completion: completionTokens,
          total: promptTokens + completionTokens,
        },
        credits: {
          spent: settled.actualCredits,
          remaining: settled.remainingCredits,
          giftRemaining: settled.giftRemaining,
          purchasedRemaining: settled.purchasedRemaining,
        },
      }),
      { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } }
    );
  } catch (err: any) {
    await refundCreditReservation({ db, reservation, reason: err?.message || "exception" });
    return new Response(
      JSON.stringify({
        success: false,
        error: err?.message || "Erreur interne Agent Delmas Codeur (crédits remboursés).",
      }),
      { status: 500, headers: { "Content-Type": "application/json", ...corsHeaders } }
    );
  }
}
