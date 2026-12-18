import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  FileText,
  Image as ImageIcon,
  Upload,
  PenLine,
  Check,
  AlertCircle,
} from 'lucide-react';
import { validatePhotoForEnhancementAsync } from '../services/fileTypeValidator';
import { IncompatibleFormatModal, type IncompatibleAlertInfo } from './IncompatibleFormatModal';

export type CreationVerifyToolType =
  | 'infographie-image'
  | 'image-generation'
  | 'image-enhance'
  | 'questionnaire'
  | 'questionnaire-test'
  | 'vrai-ou-faux'
  | 'vrai-ou-faux-test'
  | 'carte-mentale'
  | 'carte-mentale-2'
  | 'carte-memoire'
  | 'resume'
  | 'exercices-ecrits'
  | 'devoir-complet';

// Alias rétro-compatible
export type VisualToolType = CreationVerifyToolType;

export interface VisualVerifyConfirmPayload {
  toolType: CreationVerifyToolType;
  sourceMode: 'file' | 'custom';
  userPrompt: string;
  docName: string;
  customImageBase64?: string;
  customImageName?: string;
}

interface VisualCreationVerifyModalProps {
  toolType: CreationVerifyToolType;
  cardTitle?: string;
  initialPrompt?: string;
  initialSourceMode?: 'file' | 'custom';
  effectiveDocName: string;
  sessionFileNames: string[];
  detectedImageName?: string;
  detectedImagePreviewUrl?: string;
  onCancel: () => void;
  onConfirm: (payload: VisualVerifyConfirmPayload) => void;
}

const ENHANCE_PRESETS = [
  'Netteté HD, couleurs équilibrées et éclairage naturel sans changer le sujet',
  'Éclaircir la photo et corriger les zones sombres proprement',
  'Restaurer une photo floue avec des détails plus nets',
  'Rendu propre qualité studio pour mise en valeur produit',
];

const FILE_IMAGE_SUGGESTIONS = [
  'Scène réaliste illustrant concrètement le sujet principal du document',
  'Vue détaillée en gros plan de l’élément clé décrit dans le fichier',
  'Mise en situation concrète tirée directement du contenu du document',
];

const TOOL_LABELS: Record<CreationVerifyToolType, { title: string; confirmLabel: string; placeholderFree: string; placeholderFile: string }> = {
  'infographie-image': {
    title: 'Infographie',
    confirmLabel: 'Créer l’infographie',
    placeholderFree: 'Décrivez précisément le sujet ou le chapitre à illustrer (ex : Les canalisations électriques domestiques, La photosynthèse, Le cycle de l’eau…)',
    placeholderFile: 'Laissez vide pour couvrir l’ensemble du document, ou indiquez un chapitre précis…',
  },
  'image-generation': {
    title: 'Créer une image',
    confirmLabel: 'Créer l’image',
    placeholderFree: 'Décrivez en détail l’image souhaitée (sujet, style, décor, lumière, ambiance…)',
    placeholderFile: 'Précisez l’élément ou le schéma du document que vous souhaitez illustrer…',
  },
  'image-enhance': {
    title: 'Améliorer une image',
    confirmLabel: 'Lancer la retouche',
    placeholderFree: 'Indiquez les améliorations souhaitées (netteté, lumière, couleurs, arrière-plan…)',
    placeholderFile: 'Indiquez les améliorations souhaitées (netteté, lumière, couleurs, arrière-plan…)',
  },
  questionnaire: {
    title: 'Questionnaire QCM',
    confirmLabel: 'Créer le QCM',
    placeholderFree: 'Indiquez le sujet, le chapitre ou le niveau souhaité (ex : Les lois de Newton en Terminale, La Révolution française…)',
    placeholderFile: 'Précisez éventuellement un chapitre ou un niveau de difficulté…',
  },
  'questionnaire-test': {
    title: 'Test Noté QCM',
    confirmLabel: 'Créer le test noté',
    placeholderFree: 'Indiquez le sujet de l’évaluation notée, le niveau ou les chapitres à couvrir…',
    placeholderFile: 'Précisez éventuellement les chapitres ou le niveau de l’épreuve…',
  },
  'vrai-ou-faux': {
    title: 'Vrai ou Faux',
    confirmLabel: 'Créer le Vrai ou Faux',
    placeholderFree: 'Indiquez le thème ou le cours sur lequel créer les affirmations Vrai ou Faux…',
    placeholderFile: 'Précisez éventuellement un chapitre particulier…',
  },
  'vrai-ou-faux-test': {
    title: 'Épreuve Vrai ou Faux',
    confirmLabel: 'Créer l’épreuve',
    placeholderFree: 'Indiquez le sujet et le niveau de l’épreuve Vrai ou Faux…',
    placeholderFile: 'Précisez éventuellement un chapitre particulier…',
  },
  'carte-mentale': {
    title: 'Carte Mentale',
    confirmLabel: 'Créer la carte mentale',
    placeholderFree: 'Indiquez le thème central et les notions à organiser en carte mentale…',
    placeholderFile: 'Précisez éventuellement les axes à développer…',
  },
  'carte-mentale-2': {
    title: 'Carte Conceptuelle',
    confirmLabel: 'Créer la carte conceptuelle',
    placeholderFree: 'Indiquez le concept ou le système à modéliser avec ses liens logiques…',
    placeholderFile: 'Précisez éventuellement les concepts à relier…',
  },
  'carte-memoire': {
    title: 'Cartes Mémoires',
    confirmLabel: 'Créer les cartes mémoires',
    placeholderFree: 'Indiquez le sujet, les formules ou le vocabulaire à mémoriser…',
    placeholderFile: 'Précisez éventuellement les notions prioritaires à réviser…',
  },
  resume: {
    title: 'Fiche de Résumé',
    confirmLabel: 'Créer la fiche de résumé',
    placeholderFree: 'Indiquez le cours, le thème ou le chapitre à synthétiser en détail…',
    placeholderFile: 'Précisez éventuellement les parties prioritaires à résumer…',
  },
  'exercices-ecrits': {
    title: 'Exercices Écrits',
    confirmLabel: 'Créer les exercices',
    placeholderFree: 'Indiquez le sujet, le niveau et le type d’exercices souhaités…',
    placeholderFile: 'Précisez éventuellement le niveau ou les notions à travailler…',
  },
  'devoir-complet': {
    title: 'Devoir Complet',
    confirmLabel: 'Créer le devoir',
    placeholderFree: 'Indiquez la matière, le niveau et les chapitres au programme du devoir…',
    placeholderFile: 'Précisez éventuellement les chapitres ou le niveau de l’examen…',
  },
};

export function VisualCreationVerifyModal({
  toolType,
  cardTitle,
  initialPrompt = '',
  initialSourceMode,
  effectiveDocName,
  sessionFileNames,
  detectedImageName = '',
  detectedImagePreviewUrl = '',
  onCancel,
  onConfirm,
}: VisualCreationVerifyModalProps) {
  const hasDoc = Boolean(effectiveDocName && effectiveDocName.trim().length > 0);
  const extraFilesCount = Math.max(0, sessionFileNames.length - 1);

  const defaultSourceMode: 'file' | 'custom' = (() => {
    if (initialSourceMode) {
      if (initialSourceMode === 'file' && !hasDoc) return 'custom';
      return initialSourceMode;
    }
    if (toolType === 'image-enhance') return 'file';
    if (!hasDoc) return 'custom';
    if (toolType === 'image-generation') return initialPrompt.trim() ? 'custom' : 'file';
    return 'file';
  })();

  const [sourceMode, setSourceMode] = useState<'file' | 'custom'>(defaultSourceMode);
  const [promptText, setPromptText] = useState<string>(
    initialPrompt.trim() ||
      (toolType === 'image-enhance' ? ENHANCE_PRESETS[0] : '')
  );
  const [pickedImageB64, setPickedImageB64] = useState<string>('');
  const [pickedImagePreview, setPickedImagePreview] = useState<string>('');
  const [pickedImageName, setPickedImageName] = useState<string>('');
  const [uploadError, setUploadError] = useState<string>('');
  const [incompatibleAlertInfo, setIncompatibleAlertInfo] = useState<IncompatibleAlertInfo | null>(null);
  const [isDraggingPhoto, setIsDraggingPhoto] = useState<boolean>(false);
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  );
  const [viewportBox, setViewportBox] = useState<{
    height: number;
    offsetTop: number;
    keyboardInset: number;
  }>(() => ({
    height: typeof window !== 'undefined' ? window.innerHeight : 0,
    offsetTop: 0,
    keyboardInset: 0,
  }));
  const [isTextareaFocused, setIsTextareaFocused] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const bodyScrollRef = useRef<HTMLDivElement | null>(null);
  const blurTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setSourceMode(defaultSourceMode);
  }, [toolType, hasDoc]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let baselineHeight = window.innerHeight;

    const updateViewportMetrics = () => {
      const vv = window.visualViewport;
      const winW = window.innerWidth;
      const winH = window.innerHeight;
      setIsMobileViewport(winW < 640);

      if (vv) {
        const vvHeight = Math.round(vv.height);
        const vvTop = Math.round(vv.offsetTop);
        if (winH > baselineHeight) baselineHeight = winH;
        const insetFromInner = Math.max(0, Math.round(winH - vv.height - vv.offsetTop));
        const insetFromBaseline = Math.max(0, Math.round(baselineHeight - vv.height - vv.offsetTop));
        const keyboardInset = Math.max(insetFromInner, insetFromBaseline > 110 ? insetFromBaseline : 0);
        setViewportBox({
          height: vvHeight,
          offsetTop: vvTop,
          keyboardInset,
        });
      } else {
        setViewportBox({
          height: winH,
          offsetTop: 0,
          keyboardInset: 0,
        });
      }
    };

    updateViewportMetrics();
    const vv = window.visualViewport;
    window.addEventListener('resize', updateViewportMetrics);
    if (vv) {
      vv.addEventListener('resize', updateViewportMetrics);
      vv.addEventListener('scroll', updateViewportMetrics);
    }
    return () => {
      window.removeEventListener('resize', updateViewportMetrics);
      if (vv) {
        vv.removeEventListener('resize', updateViewportMetrics);
        vv.removeEventListener('scroll', updateViewportMetrics);
      }
      if (blurTimerRef.current) window.clearTimeout(blurTimerRef.current);
    };
  }, []);

  const isMobileKeyboardOpen =
    isMobileViewport && (viewportBox.keyboardInset > 80 || isTextareaFocused);

  const scrollTextareaIntoView = () => {
    const run = () => {
      if (bodyScrollRef.current) {
        bodyScrollRef.current.scrollTo({
          top: bodyScrollRef.current.scrollHeight,
          behavior: 'smooth',
        });
      }
      textareaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    };
    window.setTimeout(run, 80);
    window.setTimeout(run, 280);
  };

  const handleTextareaFocus = () => {
    if (blurTimerRef.current) {
      window.clearTimeout(blurTimerRef.current);
      blurTimerRef.current = null;
    }
    setIsTextareaFocused(true);
    if (isMobileViewport) {
      scrollTextareaIntoView();
    }
  };

  const handleTextareaBlur = () => {
    if (blurTimerRef.current) window.clearTimeout(blurTimerRef.current);
    blurTimerRef.current = window.setTimeout(() => {
      setIsTextareaFocused(false);
    }, 220);
  };

  const validateAndLoadLocalPhoto = async (file: File) => {
    setUploadError('');
    setIncompatibleAlertInfo(null);

    // DÉTECTEUR STRICT PAR MAGIC NUMBERS (même protection que Mes fichiers / Partager)
    const validation = await validatePhotoForEnhancementAsync(file);
    if (!validation.valid) {
      setUploadError(validation.reason);
      setIncompatibleAlertInfo({
        fileName: file.name,
        detectedCategory: validation.detectedLabel,
        menuLabel: 'Amélioration de photo',
        dedicatedMenu: 'Images uniquement (JPG, PNG, WebP)',
        reason: validation.reason,
      });
      return;
    }

    if (file.size > 8 * 1024 * 1024) {
      setUploadError('Image trop lourde (8 Mo maximum).');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const commaIdx = dataUrl.indexOf(',');
      if (commaIdx > 0) {
        setPickedImageB64(dataUrl.slice(commaIdx + 1));
        setPickedImagePreview(dataUrl);
        setPickedImageName(file.name);
      }
    };
    reader.readAsDataURL(file);
  };

  const handlePickLocalPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (e.target) e.target.value = '';
    if (!file) return;
    await validateAndLoadLocalPhoto(file);
  };

  const handleDropLocalPhoto = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingPhoto(false);
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    await validateAndLoadLocalPhoto(file);
  };

  const hasPhotoForEnhance = Boolean(pickedImageB64 || detectedImageName);
  const trimmedPrompt = promptText.trim();

  const canConfirm = (() => {
    if (toolType === 'image-enhance') {
      return hasPhotoForEnhance && trimmedPrompt.length >= 3;
    }
    if (toolType === 'image-generation') {
      if (sourceMode === 'file') return hasDoc && trimmedPrompt.length >= 3;
      return trimmedPrompt.length >= 3;
    }
    if (sourceMode === 'file') return hasDoc;
    return trimmedPrompt.length >= 3;
  })();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canConfirm) return;
    onConfirm({
      toolType,
      sourceMode,
      userPrompt: trimmedPrompt,
      docName: sourceMode === 'file' ? (pickedImageName || detectedImageName || effectiveDocName) : '',
      customImageBase64: toolType === 'image-enhance' && pickedImageB64 ? pickedImageB64 : undefined,
      customImageName: toolType === 'image-enhance' && pickedImageName ? pickedImageName : undefined,
    });
  };

  const config = TOOL_LABELS[toolType] || {
    title: cardTitle || 'Nouvelle création',
    confirmLabel: 'Lancer la création',
    placeholderFree: 'Décrivez le sujet de votre création…',
    placeholderFile: 'Précisez éventuellement un chapitre ou une consigne…',
  };

  const displayTitle = cardTitle && !['Créer une infographie de mon cours'].includes(cardTitle)
    ? cardTitle
    : config.title;

  const fieldLabel =
    toolType === 'image-enhance'
      ? 'Modifications souhaitées'
      : sourceMode === 'file'
      ? toolType === 'image-generation'
        ? 'Élément à illustrer'
        : 'Précision (optionnel)'
      : 'Sujet ou description';

  const overlayStyle: React.CSSProperties | undefined = isMobileKeyboardOpen && viewportBox.height > 0
    ? {
        top: `${viewportBox.offsetTop}px`,
        height: `${viewportBox.height}px`,
      }
    : undefined;

  return (
    <div
      style={overlayStyle}
      className={
        isMobileKeyboardOpen
          ? 'fixed left-0 right-0 z-[120] bg-zinc-950/65 dark:bg-black/85 backdrop-blur-sm flex items-start justify-center p-2.5 overflow-hidden animate-fadeIn'
          : 'absolute inset-0 z-40 bg-zinc-950/60 dark:bg-black/80 backdrop-blur-sm flex items-start sm:items-center justify-center p-3 sm:p-6 overflow-y-auto animate-fadeIn'
      }
    >
      <form
        onSubmit={handleSubmit}
        className={`w-full max-w-xl rounded-xl bg-white dark:bg-[#111318] border border-zinc-200 dark:border-zinc-800 shadow-2xl overflow-hidden flex flex-col ${
          isMobileKeyboardOpen ? 'max-h-full' : 'my-auto max-h-full'
        }`}
      >
        {/* En-tête sobre et net */}
        <div
          className={`flex items-center justify-between gap-3 border-b border-zinc-200 dark:border-zinc-800 shrink-0 ${
            isMobileKeyboardOpen ? 'px-4 py-2.5' : 'px-6 py-4'
          }`}
        >
          <h3 className="text-[15px] sm:text-base font-semibold tracking-tight text-zinc-950 dark:text-white truncate">
            {displayTitle}
          </h3>
          <button
            type="button"
            onClick={onCancel}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-zinc-500 hover:text-zinc-950 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:text-white dark:hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
            aria-label="Fermer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Corps structuré et scrollable */}
        <div
          ref={bodyScrollRef}
          className={`flex-1 min-h-0 overflow-y-auto overscroll-contain ${
            isMobileKeyboardOpen ? 'px-4 py-3 space-y-3' : 'p-5 sm:p-6 space-y-5'
          }`}
        >
          {/* Choix de la source (pour tous les modèles sauf retouche photo) */}
          {toolType !== 'image-enhance' && (
            <div className={isMobileKeyboardOpen ? 'space-y-1.5' : 'space-y-2.5'}>
              {!isMobileKeyboardOpen && (
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                  Source du contenu
                </label>
              )}
              <div className={`grid gap-2.5 ${isMobileKeyboardOpen ? 'grid-cols-2' : 'grid-cols-1 sm:grid-cols-2 sm:gap-3'}`}>
                <button
                  type="button"
                  disabled={!hasDoc}
                  aria-pressed={hasDoc && sourceMode === 'file'}
                  onClick={() => setSourceMode('file')}
                  className={`${isMobileKeyboardOpen ? 'px-3 py-2' : 'p-3.5'} rounded-lg border-2 text-left transition-all flex items-start gap-2.5 ${
                    !hasDoc
                      ? 'bg-zinc-50 dark:bg-zinc-900/30 border-zinc-200 dark:border-zinc-800/70 text-zinc-400 dark:text-zinc-600 cursor-not-allowed opacity-60'
                      : sourceMode === 'file'
                      ? 'bg-zinc-950 dark:bg-white border-zinc-950 dark:border-white text-white dark:text-zinc-950 shadow-md cursor-pointer'
                      : 'bg-zinc-50/80 dark:bg-zinc-900/50 border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:border-zinc-400 dark:hover:border-zinc-600 hover:text-zinc-900 dark:hover:text-zinc-200 cursor-pointer'
                  }`}
                >
                  <FileText className="w-4 h-4 mt-0.5 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-xs leading-snug truncate">
                      Document ouvert
                    </div>
                    {!isMobileKeyboardOpen && (
                      <div
                        className={`text-[11px] truncate mt-0.5 ${
                          hasDoc && sourceMode === 'file'
                            ? 'text-zinc-300 dark:text-zinc-600'
                            : 'text-zinc-500 dark:text-zinc-500'
                        }`}
                      >
                        {hasDoc
                          ? `${effectiveDocName}${extraFilesCount > 0 ? ` (+${extraFilesCount})` : ''}`
                          : 'Aucun fichier ouvert'}
                      </div>
                    )}
                  </div>
                  {hasDoc && (
                    <span
                      className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 mt-0.5 border ${
                        sourceMode === 'file'
                          ? 'bg-white dark:bg-zinc-950 border-white dark:border-zinc-950 text-zinc-950 dark:text-white'
                          : 'border-zinc-300 dark:border-zinc-700 bg-transparent'
                      }`}
                    >
                      {sourceMode === 'file' && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  aria-pressed={sourceMode === 'custom'}
                  onClick={() => setSourceMode('custom')}
                  className={`${isMobileKeyboardOpen ? 'px-3 py-2' : 'p-3.5'} rounded-lg border-2 text-left transition-all flex items-start gap-2.5 cursor-pointer ${
                    sourceMode === 'custom'
                      ? 'bg-zinc-950 dark:bg-white border-zinc-950 dark:border-white text-white dark:text-zinc-950 shadow-md'
                      : 'bg-zinc-50/80 dark:bg-zinc-900/50 border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:border-zinc-400 dark:hover:border-zinc-600 hover:text-zinc-900 dark:hover:text-zinc-200'
                  }`}
                >
                  <PenLine className="w-4 h-4 mt-0.5 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-xs leading-snug truncate">
                      Sujet libre
                    </div>
                    {!isMobileKeyboardOpen && (
                      <div
                        className={`text-[11px] mt-0.5 ${
                          sourceMode === 'custom'
                            ? 'text-zinc-300 dark:text-zinc-600'
                            : 'text-zinc-500 dark:text-zinc-500'
                        }`}
                      >
                        {toolType === 'image-generation'
                          ? 'Scène, objet ou visuel libre'
                          : 'Sans fichier joint'}
                      </div>
                    )}
                  </div>
                  <span
                    className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 mt-0.5 border ${
                      sourceMode === 'custom'
                        ? 'bg-white dark:bg-zinc-950 border-white dark:border-zinc-950 text-zinc-950 dark:text-white'
                        : 'border-zinc-300 dark:border-zinc-700 bg-transparent'
                    }`}
                  >
                    {sourceMode === 'custom' && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                  </span>
                </button>
              </div>

              {!hasDoc && !isMobileKeyboardOpen && (
                <div className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-lg bg-zinc-50 dark:bg-zinc-900/80 border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 text-xs leading-relaxed">
                  <AlertCircle className="w-4 h-4 text-zinc-500 dark:text-zinc-400 shrink-0 mt-0.5" />
                  <span>
                    Aucun fichier n’est ouvert. Précisez votre sujet ci-dessous ou ouvrez d’abord un document.
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Zone photo source pour Améliorer une image */}
          {toolType === 'image-enhance' && (
            <div className={isMobileKeyboardOpen ? 'space-y-1.5' : 'space-y-2.5'}>
              {!isMobileKeyboardOpen && (
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                  Photo à retoucher
                </label>
              )}

              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif,image/bmp,image/avif,.jpg,.jpeg,.png,.webp,.gif,.bmp,.avif"
                onChange={handlePickLocalPhoto}
                className="hidden"
              />

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (!isDraggingPhoto) setIsDraggingPhoto(true);
                }}
                onDragLeave={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setIsDraggingPhoto(false);
                }}
                onDrop={handleDropLocalPhoto}
                className={`${isMobileKeyboardOpen ? 'p-2.5' : 'p-3.5'} rounded-lg border transition-colors flex items-center justify-between gap-3 ${
                  isDraggingPhoto
                    ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-500 border-dashed'
                    : 'bg-zinc-50 dark:bg-zinc-900/70 border-zinc-200 dark:border-zinc-800'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  {pickedImagePreview || detectedImagePreviewUrl ? (
                    <img
                      src={pickedImagePreview || detectedImagePreviewUrl}
                      alt="Aperçu"
                      className={`${isMobileKeyboardOpen ? 'w-9 h-9' : 'w-12 h-12'} rounded-md object-cover border border-zinc-300 dark:border-zinc-700 shrink-0`}
                    />
                  ) : (
                    <div className={`${isMobileKeyboardOpen ? 'w-9 h-9' : 'w-12 h-12'} rounded-md bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 flex items-center justify-center text-zinc-400 shrink-0`}>
                      <ImageIcon className="w-4 h-4" />
                    </div>
                  )}
                  <div className="min-w-0">
                    {hasPhotoForEnhance ? (
                      <>
                        <div className="text-xs font-semibold text-zinc-900 dark:text-white flex items-center gap-1.5">
                          <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <span>Photo sélectionnée</span>
                        </div>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                          {pickedImageName || detectedImageName}
                        </p>
                      </>
                    ) : (
                      <>
                        <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                          Aucune image sélectionnée
                        </div>
                        {!isMobileKeyboardOpen && (
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                            Importez uniquement une image (JPG, PNG, WebP).
                          </p>
                        )}
                      </>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white dark:bg-white dark:hover:bg-zinc-200 dark:text-zinc-950 text-xs font-semibold shrink-0 cursor-pointer transition-colors"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{hasPhotoForEnhance ? 'Changer' : 'Choisir'}</span>
                </button>
              </div>

              {!hasPhotoForEnhance && hasDoc && !uploadError && !isMobileKeyboardOpen && (
                <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-300/70 dark:border-amber-500/30 text-amber-800 dark:text-amber-300 text-[11px] leading-relaxed">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>
                    Le fichier ouvert (« {effectiveDocName} ») n’est pas une image. Sélectionnez une vraie photo (JPG, PNG ou WebP) pour lancer l’amélioration.
                  </span>
                </div>
              )}

              {uploadError && (
                <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-500/40 text-xs text-rose-700 dark:text-rose-300 font-medium leading-relaxed">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{uploadError}</span>
                </div>
              )}
            </div>
          )}

          {/* Champ texte agrandi et toujours visible au-dessus du clavier sur mobile */}
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
              {fieldLabel}
            </label>

            <textarea
              ref={textareaRef}
              rows={isMobileKeyboardOpen ? 3 : 5}
              value={promptText}
              onFocus={handleTextareaFocus}
              onBlur={handleTextareaBlur}
              onChange={(e) => setPromptText(e.target.value)}
              placeholder={sourceMode === 'file' ? config.placeholderFile : config.placeholderFree}
              className={`w-full px-3.5 py-2.5 rounded-lg bg-zinc-50 dark:bg-[#0A0C10] border border-zinc-300 dark:border-zinc-700 focus:border-zinc-950 dark:focus:border-white focus:outline-none text-zinc-950 dark:text-zinc-100 placeholder-zinc-400 dark:placeholder-zinc-500 text-base sm:text-sm leading-relaxed resize-y transition-colors ${
                isMobileKeyboardOpen ? 'min-h-[88px]' : 'min-h-[136px] px-4 py-3'
              }`}
            />

            {toolType === 'image-enhance' && !isMobileKeyboardOpen && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {ENHANCE_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setPromptText(preset)}
                    className={`px-2.5 py-1.5 rounded-md text-[11px] font-medium border transition-colors cursor-pointer ${
                      trimmedPrompt === preset
                        ? 'bg-zinc-950 text-white border-zinc-950 dark:bg-white dark:text-zinc-950 dark:border-white'
                        : 'bg-zinc-50 text-zinc-600 border-zinc-200 hover:border-zinc-400 dark:bg-zinc-900 dark:text-zinc-300 dark:border-zinc-800 dark:hover:border-zinc-600'
                    }`}
                  >
                    {preset.length > 40 ? preset.slice(0, 39) + '…' : preset}
                  </button>
                ))}
              </div>
            )}

            {toolType === 'image-generation' && sourceMode === 'file' && hasDoc && !isMobileKeyboardOpen && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {FILE_IMAGE_SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setPromptText(s)}
                    className={`px-2.5 py-1.5 rounded-md text-[11px] font-medium border transition-colors cursor-pointer ${
                      trimmedPrompt === s
                        ? 'bg-zinc-950 text-white border-zinc-950 dark:bg-white dark:text-zinc-950 dark:border-white'
                        : 'bg-zinc-50 text-zinc-600 border-zinc-200 hover:border-zinc-400 dark:bg-zinc-900 dark:text-zinc-300 dark:border-zinc-800 dark:hover:border-zinc-600'
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Pied toujours visible avec boutons noir/blanc selon le thème */}
        <div
          className={`flex items-center justify-end gap-2.5 border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-[#0D0F14] shrink-0 ${
            isMobileKeyboardOpen ? 'px-4 py-2.5' : 'px-6 py-4'
          }`}
        >
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 rounded-lg bg-white hover:bg-zinc-100 text-zinc-900 border border-zinc-300 dark:bg-zinc-900 dark:hover:bg-zinc-800 dark:text-zinc-100 dark:border-zinc-700 text-xs font-semibold transition-colors cursor-pointer"
          >
            Annuler
          </button>
          <button
            type="submit"
            disabled={!canConfirm}
            className="px-5 py-2 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white dark:bg-white dark:hover:bg-zinc-200 dark:text-zinc-950 disabled:bg-zinc-200 disabled:text-zinc-400 dark:disabled:bg-zinc-800 dark:disabled:text-zinc-500 disabled:cursor-not-allowed text-xs font-semibold transition-colors cursor-pointer"
          >
            {config.confirmLabel}
          </button>
        </div>
      </form>

      {/* Modale d'alerte rouge (même détecteur strict que Mes fichiers / Partager) */}
      <IncompatibleFormatModal
        info={incompatibleAlertInfo}
        onClose={() => setIncompatibleAlertInfo(null)}
      />
    </div>
  );
}

export default VisualCreationVerifyModal;
