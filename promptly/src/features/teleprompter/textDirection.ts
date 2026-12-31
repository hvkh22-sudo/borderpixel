/**
 * Script text direction. The prompter and the script editor follow the
 * SCRIPT's content, not the UI language: a Hebrew script reads right-to-left
 * in an English UI, and an English script reads left-to-right in a Hebrew UI.
 * Pure — no React Native imports — so it is unit-tested directly.
 */
export type TextDirection = 'rtl' | 'ltr';

/** Hebrew, Arabic, Syriac, Thaana, NKo, Samaritan, Mandaic, Arabic Extended + presentation forms. */
const STRONG_RTL = /[֐-ࣿיִ-﷿ﹰ-﻿]/u;
/** Any letter (or combining mark of a letter) that is not in an RTL block counts as strong LTR. */
const LETTER = /\p{L}/u;

/**
 * Direction of the first strong directional character (Unicode bidi rule
 * P2/P3, simplified). Digits, punctuation, emoji and whitespace are neutral.
 * Text with no strong character (e.g. empty) gets `fallback`.
 */
export function detectDirection(text: string, fallback: TextDirection = 'ltr'): TextDirection {
  for (const ch of text) {
    if (STRONG_RTL.test(ch)) {
      // Hebrew/Arabic blocks also hold neutral points (punctuation, digits, marks);
      // only letters decide direction.
      if (LETTER.test(ch)) return 'rtl';
      continue;
    }
    if (LETTER.test(ch)) return 'ltr';
  }
  return fallback;
}

/** Letters counted by majorityDirection: enough to tell the dominant script, bounded per keystroke in the editor. */
export const MAJORITY_SAMPLE_LETTERS = 2000;

/**
 * Direction by majority of strong letters, not the first one: a Hebrew caption cut so that it
 * starts with "iPhone", or a Hebrew script that opens with a Latin brand or title ("Camfident:
 * שלום לכולם ..."), is still right-to-left. The prompter and the script editor use this for the
 * script's base direction. Only the first MAJORITY_SAMPLE_LETTERS letters are counted. Digits,
 * punctuation, emoji and whitespace do not count. Ties and text with no letters fall back to
 * the first-strong rule.
 */
export function majorityDirection(text: string, fallback: TextDirection = 'ltr'): TextDirection {
  let rtl = 0;
  let ltr = 0;
  for (const ch of text) {
    if (!LETTER.test(ch)) continue;
    if (STRONG_RTL.test(ch)) rtl++;
    else ltr++;
    if (rtl + ltr >= MAJORITY_SAMPLE_LETTERS) break;
  }
  if (rtl === ltr) return detectDirection(text, fallback);
  return rtl > ltr ? 'rtl' : 'ltr';
}

/** U+200F RIGHT-TO-LEFT MARK: sets the base direction of plain text (SRT) whose first word is Latin. */
export const RLM = '\u200F';

/**
 * A line of a right-to-left script whose first strong letter is Latin ("iPhone ..." in a Hebrew
 * script). Where the platform takes the base direction from the text itself (Android ignores
 * `writingDirection`), such a line needs a leading RLM or it is laid out left-to-right. Lines with
 * no letters (empty, digits, punctuation) do not need one.
 */
export function lineNeedsRlm(line: string, scriptDirection: TextDirection): boolean {
  return scriptDirection === 'rtl' && detectDirection(line, 'rtl') === 'ltr';
}

/**
 * A standalone right-to-left text (a caption cue) whose first strong letter is Latin: SRT players,
 * the burn-in renderer and Android text all take the base direction from the first strong letter,
 * so it needs a leading RLM. The text's own majority decides, as for captions everywhere.
 */
export function textNeedsRlm(text: string): boolean {
  return majorityDirection(text) === 'rtl' && detectDirection(text) === 'ltr';
}

/**
 * Paragraph direction a caption cue gets once exported. The burn-in renderers (iOS natural
 * direction, Android StaticLayout first-strong) and SRT players take it from the first strong
 * letter of the exported text, which carries an RLM when textNeedsRlm. So a Hebrew-first cue with
 * more Latin than Hebrew letters ("היום נדבר על Apple Vision") is still right-to-left there; the
 * in-app preview uses this to match.
 */
export function cueDirection(text: string): TextDirection {
  return textNeedsRlm(text) ? 'rtl' : detectDirection(text);
}

/**
 * React Native `textAlign` for script text. The prompter's 'left' setting
 * means "start of line" in the script's direction.
 *
 * RN swaps 'left'/'right' when the surrounding layout is RTL (iOS
 * RCTResolveTextAlignment, Android TextAttributeProps.getTextAlignment), so
 * to land on the physical edge we want, flip once more for an RTL layout.
 */
export function scriptTextAlign(align: 'left' | 'center', direction: TextDirection, layoutIsRtl: boolean): 'left' | 'right' | 'center' {
  if (align === 'center') return 'center';
  const physicalRight = direction === 'rtl';
  return physicalRight !== layoutIsRtl ? 'right' : 'left';
}
