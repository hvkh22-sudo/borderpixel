const { conflicts, flagOn, htmlText, CLAIMS } = require('../storeClaims');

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

  it('catches "burn them in" phrasing', () => {
    expect(conflicts({}, { 'e.txt': 'Edit them, then burn them in or export an SRT file.' })).toEqual([{ flag: 'burnIn', file: 'e.txt' }]);
  });

  it('reads only the visible text of a web page', () => {
    const html = '<style>.ai{}</style><!-- AI note --><h3>AI&nbsp;Script&nbsp;Studio</h3><script>var AI=1</script><p>Plain</p>';
    expect(htmlText(html).trim()).toBe('AI Script Studio Plain');
    expect(conflicts({}, { 'p.html': htmlText('<p class="AI">Voice Follow</p><!-- AI -->') }, ['aiStudio'])).toEqual([]);
  });
});

// Launch build review 2026-12-13.
describe('store claims that no build backs', () => {
  const { shotTexts } = require('../storeClaims');
  it('flags "advanced display and recording options" as a Pro benefit in every build', () => {
    const t = { 'en.txt': 'Pro unlocks unlimited Voice Follow and advanced display and recording options.', 'he.txt': 'Pro פותח מעקב קולי ואפשרויות תצוגה והקלטה מתקדמות.' };
    expect(conflicts({ EXPO_PUBLIC_FLAG_BURN_IN: 'on' }, t)).toEqual([
      { flag: 'proAdvancedOptions', file: 'en.txt' },
      { flag: 'proAdvancedOptions', file: 'he.txt' },
    ]);
  });
  it('treats captions exported "as video" as a burn-in promise', () => {
    expect(conflicts({}, { 's.txt': 'Edit, style and export them as video or SRT.', 'h.txt': 'מייצאים כסרטון או כקובץ SRT' })).toEqual([
      { flag: 'burnIn', file: 's.txt' },
      { flag: 'burnIn', file: 'h.txt' },
    ]);
  });
  it('reads the copy of the launch screenshot manifests, not their notes', () => {
    const texts = shotTexts();
    expect(Object.keys(texts).sort()).toEqual(['scripts/store-screenshots/manifest-simulator.json', 'scripts/store-screenshots/manifest.json']);
    expect(conflicts({}, texts, ['aiStudio'])).toEqual([]);
  });
});
