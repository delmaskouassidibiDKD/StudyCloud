import React, { useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  History,
  Key,
  Loader2,
  ShieldCheck,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { StudioPublishHistoryEntry } from './types';

interface PublishModalProps {
  projectId: string;
  projectName: string;
  publishedSlug: string | null;
  publishedUrl: string | null;
  isPublished: boolean;
  accessType: 'public' | 'private';
  accessKey: string;
  publishHistory: StudioPublishHistoryEntry[];
  onPublish: (opts: {
    slug: string;
    title: string;
    logo: string;
    accessType: 'public' | 'private';
    accessKey: string;
  }) => Promise<void>;
  onUnpublish: () => Promise<void>;
  onClose: () => void;
}

function slugify(text: string): string {
  return (
    String(text || 'mon-app')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 44) || 'mon-app'
  );
}

export const PublishModal: React.FC<PublishModalProps> = ({
  projectName,
  publishedSlug,
  publishedUrl,
  isPublished,
  accessType: initialAccessType,
  accessKey: initialAccessKey,
  publishHistory,
  onPublish,
  onUnpublish,
  onClose,
}) => {
  const [title, setTitle] = useState(projectName || 'Mon Application');
  const [slug, setSlug] = useState(publishedSlug || slugify(projectName));
  const [accessType, setAccessType] = useState<'public' | 'private'>(initialAccessType || 'public');
  const [accessKey, setAccessKey] = useState(initialAccessKey || '');
  const [showKey, setShowKey] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const handlePublishClick = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const cleanSlug = slugify(slug);
    if (cleanSlug.length < 3) {
      setErrorMsg('Le nom de lien doit contenir au moins 3 caractères.');
      return;
    }
    if (accessType === 'private' && accessKey.trim().length < 3) {
      setErrorMsg('Définissez une clé d’accès d’au moins 3 caractères.');
      return;
    }
    setIsPublishing(true);
    try {
      await onPublish({
        slug: cleanSlug,
        title: title.trim() || projectName,
        logo: 'DKD',
        accessType,
        accessKey: accessKey.trim(),
      });
    } catch (err: any) {
      setErrorMsg(err?.message || 'Erreur lors de la publication.');
    } finally {
      setIsPublishing(false);
    }
  };

  const handleRemoveClick = async () => {
    setErrorMsg(null);
    setIsRemoving(true);
    try {
      await onUnpublish();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Impossible de retirer ce site.');
    } finally {
      setIsRemoving(false);
    }
  };

  const handleCopyUrl = async () => {
    if (!publishedUrl) return;
    try {
      await navigator.clipboard.writeText(publishedUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {}
  };

  return (
    <div className="fixed inset-0 z-[9998] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-xl bg-white dark:bg-[#111623] border border-slate-200 dark:border-slate-800 shadow-2xl text-slate-900 dark:text-slate-100">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between sticky top-0 bg-white dark:bg-[#111623] z-10">
          <div className="flex items-center gap-2.5">
            <Globe className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <div>
              <h2 className="text-sm font-bold">Publication web</h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Hébergement StudyCloud R2</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowHistory((h) => !h)}
              className={`p-1.5 rounded-md border text-xs cursor-pointer ${
                showHistory
                  ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-300 dark:border-indigo-700 text-indigo-600 dark:text-indigo-400'
                  : 'border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white'
              }`}
              title="Historique"
            >
              <History className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 space-y-4">
          {isPublished && publishedUrl && (
            <div className="rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                  <span className="w-2 h-2 rounded-full bg-emerald-500" />
                  Site en ligne
                </span>
                <a
                  href={publishedUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                >
                  Ouvrir <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
              <div className="flex items-center gap-2 bg-white dark:bg-[#0d111a] rounded-md px-2.5 py-1.5 border border-slate-200 dark:border-slate-800">
                <span className="flex-1 text-[11px] font-mono truncate">{publishedUrl}</span>
                <button
                  type="button"
                  onClick={handleCopyUrl}
                  className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[11px] font-medium flex items-center gap-1 cursor-pointer shrink-0"
                >
                  {copied ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                  {copied ? 'Copié' : 'Copier'}
                </button>
              </div>
            </div>
          )}

          {showHistory ? (
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Historique ({publishHistory.length})
              </p>
              {publishHistory.length === 0 ? (
                <p className="text-xs text-slate-500 py-6 text-center">Aucune publication enregistrée.</p>
              ) : (
                publishHistory.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#151c2c] p-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold truncate">{item.title}</p>
                      <p className="text-[11px] text-slate-500">
                        {new Date(item.publishedAt).toLocaleString('fr-FR')}
                      </p>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold shrink-0 ${
                        item.status === 'live'
                          ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                          : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {item.status === 'live' ? 'En ligne' : 'Retiré'}
                    </span>
                  </div>
                ))
              )}
            </div>
          ) : (
            <form onSubmit={handlePublishClick} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Nom du site
                </label>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full rounded-md bg-slate-50 dark:bg-[#0d111a] border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Adresse publique
                </label>
                <div className="flex items-center rounded-md bg-slate-50 dark:bg-[#0d111a] border border-slate-300 dark:border-slate-700 overflow-hidden focus-within:border-indigo-500">
                  <span className="px-3 py-2 text-xs font-mono text-slate-500 bg-slate-100 dark:bg-slate-800/80 border-r border-slate-300 dark:border-slate-700 shrink-0">
                    /sites/
                  </span>
                  <input
                    value={slug}
                    onChange={(e) => setSlug(e.target.value)}
                    className="flex-1 min-w-0 bg-transparent px-3 py-2 text-xs font-mono focus:outline-none"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Accès
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setAccessType('public')}
                    className={`p-3 rounded-lg border text-left cursor-pointer ${
                      accessType === 'public'
                        ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-500'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <p className="text-xs font-semibold flex items-center gap-1.5">
                      <Globe className="w-3.5 h-3.5 text-indigo-500" /> Public
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">Ouvert via le lien</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAccessType('private')}
                    className={`p-3 rounded-lg border text-left cursor-pointer ${
                      accessType === 'private'
                        ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-500'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <p className="text-xs font-semibold flex items-center gap-1.5">
                      <Key className="w-3.5 h-3.5 text-indigo-500" /> Privé
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">Protégé par mot de passe</p>
                  </button>
                </div>

                {accessType === 'private' && (
                  <div className="relative">
                    <input
                      type={showKey ? 'text' : 'password'}
                      value={accessKey}
                      onChange={(e) => setAccessKey(e.target.value)}
                      placeholder="Clé d'accès..."
                      className="w-full rounded-md bg-slate-50 dark:bg-[#0d111a] border border-slate-300 dark:border-slate-700 pl-3 pr-9 py-2 text-xs focus:border-indigo-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowKey((s) => !s)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 cursor-pointer"
                    >
                      {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                )}
              </div>

              <div className="rounded-lg bg-slate-50 dark:bg-[#151c2c] border border-slate-200 dark:border-slate-800 p-3 flex items-start gap-2 text-[11px] text-slate-600 dark:text-slate-400">
                <ShieldCheck className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                <span>Site hébergé en sandbox isolée et comptabilisé dans votre espace Mon stockage StudyCloud.</span>
              </div>

              {errorMsg && (
                <div className="rounded-md bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                  {errorMsg}
                </div>
              )}

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="submit"
                  disabled={isPublishing}
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-md bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 px-4 py-2.5 text-xs font-semibold text-white cursor-pointer"
                >
                  {isPublishing ? <Loader2 className="w-4 h-4 animate-spin" /> : <UploadCloud className="w-4 h-4" />}
                  {isPublished ? 'Mettre à jour en ligne' : 'Publier'}
                </button>

                {isPublished && (
                  <button
                    type="button"
                    onClick={handleRemoveClick}
                    disabled={isRemoving}
                    className="inline-flex items-center justify-center gap-1.5 rounded-md border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 hover:bg-rose-100 dark:hover:bg-rose-950/60 px-3.5 py-2.5 text-xs font-semibold text-rose-700 dark:text-rose-300 cursor-pointer"
                  >
                    {isRemoving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                    Retirer
                  </button>
                )}
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
