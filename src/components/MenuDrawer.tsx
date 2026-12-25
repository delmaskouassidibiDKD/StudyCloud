import React, { useState } from 'react';
import { Menu, X, Search, Upload, Home, MoreVertical, FolderPlus, BookOpen, Palette, Pencil, Trash2 } from 'lucide-react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { DnaLogo } from './DnaLogo';

interface MenuDrawerProps {
  onNavigateHome: () => void;
  searchQuery?: string;
  setSearchQuery?: (q: string) => void;
  onOpenUpload?: () => void;
  onImportFile?: () => void;
  onOpenPublishView?: () => void;
  matieres?: { name: string; coefficient: string; color?: string }[];
  onDeleteMatiere?: (index: number) => void;
  onEditMatiere?: (index: number, name: string, coefficient: string) => void;
  onUpdateMatiereColor?: (index: number, color: string) => void;
  onSelectMatiere?: (matiereName: string) => void;
  onOpenAddMatiere?: () => void;
}

const COLOR_OPTIONS = [
  // Verts
  { name: 'Vert Forêt', class: 'bg-[#0a4d3c] text-white border-[#063327]' },
  { name: 'Vert Émeraude', class: 'bg-[#10785c] text-white border-[#0a4d3c]' },
  { name: 'Vert Sauge', class: 'bg-[#4a9f7e] text-white border-[#387f62]' },
  { name: 'Vert Menthe', class: 'bg-[#82c49d] text-slate-950 border-[#65b081]' },
  { name: 'Vert Pastel', class: 'bg-[#bdf3cc] text-slate-950 border-[#9fe4b1]' },

  // Oranges & Jaunes
  { name: 'Orange Brûlé', class: 'bg-[#e65c00] text-white border-[#b84900]' },
  { name: 'Orange Vif', class: 'bg-[#f27a1a] text-white border-[#d4640d]' },
  { name: 'Orange Doux', class: 'bg-[#f8a145] text-slate-950 border-[#e08b2c]' },
  { name: 'Jaune Soleil', class: 'bg-[#fcd269] text-slate-950 border-[#e6bd4b]' },
  { name: 'Jaune Crème', class: 'bg-[#ffe699] text-slate-950 border-[#f0d47b]' },
  { name: 'Pêche', class: 'bg-[#ffc299] text-slate-950 border-[#f0a671]' },

  // Rouges & Roses
  { name: 'Rouge Tomate', class: 'bg-[#d93838] text-white border-[#b52a2a]' },
  { name: 'Rouge Corail', class: 'bg-[#e86161] text-white border-[#cc4343]' },
  { name: 'Rouge Profond', class: 'bg-[#b31b1b] text-white border-[#8c1212]' },
  { name: 'Rose Poudré', class: 'bg-[#f5b3b3] text-slate-950 border-[#e09494]' },
  { name: 'Rose Magenta', class: 'bg-[#d81b60] text-white border-[#ad1457]' },
  { name: 'Rose Pastel', class: 'bg-[#f8bbd0] text-slate-950 border-[#f48fb1]' },

  // Bleus & Teals
  { name: 'Bleu Nuit', class: 'bg-[#1f4e79] text-white border-[#153757]' },
  { name: 'Bleu Océan', class: 'bg-[#286090] text-white border-[#1d486e]' },
  { name: 'Bleu Azur', class: 'bg-[#337ab7] text-white border-[#275c8a]' },
  { name: 'Bleu Ciel', class: 'bg-[#5bc0de] text-slate-950 border-[#31b0d5]' },
  { name: 'Cyan Profond', class: 'bg-[#17a2b8] text-white border-[#117a8b]' },
  { name: 'Turquoise', class: 'bg-[#20c997] text-slate-950 border-[#129c74]' },
  { name: 'Teal', class: 'bg-[#008080] text-white border-[#005959]' },

  // Violets & Indigos
  { name: 'Violet Améthyste', class: 'bg-[#8e44ad] text-white border-[#6c3483]' },
  { name: 'Violet Orchidée', class: 'bg-[#9b59b6] text-white border-[#884ea0]' },
  { name: 'Lavande', class: 'bg-[#c39bd3] text-slate-950 border-[#af7ac5]' },
  { name: 'Lilas', class: 'bg-[#e8daef] text-slate-950 border-[#d2b4de]' },

  // Marrons, Gris & Neutres
  { name: 'Chocolat', class: 'bg-[#6e2c00] text-white border-[#4d1f00]' },
  { name: 'Cannelle', class: 'bg-[#a04000] text-white border-[#7e3200]' },
  { name: 'Gris Acier', class: 'bg-[#7f8c8d] text-white border-[#626c6d]' },
  { name: 'Gris Perle', class: 'bg-[#bdc3c7] text-slate-950 border-[#95a5a6]' },
  { name: 'Anthracite', class: 'bg-[#2c3e50] text-white border-[#1a252f]' },
  { name: 'Noir Profond', class: 'bg-[#111111] text-white border-[#000000]' },
  { name: 'Blanc Écru', class: 'bg-[#fdfefe] text-slate-950 border-[#d5dbdb]' },
];

export const MenuDrawer: React.FC<MenuDrawerProps> = ({
  onNavigateHome,
  searchQuery = '',
  setSearchQuery = (_q: string) => {},
  onOpenUpload = () => {},
  onImportFile = () => {},
  onOpenPublishView,
  matieres = [],
  onDeleteMatiere,
  onEditMatiere,
  onUpdateMatiereColor,
  onSelectMatiere,
  onOpenAddMatiere,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [activeMenuIndex, setActiveMenuIndex] = useState<number | null>(null);
  const [colorPickerIndex, setColorPickerIndex] = useState<number | null>(null);
  const [deleteConfirmIndex, setDeleteConfirmIndex] = useState<number | null>(null);

  const handleTriggerPublish = () => {
    setIsOpen(false);
    if (onOpenPublishView) {
      onOpenPublishView();
    } else if (onImportFile) {
      onImportFile();
    } else if (onOpenUpload) {
      onOpenUpload();
    }
  };

  const handleTriggerAddMatiere = () => {
    setIsOpen(false);
    if (onOpenAddMatiere) {
      onOpenAddMatiere();
    }
  };

  const filteredMatieres = matieres
    .map((m, originalIdx) => ({ m, originalIdx }))
    .filter(({ m }) => m.name.trim() && m.name.toLowerCase().includes(searchQuery.toLowerCase()));

  const drawerPortal = (
    <AnimatePresence>
      {isOpen && (
        <>
          {/* Drawer Overlay */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-[9998] bg-slate-950/45 backdrop-blur-[2px]"
            onClick={() => setIsOpen(false)}
          />

          {/* Drawer Panel — Compact, moderne & structuré (design Moyennes) */}
          <motion.div
            initial={{ x: '-100%' }}
            animate={{ x: 0 }}
            exit={{ x: '-100%' }}
            transition={{ type: 'tween', ease: 'easeOut', duration: 0.22 }}
            className="fixed top-0 left-0 bottom-0 z-[9999] w-[272px] sm:w-[288px] md:w-[300px] bg-slate-50 dark:bg-[#070a13] border-r border-slate-200/90 dark:border-slate-800 px-3.5 pt-[calc(0.875rem+env(safe-area-inset-top,0px))] pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] flex flex-col shadow-2xl"
          >
            {/* En-tête de la barre latérale */}
            <div className="flex items-center justify-between pb-3 mb-2.5 border-b border-slate-200/90 dark:border-slate-800 gap-2 min-h-[42px]">
              {/* Version Ordinateur : Publier un fichier dans Ressources (à la place d'Ajouter des matières) */}
              <button
                type="button"
                onClick={handleTriggerPublish}
                className="hidden md:flex flex-1 min-w-0 items-center gap-2 px-2.5 py-2 rounded-xl bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 hover:brightness-110 text-white shadow-xs transition-all cursor-pointer active:scale-[0.98] text-left leading-tight"
                title="Publier un fichier (sujets, documents...) dans Ressources"
              >
                <div className="w-6 h-6 rounded-lg bg-white/18 border border-white/25 flex items-center justify-center shrink-0">
                  <Upload className="w-3.5 h-3.5 text-white shrink-0" />
                </div>
                <span className="font-bold text-[10.5px] leading-snug text-white">
                  Publier un fichier (sujets, documents...) dans Ressources
                </span>
              </button>

              {/* Version Téléphone : Logo ADN + StudyCloud */}
              <div className="notranslate flex md:hidden items-center gap-2 select-none" translate="no">
                <DnaLogo className="w-7 h-7 shrink-0 drop-shadow-[0_0_2px_rgba(0,0,0,0.9)]" glow={true} />
                <div className="flex flex-col justify-center">
                  <h1 className="font-black tracking-tight text-[16px] leading-tight flex items-center select-none">
                    <span className="font-black text-orange-500">Study</span>
                    <span className="font-black text-sky-400 dark:text-blue-400">Cloud</span>
                  </h1>
                  <p
                    className="text-[8px] font-black uppercase tracking-widest mt-0.5 leading-none"
                    style={{ letterSpacing: '0.12em', color: '#f59e0b' }}
                  >
                    DKD TECHNOLOGIES
                  </p>
                </div>
              </div>

              {/* Bouton Fermer */}
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="p-1.5 rounded-xl bg-white dark:bg-[#11192e] hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/90 dark:border-slate-700 shadow-2xs shrink-0 active:scale-95 transition-all cursor-pointer ml-auto"
                title="Fermer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Version Téléphone : Bouton Publier dans Ressources placé en haut */}
            <button
              type="button"
              onClick={handleTriggerPublish}
              className="flex md:hidden w-full mb-2.5 items-center justify-center gap-2 px-3 py-2 rounded-xl bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 hover:brightness-110 text-white font-bold text-[10.5px] shadow-xs transition-all cursor-pointer active:scale-[0.98] text-center leading-snug"
            >
              <Upload className="w-3.5 h-3.5 shrink-0" />
              <span>Publier un fichier (sujets, documents...) dans Ressources</span>
            </button>

            {/* Recherche de matières */}
            <div className="relative w-full mb-2.5">
              <span className="absolute inset-y-0 left-0 flex items-center pl-2.5 pointer-events-none text-slate-400">
                <Search className="w-3.5 h-3.5" />
              </span>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery?.(e.target.value)}
                placeholder="Rechercher une matière..."
                className="w-full bg-white dark:bg-[#11192e] border border-slate-200/90 dark:border-slate-700 focus:border-indigo-500 dark:focus:border-indigo-400 rounded-xl pl-8 pr-7 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-100 placeholder:text-slate-400 outline-none shadow-2xs transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery?.('')}
                  className="absolute inset-y-0 right-0 flex items-center pr-2.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  title="Effacer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Actions principales : Ajouter des matières (à la place de Publier) + Accueil */}
            <div className="space-y-1.5 mb-3">
              <button
                type="button"
                onClick={handleTriggerAddMatiere}
                className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs py-2 px-3 rounded-xl shadow-xs transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98]"
                title="Ajouter des matières ou autre"
              >
                <FolderPlus className="w-3.5 h-3.5 shrink-0" />
                <span>Ajouter des matières ou autre</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  onNavigateHome();
                }}
                className="w-full bg-white dark:bg-[#11192e] hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200/90 dark:border-slate-700 font-semibold text-xs py-2 px-3 rounded-xl shadow-2xs transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98]"
              >
                <Home className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <span>Accueil</span>
              </button>
            </div>

            {/* Liste des matières créées */}
            <nav className="flex flex-col gap-1.5 flex-1 overflow-y-auto pr-0.5">
              <div className="flex items-center justify-between px-1 mb-1">
                <div className="flex items-center gap-1.5 text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                  <BookOpen className="w-3 h-3 text-indigo-500 dark:text-indigo-400" />
                  <span>Matières créées ou autres</span>
                </div>
                <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-md bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 tabular-nums">
                  {filteredMatieres.length}
                </span>
              </div>

              {filteredMatieres.length === 0 ? (
                <div className="bg-white dark:bg-[#11192e] border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-4 text-center">
                  <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    {searchQuery ? 'Aucune matière trouvée' : 'Aucune matière créée'}
                  </p>
                  {!searchQuery && (
                    <p className="text-[10px] text-slate-400 dark:text-slate-500 mt-0.5">
                      Cliquez sur « Ajouter des matières ou autre » ci-dessus.
                    </p>
                  )}
                </div>
              ) : (
                <div className="space-y-1.5">
                  {filteredMatieres.map(({ m, originalIdx }) => {
                    const isHex = Boolean(m.color && m.color.startsWith('#'));
                    const colorClass = !isHex
                      ? m.color || 'bg-white dark:bg-[#161f30] text-slate-800 dark:text-slate-100 border-slate-200/90 dark:border-slate-700'
                      : 'text-white border-black/10';

                    return (
                      <div
                        key={originalIdx}
                        style={isHex ? { backgroundColor: m.color, color: '#ffffff' } : undefined}
                        onClick={() => {
                          setIsOpen(false);
                          if (onSelectMatiere) onSelectMatiere(m.name);
                        }}
                        className={`flex items-center justify-between gap-2 px-2.5 py-2 ${colorClass} hover:brightness-[0.98] border rounded-xl shadow-2xs hover:shadow-xs relative cursor-pointer transition-all ${
                          activeMenuIndex === originalIdx ? 'z-50' : 'z-0'
                        }`}
                      >
                        <span className="text-[11.5px] font-bold truncate min-w-0 flex-1">{m.name}</span>
                        <div className="flex items-center gap-1.5 relative shrink-0">
                          {m.coefficient && (
                            <span className="bg-white/90 text-slate-800 text-[9.5px] font-extrabold px-1.5 py-0.5 rounded-md shadow-2xs tabular-nums">
                              Coeff: {m.coefficient}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveMenuIndex(activeMenuIndex === originalIdx ? null : originalIdx);
                              setColorPickerIndex(null);
                              setDeleteConfirmIndex(null);
                            }}
                            className="p-1 hover:bg-black/10 rounded-lg transition-colors cursor-pointer"
                            title="Options de la matière"
                          >
                            <MoreVertical className="w-3.5 h-3.5 opacity-80 hover:opacity-100" />
                          </button>

                          {activeMenuIndex === originalIdx && (
                            <>
                              <div
                                className="fixed inset-0 z-[9995] bg-transparent"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  e.preventDefault();
                                  setActiveMenuIndex(null);
                                  setColorPickerIndex(null);
                                  setDeleteConfirmIndex(null);
                                }}
                              />
                              <div
                                className="absolute right-0 top-8 z-[9996] w-52 bg-white dark:bg-[#161f30] text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl py-1.5 text-left animate-in fade-in duration-150"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="flex items-center justify-between px-3 pb-1.5 mb-1 border-b border-slate-100 dark:border-slate-800">
                                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                                    {colorPickerIndex === originalIdx
                                      ? 'Choisir une couleur'
                                      : deleteConfirmIndex === originalIdx
                                      ? 'Confirmation'
                                      : 'Options'}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setActiveMenuIndex(null);
                                      setColorPickerIndex(null);
                                      setDeleteConfirmIndex(null);
                                    }}
                                    className="p-1 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </div>

                                {colorPickerIndex === originalIdx ? (
                                  <div className="px-3 py-1.5">
                                    <div className="grid grid-cols-5 gap-1.5 max-h-44 overflow-y-auto pr-0.5">
                                      {COLOR_OPTIONS.map((col, idx) => (
                                        <button
                                          key={idx}
                                          type="button"
                                          onClick={() => {
                                            if (onUpdateMatiereColor) {
                                              onUpdateMatiereColor(originalIdx, col.class);
                                            }
                                            setColorPickerIndex(null);
                                            setActiveMenuIndex(null);
                                          }}
                                          className={`w-7 h-7 rounded-lg border border-black/15 dark:border-white/20 ${col.class.split(' ')[0]} cursor-pointer hover:scale-110 transition-transform shadow-2xs`}
                                          title={col.name}
                                        />
                                      ))}
                                    </div>
                                  </div>
                                ) : deleteConfirmIndex === originalIdx ? (
                                  <div className="px-3 py-1.5 space-y-2.5">
                                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100 leading-snug">
                                      Confirmer la suppression ?
                                    </div>
                                    <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-normal">
                                      Attention : tout fichier dans cette matière sera effacé aussi.
                                    </div>
                                    <div className="flex items-center gap-2 pt-0.5">
                                      <button
                                        type="button"
                                        onClick={() => setDeleteConfirmIndex(null)}
                                        className="flex-1 py-1.5 px-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-semibold rounded-lg cursor-pointer"
                                      >
                                        Annuler
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setDeleteConfirmIndex(null);
                                          setActiveMenuIndex(null);
                                          if (onDeleteMatiere) {
                                            onDeleteMatiere(originalIdx);
                                          }
                                        }}
                                        className="flex-1 py-1.5 px-2 bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold rounded-lg cursor-pointer shadow-xs"
                                      >
                                        Supprimer
                                      </button>
                                    </div>
                                  </div>
                                ) : (
                                  <div className="px-1 space-y-0.5">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setActiveMenuIndex(null);
                                        if (onEditMatiere) {
                                          onEditMatiere(originalIdx, m.name, m.coefficient);
                                        }
                                      }}
                                      className="w-full px-2.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl flex items-center gap-2 transition-colors cursor-pointer"
                                    >
                                      <Pencil className="w-3.5 h-3.5 text-indigo-500" />
                                      <span>Modifier</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setColorPickerIndex(originalIdx);
                                        setDeleteConfirmIndex(null);
                                      }}
                                      className="w-full px-2.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl flex items-center gap-2 transition-colors cursor-pointer"
                                    >
                                      <Palette className="w-3.5 h-3.5 text-violet-500" />
                                      <span>Couleur</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setDeleteConfirmIndex(originalIdx);
                                        setColorPickerIndex(null);
                                      }}
                                      className="w-full px-2.5 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-xl flex items-center gap-2 transition-colors cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                      <span>Supprimer</span>
                                    </button>
                                  </div>
                                )}
                              </div>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </nav>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );

  return (
    <div className="relative inline-block">
      {/* Bouton 3 traits moderne */}
      <button
        id="menu-drawer-toggle-btn"
        onClick={() => setIsOpen(true)}
        className="bg-white/95 dark:bg-[#11192e] hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 p-1.5 sm:p-2 rounded-xl border border-slate-200/90 dark:border-slate-700 shadow-2xs flex items-center justify-center transition-all active:scale-95 cursor-pointer"
        title="Ouvrir le menu des matières"
      >
        <Menu className="w-4 h-4" />
      </button>

      {createPortal(drawerPortal, document.body)}
    </div>
  );
};
