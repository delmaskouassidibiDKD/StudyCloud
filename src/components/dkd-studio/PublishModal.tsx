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
  Rocket,
  ShieldCheck,
  Trash2,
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

const LOGOS = ['🚀', '⚡', '🎓', '🛒', '💼', '🎨', '📊', '🐍', '🌍', '✨'];

function slugify(text: string): string {
  return String(text || 'mon-app')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 44) || 'mon-app';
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
  const [logo, setLogo] = useState('🚀');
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
      setErrorMsg('Choisissez une clé d’accès d’au moins 3 caractères pour un site privé.');
      return;
    }
    setIsPublishing(true);
    try {
      await onPublish({
        slug: cleanSlug,
        title: title.trim() || projectName,
        logo,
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
    <div className="fixed inset-0 z-[9998] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
      <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl bg-[#141720] border border-white/15 shadow-2xl text-neutral-100">
        {/* En-tête */}
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between sticky top-0 bg-[#141720] z-10">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-orange-500/15 border border-orange-500/35 flex items-center justify-center text-orange-400">
              <Globe className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white">Publication sur Internet</h2>
              <p className="text-[11px] text-neutral-400">Hébergement sécurisé StudyCloud R2</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowHistory((h) => !h)}
              className={`p-2 rounded-xl border text-xs cursor-pointer transition-colors ${
                showHistory
                  ? 'bg-orange-500/20 border-orange-500/40 text-orange-300'
                  : 'bg-white/5 border-white/10 text-neutral-400 hover:text-white'
              }`}
              title="Historique des publications"
            >
              <History className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-neutral-300 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 space-y-5">
          {/* Bandeau statut en ligne */}
          {isPublished && publishedUrl && (
            <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-300">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                  Site en ligne
                </span>
                <a
                  href={publishedUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-200 hover:underline"
                >
                  Ouvrir <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
              <div className="flex items-center gap-2 bg-[#0d1119] rounded-lg px-2.5 py-2 border border-white/10">
                <span className="flex-1 text-[11px] font-mono text-neutral-200 truncate">
                  {publishedUrl}
                </span>
                <button
                  type="button"
                  onClick={handleCopyUrl}
                  className="px-2 py-1 rounded-md bg-white/10 hover:bg-white/15 text-[11px] font-semibold text-white flex items-center gap-1 cursor-pointer shrink-0"
                >
                  {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  {copied ? 'Copié' : 'Copier'}
                </button>
              </div>
            </div>
          )}

          {showHistory ? (
            <div className="space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-400">
                Historique des déploiements ({publishHistory.length})
              </h3>
              {publishHistory.length === 0 ? (
                <p className="text-xs text-neutral-500 py-6 text-center">
                  Aucune publication enregistrée pour ce projet.
                </p>
              ) : (
                publishHistory.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-xl border border-white/10 bg-[#1a1d27] p-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white truncate">{item.title}</p>
                      <p className="text-[11px] text-neutral-400 truncate">
                        {new Date(item.publishedAt).toLocaleString('fr-FR')}
                      </p>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                        item.status === 'live'
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-rose-500/15 text-rose-300'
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
              {/* Nom & Logo */}
              <div className="space-y-2">
                <label className="text-xs font-semibold text-neutral-300">Nom de l'application</label>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full rounded-xl bg-[#0e1017] border border-white/10 px-3.5 py-2.5 text-sm text-white focus:border-orange-500 focus:outline-none"
                  placeholder="Mon Portfolio Pro"
                />
                <div className="flex items-center gap-1.5 flex-wrap pt-1">
                  {LOGOS.map((emo) => (
                    <button
                      key={emo}
                      type="button"
                      onClick={() => setLogo(emo)}
                      className={`w-8 h-8 rounded-lg flex items-center justify-center text-base cursor-pointer transition-all ${
                        logo === emo
                          ? 'bg-orange-500/25 border border-orange-500 scale-105'
                          : 'bg-white/5 border border-white/5 hover:bg-white/10'
                      }`}
                    >
                      {emo}
                    </button>
                  ))}
                </div>
              </div>

              {/* Lien public personnalisé */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-neutral-300">Lien personnalisé</label>
                <div className="flex items-center rounded-xl bg-[#0e1017] border border-white/10 overflow-hidden focus-within:border-orange-500">
                  <span className="px-3 py-2.5 text-[11px] font-mono text-neutral-500 bg-white/[0.03] border-r border-white/10 shrink-0">
                    /sites/
                  </span>
                  <input
                    value={slug}
                    onChange={(e) => setSlug(e.target.value)}
                    className="flex-1 min-w-0 bg-transparent px-3 py-2.5 text-xs font-mono text-white focus:outline-none"
                    placeholder="mon-projet-dkd"
                  />
                </div>
              </div>

              {/* Visibilité Public / Privé */}
              <div className="space-y-2">
                <label className="text-xs font-semibold text-neutral-300">Confidentialité</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setAccessType('public')}
                    className={`p-3 rounded-xl border text-left cursor-pointer transition-colors ${
                      accessType === 'public'
                        ? 'bg-orange-500/15 border-orange-500/50 text-white'
                        : 'bg-[#0e1017] border-white/10 text-neutral-400 hover:text-white'
                    }`}
                  >
                    <p className="text-xs font-bold flex items-center gap-1.5">
                      <Globe className="w-3.5 h-3.5 text-orange-400" /> Public
                    </p>
                    <p className="text-[10px] text-neutral-400 mt-0.5">Accessible à toute personne ayant le lien</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAccessType('private')}
                    className={`p-3 rounded-xl border text-left cursor-pointer transition-colors ${
                      accessType === 'private'
                        ? 'bg-orange-500/15 border-orange-500/50 text-white'
                        : 'bg-[#0e1017] border-white/10 text-neutral-400 hover:text-white'
                    }`}
                  >
                    <p className="text-xs font-bold flex items-center gap-1.5">
                      <Key className="w-3.5 h-3.5 text-amber-400" /> Privé (Clé)
                    </p>
                    <p className="text-[10px] text-neutral-400 mt-0.5">Protégé par une clé d'accès secrète</p>
                  </button>
                </div>

                {accessType === 'private' && (
                  <div className="relative mt-2">
                    <input
                      type={showKey ? 'text' : 'password'}
                      value={accessKey}
                      onChange={(e) => setAccessKey(e.target.value)}
                      placeholder="Définir la clé d'accès..."
                      className="w-full rounded-xl bg-[#0e1017] border border-white/10 pl-3.5 pr-10 py-2.5 text-xs text-white focus:border-orange-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowKey((s) => !s)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-white cursor-pointer"
                    >
                      {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                )}
              </div>

              <div className="rounded-xl bg-sky-500/10 border border-sky-500/20 p-3 flex items-start gap-2.5 text-[11px] text-sky-200">
                <ShieldCheck className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                <span>
                  Votre site publié est isolé en sandbox sécurisée et comptabilisé dans votre quota <strong>Mon stockage</strong> StudyCloud.
                </span>
              </div>

              {errorMsg && (
                <div className="rounded-xl bg-rose-500/15 border border-rose-500/40 px-3.5 py-2.5 text-xs text-rose-200">
                  {errorMsg}
                </div>
              )}

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="submit"
                  disabled={isPublishing}
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 hover:brightness-110 disabled:opacity-50 px-4 py-3 text-xs font-bold text-white cursor-pointer shadow-lg shadow-orange-500/20"
                >
                  {isPublishing ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Rocket className="w-4 h-4" />
                  )}
                  {isPublished ? 'Mettre à jour en ligne' : 'Publier sur Internet'}
                </button>

                {isPublished && (
                  <button
                    type="button"
                    onClick={handleRemoveClick}
                    disabled={isRemoving}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 px-3.5 py-3 text-xs font-bold text-rose-300 cursor-pointer"
                    title="Retirer le site d'Internet"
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
