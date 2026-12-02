import React, { useState } from 'react';
import { X, FileText, Download, Check } from 'lucide-react';
import { SharedFolder, SharedFile } from '../types';
import { FileIconBadge } from './FileIconBadge';
import { DownloadDestinationModal, DownloadDestinationChoice } from './DownloadDestinationModal';
import { importFilesToMesFichiers } from '../services/userSync';

interface FolderDetailModalProps {
  folder: SharedFolder;
  onClose: () => void;
  onOpenQR: (folder: SharedFolder) => void;
  setActivePreviewItem?: (item: any) => void;
}

export const FolderDetailModal: React.FC<FolderDetailModalProps> = ({ folder, onClose, setActivePreviewItem }) => {
  const [pendingFile, setPendingFile] = useState<SharedFile | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [brokenImageIds, setBrokenImageIds] = useState<Record<string, boolean>>({});

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3000);
  };

  const executeDeviceDownload = async (file: { name: string; url?: string; size: number }) => {
    if (file.url && (file.url.startsWith('http://') || file.url.startsWith('https://'))) {
      try {
        const res = await fetch(file.url);
        if (!res.ok) {
          showToast(`Impossible de télécharger "${file.name}" : fichier indisponible sur le serveur.`);
          return;
        }
        const blob = await res.blob();
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = file.name;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
        return;
      } catch {
        const a = document.createElement('a');
        a.href = file.url;
        a.download = file.name;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        return;
      }
    }

    if (file.url && (file.url.startsWith('data:') || file.url.startsWith('blob:'))) {
      try {
        const res = await fetch(file.url);
        const b = await res.blob();
        const url = URL.createObjectURL(b);
        const a = document.createElement('a');
        a.href = url;
        a.download = file.name;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1500);
      } catch {
        showToast(`Impossible de télécharger "${file.name}".`);
      }
      return;
    }

    showToast(`Lien de téléchargement indisponible pour "${file.name}".`);
  };

  const handleConfirmDestination = (choice: DownloadDestinationChoice) => {
    if (!pendingFile) return;

    if (choice === 'device' || choice === 'both') {
      executeDeviceDownload(pendingFile);
    }

    if (choice === 'studycloud' || choice === 'both') {
      importFilesToMesFichiers([{
        name: pendingFile.name,
        size: pendingFile.size,
        url: pendingFile.url,
        type: pendingFile.type,
      }]);
    }

    if (choice === 'device') {
      showToast(`Téléchargement de "${pendingFile.name}" lancé sur cet appareil !`);
    } else if (choice === 'studycloud') {
      showToast(`"${pendingFile.name}" enregistré dans votre espace StudyCloud (Mes Fichiers) !`);
    } else {
      showToast(`"${pendingFile.name}" téléchargé et enregistré dans StudyCloud (Mes Fichiers) !`);
    }

    setPendingFile(null);
  };

  const formatSize = (bytes: number) => {
    if (bytes === 0) return '0 o';
    const k = 1024;
    const sizes = ['o', 'Ko', 'Mo', 'Go'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  };

  return (
    <div className="fixed inset-0 md:left-64 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-3 sm:p-4 animate-fadeIn">
      {/* Toast Notification */}
      {toastMsg && (
        <div className="fixed top-6 left-1/2 -translate-x-1/2 z-[9999999] bg-stone-900 text-white text-xs font-bold px-4 py-3 rounded-2xl shadow-xl flex items-center gap-2.5 animate-fadeIn border-2 border-stone-800">
          <Check className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}

      <div className="bg-[#FDFBF7] border-3 border-stone-800 rounded-3xl shadow-[8px_8px_0px_0px_#1c1917] max-w-4xl w-full p-4 sm:p-6 relative flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 sm:pb-4 border-b-2 border-stone-800 mb-4 sm:mb-5 shrink-0">
          <div>
            <h3 className="text-base sm:text-lg font-extrabold text-stone-900">
              {folder.title} ({folder.files.length} fichiers)
            </h3>
            <p className="text-xs text-stone-600 font-medium">
              {folder.description || 'Dossier partagé'}
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-2 bg-white hover:bg-stone-100 text-stone-800 rounded-xl border-2 border-stone-800 shadow-[2px_2px_0px_0px_#1c1917] active:translate-x-0.5 active:translate-y-0.5 transition-all cursor-pointer"
            title="Fermer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Compact Grid with reduced element sizes */}
        <div className="flex-1 overflow-y-auto pr-1 grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2.5 sm:gap-3">
          {folder.files.map((file) => {
            return (
              <div
                key={file.id}
                onClick={() => {
                  if (setActivePreviewItem) {
                    setActivePreviewItem({ ...file, folderName: folder.title });
                  }
                }}
                className="bg-[#2A2B2E] border-2 border-stone-800 rounded-xl p-2 flex flex-col justify-between shadow-sm hover:shadow-md transition-all relative group cursor-pointer select-none"
              >
                <div className="flex-1 w-full h-full flex items-center justify-center overflow-hidden rounded-lg bg-[#1E1F22] relative mb-1.5 aspect-square">
                  {((file as any).isImage || /\.(jpe?g|png|webp|gif|svg)$/i.test(file.name)) && file.url && !brokenImageIds[file.id] ? (
                    <img
                      src={file.url}
                      alt={file.name}
                      className="w-full h-full object-cover"
                      loading="lazy"
                      onError={() => {
                        setBrokenImageIds((prev) => ({ ...prev, [file.id]: true }));
                      }}
                    />
                  ) : (
                    <div className="flex flex-col items-center justify-center text-stone-300">
                      <FileIconBadge fileName={file.name} size={36} />
                    </div>
                  )}

                  {/* Download button top-left */}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setPendingFile(file);
                    }}
                    className="absolute top-1 left-1 w-6 h-6 bg-black/75 hover:bg-black text-orange-400 rounded-full flex items-center justify-center shadow transition-colors cursor-pointer z-10"
                    title="Options de téléchargement"
                  >
                    <Download className="w-3 h-3" />
                  </button>
                </div>

                <div>
                  <p className="text-[10px] font-semibold text-stone-100 truncate" title={file.name}>
                    {file.name}
                  </p>
                  <p className="text-[8px] text-stone-400 font-mono">
                    {formatSize(file.size)}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Modal de destination (Appareil, StudyCloud ou les deux) */}
      <DownloadDestinationModal
        isOpen={Boolean(pendingFile)}
        onClose={() => setPendingFile(null)}
        title={pendingFile?.name}
        filesCount={1}
        onConfirm={handleConfirmDestination}
      />
    </div>
  );
};
