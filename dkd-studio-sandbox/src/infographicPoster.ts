import puppeteer from "@cloudflare/puppeteer";
import type { Env } from "./types";
import { generateWorkspaceImageBase64 } from "./imageGen";

export interface CourseImageInput {
  base64: string;
  mimeType?: string;
  name?: string;
}

type LayoutType = "timeline" | "process" | "comparison" | "hierarchy" | "bento";
type IconKey =
  | "book"
  | "bolt"
  | "cycle"
  | "scale"
  | "layers"
  | "target"
  | "formula"
  | "bulb"
  | "shield"
  | "clock"
  | "compass"
  | "flask";

interface ConceptItem {
  marker: string;
  term: string;
  definition: string;
  icon: IconKey;
  example: string;
  subPoints: string[];
  transitionToNext?: string;
}

interface LogicalLink {
  from: string;
  relation: string;
  to: string;
  kind: "cause" | "opposition" | "step" | "hierarchy";
}

interface HardDataItem {
  category: string;
  label: string;
  value: string;
  note: string;
}

interface ComparisonRow {
  criterion: string;
  left: string;
  right: string;
}

interface ComparisonSection {
  title: string;
  leftTitle: string;
  rightTitle: string;
  rows: ComparisonRow[];
}

interface HierarchyBranch {
  title: string;
  definition: string;
  children: string[];
  example: string;
}

interface HierarchySection {
  rootTitle: string;
  rootSubtitle: string;
  branches: HierarchyBranch[];
}

interface ExamTrapItem {
  title: string;
  text: string;
}

interface PedagogicalBlueprint {
  layoutType: LayoutType;
  isCycle: boolean;
  layoutRationale: string;
  subject: string;
  title: string;
  filRouge: string;
  concepts: ConceptItem[];
  logicalLinks: LogicalLink[];
  hardData: HardDataItem[];
  comparison: ComparisonSection | null;
  hierarchy: HierarchySection | null;
  examTraps: ExamTrapItem[];
  takeaways: string[];
  mnemonic: string;
  heroVisualPrompt: string;
}

const VALID_LAYOUTS = new Set<LayoutType>(["timeline", "process", "comparison", "hierarchy", "bento"]);
const VALID_ICONS = new Set<IconKey>([
  "book",
  "bolt",
  "cycle",
  "scale",
  "layers",
  "target",
  "formula",
  "bulb",
  "shield",
  "clock",
  "compass",
  "flask",
]);

function runWithTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timeout (${ms}ms)`)), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      }
    );
  });
}

function escapeHtml(raw: string): string {
  return String(raw || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Troncature propre au mot près (ne coupe jamais un mot en plein milieu).
 */
function clampText(raw: unknown, maxChars: number): string {
  const clean = String(raw ?? "")
    .replace(/\s+/g, " ")
    .replace(/^[-•*·\s]+/, "")
    .trim();
  if (!clean) return "";
  if (clean.length <= maxChars) return clean;
  const cut = clean.slice(0, maxChars - 1);
  const lastSpace = cut.lastIndexOf(" ");
  const safe = lastSpace > Math.floor(maxChars * 0.6) ? cut.slice(0, lastSpace) : cut;
  return `${safe.replace(/[,;:(\-–—]+$/, "").trim()}…`;
}

/**
 * Formate proprement les formules (fractions \frac{a}{b}, exposants ^, indices _,
 * symboles grecs et opérateurs) en HTML typographique net.
 */
function formatFormulaHtml(raw: string): string {
  let s = escapeHtml(String(raw || "").trim());
  s = s.replace(/\$\$/g, "").replace(/\$/g, "");
  s = s.replace(
    /\\d?frac\{([^{}]+)\}\{([^{}]+)\}/g,
    '<span class="math-frac"><span class="math-num">$1</span><span class="math-den">$2</span></span>'
  );
  const symbols: Array<[RegExp, string]> = [
    [/\\times\b/g, "×"],
    [/\\cdot\b/g, "·"],
    [/\\div\b/g, "÷"],
    [/\\pm\b/g, "±"],
    [/\\leq?\b/g, "≤"],
    [/\\geq?\b/g, "≥"],
    [/\\neq\b/g, "≠"],
    [/\\approx\b/g, "≈"],
    [/\\rightarrow\b|\\to\b/g, "→"],
    [/\\Rightarrow\b/g, "⇒"],
    [/\\leftrightarrow\b/g, "↔"],
    [/\\sqrt\{([^{}]+)\}/g, "√($1)"],
    [/\\alpha\b/g, "α"],
    [/\\beta\b/g, "β"],
    [/\\gamma\b/g, "γ"],
    [/\\delta\b/g, "δ"],
    [/\\Delta\b/g, "Δ"],
    [/\\theta\b/g, "θ"],
    [/\\lambda\b/g, "λ"],
    [/\\mu\b/g, "μ"],
    [/\\pi\b/g, "π"],
    [/\\rho\b/g, "ρ"],
    [/\\sigma\b/g, "σ"],
    [/\\Sigma\b/g, "Σ"],
    [/\\phi\b|\\varphi\b/g, "φ"],
    [/\\omega\b/g, "ω"],
    [/\\Omega\b/g, "Ω"],
  ];
  for (const [rx, rep] of symbols) s = s.replace(rx, rep);
  s = s.replace(/\^\{([^{}]+)\}/g, "<sup>$1</sup>");
  s = s.replace(/\^([a-zA-Z0-9+-])/g, "<sup>$1</sup>");
  s = s.replace(/_\{([^{}]+)\}/g, "<sub>$1</sub>");
  s = s.replace(/_([a-zA-Z0-9])/g, "<sub>$1</sub>");
  s = s.replace(/\\(?:text|mathrm|mathbf)\{([^{}]+)\}/g, "$1");
  return s;
}

function stripPdfNoise(raw: string): string {
  return String(raw || "")
    .replace(/\[-{2,}\s*Page\s*\d+\s*\/\s*\d+\s*-{2,}\]/gi, "\n")
    .replace(/\bPage\s+\d+\s*(?:\/|sur)\s*\d+\b/gi, " ")
    .replace(/\bDOC-\d{6,}[-\w.]*\b/gi, " ")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function sampleFullCourseText(rawText: string, maxChars = 24_000): string {
  const clean = stripPdfNoise(rawText);
  if (clean.length <= maxChars) return clean;
  const headSize = Math.floor(maxChars * 0.42);
  const midSize = Math.floor(maxChars * 0.30);
  const tailSize = maxChars - headSize - midSize;
  const midStart = Math.max(headSize, Math.floor((clean.length - midSize) / 2));
  const tailStart = Math.max(midStart + midSize, clean.length - tailSize);
  return [
    clean.slice(0, headSize).trim(),
    "\n\n[... PARTIE CENTRALE DU COURS ...]\n\n",
    clean.slice(midStart, midStart + midSize).trim(),
    "\n\n[... FIN DU COURS ...]\n\n",
    clean.slice(tailStart).trim(),
  ].join("");
}

async function analyzeCourseImagesWithVision(
  env: Env,
  images: CourseImageInput[]
): Promise<string> {
  if (!env.AI || !Array.isArray(images) || images.length === 0) return "";
  const selected = images
    .filter((img) => img && typeof img.base64 === "string" && img.base64.length > 100)
    .slice(0, 3);
  if (selected.length === 0) return "";

  const descriptions: string[] = [];
  await Promise.all(
    selected.map(async (img, idx) => {
      try {
        const mime = img.mimeType && img.mimeType.startsWith("image/") ? img.mimeType : "image/jpeg";
        const dataUrl = img.base64.startsWith("data:") ? img.base64 : `data:${mime};base64,${img.base64}`;
        const res: any = await runWithTimeout(
          env.AI.run("@cf/google/gemma-4-26b-a4b-it" as any, {
            messages: [
              {
                role: "user",
                content: [
                  {
                    type: "text",
                    text: "Extrais uniquement les notions clés, données chiffrées, formules, dates ou relations visibles sur cette image de cours (3 phrases courtes maximum).",
                  },
                  {
                    type: "image_url",
                    image_url: { url: dataUrl },
                  },
                ],
              },
            ],
            max_tokens: 220,
            temperature: 0.15,
          }),
          12_000,
          `vision-img-${idx}`
        );
        const text = String(res?.response || res?.choices?.[0]?.message?.content || "").trim();
        if (text.length >= 16) {
          descriptions.push(`Schéma #${idx + 1}: ${text}`);
        }
      } catch {}
    })
  );

  return descriptions.join("\n");
}

function parseJsonObjectLoose(raw: string): any | null {
  const cleaned = String(raw || "")
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  const slice = cleaned.slice(start, end + 1);
  try {
    return JSON.parse(slice);
  } catch {
    try {
      return JSON.parse(slice.replace(/,\s*([}\]])/g, "$1"));
    } catch {
      return null;
    }
  }
}

function normalizeIcon(raw: unknown, fallbackIdx: number): IconKey {
  const key = String(raw || "").trim().toLowerCase() as IconKey;
  if (VALID_ICONS.has(key)) return key;
  const cycle: IconKey[] = ["book", "bolt", "target", "layers", "compass", "bulb"];
  return cycle[fallbackIdx % cycle.length];
}

function normalizeLinkKind(raw: unknown): LogicalLink["kind"] {
  const k = String(raw || "").trim().toLowerCase();
  if (k === "cause" || k === "opposition" || k === "step" || k === "hierarchy") return k;
  return "cause";
}

function inferFallbackLayout(text: string, subject: string): { layoutType: LayoutType; isCycle: boolean } {
  const hay = `${subject} ${text.slice(0, 3500)}`.toLowerCase();
  if (/\b(cycle|boucle|photosynth|mitose|méiose|circulation|respiration cellulaire)\b/.test(hay)) {
    return { layoutType: "timeline", isCycle: true };
  }
  if (/\b(siècle|guerre|révolution|chronolog|époque|antiquité|moyen âge|19\d\d|18\d\d|17\d\d)\b/.test(hay)) {
    return { layoutType: "timeline", isCycle: false };
  }
  if (/\b(avantage|inconvénient|versus|\bvs\b|comparatif|opposition|différence entre|théories opposées)\b/.test(hay)) {
    return { layoutType: "comparison", isCycle: false };
  }
  if (/\b(classification|taxonomie|catégor|hiérarch|anatomie|droit|juridiction|famille de|sous-catégor)\b/.test(hay)) {
    return { layoutType: "hierarchy", isCycle: false };
  }
  if (/\b(étape|algorithme|méthode|protocole|réaction chimique|procédure|dimensionnement|résolution)\b/.test(hay)) {
    return { layoutType: "process", isCycle: false };
  }
  return { layoutType: "bento", isCycle: false };
}

/**
 * ÉTAPE 1 DU PIPELINE : Classification de la nature du cours + Extraction structurée
 * stricte (règle 20% du texte pour 80% du sens, limites strictes de caractères).
 */
async function extractPedagogicalBlueprint(
  env: Env,
  params: {
    subject: string;
    courseText: string;
    visionNotes: string;
  }
): Promise<PedagogicalBlueprint> {
  const cleanSubject = /^DOC-\d/i.test(params.subject) ? "" : params.subject.trim();
  const sampledCourse = sampleFullCourseText(params.courseText, 24_000);

  const systemPrompt = `Tu es un Ingénieur Pédagogique expert en mémorisation visuelle.
Tu conçois des infographies de révision d'élite suivant la règle d'or : 20 % du texte pour 80 % du sens.

FILTRE STRICT — NE GARDE QUE CES 5 ÉLÉMENTS :
1. Le fil rouge (1 phrase courte ≤ 130 car.) : problématique ou objectif central du chapitre.
2. Les concepts clés & définitions courtes (4 à 5 notions) : terme exact + explication ramenée à 15-20 mots MAX (≤ 120 car.).
3. Les liens logiques (PRIORITAIRE) : cause → effet, oppositions (A vs B), étapes d'un processus (1 → 2 → 3) ou hiérarchies.
4. Les données « dures » : dates exactes, chiffres clés, formules mathématiques, lois, normes, auteurs ou théorèmes.
5. Les exemples marquants & pièges d'examen : 1 exemple concret court par notion + 1 à 2 pièges classiques à éviter.

SUPPRIME IMPITOYABLEMENT :
- Phrases de transition, introductions longues, anecdotes secondaires, répétitions, blabla général.
- Tout nom de fichier technique (DOC-...) ou numéro de page.
- ZÉRO paragraphe dense. Chaque champ doit rester ultra-concis, direct et mémorisable.

CLASSIFICATION DU MODÈLE VISUEL (choisis le SEUL layoutType qui correspond à la nature réelle du cours) :
- "timeline" : Histoire, évolution, dates, ou biologie/cycles (mets "isCycle": true si c'est un cycle circulaire).
- "process" : Méthode, algorithme, réaction chimique, procédure, fonctionnement par étapes (1 → 2 → 3).
- "comparison" : Théories opposées, avantages/inconvénients, comparaison entre 2 systèmes/notions (A vs B).
- "hierarchy" : Classification, droit, anatomie, catégories et sous-catégories imbriquées.
- "bento" : Notions variées autour d'un même thème (grille structurée).

Retourne UNIQUEMENT un objet JSON valide, sans markdown ni texte autour.`;

  const userPrompt = `Analyse le cours ci-dessous et renvoie STRICTEMENT ce JSON en respectant TOUTES les limites de caractères :
{
  "layoutType": "timeline | process | comparison | hierarchy | bento",
  "isCycle": false,
  "layoutRationale": "Pourquoi cette structure visuelle correspond au cours (≤ 70 car.)",
  "subject": "Matière (≤ 28 car., ex: Biologie, Histoire, Physique, Droit, Électrotechnique)",
  "title": "Titre clair du chapitre (≤ 52 car., JAMAIS un nom de fichier)",
  "filRouge": "1 seule phrase résumant l'enjeu central du chapitre (≤ 130 car.)",
  "concepts": [
    {
      "marker": "Repère court : date, Étape 1, Phase A, ou catégorie (≤ 20 car.)",
      "term": "Terme exact du concept (≤ 36 car.)",
      "definition": "Définition ultra-précise en 15-20 mots MAXIMUM (≤ 120 car.)",
      "icon": "book | bolt | cycle | scale | layers | target | formula | bulb | shield | clock | compass | flask",
      "example": "1 exemple concret marquant tiré du cours (≤ 105 car.)",
      "subPoints": ["Point clé court optionnel (≤ 70 car.)"],
      "transitionToNext": "Lien court vers l'étape suivante si timeline/process (≤ 36 car., sinon vide)"
    }
  ],
  "logicalLinks": [
    {
      "from": "Concept A (≤ 30 car.)",
      "relation": "verbe logique court ex: provoque / s'oppose à / mène à / englobe (≤ 26 car.)",
      "to": "Concept B (≤ 30 car.)",
      "kind": "cause | opposition | step | hierarchy"
    }
  ],
  "hardData": [
    {
      "category": "Formule | Date | Chiffre | Loi | Théorème | Norme | Auteur",
      "label": "Nom de la donnée ou formule (≤ 36 car.)",
      "value": "Date exacte, valeur, formule LaTeX simple ou règle (≤ 90 car.)",
      "note": "Unités, sens ou condition d'usage (≤ 72 car.)"
    }
  ],
  "comparison": {
    "title": "Comparatif clé (OBLIGATOIRE si layoutType = comparison, sinon null)",
    "leftTitle": "Notion / Théorie A (≤ 30 car.)",
    "rightTitle": "Notion / Théorie B (≤ 30 car.)",
    "rows": [
      { "criterion": "Critère (≤ 26 car.)", "left": "Point A concis (≤ 75 car.)", "right": "Point B concis (≤ 75 car.)" }
    ]
  },
  "hierarchy": {
    "rootTitle": "Concept racine (OBLIGATOIRE si layoutType = hierarchy, sinon null)",
    "rootSubtitle": "Critère de classement (≤ 70 car.)",
    "branches": [
      {
        "title": "Catégorie (≤ 32 car.)",
        "definition": "Définition ≤ 15 mots (≤ 95 car.)",
        "children": ["Sous-élément 1 (≤ 52 car.)", "Sous-élément 2 (≤ 52 car.)"],
        "example": "Exemple concret (≤ 85 car.)"
      }
    ]
  },
  "examTraps": [
    {
      "title": "Piège d'examen classique (≤ 40 car.)",
      "text": "L'erreur fréquente + comment l'éviter en 1 phrase courte (≤ 115 car.)"
    }
  ],
  "takeaways": [
    "Point essentiel #1 ultra-court à retenir avant le contrôle (≤ 90 car.)",
    "Point essentiel #2 ultra-court (≤ 90 car.)",
    "Point essentiel #3 ultra-court (≤ 90 car.)"
  ],
  "mnemonic": "Astuce mnémotechnique courte ou moyen mémo concret (≤ 105 car., ou vide si non pertinent)",
  "heroVisualPrompt": "Minimalist flat editorial vector-style spot illustration on pure white background depicting the core theme with clean geometric academic objects, soft slate-blue and emerald accents, STRICTLY NO TEXT, NO LETTERS, NO NUMBERS, NO LABELS"
}

CONTRAINTES QUANTITATIVES STRICTES :
- concepts : exactement 4 ou 5 éléments (jamais plus de 5, jamais de paragraphe).
- logicalLinks : 3 à 4 relations logiques VRAIES entre les concepts du cours.
- hardData : 3 à 4 données dures exactes du cours (formules, dates, chiffres, lois, auteurs ou normes).
- examTraps : 1 à 2 pièges d'examen concrets.
- takeaways : exactement 3 points ultra-courts.
- Si layoutType = "comparison", remplis "comparison" avec 4 lignes précises et mets "hierarchy": null.
- Si layoutType = "hierarchy", remplis "hierarchy" avec 3 ou 4 branches et mets "comparison": null.
${cleanSubject ? `\nTHÈME / ANGLE DEMANDÉ : ${cleanSubject}` : ""}
${params.visionNotes ? `\nÉLÉMENTS EXTRAITS DES IMAGES DU COURS :\n${params.visionNotes}` : ""}
${sampledCourse ? `\nCOURS SOURCE :\n${sampledCourse}` : `\nSujet libre sans fichier : crée une fiche visuelle de révision ultra-précise sur « ${cleanSubject || "ce sujet"} ».`}`;

  const models = [
    "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    "@cf/google/gemma-4-26b-a4b-it",
  ];

  let parsed: any = null;
  if (env.AI) {
    for (const model of models) {
      try {
        const res: any = await runWithTimeout(
          env.AI.run(model as any, {
            messages: [
              { role: "system", content: systemPrompt },
              { role: "user", content: userPrompt },
            ],
            max_tokens: 2400,
            temperature: 0.2,
          }),
          32_000,
          `blueprint-${model}`
        );
        const raw = String(res?.response || res?.choices?.[0]?.message?.content || "").trim();
        const obj = parseJsonObjectLoose(raw);
        if (obj && (Array.isArray(obj.concepts) || obj.comparison || obj.hierarchy)) {
          parsed = obj;
          break;
        }
      } catch {}
    }
  }

  const inferred = inferFallbackLayout(sampledCourse, cleanSubject);
  const rawLayout = String(parsed?.layoutType || "").trim().toLowerCase() as LayoutType;
  let layoutType: LayoutType = VALID_LAYOUTS.has(rawLayout) ? rawLayout : inferred.layoutType;
  const isCycle = layoutType === "timeline" && Boolean(parsed?.isCycle ?? inferred.isCycle);

  const title = clampText(parsed?.title || cleanSubject || "Synthèse de révision", 56);
  const subject = clampText(parsed?.subject || "Révision", 28);
  const filRouge = clampText(
    parsed?.filRouge ||
      `Comprendre la structure logique et les points clés à maîtriser sur « ${title} ».`,
    136
  );

  const concepts: ConceptItem[] = (Array.isArray(parsed?.concepts) ? parsed.concepts : [])
    .slice(0, 5)
    .map((c: any, idx: number) => ({
      marker: clampText(c?.marker || (layoutType === "process" ? `Étape ${idx + 1}` : `Notion ${idx + 1}`), 22),
      term: clampText(c?.term || `Concept ${idx + 1}`, 40),
      definition: clampText(c?.definition || "", 126),
      icon: normalizeIcon(c?.icon, idx),
      example: clampText(c?.example || "", 114),
      subPoints: (Array.isArray(c?.subPoints) ? c.subPoints : [])
        .map((sp: any) => clampText(sp, 76))
        .filter(Boolean)
        .slice(0, 2),
      transitionToNext: clampText(c?.transitionToNext || "", 38) || undefined,
    }))
    .filter((c: ConceptItem) => c.term && (c.definition || c.example));

  // Fallback extraction si le LLM n'a pas renvoyé assez de concepts
  if (concepts.length < 2) {
    const segs = stripPdfNoise(params.courseText)
      .split(/\n{2,}/)
      .map((s) => s.trim())
      .filter((s) => s.length > 35)
      .slice(0, 4);
    segs.forEach((seg, idx) => {
      const lines = seg.split("\n").map((l) => l.trim()).filter(Boolean);
      concepts.push({
        marker: `Repère ${idx + 1}`,
        term: clampText(lines[0] || `Notion clé ${idx + 1}`, 40),
        definition: clampText(lines[1] || seg, 122),
        icon: normalizeIcon("", idx),
        example: clampText(lines[2] || "", 108),
        subPoints: [],
      });
    });
  }

  const logicalLinks: LogicalLink[] = (Array.isArray(parsed?.logicalLinks) ? parsed.logicalLinks : [])
    .slice(0, 4)
    .map((l: any) => ({
      from: clampText(l?.from, 32),
      relation: clampText(l?.relation || "mène à", 28),
      to: clampText(l?.to, 32),
      kind: normalizeLinkKind(l?.kind),
    }))
    .filter((l: LogicalLink) => l.from && l.to);

  if (logicalLinks.length === 0 && concepts.length >= 2) {
    for (let i = 0; i < Math.min(3, concepts.length - 1); i++) {
      logicalLinks.push({
        from: clampText(concepts[i].term, 30),
        relation: concepts[i].transitionToNext || (layoutType === "process" ? "conduit à" : "est lié à"),
        to: clampText(concepts[i + 1].term, 30),
        kind: layoutType === "process" ? "step" : "cause",
      });
    }
  }

  const hardData: HardDataItem[] = (Array.isArray(parsed?.hardData) ? parsed.hardData : [])
    .slice(0, 4)
    .map((d: any) => ({
      category: clampText(d?.category || "Repère", 18),
      label: clampText(d?.label || "Donnée clé", 38),
      value: clampText(d?.value || "", 94),
      note: clampText(d?.note || "", 76),
    }))
    .filter((d: HardDataItem) => d.label && d.value);

  let comparison: ComparisonSection | null = null;
  if (parsed?.comparison && Array.isArray(parsed.comparison.rows)) {
    const rows: ComparisonRow[] = parsed.comparison.rows
      .slice(0, 5)
      .map((r: any) => ({
        criterion: clampText(r?.criterion, 28),
        left: clampText(r?.left, 82),
        right: clampText(r?.right, 82),
      }))
      .filter((r: ComparisonRow) => r.criterion && (r.left || r.right));
    if (rows.length >= 2) {
      comparison = {
        title: clampText(parsed.comparison.title || "Comparaison structurée", 54),
        leftTitle: clampText(parsed.comparison.leftTitle || "Option A", 32),
        rightTitle: clampText(parsed.comparison.rightTitle || "Option B", 32),
        rows,
      };
    }
  }
  if (layoutType === "comparison" && !comparison) {
    layoutType = "bento";
  }

  let hierarchy: HierarchySection | null = null;
  if (parsed?.hierarchy && Array.isArray(parsed.hierarchy.branches)) {
    const branches: HierarchyBranch[] = parsed.hierarchy.branches
      .slice(0, 4)
      .map((b: any) => ({
        title: clampText(b?.title, 34),
        definition: clampText(b?.definition, 102),
        children: (Array.isArray(b?.children) ? b.children : [])
          .map((ch: any) => clampText(ch, 58))
          .filter(Boolean)
          .slice(0, 3),
        example: clampText(b?.example, 90),
      }))
      .filter((b: HierarchyBranch) => b.title && (b.definition || b.children.length > 0));
    if (branches.length >= 2) {
      hierarchy = {
        rootTitle: clampText(parsed.hierarchy.rootTitle || title, 46),
        rootSubtitle: clampText(parsed.hierarchy.rootSubtitle || "Structure hiérarchique des notions", 74),
        branches,
      };
    }
  }
  if (layoutType === "hierarchy" && !hierarchy) {
    layoutType = "bento";
  }

  const examTraps: ExamTrapItem[] = (Array.isArray(parsed?.examTraps) ? parsed.examTraps : [])
    .slice(0, 2)
    .map((t: any) => ({
      title: clampText(t?.title || "Piège fréquent", 44),
      text: clampText(t?.text || "", 122),
    }))
    .filter((t: ExamTrapItem) => t.text);

  const takeaways: string[] = (Array.isArray(parsed?.takeaways) ? parsed.takeaways : [])
    .map((t: any) => clampText(t, 96))
    .filter(Boolean)
    .slice(0, 3);

  if (takeaways.length === 0) {
    concepts.slice(0, 3).forEach((c) => {
      takeaways.push(clampText(`${c.term} : ${c.definition}`, 94));
    });
  }

  const mnemonic = clampText(parsed?.mnemonic || "", 112);
  const heroVisualPrompt =
    String(parsed?.heroVisualPrompt || "").trim() ||
    `Minimalist flat editorial vector-style spot illustration on pure white background representing "${title}" (${subject}), crisp geometric academic visual, soft sky-blue and emerald tones, STRICTLY NO TEXT, NO LETTERS, NO NUMBERS`;

  return {
    layoutType,
    isCycle,
    layoutRationale: clampText(parsed?.layoutRationale || "", 76),
    subject,
    title,
    filRouge,
    concepts,
    logicalLinks,
    hardData,
    comparison,
    hierarchy,
    examTraps,
    takeaways,
    mnemonic,
    heroVisualPrompt,
  };
}

/**
 * Génère au maximum 1 illustration éditoriale sobre pour l'en-tête (rapide, ~6-10s),
 * afin d'aérer la mise en page et d'éviter la surcharge visuelle.
 */
async function generateCompactHeroVisual(
  env: Env,
  prompt: string
): Promise<string | null> {
  try {
    const cleanPrompt = `${prompt}. Clean flat editorial textbook spot illustration on a crisp off-white background, minimal uncluttered composition, muted sky-blue and emerald accents. STRICTLY NO TEXT, NO LETTERS, NO WORDS, NO NUMBERS, NO LABELS.`;
    const res = await runWithTimeout(
      generateWorkspaceImageBase64(env, cleanPrompt, { width: 768, height: 512 }, "illustration"),
      14_000,
      "infographic-hero-visual"
    );
    if (res.ok && res.base64) {
      const mime = res.ext === "png" ? "image/png" : res.ext === "webp" ? "image/webp" : "image/jpeg";
      return `data:${mime};base64,${res.base64}`;
    }
  } catch {}
  return null;
}

/**
 * Icônes SVG vectorielles géométriques épurées (1 seule épaisseur de trait 1.8px)
 * pour ancrer visuellement chaque notion sans surcharge.
 */
function renderConceptIconSvg(icon: IconKey, color = "#0284C7"): string {
  const paths: Record<IconKey, string> = {
    book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
    bolt: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
    cycle: '<path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/>',
    scale: '<path d="M12 3v18"/><path d="M5 7h14"/><path d="m3 14 2-7 2 7a2 2 0 0 1-4 0Z"/><path d="m17 14 2-7 2 7a2 2 0 0 1-4 0Z"/><path d="M8 21h8"/>',
    layers: '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 12 12 17 22 12"/><polyline points="2 17 12 22 22 17"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/>',
    formula: '<path d="M18 4H6l6 8-6 8h12"/>',
    bulb: '<path d="M9 18h6"/><path d="M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
    clock: '<circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/>',
    compass: '<circle cx="12" cy="12" r="9"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/>',
    flask: '<path d="M10 2v7.31L4.6 18.5A2 2 0 0 0 6.3 21.5h11.4a2 2 0 0 0 1.7-3L14 9.31V2"/><path d="M8.5 2h7"/><path d="M7 16h10"/>',
  };
  return `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[icon] || paths.book}</svg>`;
}

function renderConceptCardBody(c: ConceptItem): string {
  const subPointsHtml = c.subPoints.length
    ? `<ul class="concept-bullets">${c.subPoints.map((pt) => `<li>${escapeHtml(pt)}</li>`).join("")}</ul>`
    : "";
  const exampleHtml = c.example
    ? `<div class="sem-example">
         <span class="sem-tag sem-tag-green">EXEMPLE</span>
         <span class="sem-example-text">${escapeHtml(c.example)}</span>
       </div>`
    : "";

  return `
    <div class="sem-def">
      <span class="sem-tag sem-tag-blue">DÉFINITION</span>
      <p class="sem-def-text">${escapeHtml(c.definition)}</p>
      ${subPointsHtml}
    </div>
    ${exampleHtml}
  `;
}

/**
 * LAYOUT 1A : FRISE CHRONOLOGIQUE (Histoire, évolution, grandes phases)
 */
function renderTimelineLinear(concepts: ConceptItem[]): string {
  return `
    <section class="section-block">
      <div class="section-head">
        <span class="section-kicker">STRUCTURE CHRONOLOGIQUE</span>
        <h2 class="section-title">Enchaînement des étapes clés</h2>
      </div>
      <div class="timeline-track">
        ${concepts
          .map(
            (c, idx) => `
          <div class="timeline-row">
            <div class="timeline-rail">
              <div class="timeline-node">${idx + 1}</div>
              ${
                idx < concepts.length - 1
                  ? `<div class="timeline-connector">
                       <svg width="20" height="36" viewBox="0 0 20 36" fill="none">
                         <line x1="10" y1="0" x2="10" y2="28" stroke="#94A3B8" stroke-width="2" stroke-dasharray="3 3"/>
                         <path d="M5 24 L10 32 L15 24" stroke="#0284C7" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
                       </svg>
                     </div>`
                  : ""
              }
            </div>
            <article class="card concept-card timeline-card">
              <div class="card-top-row">
                <div class="card-icon-box">${renderConceptIconSvg(c.icon)}</div>
                <div class="card-title-wrap">
                  <span class="card-marker">${escapeHtml(c.marker)}</span>
                  <h3 class="card-title">${escapeHtml(c.term)}</h3>
                </div>
                ${
                  c.transitionToNext && idx < concepts.length - 1
                    ? `<span class="transition-cue">→ ${escapeHtml(c.transitionToNext)}</span>`
                    : ""
                }
              </div>
              <div class="card-split-body">
                ${renderConceptCardBody(c)}
              </div>
            </article>
          </div>`
          )
          .join("")}
      </div>
    </section>
  `;
}

/**
 * LAYOUT 1B : BOUCLE CIRCULAIRE (Cycles biologiques, physiques, rétroactions)
 */
function renderTimelineCycle(concepts: ConceptItem[], centerTitle: string): string {
  const n = concepts.length;
  const topRow = concepts.slice(0, Math.ceil(n / 2));
  const bottomRow = concepts.slice(Math.ceil(n / 2)).reverse();

  return `
    <section class="section-block">
      <div class="section-head">
        <span class="section-kicker">CYCLE &amp; BOUCLE D'ÉVOLUTION</span>
        <h2 class="section-title">Les phases du cycle étape par étape</h2>
      </div>
      <div class="cycle-shell">
        <div class="cycle-row" style="grid-template-columns: repeat(${topRow.length}, minmax(0, 1fr));">
          ${topRow
            .map(
              (c, idx) => `
            <article class="card concept-card cycle-card">
              <div class="card-top-row">
                <span class="step-index">${idx + 1}</span>
                <div class="card-title-wrap">
                  <span class="card-marker">${escapeHtml(c.marker)}</span>
                  <h3 class="card-title">${escapeHtml(c.term)}</h3>
                </div>
              </div>
              ${renderConceptCardBody(c)}
            </article>`
            )
            .join("")}
        </div>

        <div class="cycle-bridge">
          <svg width="100%" height="68" viewBox="0 0 1120 68" fill="none" preserveAspectRatio="none">
            <path d="M 90 12 L 1030 12" stroke="#0284C7" stroke-width="2.4" stroke-dasharray="6 5"/>
            <path d="M 1018 5 L 1032 12 L 1018 19" stroke="#0284C7" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
            <path d="M 1030 56 L 90 56" stroke="#059669" stroke-width="2.4" stroke-dasharray="6 5"/>
            <path d="M 102 49 L 88 56 L 102 63" stroke="#059669" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
            <rect x="405" y="16" width="310" height="36" rx="18" fill="#F0F9FF" stroke="#BAE6FD" stroke-width="1.5"/>
            <text x="560" y="39" text-anchor="middle" font-size="14" font-weight="700" fill="#0369A1">${escapeHtml(clampText(centerTitle, 36))}</text>
          </svg>
        </div>

        ${
          bottomRow.length > 0
            ? `<div class="cycle-row" style="grid-template-columns: repeat(${bottomRow.length}, minmax(0, 1fr));">
                ${bottomRow
                  .map(
                    (c, revIdx) => {
                      const origNum = topRow.length + (bottomRow.length - revIdx);
                      return `
                  <article class="card concept-card cycle-card">
                    <div class="card-top-row">
                      <span class="step-index">${origNum}</span>
                      <div class="card-title-wrap">
                        <span class="card-marker">${escapeHtml(c.marker)}</span>
                        <h3 class="card-title">${escapeHtml(c.term)}</h3>
                      </div>
                    </div>
                    ${renderConceptCardBody(c)}
                  </article>`;
                    }
                  )
                  .join("")}
              </div>`
            : ""
        }
      </div>
    </section>
  `;
}

/**
 * LAYOUT 2 : SCHÉMA DE FLUX (Méthode, algorithme, réaction chimique, étapes 1 → 2 → 3)
 */
function renderProcessLayout(concepts: ConceptItem[]): string {
  // Disposition aérée : 2 rangées propres reliées par flèches SVG explicites
  const firstRowCount = concepts.length <= 3 ? concepts.length : Math.ceil(concepts.length / 2);
  const row1 = concepts.slice(0, firstRowCount);
  const row2 = concepts.slice(firstRowCount);

  const renderFlowRow = (items: ConceptItem[], startIndex: number) => `
    <div class="process-row">
      ${items
        .map(
          (c, i) => `
        <article class="card concept-card process-card">
          <div class="card-top-row">
            <span class="step-index">0${startIndex + i + 1}</span>
            <div class="card-title-wrap">
              <span class="card-marker">${escapeHtml(c.marker)}</span>
              <h3 class="card-title">${escapeHtml(c.term)}</h3>
            </div>
            <div class="card-icon-box">${renderConceptIconSvg(c.icon)}</div>
          </div>
          ${renderConceptCardBody(c)}
        </article>
        ${
          i < items.length - 1
            ? `<div class="process-arrow-h">
                 ${c.transitionToNext ? `<span class="arrow-label">${escapeHtml(clampText(c.transitionToNext, 22))}</span>` : ""}
                 <svg width="36" height="24" viewBox="0 0 36 24" fill="none">
                   <line x1="2" y1="12" x2="29" y2="12" stroke="#0284C7" stroke-width="2.4" stroke-linecap="round"/>
                   <path d="M23 6 L31 12 L23 18" stroke="#0284C7" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
                 </svg>
               </div>`
            : ""
        }`
        )
        .join("")}
    </div>
  `;

  return `
    <section class="section-block">
      <div class="section-head">
        <span class="section-kicker">SCHÉMA DE FLUX &amp; MÉTHODE</span>
        <h2 class="section-title">Processus étape par étape</h2>
      </div>
      <div class="process-stack">
        ${renderFlowRow(row1, 0)}
        ${
          row2.length > 0
            ? `<div class="process-down-bridge">
                 <svg width="260" height="36" viewBox="0 0 260 36" fill="none">
                   <path d="M 130 2 L 130 28" stroke="#0284C7" stroke-width="2.4" stroke-dasharray="4 4"/>
                   <path d="M 122 22 L 130 32 L 138 22" stroke="#0284C7" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
                 </svg>
                 ${
                   row1[row1.length - 1]?.transitionToNext
                     ? `<span class="bridge-label">${escapeHtml(row1[row1.length - 1].transitionToNext!)}</span>`
                     : ""
                 }
               </div>
               ${renderFlowRow(row2, firstRowCount)}`
            : ""
        }
      </div>
    </section>
  `;
}

/**
 * LAYOUT 3 : COMPARATIF VISUEL EN 2 COLONNES (A vs B, théories opposées, avantages/inconvénients)
 */
function renderComparisonLayout(comparison: ComparisonSection, concepts: ConceptItem[]): string {
  return `
    <section class="section-block">
      <div class="section-head">
        <span class="section-kicker">ANALYSE COMPARATIVE</span>
        <h2 class="section-title">${escapeHtml(comparison.title)}</h2>
      </div>

      <div class="compare-board">
        <div class="compare-header-row">
          <div class="compare-crit-head">Critère</div>
          <div class="compare-side-head compare-side-a">${escapeHtml(comparison.leftTitle)}</div>
          <div class="compare-vs-badge">VS</div>
          <div class="compare-side-head compare-side-b">${escapeHtml(comparison.rightTitle)}</div>
        </div>
        ${comparison.rows
          .map(
            (r) => `
          <div class="compare-data-row">
            <div class="compare-crit-cell">${escapeHtml(r.criterion)}</div>
            <div class="compare-val-cell compare-val-a">${escapeHtml(r.left)}</div>
            <div class="compare-arrow-cell">
              <svg width="22" height="18" viewBox="0 0 22 18" fill="none">
                <path d="M5 5 L1 9 L5 13 M17 5 L21 9 L17 13 M2 9 H20" stroke="#94A3B8" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
            </div>
            <div class="compare-val-cell compare-val-b">${escapeHtml(r.right)}</div>
          </div>`
          )
          .join("")}
      </div>

      ${
        concepts.length > 0
          ? `<div class="mini-concepts-grid" style="grid-template-columns: repeat(${Math.min(concepts.length, 4) === 3 ? 3 : 2}, minmax(0, 1fr));">
              ${concepts
                .slice(0, 4)
                .map(
                  (c) => `
                <article class="card concept-card compact-card">
                  <div class="card-top-row">
                    <div class="card-icon-box">${renderConceptIconSvg(c.icon)}</div>
                    <div class="card-title-wrap">
                      <span class="card-marker">${escapeHtml(c.marker)}</span>
                      <h3 class="card-title">${escapeHtml(c.term)}</h3>
                    </div>
                  </div>
                  ${renderConceptCardBody(c)}
                </article>`
                )
                .join("")}
            </div>`
          : ""
      }
    </section>
  `;
}

/**
 * LAYOUT 4 : ARBRE HIÉRARCHIQUE / BLOCS IMBRIQUÉS (Classification, droit, anatomie)
 */
function renderHierarchyLayout(hierarchy: HierarchySection): string {
  const count = hierarchy.branches.length;
  const colPositions: Record<number, number[]> = {
    2: [280, 840],
    3: [186, 560, 934],
    4: [140, 420, 700, 980],
  };
  const xs = colPositions[count] || colPositions[3];
  const minX = xs[0];
  const maxX = xs[xs.length - 1];

  return `
    <section class="section-block">
      <div class="section-head">
        <span class="section-kicker">CLASSIFICATION &amp; HIÉRARCHIE</span>
        <h2 class="section-title">Organisation structurée des catégories</h2>
      </div>

      <div class="hierarchy-shell">
        <div class="hierarchy-root">
          <span class="sem-tag sem-tag-blue">CONCEPT RACINE</span>
          <h3 class="hierarchy-root-title">${escapeHtml(hierarchy.rootTitle)}</h3>
          <p class="hierarchy-root-sub">${escapeHtml(hierarchy.rootSubtitle)}</p>
        </div>

        <svg class="hierarchy-svg" viewBox="0 0 1120 62" fill="none" preserveAspectRatio="none">
          <line x1="560" y1="0" x2="560" y2="28" stroke="#0284C7" stroke-width="2.4"/>
          <line x1="${minX}" y1="28" x2="${maxX}" y2="28" stroke="#0284C7" stroke-width="2.4"/>
          ${xs
            .map(
              (x) => `
            <line x1="${x}" y1="28" x2="${x}" y2="54" stroke="#0284C7" stroke-width="2.4"/>
            <circle cx="${x}" cy="56" r="4.5" fill="#0284C7"/>`
            )
            .join("")}
        </svg>

        <div class="hierarchy-branches" style="grid-template-columns: repeat(${count}, minmax(0, 1fr));">
          ${hierarchy.branches
            .map(
              (b, idx) => `
            <article class="card hierarchy-card">
              <div class="card-top-row">
                <span class="step-index">${idx + 1}</span>
                <h3 class="card-title">${escapeHtml(b.title)}</h3>
              </div>
              ${
                b.definition
                  ? `<div class="sem-def">
                       <span class="sem-tag sem-tag-blue">DÉFINITION</span>
                       <p class="sem-def-text">${escapeHtml(b.definition)}</p>
                     </div>`
                  : ""
              }
              ${
                b.children.length > 0
                  ? `<div class="hierarchy-children">
                       ${b.children.map((ch) => `<div class="hierarchy-child-item">↳ ${escapeHtml(ch)}</div>`).join("")}
                     </div>`
                  : ""
              }
              ${
                b.example
                  ? `<div class="sem-example">
                       <span class="sem-tag sem-tag-green">EXEMPLE</span>
                       <span class="sem-example-text">${escapeHtml(b.example)}</span>
                     </div>`
                  : ""
              }
            </article>`
            )
            .join("")}
        </div>
      </div>
    </section>
  `;
}

/**
 * LAYOUT 5 : GRILLE BENTO AÉRÉE (Notions variées autour d'un même thème)
 */
function renderBentoLayout(concepts: ConceptItem[]): string {
  const cols = concepts.length === 3 ? 3 : 2;
  return `
    <section class="section-block">
      <div class="section-head">
        <span class="section-kicker">NOTIONS CLÉS DU CHAPITRE</span>
        <h2 class="section-title">Les concepts essentiels à maîtriser</h2>
      </div>
      <div class="bento-grid" style="grid-template-columns: repeat(${cols}, minmax(0, 1fr));">
        ${concepts
          .map(
            (c, idx) => `
          <article class="card concept-card ${concepts.length === 5 && idx === 4 ? "bento-span-full" : ""}">
            <div class="card-top-row">
              <div class="card-icon-box">${renderConceptIconSvg(c.icon)}</div>
              <div class="card-title-wrap">
                <span class="card-marker">${escapeHtml(c.marker)}</span>
                <h3 class="card-title">${escapeHtml(c.term)}</h3>
              </div>
            </div>
            ${renderConceptCardBody(c)}
          </article>`
          )
          .join("")}
      </div>
    </section>
  `;
}

/**
 * BANDEAU DES LIENS LOGIQUES (Cause → Effet, Oppositions, Étapes, Hiérarchies)
 */
function renderLogicalLinksSection(links: LogicalLink[]): string {
  if (!links.length) return "";
  const kindLabel: Record<LogicalLink["kind"], string> = {
    cause: "CAUSE → EFFET",
    opposition: "OPPOSITION",
    step: "ENCHAÎNEMENT",
    hierarchy: "HIÉRARCHIE",
  };
  const kindAccent: Record<LogicalLink["kind"], string> = {
    cause: "#0284C7",
    opposition: "#DC2626",
    step: "#059669",
    hierarchy: "#0369A1",
  };

  return `
    <section class="section-block">
      <div class="section-head">
        <span class="section-kicker">ARCHITECTURE LOGIQUE</span>
        <h2 class="section-title">Comment les notions s'articulent entre elles</h2>
      </div>
      <div class="links-grid" style="grid-template-columns: repeat(${links.length <= 2 ? links.length : 2}, minmax(0, 1fr));">
        ${links
          .map(
            (l) => `
          <div class="link-card">
            <span class="link-kind" style="color:${kindAccent[l.kind]};">${kindLabel[l.kind]}</span>
            <div class="link-flow">
              <span class="link-node">${escapeHtml(l.from)}</span>
              <span class="link-arrow-wrap">
                <span class="link-rel">${escapeHtml(l.relation)}</span>
                <svg width="46" height="14" viewBox="0 0 46 14" fill="none">
                  <line x1="2" y1="7" x2="39" y2="7" stroke="${kindAccent[l.kind]}" stroke-width="2" stroke-linecap="round"/>
                  <path d="M35 3 L42 7 L35 11" stroke="${kindAccent[l.kind]}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
              </span>
              <span class="link-node link-node-end">${escapeHtml(l.to)}</span>
            </div>
          </div>`
          )
          .join("")}
      </div>
    </section>
  `;
}

/**
 * BANDEAU DOUBLE : DONNÉES « DURES » (Formules, Dates, Chiffres, Lois) + PIÈGES D'EXAMEN
 */
function renderHardDataAndTrapsSection(hardData: HardDataItem[], examTraps: ExamTrapItem[]): string {
  if (!hardData.length && !examTraps.length) return "";
  const hasBoth = hardData.length > 0 && examTraps.length > 0;

  return `
    <section class="section-block dual-band ${hasBoth ? "dual-band-split" : "dual-band-single"}">
      ${
        hardData.length > 0
          ? `<div class="panel-hard-data">
               <div class="section-head compact-head">
                 <span class="section-kicker kicker-amber">DONNÉES DURES &amp; REPÈRES EXACTS</span>
                 <h2 class="section-title">Formules, dates, chiffres et lois clés</h2>
               </div>
               <div class="hard-data-list">
                 ${hardData
                   .map(
                     (d) => `
                   <div class="hard-data-row">
                     <div class="hard-data-meta">
                       <span class="hard-data-cat">${escapeHtml(d.category)}</span>
                       <span class="hard-data-label">${escapeHtml(d.label)}</span>
                     </div>
                     <div class="hard-data-val">${formatFormulaHtml(d.value)}</div>
                     ${d.note ? `<div class="hard-data-note">${escapeHtml(d.note)}</div>` : ""}
                   </div>`
                   )
                   .join("")}
               </div>
             </div>`
          : ""
      }

      ${
        examTraps.length > 0
          ? `<div class="panel-traps">
               <div class="section-head compact-head">
                 <span class="section-kicker kicker-red">VIGILANCE EXAMEN</span>
                 <h2 class="section-title">Pièges fréquents à éviter</h2>
               </div>
               <div class="traps-list">
                 ${examTraps
                   .map(
                     (t) => `
                   <div class="trap-card">
                     <div class="trap-head">
                       <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#DC2626" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
                         <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
                         <line x1="12" y1="9" x2="12" y2="13"/>
                         <line x1="12" y1="17" x2="12.01" y2="17"/>
                       </svg>
                       <span class="trap-title">${escapeHtml(t.title)}</span>
                     </div>
                     <p class="trap-text">${escapeHtml(t.text)}</p>
                   </div>`
                   )
                   .join("")}
               </div>
             </div>`
          : ""
      }
    </section>
  `;
}

/**
 * ÉTAPE 2 DU PIPELINE : Composition HTML/SVG éditoriale adaptative
 * - Code couleur fonctionnel strict (Bleu = Définitions, Vert = Exemples, Rouge/Orange = Formules & Pièges)
 * - Hiérarchie typographique stricte à 3 niveaux (Zéro paragraphe dense)
 * - 30 à 40 % d'espace vide pour éviter la surcharge cognitive
 * - Pied de page « L'essentiel à retenir »
 */
function buildAdaptivePosterHtml(
  bp: PedagogicalBlueprint,
  heroDataUrl: string | null
): string {
  let mainStructureHtml = "";
  if (bp.layoutType === "timeline") {
    mainStructureHtml = bp.isCycle
      ? renderTimelineCycle(bp.concepts, bp.title)
      : renderTimelineLinear(bp.concepts);
  } else if (bp.layoutType === "process") {
    mainStructureHtml = renderProcessLayout(bp.concepts);
  } else if (bp.layoutType === "comparison" && bp.comparison) {
    mainStructureHtml = renderComparisonLayout(bp.comparison, bp.concepts);
  } else if (bp.layoutType === "hierarchy" && bp.hierarchy) {
    mainStructureHtml = renderHierarchyLayout(bp.hierarchy);
  } else {
    mainStructureHtml = renderBentoLayout(bp.concepts);
  }

  const logicalLinksHtml = renderLogicalLinksSection(bp.logicalLinks);
  const hardDataAndTrapsHtml = renderHardDataAndTrapsSection(bp.hardData, bp.examTraps);

  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 1400px;
    background: #F1F5F9;
    font-family: "Inter", "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    color: #0F172A;
    -webkit-font-smoothing: antialiased;
  }

  .poster-page {
    width: 1400px;
    padding: 44px;
    background: #F1F5F9;
  }

  .poster-sheet {
    background: #FFFFFF;
    border: 1px solid #E2E8F0;
    border-radius: 24px;
    overflow: hidden;
    box-shadow: 0 20px 50px rgba(15, 23, 42, 0.06);
  }

  /* =====================================================
     1. EN-TÊTE CLAIR (HEADER) + LÉGENDE FONCTIONNELLE
     ===================================================== */
  .poster-header {
    padding: 44px 52px 36px;
    background: #F8FAFC;
    border-bottom: 1px solid #E2E8F0;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 40px;
  }

  .header-copy {
    flex: 1;
    min-width: 0;
  }

  .header-meta {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-bottom: 14px;
  }

  .subject-kicker {
    font-size: 13px;
    font-weight: 800;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: #0369A1;
  }

  .meta-dot {
    width: 4px;
    height: 4px;
    border-radius: 999px;
    background: #CBD5E1;
  }

  .layout-tag {
    font-size: 12.5px;
    font-weight: 600;
    color: #64748B;
  }

  /* NIVEAU TYPOGRAPHIQUE 1 : TITRE PRINCIPAL */
  .poster-title {
    font-size: 40px;
    font-weight: 800;
    line-height: 1.12;
    letter-spacing: -0.025em;
    color: #0F172A;
    margin-bottom: 14px;
  }

  .poster-fil-rouge {
    font-size: 17px;
    font-weight: 500;
    line-height: 1.48;
    color: #334155;
    max-width: 820px;
    margin-bottom: 22px;
  }

  .color-legend {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 24px;
    padding-top: 16px;
    border-top: 1px solid #E2E8F0;
  }

  .legend-item {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    font-weight: 600;
    color: #475569;
  }

  .legend-swatch {
    width: 11px;
    height: 11px;
    border-radius: 3px;
  }

  .hero-spot {
    width: 280px;
    height: 192px;
    border-radius: 16px;
    overflow: hidden;
    background: #FFFFFF;
    border: 1px solid #E2E8F0;
    flex-shrink: 0;
  }

  .hero-spot img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  /* =====================================================
     CORPS AÉRÉ (30-40 % D'ESPACE VIDE)
     ===================================================== */
  .poster-body {
    padding: 44px 52px 48px;
    display: flex;
    flex-direction: column;
    gap: 44px;
  }

  .section-block {
    display: flex;
    flex-direction: column;
    gap: 22px;
  }

  .section-head {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .section-kicker {
    font-size: 11.5px;
    font-weight: 800;
    letter-spacing: 0.11em;
    text-transform: uppercase;
    color: #0284C7;
  }
  .kicker-amber { color: #C2410C; }
  .kicker-red { color: #DC2626; }

  /* NIVEAU TYPOGRAPHIQUE 2 : TITRES DE SECTIONS & BLOCS */
  .section-title {
    font-size: 22px;
    font-weight: 800;
    letter-spacing: -0.015em;
    color: #0F172A;
    line-height: 1.24;
  }

  /* CARTES SOBRES ET FONCTIONNELLES */
  .card {
    background: #FFFFFF;
    border: 1px solid #E2E8F0;
    border-radius: 16px;
    padding: 22px 24px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .concept-card {
    border-top: 3px solid #0284C7;
  }

  .card-top-row {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .card-icon-box {
    width: 38px;
    height: 38px;
    border-radius: 10px;
    background: #F0F9FF;
    border: 1px solid #BAE6FD;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .step-index {
    min-width: 34px;
    height: 34px;
    border-radius: 10px;
    background: #0284C7;
    color: #FFFFFF;
    font-size: 14px;
    font-weight: 800;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    font-variant-numeric: tabular-nums;
  }

  .card-title-wrap {
    flex: 1;
    min-width: 0;
  }

  .card-marker {
    display: block;
    font-size: 11.5px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: #64748B;
    margin-bottom: 2px;
  }

  .card-title {
    font-size: 18px;
    font-weight: 800;
    line-height: 1.25;
    color: #0F172A;
  }

  /* BLOCS SÉMANTIQUES (BLEU = DÉFINITION, VERT = EXEMPLE) */
  .sem-def {
    background: #F8FAFC;
    border: 1px solid #E0F2FE;
    border-radius: 11px;
    padding: 13px 15px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .sem-example {
    background: #F0FDF4;
    border: 1px solid #BBF7D0;
    border-radius: 11px;
    padding: 11px 14px;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .sem-tag {
    font-size: 10.5px;
    font-weight: 800;
    letter-spacing: 0.09em;
    text-transform: uppercase;
  }
  .sem-tag-blue { color: #0369A1; }
  .sem-tag-green { color: #047857; }

  /* NIVEAU TYPOGRAPHIQUE 3 : TEXTES COURTS 1-2 LIGNES */
  .sem-def-text {
    font-size: 15px;
    font-weight: 500;
    line-height: 1.48;
    color: #1E293B;
  }

  .sem-example-text {
    font-size: 14.5px;
    font-weight: 500;
    line-height: 1.44;
    color: #065F46;
  }

  .concept-bullets {
    list-style: none;
    margin-top: 4px;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .concept-bullets li {
    font-size: 14px;
    line-height: 1.42;
    color: #334155;
    padding-left: 14px;
    position: relative;
  }
  .concept-bullets li::before {
    content: "•";
    position: absolute;
    left: 0;
    color: #0284C7;
    font-weight: 800;
  }

  /* =====================================================
     LAYOUT 1A : FRISE CHRONOLOGIQUE
     ===================================================== */
  .timeline-track {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .timeline-row {
    display: flex;
    align-items: stretch;
    gap: 20px;
  }

  .timeline-rail {
    width: 44px;
    display: flex;
    flex-direction: column;
    align-items: center;
    flex-shrink: 0;
    padding-top: 18px;
  }

  .timeline-node {
    width: 36px;
    height: 36px;
    border-radius: 999px;
    background: #0284C7;
    color: #FFFFFF;
    font-size: 15px;
    font-weight: 800;
    display: flex;
    align-items: center;
    justify-content: center;
    font-variant-numeric: tabular-nums;
  }

  .timeline-connector {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    margin-top: 6px;
  }

  .timeline-card {
    flex: 1;
  }

  .card-split-body {
    display: grid;
    grid-template-columns: 1.35fr 1fr;
    gap: 14px;
  }

  .transition-cue {
    font-size: 12.5px;
    font-weight: 700;
    color: #0369A1;
    background: #F0F9FF;
    border: 1px solid #BAE6FD;
    padding: 5px 11px;
    border-radius: 8px;
    white-space: nowrap;
  }

  /* =====================================================
     LAYOUT 1B : CYCLE CIRCULAIRE
     ===================================================== */
  .cycle-shell {
    display: flex;
    flex-direction: column;
    gap: 18px;
  }

  .cycle-row {
    display: grid;
    gap: 20px;
  }

  .cycle-bridge {
    padding: 4px 12px;
  }

  /* =====================================================
     LAYOUT 2 : SCHÉMA DE FLUX (PROCESSUS)
     ===================================================== */
  .process-stack {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .process-row {
    display: flex;
    align-items: stretch;
    gap: 12px;
  }

  .process-card {
    flex: 1;
    min-width: 0;
  }

  .process-arrow-h {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 4px;
    flex-shrink: 0;
    width: 44px;
  }

  .arrow-label {
    font-size: 10.5px;
    font-weight: 700;
    color: #0369A1;
    text-align: center;
    line-height: 1.15;
  }

  .process-down-bridge {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    padding: 2px 0;
  }

  .bridge-label {
    font-size: 12.5px;
    font-weight: 700;
    color: #0369A1;
  }

  /* =====================================================
     LAYOUT 3 : COMPARATIF EN 2 COLONNES (A VS B)
     ===================================================== */
  .compare-board {
    border: 1px solid #E2E8F0;
    border-radius: 16px;
    overflow: hidden;
    background: #FFFFFF;
  }

  .compare-header-row {
    display: grid;
    grid-template-columns: 200px 1fr 48px 1fr;
    align-items: center;
    background: #F8FAFC;
    border-bottom: 1px solid #E2E8F0;
    padding: 16px 22px;
    gap: 12px;
  }

  .compare-crit-head {
    font-size: 12px;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: #64748B;
  }

  .compare-side-head {
    font-size: 17px;
    font-weight: 800;
    padding: 8px 14px;
    border-radius: 10px;
    text-align: center;
  }
  .compare-side-a { background: #F0F9FF; color: #0369A1; border: 1px solid #BAE6FD; }
  .compare-side-b { background: #ECFDF5; color: #047857; border: 1px solid #A7F3D0; }

  .compare-vs-badge {
    width: 34px;
    height: 34px;
    border-radius: 999px;
    background: #0F172A;
    color: #FFFFFF;
    font-size: 12px;
    font-weight: 800;
    display: flex;
    align-items: center;
    justify-content: center;
    margin: 0 auto;
  }

  .compare-data-row {
    display: grid;
    grid-template-columns: 200px 1fr 48px 1fr;
    align-items: center;
    padding: 15px 22px;
    gap: 12px;
    border-bottom: 1px solid #F1F5F9;
  }
  .compare-data-row:last-child { border-bottom: none; }

  .compare-crit-cell {
    font-size: 14px;
    font-weight: 800;
    color: #0F172A;
  }

  .compare-val-cell {
    font-size: 14.5px;
    font-weight: 500;
    line-height: 1.42;
    color: #334155;
    padding: 10px 14px;
    border-radius: 10px;
  }
  .compare-val-a { background: #F8FAFC; }
  .compare-val-b { background: #F0FDF4; }

  .compare-arrow-cell {
    display: flex;
    justify-content: center;
  }

  .mini-concepts-grid {
    display: grid;
    gap: 20px;
    margin-top: 8px;
  }

  /* =====================================================
     LAYOUT 4 : ARBRE HIÉRARCHIQUE
     ===================================================== */
  .hierarchy-shell {
    display: flex;
    flex-direction: column;
    align-items: center;
  }

  .hierarchy-root {
    background: #F0F9FF;
    border: 1.5px solid #0284C7;
    border-radius: 16px;
    padding: 20px 36px;
    text-align: center;
    min-width: 440px;
    max-width: 680px;
  }

  .hierarchy-root-title {
    font-size: 22px;
    font-weight: 800;
    color: #0F172A;
    margin-top: 4px;
  }

  .hierarchy-root-sub {
    font-size: 14.5px;
    color: #475569;
    margin-top: 4px;
  }

  .hierarchy-svg {
    width: 100%;
    height: 62px;
    display: block;
  }

  .hierarchy-branches {
    width: 100%;
    display: grid;
    gap: 20px;
  }

  .hierarchy-card {
    border-top: 3px solid #0284C7;
  }

  .hierarchy-children {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 8px 12px;
    background: #F8FAFC;
    border-radius: 10px;
    border: 1px solid #E2E8F0;
  }

  .hierarchy-child-item {
    font-size: 14px;
    font-weight: 600;
    color: #334155;
    line-height: 1.38;
  }

  /* =====================================================
     LAYOUT 5 : GRILLE BENTO
     ===================================================== */
  .bento-grid {
    display: grid;
    gap: 22px;
  }

  .bento-span-full {
    grid-column: 1 / -1;
  }

  /* =====================================================
     LIENS LOGIQUES
     ===================================================== */
  .links-grid {
    display: grid;
    gap: 16px;
  }

  .link-card {
    background: #F8FAFC;
    border: 1px solid #E2E8F0;
    border-radius: 14px;
    padding: 16px 20px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .link-kind {
    font-size: 10.5px;
    font-weight: 800;
    letter-spacing: 0.09em;
    text-transform: uppercase;
  }

  .link-flow {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .link-node {
    font-size: 14.5px;
    font-weight: 700;
    color: #0F172A;
    background: #FFFFFF;
    border: 1px solid #E2E8F0;
    padding: 8px 12px;
    border-radius: 9px;
    flex: 1;
    text-align: center;
  }

  .link-arrow-wrap {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    flex-shrink: 0;
  }

  .link-rel {
    font-size: 12px;
    font-weight: 700;
    color: #475569;
    white-space: nowrap;
  }

  /* =====================================================
     DONNÉES DURES (AMBER) + PIÈGES D'EXAMEN (ROUGE)
     ===================================================== */
  .dual-band {
    display: grid;
    gap: 28px;
  }
  .dual-band-split {
    grid-template-columns: 1.25fr 0.95fr;
    align-items: start;
  }
  .dual-band-single {
    grid-template-columns: 1fr;
  }

  .compact-head {
    margin-bottom: 14px;
  }

  .hard-data-list {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .hard-data-row {
    background: #FFF7ED;
    border: 1px solid #FED7AA;
    border-radius: 14px;
    padding: 15px 18px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .hard-data-meta {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .hard-data-cat {
    font-size: 10.5px;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: #C2410C;
    background: #FFEDD5;
    padding: 2px 8px;
    border-radius: 6px;
  }

  .hard-data-label {
    font-size: 14.5px;
    font-weight: 700;
    color: #0F172A;
  }

  .hard-data-val {
    font-family: "JetBrains Mono", "Cambria Math", "Segoe UI", monospace;
    font-size: 17px;
    font-weight: 800;
    color: #9A3412;
    font-variant-numeric: tabular-nums;
    line-height: 1.4;
  }

  .hard-data-note {
    font-size: 13.5px;
    color: #475569;
    line-height: 1.4;
  }

  .traps-list {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .trap-card {
    background: #FEF2F2;
    border: 1px solid #FECACA;
    border-top: 3px solid #DC2626;
    border-radius: 14px;
    padding: 16px 18px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .trap-head {
    display: flex;
    align-items: center;
    gap: 9px;
  }

  .trap-title {
    font-size: 15.5px;
    font-weight: 800;
    color: #991B1B;
  }

  .trap-text {
    font-size: 14.5px;
    font-weight: 500;
    line-height: 1.46;
    color: #7F1D1D;
  }

  /* FORMULES MATHÉMATIQUES */
  .math-frac {
    display: inline-flex;
    flex-direction: column;
    align-items: center;
    vertical-align: middle;
    margin: 0 3px;
    line-height: 1.1;
  }
  .math-num {
    border-bottom: 1.5px solid currentColor;
    padding: 0 4px 1px;
    font-size: 0.92em;
  }
  .math-den {
    padding: 2px 4px 0;
    font-size: 0.92em;
  }

  /* =====================================================
     PIED DE PAGE : « L'ESSENTIEL À RETENIR »
     ===================================================== */
  .poster-footer {
    background: #0F172A;
    color: #F8FAFC;
    padding: 34px 52px;
    display: flex;
    flex-direction: column;
    gap: 18px;
  }

  .footer-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
  }

  .footer-kicker {
    font-size: 12px;
    font-weight: 800;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: #38BDF8;
  }

  .footer-grid {
    display: grid;
    grid-template-columns: repeat(${Math.max(1, bp.takeaways.length)}, minmax(0, 1fr));
    gap: 18px;
  }

  .takeaway-item {
    background: rgba(255, 255, 255, 0.06);
    border: 1px solid rgba(255, 255, 255, 0.12);
    border-radius: 12px;
    padding: 15px 18px;
    display: flex;
    align-items: flex-start;
    gap: 12px;
  }

  .takeaway-num {
    width: 24px;
    height: 24px;
    border-radius: 7px;
    background: #0284C7;
    color: #FFFFFF;
    font-size: 12.5px;
    font-weight: 800;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    margin-top: 1px;
  }

  .takeaway-text {
    font-size: 15px;
    font-weight: 600;
    line-height: 1.44;
    color: #F1F5F9;
  }

  .mnemonic-bar {
    background: rgba(16, 185, 129, 0.14);
    border: 1px solid rgba(52, 211, 153, 0.35);
    border-radius: 11px;
    padding: 12px 18px;
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .mnemonic-tag {
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0.09em;
    text-transform: uppercase;
    color: #34D399;
    white-space: nowrap;
  }

  .mnemonic-text {
    font-size: 14.5px;
    font-weight: 600;
    color: #ECFDF5;
    line-height: 1.4;
  }
</style>
</head>
<body>
  <div class="poster-page">
    <div class="poster-sheet">
      <header class="poster-header">
        <div class="header-copy">
          <div class="header-meta">
            <span class="subject-kicker">${escapeHtml(bp.subject)}</span>
            <span class="meta-dot"></span>
            <span class="layout-tag">Infographie de révision structurée</span>
          </div>
          <h1 class="poster-title">${escapeHtml(bp.title)}</h1>
          <p class="poster-fil-rouge">${escapeHtml(bp.filRouge)}</p>
          <div class="color-legend">
            <span class="legend-item"><span class="legend-swatch" style="background:#0284C7;"></span>Définitions &amp; concepts</span>
            <span class="legend-item"><span class="legend-swatch" style="background:#059669;"></span>Exemples concrets</span>
            <span class="legend-item"><span class="legend-swatch" style="background:#DC2626;"></span>Formules, données &amp; pièges</span>
          </div>
        </div>
        ${heroDataUrl ? `<div class="hero-spot"><img src="${heroDataUrl}" alt="" /></div>` : ""}
      </header>

      <main class="poster-body">
        ${mainStructureHtml}
        ${logicalLinksHtml}
        ${hardDataAndTrapsHtml}
      </main>

      <footer class="poster-footer">
        <div class="footer-top">
          <span class="footer-kicker">L'ESSENTIEL À RETENIR AVANT LE CONTRÔLE</span>
        </div>
        <div class="footer-grid">
          ${bp.takeaways
            .map(
              (item, idx) => `
            <div class="takeaway-item">
              <span class="takeaway-num">${idx + 1}</span>
              <p class="takeaway-text">${escapeHtml(item)}</p>
            </div>`
            )
            .join("")}
        </div>
        ${
          bp.mnemonic
            ? `<div class="mnemonic-bar">
                 <span class="mnemonic-tag">ASTUCE MÉMO</span>
                 <span class="mnemonic-text">${escapeHtml(bp.mnemonic)}</span>
               </div>`
            : ""
        }
      </footer>
    </div>
  </div>
</body>
</html>`;
}

async function renderPosterHtmlToPng(env: Env, html: string): Promise<Uint8Array | null> {
  if (!env.BROWSER) return null;
  let browser: any = null;
  try {
    browser = await runWithTimeout(puppeteer.launch(env.BROWSER), 18_000, "poster-browser-launch");
    const page = await browser.newPage();
    await page.setJavaScriptEnabled(false);
    await page.setRequestInterception(true);
    page.on("request", (req: any) => {
      const reqUrl = String(req?.url?.() || "");
      if (reqUrl.startsWith("data:") || reqUrl.startsWith("about:")) {
        req.continue().catch(() => {});
      } else {
        req.abort().catch(() => {});
      }
    });
    await page.setViewport({ width: 1400, height: 1800, deviceScaleFactor: 1.5 });
    await runWithTimeout(page.setContent(html, { waitUntil: "load" }), 14_000, "poster-set-content");
    const shot: any = await runWithTimeout(
      page.screenshot({ type: "png", fullPage: true }),
      22_000,
      "poster-screenshot"
    );
    if (shot instanceof Uint8Array && shot.byteLength > 2000) return shot;
    if (shot && typeof shot.byteLength === "number" && shot.byteLength > 2000) {
      return new Uint8Array(shot);
    }
    return null;
  } catch (err) {
    console.warn("[infographicPoster] Erreur Browser Rendering:", err);
    return null;
  } finally {
    if (browser) {
      try {
        await browser.close();
      } catch {}
    }
  }
}

export async function generateEducationalInfographicPosterPng(
  env: Env,
  params: {
    subject: string;
    courseText: string;
    courseImages?: CourseImageInput[];
    onProgress?: (stage: number, progressPercent: number, progressText: string) => Promise<void> | void;
  }
): Promise<{
  ok: boolean;
  bytes?: Uint8Array;
  ext: "png" | "jpg" | "webp";
  title: string;
  modelUsed: string;
  error?: string;
}> {
  const report = async (stage: number, progressPercent: number, progressText: string) => {
    try {
      await params.onProgress?.(stage, progressPercent, progressText);
    } catch {}
  };

  await report(1, 20, "Extraction du fil rouge et des notions essentielles…");
  const visionNotes = await analyzeCourseImagesWithVision(env, params.courseImages || []);

  await report(2, 48, "Classification de la mise en page et des liens logiques…");
  const blueprint = await extractPedagogicalBlueprint(env, {
    subject: params.subject,
    courseText: params.courseText,
    visionNotes,
  });

  await report(3, 72, "Création de l'illustration éditoriale et de la structure visuelle…");
  const heroDataUrl = await generateCompactHeroVisual(env, blueprint.heroVisualPrompt);

  await report(4, 90, "Mise en page HD et rendu final de l'infographie…");
  const html = buildAdaptivePosterHtml(blueprint, heroDataUrl);
  const pngBytes = await renderPosterHtmlToPng(env, html);
  if (pngBytes && pngBytes.byteLength > 2000) {
    return {
      ok: true,
      bytes: pngBytes,
      ext: "png",
      title: blueprint.title,
      modelUsed: `studycloud-infographic-v3 (${blueprint.layoutType} + llama-3.3 + browser-hd)`,
    };
  }

  const fallbackPoster = await generateWorkspaceImageBase64(
    env,
    `Clean modern educational revision infographic poster titled "${blueprint.title}" on off-white canvas with generous whitespace, structured visual blocks, blue definitions, green examples, amber key formulas. ${blueprint.filRouge}`,
    { width: 1024, height: 1408 },
    "infographic"
  );
  if (fallbackPoster.ok && fallbackPoster.base64) {
    const bytes = Uint8Array.from(atob(fallbackPoster.base64), (c) => c.charCodeAt(0));
    return {
      ok: true,
      bytes,
      ext: fallbackPoster.ext,
      title: blueprint.title,
      modelUsed: fallbackPoster.modelUsed || "infographic-fallback",
    };
  }

  return {
    ok: false,
    ext: "png",
    title: blueprint.title,
    modelUsed: "none",
    error: "La génération de l'infographie est temporairement indisponible.",
  };
}
