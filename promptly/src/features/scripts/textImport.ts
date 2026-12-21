/**
 * Script import from a plain-text file (.txt, .md): bytes in, script text out. Pure.
 *
 * Decoding: UTF-8 (BOM optional) and UTF-16 with a BOM. Anything that is not valid UTF-8 is
 * rejected instead of guessed (a legacy code page, a .docx or a PDF would otherwise turn into
 * mojibake that the user then has to read aloud). The picker's 'text/*' also lets RTF, HTML, XML
 * and CSV through: those are rejected by extension, and RTF or HTML markup by its opening even
 * under a .txt name, so the markup is never read aloud as the script. Markdown is reduced to the
 * words: heading marks (also a setext '===' underline), emphasis marks, list bullets, link targets
 * and fenced code blocks are dropped, wikilinks keep their visible text, line breaks are kept. A
 * leading YAML front matter block (Obsidian, Jekyll, Hugo) is dropped from Markdown.
 * Caption files (WebVTT, SRT, SBV; Android's 'text/*' matches text/vtt) are reduced to their cue
 * text: headers, comments, cue numbers, timecodes and inline tags are dropped.
 */

import { UNSPACED_LETTER } from '../voice-follow/unspacedScript';

/** Teleprompter scripts are short; a larger file is almost certainly the wrong file. */
export const MAX_IMPORT_BYTES = 200_000;

export type TextImportError = 'empty' | 'tooLarge' | 'notText';

export type TextImportResult = { ok: true; title: string | null; body: string } | { ok: false; error: TextImportError };

export function decodeText(bytes: Uint8Array): string | null {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return decodeUtf16(bytes.subarray(2), true);
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) return decodeUtf16(bytes.subarray(2), false);
  const start = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
  return decodeUtf8(bytes.subarray(start));
}

function decodeUtf16(bytes: Uint8Array, littleEndian: boolean): string | null {
  if (bytes.length % 2 !== 0) return null;
  const units: number[] = [];
  for (let i = 0; i < bytes.length; i += 2) units.push(littleEndian ? bytes[i]! | (bytes[i + 1]! << 8) : (bytes[i]! << 8) | bytes[i + 1]!);
  let out = '';
  // Chunked: String.fromCharCode with a huge argument list can overflow the stack.
  for (let i = 0; i < units.length; i += 4096) out += String.fromCharCode(...units.slice(i, i + 4096));
  return out;
}

/** Strict UTF-8 (no overlongs, no surrogates, nothing above U+10FFFF). Null when invalid. */
function decodeUtf8(bytes: Uint8Array): string | null {
  const points: number[] = [];
  let out = '';
  const flush = () => {
    out += String.fromCodePoint(...points);
    points.length = 0;
  };
  for (let i = 0; i < bytes.length; ) {
    const b = bytes[i]!;
    let cp: number;
    let need: number;
    if (b < 0x80) {
      cp = b;
      need = 0;
    } else if (b >= 0xc2 && b < 0xe0) {
      cp = b & 0x1f;
      need = 1;
    } else if (b >= 0xe0 && b < 0xf0) {
      cp = b & 0x0f;
      need = 2;
    } else if (b >= 0xf0 && b < 0xf5) {
      cp = b & 0x07;
      need = 3;
    } else return null;
    for (let k = 1; k <= need; k++) {
      const c = bytes[i + k];
      if (c === undefined || (c & 0xc0) !== 0x80) return null;
      cp = (cp << 6) | (c & 0x3f);
    }
    if ((need === 2 && cp < 0x800) || (need === 3 && (cp < 0x10000 || cp > 0x10ffff)) || (cp >= 0xd800 && cp <= 0xdfff)) return null;
    points.push(cp);
    if (points.length >= 4096) flush();
    i += need + 1;
  }
  flush();
  return out;
}

/** A character that may not touch an emphasis mark: `*`, or a letter or digit of a spaced script (marks.ts). */
const BLOCKING_EDGE = new RegExp(`^(?:\\*|(?!${UNSPACED_LETTER})[\\p{L}\\p{N}])$`, 'u');

/**
 * Bold or italic text from Markdown becomes the app's own emphasis mark `*word*` when it can be one
 * (teleprompter/marks.ts: no space or `*` at its edges, at most 120 characters, not inside a word);
 * otherwise only the Markdown characters are dropped.
 */
function toEmphasis(inner: string, before: string, after: string): string {
  const fits = /^[^\s*][^*\n]{0,118}[^\s*]$|^[^\s*]$/u.test(inner);
  const edge = (c: string) => c === '' || !BLOCKING_EDGE.test(c);
  return fits && edge(before) && edge(after) ? `*${inner}*` : inner;
}

/** Opening code fence: three or more backticks or tildes; a backtick fence's info string has no backtick. */
const FENCE_OPEN = /^\s{0,3}(?:(`{3,})[^`]*|(~{3,}).*)$/;
/** Setext H1 underline. The '---' H2 underline is already dropped as a horizontal rule. */
const SETEXT_H1 = /^\s{0,3}=+\s*$/;

/**
 * Line-level Markdown that spans lines: fenced code blocks and setext H1 underlines are dropped.
 * Fenced code is not spoken, so a closed block goes with its content. An unclosed fence loses only
 * its own line: CommonMark would run it to the end of the file, which would silently drop the rest
 * of a script over one stray fence. A setext underline counts only right under a text line; a line
 * of '=' alone stays.
 */
function dropBlockMarkdown(lines: string[]): string[] {
  const kept: string[] = [];
  let afterText = false; // the previous line is a kept, non-blank line
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const open = FENCE_OPEN.exec(line);
    if (open) {
      const fence = open[1] ?? open[2]!;
      const close = new RegExp(`^\\s{0,3}${fence[0] === '`' ? '`' : '~'}{${fence.length},}\\s*$`);
      const end = lines.findIndex((l, k) => k > i && close.test(l));
      if (end !== -1) i = end;
      afterText = false;
      continue;
    }
    const underline: boolean = afterText && SETEXT_H1.test(line);
    kept.push(underline ? '' : line);
    afterText = !underline && line.trim() !== '';
  }
  return kept;
}

/** Markdown to spoken text: keeps the words, the line structure and numbered list markers. */
export function stripMarkdown(text: string): string {
  return dropBlockMarkdown(text.split('\n'))
    .map((line) =>
      line
        .replace(/^\s{0,3}#{1,6}\s+/, '') // headings
        .replace(/^\s{0,3}>\s?/, '') // block quotes
        // Horizontal rules before bullets: "* * *" would otherwise lose its first "* " as a bullet.
        .replace(/^\s*(?:[-*_]\s*){3,}$/, '') // horizontal rules
        // Bullets only: "1." and "2)" are spoken, so numbered markers stay.
        .replace(/^\s*[-*+]\s+/, '') // list bullets
        // Obsidian wikilinks before Markdown links: an embed (![[file]]) is dropped, [[Page|Alias]]
        // reads as its alias and [[Page]] as the page name.
        .replace(/(!?)\[\[([^[\]|\n]+)(?:\|([^[\]\n]*))?\]\]/g, (_m, embed: string, page: string, alias?: string) =>
          embed ? '' : (alias?.trim() || page.trim()),
        )
        .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1') // images → alt text
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1') // links → text
        .replace(/`([^`]+)`/g, '$1') // inline code
        // Bold (** or __) and _italic_ become the emphasis mark. A single *word* already is one, and
        // a lone "*" (as in "2 * 3") is left alone.
        .replace(/(\*\*|__)(.+?)\1/g, (m, _d: string, inner: string, at: number, all: string) =>
          toEmphasis(inner, all[at - 1] ?? '', all[at + m.length] ?? ''),
        )
        .replace(/(^|[^\p{L}\p{N}_])_([^_\n]+)_(?![\p{L}\p{N}_])/gu, (m, pre: string, inner: string, at: number, all: string) =>
          pre + toEmphasis(inner, pre, all[at + m.length] ?? ''),
        ),
    )
    .join('\n');
}

/**
 * Drops a YAML front matter block: the first line (after an optional BOM) is exactly '---' and a
 * later line is exactly '---' or '...'. Without the closing line nothing is dropped, so a document
 * that merely opens with a horizontal rule keeps its text. Expects '\n' line endings.
 */
export function stripFrontMatter(text: string): string {
  const lines = text.replace(/^\uFEFF/, '').split('\n');
  if (lines[0] !== '---') return text;
  const close = lines.findIndex((line, i) => i > 0 && (line === '---' || line === '...'));
  return close === -1 ? text : lines.slice(close + 1).join('\n');
}

/** Line endings, control characters and runs of blank lines tidied; words untouched. */
export function normalizeScriptText(text: string): string {
  return (
    text
      .replace(/\r\n?/g, '\n')
      .replace(/\u2028|\u2029/g, '\n')
      // Control characters other than tab and newline (a stray NUL or form feed from an export).
      .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')
      .replace(/\t/g, ' ')
      .replace(/[  ]+$/gm, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  );
}

/** File name without folders and extension, for the script title. Null when nothing is left. */
export function titleFromFileName(name: string | null | undefined): string | null {
  if (!name) return null;
  const base = name.split(/[\\/]/).pop() ?? '';
  const title = base
    .replace(/\.(txt|md|markdown|text|vtt|srt|sbv)$/i, '')
    .replace(/[_]+/g, ' ')
    .trim();
  return title || null;
}

/** Text formats that are not a script: their markup or delimiters would be read aloud. */
const NOT_PLAIN_TEXT_EXTENSION = /\.(rtf|rtfd|html?|xhtml|xml|csv|tsv|json|svg)$/i;
/** RTF or HTML opening, after an optional BOM and whitespace. "<3 hello" is still text. */
const MARKUP_START = /^\uFEFF?\s*(?:\{\\rtf|<!doctype\s+html|<html[\s>/])/i;

const CAPTION_EXTENSION = /\.(vtt|srt|sbv)$/i;
const VTT_HEADER = /^WEBVTT(?:[ \t]|$)/;
const TIME = String.raw`(?:\d+:)?\d{1,2}:\d{2}[.,]\d{3}`;
/** WebVTT/SRT timing line (VTT cue settings may follow), or an SBV one ("0:00:00.000,0:00:02.500"). */
const CUE_TIMING = new RegExp(`^\\s*(?:${TIME}[ \\t]+-->[ \\t]+${TIME}(?:[ \\t].*)?|\\d+:\\d{2}:\\d{2}\\.\\d{3},\\d+:\\d{2}:\\d{2}\\.\\d{3}[ \\t]*)$`);
/** WebVTT blocks that are not cues. */
const VTT_NON_CUE_BLOCK = /^(?:NOTE|STYLE|REGION)(?:[ \t]|$)/;
/** Voice, class, italic/bold/underline, ruby, language and SRT font tags, and karaoke timestamps. */
const CAPTION_TAG = new RegExp(`</?(?:v|c|i|b|u|ruby|rt|lang|font|span)(?:[.\\s][^>]*)?>|<${TIME}>|\\{\\\\[^}]*\\}`, 'gi');
const SENTENCE_END = /[.!?…。！？؟۔]["'”’)\]]*$/u;

function decodeCaptionEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lrm;/g, '\u200e')
    .replace(/&rlm;/g, '\u200f')
    .replace(/&amp;/g, '&');
}

/** True for a caption file: by name, a WEBVTT opening, or an SRT cue (optional index, timing line) first. */
function isCaptionFile(lines: string[], fileName: string | null | undefined): boolean {
  if (CAPTION_EXTENSION.test(fileName ?? '')) return true;
  const first = lines.findIndex((line) => line.trim() !== '');
  if (first === -1) return false;
  const head = lines[first]!.trim();
  if (VTT_HEADER.test(head)) return true;
  if (CUE_TIMING.test(head)) return true;
  return /^\d+$/.test(head) && CUE_TIMING.test(lines[first + 1] ?? '');
}

/**
 * The spoken text of a caption file, or null when it has no timing line at all (then it is read as
 * plain text). Lines of one cue are joined with spaces; a cue starts a new line after a sentence end,
 * and a dialogue line ("- ...") always starts a new line.
 */
export function stripCaptions(text: string): string | null {
  const blocks = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split(/\n[ \t]*\n/);
  if (!blocks.some((block) => block.split('\n').some((line) => CUE_TIMING.test(line)))) return null;
  const pieces: string[] = [];
  blocks.forEach((block, index) => {
    const lines = block.split('\n').filter((line) => line.trim() !== '');
    if (lines.length === 0) return;
    if (index === 0 && VTT_HEADER.test(lines[0]!.trim())) return;
    if (VTT_NON_CUE_BLOCK.test(lines[0]!)) return;
    const timing = lines.findIndex((line) => CUE_TIMING.test(line));
    // Text after the timing line; a block without one keeps its text unless it is a bare cue number.
    // Some generators write SRT cues without a blank line between them, so every later timing line,
    // and the cue number or identifier right before it, is dropped too.
    const textLines =
      timing === -1
        ? lines.length === 1 && /^\s*\d+\s*$/.test(lines[0]!)
          ? []
          : lines
        : lines.slice(timing + 1).filter((line, i, rest) => !CUE_TIMING.test(line) && !(i + 1 < rest.length && CUE_TIMING.test(rest[i + 1]!)));
    for (const raw of textLines) {
      const line = decodeCaptionEntities(raw.replace(CAPTION_TAG, '')).replace(/\s+/g, ' ').trim();
      if (line) pieces.push(line);
    }
  });
  let out = '';
  for (const piece of pieces) {
    if (out === '') out = piece;
    else out += (SENTENCE_END.test(out) || /^-/.test(piece) ? '\n' : ' ') + piece;
  }
  return out;
}

export function importTextFile(bytes: Uint8Array, fileName?: string | null): TextImportResult {
  if (bytes.length > MAX_IMPORT_BYTES) return { ok: false, error: 'tooLarge' };
  if (NOT_PLAIN_TEXT_EXTENSION.test(fileName ?? '')) return { ok: false, error: 'notText' };
  const decoded = decodeText(bytes);
  if (decoded == null || decoded.includes('\u0000') || MARKUP_START.test(decoded)) return { ok: false, error: 'notText' };
  const captions = isCaptionFile(decoded.replace(/^\uFEFF/, '').split(/\r\n?|\n/), fileName) ? stripCaptions(decoded) : null;
  const markdown = /\.(md|markdown)$/i.test(fileName ?? '');
  const body = normalizeScriptText(captions != null ? captions : markdown ? stripMarkdown(stripFrontMatter(decoded.replace(/\r\n?/g, '\n'))) : decoded);
  if (!body) return { ok: false, error: 'empty' };
  return { ok: true, title: titleFromFileName(fileName), body };
}
