/**
 * .github/scripts/ios-archive-check.py reads a device build the way App Store Connect does at upload
 * (workflow promptly-ios-device). Each case here breaks one thing in a small made-up archive and
 * expects that exact check to fail, so a green run in CI means the archive was really looked at.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const plist = require('@expo/plist').default;
const yaml = require('js-yaml');

const REPO = path.resolve(__dirname, '..', '..', '..');
const SCRIPT = path.join(REPO, '.github', 'scripts', 'ios-archive-check.py');
const appJson = require('../../app.json').expo;

const ARM64 = 0x0100000c;
const X86 = 0x01000007;
const IOS = 2;
const SIMULATOR = 7;
const pack = (v) => {
  const [a, b = 0, c = 0] = v.split('.').map(Number);
  return a * 65536 + b * 256 + c;
};

/** A 64-bit Mach-O with a build version and a symbol table of undefined (imported) names. */
function macho({ cpu = ARM64, platform = IOS, minos = '16.4', imports = [], extra = '' } = {}) {
  const strings = Buffer.from(`\0${imports.map((n) => `${n}\0`).join('')}`);
  const symbols = Buffer.alloc(16 * imports.length);
  let at = 1;
  imports.forEach((n, i) => {
    symbols.writeUInt32LE(at, 16 * i);
    symbols.writeUInt8(0x01, 16 * i + 4); // external, undefined
    at += Buffer.byteLength(n) + 1;
  });
  const head = Buffer.alloc(32 + 24 + 24);
  [0xfeedfacf, cpu, 0, 2, 2, 48, 0, 0].forEach((v, i) => head.writeUInt32LE(v, 4 * i));
  [0x32, 24, platform, pack(minos), pack('26.5'), 0].forEach((v, i) => head.writeUInt32LE(v, 32 + 4 * i));
  [0x2, 24, head.length, imports.length, head.length + symbols.length, strings.length].forEach((v, i) => head.writeUInt32LE(v, 56 + 4 * i));
  return Buffer.concat([head, symbols, strings, Buffer.from(extra)]);
}

/** A universal (fat) file, as an xcframework copied without stripping would leave behind. */
function fat(...slices) {
  const head = Buffer.alloc(8 + 20 * slices.length);
  head.writeUInt32BE(0xcafebabe, 0);
  head.writeUInt32BE(slices.length, 4);
  let offset = head.length;
  slices.forEach((s, i) => {
    [s.readUInt32LE(4), 0, offset, s.length, 0].forEach((v, k) => head.writeUInt32BE(v, 8 + 20 * i + 4 * k));
    offset += s.length;
  });
  return Buffer.concat([head, ...slices]);
}

const ORIENTATIONS = ['Portrait', 'PortraitUpsideDown', 'LandscapeLeft', 'LandscapeRight'].map((o) => `UIInterfaceOrientation${o}`);
const LANGS = appJson.plugins.find((p) => p[0] === 'expo-localization')[1].supportedLocales.ios;
// The app's own permission texts, so a rule that would refuse one of them fails here before a Mac build.
const texts = (lang) => Object.fromEntries(Object.entries(require(`../../locales/${lang}.json`).ios).filter(([k]) => k.endsWith('UsageDescription')));
const REQUIRED = ['NSCameraUsageDescription', 'NSMicrophoneUsageDescription', 'NSSpeechRecognitionUsageDescription', 'NSPhotoLibraryAddUsageDescription'];
const goodInfo = () => ({
  CFBundleIdentifier: 'com.example.app',
  CFBundleExecutable: 'App',
  CFBundleShortVersionString: '1.0.0',
  CFBundleVersion: '1',
  CFBundleSupportedPlatforms: ['iPhoneOS'],
  DTPlatformName: 'iphoneos',
  DTSDKName: 'iphoneos26.5',
  DTXcodeBuild: '17F113',
  MinimumOSVersion: '16.4',
  UIDeviceFamily: [1, 2],
  UISupportedInterfaceOrientations: ORIENTATIONS,
  'UISupportedInterfaceOrientations~ipad': ORIENTATIONS,
  UILaunchStoryboardName: 'SplashScreen',
  ITSAppUsesNonExemptEncryption: false,
  NSAppTransportSecurity: { NSAllowsArbitraryLoads: false },
  CFBundleLocalizations: LANGS,
  CFBundleIcons: { CFBundlePrimaryIcon: { CFBundleIconFiles: ['AppIcon60x60'] } },
  'CFBundleIcons~ipad': { CFBundlePrimaryIcon: { CFBundleIconFiles: ['AppIcon60x60', 'AppIcon76x76'] } },
  ...texts('en'),
});
const frameworkInfo = { CFBundleIdentifier: 'com.example.engine', CFBundlePackageType: 'FMWK', CFBundleShortVersionString: '1.0', CFBundleVersion: '1.0', MinimumOSVersion: '15.1' };

describe('ios-archive-check.py', () => {
  let root;
  let app;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'ios-archive-'));
    app = path.join(root, 'App.xcarchive', 'Products', 'Applications', 'App.app');
    fs.mkdirSync(path.join(root, 'App.xcarchive', 'dSYMs', 'App.app.dSYM'), { recursive: true });
    write('Info.plist', plist.build(goodInfo()));
    // As in the real app: LAContext comes with expo-secure-store, and Expo links the menu's protocol into every build.
    write('App', macho({ imports: ['_OBJC_CLASS_$_AVCaptureDevice', '_OBJC_CLASS_$_SFSpeechRecognizer', '_OBJC_CLASS_$_LAContext', '_OBJC_CLASS_$_NSUserDefaults', '_statfs', '_stat', '_mach_absolute_time'], extra: '\0DevMenuManagerProtocol\0' }));
    write('Assets.car', 'x');
    for (const f of ['AppIcon60x60@2x.png', 'AppIcon76x76@2x~ipad.png']) write(f, 'x');
    write('SplashScreen.storyboardc/Info.plist', plist.build({}));
    write('main.jsbundle', 'x');
    // The manifest app.json really declares, so a category that disappears from it fails here too.
    write('PrivacyInfo.xcprivacy', plist.build(appJson.ios.privacyManifests));
    for (const lang of LANGS) write(`${lang}.lproj/InfoPlist.strings`, plist.build(texts(lang)));
    write('Frameworks/engine.framework/engine', macho({ minos: '15.1' }));
    write('Frameworks/engine.framework/Info.plist', plist.build(frameworkInfo));
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  function write(rel, content) {
    const file = path.join(app, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
  const info = (patch) => write('Info.plist', plist.build(JSON.parse(JSON.stringify({ ...goodInfo(), ...patch }))));
  const run = (...args) => {
    const r = spawnSync('python3', ['-I', SCRIPT, path.join(root, 'App.xcarchive'), ...args], { encoding: 'utf8' });
    return { status: r.status, stderr: r.stderr, out: r.stdout, fails: r.stdout.split('\n').filter((l) => l.startsWith('FAIL')), warns: r.stdout.split('\n').filter((l) => l.startsWith('WARN')) };
  };
  const failsOnly = (re) => {
    const r = run();
    expect(r.stderr).toBe('');
    expect(r.status).toBe(1);
    expect(r.fails.length).toBeGreaterThan(0);
    for (const line of r.fails) expect(line).toMatch(re);
  };

  it('passes a complete device build without a single warning, and writes the summary', () => {
    const summary = path.join(root, 'summary.md');
    const r = run('--summary', summary);
    expect(r.stderr).toBe('');
    expect(r.fails).toEqual([]);
    expect(r.warns).toEqual([]);
    expect(r.status).toBe(0);
    expect(fs.readFileSync(summary, 'utf8')).toMatch(/\*\*0 failed\*\*, 0 warnings/);
  });

  it('fails a simulator build', () => {
    info({ CFBundleSupportedPlatforms: ['iPhoneSimulator'], DTPlatformName: 'iphonesimulator', DTSDKName: 'iphonesimulator26.5' });
    write('App', macho({ platform: SIMULATOR }));
    failsOnly(/not the simulator|iOS 26 SDK|built for iOS devices: App iOS Simulator/);
  });

  it('fails when the Expo development client left its local network text or services behind', () => {
    info({ NSBonjourServices: ['_expo._tcp'], NSLocalNetworkUsageDescription: 'Expo Dev Launcher uses the local network to discover development servers.' });
    failsOnly(/developer text a customer or reviewer would see|no local network keys/);
  });

  it.each(['EXDevLauncherController', 'DevMenuManager'])('fails when the development client itself is in the release binary: %s', (name) => {
    write('App', macho({ extra: `\0DevMenuManagerProtocol\0${name}\0` }));
    failsOnly(new RegExp(`development client is not in the release binary: \\['${name}'\\]`));
  });

  it.each(REQUIRED)('fails without %s', (key) => {
    info({ [key]: undefined });
    failsOnly(new RegExp(key));
  });

  it('fails when code references a guarded API that has no purpose string (ITMS-90683)', () => {
    write('Frameworks/engine.framework/engine', macho({ minos: '15.1', imports: ['_OBJC_CLASS_$_CLLocationManager'] }));
    failsOnly(/CLLocationManager .*NSLocationWhenInUseUsageDescription.*engine\.framework/);
  });

  it('fails without the Face ID text, because expo-secure-store references LAContext (ITMS-90683)', () => {
    info({ NSFaceIDUsageDescription: undefined });
    failsOnly(/LAContext .*NSFaceIDUsageDescription.*App/);
  });

  it('fails when a required-reason API is used but not declared (ITMS-91053)', () => {
    const manifest = JSON.parse(JSON.stringify(appJson.ios.privacyManifests));
    manifest.NSPrivacyAccessedAPITypes = manifest.NSPrivacyAccessedAPITypes.filter((t) => !t.NSPrivacyAccessedAPIType.endsWith('DiskSpace'));
    write('PrivacyInfo.xcprivacy', plist.build(manifest));
    failsOnly(/DiskSpace is used and declared .*_statfs/);
  });

  it('fails without a privacy manifest', () => {
    fs.rmSync(path.join(app, 'PrivacyInfo.xcprivacy'));
    failsOnly(/privacy manifest is missing/);
  });

  it('fails when a framework still carries a simulator or Intel slice, or needs a newer iOS than the app', () => {
    write('Frameworks/engine.framework/engine', fat(macho({ minos: '15.1' }), macho({ cpu: X86, platform: SIMULATOR, minos: '15.1' })));
    failsOnly(/arm64 only .*engine|built for iOS devices: .*engine/);
    write('Frameworks/engine.framework/engine', macho({ minos: '17.0' }));
    failsOnly(/runs on iOS 16\.4 .*needs iOS 17\.0/);
  });

  it('fails on a framework whose Info.plist Apple would refuse', () => {
    write('Frameworks/engine.framework/Info.plist', plist.build({ ...frameworkInfo, CFBundleIdentifier: 'com.example.bad_id', CFBundleVersion: '1.0-rc.1' }));
    failsOnly(/bad_id.*1\.0-rc\.1/);
  });

  it('fails on loose libraries outside a framework (ITMS-90171)', () => {
    write('libleft.a', '!<arch>');
    write('tool', macho());
    failsOnly(/no loose libraries or executables .*(libleft\.a.*tool|tool.*libleft\.a)/);
  });

  it('fails when an iPad orientation, an icon file or the launch screen is missing', () => {
    info({ 'UISupportedInterfaceOrientations~ipad': ORIENTATIONS.slice(0, 1) });
    failsOnly(/iPad orientations/);
    info({});
    fs.rmSync(path.join(app, 'AppIcon76x76@2x~ipad.png'));
    failsOnly(/iPad icon files/);
    write('AppIcon76x76@2x~ipad.png', 'x');
    fs.rmSync(path.join(app, 'SplashScreen.storyboardc'), { recursive: true });
    failsOnly(/launch screen/);
  });

  it('fails on a background mode, open HTTP or an unanswered encryption question', () => {
    info({ UIBackgroundModes: ['audio'], NSAppTransportSecurity: { NSAllowsArbitraryLoads: true }, ITSAppUsesNonExemptEncryption: undefined });
    const r = run();
    expect(r.fails).toHaveLength(3);
    expect(r.fails.join('\n')).toMatch(/background modes[\s\S]*export compliance[\s\S]*insecure HTTP/);
  });

  it('warns, without failing, about the placeholder id and a missing translation', () => {
    // Not the app's own id: rename.js would turn that into the final one, and there would be nothing to warn about.
    info({ CFBundleIdentifier: 'com.example.placeholder' });
    write('he.lproj/InfoPlist.strings', '"NSCameraUsageDescription" = "x";');
    const r = run();
    expect(r.status).toBe(0);
    expect(r.warns.join('\n')).toMatch(/bundle id is final[\s\S]*translated: he: missing \['NSMicrophoneUsageDescription'/);
    expect(r.warns).toHaveLength(2);
  });
});

describe('promptly-ios-device.yml', () => {
  const load = (name) => yaml.load(fs.readFileSync(path.join(REPO, '.github', 'workflows', name), 'utf8'));
  const text = fs.readFileSync(path.join(REPO, '.github', 'workflows', 'promptly-ios-device.yml'), 'utf8');
  const wf = load('promptly-ios-device.yml');
  const job = wf.jobs['device-archive'];
  const archive = job.steps.find((s) => s.name === 'Archive for a real device (unsigned)').run;

  it('archives a Release build for real devices with the Xcode of promptly-ci, then checks it', () => {
    expect(job.env.XCODE_VERSION).toBe(load('promptly-ci.yml').jobs['ios-build'].env.XCODE_VERSION);
    expect(archive).toMatch(/-configuration Release/);
    expect(archive).toMatch(/-sdk iphoneos -destination 'generic\/platform=iOS' /);
    expect(archive).toMatch(/CODE_SIGNING_ALLOWED=NO .*archive /);
    const last = job.steps.findIndex((s) => /ios-archive-check\.py build\/App\.xcarchive/.test(s.run ?? ''));
    expect(last).toBeGreaterThan(job.steps.findIndex((s) => s.run === archive));
  });

  it('uses no secrets, only reads the repository, and does not hard-code the app name', () => {
    expect(text).not.toMatch(/secrets\./);
    expect(wf.permissions).toEqual({ contents: 'read' });
    expect(archive).toMatch(/WORKSPACE=\$\(ls -d \*\.xcworkspace\)/);
    expect(job.steps.map((s) => s.run ?? '').join('\n')).not.toMatch(/Camfident\./);
  });
});
