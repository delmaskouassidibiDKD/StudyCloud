import { useRef, useState } from 'react';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Highlighter,
  ImagePlus,
  Italic,
  Layers,
  Loader2,
  Palette,
  PanelLeft,
  Plus,
  Redo2,
  RemoveFormatting,
  Trash2,
  Underline,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  BlockTextStyle,
  CreativeDocument,
  DocBlock,
  DocumentTheme,
  PageOrientation,
  StudioAsset,
  WorkspaceTheme,
} from '../types/studio';
import {
  exportCreativeToDocx,
  exportCreativeToPdf,
  triggerFileDownload,
} from '../utils/creativeExport';
import {
  applyFormatToRange,
  clearFormattingInRange,
  resolveBlockRuns,
  type InlineStyleFormat,
} from '../utils/richTextRuns';
import { PdfFileIcon, WordFileIcon } from './FileFormatIcons';
import { StudioCertificateFrame, StudioDocumentCover } from './StudioCoverRenderer';
import {
  RichTextEditable,
  restoreCharacterRange,
  type ActiveTextTarget,
} from './RichTextEditable';

interface CreativeDocumentWorkspaceProps {
  theme?: WorkspaceTheme;
  hideNavigation?: boolean;
  versionBar?: React.ReactNode;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  document: CreativeDocument;
  assets: StudioAsset[];
  activeSectionIndex: number;
  onSelectSection: (idx: number) => void;
  onChangeDocument: (next: CreativeDocument, coalesceTyping?: boolean) => void;
  onUploadAsset: (asset: StudioAsset) => void;
  onUploadAssetFile?: (file: File) => Promise<StudioAsset | null>;
  onApplyAssetToCover: (dataUrl: string) => void;
  onInsertAssetInSection: (sectionIdx: number, dataUrl: string, caption: string) => void;
}

type LeftTab = 'sommaire' | 'visuels' | 'style';

const ACCENT_SWATCHES = [
  { hex: '#1E3A8A', label: 'Bleu marine' },
  { hex: '#0F172A', label: 'Anthracite' },
  { hex: '#14532D', label: 'Vert forêt' },
  { hex: '#7C2D12', label: 'Bordeaux' },
  { hex: '#4C1D95', label: 'Prune sobre' },
];

const TEXT_COLOR_SWATCHES = [
  { hex: '#1E293B', label: 'Noir encre' },
  { hex: '#1E3A8A', label: 'Bleu marine' },
  { hex: '#DC2626', label: 'Rouge' },
  { hex: '#15803D', label: 'Vert forêt' },
  { hex: '#B45309', label: 'Ambre / Orange' },
  { hex: '#6D28D9', label: 'Violet' },
  { hex: '#64748B', label: 'Gris' },
];

const HIGHLIGHT_SWATCHES = [
  { hex: '#FEF08A', label: 'Jaune' },
  { hex: '#BAE6FD', label: 'Bleu ciel' },
  { hex: '#BBF7D0', label: 'Vert menthe' },
  { hex: '#FBCFE8', label: 'Rose' },
];

const THEME_OPTIONS: Array<{ id: DocumentTheme; label: string; desc: string }> = [
  { id: 'editorial', label: 'Éditorial', desc: 'Titres serif, idéal e-books & guides' },
  { id: 'moderne', label: 'Moderne Pro', desc: 'Sans-serif net pour rapports, CV & devis' },
  { id: 'certificat', label: 'Certificat', desc: 'Centré solennel avec double cadre' },
  { id: 'livre', label: 'Livre & Théâtre', desc: 'Typographie littéraire & dialogues' },
];

function slugifyFilename(title: string): string {
  return (
    title
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 60) || 'Plume_Studio_Document'
  );
}

export function CreativeDocumentWorkspace({
  theme = 'dark',
  hideNavigation = false,
  versionBar,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  document: doc,
  assets,
  activeSectionIndex,
  onSelectSection,
  onChangeDocument,
  onUploadAsset,
  onUploadAssetFile,
  onApplyAssetToCover,
  onInsertAssetInSection,
}: CreativeDocumentWorkspaceProps) {
  const isLight = theme === 'light';
  const [leftTab, setLeftTab] = useState<LeftTab>('sommaire');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportingWord, setExportingWord] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [activeTextTarget, setActiveTextTarget] = useState<ActiveTextTarget | null>(null);

  const imageUploadRef = useRef<HTMLInputElement | null>(null);
  const sectionRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const coverRef = useRef<HTMLDivElement | null>(null);

  const isSerifBody = doc.theme === 'livre' || doc.theme === 'certificat';
  const isSerifHeading = doc.theme !== 'moderne';

  const scrollToSection = (idx: number) => {
    onSelectSection(idx);
    setMobileNavOpen(false);
    if (idx === -1) {
      coverRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      sectionRefs.current.get(idx)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const updateMeta = (patch: Partial<CreativeDocument>, coalesceTyping = false) => {
    onChangeDocument({ ...doc, ...patch }, coalesceTyping);
  };

  const updateSection = (
    sIdx: number,
    patch: Partial<CreativeDocument['sections'][number]>
  ) => {
    const nextSections = doc.sections.map((sec, idx) =>
      idx === sIdx ? { ...sec, ...patch } : sec
    );
    onChangeDocument({ ...doc, sections: nextSections }, true);
  };

  const updateBlock = (
    sIdx: number,
    bIdx: number,
    patch: Partial<DocBlock>,
    coalesceTyping = true
  ) => {
    const nextSections = doc.sections.map((sec, idx) => {
      if (idx !== sIdx) return sec;
      const nextBlocks = sec.blocks.map((blk, j) => (j === bIdx ? { ...blk, ...patch } : blk));
      return { ...sec, blocks: nextBlocks };
    });
    onChangeDocument({ ...doc, sections: nextSections }, coalesceTyping);
  };

  const deleteBlock = (sIdx: number, bIdx: number) => {
    const nextSections = doc.sections.map((sec, idx) => {
      if (idx !== sIdx) return sec;
      return { ...sec, blocks: sec.blocks.filter((_, j) => j !== bIdx) };
    });
    setActiveTextTarget(null);
    onChangeDocument({ ...doc, sections: nextSections }, false);
  };

  const applyInlineStyleToActiveText = (patch: InlineStyleFormat) => {
    if (!activeTextTarget) return;
    const { sectionIndex, blockIndex, start, end, hasRangeSelection, element } = activeTextTarget;
    const section = doc.sections[sectionIndex];
    const block = section?.blocks[blockIndex];
    if (!block) return;

    const currentRuns = resolveBlockRuns(block.text, block.runs);
    const totalLen = currentRuns.reduce((sum, r) => sum + r.text.length, 0);
    if (totalLen === 0) return;

    const from = hasRangeSelection ? start : 0;
    const to = hasRangeSelection ? end : totalLen;
    const nextRuns = applyFormatToRange(currentRuns, from, to, patch);
    updateBlock(
      sectionIndex,
      blockIndex,
      {
        text: nextRuns.map((r) => r.text).join(''),
        runs: nextRuns,
      },
      false
    );

    if (hasRangeSelection) {
      window.requestAnimationFrame(() => {
        if (document.body.contains(element)) {
          element.focus();
          restoreCharacterRange(element, start, end);
        }
      });
    }
  };

  const applyBlockAlignToActiveText = (align: BlockTextStyle['align']) => {
    if (!activeTextTarget) return;
    const { sectionIndex, blockIndex } = activeTextTarget;
    const block = doc.sections[sectionIndex]?.blocks[blockIndex];
    if (!block) return;
    updateBlock(
      sectionIndex,
      blockIndex,
      {
        style: { ...(block.style ?? {}), align },
      },
      false
    );
  };

  const clearActiveTextFormatting = () => {
    if (!activeTextTarget) return;
    const { sectionIndex, blockIndex, start, end, hasRangeSelection } = activeTextTarget;
    const block = doc.sections[sectionIndex]?.blocks[blockIndex];
    if (!block) return;
    const currentRuns = resolveBlockRuns(block.text, block.runs);
    const nextRuns = clearFormattingInRange(
      currentRuns,
      hasRangeSelection ? start : 0,
      hasRangeSelection ? end : 0
    );
    updateBlock(
      sectionIndex,
      blockIndex,
      {
        text: nextRuns.map((r) => r.text).join(''),
        runs: nextRuns,
        style: hasRangeSelection ? block.style : undefined,
      },
      false
    );
  };

  const addBlock = (sIdx: number, type: DocBlock['type']) => {
    const id = `blk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    let newBlock: DocBlock;
    if (type === 'heading') {
      newBlock = { id, type: 'heading', text: 'Nouveau sous-titre' };
    } else if (type === 'bullets') {
      newBlock = { id, type: 'bullets', items: ['Premier point clé', 'Deuxième point clé'] };
    } else if (type === 'quote') {
      newBlock = { id, type: 'quote', text: 'Citation ou encadré à mettre en valeur.' };
    } else if (type === 'dialogue') {
      newBlock = {
        id,
        type: 'dialogue',
        speaker: 'PERSONNAGE',
        stageDirection: 'avec calme',
        text: 'Réplique du personnage.',
      };
    } else if (type === 'table') {
      newBlock = {
        id,
        type: 'table',
        table: {
          headers: ['Désignation', 'Quantité', 'Prix unitaire', 'Total'],
          rows: [
            ['Prestation principale', '1', '150 000 FCFA', '150 000 FCFA'],
            ['Total général', '', '', '150 000 FCFA'],
          ],
        },
      };
    } else if (type === 'signature') {
      newBlock = {
        id,
        type: 'signature',
        signature: {
          placeAndDate: 'Fait à Abidjan, le …',
          leftLabel: 'Le Directeur',
          leftName: 'Nom du signataire',
          rightLabel: 'Le Responsable',
          rightName: 'Nom du signataire',
        },
      };
    } else {
      newBlock = { id, type: 'paragraph', text: 'Nouveau paragraphe à rédiger.' };
    }

    const nextSections = doc.sections.map((sec, idx) =>
      idx === sIdx ? { ...sec, blocks: [...sec.blocks, newBlock] } : sec
    );
    onChangeDocument({ ...doc, sections: nextSections });
  };

  const addSection = () => {
    const newSec = {
      id: `sec-${Date.now()}`,
      title: `Section ${doc.sections.length + 1}`,
      blocks: [
        {
          id: `blk-${Date.now()}`,
          type: 'paragraph' as const,
          text: 'Rédigez cette nouvelle section ou demandez à l’assistant à gauche de la compléter.',
        },
      ],
    };
    const nextIdx = doc.sections.length;
    onChangeDocument({ ...doc, sections: [...doc.sections, newSec] });
    window.setTimeout(() => scrollToSection(nextIdx), 60);
  };

  const deleteSection = (sIdx: number) => {
    if (doc.sections.length <= 1) return;
    const next = doc.sections.filter((_, idx) => idx !== sIdx);
    onChangeDocument({ ...doc, sections: next });
    onSelectSection(Math.max(0, Math.min(activeSectionIndex, next.length - 1)));
  };

  const handleLocalImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) return;
    if (file.size > 5 * 1024 * 1024) return;
    if (onUploadAssetFile) {
      const uploaded = await onUploadAssetFile(file);
      if (uploaded) setLeftTab('visuels');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      const asset: StudioAsset = {
        id: `img-${Date.now()}`,
        label: file.name.replace(/\.[^.]+$/, ''),
        dataUrl,
        aspectRatio: '16:9',
        createdAt: new Date().toISOString(),
      };
      onUploadAsset(asset);
      setLeftTab('visuels');
    };
    reader.readAsDataURL(file);
  };

  const handleExportPdf = async () => {
    if (exportingPdf) return;
    setExportingPdf(true);
    setExportError(null);
    try {
      const bytes = await exportCreativeToPdf(doc);
      triggerFileDownload(bytes, `${slugifyFilename(doc.title)}.pdf`, 'application/pdf');
    } catch {
      setExportError('Erreur lors de la génération du PDF.');
    } finally {
      setExportingPdf(false);
    }
  };

  const handleExportWord = async () => {
    if (exportingWord) return;
    setExportingWord(true);
    setExportError(null);
    try {
      const bytes = await exportCreativeToDocx(doc);
      triggerFileDownload(
        bytes,
        `${slugifyFilename(doc.title)}.docx`,
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      );
    } catch {
      setExportError('Erreur lors de la génération du fichier Word.');
    } finally {
      setExportingWord(false);
    }
  };

  const renderSidebarContent = () => (
    <aside
      className={`flex flex-col h-full w-[256px] shrink-0 transition-colors ${
        isLight
          ? 'bg-slate-50 border-r border-slate-200 text-slate-900'
          : 'bg-[#0D1119] border-r border-white/[0.08] text-[#E6E9F0]'
      }`}
    >
      <div
        className={`p-3 border-b space-y-2.5 ${
          isLight ? 'border-slate-200' : 'border-white/[0.07]'
        }`}
      >
        <span
          className={`text-[11px] font-semibold uppercase tracking-[0.12em] block ${
            isLight ? 'text-slate-500' : 'text-zinc-400'
          }`}
        >
          Navigation du document
        </span>
        <div
          className={`grid grid-cols-3 gap-1 p-1 rounded-xl border ${
            isLight
              ? 'bg-slate-200/70 border-slate-200'
              : 'bg-[#090C12] border-white/[0.08]'
          }`}
        >
          {(
            [
              ['sommaire', 'Sommaire'],
              ['visuels', 'Visuels'],
              ['style', 'Style'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setLeftTab(id)}
              className={`py-1.5 text-[11px] font-medium rounded-lg transition-all whitespace-nowrap ${
                leftTab === id
                  ? isLight
                    ? 'bg-white text-slate-900 border border-slate-200 shadow-xs'
                    : 'bg-gradient-to-b from-[#1D2433] to-[#151A26] text-white border border-white/[0.11] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
                  : isLight
                    ? 'text-slate-600 hover:text-slate-900'
                    : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {leftTab === 'sommaire' && (
        <div className={`flex-1 overflow-y-auto p-2.5 space-y-1 ${isLight ? '' : 'dark-scroll'}`}>
          {doc.showCover && doc.category !== 'certificat' && (
            <button
              type="button"
              onClick={() => scrollToSection(-1)}
              className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left text-xs font-medium transition-colors ${
                activeSectionIndex === -1
                  ? isLight
                    ? 'bg-sky-50 text-sky-900 border border-sky-200'
                    : 'bg-cyan-400/12 text-cyan-100 border border-cyan-300/25'
                  : isLight
                    ? 'text-slate-700 hover:bg-slate-200/60 hover:text-slate-950'
                    : 'text-zinc-300 hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              <span className="truncate">Page de couverture</span>
              <span
                className={`text-[11px] font-mono tabular-nums ${
                  isLight ? 'text-slate-400' : 'text-zinc-500'
                }`}
              >
                1
              </span>
            </button>
          )}

          {doc.sections.map((sec, idx) => (
            <div
              key={sec.id}
              className={`group flex items-center gap-1 rounded-lg transition-colors ${
                activeSectionIndex === idx
                  ? isLight
                    ? 'bg-sky-50 border border-sky-200'
                    : 'bg-cyan-400/12 border border-cyan-300/25'
                  : isLight
                    ? 'hover:bg-slate-200/60'
                    : 'hover:bg-white/[0.05]'
              }`}
            >
              <button
                type="button"
                onClick={() => scrollToSection(idx)}
                className={`flex-1 flex items-center justify-between gap-2 px-2.5 py-2 text-left text-xs font-medium min-w-0 ${
                  activeSectionIndex === idx
                    ? isLight
                      ? 'text-sky-900'
                      : 'text-cyan-100'
                    : isLight
                      ? 'text-slate-700 hover:text-slate-950'
                      : 'text-zinc-300 hover:text-white'
                }`}
              >
                <span className="truncate">{sec.title}</span>
                <span
                  className={`text-[11px] font-mono tabular-nums shrink-0 ${
                    isLight ? 'text-slate-400' : 'text-zinc-500'
                  }`}
                >
                  {doc.showCover && doc.category !== 'certificat' ? idx + 2 : idx + 1}
                </span>
              </button>
              {doc.sections.length > 1 && (
                <button
                  type="button"
                  onClick={() => deleteSection(idx)}
                  title="Supprimer cette section"
                  aria-label="Supprimer cette section"
                  className={`opacity-0 group-hover:opacity-100 p-1 mr-1 rounded transition-opacity ${
                    isLight
                      ? 'text-slate-400 hover:text-red-600'
                      : 'text-zinc-500 hover:text-red-400'
                  }`}
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </div>
          ))}

          <div className="pt-2">
            <button
              type="button"
              onClick={addSection}
              className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-dashed text-xs font-medium transition-colors ${
                isLight
                  ? 'border-slate-300 text-slate-600 hover:text-slate-900 hover:border-sky-400 hover:bg-sky-50/50'
                  : 'border-white/[0.14] text-zinc-300 hover:text-white hover:border-cyan-400/45 hover:bg-white/[0.04]'
              }`}
            >
              <Plus className={`w-3.5 h-3.5 ${isLight ? 'text-sky-600' : 'text-cyan-300'}`} />
              <span>Ajouter une section</span>
            </button>
          </div>
        </div>
      )}

      {leftTab === 'visuels' && (
        <div className={`flex-1 overflow-y-auto p-3 space-y-3 ${isLight ? '' : 'dark-scroll'}`}>
          <button
            type="button"
            onClick={() => imageUploadRef.current?.click()}
            className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold transition-colors ${
              isLight
                ? 'bg-slate-900 text-white hover:bg-slate-800 shadow-xs'
                : 'bg-white text-[#0B0E14] hover:bg-zinc-100 shadow-[0_6px_16px_rgba(255,255,255,0.14)]'
            }`}
          >
            <ImagePlus className="w-3.5 h-3.5" />
            <span>Importer une image</span>
          </button>

          {assets.length === 0 ? (
            <p
              className={`text-xs leading-relaxed text-center py-6 ${
                isLight ? 'text-slate-500' : 'text-zinc-500'
              }`}
            >
              Générez une illustration depuis l’assistant à gauche (bouton Visuel) ou importez une
              photo ici.
            </p>
          ) : (
            <div className="space-y-2.5">
              {assets.map((asset) => (
                <div
                  key={asset.id}
                  className={`rounded-xl border overflow-hidden ${
                    isLight
                      ? 'border-slate-200 bg-white shadow-xs'
                      : 'border-white/[0.10] bg-[#131823] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
                  }`}
                >
                  <img
                    src={asset.dataUrl}
                    alt={asset.label}
                    className="w-full h-28 object-cover bg-white"
                  />
                  <div className="p-2.5 space-y-2">
                    <p
                      className={`text-[11px] font-medium truncate ${
                        isLight ? 'text-slate-800' : 'text-zinc-200'
                      }`}
                    >
                      {asset.label}
                    </p>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => onApplyAssetToCover(asset.dataUrl)}
                        className={`px-2 py-1.5 text-[11px] font-medium rounded-lg border transition-all ${
                          isLight
                            ? 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                            : 'bg-gradient-to-b from-[#1D2432] to-[#151A25] border-white/[0.10] text-zinc-200 hover:text-white'
                        }`}
                      >
                        Couverture
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onInsertAssetInSection(
                            Math.max(0, activeSectionIndex),
                            asset.dataUrl,
                            asset.label
                          )
                        }
                        className={`px-2 py-1.5 text-[11px] font-semibold rounded-lg transition-colors ${
                          isLight
                            ? 'bg-slate-900 text-white hover:bg-slate-800'
                            : 'bg-white text-[#0B0E14] hover:bg-zinc-100'
                        }`}
                      >
                        Insérer
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {leftTab === 'style' && (
        <div className={`flex-1 overflow-y-auto p-3 space-y-4 ${isLight ? '' : 'dark-scroll'}`}>
          <div className="space-y-1.5">
            <span
              className={`text-[11px] font-semibold flex items-center gap-1.5 ${
                isLight ? 'text-slate-600' : 'text-zinc-400'
              }`}
            >
              <Palette className={`w-3.5 h-3.5 ${isLight ? 'text-sky-600' : 'text-cyan-300'}`} />
              Style éditorial
            </span>
            <div className="space-y-1.5">
              {THEME_OPTIONS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => updateMeta({ theme: t.id })}
                  className={`w-full text-left px-3 py-2.5 rounded-xl border text-xs transition-all ${
                    doc.theme === t.id
                      ? isLight
                        ? 'bg-sky-50 border-sky-300 text-sky-950 shadow-xs'
                        : 'bg-cyan-400/12 border-cyan-300/35 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                      : isLight
                        ? 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-slate-300'
                        : 'bg-[#131823] border-white/[0.08] text-zinc-300 hover:bg-[#19202F] hover:border-white/[0.14]'
                  }`}
                >
                  <p className="font-semibold">{t.label}</p>
                  <p
                    className={`text-[11px] mt-0.5 ${
                      isLight ? 'text-slate-500' : 'text-zinc-400'
                    }`}
                  >
                    {t.desc}
                  </p>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <span
              className={`text-[11px] font-semibold flex items-center gap-1.5 ${
                isLight ? 'text-slate-600' : 'text-zinc-400'
              }`}
            >
              <Layers className={`w-3.5 h-3.5 ${isLight ? 'text-sky-600' : 'text-cyan-300'}`} />
              Format A4
            </span>
            <div
              className={`grid grid-cols-2 gap-1 p-1 rounded-xl border ${
                isLight
                  ? 'bg-slate-200/70 border-slate-200'
                  : 'bg-[#090C12] border-white/[0.08]'
              }`}
            >
              {(
                [
                  ['portrait', 'Portrait'],
                  ['landscape', 'Paysage'],
                ] as Array<[PageOrientation, string]>
              ).map(([orient, label]) => (
                <button
                  key={orient}
                  type="button"
                  onClick={() => updateMeta({ orientation: orient })}
                  className={`py-1.5 text-xs font-medium rounded-lg transition-all ${
                    doc.orientation === orient
                      ? isLight
                        ? 'bg-white text-slate-900 border border-slate-200 shadow-xs'
                        : 'bg-gradient-to-b from-[#1D2433] to-[#151A26] text-white border border-white/[0.11] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
                      : isLight
                        ? 'text-slate-600 hover:text-slate-900'
                        : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div
            className={`space-y-2.5 pt-2 border-t ${
              isLight ? 'border-slate-200' : 'border-white/[0.07]'
            }`}
          >
            <label
              className={`flex items-center justify-between gap-2 text-xs cursor-pointer ${
                isLight ? 'text-slate-800' : 'text-zinc-200'
              }`}
            >
              <span>Encadrement double filet</span>
              <input
                type="checkbox"
                checked={doc.showBorder}
                onChange={(e) => updateMeta({ showBorder: e.target.checked })}
                className={`rounded ${
                  isLight ? 'border-slate-300 accent-sky-600' : 'border-white/20 bg-[#141924] accent-cyan-400'
                }`}
              />
            </label>
            {doc.category !== 'certificat' && (
              <label
                className={`flex items-center justify-between gap-2 text-xs cursor-pointer ${
                  isLight ? 'text-slate-800' : 'text-zinc-200'
                }`}
              >
                <span>Page de couverture</span>
                <input
                  type="checkbox"
                  checked={doc.showCover}
                  onChange={(e) => updateMeta({ showCover: e.target.checked })}
                  className={`rounded ${
                    isLight ? 'border-slate-300 accent-sky-600' : 'border-white/20 bg-[#141924] accent-cyan-400'
                  }`}
                />
              </label>
            )}
          </div>

          <div
            className={`space-y-2 pt-2 border-t ${
              isLight ? 'border-slate-200' : 'border-white/[0.07]'
            }`}
          >
            <span
              className={`text-[11px] font-semibold ${
                isLight ? 'text-slate-600' : 'text-zinc-400'
              }`}
            >
              Couleur d’accent
            </span>
            <div className="flex items-center gap-2.5">
              {ACCENT_SWATCHES.map((s) => (
                <button
                  key={s.hex}
                  type="button"
                  onClick={() => updateMeta({ accentColor: s.hex })}
                  title={s.label}
                  aria-label={s.label}
                  style={{ backgroundColor: s.hex }}
                  className={`w-6 h-6 rounded-full border transition-transform ${
                    isLight ? 'border-slate-300' : 'border-white/20'
                  } ${
                    doc.accentColor.toLowerCase() === s.hex.toLowerCase()
                      ? isLight
                        ? 'ring-2 ring-offset-2 ring-offset-slate-50 ring-sky-500 scale-110'
                        : 'ring-2 ring-offset-2 ring-offset-[#0D1119] ring-cyan-300 scale-110'
                      : 'hover:scale-105'
                  }`}
                />
              ))}
            </div>
          </div>
        </div>
      )}
    </aside>
  );

  const sheetWidthClass =
    doc.orientation === 'landscape' ? 'w-full max-w-[820px] min-h-[580px]' : 'w-full max-w-[680px] min-h-[900px]';

  const sheetBorderBox = (children: React.ReactNode, ceremonial = false) => {
    if (!doc.showBorder && !ceremonial) {
      return <div className="p-10 sm:p-12 h-full flex flex-col">{children}</div>;
    }
    return (
      <div className="p-4 sm:p-5 h-full flex flex-col">
        <div
          style={{ borderColor: ceremonial ? doc.accentColor : '#27272A' }}
          className={`flex-1 flex flex-col p-1 ${ceremonial ? 'border-[2.5px]' : 'border'}`}
        >
          <div
            style={{ borderColor: ceremonial ? '#A1833C' : '#71717A' }}
            className="flex-1 flex flex-col border p-6 sm:p-9"
          >
            {children}
          </div>
        </div>
      </div>
    );
  };

  const paperShadowClass = isLight
    ? 'shadow-[0_14px_38px_rgba(15,23,42,0.12),0_0_0_1px_rgba(15,23,42,0.08)]'
    : 'shadow-[0_24px_64px_rgba(0,0,0,0.8),0_0_0_1px_rgba(255,255,255,0.12)]';

  return (
    <div
      className={`flex-1 min-h-0 flex flex-col transition-colors ${
        isLight ? 'bg-white text-slate-900' : 'bg-[#0F131B] text-[#E6E9F0]'
      }`}
    >
      <input
        ref={imageUploadRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={handleLocalImageUpload}
        className="hidden"
      />

      {/* Sculpted Document Header — Synced Light / Dark Theme */}
      <header
        className={`h-13 shrink-0 border-b px-3.5 lg:px-4 flex items-center justify-between gap-3 transition-colors ${
          isLight
            ? 'bg-white border-slate-200'
            : 'bg-[#121722]/95 border-white/[0.08]'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            aria-label="Ouvrir la navigation"
            className={`${hideNavigation ? 'inline-flex' : 'md:hidden'} p-1.5 rounded-lg transition-colors ${
              isLight
                ? 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                : 'text-zinc-300 hover:bg-white/[0.08]'
            }`}
          >
            <PanelLeft className="w-4 h-4" />
          </button>
          <input
            type="text"
            value={doc.title}
            onChange={(e) => updateMeta({ title: e.target.value })}
            aria-label="Titre du document"
            className={`text-sm font-bold tracking-tight bg-transparent focus:outline-none rounded-lg px-2 py-1 truncate w-full max-w-[320px] transition-colors ${
              isLight
                ? 'text-slate-900 focus:bg-slate-100'
                : 'text-white focus:bg-white/[0.06]'
            }`}
          />
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportWord}
            disabled={exportingWord}
            className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs font-semibold rounded-xl border disabled:opacity-45 transition-all whitespace-nowrap shrink-0 ${
              isLight
                ? 'text-slate-800 bg-white hover:bg-slate-50 border-slate-200 shadow-xs'
                : 'text-zinc-100 bg-gradient-to-b from-[#1D2433] to-[#141924] hover:from-[#252E42] hover:to-[#19202F] border-white/[0.12] shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_4px_12px_rgba(0,0,0,0.45)]'
            }`}
          >
            {exportingWord ? (
              <Loader2 className={`w-4 h-4 animate-spin ${isLight ? 'text-blue-600' : 'text-cyan-300'}`} />
            ) : (
              <WordFileIcon className="w-4 h-4 shrink-0" />
            )}
            <span>{exportingWord ? 'Export…' : 'Télécharger en Word'}</span>
          </button>
          <button
            type="button"
            onClick={handleExportPdf}
            disabled={exportingPdf}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-semibold rounded-xl disabled:opacity-45 transition-colors whitespace-nowrap shrink-0 ${
              isLight
                ? 'text-slate-900 bg-slate-100 hover:bg-slate-200 border border-slate-300 shadow-xs'
                : 'text-[#0B0E14] bg-white hover:bg-zinc-100 shadow-[0_6px_18px_rgba(255,255,255,0.16)]'
            }`}
          >
            {exportingPdf ? (
              <Loader2 className="w-4 h-4 animate-spin text-red-600" />
            ) : (
              <PdfFileIcon className="w-4 h-4 shrink-0" />
            )}
            <span>{exportingPdf ? 'Export…' : 'Télécharger le PDF'}</span>
          </button>
        </div>
      </header>

      <div className="flex-1 flex min-h-0 relative">
        {!hideNavigation && <div className="hidden md:flex h-full">{renderSidebarContent()}</div>}

        {mobileNavOpen && (
          <div className={`absolute inset-0 z-40 ${hideNavigation ? 'flex' : 'md:hidden flex'}`}>
            <div className="relative z-10 h-full shadow-2xl">{renderSidebarContent()}</div>
            <button
              type="button"
              aria-label="Fermer"
              onClick={() => setMobileNavOpen(false)}
              className={`flex-1 backdrop-blur-xs ${isLight ? 'bg-slate-900/25' : 'bg-black/60'}`}
            />
          </div>
        )}

        <main
          className={`flex-1 flex flex-col min-w-0 min-h-0 ${
            isLight ? 'bg-slate-100' : 'bg-[#0A0D13]'
          }`}
        >
          {/* Compact Page + Version Toolbar */}
          <div
            className={`shrink-0 border-b px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 transition-colors ${
              isLight
                ? 'bg-slate-50 border-slate-200'
                : 'bg-[#0F141E] border-white/[0.07]'
            }`}
          >
            <div
              className={`flex flex-wrap items-center gap-2 text-xs ${
                isLight ? 'text-slate-600' : 'text-zinc-400'
              }`}
            >
              {/* Undo / Redo (Ctrl+Z / Ctrl+Y) */}
              {(onUndo || onRedo) && (
                <div
                  className={`flex items-center border rounded-lg ${
                    isLight
                      ? 'border-slate-200 bg-white'
                      : 'border-white/[0.10] bg-[#141924]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={onUndo}
                    disabled={!canUndo}
                    title="Annuler (Ctrl+Z)"
                    aria-label="Annuler la dernière modification"
                    className={`p-1.5 transition-colors disabled:opacity-30 disabled:cursor-not-allowed ${
                      isLight
                        ? 'text-slate-600 hover:text-slate-950 hover:bg-slate-100'
                        : 'text-zinc-300 hover:text-white hover:bg-white/[0.07]'
                    }`}
                  >
                    <Undo2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={onRedo}
                    disabled={!canRedo}
                    title="Rétablir (Ctrl+Y)"
                    aria-label="Rétablir la modification annulée"
                    className={`p-1.5 border-l transition-colors disabled:opacity-30 disabled:cursor-not-allowed ${
                      isLight
                        ? 'border-slate-200 text-slate-600 hover:text-slate-950 hover:bg-slate-100'
                        : 'border-white/[0.08] text-zinc-300 hover:text-white hover:bg-white/[0.07]'
                    }`}
                  >
                    <Redo2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <span
                className={`font-mono tabular-nums font-medium ${
                  isLight ? 'text-slate-800' : 'text-zinc-200'
                }`}
              >
                {doc.orientation === 'landscape' ? 'A4 Paysage' : 'A4 Portrait'}
              </span>
              <span aria-hidden="true">·</span>
              <span>Édition directe activée</span>
              {exportError && (
                <span className={isLight ? 'text-red-600 font-medium' : 'text-red-400 font-medium'}>
                  {exportError}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {versionBar}
              <div
                className={`flex items-center border rounded-lg ${
                  isLight
                    ? 'border-slate-200 bg-white'
                    : 'border-white/[0.10] bg-[#141924]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.7, Number((z - 0.1).toFixed(2))))}
                  aria-label="Zoom arrière"
                  className={`p-1.5 transition-colors ${
                    isLight
                      ? 'text-slate-500 hover:text-slate-900 hover:bg-slate-100'
                      : 'text-zinc-400 hover:text-white hover:bg-white/[0.06]'
                  }`}
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span
                  className={`px-2 text-xs font-mono tabular-nums border-x ${
                    isLight
                      ? 'text-slate-800 border-slate-200'
                      : 'text-zinc-200 border-white/[0.08]'
                  }`}
                >
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(1.25, Number((z + 0.1).toFixed(2))))}
                  aria-label="Zoom avant"
                  className={`p-1.5 transition-colors ${
                    isLight
                      ? 'text-slate-500 hover:text-slate-900 hover:bg-slate-100'
                      : 'text-zinc-400 hover:text-white hover:bg-white/[0.06]'
                  }`}
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Dedicated Text Formatting Toolbar (strictly for document text — Bold, Italic, Underline, Highlight, Color, Alignment) */}
          <div
            className={`shrink-0 border-b px-3.5 py-1.5 flex flex-wrap items-center justify-between gap-2 transition-colors select-none ${
              isLight
                ? 'bg-white border-slate-200 text-slate-700'
                : 'bg-[#121722] border-white/[0.07] text-zinc-200'
            }`}
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`text-[10.5px] font-semibold uppercase tracking-[0.09em] pr-1 hidden sm:inline ${
                  isLight ? 'text-slate-400' : 'text-zinc-500'
                }`}
              >
                Texte
              </span>

              {/* Bold / Italic / Underline */}
              <div
                className={`flex items-center border rounded-[2px] ${
                  isLight ? 'border-slate-200 bg-slate-50' : 'border-white/[0.10] bg-[#0D1119]'
                }`}
              >
                <button
                  type="button"
                  disabled={!activeTextTarget}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applyInlineStyleToActiveText({ bold: true })}
                  title="Gras (Ctrl+B)"
                  aria-label="Mettre en gras"
                  className={`p-1.5 transition-colors disabled:opacity-35 ${
                    isLight ? 'hover:bg-slate-200/70' : 'hover:bg-white/[0.08]'
                  }`}
                >
                  <Bold className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={!activeTextTarget}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applyInlineStyleToActiveText({ italic: true })}
                  title="Italique (Ctrl+I)"
                  aria-label="Mettre en italique"
                  className={`p-1.5 border-x transition-colors disabled:opacity-35 ${
                    isLight
                      ? 'border-slate-200 hover:bg-slate-200/70'
                      : 'border-white/[0.08] hover:bg-white/[0.08]'
                  }`}
                >
                  <Italic className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={!activeTextTarget}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applyInlineStyleToActiveText({ underline: true })}
                  title="Souligner (Ctrl+U)"
                  aria-label="Souligner le texte"
                  className={`p-1.5 transition-colors disabled:opacity-35 ${
                    isLight ? 'hover:bg-slate-200/70' : 'hover:bg-white/[0.08]'
                  }`}
                >
                  <Underline className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Text Color Swatches */}
              <div
                className={`flex items-center gap-1 px-2 py-1 border rounded-[2px] ${
                  isLight ? 'border-slate-200 bg-slate-50' : 'border-white/[0.10] bg-[#0D1119]'
                }`}
              >
                <span
                  className={`text-[10.5px] font-bold pr-1 ${
                    isLight ? 'text-slate-500' : 'text-zinc-400'
                  }`}
                >
                  A
                </span>
                {TEXT_COLOR_SWATCHES.map((sw) => (
                  <button
                    key={sw.hex}
                    type="button"
                    disabled={!activeTextTarget}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => applyInlineStyleToActiveText({ color: sw.hex })}
                    title={`Couleur du texte : ${sw.label}`}
                    aria-label={`Couleur ${sw.label}`}
                    style={{ backgroundColor: sw.hex }}
                    className={`w-4 h-4 rounded-[2px] border transition-transform hover:scale-110 disabled:opacity-35 ${
                      isLight ? 'border-slate-300' : 'border-white/25'
                    }`}
                  />
                ))}
              </div>

              {/* Highlight Marker Swatches */}
              <div
                className={`flex items-center gap-1 px-2 py-1 border rounded-[2px] ${
                  isLight ? 'border-slate-200 bg-slate-50' : 'border-white/[0.10] bg-[#0D1119]'
                }`}
              >
                <Highlighter
                  className={`w-3.5 h-3.5 mr-0.5 ${isLight ? 'text-amber-600' : 'text-amber-300'}`}
                />
                {HIGHLIGHT_SWATCHES.map((sw) => (
                  <button
                    key={sw.hex}
                    type="button"
                    disabled={!activeTextTarget}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => applyInlineStyleToActiveText({ highlight: sw.hex })}
                    title={`Surligner : ${sw.label}`}
                    aria-label={`Surligner en ${sw.label}`}
                    style={{ backgroundColor: sw.hex }}
                    className="w-4 h-4 rounded-[2px] border border-slate-400/60 transition-transform hover:scale-110 disabled:opacity-35"
                  />
                ))}
                <button
                  type="button"
                  disabled={!activeTextTarget}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applyInlineStyleToActiveText({ highlight: null })}
                  title="Retirer le surlignage"
                  aria-label="Retirer le surlignage"
                  className={`ml-0.5 px-1 text-[10px] font-medium rounded-[2px] disabled:opacity-35 ${
                    isLight
                      ? 'text-slate-500 hover:bg-slate-200'
                      : 'text-zinc-400 hover:bg-white/[0.08] hover:text-white'
                  }`}
                >
                  ×
                </button>
              </div>

              {/* Text Alignment */}
              <div
                className={`hidden sm:flex items-center border rounded-[2px] ${
                  isLight ? 'border-slate-200 bg-slate-50' : 'border-white/[0.10] bg-[#0D1119]'
                }`}
              >
                {(
                  [
                    ['left', AlignLeft, 'Aligner à gauche'],
                    ['center', AlignCenter, 'Centrer'],
                    ['right', AlignRight, 'Aligner à droite'],
                    ['justify', AlignJustify, 'Justifier'],
                  ] as const
                ).map(([alignKey, Icon, label]) => (
                  <button
                    key={alignKey}
                    type="button"
                    disabled={!activeTextTarget}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => applyBlockAlignToActiveText(alignKey)}
                    title={label}
                    aria-label={label}
                    className={`p-1.5 transition-colors disabled:opacity-35 ${
                      isLight ? 'hover:bg-slate-200/70' : 'hover:bg-white/[0.08]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </button>
                ))}
              </div>

              {/* Clear Formatting */}
              <button
                type="button"
                disabled={!activeTextTarget}
                onMouseDown={(e) => e.preventDefault()}
                onClick={clearActiveTextFormatting}
                title="Effacer la mise en forme du texte"
                aria-label="Effacer la mise en forme"
                className={`p-1.5 rounded-[2px] border transition-colors disabled:opacity-35 ${
                  isLight
                    ? 'border-slate-200 bg-slate-50 hover:bg-slate-200/70 text-slate-600'
                    : 'border-white/[0.10] bg-[#0D1119] hover:bg-white/[0.08] text-zinc-300'
                }`}
              >
                <RemoveFormatting className="w-3.5 h-3.5" />
              </button>
            </div>

            <span
              className={`text-[10.5px] hidden xl:inline ${
                isLight ? 'text-slate-400' : 'text-zinc-500'
              }`}
            >
              {activeTextTarget
                ? activeTextTarget.hasRangeSelection
                  ? 'Sélection prête à formater'
                  : 'Cliquez ou surlignez un mot pour formater'
                : 'Cliquez sur un texte de la page pour le modifier'}
            </span>
          </div>

          {/* Live A4 Paper Stage */}
          <div
            className={`flex-1 overflow-auto px-4 py-6 lg:px-8 lg:py-8 ${
              isLight ? 'bg-[#ECEFF4]' : 'dark-scroll bg-[#090C12]'
            }`}
            style={
              isLight
                ? undefined
                : {
                    backgroundImage:
                      'radial-gradient(ellipse 65% 40% at 50% 0%, rgba(28, 178, 198, 0.08) 0%, transparent 72%)',
                  }
            }
          >
            <div
              style={{ transform: `scale(${zoom})`, transformOrigin: 'top center' }}
              className="flex flex-col items-center gap-8 pb-12"
            >
              {/* COVER PAGE (Authentic Graphic Cover Matching Template Design) */}
              {doc.showCover && doc.category !== 'certificat' && (
                <div
                  ref={coverRef}
                  data-doc-page-number={1}
                  data-doc-section-title="Couverture"
                  onClick={() => onSelectSection(-1)}
                  className={`${sheetWidthClass} bg-white text-slate-900 ${paperShadowClass} flex flex-col overflow-hidden`}
                >
                  <StudioDocumentCover
                    doc={doc}
                    isSerifHeading={isSerifHeading}
                    onUpdateMeta={updateMeta}
                  />
                </div>
              )}

              {/* CONTENT PAGES (Certificate Ceremonial Page OR Multi-Section Pages) */}
              {doc.sections.map((section, sIdx) => {
                const isCert = doc.category === 'certificat';
                const pageBody = (
                  <>
                    {/* Certificate Top Header */}
                    {isCert && (
                      <div className="text-center space-y-3 mb-6">
                        <input
                          type="text"
                          value={doc.organization}
                          onChange={(e) => updateMeta({ organization: e.target.value }, true)}
                          className="w-full text-center text-xs font-semibold uppercase tracking-[0.2em] text-slate-500 bg-transparent focus:outline-none"
                        />
                        {doc.coverImageUrl && (
                          <img
                            src={doc.coverImageUrl}
                            alt="Emblème"
                            className="h-20 w-auto mx-auto object-contain"
                          />
                        )}
                        <input
                          type="text"
                          value={doc.title}
                          onChange={(e) => updateMeta({ title: e.target.value }, true)}
                          style={{
                            color:
                              doc.coverStyle === 'cert-gala-noir-or'
                                ? doc.secondaryColor || '#EAB308'
                                : doc.accentColor,
                          }}
                          className="w-full text-center font-serif text-3xl sm:text-4xl font-bold bg-transparent focus:outline-none"
                        />
                        <input
                          type="text"
                          value={doc.subtitle}
                          onChange={(e) => updateMeta({ subtitle: e.target.value }, true)}
                          className="w-full text-center text-sm italic text-slate-600 bg-transparent focus:outline-none"
                        />
                        <div className="h-0.5 w-28 bg-amber-600/70 mx-auto" />
                      </div>
                    )}

                        {/* Non-cover header on Section 0 (CV / Devis) */}
                        {!isCert && !doc.showCover && sIdx === 0 && (
                          <div className="mb-6 pb-4 border-b-2" style={{ borderColor: doc.accentColor }}>
                            <input
                              type="text"
                              value={doc.title}
                              onChange={(e) => updateMeta({ title: e.target.value })}
                              style={{ color: doc.accentColor }}
                              className={`w-full text-2xl font-bold bg-transparent focus:outline-none ${
                                isSerifHeading ? 'font-serif' : ''
                              }`}
                            />
                            <input
                              type="text"
                              value={doc.subtitle}
                              onChange={(e) => updateMeta({ subtitle: e.target.value })}
                              className="w-full text-sm text-slate-600 mt-1 bg-transparent focus:outline-none"
                            />
                            <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                              <input
                                type="text"
                                value={doc.author}
                                onChange={(e) => updateMeta({ author: e.target.value })}
                                className="bg-transparent focus:outline-none font-medium text-slate-700"
                              />
                              <span aria-hidden="true">·</span>
                              <input
                                type="text"
                                value={doc.organization}
                                onChange={(e) => updateMeta({ organization: e.target.value })}
                                className="bg-transparent focus:outline-none"
                              />
                              <span aria-hidden="true">·</span>
                              <input
                                type="text"
                                value={doc.dateLabel}
                                onChange={(e) => updateMeta({ dateLabel: e.target.value })}
                                className="bg-transparent focus:outline-none font-mono"
                              />
                            </div>
                          </div>
                        )}

                        {/* Section Header */}
                        {!isCert && (
                          <div className="mb-5 pb-2 border-b border-slate-200">
                            <input
                              type="text"
                              value={section.title}
                              onChange={(e) => updateSection(sIdx, { title: e.target.value })}
                              style={{ color: doc.accentColor }}
                              className={`w-full text-xl font-bold bg-transparent focus:outline-none focus:bg-slate-50 rounded px-1 -ml-1 ${
                                isSerifHeading ? 'font-serif' : ''
                              }`}
                            />
                            {section.subtitle !== undefined && (
                              <input
                                type="text"
                                value={section.subtitle}
                                onChange={(e) => updateSection(sIdx, { subtitle: e.target.value })}
                                placeholder="Sous-titre de section"
                                className="w-full text-xs italic text-slate-500 mt-1 bg-transparent focus:outline-none"
                              />
                            )}
                          </div>
                        )}

                        {/* Section Blocks */}
                        <div
                          className={`space-y-4 flex-1 ${isSerifBody ? 'font-serif' : ''} ${
                            isCert ? 'flex flex-col justify-center items-center text-center' : ''
                          }`}
                        >
                          {section.blocks.map((block, bIdx) => (
                            <div
                              key={block.id}
                              className={`group relative rounded-md hover:bg-slate-50/70 transition-colors ${
                                isCert ? 'w-full' : ''
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => deleteBlock(sIdx, bIdx)}
                                title="Supprimer ce bloc"
                                aria-label="Supprimer ce bloc"
                                className="opacity-0 group-hover:opacity-100 absolute -right-2 -top-2 z-10 p-1 rounded bg-white border border-slate-200 text-slate-400 hover:text-red-600 shadow-xs transition-opacity"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>

                              {block.type === 'heading' && (
                                <RichTextEditable
                                  sectionIndex={sIdx}
                                  blockIndex={bIdx}
                                  text={block.text}
                                  runs={block.runs}
                                  blockStyle={block.style}
                                  singleLine
                                  placeholder="Sous-titre…"
                                  onSelectionChange={setActiveTextTarget}
                                  onChange={(nextText, nextRuns, coalesce) =>
                                    updateBlock(sIdx, bIdx, { text: nextText, runs: nextRuns }, coalesce)
                                  }
                                  className={`w-full font-bold text-slate-900 px-1 py-0.5 ${
                                    isCert ? 'text-center text-2xl font-serif' : 'text-[15px]'
                                  }`}
                                />
                              )}

                              {block.type === 'paragraph' && (
                                <RichTextEditable
                                  sectionIndex={sIdx}
                                  blockIndex={bIdx}
                                  text={block.text}
                                  runs={block.runs}
                                  blockStyle={block.style}
                                  placeholder="Saisissez votre paragraphe…"
                                  onSelectionChange={setActiveTextTarget}
                                  onChange={(nextText, nextRuns, coalesce) =>
                                    updateBlock(sIdx, bIdx, { text: nextText, runs: nextRuns }, coalesce)
                                  }
                                  className={`w-full text-[13.5px] leading-[1.7] text-slate-800 px-1 py-0.5 min-h-[26px] ${
                                    isCert ? 'text-center max-w-2xl mx-auto' : ''
                                  }`}
                                />
                              )}

                              {block.type === 'bullets' && (
                                <div className="space-y-1.5 pl-1">
                                  {(block.items ?? []).map((item, iIdx) => (
                                    <div key={iIdx} className="flex items-start gap-2">
                                      <span
                                        style={{ color: doc.accentColor }}
                                        className="font-bold text-sm leading-6"
                                      >
                                        •
                                      </span>
                                      <input
                                        type="text"
                                        value={item}
                                        onChange={(e) => {
                                          const nextItems = [...(block.items ?? [])];
                                          nextItems[iIdx] = e.target.value;
                                          updateBlock(sIdx, bIdx, { items: nextItems });
                                        }}
                                        className="flex-1 text-[13px] leading-6 text-slate-800 bg-transparent focus:outline-none"
                                      />
                                    </div>
                                  ))}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateBlock(sIdx, bIdx, {
                                        items: [...(block.items ?? []), 'Nouveau point'],
                                      })
                                    }
                                    className="opacity-0 group-hover:opacity-100 text-[11px] text-blue-700 hover:underline pl-4"
                                  >
                                    + Ajouter un point
                                  </button>
                                </div>
                              )}

                              {block.type === 'quote' && (
                                <div className="rounded-md bg-slate-50 border border-slate-200 px-4 py-3">
                                  <RichTextEditable
                                    sectionIndex={sIdx}
                                    blockIndex={bIdx}
                                    text={block.text}
                                    runs={block.runs}
                                    blockStyle={block.style}
                                    placeholder="Citation ou encadré…"
                                    onSelectionChange={setActiveTextTarget}
                                    onChange={(nextText, nextRuns, coalesce) =>
                                      updateBlock(
                                        sIdx,
                                        bIdx,
                                        { text: nextText, runs: nextRuns },
                                        coalesce
                                      )
                                    }
                                    className={`w-full text-[13.5px] italic text-slate-700 min-h-[24px] ${
                                      isCert ? 'text-center' : ''
                                    }`}
                                  />
                                </div>
                              )}

                              {block.type === 'dialogue' && (
                                <div className="space-y-1 px-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <input
                                      type="text"
                                      value={block.speaker ?? ''}
                                      onChange={(e) =>
                                        updateBlock(sIdx, bIdx, { speaker: e.target.value })
                                      }
                                      style={{ color: doc.accentColor }}
                                      className="text-xs font-bold uppercase tracking-wider bg-transparent focus:outline-none w-36"
                                    />
                                    <input
                                      type="text"
                                      value={block.stageDirection ?? ''}
                                      onChange={(e) =>
                                        updateBlock(sIdx, bIdx, { stageDirection: e.target.value })
                                      }
                                      placeholder="(didascalie)"
                                      className="text-xs italic text-slate-500 bg-transparent focus:outline-none flex-1"
                                    />
                                  </div>
                                  <RichTextEditable
                                    sectionIndex={sIdx}
                                    blockIndex={bIdx}
                                    text={block.text}
                                    runs={block.runs}
                                    blockStyle={block.style}
                                    placeholder="Réplique…"
                                    onSelectionChange={setActiveTextTarget}
                                    onChange={(nextText, nextRuns, coalesce) =>
                                      updateBlock(
                                        sIdx,
                                        bIdx,
                                        { text: nextText, runs: nextRuns },
                                        coalesce
                                      )
                                    }
                                    className="w-full pl-4 text-[13.5px] leading-relaxed text-slate-800 min-h-[24px]"
                                  />
                                </div>
                              )}

                              {block.type === 'table' && block.table && (
                                <div className="overflow-x-auto">
                                  <table className="w-full border-collapse border border-slate-900 text-xs">
                                    <thead>
                                      <tr className="bg-slate-100">
                                        {block.table.headers.map((h, hIdx) => (
                                          <th
                                            key={hIdx}
                                            className="border border-slate-900 px-2.5 py-2 text-left font-bold text-slate-900"
                                          >
                                            <input
                                              type="text"
                                              value={h}
                                              onChange={(e) => {
                                                const nextHeaders = [...block.table!.headers];
                                                nextHeaders[hIdx] = e.target.value;
                                                updateBlock(sIdx, bIdx, {
                                                  table: { ...block.table!, headers: nextHeaders },
                                                });
                                              }}
                                              className="w-full bg-transparent font-bold focus:outline-none"
                                            />
                                          </th>
                                        ))}
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {block.table.rows.map((row, rIdx) => (
                                        <tr key={rIdx}>
                                          {row.map((cell, cIdx) => (
                                            <td
                                              key={cIdx}
                                              className="border border-slate-800 px-2.5 py-1.5 text-slate-800 font-mono tabular-nums"
                                            >
                                              <input
                                                type="text"
                                                value={cell}
                                                onChange={(e) => {
                                                  const nextRows = block.table!.rows.map((r, ri) =>
                                                    ri === rIdx
                                                      ? r.map((c, ci) =>
                                                          ci === cIdx ? e.target.value : c
                                                        )
                                                      : r
                                                  );
                                                  updateBlock(sIdx, bIdx, {
                                                    table: { ...block.table!, rows: nextRows },
                                                  });
                                                }}
                                                className="w-full bg-transparent font-sans focus:outline-none"
                                              />
                                            </td>
                                          ))}
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const emptyRow = block.table!.headers.map(() => '');
                                      updateBlock(sIdx, bIdx, {
                                        table: {
                                          ...block.table!,
                                          rows: [...block.table!.rows, emptyRow],
                                        },
                                      });
                                    }}
                                    className="opacity-0 group-hover:opacity-100 mt-1 text-[11px] text-blue-700 hover:underline"
                                  >
                                    + Ajouter une ligne
                                  </button>
                                </div>
                              )}

                              {block.type === 'image' && block.imageUrl && (
                                <div className="py-2 flex flex-col items-center gap-2">
                                  <img
                                    src={block.imageUrl}
                                    alt={block.caption || 'Illustration'}
                                    className="max-h-[280px] w-auto max-w-full rounded border border-slate-200 object-contain"
                                  />
                                  <input
                                    type="text"
                                    value={block.caption ?? ''}
                                    onChange={(e) =>
                                      updateBlock(sIdx, bIdx, { caption: e.target.value })
                                    }
                                    placeholder="Légende de l’illustration"
                                    className="w-full text-center text-xs italic text-slate-500 bg-transparent focus:outline-none"
                                  />
                                </div>
                              )}

                              {block.type === 'signature' && block.signature && (
                                <div className="pt-6 space-y-5 w-full">
                                  {block.signature.placeAndDate !== undefined && (
                                    <input
                                      type="text"
                                      value={block.signature.placeAndDate}
                                      onChange={(e) =>
                                        updateBlock(sIdx, bIdx, {
                                          signature: {
                                            ...block.signature!,
                                            placeAndDate: e.target.value,
                                          },
                                        })
                                      }
                                      className="w-full text-center text-xs italic text-slate-500 bg-transparent focus:outline-none"
                                    />
                                  )}
                                  <div className="grid grid-cols-2 gap-8 pt-2">
                                    <div className="text-center space-y-1">
                                      <div className="border-t border-slate-400 pt-2">
                                        <input
                                          type="text"
                                          value={block.signature.leftLabel}
                                          onChange={(e) =>
                                            updateBlock(sIdx, bIdx, {
                                              signature: {
                                                ...block.signature!,
                                                leftLabel: e.target.value,
                                              },
                                            })
                                          }
                                          className="w-full text-center text-xs text-slate-500 bg-transparent focus:outline-none"
                                        />
                                        <input
                                          type="text"
                                          value={block.signature.leftName}
                                          onChange={(e) =>
                                            updateBlock(sIdx, bIdx, {
                                              signature: {
                                                ...block.signature!,
                                                leftName: e.target.value,
                                              },
                                            })
                                          }
                                          className="w-full text-center text-xs font-bold text-slate-900 bg-transparent focus:outline-none"
                                        />
                                      </div>
                                    </div>
                                    <div className="text-center space-y-1">
                                      <div className="border-t border-slate-400 pt-2">
                                        <input
                                          type="text"
                                          value={block.signature.rightLabel}
                                          onChange={(e) =>
                                            updateBlock(sIdx, bIdx, {
                                              signature: {
                                                ...block.signature!,
                                                rightLabel: e.target.value,
                                              },
                                            })
                                          }
                                          className="w-full text-center text-xs text-slate-500 bg-transparent focus:outline-none"
                                        />
                                        <input
                                          type="text"
                                          value={block.signature.rightName}
                                          onChange={(e) =>
                                            updateBlock(sIdx, bIdx, {
                                              signature: {
                                                ...block.signature!,
                                                rightName: e.target.value,
                                              },
                                            })
                                          }
                                          className="w-full text-center text-xs font-bold text-slate-900 bg-transparent focus:outline-none"
                                        />
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              )}
                            </div>
                          ))}
                        </div>

                        {/* Quick Add Block Strip (subtle, appears cleanly at bottom of sheet) */}
                        <div className="mt-6 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => addBlock(sIdx, 'paragraph')}
                              className="px-2 py-1 rounded hover:bg-slate-100 hover:text-slate-700 transition-colors"
                            >
                              + Paragraphe
                            </button>
                            <button
                              type="button"
                              onClick={() => addBlock(sIdx, 'bullets')}
                              className="px-2 py-1 rounded hover:bg-slate-100 hover:text-slate-700 transition-colors"
                            >
                              + Liste
                            </button>
                            <button
                              type="button"
                              onClick={() => addBlock(sIdx, 'table')}
                              className="px-2 py-1 rounded hover:bg-slate-100 hover:text-slate-700 transition-colors"
                            >
                              + Tableau
                            </button>
                            {doc.category === 'fiction' && (
                              <button
                                type="button"
                                onClick={() => addBlock(sIdx, 'dialogue')}
                                className="px-2 py-1 rounded hover:bg-slate-100 hover:text-slate-700 transition-colors"
                              >
                                + Dialogue
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => addBlock(sIdx, 'signature')}
                              className="px-2 py-1 rounded hover:bg-slate-100 hover:text-slate-700 transition-colors"
                            >
                              + Signature
                            </button>
                          </div>

                          <span className="font-mono tabular-nums text-slate-400">
                            {isCert ? '1' : sIdx + 1}
                          </span>
                        </div>
                      </>
                );

                return (
                  <div
                    key={section.id}
                    ref={(el) => {
                      if (el) sectionRefs.current.set(sIdx, el);
                      else sectionRefs.current.delete(sIdx);
                    }}
                    data-doc-page-number={doc.showCover && !isCert ? sIdx + 2 : sIdx + 1}
                    data-doc-section-title={section.title || `Page ${sIdx + 1}`}
                    onClick={() => onSelectSection(sIdx)}
                    className={`${sheetWidthClass} bg-white text-slate-900 ${paperShadowClass} flex flex-col justify-between overflow-hidden`}
                  >
                    {isCert ? (
                      <StudioCertificateFrame doc={doc}>{pageBody}</StudioCertificateFrame>
                    ) : (
                      sheetBorderBox(pageBody, false)
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
