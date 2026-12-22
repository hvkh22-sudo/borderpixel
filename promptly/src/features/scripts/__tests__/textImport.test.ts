import { decodeText, importTextFile, MAX_IMPORT_BYTES, normalizeScriptText, stripMarkdown, titleFromFileName } from '../textImport';
import { markSpans } from '../../teleprompter/marks';
import { unfilledBlanks } from '../templates';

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
    expect(stripMarkdown(md)).toBe(['Hook', '', '*Stop* scrolling. This is *important*.', 'first point', '1. second point', 'a quote', '', 'See our site and code.', 'snake_case_word stays'].join('\n'));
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
    expect(importTextFile(utf8('# Title\n**Bold** text'), 'a.md')).toMatchObject({ ok: true, body: 'Title\n*Bold* text' });
    expect(importTextFile(utf8('# Title\n**Bold** text'), 'a.txt')).toMatchObject({ ok: true, body: '# Title\n**Bold** text' });
  });

  it('reports empty, too large and binary files', () => {
    expect(importTextFile(utf8('  \n\n '), 'a.txt')).toEqual({ ok: false, error: 'empty' });
    expect(importTextFile(new Uint8Array(MAX_IMPORT_BYTES + 1).fill(0x61), 'a.txt')).toEqual({ ok: false, error: 'tooLarge' });
    // A PDF / zip header: NUL bytes are valid UTF-8 but never text.
    expect(importTextFile(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00, 0x00]), 'a.txt')).toEqual({ ok: false, error: 'notText' });
    expect(importTextFile(new Uint8Array([0xf9, 0xec, 0xe5, 0xed]), 'a.txt')).toEqual({ ok: false, error: 'notText' });
  });

  // The picker's 'text/*' also lets RTF, HTML, XML and CSV through (iOS public.text); their markup
  // must not become the script body.
  it('rejects rich text, markup and data files by name', () => {
    expect(importTextFile(utf8('{\\rtf1\\ansi Hello}'), 'Script.rtf')).toEqual({ ok: false, error: 'notText' });
    expect(importTextFile(utf8('Hello world'), 'Script.RTF')).toEqual({ ok: false, error: 'notText' });
    expect(importTextFile(utf8('name,line\nA,Hello'), 'lines.csv')).toEqual({ ok: false, error: 'notText' });
    for (const ext of ['rtfd', 'html', 'htm', 'xhtml', 'xml', 'tsv', 'json', 'svg']) {
      expect(importTextFile(utf8('Hello world'), `a.${ext}`)).toEqual({ ok: false, error: 'notText' });
    }
  });

  it('rejects RTF and HTML content under a text name', () => {
    expect(importTextFile(utf8('{\\rtf1\\ansi\\deff0 Hello}'), 'Script.txt')).toEqual({ ok: false, error: 'notText' });
    expect(importTextFile(new Uint8Array([0xef, 0xbb, 0xbf, ...utf8('\n  {\\RTF1 Hello}')]), 'a.txt')).toEqual({ ok: false, error: 'notText' });
    expect(importTextFile(utf8('<!DOCTYPE html>\n<html><body>Hello</body></html>'), 'a.txt')).toEqual({ ok: false, error: 'notText' });
    expect(importTextFile(utf8('  <HTML lang="en"><p>Hello</p></HTML>'), 'a')).toEqual({ ok: false, error: 'notText' });
    expect(importTextFile(utf8('<html>Hello</html>'), 'a.md')).toEqual({ ok: false, error: 'notText' });
  });

  it('still imports plain text that only looks like markup', () => {
    expect(importTextFile(utf8('<3 hello'), 'a.txt')).toEqual({ ok: true, title: 'a', body: '<3 hello' });
    expect(importTextFile(utf8('<htmlish> is not a tag'), 'a.txt')).toMatchObject({ ok: true, body: '<htmlish> is not a tag' });
    expect(importTextFile(utf8('{rtf is a word} here'), 'notes')).toEqual({ ok: true, title: 'notes', body: '{rtf is a word} here' });
    expect(importTextFile(utf8('Hello'), 'My.script.text')).toEqual({ ok: true, title: 'My.script', body: 'Hello' });
    expect(importTextFile(utf8('Hello'), 'Script.markdown')).toEqual({ ok: true, title: 'Script', body: 'Hello' });
    expect(importTextFile(utf8('Hello'), null)).toEqual({ ok: true, title: null, body: 'Hello' });
  });
});

/* Added after mutation testing (docs/testing/mutation-2026-12-08.md): the hand-written decoder is
   compared with the platform's strict decoder, and the Markdown/title rules are pinned at their edges. */
describe('decoder agrees with a strict reference decoder', () => {
  const fc: typeof import('fast-check') = require('fast-check');
  const strict = new TextDecoder('utf-8', { fatal: true });
  const reference = (bytes: Uint8Array): string | null => {
    try {
      return strict.decode(bytes);
    } catch {
      return null;
    }
  };
  // Mostly valid UTF-8 pieces (1–4 bytes) mixed with arbitrary bytes, so both the valid and the
  // invalid paths (bad lead, bad or missing continuation, overlong, surrogate, > U+10FFFF) are hit.
  const piece = fc.oneof(
    { weight: 4, arbitrary: fc.fullUnicode().map((c) => [...utf8(c)]) },
    { weight: 1, arbitrary: fc.integer({ min: 0, max: 255 }).map((b) => [b]) },
    { weight: 1, arbitrary: fc.constantFrom([0xe0, 0x80, 0x80], [0xc0, 0xaf], [0xed, 0xa0, 0x80], [0xf4, 0x90, 0x80, 0x80], [0xf0, 0x80, 0x80, 0x80], [0xe2, 0x82]) },
  );
  const bytesArb = fc
    .array(piece, { maxLength: 40 })
    .map((ps) => new Uint8Array(ps.flat()))
    // A UTF-16 BOM switches decoders; that path is checked separately.
    .filter((b) => !(b[0] === 0xff && b[1] === 0xfe) && !(b[0] === 0xfe && b[1] === 0xff));

  it('decodes exactly what a strict UTF-8 decoder accepts', () => {
    fc.assert(
      fc.property(bytesArb, (bytes) => {
        expect(decodeText(bytes)).toBe(reference(bytes));
      }),
      { numRuns: 2000 },
    );
  });

  it('round-trips any text through UTF-16 LE and BE', () => {
    fc.assert(
      fc.property(fc.fullUnicodeString({ maxLength: 50 }), (s) => {
        expect(decodeText(utf16(s, true))).toBe(s);
        expect(decodeText(utf16(s, false))).toBe(s);
      }),
    );
  });

  it('handles the edges by hand', () => {
    expect(decodeText(new Uint8Array([0xff, 0xfe]))).toBe(''); // BOM only
    expect(decodeText(new Uint8Array([0xff, 0xfe, 0x61]))).toBeNull(); // odd UTF-16 length
    expect(decodeText(new Uint8Array([0xff]))).toBeNull(); // half a BOM is not UTF-16
    expect(decodeText(new Uint8Array([0xef, 0xbb]))).toBeNull(); // half a UTF-8 BOM
    expect(decodeText(new Uint8Array([0x7f, 0xc2, 0x80, 0xdf, 0xbf]))).toBe('\u007f\u0080\u07ff');
    expect(decodeText(new Uint8Array([0xe0, 0xa0, 0x80, 0xef, 0xbf, 0xbf]))).toBe('\u0800\uffff');
    expect(decodeText(new Uint8Array([0xf0, 0x90, 0x80, 0x80, 0xf4, 0x8f, 0xbf, 0xbf]))).toBe('\u{10000}\u{10ffff}');
    expect(decodeText(new Uint8Array([0xc1, 0xbf]))).toBeNull(); // overlong 2-byte lead
    expect(decodeText(new Uint8Array([0xf5, 0x80, 0x80, 0x80]))).toBeNull(); // lead above U+10FFFF
  });

  it('keeps multi-byte characters intact across the internal 4096-character chunks', () => {
    const s = 'a'.repeat(4095) + 'ש😀' + 'b'.repeat(5000) + 'é';
    expect(decodeText(utf8(s))).toBe(s);
    expect(decodeText(utf16(s, true))).toBe(s);
    const t = 'x'.repeat(4096 * 2 + 7);
    expect(decodeText(utf16(t, false))).toBe(t);
  });
});

describe('Markdown and title edges', () => {
  it('strips only what is Markdown, at the start of a line', () => {
    expect(stripMarkdown('## Title')).toBe('Title');
    expect(stripMarkdown('   ### Indented')).toBe('Indented');
    expect(stripMarkdown('a # not a heading')).toBe('a # not a heading');
    expect(stripMarkdown('#hashtag')).toBe('#hashtag');
    expect(stripMarkdown('####### seven')).toBe('####### seven');
    expect(stripMarkdown('>quote')).toBe('quote');
    expect(stripMarkdown('>  two spaces')).toBe(' two spaces');
    expect(stripMarkdown('a > b')).toBe('a > b');
    expect(stripMarkdown('12) twelfth')).toBe('12) twelfth');
    expect(stripMarkdown('-not a bullet')).toBe('-not a bullet');
    expect(stripMarkdown('* * *')).toBe('');
    expect(stripMarkdown('word ---')).toBe('word ---');
    expect(stripMarkdown('--- word')).toBe('--- word');
    expect(stripMarkdown('![a photo](p.png) and ![](x.png)')).toBe('a photo and ');
    expect(stripMarkdown('*a* and *b*')).toBe('*a* and *b*');
    expect(stripMarkdown('end *word*')).toBe('end *word*');
    expect(stripMarkdown('*word*x')).toBe('*word*x');
  });

  it('strips every block-quote level before the heading and bullet markers inside it', () => {
    expect(stripMarkdown('> # Heading\n> text')).toBe('Heading\ntext');
    expect(stripMarkdown('>> nested')).toBe('nested');
    expect(stripMarkdown('> > spaced nested')).toBe('spaced nested');
    expect(stripMarkdown('> - item')).toBe(stripMarkdown('- item'));
    expect(stripMarkdown('> * * *')).toBe(stripMarkdown('* * *'));
    // Only line-leading quote markers go.
    expect(stripMarkdown('-> arrow')).toBe('-> arrow');
    expect(stripMarkdown('3 > 2')).toBe('3 > 2');
    expect(stripMarkdown('> a > b')).toBe('a > b');
  });

  it('tidies whitespace and line separators', () => {
    expect(normalizeScriptText('a\rb')).toBe('a\nb');
    expect(normalizeScriptText('a\u2028b\u2029c')).toBe('a\nb\nc');
    expect(normalizeScriptText('a \u00a0 \nb')).toBe('a\nb');
  });

  it('keeps names that only contain an extension-like word', () => {
    expect(titleFromFileName('C:\\scripts\\notes.text')).toBe('notes');
    expect(titleFromFileName('a.md.backup')).toBe('a.md.backup');
    expect(titleFromFileName('my__long___name.TXT')).toBe('my long name');
    expect(titleFromFileName('folder/')).toBeNull();
  });

  it('accepts a file of exactly the size limit', () => {
    expect(importTextFile(new Uint8Array(MAX_IMPORT_BYTES).fill(0x61), 'a.txt')).toMatchObject({ ok: true });
  });
});

// Code review 2026-12-09 #4: the italic rule removed the app's own *emphasis* marks, damaged
// "2 * 3 * 4" and dropped spoken list numbers.
describe('Markdown import keeps reading marks and spoken text', () => {
  it('keeps *emphasis* and // pauses as the app marks', () => {
    expect(stripMarkdown('Say *this* now // ok')).toBe('Say *this* now // ok');
  });

  it('turns bold and _italic_ into the emphasis mark only where it can be one', () => {
    expect(stripMarkdown('__bold words__ end')).toBe('*bold words* end');
    expect(stripMarkdown('**a**b')).toBe('ab');
    expect(stripMarkdown('** spaced **')).toBe(' spaced ');
    expect(stripMarkdown('_x_y and snake_case')).toBe('_x_y and snake_case');
  });

  it('keeps bold inside Chinese, Japanese or Thai text as an emphasis mark, as marks.ts reads it', () => {
    expect(stripMarkdown('这是**重要**的')).toBe('这是*重要*的');
    expect(stripMarkdown('これは**大事**です')).toBe('これは*大事*です');
    expect(stripMarkdown('นี่คือ**สำคัญ**มาก')).toBe('นี่คือ*สำคัญ*มาก');
    // Spaced scripts keep the strict rule: a letter at the edge blocks the mark.
    expect(stripMarkdown('**a**b')).toBe('ab');
  });

  it('leaves arithmetic and numbered lines alone', () => {
    expect(stripMarkdown('2 * 3 * 4')).toBe('2 * 3 * 4');
    expect(stripMarkdown('1. First thing')).toBe('1. First thing');
    expect(stripMarkdown('* bullet')).toBe('bullet');
  });
});

// Bug: YAML front matter in a Markdown note (Obsidian, Jekyll, Hugo) was imported as script text.
describe('Markdown front matter', () => {
  it('drops a leading front matter block from an Obsidian-style note', () => {
    const note = '---\ntitle: My talk\ndate: 2026-12-01\ntags: [a, b]\n---\n# Opening\nHello everyone.\n';
    expect(importTextFile(utf8(note), 'talk.md')).toEqual({ ok: true, title: 'talk', body: 'Opening\nHello everyone.' });
  });

  it('accepts "..." as the closing fence, CRLF line endings and a BOM', () => {
    const note = '\uFEFF---\r\ntitle: x\r\n...\r\nBody line.';
    expect(importTextFile(utf8(note), 'a.markdown')).toMatchObject({ ok: true, body: 'Body line.' });
  });

  it('keeps the text of a document that starts with a rule and has no closing fence', () => {
    expect(importTextFile(utf8('---\nFirst line.\nSecond line.'), 'a.md')).toMatchObject({ ok: true, body: 'First line.\nSecond line.' });
  });

  it('only treats a fence on the very first line as front matter', () => {
    expect(importTextFile(utf8('Intro.\n---\ntitle: kept\n---\nEnd.'), 'a.md')).toMatchObject({ ok: true, body: 'Intro.\n\ntitle: kept\n\nEnd.' });
  });

  it('leaves .txt files unchanged', () => {
    const note = '---\ntitle: My talk\n---\nHello.';
    expect(importTextFile(utf8(note), 'a.txt')).toMatchObject({ ok: true, body: note });
  });
});

// Bug: the picker's 'text/*' matches text/vtt, so a caption file was imported with its WEBVTT
// header, cue numbers and timecode lines in the script, and '.vtt' left in the title.
describe('caption files (WebVTT, SRT, SBV)', () => {
  it('imports only the spoken text of a WebVTT file', () => {
    const vtt = [
      'WEBVTT - My video',
      'Kind: captions',
      'Language: en',
      '',
      'NOTE This is a comment',
      'spanning two lines',
      '',
      'STYLE',
      '::cue { color: yellow }',
      '',
      'REGION',
      'id:fred width:40%',
      '',
      'intro-1',
      '00:00:00.000 --> 00:00:02.500 align:start position:10%',
      '<v Roger Bingham>Hello <b>everyone</b>, and',
      '<c.yellow>welcome</c> back.',
      '',
      '2',
      '00:02.500 --> 00:05.000',
      '<i>Today</i> we <00:00:03.000><c>talk</c> about &amp; show',
      'tea.',
      '',
    ].join('\n');
    expect(importTextFile(utf8(vtt), 'my-video.vtt')).toEqual({
      ok: true,
      title: 'my-video',
      body: 'Hello everyone, and welcome back.\nToday we talk about & show tea.',
    });
  });

  it('recognises WebVTT by its opening under a text name, BOM included', () => {
    const vtt = '\uFEFFWEBVTT\n\n00:00:01.000 --> 00:00:02.000\nJust this line\n\n00:00:02.000 --> 00:00:03.000\ncontinues here.';
    expect(importTextFile(utf8(vtt), 'captions.txt')).toEqual({ ok: true, title: 'captions', body: 'Just this line continues here.' });
  });

  it('imports an SRT file with CRLF line endings', () => {
    const srt = [
      '1',
      '00:00:00,000 --> 00:00:02,500',
      'Stop scrolling.',
      '',
      '2',
      '00:00:02,500 --> 00:00:05,000',
      '<font color="#ffffff">This is</font>',
      'the hook',
      '',
      '3',
      '00:00:05,000 --> 00:00:07,000',
      'you need!',
      '',
      '',
    ].join('\r\n');
    expect(importTextFile(utf8(srt), 'Hook_v2.srt')).toEqual({ ok: true, title: 'Hook v2', body: 'Stop scrolling.\nThis is the hook you need!' });
  });

  it('recognises SRT by its cue structure under a text name', () => {
    const srt = '1\n00:00:00,000 --> 00:00:01,000\nשלום לכולם.\n\n2\n00:00:01,000 --> 00:00:02,000\nמה שלומכם?\n';
    expect(importTextFile(utf8(srt), 'subs.txt')).toEqual({ ok: true, title: 'subs', body: 'שלום לכולם.\nמה שלומכם?' });
  });

  it('imports a YouTube SBV file', () => {
    const sbv = '0:00:00.000,0:00:02.500\nHi there,\n\n0:00:02.500,0:00:05.000\n- this is a test.\n- Of captions.\n';
    expect(importTextFile(utf8(sbv), 'captions.sbv')).toEqual({ ok: true, title: 'captions', body: 'Hi there,\n- this is a test.\n- Of captions.' });
  });

  it('reports a caption file with no cue text as empty', () => {
    expect(importTextFile(utf8('WEBVTT\n\nNOTE nothing yet\n\n00:00:00.000 --> 00:00:01.000\n\n'), 'a.vtt')).toEqual({ ok: false, error: 'empty' });
    expect(importTextFile(utf8('1\r\n00:00:00,000 --> 00:00:01,000\r\n<i></i>\r\n'), 'a.srt')).toEqual({ ok: false, error: 'empty' });
  });

  it('keeps plain text that merely mentions a timecode or WEBVTT', () => {
    expect(importTextFile(utf8('At 00:00:01,000 --> 00:00:02,000 we cut.'), 'a.txt')).toMatchObject({ ok: true, body: 'At 00:00:01,000 --> 00:00:02,000 we cut.' });
    expect(importTextFile(utf8('WEBVTTX is not a header'), 'a.txt')).toMatchObject({ ok: true, body: 'WEBVTTX is not a header' });
  });

  it('strips caption extensions from the title', () => {
    expect(titleFromFileName('my-video.vtt')).toBe('my-video');
    expect(titleFromFileName('/sdcard/Subs/Episode_1.SRT')).toBe('Episode 1');
    expect(titleFromFileName('captions.sbv')).toBe('captions');
  });
});

// Bug: a setext H1 underline ('====='), code fence lines and Obsidian wikilinks were imported as
// script text, and a leftover '[[Page]]' then counted as a template blank in the editor stats.
describe('Markdown setext headings, code fences and wikilinks', () => {
  const note = [
    'My talk',
    '=======',
    '',
    'Start with [[Opening ideas]] and then [[Research/Sources|the sources]].',
    '![[diagram.png]]',
    '',
    '```js',
    'const x = 1;',
    '```',
    '',
    '~~~',
    'raw notes',
    '~~~',
    'Thanks for listening.',
  ].join('\n');

  it('imports an Obsidian-like note as spoken text only', () => {
    expect(importTextFile(utf8(note), 'talk.md')).toEqual({
      ok: true,
      title: 'talk',
      body: 'My talk\n\nStart with Opening ideas and then the sources.\n\nThanks for listening.',
    });
  });

  it('leaves no template blank behind', () => {
    const result = importTextFile(utf8(note), 'talk.md');
    expect(result.ok && unfilledBlanks(result.body)).toEqual([]);
  });

  it('drops a setext underline only right under a text line', () => {
    expect(stripMarkdown('Title\n===')).toBe('Title\n');
    expect(stripMarkdown('Title\n   ==  ')).toBe('Title\n');
    expect(stripMarkdown('\n===')).toBe('\n===');
    expect(stripMarkdown('a == b')).toBe('a == b');
    expect(stripMarkdown('Title\n    ===')).toBe('Title\n    ===');
  });

  it('drops a closed fenced block with its content, but keeps the text after an unclosed fence', () => {
    expect(stripMarkdown('a\n````\n```\nstill code\n````\nb')).toBe('a\nb');
    expect(stripMarkdown('a\n~~~ python\ncode\n~~~\nb')).toBe('a\nb');
    expect(stripMarkdown('a\n```\nkept words')).toBe('a\nkept words');
    expect(stripMarkdown('use ``` here')).toBe('use ``` here');
  });

  it('turns wikilinks into their visible text and drops embeds', () => {
    expect(stripMarkdown('See [[Page]] and [[Page|Alias]].')).toBe('See Page and Alias.');
    expect(stripMarkdown('![[photo.jpg|200]] after')).toBe(' after');
  });

  it('leaves .txt files unchanged', () => {
    expect(importTextFile(utf8('Title\n===\n[[Page]]'), 'a.txt')).toMatchObject({ ok: true, body: 'Title\n===\n[[Page]]' });
  });
});

// Review follow-up: SRT cues written without a blank line between them leaked the second cue's
// number and timecode into the script ('Hello 2 00:00:01,000 --> 00:00:02,000 World').
describe('SRT cues without blank lines between them', () => {
  it('drops every timing line and the cue number before it', () => {
    const srt = '1\n00:00:00,000 --> 00:00:01,000\nHello\n2\n00:00:01,000 --> 00:00:02,000\nWorld\n';
    expect(importTextFile(utf8(srt), 'a.srt')).toMatchObject({ ok: true, body: 'Hello World' });
  });

  it('keeps a spoken number that is not followed by a timing line', () => {
    const srt = '1\n00:00:00,000 --> 00:00:01,000\nTop\n3\n\n2\n00:00:01,000 --> 00:00:02,000\nreasons.\n';
    expect(importTextFile(utf8(srt), 'a.srt')).toMatchObject({ ok: true, body: 'Top 3 reasons.' });
  });
});

// Bug: Markdown import kept backslash escapes (and '\*not bold\*' then showed as emphasis), GFM
// task checkboxes, HTML comments, <br> tags, tables, ~~strikethrough~~ and reference definitions.
describe('Markdown escapes, tasks, comments, tables and references', () => {
  it('unescapes ASCII punctuation, keeping a backslash only where a bare * would become a mark', () => {
    expect(stripMarkdown('Say \\*not bold\\* here')).toBe('Say \\*not bold\\* here');
    expect(markSpans(stripMarkdown('Say \\*not bold\\* here')).map((s) => s.kind)).toEqual(['text']);
    expect(stripMarkdown('2 \\* 3 = 6, \\_x\\_, \\# not a heading')).toBe('2 * 3 = 6, _x_, # not a heading');
    expect(stripMarkdown('\\- not a bullet')).toBe('- not a bullet');
    expect(stripMarkdown('\\[[Page]] and \\[link\\](x)')).toBe('[[Page]] and [link](x)');
    expect(stripMarkdown('a\\\\b and C:\\Users')).toBe('a\\b and C:\\Users');
    expect(stripMarkdown('\\_\\_not bold\\_\\_ and \\*\\*no\\*\\*')).toBe('__not bold__ and **no**');
    expect(stripMarkdown('`a\\*b` stays')).toBe('a\\*b stays');
  });

  it('keeps real emphasis next to an escaped asterisk', () => {
    const out = stripMarkdown('**Bold** and \\*literal\\* and *mark*');
    expect(out).toBe('*Bold* and \\*literal\\* and *mark*');
    expect(markSpans(out).filter((s) => s.kind === 'emphasis').map((s) => out.slice(s.start, s.end))).toEqual(['Bold', 'mark']);
    expect(stripMarkdown('**a \\* b**')).toBe('a * b');
  });

  it('drops task checkboxes after a list marker', () => {
    expect(stripMarkdown('- [ ] Intro\n* [x] Hook\n+ [X] Outro\n1. [ ] First\n- [ ]')).toBe('Intro\nHook\nOutro\n1. First\n');
    expect(stripMarkdown('[ ] not in a list\n- [y] not a box')).toBe('[ ] not in a list\n[y] not a box');
  });

  it('drops HTML comments, also across lines, but not an unclosed one', () => {
    expect(stripMarkdown('Hello <!-- note --> world')).toBe('Hello  world');
    expect(stripMarkdown('One\n<!--\nhidden\nlines\n-->\nTwo')).toBe('One\nTwo');
    expect(stripMarkdown('Start <!-- a\nb --> end')).toBe('Start \n end');
    expect(stripMarkdown('a <!-- x --> b <!-- y --> c')).toBe('a  b  c');
    expect(stripMarkdown('Keep <!-- this\nand this')).toBe('Keep <!-- this\nand this');
    expect(stripMarkdown('a\n```\n<!-- code -->\n```\nb')).toBe('a\nb');
  });

  it('turns <br> tags into line breaks', () => {
    expect(stripMarkdown('one<br>two<br/>three<BR />four')).toBe('one\ntwo\nthree\nfour');
    expect(stripMarkdown('a \\<br> b')).toBe('a <br> b');
  });

  it('reads a table as its cell text, without the delimiter row', () => {
    const table = ['| Scene | Line |', '|:---|---:|', '| 1 | Hello there |', '| 2 | a \\| b |', '', 'After.'].join('\n');
    expect(stripMarkdown(table)).toBe(['Scene Line', '1 Hello there', '2 a | b', '', 'After.'].join('\n'));
    expect(stripMarkdown('A | B\n--- | ---\nx | y')).toBe('A B\nx y');
    expect(stripMarkdown('| a | | b |\n|---|---|---|')).toBe('a b');
    // Not a table: no delimiter row, or a rule without pipes.
    expect(stripMarkdown('this | that')).toBe('this | that');
    expect(stripMarkdown('a\n---\nb')).toBe('a\n\nb');
  });

  it('removes ~~strikethrough~~ marks and keeps the words', () => {
    expect(stripMarkdown('This is ~~old~~ new')).toBe('This is old new');
    expect(stripMarkdown('a ~ b ~~ c')).toBe('a ~ b ~~ c');
  });

  it('drops reference link definitions and keeps reference link text', () => {
    expect(stripMarkdown('See [the docs][1] and [this][].\n\n[1]: https://example.com\n  [this]: <https://x.y> "Title"')).toBe('See the docs and this.\n');
    expect(stripMarkdown('[^1]: A footnote stays')).toBe('[^1]: A footnote stays');
    expect(stripMarkdown('[note]: spoken words here')).toBe('[note]: spoken words here');
    // A speaker label is not a definition, and an undefined [label] stays (it may be a template blank).
    expect(stripMarkdown('[Host]: Hello.\n[Guest]: Hi!')).toBe('[Host]: Hello.\n[Guest]: Hi!');
    expect(stripMarkdown('Hi [Name][Company], see [docs].\n\n[docs]: ./docs.md')).toBe('Hi [Name][Company], see docs.\n');
  });

  it('imports a note with all of these as spoken text', () => {
    const note = ['# Plan', '<!-- draft -->', '- [ ] Say \\*hi\\*', '- [x] ~~Old~~ line<br>next', '', '| A | B |', '|---|---|', '| c | d |', '', '[1]: https://x.y'].join('\n');
    expect(importTextFile(utf8(note), 'plan.md')).toEqual({ ok: true, title: 'plan', body: 'Plan\nSay \\*hi\\*\nOld line\nnext\n\nA B\nc d' });
  });

  it('leaves .txt files unchanged', () => {
    const text = 'Say \\*x\\*\n- [ ] a <!-- c --> b<br>\n| A | B |\n|---|---|\n~~s~~\n[1]: https://x.y';
    expect(importTextFile(utf8(text), 'a.txt')).toMatchObject({ ok: true, body: text });
  });
});

// Bug: every cue line was joined with a space, so a Chinese or Japanese caption file imported as
// '我们今天讲 这个问题'; and numeric or named quote entities ('&#39;', '&quot;') stayed literal.
describe('caption import: no-space scripts and character references', () => {
  it('joins a Chinese SRT cue split without a space', () => {
    const srt = '1\n00:00:00,000 --> 00:00:01,000\n我们今天讲\n\n2\n00:00:01,000 --> 00:00:02,000\n这个问题\n';
    expect(importTextFile(utf8(srt), 'a.srt')).toMatchObject({ ok: true, body: '我们今天讲这个问题' });
  });

  it('joins the two lines of a Chinese SRT cue without a space', () => {
    const srt = '1\n00:00:00,000 --> 00:00:02,000\n我们今天\n讲这个问题\n';
    expect(importTextFile(utf8(srt), 'a.srt')).toMatchObject({ ok: true, body: '我们今天讲这个问题' });
  });

  it('joins Japanese WebVTT cues without a space and keeps the sentence break', () => {
    const vtt = 'WEBVTT\n\n00:00.000 --> 00:01.000\n今日は\n\n00:01.000 --> 00:02.000\nいい天気です。\n\n00:02.000 --> 00:03.000\n散歩しましょう\n';
    expect(importTextFile(utf8(vtt), 'a.vtt')).toMatchObject({ ok: true, body: '今日はいい天気です。\n散歩しましょう' });
  });

  it('still joins Latin and Hebrew cues with a space, and a CJK word next to Latin keeps its space', () => {
    const latin = '1\n00:00:00,000 --> 00:00:01,000\nHello\n\n2\n00:00:01,000 --> 00:00:02,000\nthere\n';
    expect(importTextFile(utf8(latin), 'a.srt')).toMatchObject({ ok: true, body: 'Hello there' });
    const hebrew = '1\n00:00:00,000 --> 00:00:01,000\nשלום\n\n2\n00:00:01,000 --> 00:00:02,000\nלכולם\n';
    expect(importTextFile(utf8(hebrew), 'a.srt')).toMatchObject({ ok: true, body: 'שלום לכולם' });
    const mixed = '1\n00:00:00,000 --> 00:00:01,000\n我们用\n\n2\n00:00:01,000 --> 00:00:02,000\nPython\n';
    expect(importTextFile(utf8(mixed), 'a.srt')).toMatchObject({ ok: true, body: '我们用 Python' });
  });

  it('decodes numeric, hex, quote and apostrophe references in caption files', () => {
    const srt = '1\n00:00:00,000 --> 00:00:01,000\nIt&#39;s &#x27;here&#x27;, &quot;now&quot; &apos;ok&apos;\n';
    expect(importTextFile(utf8(srt), 'a.srt')).toMatchObject({ ok: true, body: 'It\'s \'here\', "now" \'ok\'' });
  });

  it('decodes &amp; last, so an escaped reference stays literal', () => {
    const srt = '1\n00:00:00,000 --> 00:00:01,000\nWrite &amp;#39; and &amp;quot;\n';
    expect(importTextFile(utf8(srt), 'a.srt')).toMatchObject({ ok: true, body: 'Write &#39; and &quot;' });
  });

  it('decodes in one pass, so an "&" from a reference never starts another one', () => {
    const srt = '1\n00:00:00,000 --> 00:00:01,000\nWrite &#38;lt; and &#x26;amp; here\n';
    expect(importTextFile(utf8(srt), 'a.srt')).toMatchObject({ ok: true, body: 'Write &lt; and &amp; here' });
  });

  it('leaves references to invalid code points as written', () => {
    const srt = '1\n00:00:00,000 --> 00:00:01,000\nA &#0; B &#xD800; C &#x110000; D\n';
    expect(importTextFile(utf8(srt), 'a.srt')).toMatchObject({ ok: true, body: 'A &#0; B &#xD800; C &#x110000; D' });
  });

  it('does not decode references in a plain text file', () => {
    expect(importTextFile(utf8('It&#39;s &quot;fine&quot;'), 'a.txt')).toMatchObject({ ok: true, body: 'It&#39;s &quot;fine&quot;' });
  });
});

// Bug: the image, link and reference link label class ('[^\]]+') also matched '[' and a link target
// ran to the end of the line, so a .md line of many '[' (or '[a](' repeated) backtracked
// quadratically and froze Create > Import file for seconds.
describe('Markdown links on a line of unclosed brackets', () => {
  const timed = <T>(run: () => T): { value: T; ms: number } => {
    const start = Date.now();
    const value = run();
    return { value, ms: Date.now() - start };
  };

  it('still reads inline, image and reference links as their text', () => {
    expect(stripMarkdown('See [the site](https://x.y) and ![a cat](cat.png).')).toBe('See the site and a cat.');
    expect(stripMarkdown('[empty]() and [a](b) [c](d)')).toBe('empty and a c');
    expect(stripMarkdown('See [the docs][1].\n\n[1]: https://x.y')).toBe('See the docs.\n');
  });

  it('imports a line of 190,000 "[" quickly and keeps it', () => {
    const line = '['.repeat(190_000);
    const { value, ms } = timed(() => importTextFile(utf8(line), 'a.md'));
    expect(value).toEqual({ ok: true, title: 'a', body: line });
    expect(ms).toBeLessThan(2000);
  });

  it('imports "[a](" repeated 40,000 times quickly and keeps it', () => {
    const line = '[a]('.repeat(40_000);
    const { value, ms } = timed(() => importTextFile(utf8(line), 'a.md'));
    expect(value).toEqual({ ok: true, title: 'a', body: line });
    expect(ms).toBeLessThan(2000);
  });

  it('imports runs of "[[", "![", "[a][" and "![a](" quickly and keeps them', () => {
    for (const unit of ['[[', '![', '[a][', '![a](']) {
      const line = unit.repeat(Math.floor(190_000 / unit.length));
      const { value, ms } = timed(() => importTextFile(utf8(line), 'a.md'));
      expect(value).toEqual({ ok: true, title: 'a', body: line });
      expect(ms).toBeLessThan(2000);
    }
  });
});
