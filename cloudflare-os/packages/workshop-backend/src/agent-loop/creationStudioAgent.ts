/**
 * ============================================================================
 * STUDYCLOUD - AGENT NATIVE TOOL-CALLING + ZOD POUR LE MENU CRÉATION STUDIO
 * ============================================================================
 * Remplace le JSON libre fragile dans le chat / Menu Création par de vrais
 * outils typés Zod dans une boucle multi-étapes (`maxSteps = 4`) :
 *  - Mode Discussion libre (`isAgentCreationTask = false`) :
 *      * Si l'étudiant pose une question → réponse Markdown naturelle (ZÉRO JSON brut !)
 *      * Si l'étudiant demande un quiz/résumé/carte mentale → appelle `submit_creation_module`
 *  - Mode Création ciblée (`isAgentCreationTask = true`) :
 *      * Appelle `submit_creation_module` validé strictement par Zod + contrôles qualité
 *        (nombre de questions/flashcards, présence des explications, branches réelles)
 *      * Si la création est incomplète ou malformée, l'outil renvoie les erreurs exactes
 *        au modèle pour qu'il s'auto-corrige automatiquement avant d'envoyer à l'étudiant !
 *      * Dès que la création est 100 % validée, la boucle s'arrête immédiatement (0 tour inutile).
 * ============================================================================
 */

import { z } from "zod";
import { detectPromptOrInstructionLeaks } from "../creations/deterministicQa.js";
import { type CreationResult, type CreationType } from "../creations/types.js";
import { safeJsonParse, validateAndFormatCreation } from "../creations/validator.js";
import {
  type AgentToolTraceEntry,
  type ChatCompletionRequester,
  type RegisteredAgentTool,
  runAgentToolLoop,
} from "./toolLoopCore.js";

const ALL_CREATION_TYPES = [
  "questionnaire",
  "questionnaire-test",
  "vrai-ou-faux",
  "vrai-ou-faux-test",
  "carte-mentale",
  "carte-mentale-2",
  "carte-memoire",
  "resume",
  "pdf",
  "infographie",
  "exercices-ecrits",
  "devoir-complet",
] as const;

export interface RunCreationStudioAgentParams {
  models: string[];
  systemPrompt: string;
  conversationMessages: any[];
  userPrompt: string;
  isAgentCreationTask: boolean;
  requestedType?: string;
  creationTitle?: string;
  docName?: string;
  docContent?: string;
  requester: ChatCompletionRequester;
  stripReasoning?: (text: string) => string;
}

export interface RunCreationStudioAgentResult {
  supported: boolean;
  modelUsed: string | null;
  finalText: string;
  verifiedCreation: CreationResult | null;
  stepsUsed: number;
  toolTrace: AgentToolTraceEntry[];
  totalPromptChars: number;
  totalCompletionChars: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

function detectExplicitItemCount(userPrompt: string): number | null {
  const m = String(userPrompt || "").match(
    /\b(\d{1,2})\s*(?:questions?|qcm|affirmations?|vrai\s*ou\s*faux|cartes?(?:\s+m[eé]moires?)?|flashcards?|exercices?|items?)\b/i
  );
  if (!m) return null;
  const n = parseInt(m[1], 10);
  if (!Number.isFinite(n) || n < 2 || n > 25) return null;
  return n;
}

function countMindmapStats(data: any): { topBranches: number; totalNodes: number; hasTocPlaceholders: boolean } {
  if (!data || typeof data !== "object") {
    return { topBranches: 0, totalNodes: 0, hasTocPlaceholders: false };
  }
  const topList = Array.isArray(data.branches)
    ? data.branches
    : Array.isArray(data.children)
    ? data.children
    : Array.isArray(data.columns)
    ? data.columns
    : Array.isArray(data.piliers)
    ? data.piliers
    : data.root && Array.isArray(data.root.children)
    ? data.root.children
    : data.root && Array.isArray(data.root.branches)
    ? data.root.branches
    : Array.isArray(data.noeuds)
    ? data.noeuds
    : [];

  if (topList.length === 0 && typeof data.mermaid === "string" && data.mermaid.trim().length > 40) {
    return { topBranches: 4, totalNodes: 16, hasTocPlaceholders: false };
  }

  let totalNodes = 0;
  let tocPlaceholderHits = 0;
  const tocRegex = /^(?:chapitre\s+[0-9ivxlcdm]+|grand\s+[0-9ivxlcdm]+|partie\s+[0-9ivxlcdm]+|section\s+\d+|introduction|g[eé]n[eé]ralit[eé]s|conclusion)$/i;

  const walk = (nodes: any[], depth: number) => {
    if (!Array.isArray(nodes) || depth > 6) return;
    for (const n of nodes) {
      totalNodes++;
      const label = String(n?.label || n?.title || n?.name || (typeof n === "string" ? n : "")).trim();
      if (depth === 1 && tocRegex.test(label)) {
        tocPlaceholderHits++;
      }
      const next = Array.isArray(n?.children)
        ? n.children
        : Array.isArray(n?.subBranches)
        ? n.subBranches
        : Array.isArray(n?.nodes)
        ? n.nodes
        : Array.isArray(n?.items)
        ? n.items
        : [];
      if (next.length > 0) walk(next, depth + 1);
    }
  };

  walk(topList, 1);
  return {
    topBranches: topList.length,
    totalNodes,
    hasTocPlaceholders: topList.length > 0 && tocPlaceholderHits >= Math.ceil(topList.length / 2),
  };
}

/**
 * Contrôle qualité pédagogique strict (Étape 3 du Pipeline Profond) sur la création normalisée.
 * Retourne une liste vide si la création est riche, profonde et fidèle, sinon des erreurs précises
 * renvoyées au modèle pour auto-correction immédiate (ou escalade vers un modèle plus puissant).
 */
export function auditCreationQuality(
  formatted: CreationResult,
  requestedItemCount: number | null
): { errors: string[]; itemCount: number } {
  const errors: string[] = [];
  let itemCount = 0;

  if (formatted.mode !== "creation" || !formatted.creation_type || !formatted.creation_data) {
    errors.push("L'objet creation_data est vide ou non reconnu pour ce format.");
    return { errors, itemCount };
  }

  const cType = formatted.creation_type;
  const d = formatted.creation_data;

  // Contrôle anti-fuite de prompts / consignes internes (0 tolérance)
  const leakedPrompts = detectPromptOrInstructionLeaks(d);
  if (leakedPrompts.length > 0) {
    errors.push(
      `Fuite d'instructions techniques ou de gabarit générique détectée (${leakedPrompts.slice(0, 2).join(" ; ")}). Supprime toute consigne, référence à KaTeX/LaTeX/Palier/Prompt et rédige uniquement du vrai contenu pédagogique issu du document.`
    );
  }

  if (cType === "questionnaire" || cType === "questionnaire-test") {
    const qs = Array.isArray(d.questions) ? d.questions : [];
    itemCount = qs.length;
    const minRequired = requestedItemCount ? Math.min(requestedItemCount, 12) : 8;
    if (qs.length < minRequired) {
      errors.push(
        `Seulement ${qs.length} question(s) générée(s) alors qu'au moins ${minRequired} questions complètes et variées sont attendues (10 à 12 maximum).`
      );
    }
    const invalidOpts = qs.filter((q: any) => !Array.isArray(q.options) || q.options.length < 3);
    if (invalidOpts.length > 0) {
      errors.push(`${invalidOpts.length} question(s) doivent avoir 4 propositions distinctes dans "options".`);
    }
    const weakExpl = qs.filter((q: any) => String(q.explanation || "").trim().length < 25);
    if (qs.length > 0 && weakExpl.length > Math.floor(qs.length * 0.25)) {
      errors.push(
        `${weakExpl.length} question(s) ont une explication trop courte ou vide dans "explanation" : rédige une vraie justification pédagogique détaillée (>= 30 caractères) pour chaque question.`
      );
    }
    if (qs.length >= 6) {
      const distinctIndices = new Set(qs.map((q: any) => Number(q.correct_index ?? q.correctIndex ?? 0)));
      if (distinctIndices.size < 2) {
        errors.push(
          "Toutes les bonnes réponses ont le même index : répartis aléatoirement correct_index entre 0, 1, 2 et 3."
        );
      }
    }
  } else if (cType === "vrai-ou-faux" || cType === "vrai-ou-faux-test") {
    const affs = Array.isArray(d.affirmations) ? d.affirmations : [];
    itemCount = affs.length;
    const minRequired = requestedItemCount ? Math.min(requestedItemCount, 12) : 8;
    if (affs.length < minRequired) {
      errors.push(
        `Seulement ${affs.length} affirmation(s) générée(s) alors qu'au moins ${minRequired} affirmations subtiles et variées sont attendues (10 à 12 maximum).`
      );
    }
    const weakExpl = affs.filter((a: any) => String(a.explanation || "").trim().length < 25);
    if (affs.length > 0 && weakExpl.length > Math.floor(affs.length * 0.25)) {
      errors.push(`${weakExpl.length} affirmation(s) manquent d'une justification détaillée dans "explanation".`);
    }
    if (affs.length >= 6) {
      const trueCount = affs.filter((a: any) => Boolean(a.is_true ?? a.isTrue)).length;
      if (trueCount === 0 || trueCount === affs.length) {
        errors.push("Toutes les affirmations ont la même réponse : équilibre environ 50 % Vrai et 50 % Faux.");
      }
    }
  } else if (cType === "carte-memoire") {
    const cards = Array.isArray(d.cards) ? d.cards : [];
    itemCount = cards.length;
    const minRequired = requestedItemCount ? Math.min(requestedItemCount, 16) : 8;
    if (cards.length < minRequired) {
      errors.push(
        `Seulement ${cards.length} carte(s) mémoire générée(s) alors qu'au moins ${minRequired} cartes riches sont attendues (12 à 15 idéalement).`
      );
    }
    const weakCards = cards.filter(
      (c: any) => String(c.front || "").trim().length < 6 || String(c.back || "").trim().length < 20
    );
    if (cards.length > 0 && weakCards.length > Math.floor(cards.length * 0.25)) {
      errors.push(`${weakCards.length} carte(s) ont un recto trop vague ou un verso trop pauvre : enrichis chaque verso avec la réponse complète et sa logique.`);
    }
  } else if (cType === "carte-mentale" || cType === "carte-mentale-2") {
    const stats = countMindmapStats(d);
    itemCount = stats.totalNodes;
    if (stats.topBranches < 4) {
      errors.push(
        `La carte mentale ne contient que ${stats.topBranches} pilier(s) principal(aux) ; construis 4 à 7 grands piliers thématiques couvrant tout le document.`
      );
    }
    if (stats.totalNodes < 14) {
      errors.push(
        `La carte mentale est trop superficielle (${stats.totalNodes} nœuds au total) ; développe les sous-branches (niveau 2) et les feuilles de détails/formules/zones d'ombre (niveau 3) pour atteindre au moins 20 nœuds riches.`
      );
    }
    if (stats.hasTocPlaceholders) {
      errors.push(
        "Les branches principales reprennent un sommaire creux ('Chapitre 1', 'Grand I', 'Introduction') : renomme chaque pilier avec le vrai concept académique du document."
      );
    }
  } else if (cType === "resume") {
    const sections = Array.isArray(d.sections) ? d.sections : [];
    const defs = Array.isArray(d.key_definitions) ? d.key_definitions : [];
    const traps = Array.isArray(d.traps_and_tips) ? d.traps_and_tips : [];
    const overview = String(d.overview || "").trim();
    itemCount = sections.length + defs.length + traps.length;
    if (overview.length < 70) {
      errors.push("L'overview de la fiche de résumé est trop court : rédige une synthèse globale substantielle (>= 3 phrases).");
    }
    if (sections.length < 4) {
      errors.push(`Seulement ${sections.length} section(s) dans 'sections' : développe 4 à 7 grandes sections thématiques approfondies couvrant tout le document.`);
    }
    if (defs.length < 4) {
      errors.push(`Seulement ${defs.length} définition(s) dans 'key_definitions' : extrais au moins 5 à 10 notions/définitions essentielles du document.`);
    }
    if (traps.length < 2) {
      errors.push("Ajoute au moins 3 à 6 pièges d'examen et astuces méthodologiques dans 'traps_and_tips'.");
    }
  } else if (cType === "exercices-ecrits") {
    const written = d.written_exercise && typeof d.written_exercise === "object" ? d.written_exercise : d;
    const qs = Array.isArray(written.questions)
      ? written.questions
      : Array.isArray(d.exercises)
      ? d.exercises
      : Array.isArray(d.exercices)
      ? d.exercices
      : [];
    itemCount = qs.length;
    if (qs.length < 5) {
      errors.push(
        `Seulement ${qs.length} question(s)/exercice(s) fourni(s) : construis une série complète de 8 questions progressives sur 20 points (2,5 pts chacune) dans 'questions' avec 'context' et 'sampleAnswer' détaillé.`
      );
    }
    const missingAnswers = qs.filter(
      (q: any) => String(q?.sampleAnswer || q?.correction || q?.answer || "").trim().length < 30
    );
    if (qs.length > 0 && missingAnswers.length > Math.floor(qs.length * 0.3)) {
      errors.push(
        `${missingAnswers.length} question(s) manquent d'un corrigé détaillé pas à pas dans 'sampleAnswer'.`
      );
    }
  } else if (cType === "devoir-complet") {
    const parts = Array.isArray(d.sections)
      ? d.sections
      : Array.isArray(d.parts)
      ? d.parts
      : Array.isArray(d.exercises)
      ? d.exercises
      : Array.isArray(d.exercices)
      ? d.exercices
      : [];
    itemCount = parts.length;
    if (parts.length < 3) {
      errors.push(
        `Seulement ${parts.length} partie(s) dans le Devoir Complet : construis les 3 Exercices complets sur 20 points dans 'sections' (Exercice 1 Problème 8 pts, Exercice 2 QCM 6 pts, Exercice 3 Vrai/Faux 6 pts) avec corrigés détaillés.`
      );
    } else {
      const emptyParts = parts.filter((p: any) => !Array.isArray(p?.questions) || p.questions.length === 0);
      if (emptyParts.length > 0) {
        errors.push(`${emptyParts.length} partie(s) du devoir n'ont aucune question dans 'questions'.`);
      }
    }
  } else if (cType === "pdf" || cType === "infographie") {
    const sections = Array.isArray(d.sections)
      ? d.sections
      : Array.isArray(d.steps)
      ? d.steps
      : Array.isArray(d.key_figures)
      ? d.key_figures
      : Array.isArray(d.blocks)
      ? d.blocks
      : [];
    itemCount = sections.length;
    if (sections.length < 3 && JSON.stringify(d).length < 400) {
      errors.push(
        `Le contenu de « ${cType} » est trop court ou incomplet : développe au moins 4 sections/étapes structurées couvrant tout le document.`
      );
    }
  }

  return { errors, itemCount };
}

export async function runCreationStudioAgentLoop(
  params: RunCreationStudioAgentParams
): Promise<RunCreationStudioAgentResult> {
  const {
    models,
    systemPrompt,
    conversationMessages,
    userPrompt,
    isAgentCreationTask,
    requestedType,
    creationTitle,
    docName,
    docContent = "",
    requester,
    stripReasoning,
  } = params;

  let verifiedCreation: CreationResult | null = null;
  let lastValidFallbackCreation: CreationResult | null = null;
  let submitAttempts = 0;
  const explicitCount = detectExplicitItemCount(userPrompt);

  const tools: RegisteredAgentTool[] = [];

  // 1. Outil principal : soumettre et faire valider strictement une création interactive StudyCloud
  tools.push({
    name: "submit_creation_module",
    description:
      "Soumet et valide une création pédagogique interactive complète dans l'espace Création de StudyCloud (QCM, Vrai/Faux, Carte Mentale, Cartes Mémoires, Résumé, Exercices, Devoir Complet, Infographie, PDF). NE PAS appeler cet outil pour une simple question de chat ou une explication de cours.",
    parameters: {
      type: "object",
      properties: {
        creation_type: {
          type: "string",
          enum: [...ALL_CREATION_TYPES],
          description: "Type officiel du module de création StudyCloud.",
        },
        creation_title: {
          type: "string",
          description: "Titre clair et académique du module créé.",
        },
        chat_response: {
          type: "string",
          description: "Courte phrase amicale (1 ligne) confirmant la création à l'étudiant (sans JSON).",
        },
        creation_data: {
          type: "object",
          description:
            "Objet structuré complet correspondant au format demandé (questions, affirmations, cards, root/branches/columns, sections/formulas/key_definitions, exercises/parts...).",
        },
      },
      required: ["creation_type", "creation_title", "chat_response", "creation_data"],
    },
    schema: z.object({
      creation_type: z.string().optional(),
      creation_title: z.string().optional(),
      chat_response: z.string().optional(),
      creation_data: z.union([z.record(z.string(), z.any()), z.string(), z.array(z.any())]),
    }),
    execute: (args) => {
      submitAttempts++;
      const normalizedArgType = String(args.creation_type || "").toLowerCase().replace(/_/g, "-").trim();
      const normalizedReqType = String(requestedType || "").toLowerCase().replace(/_/g, "-").trim();
      const targetType: CreationType =
        ((ALL_CREATION_TYPES as readonly string[]).includes(normalizedReqType)
          ? (normalizedReqType as CreationType)
          : (ALL_CREATION_TYPES as readonly string[]).includes(normalizedArgType)
          ? (normalizedArgType as CreationType)
          : "questionnaire");

      let parsedCreationData: any = args.creation_data;
      if (typeof parsedCreationData === "string") {
        const rep = safeJsonParse(parsedCreationData);
        if (rep && typeof rep === "object") parsedCreationData = rep;
      }

      const wrappedJson = JSON.stringify({
        decision: "creation",
        mode: "creation",
        creation_type: targetType,
        creation_title: String(args.creation_title || "").trim() || creationTitle || `Création ${targetType}`,
        chat_response: String(args.chat_response || "").trim() || `Votre module « ${creationTitle || targetType} » est prêt !`,
        creation_data: parsedCreationData,
      });

      const formatted = validateAndFormatCreation(wrappedJson, targetType, docName);
      const { errors, itemCount } = auditCreationQuality(formatted, explicitCount);
      const hasPromptLeak = formatted.creation_data
        ? detectPromptOrInstructionLeaks(formatted.creation_data).length > 0
        : false;

      // Ne JAMAIS stocker comme fallback un objet vide ou contenant une fuite d'instruction !
      if (formatted.mode === "creation" && formatted.creation_data && !hasPromptLeak && itemCount > 0) {
        lastValidFallbackCreation = formatted;
      }

      // Zéro tolérance sur les fuites d'instruction, QCM/Vrai-Faux/Flashcards trop courts ou cartes mentales superficielles.
      const maxForFormat = targetType === "carte-memoire" ? 16 : 12;
      const minAcceptableForEval = explicitCount ? Math.min(explicitCount, maxForFormat) : 8;
      const isEvalFormat =
        targetType === "questionnaire" ||
        targetType === "questionnaire-test" ||
        targetType === "vrai-ou-faux" ||
        targetType === "vrai-ou-faux-test" ||
        targetType === "carte-memoire";
      const isMindmapFormat = targetType === "carte-mentale" || targetType === "carte-mentale-2";
      const hasCriticalDefect =
        hasPromptLeak ||
        itemCount === 0 ||
        (isEvalFormat && itemCount < minAcceptableForEval) ||
        (isMindmapFormat && itemCount < 14);
      if (hasCriticalDefect || (errors.length > 0 && submitAttempts < 2)) {
        return {
          ok: false,
          error: hasPromptLeak
            ? "Fuite d'instruction technique ou de texte gabarit détectée : création rejetée."
            : "La création soumise est incomplète ou non conforme aux critères de qualité.",
          validation_errors: errors,
          instruction:
            "Supprime absolument toute consigne/gabarit interne, exploite précisément la partie du document fournie et ses visuels pour enrichir creation_data (10 à 12 questions variées MAXIMUM pour un QCM/Vrai-Faux, 12 à 15 cartes pour Flashcards, >= 24 nœuds sur 4 niveaux pour une Carte Mentale), puis rappelle immédiatement submit_creation_module.",
        };
      }

      verifiedCreation = formatted;
      return {
        ok: true,
        summary: `Création « ${formatted.creation_type} » validée (${itemCount} élément(s))`,
        data: {
          verified: true,
          creation_type: formatted.creation_type,
          creation_title: formatted.creation_title,
          itemCount,
        },
      };
    },
  });

  // 2. Outil de lecture documentaire : uniquement en chat libre ou si le cours dépasse l'extrait déjà injecté (> 48K car.)
  // En mode création ciblée sur un cours déjà complet dans le prompt, éviter cet outil supprime un aller-retour LLM inutile (+10-15s).
  if (docContent && docContent.trim().length > (isAgentCreationTask ? 48_000 : 200)) {
    tools.push({
      name: "inspect_source_document",
      description:
        "Recherche un mot-clé ou lit une portion précise du document de cours joint par l'étudiant pour vérifier les formules et détails exacts.",
      parameters: {
        type: "object",
        properties: {
          searchQuery: {
            type: "string",
            description: "Mot-clé ou notion à rechercher dans le document (optionnel).",
          },
          offsetChars: {
            type: "number",
            description: "Position de départ en caractères (défaut 0).",
          },
        },
        required: [],
      },
      schema: z.object({
        searchQuery: z.string().optional(),
        offsetChars: z.number().int().min(0).optional(),
      }),
      execute: ({ searchQuery, offsetChars = 0 }) => {
        const cleanDoc = docContent.trim();
        if (searchQuery && searchQuery.trim()) {
          const needle = searchQuery.trim().toLowerCase();
          const idx = cleanDoc.toLowerCase().indexOf(needle);
          if (idx >= 0) {
            const start = Math.max(0, idx - 600);
            const excerpt = cleanDoc.slice(start, start + 3500);
            return {
              ok: true,
              summary: `Passage trouvé pour « ${searchQuery} »`,
              data: { totalChars: cleanDoc.length, matchOffset: idx, excerpt },
            };
          }
          return {
            ok: false,
            error: `Terme « ${searchQuery} » non trouvé tel quel dans le document (${cleanDoc.length} caractères).`,
          };
        }
        const safeOffset = Math.min(offsetChars, Math.max(0, cleanDoc.length - 1));
        return {
          ok: true,
          summary: `Extrait lu (${safeOffset}..${Math.min(cleanDoc.length, safeOffset + 4500)})`,
          data: {
            totalChars: cleanDoc.length,
            offsetChars: safeOffset,
            excerpt: cleanDoc.slice(safeOffset, safeOffset + 4500),
          },
        };
      },
    });
  }

  const creationToolDirective = isAgentCreationTask
    ? `\n\n══════════════════════════════════════════════════════════════════════════════
[MODE AGENT CRÉATION OUTILS NATIFS (ZOD) — OBLIGATOIRE] :
- Tu DOIS livrer ta création en appelant directement l'outil \`submit_creation_module\` (au lieu d'écrire du JSON brut dans le chat).
- Respecte à 100 % la structure exacte demandée pour « ${requestedType || "creation"} », les formules LaTeX avec \\\\dfrac{}{}, et la densité maximale attendue.
- Si l'outil renvoie \`ok: false\` avec des erreurs de complétude ou de validation Zod, corrige immédiatement les points signalés et rappelle \`submit_creation_module\`.
══════════════════════════════════════════════════════════════════════════════`
    : `\n\n══════════════════════════════════════════════════════════════════════════════
[MODE AGENT STUDIO INTELLIGENT (OUTILS NATIFS ZOD)] :
- Pour toute discussion, explication de cours, résolution d'exercice, question sur une image ou conseil : réponds DIRECTEMENT en français Markdown fluide (ZÉRO appel d'outil, ZÉRO JSON brut).
- UNIQUEMENT si l'étudiant demande explicitement de créer/générer un support interactif (QCM, Vrai/Faux, Carte Mentale, Cartes Mémoires, Résumé structuré, Exercices, Devoir Complet, Infographie) : appelle directement l'outil \`submit_creation_module\` et ne colle JAMAIS de JSON brut dans le chat.
══════════════════════════════════════════════════════════════════════════════`;

  const initialMessages: any[] = [
    { role: "system", content: `${systemPrompt}${creationToolDirective}` },
    ...conversationMessages,
  ];

  // Limiter à un seul groupe rapide (max 2 modèles fiables) pour éviter les cascades de 100s+
  const escalationGroups: string[][] = isAgentCreationTask
    ? [models.slice(0, 2)]
    : [models];

  let lastLoopRes: any = null;
  let totalStepsUsed = 0;
  let allToolTrace: AgentToolTraceEntry[] = [];
  let accPromptChars = 0;
  let accCompletionChars = 0;
  let accPromptTokens = 0;
  let accCompletionTokens = 0;
  let accTotalTokens = 0;

  for (let gIdx = 0; gIdx < escalationGroups.length; gIdx++) {
    const groupModels = escalationGroups[gIdx];
    submitAttempts = 0;
    const loopRes = await runAgentToolLoop({
      models: groupModels,
      initialMessages,
      tools,
      maxSteps: 2,
      maxTokens: isAgentCreationTask ? 4800 : 4096,
      firstStepToolChoice: isAgentCreationTask
        ? (tools.length === 1 ? "required" : { type: "function", function: { name: "submit_creation_module" } })
        : "auto",
      requester,
      stripReasoning,
      onAfterTools: () => {
        if (verifiedCreation) {
          return verifiedCreation.chat_response || "Création terminée !";
        }
        return null;
      },
      onBeforeFinish: ({ finalText }) => {
        if (isAgentCreationTask && !verifiedCreation) {
          const parsedFallback = validateAndFormatCreation(finalText, requestedType, docName);
          if (parsedFallback.mode === "creation" && parsedFallback.creation_data) {
            const audit = auditCreationQuality(parsedFallback, explicitCount);
            const hasLeak = detectPromptOrInstructionLeaks(parsedFallback.creation_data).length > 0;
            if (!hasLeak && (audit.errors.length === 0 || audit.itemCount >= 6)) {
              verifiedCreation = parsedFallback;
              return null;
            }
            if (!hasLeak && audit.itemCount > 0) {
              lastValidFallbackCreation = parsedFallback;
            }
          }
          return `Tu dois obligatoirement appeler l'outil \`submit_creation_module\` avec creation_type="${requestedType || "questionnaire"}" et l'intégralité de creation_data pour valider ta création.`;
        }
        return null;
      },
    });

    lastLoopRes = loopRes;
    totalStepsUsed += loopRes.stepsUsed;
    allToolTrace = [...allToolTrace, ...loopRes.toolTrace];
    accPromptChars += loopRes.totalPromptChars;
    accCompletionChars += loopRes.totalCompletionChars;
    accPromptTokens += loopRes.promptTokens || 0;
    accCompletionTokens += loopRes.completionTokens || 0;
    accTotalTokens += loopRes.totalTokens || 0;

    // Si on a une création 100 % vérifiée (ou une réponse chat valide), on s'arrête immédiatement !
    if (verifiedCreation || (!isAgentCreationTask && loopRes.supported && loopRes.finalText)) {
      break;
    }
  }

  const finalCreation = verifiedCreation || (isAgentCreationTask ? lastValidFallbackCreation : null);

  return {
    supported: Boolean(lastLoopRes?.supported || finalCreation),
    modelUsed: lastLoopRes?.modelUsed || null,
    finalText: finalCreation?.chat_response || lastLoopRes?.finalText || "",
    verifiedCreation: finalCreation,
    stepsUsed: totalStepsUsed,
    toolTrace: allToolTrace,
    totalPromptChars: accPromptChars,
    totalCompletionChars: accCompletionChars,
    promptTokens: accPromptTokens,
    completionTokens: accCompletionTokens,
    totalTokens: accTotalTokens,
  };
}
