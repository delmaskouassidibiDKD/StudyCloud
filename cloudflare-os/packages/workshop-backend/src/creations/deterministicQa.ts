/**
 * ============================================================================
 * STUDYCLOUD - AUDITEUR QUALITÉ DÉTERMINISTE & NORMALISATEUR (0 JETON IA, <5ms)
 * ============================================================================
 * Phase 2 — Architecture Cloud Entreprise :
 *   1. Assainit toutes les chaînes (répare les corruptions LaTeX \f/\b/\t/\r,
 *      équilibre les accolades KaTeX, supprime les fuites <think> / méta-texte).
 *   2. Garanti un barème mathématiquement EXACT sur 20 points :
 *        - devoir-complet   : Ex1 (8 pts) + Ex2 QCM (6 pts) + Ex3 V/F (6 pts) = 20 pts
 *        - exercices-ecrits : 8 questions × 2,5 pts = 20 pts (ou rééquilibrage exact à 20)
 *   3. Diversifie de manière déterministe (sans altérer la vérité) la position des
 *      bonnes réponses QCM (0, 1, 2, 3) si le modèle a trop biaisé un seul index.
 *   4. Détecte les fuites de discipline (ex: AOP/Millman/Bode sur un cours de Droit),
 *      les sommaires creux ("Chapitre 1", "Grand I") et les sections pauvres.
 *   5. Retourne des cibles de réparation CHIRURGICALE (`repairTargets`) par section
 *      pour ne régénérer QUE la partie défectueuse au lieu de 100 % du livrable !
 * ============================================================================
 */

import type { CreationType } from "./types.js";

export interface QaDefect {
  code: string;
  section: string;
  severity: "critical" | "warning";
  message: string;
}

export interface DeterministicQaReport {
  passed: boolean;
  score: number;
  itemCount: number;
  totalPoints?: number;
  defects: QaDefect[];
  repairTargets: string[];
  latexFixesApplied: number;
}

// Expressions caractéristiques d'une hallucination d'électronique sur un document non scientifique
const ELECTRONICS_LEAK_REGEX =
  /\b(?:amplificateur\s+op[eé]rationnel|th[eé]or[eè]me\s+de\s+millman|diagramme\s+de\s+bode|filtre\s+passe-?(?:bas|haut|bande)|filtres?\s+actifs?\s+du\s+second\s+ordre|sallen-?key|fonction\s+de\s+transfert\s+h\s*\(\s*j|facteur\s+de\s+qualit[eé]\s+q_?0|imp[eé]dance\s+complexe\s+z_?c)\b/i;

const TOC_PLACEHOLDER_REGEX =
  /^(?:chapitre\s+[0-9ivxlcdm]+|grand\s+[0-9ivxlcdm]+|partie\s+[0-9ivxlcdm]+|section\s+\d+|introduction(?:\s+g[eé]n[eé]rale)?|g[eé]n[eé]ralit[eé]s|conclusion(?:\s+g[eé]n[eé]rale)?|sommaire|plan\s+du\s+cours|axe\s+\d+)\s*:?\s*$/i;

const PLACEHOLDER_OPTION_REGEX =
  /^(?:option|choix|proposition|r[eé]ponse)\s*([a-d]|[1-4])\.?$/i;

const RELATIVE_OPTION_REF_REGEX =
  /\b(?:toutes?\s+les\s+r[eé]ponses|aucune\s+(?:des\s+)?r[eé]ponses?|ci-dessus|pr[eé]c[eé]dentes?|[a-d]\s+et\s+[a-d]|les\s+deux|tous\s+les\s+choix|les\s+propositions\s+[a-d])\b/i;

// Détection zéro-jeton des fuites de prompts, d'instructions internes ou de gabarits factices
const PROMPT_OR_TEMPLATE_LEAK_REGEXES: RegExp[] = [
  /\b(?:r[èe]gle\s+format|protocole\s+(?:commun|de\s+sortie)|consigne\s+(?:commune|sp[eé]cifique|de\s+l['’][eé]tudiant)|creation_data|submit_creation_module|unicit[eé]\s+cr[eé]ation)\b/i,
  /\b(?:extrais\s+l['’]ensemble\s+des\s+piliers|con[çc]ois\s+(?:un|une|le\s+support\s+interactif)|pr[eé]pare\s+une\s+[eé]preuve\s+de\s+questionnaire|langue\s+obligatoire\s*:|r[eé]dige\s+directement\s+un\s+contenu\s+p[eé]dagogique)\b/i,
  /\b(?:pilier\s+conceptuel\s*\d+|sous-concept,\s*m[eé]canisme\s+ou\s+m[eé]thode|mise\s+en\s+situation\s+compl[èe]te\s+issue\s+des\s+paliers|affirmation\s+scientifique\s+pr[eé]cise\s+issue\s+du\s+palier)\b/i,
  /\b(?:proposition\s+[a-d]\s+(?:exacte|erron[eé]e|divergente|non\s+conforme)|[eé]nonc[eé]\s+pr[eé]cis\s+(?:avec\s+formule|de\s+l['’]affirmation|de\s+la\s+question|et\s+complet\s+de\s+la\s+question))\b/i,
  /\b(?:en\s+latex|en\s+katex|avec\s+(?:des\s+)?formules?\s+katex|fractions?\s+verticales?\s*\\?dfrac|\[formule\s+fondamentale\s+adapt[eé]e)\b/i,
  /\b(?:direction\s+artistique\s*&\s*prompt|prompt\s+(?:g[eé]n[eé]rateur|de\s+g[eé]n[eé]ration)\s+d['’]image|dall-?e|midjourney)\b/i,
  /\b(?:the\s+user\s+wants\s+me\s+to|i\s+need\s+to\s+create|l['’][eé]tudiant\s+a\s+dit|le\s+syst[èe]me\s+me\s+demande|demandez\s+[àa]\s+l['’]ia\s+dans\s+le\s+chat)\b/i,
  /\b(?:augmentation\s+des\s+d[eé]gradations\s+thermiques|sans\s+influence\s+directe\s+sur\s+le\s+rendement\s+global\s+de\s+l['’]installation)\b/i,
  /^(?:sujet\s+principal|axe\s+\d+\s*:\s*notions\s+fondamentales|notions\s*&\s*principes|notion\s+fondamentale\s+1|d[eé]finitions?\s+et\s+principes\s+cl[eé]s|m[eé]thodes\s*&\s*protocoles|synth[èe]se\s*&\s*vigilance)$/i,
];

export function isLeakedPromptOrTemplateText(text: string): boolean {
  if (!text || typeof text !== "string") return false;
  const clean = text.trim();
  if (!clean) return false;
  return PROMPT_OR_TEMPLATE_LEAK_REGEXES.some((re) => re.test(clean));
}

export function detectPromptOrInstructionLeaks(data: any): string[] {
  const hits: string[] = [];
  const visit = (node: any, path: string) => {
    if (hits.length >= 8) return;
    if (typeof node === "string") {
      const s = node.trim();
      if (s.length >= 6 && isLeakedPromptOrTemplateText(s)) {
        hits.push(`${path}: "${s.slice(0, 90)}"`);
      }
      return;
    }
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) {
        visit(node[i], `${path}[${i}]`);
      }
      return;
    }
    if (node && typeof node === "object") {
      for (const [k, v] of Object.entries(node)) {
        // Ignorer les champs techniques internes non affichés
        if (k === "id" || k === "type" || k === "status" || k === "color") continue;
        visit(v, path ? `${path}.${k}` : k);
      }
    }
  };
  visit(data, "");
  return hits;
}

/**
 * Répare les corruptions classiques de caractères de contrôle JSON dans les formules LaTeX
 * (ex: \frac corrompu en \f + rac, \beta en \b + eta, \text en \t + ext, \right en \r + ight)
 * et équilibre les accolades non fermées dans les segments $...$ / $$...$$.
 */
export function sanitizeLatexAndString(raw: string): { value: string; fixes: number } {
  if (!raw || typeof raw !== "string") return { value: raw || "", fixes: 0 };
  let s = raw;
  let fixes = 0;

  // 1. Retirer toute fuite de balises de réflexion interne
  const beforeThink = s;
  s = s
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/<thought>[\s\S]*?<\/thought>/gi, "")
    .replace(/<reasoning>[\s\S]*?<\/reasoning>/gi, "");
  if (s !== beforeThink) fixes++;

  // 2. Réparer les caractères de contrôle issus d'un mauvais échappement LaTeX dans JSON
  const controlRepairs: Array<[RegExp, string]> = [
    [/\f(?=(?:rac|orall|lat|rown)\b)/g, "\\f"],
    [/\x08(?=(?:eta|oxed|inom|ig|ar|oldsymbol|egin|ot|ullet|ackslash)\b)/g, "\\b"],
    [/\t(?=(?:imes|heta|au|ext|extbf|extit|an|ilde|o\b|riangle|op)\b)/g, "\\t"],
    [/\r(?=(?:ho|ight|ightarrow|angle|m\b|sqrt)\b)/g, "\\r"],
  ];
  for (const [re, rep] of controlRepairs) {
    const next = s.replace(re, rep);
    if (next !== s) {
      fixes++;
      s = next;
    }
  }

  // 3. Normaliser \frac -> \dfrac dans les expressions mathématiques pour un rendu KaTeX propre
  //    et équilibrer les accolades dans chaque segment $...$ / $$...$$
  if (s.includes("$")) {
    const fixedMath = s.replace(/(\$\$[\s\S]+?\$\$|\$(?!\s)[^$\n]+?(?<!\s)\$)/g, (segment) => {
      const isDisplay = segment.startsWith("$$");
      const delim = isDisplay ? "$$" : "$";
      let inner = segment.slice(delim.length, -delim.length);
      let open = 0;
      let balanced = "";
      for (let i = 0; i < inner.length; i++) {
        const ch = inner[i];
        const prev = i > 0 ? inner[i - 1] : "";
        if (ch === "{" && prev !== "\\") {
          open++;
          balanced += ch;
        } else if (ch === "}" && prev !== "\\") {
          if (open > 0) {
            open--;
            balanced += ch;
          } else {
            fixes++; // supprime une accolade fermante orpheline
          }
        } else {
          balanced += ch;
        }
      }
      while (open > 0) {
        balanced += "}";
        open--;
        fixes++;
      }
      return `${delim}${balanced}${delim}`;
    });
    s = fixedMath;
  }

  // 4. Nettoyer les préambules méta anglais/français ou préfixes techniques accidentels en début de champ
  const metaClean = s
    .replace(/^(?:Here is the (?:JSON|requested|generated)[^:\n]*:\s*|The user wants[^.\n]*\.\s*)/i, "")
    .replace(/^(?:L['’][eé]tudiant\s+(?:a\s+dit|demande|souhaite)[^\n.]*[.:\n]\s*)/i, "")
    .replace(/^(?:Le\s+syst[èe]me\s+me\s+demande[^\n.]*[.:\n]\s*)/i, "")
    .replace(/^(?:Palier\s+[0-3]\s*[:–—-]\s*)/i, "");
  if (metaClean !== s) {
    fixes++;
    s = metaClean;
  }

  return { value: s.trim(), fixes };
}

/**
 * Parcourt récursivement toute la structure JSON d'une création pour assainir
 * toutes les chaînes de caractères et formules KaTeX (0 jeton IA).
 */
export function deepSanitizeCreationData<T>(input: T): { data: T; fixes: number } {
  let totalFixes = 0;

  const visit = (node: any): any => {
    if (typeof node === "string") {
      const res = sanitizeLatexAndString(node);
      totalFixes += res.fixes;
      return res.value;
    }
    if (Array.isArray(node)) {
      return node.map((item) => visit(item));
    }
    if (node && typeof node === "object") {
      const out: Record<string, any> = {};
      for (const [k, v] of Object.entries(node)) {
        out[k] = visit(v);
      }
      return out;
    }
    return node;
  };

  return { data: visit(input), fixes: totalFixes };
}

function stableHashInt(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Diversifie de façon 100 % déterministe et mathématiquement fidèle les positions des
 * bonnes réponses dans une liste de questions QCM lorsque le modèle place trop souvent
 * la bonne réponse au même index (ex: tout en A / index 0).
 */
export function diversifyQcmAnswerPositions(questions: any[]): void {
  if (!Array.isArray(questions) || questions.length < 3) return;

  const indexCounts = new Map<number, number>();
  for (const q of questions) {
    const idx = Number(q?.correctIndex ?? q?.correct_index ?? 0);
    indexCounts.set(idx, (indexCounts.get(idx) || 0) + 1);
  }
  const maxSame = Math.max(...Array.from(indexCounts.values()));
  // Si la distribution est déjà naturelle (aucun index > 55 % des questions), ne touche à rien
  if (maxSame <= Math.ceil(questions.length * 0.55) && indexCounts.size >= 2) {
    return;
  }

  for (let i = 0; i < questions.length; i++) {
    const q = questions[i];
    if (!q || !Array.isArray(q.options) || q.options.length < 3) continue;
    // Ne jamais mélanger si une option fait référence aux positions relatives ("A et B", "Toutes les réponses ci-dessus")
    if (q.options.some((opt: any) => RELATIVE_OPTION_REF_REGEX.test(String(opt || "")))) {
      continue;
    }

    const rawIdx = Number(q.correctIndex ?? q.correct_index ?? q.answerIndex ?? 0);
    const currentIdx = Number.isFinite(rawIdx) && rawIdx >= 0 && rawIdx < q.options.length ? rawIdx : 0;
    const seed = stableHashInt(`${q.question || q.texte || ""}|${i}`);
    const targetIdx = (seed + i) % q.options.length;
    if (targetIdx === currentIdx) continue;

    const opts = [...q.options];
    const tmp = opts[targetIdx];
    opts[targetIdx] = opts[currentIdx];
    opts[currentIdx] = tmp;
    q.options = opts;

    if ("correctIndex" in q) q.correctIndex = targetIdx;
    if ("correct_index" in q) q.correct_index = targetIdx;
    if ("answerIndex" in q) q.answerIndex = targetIdx;
    if ("correctAnswer" in q && typeof q.correctAnswer === "number") q.correctAnswer = targetIdx;
  }
}

/**
 * Distribue un total de points cible sur `count` questions avec une granularité propre de 0.5 pt.
 */
function buildExactPointsDistribution(count: number, targetTotal: number): number[] {
  if (count <= 0) return [];
  if (targetTotal === 8 && count === 3) return [3, 2.5, 2.5];
  if (targetTotal === 8 && count === 2) return [4, 4];
  if (targetTotal === 6 && count === 4) return [1.5, 1.5, 1.5, 1.5];
  if (targetTotal === 6 && count === 3) return [2, 2, 2];
  if (targetTotal === 20 && count === 8) return [2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5];

  // Distribution générale par pas de 0.5 pt
  const halfPointsTotal = Math.round(targetTotal * 2);
  const baseHalf = Math.floor(halfPointsTotal / count);
  let remainder = halfPointsTotal - baseHalf * count;
  const dist: number[] = [];
  for (let i = 0; i < count; i++) {
    const extra = remainder > 0 ? 1 : 0;
    if (remainder > 0) remainder--;
    dist.push((baseHalf + extra) / 2);
  }
  return dist;
}

/**
 * Normalise et rééquilibre mathématiquement le barème sur 20 points pour
 * `devoir-complet` (8 + 6 + 6 = 20) et `exercices-ecrits` (total = 20).
 */
export function normalizeAndRebalanceCreation(
  creationType: CreationType,
  rawData: any,
  fallbackTitle: string
): { data: any; totalPoints?: number; latexFixes: number } {
  const sanitized = deepSanitizeCreationData(rawData);
  let data: any = sanitized.data && typeof sanitized.data === "object" ? sanitized.data : {};

  if (creationType === "questionnaire" || creationType === "questionnaire-test") {
    if (Array.isArray(data.questions)) {
      data.questions = data.questions.slice(0, 12).map((q: any, idx: number) => {
        const opts = Array.isArray(q?.options)
          ? q.options.map((o: any) => String(o || "").trim()).filter(Boolean)
          : Array.isArray(q?.choices)
          ? q.choices.map((o: any) => String(o || "").trim()).filter(Boolean)
          : [];
        const rawIdx = Number(q?.correct_index ?? q?.correctIndex ?? q?.answerIndex ?? q?.correctAnswer ?? 0);
        const safeIdx = Number.isFinite(rawIdx) && rawIdx >= 0 && rawIdx < opts.length ? rawIdx : 0;
        return {
          ...q,
          id: q?.id || `q_${idx + 1}`,
          question: String(q?.question || q?.texte || `Question n°${idx + 1}`).trim(),
          options: opts,
          correct_index: safeIdx,
          correctIndex: safeIdx,
          answerIndex: safeIdx,
          correctAnswer: safeIdx,
          explanation: String(q?.explanation || q?.explication || "").trim(),
        };
      });
      diversifyQcmAnswerPositions(data.questions);
    }
    data.title = data.title || fallbackTitle;
    return { data, latexFixes: sanitized.fixes };
  }

  if (creationType === "vrai-ou-faux" || creationType === "vrai-ou-faux-test") {
    const rawAffs = Array.isArray(data.affirmations)
      ? data.affirmations
      : Array.isArray(data.questions)
      ? data.questions
      : [];
    data.affirmations = rawAffs.slice(0, 12).map((a: any, idx: number) => {
      let isTrue = true;
      if (typeof a?.is_true === "boolean") isTrue = a.is_true;
      else if (typeof a?.isTrue === "boolean") isTrue = a.isTrue;
      else if (typeof a?.reponse === "boolean") isTrue = a.reponse;
      else if (typeof a?.correctAnswer === "boolean") isTrue = a.correctAnswer;
      else if (typeof a?.is_true === "string") isTrue = /^(?:true|vrai)$/i.test(a.is_true.trim());
      else if (typeof a?.isTrue === "string") isTrue = /^(?:true|vrai)$/i.test(a.isTrue.trim());
      return {
        ...a,
        id: a?.id || idx + 1,
        statement: String(a?.statement || a?.affirmation || a?.question || a?.texte || `Affirmation n°${idx + 1}`).trim(),
        is_true: isTrue,
        isTrue,
        explanation: String(a?.explanation || a?.explication || a?.justification || "").trim(),
      };
    });
    data.title = data.title || fallbackTitle;
    return { data, latexFixes: sanitized.fixes };
  }

  if (creationType === "carte-memoire") {
    const rawCards = Array.isArray(data.cards)
      ? data.cards
      : Array.isArray(data.flashcards)
      ? data.flashcards
      : [];
    data.cards = rawCards.slice(0, 16).map((c: any, idx: number) => {
      const frontText = String(c?.front || c?.recto || c?.question || c?.notion || `Notion ${idx + 1}`).trim();
      const backText = String(c?.back || c?.verso || c?.answer || c?.reponse || c?.definition || "").trim();
      return {
        ...c,
        id: c?.id || `c_${idx + 1}`,
        front: frontText,
        back: backText,
        question: frontText,
        answer: backText,
        hint: String(c?.hint || c?.indice || "").trim(),
        tag: String(c?.tag || c?.theme || c?.chapitre || "Général").trim(),
      };
    });
    data.title = data.title || fallbackTitle;
    return { data, latexFixes: sanitized.fixes };
  }

  if (creationType === "devoir-complet") {
    const rawSections = Array.isArray(data.sections)
      ? data.sections
      : Array.isArray(data.parts)
      ? data.parts
      : [];

    const s1 = rawSections[0] && typeof rawSections[0] === "object" ? { ...rawSections[0] } : null;
    const s2 = rawSections[1] && typeof rawSections[1] === "object" ? { ...rawSections[1] } : null;
    const s3 = rawSections[2] && typeof rawSections[2] === "object" ? { ...rawSections[2] } : null;

    const normalizedSections: any[] = [];
    let grandTotal = 0;

    if (s1) {
      const qs1 = (Array.isArray(s1.questions) ? s1.questions : []).slice(0, 3);
      const pts1 = buildExactPointsDistribution(qs1.length, 8);
      s1.id = s1.id || "sec_1";
      s1.section_id = "sec_1";
      s1.title = s1.title || "EXERCICE 1 : Problème Analytique & Démonstration (8 points)";
      if (!/8\s*p(?:oi)?nts?/i.test(s1.title)) {
        s1.title = `${s1.title.replace(/\(\s*[\d.,]+\s*p(?:oi)?nts?\s*\)/i, "").trim()} (8 points)`;
      }
      s1.questions = qs1.map((q: any, i: number) => ({
        id: q?.id || `p1_q${i + 1}`,
        number: `${i + 1}.`,
        type: "open",
        points: pts1[i] ?? 2.5,
        texte: String(q?.texte || q?.text || q?.question || "").trim(),
        sampleAnswer: String(q?.sampleAnswer || q?.reponse || q?.correction || q?.answer || "").trim(),
      }));
      grandTotal += s1.questions.reduce((acc: number, q: any) => acc + Number(q.points || 0), 0);
      normalizedSections.push(s1);
    }

    if (s2) {
      const qs2 = (Array.isArray(s2.questions) ? s2.questions : []).slice(0, 4);
      const pts2 = buildExactPointsDistribution(qs2.length, 6);
      s2.id = s2.id || "sec_2";
      s2.section_id = "sec_2";
      s2.title = s2.title || "EXERCICE 2 : Questionnaire à Choix Multiples — QCM (6 points)";
      if (!/6\s*p(?:oi)?nts?/i.test(s2.title)) {
        s2.title = `${s2.title.replace(/\(\s*[\d.,]+\s*p(?:oi)?nts?\s*\)/i, "").trim()} (6 points)`;
      }
      s2.questions = qs2.map((q: any, i: number) => {
        const opts = Array.isArray(q?.options)
          ? q.options.map((o: any) => String(o || "").trim()).filter(Boolean)
          : [];
        const rawIdx = Number(q?.correctIndex ?? q?.correct_index ?? 0);
        const safeIdx = Number.isFinite(rawIdx) && rawIdx >= 0 && rawIdx < opts.length ? rawIdx : 0;
        return {
          id: q?.id || `p2_q${i + 1}`,
          number: `${i + 1}.`,
          type: "multiple_choice",
          points: pts2[i] ?? 1.5,
          texte: String(q?.texte || q?.text || q?.question || "").trim(),
          options: opts,
          correctIndex: safeIdx,
          correct_index: safeIdx,
          explication: String(q?.explication || q?.explanation || q?.justification || "").trim(),
        };
      });
      diversifyQcmAnswerPositions(s2.questions);
      grandTotal += s2.questions.reduce((acc: number, q: any) => acc + Number(q.points || 0), 0);
      normalizedSections.push(s2);
    }

    if (s3) {
      const qs3 = (Array.isArray(s3.questions) ? s3.questions : []).slice(0, 4);
      const pts3 = buildExactPointsDistribution(qs3.length, 6);
      s3.id = s3.id || "sec_3";
      s3.section_id = "sec_3";
      s3.title = s3.title || "EXERCICE 3 : Discrimination Conceptuelle — Vrai ou Faux (6 points)";
      if (!/6\s*p(?:oi)?nts?/i.test(s3.title)) {
        s3.title = `${s3.title.replace(/\(\s*[\d.,]+\s*p(?:oi)?nts?\s*\)/i, "").trim()} (6 points)`;
      }
      s3.questions = qs3.map((q: any, i: number) => {
        let corrVal = true;
        if (typeof q?.correctValue === "boolean") corrVal = q.correctValue;
        else if (typeof q?.is_true === "boolean") corrVal = q.is_true;
        else if (typeof q?.isTrue === "boolean") corrVal = q.isTrue;
        else if (typeof q?.correctValue === "string") corrVal = /^(?:true|vrai)$/i.test(q.correctValue.trim());
        return {
          id: q?.id || `p3_q${i + 1}`,
          number: `${i + 1}.`,
          type: "true_false",
          points: pts3[i] ?? 1.5,
          texte: String(q?.texte || q?.text || q?.statement || q?.affirmation || "").trim(),
          correctValue: corrVal,
          explication: String(q?.explication || q?.explanation || q?.justification || "").trim(),
        };
      });
      grandTotal += s3.questions.reduce((acc: number, q: any) => acc + Number(q.points || 0), 0);
      normalizedSections.push(s3);
    }

    data = {
      ...data,
      title: data.title || fallbackTitle,
      discipline: data.discipline || "Étude Académique",
      duree: data.duree || "2h00",
      total_points: Math.round(grandTotal * 10) / 10,
      sections: normalizedSections,
    };

    return { data, totalPoints: data.total_points, latexFixes: sanitized.fixes };
  }

  if (creationType === "exercices-ecrits") {
    const inner =
      data.written_exercise && typeof data.written_exercise === "object"
        ? data.written_exercise
        : data;
    const rawQs = Array.isArray(inner.questions)
      ? inner.questions
      : Array.isArray(data.exercises)
      ? data.exercises
      : Array.isArray(data.exercices)
      ? data.exercices
      : [];
    const trimmedQs = rawQs.slice(0, 8);
    const pts = buildExactPointsDistribution(trimmedQs.length, 20);
    const normQs = trimmedQs.map((q: any, i: number) => ({
      id: q?.id || `q${i + 1}`,
      number: i + 1,
      text: String(q?.text || q?.texte || q?.question || "").trim(),
      points: pts[i] ?? 2.5,
      sampleAnswer: String(q?.sampleAnswer || q?.correction || q?.reponse || q?.answer || "").trim(),
    }));
    const sumPts = Math.round(normQs.reduce((acc: number, q: any) => acc + Number(q.points || 0), 0) * 10) / 10;

    data = {
      title: inner.title || data.title || fallbackTitle,
      context: String(inner.context || data.context || inner.enonce || "").trim(),
      total_points: sumPts,
      questions: normQs,
      correction: {
        steps: String(inner.correction?.steps || data.correction?.steps || "").trim(),
        examples: Array.isArray(inner.correction?.examples)
          ? inner.correction.examples
          : Array.isArray(data.correction?.examples)
          ? data.correction.examples
          : [],
      },
    };
    return { data, totalPoints: sumPts, latexFixes: sanitized.fixes };
  }

  return { data, latexFixes: sanitized.fixes };
}

function countMindmapTree(data: any): {
  topBranches: number;
  totalNodes: number;
  maxDepth: number;
  hasTocPlaceholders: boolean;
  emptyBranches: number;
} {
  if (!data || typeof data !== "object") {
    return { topBranches: 0, totalNodes: 0, maxDepth: 0, hasTocPlaceholders: false, emptyBranches: 0 };
  }
  const topList = Array.isArray(data.columns)
    ? data.columns
    : Array.isArray(data.branches)
    ? data.branches
    : Array.isArray(data.root?.children)
    ? data.root.children
    : Array.isArray(data.children)
    ? data.children
    : Array.isArray(data.piliers)
    ? data.piliers
    : [];

  let totalNodes = 0;
  let maxDepth = 0;
  let tocHits = 0;
  let emptyBranches = 0;

  const walk = (list: any[], depth: number) => {
    if (!Array.isArray(list) || depth > 6) return;
    for (const item of list) {
      totalNodes++;
      if (depth > maxDepth) maxDepth = depth;
      const label = String(
        typeof item === "string"
          ? item
          : item?.label || item?.title || item?.name || item?.branch_title || ""
      ).trim();
      if (depth === 1 && TOC_PLACEHOLDER_REGEX.test(label)) {
        tocHits++;
      }
      const next = Array.isArray(item?.children)
        ? item.children
        : Array.isArray(item?.nodes)
        ? item.nodes
        : Array.isArray(item?.subBranches)
        ? item.subBranches
        : Array.isArray(item?.items)
        ? item.items
        : [];
      if (depth === 1 && next.length === 0) emptyBranches++;
      if (next.length > 0) walk(next, depth + 1);
    }
  };

  walk(topList, 1);
  return {
    topBranches: topList.length,
    totalNodes,
    maxDepth,
    hasTocPlaceholders: topList.length > 0 && tocHits >= Math.ceil(topList.length / 2),
    emptyBranches,
  };
}

/**
 * Auditeur Qualité Déterministe (0 jeton IA, < 5ms).
 * Évalue la conformité structurelle, académique, disciplinaire et barémique
 * et identifie les cibles de réparation chirurgicale (`repairTargets`).
 */
export function runDeterministicQaAudit(params: {
  creationType: CreationType;
  data: any;
  isScientificOrMath?: boolean;
  explicitCount?: number | null;
}): DeterministicQaReport {
  const { creationType, data, isScientificOrMath, explicitCount = null } = params;
  const defects: QaDefect[] = [];
  const repairTargetsSet = new Set<string>();
  let itemCount = 0;
  let totalPoints: number | undefined;

  if (!data || typeof data !== "object") {
    return {
      passed: false,
      score: 0,
      itemCount: 0,
      defects: [{ code: "EMPTY_DATA", section: "root", severity: "critical", message: "Données de création vides." }],
      repairTargets: ["root"],
      latexFixesApplied: 0,
    };
  }

  // Contrôle anti-fuite de discipline (ex: électronique/AOP sur un document non scientifique)
  if (isScientificOrMath === false) {
    const serialized = JSON.stringify(data);
    if (ELECTRONICS_LEAK_REGEX.test(serialized)) {
      defects.push({
        code: "DISCIPLINE_LEAK",
        section: "discipline",
        severity: "critical",
        message: "Fuite détectée de termes d'électronique/physique sur un document non scientifique.",
      });
      repairTargetsSet.add("full_discipline_fix");
    }
  }

  if (creationType === "devoir-complet") {
    const sections = Array.isArray(data.sections) ? data.sections : [];
    const s1 = sections[0];
    const s2 = sections[1];
    const s3 = sections[2];

    const q1 = Array.isArray(s1?.questions) ? s1.questions : [];
    const q2 = Array.isArray(s2?.questions) ? s2.questions : [];
    const q3 = Array.isArray(s3?.questions) ? s3.questions : [];
    itemCount = q1.length + q2.length + q3.length;

    const sumPts =
      [...q1, ...q2, ...q3].reduce((acc, q) => acc + Number(q?.points || 0), 0);
    totalPoints = Math.round(sumPts * 10) / 10;

    if (!s1 || q1.length < 2 || String(s1?.problem_statement || "").trim().length < 60) {
      defects.push({
        code: "EX1_INCOMPLETE",
        section: "ex1",
        severity: "critical",
        message: `Exercice 1 incomplet (${q1.length} question(s), énoncé=${String(s1?.problem_statement || "").length} chars).`,
      });
      repairTargetsSet.add("ex1");
    } else {
      const weakAns1 = q1.filter((q: any) => String(q?.sampleAnswer || "").trim().length < 40);
      if (weakAns1.length > 0) {
        defects.push({
          code: "EX1_WEAK_CORRECTION",
          section: "ex1",
          severity: "critical",
          message: `${weakAns1.length} question(s) de l'Exercice 1 manquent d'un corrigé détaillé.`,
        });
        repairTargetsSet.add("ex1");
      }
    }

    const badOpts2 = q2.filter(
      (q: any) =>
        !Array.isArray(q?.options) ||
        q.options.length < 4 ||
        q.options.some((o: any) => PLACEHOLDER_OPTION_REGEX.test(String(o || "").trim()))
    );
    if (!s2 || q2.length < 4 || badOpts2.length > 0) {
      defects.push({
        code: "EX2_QCM_INCOMPLETE",
        section: "ex2_ex3",
        severity: "critical",
        message: `Exercice 2 (QCM) incomplet : ${q2.length}/4 questions valides.`,
      });
      repairTargetsSet.add("ex2_ex3");
    }

    if (!s3 || q3.length < 4) {
      defects.push({
        code: "EX3_VF_INCOMPLETE",
        section: "ex2_ex3",
        severity: "critical",
        message: `Exercice 3 (Vrai/Faux) incomplet : ${q3.length}/4 affirmations valides.`,
      });
      repairTargetsSet.add("ex2_ex3");
    } else {
      const trueCount = q3.filter((q: any) => Boolean(q?.correctValue)).length;
      if (trueCount === 0 || trueCount === q3.length) {
        defects.push({
          code: "EX3_UNBALANCED",
          section: "ex2_ex3",
          severity: "warning",
          message: "Exercice 3 (Vrai/Faux) non équilibré (toutes les réponses identiques).",
        });
        repairTargetsSet.add("ex2_ex3");
      }
    }

    if (Math.abs(totalPoints - 20) > 0.1) {
      defects.push({
        code: "BAREME_NOT_20",
        section: "points",
        severity: "critical",
        message: `Barème total = ${totalPoints}/20 au lieu de 20/20 exact.`,
      });
    }
  } else if (creationType === "exercices-ecrits") {
    const qs = Array.isArray(data.questions) ? data.questions : [];
    itemCount = qs.length;
    const sumPts = qs.reduce((acc: number, q: any) => acc + Number(q?.points || 0), 0);
    totalPoints = Math.round(sumPts * 10) / 10;

    if (String(data.context || "").trim().length < 50 || qs.length < 4) {
      defects.push({
        code: "EXERCICES_PART_A_WEAK",
        section: "exercices_q1_4",
        severity: "critical",
        message: `Mise en situation ou questions 1 à 4 incomplètes (${qs.length} questions au total).`,
      });
      repairTargetsSet.add("exercices_q1_4");
    }
    if (qs.length < 8) {
      defects.push({
        code: "EXERCICES_PART_B_WEAK",
        section: "exercices_q5_8",
        severity: "critical",
        message: `Série incomplète : ${qs.length}/8 questions (questions 5 à 8 manquantes).`,
      });
      repairTargetsSet.add("exercices_q5_8");
    } else {
      const weakB = qs.slice(4, 8).filter((q: any) => String(q?.sampleAnswer || "").trim().length < 35);
      if (weakB.length >= 2) {
        defects.push({
          code: "EXERCICES_Q5_8_CORRECTION_WEAK",
          section: "exercices_q5_8",
          severity: "critical",
          message: `${weakB.length} questions (5..8) ont un corrigé insuffisant.`,
        });
        repairTargetsSet.add("exercices_q5_8");
      }
    }
  } else if (creationType === "resume") {
    const sections = Array.isArray(data.sections) ? data.sections : [];
    const defs = Array.isArray(data.key_definitions) ? data.key_definitions : [];
    const traps = Array.isArray(data.traps_and_tips) ? data.traps_and_tips : [];
    const recall = Array.isArray(data.active_recall) ? data.active_recall : [];
    const overview = String(data.overview || "").trim();
    itemCount = sections.length + defs.length + traps.length;

    if (overview.length < 60 || sections.length < 3) {
      defects.push({
        code: "RESUME_PART_A_WEAK",
        section: "resume_part_a",
        severity: "critical",
        message: `Synthèse principale incomplète (${sections.length} sections, overview=${overview.length} chars).`,
      });
      repairTargetsSet.add("resume_part_a");
    }

    const hasComparison =
      Array.isArray(data.comparison_table?.headers) &&
      data.comparison_table.headers.length >= 2 &&
      Array.isArray(data.comparison_table?.rows) &&
      data.comparison_table.rows.length >= 2;
    const hasPractical =
      String(data.practical_example?.statement || "").trim().length >= 25 &&
      Array.isArray(data.practical_example?.resolution_steps) &&
      data.practical_example.resolution_steps.length >= 2;

    if (defs.length < 3) {
      defects.push({
        code: "RESUME_PART_B_WEAK",
        section: "resume_part_b",
        severity: "critical",
        message: `Définitions & formules incomplètes (defs=${defs.length}).`,
      });
      repairTargetsSet.add("resume_part_b");
    }

    if (traps.length < 2 && !hasComparison && !hasPractical && recall.length < 2) {
      defects.push({
        code: "RESUME_PART_C_WEAK",
        section: "resume_part_c",
        severity: "critical",
        message: `Tableau comparatif, pièges, exemple ou rappel actif incomplets (traps=${traps.length}, table=${hasComparison}, exemple=${hasPractical}, recall=${recall.length}).`,
      });
      repairTargetsSet.add("resume_part_c");
    }
  } else if (creationType === "carte-mentale" || creationType === "carte-mentale-2") {
    const stats = countMindmapTree(data);
    itemCount = stats.totalNodes;
    const minNodes = 14;
    if (stats.topBranches < 3 || stats.totalNodes < minNodes || stats.hasTocPlaceholders || stats.emptyBranches > 2) {
      defects.push({
        code: "MINDMAP_SHALLOW_OR_TOC",
        section: "mindmap_tree",
        severity: "critical",
        message: `Carte mentale insuffisante (piliers=${stats.topBranches}, nœuds=${stats.totalNodes}, sommaireCreux=${stats.hasTocPlaceholders}).`,
      });
      repairTargetsSet.add("mindmap_tree");
    }
  } else if (creationType === "infographie") {
    const metrics = Array.isArray(data.metrics) ? data.metrics : [];
    const steps = Array.isArray(data.steps) ? data.steps : [];
    const highlights = Array.isArray(data.highlights) ? data.highlights : [];
    itemCount = metrics.length + steps.length + highlights.length;
    if (metrics.length < 2 || steps.length < 3) {
      defects.push({
        code: "INFOGRAPHIE_INCOMPLETE",
        section: "infographie_body",
        severity: "critical",
        message: `Infographie incomplète (metrics=${metrics.length}, steps=${steps.length}, highlights=${highlights.length}).`,
      });
      repairTargetsSet.add("infographie_body");
    }
  } else if (creationType === "pdf") {
    const chapters = Array.isArray(data.chapters) ? data.chapters : [];
    const sectionsCount = chapters.reduce(
      (acc: number, ch: any) => acc + (Array.isArray(ch?.sections) ? ch.sections.length : 0),
      0
    );
    itemCount = sectionsCount;
    if (chapters.length < 3 || sectionsCount < 5) {
      defects.push({
        code: "PDF_INCOMPLETE",
        section: "pdf_chapters",
        severity: "critical",
        message: `Polycopié PDF incomplet (${chapters.length} chapitres, ${sectionsCount} sections).`,
      });
      repairTargetsSet.add("pdf_chapters");
    }
  } else if (creationType === "questionnaire" || creationType === "questionnaire-test") {
    const qs = Array.isArray(data.questions) ? data.questions : [];
    itemCount = qs.length;
    const minReq = explicitCount ? Math.min(explicitCount, 12) : 8;
    if (qs.length < minReq) {
      defects.push({
        code: "QCM_TOO_FEW",
        section: "quiz_items",
        severity: "critical",
        message: `${qs.length}/${minReq} questions QCM.`,
      });
      repairTargetsSet.add("quiz_items");
    }
  } else if (creationType === "vrai-ou-faux" || creationType === "vrai-ou-faux-test") {
    const affs = Array.isArray(data.affirmations) ? data.affirmations : [];
    itemCount = affs.length;
    const minReq = explicitCount ? Math.min(explicitCount, 12) : 8;
    if (affs.length < minReq) {
      defects.push({
        code: "VF_TOO_FEW",
        section: "quiz_items",
        severity: "critical",
        message: `${affs.length}/${minReq} affirmations Vrai/Faux.`,
      });
      repairTargetsSet.add("quiz_items");
    }
  } else if (creationType === "carte-memoire") {
    const cards = Array.isArray(data.cards) ? data.cards : [];
    itemCount = cards.length;
    const minReq = explicitCount ? Math.min(explicitCount, 16) : 8;
    if (cards.length < minReq) {
      defects.push({
        code: "CARDS_TOO_FEW",
        section: "quiz_items",
        severity: "critical",
        message: `${cards.length}/${minReq} cartes mémoires.`,
      });
      repairTargetsSet.add("quiz_items");
    }
  }

  // 0. Contrôle anti-fuite de prompts, d'instructions internes ou de gabarits génériques (0 jeton)
  const promptLeaks = detectPromptOrInstructionLeaks(data);
  if (promptLeaks.length > 0) {
    const defaultTargetMap: Record<string, string> = {
      "devoir-complet": "ex1",
      "exercices-ecrits": "exercices_q1_4",
      "resume": "resume_part_a",
      "carte-mentale": "mindmap_tree",
      "carte-mentale-2": "mindmap_tree",
      "infographie": "infographie_body",
      "pdf": "pdf_chapters",
      "questionnaire": "quiz_items",
      "questionnaire-test": "quiz_items",
      "vrai-ou-faux": "quiz_items",
      "vrai-ou-faux-test": "quiz_items",
      "carte-memoire": "quiz_items",
    };
    defects.push({
      code: "PROMPT_LEAK_DETECTED",
      section: defaultTargetMap[creationType] || "root",
      severity: "critical",
      message: `Fuite d'instruction ou de texte gabarit détectée (${promptLeaks.slice(0, 2).join(" ; ")}). Réécris exclusivement avec le contenu réel du document source.`,
    });
    repairTargetsSet.add(defaultTargetMap[creationType] || "root");
  }

  const criticalCount = defects.filter((d) => d.severity === "critical").length;
  const warningCount = defects.filter((d) => d.severity === "warning").length;
  const score = Math.max(0, 100 - criticalCount * 28 - warningCount * 10);

  return {
    passed: criticalCount === 0,
    score,
    itemCount,
    totalPoints,
    defects,
    repairTargets: Array.from(repairTargetsSet),
    latexFixesApplied: 0,
  };
}

export interface DeliverableBillingCheck {
  valid: boolean;
  reason?: string;
  leakCount: number;
  itemCount: number;
  grounding?: GroundingAuditResult;
}

export interface GroundingAuditResult {
  checked: boolean;
  grounded: boolean;
  overlapRatio: number;
  matchedCount: number;
  sourceKeywordCount: number;
  matchedKeywords: string[];
  missingTopKeywords: string[];
}

const GROUNDING_STOPWORDS = new Set([
  "les", "des", "une", "dans", "pour", "avec", "sur", "par", "plus", "tout", "tous", "toute",
  "toutes", "cette", "cet", "ces", "son", "ses", "leur", "leurs", "nous", "vous", "ils", "elles",
  "mais", "donc", "car", "comme", "ainsi", "alors", "entre", "sous", "chez", "vers", "sans",
  "etre", "avoir", "faire", "peut", "peuvent", "sont", "etait", "sera", "qui", "que", "quoi",
  "dont", "quand", "comment", "pourquoi", "est", "aux", "parce", "selon", "apres", "avant",
  "page", "pages", "cours", "document", "fichier", "partie", "chapitre", "section", "exemple",
  "exemples", "exercice", "exercices", "question", "questions", "reponse", "reponses", "vrai",
  "faux", "affirmation", "resume", "synthese", "fiche", "revision", "examen", "devoir", "point",
  "points", "bareme", "corrige", "explication", "definition", "definitions", "notion", "notions",
  "concept", "concepts", "principe", "principes", "methode", "methodes", "analyse", "etude",
  "the", "and", "for", "with", "that", "this", "from", "are", "was", "were", "have", "has", "not",
  "but", "you", "your", "into", "about", "which", "when", "where", "will", "would", "can", "true",
  "false", "pdf", "docx", "pptx", "xlsx", "png", "jpg", "jpeg", "txt", "mp3", "wav",
]);

const GROUNDING_SHORT_ACRONYMS = new Set([
  "adn", "arn", "atp", "pib", "tva", "sql", "aop", "ohm", "rc", "rl", "rlc", "ph", "cpu", "ram",
  "gpu", "api", "dom", "tcp", "udp", "dns", "ssh", "ssl", "tls", "jwt", "usb", "led", "irm",
  "ecg", "vih", "oms", "onu", "ue", "bce", "fmi", "ipc", "van", "tri", "caf", "bfr", "ebe",
]);

function normalizeGroundingToken(raw: string): string {
  return String(raw || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
}

function extractGroundingDomainKeywords(text: string, docName = "", limit = 25): string[] {
  const scores = new Map<string, number>();
  const feed = (src: string, weight: number) => {
    if (!src) return;
    const tokens = src.match(/[A-Za-zÀ-ÖØ-öø-ÿ0-9_-]{2,}/g) || [];
    for (const tok of tokens) {
      const norm = normalizeGroundingToken(tok);
      if (!norm || /^\d+$/.test(norm)) continue;
      if (norm.length < 4 && !GROUNDING_SHORT_ACRONYMS.has(norm)) continue;
      if (GROUNDING_STOPWORDS.has(norm)) continue;
      scores.set(norm, (scores.get(norm) || 0) + weight);
    }
  };
  feed(docName.replace(/\.[a-z0-9]{2,5}$/i, " "), 4);
  feed(text.slice(0, 3000), 2);
  feed(text.slice(3000, 60000), 1);

  return Array.from(scores.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([k]) => k);
}

function flattenCreationText(node: any, out: string[] = []): string[] {
  if (typeof node === "string") {
    if (node.trim()) out.push(node.trim());
    return out;
  }
  if (Array.isArray(node)) {
    for (const item of node) flattenCreationText(item, out);
    return out;
  }
  if (node && typeof node === "object") {
    for (const [k, v] of Object.entries(node)) {
      if (k === "id" || k === "type" || k === "status" || k === "color" || k === "icon") continue;
      flattenCreationText(v, out);
    }
  }
  return out;
}

/**
 * Découpage stratifié Début (40 %) + Milieu (30 %) + Fin (30 %) :
 * garantit qu'un document long de 40 à 80 pages conserve son introduction,
 * ses chapitres centraux ET ses exercices / TD de fin de cours sans troncature brutale.
 */
export function buildStratifiedDocumentExcerpt(text: string, maxChars: number): string {
  const trimmed = String(text || "").trim();
  if (!trimmed || maxChars <= 0) return "";
  if (trimmed.length <= maxChars) return trimmed;
  if (maxChars < 1200) return trimmed.slice(0, maxChars);

  const headSize = Math.floor(maxChars * 0.42);
  const midSize = Math.floor(maxChars * 0.28);
  const tailSize = Math.max(200, maxChars - headSize - midSize - 120);
  const midStart = Math.max(
    headSize,
    Math.min(trimmed.length - tailSize - midSize, Math.floor((trimmed.length - midSize) / 2))
  );

  return [
    trimmed.slice(0, headSize),
    "\n\n[... SUITE DU COURS (SECTION CENTRALE) ...]\n\n",
    trimmed.slice(midStart, midStart + midSize),
    "\n\n[... FIN DU DOCUMENT, SYNTHÈSE ET EXERCICES / TD ...]\n\n",
    trimmed.slice(-tailSize),
  ].join("");
}

/**
 * Audit déterministe d'ancrage documentaire (0 jeton IA, <3ms) :
 * Vérifie que la création générée exploite réellement les concepts clés du document source
 * au lieu de produire un quiz ou une carte mentale hors-sujet.
 */
export function computeCreationGroundingAudit(params: {
  creationData: any;
  sourceText?: string;
  docName?: string;
}): GroundingAuditResult {
  const source = String(params.sourceText || "").trim();
  const docName = String(params.docName || "").trim();
  if (source.length < 250 || !params.creationData || typeof params.creationData !== "object") {
    return {
      checked: false,
      grounded: true,
      overlapRatio: 1,
      matchedCount: 0,
      sourceKeywordCount: 0,
      matchedKeywords: [],
      missingTopKeywords: [],
    };
  }

  const sourceKeywords = extractGroundingDomainKeywords(source, docName, 25);
  if (sourceKeywords.length < 4) {
    return {
      checked: false,
      grounded: true,
      overlapRatio: 1,
      matchedCount: 0,
      sourceKeywordCount: sourceKeywords.length,
      matchedKeywords: [],
      missingTopKeywords: [],
    };
  }

  const creationRaw = flattenCreationText(params.creationData).join(" ");
  const creationNorm = normalizeGroundingToken(creationRaw.replace(/\s+/g, " "));
  const creationWords = new Set(
    (creationRaw.match(/[A-Za-zÀ-ÖØ-öø-ÿ0-9_-]{2,}/g) || []).map((w) => normalizeGroundingToken(w))
  );

  const matchedKeywords: string[] = [];
  const missingTopKeywords: string[] = [];

  for (const kw of sourceKeywords) {
    // Correspondance exacte ou par préfixe de racine (>= 5 chars, ex: mitochondrie / mitochondries)
    const stem = kw.length >= 6 ? kw.slice(0, kw.length - 1) : kw;
    const isMatch =
      creationWords.has(kw) ||
      (stem.length >= 5 && creationNorm.includes(stem));
    if (isMatch) {
      matchedKeywords.push(kw);
    } else {
      missingTopKeywords.push(kw);
    }
  }

  const denominator = Math.min(sourceKeywords.length, 20);
  const overlapRatio = +(matchedKeywords.length / Math.max(1, denominator)).toFixed(3);
  // Éviter les faux positifs sur documents courts, OCR imparfaits ou traductions inter-langues :
  // on n'échoue le grounding que si 0 mot-clé ne correspond sur un document substantiel (>= 1200 car.)
  const grounded =
    source.length < 1200
      ? true
      : matchedKeywords.length >= 1 && overlapRatio >= 0.05;

  return {
    checked: true,
    grounded,
    overlapRatio,
    matchedCount: matchedKeywords.length,
    sourceKeywordCount: sourceKeywords.length,
    matchedKeywords,
    missingTopKeywords: missingTopKeywords.slice(0, 15),
  };
}

/**
 * Porte de sécurité finale AVANT facturation & persistance D1 :
 * Garanti à 100 % qu'un utilisateur n'est JAMAIS débité pour une création :
 *  - vide ou squelette sans éléments exploitables,
 *  - contenant la moindre fuite d'instruction interne / gabarit technique,
 *  - contaminée par une hallucination disciplinaire (ex: AOP/Bode/Sallen-Key sur du Droit),
 *  - ou manifestement hors-sujet par rapport au document source (Grounding QA).
 */
export function validateCreationDeliverableForBilling(params: {
  creationType: CreationType | string;
  data: any;
  isScientificOrMath?: boolean;
  sourceText?: string;
  docName?: string;
}): DeliverableBillingCheck {
  const { data, isScientificOrMath, sourceText, docName } = params;
  const cType = String(params.creationType || "").toLowerCase().replace(/_/g, "-").trim();

  if (!data || typeof data !== "object") {
    return { valid: false, reason: "empty_creation_data", leakCount: 0, itemCount: 0 };
  }

  // 1. Zéro tolérance sur les fuites de prompts / consignes internes / gabarits
  const leaks = detectPromptOrInstructionLeaks(data);
  if (leaks.length > 0) {
    return {
      valid: false,
      reason: `prompt_leak_rejected:${leaks.length}`,
      leakCount: leaks.length,
      itemCount: 0,
    };
  }

  // 2. Zéro tolérance sur la contamination disciplinaire électronique sur cours non scientifique
  if (isScientificOrMath === false) {
    const serialized = JSON.stringify(data);
    if (ELECTRONICS_LEAK_REGEX.test(serialized)) {
      return {
        valid: false,
        reason: "discipline_leak_rejected",
        leakCount: 1,
        itemCount: 0,
      };
    }
  }

  // 2b. Contrôle déterministe d'ancrage documentaire (anti hors-sujet)
  if (sourceText && sourceText.trim().length >= 300) {
    const grounding = computeCreationGroundingAudit({
      creationData: data,
      sourceText,
      docName,
    });
    if (grounding.checked && !grounding.grounded) {
      return {
        valid: false,
        reason: `off_topic_ungrounded:${grounding.matchedCount}/${grounding.sourceKeywordCount}`,
        leakCount: 0,
        itemCount: 0,
        grounding,
      };
    }
  }

  // 3. Vérification de contenu réel exploitable selon le module
  if (cType === "questionnaire" || cType === "questionnaire-test") {
    const qs = Array.isArray(data.questions) ? data.questions : [];
    const validQs = qs.filter((q: any) => {
      const txt = String(q?.question || q?.texte || q?.title || "").trim();
      const opts = Array.isArray(q?.options) ? q.options : Array.isArray(q?.choices) ? q.choices : [];
      const realOpts = opts.filter(
        (o: any) => String(o || "").trim().length >= 1 && !PLACEHOLDER_OPTION_REGEX.test(String(o || "").trim())
      );
      return txt.length >= 6 && realOpts.length >= 2;
    });
    return validQs.length >= 3
      ? { valid: true, leakCount: 0, itemCount: validQs.length }
      : { valid: false, reason: `insufficient_qcm_items:${validQs.length}`, leakCount: 0, itemCount: validQs.length };
  }

  if (cType === "vrai-ou-faux" || cType === "vrai-ou-faux-test") {
    const affs = Array.isArray(data.affirmations) ? data.affirmations : [];
    const validAffs = affs.filter((a: any) => {
      const stmt = String(a?.statement || a?.affirmation || a?.texte || a?.question || "").trim();
      return stmt.length >= 8 && !/^Affirmation\s*(?:n°\s*\d+)?$/i.test(stmt);
    });
    return validAffs.length >= 3
      ? { valid: true, leakCount: 0, itemCount: validAffs.length }
      : { valid: false, reason: `insufficient_vf_items:${validAffs.length}`, leakCount: 0, itemCount: validAffs.length };
  }

  if (cType === "carte-memoire") {
    const cards = Array.isArray(data.cards) ? data.cards : Array.isArray(data.flashcards) ? data.flashcards : [];
    const validCards = cards.filter((c: any) => {
      const front = String(c?.front || c?.question || c?.recto || "").trim();
      const back = String(c?.back || c?.answer || c?.verso || c?.definition || "").trim();
      return front.length >= 4 && back.length >= 8;
    });
    return validCards.length >= 3
      ? { valid: true, leakCount: 0, itemCount: validCards.length }
      : { valid: false, reason: `insufficient_flashcards:${validCards.length}`, leakCount: 0, itemCount: validCards.length };
  }

  if (cType === "carte-mentale" || cType === "carte-mentale-2") {
    if (typeof data.mermaid === "string" && data.mermaid.trim().length >= 40) {
      return { valid: true, leakCount: 0, itemCount: 6 };
    }
    const stats = countMindmapTree(data);
    return stats.topBranches >= 2 && stats.totalNodes >= 5
      ? { valid: true, leakCount: 0, itemCount: stats.totalNodes }
      : { valid: false, reason: `insufficient_mindmap_nodes:${stats.totalNodes}`, leakCount: 0, itemCount: stats.totalNodes };
  }

  if (cType === "resume") {
    const sections = Array.isArray(data.sections) ? data.sections : [];
    const defs = Array.isArray(data.key_definitions) ? data.key_definitions : Array.isArray(data.definitions) ? data.definitions : [];
    const formulas = Array.isArray(data.formulas) ? data.formulas : [];
    const overview = String(data.overview || "").trim();
    const count = sections.length + defs.length + formulas.length;
    return (overview.length >= 35 && count >= 2) || sections.length >= 2 || defs.length >= 3
      ? { valid: true, leakCount: 0, itemCount: Math.max(1, count) }
      : { valid: false, reason: `insufficient_resume_content:${count}`, leakCount: 0, itemCount: count };
  }

  if (cType === "exercices-ecrits") {
    const inner = data.written_exercise && typeof data.written_exercise === "object" ? data.written_exercise : data;
    const qs = Array.isArray(inner.questions)
      ? inner.questions
      : Array.isArray(data.exercises)
      ? data.exercises
      : Array.isArray(data.exercices)
      ? data.exercices
      : [];
    const validQs = qs.filter((q: any) => String(q?.text || q?.texte || q?.question || "").trim().length >= 8);
    return validQs.length >= 2
      ? { valid: true, leakCount: 0, itemCount: validQs.length }
      : { valid: false, reason: `insufficient_exercises:${validQs.length}`, leakCount: 0, itemCount: validQs.length };
  }

  if (cType === "devoir-complet") {
    const inner = data.complete_exam && typeof data.complete_exam === "object" ? data.complete_exam : data;
    const secs = Array.isArray(inner.sections) ? inner.sections : Array.isArray(inner.parts) ? inner.parts : [];
    const totalQs = secs.reduce((acc: number, s: any) => {
      const qs = Array.isArray(s?.questions) ? s.questions : [];
      return acc + qs.filter((q: any) => String(q?.texte || q?.text || q?.question || q?.statement || "").trim().length >= 8).length;
    }, 0);
    return secs.length >= 2 && totalQs >= 3
      ? { valid: true, leakCount: 0, itemCount: totalQs }
      : { valid: false, reason: `insufficient_exam_questions:${totalQs}`, leakCount: 0, itemCount: totalQs };
  }

  if (cType === "infographie") {
    const metrics = Array.isArray(data.metrics) ? data.metrics : Array.isArray(data.key_figures) ? data.key_figures : [];
    const steps = Array.isArray(data.steps) ? data.steps : Array.isArray(data.sections) ? data.sections : [];
    const concepts = Array.isArray(data.keyConcepts) ? data.keyConcepts : [];
    const count = metrics.length + steps.length + concepts.length;
    return count >= 3
      ? { valid: true, leakCount: 0, itemCount: count }
      : { valid: false, reason: `insufficient_infographie_items:${count}`, leakCount: 0, itemCount: count };
  }

  if (cType === "pdf") {
    const chapters = Array.isArray(data.chapters) ? data.chapters : [];
    const sections = Array.isArray(data.sections) ? data.sections : [];
    const chapterSections = chapters.reduce(
      (acc: number, ch: any) => acc + (Array.isArray(ch?.sections) ? ch.sections.length : 0),
      0
    );
    const total = chapterSections + sections.length;
    return total >= 2 || chapters.length >= 1
      ? { valid: true, leakCount: 0, itemCount: Math.max(total, chapters.length) }
      : { valid: false, reason: `insufficient_pdf_sections:${total}`, leakCount: 0, itemCount: total };
  }

  return { valid: Object.keys(data).length > 0, leakCount: 0, itemCount: Object.keys(data).length };
}
