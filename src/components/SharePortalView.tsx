import React, { useState } from 'react';
import { Folder, FileText, Download, Lock, Check, ShieldCheck, ArrowLeft, Package, Sparkles } from 'lucide-react';
import { SharedFolder, SharedFile } from '../types';
import JSZip from 'jszip';
import { DownloadDestinationModal, DownloadDestinationChoice } from './DownloadDestinationModal';
import { FileIconBadge } from './FileIconBadge';
import { importFilesToMesFichiers } from '../services/userSync';
import { StudyCloudAPI, getLegalPortalUrl } from '../services/api';

interface SharePortalViewProps {
  folder: SharedFolder;
  onBackToApp: () => void;
  onIncrementDownload: (folderId: string) => void;
}

export const SharePortalView: React.FC<SharePortalViewProps> = ({ folder, onBackToApp, onIncrementDownload }) => {
  const [unlocked, setUnlocked] = useState(!folder.isPasswordProtected);
  const [unlockedFiles, setUnlockedFiles] = useState<SharedFile[]>(folder.files || []);
  const [inputPassword, setInputPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [zipping, setZipping] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});

  // Modal de choix de destination
  const [pendingDownload, setPendingDownload] = useState<{
    type: 'all' | 'single';
    file?: SharedFile;
  } | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3000);
  };

  const isDownloadAllowed =
    folder.allowDownload !== false &&
    (folder as any).allow_download !== false &&
    (folder as any).allow_download !== 0;

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    try {
      const res = await StudyCloudAPI.verifySharePin(folder.id, inputPassword);
      if (res.success) {
        if (res.data?.files && Array.isArray(res.data.files)) {
          setUnlockedFiles(res.data.files);
        }
        setUnlocked(true);
        return;
      }
      setErrorMsg((res as any).error || 'Mot de passe incorrect. Veuillez réessayer.');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Mot de passe incorrect ou trop de tentatives. Veuillez réessayer.');
    }
  };

  // Exécution réelle du téléchargement sur l'appareil (ZIP complet avec les vrais octets des fichiers)
  const executeDeviceDownloadAll = async () => {
    setZipping(true);
    onIncrementDownload(folder.id);
    try {
      const zip = new JSZip();
      let addedCount = 0;
      const usedNames = new Set<string>();

      for (const file of unlockedFiles) {
        if (!file.url) continue;
        try {
          const resp = await fetch(file.url);
          if (!resp.ok) continue;
          const arrayBuf = await resp.arrayBuffer();
          let safeName = file.name || `fichier_${addedCount + 1}`;
          if (usedNames.has(safeName)) {
            const dot = safeName.lastIndexOf('.');
            safeName = dot > 0
              ? `${safeName.slice(0, dot)}_${addedCount + 1}${safeName.slice(dot)}`
              : `${safeName}_${addedCount + 1}`;
          }
          usedNames.add(safeName);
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
      a.download = `${folder.title.replace(/[^a-z0-9]/gi, '_').toLowerCase()}_dossier_complet.zip`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (err) {
      console.error(err);
      showToast('Erreur lors de la création de l’archive ZIP.');
    } finally {
      setZipping(false);
    }
  };

  // Exécution réelle du téléchargement sur l'appareil (fichier unique - vrais octets binaires)
  const executeDeviceDownloadSingle = async (file: SharedFile) => {
    onIncrementDownload(folder.id);
    if (!file.url) {
      showToast(`Lien de téléchargement indisponible pour "${file.name}".`);
      return;
    }

    try {
      const resp = await fetch(file.url);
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
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch {
      if (file.url.startsWith('http://') || file.url.startsWith('https://')) {
        const a = document.createElement('a');
        a.href = file.url;
        a.download = file.name;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      } else {
        showToast(`Erreur lors du téléchargement de "${file.name}".`);
      }
    }
  };

  // Gestion du choix de l'utilisateur (Appareil, StudyCloud ou les deux)
  const handleConfirmDestination = async (choice: DownloadDestinationChoice) => {
    if (!pendingDownload || !isDownloadAllowed) return;

    const currentPending = pendingDownload;
    const isAll = currentPending.type === 'all';
    const filesToImport = isAll ? unlockedFiles : [currentPending.file!];
    setPendingDownload(null);

    // 1. Si choix Appareil ou Les Deux
    if (choice === 'device' || choice === 'both') {
      if (isAll) {
        executeDeviceDownloadAll();
      } else if (currentPending.file) {
        executeDeviceDownloadSingle(currentPending.file);
      }
    }

    // 2. Si choix StudyCloud ou Les Deux -> Sauvegarde réelle côté serveur D1/R2 (multi-appareils)
    if (choice === 'studycloud' || choice === 'both') {
      try {
        const saveRes = await StudyCloudAPI.saveShareToCloud(folder.id, {
          fileIds: filesToImport.map(f => f.id).filter(Boolean),
          ...(folder.isPasswordProtected && inputPassword ? { pin: inputPassword } : {}),
        });
        if (saveRes?.success) {
          importFilesToMesFichiers(filesToImport.map(f => ({
            name: f.name,
            size: f.size,
            url: f.url,
            type: f.type,
          })));
          onIncrementDownload(folder.id);
          showToast(
            choice === 'studycloud'
              ? (isAll ? `${filesToImport.length} fichiers enregistrés dans votre espace StudyCloud !` : `"${currentPending.file?.name}" enregistré dans votre espace StudyCloud !`)
              : (isAll ? "Fichiers téléchargés ET enregistrés dans StudyCloud !" : `"${currentPending.file?.name}" téléchargé et enregistré dans StudyCloud !`)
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
      showToast(isAll ? "Téléchargement de l'archive ZIP sur cet appareil lancé !" : `Téléchargement de ${currentPending.file?.name} lancé sur cet appareil !`);
    }
  };

  const formatSize = (bytes: number) => {
    if (bytes === 0) return '0 o';
    const k = 1024;
    const sizes = ['o', 'Ko', 'Mo', 'Go'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  };

  return (
    <div className="min-h-screen bg-[#FDFBF7] text-stone-900 flex flex-col items-center justify-start p-4 md:p-8 relative">
      {/* Toast Notification */}
      {toastMsg && (
        <div className="fixed top-6 left-1/2 -translate-x-1/2 z-[9999999] bg-stone-900 text-white text-xs font-bold px-4 py-3 rounded-2xl shadow-xl flex items-center gap-2.5 animate-fadeIn border-2 border-stone-800">
          <Check className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Top Navbar */}
      <div className="w-full max-w-3xl flex items-center justify-between mb-8 pb-4 border-b-3 border-stone-800">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-orange-500 border-2 border-stone-800 rounded-xl flex items-center justify-center text-white shadow-[3px_3px_0px_0px_#1c1917]">
            <Folder className="w-5 h-5 fill-white" />
          </div>
          <div>
            <h1 className="font-extrabold text-stone-900 text-lg">StudyCloud Share</h1>
            <p className="text-xs text-stone-600">Portail de téléchargement direct étudiant</p>
          </div>
        </div>

        <button
          onClick={onBackToApp}
          className="bg-white hover:bg-stone-100 text-stone-800 font-bold text-xs px-4 py-2.5 rounded-xl border-2 border-stone-800 shadow-[2px_2px_0px_0px_#1c1917] flex items-center gap-2 transition-all cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Accéder à l'application</span>
        </button>
      </div>

      {/* Main Container */}
      <div className="w-full max-w-3xl bg-[#F5F1E9] border-3 border-stone-800 rounded-3xl p-6 md:p-10 shadow-[8px_8px_0px_0px_#1c1917]">
        {!unlocked ? (
          <div className="max-w-md mx-auto py-10 text-center space-y-6">
            <div className="w-16 h-16 bg-amber-100 border-3 border-stone-800 rounded-2xl flex items-center justify-center mx-auto text-amber-700 shadow-[4px_4px_0px_0px_#1c1917]">
              <Lock className="w-8 h-8" />
            </div>
            <div>
              <h2 className="text-2xl font-extrabold text-stone-900 mb-2">Dossier Protégé</h2>
              <p className="text-sm text-stone-600">
                Ce dossier partagé par <span className="font-bold text-stone-800">{folder.author}</span> nécessite un mot de passe pour être consulté et téléchargé.
              </p>
            </div>

            <form onSubmit={handleUnlock} className="space-y-4">
              <input
                type="password"
                required
                value={inputPassword}
                onChange={(e) => setInputPassword(e.target.value)}
                placeholder="Entrez le mot de passe..."
                className="w-full bg-white border-2 border-stone-800 rounded-xl px-4 py-3 text-sm text-stone-900 outline-none font-mono text-center shadow-[3px_3px_0px_0px_#1c1917]"
              />
              {errorMsg && <p className="text-xs font-bold text-red-600">{errorMsg}</p>}
              <button
                type="submit"
                className="w-full bg-orange-500 hover:bg-orange-600 text-white font-bold py-3 px-6 rounded-xl border-2 border-stone-800 shadow-[4px_4px_0px_0px_#1c1917] active:translate-x-0.5 active:translate-y-0.5 transition-all cursor-pointer"
              >
                Déverrouiller le dossier
              </button>
            </form>
          </div>
        ) : (
          <div>
            {/* Header info */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-6 border-b-2 border-stone-300 mb-6">
              <div>
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-xs font-bold px-3 py-1 bg-orange-100 border-2 border-stone-800 rounded-lg text-orange-700 shadow-[2px_2px_0px_0px_#1c1917]">
                    {folder.category}
                  </span>
                  <span className="text-xs font-mono text-stone-600 font-medium">
                    {formatSize(folder.totalSize)} • {unlockedFiles.length} fichiers
                  </span>
                </div>
                <h2 className="text-2xl md:text-3xl font-extrabold text-stone-900 mb-2">{folder.title}</h2>
                <p className="text-sm text-stone-600 leading-relaxed">{folder.description}</p>
                <div className="flex items-center gap-2 mt-3 text-xs text-stone-500 font-medium">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  <span>Partagé par <strong className="text-stone-800">{folder.author}</strong> • Sécurisé et vérifié</span>
                </div>
              </div>

              {/* Download all button - Ouvre le modal de destination si autorisé par le propriétaire */}
              {isDownloadAllowed ? (
                <button
                  onClick={() => setPendingDownload({ type: 'all' })}
                  disabled={zipping}
                  className="bg-orange-500 hover:bg-orange-600 text-white font-bold text-sm px-6 py-4 rounded-2xl border-3 border-stone-800 shadow-[4px_4px_0px_0px_#1c1917] active:translate-x-0.5 active:translate-y-0.5 transition-all flex items-center justify-center gap-2 shrink-0 disabled:opacity-50 cursor-pointer"
                >
                  <Package className="w-5 h-5" />
                  <span>{zipping ? 'Création de l\'archive...' : 'Télécharger tout (.ZIP)'}</span>
                </button>
              ) : (
                <div className="bg-stone-200/80 text-stone-700 font-bold text-xs px-4 py-3 rounded-2xl border-2 border-stone-700 flex items-center gap-2 shrink-0">
                  <Lock className="w-4 h-4 text-stone-600" />
                  <span>Consultation uniquement (téléchargement désactivé)</span>
                </div>
              )}
            </div>

            {/* Files list */}
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-stone-700 mb-3">
                {isDownloadAllowed
                  ? `Fichiers disponibles en téléchargement direct (${unlockedFiles.length})`
                  : `Fichiers partagés en lecture seule (${unlockedFiles.length})`}
              </h3>
              <div className="space-y-3">
                {unlockedFiles.map((file) => (
                  <div
                    key={file.id}
                    className="bg-white border-3 border-stone-800 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-[3px_3px_0px_0px_#1c1917] hover:shadow-[4px_4px_0px_0px_#1c1917] transition-all"
                  >
                    <div className="flex items-center gap-3.5 truncate">
                      {/\.(jpe?g|png|webp|gif|svg)$/i.test(file.name) && file.url && !brokenImages[file.id] ? (
                        <div className="w-11 h-11 bg-stone-100 border-2 border-stone-800 rounded-xl overflow-hidden shrink-0">
                          <img
                            src={file.url}
                            alt={file.name}
                            className="w-full h-full object-cover"
                            loading="lazy"
                            onError={() => setBrokenImages((prev) => ({ ...prev, [file.id]: true }))}
                          />
                        </div>
                      ) : (
                        <div className="w-11 h-11 bg-orange-50 border-2 border-stone-800 rounded-xl flex items-center justify-center text-orange-600 shrink-0">
                          <FileIconBadge fileName={file.name} size={26} />
                        </div>
                      )}
                      <div className="truncate">
                        <p className="text-sm font-bold text-stone-900 truncate">{file.name}</p>
                        <p className="text-xs text-stone-500 font-mono">
                          {formatSize(file.size)} • {isDownloadAllowed ? 'Téléchargement instantané' : 'Lecture seule'}
                        </p>
                      </div>
                    </div>

                    {isDownloadAllowed ? (
                      <button
                        onClick={() => setPendingDownload({ type: 'single', file })}
                        className="bg-[#F5F1E9] hover:bg-orange-100 text-stone-900 font-bold text-xs px-4 py-2.5 rounded-xl border-2 border-stone-800 shadow-[2px_2px_0px_0px_#1c1917] flex items-center justify-center gap-2 active:translate-x-0.5 active:translate-y-0.5 transition-all shrink-0 cursor-pointer"
                      >
                        <Download className="w-4 h-4 text-orange-600" />
                        <span>Télécharger</span>
                      </button>
                    ) : (
                      <span className="text-[11px] font-bold text-stone-500 px-3 py-1.5 rounded-lg bg-stone-100 border border-stone-300 shrink-0">
                        Téléchargement désactivé
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-8 pt-6 border-t-2 border-stone-300 text-center space-y-1.5">
              <p className="text-xs text-stone-500">
                StudyCloud Share • Service de partage direct édité par DKD Technologies
              </p>
              <div className="flex items-center justify-center gap-2 text-[11px] text-stone-400">
                <a
                  href={getLegalPortalUrl('cgu')}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline hover:text-stone-700 transition-colors cursor-pointer"
                >
                  Conditions d'utilisation & Confidentialité
                </a>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Modal interactif : Choisir où enregistrer (Appareil, StudyCloud, ou les deux) */}
      <DownloadDestinationModal
        isOpen={Boolean(pendingDownload)}
        onClose={() => setPendingDownload(null)}
        title={pendingDownload?.type === 'all' ? folder.title : pendingDownload?.file?.name}
        filesCount={pendingDownload?.type === 'all' ? unlockedFiles.length : 1}
        onConfirm={handleConfirmDestination}
      />
    </div>
  );
};
