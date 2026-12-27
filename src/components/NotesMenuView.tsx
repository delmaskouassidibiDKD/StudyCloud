import React, { useState, useEffect, useRef } from 'react';
import { useBackHandler } from '../services/backNavigation';
import { ArrowLeft, Plus, X, Trash2, Image as ImageIcon, Pin, Palette, Check } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { triggerDebouncedCloudBackup, getCurrentUserId } from '../services/userSync';
import { StudyCloudAPI } from '../services/api';
import { useNotesQuery } from '../hooks/useCloudQueries';
import { invalidateCloudQueries } from '../services/queryClient';
import { safeLocalStorageSet, safeLocalStorageGet } from '../utils/safeStorage';
import { compressNoteImage } from '../services/imageUtils';
import { IncompatibleFormatModal, IncompatibleAlertInfo } from './IncompatibleFormatModal';
import { validateFilesForMenuAsync, CATEGORY_LABELS, isWhatsAppAudio, isAppFile } from '../services/fileTypeValidator';

interface NotesMenuViewProps {
  onBack: () => void;
}

interface NoteItem {
  id: string;
  title: string;
  content: string;
  createdAt: string;
  isPinned?: boolean;
  color?: string;
  imageUrl?: string;
  date?: string;
}

const COLOR_OPTIONS = [
  { id: 'dark-gray', bg: '#25272C', label: 'Noir/Gris' },
  { id: 'dark-blue', bg: '#1E293B', label: 'Bleu' },
  { id: 'dark-green', bg: '#14532D', label: 'Vert' },
  { id: 'dark-red', bg: '#7F1D1D', label: 'Rouge' },
  { id: 'dark-purple', bg: '#581C87', label: 'Violet' },
  { id: 'amber', bg: '#78350F', label: 'Ambre' },
];

interface DragState {
  note: NoteItem;
  x: number;
  y: number;
  width: number;
  height: number;
  offsetX: number;
  offsetY: number;
}

export const NotesMenuView: React.FC<NotesMenuViewProps> = ({ onBack }) => {
  const userId = getCurrentUserId() || (typeof window !== 'undefined' ? localStorage.getItem('unifolder_user_id') : null) || '';

  // Synchronisation TanStack Query avec Cloudflare D1
  const { data: serverNotes } = useNotesQuery(userId);

  // État local des notes (avec fallback sécurisé sans QuotaExceededError)
  const [notes, setNotes] = useState<NoteItem[]>(() => {
    const saved = safeLocalStorageGet<NoteItem[]>('unifolder_keep_notes', []);
    if (Array.isArray(saved) && saved.length > 0) {
      return saved.map((item: NoteItem) => ({
        ...item,
        color: item.color && item.color !== '#FDFBF7' ? item.color : '#25272C'
      }));
    }
    return [];
  });

  // Écoute de la réinitialisation de session et restauration cloud
  useEffect(() => {
    const handleRestore = () => {
      const saved = safeLocalStorageGet<NoteItem[]>('unifolder_keep_notes', []);
      if (Array.isArray(saved)) {
        setNotes(saved.map((item: NoteItem) => ({
          ...item,
          color: item.color && item.color !== '#FDFBF7' ? item.color : '#25272C'
        })));
      } else {
        setNotes([]);
      }
    };
    window.addEventListener('unifolder_data_restored', handleRestore);
    return () => window.removeEventListener('unifolder_data_restored', handleRestore);
  }, []);

  // Mode: 'list' ou 'editor'
  const [viewMode, setViewMode] = useState<'list' | 'editor'>('list');
  const [activeNote, setActiveNote] = useState<NoteItem | null>(null);
  useBackHandler(Boolean(activeNote), () => setActiveNote(null), 'notes-active-note');
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showColorPicker, setShowColorPicker] = useState(false);

  // Mémorisation de l'état initial lors de l'ouverture pour détecter les changements exacts
  const originalNoteRef = useRef<{
    title: string;
    content: string;
    color: string;
    isPinned: boolean;
    imageUrl?: string;
  } | null>(null);

  // Drag and Drop state
  const [dragState, setDragState] = useState<DragState | null>(null);
  const dragStateRef = useRef<DragState | null>(null);
  const lastSwapTimeRef = useRef<number>(0);
  const lastClickRef = useRef<{ id: string; time: number }>({ id: '', time: 0 });
  const singleClickTimerRef = useRef<any>(null);
  const pointerDownRef = useRef<{
    x: number;
    y: number;
    currentX: number;
    currentY: number;
    note: NoteItem;
    cardRect: DOMRect;
    isDragging: boolean;
  } | null>(null);

  // Formulaire d'édition
  const [editorTitle, setEditorTitle] = useState('');
  const [editorContent, setEditorContent] = useState('');
  const [editorColor, setEditorColor] = useState('#25272C');
  const [editorPinned, setEditorPinned] = useState(false);
  const [editorImage, setEditorImage] = useState<string | undefined>(undefined);

  const imageInputRef = useRef<HTMLInputElement>(null);
  const listContainerRef = useRef<HTMLDivElement>(null);

  // État du modal de sécurité rouge pour formats incompatibles (bloque applications, logiciels, vidéos, etc.)
  const [incompatibleAlertInfo, setIncompatibleAlertInfo] = useState<IncompatibleAlertInfo | null>(null);

  // Mise à jour de l'état local dès que TanStack Query charge les données serveur
  useEffect(() => {
    if (serverNotes && Array.isArray(serverNotes) && viewMode !== 'editor') {
      const mapped: NoteItem[] = serverNotes.map((row: any) => ({
        id: row.id,
        title: row.title || '',
        content: row.content || '',
        color: row.color && row.color !== '#FDFBF7' ? row.color : '#25272C',
        isPinned: Boolean(row.is_pinned),
        imageUrl: row.image_url || undefined,
        createdAt: row.created_at || new Date().toISOString(),
      }));
      setNotes(mapped);
      safeLocalStorageSet('unifolder_keep_notes', mapped);
    }
  }, [serverNotes, viewMode]);

  // Synchronisation ref
  useEffect(() => {
    dragStateRef.current = dragState;
  }, [dragState]);

  // Empêcher le scroll intempestif pendant le drag
  useEffect(() => {
    const preventTouchScroll = (e: TouchEvent) => {
      if (pointerDownRef.current?.isDragging) {
        if (e.cancelable) e.preventDefault();
      }
    };

    window.addEventListener('touchmove', preventTouchScroll, { passive: false });
    return () => {
      window.removeEventListener('touchmove', preventTouchScroll);
    };
  }, []);

  // Curseur paume de saisie globale uniquement pendant le déplacement actif
  useEffect(() => {
    if (dragState) {
      document.body.style.cursor = 'grabbing';
      document.body.style.userSelect = 'none';
    } else {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    }
    return () => {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
  }, [dragState]);

  // Gestion du pointer global pour le réarrangement fluide lors du drag après double-clic
  useEffect(() => {
    const handleGlobalPointerMove = (e: PointerEvent) => {
      const p = pointerDownRef.current;
      if (!p || !p.isDragging) return;

      p.currentX = e.clientX;
      p.currentY = e.clientY;

      setDragState(prev => prev ? { ...prev, x: e.clientX, y: e.clientY } : null);

      if (listContainerRef.current) {
        const container = listContainerRef.current;
        const viewportHeight = window.innerHeight;
        const threshold = 110;
        if (e.clientY > viewportHeight - threshold) {
          container.scrollTop += 12;
        } else if (e.clientY < threshold) {
          container.scrollTop -= 12;
        }
      }

      const now = Date.now();
      if (now - lastSwapTimeRef.current > 160) {
        const element = document.elementFromPoint(e.clientX, e.clientY);
        const cardElement = element?.closest('[data-note-id]');
        if (cardElement) {
          const targetId = cardElement.getAttribute('data-note-id');
          if (targetId && targetId !== p.note.id) {
            const rect = cardElement.getBoundingClientRect();
            const cursorY = e.clientY;

            setNotes(prevNotes => {
              const fromIndex = prevNotes.findIndex(n => n.id === p.note.id);
              const toIndex = prevNotes.findIndex(n => n.id === targetId);
              if (fromIndex < 0 || toIndex < 0) return prevNotes;

              const isMovingDown = fromIndex < toIndex;
              const isMovingUp = fromIndex > toIndex;

              if (isMovingDown && cursorY < rect.top + rect.height * 0.25) {
                return prevNotes;
              }
              if (isMovingUp && cursorY > rect.bottom - rect.height * 0.25) {
                return prevNotes;
              }

              lastSwapTimeRef.current = Date.now();
              const newNotes = [...prevNotes];
              const [movedItem] = newNotes.splice(fromIndex, 1);
              newNotes.splice(toIndex, 0, movedItem);
              safeLocalStorageSet('unifolder_keep_notes', newNotes);
              return newNotes;
            });
          }
        }
      }
    };

    const handleGlobalPointerUp = (e: PointerEvent) => {
      const p = pointerDownRef.current;
      if (p) {
        if (p.isDragging) {
          p.isDragging = false;
          setDragState(null);
        } else {
          // C'était un clic simple (pas de drag) : programmer l'ouverture de la note
          // après un bref délai pour laisser le temps au 2ème clic de survenir s'il s'agit d'un double-clic
          if (singleClickTimerRef.current) {
            clearTimeout(singleClickTimerRef.current);
          }
          const noteToOpen = p.note;
          singleClickTimerRef.current = setTimeout(() => {
            openEditNote(noteToOpen);
            singleClickTimerRef.current = null;
            lastClickRef.current = { id: '', time: 0 };
          }, 280);
        }
      }
      pointerDownRef.current = null;
      setDragState(null);
    };

    window.addEventListener('pointermove', handleGlobalPointerMove);
    window.addEventListener('pointerup', handleGlobalPointerUp);

    return () => {
      window.removeEventListener('pointermove', handleGlobalPointerMove);
      window.removeEventListener('pointerup', handleGlobalPointerUp);
    };
  }, []);

  const handlePointerDownCard = (e: React.PointerEvent, note: NoteItem) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    const cardElem = e.currentTarget as HTMLElement;
    const rect = cardElem.getBoundingClientRect();
    const now = Date.now();
    const isDoubleClick = (lastClickRef.current.id === note.id) && (now - lastClickRef.current.time < 380);

    if (isDoubleClick) {
      // 2ème clic consécutif ("deux fois de manière continue") !
      // Annuler l'ouverture par simple clic
      if (singleClickTimerRef.current) {
        clearTimeout(singleClickTimerRef.current);
        singleClickTimerRef.current = null;
      }
      lastClickRef.current = { id: '', time: 0 };

      // Activer immédiatement le déplacement avec la paume
      const initialDragState: DragState = {
        note,
        x: e.clientX,
        y: e.clientY,
        width: rect.width,
        height: rect.height,
        offsetX: e.clientX - rect.left,
        offsetY: e.clientY - rect.top,
      };

      pointerDownRef.current = {
        x: e.clientX,
        y: e.clientY,
        currentX: e.clientX,
        currentY: e.clientY,
        note,
        cardRect: rect,
        isDragging: true,
      };

      setDragState(initialDragState);
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        try { navigator.vibrate(35); } catch (e) { }
      }
      return;
    }

    // Premier clic : enregistrer le timestamp pour détecter un 2ème clic consécutif
    lastClickRef.current = { id: note.id, time: now };

    pointerDownRef.current = {
      x: e.clientX,
      y: e.clientY,
      currentX: e.clientX,
      currentY: e.clientY,
      note,
      cardRect: rect,
      isDragging: false,
    };
  };

  const openCreateNote = () => {
    setActiveNote(null);
    setEditorTitle('');
    setEditorContent('');
    setEditorColor('#25272C');
    setEditorPinned(false);
    setEditorImage(undefined);
    setShowColorPicker(false);
    originalNoteRef.current = null;
    setViewMode('editor');
  };

  const openEditNote = (note: NoteItem) => {
    setActiveNote(note);
    setEditorTitle(note.title);
    setEditorContent(note.content);
    const initialColor = note.color || '#25272C';
    setEditorColor(initialColor);
    const initialPinned = !!note.isPinned;
    setEditorPinned(initialPinned);
    setEditorImage(note.imageUrl);
    setShowColorPicker(false);

    // Mémoriser l'état d'ouverture pour comparaison lors de la sortie
    originalNoteRef.current = {
      title: note.title,
      content: note.content,
      color: initialColor,
      isPinned: initialPinned,
      imageUrl: note.imageUrl,
    };

    setViewMode('editor');
  };

  /**
   * Sortie du bloc-notes : Détecte précisément s'il y a eu des changements.
   * Si OUI -> Enregistrement / mise à jour dans la base de données D1.
   * Si NON -> Aucun enregistrement superflu dans la base de données.
   */
  const handleSaveAndBack = () => {
    setShowColorPicker(false);

    if (activeNote) {
      // Vérifier s'il y a eu des modifications par rapport à l'ouverture
      const hasChanged =
        !originalNoteRef.current ||
        originalNoteRef.current.title !== editorTitle ||
        originalNoteRef.current.content !== editorContent ||
        originalNoteRef.current.color !== editorColor ||
        originalNoteRef.current.isPinned !== editorPinned ||
        originalNoteRef.current.imageUrl !== editorImage;

      if (hasChanged) {
        const updatedNote: NoteItem = {
          ...activeNote,
          title: editorTitle,
          content: editorContent,
          color: editorColor,
          isPinned: editorPinned,
          imageUrl: editorImage,
        };

        const updatedList = notes.map((n) => (n.id === activeNote.id ? updatedNote : n));
        setNotes(updatedList);
        safeLocalStorageSet('unifolder_keep_notes', updatedList);

        // Mise à jour dans la base de données Cloudflare D1
        StudyCloudAPI.saveNote({
          id: updatedNote.id,
          userId,
          title: updatedNote.title,
          content: updatedNote.content,
          color: updatedNote.color,
          isPinned: updatedNote.isPinned,
          imageUrl: updatedNote.imageUrl,
        })
          .then(() => {
            invalidateCloudQueries.notes();
          })
          .catch((err) => console.error('[Notes] Erreur lors de la mise à jour D1:', err));
      }
      // Si aucun changement : pas d'enregistrement, retour direct
    } else {
      // Création d'une nouvelle note : enregistrer uniquement si du contenu a été saisi
      const hasContent = Boolean(editorTitle.trim() || editorContent.trim() || editorImage);
      if (hasContent) {
        const newNote: NoteItem = {
          id: 'note-' + Date.now() + '-' + Math.random().toString(36).substring(2, 8),
          title: editorTitle,
          content: editorContent,
          color: editorColor,
          isPinned: editorPinned,
          imageUrl: editorImage,
          createdAt: new Date().toISOString(),
        };

        const updatedList = [newNote, ...notes];
        setNotes(updatedList);
        safeLocalStorageSet('unifolder_keep_notes', updatedList);

        // Enregistrement dans la base de données Cloudflare D1
        StudyCloudAPI.saveNote({
          id: newNote.id,
          userId,
          title: newNote.title,
          content: newNote.content,
          color: newNote.color,
          isPinned: newNote.isPinned,
          imageUrl: newNote.imageUrl,
        })
          .then(() => {
            invalidateCloudQueries.notes();
          })
          .catch((err) => console.error('[Notes] Erreur lors de la création D1:', err));
      }
    }

    setViewMode('list');
  };

  const deleteNoteAndSendToTrash = (id: string) => {
    const noteToDelete = notes.find((n) => n.id === id);
    if (noteToDelete) {
      try {
        const trashList = safeLocalStorageGet<any[]>('studycloud_trash_files', []);
        const trashItem = {
          id: noteToDelete.id,
          name: `${noteToDelete.title || 'Note sans titre'}.txt`,
          size: `${Math.max(1, Math.round((noteToDelete.content || '').length / 100))} Ko`,
          date: noteToDelete.date || "Aujourd'hui",
          source: 'Bloc-notes',
          category: 'documents',
          extension: 'txt',
          isNotepad: true,
          content: noteToDelete.content,
        };
        safeLocalStorageSet('studycloud_trash_files', [
          trashItem,
          ...trashList.filter((t: any) => t.id !== id),
        ]);
      } catch { }
    }

    const updated = notes.filter((n) => n.id !== id);
    setNotes(updated);
    safeLocalStorageSet('unifolder_keep_notes', updated);

    // Suppression dans la base de données D1
    StudyCloudAPI.deleteNote(id)
      .then(() => {
        invalidateCloudQueries.notes();
      })
      .catch((e) => console.error('[Notes] Erreur suppression D1:', e));
  };

  const handleDeleteNote = (id: string) => {
    deleteNoteAndSendToTrash(id);
    setViewMode('list');
  };

  // Traitement sécurisé d'une image avec validation binaire stricte (Magic Numbers)
  const processImageFile = async (file: File) => {
    // 1. Validation de sécurité stricte : bloque .exe, .apk, .bat, scripts, vidéos, audios, documents, etc.
    const { validFiles, rejectedFiles } = await validateFilesForMenuAsync([file], 'images');

    if (rejectedFiles.length > 0) {
      const first = rejectedFiles[0];
      const isWa = isWhatsAppAudio(first.file.name, first.file.type);
      const isApp = isAppFile(first.file.name, first.file.type) || first.detectedCategory === 'apps';
      const detectedLabel = isApp 
        ? 'Application (APK / Logiciel)' 
        : isWa 
          ? 'Audio (WhatsApp / Vocal)' 
          : (CATEGORY_LABELS[first.detectedCategory] || first.detectedCategory);

      const dedicated = isApp
        ? 'Applications'
        : first.detectedCategory === 'videos'
          ? 'Vidéos'
          : (first.detectedCategory === 'audio' || isWa)
            ? 'Audio'
            : first.detectedCategory === 'documents'
              ? 'Documents'
              : 'Accueil';

      // Affichage du modal rouge d'incompatibilité au centre de l'écran
      setIncompatibleAlertInfo({
        fileName: first.file.name,
        detectedCategory: detectedLabel,
        menuLabel: 'Bloc-notes',
        dedicatedMenu: dedicated,
        reason: isApp
          ? "Le bouton image du Bloc-notes n'accepte strictement que des images. Pour vos applications et logiciels, utilisez le menu dédié Applications ou le bouton + Importer sur la page d'accueil."
          : `Le bouton image du Bloc-notes n'accepte que des images (PNG, JPEG, WEBP, GIF, SVG...). Les fichiers de type ${detectedLabel} ne sont pas autorisés ici.`,
      });
      return; // Blocage total : aucun upload ni insertion
    }

    if (validFiles.length === 0) return;

    const validFile = validFiles[0];
    try {
      const compressed = await compressNoteImage(validFile, 800, 800, 0.75);
      setEditorImage(compressed);
    } catch (err) {
      const reader = new FileReader();
      reader.onload = (event) => {
        setEditorImage(event.target?.result as string);
      };
      reader.readAsDataURL(validFile);
    }
  };

  // Téléversement d'image via le bouton dédié avec validation de sécurité
  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      if (imageInputRef.current) imageInputRef.current.value = '';
      await processImageFile(file);
    }
  };

  const pinnedNotes = notes.filter((n) => n.isPinned);
  const unpinnedNotes = notes.filter((n) => !n.isPinned);

  // ---------------- RENDER MAIN NOTES LIST VIEW & FULL NOTE EDITOR PAGE ----------------
  return (
    <>
      <div
        style={{ backgroundColor: editorColor }}
        className={`fixed inset-x-0 bottom-[var(--sc-bottom-nav-h)] md:bottom-0 top-[var(--sc-header-h)] md:left-64 w-full md:w-[calc(100%-16rem)] text-white overflow-y-auto flex-col select-none flex ${viewMode === 'editor' ? 'opacity-100 z-30 visible' : 'opacity-0 -z-50 invisible pointer-events-none'}`}
      >
        {/* Floating Fixed Buttons Toolbar */}
        <div className="fixed top-[calc(var(--sc-header-h)+8px)] left-3 right-3 md:left-[17.5rem] md:right-8 flex items-center justify-between z-50 pointer-events-none">
          <button
            onClick={handleSaveAndBack}
            className="pointer-events-auto flex items-center gap-1.5 px-3 py-1.5 bg-white/20 hover:bg-white/30 text-white font-semibold text-xs rounded-xl border border-white/25 backdrop-blur-md shadow-sm transition-all cursor-pointer active:scale-95"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Retour</span>
          </button>

          <div className="pointer-events-auto flex items-center gap-1.5 sm:gap-2 bg-black/40 backdrop-blur-md px-2 py-1 rounded-xl border border-white/10 shadow-lg relative">
            {/* Bouton Épingler */}
            <button
              type="button"
              onClick={() => setEditorPinned((p) => !p)}
              className={`p-1.5 rounded-lg transition-colors cursor-pointer ${editorPinned
                ? 'bg-amber-500 text-stone-900 font-bold shadow-xs'
                : 'text-stone-300 hover:text-white hover:bg-white/10'
                }`}
              title={editorPinned ? 'Détacher la note' : 'Épingler en haut'}
            >
              <Pin className={`w-4 h-4 ${editorPinned ? 'fill-current' : ''}`} />
            </button>

            {/* Bouton Palette de couleurs */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowColorPicker((prev) => !prev)}
                className="p-1.5 rounded-lg text-stone-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                title="Changer la couleur du bloc"
              >
                <Palette className="w-4 h-4" />
              </button>

              {/* Menu déroulant des couleurs */}
              {showColorPicker && (
                <div className="absolute right-0 top-10 z-50 bg-[#1c1917] border-2 border-stone-700 rounded-xl p-2 shadow-2xl flex items-center gap-2">
                  {COLOR_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setEditorColor(opt.bg);
                        setShowColorPicker(false);
                      }}
                      style={{ backgroundColor: opt.bg }}
                      className={`w-6 h-6 rounded-full border-2 transition-transform cursor-pointer ${editorColor === opt.bg
                        ? 'border-white scale-110 shadow-md ring-2 ring-white/50'
                        : 'border-stone-600 hover:scale-105'
                        }`}
                      title={opt.label}
                    />
                  ))}
                </div>
              )}
            </div>

            {/* Bouton Image avec réinitialisation et accept explicite */}
            <button
              type="button"
              onClick={() => {
                if (imageInputRef.current) imageInputRef.current.value = '';
                imageInputRef.current?.click();
              }}
              className="p-1.5 rounded-lg text-stone-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              title="Ajouter une image"
            >
              <ImageIcon className="w-4 h-4" />
            </button>
            <input
              type="file"
              ref={imageInputRef}
              accept="image/*,image/png,image/jpeg,image/jpg,image/webp,image/gif,image/svg+xml"
              className="hidden"
              onChange={handleImageUpload}
            />

            {/* Bouton Supprimer */}
            {activeNote && (
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(true)}
                className="p-1.5 rounded-lg text-red-400 hover:text-red-300 hover:bg-red-500/20 transition-colors cursor-pointer"
                title="Supprimer la note"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Modal Confirmation de Suppression */}
        {showDeleteConfirm && (
          <div
            className="fixed inset-0 z-[9999] bg-black/75 backdrop-blur-xs flex items-center justify-center p-4 animate-fadeIn pointer-events-auto"
            onClick={() => setShowDeleteConfirm(false)}
          >
            <div
              className="bg-[#222326] text-white rounded-2xl p-6 w-full max-w-xs sm:max-w-sm shadow-2xl border-2 border-stone-700 space-y-4 text-center relative"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="w-12 h-12 bg-red-500/20 text-red-400 border border-red-500/40 rounded-full flex items-center justify-center mx-auto">
                <Trash2 className="w-6 h-6" />
              </div>

              <div className="space-y-1.5">
                <h3 className="text-base font-extrabold text-white">Supprimer cette note ?</h3>
                <p className="text-xs text-stone-300 leading-relaxed">
                  Cette action est irrémédiable. Tout le contenu du bloc sera effacé.
                </p>
              </div>

              <div className="flex items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowDeleteConfirm(false)}
                  className="flex-1 py-2.5 bg-stone-800 hover:bg-stone-700 text-stone-200 font-bold text-xs rounded-xl border border-stone-600 transition-colors cursor-pointer active:scale-95"
                >
                  Annuler
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (activeNote) {
                      deleteNoteAndSendToTrash(activeNote.id);
                    }
                    setShowDeleteConfirm(false);
                    setViewMode('list');
                  }}
                  className="flex-1 py-2.5 bg-red-600 hover:bg-red-500 text-white font-bold text-xs rounded-xl shadow-lg border border-red-500 transition-colors cursor-pointer active:scale-95"
                >
                  Supprimer
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Editor Main Canvas Body */}
        <div 
          className="flex-1 w-full max-w-5xl mx-auto p-4 sm:p-6 pt-16 flex flex-col space-y-4 pb-20"
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          onDrop={async (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
              await processImageFile(e.dataTransfer.files[0]);
            }
          }}
          onPaste={async (e) => {
            if (e.clipboardData.files && e.clipboardData.files.length > 0) {
              await processImageFile(e.clipboardData.files[0]);
            }
          }}
        >
          {/* Image Attachment Preview */}
          {editorImage && (
            <div className="relative rounded-2xl overflow-hidden max-h-72 border border-white/20 bg-black/30">
              <img src={editorImage} alt="Attachment" className="w-full h-full object-cover" />
              <button
                type="button"
                onClick={() => setEditorImage(undefined)}
                className="absolute top-2 right-2 p-1.5 bg-black/80 text-white rounded-full transition-colors cursor-pointer hover:bg-black"
                title="Retirer l'image"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Title Textarea */}
          <div className="relative w-full">
            {!editorTitle && (
              <span
                className="absolute top-0 left-0 pointer-events-none font-black text-xl sm:text-2xl text-stone-400 tracking-wide select-none uppercase"
                dangerouslySetInnerHTML={{ __html: 'TITRE' }}
              />
            )}
            <textarea
              value={editorTitle}
              rows={2}
              onChange={(e) => {
                const val = e.target.value.toUpperCase();
                const lines = val.split('\n');
                const limitedVal = lines.slice(0, 2).join('\n');
                setEditorTitle(limitedVal);
                e.target.style.height = 'auto';
                e.target.style.height = Math.min(e.target.scrollHeight, 80) + 'px';
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  const currentLines = editorTitle.split('\n');
                  if (currentLines.length >= 2) {
                    e.preventDefault();
                  }
                }
              }}
              className="w-full bg-transparent font-black text-xl sm:text-2xl text-white focus:outline-none tracking-wide resize-none overflow-hidden uppercase break-all [overflow-wrap:anywhere] [word-break:break-word] leading-snug"
              style={{
                maxHeight: '4.5rem'
              }}
            />
          </div>

          {/* Content Textarea */}
          <div className="relative w-full flex-1 flex flex-col min-h-[450px]">
            {!editorContent && (
              <span
                className="absolute top-0 left-0 pointer-events-none text-sm sm:text-base text-stone-400 font-normal select-none"
                dangerouslySetInnerHTML={{ __html: 'Note...' }}
              />
            )}
            <textarea
              value={editorContent}
              maxLength={10000}
              onChange={(e) => setEditorContent(e.target.value)}
              className="w-full flex-1 bg-transparent text-sm sm:text-base text-stone-100 font-normal focus:outline-none resize-none leading-relaxed h-full break-all [overflow-wrap:anywhere] [word-break:break-word]"
            />
          </div>
        </div>
      </div>

      {/* ---------------- RENDER MAIN NOTES LIST VIEW ---------------- */}
      <div
        ref={listContainerRef}
        className={`fixed inset-x-0 bottom-[var(--sc-bottom-nav-h)] md:bottom-0 top-[var(--sc-header-h)] md:left-64 w-full md:w-[calc(100%-16rem)] bg-slate-50 dark:bg-[#070a13] text-slate-800 dark:text-slate-100 overflow-y-auto flex-col select-none flex ${viewMode !== 'editor' ? 'opacity-100 z-30 visible' : 'opacity-0 -z-50 invisible pointer-events-none'}`}
      >

        {/* Modern Sticky Header */}
        <div className="sticky top-0 z-40 px-3 sm:px-6 py-2.5 bg-white dark:bg-[#0c1222] border-b border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between shadow-xs">
          <button
            onClick={onBack}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold text-xs rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xs transition-all cursor-pointer active:scale-95"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Retour</span>
          </button>

          <div className="flex items-center gap-2">
            <h1 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white tracking-tight">
              Bloc-notes
            </h1>
            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
              {notes.length}
            </span>
          </div>

          <button
            onClick={openCreateNote}
            className="flex items-center gap-1 px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-slate-950 font-semibold text-xs rounded-xl shadow-xs transition-all cursor-pointer active:scale-95"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
            <span className="hidden sm:inline">Nouvelle note</span>
          </button>
        </div>

        {/* Main Content Area */}
        <div className="w-full px-3 sm:px-6 pt-4 sm:pt-6">
          <div className="pt-1 pb-32 max-w-4xl mx-auto">
            {notes.length === 0 ? (
              <div className="text-center py-20 text-slate-400">
                <p className="text-sm font-medium mb-2">Aucune note enregistrée</p>
                <p className="text-xs text-slate-500">Cliquez sur « Nouvelle note » pour rédiger votre premier mémo.</p>
              </div>
            ) : (
              <div className="space-y-6">
                {/* Pinned Section */}
                {pinnedNotes.length > 0 && (
                  <div>
                    <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-[#2D4A3E] dark:text-emerald-400 mb-3 px-1">
                      Épinglées
                    </h3>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                      {pinnedNotes.map((note) => renderNoteCard(note))}
                    </div>
                  </div>
                )}

                {/* Others Section */}
                <div>
                  {pinnedNotes.length > 0 && (
                    <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-[#2D4A3E] dark:text-emerald-400 mb-3 px-1">
                      Autres notes
                    </h3>
                  )}
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                    {unpinnedNotes.map((note) => renderNoteCard(note))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Floating Drag Overlay Card */}
        {dragState && (
          <div
            style={{
              position: 'fixed',
              left: dragState.x - dragState.offsetX,
              top: dragState.y - dragState.offsetY,
              width: dragState.width,
              height: dragState.height,
              pointerEvents: 'none',
              zIndex: 9999,
              backgroundColor: dragState.note.color || '#25272C',
            }}
            className="rounded-2xl p-4 border-2 border-blue-500 ring-4 ring-blue-500/80 shadow-[0_20px_50px_rgba(0,0,0,0.6)] scale-105 transition-transform select-none text-white overflow-hidden"
          >
            {dragState.note.isPinned && (
              <div className="absolute top-3 right-3 text-amber-400">
                <Pin className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
              </div>
            )}
            <div>
              {dragState.note.imageUrl && (
                <div className="mb-3 -mx-4 -mt-4 rounded-t-xl overflow-hidden max-h-36 bg-black/40 border-b border-stone-800">
                  <img src={dragState.note.imageUrl} alt={dragState.note.title} className="w-full h-full object-cover" />
                </div>
              )}
              {dragState.note.title && (
                <h4 className="font-extrabold text-xs sm:text-sm text-white mb-2 leading-snug line-clamp-3 pr-4 tracking-wide">
                  {dragState.note.title}
                </h4>
              )}
              {dragState.note.content && (
                <p className="text-[11px] sm:text-xs text-stone-100 font-normal leading-relaxed whitespace-pre-line line-clamp-10 opacity-95">
                  {dragState.note.content}
                </p>
              )}
            </div>
          </div>
        )}

        {/* Floating Create Button */}
        <div className="fixed bottom-20 md:bottom-8 right-4 sm:right-8 z-40">
          <button
            onClick={openCreateNote}
            className="bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 font-bold rounded-2xl px-4 sm:px-5 py-3 shadow-lg shadow-amber-500/20 border border-amber-400/40 transition-all cursor-pointer flex items-center gap-2 active:scale-95"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span className="text-xs sm:text-sm font-bold tracking-wide">Créer une note</span>
          </button>
        </div>
      </div>

    {/* MODAL DE SÉCURITÉ FORMAT NON COMPATIBLE AU MILIEU DE L'ÉCRAN */}
    <IncompatibleFormatModal
      info={incompatibleAlertInfo}
      onClose={() => setIncompatibleAlertInfo(null)}
    />
    </>
  );

  function renderNoteCard(note: NoteItem) {
    const cardBg = note.color || '#25272C';
    const isBeingDragged = dragState?.note.id === note.id;

    return (
      <motion.div
        key={note.id}
        layout
        transition={{ type: 'spring', stiffness: 350, damping: 25 }}
        data-note-id={note.id}
        onPointerDown={(e) => handlePointerDownCard(e, note)}
        style={{ backgroundColor: cardBg } as any}
        className={`group relative rounded-2xl p-4 border border-white/10 dark:border-white/5 shadow-md hover:shadow-xl hover:-translate-y-0.5 transition-all duration-200 cursor-pointer flex flex-col justify-between overflow-hidden select-none touch-pan-y ${isBeingDragged ? 'opacity-20 scale-95 border-dashed border-stone-600 cursor-grabbing' : ''
          }`}
      >
        {/* Pin Icon indicator */}
        {note.isPinned && (
          <div className="absolute top-3 right-3 text-amber-400">
            <Pin className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
          </div>
        )}

        {/* Card Content */}
        <div className="pointer-events-none notranslate">
          {note.imageUrl && (
            <div className="mb-3 -mx-4 -mt-4 rounded-t-xl overflow-hidden max-h-36 bg-black/40 border-b border-stone-800">
              <img src={note.imageUrl} alt={note.title} className="w-full h-full object-cover" />
            </div>
          )}

          {note.title && (
            <h4 className="font-extrabold text-xs sm:text-sm text-white mb-2 leading-snug line-clamp-2 pr-4 tracking-wide uppercase break-all [overflow-wrap:anywhere]">
              {note.title}
            </h4>
          )}

          {note.content && (
            <p className="text-[11px] sm:text-xs text-stone-100 font-normal leading-relaxed whitespace-pre-line line-clamp-10 opacity-95 break-all [overflow-wrap:anywhere]">
              {note.content}
            </p>
          )}
        </div>
      </motion.div>
    );
  }
};
