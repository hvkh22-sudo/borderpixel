/* B115: caption editor tools (per-cue nudge, total shift, undo, find and replace, split at the cursor). */
import {
  applyCaptionEdit,
  canNudgeCue,
  capCueLines,
  clampShift,
  countMatches,
  formatCueTime,
  MAX_CUE_LINES,
  nudgeCue,
  replaceInCues,
  segmentWords,
  shiftAll,
  splitCueAt,
  splitCueAtCursor,
  toSrt,
  undoCaptionEdit,
  VERTICAL_SEGMENTATION,
  wordsInSpan,
  wrapCueLines,
  type CaptionHistory,
  type Cue,
} from '../captions';
import { setLanguage } from '../../../localization/i18n';

const cue = (id: string, startMs: number, endMs: number, text: string, words?: Cue['words']): Cue => ({ id, startMs, endMs, text, ...(words ? { words } : {}) });

/** No cue overlaps the next, every cue keeps a positive span. */
function assertOrdered(cues: Cue[]) {
  for (let i = 0; i < cues.length; i++) {
    expect(cues[i]!.endMs).toBeGreaterThan(cues[i]!.startMs);
    if (i > 0) expect(cues[i]!.startMs).toBeGreaterThanOrEqual(cues[i - 1]!.endMs);
  }
}

describe('nudgeCue', () => {
  const base = [cue('a', 0, 1000, 'one'), cue('b', 1000, 2000, 'two'), cue('c', 2500, 3000, 'three')];

  it('moves one edge of one cue by the step', () => {
    expect(nudgeCue(base, 'b', 'end', 100)[1]).toMatchObject({ startMs: 1000, endMs: 2100 });
    expect(nudgeCue(base, 'b', 'start', 100)[1]).toMatchObject({ startMs: 1100, endMs: 2000 });
    expect(nudgeCue(base, 'c', 'start', -100)[2]).toMatchObject({ startMs: 2400, endMs: 3000 });
  });

  it('pulls back a touching neighbour instead of overlapping it', () => {
    const out = nudgeCue(base, 'b', 'start', -100);
    expect(out[0]).toMatchObject({ startMs: 0, endMs: 900 });
    expect(out[1]).toMatchObject({ startMs: 900, endMs: 2000 });
    assertOrdered(out);
    const later = nudgeCue(base, 'a', 'end', 100);
    expect(later[0]).toMatchObject({ endMs: 1100 });
    expect(later[1]).toMatchObject({ startMs: 1100, endMs: 2000 });
    assertOrdered(later);
  });

  it('never squeezes a cue or its neighbour below the minimum length, nor starts before 0', () => {
    const tight = [cue('a', 0, 150, 'one'), cue('b', 150, 300, 'two')];
    // b's start can go back only until a keeps 100 ms.
    expect(nudgeCue(tight, 'b', 'start', -100)[0]).toMatchObject({ endMs: 100 });
    expect(nudgeCue(nudgeCue(tight, 'b', 'start', -100), 'b', 'start', -100)).toEqual(nudgeCue(tight, 'b', 'start', -100));
    expect(nudgeCue(tight, 'a', 'start', -100)).toBe(tight);
    expect(canNudgeCue(tight, 0, 'start', -100)).toBe(false);
    // b's start can go forward only until b keeps 100 ms.
    expect(nudgeCue(tight, 'b', 'start', 100)[1]).toMatchObject({ startMs: 200, endMs: 300 });
    expect(canNudgeCue(tight, 1, 'end', -100)).toBe(true);
    expect(canNudgeCue(tight, 1, 'end', 100)).toBe(true);
  });

  it('keeps the measured word timing and clamps it to the cue span where it is used', () => {
    const timed = [cue('a', 0, 1000, 'hi there', [{ text: 'hi', startMs: 0, endMs: 400 }, { text: 'there', startMs: 500, endMs: 1000 }])];
    const out = nudgeCue(timed, 'a', 'start', 100);
    expect(out[0]!.words).toEqual(timed[0]!.words);
    expect(wordsInSpan(out[0] as Cue & { words: NonNullable<Cue['words']> })).toEqual([{ text: 'hi', startMs: 100, endMs: 400 }, { text: 'there', startMs: 500, endMs: 1000 }]);
    const shorter = nudgeCue(timed, 'a', 'end', -100);
    expect(wordsInSpan(shorter[0] as Cue & { words: NonNullable<Cue['words']> })[1]).toEqual({ text: 'there', startMs: 500, endMs: 900 });
  });

  it('does not make an overlap from an older save worse', () => {
    const overlapping = [cue('a', 0, 1200, 'one'), cue('b', 1000, 2000, 'two')];
    const out = nudgeCue(overlapping, 'b', 'start', 100);
    assertOrdered(out);
  });

  it('returns the same array for an unknown cue or a zero step', () => {
    expect(nudgeCue(base, 'zz', 'start', 100)).toBe(base);
    expect(nudgeCue(base, 'a', 'end', 0)).toBe(base);
  });
});

describe('clampShift', () => {
  it('is the shift shiftAll really applies (stops when the first cue reaches 0)', () => {
    const cues = [cue('a', 250, 1000, 'one')];
    expect(clampShift(cues, 100)).toBe(100);
    expect(clampShift(cues, -100)).toBe(-100);
    expect(clampShift(cues, -400)).toBe(-250);
    expect(clampShift([], -100)).toBe(0);
  });

  it('with the take length, stops a later shift when the last cue reaches the end of the take', () => {
    // A 10 s take whose last cue ends at 9.9 s: only 0.1 s of room is left.
    const cues = segmentWords(
      [
        { text: 'Hello', startMs: 0, endMs: 400, confidence: 0.9 },
        { text: 'world.', startMs: 400, endMs: 900, confidence: 0.9 },
        { text: 'Bye', startMs: 9000, endMs: 9600, confidence: 0.9 },
        { text: 'now.', startMs: 9600, endMs: 9900, confidence: 0.9 },
      ],
      VERTICAL_SEGMENTATION,
      10_000,
    );
    let shifted = cues;
    let total = 0;
    for (let i = 0; i < 30; i++) {
      const applied = clampShift(shifted, 100, 10_000);
      shifted = shiftAll(shifted, applied, 10_000);
      total += applied;
    }
    expect(total).toBe(100);
    for (const c of shifted) expect(c.endMs).toBeLessThanOrEqual(10_000);
    expect(clampShift(shifted, 100, 10_000)).toBe(0);
    expect(shiftAll(shifted, 100, 10_000)).toBe(shifted);
    // Nothing in the exported file runs past the end of the take.
    expect(toSrt(shifted)).toContain('00:00:09,100 --> 00:00:10,000\nBye now.');
    // Shifting back by the total restores the original cues; earlier shifts are not limited by it.
    expect(shiftAll(shifted, -total, 10_000)).toEqual(cues);
    expect(clampShift(shifted, -100, 10_000)).toBe(-100);
  });

  it('allows only the room left, never a negative shift, and is unchanged without a take length', () => {
    const cues = [cue('a', 0, 1000, 'one'), cue('b', 1000, 9950, 'two')];
    expect(clampShift(cues, 100, 10_000)).toBe(50);
    // Cues already past the end are never pulled in by a later shift.
    expect(clampShift(cues, 100, 9000)).toBe(0);
    expect(clampShift(cues, 100)).toBe(100);
    expect(clampShift(cues, 100, undefined)).toBe(100);
    expect(clampShift([], 100, 10_000)).toBe(0);
  });
});

describe('formatCueTime', () => {
  it('shows minutes, seconds and tenths with Latin digits', () => {
    expect(formatCueTime(0)).toBe('0:00.0');
    expect(formatCueTime(1250)).toBe('0:01.2');
    expect(formatCueTime(61_900)).toBe('1:01.9');
  });

  // The same decimal mark as the shift readout (formatDecimal): a comma in German and French.
  it.each([
    ['de', '0:03,4', '1:01,9'],
    ['fr', '0:03,4', '1:01,9'],
  ])('uses the decimal comma of %s', (lang, short, long) => {
    setLanguage(lang);
    try {
      expect(formatCueTime(3400)).toBe(short);
      expect(formatCueTime(61_900)).toBe(long);
    } finally {
      setLanguage('en');
    }
  });
});

describe('caption edit history (undo)', () => {
  const start: CaptionHistory = { present: { cues: [cue('a', 0, 1000, 'one')], shiftMs: 0 }, past: [] };

  it('undoes each edit in order', () => {
    const h1 = applyCaptionEdit(start, { cues: [cue('a', 0, 1000, 'two')], shiftMs: 0 });
    const h2 = applyCaptionEdit(h1, { cues: [cue('a', 100, 1100, 'two')], shiftMs: 100 });
    expect(undoCaptionEdit(h2).present).toEqual(h1.present);
    expect(undoCaptionEdit(undoCaptionEdit(h2)).present).toEqual(start.present);
    expect(undoCaptionEdit(start)).toBe(start);
  });

  it('folds a run of edits with the same key (typing one caption) into one step', () => {
    let h = applyCaptionEdit(start, { cues: [cue('a', 0, 1000, 'on')], shiftMs: 0 }, 'text:a');
    h = applyCaptionEdit(h, { cues: [cue('a', 0, 1000, 'o')], shiftMs: 0 }, 'text:a');
    h = applyCaptionEdit(h, { cues: [cue('b', 0, 1000, 'x')], shiftMs: 0 }, 'text:b');
    expect(h.past).toHaveLength(2);
    expect(undoCaptionEdit(undoCaptionEdit(h)).present).toEqual(start.present);
    // After an undo, typing in the same caption starts a new step.
    const u = undoCaptionEdit(h);
    expect(applyCaptionEdit(u, { cues: [cue('a', 0, 1000, 'q')], shiftMs: 0 }, 'text:a').past).toHaveLength(2);
  });

  it('ignores an edit that changes nothing', () => {
    expect(applyCaptionEdit(start, start.present)).toBe(start);
  });

  it('keeps a bounded number of steps', () => {
    let h = start;
    for (let i = 0; i < 200; i++) h = applyCaptionEdit(h, { cues: [cue('a', 0, 1000, `t${i}`)], shiftMs: 0 });
    expect(h.past.length).toBeLessThanOrEqual(100);
    expect(h.past.length).toBeGreaterThan(10);
  });
});

describe('find and replace', () => {
  const cues = [cue('a', 0, 1000, 'Promptly makes video easy', [
    { text: 'Promptly', startMs: 0, endMs: 200 },
    { text: 'makes', startMs: 200, endMs: 400 },
    { text: 'video', startMs: 400, endMs: 600 },
    { text: 'easy', startMs: 600, endMs: 1000 },
  ]), cue('b', 1000, 2000, 'promptly again'), cue('c', 2000, 3000, 'nothing here')];

  it('counts and replaces every match, ignoring case, and drops word timing only where the text changed', () => {
    expect(countMatches(cues, 'PROMPTLY')).toBe(2);
    const { cues: out, count } = replaceInCues(cues, 'promptly', 'Teleprompt');
    expect(count).toBe(2);
    expect(out.map((c) => c.text)).toEqual(['Teleprompt makes video easy', 'Teleprompt again', 'nothing here']);
    expect(out[0]!.words).toBeUndefined();
    expect(out[2]).toBe(cues[2]);
  });

  it('treats the search as plain text, not a pattern, and inserts the replacement literally', () => {
    const special = [cue('a', 0, 1000, 'Cost $5 (a.b) a+b')];
    expect(countMatches(special, '(a.b)')).toBe(1);
    expect(countMatches(special, 'a.b')).toBe(1);
    expect(replaceInCues(special, '$5', '$& and $1').cues[0]!.text).toBe('Cost $& and $1 (a.b) a+b');
  });

  it('works with Hebrew and Arabic text and collapses spaces left by an empty replacement', () => {
    const rtl = [cue('a', 0, 1000, 'שלום עולם יפה'), cue('b', 1000, 2000, 'مرحبا بالعالم')];
    expect(countMatches(rtl, 'עולם')).toBe(1);
    expect(replaceInCues(rtl, 'עולם', '').cues[0]!.text).toBe('שלום יפה');
    expect(replaceInCues(rtl, 'بالعالم', 'يا عالم').cues[1]!.text).toBe('مرحبا يا عالم');
  });

  // Bug hunt: the replace collapsed every whitespace run, no-break spaces included, so French
  // 'prêts\u00A0?' became 'prêts ?' and the '?' could wrap onto a line of its own.
  it('keeps no-break and ideographic spaces in the cues it changes, collapsing only breaking spaces', () => {
    const fr = [cue('a', 0, 2000, 'Alors, vous êtes  tous prêts\u00A0?'), cue('b', 2000, 4000, 'dit-il\u202F: \u00AB\u202Fon y va\u202F\u00BB'), cue('c', 4000, 5000, 'vous\u3000aussi')];
    const { cues: out } = replaceInCues(fr, 'vous êtes', 'êtes-vous');
    expect(out[0]!.text).toBe('Alors, êtes-vous tous prêts\u00A0?');
    expect(wrapCueLines(out[0]!.text)).toEqual(['Alors, êtes-vous tous', 'prêts\u00A0?']);
    expect(replaceInCues(fr, 'on y va', 'allons-y').cues[1]!.text).toBe('dit-il\u202F: \u00AB\u202Fallons-y\u202F\u00BB');
    expect(replaceInCues(fr, 'aussi', 'encore').cues[2]!.text).toBe('vous\u3000encore');
  });

  it('splits a caption that the replacement makes longer than two lines, keeping its span', () => {
    const short = [cue('a', 0, 4000, 'say QQ now'), cue('b', 4000, 5000, 'next')];
    const { cues: out } = replaceInCues(short, 'QQ', 'something much longer than one caption line can hold for sure');
    for (const c of out) expect(wrapCueLines(c.text).length).toBeLessThanOrEqual(MAX_CUE_LINES);
    expect(out.length).toBeGreaterThan(2);
    expect(out[0]!.startMs).toBe(0);
    expect(out.at(-2)!.endMs).toBe(4000);
    expect(out.at(-1)).toBe(short[1]);
    expect(new Set(out.map((c) => c.id)).size).toBe(out.length);
    assertOrdered(out);
  });

  it('does nothing for an empty search or no match', () => {
    expect(countMatches(cues, '')).toBe(0);
    expect(replaceInCues(cues, '', 'x').cues).toBe(cues);
    expect(replaceInCues(cues, 'zzz', 'x')).toEqual({ cues, count: 0 });
  });
});

describe('split at the cursor', () => {
  const timed = [cue('a', 0, 1500, 'one two three', [
    { text: 'one', startMs: 0, endMs: 400 },
    { text: 'two', startMs: 500, endMs: 900 },
    { text: 'three', startMs: 1000, endMs: 1500 },
  ]), cue('b', 1500, 2000, 'four')];

  it('splits between words where the cursor is, keeping measured word timing', () => {
    // Cursor right after "one " (offset 4) or right before the space (offset 3).
    for (const at of [3, 4]) {
      const out = splitCueAt(timed, 'a', at);
      expect(out.map((c) => c.text)).toEqual(['one', 'two three', 'four']);
      expect(out[0]).toMatchObject({ startMs: 0, endMs: 500 });
      expect(out[1]).toMatchObject({ startMs: 500, endMs: 1500 });
      expect(out[1]!.words).toHaveLength(2);
      assertOrdered(out);
    }
  });

  it('splits inside a word when the cursor is there, dividing time by characters', () => {
    const out = splitCueAt([cue('a', 0, 1000, 'abcdefgh')], 'a', 2);
    expect(out.map((c) => c.text)).toEqual(['ab', 'cdefgh']);
    expect(out[0]!.endMs).toBe(250);
    expect(out[1]).toMatchObject({ startMs: 250, endMs: 1000 });
    expect(out[0]!.words).toBeUndefined();
  });

  it('does nothing at the very start or end of the text', () => {
    expect(splitCueAt(timed, 'a', 0)).toBe(timed);
    expect(splitCueAt(timed, 'a', 'one two three'.length)).toBe(timed);
    expect(splitCueAt(timed, 'zz', 3)).toBe(timed);
  });

  it('keeps Hebrew points with their letter and never cuts an emoji in half', () => {
    // "שָׁלוֹם": a cursor between a letter and its points moves past the points.
    const pointed = 'שָׁלוֹם עולם';
    for (const at of [1, 2]) {
      const out = splitCueAt([cue('a', 0, 1000, pointed)], 'a', at);
      expect(out.map((c) => c.text)).toEqual(['שָׁ', 'לוֹם עולם']);
    }
    const emoji = 'hi 😀 there';
    const e = splitCueAt([cue('a', 0, 1000, emoji)], 'a', 4);
    expect(e.map((c) => c.text)).toEqual(['hi 😀', 'there']);
  });

  it('uses logical offsets, so right-to-left text splits where the cursor is', () => {
    const out = splitCueAt([cue('a', 0, 1000, 'שלום עולם יפה')], 'a', 5);
    expect(out.map((c) => c.text)).toEqual(['שלום', 'עולם יפה']);
  });

  it('falls back to the middle word when there is no usable cursor', () => {
    expect(splitCueAtCursor(timed, 'a', undefined).map((c) => c.text)).toEqual(['one two', 'three', 'four']);
    expect(splitCueAtCursor(timed, 'a', 13).map((c) => c.text)).toEqual(['one two', 'three', 'four']);
    expect(splitCueAtCursor(timed, 'a', 4).map((c) => c.text)).toEqual(['one', 'two three', 'four']);
  });

  it('splits a cue in a script without spaces in the middle when there is no usable cursor', () => {
    const zh = '今天我们来谈谈新产品';
    const cues = [cue('a', 0, 2000, zh), cue('b', 2000, 3000, 'next')];
    for (const cursor of [undefined, 0, zh.length]) {
      const out = splitCueAtCursor(cues, 'a', cursor);
      expect(out).toHaveLength(3);
      expect(out.map((c) => c.text)).toEqual(['今天我们来', '谈谈新产品', 'next']);
      expect(out[0]!.text + out[1]!.text).toBe(zh);
      expect(out[0]).toMatchObject({ id: 'a', startMs: 0, endMs: 1000 });
      expect(out[1]).toMatchObject({ startMs: 1000, endMs: 2000 });
      assertOrdered(out);
    }
    // Thai has no spaces between words either; the middle never cuts a letter from its marks.
    const th = 'สวัสดีครับ';
    const t = splitCueAtCursor([cue('a', 0, 1000, th)], 'a', undefined);
    expect(t).toHaveLength(2);
    expect(t.every((c) => c.text.length > 0)).toBe(true);
    expect(t[0]!.text + t[1]!.text).toBe(th);
  });

  it('never cuts a single word of a spaced script in the middle', () => {
    for (const text of ['hello', '  Bonjour  ', 'שלום', 'مرحبا']) {
      const cues = [cue('a', 0, 1000, text)];
      expect(splitCueAtCursor(cues, 'a', undefined)).toBe(cues);
    }
  });

  it('leaves a single-grapheme cue unchanged', () => {
    for (const text of ['字', '👩‍💻', '🇯🇵', 'é']) {
      const cues = [cue('a', 0, 1000, text)];
      expect(splitCueAtCursor(cues, 'a', undefined)).toBe(cues);
    }
  });

  it('keeps both parts within the two-line cap and gives the new part a fresh id', () => {
    const long = 'aaaaaaaaaaaaaaaaaaaa bbbbbbbbbbbbbbbbbbbb cccccccccccccc dd';
    const out = splitCueAt([cue('c2', 0, 3000, long), cue('a', 3000, 4000, 'x')], 'c2', long.length - 3);
    for (const c of out) expect(wrapCueLines(c.text).length).toBeLessThanOrEqual(MAX_CUE_LINES);
    expect(new Set(out.map((c) => c.id)).size).toBe(out.length);
    expect(capCueLines(out)).toBe(out);
    assertOrdered(out);
  });
});
