import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { renderAsync } from 'docx-preview';
import { Check, Loader2, RotateCcw, Save, Trash2 } from 'lucide-react';
import type { FaithfulVersionPayload, StudioAsset, WorkspaceTheme } from '../types/studio';
import { applyWordPatchesToDocxBytes, triggerDocxDownload } from '../utils/wordPatchEngine';
import { WordStyleRibbon, type WordRibbonFormatState } from './WordStyleRibbon';

interface WordFaithfulWorkspaceProps {
  theme?: WorkspaceTheme;
  cloudStatus?: 'idle' | 'saving' | 'saved' | 'error';
  title: string;
  fileName: string;
  originalBytes: Uint8Array | null;
  loading: boolean;
  editable: boolean;
  isExpanded?: boolean;
  onToggleExpand?: () => void;
  onSwitchToModified?: () => void;
  versionBar?: React.ReactNode;
  faithfulData: FaithfulVersionPayload;
  onChangeFaithfulData: (next: FaithfulVersionPayload) => void;
  onUploadAssetFile?: (file: File) => Promise<StudioAsset | null>;
  onExtractedTextChange?: (plainText: string) => void;
}

export function WordFaithfulWorkspace({
  theme = 'light',
  cloudStatus = 'saved',
  title,
  fileName,
  originalBytes,
  loading,
  editable,
  isExpanded = false,
  onToggleExpand,
  onSwitchToModified,
  versionBar,
  faithfulData,
  onChangeFaithfulData,
  onUploadAssetFile,
  onExtractedTextChange,
}: WordFaithfulWorkspaceProps) {
  const isLight = theme === 'light';
  const scrollWrapRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const onExtractedTextChangeRef = useRef(onExtractedTextChange);
  onExtractedTextChangeRef.current = onExtractedTextChange;

  // Empêche le re-rendu brutal du DOM après une sauvegarde manuelle (le DOM contient déjà les saisies !)
  const skipNextRenderSigRef = useRef<string | null>(null);
  const lastRenderedSigRef = useRef<string>('');
  const lastOriginalBytesRef = useRef<Uint8Array | null>(null);
  const hasRenderedOnceRef = useRef(false);
  const renderSeqRef = useRef(0);

  const [rendering, setRendering] = useState(false);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(100);
  const [isDirty, setIsDirty] = useState(false);
  const [savedPulse, setSavedPulse] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const [formatState, setFormatState] = useState<WordRibbonFormatState>({
    fontFamily: 'Calibri',
    fontSize: 12,
    bold: false,
    italic: false,
    underline: false,
    strikethrough: false,
    color: '#0F172A',
    bgColor: 'transparent',
    align: 'left',
  });

  const wordPatches = useMemo(() => faithfulData.wordPatches || [], [faithfulData.wordPatches]);
  const directEdits = useMemo(
    () => faithfulData.directParagraphEdits || {},
    [faithfulData.directParagraphEdits]
  );
  const imageInserts = useMemo(
    () => wordPatches.filter((p) => p.kind === 'insert_image' && p.imageUrl),
    [wordPatches]
  );

  // Empreinte stable du contenu effectif à dessiner (ignore les re-renders parent sans changement réel)
  const contentRenderSig = useMemo(() => {
    if (!editable) return 'ORIGINAL';
    const textPatches = wordPatches.filter((p) => p.kind !== 'insert_image');
    return `EDIT::${JSON.stringify(textPatches)}::${JSON.stringify(directEdits)}`;
  }, [editable, wordPatches, directEdits]);

  const renderFaithfulWord = useCallback(
    async (force = false) => {
      if (!containerRef.current || !originalBytes) return;

      const sameBytes = lastOriginalBytesRef.current === originalBytes;
      if (!force && sameBytes && lastRenderedSigRef.current === contentRenderSig) {
        // Mettre simplement à jour contenteditable sans toucher au DOM
        const existingWrapper = containerRef.current.querySelector('.plume-docx-wrapper') as HTMLElement | null;
        if (existingWrapper) {
          existingWrapper.setAttribute('contenteditable', editable ? 'true' : 'false');
        }
        return;
      }

      if (!force && sameBytes && skipNextRenderSigRef.current === contentRenderSig) {
        skipNextRenderSigRef.current = null;
        lastRenderedSigRef.current = contentRenderSig;
        return;
      }

      const seq = ++renderSeqRef.current;
      // N'afficher le spinner pleine page que lors du tout premier chargement, jamais pendant une édition !
      if (!hasRenderedOnceRef.current || !sameBytes) {
        setRendering(true);
      }
      setRenderError(null);

      try {
        const effectiveBytes = editable
          ? await applyWordPatchesToDocxBytes(originalBytes, wordPatches, directEdits)
          : originalBytes;

        if (seq !== renderSeqRef.current || !containerRef.current) return;

        // Rendu offscreen puis swap atomique en préservant scrollTop (ZÉRO flash blanc !)
        const offscreen = document.createElement('div');
        const ab = effectiveBytes.buffer.slice(
          effectiveBytes.byteOffset,
          effectiveBytes.byteOffset + effectiveBytes.byteLength
        ) as ArrayBuffer;

        await renderAsync(ab, offscreen, undefined, {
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

        if (seq !== renderSeqRef.current || !containerRef.current) return;

        const prevScrollTop = scrollWrapRef.current?.scrollTop ?? 0;
        containerRef.current.replaceChildren(...Array.from(offscreen.childNodes));

        const wrapper = containerRef.current.querySelector('.plume-docx-wrapper') as HTMLElement | null;
        if (wrapper) {
          wrapper.style.background = 'transparent';
          wrapper.style.padding = '16px';
          wrapper.setAttribute('contenteditable', editable ? 'true' : 'false');
          wrapper.style.outline = 'none';
        }

        if (scrollWrapRef.current && sameBytes) {
          scrollWrapRef.current.scrollTop = prevScrollTop;
        }

        lastOriginalBytesRef.current = originalBytes;
        lastRenderedSigRef.current = contentRenderSig;
        hasRenderedOnceRef.current = true;

        onExtractedTextChangeRef.current?.((containerRef.current.innerText || '').trim().slice(0, 24000));
        setIsDirty(false);
      } catch (err: any) {
        if (seq === renderSeqRef.current) {
          setRenderError(err?.message || 'Impossible de formater ce document Word (.docx).');
        }
      } finally {
        if (seq === renderSeqRef.current) {
          setRendering(false);
        }
      }
    },
    [originalBytes, editable, wordPatches, directEdits, contentRenderSig]
  );

  useEffect(() => {
    void renderFaithfulWord(false);
  }, [renderFaithfulWord]);

  const handleRibbonFormat = (patch: Partial<WordRibbonFormatState>) => {
    if (!editable) return;
    setFormatState((prev) => ({ ...prev, ...patch }));
    try {
      if (patch.bold !== undefined) document.execCommand('bold');
      if (patch.italic !== undefined) document.execCommand('italic');
      if (patch.underline !== undefined) document.execCommand('underline');
      if (patch.strikethrough !== undefined) document.execCommand('strikeThrough');
      if (patch.fontFamily) document.execCommand('fontName', false, patch.fontFamily);
      if (patch.color) document.execCommand('foreColor', false, patch.color);
      if (patch.bgColor) {
        document.execCommand(
          'hiliteColor',
          false,
          patch.bgColor === 'transparent' ? 'transparent' : patch.bgColor
        );
      }
      if (patch.align) {
        const map = {
          left: 'justifyLeft',
          center: 'justifyCenter',
          right: 'justifyRight',
          justify: 'justifyFull',
        } as const;
        document.execCommand(map[patch.align]);
      }
      setIsDirty(true);
    } catch {}
  };

  const handleSaveDirectEdits = () => {
    if (!editable || !containerRef.current) return;
    const domNodes = Array.from(
      containerRef.current.querySelectorAll('.plume-docx p, .plume-docx table td, .plume-docx table th')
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
    const textPatches = wordPatches.filter((p) => p.kind !== 'insert_image');
    skipNextRenderSigRef.current = `EDIT::${JSON.stringify(textPatches)}::${JSON.stringify(nextMap)}`;

    onChangeFaithfulData({
      ...faithfulData,
      directParagraphEdits: nextMap,
    });
    onExtractedTextChangeRef.current?.((containerRef.current.innerText || '').trim().slice(0, 24000));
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

  const handleInsertParagraph = () => {
    if (!editable) return;
    onChangeFaithfulData({
      ...faithfulData,
      wordPatches: [
        ...wordPatches,
        {
          id: `wp_txt_${Date.now()}`,
          kind: 'append_paragraph',
          text: 'Nouveau paragraphe ajouté dans le document Word.',
          createdBy: 'user',
          createdAt: new Date().toISOString(),
        },
      ],
    });
  };

  const handleInsertTable = () => {
    if (!editable) return;
    onChangeFaithfulData({
      ...faithfulData,
      wordPatches: [
        ...wordPatches,
        {
          id: `wp_tbl_${Date.now()}`,
          kind: 'append_table',
          table: {
            headers: ['Élément', 'Description', 'Valeur'],
            rows: [
              ['Ligne 1', 'Détail principal', '—'],
              ['Ligne 2', 'Détail complémentaire', '—'],
            ],
          },
          createdBy: 'user',
          createdAt: new Date().toISOString(),
        },
      ],
    });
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

      <WordStyleRibbon
        theme={theme}
        formatKind="docx"
        title={title}
        cloudStatus={isDirty ? 'saving' : cloudStatus}
        isViewingOriginal={!editable}
        onSwitchToModified={onSwitchToModified}
        versionBar={versionBar}
        canUndo={editable}
        canRedo={editable}
        onUndo={() => {
          try {
            document.execCommand('undo');
          } catch {}
        }}
        onRedo={() => {
          try {
            document.execCommand('redo');
          } catch {}
        }}
        formatEnabled={editable}
        formatState={formatState}
        onFormatChange={handleRibbonFormat}
        onClearFormat={() => {
          try {
            document.execCommand('removeFormat');
          } catch {}
        }}
        canInsert={editable}
        onInsertText={handleInsertParagraph}
        onInsertImage={() => imageInputRef.current?.click()}
        onInsertTable={handleInsertTable}
        zoomPercent={zoom}
        onZoomOut={() => setZoom((z) => Math.max(60, z - 10))}
        onZoomIn={() => setZoom((z) => Math.min(160, z + 10))}
        onZoomReset={() => setZoom(100)}
        onExportWord={handleDownloadDocx}
        exportingWord={downloading}
        onPrint={() => window.print()}
        isExpanded={isExpanded}
        onToggleExpand={onToggleExpand}
        extraHeaderActions={
          editable && isDirty ? (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => void renderFaithfulWord(true)}
                className="h-7 px-2 flex items-center gap-1 rounded-md border border-red-300 bg-red-50 text-red-700 text-[11px] font-bold cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Annuler</span>
              </button>
              <button
                type="button"
                onClick={handleSaveDirectEdits}
                className="h-7 px-2.5 flex items-center gap-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
              >
                <Save className="w-3 h-3" />
                <span>Enregistrer</span>
              </button>
            </div>
          ) : savedPulse ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold">
              <Check className="w-3 h-3" />
              <span>Synchronisé</span>
            </span>
          ) : undefined
        }
      />

      {/* Zone papier Word haute fidélité */}
      <div
        ref={scrollWrapRef}
        className={`flex-1 overflow-auto px-4 py-6 ${isLight ? 'bg-[#E5E9F0]' : 'dark-scroll bg-[#0A0E17]'}`}
      >
        {(loading || rendering) && !hasRenderedOnceRef.current && (
          <div className="max-w-lg mx-auto py-16 text-center space-y-3">
            <Loader2 className="w-6 h-6 animate-spin text-blue-600 mx-auto" />
            <p className="text-xs text-slate-500">Chargement fidèle du document Word (.docx)…</p>
          </div>
        )}

        {renderError && !loading && !rendering && (
          <div className="max-w-md mx-auto p-5 rounded-xl bg-white border border-red-200 text-center space-y-2 shadow">
            <p className="text-sm font-bold text-red-600">Erreur d’affichage Word</p>
            <p className="text-xs text-slate-600">{renderError}</p>
          </div>
        )}

        <div
          className="mx-auto transition-transform origin-top"
          style={{ transform: zoom !== 100 ? `scale(${zoom / 100})` : undefined }}
        >
          <div
            ref={containerRef}
            onInput={() => {
              if (editable) setIsDirty(true);
            }}
            className="mx-auto"
          />

          {editable && imageInserts.length > 0 && (
            <div className="max-w-[780px] mx-auto mt-4 bg-white border border-slate-300 shadow-md p-5 space-y-4">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Visuels ajoutés dans cette version ({imageInserts.length})
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {imageInserts.map((img) => (
                  <div key={img.id} className="relative group border border-slate-200 rounded p-2 bg-slate-50">
                    <img src={img.imageUrl} alt={img.caption || 'Visuel'} className="w-full max-h-56 object-contain bg-white" />
                    {img.caption && <p className="text-[11px] text-slate-600 mt-1.5 text-center">{img.caption}</p>}
                    <button
                      type="button"
                      onClick={() =>
                        onChangeFaithfulData({
                          ...faithfulData,
                          wordPatches: wordPatches.filter((w) => w.id !== img.id),
                        })
                      }
                      className="absolute top-2 right-2 p-1 rounded bg-white/95 border border-slate-300 text-red-600 opacity-0 group-hover:opacity-100 transition cursor-pointer"
                      title="Supprimer cette image"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
