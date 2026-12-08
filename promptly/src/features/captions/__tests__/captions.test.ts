import {
  fixOverlaps,
  Cue,
  TimedWord,
  activeWordIndex,
  assessTranscript,
  cueHasWordTiming,
  correctWithScript,
  cueAt,
  estimateWordsFromTranscript,
  formatSrtTime,
  hasWordLevelTiming,
  MAX_CUE_CHARS,
  canMergeWithNext,
  mergeWithNext,
  parseSrt,
  retimeCue,
  segmentWords,
  segmentsToWords,
  shiftAll,
  sanitizeCue,
  splitCue,
  toSrt,
  updateCueText,
  normalizeCueTexts,
} from '../captions';
import { CAPTION_STYLE_ORDER, CAPTION_STYLES, isCaptionStyleId } from '../captionStyles';

function words(text: string, startMs = 0, wordMs = 300, gapMs = 50): TimedWord[] {
  let t = startMs;
  return text.split(' ').map((w) => {
    const word = { text: w, startMs: t, endMs: t + wordMs, confidence: 0.9 };
    t += wordMs + gapMs;
    return word;
  });
}

describe('segmentsToWords', () => {
  it('keeps word-level segments and splits phrase segments proportionally', () => {
    const out = segmentsToWords([
      { text: 'hello', startMs: 0, endMs: 400, confidence: 0.9 },
      { text: 'big world', startMs: 500, endMs: 1300, confidence: 0.8 },
    ]);
    expect(out.map((w) => w.text)).toEqual(['hello', 'big', 'world']);
    expect(out[1]!.startMs).toBe(500);
    expect(out[2]!.endMs).toBe(1300);
    expect(out[1]!.confidence).toBe(-1);
    expect(hasWordLevelTiming(out)).toBe(false);
    expect(hasWordLevelTiming(out.slice(0, 1))).toBe(true);
  });
});

describe('segmentWords', () => {
  it('breaks on sentence end, max words and pauses', () => {
    const w = [
      ...words('Hey everyone, welcome back.'),
      ...words('Today I want to show you three simple habits', 2000),
    ];
    const cues = segmentWords(w);
    expect(cues[0]!.text).toBe('Hey everyone,');
    expect(cues[1]!.text).toBe('welcome back.');
    cues.forEach((c) => {
      expect(c.text.split(' ').length).toBeLessThanOrEqual(5);
      expect(c.text.length).toBeLessThanOrEqual(28);
      expect(c.endMs).toBeGreaterThan(c.startMs);
    });
    for (let i = 1; i < cues.length; i++) expect(cues[i]!.startMs).toBeGreaterThanOrEqual(cues[i - 1]!.endMs);
  });

  it('returns no cues for no speech', () => {
    expect(segmentWords([])).toEqual([]);
    expect(assessTranscript([]).hasSpeech).toBe(false);
  });

  it('pads very short cues without overlapping the next', () => {
    const w: TimedWord[] = [
      { text: 'Hi.', startMs: 0, endMs: 100, confidence: 1 },
      { text: 'There.', startMs: 300, endMs: 500, confidence: 1 },
    ];
    const cues = segmentWords(w);
    expect(cues[0]!.endMs).toBe(300);
    expect(cues[1]!.endMs).toBe(900);
  });
});

describe('correctWithScript', () => {
  const script = 'Write your script before you hit record. Most creators skip it.';

  it('replaces misrecognized words with script spelling and keeps timing', () => {
    const recognized = words('right your script before you hit recorded most creator skip it');
    const fixed = correctWithScript(recognized, script);
    expect(fixed.map((w) => w.text).join(' ')).toBe('right your script before you hit record. Most creators skip it.');
    expect(fixed.map((w) => w.startMs)).toEqual(recognized.map((w) => w.startMs));
  });

  it('keeps written-out two-word numbers word for word (no merging here)', () => {
    // Script spelling wins only for words matched one to one: merged into "25", these two words
    // would stay as recognized ("twenty five") instead of taking the script's capitals.
    const fixed = correctWithScript(words('it took twenty five minutes'), 'It took Twenty Five minutes.');
    expect(fixed.map((w) => w.text)).toEqual(['It', 'took', 'Twenty', 'Five', 'minutes.']);
  });

  it('keeps ad-libbed words that are not in the script', () => {
    const recognized = words('okay so write your script before you hit record');
    const fixed = correctWithScript(recognized, script);
    expect(fixed[0]!.text).toBe('okay');
    expect(fixed[1]!.text).toBe('so');
    expect(fixed[2]!.text).toBe('Write');
  });

  it('is a no-op without a script', () => {
    const recognized = words('hello there');
    expect(correctWithScript(recognized, '')).toEqual(recognized);
  });
});

describe('cue editing', () => {
  const base: Cue[] = [
    { id: 'c1', startMs: 0, endMs: 1000, text: 'one two three four' },
    { id: 'c2', startMs: 1000, endMs: 2000, text: 'five six' },
  ];

  it('edits text, collapsing whitespace but keeping the trailing space the next word starts with', () => {
    expect(updateCueText(base, 'c2', 'five   SIX ')[1]!.text).toBe('five SIX ');
    expect(normalizeCueTexts(updateCueText(base, 'c2', '  five   SIX '))[1]!.text).toBe('five SIX');
  });

  it('retimes within neighbours and rejects too-short cues', () => {
    expect(retimeCue(base, 'c2', 500, 2500)[1]).toMatchObject({ startMs: 1000, endMs: 2500 });
    expect(retimeCue(base, 'c1', 0, 50)).toBe(base);
  });

  it('splits and merges', () => {
    const split = splitCue(base, 'c1', 2);
    expect(split.map((c) => c.text)).toEqual(['one two', 'three four', 'five six']);
    expect(split[0]!.endMs).toBe(split[1]!.startMs);
    expect(new Set(split.map((c) => c.id)).size).toBe(3);
    const merged = mergeWithNext(split, split[0]!.id);
    expect(merged[0]!.text).toBe('one two three four');
    expect(merged[0]!.endMs).toBe(1000);
  });

  it('shifts all cues, stopping at zero so nothing is dropped and a shift back restores them', () => {
    const later = shiftAll(base, 200);
    expect(later[0]).toMatchObject({ startMs: 200, endMs: 1200 });
    const earlier = shiftAll(later, -1500);
    expect(earlier).toHaveLength(2);
    expect(earlier[0]).toMatchObject({ startMs: 0, endMs: 1000 });
    expect(shiftAll(earlier, -100)).toBe(earlier);
    let round = base.map((c) => ({ ...c, startMs: c.startMs + 200, endMs: c.endMs + 200 }));
    for (let i = 0; i < 10; i++) round = shiftAll(round, -100);
    for (let i = 0; i < 2; i++) round = shiftAll(round, 100);
    expect(round.map((c) => [c.startMs, c.endMs])).toEqual([[200, 1200], [1200, 2200]]);
  });

  it('finds the active cue', () => {
    expect(cueAt(base, 1500)?.id).toBe('c2');
    expect(cueAt(base, 2500)).toBeUndefined();
  });
});

describe('SRT', () => {
  it('formats timestamps', () => {
    expect(formatSrtTime(0)).toBe('00:00:00,000');
    expect(formatSrtTime(3_723_456)).toBe('01:02:03,456');
  });

  it('round-trips cues', () => {
    const cues: Cue[] = [
      { id: 'c1', startMs: 0, endMs: 1200, text: 'Hello world' },
      { id: 'c2', startMs: 1300, endMs: 2500, text: 'Second line' },
      { id: 'c3', startMs: 2600, endMs: 2700, text: '   ' },
    ];
    const srt = toSrt(cues);
    expect(srt).toBe('1\n00:00:00,000 --> 00:00:01,200\nHello world\n\n2\n00:00:01,300 --> 00:00:02,500\nSecond line\n');
    const parsed = parseSrt(srt);
    expect(parsed.map(({ startMs, endMs, text }) => ({ startMs, endMs, text }))).toEqual([
      { startMs: 0, endMs: 1200, text: 'Hello world' },
      { startMs: 1300, endMs: 2500, text: 'Second line' },
    ]);
  });

  it('marks right-to-left SRT lines that start with a Latin word', () => {
    const srt = toSrt([
      { id: 'a', startMs: 0, endMs: 1000, text: 'iPhone חדש עם מצלמה' },
      { id: 'b', startMs: 1000, endMs: 2000, text: 'שלום לכולם' },
    ]);
    expect(srt).toContain('\n\u200FiPhone חדש עם מצלמה\n');
    expect(srt).toContain('\nשלום לכולם\n');
  });

  it('parses CRLF files', () => {
    expect(parseSrt('1\r\n00:00:01,000 --> 00:00:02,000\r\nHi\r\n')).toHaveLength(1);
  });
});

describe('estimateWordsFromTranscript', () => {
  it('spreads words over the span and flags them as estimated', () => {
    const w = estimateWordsFromTranscript('one two three', 0, 3000);
    expect(w.map((x) => x.text)).toEqual(['one', 'two', 'three']);
    expect(w[2]!.endMs).toBe(3000);
    expect(hasWordLevelTiming(w)).toBe(false);
    expect(estimateWordsFromTranscript('', 0, 1000)).toEqual([]);
  });
});

describe('word timing', () => {
  const timed = (): Cue[] => segmentWords(words('one two three. four five six'));

  it('keeps per-cue word timing only when every word was timed by the engine', () => {
    const cues = timed();
    expect(cues.map((c) => c.text)).toEqual(['one two three.', 'four five six']);
    expect(cues[0]!.words).toEqual([
      { text: 'one', startMs: 0, endMs: 300 },
      { text: 'two', startMs: 350, endMs: 650 },
      { text: 'three.', startMs: 700, endMs: 1000 },
    ]);
    expect(cues.every(cueHasWordTiming)).toBe(true);
    const estimated = segmentWords(estimateWordsFromTranscript('one two three', 0, 3000));
    expect(estimated[0]!.words).toBeUndefined();
  });

  it('survives script correction (text changes, timing kept)', () => {
    const fixed = correctWithScript(words('right your scrip'), 'Write your script');
    const cues = segmentWords(fixed);
    expect(cues[0]!.text).toBe('right your script');
    expect(cues[0]!.words!.map((w) => w.text)).toEqual(['right', 'your', 'script']);
  });

  it('is dropped when the cue text is edited, and kept on a no-op edit', () => {
    const cues = timed();
    expect(updateCueText(cues, 'c1', 'one  two three.')[0]!.words).toHaveLength(3);
    const edited = updateCueText(cues, 'c1', 'one, two, three!');
    expect(edited[0]!.words).toBeUndefined();
    expect(edited[1]!.words).toHaveLength(3);
  });

  it('splits at the measured word boundary and keeps words on both halves', () => {
    const split = splitCue(timed(), 'c1', 1);
    expect(split[0]).toMatchObject({ text: 'one', endMs: 350 });
    expect(split[1]).toMatchObject({ text: 'two three.', startMs: 350 });
    expect(split[0]!.words!.map((w) => w.text)).toEqual(['one']);
    expect(split[1]!.words!.map((w) => w.text)).toEqual(['two', 'three.']);
  });

  it('merges word timing only when both cues still have it', () => {
    const cues = timed();
    expect(mergeWithNext(cues, 'c1')[0]!.words).toHaveLength(6);
    expect(mergeWithNext(updateCueText(cues, 'c2', 'changed'), 'c1')[0]!.words).toBeUndefined();
  });

  it('moves word timing with shifts and retiming', () => {
    const cues = timed();
    expect(shiftAll(cues, 200)[0]!.words![0]).toMatchObject({ startMs: 200, endMs: 500 });
    const retimed = retimeCue(cues, 'c2', cues[1]!.startMs + 100, cues[1]!.endMs + 100);
    expect(retimed[1]!.words![0]!.startMs).toBe(cues[1]!.words![0]!.startMs + 100);
  });

  it('selects the active word, holding the previous one through pauses', () => {
    const cue = timed()[0]!;
    expect(activeWordIndex(cue, -1)).toBe(-1);
    expect(activeWordIndex(cue, 0)).toBe(0);
    expect(activeWordIndex(cue, 320)).toBe(0); // gap between "one" and "two"
    expect(activeWordIndex(cue, 400)).toBe(1);
    expect(activeWordIndex(cue, 5000)).toBe(2);
    expect(activeWordIndex({ ...cue, words: undefined }, 400)).toBe(-1);
    expect(activeWordIndex({ ...cue, text: 'mismatched text' }, 400)).toBe(-1);
  });

  it('loads old saved cues (no words) and drops malformed word timing', () => {
    const old = { id: 'c1', startMs: 0, endMs: 1000, text: 'hi there' };
    expect(sanitizeCue(old)).toEqual(old);
    const bad = { ...old, words: [{ text: 'hi', startMs: 'x', endMs: 1 }] } as unknown as Cue;
    expect(sanitizeCue(bad).words).toBeUndefined();
    const ok: Cue = { ...old, words: [{ text: 'hi', startMs: 0, endMs: 400 }, { text: 'there', startMs: 450, endMs: 900 }] };
    expect(sanitizeCue(JSON.parse(JSON.stringify(ok)))).toEqual(ok);
  });
});

describe('caption style registry', () => {
  it('lists every style exactly once with a consistent shape', () => {
    expect([...CAPTION_STYLE_ORDER].sort()).toEqual(Object.keys(CAPTION_STYLES).sort());
    for (const id of CAPTION_STYLE_ORDER) {
      const s = CAPTION_STYLES[id];
      expect(s.id).toBe(id);
      expect(s.nameKey).toBe(`captions.style.${id}`);
      expect(s.fontSizeRatio).toBeGreaterThan(0.04);
      expect(s.fontSizeRatio).toBeLessThan(0.08);
      if (s.strokeColor) expect(s.strokeWidthRatio).toBeGreaterThan(0);
    }
  });

  it('keeps the set small: two free styles, the rest Pro', () => {
    expect(CAPTION_STYLE_ORDER.filter((id) => !CAPTION_STYLES[id].pro)).toEqual(['clean', 'softBox']);
    expect(CAPTION_STYLES.pop).toMatchObject({ pro: true, strokeColor: '#000000', textColor: '#FFFFFF' });
    expect(CAPTION_STYLES.pop.highlightColor).toBeTruthy();
    expect(CAPTION_STYLES.softBox.backgroundColor).toMatch(/^rgba\(/);
  });

  it('validates stored style ids', () => {
    expect(isCaptionStyleId('pop')).toBe(true);
    expect(isCaptionStyleId('toString')).toBe(false);
    expect(isCaptionStyleId(null)).toBe(false);
  });
});

describe('cue length cap', () => {
  it('refuses a merge that would exceed MAX_CUE_CHARS (the burned-in box would leave the frame)', () => {
    const long = 'x'.repeat(MAX_CUE_CHARS - 10);
    const cues = [
      { id: 'a', startMs: 0, endMs: 1000, text: long },
      { id: 'b', startMs: 1000, endMs: 2000, text: 'one two three' },
      { id: 'c', startMs: 2000, endMs: 3000, text: 'ok' },
    ];
    expect(canMergeWithNext(cues, 'a')).toBe(false);
    expect(mergeWithNext(cues, 'a')).toBe(cues);
    expect(canMergeWithNext(cues, 'b')).toBe(true);
    expect(mergeWithNext(cues, 'b')).toHaveLength(2);
    expect(canMergeWithNext(cues, 'c')).toBe(false); // last cue
  });
});

describe('fixOverlaps', () => {
  // Found by the property test (src/__tests__/properties.test.ts): cues that start on the same ms.
  it('separates cues that start at the same time', () => {
    const out = fixOverlaps([
      { id: 'c0', startMs: 3, endMs: 4, text: 'hello' },
      { id: 'c1', startMs: 3, endMs: 4, text: '!' },
    ]);
    expect(out.map((c) => [c.startMs, c.endMs])).toEqual([
      [3, 4],
      [4, 5],
    ]);
  });

  it('trims an overlapping cue to where the next one starts', () => {
    const out = fixOverlaps([
      { id: 'a', startMs: 0, endMs: 900, text: 'a' },
      { id: 'b', startMs: 600, endMs: 1200, text: 'b' },
    ]);
    expect(out[0]!.endMs).toBe(600);
  });
});
