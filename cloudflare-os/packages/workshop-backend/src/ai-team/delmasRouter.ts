/**
 * ============================================================================
 * STUDYCLOUD - AGENT DELMAS SMART MODEL ROUTER (OPTION B — 100% ACTIF FREE+PAID)
 * ============================================================================
 * L'étudiant ne voit qu'une seule identité : « Agent Delmas ».
 * En coulisses, Agent Delmas sélectionne automatiquement le meilleur modèle
 * Cloudflare Workers AI actif (non supprimé, compatible Gratuit + Paid) selon :
 *   1. Le type de fichier / média (Vision PDF/images, audio, longs cours 256K)
 *   2. La nature du problème (Maths/Physique/Sciences, Code/Algo, Cours général)
 *   3. Le type de création interactive demandée dans le Studio de Créations
 *   4. Les rôles configurés par l'administrateur dans le Tableau de bord (D1)
 *
 * Flotte officielle Option B (0 modèle retiré le 20 nov. 2026) :
 *   - Tuteur & Vision/OCR 256K  : @cf/google/gemma-4-26b-a4b-it      ($0.10 / $0.30)
 *   - Raisonnement, Maths, Code : @cf/openai/gpt-oss-120b            ($0.35 / $0.75)
 *   - JSON Rapide & Économique  : @cf/zai-org/glm-4.7-flash          (~$0.06 / ~$0.40)
 *   - Secours Multimodal Vision : @cf/meta/llama-4-scout-17b-16e-instruct ($0.27 / $0.85)
 *   - Audio STT                 : @cf/openai/whisper-large-v3-turbo  (~$0.0005/min)
 *   - Secours ultime texte      : @cf/meta/llama-3.3-70b-instruct-fp8-fast
 * ============================================================================
 */

export const OPTION_B_MODELS = {
  TUTOR_VISION: "@cf/google/gemma-4-26b-a4b-it",
  REASONING_CODE: "@cf/openai/gpt-oss-120b",
  STRUCTURED_FAST: "@cf/zai-org/glm-4.7-flash",
  FALLBACK_MULTIMODAL: "@cf/meta/llama-4-scout-17b-16e-instruct",
  LEGACY_SAFE_BACKUP: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
  AUDIO_WHISPER_TURBO: "@cf/openai/whisper-large-v3-turbo",
  AUDIO_WHISPER_BACKUP: "@cf/openai/whisper",
} as const;

export const AGENT_DELMAS_PUBLIC_NAME = "Agent Delmas";

export const OPTION_B_MODEL_METADATA: Record<
  string,
  {
    name: string;
    contextWindow: number;
    maxContextChars: number;
    supportsVision: boolean;
    inputPricePer1M: number;
    outputPricePer1M: number;
  }
> = {
  [OPTION_B_MODELS.TUTOR_VISION]: {
    name: "Gemma 4 26B (Vision + 256K)",
    contextWindow: 262144,
    maxContextChars: 115000,
    supportsVision: true,
    inputPricePer1M: 0.1,
    outputPricePer1M: 0.3,
  },
  [OPTION_B_MODELS.REASONING_CODE]: {
    name: "GPT-OSS 120B (Maths, Code & Examens)",
    contextWindow: 131072,
    maxContextChars: 75000,
    supportsVision: false,
    inputPricePer1M: 0.35,
    outputPricePer1M: 0.75,
  },
  [OPTION_B_MODELS.STRUCTURED_FAST]: {
    name: "GLM 4.7 Flash (JSON Rapide & Éco)",
    contextWindow: 131072,
    maxContextChars: 75000,
    supportsVision: false,
    inputPricePer1M: 0.0605,
    outputPricePer1M: 0.4,
  },
  [OPTION_B_MODELS.FALLBACK_MULTIMODAL]: {
    name: "Llama 4 Scout 17B (Secours Vision)",
    contextWindow: 131072,
    maxContextChars: 75000,
    supportsVision: true,
    inputPricePer1M: 0.27,
    outputPricePer1M: 0.85,
  },
  [OPTION_B_MODELS.LEGACY_SAFE_BACKUP]: {
    name: "Llama 3.3 70B Fast (Secours Texte)",
    contextWindow: 131072,
    maxContextChars: 65000,
    supportsVision: false,
    inputPricePer1M: 0.293,
    outputPricePer1M: 2.253,
  },
};

/**
 * Migration automatique des modèles Cloudflare retirés le 20 novembre 2026 (HTTP 410 / code 5028)
 * vers leurs remplaçants actifs Option B.
 */
const RETIRED_MODEL_REMAP: Record<string, string> = {
  "@cf/moonshotai/kimi-k2.7-code": OPTION_B_MODELS.REASONING_CODE,
  "@cf/moonshotai/kimi-k2.6": OPTION_B_MODELS.REASONING_CODE,
  "@cf/moonshotai/kimi-k2.5": OPTION_B_MODELS.REASONING_CODE,
  "@cf/deepseek-ai/deepseek-v4-pro-0813": OPTION_B_MODELS.REASONING_CODE,
  "@cf/deepseek-ai/deepseek-v4-flash-0731": OPTION_B_MODELS.STRUCTURED_FAST,
  "@cf/deepseek-ai/deepseek-r1-distill-qwen-32b": OPTION_B_MODELS.REASONING_CODE,
  "@cf/zai-org/glm-5.3-flash": OPTION_B_MODELS.STRUCTURED_FAST,
  "@cf/zai-org/glm-5.2": OPTION_B_MODELS.STRUCTURED_FAST,
  "@cf/qwen/qwq-32b": OPTION_B_MODELS.REASONING_CODE,
  "@cf/qwen/qwen3-30b-a3b-fp8": OPTION_B_MODELS.TUTOR_VISION,
  "@cf/nvidia/nemotron-3-120b-a12b": OPTION_B_MODELS.REASONING_CODE,
  "@cf/meta/llama-3.1-8b-instruct-fp8": OPTION_B_MODELS.STRUCTURED_FAST,
  "@cf/meta/llama-3.2-1b-instruct": OPTION_B_MODELS.STRUCTURED_FAST,
  "@cf/meta/llama-3.2-3b-instruct": OPTION_B_MODELS.STRUCTURED_FAST,
  "@cf/meta/llama-3.3-70b-instruct": OPTION_B_MODELS.LEGACY_SAFE_BACKUP,
  "@cf/meta/llama-3.2-11b-vision-instruct": OPTION_B_MODELS.TUTOR_VISION,
  "@cf/openai/whisper-tiny-en": OPTION_B_MODELS.AUDIO_WHISPER_TURBO,
};

export function sanitizeRetiredModelId(rawModelId?: string | null, fallback: string = OPTION_B_MODELS.TUTOR_VISION): string {
  const id = String(rawModelId || "").trim();
  if (!id) return fallback;
  const lower = id.toLowerCase();

  // Préserver les modèles OpenRouter explicites (ex: google/gemini-4-neon)
  if (id.includes("/") && !id.startsWith("@cf/") && !id.startsWith("@hf/")) {
    return id;
  }

  // Remap exact de tous les modèles supprimés par Cloudflare
  if (RETIRED_MODEL_REMAP[lower]) {
    return RETIRED_MODEL_REMAP[lower];
  }

  // Alias virtuelles d'Agent Delmas
  if (lower === "agent-delmas" || lower === "default" || lower.includes("delmas") || lower.includes("chef")) {
    return OPTION_B_MODELS.TUTOR_VISION;
  }

  // Anciens identifiants Gemini directs non-OpenRouter
  if (lower.includes("gemini") && !id.includes("/")) {
    return fallback;
  }

  return id;
}

export function isRetiredModelId(rawModelId?: string | null): boolean {
  const lower = String(rawModelId || "").trim().toLowerCase();
  return Boolean(RETIRED_MODEL_REMAP[lower]);
}

export interface AgentDelmasRoleConfig {
  role_tutor_model: string;
  role_reasoning_model: string;
  role_structured_model: string;
  role_vision_model: string;
  role_fallback_model: string;
  default_model: string;
  fallback_model: string;
  system_instructions: string;
}

export const DEFAULT_DELMAS_ROLE_CONFIG: AgentDelmasRoleConfig = {
  role_tutor_model: OPTION_B_MODELS.TUTOR_VISION,
  role_reasoning_model: OPTION_B_MODELS.REASONING_CODE,
  role_structured_model: OPTION_B_MODELS.STRUCTURED_FAST,
  role_vision_model: OPTION_B_MODELS.TUTOR_VISION,
  role_fallback_model: OPTION_B_MODELS.FALLBACK_MULTIMODAL,
  default_model: OPTION_B_MODELS.TUTOR_VISION,
  fallback_model: OPTION_B_MODELS.FALLBACK_MULTIMODAL,
  system_instructions: "",
};

let _cachedRoleConfig: { data: AgentDelmasRoleConfig; expiresAt: number } | null = null;

/**
 * Lit les rôles internes d'Agent Delmas configurés dans le Tableau de bord (D1),
 * avec cache mémoire de 45 secondes et migration automatique des modèles retirés.
 */
export async function getAgentDelmasRoleConfig(db: any): Promise<AgentDelmasRoleConfig> {
  if (_cachedRoleConfig && Date.now() < _cachedRoleConfig.expiresAt) {
    return _cachedRoleConfig.data;
  }

  const resolved: AgentDelmasRoleConfig = { ...DEFAULT_DELMAS_ROLE_CONFIG };
  if (db) {
    try {
      const row = await db
        .prepare("SELECT * FROM robot_rouge_global_config WHERE id = 'default'")
        .first()
        .catch(() => null);

      if (row) {
        resolved.role_tutor_model = sanitizeRetiredModelId(
          row.role_tutor_model || row.default_model,
          OPTION_B_MODELS.TUTOR_VISION
        );
        resolved.role_reasoning_model = sanitizeRetiredModelId(
          row.role_reasoning_model,
          OPTION_B_MODELS.REASONING_CODE
        );
        resolved.role_structured_model = sanitizeRetiredModelId(
          row.role_structured_model,
          OPTION_B_MODELS.STRUCTURED_FAST
        );
        resolved.role_vision_model = sanitizeRetiredModelId(
          row.role_vision_model,
          OPTION_B_MODELS.TUTOR_VISION
        );
        resolved.role_fallback_model = sanitizeRetiredModelId(
          row.role_fallback_model || row.fallback_model,
          OPTION_B_MODELS.FALLBACK_MULTIMODAL
        );
        resolved.default_model = sanitizeRetiredModelId(
          row.default_model,
          OPTION_B_MODELS.TUTOR_VISION
        );
        resolved.fallback_model = sanitizeRetiredModelId(
          row.fallback_model,
          OPTION_B_MODELS.FALLBACK_MULTIMODAL
        );
        resolved.system_instructions = String(row.system_instructions || "").trim();
      }
    } catch {
      // Fallback silencieux sur la flotte Option B
    }
  }

  _cachedRoleConfig = { data: resolved, expiresAt: Date.now() + 45_000 };
  return resolved;
}

export type DelmasInternalRole =
  | "tutor_vision"
  | "reasoning_code"
  | "structured_fast"
  | "fallback_multimodal";

export type DelmasPedagogicalMode =
  | "deep_creation"
  | "exercise_solver"
  | "code_mentor"
  | "socratic_course"
  | "exam_revision";

export interface DelmasRoutingDecision {
  primaryModel: string;
  fallbackChain: string[];
  roleUsed: DelmasInternalRole;
  pedagogicalMode: DelmasPedagogicalMode;
  pedagogicalDirective: string;
  maxContextChars: number;
  isMultimodalPrimary: boolean;
  reason: string;
}

const HEAVY_STEM_REGEX =
  /(?:d[eé]montr|calcul(?:e|er|s)?|d[eé]riv[eé]|int[eé]gral|primitive|matrice|diagonalis|vecteur|polyn[oô]me|quation|syst[eè]me\s+d['e]|in[eé]quation|probabilit[eé]|loi\s+(?:normale|binomiale|poisson|d[' ]ohm|des\s+mailles|des\s+n[oœ]uds)|laplace|fourier|bode|imp[eé]dance|fonction\s+de\s+transfert|quadrip[oô]le|filtre|condensateur|bobine|r[eé]sistance|aop|amplificateur|transistor|thermodynamique|entropie|cin[eé]tique|m[eé]canique|dynamique|quantique|[eé]lectromagn[eé]t|st[oœ]chiom[eé]tri|r[eé]action\s+chimique|pH|molaire|th[eé]or[eè]me|limite|suite|s[eé]rie\s+num[eé]rique|complexe|trigonom[eé]tr)/i;

const CODE_ALGO_REGEX =
  /(?:code|programmer|programme|algorithme|python|javascript|typescript|java\b|c\+\+|c#|rust|golang|php|sql|html|css|react|node\.?js|fonction\s+r[eé]cursive|complexit[eé]|o\(n|d[eé]bog|debug|compiler|syntaxe|erreur\s+de\s+code|script|api\s+rest|base\s+de\s+donn[eé]es|requ[eê]te\s+sql|arborescence|graphe|tri\s+rapide|pile|file|pointeur|classe\s+objet)/i;

const EXERCISE_SOLVER_REGEX =
  /(?:r[eé]sou[ds]|corrige|corrig[eé]|exercice|devoir|probl[eè]me|td\b|tp\b|question\s+\d|application\s+num[eé]rique|trouve(?:r)?\s+la\s+valeur|calcule(?:r)?|d[eé]termine(?:r)?|[eé]tabli(?:r|s))/i;

const EXAM_REVISION_REGEX =
  /(?:r[eé]vis|examen|partiel|concours|bac\b|bts\b|licence|contr[oô]le|pi[eè]ge|essentiel|[aà]\s+retenir|synth[eè]se|fiche|m[eé]moris)/i;

function buildUniqueChain(candidates: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const c of candidates) {
    const clean = sanitizeRetiredModelId(c);
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

/**
 * Routeur principal d'Agent Delmas : décide le modèle Cloudflare actif optimal
 * et la posture pédagogique selon la demande, les fichiers et les rôles admin D1.
 */
export function routeAgentDelmasModel(params: {
  roleConfig: AgentDelmasRoleConfig;
  userPrompt: string;
  docName?: string;
  docContent?: string;
  hasImageOrVisual?: boolean;
  isAgentCreationTask?: boolean;
  requestedType?: string;
}): DelmasRoutingDecision {
  const {
    roleConfig,
    userPrompt,
    docName = "",
    docContent = "",
    hasImageOrVisual = false,
    isAgentCreationTask = false,
    requestedType = "",
  } = params;

  const tutor = roleConfig.role_tutor_model || OPTION_B_MODELS.TUTOR_VISION;
  const reasoning = roleConfig.role_reasoning_model || OPTION_B_MODELS.REASONING_CODE;
  const structured = roleConfig.role_structured_model || OPTION_B_MODELS.STRUCTURED_FAST;
  const vision = roleConfig.role_vision_model || OPTION_B_MODELS.TUTOR_VISION;
  const fallback = roleConfig.role_fallback_model || OPTION_B_MODELS.FALLBACK_MULTIMODAL;
  const legacy = OPTION_B_MODELS.LEGACY_SAFE_BACKUP;

  const docLen = docContent.length;
  const combinedSignal = `${userPrompt} ${docName} ${docContent.slice(0, 4500)}`;
  const isStem = HEAVY_STEM_REGEX.test(combinedSignal);
  const isCode = CODE_ALGO_REGEX.test(combinedSignal);
  const isExercise = EXERCISE_SOLVER_REGEX.test(userPrompt);
  const isExamPrep = EXAM_REVISION_REGEX.test(userPrompt);
  const normCreation = String(requestedType || "").toLowerCase().replace(/_/g, "-").trim();

  let primaryModel = tutor;
  let roleUsed: DelmasInternalRole = "tutor_vision";
  let fallbackChain: string[] = [];
  let pedagogicalMode: DelmasPedagogicalMode = "socratic_course";
  let reason = "Tuteur principal polyvalent";

  if (isAgentCreationTask) {
    pedagogicalMode = "deep_creation";

    if (normCreation === "exercices-ecrits" || normCreation === "devoir-complet") {
      // Épreuves complètes & exercices rédigés : exigent raisonnement rigoureux & barème exact
      if (docLen > 68000) {
        // Très long polycopié (>68k chars) : Gemma 4 256K lit tout, puis GPT-OSS 120B en relais
        primaryModel = tutor;
        roleUsed = "tutor_vision";
        fallbackChain = buildUniqueChain([tutor, reasoning, structured, fallback, legacy]);
        reason = "Épreuve sur très long document (256K) -> Gemma 4 puis GPT-OSS 120B";
      } else {
        primaryModel = reasoning;
        roleUsed = "reasoning_code";
        fallbackChain = buildUniqueChain([reasoning, tutor, structured, fallback, legacy]);
        reason = "Épreuve d'examen / Exercices écrits -> GPT-OSS 120B (Raisonnement)";
      }
    } else if (
      normCreation === "resume" ||
      normCreation === "pdf" ||
      normCreation === "carte-mentale" ||
      normCreation === "carte-mentale-2" ||
      normCreation === "infographie"
    ) {
      if (docLen > 95000) {
        primaryModel = tutor;
        roleUsed = "tutor_vision";
        fallbackChain = buildUniqueChain([tutor, reasoning, legacy, fallback, structured]);
        reason = "Synthèse / Carte mentale sur très long document (256K) -> Gemma 4 puis GPT-OSS 120B";
      } else {
        primaryModel = reasoning;
        roleUsed = "reasoning_code";
        fallbackChain = buildUniqueChain([reasoning, legacy, tutor, fallback, structured]);
        reason = "Synthèse / Carte mentale / Infographie rapide -> GPT-OSS 120B puis Llama 3.3 70B Fast";
      }
    } else {
      // QCM, QCM Test, Vrai/Faux, Vrai/Faux Test, Flashcards :
      // Benchmarks D1 réels : GPT-OSS 120B (reasoning_effort:low) + Llama 3.3 70B Fast réussissent
      // au 1er coup en 12-18s (QA 100), alors que Gemma 4 / GLM 4.7 Flash déclenchent souvent des timeouts/retries.
      if (docLen > 95000) {
        primaryModel = tutor;
        roleUsed = "tutor_vision";
        fallbackChain = buildUniqueChain([tutor, reasoning, legacy, fallback, structured]);
        reason = "Quiz / Flashcards sur très long cours (256K) -> Gemma 4 26B puis GPT-OSS 120B";
      } else if (isStem || isCode) {
        primaryModel = reasoning;
        roleUsed = "reasoning_code";
        fallbackChain = buildUniqueChain([reasoning, legacy, fallback, structured, tutor]);
        reason = "Quiz / Flashcards scientifiques ou code -> GPT-OSS 120B puis Llama 3.3 70B Fast";
      } else {
        primaryModel = reasoning;
        roleUsed = "reasoning_code";
        fallbackChain = buildUniqueChain([reasoning, legacy, structured, fallback, tutor]);
        reason = "Quiz / Vrai-Faux / Flashcards structurés -> GPT-OSS 120B puis Llama 3.3 70B Fast";
      }
    }
  } else {
    // Mode Chat & Tutorat Pédagogique
    if (hasImageOrVisual) {
      const fastVision =
        vision && vision !== OPTION_B_MODELS.TUTOR_VISION
          ? vision
          : OPTION_B_MODELS.FALLBACK_MULTIMODAL;
      const backupVision =
        fastVision === OPTION_B_MODELS.FALLBACK_MULTIMODAL
          ? OPTION_B_MODELS.TUTOR_VISION
          : fallback;
      primaryModel = fastVision;
      roleUsed = "tutor_vision";
      pedagogicalMode = isExercise ? "exercise_solver" : "socratic_course";
      fallbackChain = buildUniqueChain([fastVision, backupVision, reasoning, structured, legacy]);
      reason = "Analyse visuelle directe rapide -> Llama 4 Scout 17B puis Gemma 4 26B";
    } else if (isCode) {
      primaryModel = reasoning;
      roleUsed = "reasoning_code";
      pedagogicalMode = "code_mentor";
      fallbackChain = buildUniqueChain([reasoning, tutor, structured, fallback, legacy]);
      reason = "Programmation & Algorithmique -> GPT-OSS 120B";
    } else if (isStem && (isExercise || userPrompt.length > 25)) {
      primaryModel = docLen > 68000 ? tutor : reasoning;
      roleUsed = docLen > 68000 ? "tutor_vision" : "reasoning_code";
      pedagogicalMode = isExercise ? "exercise_solver" : "socratic_course";
      fallbackChain = buildUniqueChain(
        docLen > 68000
          ? [tutor, reasoning, structured, fallback, legacy]
          : [reasoning, tutor, structured, fallback, legacy]
      );
      reason = "Maths / Physique / Sciences & Démonstrations -> GPT-OSS 120B";
    } else if (isExamPrep) {
      primaryModel = tutor;
      roleUsed = "tutor_vision";
      pedagogicalMode = "exam_revision";
      fallbackChain = buildUniqueChain([tutor, reasoning, structured, fallback, legacy]);
      reason = "Révision & Préparation d'examen -> Gemma 4 26B";
    } else {
      primaryModel = tutor;
      roleUsed = "tutor_vision";
      pedagogicalMode = isExercise ? "exercise_solver" : "socratic_course";
      fallbackChain = buildUniqueChain([tutor, structured, reasoning, fallback, legacy]);
      reason = "Tuteur pédagogique général & longs cours -> Gemma 4 26B";
    }
  }

  const meta = OPTION_B_MODEL_METADATA[primaryModel];
  const maxContextChars = meta?.maxContextChars || 75000;
  const isMultimodalPrimary = Boolean(meta?.supportsVision);

  const pedagogicalDirective = buildPedagogicalDirective(pedagogicalMode);

  return {
    primaryModel,
    fallbackChain,
    roleUsed,
    pedagogicalMode,
    pedagogicalDirective,
    maxContextChars,
    isMultimodalPrimary,
    reason,
  };
}

function buildPedagogicalDirective(mode: DelmasPedagogicalMode): string {
  switch (mode) {
    case "exercise_solver":
      return `[POSTURE PÉDAGOGIQUE — AGENT DELMAS : RÉSOLUTION RIGOUREUSE]
- Résous complètement chaque question étape par étape en t'appuyant sur les données exactes du document ou de l'énoncé.
- Formules propres en LaTeX ($...$ / $$...$$ avec \\dfrac{}{}), applications numériques complètes avec unités SI et résultats encadrés \\boxed{...}.
- Termine par une courte remarque sur le piège classique à éviter sur ce type d'exercice.`;
    case "code_mentor":
      return `[POSTURE PÉDAGOGIQUE — AGENT DELMAS : MENTOR CODE & ALGORITHMES]
- Donne un code propre, exécutable, commenté et bien structuré (blocs de code typés).
- Explique la logique de l'algorithme, sa complexité (temps/mémoire) et un exemple d'exécution concret.`;
    case "exam_revision":
      return `[POSTURE PÉDAGOGIQUE — AGENT DELMAS : COACH RÉVISION EXAMEN]
- Va droit à l'essentiel opérationnel : définitions précises, règles/formules incontournables, comparaisons utiles et pièges fréquents d'examen.
- Propose 2 ou 3 courtes questions d'auto-vérification si cela aide l'étudiant à ancrer la notion.`;
    case "deep_creation":
      return `[POSTURE PÉDAGOGIQUE — AGENT DELMAS : CONCEPTEUR DE SUPPORT INTERACTIF]
- Exploite 100 % de la substance réelle du document (du début à la fin), en respectant strictement sa discipline réelle et sans jamais inventer de notions d'une autre matière.`;
    default:
      return `[POSTURE PÉDAGOGIQUE — AGENT DELMAS : TUTEUR BIENVEILLANT]
- Explique avec clarté, pédagogie et structure aérée (titres, exemples concrets, liens logiques cause → effet).
- Ne dévoile jamais de noms de modèles techniques ou d'outils internes : tu es simplement Agent Delmas.`;
  }
}
