import type { RecognizedSegment } from '../captions';
import {
  chunkByteRange,
  detectPrematureEnd,
  mergeChunkResults,
  offsetSegments,
  parseWavHeader,
  planChunks,
  wavDurationMs,
  wavHeader,
} from '../longTake';

const seg = (text: string, startMs: number, endMs: number): RecognizedSegment => ({ text, startMs, endMs, confidence: 0.9 });

describe('planChunks', () => {
  it('keeps short takes in one part', () => {
    expect(planChunks(30_000)).toEqual([{ index: 0, startMs: 0, endMs: 30_000 }]);
    expect(planChunks(52_000)).toHaveLength(1);
    expect(planChunks(0)).toEqual([]);
  });

  it('splits a 10-minute take into ~50 s parts with 1 s overlap covering everything', () => {
    const plans = planChunks(600_000);
    expect(plans.length).toBe(13);
    expect(plans[0]).toEqual({ index: 0, startMs: 0, endMs: 50_000 });
    expect(plans[1]).toEqual({ index: 1, startMs: 49_000, endMs: 99_000 });
    for (let i = 1; i < plans.length; i++) expect(plans[i - 1]!.endMs - plans[i]!.startMs).toBe(1_000);
    expect(plans[plans.length - 1]!.endMs).toBe(600_000);
  });

  it('folds a tiny tail into the last part instead of recognizing 2 s alone', () => {
    const plans = planChunks(100_000);
    expect(plans.map((p) => [p.startMs, p.endMs])).toEqual([
      [0, 50_000],
      [49_000, 100_000],
    ]);
  });
});

describe('offsetSegments', () => {
  it('moves part-relative times onto the take timeline', () => {
    expect(offsetSegments([seg('hi', 100, 400)], 49_000)).toEqual([seg('hi', 49_100, 49_400)]);
  });
});

describe('mergeChunkResults', () => {
  it('cuts overlaps at the midpoint so each word appears once', () => {
    const a = { startMs: 0, endMs: 50_000, segments: [seg('one', 48_000, 48_400), seg('two', 49_100, 49_400), seg('three', 49_600, 49_900)] };
    // Part 2 starts at 49 s and re-hears "two" and "three" with slightly different timing.
    const b = { startMs: 49_000, endMs: 99_000, segments: [seg('two', 49_120, 49_420), seg('three', 49_620, 49_950), seg('four', 50_500, 50_800)] };
    const out = mergeChunkResults([b, a]);
    expect(out.map((s) => s.text)).toEqual(['one', 'two', 'three', 'four']);
    // Midpoint is 49.5 s: "two" from part 1, "three" from part 2.
    expect(out[1]!.startMs).toBe(49_100);
    expect(out[2]!.startMs).toBe(49_620);
  });

  it('drops a word repeated right across the cut', () => {
    const a = { startMs: 0, endMs: 50_000, segments: [seg('hello', 49_200, 49_480)] };
    const b = { startMs: 49_000, endMs: 99_000, segments: [seg('Hello,', 49_510, 49_800), seg('world', 50_000, 50_300)] };
    expect(mergeChunkResults([a, b]).map((s) => s.text)).toEqual(['hello', 'world']);
  });

  it('keeps genuine repeats that are far apart', () => {
    const a = { startMs: 0, endMs: 50_000, segments: [seg('no', 48_000, 48_200)] };
    const b = { startMs: 49_000, endMs: 99_000, segments: [seg('no', 52_000, 52_200)] };
    expect(mergeChunkResults([a, b])).toHaveLength(2);
  });

  it('passes a single part through unchanged', () => {
    const only = [seg('a', 0, 100), seg('b', 200, 300)];
    expect(mergeChunkResults([{ startMs: 0, endMs: 1000, segments: only }])).toEqual(only);
  });
});

describe('detectPrematureEnd', () => {
  it('reports the uncovered tail when recognition stopped early', () => {
    expect(detectPrematureEnd([seg('a', 0, 10_000), seg('b', 50_000, 58_000)], 300_000)).toEqual({ startMs: 58_000, endMs: 300_000, reason: 'stopped_early' });
  });
  it('accepts a normal trailing pause', () => {
    expect(detectPrematureEnd([seg('a', 0, 118_000)], 120_000)).toBeNull();
    expect(detectPrematureEnd([], 120_000)).toBeNull();
  });
});

describe('WAV helpers', () => {
  const fmt16k = (dataBytes: number) => {
    const header = wavHeader(dataBytes, 16_000);
    return parseWavHeader(header, 44 + dataBytes);
  };

  it('writes and parses a canonical PCM header', () => {
    const f = fmt16k(32_000);
    expect(f).toEqual({ sampleRate: 16_000, channels: 1, bitsPerSample: 16, dataOffset: 44, dataBytes: 32_000 });
    expect(wavDurationMs(f)).toBe(1000);
  });

  it('skips extra chunks before data and trusts file size for streamed headers', () => {
    const base = wavHeader(0, 8000);
    const list = new Uint8Array([0x4c, 0x49, 0x53, 0x54, 4, 0, 0, 0, 1, 2, 3, 4]); // "LIST" + 4 bytes
    const bytes = new Uint8Array(base.length + list.length);
    bytes.set(base.slice(0, 36), 0);
    bytes.set(list, 36);
    bytes.set(base.slice(36), 36 + list.length);
    const f = parseWavHeader(bytes, bytes.length + 16_000);
    expect(f.dataOffset).toBe(56);
    expect(f.dataBytes).toBe(16_000);
  });

  it('trusts the header size when the file size is unknown, and keeps whole frames', () => {
    // handle.size can be null; transcription passes 0 then.
    expect(parseWavHeader(wavHeader(32_000, 16_000), 0).dataBytes).toBe(32_000);
    // A truncated file with an odd byte count is cut to whole 16-bit frames.
    expect(parseWavHeader(wavHeader(0, 16_000), 44 + 1001).dataBytes).toBe(1000);
  });

  it('rejects non-WAV input', () => {
    expect(() => parseWavHeader(new Uint8Array(44))).toThrow('Not a WAV file');
  });

  it('maps a part to a frame-aligned byte range', () => {
    const f = fmt16k(600_000 * 32);
    expect(chunkByteRange({ index: 1, startMs: 49_000, endMs: 99_000 }, f)).toEqual({ offset: 44 + 49_000 * 32, length: 50_000 * 32 });
    // Clamped to the data that exists.
    expect(chunkByteRange({ index: 0, startMs: 590_000, endMs: 700_000 }, f).length).toBe(10_000 * 32);
  });
});

describe('planChunks boundaries', () => {
  it('keeps a take up to one part plus both overlaps in a single part', () => {
    // 10 s parts with 3 s overlap: up to 16 s is one part, even though the tail would be 6 s.
    expect(planChunks(16_000, 10_000, 3_000)).toEqual([{ index: 0, startMs: 0, endMs: 16_000 }]);
    expect(planChunks(16_001, 10_000, 3_000)).toEqual([
      { index: 0, startMs: 0, endMs: 10_000 },
      { index: 1, startMs: 7_000, endMs: 16_001 },
    ]);
  });

  it('folds a tail shorter than 5 s into the last part, and keeps a 5 s tail as its own range', () => {
    expect(planChunks(54_999)).toEqual([{ index: 0, startMs: 0, endMs: 54_999 }]);
    expect(planChunks(55_000)).toEqual([
      { index: 0, startMs: 0, endMs: 50_000 },
      { index: 1, startMs: 49_000, endMs: 55_000 },
    ]);
  });
});

describe('mergeChunkResults boundaries', () => {
  const partA = (...segments: RecognizedSegment[]) => ({ startMs: 0, endMs: 50_000, segments });
  const partB = (...segments: RecognizedSegment[]) => ({ startMs: 49_000, endMs: 99_000, segments });

  it('drops what the next part heard before the cut, even when it differs from the previous part', () => {
    // Part 2 misheard a word in the overlap that part 1 did not report at all.
    const out = mergeChunkResults([partA(seg('x', 48_000, 48_400)), partB(seg('y', 49_100, 49_300), seg('z', 50_000, 50_300))]);
    expect(out.map((s) => s.text)).toEqual(['x', 'z']);
  });

  it('gives a segment centred exactly on the cut to the later part', () => {
    // The cut is at 49.5 s; both segments are centred on it.
    const out = mergeChunkResults([partA(seg('one', 48_000, 48_400), seg('edge', 49_400, 49_600)), partB(seg('edge', 49_410, 49_590), seg('four', 50_500, 50_800))]);
    expect(out.map((s) => [s.text, s.startMs])).toEqual([
      ['one', 48_000],
      ['edge', 49_410],
      ['four', 50_500],
    ]);
  });

  it('does not cut parts that only touch', () => {
    // No overlap, so nothing is trimmed, even a segment that runs a little past its part's end.
    const a = { startMs: 0, endMs: 10_000, segments: [seg('late', 9_900, 10_300)] };
    const b = { startMs: 10_000, endMs: 20_000, segments: [seg('early', 9_700, 10_100), seg('next', 11_000, 11_200)] };
    expect(mergeChunkResults([a, b]).map((s) => s.text)).toEqual(['late', 'early', 'next']);
  });

  it('orders each part’s segments by time', () => {
    const out = mergeChunkResults([{ startMs: 0, endMs: 10_000, segments: [seg('b', 2_000, 2_200), seg('a', 1_000, 1_200), seg('c', 3_000, 3_200)] }]);
    expect(out.map((s) => s.text)).toEqual(['a', 'b', 'c']);
  });

  it('de-duplicates only real words repeated less than 400 ms apart', () => {
    // Punctuation-only segments normalize to nothing: never treated as the same word.
    const dots = mergeChunkResults([partA(seg('…', 49_200, 49_400)), partB(seg('…', 49_600, 49_700))]);
    expect(dots).toHaveLength(2);
    // Exactly 400 ms apart: a genuine repeat, kept.
    const far = mergeChunkResults([partA(seg('so', 49_000, 49_100)), partB(seg('so', 49_500, 49_600))]);
    expect(far.map((s) => s.startMs)).toEqual([49_000, 49_500]);
    const near = mergeChunkResults([partA(seg('so', 49_000, 49_100)), partB(seg('so', 49_499, 49_600))]);
    expect(near.map((s) => s.startMs)).toEqual([49_000]);
  });
});

describe('detectPrematureEnd boundary', () => {
  it('reports a gap only when the tail is longer than the slack', () => {
    expect(detectPrematureEnd([seg('a', 0, 117_000)], 120_000)).toBeNull();
    expect(detectPrematureEnd([seg('a', 0, 116_999.4)], 120_000)).toEqual({ startMs: 116_999, endMs: 120_000, reason: 'stopped_early' });
    // The latest end counts, not the last segment in the list.
    expect(detectPrematureEnd([seg('a', 0, 119_000), seg('b', 1_000, 2_000)], 120_000)).toBeNull();
  });
});

describe('wavHeader layout', () => {
  it('writes the canonical little-endian PCM fields', () => {
    const b = wavHeader(1_000, 48_000, 2, 16);
    const v = new DataView(b.buffer);
    const ascii = (at: number) => String.fromCharCode(...b.slice(at, at + 4));
    expect(b).toHaveLength(44);
    expect([ascii(0), ascii(8), ascii(12), ascii(36)]).toEqual(['RIFF', 'WAVE', 'fmt ', 'data']);
    expect(v.getUint32(4, true)).toBe(36 + 1_000); // RIFF size
    expect(v.getUint32(16, true)).toBe(16); // fmt chunk size
    expect(v.getUint16(20, true)).toBe(1); // PCM
    expect(v.getUint16(22, true)).toBe(2); // channels
    expect(v.getUint32(24, true)).toBe(48_000); // sample rate
    expect(v.getUint32(28, true)).toBe(48_000 * 4); // byte rate
    expect(v.getUint16(32, true)).toBe(4); // block align
    expect(v.getUint16(34, true)).toBe(16); // bits per sample
    expect(v.getUint32(40, true)).toBe(1_000); // data size
  });

  it('round-trips through the parser for mono 8-bit and stereo 24-bit', () => {
    expect(parseWavHeader(wavHeader(800, 8_000, 1, 8), 844)).toEqual({ sampleRate: 8_000, channels: 1, bitsPerSample: 8, dataOffset: 44, dataBytes: 800 });
    const f = parseWavHeader(wavHeader(6 * 44_100, 44_100, 2, 24), 0);
    expect(f).toEqual({ sampleRate: 44_100, channels: 2, bitsPerSample: 24, dataOffset: 44, dataBytes: 6 * 44_100 });
    expect(wavDurationMs(f)).toBe(1000);
    const header = new DataView(wavHeader(0, 44_100, 2, 24).buffer);
    expect(header.getUint32(28, true)).toBe(44_100 * 6);
    expect(header.getUint16(32, true)).toBe(6);
  });
});

describe('parseWavHeader errors and chunk walking', () => {
  const fourcc = (s: string) => [...s].map((c) => c.charCodeAt(0));
  const u32 = (n: number) => [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff];
  const u16 = (n: number) => [n & 0xff, (n >>> 8) & 0xff];
  const fmtChunk = (channels = 1, sampleRate = 16_000, bits = 16, size = 16) => [
    ...fourcc('fmt '),
    ...u32(size),
    ...u16(1),
    ...u16(channels),
    ...u32(sampleRate),
    ...u32((sampleRate * channels * bits) / 8),
    ...u16((channels * bits) / 8),
    ...u16(bits),
  ];
  const riff = (...chunks: number[][]) => new Uint8Array([...fourcc('RIFF'), ...u32(0), ...fourcc('WAVE'), ...chunks.flat()]);
  const dataChunk = (size: number) => [...fourcc('data'), ...u32(size)];

  it('rejects input that is not RIFF/WAVE', () => {
    expect(() => parseWavHeader(new Uint8Array(fourcc('RIFF')))).toThrow('Not a WAV file');
    const avi = riff(fmtChunk(), dataChunk(0));
    avi.set(fourcc('AVI '), 8);
    expect(() => parseWavHeader(avi)).toThrow('Not a WAV file');
    const rifx = riff(fmtChunk(), dataChunk(0));
    rifx.set(fourcc('RIFX'), 0);
    expect(() => parseWavHeader(rifx)).toThrow('Not a WAV file');
  });

  it('rejects a truncated or too small fmt chunk', () => {
    expect(() => parseWavHeader(riff(fmtChunk().slice(0, 20)))).toThrow('WAV fmt chunk truncated');
    expect(() => parseWavHeader(riff(fmtChunk(1, 16_000, 16, 14), dataChunk(0)))).toThrow('WAV fmt chunk truncated');
  });

  it('rejects formats it cannot split into frames', () => {
    for (const [channels, rate, bits] of [
      [0, 16_000, 16],
      [1, 0, 16],
      [1, 16_000, 0],
      [1, 16_000, 4],
      [1, 16_000, 12],
    ] as const) {
      expect(() => parseWavHeader(riff(fmtChunk(channels, rate, bits), dataChunk(0)))).toThrow('Unsupported WAV format');
    }
  });

  it('rejects data before fmt and a file without data', () => {
    expect(() => parseWavHeader(riff(dataChunk(0), fmtChunk()))).toThrow('WAV data before fmt');
    expect(() => parseWavHeader(riff(fmtChunk()))).toThrow('WAV data chunk not found');
    // A bare 12-byte RIFF/WAVE container is a WAV file, just without data.
    expect(() => parseWavHeader(riff())).toThrow('WAV data chunk not found');
    // A chunk header cut short at the end of the bytes is not read past the end.
    expect(() => parseWavHeader(riff(fmtChunk(), fourcc('LIS')))).toThrow('WAV data chunk not found');
  });

  it('skips the pad byte after an odd-sized chunk', () => {
    const bytes = riff(fmtChunk(), [...fourcc('LIST'), ...u32(3), 1, 2, 3, 0], dataChunk(320));
    expect(parseWavHeader(bytes, bytes.length + 320)).toMatchObject({ dataOffset: 12 + 24 + 12 + 8, dataBytes: 320 });
  });

  it('uses the header size when chunks follow the data, and the file size when the header claims too much', () => {
    // 1,000 bytes of data followed by a 100-byte trailing chunk: the header is right.
    expect(parseWavHeader(wavHeader(1_000, 16_000), 44 + 1_000 + 108).dataBytes).toBe(1_000);
    // A streamed writer left 0xFFFFFFFF: only what the file holds counts.
    expect(parseWavHeader(wavHeader(0xffffffff, 16_000), 44 + 2_000).dataBytes).toBe(2_000);
  });
});

// B80 (a): bug hunt 2026-12-10 follow-up. A part without timing arrives as one estimated phrase, the
// part next to it as timed words: the repeated overlap words span several segments on one side.
describe('mergeChunkResults across timed and estimated parts', () => {
  const est = (text: string, startMs: number, endMs: number): RecognizedSegment => ({ text, startMs, endMs, confidence: -1, estimated: true });

  it('drops overlap words an estimated phrase repeats from the timed words before it', () => {
    const a = { startMs: 0, endMs: 50_000, segments: [seg('the', 48_600, 48_900), seg('quick', 48_950, 49_150), seg('brown', 49_160, 49_300), seg('fox', 49_310, 49_450)] };
    const b = { startMs: 49_000, endMs: 99_000, segments: [est('brown fox jumps over the lazy dog', 49_500, 99_000)] };
    expect(mergeChunkResults([a, b]).map((s) => s.text)).toEqual(['the', 'quick', 'brown', 'fox', 'jumps over the lazy dog']);
  });

  it('drops timed words that repeat the end of the estimated phrase before them', () => {
    const a = { startMs: 0, endMs: 50_000, segments: [est('so and then we went', 0, 49_500)] };
    const b = { startMs: 49_000, endMs: 99_000, segments: [seg('we', 49_520, 49_680), seg('went', 49_700, 49_900), seg('home', 50_000, 50_300)] };
    const out = mergeChunkResults([a, b]);
    expect(out.map((s) => s.text)).toEqual(['so and then we went', 'home']);
    expect(out[1]!.startMs).toBe(50_000);
  });

  it('compares only words heard in the overlap, so a genuine repeat said earlier is kept', () => {
    // "we go … we go": the first "we" is long before the overlap that part 2 heard.
    const a = { startMs: 0, endMs: 50_000, segments: [seg('we', 47_000, 47_200), seg('go', 49_200, 49_400)] };
    const b = { startMs: 49_000, endMs: 99_000, segments: [seg('we', 49_500, 49_650), seg('go', 49_700, 49_900)] };
    expect(mergeChunkResults([a, b]).map((s) => s.text)).toEqual(['we', 'go', 'we', 'go']);
  });
});

// Bug hunt longtake-merge-word: each part used to decide the overlap on its own, so a word that part 1
// timed just after the cut and part 2 timed just before it was dropped by both parts.
describe('mergeChunkResults when the parts time a word on opposite sides of the cut', () => {
  const partA = (...segments: RecognizedSegment[]) => ({ startMs: 0, endMs: 50_000, segments });
  const partB = (...segments: RecognizedSegment[]) => ({ startMs: 49_000, endMs: 99_000, segments });

  it('keeps a word part 1 heard after the cut and part 2 heard before it', () => {
    // The cut is at 49.5 s: part 1 centres "today" at 49.53 s, part 2 at 49.45 s.
    const a = partA(seg('we', 48_600, 48_900), seg('ship', 48_950, 49_300), seg('today', 49_310, 49_750));
    const b = partB(seg('today', 49_200, 49_700), seg('and', 49_800, 50_000), seg('tomorrow', 50_050, 50_500));
    expect(mergeChunkResults([a, b]).map((s) => s.text)).toEqual(['we', 'ship', 'today', 'and', 'tomorrow']);
  });

  it('still keeps the word once in the mirror case', () => {
    const a = partA(seg('we', 48_600, 48_900), seg('ship', 48_950, 49_300), seg('today', 49_200, 49_700));
    const b = partB(seg('today', 49_310, 49_750), seg('and', 49_800, 50_000), seg('tomorrow', 50_050, 50_500));
    expect(mergeChunkResults([a, b]).map((s) => s.text)).toEqual(['we', 'ship', 'today', 'and', 'tomorrow']);
  });

  it('keeps an overlap word exactly once wherever each part times it', () => {
    // Sweep both parts' timing of "today" across the cut, including centres exactly on it. The two
    // timings always overlap (they are the same audio), at most 400 ms apart.
    for (let shiftA = -200; shiftA <= 200; shiftA += 50) {
      for (let shiftB = -200; shiftB <= 200; shiftB += 50) {
        const a = partA(seg('ship', 48_700, 49_000), seg('today', 49_250 + shiftA, 49_750 + shiftA));
        const b = partB(seg('today', 49_250 + shiftB, 49_750 + shiftB), seg('tomorrow', 50_300, 50_700));
        const texts = mergeChunkResults([a, b]).map((s) => s.text);
        expect({ shiftA, shiftB, texts }).toEqual({ shiftA, shiftB, texts: ['ship', 'today', 'tomorrow'] });
      }
    }
  });

  it('keeps a word in the middle part of three when both overlaps split it', () => {
    // Cuts at 49.5 s and 98.5 s: "two" is split at the first, "three" at the second.
    const a = { startMs: 0, endMs: 50_000, segments: [seg('one', 48_000, 48_300), seg('two', 49_310, 49_750)] };
    const b = { startMs: 49_000, endMs: 99_000, segments: [seg('two', 49_200, 49_700), seg('three', 98_300, 98_750)] };
    const c = { startMs: 98_000, endMs: 148_000, segments: [seg('three', 98_300, 98_400), seg('four', 99_000, 99_300)] };
    expect(mergeChunkResults([c, a, b]).map((s) => s.text)).toEqual(['one', 'two', 'three', 'four']);
  });
});
