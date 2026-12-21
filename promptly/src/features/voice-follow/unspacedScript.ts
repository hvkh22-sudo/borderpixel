/**
 * Character ranges of scripts written without spaces between words, as regex source fragments
 * (combine them with the `u` flag). One place for every rule that needs them: Voice Follow
 * tokenizing, word counts for timing, and reading marks (`*emphasis*` next to a letter). Pure and
 * import-free, so any module can use it without an import cycle.
 *
 * Explicit ranges rather than \p{Script=…}, which not every JS engine supports.
 */

/** One Han or kana character (Chinese, Japanese). */
export const CJK_CHAR = '[\\u3040-\\u30FF\\u3400-\\u4DBF\\u4E00-\\u9FFF\\uF900-\\uFAFF]';

/** One Thai, Lao, Burmese or Khmer letter (their marks and digits are not letters). */
export const SOUTHEAST_ASIAN_LETTER = '(?=\\p{L})[\\u0E00-\\u0EFF\\u1000-\\u109F\\u1780-\\u17FF]';

/** One letter of any unspaced script above. */
export const UNSPACED_LETTER = `(?:${CJK_CHAR}|${SOUTHEAST_ASIAN_LETTER})`;
