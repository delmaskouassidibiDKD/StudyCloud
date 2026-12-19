import React, { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  RotateCw,
  Upload,
  X,
} from 'lucide-react';
import { DriveProUploadTask, formatDriveBytes } from './types';

export const DriveProUploadManager: React.FC<{
  tasks: DriveProUploadTask[];
  onCancelTask: (id: string) => void;
  onRetryTask: (id: string) => void;
  onDismissCompleted: () => void;
  onCloseAll: () => void;
}> = ({ tasks, onCancelTask, onRetryTask, onDismissCompleted, onCloseAll }) => {
  const [collapsed, setCollapsed] = useState(false);

  if (tasks.length === 0) return null;

  const activeCount = tasks.filter((t) => t.status === 'queued' || t.status === 'uploading' || t.status === 'verifying').length;
  const doneCount = tasks.filter((t) => t.status === 'done').length;
  const errorCount = tasks.filter((t) => t.status === 'error').length;

  const headerTitle =
    activeCount > 0
      ? `Téléversement en cours (${activeCount}/${tasks.length})`
      : errorCount > 0 && doneCount > 0
      ? `Partiellement terminé (${doneCount} réussi, ${errorCount} échec)`
      : errorCount > 0
      ? `${errorCount} échec(s) de téléversement`
      : `${doneCount} fichier(s) enregistré(s) sur le cloud`;

  return (
    <div className="fixed bottom-4 right-4 z-[85] w-[min(390px,calc(100vw-2rem))] rounded-2xl bg-[#121826] border border-white/[0.08] shadow-2xl overflow-hidden">
      <div className="flex items-center justify-between px-3.5 py-2.5 bg-[#0F1420] border-b border-white/[0.08]">
        <div className="flex items-center gap-2 min-w-0">
          {activeCount > 0 ? (
            <Loader2 className="w-4 h-4 text-orange-400 animate-spin shrink-0" />
          ) : errorCount > 0 ? (
            <AlertCircle className="w-4 h-4 text-[#E85E55] shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-[#18C76A] shrink-0" />
          )}
          <span className="text-[12.5px] font-semibold text-[#F3F6FB] truncate">{headerTitle}</span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            aria-label={collapsed ? 'Déplier' : 'Réduire'}
            className="p-1 rounded text-[#7C8BA3] hover:text-[#F3F6FB] hover:bg-[#232F46] cursor-pointer"
          >
            {collapsed ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
          {activeCount === 0 && (
            <button
              type="button"
              onClick={onCloseAll}
              aria-label="Fermer le gestionnaire d'uploads"
              className="p-1 rounded text-[#7C8BA3] hover:text-[#F3F6FB] hover:bg-[#232F46] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {!collapsed && (
        <div className="max-h-64 overflow-y-auto divide-y divide-white/[0.06]/70">
          {tasks.map((t) => (
            <div key={t.id} className="px-3.5 py-2.5 text-[12px]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#F3F6FB] font-medium truncate" title={t.name}>
                  {t.name}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  {(t.status === 'uploading' || t.status === 'queued') && (
                    <button
                      type="button"
                      onClick={() => onCancelTask(t.id)}
                      className="text-[11px] text-[#9CA9BE] hover:text-[#FCA5A5] cursor-pointer"
                    >
                      Annuler
                    </button>
                  )}
                  {(t.status === 'error' || t.status === 'cancelled') && (
                    <button
                      type="button"
                      onClick={() => onRetryTask(t.id)}
                      className="inline-flex items-center gap-1 text-[11px] text-orange-400 hover:underline cursor-pointer"
                    >
                      <RotateCw className="w-3 h-3" />
                      <span>Réessayer</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between text-[11px] text-[#7C8BA3] mt-1">
                <span>
                  {formatDriveBytes(t.sizeBytes)}
                  {t.status === 'uploading' && t.speedBps > 0 ? ` · ${formatDriveBytes(t.speedBps)}/s` : ''}
                </span>
                <span>
                  {t.status === 'queued' && 'En attente'}
                  {t.status === 'uploading' && `${t.progress}%`}
                  {t.status === 'verifying' && 'Confirmation serveur…'}
                  {t.status === 'done' && <span className="text-[#18C76A]">Confirmé</span>}
                  {t.status === 'cancelled' && <span className="text-[#9CA9BE]">Annulé</span>}
                  {t.status === 'error' && <span className="text-[#E85E55]">Échec</span>}
                </span>
              </div>

              {(t.status === 'uploading' || t.status === 'verifying') && (
                <div className="h-1.5 w-full rounded-full bg-[#0B0F17] overflow-hidden mt-1.5">
                  <div
                    className="h-full bg-[#F97316] transition-all duration-150"
                    style={{ width: `${Math.max(4, t.progress)}%` }}
                  />
                </div>
              )}

              {t.status === 'error' && t.error && (
                <p className="mt-1 text-[11px] text-[#FCA5A5] leading-snug">{t.error}</p>
              )}
            </div>
          ))}
        </div>
      )}

      {!collapsed && doneCount > 0 && activeCount > 0 && (
        <div className="px-3.5 py-1.5 bg-[#0F1420] border-t border-white/[0.08] flex justify-end">
          <button
            type="button"
            onClick={onDismissCompleted}
            className="text-[11px] text-[#9CA9BE] hover:text-[#F3F6FB] cursor-pointer"
          >
            Masquer les terminés
          </button>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// MODALE DE RÉSOLUTION DE COLLISION DE NOMS AVANT UPLOAD
// ============================================================================

export const DriveProCollisionModal: React.FC<{
  collisions: string[];
  onChoice: (choice: 'replace' | 'keep_both' | 'cancel') => void;
}> = ({ collisions, onChoice }) => {
  if (collisions.length === 0) return null;

  return (
    <div className="fixed inset-0 z-[98] bg-black/70 flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-[#121826] border border-white/[0.08] shadow-2xl p-5">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-2xl bg-[#F4B94F]/15 border border-[#F4B94F]/35 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5 text-[#F4B94F]" />
          </div>
          <div className="min-w-0">
            <h3 className="text-[15px] font-semibold text-[#F3F6FB]">
              {collisions.length > 1
                ? `${collisions.length} fichiers portent déjà le même nom`
                : `Le fichier « ${collisions[0]} » existe déjà`}
            </h3>
            <p className="text-[12.5px] text-[#9CA9BE] mt-1 leading-relaxed">
              Choisissez comment traiter {collisions.length > 1 ? 'ces fichiers' : 'ce fichier'} dans le dossier courant :
            </p>
            {collisions.length > 1 && (
              <ul className="mt-2 max-h-24 overflow-y-auto text-[11.5px] text-[#CBD5E1] bg-[#0B0F17] border border-white/[0.08] rounded p-2 space-y-0.5">
                {collisions.slice(0, 8).map((c) => (
                  <li key={c} className="truncate">• {c}</li>
                ))}
                {collisions.length > 8 && <li className="text-[#7C8BA3]">+{collisions.length - 8} autres</li>}
              </ul>
            )}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2 mt-5">
          <button
            type="button"
            onClick={() => onChoice('cancel')}
            className="h-9 px-3.5 rounded-xl bg-[#0F1420] hover:bg-[#1D273B] border border-white/[0.08] text-[12.5px] text-[#CBD5E1] cursor-pointer"
          >
            Annuler
          </button>
          <button
            type="button"
            onClick={() => onChoice('keep_both')}
            className="h-9 px-3.5 rounded-xl bg-[#151D2C] hover:bg-[#1F2A40] border border-[#364B5A] text-[12.5px] text-[#F3F6FB] font-medium cursor-pointer"
          >
            Conserver les deux
          </button>
          <button
            type="button"
            onClick={() => onChoice('replace')}
            className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-xl bg-[#F97316] hover:bg-[#FB923C] text-white text-[12.5px] font-medium cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Remplacer (nouvelle version)</span>
          </button>
        </div>
      </div>
    </div>
  );
};
