import { Env } from "./types";

function uint8ToBase64(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

async function streamToBase64(stream: ReadableStream<Uint8Array>): Promise<string> {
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
  return uint8ToBase64(merged);
}

async function extractImageBase64(res: any): Promise<{ base64: string; ext: "jpg" | "png" } | null> {
  if (!res) return null;
  if (typeof res?.image === "string" && res.image.length > 100) {
    return { base64: res.image, ext: "jpg" };
  }
  if (res instanceof Response) {
    const ab = await res.arrayBuffer();
    if (ab.byteLength > 100) {
      const ct = String(res.headers.get("content-type") || "").toLowerCase();
      return { base64: uint8ToBase64(new Uint8Array(ab)), ext: ct.includes("png") ? "png" : "jpg" };
    }
  }
  if (res instanceof ReadableStream) {
    const b64 = await streamToBase64(res);
    if (b64.length > 100) return { base64: b64, ext: "png" };
  }
  if (res instanceof Uint8Array || res instanceof ArrayBuffer) {
    const bytes = res instanceof Uint8Array ? res : new Uint8Array(res);
    if (bytes.byteLength > 100) return { base64: uint8ToBase64(bytes), ext: "png" };
  }
  return null;
}

/**
 * Génère une vraie image haute qualité via Cloudflare Workers AI avec chaîne de secours 3 niveaux :
 *  1. `@cf/black-forest-labs/flux-1-schnell`
 *  2. `@cf/bytedance/stable-diffusion-xl-lightning`
 *  3. `@cf/stabilityai/stable-diffusion-xl-base-1.0`
 */
export async function generateWorkspaceImageBase64(
  env: Env,
  prompt: string
): Promise<{ ok: boolean; base64: string; ext: "jpg" | "png"; error?: string }> {
  if (!env.AI) {
    return { ok: false, base64: "", ext: "jpg", error: "Binding Workers AI indisponible." };
  }
  const cleanPrompt = String(prompt || "")
    .replace(/[\r\n]+/g, " ")
    .trim()
    .slice(0, 520);
  if (!cleanPrompt) {
    return { ok: false, base64: "", ext: "jpg", error: "Description d'image vide." };
  }

  const attempts: Array<{ model: string; payload: Record<string, any> }> = [
    {
      model: "@cf/black-forest-labs/flux-1-schnell",
      payload: {
        prompt: `${cleanPrompt}, clean modern commercial photography, crisp lighting, high resolution, no text watermark`,
        steps: 4,
      },
    },
    {
      model: "@cf/bytedance/stable-diffusion-xl-lightning",
      payload: {
        prompt: `${cleanPrompt.slice(0, 260)}, clean high-resolution editorial studio visual, no watermark`,
      },
    },
    {
      model: "@cf/stabilityai/stable-diffusion-xl-base-1.0",
      payload: {
        prompt: `${cleanPrompt.slice(0, 220)}, crisp studio photography, high detail`,
        num_steps: 12,
      },
    },
  ];

  let lastErr = "Aucune image retournée par Workers AI.";
  for (const att of attempts) {
    try {
      const res: any = await env.AI.run(att.model as any, att.payload);
      const extracted = await extractImageBase64(res);
      if (extracted) {
        return { ok: true, base64: extracted.base64, ext: extracted.ext };
      }
    } catch (err: any) {
      lastErr = err?.message || lastErr;
    }
  }

  return { ok: false, base64: "", ext: "png", error: lastErr };
}
