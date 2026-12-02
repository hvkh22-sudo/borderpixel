/**
 * @jest-environment node
 */
/* Large-data checks: a long-time user's library and a two-hour take. Bounds are loose (CI runners
 * vary); they catch accidental quadratic work, not small regressions. */
import { correctWithScript, cueAt, fixOverlaps, segmentWords, segmentsToWords, toSrt, parseSrt, shiftAll } from '../features/captions/captions';
import { migrate } from '../storage/migrations';
import { ScriptRepository } from '../storage/repositories';
import { createTestDb } from '../storage/__tests__/nodeSqlite';

const best = async (runs: number, f: () => unknown | Promise<unknown>) => {
  let min = Infinity;
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    await f();
    min = Math.min(min, performance.now() - t0);
  }
  return min;
};

describe('library with 1,000 scripts', () => {
  it('lists, searches and filters quickly, and returns the right rows', async () => {
    const db = createTestDb();
    await migrate(db);
    let n = 0;
    const scripts = new ScriptRepository({ db, newId: () => `id${++n}`, now: () => 1_000_000 + n });
    const body = Array.from({ length: 300 }, (_, i) => `word${i % 50}`).join(' ');
    for (let i = 0; i < 1000; i++) await scripts.create({ title: `Script ${i}`, body: i === 777 ? `${body} pineapple` : body });
    expect(await scripts.list()).toHaveLength(1000);
    expect(await best(3, () => scripts.list())).toBeLessThan(300);
    expect(await best(3, () => scripts.list({ sort: 'recent', limit: 3 }))).toBeLessThan(50);
    const hit = await scripts.list({ query: 'pineapple' });
    expect(hit.map((s) => s.title)).toEqual(['Script 777']);
    expect(await best(3, () => scripts.list({ query: 'pineapple' }))).toBeLessThan(300);
    expect(await best(3, () => scripts.list({ sort: 'title' }))).toBeLessThan(300);
  });
});

describe('captions for a two-hour take', () => {
  // ~150 words per minute for 120 minutes, drawn from a 2,500-word vocabulary with word lengths
  // from 2 to 12 letters (like real speech), with a recognizer-style typo in every tenth long word.
  const WORDS = 18_000;
  const SYLLABLES = ['ka', 'to', 'mi', 'ren', 'sol', 'va', 'du', 'pel', 'ash', 'ib', 'on', 'gra'];
  let seed = 42;
  const rand = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  const VOCAB = [...new Set(Array.from({ length: 4000 }, () => Array.from({ length: 1 + rand(5) }, () => SYLLABLES[rand(SYLLABLES.length)]).join('')))].slice(0, 2500);
  const scriptWords = Array.from({ length: WORDS }, () => VOCAB[rand(VOCAB.length)]!);
  const script = scriptWords.join(' ');
  const typo = (w: string) => `${w.slice(0, -1)}${w.endsWith('z') ? 'y' : 'z'}`;
  const segments = scriptWords.map((w, i) => ({ text: i % 10 === 3 && w.length >= 6 ? typo(w) : w, startMs: i * 400, endMs: i * 400 + 350, confidence: 0.9 }));

  it('builds, corrects, edits and exports the cues in bounded time and memory', async () => {
    const words = segmentsToWords(segments);
    expect(words).toHaveLength(WORDS);
    let cues = segmentWords(words);
    expect(await best(2, () => segmentWords(words))).toBeLessThan(500);
    expect(cues.length).toBeGreaterThan(2000);
    // Cues stay in order, inside the take, without overlaps.
    cues = fixOverlaps(cues);
    for (let i = 1; i < cues.length; i++) expect(cues[i]!.startMs).toBeGreaterThanOrEqual(cues[i - 1]!.endMs);
    expect(cues.at(-1)!.endMs).toBeLessThanOrEqual(WORDS * 400 + 1000);

    // Script spelling: the full alignment table would be 18,000 × 18,000 cells (gigabytes).
    let corrected = words;
    const ms = await best(1, () => (corrected = correctWithScript(words, script)));
    expect(ms).toBeLessThan(20_000);
    const fixed = corrected.filter((w, i) => w.text === scriptWords[i]).length;
    expect(fixed / WORDS).toBeGreaterThan(0.98); // the typos were corrected along the whole take

    expect(await best(3, () => shiftAll(cues, 100))).toBeLessThan(200);
    // Playback asks for the active cue ten times a second.
    expect(await best(3, () => { for (let t = 0; t < 1000; t++) cueAt(cues, t * 7000); })).toBeLessThan(300);

    const srt = toSrt(cues);
    expect(await best(2, () => toSrt(cues))).toBeLessThan(500);
    const back = parseSrt(srt);
    expect(back).toHaveLength(cues.length);
    expect(back.at(-1)!.text).toBe(cues.at(-1)!.text);
  }, 60_000);

  it('a ten-minute take against its script takes well under a second per minute of video', async () => {
    const n = 1500;
    const w = segmentsToWords(segments.slice(0, n));
    const ms = await best(2, () => correctWithScript(w, scriptWords.slice(0, n).join(' ')));
    expect(ms).toBeLessThan(3000);
  });

  it('keeps correcting after the speaker skips a long part of the script', () => {
    // Says the first 1,500 words, skips 3,000, continues for 3,000 more.
    const said = [...segments.slice(0, 1500), ...segments.slice(4500, 7500)];
    const out = correctWithScript(segmentsToWords(said), script);
    const expected = [...scriptWords.slice(0, 1500), ...scriptWords.slice(4500, 7500)];
    const tail = out.slice(-1000).filter((x, i) => x.text === expected[expected.length - 1000 + i]).length;
    expect(tail).toBeGreaterThan(950);
  });
});
