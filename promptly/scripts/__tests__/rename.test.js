const fs = require('fs');
const path = require('path');
const { replaceName, replaceIds, updateAppJson, parseArgs, xcodeName, replaceXcodeName, replaceFilePrefix, targets, plan } = require('../rename');

const ID = require('../../app.json').expo.ios.bundleIdentifier;

describe('rename', () => {
  it('replaces the visible name as a whole word only', () => {
    expect(replaceName('Promptly Pro unlocks more', 'ReadyTake')).toBe('ReadyTake Pro unlocks more');
    expect(replaceName('"Promptly" would like to use the camera', 'ReadyTake')).toBe('"ReadyTake" would like to use the camera');
    expect(replaceName('הסרטון הראשון שלי ב-Promptly', 'ReadyTake')).toBe('הסרטון הראשון שלי ב-ReadyTake');
    expect(replaceName('PromptlyMedia promptly-media promptly', 'ReadyTake')).toBe('PromptlyMedia promptly-media promptly');
  });

  it('replaces the app id and the deep-link scheme', () => {
    const yaml = `appId: ${ID}\n- openLink: promptly://export/x\n# promptly-media stays`;
    expect(replaceIds(yaml, 'readytake', 'com.example.readytake')).toBe(
      'appId: com.example.readytake\n- openLink: readytake://export/x\n# promptly-media stays',
    );
    // Escaped, as inside a test's regular expression.
    expect(replaceIds(String.raw`/promptly:\/\/export/`, 'readytake', 'com.a.b')).toBe(String.raw`/readytake:\/\/export/`);
  });

  // The slug names the EAS project, which holds the build numbers: a new slug would start again at build 1,
  // and App Store Connect refuses a build number it already has for the version.
  it('sets name, scheme and both store ids in app.json, and leaves the slug and the rest', () => {
    const app = { expo: { name: 'Promptly', slug: 'promptly', scheme: 'promptly', ios: { bundleIdentifier: ID, supportsTablet: true }, android: { package: ID, versionCode: 3 } } };
    const out = updateAppJson(app, { name: 'ReadyTake', scheme: 'readytake', id: 'com.example.readytake' });
    expect(out.expo).toEqual({ name: 'ReadyTake', slug: 'promptly', scheme: 'readytake', ios: { bundleIdentifier: 'com.example.readytake', supportsTablet: true }, android: { package: 'com.example.readytake', versionCode: 3 } });
    expect(app.expo.name).toBe('Promptly');
  });

  it('refuses bad or missing arguments, and defaults to a dry run that keeps the store id', () => {
    expect(parseArgs(['--name', 'ReadyTake', '--scheme', 'readytake'])).toEqual({ write: false, name: 'ReadyTake', scheme: 'readytake', id: ID });
    expect(parseArgs(['--name', 'ReadyTake', '--scheme', 'readytake', '--id', 'com.example.readytake']).id).toBe('com.example.readytake');
    expect(() => parseArgs(['--name', 'Promptly', '--scheme', 'x1', '--id', 'com.a.b'])).toThrow('--name');
    expect(() => parseArgs(['--name', 'A', '--scheme', 'Bad', '--id', 'com.a.b'])).toThrow('--scheme');
    expect(() => parseArgs(['--name', 'A', '--scheme', 'abc', '--id', 'app.promptly.placeholder'])).toThrow('--id');
    expect(() => parseArgs(['--oops'])).toThrow('unknown argument');
  });

  it('replaces the name after a string escape, as in the Hebrew and Arabic dictionaries', () => {
    expect(replaceName("title: '\\u200FPromptly Pro', body: 'a\\nPromptly'", 'ReadyTake')).toBe("title: '\\u200FReadyTake Pro', body: 'a\\nReadyTake'");
    expect(replaceName('XPromptly', 'ReadyTake')).toBe('XPromptly');
  });

  it('names the Xcode project the way Expo prebuild does', () => {
    expect(xcodeName('Ready Take')).toBe('ReadyTake');
    expect(xcodeName('Re.Ad-y 2')).toBe('ReAdy2');
  });

  it('uses the Xcode name for build products and processes, and keeps the visible name elsewhere', () => {
    const ci = 'xcodebuild -workspace Promptly.xcworkspace -scheme Promptly\nbuild/Promptly.app Promptly-sim.zip\nprocess == "Promptly"\nReports/Promptly*.ips\nPromptly[1:2]\nOpen in "Promptly"?';
    expect(replaceName(replaceXcodeName(ci, 'ReadyTake'), 'Ready Take')).toBe(
      'xcodebuild -workspace ReadyTake.xcworkspace -scheme ReadyTake\nbuild/ReadyTake.app ReadyTake-sim.zip\nprocess == "ReadyTake"\nReports/ReadyTake*.ips\nReadyTake[1:2]\nOpen in "Ready Take"?',
    );
    // The same lines as they are written inside a test's regular expression.
    expect(replaceXcodeName(String.raw`/Promptly\.xcworkspace -scheme Promptly/`, 'ReadyTake')).toBe(String.raw`/ReadyTake\.xcworkspace -scheme ReadyTake/`);
  });

  it('renames the backup file prefix but never the backup format or the database', () => {
    const src = "'promptly-scripts-2026.json' /^promptly-scripts-.*/ 'promptly.scripts-backup' 'promptly.db' 'promptly-media'";
    expect(replaceFilePrefix(src, 'ready.take')).toBe("'ready-take-scripts-2026.json' /^ready-take-scripts-.*/ 'promptly.scripts-backup' 'promptly.db' 'promptly-media'");
  });

  it('refuses names that would break the string literals or have no Latin letter', () => {
    for (const name of ["Bob's Takes", 'פרומפטר', 'Ready Take ', 'Ready.']) {
      expect(() => parseArgs(['--name', name, '--scheme', 'abc', '--id', 'com.a.b'])).toThrow('--name');
    }
    expect(parseArgs(['--name', 'Ready Take', '--scheme', 'abc', '--id', 'com.a.b']).name).toBe('Ready Take');
  });

  // Runs on the real tree, before and after a rename.
  it('leaves the working name in no file it covers, app.json permission texts included', () => {
    const changes = new Map(plan({ name: 'Ready Take', scheme: 'readytake', id: 'com.example.readytake' }).map((c) => [c.file, c.after]));
    const root = path.resolve(__dirname, '../..');
    const { nameFiles, ciFiles } = targets();
    const covered = [...nameFiles, ...ciFiles, path.join(root, 'app.json')];
    const after = (f) => changes.get(f) ?? fs.readFileSync(f, 'utf8');
    expect(covered.filter((f) => /Promptly(?![A-Za-z])|promptly-scripts-/.test(after(f)) || after(f).includes(ID))).toEqual([]);
    for (const rel of ['src/localization/he.ts', 'src/storage/backup.ts', 'src/services/diagnostics.ts', '../.github/workflows/promptly-ci.yml', 'server/wrangler.toml']) {
      expect(covered).toContain(path.join(root, rel));
    }
  });
});
