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
    form.append("input_image_0", new Blob([imageBytes], { type: mime }), `source.${detectedExt}`);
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
  "image", "photo", "visuel", "illustration", "fichier", "document", "cours", "page",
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

/**
 * Extrait les passages les plus pertinents d'un fichier par rapport à la description
 * exacte de l'utilisateur, en écartant les pages de garde / sommaires / en-têtes administratifs.
 */
export function extractRelevantDocExcerpts(
  fileContext: string,
  userRequest: string,
  maxChars = 6500
): string {
  const cleaned = String(fileContext || "")
    .replace(/\[-{2,}\s*Page\s*\d+\s*\/\s*\d+\s*-{2,}\]/gi, "\n\n")
    .replace(/\bPage\s+\d+\s*(?:\/|sur)\s*\d+\b/gi, " ")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (!cleaned) return "";

  // Découper en blocs lisibles de ~350–650 caractères
  const rawBlocks = cleaned
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter((b) => b.length >= 25);

  const chunks: string[] = [];
  for (const block of rawBlocks) {
    if (block.length <= 680) {
      chunks.push(block);
    } else {
      for (let i = 0; i < block.length; i += 520) {
        const piece = block.slice(i, i + 600).trim();
        if (piece.length >= 25) chunks.push(piece);
      }
    }
  }
  if (chunks.length === 0) return cleaned.slice(0, maxChars);

  const queryTokens = Array.from(
    new Set(
      normalizeSearchToken(userRequest)
        .split(" ")
        .filter((w) => w.length >= 3 && !IMAGE_QUERY_STOPWORDS.has(w))
    )
  );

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
    ].filter((kw) => norm.includes(kw)).length;
    return boilerplateHits >= 2 || (norm.length < 180 && boilerplateHits >= 1);
  };

  const scored = chunks.map((text, idx) => {
    const norm = normalizeSearchToken(text);
    let score = 0;
    for (const tok of queryTokens) {
      if (norm.includes(tok)) {
        score += tok.length >= 6 ? 5 : 3;
      }
    }
    if (isBoilerplateCover(text)) {
      score -= 8;
    }
    // Bonus léger pour les paragraphes riches en contenu concret (hors page de garde)
    if (text.length >= 120 && !isBoilerplateCover(text)) {
      score += 1;
    }
    return { idx, text, score };
  });

  // Trier par pertinence décroissante, puis garder l'ordre naturel pour la lecture LLM
  const selectedIndices = new Set<number>();
  let total = 0;
  const byScore = [...scored].sort((a, b) => b.score - a.score || a.idx - b.idx);

  for (const item of byScore) {
    if (total + item.text.length + 4 > maxChars) continue;
    selectedIndices.add(item.idx);
    total += item.text.length + 4;
    if (total >= maxChars * 0.85) break;
  }

  // Compléter avec un peu de contexte général du corps du document s'il reste de la place
  for (const item of scored) {
    if (selectedIndices.has(item.idx)) continue;
    if (isBoilerplateCover(item.text)) continue;
    if (total + item.text.length + 4 > maxChars) continue;
    selectedIndices.add(item.idx);
    total += item.text.length + 4;
    if (total >= maxChars) break;
  }

  const ordered = scored
    .filter((s) => selectedIndices.has(s.idx))
    .sort((a, b) => a.idx - b.idx)
    .map((s) => s.text);

  return ordered.join("\n\n").slice(0, maxChars);
}

/**
 * Transforme une demande utilisateur + les passages pertinents du fichier joint
 * en un prompt visuel ANGLAIS concret, fidèle à la fois au fichier et à ce que
 * l'utilisateur demande — sans jamais tomber dans du clipart éducatif banal.
 */
export async function synthesizeGroundedImagePrompt(
  env: Env,
  options: { userRequest: string; fileContext: string; fileName?: string }
): Promise<{ imagePrompt: string; title?: string; grounded: boolean }> {
  const userRequest = String(options.userRequest || "").trim();
  const fileName = String(options.fileName || "").trim();
  const relevantExcerpt = extractRelevantDocExcerpts(options.fileContext, userRequest, 6500);

  if (!relevantExcerpt) {
    return {
      imagePrompt: `${userRequest}. High quality, vivid realistic visual composition, rich concrete details, natural lighting, no text, no watermark.`,
      grounded: false,
    };
  }

  const systemPrompt = `You are an expert visual art director for an AI image generator (FLUX / Lucid Origin).
Your task is to turn the user's request AND the attached document excerpt into ONE vivid, accurate English image-generation prompt.

STRICT RULES:
1. OBEY THE USER'S EXACT REQUEST FIRST (subject, scene, action, angle, mood, style).
2. GROUND EVERY CONCRETE VISUAL DETAIL IN THE ATTACHED DOCUMENT: extract the real objects, environment, characters, animals, machines, anatomy, historical era, plants, architecture, colors, or phenomena actually described in the document excerpt.
3. Describe ONLY tangible, visible elements (subject, pose/action, environment, lighting, textures, composition, art style).
4. NEVER default to generic "flat design", "drawn cartoon characters", "icons", "infographic", or "school clipart" unless the user explicitly requested a cartoon or diagram.
5. NEVER include written text, labels, letters, captions, or watermarks in the visual prompt.
6. Output STRICT JSON ONLY (no markdown, no explanation):
{"title":"<short French title, 3 to 7 words>","imagePrompt":"<detailed English image prompt, 45 to 110 words>"}`;

  const userMsg = `${fileName ? `DOCUMENT NAME: ${fileName}\n` : ""}USER REQUEST: ${userRequest || "Illustrate the core subject of this document"}

RELEVANT DOCUMENT EXCERPT:
${relevantExcerpt}`;

  const models = [
    "@cf/google/gemma-4-26b-a4b-it",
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
            max_tokens: 420,
            temperature: 0.35,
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
        }
      } catch {}
    }
  }

  // Secours propre si le LLM est indisponible : priorité absolue à la demande utilisateur + extrait ciblé (sans clipart banal)
  const cleanShortExcerpt = relevantExcerpt.replace(/\s+/g, " ").slice(0, 320);
  return {
    imagePrompt: `${userRequest}. Scene faithfully grounded in these exact source details: ${cleanShortExcerpt}. Rich realistic visual composition, sharp details, natural cinematic lighting, no text, no watermark.`,
    grounded: true,
  };
}

