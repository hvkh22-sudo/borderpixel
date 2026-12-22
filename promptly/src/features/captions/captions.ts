/**
 * Caption pipeline (pure stages):
 *   recognizer output → TimedWord[] → (optional) script-aware correction
 *   → segmentation into Cue[] → user edits → SRT / burn-in.
 *
 * A transcript is not a subtitle file: timing, segmentation and readability
 * rules live here, independent of the speech engine.
 */

import { formatDecimal } from '../../localization/i18n';
import { BRACKET_SPAN_RE, normalizeWord, tokenize, wordSimilarity } from '../voice-follow/text';
import { NO_SPACE_CHAR, wordSeparator } from '../voice-follow/unspacedScript';
import { RLM, textNeedsRlm } from '../teleprompter/textDirection';
import { hasMarks, markSpans } from '../teleprompter/marks';

export interface TimedWord {
  text: string;
  startMs: number;
  endMs: number;
  /** Recognizer confidence 0..1, or -1 when unavailable (Android reports "unknown" for measured words too). */
  confidence: number;
  /** Timing was estimated, not measured by the engine. Separate from confidence, which can be unknown for timed words. */
  estimated?: boolean;
}

/** Measured timing of one word inside a cue (absolute ms in the take). */
export interface CueWord {
  text: string;
  startMs: number;
  endMs: number;
}

export interface Cue {
  id: string;
  startMs: number;
  endMs: number;
  text: string;
  /**
   * Per-word timing, present only when the recognizer reported real word
   * timing (never for estimated timing). One entry per space-separated token
   * of `text`; editing the text drops it (the editor restores it when the text is typed back, see
   * restoreWordTiming). Optional: older saved captions have none.
   */
  words?: CueWord[];
}

/** Recognizer segment as delivered by platform engines (may be a word or a phrase). */
export interface RecognizedSegment {
  text: string;
  startMs: number;
  endMs: number;
  confidence: number;
  /** Timing was estimated (e.g. a whole part's text spread over the part). */
  estimated?: boolean;
}

export interface SegmentationOptions {
  /** Max characters per cue (single line, vertical video). */
  maxChars: number;
  maxWords: number;
  maxDurationMs: number;
  minDurationMs: number;
  /** A pause longer than this always starts a new cue. */
  pauseBreakMs: number;
}

export const VERTICAL_SEGMENTATION: SegmentationOptions = {
  maxChars: 28,
  maxWords: 5,
  maxDurationMs: 2800,
  minDurationMs: 600,
  pauseBreakMs: 450,
};

export const LANDSCAPE_SEGMENTATION: SegmentationOptions = {
  maxChars: 42,
  maxWords: 9,
  maxDurationMs: 4500,
  minDurationMs: 800,
  pauseBreakMs: 600,
};

/**
 * Recognizers return either word-level or phrase-level segments. Phrase
 * segments are split into words with time distributed by character length —
 * an approximation flagged by `estimated` so the UI can avoid offering
 * word-by-word highlighting on estimated timings.
 */
export function segmentsToWords(segments: RecognizedSegment[]): TimedWord[] {
  const words: TimedWord[] = [];
  for (const seg of segments) {
    const parts = seg.text.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) continue;
    if (parts.length === 1) {
      words.push({ text: parts[0]!, startMs: seg.startMs, endMs: seg.endMs, confidence: seg.confidence, ...(seg.estimated ? { estimated: true } : {}) });
      continue;
    }
    const totalChars = parts.reduce((s, p) => s + p.length, 0);
    const span = Math.max(0, seg.endMs - seg.startMs);
    let t = seg.startMs;
    for (const p of parts) {
      const d = (span * p.length) / totalChars;
      words.push({ text: p, startMs: Math.round(t), endMs: Math.round(t + d), confidence: -1, estimated: true });
      t += d;
    }
  }
  return words.sort((a, b) => a.startMs - b.startMs);
}

export function hasWordLevelTiming(words: TimedWord[]): boolean {
  return words.length > 0 && words.every((w) => !w.estimated);
}

// Latin, Arabic (؟ ، ؛) and CJK full-width (。！？ 、，；) marks; a closing quote or bracket may follow.
/**
 * Closing quotes and brackets that may follow the punctuation ('go."', 'hello there,"', 'go.»)'), after a
 * no-break space in French typography ('Allons-y\u202F!\u00A0»').
 */
const SENTENCE_END = /[.!?…؟。！？](?:[\u00A0\u202F]*["'’”»›)\]」』])*$/;
const CLAUSE_END = /[,;:—–،؛、，；](?:[\u00A0\u202F]*["'’”»›)\]」』])*$/;

/** Cue text from recognized words: joined with spaces, except inside a no-space script ('我们今天讲'). */
function joinWords(texts: string[]): string {
  let out = '';
  texts.forEach((t, i) => {
    out += i === 0 ? t : wordSeparator(out, t) + t;
  });
  return out;
}

/** Whitespace a line may break at: any but the no-break spaces (NBSP, narrow NBSP) of French punctuation. */
const BREAKING_SPACE = /[^\S\u00A0\u202F]/;
const BREAKING_SPACES = /[^\S\u00A0\u202F]+/;

/**
 * Shortest time a cue stays on screen after its last word starts. Some engines (Android, for the last
 * word of each result) report a word with no duration; without this the cue would vanish as it is said.
 */
export const MIN_LAST_WORD_MS = 300;

/**
 * Groups words into cues. `takeDurationMs`, when known, keeps the last cue from running past the end
 * of the take.
 */
export function segmentWords(words: TimedWord[], opts: SegmentationOptions = VERTICAL_SEGMENTATION, takeDurationMs?: number): Cue[] {
  const cues: Cue[] = [];
  let current: TimedWord[] = [];
  // Word timings are kept only when every word was timed by the engine.
  // A no-break space inside a word ('prêts\u202F?', French punctuation from the script) keeps it one token.
  const keepWords = hasWordLevelTiming(words) && words.every((w) => !BREAKING_SPACE.test(w.text.trim()) && w.text.trim().length > 0);

  const flush = () => {
    if (current.length === 0) return;
    const first = current[0]!;
    const last = current[current.length - 1]!;
    let endMs = Math.max(last.endMs, last.startMs + MIN_LAST_WORD_MS, first.startMs + opts.minDurationMs);
    // The padding does not stretch a cue past the longest a cue may last (words the engine timed past it,
    // which the break rule allows for a single long word, keep their end).
    endMs = Math.min(endMs, Math.max(last.endMs, first.startMs + opts.maxDurationMs));
    // Padding never runs past the end of the take (a cue keeps at least 1 ms).
    if (takeDurationMs !== undefined && takeDurationMs > 0 && endMs > takeDurationMs) endMs = Math.max(first.startMs + 1, takeDurationMs);
    const cue: Cue = {
      id: `c${cues.length + 1}`,
      startMs: first.startMs,
      endMs,
      text: joinWords(current.map((w) => w.text)),
    };
    // Word timing maps one entry to each space-separated token of the text: a cue joined without spaces
    // ('我们今天讲') has no such tokens, so it gets no word highlight rather than a wrong one.
    if (keepWords && cue.text.split(' ').length === current.length) cue.words = current.map((w) => ({ text: w.text, startMs: w.startMs, endMs: w.endMs }));
    cues.push(cue);
    current = [];
  };

  for (const w of words) {
    if (current.length > 0) {
      const prev = current[current.length - 1]!;
      const first = current[0]!;
      const text = joinWords(current.map((x) => x.text));
      const wouldBeChars = text.length + wordSeparator(text, w.text).length + w.text.length;
      const pause = w.startMs - prev.endMs;
      const breakNow =
        pause >= opts.pauseBreakMs ||
        SENTENCE_END.test(prev.text) ||
        current.length >= opts.maxWords ||
        wouldBeChars > opts.maxChars ||
        w.endMs - first.startMs > opts.maxDurationMs ||
        (CLAUSE_END.test(prev.text) && current.length >= 2);
      if (breakNow) flush();
    }
    current.push(w);
  }
  flush();
  // A single recognizer token longer than a line (a URL, a run without spaces) is split here too.
  return fixOverlaps(capCueLines(cues));
}

/** Ensures cues are ordered and non-overlapping (min-duration padding can overlap). */
export function fixOverlaps(cues: Cue[]): Cue[] {
  const sorted = [...cues].sort((a, b) => a.startMs - b.startMs);
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i]!;
    const b = sorted[i + 1]!;
    if (a.endMs <= b.startMs) continue;
    if (b.startMs > a.startMs) {
      sorted[i] = { ...a, endMs: b.startMs };
    } else {
      // Same start (a recognizer that stamps several words with one time): keep 1 ms for the first
      // cue and start the next one right after it, so they still never overlap.
      sorted[i] = { ...a, endMs: a.startMs + 1 };
      sorted[i + 1] = { ...b, startMs: a.startMs + 1, endMs: Math.max(b.endMs, a.startMs + 2) };
    }
  }
  return sorted;
}

/**
 * Script-aware correction: when the creator read from a known script, replace
 * recognized words with the script's spelling where they align confidently.
 * Uses global alignment (Needleman–Wunsch) between transcript and script.
 * Words the speaker ad-libbed (no aligned script word) are kept as recognized —
 * we never invent dialogue that was not spoken.
 */
export function correctWithScript(words: TimedWord[], script: string, minSimilarity = 0.6): TimedWord[] {
  // Reading marks (`*emphasis*`, `//` pause) are blanked first, keeping every offset, so the
  // punctuation just outside a mark is read as the word's own.
  script = blankReadingMarks(script);
  // Bracketed spans are unfilled template blanks ('[the reason]') or shot-list notes, never read as
  // written: blanked with spaces (offsets unchanged) so their words are no alignment targets and
  // their brackets and marks are never copied onto the words said in their place.
  script = script.replace(BLANK_SPAN, (m) => ' '.repeat(m.length));
  // One script token per written word: recognized words are matched one to one, so a two-word number
  // ("twenty five") must stay two tokens here (Voice Follow merges it; see tokenize).
  const scriptTokens = tokenize(script, { mergeNumbers: false });
  if (words.length === 0 || scriptTokens.length === 0) return words;
  const spoken = words.map((w) => normalizeWord(w.text.replace(/[^\p{L}\p{N}'’-]/gu, '')));
  const target = scriptTokens.map((t) => t.norm);
  // The same pairs of words meet again and again (vocabularies are small): each distinct pair is
  // compared once, in a table indexed by word ids. Bounded, so a text of all-different words cannot
  // grow it without limit (pairs past the bound are simply compared each time).
  const intern = (list: string[], ids: Map<string, number>) =>
    Int32Array.from(list, (w) => {
      let id = ids.get(w);
      if (id === undefined) ids.set(w, (id = ids.size));
      return id;
    });
  const spokenVocab = new Map<string, number>();
  const targetVocab = new Map<string, number>();
  const spokenIds = intern(spoken, spokenVocab);
  const targetIds = intern(target, targetVocab);
  const spokenWords = [...spokenVocab.keys()];
  const targetWords = [...targetVocab.keys()];
  const rows = new Map<number, Float32Array>();
  const maxRows = Math.max(1, Math.floor(SIMILARITY_CACHE_CELLS / targetWords.length));
  const sim = (a: number, b: number): number => {
    let row = rows.get(a);
    if (!row) {
      if (rows.size >= maxRows) return wordSimilarity(spokenWords[a]!, targetWords[b]!);
      rows.set(a, (row = new Float32Array(targetWords.length).fill(NaN)));
    }
    let v = row[b]!;
    if (v !== v) row[b] = v = wordSimilarity(spokenWords[a]!, targetWords[b]!);
    return v;
  };
  const out = words.map((w) => ({ ...w }));
  const apply = (i: number, j: number) => {
    const tok = scriptTokens[j]!;
    out[i] = { ...out[i]!, text: preservePunctuation(words[i]!.text, script.slice(tok.start, tok.end), script, tok.start, tok.end) };
  };

  if (spoken.length * target.length <= MAX_ALIGN_CELLS) {
    alignRange(spokenIds, targetIds, 0, spoken.length, 0, target.length, sim, minSimilarity, apply);
    return out;
  }
  // Long takes: the full table would need (words × script words) cells (gigabytes for an hour).
  // Align a chunk of speech at a time against a window of the script that starts where the previous
  // chunk ended. Where the take starts, and where a chunk goes after a jump (ahead, back, a restart),
  // is found by looking up runs of spoken words in an index of the whole script.
  const locate = scriptLocator(spoken, target);
  let scriptFrom = locate(0) ?? 0;
  for (let from = 0; from < spoken.length; from += ALIGN_CHUNK) {
    const to = Math.min(spoken.length, from + ALIGN_CHUNK);
    const size = to - from;
    const confident = (found: [number, number][]) => found.length >= size * 0.5;
    const run = (start: number, span: number) => {
      const found: [number, number][] = [];
      alignRange(spokenIds, targetIds, from, to, Math.max(0, start - ALIGN_MARGIN), Math.min(target.length, start + span), sim, minSimilarity, (i, j) => found.push([i, j]));
      return found;
    };
    const span = Math.ceil(size * 1.5) + ALIGN_MARGIN;
    let found = run(scriptFrom, span);
    // Few matches: the speaker ad-libbed or jumped elsewhere in the script. Look where this chunk's
    // words occur in the whole script, or, when no run of them does (many misheard words), further along.
    if (!confident(found)) {
      const at = locate(from);
      const retry = at !== null ? run(at, span) : run(scriptFrom, ALIGN_WIDE_WINDOW);
      if (retry.length > found.length) found = retry;
    }
    // Only a confident chunk is corrected and followed: repeated words match by chance anywhere, and a
    // chance match would put a wrong word in the captions.
    if (!confident(found)) continue;
    for (const [i, j] of found) apply(i, j);
    let last = 0;
    for (const [, j] of found) if (j > last) last = j;
    scriptFrom = last + 1;
  }
  return out;
}

/** Spoken words read from a chunk's start to find where it is in the script. */
const ANCHOR_WORDS = 50;
/** Words per anchor: a run this long rarely repeats by chance in a script. */
const ANCHOR_LENGTH = 3;
/** A run found more often than this (a refrain, "one of the") says nothing about where the speaker is. */
const ANCHOR_MAX_HITS = 8;
/** Anchors that must agree on a place before the speaker is taken to be there. */
const ANCHOR_MIN_VOTES = 2;
/** How far apart anchors may point and still agree (lines skipped or ad-libbed within the run). */
const ANCHOR_SPREAD = 40;

/**
 * Finds where in the script a stretch of speech is, in time linear in the script: every run of
 * ANCHOR_LENGTH script words is indexed once, then the runs among the first ANCHOR_WORDS spoken words
 * from a given index vote for the script position of that spoken word. Returns null when no place
 * gets enough agreeing votes (off-script speech, too many misheard words).
 */
function scriptLocator(spoken: string[], target: string[]): (from: number) => number | null {
  const key = (list: string[], at: number) => {
    let k = '';
    for (let x = 0; x < ANCHOR_LENGTH; x++) {
      const w = list[at + x]!;
      if (!w) return null;
      k += (x ? '\u0001' : '') + w;
    }
    return k;
  };
  const index = new Map<string, number[]>();
  for (let j = 0; j + ANCHOR_LENGTH <= target.length; j++) {
    const k = key(target, j);
    if (k === null) continue;
    const hits = index.get(k);
    if (!hits) index.set(k, [j]);
    else if (hits.length <= ANCHOR_MAX_HITS) hits.push(j);
  }
  return (from) => {
    const starts: number[] = [];
    const end = Math.min(spoken.length, from + ANCHOR_WORDS);
    for (let i = from; i + ANCHOR_LENGTH <= end; i++) {
      const k = key(spoken, i);
      const hits = k === null ? undefined : index.get(k);
      if (!hits || hits.length > ANCHOR_MAX_HITS) continue;
      for (const j of hits) starts.push(j - (i - from));
    }
    if (starts.length < ANCHOR_MIN_VOTES) return null;
    starts.sort((a, b) => a - b);
    // The densest group of votes within ANCHOR_SPREAD of each other; its first vote is the start.
    let best = 0;
    let bestAt = 0;
    for (let lo = 0, hi = 0; hi < starts.length; hi++) {
      while (starts[hi]! - starts[lo]! > ANCHOR_SPREAD) lo++;
      if (hi - lo + 1 > best) {
        best = hi - lo + 1;
        bestAt = lo;
      }
    }
    return best >= ANCHOR_MIN_VOTES ? Math.max(0, starts[bestAt]!) : null;
  };
}

/** Up to ~2,000 spoken words against a ~2,000-word script in one table (a 13-minute take). */
const MAX_ALIGN_CELLS = 4_000_000;
/** 4 bytes each: at most 32 MB of cached similarities. */
const SIMILARITY_CACHE_CELLS = 8_000_000;
const ALIGN_CHUNK = 1000;
const ALIGN_MARGIN = 200;
const ALIGN_WIDE_WINDOW = 5000;

/**
 * Global alignment of spoken[sFrom, sTo) with target[tFrom, tTo); calls `onMatch(i, j)` for each
 * spoken word aligned to a similar-enough script word (absolute indexes).
 */
function alignRange(
  spoken: Int32Array,
  target: Int32Array,
  sFrom: number,
  sTo: number,
  tFrom: number,
  tTo: number,
  sim: (a: number, b: number) => number,
  minSimilarity: number,
  onMatch: (i: number, j: number) => void,
): void {
  const m = sTo - sFrom;
  const n = tTo - tFrom;
  if (m <= 0 || n <= 0) return;
  const GAP = -1;
  const width = n + 1;
  const dp = new Float64Array((m + 1) * width);
  const back = new Uint8Array((m + 1) * width); // 0 diag, 1 up (skip spoken), 2 left (skip script)
  for (let i = 1; i <= m; i++) {
    dp[i * width] = i * GAP;
    back[i * width] = 1;
  }
  // Leading script words the speaker never said are free (they may have started mid-script).
  for (let j = 1; j <= n; j++) {
    dp[j] = 0;
    back[j] = 2;
  }
  for (let i = 1; i <= m; i++) {
    const word = spoken[sFrom + i - 1]!;
    for (let j = 1; j <= n; j++) {
      const s = sim(word, target[tFrom + j - 1]!);
      const diag = dp[(i - 1) * width + j - 1]! + (s >= minSimilarity ? 2 * s : -1);
      const up = dp[(i - 1) * width + j]! + GAP;
      // Skipped script words cost less than inserted speech (speakers skip lines).
      const left = dp[i * width + j - 1]! + (i === m ? 0 : GAP * 0.5);
      let best = diag;
      let dir = 0;
      if (up > best) {
        best = up;
        dir = 1;
      }
      if (left > best) {
        best = left;
        dir = 2;
      }
      dp[i * width + j] = best;
      back[i * width + j] = dir;
    }
  }
  let i = m;
  let j = n;
  while (i > 0 && j > 0) {
    const dir = back[i * width + j];
    if (dir === 0) {
      if (sim(spoken[sFrom + i - 1]!, target[tFrom + j - 1]!) >= minSimilarity) onMatch(sFrom + i - 1, tFrom + j - 1);
      i--;
      j--;
    } else if (dir === 1) {
      i--;
    } else {
      j--;
    }
  }
}

/**
 * Stands in for a reading mark's character in the script used for correction: neither a word nor a
 * space, skipped when reading the punctuation around a word, and never copied into caption text.
 */
const MARK_BLANK = '\u0000';
const MARK_BLANKS = /\u0000/g;
/**
 * Punctuation that only closes, in every language (quotes and guillemets open in some): a pause right
 * before it does not part it from the word before ('Wait//.').
 */
const CLOSING_ONLY = new Set('.,!?;:…؟،؛。！？、，；)]」』');

/**
 * The script with its reading marks blanked, the same length (offsets map one to one): each emphasis
 * `*` becomes MARK_BLANK, and a `//` pause becomes spaces, a word boundary ('key//Now', 'said//"go"',
 * 'Ya//¡Vamos!'), except right before closing-only punctuation, which stays the preceding word's.
 */
function blankReadingMarks(script: string): string {
  if (!hasMarks(script)) return script;
  const spans = markSpans(script);
  const chars = script.split('');
  for (const s of spans) if (s.kind === 'markup') chars[s.start] = MARK_BLANK;
  for (const s of spans) {
    if (s.kind !== 'pause') continue;
    let next = s.end;
    while (chars[next] === MARK_BLANK) next++;
    const fill = next < chars.length && CLOSING_ONLY.has(chars[next]!) ? MARK_BLANK : ' ';
    for (let i = s.start; i < s.end; i++) chars[i] = fill;
  }
  return chars.join('');
}

/** Opening marks kept before a word: Spanish ¿ ¡, quotes, brackets (only after a space or the start). */
const OPENING_MARKS = '¿¡«‹"“„‘\'([「『';
/** French guillemets, which may be followed by a space before the word ('« Bonjour »'). */
const SPACED_OPENING_MARKS = '«‹';
const RECOGNIZED_LEADING_PUNCT = /^[¿¡«‹"“„‘'(\[「『]+/u;
/** Closing marks kept after a word: Latin, Arabic (؟ ، ؛) and CJK full-width punctuation, closing quotes/brackets. */
const TRAILING_PUNCT_CHAR = '[.,!?;:…؟،؛。！？、，；»›"”’\')\\]」』]';
const TRAILING_PUNCT_CLASS = TRAILING_PUNCT_CHAR + '+';
/** Spaces French typography puts before ? ! : ; and inside guillemets: normal, no-break, narrow no-break. */
const FRENCH_SPACE = /[ \u00A0\u202F]/;
/**
 * Marks that may follow a space ('prêts ?', 'Bonjour »'). A spaced » or › closes only when no letter
 * follows it (in German »Hallo« it opens the next word).
 */
const SPACED_CLOSER = '(?:[?!:;]|[»›](?![\\p{L}\\p{N}]))';
/** Blanked reading marks are skipped: '*word*.' ends in '.', 'prêts *?*' in ' ?'. */
const TRAILING_PUNCT = new RegExp(`(?:${TRAILING_PUNCT_CHAR}|\\u0000|[ \\u00A0\\u202F]+(?=\\u0000*${SPACED_CLOSER}))+`, 'uy');
const RECOGNIZED_TRAILING_PUNCT = new RegExp(TRAILING_PUNCT_CLASS + '$', 'u');
/**
 * A bracketed span (see BRACKET_SPAN_RE) with the closing marks right after it: '[the fact].' or
 * '[le fait] ?'. A mark left behind could be read as the end of the word before the blank.
 */
const BLANK_SPAN = new RegExp(`${BRACKET_SPAN_RE.source}(?:${TRAILING_PUNCT_CHAR}|[ \\u00A0\\u202F]+(?=${SPACED_CLOSER}))*`, 'gu');

/**
 * Keep the script's punctuation around the word (trailing marks drive segmentation); where the script
 * has none on a side, the recognizer's marks on that side are kept.
 */
function preservePunctuation(recognized: string, scriptWord: string, script: string, startOffset: number, endOffset: number): string {
  let from = startOffset;
  for (;;) {
    // A blanked reading mark is skipped: '¿*Listo*?' opens with ¿.
    if (from > 0 && (OPENING_MARKS.includes(script[from - 1]!) || script[from - 1] === MARK_BLANK)) {
      from--;
      continue;
    }
    // A French guillemet may stand a space away from the word ('« Bonjour').
    let gap = from;
    while (gap > 0 && FRENCH_SPACE.test(script[gap - 1]!)) gap--;
    if (gap < from && gap > 0 && SPACED_OPENING_MARKS.includes(script[gap - 1]!)) {
      from = gap - 1;
      continue;
    }
    break;
  }
  const scriptLeading = from < startOffset && (from === 0 || /\s/.test(script[from - 1]!)) ? script.slice(from, startOffset).replace(MARK_BLANKS, '') : '';
  const leading = scriptLeading || RECOGNIZED_LEADING_PUNCT.exec(recognized)?.[0] || '';
  TRAILING_PUNCT.lastIndex = endOffset;
  const scriptTrailing = (TRAILING_PUNCT.exec(script)?.[0] ?? '').replace(MARK_BLANKS, '');
  const trailing = scriptTrailing || RECOGNIZED_TRAILING_PUNCT.exec(recognized)?.[0] || '';
  // The word stays one token: a normal space before a mark is dropped, the script's no-break spaces are kept.
  return (leading + scriptWord + trailing).replace(/ /g, '');
}

// ---------- Editing operations (immutable) ----------

/**
 * Cue text as kept while typing: only ASCII whitespace runs are collapsed (a typed newline becomes a
 * space at once: a cue is one paragraph, lines are wrapped by capCueLines). Other spaces are kept as
 * typed: iOS Pinyin marked text has U+2006 between syllables, and changing the controlled value
 * mid-composition ends it. Not trimmed either: a trailing space is how the next word starts.
 * normalizeCueTexts collapses the rest and trims on save.
 */
export function collapseTypedWhitespace(text: string): string {
  return text.replace(/[ \t\n\v\f\r]+/g, ' ');
}

/**
 * Where `offset` (a cursor in the text as typed) lands once collapseTypedWhitespace has run: a text
 * field reports its cursor in the raw text, but its value becomes the collapsed one.
 */
export function collapsedCursor(raw: string, offset: number): number {
  return collapseTypedWhitespace(raw.slice(0, offset)).length;
}

/**
 * Editing a cue's text invalidates its word timings (no highlight for that cue; see restoreWordTiming
 * for typing the text back). Returns the same array when nothing changes (an unknown id, or a keystroke
 * that collapses to the same text, such as a second space), so the editor records no Undo step for it.
 */
export function updateCueText(cues: Cue[], id: string, text: string): Cue[] {
  const i = cues.findIndex((c) => c.id === id);
  if (i < 0) return cues;
  const c = cues[i]!;
  const next = collapseTypedWhitespace(text);
  if (next === c.text) return cues;
  const { words: _dropped, ...rest } = c;
  const out = [...cues];
  out[i] = { ...rest, text: next };
  return out;
}

/**
 * Word timing a text edit dropped, kept by the editor so that typing the cue's text back restores it.
 * `text` is the (trimmed) text the timing was measured for; `shiftMs` is the shift-all total when it
 * was dropped, so a shift made since moves it as it moved the cues.
 */
export interface DroppedWordTiming {
  text: string;
  words: CueWord[];
  shiftMs: number;
}

/** The word timing that an edit of cue `id` (from `before` to `after`) dropped, or null if it dropped none. */
export function droppedWordTiming(before: Cue[], after: Cue[], id: string, shiftMs: number): DroppedWordTiming | null {
  if (before === after) return null;
  const was = before.find((c) => c.id === id);
  const now = after.find((c) => c.id === id);
  if (!was?.words || now?.words) return null;
  // A cue being typed can hold a trailing space; the timing is for its words.
  const text = was.text.trim();
  return cueHasWordTiming({ ...was, text }) ? { text, words: was.words, shiftMs } : null;
}

/**
 * Gives cue `id` back the word timing a text edit dropped once its text is again the text that timing
 * was measured for (ignoring the leading or trailing spaces typing leaves, as saving trims them), moved
 * by any shift-all made since. Returns the same array otherwise.
 */
export function restoreWordTiming(cues: Cue[], id: string, dropped: DroppedWordTiming | undefined, shiftMs: number): Cue[] {
  if (!dropped) return cues;
  const i = cues.findIndex((c) => c.id === id);
  const c = cues[i];
  if (!c || c.words || c.text.trim() !== dropped.text) return cues;
  const d = shiftMs - dropped.shiftMs;
  const out = [...cues];
  out[i] = { ...c, words: d === 0 ? dropped.words : shiftWords(dropped.words, d) };
  return out;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** True when the cue's word timings still line up 1:1 with its text tokens. */
export function cueHasWordTiming(cue: Cue): cue is Cue & { words: CueWord[] } {
  return !!cue.words && cue.words.length > 0 && cue.words.length === cue.text.split(' ').length;
}

/**
 * The cue's word timing clamped to its span. Nudging an edge keeps the measured times (so a nudge back
 * restores them); they are clamped only where they are used.
 */
export function wordsInSpan(cue: Cue & { words: CueWord[] }): CueWord[] {
  return cue.words.map((w) => ({ ...w, startMs: clamp(w.startMs, cue.startMs, cue.endMs), endMs: clamp(w.endMs, cue.startMs, cue.endMs) }));
}

/**
 * Index of the word to highlight at `timeMs`: the last word that has started.
 * Between words the previous one stays lit (avoids flicker). -1 before the
 * first word or when the cue has no valid word timing.
 */
export function activeWordIndex(cue: Cue, timeMs: number): number {
  if (!cueHasWordTiming(cue)) return -1;
  let idx = -1;
  for (let i = 0; i < cue.words.length; i++) {
    if (clamp(cue.words[i]!.startMs, cue.startMs, cue.endMs) <= timeMs) idx = i;
    else break;
  }
  return idx;
}

/** Drops malformed word timing from untrusted (saved) cue JSON. */
export function sanitizeCue(raw: Cue): Cue {
  const { words, ...rest } = raw;
  const ok =
    Array.isArray(words) &&
    words.every((w) => w && typeof w.text === 'string' && Number.isFinite(w.startMs) && Number.isFinite(w.endMs));
  const cue: Cue = { ...rest };
  if (ok && words!.length > 0) cue.words = words!.map((w) => ({ text: w.text, startMs: w.startMs, endMs: w.endMs }));
  return cueHasWordTiming(cue) ? cue : { ...rest };
}

export function deleteCue(cues: Cue[], id: string): Cue[] {
  return cues.filter((c) => c.id !== id);
}

/** Shift a single cue's timing while keeping it inside its neighbours. */
export function retimeCue(cues: Cue[], id: string, startMs: number, endMs: number): Cue[] {
  const i = cues.findIndex((c) => c.id === id);
  if (i < 0) return cues;
  const prevEnd = i > 0 ? cues[i - 1]!.endMs : 0;
  const nextStart = i < cues.length - 1 ? cues[i + 1]!.startMs : Number.POSITIVE_INFINITY;
  const s = Math.max(prevEnd, Math.round(startMs));
  const e = Math.min(nextStart, Math.round(endMs));
  if (e - s < 100) return cues;
  const next = [...cues];
  const old = cues[i]!;
  const d = s - old.startMs;
  next[i] = { ...old, startMs: s, endMs: e, ...(old.words ? { words: shiftWords(old.words, d) } : {}) };
  return next;
}

/**
 * Shift every cue by a constant offset (fixes global A/V caption drift). An earlier shift stops when
 * the first cue reaches 0, and with `maxMs` (the take's length) a later one stops when the last cue
 * reaches it, so cues are never dropped or squashed and a shift back restores them.
 */
export function shiftAll(cues: Cue[], deltaMs: number, maxMs?: number): Cue[] {
  const d = clampShift(cues, deltaMs, maxMs);
  if (d === 0) return cues;
  return cues.map((c) => ({ ...c, startMs: c.startMs + d, endMs: c.endMs + d, ...(c.words ? { words: shiftWords(c.words, d) } : {}) }));
}

/** Whitespace runs collapsed on save: every kind but the no-break and ideographic spaces, which are typography. */
const SAVED_SPACE_RUN = /[^\S\u00A0\u202F\u3000]+/g;

/**
 * Cue text as saved: whitespace runs collapsed to one space (editing keeps IME spaces such as U+2006
 * while a composition is open; a committed word has none) and trimmed (editing keeps a trailing space
 * so the next word can be typed), and cues whose text was cleared dropped, so captions emptied by hand
 * are stored as no captions. A cue whose inner text changes loses its word timing, as on any edit.
 */
export function normalizeCueTexts(cues: Cue[]): Cue[] {
  return cues
    .filter((c) => c.text.trim().length > 0)
    .map((c) => {
      const trimmed = c.text.trim();
      const text = trimmed.replace(SAVED_SPACE_RUN, ' ');
      if (text !== trimmed) {
        const { words: _dropped, ...rest } = c;
        return { ...rest, text };
      }
      return c.text === text ? c : { ...c, text };
    });
}

/**
 * Whether stored captions have anything to show: an empty list (every cue deleted) or only blank
 * cues (every text cleared, saved before blank cues were dropped) is no captions.
 */
export function hasCaptionText(cues: readonly Cue[] | null | undefined): boolean {
  return !!cues?.some((c) => c.text.trim().length > 0);
}

function shiftWords(words: CueWord[], deltaMs: number): CueWord[] {
  return words.map((w) => ({ ...w, startMs: Math.max(0, w.startMs + deltaMs), endMs: Math.max(0, w.endMs + deltaMs) }));
}

/**
 * Line cap. A cue is shown in at most MAX_CUE_LINES lines of about CUE_LINE_CHARS characters (the
 * vertical segmentation's line length). The burned-in box and the preview have no line limit of their
 * own, so a longer cue would grow past the edge of the frame; SRT players expect two lines at most.
 * Character counts are an approximation of the rendered width (fonts differ by style and platform).
 */
export const CUE_LINE_CHARS = VERTICAL_SEGMENTATION.maxChars;
export const MAX_CUE_LINES = 2;
/** Most characters two full lines can hold (with the space between them); the cue field's maxLength. */
export const MAX_CUE_CHARS = MAX_CUE_LINES * (CUE_LINE_CHARS + 1) - 1;

interface WrappedLine {
  text: string;
  /** This line continues a word broken at the end of the previous line (no space between them). */
  glued: boolean;
}

const codePoints = (s: string) => Array.from(s).length;

/**
 * Code points that never start a user-perceived character (grapheme): marks (Hebrew points, Arabic
 * vowels, Thai vowels and tones, variation selectors, the keycap mark), ZWJ, emoji skin-tone modifiers
 * (U+1F3FB to U+1F3FF), emoji tag characters (subdivision flags) and the Thai and Lao SARA AM (U+0E33,
 * U+0EB3), which are letters by category but spacing marks for grapheme breaking.
 */
const GRAPHEME_EXTEND = /[\p{M}\u200D\uFE00-\uFE0F\u0E33\u0EB3\u{1F3FB}-\u{1F3FF}\u{E0020}-\u{E007F}]/u;
const ZWJ = '\u200D';
const isRegionalIndicator = (cp: string | undefined) => cp !== undefined && /^[\u{1F1E6}-\u{1F1FF}]$/u.test(cp);

/**
 * Whether text may be cut before code point `at` of `cps` without splitting a grapheme: a simplified
 * set of the Unicode grapheme rules (UAX #29) for what captions contain. Nothing is cut before an
 * extending code point (GRAPHEME_EXTEND), on either side of a ZWJ (emoji sequences such as 👩‍💻), or
 * between the two regional indicators of a flag (they pair up from the start of a run: 🇯🇵|🇺🇸).
 * A pure helper rather than Intl.Segmenter, which Hermes does not reliably provide, so line wrapping
 * and the editor's split at the cursor follow the same rules on every platform.
 */
function isGraphemeBoundary(cps: readonly string[], at: number): boolean {
  if (at <= 0 || at >= cps.length) return true;
  if (GRAPHEME_EXTEND.test(cps[at]!) || cps[at - 1] === ZWJ) return false;
  if (isRegionalIndicator(cps[at])) {
    let before = 0;
    while (isRegionalIndicator(cps[at - 1 - before])) before++;
    if (before % 2 === 1) return false;
  }
  return true;
}

/** The last grapheme boundary of `cps` at or before `at`, above 0; 0 when there is none. */
function boundaryAtOrBefore(cps: readonly string[], at: number): number {
  let i = Math.min(at, cps.length);
  while (i > 0 && !isGraphemeBoundary(cps, i)) i--;
  return i;
}

function wrapLines(text: string, lineChars: number): WrappedLine[] {
  const lines: WrappedLine[] = [];
  let line = '';
  let glued = false;
  for (const word of text.split(BREAKING_SPACES).filter(Boolean)) {
    let rest = word;
    let continues = false;
    // A word longer than a line is broken inside the word, never inside a grapheme.
    while (codePoints(rest) > lineChars) {
      const all = Array.from(rest);
      // A run in a no-space script (Chinese, Japanese, Thai) may break between any two characters, so it
      // starts in the room left on the current line rather than leaving that line short and pushing its
      // last glyphs to an extra line. A long token in a spaced script (a URL) starts a new line.
      const room = line && NO_SPACE_CHAR.test(all[0]!) ? lineChars - codePoints(line) - 1 : 0;
      const fill = room > 0 ? boundaryAtOrBefore(all, room) : 0;
      let cut: number;
      if (fill > 0) {
        cut = fill;
        lines.push({ text: `${line} ${all.slice(0, cut).join('')}`, glued });
      } else {
        if (line) lines.push({ text: line, glued });
        // A single grapheme longer than a whole line (stacked marks) is the only thing ever cut.
        cut = boundaryAtOrBefore(all, lineChars) || lineChars;
        lines.push({ text: all.slice(0, cut).join(''), glued: continues });
      }
      rest = all.slice(cut).join('');
      line = '';
      glued = false;
      continues = true;
    }
    if (!line) {
      line = rest;
      glued = continues;
    } else if (codePoints(line) + 1 + codePoints(rest) <= lineChars) {
      line += ` ${rest}`;
    } else {
      lines.push({ text: line, glued });
      line = rest;
      glued = false;
    }
  }
  if (line) lines.push({ text: line, glued });
  return lines;
}

/** The lines a cue's text wraps into (greedy, at spaces; a word longer than a line is broken). */
export function wrapCueLines(text: string, lineChars = CUE_LINE_CHARS): string[] {
  return wrapLines(text, lineChars).map((l) => l.text);
}

function fitsCue(text: string): boolean {
  return wrapLines(text, CUE_LINE_CHARS).length <= MAX_CUE_LINES;
}

interface CuePart {
  text: string;
  /** This part continues a word broken at the end of the previous part. */
  startsInsideWord: boolean;
}

/** Wrapped lines grouped MAX_CUE_LINES to a part. */
function groupLines(lines: WrappedLine[]): CuePart[] {
  const parts: CuePart[] = [];
  for (let i = 0; i < lines.length; i += MAX_CUE_LINES) {
    const group = lines.slice(i, i + MAX_CUE_LINES);
    parts.push({
      text: group.map((l, k) => (k > 0 && !l.glued ? ` ${l.text}` : l.text)).join(''),
      startsInsideWord: group[0]!.glued,
    });
  }
  return parts;
}

/**
 * The parts an overlong cue is split into: the fewest the greedy wrap needs, as even as possible.
 * Grouping the greedy lines two by two would leave whatever spills past the last full pair as the
 * final part, which can be one glyph (57 spaceless characters wrap to 28 + 28 + 1, and the cue field
 * accepts 57) shown for a few tens of milliseconds, a one-frame flash. So the text is wrapped at the
 * narrowest line length that still needs no more parts, which spreads it evenly over them (57 → 30 +
 * 27). The parts are re-wrapped at CUE_LINE_CHARS when shown, so a narrower split line costs nothing.
 * The width never drops below a word that fits a line, so no word the greedy wrap keeps whole is
 * broken (word timing survives), and a split whose parts would not each fit two lines is not used.
 */
function balancedParts(text: string): CuePart[] {
  const greedy = wrapLines(text, CUE_LINE_CHARS);
  const maxLines = Math.ceil(greedy.length / MAX_CUE_LINES) * MAX_CUE_LINES;
  const minWidth = Math.max(1, ...text.split(BREAKING_SPACES).map(codePoints).filter((n) => n <= CUE_LINE_CHARS));
  let best = groupLines(greedy);
  for (let width = CUE_LINE_CHARS - 1; width >= minWidth; width--) {
    const lines = wrapLines(text, width);
    if (lines.length > maxLines) break;
    const parts = groupLines(lines);
    if (!parts.every((p) => fitsCue(p.text))) break;
    best = parts;
  }
  return best;
}

/**
 * Splits every cue that would need more than MAX_CUE_LINES lines into consecutive cues that fit,
 * as evenly as possible (see balancedParts): cues saved by older builds, a recognizer token without
 * spaces. Timing is kept: the parts share the cue's span exactly, split where the next part's first
 * word starts when word timing is valid, or by characters otherwise. Returns the same array when every cue already fits.
 */
export function capCueLines(cues: Cue[], only?: ReadonlySet<string>): Cue[] {
  // `only`: cap just these cues (an edit's own results); the others are left as they are.
  const skip = (c: Cue) => (only !== undefined && !only.has(c.id)) || fitsCue(c.text);
  if (cues.every(skip)) return cues;
  const used = new Set(cues.map((c) => c.id));
  let n = cues.length + 1;
  const freshId = () => {
    while (used.has(`c${n}`)) n++;
    used.add(`c${n}`);
    return `c${n}`;
  };
  const out: Cue[] = [];
  for (const cue of cues) {
    if ((only !== undefined && !only.has(cue.id)) || fitsCue(cue.text)) {
      out.push(cue);
      continue;
    }
    const parts = balancedParts(cue.text);
    const timed = cueHasWordTiming(cue) && !/[^\S \u00A0\u202F]| {2}|^ | $/.test(cue.text) && !parts.some((p) => p.startsInsideWord);
    const span = Math.max(0, cue.endMs - cue.startMs);
    const total = parts.reduce((s, p) => s + codePoints(p.text), 0);
    // Boundaries between parts: non-decreasing, inside [startMs, endMs].
    const bounds: number[] = [cue.startMs];
    let wordIndex = 0;
    let chars = 0;
    for (let k = 0; k < parts.length - 1; k++) {
      const prev = bounds[k]!;
      let at: number;
      if (timed) {
        wordIndex += parts[k]!.text.split(' ').length;
        at = cue.words![wordIndex]!.startMs;
      } else {
        chars += codePoints(parts[k]!.text);
        at = cue.startMs + Math.round((span * chars) / total);
      }
      bounds.push(Math.min(cue.endMs, Math.max(prev, at)));
    }
    bounds.push(cue.endMs);
    const { words: _w, ...base } = cue;
    let w = 0;
    parts.forEach((p, k) => {
      const part: Cue = { ...base, id: k === 0 ? cue.id : freshId(), startMs: bounds[k]!, endMs: bounds[k + 1]!, text: p.text };
      if (timed) {
        const count = p.text.split(' ').length;
        part.words = cue.words!.slice(w, w + count);
        w += count;
      }
      out.push(part);
    });
  }
  return out;
}

/** Whether merging this cue with the next still fits in MAX_CUE_LINES lines. */
export function canMergeWithNext(cues: Cue[], id: string): boolean {
  const i = cues.findIndex((c) => c.id === id);
  if (i < 0 || i >= cues.length - 1) return false;
  return fitsCue(joinCueTexts(cues[i]!.text, cues[i + 1]!.text));
}

/** Two cue texts as one: a space between them, except between two words of a no-space script. */
function joinCueTexts(a: string, b: string): string {
  return a + wordSeparator(a, b) + b;
}

/** Cue texts as one paragraph, each pair joined as a cue merge joins them ('我们今天讲这个问题', 'Hello there'). */
export function joinCueTextList(texts: readonly string[]): string {
  return texts.reduce((out, t, i) => (i === 0 ? t : joinCueTexts(out, t)), '');
}

export function mergeWithNext(cues: Cue[], id: string): Cue[] {
  if (!canMergeWithNext(cues, id)) return cues;
  const i = cues.findIndex((c) => c.id === id);
  const a = cues[i]!;
  const b = cues[i + 1]!;
  const merged: Cue = { id: a.id, startMs: a.startMs, endMs: b.endMs, text: joinCueTexts(a.text, b.text) };
  if (cueHasWordTiming(a) && cueHasWordTiming(b)) merged.words = [...a.words, ...b.words];
  if (merged.words && !cueHasWordTiming(merged)) delete merged.words;
  return [...cues.slice(0, i), merged, ...cues.slice(i + 2)];
}

/** Split a cue at a word boundary; time is divided proportionally to characters. */
export function splitCue(cues: Cue[], id: string, atWord: number): Cue[] {
  const i = cues.findIndex((c) => c.id === id);
  if (i < 0) return cues;
  const c = cues[i]!;
  const words = c.text.split(' ');
  if (atWord <= 0 || atWord >= words.length) return cues;
  const left = words.slice(0, atWord).join(' ');
  const right = words.slice(atWord).join(' ');
  const timed = cueHasWordTiming(c);
  // With measured word timing, split exactly where the right-hand word starts, when that is inside the
  // cue (a nudged edge can leave it outside or right at an edge); otherwise time is divided by characters.
  const wordStart = timed ? c.words[atWord]!.startMs : NaN;
  // Both halves keep at least MIN_CUE_MS, as a nudge does.
  const splitMs = wordStart >= c.startMs + MIN_CUE_MS && wordStart <= c.endMs - MIN_CUE_MS
    ? wordStart
    : Math.round(c.startMs + ((c.endMs - c.startMs) * left.length) / (left.length + right.length));
  const usedIds = new Set(cues.map((x) => x.id));
  let n = cues.length + 1;
  while (usedIds.has(`c${n}`)) n++;
  const { words: _w, ...base } = c;
  const leftCue: Cue = { ...base, endMs: splitMs, text: left };
  const rightCue: Cue = { id: `c${n}`, startMs: splitMs, endMs: c.endMs, text: right };
  if (timed) {
    leftCue.words = c.words.slice(0, atWord);
    rightCue.words = c.words.slice(atWord);
  }
  return [...cues.slice(0, i), leftCue, rightCue, ...cues.slice(i + 1)];
}

function freshCueId(cues: Cue[]): string {
  const used = new Set(cues.map((x) => x.id));
  let n = cues.length + 1;
  while (used.has(`c${n}`)) n++;
  return `c${n}`;
}

/**
 * Split a cue where the cursor is (`offset` is a UTF-16 index into the text, as a text field's
 * selection reports it; logical order, so right-to-left text needs nothing special). Between words,
 * measured word timing is kept (see splitCue); inside a word, time is divided by characters and word
 * timing is dropped. A cursor inside a grapheme (between a letter and its marks, before an emoji's
 * skin-tone modifier, inside a ZWJ sequence or a flag; see isGraphemeBoundary) moves past it, so
 * nothing is cut apart. Returns the same array when either side would be empty. Both parts stay within the two-line cap.
 */
export function splitCueAt(cues: Cue[], id: string, offset: number): Cue[] {
  const i = cues.findIndex((c) => c.id === id);
  if (i < 0) return cues;
  const c = cues[i]!;
  const text = c.text;
  let at = Math.max(0, Math.min(text.length, Math.round(offset)));
  if (at > 0 && at < text.length) {
    // A cursor inside a grapheme (or a surrogate pair) moves past it, as line wrapping never cuts one.
    const cps = Array.from(text);
    let i = 0;
    let units = 0;
    while (units < at) units += cps[i++]!.length;
    while (!isGraphemeBoundary(cps, i)) units += cps[i++]!.length;
    at = units;
  }
  const left = text.slice(0, at).trim();
  const right = text.slice(at).trim();
  if (!left || !right) return cues;
  const atSpace = /\s/.test(text[at - 1] ?? '') || /\s/.test(text[at] ?? '');
  let out: Cue[];
  let ids: string[];
  if (atSpace && text === text.replace(/\s+/g, ' ').trim()) {
    out = splitCue(cues, id, left.split(' ').length);
    ids = [id, out[i + 1]!.id];
  } else {
    const span = c.endMs - c.startMs;
    const splitMs = Math.min(c.endMs - 1, Math.max(c.startMs + 1, Math.round(c.startMs + (span * left.length) / (left.length + right.length))));
    const { words: _w, ...base } = c;
    const rightId = freshCueId(cues);
    out = [...cues.slice(0, i), { ...base, endMs: splitMs, text: left }, { id: rightId, startMs: splitMs, endMs: c.endMs, text: right }, ...cues.slice(i + 1)];
    ids = [id, rightId];
  }
  return capCueLines(out, new Set(ids));
}

/**
 * Split at the cursor when it is inside the text; otherwise (no cursor, or at an end) at the middle word.
 * A cue with a single word in a script written without spaces (Chinese, Japanese, Thai) splits at the
 * middle character instead; splitCueAt moves that offset past any grapheme it lands in, so a cue of a
 * single grapheme stays as it is. A single word in a spaced script is never cut in the middle.
 */
export function splitCueAtCursor(cues: Cue[], id: string, cursor: number | undefined): Cue[] {
  if (cursor !== undefined) {
    const out = splitCueAt(cues, id, cursor);
    if (out !== cues) return out;
  }
  const c = cues.find((x) => x.id === id);
  if (!c) return cues;
  const trimmed = c.text.trim();
  const words = trimmed.split(/\s+/);
  if (words.length < 2) {
    if (!NO_SPACE_CHAR.test(trimmed)) return cues;
    const leading = c.text.length - c.text.trimStart().length;
    return splitCueAt(cues, id, leading + Math.floor(trimmed.length / 2));
  }
  const leading = c.text.length - c.text.trimStart().length;
  const middle = leading + words.slice(0, Math.ceil(words.length / 2)).join(' ').length;
  // The middle offset lands on a space only for single-spaced text; otherwise split by words.
  return c.text[middle] === ' ' ? splitCueAt(cues, id, middle) : splitCue(cues, id, Math.ceil(words.length / 2));
}

// ---------- Per-cue timing, total shift ----------

/** Step of the per-cue and shift-all timing buttons. */
export const NUDGE_STEP_MS = 100;
/** No cue (or neighbour) is nudged shorter than this. */
export const MIN_CUE_MS = 100;
export type CueEdge = 'start' | 'end';

/** Word timing is kept as measured (see wordsInSpan), so a nudge back restores it. */
function withSpan(c: Cue, s: number, e: number): Cue {
  return { ...c, startMs: s, endMs: e };
}

/**
 * The cues at index i-1..i+1 after a nudge, or null when the nudge changes nothing. `maxMs` (the take's
 * length, when known) caps the last cue's end.
 */
function nudgeAt(cues: Cue[], i: number, edge: CueEdge, deltaMs: number, maxMs?: number): { prev?: Cue; cue: Cue; next?: Cue } | null {
  const c = cues[i];
  if (!c || !deltaMs) return null;
  const prev = cues[i - 1];
  const next = cues[i + 1];
  if (edge === 'start') {
    // Earlier: down to 0, or until the previous cue keeps MIN_CUE_MS (its end is pulled back).
    const lo = Math.min(c.startMs, prev ? prev.startMs + MIN_CUE_MS : 0);
    const hi = Math.max(c.startMs, c.endMs - MIN_CUE_MS);
    const s = clamp(Math.round(c.startMs + deltaMs), lo, hi);
    if (s === c.startMs) return null;
    return { cue: withSpan(c, s, c.endMs), ...(prev && prev.endMs > s ? { prev: withSpan(prev, prev.startMs, Math.max(s, prev.startMs)) } : {}) };
  }
  // Later: until the next cue keeps MIN_CUE_MS (its start is pushed on); the last cue up to the end of
  // the take when it is known. A cue already past either limit is never pulled in by a nudge later.
  const lo = Math.min(c.endMs, c.startMs + MIN_CUE_MS);
  const hi = Math.max(c.endMs, next ? next.endMs - MIN_CUE_MS : (maxMs ?? Number.POSITIVE_INFINITY));
  const e = clamp(Math.round(c.endMs + deltaMs), lo, hi);
  if (e === c.endMs) return null;
  return { cue: withSpan(c, c.startMs, e), ...(next && next.startMs < e ? { next: withSpan(next, Math.min(e, next.endMs), next.endMs) } : {}) };
}

/**
 * Move one edge of one cue by `deltaMs`. A neighbour that would overlap is trimmed, never below
 * MIN_CUE_MS; nothing starts before 0, and with `maxMs` (the take's length) the last cue does not end
 * after it. Word timing is kept as measured and clamped where it is used. Returns the same array when the edge cannot move.
 */
export function nudgeCue(cues: Cue[], id: string, edge: CueEdge, deltaMs: number, maxMs?: number): Cue[] {
  const i = cues.findIndex((c) => c.id === id);
  const r = i < 0 ? null : nudgeAt(cues, i, edge, deltaMs, maxMs);
  if (!r) return cues;
  const out = [...cues];
  out[i] = r.cue;
  if (r.prev) out[i - 1] = r.prev;
  if (r.next) out[i + 1] = r.next;
  return out;
}

/** Whether the cue at `index` can be nudged (O(1), for enabling buttons in a long list). */
export function canNudgeCue(cues: Cue[], index: number, edge: CueEdge, deltaMs: number, maxMs?: number): boolean {
  return nudgeAt(cues, index, edge, deltaMs, maxMs) !== null;
}

/**
 * The shift shiftAll really applies: an earlier shift stops when the first cue reaches 0; with `maxMs`
 * (the take's length, when known) a later shift stops when the last cue ends at it. Cues already past
 * the end are never pulled in by a later shift.
 */
export function clampShift(cues: Cue[], deltaMs: number, maxMs?: number): number {
  if (cues.length === 0) return 0;
  if (deltaMs > 0) {
    if (maxMs === undefined || !(maxMs > 0)) return deltaMs;
    let lastEnd = 0;
    for (const c of cues) lastEnd = Math.max(lastEnd, c.endMs);
    return Math.min(deltaMs, Math.max(0, maxMs - lastEnd));
  }
  return Math.max(deltaMs, -Math.min(...cues.map((c) => c.startMs)));
}

/**
 * A cue time with tenths, e.g. "0:01.2" in English and "0:01,2" in German (Latin digits, like
 * formatClock). The decimal mark is the UI language's, as in the shift readout (formatDecimal).
 * Not for SRT/VTT files, whose formats are fixed.
 */
export function formatCueTime(ms: number): string {
  const tenths = Math.max(0, Math.floor(ms / 100));
  const s = Math.floor(tenths / 10);
  // "0.2" / "0,2" → ".2" / ",2": the language's mark followed by the tenths digit.
  const fraction = formatDecimal((tenths % 10) / 10, { min: 1, max: 1 }).slice(1);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}${fraction}`;
}

// ---------- Find and replace ----------

function literalPattern(find: string): RegExp {
  return new RegExp(find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu');
}

/** Matches of `find` (plain text, any case) in all cue texts. */
export function countMatches(cues: Cue[], find: string): number {
  if (!find) return 0;
  const re = literalPattern(find);
  return cues.reduce((n, c) => n + (c.text.match(re)?.length ?? 0), 0);
}

/**
 * Replace every match of `find` (plain text, any case) with `replacement` (inserted literally).
 * Changed cues lose their word timing and have their breaking spaces collapsed (no-break and
 * ideographic spaces are kept, as on save: 'prêts\u00A0?' must not wrap the '?' alone); a cue the replacement makes
 * longer than two lines is split (capCueLines) within its own span. Unchanged cues are kept as is.
 */
export function replaceInCues(cues: Cue[], find: string, replacement: string): { cues: Cue[]; count: number } {
  if (!find) return { cues, count: 0 };
  const re = literalPattern(find);
  let count = 0;
  const changed = new Set<string>();
  const out = cues.map((c) => {
    let hits = 0;
    const text = c.text.replace(re, () => {
      hits++;
      return replacement;
    });
    if (hits === 0) return c;
    count += hits;
    changed.add(c.id);
    const { words: _w, ...rest } = c;
    return { ...rest, text: text.replace(SAVED_SPACE_RUN, ' ').trim() };
  });
  if (count === 0) return { cues, count: 0 };
  return { cues: capCueLines(out, changed), count };
}

// ---------- Undo ----------

/** What one undo step restores: the cues and the shift-all total shown next to the buttons. */
export interface CaptionEdit {
  cues: Cue[];
  shiftMs: number;
}

export interface CaptionHistory {
  present: CaptionEdit;
  past: CaptionEdit[];
  /** Key of the last edit: a run of edits with the same key (typing one caption) is one step. */
  lastKey?: string;
}

const MAX_UNDO = 100;

export function applyCaptionEdit(h: CaptionHistory, next: CaptionEdit, key?: string): CaptionHistory {
  if (next.cues === h.present.cues && next.shiftMs === h.present.shiftMs) return h;
  const fold = key !== undefined && key === h.lastKey && h.past.length > 0;
  return { present: next, past: fold ? h.past : [...h.past, h.present].slice(-MAX_UNDO), ...(key !== undefined ? { lastKey: key } : {}) };
}

/**
 * Whether two cue lists hold the same captions as saved: same timing, text (ignoring the leading or
 * trailing spaces that typing leaves and saving trims) and word timing. Ids are ignored. Used to ask
 * before leaving only when there is something to save.
 */
export function sameCues(a: Cue[], b: Cue[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  return a.every((x, i) => {
    const y = b[i]!;
    if (x.startMs !== y.startMs || x.endMs !== y.endMs || x.text.trim() !== y.text.trim()) return false;
    if (!x.words || !y.words) return !x.words && !y.words;
    return (
      x.words.length === y.words.length &&
      x.words.every((w, j) => {
        const v = y.words![j]!;
        return w.text === v.text && w.startMs === v.startMs && w.endMs === v.endMs;
      })
    );
  });
}

export function undoCaptionEdit(h: CaptionHistory): CaptionHistory {
  const prev = h.past[h.past.length - 1];
  if (!prev) return h;
  return { present: prev, past: h.past.slice(0, -1) };
}

export function cueAt(cues: Cue[], timeMs: number): Cue | undefined {
  return cues.find((c) => timeMs >= c.startMs && timeMs < c.endMs);
}

// ---------- SRT ----------

export function formatSrtTime(ms: number): string {
  const total = Math.max(0, Math.round(ms));
  const h = Math.floor(total / 3_600_000);
  const m = Math.floor((total % 3_600_000) / 60_000);
  const s = Math.floor((total % 60_000) / 1000);
  const msPart = total % 1000;
  const pad = (v: number, l = 2) => String(v).padStart(l, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(msPart, 3)}`;
}

/** A right-to-left line whose first strong letter is Latin gets an RLM, or players lay it out LTR. */
function srtLine(text: string): string {
  return textNeedsRlm(text) ? RLM + text : text;
}

export function toSrt(cues: Cue[]): string {
  return (
    // Cues saved before the line cap existed are split here, so no block is longer than two lines.
    capCueLines(cues)
      .filter((c) => c.text.trim().length > 0)
      .map((c, i) => `${i + 1}\n${formatSrtTime(c.startMs)} --> ${formatSrtTime(c.endMs)}\n${srtLine(c.text.trim())}\n`)
      .join('\n')
  );
}

const SRT_TIME = /(\d{2}):(\d{2}):(\d{2})[,.](\d{3})/;

function parseSrtTime(s: string): number {
  const m = SRT_TIME.exec(s);
  if (!m) throw new Error(`Invalid SRT timestamp: ${s}`);
  return Number(m[1]) * 3_600_000 + Number(m[2]) * 60_000 + Number(m[3]) * 1000 + Number(m[4]);
}

export function parseSrt(srt: string): Cue[] {
  const blocks = srt.replace(/\r/g, '').trim().split(/\n{2,}/);
  const cues: Cue[] = [];
  for (const block of blocks) {
    const lines = block.split('\n');
    const timeLineIdx = lines.findIndex((l) => l.includes('-->'));
    if (timeLineIdx < 0) continue;
    const [a, b] = lines[timeLineIdx]!.split('-->');
    cues.push({
      id: `c${cues.length + 1}`,
      startMs: parseSrtTime(a!.trim()),
      endMs: parseSrtTime(b!.trim()),
      text: lines.slice(timeLineIdx + 1).join(' ').trim(),
    });
  }
  return cues;
}

/** Quality signal shown to the user instead of silently presenting bad captions. */
export interface TranscriptQuality {
  wordCount: number;
  lowConfidenceRatio: number;
  hasSpeech: boolean;
}

export function assessTranscript(words: TimedWord[]): TranscriptQuality {
  const known = words.filter((w) => w.confidence >= 0);
  const low = known.filter((w) => w.confidence < 0.5).length;
  return {
    wordCount: words.length,
    lowConfidenceRatio: known.length ? low / known.length : 0,
    hasSpeech: words.length > 0,
  };
}

/**
 * Fallback when the engine returns a transcript without segment timing:
 * spread words evenly over the speech span. Marked as estimated.
 */
export function estimateWordsFromTranscript(transcript: string, startMs: number, endMs: number): TimedWord[] {
  const parts = transcript.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0 || endMs <= startMs) return [];
  return segmentsToWords([{ text: parts.join(' '), startMs, endMs, confidence: -1, estimated: true }]).map((w) => ({ ...w, confidence: -1, estimated: true }));
}
