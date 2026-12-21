/**
 * Character ranges of scripts written without spaces between words, as regex source fragments
 * (combine them with the `u` flag). One place for every rule that needs them: Voice Follow
 * tokenizing, word counts for timing, and reading marks (`*emphasis*` next to a letter). Pure and
 * import-free, so any module can use it without an import cycle.
 *
 * The string fragments use explicit ranges rather than \p{Script=…}, which not every JS engine supports.
 */

/** One Han or kana character (Chinese, Japanese). */
export const CJK_CHAR = '[\\u3040-\\u30FF\\u3400-\\u4DBF\\u4E00-\\u9FFF\\uF900-\\uFAFF]';

/** One Thai, Lao, Burmese or Khmer letter (their marks and digits are not letters). */
export const SOUTHEAST_ASIAN_LETTER = '(?=\\p{L})[\\u0E00-\\u0EFF\\u1000-\\u109F\\u1780-\\u17FF]';

/** One letter of any unspaced script above. */
export const UNSPACED_LETTER = `(?:${CJK_CHAR}|${SOUTHEAST_ASIAN_LETTER})`;

/**
 * One character of a script written without spaces between words (Chinese, Japanese, Thai, Lao, Khmer,
 * Burmese), or the CJK punctuation and full-width forms used with them. Shared by caption cue text
 * (joining recognized words) and caption file import (joining cue lines).
 */
export const NO_SPACE_CHAR =
  /[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Thai}\p{scx=Lao}\p{scx=Khmer}\p{scx=Myanmar}\u3000-\u303F\uFF01-\uFF65]/u;

/** The separator between two pieces of text: none when both sides are no-space script characters. */
export function wordSeparator(before: string, after: string): string {
  const last = Array.from(before.slice(-2)).pop();
  const first = after.codePointAt(0);
  return last !== undefined && first !== undefined && NO_SPACE_CHAR.test(last) && NO_SPACE_CHAR.test(String.fromCodePoint(first)) ? '' : ' ';
}
