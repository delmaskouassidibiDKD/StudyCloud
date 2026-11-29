import React, { useState } from 'react';
import {
  Folder,
  FileText,
  Download,
  QrCode,
  Copy,
  Check,
  Lock,
  Unlock,
  Globe,
  Trash2,
  AlertTriangle,
  Loader2,
  HardDrive,
  ChevronRight,
  Image as ImageIcon,
  Film,
  Music,
  FileSpreadsheet,
  Presentation,
  File as FileGenericIcon,
} from 'lucide-react';
import { SharedFolder, SharedFile } from '../types';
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

export const formatLinkCardDate = (isoDate?: string): string => {
  if (!isoDate) return '';
  try {
    const d = new Date(isoDate);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  } catch {
    return '';
  }
};

export const formatLinkCardSize = (bytes: number): string => {
  if (!bytes || bytes <= 0) return '0 o';
  const k = 1024;
  const sizes = ['o', 'Ko', 'Mo', 'Go'];
  const i = Math.min(sizes.length - 1, Math.floor(Math.log(bytes) / Math.log(k)));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
};

const getMiniFileBadgeStyle = (file: SharedFile) => {
  const name = (file.name || '').toLowerCase();
  const type = (file.type || '').toLowerCase();
  const ext = name.includes('.') ? name.split('.').pop() || '' : '';

  if (type.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'svg'].includes(ext)) {
    return {
      isImage: true,
      gradient: 'from-violet-500 to-fuchsia-600',
      Icon: ImageIcon,
      label: 'IMG',
    };
  }
  if (ext === 'pdf' || type.includes('pdf')) {
    return {
      isImage: false,
      gradient: 'from-rose-500 to-red-600',
      Icon: FileText,
      label: 'PDF',
    };
  }
  if (['doc', 'docx', 'odt', 'rtf'].includes(ext) || type.includes('word')) {
    return {
      isImage: false,
      gradient: 'from-blue-500 to-indigo-600',
      Icon: FileText,
      label: 'DOC',
    };
  }
  if (['xls', 'xlsx', 'csv', 'ods'].includes(ext) || type.includes('excel') || type.includes('sheet')) {
    return {
      isImage: false,
      gradient: 'from-emerald-500 to-teal-600',
      Icon: FileSpreadsheet,
      label: 'XLS',
    };
  }
  if (['ppt', 'pptx', 'odp'].includes(ext) || type.includes('presentation')) {
    return {
      isImage: false,
      gradient: 'from-orange-500 to-amber-600',
      Icon: Presentation,
      label: 'PPT',
    };
  }
  if (type.startsWith('video/') || ['mp4', 'mov', 'avi', 'mkv', 'webm'].includes(ext)) {
    return {
      isImage: false,
      gradient: 'from-indigo-500 to-purple-600',
      Icon: Film,
      label: 'VID',
    };
  }
  if (type.startsWith('audio/') || ['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac'].includes(ext)) {
    return {
      isImage: false,
      gradient: 'from-amber-500 to-orange-600',
      Icon: Music,
      label: 'AUD',
    };
  }
  return {
    isImage: false,
    gradient: 'from-slate-500 to-slate-700',
    Icon: FileGenericIcon,
    label: ext ? ext.slice(0, 3).toUpperCase() : 'DOC',
  };
};

/**
 * Pile circulaire 3D chevauchée (fidèle au modèle image 3) représentant les fichiers inclus.
 */
export const SharedLinkFileStack: React.FC<{ files: SharedFile[] }> = ({ files }) => {
  const safeFiles = Array.isArray(files) ? files : [];
  const visible = safeFiles.slice(0, 4);
  const extraCount = Math.max(0, safeFiles.length - 4);

  if (visible.length === 0) {
    return (
      <div className="flex items-center">
        <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-gradient-to-br from-amber-400 to-orange-500 ring-2 ring-white dark:ring-[#152038] shadow-md flex items-center justify-center text-white">
          <Folder className="w-3.5 h-3.5" />
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-center -space-x-2 shrink-0">
      {visible.map((file, idx) => {
        const meta = getMiniFileBadgeStyle(file);
        const Icon = meta.Icon;
        const canShowThumb =
          meta.isImage &&
          typeof file.url === 'string' &&
          (file.url.startsWith('http') || file.url.startsWith('/api/') || file.url.startsWith('data:'));

        return (
          <div
            key={file.id || `${file.name}-${idx}`}
            title={file.name}
            className={`relative w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-gradient-to-br ${meta.gradient} ring-2 ring-white dark:ring-[#152038] shadow-[0_3px_8px_rgba(15,23,42,0.22)] flex items-center justify-center text-white overflow-hidden shrink-0`}
            style={{ zIndex: 10 - idx }}
          >
            {canShowThumb ? (
              <img
                src={file.url}
                alt={file.name}
                className="w-full h-full object-cover"
                loading="lazy"
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).style.display = 'none';
                }}
              />
            ) : (
              <Icon className="w-3.5 h-3.5 drop-shadow-xs" />
            )}
            <div className="absolute inset-0 bg-gradient-to-b from-white/30 via-transparent to-black/15 pointer-events-none" />
          </div>
        );
      })}
      {extraCount > 0 && (
        <div
          className="relative w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-gradient-to-br from-[#2A2F3D] to-[#171A23] ring-2 ring-white dark:ring-[#152038] shadow-[0_3px_8px_rgba(15,23,42,0.25)] flex items-center justify-center text-[10px] font-black text-white shrink-0"
          style={{ zIndex: 5 }}
        >
          +{extraCount}
        </div>
      )}
    </div>
  );
};

export const FolderCard: React.FC<FolderCardProps> = ({
  folder,
  onSelect,
  onOpenQR,
  onDelete,
  onUpdateFolder,
  isPublicView = false,
}) => {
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

  const fileNamesSummary = folder.files.map((f) => f.name).join(', ');
  const dateLabel = formatLinkCardDate(folder.createdAt);
  const sizeLabel = formatLinkCardSize(folder.totalSize || folder.files.reduce((acc, f) => acc + (f.size || 0), 0));

  const genericPrefixes = [
    'Dossier partagé contenant',
    'Dossier partagé par un étudiant',
  ];

  const handlePublish = async () => {
    const trimmed = commentInput.trim();
    const isGeneric = genericPrefixes.some((prefix) => trimmed.startsWith(prefix));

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
  const descriptionDisplay =
    folder.description && folder.description.trim() !== ''
      ? folder.description.trim()
      : fileNamesSummary || `${folder.files.length} fichier${folder.files.length > 1 ? 's' : ''} prêt${folder.files.length > 1 ? 's' : ''} au partage`;

  return (
    <div
      className="group relative rounded-[22px] p-[4.5px] sm:p-[5px] bg-white dark:bg-[#0f172a] shadow-[0_16px_34px_-10px_rgba(239,68,68,0.24),0_10px_24px_-10px_rgba(15,23,42,0.22),0_2px_6px_rgba(15,23,42,0.08)] dark:shadow-[0_20px_40px_-12px_rgba(0,0,0,0.78),0_0_26px_-8px_rgba(244,63,94,0.34)] hover:-translate-y-1 hover:shadow-[0_24px_44px_-10px_rgba(239,68,68,0.32),0_14px_28px_-10px_rgba(15,23,42,0.26)] dark:hover:shadow-[0_26px_48px_-12px_rgba(0,0,0,0.88),0_0_32px_-6px_rgba(244,63,94,0.45)] transition-all duration-300 flex flex-col w-full ring-1 ring-white/85 dark:ring-white/10"
      style={{
        backgroundImage:
          'linear-gradient(180deg, #FF5A4E 0%, #EF3B33 21%, rgba(239, 59, 51, 0.72) 44%, rgba(239, 59, 51, 0.14) 74%, rgba(203, 213, 225, 0.35) 100%)',
      }}
    >
      {/* Reflet brillant 3D sur la couronne supérieure */}
      <div
        className="pointer-events-none absolute inset-x-1 top-0.5 h-8 rounded-t-[19px] opacity-85"
        style={{
          background:
            'linear-gradient(180deg, rgba(255,255,255,0.42) 0%, rgba(255,255,255,0.10) 58%, rgba(255,255,255,0) 100%)',
        }}
      />

      {/* Bandeau supérieur brillant (style URGENT du modèle image 3) */}
      <div className="relative z-10 flex items-center justify-center gap-1.5 px-3 pt-1 pb-1.5 select-none">
        {isPublic ? (
          <Globe className="w-3 h-3 text-white/95 drop-shadow-[0_1px_2px_rgba(127,29,29,0.5)] shrink-0" />
        ) : (
          <Lock className="w-3 h-3 text-white/95 drop-shadow-[0_1px_2px_rgba(127,29,29,0.5)] shrink-0" />
        )}
        <span className="text-[10.5px] sm:text-[11.5px] font-black uppercase tracking-[0.16em] text-white drop-shadow-[0_1px_2px_rgba(127,29,29,0.48)] truncate">
          {isPublic ? 'LIEN PUBLIC' : 'LIEN PRIVÉ'}
        </span>
      </div>

      {/* Corps interne flottant blanc / sombre 3D */}
      <div className="relative z-10 flex-1 flex flex-col justify-between bg-white dark:bg-[#11192c] rounded-[17px] overflow-hidden shadow-[0_2px_10px_rgba(15,23,42,0.06),inset_0_1px_0_rgba(255,255,255,0.95)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.07)]">
        {/* Delete Confirmation Overlay */}
        {showDeleteMenu && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute inset-0 z-30 bg-white/96 dark:bg-[#0f172a]/96 backdrop-blur-md p-4 flex flex-col items-center justify-center text-center animate-fadeIn rounded-[17px]"
          >
            <div className="w-11 h-11 bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 rounded-2xl flex items-center justify-center text-rose-600 dark:text-rose-400 mb-2.5 shadow-[0_6px_16px_-4px_rgba(225,29,72,0.22)]">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <h4 className="text-sm font-extrabold text-slate-900 dark:text-white mb-1">
              Supprimer ce lien ?
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-4 px-2 leading-relaxed">
              Cette action est irréversible et supprimera définitivement le partage.
            </p>
            <div className="flex items-center gap-2.5 w-full max-w-[230px]">
              <button
                onClick={() => setShowDeleteMenu(false)}
                className="flex-1 bg-white dark:bg-[#1b2740] hover:bg-slate-50 dark:hover:bg-[#233252] text-slate-700 dark:text-slate-200 text-xs font-bold py-2 px-3 rounded-xl border border-slate-200 dark:border-white/10 shadow-[0_4px_12px_-3px_rgba(15,23,42,0.12)] transition-all cursor-pointer"
              >
                Annuler
              </button>
              <button
                onClick={() => {
                  onDelete(folder.id);
                  setShowDeleteMenu(false);
                }}
                className="flex-1 bg-gradient-to-r from-[#FF5A4E] to-[#DC2626] hover:from-[#EF4444] hover:to-[#B91C1C] text-white text-xs font-extrabold py-2 px-3 rounded-xl shadow-[0_8px_18px_-4px_rgba(220,38,38,0.45)] transition-all cursor-pointer"
              >
                Supprimer
              </button>
            </div>
          </div>
        )}

        {/* Publish / Make Public Overlay */}
        {showPublishModal && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute inset-0 z-30 bg-white/98 dark:bg-[#0f172a]/98 backdrop-blur-md p-3.5 flex flex-col justify-between animate-fadeIn overflow-y-auto no-scrollbar rounded-[17px]"
          >
            {publishingState === 'loading' ? (
              <div className="flex-1 flex flex-col items-center justify-center space-y-3">
                <div className="w-12 h-12 bg-orange-50 dark:bg-orange-500/15 border border-orange-200 dark:border-orange-500/30 rounded-2xl flex items-center justify-center text-orange-600 dark:text-orange-400 shadow-md">
                  <Loader2 className="w-6 h-6 animate-spin" />
                </div>
                <p className="text-xs font-extrabold text-slate-900 dark:text-white">Publication en cours...</p>
              </div>
            ) : publishingState === 'success' ? (
              <div className="flex-1 flex flex-col items-center justify-center space-y-3 animate-scaleUp">
                <div className="w-12 h-12 bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 rounded-2xl flex items-center justify-center text-emerald-600 dark:text-emerald-400 shadow-md">
                  <Check className="w-6 h-6 stroke-[3]" />
                </div>
                <p className="text-xs font-extrabold text-emerald-700 dark:text-emerald-400">Publié avec succès !</p>
              </div>
            ) : (
              <>
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <h4 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wide flex items-center gap-1.5 min-w-0">
                      <Globe className="w-3.5 h-3.5 text-[#EF4B34] shrink-0" />
                      <span className="truncate">Rendre ce lien public</span>
                    </h4>
                    <button
                      onClick={() => setShowPublishModal(false)}
                      className="text-slate-400 hover:text-slate-700 dark:hover:text-white text-xs font-bold p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10 transition cursor-pointer"
                    >
                      ✕
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-2 leading-snug">
                    Tout le monde pourra découvrir ce lien dans la Bibliothèque publique.
                  </p>
                  <div className="mb-1.5">
                    <label className="block text-[10.5px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                      Description (obligatoire) <span className="text-rose-500">*</span>
                    </label>
                    <textarea
                      value={commentInput}
                      onChange={(e) => {
                        setCommentInput(e.target.value);
                        const val = e.target.value.trim();
                        const isGeneric = genericPrefixes.some((prefix) => val.startsWith(prefix));
                        if (val && !isGeneric) setCommentError(false);
                      }}
                      placeholder="Décrivez brièvement le contenu partagé..."
                      rows={2}
                      className={`w-full bg-slate-50 dark:bg-[#17223a] text-slate-900 dark:text-white border ${
                        commentError ? 'border-rose-500 ring-2 ring-rose-500/20' : 'border-slate-200 dark:border-white/15 focus:border-[#FF6B4A]'
                      } rounded-xl p-2 text-xs font-medium outline-none resize-none leading-snug transition`}
                    />
                    {commentError && (
                      <p className="text-[10px] font-bold text-rose-600 dark:text-rose-400 mt-1 leading-tight">
                        {commentInput.trim() && genericPrefixes.some((p) => commentInput.trim().startsWith(p))
                          ? 'Veuillez compléter ou modifier la description générique avant de publier.'
                          : 'La description est obligatoire pour publier.'}
                      </p>
                    )}
                    {publishBlockError && (
                      <div className="mt-1.5 p-2 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-500/40 text-rose-700 dark:text-rose-300 text-[10px] font-bold leading-snug flex items-start gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-rose-600" />
                        <span>{publishBlockError}</span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-col gap-1.5 pt-1">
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
                      className="w-full bg-amber-50 dark:bg-amber-500/15 hover:bg-amber-100 dark:hover:bg-amber-500/25 text-amber-800 dark:text-amber-300 text-[11px] font-bold py-1.5 px-3 rounded-xl border border-amber-200 dark:border-amber-500/30 transition cursor-pointer text-center"
                    >
                      Repasser en privé
                    </button>
                  )}
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setShowPublishModal(false)}
                      className="flex-1 bg-white dark:bg-[#1b2740] hover:bg-slate-50 dark:hover:bg-[#233252] text-slate-700 dark:text-slate-200 text-[11px] font-bold py-1.5 px-3 rounded-xl border border-slate-200 dark:border-white/10 shadow-xs transition cursor-pointer text-center"
                    >
                      Annuler
                    </button>
                    <button
                      onClick={handlePublish}
                      className="flex-1 bg-gradient-to-r from-[#FF7552] to-[#EF4B34] hover:from-[#FF633D] hover:to-[#DC3A24] text-white text-[11px] font-extrabold py-1.5 px-3 rounded-xl shadow-[0_6px_16px_-4px_rgba(239,75,52,0.45)] transition cursor-pointer text-center truncate"
                    >
                      {isPublic ? 'Mettre à jour' : 'Rendre public'}
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {/* Zone centrale encadrée en pointillés (signature exacte du modèle image 3) */}
        <div
          onClick={(e) => {
            e.stopPropagation();
            onSelect(folder);
          }}
          className="m-2 sm:m-2.5 rounded-[14px] border-[1.5px] border-dashed border-slate-200/95 dark:border-slate-700/80 bg-gradient-to-b from-white via-white to-slate-50/75 dark:from-[#16213b] dark:to-[#10182c] p-2.5 sm:p-3.5 cursor-pointer hover:border-[#FF5A4E]/55 dark:hover:border-rose-400/50 transition-all group/box flex flex-col justify-between gap-3"
        >
          <div>
            {/* Titre principal + pays */}
            <div className="flex items-start justify-between gap-2">
              <h3
                className="text-[14px] sm:text-[16px] font-extrabold text-slate-900 dark:text-white tracking-tight leading-snug truncate group-hover/box:text-[#EF3B33] dark:group-hover/box:text-rose-400 transition-colors"
                title={folder.title}
              >
                {folder.title}
              </h3>
              {folder.country && (
                <span className="inline-flex items-center gap-0.5 text-[9.5px] sm:text-[10px] font-semibold text-slate-400 dark:text-slate-400 shrink-0 mt-0.5 max-w-[95px]">
                  <svg className="w-3 h-3 text-[#EF4444] shrink-0" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 0 1 0-5 2.5 2.5 0 0 1 0 5z" />
                  </svg>
                  <span className="truncate">{folder.country}</span>
                </span>
              )}
            </div>

            {/* Description / aperçu des fichiers inclus (2 lignes aérées comme image 3) */}
            <p className="mt-1.5 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 line-clamp-2 leading-relaxed min-h-[32px] sm:min-h-[36px]">
              {descriptionDisplay}
            </p>
          </div>

          {/* Ligne inférieure de la boîte pointillée : pile de fichiers 3D + pilule statut pastel (style "In Progress") */}
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <SharedLinkFileStack files={folder.files} />

            {!isPublicView ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setCommentInput(folder.description || '');
                  setCommentError(false);
                  setPublishBlockError(null);
                  setShowPublishModal(true);
                }}
                className={`inline-flex items-center gap-1 px-2.5 sm:px-3 py-1 rounded-lg text-[10.5px] sm:text-[11.5px] font-bold transition-all cursor-pointer shrink-0 active:scale-95 ${
                  isPublic
                    ? 'bg-[#E8F3FF] hover:bg-[#D6E9FF] dark:bg-sky-500/15 dark:hover:bg-sky-500/25 text-[#2563EB] dark:text-sky-300 shadow-[0_2px_8px_rgba(37,99,235,0.12)]'
                    : 'bg-[#EEF2FF] hover:bg-[#E0E7FF] dark:bg-indigo-500/15 dark:hover:bg-indigo-500/25 text-[#4338CA] dark:text-indigo-300 shadow-[0_2px_8px_rgba(67,56,202,0.10)]'
                }`}
                title={isPublic ? 'Lien public (Cliquer pour modifier ou repasser en privé)' : 'Cliquer pour rendre ce lien public'}
              >
                {isPublic ? <Unlock className="w-3 h-3 shrink-0" /> : <Lock className="w-3 h-3 shrink-0" />}
                <span>{isPublic ? 'Public' : 'Privé'}</span>
              </button>
            ) : (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#E8F3FF] dark:bg-sky-500/15 text-[#2563EB] dark:text-sky-300 text-[10.5px] sm:text-[11.5px] font-bold shrink-0">
                <span>Ouvrir</span>
                <ChevronRight className="w-3 h-3" />
              </span>
            )}
          </div>
        </div>

        {/* Barre de statistiques propre + date (style icônes + "September, 17" du modèle image 3) */}
        <div className="px-3 sm:px-3.5 py-1.5 flex items-center justify-between gap-2 text-[10.5px] sm:text-[11.5px] font-semibold text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <span className="inline-flex items-center gap-1 shrink-0" title="Nombre de fichiers">
              <Folder className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500" />
              <span className="text-slate-700 dark:text-slate-200 font-bold">{folder.files.length}</span>
            </span>
            <span className="inline-flex items-center gap-1 shrink-0" title="Téléchargements">
              <Download className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500" />
              <span className="text-slate-700 dark:text-slate-200 font-bold">{folder.downloadsCount || 0}</span>
            </span>
            <span className="inline-flex items-center gap-1 truncate" title="Taille totale">
              <HardDrive className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" />
              <span className="text-slate-700 dark:text-slate-200 font-bold truncate">{sizeLabel}</span>
            </span>
          </div>
          {dateLabel && (
            <span className="text-[10px] sm:text-[11px] font-medium text-slate-400 dark:text-slate-500 shrink-0">
              {dateLabel}
            </span>
          )}
        </div>

        {/* Boutons d'action 3D modernes (inspirés du modèle image 4) */}
        <div className="px-2.5 sm:px-3 pb-2.5 sm:pb-3 pt-1 flex items-center gap-2">
          <button
            type="button"
            onClick={handleCopyLink}
            className={`flex-1 py-1.5 sm:py-2 px-2.5 rounded-xl text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer active:scale-[0.98] ${
              copied
                ? 'bg-gradient-to-r from-emerald-500 to-teal-500 text-white shadow-[0_8px_18px_-4px_rgba(16,185,129,0.45)]'
                : 'bg-[#FFFFFF] dark:bg-[#1C2842] hover:bg-slate-50 dark:hover:bg-[#253556] text-slate-700 dark:text-slate-100 hover:text-[#EF4B34] dark:hover:text-orange-400 border border-slate-200/90 dark:border-slate-600/40 shadow-[0_5px_14px_-3px_rgba(15,23,42,0.10),0_2px_4px_-1px_rgba(15,23,42,0.05)] hover:-translate-y-[1px]'
            }`}
            title="Copier le lien sécurisé"
          >
            {copied ? (
              <Check className="w-3.5 h-3.5 stroke-[2.6]" />
            ) : (
              <Copy className="w-3.5 h-3.5 text-[#EF4B34] dark:text-orange-400" />
            )}
            <span className="truncate">{copied ? 'Copié' : 'Lien'}</span>
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenQR(folder);
            }}
            className="flex-1 py-1.5 sm:py-2 px-2.5 rounded-xl bg-gradient-to-b from-[#2B303C] to-[#1D2029] hover:from-[#343B49] hover:to-[#242834] text-white text-[11px] sm:text-xs font-bold shadow-[0_7px_16px_-4px_rgba(15,23,42,0.38),inset_0_1px_0_rgba(255,255,255,0.16)] hover:-translate-y-[1px] active:scale-[0.98] flex items-center justify-center gap-1.5 transition-all cursor-pointer"
            title="Générer QR Code mobile"
          >
            <QrCode className="w-3.5 h-3.5 text-white/90" />
            <span className="truncate">QR Code</span>
          </button>

          {!isPublicView && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowDeleteMenu(true);
              }}
              className="p-1.5 sm:p-2 rounded-xl bg-rose-50 dark:bg-rose-500/15 hover:bg-rose-100 dark:hover:bg-rose-500/25 text-rose-600 dark:text-rose-400 border border-rose-200/80 dark:border-rose-500/25 shadow-[0_5px_12px_-3px_rgba(225,29,72,0.16)] hover:-translate-y-[1px] active:scale-[0.96] flex items-center justify-center transition-all cursor-pointer shrink-0"
              title="Supprimer ce lien"
            >
              <Trash2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
