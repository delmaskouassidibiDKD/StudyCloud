import { useEffect, useRef, useState } from 'react';
import {
  Bold,
  Feather,
  Highlighter,
  Italic,
  PenLine,
  Quote,
  Send,
  Underline,
  Wand2,
  X,
} from 'lucide-react';
import type { WorkspaceTheme } from '../types/studio';
import type { InlineStyleFormat } from '../utils/richTextRuns';

export interface DocumentSelectionPayload {
  text: string;
  pageNumber: number;
  sectionTitle?: string;
  immediateAction?: 'correct' | 'improve';
}

export interface QuickFormatTarget {
  sectionIndex: number;
  blockIndex: number;
  start: number;
  end: number;
  patch: InlineStyleFormat;
}

interface ActiveSelectionState {
  text: string;
  pageNumber: number;
  sectionTitle?: string;
  x: number;
  y: number;
  placeBelow: boolean;
  richBlock?: {
    sectionIndex: number;
    blockIndex: number;
    start: number;
    end: number;
  };
}

interface DocumentSelectionPopoverProps {
  theme: WorkspaceTheme;
  containerRef: React.RefObject<HTMLElement | null>;
  fallbackPageNumber: number;
  onSendSelection: (payload: DocumentSelectionPayload) => void;
  onQuickFormat?: (target: QuickFormatTarget) => void;
}

function getOffsetInside(root: HTMLElement, node: Node, offset: number): number {
  const r = document.createRange();
  r.selectNodeContents(root);
  try {
    r.setEnd(node, offset);
  } catch {
    return root.textContent?.length ?? 0;
  }
  return r.toString().length;
}

export function DocumentSelectionPopover({
  theme,
  containerRef,
  fallbackPageNumber,
  onSendSelection,
  onQuickFormat,
}: DocumentSelectionPopoverProps) {
  const [selection, setSelection] = useState<ActiveSelectionState | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const isLight = theme === 'light';

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const readSelection = (pointer?: { x: number; y: number }) => {
      const activeEl = document.activeElement as HTMLElement | null;

      // Case 1: Highlighted text inside an <input> or <textarea> belonging to a document page
      if (
        activeEl &&
        (activeEl.tagName === 'TEXTAREA' || activeEl.tagName === 'INPUT') &&
        container.contains(activeEl)
      ) {
        const pageHolder = activeEl.closest<HTMLElement>('[data-doc-page-number]');
        if (pageHolder) {
          const inputEl = activeEl as HTMLInputElement | HTMLTextAreaElement;
          const start = inputEl.selectionStart ?? 0;
          const end = inputEl.selectionEnd ?? 0;
          const raw = inputEl.value.slice(Math.min(start, end), Math.max(start, end));
          const cleaned = raw.replace(/\s+/g, ' ').trim();
          if (cleaned.length >= 2) {
            const pageNum = Number(pageHolder.dataset.docPageNumber) || fallbackPageNumber;
            const sectionTitle = pageHolder.dataset.docSectionTitle || undefined;
            const rect = inputEl.getBoundingClientRect();
            const anchorX = pointer ? pointer.x : rect.left + rect.width / 2;
            const anchorY = pointer ? pointer.y - 12 : rect.top;
            const clampedX = Math.max(195, Math.min(window.innerWidth - 195, anchorX));
            const placeBelow = anchorY < 150;
            setSelection({
              text: cleaned.slice(0, 900),
              pageNumber: pageNum,
              sectionTitle,
              x: clampedX,
              y: placeBelow ? (pointer ? pointer.y + 18 : rect.bottom + 10) : anchorY,
              placeBelow,
            });
            return;
          }
        }
      }

      // Case 2: Standard DOM text selection (RichTextEditable contentEditable OR PDF selectable text layer)
      const domSel = window.getSelection();
      if (domSel && !domSel.isCollapsed && domSel.rangeCount > 0) {
        const cleaned = domSel.toString().replace(/\s+/g, ' ').trim();
        if (cleaned.length >= 2) {
          const anchorNode = domSel.anchorNode;
          const anchorEl =
            anchorNode?.nodeType === Node.ELEMENT_NODE
              ? (anchorNode as HTMLElement)
              : anchorNode?.parentElement ?? null;
          if (anchorEl && container.contains(anchorEl)) {
            const pageHolder = anchorEl.closest<HTMLElement>('[data-doc-page-number]');
            if (pageHolder) {
              const range = domSel.getRangeAt(0);
              const rect = range.getBoundingClientRect();
              if (rect.width > 0 || rect.height > 0) {
                const pageNum = Number(pageHolder.dataset.docPageNumber) || fallbackPageNumber;
                const sectionTitle = pageHolder.dataset.docSectionTitle || undefined;
                const anchorX = rect.left + rect.width / 2;
                const placeBelow = rect.top < 160;
                const clampedX = Math.max(195, Math.min(window.innerWidth - 195, anchorX));

                // Check if the selection lies cleanly inside a single RichTextEditable block
                let richBlock: ActiveSelectionState['richBlock'];
                const richHost = anchorEl.closest<HTMLElement>('[data-rich-block="true"]');
                if (richHost && richHost.contains(range.endContainer)) {
                  const sIdx = Number(richHost.dataset.sectionIdx);
                  const bIdx = Number(richHost.dataset.blockIdx);
                  if (!Number.isNaN(sIdx) && !Number.isNaN(bIdx)) {
                    const o1 = getOffsetInside(richHost, range.startContainer, range.startOffset);
                    const o2 = getOffsetInside(richHost, range.endContainer, range.endOffset);
                    if (Math.max(o1, o2) > Math.min(o1, o2)) {
                      richBlock = {
                        sectionIndex: sIdx,
                        blockIndex: bIdx,
                        start: Math.min(o1, o2),
                        end: Math.max(o1, o2),
                      };
                    }
                  }
                }

                setSelection({
                  text: cleaned.slice(0, 900),
                  pageNumber: pageNum,
                  sectionTitle,
                  x: clampedX,
                  y: placeBelow ? rect.bottom + 12 : rect.top - 10,
                  placeBelow,
                  richBlock,
                });
                return;
              }
            }
          }
        }
      }

      setSelection(null);
    };

    const handleMouseUp = (e: MouseEvent) => {
      if (popoverRef.current?.contains(e.target as Node)) return;
      const point = { x: e.clientX, y: e.clientY };
      window.setTimeout(() => readSelection(point), 15);
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelection(null);
        return;
      }
      if (e.shiftKey || e.key === 'a') {
        window.setTimeout(() => readSelection(), 15);
      }
    };

    const handleMouseDown = (e: MouseEvent) => {
      if (popoverRef.current?.contains(e.target as Node)) return;
      setSelection(null);
    };

    container.addEventListener('mouseup', handleMouseUp);
    container.addEventListener('keyup', handleKeyUp);
    window.addEventListener('mousedown', handleMouseDown);
    return () => {
      container.removeEventListener('mouseup', handleMouseUp);
      container.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('mousedown', handleMouseDown);
    };
  }, [containerRef, fallbackPageNumber]);

  if (!selection) return null;

  const triggerAction = (immediateAction?: 'correct' | 'improve') => {
    onSendSelection({
      text: selection.text,
      pageNumber: selection.pageNumber,
      sectionTitle: selection.sectionTitle,
      immediateAction,
    });
    setSelection(null);
    window.getSelection()?.removeAllRanges();
  };

  const triggerQuickFormat = (patch: InlineStyleFormat) => {
    if (!selection.richBlock || !onQuickFormat) return;
    onQuickFormat({
      ...selection.richBlock,
      patch,
    });
  };

  const refLabel =
    selection.sectionTitle &&
    selection.sectionTitle.toLowerCase() !== `page ${selection.pageNumber}`
      ? `Page ${selection.pageNumber} · ${selection.sectionTitle}`
      : `Page ${selection.pageNumber}`;

  return (
    <div
      ref={popoverRef}
      style={{
        left: `${selection.x}px`,
        top: `${selection.y}px`,
        transform: selection.placeBelow ? 'translate(-50%, 0)' : 'translate(-50%, -100%)',
      }}
      className={`fixed z-50 w-[368px] max-w-[calc(100vw-24px)] rounded-[2px] border p-2.5 space-y-2 select-none transition-opacity ${
        isLight
          ? 'bg-white border-slate-300 text-slate-900 shadow-[0_16px_40px_rgba(15,23,42,0.18)]'
          : 'bg-[#121722] border-cyan-300/35 text-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_18px_46px_rgba(0,0,0,0.82)]'
      }`}
    >
      {/* Top Reference + Excerpt */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-1.5">
            <Quote
              className={`w-3 h-3 shrink-0 ${isLight ? 'text-sky-600' : 'text-cyan-300'}`}
            />
            <span
              className={`text-[10.5px] font-semibold uppercase tracking-[0.08em] truncate ${
                isLight ? 'text-sky-700' : 'text-cyan-300'
              }`}
            >
              {refLabel}
            </span>
          </div>
          <p
            className={`text-[11.5px] italic line-clamp-2 leading-snug ${
              isLight ? 'text-slate-600' : 'text-zinc-300'
            }`}
          >
            « {selection.text} »
          </p>
        </div>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setSelection(null)}
          aria-label="Fermer"
          className={`p-1 rounded-[2px] shrink-0 transition-colors ${
            isLight
              ? 'text-slate-400 hover:text-slate-700 hover:bg-slate-100'
              : 'text-zinc-500 hover:text-white hover:bg-white/[0.08]'
          }`}
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Inline Text Formatting Strip (only shown on editable text passages) */}
      {selection.richBlock && onQuickFormat && (
        <div
          className={`flex items-center justify-between gap-1.5 pt-1.5 border-t ${
            isLight ? 'border-slate-200' : 'border-white/[0.08]'
          }`}
        >
          <div className="flex items-center gap-1">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => triggerQuickFormat({ bold: true })}
              title="Gras (Ctrl+B)"
              className={`p-1.5 rounded-[2px] border transition-colors ${
                isLight
                  ? 'border-slate-200 text-slate-700 hover:bg-slate-100'
                  : 'border-white/[0.10] text-zinc-200 hover:bg-white/[0.10]'
              }`}
            >
              <Bold className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => triggerQuickFormat({ italic: true })}
              title="Italique (Ctrl+I)"
              className={`p-1.5 rounded-[2px] border transition-colors ${
                isLight
                  ? 'border-slate-200 text-slate-700 hover:bg-slate-100'
                  : 'border-white/[0.10] text-zinc-200 hover:bg-white/[0.10]'
              }`}
            >
              <Italic className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => triggerQuickFormat({ underline: true })}
              title="Souligner (Ctrl+U)"
              className={`p-1.5 rounded-[2px] border transition-colors ${
                isLight
                  ? 'border-slate-200 text-slate-700 hover:bg-slate-100'
                  : 'border-white/[0.10] text-zinc-200 hover:bg-white/[0.10]'
              }`}
            >
              <Underline className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => triggerQuickFormat({ highlight: '#FEF08A' })}
              title="Surligner en jaune"
              className={`p-1.5 rounded-[2px] border transition-colors ${
                isLight
                  ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                  : 'border-amber-400/30 bg-amber-400/15 text-amber-200 hover:bg-amber-400/25'
              }`}
            >
              <Highlighter className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-1">
            {[
              { hex: '#1E293B', label: 'Noir' },
              { hex: '#1E3A8A', label: 'Bleu marine' },
              { hex: '#DC2626', label: 'Rouge' },
              { hex: '#15803D', label: 'Vert' },
              { hex: '#B45309', label: 'Ambre' },
            ].map((swatch) => (
              <button
                key={swatch.hex}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => triggerQuickFormat({ color: swatch.hex })}
                title={`Couleur : ${swatch.label}`}
                aria-label={`Couleur ${swatch.label}`}
                style={{ backgroundColor: swatch.hex }}
                className={`w-4 h-4 rounded-[2px] border transition-transform hover:scale-110 ${
                  isLight ? 'border-slate-300' : 'border-white/30'
                }`}
              />
            ))}
          </div>
        </div>
      )}

      {/* Action Buttons: Attach to Assistant OR Send Immediately */}
      <div
        className={`flex items-center gap-1.5 pt-1.5 border-t ${
          isLight ? 'border-slate-200' : 'border-white/[0.08]'
        }`}
      >
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => triggerAction(undefined)}
          className={`flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-[2px] text-[11.5px] font-semibold transition-colors whitespace-nowrap ${
            isLight
              ? 'bg-slate-900 hover:bg-slate-800 text-white'
              : 'bg-white hover:bg-zinc-100 text-[#0B0E14]'
          }`}
        >
          <Send className="w-3 h-3 shrink-0" />
          <span>Envoyer à l’assistant</span>
        </button>

        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => triggerAction('correct')}
          title="Envoyer directement pour corriger ce passage"
          className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[2px] border text-[11px] font-medium transition-colors whitespace-nowrap ${
            isLight
              ? 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-700'
              : 'bg-white/[0.06] hover:bg-white/[0.12] border-white/[0.11] text-zinc-200'
          }`}
        >
          <PenLine className="w-3 h-3 shrink-0" />
          <span>Corriger</span>
        </button>

        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => triggerAction('improve')}
          title="Envoyer directement pour proposer de meilleures formulations"
          className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[2px] border text-[11px] font-medium transition-colors whitespace-nowrap ${
            isLight
              ? 'bg-sky-50 hover:bg-sky-100 border-sky-200 text-sky-800'
              : 'bg-cyan-400/15 hover:bg-cyan-400/25 border-cyan-300/35 text-cyan-100'
          }`}
        >
          {isLight ? (
            <Feather className="w-3 h-3 shrink-0" />
          ) : (
            <Wand2 className="w-3 h-3 shrink-0" />
          )}
          <span>Améliorer</span>
        </button>
      </div>
    </div>
  );
}

