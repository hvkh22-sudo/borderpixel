const { conflicts, flagOn, CLAIMS } = require('../storeClaims');

describe('store claims versus build flags', () => {
  const texts = { 'a.txt': 'Export the video with captions burned in.', 'b.txt': 'ייצוא עם כתוביות צרובות', 'c.txt': 'Scroll at your pace.' };

  it('reads flag defaults like the app does', () => {
    expect(flagOn(CLAIMS.burnIn, {})).toBe(false);
    expect(flagOn(CLAIMS.burnIn, { EXPO_PUBLIC_FLAG_BURN_IN: 'on' })).toBe(true);
    expect(flagOn(CLAIMS.captions, {})).toBe(true);
    expect(flagOn(CLAIMS.captions, { EXPO_PUBLIC_FLAG_CAPTIONS: 'off' })).toBe(false);
  });

  it('flags burn-in promised in English and Hebrew when the build has it off', () => {
    expect(conflicts({}, texts)).toEqual([
      { flag: 'burnIn', file: 'a.txt' },
      { flag: 'burnIn', file: 'b.txt' },
    ]);
    expect(conflicts({ EXPO_PUBLIC_FLAG_BURN_IN: 'on' }, texts)).toEqual([]);
  });

  it('treats a feature switched off outside the build (AI) as a conflict wherever promised', () => {
    expect(conflicts({}, { 'd.txt': 'AI writes your script' }, ['aiStudio'])).toEqual([{ flag: 'aiStudio', file: 'd.txt' }]);
    expect(conflicts({}, { 'd.txt': 'Said with a smile' }, ['aiStudio'])).toEqual([]);
  });
});
