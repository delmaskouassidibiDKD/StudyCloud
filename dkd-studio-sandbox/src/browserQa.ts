import puppeteer from "@cloudflare/puppeteer";
import { Env } from "./types";
import { WORKERS_AI_MODELS } from "./llmProvider";

export interface BrowserQaReport {
  ok: boolean;
  hasJsCrash?: boolean;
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

function uint8ToBase64(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

/**
 * Inspecte visuellement la capture réelle avec Gemma 4 26B Vision (Workers AI)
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
- 7 : bon et propre, quelques détails perfectibles.
- 1 à 6 : trop terne, noir-et-blanc, plat, pauvre en contenu ou cassé -> nécessite une amélioration immédiate.

Réponds STRICTEMENT en JSON valide (sans markdown) :
{
  "score": 8,
  "critique": "Résumé honnête en 1-2 phrases en français de la qualité visuelle et esthétique réelle.",
  "fixes": ["Amélioration concrète 1 (palette, image Flux, section, contraste...) si score < 8", "Amélioration concrète 2"]
}`;

  try {
    const res: any = await env.AI.run(WORKERS_AI_MODELS.TUTOR_VISION, {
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
    });

    const raw = String(res?.response || res?.choices?.[0]?.message?.content || "").trim();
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
    // Non-bloquant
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
      ok: false,
      url: previewUrl,
      consoleErrors: ["Binding Cloudflare Browser Rendering non activé."],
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
    browser = await puppeteer.launch(env.BROWSER);
    const page = await browser.newPage();

    await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 });

    // Pré-installer le cookie d'aperçu strictement sur l'origine et le chemin /preview/<projectId>
    // afin que TOUS les modules ES Vite, CSS, images et appels /api/* passent sans jamais lever de 401.
    try {
      const parsedPreview = new URL(previewUrl);
      const pt = parsedPreview.searchParams.get("pt") || "";
      const m = parsedPreview.pathname.match(/^\/preview\/([^/]+)/);
      if (pt && m?.[1]) {
        await page.setCookie({
          name: `dkd_pv_${m[1]}`,
          value: encodeURIComponent(pt),
          url: parsedPreview.origin,
          path: `/preview/${m[1]}`,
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
      if (txt && !pageErrors.includes(txt) && pageErrors.length < 8) {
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

    await page.goto(previewUrl, { waitUntil: "networkidle2", timeout: 20_000 }).catch(async () => {
      await page.goto(previewUrl, { waitUntil: "domcontentloaded", timeout: 15_000 });
    });

    // Laisser React hydrater et absorber un éventuel rechargement initial Vite (Optimized Dependencies)
    await new Promise((r) => setTimeout(r, 1100));
    await page.waitForFunction(() => document.readyState === "complete", { timeout: 4000 }).catch(() => {});

    // 1. Audit DOM initial (page blanche, ErrorBoundary, diagnostic exact, images cassées, débordement, couleurs)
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

      // Détection anti-noir-et-blanc : vérifie la présence réelle de couleurs chromatiques (hors gris/slate/noir/blanc)
      const isChromatic = (cssColor: string): boolean => {
        const m = String(cssColor || "").match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i);
        if (!m) return false;
        const r = Number(m[1]);
        const g = Number(m[2]);
        const b = Number(m[3]);
        const a = m[4] !== undefined ? Number(m[4]) : 1;
        if (a < 0.18) return false;
        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        const chroma = max - min;
        const sat = max > 0 ? chroma / max : 0;
        return chroma >= 55 && sat >= 0.42;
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
          (st.backgroundImage && st.backgroundImage.includes("gradient"))
        ) {
          chromaticElements++;
        }
      }

      const overflow = document.documentElement.scrollWidth > window.innerWidth + 12;
      const errObj: any = (window as any).__DKD_RUNTIME_ERROR__ || null;
      const hasErrBoundary =
        Boolean(document.querySelector('[data-dkd-runtime-error="true"]')) ||
        Boolean(errObj) ||
        text.includes("Erreur d'exécution détectée") ||
        text.includes("Actualisation de l'interface requise");
      const hasPlaceholderScreen =
        text.includes("Initialisation de votre application") ||
        text.includes("Espace de travail prêt");

      let runtimeErrorDetail = "";
      if (errObj) {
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

    // 3. Test RÉEL des boutons et onglets visibles (clics réels + détection crash/réaction)
    const buttonDetails: Array<{ label: string; reacted: boolean; error?: string }> = [];
    const candidatesCount: number = await page.evaluate(() => {
      const els = Array.from(document.querySelectorAll('button, [role="tab"]')) as HTMLElement[];
      return els.filter((el) => {
        const r = el.getBoundingClientRect();
        const style = window.getComputedStyle(el);
        const disabled = (el as HTMLButtonElement).disabled;
        const txt = (el.innerText || el.getAttribute("aria-label") || "").trim().toLowerCase();
        const isDestructive = /(supprim|delete|effac|reset|déconnex|logout)/i.test(txt);
        return !disabled && !isDestructive && style.visibility !== "hidden" && r.width > 12 && r.height > 12 && r.top >= 0 && r.top < 780;
      }).length;
    });

    const maxClicks = Math.min(candidatesCount, 5);
    for (let idx = 0; idx < maxClicks; idx++) {
      const errorsBefore = consoleErrors.length + pageErrors.length;
      const clickResult: { label: string; beforeSnap: string; clicked: boolean } = await page.evaluate((targetIndex: number) => {
        const els = (Array.from(document.querySelectorAll('button, [role="tab"]')) as HTMLElement[]).filter((el) => {
          const r = el.getBoundingClientRect();
          const style = window.getComputedStyle(el);
          const disabled = (el as HTMLButtonElement).disabled;
          const txt = (el.innerText || el.getAttribute("aria-label") || "").trim().toLowerCase();
          const isDestructive = /(supprim|delete|effac|reset|déconnex|logout)/i.test(txt);
          return !disabled && !isDestructive && style.visibility !== "hidden" && r.width > 12 && r.height > 12 && r.top >= 0 && r.top < 780;
        });
        const target = els[targetIndex];
        if (!target) return { label: "", beforeSnap: "", clicked: false };
        const label = (target.innerText || target.getAttribute("aria-label") || `Bouton #${targetIndex + 1}`).trim().slice(0, 40);
        const beforeSnap = [
          document.body.innerHTML.length,
          document.querySelectorAll('[role="dialog"], dialog, [aria-modal="true"]').length,
          window.location.hash,
          target.getAttribute("aria-pressed") || "",
          target.getAttribute("aria-selected") || "",
          target.getAttribute("aria-expanded") || "",
          target.className,
          (document.body.innerText || "").slice(0, 4000),
        ].join("|");
        target.click();
        return { label, beforeSnap, clicked: true };
      }, idx);

      if (!clickResult.clicked) continue;
      await new Promise((r) => setTimeout(r, 260));

      const afterSnap: string = await page.evaluate((targetIndex: number) => {
        const els = (Array.from(document.querySelectorAll('button, [role="tab"]')) as HTMLElement[]).filter((el) => {
          const r = el.getBoundingClientRect();
          const style = window.getComputedStyle(el);
          const disabled = (el as HTMLButtonElement).disabled;
          const txt = (el.innerText || el.getAttribute("aria-label") || "").trim().toLowerCase();
          const isDestructive = /(supprim|delete|effac|reset|déconnex|logout)/i.test(txt);
          return !disabled && !isDestructive && style.visibility !== "hidden" && r.width > 12 && r.height > 12 && r.top >= 0 && r.top < 780;
        });
        const target = els[targetIndex];
        return [
          document.body.innerHTML.length,
          document.querySelectorAll('[role="dialog"], dialog, [aria-modal="true"]').length,
          window.location.hash,
          target?.getAttribute("aria-pressed") || "",
          target?.getAttribute("aria-selected") || "",
          target?.getAttribute("aria-expanded") || "",
          target?.className || "",
          (document.body.innerText || "").slice(0, 4000),
        ].join("|");
      }, idx);

      const errorsAfter = consoleErrors.length + pageErrors.length;
      const newErr = errorsAfter > errorsBefore ? (pageErrors[pageErrors.length - 1] || consoleErrors[consoleErrors.length - 1]) : undefined;
      const reacted = clickResult.beforeSnap !== afterSnap;

      buttonDetails.push({
        label: clickResult.label || `Bouton ${idx + 1}`,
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
    const hasJsCrash =
      isBlankPage ||
      domAudit.hasErrorBoundary ||
      pageErrors.length > 0 ||
      consoleErrors.length > 0;

    // 5. Audit visuel par Vision LLM (Gemma 4 26B) UNIQUEMENT si la page tourne sans crash JS
    // (évite de perdre 5s à critiquer un écran d'erreur avant l'auto-réparation immédiate !)
    const vision = hasJsCrash
      ? { score: null, critique: "", fixes: [] }
      : await runVisualCritique(env, shotBase64, userGoal);

    const userExplicitlyWantsMonochrome = /\b(noir et blanc|black and white|monochrome|n&b|grayscale)\b/i.test(
      userGoal
    );
    const monochromeWarning = !isBlankPage && !userExplicitlyWantsMonochrome && domAudit.chromaticElements < 2;

    // Ne bloquer la livraison QUE pour de vrais problèmes (crash JS, page blanche, images cassées ou rendu très dégradé <= 4/10)
    // afin d'éviter les boucles de "polish" coûteuses en crédits quand le site fonctionne déjà proprement.
    const hasFatalErrors =
      hasJsCrash ||
      domAudit.brokenImages.length > 0 ||
      (vision.score !== null && vision.score <= 4);

    const visualFixes = [...vision.fixes];
    if (monochromeWarning) {
      visualFixes.unshift(
        "Conseil palette : enrichir les variables :root dans src/index.css avec des accents de marque pour encore plus de relief."
      );
    }

    return {
      ok: !hasFatalErrors,
      hasJsCrash,
      runtimeErrorDetail: domAudit.runtimeErrorDetail || undefined,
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
    return {
      ok: false,
      url: previewUrl,
      consoleErrors: [...consoleErrors, `Browser QA exception: ${err?.message || "erreur"}`],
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
