// Timing test, kept apart from repositories.test.ts so mutation testing (which instruments
// repositories.ts and runs repositories.test.ts) does not time instrumented code.
import { deriveTitle } from '../repositories';

describe('deriveTitle on a long script', () => {
  // The editor derives the title on every keystroke. Splitting a 200,000-line body into lines took
  // several milliseconds per call; reading up to the first non-blank line takes microseconds. The
  // budget is well above the latter, so a loaded CI runner does not fail it, while a whole-body pass would.
  it('reads only up to the first non-blank line', () => {
    const body = `\n\n  My script title  \n${'a line of the script\n'.repeat(200000)}`;
    const best = Math.min(
      ...[0, 1, 2].map(() => {
        const t0 = performance.now();
        for (let k = 0; k < 20; k++) deriveTitle(body, 'Untitled');
        return (performance.now() - t0) / 20;
      }),
    );
    expect(deriveTitle(body, 'Untitled')).toBe('My script title');
    expect(best).toBeLessThan(0.5);
  });
});
