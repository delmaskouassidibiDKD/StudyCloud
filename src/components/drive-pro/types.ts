/**
 * StudyCloud — Espace Cloud Pro (StudyCloud Drive)
 * Types métier, états de navigation, filtres, uploads, partages et versions.
 */

export type DriveProSection =
  | 'files'
  | 'dashboard'
  | 'recent'
  | 'favorites'
  | 'shared_with_me'
  | 'shared_by_me'
  | 'trash'
  | 'settings';

export type DriveProCategory = 'files' | 'images' | 'documents' | 'projects' | 'design' | 'other';

export type DriveProTypeFilter =
  | 'all'
  | 'pdf'
  | 'doc'
  | 'xls'
  | 'ppt'
  | 'image'
  | 'video'
  | 'audio'
  | 'archive'
  | 'text'
  | 'other';

export type DriveProViewMode = 'grid' | 'list';
export type DriveProSortBy = 'updated_at' | 'name' | 'size' | 'type';
export type DriveProSortDir = 'asc' | 'desc';
export type DriveProLang = 'fr' | 'en';

export interface DriveProUser {
  id: string;
  name: string;
  email: string;
  avatarUrl?: string | null;
}

export interface DriveProStorageInfo {
  totalUsedBytes: number;
  totalAllowedBytes: number;
  remainingBytes: number;
  percentUsed: number;
  driveProBytes: number;
  driveProFilesCount: number;
}

export interface DriveProPreferences {
  viewMode: DriveProViewMode;
  language: DriveProLang;
  sortBy: DriveProSortBy;
  sortDir: DriveProSortDir;
  notificationsEnabled?: boolean;
  cardScale?: number;
  allowShareImport?: boolean;
}

export type DriveProFolderIconType =
  | 'chart'
  | 'atom'
  | 'moon'
  | 'book'
  | 'quantum'
  | 'flask'
  | 'gear'
  | 'orbital';

export interface DriveProFolderStyle {
  model: 0 | 1 | 2 | 3 | 4;
  variantId?: string;
  primaryColor: string;
  secondaryColor?: string;
  badge?: string;
  iconType?: DriveProFolderIconType;
  textDark?: boolean;
}

export interface DriveProFolder {
  id: string;
  parentFolderId: string | null;
  name: string;
  categoryTag: string;
  color: string;
  folderStyle?: DriveProFolderStyle | null;
  sizeBytes: number;
  itemsCount: number;
  isFavorite: boolean;
  ownerId: string;
  ownerName: string;
  role: 'owner' | 'editor' | 'viewer';
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface DriveProFile {
  id: string;
  folderId: string | null;
  name: string;
  extension: string;
  mimeType: string;
  categoryTag: string;
  sizeBytes: number;
  checksum?: string;
  versionId?: string;
  versionNumber: number;
  isFavorite: boolean;
  ownerId: string;
  ownerName: string;
  role: 'owner' | 'editor' | 'viewer';
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface DriveProBreadcrumb {
  id: string;
  name: string;
}

export interface DriveProFolderTreeNode {
  id: string;
  parentFolderId: string | null;
  name: string;
  categoryTag: string;
  color?: string;
}

export interface DriveProFileVersion {
  id: string;
  versionNumber: number;
  name: string;
  sizeBytes: number;
  checksum: string;
  createdBy: string;
  createdAt: number;
  isCurrent: boolean;
}

export interface DriveProUserShare {
  id: string;
  resourceType: 'file' | 'folder';
  resourceId: string;
  name: string;
  extension?: string;
  mimeType?: string;
  sizeBytes?: number;
  ownerId?: string;
  ownerName?: string;
  ownerEmail?: string;
  recipientUserId?: string;
  recipientEmail?: string;
  recipientName?: string;
  permission: 'viewer' | 'editor';
  expiresAt: number | null;
  isExpired?: boolean;
  createdAt: number;
}

export interface DriveProLinkShare {
  id: string;
  resourceType?: 'file' | 'folder';
  resourceId?: string;
  name?: string;
  extension?: string;
  sizeBytes?: number;
  shareCode: string;
  url: string;
  permission: string;
  hasPassword: boolean;
  expiresAt: number | null;
  isExpired?: boolean;
  downloadCount: number;
  createdAt: number;
}

export interface DriveProActivity {
  id: string;
  actorId?: string;
  actorName?: string;
  action: string;
  resourceType: 'file' | 'folder' | 'share';
  resourceId: string;
  resourceName: string;
  createdAt: number;
}

export interface DriveProFileDetails {
  file: {
    id: string;
    folderId: string | null;
    name: string;
    extension: string;
    mimeType: string;
    categoryTag: string;
    sizeBytes: number;
    checksum: string;
    versionId: string;
    versionNumber: number;
    role: 'owner' | 'editor' | 'viewer';
    owner: { id: string; name: string; email: string };
    locationPath: string;
    createdAt: number;
    updatedAt: number;
  };
  versions: DriveProFileVersion[];
  shares: {
    recipients: DriveProUserShare[];
    links: DriveProLinkShare[];
  };
}

export interface DriveProBootstrapData {
  user: DriveProUser;
  storage: DriveProStorageInfo;
  preferences: DriveProPreferences;
  stats: {
    activeFiles: number;
    activeFolders: number;
    trashedItems: number;
    favoritesCount: number;
    sharedWithMeCount: number;
    sharedByMeCount: number;
    categoryCounts: Record<DriveProCategory, number>;
  };
  recentFiles: Array<{
    id: string;
    folderId: string | null;
    name: string;
    extension: string;
    mimeType: string;
    categoryTag: string;
    sizeBytes: number;
    versionNumber: number;
    createdAt: number;
    updatedAt: number;
  }>;
  recentActivities: DriveProActivity[];
}

export interface DriveProItemsResponse {
  success: boolean;
  scope: string;
  folderId: string | null;
  role: 'owner' | 'editor' | 'viewer';
  breadcrumbs: DriveProBreadcrumb[];
  totalCount: number;
  totalFolders: number;
  totalFiles: number;
  hasMore: boolean;
  nextOffset: number;
  folders: DriveProFolder[];
  files: DriveProFile[];
}

export type DriveProUploadStatus =
  | 'queued'
  | 'uploading'
  | 'verifying'
  | 'done'
  | 'error'
  | 'cancelled';

export interface DriveProUploadTask {
  id: string;
  file: File;
  name: string;
  sizeBytes: number;
  folderId: string | null;
  categoryTag?: string;
  relativeFolderPath?: string;
  collision: 'replace' | 'keep_both' | 'fail';
  status: DriveProUploadStatus;
  progress: number;
  loadedBytes: number;
  speedBps: number;
  error?: string;
  xhr?: XMLHttpRequest;
}

export function formatDriveActionLabel(action: string): string {
  const map: Record<string, string> = {
    upload: 'Fichier importé',
    upload_version: 'Nouvelle version importée',
    import_from_share: 'Importé depuis un lien partagé',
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
  return map[action] || action;
}

export function formatDriveBytes(bytes: number): string {
  const b = Math.max(0, Number(bytes) || 0);
  if (b === 0) return '0 o';
  const units = ['o', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(b) / Math.log(1024)));
  const val = b / Math.pow(1024, i);
  if (i === 0) return `${Math.round(val)} o`;
  return `${val >= 100 ? Math.round(val) : val >= 10 ? val.toFixed(1) : val.toFixed(2)} ${units[i]}`;
}

export function formatDriveDate(ts: number | null | undefined): string {
  if (!ts) return '—';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '—';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}.${mm}.${yyyy}`;
}

export function formatDriveDateTime(ts: number | null | undefined): string {
  if (!ts) return '—';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '—';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${dd}.${mm}.${yyyy} · ${hh}:${mi}`;
}
