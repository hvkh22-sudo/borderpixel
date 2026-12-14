import {
  advanceTimedProgress,
  remainingSeconds,
  remainingTakeSeconds,
  startTimedProgress,
  timedProgressAtEnd,
  unknownTimedProgress,
  voiceRemainingWords,
} from '../takeProgress';

describe('remainingSeconds', () => {
  it('converts words left at a pace into whole seconds (rounded up)', () => {
    expect(remainingSeconds(150, 150)).toBe(60);
    expect(remainingSeconds(1, 150)).toBe(1); // 0.4 s still shows as 1 s, never 0 with words left
    expect(remainingSeconds(0, 150)).toBe(0);
  });

  it('returns null for a pace or word count it cannot use', () => {
    expect(remainingSeconds(10, 0)).toBeNull();
    expect(remainingSeconds(10, -5)).toBeNull();
    expect(remainingSeconds(NaN, 150)).toBeNull();
    expect(remainingSeconds(10, Infinity)).toBeNull();
  });

  it('never goes below zero', () => {
    expect(remainingSeconds(-3, 150)).toBe(0);
  });
});

describe('timed progress', () => {
  it('starts at the top only when the prompter was not moved before the take', () => {
    expect(startTimedProgress(true)).toEqual({ words: 0, known: true });
    expect(startTimedProgress(false)).toEqual({ words: 0, known: false });
  });

  it('advances at the scroll speed and stops at the end of the script', () => {
    let p = startTimedProgress(true);
    p = advanceTimedProgress(p, 10_000, 120, 100); // 20 words in 10 s at 120 wpm
    expect(p.words).toBeCloseTo(20);
    p = advanceTimedProgress(p, 10_000, 180, 100); // speed changed mid-take: +30
    expect(p.words).toBeCloseTo(50);
    p = advanceTimedProgress(p, 60_000, 180, 100);
    expect(p).toEqual({ words: 100, known: true });
  });

  it('ignores a negative or non-finite time step', () => {
    const p = { words: 5, known: true };
    expect(advanceTimedProgress(p, -100, 150, 100)).toBe(p);
    expect(advanceTimedProgress(p, NaN, 150, 100)).toBe(p);
    expect(advanceTimedProgress(p, 100, 0, 100)).toBe(p);
  });

  it('does not guess after a manual jump, until a restart or the end', () => {
    const lost = unknownTimedProgress();
    expect(advanceTimedProgress(lost, 10_000, 150, 100)).toEqual(lost);
    expect(timedProgressAtEnd(100)).toEqual({ words: 100, known: true });
  });
});

describe('voiceRemainingWords', () => {
  const script = 'Hello and welcome to the channel. Today we talk about cameras.';

  it('counts the words after the spoken offset', () => {
    expect(voiceRemainingWords(script, 0)).toBe(11);
    expect(voiceRemainingWords(script, script.indexOf('channel') + 'channel'.length)).toBe(5);
    expect(voiceRemainingWords(script, script.length)).toBe(0);
  });

  it('clamps an offset outside the script', () => {
    expect(voiceRemainingWords(script, -4)).toBe(11);
    expect(voiceRemainingWords(script, script.length + 20)).toBe(0);
  });

  it('works for right-to-left scripts', () => {
    const he = 'שלום וברוכים הבאים לערוץ';
    expect(voiceRemainingWords(he, he.indexOf('הבאים'))).toBe(2);
  });
});

describe('remainingTakeSeconds', () => {
  const script = Array.from({ length: 300 }, (_, i) => `word${i}`).join(' ');

  it('Voice Follow: words after the speaker at their pace', () => {
    expect(remainingTakeSeconds({ mode: 'voice', script, charOffset: 0, wpm: 150 })).toBe(120);
    const mid = script.indexOf('word150') - 1;
    expect(remainingTakeSeconds({ mode: 'voice', script, charOffset: mid, wpm: 150 })).toBe(60);
  });

  it('Timed: words not yet scrolled at the current speed', () => {
    expect(remainingTakeSeconds({ mode: 'timed', totalWords: 300, progress: { words: 150, known: true }, wpm: 100 })).toBe(90);
  });

  it('Timed after a manual jump, and Manual mode: no estimate', () => {
    expect(remainingTakeSeconds({ mode: 'timed', totalWords: 300, progress: unknownTimedProgress(), wpm: 100 })).toBeNull();
    expect(remainingTakeSeconds({ mode: 'manual' })).toBeNull();
  });
});
