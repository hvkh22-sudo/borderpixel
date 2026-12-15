/**
 * B65 and B58 (docs/testing/ios-ci-pins.md): the iOS CI pins and the ccache setup.
 * - .github/scripts/select-xcode.sh is run here against a fake /Applications (XCODE_APPS_DIR) with
 *   stub `sudo` and `xcodebuild` on PATH: fail-loud by default, opt-in XCODE_FALLBACK that picks the
 *   newest non-beta <major>.x with a ::warning:: and never a beta.
 * - .github/scripts/ios-sim-udid.py picks the pinned model and runtime, not the newest runtime.
 * - promptly-ios-stress uses both, with the same values as promptly-ci ios-e2e.
 * - promptly-ci ios-build enables React Native's ccache integration with a pinned actions/cache.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const yaml = require('js-yaml');

const REPO = path.resolve(__dirname, '..', '..', '..');
const SELECT = path.join(REPO, '.github', 'scripts', 'select-xcode.sh');
const SIM_UDID = path.join(REPO, '.github', 'scripts', 'ios-sim-udid.py');
const load = (name) => yaml.load(fs.readFileSync(path.join(REPO, '.github', 'workflows', name), 'utf8'));
const runs = (job) => job.steps.map((s) => s.run ?? '').join('\n');

describe('select-xcode.sh (B65)', () => {
  let root;
  let apps;
  let bin;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'select-xcode-'));
    apps = path.join(root, 'Applications');
    bin = path.join(root, 'bin');
    fs.mkdirSync(apps);
    fs.mkdirSync(bin);
    // sudo xcode-select -s <app>: remember the app. xcodebuild -version: report that app's version
    // (from its name) and the build stored in <app>/build.
    fs.writeFileSync(path.join(bin, 'sudo'), `#!/bin/sh\n[ "$1" = xcode-select ] && [ "$2" = -s ] && printf '%s' "$3" > "${root}/selected"\n`, { mode: 0o755 });
    fs.writeFileSync(
      path.join(bin, 'xcodebuild'),
      `#!/bin/sh\nA=$(cat "${root}/selected")\nV=\${A##*/Xcode_}; V=\${V%.app}\necho "Xcode $V"\necho "Build version $(cat "$A/build")"\n`,
      { mode: 0o755 },
    );
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  const install = (name, build = '17F113') => {
    fs.mkdirSync(path.join(apps, name));
    fs.writeFileSync(path.join(apps, name, 'build'), build);
  };
  const select = (env = {}) => {
    const summary = path.join(root, 'summary.md');
    const r = spawnSync('bash', [SELECT], {
      encoding: 'utf8',
      env: { PATH: `${bin}:${process.env.PATH}`, XCODE_APPS_DIR: apps, GITHUB_STEP_SUMMARY: summary, ...env },
    });
    const selected = fs.existsSync(path.join(root, 'selected')) ? path.basename(fs.readFileSync(path.join(root, 'selected'), 'utf8')) : null;
    return { ...r, selected, summary: fs.existsSync(summary) ? fs.readFileSync(summary, 'utf8') : '' };
  };

  it('selects exactly the pinned version when it is installed (no warning)', () => {
    for (const n of ['Xcode_26.4.app', 'Xcode_26.6.app', 'Xcode_27.0.app']) install(n);
    const r = select({ XCODE_VERSION: '26.6', XCODE_FALLBACK: '26' });
    expect(r.status).toBe(0);
    expect(r.selected).toBe('Xcode_26.6.app');
    expect(r.stdout).toContain('Pinned Xcode: 26.6 (build 17F113)');
    expect(r.stdout).not.toContain('::warning::');
  });

  it('fails loud by default when the pinned version is missing, listing what is installed', () => {
    for (const n of ['Xcode_26.4.app', 'Xcode_26.5.app']) install(n);
    const r = select({ XCODE_VERSION: '26.6' });
    expect(r.status).toBe(1);
    expect(r.selected).toBeNull();
    expect(r.stdout).toMatch(/::error::Xcode 26\.6 .* is not installed .* Installed: Xcode_26\.4\.app Xcode_26\.5\.app\./);
  });

  it('with XCODE_FALLBACK=26 picks the newest non-beta 26.x, with a ::warning:: and a summary line', () => {
    for (const n of ['Xcode_26.4.app', 'Xcode_26.5.app', 'Xcode_26.10_beta.app', 'Xcode_26.7_Release_Candidate.app', 'Xcode_27.0.app', 'Xcode_26.app']) install(n);
    const r = select({ XCODE_VERSION: '26.6', XCODE_FALLBACK: '26' });
    expect(r.status).toBe(0);
    expect(r.selected).toBe('Xcode_26.5.app');
    expect(r.stdout).toMatch(/::warning::Xcode 26\.6 .* is not installed .* Falling back to Xcode 26\.5, the newest non-beta 26\.x/);
    expect(r.stdout).toContain('Pinned Xcode: 26.6 missing; using fallback 26.5 (build 17F113)');
    expect(r.summary).toMatch(/\*\*fallback\*\* 26\.5/);
  });

  it('compares versions numerically (26.10 is newer than 26.9) and accepts patch versions', () => {
    for (const n of ['Xcode_26.9.app', 'Xcode_26.10.app', 'Xcode_26.9.1.app']) install(n);
    expect(select({ XCODE_VERSION: '26.6', XCODE_FALLBACK: '26' }).selected).toBe('Xcode_26.10.app');
  });

  it('the fallback never takes a beta: by name, or by a beta build number', () => {
    install('Xcode_26.7_beta.app');
    install('Xcode_26.6-beta.app');
    const none = select({ XCODE_VERSION: '26.6', XCODE_FALLBACK: '26' });
    expect(none.status).toBe(1);
    expect(none.selected).toBeNull();
    expect(none.stdout).toMatch(/::error::.*XCODE_FALLBACK=26 found no non-beta Xcode 26\.x/);
    install('Xcode_26.8.app', '17G5038g');
    const beta = select({ XCODE_VERSION: '26.6', XCODE_FALLBACK: '26' });
    expect(beta.status).toBe(1);
    expect(beta.stdout).toMatch(/::error::fallback .*Xcode_26\.8\.app is a beta build \(17G5038g\)/);
  });

  it('rejects a non-numeric version or fallback', () => {
    install('Xcode_26.6.app');
    expect(select({ XCODE_VERSION: '26.6_beta' }).status).toBe(1);
    expect(select({ XCODE_VERSION: '26.6', XCODE_FALLBACK: '26.x' }).status).toBe(1);
    expect(select({}).status).toBe(1);
  });
});

describe('ios-sim-udid.py (B65)', () => {
  const simctl = {
    runtimes: [
      { name: 'iOS 26.5', version: '26.5', identifier: 'rt-26-5', isAvailable: true, buildversion: '23F77' },
      { name: 'iOS 26.6', version: '26.6', identifier: 'rt-26-6', isAvailable: true, buildversion: '23G1' },
    ],
    devices: {
      'rt-26-5': [
        { name: 'iPhone 17 Pro', udid: 'P-265', isAvailable: true },
        { name: 'iPhone 17 Pro Max', udid: 'PM-265', isAvailable: true },
        { name: 'iPad Pro 13-inch (M5)', udid: 'IPAD-265', isAvailable: true },
      ],
      'rt-26-6': [
        { name: 'iPhone 18 Pro Max', udid: 'PM18-266', isAvailable: true },
        { name: 'iPhone 17 Pro Max', udid: 'PM-266', isAvailable: true },
      ],
    },
  };
  const udid = (device, runtime) => spawnSync('python3', ['-I', SIM_UDID, device, runtime], { input: JSON.stringify(simctl), encoding: 'utf8' });

  it('picks the pinned model on the pinned runtime even when a newer runtime and model exist', () => {
    expect(udid('iPhone 17 Pro Max', 'iOS 26.5').stdout).toBe('PM-265\n');
    expect(udid('iPad Pro 13-inch (M5)', 'iOS 26.5').stdout).toBe('IPAD-265\n');
    expect(udid('iPhone 17 Pro', 'iOS 26.5').stdout).toBe('P-265\n');
  });

  it('exits 1 and lists what is available when the model or runtime is missing', () => {
    const r = udid('iPhone 17 Pro Max', 'iOS 27.0');
    expect(r.status).toBe(1);
    expect(r.stdout).toBe('');
    expect(r.stderr).toMatch(/available runtimes: iOS 26\.5, iOS 26\.6/);
    expect(udid('iPad Pro 13-inch (M5)', 'iOS 26.6').status).toBe(1);
  });
});

describe('promptly-ios-stress.yml (B65)', () => {
  const job = load('promptly-ios-stress.yml').jobs['ios-stress'];
  const e2e = load('promptly-ci.yml').jobs['ios-e2e'];

  it('uses the Xcode and the iPhone of promptly-ci ios-e2e, by exact name', () => {
    for (const k of ['XCODE_VERSION', 'IOS_SIM_RUNTIME', 'IOS_SIM_IPHONE']) expect(job.env[k]).toBe(e2e.env[k]);
    const sel = job.steps.find((s) => s.name === 'Select Xcode');
    expect(sel.run).toBe('bash .github/scripts/select-xcode.sh');
    const stress = job.steps.find((s) => s.name === 'Stress on iOS Simulator');
    expect(job.steps.indexOf(sel)).toBeLessThan(job.steps.indexOf(stress));
    expect(stress.run).toMatch(/UDID=\$\(xcrun simctl list -j \| python3 \.github\/scripts\/ios-sim-udid\.py "\$IOS_SIM_IPHONE" "\$IOS_SIM_RUNTIME"\) \\\n {2}\|\| \{ echo "::error::/);
    expect(runs(job)).not.toMatch(/sort -V|ls -d \/Applications\/Xcode_|startswith\('iPhone'\)/);
  });

  it('only this report-only workflow opts into the Xcode fallback; promptly-ci stays fail-loud', () => {
    expect(job.env.XCODE_FALLBACK).toBe('26');
    expect(job.env.XCODE_VERSION.startsWith(`${job.env.XCODE_FALLBACK}.`)).toBe(true);
    const ci = fs.readFileSync(path.join(REPO, '.github', 'workflows', 'promptly-ci.yml'), 'utf8');
    expect(ci).not.toMatch(/XCODE_FALLBACK/);
  });
});

describe('promptly-ci ios-build ccache (B58)', () => {
  const ci = load('promptly-ci.yml');
  const job = ci.jobs['ios-build'];
  const step = (name) => job.steps.find((s) => s.name === name);
  const idx = (name) => job.steps.indexOf(step(name));

  it("uses React Native's integration: USE_CCACHE=1 at pod install, ccache from Homebrew on PATH before it", () => {
    expect(step('Pod install').env.USE_CCACHE).toBe('1');
    expect(step('Install ccache').run).toMatch(/command -v ccache >\/dev\/null \|\| brew install ccache/);
    expect(idx('Install ccache')).toBeLessThan(idx('Pod install'));
    // The tee that shows the [Ccache] line must not hide a failed pod install.
    expect(step('Pod install').run).toMatch(/^set -o pipefail/);
    expect(step('Pod install').run).toMatch(/pod install \| tee pod-install\.log/);
    // React Native's script reads USE_CCACHE (react_native_post_install's default) and wraps clang.
    const rn = path.join(REPO, 'promptly', 'node_modules', 'react-native', 'scripts');
    expect(fs.readFileSync(path.join(rn, 'react_native_pods.rb'), 'utf8')).toMatch(/ccache_enabled: ENV\['USE_CCACHE'\] == '1'/);
    expect(fs.existsSync(path.join(rn, 'xcode', 'ccache-clang.sh'))).toBe(true);
  });

  it('warns only on the line that proves CC/CXX were set, not the bare [Ccache] prefix', () => {
    // "[Ccache]: Ccache found at ..." prints whenever ccache is on PATH, even if ccache_enabled is false,
    // so the check must look for the line printed only when the build settings were applied.
    const proof = '[Ccache]: Setting CC, LD, CXX & LDPLUSPLUS build settings';
    const rn = path.join(REPO, 'promptly', 'node_modules', 'react-native', 'scripts', 'cocoapods', 'utils.rb');
    const utils = fs.readFileSync(rn, 'utf8');
    expect(utils).toContain('Setting CC, LD, CXX & LDPLUSPLUS build settings');
    expect(utils).toMatch(/if ccache_available and ccache_enabled\s+Pod::UI\.puts\("#\{message_prefix\}: Setting CC, LD, CXX & LDPLUSPLUS build settings"\)/);
    const run = step('Pod install').run;
    expect(run).toContain(`grep -F '${proof}' pod-install.log || echo "::warning::`);
    expect(run).not.toMatch(/grep -F '\[Ccache\]' /);
  });

  it('keeps the cache in the workspace with actions/cache pinned to the same SHA as the Pods cache, no restore-keys', () => {
    expect(job.env.CCACHE_DIR).toBe('${{ github.workspace }}/.ccache');
    const cache = step('ccache cache');
    const pods = step('CocoaPods download cache');
    expect(cache.uses).toBe(pods.uses);
    expect(cache.uses).toMatch(/^actions\/cache@[0-9a-f]{40}$/);
    expect(cache.with.path).toBe('${{ env.CCACHE_DIR }}');
    expect(cache.with.key).toMatch(/xcode\$\{\{ env\.XCODE_VERSION \}\}/);
    for (const f of ['promptly/package-lock.json', 'promptly/app.json', 'promptly/plugins/**', 'promptly/modules/**']) expect(cache.with.key).toContain(`'${f}'`);
    expect(cache.with).not.toHaveProperty('restore-keys');
    expect(idx('ccache cache')).toBeLessThan(idx('Build for simulator (unsigned)'));
  });

  it('uses a v2 key, so the empty v1 caches saved before ccache worked are never restored again', () => {
    // On 9d6392b ccache filled 1.3 GB (1,378 misses) but the job restored an empty v1 cache saved by an
    // earlier run on the same key, and actions/cache does not save over a primary-key hit.
    const key = step('ccache cache').with.key;
    expect(key).toMatch(/^promptly-ios-ccache-v2-/);
    expect(key).not.toContain('ccache-v1');
    // The build step says how much was restored, so a stale empty cache shows before the 30-minute build.
    const build = step('Build for simulator (unsigned)').run;
    const restored = build.indexOf('ccache restored: ');
    expect(restored).toBeGreaterThan(-1);
    expect(restored).toBeLessThan(build.indexOf('xcodebuild -workspace'));
    expect(build).toMatch(/ccache restored: \$\(find "\$CCACHE_DIR" -type f 2>\/dev\/null \| wc -l \| tr -d ' '\) file\(s\)/);
  });

  it('hashes the exact Xcode as the compiler identity and reports hits after the build', () => {
    const install = step('Install ccache').run;
    expect(install).toMatch(/CHECK="string:\$\(xcodebuild -version/);
    expect(install).toMatch(/echo "CCACHE_COMPILERCHECK=\$CHECK" >> "\$GITHUB_ENV"/);
    expect(step('Build for simulator (unsigned)').run).toMatch(/^ccache -z/);
    const stats = step('ccache statistics');
    expect(stats.if).toBe('always()');
    expect(stats.run).toMatch(/ccache -s/);
  });

  it("puts the cache settings where the compiles see them: ccache's system config and CCACHE_BINARY", () => {
    // acc191c: 1,612 compiles went through ccache-clang.sh, yet ccache counted 0 reads in CCACHE_DIR.
    const install = step('Install ccache').run;
    expect(install).toMatch(/SYSCONF="\$\(brew --prefix\)\/etc\/ccache\.conf"/);
    expect(install).toMatch(/printf 'cache_dir = %s\\nmax_size = %s\\ncompiler_check = %s\\n' "\$CCACHE_DIR" "\$CCACHE_MAXSIZE" "\$CHECK" > "\$SYSCONF"/);
    expect(install).toMatch(/echo "CCACHE_BINARY=\$\(command -v ccache\)" >> "\$GITHUB_ENV"/);
    // RN's ccache.conf (the primary config via CCACHE_CONFIGPATH) must not override these.
    const rnConf = fs.readFileSync(path.join(REPO, 'promptly', 'node_modules', 'react-native', 'scripts', 'xcode', 'ccache.conf'), 'utf8');
    expect(rnConf).not.toMatch(/^\s*(cache_dir|max_size|compiler_check)\s*=/m);
    expect(step('ccache statistics').run).toMatch(/Library\/Caches\/ccache/);
  });

  it('every actions/cache in the repository uses one pinned SHA', () => {
    const dir = path.join(REPO, '.github', 'workflows');
    const shas = new Set();
    for (const f of fs.readdirSync(dir)) {
      for (const m of fs.readFileSync(path.join(dir, f), 'utf8').matchAll(/uses: actions\/cache@(\S+)/g)) shas.add(m[1]);
    }
    expect(shas.size).toBe(1);
  });
});
