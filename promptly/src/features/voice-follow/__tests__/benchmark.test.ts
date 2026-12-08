/**
 * Voice Follow benchmark as a regression guard: 50 simulated takes (25 English, 25 Hebrew) under 11
 * conditions, fed to the real aligner. Thresholds sit a little below the measured values
 * (docs/testing/voice-follow-benchmark.md), so a change that makes following worse fails here.
 * A simulation, not real speech: see the doc for what it does and does not show.
 * Set VF_BENCH_PRINT=1 to print the table.
 */
import { formatSummary, runBenchmark, type Condition } from '../benchmark/harness';

const rows = runBenchmark();
const row = (lang: 'en' | 'he', c: Condition) => rows.find((r) => r.lang === lang && r.condition === c)!;

if (process.env.VF_BENCH_PRINT) {
  // eslint-disable-next-line no-console
  console.log(formatSummary(rows));
}

describe('Voice Follow benchmark (simulated)', () => {
  it.each(['en', 'he'] as const)('%s: follows every take to the end', (lang) => {
    for (const r of rows.filter((x) => x.lang === lang)) expect([r.condition, r.completed]).toEqual([r.condition, 1]);
  });

  it.each(['en', 'he'] as const)('%s: clean, spelling, pauses and numbers stay on the line', (lang) => {
    for (const c of ['clean', 'spelling', 'pauses', 'numbers'] as Condition[]) expect([c, row(lang, c).onLine]).toEqual([c, 1]);
  });

  it.each(['en', 'he'] as const)('%s: recognizer errors, ad-libs and stumbles barely move it off the line', (lang) => {
    for (const c of ['asrErrors', 'adLibs', 'repeats'] as Condition[]) {
      expect(row(lang, c).onLine).toBeGreaterThanOrEqual(0.99);
      expect(row(lang, c).falseJumpsPer1k).toBe(0);
    }
  });

  it.each(['en', 'he'] as const)('%s: off-script talk rarely pulls it ahead', (lang) => {
    expect(row(lang, 'riffs').onLine).toBeGreaterThanOrEqual(0.95);
    expect(row(lang, 'riffs').falseJumpsPer1k).toBeLessThanOrEqual(3.5);
  });

  it.each(['en', 'he'] as const)('%s: catches up after a skipped sentence and follows a restart', (lang) => {
    expect(row(lang, 'skips').onLine).toBeGreaterThanOrEqual(0.93);
    expect(row(lang, 'skips').recoveryP90).toBeLessThanOrEqual(7);
    expect(row(lang, 'restarts').onLine).toBeGreaterThanOrEqual(0.92);
    expect(row(lang, 'restarts').recoveryP90).toBeLessThanOrEqual(10);
  });

  it.each(['en', 'he'] as const)('%s: everything at once', (lang) => {
    expect(row(lang, 'combined').onLine).toBeGreaterThanOrEqual(0.88);
    expect(row(lang, 'combined').falseJumpsPer1k).toBeLessThanOrEqual(2);
  });
});
