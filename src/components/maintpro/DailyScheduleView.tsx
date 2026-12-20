import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eraser,
  FileDown,
  Mic,
  Pause,
  Pencil,
  Play,
  Plus,
  Search,
  ShieldCheck,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  MaintAsset,
  MaintProState,
  MaintTask,
  TaskPriority,
  TaskStatus,
  addDaysIso,
  formatDuration,
  formatFcfa,
  formatFrDate,
  formatIsoDate,
  formatShortFrDate,
} from './types';
import { exportDailySchedulePdf } from '../../utils/maintproExport';

interface DailyScheduleViewProps {
  state: MaintProState;
  selectedDate: string;
  onChangeDate: (dateIso: string) => void;
  onAddTask: (task: Omit<MaintTask, 'id' | 'createdAt'>) => void;
  onUpdateTask: (taskId: string, patch: Partial<MaintTask>) => void;
  onToggleTaskResolved: (taskId: string) => void;
  onDeleteTask: (taskId: string) => void;
  onClearDayTasks: (dateIso: string, mode: 'RESOLVED_ONLY' | 'ALL_FOR_DAY') => void;
  onConsumeTaskPart?: (
    taskId: string,
    payload: { stockPartId: string; quantity: number; technicianName?: string; reason?: string }
  ) => Promise<boolean>;
  onUploadTaskPhoto: (taskId: string, label: 'Avant' | 'Après' | 'Constat', dataUrl: string) => Promise<boolean>;
  onDeleteTaskPhoto: (taskId: string, photoId: string) => Promise<void>;
  onUploadTaskVoice: (taskId: string, dataUrl: string, durationSec: number) => Promise<boolean>;
  onDeleteTaskVoice: (taskId: string) => Promise<void>;
  activeDetailTaskId: string | null;
  onSelectDetailTaskId: (id: string | null) => void;
  onToast: (msg: string) => void;
}

type FilterMode = 'ALL' | 'OPEN' | 'CARRIED' | 'RESOLUE';

async function compressImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 1280;
        let w = img.width;
        let h = img.height;
        if (w > maxDim || h > maxDim) {
          const ratio = Math.min(maxDim / w, maxDim / h);
          w = Math.round(w * ratio);
          h = Math.round(h * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(String(reader.result));
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.8));
      };
      img.onerror = reject;
      img.src = String(reader.result);
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export const DailyScheduleView: React.FC<DailyScheduleViewProps> = ({
  state,
  selectedDate,
  onChangeDate,
  onAddTask,
  onUpdateTask,
  onToggleTaskResolved,
  onDeleteTask,
  onClearDayTasks,
  onConsumeTaskPart,
  onUploadTaskPhoto,
  onDeleteTaskPhoto,
  onUploadTaskVoice,
  onDeleteTaskVoice,
  activeDetailTaskId,
  onSelectDetailTaskId,
  onToast,
}) => {
  const todayIso = useMemo(() => formatIsoDate(new Date()), []);
  const yesterdayIso = useMemo(() => addDaysIso(todayIso, -1), [todayIso]);
  const tomorrowIso = useMemo(() => addDaysIso(todayIso, 1), [todayIso]);

  const [filterMode, setFilterMode] = useState<FilterMode>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmClearMode, setConfirmClearMode] = useState<'RESOLVED_ONLY' | 'ALL_FOR_DAY' | null>(null);
  const [consumePartId, setConsumePartId] = useState('');
  const [consumeQty, setConsumeQty] = useState('1');
  const [consumingPart, setConsumingPart] = useState(false);

  // Formulaire d'ajout rapide intégré au-dessus du tableau
  const [isQuickAddOpen, setIsQuickAddOpen] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [formAssetId, setFormAssetId] = useState<string>(state.assets[0]?.id || '');
  const [formCustomMachine, setFormCustomMachine] = useState('');
  const [formTitle, setFormTitle] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formDueDate, setFormDueDate] = useState(selectedDate);
  const [formPriority, setFormPriority] = useState<TaskPriority>('NORMALE');
  const [formTechId, setFormTechId] = useState<string>(state.team[0]?.id || '');
  const [formCost, setFormCost] = useState<string>('0');

  // Enregistrement vocal dans la fiche d'exécution
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);

  // Tick horloge pour le chronomètre en cours
  const [, setClockTick] = useState(0);
  const hasRunningTimer = state.tasks.some((t) => t.timerRunning);
  useEffect(() => {
    if (!hasRunningTimer) return;
    const id = window.setInterval(() => setClockTick((v) => v + 1), 1000);
    return () => window.clearInterval(id);
  }, [hasRunningTimer]);

  useEffect(() => {
    if (!editingTaskId) {
      setFormDueDate(selectedDate);
    }
  }, [selectedDate, editingTaskId]);

  useEffect(() => {
    if (!formAssetId && state.assets[0]?.id) setFormAssetId(state.assets[0].id);
    if (!formTechId && state.team[0]?.id) setFormTechId(state.team[0].id);
  }, [state.assets, state.team, formAssetId, formTechId]);

  const teamMap = useMemo(
    () => Object.fromEntries(state.team.map((m) => [m.id, m.name])),
    [state.team]
  );

  /**
   * Cœur du report automatique :
   * Sur l'emploi du temps du jour `selectedDate`, on affiche :
   *  1. Toutes les pannes/activités créées pour `selectedDate`
   *  2. Toutes les pannes des jours PRÉCÉDENTS (`scheduledDate < selectedDate`) qui ne sont PAS encore résolues
   *     (ou qui ont été résolues exactement ce jour-là `completedDate === selectedDate`).
   */
  const dayRows = useMemo(() => {
    return state.tasks
      .filter((t) => {
        if (t.scheduledDate === selectedDate) return true;
        if (t.scheduledDate < selectedDate) {
          if (t.status !== 'RESOLUE') return true;
          if (t.completedDate === selectedDate) return true;
        }
        return false;
      })
      .map((t) => ({
        ...t,
        isCarriedOver: t.scheduledDate < selectedDate,
      }))
      .sort((a, b) => {
        if (a.status === 'RESOLUE' && b.status !== 'RESOLUE') return 1;
        if (a.status !== 'RESOLUE' && b.status === 'RESOLUE') return -1;
        if (a.isCarriedOver && !b.isCarriedOver) return -1;
        if (!a.isCarriedOver && b.isCarriedOver) return 1;
        const prioWeight = { URGENTE: 0, HAUTE: 1, NORMALE: 2 };
        return prioWeight[a.priority] - prioWeight[b.priority];
      });
  }, [state.tasks, selectedDate]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return dayRows.filter((row) => {
      if (filterMode === 'OPEN' && row.status === 'RESOLUE') return false;
      if (filterMode === 'CARRIED' && (!row.isCarriedOver || row.status === 'RESOLUE')) return false;
      if (filterMode === 'RESOLUE' && row.status !== 'RESOLUE') return false;
      if (q) {
        const techs = row.technicianIds.map((id) => teamMap[id] || '').join(' ').toLowerCase();
        return (
          row.assetName.toLowerCase().includes(q) ||
          row.title.toLowerCase().includes(q) ||
          techs.includes(q)
        );
      }
      return true;
    });
  }, [dayRows, filterMode, searchQuery, teamMap]);

  const totalForDay = dayRows.length;
  const resolvedCount = dayRows.filter((r) => r.status === 'RESOLUE').length;
  const carriedCount = dayRows.filter((r) => r.isCarriedOver && r.status !== 'RESOLUE').length;

  const openCreateForm = () => {
    setEditingTaskId(null);
    setFormAssetId(state.assets[0]?.id || 'CUSTOM');
    setFormCustomMachine('');
    setFormTitle('');
    setFormDescription('');
    setFormDueDate(selectedDate);
    setFormPriority('NORMALE');
    setFormTechId(state.team[0]?.id || '');
    setFormCost('0');
    setIsQuickAddOpen(true);
  };

  const openEditForm = (task: MaintTask) => {
    setEditingTaskId(task.id);
    const matchingAsset = state.assets.find((a) => a.id === task.assetId);
    if (matchingAsset) {
      setFormAssetId(matchingAsset.id);
      setFormCustomMachine('');
    } else {
      setFormAssetId('CUSTOM');
      setFormCustomMachine(task.assetName);
    }
    setFormTitle(task.title);
    setFormDescription(task.description);
    setFormDueDate(task.dueDate);
    setFormPriority(task.priority);
    setFormTechId(task.technicianIds[0] || '');
    setFormCost(String(task.estimatedCostFcfa || 0));
    setIsQuickAddOpen(true);
  };

  const handleSubmitForm = (e: React.FormEvent) => {
    e.preventDefault();
    const asset: MaintAsset | undefined = state.assets.find((a) => a.id === formAssetId);
    const assetName = asset ? asset.name : formCustomMachine.trim();
    if (!assetName || !formTitle.trim()) {
      onToast('Veuillez renseigner la machine et la panne ou activité.');
      return;
    }

    if (editingTaskId) {
      onUpdateTask(editingTaskId, {
        assetId: asset ? asset.id : 'custom',
        assetName,
        title: formTitle.trim(),
        description: formDescription.trim(),
        dueDate: formDueDate || selectedDate,
        priority: formPriority,
        technicianIds: formTechId ? [formTechId] : [],
        estimatedCostFcfa: Number(formCost) || 0,
      });
      onToast('Ligne mise à jour dans le programme.');
    } else {
      onAddTask({
        scheduledDate: selectedDate,
        dueDate: formDueDate || selectedDate,
        assetId: asset ? asset.id : 'custom',
        assetName,
        title: formTitle.trim(),
        description: formDescription.trim(),
        priority: formPriority,
        status: 'A_FAIRE',
        technicianIds: formTechId ? [formTechId] : [],
        hseChecks: {},
        timerRunning: false,
        elapsedSeconds: 0,
        downtimeMinutes: 0,
        estimatedCostFcfa: Number(formCost) || 0,
        photos: [],
      });
      onToast(`Ajouté au programme du ${formatFrDate(selectedDate)}.`);
    }
    setIsQuickAddOpen(false);
    setEditingTaskId(null);
  };

  const activeTask = useMemo(
    () => state.tasks.find((t) => t.id === activeDetailTaskId) || null,
    [state.tasks, activeDetailTaskId]
  );

  const getLiveSeconds = (task: MaintTask) => {
    if (!task.timerRunning || !task.timerStartedAt) return task.elapsedSeconds;
    return task.elapsedSeconds + Math.max(0, Math.floor((Date.now() - task.timerStartedAt) / 1000));
  };

  const handleToggleTimer = (task: MaintTask) => {
    const allHseDone = state.settings.hseChecklist.every((item) => task.hseChecks[item]);
    if (!task.timerRunning && !allHseDone) {
      onToast('Validez la check-list sécurité HSE avant de lancer le chronomètre.');
      return;
    }
    if (task.timerRunning) {
      const totalSec = getLiveSeconds(task);
      onUpdateTask(task.id, {
        timerRunning: false,
        timerStartedAt: undefined,
        elapsedSeconds: totalSec,
        downtimeMinutes: Math.max(task.downtimeMinutes, Math.ceil(totalSec / 60)),
      });
    } else {
      onUpdateTask(task.id, {
        timerRunning: true,
        timerStartedAt: Date.now(),
        status: task.status === 'A_FAIRE' ? 'EN_COURS' : task.status,
      });
    }
  };

  const handleAddPhoto = async (task: MaintTask, label: 'Avant' | 'Après', file?: File) => {
    if (!file) return;
    if (task.photos.length >= 5) {
      onToast('Maximum 5 photos par intervention.');
      return;
    }
    try {
      const dataUrl = await compressImageFile(file);
      const ok = await onUploadTaskPhoto(task.id, label, dataUrl);
      if (ok) {
        onToast(`Photo "${label}" enregistrée.`);
      }
    } catch {
      onToast('Impossible de charger cette image.');
    }
  };

  const handleStartVoiceRecording = async (task: MaintTask) => {
    if (!navigator.mediaDevices?.getUserMedia) {
      onToast('Micro indisponible sur cet appareil.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      let capturedSec = 1;
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((tr) => tr.stop());
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const reader = new FileReader();
        reader.onloadend = async () => {
          const ok = await onUploadTaskVoice(task.id, String(reader.result), Math.max(1, capturedSec));
          if (ok) {
            onToast('Note vocale enregistrée.');
          }
        };
        reader.readAsDataURL(blob);
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecordSeconds(0);
      setIsRecording(true);
      recordTimerRef.current = window.setInterval(() => {
        capturedSec += 1;
        setRecordSeconds((s) => s + 1);
      }, 1000);
    } catch {
      onToast('Autorisation microphone refusée.');
    }
  };

  const handleStopVoiceRecording = () => {
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    mediaRecorderRef.current?.stop();
    setIsRecording(false);
  };

  const handleExportPdf = async () => {
    try {
      await exportDailySchedulePdf({
        dateIso: selectedDate,
        tasks: dayRows,
        settings: state.settings,
        teamMap,
      });
      onToast('PDF du programme journalier téléchargé.');
    } catch {
      onToast('Erreur lors de la génération du PDF.');
    }
  };

  return (
    <div className="space-y-4">
      {/* Barre d'emploi du temps par journée (Hier / Aujourd'hui / Demain / Calendrier) */}
      <div className="p-3.5 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700/90 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onChangeDate(addDaysIso(selectedDate, -1))}
            className="w-8 h-8 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#161f33] hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-200 cursor-pointer"
            title="Jour précédent"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <div className="inline-flex items-center p-0.5 rounded-md bg-slate-100 dark:bg-[#0b1120] border border-slate-200 dark:border-slate-700">
            {[
              { label: 'Hier', date: yesterdayIso },
              { label: 'Aujourd’hui', date: todayIso },
              { label: 'Demain', date: tomorrowIso },
            ].map((item) => {
              const active = selectedDate === item.date;
              return (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => onChangeDate(item.date)}
                  className={`px-3 py-1.5 rounded text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#0051c3] text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => onChangeDate(addDaysIso(selectedDate, 1))}
            className="w-8 h-8 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#161f33] hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-200 cursor-pointer"
            title="Jour suivant"
          >
            <ChevronRight className="w-4 h-4" />
          </button>

          <label className="relative inline-flex items-center gap-1.5 px-2.5 h-8 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#161f33] text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer">
            <Calendar className="w-3.5 h-3.5 text-[#0051c3] dark:text-blue-400 shrink-0" />
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => e.target.value && onChangeDate(e.target.value)}
              className="bg-transparent outline-none text-xs font-semibold tabular-nums cursor-pointer"
            />
          </label>
        </div>

        {/* Compteurs du jour + boutons d'action */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-600 dark:text-slate-300 tabular-nums mr-1">
            <strong className="text-slate-900 dark:text-white">
              {resolvedCount}/{totalForDay}
            </strong>{' '}
            résolues
            {carriedCount > 0 && (
              <>
                {' '}
                · <strong className="text-amber-700 dark:text-amber-400">{carriedCount}</strong> reportée{carriedCount > 1 ? 's' : ''}
              </>
            )}
          </span>

          <button
            type="button"
            onClick={openCreateForm}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0051c3] hover:bg-[#00409c] text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Ajouter une panne / activité</span>
          </button>

          <button
            type="button"
            onClick={handleExportPdf}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white dark:bg-[#161f33] hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-600 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            <FileDown className="w-3.5 h-3.5" />
            <span>PDF du jour</span>
          </button>
        </div>
      </div>

      {/* Formulaire d'ajout / édition intégré proprement au-dessus du tableau */}
      {isQuickAddOpen && (
        <form
          onSubmit={handleSubmitForm}
          className="p-4 rounded-lg bg-white dark:bg-[#111827] border border-[#0051c3]/60 dark:border-blue-500/60 space-y-3"
        >
          <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {editingTaskId
                ? 'Modifier cette ligne du programme'
                : `Nouvelle panne ou activité — Journée du ${formatFrDate(selectedDate)}`}
            </h3>
            <button
              type="button"
              onClick={() => {
                setIsQuickAddOpen(false);
                setEditingTaskId(null);
              }}
              className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Machine / Équipement
              </label>
              <select
                value={formAssetId}
                onChange={(e) => setFormAssetId(e.target.value)}
                className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-[#0051c3]"
              >
                {state.assets.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.code})
                  </option>
                ))}
                <option value="CUSTOM">Autre machine (saisie libre)</option>
              </select>
              {formAssetId === 'CUSTOM' && (
                <input
                  type="text"
                  value={formCustomMachine}
                  onChange={(e) => setFormCustomMachine(e.target.value)}
                  placeholder="Nom de la machine..."
                  className="mt-1.5 w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-[#0051c3]"
                />
              )}
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Panne constatée / Activité à faire
              </label>
              <input
                type="text"
                value={formTitle}
                onChange={(e) => setFormTitle(e.target.value)}
                placeholder="Ex : Remplacement courroie, fuite huile vérin, entretien préventif..."
                required
                className="w-full h-9 px-3 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-[#0051c3]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Date de fin prévue
              </label>
              <input
                type="date"
                value={formDueDate}
                onChange={(e) => setFormDueDate(e.target.value)}
                className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-[#0051c3]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Priorité
              </label>
              <select
                value={formPriority}
                onChange={(e) => setFormPriority(e.target.value as TaskPriority)}
                className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-[#0051c3]"
              >
                <option value="NORMALE">Normale</option>
                <option value="HAUTE">Haute</option>
                <option value="URGENTE">Urgente (Arrêt machine)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Technicien affecté
              </label>
              <select
                value={formTechId}
                onChange={(e) => setFormTechId(e.target.value)}
                className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-[#0051c3]"
              >
                <option value="">Non assigné</option>
                {state.team.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Coût estimé ({state.settings.currency})
              </label>
              <input
                type="number"
                min={0}
                value={formCost}
                onChange={(e) => setFormCost(e.target.value)}
                className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs tabular-nums text-slate-900 dark:text-slate-100 outline-none focus:border-[#0051c3]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Détails / Remarques
              </label>
              <input
                type="text"
                value={formDescription}
                onChange={(e) => setFormDescription(e.target.value)}
                placeholder="Observations techniques..."
                className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-[#0051c3]"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setIsQuickAddOpen(false);
                setEditingTaskId(null);
              }}
              className="px-3.5 py-2 rounded-md border border-slate-300 dark:border-slate-600 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-md bg-[#0051c3] hover:bg-[#00409c] text-white text-xs font-semibold cursor-pointer"
            >
              {editingTaskId ? 'Enregistrer les modifications' : 'Ajouter au tableau'}
            </button>
          </div>
        </form>
      )}

      {/* Filtres + Recherche + Actions d'effacement */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-0.5 rounded-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700">
            {(
              [
                { id: 'ALL', label: `Toutes (${totalForDay})` },
                { id: 'OPEN', label: `Non résolues (${totalForDay - resolvedCount})` },
                { id: 'CARRIED', label: `Reportées (${carriedCount})` },
                { id: 'RESOLUE', label: `Résolues (${resolvedCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterMode(tab.id)}
                className={`px-2.5 py-1.5 rounded text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  filterMode === tab.id
                    ? 'bg-[#eff6ff] dark:bg-blue-500/20 text-[#0051c3] dark:text-blue-300'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filtrer machine, panne, technicien..."
              className="h-8 pl-8 pr-3 w-56 sm:w-64 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 outline-none focus:border-[#0051c3]"
            />
          </div>
        </div>

        <div className="flex items-center gap-2">
          {resolvedCount > 0 && (
            <button
              type="button"
              onClick={() => setConfirmClearMode('RESOLVED_ONLY')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer whitespace-nowrap"
            >
              <Eraser className="w-3.5 h-3.5" />
              <span>Effacer les résolues</span>
            </button>
          )}
          {totalForDay > 0 && (
            <button
              type="button"
              onClick={() => setConfirmClearMode('ALL_FOR_DAY')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-red-200 dark:border-red-900/60 bg-white dark:bg-[#111827] hover:bg-red-50 dark:hover:bg-red-950/30 text-xs font-medium text-red-600 dark:text-red-400 cursor-pointer whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Vider ce tableau</span>
            </button>
          )}
        </div>
      </div>

      {/* Confirmation propre inline (zéro window.confirm) */}
      {confirmClearMode && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-300 dark:border-red-800 flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="font-medium text-red-800 dark:text-red-200">
            {confirmClearMode === 'RESOLVED_ONLY'
              ? `Supprimer les ${resolvedCount} ligne(s) cochée(s) comme résolues sur cette journée ?`
              : `Effacer toutes les lignes propres à la journée du ${formatFrDate(selectedDate)} ?`}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirmClearMode(null)}
              className="px-3 py-1.5 rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 font-semibold cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="button"
              onClick={() => {
                onClearDayTasks(selectedDate, confirmClearMode);
                setConfirmClearMode(null);
              }}
              className="px-3 py-1.5 rounded-md bg-red-600 hover:bg-red-700 text-white font-semibold cursor-pointer"
            >
              Confirmer l’effacement
            </button>
          </div>
        </div>
      )}

      {/* GRAND TABLEAU STRUCTURÉ STYLE MOYENNES (Lignes bien tracées, bordures nettes) */}
      <div className="rounded-lg bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-100 dark:bg-[#0d1424] border-b border-slate-300 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200">
                <th className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80 w-12 text-center">
                  Fait
                </th>
                <th className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80 min-w-[170px]">
                  Machine / Équipement
                </th>
                <th className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80 min-w-[240px]">
                  Panne / Activité
                </th>
                <th className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80 min-w-[130px]">
                  Technicien
                </th>
                <th className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80 whitespace-nowrap">
                  Date fin prévue
                </th>
                <th className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80 whitespace-nowrap">
                  Statut
                </th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap w-32">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 text-xs">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 px-4 text-center">
                    <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                      Aucune panne ou activité sur cet emploi du temps ({formatFrDate(selectedDate)})
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      Ajoutez les pannes du jour ou planifiez celles de demain. Les pannes non résolues se reportent automatiquement au jour suivant.
                    </p>
                    <button
                      type="button"
                      onClick={openCreateForm}
                      className="mt-3 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#0051c3] hover:bg-[#00409c] text-white text-xs font-semibold cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Ajouter une première ligne</span>
                    </button>
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => {
                  const isDone = row.status === 'RESOLUE';
                  const isOverdue = !isDone && row.dueDate < todayIso;
                  const techNames = row.technicianIds
                    .map((id) => teamMap[id])
                    .filter(Boolean)
                    .join(', ');
                  return (
                    <tr
                      key={row.id}
                      className={`hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors ${
                        isDone ? 'bg-slate-50/60 dark:bg-slate-900/40 text-slate-500' : ''
                      }`}
                    >
                      {/* Case à cocher Fait */}
                      <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-800 text-center align-middle">
                        <button
                          type="button"
                          onClick={() => onToggleTaskResolved(row.id)}
                          aria-label={isDone ? 'Décocher' : 'Cocher comme résolue'}
                          className={`mx-auto w-5 h-5 rounded border flex items-center justify-center transition-colors cursor-pointer ${
                            isDone
                              ? 'bg-emerald-600 border-emerald-600 text-white'
                              : 'bg-white dark:bg-[#0b1120] border-slate-400 dark:border-slate-500 hover:border-[#0051c3]'
                          }`}
                        >
                          {isDone && <Check className="w-3.5 h-3.5 stroke-[2.8]" />}
                        </button>
                      </td>

                      {/* Machine */}
                      <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-800 align-middle">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {row.assetName}
                        </div>
                        {row.isCarriedOver && !isDone && (
                          <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 mt-0.5">
                            Reportée du {formatShortFrDate(row.scheduledDate)}
                          </div>
                        )}
                      </td>

                      {/* Panne / Activité */}
                      <td
                        onClick={() => onSelectDetailTaskId(row.id)}
                        className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-800 align-middle cursor-pointer"
                      >
                        <div className={`font-medium text-slate-900 dark:text-slate-100 ${isDone ? 'line-through text-slate-500 dark:text-slate-400' : ''}`}>
                          {row.title}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-1.5 tabular-nums">
                          {row.priority === 'URGENTE' && (
                            <span className="font-semibold text-red-600 dark:text-red-400">Urgente</span>
                          )}
                          {row.priority === 'HAUTE' && (
                            <span className="font-semibold text-amber-700 dark:text-amber-400">Priorité haute</span>
                          )}
                          {row.priority === 'NORMALE' && <span>Normale</span>}
                          {(row.elapsedSeconds > 0 || row.timerRunning) && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className={row.timerRunning ? 'text-[#0051c3] dark:text-blue-400 font-semibold' : ''}>
                                Chrono {formatDuration(getLiveSeconds(row))}
                              </span>
                            </>
                          )}
                          {row.photos.length > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{row.photos.length} photo(s)</span>
                            </>
                          )}
                        </div>
                      </td>

                      {/* Technicien */}
                      <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-800 align-middle text-slate-700 dark:text-slate-300">
                        {techNames || 'Non assigné'}
                      </td>

                      {/* Date de fin prévue */}
                      <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-800 align-middle tabular-nums whitespace-nowrap">
                        <span
                          className={
                            isOverdue
                              ? 'font-bold text-red-600 dark:text-red-400'
                              : 'text-slate-700 dark:text-slate-300'
                          }
                        >
                          {formatFrDate(row.dueDate)}
                        </span>
                        {isOverdue && (
                          <div className="text-[10.5px] font-semibold text-red-600 dark:text-red-400">
                            Dépassée
                          </div>
                        )}
                      </td>

                      {/* Statut inline modifiable */}
                      <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-800 align-middle">
                        <select
                          value={row.status}
                          onChange={(e) => {
                            const nextStatus = e.target.value as TaskStatus;
                            onUpdateTask(row.id, {
                              status: nextStatus,
                              completedDate: nextStatus === 'RESOLUE' || nextStatus === 'CLOTUREE' ? todayIso : undefined,
                              timerRunning:
                                nextStatus === 'RESOLUE' || nextStatus === 'CLOTUREE' || nextStatus === 'BLOQUEE_PIECE' || nextStatus === 'ANNULEE'
                                  ? false
                                  : row.timerRunning,
                            });
                          }}
                          className={`mp-status-select h-7 px-2 rounded-md border text-xs font-semibold outline-none cursor-pointer bg-white dark:bg-[#141E27] ${
                            row.status === 'RESOLUE' || row.status === 'CLOTUREE'
                              ? 'border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-400'
                              : row.status === 'BLOQUEE_PIECE'
                              ? 'border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-400'
                              : row.status === 'EN_COURS'
                              ? 'border-blue-300 dark:border-blue-700 text-[#2457D6] dark:text-blue-400'
                              : 'border-slate-300 dark:border-[#354857] text-slate-700 dark:text-[#E7EDF2]'
                          }`}
                        >
                          <option value="A_PLANIFIER">À planifier</option>
                          <option value="PLANIFIE">Planifié</option>
                          <option value="A_FAIRE">À faire</option>
                          <option value="EN_COURS">En cours</option>
                          <option value="BLOQUEE_PIECE">Attente pièce</option>
                          <option value="EN_ATTENTE_VALIDATION">Terminé à valider</option>
                          <option value="RESOLUE">Résolue</option>
                          <option value="CLOTUREE">Clôturé</option>
                          <option value="ANNULEE">Annulé</option>
                        </select>
                      </td>

                      {/* Actions */}
                      <td className="py-2.5 px-3 align-middle text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onSelectDetailTaskId(row.id)}
                            className="px-2 py-1 rounded border border-slate-300 dark:border-slate-600 hover:border-[#0051c3] text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                            title="Ouvrir fiche d'exécution (Chrono, HSE, Photos, Audio)"
                          >
                            Fiche
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditForm(row)}
                            className="p-1.5 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
                            title="Modifier"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteTask(row.id)}
                            className="p-1.5 rounded hover:bg-red-100 dark:hover:bg-red-950/60 text-red-600 dark:text-red-400 cursor-pointer"
                            title="Supprimer cette ligne"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* FICHE D'EXÉCUTION TERRAIN (HSE + Chronomètre + Pièces Stock + Photos Avant/Après + Note vocale) */}
      {activeTask && (
        <div className="fixed inset-x-0 top-0 bottom-[calc(64px+env(safe-area-inset-bottom,0px))] md:bottom-0 z-[125] bg-slate-950/55 backdrop-blur-[1px] flex items-center justify-end">
          <div className="w-full max-w-xl h-full bg-white dark:bg-[#1B2632] border-l border-slate-300 dark:border-[#293746] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#0051c3] dark:text-blue-400 truncate">
                  {activeTask.assetName}
                </div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                  {activeTask.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onSelectDetailTaskId(null)}
                className="p-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Résumé métadonnées */}
              <div className="text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-x-2 gap-y-1 pb-3 border-b border-slate-200 dark:border-slate-800 tabular-nums">
                <span>Prévue le {formatFrDate(activeTask.scheduledDate)}</span>
                <span aria-hidden="true">·</span>
                <span>Fin prévue le {formatFrDate(activeTask.dueDate)}</span>
                <span aria-hidden="true">·</span>
                <span>Coût estimé : {formatFcfa(activeTask.estimatedCostFcfa, state.settings.currency)}</span>
              </div>

              {activeTask.description && (
                <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                  {activeTask.description}
                </p>
              )}

              {/* Check-list Sécurité HSE */}
              <div className="rounded-lg border border-slate-200 dark:border-slate-700 p-3.5 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <span>Check-list Sécurité HSE (obligatoire avant intervention)</span>
                </div>
                <div className="space-y-2">
                  {state.settings.hseChecklist.map((item) => {
                    const checked =
                      Boolean(activeTask.hseChecks) &&
                      Object.prototype.hasOwnProperty.call(activeTask.hseChecks, item) &&
                      Boolean(activeTask.hseChecks[item]);
                    return (
                      <label
                        key={item}
                        className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            onUpdateTask(activeTask.id, {
                              hseChecks: { ...activeTask.hseChecks, [item]: e.target.checked },
                            })
                          }
                          className="w-4 h-4 rounded accent-[#0051c3] cursor-pointer"
                        />
                        <span>{item}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Chronomètre d'intervention */}
              <div className="rounded-lg border border-slate-200 dark:border-slate-700 p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5" />
                    <span>Chronomètre intervention</span>
                  </div>
                  <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
                    {formatDuration(getLiveSeconds(activeTask))}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleToggleTimer(activeTask)}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-semibold text-white cursor-pointer ${
                      activeTask.timerRunning
                        ? 'bg-amber-600 hover:bg-amber-700'
                        : 'bg-[#0051c3] hover:bg-[#00409c]'
                    }`}
                  >
                    {activeTask.timerRunning ? (
                      <>
                        <Pause className="w-3.5 h-3.5" />
                        <span>Pause</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5" />
                        <span>Démarrer</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Consommation pièces magasin liée à l'OT (stock transactionnel §13) */}
              {onConsumeTaskPart && state.stockParts.length > 0 && (
                <div className="rounded-lg border border-slate-200 dark:border-[#293746] p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-xs font-bold">
                    <span>Sortie pièce du magasin (imputée à cet OT)</span>
                    {Number(activeTask.partsCostFcfa || 0) > 0 && (
                      <span className="text-[11px] text-[#2457D6] dark:text-blue-400 tabular-nums">
                        Pièces : {formatFcfa(activeTask.partsCostFcfa || 0, state.settings.currency)}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={consumePartId}
                      onChange={(e) => setConsumePartId(e.target.value)}
                      className="flex-1 min-w-[160px] h-8 px-2 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs"
                    >
                      <option value="">— Choisir une pièce en stock —</option>
                      {state.stockParts
                        .filter((sp) => sp.quantity > 0)
                        .map((sp) => (
                          <option key={sp.id} value={sp.id}>
                            {sp.reference} — {sp.name} (disp. {sp.quantity})
                          </option>
                        ))}
                    </select>
                    <input
                      type="number"
                      min={1}
                      value={consumeQty}
                      onChange={(e) => setConsumeQty(e.target.value)}
                      className="w-16 h-8 px-2 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs tabular-nums"
                    />
                    <button
                      type="button"
                      disabled={!consumePartId || consumingPart}
                      onClick={async () => {
                        if (!consumePartId) return;
                        setConsumingPart(true);
                        try {
                          const ok = await onConsumeTaskPart(activeTask.id, {
                            stockPartId: consumePartId,
                            quantity: Math.max(1, Number(consumeQty) || 1),
                          });
                          if (ok) {
                            setConsumePartId('');
                            setConsumeQty('1');
                          }
                        } finally {
                          setConsumingPart(false);
                        }
                      }}
                      className="h-8 px-3 rounded-md bg-[#2457D6] hover:bg-[#1D46B3] disabled:opacity-45 text-white text-xs font-semibold cursor-pointer"
                    >
                      Sortir
                    </button>
                  </div>
                </div>
              )}

              {/* Photos Avant / Après */}
              <div className="rounded-lg border border-slate-200 dark:border-slate-700 p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900 dark:text-white">
                    Photos terrain ({activeTask.photos.length}/5)
                  </span>
                  <div className="flex items-center gap-1.5">
                    {(['Avant', 'Après'] as const).map((lbl) => (
                      <label
                        key={lbl}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        <span>Photo {lbl}</span>
                        <input
                          type="file"
                          accept="image/*"
                          capture="environment"
                          className="hidden"
                          onChange={(e) => {
                            handleAddPhoto(activeTask, lbl, e.target.files?.[0]);
                            e.target.value = '';
                          }}
                        />
                      </label>
                    ))}
                  </div>
                </div>

                {activeTask.photos.length > 0 ? (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {activeTask.photos.map((ph) => (
                      <div key={ph.id} className="relative rounded border border-slate-200 dark:border-slate-700 overflow-hidden">
                        <img
                          src={ph.dataUrl}
                          alt={ph.label}
                          className="w-full h-24 object-cover"
                        />
                        <div className="px-2 py-1 text-[10.5px] font-semibold bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-200 flex items-center justify-between">
                          <span>{ph.label} · {ph.createdAt}</span>
                          <button
                            type="button"
                            onClick={() => onDeleteTaskPhoto(activeTask.id, ph.id)}
                            className="text-red-600 cursor-pointer"
                            title="Retirer photo"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Aucune photo ajoutée. Prenez une photo avant/après réparation pour garder une preuve visuelle.
                  </p>
                )}
              </div>

              {/* Note vocale mains libres */}
              <div className="rounded-lg border border-slate-200 dark:border-slate-700 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900 dark:text-white">
                    Note vocale technicien (mains grasses)
                  </span>
                  {!isRecording ? (
                    <button
                      type="button"
                      onClick={() => handleStartVoiceRecording(activeTask)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold cursor-pointer"
                    >
                      <Mic className="w-3.5 h-3.5" />
                      <span>Dicter</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleStopVoiceRecording}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-red-600 text-white text-xs font-semibold cursor-pointer tabular-nums"
                    >
                      <Square className="w-3 h-3 fill-current" />
                      <span>Arrêter ({recordSeconds}s)</span>
                    </button>
                  )}
                </div>

                {activeTask.voiceNoteDataUrl ? (
                  <div className="flex items-center gap-2">
                    <audio controls src={activeTask.voiceNoteDataUrl} className="w-full h-9" />
                    <button
                      type="button"
                      onClick={() => onDeleteTaskVoice(activeTask.id)}
                      className="p-1.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 rounded cursor-pointer"
                      title="Supprimer note vocale"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Enregistrez un compte-rendu oral rapide sans avoir à taper sur l’écran.
                  </p>
                )}
              </div>
            </div>

            {/* Pied de fiche : Clôturer & remettre machine en marche */}
            <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50 dark:bg-[#0b1120]">
              <button
                type="button"
                onClick={() => {
                  onDeleteTask(activeTask.id);
                  onSelectDetailTaskId(null);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Supprimer</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onToggleTaskResolved(activeTask.id);
                  onSelectDetailTaskId(null);
                }}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-md text-xs font-semibold text-white cursor-pointer ${
                  activeTask.status === 'RESOLUE'
                    ? 'bg-slate-600 hover:bg-slate-700'
                    : 'bg-emerald-600 hover:bg-emerald-700'
                }`}
              >
                {activeTask.status === 'RESOLUE' ? (
                  <>
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>Rouvrir cette panne</span>
                  </>
                ) : (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Cocher FAIT & Clôturer</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
