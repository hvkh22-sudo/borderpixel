/**
 * N1, N2 and N9 (2026-12-18): the Android e2e jobs that used to be report only now gate.
 *
 * N1: android-e2e-extra.sh writes a gate file per promoted check (B51 both, B53, B54, B55, B56 each
 *     import) and exits 1 when one printed FAIL (or anything but PASS) or printed no result line. Until
 *     then it always exited 0 and the job had continue-on-error. B107, B108 and B87 stay report only.
 * N2: android-e2e-wide.sh exits 1 for api35 when 'core suite on API 35' or 'header below the status
 *     bar (API 35)' is not PASS or missing; tours and the tablet variant stay screenshots only.
 * N9: the report-only dark/large-text tours and the cold start time moved from android-e2e (48-53 of
 *     its 60 minutes) to android-e2e-extra; frame-play still gets the Play captures from android-e2e.
 *
 * The scripts run for real here, from a scratch promptly/ dir, with fake `adb`, `maestro`, `sleep`,
 * `ffmpeg`, `ffprobe` and an overlay-check.py stand-in on PATH, so the exit code is the script's own.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const yaml = require('js-yaml');

const REPO = path.resolve(__dirname, '..', '..', '..');
const read = (rel) => fs.readFileSync(path.join(REPO, rel), 'utf8');
const code = (text) => text.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
const PYTHON = spawnSync('sh', ['-c', 'command -v python3'], { encoding: 'utf8' }).stdout.trim();

// Fake adb: answers the calls the scripts make; FAKE_* variables pick the answers.
const FAKE_ADB = `#!/bin/sh
case "$*" in
  install*) exit "\${FAKE_INSTALL_RC:-0}" ;;
  "shell getprop sys.boot_completed") echo 1 ;;
  "shell getprop ro.build.version.sdk") echo 35 ;;
  "shell wm size") echo "Physical size: 1080x2400" ;;
  "shell pidof "*) echo 1234 ;;
  *"bmgr backupnow"*) echo "Package app.promptly.placeholder with result: \${FAKE_BACKUP_RESULT:-Success}" ;;
  *"bmgr list sets"*) echo "  1 : fake" ;;
  "shell ls /data/data/app.promptly.placeholder/cache/b53-excluded-probe.txt") exit 1 ;;
  *"ls -t "*) echo /data/data/app.promptly.placeholder/files/recordings/take.mp4 ;;
  "pull "*) set -- $*; echo x > "$3" ;;
  *"am start -W"*) echo "TotalTime: 800" ;;
  # With FAKE_HOME_MARK set, onboarding is on screen until skip-onboarding.yaml has run (it creates the mark).
  "shell cat /sdcard/ui.xml")
    if [ -n "$FAKE_HOME_MARK" ] && [ ! -f "$FAKE_HOME_MARK" ]; then echo "<node resource-id=\\"onboarding-start\\" bounds=\\"[100,2000][980,2150]\\"/>"
    else echo "<node resource-id=\\"home-settings\\" bounds=\\"[900,\${FAKE_HEADER_TOP:-150}][1000,250]\\"/>"; fi ;;
  "shell dumpsys window") echo "  type=statusBars frame=[0,0][1080,136]" ;;
esac
exit 0
`;
// Fake maestro: every flow passes unless its arguments contain $FAKE_MAESTRO_FAIL; one whose arguments
// contain $FAKE_MAESTRO_HANG never ends (until killed). skip-onboarding.yaml creates $FAKE_HOME_MARK.
const FAKE_MAESTRO = `#!/bin/sh
[ "$1" = hierarchy ] && exit 1
if [ -n "$FAKE_MAESTRO_FAIL" ]; then case "$*" in *"$FAKE_MAESTRO_FAIL"*) exit 1 ;; esac; fi
if [ -n "$FAKE_MAESTRO_HANG" ]; then case "$*" in *"$FAKE_MAESTRO_HANG"*) exec /bin/sleep 600 ;; esac; fi
case "$*" in *skip-onboarding.yaml*) [ -n "$FAKE_HOME_MARK" ] && : > "$FAKE_HOME_MARK" ;; esac
exit 0
`;
const FAKE_PYTHON = `#!/bin/sh
case "$*" in *overlay-check.py*) echo "overlay check: \${FAKE_OVERLAY:-PASS} (fake)"; exit 0 ;; esac
exec "${PYTHON}" "$@"
`;

function sandbox() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'android-gates-'));
  const bin = path.join(dir, 'bin');
  const cwd = path.join(dir, 'promptly');
  fs.mkdirSync(bin);
  fs.mkdirSync(path.join(cwd, 'screenshots'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'apk'));
  fs.writeFileSync(path.join(dir, 'apk', 'app.apk'), '');
  fs.symlinkSync(path.join(REPO, '.github'), path.join(dir, '.github'));
  fs.symlinkSync(path.join(REPO, 'promptly', '.maestro'), path.join(cwd, '.maestro'));
  // The B55 screenshot taken while recording (the marker flow writes it on a device).
  fs.writeFileSync(path.join(cwd, 'screenshots', 'extra-b55-recording.png'), '');
  const tools = { adb: FAKE_ADB, maestro: FAKE_MAESTRO, python3: FAKE_PYTHON, sleep: '#!/bin/sh\nexit 0\n', ffmpeg: '#!/bin/sh\nexit 0\n', ffprobe: '#!/bin/sh\nexit 0\n' };
  for (const [name, body] of Object.entries(tools)) fs.writeFileSync(path.join(bin, name), body, { mode: 0o755 });
  return { dir, bin, cwd };
}

function runScript(script, args, env = {}) {
  const box = sandbox();
  try {
    const r = spawnSync('sh', [path.join(REPO, '.github', 'scripts', script), ...args], {
      cwd: box.cwd,
      encoding: 'utf8',
      timeout: 60000,
      env: {
        ...process.env,
        PATH: `${box.bin}${path.delimiter}${process.env.PATH}`,
        HOST_TOOLS_DIR: path.join(box.dir, 'no-host-tools'),
        GITHUB_STEP_SUMMARY: path.join(box.dir, 'summary.md'),
        A11Y_BUDGET_S: '20',
        ...env,
      },
    });
    const gatesDir = path.join(box.cwd, 'e2e-extra', 'gates');
    const gates = fs.existsSync(gatesDir) ? Object.fromEntries(fs.readdirSync(gatesDir).map((g) => [g, fs.readFileSync(path.join(gatesDir, g), 'utf8').trim()])) : {};
    const summary = fs.existsSync(path.join(box.dir, 'summary.md')) ? fs.readFileSync(path.join(box.dir, 'summary.md'), 'utf8') : '';
    return { status: r.status, out: `${r.stdout}${r.stderr}`, error: r.error, gates, summary };
  } finally {
    fs.rmSync(box.dir, { recursive: true, force: true });
  }
}

const EXTRA_GATES = ['b51-camera', 'b51-media', 'b53-backup', 'b54-killed', 'b55-overlay', 'b56-import-txt', 'b56-import-md', 'b56-import-backup'];

describe('android-e2e-extra.sh gates B51, B53-B56 (N1)', () => {
  it('lists exactly the promoted checks as gates; B107, B108 and B87 are not among them', () => {
    const s = code(read('.github/scripts/android-e2e-extra.sh'));
    expect(s.match(/^GATES="([^"]*)"/m)[1].split(' ')).toEqual(EXTRA_GATES);
    expect(s).not.toMatch(/"B10[78][^"]*"\) echo/);
    expect(s).not.toMatch(/"B87[^"]*"\) echo/);
    // The end of the script is the gate table, not an unconditional exit 0.
    expect(s.trimEnd()).toMatch(/\nfinish$/);
  });

  it('exits 0 and writes a passing gate per check when every check passes', () => {
    const r = runScript('android-e2e-extra.sh', []);
    expect(r.error).toBeUndefined();
    expect(r.gates).toEqual(Object.fromEntries(EXTRA_GATES.map((g) => [g, '0'])));
    expect(r.out).toMatch(/--- gated checks \(since N1; 0 = pass\)\n(  [a-z0-9-]+: PASS\n){8}/);
    expect(r.out).not.toContain('::error::');
    // Report-only results are still printed: B108 is INCONCLUSIVE with the fake launcher and does not fail.
    expect(r.out).toContain('B108 launcher icon: INCONCLUSIVE');
    expect(r.out).toContain('Cold start (am start -W, median of 5): 800 ms (emulator, not a phone), report only');
    expect(r.out).toMatch(/Tours 08 \(dark, font scale 1\.3 and 2\.0\): dark 0, bigfont 0, font2x 0 screenshot\(s\), report only/);
    expect(r.summary).toContain('| b56-import-backup | PASS |');
    expect(r.status).toBe(0);
  }, 60000);

  it('exits 1 when a promoted check prints FAIL (the old script exited 0)', () => {
    const r = runScript('android-e2e-extra.sh', [], { FAKE_MAESTRO_FAIL: 'import-md.yaml' });
    expect(r.out).toContain('B56 import md: FAIL');
    expect(r.gates['b56-import-md']).toBe('1');
    expect(r.gates['b56-import-txt']).toBe('0');
    expect(r.out).toContain('  b56-import-md: FAIL (1)');
    expect(r.out).toMatch(/::error::android-e2e-extra: gated check\(s\) failed or did not run: b56-import-md /);
    expect(r.status).toBe(1);
  }, 60000);

  it('exits 1 when B53 is refused by bmgr and when B55 is INCONCLUSIVE (not PASS)', () => {
    const b53 = runScript('android-e2e-extra.sh', [], { FAKE_BACKUP_RESULT: 'Backup is not allowed' });
    expect(b53.gates['b53-backup']).toBe('1');
    expect(b53.status).toBe(1);
    const b55 = runScript('android-e2e-extra.sh', [], { FAKE_OVERLAY: 'UNSURE' });
    expect(b55.out).toContain('B55 overlay absent: INCONCLUSIVE');
    expect(b55.gates['b55-overlay']).toBe('1');
    expect(b55.status).toBe(1);
  }, 60000);

  it('keeps report-only checks out of the exit code (B107 failing still exits 0)', () => {
    const r = runScript('android-e2e-extra.sh', [], { FAKE_MAESTRO_FAIL: 'dark-record-take.yaml' });
    expect(r.out).toContain('B107 dark record/take screens: FAIL (report only)');
    expect(r.status).toBe(0);
  }, 60000);

  const TAIL = ['B107 dark record/take screens', 'B87 unlabeled clickables (Home, Setup, Record, Settings)', 'Tours 08 (dark, font scale 1.3 and 2.0)', 'Cold start (am start -W, median of 5)'];

  it('skips the report-only steps once the time budget is used up; the gates still decide the exit code', () => {
    const r = runScript('android-e2e-extra.sh', [], { EXTRA_DEADLINE_S: '0' });
    expect(r.gates).toEqual(Object.fromEntries(EXTRA_GATES.map((g) => [g, '0'])));
    for (const label of TAIL) expect(r.out).toContain(`${label}: SKIPPED (time budget: fewer than 60 s left of 0 s; report only)`);
    expect(r.out).toMatch(/--- gated checks \(since N1; 0 = pass\)\n(  [a-z0-9-]+: PASS\n){8}/);
    expect(r.status).toBe(0);
    // A gated failure still fails with the tail skipped.
    expect(runScript('android-e2e-extra.sh', [], { EXTRA_DEADLINE_S: '0', FAKE_MAESTRO_FAIL: 'import-txt.yaml' }).status).toBe(1);
  }, 60000);

  it('stops a hanging report-only tour at the deadline, then prints the gate table and exits 0 (the old script waited)', () => {
    const t0 = Date.now();
    const r = runScript('android-e2e-extra.sh', [], { EXTRA_DEADLINE_S: '8', EXTRA_MIN_LEFT_S: '1', FAKE_MAESTRO_HANG: 'SHOT=dark' });
    expect(Date.now() - t0).toBeLessThan(40000);
    expect(r.error).toBeUndefined();
    expect(r.out).toContain('::warning::android-e2e-extra: the tours were stopped by the time budget (report only)');
    expect(r.out).toContain('Tours 08 (dark, font scale 1.3 and 2.0): dark 0, bigfont 0, font2x 0 screenshot(s), report only');
    expect(r.out).toContain('Cold start (am start -W, median of 5): SKIPPED (time budget');
    expect(r.out).toMatch(/--- gated checks \(since N1; 0 = pass\)\n(  [a-z0-9-]+: PASS\n){8}/);
    expect(r.status).toBe(0);
  }, 60000);

  it('exits 1 with every gate DID NOT RUN when the test APK does not install', () => {
    const r = runScript('android-e2e-extra.sh', [], { FAKE_INSTALL_RC: '1' });
    expect(r.gates).toEqual({});
    for (const g of EXTRA_GATES) expect(r.out).toContain(`  ${g}: DID NOT RUN`);
    expect(r.out).toContain('::error::android-e2e-extra: the test APK did not install');
    expect(r.status).toBe(1);
  }, 60000);

  it('treats a missing result line as DID NOT RUN: finish() on a results file without B54', () => {
    const s = read('.github/scripts/android-e2e-extra.sh');
    const fn = (name) => s.slice(s.indexOf(`${name}() {`), s.indexOf('\n}\n', s.indexOf(`${name}() {`)) + 3);
    const gatesLine = s.match(/^GATES="[^"]*"$/m)[0];
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'extra-finish-'));
    fs.mkdirSync(path.join(dir, 'promptly'));
    fs.symlinkSync(path.join(REPO, '.github'), path.join(dir, '.github'));
    const labels = ['B51 camera/mic refused', 'B51 save without media permission', 'B53 backup round-trip', 'B55 overlay absent', 'B56 import txt', 'B56 import md', 'B56 import backup'];
    const body = [
      'OUT=e2e-extra; RESULTS=$OUT/results.txt; mkdir -p "$OUT"; : > "$RESULTS"',
      gatesLine,
      fn('gate_name'),
      fn('result'),
      fn('finish'),
      ...labels.map((l) => `result "${l}" "PASS"`),
      'finish',
    ].join('\n');
    const r = spawnSync('sh', ['-c', body], { cwd: path.join(dir, 'promptly'), encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: '' } });
    fs.rmSync(dir, { recursive: true, force: true });
    expect(r.stdout).toContain('  b54-killed: DID NOT RUN');
    expect(r.stdout).toContain('  b53-backup: PASS');
    expect(r.status).toBe(1);
  });
});

describe('android-e2e-wide.sh gates the api35 variant only (N2)', () => {
  it('api35 exits 0 when the core suite and the header check pass', () => {
    const r = runScript('android-e2e-wide.sh', ['api35']);
    expect(r.out).toContain('core suite on API 35: PASS');
    expect(r.out).toContain('header below the status bar (API 35): PASS');
    expect(r.out).toContain('  core suite on API 35: PASS');
    expect(r.status).toBe(0);
  }, 60000);

  it('api35 exits 1 when the core suite fails', () => {
    const r = runScript('android-e2e-wide.sh', ['api35'], { FAKE_MAESTRO_FAIL: '--exclude-tags' });
    expect(r.out).toContain('core suite on API 35: FAIL');
    expect(r.out).toContain('::error::android-e2e-wide (api35)');
    expect(r.status).toBe(1);
  }, 60000);

  it('api35 exits 1 when the header is under the status bar', () => {
    const r = runScript('android-e2e-wide.sh', ['api35'], { FAKE_HEADER_TOP: '50' });
    expect(r.out).toContain('header below the status bar (API 35): FAIL (home-settings top 50 px');
    expect(r.status).toBe(1);
  }, 60000);

  it('api35 exits 1 when the APK does not install (both gated checks DID NOT RUN)', () => {
    const r = runScript('android-e2e-wide.sh', ['api35'], { FAKE_INSTALL_RC: '1' });
    expect(r.out).toContain('  core suite on API 35: DID NOT RUN');
    expect(r.out).toContain('  header below the status bar (API 35): DID NOT RUN');
    expect(r.status).toBe(1);
  }, 60000);

  it('api35 header check gets to Home itself: a tour that failed before onboarding does not fail the gate', () => {
    // 08 clears the app's data; failing before its onboarding tap leaves onboarding as the first screen.
    // Here onboarding stays on screen until skip-onboarding.yaml runs (the old script relied on the tour).
    const r = runScript('android-e2e-wide.sh', ['api35'], { FAKE_MAESTRO_FAIL: 'SHOT=api35', FAKE_HOME_MARK: 'home-reached' });
    expect(r.out).toContain('tour 08 (api35): FAIL (report only)');
    expect(r.out).toContain('header below the status bar (API 35): PASS (home-settings top 150 px >= status bar bottom 136 px)');
    expect(r.status).toBe(0);
  }, 60000);

  it('api35 header check is INCONCLUSIVE (gate fails) when Home cannot be reached', () => {
    const r = runScript('android-e2e-wide.sh', ['api35'], { FAKE_MAESTRO_FAIL: 'skip-onboarding.yaml', FAKE_HOME_MARK: 'home-reached', HOME_WAIT_S: '2' });
    expect(r.out).toContain('could not get to Home through onboarding');
    expect(r.out).toContain('header below the status bar (API 35): INCONCLUSIVE');
    expect(r.status).toBe(1);
  }, 60000);

  it('the tour stays screenshots only: a failing api35 tour or a failing tablet tour exits 0', () => {
    const api35 = runScript('android-e2e-wide.sh', ['api35'], { FAKE_MAESTRO_FAIL: 'SHOT=api35' });
    expect(api35.out).toContain('tour 08 (api35): FAIL (report only)');
    expect(api35.status).toBe(0);
    const tablet = runScript('android-e2e-wide.sh', ['tablet'], { FAKE_MAESTRO_FAIL: '08-tour.yaml' });
    expect(tablet.out).toContain('tour 08 (tablet-light): FAIL (report only)');
    expect(tablet.status).toBe(0);
  }, 60000);
});

describe('promptly-ci.yml job layout (N1, N2, N9)', () => {
  const wf = yaml.load(read('.github/workflows/promptly-ci.yml'));
  const text = read('.github/workflows/promptly-ci.yml');

  it('android-e2e-extra has no continue-on-error, job or step, and keeps its timeout', () => {
    const job = wf.jobs['android-e2e-extra'];
    expect(job).not.toHaveProperty('continue-on-error');
    expect(job['timeout-minutes']).toBe(45);
    for (const s of job.steps) expect(s).not.toHaveProperty('continue-on-error');
    const run = job.steps.find((s) => s.with?.script === 'sh ../.github/scripts/android-e2e-extra.sh');
    expect(run.name).toMatch(/gate/);
    expect(job.steps.find((s) => s.with?.name === 'promptly-android-e2e-extra').with.path).toContain('promptly/e2e-extra');
  });

  it('android-e2e-wide is continue-on-error for every variant except api35', () => {
    const job = wf.jobs['android-e2e-wide'];
    expect(job['continue-on-error']).toBe("${{ matrix.variant != 'api35' }}");
    expect(job.strategy.matrix.include.map((v) => v.variant)).toEqual(['api35', 'tablet']);
  });

  it('has no stale "never run on CI" or "about 40 of its 60 minutes" comments', () => {
    expect(text).not.toMatch(/never run on CI yet/);
    expect(text).not.toMatch(/about 40 of its 60 minutes/);
    expect(read('.github/scripts/android-e2e-extra.sh')).not.toMatch(/has not run on CI|has run on CI yet|NON-GATING/);
    expect(read('.github/scripts/android-e2e-wide.sh')).not.toMatch(/has run on CI yet|NON-GATING/);
  });

  it('the gated extra flows and the B55/B87 helpers no longer call themselves non-gating', () => {
    const gated = ['permission-denied-camera', 'media-permission-save', 'backup-before', 'backup-after', 'kill-recording-start', 'kill-recording-after', 'overlay-marker-record', 'import-txt', 'import-md', 'import-backup'];
    for (const f of [...gated, 'dark-record-take']) expect(read(`promptly/.maestro/extra/${f}.yaml`)).not.toMatch(/NON-GATING|never run on CI/);
    for (const f of gated) expect(read(`promptly/.maestro/extra/${f}.yaml`)).toContain('Gating since N1 (2026-12-18)');
    expect(read('promptly/.maestro/extra/dark-record-take.yaml')).toContain('Report only (not a gate)');
    expect(read('.github/scripts/overlay-check.py')).not.toMatch(/reported, not gating|treats every exit code as non-gating/);
    expect(read('.github/scripts/a11y-hierarchy-android.sh')).not.toMatch(/non-gating\s+#?\s*android-e2e-extra job|NON-GATING/);
    expect(read('promptly/docs/design/accessibility-audit.md')).not.toMatch(/non-gating\s+android-e2e-extra/);
  });

  it('moved the dark/large-text tours and the cold start out of android-e2e into android-e2e-extra (N9)', () => {
    const e2e = code(read('.github/scripts/android-e2e.sh'));
    const extra = code(read('.github/scripts/android-e2e-extra.sh'));
    expect(e2e).not.toMatch(/dark-android\.sh|startup-android\.sh|e2e\/dark|e2e\/bigfont|e2e\/font2x/);
    expect(extra).toContain('timeout -k 20 "$(capped 1200)" sh ../.github/scripts/dark-android.sh "$OUT" \\\n');
    expect(extra).toMatch(/^ {2}timeout -k 20 "\$\(capped 300\)" sh \.\.\/\.github\/scripts\/startup-android\.sh \| tee "\$OUT\/startup\.txt"$/m);
    // After every gated check: the tours clear the app's data.
    expect(extra.indexOf('dark-android.sh')).toBeGreaterThan(extra.indexOf('B56 import $t'));
    // android-e2e keeps its 60-minute limit (no timeout raise) and the Play captures frame-play reads.
    expect(wf.jobs['android-e2e']['timeout-minutes']).toBe(60);
    expect(e2e).toContain('sh ../.github/scripts/play-store-android.sh\n');
    const frame = wf.jobs['frame-play'];
    expect(frame.needs).toBe('android-e2e');
    expect(frame.steps.find((s) => s.uses?.startsWith('actions/download-artifact')).with.name).toBe('promptly-android-e2e');
    expect(frame.steps.map((s) => s.run ?? '').join('\n')).not.toMatch(/dark|bigfont|font2x|cold start/);
  });

  it('dark-android.sh writes under the dir it is given (default e2e)', () => {
    const dark = code(read('.github/scripts/dark-android.sh'));
    expect(dark).toContain('OUT=${1:-e2e}');
    expect(dark).not.toMatch(/[ "]e2e\//);
    expect(dark.trimEnd()).toMatch(/\nexit 0$/);
  });
});
