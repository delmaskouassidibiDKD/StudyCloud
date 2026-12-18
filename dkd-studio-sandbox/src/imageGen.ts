import { Env } from "./types";

function uint8ToBase64(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export type VerifiedImageExt = "jpg" | "png" | "webp";

/**
 * Inspecte les magic bytes réels d'un tampon binaire pour garantir qu'il s'agit
 * bien d'une image JPEG, PNG ou WebP valide (rejette tout JSON/HTML d'erreur HTTP).
 */
export function detectImageMagicExt(bytes: Uint8Array): VerifiedImageExt | null {
  if (!bytes || bytes.byteLength < 12) return null;
  // JPEG : FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "jpg";
  }
  // PNG : 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "png";
  }
  // WEBP : "RIFF" .... "WEBP"
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "webp";
  }
  return null;
}

export function stripDataUrlBase64Prefix(raw: string): string {
  return String(raw || "")
    .trim()
    .replace(/^data:image\/[a-z0-9.+-]+;base64,/i, "")
    .replace(/\s+/g, "");
}

function decodeBase64HeaderBytes(cleanB64: string): Uint8Array | null {
  try {
    const sample = cleanB64.slice(0, 24);
    const padLen = (4 - (sample.length % 4)) % 4;
    const bin = atob(sample + "=".repeat(padLen));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

async function streamToUint8(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      total += value.byteLength;
    }
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return merged;
}

export async function extractVerifiedImageBase64(
  res: any
): Promise<{ base64: string; ext: VerifiedImageExt } | null> {
  if (!res) return null;
  if (typeof res?.image === "string" && res.image.length > 100) {
    const cleanB64 = stripDataUrlBase64Prefix(res.image);
    const hdr = decodeBase64HeaderBytes(cleanB64);
    const ext = hdr ? detectImageMagicExt(hdr) : null;
    if (!ext) return null;
    return { base64: cleanB64, ext };
  }
  if (res instanceof Response) {
    if (!res.ok) return null;
    const ct = String(res.headers.get("content-type") || "").toLowerCase();
    if (ct && !ct.startsWith("image/") && !ct.includes("octet-stream")) return null;
    const ab = await res.arrayBuffer();
    if (ab.byteLength <= 100) return null;
    const bytes = new Uint8Array(ab);
    const ext = detectImageMagicExt(bytes);
    if (!ext) return null;
    return { base64: uint8ToBase64(bytes), ext };
  }
  if (res instanceof ReadableStream) {
    const bytes = await streamToUint8(res);
    if (bytes.byteLength <= 100) return null;
    const ext = detectImageMagicExt(bytes);
    if (!ext) return null;
    return { base64: uint8ToBase64(bytes), ext };
  }
  if (res instanceof Uint8Array || res instanceof ArrayBuffer) {
    const bytes = res instanceof Uint8Array ? res : new Uint8Array(res);
    if (bytes.byteLength <= 100) return null;
    const ext = detectImageMagicExt(bytes);
    if (!ext) return null;
    return { base64: uint8ToBase64(bytes), ext };
  }
  return null;
}

async function runAiWithTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Timeout génération image (${Math.round(timeoutMs / 1000)}s)`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Génère une vraie image haute qualité via Cloudflare Workers AI avec chaîne de secours 3 niveaux :
 *  1. `@cf/black-forest-labs/flux-1-schnell`
 *  2. `@cf/bytedance/stable-diffusion-xl-lightning`
 *  3. `@cf/stabilityai/stable-diffusion-xl-base-1.0`
 */
export async function generateWorkspaceImageBase64(
  env: Env,
  prompt: string,
  size?: { width: number; height: number },
  style: "photo" | "illustration" | "infographic" = "photo",
  options?: { skipSlowFallback?: boolean; timeoutMs?: number }
): Promise<{ ok: boolean; base64: string; ext: VerifiedImageExt; modelUsed?: string; error?: string }> {
  if (!env.AI) {
    return { ok: false, base64: "", ext: "jpg", error: "Binding Workers AI indisponible." };
  }
  const cleanPrompt = String(prompt || "")
    .replace(/[\r\n]+/g, " ")
    .replace(/\[-{2,}\s*Page\s*\d+\s*\/\s*\d+\s*-{2,}\]/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 1800);
  if (!cleanPrompt) {
    return { ok: false, base64: "", ext: "jpg", error: "Description d'image vide." };
  }

  const targetW = Math.min(1536, Math.max(512, Number(size?.width) || (style === "infographic" ? 1024 : 1024)));
  const targetH = Math.min(1536, Math.max(512, Number(size?.height) || (style === "infographic" ? 1408 : 1024)));

  if (style === "infographic") {
    const posterPrompt = `${cleanPrompt}. Complete illustrated educational infographic poster on a clean bright warm-white cream paper background, crisp flat editorial vector illustration style, friendly little drawn characters explaining concepts, clear visual diagrams, colorful arrows and numbered zones, bold legible short headings, balanced magazine layout, high resolution, sharp details, no dark background, no watermark`;

    const buildFlux2Multipart = () => {
      const form = new FormData();
      form.append("prompt", posterPrompt);
      form.append("width", String(targetW));
      form.append("height", String(targetH));
      form.append("steps", "20");
      const req = new Request("http://internal", { method: "POST", body: form });
      return {
        multipart: {
          body: req.body,
          contentType: req.headers.get("content-type") || "multipart/form-data",
        },
      };
    };

    const infographicAttempts: Array<{ model: string; buildPayload: () => any; timeoutMs: number }> = [
      {
        model: "@cf/leonardo/lucid-origin",
        buildPayload: () => ({
          prompt: posterPrompt,
          width: targetW,
          height: targetH,
          num_steps: 20,
          guidance: 5.5,
        }),
        timeoutMs: 36_000,
      },
      {
        model: "@cf/black-forest-labs/flux-2-dev",
        buildPayload: buildFlux2Multipart,
        timeoutMs: 36_000,
      },
      {
        model: "@cf/black-forest-labs/flux-1-schnell",
        buildPayload: () => ({
          prompt: posterPrompt.slice(0, 1200),
          steps: 4,
        }),
        timeoutMs: 20_000,
      },
    ];

    let lastErr = "Aucune affiche infographique valide retournée par Cloudflare Workers AI.";
    for (const att of infographicAttempts) {
      try {
        const res: any = await runAiWithTimeout(env.AI.run(att.model as any, att.buildPayload()), att.timeoutMs);
        const extracted = await extractVerifiedImageBase64(res);
        if (extracted) {
          return { ok: true, base64: extracted.base64, ext: extracted.ext, modelUsed: att.model };
        }
      } catch (err: any) {
        lastErr = err?.message || lastErr;
      }
    }
    return { ok: false, base64: "", ext: "png", error: lastErr };
  }

  const styledPrompt =
    style === "illustration"
      ? `${cleanPrompt}, modern clean flat editorial vector illustration, vibrant harmonious colors, crisp geometric icons and visual diagrams, bright studio lighting, no watermark`
      : `${cleanPrompt}, clean modern commercial photography, crisp lighting, high resolution, sharp details, no text watermark`;

  const buildFlux2TextMultipart = (promptText: string, w: number, h: number, steps?: number) => {
    const form = new FormData();
    form.append("prompt", promptText);
    form.append("width", String(w));
    form.append("height", String(h));
    if (steps) form.append("steps", String(steps));
    const req = new Request("http://internal", { method: "POST", body: form });
    return {
      multipart: {
        body: req.body,
        contentType: req.headers.get("content-type") || "multipart/form-data",
      },
    };
  };

  const fluxTimeout = options?.timeoutMs || (style === "illustration" ? 20_000 : 26_000);
  const attempts: Array<{ model: string; buildPayload: () => any; timeoutMs: number }> = [
    {
      model: "@cf/black-forest-labs/flux-1-schnell",
      buildPayload: () => ({
        prompt: styledPrompt,
        // FLUX.1-schnell est distillé pour 4 étapes : qualité quasi identique à 6 étapes mais ~33 % plus rapide
        steps: style === "illustration" ? 4 : 5,
      }),
      timeoutMs: fluxTimeout,
    },
  ];

  if (!options?.skipSlowFallback) {
    attempts.push(
      {
        model: "@cf/black-forest-labs/flux-2-klein-9b",
        buildPayload: () => buildFlux2TextMultipart(styledPrompt, targetW, targetH),
        timeoutMs: 32_000,
      },
      {
        model: "@cf/leonardo/lucid-origin",
        buildPayload: () => ({
          prompt: styledPrompt,
          width: 1024,
          height: 1024,
          num_steps: 16,
          guidance: 4.5,
        }),
        timeoutMs: 32_000,
      },
      {
        model: "@cf/bytedance/stable-diffusion-xl-lightning",
        buildPayload: () => ({
          prompt: styledPrompt.slice(0, 1000),
        }),
        timeoutMs: 24_000,
      }
    );
  }

  let lastErr = "Aucune image valide retournée par Workers AI.";
  for (const att of attempts) {
    try {
      const res: any = await runAiWithTimeout(env.AI.run(att.model as any, att.buildPayload()), att.timeoutMs);
      const extracted = await extractVerifiedImageBase64(res);
      if (extracted) {
        return { ok: true, base64: extracted.base64, ext: extracted.ext, modelUsed: att.model };
      }
    } catch (err: any) {
      lastErr = err?.message || lastErr;
    }
  }

  return { ok: false, base64: "", ext: "png", error: lastErr };
}

function base64ToUint8(cleanB64: string): Uint8Array | null {
  try {
    const bin = atob(cleanB64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

/**
 * Amélioration / retouche d'une photo existante (image -> image) via Cloudflare Workers AI :
 * Les modèles FLUX.2 (`flux-2-klein-9b`, `flux-2-klein-4b`, `flux-2-dev`) exigent impérativement
 * un corps `multipart/form-data` avec `input_image_0` en Blob binaire (selon la spec Cloudflare Workers AI),
 * avec repli JSON `stable-diffusion-v1-5-img2img` si nécessaire.
 */
export async function enhanceWorkspaceImageBase64(
  env: Env,
  imageBase64: string,
  prompt: string
): Promise<{ ok: boolean; base64: string; ext: VerifiedImageExt; modelUsed?: string; error?: string }> {
  if (!env.AI) {
    return { ok: false, base64: "", ext: "jpg", error: "Binding Workers AI indisponible." };
  }
  const cleanB64 = stripDataUrlBase64Prefix(String(imageBase64 || ""));
  if (cleanB64.length < 100) {
    return { ok: false, base64: "", ext: "jpg", error: "Image source illisible." };
  }
  const imageBytes = base64ToUint8(cleanB64);
  if (!imageBytes || imageBytes.byteLength < 64) {
    return { ok: false, base64: "", ext: "jpg", error: "Image source invalide." };
  }
  const detectedExt = detectImageMagicExt(imageBytes) || "jpg";
  const mime = detectedExt === "png" ? "image/png" : detectedExt === "webp" ? "image/webp" : "image/jpeg";

  const cleanPrompt =
    String(prompt || "").trim().slice(0, 520) ||
    "Enhance this photo from image 0: sharper details, balanced natural colors, improved lighting and clarity, strictly preserve the exact same subject, face, composition and identity.";

  const buildFlux2EnhanceMultipart = (includeSteps?: number) => {
    const form = new FormData();
    form.append("prompt", cleanPrompt);
    const exactBuffer = imageBytes.buffer.slice(
      imageBytes.byteOffset,
      imageBytes.byteOffset + imageBytes.byteLength
    ) as ArrayBuffer;
    form.append("input_image_0", new Blob([exactBuffer], { type: mime }), `source.${detectedExt}`);
    form.append("width", "1024");
    form.append("height", "1024");
    if (includeSteps) form.append("steps", String(includeSteps));
    const req = new Request("http://internal", { method: "POST", body: form });
    return {
      multipart: {
        body: req.body,
        contentType: req.headers.get("content-type") || "multipart/form-data",
      },
    };
  };

  const attempts: Array<{ model: string; buildPayload: () => any; timeoutMs: number }> = [
    {
      model: "@cf/black-forest-labs/flux-2-klein-9b",
      buildPayload: () => buildFlux2EnhanceMultipart(),
      timeoutMs: 42_000,
    },
    {
      model: "@cf/black-forest-labs/flux-2-klein-4b",
      buildPayload: () => buildFlux2EnhanceMultipart(),
      timeoutMs: 38_000,
    },
    {
      model: "@cf/black-forest-labs/flux-2-dev",
      buildPayload: () => buildFlux2EnhanceMultipart(18),
      timeoutMs: 45_000,
    },
    {
      model: "@cf/runwayml/stable-diffusion-v1-5-img2img",
      buildPayload: () => ({
        prompt: cleanPrompt,
        image_b64: cleanB64,
        strength: 0.35,
        guidance: 7.5,
        num_steps: 20,
      }),
      timeoutMs: 36_000,
    },
  ];

  let lastErr = "Aucune image améliorée retournée par Workers AI.";
  for (const att of attempts) {
    try {
      const res: any = await runAiWithTimeout(env.AI.run(att.model as any, att.buildPayload()), att.timeoutMs);
      const extracted = await extractVerifiedImageBase64(res);
      if (extracted) {
        return { ok: true, base64: extracted.base64, ext: extracted.ext, modelUsed: att.model };
      }
    } catch (err: any) {
      lastErr = err?.message || lastErr;
    }
  }
  return { ok: false, base64: "", ext: "jpg", error: lastErr };
}

const IMAGE_QUERY_STOPWORDS = new Set([
  "les", "des", "une", "pour", "avec", "dans", "sur", "par", "que", "qui", "quoi",
  "est", "sont", "etre", "faire", "fait", "cree", "creer", "genere", "generer",
  "image", "photo", "visuel", "illustration", "fichier", "document", "rapport", "cours", "page",
  "mon", "ton", "son", "mes", "tes", "ses", "nos", "vos", "leur", "leurs", "ceci",
  "cela", "cette", "cet", "ces", "tout", "tous", "toute", "toutes", "plus", "moins",
  "tres", "bien", "comme", "aussi", "mais", "donc", "alors", "puis", "entre", "vers",
  "the", "and", "for", "with", "from", "that", "this", "about", "into", "create",
]);

function normalizeSearchToken(raw: string): string {
  return String(raw || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeFrenchStem(token: string): string {
  const clean = normalizeSearchToken(token).replace(/\s+/g, "");
  if (clean.length >= 5 && clean.endsWith("aux")) return `${clean.slice(0, -3)}au`;
  if (clean.length >= 5 && clean.endsWith("eux")) return clean.slice(0, -1);
  if (clean.length >= 4 && clean.endsWith("es")) return clean.slice(0, -1);
  if (clean.length >= 4 && (clean.endsWith("s") || clean.endsWith("x"))) return clean.slice(0, -1);
  return clean;
}

export function extractRelevantDocExcerptsDetailed(
  fileContext: string,
  userRequest: string,
  maxChars = 6500
): { excerpt: string; matchCount: number; matchedKeywords: string[] } {
  const cleaned = String(fileContext || "")
    .replace(/\[-{2,}\s*Page\s*\d+\s*\/\s*\d+\s*-{2,}\]/gi, "\n\n")
    .replace(/\bPage\s+\d+\s*(?:\/|sur)\s*\d+\b/gi, " ")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (!cleaned) return { excerpt: "", matchCount: 0, matchedKeywords: [] };

  // Découper en blocs lisibles de ~350–650 caractères
  const rawBlocks = cleaned
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter((b) => b.length >= 20);

  const chunks: string[] = [];
  for (const block of rawBlocks) {
    if (block.length <= 680) {
      chunks.push(block);
    } else {
      for (let i = 0; i < block.length; i += 520) {
        const piece = block.slice(i, i + 600).trim();
        if (piece.length >= 20) chunks.push(piece);
      }
    }
  }
  if (chunks.length === 0) return { excerpt: cleaned.slice(0, maxChars), matchCount: 0, matchedKeywords: [] };

  const queryRawTokens = Array.from(
    new Set(
      normalizeSearchToken(userRequest)
        .split(" ")
        .filter((w) => w.length >= 3 && !IMAGE_QUERY_STOPWORDS.has(w))
    )
  );
  const queryEntries = queryRawTokens.map((raw) => ({
    raw,
    stem: normalizeFrenchStem(raw),
  }));

  const isBoilerplateCover = (text: string): boolean => {
    const norm = normalizeSearchToken(text);
    const boilerplateHits = [
      "table des matieres",
      "sommaire",
      "annee academique",
      "annee universitaire",
      "ministere de l",
      "republique de",
      "faculte des",
      "departement de",
      "tous droits reserves",
      "isbn",
      "copyright",
      "remerciements",
      "dedicace",
    ].filter((kw) => norm.includes(kw)).length;
    return boilerplateHits >= 2 || (norm.length < 180 && boilerplateHits >= 1);
  };

  const matchedKeywordSet = new Set<string>();
  const scored = chunks.map((text, idx) => {
    const norm = normalizeSearchToken(text);
    const chunkWords = norm.split(" ").filter((w) => w.length >= 3);
    const chunkStems = new Set(chunkWords.map(normalizeFrenchStem));

    let distinctHits = 0;
    let score = 0;
    for (const q of queryEntries) {
      const matched =
        norm.includes(q.raw) ||
        (q.stem.length >= 3 && (chunkStems.has(q.stem) || norm.includes(q.stem)));
      if (matched) {
        distinctHits += 1;
        matchedKeywordSet.add(q.raw);
        score += q.stem.length >= 6 ? 7 : 5;
      }
    }
    // Bonus massif quand PLUSIEURS mots clés de la description apparaissent ensemble (ex: "coffret" + "poteau")
    if (distinctHits >= 2) {
      score += distinctHits * 15;
    }
    if (isBoilerplateCover(text)) {
      score -= 10;
    }
    return { idx, text, distinctHits, score };
  });

  const matchingChunks = scored
    .filter((s) => s.distinctHits > 0)
    .sort((a, b) => b.score - a.score || b.distinctHits - a.distinctHits || a.idx - b.idx);

  const selectedIndices = new Set<number>();
  let total = 0;

  const isUnrelatedSectionBoundary = (text: string): boolean =>
    /^(?:chapitre|partie|section|annexe|bilan|conclusion|remerciements|sommaire|table\s+des\s+mati[èe]res)\b/i.test(
      text.trim()
    );

  if (matchingChunks.length > 0) {
    // 1. Prendre d'abord les passages qui correspondent directement à la description utilisateur + voisins du même contexte uniquement
    for (const item of matchingChunks) {
      if (!selectedIndices.has(item.idx) && total + item.text.length + 4 <= maxChars * 0.92) {
        selectedIndices.add(item.idx);
        total += item.text.length + 4;
      }
      for (const candidateIdx of [item.idx - 1, item.idx + 1]) {
        if (candidateIdx < 0 || candidateIdx >= chunks.length || selectedIndices.has(candidateIdx)) continue;
        const candidate = scored[candidateIdx];
        if (isBoilerplateCover(candidate.text)) continue;
        // Ne pas injecter un autre chapitre/section sans aucun mot-clé en commun
        if (candidate.distinctHits === 0 && isUnrelatedSectionBoundary(candidate.text)) continue;
        if (total + candidate.text.length + 4 > maxChars * 0.9) continue;
        selectedIndices.add(candidateIdx);
        total += candidate.text.length + 4;
      }
      if (total >= maxChars * 0.85) break;
    }

    // 2. Ajouter au maximum 1 court bloc d'introduction du domaine (~400 chars) seulement si le total est très court
    if (total < 240) {
      const domainIntro = scored.find(
        (s) =>
          !selectedIndices.has(s.idx) &&
          !isBoilerplateCover(s.text) &&
          !isUnrelatedSectionBoundary(s.text) &&
          s.text.length >= 80
      );
      if (domainIntro && total + domainIntro.text.length + 4 <= maxChars) {
        selectedIndices.add(domainIntro.idx);
        total += domainIntro.text.length + 4;
      }
    }
  } else {
    // Aucun mot exact trouvé : garder le corps utile du document (hors page de garde) pour le contexte de domaine
    for (const item of scored) {
      if (isBoilerplateCover(item.text)) continue;
      if (total + item.text.length + 4 > maxChars) continue;
      selectedIndices.add(item.idx);
      total += item.text.length + 4;
      if (total >= maxChars) break;
    }
  }

  const ordered = scored
    .filter((s) => selectedIndices.has(s.idx))
    .sort((a, b) => a.idx - b.idx)
    .map((s) => s.text);

  return {
    excerpt: ordered.join("\n\n").slice(0, maxChars),
    matchCount: matchingChunks.length,
    matchedKeywords: Array.from(matchedKeywordSet),
  };
}

/**
 * Extrait les passages les plus pertinents d'un fichier par rapport à la description
 * exacte de l'utilisateur, en écartant les pages de garde / sommaires / en-têtes administratifs.
 */
export function extractRelevantDocExcerpts(
  fileContext: string,
  userRequest: string,
  maxChars = 6500
): string {
  return extractRelevantDocExcerptsDetailed(fileContext, userRequest, maxChars).excerpt;
}

/**
 * Transforme une demande utilisateur + les passages pertinents du fichier joint
 * en un prompt visuel ANGLAIS concret :
 *  - PRIORITÉ #1 ABSOLUE : ce que l'utilisateur a écrit (ex: "coffret sur poteau")
 *  - ENRICHISSEMENT #2 : les détails techniques/visuels réels tirés des passages correspondants du fichier
 * Sans jamais dériver vers un autre sujet du rapport ni vers du clipart banal.
 */
export async function synthesizeGroundedImagePrompt(
  env: Env,
  options: { userRequest: string; fileContext: string; fileName?: string }
): Promise<{ imagePrompt: string; title?: string; grounded: boolean }> {
  const userRequest = String(options.userRequest || "").trim();
  const fileName = String(options.fileName || "").trim();
  const detailed = extractRelevantDocExcerptsDetailed(options.fileContext, userRequest, 6500);
  const relevantExcerpt = detailed.excerpt;

  if (!relevantExcerpt) {
    return {
      imagePrompt: `${userRequest}. High quality, vivid realistic visual composition, rich concrete details, natural lighting, no text, no watermark.`,
      grounded: false,
    };
  }

  const systemPrompt = `You are a precision visual director for an AI image generator (FLUX / Lucid Origin).
Your job is to produce ONE accurate, photorealistic or stylistically matching English image-generation prompt by combining TWO inputs in strict priority order:

STEP 1 — MANDATORY PRIMARY SUBJECT (USER VISUAL DESCRIPTION):
- Read the USER VISUAL DESCRIPTION first. That EXACT physical object/scene MUST be the unmistakable central hero of the image, explicitly described in the VERY FIRST SENTENCE of "imagePrompt" in clear, concrete English.
- Example: if the user writes "coffret sur poteau" on an electrical report, the VERY FIRST SENTENCE MUST depict weatherproof electrical distribution boxes / cabinets securely mounted on a utility pole (concrete or wooden power pole with cables/conduits).
- NEVER ignore, dilute, or replace the user's requested subject with another topic from the document.

STEP 2 — DOCUMENT TECHNICAL GROUNDING:
- Read the MATCHING EXCERPTS FROM THE ATTACHED DOCUMENT to understand the real-world domain, materials, equipment specs, environment, cables, colors, and context of what the user asked for.
- Extract ONLY concrete visible details that enrich the user's exact requested subject.
${detailed.matchCount === 0 ? "- NOTE: The exact user words did not appear verbatim in the excerpt, so follow the USER VISUAL DESCRIPTION 100% strictly as the visual subject and use the document ONLY for general field/setting consistency." : `- Matched document keywords: ${detailed.matchedKeywords.join(", ")}.`}

STRICT NEGATIVE RULES:
- NEVER generate an office, desk, people reading a report, generic charts, flat icons, cartoon characters, or school clipart unless the user explicitly asked for them.
- NEVER put written text, labels, letters, captions, or watermarks in the image.
- Output STRICT JSON ONLY (no markdown fences, no commentary):
{"title":"<short French title matching the user request, 3 to 7 words>","imagePrompt":"<concrete English image prompt, 55 to 120 words, starting immediately with the exact user-requested visual subject>"}`;

  const userMsg = `USER VISUAL DESCRIPTION (PRIORITY #1 — MUST BE THE MAIN SUBJECT): ${userRequest || "Illustrate the core subject of this document"}
${fileName ? `ATTACHED DOCUMENT NAME: ${fileName}\n` : ""}
MATCHING EXCERPTS FROM ATTACHED DOCUMENT (USE TO ENRICH THE EXACT SUBJECT ABOVE):
${relevantExcerpt}`;

  const models = [
    "@cf/google/gemma-4-26b-a4b-it",
    "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    "@cf/meta/llama-3.1-8b-instruct-fast",
  ];

  if (env.AI) {
    for (const model of models) {
      try {
        const res: any = await runAiWithTimeout(
          env.AI.run(model as any, {
            messages: [
              { role: "system", content: systemPrompt },
              { role: "user", content: userMsg },
            ],
            max_tokens: 460,
            temperature: 0.25,
          }),
          15_000
        );
        const rawText = String(
          res?.response ??
            res?.choices?.[0]?.message?.content ??
            res?.result?.response ??
            ""
        ).trim();
        const jsonMatch = rawText.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          try {
            const parsed = JSON.parse(jsonMatch[0]);
            const promptOut = String(parsed?.imagePrompt || "").trim();
            const titleOut = String(parsed?.title || "").trim();
            if (promptOut.length >= 24) {
              return {
                imagePrompt: promptOut.slice(0, 1200),
                title: titleOut ? titleOut.slice(0, 120) : undefined,
                grounded: true,
              };
            }
          } catch {}
        }
        // Si le modèle a répondu directement en anglais sans JSON, exploiter la description proprement
        const cleanProse = rawText.replace(/^```[\w]*\s*|\s*```$/g, "").trim();
        if (cleanProse.length >= 40 && !cleanProse.startsWith("{") && !/sorry|cannot/i.test(cleanProse)) {
          return {
            imagePrompt: cleanProse.slice(0, 1200),
            title: userRequest ? userRequest.slice(0, 100) : undefined,
            grounded: true,
          };
        }
      } catch {}
    }
  }

  // Secours propre si le LLM est indisponible : priorité absolue à la demande utilisateur en premier
  const cleanShortExcerpt = relevantExcerpt.replace(/\s+/g, " ").slice(0, 260);
  return {
    imagePrompt: `Main subject: ${userRequest}. Realistic technical scene faithfully showing ${userRequest}, with contextual details from the document: ${cleanShortExcerpt}. Sharp photographic clarity, natural daylight, authentic real-world textures, no text, no watermark.`,
    title: userRequest ? userRequest.slice(0, 100) : undefined,
    grounded: true,
  };
}


