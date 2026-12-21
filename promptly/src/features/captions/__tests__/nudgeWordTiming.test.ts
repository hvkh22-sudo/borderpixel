/* Cue nudges keep the measured word timing; it is clamped to the cue only where it is used. */
import { burnInPayload } from '../burnIn';
import { activeWordIndex, nudgeCue, splitCue, type Cue } from '../captions';

const timed: Cue[] = [
  {
    id: 'a',
    startMs: 1000,
    endMs: 3000,
    text: 'one two three',
    words: [
      { text: 'one', startMs: 1000, endMs: 1100 },
      { text: 'two', startMs: 1100, endMs: 1900 },
      { text: 'three', startMs: 2000, endMs: 3000 },
    ],
  },
];

describe('nudging a cue with word timing', () => {
  it('restores the word timing when an edge is moved back', () => {
    const later = nudgeCue(timed, 'a', 'start', 300);
    const back = nudgeCue(later, 'a', 'start', -300);
    expect(back[0]).toEqual(timed[0]);
    // The first word is lit from the cue start again, not only from 1300.
    expect(activeWordIndex(back[0]!, 1000)).toBe(0);
    expect(activeWordIndex(back[0]!, 1200)).toBe(1);
  });

  it('clamps word timing to the cue span where it is consumed', () => {
    const later = nudgeCue(timed, 'a', 'start', 300)[0]!;
    // Words that started before the new start are lit from it.
    expect(activeWordIndex(later, 1300)).toBe(1);
    const p = burnInPayload([later], 'pop', 'lower', true);
    expect(p.cues[0]!.words).toEqual([
      { startMs: 1300, endMs: 1300 },
      { startMs: 1300, endMs: 1900 },
      { startMs: 2000, endMs: 3000 },
    ]);
    const shorter = nudgeCue(timed, 'a', 'end', -1200)[0]!;
    expect(burnInPayload([shorter], 'pop', 'lower', true).cues[0]!.words![2]).toEqual({ startMs: 1800, endMs: 1800 });
    expect(activeWordIndex(shorter, 1800)).toBe(2);
  });

  it('splits proportionally when the split word does not start inside the cue', () => {
    const later = nudgeCue(timed, 'a', 'start', 300);
    const out = splitCue(later, 'a', 1);
    expect(out.map((c) => c.text)).toEqual(['one', 'two three']);
    // Not a 1 ms cue at the squashed word.
    expect(out[0]!.endMs - out[0]!.startMs).toBeGreaterThan(100);
    expect(out[0]).toMatchObject({ startMs: 1300, endMs: 1300 + Math.round((1700 * 3) / 12) });
    expect(out[1]).toMatchObject({ endMs: 3000 });
  });

  it('splits proportionally when the split word starts closer than MIN_CUE_MS to an edge', () => {
    // Start nudged to 1050: 'two' starts 50 ms in, which would leave a 50 ms first cue.
    const out = splitCue(nudgeCue(timed, 'a', 'start', 50), 'a', 1);
    expect(out[0]!.startMs).toBe(1050);
    expect(out[0]!.endMs - out[0]!.startMs).toBeGreaterThanOrEqual(100);
  });

  it('still splits exactly at a word that starts inside the cue', () => {
    const out = splitCue(timed, 'a', 2);
    expect(out[0]).toMatchObject({ startMs: 1000, endMs: 2000 });
    expect(out[1]).toMatchObject({ startMs: 2000, endMs: 3000 });
    expect(out[1]!.words).toHaveLength(1);
  });
});
