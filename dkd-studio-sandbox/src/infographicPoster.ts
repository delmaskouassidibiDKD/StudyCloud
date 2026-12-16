import puppeteer from "@cloudflare/puppeteer";
import type { Env } from "./types";
import { generateWorkspaceImageBase64 } from "./imageGen";

export interface CourseImageInput {
  base64: string;
  mimeType?: string;
  name?: string;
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
    illustrationPrompt: string;
  }>;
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

function stripPdfNoise(raw: string): string {
  return String(raw || "")
    .replace(/\[-{2,}\s*Page\s*\d+\s*\/\s*\d+\s*-{2,}\]/gi, "\n")
    .replace(/\bPage\s+\d+\s*(?:\/|sur)\s*\d+\b/gi, " ")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Échantillonne intelligemment début + milieu + fin d'un long cours pour que
 * l'infographie couvre l'intégralité du document (pas uniquement les 3 premières pages).
 */
function sampleFullCourseText(rawText: string, maxChars = 26_000): string {
  const clean = stripPdfNoise(rawText);
  if (clean.length <= maxChars) return clean;
  const headSize = Math.floor(maxChars * 0.42);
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

/**
 * Analyse les images/schémas extraits du cours via Cloudflare Workers AI Vision
 * afin d'intégrer leurs schémas, tableaux et légendes dans la réflexion pédagogique.
 */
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
      } catch {
        // Non-bloquant si une image ne passe pas en vision
      }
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
 * Étape 1 : Réflexion pédagogique approfondie sur TOUT le cours + images.
 * Extrait l'essentiel véritablement utile à apprendre (définitions, mécanismes,
 * normes, formules, exemples concrets, comparatifs, pièges d'examen).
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
  const sampledCourse = sampleFullCourseText(params.courseText, 25_000);

  const systemPrompt = `Tu es un Professeur Agrégé, Pédagogue d'Élite et Directeur Artistique d'affiches éducatives (style DK Eyewitness / Kurzgesagt / manuels de référence).
Ta mission : analyser en profondeur TOUT le contenu du cours (début, milieu, fin, ainsi que les images/schémas du cours) pour en extraire L'ESSENTIEL VÉRITABLE — ce que l'élève DOIT absolument comprendre, visualiser et retenir pour maîtriser le sujet et réussir son examen.

RÈGLES ABSOLUES :
1. ZÉRO banalité, ZÉRO blabla vague, ZÉRO référence à des numéros de page ou à des noms de fichier technique (jamais "DOC-2025...", jamais "Page 1/49").
2. Chaque pilier doit réellement ENSEIGNER : définitions rigoureuses, classifications exactes, règles/normes/valeurs réelles du cours, mécanismes cause→effet, formules exactes et exemples concrets tirés du cours.
3. Rédige TOUT le contenu pédagogique dans un français impeccable, clair, structuré et facile à retenir.
4. Les champs "heroIllustrationPrompt" et "illustrationPrompt" sont en ANGLAIS et décrivent une scène illustrée concrète avec des petits personnages dessinés sympathiques (friendly little drawn characters / bonhommes: students, engineers, technicians, scientists) et de vrais objets/schémas visuels du sujet sur un fond clair doux — MAIS AVEC STRICTEMENT ZÉRO TEXTE, ZÉRO LETTRE ET ZÉRO CHIFFRE dans les dessins ("STRICTLY NO TEXT, NO LETTERS, NO WORDS, NO NUMBERS").
5. Retourne UNIQUEMENT un objet JSON valide, sans texte avant ni après.`;

  const userPrompt = `Conçois le plan pédagogique complet d'une GRANDE AFFICHE D'INFOGRAPHIE ÉDUCATIVE qui enseigne vraiment tout ce cours en profondeur.

Structure JSON EXACTE attendue :
{
  "title": "Vrai titre clair et précis du cours en français (4 à 10 mots, JAMAIS un nom de fichier)",
  "subject": "Matière / Discipline (ex: Électrotechnique, Biologie, Physique, Droit, Histoire...)",
  "subtitle": "En 1 à 2 phrases limpides : le but global du cours et l'enjeu concret à comprendre",
  "coreTakeaway": "L'IDÉE MAÎTRESSE du cours expliquée simplement en 2-3 phrases riches pour tout comprendre immédiatement",
  "heroIllustrationPrompt": "Vibrant flat editorial book illustration (STRICTLY NO TEXT, NO LETTERS, NO NUMBERS) showing friendly little drawn characters demonstrating the core theme of this course with concrete visual objects on a soft warm cream background",
  "keyMetrics": [
    { "value": "Valeur / Norme / Loi / Principe clé court (max 18 car.)", "label": "Explication concrète et utile (max 70 car.)" }
  ],
  "flowSteps": [
    { "step": "1", "title": "Étape logique clé (2-4 mots)", "caption": "Rôle ou résultat essentiel (4-8 mots)" }
  ],
  "pillars": [
    {
      "number": 1,
      "badge": "Partie / Thème 1",
      "title": "Titre pédagogique clair de cette grande notion",
      "essentialIdea": "Ce qu'il faut absolument comprendre sur cette partie en 1 à 2 phrases très claires",
      "keyPoints": [
        "Connaissance précise #1 (terme exact, définition, règle ou mécanisme tiré du cours)",
        "Connaissance précise #2 (classification, valeur, condition ou propriété réelle)",
        "Connaissance précise #3 (fonctionnement, protection, application ou conséquence)"
      ],
      "formulaOrRule": "Formule exacte, norme ou règle clé à retenir (laisser vide si non pertinent)",
      "concreteExample": "Exemple concret ou cas pratique réel qui fait comprendre instantanément",
      "illustrationPrompt": "Clean flat editorial vector illustration (STRICTLY NO TEXT, NO LETTERS, NO NUMBERS) showing cute little drawn characters and an accurate visual scene/diagram of this exact concept on a clean soft pastel background"
    }
  ],
  "comparison": {
    "title": "Tableau comparatif / Distinction essentielle du cours (ou null si sans objet)",
    "headers": ["Critère", "Catégorie / Type 1", "Catégorie / Type 2"],
    "rows": [["...", "...", "..."], ["...", "...", "..."], ["...", "...", "..."]]
  },
  "examTips": [
    { "kind": "memo", "title": "Astuce Mémo", "text": "Repère concret pour retenir facilement le cours" },
    { "kind": "trap", "title": "Piège d'examen", "text": "Erreur fréquente à éviter absolument et pourquoi" }
  ],
  "finalSynthesis": "Phrase de synthèse finale mémorable qui relie tous les piliers du cours"
}

EXIGENCES DE RICHESSE :
- Exactement 4 keyMetrics (vraies valeurs, normes, lois ou concepts chiffrés du cours).
- 4 à 5 flowSteps formant une chaîne logique claire du début à la fin du cours.
- Exactement 6 pillars couvrant TOUT le cours (début, milieu, fin et tous les fichiers) avec 3 à 4 keyPoints riches par pilier.
- 1 tableau comparison pertinent (3 à 4 lignes) dès que le cours distingue plusieurs types, catégories, méthodes ou modes.
- 2 à 3 examTips (au moins 1 "memo" et 1 "trap").
${cleanSubject ? `\nSUJET / ANGLE DEMANDÉ PAR L'ÉTUDIANT : ${cleanSubject}` : ""}
${params.visionNotes ? `\nSCHÉMAS ET IMAGES EXTRAITS DU COURS :\n${params.visionNotes}` : ""}
${sampledCourse ? `\nCONTENU COMPLET DU COURS :\n${sampledCourse}` : `\nAucun fichier joint — rédige une synthèse pédagogique de niveau universitaire / lycée irréprochable sur le sujet demandé : « ${cleanSubject || "le sujet demandé"} ».`}`;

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
            max_tokens: 2600,
            temperature: 0.3,
          }),
          32_000,
          `blueprint-${model}`
        );
        const raw = String(res?.response || res?.choices?.[0]?.message?.content || "").trim();
        const obj = parseJsonObjectLoose(raw);
        if (obj && Array.isArray(obj.pillars) && obj.pillars.length >= 2) {
          parsed = obj;
          break;
        }
      } catch {
        // Essayer le modèle suivant
      }
    }
  }

  // Normalisation stricte et sûre
  const fallbackTitle = cleanSubject || "Synthèse visuelle du cours";
  const title = String(parsed?.title || fallbackTitle).trim().slice(0, 110);
  const subject = String(parsed?.subject || "Cours & Synthèse").trim().slice(0, 48);
  const subtitle = String(
    parsed?.subtitle ||
      `Vue globale pédagogique et structurée pour comprendre et maîtriser l'essentiel de « ${title} ».`
  )
    .trim()
    .slice(0, 240);
  const coreTakeaway = String(
    parsed?.coreTakeaway ||
      "Cette affiche rassemble les principes fondamentaux, les mécanismes clés, les exemples concrets et les points de vigilance indispensables à la réussite."
  )
    .trim()
    .slice(0, 380);

  const rawMetrics = Array.isArray(parsed?.keyMetrics) ? parsed.keyMetrics : [];
  const keyMetrics = rawMetrics
    .slice(0, 4)
    .map((m: any) => ({
      value: String(m?.value || "").trim().slice(0, 34),
      label: String(m?.label || "").trim().slice(0, 95),
    }))
    .filter((m: any) => m.value && m.label);

  const rawFlow = Array.isArray(parsed?.flowSteps) ? parsed.flowSteps : [];
  const flowSteps = rawFlow
    .slice(0, 5)
    .map((f: any, idx: number) => ({
      step: String(f?.step || idx + 1).trim().slice(0, 4),
      title: String(f?.title || `Étape ${idx + 1}`).trim().slice(0, 46),
      caption: String(f?.caption || "").trim().slice(0, 80),
    }))
    .filter((f: any) => f.title);

  const rawPillars = Array.isArray(parsed?.pillars) ? parsed.pillars : [];
  const pillars = rawPillars.slice(0, 6).map((p: any, idx: number) => ({
    number: idx + 1,
    badge: String(p?.badge || `Pilier ${idx + 1}`).trim().slice(0, 36),
    title: String(p?.title || `Notion clé ${idx + 1}`).trim().slice(0, 88),
    essentialIdea: String(p?.essentialIdea || p?.summary || "").trim().slice(0, 240),
    keyPoints: (Array.isArray(p?.keyPoints) ? p.keyPoints : [])
      .map((pt: any) => String(pt || "").trim().slice(0, 190))
      .filter(Boolean)
      .slice(0, 4),
    formulaOrRule: String(p?.formulaOrRule || p?.formula || "").trim().slice(0, 130) || undefined,
    concreteExample: String(p?.concreteExample || p?.example || "").trim().slice(0, 170) || undefined,
    illustrationPrompt:
      String(p?.illustrationPrompt || "").trim() ||
      `Clean flat editorial educational illustration depicting "${String(p?.title || title)}" with friendly little drawn characters and clear visual objects, soft pastel background, STRICTLY NO TEXT, NO LETTERS, NO NUMBERS`,
  }));

  // Sécurité : si aucun pilier n'a pu être parsé (cas exceptionnel), découper proprement le texte nettoyé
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
        essentialIdea: (lines[1] || seg).slice(0, 210),
        keyPoints: lines.slice(1, 4).map((l) => l.slice(0, 170)),
        illustrationPrompt: `Clean flat educational book illustration for "${title}" section ${idx + 1}, friendly little drawn characters, warm pastel background, STRICTLY NO TEXT, NO LETTERS, NO NUMBERS`,
      });
    });
  }

  const comparison =
    parsed?.comparison &&
    typeof parsed.comparison === "object" &&
    Array.isArray(parsed.comparison.headers) &&
    parsed.comparison.headers.length >= 2 &&
    Array.isArray(parsed.comparison.rows) &&
    parsed.comparison.rows.length >= 1
      ? {
          title: String(parsed.comparison.title || "Tableau comparatif clé").trim().slice(0, 90),
          headers: parsed.comparison.headers.slice(0, 4).map((h: any) => String(h || "").trim().slice(0, 42)),
          rows: parsed.comparison.rows
            .slice(0, 5)
            .map((r: any) =>
              Array.isArray(r) ? r.slice(0, 4).map((cell: any) => String(cell || "").trim().slice(0, 95)) : []
            )
            .filter((r: string[]) => r.length >= 2),
        }
      : null;

  const rawTips = Array.isArray(parsed?.examTips) ? parsed.examTips : [];
  const examTips = rawTips
    .slice(0, 3)
    .map((t: any, idx: number) => ({
      kind: (String(t?.kind || "").toLowerCase() === "trap" || idx === 1 ? "trap" : "memo") as "memo" | "trap",
      title: String(t?.title || (idx === 1 ? "Piège d'examen" : "Astuce Mémo")).trim().slice(0, 46),
      text: String(t?.text || "").trim().slice(0, 185),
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
    comparison,
    examTips,
    finalSynthesis: String(
      parsed?.finalSynthesis ||
        `En reliant ces ${pillars.length} piliers essentiels, vous disposez d'une vision complète et opérationnelle de « ${title} ».`
    )
      .trim()
      .slice(0, 260),
  };
}

/**
 * Étape 2 : Génère en parallèle des illustrations sur-mesure SANS AUCUN TEXTE
 * (zéro lettre déformée !) : 1 grande scène héroïque + 1 dessin par pilier.
 */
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
    "illustration"
  )
    .then(toDataUrl)
    .catch(() => "");

  const pillarJobs = blueprint.pillars.slice(0, 6).map((p, idx) =>
    generateWorkspaceImageBase64(
      env,
      `${p.illustrationPrompt}. ${noTextGuard}`,
      { width: 512, height: 512 },
      "illustration"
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
 * Étape 3 : Compose UNE VRAIE GRANDE AFFICHE ÉDITORIALE IMPRIMÉE (1600px de large)
 * aux couleurs lumineuses, flèches vectorielles SVG, dessins personnalisés et
 * typographie française parfaitement lisible.
 */
function buildPosterHtml(
  bp: PosterBlueprint,
  heroDataUrl: string,
  pillarDataUrls: Record<number, string>
): string {
  const PALETTE = [
    { accent: "#EA580C", soft: "#FFF7ED", border: "#FDBA74", badgeBg: "#EA580C" }, // Orange
    { accent: "#0284C7", soft: "#F0F9FF", border: "#7DD3FC", badgeBg: "#0284C7" }, // Bleu ciel
    { accent: "#059669", soft: "#ECFDF5", border: "#6EE7B7", badgeBg: "#059669" }, // Émeraude
    { accent: "#7C3AED", soft: "#F5F3FF", border: "#C4B5FD", badgeBg: "#7C3AED" }, // Violet
    { accent: "#DB2777", soft: "#FDF2F8", border: "#F9A8D4", badgeBg: "#DB2777" }, // Rose
    { accent: "#D97706", soft: "#FFFBEB", border: "#FCD34D", badgeBg: "#D97706" }, // Ambre
  ];

  const metricsHtml =
    bp.keyMetrics.length > 0
      ? `<section class="metrics-strip">
          ${bp.keyMetrics
            .map((m, i) => {
              const p = PALETTE[i % PALETTE.length];
              return `<div class="metric-card" style="border-top: 6px solid ${p.accent}; background: ${p.soft}; border-color: ${p.border};">
                <div class="metric-value" style="color: ${p.accent};">${escapeHtml(m.value)}</div>
                <div class="metric-label">${escapeHtml(m.label)}</div>
              </div>`;
            })
            .join("")}
        </section>`
      : "";

  const flowHtml =
    bp.flowSteps.length >= 2
      ? `<section class="flow-section">
          <div class="section-kicker">
            <span class="kicker-dot"></span>
            LOGIQUE D'ENSEMBLE DU COURS — DU PRINCIPE À LA MAÎTRISE
          </div>
          <div class="flow-track">
            ${bp.flowSteps
              .map((st, idx) => {
                const p = PALETTE[idx % PALETTE.length];
                const arrow =
                  idx < bp.flowSteps.length - 1
                    ? `<div class="flow-arrow" aria-hidden="true">
                        <svg width="46" height="28" viewBox="0 0 46 28" fill="none">
                          <path d="M2 14 H36" stroke="${p.accent}" stroke-width="4" stroke-linecap="round"/>
                          <path d="M28 5 L40 14 L28 23" stroke="${p.accent}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
                        </svg>
                      </div>`
                    : "";
                return `<div class="flow-node" style="border-color: ${p.border}; background: #FFFFFF;">
                    <div class="flow-step-num" style="background: ${p.badgeBg};">${escapeHtml(st.step)}</div>
                    <div class="flow-step-title">${escapeHtml(st.title)}</div>
                    ${st.caption ? `<div class="flow-step-cap">${escapeHtml(st.caption)}</div>` : ""}
                  </div>${arrow}`;
              })
              .join("")}
          </div>
        </section>`
      : "";

  const pillarsHtml = bp.pillars
    .map((pillar, idx) => {
      const p = PALETTE[idx % PALETTE.length];
      const imgUrl = pillarDataUrls[idx] || "";
      const numStr = String(pillar.number).padStart(2, "0");
      return `<article class="pillar-card" style="border-color: ${p.border};">
        <div class="pillar-head" style="background: ${p.soft}; border-bottom: 2px solid ${p.border};">
          <div class="pillar-num" style="background: ${p.badgeBg};">${numStr}</div>
          <div class="pillar-head-text">
            <div class="pillar-badge" style="color: ${p.accent};">${escapeHtml(pillar.badge)}</div>
            <h2 class="pillar-title">${escapeHtml(pillar.title)}</h2>
          </div>
        </div>
        <div class="pillar-body">
          <div class="pillar-top-row">
            ${
              imgUrl
                ? `<div class="pillar-illus-frame" style="border-color: ${p.border}; background: ${p.soft};">
                    <img src="${imgUrl}" alt="" />
                  </div>`
                : ""
            }
            <div class="pillar-summary-col">
              <div class="essential-box" style="border-left: 5px solid ${p.accent}; background: ${p.soft};">
                <div class="essential-tag" style="color: ${p.accent};">À COMPRENDRE</div>
                <p class="essential-text">${escapeHtml(pillar.essentialIdea)}</p>
              </div>
              ${
                pillar.formulaOrRule
                  ? `<div class="formula-box">
                      <span class="formula-tag">RÈGLE / FORMULE CLÉ</span>
                      <div class="formula-val">${escapeHtml(pillar.formulaOrRule)}</div>
                    </div>`
                  : ""
              }
            </div>
          </div>

          ${
            pillar.keyPoints.length > 0
              ? `<ul class="points-list">
                  ${pillar.keyPoints
                    .map(
                      (pt) => `<li>
                        <span class="pt-bullet" style="background: ${p.accent};"></span>
                        <span>${escapeHtml(pt)}</span>
                      </li>`
                    )
                    .join("")}
                </ul>`
              : ""
          }

          ${
            pillar.concreteExample
              ? `<div class="example-box">
                  <span class="example-pill" style="background: ${p.badgeBg};">EXEMPLE CONCRET</span>
                  <span class="example-text">${escapeHtml(pillar.concreteExample)}</span>
                </div>`
              : ""
          }
        </div>
      </article>`;
    })
    .join("");

  const comparisonHtml =
    bp.comparison && bp.comparison.rows.length > 0
      ? `<section class="comparison-section">
          <div class="section-kicker">
            <span class="kicker-dot" style="background:#0284C7;"></span>
            ${escapeHtml(bp.comparison.title.toUpperCase())}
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
      ? `<section class="tips-grid">
          ${bp.examTips
            .map((tip) => {
              const isTrap = tip.kind === "trap";
              return `<div class="tip-card ${isTrap ? "tip-trap" : "tip-memo"}">
                <div class="tip-badge">${isTrap ? "PIÈGE D'EXAMEN À ÉVITER" : "ASTUCE MÉMO"}</div>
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
    background-image: radial-gradient(#E7DEC8 1.3px, transparent 1.3px);
    background-size: 26px 26px;
    font-family: system-ui, -apple-system, 'Liberation Sans', 'DejaVu Sans', 'Noto Sans', Arial, sans-serif;
    color: #18181B;
    padding: 44px;
    -webkit-font-smoothing: antialiased;
  }
  .poster-frame {
    background: #FFFFFF;
    border-radius: 34px;
    border: 3px solid #E5D9C3;
    box-shadow: 0 22px 60px rgba(24, 24, 27, 0.10);
    overflow: hidden;
  }

  /* HERO BANNER */
  .hero {
    background: linear-gradient(135deg, #0F172A 0%, #1E293B 58%, #312E81 100%);
    color: #FFFFFF;
    padding: 48px 52px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 42px;
    position: relative;
  }
  .hero-left { flex: 1; min-width: 0; }
  .hero-top-tags {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-bottom: 18px;
  }
  .tag-subject {
    background: #F97316;
    color: #FFFFFF;
    font-size: 16px;
    font-weight: 800;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    padding: 8px 18px;
    border-radius: 999px;
  }
  .tag-kind {
    background: rgba(255,255,255,0.14);
    border: 1.5px solid rgba(255,255,255,0.28);
    color: #FDE68A;
    font-size: 15px;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    padding: 7px 16px;
    border-radius: 999px;
  }
  .hero-title {
    font-size: 52px;
    line-height: 1.12;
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
    background: rgba(255, 255, 255, 0.10);
    border: 2px solid rgba(251, 191, 36, 0.55);
    border-left: 8px solid #F59E0B;
    border-radius: 18px;
    padding: 18px 22px;
  }
  .core-takeaway-label {
    font-size: 14px;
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
    width: 460px;
    height: 310px;
    border-radius: 26px;
    overflow: hidden;
    border: 4px solid rgba(255,255,255,0.25);
    box-shadow: 0 18px 40px rgba(0,0,0,0.35);
    flex-shrink: 0;
    background: #FFFBF2;
  }
  .hero-visual img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .poster-content {
    padding: 40px 44px 44px;
    display: flex;
    flex-direction: column;
    gap: 34px;
  }

  /* METRICS */
  .metrics-strip {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 20px;
  }
  .metric-card {
    border: 2px solid #E4E4E7;
    border-radius: 20px;
    padding: 20px 22px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .metric-value {
    font-size: 28px;
    font-weight: 900;
    line-height: 1.15;
  }
  .metric-label {
    font-size: 16px;
    line-height: 1.38;
    color: #3F3F46;
    font-weight: 600;
  }

  /* FLOW CHAIN */
  .section-kicker {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 16px;
    font-weight: 900;
    letter-spacing: 0.08em;
    color: #0F172A;
    margin-bottom: 18px;
  }
  .kicker-dot {
    width: 13px;
    height: 13px;
    border-radius: 4px;
    background: #EA580C;
    display: inline-block;
  }
  .flow-section {
    background: #FAF8F3;
    border: 2px solid #E7DEC8;
    border-radius: 24px;
    padding: 24px 28px;
  }
  .flow-track {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }
  .flow-node {
    flex: 1;
    border: 2.5px solid #CBD5E1;
    border-radius: 18px;
    padding: 16px 16px 18px;
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 8px;
    min-height: 128px;
    justify-content: center;
  }
  .flow-step-num {
    width: 36px;
    height: 36px;
    border-radius: 999px;
    color: #FFFFFF;
    font-size: 18px;
    font-weight: 900;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .flow-step-title {
    font-size: 17px;
    font-weight: 800;
    color: #0F172A;
    line-height: 1.25;
  }
  .flow-step-cap {
    font-size: 14px;
    color: #52525B;
    line-height: 1.3;
    font-weight: 500;
  }
  .flow-arrow { flex-shrink: 0; display: flex; align-items: center; }

  /* PILLARS GRID (2 LARGE COLUMNS) */
  .pillars-grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 28px;
  }
  .pillar-card {
    background: #FFFFFF;
    border: 2.5px solid #E4E4E7;
    border-radius: 26px;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    box-shadow: 0 8px 24px rgba(15, 23, 42, 0.05);
  }
  .pillar-head {
    padding: 20px 24px;
    display: flex;
    align-items: center;
    gap: 18px;
  }
  .pillar-num {
    width: 54px;
    height: 54px;
    border-radius: 16px;
    color: #FFFFFF;
    font-size: 24px;
    font-weight: 900;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }
  .pillar-badge {
    font-size: 13px;
    font-weight: 800;
    letter-spacing: 0.09em;
    text-transform: uppercase;
    margin-bottom: 3px;
  }
  .pillar-title {
    font-size: 24px;
    line-height: 1.2;
    font-weight: 900;
    color: #0F172A;
  }
  .pillar-body {
    padding: 22px 24px 24px;
    display: flex;
    flex-direction: column;
    gap: 18px;
    flex: 1;
  }
  .pillar-top-row {
    display: flex;
    gap: 18px;
    align-items: stretch;
  }
  .pillar-illus-frame {
    width: 196px;
    height: 196px;
    border-radius: 20px;
    border: 2px solid #E4E4E7;
    overflow: hidden;
    flex-shrink: 0;
  }
  .pillar-illus-frame img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
  .pillar-summary-col {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 12px;
    justify-content: center;
  }
  .essential-box {
    border-radius: 14px;
    padding: 14px 16px;
  }
  .essential-tag {
    font-size: 12px;
    font-weight: 900;
    letter-spacing: 0.09em;
    margin-bottom: 5px;
  }
  .essential-text {
    font-size: 17px;
    line-height: 1.42;
    color: #18181B;
    font-weight: 600;
  }
  .formula-box {
    background: #0F172A;
    color: #F8FAFC;
    border-radius: 14px;
    padding: 12px 16px;
  }
  .formula-tag {
    display: block;
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0.09em;
    color: #FBBF24;
    margin-bottom: 4px;
  }
  .formula-val {
    font-size: 17px;
    font-weight: 800;
    color: #FFFFFF;
    line-height: 1.35;
  }
  .points-list {
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 11px;
  }
  .points-list li {
    display: flex;
    align-items: flex-start;
    gap: 12px;
    font-size: 17px;
    line-height: 1.44;
    color: #27272A;
    font-weight: 500;
  }
  .pt-bullet {
    width: 10px;
    height: 10px;
    border-radius: 999px;
    margin-top: 8px;
    flex-shrink: 0;
  }
  .example-box {
    margin-top: auto;
    background: #F8FAFC;
    border: 1.5px dashed #CBD5E1;
    border-radius: 14px;
    padding: 12px 15px;
    display: flex;
    align-items: flex-start;
    gap: 10px;
  }
  .example-pill {
    color: #FFFFFF;
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0.06em;
    padding: 4px 10px;
    border-radius: 8px;
    flex-shrink: 0;
    margin-top: 2px;
  }
  .example-text {
    font-size: 16px;
    line-height: 1.4;
    color: #334155;
    font-weight: 500;
  }

  /* COMPARISON TABLE */
  .comparison-section {
    background: #F8FAFC;
    border: 2px solid #CBD5E1;
    border-radius: 24px;
    padding: 26px 28px;
  }
  .comp-table {
    width: 100%;
    border-collapse: separate;
    border-spacing: 0;
    border-radius: 16px;
    overflow: hidden;
    border: 1.5px solid #CBD5E1;
    background: #FFFFFF;
  }
  .comp-table th {
    background: #0F172A;
    color: #FFFFFF;
    text-align: left;
    padding: 15px 18px;
    font-size: 17px;
    font-weight: 800;
  }
  .comp-table td {
    padding: 14px 18px;
    font-size: 16px;
    line-height: 1.4;
    border-top: 1.5px solid #E2E8F0;
    color: #27272A;
    font-weight: 500;
  }
  .comp-table tr:nth-child(even) td { background: #F8FAFC; }
  .comp-first { font-weight: 800 !important; color: #0F172A !important; background: #FFF7ED !important; }

  /* EXAM TIPS */
  .tips-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(360px, 1fr));
    gap: 22px;
  }
  .tip-card {
    border-radius: 22px;
    padding: 22px 26px;
    border: 2.5px solid;
  }
  .tip-memo {
    background: #ECFDF5;
    border-color: #6EE7B7;
  }
  .tip-trap {
    background: #FFF1F2;
    border-color: #FDA4AF;
  }
  .tip-badge {
    font-size: 13px;
    font-weight: 900;
    letter-spacing: 0.08em;
    margin-bottom: 6px;
  }
  .tip-memo .tip-badge { color: #047857; }
  .tip-trap .tip-badge { color: #BE123C; }
  .tip-title {
    font-size: 21px;
    font-weight: 900;
    color: #0F172A;
    margin-bottom: 6px;
  }
  .tip-text {
    font-size: 17px;
    line-height: 1.44;
    color: #27272A;
    font-weight: 500;
  }

  /* FOOTER SYNTHESIS */
  .poster-footer {
    background: linear-gradient(90deg, #EA580C 0%, #D97706 100%);
    color: #FFFFFF;
    padding: 28px 44px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 28px;
  }
  .footer-label {
    font-size: 13px;
    font-weight: 900;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: #FEF3C7;
    margin-bottom: 4px;
  }
  .footer-text {
    font-size: 20px;
    line-height: 1.38;
    font-weight: 700;
    color: #FFFFFF;
  }
  .footer-brand {
    flex-shrink: 0;
    background: rgba(15, 23, 42, 0.28);
    border: 1.5px solid rgba(255,255,255,0.3);
    border-radius: 14px;
    padding: 10px 18px;
    font-size: 15px;
    font-weight: 800;
    letter-spacing: 0.05em;
  }
</style>
</head>
<body>
  <div class="poster-frame">
    <header class="hero">
      <div class="hero-left">
        <div class="hero-top-tags">
          <span class="tag-subject">${escapeHtml(bp.subject)}</span>
          <span class="tag-kind">Affiche Pédagogique Complète</span>
        </div>
        <h1 class="hero-title">${escapeHtml(bp.title)}</h1>
        <p class="hero-subtitle">${escapeHtml(bp.subtitle)}</p>
        <div class="core-takeaway">
          <div class="core-takeaway-label">L'ESSENTIEL À RETENIR D'UN SEUL COUP D'ŒIL</div>
          <p class="core-takeaway-text">${escapeHtml(bp.coreTakeaway)}</p>
        </div>
      </div>
      ${
        heroDataUrl
          ? `<div class="hero-visual"><img src="${heroDataUrl}" alt="" /></div>`
          : ""
      }
    </header>

    <main class="poster-content">
      ${metricsHtml}
      ${flowHtml}
      <section>
        <div class="section-kicker">
          <span class="kicker-dot"></span>
          LES NOTIONS FONDAMENTALES À MAÎTRISER EN DÉTAIL
        </div>
        <div class="pillars-grid">
          ${pillarsHtml}
        </div>
      </section>
      ${comparisonHtml}
      ${tipsHtml}
    </main>

    <footer class="poster-footer">
      <div>
        <div class="footer-label">SYNTHÈSE FINALE</div>
        <div class="footer-text">${escapeHtml(bp.finalSynthesis)}</div>
      </div>
      <div class="footer-brand">StudyCloud HD</div>
    </footer>
  </div>
</body>
</html>`;
}

/**
 * Étape 4 : Capture en UNE VRAIE GRANDE IMAGE PNG ULTRA-HD (2000 px de large,
 * texte vectoriel net à 100 %, illustrations dessinées intégrées) via Cloudflare Browser Rendering.
 */
async function renderPosterHtmlToPng(env: Env, html: string): Promise<Uint8Array | null> {
  if (!env.BROWSER) return null;
  let browser: any = null;
  try {
    browser = await runWithTimeout(puppeteer.launch(env.BROWSER), 18_000, "poster-browser-launch");
    const page = await browser.newPage();
    await page.setViewport({ width: 1600, height: 2200, deviceScaleFactor: 1.25 });
    await runWithTimeout(page.setContent(html, { waitUntil: "load" }), 14_000, "poster-set-content");
    const shot: any = await runWithTimeout(
      page.screenshot({ type: "png", fullPage: true }),
      18_000,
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
  }
): Promise<{
  ok: boolean;
  bytes?: Uint8Array;
  ext: "png" | "jpg" | "webp";
  title: string;
  modelUsed: string;
  error?: string;
}> {
  // 1. Vision sur les schémas/images du cours (si fournis)
  const visionNotes = await analyzeCourseImagesWithVision(env, params.courseImages || []);

  // 2. Réflexion pédagogique approfondie sur TOUT le cours + images
  const blueprint = await buildDeepPedagogicalBlueprint(env, {
    subject: params.subject,
    courseText: params.courseText,
    visionNotes,
  });

  // 3. Illustrations personnalisées SANS TEXTE (zéro faute d'orthographe !) en parallèle
  const { heroDataUrl, pillarDataUrls } = await generatePosterIllustrations(env, blueprint);

  // 4. Composition de la grande affiche Ultra-HD (2000px wide PNG) via Cloudflare Browser Rendering
  const html = buildPosterHtml(blueprint, heroDataUrl, pillarDataUrls);
  const pngBytes = await renderPosterHtmlToPng(env, html);
  if (pngBytes && pngBytes.byteLength > 2000) {
    return {
      ok: true,
      bytes: pngBytes,
      ext: "png",
      title: blueprint.title,
      modelUsed: "studycloud-poster-hd (llama-3.3 + flux/lucid + browser-hd)",
    };
  }

  // Repli de sécurité si Browser Rendering est momentanément indisponible : affiche directe Lucid Origin / FLUX.2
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
