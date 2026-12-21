/**
 * Reading marks in a script: `//` = pause here, `*words*` = say these with emphasis, `\\*` = a
 * literal asterisk that never opens or closes a mark. Pure.
 *
 * Marks are display-only. Every character stays in the rendered text (the marks themselves are
 * dimmed), so character offsets, line layout, tap-to-jump and Voice Follow positions are the
 * same as without marks. The tokenizer never sees them as words (it matches letters and digits
 * only), so Voice Follow and word counts are unaffected. Caption correction blanks the marks in a
 * same-length copy of the script, so the punctuation next to a mark is still read as the word's own.
 */

import { UNSPACED_LETTER } from '../voice-follow/unspacedScript';

export type MarkKind = 'text' | 'pause' | 'emphasis' | 'markup';

export interface MarkSpan {
  start: number;
  end: number;
  kind: MarkKind;
}

/** `//` not part of a URL (`https://`) or a longer run of slashes. */
const PAUSE_RE = /(?<![:/])\/\/(?!\/)/g;
/**
 * Outside an `*emphasis*` mark: no `*`, and no letter or digit (so `a*b*c` and `2*3*4` stay plain),
 * except a letter of a script written without spaces, where a word always touches its neighbours
 * (`这是*重要*的`).
 */
const EMPHASIS_EDGE = `(?:\\*|(?!${UNSPACED_LETTER})[\\p{L}\\p{N}])`;
/**
 * `*words*` on one line: no space just inside the asterisks, no `**` (left alone). An escaped
 * asterisk (`\\*`, as Markdown import keeps one that would otherwise form a mark) neither opens nor
 * closes a mark, so it is shown as a literal asterisk. Shared with the render chunker so both agree
 * on where a mark is; use it with matchAll/search only (it is global).
 */
export const EMPHASIS_RE = new RegExp(`(?<!${EMPHASIS_EDGE}|\\\\)\\*(?![\\s*])([^*\\n]{1,120}?)(?<![\\s*\\\\])\\*(?!${EMPHASIS_EDGE})`, 'gu');

export function hasMarks(text: string): boolean {
  // search() ignores lastIndex, so the shared global regexes keep no state between calls.
  return text.search(PAUSE_RE) >= 0 || text.search(EMPHASIS_RE) >= 0;
}

/** Spans covering `text` exactly, in order. Plain text when there are no marks. */
export function markSpans(text: string): MarkSpan[] {
  const marks: MarkSpan[] = [];
  for (const m of text.matchAll(EMPHASIS_RE)) {
    const s = m.index;
    const e = s + m[0].length;
    marks.push({ start: s, end: s + 1, kind: 'markup' }, { start: s + 1, end: e - 1, kind: 'emphasis' }, { start: e - 1, end: e, kind: 'markup' });
  }
  for (const m of text.matchAll(PAUSE_RE)) {
    const s = m.index;
    // Inside an emphasis span a `//` is just text.
    if (marks.some((k) => s < k.end && s + 2 > k.start)) continue;
    marks.push({ start: s, end: s + 2, kind: 'pause' });
  }
  marks.sort((a, b) => a.start - b.start);
  const out: MarkSpan[] = [];
  let at = 0;
  for (const k of marks) {
    if (k.start > at) out.push({ start: at, end: k.start, kind: 'text' });
    out.push(k);
    at = k.end;
  }
  if (at < text.length || out.length === 0) out.push({ start: at, end: text.length, kind: 'text' });
  return out;
}

/**
 * Pauses in a script, for duration estimates (each one is a beat, not a word). Counts the pauses
 * the prompter shows, so a `//` inside `*…*` (shown as text) adds no time.
 */
export function countPauses(text: string): number {
  if (text.search(PAUSE_RE) < 0) return 0;
  return markSpans(text).filter((s) => s.kind === 'pause').length;
}

export interface StyledPiece {
  text: string;
  kind: MarkKind;
  spoken: boolean;
}

/** Spans split at the spoken boundary, ready to render. */
export function styledPieces(text: string, spoken: number): StyledPiece[] {
  const out: StyledPiece[] = [];
  for (const s of markSpans(text)) {
    if (spoken > s.start && spoken < s.end) {
      out.push({ text: text.slice(s.start, spoken), kind: s.kind, spoken: true });
      out.push({ text: text.slice(spoken, s.end), kind: s.kind, spoken: false });
    } else if (s.end > s.start || out.length === 0) {
      out.push({ text: text.slice(s.start, s.end), kind: s.kind, spoken: spoken >= s.end && s.end > s.start });
    }
  }
  return out;
}

/**
 * Inserts a `//` pause at the cursor (replacing a selection), spaced as a word of its own.
 * Returns the new text and the cursor position after the mark.
 *
 * A caret or selection inside an `*emphasis*` mark puts the pause beside the mark instead: before
 * the opening `*` from the first half of its words, after the closing `*` from the second half (a
 * tie goes after, as iOS leaves the caret at the end of a tapped word). At the edges the spacing
 * would put whitespace just inside an asterisk, which ends the mark and shows both asterisks raw;
 * in the middle a `//` is shown as plain text by design (see markSpans), so moving it out keeps the
 * mark intact and makes the pause a real one. A selected word inside the mark is kept, not
 * replaced: the pause lands beside the mark, away from the selection, and must not cost the words.
 */
export function insertPause(text: string, start: number, end = start): { text: string; cursor: number } {
  let a = Math.max(0, Math.min(start, end, text.length));
  let b = Math.min(text.length, Math.max(start, end));
  // A selection reaching past the mark edits the mark itself, so it is replaced as usual.
  const words = markSpans(text).find((s) => s.kind === 'emphasis' && a >= s.start && b <= s.end);
  if (words) {
    const firstHalf = a + b < words.start + words.end;
    a = b = firstHalf ? words.start - 1 : words.end + 1;
  }
  const before = text.slice(0, a);
  const after = text.slice(b);
  const lead = before === '' || /\s$/.test(before) ? '' : ' ';
  const trail = after === '' || /^\s/.test(after) ? '' : ' ';
  const mark = `${lead}//${trail}`;
  return { text: before + mark + after, cursor: a + mark.length };
}
