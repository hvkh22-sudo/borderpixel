/**
 * Script import from a plain-text file (.txt, .md): bytes in, script text out. Pure.
 *
 * Decoding: UTF-8 (BOM optional) and UTF-16 with a BOM. Anything that is not valid UTF-8 is
 * rejected instead of guessed (a legacy code page, a .docx or a PDF would otherwise turn into
 * mojibake that the user then has to read aloud). The picker's 'text/*' also lets RTF, HTML, XML
 * and CSV through: those are rejected by extension, and RTF or HTML markup by its opening even
 * under a .txt name, so the markup is never read aloud as the script. Markdown is reduced to the
 * words: heading marks (also a setext '===' underline), emphasis marks, list bullets and task
 * checkboxes, link targets and reference definitions, strikethrough marks, HTML comments, table
 * pipes and delimiter rows, and fenced code blocks are dropped, wikilinks keep their visible text,
 * backslash escapes are resolved, '<br>' and line breaks are kept. A leading YAML front matter
 * block (Obsidian, Jekyll, Hugo) is dropped from Markdown.
 * Caption files (WebVTT, SRT, SBV; Android's 'text/*' matches text/vtt) are reduced to their cue
 * text: headers, comments, cue numbers, timecodes and inline tags are dropped.
 */

import { EMPHASIS_RE } from '../teleprompter/marks';
import { UNSPACED_LETTER, wordSeparator } from '../voice-follow/unspacedScript';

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

/*
 * Backslash escapes (CommonMark: a backslash before ASCII punctuation) are swapped for a private-use
 * character while the line's Markdown rules run, so an escaped character never takes part in them,
 * and resolved at the end. An escaped `*` keeps its backslash only where a bare one would form an
 * emphasis mark in the prompter (marks.ts never reads `\*` as a mark); elsewhere it is a plain `*`.
 */
const ESCAPE_BASE = 0xe000;
const ESCAPE = /`[^`\n]*`|\\([!-/:-@[-`{-~])/g; // a code span keeps its backslashes
const ESCAPED = /[\ue021-\ue07e]/g;
const ESCAPED_STAR = String.fromCharCode(ESCAPE_BASE + 0x2a);

const protectEscapes = (line: string) => line.replace(ESCAPE, (m, c?: string) => (c ? String.fromCharCode(ESCAPE_BASE + c.charCodeAt(0)) : m));
const unescapeChar = (ch: string) => String.fromCharCode(ch.charCodeAt(0) - ESCAPE_BASE);
/** The text as the prompter may show it, an escaped `*` at its most cautious (`\*`). */
const shownEscapes = (text: string) => text.replace(ESCAPED, (ch) => (ch === ESCAPED_STAR ? '\\*' : unescapeChar(ch)));

function resolveEscapes(line: string): string {
  const text = line.replace(ESCAPED, (ch) => (ch === ESCAPED_STAR ? ch : unescapeChar(ch)));
  if (!text.includes(ESCAPED_STAR)) return text;
  // Escaped asterisks that need the backslash, by index in `text`. Each round adds one or more, and
  // a backslash only takes marks away, so this ends.
  const kept = new Set<number>();
  for (;;) {
    let out = '';
    const starAt = new Map<number, number>(); // index of a bare escaped `*` in `out` → index in `text`
    for (let i = 0; i < text.length; i++) {
      if (text[i] !== ESCAPED_STAR) out += text[i];
      else if (kept.has(i)) out += '\\*';
      else {
        starAt.set(out.length, i);
        out += '*';
      }
    }
    const before = kept.size;
    for (const m of out.matchAll(EMPHASIS_RE)) {
      for (const at of [m.index, m.index + m[0].length - 1]) {
        const i = starAt.get(at);
        if (i !== undefined) kept.add(i);
      }
    }
    if (kept.size === before) return out;
  }
}

/**
 * Bold or italic text from Markdown becomes the app's own emphasis mark `*word*` when it can be one
 * (teleprompter/marks.ts: no space or `*` at its edges, no `\` before its closing `*`, at most 120
 * characters, not inside a word, not right after `\`); otherwise only the Markdown characters are
 * dropped.
 */
function toEmphasis(inner: string, before: string, after: string): string {
  const shown = shownEscapes(inner);
  const fits = /^[^\s*][^*\n]{0,118}[^\s*\\]$|^[^\s*\\]$/u.test(shown);
  const edge = (c: string) => c === '' || !BLOCKING_EDGE.test(c);
  const shownBefore = shownEscapes(before).slice(-1);
  return fits && edge(shownBefore) && shownBefore !== '\\' && edge(shownEscapes(after).slice(0, 1)) ? `*${inner}*` : inner;
}

/** Opening code fence: three or more backticks or tildes; a backtick fence's info string has no backtick. */
const FENCE_OPEN = /^\s{0,3}(?:(`{3,})[^`]*|(~{3,}).*)$/;
/** Setext H1 underline. The '---' H2 underline is already dropped as a horizontal rule. */
const SETEXT_H1 = /^\s{0,3}=+\s*$/;
/** GFM table delimiter row ('|---|:--:|', '--- | ---'); it must also contain a pipe. */
const TABLE_DELIMITER = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;
/** A cell separator: a pipe that is not escaped. */
const hasPipe = (line: string) => /(?<!\\)\|/.test(line);
/** Table row to its cell text, separated by spaces; an escaped pipe stays (and is unescaped later). */
const tableRow = (line: string) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/(?<!\\)\|$/, '')
    .replace(/(?:\s*(?<!\\)\|\s*)+/g, ' ')
    .trim();
/**
 * Reference link definition ('[1]: https://example.com "Title"'). The destination has to look like
 * a link (an <…> target, a scheme, a path or a domain), so a speaker line such as '[Host]: Hello.'
 * stays. Footnotes ('[^1]: …') are text.
 */
const REFERENCE_DEFINITION =
  /^\s{0,3}\[((?!\^)[^\]\n]+)\]:\s*(?:<[^>\n]*>|[a-z][a-z0-9+.-]*:\S+|[./#]\S*|\S*\/\S*|[\w-]+(?:\.[\w-]+)+\S*)(?:\s+(?:"[^"\n]*"|'[^'\n]*'|\([^)\n]*\)))?\s*$/i;
const referenceLabel = (label: string) => label.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * Line-level Markdown that spans lines: fenced code blocks, HTML comments, setext H1 underlines,
 * table delimiter rows and reference definitions are dropped, and table rows become their cell text.
 * Fenced code is not spoken, so a closed block goes with its content. An unclosed fence loses only
 * its own line: CommonMark would run it to the end of the file, which would silently drop the rest
 * of a script over one stray fence; an unclosed '<!--' is kept as text for the same reason. A line
 * that held only a comment is dropped with it. A setext underline counts only right under a text
 * line; a line of '=' alone stays. A table needs a header row with a pipe right above its
 * delimiter row, and runs while its lines have a pipe. Returns the kept lines and the labels of the
 * dropped reference definitions.
 */
function dropBlockMarkdown(lines: string[]): { lines: string[]; references: Set<string> } {
  const kept: string[] = [];
  const references = new Set<string>();
  let afterText = false; // the previous line is a kept, non-blank line
  let inComment = false;
  let inTable = false;
  let lastClose = -1; // last line with a comment end, so an unclosed '<!--' is found in one pass
  lines.forEach((l, k) => {
    if (l.includes('-->')) lastClose = k;
  });
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i]!;
    if (inComment || line.includes('<!--')) {
      let text = '';
      let rest = line;
      for (;;) {
        if (inComment) {
          const end = rest.indexOf('-->');
          if (end === -1) break;
          rest = rest.slice(end + 3);
          inComment = false;
        }
        const start = rest.indexOf('<!--');
        const after = rest.slice(start + 4);
        if (start === -1 || !(after.includes('-->') || lastClose > i)) {
          text += rest;
          break;
        }
        text += rest.slice(0, start);
        rest = after;
        inComment = true;
      }
      if (text.trim() === '') continue;
      line = text;
    }
    if (inTable) {
      if (line.trim() !== '' && hasPipe(line)) {
        kept.push(tableRow(line));
        continue;
      }
      inTable = false;
    }
    const open = FENCE_OPEN.exec(line);
    if (open) {
      const fence = open[1] ?? open[2]!;
      const close = new RegExp(`^\\s{0,3}${fence[0] === '`' ? '`' : '~'}{${fence.length},}\\s*$`);
      const end = lines.findIndex((l, k) => k > i && close.test(l));
      if (end !== -1) i = end;
      afterText = false;
      continue;
    }
    const definition = REFERENCE_DEFINITION.exec(line);
    if (definition) {
      references.add(referenceLabel(definition[1]!));
      afterText = false;
      continue;
    }
    const next = lines[i + 1];
    if (hasPipe(line) && next !== undefined && hasPipe(next) && TABLE_DELIMITER.test(next)) {
      kept.push(tableRow(line));
      i++;
      inTable = true;
      afterText = false;
      continue;
    }
    const underline: boolean = afterText && SETEXT_H1.test(line);
    kept.push(underline ? '' : line);
    afterText = !underline && line.trim() !== '';
  }
  return { lines: kept, references };
}

/** Markdown to spoken text: keeps the words, the line structure and numbered list markers. */
export function stripMarkdown(text: string): string {
  const { lines, references } = dropBlockMarkdown(text.split('\n'));
  // A bracketed phrase is a reference link only when its label is defined; otherwise it may be a
  // template blank ('[Your name]') and stays.
  const reference = (m: string, linkText: string, label?: string) => (references.has(referenceLabel(label || linkText)) ? linkText : m);
  return lines
    .map((line) => {
      // A line that already holds these private-use characters (an icon font) keeps its backslashes.
      const escapes = !/[\ue021-\ue07e]/.test(line);
      return (escapes ? protectEscapes(line) : line)
        // Every quote level first, so a heading, rule or bullet inside a quote is stripped too.
        .replace(/^\s{0,3}(?:>\s?)+/, '') // block quotes
        .replace(/^\s{0,3}#{1,6}\s+/, '') // headings
        // Horizontal rules before bullets: "* * *" would otherwise lose its first "* " as a bullet.
        .replace(/^\s*(?:[-*_]\s*){3,}$/, '') // horizontal rules
        // Bullets only: "1." and "2)" are spoken, so numbered markers stay.
        .replace(/^\s*[-*+]\s+(?:\[[ xX]\](?:\s+|$))?/, '') // list bullets, with a task checkbox
        .replace(/^(\s*\d{1,9}[.)]\s+)\[[ xX]\](?:\s+|$)/, '$1') // a numbered task's checkbox
        // Obsidian wikilinks before Markdown links: an embed (![[file]]) is dropped, [[Page|Alias]]
        // reads as its alias and [[Page]] as the page name.
        .replace(/(!?)\[\[([^[\]|\n]+)(?:\|([^[\]\n]*))?\]\]/g, (_m, embed: string, page: string, alias?: string) =>
          embed ? '' : (alias?.trim() || page.trim()),
        )
        // Labels hold no '[' and are bounded, and a target stops at a '[': otherwise a line of many
        // '[' (or '[a](' repeated) backtracks quadratically and freezes the import for seconds.
        .replace(/!\[([^[\]\n]{0,1000})\]\([^)[\n]*\)/g, '$1') // images → alt text
        .replace(/\[([^[\]\n]{1,1000})\]\([^)[\n]*\)/g, '$1') // links → text
        .replace(/\[([^[\]\n]{1,1000})\](?:\[([^[\]\n]{0,1000})\])?/g, reference) // reference links → text
        .replace(/`([^`]+)`/g, '$1') // inline code
        .replace(/~~([^\s~](?:[^~\n]*[^\s~])?)~~/g, '$1') // strikethrough → text
        // Bold (** or __) and _italic_ become the emphasis mark. A single *word* already is one, and
        // a lone "*" (as in "2 * 3") is left alone.
        .replace(/(\*\*|__)(.+?)\1/g, (m, _d: string, inner: string, at: number, all: string) =>
          toEmphasis(inner, all[at - 1] ?? '', all[at + m.length] ?? ''),
        )
        .replace(/(^|[^\p{L}\p{N}_])_([^_\n]+)_(?![\p{L}\p{N}_])/gu, (m, pre: string, inner: string, at: number, all: string) =>
          pre + toEmphasis(inner, pre, all[at + m.length] ?? ''),
        )
        .replace(/<br\s*\/?>/gi, '\n')
        .split('\n')
        .map((part) => (escapes ? resolveEscapes(part) : part))
        .join('\n');
    })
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

/** The character a numeric reference names, or null for 0, a surrogate or a value past U+10FFFF. */
function codePointText(value: number): string | null {
  if (!Number.isFinite(value) || value === 0 || value > 0x10ffff || (value >= 0xd800 && value <= 0xdfff)) return null;
  return String.fromCodePoint(value);
}

/** Decodes the character references caption files use. &amp; goes last, so '&amp;#39;' stays '&#39;'. */
const NAMED_CAPTION_ENTITIES: Record<string, string> = {
  quot: '"',
  apos: "'",
  lt: '<',
  gt: '>',
  nbsp: ' ',
  lrm: '\u200e',
  rlm: '\u200f',
  amp: '&',
};

/** One pass, so a decoded '&' never starts another reference ('&#38;lt;' stays '&lt;'). */
function decodeCaptionEntities(text: string): string {
  return text.replace(/&(?:#(\d+)|#[xX]([0-9a-fA-F]+)|([a-z]+));/g, (ref, dec?: string, hex?: string, name?: string) => {
    if (dec !== undefined) return codePointText(parseInt(dec, 10)) ?? ref;
    if (hex !== undefined) return codePointText(parseInt(hex, 16)) ?? ref;
    return NAMED_CAPTION_ENTITIES[name!] ?? ref;
  });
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
 * plain text). Lines of one cue are joined with spaces (none inside a no-space script such as Chinese); a cue starts a new line after a sentence end,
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
    // No space between two characters of a no-space script ('我们今天' + '讲这个问题').
    else out += (SENTENCE_END.test(out) || /^-/.test(piece) ? '\n' : wordSeparator(out, piece)) + piece;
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
