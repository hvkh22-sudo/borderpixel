/* Caption editor follow-ups: real-change detection, skin-tone split, end-of-take cap on nudges. */
import { canNudgeCue, nudgeCue, sameCues, splitCueAt, type Cue } from '../captions';

const cue = (id: string, startMs: number, endMs: number, text: string, words?: Cue['words']): Cue => ({ id, startMs, endMs, text, ...(words ? { words } : {}) });

describe('sameCues', () => {
  const base = [cue('c1', 0, 1000, 'hello there'), cue('c2', 1000, 2000, 'second one', [
    { text: 'second', startMs: 1000, endMs: 1400 },
    { text: 'one', startMs: 1500, endMs: 2000 },
  ])];

  it('is true for the same content, even in new objects or with a trailing typing space', () => {
    expect(sameCues(base, base)).toBe(true);
    expect(sameCues(base, base.map((c) => ({ ...c, ...(c.words ? { words: c.words.map((w) => ({ ...w })) } : {}) })))).toBe(true);
    expect(sameCues(base, [{ ...base[0]!, text: 'hello there ' }, base[1]!])).toBe(true);
  });

  it('ignores ids (a split part that is merged back has the same content)', () => {
    expect(sameCues(base, [{ ...base[0]!, id: 'c9' }, base[1]!])).toBe(true);
  });

  it('is false for a different text, timing, count or word timing', () => {
    expect(sameCues(base, [{ ...base[0]!, text: 'hello there!' }, base[1]!])).toBe(false);
    expect(sameCues(base, [{ ...base[0]!, endMs: 900 }, base[1]!])).toBe(false);
    expect(sameCues(base, [base[0]!])).toBe(false);
    const { words: _w, ...noWords } = base[1]!;
    expect(sameCues(base, [base[0]!, noWords])).toBe(false);
    expect(sameCues(base, [base[0]!, { ...base[1]!, words: [base[1]!.words![0]!, { text: 'one', startMs: 1600, endMs: 2000 }] }])).toBe(false);
  });
});

describe('splitCueAt with emoji skin tones', () => {
  it('never cuts an emoji from its skin-tone modifier', () => {
    const text = 'hi 👍🏽 there';
    // Offset 5: right after 👍 (two UTF-16 units), before the modifier 🏽.
    const out = splitCueAt([cue('a', 0, 1000, text)], 'a', 5);
    expect(out.map((c) => c.text)).toEqual(['hi 👍🏽', 'there']);
    // Inside the modifier's surrogate pair as well.
    expect(splitCueAt([cue('a', 0, 1000, text)], 'a', 6).map((c) => c.text)).toEqual(['hi 👍🏽', 'there']);
  });

  it('keeps every skin tone (U+1F3FB to U+1F3FF) with its emoji', () => {
    for (const tone of ['🏻', '🏼', '🏽', '🏾', '🏿']) {
      const out = splitCueAt([cue('a', 0, 1000, `ab👋${tone}cd`)], 'a', 4);
      expect(out[0]!.text).toBe(`ab👋${tone}`);
      expect(out[1]!.text).toBe('cd');
    }
  });

  it('never cuts a flag pair or Thai SARA AM from its character (the same rules as line wrapping)', () => {
    // Offset 4: between the two regional indicators of 🇯🇵.
    expect(splitCueAt([cue('a', 0, 1000, 'ab🇯🇵🇺🇸cd')], 'a', 4).map((c) => c.text)).toEqual(['ab🇯🇵', '🇺🇸cd']);
    // Offset 6: between the flags is a boundary.
    expect(splitCueAt([cue('a', 0, 1000, 'ab🇯🇵🇺🇸cd')], 'a', 6).map((c) => c.text)).toEqual(['ab🇯🇵', '🇺🇸cd']);
    expect(splitCueAt([cue('a', 0, 1000, 'กทำก')], 'a', 2).map((c) => c.text)).toEqual(['กทำ', 'ก']);
  });
});

describe('nudgeCue with the take length', () => {
  const cues = [cue('a', 0, 1000, 'one'), cue('b', 1000, 3950, 'two')];

  it('does not move the last caption’s end past the end of the take', () => {
    const once = nudgeCue(cues, 'b', 'end', 100, 4000);
    expect(once[1]).toMatchObject({ endMs: 4000 });
    expect(nudgeCue(once, 'b', 'end', 100, 4000)).toBe(once);
    expect(canNudgeCue(once, 1, 'end', 100, 4000)).toBe(false);
    expect(canNudgeCue(once, 1, 'end', -100, 4000)).toBe(true);
  });

  it('has no limit when the take length is unknown, and never pulls in a caption that is already past it', () => {
    expect(nudgeCue(cues, 'b', 'end', 100)[1]).toMatchObject({ endMs: 4050 });
    const past = [cue('a', 0, 5000, 'long')];
    expect(canNudgeCue(past, 0, 'end', 100, 4000)).toBe(false);
    expect(nudgeCue(past, 'a', 'end', -100, 4000)[0]).toMatchObject({ endMs: 4900 });
  });
});
