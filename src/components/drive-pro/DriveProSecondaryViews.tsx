import React, { useEffect, useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  Download,
  Eye,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Link2,
  Loader2,
  Lock,
  Settings,
  Share2,
  Shield,
  Star,
  Trash2,
  UploadCloud,
  Users,
} from 'lucide-react';
import { DriveProAPI } from '../../services/driveProApi';
import { DriveProFileIcon, DriveProFolderIcon } from './DriveProFileIcons';
import {
  DriveProActivity,
  DriveProBootstrapData,
  DriveProFile,
  DriveProLinkShare,
  DriveProPreferences,
  DriveProUserShare,
  formatDriveBytes,
  formatDriveDate,
  formatDriveDateTime,
} from './types';

function formatActionLabel(action: string, lang: 'fr' | 'en'): string {
  const mapFr: Record<string, string> = {
    upload: 'Fichier importé',
    upload_version: 'Nouvelle version importée',
    create_folder: 'Dossier créé',
    download: 'Fichier téléchargé',
    preview: 'Fichier consulté',
    rename: 'Élément renommé',
    move: 'Élément déplacé',
    copy: 'Fichier dupliqué',
    share_user: 'Partagé avec un utilisateur',
    update_permission: 'Permission modifiée',
    share_link: 'Lien sécurisé créé',
    revoke_share: 'Partage révoqué',
    revoke_link: 'Lien révoqué',
    trash: 'Déplacé dans la corbeille',
    restore: 'Restauré depuis la corbeille',
    restore_version: 'Version restaurée',
    delete_permanent: 'Supprimé définitivement',
    empty_trash: 'Corbeille vidée',
  };
  const mapEn: Record<string, string> = {
    upload: 'Uploaded file',
    upload_version: 'Uploaded new version',
    create_folder: 'Created folder',
    download: 'Downloaded file',
    preview: 'Viewed file',
    rename: 'Renamed item',
    move: 'Moved item',
    copy: 'Duplicated file',
    share_user: 'Shared with user',
    update_permission: 'Permission updated',
    share_link: 'Created share link',
    revoke_share: 'Revoked share',
    revoke_link: 'Revoked link',
    trash: 'Moved to trash',
    restore: 'Restored from trash',
    restore_version: 'Restored version',
    delete_permanent: 'Permanently deleted',
    empty_trash: 'Emptied trash',
  };
  return (lang === 'fr' ? mapFr[action] : mapEn[action]) || action;
}

// ============================================================================
// 1. DASHBOARD SYNTHÉTIQUE
// ============================================================================

export const DriveProDashboardView: React.FC<{
  bootstrap: DriveProBootstrapData | null;
  onUpload: () => void;
  onNewFolder: () => void;
  onOpenFiles: () => void;
  onOpenShares: () => void;
  onOpenRecent: () => void;
  onOpenUpgrade: () => void;
  onPreviewRecentFile: (file: DriveProFile) => void;
  lang: 'fr' | 'en';
}> = ({
  bootstrap,
  onUpload,
  onNewFolder,
  onOpenFiles,
  onOpenShares,
  onOpenRecent,
  onOpenUpgrade,
  onPreviewRecentFile,
  lang,
}) => {
  if (!bootstrap) return null;
  const { storage, stats, recentFiles, recentActivities } = bootstrap;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold text-[#F3F6FB]">{lang === 'fr' ? 'Tableau de bord' : 'Dashboard'}</h1>
          <p className="text-[12.5px] text-[#7C8BA3] mt-0.5">
            {lang === 'fr'
              ? 'Vue synthétique de votre Espace Cloud Pro relié à votre compte StudyCloud'
              : 'Overview of your StudyCloud Drive workspace'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onUpload}
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-gradient-to-r from-[#F97316] to-[#EA580C] hover:from-[#FB923C] hover:to-[#F97316] text-white text-[12.5px] font-semibold shadow-md shadow-orange-500/20 transition-all cursor-pointer"
          >
            <UploadCloud className="w-4 h-4" />
            <span>{lang === 'fr' ? 'Ajouter des fichiers' : 'Add Files'}</span>
          </button>
          <button
            type="button"
            onClick={onNewFolder}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-[#151D2C] hover:bg-[#1F2A40] border border-white/[0.08] text-[#F3F6FB] text-[12.5px] font-medium cursor-pointer"
          >
            <FolderPlus className="w-3.5 h-3.5 text-[#F4B94F]" />
            <span>{lang === 'fr' ? 'Nouveau dossier' : 'New Folder'}</span>
          </button>
        </div>
      </div>

      {/* Cartes KPI compactes */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-[#151D2C] border border-white/[0.08] p-4">
          <div className="flex items-center justify-between text-[#7C8BA3] text-[12px]">
            <span>{lang === 'fr' ? 'Stockage utilisé' : 'Storage used'}</span>
            <HardDrive className="w-4 h-4 text-orange-400" />
          </div>
          <div className="text-[20px] font-semibold text-[#F3F6FB] mt-2">{storage.percentUsed}%</div>
          <div className="h-1.5 w-full rounded-full bg-[#0B0F17] overflow-hidden mt-2">
            <div className="h-full bg-[#F97316]" style={{ width: `${Math.min(100, storage.percentUsed)}%` }} />
          </div>
          <div className="flex items-center justify-between text-[11px] text-[#7C8BA3] mt-2">
            <span>{formatDriveBytes(storage.totalUsedBytes)} / {formatDriveBytes(storage.totalAllowedBytes)}</span>
            <button type="button" onClick={onOpenUpgrade} className="text-orange-400 hover:underline cursor-pointer">
              {lang === 'fr' ? 'Augmenter' : 'Upgrade'}
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenFiles}
          className="text-left rounded-2xl bg-[#151D2C] hover:bg-[#1D273B] border border-white/[0.08] p-4 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-[#7C8BA3] text-[12px]">
            <span>{lang === 'fr' ? 'Fichiers & Dossiers' : 'Files & Folders'}</span>
            <FolderOpen className="w-4 h-4 text-[#F4B94F]" />
          </div>
          <div className="text-[20px] font-semibold text-[#F3F6FB] mt-2">{stats.activeFiles}</div>
          <div className="text-[11.5px] text-[#9CA9BE] mt-1">
            {stats.activeFolders} {lang === 'fr' ? 'dossier(s) actif(s)' : 'active folder(s)'}
          </div>
        </button>

        <button
          type="button"
          onClick={onOpenShares}
          className="text-left rounded-2xl bg-[#151D2C] hover:bg-[#1D273B] border border-white/[0.08] p-4 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-[#7C8BA3] text-[12px]">
            <span>{lang === 'fr' ? 'Partages actifs' : 'Active shares'}</span>
            <Share2 className="w-4 h-4 text-[#18C76A]" />
          </div>
          <div className="text-[20px] font-semibold text-[#F3F6FB] mt-2">{stats.sharedByMeCount}</div>
          <div className="text-[11.5px] text-[#9CA9BE] mt-1">
            {stats.sharedWithMeCount} {lang === 'fr' ? 'partagé(s) avec moi' : 'shared with me'}
          </div>
        </button>

        <div className="rounded-2xl bg-[#151D2C] border border-white/[0.08] p-4">
          <div className="flex items-center justify-between text-[#7C8BA3] text-[12px]">
            <span>{lang === 'fr' ? 'Favoris & Corbeille' : 'Favorites & Trash'}</span>
            <Star className="w-4 h-4 text-[#F4B94F]" />
          </div>
          <div className="text-[20px] font-semibold text-[#F3F6FB] mt-2">{stats.favoritesCount}</div>
          <div className="text-[11.5px] text-[#9CA9BE] mt-1">
            {stats.trashedItems} {lang === 'fr' ? 'élément(s) en corbeille' : 'item(s) in trash'}
          </div>
        </div>
      </div>

      {/* Deux colonnes : Fichiers récents & Activité récente */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-2xl bg-[#121826] border border-white/[0.08] p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[14px] font-semibold text-[#F3F6FB]">
              {lang === 'fr' ? 'Fichiers récents' : 'Recent files'}
            </h2>
            <button type="button" onClick={onOpenFiles} className="text-[12px] text-orange-400 hover:underline cursor-pointer">
              {lang === 'fr' ? 'Tout voir' : 'View all'}
            </button>
          </div>
          {recentFiles.length === 0 ? (
            <p className="text-[12.5px] text-[#7C8BA3] py-6 text-center">
              {lang === 'fr' ? 'Aucun fichier encore enregistré.' : 'No files uploaded yet.'}
            </p>
          ) : (
            <div className="divide-y divide-white/[0.06]/60">
              {recentFiles.map((rf) => (
                <button
                  key={rf.id}
                  type="button"
                  onClick={() =>
                    onPreviewRecentFile({
                      ...rf,
                      isFavorite: false,
                      ownerId: bootstrap.user.id,
                      ownerName: bootstrap.user.name,
                      role: 'owner',
                      deletedAt: null,
                    })
                  }
                  className="w-full py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[#151D2C] px-2 -mx-2 rounded transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <DriveProFileIcon extension={rf.extension} mimeType={rf.mimeType} size={24} className="shrink-0" />
                    <span className="text-[13px] text-[#F3F6FB] truncate">{rf.name}</span>
                  </div>
                  <div className="text-[11px] text-[#7C8BA3] shrink-0">
                    {formatDriveBytes(rf.sizeBytes)} · {formatDriveDate(rf.updatedAt)}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl bg-[#121826] border border-white/[0.08] p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[14px] font-semibold text-[#F3F6FB]">
              {lang === 'fr' ? 'Activité récente' : 'Recent activity'}
            </h2>
            <button type="button" onClick={onOpenRecent} className="text-[12px] text-orange-400 hover:underline cursor-pointer">
              {lang === 'fr' ? 'Journal complet' : 'Full log'}
            </button>
          </div>
          {recentActivities.length === 0 ? (
            <p className="text-[12.5px] text-[#7C8BA3] py-6 text-center">
              {lang === 'fr' ? 'Aucune activité enregistrée.' : 'No recent activity.'}
            </p>
          ) : (
            <div className="divide-y divide-white/[0.06]/60">
              {recentActivities.slice(0, 8).map((act) => (
                <div key={act.id} className="py-2.5 flex items-center justify-between gap-3 text-[12.5px]">
                  <div className="min-w-0">
                    <span className="text-[#F3F6FB] font-medium">{formatActionLabel(act.action, lang)}</span>
                    <div className="text-[11.5px] text-[#9CA9BE] truncate">{act.resourceName}</div>
                  </div>
                  <span className="text-[11px] text-[#7C8BA3] shrink-0">{formatDriveDateTime(act.createdAt)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 2. RECENT / ACTIVITÉ FILTRABLE
// ============================================================================

export const DriveProRecentActivityView: React.FC<{ lang: 'fr' | 'en' }> = ({ lang }) => {
  const [period, setPeriod] = useState<'all' | 'today' | '7d' | '30d'>('all');
  const [actionFilter, setActionFilter] = useState('all');
  const [activities, setActivities] = useState<DriveProActivity[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    DriveProAPI.listActivities({ period, action: actionFilter, limit: 80 })
      .then((res) => setActivities(res.activities || []))
      .catch(() => setActivities([]))
      .finally(() => setLoading(false));
  }, [period, actionFilter]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold text-[#F3F6FB]">
            {lang === 'fr' ? 'Activité & Récents' : 'Recent Activity'}
          </h1>
          <p className="text-[12.5px] text-[#7C8BA3] mt-0.5">
            {lang === 'fr'
              ? 'Historique chronologique des imports, consultations, téléchargements et partages'
              : 'Chronological log of uploads, views, downloads and shares'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={period}
            onChange={(e) => setPeriod(e.target.value as any)}
            className="h-9 px-3 rounded-xl bg-[#0F1420] border border-white/[0.08] text-[12.5px] text-[#F3F6FB] outline-none"
          >
            <option value="all">{lang === 'fr' ? 'Toute période' : 'All time'}</option>
            <option value="today">{lang === 'fr' ? 'Aujourd’hui' : 'Today'}</option>
            <option value="7d">{lang === 'fr' ? '7 derniers jours' : 'Last 7 days'}</option>
            <option value="30d">{lang === 'fr' ? '30 derniers jours' : 'Last 30 days'}</option>
          </select>
          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="h-9 px-3 rounded-xl bg-[#0F1420] border border-white/[0.08] text-[12.5px] text-[#F3F6FB] outline-none"
          >
            <option value="all">{lang === 'fr' ? 'Tous les événements' : 'All events'}</option>
            <option value="upload">{lang === 'fr' ? 'Imports' : 'Uploads'}</option>
            <option value="download">{lang === 'fr' ? 'Téléchargements' : 'Downloads'}</option>
            <option value="preview">{lang === 'fr' ? 'Consultations' : 'Views'}</option>
            <option value="share">{lang === 'fr' ? 'Partages' : 'Shares'}</option>
            <option value="trash">{lang === 'fr' ? 'Suppressions' : 'Deletions'}</option>
            <option value="restore">{lang === 'fr' ? 'Restaurations' : 'Restores'}</option>
          </select>
        </div>
      </div>

      <div className="rounded-2xl bg-[#121826] border border-white/[0.08] overflow-hidden">
        {loading ? (
          <div className="py-12 flex justify-center">
            <Loader2 className="w-6 h-6 animate-spin text-orange-400" />
          </div>
        ) : activities.length === 0 ? (
          <div className="py-12 text-center text-[13px] text-[#7C8BA3]">
            {lang === 'fr' ? 'Aucun événement trouvé pour ces filtres.' : 'No events found.'}
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06]/60">
            {activities.map((a) => (
              <div key={a.id} className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#151D2C]">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-[#0F1420] border border-white/[0.08] flex items-center justify-center shrink-0">
                    <Clock className="w-4 h-4 text-orange-400" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[13px] text-[#F3F6FB]">
                      <span className="font-medium">{formatActionLabel(a.action, lang)}</span>
                      <span className="text-[#7C8BA3]"> · </span>
                      <span className="text-[#CBD5E1]">{a.resourceName}</span>
                    </div>
                    <div className="text-[11.5px] text-[#7C8BA3]">
                      {a.actorName || 'Utilisateur'} · {a.resourceType === 'folder' ? 'Dossier' : 'Fichier'}
                    </div>
                  </div>
                </div>
                <span className="text-[11.5px] text-[#7C8BA3] shrink-0">{formatDriveDateTime(a.createdAt)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

// ============================================================================
// 3. PARTAGÉS AVEC MOI & PARTAGÉS PAR MOI
// ============================================================================

export const DriveProSharesView: React.FC<{
  mode: 'shared_with_me' | 'shared_by_me';
  onOpenSharedFolder: (folderId: string) => void;
  onPreviewSharedFile: (file: DriveProFile) => void;
  onDownloadSharedFile: (file: DriveProFile) => void;
  onSharesChanged: () => void;
  lang: 'fr' | 'en';
}> = ({ mode, onOpenSharedFolder, onPreviewSharedFile, onDownloadSharedFile, onSharesChanged, lang }) => {
  const [loading, setLoading] = useState(true);
  const [withMe, setWithMe] = useState<DriveProUserShare[]>([]);
  const [byMeUsers, setByMeUsers] = useState<DriveProUserShare[]>([]);
  const [byMeLinks, setByMeLinks] = useState<DriveProLinkShare[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await DriveProAPI.listShares();
      setWithMe(res.sharedWithMe || []);
      setByMeUsers(res.sharedByMeUsers || []);
      setByMeLinks(res.sharedByMeLinks || []);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [mode]);

  if (loading) {
    return (
      <div className="py-16 flex justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-orange-400" />
      </div>
    );
  }

  if (mode === 'shared_with_me') {
    return (
      <div className="space-y-5">
        <div>
          <h1 className="text-[22px] font-semibold text-[#F3F6FB]">
            {lang === 'fr' ? 'Partagés avec moi' : 'Shared with me'} ({withMe.length})
          </h1>
          <p className="text-[12.5px] text-[#7C8BA3] mt-0.5">
            {lang === 'fr'
              ? 'Fichiers et dossiers partagés par d’autres membres StudyCloud'
              : 'Files and folders shared with you by other StudyCloud users'}
          </p>
        </div>

        {withMe.length === 0 ? (
          <div className="py-14 rounded-2xl bg-[#121826] border border-white/[0.08] text-center">
            <Users className="w-8 h-8 text-[#7C8BA3] mx-auto mb-2.5" />
            <p className="text-[13.5px] text-[#CBD5E1]">Aucun élément partagé avec vous pour l’instant.</p>
          </div>
        ) : (
          <div className="rounded-2xl bg-[#121826] border border-white/[0.08] overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[580px] text-[13px]">
              <thead>
                <tr className="bg-[#0F1420] border-b border-white/[0.08] text-[11.5px] text-[#7C8BA3] uppercase">
                  <th className="py-2.5 px-4">Élément</th>
                  <th className="py-2.5 px-3">Propriétaire</th>
                  <th className="py-2.5 px-3">Accès</th>
                  <th className="py-2.5 px-3">Expiration</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]/60">
                {withMe.map((item) => {
                  const fileObj: DriveProFile = {
                    id: item.resourceId,
                    folderId: null,
                    name: item.name,
                    extension: item.extension || '',
                    mimeType: item.mimeType || 'application/octet-stream',
                    categoryTag: 'general',
                    sizeBytes: item.sizeBytes || 0,
                    versionNumber: 1,
                    isFavorite: false,
                    ownerId: item.ownerId || '',
                    ownerName: item.ownerName || 'Propriétaire',
                    role: item.permission,
                    createdAt: item.createdAt,
                    updatedAt: item.createdAt,
                    deletedAt: null,
                  };
                  return (
                    <tr key={item.id} className="hover:bg-[#151D2C]">
                      <td className="py-2.5 px-4">
                        <div className="flex items-center gap-2.5">
                          {item.resourceType === 'folder' ? (
                            <DriveProFolderIcon size={22} />
                          ) : (
                            <DriveProFileIcon extension={item.extension} mimeType={item.mimeType} size={24} />
                          )}
                          <span className="font-medium text-[#F3F6FB]">{item.name}</span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-[12px] text-[#9CA9BE]">{item.ownerName}</td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-[11px] font-medium ${
                            item.permission === 'editor'
                              ? 'bg-[#18C76A]/15 text-[#18C76A]'
                              : 'bg-[#29B8D7]/15 text-orange-400'
                          }`}
                        >
                          {item.permission === 'editor' ? 'Éditeur' : 'Lecteur'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-[12px] text-[#7C8BA3]">
                        {item.expiresAt ? formatDriveDate(item.expiresAt) : 'Illimité'}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        {item.resourceType === 'folder' ? (
                          <button
                            type="button"
                            onClick={() => onOpenSharedFolder(item.resourceId)}
                            className="inline-flex items-center gap-1 h-7 px-2.5 rounded bg-[#F97316] hover:bg-[#FB923C] text-white text-[11.5px] cursor-pointer"
                          >
                            <FolderOpen className="w-3.5 h-3.5" /> Ouvrir
                          </button>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onPreviewSharedFile(fileObj)}
                              className="p-1.5 rounded bg-[#151D2C] hover:bg-[#232F46] text-[#F3F6FB] cursor-pointer"
                              title="Aperçu"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDownloadSharedFile(fileObj)}
                              className="p-1.5 rounded bg-[#151D2C] hover:bg-[#232F46] text-orange-400 cursor-pointer"
                              title="Télécharger"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[22px] font-semibold text-[#F3F6FB]">
          {lang === 'fr' ? 'Partagés par moi' : 'Shared by me'} ({byMeUsers.length + byMeLinks.length})
        </h1>
        <p className="text-[12.5px] text-[#7C8BA3] mt-0.5">
          {lang === 'fr'
            ? 'Gérez les destinataires, modifiez les rôles ou révoquez vos liens actifs en un clic'
            : 'Manage recipients, update permissions or revoke active share links'}
        </p>
      </div>

      {/* Partages utilisateurs */}
      <section className="rounded-2xl bg-[#121826] border border-white/[0.08] overflow-hidden">
        <div className="px-4 py-3 bg-[#0F1420] border-b border-white/[0.08] flex items-center gap-2 text-[13px] font-semibold text-[#F3F6FB]">
          <Users className="w-4 h-4 text-orange-400" />
          <span>Accès accordés à des utilisateurs ({byMeUsers.length})</span>
        </div>
        {byMeUsers.length === 0 ? (
          <p className="p-6 text-[12.5px] text-[#7C8BA3] text-center">Aucun partage utilisateur actif.</p>
        ) : (
          <div className="divide-y divide-white/[0.06]/60">
            {byMeUsers.map((sh) => (
              <div key={sh.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  {sh.resourceType === 'folder' ? (
                    <DriveProFolderIcon size={22} />
                  ) : (
                    <DriveProFileIcon extension={sh.extension} size={24} />
                  )}
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-[#F3F6FB] truncate">{sh.name}</div>
                    <div className="text-[11.5px] text-[#7C8BA3] truncate">
                      Partagé avec {sh.recipientName || sh.recipientEmail} ({sh.recipientEmail})
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <select
                    value={sh.permission}
                    onChange={async (e) => {
                      await DriveProAPI.updateUserShare(sh.id, { permission: e.target.value as 'viewer' | 'editor' });
                      await load();
                      onSharesChanged();
                    }}
                    className="h-8 px-2 rounded bg-[#0B0F17] border border-white/[0.08] text-[12px] text-[#F3F6FB]"
                  >
                    <option value="viewer">Lecteur</option>
                    <option value="editor">Éditeur</option>
                  </select>
                  <button
                    type="button"
                    onClick={async () => {
                      await DriveProAPI.revokeUserShare(sh.id);
                      await load();
                      onSharesChanged();
                    }}
                    className="h-8 px-2.5 rounded bg-[#E85E55]/15 hover:bg-[#E85E55]/25 text-[#FCA5A5] text-[12px] cursor-pointer"
                  >
                    Révoquer
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Liens de partage actifs */}
      <section className="rounded-2xl bg-[#121826] border border-white/[0.08] overflow-hidden">
        <div className="px-4 py-3 bg-[#0F1420] border-b border-white/[0.08] flex items-center gap-2 text-[13px] font-semibold text-[#F3F6FB]">
          <Link2 className="w-4 h-4 text-[#18C76A]" />
          <span>Liens sécurisés actifs ({byMeLinks.length})</span>
        </div>
        {byMeLinks.length === 0 ? (
          <p className="p-6 text-[12.5px] text-[#7C8BA3] text-center">Aucun lien public actif.</p>
        ) : (
          <div className="divide-y divide-white/[0.06]/60">
            {byMeLinks.map((lnk) => (
              <div key={lnk.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[13px] font-medium text-[#F3F6FB] truncate">{lnk.name}</span>
                    {lnk.hasPassword && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#F4B94F]/15 text-[#F4B94F] text-[10.5px]">
                        <Lock className="w-3 h-3" /> Mot de passe
                      </span>
                    )}
                  </div>
                  <div className="text-[11.5px] text-orange-400 truncate mt-0.5">{lnk.url}</div>
                  <div className="text-[11px] text-[#7C8BA3] mt-0.5">
                    {lnk.downloadCount} accès · {lnk.expiresAt ? `Expire le ${formatDriveDate(lnk.expiresAt)}` : 'Sans expiration'}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard.writeText(lnk.url).catch(() => {});
                      setCopiedId(lnk.id);
                      setTimeout(() => setCopiedId(null), 2000);
                    }}
                    className="inline-flex items-center gap-1 h-8 px-2.5 rounded bg-[#151D2C] border border-white/[0.08] text-[12px] text-[#F3F6FB] cursor-pointer"
                  >
                    {copiedId === lnk.id ? <Check className="w-3.5 h-3.5 text-[#18C76A]" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedId === lnk.id ? 'Copié' : 'Copier'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await DriveProAPI.revokeShareLink(lnk.id);
                      await load();
                      onSharesChanged();
                    }}
                    className="inline-flex items-center gap-1 h-8 px-2.5 rounded bg-[#E85E55]/15 hover:bg-[#E85E55]/25 text-[#FCA5A5] text-[12px] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Révoquer</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

// ============================================================================
// 4. PARAMÈTRES (Profil, Sécurité, Préférences d'affichage, Stockage/Abonnement)
// ============================================================================

export const DriveProSettingsView: React.FC<{
  bootstrap: DriveProBootstrapData | null;
  preferences: DriveProPreferences;
  onUpdatePreferences: (patch: Partial<DriveProPreferences>) => Promise<void>;
  onOpenUpgrade: () => void;
}> = ({ bootstrap, preferences, onUpdatePreferences, onOpenUpgrade }) => {
  const [saving, setSaving] = useState(false);

  if (!bootstrap) return null;

  const savePref = async (patch: Partial<DriveProPreferences>) => {
    setSaving(true);
    try {
      await onUpdatePreferences(patch);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-[22px] font-semibold text-[#F3F6FB]">
          {preferences.language === 'fr' ? 'Paramètres' : 'Settings'}
        </h1>
        <p className="text-[12.5px] text-[#7C8BA3] mt-0.5">
          Préférences d’affichage, sécurité du compte et quota de stockage StudyCloud
        </p>
      </div>

      {/* Profil */}
      <section className="rounded-2xl bg-[#121826] border border-white/[0.08] p-5 space-y-3">
        <div className="flex items-center gap-2 text-[14px] font-semibold text-[#F3F6FB]">
          <Settings className="w-4 h-4 text-orange-400" />
          <span>Compte connecté StudyCloud</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[13px] pt-1">
          <div className="p-3 rounded bg-[#0B0F17] border border-white/[0.08]">
            <div className="text-[11px] text-[#7C8BA3] uppercase">Nom</div>
            <div className="text-[#F3F6FB] font-medium mt-0.5">{bootstrap.user.name}</div>
          </div>
          <div className="p-3 rounded bg-[#0B0F17] border border-white/[0.08]">
            <div className="text-[11px] text-[#7C8BA3] uppercase">Adresse e-mail</div>
            <div className="text-[#F3F6FB] font-medium mt-0.5">{bootstrap.user.email || '—'}</div>
          </div>
          <div className="p-3 rounded bg-[#0B0F17] border border-white/[0.08] sm:col-span-2">
            <div className="text-[11px] text-[#7C8BA3] uppercase">Identifiant utilisateur (isolation multi-tenant D1/R2)</div>
            <div className="text-[#9CA9BE] font-mono text-[12px] mt-0.5">{bootstrap.user.id}</div>
          </div>
        </div>
      </section>

      {/* Préférences d'affichage */}
      <section className="rounded-2xl bg-[#121826] border border-white/[0.08] p-5 space-y-4">
        <div className="flex items-center justify-between">
          <span className="text-[14px] font-semibold text-[#F3F6FB]">Préférences d’interface</span>
          {saving && <Loader2 className="w-4 h-4 animate-spin text-orange-400" />}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-[13px]">
          <div>
            <label className="block text-[12px] text-[#9CA9BE] mb-1.5">Affichage par défaut</label>
            <select
              value={preferences.viewMode}
              onChange={(e) => savePref({ viewMode: e.target.value as 'grid' | 'list' })}
              className="w-full h-9 px-3 rounded-xl bg-[#0B0F17] border border-white/[0.08] text-[#F3F6FB]"
            >
              <option value="grid">Grille de cartes</option>
              <option value="list">Liste détaillée (tableau)</option>
            </select>
          </div>
          <div>
            <label className="block text-[12px] text-[#9CA9BE] mb-1.5">Langue d’interface</label>
            <select
              value={preferences.language}
              onChange={(e) => savePref({ language: e.target.value as 'fr' | 'en' })}
              className="w-full h-9 px-3 rounded-xl bg-[#0B0F17] border border-white/[0.08] text-[#F3F6FB]"
            >
              <option value="fr">Français</option>
              <option value="en">English</option>
            </select>
          </div>
        </div>
      </section>

      {/* Stockage & Abonnement */}
      <section className="rounded-2xl bg-[#121826] border border-white/[0.08] p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[14px] font-semibold text-[#F3F6FB]">
            <HardDrive className="w-4 h-4 text-[#F4B94F]" />
            <span>Stockage & Abonnement StudyCloud</span>
          </div>
          <button
            type="button"
            onClick={onOpenUpgrade}
            className="h-8 px-3.5 rounded-xl bg-gradient-to-r from-[#F97316] to-[#EA580C] hover:from-[#FB923C] hover:to-[#F97316] text-white text-[12px] font-semibold cursor-pointer"
          >
            Gérer mon forfait Stockage
          </button>
        </div>
        <div className="h-2 w-full rounded-full bg-[#0B0F17] overflow-hidden">
          <div
            className="h-full bg-[#F97316]"
            style={{ width: `${Math.min(100, bootstrap.storage.percentUsed)}%` }}
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#9CA9BE]">
          <span>
            Utilisé : <strong className="text-[#F3F6FB]">{formatDriveBytes(bootstrap.storage.totalUsedBytes)}</strong> /{' '}
            {formatDriveBytes(bootstrap.storage.totalAllowedBytes)} ({bootstrap.storage.percentUsed}%)
          </span>
          <span>
            Dont Espace Cloud Pro : {formatDriveBytes(bootstrap.storage.driveProBytes)} ({bootstrap.storage.driveProFilesCount} fichiers)
          </span>
        </div>
      </section>

      {/* Sécurité */}
      <section className="rounded-2xl bg-[#121826] border border-white/[0.08] p-5 space-y-2">
        <div className="flex items-center gap-2 text-[14px] font-semibold text-[#F3F6FB]">
          <Shield className="w-4 h-4 text-[#18C76A]" />
          <span>Sécurité & Confidentialité</span>
        </div>
        <ul className="text-[12.5px] text-[#9CA9BE] space-y-1.5 list-disc pl-5 pt-1">
          <li>Stockage objet privé Cloudflare R2 avec URLs signées HMAC-SHA256 à courte durée (15 minutes).</li>
          <li>Isolation stricte par identifiant utilisateur vérifié par session StudyCloud.</li>
          <li>Vérification côté serveur des droits de lecture/écriture sur chaque fichier, dossier et partage.</li>
          <li>Corbeille logique avant purge définitive et empreinte SHA-256 calculée à chaque import.</li>
        </ul>
      </section>
    </div>
  );
};
