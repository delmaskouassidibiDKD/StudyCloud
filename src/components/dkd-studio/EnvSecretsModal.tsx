import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { StudioEnvSecret } from './types';
import { fetchProjectSecrets, saveProjectSecrets } from './sandboxClient';
import { parseDotEnvBlock } from './projectSearch';

interface EnvSecretsModalProps {
  projectId: string;
  isPreviewRunning: boolean;
  onRestartPreview?: () => void;
  onSecretsCountChange?: (count: number) => void;
  onNotify?: (kind: 'success' | 'error', message: string) => void;
  onClose: () => void;
}

export const EnvSecretsModal: React.FC<EnvSecretsModalProps> = ({
  projectId,
  isPreviewRunning,
  onRestartPreview,
  onSecretsCountChange,
  onNotify,
  onClose,
}) => {
  const [secrets, setSecrets] = useState<StudioEnvSecret[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [revealedKeys, setRevealedKeys] = useState<Record<string, boolean>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [newKey, setNewKey] = useState('');
  const [newValue, setNewValue] = useState('');
  const [showBulkImport, setShowBulkImport] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);
  const onCloseRef = useRef(onClose);
  const onSecretsCountRef = useRef(onSecretsCountChange);
  onCloseRef.current = onClose;
  onSecretsCountRef.current = onSecretsCountChange;

  const loadFromServer = useCallback(async () => {
    setLoading(true);
    setLoadFailed(false);
    setErrorMsg(null);
    const res = await fetchProjectSecrets(projectId);
    if (!res.ok) {
      setLoadFailed(true);
      setErrorMsg(res.error || 'Impossible de charger les secrets existants. Réessayez avant d’enregistrer.');
      setLoading(false);
      return;
    }
    setSecrets(res.secrets);
    onSecretsCountRef.current?.(res.secrets.length);
    setLoading(false);
  }, [projectId]);

  // Charger UNIQUEMENT quand projectId change (jamais sur re-rendu parent / changement d'onClose !)
  useEffect(() => {
    void loadFromServer();
  }, [loadFromServer]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  const handleAddRow = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const cleanKey = newKey.trim().toUpperCase();
    if (!cleanKey) return;
    if (!/^[A-Z_][A-Z0-9_]{0,63}$/.test(cleanKey)) {
      setErrorMsg('Nom de variable invalide : utilisez uniquement A-Z, 0-9 et _ (ex: VITE_API_URL ou STRIPE_SECRET_KEY).');
      return;
    }
    setSecrets((prev) => {
      const filtered = prev.filter((item) => item.key !== cleanKey);
      return [
        ...filtered,
        {
          key: cleanKey,
          value: newValue,
          isPublicVite: cleanKey.startsWith('VITE_'),
        },
      ].sort((a, b) => a.key.localeCompare(b.key));
    });
    setNewKey('');
    setNewValue('');
    setDirty(true);
    setSavedNotice(false);
  };

  const handleBulkImport = () => {
    setErrorMsg(null);
    const parsed = parseDotEnvBlock(bulkText);
    if (parsed.length === 0) {
      setErrorMsg('Aucune ligne KEY=VALUE valide détectée dans le bloc collé.');
      return;
    }
    setSecrets((prev) => {
      const map = new Map<string, StudioEnvSecret>();
      for (const item of prev) map.set(item.key, item);
      for (const item of parsed) {
        map.set(item.key, {
          key: item.key,
          value: item.value,
          isPublicVite: item.key.startsWith('VITE_'),
        });
      }
      return Array.from(map.values()).sort((a, b) => a.key.localeCompare(b.key));
    });
    setBulkText('');
    setShowBulkImport(false);
    setDirty(true);
    setSavedNotice(false);
  };

  const handleSave = async () => {
    if (loadFailed) {
      setErrorMsg('Rechargez les secrets existants avant d’enregistrer pour éviter d’écraser vos variables.');
      return;
    }
    setErrorMsg(null);
    let nextList = [...secrets];
    const pendingKey = newKey.trim().toUpperCase();
    if (pendingKey) {
      if (!/^[A-Z_][A-Z0-9_]{0,63}$/.test(pendingKey)) {
        setErrorMsg('Nom de variable invalide : utilisez uniquement A-Z, 0-9 et _ (ex: VITE_API_URL).');
        return;
      }
      nextList = [
        ...nextList.filter((item) => item.key !== pendingKey),
        { key: pendingKey, value: newValue, isPublicVite: pendingKey.startsWith('VITE_') },
      ].sort((a, b) => a.key.localeCompare(b.key));
    }
    setSaving(true);
    try {
      const res = await saveProjectSecrets(
        projectId,
        nextList.map((s) => ({ key: s.key, value: s.value }))
      );
      if (!res.ok) {
        setErrorMsg(res.error || "Impossible d'enregistrer les variables.");
        return;
      }
      setSecrets(res.secrets);
      setNewKey('');
      setNewValue('');
      setDirty(false);
      setSavedNotice(true);
      onSecretsCountRef.current?.(res.secrets.length);
      onNotify?.('success', `${res.secrets.length} variable(s) .env synchronisée(s) dans le conteneur Linux.`);
    } catch (err: any) {
      setErrorMsg(err?.message || "Erreur réseau lors de l'enregistrement.");
    } finally {
      setSaving(false);
    }
  };

  const handleCopyUsage = async (entry: StudioEnvSecret) => {
    const snippet = entry.isPublicVite
      ? `import.meta.env.${entry.key}`
      : `process.env.${entry.key}`;
    try {
      await navigator.clipboard.writeText(snippet);
      setCopiedKey(entry.key);
      setTimeout(() => setCopiedKey(null), 1500);
    } catch {}
  };

  const modalNode = (
    <div
      className="fixed inset-0 z-[100025] bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[88vh] rounded-2xl bg-[#18181b] border border-neutral-800 shadow-2xl text-neutral-100 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-neutral-800 flex items-center justify-between gap-2 bg-[#141417]">
          <div className="flex items-center gap-2.5 min-w-0">
            <KeyRound className="w-4 h-4 text-amber-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-white truncate">Secrets &amp; Variables d&apos;environnement (.env)</h2>
              <p className="text-[11px] text-neutral-400 truncate">
                Isolés du code source, jamais exposés à l&apos;IA ni inclus dans les exports GitHub/ZIP
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowBulkImport((v) => !v)}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer ${
                showBulkImport
                  ? 'bg-amber-500/20 border-amber-500/40 text-amber-200'
                  : 'bg-neutral-800 border-neutral-700 text-neutral-300 hover:text-white'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              Coller .env
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-7 h-7 rounded-lg bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-neutral-300 flex items-center justify-center cursor-pointer"
              aria-label="Fermer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4">
          <div className="rounded-xl bg-[#121215] border border-neutral-800 p-3 flex items-start gap-2.5 text-[11px] text-neutral-400 leading-relaxed">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <span className="text-neutral-200 font-semibold">Préfixe VITE_</span> = accessible côté navigateur (
              <code className="text-sky-300">import.meta.env.VITE_...</code>). Les autres variables restent{' '}
              <span className="text-neutral-200 font-semibold">100 % côté serveur Linux</span> (
              <code className="text-amber-300">process.env</code> / Python <code className="text-amber-300">os.environ</code>).
            </div>
          </div>

          {errorMsg && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/40 px-3 py-2 text-xs text-rose-200 flex items-center justify-between gap-2">
              <span>{errorMsg}</span>
              {loadFailed && (
                <button
                  type="button"
                  onClick={() => void loadFromServer()}
                  className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-[11px] font-semibold text-white shrink-0 cursor-pointer"
                >
                  Réessayer
                </button>
              )}
            </div>
          )}

          {savedNotice && isPreviewRunning && onRestartPreview && (
            <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/35 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-emerald-200">
              <span>Secrets enregistrés dans /workspace/.env. Redémarrez le serveur pour les recharger.</span>
              <button
                type="button"
                onClick={() => {
                  onRestartPreview();
                  onClose();
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500 text-neutral-950 font-bold text-[11px] shrink-0 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                Redémarrer
              </button>
            </div>
          )}

          {showBulkImport && (
            <div className="rounded-xl bg-[#121215] border border-amber-500/30 p-3.5 space-y-2">
              <p className="text-xs font-semibold text-amber-200">Importer un bloc .env (format KEY=VALUE)</p>
              <textarea
                rows={4}
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                placeholder={'VITE_PUBLIC_API=https://api.exemple.com\nSTRIPE_SECRET_KEY=sk_live_...'}
                className="w-full rounded-lg bg-[#1b1b20] border border-neutral-700 p-2.5 text-xs font-mono text-white placeholder:text-neutral-500 focus:outline-none focus:border-amber-400"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowBulkImport(false)}
                  className="px-2.5 py-1 rounded-lg bg-neutral-800 text-xs text-neutral-300 cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  onClick={handleBulkImport}
                  className="px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-neutral-950 text-xs font-bold cursor-pointer"
                >
                  Importer les lignes
                </button>
              </div>
            </div>
          )}

          {/* Add new secret form */}
          <form onSubmit={handleAddRow} className="rounded-xl bg-[#121215] border border-neutral-800 p-3.5 space-y-2.5">
            <p className="text-[11px] font-semibold text-neutral-300">Ajouter ou mettre à jour une variable</p>
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
              <input
                type="text"
                value={newKey}
                onChange={(e) => setNewKey(e.target.value.toUpperCase())}
                placeholder="EX: VITE_API_URL"
                className="sm:col-span-2 rounded-lg bg-[#1b1b20] border border-neutral-700 px-2.5 py-1.5 text-xs font-mono text-white placeholder:text-neutral-500 focus:outline-none focus:border-amber-400"
              />
              <input
                type="password"
                value={newValue}
                onChange={(e) => setNewValue(e.target.value)}
                placeholder="Valeur secrète…"
                className="sm:col-span-2 rounded-lg bg-[#1b1b20] border border-neutral-700 px-2.5 py-1.5 text-xs font-mono text-white placeholder:text-neutral-500 focus:outline-none focus:border-amber-400"
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-xs font-semibold text-white cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Ajouter
              </button>
            </div>
          </form>

          {/* List */}
          {loading ? (
            <div className="py-8 flex items-center justify-center gap-2 text-xs text-neutral-400">
              <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
              Chargement des secrets du projet…
            </div>
          ) : secrets.length === 0 ? (
            <div className="py-8 text-center text-xs text-neutral-500 rounded-xl border border-dashed border-neutral-800">
              Aucune variable d&apos;environnement configurée pour ce projet.
            </div>
          ) : (
            <div className="space-y-2">
              {secrets.map((entry) => {
                const isShown = Boolean(revealedKeys[entry.key]);
                return (
                  <div
                    key={entry.key}
                    className="rounded-xl bg-[#121215] border border-neutral-800 p-3 flex flex-col sm:flex-row sm:items-center gap-2.5"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-mono font-bold text-white">{entry.key}</span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[9px] font-semibold border ${
                            entry.isPublicVite
                              ? 'bg-sky-500/15 border-sky-500/30 text-sky-300'
                              : 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                          }`}
                        >
                          {entry.isPublicVite ? 'Client Vite' : 'Serveur privé'}
                        </span>
                      </div>
                      <input
                        type={isShown ? 'text' : 'password'}
                        value={entry.value}
                        onChange={(e) => {
                          const nextVal = e.target.value;
                          setSecrets((prev) =>
                            prev.map((s) => (s.key === entry.key ? { ...s, value: nextVal } : s))
                          );
                          setDirty(true);
                          setSavedNotice(false);
                        }}
                        className="w-full rounded-lg bg-[#1b1b20] border border-neutral-800 px-2.5 py-1 text-[11px] font-mono text-neutral-200 focus:outline-none focus:border-neutral-600"
                      />
                    </div>
                    <div className="flex items-center gap-1 shrink-0 self-end sm:self-center">
                      <button
                        type="button"
                        onClick={() =>
                          setRevealedKeys((prev) => ({ ...prev, [entry.key]: !prev[entry.key] }))
                        }
                        title={isShown ? 'Masquer' : 'Révéler'}
                        className="p-1.5 rounded-lg bg-neutral-800/80 hover:bg-neutral-700 text-neutral-300 cursor-pointer"
                      >
                        {isShown ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCopyUsage(entry)}
                        title="Copier le code d'accès (import.meta.env / process.env)"
                        className="p-1.5 rounded-lg bg-neutral-800/80 hover:bg-neutral-700 text-neutral-300 cursor-pointer"
                      >
                        {copiedKey === entry.key ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSecrets((prev) => prev.filter((s) => s.key !== entry.key));
                          setDirty(true);
                          setSavedNotice(false);
                        }}
                        title="Supprimer cette variable"
                        className="p-1.5 rounded-lg bg-neutral-800/80 hover:bg-rose-500/20 text-neutral-400 hover:text-rose-300 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-neutral-800 bg-[#141417] flex items-center justify-between gap-2">
          <span className="text-[11px] text-neutral-400">
            {dirty ? 'Modifications non enregistrées' : `${secrets.length} variable(s) active(s)`}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-xs font-medium text-neutral-200 cursor-pointer"
            >
              Fermer
            </button>
            <button
              type="button"
              disabled={saving || loadFailed || loading || (!dirty && !newKey.trim() && savedNotice)}
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-xs font-bold text-neutral-950 cursor-pointer"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Enregistrer dans .env
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
};

export default EnvSecretsModal;
