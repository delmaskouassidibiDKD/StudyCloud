import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  FileText,
  Sparkles,
  Image as ImageIcon,
  Wand2,
  ShieldCheck,
  Upload,
  AlertCircle,
  CheckCircle2,
  LayoutGrid,
} from 'lucide-react';

export type VisualToolType = 'infographie-image' | 'image-generation' | 'image-enhance';

export interface VisualVerifyConfirmPayload {
  toolType: VisualToolType;
  sourceMode: 'file' | 'custom';
  userPrompt: string;
  docName: string;
  customImageBase64?: string;
  customImageName?: string;
}

interface VisualCreationVerifyModalProps {
  toolType: VisualToolType;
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
  'Illustration globale des notions clés du fichier',
  'Schéma explicatif visuel clair du chapitre principal',
  'Scène concrète illustrant une application pratique du cours',
];

export function VisualCreationVerifyModal({
  toolType,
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
    if (toolType === 'infographie-image') return hasDoc ? 'file' : 'custom';
    if (toolType === 'image-enhance') return 'file';
    // Pour image-generation : laisser le choix libre par défaut si un prompt libre est fourni ou si pas de doc,
    // sinon proposer clairement les 2 options (Idée libre vs Fichier joint).
    return hasDoc && !initialPrompt.trim() ? 'file' : 'custom';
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
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setSourceMode(defaultSourceMode);
  }, [toolType, hasDoc]);

  const handlePickLocalPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    setUploadError('');
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setUploadError('Veuillez sélectionner un fichier image (PNG, JPG ou WebP).');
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

  const hasPhotoForEnhance = Boolean(pickedImageB64 || detectedImageName);
  const trimmedPrompt = promptText.trim();

  const canConfirm = (() => {
    if (toolType === 'infographie-image') {
      if (sourceMode === 'file') return hasDoc;
      return trimmedPrompt.length >= 3;
    }
    if (toolType === 'image-generation') {
      if (sourceMode === 'file') return hasDoc && trimmedPrompt.length >= 3;
      return trimmedPrompt.length >= 3;
    }
    // image-enhance
    return hasPhotoForEnhance && trimmedPrompt.length >= 3;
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

  const meta =
    toolType === 'infographie-image'
      ? {
          title: 'Vérifier avant de créer l’infographie',
          subtitle: 'Grande affiche illustrée HD (1024×1408) • 1 seule génération après votre validation',
          icon: <LayoutGrid className="w-5 h-5 text-sky-400" />,
          confirmLabel: 'Confirmer et générer l’affiche',
          accentRing: 'border-sky-500/35 bg-sky-500/10',
        }
      : toolType === 'image-enhance'
      ? {
          title: 'Vérifier avant de retoucher la photo',
          subtitle: 'Retouche HD sur votre photo • rien ne démarre sans votre confirmation',
          icon: <Wand2 className="w-5 h-5 text-pink-400" />,
          confirmLabel: 'Confirmer et retoucher',
          accentRing: 'border-pink-500/35 bg-pink-500/10',
        }
      : {
          title: 'Vérifier avant de créer l’image',
          subtitle: 'Choisissez entre une idée libre ou le fichier ouvert avant de lancer',
          icon: <ImageIcon className="w-5 h-5 text-violet-400" />,
          confirmLabel: 'Confirmer et générer l’image',
          accentRing: 'border-violet-500/35 bg-violet-500/10',
        };

  return (
    <div className="absolute inset-0 z-40 bg-[#0D1017]/95 backdrop-blur-md flex items-center justify-center p-3 sm:p-5 overflow-y-auto animate-fadeIn">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-lg rounded-2xl bg-[#161923] border border-zinc-700/80 shadow-2xl overflow-hidden flex flex-col my-auto"
      >
        {/* En-tête */}
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-zinc-800 bg-[#1B1F2C]">
          <div className="flex items-center gap-3 min-w-0">
            <div className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${meta.accentRing}`}>
              {meta.icon}
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-[15px] font-bold text-white leading-snug">
                {meta.title}
              </h3>
              <p className="text-[11px] text-zinc-400 mt-0.5 leading-snug">
                {meta.subtitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
            title="Annuler"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Corps */}
        <div className="p-5 space-y-4 text-xs">
          {/* Choix de la source pour Infographie & Création d'image */}
          {toolType !== 'image-enhance' && (
            <div className="space-y-2">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                1. Sur quoi doit porter cette création ?
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={!hasDoc}
                  onClick={() => setSourceMode('file')}
                  className={`p-3 rounded-xl border text-left transition-all flex items-start gap-2.5 ${
                    !hasDoc
                      ? 'bg-zinc-900/40 border-zinc-800/80 text-zinc-500 cursor-not-allowed opacity-65'
                      : sourceMode === 'file'
                      ? 'bg-orange-500/15 border-orange-500/60 text-white ring-1 ring-orange-500/35 cursor-pointer'
                      : 'bg-zinc-900/70 border-zinc-800 text-zinc-300 hover:border-zinc-700 cursor-pointer'
                  }`}
                >
                  <FileText className={`w-4 h-4 mt-0.5 shrink-0 ${sourceMode === 'file' && hasDoc ? 'text-orange-400' : 'text-zinc-500'}`} />
                  <div className="min-w-0">
                    <div className="font-bold text-xs">
                      {toolType === 'infographie-image' ? 'Mon cours ouvert / lié' : 'À partir du fichier joint'}
                    </div>
                    <div className="text-[11px] text-zinc-400 truncate mt-0.5">
                      {hasDoc
                        ? `${effectiveDocName}${extraFilesCount > 0 ? ` (+${extraFilesCount})` : ''}`
                        : 'Aucun fichier ouvert'}
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setSourceMode('custom')}
                  className={`p-3 rounded-xl border text-left transition-all flex items-start gap-2.5 cursor-pointer ${
                    sourceMode === 'custom'
                      ? 'bg-orange-500/15 border-orange-500/60 text-white ring-1 ring-orange-500/35'
                      : 'bg-zinc-900/70 border-zinc-800 text-zinc-300 hover:border-zinc-700'
                  }`}
                >
                  <Sparkles className={`w-4 h-4 mt-0.5 shrink-0 ${sourceMode === 'custom' ? 'text-orange-400' : 'text-zinc-500'}`} />
                  <div className="min-w-0">
                    <div className="font-bold text-xs">
                      {toolType === 'infographie-image' ? 'Un sujet libre (sans fichier)' : 'Idée libre / imaginaire'}
                    </div>
                    <div className="text-[11px] text-zinc-400 mt-0.5">
                      {toolType === 'infographie-image'
                        ? 'Décrivez le thème à illustrer'
                        : 'Produit à vendre, scène, visuel…'}
                    </div>
                  </div>
                </button>
              </div>

              {!hasDoc && toolType === 'infographie-image' && (
                <div className="flex items-start gap-2 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-[11px]">
                  <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <span>
                    Aucun document de cours n’est ouvert actuellement. Précisez ci-dessous le sujet exact de votre infographie, ou ouvrez d’abord votre fichier de cours.
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Zone photo source pour Améliorer une image */}
          {toolType === 'image-enhance' && (
            <div className="space-y-2.5">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                1. Photo à retoucher (obligatoire)
              </label>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handlePickLocalPhoto}
                className="hidden"
              />

              <div className="p-3 rounded-xl bg-zinc-900/80 border border-zinc-800 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  {pickedImagePreview || detectedImagePreviewUrl ? (
                    <img
                      src={pickedImagePreview || detectedImagePreviewUrl}
                      alt="Aperçu"
                      className="w-12 h-12 rounded-lg object-cover border border-zinc-700 shrink-0"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-lg bg-zinc-800 border border-zinc-700 flex items-center justify-center text-zinc-500 shrink-0">
                      <ImageIcon className="w-5 h-5" />
                    </div>
                  )}
                  <div className="min-w-0">
                    {hasPhotoForEnhance ? (
                      <>
                        <div className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>Photo prête à retoucher</span>
                        </div>
                        <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                          {pickedImageName || detectedImageName}
                        </p>
                      </>
                    ) : (
                      <>
                        <div className="text-xs font-bold text-amber-300">Aucune photo sélectionnée</div>
                        <p className="text-[11px] text-zinc-400 mt-0.5">
                          Choisissez une photo sur votre appareil ou ouvrez-en une.
                        </p>
                      </>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border border-zinc-700 text-[11px] font-bold shrink-0 cursor-pointer transition-colors"
                >
                  <Upload className="w-3.5 h-3.5 text-pink-400" />
                  <span>{hasPhotoForEnhance ? 'Changer' : 'Choisir photo'}</span>
                </button>
              </div>

              {uploadError && (
                <p className="text-[11px] text-rose-400 font-medium">{uploadError}</p>
              )}
            </div>
          )}

          {/* Champ de description / précision */}
          <div className="space-y-2">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400">
              {toolType === 'infographie-image'
                ? sourceMode === 'file'
                  ? '2. Précision souhaitée (optionnel)'
                  : '2. Sur quoi doit porter l’infographie ? (obligatoire)'
                : toolType === 'image-enhance'
                ? '2. Quelles retouches voulez-vous appliquer ? (obligatoire)'
                : sourceMode === 'file'
                ? '2. Que voulez-vous illustrer depuis ce fichier ? (obligatoire)'
                : '2. Décrivez votre image (obligatoire)'}
            </label>

            <textarea
              rows={3}
              value={promptText}
              onChange={(e) => setPromptText(e.target.value)}
              placeholder={
                toolType === 'infographie-image'
                  ? sourceMode === 'file'
                    ? 'Laissez vide pour couvrir tout le cours, ou précisez un chapitre particulier…'
                    : 'Ex : Les canalisations électriques domestiques, La photosynthèse, Le cycle de l’eau…'
                  : toolType === 'image-enhance'
                  ? 'Ex : Rendre la photo plus nette, éclaircir le visage, fond plus propre, couleurs naturelles…'
                  : sourceMode === 'file'
                  ? 'Ex : Schéma visuel du montage électrique décrit dans le fichier…'
                  : 'Ex : Flacon de parfum doré sur marbre blanc pour affiche publicitaire, lumière douce…'
              }
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#0F121A] border border-zinc-700/80 focus:border-orange-500 focus:outline-none text-zinc-100 placeholder-zinc-500 text-xs leading-relaxed resize-none"
            />

            {/* Raccourcis utiles */}
            {toolType === 'image-enhance' && (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {ENHANCE_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setPromptText(preset)}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-medium border transition-colors cursor-pointer ${
                      trimmedPrompt === preset
                        ? 'bg-pink-500/20 border-pink-500/50 text-pink-200'
                        : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
                    }`}
                  >
                    {preset.length > 36 ? preset.slice(0, 35) + '…' : preset}
                  </button>
                ))}
              </div>
            )}

            {toolType === 'image-generation' && sourceMode === 'file' && hasDoc && (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {FILE_IMAGE_SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setPromptText(s)}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-medium border transition-colors cursor-pointer ${
                      trimmedPrompt === s
                        ? 'bg-violet-500/20 border-violet-500/50 text-violet-200'
                        : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Bandeau de protection anti-lancement accidentel */}
          <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-200 text-[11px]">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>
              Votre création sera enregistrée sur votre compte, zoomable en plein écran et téléchargeable.
            </span>
          </div>
        </div>

        {/* Pied de confirmation */}
        <div className="flex items-center justify-end gap-2.5 px-5 py-3.5 border-t border-zinc-800 bg-[#1B1F2C]">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white text-xs font-semibold transition-colors cursor-pointer"
          >
            Annuler
          </button>
          <button
            type="submit"
            disabled={!canConfirm}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 disabled:bg-zinc-800 disabled:text-zinc-500 disabled:cursor-not-allowed text-white text-xs font-bold shadow-md transition-all cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{meta.confirmLabel}</span>
          </button>
        </div>
      </form>
    </div>
  );
}

export default VisualCreationVerifyModal;
