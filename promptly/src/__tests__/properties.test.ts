/* Randomized (property-based) tests for the pure logic users depend on most: captions, Voice Follow
 * matching, long-take audio chunking and pace learning. Each property must hold for any input,
 * including mixed Hebrew/English, emoji, empty text and extreme timings. A failure prints the
 * smallest input that breaks it; fix the code, then keep that input as a plain example test. */
import fc from 'fast-check';

import {
  capCueLines,
  correctWithScript,
  MAX_CUE_LINES,
  wrapCueLines,
  fixOverlaps,
  mergeWithNext,
  parseSrt,
  retimeCue,
  sanitizeCue,
  segmentWords,
  shiftAll,
  splitCue,
  toSrt,
  LANDSCAPE_SEGMENTATION,
  VERTICAL_SEGMENTATION,
  type Cue,
  type TimedWord,
} from '../features/captions/captions';
import { chunkByteRange, parseWavHeader, planChunks, wavHeader } from '../features/captions/longTake';
import { splitScript } from '../features/teleprompter/scrollModel';
import { MAX_LEARNED_WPM, MIN_LEARNED_WPM, estimateWpm, parseRateHistory } from '../features/teleprompter/speakingRate';
import { ScriptAligner } from '../features/voice-follow/aligner';
import { editDistance, tokenize, wordSimilarity } from '../features/voice-follow/text';

const RUNS = { numRuns: 300 };

// Words a creator might say or type: English, Hebrew, digits, punctuation, emoji.
const wordArb = fc.oneof(
  fc.constantFrom('hello', 'world', 'the', 'video', 'שלום', 'עולם', 'סרטון', '15', '1,000', 'don’t', 'well-known', '🎬', 'יום.', 'end!', 'so,'),
  fc.string({ minLength: 1, maxLength: 8 }).filter((s) => !/\s/.test(s)),
);

/** Words with increasing, non-negative times, as a recognizer reports them. */
const timedWordsArb = fc
  .array(fc.tuple(wordArb, fc.nat(800), fc.integer({ min: 1, max: 900 }), fc.constantFrom(0.9, 0.5, -1)), { maxLength: 60 })
  .map((parts) => {
    let t = 0;
    return parts.map(([text, gap, dur, confidence]): TimedWord => {
      const startMs = t + gap;
      const endMs = startMs + dur;
      t = endMs;
      return { text, startMs, endMs, confidence };
    });
  });

const cueTextArb = fc.array(wordArb, { minLength: 1, maxLength: 8 }).map((ws) => ws.join(' '));

/** Ordered, non-overlapping cues as the editor holds them. */
const cuesArb = fc.array(fc.tuple(cueTextArb, fc.nat(2000), fc.integer({ min: 100, max: 4000 })), { maxLength: 20 }).map((parts) => {
  let t = 0;
  return parts.map(([text, gap, dur], i): Cue => {
    const startMs = t + gap;
    t = startMs + dur;
    return { id: `c${i + 1}`, startMs, endMs: t, text };
  });
});

function assertOrderedNoOverlap(cues: Cue[]) {
  for (const c of cues) expect(c.endMs).toBeGreaterThan(c.startMs - 1);
  for (let i = 1; i < cues.length; i++) expect(cues[i]!.startMs).toBeGreaterThanOrEqual(cues[i - 1]!.endMs);
}

describe('captions (properties)', () => {
  it('segmentation keeps every word once, in order, in ordered non-overlapping cues', () => {
    fc.assert(
      fc.property(timedWordsArb, fc.constantFrom(VERTICAL_SEGMENTATION, LANDSCAPE_SEGMENTATION), (words, opts) => {
        const cues = segmentWords(words, opts);
        expect(cues.map((c) => c.text).join(' ')).toBe(words.map((w) => w.text).join(' '));
        assertOrderedNoOverlap(cues);
        for (const c of cues) if (c.words) expect(c.words.length).toBe(c.text.split(' ').length);
      }),
      RUNS,
    );
  });

  it('fixOverlaps always leaves ordered, non-overlapping cues', () => {
    const anyCues = fc.array(fc.tuple(fc.nat(100_000), fc.nat(5000), cueTextArb), { maxLength: 20 }).map((xs) =>
      xs.map(([s, d, text], i): Cue => ({ id: `c${i}`, startMs: s, endMs: s + d + 1, text })),
    );
    fc.assert(
      fc.property(anyCues, (cues) => {
        const fixed = fixOverlaps(cues);
        expect(fixed).toHaveLength(cues.length);
        assertOrderedNoOverlap(fixed);
      }),
      RUNS,
    );
  });

  it('SRT export and import round-trip text and times', () => {
    fc.assert(
      fc.property(cuesArb, (cues) => {
        const back = parseSrt(toSrt(cues));
        // Export writes cues longer than two lines as several cues (B79); cues that fit are unchanged.
        const written = capCueLines(cues);
        expect(back).toHaveLength(written.length);
        back.forEach((c, i) => {
          expect(c.startMs).toBe(written[i]!.startMs);
          expect(c.endMs).toBe(written[i]!.endMs);
          // An RLM may be added in front of right-to-left lines that start with a Latin word.
          expect(c.text.replace(/^‏/, '')).toBe(written[i]!.text.trim());
        });
      }),
      RUNS,
    );
  });

  it('splitting a cue and merging it back restores its text and span', () => {
    fc.assert(
      fc.property(cuesArb.filter((c) => c.length > 0), fc.nat(), fc.nat(), (cues, pick, at) => {
        const target = cues[pick % cues.length]!;
        const n = target.text.split(' ').length;
        if (n < 2) return;
        const atWord = 1 + (at % (n - 1));
        const split = splitCue(cues, target.id, atWord);
        expect(split).toHaveLength(cues.length + 1);
        assertOrderedNoOverlap(split);
        const merged = mergeWithNext(split, target.id);
        const back = merged.find((c) => c.id === target.id)!;
        // Any cue within the line cap (B79) can be merged back.
        if (wrapCueLines(target.text).length <= MAX_CUE_LINES) {
          expect(back.text).toBe(target.text);
          expect(back.startMs).toBe(target.startMs);
          expect(back.endMs).toBe(target.endMs);
        }
      }),
      RUNS,
    );
  });

  it('shifting never moves a cue before 0 or changes durations, and shifting back restores', () => {
    fc.assert(
      fc.property(cuesArb, fc.integer({ min: -20_000, max: 20_000 }), (cues, delta) => {
        const shifted = shiftAll(cues, delta);
        shifted.forEach((c, i) => {
          expect(c.startMs).toBeGreaterThanOrEqual(0);
          expect(c.endMs - c.startMs).toBe(cues[i]!.endMs - cues[i]!.startMs);
        });
        if (cues.length > 0) {
          const applied = shifted[0]!.startMs - cues[0]!.startMs;
          expect(shiftAll(shifted, -applied)).toEqual(cues);
        }
      }),
      RUNS,
    );
  });

  it('retiming a cue keeps it between its neighbours', () => {
    fc.assert(
      fc.property(cuesArb.filter((c) => c.length > 0), fc.nat(), fc.integer({ min: -5000, max: 200_000 }), fc.integer({ min: -5000, max: 200_000 }), (cues, pick, s, e) => {
        const id = cues[pick % cues.length]!.id;
        assertOrderedNoOverlap(retimeCue(cues, id, s, e));
      }),
      RUNS,
    );
  });

  it('script correction keeps the number of words and every timing', () => {
    fc.assert(
      fc.property(timedWordsArb, fc.array(wordArb, { maxLength: 40 }), (words, scriptWords) => {
        const out = correctWithScript(words, scriptWords.join(' '));
        expect(out).toHaveLength(words.length);
        out.forEach((w, i) => {
          expect(w.startMs).toBe(words[i]!.startMs);
          expect(w.endMs).toBe(words[i]!.endMs);
        });
      }),
      RUNS,
    );
  });

  it('saved cue JSON with broken word timing is cleaned, never trusted', () => {
    const rawCue = fc.record({
      id: fc.string(),
      startMs: fc.nat(10_000),
      endMs: fc.nat(10_000),
      text: cueTextArb,
      words: fc.option(fc.array(fc.record({ text: fc.string(), startMs: fc.double(), endMs: fc.double() })), { nil: undefined }),
    });
    fc.assert(
      fc.property(rawCue, (raw) => {
        const c = sanitizeCue(raw as Cue);
        if (c.words) {
          expect(c.words.length).toBe(c.text.split(' ').length);
          for (const w of c.words) expect(Number.isFinite(w.startMs) && Number.isFinite(w.endMs)).toBe(true);
        }
      }),
      RUNS,
    );
  });
});

describe('Voice Follow text and alignment (properties)', () => {
  const textArb = fc.oneof(fc.array(wordArb, { maxLength: 80 }).map((w) => w.join(' ')), fc.string({ maxLength: 200 }), fc.fullUnicodeString({ maxLength: 120 }));

  it('tokens point at increasing, in-bounds spans of the text', () => {
    fc.assert(
      fc.property(textArb, (text) => {
        let last = 0;
        for (const t of tokenize(text)) {
          expect(t.start).toBeGreaterThanOrEqual(last);
          expect(t.end).toBeGreaterThan(t.start);
          expect(t.end).toBeLessThanOrEqual(text.length);
          expect(t.norm.length).toBeGreaterThan(0);
          last = t.end;
        }
      }),
      RUNS,
    );
  });

  it('edit distance is a metric and similarity stays in 0..1', () => {
    const s = fc.string({ maxLength: 12 });
    fc.assert(
      fc.property(s, s, s, (a, b, c) => {
        expect(editDistance(a, a)).toBe(0);
        expect(editDistance(a, b)).toBe(editDistance(b, a));
        expect(editDistance(a, c)).toBeLessThanOrEqual(editDistance(a, b) + editDistance(b, c));
        expect(editDistance(a, b)).toBeLessThanOrEqual(Math.max(a.length, b.length));
        const sim = wordSimilarity(a, b);
        expect(sim).toBeGreaterThanOrEqual(0);
        expect(sim).toBeLessThanOrEqual(1);
      }),
      RUNS,
    );
  });

  it('the cursor always stays inside the script, whatever the recognizer says', () => {
    fc.assert(
      fc.property(textArb, fc.array(textArb, { maxLength: 15 }), (script, hypotheses) => {
        const a = new ScriptAligner(script);
        for (const h of hypotheses) {
          const r = a.update(h);
          expect(r.cursor).toBeGreaterThanOrEqual(-1);
          expect(r.cursor).toBeLessThan(Math.max(a.wordCount, 0) || 1);
          expect(r.confidence).toBeGreaterThanOrEqual(0);
          expect(r.confidence).toBeLessThanOrEqual(1);
          expect(r.charOffset).toBeGreaterThanOrEqual(0);
          expect(r.charOffset).toBeLessThanOrEqual(script.length);
        }
      }),
      RUNS,
    );
  });

  it('reading the script word by word moves forward only and reaches the end', () => {
    const scriptArb = fc.array(fc.constantFrom('alpha', 'bravo', 'charlie', 'delta', 'echo', 'שלום', 'עולם', 'מצלמה', 'קריאה', 'tango'), { minLength: 1, maxLength: 60 });
    fc.assert(
      fc.property(scriptArb, (words) => {
        const a = new ScriptAligner(words.join(' '));
        let prev = -1;
        // The recognizer's hypothesis grows word by word within one utterance.
        for (let i = 1; i <= words.length; i++) {
          const r = a.update(words.slice(0, i).join(' '));
          expect(r.cursor).toBeGreaterThanOrEqual(prev);
          prev = r.cursor;
        }
        expect(a.isComplete).toBe(true);
      }),
      { numRuns: 200 },
    );
  });
});

describe('long takes and pace (properties)', () => {
  it('audio chunks cover the whole take, in order, with bounded overlap', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 4 * 60 * 60 * 1000 }), (duration) => {
        const plans = planChunks(duration);
        expect(plans[0]!.startMs).toBe(0);
        expect(plans[plans.length - 1]!.endMs).toBe(duration);
        for (let i = 1; i < plans.length; i++) {
          expect(plans[i]!.startMs).toBeGreaterThan(plans[i - 1]!.startMs);
          expect(plans[i]!.startMs).toBeLessThanOrEqual(plans[i - 1]!.endMs);
        }
      }),
      RUNS,
    );
  });

  it('a WAV header round-trips and chunk byte ranges stay frame-aligned inside the data', () => {
    fc.assert(
      fc.property(
        fc.nat(50_000_000),
        fc.constantFrom(8000, 16000, 44100, 48000),
        fc.constantFrom(1, 2),
        fc.constantFrom(16, 24, 32),
        fc.integer({ min: 1, max: 600_000 }),
        (dataBytes, rate, channels, bits, duration) => {
          const frame = (channels * bits) / 8;
          const header = wavHeader(dataBytes, rate, channels, bits);
          const fmt = parseWavHeader(header, 44 + dataBytes);
          expect(fmt.sampleRate).toBe(rate);
          expect(fmt.dataBytes).toBe(dataBytes - (dataBytes % frame));
          for (const c of planChunks(duration)) {
            const r = chunkByteRange(c, fmt);
            expect((r.offset - fmt.dataOffset) % frame).toBe(0);
            expect(r.length % frame).toBe(0);
            expect(r.offset + r.length).toBeLessThanOrEqual(fmt.dataOffset + fmt.dataBytes);
          }
        },
      ),
      RUNS,
    );
  });

  it('a script split into lines joins back to the same text', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 300 }), (script) => {
        const chunks = splitScript(script);
        expect(chunks.map((c) => c.text).join('\n')).toBe(script);
        for (const c of chunks) expect(script.slice(c.start, c.end)).toBe(c.text);
      }),
      RUNS,
    );
  });

  it('stored pace history is never trusted: any JSON gives a valid, bounded estimate', () => {
    fc.assert(
      fc.property(fc.jsonValue(), (raw) => {
        const h = parseRateHistory(raw);
        const e = estimateWpm(h);
        if (e != null) {
          expect(e).toBeGreaterThanOrEqual(MIN_LEARNED_WPM);
          expect(e).toBeLessThanOrEqual(MAX_LEARNED_WPM);
        }
      }),
      RUNS,
    );
  });
});
