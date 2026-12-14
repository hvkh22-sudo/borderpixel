/**
 * Voice Follow benchmark as a regression guard, Spanish, Portuguese, French, German and Arabic:
 * 25 simulated takes per language under 11 conditions, fed to the real aligner. Separate from
 * benchmark.test.ts so Jest runs the two in parallel; the checks and per-language thresholds are in
 * ../benchmark/guard.ts (docs/testing/voice-follow-benchmark.md). Set VF_BENCH_PRINT=1 to print the table.
 */
import { describeBenchmarkGuard } from '../benchmark/guard';

describeBenchmarkGuard(['es', 'pt', 'fr', 'de', 'ar']);
