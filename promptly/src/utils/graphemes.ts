/**
 * Grapheme (user-perceived character) boundaries for cutting text: caption line wrapping, the caption
 * editor's split at the cursor and shortened script titles share these rules so nothing is cut apart.
 */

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
 * set of the Unicode grapheme rules (UAX #29) for what scripts and captions contain. Nothing is cut
 * before an extending code point (GRAPHEME_EXTEND), on either side of a ZWJ (emoji sequences such as
 * 👩‍💻), or between the two regional indicators of a flag (they pair up from the start of a run: 🇯🇵|🇺🇸).
 * A pure helper rather than Intl.Segmenter, which Hermes does not reliably provide, so the same rules
 * apply on every platform.
 */
export function isGraphemeBoundary(cps: readonly string[], at: number): boolean {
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
export function boundaryAtOrBefore(cps: readonly string[], at: number): number {
  let i = Math.min(at, cps.length);
  while (i > 0 && !isGraphemeBoundary(cps, i)) i--;
  return i;
}
