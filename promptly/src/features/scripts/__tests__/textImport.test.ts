import { decodeText, importTextFile, MAX_IMPORT_BYTES, normalizeScriptText, stripMarkdown, titleFromFileName } from '../textImport';

const utf8 = (s: string) => new TextEncoder().encode(s);
function utf16(s: string, littleEndian: boolean): Uint8Array {
  const out = new Uint8Array(2 + s.length * 2);
  out.set(littleEndian ? [0xff, 0xfe] : [0xfe, 0xff]);
  for (let i = 0; i < s.length; i++) {
    const u = s.charCodeAt(i);
    out[2 + i * 2] = littleEndian ? u & 0xff : u >> 8;
    out[3 + i * 2] = littleEndian ? u >> 8 : u & 0xff;
  }
  return out;
}

describe('decodeText', () => {
  it('decodes UTF-8 with and without a BOM, Hebrew and emoji included', () => {
    const text = 'שלום world 👋';
    expect(decodeText(utf8(text))).toBe(text);
    expect(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, ...utf8(text)]))).toBe(text);
  });

  it('decodes UTF-16 LE and BE with a BOM (Windows Notepad "Unicode")', () => {
    expect(decodeText(utf16('שלום, hi', true))).toBe('שלום, hi');
    expect(decodeText(utf16('שלום, hi', false))).toBe('שלום, hi');
  });

  it('rejects bytes that are not valid UTF-8 instead of guessing', () => {
    // "שלום" in Windows-1255.
    expect(decodeText(new Uint8Array([0xf9, 0xec, 0xe5, 0xed]))).toBeNull();
    // Truncated sequence, overlong encoding, encoded surrogate.
    expect(decodeText(new Uint8Array([0x61, 0xd7]))).toBeNull();
    expect(decodeText(new Uint8Array([0xc0, 0xaf]))).toBeNull();
    expect(decodeText(new Uint8Array([0xe0, 0x80, 0xaf]))).toBeNull();
    expect(decodeText(new Uint8Array([0xed, 0xa0, 0x80]))).toBeNull();
  });

  it('decodes a long file without overflowing the stack', () => {
    const text = 'word '.repeat(30_000);
    expect(decodeText(utf8(text))).toBe(text);
    expect(decodeText(utf16(text, true))).toBe(text);
  });
});

describe('normalizeScriptText', () => {
  it('unifies line endings, drops control characters and extra blank lines', () => {
    expect(normalizeScriptText('  Hi\r\nthere\r\r\n\n\n\nnext\fline\u0007  \n')).toBe('Hi\nthere\n\nnextline');
    expect(normalizeScriptText('a\tb')).toBe('a b');
  });
});

describe('stripMarkdown', () => {
  it('keeps the words and line breaks', () => {
    const md = ['# Hook', '', '**Stop** scrolling. This is _important_.', '- first point', '1. second point', '> a quote', '---', 'See [our site](https://x.y) and `code`.', 'snake_case_word stays'].join('\n');
    expect(stripMarkdown(md)).toBe(['Hook', '', 'Stop scrolling. This is important.', 'first point', 'second point', 'a quote', '', 'See our site and code.', 'snake_case_word stays'].join('\n'));
  });
});

describe('titleFromFileName', () => {
  it('uses the file name without folders and extension', () => {
    expect(titleFromFileName('/tmp/My_video_script.txt')).toBe('My video script');
    expect(titleFromFileName('תסריט.md')).toBe('תסריט');
    expect(titleFromFileName('.txt')).toBeNull();
    expect(titleFromFileName(null)).toBeNull();
  });
});

describe('importTextFile', () => {
  it('imports a text file', () => {
    expect(importTextFile(utf8('Hello there.\r\nSecond line.'), 'intro.txt')).toEqual({ ok: true, title: 'intro', body: 'Hello there.\nSecond line.' });
  });

  it('strips markdown only for .md files', () => {
    expect(importTextFile(utf8('# Title\n**Bold** text'), 'a.md')).toMatchObject({ ok: true, body: 'Title\nBold text' });
    expect(importTextFile(utf8('# Title\n**Bold** text'), 'a.txt')).toMatchObject({ ok: true, body: '# Title\n**Bold** text' });
  });

  it('reports empty, too large and binary files', () => {
    expect(importTextFile(utf8('  \n\n '), 'a.txt')).toEqual({ ok: false, error: 'empty' });
    expect(importTextFile(new Uint8Array(MAX_IMPORT_BYTES + 1).fill(0x61), 'a.txt')).toEqual({ ok: false, error: 'tooLarge' });
    // A PDF / zip header: NUL bytes are valid UTF-8 but never text.
    expect(importTextFile(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00, 0x00]), 'a.txt')).toEqual({ ok: false, error: 'notText' });
    expect(importTextFile(new Uint8Array([0xf9, 0xec, 0xe5, 0xed]), 'a.txt')).toEqual({ ok: false, error: 'notText' });
  });
});
