import React, { useState, useEffect, useMemo } from 'react';
import {
  Folder,
  Download,
  Lock,
  Check,
  ShieldCheck,
  ArrowLeft,
  Package,
  Eye,
  X,
  ChevronLeft,
  ChevronRight,
  Search,
  LayoutGrid,
  List as ListIcon,
  Play,
  ZoomIn,
  ZoomOut,
  FileDown,
} from 'lucide-react';
import { SharedFolder, SharedFile } from '../types';
import JSZip from 'jszip';
import { DownloadDestinationModal, DownloadDestinationChoice } from './DownloadDestinationModal';
import { FileIconBadge } from './FileIconBadge';
import { SkeletonWaveBox } from './SkeletonWave';
import { importFilesToMesFichiers } from '../services/userSync';
import { StudyCloudAPI, getLegalPortalUrl } from '../services/api';

interface SharePortalViewProps {
  folder: SharedFolder;
  onBackToApp: () => void;
  onIncrementDownload: (folderId: string) => void;
}

type FilePreviewKind = 'image' | 'video' | 'audio' | 'pdf' | 'word' | 'excel' | 'ppt' | 'text' | 'other';

function classifyPortalFile(name: string, mime?: string): { kind: FilePreviewKind; ext: string } {
  const lower = String(name || '').toLowerCase();
  const ext = lower.includes('.') ? (lower.split('.').pop() || '').trim() : '';
  const m = String(mime || '').toLowerCase();
  if (m.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'avif'].includes(ext)) {
    return { kind: 'image', ext: (ext || 'IMG').toUpperCase() };
  }
  if (m.startsWith('video/') || ['mp4', 'webm', 'mov', 'mkv', 'avi', 'm4v'].includes(ext)) {
    return { kind: 'video', ext: (ext || 'MP4').toUpperCase() };
  }
  if (m.startsWith('audio/') || ['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac'].includes(ext)) {
    return { kind: 'audio', ext: (ext || 'MP3').toUpperCase() };
  }
  if (m === 'application/pdf' || ext === 'pdf') return { kind: 'pdf', ext: 'PDF' };
  if (['doc', 'docx', 'odt', 'rtf'].includes(ext) || m.includes('wordprocessingml')) {
    return { kind: 'word', ext: (ext || 'DOCX').toUpperCase() };
  }
  if (['xls', 'xlsx', 'ods', 'csv'].includes(ext) || m.includes('spreadsheetml')) {
    return { kind: 'excel', ext: (ext || 'XLSX').toUpperCase() };
  }
  if (['ppt', 'pptx', 'odp'].includes(ext) || m.includes('presentationml')) {
    return { kind: 'ppt', ext: (ext || 'PPTX').toUpperCase() };
  }
  if (m.startsWith('text/') || ['txt', 'md', 'json', 'log', 'sql', 'css', 'ts', 'tsx'].includes(ext)) {
    return { kind: 'text', ext: (ext || 'TXT').toUpperCase() };
  }
  return { kind: 'other', ext: (ext || 'FILE').toUpperCase() };
}

function appendDownloadQuery(rawUrl: string, fileName: string): string {
  if (!rawUrl) return '';
  if (rawUrl.includes('/api/storage/file/') || rawUrl.includes('/api/cloud/file/')) {
    const sep = rawUrl.includes('?') ? '&' : '?';
    return `${rawUrl}${sep}download=1&filename=${encodeURIComponent(fileName || 'fichier')}`;
  }
  return rawUrl;
}

export const SharePortalView: React.FC<SharePortalViewProps> = ({ folder, onBackToApp, onIncrementDownload }) => {
  const [unlocked, setUnlocked] = useState(!folder.isPasswordProtected);
  const [unlockedFiles, setUnlockedFiles] = useState<SharedFile[]>(folder.files || []);
  const [inputPassword, setInputPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [zipping, setZipping] = useState(false);
  const [zipProgressLabel, setZipProgressLabel] = useState('');
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [loadedImages, setLoadedImages] = useState<Record<string, boolean>>({});
  const [selectedIds, setSelectedIds] = useState<string[]>(() => (folder.files || []).map((f) => f.id));
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  // Lecteur intégré (aperçu avant téléchargement, compatible lecture seule)
  const [previewIdx, setPreviewIdx] = useState<number>(-1);
  const [imgZoom, setImgZoom] = useState<number>(1);
  const [docLoading, setDocLoading] = useState(false);
  const [docPreviewData, setDocPreviewData] = useState<
    | { type: 'text'; text: string }
    | { type: 'table'; rows: string[][] }
    | { type: 'paragraphs'; items: string[] }
    | { type: 'slides'; slides: string[] }
    | { type: 'error'; message: string }
    | null
  >(null);

  const [pendingDownload, setPendingDownload] = useState<{
    type: 'zip' | 'separate' | 'single';
    file?: SharedFile;
  } | null>(null);

  // Réinitialiser proprement quand on change de partage
  useEffect(() => {
    setUnlocked(!folder.isPasswordProtected);
    const nextFiles = folder.files || [];
    setUnlockedFiles(nextFiles);
    setSelectedIds(nextFiles.map((f) => f.id));
    setInputPassword('');
    setErrorMsg('');
    setSearchQuery('');
    setPreviewIdx(-1);
    setBrokenImages({});
    setLoadedImages({});
  }, [folder.id, folder.isPasswordProtected, folder.files]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3200);
  };

  const isDownloadAllowed =
    folder.allowDownload !== false &&
    (folder as any).allow_download !== false &&
    (folder as any).allow_download !== 0;

  const filteredFiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return unlockedFiles;
    return unlockedFiles.filter((f) => String(f.name || '').toLowerCase().includes(q));
  }, [unlockedFiles, searchQuery]);

  const selectedFiles = useMemo(
    () => unlockedFiles.filter((f) => selectedIds.includes(f.id)),
    [unlockedFiles, selectedIds]
  );

  const activePreviewFile = previewIdx >= 0 ? unlockedFiles[previewIdx] : null;
  const activePreviewMeta = activePreviewFile
    ? classifyPortalFile(activePreviewFile.name, activePreviewFile.type)
    : null;

  // Charger le contenu des documents texte / CSV / Office (DOCX, XLSX, PPTX) dans le lecteur intégré
  useEffect(() => {
    setImgZoom(1);
    setDocPreviewData(null);
    if (!activePreviewFile || !activePreviewMeta || !activePreviewFile.url) {
      setDocLoading(false);
      return;
    }
    const { kind, ext } = activePreviewMeta;
    if (kind === 'image' || kind === 'video' || kind === 'audio' || kind === 'pdf') {
      setDocLoading(false);
      return;
    }
    let cancelled = false;
    const loadDoc = async () => {
      setDocLoading(true);
      try {
        if (kind === 'text' || ext === 'CSV') {
          const res = await fetch(activePreviewFile.url!);
          if (!res.ok) throw new Error('HTTP ' + res.status);
          const txt = await res.text();
          if (cancelled) return;
          if (ext === 'CSV') {
            const lines = txt.split(/\r?\n/).filter(Boolean).slice(0, 200);
            const sep = lines[0] && lines[0].includes(';') && !lines[0].includes(',') ? ';' : ',';
            const rows = lines.map((l) => l.split(sep).slice(0, 24).map((c) => c.replace(/^"|"$/g, '')));
            setDocPreviewData({ type: 'table', rows });
          } else {
            setDocPreviewData({ type: 'text', text: txt.slice(0, 120000) });
          }
          return;
        }
        if ((kind === 'word' || kind === 'excel' || kind === 'ppt') && /^(DOCX|XLSX|PPTX)$/.test(ext)) {
          const res = await fetch(activePreviewFile.url!);
          if (!res.ok) throw new Error('HTTP ' + res.status);
          const buf = await res.arrayBuffer();
          const z = await JSZip.loadAsync(buf);
          const parser = new DOMParser();
          if (cancelled) return;

          if (ext === 'DOCX' && z.file('word/document.xml')) {
            const xmlStr = await z.file('word/document.xml')!.async('string');
            const xmlDoc = parser.parseFromString(xmlStr, 'application/xml');
            const paras = Array.from(xmlDoc.getElementsByTagName('w:p'))
              .slice(0, 400)
              .map((p) => (p.textContent || '').trim())
              .filter(Boolean);
            setDocPreviewData({
              type: 'paragraphs',
              items: paras.length > 0 ? paras : ['Document Word sans texte extractible.'],
            });
            return;
          }
          if (ext === 'XLSX') {
            const sharedStrings: string[] = [];
            if (z.file('xl/sharedStrings.xml')) {
              const ssXml = await z.file('xl/sharedStrings.xml')!.async('string');
              const ssDoc = parser.parseFromString(ssXml, 'application/xml');
              Array.from(ssDoc.getElementsByTagName('si')).forEach((si) => sharedStrings.push(si.textContent || ''));
            }
            const sheetPath = Object.keys(z.files).find((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k));
            if (sheetPath && z.file(sheetPath)) {
              const shXml = await z.file(sheetPath)!.async('string');
              const shDoc = parser.parseFromString(shXml, 'application/xml');
              const rows = Array.from(shDoc.getElementsByTagName('row'))
                .slice(0, 150)
                .map((row) =>
                  Array.from(row.getElementsByTagName('c'))
                    .slice(0, 20)
                    .map((cell) => {
                      const tAttr = cell.getAttribute('t');
                      const vNode = cell.getElementsByTagName('v')[0];
                      const rawV = vNode ? vNode.textContent || '' : cell.textContent || '';
                      return tAttr === 's' && sharedStrings[Number(rawV)] !== undefined
                        ? sharedStrings[Number(rawV)]
                        : rawV;
                    })
                );
              setDocPreviewData({ type: 'table', rows });
              return;
            }
          }
          if (ext === 'PPTX') {
            const slidePaths = Object.keys(z.files)
              .filter((k) => /^ppt\/slides\/slide\d+\.xml$/i.test(k))
              .sort((a, b) => Number((a.match(/slide(\d+)/i) || [])[1] || 0) - Number((b.match(/slide(\d+)/i) || [])[1] || 0));
            const slides: string[] = [];
            for (const sp of slidePaths.slice(0, 60)) {
              const slXml = await z.file(sp)!.async('string');
              const slDoc = parser.parseFromString(slXml, 'application/xml');
              const txt = Array.from(slDoc.getElementsByTagName('a:t'))
                .map((n) => (n.textContent || '').trim())
                .filter(Boolean)
                .join(' — ');
              slides.push(txt || '(Diapositive visuelle)');
            }
            setDocPreviewData({ type: 'slides', slides });
            return;
          }
        }
        setDocPreviewData({
          type: 'error',
          message: `Aperçu direct non pris en charge pour le format .${ext}.`,
        });
      } catch {
        if (!cancelled) {
          setDocPreviewData({
            type: 'error',
            message: 'Impossible de charger l’aperçu de ce document.',
          });
        }
      } finally {
        if (!cancelled) setDocLoading(false);
      }
    };
    loadDoc();
    return () => {
      cancelled = true;
    };
  }, [activePreviewFile?.id, activePreviewFile?.url, activePreviewMeta?.kind, activePreviewMeta?.ext]);

  useEffect(() => {
    if (previewIdx < 0) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setPreviewIdx(-1);
      else if (ev.key === 'ArrowLeft' && unlockedFiles.length > 1) {
        setPreviewIdx((i) => (i - 1 + unlockedFiles.length) % unlockedFiles.length);
      } else if (ev.key === 'ArrowRight' && unlockedFiles.length > 1) {
        setPreviewIdx((i) => (i + 1) % unlockedFiles.length);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewIdx, unlockedFiles.length]);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    try {
      const res = await StudyCloudAPI.verifySharePin(folder.id, inputPassword);
      if (res.success) {
        if (res.data?.files && Array.isArray(res.data.files)) {
          const mapped: SharedFile[] = res.data.files.map((f: any) => ({
            id: f.id || f.file_id || crypto.randomUUID(),
            name: f.name,
            size: Number(f.size) || 0,
            type: f.type || 'application/octet-stream',
            url: f.file_url || f.url || '',
          }));
          setUnlockedFiles(mapped);
          setSelectedIds(mapped.map((f) => f.id));
        }
        setUnlocked(true);
        return;
      }
      setErrorMsg((res as any).error || 'Mot de passe incorrect. Veuillez réessayer.');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Mot de passe incorrect ou trop de tentatives. Veuillez réessayer.');
    }
  };

  const toggleSelect = (id: string) => {
    if (!isDownloadAllowed) return;
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleSelectAll = () => {
    if (!isDownloadAllowed) return;
    if (selectedIds.length === unlockedFiles.length) setSelectedIds([]);
    else setSelectedIds(unlockedFiles.map((f) => f.id));
  };

  const executeDeviceDownloadZip = async (filesList: SharedFile[]) => {
    if (filesList.length === 0) return;
    setZipping(true);
    onIncrementDownload(folder.id);
    StudyCloudAPI.trackShareDownload(folder.id).catch(() => {});
    try {
      const zip = new JSZip();
      let addedCount = 0;
      const usedNames = new Map<string, number>();

      for (let i = 0; i < filesList.length; i++) {
        const file = filesList[i];
        if (!file.url) continue;
        setZipProgressLabel(`ZIP ${i + 1}/${filesList.length}...`);
        try {
          const resp = await fetch(file.url);
          if (!resp.ok) continue;
          const arrayBuf = await resp.arrayBuffer();
          let safeName = (file.name || `fichier_${i + 1}`).replace(/[\\/:*?"<>|]/g, '_');
          const count = usedNames.get(safeName) || 0;
          if (count > 0) {
            const dot = safeName.lastIndexOf('.');
            safeName = dot > 0 ? `${safeName.slice(0, dot)} (${count + 1})${safeName.slice(dot)}` : `${safeName} (${count + 1})`;
          }
          usedNames.set(safeName, count + 1);
          zip.file(safeName, arrayBuf);
          addedCount++;
        } catch (fileErr) {
          console.warn('[SharePortal] Fichier ignoré dans le ZIP:', file.name, fileErr);
        }
      }

      if (addedCount === 0) {
        showToast('Impossible de récupérer les fichiers depuis le cloud pour le moment.');
        return;
      }

      const blob = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${folder.title.replace(/[^a-z0-9_-]/gi, '_').toLowerCase() || 'studycloud_partage'}.zip`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 3000);
      showToast('Archive ZIP téléchargée avec succès !');
    } catch (err) {
      console.error(err);
      showToast('Erreur lors de la création de l’archive ZIP.');
    } finally {
      setZipping(false);
      setZipProgressLabel('');
    }
  };

  const executeDeviceDownloadSingle = async (file: SharedFile, track = true) => {
    if (track) {
      onIncrementDownload(folder.id);
      StudyCloudAPI.trackShareDownload(folder.id).catch(() => {});
    }
    if (!file.url) {
      showToast(`Lien de téléchargement indisponible pour "${file.name}".`);
      return;
    }
    const dlUrl = appendDownloadQuery(file.url, file.name);
    try {
      const resp = await fetch(dlUrl);
      if (!resp.ok) {
        showToast(`Le fichier "${file.name}" est indisponible sur le serveur.`);
        return;
      }
      const b = await resp.blob();
      const url = URL.createObjectURL(b);
      const a = document.createElement('a');
      a.href = url;
      a.download = file.name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 2500);
    } catch {
      const a = document.createElement('a');
      a.href = dlUrl;
      a.download = file.name;
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }
  };

  const executeDeviceDownloadSeparate = (filesList: SharedFile[]) => {
    if (filesList.length === 0) return;
    onIncrementDownload(folder.id);
    StudyCloudAPI.trackShareDownload(folder.id).catch(() => {});
    filesList.forEach((f, idx) => {
      setTimeout(() => {
        executeDeviceDownloadSingle(f, false);
      }, idx * 420);
    });
  };

  const handleConfirmDestination = async (choice: DownloadDestinationChoice) => {
    if (!pendingDownload || !isDownloadAllowed) return;
    const currentPending = pendingDownload;
    const filesToProcess =
      currentPending.type === 'single' && currentPending.file
        ? [currentPending.file]
        : selectedFiles.length > 0
          ? selectedFiles
          : unlockedFiles;
    setPendingDownload(null);

    if (choice === 'device' || choice === 'both') {
      if (currentPending.type === 'zip') {
        executeDeviceDownloadZip(filesToProcess);
      } else if (currentPending.type === 'separate') {
        executeDeviceDownloadSeparate(filesToProcess);
      } else if (currentPending.file) {
        executeDeviceDownloadSingle(currentPending.file);
      }
    }

    if (choice === 'studycloud' || choice === 'both') {
      try {
        const saveRes = await StudyCloudAPI.saveShareToCloud(folder.id, {
          fileIds: filesToProcess.map((f) => f.id).filter(Boolean),
          ...(folder.isPasswordProtected && inputPassword ? { pin: inputPassword } : {}),
        });
        if (saveRes?.success) {
          importFilesToMesFichiers(
            filesToProcess.map((f) => ({ name: f.name, size: f.size, url: f.url, type: f.type }))
          );
          onIncrementDownload(folder.id);
          showToast(
            choice === 'studycloud'
              ? `${filesToProcess.length} fichier(s) enregistré(s) dans votre espace StudyCloud !`
              : `Téléchargement lancé ET enregistré dans StudyCloud !`
          );
          return;
        }
        showToast(saveRes?.error || 'Connectez-vous à StudyCloud pour sauvegarder ces fichiers sur votre compte.');
        return;
      } catch (err: any) {
        showToast(err?.message || 'Connectez-vous à StudyCloud pour sauvegarder ces fichiers sur votre compte.');
        return;
      }
    }

    if (choice === 'device') {
      showToast(
        currentPending.type === 'zip'
          ? 'Préparation de l’archive ZIP...'
          : `Téléchargement de ${filesToProcess.length} fichier(s) lancé !`
      );
    }
  };

  const formatSize = (bytes: number) => {
    const b = Number(bytes || 0);
    if (b < 1024) return `${b} o`;
    if (b < 1048576) return `${(b / 1024).toFixed(1)} Ko`;
    if (b < 1073741824) return `${(b / 1048576).toFixed(1)} Mo`;
    return `${(b / 1073741824).toFixed(2)} Go`;
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0b0f19] text-slate-900 dark:text-slate-100 flex flex-col">
      {toastMsg && (
        <div className="fixed top-5 left-1/2 -translate-x-1/2 z-[9999999] bg-slate-900 text-white text-xs font-bold px-4 py-3 rounded-xl shadow-2xl flex items-center gap-2 border border-slate-700">
          <Check className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Header sticky moderne */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-[#0f172a]/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-4 py-2.5">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 bg-orange-600 rounded-xl flex items-center justify-center text-white shadow-sm shrink-0">
              <Folder className="w-4 h-4 fill-white" />
            </div>
            <div className="min-w-0">
              <h1 className="font-extrabold text-slate-900 dark:text-white text-sm sm:text-base leading-tight truncate">
                <span className="text-orange-600">Study</span>
                <span className="text-blue-600">Cloud</span>
              </h1>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 font-semibold truncate">
                Portail de partage sécurisé
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onBackToApp}
            className="bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white font-bold text-xs px-3.5 py-2 rounded-xl flex items-center gap-1.5 transition cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Accéder à l’application</span>
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-5xl mx-auto px-3.5 sm:px-6 py-5 pb-28 space-y-4">
        {!unlocked ? (
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-8 max-w-md mx-auto my-8 text-center shadow-sm space-y-5">
            <div className="w-14 h-14 bg-orange-50 dark:bg-orange-500/15 border border-orange-200 dark:border-orange-500/30 rounded-2xl flex items-center justify-center mx-auto text-orange-600">
              <Lock className="w-7 h-7" />
            </div>
            <div>
              <h2 className="text-xl font-extrabold text-slate-900 dark:text-white mb-1.5">Partage protégé</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Ce dossier partagé par <strong className="text-slate-800 dark:text-slate-200">{folder.author}</strong> nécessite un mot de passe pour consulter et télécharger les fichiers.
              </p>
            </div>
            <form onSubmit={handleUnlock} className="space-y-3">
              <input
                type="password"
                required
                value={inputPassword}
                onChange={(e) => setInputPassword(e.target.value)}
                placeholder="Saisissez le code d’accès..."
                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-4 py-2.5 text-sm outline-none focus:border-orange-500 text-center"
              />
              {errorMsg && <p className="text-xs font-bold text-red-600">{errorMsg}</p>}
              <button
                type="submit"
                className="w-full bg-orange-600 hover:bg-orange-700 text-white font-bold py-2.5 px-5 rounded-xl transition cursor-pointer"
              >
                Déverrouiller
              </button>
            </form>
          </div>
        ) : (
          <>
            {/* Hero metadata card */}
            <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xs space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white break-words">
                    {folder.title}
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
                    {folder.description || `Dossier partagé contenant ${unlockedFiles.length} élément(s). Cliquez sur un fichier pour le lire avant téléchargement.`}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Lien sécurisé
                  </span>
                  {!isDownloadAllowed && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-500/30">
                      <Lock className="w-3 h-3" />
                      Lecture seule
                    </span>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-2.5 border-t border-slate-100 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-400">
                <span>Auteur : <strong className="text-slate-900 dark:text-white">{folder.author}</strong></span>
                <span>Catégorie : {folder.category}</span>
                <span>{unlockedFiles.length} fichier(s) • {formatSize(folder.totalSize)}</span>
              </div>
            </section>

            {/* Toolbar */}
            <section className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Fichiers ({filteredFiles.length})
                </h3>
                {isDownloadAllowed && (
                  <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-orange-50 dark:bg-orange-500/15 text-orange-600 dark:text-orange-400 border border-orange-200 dark:border-orange-500/30">
                    {selectedIds.length} / {unlockedFiles.length} sélectionné(s)
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 ml-auto">
                {unlockedFiles.length >= 4 && (
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Filtrer..."
                      className="h-8 w-36 sm:w-48 pl-8 pr-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs outline-none focus:border-orange-500"
                    />
                  </div>
                )}

                <div className="inline-flex bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-0.5">
                  <button
                    type="button"
                    onClick={() => setViewMode('grid')}
                    className={`p-1.5 rounded-md cursor-pointer ${viewMode === 'grid' ? 'bg-slate-900 text-white' : 'text-slate-500'}`}
                    title="Vue grille"
                  >
                    <LayoutGrid className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('list')}
                    className={`p-1.5 rounded-md cursor-pointer ${viewMode === 'list' ? 'bg-slate-900 text-white' : 'text-slate-500'}`}
                    title="Vue liste"
                  >
                    <ListIcon className="w-3.5 h-3.5" />
                  </button>
                </div>

                {isDownloadAllowed && (
                  <button
                    type="button"
                    onClick={toggleSelectAll}
                    className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-orange-600 hover:bg-orange-50 cursor-pointer"
                  >
                    {selectedIds.length === unlockedFiles.length ? 'Tout décocher' : 'Tout cocher'}
                  </button>
                )}
              </div>
            </section>

            {/* Compact Files Grid / List with real thumbnails */}
            <section
              className={
                viewMode === 'grid'
                  ? 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3'
                  : 'flex flex-col gap-2'
              }
            >
              {filteredFiles.map((file) => {
                const fileIdx = unlockedFiles.findIndex((x) => x.id === file.id);
                const meta = classifyPortalFile(file.name, file.type);
                const isSelected = selectedIds.includes(file.id);
                const hasUrl = Boolean(file.url && /^https?:\/\//i.test(file.url));
                const isImgLoaded = Boolean(loadedImages[file.id]);

                return (
                  <article
                    key={file.id}
                    className={`bg-white dark:bg-[#111827] border rounded-xl overflow-hidden transition-all ${
                      isSelected && isDownloadAllowed
                        ? 'border-orange-500 ring-1 ring-orange-500/20 shadow-sm'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
                    } ${viewMode === 'list' ? 'flex items-center p-2 gap-3' : 'flex flex-col'}`}
                  >
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => setPreviewIdx(fileIdx)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setPreviewIdx(fileIdx);
                        }
                      }}
                      className={`relative bg-slate-100 dark:bg-slate-900 overflow-hidden cursor-pointer flex items-center justify-center group ${
                        viewMode === 'list' ? 'w-16 h-12 rounded-lg shrink-0' : 'w-full aspect-[4/3]'
                      }`}
                      title={`Aperçu / Lire ${file.name}`}
                    >
                      {meta.kind === 'image' && hasUrl && !brokenImages[file.id] ? (
                        <>
                          {!isImgLoaded && <SkeletonWaveBox className="absolute inset-0 w-full h-full" />}
                          <img
                            src={file.url}
                            alt={file.name}
                            loading="lazy"
                            onLoad={() => setLoadedImages((prev) => ({ ...prev, [file.id]: true }))}
                            onError={() => setBrokenImages((prev) => ({ ...prev, [file.id]: true }))}
                            className={`w-full h-full object-cover transition-all duration-300 group-hover:scale-105 ${isImgLoaded ? 'opacity-100' : 'opacity-0'}`}
                          />
                        </>
                      ) : meta.kind === 'video' && hasUrl ? (
                        <>
                          <video src={`${file.url}#t=0.5`} preload="metadata" muted playsInline className="w-full h-full object-cover bg-black" />
                          <div className="absolute inset-0 bg-black/25 flex items-center justify-center">
                            <div className="w-9 h-9 rounded-full bg-black/75 text-white flex items-center justify-center">
                              <Play className="w-4 h-4 fill-current ml-0.5" />
                            </div>
                          </div>
                        </>
                      ) : (
                        <div className="flex flex-col items-center justify-center gap-1">
                          <FileIconBadge fileName={file.name} size={viewMode === 'list' ? 28 : 40} />
                        </div>
                      )}

                      {isDownloadAllowed && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleSelect(file.id);
                          }}
                          className={`absolute top-1.5 right-1.5 z-10 w-5 h-5 rounded-md border-2 flex items-center justify-center transition cursor-pointer ${
                            isSelected
                              ? 'bg-orange-600 border-white text-white shadow'
                              : 'bg-black/45 border-white/90 text-transparent'
                          }`}
                          title="Sélectionner"
                        >
                          <Check className="w-3 h-3 stroke-[3]" />
                        </button>
                      )}

                      {viewMode === 'grid' && (
                        <>
                          <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-slate-900/75 text-white text-[9px] font-extrabold">
                            {meta.ext.slice(0, 5)}
                          </span>
                          <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-white/95 group-hover:bg-slate-900 text-slate-900 group-hover:text-white text-[10px] font-bold flex items-center gap-1 shadow-xs transition">
                            <Eye className="w-3 h-3" />
                            Lire
                          </span>
                        </>
                      )}
                    </div>

                    <div className={`flex items-center justify-between gap-2 min-w-0 ${viewMode === 'list' ? 'flex-1' : 'p-2 border-t border-slate-100 dark:border-slate-800'}`}>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-slate-900 dark:text-white line-clamp-2 break-words leading-snug" title={file.name}>
                          {file.name}
                        </p>
                        <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                          {formatSize(file.size)}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => setPreviewIdx(fileIdx)}
                          className="w-7 h-7 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-blue-50 hover:text-blue-600 flex items-center justify-center cursor-pointer"
                          title="Lire / Aperçu"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        {isDownloadAllowed && (
                          <button
                            type="button"
                            onClick={() => setPendingDownload({ type: 'single', file })}
                            className="w-7 h-7 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-orange-50 hover:text-orange-600 flex items-center justify-center cursor-pointer"
                            title="Télécharger ce fichier"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </section>

            <footer className="pt-4 text-center text-[11px] text-slate-400">
              StudyCloud Share • Édité par DKD Technologies •{' '}
              <a href={getLegalPortalUrl('cgu')} target="_blank" rel="noopener noreferrer" className="underline hover:text-slate-600">
                Conditions & Confidentialité
              </a>
            </footer>
          </>
        )}
      </main>

      {/* Sticky bottom action bar */}
      {unlocked && (
        <div className="fixed bottom-0 left-0 right-0 z-30 bg-white/95 dark:bg-[#0f172a]/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 px-3.5 py-2.5 shadow-[0_-4px_20px_rgba(15,23,42,0.08)]">
          {isDownloadAllowed ? (
            <div className="max-w-2xl mx-auto flex items-center gap-2.5">
              <button
                type="button"
                disabled={zipping || selectedIds.length === 0}
                onClick={() => setPendingDownload({ type: 'zip' })}
                className="flex-1 h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 text-slate-900 dark:text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Package className="w-4 h-4 shrink-0" />
                <span className="truncate">{zipping ? zipProgressLabel || 'ZIP...' : 'Télécharger en ZIP'}</span>
              </button>
              <button
                type="button"
                disabled={selectedIds.length === 0}
                onClick={() => setPendingDownload({ type: 'separate' })}
                className="flex-1 h-11 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-sm cursor-pointer disabled:opacity-50"
              >
                <FileDown className="w-4 h-4 shrink-0" />
                <span className="truncate">
                  {selectedIds.length === 0
                    ? 'Sélectionner'
                    : selectedIds.length === 1
                      ? 'Télécharger (1 fichier)'
                      : `Fichiers séparés (${selectedIds.length})`}
                </span>
              </button>
            </div>
          ) : (
            <div className="max-w-2xl mx-auto text-center text-xs font-bold text-slate-500 py-1.5">
              Mode lecture seule : cliquez sur un fichier pour le lire. Téléchargement désactivé par l’auteur.
            </div>
          )}
        </div>
      )}

      {/* Built-in Fullscreen Reader / Lightbox Modal */}
      {activePreviewFile && activePreviewMeta && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-md flex flex-col"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPreviewIdx(-1);
          }}
        >
          <div className="flex items-center justify-between gap-3 px-4 py-3 bg-slate-900 border-b border-white/10 text-white">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="px-2 py-0.5 rounded bg-orange-600 text-[10px] font-extrabold shrink-0">
                {activePreviewMeta.ext}
              </span>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-bold truncate">{activePreviewFile.name}</p>
                <p className="text-[11px] text-slate-400">
                  {formatSize(activePreviewFile.size)} • {previewIdx + 1} / {unlockedFiles.length}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {activePreviewMeta.kind === 'image' && (
                <>
                  <button
                    type="button"
                    onClick={() => setImgZoom((z) => Math.max(0.5, Math.round((z - 0.25) * 100) / 100))}
                    className="p-2 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer"
                    title="Dézoomer"
                  >
                    <ZoomOut className="w-4 h-4" />
                  </button>
                  <span className="text-xs font-bold px-1">{Math.round(imgZoom * 100)}%</span>
                  <button
                    type="button"
                    onClick={() => setImgZoom((z) => Math.min(3, Math.round((z + 0.25) * 100) / 100))}
                    className="p-2 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer"
                    title="Zoomer"
                  >
                    <ZoomIn className="w-4 h-4" />
                  </button>
                </>
              )}
              {isDownloadAllowed && (
                <button
                  type="button"
                  onClick={() => setPendingDownload({ type: 'single', file: activePreviewFile })}
                  className="px-3 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Télécharger</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setPreviewIdx(-1)}
                className="p-2 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer"
                title="Fermer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-0 relative flex items-center justify-center overflow-auto p-4">
            {unlockedFiles.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => setPreviewIdx((i) => (i - 1 + unlockedFiles.length) % unlockedFiles.length)}
                  className="fixed left-3 top-1/2 -translate-y-1/2 z-50 w-9 h-9 rounded-full bg-slate-900/80 hover:bg-orange-600 text-white border border-white/20 flex items-center justify-center cursor-pointer"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewIdx((i) => (i + 1) % unlockedFiles.length)}
                  className="fixed right-3 top-1/2 -translate-y-1/2 z-50 w-9 h-9 rounded-full bg-slate-900/80 hover:bg-orange-600 text-white border border-white/20 flex items-center justify-center cursor-pointer"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </>
            )}

            {activePreviewMeta.kind === 'image' && activePreviewFile.url && (
              <img
                src={activePreviewFile.url}
                alt={activePreviewFile.name}
                style={{ transform: `scale(${imgZoom})` }}
                className="max-w-full max-h-[calc(100vh-120px)] object-contain rounded-xl shadow-2xl transition-transform"
              />
            )}

            {activePreviewMeta.kind === 'video' && activePreviewFile.url && (
              <video
                src={activePreviewFile.url}
                controls
                playsInline
                autoPlay
                controlsList={isDownloadAllowed ? undefined : 'nodownload'}
                className="max-w-full max-h-[calc(100vh-120px)] rounded-xl bg-black shadow-2xl"
              />
            )}

            {activePreviewMeta.kind === 'audio' && activePreviewFile.url && (
              <div className="bg-slate-900 border border-white/15 rounded-2xl p-6 w-full max-w-md text-center text-white space-y-4">
                <p className="font-bold text-sm break-words">{activePreviewFile.name}</p>
                <audio
                  src={activePreviewFile.url}
                  controls
                  autoPlay
                  controlsList={isDownloadAllowed ? undefined : 'nodownload'}
                  className="w-full"
                />
              </div>
            )}

            {activePreviewMeta.kind === 'pdf' && activePreviewFile.url && (
              <div className="w-full max-w-4xl h-[calc(100vh-120px)] flex flex-col gap-2">
                <iframe
                  title={activePreviewFile.name}
                  src={`${activePreviewFile.url}${isDownloadAllowed ? '' : '#toolbar=0'}`}
                  className="flex-1 w-full rounded-xl bg-white border-0"
                />
                <a
                  href={activePreviewFile.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-center text-xs font-bold text-orange-400 hover:underline"
                >
                  Ouvrir le PDF dans un nouvel onglet (recommandé sur mobile)
                </a>
              </div>
            )}

            {docLoading && <p className="text-sm font-semibold text-slate-200">Chargement de l’aperçu...</p>}

            {!docLoading && docPreviewData && (
              <div className="w-full max-w-3xl max-h-[calc(100vh-130px)] overflow-auto bg-white text-slate-900 rounded-xl p-5 sm:p-6 shadow-2xl text-sm">
                {docPreviewData.type === 'text' && (
                  <pre className="whitespace-pre-wrap break-words font-mono text-xs">{docPreviewData.text}</pre>
                )}
                {docPreviewData.type === 'paragraphs' && (
                  <div className="space-y-2.5 leading-relaxed">
                    {docPreviewData.items.map((p, idx) => (
                      <p key={idx} className="whitespace-pre-wrap break-words">{p}</p>
                    ))}
                  </div>
                )}
                {docPreviewData.type === 'slides' && (
                  <div className="space-y-3">
                    {docPreviewData.slides.map((s, idx) => (
                      <div key={idx} className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                        <p className="text-[11px] font-extrabold uppercase text-orange-600 mb-1">Diapositive {idx + 1}</p>
                        <p className="text-xs leading-relaxed">{s}</p>
                      </div>
                    ))}
                  </div>
                )}
                {docPreviewData.type === 'table' && (
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-xs">
                      <tbody>
                        {docPreviewData.rows.map((row, ri) => (
                          <tr key={ri} className={ri === 0 ? 'bg-slate-100 font-bold' : ''}>
                            {row.map((cell, ci) => (
                              <td key={ci} className="border border-slate-300 px-2.5 py-1.5 align-top">{cell}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {docPreviewData.type === 'error' && (
                  <p className="text-center text-slate-600 font-semibold py-6">{docPreviewData.message}</p>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      <DownloadDestinationModal
        isOpen={Boolean(pendingDownload)}
        onClose={() => setPendingDownload(null)}
        title={pendingDownload?.type === 'single' ? pendingDownload.file?.name : folder.title}
        filesCount={
          pendingDownload?.type === 'single'
            ? 1
            : selectedFiles.length > 0
              ? selectedFiles.length
              : unlockedFiles.length
        }
        onConfirm={handleConfirmDestination}
      />
    </div>
  );
};
