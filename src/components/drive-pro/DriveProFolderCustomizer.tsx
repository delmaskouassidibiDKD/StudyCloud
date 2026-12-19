import React, { useEffect, useId, useMemo, useState } from 'react';
import { Check, Palette, RotateCcw, Sparkles, X } from 'lucide-react';
import {
  Folder3DCard,
  FolderModel1SVG,
  FolderModel2SVG,
  FolderModel4SVG,
  FolderModelItem,
  lightenColor,
  MODEL_1_FOLDERS,
  MODEL_2_FOLDERS,
  MODEL_3_FOLDERS,
  MODEL_4_FOLDERS,
} from '../Folder3DModels';
import { DriveProFolderIcon } from './DriveProFileIcons';
import { DriveProFolderIconType, DriveProFolderStyle } from './types';

const QUICK_COLORS = [
  '#F4B94F', // Jaune doré classique
  '#D96B27', // Orange StudyCloud
  '#E76239', // Corail
  '#E85E55', // Rouge
  '#E14972', // Rose framboise
  '#9B85E6', // Violet
  '#5B7CFA', // Indigo
  '#29B8D7', // Cyan
  '#18B2DC', // Bleu azur
  '#18C76A', // Émeraude
  '#3E9B66', // Vert forêt
  '#293B49', // Ardoise sombre
];

const MODEL_3_ICON_OPTIONS: Array<{ id: DriveProFolderIconType; label: string }> = [
  { id: 'chart', label: 'Graphique' },
  { id: 'atom', label: 'Atome' },
  { id: 'book', label: 'Livre' },
  { id: 'flask', label: 'Chimie' },
  { id: 'gear', label: 'Technique' },
  { id: 'quantum', label: 'Quantique' },
  { id: 'moon', label: 'Histoire' },
  { id: 'orbital', label: 'Orbite' },
];

export const DEFAULT_CLASSIC_FOLDER_STYLE: DriveProFolderStyle = {
  model: 0,
  primaryColor: '#F4B94F',
};

function isColorDarkHex(hex: string): boolean {
  try {
    const clean = hex.replace('#', '').trim();
    if (clean.length !== 6) return false;
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    return lum > 0.67;
  } catch {
    return false;
  }
}

export function describeFolderStyle(style?: DriveProFolderStyle | null): string {
  if (!style || style.model === 0) {
    if (style?.primaryColor && style.primaryColor.toUpperCase() !== '#F4B94F') {
      return `Classique 3D · ${style.primaryColor.toUpperCase()}`;
    }
    return 'Classique 3D · Jaune doré (défaut)';
  }
  if (style.model === 1) return `Modèle 1 · Index Pastel (${style.primaryColor.toUpperCase()})`;
  if (style.model === 2) return `Modèle 2 · Bicolore (${style.primaryColor.toUpperCase()})`;
  if (style.model === 3) return `Modèle 3 · Luminous 3D (${style.primaryColor.toUpperCase()})`;
  return `Modèle 4 · Nuancier Designer (${style.primaryColor.toUpperCase()})`;
}

/**
 * Rendu SVG compact du Modèle 3 (Luminous Glow Néon 3D sans doublon de titre sous le SVG)
 */
const DriveProModel3SvgOnly: React.FC<{
  color: string;
  iconType?: string;
  textDark?: boolean;
}> = ({ color, iconType, textDark }) => {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const strokeColor = textDark ? '#1F2937' : '#FFFFFF';
  const fillColor = textDark ? '#1F2937' : '#FFFFFF';

  const renderIcon = () => {
    switch (iconType) {
      case 'chart':
        return (
          <g stroke={strokeColor} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" fill="none">
            <rect x="96" y="80" width="8" height="24" rx="2" />
            <rect x="108" y="70" width="8" height="34" rx="2" />
            <rect x="120" y="84" width="8" height="20" rx="2" />
          </g>
        );
      case 'atom':
        return (
          <g stroke={strokeColor} strokeWidth="2" fill="none">
            <circle cx="112" cy="84" r="3.5" fill={fillColor} />
            <ellipse cx="112" cy="84" rx="19" ry="8" transform="rotate(0 112 84)" />
            <ellipse cx="112" cy="84" rx="19" ry="8" transform="rotate(60 112 84)" />
            <ellipse cx="112" cy="84" rx="19" ry="8" transform="rotate(-60 112 84)" />
          </g>
        );
      case 'moon':
        return (
          <g stroke={strokeColor} strokeWidth="2.2" strokeLinejoin="round" fill="none">
            <path d="M 120 72 A 13 13 0 1 1 106 94 A 15 15 0 0 0 120 72 Z" />
            <polygon points="123,75 124,77 126,77 124.5,78 125,80 123,79 121,80 121.5,78 120,77 122,77" fill={fillColor} />
          </g>
        );
      case 'book':
        return (
          <g stroke={strokeColor} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none">
            <path d="M 98 78 Q 112 74 112 88 Q 112 74 126 78 L 126 94 Q 112 90 112 104 Q 112 90 98 94 Z" />
            <line x1="112" y1="74" x2="112" y2="104" />
          </g>
        );
      case 'quantum':
        return (
          <g stroke={strokeColor} strokeWidth="2" fill="none">
            <ellipse cx="112" cy="84" rx="19" ry="7.5" transform="rotate(30 112 84)" />
            <ellipse cx="112" cy="84" rx="19" ry="7.5" transform="rotate(-30 112 84)" />
            <ellipse cx="112" cy="84" rx="19" ry="7.5" transform="rotate(90 112 84)" />
            <circle cx="112" cy="84" r="3" fill={fillColor} />
          </g>
        );
      case 'flask':
        return (
          <g stroke={strokeColor} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none">
            <path d="M 108 72 L 116 72 M 110 72 L 110 79 L 100 95 Q 98 99 103 99 L 121 99 Q 126 99 124 95 L 114 79 L 114 72" />
            <path d="M 103 91 Q 112 89 121 91" strokeWidth="1.8" />
          </g>
        );
      case 'gear':
        return (
          <g stroke={strokeColor} strokeWidth="2" strokeLinejoin="round" fill="none">
            <circle cx="112" cy="84" r="6" />
            <path d="M 110 71 L 114 71 L 115 74 L 118 75 L 121 73 L 123 76 L 121 79 L 122 82 L 125 83 L 125 87 L 122 88 L 121 91 L 123 94 L 121 97 L 118 95 L 115 96 L 114 99 L 110 99 L 109 96 L 106 95 L 103 97 L 101 94 L 103 91 L 102 88 L 99 87 L 99 83 L 102 82 L 103 79 L 101 76 L 103 73 L 106 75 L 109 74 Z" />
          </g>
        );
      case 'orbital':
      default:
        return (
          <g stroke={strokeColor} strokeWidth="2" fill="none">
            <circle cx="112" cy="84" r="4" fill={fillColor} />
            <circle cx="112" cy="84" r="16" strokeDasharray="3 2" opacity="0.8" />
            <ellipse cx="112" cy="84" rx="20" ry="9" transform="rotate(45 112 84)" />
            <ellipse cx="112" cy="84" rx="20" ry="9" transform="rotate(-45 112 84)" />
          </g>
        );
    }
  };

  return (
    <div className="relative w-full aspect-[220/150] select-none">
      <svg
        viewBox="0 0 220 150"
        className="w-full h-full overflow-visible"
        style={{ filter: `drop-shadow(0 8px 14px ${color}66) drop-shadow(0 3px 6px rgba(0,0,0,0.45))` }}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={`dpm3g-${uid}`} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor={color} />
            <stop offset="100%" stopColor={color} stopOpacity="0.84" />
          </linearGradient>
          <linearGradient id={`dpm3s-${uid}`} x1="0%" y1="0%" x2="0%" y2="60%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.45" />
            <stop offset="40%" stopColor="#ffffff" stopOpacity="0.1" />
            <stop offset="100%" stopColor="transparent" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path
          d="M 16 0 L 82 0 Q 92 0 97 6 L 104 16 Q 109 22 118 22 L 204 22 Q 218 22 218 36 L 218 134 Q 218 148 204 148 L 16 148 Q 2 148 2 134 L 2 16 Q 2 0 16 0 Z"
          fill={`url(#dpm3g-${uid})`}
        />
        <path
          d="M 16 0 L 82 0 Q 92 0 97 6 L 104 16 Q 109 22 118 22 L 204 22 Q 218 22 218 36 L 218 134 Q 218 148 204 148 L 16 148 Q 2 148 2 134 L 2 16 Q 2 0 16 0 Z"
          fill={`url(#dpm3s-${uid})`}
        />
        <path
          d="M 16 1 L 82 1 Q 91 1 96 7 L 103 17 Q 108 23 117 23 L 204 23"
          fill="none"
          stroke="rgba(255,255,255,0.75)"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        <g transform="translate(190, 36) scale(0.9)">
          <polygon
            points="0,-10 3,-3 10,-3 4,2 6,9 0,5 -6,9 -4,2 -10,-3 -3,-3"
            fill="#FFFFFF"
            fillOpacity="0.88"
          />
        </g>
        {renderIcon()}
      </svg>
    </div>
  );
};

/**
 * Rend un dossier Espace Cloud Pro en respectant son modèle personnalisé D1 :
 * - Modèle 0 (défaut) : Dossier 3D classique (jaune doré ou couleur personnalisée)
 * - Modèles 1 à 4 : Modèles 3D officiels du Classeur StudyCloud (Index Pastel, Bicolore, Luminous Glow, Nuancier)
 */
export const DriveProStyledFolderIcon: React.FC<{
  name: string;
  color?: string;
  folderStyle?: DriveProFolderStyle | null;
  dateText?: string;
  size?: number;
  className?: string;
}> = ({ name, color = '#F4B94F', folderStyle, dateText, size = 46, className = '' }) => {
  const effectiveColor = folderStyle?.primaryColor || color || '#F4B94F';

  // Pour les petites lignes (vue liste / recherche / arborescence Déplacer) ou le Modèle 0 classique
  if (!folderStyle || folderStyle.model === 0 || size <= 28) {
    return <DriveProFolderIcon size={size} color={effectiveColor} className={className} />;
  }

  const widthPx = Math.round(size * 1.48);
  const shortTitle = (name || 'Dossier').trim().slice(0, 16);
  const modelItem: FolderModelItem = {
    id: folderStyle.variantId || `dp-m${folderStyle.model}-${effectiveColor.replace('#', '')}`,
    model: folderStyle.model,
    title: shortTitle,
    primaryColor: effectiveColor,
    secondaryColor:
      folderStyle.model === 2
        ? folderStyle.secondaryColor || lightenColor(effectiveColor, 0.45)
        : folderStyle.secondaryColor,
    badge:
      folderStyle.model === 2
        ? (folderStyle.badge || shortTitle).toUpperCase().slice(0, 18)
        : folderStyle.badge,
    iconType: folderStyle.iconType || 'orbital',
    textDark: folderStyle.textDark ?? isColorDarkHex(effectiveColor),
  };

  return (
    <div style={{ width: `${widthPx}px` }} className={`shrink-0 ${className}`}>
      {folderStyle.model === 1 && <FolderModel1SVG item={modelItem} dateText={dateText} />}
      {folderStyle.model === 2 && <FolderModel2SVG item={modelItem} dateText={dateText} />}
      {folderStyle.model === 3 && (
        <DriveProModel3SvgOnly
          color={effectiveColor}
          iconType={folderStyle.iconType}
          textDark={modelItem.textDark}
        />
      )}
      {folderStyle.model === 4 && <FolderModel4SVG item={modelItem} dateText={dateText} />}
    </div>
  );
};

// ============================================================================
// MODALE GALERIE DE PERSONNALISATION DES MODÈLES DE DOSSIERS (STYLE CLASSEUR)
// ============================================================================

type PickerTab = 'all' | '0' | '1' | '2' | '3' | '4';

export const DriveProFolderModelPickerModal: React.FC<{
  open: boolean;
  folderName: string;
  initialStyle: DriveProFolderStyle | null;
  onClose: () => void;
  onApply: (style: DriveProFolderStyle | null) => void;
}> = ({ open, folderName, initialStyle, onClose, onApply }) => {
  const [activeTab, setActiveTab] = useState<PickerTab>('all');
  const [draftStyle, setDraftStyle] = useState<DriveProFolderStyle>(
    initialStyle || DEFAULT_CLASSIC_FOLDER_STYLE
  );
  const [customColorOverride, setCustomColorOverride] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const base = initialStyle || DEFAULT_CLASSIC_FOLDER_STYLE;
    setDraftStyle(base);
    setCustomColorOverride(null);
    setActiveTab('all');
  }, [open, initialStyle]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const previewName = useMemo(() => (folderName || '').trim() || 'Mon dossier', [folderName]);

  if (!open) return null;

  const selectClassic = (hex = '#F4B94F') => {
    setCustomColorOverride(hex !== '#F4B94F' ? hex : null);
    setDraftStyle({
      model: 0,
      primaryColor: hex,
    });
  };

  const selectTemplateItem = (item: FolderModelItem) => {
    setCustomColorOverride(null);
    setDraftStyle({
      model: item.model,
      variantId: item.id,
      primaryColor: item.primaryColor,
      secondaryColor: item.secondaryColor,
      badge: item.model === 2 ? item.badge : undefined,
      iconType: item.model === 3 ? (item.iconType as DriveProFolderIconType) : undefined,
      textDark: item.textDark,
    });
  };

  const applyCustomHex = (hex: string) => {
    const clean = hex.toUpperCase();
    setCustomColorOverride(clean);
    setDraftStyle((prev) => ({
      ...prev,
      primaryColor: clean,
      secondaryColor: prev.model === 2 ? lightenColor(clean, 0.45) : prev.secondaryColor,
      textDark: isColorDarkHex(clean),
    }));
  };

  const resetToClassicYellow = () => {
    setCustomColorOverride(null);
    setDraftStyle(DEFAULT_CLASSIC_FOLDER_STYLE);
  };

  const handleConfirm = () => {
    if (draftStyle.model === 0 && draftStyle.primaryColor.toUpperCase() === '#F4B94F') {
      onApply(null);
    } else {
      onApply(draftStyle);
    }
    onClose();
  };

  const tabs: Array<{ id: PickerTab; label: string; count: number }> = [
    { id: 'all', label: 'Tous les modèles', count: 35 },
    { id: '0', label: 'Classique 3D', count: 1 },
    { id: '1', label: 'Modèle 1 · Pastel', count: MODEL_1_FOLDERS.length },
    { id: '2', label: 'Modèle 2 · Bicolore', count: MODEL_2_FOLDERS.length },
    { id: '3', label: 'Modèle 3 · Luminous', count: MODEL_3_FOLDERS.length },
    { id: '4', label: 'Modèle 4 · Nuancier', count: MODEL_4_FOLDERS.length },
  ];

  return (
    <div
      className="fixed inset-0 z-[97] bg-black/75 flex items-center justify-center p-2.5 sm:p-4 pb-[calc(72px+env(safe-area-inset-bottom,0px))] md:pb-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl max-h-full rounded-lg bg-[#141E27] border border-[#293746] shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* En-tête */}
        <div className="px-4 sm:px-6 py-3.5 bg-[#1B2632] border-b border-[#293746] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-md bg-[#D96B27]/20 border border-[#E37835]/40 flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4 text-[#E37835]" />
            </div>
            <div className="min-w-0">
              <h3 className="text-[14.5px] sm:text-[15.5px] font-semibold text-[#E7EDF2] truncate">
                Personnaliser le modèle de dossier
              </h3>
              <p className="text-[11.5px] text-[#7E94A6] truncate">
                Choisissez un modèle 3D StudyCloud et sa couleur (enregistré sur votre compte)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer la galerie de modèles"
            className="p-1.5 rounded-md bg-[#18222D] hover:bg-[#293746] text-[#9AAAB6] hover:text-[#E7EDF2] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Onglets des modèles */}
        <div className="px-3 sm:px-6 py-2.5 bg-[#18222D] border-b border-[#293746] flex items-center gap-1.5 overflow-x-auto shrink-0">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-1.5 rounded-md text-[12px] font-medium whitespace-nowrap inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 ${
                  active
                    ? 'bg-[#D96B27] text-white'
                    : 'bg-[#1F2C39] hover:bg-[#263744] text-[#C6D4DF] border border-[#293746]'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`px-1.5 py-0.2 rounded text-[10px] font-semibold ${
                    active ? 'bg-black/20 text-white' : 'bg-[#141E27] text-[#7E94A6]'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Barre rapide : Couleur personnalisée + Options contextuelles Modèle 2 / Modèle 3 */}
        <div className="px-3 sm:px-6 py-2.5 bg-[#16202A] border-b border-[#293746] flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[#9AAAB6] mr-1">
              <Palette className="w-3.5 h-3.5 text-[#E37835]" />
              <span>Couleur :</span>
            </span>
            {QUICK_COLORS.map((hex) => {
              const isCurr = draftStyle.primaryColor.toUpperCase() === hex.toUpperCase();
              return (
                <button
                  key={hex}
                  type="button"
                  onClick={() => applyCustomHex(hex)}
                  title={hex}
                  aria-label={`Couleur ${hex}`}
                  className={`w-5 h-5 rounded-full border transition-transform cursor-pointer ${
                    isCurr ? 'border-white scale-115 ring-2 ring-[#E37835]' : 'border-white/25 hover:scale-110'
                  }`}
                  style={{ backgroundColor: hex }}
                />
              );
            })}
            <label
              className="inline-flex items-center gap-1 h-6 px-2 rounded bg-[#1F2C39] hover:bg-[#2A3B49] border border-[#293746] text-[11px] text-[#E7EDF2] cursor-pointer ml-1"
              title="Choisir une couleur libre"
            >
              <input
                type="color"
                value={draftStyle.primaryColor}
                onChange={(e) => applyCustomHex(e.target.value)}
                className="w-3.5 h-3.5 border-0 bg-transparent p-0 cursor-pointer"
              />
              <span>Libre</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {draftStyle.model === 2 && (
              <input
                type="text"
                maxLength={28}
                value={draftStyle.badge || ''}
                onChange={(e) => setDraftStyle((prev) => ({ ...prev, badge: e.target.value }))}
                placeholder="Étiquette badge (ex : FINANCES)"
                className="h-7 px-2.5 rounded bg-[#141E27] border border-[#293746] focus:border-[#E37835] text-[11.5px] text-[#E7EDF2] placeholder-[#6C8090] outline-none w-48"
              />
            )}
            {draftStyle.model === 3 && (
              <select
                value={draftStyle.iconType || 'orbital'}
                onChange={(e) =>
                  setDraftStyle((prev) => ({
                    ...prev,
                    iconType: e.target.value as DriveProFolderIconType,
                  }))
                }
                aria-label="Icône du dossier Modèle 3"
                className="h-7 px-2 rounded bg-[#141E27] border border-[#293746] text-[11.5px] text-[#E7EDF2] outline-none cursor-pointer"
              >
                {MODEL_3_ICON_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id} className="bg-[#1B2632] text-[#E7EDF2]">
                    Icône : {opt.label}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={resetToClassicYellow}
              className="inline-flex items-center gap-1 h-7 px-2.5 rounded bg-[#1F2C39] hover:bg-[#2A3B49] border border-[#293746] text-[11px] text-[#C6D4DF] cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Jaune classique</span>
            </button>
          </div>
        </div>

        {/* Corps scrollable : Grille de tous les modèles */}
        <div className="flex-1 min-h-0 overflow-y-auto p-3.5 sm:p-6 space-y-7">
          {/* MODÈLE 0 : Classique 3D */}
          {(activeTab === 'all' || activeTab === '0') && (
            <section className="space-y-3">
              <div className="flex items-center justify-between border-b border-[#293746] pb-2">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-[#F4B94F]/15 text-[#F4B94F] text-[11px] font-semibold border border-[#F4B94F]/30">
                    CLASSIQUE
                  </span>
                  <h4 className="text-[13.5px] font-semibold text-[#E7EDF2]">
                    Dossier 3D Classique StudyCloud (Jaune doré ou couleur au choix)
                  </h4>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  { label: 'Jaune doré (défaut)', hex: '#F4B94F' },
                  { label: 'Orange Pro', hex: '#D96B27' },
                  { label: 'Bleu Cyan', hex: '#29B8D7' },
                  { label: 'Vert Émeraude', hex: '#18C76A' },
                ].map((preset) => {
                  const selected =
                    draftStyle.model === 0 &&
                    draftStyle.primaryColor.toUpperCase() === preset.hex.toUpperCase();
                  return (
                    <button
                      key={preset.hex}
                      type="button"
                      onClick={() => selectClassic(preset.hex)}
                      className={`relative p-3.5 rounded-lg border flex flex-col items-center gap-2 transition-all cursor-pointer ${
                        selected
                          ? 'bg-[#D96B27]/15 border-[#E37835] ring-1 ring-[#E37835]'
                          : 'bg-[#1B2632] hover:bg-[#243440] border-[#293746]'
                      }`}
                    >
                      {selected && (
                        <span className="absolute top-2 right-2 w-4 h-4 rounded-full bg-[#D96B27] text-white flex items-center justify-center">
                          <Check className="w-2.5 h-2.5 stroke-[3]" />
                        </span>
                      )}
                      <DriveProFolderIcon size={48} color={preset.hex} />
                      <span className="text-[11.5px] font-medium text-[#E7EDF2] text-center truncate w-full">
                        {preset.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* MODÈLE 1 : Onglets Index Pastel */}
          {(activeTab === 'all' || activeTab === '1') && (
            <section className="space-y-3">
              <div className="flex items-center justify-between border-b border-[#293746] pb-2">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-[#D96B27]/20 text-[#E37835] text-[11px] font-semibold border border-[#E37835]/35">
                    MODÈLE 1
                  </span>
                  <h4 className="text-[13.5px] font-semibold text-[#E7EDF2]">
                    Onglets Index Pastel & Biseaux 3D
                  </h4>
                </div>
                <span className="text-[11px] text-[#7E94A6]">12 déclinaisons</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
                {MODEL_1_FOLDERS.map((item) => {
                  const isSel = draftStyle.model === 1 && draftStyle.variantId === item.id;
                  return (
                    <Folder3DCard
                      key={item.id}
                      item={{ ...item, title: previewName }}
                      isSelected={isSel}
                      customColor={isSel ? customColorOverride : null}
                      onSelect={() => selectTemplateItem(item)}
                    />
                  );
                })}
              </div>
            </section>
          )}

          {/* MODÈLE 2 : Bicolore Écolier & Badges */}
          {(activeTab === 'all' || activeTab === '2') && (
            <section className="space-y-3">
              <div className="flex items-center justify-between border-b border-[#293746] pb-2">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-[#F4B94F]/15 text-[#F4B94F] text-[11px] font-semibold border border-[#F4B94F]/30">
                    MODÈLE 2
                  </span>
                  <h4 className="text-[13.5px] font-semibold text-[#E7EDF2]">
                    Bicolore, Date en Onglet & Étiquettes
                  </h4>
                </div>
                <span className="text-[11px] text-[#7E94A6]">6 déclinaisons</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
                {MODEL_2_FOLDERS.map((item) => {
                  const isSel = draftStyle.model === 2 && draftStyle.variantId === item.id;
                  return (
                    <Folder3DCard
                      key={item.id}
                      item={{
                        ...item,
                        badge: isSel && draftStyle.badge ? draftStyle.badge.toUpperCase() : previewName.toUpperCase().slice(0, 18),
                      }}
                      isSelected={isSel}
                      customColor={isSel ? customColorOverride : null}
                      onSelect={() => selectTemplateItem(item)}
                    />
                  );
                })}
              </div>
            </section>
          )}

          {/* MODÈLE 3 : Luminous Glow Néon 3D */}
          {(activeTab === 'all' || activeTab === '3') && (
            <section className="space-y-3">
              <div className="flex items-center justify-between border-b border-[#293746] pb-2">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-[#29B8D7]/15 text-[#29B8D7] text-[11px] font-semibold border border-[#29B8D7]/30">
                    MODÈLE 3
                  </span>
                  <h4 className="text-[13.5px] font-semibold text-[#E7EDF2]">
                    Luminous Glow 3D & Icône Thématique
                  </h4>
                </div>
                <span className="text-[11px] text-[#7E94A6]">8 déclinaisons</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
                {MODEL_3_FOLDERS.map((item) => {
                  const isSel = draftStyle.model === 3 && draftStyle.variantId === item.id;
                  return (
                    <Folder3DCard
                      key={item.id}
                      item={{
                        ...item,
                        title: previewName,
                        iconType: isSel && draftStyle.iconType ? draftStyle.iconType : item.iconType,
                      }}
                      isSelected={isSel}
                      customColor={isSel ? customColorOverride : null}
                      onSelect={() => selectTemplateItem(item)}
                    />
                  );
                })}
              </div>
            </section>
          )}

          {/* MODÈLE 4 : Nuancier Designer */}
          {(activeTab === 'all' || activeTab === '4') && (
            <section className="space-y-3">
              <div className="flex items-center justify-between border-b border-[#293746] pb-2">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-[#9B85E6]/15 text-[#C4B5FD] text-[11px] font-semibold border border-[#9B85E6]/35">
                    MODÈLE 4
                  </span>
                  <h4 className="text-[13.5px] font-semibold text-[#E7EDF2]">
                    Nuancier Designer & Typographie Serif
                  </h4>
                </div>
                <span className="text-[11px] text-[#7E94A6]">8 déclinaisons</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
                {MODEL_4_FOLDERS.map((item) => {
                  const isSel = draftStyle.model === 4 && draftStyle.variantId === item.id;
                  return (
                    <Folder3DCard
                      key={item.id}
                      item={{ ...item, title: previewName }}
                      isSelected={isSel}
                      customColor={isSel ? customColorOverride : null}
                      onSelect={() => selectTemplateItem(item)}
                    />
                  );
                })}
              </div>
            </section>
          )}
        </div>

        {/* Barre inférieure : Aperçu actif + Annuler / Appliquer */}
        <div className="px-4 sm:px-6 py-3 bg-[#1B2632] border-t border-[#293746] flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-14 h-10 rounded bg-[#141E27] border border-[#293746] flex items-center justify-center p-1 shrink-0">
              <DriveProStyledFolderIcon
                name={previewName}
                color={draftStyle.primaryColor}
                folderStyle={draftStyle}
                size={30}
              />
            </div>
            <div className="min-w-0">
              <div className="text-[12.5px] font-semibold text-[#E7EDF2] truncate">
                {describeFolderStyle(draftStyle)}
              </div>
              <div className="text-[11px] text-[#7E94A6] truncate">
                Dossier : « {previewName} »
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-3.5 rounded-md bg-[#18222D] hover:bg-[#263744] border border-[#293746] text-[12.5px] text-[#C6D4DF] cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              className="inline-flex items-center gap-1.5 h-9 px-4 rounded-md bg-[#D96B27] hover:bg-[#E37835] text-white text-[12.5px] font-medium cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Appliquer ce modèle</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
