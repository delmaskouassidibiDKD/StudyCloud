import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import QRCode from 'qrcode';
import {
  Check,
  Code2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  GitBranch,
  Globe,
  History,
  Key,
  Loader2,
  QrCode,
  Server,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Wrench,
} from 'lucide-react';
import { PublishGlobeIcon } from './UserOriginalIcons';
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
  hasBackendServer?: boolean;
  securityFindingsCount?: number;
  onPublish: (opts: {
    slug: string;
    title: string;
    logo: string;
    accessType: 'public' | 'private';
    accessKey: string;
  }) => Promise<void>;
  onUnpublish: () => Promise<void>;
  onFixBuildError?: (errText: string) => void;
  onOpenGitHubExport?: () => void;
  onOpenSecurityCenter?: () => void;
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
  hasBackendServer = false,
  securityFindingsCount = 0,
  onPublish,
  onUnpublish,
  onFixBuildError,
  onOpenGitHubExport,
  onOpenSecurityCenter,
  onClose,
}) => {
  const [title, setTitle] = useState(projectName || 'Mon Application');
  const [slug, setSlug] = useState(publishedSlug || slugify(projectName));
  const [accessType, setAccessType] = useState<'public' | 'private'>(initialAccessType || 'public');
  // Ne JAMAIS pré-remplir le champ avec un hash `sha256:...` stocké côté serveur (évite le double-hachage / verrouillage !)
  const [accessKey, setAccessKey] = useState(
    initialAccessKey && !initialAccessKey.startsWith('sha256:') ? initialAccessKey : ''
  );
  const [showKey, setShowKey] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorBuildLog, setErrorBuildLog] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [copiedEmbed, setCopiedEmbed] = useState(false);

  const canKeepExistingPrivateKey = Boolean(
    isPublished && initialAccessType === 'private' && publishedSlug && slugify(slug) === publishedSlug
  );

  useEffect(() => {
    if (!showQr || !publishedUrl) {
      setQrDataUrl(null);
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(publishedUrl, { width: 180, margin: 1, color: { dark: '#111827', light: '#FFFFFF' } })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [showQr, publishedUrl]);

  const handlePublishClick = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setErrorBuildLog('');
    const cleanSlug = slugify(slug);
    if (cleanSlug.length < 3) {
      setErrorMsg('Le nom de lien doit contenir au moins 3 caractères.');
      return;
    }
    if (accessType === 'private' && accessKey.trim().length < 6 && !(canKeepExistingPrivateKey && !accessKey.trim())) {
      setErrorMsg('Définissez une clé d’accès d’au moins 6 caractères.');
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
      setErrorBuildLog(String(err?.buildLog || ''));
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

  const handleCopyEmbed = async () => {
    if (!publishedUrl) return;
    const safeTitle = (title || projectName || 'Application DKD Studio').replace(/"/g, '&quot;');
    const iframeSnippet = `<iframe src="${publishedUrl}" title="${safeTitle}" style="width:100%;height:680px;border:0;border-radius:12px;" loading="lazy"></iframe>`;
    try {
      await navigator.clipboard.writeText(iframeSnippet);
      setCopiedEmbed(true);
      setTimeout(() => setCopiedEmbed(false), 1800);
    } catch {}
  };

  const modalNode = (
    <div
      className="fixed inset-0 z-[100010] bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl bg-[#18181b] border border-neutral-800 shadow-2xl text-neutral-100"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-neutral-800 flex items-center justify-between sticky top-0 bg-[#18181b] z-10">
          <div className="flex items-center gap-2.5">
            <PublishGlobeIcon className="w-5 h-5 text-sky-400" />
            <div>
              <h2 className="text-sm font-bold text-white">Publication</h2>
              <p className="text-[11px] text-neutral-400">Hébergement StudyCloud R2</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowHistory((h) => !h)}
              className={`p-1.5 rounded-lg border text-xs cursor-pointer ${
                showHistory
                  ? 'bg-neutral-800 border-neutral-600 text-white'
                  : 'border-neutral-800 text-neutral-400 hover:text-white'
              }`}
              title="Historique"
            >
              <History className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-lg bg-neutral-800 border border-neutral-700 hover:bg-neutral-700 text-neutral-200 flex items-center justify-center text-xs cursor-pointer"
            >
              ✕
            </button>
          </div>
        </div>

        <div className="p-5 space-y-4">
          {isPublished && publishedUrl && (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
                  <span className="w-2 h-2 rounded-full bg-emerald-400" />
                  Site en ligne
                </span>
                <a
                  href={publishedUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-sky-400 hover:underline"
                >
                  Ouvrir <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
              <div className="flex items-center gap-2 bg-[#121214] rounded-lg px-2.5 py-2 border border-neutral-800">
                <span className="flex-1 text-[11px] font-mono truncate text-neutral-200">{publishedUrl}</span>
                <button
                  type="button"
                  onClick={() => setShowQr((v) => !v)}
                  className={`px-2 py-1 rounded text-[11px] font-medium flex items-center gap-1 cursor-pointer shrink-0 ${
                    showQr ? 'bg-sky-500/20 text-sky-300' : 'bg-neutral-800 hover:bg-neutral-700 text-neutral-200'
                  }`}
                  title="Afficher le QR Code mobile"
                >
                  <QrCode className="w-3 h-3" />
                  QR
                </button>
                <button
                  type="button"
                  onClick={handleCopyEmbed}
                  className="px-2 py-1 rounded bg-neutral-800 hover:bg-neutral-700 text-[11px] font-medium flex items-center gap-1 cursor-pointer shrink-0"
                  title="Copier le code HTML iframe d'intégration"
                >
                  {copiedEmbed ? <Check className="w-3 h-3 text-emerald-400" /> : <Code2 className="w-3 h-3" />}
                  {copiedEmbed ? 'Copié' : 'Embed'}
                </button>
                <button
                  type="button"
                  onClick={handleCopyUrl}
                  className="px-2 py-1 rounded bg-neutral-800 hover:bg-neutral-700 text-[11px] font-medium flex items-center gap-1 cursor-pointer shrink-0"
                >
                  {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  {copied ? 'Copié' : 'Copier'}
                </button>
              </div>
              {showQr && qrDataUrl && (
                <div className="pt-2 flex items-center gap-3 border-t border-emerald-500/20">
                  <img
                    src={qrDataUrl}
                    alt="QR Code du site publié"
                    className="w-24 h-24 rounded-lg bg-white p-1 shrink-0"
                  />
                  <div className="text-[11px] text-neutral-300 leading-relaxed">
                    <p className="font-semibold text-white">Tester sur smartphone</p>
                    <p className="text-neutral-400 mt-0.5">
                      Scannez ce QR Code avec votre téléphone pour ouvrir directement votre site en ligne.
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}

          {showHistory ? (
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
                Historique ({publishHistory.length})
              </p>
              {publishHistory.length === 0 ? (
                <p className="text-xs text-neutral-500 py-6 text-center">Aucune publication enregistrée.</p>
              ) : (
                publishHistory.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-xl border border-neutral-800 bg-[#1e1e22] p-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold truncate">{item.title}</p>
                      <p className="text-[11px] text-neutral-400">
                        {new Date(item.publishedAt).toLocaleString('fr-FR')}
                      </p>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold shrink-0 ${
                        item.status === 'live'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-neutral-800 text-neutral-400'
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
                <label className="text-xs font-semibold text-neutral-300">Nom de l&apos;application</label>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full rounded-xl bg-[#121214] border border-neutral-700 px-3 py-2 text-sm text-white focus:border-neutral-500 focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-neutral-300">Adresse publique</label>
                <div className="flex items-center rounded-xl bg-[#121214] border border-neutral-700 overflow-hidden focus-within:border-neutral-500">
                  <span className="px-3 py-2 text-xs font-mono text-neutral-500 bg-neutral-900 border-r border-neutral-800 shrink-0">
                    /sites/
                  </span>
                  <input
                    value={slug}
                    onChange={(e) => setSlug(e.target.value)}
                    className="flex-1 min-w-0 bg-transparent px-3 py-2 text-xs font-mono text-white focus:outline-none"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-semibold text-neutral-300">Accès</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setAccessType('public')}
                    className={`p-3 rounded-xl border text-left cursor-pointer ${
                      accessType === 'public'
                        ? 'bg-neutral-800 border-neutral-500 text-white'
                        : 'bg-[#121214] border-neutral-800 text-neutral-400'
                    }`}
                  >
                    <p className="text-xs font-semibold flex items-center gap-1.5">
                      <Globe className="w-3.5 h-3.5 text-sky-400" /> Public
                    </p>
                    <p className="text-[11px] text-neutral-400 mt-0.5">Ouvert via le lien</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAccessType('private')}
                    className={`p-3 rounded-xl border text-left cursor-pointer ${
                      accessType === 'private'
                        ? 'bg-neutral-800 border-neutral-500 text-white'
                        : 'bg-[#121214] border-neutral-800 text-neutral-400'
                    }`}
                  >
                    <p className="text-xs font-semibold flex items-center gap-1.5">
                      <Key className="w-3.5 h-3.5 text-amber-400" /> Privé
                    </p>
                    <p className="text-[11px] text-neutral-400 mt-0.5">Protégé par clé</p>
                  </button>
                </div>

                {accessType === 'private' && (
                  <div className="relative">
                    <input
                      type={showKey ? 'text' : 'password'}
                      value={accessKey}
                      onChange={(e) => setAccessKey(e.target.value)}
                      placeholder={
                        canKeepExistingPrivateKey
                          ? 'Laisser vide pour conserver la clé actuelle…'
                          : "Clé d'accès..."
                      }
                      className="w-full rounded-xl bg-[#121214] border border-neutral-700 pl-3 pr-9 py-2 text-xs text-white focus:border-neutral-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowKey((s) => !s)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 cursor-pointer"
                    >
                      {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                )}
              </div>

              {hasBackendServer && (
                <div className="rounded-xl bg-sky-500/10 border border-sky-500/30 p-3 space-y-2 text-[11px] text-sky-100">
                  <div className="flex items-start gap-2">
                    <Server className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="font-bold text-white">Application Full-Stack détectée (server/index.mjs + SQLite)</p>
                      <p className="text-sky-100/80 leading-relaxed">
                        La publication StudyCloud R2 déploie le <strong>frontend compilé</strong> (ultra-rapide, mondial). Les routes{' '}
                        <code className="px-1 bg-sky-950/80 rounded">/api/*</code> SQLite fonctionnent dans l&apos;Aperçu Conteneur Linux ; pour héberger aussi le serveur Node en continu, poussez le dépôt sur GitHub.
                      </p>
                    </div>
                  </div>
                  {onOpenGitHubExport && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenGitHubExport();
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-sky-500/40 text-[11px] font-semibold text-sky-200 cursor-pointer"
                    >
                      <GitBranch className="w-3.5 h-3.5 text-orange-400" />
                      Exporter le Full-Stack sur GitHub
                    </button>
                  )}
                </div>
              )}

              {securityFindingsCount > 0 && (
                <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 p-3 flex items-center justify-between gap-2 text-[11px] text-amber-200">
                  <span className="flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
                    {securityFindingsCount} alerte(s) sécurité détectée(s) dans le code.
                  </span>
                  {onOpenSecurityCenter && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenSecurityCenter();
                      }}
                      className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-100 font-semibold shrink-0 cursor-pointer"
                    >
                      Vérifier
                    </button>
                  )}
                </div>
              )}

              <div className="rounded-xl bg-[#121214] border border-neutral-800 p-3 flex items-start gap-2 text-[11px] text-neutral-400">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <span>Site hébergé en sandbox sécurisée (.env et serveur exclus) et lié à votre compte StudyCloud.</span>
              </div>

              {errorMsg && (
                <div className="rounded-xl bg-rose-500/10 border border-rose-500/40 px-3 py-2.5 text-xs text-rose-300 space-y-2">
                  <p>{errorMsg}</p>
                  {onFixBuildError && (errorBuildLog || /compil|build|vite|typescript|tsx/i.test(errorMsg)) && (
                    <button
                      type="button"
                      onClick={() => {
                        onFixBuildError(errorBuildLog ? `${errorMsg}\n${errorBuildLog.slice(-1200)}` : errorMsg);
                        onClose();
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white text-neutral-900 hover:bg-neutral-200 text-[11px] font-bold cursor-pointer"
                    >
                      <Wrench className="w-3.5 h-3.5" />
                      Corriger avec Agent Delmas
                    </button>
                  )}
                </div>
              )}

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="submit"
                  disabled={isPublishing}
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-white text-neutral-900 hover:bg-neutral-200 disabled:opacity-50 px-4 py-2.5 text-xs font-bold cursor-pointer"
                >
                  {isPublishing ? <Loader2 className="w-4 h-4 animate-spin" /> : <PublishGlobeIcon className="w-4 h-4" />}
                  {isPublished ? 'Mettre à jour en ligne' : 'Publier sur Internet'}
                </button>

                {isPublished && (
                  <button
                    type="button"
                    onClick={handleRemoveClick}
                    disabled={isRemoving}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 px-3.5 py-2.5 text-xs font-semibold text-rose-300 cursor-pointer"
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

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
};
