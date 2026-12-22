import React, { useEffect, useState } from 'react';
import {
  Bell,
  BellOff,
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
  Upload,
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
  DriveProSortBy,
  DriveProUserShare,
  formatDriveActionLabel,
  formatDriveBytes,
  formatDriveDate,
  formatDriveDateTime,
} from './types';

// ============================================================================
// 1. DASHBOARD SYNTHÉTIQUE
// ============================================================================

export const DriveProDashboardView: React.FC<{
  bootstrap: DriveProBootstrapData | null;
  onUpload: () => void;
  onNewFolder: () => void;
  onOpenFiles: () => void;
  onOpenShares: () => void;
  onOpenFavorites: () => void;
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
  onOpenFavorites,
  onOpenRecent,
  onOpenUpgrade,
  onPreviewRecentFile,
}) => {
  if (!bootstrap) return null;
  const { storage, stats, recentFiles, recentActivities } = bootstrap;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold text-[#E7EDF2]">Tableau de bord</h1>
          <p className="text-[12.5px] text-[#7E94A6] mt-0.5">
            Vue synthétique de votre Espace Cloud Pro relié à votre compte StudyCloud
          </p>
        </div>
        <div className="flex lg:hidden items-center gap-2">
          <button
            type="button"
            onClick={onUpload}
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded-md bg-[#D96B27] hover:bg-[#E37835] text-white text-[12.5px] font-medium cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Importer</span>
          </button>
          <button
            type="button"
            onClick={onNewFolder}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-md bg-[#1F2C39] hover:bg-[#2A3B49] border border-[#293746] text-[#E7EDF2] text-[12.5px] font-medium cursor-pointer"
          >
            <FolderPlus className="w-3.5 h-3.5 text-[#F4B94F]" />
            <span>Dossier</span>
          </button>
        </div>
      </div>

      {/* Cartes KPI compactes */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-lg bg-[#1F2C39] border border-[#293746] p-3.5 sm:p-4 min-w-0">
          <div className="flex items-center justify-between gap-1 text-[#7E94A6] text-[11.5px] sm:text-[12px]">
            <span className="truncate">Stockage utilisé</span>
            <HardDrive className="w-4 h-4 text-[#29B8D7] shrink-0" />
          </div>
          <div className="text-[18px] sm:text-[20px] font-semibold text-[#E7EDF2] mt-1.5 sm:mt-2">{storage.percentUsed}%</div>
          <div className="h-1.5 w-full rounded-full bg-[#141E27] overflow-hidden mt-2">
            <div className="h-full bg-[#E37835]" style={{ width: `${Math.min(100, storage.percentUsed)}%` }} />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-1 text-[10.5px] sm:text-[11px] text-[#7E94A6] mt-2">
            <span className="truncate">{formatDriveBytes(storage.totalUsedBytes)} / {formatDriveBytes(storage.totalAllowedBytes)}</span>
            <button type="button" onClick={onOpenUpgrade} className="text-[#29B8D7] hover:underline cursor-pointer shrink-0">
              Augmenter
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenFiles}
          className="text-left rounded-lg bg-[#1F2C39] hover:bg-[#263744] border border-[#293746] p-3.5 sm:p-4 transition-colors cursor-pointer min-w-0"
        >
          <div className="flex items-center justify-between gap-1 text-[#7E94A6] text-[11.5px] sm:text-[12px]">
            <span className="truncate">Fichiers & Dossiers</span>
            <FolderOpen className="w-4 h-4 text-[#F4B94F] shrink-0" />
          </div>
          <div className="text-[18px] sm:text-[20px] font-semibold text-[#E7EDF2] mt-1.5 sm:mt-2">{stats.activeFiles}</div>
          <div className="text-[11px] sm:text-[11.5px] text-[#9AAAB6] mt-1 truncate">
            {stats.activeFolders} dossier(s) actif(s)
          </div>
        </button>

        <button
          type="button"
          onClick={onOpenShares}
          className="text-left rounded-lg bg-[#1F2C39] hover:bg-[#263744] border border-[#293746] p-3.5 sm:p-4 transition-colors cursor-pointer min-w-0"
        >
          <div className="flex items-center justify-between gap-1 text-[#7E94A6] text-[11.5px] sm:text-[12px]">
            <span className="truncate">Partages actifs</span>
            <Share2 className="w-4 h-4 text-[#18C76A] shrink-0" />
          </div>
          <div className="text-[18px] sm:text-[20px] font-semibold text-[#E7EDF2] mt-1.5 sm:mt-2">{stats.sharedByMeCount}</div>
          <div className="text-[11px] sm:text-[11.5px] text-[#9AAAB6] mt-1 truncate">
            {stats.sharedWithMeCount} partagé(s) avec moi
          </div>
        </button>

        <button
          type="button"
          onClick={onOpenFavorites}
          className="text-left rounded-lg bg-[#1F2C39] hover:bg-[#263744] border border-[#293746] p-3.5 sm:p-4 transition-colors cursor-pointer min-w-0"
        >
          <div className="flex items-center justify-between gap-1 text-[#7E94A6] text-[11.5px] sm:text-[12px]">
            <span className="truncate">Favoris & Corbeille</span>
            <Star className="w-4 h-4 text-[#F4B94F] shrink-0" />
          </div>
          <div className="text-[18px] sm:text-[20px] font-semibold text-[#E7EDF2] mt-1.5 sm:mt-2">{stats.favoritesCount}</div>
          <div className="text-[11px] sm:text-[11.5px] text-[#9AAAB6] mt-1 truncate">
            {stats.trashedItems} élément(s) en corbeille
          </div>
        </button>
      </div>

      {/* Deux colonnes : Fichiers récents & Activité récente */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-lg bg-[#1B2632] border border-[#293746] p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[14px] font-semibold text-[#E7EDF2]">Fichiers récents</h2>
            <button type="button" onClick={onOpenFiles} className="text-[12px] text-[#29B8D7] hover:underline cursor-pointer">
              Tout voir
            </button>
          </div>
          {recentFiles.length === 0 ? (
            <p className="text-[12.5px] text-[#7E94A6] py-6 text-center">
              Aucun fichier encore enregistré.
            </p>
          ) : (
            <div className="divide-y divide-[#293746]/60">
              {recentFiles.slice(0, 6).map((rf, idx) => (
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
                  className={`${idx >= 3 ? 'hidden md:flex' : 'flex'} w-full py-2.5 items-center justify-between gap-3 text-left hover:bg-[#1F2C39] px-2 -mx-2 rounded transition-colors cursor-pointer`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <DriveProFileIcon extension={rf.extension} mimeType={rf.mimeType} size={24} className="shrink-0" />
                    <span className="text-[13px] text-[#E7EDF2] truncate">{rf.name}</span>
                  </div>
                  <div className="text-[11px] text-[#7E94A6] shrink-0">
                    {formatDriveBytes(rf.sizeBytes)} · {formatDriveDate(rf.updatedAt)}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-lg bg-[#1B2632] border border-[#293746] p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[14px] font-semibold text-[#E7EDF2]">Activité récente</h2>
            <button type="button" onClick={onOpenRecent} className="text-[12px] text-[#29B8D7] hover:underline cursor-pointer">
              Journal complet
            </button>
          </div>
          {recentActivities.length === 0 ? (
            <p className="text-[12.5px] text-[#7E94A6] py-6 text-center">
              Aucune activité enregistrée.
            </p>
          ) : (
            <div className="divide-y divide-[#293746]/60">
              {recentActivities.slice(0, 8).map((act) => (
                <div key={act.id} className="py-2.5 flex items-center justify-between gap-3 text-[12.5px]">
                  <div className="min-w-0">
                    <span className="text-[#E7EDF2] font-medium">{formatDriveActionLabel(act.action)}</span>
                    <div className="text-[11.5px] text-[#9AAAB6] truncate">{act.resourceName}</div>
                  </div>
                  <span className="text-[11px] text-[#7E94A6] shrink-0">{formatDriveDateTime(act.createdAt)}</span>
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

export const DriveProRecentActivityView: React.FC<{
  lang: 'fr' | 'en';
  notificationsEnabled: boolean;
  onToggleNotifications: () => void;
  onClearActivities: () => void;
  refreshKey?: number;
}> = ({ notificationsEnabled, onToggleNotifications, onClearActivities, refreshKey = 0 }) => {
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
  }, [period, actionFilter, refreshKey]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold text-[#E7EDF2]">
            Activité & Récents
          </h1>
          <p className="text-[12.5px] text-[#7E94A6] mt-0.5">
            Historique chronologique relié à votre espace de stockage StudyCloud
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onToggleNotifications}
            title={notificationsEnabled ? 'Désactiver les notifications' : 'Activer les notifications'}
            className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-md border text-[12px] font-medium transition-colors cursor-pointer ${
              notificationsEnabled
                ? 'bg-[#18222D] hover:bg-[#263744] border-[#293746] text-[#E7EDF2]'
                : 'bg-[#2A1F24] hover:bg-[#3A2830] border-[#E85E55]/40 text-[#FCA5A5]'
            }`}
          >
            {notificationsEnabled ? (
              <>
                <Bell className="w-3.5 h-3.5 text-[#18C76A]" />
                <span>Notifications actives</span>
              </>
            ) : (
              <>
                <BellOff className="w-3.5 h-3.5 text-[#E85E55]" />
                <span>Notifications désactivées</span>
              </>
            )}
          </button>
          {activities.length > 0 && (
            <button
              type="button"
              onClick={onClearActivities}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md bg-[#E85E55]/15 hover:bg-[#E85E55]/25 border border-[#E85E55]/40 text-[#FCA5A5] text-[12px] font-medium transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Tout vider</span>
            </button>
          )}
          <select
            value={period}
            onChange={(e) => setPeriod(e.target.value as any)}
            className="h-9 px-3 rounded-md bg-[#18222D] border border-[#293746] text-[12.5px] text-[#E7EDF2] outline-none cursor-pointer flex-1 min-w-[130px] sm:flex-none"
          >
            <option value="all" className="bg-[#1B2632] text-[#E7EDF2]">Toute période</option>
            <option value="today" className="bg-[#1B2632] text-[#E7EDF2]">Aujourd’hui</option>
            <option value="7d" className="bg-[#1B2632] text-[#E7EDF2]">7 derniers jours</option>
            <option value="30d" className="bg-[#1B2632] text-[#E7EDF2]">30 derniers jours</option>
          </select>
          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="h-9 px-3 rounded-md bg-[#18222D] border border-[#293746] text-[12.5px] text-[#E7EDF2] outline-none cursor-pointer flex-1 min-w-[140px] sm:flex-none"
          >
            <option value="all" className="bg-[#1B2632] text-[#E7EDF2]">Tous les événements</option>
            <option value="upload" className="bg-[#1B2632] text-[#E7EDF2]">Imports & créations</option>
            <option value="download" className="bg-[#1B2632] text-[#E7EDF2]">Téléchargements & aperçus</option>
            <option value="rename" className="bg-[#1B2632] text-[#E7EDF2]">Modifications & déplacements</option>
            <option value="share" className="bg-[#1B2632] text-[#E7EDF2]">Partages & permissions</option>
            <option value="trash" className="bg-[#1B2632] text-[#E7EDF2]">Corbeille & restaurations</option>
          </select>
        </div>
      </div>

      <div className="rounded-lg bg-[#1B2632] border border-[#293746] overflow-hidden">
        {loading ? (
          <div className="py-12 flex justify-center">
            <Loader2 className="w-6 h-6 animate-spin text-[#E37835]" />
          </div>
        ) : activities.length === 0 ? (
          <div className="py-12 text-center text-[13px] text-[#7E94A6]">
            Aucun événement trouvé pour ces filtres.
          </div>
        ) : (
          <div className="divide-y divide-[#293746]/60">
            {activities.map((a) => (
              <div key={a.id} className="px-3.5 sm:px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-3 hover:bg-[#1F2C39]">
                <div className="flex items-start sm:items-center gap-3 min-w-0">
                  <div className="w-8 h-8 rounded-md bg-[#18222D] border border-[#293746] flex items-center justify-center shrink-0 mt-0.5 sm:mt-0">
                    <Clock className="w-4 h-4 text-[#29B8D7]" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] text-[#E7EDF2] break-words sm:truncate">
                      <span className="font-medium">{formatDriveActionLabel(a.action)}</span>
                      <span className="text-[#7E94A6]"> · </span>
                      <span className="text-[#C6D4DF]">{a.resourceName}</span>
                    </div>
                    <div className="text-[11.5px] text-[#7E94A6] truncate">
                      {a.actorName || 'Utilisateur'} · {a.resourceType === 'folder' ? 'Dossier' : 'Fichier'}
                    </div>
                  </div>
                </div>
                <span className="text-[11px] sm:text-[11.5px] text-[#7E94A6] shrink-0 pl-11 sm:pl-0">{formatDriveDateTime(a.createdAt)}</span>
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
  const [actionError, setActionError] = useState<string | null>(null);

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
        <Loader2 className="w-6 h-6 animate-spin text-[#E37835]" />
      </div>
    );
  }

  if (mode === 'shared_with_me') {
    return (
      <div className="space-y-5">
        <div>
          <h1 className="text-[22px] font-semibold text-[#E7EDF2]">
            {lang === 'fr' ? 'Partagés avec moi' : 'Shared with me'} ({withMe.length})
          </h1>
          <p className="text-[12.5px] text-[#7E94A6] mt-0.5">
            {lang === 'fr'
              ? 'Fichiers et dossiers partagés par d’autres membres StudyCloud'
              : 'Files and folders shared with you by other StudyCloud users'}
          </p>
        </div>

        {withMe.length === 0 ? (
          <div className="py-14 rounded-lg bg-[#1B2632] border border-[#293746] text-center">
            <Users className="w-8 h-8 text-[#7E94A6] mx-auto mb-2.5" />
            <p className="text-[13.5px] text-[#C6D4DF]">Aucun élément partagé avec vous pour l’instant.</p>
          </div>
        ) : (
          <div className="rounded-lg bg-[#1B2632] border border-[#293746] overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[580px] text-[13px]">
              <thead>
                <tr className="bg-[#18222D] border-b border-[#293746] text-[11.5px] text-[#7E94A6] uppercase">
                  <th className="py-2.5 px-4">Élément</th>
                  <th className="py-2.5 px-3">Propriétaire</th>
                  <th className="py-2.5 px-3">Accès</th>
                  <th className="py-2.5 px-3">Expiration</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#293746]/60">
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
                    <tr key={item.id} className="hover:bg-[#1F2C39]">
                      <td className="py-2.5 px-4">
                        <div className="flex items-center gap-2.5">
                          {item.resourceType === 'folder' ? (
                            <DriveProFolderIcon size={22} />
                          ) : (
                            <DriveProFileIcon extension={item.extension} mimeType={item.mimeType} size={24} />
                          )}
                          <span className="font-medium text-[#E7EDF2]">{item.name}</span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-[12px] text-[#9AAAB6]">{item.ownerName}</td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-[11px] font-medium ${
                            item.permission === 'editor'
                              ? 'bg-[#18C76A]/15 text-[#18C76A]'
                              : 'bg-[#29B8D7]/15 text-[#29B8D7]'
                          }`}
                        >
                          {item.permission === 'editor' ? 'Éditeur' : 'Lecteur'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-[12px] text-[#7E94A6]">
                        {item.expiresAt ? formatDriveDate(item.expiresAt) : 'Illimité'}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        {item.resourceType === 'folder' ? (
                          <button
                            type="button"
                            onClick={() => onOpenSharedFolder(item.resourceId)}
                            className="inline-flex items-center gap-1 h-7 px-2.5 rounded bg-[#D96B27] hover:bg-[#E37835] text-white text-[11.5px] cursor-pointer"
                          >
                            <FolderOpen className="w-3.5 h-3.5" /> Ouvrir
                          </button>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onPreviewSharedFile(fileObj)}
                              className="p-1.5 rounded bg-[#1F2C39] hover:bg-[#293746] text-[#E7EDF2] cursor-pointer"
                              title="Aperçu"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDownloadSharedFile(fileObj)}
                              className="p-1.5 rounded bg-[#1F2C39] hover:bg-[#293746] text-[#29B8D7] cursor-pointer"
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
        <h1 className="text-[22px] font-semibold text-[#E7EDF2]">
          Partagés par moi ({byMeUsers.length + byMeLinks.length})
        </h1>
        <p className="text-[12.5px] text-[#7E94A6] mt-0.5">
          Gérez les destinataires, modifiez les rôles ou révoquez vos liens actifs en un clic
        </p>
      </div>

      {actionError && (
        <div className="p-3 rounded-lg bg-[#E85E55]/15 border border-[#E85E55]/35 text-[12.5px] text-[#FCA5A5]">
          {actionError}
        </div>
      )}

      {/* Partages utilisateurs */}
      <section className="rounded-lg bg-[#1B2632] border border-[#293746] overflow-hidden">
        <div className="px-4 py-3 bg-[#18222D] border-b border-[#293746] flex items-center gap-2 text-[13px] font-semibold text-[#E7EDF2]">
          <Users className="w-4 h-4 text-[#29B8D7]" />
          <span>Accès accordés à des utilisateurs ({byMeUsers.length})</span>
        </div>
        {byMeUsers.length === 0 ? (
          <p className="p-6 text-[12.5px] text-[#7E94A6] text-center">Aucun partage utilisateur actif.</p>
        ) : (
          <div className="divide-y divide-[#293746]/60">
            {byMeUsers.map((sh) => (
              <div key={sh.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  {sh.resourceType === 'folder' ? (
                    <DriveProFolderIcon size={22} />
                  ) : (
                    <DriveProFileIcon extension={sh.extension} size={24} />
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[13px] font-medium text-[#E7EDF2] truncate">{sh.name}</span>
                      {sh.isExpired && (
                        <span className="px-1.5 py-0.5 rounded bg-[#E85E55]/20 text-[#FCA5A5] text-[10px]">Expiré</span>
                      )}
                    </div>
                    <div className="text-[11.5px] text-[#7E94A6] truncate">
                      Partagé avec {sh.recipientName || sh.recipientEmail} ({sh.recipientEmail})
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <select
                    value={sh.permission}
                    onChange={async (e) => {
                      setActionError(null);
                      try {
                        await DriveProAPI.updateUserShare(sh.id, { permission: e.target.value as 'viewer' | 'editor' });
                        await load();
                        onSharesChanged();
                      } catch (err: any) {
                        setActionError(err?.message || 'Impossible de modifier cette permission.');
                      }
                    }}
                    className="h-8 px-2 rounded bg-[#141E27] border border-[#293746] text-[12px] text-[#E7EDF2]"
                  >
                    <option value="viewer" className="bg-[#1B2632] text-[#E7EDF2]">Lecteur</option>
                    <option value="editor" className="bg-[#1B2632] text-[#E7EDF2]">Éditeur</option>
                  </select>
                  <button
                    type="button"
                    onClick={async () => {
                      setActionError(null);
                      try {
                        await DriveProAPI.revokeUserShare(sh.id);
                        await load();
                        onSharesChanged();
                      } catch (err: any) {
                        setActionError(err?.message || 'Impossible de révoquer ce partage.');
                      }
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
      <section className="rounded-lg bg-[#1B2632] border border-[#293746] overflow-hidden">
        <div className="px-4 py-3 bg-[#18222D] border-b border-[#293746] flex items-center gap-2 text-[13px] font-semibold text-[#E7EDF2]">
          <Link2 className="w-4 h-4 text-[#18C76A]" />
          <span>Liens sécurisés actifs ({byMeLinks.length})</span>
        </div>
        {byMeLinks.length === 0 ? (
          <p className="p-6 text-[12.5px] text-[#7E94A6] text-center">Aucun lien public actif.</p>
        ) : (
          <div className="divide-y divide-[#293746]/60">
            {byMeLinks.map((lnk) => (
              <div key={lnk.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[13px] font-medium text-[#E7EDF2] truncate">{lnk.name}</span>
                    {lnk.hasPassword && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#F4B94F]/15 text-[#F4B94F] text-[10.5px]">
                        <Lock className="w-3 h-3" /> Mot de passe
                      </span>
                    )}
                    {lnk.isExpired && (
                      <span className="px-1.5 py-0.5 rounded bg-[#E85E55]/20 text-[#FCA5A5] text-[10px]">Expiré</span>
                    )}
                  </div>
                  <div className="text-[11.5px] text-[#29B8D7] truncate mt-0.5">{lnk.url}</div>
                  <div className="text-[11px] text-[#7E94A6] mt-0.5">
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
                    className="inline-flex items-center gap-1 h-8 px-2.5 rounded bg-[#1F2C39] border border-[#293746] text-[12px] text-[#E7EDF2] cursor-pointer"
                  >
                    {copiedId === lnk.id ? <Check className="w-3.5 h-3.5 text-[#18C76A]" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedId === lnk.id ? 'Copié' : 'Copier'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      setActionError(null);
                      try {
                        await DriveProAPI.revokeShareLink(lnk.id);
                        await load();
                        onSharesChanged();
                      } catch (err: any) {
                        setActionError(err?.message || 'Impossible de révoquer ce lien.');
                      }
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
// 4. PARAMÈTRES (Profil, Préférences d'affichage, Stockage, Sécurité)
// ============================================================================

export const DriveProSettingsView: React.FC<{
  bootstrap: DriveProBootstrapData | null;
  preferences: DriveProPreferences;
  avatarSrc?: string;
  defaultAvatarSrc?: string;
  onUpdatePreferences: (patch: Partial<DriveProPreferences>) => Promise<void>;
  onOpenUpgrade: () => void;
}> = ({ bootstrap, preferences, avatarSrc, defaultAvatarSrc, onUpdatePreferences, onOpenUpgrade }) => {
  const [saving, setSaving] = useState(false);

  if (!bootstrap) return null;

  const currentScale = Math.min(100, Math.max(50, Math.round(Number(preferences.cardScale ?? 100))));
  const previewIconSize = Math.round(24 + ((currentScale / 100) - 0.5) * 44);
  const previewCompact = currentScale <= 65;

  const savePref = async (patch: Partial<DriveProPreferences>) => {
    setSaving(true);
    try {
      await onUpdatePreferences(patch);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5 sm:space-y-6 max-w-3xl pb-4">
      <div>
        <h1 className="text-[20px] sm:text-[22px] font-semibold text-[#E7EDF2]">Paramètres</h1>
        <p className="text-[12.5px] text-[#7E94A6] mt-0.5">
          Préférences d’affichage, sécurité du compte et quota de stockage StudyCloud
        </p>
      </div>

      {/* Profil */}
      <section className="rounded-lg bg-[#1B2632] border border-[#293746] p-4 sm:p-5 space-y-3">
        <div className="flex items-center gap-2 text-[14px] font-semibold text-[#E7EDF2]">
          <Settings className="w-4 h-4 text-[#29B8D7] shrink-0" />
          <span>Compte connecté StudyCloud</span>
        </div>
        <div className="flex items-center gap-3 pt-1">
          {avatarSrc && (
            <img
              src={avatarSrc}
              alt={bootstrap.user.name}
              onError={(e) => {
                if (defaultAvatarSrc && e.currentTarget.src !== defaultAvatarSrc) {
                  e.currentTarget.src = defaultAvatarSrc;
                }
              }}
              className="w-11 h-11 rounded-full object-cover border border-[#364B5A] bg-[#141E27] shrink-0"
            />
          )}
          <div className="min-w-0">
            <div className="text-[14px] font-semibold text-[#E7EDF2] truncate">{bootstrap.user.name}</div>
            <div className="text-[12px] text-[#7E94A6] break-all">{bootstrap.user.email || '—'}</div>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[13px] pt-1">
          <div className="p-3 rounded bg-[#141E27] border border-[#293746] min-w-0">
            <div className="text-[11px] text-[#7E94A6] uppercase">Nom</div>
            <div className="text-[#E7EDF2] font-medium mt-0.5 truncate">{bootstrap.user.name}</div>
          </div>
          <div className="p-3 rounded bg-[#141E27] border border-[#293746] min-w-0">
            <div className="text-[11px] text-[#7E94A6] uppercase">Adresse e-mail</div>
            <div className="text-[#E7EDF2] font-medium mt-0.5 break-all">{bootstrap.user.email || '—'}</div>
          </div>
        </div>
      </section>

      {/* Préférences d'affichage */}
      <section className="rounded-lg bg-[#1B2632] border border-[#293746] p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[14px] font-semibold text-[#E7EDF2]">Préférences d’affichage</span>
          {saving && <Loader2 className="w-4 h-4 animate-spin text-[#29B8D7] shrink-0" />}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-[13px]">
          <div>
            <label className="block text-[12px] text-[#9AAAB6] mb-1.5">Affichage par défaut</label>
            <select
              value={preferences.viewMode}
              onChange={(e) => savePref({ viewMode: e.target.value as 'grid' | 'list' })}
              className="w-full h-9 px-3 rounded-md bg-[#141E27] border border-[#293746] text-[#E7EDF2]"
            >
              <option value="grid" className="bg-[#1B2632] text-[#E7EDF2]">Grille de cartes</option>
              <option value="list" className="bg-[#1B2632] text-[#E7EDF2]">Liste détaillée (tableau)</option>
            </select>
          </div>
          <div>
            <label className="block text-[12px] text-[#9AAAB6] mb-1.5">Tri par défaut</label>
            <select
              value={preferences.sortBy}
              onChange={(e) => savePref({ sortBy: e.target.value as DriveProSortBy })}
              className="w-full h-9 px-3 rounded-md bg-[#141E27] border border-[#293746] text-[#E7EDF2]"
            >
              <option value="updated_at" className="bg-[#1B2632] text-[#E7EDF2]">Dernière modification</option>
              <option value="name" className="bg-[#1B2632] text-[#E7EDF2]">Nom</option>
              <option value="size" className="bg-[#1B2632] text-[#E7EDF2]">Taille</option>
              <option value="type" className="bg-[#1B2632] text-[#E7EDF2]">Type de fichier</option>
            </select>
          </div>
        </div>

        {/* Taille d'affichage des fichiers & dossiers (50 % à 100 %, ordinateur & téléphone) */}
        <div className="pt-3 border-t border-[#293746] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[13px] font-medium text-[#E7EDF2]">
                Taille des fichiers & dossiers
              </div>
              <div className="text-[11.5px] text-[#7E94A6]">
                Réduisez l’affichage des cartes en pourcentage sur ordinateur et téléphone (limites : 50 % à 100 %)
              </div>
            </div>
            <span className="inline-flex items-center justify-center px-2.5 h-7 rounded bg-[#D96B27]/15 border border-[#E37835]/40 text-[#E7EDF2] text-[12px] font-semibold tabular-nums shrink-0">
              {currentScale} %
            </span>
          </div>

          <div className="flex items-center gap-3">
            <span className="text-[11px] text-[#7E94A6] tabular-nums shrink-0">50 %</span>
            <input
              type="range"
              min={50}
              max={100}
              step={5}
              value={currentScale}
              aria-label="Taille d'affichage des fichiers en pourcentage"
              onChange={(e) => {
                const next = Math.min(100, Math.max(50, Number(e.target.value) || 100));
                void savePref({ cardScale: next });
              }}
              className="flex-1 h-2 rounded-lg appearance-none bg-[#141E27] accent-[#D96B27] cursor-pointer"
            />
            <span className="text-[11px] text-[#7E94A6] tabular-nums shrink-0">100 %</span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {[50, 65, 80, 100].map((pct) => {
                const active = currentScale === pct;
                return (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => void savePref({ cardScale: pct })}
                    className={`h-7 px-2.5 rounded border text-[11.5px] font-medium tabular-nums transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#D96B27] border-[#E37835] text-white'
                        : 'bg-[#141E27] hover:bg-[#243440] border-[#293746] text-[#C6D4DF]'
                    }`}
                  >
                    {pct} %
                  </button>
                );
              })}
            </div>

            {/* Aperçu miniature en direct (nom sur une seule ligne) */}
            <div
              className="rounded-md bg-[#1F2C39] border border-[#293746] flex flex-col items-center justify-center shrink-0 transition-all"
              style={{ width: `${Math.round(92 + ((currentScale - 50) / 50) * 44)}px`, padding: previewCompact ? '6px 8px' : '8px 10px' }}
            >
              <DriveProFileIcon extension="pdf" mimeType="application/pdf" size={previewIconSize} className="mb-1" />
              <span className="text-[10.5px] font-medium text-[#E7EDF2] truncate whitespace-nowrap w-full text-center">
                Rapport_2026.pdf
              </span>
            </div>
          </div>
        </div>

        <div className="pt-3 border-t border-[#293746] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[13px] font-medium text-[#E7EDF2]">Notifications & alertes</div>
            <div className="text-[11.5px] text-[#7E94A6]">
              Afficher les alertes de partages entrants et d’activités dans la barre supérieure
            </div>
          </div>
          <button
            type="button"
            onClick={() => savePref({ notificationsEnabled: preferences.notificationsEnabled === false })}
            className={`inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-md border text-[12px] font-medium cursor-pointer transition-colors shrink-0 self-start sm:self-auto whitespace-nowrap ${
              preferences.notificationsEnabled !== false
                ? 'bg-[#18C76A]/15 border-[#18C76A]/40 text-[#18C76A]'
                : 'bg-[#141E27] border-[#293746] text-[#9AAAB6]'
            }`}
          >
            {preferences.notificationsEnabled !== false ? (
              <>
                <Bell className="w-3.5 h-3.5" />
                <span>Activées</span>
              </>
            ) : (
              <>
                <BellOff className="w-3.5 h-3.5" />
                <span>Désactivées</span>
              </>
            )}
          </button>
        </div>

        {/* Import direct depuis les liens partagés StudyCloud (désactivé par défaut pour la sécurité) */}
        <div className="pt-3 border-t border-[#293746] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-2">
              <span className="text-[13px] font-medium text-[#E7EDF2]">
                Import direct depuis les liens partagés
              </span>
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                  preferences.allowShareImport
                    ? 'bg-[#18C76A]/15 text-[#18C76A]'
                    : 'bg-[#293746] text-[#9AAAB6]'
                }`}
              >
                {preferences.allowShareImport ? 'Actif' : 'Désactivé'}
              </span>
            </div>
            <div className="text-[11.5px] text-[#7E94A6] leading-relaxed">
              Active le bouton « Importer vers mon Espace Cloud Pro » sur les pages de téléchargement de liens partagés. Les fichiers validés sont copiés de façon isolée sur votre propre compte, rangés dans « Partages reçus » et classés automatiquement par type (Images, Documents, Fichiers).
            </div>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={() => savePref({ allowShareImport: !preferences.allowShareImport })}
            className={`inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-md border text-[12px] font-medium cursor-pointer transition-colors shrink-0 self-start sm:self-auto whitespace-nowrap disabled:opacity-60 ${
              preferences.allowShareImport
                ? 'bg-[#18C76A]/15 border-[#18C76A]/40 text-[#18C76A]'
                : 'bg-[#141E27] border-[#293746] text-[#9AAAB6] hover:border-[#364B5A] hover:text-[#E7EDF2]'
            }`}
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>{preferences.allowShareImport ? 'Activé' : 'Activer'}</span>
          </button>
        </div>
      </section>

      {/* Stockage & Abonnement */}
      <section className="rounded-lg bg-[#1B2632] border border-[#293746] p-4 sm:p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-[14px] font-semibold text-[#E7EDF2] min-w-0">
            <HardDrive className="w-4 h-4 text-[#F4B94F] shrink-0" />
            <span className="leading-snug">Stockage & Abonnement StudyCloud</span>
          </div>
          <button
            type="button"
            onClick={onOpenUpgrade}
            className="w-full sm:w-auto min-h-9 px-3.5 py-2 rounded-md bg-[#D96B27] hover:bg-[#E37835] text-white text-[12px] font-medium whitespace-nowrap shrink-0 cursor-pointer"
          >
            Gérer mon forfait Stockage
          </button>
        </div>
        <div className="h-2 w-full rounded-full bg-[#141E27] overflow-hidden">
          <div
            className="h-full bg-[#E37835]"
            style={{ width: `${Math.min(100, bootstrap.storage.percentUsed)}%` }}
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#9AAAB6]">
          <span>
            Utilisé : <strong className="text-[#E7EDF2]">{formatDriveBytes(bootstrap.storage.totalUsedBytes)}</strong> /{' '}
            {formatDriveBytes(bootstrap.storage.totalAllowedBytes)} ({bootstrap.storage.percentUsed}%)
          </span>
          <span>
            Dont Espace Cloud Pro : {formatDriveBytes(bootstrap.storage.driveProBytes)} ({bootstrap.storage.driveProFilesCount} fichiers)
          </span>
        </div>
        <p className="text-[11.5px] text-[#7E94A6]">
          Tous vos fichiers, versions, dossiers, partages, favoris et journaux d’activités sont reliés à votre quota StudyCloud.
        </p>
      </section>

      {/* Sécurité */}
      <section className="rounded-lg bg-[#1B2632] border border-[#293746] p-4 sm:p-5 space-y-2">
        <div className="flex items-center gap-2 text-[14px] font-semibold text-[#E7EDF2]">
          <Shield className="w-4 h-4 text-[#18C76A] shrink-0" />
          <span>Sécurité & Confidentialité</span>
        </div>
        <ul className="text-[12.5px] text-[#9AAAB6] space-y-1.5 list-disc pl-5 pt-1">
          <li>Stockage cloud privé avec liens de téléchargement temporaires sécurisés (15 minutes).</li>
          <li>Espace strictement isolé par compte utilisateur et protégé par votre session StudyCloud.</li>
          <li>Contrôle d’accès par rôle (Propriétaire, Éditeur, Lecteur) et liens de partage révocables à tout moment.</li>
          <li>Corbeille avec restauration avant suppression définitive et historique des versions sur vos fichiers.</li>
        </ul>
      </section>
    </div>
  );
};
