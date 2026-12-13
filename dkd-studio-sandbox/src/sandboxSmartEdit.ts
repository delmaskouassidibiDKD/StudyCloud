export const WORKSPACE_ROOT = "/workspace";

export const IGNORED_WORKSPACE_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  ".vite",
  ".next",
  "__pycache__",
  ".cache",
]);

export const FORBIDDEN_PUBLISH_DIRS = new Set([
  "node_modules",
  ".git",
  ".dkd",
  "server",
  "data",
  ".vite",
]);

export const DIRECTORY_BACKUP_EXCLUDES: readonly string[] = [
  "node_modules/",
  ".git/",
  "dist/",
  ".vite/",
  ".next/",
  "__pycache__/",
  ".cache/",
  ".env",
  ".env.*",
  "!.env.example",
  "!.env.sample",
  "package-lock.json",
  "yarn.lock",
  "pnpm-lock.yaml",
];

export interface SmartEditOutcome {
  ok: boolean;
  path: string;
  content: string;
  error?: string;
}

export async function computeArchiveSha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy.buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Édition chirurgicale 3 niveaux en TypeScript pur (zéro `node -e` échappé, testable directement sous Node) :
 *  1. Correspondance exacte (après normalisation CRLF -> LF)
 *  2. Correspondance tolérante à l'indentation (trim par ligne + préservation de l'indentation)
 *  3. Correspondance tolérante aux espaces multiples internes
 *  4. En cas d'échec : renvoie l'extrait numéroté le plus proche autour de l'ancre pour correction immédiate
 */
export function computeSmartFileEdit(
  rawCurrentContent: string,
  rawTarget: string,
  rawReplacement: string,
  relPath: string
): SmartEditOutcome {
  const cur = String(rawCurrentContent ?? "").replace(/\r\n/g, "\n");
  const target = String(rawTarget ?? "").replace(/\r\n/g, "\n");
  const replacement = String(rawReplacement ?? "").replace(/\r\n/g, "\n");

  if (!target.trim()) {
    return {
      ok: false,
      path: relPath,
      content: rawCurrentContent,
      error: "target vide : précise le bloc à remplacer ou utilise write_file.",
    };
  }

  if (cur.includes(target)) {
    const next = cur.replace(target, () => replacement);
    return { ok: true, path: relPath, content: next };
  }

  const curLines = cur.split("\n");
  const targetLines = target.split("\n");
  while (targetLines.length > 1 && targetLines[0].trim() === "") targetLines.shift();
  while (targetLines.length > 1 && targetLines[targetLines.length - 1].trim() === "") targetLines.pop();

  const matchLines = (normFn: (line: string) => string): number => {
    const tNorm = targetLines.map(normFn);
    const maxStart = curLines.length - tNorm.length;
    for (let i = 0; i <= maxStart; i++) {
      let matched = true;
      for (let j = 0; j < tNorm.length; j++) {
        if (normFn(curLines[i + j]) !== tNorm[j]) {
          matched = false;
          break;
        }
      }
      if (matched) return i;
    }
    return -1;
  };

  let matchIdx = matchLines((l) => l.trim());
  if (matchIdx < 0) {
    matchIdx = matchLines((l) => l.trim().replace(/\s+/g, " "));
  }

  if (matchIdx >= 0) {
    const baseIndent = (curLines[matchIdx].match(/^\s*/) || [""])[0];
    const targetIndent = (targetLines[0].match(/^\s*/) || [""])[0];
    const repFirstNonEmpty = replacement.split("\n").find((l) => l.trim().length > 0) || "";
    const repBaseIndent = (repFirstNonEmpty.match(/^\s*/) || [""])[0];
    const stripPrefix = targetIndent || repBaseIndent;
    const repLines = replacement.split("\n").map((rl) => {
      if (!rl.trim()) return rl;
      if (stripPrefix && rl.startsWith(stripPrefix)) {
        return baseIndent + rl.slice(stripPrefix.length);
      }
      return baseIndent + rl;
    });
    const next = [
      ...curLines.slice(0, matchIdx),
      ...repLines,
      ...curLines.slice(matchIdx + targetLines.length),
    ].join("\n");
    return { ok: true, path: relPath, content: next };
  }

  const anchor = targetLines.find((l) => l.trim().length >= 8)?.trim() || targetLines[0].trim();
  const shortAnchor = anchor.slice(0, 40).toLowerCase();
  let nearIdx = shortAnchor
    ? curLines.findIndex((l) => l.toLowerCase().includes(shortAnchor))
    : -1;
  if (nearIdx < 0 && anchor.length >= 12) {
    const prefixAnchor = anchor.slice(0, 18).toLowerCase();
    nearIdx = curLines.findIndex((l) => l.toLowerCase().includes(prefixAnchor));
  }
  if (nearIdx < 0) {
    const ident = (anchor.match(/[A-Za-z_$][A-Za-z0-9_$]{4,}/g) || [])[0]?.toLowerCase();
    if (ident) {
      nearIdx = curLines.findIndex((l) => l.toLowerCase().includes(ident));
    }
  }
  const startLine = Math.max(0, nearIdx - 4);
  const hintSnippet =
    nearIdx >= 0
      ? `\nExtrait exact autour de la ligne ${nearIdx + 1} :\n` +
        curLines
          .slice(startLine, Math.min(curLines.length, nearIdx + 14))
          .map((l, idx) => `${startLine + idx + 1}: ${l}`)
          .join("\n")
      : "";

  return {
    ok: false,
    path: relPath,
    content: rawCurrentContent,
    error: `Bloc cible introuvable dans ${relPath}. Utilise les lignes exactes ci-dessous ou write_file.${hintSnippet}`,
  };
}
