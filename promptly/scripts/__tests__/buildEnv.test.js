const { applyPublicEnv } = require('../buildEnv');

const eas = { build: { testflight: { env: { EXPO_PUBLIC_FLAG_BURN_IN: 'on' } }, play: {} } };

describe('public build values from CI secrets', () => {
  it('copies well-formed RevenueCat keys into the profile and keeps its other values', () => {
    const { eas: out, set } = applyPublicEnv(eas, 'testflight', { EXPO_PUBLIC_RC_IOS_KEY: 'appl_AbCdEf123456', OTHER: 'x' });
    expect(out.build.testflight.env).toEqual({ EXPO_PUBLIC_FLAG_BURN_IN: 'on', EXPO_PUBLIC_RC_IOS_KEY: 'appl_AbCdEf123456' });
    expect(set).toEqual(['EXPO_PUBLIC_RC_IOS_KEY']);
    expect(eas.build.testflight.env).not.toHaveProperty('EXPO_PUBLIC_RC_IOS_KEY');
  });

  it('creates the env block when the profile has none, and trims stray whitespace', () => {
    const { eas: out } = applyPublicEnv(eas, 'play', { EXPO_PUBLIC_RC_ANDROID_KEY: ' goog_AbCdEf123456\n' });
    expect(out.build.play.env).toEqual({ EXPO_PUBLIC_RC_ANDROID_KEY: 'goog_AbCdEf123456' });
  });

  it('sets nothing when the secrets are absent or empty', () => {
    expect(applyPublicEnv(eas, 'play', { EXPO_PUBLIC_RC_ANDROID_KEY: '' }).set).toEqual([]);
  });

  it('rejects a key that is present but malformed, such as a secret key or the wrong platform', () => {
    expect(() => applyPublicEnv(eas, 'play', { EXPO_PUBLIC_RC_ANDROID_KEY: 'sk_live_123456789012' })).toThrow(/does not look like/);
    expect(() => applyPublicEnv(eas, 'testflight', { EXPO_PUBLIC_RC_IOS_KEY: 'goog_AbCdEf123456' })).toThrow(/does not look like/);
  });

  it('fails on an unknown profile', () => {
    expect(() => applyPublicEnv(eas, 'nope', {})).toThrow(/no build profile/);
  });
});
