/**
 * ============================================================================
 * DKD STUDIO — GARDE-FOU ANTI-PERTE DE FICHIERS & SAUVEGARDE LOCALE RÉSILIENTE
 * ============================================================================
 * Empêche toute synchronisation partielle, redémarrage à froid du conteneur
 * Linux ou condition de course D1 d'écraser les fichiers déjà écrits par
 * Agent Delmas ou par l'utilisateur.
 */

export const LOCAL_BACKUP_PREFIX = 'dkd_studio_files_backup_v1_';
const MAX_LOCAL_BACKUP_BYTES = 850_000;

export function normalizeStudioPath(rawPath: string): string {
  return String(rawPath || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/^workspace\//, '')
    .trim();
}

export function filterValidStudioFiles(
  files: Record<string, string> | null | undefined
): Record<string, string> {
  const out: Record<string, string> = {};
  if (!files || typeof files !== 'object') return out;
  for (const [rawKey, val] of Object.entries(files)) {
    const key = normalizeStudioPath(rawKey);
    if (!key || key.includes('..') || key.includes('\0')) continue;
    // Ne pas encombrer l'explorateur ni D1 avec le lockfile géant
    if (key === 'package-lock.json' || key === 'yarn.lock' || key === 'pnpm-lock.yaml') continue;
    out[key] = typeof val === 'string' ? val : String(val ?? '');
  }
  return out;
}

export interface MergeSyncedFilesOptions {
  /** Chemins explicitement supprimés par l'agent ou l'utilisateur pendant cette session */
  deletedPaths?: Iterable<string>;
  /**
   * Si true, autorise le remplacement exact uniquement lorsque le snapshot entrant
   * ne présente pas de troncature anormale (perte brutale de fichiers).
   */
  allowExactReplace?: boolean;
}

/**
 * Fusionne un snapshot entrant (provenant du conteneur Linux ou de D1) avec l'état
 * local actuel sans JAMAIS provoquer une disparition brutale des fichiers
 * (ex: 28 fichiers -> 2 fichiers ou 0 fichier après redémarrage conteneur).
 */
export function mergeSyncedFiles(
  currentFiles: Record<string, string> | null | undefined,
  incomingFiles: Record<string, string> | null | undefined,
  options: MergeSyncedFilesOptions = {}
): Record<string, string> {
  const cur = filterValidStudioFiles(currentFiles);
  const inc = filterValidStudioFiles(incomingFiles);
  const deletedSet = new Set<string>();
  if (options.deletedPaths) {
    for (const p of options.deletedPaths) {
      const clean = normalizeStudioPath(p);
      if (clean) deletedSet.add(clean);
    }
  }

  // Retirer uniquement les suppressions explicites de la base actuelle
  const base: Record<string, string> = {};
  for (const [k, v] of Object.entries(cur)) {
    if (!deletedSet.has(k)) {
      base[k] = v;
    }
  }

  const baseKeys = Object.keys(base);
  const incKeys = Object.keys(inc);

  // Un snapshot entrant vide ne doit JAMAIS effacer des fichiers existants
  if (incKeys.length === 0) {
    return base;
  }

  // Si on n'avait aucun fichier localement, adopter directement le snapshot entrant
  if (baseKeys.length === 0) {
    return inc;
  }

  // Détecter une troncature / redémarrage à froid du conteneur :
  // - chute brutale de plus de 40 % du nombre de fichiers alors qu'ils n'ont pas été supprimés
  // - ou disparition soudaine de package.json / index.html qui existaient
  const hadPackageJson = Boolean(base['package.json']);
  const incomingHasPackageJson = Boolean(inc['package.json']);
  const lostManifestUnexpectedly =
    hadPackageJson && !incomingHasPackageJson && !deletedSet.has('package.json');
  const suddenShrink = baseKeys.length >= 4 && incKeys.length < Math.ceil(baseKeys.length * 0.6);

  if (options.allowExactReplace && !lostManifestUnexpectedly && !suddenShrink) {
    return inc;
  }

  // Fusion non-destructive : les fichiers présents dans `inc` mettent à jour leur contenu,
  // tout en préservant les autres fichiers déjà présents dans `base`.
  const merged: Record<string, string> = { ...base };
  for (const [k, v] of Object.entries(inc)) {
    if (!deletedSet.has(k)) {
      merged[k] = v;
    }
  }
  return merged;
}

/**
 * Un bouton "Restaurer avant" ne doit jamais restaurer un snapshot vide (0 fichier)
 * sur un projet qui vient d'être créé.
 */
export function isSnapshotSafeForRollback(
  snapshot: Record<string, string> | null | undefined
): boolean {
  if (!snapshot || typeof snapshot !== 'object') return false;
  return Object.keys(filterValidStudioFiles(snapshot)).length > 0;
}

/**
 * Empêche l'auto-sauvegarde D1 d'écraser un projet non vide avec un objet `{}` vide.
 */
export function shouldSkipDestructiveSave(
  highestKnownFilesCount: number,
  nextFiles: Record<string, string> | null | undefined
): boolean {
  const nextCount = Object.keys(filterValidStudioFiles(nextFiles)).length;
  return highestKnownFilesCount > 0 && nextCount === 0;
}

/**
 * Sauvegarde de secours locale (navigateur) pour récupération instantanée
 * si D1 ou le conteneur Linux répond temporairement vide.
 */
export function saveLocalProjectBackup(
  projectId: string,
  files: Record<string, string> | null | undefined
): boolean {
  if (!projectId || typeof localStorage === 'undefined') return false;
  const clean = filterValidStudioFiles(files);
  if (Object.keys(clean).length === 0) return false;
  try {
    const serialized = JSON.stringify({
      savedAt: Date.now(),
      files: clean,
    });
    if (serialized.length > MAX_LOCAL_BACKUP_BYTES) {
      // Sauvegarder en priorité les fichiers essentiels (src/, index.html, package.json, etc.)
      const trimmed: Record<string, string> = {};
      let budget = 0;
      const entries = Object.entries(clean).sort((a, b) => a[1].length - b[1].length);
      for (const [k, v] of entries) {
        if (budget + v.length + k.length + 16 > MAX_LOCAL_BACKUP_BYTES - 2000) continue;
        trimmed[k] = v;
        budget += v.length + k.length + 16;
      }
      localStorage.setItem(
        `${LOCAL_BACKUP_PREFIX}${projectId}`,
        JSON.stringify({ savedAt: Date.now(), files: trimmed })
      );
      return true;
    }
    localStorage.setItem(`${LOCAL_BACKUP_PREFIX}${projectId}`, serialized);
    return true;
  } catch {
    return false;
  }
}

export function loadLocalProjectBackup(projectId: string): Record<string, string> | null {
  if (!projectId || typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(`${LOCAL_BACKUP_PREFIX}${projectId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const clean = filterValidStudioFiles(parsed?.files);
    return Object.keys(clean).length > 0 ? clean : null;
  } catch {
    return null;
  }
}

export function clearLocalProjectBackup(projectId: string): void {
  if (!projectId || typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(`${LOCAL_BACKUP_PREFIX}${projectId}`);
  } catch {}
}
