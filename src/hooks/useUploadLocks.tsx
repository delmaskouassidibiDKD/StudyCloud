import React, { useEffect, useState, useMemo } from 'react';
import { Loader2, AlertCircle } from 'lucide-react';
import { UploadQueue, UploadQueueState, UploadTask } from '../services/uploadQueue';

export interface FileUploadLockInfo {
  isLocked: boolean;
  isUploading: boolean;
  isPending: boolean;
  isFailed: boolean;
  progress: number;
  error?: string;
}

const UNLOCKED: FileUploadLockInfo = {
  isLocked: false,
  isUploading: false,
  isPending: false,
  isFailed: false,
  progress: 100,
};

/**
 * Hook global abonné à UploadQueue : indique instantanément pour tout fichier dans StudyCloud
 * s'il est encore en cours de téléversement ou en échec (donc transparent et non cliquable).
 */
export function useUploadLocks() {
  const [queueState, setQueueState] = useState<UploadQueueState>(() => UploadQueue.getState());

  useEffect(() => {
    return UploadQueue.subscribe((next) => setQueueState(next));
  }, []);

  const taskMap = useMemo(() => {
    const map = new Map<string, UploadTask>();
    for (const t of queueState.tasks) {
      if (t.status === 'pending' || t.status === 'uploading' || t.status === 'error') {
        map.set(t.id, t);
      }
    }
    return map;
  }, [queueState.tasks]);

  const getLockInfo = (item?: { id?: string; isUploading?: boolean; isSyncError?: boolean; uploadProgress?: number; uploadError?: string } | null): FileUploadLockInfo => {
    if (!item) return UNLOCKED;
    const task = item.id ? taskMap.get(item.id) : undefined;
    if (task) {
      const isFailed = task.status === 'error';
      const isUploading = task.status === 'uploading';
      const isPending = task.status === 'pending';
      return {
        isLocked: true,
        isUploading,
        isPending,
        isFailed,
        progress: task.progress || 0,
        error: task.error,
      };
    }
    if (item.isSyncError) {
      return {
        isLocked: true,
        isUploading: false,
        isPending: false,
        isFailed: true,
        progress: 0,
        error: item.uploadError,
      };
    }
    if (item.isUploading) {
      return {
        isLocked: true,
        isUploading: true,
        isPending: false,
        isFailed: false,
        progress: typeof item.uploadProgress === 'number' ? item.uploadProgress : 15,
      };
    }
    return UNLOCKED;
  };

  return { taskMap, getLockInfo, isAnyLocked: taskMap.size > 0 };
}

/**
 * Bandeau / superposition compacte affichée sur la carte d'un fichier verrouillé (en cours d'envoi ou échoué).
 */
export const UploadLockOverlay: React.FC<{ lock: FileUploadLockInfo; compact?: boolean }> = ({ lock, compact = false }) => {
  if (!lock.isLocked) return null;

  return (
    <div
      className={`absolute inset-0 z-30 flex flex-col items-center justify-center rounded-[inherit] backdrop-blur-[1.5px] pointer-events-none select-none ${
        lock.isFailed
          ? 'bg-red-950/55 border border-red-500/60'
          : 'bg-slate-950/45'
      }`}
    >
      {lock.isFailed ? (
        <div className="flex flex-col items-center gap-1 px-2 text-center">
          <div className="w-7 h-7 rounded-full bg-red-600/90 text-white flex items-center justify-center shadow-md">
            <AlertCircle className="w-4 h-4" />
          </div>
          {!compact && (
            <span className="text-[10px] font-black text-red-100 bg-red-900/90 px-2 py-0.5 rounded-full border border-red-400/40 shadow-sm">
              Échec d'envoi
            </span>
          )}
        </div>
      ) : (
        <div className="flex flex-col items-center gap-1 px-2 text-center">
          <div className="w-7 h-7 rounded-full bg-slate-900/90 border border-blue-400/50 text-blue-300 flex items-center justify-center shadow-md">
            <Loader2 className="w-4 h-4 animate-spin" />
          </div>
          {!compact && (
            <span className="text-[10px] font-black text-white bg-slate-900/90 px-2 py-0.5 rounded-full border border-white/20 shadow-sm">
              {lock.isPending ? 'En attente...' : `Envoi ${Math.max(1, Math.min(99, lock.progress))}%`}
            </span>
          )}
        </div>
      )}
    </div>
  );
};
