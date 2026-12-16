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
  style: "photo" | "illustration" | "infographic" = "photo"
): Promise<{ ok: boolean; base64: string; ext: VerifiedImageExt; error?: string }> {
  if (!env.AI) {
    return { ok: false, base64: "", ext: "jpg", error: "Binding Workers AI indisponible." };
  }
  const cleanPrompt = String(prompt || "")
    .replace(/[\r\n]+/g, " ")
    .trim()
    .slice(0, 1400);
  if (!cleanPrompt) {
    return { ok: false, base64: "", ext: "jpg", error: "Description d'image vide." };
  }

  // Même moteur prouvé que le Studio (Flux 1 Schnell, payload minimal sans width/height
  // pour éviter les HTTP 400). Style adapté selon qu'il s'agit d'une photo ou d'une
  // illustration pédagogique (sans texte déformé incrusté par le modèle de diffusion).
  void size;
  const styledPrompt =
    style === "illustration" || style === "infographic"
      ? `${cleanPrompt}, modern clean flat editorial vector illustration, vibrant harmonious colors, crisp geometric icons and visual diagrams, bright studio lighting, strictly no text, no letters, no numbers, no watermark`
      : `${cleanPrompt}, clean modern commercial photography, crisp lighting, high resolution, sharp details, no text watermark`;

  const attempts: Array<{ model: string; payload: Record<string, any> }> = [
    {
      model: "@cf/black-forest-labs/flux-1-schnell",
      payload: {
        prompt: styledPrompt,
        steps: 4,
      },
    },
    {
      model: "@cf/black-forest-labs/flux-2-klein-4b",
      payload: {
        prompt: styledPrompt,
      },
    },
  ];

  let lastErr = "Aucune image valide retournée par Workers AI.";
  for (const att of attempts) {
    try {
      const res: any = await runAiWithTimeout(env.AI.run(att.model as any, att.payload), 28_000);
      const extracted = await extractVerifiedImageBase64(res);
      if (extracted) {
        return { ok: true, base64: extracted.base64, ext: extracted.ext };
      }
    } catch (err: any) {
      lastErr = err?.message || lastErr;
    }
  }

  return { ok: false, base64: "", ext: "png", error: lastErr };
}

/**
 * Amélioration d'une image existante (image -> image) via Workers AI :
 * 1. `@cf/black-forest-labs/flux-1-kontext-pro` (édition d'image par prompt)
 * 2. `@cf/runwayml/stable-diffusion-v1-5-img2img` (renforcement classique)
 */
export async function enhanceWorkspaceImageBase64(
  env: Env,
  imageBase64: string,
  prompt: string
): Promise<{ ok: boolean; base64: string; ext: VerifiedImageExt; error?: string }> {
  if (!env.AI) {
    return { ok: false, base64: "", ext: "jpg", error: "Binding Workers AI indisponible." };
  }
  const cleanB64 = stripDataUrlBase64Prefix(String(imageBase64 || ""));
  if (cleanB64.length < 100) {
    return { ok: false, base64: "", ext: "jpg", error: "Image source illisible." };
  }
  const cleanPrompt =
    String(prompt || "").trim().slice(0, 520) ||
    "Améliore cette photo : netteté accrue, couleurs équilibrées, éclairage corrigé, sans changer le sujet.";
  const attempts: Array<{ model: string; payload: Record<string, any> }> = [
    { model: "@cf/black-forest-labs/flux-1-kontext-pro", payload: { prompt: cleanPrompt, input_image: cleanB64 } },
    { model: "@cf/black-forest-labs/flux-2-klein-9b", payload: { prompt: cleanPrompt, input_image: cleanB64 } },
    { model: "@cf/black-forest-labs/flux-2-klein-4b", payload: { prompt: cleanPrompt, input_image: cleanB64 } },
  ];
  let lastErr = "Aucune image améliorée retournée par Workers AI.";
  for (const att of attempts) {
    try {
      const res: any = await runAiWithTimeout(env.AI.run(att.model as any, att.payload), 45_000);
      const extracted = await extractVerifiedImageBase64(res);
      if (extracted) {
        return { ok: true, base64: extracted.base64, ext: extracted.ext };
      }
    } catch (err: any) {
      lastErr = err?.message || lastErr;
    }
  }
  return { ok: false, base64: "", ext: "jpg", error: lastErr };
}
