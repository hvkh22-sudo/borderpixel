/* Property tests for SRT export: structure, order, overlap and round trip through the parser. */
import fc from 'fast-check';

import { fixOverlaps, formatSrtTime, normalizeCueTexts, parseSrt, toSrt, updateCueText, type Cue } from '../captions';

const RUNS = { numRuns: 400 };
const MAX_MS = 100 * 3_600_000 - 1; // the SRT clock has two hour digits

/** Any text a saved cue can hold: typed (updateCueText), then collapsed and trimmed on save (normalizeCueTexts); '' when cleared. */
const cueText = fc
  .oneof(
    fc.string({ minLength: 1, maxLength: 40 }),
    fc.constantFrom('שלום עולם', 'Hello --> world', '1', '00:00:01,000', '‏RTL', 'end.\n\nnext', '🎬 take 2', 'مرحبا world', 'ni\u2006hao ', '你好\u3000世界', 'oui\u00A0!'),
  )
  .map((t) => normalizeCueTexts(updateCueText([{ id: 'x', startMs: 0, endMs: 1, text: '' }], 'x', t))[0]?.text ?? '');

/** Cues in any order, any length, possibly overlapping, possibly empty: what an edit session can leave. */
const anyCues = fc.array(fc.tuple(fc.integer({ min: 0, max: MAX_MS - 10_000 }), fc.integer({ min: 1, max: 10_000 }), cueText), { maxLength: 25 }).map((xs) =>
  xs.map(([s, d, text], i): Cue => ({ id: `c${i}`, startMs: s, endMs: s + d, text })),
);

const RLM = '‏';

describe('SRT export (properties)', () => {
  it('formats and parses every time on the SRT clock exactly', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: MAX_MS }), (ms) => {
        const s = formatSrtTime(ms);
        expect(s).toMatch(/^\d{2}:\d{2}:\d{2},\d{3}$/);
        const [cue] = parseSrt(`1\n${s} --> ${s}\nx\n`);
        expect(cue!.startMs).toBe(ms);
      }),
      RUNS,
    );
  });

  it('numbers blocks 1..n, skips empty cues and keeps one timing line per block', () => {
    fc.assert(
      fc.property(anyCues, (cues) => {
        const kept = cues.filter((c) => c.text.length > 0);
        const srt = toSrt(cues);
        if (kept.length === 0) return expect(srt).toBe('');
        const blocks = srt.trim().split('\n\n');
        expect(blocks).toHaveLength(kept.length);
        blocks.forEach((b, i) => {
          const lines = b.split('\n');
          expect(lines).toHaveLength(3);
          expect(lines[0]).toBe(String(i + 1));
          expect(lines[1]).toMatch(/^\d{2}:\d{2}:\d{2},\d{3} --> \d{2}:\d{2}:\d{2},\d{3}$/);
        });
      }),
      RUNS,
    );
  });

  it('round-trips text and times for any non-empty cue text, including RTL and arrows', () => {
    fc.assert(
      fc.property(anyCues, (cues) => {
        const kept = cues.filter((c) => c.text.length > 0);
        const back = parseSrt(toSrt(cues));
        expect(back).toHaveLength(kept.length);
        back.forEach((c, i) => {
          expect(c.startMs).toBe(kept[i]!.startMs);
          expect(c.endMs).toBe(kept[i]!.endMs);
          // toSrt may add one RLM in front of an RTL line that starts with a Latin word.
          const text = c.text.startsWith(RLM) && !kept[i]!.text.startsWith(RLM) ? c.text.slice(1) : c.text;
          expect(text).toBe(kept[i]!.text);
        });
      }),
      RUNS,
    );
  });

  it('after fixOverlaps, the exported file is in time order with no overlapping cues', () => {
    fc.assert(
      fc.property(anyCues, (cues) => {
        const back = parseSrt(toSrt(fixOverlaps(cues)));
        for (let i = 1; i < back.length; i++) {
          expect(back[i]!.startMs).toBeGreaterThanOrEqual(back[i - 1]!.startMs);
          expect(back[i]!.startMs).toBeGreaterThanOrEqual(back[i - 1]!.endMs);
        }
      }),
      RUNS,
    );
  });

  it('parses the same file with Windows line endings and extra blank lines', () => {
    fc.assert(
      fc.property(anyCues, (cues) => {
        const srt = toSrt(cues);
        const messy = `\r\n\r\n${srt.replace(/\n/g, '\r\n').replace(/\r\n\r\n/g, '\r\n\r\n\r\n')}\r\n\r\n`;
        expect(parseSrt(messy)).toEqual(parseSrt(srt));
      }),
      RUNS,
    );
  });
});
