import { useEffect, useRef } from 'react';
import type { BlockTextStyle, TextRun } from '../types/studio';
import {
  applyFormatToRange,
  normalizeRuns,
  resolveBlockRuns,
  sanitizeHexColor,
  serializeRunsKey,
  type InlineStyleFormat,
} from '../utils/richTextRuns';

export interface ActiveTextTarget {
  sectionIndex: number;
  blockIndex: number;
  start: number;
  end: number;
  hasRangeSelection: boolean;
  element: HTMLDivElement;
}

interface RichTextEditableProps {
  sectionIndex: number;
  blockIndex: number;
  text?: string;
  runs?: TextRun[];
  blockStyle?: BlockTextStyle;
  singleLine?: boolean;
  placeholder?: string;
  className?: string;
  onChange: (nextText: string, nextRuns: TextRun[], coalesceTyping?: boolean) => void;
  onSelectionChange?: (target: ActiveTextTarget) => void;
}

/** Measure character offset of (container, offset) relative to root's plain text. */
function getCharacterOffsetWithin(root: HTMLElement, node: Node, nodeOffset: number): number {
  const range = document.createRange();
  range.selectNodeContents(root);
  try {
    range.setEnd(node, nodeOffset);
  } catch {
    return root.textContent?.length ?? 0;
  }
  return range.toString().length;
}

/** Restore a [start, end] character range inside root's text nodes cleanly. */
export function restoreCharacterRange(root: HTMLElement, start: number, end: number): void {
  const selection = window.getSelection();
  if (!selection) return;

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let startNode: Node | null = null;
  let startOffset = 0;
  let endNode: Node | null = null;
  let endOffset = 0;
  let acc = 0;

  let current = walker.nextNode();
  while (current) {
    const len = current.textContent?.length ?? 0;
    if (startNode === null && start <= acc + len) {
      startNode = current;
      startOffset = Math.max(0, start - acc);
    }
    if (endNode === null && end <= acc + len) {
      endNode = current;
      endOffset = Math.max(0, end - acc);
      break;
    }
    acc += len;
    current = walker.nextNode();
  }

  const range = document.createRange();
  if (startNode && endNode) {
    range.setStart(startNode, startOffset);
    range.setEnd(endNode, endOffset);
  } else if (root.lastChild && root.lastChild.nodeType === Node.TEXT_NODE) {
    const len = root.lastChild.textContent?.length ?? 0;
    range.setStart(root.lastChild, len);
    range.setEnd(root.lastChild, len);
  } else {
    range.selectNodeContents(root);
    range.collapse(false);
  }

  selection.removeAllRanges();
  selection.addRange(range);
}

/** Safely render TextRun[] into a DOM element using pure DOM APIs (no innerHTML). */
function renderRunsIntoDom(el: HTMLElement, runs: TextRun[]): void {
  el.textContent = '';
  const frag = document.createDocumentFragment();
  for (const run of runs) {
    const span = document.createElement('span');
    span.dataset.richRun = '1';
    if (run.bold) {
      span.dataset.bold = '1';
      span.style.fontWeight = '700';
    }
    if (run.italic) {
      span.dataset.italic = '1';
      span.style.fontStyle = 'italic';
    }
    if (run.underline) {
      span.dataset.underline = '1';
      span.style.textDecoration = 'underline';
      span.style.textUnderlineOffset = '2px';
    }
    const cleanColor = sanitizeHexColor(run.color);
    if (cleanColor) {
      span.dataset.color = cleanColor;
      span.style.color = cleanColor;
    }
    const cleanHi = sanitizeHexColor(run.highlight);
    if (cleanHi) {
      span.dataset.highlight = cleanHi;
      span.style.backgroundColor = cleanHi;
      span.style.padding = '0 1px';
    }
    span.textContent = run.text;
    frag.appendChild(span);
  }
  el.appendChild(frag);
}

/** Read current DOM child nodes back into normalized TextRun[]. */
function readRunsFromDom(root: HTMLElement): TextRun[] {
  const collected: TextRun[] = [];

  const walk = (node: Node, inherited: Omit<TextRun, 'text'>) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const value = node.textContent ?? '';
      if (value) {
        collected.push({ text: value, ...inherited });
      }
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    const tag = el.tagName;

    if (tag === 'BR') {
      collected.push({ text: '\n', ...inherited });
      return;
    }

    const nextFmt: Omit<TextRun, 'text'> = { ...inherited };
    if (el.dataset.bold === '1' || tag === 'B' || tag === 'STRONG') nextFmt.bold = true;
    if (el.dataset.italic === '1' || tag === 'I' || tag === 'EM') nextFmt.italic = true;
    if (el.dataset.underline === '1' || tag === 'U') nextFmt.underline = true;
    if (el.dataset.color) {
      const c = sanitizeHexColor(el.dataset.color);
      if (c) nextFmt.color = c;
    }
    if (el.dataset.highlight) {
      const h = sanitizeHexColor(el.dataset.highlight);
      if (h) nextFmt.highlight = h;
    }

    const isBlockBreak = (tag === 'DIV' || tag === 'P') && el !== root && collected.length > 0;
    if (isBlockBreak) {
      collected.push({ text: '\n' });
    }

    for (let i = 0; i < el.childNodes.length; i++) {
      walk(el.childNodes[i], nextFmt);
    }
  };

  walk(root, {});
  return normalizeRuns(collected);
}

export function RichTextEditable({
  sectionIndex,
  blockIndex,
  text,
  runs,
  blockStyle,
  singleLine = false,
  placeholder,
  className = '',
  onChange,
  onSelectionChange,
}: RichTextEditableProps) {
  const elRef = useRef<HTMLDivElement | null>(null);
  const lastSyncedKeyRef = useRef<string>('');
  const pendingRestoreRangeRef = useRef<{ start: number; end: number } | null>(null);

  const resolvedRuns = resolveBlockRuns(text, runs);
  const incomingKey = serializeRunsKey(resolvedRuns);

  // Sync DOM only when external state diverges from what the DOM already holds (prevents cursor jumps)
  useEffect(() => {
    const el = elRef.current;
    if (!el) return;
    if (lastSyncedKeyRef.current === incomingKey) return;

    const wasFocused = document.activeElement === el;
    let savedRange = pendingRestoreRangeRef.current;
    pendingRestoreRangeRef.current = null;

    if (!savedRange && wasFocused) {
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0 && el.contains(sel.anchorNode)) {
        const range = sel.getRangeAt(0);
        const start = getCharacterOffsetWithin(el, range.startContainer, range.startOffset);
        const end = getCharacterOffsetWithin(el, range.endContainer, range.endOffset);
        savedRange = { start: Math.min(start, end), end: Math.max(start, end) };
      }
    }

    renderRunsIntoDom(el, resolvedRuns);
    lastSyncedKeyRef.current = incomingKey;

    if (wasFocused && savedRange) {
      restoreCharacterRange(el, savedRange.start, savedRange.end);
    }
  }, [incomingKey, resolvedRuns]);

  const reportSelection = () => {
    const el = elRef.current;
    if (!el || !onSelectionChange) return;
    const sel = window.getSelection();
    let start = 0;
    let end = 0;
    if (sel && sel.rangeCount > 0 && el.contains(sel.anchorNode)) {
      const range = sel.getRangeAt(0);
      const rawStart = getCharacterOffsetWithin(el, range.startContainer, range.startOffset);
      const rawEnd = getCharacterOffsetWithin(el, range.endContainer, range.endOffset);
      start = Math.min(rawStart, rawEnd);
      end = Math.max(rawStart, rawEnd);
    }
    onSelectionChange({
      sectionIndex,
      blockIndex,
      start,
      end,
      hasRangeSelection: end > start,
      element: el,
    });
  };

  const handleInput = () => {
    const el = elRef.current;
    if (!el) return;
    const nextRuns = readRunsFromDom(el);
    const nextText = nextRuns.map((r) => r.text).join('');
    lastSyncedKeyRef.current = serializeRunsKey(nextRuns);
    onChange(nextText, nextRuns, true);
    reportSelection();
  };

  const applyInlineShortcut = (patch: InlineStyleFormat) => {
    const el = elRef.current;
    if (!el) return;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || !el.contains(sel.anchorNode)) return;
    const range = sel.getRangeAt(0);
    const start = Math.min(
      getCharacterOffsetWithin(el, range.startContainer, range.startOffset),
      getCharacterOffsetWithin(el, range.endContainer, range.endOffset)
    );
    const end = Math.max(
      getCharacterOffsetWithin(el, range.startContainer, range.startOffset),
      getCharacterOffsetWithin(el, range.endContainer, range.endOffset)
    );
    const currentRuns = resolveBlockRuns(text, runs);
    const totalLen = currentRuns.reduce((s, r) => s + r.text.length, 0);
    const targetStart = end > start ? start : 0;
    const targetEnd = end > start ? end : totalLen;
    if (targetEnd <= targetStart) return;
    const nextRuns = applyFormatToRange(currentRuns, targetStart, targetEnd, patch);
    pendingRestoreRangeRef.current = { start, end };
    onChange(nextRuns.map((r) => r.text).join(''), nextRuns, false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (singleLine && e.key === 'Enter') {
      e.preventDefault();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      const k = e.key.toLowerCase();
      if (k === 'b') {
        e.preventDefault();
        applyInlineShortcut({ bold: true });
      } else if (k === 'i') {
        e.preventDefault();
        applyInlineShortcut({ italic: true });
      } else if (k === 'u') {
        e.preventDefault();
        applyInlineShortcut({ underline: true });
      }
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    const plain = e.clipboardData.getData('text/plain');
    const sanitized = singleLine ? plain.replace(/\r?\n+/g, ' ') : plain;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    range.deleteContents();
    const textNode = document.createTextNode(sanitized);
    range.insertNode(textNode);
    range.setStartAfter(textNode);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
    handleInput();
  };

  const alignClass =
    blockStyle?.align === 'center'
      ? 'text-center'
      : blockStyle?.align === 'right'
        ? 'text-right'
        : blockStyle?.align === 'justify'
          ? 'text-justify'
          : '';

  const inlineStyle: React.CSSProperties = {
    ...(blockStyle?.bold ? { fontWeight: 700 } : {}),
    ...(blockStyle?.italic ? { fontStyle: 'italic' } : {}),
    ...(blockStyle?.underline ? { textDecoration: 'underline', textUnderlineOffset: '2px' } : {}),
    ...(sanitizeHexColor(blockStyle?.color) ? { color: sanitizeHexColor(blockStyle?.color) } : {}),
    ...(sanitizeHexColor(blockStyle?.highlight)
      ? { backgroundColor: sanitizeHexColor(blockStyle?.highlight) }
      : {}),
  };

  return (
    <div
      ref={elRef}
      contentEditable
      suppressContentEditableWarning
      spellCheck
      role="textbox"
      aria-multiline={!singleLine}
      data-rich-block="true"
      data-section-idx={sectionIndex}
      data-block-idx={blockIndex}
      data-placeholder={placeholder}
      style={inlineStyle}
      onInput={handleInput}
      onFocus={reportSelection}
      onMouseUp={reportSelection}
      onKeyUp={reportSelection}
      onKeyDown={handleKeyDown}
      onPaste={handlePaste}
      className={`outline-none whitespace-pre-wrap break-words empty:before:content-[attr(data-placeholder)] empty:before:text-slate-400 empty:before:pointer-events-none ${alignClass} ${className}`}
    />
  );
}
