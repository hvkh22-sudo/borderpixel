const { bundlePackages, authorName, fallbackText, licenseId } = require('../licenses');

describe('open-source notices generator', () => {
  it('reads package names and directories from source-map paths, preferring the top-level copy', () => {
    const m = bundlePackages([
      '/node_modules/expo/node_modules/@expo/cli/build/x.js',
      '/node_modules/react/index.js',
      '/node_modules/a/node_modules/react/index.js',
      '/src/app/index.tsx',
    ]);
    expect([...m.entries()].sort()).toEqual([
      ['@expo/cli', 'node_modules/expo/node_modules/@expo/cli'],
      ['react', 'node_modules/react'],
    ]);
  });

  it('keeps names but drops e-mail addresses and URLs from authors', () => {
    expect(authorName('Jane Doe <jane@example.com> (https://example.com)')).toBe('Jane Doe');
    expect(authorName({ name: 'Acme, Inc.' })).toBe('Acme, Inc.');
    expect(authorName(undefined)).toBeNull();
  });

  it('writes a standard MIT text only for MIT packages with a known holder', () => {
    expect(fallbackText('@react-native/js-polyfills', {}, 'MIT')).toMatch(/^MIT License\n\nCopyright \(c\) Meta Platforms/);
    expect(fallbackText('x', { author: 'A B <a@b.c>' }, 'MIT')).toMatch(/Copyright \(c\) A B\n/);
    expect(fallbackText('x', {}, 'MIT')).toBe('');
    expect(fallbackText('x', { author: 'A' }, 'Apache-2.0')).toBe('');
  });

  it('reads old-style license fields', () => {
    expect(licenseId({ license: 'MIT' })).toBe('MIT');
    expect(licenseId({ licenses: [{ type: 'MIT' }, { type: 'Apache-2.0' }] })).toBe('MIT OR Apache-2.0');
    expect(licenseId({})).toBe('UNKNOWN');
  });
});

// B26: native libraries linked by CocoaPods and Gradle (not in the JS bundle) need a notice too.
describe('native library notices', () => {
  const fs = require('fs');
  const path = require('path');
  const os = require('os');
  const { nativeDependencies, unlicensedNative, unusedNative, buildNative, NATIVE_LIBRARIES } = require('../licenses');
  const ROOT = path.resolve(__dirname, '../..');

  it('finds pods and Gradle artifacts declared by a native package', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'native-'));
    const pkg = path.join(dir, 'node_modules', 'some-native');
    fs.mkdirSync(path.join(pkg, 'ios'), { recursive: true });
    fs.mkdirSync(path.join(pkg, 'android'), { recursive: true });
    const rn = path.join(dir, 'node_modules', 'react-native');
    fs.mkdirSync(path.join(rn, 'third-party-podspecs'), { recursive: true });
    fs.writeFileSync(path.join(rn, 'package.json'), JSON.stringify({ name: 'react-native', version: '0.0.0' }));
    fs.writeFileSync(path.join(rn, 'React-Core.podspec'), "Pod::Spec.new do |s|\n  s.dependency 'glog'\nend\n");
    fs.writeFileSync(path.join(rn, 'third-party-podspecs', 'glog.podspec'), '');
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ dependencies: { 'some-native': '1.0.0', 'react-native': '0.0.0' } }));
    fs.writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({ name: 'some-native', version: '1.0.0' }));
    fs.writeFileSync(
      path.join(pkg, 'ios', 'SomeNative.podspec'),
      "Pod::Spec.new do |s|\n  s.dependency 'ExternalKit', '1.2.3'\n  s.dependency \"SomeNative/Core\"\n  s.dependency 'React-Core'\n  s.test_spec 'Tests' do |test_spec|\n    test_spec.dependency 'OHHTTPStubs'\n  end\nend\n",
    );
    fs.writeFileSync(
      path.join(pkg, 'android', 'build.gradle'),
      "dependencies {\n  implementation 'com.facebook.react:react-native:+'\n  implementation \"com.example.lib:thing:$v\"\n  api(\"org.sample:other:2.0\")\n  testImplementation 'junit:junit:4.13'\n}\n",
    );
    const deps = nativeDependencies(dir);
    // React Native's own pods are covered by its npm entry; its third-party pods (glog) and test-only pods are not.
    expect(deps.map((d) => `${d.platform} ${d.id}`).sort()).toEqual(['android com.example.lib:thing', 'android org.sample:other', 'ios ExternalKit', 'ios glog']);
    const libs = [{ name: 'External Kit', license: 'MIT', pods: ['ExternalKit'], maven: ['com.example.lib:'] }];
    expect(unlicensedNative(deps, libs).map((d) => d.id)).toEqual(['org.sample:other', 'glog']);
  });

  it('has an entry for every native library the app links (add one to scripts/native-licenses/libraries.json)', () => {
    const missing = unlicensedNative(nativeDependencies(ROOT), NATIVE_LIBRARIES).map((d) => `${d.platform} ${d.id} (from ${d.from})`);
    expect(missing).toEqual([]);
  });

  it('lists no entry that nothing links any more (entries reached through another library say "via")', () => {
    expect(unusedNative(nativeDependencies(ROOT), NATIVE_LIBRARIES).map((l) => l.name)).toEqual([]);
  });

  it('covers the libraries the dependency audit named', () => {
    const deps = nativeDependencies(ROOT).map((d) => d.id);
    for (const id of ['RCT-Folly', 'boost', 'glog', 'fmt', 'PurchasesHybridCommon', 'com.revenuecat.purchases:purchases-hybrid-common', 'androidx.media3:media3-transformer', 'androidx.camera:camera-core'])
      expect(deps).toContain(id);
  });

  it('every shown entry has a license file with a copyright notice or a full license text, and is not copyleft', () => {
    const { native, texts } = buildNative(NATIVE_LIBRARIES);
    for (const n of native) {
      expect([n.name, (texts[n.textId] ?? '').length > 500]).toEqual([n.name, true]);
      expect(n.license).not.toMatch(/GPL|SSPL/);
    }
  });

  it('the committed notices match the table (re-run `node scripts/licenses.js --native`)', () => {
    const committed = require('../../src/generated/licenses.json');
    const { native, texts } = buildNative(NATIVE_LIBRARIES);
    expect(committed.native).toEqual(native);
    for (const id of Object.keys(texts)) expect([id, committed.texts[id]]).toEqual([id, texts[id]]);
  });
});
