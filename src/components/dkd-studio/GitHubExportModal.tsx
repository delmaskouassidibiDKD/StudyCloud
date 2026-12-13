import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckCircle2,
  ExternalLink,
  GitBranch,
  KeyRound,
  Loader2,
  Lock,
  Globe,
  ShieldAlert,
  ShieldCheck,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  filterFilesForGitHubExport,
  GitHubRepoSummary,
  GitHubUserInfo,
  listUserGitHubRepos,
  pushProjectToGitHub,
  sanitizeGitHubRepoName,
  verifyGitHubToken,
} from './githubExport';
import { scanProjectSecurity } from './securityScanner';

interface GitHubExportModalProps {
  projectName: string;
  files: Record<string, string>;
  onNotify?: (kind: 'success' | 'error', message: string) => void;
  onClose: () => void;
}

const SESSION_GH_TOKEN_KEY = 'dkd_studio_gh_session_token_v1';

export const GitHubExportModal: React.FC<GitHubExportModalProps> = ({
  projectName,
  files,
  onNotify,
  onClose,
}) => {
  const [token, setToken] = useState<string>(() => {
    try {
      return sessionStorage.getItem(SESSION_GH_TOKEN_KEY) || '';
    } catch {
      return '';
    }
  });
  const [rememberSession, setRememberSession] = useState<boolean>(() => {
    try {
      return Boolean(sessionStorage.getItem(SESSION_GH_TOKEN_KEY));
    } catch {
      return false;
    }
  });
  const [user, setUser] = useState<GitHubUserInfo | null>(null);
  const [repos, setRepos] = useState<GitHubRepoSummary[]>([]);
  const [verifying, setVerifying] = useState(false);

  const [mode, setMode] = useState<'create' | 'existing'>('create');
  const [repoName, setRepoName] = useState(() => sanitizeGitHubRepoName(projectName));
  const [selectedExistingRepo, setSelectedExistingRepo] = useState('');
  const [branch, setBranch] = useState('main');
  const [isPrivate, setIsPrivate] = useState(true);
  const [commitMessage, setCommitMessage] = useState(`feat: export ${projectName || 'projet'} depuis DKD Studio`);

  const [isPushing, setIsPushing] = useState(false);
  const [progress, setProgress] = useState<{ label: string; percent: number } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pushResult, setPushResult] = useState<{
    repoUrl: string;
    commitUrl: string;
    commitSha: string;
    branch: string;
    filesPushed: number;
  } | null>(null);

  const prepared = useMemo(() => filterFilesForGitHubExport(files, projectName), [files, projectName]);
  const highFindings = useMemo(
    () => scanProjectSecurity(prepared.files).filter((f) => f.severity === 'high'),
    [prepared.files]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isPushing) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose, isPushing]);

  const handleVerifyAccount = async () => {
    if (!token.trim()) {
      setErrorMsg('Collez un jeton GitHub (Personal Access Token avec droit repo / Contents: Write).');
      return;
    }
    setErrorMsg(null);
    setVerifying(true);
    try {
      const info = await verifyGitHubToken(token.trim());
      setUser(info);
      try {
        if (rememberSession) sessionStorage.setItem(SESSION_GH_TOKEN_KEY, token.trim());
        else sessionStorage.removeItem(SESSION_GH_TOKEN_KEY);
      } catch {}
      const repoList = await listUserGitHubRepos(token.trim()).catch(() => []);
      setRepos(repoList);
      if (repoList.length > 0 && !selectedExistingRepo) {
        setSelectedExistingRepo(repoList[0].fullName);
        setBranch(repoList[0].defaultBranch || 'main');
      }
    } catch (err: any) {
      setUser(null);
      setErrorMsg(err?.message || 'Jeton GitHub invalide ou droits insuffisants.');
    } finally {
      setVerifying(false);
    }
  };

  const handlePush = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token.trim()) {
      setErrorMsg('Saisissez votre jeton GitHub avant de pousser.');
      return;
    }
    const targetRepo = mode === 'create' ? repoName.trim() : selectedExistingRepo.trim();
    if (!targetRepo) {
      setErrorMsg('Indiquez un nom de dépôt GitHub.');
      return;
    }
    setErrorMsg(null);
    setPushResult(null);
    setIsPushing(true);
    setProgress({ label: 'Initialisation…', percent: 5 });
    try {
      try {
        if (rememberSession) sessionStorage.setItem(SESSION_GH_TOKEN_KEY, token.trim());
        else sessionStorage.removeItem(SESSION_GH_TOKEN_KEY);
      } catch {}
      const res = await pushProjectToGitHub({
        token: token.trim(),
        mode,
        repoName: targetRepo,
        isPrivate,
        branch: branch.trim() || 'main',
        commitMessage,
        files: prepared.files,
        onProgress: (label, percent) => setProgress({ label, percent }),
      });
      setPushResult(res);
      onNotify?.('success', `${res.filesPushed} fichiers poussés sur GitHub (${res.commitSha}) !`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Échec du push GitHub.');
    } finally {
      setIsPushing(false);
    }
  };

  const modalNode = (
    <div
      className="fixed inset-0 z-[100025] bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      onClick={() => !isPushing && onClose()}
    >
      <div
        className="w-full max-w-lg max-h-[88vh] rounded-2xl bg-[#18181b] border border-neutral-800 shadow-2xl text-neutral-100 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-neutral-800 flex items-center justify-between gap-2 bg-[#141417]">
          <div className="flex items-center gap-2.5 min-w-0">
            <GitBranch className="w-4 h-4 text-orange-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-white truncate">Exporter &amp; Pousser sur GitHub</h2>
              <p className="text-[11px] text-neutral-400 truncate">
                1 commit atomique direct navigateur → GitHub (votre jeton ne transite jamais par nos serveurs)
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isPushing}
            onClick={onClose}
            className="w-7 h-7 rounded-lg bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-neutral-300 flex items-center justify-center cursor-pointer disabled:opacity-40"
            aria-label="Fermer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <form onSubmit={handlePush} className="p-5 overflow-y-auto space-y-4">
          {/* Résultat réussi */}
          {pushResult && (
            <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3.5 space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold text-emerald-300">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                {pushResult.filesPushed} fichiers poussés sur la branche {pushResult.branch} ({pushResult.commitSha})
              </div>
              <div className="flex items-center gap-3 text-xs">
                <a
                  href={pushResult.repoUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-sky-400 hover:underline"
                >
                  Ouvrir le dépôt <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <a
                  href={pushResult.commitUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-neutral-300 hover:text-white hover:underline"
                >
                  Voir le commit <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
          )}

          {/* Alerte sécurité avant push */}
          {highFindings.length > 0 && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 flex items-start gap-2 text-[11px] text-rose-200">
              <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">{highFindings.length} alerte(s) sécurité critique(s) détectée(s)</p>
                <p className="text-rose-200/80 mt-0.5">
                  Vérifiez {highFindings.map((f) => f.file).slice(0, 3).join(', ')} dans le Centre de sécurité avant de pousser en public.
                </p>
              </div>
            </div>
          )}

          {/* Étape 1 : Jeton GitHub */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-semibold text-neutral-300 flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-amber-400" />
                Jeton GitHub (Personal Access Token)
              </label>
              <a
                href="https://github.com/settings/tokens/new?scopes=repo&description=DKD-Studio-Export"
                target="_blank"
                rel="noopener noreferrer"
                className="text-[11px] text-sky-400 hover:underline"
              >
                Créer un jeton →
              </a>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="password"
                value={token}
                onChange={(e) => {
                  setToken(e.target.value);
                  if (user) setUser(null);
                }}
                placeholder="ghp_... ou github_pat_..."
                className="flex-1 min-w-0 rounded-xl bg-[#121215] border border-neutral-700 px-3 py-2 text-xs font-mono text-white placeholder:text-neutral-500 focus:outline-none focus:border-orange-500"
              />
              <button
                type="button"
                disabled={verifying || !token.trim()}
                onClick={handleVerifyAccount}
                className="px-3 py-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 disabled:opacity-40 border border-neutral-700 text-xs font-semibold text-white shrink-0 cursor-pointer flex items-center gap-1.5"
              >
                {verifying && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Connecter
              </button>
            </div>
            <div className="flex items-center justify-between gap-2">
              <label className="inline-flex items-center gap-1.5 text-[11px] text-neutral-400 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberSession}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setRememberSession(checked);
                    try {
                      if (!checked) sessionStorage.removeItem(SESSION_GH_TOKEN_KEY);
                    } catch {}
                  }}
                  className="rounded border-neutral-600 bg-neutral-900"
                />
                Mémoriser pour cet onglet uniquement
              </label>
              {user && (
                <span className="inline-flex items-center gap-1.5 text-[11px] text-emerald-400 font-medium">
                  <ShieldCheck className="w-3.5 h-3.5" />@{user.login}
                </span>
              )}
            </div>
          </div>

          {/* Étape 2 : Nouveau dépôt ou dépôt existant */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setMode('create')}
              className={`p-2.5 rounded-xl border text-left cursor-pointer ${
                mode === 'create'
                  ? 'bg-neutral-800 border-neutral-500 text-white'
                  : 'bg-[#121215] border-neutral-800 text-neutral-400'
              }`}
            >
              <p className="text-xs font-semibold">Nouveau dépôt</p>
              <p className="text-[10px] text-neutral-400 mt-0.5">Crée et pousse automatiquement</p>
            </button>
            <button
              type="button"
              onClick={() => setMode('existing')}
              className={`p-2.5 rounded-xl border text-left cursor-pointer ${
                mode === 'existing'
                  ? 'bg-neutral-800 border-neutral-500 text-white'
                  : 'bg-[#121215] border-neutral-800 text-neutral-400'
              }`}
            >
              <p className="text-xs font-semibold">Dépôt existant</p>
              <p className="text-[10px] text-neutral-400 mt-0.5">Met à jour une branche</p>
            </button>
          </div>

          {mode === 'create' ? (
            <div className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-neutral-300">Nom du dépôt</label>
                <input
                  type="text"
                  value={repoName}
                  onChange={(e) => setRepoName(e.target.value)}
                  className="w-full rounded-xl bg-[#121215] border border-neutral-700 px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-orange-500"
                />
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsPrivate(true)}
                  className={`flex-1 py-2 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                    isPrivate
                      ? 'bg-neutral-800 border-neutral-500 text-white'
                      : 'bg-[#121215] border-neutral-800 text-neutral-400'
                  }`}
                >
                  <Lock className="w-3.5 h-3.5 text-amber-400" /> Privé (Recommandé)
                </button>
                <button
                  type="button"
                  onClick={() => setIsPrivate(false)}
                  className={`flex-1 py-2 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                    !isPrivate
                      ? 'bg-neutral-800 border-neutral-500 text-white'
                      : 'bg-[#121215] border-neutral-800 text-neutral-400'
                  }`}
                >
                  <Globe className="w-3.5 h-3.5 text-sky-400" /> Public
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div className="sm:col-span-2 space-y-1">
                <label className="text-xs font-semibold text-neutral-300">Dépôt (owner/repo)</label>
                {repos.length > 0 ? (
                  <select
                    value={selectedExistingRepo}
                    onChange={(e) => {
                      setSelectedExistingRepo(e.target.value);
                      const found = repos.find((r) => r.fullName === e.target.value);
                      if (found) setBranch(found.defaultBranch || 'main');
                    }}
                    className="w-full rounded-xl bg-[#121215] border border-neutral-700 px-3 py-2 text-xs font-mono text-white focus:outline-none"
                  >
                    {repos.map((r) => (
                      <option key={r.id} value={r.fullName}>
                        {r.fullName} {r.private ? '(privé)' : '(public)'}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={selectedExistingRepo}
                    onChange={(e) => setSelectedExistingRepo(e.target.value)}
                    placeholder="utilisateur/mon-depot"
                    className="w-full rounded-xl bg-[#121215] border border-neutral-700 px-3 py-2 text-xs font-mono text-white focus:outline-none"
                  />
                )}
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-neutral-300">Branche</label>
                <input
                  type="text"
                  value={branch}
                  onChange={(e) => setBranch(e.target.value)}
                  placeholder="main"
                  className="w-full rounded-xl bg-[#121215] border border-neutral-700 px-3 py-2 text-xs font-mono text-white focus:outline-none"
                />
              </div>
            </div>
          )}

          <div className="space-y-1">
            <label className="text-xs font-semibold text-neutral-300">Message de commit</label>
            <input
              type="text"
              value={commitMessage}
              onChange={(e) => setCommitMessage(e.target.value)}
              className="w-full rounded-xl bg-[#121215] border border-neutral-700 px-3 py-2 text-xs text-white focus:outline-none focus:border-orange-500"
            />
          </div>

          <div className="rounded-xl bg-[#121215] border border-neutral-800 p-3 text-[11px] text-neutral-400 flex items-center justify-between gap-2">
            <span>
              <strong className="text-neutral-200">{Object.keys(prepared.files).length}</strong> fichier(s) prêts
              {prepared.addedDefaults.length > 0 ? ` (+ ${prepared.addedDefaults.join(', ')})` : ''}
            </span>
            <span className="text-emerald-400 shrink-0">.env &amp; node_modules exclus</span>
          </div>

          {isPushing && progress && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-neutral-300">
                <span>{progress.label}</span>
                <span className="font-mono">{progress.percent}%</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-neutral-800 overflow-hidden">
                <div
                  className="h-full bg-orange-500 transition-all duration-300"
                  style={{ width: `${progress.percent}%` }}
                />
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/40 px-3 py-2 text-xs text-rose-200">
              {errorMsg}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={isPushing}
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-xs font-medium text-neutral-200 cursor-pointer disabled:opacity-40"
            >
              Fermer
            </button>
            <button
              type="submit"
              disabled={isPushing || !token.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white hover:bg-neutral-200 disabled:opacity-40 text-xs font-bold text-neutral-950 cursor-pointer"
            >
              {isPushing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UploadCloud className="w-3.5 h-3.5" />}
              {mode === 'create' ? 'Créer & Pousser sur GitHub' : 'Pousser sur GitHub'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
};

export default GitHubExportModal;
