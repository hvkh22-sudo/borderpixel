/**
 * Voice Follow benchmark as a regression guard, English and Hebrew: 25 simulated takes per language
 * under 11 conditions, fed to the real aligner. The other five languages are in
 * benchmarkLanguages.test.ts; the checks and thresholds are in ../benchmark/guard.ts
 * (docs/testing/voice-follow-benchmark.md). Set VF_BENCH_PRINT=1 to print the table.
 */
import { describeBenchmarkGuard } from '../benchmark/guard';

describeBenchmarkGuard(['en', 'he']);
