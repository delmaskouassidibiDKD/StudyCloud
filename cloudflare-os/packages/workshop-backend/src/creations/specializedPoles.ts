/**
 * ============================================================================
 * STUDYCLOUD - PÔLES D'AGENTS SPÉCIALISÉS, FAN-OUT PARALLÈLE & RÉPARATION CHIRURGICALE
 * ============================================================================
 * Phase 2 — Architecture Cloud Entreprise (Agent Delmas) :
 *
 *   Pôle 1 — Évaluation & Mémorisation (QCM, Vrai/Faux, Cartes Mémoires)
 *     -> Géré par la boucle Zod Step-1 existante + normalisation déterministe QA.
 *
 *   Pôle 2 — Synthèse & Structuration Visuelle
 *     -> `resume`         : Fan-Out Parallèle 2 branches (Synthèse || Références & Pièges)
 *     -> `carte-mentale`  : Arborescence conceptuelle 4 niveaux (>= 24 nœuds, 0 sommaire)
 *     -> `carte-mentale-2`: Carte Conceptuelle en colonnes riches (CarteMentaleConceptuelle.tsx)
 *     -> `infographie`    : Métriques KPI + Étapes + Points forts + Conclusion (Infographie.tsx)
 *     -> `pdf`            : Polycopié académique multi-chapitres (Fan-Out 2 branches sur longs cours)
 *
 *   Pôle 3 — Épreuves & Rédaction Académique (GPT-OSS 120B prioritaire)
 *     -> `devoir-complet`   : Fan-Out Parallèle 2 branches
 *                             Branche A (Exercice 1 Problème 8 pts) || Branche B (Ex2 QCM 6 pts + Ex3 V/F 6 pts)
 *                             = 20/20 EXACT garanti mathématiquement !
 *     -> `exercices-ecrits` : Fan-Out Parallèle 2 branches
 *                             Branche A (Contexte + Q1..Q4 = 10 pts) || Branche B (Q5..Q8 = 10 pts + Corrigé)
 *                             = 8 × 2,5 pts = 20/20 EXACT !
 *
 *   Pôle 4 — Réparation Chirurgicale (Self-Healing ciblé)
 *     -> Si l'Auditeur Déterministe (0 jeton) repère un défaut localisé (ex: Ex2 incomplet,
 *        ou Partie B du résumé pauvre), SEULE la section défectueuse est régénérée et greffée,
 *        sans jamais jeter les sections déjà validées !
 *
 *   Garantie d'unicité par étudiant :
 *     -> Seule l'ingestion neutre (OCR + Blueprint) est partagée par empreinte SHA-256.
 *     -> Chaque génération injecte un angle pédagogique unique (`uniqueVariationHint`) afin
 *        que chaque étudiant obtienne une création fraîche, originale et unique.
 * ============================================================================
 */

import {
  OPTION_B_MODELS,
  type AgentDelmasRoleConfig,
} from "../ai-team/delmasRouter.js";
import {
  formatBlueprintForPrompt,
  type DocumentBlueprint,
} from "./documentBlueprint.js";
import {
  buildStratifiedDocumentExcerpt,
  normalizeAndRebalanceCreation,
  runDeterministicQaAudit,
  validateCreationDeliverableForBilling,
  type DeterministicQaReport,
} from "./deterministicQa.js";
import type { CreationResult, CreationType } from "./types.js";
import { safeJsonParse } from "./validator.js";

export type CreationPoleName =
  | "pole1_evaluation"
  | "pole2_synthese_visuelle"
  | "pole3_epreuves_redaction";

export interface SpecializedCreationParams {
  creationType: CreationType;
  creationTitle: string;
  docName?: string;
  docContent: string;
  userPrompt: string;
  compactSessionMemory?: string;
  blueprint?: DocumentBlueprint | null;
  progressiveDirective?: string;
  maxItems?: number;
  roleConfig: AgentDelmasRoleConfig;
  cfToken: string;
  accountId: string;
  stripReasoning?: (text: string) => string;
  onProgressStage?: (stage: 3 | 4, customText?: string) => Promise<void> | void;
}

export interface SpecializedCreationResult {
  success: boolean;
  creationResult: CreationResult | null;
  poleName: CreationPoleName;
  modelUsed: string;
  fanOutBranches: number;
  surgicalRepairs: string[];
  qaReport: DeterministicQaReport | null;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

interface TokenCounter {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  modelsUsed: string[];
}

const SPECIALIZED_POLE_TYPES = new Set<CreationType>([
  "questionnaire",
  "questionnaire-test",
  "vrai-ou-faux",
  "vrai-ou-faux-test",
  "carte-memoire",
  "devoir-complet",
  "exercices-ecrits",
  "resume",
  "carte-mentale",
  "carte-mentale-2",
  "infographie",
  "pdf",
]);

export function shouldUseSpecializedPole(creationType: string): boolean {
  return SPECIALIZED_POLE_TYPES.has(creationType as CreationType);
}

/**
 * Génère une légère variation pédagogique unique par génération (sans jamais trahir le document)
 * pour garantir que chaque étudiant reçoive une création fraîche et distincte.
 */
function buildUniqueStudentAngleHint(): string {
  const seed = Math.floor(Math.random() * 90000) + 10000;
  const angles = [
    "Privilégie une approche analytique progressive reliant théorie fondamentale et cas concrets d'examen.",
    "Mets l'accent sur la rigueur méthodologique, les justifications précises et les cas limites du cours.",
    "Formule des énoncés originaux, stimulants et variés en renouvelant l'angle d'interrogation sur les notions clés.",
    "Mets en valeur les liens logiques entre concepts, les contre-exemples pertinents et la clarté de rédaction.",
    "Aborde les notions en commençant par les applications pratiques et les erreurs fréquentes avant la généralisation.",
    "Insiste sur les comparaisons entre concepts proches, les critères de choix et les distinctions subtiles du document.",
    "Varie l'ordre thématique et construis des mises en situation renouvelées (jamais les mêmes exemples déjà traités).",
    "Croise plusieurs parties du document pour faire ressortir la cohérence globale et les pièges d'évaluation.",
  ];
  const chosen = angles[seed % angles.length];
  return `ANGLE PÉDAGOGIQUE UNIQUE #${seed} : ${chosen} Ne répète jamais les formulations ou exercices d'une génération précédente si une mémoire anti-répétition est présente. Interdiction absolue de recopier nos instructions ou d'écrire des termes techniques internes (KaTeX, LaTeX, Palier, Prompt, JSON) dans les textes destinés à l'étudiant.`;
}

/**
 * Détecte si le document est scientifique/mathématique à partir du Blueprint ou d'heuristiques rapides.
 */
export function inferIsScientificDocument(
  blueprint: DocumentBlueprint | null | undefined,
  docName: string,
  docContent: string
): boolean {
  if (blueprint && typeof blueprint.is_scientific_or_math === "boolean") {
    return blueprint.is_scientific_or_math;
  }
  const sample = `${docName || ""}\n${(docContent || "").slice(0, 6000)}`.toLowerCase();
  const stemHits = (
    sample.match(
      /\b(?:math[eé]matiques?|physique|chimie|[eé]lectronique|[eé]lectrotechnique|m[eé]canique|thermodynamique|alg[eè]bre|analyse|d[eé]riv[eé]e|int[eé]grale|matrice|vecteur|probabilit[eé]|statistique|algorithme|circuit|r[eé]sistance|condensateur|transistor|fonction\s+de\s+transfert|[eé]quation\s+diff[eé]rentielle|molaire|cin[eé]tique|bode|millman|laplace|fourier)\b/gi
    ) || []
  ).length;
  return stemHits >= 3;
}

/**
 * Construit un contexte source compact et fidèle (Blueprint + extraits début/fin du cours)
 * pour éviter toute perte sur les TD/exemples en fin de document tout en maîtrisant les tokens.
 */
function buildFocusedSourceContext(params: {
  docName?: string;
  docContent: string;
  blueprint?: DocumentBlueprint | null;
  compactSessionMemory?: string;
  userPrompt: string;
  maxRawChars?: number;
}): string {
  const {
    docName,
    docContent,
    blueprint,
    compactSessionMemory,
    userPrompt,
    maxRawChars = blueprint ? 22000 : 34000,
  } = params;

  const parts: string[] = [];
  if (blueprint) {
    parts.push(formatBlueprintForPrompt(blueprint));
  }

  const trimmed = String(docContent || "").trim();
  if (trimmed.length > 0) {
    const excerpt = buildStratifiedDocumentExcerpt(trimmed, maxRawChars);
    parts.push(`[DOCUMENT SOURCE : « ${docName || "Cours de l'étudiant"} »]\n${excerpt}`);
  } else if (docName) {
    parts.push(`[DOCUMENT SOURCE] : « ${docName} »`);
  }

  if (compactSessionMemory) {
    parts.push(compactSessionMemory.slice(0, 2200));
  }

  // Ne transmettre que les consignes réelles de l'étudiant, jamais les gabarits internes automatiques
  const cleanedUserPrompt = String(userPrompt || "")
    .split("\n")
    .filter((ln) => {
      const t = ln.trim();
      if (!t) return false;
      if (/^(?:Con[çc]ois\s+le\s+support\s+interactif|LANGUE\s+OBLIGATOIRE|R[eé]dige\s+directement\s+un\s+contenu|Consigne\s+sp[eé]cifique\s+de\s+l['’][eé]tudiant\s*:\s*["«]?(?:Extrais\s+l['’]ensemble|Con[çc]ois\s+un|Pr[eé]pare\s+une\s+[eé]preuve))/i.test(t)) {
        return false;
      }
      return true;
    })
    .join(" ")
    .trim();

  if (cleanedUserPrompt.length > 4) {
    parts.push(`[DEMANDE PARTICULIÈRE] : ${cleanedUserPrompt.slice(0, 500)}`);
  }

  return parts.join("\n\n");
}

/**
 * Modèles qui excellent en mode Tool-Calling avec `tool_choice: "required"` et `reasoning_effort: "low"`
 * (benchmark live Cloudflare : gpt-oss-120b = 14.0s, 86.7 neurons, JSON parfait dès le 1er essai !).
 */
function prefersRequiredToolCall(modelId: string): boolean {
  const lower = modelId.toLowerCase();
  return lower.includes("gpt-oss") || lower.includes("glm-4.7");
}

function supportsReasoningEffortLow(modelId: string): boolean {
  const lower = modelId.toLowerCase();
  return lower.includes("gpt-oss") || lower.includes("glm-4.7");
}

/**
 * Exécute un micro-agent structuré avec timeout sécurisé, comptage réel des jetons Cloudflare
 * et bascule automatique entre modèles actifs Option B.
 */
async function callStructuredMicroAgent<T = any>(params: {
  models: string[];
  systemPrompt: string;
  userContent: string;
  toolName: string;
  toolDescription: string;
  toolParameters: Record<string, any>;
  maxTokens?: number;
  timeoutMs?: number;
  cfToken: string;
  accountId: string;
  stripReasoning?: (text: string) => string;
  counter: TokenCounter;
  validateParsed?: (obj: any) => boolean;
}): Promise<{ ok: boolean; data: T | null; modelUsed: string | null }> {
  const {
    models,
    systemPrompt,
    userContent,
    toolName,
    toolDescription,
    toolParameters,
    maxTokens = 3600,
    timeoutMs = 34000,
    cfToken,
    accountId,
    stripReasoning,
    counter,
    validateParsed,
  } = params;

  const uniqueModels = Array.from(new Set(models.filter(Boolean)));
  const url = `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1/chat/completions`;
  const compactSchemaHint = JSON.stringify(toolParameters);

  for (const model of uniqueModels) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const useRequiredTool = prefersRequiredToolCall(model);

    try {
      const payload: Record<string, any> = {
        model,
        messages: [
          {
            role: "system",
            content: useRequiredTool
              ? `${systemPrompt}\n\nPROTOCOLE DE SORTIE : Appelle OBLIGATOIREMENT la fonction "${toolName}" avec un objet JSON strictement conforme au schéma. Zéro texte hors fonction.`
              : `${systemPrompt}\n\nPROTOCOLE DE SORTIE : Réponds EXCLUSIVEMENT par un objet JSON valide brut (zéro texte autour) respectant strictement ce schéma JSON :\n${compactSchemaHint}`,
          },
          { role: "user", content: userContent },
        ],
        max_tokens: maxTokens,
        temperature: 0.55,
      };

      if (supportsReasoningEffortLow(model)) {
        payload.reasoning_effort = "low";
      }

      if (useRequiredTool) {
        payload.tools = [
          {
            type: "function",
            function: {
              name: toolName,
              description: toolDescription,
              parameters: toolParameters,
            },
          },
        ];
        payload.tool_choice = "required";
      }

      const res = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${cfToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      clearTimeout(timer);
      if (!res.ok) continue;

      const json: any = await res.json();
      if (json?.usage) {
        const pt = Math.max(0, Number(json.usage.prompt_tokens || 0));
        const ct = Math.max(0, Number(json.usage.completion_tokens || 0));
        const tt = Math.max(0, Number(json.usage.total_tokens || pt + ct));
        counter.promptTokens += pt;
        counter.completionTokens += ct;
        counter.totalTokens += tt;
      }

      const msg = json?.choices?.[0]?.message;
      let parsed: any = null;

      // 1. Extraction depuis tool_calls si présent
      if (Array.isArray(msg?.tool_calls) && msg.tool_calls.length > 0) {
        const rawArgs = msg.tool_calls[0]?.function?.arguments;
        if (rawArgs && typeof rawArgs === "object") {
          parsed = rawArgs;
        } else if (typeof rawArgs === "string" && rawArgs.trim()) {
          parsed = safeJsonParse(rawArgs);
        }
      }

      // 2. Repli sur message.content si le modèle a renvoyé du JSON directement
      if (!parsed) {
        const rawText = String(msg?.content || msg?.reasoning_content || "").trim();
        if (rawText) {
          const cleaned = stripReasoning ? stripReasoning(rawText) : rawText;
          parsed = safeJsonParse(cleaned);
        }
      }

      if (parsed && typeof parsed === "object") {
        // Certains modèles encapsulent sous une clé racine du même nom que l'outil
        if (parsed[toolName] && typeof parsed[toolName] === "object") {
          parsed = parsed[toolName];
        }
        if (!validateParsed || validateParsed(parsed)) {
          counter.modelsUsed.push(model);
          return { ok: true, data: parsed as T, modelUsed: model };
        }
      }
    } catch {
      clearTimeout(timer);
      // Essaye automatiquement le modèle suivant dans la chaîne
    }
  }

  return { ok: false, data: null, modelUsed: null };
}

function getDisciplineGuardRule(isScientific: boolean, discipline?: string): string {
  if (isScientific) {
    return `DISCIPLINE : ${discipline || "Sciences / Mathématiques / Technique"}.
RÈGLE LATEX : Utilise KaTeX valide ($...$ en ligne, $$...$$ en bloc, \\\\dfrac{a}{b} pour les fractions) avec les EXACTES notations et unités du document. N'invente aucune formule absente du cours.`;
  }
  return `DISCIPLINE NON SCIENTIFIQUE : ${discipline || "Sciences humaines / Droit / Économie / Gestion / Lettres"}.
INTERDICTION ABSOLUE : N'invente AUCUNE formule mathématique artificielle, AUCUN circuit électrique, AUCUN amplificateur opérationnel, AUCUN théorème de Millman/Bode ! Base-toi à 100 % sur les concepts, règles, lois, articles, dates, auteurs, chiffres ou mécanismes réellement présents dans le document.`;
}

// ============================================================================
// PÔLE 3A — DEVOIR COMPLET SUR 20 POINTS (FAN-OUT PARALLÈLE 2 BRANCHES)
// ============================================================================

async function runDevoirEx1Branch(params: {
  sourceContext: string;
  disciplineGuard: string;
  uniqueHint: string;
  creationTitle: string;
  disciplineLabel: string;
  models: string[];
  cfToken: string;
  accountId: string;
  stripReasoning?: (text: string) => string;
  counter: TokenCounter;
  repairFeedback?: string;
}) {
  const sys = `Tu es l'Agent Examinateur (Pôle Épreuves — Branche Exercice 1) de StudyCloud.
Conçois l'EXERCICE 1 (Problème Analytique Original noté sur EXACTEMENT 8 points) d'un Devoir Complet universitaire de très haut niveau, entièrement rédigé en français.
${params.disciplineGuard}
${params.uniqueHint}

EXIGENCES STRICTES POUR L'EXERCICE 1 (8 POINTS) :
- Un titre d'exercice thématique précis (ex: "EXERCICE 1 : Analyse et Étude de Cas sur ... (8 points)").
- Un "problem_statement" riche (>= 200 caractères) : vraie mise en situation originale ou problème structuré avec données/contexte précis inspirés du cours.
- EXACTEMENT 3 questions ouvertes progressives ("questions") dont la somme des points vaut EXACTEMENT 8 :
    * Question 1 : 3 points (compréhension / mise en équation ou cadre théorique)
    * Question 2 : 2.5 points (analyse / démonstration ou calcul d'application)
    * Question 3 : 2.5 points (synthèse critique / cas limite / interprétation)
- Pour CHAQUE question : rédige un "sampleAnswer" complet, rigoureux, étape par étape (>= 120 caractères) digne d'un corrigé officiel.
- Ajoute un bloc "correction": { "steps": "Méthodologie globale de résolution", "examples": ["Point clé de vigilance 1", "Application concrète 2"] }.
${params.repairFeedback ? `\nCORRECTION CHIRURGICALE DEMANDÉE : ${params.repairFeedback}` : ""}`;

  return callStructuredMicroAgent({
    models: params.models,
    systemPrompt: sys,
    userContent: params.sourceContext,
    toolName: "submit_devoir_ex1",
    toolDescription: "Soumet l'Exercice 1 (Problème Analytique sur 8 points) du Devoir Complet.",
    toolParameters: {
      type: "object",
      properties: {
        title: { type: "string", description: "Titre complet du Devoir Surveillé" },
        discipline: { type: "string", description: "Nom exact de la discipline" },
        duree: { type: "string", description: "Durée conseillée (ex: 2h00)" },
        section: {
          type: "object",
          properties: {
            title: { type: "string" },
            problem_statement: { type: "string" },
            questions: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  number: { type: "string" },
                  points: { type: "number" },
                  texte: { type: "string" },
                  sampleAnswer: { type: "string" },
                },
                required: ["texte", "points", "sampleAnswer"],
              },
            },
            correction: {
              type: "object",
              properties: {
                steps: { type: "string" },
                examples: { type: "array", items: { type: "string" } },
              },
            },
          },
          required: ["title", "problem_statement", "questions"],
        },
      },
      required: ["title", "discipline", "section"],
    },
    maxTokens: 3500,
    cfToken: params.cfToken,
    accountId: params.accountId,
    stripReasoning: params.stripReasoning,
    counter: params.counter,
    validateParsed: (obj) => {
      const sec = obj?.section || obj;
      return Array.isArray(sec?.questions) && sec.questions.length >= 2;
    },
  });
}

async function runDevoirEx2Ex3Branch(params: {
  sourceContext: string;
  disciplineGuard: string;
  uniqueHint: string;
  models: string[];
  cfToken: string;
  accountId: string;
  stripReasoning?: (text: string) => string;
  counter: TokenCounter;
  repairFeedback?: string;
}) {
  const sys = `Tu es l'Agent Examinateur (Pôle Épreuves — Branche Exercices 2 & 3) de StudyCloud.
Conçois les EXERCICES 2 (QCM sur 6 points) et 3 (Vrai ou Faux sur 6 points) d'un Devoir Complet universitaire, entièrement rédigés en français.
${params.disciplineGuard}
${params.uniqueHint}

EXIGENCES STRICTES :
1. "section2" — EXERCICE 2 : Questionnaire à Choix Multiples — QCM (6 points) :
   - EXACTEMENT 4 questions pointues couvrant différents piliers du cours (1.5 point chacune = 6 points).
   - Chaque question possède 4 propositions crédibles et distinctes dans "options" (JAMAIS "Option A/B/C/D").
   - Varie "correctIndex" entre 0, 1, 2 et 3.
   - Rédige une "explication" rigoureuse (>= 50 caractères) justifiant la bonne réponse et écartant les pièges.
2. "section3" — EXERCICE 3 : Discrimination Conceptuelle — Vrai ou Faux (6 points) :
   - EXACTEMENT 4 affirmations subtiles (1.5 point chacune = 6 points) testant les nuances, conditions de validité et pièges du document.
   - Équilibre EXACTEMENT 2 affirmations Vraies ("correctValue": true) et 2 affirmations Fausses ("correctValue": false).
   - Rédige une "explication" pédagogique complète (>= 50 caractères) pour chaque affirmation.
${params.repairFeedback ? `\nCORRECTION CHIRURGICALE DEMANDÉE : ${params.repairFeedback}` : ""}`;

  return callStructuredMicroAgent({
    models: params.models,
    systemPrompt: sys,
    userContent: params.sourceContext,
    toolName: "submit_devoir_ex2_ex3",
    toolDescription: "Soumet l'Exercice 2 (4 QCM = 6 pts) et l'Exercice 3 (4 Vrai/Faux = 6 pts).",
    toolParameters: {
      type: "object",
      properties: {
        section2: {
          type: "object",
          properties: {
            title: { type: "string" },
            questions: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  texte: { type: "string" },
                  points: { type: "number" },
                  options: { type: "array", items: { type: "string" } },
                  correctIndex: { type: "number" },
                  explication: { type: "string" },
                },
                required: ["texte", "options", "correctIndex", "explication"],
              },
            },
            correction: {
              type: "object",
              properties: {
                steps: { type: "string" },
                examples: { type: "array", items: { type: "string" } },
              },
            },
          },
          required: ["questions"],
        },
        section3: {
          type: "object",
          properties: {
            title: { type: "string" },
            questions: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  texte: { type: "string" },
                  points: { type: "number" },
                  correctValue: { type: "boolean" },
                  explication: { type: "string" },
                },
                required: ["texte", "correctValue", "explication"],
              },
            },
            correction: {
              type: "object",
              properties: {
                steps: { type: "string" },
                examples: { type: "array", items: { type: "string" } },
              },
            },
          },
          required: ["questions"],
        },
      },
      required: ["section2", "section3"],
    },
    maxTokens: 3600,
    cfToken: params.cfToken,
    accountId: params.accountId,
    stripReasoning: params.stripReasoning,
    counter: params.counter,
    validateParsed: (obj) =>
      Array.isArray(obj?.section2?.questions) &&
      obj.section2.questions.length >= 3 &&
      Array.isArray(obj?.section3?.questions) &&
      obj.section3.questions.length >= 3,
  });
}

// ============================================================================
// PÔLE 3B — EXERCICES ÉCRITS SUR 20 POINTS (FAN-OUT PARALLÈLE 2 BRANCHES)
// ============================================================================

async function runExercicesPartABranch(params: {
  sourceContext: string;
  disciplineGuard: string;
  uniqueHint: string;
  models: string[];
  cfToken: string;
  accountId: string;
  stripReasoning?: (text: string) => string;
  counter: TokenCounter;
  repairFeedback?: string;
}) {
  const sys = `Tu es l'Agent Rédacteur d'Exercices Écrits (Partie A : Mise en situation + Questions 1 à 4) de StudyCloud.
Conçois le début d'une série d'exercices écrits progressifs sur 20 points, 100 % en français et fidèle au document.
${params.disciplineGuard}
${params.uniqueHint}

EXIGENCES STRICTES :
- "title" : Titre thématique précis de la série d'exercices.
- "context" : Mise en situation originale et réaliste (>= 160 caractères) posant le cadre et les données du travail.
- "questions" : EXACTEMENT 4 questions (numérotées 1 à 4, 2.5 points chacune = 10 points) progressives :
    * Q1 : Définition / Identification précise des concepts fondamentaux
    * Q2 : Compréhension des mécanismes / relations du cours
    * Q3 : Application directe sur le contexte proposé
    * Q4 : Analyse comparative ou résolution intermédiaire
- Chaque question DOIT inclure un "sampleAnswer" détaillé et rédigé étape par étape (>= 90 caractères).
${params.repairFeedback ? `\nCORRECTION CHIRURGICALE DEMANDÉE : ${params.repairFeedback}` : ""}`;

  return callStructuredMicroAgent({
    models: params.models,
    systemPrompt: sys,
    userContent: params.sourceContext,
    toolName: "submit_exercices_part_a",
    toolDescription: "Soumet le contexte et les questions 1 à 4 (10 points) des Exercices Écrits.",
    toolParameters: {
      type: "object",
      properties: {
        title: { type: "string" },
        context: { type: "string" },
        questions: {
          type: "array",
          items: {
            type: "object",
            properties: {
              number: { type: "number" },
              text: { type: "string" },
              points: { type: "number" },
              sampleAnswer: { type: "string" },
            },
            required: ["text", "sampleAnswer"],
          },
        },
      },
      required: ["title", "context", "questions"],
    },
    maxTokens: 3200,
    cfToken: params.cfToken,
    accountId: params.accountId,
    stripReasoning: params.stripReasoning,
    counter: params.counter,
    validateParsed: (obj) => Array.isArray(obj?.questions) && obj.questions.length >= 4,
  });
}

async function runExercicesPartBBranch(params: {
  sourceContext: string;
  disciplineGuard: string;
  uniqueHint: string;
  models: string[];
  cfToken: string;
  accountId: string;
  stripReasoning?: (text: string) => string;
  counter: TokenCounter;
  repairFeedback?: string;
}) {
  const sys = `Tu es l'Agent Rédacteur d'Exercices Écrits (Partie B : Questions d'approfondissement 5 à 8 + Corrigé global) de StudyCloud.
Conçois la seconde moitié (questions 5 à 8 sur 10 points) d'une série d'exercices écrits universitaires, 100 % en français.
${params.disciplineGuard}
${params.uniqueHint}

EXIGENCES STRICTES :
- "questions" : EXACTEMENT 4 questions avancées (numérotées 5 à 8, 2.5 points chacune = 10 points) couvrant la seconde moitié et les zones d'ombre du cours :
    * Q5 : Problème d'application approfondie ou étude de cas concret
    * Q6 : Démonstration, calcul critique ou argumentation juridique/économique
    * Q7 : Détection d'erreur, cas limite ou condition de validité
    * Q8 : Question de synthèse transversale type examen final
- Chaque question DOIT inclure un "sampleAnswer" rigoureux et détaillé (>= 100 caractères).
- "correction": { "steps": "Méthode globale de résolution et barème de notation conseillé", "examples": ["Erreur classique à éviter 1", "Conseil méthodologique d'examen 2"] }.
${params.repairFeedback ? `\nCORRECTION CHIRURGICALE DEMANDÉE : ${params.repairFeedback}` : ""}`;

  return callStructuredMicroAgent({
    models: params.models,
    systemPrompt: sys,
    userContent: params.sourceContext,
    toolName: "submit_exercices_part_b",
    toolDescription: "Soumet les questions 5 à 8 (10 points) et le corrigé méthodologique global.",
    toolParameters: {
      type: "object",
      properties: {
        questions: {
          type: "array",
          items: {
            type: "object",
            properties: {
              number: { type: "number" },
              text: { type: "string" },
              points: { type: "number" },
              sampleAnswer: { type: "string" },
            },
            required: ["text", "sampleAnswer"],
          },
        },
        correction: {
          type: "object",
          properties: {
            steps: { type: "string" },
            examples: { type: "array", items: { type: "string" } },
          },
        },
      },
      required: ["questions", "correction"],
    },
    maxTokens: 3400,
    cfToken: params.cfToken,
    accountId: params.accountId,
    stripReasoning: params.stripReasoning,
    counter: params.counter,
    validateParsed: (obj) => Array.isArray(obj?.questions) && obj.questions.length >= 4,
  });
}

// ============================================================================
// PÔLE 2A — FICHE DE RÉSUMÉ ULTRA-COMPLÈTE (FAN-OUT PARALLÈLE 2 BRANCHES)
// ============================================================================

async function runResumePartABranch(params: {
  sourceContext: string;
  disciplineGuard: string;
  uniqueHint: string;
  models: string[];
  cfToken: string;
  accountId: string;
  stripReasoning?: (text: string) => string;
  counter: TokenCounter;
  repairFeedback?: string;
}) {
  const sys = `Tu es l'Agent Synthétiseur Académique (Branche A : Architecture & Développement du Cours) de StudyCloud.
Conçois le cœur structuré d'une Fiche de Résumé universitaire d'exception en français.
${params.disciplineGuard}
${params.uniqueHint}

EXIGENCES STRICTES :
- "title" : Vrai titre académique du cours (jamais un nom de fichier .pdf).
- "theme" : Discipline et thématique précise.
- "overview" : Synthèse globale substantielle (4 à 6 phrases claires posant les enjeux, objectifs et fils conducteurs).
- "sections" : 5 à 7 grandes sections CONCEPTUELLES approfondies couvrant 100 % du document (du début à la fin). Chaque section a :
    * "number" ("1", "2", ...), "heading" (titre conceptuel clair, JAMAIS "Chapitre 1"),
    * "body" (explication pédagogique riche de 3 à 5 phrases),
    * "points" (3 à 5 points clés précis et actionnables).
- "key_takeaways" : 5 points essentiels incontournables à retenir le jour de l'examen.
${params.repairFeedback ? `\nCORRECTION CHIRURGICALE DEMANDÉE : ${params.repairFeedback}` : ""}`;

  return callStructuredMicroAgent({
    models: params.models,
    systemPrompt: sys,
    userContent: params.sourceContext,
    toolName: "submit_resume_part_a",
    toolDescription: "Soumet l'architecture principale (overview, sections profondes, key_takeaways) de la Fiche de Résumé.",
    toolParameters: {
      type: "object",
      properties: {
        title: { type: "string" },
        theme: { type: "string" },
        overview: { type: "string" },
        sections: {
          type: "array",
          items: {
            type: "object",
            properties: {
              number: { type: "string" },
              heading: { type: "string" },
              body: { type: "string" },
              points: { type: "array", items: { type: "string" } },
            },
            required: ["heading", "body", "points"],
          },
        },
        key_takeaways: { type: "array", items: { type: "string" } },
      },
      required: ["title", "theme", "overview", "sections", "key_takeaways"],
    },
    maxTokens: 3500,
    cfToken: params.cfToken,
    accountId: params.accountId,
    stripReasoning: params.stripReasoning,
    counter: params.counter,
    validateParsed: (obj) =>
      typeof obj?.overview === "string" &&
      obj.overview.length >= 60 &&
      Array.isArray(obj?.sections) &&
      obj.sections.length >= 4,
  });
}

async function runResumePartBBranch(params: {
  sourceContext: string;
  disciplineGuard: string;
  isScientific: boolean;
  uniqueHint: string;
  models: string[];
  cfToken: string;
  accountId: string;
  stripReasoning?: (text: string) => string;
  counter: TokenCounter;
  repairFeedback?: string;
}) {
  const formulaInstruction = params.isScientific
    ? `- "formulas" : 4 à 6 formules/théorèmes exacts du document avec "name", "latex" (KaTeX propre), "target_goal", "variables" (unités), "when_to_use", "demonstration_steps" (2-3 étapes concises), "exam_trap".`
    : `- "formulas" : 3 à 5 règles fondamentales, articles de loi, dates majeures ou principes directeurs du document (sans inventer de formules mathématiques !), avec "name" (titre de la règle), "latex" (énoncé synthétique ou référence exacte), "target_goal", "variables" (conditions), "when_to_use", "demonstration_steps" (2-3 étapes d'application), "exam_trap".`;

  const sys = `Tu es l'Agent Référentiel Conceptuel (Branche B de la Fiche de Résumé : Définitions & Formules/Règles) de StudyCloud.
Extrais de manière dense, claire et concise les définitions officielles et formules/règles clés du document en français.
${params.disciplineGuard}
${params.uniqueHint}

EXIGENCES STRICTES :
- "key_definitions" : 6 à 8 définitions académiques rigoureuses et concises ({ "concept", "definition", "objective" }).
${formulaInstruction}
${params.repairFeedback ? `\nCORRECTION CHIRURGICALE DEMANDÉE : ${params.repairFeedback}` : ""}`;

  return callStructuredMicroAgent({
    models: params.models,
    systemPrompt: sys,
    userContent: params.sourceContext,
    toolName: "submit_resume_part_b",
    toolDescription: "Soumet key_definitions (6-8) et formulas/règles (3-6) de la Fiche de Résumé.",
    toolParameters: {
      type: "object",
      properties: {
        key_definitions: {
          type: "array",
          items: {
            type: "object",
            properties: {
              concept: { type: "string" },
              definition: { type: "string" },
              objective: { type: "string" },
            },
            required: ["concept", "definition"],
          },
        },
        formulas: {
          type: "array",
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              latex: { type: "string" },
              target_goal: { type: "string" },
              variables: { type: "string" },
              when_to_use: { type: "string" },
              demonstration_steps: { type: "array", items: { type: "string" } },
              exam_trap: { type: "string" },
            },
            required: ["name", "latex"],
          },
        },
      },
      required: ["key_definitions", "formulas"],
    },
    maxTokens: 2600,
    cfToken: params.cfToken,
    accountId: params.accountId,
    stripReasoning: params.stripReasoning,
    counter: params.counter,
    validateParsed: (obj) => Array.isArray(obj?.key_definitions) && obj.key_definitions.length >= 4,
  });
}

async function runResumePartCBranch(params: {
  sourceContext: string;
  disciplineGuard: string;
  uniqueHint: string;
  models: string[];
  cfToken: string;
  accountId: string;
  stripReasoning?: (text: string) => string;
  counter: TokenCounter;
  repairFeedback?: string;
}) {
  const sys = `Tu es l'Agent Maîtrise d'Examen (Branche C de la Fiche de Résumé : Comparatif, Pièges, Cas Pratique & Rappel Actif) de StudyCloud.
Conçois les outils d'entraînement rapide à l'examen en français, concis et ultra-efficaces.
${params.disciplineGuard}
${params.uniqueHint}

EXIGENCES STRICTES :
- "comparison_table" : Un tableau comparatif éclairant les distinctions clés du cours ({ "headers": [3..4 colonnes], "rows": [3..4 lignes] }).
- "traps_and_tips" : 4 à 6 fiches alternant "type": "trap" (piège classique d'examen) et "type": "tip" (astuce méthodologique), avec "title" et "content" clair.
- "practical_example" : Un cas concret / exercice type entièrement résolu ({ "statement": "Énoncé complet", "resolution_steps": ["Étape 1 : ...", "Étape 2 : ...", "Étape 3 : ..."] }).
- "active_recall" : 4 questions flash d'auto-évaluation ({ "question", "answer" }).
${params.repairFeedback ? `\nCORRECTION CHIRURGICALE DEMANDÉE : ${params.repairFeedback}` : ""}`;

  return callStructuredMicroAgent({
    models: params.models,
    systemPrompt: sys,
    userContent: params.sourceContext,
    toolName: "submit_resume_part_c",
    toolDescription: "Soumet comparison_table, traps_and_tips, practical_example et active_recall.",
    toolParameters: {
      type: "object",
      properties: {
        comparison_table: {
          type: "object",
          properties: {
            headers: { type: "array", items: { type: "string" } },
            rows: { type: "array", items: { type: "array", items: { type: "string" } } },
          },
          required: ["headers", "rows"],
        },
        traps_and_tips: {
          type: "array",
          items: {
            type: "object",
            properties: {
              type: { type: "string", enum: ["trap", "tip"] },
              title: { type: "string" },
              content: { type: "string" },
            },
            required: ["type", "title", "content"],
          },
        },
        practical_example: {
          type: "object",
          properties: {
            statement: { type: "string" },
            resolution_steps: { type: "array", items: { type: "string" } },
          },
          required: ["statement", "resolution_steps"],
        },
        active_recall: {
          type: "array",
          items: {
            type: "object",
            properties: {
              question: { type: "string" },
              answer: { type: "string" },
            },
            required: ["question", "answer"],
          },
        },
      },
      required: ["comparison_table", "traps_and_tips", "practical_example", "active_recall"],
    },
    maxTokens: 2600,
    cfToken: params.cfToken,
    accountId: params.accountId,
    stripReasoning: params.stripReasoning,
    counter: params.counter,
    validateParsed: (obj) =>
      Array.isArray(obj?.traps_and_tips) &&
      obj.traps_and_tips.length >= 2 &&
      Array.isArray(obj?.active_recall) &&
      obj.active_recall.length >= 2,
  });
}

// ============================================================================
// PÔLE 2B — CARTE MENTALE & CARTE CONCEPTUELLE (ARBORESCENCE PROFONDE)
// ============================================================================

async function runMindMapAgent(params: {
  isConceptual: boolean;
  sourceContext: string;
  disciplineGuard: string;
  uniqueHint: string;
  models: string[];
  cfToken: string;
  accountId: string;
  stripReasoning?: (text: string) => string;
  counter: TokenCounter;
  repairFeedback?: string;
}) {
  if (params.isConceptual) {
    const sys = `Tu es l'Agent Architecte de Cartes Conceptuelles (StudyCloud).
Transforme l'intégralité du document en une CARTE CONCEPTUELLE EN COLONNES riche, claire et visuelle en français.
${params.disciplineGuard}
${params.uniqueHint}

EXIGENCES STRICTES :
- "root_title" : Titre central thématique clair et percutant (JAMAIS un nom de fichier).
- "columns" : 4 à 6 grands PILIERS CONCEPTUELS réels couvrant tout le cours (INTERDICTION de "Chapitre 1", "Grand I", "Introduction").
- Chaque pilier possède :
    * "title" (nom du pilier, concis et percutant),
    * "description" (synthèse en 1 à 2 phrases expliquant le rôle de ce pilier),
    * "children" : 3 à 4 cartes conceptuelles détaillées avec "title" (sous-notion), "description" (explication concrète, lien logique, condition ou piège clé en 1-2 phrases) et "formula" (optionnel, formule ou règle clé si pertinent).
${params.repairFeedback ? `\nCORRECTION CHIRURGICALE DEMANDÉE : ${params.repairFeedback}` : ""}`;

    return callStructuredMicroAgent({
      models: params.models,
      systemPrompt: sys,
      userContent: params.sourceContext,
      toolName: "submit_conceptual_map",
      toolDescription: "Soumet la carte conceptuelle en colonnes (4 à 6 piliers, 3 à 4 cartes détaillées par pilier).",
      toolParameters: {
        type: "object",
        properties: {
          root_title: { type: "string" },
          columns: {
            type: "array",
            items: {
              type: "object",
              properties: {
                title: { type: "string" },
                description: { type: "string" },
                children: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      title: { type: "string" },
                      description: { type: "string" },
                      formula: { type: "string" },
                    },
                    required: ["title", "description"],
                  },
                },
              },
              required: ["title", "description", "children"],
            },
          },
        },
        required: ["root_title", "columns"],
      },
      maxTokens: 3600,
      cfToken: params.cfToken,
      accountId: params.accountId,
      stripReasoning: params.stripReasoning,
      counter: params.counter,
      validateParsed: (obj) => Array.isArray(obj?.columns) && obj.columns.length >= 4,
    });
  }

  const sys = `Tu es l'Agent Architecte de Cartes Mentales (StudyCloud).
Construis une CARTE MENTALE HIÉRARCHIQUE À 3 NIVEAUX DE PROFONDEUR en français, couvrant 100 % du document (idées centrales, mécanismes, formules/règles exactes et zones d'ombre d'examen).
${params.disciplineGuard}
${params.uniqueHint}

EXIGENCES STRICTES :
- "root_title" : Vrai titre thématique central du cours (jamais un nom de fichier .pdf).
- "branches" : 5 à 6 GRANDS PILIERS CONCEPTUELS réels (Niveau 1). INTERDICTION STRICTE d'intitulés creux ("Chapitre 1", "Grand I", "Introduction", "Conclusion", "Généralités").
- Chaque pilier (Niveau 1) contient 2 à 4 sous-branches (Niveau 2) dans "children".
- Chaque sous-branche (Niveau 2) contient 2 à 3 feuilles précises (Niveau 3 : définition flash, formule exacte, chiffre/article clé, exemple ou piège d'examen) dans "children".
- Vise au total 28 à 42 nœuds substantiels et concis (max 90 caractères par nœud pour une lecture visuelle parfaite).
${params.repairFeedback ? `\nCORRECTION CHIRURGICALE DEMANDÉE : ${params.repairFeedback}` : ""}`;

  return callStructuredMicroAgent({
    models: params.models,
    systemPrompt: sys,
    userContent: params.sourceContext,
    toolName: "submit_mindmap_tree",
    toolDescription: "Soumet une carte mentale hiérarchique 3 niveaux (>= 5 piliers, >= 28 nœuds).",
    toolParameters: {
      type: "object",
      properties: {
        root_title: { type: "string" },
        branches: {
          type: "array",
          items: {
            type: "object",
            properties: {
              label: { type: "string" },
              children: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    label: { type: "string" },
                    formula: { type: "string" },
                    children: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          label: { type: "string" },
                          formula: { type: "string" },
                        },
                        required: ["label"],
                      },
                    },
                  },
                  required: ["label", "children"],
                },
              },
            },
            required: ["label", "children"],
          },
        },
      },
      required: ["root_title", "branches"],
    },
    maxTokens: 3800,
    cfToken: params.cfToken,
    accountId: params.accountId,
    stripReasoning: params.stripReasoning,
    counter: params.counter,
    validateParsed: (obj) => {
      const br = Array.isArray(obj?.branches) ? obj.branches : obj?.root?.children;
      return Array.isArray(br) && br.length >= 4;
    },
  });
}

// ============================================================================
// PÔLE 2C — INFOGRAPHIE & POLYCOPIÉ PDF (ALIGNÉS 100% FRONTEND)
// ============================================================================

async function runInfographieAgent(params: {
  sourceContext: string;
  disciplineGuard: string;
  uniqueHint: string;
  models: string[];
  cfToken: string;
  accountId: string;
  stripReasoning?: (text: string) => string;
  counter: TokenCounter;
  repairFeedback?: string;
}) {
  const sys = `Tu es l'Agent Designer d'Infographies Pédagogiques de StudyCloud.
Conçois une infographie structurée, percutante et rigoureuse en français à partir du document.
${params.disciplineGuard}
${params.uniqueHint}

EXIGENCES STRICTES (alignées 100 % sur le composant Infographie StudyCloud) :
- "title" : Titre impactant du cours.
- "subtitle" : Sous-titre synthétique (1 phrase).
- "metrics" : 4 indicateurs clés / chiffres / repères essentiels du document ({ "value": "court ex: 4 piliers ou 1804 ou 95%", "label": "explication claire", "color": "blue"|"emerald"|"violet"|"amber" }).
- "steps" : 5 à 6 étapes logiques ou piliers visuels numérotés ({ "number": "01", "title", "description" (2-3 phrases riches), "badge" (mot-clé court), "color": "blue"|"emerald"|"violet"|"amber"|"rose"|"cyan" }).
- "highlights" : 4 encadrés de vigilance ({ "type": "success"|"warning"|"info", "title", "text" }).
- "conclusion" : Synthèse finale mémorable (2-3 phrases).
${params.repairFeedback ? `\nCORRECTION CHIRURGICALE DEMANDÉE : ${params.repairFeedback}` : ""}`;

  return callStructuredMicroAgent({
    models: params.models,
    systemPrompt: sys,
    userContent: params.sourceContext,
    toolName: "submit_infographie",
    toolDescription: "Soumet une infographie complète (metrics, steps, highlights, conclusion).",
    toolParameters: {
      type: "object",
      properties: {
        title: { type: "string" },
        subtitle: { type: "string" },
        metrics: {
          type: "array",
          items: {
            type: "object",
            properties: {
              value: { type: "string" },
              label: { type: "string" },
              color: { type: "string" },
            },
            required: ["value", "label"],
          },
        },
        steps: {
          type: "array",
          items: {
            type: "object",
            properties: {
              number: { type: "string" },
              title: { type: "string" },
              description: { type: "string" },
              badge: { type: "string" },
              color: { type: "string" },
            },
            required: ["number", "title", "description"],
          },
        },
        highlights: {
          type: "array",
          items: {
            type: "object",
            properties: {
              type: { type: "string", enum: ["success", "warning", "info"] },
              title: { type: "string" },
              text: { type: "string" },
            },
            required: ["type", "title", "text"],
          },
        },
        conclusion: { type: "string" },
      },
      required: ["title", "subtitle", "metrics", "steps", "highlights", "conclusion"],
    },
    maxTokens: 3400,
    cfToken: params.cfToken,
    accountId: params.accountId,
    stripReasoning: params.stripReasoning,
    counter: params.counter,
    validateParsed: (obj) =>
      Array.isArray(obj?.steps) && obj.steps.length >= 4 && Array.isArray(obj?.metrics) && obj.metrics.length >= 3,
  });
}

async function runPdfPolycopieAgent(params: {
  sourceContext: string;
  disciplineGuard: string;
  uniqueHint: string;
  models: string[];
  cfToken: string;
  accountId: string;
  stripReasoning?: (text: string) => string;
  counter: TokenCounter;
  repairFeedback?: string;
}) {
  const sys = `Tu es l'Agent Rédacteur de Polycopiés Académiques PDF de StudyCloud.
Rédige un polycopié de révision structuré, clair, profond et prêt à l'impression en français.
${params.disciplineGuard}
${params.uniqueHint}

EXIGENCES STRICTES (alignées 100 % sur le lecteur Pdf.tsx de StudyCloud) :
- "title" : Titre académique complet du polycopié.
- "subtitle" : Discipline, niveau et périmètre du cours.
- "objective" : Objectif pédagogique précis en 2 à 3 phrases.
- "chapters" : 4 à 5 grands chapitres thématiques substantiels couvrant tout le document.
  Chaque chapitre contient :
    * "title" : Titre du chapitre (ex: "I. Fondements et définitions...")
    * "sections" : 2 à 3 sous-sections approfondies avec :
        - "heading" : Sous-titre clair
        - "body" : Explication complète et rigoureuse (3 à 5 phrases, avec formules/règles exactes du cours)
        - "points" : 3 à 5 points clés, exemples ou pièges à retenir
${params.repairFeedback ? `\nCORRECTION CHIRURGICALE DEMANDÉE : ${params.repairFeedback}` : ""}`;

  return callStructuredMicroAgent({
    models: params.models,
    systemPrompt: sys,
    userContent: params.sourceContext,
    toolName: "submit_pdf_polycopie",
    toolDescription: "Soumet le polycopié académique PDF structuré en chapitres et sections.",
    toolParameters: {
      type: "object",
      properties: {
        title: { type: "string" },
        subtitle: { type: "string" },
        objective: { type: "string" },
        chapters: {
          type: "array",
          items: {
            type: "object",
            properties: {
              title: { type: "string" },
              sections: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    heading: { type: "string" },
                    body: { type: "string" },
                    points: { type: "array", items: { type: "string" } },
                  },
                  required: ["heading", "body", "points"],
                },
              },
            },
            required: ["title", "sections"],
          },
        },
      },
      required: ["title", "subtitle", "objective", "chapters"],
    },
    maxTokens: 4200,
    cfToken: params.cfToken,
    accountId: params.accountId,
    stripReasoning: params.stripReasoning,
    counter: params.counter,
    validateParsed: (obj) => Array.isArray(obj?.chapters) && obj.chapters.length >= 3,
  });
}

// ============================================================================
// PÔLE 1 RAPIDE — ÉVALUATION & MÉMORISATION (QCM max 12, VRAI/FAUX max 12, FLASHCARDS)
// Un seul appel structuré rapide (~10-20s) + normalisation + audit QA 0 jeton
// ============================================================================

async function runPole1QcmAgent(params: {
  sourceContext: string;
  disciplineGuard: string;
  uniqueHint: string;
  progressiveDirective?: string;
  maxItems: number;
  creationTitle: string;
  models: string[];
  cfToken: string;
  accountId: string;
  stripReasoning?: (text: string) => string;
  counter: TokenCounter;
  repairFeedback?: string;
}) {
  const cap = Math.max(4, Math.min(12, params.maxItems || 12));
  const targetMin = Math.min(10, cap);
  const systemPrompt = `Tu es l'Agent Pôle 1 (Évaluation QCM) de StudyCloud.
${params.disciplineGuard}
${params.uniqueHint}
${params.progressiveDirective ? `\n${params.progressiveDirective}\n` : ""}
MISSION : Construis un QCM interactif d'élite contenant ${targetMin} à ${cap} questions (${cap} MAXIMUM STRICT — JAMAIS plus de ${cap}).
EXIGENCES STRICTES :
1. 100 % des questions, valeurs, exemples et explications proviennent EXCLUSIVEMENT du texte/visuels fournis.
2. Varie les formes de questions (compréhension fine, application/calcul, cas concret, diagnostic d'erreur, comparaison, piège d'examen) sans jamais répéter la même tournure.
3. Exactement 4 options plausibles et distinctes par question ; répartis aléatoirement "correct_index" entre 0, 1, 2 et 3.
4. Chaque "explanation" est une vraie mini-leçon concise et rigoureuse (35 à 260 car.) expliquant le pourquoi, la formule éventuelle et le piège.
5. INTERDICTION ABSOLUE de recopier des consignes internes ou des mots techniques (Prompt, JSON, KaTeX, Palier).
${params.repairFeedback ? `\nCORRECTION PRIORITAIRE : ${params.repairFeedback}` : ""}`;

  return callStructuredMicroAgent<any>({
    models: params.models,
    systemPrompt,
    userContent: `${params.sourceContext}\n\nGénère maintenant le QCM complet (${targetMin} à ${cap} questions variées, ${cap} MAXIMUM) pour « ${params.creationTitle} ».`,
    toolName: "deliver_qcm_module",
    toolDescription: `Livrer un QCM interactif complet de ${targetMin} à ${cap} questions (max ${cap}).`,
    toolParameters: {
      type: "object",
      properties: {
        title: { type: "string" },
        questions: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              question: { type: "string" },
              options: { type: "array", items: { type: "string" } },
              correct_index: { type: "number" },
              explanation: { type: "string" },
            },
            required: ["question", "options", "correct_index", "explanation"],
          },
        },
      },
      required: ["title", "questions"],
    },
    maxTokens: 3400,
    timeoutMs: 28_000,
    cfToken: params.cfToken,
    accountId: params.accountId,
    stripReasoning: params.stripReasoning,
    counter: params.counter,
    validateParsed: (obj) => Array.isArray(obj?.questions) && obj.questions.length >= 4,
  });
}

async function runPole1VraiFauxAgent(params: {
  sourceContext: string;
  disciplineGuard: string;
  uniqueHint: string;
  progressiveDirective?: string;
  maxItems: number;
  creationTitle: string;
  models: string[];
  cfToken: string;
  accountId: string;
  stripReasoning?: (text: string) => string;
  counter: TokenCounter;
  repairFeedback?: string;
}) {
  const cap = Math.max(4, Math.min(12, params.maxItems || 12));
  const targetMin = Math.min(10, cap);
  const systemPrompt = `Tu es l'Agent Pôle 1 (Évaluation Vrai ou Faux) de StudyCloud.
${params.disciplineGuard}
${params.uniqueHint}
${params.progressiveDirective ? `\n${params.progressiveDirective}\n` : ""}
MISSION : Construis un module Vrai ou Faux d'élite contenant ${targetMin} à ${cap} affirmations (${cap} MAXIMUM STRICT — JAMAIS plus de ${cap}).
EXIGENCES STRICTES :
1. 100 % ancré sur la partie du document fournie (zéro invention externe).
2. Équilibre ~50 % Vrai et ~50 % Faux en variant les formes (règles précises, effets de variation d'un paramètre, calculs rapides, pièges subtils, exceptions).
3. Chaque "explanation" justifie clairement pourquoi l'affirmation est vraie ou corrige précisément l'erreur si elle est fausse (>= 35 car.).
4. INTERDICTION ABSOLUE de recopier des consignes internes ou des mots techniques (Prompt, JSON, KaTeX, Palier).
${params.repairFeedback ? `\nCORRECTION PRIORITAIRE : ${params.repairFeedback}` : ""}`;

  return callStructuredMicroAgent<any>({
    models: params.models,
    systemPrompt,
    userContent: `${params.sourceContext}\n\nGénère maintenant le module Vrai ou Faux (${targetMin} à ${cap} affirmations variées, ${cap} MAXIMUM) pour « ${params.creationTitle} ».`,
    toolName: "deliver_vrai_faux_module",
    toolDescription: `Livrer un module Vrai ou Faux de ${targetMin} à ${cap} affirmations (max ${cap}).`,
    toolParameters: {
      type: "object",
      properties: {
        title: { type: "string" },
        affirmations: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "number" },
              statement: { type: "string" },
              is_true: { type: "boolean" },
              explanation: { type: "string" },
            },
            required: ["statement", "is_true", "explanation"],
          },
        },
      },
      required: ["title", "affirmations"],
    },
    maxTokens: 3000,
    timeoutMs: 28_000,
    cfToken: params.cfToken,
    accountId: params.accountId,
    stripReasoning: params.stripReasoning,
    counter: params.counter,
    validateParsed: (obj) => Array.isArray(obj?.affirmations) && obj.affirmations.length >= 4,
  });
}

async function runPole1FlashcardsAgent(params: {
  sourceContext: string;
  disciplineGuard: string;
  uniqueHint: string;
  progressiveDirective?: string;
  maxItems: number;
  creationTitle: string;
  models: string[];
  cfToken: string;
  accountId: string;
  stripReasoning?: (text: string) => string;
  counter: TokenCounter;
  repairFeedback?: string;
}) {
  const cap = Math.max(6, Math.min(16, params.maxItems || 14));
  const targetMin = Math.min(12, cap);
  const systemPrompt = `Tu es l'Agent Pôle 1 (Cartes Mémoires / Flashcards) de StudyCloud.
${params.disciplineGuard}
${params.uniqueHint}
${params.progressiveDirective ? `\n${params.progressiveDirective}\n` : ""}
MISSION : Construis ${targetMin} à ${cap} flashcards denses (${cap} MAXIMUM) pour mémoriser activement la partie du cours étudiée.
EXIGENCES STRICTES :
1. Recto ("front") : question active précise, formule à retrouver, cas concret ou distinction clé (jamais un titre flou).
2. Verso ("back") : réponse complète, claire, avec formule éventuelle et astuce de mémorisation.
3. "tag" : nom court du sous-thème réel du cours ; "hint" : bref indice mémotechnique optionnel.
4. INTERDICTION ABSOLUE de recopier des consignes internes ou des mots techniques (Prompt, JSON, KaTeX, Palier).
${params.repairFeedback ? `\nCORRECTION PRIORITAIRE : ${params.repairFeedback}` : ""}`;

  return callStructuredMicroAgent<any>({
    models: params.models,
    systemPrompt,
    userContent: `${params.sourceContext}\n\nGénère maintenant ${targetMin} à ${cap} cartes mémoires actives pour « ${params.creationTitle} ».`,
    toolName: "deliver_flashcards_module",
    toolDescription: `Livrer ${targetMin} à ${cap} cartes mémoires (flashcards).`,
    toolParameters: {
      type: "object",
      properties: {
        title: { type: "string" },
        cards: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              front: { type: "string" },
              back: { type: "string" },
              hint: { type: "string" },
              tag: { type: "string" },
            },
            required: ["front", "back", "tag"],
          },
        },
      },
      required: ["title", "cards"],
    },
    maxTokens: 3200,
    timeoutMs: 28_000,
    cfToken: params.cfToken,
    accountId: params.accountId,
    stripReasoning: params.stripReasoning,
    counter: params.counter,
    validateParsed: (obj) => Array.isArray(obj?.cards) && obj.cards.length >= 4,
  });
}

// ============================================================================
// ORCHESTRATEUR UNIFIÉ DES PÔLES SPÉCIALISÉS + RÉPARATION CHIRURGICALE
// ============================================================================

export async function runSpecializedCreationPole(
  params: SpecializedCreationParams
): Promise<SpecializedCreationResult> {
  const {
    creationType,
    creationTitle,
    docName,
    docContent,
    userPrompt,
    compactSessionMemory,
    blueprint,
    progressiveDirective,
    maxItems,
    roleConfig,
    cfToken,
    accountId,
    stripReasoning,
    onProgressStage,
  } = params;

  const notifyStage = async (stage: 3 | 4, text?: string) => {
    try {
      if (onProgressStage) await onProgressStage(stage, text);
    } catch {}
  };

  const isScientific = inferIsScientificDocument(blueprint, docName || "", docContent);
  const disciplineLabel = blueprint?.discipline || (isScientific ? "Sciences & Techniques" : "Étude Académique");
  const disciplineGuard = getDisciplineGuardRule(isScientific, disciplineLabel);
  const uniqueHint = buildUniqueStudentAngleHint();
  const isPole1Eval =
    creationType === "questionnaire" ||
    creationType === "questionnaire-test" ||
    creationType === "vrai-ou-faux" ||
    creationType === "vrai-ou-faux-test" ||
    creationType === "carte-memoire";
  const sourceContext = buildFocusedSourceContext({
    docName,
    docContent,
    blueprint: isPole1Eval && progressiveDirective ? null : blueprint,
    compactSessionMemory,
    userPrompt,
    maxRawChars: isPole1Eval ? 16500 : undefined,
  });

  const counter: TokenCounter = {
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    modelsUsed: [],
  };

  const poleStartedAt = Date.now();
  const canRunSurgicalRepair = () => Date.now() - poleStartedAt < 45_000;

  // Chaînes de modèles spécialisées calibrées sur benchmarks live Cloudflare Workers AI (max 2-3 modèles rapides pour garantir < 45s) :
  // - GPT-OSS 120B (reasoning_effort: "low" + tool_choice: "required") = ~14s, qualité 120B
  // - Llama 3.3 70B Fast (plain JSON) = ~10-14s, 0 thinking bloat, secours ultra-rapide
  const examModels = [
    roleConfig.role_reasoning_model || OPTION_B_MODELS.REASONING_CODE,
    OPTION_B_MODELS.LEGACY_SAFE_BACKUP,
  ];
  const fastRichModels = [
    roleConfig.role_reasoning_model || OPTION_B_MODELS.REASONING_CODE,
    OPTION_B_MODELS.LEGACY_SAFE_BACKUP,
  ];
  const ecoStructuredModels = [
    OPTION_B_MODELS.LEGACY_SAFE_BACKUP,
    roleConfig.role_reasoning_model || OPTION_B_MODELS.REASONING_CODE,
  ];
  const pole1Models = isScientific
    ? [
        roleConfig.role_reasoning_model || OPTION_B_MODELS.REASONING_CODE,
        OPTION_B_MODELS.LEGACY_SAFE_BACKUP,
        roleConfig.role_tutor_model || OPTION_B_MODELS.MULTIMODAL_TUTOR,
      ]
    : [
        OPTION_B_MODELS.LEGACY_SAFE_BACKUP,
        roleConfig.role_reasoning_model || OPTION_B_MODELS.REASONING_CODE,
        roleConfig.role_tutor_model || OPTION_B_MODELS.MULTIMODAL_TUTOR,
      ];

  const poleName: CreationPoleName =
    creationType === "devoir-complet" || creationType === "exercices-ecrits"
      ? "pole3_epreuves_redaction"
      : isPole1Eval
      ? "pole1_evaluation"
      : "pole2_synthese_visuelle";

  let rawCreationData: any = null;
  let fanOutBranches = 1;
  const surgicalRepairs: string[] = [];

  // --------------------------------------------------------------------------
  // 0. PÔLE 1 RAPIDE : QCM / QCM-TEST (max 12), VRAI/FAUX (max 12), FLASHCARDS
  // --------------------------------------------------------------------------
  if (creationType === "questionnaire" || creationType === "questionnaire-test") {
    const cap = Math.max(4, Math.min(12, maxItems || 12));
    const res = await runPole1QcmAgent({
      sourceContext,
      disciplineGuard,
      uniqueHint,
      progressiveDirective,
      maxItems: cap,
      creationTitle,
      models: pole1Models,
      cfToken,
      accountId,
      stripReasoning,
      counter,
    });
    if (res.ok && res.data) {
      await notifyStage(4, "Étape 4/4 • Contrôle qualité QCM & équilibrage des réponses...");
      let norm = normalizeAndRebalanceCreation(creationType, res.data, creationTitle);
      let qa = runDeterministicQaAudit({
        creationType,
        data: norm.data,
        isScientificOrMath: isScientific,
        explicitCount: cap,
      });
      if (!qa.passed && (qa.itemCount < 6 || qa.defects.some((d) => d.code === "PROMPT_LEAK_DETECTED")) && canRunSurgicalRepair()) {
        surgicalRepairs.push("qcm_items");
        const rep = await runPole1QcmAgent({
          sourceContext,
          disciplineGuard,
          uniqueHint,
          progressiveDirective,
          maxItems: cap,
          creationTitle,
          models: [OPTION_B_MODELS.LEGACY_SAFE_BACKUP, ...pole1Models],
          cfToken,
          accountId,
          stripReasoning,
          counter,
          repairFeedback: qa.defects.map((d) => d.message).join(" ; "),
        });
        if (rep.ok && rep.data) {
          norm = normalizeAndRebalanceCreation(creationType, rep.data, creationTitle);
          qa = runDeterministicQaAudit({
            creationType,
            data: norm.data,
            isScientificOrMath: isScientific,
            explicitCount: cap,
          });
        }
      }
      qa.latexFixesApplied = norm.latexFixes;
      return finalizeResult({
        creationType,
        title: norm.data.title || creationTitle,
        data: norm.data,
        chatResponse: `Votre ${creationType === "questionnaire-test" ? "Questionnaire Test" : "QCM interactif"} (${Array.isArray(norm.data.questions) ? norm.data.questions.length : 0} questions) est prêt dans l'espace Création !`,
        poleName,
        fanOutBranches: 1,
        surgicalRepairs,
        qaReport: qa,
        counter,
        fallbackModel: pole1Models[0],
      });
    }
  }

  if (creationType === "vrai-ou-faux" || creationType === "vrai-ou-faux-test") {
    const cap = Math.max(4, Math.min(12, maxItems || 12));
    const res = await runPole1VraiFauxAgent({
      sourceContext,
      disciplineGuard,
      uniqueHint,
      progressiveDirective,
      maxItems: cap,
      creationTitle,
      models: pole1Models,
      cfToken,
      accountId,
      stripReasoning,
      counter,
    });
    if (res.ok && res.data) {
      await notifyStage(4, "Étape 4/4 • Contrôle qualité Vrai ou Faux...");
      let norm = normalizeAndRebalanceCreation(creationType, res.data, creationTitle);
      let qa = runDeterministicQaAudit({
        creationType,
        data: norm.data,
        isScientificOrMath: isScientific,
        explicitCount: cap,
      });
      if (!qa.passed && (qa.itemCount < 6 || qa.defects.some((d) => d.code === "PROMPT_LEAK_DETECTED")) && canRunSurgicalRepair()) {
        surgicalRepairs.push("vf_items");
        const rep = await runPole1VraiFauxAgent({
          sourceContext,
          disciplineGuard,
          uniqueHint,
          progressiveDirective,
          maxItems: cap,
          creationTitle,
          models: [OPTION_B_MODELS.LEGACY_SAFE_BACKUP, ...pole1Models],
          cfToken,
          accountId,
          stripReasoning,
          counter,
          repairFeedback: qa.defects.map((d) => d.message).join(" ; "),
        });
        if (rep.ok && rep.data) {
          norm = normalizeAndRebalanceCreation(creationType, rep.data, creationTitle);
          qa = runDeterministicQaAudit({
            creationType,
            data: norm.data,
            isScientificOrMath: isScientific,
            explicitCount: cap,
          });
        }
      }
      qa.latexFixesApplied = norm.latexFixes;
      return finalizeResult({
        creationType,
        title: norm.data.title || creationTitle,
        data: norm.data,
        chatResponse: `Votre module ${creationType === "vrai-ou-faux-test" ? "Vrai ou Faux (Test)" : "Vrai ou Faux"} (${Array.isArray(norm.data.affirmations) ? norm.data.affirmations.length : 0} affirmations) est prêt dans l'espace Création !`,
        poleName,
        fanOutBranches: 1,
        surgicalRepairs,
        qaReport: qa,
        counter,
        fallbackModel: pole1Models[0],
      });
    }
  }

  if (creationType === "carte-memoire") {
    const cap = Math.max(6, Math.min(16, maxItems || 14));
    const res = await runPole1FlashcardsAgent({
      sourceContext,
      disciplineGuard,
      uniqueHint,
      progressiveDirective,
      maxItems: cap,
      creationTitle,
      models: pole1Models,
      cfToken,
      accountId,
      stripReasoning,
      counter,
    });
    if (res.ok && res.data) {
      await notifyStage(4, "Étape 4/4 • Contrôle qualité des Cartes Mémoires...");
      let norm = normalizeAndRebalanceCreation(creationType, res.data, creationTitle);
      let qa = runDeterministicQaAudit({
        creationType,
        data: norm.data,
        isScientificOrMath: isScientific,
        explicitCount: cap,
      });
      if (!qa.passed && (qa.itemCount < 6 || qa.defects.some((d) => d.code === "PROMPT_LEAK_DETECTED")) && canRunSurgicalRepair()) {
        surgicalRepairs.push("flashcards_items");
        const rep = await runPole1FlashcardsAgent({
          sourceContext,
          disciplineGuard,
          uniqueHint,
          progressiveDirective,
          maxItems: cap,
          creationTitle,
          models: [OPTION_B_MODELS.LEGACY_SAFE_BACKUP, ...pole1Models],
          cfToken,
          accountId,
          stripReasoning,
          counter,
          repairFeedback: qa.defects.map((d) => d.message).join(" ; "),
        });
        if (rep.ok && rep.data) {
          norm = normalizeAndRebalanceCreation(creationType, rep.data, creationTitle);
          qa = runDeterministicQaAudit({
            creationType,
            data: norm.data,
            isScientificOrMath: isScientific,
            explicitCount: cap,
          });
        }
      }
      qa.latexFixesApplied = norm.latexFixes;
      return finalizeResult({
        creationType,
        title: norm.data.title || creationTitle,
        data: norm.data,
        chatResponse: `Vos ${Array.isArray(norm.data.cards) ? norm.data.cards.length : 0} Cartes Mémoires interactives sont prêtes dans l'espace Création !`,
        poleName,
        fanOutBranches: 1,
        surgicalRepairs,
        qaReport: qa,
        counter,
        fallbackModel: pole1Models[0],
      });
    }
  }

  // --------------------------------------------------------------------------
  // 1. DEVOIR COMPLET : FAN-OUT PARALLÈLE 2 BRANCHES (EX1 8pts || EX2+EX3 12pts)
  // --------------------------------------------------------------------------
  if (creationType === "devoir-complet") {
    fanOutBranches = 2;
    const [resEx1, resEx23] = await Promise.all([
      runDevoirEx1Branch({
        sourceContext,
        disciplineGuard,
        uniqueHint,
        creationTitle,
        disciplineLabel,
        models: examModels,
        cfToken,
        accountId,
        stripReasoning,
        counter,
      }),
      runDevoirEx2Ex3Branch({
        sourceContext,
        disciplineGuard,
        uniqueHint,
        models: isScientific ? examModels : ecoStructuredModels,
        cfToken,
        accountId,
        stripReasoning,
        counter,
      }),
    ]);

    if (resEx1.ok || resEx23.ok) {
      const ex1Section = resEx1.data?.section || (resEx1.data?.questions ? resEx1.data : null);
      const ex2Section = resEx23.data?.section2 || null;
      const ex3Section = resEx23.data?.section3 || null;
      rawCreationData = {
        title: resEx1.data?.title || blueprint?.clean_title || creationTitle,
        discipline: resEx1.data?.discipline || disciplineLabel,
        duree: resEx1.data?.duree || "2h00",
        sections: [
          ex1Section || { title: "EXERCICE 1 : Problème Analytique (8 points)", problem_statement: "", questions: [] },
          ex2Section || { title: "EXERCICE 2 : QCM (6 points)", questions: [] },
          ex3Section || { title: "EXERCICE 3 : Vrai ou Faux (6 points)", questions: [] },
        ],
      };

      // Audit QA + Réparation Chirurgicale ciblée (SEULE la branche défectueuse est relancée)
      await notifyStage(4, "Étape 4/4 • Contrôle qualité 20/20 & équilibrage du barème...");
      let norm = normalizeAndRebalanceCreation("devoir-complet", rawCreationData, creationTitle);
      let qa = runDeterministicQaAudit({ creationType: "devoir-complet", data: norm.data, isScientificOrMath: isScientific });

      if (
        !qa.passed &&
        canRunSurgicalRepair() &&
        (qa.repairTargets.includes("ex1") || qa.repairTargets.includes("ex2_ex3") || qa.repairTargets.includes("full_discipline_fix"))
      ) {
        const repairPromises: Array<Promise<void>> = [];
        const repairReason = qa.defects.map((d) => d.message).join(" ; ");

        if (qa.repairTargets.includes("ex1") || qa.repairTargets.includes("full_discipline_fix")) {
          surgicalRepairs.push("ex1");
          repairPromises.push(
            runDevoirEx1Branch({
              sourceContext,
              disciplineGuard,
              uniqueHint,
              creationTitle,
              disciplineLabel,
              models: examModels,
              cfToken,
              accountId,
              stripReasoning,
              counter,
              repairFeedback: repairReason,
            }).then((r) => {
              if (r.ok && (r.data?.section || r.data?.questions)) {
                rawCreationData.sections[0] = r.data.section || r.data;
              }
            })
          );
        }
        if (qa.repairTargets.includes("ex2_ex3") || qa.repairTargets.includes("full_discipline_fix")) {
          surgicalRepairs.push("ex2_ex3");
          repairPromises.push(
            runDevoirEx2Ex3Branch({
              sourceContext,
              disciplineGuard,
              uniqueHint,
              models: examModels,
              cfToken,
              accountId,
              stripReasoning,
              counter,
              repairFeedback: repairReason,
            }).then((r) => {
              if (r.ok && r.data?.section2 && r.data?.section3) {
                rawCreationData.sections[1] = r.data.section2;
                rawCreationData.sections[2] = r.data.section3;
              }
            })
          );
        }
        await Promise.all(repairPromises);
        norm = normalizeAndRebalanceCreation("devoir-complet", rawCreationData, creationTitle);
        qa = runDeterministicQaAudit({ creationType: "devoir-complet", data: norm.data, isScientificOrMath: isScientific });
      }

      qa.latexFixesApplied = norm.latexFixes;
      return finalizeResult({
        creationType,
        title: norm.data.title || creationTitle,
        data: norm.data,
        chatResponse: `J'ai conçu votre Devoir Complet sur 20 points (${norm.data.discipline || disciplineLabel}) dans l'espace Création !`,
        poleName,
        fanOutBranches,
        surgicalRepairs,
        qaReport: qa,
        counter,
        fallbackModel: examModels[0],
      });
    }
  }

  // --------------------------------------------------------------------------
  // 2. EXERCICES ÉCRITS : FAN-OUT PARALLÈLE 2 BRANCHES (Q1..Q4 || Q5..Q8)
  // --------------------------------------------------------------------------
  if (creationType === "exercices-ecrits") {
    fanOutBranches = 2;
    const [resA, resB] = await Promise.all([
      runExercicesPartABranch({
        sourceContext,
        disciplineGuard,
        uniqueHint,
        models: examModels,
        cfToken,
        accountId,
        stripReasoning,
        counter,
      }),
      runExercicesPartBBranch({
        sourceContext,
        disciplineGuard,
        uniqueHint,
        models: isScientific ? examModels : fastRichModels,
        cfToken,
        accountId,
        stripReasoning,
        counter,
      }),
    ]);

    if (resA.ok || resB.ok) {
      let qA = Array.isArray(resA.data?.questions) ? resA.data.questions.slice(0, 4) : [];
      let qB = Array.isArray(resB.data?.questions) ? resB.data.questions.slice(0, 4) : [];
      rawCreationData = {
        title: resA.data?.title || blueprint?.clean_title || creationTitle,
        context: resA.data?.context || "",
        questions: [...qA, ...qB],
        correction: resB.data?.correction || { steps: "", examples: [] },
      };

      await notifyStage(4, "Étape 4/4 • Contrôle qualité 20/20 & validation KaTeX...");
      let norm = normalizeAndRebalanceCreation("exercices-ecrits", rawCreationData, creationTitle);
      let qa = runDeterministicQaAudit({ creationType: "exercices-ecrits", data: norm.data, isScientificOrMath: isScientific });

      if (!qa.passed && qa.repairTargets.length > 0 && canRunSurgicalRepair()) {
        const repairReason = qa.defects.map((d) => d.message).join(" ; ");
        const repairTasks: Array<Promise<void>> = [];

        if (qa.repairTargets.includes("exercices_q1_4") || qa.repairTargets.includes("full_discipline_fix")) {
          surgicalRepairs.push("exercices_q1_4");
          repairTasks.push(
            runExercicesPartABranch({
              sourceContext,
              disciplineGuard,
              uniqueHint,
              models: examModels,
              cfToken,
              accountId,
              stripReasoning,
              counter,
              repairFeedback: repairReason,
            }).then((r) => {
              if (r.ok && Array.isArray(r.data?.questions)) {
                qA = r.data.questions.slice(0, 4);
                if (r.data.context) rawCreationData.context = r.data.context;
                if (r.data.title) rawCreationData.title = r.data.title;
              }
            })
          );
        }
        if (qa.repairTargets.includes("exercices_q5_8") || qa.repairTargets.includes("full_discipline_fix")) {
          surgicalRepairs.push("exercices_q5_8");
          repairTasks.push(
            runExercicesPartBBranch({
              sourceContext,
              disciplineGuard,
              uniqueHint,
              models: examModels,
              cfToken,
              accountId,
              stripReasoning,
              counter,
              repairFeedback: repairReason,
            }).then((r) => {
              if (r.ok && Array.isArray(r.data?.questions)) {
                qB = r.data.questions.slice(0, 4);
                if (r.data.correction) rawCreationData.correction = r.data.correction;
              }
            })
          );
        }
        await Promise.all(repairTasks);
        rawCreationData.questions = [...qA, ...qB];
        norm = normalizeAndRebalanceCreation("exercices-ecrits", rawCreationData, creationTitle);
        qa = runDeterministicQaAudit({ creationType: "exercices-ecrits", data: norm.data, isScientificOrMath: isScientific });
      }

      qa.latexFixesApplied = norm.latexFixes;
      return finalizeResult({
        creationType,
        title: norm.data.title || creationTitle,
        data: norm.data,
        chatResponse: `J'ai conçu votre série d'Exercices Écrits progressifs sur 20 points dans l'espace Création !`,
        poleName,
        fanOutBranches,
        surgicalRepairs,
        qaReport: qa,
        counter,
        fallbackModel: examModels[0],
      });
    }
  }

  // --------------------------------------------------------------------------
  // 3. FICHE DE RÉSUMÉ : FAN-OUT PARALLÈLE 3 BRANCHES ÉQUILIBRÉES
  //    Branche A (Synthèse & Sections) || Branche B (Défs & Formules/Règles) || Branche C (Tableau, Pièges, Cas & Recall)
  // --------------------------------------------------------------------------
  if (creationType === "resume") {
    fanOutBranches = 3;
    // Répartition optimale sans contention sur 3 branches parallèles :
    // - Branche A (Synthèse & Sections) & Branche C (Tableau, Pièges, Cas & Recall) -> Llama 3.3 70B FP8 Fast (~9-12s, 0 thinking bloat, excellente qualité rédactionnelle)
    // - Branche B (Définitions & Formules/Règles) -> GPT-OSS 120B si scientifique/math, sinon Llama 3.3 70B FP8 Fast
    const [resA, resB, resC] = await Promise.all([
      runResumePartABranch({
        sourceContext,
        disciplineGuard,
        uniqueHint,
        models: ecoStructuredModels,
        cfToken,
        accountId,
        stripReasoning,
        counter,
      }),
      runResumePartBBranch({
        sourceContext,
        disciplineGuard,
        isScientific,
        uniqueHint,
        models: isScientific ? examModels : ecoStructuredModels,
        cfToken,
        accountId,
        stripReasoning,
        counter,
      }),
      runResumePartCBranch({
        sourceContext,
        disciplineGuard,
        uniqueHint,
        models: ecoStructuredModels,
        cfToken,
        accountId,
        stripReasoning,
        counter,
      }),
    ]);

    if (resA.ok || resB.ok || resC.ok) {
      rawCreationData = {
        title: resA.data?.title || blueprint?.clean_title || creationTitle,
        theme: resA.data?.theme || disciplineLabel,
        overview: resA.data?.overview || blueprint?.executive_summary || "",
        sections: Array.isArray(resA.data?.sections) ? resA.data.sections : [],
        key_takeaways: Array.isArray(resA.data?.key_takeaways) ? resA.data.key_takeaways : [],
        key_definitions: Array.isArray(resB.data?.key_definitions) ? resB.data.key_definitions : [],
        formulas: Array.isArray(resB.data?.formulas) ? resB.data.formulas : [],
        comparison_table: resC.data?.comparison_table || { headers: [], rows: [] },
        traps_and_tips: Array.isArray(resC.data?.traps_and_tips) ? resC.data.traps_and_tips : [],
        practical_example: resC.data?.practical_example || { statement: "", resolution_steps: [] },
        active_recall: Array.isArray(resC.data?.active_recall) ? resC.data.active_recall : [],
      };

      await notifyStage(4, "Étape 4/4 • Assemblage des 3 branches & contrôle qualité...");
      let norm = normalizeAndRebalanceCreation("resume", rawCreationData, creationTitle);
      let qa = runDeterministicQaAudit({ creationType: "resume", data: norm.data, isScientificOrMath: isScientific });

      if (!qa.passed && qa.repairTargets.length > 0 && canRunSurgicalRepair()) {
        const repairReason = qa.defects.map((d) => d.message).join(" ; ");
        const repairTasks: Array<Promise<void>> = [];

        if (qa.repairTargets.includes("resume_part_a") || qa.repairTargets.includes("full_discipline_fix")) {
          surgicalRepairs.push("resume_part_a");
          repairTasks.push(
            runResumePartABranch({
              sourceContext,
              disciplineGuard,
              uniqueHint,
              models: examModels,
              cfToken,
              accountId,
              stripReasoning,
              counter,
              repairFeedback: repairReason,
            }).then((r) => {
              if (r.ok && r.data) {
                rawCreationData.title = r.data.title || rawCreationData.title;
                rawCreationData.theme = r.data.theme || rawCreationData.theme;
                rawCreationData.overview = r.data.overview || rawCreationData.overview;
                rawCreationData.sections = Array.isArray(r.data.sections) ? r.data.sections : rawCreationData.sections;
                rawCreationData.key_takeaways = Array.isArray(r.data.key_takeaways) ? r.data.key_takeaways : rawCreationData.key_takeaways;
              }
            })
          );
        }
        if (qa.repairTargets.includes("resume_part_b") || qa.repairTargets.includes("full_discipline_fix")) {
          surgicalRepairs.push("resume_part_b");
          repairTasks.push(
            runResumePartBBranch({
              sourceContext,
              disciplineGuard,
              isScientific,
              uniqueHint,
              models: examModels,
              cfToken,
              accountId,
              stripReasoning,
              counter,
              repairFeedback: repairReason,
            }).then((r) => {
              if (r.ok && r.data) {
                rawCreationData.key_definitions = Array.isArray(r.data.key_definitions) ? r.data.key_definitions : rawCreationData.key_definitions;
                rawCreationData.formulas = Array.isArray(r.data.formulas) ? r.data.formulas : rawCreationData.formulas;
              }
            })
          );
        }
        if (qa.repairTargets.includes("resume_part_c") || qa.repairTargets.includes("full_discipline_fix")) {
          surgicalRepairs.push("resume_part_c");
          repairTasks.push(
            runResumePartCBranch({
              sourceContext,
              disciplineGuard,
              uniqueHint,
              models: examModels,
              cfToken,
              accountId,
              stripReasoning,
              counter,
              repairFeedback: repairReason,
            }).then((r) => {
              if (r.ok && r.data) {
                rawCreationData.comparison_table = r.data.comparison_table || rawCreationData.comparison_table;
                rawCreationData.traps_and_tips = Array.isArray(r.data.traps_and_tips) ? r.data.traps_and_tips : rawCreationData.traps_and_tips;
                rawCreationData.practical_example = r.data.practical_example || rawCreationData.practical_example;
                rawCreationData.active_recall = Array.isArray(r.data.active_recall) ? r.data.active_recall : rawCreationData.active_recall;
              }
            })
          );
        }
        await Promise.all(repairTasks);
        norm = normalizeAndRebalanceCreation("resume", rawCreationData, creationTitle);
        qa = runDeterministicQaAudit({ creationType: "resume", data: norm.data, isScientificOrMath: isScientific });
      }

      qa.latexFixesApplied = norm.latexFixes;
      return finalizeResult({
        creationType,
        title: norm.data.title || creationTitle,
        data: norm.data,
        chatResponse: `J'ai conçu votre Fiche de Résumé complète (synthèse, définitions, tableau comparatif, pièges et rappel actif) dans l'espace Création !`,
        poleName,
        fanOutBranches,
        surgicalRepairs,
        qaReport: qa,
        counter,
        fallbackModel: fastRichModels[0],
      });
    }
  }

  // --------------------------------------------------------------------------
  // 4. CARTE MENTALE & CARTE CONCEPTUELLE
  // --------------------------------------------------------------------------
  if (creationType === "carte-mentale" || creationType === "carte-mentale-2") {
    const isConceptual = creationType === "carte-mentale-2";
    const formatMindMapData = (raw: any) => {
      if (isConceptual) {
        return {
          title: raw.root_title || raw.title || blueprint?.clean_title || creationTitle,
          root_title: raw.root_title || raw.title || blueprint?.clean_title || creationTitle,
          columns: Array.isArray(raw.columns) ? raw.columns : [],
        };
      }
      const rootLabel = raw.root_title || raw.label || raw.title || blueprint?.clean_title || creationTitle;
      const branches = Array.isArray(raw.branches)
        ? raw.branches
        : Array.isArray(raw.root?.children)
        ? raw.root.children
        : [];
      return {
        title: rootLabel,
        root_title: rootLabel,
        label: rootLabel,
        root: { id: "root", label: rootLabel, children: branches },
        branches,
      };
    };

    const resMap = await runMindMapAgent({
      isConceptual,
      sourceContext,
      disciplineGuard,
      uniqueHint,
      models: isScientific ? fastRichModels : ecoStructuredModels,
      cfToken,
      accountId,
      stripReasoning,
      counter,
    });

    if (resMap.ok && resMap.data) {
      rawCreationData = formatMindMapData(resMap.data);
      await notifyStage(4, "Étape 4/4 • Contrôle qualité & mise en forme finale...");
      let norm = normalizeAndRebalanceCreation(creationType, rawCreationData, creationTitle);
      let qa = runDeterministicQaAudit({ creationType, data: norm.data, isScientificOrMath: isScientific });

      if (!qa.passed && canRunSurgicalRepair()) {
        surgicalRepairs.push("mindmap_tree");
        const rep = await runMindMapAgent({
          isConceptual,
          sourceContext,
          disciplineGuard,
          uniqueHint,
          models: ecoStructuredModels,
          cfToken,
          accountId,
          stripReasoning,
          counter,
          repairFeedback: qa.defects.map((d) => d.message).join(" ; "),
        });
        if (rep.ok && rep.data) {
          rawCreationData = formatMindMapData(rep.data);
          norm = normalizeAndRebalanceCreation(creationType, rawCreationData, creationTitle);
          qa = runDeterministicQaAudit({ creationType, data: norm.data, isScientificOrMath: isScientific });
        }
      }

      qa.latexFixesApplied = norm.latexFixes;
      return finalizeResult({
        creationType,
        title: norm.data.title || creationTitle,
        data: norm.data,
        chatResponse: isConceptual
          ? `J'ai conçu votre Carte Conceptuelle structurée en piliers dans l'espace Création !`
          : `J'ai conçu votre Carte Mentale interactive multi-niveaux dans l'espace Création !`,
        poleName,
        fanOutBranches,
        surgicalRepairs,
        qaReport: qa,
        counter,
        fallbackModel: fastRichModels[0],
      });
    }
  }

  // --------------------------------------------------------------------------
  // 5. INFOGRAPHIE VISUELLE
  // --------------------------------------------------------------------------
  if (creationType === "infographie") {
    const resInfo = await runInfographieAgent({
      sourceContext,
      disciplineGuard,
      uniqueHint,
      models: isScientific ? fastRichModels : ecoStructuredModels,
      cfToken,
      accountId,
      stripReasoning,
      counter,
    });
    if (resInfo.ok && resInfo.data) {
      await notifyStage(4, "Étape 4/4 • Contrôle qualité & mise en forme finale...");
      let norm = normalizeAndRebalanceCreation("infographie", resInfo.data, creationTitle);
      let qa = runDeterministicQaAudit({ creationType: "infographie", data: norm.data, isScientificOrMath: isScientific });
      if (!qa.passed && canRunSurgicalRepair()) {
        surgicalRepairs.push("infographie_body");
        const rep = await runInfographieAgent({
          sourceContext,
          disciplineGuard,
          uniqueHint,
          models: ecoStructuredModels,
          cfToken,
          accountId,
          stripReasoning,
          counter,
          repairFeedback: qa.defects.map((d) => d.message).join(" ; "),
        });
        if (rep.ok && rep.data) {
          norm = normalizeAndRebalanceCreation("infographie", rep.data, creationTitle);
          qa = runDeterministicQaAudit({ creationType: "infographie", data: norm.data, isScientificOrMath: isScientific });
        }
      }
      qa.latexFixesApplied = norm.latexFixes;
      return finalizeResult({
        creationType,
        title: norm.data.title || creationTitle,
        data: norm.data,
        chatResponse: `J'ai conçu votre Infographie synthétique dans l'espace Création !`,
        poleName,
        fanOutBranches,
        surgicalRepairs,
        qaReport: qa,
        counter,
        fallbackModel: fastRichModels[0],
      });
    }
  }

  // --------------------------------------------------------------------------
  // 6. POLYCOPIÉ PDF ACADÉMIQUE
  // --------------------------------------------------------------------------
  if (creationType === "pdf") {
    const resPdf = await runPdfPolycopieAgent({
      sourceContext,
      disciplineGuard,
      uniqueHint,
      models: fastRichModels,
      cfToken,
      accountId,
      stripReasoning,
      counter,
    });
    if (resPdf.ok && resPdf.data) {
      await notifyStage(4, "Étape 4/4 • Contrôle qualité & mise en forme finale...");
      let norm = normalizeAndRebalanceCreation("pdf", resPdf.data, creationTitle);
      let qa = runDeterministicQaAudit({ creationType: "pdf", data: norm.data, isScientificOrMath: isScientific });
      if (!qa.passed && canRunSurgicalRepair()) {
        surgicalRepairs.push("pdf_chapters");
        const rep = await runPdfPolycopieAgent({
          sourceContext,
          disciplineGuard,
          uniqueHint,
          models: examModels,
          cfToken,
          accountId,
          stripReasoning,
          counter,
          repairFeedback: qa.defects.map((d) => d.message).join(" ; "),
        });
        if (rep.ok && rep.data) {
          norm = normalizeAndRebalanceCreation("pdf", rep.data, creationTitle);
          qa = runDeterministicQaAudit({ creationType: "pdf", data: norm.data, isScientificOrMath: isScientific });
        }
      }
      qa.latexFixesApplied = norm.latexFixes;
      return finalizeResult({
        creationType,
        title: norm.data.title || creationTitle,
        data: norm.data,
        chatResponse: `J'ai conçu votre Polycopié PDF académique multi-chapitres dans l'espace Création !`,
        poleName,
        fanOutBranches,
        surgicalRepairs,
        qaReport: qa,
        counter,
        fallbackModel: fastRichModels[0],
      });
    }
  }

  return {
    success: false,
    creationResult: null,
    poleName,
    modelUsed: counter.modelsUsed[0] || examModels[0],
    fanOutBranches,
    surgicalRepairs,
    qaReport: null,
    promptTokens: counter.promptTokens,
    completionTokens: counter.completionTokens,
    totalTokens: counter.totalTokens,
  };
}

function finalizeResult(params: {
  creationType: CreationType;
  title: string;
  data: any;
  chatResponse: string;
  poleName: CreationPoleName;
  fanOutBranches: number;
  surgicalRepairs: string[];
  qaReport: DeterministicQaReport;
  counter: TokenCounter;
  fallbackModel: string;
}): SpecializedCreationResult {
  const {
    creationType,
    title,
    data,
    chatResponse,
    poleName,
    fanOutBranches,
    surgicalRepairs,
    qaReport,
    counter,
    fallbackModel,
  } = params;

  const hasCriticalLeak = (qaReport?.defects || []).some(
    (d) => d.code === "PROMPT_LEAK_DETECTED" || d.code === "DISCIPLINE_LEAK" || d.code === "EMPTY_DATA"
  );
  const deliverableCheck = validateCreationDeliverableForBilling({
    creationType,
    data,
  });

  if (hasCriticalLeak || !deliverableCheck.valid) {
    return {
      success: false,
      creationResult: null,
      poleName,
      modelUsed: counter.modelsUsed[0] || fallbackModel,
      fanOutBranches,
      surgicalRepairs,
      qaReport,
      promptTokens: counter.promptTokens,
      completionTokens: counter.completionTokens,
      totalTokens: counter.totalTokens || counter.promptTokens + counter.completionTokens,
    };
  }

  const creationResult: CreationResult = {
    mode: "creation",
    decision: "creation",
    creation_type: creationType,
    creation_title: title,
    creation_data: data,
    chat_response: chatResponse,
  };

  return {
    success: true,
    creationResult,
    poleName,
    modelUsed: counter.modelsUsed[0] || fallbackModel,
    fanOutBranches,
    surgicalRepairs,
    qaReport,
    promptTokens: counter.promptTokens,
    completionTokens: counter.completionTokens,
    totalTokens: counter.totalTokens || counter.promptTokens + counter.completionTokens,
  };
}
