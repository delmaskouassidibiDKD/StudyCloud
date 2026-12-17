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
