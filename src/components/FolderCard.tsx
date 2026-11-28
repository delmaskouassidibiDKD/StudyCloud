import React, { useState } from 'react';
import { Folder, FileText, Download, Share2, QrCode, Copy, Check, Lock, Unlock, Globe, Eye, Trash2, AlertTriangle, Loader2 } from 'lucide-react';
import { SharedFolder } from '../types';
import { FileIconBadge } from './FileIconBadge';
import { StudyCloudAPI, getWorkerApiUrl } from '../services/api';
import { useBackHandler } from '../services/backNavigation';

interface FolderCardProps {
  folder: SharedFolder;
  onSelect: (folder: SharedFolder) => void;
  onOpenQR: (folder: SharedFolder) => void;
  onDelete: (folderId: string) => void;
  onUpdateFolder?: (folder: SharedFolder) => void;
  isPublicView?: boolean;
}

export const FolderCard: React.FC<FolderCardProps> = ({ folder, onSelect, onOpenQR, onDelete, onUpdateFolder, isPublicView = false }) => {
  const [copied, setCopied] = useState(false);
  const [showDeleteMenu, setShowDeleteMenu] = useState(false);
  const [showPublishModal, setShowPublishModal] = useState(false);
  const [commentInput, setCommentInput] = useState(folder.description || '');
  const [commentError, setCommentError] = useState(false);
  const [publishBlockError, setPublishBlockError] = useState<string | null>(null);
  const [publishingState, setPublishingState] = useState<'idle' | 'loading' | 'success'>('idle');

  // Gestion du bouton matériel / virtuel retour d'Android
  useBackHandler(showPublishModal, () => setShowPublishModal(false), 'folder-publish-' + folder.id);
  useBackHandler(showDeleteMenu, () => setShowDeleteMenu(false), 'folder-delete-' + folder.id);

  const shareUrl = folder.shareUrl || `${getWorkerApiUrl().replace(/\/+$/, '')}/s/${folder.shareCode || folder.id}`;

  const handleCopyLink = (e: React.MouseEvent) => {
    e.stopPropagation();
    navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const formatSize = (bytes: number) => {
    if (bytes === 0) return '0 o';
    const k = 1024;
    const sizes = ['o', 'Ko', 'Mo', 'Go'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  };

  const fileNamesSummary = folder.files.map((f) => f.name).join(', ');

  const genericPrefixes = [
    'Dossier partagé contenant',
    'Dossier partagé par un étudiant'
  ];

  const handlePublish = async () => {
    const trimmed = commentInput.trim();
    const isGeneric = genericPrefixes.some(prefix => trimmed.startsWith(prefix));

    if (!trimmed || isGeneric) {
      setCommentError(true);
      return;
    }
    setPublishBlockError(null);
    setPublishingState('loading');
    try {
      const res: any = await StudyCloudAPI.toggleSharePublic(folder.id, true, trimmed);
      if (res && (res.publicBlocked || res.success === false)) {
        setPublishingState('idle');
        setPublishBlockError(
          res.error ||
            "Ce lien n'est pas autorisé à être rendu public suite à une violation des règles d'utilisation de StudyCloud."
        );
        return;
      }
      setPublishingState('success');
      setTimeout(() => {
        const updated: SharedFolder = {
          ...folder,
          description: trimmed,
          isPasswordProtected: false,
          isPublic: true,
        };
        if (onUpdateFolder) {
          onUpdateFolder(updated);
        }
        setPublishingState('idle');
        setShowPublishModal(false);
      }, 900);
    } catch (err: any) {
      setPublishingState('idle');
      const msg = String(err?.message || '');
      if (msg.toLowerCase().includes('public') || msg.toLowerCase().includes('violation') || msg.toLowerCase().includes('autoris')) {
        setPublishBlockError(msg);
      } else {
        setPublishBlockError(
          msg || "Impossible de rendre ce lien public pour le moment. Vérifiez votre connexion ou les règles d'utilisation."
        );
      }
    }
  };

  const isPublic = folder.isPublic !== undefined ? Boolean(folder.isPublic) : false;

  return (
    <div
      className="bg-[#FDFBF7] dark:bg-slate-900/70 dark:backdrop-blur-xl border-2 border-stone-800 dark:border-white/10 rounded-xl sm:rounded-2xl p-2 sm:p-3 md:p-3.5 shadow-[1.5px_1.5px_0px_0px_#1c1917] sm:shadow-[2.5px_2.5px_0px_0px_#1c1917] dark:shadow-[0_8px_20px_rgba(0,0,0,0.3)] hover:shadow-[3.5px_3.5px_0px_0px_#1c1917] dark:hover:border-blue-500/30 transition-all flex flex-col justify-between group relative overflow-hidden w-full min-h-[195px] sm:min-h-0"
    >
      {/* Delete Confirmation Menu Overlay */}
      {showDeleteMenu && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute inset-0 z-20 bg-[#FDFBF7]/95 backdrop-blur-sm p-2 sm:p-5 flex flex-col items-center justify-center text-center animate-fadeIn"
        >
          <div className="w-8 h-8 sm:w-12 sm:h-12 bg-red-100 border-2 border-stone-800 rounded-xl sm:rounded-2xl flex items-center justify-center text-red-600 mb-1 sm:mb-3 shadow-[1.5px_1.5px_0px_0px_#1c1917] sm:shadow-[2px_2px_0px_0px_#1c1917]">
            <AlertTriangle className="w-4 h-4 sm:w-6 sm:h-6" />
          </div>
          <h4 className="text-[10px] sm:text-sm font-extrabold text-stone-900 mb-0.5 sm:mb-1">
            Supprimer ce lien ?
          </h4>
          <p className="text-[8.5px] sm:text-xs text-stone-600 mb-2 sm:mb-4 px-1 sm:px-2 leading-tight">
            Cette action est irréversible et supprimera le partage de ce dossier.
          </p>
          <div className="flex items-center gap-1.5 sm:gap-3 w-full max-w-xs">
            <button
              onClick={() => setShowDeleteMenu(false)}
              className="flex-1 bg-white hover:bg-stone-100 text-stone-800 text-[9px] sm:text-xs font-bold py-1.5 sm:py-2.5 px-2 sm:px-3 rounded-lg sm:rounded-xl border-2 border-stone-800 shadow-[1px_1px_0px_0px_#1c1917] sm:shadow-[2px_2px_0px_0px_#1c1917] active:translate-x-0.5 active:translate-y-0.5 transition-all cursor-pointer"
            >
              Annuler
            </button>
            <button
              onClick={() => {
                onDelete(folder.id);
                setShowDeleteMenu(false);
              }}
              className="flex-1 bg-red-600 hover:bg-red-700 text-white text-[9px] sm:text-xs font-bold py-1.5 sm:py-2.5 px-2 sm:px-3 rounded-lg sm:rounded-xl border-2 border-stone-800 shadow-[1px_1px_0px_0px_#1c1917] sm:shadow-[2px_2px_0px_0px_#1c1917] active:translate-x-0.5 active:translate-y-0.5 transition-all cursor-pointer"
            >
              Oui
            </button>
          </div>
        </div>
      )}

      {/* Publish / Make Public Modal Overlay */}
      {showPublishModal && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute inset-0 z-20 bg-[#FDFBF7]/98 backdrop-blur-sm p-2 sm:p-4 flex flex-col justify-between animate-fadeIn overflow-y-auto no-scrollbar"
        >
          {publishingState === 'loading' ? (
            <div className="flex-1 flex flex-col items-center justify-center space-y-2 sm:space-y-4">
              <div className="w-10 h-10 sm:w-16 sm:h-16 bg-orange-100 border-2 sm:border-3 border-stone-800 rounded-xl sm:rounded-2xl flex items-center justify-center text-orange-600 shadow-[2px_2px_0px_0px_#1c1917] sm:shadow-[4px_4px_0px_0px_#1c1917]">
                <Loader2 className="w-5 h-5 sm:w-8 sm:h-8 animate-spin" />
              </div>
              <p className="text-[10px] sm:text-xs font-extrabold text-stone-950">Publication en cours...</p>
            </div>
          ) : publishingState === 'success' ? (
            <div className="flex-1 flex flex-col items-center justify-center space-y-2 sm:space-y-4 animate-scaleUp">
              <div className="w-10 h-10 sm:w-16 sm:h-16 bg-emerald-100 border-2 sm:border-3 border-stone-800 rounded-xl sm:rounded-2xl flex items-center justify-center text-emerald-600 shadow-[2px_2px_0px_0px_#1c1917] sm:shadow-[4px_4px_0px_0px_#1c1917]">
                <Check className="w-5 h-5 sm:w-8 sm:h-8 stroke-[3]" />
              </div>
              <p className="text-[10px] sm:text-xs font-extrabold text-emerald-700">Publié avec succès !</p>
            </div>
          ) : (
            <>
              <div>
                <div className="flex items-center justify-between mb-1 sm:mb-2">
                  <h4 className="text-[10px] sm:text-xs font-black text-stone-900 uppercase tracking-tight flex items-center gap-1 min-w-0">
                    <Globe className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span className="truncate sm:hidden">Rendre public</span>
                    <span className="hidden sm:inline">Rendre ce lien public</span>
                  </h4>
                  <button
                    onClick={() => setShowPublishModal(false)}
                    className="text-stone-500 hover:text-stone-800 text-xs font-bold p-0.5 ml-1 shrink-0 cursor-pointer"
                  >
                    ✕
                  </button>
                </div>
                <p className="text-[9px] sm:text-xs text-stone-700 font-medium mb-1.5 sm:mb-3 leading-snug">
                  Voulez-vous rendre ce lien public ? Tout le monde le verra !
                </p>
                <div className="mb-1 sm:mb-2">
                  <label className="block text-[9px] sm:text-[11px] font-extrabold text-stone-800 mb-0.5 sm:mb-1">
                    Commentaire (obligatoire) <span className="text-red-500">*</span>
                  </label>
                  <textarea
                    value={commentInput}
                    onChange={(e) => {
                      setCommentInput(e.target.value);
                      const val = e.target.value.trim();
                      const isGeneric = genericPrefixes.some(prefix => val.startsWith(prefix));
                      if (val && !isGeneric) setCommentError(false);
                    }}
                    placeholder="Écrivez un commentaire ou une description..."
                    rows={2}
                    className={`w-full bg-white border-2 ${
                      commentError ? 'border-red-500 bg-red-50/30' : 'border-stone-800'
                    } rounded-lg sm:rounded-xl p-1.5 sm:p-2 text-[9.5px] sm:text-xs font-medium outline-none shadow-[1px_1px_0px_0px_#1c1917] sm:shadow-[2px_2px_0px_0px_#1c1917] resize-none leading-tight`}
                  />
                  {commentError && (
                    <p className="text-[8.5px] sm:text-[10px] font-bold text-red-600 mt-0.5 sm:mt-1 leading-tight">
                      {commentInput.trim() && genericPrefixes.some(p => commentInput.trim().startsWith(p))
                        ? "Veuillez compléter ou modifier la description générique avant de publier."
                        : "Le commentaire est obligatoire pour publier."}
                    </p>
                  )}
                  {publishBlockError && (
                    <div className="mt-1.5 p-2 rounded-lg bg-red-50 border border-red-400 text-red-700 text-[9px] sm:text-[10.5px] font-bold leading-snug flex items-start gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-red-600" />
                      <span>{publishBlockError}</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-col gap-1 sm:gap-2 pt-1 sm:pt-2">
                {isPublic && (
                  <button
                    onClick={() => {
                      const updated: SharedFolder = {
                        ...folder,
                        isPasswordProtected: true,
                        isPublic: false,
                      };
                      if (onUpdateFolder) {
                        onUpdateFolder(updated);
                      }
                      StudyCloudAPI.toggleSharePublic(folder.id, false).catch(() => {});
                      setShowPublishModal(false);
                    }}
                    className="w-full bg-amber-100 hover:bg-amber-200 text-amber-900 text-[9px] sm:text-xs font-bold py-1 sm:py-2 px-1.5 sm:px-3 rounded-lg sm:rounded-xl border-2 border-stone-800 shadow-[1px_1px_0px_0px_#1c1917] sm:shadow-[2px_2px_0px_0px_#1c1917] active:translate-x-0.5 active:translate-y-0.5 transition-all cursor-pointer text-center"
                  >
                    Repasser en privé
                  </button>
                )}
                <div className="flex items-center gap-1 sm:gap-2">
                  <button
                    onClick={() => setShowPublishModal(false)}
                    className="flex-1 bg-white hover:bg-stone-100 text-stone-800 text-[9.5px] sm:text-xs font-bold py-1 sm:py-2 px-1.5 sm:px-3 rounded-lg sm:rounded-xl border-2 border-stone-800 shadow-[1px_1px_0px_0px_#1c1917] sm:shadow-[2px_2px_0px_0px_#1c1917] active:translate-x-0.5 active:translate-y-0.5 transition-all cursor-pointer text-center"
                  >
                    Annuler
                  </button>
                  <button
                    onClick={handlePublish}
                    className="flex-1 bg-orange-500 hover:bg-orange-600 text-white text-[9.5px] sm:text-xs font-black py-1 sm:py-2 px-1.5 sm:px-3 rounded-lg sm:rounded-xl border-2 border-stone-800 shadow-[1px_1px_0px_0px_#1c1917] sm:shadow-[2px_2px_0px_0px_#1c1917] active:translate-x-0.5 active:translate-y-0.5 transition-all cursor-pointer text-center truncate"
                  >
                    <span className="sm:hidden">{isPublic ? 'Modifier' : 'Publier'}</span>
                    <span className="hidden sm:inline">{isPublic ? 'Mettre à jour' : 'Rendre public'}</span>
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      <div>
        {/* Top badges */}
        <div className="flex items-start justify-between gap-1 mb-1.5 sm:mb-2">
          <div className="flex flex-col gap-0.5 min-w-0 flex-1">
            <span className="text-[11px] sm:text-xs font-black px-1.5 sm:px-2.5 py-0.5 bg-orange-100 dark:bg-orange-500/15 border-2 border-stone-800 dark:border-orange-500/30 rounded-md sm:rounded-lg text-orange-700 dark:text-orange-300 shadow-[1px_1px_0px_0px_#1c1917] sm:shadow-[1.5px_1.5px_0px_0px_#1c1917] dark:shadow-none truncate max-w-[85px] sm:max-w-[150px]" title={folder.title}>
              {folder.title}
            </span>
            {folder.country && (
              <span className="text-[8.5px] sm:text-[10px] text-stone-500 dark:text-slate-400 font-semibold flex items-center gap-0.5 mt-0.5">
                <svg className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#EA4335] shrink-0" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 0 1 0-5 2.5 2.5 0 0 1 0 5z"/>
                </svg>
                <span className="truncate">{folder.country}</span>
              </span>
            )}
          </div>
          <div className="flex items-start gap-1 sm:gap-2 shrink-0">
            <span className="text-[9.5px] sm:text-[11px] font-mono text-stone-600 dark:text-slate-400 font-bold mt-0.5">
              {formatSize(folder.totalSize)}
            </span>
            {!isPublicView && (
              <div className="flex flex-col items-center">
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setCommentInput(folder.description || '');
                    setCommentError(false);
                    setShowPublishModal(true);
                  }}
                  className={`p-0.5 sm:p-1 border-2 border-stone-800 dark:border-white/15 rounded-md sm:rounded-lg shadow-[1px_1px_0px_0px_#1c1917] sm:shadow-[1.5px_1.5px_0px_0px_#1c1917] dark:shadow-none active:translate-x-0.5 active:translate-y-0.5 transition-all cursor-pointer ${
                    isPublic
                      ? 'bg-emerald-100 dark:bg-emerald-500/20 hover:bg-emerald-200 text-emerald-700 dark:text-emerald-300'
                      : 'bg-[#FFF3D6] dark:bg-amber-500/20 hover:bg-[#ffe8b3] text-amber-800 dark:text-amber-300'
                  }`}
                  title={isPublic ? 'Lien public (Cliquer pour modifier ou repasser en privé)' : 'Rendre ce lien public'}
                >
                  {isPublic ? <Unlock className="w-2.5 h-2.5 sm:w-3 sm:h-3" /> : <Lock className="w-2.5 h-2.5 sm:w-3 sm:h-3" />}
                </button>
                <span className="text-[8px] sm:text-[9px] font-extrabold text-stone-700 dark:text-slate-400 mt-0.5 tracking-tight">
                  {isPublic ? 'Public' : 'Privé'}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Description / Comment */}
        {folder.description && folder.description.trim() !== '' && (
          <p className="text-[9px] sm:text-[11px] text-stone-600 dark:text-slate-300 line-clamp-1 sm:line-clamp-2 mb-1.5 sm:mb-2 leading-tight">
            {folder.description}
          </p>
        )}

        {/* Clean files summary box (without checkboxes) - Dark mode modern inset box */}
        <div
          onClick={(e) => {
            e.stopPropagation();
            onSelect(folder);
          }}
          className="bg-[#F5F1E9] dark:bg-slate-950/70 dark:hover:bg-slate-950/90 hover:bg-[#efe9df] border-2 border-stone-800 dark:border-white/10 rounded-lg sm:rounded-xl p-1.5 sm:p-2 mb-1.5 sm:mb-2.5 shadow-[1px_1px_0px_0px_#1c1917] sm:shadow-[1.5px_1.5px_0px_0px_#1c1917] dark:shadow-none flex items-center gap-1.5 sm:gap-2 cursor-pointer transition-colors group/box"
        >
          <div className="shrink-0 flex items-center justify-center">
            <div className="sm:hidden">
              <FileIconBadge isFolder={true} size={22} />
            </div>
            <div className="hidden sm:flex">
              <FileIconBadge isFolder={true} size={32} />
            </div>
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[9.5px] sm:text-[11px] font-extrabold text-stone-900 dark:text-white group-hover/box:text-orange-600 dark:group-hover/box:text-orange-400 transition-colors truncate">
              {folder.files.length} fichier{folder.files.length > 1 ? 's' : ''} inclus
            </p>
            <p className="text-[8.5px] sm:text-[10px] text-stone-600 dark:text-slate-400 truncate font-medium">
              {fileNamesSummary || 'Aucun fichier'}
            </p>
          </div>
        </div>
      </div>

      <div>
        {/* Analytics stats */}
        <div className="flex items-center justify-center text-[8.5px] sm:text-[10px] text-stone-600 dark:text-slate-400 pt-1 sm:pt-2 border-t border-dashed border-stone-300 dark:border-white/10 mb-1.5 sm:mb-2">
          <div className="flex items-center gap-0.5 sm:gap-1 font-medium">
            <Download className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-orange-600 dark:text-orange-400" />
            <span>{folder.downloadsCount} téléch.</span>
          </div>
        </div>

        {/* Action buttons */}
        <div className={`grid ${isPublicView ? 'grid-cols-2' : 'grid-cols-3'} gap-1 sm:gap-1.5`}>
          <button
            onClick={handleCopyLink}
            className="bg-white dark:bg-white/10 hover:bg-stone-100 dark:hover:bg-white/15 text-stone-800 dark:text-white text-[9px] sm:text-[11px] font-bold py-1 sm:py-1.5 px-0.5 sm:px-1 rounded-lg sm:rounded-xl border-2 border-stone-800 dark:border-white/15 shadow-[1px_1px_0px_0px_#1c1917] sm:shadow-[1.5px_1.5px_0px_0px_#1c1917] dark:shadow-none flex items-center justify-center gap-0.5 sm:gap-1 active:translate-x-0.5 active:translate-y-0.5 transition-all cursor-pointer"
            title="Copier le lien sécurisé"
          >
            {copied ? <Check className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-emerald-600 dark:text-emerald-400" /> : <Copy className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-stone-700 dark:text-slate-300" />}
            <span className="truncate">{copied ? 'Copié' : 'Lien'}</span>
          </button>

          <button
            onClick={(e) => {
              e.stopPropagation();
              onOpenQR(folder);
            }}
            className="bg-white dark:bg-white/10 hover:bg-stone-100 dark:hover:bg-white/15 text-stone-800 dark:text-white text-[9px] sm:text-[11px] font-bold py-1 sm:py-1.5 px-0.5 sm:px-1 rounded-lg sm:rounded-xl border-2 border-stone-800 dark:border-white/15 shadow-[1px_1px_0px_0px_#1c1917] sm:shadow-[1.5px_1.5px_0px_0px_#1c1917] dark:shadow-none flex items-center justify-center gap-0.5 sm:gap-1 active:translate-x-0.5 active:translate-y-0.5 transition-all cursor-pointer"
            title="Générer QR Code mobile"
          >
            <QrCode className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-stone-700 dark:text-slate-300" />
            <span className="truncate sm:hidden">QR</span>
            <span className="truncate hidden sm:inline">QR Code</span>
          </button>

          {!isPublicView && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                setShowDeleteMenu(true);
              }}
              className="bg-red-50 dark:bg-red-500/15 hover:bg-red-100 dark:hover:bg-red-500/25 text-red-600 dark:text-red-400 text-[9px] sm:text-[11px] font-bold py-1 sm:py-1.5 px-0.5 sm:px-1 rounded-lg sm:rounded-xl border-2 border-stone-800 dark:border-red-500/30 shadow-[1px_1px_0px_0px_#1c1917] sm:shadow-[1.5px_1.5px_0px_0px_#1c1917] dark:shadow-none flex items-center justify-center gap-0.5 sm:gap-1 active:translate-x-0.5 active:translate-y-0.5 transition-all cursor-pointer"
              title="Supprimer le dossier"
            >
              <Trash2 className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
