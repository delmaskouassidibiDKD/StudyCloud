import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  Edit3,
  Eye,
  FolderInput,
  FolderOpen,
  Info,
  Link2,
  Loader2,
  Lock,
  Palette,
  RotateCcw,
  Share2,
  Star,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { DriveProAPI } from '../../services/driveProApi';
import { DriveProFolderIcon } from './DriveProFileIcons';
import {
  describeFolderStyle,
  DriveProFolderModelPickerModal,
  DriveProStyledFolderIcon,
} from './DriveProFolderCustomizer';
import {
  DriveProFile,
  DriveProFolder,
  DriveProFolderStyle,
  DriveProFolderTreeNode,
  DriveProLinkShare,
  DriveProUserShare,
  formatDriveDate,
} from './types';

// ============================================================================
// 1. MENU CONTEXTUEL INTELLIGENT (Folders & Files)
// ============================================================================

export interface DriveProContextMenuState {
  x: number;
  y: number;
  target: { type: 'folder'; data: DriveProFolder } | { type: 'file'; data: DriveProFile };
}

export const DriveProContextMenu: React.FC<{
  menu: DriveProContextMenuState | null;
  onClose: () => void;
  onAction: (action: string, target: DriveProContextMenuState['target']) => void;
  lang: 'fr' | 'en';
}> = ({ menu, onClose, onAction, lang }) => {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menu, onClose]);

  if (!menu) return null;

  const isFolder = menu.target.type === 'folder';
  const isFav = menu.target.data.isFavorite;
  const canEdit = menu.target.data.role === 'owner' || menu.target.data.role === 'editor';
  const isOwner = menu.target.data.role === 'owner';

  const isMobileViewport = typeof window !== 'undefined' && window.innerWidth < 768;
  const bottomSafeMargin = isMobileViewport ? 410 : 340;
  const left = Math.min(window.innerWidth - 224, Math.max(8, menu.x));
  const top = Math.min(Math.max(12, window.innerHeight - bottomSafeMargin), Math.max(8, menu.y));

  const items: Array<{ key: string; label: string; icon: React.ReactNode; danger?: boolean; show?: boolean }> = isFolder
    ? [
        { key: 'open', label: lang === 'fr' ? 'Ouvrir' : 'Open', icon: <FolderOpen className="w-3.5 h-3.5" />, show: true },
        { key: 'download', label: lang === 'fr' ? 'Télécharger (.zip)' : 'Download (.zip)', icon: <Download className="w-3.5 h-3.5" />, show: true },
        { key: 'rename', label: lang === 'fr' ? 'Renommer / Modèle' : 'Rename / Model', icon: <Edit3 className="w-3.5 h-3.5" />, show: canEdit },
        { key: 'move', label: lang === 'fr' ? 'Déplacer' : 'Move', icon: <FolderInput className="w-3.5 h-3.5" />, show: isOwner },
        { key: 'share', label: lang === 'fr' ? 'Partager' : 'Share', icon: <Share2 className="w-3.5 h-3.5" />, show: isOwner },
        { key: 'favorite', label: isFav ? (lang === 'fr' ? 'Retirer des favoris' : 'Unfavorite') : (lang === 'fr' ? 'Ajouter aux favoris' : 'Add to favorites'), icon: <Star className="w-3.5 h-3.5 text-[#F4B94F]" />, show: true },
        { key: 'delete', label: lang === 'fr' ? 'Mettre à la corbeille' : 'Move to trash', icon: <Trash2 className="w-3.5 h-3.5" />, danger: true, show: isOwner },
      ]
    : [
        { key: 'preview', label: lang === 'fr' ? 'Aperçu' : 'Preview', icon: <Eye className="w-3.5 h-3.5" />, show: true },
        { key: 'download', label: lang === 'fr' ? 'Télécharger' : 'Download', icon: <Download className="w-3.5 h-3.5" />, show: true },
        { key: 'rename', label: lang === 'fr' ? 'Renommer / Catégorie' : 'Rename / Category', icon: <Edit3 className="w-3.5 h-3.5" />, show: canEdit },
        { key: 'move', label: lang === 'fr' ? 'Déplacer' : 'Move', icon: <FolderInput className="w-3.5 h-3.5" />, show: isOwner },
        { key: 'copy', label: lang === 'fr' ? 'Copier' : 'Duplicate', icon: <Copy className="w-3.5 h-3.5" />, show: true },
        { key: 'share', label: lang === 'fr' ? 'Partager' : 'Share', icon: <Share2 className="w-3.5 h-3.5" />, show: isOwner },
        { key: 'favorite', label: isFav ? (lang === 'fr' ? 'Retirer des favoris' : 'Unfavorite') : (lang === 'fr' ? 'Ajouter aux favoris' : 'Add to favorites'), icon: <Star className="w-3.5 h-3.5 text-[#F4B94F]" />, show: true },
        { key: 'details', label: lang === 'fr' ? 'Détails & Versions' : 'Details & Versions', icon: <Info className="w-3.5 h-3.5" />, show: true },
        { key: 'delete', label: lang === 'fr' ? 'Mettre à la corbeille' : 'Move to trash', icon: <Trash2 className="w-3.5 h-3.5" />, danger: true, show: isOwner },
      ];

  return (
    <div
      ref={ref}
      style={{ top, left }}
      className="fixed z-[90] w-52 rounded-lg bg-[#1B2632] border border-[#293746] shadow-2xl py-1.5 text-[12.5px]"
    >
      {items
        .filter((i) => i.show !== false)
        .map((it) => (
          <button
            key={it.key}
            type="button"
            onClick={() => {
              onAction(it.key, menu.target);
              onClose();
            }}
            className={`w-full px-3 py-2 flex items-center gap-2.5 text-left transition-colors cursor-pointer ${
              it.danger
                ? 'text-[#FCA5A5] hover:bg-[#E85E55]/15 mt-1 border-t border-[#293746]'
                : 'text-[#D6E1EA] hover:bg-[#2A3B49]'
            }`}
          >
            <span className={it.danger ? 'text-[#E85E55]' : 'text-[#8FA3B3]'}>{it.icon}</span>
            <span>{it.label}</span>
          </button>
        ))}
    </div>
  );
};

// ============================================================================
// 2. MODALE CRÉATION DE DOSSIER / RENOMMAGE / CATÉGORIE
// ============================================================================

export const DriveProNameModal: React.FC<{
  open: boolean;
  title: string;
  initialValue: string;
  placeholder?: string;
  submitLabel: string;
  showCategoryPicker?: boolean;
  initialCategory?: string;
  showFolderModelCustomizer?: boolean;
  initialFolderStyle?: DriveProFolderStyle | null;
  onClose: () => void;
  onSubmit: (name: string, categoryTag?: string, folderStyle?: DriveProFolderStyle | null) => Promise<void>;
}> = ({
  open,
  title,
  initialValue,
  placeholder,
  submitLabel,
  showCategoryPicker,
  initialCategory = 'general',
  showFolderModelCustomizer = false,
  initialFolderStyle = null,
  onClose,
  onSubmit,
}) => {
  const [name, setName] = useState(initialValue);
  const [categoryTag, setCategoryTag] = useState(initialCategory);
  const [folderStyle, setFolderStyle] = useState<DriveProFolderStyle | null>(initialFolderStyle);
  const [customizerOpen, setCustomizerOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (open) {
      setName(initialValue);
      setCategoryTag(initialCategory);
      setFolderStyle(initialFolderStyle || null);
      setCustomizerOpen(false);
      setErr('');
    }
  }, [open, initialValue, initialCategory, initialFolderStyle]);

  if (!open) return null;

  const isCustomized = Boolean(
    folderStyle && (folderStyle.model !== 0 || folderStyle.primaryColor.toUpperCase() !== '#F4B94F')
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setErr('Veuillez saisir un nom valide.');
      return;
    }
    if (/[\\/:*?"<>|]/.test(trimmed)) {
      setErr('Caractères interdits : \\ / : * ? " < > |');
      return;
    }
    setSaving(true);
    setErr('');
    try {
      await onSubmit(
        trimmed,
        showCategoryPicker ? categoryTag : undefined,
        showFolderModelCustomizer ? folderStyle : undefined
      );
      onClose();
    } catch (error: any) {
      setErr(error?.message || 'Opération impossible.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div className="fixed inset-0 z-[95] bg-black/65 flex items-center justify-center p-3 sm:p-4 pb-[calc(76px+env(safe-area-inset-bottom,0px))] md:pb-4" onClick={onClose}>
        <div
          className="w-full max-w-md rounded-lg bg-[#1B2632] border border-[#293746] shadow-2xl overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#293746]">
            <h3 className="text-[15px] font-semibold text-[#E7EDF2]">{title}</h3>
            <button type="button" onClick={onClose} className="text-[#7E94A6] hover:text-[#E7EDF2] cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
          <form onSubmit={handleSubmit} className="p-5 space-y-4">
            <div>
              <label className="block text-[12px] font-medium text-[#9AAAB6] mb-1.5">Nom</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={placeholder}
                autoFocus
                className="w-full h-10 px-3 rounded-md bg-[#141E27] border border-[#293746] focus:border-[#E37835] text-[13.5px] text-[#E7EDF2] outline-none"
              />
            </div>
            {showCategoryPicker && (
              <div>
                <label className="block text-[12px] font-medium text-[#9AAAB6] mb-1.5">
                  Étiquette / Vue filtrée (facultatif)
                </label>
                <select
                  value={categoryTag}
                  onChange={(e) => setCategoryTag(e.target.value)}
                  className="w-full h-10 px-3 rounded-md bg-[#141E27] border border-[#293746] focus:border-[#E37835] text-[13px] text-[#E7EDF2] outline-none"
                >
                  <option value="general" className="bg-[#1B2632] text-[#E7EDF2]">Général (Fichiers)</option>
                  <option value="documents" className="bg-[#1B2632] text-[#E7EDF2]">Documents</option>
                  <option value="images" className="bg-[#1B2632] text-[#E7EDF2]">Images</option>
                  <option value="projects" className="bg-[#1B2632] text-[#E7EDF2]">Projets</option>
                  <option value="design" className="bg-[#1B2632] text-[#E7EDF2]">Design</option>
                  <option value="other" className="bg-[#1B2632] text-[#E7EDF2]">Autres</option>
                </select>
              </div>
            )}

            {/* Modèle de dossier : jaune classique par défaut ou « Personnaliser » comme dans le Classeur */}
            {showFolderModelCustomizer && (
              <div>
                <label className="block text-[12px] font-medium text-[#9AAAB6] mb-1.5">
                  Modèle de dossier
                </label>
                <div className="p-3 rounded-md bg-[#141E27] border border-[#293746] flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-14 h-10 rounded bg-[#1B2632] border border-[#293746] flex items-center justify-center p-1 shrink-0">
                      <DriveProStyledFolderIcon
                        name={name.trim() || 'Dossier'}
                        color={folderStyle?.primaryColor || '#F4B94F'}
                        folderStyle={folderStyle}
                        size={30}
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-medium text-[#E7EDF2] truncate">
                        {describeFolderStyle(folderStyle)}
                      </div>
                      <div className="text-[11px] text-[#7E94A6] truncate">
                        {isCustomized ? 'Modèle personnalisé enregistré' : 'Laisser en jaune ou personnaliser'}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {isCustomized && (
                      <button
                        type="button"
                        onClick={() => setFolderStyle(null)}
                        title="Revenir au dossier jaune classique"
                        className="p-2 rounded-md bg-[#1F2C39] hover:bg-[#2A3B49] border border-[#293746] text-[#9AAAB6] hover:text-[#E7EDF2] cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setCustomizerOpen(true)}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-[#1F2C39] hover:bg-[#2A3B49] border border-[#E37835]/50 text-[#E7EDF2] text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Palette className="w-3.5 h-3.5 text-[#E37835]" />
                      <span>Personnaliser</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {err && <p className="text-[12.5px] text-[#FCA5A5] bg-[#E85E55]/15 border border-[#E85E55]/35 rounded px-3 py-2">{err}</p>}
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="h-9 px-4 rounded-md bg-[#18222D] hover:bg-[#263744] border border-[#293746] text-[12.5px] text-[#C6D4DF] cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 h-9 px-4 rounded-md bg-[#D96B27] hover:bg-[#E37835] text-white text-[12.5px] font-medium disabled:opacity-50 cursor-pointer"
              >
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{submitLabel}</span>
              </button>
            </div>
          </form>
        </div>
      </div>

      {showFolderModelCustomizer && (
        <DriveProFolderModelPickerModal
          open={customizerOpen}
          folderName={name}
          initialStyle={folderStyle}
          onClose={() => setCustomizerOpen(false)}
          onApply={(nextStyle) => setFolderStyle(nextStyle)}
        />
      )}
    </>
  );
};

// ============================================================================
// 3. MODALE DÉPLACER (Arbre de dossiers avec prévention de cycles)
// ============================================================================

export const DriveProMoveModal: React.FC<{
  open: boolean;
  itemsCount: number;
  excludedFolderIds: Set<string>;
  onClose: () => void;
  onConfirmMove: (targetFolderId: string | null) => Promise<void>;
}> = ({ open, itemsCount, excludedFolderIds, onClose, onConfirmMove }) => {
  const [folders, setFolders] = useState<DriveProFolderTreeNode[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedDest, setSelectedDest] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!open) return;
    setSelectedDest(null);
    setErr('');
    setLoading(true);
    DriveProAPI.getFolderTree()
      .then((res) => setFolders(res.folders || []))
      .catch((e) => setErr(e?.message || 'Impossible de charger les dossiers.'))
      .finally(() => setLoading(false));
  }, [open]);

  if (!open) return null;

  // Empêcher de sélectionner un dossier exclu ou l'un de ses descendants
  const isDisabledFolder = (id: string): boolean => {
    if (excludedFolderIds.has(id)) return true;
    const byId = new Map(folders.map((f) => [f.id, f]));
    let cur = byId.get(id)?.parentFolderId || null;
    for (let i = 0; i < 32 && cur; i++) {
      if (excludedFolderIds.has(cur)) return true;
      cur = byId.get(cur)?.parentFolderId || null;
    }
    return false;
  };

  const renderTree = (parentId: string | null, depth: number): React.ReactNode => {
    const children = folders.filter((f) => (f.parentFolderId || null) === parentId);
    return children.map((f) => {
      const disabled = isDisabledFolder(f.id);
      const active = selectedDest === f.id;
      return (
        <React.Fragment key={f.id}>
          <button
            type="button"
            disabled={disabled}
            onClick={() => setSelectedDest(f.id)}
            style={{ paddingLeft: `${14 + depth * 18}px` }}
            className={`w-full pr-3 py-2 flex items-center gap-2 text-left text-[13px] rounded transition-colors ${
              disabled
                ? 'opacity-40 cursor-not-allowed'
                : active
                ? 'bg-[#D96B27] text-white font-medium cursor-pointer'
                : 'text-[#D6E1EA] hover:bg-[#263744] cursor-pointer'
            }`}
          >
            <DriveProFolderIcon size={18} color={f.color || '#F4B94F'} />
            <span className="truncate">{f.name}</span>
          </button>
          {renderTree(f.id, depth + 1)}
        </React.Fragment>
      );
    });
  };

  const handleConfirm = async () => {
    setSaving(true);
    setErr('');
    try {
      await onConfirmMove(selectedDest);
      onClose();
    } catch (e: any) {
      setErr(e?.message || 'Déplacement impossible.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[95] bg-black/65 flex items-center justify-center p-3 sm:p-4 pb-[calc(76px+env(safe-area-inset-bottom,0px))] md:pb-4" onClick={onClose}>
      <div
        className="w-full max-w-md rounded-lg bg-[#1B2632] border border-[#293746] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#293746]">
          <h3 className="text-[15px] font-semibold text-[#E7EDF2]">
            Déplacer {itemsCount} élément{itemsCount > 1 ? 's' : ''}
          </h3>
          <button type="button" onClick={onClose} className="text-[#7E94A6] hover:text-[#E7EDF2] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4">
          <div className="max-h-72 overflow-y-auto rounded-md bg-[#141E27] border border-[#293746] p-1.5 space-y-0.5">
            <button
              type="button"
              onClick={() => setSelectedDest(null)}
              className={`w-full px-3 py-2 flex items-center gap-2 text-left text-[13px] rounded transition-colors cursor-pointer ${
                selectedDest === null
                  ? 'bg-[#D96B27] text-white font-medium'
                  : 'text-[#D6E1EA] hover:bg-[#263744]'
              }`}
            >
              <DriveProFolderIcon size={18} />
              <span>Fichiers (Racine)</span>
            </button>
            {loading ? (
              <div className="py-6 flex justify-center">
                <Loader2 className="w-5 h-5 animate-spin text-[#29B8D7]" />
              </div>
            ) : (
              renderTree(null, 1)
            )}
          </div>
          {err && <p className="mt-3 text-[12.5px] text-[#FCA5A5]">{err}</p>}
          <div className="flex items-center justify-end gap-2 mt-4">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 rounded-md bg-[#18222D] border border-[#293746] text-[12.5px] text-[#C6D4DF] cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleConfirm}
              className="inline-flex items-center gap-1.5 h-9 px-4 rounded-md bg-[#D96B27] hover:bg-[#E37835] text-white text-[12.5px] font-medium disabled:opacity-50 cursor-pointer"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Déplacer ici</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 4. MODALE PARTAGE (Utilisateur StudyCloud Lecteur/Éditeur + Lien sécurisé)
// ============================================================================

export const DriveProShareModal: React.FC<{
  target: { type: 'file' | 'folder'; id: string; name: string } | null;
  onClose: () => void;
  onChanged: () => void;
}> = ({ target, onClose, onChanged }) => {
  const [tab, setTab] = useState<'users' | 'links'>('users');
  const [recipient, setRecipient] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [permission, setPermission] = useState<'viewer' | 'editor'>('viewer');
  const [userExpires, setUserExpires] = useState('');
  const [linkPassword, setLinkPassword] = useState('');
  const [linkExpires, setLinkExpires] = useState('');
  const [recipients, setRecipients] = useState<DriveProUserShare[]>([]);
  const [links, setLinks] = useState<DriveProLinkShare[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const todayIso = new Date().toISOString().split('T')[0];

  const loadExistingShares = async () => {
    if (!target) return;
    setLoading(true);
    try {
      const res = await DriveProAPI.listShares();
      setRecipients(
        (res.sharedByMeUsers || []).filter(
          (r) => r.resourceType === target.type && r.resourceId === target.id
        )
      );
      setLinks(
        (res.sharedByMeLinks || []).filter(
          (l) => l.resourceType === target.type && l.resourceId === target.id
        )
      );
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (target) {
      setErr('');
      setRecipient('');
      setRecipientName('');
      setLinkPassword('');
      setLinkExpires('');
      setUserExpires('');
      void loadExistingShares();
    }
  }, [target?.id]);

  if (!target) return null;

  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recipient.trim() || !recipientName.trim()) {
      setErr('Veuillez renseigner l’adresse e-mail et le nom exact du compte StudyCloud.');
      return;
    }
    setSubmitting(true);
    setErr('');
    try {
      await DriveProAPI.shareWithUser({
        resourceType: target.type,
        resourceId: target.id,
        recipient: recipient.trim(),
        recipientName: recipientName.trim(),
        permission,
        expiresAt: userExpires ? new Date(`${userExpires}T23:59:59`).getTime() : null,
      });
      setRecipient('');
      setRecipientName('');
      setUserExpires('');
      await loadExistingShares();
      onChanged();
    } catch (e: any) {
      setErr(e?.message || 'Impossible de partager avec cet utilisateur.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErr('');
    try {
      await DriveProAPI.createShareLink({
        resourceType: target.type,
        resourceId: target.id,
        password: linkPassword.trim() || undefined,
        expiresAt: linkExpires ? new Date(`${linkExpires}T23:59:59`).getTime() : null,
      });
      setLinkPassword('');
      setLinkExpires('');
      await loadExistingShares();
      onChanged();
    } catch (e: any) {
      setErr(e?.message || 'Impossible de créer le lien de partage.');
    } finally {
      setSubmitting(false);
    }
  };

  const copyLink = async (id: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2200);
    } catch {
      // ignore
    }
  };

  return (
    <div className="fixed inset-0 z-[95] bg-black/65 flex items-center justify-center p-3 sm:p-4 pb-[calc(76px+env(safe-area-inset-bottom,0px))] md:pb-4" onClick={onClose}>
      <div
        className="w-full max-w-lg rounded-lg bg-[#1B2632] border border-[#293746] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#293746]">
          <div className="min-w-0">
            <h3 className="text-[15px] font-semibold text-[#E7EDF2] truncate">Partager « {target.name} »</h3>
            <p className="text-[11.5px] text-[#7E94A6]">Permissions contrôlées côté serveur StudyCloud</p>
          </div>
          <button type="button" onClick={onClose} className="text-[#7E94A6] hover:text-[#E7EDF2] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Onglets */}
        <div className="flex border-b border-[#293746] px-5 pt-2 gap-4 bg-[#18222D]">
          <button
            type="button"
            onClick={() => {
              setTab('users');
              setErr('');
            }}
            className={`pb-2.5 text-[12.5px] font-medium border-b-2 transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
              tab === 'users'
                ? 'border-[#E37835] text-[#E7EDF2]'
                : 'border-transparent text-[#7E94A6] hover:text-[#E7EDF2]'
            }`}
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>Utilisateurs ({recipients.length})</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('links');
              setErr('');
            }}
            className={`pb-2.5 text-[12.5px] font-medium border-b-2 transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
              tab === 'links'
                ? 'border-[#E37835] text-[#E7EDF2]'
                : 'border-transparent text-[#7E94A6] hover:text-[#E7EDF2]'
            }`}
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>Liens sécurisés ({links.length})</span>
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto">
          {err && (
            <div className="p-2.5 rounded bg-[#E85E55]/15 border border-[#E85E55]/35 text-[12.5px] text-[#FCA5A5]">
              {err}
            </div>
          )}

          {tab === 'users' ? (
            <>
              <form onSubmit={handleAddUser} className="space-y-3">
                <p className="text-[11.5px] text-[#9AAAB6]">
                  Vérification de sécurité : saisissez l’adresse e-mail et le nom exact du compte StudyCloud du destinataire.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="email"
                    required
                    value={recipient}
                    onChange={(e) => setRecipient(e.target.value)}
                    placeholder="Adresse e-mail StudyCloud"
                    className="w-full h-9 px-3 rounded-md bg-[#141E27] border border-[#293746] focus:border-[#E37835] text-[13px] text-[#E7EDF2] placeholder-[#6C8090] outline-none"
                  />
                  <input
                    type="text"
                    required
                    value={recipientName}
                    onChange={(e) => setRecipientName(e.target.value)}
                    placeholder="Nom du compte StudyCloud"
                    className="w-full h-9 px-3 rounded-md bg-[#141E27] border border-[#293746] focus:border-[#E37835] text-[13px] text-[#E7EDF2] placeholder-[#6C8090] outline-none"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={permission}
                      onChange={(e) => setPermission(e.target.value as 'viewer' | 'editor')}
                      aria-label="Rôle du destinataire"
                      className="h-8 px-2.5 rounded-md bg-[#141E27] border border-[#293746] text-[12px] text-[#E7EDF2] outline-none cursor-pointer"
                    >
                      <option value="viewer" className="bg-[#1B2632] text-[#E7EDF2]">Lecteur</option>
                      <option value="editor" className="bg-[#1B2632] text-[#E7EDF2]">Éditeur</option>
                    </select>
                    <label className="inline-flex items-center gap-1.5 text-[12px] text-[#9AAAB6]">
                      <span>Expire :</span>
                      <input
                        type="date"
                        min={todayIso}
                        value={userExpires}
                        onChange={(e) => setUserExpires(e.target.value)}
                        className="h-8 px-2 rounded bg-[#141E27] border border-[#293746] text-[12px] text-[#E7EDF2]"
                      />
                    </label>
                  </div>
                  <button
                    type="submit"
                    disabled={submitting || !recipient.trim() || !recipientName.trim()}
                    className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-md bg-[#D96B27] hover:bg-[#E37835] text-white text-[12.5px] font-medium disabled:opacity-50 cursor-pointer"
                  >
                    {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Partager</span>
                  </button>
                </div>
              </form>

              <div className="space-y-2 pt-2 border-t border-[#293746]">
                <div className="text-[11.5px] font-medium text-[#7E94A6] uppercase tracking-wider">
                  Personnes ayant accès
                </div>
                {loading ? (
                  <div className="py-4 flex justify-center">
                    <Loader2 className="w-4 h-4 animate-spin text-[#29B8D7]" />
                  </div>
                ) : recipients.length === 0 ? (
                  <p className="text-[12.5px] text-[#7E94A6]">Aucun utilisateur invité pour le moment.</p>
                ) : (
                  recipients.map((rec) => (
                    <div
                      key={rec.id}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-md bg-[#18222D] border border-[#293746]"
                    >
                      <div className="min-w-0">
                        <div className="text-[13px] font-medium text-[#E7EDF2] truncate">
                          {rec.recipientName || rec.recipientEmail}
                        </div>
                        <div className="text-[11px] text-[#7E94A6] truncate">
                          {rec.recipientEmail}
                          {rec.expiresAt ? ` · Expire le ${formatDriveDate(rec.expiresAt)}` : ''}
                          {rec.isExpired && (
                            <span className="ml-1.5 px-1.5 py-0.5 rounded bg-[#E85E55]/20 text-[#FCA5A5] text-[10px]">
                              Expiré
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <select
                          value={rec.permission}
                          onChange={async (e) => {
                            setErr('');
                            try {
                              await DriveProAPI.updateUserShare(rec.id, {
                                permission: e.target.value as 'viewer' | 'editor',
                              });
                              await loadExistingShares();
                              onChanged();
                            } catch (error: any) {
                              setErr(error?.message || 'Impossible de modifier la permission.');
                            }
                          }}
                          className="h-7 px-2 rounded bg-[#141E27] border border-[#293746] text-[11.5px] text-[#E7EDF2]"
                        >
                          <option value="viewer" className="bg-[#1B2632] text-[#E7EDF2]">Lecteur</option>
                          <option value="editor" className="bg-[#1B2632] text-[#E7EDF2]">Éditeur</option>
                        </select>
                        <button
                          type="button"
                          onClick={async () => {
                            setErr('');
                            try {
                              await DriveProAPI.revokeUserShare(rec.id);
                              await loadExistingShares();
                              onChanged();
                            } catch (error: any) {
                              setErr(error?.message || 'Impossible de révoquer ce partage.');
                            }
                          }}
                          className="px-2 py-1 rounded text-[11.5px] text-[#FCA5A5] hover:bg-[#E85E55]/20 cursor-pointer"
                        >
                          Révoquer
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </>
          ) : (
            <>
              <form onSubmit={handleCreateLink} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11.5px] text-[#9AAAB6] mb-1">Mot de passe (optionnel)</label>
                    <input
                      type="password"
                      value={linkPassword}
                      onChange={(e) => setLinkPassword(e.target.value)}
                      placeholder="Protéger le lien"
                      className="w-full h-9 px-3 rounded-md bg-[#141E27] border border-[#293746] text-[12.5px] text-[#E7EDF2] outline-none focus:border-[#E37835]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11.5px] text-[#9AAAB6] mb-1">Expiration (optionnel)</label>
                    <input
                      type="date"
                      min={todayIso}
                      value={linkExpires}
                      onChange={(e) => setLinkExpires(e.target.value)}
                      className="w-full h-9 px-3 rounded-md bg-[#141E27] border border-[#293746] text-[12.5px] text-[#E7EDF2] outline-none focus:border-[#E37835]"
                    />
                  </div>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[11.5px] text-[#7E94A6]">Permission par défaut : Lecture seule</span>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-md bg-[#D96B27] hover:bg-[#E37835] text-white text-[12.5px] font-medium disabled:opacity-50 cursor-pointer"
                  >
                    {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Générer un lien</span>
                  </button>
                </div>
              </form>

              <div className="space-y-2 pt-2 border-t border-[#293746]">
                <div className="text-[11.5px] font-medium text-[#7E94A6] uppercase tracking-wider">
                  Liens actifs
                </div>
                {links.length === 0 ? (
                  <p className="text-[12.5px] text-[#7E94A6]">Aucun lien public généré pour cet élément.</p>
                ) : (
                  links.map((lnk) => (
                    <div
                      key={lnk.id}
                      className="p-2.5 rounded-md bg-[#18222D] border border-[#293746] space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <code className="text-[11.5px] text-[#29B8D7] truncate block flex-1">{lnk.url}</code>
                        <button
                          type="button"
                          onClick={() => copyLink(lnk.id, lnk.url)}
                          className="inline-flex items-center gap-1 h-7 px-2.5 rounded bg-[#1F2C39] hover:bg-[#2B3D4B] border border-[#293746] text-[11.5px] text-[#E7EDF2] shrink-0 cursor-pointer"
                        >
                          {copiedId === lnk.id ? <Check className="w-3 h-3 text-[#18C76A]" /> : <Copy className="w-3 h-3" />}
                          <span>{copiedId === lnk.id ? 'Copié' : 'Copier'}</span>
                        </button>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-[#7E94A6]">
                        <div className="flex items-center gap-2.5 flex-wrap">
                          <span>Lecture seule</span>
                          {lnk.hasPassword && (
                            <span className="inline-flex items-center gap-1 text-[#F4B94F]">
                              <Lock className="w-3 h-3" /> Protégé
                            </span>
                          )}
                          {lnk.expiresAt && <span>Expire le {formatDriveDate(lnk.expiresAt)}</span>}
                          {lnk.isExpired && (
                            <span className="px-1.5 py-0.5 rounded bg-[#E85E55]/20 text-[#FCA5A5] text-[10px]">
                              Expiré
                            </span>
                          )}
                          <span>{lnk.downloadCount} accès</span>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            setErr('');
                            try {
                              await DriveProAPI.revokeShareLink(lnk.id);
                              await loadExistingShares();
                              onChanged();
                            } catch (error: any) {
                              setErr(error?.message || 'Impossible de révoquer ce lien.');
                            }
                          }}
                          className="text-[#FCA5A5] hover:underline cursor-pointer"
                        >
                          Révoquer
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 5. MODALE DE CONFIRMATION DESTRUCTIVE (Suppression définitive / Vider corbeille)
// ============================================================================

export const DriveProConfirmModal: React.FC<{
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}> = ({ open, title, description, confirmLabel, onClose, onConfirm }) => {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!open) return;
    setErr('');
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onClose]);

  if (!open) return null;

  const run = async () => {
    setBusy(true);
    setErr('');
    try {
      await onConfirm();
      onClose();
    } catch (error: any) {
      setErr(error?.message || 'Opération impossible.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[98] bg-black/70 flex items-center justify-center p-3 sm:p-4 pb-[calc(76px+env(safe-area-inset-bottom,0px))] md:pb-4" onClick={() => !busy && onClose()}>
      <div
        className="w-full max-w-md rounded-lg bg-[#1B2632] border border-[#293746] shadow-2xl p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#E85E55]/15 border border-[#E85E55]/35 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5 text-[#E85E55]" />
          </div>
          <div>
            <h3 className="text-[15px] font-semibold text-[#E7EDF2]">{title}</h3>
            <p className="text-[12.5px] text-[#9AAAB6] mt-1 leading-relaxed">{description}</p>
          </div>
        </div>
        {err && (
          <p className="mt-3 text-[12px] text-[#FCA5A5] bg-[#E85E55]/15 border border-[#E85E55]/35 rounded px-3 py-2">
            {err}
          </p>
        )}
        <div className="flex items-center justify-end gap-2 mt-5">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="h-9 px-4 rounded-md bg-[#18222D] border border-[#293746] text-[12.5px] text-[#C6D4DF] disabled:opacity-50 cursor-pointer"
          >
            Annuler
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={run}
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded-md bg-[#E85E55] hover:bg-[#D94B43] text-white text-[12.5px] font-semibold disabled:opacity-50 cursor-pointer"
          >
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{confirmLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
