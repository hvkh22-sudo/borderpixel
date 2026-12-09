// Timing test, kept apart from marks.test.ts so mutation testing (which instruments marks.ts and
// runs only marks.test.ts) does not time instrumented code. The budget is the same in every run.
import { countPauses, markSpans, styledPieces } from '../marks';

describe('marks on a 10,000-word script', () => {
  // Measured locally at about 1 ms (markSpans) and 0.5 ms (styledPieces) per call; the budget is
  // 20x that, so a loaded CI runner does not fail it, while an accidental quadratic pass would.
  it('parses and styles the whole text quickly', () => {
    const words: string[] = [];
    for (let i = 0; i < 10000; i++) words.push(i % 50 === 0 ? '//' : i % 37 === 0 ? `*w${i}*` : `word${i}`);
    const text = words.join(' ');
    const best = (fn: () => void) =>
      Math.min(
        ...[0, 1, 2].map(() => {
          const t0 = performance.now();
          for (let k = 0; k < 10; k++) fn();
          return (performance.now() - t0) / 10;
        }),
      );
    expect(best(() => markSpans(text))).toBeLessThan(20);
    expect(best(() => styledPieces(text, 30000))).toBeLessThan(20);
    expect(countPauses(text)).toBe(200);
  });
});
