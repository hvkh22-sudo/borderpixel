/**
 * Shared regression guard for the simulated Voice Follow benchmark, used by
 * __tests__/benchmark.test.ts (English, Hebrew) and __tests__/benchmarkLanguages.test.ts (Spanish,
 * Portuguese, French, German, Arabic); two files so Jest runs them in parallel.
 *
 * Thresholds sit a little below the values measured on 2026-12-13
 * (docs/testing/voice-follow-benchmark.md), per language where the languages differ, so a change
 * that makes following worse fails. A simulation, not real speech: see the doc. Test-only.
 */
import type { BenchLanguage } from './corpus';
import { formatSummary, runBenchmark, type Condition } from './harness';

export interface Thresholds {
  /** False jumps per 1,000 words allowed under recognizer errors, ad-libs and stumbles. */
  calmFalseJumps: number;
  riffsOnLine: number;
  riffsFalseJumps: number;
  skipsOnLine: number;
  skipsRecoveryP90: number;
  restartsOnLine: number;
  restartsRecoveryP90: number;
  combinedOnLine: number;
  combinedFalseJumps: number;
}

const BASE: Thresholds = {
  calmFalseJumps: 0,
  riffsOnLine: 0.95,
  riffsFalseJumps: 3.5,
  skipsOnLine: 0.93,
  skipsRecoveryP90: 7,
  restartsOnLine: 0.92,
  restartsRecoveryP90: 10,
  combinedOnLine: 0.88,
  combinedFalseJumps: 2,
};

/**
 * Measured 2026-12-13 (see the doc's table). Overrides only where a language measured below BASE:
 * - es: one ad-lib phrase ("me encanta esta parte") shares words with the script (0.5 false jumps
 *   per 1,000 words), and restarts measured 91.9% on the line.
 * - ar: riffs 95.1% on the line with 4.3 false jumps; combined 87.5% with 3.1. Arabic words carry
 *   their articles and conjunctions, so a scrambled later word is more often a unique match.
 */
export const THRESHOLDS: Record<BenchLanguage, Thresholds> = {
  en: BASE,
  he: BASE,
  es: { ...BASE, calmFalseJumps: 1, restartsOnLine: 0.9 },
  pt: BASE,
  fr: BASE,
  de: BASE,
  ar: { ...BASE, riffsOnLine: 0.93, riffsFalseJumps: 5, combinedOnLine: 0.86, combinedFalseJumps: 3.5 },
};

export function describeBenchmarkGuard(languages: BenchLanguage[]): void {
  const rows = runBenchmark(undefined, 25, languages);
  const row = (lang: BenchLanguage, c: Condition) => rows.find((r) => r.lang === lang && r.condition === c)!;

  if (process.env.VF_BENCH_PRINT) {
    console.log(formatSummary(rows));
  }

  describe(`Voice Follow benchmark (simulated): ${languages.join(', ')}`, () => {
    it.each(languages)('%s: follows every take to the end', (lang) => {
      for (const r of rows.filter((x) => x.lang === lang)) expect([r.condition, r.completed]).toEqual([r.condition, 1]);
    });

    it.each(languages)('%s: clean, spelling, pauses and numbers stay on the line', (lang) => {
      for (const c of ['clean', 'spelling', 'pauses', 'numbers'] as Condition[]) expect([c, row(lang, c).onLine]).toEqual([c, 1]);
    });

    it.each(languages)('%s: recognizer errors, ad-libs and stumbles barely move it off the line', (lang) => {
      for (const c of ['asrErrors', 'adLibs', 'repeats'] as Condition[]) {
        expect([c, row(lang, c).onLine >= 0.99]).toEqual([c, true]);
        expect([c, row(lang, c).falseJumpsPer1k <= THRESHOLDS[lang].calmFalseJumps]).toEqual([c, true]);
      }
    });

    it.each(languages)('%s: off-script talk rarely pulls it ahead', (lang) => {
      const t = THRESHOLDS[lang];
      expect(row(lang, 'riffs').onLine).toBeGreaterThanOrEqual(t.riffsOnLine);
      expect(row(lang, 'riffs').falseJumpsPer1k).toBeLessThanOrEqual(t.riffsFalseJumps);
    });

    it.each(languages)('%s: catches up after a skipped sentence and follows a restart', (lang) => {
      const t = THRESHOLDS[lang];
      expect(row(lang, 'skips').onLine).toBeGreaterThanOrEqual(t.skipsOnLine);
      expect(row(lang, 'skips').recoveryP90).toBeLessThanOrEqual(t.skipsRecoveryP90);
      expect(row(lang, 'restarts').onLine).toBeGreaterThanOrEqual(t.restartsOnLine);
      expect(row(lang, 'restarts').recoveryP90).toBeLessThanOrEqual(t.restartsRecoveryP90);
    });

    it.each(languages)('%s: everything at once', (lang) => {
      const t = THRESHOLDS[lang];
      expect(row(lang, 'combined').onLine).toBeGreaterThanOrEqual(t.combinedOnLine);
      expect(row(lang, 'combined').falseJumpsPer1k).toBeLessThanOrEqual(t.combinedFalseJumps);
    });
  });
}
