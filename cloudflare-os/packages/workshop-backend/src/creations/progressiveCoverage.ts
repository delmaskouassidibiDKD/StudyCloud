/**
 * ============================================================================
 * STUDYCLOUD - MOTEUR D'ANALYSE PROGRESSIVE PAR PARTIE & VARIATION DES FORMATS
 * ============================================================================
 * Économise temps, tokens et crédits tout en augmentant la profondeur pédagogique :
 *   1. Découpe le document (PDF, PPTX, DOCX, XLSX, Texte) en Parties logiques
 *      équilibrées (~7 500 à 11 000 car. par partie).
 *   2. Suit en D1 (`ai_document_section_coverage`, isolé par user_id + fingerprint
 *      + tool_type) quelles parties ont déjà été analysées, quels styles de
 *      questions ont déjà été utilisés et quelles questions/notions ont été posées.
 *   3. Création #1 -> Partie 1/N (Style 1 : Fondamentaux & Mécanismes)
 *      Création #2 -> Partie 2/N (Style 2 : Mises en Situation, Calculs & Cas)
 *      Création #3 -> Partie 3/N (Style 3 : Diagnostic d'Erreurs, Pièges & Comparaisons)
 *      Création #4+ -> Synthèse Transversale / Partie suivante (Style 4 : Maîtrise Avancée)
 *   4. Réutilise 100 % du cache Vision OCR + Blueprint sans réanalyser tout le PDF !
 * ============================================================================
 */

import {
  parseDocumentIntoSections,
  type DocumentSection,
} from "./documentSectionEngine.js";

export interface DocumentPartSlice {
  partIndex: number; // 1-based
  totalParts: number;
  label: string; // ex: "Pages 1–4" ou "Sections 1–3"
  sectionIndices: number[];
  pageNumbers: number[];
  text: string;
  charCount: number;
}

export interface QuestionStyleProfile {
  id: "fondamentaux" | "cas_calculs" | "pieges_comparaisons" | "synthese_critique";
  label: string;
  shortLabel: string;
  directive: string;
}

export interface ProgressiveCoverageMeta {
  partIndex: number;
  totalParts: number;
  partLabel: string;
  rangeLabel: string;
  coveredParts: number[];
  coveredPartsCount: number;
  nextPartIndex: number | null;
  hasMoreParts: boolean;
  allPartsCovered: boolean;
  isTransversalPass: boolean;
  styleId: QuestionStyleProfile["id"];
  styleLabel: string;
  nextStyleLabel: string;
  generationNumber: number;
  maxQuestions: number;
}

export interface ProgressiveSelectionResult {
  active: boolean;
  partSlice: DocumentPartSlice | null;
  focusedText: string;
  styleProfile: QuestionStyleProfile;
  previousConcepts: string[];
  coverageMeta: ProgressiveCoverageMeta;
  promptDirective: string;
  preferredVisualPages: number[];
}

export const PROGRESSIVE_EVAL_TYPES = new Set([
  "questionnaire",
  "questionnaire-test",
  "vrai-ou-faux",
  "vrai-ou-faux-test",
  "carte-memoire",
]);

export const MAX_QCM_VF_QUESTIONS = 12;

export const QUESTION_STYLE_PROFILES: QuestionStyleProfile[] = [
  {
    id: "fondamentaux",
    label: "Fondamentaux & Mécanismes",
    shortLabel: "Fondamentaux",
    directive:
      "STYLE DE QUESTIONS — SÉRIE 1 (FONDAMENTAUX & MÉCANISMES) : Construis des questions variées mêlant (a) compréhension fine des lois/définitions appliquées, (b) relations cause → effet et mécanismes internes du cours, (c) identification exacte des grandeurs, règles ou formules clés, et (d) vérification de la signification physique/conceptuelle.",
  },
  {
    id: "cas_calculs",
    label: "Mises en Situation, Calculs & Analyse de Cas",
    shortLabel: "Cas & Calculs",
    directive:
      "STYLE DE QUESTIONS — SÉRIE 2 (MISES EN SITUATION, CALCULS & ANALYSE DE CAS) : INTERDICTION de poser de simples questions de définition par cœur. Utilise d'autres formes de questions : (a) mini-scénarios concrets / études de cas chiffrés, (b) applications numériques ou calculs guidés à partir des formules du cours, (c) prédiction du comportement lorsqu'un paramètre varie (« Si X augmente / si on coupe Y, que devient Z ? »), et (d) interprétation de schémas, tableaux ou courbes.",
  },
  {
    id: "pieges_comparaisons",
    label: "Diagnostic d'Erreurs, Pièges & Comparaisons",
    shortLabel: "Pièges & Comparaisons",
    directive:
      "STYLE DE QUESTIONS — SÉRIE 3 (DIAGNOSTIC D'ERREURS, PIÈGES & COMPARAISONS) : Privilégie des formats analytiques originaux : (a) « Quelle affirmation/étape de raisonnement contient une erreur ? », (b) comparaisons fines entre deux configurations, méthodes ou concepts proches du cours, (c) conditions limites, exceptions et domaines de validité, et (d) pièges classiques d'examen avec distracteurs subtils.",
  },
  {
    id: "synthese_critique",
    label: "Synthèse Transversale & Maîtrise Avancée",
    shortLabel: "Synthèse Avancée",
    directive:
      "STYLE DE QUESTIONS — SÉRIE 4 (SYNTHÈSE TRANSVERSALE & MAÎTRISE AVANCÉE) : Crée des questions de niveau supérieur : (a) croisement de 2 notions complémentaires du cours dans un même énoncé, (b) justification du choix d'une méthode ou d'une protection/solution technique face à une contrainte réelle, (c) contre-exemples subtils et raisonnement par élimination rigoureux.",
  },
];

const ensuredCoverageDbs = new WeakSet<object>();

export async function ensureProgressiveCoverageTable(db: any): Promise<void> {
  if (!db || ensuredCoverageDbs.has(db as object)) return;
  try {
    await db
      .prepare(`
        CREATE TABLE IF NOT EXISTS ai_document_section_coverage (
          coverage_key TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          doc_fingerprint TEXT NOT NULL,
          tool_type TEXT NOT NULL,
          doc_name TEXT DEFAULT '',
          total_parts INTEGER DEFAULT 1,
          covered_parts_json TEXT DEFAULT '[]',
          used_styles_json TEXT DEFAULT '[]',
          covered_concepts_json TEXT DEFAULT '[]',
          generations_count INTEGER DEFAULT 0,
          updated_at INTEGER NOT NULL
        )
      `)
      .run();
    ensuredCoverageDbs.add(db as object);
  } catch {
    // Non-bloquant
  }
}

function buildRangeLabel(sections: DocumentSection[], partIndex: number, totalParts: number): string {
  if (!sections.length) return `Partie ${partIndex}/${totalParts}`;
  const first = sections[0];
  const last = sections[sections.length - 1];
  const nums = sections
    .map((s) => s.pageNumber)
    .filter((n): n is number => typeof n === "number" && Number.isFinite(n) && n > 0);

  if (nums.length > 0) {
    const minN = Math.min(...nums);
    const maxN = Math.max(...nums);
    const unit =
      first.unitType === "slide"
        ? "Diapos"
        : first.unitType === "sheet"
        ? "Feuilles"
        : first.unitType === "page"
        ? "Pages"
        : "Sections";
    const unitSing =
      first.unitType === "slide"
        ? "Diapo"
        : first.unitType === "sheet"
        ? "Feuille"
        : first.unitType === "page"
        ? "Page"
        : "Section";
    return minN === maxN ? `${unitSing} ${minN}` : `${unit} ${minN}–${maxN}`;
  }
  if (first.index === last.index) return `Section ${first.index}`;
  return `Sections ${first.index}–${last.index}`;
}

/**
 * Découpe le document en Parties logiques équilibrées (max 6 parties) pour analyser
 * profondément une portion ciblée à chaque création (rapide, économe, sans dilution).
 */
export function buildDocumentParts(
  fullText: string,
  docName = "",
  targetPartChars = 9500,
  maxParts = 6
): DocumentPartSlice[] {
  const raw = String(fullText || "").trim();
  if (!raw) return [];

  const sections = parseDocumentIntoSections(raw, docName);
  if (sections.length === 0) return [];

  // Document court (<= 11 500 car.) : 1 seule partie complète (0 perte, déjà ultra-rapide)
  if (raw.length <= 11_500 || sections.length <= 1) {
    const rangeLabel = buildRangeLabel(sections, 1, 1);
    return [
      {
        partIndex: 1,
        totalParts: 1,
        label: rangeLabel,
        sectionIndices: sections.map((s) => s.index),
        pageNumbers: sections
          .map((s) => s.pageNumber)
          .filter((n): n is number => typeof n === "number" && n > 0),
        text: raw.slice(0, 14_000),
        charCount: Math.min(raw.length, 14_000),
      },
    ];
  }

  const desiredParts = Math.max(
    2,
    Math.min(maxParts, Math.ceil(raw.length / targetPartChars), sections.length)
  );
  const perPartTarget = Math.ceil(raw.length / desiredParts);

  const grouped: DocumentSection[][] = [];
  let current: DocumentSection[] = [];
  let currentChars = 0;

  for (let i = 0; i < sections.length; i++) {
    const sec = sections[i];
    const secLen = Math.max(200, sec.text.length);
    const remainingSections = sections.length - i;
    const remainingPartsNeeded = desiredParts - grouped.length;

    const shouldCloseBefore =
      current.length > 0 &&
      grouped.length < desiredParts - 1 &&
      (currentChars + secLen > perPartTarget * 1.18 ||
        (currentChars >= perPartTarget * 0.72 && remainingSections >= remainingPartsNeeded));

    if (shouldCloseBefore) {
      grouped.push(current);
      current = [sec];
      currentChars = secLen;
    } else {
      current.push(sec);
      currentChars += secLen;
    }
  }
  if (current.length > 0) grouped.push(current);

  const totalParts = grouped.length;
  return grouped.map((secs, idx) => {
    const partIndex = idx + 1;
    const rangeLabel = buildRangeLabel(secs, partIndex, totalParts);
    const body = secs
      .map((s) => `### ${s.title}\n${s.text}`)
      .join("\n\n")
      .slice(0, 15_000);
    return {
      partIndex,
      totalParts,
      label: rangeLabel,
      sectionIndices: secs.map((s) => s.index),
      pageNumbers: secs
        .map((s) => s.pageNumber)
        .filter((n): n is number => typeof n === "number" && n > 0),
      text: body,
      charCount: body.length,
    };
  });
}

function detectExplicitPartNumber(userPrompt: string, totalParts: number): number | null {
  const m = String(userPrompt || "").match(/\bpartie\s*(?:n[°o]?\s*)?(\d{1,2})\b/i);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  if (!Number.isFinite(n) || n < 1 || n > totalParts) return null;
  return n;
}

function safeParseJsonArray<T>(raw: any): T[] {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === "string" && raw.trim()) {
    try {
      const p = JSON.parse(raw);
      if (Array.isArray(p)) return p;
    } catch {}
  }
  return [];
}

/**
 * Sélectionne automatiquement la prochaine partie non couverte du document +
 * le prochain profil de formes de questions variées (zéro répétition).
 */
export async function resolveProgressiveCreationSlice(params: {
  db: any;
  userId: string;
  docFingerprint: string;
  toolType: string;
  docName: string;
  fullDocText: string;
  userPrompt: string;
  requestedPartIndex?: number | null;
  userAlreadyScoped?: boolean;
}): Promise<ProgressiveSelectionResult | null> {
  const {
    db,
    userId,
    docFingerprint,
    toolType,
    docName,
    fullDocText,
    userPrompt,
    requestedPartIndex,
    userAlreadyScoped = false,
  } = params;

  const normTool = String(toolType || "").toLowerCase().replace(/_/g, "-").trim();
  if (!PROGRESSIVE_EVAL_TYPES.has(normTool)) return null;

  const trimmed = String(fullDocText || "").trim();
  if (trimmed.length < 180) return null;

  const parts = buildDocumentParts(trimmed, docName);
  if (parts.length === 0) return null;

  const coverageKey =
    userId && userId !== "default-user" && docFingerprint
      ? `${userId}:${docFingerprint}:${normTool}`
      : "";

  let coveredParts: number[] = [];
  let usedStyles: string[] = [];
  let previousConcepts: string[] = [];
  let generationsCount = 0;

  if (db && coverageKey) {
    try {
      await ensureProgressiveCoverageTable(db);
      const row: any = await db
        .prepare(
          `SELECT total_parts, covered_parts_json, used_styles_json, covered_concepts_json, generations_count
           FROM ai_document_section_coverage
           WHERE coverage_key = ? AND user_id = ?
           LIMIT 1`
        )
        .bind(coverageKey, userId)
        .first()
        .catch(() => null);

      if (row) {
        coveredParts = safeParseJsonArray<number>(row.covered_parts_json)
          .map((n) => Number(n))
          .filter((n) => Number.isInteger(n) && n >= 1 && n <= parts.length);
        usedStyles = safeParseJsonArray<string>(row.used_styles_json).map((s) => String(s));
        previousConcepts = safeParseJsonArray<string>(row.covered_concepts_json).map((s) => String(s));
        generationsCount = Math.max(0, Number(row.generations_count || 0));
      }
    } catch {}
  }

  // Choix de la partie à analyser :
  // 1) Partie explicite (bouton "Partie suivante" ou "Partie 2" dans le prompt)
  // 2) Prochaine partie non encore couverte dans D1
  // 3) Si toutes les parties sont déjà couvertes -> passe transversale multi-parties !
  const explicitPart =
    requestedPartIndex && requestedPartIndex >= 1 && requestedPartIndex <= parts.length
      ? requestedPartIndex
      : detectExplicitPartNumber(userPrompt, parts.length);

  let chosenPart: DocumentPartSlice;
  let isTransversalPass = false;

  if (userAlreadyScoped && !explicitPart) {
    // L'utilisateur a ciblé une plage de pages/thème explicite : on garde son extrait tel quel
    // tout en appliquant la rotation des formes de questions + anti-doublon !
    chosenPart = {
      partIndex: 1,
      totalParts: 1,
      label: "Portée ciblée",
      sectionIndices: [1],
      pageNumbers: [],
      text: trimmed.slice(0, 15_000),
      charCount: Math.min(trimmed.length, 15_000),
    };
  } else if (explicitPart) {
    chosenPart = parts[explicitPart - 1];
  } else {
    const coveredSet = new Set(coveredParts);
    const nextUncovered = parts.find((p) => !coveredSet.has(p.partIndex));
    if (nextUncovered) {
      chosenPart = nextUncovered;
    } else if (parts.length > 1) {
      // Toutes les parties ont été couvertes -> synthèse transversale multi-parties (extraits équilibrés de chaque partie)
      isTransversalPass = true;
      const perSliceCap = Math.max(1800, Math.floor(13_500 / parts.length));
      const mergedTransversal = parts
        .map((p) => `[EXTRAIT PARTIE ${p.partIndex}/${parts.length} — ${p.label}]\n${p.text.slice(0, perSliceCap)}`)
        .join("\n\n");
      chosenPart = {
        partIndex: ((generationsCount) % parts.length) + 1,
        totalParts: parts.length,
        label: `Synthèse transversale (Parties 1–${parts.length})`,
        sectionIndices: parts.flatMap((p) => p.sectionIndices),
        pageNumbers: parts.flatMap((p) => p.pageNumbers).slice(0, 12),
        text: mergedTransversal,
        charCount: mergedTransversal.length,
      };
    } else {
      chosenPart = parts[0];
    }
  }

  // Rotation automatique du profil de formes de questions (jamais 2 fois le même style d'affilée)
  const styleIdx = generationsCount % QUESTION_STYLE_PROFILES.length;
  const styleProfile = QUESTION_STYLE_PROFILES[styleIdx];
  const nextStyleProfile = QUESTION_STYLE_PROFILES[(generationsCount + 1) % QUESTION_STYLE_PROFILES.length];

  const projectedCovered = Array.from(
    new Set([...coveredParts, ...(isTransversalPass ? parts.map((p) => p.partIndex) : [chosenPart.partIndex])])
  ).sort((a, b) => a - b);
  const nextUncoveredAfter = parts.find((p) => !projectedCovered.includes(p.partIndex)) || null;
  const allPartsCoveredAfter = projectedCovered.length >= parts.length;
  const partLabel = isTransversalPass
    ? `Synthèse transversale (${parts.length} parties)`
    : parts.length > 1
    ? `Partie ${chosenPart.partIndex}/${parts.length} · ${chosenPart.label}`
    : `${chosenPart.label}`;

  const coverageMeta: ProgressiveCoverageMeta = {
    partIndex: chosenPart.partIndex,
    totalParts: parts.length,
    partLabel,
    rangeLabel: chosenPart.label,
    coveredParts: projectedCovered,
    coveredPartsCount: projectedCovered.length,
    nextPartIndex: nextUncoveredAfter ? nextUncoveredAfter.partIndex : null,
    hasMoreParts: Boolean(nextUncoveredAfter),
    allPartsCovered: allPartsCoveredAfter,
    isTransversalPass,
    styleId: styleProfile.id,
    styleLabel: styleProfile.label,
    nextStyleLabel: nextStyleProfile.label,
    generationNumber: generationsCount + 1,
    maxQuestions: normTool === "carte-memoire" ? 14 : MAX_QCM_VF_QUESTIONS,
  };

  const antiDupBlock =
    previousConcepts.length > 0
      ? `\nNOTIONS / QUESTIONS DÉJÀ TRAITÉES DANS LES CRÉATIONS PRÉCÉDENTES (INTERDICTION ABSOLUE DE LES RÉPÉTER OU PARAPHRASER) :\n${previousConcepts
          .slice(-24)
          .map((c) => `- ${c}`)
          .join("\n")}`
      : "";

  const partInstruction =
    parts.length > 1 && !isTransversalPass
      ? `ANALYSE PROGRESSIVE CIBLÉE — ${partLabel.toUpperCase()} :
- Cette création porte PRIORITAIREMENT ET EN PROFONDEUR sur la Partie ${chosenPart.partIndex}/${parts.length} (${chosenPart.label}) du document « ${docName || "Cours"} ».
- Les autres parties seront traitées dans les créations suivantes afin de couvrir 100 % du document sans surcharge ni répétition.
- Exploite TOUS les détails, formules, cas, chiffres et nuances présents dans cette partie.`
      : isTransversalPass
      ? `PASSE TRANSVERSALE MULTI-PARTIES (${parts.length} PARTIES DÉJÀ ANALYSÉES) :
- Toutes les parties individuelles ont déjà été explorées. Construis des questions transversales INÉDITES reliant plusieurs parties du document entre elles.`
      : `ANALYSE APPROFONDIE DU DOCUMENT (SÉRIE #${generationsCount + 1} — NOUVEL ANGLE) :
- Renouvelle totalement les formes de questions par rapport aux séries précédentes.`;

  const maxCountLine =
    normTool === "carte-memoire"
      ? "VOLUME STRICT : Génère entre 10 et 14 cartes mémoires denses (14 MAXIMUM)."
      : `VOLUME STRICT : Génère entre 10 et ${MAX_QCM_VF_QUESTIONS} questions/affirmations de haute qualité (${MAX_QCM_VF_QUESTIONS} MAXIMUM STRICT, jamais plus de ${MAX_QCM_VF_QUESTIONS}).`;

  const promptDirective = `[🎯 STRATÉGIE D'ANALYSE PROGRESSIVE & FORMES VARIÉES — GÉNÉRATION #${generationsCount + 1}]
${partInstruction}
${maxCountLine}
${styleProfile.directive}${antiDupBlock}`;

  return {
    active: true,
    partSlice: chosenPart,
    focusedText: chosenPart.text,
    styleProfile,
    previousConcepts,
    coverageMeta,
    promptDirective,
    preferredVisualPages: chosenPart.pageNumbers,
  };
}

/**
 * Extrait les intitulés compacts des questions/affirmations/cartes générées
 * pour alimenter la mémoire anti-doublon des créations suivantes.
 */
export function extractGeneratedConceptSummaries(toolType: string, creationData: any): string[] {
  if (!creationData || typeof creationData !== "object") return [];
  const normTool = String(toolType || "").toLowerCase();
  const out: string[] = [];
  const push = (val: any) => {
    const clean = String(val || "").replace(/\s+/g, " ").trim();
    if (clean.length >= 10 && out.length < 18) {
      out.push(clean.slice(0, 125));
    }
  };
  if (normTool.includes("vrai-ou-faux") && Array.isArray(creationData.affirmations)) {
    creationData.affirmations.forEach((a: any) => push(a?.statement || a?.affirmation || a?.text));
  } else if (normTool === "carte-memoire" && Array.isArray(creationData.cards)) {
    creationData.cards.forEach((c: any) => push(c?.front || c?.question));
  } else if (Array.isArray(creationData.questions)) {
    creationData.questions.forEach((q: any) => push(q?.question || q?.texte || q?.title));
  }
  return out;
}

/**
 * Persiste dans D1 l'avancement de couverture après une création réussie.
 */
export async function recordProgressiveCreationCoverage(params: {
  db: any;
  userId: string;
  docFingerprint: string;
  toolType: string;
  docName: string;
  coverageMeta: ProgressiveCoverageMeta;
  generatedConcepts: string[];
}): Promise<void> {
  const { db, userId, docFingerprint, toolType, docName, coverageMeta, generatedConcepts } = params;
  if (!db || !userId || userId === "default-user" || !docFingerprint) return;
  const normTool = String(toolType || "").toLowerCase().replace(/_/g, "-").trim();
  if (!PROGRESSIVE_EVAL_TYPES.has(normTool)) return;

  const coverageKey = `${userId}:${docFingerprint}:${normTool}`;
  try {
    await ensureProgressiveCoverageTable(db);
    const existing: any = await db
      .prepare(
        `SELECT covered_parts_json, used_styles_json, covered_concepts_json, generations_count
         FROM ai_document_section_coverage
         WHERE coverage_key = ? AND user_id = ?
         LIMIT 1`
      )
      .bind(coverageKey, userId)
      .first()
      .catch(() => null);

    const prevParts = safeParseJsonArray<number>(existing?.covered_parts_json);
    const prevStyles = safeParseJsonArray<string>(existing?.used_styles_json);
    const prevConcepts = safeParseJsonArray<string>(existing?.covered_concepts_json);
    const prevCount = Math.max(0, Number(existing?.generations_count || 0));

    const mergedParts = Array.from(new Set([...prevParts, ...coverageMeta.coveredParts])).sort((a, b) => a - b);
    const mergedStyles = [...prevStyles, coverageMeta.styleId].slice(-12);
    const mergedConcepts = Array.from(new Set([...prevConcepts, ...generatedConcepts])).slice(-60);

    await db
      .prepare(
        `INSERT INTO ai_document_section_coverage (
          coverage_key, user_id, doc_fingerprint, tool_type, doc_name, total_parts,
          covered_parts_json, used_styles_json, covered_concepts_json, generations_count, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(coverage_key) DO UPDATE SET
          doc_name = excluded.doc_name,
          total_parts = excluded.total_parts,
          covered_parts_json = excluded.covered_parts_json,
          used_styles_json = excluded.used_styles_json,
          covered_concepts_json = excluded.covered_concepts_json,
          generations_count = excluded.generations_count,
          updated_at = excluded.updated_at
        WHERE ai_document_section_coverage.user_id = excluded.user_id`
      )
      .bind(
        coverageKey,
        userId,
        docFingerprint,
        normTool,
        String(docName || "").slice(0, 200),
        coverageMeta.totalParts,
        JSON.stringify(mergedParts),
        JSON.stringify(mergedStyles),
        JSON.stringify(mergedConcepts),
        prevCount + 1,
        Date.now()
      )
      .run();
  } catch {
    // Non-bloquant
  }
}
