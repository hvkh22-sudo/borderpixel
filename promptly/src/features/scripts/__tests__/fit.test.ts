import { fitReport, fitState } from '../fit';

describe('fit meter', () => {
  it('classifies against a target with a 10 % tight band', () => {
    expect(fitState(20, 30)).toBe('fits');
    expect(fitState(27, 30)).toBe('fits');
    expect(fitState(28, 30)).toBe('tight');
    expect(fitState(30, 30)).toBe('tight');
    expect(fitState(31, 30)).toBe('over');
  });

  it('reports the smallest length the script fits, and the margin', () => {
    expect(fitReport(22)).toMatchObject({ best: 30, marginSec: 8 });
    expect(fitReport(22).targets.map((t) => t.state)).toEqual(['over', 'fits', 'fits', 'fits']);
    expect(fitReport(59)).toMatchObject({ best: 60, marginSec: 1 });
    expect(fitReport(59).targets[2]!.state).toBe('tight');
    expect(fitReport(102)).toMatchObject({ best: null, marginSec: 12 });
    expect(fitReport(0)).toMatchObject({ best: 15, marginSec: 15 });
  });
});
