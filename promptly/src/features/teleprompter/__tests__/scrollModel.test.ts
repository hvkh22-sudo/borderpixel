import {
  buildChunkedLineIndex,
  buildLineIndex,
  lineAtY,
  lineOnReadingLine,
  splitScript,
  splitRenderChunks,
  RENDER_CHUNK_MAX_CHARS,
  timedStep,
  frameDeltaMs,
  MAX_FRAME_MS,
  clampWpm,
  followAnimationMs,
  lineForChar,
  maxScroll,
  pixelsPerSecond,
  remapOffset,
  scrollOffsetForChar,
  timedWordCount,
} from '../scrollModel';
import { markSpans } from '../marks';

const lines = [
  { text: 'Hello world, ', y: 0, height: 40 },
  { text: 'this is a ', y: 40, height: 40 },
  { text: 'teleprompter.', y: 80, height: 40 },
];

describe('scrollModel', () => {
  const index = buildLineIndex(lines);

  it('indexes line starts and content height', () => {
    expect(index.starts).toEqual([0, 13, 23]);
    expect(index.contentHeight).toBe(120);
  });

  it('finds the line for a character', () => {
    expect(lineForChar(index, 0)).toBe(0);
    expect(lineForChar(index, 12)).toBe(0);
    expect(lineForChar(index, 13)).toBe(1);
    expect(lineForChar(index, 500)).toBe(2);
    expect(lineForChar(buildLineIndex([]), 3)).toBe(-1);
  });

  it('places the active line on the reading line and clamps at the top', () => {
    // Line 2 center = 100; reading line at 30% of 200 = 60 → offset 40.
    expect(scrollOffsetForChar(index, 25, 200, 0.3)).toBe(40);
    expect(scrollOffsetForChar(index, 0, 200, 0.3)).toBe(0);
  });

  it('uses the renderer\'s scroll range (last line on the reading line), not topPad beyond it', () => {
    // Renderer: topPad = viewport * readingLine, and offsets run 0..contentHeight.
    const viewport = 400;
    const topPad = viewport * 0.3;
    expect(maxScroll(index, viewport, 0.3, topPad)).toBe(index.contentHeight);
    for (let c = 0; c <= 40; c++) expect(scrollOffsetForChar(index, c, viewport, 0.3, topPad)).toBeLessThanOrEqual(index.contentHeight);
    // Generic inset: the bottom of the content may reach the reading line, no further.
    expect(maxScroll(index, 200, 0.3, 0)).toBe(60);
  });

  it('computes timed velocity from WPM', () => {
    // 120px for 6 words = 20px/word; 150 wpm = 2.5 words/s → 50 px/s
    expect(pixelsPerSecond(120, 6, 150)).toBe(50);
    expect(pixelsPerSecond(0, 6, 150)).toBe(0);
  });

  it('times a script with no words by its whitespace-separated pieces, so Timed mode still scrolls', () => {
    expect(timedWordCount('One two three', 3)).toBe(3);
    expect(timedWordCount('🎉🎉🎉\n👋❤️👨‍👩‍👧', 0)).toBe(2);
    expect(timedWordCount('// // //', 0)).toBe(3);
    expect(timedWordCount('   \n ', 0)).toBe(1);
    expect(pixelsPerSecond(120, timedWordCount('🎉🎉🎉\n👋❤️👨‍👩‍👧', 0), 150)).toBeGreaterThan(0);
  });

  it('clamps WPM to supported steps', () => {
    expect(clampWpm(10)).toBe(60);
    expect(clampWpm(147)).toBe(150);
    expect(clampWpm(999)).toBe(260);
  });

  it('scales follow animation duration with distance', () => {
    expect(followAnimationMs(0, 40)).toBe(220);
    expect(followAnimationMs(40, 40)).toBe(280);
    expect(followAnimationMs(4000, 40)).toBe(700);
  });

  describe('chunked layout (one <Text> per hard line)', () => {
    const script = 'Hello world, this is\n\nteleprompter.';
    const chunks = splitScript(script);

    it('splits at newlines, keeping script offsets', () => {
      expect(chunks).toEqual([
        { start: 0, end: 20, text: 'Hello world, this is' },
        { start: 21, end: 21, text: '' },
        { start: 22, end: 35, text: 'teleprompter.' },
      ]);
      expect(splitScript('')).toEqual([]);
      expect(splitScript('a\n')).toEqual([
        { start: 0, end: 1, text: 'a' },
        { start: 2, end: 2, text: '' },
      ]);
    });

    const layouts = [
      { y: 0, lines: [{ text: 'Hello world, ', y: 0, height: 40 }, { text: 'this is', y: 40, height: 40 }] },
      { y: 80, lines: [{ text: ' ', y: 0, height: 40 }] },
      { y: 120, lines: [{ text: 'teleprompter.', y: 0, height: 40 }] },
    ];

    it('waits until every chunk reported position and lines', () => {
      expect(buildChunkedLineIndex(chunks, [layouts[0]!, { y: 80 }, layouts[2]!])).toBeNull();
      expect(buildChunkedLineIndex(chunks, layouts.slice(0, 2))).toBeNull();
    });

    it('matches the single-text index geometry', () => {
      const idx = buildChunkedLineIndex(chunks, layouts)!;
      // Same lines a single <Text> would report (newlines folded into line ends).
      const single = buildLineIndex([
        { text: 'Hello world, ', y: 0, height: 40 },
        { text: 'this is\n', y: 40, height: 40 },
        { text: '\n', y: 80, height: 40 },
        { text: 'teleprompter.', y: 120, height: 40 },
      ]);
      expect(idx.starts).toEqual(single.starts);
      expect(idx.contentHeight).toBe(single.contentHeight);
      for (let c = 0; c <= script.length; c++) {
        expect(scrollOffsetForChar(idx, c, 400, 0.3, 120)).toBe(scrollOffsetForChar(single, c, 400, 0.3, 120));
      }
    });

    it('finds the line under a tap with a binary search', () => {
      const idx = buildChunkedLineIndex(chunks, layouts)!;
      expect(lineAtY(idx, 0)).toBe(0);
      expect(lineAtY(idx, 79.9)).toBe(1);
      expect(lineAtY(idx, 100)).toBe(2);
      expect(lineAtY(idx, 159)).toBe(3);
      expect(lineAtY(idx, 160)).toBe(-1);
      expect(lineAtY(idx, -1)).toBe(-1);
    });

    it('finds the line on the reading line, also past the end or between lines', () => {
      const idx = buildChunkedLineIndex(chunks, layouts)!;
      expect(lineOnReadingLine(idx, 0)).toBe(0);
      expect(lineOnReadingLine(idx, 79.9)).toBe(1);
      expect(lineOnReadingLine(idx, 140)).toBe(3);
      // Dragged to the very end (the offset can reach the content height): the last line.
      expect(lineOnReadingLine(idx, 160)).toBe(3);
      expect(lineOnReadingLine(idx, 500)).toBe(3);
      expect(lineOnReadingLine(idx, -1)).toBe(0);
    });

    it('builds a 5,000-line index quickly', () => {
      const many = Array.from({ length: 2500 }, (_, i) => `paragraph ${i} with some words`);
      const big = splitScript(many.join('\n'));
      const lay = big.map((c, i) => ({ y: i * 80, lines: [{ text: c.text.slice(0, 10), y: 0, height: 40 }, { text: c.text.slice(10), y: 40, height: 40 }] }));
      const t0 = performance.now();
      const idx = buildChunkedLineIndex(big, lay)!;
      expect(idx.lines).toHaveLength(5000);
      expect(performance.now() - t0).toBeLessThan(50);
      expect(lineForChar(idx, big[1234]!.start + 12)).toBe(2469);
    });
  });

  describe('render chunks (long lines without line breaks)', () => {
    // Bug hunt 2026-12-20: the fallback cut stepped back past the closing `*` into the span.
    it('a mark that ends exactly at the chunk limit stays whole (no sentence or space cut in reach)', () => {
      const { hasMarks } = require('../marks') as typeof import('../marks');
      const script = 'あ'.repeat(595) + '「*強調*」' + 'あ'.repeat(100);
      expect(script.indexOf('*強調*') + '*強調*'.length).toBe(RENDER_CHUNK_MAX_CHARS);
      const chunks = splitRenderChunks(script);
      expect(chunks.map((c) => c.text).join('')).toBe(script);
      expect(chunks.filter((c) => c.text.includes('*強調*'))).toHaveLength(1);
      expect(chunks.some((c) => hasMarks(c.text))).toBe(true);
      for (const c of chunks) expect(c.text.length).toBeLessThanOrEqual(RENDER_CHUNK_MAX_CHARS);
    });

    const MAX = RENDER_CHUNK_MAX_CHARS;
    const contiguous = (script: string) => {
      const chunks = splitRenderChunks(script);
      for (const c of chunks) {
        expect(script.slice(c.start, c.end)).toBe(c.text);
        expect(c.text.length).toBeLessThanOrEqual(MAX);
      }
      return chunks;
    };
    const sentences = (n: number, words = 12) =>
      Array.from({ length: n }, (_, i) => `${Array.from({ length: words }, (_, w) => `word${(i * words + w) % 97}`).join(' ')}.`).join(' ');

    it('leaves ordinary hard lines exactly as splitScript does', () => {
      const script = 'Hello world, this is\n\nteleprompter.\n' + 'x '.repeat(MAX / 2 - 1);
      expect(splitRenderChunks(script)).toEqual(splitScript(script));
      expect(splitRenderChunks('')).toEqual([]);
    });

    it('splits a long paragraph after a sentence end, keeping every character and offset', () => {
      const para = sentences(200);
      const chunks = contiguous(para);
      expect(chunks.length).toBeGreaterThan(para.length / MAX);
      expect(chunks.map((c) => c.text).join('')).toBe(para);
      // Every soft break follows a sentence end and its space; the next chunk starts on a word.
      for (const c of chunks.slice(0, -1)) expect(c.text).toMatch(/\. $/);
      for (const c of chunks.slice(1)) expect(c.text).toMatch(/^word/);
    });

    it('keeps the hard lines around a long one, and their newlines, untouched', () => {
      const script = `Intro\n${sentences(100)}\n\nOutro`;
      const chunks = contiguous(script);
      expect(chunks[0]).toEqual({ start: 0, end: 5, text: 'Intro' });
      expect(chunks.at(-1)).toEqual({ start: script.length - 5, end: script.length, text: 'Outro' });
      expect(chunks.at(-2)).toEqual({ start: script.length - 6, end: script.length - 6, text: '' });
      // Soft chunks are contiguous; only hard lines skip their newline.
      for (let i = 1; i < chunks.length; i++) expect(chunks[i]!.start - chunks[i - 1]!.end).toBeLessThanOrEqual(1);
      expect(chunks.filter((c, i) => i > 0 && c.start === chunks[i - 1]!.end + 1)).toHaveLength(3);
    });

    it('falls back to a space when no sentence ends in reach', () => {
      const para = Array.from({ length: 900 }, (_, i) => `w${i}`).join(' ');
      const chunks = contiguous(para);
      expect(chunks.length).toBeGreaterThan(1);
      for (const c of chunks.slice(0, -1)) expect(c.text).toMatch(/ $/);
      expect(chunks.map((c) => c.text).join('')).toBe(para);
    });

    it('never cuts inside an emphasis mark', () => {
      const emph = `*${'stress these words '.repeat(5).trim()}*`;
      const para = Array.from({ length: 60 }, (_, i) => (i % 3 === 0 ? emph : `plain words here number ${i}`)).join(' ');
      const chunks = contiguous(para);
      expect(chunks.length).toBeGreaterThan(1);
      for (const c of chunks) {
        const stars = (c.text.match(/\*/g) ?? []).length;
        expect(stars % 2).toBe(0);
      }
    });

    it('splits text without spaces (Chinese, Japanese) after its punctuation, else between characters', () => {
      const zh = '这是一个很长的句子没有空格'.repeat(10) + '。';
      const para = zh.repeat(20);
      const chunks = contiguous(para);
      expect(chunks.length).toBeGreaterThan(1);
      for (const c of chunks.slice(0, -1)) expect(c.text.endsWith('。')).toBe(true);
      const noPunct = '字'.repeat(MAX * 3);
      expect(contiguous(noPunct).map((c) => c.text.length)).toEqual([MAX, MAX, MAX]);
    });

    it('a cut between characters never changes how reading marks parse', () => {
      const kinds = (text: string) => markSpans(text).flatMap((s) => Array.from({ length: s.end - s.start }, () => s.kind));
      for (const line of [
        `${'a'.repeat(MAX)}*b*-${'c'.repeat(MAX)}`, // `*` after a letter is no mark in the whole line
        `${'x'.repeat(MAX - 6)}https://${'y'.repeat(MAX)}`, // `//` after `:` is a URL, not a pause
      ]) {
        const chunks = contiguous(line);
        expect(chunks.flatMap((c) => kinds(c.text))).toEqual(kinds(line));
      }
    });

    it('never cuts inside an emphasis mark in text without spaces (Chinese)', () => {
      // 19 characters a unit: the hard cut at MAX falls between 非 and 常, inside the stars.
      const unit = '这是一个很长的句子*非常重要*没有空格';
      const line = unit.repeat(80);
      const emphasisCount = (text: string) => markSpans(text).filter((s) => s.kind === 'emphasis').length;
      expect(emphasisCount(line)).toBe(80);
      const chunks = contiguous(line);
      expect(chunks.length).toBeGreaterThan(1);
      for (const c of chunks) expect((c.text.match(/\*/g) ?? []).length % 2).toBe(0);
      expect(chunks.reduce((n, c) => n + emphasisCount(c.text), 0)).toBe(80);
    });

    it('never splits a surrogate pair or a combining mark from its letter', () => {
      const emoji = '😀'.repeat(MAX);
      for (const c of contiguous(emoji)) expect(c.text.length % 2).toBe(0);
      const hebrew = 'שָׁ'.repeat(MAX);
      for (const c of contiguous(hebrew).slice(1)) expect(c.text).toMatch(/^ש/u);
    });

    // Bug hunt 2026-12-21: a run of combining marks longer than half a chunk made the fallback walk
    // back to one character past the chunk start, so every later chunk was a single mark (each its own
    // <Text> on its own line) and a large paste froze Record/Prepare.
    describe('long runs of combining marks', () => {
      const MARK_RE = /^\p{M}/u;
      const covering = (script: string) => {
        const chunks = splitRenderChunks(script);
        expect(chunks.map((c) => c.text).join('')).toBe(script);
        for (let i = 0; i < chunks.length; i++) {
          const c = chunks[i]!;
          expect(script.slice(c.start, c.end)).toBe(c.text);
          expect(c.text.length).toBeGreaterThan(0);
          if (i > 0) expect(c.start).toBe(chunks[i - 1]!.end);
        }
        return chunks;
      };

      it('splits one letter with 2,000 marks into a few chunks, not one per mark', () => {
        const line = 'Z' + '\u0336'.repeat(2000);
        const chunks = covering(line);
        expect(chunks.length).toBeLessThanOrEqual(Math.ceil(line.length / MAX) + 1);
        expect(chunks[0]!.text.length).toBeGreaterThan(1);
      });

      it('ends a chunk after a mark run rather than starting the next chunk on a mark', () => {
        const line = 'Z' + '\u0336'.repeat(650) + 'b'.repeat(700);
        const chunks = covering(line);
        expect(chunks.length).toBeGreaterThan(1);
        expect(chunks.filter((c) => MARK_RE.test(c.text))).toEqual([]);
        expect(chunks[0]!.text).toBe('Z' + '\u0336'.repeat(650));
      });

      it('splits a 100,000-mark line into few chunks', () => {
        const line = 'a' + '\u0301'.repeat(100_000);
        const chunks = covering(line);
        expect(chunks.length).toBeLessThanOrEqual(Math.ceil(line.length / MAX) + 1);
      });

      it('never splits a surrogate pair inside a long run of astral combining marks', () => {
        const line = 'a' + '\u{1D167}'.repeat(1000); // MUSICAL SYMBOL COMBINING TREMOLO-1, two code units
        const chunks = covering(line);
        expect(chunks.length).toBeLessThanOrEqual(Math.ceil(line.length / MAX) + 1);
        expect(chunks.filter((c) => /^[\uDC00-\uDFFF]/.test(c.text))).toEqual([]);
      });
    });

    // Bug hunt 2026-12-22: the between-characters fallback only kept combining marks and surrogate
    // pairs whole, so a long unspaced line could be cut before Thai/Lao SARA AM, around a ZWJ, inside a
    // flag or before a skin-tone modifier; each chunk is its own <Text>, so the halves never shape together.
    describe('graphemes at the between-characters cut', () => {
      const EXTEND_START = /^[\p{M}\u200D\uFE00-\uFE0F\u0E33\u0EB3\uDC00-\uDFFF\u{1F3FB}-\u{1F3FF}\u{E0020}-\u{E007F}]/u;
      const RI = /^[\u{1F1E6}-\u{1F1FF}]$/u;
      const graphemeSafe = (script: string) => {
        const chunks = contiguous(script);
        expect(chunks.length).toBeGreaterThan(1);
        expect(chunks.map((c) => c.text).join('')).toBe(script);
        for (let i = 1; i < chunks.length; i++) expect(chunks[i]!.start).toBe(chunks[i - 1]!.end);
        for (const c of chunks.slice(1)) expect(c.text).not.toMatch(EXTEND_START);
        for (const c of chunks.slice(0, -1)) expect(c.text.endsWith('\u200D')).toBe(false);
        // Regional indicators pair up from the start of a run: a cut must leave an even count before it.
        for (const c of chunks.slice(0, -1)) {
          const before = Array.from(script.slice(0, c.end));
          let n = 0;
          while (n < before.length && RI.test(before[before.length - 1 - n]!)) n++;
          if (RI.test(String.fromCodePoint(script.codePointAt(c.end)!))) expect(n % 2).toBe(0);
        }
        return chunks;
      };
      // Every prefix length puts the hard cut at each position inside the repeated unit.
      const shifted = (unit: string, count: number) =>
        Array.from({ length: unit.length + 1 }, (_, p) => 'a'.repeat(p) + unit.repeat(count));

      it('never cuts before Thai or Lao SARA AM', () => {
        for (const line of [...shifted('กำ', 700), ...shifted('ກຳ', 700)]) graphemeSafe(line);
      });

      it('never splits a flag in a long run of flags', () => {
        for (const line of shifted('🇯🇵🇺🇸', 300)) graphemeSafe(line);
      });

      it('never cuts around the ZWJ of an emoji sequence', () => {
        for (const line of [...shifted('👨‍👩‍👧‍👦', 120), ...shifted('👩‍💻', 300)]) graphemeSafe(line);
      });

      it('never cuts before a skin-tone modifier, variation selector or tag', () => {
        const england = '🏴\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}';
        for (const line of [...shifted('👋🏽', 400), ...shifted('❤️', 700), ...shifted(england, 120)]) graphemeSafe(line);
      });
    });

    it('maps characters to lines across soft chunks like the single-text index', () => {
      const para = sentences(60);
      const chunks = splitRenderChunks(para);
      // Each chunk reports two lines of half its text.
      const layouts = chunks.map((c, i) => {
        const h = Math.ceil(c.text.length / 2);
        return { y: i * 80, lines: [{ text: c.text.slice(0, h), y: 0, height: 40 }, { text: c.text.slice(h), y: 40, height: 40 }] };
      });
      const idx = buildChunkedLineIndex(chunks, layouts)!;
      const single = buildLineIndex(layouts.flatMap((l) => l.lines.map((x) => ({ ...x, y: l.y + x.y }))));
      expect(idx.starts).toEqual(single.starts);
      for (let c = 0; c <= para.length; c += 7) {
        expect(scrollOffsetForChar(idx, c, 400, 0.3, 120)).toBe(scrollOffsetForChar(single, c, 400, 0.3, 120));
      }
    });
  });

  it('timed step leaves the offset alone while a restart/jump animation runs', () => {
    expect(timedStep(100, 50, 16, 1000, true)).toBeNull();
    expect(timedStep(100, 50, 20, 1000, false)).toBe(101);
    // Long frames are capped (64 ms) and the result clamps to the end.
    expect(timedStep(100, 1000, 500, 1000, false)).toBe(164);
    expect(timedStep(990, 1000, 64, 1000, false)).toBe(1000);
  });
});

describe('frameDeltaMs (timed scroll time step from frame timestamps)', () => {
  it('integrates nothing on the first frame after start, resume or re-registration', () => {
    // No previous timestamp: not a guessed 16 ms, whatever the display rate.
    expect(frameDeltaMs(1000, null)).toBe(0);
  });

  it('uses the real time between frames (120 Hz, 60 Hz, a skipped frame)', () => {
    expect(frameDeltaMs(1008.3, 1000)).toBeCloseTo(8.3);
    expect(frameDeltaMs(1016.7, 1000)).toBeCloseTo(16.7);
    expect(frameDeltaMs(1033.4, 1000)).toBeCloseTo(33.4);
  });

  it('caps a long gap so a hitch does not jump the script', () => {
    expect(MAX_FRAME_MS).toBe(64);
    expect(frameDeltaMs(1500, 1000)).toBe(MAX_FRAME_MS);
  });

  it('never runs backwards', () => {
    expect(frameDeltaMs(990, 1000)).toBe(0);
  });

  it('pause then resume does not integrate the paused gap', () => {
    // Frames while playing advance by real deltas; a pause clears the previous timestamp, so the
    // first frame after resume (seconds later) integrates nothing.
    let last: number | null = null;
    let total = 0;
    for (const ts of [0, 16, 32, 48]) {
      total += frameDeltaMs(ts, last);
      last = ts;
    }
    expect(total).toBe(48);
    last = null; // paused
    for (const ts of [5000, 5016]) {
      total += frameDeltaMs(ts, last);
      last = ts;
    }
    expect(total).toBe(64);
  });
});

describe('remapOffset (reflow keeps the reading position on the same text)', () => {
  // Portrait: 4 lines of 10 chars, 40px each. Landscape: 2 lines of 20 chars, 30px each.
  const text = 'aaaaaaaaa bbbbbbbbb ccccccccc ddddddddd ';
  const narrow = buildLineIndex([0, 1, 2, 3].map((i) => ({ text: text.slice(i * 10, i * 10 + 10), y: i * 40, height: 40 })));
  const wide = buildLineIndex([0, 1].map((i) => ({ text: text.slice(i * 20, i * 20 + 20), y: i * 30, height: 30 })));

  it('maps the reading line to the same characters in the new layout', () => {
    // Start of line 3 ("ccc…", char 20) → start of the second wide line.
    expect(remapOffset(narrow, wide, 80)).toBe(30);
    // Halfway through "ddd…" (char 35) → 3/4 through the second wide line.
    expect(remapOffset(narrow, wide, 140)).toBeCloseTo(52.5);
    // And back.
    expect(remapOffset(wide, narrow, 30)).toBe(80);
  });

  it('never lands past the end of the shorter content', () => {
    expect(remapOffset(narrow, wide, narrow.contentHeight)).toBe(wide.contentHeight);
    expect(remapOffset(narrow, wide, 10_000)).toBe(wide.contentHeight);
    expect(remapOffset(narrow, wide, 0)).toBe(0);
  });

  it('handles spacing between chunks and empty layouts', () => {
    const gapped = buildLineIndex([
      { text: 'aaaaaaaaa ', y: 0, height: 40 },
      { text: 'bbbbbbbbb ', y: 60, height: 40 },
    ]);
    const flat = buildLineIndex([{ text: 'aaaaaaaaa bbbbbbbbb ', y: 0, height: 30 }]);
    // 10px into the 20px gap after "aaa…" → just past the end of the single line.
    expect(remapOffset(gapped, flat, 50)).toBe(30);
    expect(remapOffset(buildLineIndex([]), flat, 50)).toBe(30);
  });
});
