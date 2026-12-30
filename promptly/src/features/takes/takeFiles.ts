/**
 * Takes and export helpers (B113). Pure: no file system, no UI text.
 */
import { joinCueTextList, type Cue } from '../captions/captions';
import { RLM, textNeedsRlm } from '../teleprompter/textDirection';

const TITLE_PART_MAX = 40;

const pad = (n: number, width = 2) => String(n).padStart(width, '0');

/**
 * A readable SRT file name: the script title (letters and digits only, other runs become "-",
 * at most 40 characters) and the local take time, e.g. `Product-launch_2026-12-14_0905.srt`.
 * Without a usable title the name starts with "captions".
 */
export function srtFileName(title: string | null, createdAt: number): string {
  const slug = Array.from(
    (title ?? '')
      .normalize('NFC')
      .replace(/[^\p{L}\p{N}\p{M}]+/gu, '-')
      .replace(/^-+|-+$/g, ''),
  )
    .slice(0, TITLE_PART_MAX)
    .join('')
    .replace(/-+$/g, '');
  // A leading combining mark alone is not a usable title either.
  const base = /^[\p{L}\p{N}]/u.test(slug) ? slug : 'captions';
  const d = new Date(createdAt);
  const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
  return `${base}_${stamp}.srt`;
}

/**
 * The caption text as one paragraph, for a post description (timing dropped). Cues join as a cue
 * merge joins them: no space between two of a no-space script (Chinese, Japanese, Thai).
 * A Hebrew or Arabic text whose first word is Latin starts with an RLM, as in the SRT, so the field
 * it is pasted into lays it out right-to-left.
 */
export function captionPlainText(cues: readonly Cue[]): string {
  const text = joinCueTextList(cues.map((c) => c.text.replace(/\s+/g, ' ').trim()).filter(Boolean));
  return textNeedsRlm(text) ? RLM + text : text;
}

export type SizeUnit = 'kb' | 'mb' | 'gb';

const KB = 1024;
const MB = KB * 1024;
const GB = MB * 1024;

const valid = (bytes: number) => (Number.isFinite(bytes) && bytes > 0 ? bytes : 0);

const oneDecimal = (x: number) => Math.round(x * 10) / 10;

/**
 * A size in its readable unit: whole KB below 1 MB, one decimal for MB and GB. Units are chosen
 * after rounding, so a size just under a boundary reads "1 MB", never "1024 KB".
 */
export function sizeParts(bytes: number): { n: number; unit: SizeUnit } {
  const b = valid(bytes);
  if (b === 0) return { n: 0, unit: 'kb' };
  const kb = Math.max(1, Math.round(b / KB));
  if (kb < 1024) return { n: kb, unit: 'kb' };
  const mb = oneDecimal(b / MB);
  if (mb < 1024) return { n: mb, unit: 'mb' };
  return { n: oneDecimal(b / GB), unit: 'gb' };
}

/** Sum of sizes; unreadable (NaN, negative) entries count as 0. */
export function totalBytes(sizes: readonly number[]): number {
  return sizes.reduce((sum, b) => sum + valid(b), 0);
}
