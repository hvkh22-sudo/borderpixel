const { applyPlayConfig, validPackage } = require('../playConfig');

const app = { expo: { android: { package: 'app.promptly.placeholder', permissions: ['android.permission.CAMERA'] } } };
const eas = { build: {}, submit: { play: { android: { track: 'internal', releaseStatus: 'draft' } } } };

describe('playConfig', () => {
  it('accepts real packages and rejects placeholders and bad shapes', () => {
    expect(validPackage('com.example.teleprompter')).toBe(true);
    expect(validPackage('com.example_app.v2')).toBe(true);
    for (const bad of ['app.promptly.placeholder', 'single', 'com.1abc', 'com.-x', 'com.ex ample', '', undefined]) {
      expect(validPackage(bad)).toBe(false);
    }
  });

  it('sets the package and keeps the rest of the Android config', () => {
    const { app: out } = applyPlayConfig(app, eas, 'com.example.teleprompter');
    expect(out.expo.android).toEqual({ package: 'com.example.teleprompter', permissions: ['android.permission.CAMERA'] });
    expect(app.expo.android.package).toBe('app.promptly.placeholder');
  });

  it('adds the key path to the play submit profile without dropping track or status', () => {
    const { eas: out } = applyPlayConfig(app, eas, 'com.example.teleprompter', '/tmp/key.json');
    expect(out.submit.play.android).toEqual({ track: 'internal', releaseStatus: 'draft', serviceAccountKeyPath: '/tmp/key.json' });
  });

  it('throws on an invalid package', () => {
    expect(() => applyPlayConfig(app, eas, 'nope')).toThrow('invalid Android package');
  });
});
