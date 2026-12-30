import { useCallback, useEffect, useRef, useState } from 'react';
import { renderAsync } from 'docx-preview';
import {
  Check,
  ImagePlus,
  Loader2,
  Lock,
  Printer,
  RotateCcw,
  Save,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { FaithfulVersionPayload, StudioAsset, WorkspaceTheme } from '../types/studio';
import { applyWordPatchesToDocxBytes, triggerDocxDownload } from '../utils/wordPatchEngine';
import { WordFileIcon } from './FileFormatIcons';

interface WordFaithfulWorkspaceProps {
  theme?: WorkspaceTheme;
  title: string;
  fileName: string;
  originalBytes: Uint8Array | null;
  loading: boolean;
  editable: boolean;
  versionBar?: React.ReactNode;
  faithfulData: FaithfulVersionPayload;
  onChangeFaithfulData: (next: FaithfulVersionPayload) => void;
  onUploadAssetFile?: (file: File) => Promise<StudioAsset | null>;
  onExtractedTextChange?: (plainText: string) => void;
}

export function WordFaithfulWorkspace({
  theme = 'dark',
  title,
  fileName,
  originalBytes,
  loading,
  editable,
  versionBar,
  faithfulData,
  onChangeFaithfulData,
  onUploadAssetFile,
  onExtractedTextChange,
}: WordFaithfulWorkspaceProps) {
  const isLight = theme === 'light';
  const containerRef = useRef<HTMLDivElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const [rendering, setRendering] = useState(false);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(100);
  const [isDirty, setIsDirty] = useState(false);
  const [savedPulse, setSavedPulse] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const wordPatches = faithfulData.wordPatches || [];
  const directEdits = faithfulData.directParagraphEdits || {};
  const imageInserts = wordPatches.filter((p) => p.kind === 'insert_image' && p.imageUrl);

  const renderFaithfulWord = useCallback(async () => {
    if (!containerRef.current || !originalBytes) return;
    setRendering(true);
    setRenderError(null);
    try {
      const effectiveBytes = editable
        ? await applyWordPatchesToDocxBytes(originalBytes, wordPatches, directEdits)
        : originalBytes;

      containerRef.current.innerHTML = '';
      const ab = effectiveBytes.buffer.slice(
        effectiveBytes.byteOffset,
        effectiveBytes.byteOffset + effectiveBytes.byteLength
      ) as ArrayBuffer;

      await renderAsync(ab, containerRef.current, undefined, {
        className: 'plume-docx',
        inWrapper: true,
        ignoreWidth: false,
        ignoreHeight: false,
        breakPages: true,
        renderHeaders: true,
        renderFooters: true,
        renderAltChunks: false,
        experimental: false,
      });

      const wrapper = containerRef.current.querySelector('.plume-docx-wrapper') as HTMLElement | null;
      if (wrapper) {
        wrapper.style.background = 'transparent';
        wrapper.style.padding = '16px';
        wrapper.setAttribute('contenteditable', editable ? 'true' : 'false');
        wrapper.style.outline = 'none';
      }

      if (onExtractedTextChange) {
        onExtractedTextChange((containerRef.current.innerText || '').trim().slice(0, 24000));
      }
      setIsDirty(false);
    } catch (err: any) {
      setRenderError(err?.message || 'Impossible de formater ce document Word (.docx).');
    } finally {
      setRendering(false);
    }
  }, [originalBytes, editable, wordPatches, directEdits, onExtractedTextChange]);

  useEffect(() => {
    void renderFaithfulWord();
  }, [renderFaithfulWord]);

  const handleSaveDirectEdits = () => {
    if (!editable || !containerRef.current) return;
    const domNodes = Array.from(
      containerRef.current.querySelectorAll(
        '.plume-docx p, .plume-docx table td, .plume-docx table th'
      )
    );
    const nextMap: Record<number, string> = {};
    let idx = 0;
    for (const node of domNodes) {
      const text = (node.textContent || '').trim();
      if (text.length > 0) {
        nextMap[idx] = node.textContent || '';
        idx++;
      }
    }
    onChangeFaithfulData({
      ...faithfulData,
      directParagraphEdits: nextMap,
    });
    if (onExtractedTextChange) {
      onExtractedTextChange((containerRef.current.innerText || '').trim().slice(0, 24000));
    }
    setIsDirty(false);
    setSavedPulse(true);
    window.setTimeout(() => setSavedPulse(false), 2200);
  };

  const handleDownloadDocx = async () => {
    if (!originalBytes || downloading) return;
    setDownloading(true);
    try {
      const bytes = editable
        ? await applyWordPatchesToDocxBytes(originalBytes, wordPatches, directEdits)
        : originalBytes;
      const base = fileName.replace(/\.docx$/i, '');
      const outName = editable ? `${base}_modifie.docx` : fileName;
      triggerDocxDownload(bytes, outName);
    } finally {
      setDownloading(false);
    }
  };

  const handleImageFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !editable) return;
    let url = '';
    if (onUploadAssetFile) {
      const asset = await onUploadAssetFile(file);
      if (asset?.dataUrl) url = asset.dataUrl;
    }
    if (!url) {
      url = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
        reader.readAsDataURL(file);
      });
    }
    if (!url) return;
    onChangeFaithfulData({
      ...faithfulData,
      wordPatches: [
        ...wordPatches,
        {
          id: `wp_img_${Date.now()}`,
          kind: 'insert_image',
          imageUrl: url,
          caption: file.name.replace(/\.[^.]+$/, ''),
          createdBy: 'user',
          createdAt: new Date().toISOString(),
        },
      ],
    });
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      <input
        ref={imageInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={handleImageFileSelected}
        className="hidden"
      />

      {/* Header Word fidèle */}
      <header
        className={`min-h-12 shrink-0 border-b px-3 py-2 flex flex-wrap items-center justify-between gap-2 transition-colors ${
          isLight ? 'bg-white border-slate-200' : 'bg-[#121722]/95 border-white/[0.08]'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <WordFileIcon className="w-4 h-4 shrink-0" />
          <span
            className={`text-xs sm:text-sm font-bold truncate max-w-[200px] ${
              isLight ? 'text-slate-900' : 'text-white'
            }`}
          >
            {title}
          </span>
          {!editable && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-400/30">
              <Lock className="w-2.5 h-2.5" />
              <span>Original intact</span>
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {versionBar}

          {editable && (
            <>
              <button
                type="button"
                onClick={() => imageInputRef.current?.click()}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                  isLight
                    ? 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-800'
                    : 'bg-white/[0.06] hover:bg-white/[0.12] border-white/[0.10] text-zinc-100'
                }`}
              >
                <ImagePlus className="w-3.5 h-3.5 text-cyan-400" />
                <span className="hidden sm:inline">Image</span>
              </button>

              {isDirty && (
                <>
                  <button
                    type="button"
                    onClick={() => void renderFaithfulWord()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-rose-400/30 bg-rose-500/15 text-rose-300 hover:bg-rose-500/25"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Annuler</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveDirectEdits}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Enregistrer</span>
                  </button>
                </>
              )}

              {savedPulse && !isDirty && (
                <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-500/15 text-emerald-300 text-[11px] font-medium">
                  <Check className="w-3 h-3" />
                  <span>Synchronisé</span>
                </span>
              )}
            </>
          )}

          <div
            className={`flex items-center border rounded-lg ${
              isLight ? 'border-slate-200 bg-white' : 'border-white/[0.10] bg-[#141924]'
            }`}
          >
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(60, z - 10))}
              aria-label="Zoom arrière"
              className="p-1.5 hover:bg-white/[0.06]"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="px-1.5 text-xs font-mono tabular-nums">{zoom}%</span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(160, z + 10))}
              aria-label="Zoom avant"
              className="p-1.5 hover:bg-white/[0.06]"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => window.print()}
            title="Imprimer ou enregistrer en PDF"
            className={`p-1.5 rounded-lg border transition-colors ${
              isLight
                ? 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                : 'bg-white/[0.06] border-white/[0.10] text-zinc-200 hover:bg-white/[0.12]'
            }`}
          >
            <Printer className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={handleDownloadDocx}
            disabled={!originalBytes || downloading}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl disabled:opacity-45 transition-colors ${
              isLight
                ? 'bg-slate-900 text-white hover:bg-slate-800'
                : 'bg-white text-[#0B0E14] hover:bg-zinc-100'
            }`}
          >
            {downloading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <WordFileIcon className="w-3.5 h-3.5" />}
            <span>Télécharger Word</span>
          </button>
        </div>
      </header>

      {/* Bandeau info édition fidèle */}
      {editable && (
        <div
          className={`px-3.5 py-1.5 text-[11px] border-b flex items-center justify-between gap-2 ${
            isLight
              ? 'bg-sky-50 border-sky-200 text-sky-900'
              : 'bg-cyan-950/25 border-cyan-500/20 text-cyan-200'
          }`}
        >
          <span>
            Mode fidèle actif : cliquez directement dans le document Word pour écrire ou demandez à l’assistant IA de modifier. Votre fichier <strong>Original</strong> reste intact à droite.
          </span>
        </div>
      )}

      {/* Stage Word Haute Fidélité */}
      <div
        className={`flex-1 overflow-auto px-3 py-5 ${
          isLight ? 'bg-[#ECEFF4]' : 'dark-scroll bg-[#090C12]'
        }`}
      >
        {(loading || rendering) && (
          <div className="max-w-lg mx-auto py-16 text-center space-y-3">
            <Loader2 className="w-6 h-6 animate-spin text-cyan-400 mx-auto" />
            <p className="text-xs text-zinc-400">
              Chargement fidèle du document Word (.docx) depuis le cloud…
            </p>
          </div>
        )}

        {renderError && !loading && !rendering && (
          <div className="max-w-md mx-auto rounded-2xl border border-red-500/30 bg-red-950/30 p-5 text-center space-y-2">
            <p className="text-sm font-semibold text-red-300">Erreur d’affichage Word</p>
            <p className="text-xs text-red-200/80">{renderError}</p>
          </div>
        )}

        <div
          style={{
            transform: `scale(${zoom / 100})`,
            transformOrigin: 'top center',
          }}
          className="transition-transform"
        >
          <div
            ref={containerRef}
            onInput={() => {
              if (editable && !isDirty) setIsDirty(true);
            }}
            className="mx-auto doc-selectable-text"
          />

          {/* Images/Visuels ajoutés par l'utilisateur ou l'IA sur cette version */}
          {editable && imageInserts.length > 0 && (
            <div className="max-w-[780px] mx-auto mt-4 space-y-3">
              {imageInserts.map((img) => (
                <div
                  key={img.id}
                  className="bg-white rounded-xl border border-slate-200 p-3 shadow-lg text-slate-900"
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold text-slate-700">
                      {img.caption || 'Visuel ajouté'}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onChangeFaithfulData({
                          ...faithfulData,
                          wordPatches: wordPatches.filter((p) => p.id !== img.id),
                        })
                      }
                      className="p-1 text-slate-400 hover:text-red-600 rounded"
                      title="Retirer cette image"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <img
                    src={img.imageUrl}
                    alt={img.caption || 'Visuel'}
                    className="max-h-[420px] mx-auto object-contain rounded"
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
