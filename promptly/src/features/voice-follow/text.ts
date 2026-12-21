/**
 * Text normalization and tokenization shared by Voice Follow alignment and
 * script-aware caption correction.
 *
 * Normalization is deliberately conservative: lowercase, strip diacritics and
 * punctuation, keep letters/digits from any script (Latin, Hebrew, Cyrillic…).
 */

import { boundedMemo } from '../scripts/boundedMemo';
import { countPauses } from '../teleprompter/marks';
import { CJK_CHAR, SOUTHEAST_ASIAN_LETTER, UNSPACED_LETTER } from './unspacedScript';

export interface Token {
  /** Normalized form used for matching. */
  norm: string;
  /** Index of the token within its token list. */
  index: number;
  /** Start character offset (inclusive) in the source text. */
  start: number;
  /** End character offset (exclusive) in the source text. */
  end: number;
}

// Combining marks (Hebrew niqqud, decomposed accents) belong to the word they sit on. So do invisible
// joiners between two letters (soft hyphen, ZWNJ, ZWJ, word joiner, BOM); a zero-width space still
// separates words (Thai and Khmer use it as the word break). Between two letters an apostrophe or one
// of the characters typed for it (´ ` ‘ ʼ ‛), a hyphen or a Hebrew geresh/gershayim joins a word;
// between two digits a comma or period (Western or Arabic) joins a number.
const WORD_RE =
  /[\p{L}\p{N}](?:[\p{L}\p{M}\p{N}]|[\u00AD\u200C\u200D\u2060\uFEFF](?=[\p{L}\p{M}\p{N}]))*(?:(?:['’\u00B4\u0060\u2018\u02BC\u201B\-׳״]|[,.\u066B\u066C](?=\p{N}))[\p{L}\p{N}](?:[\p{L}\p{M}\p{N}]|[\u00AD\u200C\u200D\u2060\uFEFF](?=[\p{L}\p{M}\p{N}]))*)*/gu;
/** Apostrophes, their look-alikes, Hebrew geresh/gershayim and quotes: never part of a word's spelling. */
const APOSTROPHES_RE = /['’\u00B4\u0060\u2018\u02BC\u201B׳״"]/g;
/** Arabic-Indic (U+0660-0669) and Persian (U+06F0-06F9) digits and the Arabic decimal and thousands separators. */
const EASTERN_DIGITS_RE = /[\u0660-\u0669\u066B\u066C\u06F0-\u06F9]/g;
const COMBINING_MARKS_RE = /\p{M}/gu;
/** Arabic tatweel (a stretching letter, \p{Lm}) and invisible format characters: never part of a word's spelling. */
const INVISIBLE_RE = /[\u0640\u00AD\u200B-\u200D\u2060\uFEFF]/g;

/** Number words → digits so "fifteen" and "15", "twenty-five" and "25" match. */
const UNITS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const SCALES: Record<string, string> = { hundred: '100', thousand: '1000', million: '1000000' };

// Hebrew number words (after niqqud and geresh are stripped), both genders and both spellings.
// "שני"/"שנים" (also "second", "years") count only inside a compound such as "שנים עשר".
const HE_UNITS: Record<string, number> = {
  אחד: 1, אחת: 1, שתיים: 2, שתים: 2, שניים: 2, שתי: 2, שלוש: 3, שלושה: 3, שלש: 3, שלשה: 3, ארבע: 4, ארבעה: 4,
  חמש: 5, חמישה: 5, חמשה: 5, שש: 6, שישה: 6, ששה: 6, שבע: 7, שבעה: 7, שמונה: 8, תשע: 9, תשעה: 9,
};
const HE_COMPOUND_UNITS: Record<string, number> = { ...HE_UNITS, שני: 2, שנים: 2 };
const HE_TEN: Record<string, number> = { עשר: 10, עשרה: 10 };
const HE_TENS: Record<string, number> = {
  עשרים: 20, שלושים: 30, שלשים: 30, ארבעים: 40, חמישים: 50, חמשים: 50, שישים: 60, ששים: 60, שבעים: 70, שמונים: 80, תשעים: 90,
};
const HE_SCALES: Record<string, string> = { מאה: '100', אלף: '1000', מיליון: '1000000' };

function numberWord(w: string): string | undefined {
  if (w in UNITS) return String(UNITS[w]);
  if (w in HE_UNITS) return String(HE_UNITS[w]);
  if (w in HE_TEN) return '10';
  if (w in HE_TENS) return String(HE_TENS[w]);
  if (w in HE_SCALES) return HE_SCALES[w];
  if (w in TENS) return String(TENS[w]);
  if (w in SCALES) return SCALES[w];
  // "twentyfive" (hyphen already removed) → 25
  for (const [t, v] of Object.entries(TENS)) {
    if (w.startsWith(t)) {
      const u = UNITS[w.slice(t.length)];
      if (u !== undefined && u > 0 && u < 10) return String(v + u);
    }
  }
  return undefined;
}

function easternDigit(c: string): string {
  const code = c.charCodeAt(0);
  if (code === 0x066b) return '.';
  if (code === 0x066c) return ',';
  return String(code >= 0x06f0 ? code - 0x06f0 : code - 0x0660);
}

export function normalizeWord(word: string): string {
  const base = bareWord(word);
  // Digit groups: "1,000" and "1000" are the same number.
  if (/^\p{N}[\p{N},.]*$/u.test(base)) return base.replace(/,/g, '');
  return numberWord(base) ?? base;
}

/** Word stripped the way normalizeWord does, without turning number words into digits. */
function bareWord(word: string): string {
  return (
    word
      // Before NFKD, which turns ´ into a space and a combining accent.
      .replace(APOSTROPHES_RE, '')
      .normalize('NFKD')
      .replace(COMBINING_MARKS_RE, '')
      .replace(INVISIBLE_RE, '')
      .toLowerCase()
      // Again after NFKD, which turns full-width apostrophes and quotes into ASCII ones.
      .replace(APOSTROPHES_RE, '')
      .replace(/-/g, '')
      .replace(EASTERN_DIGITS_RE, easternDigit)
  );
}

/**
 * Value of a two-word number ("twenty five", "עשרים וחמש", "חמש עשרה", "שנים עשר"), else undefined.
 * Written as one token, so it matches "25" in the script or in the transcript.
 */
function compoundNumber(first: string, second: string): number | undefined {
  const a = bareWord(first);
  const b = bareWord(second);
  if (a in TENS && b in UNITS && UNITS[b]! > 0 && UNITS[b]! < 10) return TENS[a]! + UNITS[b]!;
  if (a in HE_TENS && b.startsWith('ו') && b.slice(1) in HE_COMPOUND_UNITS) return HE_TENS[a]! + HE_COMPOUND_UNITS[b.slice(1)]!;
  if (a in HE_COMPOUND_UNITS && b in HE_TEN) return 10 + HE_COMPOUND_UNITS[a]!;
  return undefined;
}

export interface TokenizeOptions {
  /** Merge two-word numbers into one token (default true). Word counts for timing turn it off. */
  mergeNumbers?: boolean;
}

// Scripts written without spaces between words: a word match there is a whole phrase or sentence,
// which a recognizer's transcript would never reproduce as one token. Matching splits it into one
// token per Han or kana character, and one per Thai, Lao, Khmer or Burmese letter together with its
// marks (and a subscript consonant after a Khmer coeng or Burmese virama). The ranges (shared with
// CJK_CHAR_RE and SOUTHEAST_ASIAN_LETTER_RE for timing, and with reading marks) are in unspacedScript.ts.
const UNSPACED_RE = new RegExp(UNSPACED_LETTER, 'u');
const UNSPACED_UNIT_RE = new RegExp(`${UNSPACED_LETTER}(?:[\\u17D2\\u1039]\\p{L}|\\p{M}|[\\u00AD\\u200C\\u200D\\u2060\\uFEFF](?=\\p{M}))*`, 'gu');

/** One word match, with a run of an unspaced script split into one piece per character. */
function* matchPieces(raw: string, start: number): Generator<{ raw: string; start: number }> {
  if (!UNSPACED_RE.test(raw)) {
    yield { raw, start };
    return;
  }
  let at = 0;
  // Text between two units (Latin letters, digits) is matched as words of its own.
  const between = function* (to: number) {
    const gap = raw.slice(at, to);
    for (const m of gap.matchAll(WORD_RE)) yield { raw: m[0], start: start + at + (m.index ?? 0) };
  };
  for (const unit of raw.matchAll(UNSPACED_UNIT_RE)) {
    const unitStart = unit.index ?? 0;
    yield* between(unitStart);
    yield { raw: unit[0], start: start + unitStart };
    at = unitStart + unit[0].length;
  }
  yield* between(raw.length);
}

/** Word matches of the text, with runs of an unspaced script split into one piece per character. */
function* wordPieces(text: string): Generator<{ raw: string; start: number }> {
  for (const match of text.matchAll(WORD_RE)) yield* matchPieces(match[0], match.index ?? 0);
}

export function tokenize(text: string, { mergeNumbers = true }: TokenizeOptions = {}): Token[] {
  const tokens: Token[] = [];
  let pending: { raw: string; start: number } | null = null;
  for (const { raw, start } of wordPieces(text)) {
    if (mergeNumbers && pending && /^\s+$/u.test(text.slice(pending.start + pending.raw.length, start))) {
      const value = compoundNumber(pending.raw, raw);
      if (value !== undefined) {
        // Replace the first word's token with one token spanning both words.
        tokens[tokens.length - 1] = { norm: String(value), index: tokens.length - 1, start: pending.start, end: start + raw.length };
        pending = null;
        continue;
      }
    }
    const norm = normalizeWord(raw);
    if (!norm) {
      pending = null;
      continue;
    }
    tokens.push({ norm, index: tokens.length, start, end: start + raw.length });
    pending = { raw, start };
  }
  return tokens;
}

/**
 * A one-line `[…]` span: an unfilled template blank (`[the reason]`) or a shot-list note. Captions
 * blank these too (see correctWithScript), so both features agree on what a bracketed note is.
 */
const BRACKET_SPAN = String.raw`\[[^[\]\n]{1,118}\]`;
/** Matches every bracketed span of a text (global: use with replace or matchAll). */
export const BRACKET_SPAN_RE = new RegExp(BRACKET_SPAN, 'g');

/**
 * Text a speaker usually does not read out: a one-line `(…)` or `[…]` span (a stage direction such
 * as `(smile)`, a shot-list line such as `[SHOT 2: cut to the screen]`, an unfilled template blank),
 * a bare link or an email address. Parentheses in prose are often read ("the app (which is free)
 * works"), so these words are not removed: Voice Follow still matches them when they are said, but
 * stepping over them costs nothing.
 */
const UNSPOKEN_SPAN_RE = new RegExp(
  String.raw`\([^()\n]{1,118}\)|${BRACKET_SPAN}|(?:https?:\/\/|www\.)[^\s()<>[\]]+|(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+`,
  'giu',
);

/** For each token of tokenize(text): 1 if it lies in text a speaker usually skips (see UNSPOKEN_SPAN_RE). */
export function unspokenTokenMask(text: string, tokens: readonly Token[]): Uint8Array {
  const mask = new Uint8Array(tokens.length);
  let t = 0;
  for (const m of text.matchAll(UNSPOKEN_SPAN_RE)) {
    const start = m.index;
    const end = start + m[0].length;
    while (t < tokens.length && tokens[t]!.start < start) t++;
    for (; t < tokens.length && tokens[t]!.end <= end; t++) mask[t] = 1;
  }
  return mask;
}

/** Levenshtein distance with an early-exit bound. */
export function editDistance(a: string, b: string, max = Infinity): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = new Array<number>(b.length + 1);
  let curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    let rowMin = curr[0];
    for (let j = 1; j <= b.length; j++) {
      const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
      const v = Math.min(prev[j]! + 1, curr[j - 1]! + 1, prev[j - 1]! + cost);
      curr[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    [prev, curr] = [curr, prev];
  }
  return prev[b.length]!;
}

/**
 * Similarity in [0, 1] between two normalized words. Tolerates the kind of
 * near-misses speech recognizers produce ("color"/"colour", "gonna"/"gona").
 */
export function wordSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  const longest = Math.max(a.length, b.length);
  if (longest === 0) return 1;
  // Very short words must match exactly; fuzzy matching them causes false hits.
  if (longest <= 3) return 0;
  const maxEdits = longest <= 5 ? 1 : 2;
  const d = editDistance(a, b, maxEdits);
  if (d > maxEdits) return 0;
  return 1 - d / longest;
}

/** Words per minute used for duration estimates when the user has no history. */
export const DEFAULT_SPEAKING_WPM = 150;

// Scripts written without spaces between words: a token there is a whole phrase or sentence.
// Han/kana are counted per character (about 250 characters a minute ≈ 150 words a minute);
// Thai, Lao, Khmer and Burmese letters per average word length (marks are not letters).
// The ranges live in unspacedScript.ts.
const CJK_CHAR_RE = new RegExp(CJK_CHAR, 'gu');
const SOUTHEAST_ASIAN_LETTER_RE = new RegExp(SOUTHEAST_ASIAN_LETTER, 'gu');
// Word equivalents are summed in 35ths (0.6 = 21/35, 1/3.5 = 10/35) so a total is an exact integer
// whatever order or grouping the tokens are added in (countWordsFrom adds precomputed suffix sums).
const UNITS_PER_WORD = 35;
const CJK_UNITS_PER_CHAR = 21; // 0.6 words a character
const SOUTHEAST_ASIAN_UNITS_PER_LETTER = 10; // 3.5 letters a word

/** One token's word equivalents, in 35ths of a word. */
function tokenWordUnits(raw: string): number {
  const cjk = raw.match(CJK_CHAR_RE)?.length ?? 0;
  const sea = raw.match(SOUTHEAST_ASIAN_LETTER_RE)?.length ?? 0;
  if (cjk === 0 && sea === 0) return UNITS_PER_WORD;
  const rest = [...raw.replace(CJK_CHAR_RE, '').replace(SOUTHEAST_ASIAN_LETTER_RE, '')].filter((c) => /[\p{L}\p{N}]/u.test(c)).length;
  return Math.max(UNITS_PER_WORD, cjk * CJK_UNITS_PER_CHAR + sea * SOUTHEAST_ASIAN_UNITS_PER_LETTER + (rest > 0 ? UNITS_PER_WORD : 0));
}

// Counted over whole word matches, not tokenize's pieces: a run of Han or Thai is weighed as a whole
// (a lone character there is less than a word).
function wordUnits(text: string): number {
  let units = 0;
  for (const match of text.matchAll(WORD_RE)) if (normalizeWord(match[0])) units += tokenWordUnits(match[0]);
  return units;
}

/**
 * Word count used for timing (Timed scroll speed, duration estimates, learned speaking rate).
 * Space-separated scripts count tokens; unspaced scripts count word equivalents.
 */
export function countWords(text: string): number {
  return Math.round(wordUnits(text) / UNITS_PER_WORD);
}

/**
 * Word units of one matchPieces piece before countWords' whole-match rules (the one-word minimum, a
 * Latin part counted once): a Han/kana unit 0.6 words, a Thai-family unit 1/3.5 per letter, else one.
 */
function pieceWordUnits(raw: string): number {
  if (!UNSPACED_RE.test(raw)) return UNITS_PER_WORD;
  const cjk = raw.match(CJK_CHAR_RE)?.length ?? 0;
  const sea = raw.match(SOUTHEAST_ASIAN_LETTER_RE)?.length ?? 0;
  return cjk * CJK_UNITS_PER_CHAR + sea * SOUTHEAST_ASIAN_UNITS_PER_LETTER;
}

/**
 * Words (countWords units) up to and including each token of tokenize(text): entry i is how many
 * words a Voice Follow cursor at token i has read. Spaced scripts give 1, 2, 3…; in unspaced scripts a
 * token is one character or letter, so a cursor delta is not a word count there. Each word match's
 * countWords weight is spread over its pieces in proportion to their own weight, so the last entry is
 * the unrounded countWords(text).
 */
export function cumulativeTokenWords(text: string): number[] {
  const pieceEnds: number[] = [];
  const pieceUnits: number[] = [];
  for (const match of text.matchAll(WORD_RE)) {
    const raw = match[0];
    // tokenize drops a match that normalizes to nothing: it counts no words.
    const total = normalizeWord(raw) ? tokenWordUnits(raw) : 0;
    if (total === 0) continue;
    const pieces = [...matchPieces(raw, match.index ?? 0)];
    const weights = pieces.map((p) => pieceWordUnits(p.raw));
    const sum = weights.reduce((a, b) => a + b, 0);
    pieces.forEach((p, i) => {
      pieceEnds.push(p.start + p.raw.length);
      pieceUnits.push((total * weights[i]!) / sum);
    });
  }
  const tokens = tokenize(text);
  const cumulative: number[] = [];
  let units = 0;
  let next = 0;
  for (const token of tokens) {
    // A merged number token spans two matches; a dropped piece's words go to the next token.
    while (next < pieceEnds.length && pieceEnds[next]! <= token.end) units += pieceUnits[next++]!;
    cumulative.push(units / UNITS_PER_WORD);
  }
  if (cumulative.length > 0) {
    while (next < pieceEnds.length) units += pieceUnits[next++]!;
    cumulative[cumulative.length - 1] = units / UNITS_PER_WORD;
  }
  return cumulative;
}

/** Words read by a cursor at token `cursor` (none before the first token), from cumulativeTokenWords. */
export function wordsThroughToken(cumulative: readonly number[], cursor: number): number {
  if (cursor < 0 || cumulative.length === 0) return 0;
  return cumulative[Math.min(cursor, cumulative.length - 1)]!;
}

/** Precomputed word counts for every suffix of one text (see countWordsFrom). */
export interface WordIndex {
  readonly text: string;
  /** Start and end offsets of every word match, including matches that normalize to nothing. */
  readonly starts: readonly number[];
  readonly ends: readonly number[];
  /** suffixUnits[i]: word units of matches i..end; one extra 0 at the end. */
  readonly suffixUnits: readonly number[];
}

/** One pass over the text; afterwards countWordsFrom answers in O(log n). */
export function buildWordIndex(text: string): WordIndex {
  const starts: number[] = [];
  const ends: number[] = [];
  const units: number[] = [];
  for (const match of text.matchAll(WORD_RE)) {
    const raw = match[0];
    const start = match.index ?? 0;
    starts.push(start);
    ends.push(start + raw.length);
    // tokenize drops a match that normalizes to nothing (a lone tatweel): it counts no words.
    units.push(normalizeWord(raw) ? tokenWordUnits(raw) : 0);
  }
  const suffixUnits = new Array<number>(units.length + 1);
  suffixUnits[units.length] = 0;
  for (let i = units.length - 1; i >= 0; i--) suffixUnits[i] = suffixUnits[i + 1]! + units[i]!;
  return { text, starts, ends, suffixUnits };
}

/** countWords(index.text.slice(offset)) without re-reading the text (offset clamped to the text). */
export function countWordsFrom(index: WordIndex, offset: number): number {
  const { text, starts, ends, suffixUnits } = index;
  const from = Math.max(0, Math.min(text.length, Number.isFinite(offset) ? offset : 0));
  // First match starting at or after `from`.
  let lo = 0;
  let hi = starts.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (starts[mid]! < from) lo = mid + 1;
    else hi = mid;
  }
  let units = suffixUnits[lo]!;
  // An offset inside a word: the slice starts mid-word, so count that word's tail as countWords would.
  if (lo > 0 && ends[lo - 1]! > from) units += wordUnits(text.slice(from, ends[lo - 1]));
  return Math.round(units / UNITS_PER_WORD);
}

/** A `//` pause mark (teleprompter/marks.ts) is a beat of silence in duration estimates. */
export const PAUSE_MARK_SECONDS = 0.7;

/**
 * estimateSpeakingSeconds from an already known countWords and countPauses of the text, so a caller
 * that shows the word count too (the editor) does not read the whole text a second time.
 */
export function speakingSecondsFromWords(words: number, pauses: number, wpm = DEFAULT_SPEAKING_WPM): number {
  if (words === 0) return 0;
  return Math.max(1, Math.round((words / wpm) * 60 + pauses * PAUSE_MARK_SECONDS));
}

/** Distinct texts whose countWords and countPauses are kept (about a Library's worth of script bodies). */
export const SPEAKING_STATS_CACHE_SIZE = 200;

/**
 * countWords and countPauses of a text, remembered for the last SPEAKING_STATS_CACHE_SIZE texts, so the
 * Library and Home do not tokenize every unchanged body again each time they mount or a row scrolls in.
 */
export const speakingStatsFor: (text: string) => Readonly<{ words: number; pauses: number }> = boundedMemo(
  SPEAKING_STATS_CACHE_SIZE,
  (text) => Object.freeze({ words: countWords(text), pauses: countPauses(text) }),
);

/** Display estimate (editor, library, Home, Prepare). Pause marks add a beat each. */
export function estimateSpeakingSeconds(text: string, wpm = DEFAULT_SPEAKING_WPM): number {
  const { words, pauses } = speakingStatsFor(text);
  return speakingSecondsFromWords(words, pauses, wpm);
}
