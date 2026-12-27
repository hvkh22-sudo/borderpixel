const { applyTestflightConfig } = require('../testflightConfig');

const easJson = { submit: { testflight: { ios: {} } } };

describe('testflight config', () => {
  // Approved by the founder on 2026-12-27 (DECISIONS.md D13). After the first upload no store lets it change.
  it("keeps the app's permanent id, the same on both platforms", () => {
    const { ios, android } = require('../../app.json').expo;
    expect(ios.bundleIdentifier).toBe('com.borderpixel.teleprompter');
    expect(android.package).toBe('com.borderpixel.teleprompter');
  });

  it('adds the App Store Connect app id only when given', () => {
    expect(applyTestflightConfig(easJson).submit.testflight.ios).toEqual({});
    expect(applyTestflightConfig(easJson, '6451234567').submit.testflight.ios).toEqual({
      ascAppId: '6451234567',
      // B-submit: `eas submit --non-interactive` reads the API key from the submit profile only, not from the
      // EXPO_ASC_* variables. eas-json expands "$NAME" in exactly these three fields at submit time.
      ascApiKeyPath: '$EXPO_ASC_API_KEY_PATH',
      ascApiKeyId: '$EXPO_ASC_KEY_ID',
      ascApiKeyIssuerId: '$EXPO_ASC_ISSUER_ID',
    });
    expect(() => applyTestflightConfig(easJson, 'abc')).toThrow(/app id/);
    expect(easJson.submit.testflight.ios).toEqual({}); // input untouched
  });
});
