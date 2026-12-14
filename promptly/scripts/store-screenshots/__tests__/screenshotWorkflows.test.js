/**
 * The CI jobs that capture and frame store screenshots (B20, B21, B22, B24): structure checks over
 * the workflow files, so a later edit cannot quietly drop a set, a size or a count check. B101 (reuse
 * of the promptly-ci simulator app) and B110 (es, pt, fr, de, ar sets) are checked here too.
 */
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const WORKFLOWS = path.resolve(__dirname, '..', '..', '..', '..', '.github', 'workflows');
const load = (name) => yaml.load(fs.readFileSync(path.join(WORKFLOWS, name), 'utf8'));
const runs = (job) => job.steps.map((s) => s.run ?? '').join('\n');
const SCRIPTS = path.resolve(__dirname, '..');
const simManifest = JSON.parse(fs.readFileSync(path.join(SCRIPTS, 'manifest-simulator.json'), 'utf8'));
const captureIntl = fs.readFileSync(path.join(SCRIPTS, 'capture-intl.sh'), 'utf8');

describe('promptly-store-screenshots.yml', () => {
  const wf = load('promptly-store-screenshots.yml');
  const shots = wf.jobs.screenshots;
  const frame = wf.jobs.frame;
  const intl = wf.jobs['screenshots-intl'];
  const build = wf.jobs['build-app'];
  const INTL = wf.env.STORE_LANGS_INTL.split(/\s+/);

  it('can still be started by hand from any branch', () => {
    // js-yaml reads the bare `on:` key as true.
    const on = wf.on ?? wf[true];
    expect(on).toHaveProperty('workflow_dispatch');
  });

  it('Pod install clones with the job token (the CocoaPods auth-prompt workaround from promptly-ci)', () => {
    const pod = build.steps.find((s) => s.name === 'Pod install');
    expect(pod.env).toEqual({ GH_READ_TOKEN: '${{ github.token }}' });
    expect(pod.run).toMatch(/git config --global url\."https:\/\/x-access-token:\$\{GH_READ_TOKEN\}@github\.com\/"\.insteadOf "https:\/\/github\.com\/"/);
    expect(pod.run).toMatch(/\npod install/);
  });

  it('captures four sets: iPhone en and he, iPad en and he', () => {
    const r = runs(shots);
    for (const set of ['en', 'he', 'ipad-en', 'ipad-he']) expect(r).toMatch(new RegExp(`run_lang ${set} `));
  });

  it('fails when a raw set does not have exactly 5 files of an accepted Apple size', () => {
    const r = runs(shots);
    for (const [set, rule] of [['en', 'apple-iphone'], ['he', 'apple-iphone'], ['ipad-en', 'apple-ipad'], ['ipad-he', 'apple-ipad']]) {
      expect(r).toMatch(new RegExp(`check ${set} ${rule}\\b`));
    }
    expect(r).toMatch(/checkShots\.js --dir store --prefix "store-\$1-" --rule "\$2" --count 5/);
  });

  it('frames iPhone 6.9", 6.5", 6.1" and iPad 13" and checks every framed set (5 files, exact size)', () => {
    const r = runs(frame);
    expect(r).toMatch(/--sizes ios-6\.9 ios-6\.5 ios-6\.1 /);
    expect(r).toMatch(/--sizes ios-13 /);
    expect(r).toMatch(/for size in ios-6\.9 ios-6\.5 ios-6\.1 ios-13/);
    expect(r).toMatch(/checkShots\.js --dir "store-framed\/\$lang\/\$size" --rule "\$size" --count 5/);
  });

  describe('B101: reuses the promptly-ci simulator app of the same commit', () => {
    it('picks a successful promptly-ci run for exactly github.sha that holds promptly-ios-sim-app', () => {
      const pick = wf.jobs.app.steps.find((s) => s.id === 'pick');
      expect(pick.env.SHA).toBe('${{ github.sha }}');
      expect(pick.run).toMatch(/actions\/workflows\/promptly-ci\.yml\/runs\?head_sha=\$SHA&status=success/);
      expect(pick.run).toMatch(/actions\/artifacts\?name=promptly-ios-sim-app/);
      expect(pick.run).toMatch(/pickCiApp\.js --sha "\$SHA"/);
      expect(wf.permissions).toEqual({ contents: 'read', actions: 'read' });
    });

    it('builds as before only when no app was found (or a rebuild was asked for)', () => {
      expect(build.if).toBe("needs.app.outputs.run == ''");
      expect(wf.jobs.app.steps.find((s) => s.id === 'pick').run).toMatch(/if \[ "\$REBUILD" = "true" \]/);
      expect(runs(build)).toMatch(/xcodebuild -workspace Promptly\.xcworkspace -scheme Promptly -configuration Release/);
      const up = build.steps.find((s) => (s.uses ?? '').startsWith('actions/upload-artifact@'));
      expect(up.with.name).toBe('promptly-store-sim-app');
    });

    it('both capture jobs take the app from that run, else from build-app, and never build themselves', () => {
      for (const job of [shots, intl]) {
        expect(job.needs).toEqual(['app', 'build-app']);
        expect(job.if).toMatch(/needs\.app\.result == 'success'/);
        expect(job.if).toMatch(/needs\.build-app\.result == 'success' \|\| needs\.build-app\.result == 'skipped'/);
        const dl = job.steps.filter((s) => (s.uses ?? '').startsWith('actions/download-artifact@'));
        const ci = dl.find((s) => s.with.name === 'promptly-ios-sim-app');
        expect(ci.if).toBe("needs.app.outputs.run != ''");
        expect(ci.with['run-id']).toBe('${{ needs.app.outputs.run }}');
        expect(dl.find((s) => s.with.name === 'promptly-store-sim-app').if).toBe("needs.app.outputs.run == ''");
        expect(runs(job)).not.toMatch(/xcodebuild -workspace|pod install|npm ci|expo prebuild/);
        expect(runs(job)).toMatch(/ditto -x -k ios-sim-app\/Promptly-sim\.zip ios\/build\/Build\/Products\/Release-iphonesimulator/);
      }
    });

    it('the reused app is the production flag set: promptly-ci ios-build sets no EXPO_PUBLIC_* flag', () => {
      const ios = load('promptly-ci.yml').jobs['ios-build'];
      const text = JSON.stringify(ios);
      expect(text).not.toMatch(/EXPO_PUBLIC_/);
      const up = ios.steps.find((s) => (s.uses ?? '').startsWith('actions/upload-artifact@') && s.with.name === 'promptly-ios-sim-app');
      expect(up.with.path).toBe('promptly/ios/Promptly-sim.zip');
    });
  });

  describe('B110: es, pt, fr, de and ar', () => {
    it('captures exactly the non-en/he locales of manifest-simulator.json, on iPhone and iPad', () => {
      const locales = Object.keys(simManifest.tagline).filter((l) => l !== 'en' && l !== 'he');
      expect(INTL).toEqual(locales);
      expect(intl.strategy.matrix.device).toEqual(['iphone', 'ipad']);
      expect(runs(intl)).toMatch(/capture-intl\.sh "\$DEVICE" \$STORE_LANGS_INTL/);
      expect(intl.steps.find((s) => (s.uses ?? '').startsWith('actions/upload-artifact@')).with.name).toBe('promptly-store-screenshots-intl-${{ matrix.device }}');
    });

    it('capture-intl.sh fails unless every language set has 5 shots of an accepted Apple size', () => {
      expect(captureIntl).toMatch(/iphone\) PREFIX="" ; RULE=apple-iphone/);
      expect(captureIntl).toMatch(/ipad\) PREFIX="ipad-" ; RULE=apple-ipad/);
      expect(captureIntl).toMatch(/for lang in "\$@"; do\n  tag="\$\{PREFIX\}\$\{lang\}"\n  node scripts\/store-screenshots\/checkShots\.js --dir store --prefix "store-\$tag-" --rule "\$RULE" --count 5 --label "\$tag" \|\| RC=1/);
      expect(captureIntl).toMatch(/\nexit \$RC\n$/);
      // A pass on the retry is flagged, not hidden.
      expect(captureIntl).toMatch(/::warning::store flow \$tag passed only on the retry/);
      // B102 changed this on purpose: the script used to install Maestro itself with
      // `curl get.maestro.mobile.dev | bash` (asserted here before). The screenshots-intl job now installs
      // it with the sha256-checked ./.github/actions/setup-maestro, and the script keeps only the
      // fail-fast check that the pinned version is on PATH (setupMaestro.test.js covers the action).
      expect(captureIntl).not.toMatch(/get\.maestro\.mobile\.dev/);
      expect(captureIntl).toMatch(/\nmaestro --version 2>\/dev\/null \| grep -qxF 2\.13\.0 \|\| \{ echo "::error::Maestro is not 2\.13\.0[^"]*"; exit 1; \}\n/);
      const setup = intl.steps.findIndex((s) => s.uses === './.github/actions/setup-maestro');
      const capture = intl.steps.findIndex((s) => (s.run ?? '').includes('capture-intl.sh'));
      expect(setup).toBeGreaterThan(-1);
      expect(setup).toBeLessThan(capture);
    });

    it('frames and checks every set the run produces: en, he, and the intl languages unless intl=false', () => {
      const frameStep = frame.steps.find((s) => (s.name ?? '').startsWith('Frame the captures'));
      const check = frame.steps.find((s) => s.name === 'Check the framed sets');
      for (const step of [frameStep, check]) {
        expect(step.env.INTL).toBe('${{ needs.app.outputs.intl }}');
        // Fail-closed: only an explicit "false" leaves the intl sets out.
        expect(step.run).toMatch(/LANGS="en he"\n\[ "\$INTL" = "false" \] \|\| LANGS="\$LANGS \$STORE_LANGS_INTL"\nfor lang in \$LANGS; do/);
      }
      expect(frame.needs).toEqual(['app', 'screenshots', 'screenshots-intl']);
      const names = frame.steps.filter((s) => (s.uses ?? '').startsWith('actions/download-artifact@')).map((s) => s.with.name);
      expect(names).toEqual(['promptly-store-screenshots', 'promptly-store-screenshots-intl-iphone', 'promptly-store-screenshots-intl-ipad']);
      expect(frameStep.run).toMatch(/libfribidi0/);
    });

    it('a pass on the retry of an en/he set is flagged with a warning', () => {
      expect(runs(shots)).toMatch(/&& echo "::warning::store flow \$1 passed only on the retry"/);
    });

    it('the en and he sample scripts typed in the workflow are the ones in manifest-simulator.json', () => {
      const r = runs(shots);
      for (const [set, lang] of [['en', 'en'], ['he', 'he'], ['ipad-en', 'en'], ['ipad-he', 'he']]) {
        const { title, body } = simManifest.sample_scripts[lang];
        expect(r).toContain(`run_lang ${set} "${title}" "${body}"`);
      }
    });
  });
});

describe('promptly-ci.yml', () => {
  const wf = load('promptly-ci.yml');

  it('keeps the existing jobs', () => {
    for (const j of ['js', 'android', 'android-e2e', 'ios-build', 'ios-e2e']) expect(wf.jobs).toHaveProperty(j);
  });

  it('frame-play frames the Play captures after android-e2e and checks Play’s rules', () => {
    const job = wf.jobs['frame-play'];
    expect(job.needs).toBe('android-e2e');
    const r = runs(job);
    expect(r).toMatch(/--sizes play-phone/);
    expect(r).toMatch(/checkShots\.js --dir "\$raw" --rule play-raw --min 2 --expect 5/);
    expect(r).toMatch(/checkShots\.js --dir "play-framed\/\$lang\/play-phone" --rule play-phone --min 2 --expect 5/);
    expect(r).toMatch(/--rule play-feature --count 1/);
    const upload = job.steps.find((s) => (s.uses ?? '').startsWith('actions/upload-artifact@'));
    expect(upload.with.name).toBe('promptly-play-screenshots-framed');
  });

  // Changed on purpose with B47 (2026-12-14): the CI test APK now has the production flag set, so
  // its welcome copy is the store build's and the welcome shot is framed like the other four.
  it('frame-play frames the welcome shot only while the CI APK has no burn-in flag', () => {
    expect(runs(wf.jobs['frame-play'])).not.toMatch(/1-welcome\.png\) continue/);
    expect(JSON.stringify(wf.jobs.android.env ?? {})).not.toMatch(/EXPO_PUBLIC_FLAG_BURN_IN/);
    expect(runs(wf.jobs.android)).not.toMatch(/EXPO_PUBLIC_FLAG_BURN_IN=on/);
  });
});
