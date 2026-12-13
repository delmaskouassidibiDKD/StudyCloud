import puppeteer from "@cloudflare/puppeteer";
import { Env } from "./types";
import { WORKERS_AI_MODELS } from "./llmProvider";

export interface BrowserQaReport {
  ok: boolean;
  hasJsCrash?: boolean;
  infraError?: boolean;
  infraMessage?: string;
  runtimeErrorDetail?: string;
  url: string;
  consoleErrors: string[];
  pageErrors: string[];
  failedRequests: string[];
  brokenImages: string[];
  isBlankPage: boolean;
  desktopOverflow: boolean;
  mobileOverflow: boolean;
  monochromeWarning: boolean;
  hasVisualMedia: boolean;
  pageHeightPx: number;
  buttonsTested: number;
  buttonsReacted: number;
  buttonDetails: Array<{ label: string; reacted: boolean; error?: string }>;
  visualScore: number | null;
  visualCritique: string;
  visualFixes: string[];
  screenshotDataUrl?: string;
}

/**
 * Extrait proprement le texte brut d'une réponse Workers AI / OpenAI-compat Vision,
 * y compris lorsque `res.response` est un objet `{ role, content }` (évite "[object Object]").
 */
export function extractVisionRawText(res: any): string {
  if (!res) return "";
  if (typeof res === "string") return res.trim();
  if (typeof res.response === "string") return res.response.trim();
  if (res.response && typeof res.response === "object") {
    if (typeof res.response.content === "string") return res.response.content.trim();
    if (Array.isArray(res.response.content)) {
      return res.response.content
        .map((p: any) => (typeof p === "string" ? p : String(p?.text || "")))
        .join("\n")
        .trim();
    }
  }
  const choiceContent = res.choices?.[0]?.message?.content;
  if (typeof choiceContent === "string") return choiceContent.trim();
  if (Array.isArray(choiceContent)) {
    return choiceContent
      .map((p: any) => (typeof p === "string" ? p : String(p?.text || "")))
      .join("\n")
      .trim();
  }
  if (typeof res.output_text === "string") return res.output_text.trim();
  return "";
}

/**
 * Détecte si une couleur CSS calculée (rgb/rgba OU Chromium `color(srgb r g b / a)` issu de Tailwind `color-mix()`)
 * est réellement chromatique (hors noir, blanc et gris neutres).
 */
export function isChromaticCssColor(cssColor: string): boolean {
  const s = String(cssColor || "");
  let r = 0;
  let g = 0;
  let b = 0;
  let a = 1;

  const rgbMatch = s.match(/rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)/i);
  if (rgbMatch) {
    r = Number(rgbMatch[1]);
    g = Number(rgbMatch[2]);
    b = Number(rgbMatch[3]);
    if (rgbMatch[4] !== undefined) {
      a = rgbMatch[4].endsWith("%") ? parseFloat(rgbMatch[4]) / 100 : Number(rgbMatch[4]);
    }
  } else {
    const srgbMatch = s.match(/color\(\s*srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+%?))?\s*\)/i);
    if (!srgbMatch) return false;
    r = Number(srgbMatch[1]) * 255;
    g = Number(srgbMatch[2]) * 255;
    b = Number(srgbMatch[3]) * 255;
    if (srgbMatch[4] !== undefined) {
      a = srgbMatch[4].endsWith("%") ? parseFloat(srgbMatch[4]) / 100 : Number(srgbMatch[4]);
    }
  }

  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b) || a < 0.18) return false;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const chroma = max - min;
  const sat = max > 0 ? chroma / max : 0;
  return chroma >= 48 && sat >= 0.38;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

async function runPromiseWithTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Timeout (${Math.round(timeoutMs / 1000)}s)`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Inspecte visuellement la capture réelle avec Gemma 4 26B Vision (et secours Llama 4 Scout Vision)
 * pour détecter tout problème esthétique, de contraste, d'alignement ou de page vide.
 */
async function runVisualCritique(
  env: Env,
  screenshotBase64: string,
  userGoal: string
): Promise<{ score: number | null; critique: string; fixes: string[] }> {
  if (!env.AI || !screenshotBase64) {
    return { score: null, critique: "", fixes: [] };
  }

  const prompt = `Tu es un directeur artistique et ingénieur QA produit ultra-exigeant (niveau Stripe / Linear / Airbnb / Claude Artifacts).
Inspecte cette capture d'écran réelle d'une application web développée pour la demande : "${userGoal.slice(0, 280)}".

Évalue SÉVÈREMENT selon ces 4 critères :
1. **Identité colorée & modernité** : le site a-t-il une vraie palette de marque vivante (fond soigné, boutons/accents colorés cohérents, profondeur visuelle) ? Si le site est plat, strictement noir-et-blanc ou gris terne (sans que l'utilisateur ait demandé "noir et blanc"), attribue OBLIGATOIREMENT un score <= 5 !
2. **Richesse visuelle & médias** : présence de vraies images nettes, graphiques ou visuels travaillés (pas un mur de texte vide ni de boîtes grises) ?
3. **Hiérarchie typographique & composition** : titres expressifs, espacements aérés, contrastes lisibles, mise en page asymétrique/bento ou structurée (pas une pauvre page vide de 2 cartes).
4. **Absence de bugs visuels** : zéro texte illisible, zéro débordement, zéro image cassée, zéro style CSS manquant.

Barème strict :
- 8 à 10 : magnifique, coloré, moderne, riche et prêt pour un client.
- 6 à 7 : bon et propre, quelques détails perfectibles.
- 1 à 5 : trop terne, noir-et-blanc, plat, pauvre en contenu ou cassé -> nécessite une amélioration immédiate.

Réponds STRICTEMENT en JSON valide (sans markdown) :
{
  "score": 8,
  "critique": "Résumé honnête en 1-2 phrases en français de la qualité visuelle et esthétique réelle.",
  "fixes": ["Amélioration concrète 1 (palette, image Flux, section, contraste...) si score < 8", "Amélioration concrète 2"]
}`;

  const visionModels = [WORKERS_AI_MODELS.TUTOR_VISION, WORKERS_AI_MODELS.FALLBACK_VISION];
  for (const modelId of visionModels) {
    try {
      const res: any = await runPromiseWithTimeout(
        env.AI.run(modelId, {
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: prompt },
                {
                  type: "image_url",
                  image_url: { url: `data:image/jpeg;base64,${screenshotBase64}` },
                },
              ],
            },
          ],
          temperature: 0.15,
          max_tokens: 700,
        }),
        18_000
      );

      const raw = extractVisionRawText(res);
      const start = raw.indexOf("{");
      const end = raw.lastIndexOf("}");
      if (start >= 0 && end > start) {
        const parsed = JSON.parse(raw.slice(start, end + 1));
        return {
          score: typeof parsed.score === "number" ? Math.max(1, Math.min(10, Math.round(parsed.score))) : null,
          critique: String(parsed.critique || "").trim(),
          fixes: Array.isArray(parsed.fixes) ? parsed.fixes.map(String).filter(Boolean).slice(0, 5) : [],
        };
      }
    } catch {
      // Essayer le modèle Vision de secours
    }
  }
  return { score: null, critique: "", fixes: [] };
}

/**
 * Ouvre réellement l'application live dans Cloudflare Browser Rendering (Chromium),
 * capture les erreurs console/pageerror/réseau, clique réellement sur les boutons et onglets,
 * vérifie le responsive mobile ET effectue un audit visuel par capture d'écran !
 */
export async function inspectAndTestPreviewInBrowser(params: {
  env: Env;
  previewUrl: string;
  userGoal: string;
}): Promise<BrowserQaReport> {
  const { env, previewUrl, userGoal } = params;

  if (!env.BROWSER) {
    return {
      ok: true,
      hasJsCrash: false,
      infraError: true,
      infraMessage: "Binding Cloudflare Browser Rendering non activé.",
      url: previewUrl,
      consoleErrors: [],
      pageErrors: [],
      failedRequests: [],
      brokenImages: [],
      isBlankPage: false,
      desktopOverflow: false,
      mobileOverflow: false,
      monochromeWarning: false,
      hasVisualMedia: false,
      pageHeightPx: 0,
      buttonsTested: 0,
      buttonsReacted: 0,
      buttonDetails: [],
      visualScore: null,
      visualCritique: "",
      visualFixes: [],
    };
  }

  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const failedRequests: string[] = [];
  let browser: any = null;

  try {
    browser = await runPromiseWithTimeout(puppeteer.launch(env.BROWSER), 18_000);
    const page = await browser.newPage();

    await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 });

    // Pré-installer le cookie d'aperçu strictement sur l'origine et `/preview/<projectId>/` (cohérent avec index.ts)
    try {
      const parsedPreview = new URL(previewUrl);
      const pt = parsedPreview.searchParams.get("pt") || "";
      const m = parsedPreview.pathname.match(/^\/preview\/([^/]+)/);
      if (pt && m?.[1]) {
        await page.setCookie({
          name: `dkd_pv_${m[1]}`,
          value: encodeURIComponent(pt),
          url: parsedPreview.origin,
          path: `/preview/${m[1]}/`,
          secure: parsedPreview.protocol === "https:",
          httpOnly: true,
          sameSite: "None",
        });
      }
    } catch {
      // Non-bloquant : le paramètre ?pt= reste dans l'URL
    }

    page.on("console", (msg: any) => {
      try {
        if (msg.type() === "error") {
          const txt = String(msg.text() || "").trim();
          const isNoise =
            !txt ||
            txt.includes("favicon.ico") ||
            txt.includes("ResizeObserver loop") ||
            txt.includes("Consider adding an error boundary") ||
            txt.includes("React will try to recreate this component tree") ||
            txt.includes("fonts.googleapis.com") ||
            txt.includes("fonts.gstatic.com");
          if (!isNoise) {
            const clipped = txt.slice(0, 350);
            if (!consoleErrors.includes(clipped) && consoleErrors.length < 10) {
              consoleErrors.push(clipped);
            }
          }
        }
      } catch {}
    });

    page.on("pageerror", (err: any) => {
      const txt = String(err?.message || err || "").trim().slice(0, 350);
      if (txt && !txt.includes("ResizeObserver loop") && !pageErrors.includes(txt) && pageErrors.length < 8) {
        pageErrors.push(txt);
      }
    });

    page.on("response", (res: any) => {
      try {
        const status = Number(res.status());
        const rUrl = String(res.url() || "");
        if (
          status >= 400 &&
          !rUrl.includes("favicon.ico") &&
          !rUrl.includes("fonts.googleapis.com") &&
          !rUrl.includes("fonts.gstatic.com") &&
          failedRequests.length < 10
        ) {
          failedRequests.push(`HTTP ${status} ${rUrl.slice(0, 140)}`);
        }
      } catch {}
    });

    await page.goto(previewUrl, { waitUntil: "networkidle2", timeout: 22_000 }).catch(async () => {
      await page.goto(previewUrl, { waitUntil: "domcontentloaded", timeout: 15_000 });
    });

    // Attendre le montage réel de React (#root peuplé) OU l'apparition d'un overlay Vite / ErrorBoundary
    await page
      .waitForFunction(
        () => {
          const root = document.getElementById("root");
          const hasRootContent = Boolean(root && (root.childElementCount > 0 || (root.innerText || "").trim().length > 20));
          const hasOverlay = Boolean(document.querySelector("vite-error-overlay"));
          const hasErr = Boolean((window as any).__DKD_RUNTIME_ERROR__);
          return document.readyState === "complete" && (hasRootContent || hasOverlay || hasErr);
        },
        { timeout: 6_500 }
      )
      .catch(() => {});
    await new Promise((r) => setTimeout(r, 950));

    // 1. Audit DOM initial (page blanche, ErrorBoundary, Vite overlay Shadow DOM, images cassées, débordement, couleurs)
    const domAudit: {
      textLen: number;
      brokenImages: string[];
      desktopOverflow: boolean;
      hasErrorBoundary: boolean;
      runtimeErrorDetail: string;
      chromaticElements: number;
      hasVisualMedia: boolean;
      pageHeightPx: number;
    } = await page.evaluate(() => {
      const root = document.getElementById("root") || document.body;
      const text = (root?.innerText || "").trim();
      const imgs = Array.from(document.querySelectorAll("img"));
      const broken = imgs
        .filter((img) => !img.complete || img.naturalWidth === 0)
        .map((img) => img.getAttribute("src") || "(sans src)")
        .slice(0, 8);
      const validImgsCount = imgs.filter((img) => img.complete && img.naturalWidth > 40).length;
      const largeSvgsCount = Array.from(document.querySelectorAll("svg")).filter((svg) => {
        const r = svg.getBoundingClientRect();
        return r.width >= 120 && r.height >= 80;
      }).length;

      // Supporte rgb/rgba ET color(srgb r g b / a) généré par Tailwind color-mix() dans Chromium
      const isChromatic = (cssColor: string): boolean => {
        const s = String(cssColor || "");
        let r = 0, g = 0, b = 0, a = 1;
        const m = s.match(/rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)/i);
        if (m) {
          r = Number(m[1]); g = Number(m[2]); b = Number(m[3]);
          if (m[4] !== undefined) a = m[4].endsWith("%") ? parseFloat(m[4]) / 100 : Number(m[4]);
        } else {
          const sm = s.match(/color\(\s*srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+%?))?\s*\)/i);
          if (!sm) return false;
          r = Number(sm[1]) * 255; g = Number(sm[2]) * 255; b = Number(sm[3]) * 255;
          if (sm[4] !== undefined) a = sm[4].endsWith("%") ? parseFloat(sm[4]) / 100 : Number(sm[4]);
        }
        if (a < 0.18) return false;
        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        const chroma = max - min;
        const sat = max > 0 ? chroma / max : 0;
        return chroma >= 48 && sat >= 0.38;
      };

      const gradientHasColor = (bgImg: string): boolean => {
        if (!bgImg || !bgImg.includes("gradient")) return false;
        const stops = bgImg.match(/rgba?\([^)]+\)|color\([^)]+\)/gi) || [];
        return stops.some((st) => isChromatic(st));
      };

      const sampleEls = Array.from(
        document.querySelectorAll("body, header, nav, main, section, button, a, h1, h2, span, div")
      ).slice(0, 180);
      let chromaticElements = 0;
      for (const el of sampleEls) {
        const st = window.getComputedStyle(el);
        if (st.display === "none" || st.visibility === "hidden") continue;
        if (
          isChromatic(st.backgroundColor) ||
          isChromatic(st.color) ||
          isChromatic(st.borderColor) ||
          gradientHasColor(st.backgroundImage)
        ) {
          chromaticElements++;
        }
      }

      const overflow = document.documentElement.scrollWidth > window.innerWidth + 12;
      const errObj: any = (window as any).__DKD_RUNTIME_ERROR__ || null;
      const viteOverlay = document.querySelector("vite-error-overlay") as any;
      const viteOverlayText = viteOverlay?.shadowRoot?.textContent
        ? String(viteOverlay.shadowRoot.textContent).replace(/\s+/g, " ").trim().slice(0, 500)
        : "";
      const hasErrBoundary =
        Boolean(document.querySelector('[data-dkd-runtime-error="true"]')) ||
        Boolean(errObj) ||
        Boolean(viteOverlayText) ||
        text.includes("Erreur d'affichage détectée") ||
        text.includes("Erreur d'exécution détectée") ||
        text.includes("Actualisation de l'interface requise");
      const hasPlaceholderScreen =
        text.includes("Initialisation de votre application") ||
        text.includes("Espace de travail prêt");

      let runtimeErrorDetail = "";
      if (viteOverlayText) {
        runtimeErrorDetail = `Vite Error Overlay: ${viteOverlayText}`;
      } else if (errObj) {
        runtimeErrorDetail = [
          errObj.message ? `Message: ${String(errObj.message)}` : "",
          errObj.componentStack ? `Composants React:\n${String(errObj.componentStack).slice(0, 500)}` : "",
          errObj.stack ? `Stack:\n${String(errObj.stack).slice(0, 450)}` : "",
        ]
          .filter(Boolean)
          .join("\n");
      }

      return {
        textLen: text.length,
        brokenImages: broken,
        desktopOverflow: overflow,
        hasErrorBoundary: hasErrBoundary || hasPlaceholderScreen,
        runtimeErrorDetail,
        chromaticElements,
        hasVisualMedia: validImgsCount > 0 || largeSvgsCount > 0,
        pageHeightPx: Math.round(document.documentElement.scrollHeight || 0),
      };
    });

    if (domAudit.runtimeErrorDetail && !pageErrors.some((e) => domAudit.runtimeErrorDetail.includes(e))) {
      pageErrors.unshift(domAudit.runtimeErrorDetail.slice(0, 650));
    }

    // 2. Capture d'écran Desktop AVANT clics pour l'audit visuel + miniature dans le chat
    const rawShot = await page.screenshot({ type: "jpeg", quality: 72, fullPage: false });
    const shotBytes = rawShot instanceof Uint8Array ? rawShot : new Uint8Array(rawShot);
    const shotBase64 = uint8ToBase64(shotBytes);

    // 3. Test RÉEL des boutons, onglets et CTA visibles (marqueurs stables anti-dérive d'index + anti faux-positifs d'animations)
    const buttonDetails: Array<{ label: string; reacted: boolean; error?: string }> = [];
    const taggedIds: string[] = await page.evaluate(() => {
      const selector = 'button, [role="tab"], [role="button"], input[type="submit"], a[href^="#"]';
      const all = Array.from(document.querySelectorAll(selector)) as HTMLElement[];
      const picked: string[] = [];
      for (const el of all) {
        if (picked.length >= 6) break;
        const r = el.getBoundingClientRect();
        const style = window.getComputedStyle(el);
        const disabled = (el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true";
        const txt = (el.innerText || el.getAttribute("aria-label") || (el as HTMLInputElement).value || "").trim().toLowerCase();
        const isDestructive = /(supprim|delete|effac|reset|déconnex|logout)/i.test(txt);
        if (!disabled && !isDestructive && style.visibility !== "hidden" && style.display !== "none" && r.width > 12 && r.height > 12 && r.top >= 0 && r.top < 1400) {
          const id = `qa_btn_${picked.length}`;
          el.setAttribute("data-dkd-qa-id", id);
          picked.push(id);
        }
      }
      return picked;
    });

    let clickCrashDetail = "";
    for (const qaId of taggedIds) {
      const errorsBefore = consoleErrors.length + pageErrors.length;
      const clickResult: { label: string; beforeSnap: string; clicked: boolean } = await page.evaluate((id: string) => {
        const target = document.querySelector(`[data-dkd-qa-id="${id}"]`) as HTMLElement | null;
        if (!target) return { label: "", beforeSnap: "", clicked: false };
        const label = (target.innerText || target.getAttribute("aria-label") || (target as HTMLInputElement).value || id).trim().slice(0, 40);
        // Normaliser les chiffres animés (NumberTicker) pour éviter qu'une animation de compteur valide un bouton mort !
        const stableText = (document.body.innerText || "").replace(/\d+[.,]?\d*/g, "#").slice(0, 3500);
        const beforeSnap = [
          document.querySelectorAll('[role="dialog"], dialog, [aria-modal="true"]').length,
          document.querySelectorAll("button, a, input, select, section, article, li, tr").length,
          window.location.hash,
          Math.round(window.scrollY / 80),
          target.getAttribute("aria-pressed") || "",
          target.getAttribute("aria-selected") || "",
          target.getAttribute("aria-expanded") || "",
          target.className,
          stableText,
        ].join("|");
        target.scrollIntoView({ block: "center", behavior: "instant" as any });
        target.click();
        return { label, beforeSnap, clicked: true };
      }, qaId);

      if (!clickResult.clicked) continue;
      await new Promise((r) => setTimeout(r, 280));

      const afterEval: { afterSnap: string; runtimeErr: string } = await page.evaluate((id: string) => {
        const target = document.querySelector(`[data-dkd-qa-id="${id}"]`) as HTMLElement | null;
        const stableText = (document.body.innerText || "").replace(/\d+[.,]?\d*/g, "#").slice(0, 3500);
        const afterSnap = [
          document.querySelectorAll('[role="dialog"], dialog, [aria-modal="true"]').length,
          document.querySelectorAll("button, a, input, select, section, article, li, tr").length,
          window.location.hash,
          Math.round(window.scrollY / 80),
          target?.getAttribute("aria-pressed") || "",
          target?.getAttribute("aria-selected") || "",
          target?.getAttribute("aria-expanded") || "",
          target?.className || "",
          stableText,
        ].join("|");
        const errObj: any = (window as any).__DKD_RUNTIME_ERROR__ || null;
        const runtimeErr = errObj?.message ? String(errObj.message).slice(0, 350) : "";
        return { afterSnap, runtimeErr };
      }, qaId);

      if (afterEval.runtimeErr && !clickCrashDetail) {
        clickCrashDetail = `Crash après clic sur "${clickResult.label}" : ${afterEval.runtimeErr}`;
        if (!pageErrors.includes(clickCrashDetail)) pageErrors.push(clickCrashDetail);
      }

      const errorsAfter = consoleErrors.length + pageErrors.length;
      const newErr =
        errorsAfter > errorsBefore
          ? pageErrors[pageErrors.length - 1] || consoleErrors[consoleErrors.length - 1]
          : undefined;
      const reacted = clickResult.beforeSnap !== afterEval.afterSnap;

      buttonDetails.push({
        label: clickResult.label || qaId,
        reacted,
        error: newErr,
      });

      // Fermer une éventuelle modale ouverte avec Échap pour continuer les tests
      await page.keyboard.press("Escape").catch(() => {});
      await new Promise((r) => setTimeout(r, 120));
    }

    // 4. Test rapide responsive Mobile (390x844)
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
    await new Promise((r) => setTimeout(r, 250));
    const mobileOverflow: boolean = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 12
    );

    const isBlankPage = domAudit.textLen < 120 || domAudit.hasErrorBoundary;
    const criticalFailedRequests = failedRequests.filter((r) =>
      /^HTTP\s+5\d\d\b|\/api\/|\/images\/|\.(?:js|mjs|css)\b/i.test(r)
    );
    const hasJsCrash =
      isBlankPage ||
      domAudit.hasErrorBoundary ||
      pageErrors.length > 0 ||
      consoleErrors.length > 0 ||
      Boolean(clickCrashDetail);

    // 5. Audit visuel par Vision LLM (Gemma 4 26B + fallback Llama 4 Scout) UNIQUEMENT si la page tourne sans crash JS
    const vision = hasJsCrash
      ? { score: null, critique: "", fixes: [] }
      : await runVisualCritique(env, shotBase64, userGoal);

    const userExplicitlyWantsMonochrome = /\b(noir et blanc|black and white|monochrome|n&b|grayscale)\b/i.test(
      userGoal
    );
    const monochromeWarning = !isBlankPage && !userExplicitlyWantsMonochrome && domAudit.chromaticElements < 2;

    // Critères bloquants cohérents avec le barème Vision (<= 5), images cassées et erreurs HTTP critiques (/api/*, 5xx)
    const hasFatalErrors =
      hasJsCrash ||
      domAudit.brokenImages.length > 0 ||
      criticalFailedRequests.length > 0 ||
      (vision.score !== null && vision.score <= 5);

    const visualFixes = [...vision.fixes];
    if (monochromeWarning) {
      visualFixes.unshift(
        "Conseil palette : enrichir les variables :root dans src/index.css avec des accents de marque pour encore plus de relief."
      );
    }

    return {
      ok: !hasFatalErrors,
      hasJsCrash,
      runtimeErrorDetail: domAudit.runtimeErrorDetail || clickCrashDetail || undefined,
      url: previewUrl,
      consoleErrors,
      pageErrors,
      failedRequests,
      brokenImages: domAudit.brokenImages,
      isBlankPage,
      desktopOverflow: domAudit.desktopOverflow,
      mobileOverflow,
      monochromeWarning,
      hasVisualMedia: domAudit.hasVisualMedia,
      pageHeightPx: domAudit.pageHeightPx,
      buttonsTested: buttonDetails.length,
      buttonsReacted: buttonDetails.filter((b) => b.reacted).length,
      buttonDetails,
      visualScore: vision.score,
      visualCritique: vision.critique,
      visualFixes: visualFixes.slice(0, 6),
      screenshotDataUrl: hasJsCrash ? undefined : `data:image/jpeg;base64,${shotBase64}`,
    };
  } catch (err: any) {
    // Panne infra Browser Rendering (timeout, 429, contexte détruit) : NE PAS déguiser en crash JS applicatif !
    return {
      ok: true,
      hasJsCrash: false,
      infraError: true,
      infraMessage: String(err?.message || "Browser Rendering indisponible temporairement").slice(0, 240),
      url: previewUrl,
      consoleErrors,
      pageErrors,
      failedRequests,
      brokenImages: [],
      isBlankPage: false,
      desktopOverflow: false,
      mobileOverflow: false,
      monochromeWarning: false,
      hasVisualMedia: false,
      pageHeightPx: 0,
      buttonsTested: 0,
      buttonsReacted: 0,
      buttonDetails: [],
      visualScore: null,
      visualCritique: "",
      visualFixes: [],
    };
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
  }
}
