import React, { useState, useEffect, useRef } from 'react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  FileText,
  Film,
  Image as ImageIcon,
  Loader2,
  Plus,
  Presentation,
  Send,
  Smile,
  Trash2,
  X,
} from 'lucide-react';

export interface StagedClipTokFile {
  id: string;
  file: File;
  kind: 'image' | 'video' | 'document';
  objectUrl?: string;
  previewDataUrl?: string;
  highResPreviewUrl?: string;
  pageCount?: number;
  durationSec?: number;
  caption: string;
  isGeneratingPreview?: boolean;
}

interface ClipTokAttachmentComposerModalProps {
  files: StagedClipTokFile[];
  recipientName: string;
  isLight: boolean;
  isMobileViewport: boolean;
  onUpdateCaption: (id: string, caption: string) => void;
  onRemoveFile: (id: string) => void;
  onAddMoreFiles: () => void;
  onCancel: () => void;
  onSendAll: () => void;
}

const QUICK_EMOJIS = ['😊', '👍', '🙏', '🔥', '✅', '📦', '📄', '🎉', '❤️', '👏', '🤝', '⚡'];

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
}

function getFileTypeBadgeMeta(fileName: string, kind: 'image' | 'video' | 'document') {
  const ext = (fileName.split('.').pop() || '').toLowerCase();
  if (kind === 'image') {
    return { label: ext.toUpperCase() || 'IMG', bg: 'bg-fuchsia-600', ring: 'border-fuchsia-400/50', icon: ImageIcon };
  }
  if (kind === 'video') {
    return { label: ext.toUpperCase() || 'VID', bg: 'bg-purple-600', ring: 'border-purple-400/50', icon: Film };
  }
  if (ext === 'pdf') {
    return { label: 'PDF', bg: 'bg-rose-600', ring: 'border-rose-400/50', icon: FileText };
  }
  if (ext === 'doc' || ext === 'docx' || ext === 'odt') {
    return { label: 'W', bg: 'bg-blue-600', ring: 'border-blue-400/50', icon: FileText };
  }
  if (ext === 'xls' || ext === 'xlsx' || ext === 'csv' || ext === 'ods') {
    return { label: 'X', bg: 'bg-emerald-600', ring: 'border-emerald-400/50', icon: FileSpreadsheet };
  }
  if (ext === 'ppt' || ext === 'pptx' || ext === 'odp') {
    return { label: 'P', bg: 'bg-orange-600', ring: 'border-orange-400/50', icon: Presentation };
  }
  return { label: (ext || 'DOC').toUpperCase().slice(0, 4), bg: 'bg-slate-600', ring: 'border-slate-400/50', icon: FileText };
}

/**
 * Page intermédiaire signature ClipTok Business pour l'envoi multi-fichiers :
 * - Aperçu visuel fidèle (images HD, lecteur vidéo <= 60s, rendu page 1 PDF, cartes documents Word/Excel/PPT/TXT)
 * - Légende / message indépendant pour CHAQUE fichier sélectionné
 * - Ajout de fichiers supplémentaires (+), navigation filmstrip, suppression unitaire
 * - Design original ClipTok (violet/indigo/fuchsia, verre dépoli) distinct de WhatsApp
 */
export const ClipTokAttachmentComposerModal: React.FC<ClipTokAttachmentComposerModalProps> = ({
  files,
  recipientName,
  isLight,
  isMobileViewport,
  onUpdateCaption,
  onRemoveFile,
  onAddMoreFiles,
  onCancel,
  onSendAll,
}) => {
  const [activeIndex, setActiveIndex] = useState(0);
  const [showEmojis, setShowEmojis] = useState(false);
  const captionInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (files.length === 0) return;
    if (activeIndex >= files.length) {
      setActiveIndex(files.length - 1);
    }
  }, [files.length, activeIndex]);

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        onCancel();
      } else if (ev.key === 'ArrowLeft' && document.activeElement !== captionInputRef.current) {
        setActiveIndex((i) => Math.max(0, i - 1));
      } else if (ev.key === 'ArrowRight' && document.activeElement !== captionInputRef.current) {
        setActiveIndex((i) => Math.min(files.length - 1, i + 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [files.length, onCancel]);

  if (!files.length) return null;

  const activeFile = files[Math.min(activeIndex, files.length - 1)];
  const meta = getFileTypeBadgeMeta(activeFile.file.name, activeFile.kind);
  const extUpper = (activeFile.file.name.split('.').pop() || '').toUpperCase();
  const docPreviewSrc = activeFile.highResPreviewUrl || activeFile.previewDataUrl || '';

  return (
    <div
      className={`absolute inset-0 z-40 flex flex-col overflow-hidden backdrop-blur-xl animate-fadeIn ${
        isLight
          ? 'bg-[#F5F2FC]/98 text-slate-900'
          : 'bg-[#0B0816]/98 text-white'
      }`}
    >
      {/* Barre supérieure ClipTok Studio */}
      <header
        className={`px-3 sm:px-5 pt-[max(0.75rem,env(safe-area-inset-top))] md:pt-3 pb-3 border-b flex items-center justify-between gap-3 shrink-0 ${
          isLight ? 'bg-white/90 border-purple-200/80' : 'bg-[#120D22]/90 border-[#A855F7]/25'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onCancel}
            className={`w-9 h-9 rounded-xl border flex items-center justify-center transition cursor-pointer shrink-0 active:scale-95 ${
              isLight
                ? 'bg-purple-50 hover:bg-purple-100 border-purple-200 text-purple-700'
                : 'bg-[#1C1430] hover:bg-[#271C42] border-[#A855F7]/30 text-[#E9D5FF]'
            }`}
            title="Fermer l'aperçu"
          >
            {isMobileViewport ? <ArrowLeft className="w-4 h-4" /> : <X className="w-4 h-4" />}
          </button>

          <div className="min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <h3 className="text-xs sm:text-sm font-black truncate">{activeFile.file.name}</h3>
              {files.length > 1 && (
                <span className="px-2 py-0.5 rounded-full bg-gradient-to-r from-[#A855F7] to-[#EC4899] text-white text-[10px] font-black shrink-0">
                  {activeIndex + 1} / {files.length}
                </span>
              )}
            </div>
            <div className={`text-[11px] font-semibold flex items-center gap-1.5 truncate ${isLight ? 'text-slate-500' : 'text-[#A79BC2]'}`}>
              <span>{formatFileSize(activeFile.file.size)}</span>
              {extUpper && <span>· {extUpper}</span>}
              {activeFile.pageCount && activeFile.pageCount > 0 ? (
                <span>· {activeFile.pageCount} page{activeFile.pageCount > 1 ? 's' : ''}</span>
              ) : null}
              {activeFile.kind === 'video' && activeFile.durationSec ? (
                <span>· {Math.round(activeFile.durationSec)}s</span>
              ) : null}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span
            className={`hidden sm:inline-flex items-center px-2.5 py-1 rounded-xl border text-[11px] font-bold max-w-[180px] truncate ${
              isLight
                ? 'bg-purple-50 border-purple-200 text-purple-800'
                : 'bg-[#1A132C] border-[#A855F7]/30 text-[#DDD6FE]'
            }`}
          >
            Pour : {recipientName}
          </span>
          <button
            type="button"
            onClick={() => onRemoveFile(activeFile.id)}
            className={`h-9 px-2.5 rounded-xl border text-xs font-bold flex items-center gap-1 transition cursor-pointer active:scale-95 ${
              isLight
                ? 'bg-rose-50 hover:bg-rose-100 border-rose-200 text-rose-600'
                : 'bg-rose-500/15 hover:bg-rose-500/25 border-rose-500/30 text-rose-300'
            }`}
            title="Retirer ce fichier"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Retirer</span>
          </button>
        </div>
      </header>

      {/* Scène centrale d'aperçu visuel */}
      <div className="relative flex-1 min-h-0 flex items-center justify-center p-4 sm:p-6 overflow-hidden">
        {files.length > 1 && activeIndex > 0 && (
          <button
            type="button"
            onClick={() => setActiveIndex((i) => Math.max(0, i - 1))}
            className="hidden sm:flex absolute left-4 z-10 w-10 h-10 rounded-full bg-black/45 hover:bg-black/65 text-white items-center justify-center backdrop-blur-md cursor-pointer transition"
            title="Fichier précédent"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}

        {files.length > 1 && activeIndex < files.length - 1 && (
          <button
            type="button"
            onClick={() => setActiveIndex((i) => Math.min(files.length - 1, i + 1))}
            className="hidden sm:flex absolute right-4 z-10 w-10 h-10 rounded-full bg-black/45 hover:bg-black/65 text-white items-center justify-center backdrop-blur-md cursor-pointer transition"
            title="Fichier suivant"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}

        {activeFile.kind === 'image' && activeFile.objectUrl ? (
          <div className="w-full h-full flex items-center justify-center">
            <img
              src={activeFile.objectUrl}
              alt={activeFile.file.name}
              className="max-w-full max-h-full object-contain rounded-2xl shadow-2xl border border-white/10"
            />
          </div>
        ) : activeFile.kind === 'video' && activeFile.objectUrl ? (
          <div className="w-full h-full flex items-center justify-center">
            <video
              key={activeFile.id}
              src={activeFile.objectUrl}
              controls
              playsInline
              className="max-w-full max-h-full rounded-2xl shadow-2xl bg-black border border-white/10"
            />
          </div>
        ) : (
          /* Aperçu document intelligent : vraie page 1 (PDF/Word/TXT) si générée, sinon carte professionnelle signature ClipTok */
          <div className="w-full max-w-lg max-h-full flex flex-col items-center justify-center">
            {activeFile.isGeneratingPreview ? (
              <div
                className={`w-full max-w-md rounded-3xl border p-8 flex flex-col items-center justify-center gap-3 shadow-xl ${
                  isLight ? 'bg-white border-purple-200' : 'bg-[#161026] border-[#A855F7]/30'
                }`}
              >
                <Loader2 className="w-8 h-8 animate-spin text-[#C026D3]" />
                <span className="text-xs font-bold opacity-75">Préparation de l&apos;aperçu du document…</span>
              </div>
            ) : docPreviewSrc ? (
              <div
                className={`w-full max-w-md max-h-[54vh] rounded-3xl border overflow-hidden shadow-2xl flex flex-col ${
                  isLight ? 'bg-white border-purple-200' : 'bg-[#161026] border-[#A855F7]/35'
                }`}
              >
                <div className="flex-1 min-h-0 bg-white flex items-center justify-center overflow-hidden p-2">
                  <img
                    src={docPreviewSrc}
                    alt={activeFile.file.name}
                    className="max-w-full max-h-[42vh] object-contain rounded-xl shadow-xs"
                  />
                </div>
                <div
                  className={`px-4 py-3 border-t flex items-center gap-3 shrink-0 ${
                    isLight ? 'bg-purple-50/70 border-purple-100' : 'bg-[#1B1430] border-[#A855F7]/20'
                  }`}
                >
                  <div className={`w-10 h-10 rounded-xl ${meta.bg} text-white font-black text-xs flex items-center justify-center shrink-0 shadow`}>
                    {meta.label}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-black truncate">{activeFile.file.name}</div>
                    <div className={`text-[11px] font-semibold ${isLight ? 'text-slate-500' : 'text-[#B4A7CF]'}`}>
                      {formatFileSize(activeFile.file.size)}
                      {extUpper ? ` · ${extUpper}` : ''}
                      {activeFile.pageCount ? ` · ${activeFile.pageCount} page${activeFile.pageCount > 1 ? 's' : ''}` : ''}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div
                className={`w-full max-w-md rounded-3xl border p-8 flex flex-col items-center text-center gap-4 shadow-2xl ${
                  isLight
                    ? 'bg-white border-purple-200'
                    : 'bg-gradient-to-b from-[#1A132E] to-[#120D22] border-[#A855F7]/30'
                }`}
              >
                <div className={`w-20 h-20 rounded-3xl ${meta.bg} text-white font-black text-2xl flex items-center justify-center shadow-xl`}>
                  {meta.label}
                </div>
                <div className="space-y-1 max-w-full px-2">
                  <div className="text-sm sm:text-base font-black break-words leading-snug">
                    {activeFile.file.name}
                  </div>
                  <div className={`text-xs font-bold ${isLight ? 'text-slate-500' : 'text-[#A79BC2]'}`}>
                    {formatFileSize(activeFile.file.size)} {extUpper ? `· ${extUpper}` : ''}
                  </div>
                </div>
                <span
                  className={`px-3 py-1 rounded-full text-[11px] font-bold border ${
                    isLight
                      ? 'bg-purple-50 border-purple-200 text-purple-700'
                      : 'bg-[#A855F7]/15 border-[#C084FC]/30 text-[#E9D5FF]'
                  }`}
                >
                  Prêt pour envoi chiffré ClipTok
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Pied de page : Légende dédiée au fichier actif + Filmstrip multi-fichiers + Bouton Envoyer */}
      <footer
        className={`px-3 sm:px-5 pt-3 pb-[max(0.85rem,env(safe-area-inset-bottom))] border-t space-y-3 shrink-0 ${
          isLight ? 'bg-white/95 border-purple-200/80' : 'bg-[#120D22]/95 border-[#A855F7]/25'
        }`}
      >
        {/* Bandeau Emojis rapides si ouvert */}
        {showEmojis && (
          <div className="max-w-2xl mx-auto flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
            {QUICK_EMOJIS.map((em) => (
              <button
                key={em}
                type="button"
                onClick={() => {
                  onUpdateCaption(activeFile.id, `${activeFile.caption}${em}`);
                  captionInputRef.current?.focus();
                }}
                className={`w-8 h-8 rounded-xl text-base flex items-center justify-center shrink-0 transition cursor-pointer ${
                  isLight ? 'hover:bg-purple-100' : 'hover:bg-white/10'
                }`}
              >
                {em}
              </button>
            ))}
          </div>
        )}

        {/* Champ de message / légende indépendant pour CE fichier */}
        <div className="max-w-2xl mx-auto flex items-center gap-2">
          <div
            className={`flex-1 flex items-center gap-2 px-3.5 py-2 rounded-2xl border transition ${
              isLight
                ? 'bg-slate-50 border-purple-200 focus-within:border-purple-500 focus-within:bg-white'
                : 'bg-[#1C1532] border-[#A855F7]/30 focus-within:border-[#D946EF]'
            }`}
          >
            <button
              type="button"
              onClick={() => setShowEmojis((v) => !v)}
              className={`p-1 rounded-lg transition cursor-pointer shrink-0 ${
                showEmojis
                  ? 'text-[#D946EF]'
                  : isLight
                  ? 'text-slate-500 hover:text-purple-700'
                  : 'text-[#A79BC2] hover:text-white'
              }`}
              title="Ajouter un emoji"
            >
              <Smile className="w-4 h-4" />
            </button>
            <input
              ref={captionInputRef}
              type="text"
              value={activeFile.caption}
              onChange={(e) => onUpdateCaption(activeFile.id, e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  onSendAll();
                }
              }}
              placeholder={
                files.length > 1
                  ? `Ajouter un message pour le fichier ${activeIndex + 1}/${files.length}…`
                  : 'Ajouter un message ou une légende…'
              }
              className={`flex-1 bg-transparent text-xs sm:text-sm outline-none min-w-0 ${
                isLight ? 'text-slate-900 placeholder-slate-400' : 'text-white placeholder-[#9B8FB8]'
              }`}
            />
            {activeFile.caption && (
              <button
                type="button"
                onClick={() => onUpdateCaption(activeFile.id, '')}
                className="p-1 opacity-60 hover:opacity-100 cursor-pointer"
                title="Effacer la légende"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onSendAll}
            className="h-11 px-4 sm:px-5 rounded-2xl bg-gradient-to-r from-[#9333EA] via-[#C026D3] to-[#EC4899] hover:brightness-110 active:scale-95 text-white font-extrabold text-xs sm:text-sm flex items-center gap-2 shadow-[0_8px_24px_-6px_rgba(192,38,211,0.75)] transition cursor-pointer shrink-0"
            title={`Envoyer ${files.length} fichier${files.length > 1 ? 's' : ''}`}
          >
            <Send className="w-4 h-4" />
            <span className="hidden sm:inline">Envoyer</span>
            {files.length > 1 && (
              <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-white/25 text-white text-[10.5px] font-black flex items-center justify-center">
                {files.length}
              </span>
            )}
          </button>
        </div>

        {/* Filmstrip vignettes multi-fichiers + bouton "+ Ajouter" + puce destinataire mobile */}
        <div className="max-w-2xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5">
            {files.map((item, idx) => {
              const isSelected = idx === activeIndex;
              const itemMeta = getFileTypeBadgeMeta(item.file.name, item.kind);
              const thumbSrc =
                item.kind === 'image'
                  ? item.objectUrl
                  : item.previewDataUrl || item.highResPreviewUrl || '';
              return (
                <div key={item.id} className="relative shrink-0 group">
                  <button
                    type="button"
                    onClick={() => setActiveIndex(idx)}
                    className={`relative w-12 h-12 rounded-xl overflow-hidden border-2 flex items-center justify-center transition cursor-pointer ${
                      isSelected
                        ? 'border-[#D946EF] ring-2 ring-[#C026D3]/35 scale-105'
                        : isLight
                        ? 'border-purple-200 hover:border-purple-400 bg-purple-50'
                        : 'border-white/15 hover:border-[#C084FC]/60 bg-[#1B1430]'
                    }`}
                    title={item.file.name}
                  >
                    {thumbSrc ? (
                      <img src={thumbSrc} alt={item.file.name} className="w-full h-full object-cover" />
                    ) : (
                      <div className={`w-full h-full ${itemMeta.bg} text-white font-black text-[10px] flex items-center justify-center`}>
                        {itemMeta.label}
                      </div>
                    )}
                    {item.caption.trim() && (
                      <span
                        className="absolute bottom-0.5 right-0.5 w-2.5 h-2.5 rounded-full bg-[#EC4899] border border-white"
                        title="Message ajouté"
                      />
                    )}
                  </button>
                  {files.length > 1 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemoveFile(item.id);
                      }}
                      className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-rose-600 text-white flex items-center justify-center shadow cursor-pointer opacity-90 hover:opacity-100"
                      title="Retirer"
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  )}
                </div>
              );
            })}

            {/* Bouton "+ Ajouter d'autres fichiers" */}
            <button
              type="button"
              onClick={onAddMoreFiles}
              className={`w-12 h-12 rounded-xl border-2 border-dashed flex flex-col items-center justify-center gap-0.5 shrink-0 transition cursor-pointer active:scale-95 ${
                isLight
                  ? 'border-purple-300 hover:border-purple-500 text-purple-600 bg-purple-50/50'
                  : 'border-[#A855F7]/45 hover:border-[#E879F9] text-[#E9D5FF] bg-[#1B1430]/60'
              }`}
              title="Ajouter d'autres fichiers ou photos"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          <span
            className={`sm:hidden text-[10.5px] font-bold truncate max-w-[125px] px-2.5 py-1 rounded-full border shrink-0 ${
              isLight
                ? 'bg-purple-50 border-purple-200 text-purple-800'
                : 'bg-[#1A132C] border-[#A855F7]/30 text-[#DDD6FE]'
            }`}
          >
            {recipientName}
          </span>
        </div>
      </footer>
    </div>
  );
};
