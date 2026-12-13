export interface GitHubUserInfo {
  login: string;
  name: string | null;
  avatarUrl: string;
  htmlUrl: string;
}

export interface GitHubRepoSummary {
  id: number;
  name: string;
  fullName: string;
  private: boolean;
  defaultBranch: string;
  htmlUrl: string;
  updatedAt: string;
}

export interface GitHubFilteredExport {
  files: Record<string, string>;
  skipped: Array<{ path: string; reason: string }>;
  addedDefaults: string[];
}

export function sanitizeGitHubRepoName(raw: string): string {
  return (
    String(raw || 'dkd-studio-app')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64) || 'dkd-studio-app'
  );
}

export function buildDefaultGitignore(): string {
  return [
    '# Dépendances & builds',
    'node_modules/',
    'dist/',
    '.vite/',
    '',
    '# Secrets & bases locales (ne JAMAIS commiter)',
    '.env',
    '.env.*',
    '!.env.example',
    'data/*.sqlite*',
    '*.db',
    '',
    '# Logs & OS',
    '*.log',
    '.DS_Store',
    'Thumbs.db',
    '',
  ].join('\n');
}

export function buildDefaultReadme(projectName: string, hasBackend: boolean): string {
  const title = (projectName || 'Application DKD Studio').trim();
  const lines = [
    `# ${title}`,
    '',
    'Application créée avec **DKD Studio (StudyCloud)**.',
    '',
    '## Démarrage local',
    '',
    '```bash',
    'npm install',
    'npm run dev',
    '```',
  ];
  if (hasBackend) {
    lines.push(
      '',
      '## Backend API + SQLite (`server/index.mjs`)',
      '',
      'Ce projet inclut un mini-backend Node.js 24 (`node:sqlite`) dans `server/` :',
      '',
      '```bash',
      'node server/index.mjs',
      '```'
    );
  }
  lines.push('', '## Build de production', '', '```bash', 'npm run build', '```', '');
  return lines.join('\n');
}

const EXCLUDED_GITHUB_DIRS = ['node_modules/', 'dist/', '.git/', '.vite/', '__pycache__/'];

/**
 * Filtre rigoureusement les fichiers avant export GitHub :
 * - Exclut toujours .env / .env.* (hors .env.example), node_modules/, dist/, .git/, *.sqlite, fichiers > 1.5 Mo
 * - Ajoute automatiquement un .gitignore sûr et un README.md s'ils sont absents.
 */
export function filterFilesForGitHubExport(
  rawFiles: Record<string, string>,
  projectName: string
): GitHubFilteredExport {
  const files: Record<string, string> = {};
  const skipped: Array<{ path: string; reason: string }> = [];
  const addedDefaults: string[] = [];

  for (const [rawPath, content] of Object.entries(rawFiles || {})) {
    const clean = String(rawPath || '').replace(/\\/g, '/').replace(/^\/+/, '').trim();
    if (!clean || clean.includes('..')) {
      skipped.push({ path: rawPath, reason: 'Chemin invalide' });
      continue;
    }
    if (
      EXCLUDED_GITHUB_DIRS.some((d) => clean === d.slice(0, -1) || clean.startsWith(d) || clean.includes(`/${d}`))
    ) {
      skipped.push({ path: clean, reason: 'Dossier généré/exclu' });
      continue;
    }
    const baseLower = (clean.split('/').pop() || '').toLowerCase();
    if (
      baseLower === '.env' ||
      (baseLower.startsWith('.env.') && !baseLower.endsWith('.example') && !baseLower.endsWith('.sample'))
    ) {
      skipped.push({ path: clean, reason: 'Secret .env exclu par sécurité' });
      continue;
    }
    if (/\.(?:sqlite|sqlite3|sqlite-wal|sqlite-shm|db|db-wal|db-shm)$/i.test(clean)) {
      skipped.push({ path: clean, reason: 'Base SQLite locale exclue' });
      continue;
    }
    const str = String(content ?? '');
    if (str.includes('\u0000')) {
      skipped.push({ path: clean, reason: 'Fichier binaire non texte exclu' });
      continue;
    }
    if (str.length > 1_500_000) {
      skipped.push({ path: clean, reason: 'Fichier > 1,5 Mo' });
      continue;
    }
    files[clean] = str;
  }

  if (!files['.gitignore']) {
    files['.gitignore'] = buildDefaultGitignore();
    addedDefaults.push('.gitignore');
  }
  if (!files['README.md']) {
    files['README.md'] = buildDefaultReadme(projectName, Boolean(files['server/index.mjs']));
    addedDefaults.push('README.md');
  }

  return { files, skipped, addedDefaults };
}

function ghHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token.trim()}`,
    Accept: 'application/vnd.github+json',
    'Content-Type': 'application/json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

async function ghFetchJson(url: string, token: string, init?: RequestInit, retries = 2): Promise<any> {
  let attempt = 0;
  while (true) {
    const res = await fetch(url, {
      ...init,
      headers: {
        ...ghHeaders(token),
        ...(init?.headers || {}),
      },
    });
    const data = await res.json().catch(() => null);
    if (res.ok) return data;

    // Retry propre sur secondary rate-limit GitHub (403/429 avec Retry-After ou message rate limit)
    const isRateLimited =
      res.status === 429 ||
      (res.status === 403 && /rate limit|secondary rate/i.test(String(data?.message || '')));
    if (isRateLimited && attempt < retries) {
      const retryAfterSec = Number(res.headers.get('Retry-After') || 0);
      const waitMs = Math.min(8000, Math.max(1200, retryAfterSec > 0 ? retryAfterSec * 1000 : 1800 * (attempt + 1)));
      await new Promise((r) => setTimeout(r, waitMs));
      attempt++;
      continue;
    }

    const msg = data?.message || `Erreur GitHub (HTTP ${res.status})`;
    const err: any = new Error(msg);
    err.status = res.status;
    throw err;
  }
}

function encodeBranchRef(branch: string): string {
  return branch
    .split('/')
    .filter(Boolean)
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

export async function verifyGitHubToken(token: string): Promise<GitHubUserInfo> {
  const data = await ghFetchJson('https://api.github.com/user', token);
  return {
    login: String(data.login || ''),
    name: data.name ? String(data.name) : null,
    avatarUrl: String(data.avatar_url || ''),
    htmlUrl: String(data.html_url || ''),
  };
}

export async function listUserGitHubRepos(token: string): Promise<GitHubRepoSummary[]> {
  const data = await ghFetchJson(
    'https://api.github.com/user/repos?sort=updated&per_page=30&affiliation=owner,collaborator',
    token
  );
  if (!Array.isArray(data)) return [];
  return data.map((r: any) => ({
    id: Number(r.id || 0),
    name: String(r.name || ''),
    fullName: String(r.full_name || ''),
    private: Boolean(r.private),
    defaultBranch: String(r.default_branch || 'main'),
    htmlUrl: String(r.html_url || ''),
    updatedAt: String(r.updated_at || ''),
  }));
}

function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/**
 * Crée (si demandé) et pousse tous les fichiers du projet en UN SEUL commit atomique via l'API GitHub Git Data.
 * Le jeton personnel reste strictement côté navigateur (jamais envoyé aux serveurs StudyCloud).
 */
export async function pushProjectToGitHub(params: {
  token: string;
  mode: 'create' | 'existing';
  owner?: string;
  repoName: string;
  description?: string;
  isPrivate?: boolean;
  branch?: string;
  commitMessage?: string;
  files: Record<string, string>;
  onProgress?: (label: string, percent: number) => void;
}): Promise<{ repoUrl: string; commitUrl: string; commitSha: string; branch: string; filesPushed: number }> {
  const { token, mode, files, onProgress } = params;
  const branch = mode === 'create' ? 'main' : ((params.branch || 'main').trim() || 'main');
  let targetBranch = branch;
  const commitMessage = (params.commitMessage || 'feat: export depuis DKD Studio (StudyCloud)').trim();
  const entries = Object.entries(files);
  if (entries.length === 0) {
    throw new Error('Aucun fichier source à pousser sur GitHub.');
  }

  onProgress?.('Vérification du compte GitHub…', 8);
  const user = await verifyGitHubToken(token);
  let owner = (params.owner || user.login).trim();
  let repo = params.repoName.trim();
  let repoUrl = `https://github.com/${owner}/${repo}`;

  if (mode === 'create') {
    const cleanName = sanitizeGitHubRepoName(repo);
    onProgress?.(`Création du dépôt ${cleanName}…`, 18);
    const created = await ghFetchJson('https://api.github.com/user/repos', token, {
      method: 'POST',
      body: JSON.stringify({
        name: cleanName,
        description: (params.description || 'Projet créé sur DKD Studio (StudyCloud)').slice(0, 200),
        private: params.isPrivate !== false,
        auto_init: true,
      }),
    });
    owner = String(created.owner?.login || user.login);
    repo = String(created.name || cleanName);
    repoUrl = String(created.html_url || repoUrl);
    // Utiliser la branche par défaut créée par GitHub (généralement main)
    if (created.default_branch) {
      targetBranch = String(created.default_branch);
    }
    // Attendre que GitHub finalise le commit auto_init (polling jusqu'à 4×)
    const createdBaseApi = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
    for (let waitTry = 0; waitTry < 4; waitTry++) {
      await new Promise((r) => setTimeout(r, 700));
      const okRef = await ghFetchJson(`${createdBaseApi}/git/ref/heads/${encodeBranchRef(targetBranch)}`, token)
        .then(() => true)
        .catch(() => false);
      if (okRef) break;
    }
  } else {
    if (repo.includes('/')) {
      const [o, r] = repo.split('/');
      owner = o.trim();
      repo = r.trim();
    }
    repoUrl = `https://github.com/${owner}/${repo}`;
  }

  const baseApi = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;

  // 1. Récupérer le commit parent de la branche (ou initialiser si dépôt vide)
  onProgress?.(`Lecture de la branche ${targetBranch}…`, 26);
  let baseCommitSha: string | null = null;
  let baseTreeSha: string | null = null;

  try {
    const ref = await ghFetchJson(`${baseApi}/git/ref/heads/${encodeBranchRef(targetBranch)}`, token);
    baseCommitSha = String(ref?.object?.sha || '');
  } catch (err: any) {
    if (err?.status === 404 || err?.status === 409) {
      // Essayer la branche par défaut du dépôt ou créer un commit initial via Contents API si dépôt vide
      const repoInfo = await ghFetchJson(baseApi, token).catch(() => null);
      const defBranch = String(repoInfo?.default_branch || 'main');
      try {
        const defRef = await ghFetchJson(`${baseApi}/git/ref/heads/${encodeBranchRef(defBranch)}`, token);
        baseCommitSha = String(defRef?.object?.sha || '');
        targetBranch = defBranch;
      } catch {
        // Dépôt totalement vide : créer d'abord .gitignore via Contents API pour amorcer la branche
        const initRes = await ghFetchJson(`${baseApi}/contents/.gitignore`, token, {
          method: 'PUT',
          body: JSON.stringify({
            message: 'chore: initialiser dépôt depuis DKD Studio',
            content: utf8ToBase64(files['.gitignore'] || buildDefaultGitignore()),
            branch: targetBranch,
          }),
        });
        baseCommitSha = String(initRes?.commit?.sha || '');
      }
    } else {
      throw err;
    }
  }

  if (baseCommitSha) {
    const baseCommit = await ghFetchJson(`${baseApi}/git/commits/${baseCommitSha}`, token);
    baseTreeSha = String(baseCommit?.tree?.sha || '');
  }

  // 2. Créer tous les blobs par lots de 5 en parallèle (évite le rate-limit secondaire GitHub)
  const treeEntries: Array<{ path: string; mode: '100644'; type: 'blob'; sha: string }> = [];
  const BATCH_SIZE = 5;
  for (let i = 0; i < entries.length; i += BATCH_SIZE) {
    const slice = entries.slice(i, i + BATCH_SIZE);
    const pct = 30 + Math.round(((i + slice.length) / entries.length) * 52);
    onProgress?.(`Envoi des fichiers (${Math.min(i + slice.length, entries.length)}/${entries.length})…`, pct);
    const results = await Promise.all(
      slice.map(async ([path, content]) => {
        const blob = await ghFetchJson(`${baseApi}/git/blobs`, token, {
          method: 'POST',
          body: JSON.stringify({
            content: utf8ToBase64(content),
            encoding: 'base64',
          }),
        });
        return { path, mode: '100644' as const, type: 'blob' as const, sha: String(blob.sha) };
      })
    );
    treeEntries.push(...results);
  }

  // 3. Créer l'arbre Git complet
  onProgress?.('Assemblage de l’arbre Git…', 86);
  const tree = await ghFetchJson(`${baseApi}/git/trees`, token, {
    method: 'POST',
    body: JSON.stringify({
      ...(baseTreeSha ? { base_tree: baseTreeSha } : {}),
      tree: treeEntries,
    }),
  });

  // 4. Créer le commit atomique
  onProgress?.('Création du commit…', 93);
  const commit = await ghFetchJson(`${baseApi}/git/commits`, token, {
    method: 'POST',
    body: JSON.stringify({
      message: commitMessage,
      tree: String(tree.sha),
      ...(baseCommitSha ? { parents: [baseCommitSha] } : {}),
    }),
  });
  const commitSha = String(commit.sha);

  // 5. Mettre à jour (ou créer) la référence de branche
  onProgress?.(`Mise à jour de la branche ${targetBranch}…`, 98);
  if (mode === 'create' || targetBranch === branch || !baseCommitSha) {
    await ghFetchJson(`${baseApi}/git/refs/heads/${encodeBranchRef(targetBranch)}`, token, {
      method: 'PATCH',
      body: JSON.stringify({ sha: commitSha, force: false }),
    });
  } else {
    // Créer la branche demandée depuis le nouveau commit
    await ghFetchJson(`${baseApi}/git/refs`, token, {
      method: 'POST',
      body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: commitSha }),
    });
    targetBranch = branch;
  }

  onProgress?.('Terminé !', 100);
  return {
    repoUrl,
    commitUrl: `${repoUrl}/commit/${commitSha}`,
    commitSha: commitSha.slice(0, 7),
    branch: targetBranch,
    filesPushed: entries.length,
  };
}
