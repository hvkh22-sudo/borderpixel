// Kept apart from repositories.test.ts so mutation testing (which instruments repositories.ts and
// runs repositories.test.ts) does not count the instrumented code's own string calls.
import { deriveTitle } from '../repositories';

describe('deriveTitle on a long script', () => {
  afterEach(() => jest.restoreAllMocks());

  // The editor derives the title on every keystroke, so it must read only up to the first non-blank
  // line instead of splitting the whole body. Checked by counting string calls, not by timing, so a
  // loaded CI runner cannot make it flaky.
  it('reads only up to the first non-blank line', () => {
    const body = `\n\n  My script title  \n${'a line of the script\n'.repeat(20000)}`;
    const split = jest.spyOn(String.prototype, 'split');
    const indexOf = jest.spyOn(String.prototype, 'indexOf');
    expect(deriveTitle(body, 'Untitled')).toBe('My script title');
    const ownCalls = (calls: unknown[][]) => calls.filter((args) => args[0] === '\n').length;
    expect(ownCalls(split.mock.calls)).toBe(0);
    // Two blank lines, then the title line: three line breaks looked up, not 20,000.
    expect(ownCalls(indexOf.mock.calls)).toBeLessThanOrEqual(3);
  });
});
