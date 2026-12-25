import React, { useState, useRef, useEffect } from 'react';
import {
  Search,
  Trash2,
  MoreVertical,
  Share2,
  Lock,
  Globe,
  ArrowUpDown,
  Clock,
  HardDrive,
  Folder,
  RotateCw,
  Loader2,
  X,
  ChevronRight,
} from 'lucide-react';
import { SharedFolder } from '../types';
import { FolderCard } from './FolderCard';
import { useUserShares, useDeleteShareMutation } from '../hooks/useCloudQueries';
import { useBackHandler } from '../services/backNavigation';
import { invalidateCloudQueries } from '../services/queryClient';
import { SkeletonCardGrid, CloudTopLoaderBar } from './SkeletonWave';

interface SharedLinksViewProps {
  folders?: SharedFolder[];
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  onSelectFolder: (folder: SharedFolder) => void;
  onOpenQR: (folder: SharedFolder) => void;
  onDeleteFolder?: (folderId: string) => void;
  setFolders?: React.Dispatch<React.SetStateAction<SharedFolder[]>>;
  isLoading?: boolean;
  onRefresh?: () => void;
  userId?: string;
  isActive?: boolean;
}

export const SharedLinksView: React.FC<SharedLinksViewProps> = ({
  folders: propFolders,
  searchQuery,
  setSearchQuery,
  onSelectFolder,
  onOpenQR,
  onDeleteFolder,
  setFolders,
  isLoading = false,
  onRefresh,
  userId,
  isActive = true,
}) => {
  const [sortBy, setSortBy] = useState<'recent' | 'oldest' | 'size'>('recent');
  const [filterStatus, setFilterStatus] = useState<'all' | 'published' | 'unpublished'>('all');
  const [menuOpen, setMenuOpen] = useState(false);
  const [showDeleteAllModal, setShowDeleteAllModal] = useState(false);

  // Gestion du bouton matériel / virtuel retour d'Android
  useBackHandler(isActive && showDeleteAllModal, () => setShowDeleteAllModal(false), 'shared-delete-all-modal');
  useBackHandler(isActive && menuOpen, () => setMenuOpen(false), 'shared-menu-open');
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [menuOpen]);

  // TanStack Query : synchronisation réactive avec Cloudflare D1
  const { data: serverFolders, isLoading: isQueryLoading, isFetched: isQueryFetched, refetch } = useUserShares(userId);
  const deleteMutation = useDeleteShareMutation();

  // Les données D1 gérées par TanStack Query sont la source de vérité absolue (zéro retour fantôme sur propFolders après suppression du dernier lien)
  const activeFolders = isQueryFetched && Array.isArray(serverFolders)
    ? serverFolders
    : (Array.isArray(serverFolders) && serverFolders.length > 0 ? serverFolders : (propFolders || []));
  const effectiveLoading = isLoading || (isQueryLoading && activeFolders.length === 0);

  const handleDeleteItem = (folderId: string) => {
    if (onDeleteFolder) {
      onDeleteFolder(folderId);
    } else {
      deleteMutation.mutate(folderId);
      if (setFolders) setFolders((prev) => prev.filter((f) => f.id !== folderId));
    }
  };

  const handleRefresh = async () => {
    await refetch();
    if (onRefresh) onRefresh();
    invalidateCloudQueries.shares();
  };

  // Filter folders
  const filtered = activeFolders.filter((f) => {
    const matchesSearch =
      f.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      f.description.toLowerCase().includes(searchQuery.toLowerCase()) ||
      f.files.some((file) => file.name.toLowerCase().includes(searchQuery.toLowerCase()));

    if (!matchesSearch) return false;

    const isPublic = Boolean(f.isPublic);

    if (filterStatus === 'published') {
      return isPublic;
    }
    if (filterStatus === 'unpublished') {
      return !isPublic;
    }
    return true;
  });

  // Sort folders
  const sortedFolders = [...filtered].sort((a, b) => {
    if (sortBy === 'size') {
      return b.totalSize - a.totalSize;
    }
    if (sortBy === 'oldest') {
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    }
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });

  const inactiveTabBtnClass =
    'bg-[#FFFFFF] dark:bg-[#1C2842] hover:bg-slate-50 dark:hover:bg-[#253556] text-slate-700 dark:text-slate-100 hover:text-[#EF4B34] dark:hover:text-orange-400 border border-white/90 dark:border-slate-600/40 shadow-[0_6px_16px_-4px_rgba(15,23,42,0.10),0_2px_5px_-1px_rgba(15,23,42,0.05)] hover:shadow-[0_10px_22px_-4px_rgba(15,23,42,0.14)] hover:-translate-y-[1px] active:translate-y-0 font-bold';

  const activeTabBtnClass =
    'bg-gradient-to-r from-[#FF7654] to-[#EF4B34] hover:from-[#FF6540] hover:to-[#E03B24] text-white border border-orange-300/40 shadow-[0_10px_22px_-5px_rgba(239,75,52,0.48),inset_0_1px_0_rgba(255,255,255,0.34)] hover:-translate-y-[1px] active:translate-y-0 font-extrabold';

  return (
    <div className="flex flex-col space-y-5 pb-[calc(6rem+env(safe-area-inset-bottom,0px))] pt-[calc(102px+env(safe-area-inset-top,0px))] sm:pt-[calc(108px+env(safe-area-inset-top,0px))] md:pt-[76px] animate-fadeIn min-h-dvh px-2.5 sm:px-5 md:px-8">
      {/* Bande d'en-tête professionnelle moderne (finition verre perle-slate / nuit profonde + boutons 3D modèle image 4) */}
      <div className="fixed top-0 left-0 right-0 md:left-64 z-40 bg-gradient-to-r from-[#EBF0F8]/95 via-[#F4F7FC]/95 to-[#E8EEF7]/95 dark:from-[#0B1222]/95 dark:via-[#111B33]/95 dark:to-[#0B1222]/95 backdrop-blur-xl border-b border-slate-200/90 dark:border-slate-700/60 shadow-[0_10px_30px_-14px_rgba(15,23,42,0.18)] dark:shadow-[0_12px_32px_-12px_rgba(0,0,0,0.72)] px-3 sm:px-5 md:px-8 pt-[calc(0.625rem+env(safe-area-inset-top,0px))] pb-2.5 md:py-2.5 transition-all">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2.5 max-w-7xl mx-auto w-full">
          {/* Ligne 1 (mobile) / Gauche (desktop) : Boutons utilitaires 3D + Champ de recherche moderne */}
          <div className="flex items-center gap-2 sm:gap-2.5 w-full md:w-auto md:flex-1 min-w-0">
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {/* Bouton Actualiser 3D blanc */}
              <button
                type="button"
                onClick={handleRefresh}
                disabled={effectiveLoading}
                title="Actualiser vos liens de partage"
                className="h-9 w-9 sm:w-auto sm:px-3 rounded-xl bg-[#FFFFFF] dark:bg-[#1C2842] hover:bg-slate-50 dark:hover:bg-[#253556] text-slate-700 dark:text-slate-100 hover:text-[#EF4B34] dark:hover:text-orange-400 border border-white/90 dark:border-slate-600/40 shadow-[0_6px_16px_-4px_rgba(15,23,42,0.11),0_2px_5px_-1px_rgba(15,23,42,0.06)] hover:shadow-[0_10px_20px_-4px_rgba(15,23,42,0.15)] hover:-translate-y-[1px] active:translate-y-0 transition-all cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <RotateCw className={`w-4 h-4 text-[#EF4B34] dark:text-orange-400 ${effectiveLoading ? 'animate-spin' : ''}`} />
                <span className="hidden xl:inline text-xs font-bold">Actualiser</span>
              </button>

              {/* Bouton Trier 3D sombre obsidienne (style bouton 1 image 4) */}
              <div className="relative" ref={menuRef}>
                <button
                  type="button"
                  onClick={() => setMenuOpen(!menuOpen)}
                  title="Options de tri"
                  className={`h-9 w-9 sm:w-auto sm:px-3 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                    menuOpen
                      ? 'bg-gradient-to-b from-[#2B303C] to-[#1C1F28] text-white shadow-[0_8px_18px_-4px_rgba(15,23,42,0.42),inset_0_1px_0_rgba(255,255,255,0.16)]'
                      : 'bg-[#FFFFFF] dark:bg-[#1C2842] hover:bg-slate-50 dark:hover:bg-[#253556] text-slate-700 dark:text-slate-100 border border-white/90 dark:border-slate-600/40 shadow-[0_6px_16px_-4px_rgba(15,23,42,0.11),0_2px_5px_-1px_rgba(15,23,42,0.06)] hover:-translate-y-[1px]'
                  }`}
                >
                  <MoreVertical className="w-4 h-4" />
                  <span className="hidden xl:inline text-xs font-bold">Trier</span>
                </button>

                {menuOpen && (
                  <div className="absolute left-0 mt-2.5 w-56 bg-white/98 dark:bg-[#111a2e]/98 backdrop-blur-xl border border-slate-200/90 dark:border-slate-700/80 rounded-2xl shadow-[0_20px_45px_-12px_rgba(15,23,42,0.28)] dark:shadow-[0_24px_50px_-10px_rgba(0,0,0,0.75)] py-2 z-50 animate-fadeIn">
                    <div className="px-3.5 py-1.5 text-[10.5px] font-extrabold text-slate-400 dark:text-slate-400 uppercase tracking-wider border-b border-slate-100 dark:border-slate-800 mb-1">
                      Options de tri
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSortBy('size');
                        setMenuOpen(false);
                      }}
                      className={`w-full text-left px-3.5 py-2.5 text-xs font-bold flex items-center gap-2.5 hover:bg-orange-50/80 dark:hover:bg-[#1e293b] transition-colors cursor-pointer ${
                        sortBy === 'size' ? 'text-[#EF4B34] dark:text-orange-400 bg-orange-50/60 dark:bg-[#1e293b]' : 'text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <HardDrive className="w-3.5 h-3.5" />
                      <span>Trier par taille</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSortBy('recent');
                        setMenuOpen(false);
                      }}
                      className={`w-full text-left px-3.5 py-2.5 text-xs font-bold flex items-center gap-2.5 hover:bg-orange-50/80 dark:hover:bg-[#1e293b] transition-colors cursor-pointer ${
                        sortBy === 'recent' ? 'text-[#EF4B34] dark:text-orange-400 bg-orange-50/60 dark:bg-[#1e293b]' : 'text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <Clock className="w-3.5 h-3.5" />
                      <span>Par le plus récent</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSortBy('oldest');
                        setMenuOpen(false);
                      }}
                      className={`w-full text-left px-3.5 py-2.5 text-xs font-bold flex items-center gap-2.5 hover:bg-orange-50/80 dark:hover:bg-[#1e293b] transition-colors cursor-pointer ${
                        sortBy === 'oldest' ? 'text-[#EF4B34] dark:text-orange-400 bg-orange-50/60 dark:bg-[#1e293b]' : 'text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <ArrowUpDown className="w-3.5 h-3.5" />
                      <span>Par le plus ancien</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Bouton Corbeille (Supprimer tous les liens) 3D */}
              <button
                type="button"
                onClick={() => setShowDeleteAllModal(true)}
                title="Supprimer tous les liens"
                className="h-9 w-9 rounded-xl bg-[#FFFFFF] dark:bg-[#1C2842] hover:bg-rose-50 dark:hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 border border-white/90 dark:border-slate-600/40 shadow-[0_6px_16px_-4px_rgba(15,23,42,0.11),0_2px_5px_-1px_rgba(15,23,42,0.06)] hover:shadow-[0_8px_18px_-4px_rgba(225,29,72,0.22)] hover:-translate-y-[1px] active:translate-y-0 transition-all cursor-pointer flex items-center justify-center"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>

            <div className="hidden md:block h-6 w-px bg-slate-300/75 dark:bg-white/10 shrink-0" />

            {/* Champ de recherche flottant 3D moderne */}
            <div className="relative flex-1 min-w-0 md:w-72 lg:w-80 md:flex-initial group">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 group-focus-within:text-[#EF4B34] dark:group-focus-within:text-orange-400 transition-colors pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Rechercher dans mes liens..."
                className="w-full h-9 bg-white dark:bg-[#141E34] text-slate-800 dark:text-white placeholder-slate-400 dark:placeholder-slate-400 border border-white/90 dark:border-white/10 focus:border-[#FF7552]/70 dark:focus:border-orange-400/60 focus:ring-2 focus:ring-[#FF7552]/25 rounded-xl pl-10 pr-8 text-xs font-semibold outline-none shadow-[0_6px_18px_-4px_rgba(15,23,42,0.09),inset_0_1px_2px_rgba(15,23,42,0.03)] dark:shadow-[0_6px_18px_-4px_rgba(0,0,0,0.45)] transition-all"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 transition cursor-pointer"
                  title="Effacer la recherche"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Ligne 2 (mobile) / Droite (desktop) : 3 Boutons de filtre 3D (modèle image 4) */}
          <div className="flex items-center gap-1.5 sm:gap-2 w-full md:w-auto shrink-0 justify-between md:justify-end">
            <button
              type="button"
              onClick={() => setFilterStatus('all')}
              className={`flex-1 md:flex-initial h-9 justify-center px-2.5 sm:px-3.5 rounded-xl text-[11px] sm:text-xs flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                filterStatus === 'all' ? activeTabBtnClass : inactiveTabBtnClass
              }`}
            >
              <Folder className="w-3.5 h-3.5 stroke-[2.3] shrink-0" />
              <span className="truncate">Tous mes liens</span>
              {filterStatus === 'all' && <ChevronRight className="hidden sm:inline w-3.5 h-3.5 opacity-90 shrink-0" />}
            </button>

            <button
              type="button"
              onClick={() => setFilterStatus('unpublished')}
              className={`flex-1 md:flex-initial h-9 justify-center px-2.5 sm:px-3.5 rounded-xl text-[11px] sm:text-xs flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                filterStatus === 'unpublished' ? activeTabBtnClass : inactiveTabBtnClass
              }`}
            >
              <Lock className="w-3.5 h-3.5 stroke-[2.3] shrink-0" />
              <span className="truncate">Lien privé</span>
              {filterStatus === 'unpublished' && <ChevronRight className="hidden sm:inline w-3.5 h-3.5 opacity-90 shrink-0" />}
            </button>

            <button
              type="button"
              onClick={() => setFilterStatus('published')}
              className={`flex-1 md:flex-initial h-9 justify-center px-2.5 sm:px-3.5 rounded-xl text-[11px] sm:text-xs flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                filterStatus === 'published' ? activeTabBtnClass : inactiveTabBtnClass
              }`}
            >
              <Globe className="w-3.5 h-3.5 stroke-[2.3] shrink-0" />
              <span className="truncate sm:hidden">Publics</span>
              <span className="hidden sm:inline">Lien rendu public</span>
              {filterStatus === 'published' && <ChevronRight className="hidden sm:inline w-3.5 h-3.5 opacity-90 shrink-0" />}
            </button>
          </div>
        </div>
      </div>

      {/* Content Area */}
      <div className="pt-2 max-w-7xl mx-auto w-full">
        <CloudTopLoaderBar active={Boolean(effectiveLoading && sortedFolders.length > 0)} colorClass="bg-orange-500" />
        {effectiveLoading && sortedFolders.length === 0 ? (
          <SkeletonCardGrid
            count={8}
            aspect="card"
            gridClassName="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2 sm:gap-3.5 w-full"
          />
        ) : sortedFolders.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-center space-y-4">
            <div className="w-14 h-14 bg-white/90 dark:bg-slate-800/90 backdrop-blur-md rounded-2xl shadow-lg flex items-center justify-center text-[#EF4B34] dark:text-orange-400">
              <Share2 className="w-7 h-7 stroke-[1.8]" />
            </div>
            <h2 className="text-xl font-extrabold text-slate-900 dark:text-white drop-shadow-xs">Aucun lien partagé</h2>
            <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md bg-white/75 dark:bg-slate-900/60 backdrop-blur-sm px-4 py-2 rounded-xl">
              Vous n'avez pas encore créé de liens partagés. Importez des fichiers pour commencer.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2 sm:gap-3.5 w-full">
            {sortedFolders.map((folder) => (
              <FolderCard
                key={folder.id}
                folder={folder}
                onSelect={onSelectFolder}
                onOpenQR={onOpenQR}
                onDelete={handleDeleteItem}
                isPublicView={false}
                onUpdateFolder={(updated) => {
                  // FolderCard a déjà persisté toggleSharePublic en D1 — mettre à jour le state local et invalider le cache sans double PUT
                  if (setFolders) {
                    setFolders((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
                  }
                  invalidateCloudQueries.shares();
                }}
              />
            ))}
          </div>
        )}
      </div>

      {/* Delete All Confirmation Modal (modernisé) */}
      {showDeleteAllModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-white dark:bg-[#11192c] border border-slate-200 dark:border-white/10 rounded-3xl max-w-md w-full p-6 shadow-[0_24px_60px_-15px_rgba(15,23,42,0.45)] space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 rounded-2xl flex items-center justify-center text-rose-600 dark:text-rose-400 shadow-sm">
                <Trash2 className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">Supprimer tous les liens</h3>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Attention ! Voulez-vous vraiment supprimer tous les liens ? Tous les liens (y compris ceux rendus publics) seront définitivement supprimés.
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowDeleteAllModal(false)}
                className="px-4 py-2 bg-white dark:bg-[#1a253d] hover:bg-slate-50 dark:hover:bg-[#233252] text-slate-700 dark:text-slate-200 font-bold text-xs rounded-xl border border-slate-200 dark:border-white/10 shadow-sm transition-all cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={() => {
                  activeFolders.forEach((f) => {
                    handleDeleteItem(f.id);
                  });
                  setShowDeleteAllModal(false);
                }}
                className="px-4 py-2 bg-gradient-to-r from-[#FF5A4E] to-[#DC2626] hover:from-[#EF4444] hover:to-[#B91C1C] text-white font-extrabold text-xs rounded-xl shadow-[0_8px_18px_-4px_rgba(220,38,38,0.45)] transition-all cursor-pointer"
              >
                Supprimer tout
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
