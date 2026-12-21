import { countWords, estimateSpeakingSeconds, PAUSE_MARK_SECONDS, tokenize } from '../../voice-follow/text';
import { countPauses, hasMarks, insertPause, markSpans, styledPieces } from '../marks';

const kinds = (text: string) => markSpans(text).map((s) => [s.kind, text.slice(s.start, s.end)]);

describe('reading marks', () => {
  it('finds pauses and emphasis and covers the text exactly', () => {
    const text = 'Stop. // This is *the* trick, *really simple* // ok';
    expect(kinds(text)).toEqual([
      ['text', 'Stop. '],
      ['pause', '//'],
      ['text', ' This is '],
      ['markup', '*'],
      ['emphasis', 'the'],
      ['markup', '*'],
      ['text', ' trick, '],
      ['markup', '*'],
      ['emphasis', 'really simple'],
      ['markup', '*'],
      ['text', ' '],
      ['pause', '//'],
      ['text', ' ok'],
    ]);
    const spans = markSpans(text);
    expect(spans.map((s) => text.slice(s.start, s.end)).join('')).toBe(text);
    expect(hasMarks(text)).toBe(true);
    expect(countPauses(text)).toBe(2);
  });

  it('leaves URLs, math, bold markdown and loose asterisks alone', () => {
    for (const text of ['See https://example.com/a', '2 * 3 * 4', 'a ** b **', '**bold**', 'price*', '* bullet', 'a /// b', 'file/path']) {
      expect(kinds(text)).toEqual([['text', text]]);
      expect(hasMarks(text)).toBe(false);
    }
  });

  it('works in Hebrew and on an empty line', () => {
    expect(kinds('זה *חשוב* מאוד // נכון?').map(([k]) => k)).toEqual(['text', 'markup', 'emphasis', 'markup', 'text', 'pause', 'text']);
    expect(markSpans('')).toEqual([{ start: 0, end: 0, kind: 'text' }]);
  });

  it('finds emphasis in scripts written without spaces (Chinese, Japanese, Thai)', () => {
    for (const [text, before, word, after] of [
      ['这是*重要*的', '这是', '重要', '的'],
      ['これは*大事*です', 'これは', '大事', 'です'],
      ['นี่คือ*สำคัญ*มาก', 'นี่คือ', 'สำคัญ', 'มาก'],
    ] as const) {
      expect(kinds(text)).toEqual([
        ['text', before],
        ['markup', '*'],
        ['emphasis', word],
        ['markup', '*'],
        ['text', after],
      ]);
      expect(hasMarks(text)).toBe(true);
      // The stars render as markup (dimmed) like in Latin text, and the word is stressed.
      expect(styledPieces(text, 0).map((p) => p.kind)).toEqual(['text', 'markup', 'emphasis', 'markup', 'text']);
    }
  });

  it('keeps asterisks between Latin letters or digits plain, next to an unspaced script too', () => {
    for (const text of ['a*b*c', '2*3*4', '字*b*c', 'a*字*b', '๒*๓*๔', '这是2*3*4']) {
      expect(kinds(text)).toEqual([['text', text]]);
      expect(hasMarks(text)).toBe(false);
    }
  });

  it('splits pieces at the spoken boundary, inside a mark too', () => {
    const text = 'a *big* deal';
    expect(styledPieces(text, 4)).toEqual([
      { text: 'a ', kind: 'text', spoken: true },
      { text: '*', kind: 'markup', spoken: true },
      { text: 'b', kind: 'emphasis', spoken: true },
      { text: 'ig', kind: 'emphasis', spoken: false },
      { text: '*', kind: 'markup', spoken: false },
      { text: ' deal', kind: 'text', spoken: false },
    ]);
    expect(styledPieces(text, 0).every((p) => !p.spoken)).toBe(true);
    expect(styledPieces(text, text.length).every((p) => p.spoken)).toBe(true);
    expect(styledPieces(text, 5).map((p) => p.text).join('')).toBe(text);
  });

  it('is invisible to Voice Follow tokens and word counts', () => {
    const plain = 'This is the trick, really simple ok';
    const marked = 'This is *the* trick, // *really simple* // ok';
    expect(tokenize(marked).map((t) => t.norm)).toEqual(tokenize(plain).map((t) => t.norm));
    expect(countWords(marked)).toBe(countWords(plain));
  });
});

describe('pause marks in the editor and estimates', () => {
  it('inserts a spaced pause at the cursor or over a selection', () => {
    expect(insertPause('Hello world', 5)).toEqual({ text: 'Hello // world', cursor: 8 });
    expect(insertPause('Hello world', 6)).toEqual({ text: 'Hello // world', cursor: 9 });
    expect(insertPause('', 0)).toEqual({ text: '//', cursor: 2 });
    expect(insertPause('Hello', 5)).toEqual({ text: 'Hello //', cursor: 8 });
    expect(insertPause('Hello big world', 6, 9)).toEqual({ text: 'Hello // world', cursor: 8 });
    expect(insertPause('abc', 99)).toEqual({ text: 'abc //', cursor: 6 });
  });

  it('adds a beat per pause to the spoken estimate', () => {
    const words = Array.from({ length: 150 }, () => 'word').join(' ');
    expect(estimateSpeakingSeconds(words, 150)).toBe(60);
    const paused = `${words} // // // //`;
    expect(estimateSpeakingSeconds(paused, 150)).toBe(Math.round(60 + 4 * PAUSE_MARK_SECONDS));
  });
});

/* Added after mutation testing (docs/testing/mutation-2026-12-08.md). */
describe('marks at the edges', () => {
  it('sees a mark at the very start of the text', () => {
    expect(hasMarks('// pause first')).toBe(true);
    expect(hasMarks('*Stop* scrolling')).toBe(true);
    expect(hasMarks('no marks here')).toBe(false);
  });

  it('spaces a pause by any whitespace, a newline included', () => {
    expect(insertPause('line\nnext', 5).text).toBe('line\n// next');
    expect(insertPause('line\tnext', 4).text).toBe('line //\tnext');
    expect(insertPause('ab', 1)).toEqual({ text: 'a // b', cursor: 5 });
  });
});

// Code review 2026-12-09 #6: a `//` inside emphasis is shown as text, so it is not a pause.
describe('pause count matches what is shown', () => {
  it('skips a // inside emphasis', () => {
    expect(countPauses('*a // b*')).toBe(0);
    expect(countPauses('*a // b* then // go')).toBe(1);
    expect(countPauses('plain // one // two')).toBe(2);
    expect(countPauses('https://x.y')).toBe(0);
  });
});

// Bug: an escaped asterisk ('\*', as Markdown import keeps it) still opened or closed an emphasis
// mark, so 'Say \*not bold\* here' was styled as emphasis.
describe('escaped asterisks', () => {
  it('never opens or closes an emphasis mark', () => {
    for (const text of ['Say \\*not bold\\* here', '\\*word*', '*word\\*', 'a \\*b\\* c']) {
      expect(kinds(text)).toEqual([['text', text]]);
      expect(hasMarks(text)).toBe(false);
    }
  });

  it('leaves real marks next to an escaped one', () => {
    expect(kinds('\\* and *real*')).toEqual([
      ['text', '\\* and '],
      ['markup', '*'],
      ['emphasis', 'real'],
      ['markup', '*'],
    ]);
  });
});

// Bug: a pause inserted at the edge of an emphasis mark ('*the key point //*', iOS leaves the caret
// at the end of a tapped word) put a space just inside an asterisk, so the mark was lost and both
// asterisks showed raw. The pause now goes beside the mark.
describe('pause next to an emphasis mark', () => {
  const text = 'Remember *the key point* today';
  const open = text.indexOf('*');
  const close = text.lastIndexOf('*');
  const pauses = (t: string) => markSpans(t).filter((s) => s.kind === 'pause').length;
  const emphasis = (t: string) => kinds(t).filter(([k]) => k === 'emphasis').map(([, s]) => s);

  it('goes after the mark when the caret is just before the closing asterisk', () => {
    const out = insertPause(text, close);
    expect(out.text).toBe('Remember *the key point* // today');
    expect(out.text.slice(0, out.cursor)).toBe('Remember *the key point* //');
    expect(emphasis(out.text)).toEqual(['the key point']);
    expect(pauses(out.text)).toBe(1);
  });

  it('goes before the mark when the caret is just after the opening asterisk', () => {
    const out = insertPause(text, open + 1);
    expect(out.text).toBe('Remember // *the key point* today');
    expect(out.text.slice(0, out.cursor)).toBe('Remember // ');
    expect(emphasis(out.text)).toEqual(['the key point']);
    expect(pauses(out.text)).toBe(1);
  });

  it('follows the half the caret is in when it is in the middle of the mark', () => {
    expect(insertPause(text, text.indexOf('the') + 2).text).toBe('Remember // *the key point* today');
    expect(insertPause(text, text.indexOf('point') + 2).text).toBe('Remember *the key point* // today');
  });

  it('keeps a selection inside the mark and puts the pause beside it', () => {
    const p = text.indexOf('point');
    const after = insertPause(text, p, p + 5);
    expect(after).toEqual({ text: 'Remember *the key point* // today', cursor: 'Remember *the key point* //'.length });
    const t = text.indexOf('the');
    expect(insertPause(text, t, t + 3).text).toBe('Remember // *the key point* today');
    expect(insertPause(text, open + 1, close).text).toBe('Remember *the key point* // today');
  });

  it('leaves carets on the asterisks themselves and text without marks as before', () => {
    expect(insertPause(text, open).text).toBe('Remember // *the key point* today');
    expect(insertPause(text, close + 1).text).toBe('Remember *the key point* // today');
    expect(insertPause('Remember the key point today', close - 1)).toEqual({
      text: 'Remember the key point // today',
      cursor: 'Remember the key point //'.length,
    });
    expect(insertPause('a * b * c', 4).text).toBe('a * // b * c');
  });
});
