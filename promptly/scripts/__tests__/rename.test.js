const { replaceName, replaceIds, updateAppJson, parseArgs } = require('../rename');

describe('rename', () => {
  it('replaces the visible name as a whole word only', () => {
    expect(replaceName('Promptly Pro unlocks more', 'ReadyTake')).toBe('ReadyTake Pro unlocks more');
    expect(replaceName('"Promptly" would like to use the camera', 'ReadyTake')).toBe('"ReadyTake" would like to use the camera');
    expect(replaceName('הסרטון הראשון שלי ב-Promptly', 'ReadyTake')).toBe('הסרטון הראשון שלי ב-ReadyTake');
    expect(replaceName('PromptlyMedia promptly-media promptly', 'ReadyTake')).toBe('PromptlyMedia promptly-media promptly');
  });

  it('replaces the app id and the deep-link scheme', () => {
    const yaml = 'appId: app.promptly.placeholder\n- openLink: promptly://export/x\n# promptly-media stays';
    expect(replaceIds(yaml, 'readytake', 'com.example.readytake')).toBe(
      'appId: com.example.readytake\n- openLink: readytake://export/x\n# promptly-media stays',
    );
  });

  it('sets name, slug, scheme and both store ids in app.json, leaving the rest', () => {
    const app = { expo: { name: 'Promptly', slug: 'promptly', scheme: 'promptly', ios: { bundleIdentifier: 'app.promptly.placeholder', supportsTablet: true }, android: { package: 'app.promptly.placeholder', versionCode: 3 } } };
    const out = updateAppJson(app, { name: 'ReadyTake', scheme: 'readytake', id: 'com.example.readytake' });
    expect(out.expo).toEqual({ name: 'ReadyTake', slug: 'readytake', scheme: 'readytake', ios: { bundleIdentifier: 'com.example.readytake', supportsTablet: true }, android: { package: 'com.example.readytake', versionCode: 3 } });
    expect(app.expo.name).toBe('Promptly');
  });

  it('refuses bad or missing arguments and defaults to a dry run', () => {
    expect(parseArgs(['--name', 'ReadyTake', '--scheme', 'readytake', '--id', 'com.example.readytake'])).toEqual({ write: false, name: 'ReadyTake', scheme: 'readytake', id: 'com.example.readytake' });
    expect(() => parseArgs(['--name', 'Promptly', '--scheme', 'x1', '--id', 'com.a.b'])).toThrow('--name');
    expect(() => parseArgs(['--name', 'A', '--scheme', 'Bad', '--id', 'com.a.b'])).toThrow('--scheme');
    expect(() => parseArgs(['--name', 'A', '--scheme', 'abc', '--id', 'app.promptly.placeholder'])).toThrow('--id');
    expect(() => parseArgs(['--oops'])).toThrow('unknown argument');
  });
});
