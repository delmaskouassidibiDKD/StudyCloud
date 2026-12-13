/**
 * ============================================================================
 * DKD STUDIO — STATIC CODE REVIEWER & THEME CONTRAST HELPERS (0 TOKEN)
 * ============================================================================
 * Audit statique rapide et déterministe exécuté avant la livraison :
 * intercepte uniquement les vrais défauts bloquants (Lorem ipsum, boutons morts,
 * URLs placeholder cassées) sans jamais déclencher de faux positifs coûteux.
 * ============================================================================
 */

export interface CodeReviewIssue {
  severity: "error" | "warning";
  file: string;
  message: string;
}

/**
 * Calcule la luminance perceptive d'une couleur hexadécimale (#RGB ou #RRGGBB)
 * pour déterminer si un thème est sombre ou clair.
 */
export function isDarkHex(hex: string): boolean {
  const clean = String(hex || "").replace("#", "").trim();
  const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean;
  if (full.length !== 6) return false;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  if ([r, g, b].some((v) => Number.isNaN(v))) return false;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 < 0.45;
}

/**
 * Audit statique silencieux (0 token) sur les fichiers source créés par l'agent.
 * Seuls les défauts critiques avérés sont marqués `severity: "error"`.
 */
export function runStaticCodeReviewAudit(
  files: Record<string, string>,
  isDarkTheme: boolean,
  allWorkspacePaths?: string[]
): CodeReviewIssue[] {
  const issues: CodeReviewIssue[] = [];
  let userCodeFiles = 0;
  let usesPreinstalledUi = false;
  let usesLocalImages = false;
  let usesRecharts = false;
  let looksLikeAnalyticsOrFinance = false;

  const knownPaths = new Set<string>(
    [...Object.keys(files), ...(allWorkspacePaths || [])].map((p) =>
      String(p || "").replace(/\\/g, "/").replace(/^\/+/, "")
    )
  );
  const publicImagesSet = new Set<string>(
    Array.from(knownPaths)
      .filter((p) => /^public\/images\//i.test(p))
      .map((p) => p.replace(/^public\//i, "").toLowerCase())
  );
  const hasPublicImages = publicImagesSet.size > 0;
  const hasCompleteDiskListing = Array.isArray(allWorkspacePaths) && allWorkspacePaths.length > 0;
  const missingImagesReported = new Set<string>();

  for (const [path, content] of Object.entries(files)) {
    if (!/^src\/.+\.(tsx|ts)$/.test(path)) continue;
    if (path.startsWith("src/components/ui/") || path === "src/main.tsx" || path === "src/lib/cn.ts") continue;

    userCodeFiles++;
    const code = String(content || "");

    if (
      /from\s+["']\.{1,2}\/.*components\/ui(?:\/|["'])/.test(code) ||
      /from\s+["']@\/components\/ui(?:\/|["'])/.test(code)
    ) {
      usesPreinstalledUi = true;
    }

    const localImgRe = /["'`]\.\/(images\/[A-Za-z0-9._/-]+\.(?:png|jpe?g|webp|gif|svg))["'`]/gi;
    let imgMatch: RegExpExecArray | null;
    while ((imgMatch = localImgRe.exec(code)) !== null) {
      usesLocalImages = true;
      const relImg = imgMatch[1];
      if (
        hasCompleteDiskListing &&
        !publicImagesSet.has(relImg.toLowerCase()) &&
        !missingImagesReported.has(relImg.toLowerCase())
      ) {
        missingImagesReported.add(relImg.toLowerCase());
        issues.push({
          severity: "error",
          file: path,
          message: `Image locale introuvable sur disque : ./${relImg} (absente de public/images/). Génère-la ou corrige le chemin.`,
        });
      }
    }

    if (/from\s+["']recharts["']/.test(code)) {
      usesRecharts = true;
    }

    if (/\b(portfolio|revenue|mrr|arr|cashflow|inflow|budget|analytics|dashboard|patrimoine|trésorerie)\b/i.test(code)) {
      looksLikeAnalyticsOrFinance = true;
    }

    if (/lorem\s+ipsum/i.test(code)) {
      issues.push({
        severity: "error",
        file: path,
        message: "Texte 'Lorem ipsum' détecté : remplace par du vrai contenu métier en français.",
      });
    }

    if (
      /\/\/\s*\.\.\.\s*(?:rest|remaining|existing|more|unchanged|reste|autres|suite|etc)/i.test(code) ||
      /\{\/\*\s*\.\.\.\s*(?:rest|remaining|suite|reste|autres|etc)/i.test(code)
    ) {
      issues.push({
        severity: "error",
        file: path,
        message: "Code tronqué / ellipse paresseuse détecté (`// ... reste/suite`) : écris le fichier complet sans omission.",
      });
    }

    if (/onClick=\{\s*\(\s*\)\s*=>\s*\{\s*\}\s*\}/.test(code)) {
      issues.push({
        severity: "error",
        file: path,
        message: "Bouton mort détecté (`onClick={() => {}}`) : câble une vraie action (état, Modal, Drawer ou ToastBanner).",
      });
    }

    if (/\bwindow\.(alert|confirm|prompt)\s*\(/.test(code) || /(?<![.\w])(alert|confirm)\s*\(/.test(code)) {
      issues.push({
        severity: "warning",
        file: path,
        message: "Boîte de dialogue native `alert()`/`confirm()` détectée : préfère `<Modal />` ou `<ToastBanner />`.",
      });
    }

    if (/https?:\/\/(via\.placeholder\.com|source\.unsplash\.com)/i.test(code)) {
      issues.push({
        severity: "error",
        file: path,
        message: "URL d'image placeholder externe détectée : utilise `search_media()` ou `generate_image()` (`src=\"./images/...\"`).",
      });
    }

    // Avertissement non-bloquant (évite les faux positifs sur badges/modales/contrastes volontaires en thème sombre)
    if (isDarkTheme && /\bclassName="[^"]*\bbg-white\b(?![/])/.test(code)) {
      issues.push({
        severity: "warning",
        file: path,
        message: "Thème sombre actif avec `bg-white` : vérifie le contraste du texte (ou utilise `bg-brand-surface`).",
      });
    }
  }

  if (userCodeFiles > 0 && !usesPreinstalledUi) {
    issues.push({
      severity: "warning",
      file: "src/App.tsx",
      message: "Aucun composant pré-installé de `src/components/ui/` n'est importé.",
    });
  }

  if (userCodeFiles > 0 && hasPublicImages && !usesLocalImages) {
    issues.push({
      severity: "warning",
      file: "src/App.tsx",
      message: "Des visuels `./images/...` sont disponibles dans `public/images/` mais ne sont pas encore affichés dans l'interface.",
    });
  }

  if (userCodeFiles > 0 && looksLikeAnalyticsOrFinance && !usesRecharts) {
    issues.push({
      severity: "warning",
      file: "src/App.tsx",
      message: "Interface finance/analytics détectée sans graphique `recharts` : ajoute un `AreaChart`, `BarChart` ou `PieChart` interactif.",
    });
  }

  // Toujours prioriser les erreurs critiques avant les avertissements pour ne jamais les masquer
  issues.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === "error" ? -1 : 1));
  return issues.slice(0, 12);
}
