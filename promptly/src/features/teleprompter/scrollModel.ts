/**
 * Pure geometry for the teleprompter: maps script character offsets to
 * vertical scroll offsets using the line layout reported by the text renderer
 * (React Native `onTextLayout`), and computes timed-scroll velocity.
 *
 * Keeping this pure lets the UI thread animation (Reanimated) consume plain
 * numbers and keeps every rule testable without a device.
 */

import { EMPHASIS_RE } from './marks';

export interface LayoutLine {
  /** Text content of the rendered line (as reported by onTextLayout). */
  text: string;
  /** Top of the line relative to the text container. */
  y: number;
  height: number;
}

export interface LineIndex {
  /** Starting character offset of each line. */
  starts: number[];
  lines: LayoutLine[];
  contentHeight: number;
}

export function buildLineIndex(lines: LayoutLine[]): LineIndex {
  const starts: number[] = [];
  let offset = 0;
  for (const line of lines) {
    starts.push(offset);
    offset += line.text.length;
  }
  const last = lines[lines.length - 1];
  return { starts, lines, contentHeight: last ? last.y + last.height : 0 };
}

/** Index of the line containing the given character offset. */
export function lineForChar(index: LineIndex, charOffset: number): number {
  const { starts } = index;
  if (starts.length === 0) return -1;
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid]! <= charOffset) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/**
 * A hard line of the script (text between newlines), rendered as its own
 * <Text> so a highlight change re-renders and re-measures only that chunk.
 * `end` is exclusive and excludes the newline; the newline at `end` belongs
 * to this chunk for char → line mapping.
 */
export interface ScriptChunk {
  start: number;
  end: number;
  text: string;
}

/** Splits a script at newlines. An empty script has no chunks. */
export function splitScript(script: string): ScriptChunk[] {
  if (!script) return [];
  const chunks: ScriptChunk[] = [];
  let start = 0;
  for (;;) {
    const nl = script.indexOf('\n', start);
    const end = nl < 0 ? script.length : nl;
    chunks.push({ start, end, text: script.slice(start, end) });
    if (nl < 0) break;
    start = nl + 1;
  }
  return chunks;
}

/**
 * Target length of a render chunk: what one Voice Follow word may make the native side re-measure.
 * A chunk that ends after a long run of combining marks may run up to RENDER_CHUNK_OVERRUN_CHARS past it.
 */
export const RENDER_CHUNK_MAX_CHARS = 600;
/** A soft break is looked for in the second half of a chunk, so chunks stay a useful size. */
const RENDER_CHUNK_MIN_CHARS = RENDER_CHUNK_MAX_CHARS / 2;

/** Sentence end followed by space, or a full-width terminator (Chinese/Japanese use no spaces). */
const SENTENCE_BREAK_RE = /[.!?…]["'”’»)\]]*\s+|[。！？]["'”’」』）]*\s*/gu;
const SPACE_BREAK_RE = /\s+/gu;
const LOW_SURROGATE_RE = /[\uDC00-\uDFFF]/;
/**
 * Code points that never start a grapheme: the same set as GRAPHEME_EXTEND in captions.ts (marks,
 * variation selectors, ZWJ, Thai and Lao SARA AM, emoji skin-tone modifiers and tag characters).
 */
const GRAPHEME_EXTEND_RE = /[\p{M}\u200D\uFE00-\uFE0F\u0E33\u0EB3\u{1F3FB}-\u{1F3FF}\u{E0020}-\u{E007F}]/u;
const isRegionalIndicatorAt = (s: string, i: number) => {
  const cp = s.codePointAt(i);
  return cp !== undefined && cp >= 0x1f1e6 && cp <= 0x1f1ff;
};

/**
 * Whether `line` may be cut before UTF-16 index `at` without splitting a grapheme: the rules of
 * isGraphemeBoundary in captions.ts on code units. Not inside a surrogate pair, not before an
 * extending code point, not after a ZWJ, and not between the two regional indicators of a flag.
 * Flags pair up from `from`, which must itself be a boundary (the chunk start), so the run is
 * counted back only that far.
 */
function isGraphemeBoundaryAt(line: string, at: number, from: number): boolean {
  if (at <= 0 || at >= line.length) return true;
  if (LOW_SURROGATE_RE.test(line[at]!) || line[at - 1] === '\u200D') return false;
  if (GRAPHEME_EXTEND_RE.test(String.fromCodePoint(line.codePointAt(at)!))) return false;
  if (isRegionalIndicatorAt(line, at)) {
    let before = 0;
    for (let i = at - 2; i >= from && isRegionalIndicatorAt(line, i); i -= 2) before++;
    if (before % 2 === 1) return false;
  }
  return true;
}
/** How far past the limit a chunk may run to end after a run of combining marks. */
const RENDER_CHUNK_OVERRUN_CHARS = RENDER_CHUNK_MIN_CHARS;
/** Characters reading marks are made of (`*emphasis*`, `//` pause). */
const MARK_CHAR_RE = /[*/]/;

/**
 * Splits one hard line into contiguous pieces of at most RENDER_CHUNK_MAX_CHARS. A piece ends
 * after a sentence end (and its spaces) when one is in reach, else after a space, else between
 * two characters. Never inside an `*emphasis*` mark (marks are styled per chunk) and never inside
 * a grapheme (a letter and its marks, a surrogate pair, an emoji sequence, a flag). A chunk may run up to
 * RENDER_CHUNK_OVERRUN_CHARS past the limit to end after a long run of combining marks.
 */
function splitLongLine(line: string, base: number, out: ScriptChunk[]): void {
  if (line.length <= RENDER_CHUNK_MAX_CHARS) {
    out.push({ start: base, end: base + line.length, text: line });
    return;
  }
  const emphasis = [...line.matchAll(EMPHASIS_RE)].map((m) => [m.index, m.index + m[0].length] as const);
  const insideMark = (cut: number) => emphasis.some(([s, e]) => cut > s && cut < e);
  const ends = (re: RegExp) => [...line.matchAll(re)].map((m) => m.index + m[0].length);
  const sentenceCuts = ends(SENTENCE_BREAK_RE);
  const spaceCuts = ends(SPACE_BREAK_RE);
  let pos = 0;
  while (line.length - pos > RENDER_CHUNK_MAX_CHARS) {
    const lo = pos + RENDER_CHUNK_MIN_CHARS;
    const hi = pos + RENDER_CHUNK_MAX_CHARS;
    const pick = (cuts: number[]) => {
      for (let i = cuts.length - 1; i >= 0; i--) {
        const c = cuts[i]!;
        if (c > hi) continue;
        if (c < lo) return -1;
        if (!insideMark(c)) return c;
      }
      return -1;
    };
    let cut = pick(sentenceCuts);
    if (cut < 0) cut = pick(spaceCuts);
    if (cut < 0) {
      cut = hi;
      const mark = emphasis.find(([s, e]) => cut > s && cut < e);
      if (mark) cut = mark[0] > pos ? mark[0] : mark[1];
      // Next to a `*` or `/`, a cut changes how marks parse (the chunk is parsed on its own: `abc*d*`
      // or `https://` would become a mark). Step back past them when a cut is in reach.
      // Stepping back can walk into an `*emphasis*` span that ends at the cut: then go to the span's
      // start and step back again from there (each round moves left, so this ends).
      let c = cut;
      for (;;) {
        while (c > lo && (!isGraphemeBoundaryAt(line, c, pos) || MARK_CHAR_RE.test(line[c]!) || MARK_CHAR_RE.test(line[c - 1]!))) c--;
        const inner = c > lo ? emphasis.find(([s, e]) => c > s && c < e) : undefined;
        if (!inner) break;
        c = inner[0];
      }
      if (c > lo) cut = c;
      else if (!isGraphemeBoundaryAt(line, cut, pos)) {
        // A run of combining marks covers the whole back half: walking back further would end the
        // chunk right after its first letter and leave one-mark chunks after it. End the chunk after
        // the run instead (up to RENDER_CHUNK_OVERRUN_CHARS over the limit); a longer run (no real
        // letter has that many marks) is cut inside, keeping surrogate pairs whole.
        const limit = Math.min(line.length, cut + RENDER_CHUNK_OVERRUN_CHARS);
        let f = cut + 1;
        while (f < limit && !isGraphemeBoundaryAt(line, f, pos)) f++;
        if (f === line.length || isGraphemeBoundaryAt(line, f, pos)) cut = f;
        else while (cut < line.length && LOW_SURROGATE_RE.test(line[cut]!)) cut++;
      }
    }
    out.push({ start: base + pos, end: base + cut, text: line.slice(pos, cut) });
    pos = cut;
  }
  // A chunk that ran past the limit to the end of a mark run can end the line.
  if (pos < line.length) out.push({ start: base + pos, end: base + line.length, text: line.slice(pos) });
}

/**
 * The chunks the teleprompter renders: the hard lines of splitScript, with any line longer than
 * RENDER_CHUNK_MAX_CHARS split into contiguous soft chunks. A script pasted as one paragraph then
 * re-renders and re-measures one piece per Voice Follow word instead of all of it. Each soft
 * chunk is its own <Text>, so it starts on a new line (after a sentence end when possible).
 */
export function splitRenderChunks(script: string): ScriptChunk[] {
  const out: ScriptChunk[] = [];
  for (const hard of splitScript(script)) splitLongLine(hard.text, hard.start, out);
  return out;
}

/** Layout reported by one chunk: its top inside the content view and its lines. */
export interface ChunkLayout {
  y?: number;
  lines?: LayoutLine[];
}

/**
 * Combines per-chunk layouts into one script-wide line index (same contract
 * as buildLineIndex over a single <Text>: line starts are script character
 * offsets, y is relative to the top of the script). Returns null until every
 * chunk has reported both its position and its lines.
 */
export function buildChunkedLineIndex(chunks: ScriptChunk[], layouts: ChunkLayout[]): LineIndex | null {
  const starts: number[] = [];
  const lines: LayoutLine[] = [];
  for (let c = 0; c < chunks.length; c++) {
    const layout = layouts[c];
    if (!layout || layout.y === undefined || !layout.lines) return null;
    const chunk = chunks[c]!;
    let offset = chunk.start;
    const chunkLines = layout.lines.length ? layout.lines : [{ text: '', y: 0, height: 0 }];
    for (const line of chunkLines) {
      starts.push(Math.min(offset, Math.max(chunk.start, chunk.end - 1)));
      lines.push({ text: line.text, y: layout.y + line.y, height: line.height });
      offset += line.text.length;
    }
  }
  const last = lines[lines.length - 1];
  return { starts, lines, contentHeight: last ? last.y + last.height : 0 };
}

/** Index of the line containing content-relative `y`, or -1 (binary search). */
export function lineAtY(index: LineIndex, y: number): number {
  const { lines } = index;
  let lo = 0;
  let hi = lines.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const l = lines[mid]!;
    if (y < l.y) hi = mid - 1;
    else if (y >= l.y + l.height) lo = mid + 1;
    else return mid;
  }
  return -1;
}

/**
 * Line on the reading line at scroll offset `y` (offset === line centre puts that line there):
 * the last line starting at or above `y`, so a point between lines or past the end (a drag can
 * reach the content height) still names a line. -1 only for an empty index.
 */
export function lineOnReadingLine(index: LineIndex, y: number): number {
  const { lines } = index;
  if (lines.length === 0) return -1;
  let lo = 0;
  let hi = lines.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (lines[mid]!.y <= y) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/**
 * Keeps the reading position on the same text when the script reflows (rotation, font size,
 * text width): converts the content `y` on the reading line in the old layout to a character,
 * then returns the `y` of that character in the new layout, clamped to the new content.
 */
export function remapOffset(from: LineIndex, to: LineIndex, y: number): number {
  const { lines } = from;
  if (lines.length === 0 || to.lines.length === 0) return clamp(y, 0, to.contentHeight);
  // Last line starting at or above y (y may sit in the spacing between chunks).
  const lo = lineOnReadingLine(from, y);
  const line = lines[lo]!;
  if (y < line.y) return clamp(y, 0, to.contentHeight);
  const len = Math.max(1, line.text.length);
  const within = line.height > 0 ? (y - line.y) / line.height : 0;
  if (within >= 1) {
    // Below the line: keep the same distance below the same text in the new layout.
    const target = to.lines[lineForChar(to, from.starts[lo]! + line.text.length - 1)]!;
    return clamp(target.y + target.height + (y - line.y - line.height), 0, to.contentHeight);
  }
  const char = from.starts[lo]! + Math.floor(within * len);
  const ti = lineForChar(to, char);
  const target = to.lines[ti]!;
  const tLen = Math.max(1, target.text.length);
  const frac = Math.min(1, Math.max(0, (char - to.starts[ti]!) / tLen));
  return clamp(target.y + frac * target.height, 0, to.contentHeight);
}

/** Longest frame Timed scrolling integrates: a hitch or a stall does not jump the script. */
export const MAX_FRAME_MS = 64;

/**
 * Timed mode, one frame: the next offset, or null when the frame callback
 * must not write (dragging, or a restart/jump animation owns the offset —
 * assigning offset.value would cancel that withTiming).
 */
export function timedStep(offset: number, pps: number, dtMs: number, max: number, blocked: boolean): number | null {
  'worklet';
  if (blocked) return null;
  return Math.min(max, offset + (pps * Math.min(dtMs, MAX_FRAME_MS)) / 1000);
}

/**
 * Timed mode: milliseconds of scrolling one frame stands for, from this frame's timestamp and the
 * previous one the scroller saw (null on the first frame after play, resume or a pause). Timed
 * from frame timestamps rather than Reanimated's timeSincePreviousFrame, which is null on the
 * first frame after the callback is (re-)registered and was then guessed as 16 ms. The first
 * frame integrates nothing, so a pause is never integrated; capped at MAX_FRAME_MS.
 */
export function frameDeltaMs(timestamp: number, lastTimestamp: number | null): number {
  'worklet';
  if (lastTimestamp === null) return 0;
  return Math.min(MAX_FRAME_MS, Math.max(0, timestamp - lastTimestamp));
}

/**
 * Scroll offset that places the line containing `charOffset` on the reading
 * line, which sits at `readingLineRatio` of the viewport height (0 = top).
 * The script content is assumed to start at `topInset` inside the scroll view.
 */
export function scrollOffsetForChar(
  index: LineIndex,
  charOffset: number,
  viewportHeight: number,
  readingLineRatio: number,
  topInset = 0,
): number {
  const li = lineForChar(index, charOffset);
  if (li < 0) return 0;
  const line = index.lines[li]!;
  const lineCenter = topInset + line.y + line.height / 2;
  const target = lineCenter - viewportHeight * readingLineRatio;
  return clamp(target, 0, maxScroll(index, viewportHeight, readingLineRatio, topInset));
}

/**
 * Largest scroll offset: the end of the content sits on the reading line. With the
 * renderer's geometry (topInset = viewport * readingLine) this is `contentHeight`,
 * the same bound Timed scrolling, drags and nudges use.
 */
export function maxScroll(index: LineIndex, viewportHeight: number, readingLineRatio: number, topInset = 0): number {
  return Math.max(0, topInset + index.contentHeight - viewportHeight * readingLineRatio);
}

/**
 * Timed mode: pixels per second needed to read at `wpm` words per minute,
 * given the rendered content height and the script word count.
 */
export function pixelsPerSecond(contentHeight: number, wordCount: number, wpm: number): number {
  if (wordCount <= 0 || contentHeight <= 0 || wpm <= 0) return 0;
  const pxPerWord = contentHeight / wordCount;
  return (pxPerWord * wpm) / 60;
}

/**
 * Word count Timed mode scrolls by. A script with no words (only emoji, symbols, punctuation or `//`
 * pauses) has a countWords of 0, which would make pixelsPerSecond 0: Play would do nothing and the
 * end would never be reported. Prepare and the editor stop such a script before recording, but
 * Record can still be reached directly (a link), so it is timed by its whitespace-separated pieces
 * instead, at least one.
 */
export function timedWordCount(script: string, wordCount: number): number {
  if (wordCount > 0) return wordCount;
  return Math.max(1, script.split(/\s+/).filter(Boolean).length);
}

export const MIN_WPM = 60;
export const MAX_WPM = 260;
export const WPM_STEP = 10;

export function clampWpm(wpm: number): number {
  return clamp(Math.round(wpm / WPM_STEP) * WPM_STEP, MIN_WPM, MAX_WPM);
}

/**
 * Voice Follow animation duration: short moves glide quickly, long jumps take
 * a little longer so the reader can track where the text went.
 */
export function followAnimationMs(distancePx: number, lineHeight: number): number {
  const lines = Math.abs(distancePx) / Math.max(1, lineHeight);
  return Math.round(clamp(220 + lines * 60, 220, 700));
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}
