export interface ProjectSearchOptions {
  caseSensitive?: boolean;
  regex?: boolean;
  wholeWord?: boolean;
  pathFilter?: string;
  maxMatches?: number;
}

export interface ProjectSearchLineMatch {
  path: string;
  line: number;
  column: number;
  matchLength: number;
  lineText: string;
}

export interface ProjectSearchFileGroup {
  path: string;
  matches: ProjectSearchLineMatch[];
}

export interface ProjectSearchResult {
  groups: ProjectSearchFileGroup[];
  totalMatches: number;
  filesMatched: number;
  truncated: boolean;
  error?: string;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildSearchRegex(
  query: string,
  options: ProjectSearchOptions
): { ok: true; regex: RegExp } | { ok: false; error: string } {
  const q = String(query || '');
  if (!q) return { ok: false, error: '' };
  if (q.length > 240) {
    return { ok: false, error: 'Requête trop longue (max 240 caractères).' };
  }
  let source = options.regex ? q : escapeRegExp(q);
  if (options.wholeWord) {
    source = `\\b(?:${source})\\b`;
  }
  const flags = options.caseSensitive ? 'g' : 'gi';
  try {
    return { ok: true, regex: new RegExp(source, flags) };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Expression régulière invalide.' };
  }
}

/**
 * Recherche globale plein-texte ultra-rapide dans tous les fichiers d'un projet DKD Studio.
 */
export function searchProjectFiles(
  files: Record<string, string>,
  query: string,
  options: ProjectSearchOptions = {}
): ProjectSearchResult {
  const maxMatches = Math.max(10, Math.min(500, options.maxMatches ?? 250));
  if (!query) {
    return { groups: [], totalMatches: 0, filesMatched: 0, truncated: false };
  }
  const built = buildSearchRegex(query, options);
  if (!built.ok) {
    return { groups: [], totalMatches: 0, filesMatched: 0, truncated: false, error: built.error };
  }
  const pathFilter = (options.pathFilter || '').trim().toLowerCase();
  const sortedPaths = Object.keys(files || {}).sort((a, b) => a.localeCompare(b));
  const groups: ProjectSearchFileGroup[] = [];
  let totalMatches = 0;
  let truncated = false;

  for (const path of sortedPaths) {
    if (pathFilter && !path.toLowerCase().includes(pathFilter)) continue;
    const raw = files[path];
    if (typeof raw !== 'string' || !raw) continue;
    const lines = raw.split(/\r?\n/);
    const fileMatches: ProjectSearchLineMatch[] = [];

    for (let i = 0; i < lines.length; i++) {
      const lineText = lines[i];
      built.regex.lastIndex = 0;
      let m: RegExpExecArray | null;
      let lineGuard = 0;
      while ((m = built.regex.exec(lineText)) !== null && lineGuard < 50) {
        lineGuard++;
        const len = m[0].length;
        if (len === 0) {
          built.regex.lastIndex++;
          continue;
        }
        totalMatches++;
        if (totalMatches <= maxMatches) {
          fileMatches.push({
            path,
            line: i + 1,
            column: m.index + 1,
            matchLength: len,
            lineText,
          });
        } else {
          truncated = true;
        }
      }
    }

    if (fileMatches.length > 0) {
      groups.push({ path, matches: fileMatches });
    }
  }

  return {
    groups,
    totalMatches,
    filesMatched: groups.length,
    truncated,
  };
}

/**
 * Remplace toutes les occurrences d'une requête dans tous les fichiers (ou un sous-ensemble).
 * Retourne une nouvelle map immuable + la liste des chemins réellement modifiés.
 */
export function replaceInProjectFiles(
  files: Record<string, string>,
  query: string,
  replacement: string,
  options: ProjectSearchOptions & { targetPaths?: string[] } = {}
): {
  ok: boolean;
  files: Record<string, string>;
  changedPaths: string[];
  replacementsCount: number;
  error?: string;
} {
  const built = buildSearchRegex(query, options);
  if (!built.ok) {
    return { ok: false, files, changedPaths: [], replacementsCount: 0, error: built.error };
  }
  const pathFilter = (options.pathFilter || '').trim().toLowerCase();
  const targetSet = options.targetPaths ? new Set(options.targetPaths) : null;
  const nextFiles: Record<string, string> = { ...files };
  const changedPaths: string[] = [];
  let replacementsCount = 0;

  for (const [path, raw] of Object.entries(files || {})) {
    if (targetSet && !targetSet.has(path)) continue;
    if (pathFilter && !path.toLowerCase().includes(pathFilter)) continue;
    if (typeof raw !== 'string') continue;

    let fileCount = 0;
    const updated = raw.replace(built.regex, (...args) => {
      fileCount++;
      if (!options.regex) return replacement;
      // En mode regex, préserver le comportement standard de remplacement $1, $2...
      const match = String(args[0] || '');
      return match.replace(new RegExp(built.regex.source, options.caseSensitive ? '' : 'i'), replacement);
    });

    if (fileCount > 0 && updated !== raw) {
      nextFiles[path] = updated;
      changedPaths.push(path);
      replacementsCount += fileCount;
    }
  }

  return { ok: true, files: nextFiles, changedPaths, replacementsCount };
}

/**
 * Parse un bloc texte `.env` collé par l'utilisateur (ex: `API_KEY="abc"\nVITE_URL=https://...`).
 */
export function parseDotEnvBlock(rawText: string): Array<{ key: string; value: string }> {
  const byKey = new Map<string, string>();
  const lines = String(rawText || '').split(/\r?\n/);
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const withoutExport = trimmed.replace(/^export\s+/i, '');
    const eqIdx = withoutExport.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = withoutExport.slice(0, eqIdx).trim().toUpperCase();
    if (!/^[A-Z_][A-Z0-9_]{0,63}$/.test(key)) continue;
    let val = withoutExport.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1).replace(/\\"/g, '"').replace(/\\\$/g, '$').replace(/\\\\/g, '\\');
    } else {
      const commentIdx = val.indexOf(' #');
      if (commentIdx >= 0) val = val.slice(0, commentIdx).trim();
    }
    byKey.set(key, val);
  }
  return Array.from(byKey.entries()).map(([key, value]) => ({ key, value }));
}
