import type { TextRun } from '../types/studio';

export interface InlineStyleFormat {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  color?: string | null;
  highlight?: string | null;
}

const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;

export function sanitizeHexColor(value?: string | null): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  return HEX_COLOR_RE.test(trimmed) ? trimmed.toUpperCase() : undefined;
}

function sameFormat(a: TextRun, b: TextRun): boolean {
  return (
    Boolean(a.bold) === Boolean(b.bold) &&
    Boolean(a.italic) === Boolean(b.italic) &&
    Boolean(a.underline) === Boolean(b.underline) &&
    (a.color ?? '') === (b.color ?? '') &&
    (a.highlight ?? '') === (b.highlight ?? '')
  );
}

/** Merge adjacent runs with identical formatting and drop empty segments. */
export function normalizeRuns(runs: TextRun[]): TextRun[] {
  const merged: TextRun[] = [];
  for (const raw of runs) {
    if (!raw.text) continue;
    const clean: TextRun = { text: raw.text };
    if (raw.bold) clean.bold = true;
    if (raw.italic) clean.italic = true;
    if (raw.underline) clean.underline = true;
    const col = sanitizeHexColor(raw.color);
    if (col) clean.color = col;
    const hi = sanitizeHexColor(raw.highlight);
    if (hi) clean.highlight = hi;

    const prev = merged[merged.length - 1];
    if (prev && sameFormat(prev, clean)) {
      prev.text += clean.text;
    } else {
      merged.push(clean);
    }
  }
  return merged;
}

export function runsToPlainText(runs?: TextRun[], fallbackText = ''): string {
  if (!runs || runs.length === 0) return fallbackText;
  return runs.map((r) => r.text).join('');
}

/** Ensure runs exist and stay synchronized with `block.text` (e.g., after an AI edit). */
export function resolveBlockRuns(text?: string, runs?: TextRun[]): TextRun[] {
  const canonical = text ?? '';
  if (runs && runs.length > 0) {
    const joined = runs.map((r) => r.text).join('');
    if (joined === canonical) {
      return normalizeRuns(runs);
    }
  }
  return canonical ? [{ text: canonical }] : [];
}

export function hasRichFormatting(runs?: TextRun[]): boolean {
  if (!runs || runs.length === 0) return false;
  return runs.some((r) => r.bold || r.italic || r.underline || r.color || r.highlight);
}

export function serializeRunsKey(runs: TextRun[]): string {
  return JSON.stringify(runs);
}

/**
 * Apply or toggle inline formatting across the character range [start, end)
 * of a run array. If `toggleKey` is bold/italic/underline, toggles OFF when
 * every character in the range already has it enabled, otherwise turns ON.
 */
export function applyFormatToRange(
  inputRuns: TextRun[],
  start: number,
  end: number,
  patch: InlineStyleFormat
): TextRun[] {
  const totalLen = inputRuns.reduce((sum, r) => sum + r.text.length, 0);
  const clampedStart = Math.max(0, Math.min(start, totalLen));
  const clampedEnd = Math.max(clampedStart, Math.min(end, totalLen));
  if (clampedStart === clampedEnd) return inputRuns;

  // Split runs cleanly at clampedStart and clampedEnd
  const pieces: Array<{ run: TextRun; inRange: boolean }> = [];
  let cursor = 0;

  for (const run of inputRuns) {
    const rStart = cursor;
    const rEnd = cursor + run.text.length;
    cursor = rEnd;

    if (rEnd <= clampedStart || rStart >= clampedEnd) {
      pieces.push({ run: { ...run }, inRange: false });
      continue;
    }

    if (rStart < clampedStart) {
      pieces.push({
        run: { ...run, text: run.text.slice(0, clampedStart - rStart) },
        inRange: false,
      });
    }

    const midFrom = Math.max(0, clampedStart - rStart);
    const midTo = Math.min(run.text.length, clampedEnd - rStart);
    if (midTo > midFrom) {
      pieces.push({
        run: { ...run, text: run.text.slice(midFrom, midTo) },
        inRange: true,
      });
    }

    if (rEnd > clampedEnd) {
      pieces.push({
        run: { ...run, text: run.text.slice(clampedEnd - rStart) },
        inRange: false,
      });
    }
  }

  const inRangeRuns = pieces.filter((p) => p.inRange).map((p) => p.run);

  // Determine toggle target for boolean flags
  const resolvedBold =
    patch.bold === undefined
      ? undefined
      : patch.bold
        ? !inRangeRuns.every((r) => Boolean(r.bold))
        : false;
  const resolvedItalic =
    patch.italic === undefined
      ? undefined
      : patch.italic
        ? !inRangeRuns.every((r) => Boolean(r.italic))
        : false;
  const resolvedUnderline =
    patch.underline === undefined
      ? undefined
      : patch.underline
        ? !inRangeRuns.every((r) => Boolean(r.underline))
        : false;

  const updated = pieces.map(({ run, inRange }) => {
    if (!inRange) return run;
    const next: TextRun = { ...run };
    if (resolvedBold !== undefined) {
      if (resolvedBold) next.bold = true;
      else delete next.bold;
    }
    if (resolvedItalic !== undefined) {
      if (resolvedItalic) next.italic = true;
      else delete next.italic;
    }
    if (resolvedUnderline !== undefined) {
      if (resolvedUnderline) next.underline = true;
      else delete next.underline;
    }
    if (patch.color !== undefined) {
      if (patch.color === null) delete next.color;
      else {
        const clean = sanitizeHexColor(patch.color);
        if (clean) next.color = clean;
      }
    }
    if (patch.highlight !== undefined) {
      if (patch.highlight === null) delete next.highlight;
      else {
        const clean = sanitizeHexColor(patch.highlight);
        if (clean) next.highlight = clean;
      }
    }
    return next;
  });

  return normalizeRuns(updated);
}

/** Clear all inline styling on a range (or full text when start===end). */
export function clearFormattingInRange(
  inputRuns: TextRun[],
  start: number,
  end: number
): TextRun[] {
  const totalLen = inputRuns.reduce((sum, r) => sum + r.text.length, 0);
  if (start === end) {
    const plain = runsToPlainText(inputRuns);
    return plain ? [{ text: plain }] : [];
  }
  return applyFormatToRange(inputRuns, Math.max(0, start), Math.min(totalLen, end), {
    bold: false,
    italic: false,
    underline: false,
    color: null,
    highlight: null,
  });
}
