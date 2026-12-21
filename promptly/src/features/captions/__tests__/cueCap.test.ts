/* B79: very long cues are split so none is longer than MAX_CUE_LINES lines of about CUE_LINE_CHARS characters. */
import fc from 'fast-check';

import { burnInPayload } from '../burnIn';
import {
  capCueLines,
  canMergeWithNext,
  CUE_LINE_CHARS,
  cueHasWordTiming,
  MAX_CUE_CHARS,
  MAX_CUE_LINES,
  parseSrt,
  segmentWords,
  toSrt,
  wrapCueLines,
  type Cue,
  type TimedWord,
} from '../captions';

const RUNS = { numRuns: 300 };
const chars = (s: string) => Array.from(s).length;
const squash = (s: string) => s.replace(/\s+/g, '');

/** A cue as it may be stored: from older builds (no cap), hand edits, or a recognizer token without spaces. */
function timedCue(text: string, startMs = 0, wordMs = 300): Cue {
  const tokens = text.split(' ');
  return {
    id: 'c1',
    startMs,
    endMs: startMs + tokens.length * wordMs,
    text,
    words: tokens.map((w, i) => ({ text: w, startMs: startMs + i * wordMs, endMs: startMs + i * wordMs + wordMs - 50 })),
  };
}

describe('wrapCueLines', () => {
  it('wraps at word boundaries within the line length', () => {
    const lines = wrapCueLines('the quick brown fox jumps over the lazy dog and keeps running');
    expect(lines.every((l) => chars(l) <= CUE_LINE_CHARS)).toBe(true);
    expect(lines.join(' ')).toBe('the quick brown fox jumps over the lazy dog and keeps running');
    expect(lines).toHaveLength(3);
  });

  it('breaks a word longer than a line inside the word, keeping combining marks with their letter', () => {
    expect(wrapCueLines('x'.repeat(CUE_LINE_CHARS * 2 + 3))).toEqual(['x'.repeat(CUE_LINE_CHARS), 'x'.repeat(CUE_LINE_CHARS), 'xxx']);
    // Hebrew with points: a mark (U+05B8) right at the break moves to the next line with its letter.
    const pointed = 'ש'.repeat(CUE_LINE_CHARS - 1) + 'בָ' + 'ש'.repeat(5);
    const lines = wrapCueLines(pointed);
    expect(lines.join('')).toBe(pointed);
    expect(/^\p{M}/u.test(lines[1]!)).toBe(false);
    // Emoji are never cut in half.
    const emoji = '🎬'.repeat(CUE_LINE_CHARS + 2);
    expect(wrapCueLines(emoji).join('')).toBe(emoji);
    expect(wrapCueLines(emoji).map(chars)).toEqual([CUE_LINE_CHARS, 2]);
  });

  it('returns no lines for an empty cue', () => {
    expect(wrapCueLines('   ')).toEqual([]);
  });
});

describe('capCueLines', () => {
  it('leaves cues that fit untouched (same array)', () => {
    const cues: Cue[] = [
      { id: 'c1', startMs: 0, endMs: 1000, text: 'short' },
      { id: 'c2', startMs: 1000, endMs: 2000, text: 'x'.repeat(CUE_LINE_CHARS) + ' ' + 'y'.repeat(CUE_LINE_CHARS) },
    ];
    expect(capCueLines(cues)).toBe(cues);
  });

  it('splits a 120-character cue saved by an older build into cues of at most two lines, keeping its timing', () => {
    const text = 'This is a very long caption that an older build allowed and that would grow past the edge of the video frame';
    expect(text.length).toBeGreaterThan(100);
    const out = capCueLines([{ id: 'c1', startMs: 1000, endMs: 7000, text }]);
    expect(out.length).toBeGreaterThan(1);
    for (const c of out) expect(wrapCueLines(c.text).length).toBeLessThanOrEqual(MAX_CUE_LINES);
    expect(out.map((c) => c.text).join(' ')).toBe(text);
    expect(out[0]!.startMs).toBe(1000);
    expect(out.at(-1)!.endMs).toBe(7000);
    for (let i = 1; i < out.length; i++) expect(out[i]!.startMs).toBe(out[i - 1]!.endMs);
    expect(out[0]!.id).toBe('c1');
    expect(new Set(out.map((c) => c.id)).size).toBe(out.length);
  });

  it('splits a word-timed cue exactly where the next part’s first word starts, and keeps word timing', () => {
    const cue = timedCue('one two three four five six seven eight nine ten eleven twelve thirteen fourteen', 2000);
    const out = capCueLines([cue]);
    expect(out.length).toBe(2);
    expect(out.every(cueHasWordTiming)).toBe(true);
    const firstOfSecond = out[1]!.words![0]!;
    expect(out[1]!.startMs).toBe(firstOfSecond.startMs);
    expect(out[0]!.endMs).toBe(firstOfSecond.startMs);
    expect([...out[0]!.words!, ...out[1]!.words!]).toEqual(cue.words);
  });

  it('hard-splits a single token with no spaces (no word timing can survive inside a word)', () => {
    const token = 'z'.repeat(150);
    const out = capCueLines([timedCue(token, 0, 3000)]);
    expect(out.map((c) => c.text).join('')).toBe(token);
    expect(out.every((c) => chars(c.text) <= MAX_CUE_CHARS)).toBe(true);
    expect(out.some((c) => c.words)).toBe(false);
  });

  it('gives new parts ids that no other cue uses', () => {
    const long = 'word '.repeat(40).trim();
    const out = capCueLines([
      { id: 'c1', startMs: 0, endMs: 9000, text: long },
      { id: 'c2', startMs: 9000, endMs: 10000, text: 'ok' },
      { id: 'c3', startMs: 10000, endMs: 11000, text: 'ok' },
    ]);
    expect(new Set(out.map((c) => c.id)).size).toBe(out.length);
    expect(out.at(-1)!.id).toBe('c3');
  });
});

/** Whether `b` right after `a` starts in the middle of a user-perceived character (a grapheme). */
function cutsGrapheme(a: string, b: string): boolean {
  if (/^[\p{M}\u200D\uFE0F\u0E33\u0EB3\u{1F3FB}-\u{1F3FF}]/u.test(b) || a.endsWith('\u200D')) return true;
  const riBefore = (/[\u{1F1E6}-\u{1F1FF}]+$/u.exec(a)?.[0] ?? '').length / 2;
  return riBefore % 2 === 1 && /^[\u{1F1E6}-\u{1F1FF}]/u.test(b);
}
const noCuts = (parts: string[]) => parts.every((p, i) => i === 0 || !cutsGrapheme(parts[i - 1]!, p));

describe('line breaks never cut a grapheme', () => {
  const kana = (n: number) => 'あ'.repeat(n);

  it('keeps emoji modifiers, ZWJ sequences, flags, variation selectors and Thai SARA AM with their character', () => {
    expect(wrapCueLines(kana(27) + '👏🏽')).toEqual([kana(27), '👏🏽']);
    expect(wrapCueLines(kana(27) + '🇯🇵')).toEqual([kana(27), '🇯🇵']);
    expect(wrapCueLines(kana(27) + '🇯🇵🇺🇸')).toEqual([kana(27), '🇯🇵🇺🇸']);
    // Between two flags is a boundary.
    expect(wrapCueLines(kana(26) + '🇯🇵🇺🇸')).toEqual([kana(26) + '🇯🇵', '🇺🇸']);
    expect(wrapCueLines('a'.repeat(26) + '👩\u200D💻')).toEqual(['a'.repeat(26), '👩\u200D💻']);
    expect(wrapCueLines('a'.repeat(27) + '❤\uFE0F')).toEqual(['a'.repeat(27), '❤\uFE0F']);
    expect(wrapCueLines('ก'.repeat(27) + 'ทำ')).toEqual(['ก'.repeat(27), 'ทำ']);
  });

  it('capping keeps graphemes intact (the save, the editor overlay, SRT and burn-in all cap)', () => {
    for (const tail of ['👏🏽', '🇯🇵']) {
      const text = `OK ${kana(27)}${tail}`;
      const out = capCueLines([{ id: 'c1', startMs: 0, endMs: 2000, text }]);
      expect(squash(out.map((c) => c.text).join(''))).toBe(squash(text));
      expect(noCuts(out.map((c) => c.text))).toBe(true);
      expect(out.some((c) => c.text.includes(tail))).toBe(true);
      const long = kana(55) + tail;
      const capped = capCueLines([{ id: 'c1', startMs: 0, endMs: 2000, text: long }]);
      expect(capped.map((c) => c.text).join('')).toBe(long);
      expect(noCuts(capped.map((c) => c.text))).toBe(true);
      for (const c of capped) expect(noCuts(wrapCueLines(c.text))).toBe(true);
    }
  });
});

describe('capping leaves no tiny tail cue', () => {
  it('a 57-character spaceless cue (the field allows 57) is split evenly, not into 56 + one glyph', () => {
    const han = '我们今天讲一个故事真'.repeat(6).slice(0, 57);
    expect(chars(han)).toBe(MAX_CUE_CHARS);
    const out = capCueLines([{ id: 'c1', startMs: 0, endMs: 2800, text: han }]);
    expect(out.map((c) => c.text).join('')).toBe(han);
    expect(out).toHaveLength(2);
    for (const c of out) {
      expect(chars(c.text)).toBeGreaterThanOrEqual(20);
      expect(c.endMs - c.startMs).toBeGreaterThanOrEqual(900);
      expect(wrapCueLines(c.text).length).toBeLessThanOrEqual(MAX_CUE_LINES);
    }
  });

  it('a run in a no-space script starts on the current line, so a short word before it does not push one glyph to a third line', () => {
    const text = `OK ${'あ'.repeat(29)}`;
    expect(wrapCueLines(text)).toEqual([`OK ${'あ'.repeat(25)}`, 'あ'.repeat(4)]);
    const cues: Cue[] = [{ id: 'c1', startMs: 0, endMs: 2000, text }];
    expect(capCueLines(cues)).toBe(cues);
  });

  it('a long Latin token (a URL) still starts on a new line', () => {
    expect(wrapCueLines(`see ${'x'.repeat(40)}`)).toEqual(['see', 'x'.repeat(CUE_LINE_CHARS), 'x'.repeat(12)]);
  });
});

describe('the cap where captions leave the editor', () => {
  const long: Cue = { id: 'c1', startMs: 0, endMs: 6000, text: 'a long caption '.repeat(8).trim() };

  it('SRT export never writes a cue longer than two lines', () => {
    const parsed = parseSrt(toSrt([long]));
    expect(parsed.length).toBeGreaterThan(1);
    for (const c of parsed) expect(wrapCueLines(c.text).length).toBeLessThanOrEqual(MAX_CUE_LINES);
    expect(parsed[0]!.startMs).toBe(0);
    expect(parsed.at(-1)!.endMs).toBe(6000);
  });

  it('burn-in never draws a cue longer than two lines', () => {
    const { cues } = burnInPayload([long], 'clean', 'lower', false);
    expect(cues.length).toBeGreaterThan(1);
    for (const c of cues) expect(wrapCueLines(c.text).length).toBeLessThanOrEqual(MAX_CUE_LINES);
  });

  it('a merge is refused when the result would need a third line', () => {
    const cues: Cue[] = [
      { id: 'a', startMs: 0, endMs: 1000, text: 'fifteen-letters fifteen-letters' },
      { id: 'b', startMs: 1000, endMs: 2000, text: 'fifteen-letters' },
    ];
    expect(chars(`${cues[0]!.text} ${cues[1]!.text}`)).toBeLessThanOrEqual(MAX_CUE_CHARS);
    expect(wrapCueLines(`${cues[0]!.text} ${cues[1]!.text}`).length).toBe(3);
    expect(canMergeWithNext(cues, 'a')).toBe(false);
  });
});

// ---------- Properties ----------

const word = fc.oneof(
  { weight: 6, arbitrary: fc.stringMatching(/^[a-zA-Z]{1,12}[.,!?]?$/) },
  { weight: 2, arbitrary: fc.constantFrom('שלום', 'עוֹלָם', 'مرحبا', 'café', '🎬', 'naïve', '42', 'e̊') },
  { weight: 1, arbitrary: fc.stringMatching(/^[a-z]{20,90}$/) }, // a URL-like run without spaces
);
const cueText = fc.array(word, { minLength: 1, maxLength: 40 }).map((ws) => ws.join(' '));

describe('capCueLines (properties)', () => {
  it('every part fits in two lines and the cap, the text is kept and the timing is contiguous', () => {
    fc.assert(
      fc.property(cueText, fc.integer({ min: 0, max: 3_600_000 }), fc.integer({ min: 1, max: 60_000 }), fc.boolean(), (text, start, dur, timed) => {
        const cue: Cue = timed ? { ...timedCue(text, start, Math.max(1, Math.floor(dur / text.split(' ').length))) } : { id: 'c1', startMs: start, endMs: start + dur, text };
        const out = capCueLines([cue]);
        for (const c of out) {
          expect(wrapCueLines(c.text).length).toBeLessThanOrEqual(MAX_CUE_LINES);
          expect(chars(c.text)).toBeLessThanOrEqual(MAX_CUE_CHARS);
          expect(c.startMs).toBeLessThanOrEqual(c.endMs);
          if (c.words) expect(cueHasWordTiming(c)).toBe(true);
        }
        expect(squash(out.map((c) => c.text).join(''))).toBe(squash(text));
        expect(out[0]!.startMs).toBe(cue.startMs);
        expect(out.at(-1)!.endMs).toBe(cue.endMs);
        for (let i = 1; i < out.length; i++) expect(out[i]!.startMs).toBe(out[i - 1]!.endMs);
        // A cue long enough to share out is never given an empty slot of time.
        if (cue.endMs - cue.startMs >= out.length * 10) for (const c of out) expect(c.endMs).toBeGreaterThan(c.startMs);
        expect(new Set(out.map((c) => c.id)).size).toBe(out.length);
        // Capping capped cues changes nothing.
        expect(capCueLines(out)).toBe(out);
      }),
      RUNS,
    );
  });

  it('segmentation never produces a cue past the cap, even for very long recognizer tokens', () => {
    fc.assert(
      fc.property(fc.array(word, { minLength: 1, maxLength: 80 }), (ws) => {
        let t = 0;
        const timed: TimedWord[] = ws.map((w) => {
          const tw = { text: w, startMs: t, endMs: t + 300, confidence: 0.9 };
          t += 320;
          return tw;
        });
        const cues = segmentWords(timed);
        for (const c of cues) expect(wrapCueLines(c.text).length).toBeLessThanOrEqual(MAX_CUE_LINES);
        expect(squash(cues.map((c) => c.text).join(''))).toBe(squash(ws.join('')));
        for (let i = 1; i < cues.length; i++) expect(cues[i]!.startMs).toBeGreaterThanOrEqual(cues[i - 1]!.endMs);
      }),
      RUNS,
    );
  });
});
