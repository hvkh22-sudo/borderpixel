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
    // Changed on purpose (2026-12-14): the query had `&status=success`, which never matched on a push
    // (promptly-ci of the same commit is still running when this workflow starts), so every run built.
    it('looks at every promptly-ci run of exactly github.sha and waits for its js and ios-build jobs', () => {
      const app = wf.jobs.app;
      const pick = app.steps.find((s) => s.id === 'pick');
      expect(pick.env.SHA).toBe('${{ github.sha }}');
      expect(pick.run).toMatch(/actions\/workflows\/promptly-ci\.yml\/runs\?head_sha=\$SHA&per_page=20"/);
      expect(pick.run).not.toMatch(/status=success/);
      expect(pick.run).toMatch(/actions\/artifacts\?name=promptly-ios-sim-app/);
      expect(pick.run).toMatch(/actions\/runs\/\$id\/jobs\?filter=latest/);
      expect(pick.run).toMatch(/pickCiApp\.js --sha "\$SHA" --runs runs\.json --artifacts artifacts\.json --jobs-dir jobs/);
      expect(pick.run).toMatch(/"reuse "\*\) RUN=\$\{OUT#reuse \}; break ;;/);
      expect(pick.run).toMatch(/"wait "\*\)/);
      expect(pick.run).toMatch(/sleep 60/);
      // The wait is bounded, and the job timeout leaves room for it.
      const wait = Number(pick.env.CI_APP_WAIT_MINUTES);
      expect(wait).toBeGreaterThanOrEqual(75); // promptly-ci ios-build's own timeout
      expect(app['timeout-minutes']).toBeGreaterThan(wait);
      expect(pick.run).toMatch(/DEADLINE=\$\(\( \$\(date \+%s\) \+ CI_APP_WAIT_MINUTES \* 60 \)\)/);
      // Only digits reach the download step's run-id.
      expect(pick.run).toMatch(/case "\$RUN" in '' \| \*\[!0-9\]\*\) RUN="" ;; esac/);
      expect(wf.permissions).toEqual({ contents: 'read', actions: 'read' });
      // pickCiApp's job names are promptly-ci's job ids (the jobs API reports the id when there is no name:).
      const ci = load('promptly-ci.yml');
      for (const j of ['js', 'ios-build']) {
        expect(ci.jobs).toHaveProperty(j);
        expect(ci.jobs[j]).not.toHaveProperty('name');
      }
      expect(require('../pickCiApp').NEEDED_JOBS).toEqual(['js', 'ios-build']);
    });

    it('builds as before only when no app was found (or a rebuild was asked for)', () => {
      expect(build.if).toBe("needs.app.outputs.run == ''");
      expect(wf.jobs.app.steps.find((s) => s.id === 'pick').run).toMatch(/if \[ "\$REBUILD" = "true" \]/);
      expect(runs(build)).toMatch(/xcodebuild -workspace Camfident\.xcworkspace -scheme Camfident -configuration Release/);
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
        expect(runs(job)).toMatch(/ditto -x -k ios-sim-app\/Camfident-sim\.zip ios\/build\/Build\/Products\/Release-iphonesimulator/);
      }
    });

    it('the reused app is the production flag set: promptly-ci ios-build sets no EXPO_PUBLIC_* flag', () => {
      const ios = load('promptly-ci.yml').jobs['ios-build'];
      const text = JSON.stringify(ios);
      expect(text).not.toMatch(/EXPO_PUBLIC_/);
      // Neither does the store workflow's own build, nor anything else in it (B47).
      expect(JSON.stringify(wf)).not.toMatch(/EXPO_PUBLIC_/);
      const up = ios.steps.find((s) => (s.uses ?? '').startsWith('actions/upload-artifact@') && s.with.name === 'promptly-ios-sim-app');
      expect(up.with.path).toBe('promptly/ios/Camfident-sim.zip');
    });
  });

  describe('B101: compare-apps (reused vs built app PNGs, report only)', () => {
    const cmp = wf.jobs['compare-apps'];

    it('is non-gating and runs after the en/he captures', () => {
      expect(cmp['continue-on-error']).toBe(true);
      expect(cmp.needs).toEqual(['app', 'screenshots']);
      expect(cmp['runs-on']).toBe('ubuntu-latest');
      // Nothing waits for it: the frame job and the run result do not depend on it.
      for (const [name, job] of Object.entries(wf.jobs)) {
        if (name !== 'compare-apps') expect([job.needs ?? []].flat()).not.toContain('compare-apps');
      }
    });

    it('compares only when a store run of this commit with the other kind of app exists', () => {
      const find = cmp.steps.find((s) => s.id === 'other');
      expect(find.env.SHA).toBe('${{ github.sha }}');
      expect(find.run).toMatch(/THIS=built; \[ -z "\$CI_RUN" \] \|\| THIS=reused/);
      expect(find.run).toMatch(/promptly-store-screenshots\.yml\/runs\?head_sha=\$SHA/);
      expect(find.run).toMatch(/pickCompareRun\.js --sha "\$SHA" --this-run "\$GITHUB_RUN_ID" --this-source "\$THIS"/);
      const later = cmp.steps.slice(cmp.steps.indexOf(find) + 1);
      expect(later.length).toBe(3);
      for (const s of later) expect(s.if).toBe("steps.other.outputs.run != ''");
      const dl = later.filter((s) => (s.uses ?? '').startsWith('actions/download-artifact@'));
      expect(dl.map((s) => s.with.name)).toEqual(['promptly-store-screenshots', 'promptly-store-screenshots']);
      expect(dl[1].with['run-id']).toBe('${{ steps.other.outputs.run }}');
      const compare = later.find((s) => (s.run ?? '').includes('compareShots.py'));
      expect(compare.run).toMatch(/Pillow==12\.0\.0/);
      // Both store run ids end up in the log and the summary.
      expect(compare.run).toMatch(/--a-label "store run \$GITHUB_RUN_ID/);
      expect(compare.run).toMatch(/--b-label "store run \$OTHER_RUN/);
    });
  });

  describe('B65: pinned Xcode and simulators (screenshot sizes must not drift)', () => {
    const macJobs = Object.entries(wf.jobs).filter(([, j]) => String(j['runs-on']).startsWith('macos'));

    it('every macOS job selects XCODE_VERSION with select-xcode.sh (fail-loud, no fallback)', () => {
      expect(macJobs.map(([n]) => n).sort()).toEqual(['build-app', 'screenshots', 'screenshots-intl']);
      for (const [, job] of macJobs) {
        const sel = job.steps.find((s) => s.name === 'Select Xcode');
        expect(sel.run).toBe('bash .github/scripts/select-xcode.sh');
        expect(sel['working-directory']).toBe('.');
      }
      expect(wf.env.XCODE_VERSION).toBe(load('promptly-ci.yml').jobs['ios-build'].env.XCODE_VERSION);
      expect(JSON.stringify(wf)).not.toMatch(/XCODE_FALLBACK/);
    });

    it('never picks "the newest" Xcode or "the first Pro Max of the newest runtime"', () => {
      const text = fs.readFileSync(path.join(WORKFLOWS, 'promptly-store-screenshots.yml'), 'utf8');
      for (const t of [text, captureIntl]) {
        expect(t).not.toMatch(/sort -V/);
        expect(t).not.toMatch(/ls -d \/Applications\/Xcode_/);
        expect(t).not.toMatch(/'Pro Max' in/);
        expect(t).not.toMatch(/sorted\(d\.items\(\), ?reverse=True\)/);
      }
    });

    it('the iPhone and iPad are chosen by exact name and runtime with ios-sim-udid.py', () => {
      expect(wf.env).toMatchObject({
        IOS_SIM_RUNTIME: 'iOS 26.5',
        STORE_SIM_IPHONE: 'iPhone 17 Pro Max',
        STORE_SIM_IPAD: 'iPad Pro 13-inch (M5)',
      });
      expect(wf.env.IOS_SIM_RUNTIME).toBe(load('promptly-ci.yml').jobs['ios-e2e'].env.IOS_SIM_RUNTIME);
      const r = runs(shots);
      expect(r).toMatch(/ios-sim-udid\.py "\$STORE_SIM_IPHONE" "\$IOS_SIM_RUNTIME"\) \\\n {2}\|\| \{ echo "::error::/);
      expect(r).toMatch(/IPAD=\$\(xcrun simctl list -j \| python3 \.\.\/\.github\/scripts\/ios-sim-udid\.py "\$STORE_SIM_IPAD" "\$IOS_SIM_RUNTIME"\) \|\| IPAD=""/);
      // capture-intl.sh: the same pins (its defaults equal the workflow env).
      expect(captureIntl).toContain(`iphone) SIM="\${STORE_SIM_IPHONE:-${wf.env.STORE_SIM_IPHONE}}" ;;`);
      expect(captureIntl).toContain(`ipad) SIM="\${STORE_SIM_IPAD:-${wf.env.STORE_SIM_IPAD}}" ;;`);
      expect(captureIntl).toContain(`RUNTIME="\${IOS_SIM_RUNTIME:-${wf.env.IOS_SIM_RUNTIME}}"`);
      expect(captureIntl).toMatch(/ios-sim-udid\.py "\$SIM" "\$RUNTIME"\) \|\| UDID=""\n\[ -n "\$UDID" \] \|\| \{ echo "::error::/);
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
