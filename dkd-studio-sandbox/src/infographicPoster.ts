import puppeteer from "@cloudflare/puppeteer";
import type { Env } from "./types";
import { generateWorkspaceImageBase64 } from "./imageGen";

export interface CourseImageInput {
  base64: string;
  mimeType?: string;
  name?: string;
}

interface FormulaItem {
  name: string;
  expression: string;
  variables: string;
  usage: string;
}

interface SolutionStep {
  step: string;
  action: string;
  detail: string;
}

interface ConceptLink {
  from: string;
  relation: string;
  to: string;
}

interface PosterBlueprint {
  title: string;
  subject: string;
  subtitle: string;
  coreTakeaway: string;
  heroIllustrationPrompt: string;
  keyMetrics: Array<{ value: string; label: string }>;
  flowSteps: Array<{ step: string; title: string; caption: string }>;
  pillars: Array<{
    number: number;
    badge: string;
    title: string;
    essentialIdea: string;
    keyPoints: string[];
    formulaOrRule?: string;
    concreteExample?: string;
    linkToNext?: string;
    illustrationPrompt: string;
  }>;
  formulasAndRules: FormulaItem[];
  workedMethod?: {
    title: string;
    problem: string;
    steps: SolutionStep[];
    finalAnswer: string;
  } | null;
  conceptMap: {
    centerNode: string;
    links: ConceptLink[];
  };
  comparison?: {
    title: string;
    headers: string[];
    rows: string[][];
  } | null;
  examTips: Array<{ kind: "memo" | "trap"; title: string; text: string }>;
  finalSynthesis: string;
}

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
 * Formate proprement les formules (fractions \frac{a}{b} ou \dfrac{a}{b},
 * exposants ^, indices _, symboles grecs/math) en HTML typographique net.
 */
function formatFormulaHtml(raw: string): string {
  let s = escapeHtml(String(raw || "").trim());
  // Retirer délimiteurs $ / $$ éventuels
  s = s.replace(/\$\$/g, "").replace(/\$/g, "");
  // Fractions LaTeX simples
  s = s.replace(
    /\\d?frac\{([^{}]+)\}\{([^{}]+)\}/g,
    '<span class="math-frac"><span class="math-num">$1</span><span class="math-den">$2</span></span>'
  );
  // Symboles mathématiques courants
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
  // Exposants et indices
  s = s.replace(/\^\{([^{}]+)\}/g, "<sup>$1</sup>");
  s = s.replace(/\^([a-zA-Z0-9+-])/g, "<sup>$1</sup>");
  s = s.replace(/_\{([^{}]+)\}/g, "<sub>$1</sub>");
  s = s.replace(/_([a-zA-Z0-9])/g, "<sub>$1</sub>");
  // Nettoyer commandes LaTeX résiduelles \text{...}
  s = s.replace(/\\(?:text|mathrm|mathbf)\{([^{}]+)\}/g, "$1");
  return s;
}

function stripPdfNoise(raw: string): string {
  return String(raw || "")
    .replace(/\[-{2,}\s*Page\s*\d+\s*\/\s*\d+\s*-{2,}\]/gi, "\n")
    .replace(/\bPage\s+\d+\s*(?:\/|sur)\s*\d+\b/gi, " ")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function sampleFullCourseText(rawText: string, maxChars = 28_000): string {
  const clean = stripPdfNoise(rawText);
  if (clean.length <= maxChars) return clean;
  const headSize = Math.floor(maxChars * 0.4);
  const midSize = Math.floor(maxChars * 0.32);
  const tailSize = maxChars - headSize - midSize;
  const midStart = Math.max(headSize, Math.floor((clean.length - midSize) / 2));
  const tailStart = Math.max(midStart + midSize, clean.length - tailSize);
  return [
    clean.slice(0, headSize).trim(),
    "\n\n[... SUITE DU COURS (PARTIE CENTRALE) ...]\n\n",
    clean.slice(midStart, midStart + midSize).trim(),
    "\n\n[... FIN DU COURS (DERNIÈRES PARTIES) ...]\n\n",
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
                    text: "Décris en français (3 à 5 phrases précises) les notions, schémas, légendes, formules ou données clés visibles sur cette image issue du cours.",
                  },
                  {
                    type: "image_url",
                    image_url: { url: dataUrl },
                  },
                ],
              },
            ],
            max_tokens: 260,
            temperature: 0.2,
          }),
          14_000,
          `vision-img-${idx}`
        );
        const text = String(res?.response || res?.choices?.[0]?.message?.content || "").trim();
        if (text.length >= 20) {
          descriptions.push(`Image du cours #${idx + 1}${img.name ? ` (${img.name})` : ""} : ${text}`);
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

/**
 * Étape 1 : Réflexion pédagogique approfondie — exactement avec la profondeur d'une
 * Carte Mentale Masterclass + Enseignement complet (objectif, 6 piliers illustrés,
 * TOUTES les formules/lois avec unités, méthode de résolution pas à pas avec solution,
 * carte des liens entre notions, tableau comparatif et pièges d'examen).
 */
async function buildDeepPedagogicalBlueprint(
  env: Env,
  params: {
    subject: string;
    courseText: string;
    visionNotes: string;
  }
): Promise<PosterBlueprint> {
  const cleanSubject = /^DOC-\d/i.test(params.subject) ? "" : params.subject.trim();
  const sampledCourse = sampleFullCourseText(params.courseText, 27_000);

  const systemPrompt = `Tu es un Professeur Agrégé, Concepteur de Cartes Mentales Masterclass et Directeur Artistique d'infographies éducatives de référence.
Ta mission : analyser EN PROFONDEUR l'intégralité du cours (début, milieu, fin + schémas/images) et concevoir une GRANDE INFOGRAPHIE D'ENSEIGNEMENT COMPLET :
1. D'abord l'objectif et la vue globale du cours.
2. Ensuite le parcours d'enseignement complet en 6 étapes illustrées qui expliquent VRAIMENT le cours (définitions exactes, mécanismes, classifications, règles, exemples concrets et lien logique vers l'étape suivante).
3. Ensuite la boîte à outils complète des FORMULES, LOIS ET NORMES À CONNAÎTRE (avec signification des symboles/unités et quand les utiliser).
4. Ensuite une MÉTHODE DE RÉSOLUTION / APPLICATION PAS À PAS (problème concret tiré du cours + étapes de résolution numérotées + solution finale expliquée) pour que l'étudiant sache résoudre et appliquer le cours tout seul.
5. Ensuite la CARTE DES LIENS entre les notions clés (comment chaque concept agit sur les autres : cause, condition, protection, calcul, conséquence).

RÈGLES STRICTES :
- ZÉRO banalité, ZÉRO blabla générique, ZÉRO nom de fichier technique ("DOC-2025...") ni numéro de page ("Page 1/49").
- Français irréprochable, pédagogique, précis et profond.
- Dans "heroIllustrationPrompt" et "illustrationPrompt" (en anglais), décris une illustration vivante avec des petits personnages dessinés sympathiques (friendly little drawn characters / bonhommes) et des schémas/objets réels du cours sur fond clair pastel — AVEC STRICTEMENT ZÉRO TEXTE, ZÉRO LETTRE ET ZÉRO CHIFFRE ("STRICTLY NO TEXT, NO LETTERS, NO WORDS, NO NUMBERS").
- Retourne UNIQUEMENT un JSON valide.`;

  const userPrompt = `Génère le plan complet d'une grande infographie d'enseignement approfondi respectant exactement cette structure JSON :
{
  "title": "Vrai titre clair du cours en français (4 à 10 mots, JAMAIS un nom de fichier)",
  "subject": "Discipline (ex: Électrotechnique, Physique, Biologie, Mathématiques, Droit...)",
  "subtitle": "L'objectif exact du cours et ce que l'élève saura maîtriser à la fin (1 à 2 phrases)",
  "coreTakeaway": "L'idée maîtresse du cours expliquée limpide en 2 à 3 phrases",
  "heroIllustrationPrompt": "Vibrant flat editorial book illustration (STRICTLY NO TEXT, NO LETTERS, NO NUMBERS) showing friendly little drawn characters demonstrating the core theme with accurate visual objects on a soft warm cream background",
  "keyMetrics": [
    { "value": "Valeur / Norme / Loi clé (max 20 car.)", "label": "Signification concrète (max 75 car.)" }
  ],
  "flowSteps": [
    { "step": "1", "title": "Étape logique (2-4 mots)", "caption": "Rôle clé (4-8 mots)" }
  ],
  "pillars": [
    {
      "number": 1,
      "badge": "Étape / Notion 1",
      "title": "Titre clair de cette grande partie du cours",
      "essentialIdea": "Explication pédagogique claire du mécanisme ou de la règle en 1 à 2 phrases",
      "keyPoints": [
        "Connaissance précise #1 tirée du cours (définition, norme, classification ou propriété)",
        "Connaissance précise #2 (fonctionnement, conditions, valeurs exactes)",
        "Connaissance précise #3 (conséquence, protection, mise en œuvre ou règle clé)"
      ],
      "formulaOrRule": "Formule, loi ou norme exacte liée à cette partie (ou vide)",
      "concreteExample": "Exemple concret réel issu du cours",
      "linkToNext": "Lien logique court vers la notion suivante (ex: Pour dimensionner cela, on passe à...)",
      "illustrationPrompt": "Clean flat editorial book illustration (STRICTLY NO TEXT, NO LETTERS, NO NUMBERS) showing cute little drawn characters and an accurate visual scene of this concept on a soft pastel background"
    }
  ],
  "formulasAndRules": [
    {
      "name": "Nom de la formule, loi ou norme exacte du cours",
      "expression": "Formule mathématique (ex: I = \\frac{P}{U \\times \\cos\\varphi} ou règle technique exacte)",
      "variables": "Signification des symboles et unités (ex: I en A, P en W, U en V) ou conditions d'application",
      "usage": "Quand et pourquoi l'utiliser dans un exercice ou un cas réel"
    }
  ],
  "workedMethod": {
    "title": "Méthode & Application pas à pas (Comment résoudre / choisir)",
    "problem": "Cas pratique ou problème type issu du cours à résoudre",
    "steps": [
      { "step": "1", "action": "Identifier les données / conditions", "detail": "Ce qu'on repère et vérifie en premier" },
      { "step": "2", "action": "Appliquer la formule ou la règle", "detail": "Démarche exacte / calcul ou sélection normée" },
      { "step": "3", "action": "Vérifier et conclure", "detail": "Contrôle de sécurité, unité ou validation du choix" }
    ],
    "finalAnswer": "Résultat concret et règle de validation finale à retenir"
  },
  "conceptMap": {
    "centerNode": "Concept central du cours (2-5 mots)",
    "links": [
      { "from": "Concept A", "relation": "verbe de lien court (ex: protège, alimente, détermine, nécessite)", "to": "Concept B" }
    ]
  },
  "comparison": {
    "title": "Distinction / Comparatif essentiel du cours (ou null)",
    "headers": ["Critère", "Type / Cas A", "Type / Cas B"],
    "rows": [["...", "...", "..."], ["...", "...", "..."], ["...", "...", "..."]]
  },
  "examTips": [
    { "kind": "memo", "title": "Astuce Mémo", "text": "Repère concret pour retenir sans erreur" },
    { "kind": "trap", "title": "Piège classique", "text": "Erreur fréquente à éviter absolument" }
  ],
  "finalSynthesis": "Synthèse finale puissante qui relie l'objectif, les méthodes et les formules du cours"
}

EXIGENCES :
- 4 keyMetrics, 4 à 5 flowSteps, 6 pillars riches couvrant TOUT le cours.
- 3 à 5 formulasAndRules (si le cours n'a pas de maths, mets les 3 à 5 lois, règles d'or, codifications ou principes fondamentaux à connaître par cœur !).
- 1 workedMethod concret avec 3 à 4 étapes de résolution détaillées et la solution.
- 6 conceptMap.links montrant les VRAIES relations entre les notions du cours (comme une carte mentale !).
- 1 comparison pertinent (3 à 4 lignes) + 2 à 3 examTips.
${cleanSubject ? `\nSUJET / ANGLE DEMANDÉ : ${cleanSubject}` : ""}
${params.visionNotes ? `\nSCHÉMAS ET IMAGES EXTRAITS DU COURS :\n${params.visionNotes}` : ""}
${sampledCourse ? `\nCONTENU COMPLET DU COURS :\n${sampledCourse}` : `\nSujet libre sans fichier : enseigne en profondeur tout ce qu'il faut maîtriser sur « ${cleanSubject || "ce sujet"} ».`}`;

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
            max_tokens: 3400,
            temperature: 0.28,
          }),
          38_000,
          `blueprint-${model}`
        );
        const raw = String(res?.response || res?.choices?.[0]?.message?.content || "").trim();
        const obj = parseJsonObjectLoose(raw);
        if (obj && Array.isArray(obj.pillars) && obj.pillars.length >= 2) {
          parsed = obj;
          break;
        }
      } catch {}
    }
  }

  const fallbackTitle = cleanSubject || "Synthèse visuelle du cours";
  const title = String(parsed?.title || fallbackTitle).trim().slice(0, 110);
  const subject = String(parsed?.subject || "Cours").trim().slice(0, 48);
  const subtitle = String(
    parsed?.subtitle ||
      `Comprendre les principes fondamentaux, maîtriser les méthodes et savoir appliquer « ${title} ».`
  )
    .trim()
    .slice(0, 250);
  const coreTakeaway = String(
    parsed?.coreTakeaway ||
      "Cette infographie rassemble l'objectif global, les notions essentielles, les formules et règles clés, une méthode de résolution pas à pas ainsi que les liens entre chaque concept."
  )
    .trim()
    .slice(0, 380);

  const keyMetrics = (Array.isArray(parsed?.keyMetrics) ? parsed.keyMetrics : [])
    .slice(0, 4)
    .map((m: any) => ({
      value: String(m?.value || "").trim().slice(0, 34),
      label: String(m?.label || "").trim().slice(0, 95),
    }))
    .filter((m: any) => m.value && m.label);

  const flowSteps = (Array.isArray(parsed?.flowSteps) ? parsed.flowSteps : [])
    .slice(0, 5)
    .map((f: any, idx: number) => ({
      step: String(f?.step || idx + 1).trim().slice(0, 4),
      title: String(f?.title || `Étape ${idx + 1}`).trim().slice(0, 46),
      caption: String(f?.caption || "").trim().slice(0, 82),
    }))
    .filter((f: any) => f.title);

  const pillars: PosterBlueprint["pillars"] = (Array.isArray(parsed?.pillars) ? parsed.pillars : [])
    .slice(0, 6)
    .map((p: any, idx: number) => ({
      number: idx + 1,
      badge: String(p?.badge || `Étape ${idx + 1}`).trim().slice(0, 36),
      title: String(p?.title || `Notion clé ${idx + 1}`).trim().slice(0, 90),
      essentialIdea: String(p?.essentialIdea || p?.summary || "").trim().slice(0, 250),
      keyPoints: (Array.isArray(p?.keyPoints) ? p.keyPoints : [])
        .map((pt: any) => String(pt || "").trim().slice(0, 200))
        .filter(Boolean)
        .slice(0, 4),
      formulaOrRule: String(p?.formulaOrRule || p?.formula || "").trim().slice(0, 140) || undefined,
      concreteExample: String(p?.concreteExample || p?.example || "").trim().slice(0, 180) || undefined,
      linkToNext: String(p?.linkToNext || "").trim().slice(0, 120) || undefined,
      illustrationPrompt:
        String(p?.illustrationPrompt || "").trim() ||
        `Clean flat editorial educational book illustration depicting "${String(p?.title || title)}" with friendly little drawn characters and accurate visual objects, soft pastel background, STRICTLY NO TEXT, NO LETTERS, NO NUMBERS`,
    }));

  if (pillars.length === 0) {
    const cleanFallback = stripPdfNoise(params.courseText);
    const segments = cleanFallback
      .split(/\n{2,}/)
      .map((s) => s.trim())
      .filter((s) => s.length > 40)
      .slice(0, 4);
    segments.forEach((seg, idx) => {
      const lines = seg.split("\n").map((l) => l.trim()).filter(Boolean);
      pillars.push({
        number: idx + 1,
        badge: `Partie ${idx + 1}`,
        title: (lines[0] || `Notion essentielle ${idx + 1}`).slice(0, 80),
        essentialIdea: (lines[1] || seg).slice(0, 220),
        keyPoints: lines.slice(1, 4).map((l) => l.slice(0, 180)),
        illustrationPrompt: `Clean flat educational book illustration for "${title}" section ${idx + 1}, friendly little drawn characters, warm pastel background, STRICTLY NO TEXT, NO LETTERS, NO NUMBERS`,
      });
    });
  }

  const formulasAndRules: FormulaItem[] = (Array.isArray(parsed?.formulasAndRules) ? parsed.formulasAndRules : [])
    .slice(0, 6)
    .map((f: any) => ({
      name: String(f?.name || "Règle essentielle").trim().slice(0, 72),
      expression: String(f?.expression || "").trim().slice(0, 150),
      variables: String(f?.variables || "").trim().slice(0, 170),
      usage: String(f?.usage || "").trim().slice(0, 160),
    }))
    .filter((f: FormulaItem) => f.expression || f.variables);

  // Compléter à partir des formulaOrRule des piliers si la liste principale est vide
  if (formulasAndRules.length === 0) {
    pillars.forEach((p) => {
      if (p.formulaOrRule) {
        formulasAndRules.push({
          name: p.title.slice(0, 60),
          expression: p.formulaOrRule,
          variables: p.essentialIdea.slice(0, 140),
          usage: p.concreteExample || "À appliquer directement dans les exercices et situations pratiques du cours.",
        });
      }
    });
  }

  const rawMethod = parsed?.workedMethod;
  const workedMethod =
    rawMethod && typeof rawMethod === "object" && Array.isArray(rawMethod.steps) && rawMethod.steps.length >= 2
      ? {
          title: String(rawMethod.title || "Méthode de résolution pas à pas").trim().slice(0, 96),
          problem: String(rawMethod.problem || "").trim().slice(0, 240),
          steps: rawMethod.steps
            .slice(0, 4)
            .map((st: any, idx: number) => ({
              step: String(st?.step || idx + 1).trim().slice(0, 4),
              action: String(st?.action || `Étape ${idx + 1}`).trim().slice(0, 80),
              detail: String(st?.detail || "").trim().slice(0, 210),
            }))
            .filter((st: SolutionStep) => st.action || st.detail),
          finalAnswer: String(rawMethod.finalAnswer || "").trim().slice(0, 240),
        }
      : null;

  const rawLinks = Array.isArray(parsed?.conceptMap?.links) ? parsed.conceptMap.links : [];
  const conceptLinks: ConceptLink[] = rawLinks
    .slice(0, 6)
    .map((l: any) => ({
      from: String(l?.from || "").trim().slice(0, 40),
      relation: String(l?.relation || "agit sur").trim().slice(0, 34),
      to: String(l?.to || "").trim().slice(0, 40),
    }))
    .filter((l: ConceptLink) => l.from && l.to);

  const conceptMap = {
    centerNode: String(parsed?.conceptMap?.centerNode || title.slice(0, 36)).trim().slice(0, 46),
    links:
      conceptLinks.length >= 3
        ? conceptLinks
        : pillars.slice(0, 6).map((p, idx) => ({
            from: p.title.slice(0, 34),
            relation: idx % 2 === 0 ? "s'appuie sur" : "permet de",
            to: pillars[(idx + 1) % pillars.length]?.title.slice(0, 34) || title.slice(0, 34),
          })),
  };

  const comparison =
    parsed?.comparison &&
    typeof parsed.comparison === "object" &&
    Array.isArray(parsed.comparison.headers) &&
    parsed.comparison.headers.length >= 2 &&
    Array.isArray(parsed.comparison.rows) &&
    parsed.comparison.rows.length >= 1
      ? {
          title: String(parsed.comparison.title || "Distinctions essentielles").trim().slice(0, 90),
          headers: parsed.comparison.headers.slice(0, 4).map((h: any) => String(h || "").trim().slice(0, 42)),
          rows: parsed.comparison.rows
            .slice(0, 5)
            .map((r: any) =>
              Array.isArray(r) ? r.slice(0, 4).map((cell: any) => String(cell || "").trim().slice(0, 100)) : []
            )
            .filter((r: string[]) => r.length >= 2),
        }
      : null;

  const examTips = (Array.isArray(parsed?.examTips) ? parsed.examTips : [])
    .slice(0, 3)
    .map((t: any, idx: number) => ({
      kind: (String(t?.kind || "").toLowerCase() === "trap" || idx === 1 ? "trap" : "memo") as "memo" | "trap",
      title: String(t?.title || (idx === 1 ? "Piège d'examen" : "Astuce Mémo")).trim().slice(0, 48),
      text: String(t?.text || "").trim().slice(0, 195),
    }))
    .filter((t: any) => t.text);

  return {
    title,
    subject,
    subtitle,
    coreTakeaway,
    heroIllustrationPrompt:
      String(parsed?.heroIllustrationPrompt || "").trim() ||
      `Vibrant flat editorial educational book illustration about "${title}", friendly little drawn characters demonstrating the core concepts with accurate technical objects, clean warm cream background, STRICTLY NO TEXT, NO LETTERS, NO NUMBERS`,
    keyMetrics,
    flowSteps:
      flowSteps.length >= 2
        ? flowSteps
        : pillars.slice(0, 4).map((p: PosterBlueprint["pillars"][number]) => ({
            step: String(p.number),
            title: p.title.slice(0, 38),
            caption: p.badge,
          })),
    pillars,
    formulasAndRules,
    workedMethod,
    conceptMap,
    comparison,
    examTips,
    finalSynthesis: String(
      parsed?.finalSynthesis ||
        `En combinant ces ${pillars.length} piliers, les formules clés et la méthode pas à pas, vous maîtrisez l'ensemble de « ${title} ».`
    )
      .trim()
      .slice(0, 270),
  };
}

async function generatePosterIllustrations(
  env: Env,
  blueprint: PosterBlueprint
): Promise<{ heroDataUrl: string; pillarDataUrls: Record<number, string> }> {
  const noTextGuard =
    "flat modern educational book illustration style like Kurzgesagt and DK Eyewitness, friendly cute little drawn characters (bonhommes), crisp vector shapes, harmonious vibrant colors on a clean soft pastel background, STRICTLY ZERO TEXT, NO LETTERS, NO WORDS, NO NUMBERS, NO LABELS, NO WATERMARK";

  const toDataUrl = (res: { ok: boolean; base64?: string; ext?: string } | null): string => {
    if (!res?.ok || !res.base64) return "";
    const mime = res.ext === "png" ? "image/png" : res.ext === "webp" ? "image/webp" : "image/jpeg";
    return `data:${mime};base64,${res.base64}`;
  };

  const heroJob = generateWorkspaceImageBase64(
    env,
    `${blueprint.heroIllustrationPrompt}. ${noTextGuard}`,
    { width: 768, height: 512 },
    "illustration",
    { timeoutMs: 20_000 }
  )
    .then(toDataUrl)
    .catch(() => "");

  const pillarJobs = blueprint.pillars.slice(0, 6).map((p, idx) =>
    generateWorkspaceImageBase64(
      env,
      `${p.illustrationPrompt}. ${noTextGuard}`,
      { width: 512, height: 512 },
      "illustration",
      { skipSlowFallback: true, timeoutMs: 16_000 }
    )
      .then((res) => ({ idx, url: toDataUrl(res) }))
      .catch(() => ({ idx, url: "" }))
  );

  const [heroDataUrl, pillarResults] = await Promise.all([heroJob, Promise.all(pillarJobs)]);
  const pillarDataUrls: Record<number, string> = {};
  for (const r of pillarResults) {
    if (r.url) pillarDataUrls[r.idx] = r.url;
  }
  return { heroDataUrl, pillarDataUrls };
}

/**
 * Construit un vrai schéma SVG organique (carte radiale des liens entre notions)
 * avec courbes de Bézier, pointes de flèches et étiquettes de relations.
 */
function buildConceptLinksSvg(bp: PosterBlueprint): string {
  const links = bp.conceptMap.links.slice(0, 6);
  if (links.length === 0) return "";

  const W = 1480;
  const H = 560;
  const cx = W / 2;
  const cy = H / 2;
  const colors = ["#EA580C", "#0284C7", "#059669", "#7C3AED", "#DB2777", "#D97706"];

  // Positions organiques équilibrées autour du nœud central (3 à gauche, 3 à droite)
  const anchors = [
    { x: 255, y: 105 },
    { x: 215, y: 280 },
    { x: 255, y: 455 },
    { x: 1225, y: 105 },
    { x: 1265, y: 280 },
    { x: 1225, y: 455 },
  ];

  const defs = colors
    .map(
      (col, i) =>
        `<marker id="arr-${i}" markerWidth="10" markerHeight="10" refX="8" refY="5" orient="auto">
          <path d="M1,1 L9,5 L1,9 Z" fill="${col}" />
        </marker>`
    )
    .join("");

  const nodesAndPaths = links
    .map((lnk, idx) => {
      const pos = anchors[idx % anchors.length];
      const col = colors[idx % colors.length];
      const isLeft = pos.x < cx;
      const startX = isLeft ? cx - 155 : cx + 155;
      const startY = cy + (pos.y - cy) * 0.28;
      const endX = isLeft ? pos.x + 195 : pos.x - 195;
      const endY = pos.y;
      const ctrl1X = isLeft ? startX - 90 : startX + 90;
      const ctrl2X = isLeft ? endX + 90 : endX - 90;
      const midX = (startX + endX) / 2;
      const midY = (startY + endY) / 2 - 14;

      const wrapText = (txt: string, maxLen = 24): string[] => {
        const words = String(txt || "").split(/\s+/);
        const lines: string[] = [];
        let cur = "";
        for (const w of words) {
          if ((cur + " " + w).trim().length > maxLen && cur) {
            lines.push(cur);
            cur = w;
          } else {
            cur = (cur + " " + w).trim();
          }
        }
        if (cur) lines.push(cur);
        return lines.slice(0, 2);
      };

      const fromLines = wrapText(lnk.from, 24);
      const toLines = wrapText(lnk.to, 26);

      return `
        <path d="M ${startX} ${startY} C ${ctrl1X} ${startY}, ${ctrl2X} ${endY}, ${endX} ${endY}"
              fill="none" stroke="${col}" stroke-width="3.5" stroke-dasharray="8 6" marker-end="url(#arr-${idx})" opacity="0.9" />
        <g transform="translate(${midX}, ${midY})">
          <rect x="-86" y="-15" width="172" height="30" rx="15" fill="#FFFFFF" stroke="${col}" stroke-width="2" />
          <text x="0" y="5" text-anchor="middle" font-size="13" font-weight="800" fill="${col}">${escapeHtml(lnk.relation.slice(0, 24))}</text>
        </g>
        <g transform="translate(${pos.x}, ${pos.y})">
          <rect x="-195" y="-54" width="390" height="108" rx="54" fill="#FFFFFF" stroke="${col}" stroke-width="3" />
          <circle cx="${isLeft ? -145 : 145}" cy="0" r="24" fill="${col}" />
          <text x="${isLeft ? -145 : 145}" y="7" text-anchor="middle" font-size="18" font-weight="900" fill="#FFFFFF">${idx + 1}</text>
          <text x="${isLeft ? 22 : -22}" y="${fromLines.length > 1 ? -18 : -10}" text-anchor="middle" font-size="16" font-weight="900" fill="#0F172A">
            ${fromLines.map((l, li) => `<tspan x="${isLeft ? 22 : -22}" dy="${li === 0 ? 0 : 18}">${escapeHtml(l)}</tspan>`).join("")}
          </text>
          <text x="${isLeft ? 22 : -22}" y="${fromLines.length > 1 ? 26 : 18}" text-anchor="middle" font-size="14" font-weight="700" fill="${col}">
            → ${escapeHtml(toLines.join(" ").slice(0, 32))}
          </text>
        </g>`;
    })
    .join("");

  const centerTitleLines = (() => {
    const words = bp.conceptMap.centerNode.split(/\s+/);
    const lines: string[] = [];
    let cur = "";
    for (const w of words) {
      if ((cur + " " + w).trim().length > 16 && cur) {
        lines.push(cur);
        cur = w;
      } else {
        cur = (cur + " " + w).trim();
      }
    }
    if (cur) lines.push(cur);
    return lines.slice(0, 3);
  })();

  return `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      ${defs}
      <linearGradient id="centerGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#0F172A" />
        <stop offset="100%" stop-color="#312E81" />
      </linearGradient>
    </defs>
    ${nodesAndPaths}
    <g transform="translate(${cx}, ${cy})">
      <circle r="158" fill="#F97316" opacity="0.14" />
      <circle r="136" fill="url(#centerGrad)" stroke="#F97316" stroke-width="5" />
      <text x="0" y="${centerTitleLines.length === 1 ? 8 : centerTitleLines.length === 2 ? -6 : -20}" text-anchor="middle" font-size="22" font-weight="900" fill="#FFFFFF">
        ${centerTitleLines.map((l, i) => `<tspan x="0" dy="${i === 0 ? 0 : 28}">${escapeHtml(l)}</tspan>`).join("")}
      </text>
    </g>
  </svg>`;
}

/**
 * Étape 3 : Compose UNE VRAIE GRANDE AFFICHE INFOGRAPHIQUE ORGANIQUE & FLUIDE
 * (1600px de large, parcours illustré en S-curve avec flèches courbes, médaillons
 * illustrés circulaires, zéro "carré en carré", enseignement complet avec formules,
 * méthode résolue pas à pas et schéma SVG des liens entre notions — SANS badge
 * "Affiche Pédagogique Complète" ni mention "StudyCloud HD").
 */
function buildPosterHtml(
  bp: PosterBlueprint,
  heroDataUrl: string,
  pillarDataUrls: Record<number, string>
): string {
  const PALETTE = [
    { accent: "#EA580C", soft: "#FFF7ED", border: "#FDBA74" },
    { accent: "#0284C7", soft: "#F0F9FF", border: "#7DD3FC" },
    { accent: "#059669", soft: "#ECFDF5", border: "#6EE7B7" },
    { accent: "#7C3AED", soft: "#F5F3FF", border: "#C4B5FD" },
    { accent: "#DB2777", soft: "#FDF2F8", border: "#F9A8D4" },
    { accent: "#D97706", soft: "#FFFBEB", border: "#FCD34D" },
  ];

  // 1. Repères clés en rubans/médaillons infographiques (non carrés)
  const metricsHtml =
    bp.keyMetrics.length > 0
      ? `<section class="medallions-strip">
          ${bp.keyMetrics
            .map((m, i) => {
              const p = PALETTE[i % PALETTE.length];
              return `<div class="medallion-item">
                <div class="medallion-ring" style="border-color: ${p.accent}; background: ${p.soft}; color: ${p.accent};">
                  <span>${escapeHtml(m.value)}</span>
                </div>
                <p class="medallion-caption">${escapeHtml(m.label)}</p>
              </div>`;
            })
            .join("")}
        </section>`
      : "";

  // 2. Chaîne logique en ruban courbe (objectif → mécanisme → maîtrise)
  const flowHtml =
    bp.flowSteps.length >= 2
      ? `<section class="flow-ribbon">
          <div class="band-heading">
            <span class="band-pill" style="background:#EA580C;">PARCOURS LOGIQUE</span>
            <span>Comment le cours s'enchaîne du début à la fin</span>
          </div>
          <div class="flow-track">
            ${bp.flowSteps
              .map((st, idx) => {
                const p = PALETTE[idx % PALETTE.length];
                const arrow =
                  idx < bp.flowSteps.length - 1
                    ? `<div class="flow-curve-arrow" aria-hidden="true">
                        <svg width="58" height="36" viewBox="0 0 58 36" fill="none">
                          <path d="M4 24 Q28 4 50 18" stroke="${p.accent}" stroke-width="4" stroke-linecap="round" fill="none"/>
                          <path d="M42 10 L53 19 L40 24" stroke="${p.accent}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
                        </svg>
                      </div>`
                    : "";
                return `<div class="flow-bubble" style="background: ${p.soft}; border-color: ${p.border};">
                    <div class="flow-dot" style="background: ${p.accent};">${escapeHtml(st.step)}</div>
                    <div class="flow-title">${escapeHtml(st.title)}</div>
                    ${st.caption ? `<div class="flow-cap">${escapeHtml(st.caption)}</div>` : ""}
                  </div>${arrow}`;
              })
              .join("")}
          </div>
        </section>`
      : "";

  // 3. Parcours d'enseignement illustré en ZIG-ZAG fluide (S-curve infographique, PAS carré en carré !)
  const windingPathHtml = bp.pillars
    .map((pillar, idx) => {
      const p = PALETTE[idx % PALETTE.length];
      const imgUrl = pillarDataUrls[idx] || "";
      const isReversed = idx % 2 === 1;
      const isLast = idx === bp.pillars.length - 1;
      const numStr = String(pillar.number).padStart(2, "0");

      const connectorSvg = !isLast
        ? `<div class="winding-connector">
            <svg width="100%" height="78" viewBox="0 0 1400 78" fill="none" preserveAspectRatio="none">
              ${
                isReversed
                  ? `<path d="M 1020 4 C 1020 52, 380 26, 380 72" stroke="${p.accent}" stroke-width="5" stroke-dasharray="10 8" stroke-linecap="round" />
                     <polygon points="370,62 380,77 390,62" fill="${p.accent}" />`
                  : `<path d="M 380 4 C 380 52, 1020 26, 1020 72" stroke="${p.accent}" stroke-width="5" stroke-dasharray="10 8" stroke-linecap="round" />
                     <polygon points="1010,62 1020,77 1030,62" fill="${p.accent}" />`
              }
            </svg>
            ${
              pillar.linkToNext
                ? `<div class="connector-label" style="border-color:${p.border}; color:${p.accent};">${escapeHtml(pillar.linkToNext)}</div>`
                : ""
            }
          </div>`
        : "";

      return `<div class="stage-wrap">
        <article class="stage-row ${isReversed ? "stage-reversed" : ""}">
          <!-- Médaillon visuel circulaire + numéro géant -->
          <div class="stage-visual-col">
            <div class="stage-orbit" style="border-color: ${p.border}; background: ${p.soft};">
              <div class="stage-num-badge" style="background: ${p.accent};">${numStr}</div>
              ${
                imgUrl
                  ? `<div class="stage-circle-img" style="border-color: ${p.accent};">
                      <img src="${imgUrl}" alt="" />
                    </div>`
                  : `<div class="stage-circle-placeholder" style="background:${p.accent};">${numStr}</div>`
              }
              <div class="stage-orbit-tag" style="color: ${p.accent};">${escapeHtml(pillar.badge)}</div>
            </div>
          </div>

          <!-- Flèche organique entre le dessin et l'enseignement -->
          <div class="stage-side-arrow" aria-hidden="true">
            <svg width="64" height="36" viewBox="0 0 64 36" fill="none">
              ${
                isReversed
                  ? `<path d="M58 18 H10" stroke="${p.accent}" stroke-width="4" stroke-linecap="round"/>
                     <path d="M20 8 L8 18 L20 28" stroke="${p.accent}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`
                  : `<path d="M6 18 H54" stroke="${p.accent}" stroke-width="4" stroke-linecap="round"/>
                     <path d="M44 8 L56 18 L44 28" stroke="${p.accent}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`
              }
            </svg>
          </div>

          <!-- Enseignement détaillé ouvert et aéré -->
          <div class="stage-teach-col" style="border-left: ${isReversed ? "none" : `7px solid ${p.accent}`}; border-right: ${isReversed ? `7px solid ${p.accent}` : "none"}; background: linear-gradient(${isReversed ? "270deg" : "90deg"}, ${p.soft} 0%, #FFFFFF 34%);">
            <h2 class="stage-title" style="color: #0F172A;">${escapeHtml(pillar.title)}</h2>
            <p class="stage-essential">${escapeHtml(pillar.essentialIdea)}</p>

            ${
              pillar.keyPoints.length > 0
                ? `<ul class="stage-points">
                    ${pillar.keyPoints
                      .map(
                        (pt) => `<li>
                          <span class="stage-dot" style="background:${p.accent};"></span>
                          <span>${escapeHtml(pt)}</span>
                        </li>`
                      )
                      .join("")}
                  </ul>`
                : ""
            }

            <div class="stage-callouts">
              ${
                pillar.formulaOrRule
                  ? `<div class="inline-formula">
                      <span class="inline-tag">LOI / FORMULE</span>
                      <span class="inline-math">${formatFormulaHtml(pillar.formulaOrRule)}</span>
                    </div>`
                  : ""
              }
              ${
                pillar.concreteExample
                  ? `<div class="inline-example" style="border-color: ${p.border}; background: ${p.soft};">
                      <span class="inline-ex-tag" style="background:${p.accent};">EXEMPLE</span>
                      <span>${escapeHtml(pillar.concreteExample)}</span>
                    </div>`
                  : ""
              }
            </div>
          </div>
        </article>
        ${connectorSvg}
      </div>`;
    })
    .join("");

  // 4. ENSEIGNEMENT PRATIQUE : FORMULES, LOIS & NORMES À CONNAÎTRE
  const formulasHtml =
    bp.formulasAndRules.length > 0
      ? `<section class="formulas-band">
          <div class="band-heading">
            <span class="band-pill" style="background:#0F172A;">FORMULES &amp; RÈGLES À MAÎTRISER</span>
            <span>Les relations exactes, unités et conditions d'application du cours</span>
          </div>
          <div class="formulas-ribbon-list">
            ${bp.formulasAndRules
              .map((f, idx) => {
                const p = PALETTE[idx % PALETTE.length];
                return `<div class="formula-row" style="border-left: 7px solid ${p.accent};">
                  <div class="formula-row-left">
                    <div class="formula-row-name" style="color:${p.accent};">${escapeHtml(f.name)}</div>
                    ${f.expression ? `<div class="formula-row-expr">${formatFormulaHtml(f.expression)}</div>` : ""}
                  </div>
                  <div class="formula-row-right">
                    ${f.variables ? `<div class="formula-row-var"><strong>Paramètres &amp; unités :</strong> ${escapeHtml(f.variables)}</div>` : ""}
                    ${f.usage ? `<div class="formula-row-use"><strong>Quand l'appliquer :</strong> ${escapeHtml(f.usage)}</div>` : ""}
                  </div>
                </div>`;
              })
              .join("")}
          </div>
        </section>`
      : "";

  // 5. MÉTHODE DE RÉSOLUTION & SOLUTION PAS À PAS
  const methodHtml =
    bp.workedMethod && bp.workedMethod.steps.length >= 2
      ? `<section class="method-band">
          <div class="band-heading">
            <span class="band-pill" style="background:#059669;">MÉTHODE &amp; SOLUTION PAS À PAS</span>
            <span>${escapeHtml(bp.workedMethod.title)}</span>
          </div>
          ${
            bp.workedMethod.problem
              ? `<div class="method-problem">
                  <strong>Situation / Exercice type :</strong> ${escapeHtml(bp.workedMethod.problem)}
                </div>`
              : ""
          }
          <div class="method-timeline">
            ${bp.workedMethod.steps
              .map((st, idx) => {
                const p = PALETTE[idx % PALETTE.length];
                const arrow =
                  idx < bp.workedMethod!.steps.length - 1
                    ? `<div class="method-arrow" aria-hidden="true">
                        <svg width="42" height="28" viewBox="0 0 42 28" fill="none">
                          <path d="M2 14 H32" stroke="${p.accent}" stroke-width="4" stroke-linecap="round"/>
                          <path d="M24 6 L36 14 L24 22" stroke="${p.accent}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
                        </svg>
                      </div>`
                    : "";
                return `<div class="method-step">
                    <div class="method-step-circle" style="background:${p.accent};">${escapeHtml(st.step)}</div>
                    <div class="method-step-title">${escapeHtml(st.action)}</div>
                    <div class="method-step-detail">${formatFormulaHtml(st.detail)}</div>
                  </div>${arrow}`;
              })
              .join("")}
          </div>
          ${
            bp.workedMethod.finalAnswer
              ? `<div class="method-solution">
                  <span class="solution-tag">SOLUTION &amp; VALIDATION</span>
                  <span class="solution-text">${formatFormulaHtml(bp.workedMethod.finalAnswer)}</span>
                </div>`
              : ""
          }
        </section>`
      : "";

  // 6. SCHÉMA SVG ORGANIQUE DES LIENS ENTRE NOTIONS
  const conceptMapSvg = buildConceptLinksSvg(bp);
  const conceptMapHtml = conceptMapSvg
    ? `<section class="map-band">
        <div class="band-heading">
          <span class="band-pill" style="background:#7C3AED;">CARTE DES LIENS DU COURS</span>
          <span>Comment toutes les notions se relient et interagissent entre elles</span>
        </div>
        <div class="map-canvas">
          ${conceptMapSvg}
        </div>
      </section>`
    : "";

  // 7. COMPARATIF & PIÈGES D'EXAMEN
  const comparisonHtml =
    bp.comparison && bp.comparison.rows.length > 0
      ? `<section class="comparison-band">
          <div class="band-heading">
            <span class="band-pill" style="background:#0284C7;">COMPARATIF CLÉ</span>
            <span>${escapeHtml(bp.comparison.title)}</span>
          </div>
          <table class="comp-table">
            <thead>
              <tr>
                ${bp.comparison.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join("")}
              </tr>
            </thead>
            <tbody>
              ${bp.comparison.rows
                .map(
                  (row) => `<tr>
                    ${row.map((cell, cIdx) => `<td class="${cIdx === 0 ? "comp-first" : ""}">${escapeHtml(cell)}</td>`).join("")}
                  </tr>`
                )
                .join("")}
            </tbody>
          </table>
        </section>`
      : "";

  const tipsHtml =
    bp.examTips.length > 0
      ? `<section class="tips-band">
          ${bp.examTips
            .map((tip) => {
              const isTrap = tip.kind === "trap";
              return `<div class="tip-ribbon ${isTrap ? "tip-trap" : "tip-memo"}">
                <div class="tip-tag">${isTrap ? "PIÈGE D'EXAMEN À ÉVITER" : "ASTUCE MÉMO"}</div>
                <div class="tip-title">${escapeHtml(tip.title)}</div>
                <p class="tip-text">${escapeHtml(tip.text)}</p>
              </div>`;
            })
            .join("")}
        </section>`
      : "";

  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: 1600px;
    background-color: #FFFBF2;
    background-image: radial-gradient(#E7DEC8 1.25px, transparent 1.25px);
    background-size: 28px 28px;
    font-family: system-ui, -apple-system, 'Liberation Sans', 'DejaVu Sans', 'Noto Sans', Arial, sans-serif;
    color: #18181B;
    padding: 36px;
    -webkit-font-smoothing: antialiased;
  }

  .poster-canvas {
    background: #FFFFFF;
    border-radius: 36px;
    border: 2.5px solid #E5D9C3;
    box-shadow: 0 20px 60px rgba(24, 24, 27, 0.08);
    overflow: hidden;
  }

  /* TYPOGRAPHIE MATHÉMATIQUE */
  .math-frac {
    display: inline-flex;
    flex-direction: column;
    align-items: center;
    vertical-align: middle;
    margin: 0 4px;
    line-height: 1.1;
  }
  .math-num {
    border-bottom: 2px solid currentColor;
    padding: 0 5px 2px;
    font-size: 0.92em;
  }
  .math-den {
    padding: 2px 5px 0;
    font-size: 0.92em;
  }

  /* HERO (Épuré : SANS "Affiche Pédagogique Complète") */
  .hero {
    background: linear-gradient(135deg, #0F172A 0%, #1E293B 58%, #312E81 100%);
    color: #FFFFFF;
    padding: 50px 54px 56px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 44px;
    position: relative;
  }
  .hero-left { flex: 1; min-width: 0; }
  .tag-subject {
    display: inline-block;
    background: #F97316;
    color: #FFFFFF;
    font-size: 15px;
    font-weight: 800;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    padding: 8px 20px;
    border-radius: 999px;
    margin-bottom: 18px;
  }
  .hero-title {
    font-size: 54px;
    line-height: 1.1;
    font-weight: 900;
    letter-spacing: -0.02em;
    color: #FFFFFF;
    margin-bottom: 16px;
  }
  .hero-subtitle {
    font-size: 22px;
    line-height: 1.45;
    color: #E2E8F0;
    font-weight: 500;
    margin-bottom: 24px;
  }
  .core-takeaway {
    background: rgba(255, 255, 255, 0.09);
    border-left: 7px solid #F59E0B;
    border-radius: 0 20px 20px 0;
    padding: 18px 24px;
  }
  .core-takeaway-label {
    font-size: 13px;
    font-weight: 800;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: #FCD34D;
    margin-bottom: 6px;
  }
  .core-takeaway-text {
    font-size: 19px;
    line-height: 1.48;
    color: #F8FAFC;
    font-weight: 500;
  }
  .hero-visual {
    width: 470px;
    height: 325px;
    border-radius: 42% 58% 54% 46% / 44% 46% 54% 56%;
    overflow: hidden;
    border: 5px solid rgba(255,255,255,0.28);
    box-shadow: 0 22px 46px rgba(0,0,0,0.36);
    flex-shrink: 0;
    background: #FFFBF2;
  }
  .hero-visual img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .poster-body {
    padding: 44px 48px 52px;
    display: flex;
    flex-direction: column;
    gap: 44px;
  }

  /* HEADINGS DE BANDES */
  .band-heading {
    display: flex;
    align-items: center;
    gap: 14px;
    font-size: 22px;
    font-weight: 900;
    color: #0F172A;
    margin-bottom: 22px;
  }
  .band-pill {
    color: #FFFFFF;
    font-size: 13px;
    font-weight: 900;
    letter-spacing: 0.08em;
    padding: 7px 16px;
    border-radius: 999px;
    flex-shrink: 0;
  }

  /* MÉDAILLONS CLÉS (non carrés) */
  .medallions-strip {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 24px;
    padding: 6px 10px;
  }
  .medallion-item {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 12px;
  }
  .medallion-ring {
    width: 100%;
    min-height: 82px;
    border-radius: 999px;
    border: 3.5px solid;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 12px 22px;
    font-size: 25px;
    font-weight: 900;
    line-height: 1.15;
    box-shadow: 0 8px 20px rgba(15,23,42,0.06);
  }
  .medallion-caption {
    font-size: 16px;
    line-height: 1.38;
    color: #3F3F46;
    font-weight: 600;
    max-width: 290px;
  }

  /* RUBAN LOGIQUE */
  .flow-ribbon {
    background: linear-gradient(180deg, #FAF8F3 0%, #FFFFFF 100%);
    border-top: 2px dashed #E2D5BE;
    border-bottom: 2px dashed #E2D5BE;
    padding: 28px 18px;
  }
  .flow-track {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }
  .flow-bubble {
    flex: 1;
    border: 2.5px solid;
    border-radius: 999px;
    padding: 18px 22px;
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 6px;
    min-height: 126px;
    justify-content: center;
  }
  .flow-dot {
    width: 34px;
    height: 34px;
    border-radius: 999px;
    color: #FFFFFF;
    font-size: 17px;
    font-weight: 900;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .flow-title {
    font-size: 16px;
    font-weight: 900;
    color: #0F172A;
    line-height: 1.2;
  }
  .flow-cap {
    font-size: 13.5px;
    color: #52525B;
    line-height: 1.3;
    font-weight: 600;
  }
  .flow-curve-arrow { flex-shrink: 0; display: flex; align-items: center; }

  /* PARCOURS D'ENSEIGNEMENT FLUIDE EN S-CURVE (Zéro grille carrée) */
  .winding-section {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .stage-wrap {
    display: flex;
    flex-direction: column;
  }
  .stage-row {
    display: flex;
    align-items: center;
    gap: 18px;
  }
  .stage-reversed {
    flex-direction: row-reverse;
  }
  .stage-visual-col {
    width: 320px;
    flex-shrink: 0;
    display: flex;
    justify-content: center;
  }
  .stage-orbit {
    width: 288px;
    border-radius: 160px;
    border: 3px dashed;
    padding: 20px 18px 18px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    position: relative;
  }
  .stage-num-badge {
    position: absolute;
    top: -16px;
    left: 26px;
    width: 56px;
    height: 56px;
    border-radius: 999px;
    color: #FFFFFF;
    font-size: 23px;
    font-weight: 900;
    display: flex;
    align-items: center;
    justify-content: center;
    box-shadow: 0 8px 18px rgba(15, 23, 42, 0.22);
    border: 4px solid #FFFFFF;
  }
  .stage-circle-img {
    width: 224px;
    height: 224px;
    border-radius: 999px;
    border: 5px solid;
    overflow: hidden;
    background: #FFFFFF;
    box-shadow: 0 12px 28px rgba(15,23,42,0.12);
  }
  .stage-circle-img img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
  .stage-circle-placeholder {
    width: 224px;
    height: 224px;
    border-radius: 999px;
    color: #FFFFFF;
    font-size: 64px;
    font-weight: 900;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .stage-orbit-tag {
    font-size: 13px;
    font-weight: 900;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    text-align: center;
  }
  .stage-side-arrow {
    flex-shrink: 0;
    display: flex;
    align-items: center;
  }
  .stage-teach-col {
    flex: 1;
    padding: 26px 32px;
    border-radius: 28px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .stage-title {
    font-size: 28px;
    line-height: 1.18;
    font-weight: 900;
  }
  .stage-essential {
    font-size: 19px;
    line-height: 1.46;
    color: #18181B;
    font-weight: 700;
  }
  .stage-points {
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 10px;
    margin-top: 2px;
  }
  .stage-points li {
    display: flex;
    align-items: flex-start;
    gap: 12px;
    font-size: 17.5px;
    line-height: 1.45;
    color: #27272A;
    font-weight: 500;
  }
  .stage-dot {
    width: 10px;
    height: 10px;
    border-radius: 999px;
    margin-top: 9px;
    flex-shrink: 0;
  }
  .stage-callouts {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    margin-top: 4px;
  }
  .inline-formula {
    background: #0F172A;
    color: #FFFFFF;
    border-radius: 999px;
    padding: 10px 20px;
    display: inline-flex;
    align-items: center;
    gap: 12px;
  }
  .inline-tag {
    font-size: 11px;
    font-weight: 900;
    letter-spacing: 0.08em;
    color: #FCD34D;
  }
  .inline-math {
    font-size: 18px;
    font-weight: 800;
    color: #FFFFFF;
  }
  .inline-example {
    border: 2px dashed;
    border-radius: 18px;
    padding: 10px 18px;
    display: inline-flex;
    align-items: center;
    gap: 10px;
    font-size: 16px;
    line-height: 1.38;
    color: #1E293B;
    font-weight: 600;
  }
  .inline-ex-tag {
    color: #FFFFFF;
    font-size: 11px;
    font-weight: 900;
    padding: 4px 10px;
    border-radius: 999px;
    flex-shrink: 0;
  }
  .winding-connector {
    position: relative;
    height: 78px;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .connector-label {
    position: absolute;
    background: #FFFFFF;
    border: 2px solid;
    border-radius: 999px;
    padding: 6px 20px;
    font-size: 14.5px;
    font-weight: 800;
    box-shadow: 0 4px 12px rgba(15,23,42,0.06);
  }

  /* FORMULES & LOIS */
  .formulas-band {
    background: #F8FAFC;
    border-radius: 30px;
    padding: 32px 36px;
    border: 2px solid #CBD5E1;
  }
  .formulas-ribbon-list {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
  .formula-row {
    background: #FFFFFF;
    border-radius: 0 22px 22px 0;
    padding: 18px 26px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 32px;
    box-shadow: 0 4px 14px rgba(15,23,42,0.04);
  }
  .formula-row-left {
    width: 42%;
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .formula-row-name {
    font-size: 16px;
    font-weight: 900;
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }
  .formula-row-expr {
    background: #0F172A;
    color: #FFFFFF;
    padding: 12px 18px;
    border-radius: 14px;
    font-size: 21px;
    font-weight: 800;
    line-height: 1.35;
    display: inline-block;
    width: fit-content;
    max-width: 100%;
  }
  .formula-row-right {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 7px;
    font-size: 16.5px;
    line-height: 1.44;
    color: #27272A;
  }

  /* MÉTHODE & SOLUTION PAS À PAS */
  .method-band {
    background: linear-gradient(135deg, #ECFDF5 0%, #F0F9FF 100%);
    border: 2.5px solid #6EE7B7;
    border-radius: 30px;
    padding: 32px 36px;
    display: flex;
    flex-direction: column;
    gap: 22px;
  }
  .method-problem {
    background: #FFFFFF;
    border-left: 6px solid #059669;
    border-radius: 0 18px 18px 0;
    padding: 16px 22px;
    font-size: 18px;
    line-height: 1.45;
    color: #0F172A;
  }
  .method-timeline {
    display: flex;
    align-items: stretch;
    gap: 8px;
  }
  .method-step {
    flex: 1;
    background: #FFFFFF;
    border-radius: 24px;
    padding: 20px 20px 22px;
    border: 2px solid #D1FAE5;
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 10px;
  }
  .method-step-circle {
    width: 44px;
    height: 44px;
    border-radius: 999px;
    color: #FFFFFF;
    font-size: 20px;
    font-weight: 900;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .method-step-title {
    font-size: 17.5px;
    font-weight: 900;
    color: #0F172A;
    line-height: 1.25;
  }
  .method-step-detail {
    font-size: 16px;
    line-height: 1.42;
    color: #334155;
    font-weight: 500;
  }
  .method-arrow {
    display: flex;
    align-items: center;
    flex-shrink: 0;
  }
  .method-solution {
    background: #065F46;
    color: #FFFFFF;
    border-radius: 999px;
    padding: 16px 28px;
    display: flex;
    align-items: center;
    gap: 16px;
  }
  .solution-tag {
    background: #34D399;
    color: #064E3B;
    font-size: 12px;
    font-weight: 900;
    letter-spacing: 0.08em;
    padding: 6px 14px;
    border-radius: 999px;
    flex-shrink: 0;
  }
  .solution-text {
    font-size: 18px;
    font-weight: 700;
    line-height: 1.38;
  }

  /* CARTE DES LIENS SVG */
  .map-band {
    background: #FAF8F3;
    border: 2px dashed #D6C7AC;
    border-radius: 30px;
    padding: 30px 28px 22px;
  }
  .map-canvas {
    width: 100%;
    overflow: hidden;
  }

  /* COMPARATIF */
  .comparison-band {
    padding: 4px 4px;
  }
  .comp-table {
    width: 100%;
    border-collapse: separate;
    border-spacing: 0;
    border-radius: 22px;
    overflow: hidden;
    border: 2px solid #CBD5E1;
    background: #FFFFFF;
  }
  .comp-table th {
    background: #0F172A;
    color: #FFFFFF;
    text-align: left;
    padding: 16px 20px;
    font-size: 17.5px;
    font-weight: 800;
  }
  .comp-table td {
    padding: 15px 20px;
    font-size: 16.5px;
    line-height: 1.42;
    border-top: 1.5px solid #E2E8F0;
    color: #27272A;
    font-weight: 500;
  }
  .comp-table tr:nth-child(even) td { background: #F8FAFC; }
  .comp-first { font-weight: 800 !important; color: #0F172A !important; background: #FFF7ED !important; }

  /* ASTUCES & PIÈGES */
  .tips-band {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(400px, 1fr));
    gap: 24px;
  }
  .tip-ribbon {
    border-radius: 28px;
    padding: 24px 28px;
    border-left: 8px solid;
  }
  .tip-memo {
    background: #ECFDF5;
    border-color: #059669;
  }
  .tip-trap {
    background: #FFF1F2;
    border-color: #E11D48;
  }
  .tip-tag {
    font-size: 12.5px;
    font-weight: 900;
    letter-spacing: 0.08em;
    margin-bottom: 6px;
  }
  .tip-memo .tip-tag { color: #047857; }
  .tip-trap .tip-tag { color: #BE123C; }
  .tip-title {
    font-size: 21px;
    font-weight: 900;
    color: #0F172A;
    margin-bottom: 6px;
  }
  .tip-text {
    font-size: 17px;
    line-height: 1.46;
    color: #27272A;
    font-weight: 500;
  }

  /* PIED DE SYNTHÈSE (Épuré : SANS "StudyCloud HD") */
  .poster-footer {
    background: linear-gradient(90deg, #EA580C 0%, #D97706 100%);
    color: #FFFFFF;
    padding: 32px 52px;
  }
  .footer-label {
    font-size: 13px;
    font-weight: 900;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: #FEF3C7;
    margin-bottom: 6px;
  }
  .footer-text {
    font-size: 21px;
    line-height: 1.42;
    font-weight: 700;
    color: #FFFFFF;
  }
</style>
</head>
<body>
  <div class="poster-canvas">
    <header class="hero">
      <div class="hero-left">
        <span class="tag-subject">${escapeHtml(bp.subject)}</span>
        <h1 class="hero-title">${escapeHtml(bp.title)}</h1>
        <p class="hero-subtitle">${escapeHtml(bp.subtitle)}</p>
        <div class="core-takeaway">
          <div class="core-takeaway-label">L'ESSENTIEL À COMPRENDRE</div>
          <p class="core-takeaway-text">${escapeHtml(bp.coreTakeaway)}</p>
        </div>
      </div>
      ${heroDataUrl ? `<div class="hero-visual"><img src="${heroDataUrl}" alt="" /></div>` : ""}
    </header>

    <main class="poster-body">
      ${metricsHtml}
      ${flowHtml}

      <section class="winding-section">
        <div class="band-heading">
          <span class="band-pill" style="background:#0284C7;">ENSEIGNEMENT COMPLET</span>
          <span>Toutes les notions expliquées, illustrées et reliées étape par étape</span>
        </div>
        ${windingPathHtml}
      </section>

      ${formulasHtml}
      ${methodHtml}
      ${conceptMapHtml}
      ${comparisonHtml}
      ${tipsHtml}
    </main>

    <footer class="poster-footer">
      <div class="footer-label">À RETENIR POUR TOUT MAÎTRISER</div>
      <div class="footer-text">${escapeHtml(bp.finalSynthesis)}</div>
    </footer>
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
    await page.setViewport({ width: 1600, height: 2400, deviceScaleFactor: 1.25 });
    await runWithTimeout(page.setContent(html, { waitUntil: "load" }), 16_000, "poster-set-content");
    const shot: any = await runWithTimeout(
      page.screenshot({ type: "png", fullPage: true }),
      26_000,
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

  await report(1, 22, "Lecture approfondie du cours et analyse visuelle…");
  const visionNotes = await analyzeCourseImagesWithVision(env, params.courseImages || []);

  await report(2, 46, "Structuration des notions, formules et carte des liens…");
  const blueprint = await buildDeepPedagogicalBlueprint(env, {
    subject: params.subject,
    courseText: params.courseText,
    visionNotes,
  });

  await report(3, 70, "Création des illustrations pédagogiques sur mesure…");
  const { heroDataUrl, pillarDataUrls } = await generatePosterIllustrations(env, blueprint);

  await report(4, 90, "Mise en page HD et rendu final de l'affiche…");
  const html = buildPosterHtml(blueprint, heroDataUrl, pillarDataUrls);
  const pngBytes = await renderPosterHtmlToPng(env, html);
  if (pngBytes && pngBytes.byteLength > 2000) {
    return {
      ok: true,
      bytes: pngBytes,
      ext: "png",
      title: blueprint.title,
      modelUsed: "studycloud-poster-hd-v2 (llama-3.3 + flux/lucid + browser-hd)",
    };
  }

  const fallbackPoster = await generateWorkspaceImageBase64(
    env,
    `Complete bright vertical educational infographic poster titled "${blueprint.title}". ${blueprint.coreTakeaway}. Sections: ${blueprint.pillars
      .map((p) => `${p.number}. ${p.title}`)
      .join(", ")}. Drawn cartoon characters, arrows, warm cream paper background.`,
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
    error: "La génération de l'affiche pédagogique est temporairement indisponible.",
  };
}
