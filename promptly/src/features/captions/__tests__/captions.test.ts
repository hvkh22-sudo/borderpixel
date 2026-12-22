import {
  fixOverlaps,
  Cue,
  TimedWord,
  activeWordIndex,
  assessTranscript,
  cueHasWordTiming,
  correctWithScript,
  cueAt,
  deleteCue,
  estimateWordsFromTranscript,
  formatSrtTime,
  hasWordLevelTiming,
  MAX_CUE_CHARS,
  CUE_LINE_CHARS,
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
  droppedWordTiming,
  restoreWordTiming,
  collapsedCursor,
  normalizeCueTexts,
  hasCaptionText,
  VERTICAL_SEGMENTATION,
  MIN_LAST_WORD_MS,
} from '../captions';
import { burnInPayload } from '../burnIn';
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

  it('keeps measured word timing when the engine reports unknown confidence (-1, Android)', () => {
    const out = segmentsToWords([
      { text: 'hello', startMs: 0, endMs: 400, confidence: 0.9 },
      { text: 'world', startMs: 450, endMs: 800, confidence: -1 },
    ]);
    expect(hasWordLevelTiming(out)).toBe(true);
    expect(segmentWords(out)[0]!.words).toEqual([
      { text: 'hello', startMs: 0, endMs: 400 },
      { text: 'world', startMs: 450, endMs: 800 },
    ]);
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

  it('breaks at a comma or sentence end followed by closing quotes or brackets', () => {
    const cues = segmentWords(words('She said "hello there," and then we left.'));
    expect(cues[0]!.text).toBe('She said "hello there,"');
    expect(segmentWords(words('He shouted "go." Then we ran away fast.'))[0]!.text).toBe('He shouted "go."');
    expect(segmentWords(words('Il a dit «allez.») Puis nous sommes partis.'))[0]!.text).toBe('Il a dit «allez.»)');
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

  it('keeps IME composition spaces while typing (iOS Pinyin marked text, ideographic space)', () => {
    // iOS Pinyin puts U+2006 between syllables of the marked text: rewriting it changes the controlled
    // value mid-composition and iOS ends the composition, so multi-syllable words could not be typed.
    expect(updateCueText(base, 'c2', 'ni\u2006hao')[1]!.text).toBe('ni\u2006hao');
    expect(updateCueText(base, 'c2', '你好\u3000世界')[1]!.text).toBe('你好\u3000世界');
    expect(updateCueText(base, 'c2', 'a\u2006\u2006b ')[1]!.text).toBe('a\u2006\u2006b ');
    // A typed newline is not part of a composition: it becomes a space at once (cues are one paragraph).
    expect(updateCueText(base, 'c2', 'five\nsix\r\n\tseven')[1]!.text).toBe('five six seven');
  });

  it('maps a cursor in the text as typed to the collapsed text', () => {
    expect(collapsedCursor('hello \nworld', 7)).toBe(6);
    expect(collapsedCursor('hello \nworld', 6)).toBe(6);
    expect(collapsedCursor('hello \nworld', 12)).toBe(11);
    expect(collapsedCursor('a  b  c', 3)).toBe(2);
    expect(collapsedCursor('ni\u2006hao', 3)).toBe(3);
  });

  it('collapses every whitespace run to one space on save, keeping no-break and ideographic spaces', () => {
    const typed = updateCueText(updateCueText(base, 'c1', ' ni\u2006hao   world\u2006 \n'), 'c2', '你好\u3000世界 « oui\u00A0»');
    const savedCues = normalizeCueTexts(typed);
    expect(savedCues.map((c) => c.text)).toEqual(['ni hao world', '你好\u3000世界 « oui\u00A0»']);
    // What the export reads is what was saved: no IME space reaches the SRT file.
    expect(toSrt(savedCues)).toBe('1\n00:00:00,000 --> 00:00:01,000\nni hao world\n\n2\n00:00:01,000 --> 00:00:02,000\n你好\u3000世界 « oui\u00A0»\n');
  });

  it('drops cues whose text was cleared when saving (a fully cleared set is no captions)', () => {
    expect(normalizeCueTexts(updateCueText(base, 'c1', '  ')).map((c) => c.id)).toEqual(['c2']);
    expect(normalizeCueTexts(updateCueText(updateCueText(base, 'c1', ''), 'c2', ' '))).toEqual([]);
  });

  it('counts only cues with text as captions', () => {
    expect(hasCaptionText(base)).toBe(true);
    expect(hasCaptionText([{ id: 'c1', startMs: 0, endMs: 1000, text: ' ' }, ...base.slice(1)])).toBe(true);
    expect(hasCaptionText([{ id: 'c1', startMs: 0, endMs: 1000, text: '' }, { id: 'c2', startMs: 1000, endMs: 2000, text: '  ' }])).toBe(false);
    expect(hasCaptionText([])).toBe(false);
    expect(hasCaptionText(null)).toBe(false);
    expect(hasCaptionText(undefined)).toBe(false);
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

describe('segmentsToWords and timing flags edges', () => {
  it('skips blank segments and returns words in time order', () => {
    const out = segmentsToWords([
      { text: 'world', startMs: 500, endMs: 900, confidence: 0.9 },
      { text: '   ', startMs: 400, endMs: 450, confidence: 0.9 },
      { text: 'hello', startMs: 0, endMs: 400, confidence: 0.9 },
    ]);
    expect(out.map((w) => w.text)).toEqual(['hello', 'world']);
  });

  it('has no word-level timing without words', () => {
    expect(hasWordLevelTiming([])).toBe(false);
  });
});

describe('segmentWords break rules at the exact limits', () => {
  const loose = { maxChars: 1000, maxWords: 99, maxDurationMs: 100_000, minDurationMs: 0, pauseBreakMs: 100_000 };
  const texts = (cues: Cue[]) => cues.map((c) => c.text);

  it('allows exactly maxChars and breaks one character past it', () => {
    expect(texts(segmentWords(words('abc def gh x'), { ...loose, maxChars: 10 }))).toEqual(['abc def gh', 'x']);
  });

  it('allows exactly maxDurationMs and breaks past it', () => {
    // Word ends: 300, 650, 1000, 1350.
    expect(texts(segmentWords(words('a b c d'), { ...loose, maxDurationMs: 1000 }))).toEqual(['a b c', 'd']);
  });

  it('breaks on a pause of exactly pauseBreakMs, not one ms shorter', () => {
    expect(texts(segmentWords(words('a b c', 0, 300, 450)))).toEqual(['a', 'b', 'c']);
    expect(texts(segmentWords(words('a b c', 0, 300, 449)))).toEqual(['a b c']);
  });

  it('breaks after a clause end only once the cue has two words', () => {
    expect(texts(segmentWords(words('Well, I think so')))).toEqual(['Well, I think so']);
    expect(texts(segmentWords(words('So yes, I think')))).toEqual(['So yes,', 'I think']);
  });

  it('treats punctuation as a sentence or clause end only at the end of a word', () => {
    expect(texts(segmentWords(words('version 3.5 is out')))).toEqual(['version 3.5 is out']);
    expect(texts(segmentWords(words('we got 1,000 more')))).toEqual(['we got 1,000 more']);
    // A closing quote after the full stop still ends the sentence.
    expect(texts(segmentWords(words('He said "stop." then left')))).toEqual(['He said "stop."', 'then left']);
  });

  it('drops word timing when an engine word holds a space or is empty', () => {
    const phrase: TimedWord[] = [
      { text: 'New York', startMs: 0, endMs: 500, confidence: 0.9 },
      { text: 'city', startMs: 550, endMs: 800, confidence: 0.9 },
    ];
    expect(segmentWords(phrase)[0]!.words).toBeUndefined();
    const withEmpty: TimedWord[] = [
      { text: 'one', startMs: 0, endMs: 300, confidence: 0.9 },
      { text: '', startMs: 300, endMs: 310, confidence: 0.9 },
      { text: 'two', startMs: 350, endMs: 650, confidence: 0.9 },
    ];
    expect(segmentWords(withEmpty)[0]!.words).toBeUndefined();
  });
});

// Android reports the last word of each recognizer result with end = start; the cue must not end the
// moment that word begins.
describe('segmentWords keeps a cue on screen for its last word', () => {
  const sentence: TimedWord[] = [
    { text: 'we', startMs: 0, endMs: 300, confidence: -1 },
    { text: 'ship', startMs: 350, endMs: 650, confidence: -1 },
    { text: 'weekly.', startMs: 1_000, endMs: 1_000, confidence: -1 },
  ];

  it('ends the cue at least a minimum word time after its last word starts', () => {
    const [cue] = segmentWords(sentence);
    expect(cue!.endMs).toBe(1_000 + MIN_LAST_WORD_MS);
    expect(cueAt([cue!], 1_100)).toBe(cue);
  });

  it('still ends where the next cue starts', () => {
    const next: TimedWord = { text: 'Then', startMs: 1_100, endMs: 1_400, confidence: -1 };
    const cues = segmentWords([...sentence, next]);
    expect(cues.map((c) => [c.text, c.startMs, c.endMs])).toEqual([
      ['we ship weekly.', 0, 1_100],
      ['Then', 1_100, 1_700],
    ]);
  });

  it('never runs past the end of the take when its duration is known', () => {
    expect(segmentWords(sentence, VERTICAL_SEGMENTATION, 1_150)[0]!.endMs).toBe(1_150);
    // Min-duration padding is cut there too.
    expect(segmentWords([{ text: 'hi', startMs: 0, endMs: 200, confidence: -1 }], VERTICAL_SEGMENTATION, 400)[0]!.endMs).toBe(400);
  });

  // Review follow-up: the padding pushed a cue whose last word started near the limit past maxDurationMs.
  it('does not pad a cue past the longest a cue may last', () => {
    const max = VERTICAL_SEGMENTATION.maxDurationMs;
    const nearLimit: TimedWord[] = [
      { text: 'we', startMs: 0, endMs: max - 150, confidence: -1 },
      { text: 'ship', startMs: max - 100, endMs: max - 100, confidence: -1 },
    ];
    const [cue] = segmentWords(nearLimit);
    expect(cue!.text).toBe('we ship');
    expect(cue!.endMs).toBe(max);
  });
});

describe('fixOverlaps ordering and gaps', () => {
  it('orders cues by start and keeps gaps between cues that do not overlap', () => {
    const out = fixOverlaps([
      { id: 'b', startMs: 1500, endMs: 2000, text: 'b' },
      { id: 'a', startMs: 0, endMs: 1000, text: 'a' },
    ]);
    expect(out.map((c) => [c.id, c.startMs, c.endMs])).toEqual([
      ['a', 0, 1000],
      ['b', 1500, 2000],
    ]);
  });
});

describe('correctWithScript punctuation and thresholds', () => {
  it('keeps the recognizer’s trailing punctuation when the script has none there', () => {
    expect(correctWithScript(words('hello, world'), 'Hello world').map((w) => w.text)).toEqual(['Hello,', 'world']);
  });

  it('keeps all of the script’s trailing punctuation', () => {
    expect(correctWithScript(words('wait for it'), 'Wait... for it').map((w) => w.text)).toEqual(['Wait...', 'for', 'it']);
  });

  it('matches numbers written with digits', () => {
    expect(correctWithScript(words('it took 25 minutes'), 'It took 25, maybe more').map((w) => w.text)).toEqual(['It', 'took', '25,', 'minutes']);
  });

  it('keeps all of the recognizer’s trailing punctuation, and only trailing punctuation', () => {
    expect(correctWithScript(words('wait... for it'), 'Wait for it')[0]!.text).toBe('Wait...');
    expect(correctWithScript(words('U.S.A is big'), 'USA is big')[0]!.text).toBe('USA');
  });

  it('keeps aligning after a word the speaker added mid-sentence', () => {
    expect(correctWithScript(words('write your um scrip before you start'), 'Write your script before you start.').map((w) => w.text)).toEqual([
      'Write',
      'your',
      'um',
      'script',
      'before',
      'you',
      'start.',
    ]);
  });

  it('still corrects the script part after a long ad-libbed intro', () => {
    const fixed = correctWithScript(words('okay so um yeah well like you know write your scrip'), 'Write your script.');
    expect(fixed.map((w) => w.text).slice(-3)).toEqual(['Write', 'your', 'script.']);
    expect(fixed[0]!.text).toBe('okay');
  });

  it('keeps correcting after the speaker skips a line of the script', () => {
    const fixed = correctWithScript(words('write your script skip it'), 'Write your script before you hit record. Most creators skip it.');
    expect(fixed.map((w) => w.text)).toEqual(['Write', 'your', 'script', 'skip', 'it.']);
  });

  it('corrects a short take read from late in a long script', () => {
    const script = [...Array.from({ length: 6000 }, (_, i) => `filler${i}`), 'Finally', 'remember', 'subscribe', 'today.'].join(' ');
    expect(correctWithScript(words('finaly remember subscribe today'), script).map((w) => w.text)).toEqual(['Finally', 'remember', 'subscribe', 'today.']);
  });

  it('accepts a match exactly at minSimilarity', () => {
    // "hallo" / "hello": one edit in five letters = 0.8.
    expect(correctWithScript(words('hallo world'), 'Hello world', 0.8)[0]!.text).toBe('Hello');
    expect(correctWithScript(words('hallo world'), 'Hello world', 0.81)[0]!.text).toBe('hallo');
  });
});

describe('correctWithScript on long takes (chunked alignment)', () => {
  // A script drawn at random from 400 pseudo-words of 7 letters (a small vocabulary, like real
  // speech, keeps the similarity cache warm); capitalized so a correction is visible.
  const makeWords = (n: number) => {
    // xorshift32: integer-only, so the sequence does not lose precision and repeat.
    let seed = 2463534242;
    const next = () => {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return seed >>> 0;
    };
    const vocab = Array.from({ length: 400 }, () => Array.from({ length: 7 }, () => String.fromCharCode(97 + (next() % 26))).join(''));
    return Array.from({ length: n }, () => vocab[next() % vocab.length]!);
  };
  const cap = (w: string) => w[0]!.toUpperCase() + w.slice(1);
  // Every fifth word is misheard (one letter changed in the middle).
  const misheard = (w: string, i: number) => (i % 5 === 0 ? `${w.slice(0, 3)}${w[3] === 'z' ? 'y' : 'z'}${w.slice(4)}` : w);
  const timed = (list: string[]): TimedWord[] => list.map((text, i) => ({ text, startMs: i * 350, endMs: i * 350 + 300, confidence: 0.9 }));

  it('corrects the whole take when it is too long for one alignment table', () => {
    const base = makeWords(2100); // 2,100 × 2,100 cells: above the single-table limit
    const out = correctWithScript(timed(base.map(misheard)), base.map(cap).join(' '));
    const wrong = out.map((w, i) => (w.text === cap(base[i]!) ? -1 : i)).filter((i) => i >= 0);
    expect(wrong).toEqual([]);
  });

  it('finds the script again after the speaker skips a long part', () => {
    const base = makeWords(3600);
    const said = [...base.slice(0, 1000), ...base.slice(2500)];
    const out = correctWithScript(timed(said.map(misheard)), base.map(cap).join(' '));
    const wrong = out.map((w, i) => (w.text === cap(said[i]!) ? -1 : i)).filter((i) => i >= 0);
    expect(wrong).toEqual([]);
  });

  // Bug hunt: a take that starts far into a long script (part 3 of a 20,000-word script) was aligned
  // only against the script's first 5,000 words, so nothing was corrected.
  it('finds where a take starts deep into a long script', () => {
    const base = makeWords(20_000);
    const said = base.slice(12_000, 14_500);
    const out = correctWithScript(timed(said.map(misheard)), base.map(cap).join(' '));
    const wrong = out.map((w, i) => (w.text === cap(said[i]!) ? -1 : i)).filter((i) => i >= 0);
    expect(wrong).toEqual([]);
  });

  it('leaves a chunk with no confident match as recognized, and picks the script up after it', () => {
    const base = makeWords(20_000);
    // Off-script speech built from the script's own vocabulary, in an order the script never has:
    // a few words match by chance, which must not be applied.
    let seed = 99;
    const pick = () => (seed = (seed * 1103515245 + 12345) % 2147483648) % 20_000;
    const garbage = Array.from({ length: 1000 }, (_, i) => misheard(base[pick()]!, i));
    const said = [...base.slice(12_000, 13_000).map(misheard), ...garbage, ...base.slice(13_000, 14_000).map(misheard)];
    const expected = [...base.slice(12_000, 13_000).map(cap), ...garbage, ...base.slice(13_000, 14_000).map(cap)];
    const out = correctWithScript(timed(said), base.map(cap).join(' '));
    const wrong = out.map((w, i) => (w.text === expected[i] ? -1 : i)).filter((i) => i >= 0);
    expect(wrong).toEqual([]);
  });

  it('follows the speaker back to an earlier part of the script', () => {
    const base = makeWords(8000);
    // Reads 5,000–7,000, then restarts from 1,000.
    const said = [...base.slice(5000, 7000), ...base.slice(1000, 2000)];
    const out = correctWithScript(timed(said.map(misheard)), base.map(cap).join(' '));
    const wrong = out.map((w, i) => (w.text === cap(said[i]!) ? -1 : i)).filter((i) => i >= 0);
    expect(wrong).toEqual([]);
  });
});

describe('cue editing edges', () => {
  const three: Cue[] = [
    { id: 'c1', startMs: 0, endMs: 1000, text: 'one two three four' },
    { id: 'c2', startMs: 1000, endMs: 2000, text: 'five six' },
    { id: 'c3', startMs: 2000, endMs: 3000, text: 'seven' },
  ];

  it('deletes only the cue with that id', () => {
    expect(deleteCue(three, 'c2').map((c) => c.id)).toEqual(['c1', 'c3']);
    expect(deleteCue(three, 'nope')).toEqual(three);
  });

  it('finds the active cue with the start inclusive and the end exclusive', () => {
    expect(cueAt(three, -1)).toBeUndefined();
    expect(cueAt(three, 0)?.id).toBe('c1');
    expect(cueAt(three, 999)?.id).toBe('c1');
    expect(cueAt(three, 1000)?.id).toBe('c2');
    expect(cueAt(three, 3000)).toBeUndefined();
  });

  it('retimes the first cue, accepts exactly 100 ms and ignores unknown ids', () => {
    expect(retimeCue(three, 'c1', 100, 800)[0]).toMatchObject({ startMs: 100, endMs: 800 });
    expect(retimeCue(three, 'c1', 0, 100)[0]).toMatchObject({ startMs: 0, endMs: 100 });
    const later = shiftAll(three, 1000);
    expect(retimeCue(later, 'nope', 0, 500)).toBe(later);
  });

  it('allows a merge up to exactly MAX_CUE_CHARS and refuses unknown ids', () => {
    const pair = (bLength: number): Cue[] => [
      // One full line, then the next cue (B79: the cap is two lines of CUE_LINE_CHARS).
      { id: 'a', startMs: 0, endMs: 1000, text: 'x'.repeat(CUE_LINE_CHARS) },
      { id: 'b', startMs: 1000, endMs: 2000, text: 'y'.repeat(bLength) },
    ];
    expect(canMergeWithNext(pair(MAX_CUE_CHARS - CUE_LINE_CHARS - 1), 'a')).toBe(true);
    expect(canMergeWithNext(pair(MAX_CUE_CHARS - CUE_LINE_CHARS), 'a')).toBe(false);
    expect(canMergeWithNext(pair(5), 'nope')).toBe(false);
  });

  it('splits only inside a known cue', () => {
    expect(splitCue(three, 'nope', 1)).toBe(three);
    expect(splitCue(three, 'c1', 0)).toBe(three);
    expect(splitCue(three, 'c1', 4)).toBe(three);
  });

  it('divides untimed cues by characters and gives the new cue an unused id', () => {
    const cues: Cue[] = [three[0]!, { ...three[1]!, id: 'c3' }];
    const split = splitCue(cues, 'c1', 2);
    // "one two" is 7 of 17 characters of a 1,000 ms cue.
    expect(split.map((c) => [c.id, c.startMs, c.endMs, c.text])).toEqual([
      ['c1', 0, 412, 'one two'],
      ['c4', 412, 1000, 'three four'],
      ['c3', 1000, 2000, 'five six'],
    ]);
  });

  it('splits by characters when the split word does not start strictly inside the cue', () => {
    const late: Cue = { id: 'c1', startMs: 0, endMs: 1000, text: 'a b', words: [{ text: 'a', startMs: 0, endMs: 100 }, { text: 'b', startMs: 1500, endMs: 1600 }] };
    expect(splitCue([late], 'c1', 1).map((c) => [c.startMs, c.endMs])).toEqual([
      [0, 500],
      [500, 1000],
    ]);
    const early: Cue = { id: 'c1', startMs: 500, endMs: 1000, text: 'a b', words: [{ text: 'a', startMs: 400, endMs: 450 }, { text: 'b', startMs: 450, endMs: 600 }] };
    expect(splitCue([early], 'c1', 1).map((c) => [c.startMs, c.endMs])).toEqual([
      [500, 750],
      [750, 1000],
    ]);
  });

  it('drops word timing when any saved word entry is malformed', () => {
    const plain = { id: 'c1', startMs: 0, endMs: 1000, text: 'hi there' };
    const hi = { text: 'hi', startMs: 0, endMs: 400 };
    for (const bad of [null, { text: 5, startMs: 450, endMs: 900 }, { text: 'there', startMs: 'x', endMs: 900 }, { text: 'there', startMs: 450, endMs: null }]) {
      expect(sanitizeCue({ ...plain, words: [hi, bad] } as unknown as Cue)).toEqual(plain);
    }
  });
});

describe('SRT edges', () => {
  it('writes trimmed text', () => {
    expect(toSrt([{ id: 'c1', startMs: 0, endMs: 1000, text: '  Hello  ' }])).toBe('1\n00:00:00,000 --> 00:00:01,000\nHello\n');
  });

  it('parses several CRLF blocks, multi-line text and dot separators', () => {
    const srt = '1\r\n00:00:01,000 --> 00:00:02,000\r\nLine one\r\nLine two  \r\n\r\n2\r\n00:00:03.500 --> 00:00:04,000\r\nThere\r\n';
    expect(parseSrt(srt)).toEqual([
      { id: 'c1', startMs: 1000, endMs: 2000, text: 'Line one Line two' },
      { id: 'c2', startMs: 3500, endMs: 4000, text: 'There' },
    ]);
  });

  it('skips blocks without a time line and accepts blocks without a number', () => {
    expect(parseSrt('just a note\n\n00:00:01,000 --> 00:00:02,000\nNo number')).toEqual([{ id: 'c1', startMs: 1000, endMs: 2000, text: 'No number' }]);
  });

  it('rejects a malformed timestamp', () => {
    expect(() => parseSrt('1\n00:00:01 --> 00:00:02,000\nHi')).toThrow('Invalid SRT timestamp: 00:00:01');
  });
});

describe('transcript quality and estimated words', () => {
  it('measures low confidence among words that report a confidence', () => {
    const w = (confidence: number): TimedWord => ({ text: 'w', startMs: 0, endMs: 1, confidence });
    expect(assessTranscript([w(0.9), w(0.3), w(-1), w(0.4)])).toEqual({ wordCount: 4, lowConfidenceRatio: 2 / 3, hasSpeech: true });
    expect(assessTranscript([w(0.5), w(0)]).lowConfidenceRatio).toBe(0.5);
    expect(assessTranscript([w(-1), w(-1)])).toEqual({ wordCount: 2, lowConfidenceRatio: 0, hasSpeech: true });
  });

  it('estimates nothing for an empty or reversed span', () => {
    expect(estimateWordsFromTranscript('a b', 1000, 1000)).toEqual([]);
    expect(estimateWordsFromTranscript('a b', 1000, 500)).toEqual([]);
    expect(estimateWordsFromTranscript('   ', 0, 1000)).toEqual([]);
  });
});

describe('scripts written without spaces between words', () => {
  const timedList = (list: string[], wordMs = 300, gapMs = 50): TimedWord[] => {
    let t = 0;
    return list.map((text) => {
      const w = { text, startMs: t, endMs: t + wordMs, confidence: 0.9 };
      t += wordMs + gapMs;
      return w;
    });
  };

  it('joins Chinese, Japanese and Thai words without a space', () => {
    expect(segmentWords(timedList(['我们', '今天', '讲'])).map((c) => c.text)).toEqual(['我们今天讲']);
    expect(segmentWords(timedList(['今日は', 'いい', '天気です'])).map((c) => c.text)).toEqual(['今日はいい天気です']);
    expect(segmentWords(timedList(['你好，', '我们'])).map((c) => c.text)).toEqual(['你好，我们']);
    expect(segmentWords(timedList(['สวัสดี', 'ครับ'])).map((c) => c.text)).toEqual(['สวัสดีครับ']);
  });

  it('keeps the space between a Latin word and a Han word', () => {
    expect(segmentWords(timedList(['iPhone', '很好'])).map((c) => c.text)).toEqual(['iPhone 很好']);
    expect(segmentWords(timedList(['iPhone', '很好', '我们'])).map((c) => c.text)).toEqual(['iPhone 很好我们']);
    expect(segmentWords(timedList(['很好', 'iPhone'])).map((c) => c.text)).toEqual(['很好 iPhone']);
  });

  it('counts characters without the omitted spaces', () => {
    const opts = { ...VERTICAL_SEGMENTATION, maxWords: 50, maxDurationMs: 1_000_000 };
    const cues = segmentWords(timedList(Array.from({ length: 14 }, () => '我们')), opts);
    expect(cues.map((c) => c.text)).toEqual(['我们'.repeat(14)]);
  });

  it('drops word timing for a cue joined without spaces, so nothing is mis-highlighted', () => {
    const [cue] = segmentWords(timedList(['我们', '今天', '讲']));
    expect(cue!.words).toBeUndefined();
    expect(cueHasWordTiming(cue!)).toBe(false);
    expect(activeWordIndex(cue!, 400)).toBe(-1);
    expect(burnInPayload([cue!], 'softBox', 'lower', true).cues[0]!.words).toBeUndefined();
    // A Latin/Han mix still joined with spaces keeps its timing.
    const [mixed] = segmentWords(timedList(['iPhone', '很好']));
    expect(mixed!.words).toHaveLength(2);
    expect(activeWordIndex(mixed!, 400)).toBe(1);
  });

  it('merges cues without a space between two Han words', () => {
    const cues = segmentWords(timedList(['我们', '今天', '讲。', '好']));
    expect(cues.map((c) => c.text)).toEqual(['我们今天讲。', '好']);
    const merged = mergeWithNext(cues, 'c1');
    expect(merged[0]!.text).toBe('我们今天讲。好');
    expect(merged[0]!.words).toBeUndefined();
  });

  it('round-trips CJK cues through SRT unchanged', () => {
    const cues = segmentWords(timedList(['我们', '今天', '讲']));
    expect(toSrt(cues)).toContain('\n我们今天讲\n');
  });
});

// Bug hunt: a keystroke that collapses to the same text (a second space, Return after a space) made a
// new cue list, so the editor added an empty Undo step and the 'Replaced N' status reset.
describe('updateCueText: no-op edits', () => {
  const cues: Cue[] = [
    { id: 'c1', startMs: 0, endMs: 1000, text: 'hello world' },
    { id: 'c2', startMs: 1000, endMs: 2000, text: 'second one' },
  ];

  it('returns the same list when the collapsed text is the cue’s text', () => {
    expect(updateCueText(cues, 'c1', 'hello  world')).toBe(cues);
    expect(updateCueText(cues, 'c1', 'hello \nworld')).toBe(cues);
    expect(updateCueText(cues, 'c1', 'hello world')).toBe(cues);
  });

  it('returns the same list for an id that is not there', () => {
    expect(updateCueText(cues, 'gone', 'anything')).toBe(cues);
  });
});

// Bug hunt: typing a word-timed cue back to its text kept it without word timing (dirty, and saved
// without its highlight). The editor keeps what an edit dropped and gives it back.
describe('word timing dropped by a text edit', () => {
  const timed = (): Cue[] => segmentWords(words('one two three. four five six'));

  it('is kept when an edit drops it, and given back when the text is typed back', () => {
    const cues = timed();
    const edited = updateCueText(cues, 'c1', 'one two three!');
    const dropped = droppedWordTiming(cues, edited, 'c1', 0);
    expect(dropped).toEqual({ text: 'one two three.', words: cues[0]!.words, shiftMs: 0 });
    // Not the text it was measured for: nothing to give back.
    expect(restoreWordTiming(edited, 'c1', dropped!, 0)).toBe(edited);
    const back = restoreWordTiming(updateCueText(edited, 'c1', 'one two three.'), 'c1', dropped!, 0);
    expect(back).toEqual(cues);
    // A trailing space while typing is the same text (saving trims it).
    expect(restoreWordTiming(updateCueText(edited, 'c1', 'one two three. '), 'c1', dropped!, 0)[0]!.words).toEqual(cues[0]!.words);
  });

  it('moves the given-back timing by a shift made since it was dropped', () => {
    const cues = timed();
    const edited = updateCueText(cues, 'c1', 'one two');
    const dropped = droppedWordTiming(cues, edited, 'c1', 0)!;
    const shifted = shiftAll(edited, 200);
    const back = restoreWordTiming(updateCueText(shifted, 'c1', 'one two three.'), 'c1', dropped, 200);
    expect(back).toEqual(shiftAll(cues, 200));
  });

  it('is nothing when the edit dropped no timing', () => {
    const cues = timed();
    expect(droppedWordTiming(cues, cues, 'c1', 0)).toBeNull();
    const untimed: Cue[] = [{ id: 'c1', startMs: 0, endMs: 1000, text: 'hello' }];
    expect(droppedWordTiming(untimed, updateCueText(untimed, 'c1', 'hello!'), 'c1', 0)).toBeNull();
    expect(restoreWordTiming(cues, 'c1', undefined, 0)).toBe(cues);
  });
});
