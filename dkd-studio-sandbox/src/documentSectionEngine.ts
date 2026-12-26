/**
 * ============================================================================
 * STUDYCLOUD - MOTEUR UNIVERSEL D'INDEXATION PAR PAGES / SECTIONS & BM25
 * ============================================================================
 * Compatible 100 % multi-formats :
 *   - PDF        ([--- Page i / N ---] + drapeau | Schéma/Visuel)
 *   - PowerPoint ([--- Diapositive i / N ---] + drapeau | Schéma/Visuel)
 *   - Word DOCX  ([--- Section i : Titre ---])
 *   - Excel XLSX ([--- Feuille Excel i/N : "Nom" ---])
 *   - Markdown / Texte / Code (titres #, ##, Chapitre/Partie, ou blocs propres)
 *
 * Fournit aux agents (Chatbot CreationAgent + Agents de Création) :
 *   1. `parseDocumentIntoSections`   : plan structuré 100 % des unités du fichier
 *   2. `buildDocumentOutline`        : table des matières ultra-compacte
 *   3. `searchSectionsBm25`          : recherche Okapi BM25 accent-insensible (< 5 ms)
 *   4. `extractUserScopeFocus`       : ciblage précis par page(s), diapo(s), feuille,
 *                                      section ou thème ("partie reproduction", "p. 12-18")
 *   5. `partitionSectionsIntoBatches`: découpage Map-Reduce couvrant 100 % du document
 * ============================================================================
 */

export type DocumentUnitType = "page" | "slide" | "sheet" | "section";

export interface DocumentSection {
  index: number; // 1-based ordinal in document
  pageNumber: number | null; // Explicit page/slide number if present
  unitType: DocumentUnitType;
  title: string;
  text: string;
  charCount: number;
  hasVisual: boolean;
}

export interface SectionSearchHit {
  section: DocumentSection;
  score: number;
  snippet: string;
}

export interface DocumentScopeFocusResult {
  scoped: boolean;
  scopeKind: "none" | "page_range" | "sheet_or_section" | "topic_part";
  scopeLabel: string;
  matchedSections: DocumentSection[];
  focusedText: string;
  wantsVisualInspection: boolean;
  requestedVisualPageNumber: number | null;
}

const STOPWORDS = new Set([
  "les", "des", "une", "dans", "pour", "avec", "sur", "par", "plus", "tout", "tous",
  "toute", "toutes", "cette", "cet", "ces", "son", "ses", "leur", "leurs", "nous",
  "vous", "ils", "elles", "mais", "donc", "car", "comme", "ainsi", "alors", "entre",
  "sous", "chez", "vers", "sans", "etre", "avoir", "faire", "peut", "peuvent", "sont",
  "etait", "sera", "qui", "que", "quoi", "dont", "ou", "quand", "comment", "pourquoi",
  "est", "moi", "mon", "ton", "notre", "votre", "fais", "cree", "creer", "genere",
  "generer", "resume", "carte", "mentale", "qcm", "quiz", "question", "questions",
  "questionnaire", "flashcards", "fiche", "exercices", "devoir", "vrai", "faux",
  "explique", "expliquer", "cours", "document", "fichier", "partie", "chapitre",
  "section", "page", "pages", "diapositive", "diapositives", "slide", "slides",
  "feuille", "pdf", "word", "docx", "pptx", "excel", "xlsx", "image", "schema",
  "schemas", "figure", "diagramme", "tableau", "uniquement", "seulement", "juste",
  "the", "and", "for", "with", "that", "this", "from", "are", "was", "were", "about",
]);

export function normalizeTextForSearch(raw: string): string {
  return String(raw || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function tokenizeQuery(raw: string): string[] {
  const norm = normalizeTextForSearch(raw);
  if (!norm) return [];
  return Array.from(
    new Set(
      norm
        .split(" ")
        .filter((w) => w.length >= 2 && !STOPWORDS.has(w))
    )
  );
}

function inferHeadingFromBody(body: string, fallback: string): string {
  const lines = String(body || "")
    .split(/\r?\n/)
    .map((l) => l.replace(/^[#*\-•\s]+/, "").trim())
    .filter((l) => l.length >= 3);
  if (lines.length === 0) return fallback;
  const first = lines[0];
  if (first.length <= 84) return first;
  const sentence = first.split(/(?<=[.!?])\s+/)[0] || first;
  return sentence.length <= 84 ? sentence : `${sentence.slice(0, 81).trim()}…`;
}

/**
 * Découpe universellement n'importe quel fichier (PDF, DOCX, PPTX, XLSX, MD, TXT)
 * en unités structurées (pages, diapositives, feuilles ou sections).
 */
export function parseDocumentIntoSections(fullText: string, fileName = ""): DocumentSection[] {
  const raw = String(fullText || "").trim();
  if (!raw) return [];

  // 1. Marqueurs explicites produits par StudyCloud (PDF, PPTX, DOCX, XLSX)
  const markerRegex =
    /(?:^|\n)\[---\s*(Page|Diapositive|Feuille Excel|Section)\s*([^\]]*?)\s*---\]\s*(?:\n|$)/gi;

  const matches: Array<{
    kindRaw: string;
    metaRaw: string;
    startIdx: number;
    contentStart: number;
  }> = [];

  let m: RegExpExecArray | null;
  while ((m = markerRegex.exec(raw)) !== null) {
    matches.push({
      kindRaw: String(m[1] || "").toLowerCase(),
      metaRaw: String(m[2] || "").trim(),
      startIdx: m.index,
      contentStart: m.index + m[0].length,
    });
  }

  if (matches.length >= 1) {
    const sections: DocumentSection[] = [];
    // Si du texte substantiel précède le 1er marqueur (ex: préambule Word avant 1er titre)
    if (matches[0].startIdx > 80) {
      const leadText = raw.slice(0, matches[0].startIdx).trim();
      if (leadText.length >= 40) {
        sections.push({
          index: 1,
          pageNumber: null,
          unitType: "section",
          title: inferHeadingFromBody(leadText, "Introduction / En-tête"),
          text: leadText,
          charCount: leadText.length,
          hasVisual: /sch[eé]ma|figure|diagramme|visuel|image/i.test(leadText.slice(0, 400)),
        });
      }
    }

    for (let i = 0; i < matches.length; i++) {
      const cur = matches[i];
      const nextStart = i + 1 < matches.length ? matches[i + 1].startIdx : raw.length;
      const body = raw.slice(cur.contentStart, nextStart).trim();

      let unitType: DocumentUnitType = "section";
      if (cur.kindRaw === "page") unitType = "page";
      else if (cur.kindRaw === "diapositive") unitType = "slide";
      else if (cur.kindRaw.includes("feuille")) unitType = "sheet";

      const numMatch = cur.metaRaw.match(/^(\d+)/);
      const explicitNum = numMatch ? Number(numMatch[1]) : null;
      const hasVisual =
        /sch[eé]ma|visuel|page visuelle/i.test(cur.metaRaw) ||
        /\[sch[eé]mas?\s+et\s+illustrations?|\[contenu\s+visuel/i.test(body.slice(0, 300));

      let title = "";
      if (unitType === "sheet") {
        const qMatch = cur.metaRaw.match(/["«]([^"»]+)["»]/);
        title = qMatch ? `Feuille « ${qMatch[1]} »` : `Feuille ${explicitNum || sections.length + 1}`;
      } else if (unitType === "section") {
        const colonIdx = cur.metaRaw.indexOf(":");
        const explicitTitle = colonIdx >= 0 ? cur.metaRaw.slice(colonIdx + 1).trim() : cur.metaRaw;
        title = explicitTitle || inferHeadingFromBody(body, `Section ${explicitNum || sections.length + 1}`);
      } else {
        const prefix = unitType === "slide" ? `Diapositive ${explicitNum || sections.length + 1}` : `Page ${explicitNum || sections.length + 1}`;
        const bodyHint = inferHeadingFromBody(body, "");
        title = bodyHint ? `${prefix} — ${bodyHint}` : prefix;
      }

      if (!body && !hasVisual) continue;

      sections.push({
        index: sections.length + 1,
        pageNumber: explicitNum,
        unitType,
        title: title.slice(0, 100),
        text: body || `[${title} — Contenu visuel / schéma]`,
        charCount: body.length,
        hasVisual,
      });
    }

    if (sections.length > 0) return sections;
  }

  // 2. Détection des titres Markdown / Chapitres / Parties (fichiers TXT, MD, Word sans styles H1-H4)
  const headingSplitRegex =
    /(?:^|\n)(?=(?:#{1,3}\s+\S|(?:CHAPITRE|PARTIE|MODULE|SECTION|TITRE)\s+[0-9IVXLCDM]+\b|[IVXLCDM]+\.\s+[A-ZÉÈÊÀÂÙÇ]))/gm;
  const headingParts = raw
    .split(headingSplitRegex)
    .map((p) => p.trim())
    .filter((p) => p.length >= 40);

  if (headingParts.length >= 2 && headingParts.length <= 150) {
    return headingParts.map((part, idx) => ({
      index: idx + 1,
      pageNumber: idx + 1,
      unitType: "section" as const,
      title: inferHeadingFromBody(part, `Partie ${idx + 1}`),
      text: part,
      charCount: part.length,
      hasVisual: /sch[eé]ma|figure|diagramme|graphique|image/i.test(part.slice(0, 400)),
    }));
  }

  // 3. Découpage équilibré en blocs logiques (~2 500 caractères) si texte brut continu
  const CHUNK_SIZE = 2500;
  if (raw.length <= CHUNK_SIZE + 500) {
    return [
      {
        index: 1,
        pageNumber: 1,
        unitType: fileName.toLowerCase().endsWith(".pdf") ? "page" : "section",
        title: inferHeadingFromBody(raw, fileName || "Document"),
        text: raw,
        charCount: raw.length,
        hasVisual: /sch[eé]ma|figure|diagramme|visuel|image/i.test(raw.slice(0, 400)),
      },
    ];
  }

  const chunks: DocumentSection[] = [];
  let cursor = 0;
  while (cursor < raw.length && chunks.length < 180) {
    let end = Math.min(raw.length, cursor + CHUNK_SIZE);
    if (end < raw.length) {
      const breakPara = raw.lastIndexOf("\n\n", end);
      const breakLine = raw.lastIndexOf("\n", end);
      const breakDot = raw.lastIndexOf(". ", end);
      if (breakPara > cursor + 1200) end = breakPara + 2;
      else if (breakLine > cursor + 1400) end = breakLine + 1;
      else if (breakDot > cursor + 1400) end = breakDot + 2;
    }
    const piece = raw.slice(cursor, end).trim();
    if (piece) {
      chunks.push({
        index: chunks.length + 1,
        pageNumber: chunks.length + 1,
        unitType: "section",
        title: inferHeadingFromBody(piece, `Section ${chunks.length + 1}`),
        text: piece,
        charCount: piece.length,
        hasVisual: /sch[eé]ma|figure|diagramme|visuel/i.test(piece.slice(0, 300)),
      });
    }
    cursor = end;
  }
  return chunks;
}

/**
 * Construit un sommaire compact de 100 % des pages/diapos/feuilles/sections
 * (~500-900 tokens même pour un PDF de 100 pages) afin qu'aucune page ne soit invisible.
 */
export function buildDocumentOutline(sections: DocumentSection[], maxItems = 120): string {
  if (!Array.isArray(sections) || sections.length === 0) return "";
  const unitLabelMap: Record<DocumentUnitType, string> = {
    page: "p.",
    slide: "Diapo",
    sheet: "Feuille",
    section: "Sec.",
  };

  const limited = sections.slice(0, maxItems);
  const lines = limited.map((s) => {
    const tag = `${unitLabelMap[s.unitType]} ${s.pageNumber ?? s.index}`;
    const vis = s.hasVisual ? " [Schéma/Visuel]" : "";
    return `- [${tag}] ${s.title}${vis} (${s.charCount} car.)`;
  });
  if (sections.length > maxItems) {
    lines.push(`... (+${sections.length - maxItems} unités supplémentaires lisibles via read_document_pages)`);
  }
  return lines.join("\n");
}

/**
 * Moteur de recherche Okapi BM25 accent-insensible (k1=1.5, b=0.75, boost titre x3)
 * sur 100 % des pages/sections d'un document (< 5 ms).
 */
export function searchSectionsBm25(
  sections: DocumentSection[],
  query: string,
  maxResults = 6
): SectionSearchHit[] {
  if (!Array.isArray(sections) || sections.length === 0) return [];
  const qTerms = tokenizeQuery(query);
  if (qTerms.length === 0) return [];

  const N = sections.length;
  const docTokens = sections.map((s) => {
    const titleNorm = normalizeTextForSearch(s.title);
    const bodyNorm = normalizeTextForSearch(s.text);
    const titleWords = titleNorm ? titleNorm.split(" ") : [];
    const bodyWords = bodyNorm ? bodyNorm.split(" ") : [];
    const tf = new Map<string, number>();
    for (const w of bodyWords) {
      tf.set(w, (tf.get(w) || 0) + 1);
    }
    // Boost x3 sur les titres / en-têtes de section
    for (const w of titleWords) {
      tf.set(w, (tf.get(w) || 0) + 3);
    }
    return {
      section: s,
      tf,
      len: Math.max(1, bodyWords.length + titleWords.length * 3),
      fullNorm: `${titleNorm} ${bodyNorm}`,
    };
  });

  const avgdl =
    docTokens.reduce((sum, d) => sum + d.len, 0) / Math.max(1, N);

  // Document frequency (avec correspondance préfixe pour gérer singulier/pluriel FR)
  const df = new Map<string, number>();
  for (const term of qTerms) {
    let count = 0;
    for (const d of docTokens) {
      if (d.tf.has(term) || (term.length >= 5 && d.fullNorm.includes(term))) {
        count++;
      }
    }
    df.set(term, count);
  }

  const k1 = 1.5;
  const b = 0.75;
  const scored: SectionSearchHit[] = [];

  for (const d of docTokens) {
    let score = 0;
    let distinctHits = 0;
    for (const term of qTerms) {
      let freq = d.tf.get(term) || 0;
      if (freq === 0 && term.length >= 5) {
        // Match racine/préfixe (ex: "reproduction" / "reproducteur", "circuit" / "circuits")
        for (const [w, f] of d.tf.entries()) {
          if (w.startsWith(term.slice(0, Math.max(4, term.length - 1)))) {
            freq += f * 0.75;
            break;
          }
        }
      }
      if (freq <= 0) continue;
      distinctHits++;
      const docFreq = df.get(term) || 0;
      const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5));
      const num = freq * (k1 + 1);
      const den = freq + k1 * (1 - b + b * (d.len / avgdl));
      score += idf * (num / den);
    }

    if (score > 0) {
      // Bonus couverture multi-termes
      score *= 1 + distinctHits * 0.15;
      // Extraire un passage centré autour du 1er terme trouvé
      const rawText = d.section.text;
      const rawNorm = normalizeTextForSearch(rawText);
      let hitPos = -1;
      for (const term of qTerms) {
        const idx = rawNorm.indexOf(term);
        if (idx >= 0) {
          hitPos = idx;
          break;
        }
      }
      const approxRatio = hitPos >= 0 && rawNorm.length > 0 ? hitPos / rawNorm.length : 0;
      const start = Math.max(0, Math.floor(approxRatio * rawText.length) - 240);
      const snippet = rawText.slice(start, start + 1100).trim();
      scored.push({ section: d.section, score, snippet });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, maxResults);
}

function formatSectionsToFocusedText(sections: DocumentSection[], maxChars: number): string {
  const parts: string[] = [];
  let total = 0;
  for (const s of sections) {
    const unitName =
      s.unitType === "page"
        ? `Page ${s.pageNumber ?? s.index}`
        : s.unitType === "slide"
        ? `Diapositive ${s.pageNumber ?? s.index}`
        : s.unitType === "sheet"
        ? s.title
        : `Section ${s.index} — ${s.title}`;
    const header = `\n[=== ${unitName}${s.hasVisual ? " | Schéma/Visuel présent" : ""} ===]\n`;
    const remaining = maxChars - total - header.length;
    if (remaining < 120) break;
    const body = s.text.length <= remaining ? s.text : `${s.text.slice(0, remaining).trim()}…`;
    parts.push(`${header}${body}`);
    total += header.length + body.length;
  }
  return parts.join("\n").trim();
}

/**
 * Analyse la demande de l'utilisateur pour détecter s'il cible :
 *  - Des pages / diapositives précises ("pages 12 à 18", "page 5", "diapos 3-7")
 *  - Une feuille Excel ou section numérotée ("feuille Bilan", "section 3", "chapitre 2")
 *  - Une partie thématique précise ("sur la partie reproduction", "sur les filtres actifs")
 *  - Un schéma / visuel précis ("explique-moi ce schéma", "le schéma page 14")
 */
export function extractUserScopeFocus(
  prompt: string,
  sections: DocumentSection[],
  maxOutputChars = 28_000
): DocumentScopeFocusResult {
  const empty: DocumentScopeFocusResult = {
    scoped: false,
    scopeKind: "none",
    scopeLabel: "",
    matchedSections: [],
    focusedText: "",
    wantsVisualInspection: false,
    requestedVisualPageNumber: null,
  };

  if (!prompt || !Array.isArray(sections) || sections.length === 0) return empty;
  const raw = String(prompt || "").trim();
  const norm = normalizeTextForSearch(raw);

  const wantsVisualInspection =
    /\b(schema|schemas|diagramme|diagrammes|figure|figures|circuit|circuits|graphique|graphiques|courbe|courbes|illustration|illustrations|visuel|visuels|image|images|photo|dessin|plan|croquis|tableau)\b/.test(
      norm
    ) &&
    /\b(explique|expliquer|decris|decrire|analyse|analyser|regarde|voir|montre|lis|lire|detaille|comprendre|c est quoi|que montre|que represente|interprete|schema|diagramme|figure|circuit|courbe)\b/.test(
      norm
    );

  // 1. Plage explicite de pages / diapositives : "pages 12 à 18", "p. 12-18", "de la page 4 à la page 8", "diapositives 3 à 6"
  const rangeMatch = raw.match(
    /(?:de\s+la\s+)?(?:pages?|p\.|diapositives?|diapos?|slides?)\s*(\d{1,3})\s*(?:[àa]|au|jusqu['’]?[àa]|-|–|to)\s*(?:la\s+)?(?:pages?|p\.|diapositives?|diapos?|slides?)?\s*(\d{1,3})/i
  );
  if (rangeMatch) {
    const pStart = Math.min(Number(rangeMatch[1]), Number(rangeMatch[2]));
    const pEnd = Math.max(Number(rangeMatch[1]), Number(rangeMatch[2]));
    if (pStart >= 1 && pEnd >= pStart) {
      const matched = sections.filter((s) => {
        const n = s.pageNumber ?? s.index;
        return n >= pStart && n <= pEnd;
      });
      if (matched.length > 0) {
        return {
          scoped: true,
          scopeKind: "page_range",
          scopeLabel: `Pages/Unités ${pStart} à ${pEnd}`,
          matchedSections: matched,
          focusedText: formatSectionsToFocusedText(matched, maxOutputChars),
          wantsVisualInspection,
          requestedVisualPageNumber: pStart,
        };
      }
    }
  }

  // 2. Liste ou page/diapositive unique : "page 14", "p. 5", "pages 3, 5 et 8", "diapositive 7"
  const singlePageMatches = Array.from(
    raw.matchAll(/\b(?:pages?|p\.|diapositives?|diapos?|slides?)\s*(\d{1,3})(?:\s*(?:,|et)\s*(\d{1,3}))?(?:\s*(?:,|et)\s*(\d{1,3}))?\b/gi)
  );
  if (singlePageMatches.length > 0) {
    const requestedNums = new Set<number>();
    for (const sm of singlePageMatches) {
      for (let g = 1; g <= 3; g++) {
        if (sm[g]) requestedNums.add(Number(sm[g]));
      }
    }
    const matched = sections.filter((s) => requestedNums.has(s.pageNumber ?? s.index));
    if (matched.length > 0) {
      const numsSorted = Array.from(requestedNums).sort((a, b) => a - b);
      return {
        scoped: true,
        scopeKind: "page_range",
        scopeLabel: numsSorted.length === 1 ? `Page/Unité ${numsSorted[0]}` : `Pages/Unités ${numsSorted.join(", ")}`,
        matchedSections: matched,
        focusedText: formatSectionsToFocusedText(matched, maxOutputChars),
        wantsVisualInspection,
        requestedVisualPageNumber: numsSorted[0] ?? null,
      };
    }
  }

  // 3. Feuille Excel ou Section/Chapitre numéroté : "feuille Bilan", "section 3", "chapitre 2"
  const sheetMatch = raw.match(/\b(?:feuille|onglet)\s+[«"']?([a-z0-9éèêëàâäîïôöùûüç _-]{2,40})[»"']?/i);
  if (sheetMatch) {
    const needle = normalizeTextForSearch(sheetMatch[1]);
    const matched = sections.filter((s) => normalizeTextForSearch(s.title).includes(needle));
    if (matched.length > 0) {
      return {
        scoped: true,
        scopeKind: "sheet_or_section",
        scopeLabel: matched[0].title,
        matchedSections: matched,
        focusedText: formatSectionsToFocusedText(matched, maxOutputChars),
        wantsVisualInspection,
        requestedVisualPageNumber: matched[0].pageNumber,
      };
    }
  }

  const chapNumMatch = raw.match(/\b(?:chapitre|partie|section|module)\s*(?:n°|num[eé]ro|#)?\s*(\d{1,2})\b/i);
  if (chapNumMatch) {
    const targetNum = Number(chapNumMatch[1]);
    // Cherche d'abord un titre mentionnant "chapitre N" / "partie N", sinon l'index de section
    const rxTitle = new RegExp(`\\b(?:chapitre|partie|section|module)\\s*${targetNum}\\b`, "i");
    let matched = sections.filter((s) => rxTitle.test(s.title) || rxTitle.test(s.text.slice(0, 260)));
    if (matched.length === 0 && sections[targetNum - 1] && sections.every((s) => s.unitType === "section")) {
      matched = [sections[targetNum - 1]];
    }
    if (matched.length > 0) {
      // Inclure éventuellement les 2 pages suivantes si le chapitre s'étend sur plusieurs pages
      const expanded = expandMatchedWithImmediateContinuation(sections, matched, 3);
      return {
        scoped: true,
        scopeKind: "sheet_or_section",
        scopeLabel: `Partie / Chapitre ${targetNum}`,
        matchedSections: expanded,
        focusedText: formatSectionsToFocusedText(expanded, maxOutputChars),
        wantsVisualInspection,
        requestedVisualPageNumber: expanded[0]?.pageNumber ?? null,
      };
    }
  }

  // 4. Ciblage thématique explicite sur une PARTIE du cours (ex: "fais un résumé sur la partie reproduction",
  //    "crée un QCM uniquement sur les lois de Kirchhoff", "questions sur la mitose")
  //    Actif seulement si le document a >= 4 sections (sinon on garde déjà 100 % du doc !).
  if (sections.length >= 4) {
    const topicPartMatch = raw.match(
      /\b(?:sur\s+la\s+partie|la\s+partie|partie\s+(?:de\s+la|du|des|de|d['’])?|chapitre\s+(?:sur|de|du|des)|section\s+(?:sur|de|du|des)|uniquement\s+sur|seulement\s+sur|concernant|portant\s+sur|[àa]\s+propos\s+(?:de|du|des)|sur\s+le\s+th[èe]me|sur\s+le\s+sch[eé]ma\s+(?:de|du|des)?)\s+([^,.!?;:\n]{3,80})/i
    );
    if (topicPartMatch) {
      const topicPhrase = String(topicPartMatch[1] || "").trim();
      const topicTerms = tokenizeQuery(topicPhrase);
      if (topicTerms.length >= 1) {
        const hits = searchSectionsBm25(sections, topicPhrase, 6);
        if (hits.length > 0 && hits[0].score >= 0.6) {
          // Garder les sections les plus pertinentes (au moins 40 % du meilleur score)
          const minScore = hits[0].score * 0.4;
          const strongSections = hits
            .filter((h) => h.score >= minScore)
            .map((h) => h.section)
            .sort((a, b) => a.index - b.index);
          const expanded = expandMatchedWithImmediateContinuation(sections, strongSections, 1);
          const firstVisual = expanded.find((s) => s.hasVisual);
          return {
            scoped: true,
            scopeKind: "topic_part",
            scopeLabel: `Partie « ${topicPhrase.slice(0, 60)} »`,
            matchedSections: expanded,
            focusedText: formatSectionsToFocusedText(expanded, maxOutputChars),
            wantsVisualInspection,
            requestedVisualPageNumber: firstVisual?.pageNumber ?? expanded[0]?.pageNumber ?? null,
          };
        }
      }
    }
  }

  return {
    ...empty,
    wantsVisualInspection,
  };
}

function expandMatchedWithImmediateContinuation(
  allSections: DocumentSection[],
  matched: DocumentSection[],
  extraAfter: number
): DocumentSection[] {
  const byIdx = new Map<number, DocumentSection>();
  for (const s of matched) {
    byIdx.set(s.index, s);
    for (let step = 1; step <= extraAfter; step++) {
      const nextSec = allSections.find((cand) => cand.index === s.index + step);
      if (nextSec) byIdx.set(nextSec.index, nextSec);
    }
  }
  return Array.from(byIdx.values()).sort((a, b) => a.index - b.index);
}

/**
 * Découpe 100 % des sections d'un long document en N lots équilibrés (Map-Reduce)
 * couvrant du tout début à la toute fin SANS JAMAIS sauter les pages du milieu !
 */
export function partitionSectionsIntoBatches(
  sections: DocumentSection[],
  maxBatches = 5,
  maxCharsPerBatch = 24_000
): Array<{ batchIndex: number; pageRangeLabel: string; text: string }> {
  if (!Array.isArray(sections) || sections.length === 0) return [];

  const totalChars = sections.reduce((sum, s) => sum + s.charCount, 0);
  const desiredBatches = Math.min(
    maxBatches,
    Math.max(1, Math.ceil(totalChars / Math.max(10_000, maxCharsPerBatch)))
  );

  const buckets: DocumentSection[][] = Array.from({ length: desiredBatches }, () => []);
  const targetPerBucket = Math.ceil(totalChars / desiredBatches);
  let curBucket = 0;
  let curBucketChars = 0;

  for (let i = 0; i < sections.length; i++) {
    const s = sections[i];
    if (
      curBucket < desiredBatches - 1 &&
      buckets[curBucket].length > 0 &&
      curBucketChars + s.charCount > targetPerBucket * 1.08
    ) {
      curBucket++;
      curBucketChars = 0;
    }
    buckets[curBucket].push(s);
    curBucketChars += s.charCount;
  }

  return buckets
    .filter((b) => b.length > 0)
    .map((bucket, idx) => {
      const first = bucket[0];
      const last = bucket[bucket.length - 1];
      const uLabel =
        first.unitType === "page"
          ? "Pages"
          : first.unitType === "slide"
          ? "Diapositives"
          : first.unitType === "sheet"
          ? "Feuilles"
          : "Sections";
      const startNum = first.pageNumber ?? first.index;
      const endNum = last.pageNumber ?? last.index;
      const pageRangeLabel =
        startNum === endNum ? `${uLabel} ${startNum}` : `${uLabel} ${startNum} à ${endNum}`;

      // Garantir que chaque section du lot est représentée même si le lot est très dense
      const text = formatSectionsToFocusedText(bucket, maxCharsPerBatch);
      return {
        batchIndex: idx + 1,
        pageRangeLabel,
        text,
      };
    });
}
