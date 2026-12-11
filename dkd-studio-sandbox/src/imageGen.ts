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

/**
 * Génère une vraie image haute qualité via Cloudflare Workers AI (`flux-1-schnell`,
 * secours `stable-diffusion-xl-base-1.0`) pour les héros, produits et illustrations des sites créés.
 */
export async function generateWorkspaceImageBase64(
  env: Env,
  prompt: string
): Promise<{ ok: boolean; base64: string; ext: "jpg" | "png"; error?: string }> {
  if (!env.AI) {
    return { ok: false, base64: "", ext: "jpg", error: "Binding Workers AI indisponible." };
  }
  const cleanPrompt = String(prompt || "").trim().slice(0, 600);
  if (!cleanPrompt) {
    return { ok: false, base64: "", ext: "jpg", error: "Description d'image vide." };
  }

  // 1. Modèle principal : Flux-1-Schnell (rapide, net, photoréaliste, moderne)
  try {
    const res: any = await env.AI.run("@cf/black-forest-labs/flux-1-schnell", {
      prompt: `${cleanPrompt}, clean modern photography or editorial illustration, crisp lighting, high quality, no text watermark`,
      steps: 4,
    });
    if (typeof res?.image === "string" && res.image.length > 100) {
      return { ok: true, base64: res.image, ext: "jpg" };
    }
    if (res instanceof ReadableStream) {
      const b64 = await streamToBase64(res);
      if (b64.length > 100) return { ok: true, base64: b64, ext: "png" };
    }
  } catch {
    // Fallback SDXL ci-dessous
  }

  // 2. Secours : SDXL Lightning / Base
  try {
    const res: any = await env.AI.run("@cf/bytedance/stable-diffusion-xl-lightning", {
      prompt: `${cleanPrompt}, clean high-resolution editorial visual, no watermark`,
    });
    if (res instanceof ReadableStream) {
      const b64 = await streamToBase64(res);
      if (b64.length > 100) return { ok: true, base64: b64, ext: "png" };
    }
    if (res instanceof Uint8Array || res instanceof ArrayBuffer) {
      const bytes = res instanceof Uint8Array ? res : new Uint8Array(res);
      return { ok: true, base64: uint8ToBase64(bytes), ext: "png" };
    }
  } catch (err: any) {
    return { ok: false, base64: "", ext: "png", error: err?.message || "Échec génération image" };
  }

  return { ok: false, base64: "", ext: "png", error: "Aucune image retournée par Workers AI." };
}
