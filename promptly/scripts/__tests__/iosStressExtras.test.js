/**
 * Part 0 of ios-stress.sh (promptly-ios-stress only; report only, never a gate):
 * - B87-ios: a11y-hierarchy-ios.sh walks Home, Setup, Record and Settings on the iOS Simulator, dumps
 *   `maestro hierarchy` and unlabeled-clickables.py --ios prints one line per screen and
 *   "unlabeled clickables in total: N (simulator, English, report only)". Maestro's iOS hierarchy has no
 *   clickable flag, so the candidates are leaf elements with a test id.
 * - B104: startup-ios.sh terminates and launches the app 5 times and times `simctl launch` to the app's
 *   "[startup] first-render" line in the simulator log; prints "iOS cold start median: N ms (simulator,
 *   not a phone)", or INCONCLUSIVE when the line never shows up.
 * - run-capped.sh stands in for GNU `timeout` (the macOS runners have none), so neither step can hang.
 * Neither step can change the stress job's exit code. The behaviour checks run the scripts with a fake
 * `maestro` and a fake `xcrun` on PATH.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const yaml = require('js-yaml');

const REPO = path.resolve(__dirname, '..', '..', '..');
const SCRIPTS = path.join(REPO, '.github', 'scripts');
const IOS_FIXTURE = path.join(__dirname, 'fixtures', 'maestro-hierarchy-ios-sample.json');
const read = (rel) => fs.readFileSync(path.join(REPO, rel), 'utf8');
const code = (text) => text.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');

let tmp;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ios-stress-extras-'));
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

function put(rel, content, mode) {
  const p = path.join(tmp, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
  if (mode) fs.chmodSync(p, mode);
  return p;
}

/** A PATH without any real xcrun, with the fake bin folder first. */
function pathWith(bin) {
  const dirs = process.env.PATH.split(path.delimiter).filter((d) => !fs.existsSync(path.join(d, 'xcrun')));
  return [bin, ...dirs].filter(Boolean).join(path.delimiter);
}

/**
 * A fake `xcrun`: `log stream` follows FAKE_LOG (after printing a header that quotes the marker, as the
 * real one does; with FAKE_STREAM_IGNORES_TERM it ignores SIGTERM); each `simctl launch` takes the next
 * word of FAKE_DELAYS and, unless it is "none", appends a first-render line stamped that many ms after
 * the launch (local time, like --style compact), then exits FAKE_LAUNCH_RC (0).
 */
const FAKE_XCRUN = `#!/bin/sh
case "$*" in
  *"log stream"*)
    echo 'Filtering the log data using "eventMessage CONTAINS \\"[startup] first-render\\""'
    [ -n "$FAKE_STREAM_IGNORES_TERM" ] && trap '' TERM
    exec tail -n 0 -f "$FAKE_LOG" ;;
  *"simctl launch"*)
    n=$(cat "$FAKE_STATE" 2>/dev/null || echo 0); n=$((n + 1)); echo "$n" > "$FAKE_STATE"
    d=$(echo "$FAKE_DELAYS" | cut -d' ' -f"$n")
    if [ -n "$d" ] && [ "$d" != none ]; then
      python3 -c 'import sys, time, datetime
t = time.time() + int(sys.argv[1]) / 1000
print(datetime.datetime.fromtimestamp(t).strftime("%Y-%m-%d %H:%M:%S.%f")[:-3] + " I  Camfident[42:1] [com.facebook.react.log:javascript] [startup] first-render")' "$d" >> "$FAKE_LOG"
    fi
    echo "com.borderpixel.teleprompter: 4242"
    exit "\${FAKE_LAUNCH_RC:-0}" ;;
  *) exit 0 ;;
esac
`;

function startupEnv(delays, extra = {}) {
  const bin = path.join(tmp, 'bin');
  put('bin/xcrun', FAKE_XCRUN, 0o755);
  put('fake.log', '');
  return {
    ...process.env,
    PATH: pathWith(bin),
    FAKE_LOG: path.join(tmp, 'fake.log'),
    FAKE_STATE: path.join(tmp, 'launches'),
    FAKE_DELAYS: delays,
    STARTUP_SETTLE_S: '0',
    STARTUP_WAIT_S: '3',
    ...extra,
  };
}

function runStartup(env) {
  fs.mkdirSync(path.join(tmp, 'promptly'), { recursive: true });
  const t0 = Date.now();
  const r = spawnSync('sh', [path.join(SCRIPTS, 'startup-ios.sh'), 'UDID-1'], { cwd: path.join(tmp, 'promptly'), encoding: 'utf8', env, timeout: 60000 });
  return { ...r, seconds: (Date.now() - t0) / 1000 };
}

const runTimes = (out) => [...out.matchAll(/^run \d+: (\d+) ms$/gm)].map((m) => Number(m[1]));
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : Math.round((s[s.length / 2 - 1] + s[s.length / 2]) / 2);
};

describe('startup-ios.sh (B104 iOS cold start, report only)', () => {
  it('prints each run and the median of 5 launches to the first-render line', () => {
    const r = runStartup(startupEnv('400 1200 800 2000 600'));
    expect(r.error).toBeUndefined();
    expect(r.status).toBe(0);
    const times = runTimes(r.stdout);
    expect(times).toHaveLength(5);
    const m = r.stdout.match(/^iOS cold start median: (\d+) ms \(simulator, not a phone\)$/m);
    expect(m).not.toBeNull();
    expect(Number(m[1])).toBe(median(times));
    // Each run is at least its fake delay (plus the fake's own start-up): the median is the 3rd of 5,
    // so at least 800 and well under the 5th (2000 + overhead). The rounding is checked with fixed
    // values in the --median test below.
    expect(Number(m[1])).toBeGreaterThanOrEqual(800);
    expect(Number(m[1])).toBeLessThan(2000);
    expect(r.stdout).toContain('first-render lines seen: 5; usable runs: 5 of 5');
    // The stream's header line quotes the marker but is not a launch.
    expect(fs.readFileSync(path.join(tmp, 'promptly/e2e-stress/startup-ios-log.txt'), 'utf8')).toMatch(/^Filtering the log data/);
  }, 60000);

  it('takes the median of the runs that saw the line (two middle values averaged for an even count)', () => {
    const r = runStartup(startupEnv('500 none 900 300 700'));
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/^run 2: no first-render line within 3s \(simctl launch exit 0\)$/m);
    const times = runTimes(r.stdout);
    expect(times).toHaveLength(4);
    expect(r.stdout).toContain('usable runs: 4 of 5');
    const m = r.stdout.match(/^iOS cold start median: (\d+) ms \(simulator, not a phone\)$/m);
    expect(Number(m[1])).toBe(median(times));
    expect(Number(m[1])).toBeGreaterThanOrEqual(600);
  }, 60000);

  it('prints INCONCLUSIVE and exits 0 when the line never shows up, stopping after two misses in a row', () => {
    const r = runStartup(startupEnv('none none none none none'));
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/^iOS cold start median: INCONCLUSIVE \(.*simulator, not a phone\)$/m);
    expect(r.stdout).not.toMatch(/median: \d/);
    expect(r.stdout).toContain('two runs in a row without the line: runs from 3 on skipped');
    expect(fs.readFileSync(path.join(tmp, 'launches'), 'utf8').trim()).toBe('2');
    // Two waits of 3 s, not five.
    expect(r.seconds).toBeLessThan(15);
  }, 60000);

  it('computes the median with fixed values: odd count, even count rounded half up, empty input', () => {
    const med = (...xs) => spawnSync('sh', [path.join(SCRIPTS, 'startup-ios.sh'), '--median', ...xs], { encoding: 'utf8' });
    expect(med('300', '100', '200')).toMatchObject({ status: 0, stdout: '200\n' });
    expect(med('100', '201', '300', '402').stdout).toBe('251\n');
    expect(med('1000', '999').stdout).toBe('1000\n');
    expect(med('100', '200').stdout).toBe('150\n');
    expect(med('812').stdout).toBe('812\n');
    expect(med('900', '1100', '700', '1300', '500').stdout).toBe('900\n');
    expect(med()).toMatchObject({ status: 0, stdout: '' });
  });

  it('names why it is INCONCLUSIVE: lines seen with unusable times, or a failing simctl launch', () => {
    // The line is stamped 5 minutes before the launch (a clock or time-zone mismatch): seen, not usable.
    let r = runStartup(startupEnv('-300000 -300000 -300000 -300000 -300000', { STARTUP_RUNS: '2' }));
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/^run 1: first-render line seen but its time is not usable/m);
    expect(r.stdout).toContain('first-render lines seen: 2; usable runs: 0 of 2');
    expect(r.stdout).toContain('iOS cold start median: INCONCLUSIVE (first-render lines seen but none had a usable time');
    fs.rmSync(path.join(tmp, 'launches'), { force: true });
    r = runStartup(startupEnv('none none', { FAKE_LAUNCH_RC: '3' }));
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('iOS cold start median: INCONCLUSIVE (simctl launch failed (exit 3); simulator, not a phone)');
    expect(r.stdout).not.toContain('predate');
  }, 60000);

  it('stops the log stream even when it ignores SIGTERM (no process outlives the step)', () => {
    const env = startupEnv('400 none none', { FAKE_STREAM_IGNORES_TERM: '1' });
    const r = runStartup(env);
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/^iOS cold start median: \d+ ms/m);
    const ps = spawnSync('ps', ['-eo', 'args'], { encoding: 'utf8' }).stdout;
    expect(ps.split('\n').filter((l) => l.includes(env.FAKE_LOG))).toEqual([]);
  }, 60000);

  it('prints INCONCLUSIVE and exits 0 without xcrun (not a macOS runner)', () => {
    fs.mkdirSync(path.join(tmp, 'promptly'), { recursive: true });
    const r = spawnSync('sh', [path.join(SCRIPTS, 'startup-ios.sh'), 'UDID-1'], {
      cwd: path.join(tmp, 'promptly'),
      encoding: 'utf8',
      env: { ...process.env, PATH: pathWith('') },
    });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('iOS cold start median: INCONCLUSIVE (not measured; simulator, not a phone)');
  });

  it('stops starting runs when its budget is used up, and still prints a result line', () => {
    // Run 1 waits only for what is left of 10 s (not 30), then no run 2 starts.
    const r = runStartup(startupEnv('none none none none none', { STARTUP_WAIT_S: '30', STARTUP_BUDGET_S: '10' }));
    expect(r.status).toBe(0);
    expect(r.seconds).toBeLessThan(10 + 5);
    expect(r.stdout).toContain('::warning::B104 cold start: 10s budget used up; runs from 2 on skipped (report only)');
    expect(r.stdout).toMatch(/^iOS cold start median: INCONCLUSIVE/m);
  }, 60000);

  it('greps for the exact marker the app logs, with no process name, and caps every simctl call', () => {
    const body = code(read('.github/scripts/startup-ios.sh'));
    expect(body).toContain("MARKER='[startup] first-render'");
    expect(body).toMatch(/--predicate "eventMessage CONTAINS \\"\$MARKER\\""/);
    const simctl = body.split('\n').filter((l) => /xcrun simctl (terminate|launch)/.test(l));
    expect(simctl).toHaveLength(2);
    for (const l of simctl) expect(l).toMatch(/run-capped\.sh/);
    expect(read('.github/scripts/startup-ios.sh').trimEnd()).toMatch(/\nexit 0$/);
  });
});

describe('unlabeled-clickables.py --ios (B87-ios)', () => {
  it('counts leaf elements with a test id and flags the one without a label', () => {
    const r = spawnSync('python3', [path.join(SCRIPTS, 'unlabeled-clickables.py'), '--ios', `home=${IOS_FIXTURE}`], { encoding: 'utf8' });
    expect(r.status).toBe(0);
    // Counted: title, create, settings, the icon without a label, the search field (placeholder), the
    // list row. Not counted: the containers (they have children), the zero-size leaf, the leaf with no id.
    expect(r.stdout).toContain('home: 6 candidate(s), 1 without a label');
    expect(r.stdout).toMatch(/^::warning::unlabeled clickable on home \(B87-ios, report only\): id=home-icon-no-label /m);
    expect(r.stdout.match(/^::warning::/gm)).toHaveLength(1);
    expect(r.stdout).toContain('unlabeled clickables in total: 1 (simulator, English, report only; iOS: leaf elements with a test id, an approximation)');
  });

  it('still prints a line for a screen whose file cannot be read, and exits 0', () => {
    const bad = put('bad.json', 'not json');
    const r = spawnSync('python3', [path.join(SCRIPTS, 'unlabeled-clickables.py'), '--ios', `home=${IOS_FIXTURE}`, `settings=${bad}`], { encoding: 'utf8' });
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/^settings: no result \(the hierarchy could not be read\)$/m);
    expect(r.stdout).toContain('unlabeled clickables in total: 1 (simulator, English, report only;');
  });

  it('finds no clickable at all in the iOS hierarchy without --ios (why the iOS rule exists)', () => {
    const r = spawnSync('python3', [path.join(SCRIPTS, 'unlabeled-clickables.py'), `home=${IOS_FIXTURE}`], { encoding: 'utf8' });
    expect(r.stdout).toContain('home: 0 clickable element(s), 0 without a label');
  });
});

describe('a11y-hierarchy-ios.sh (B87-ios, report only)', () => {
  /** A fake maestro: the record flow fails (no camera), the Settings dump fails, other dumps print the fixture. */
  function fakeMaestro(body) {
    put(
      'bin/maestro',
      body ||
        `#!/bin/sh
case "$*" in
  *" test "*) s=$(echo "$*" | sed -E 's|.*\\.maestro/a11y/([a-z]+)\\.yaml.*|\\1|'); echo "$s" > "$FAKE_SCREEN"
    [ "$s" = record ] && { echo "Assert that id: (record-notice|record-close) is visible... FAILED"; exit 1; }
    exit 0 ;;
  *" hierarchy"*) [ "$(cat "$FAKE_SCREEN")" = settings ] && { echo "no device" >&2; exit 1; }
    echo "Running on UDID-1"; cat "$IOS_FIXTURE"; exit 0 ;;
esac
exit 0
`,
      0o755,
    );
    fs.mkdirSync(path.join(tmp, 'promptly'), { recursive: true });
    return { ...process.env, PATH: pathWith(path.join(tmp, 'bin')), FAKE_SCREEN: path.join(tmp, 'screen'), IOS_FIXTURE };
  }

  it('prints a line per screen dumped and the total, labeled simulator, English, report only; exits 0', () => {
    const env = fakeMaestro();
    const r = spawnSync('sh', [path.join(SCRIPTS, 'a11y-hierarchy-ios.sh'), 'UDID-1'], { cwd: path.join(tmp, 'promptly'), encoding: 'utf8', env, timeout: 60000 });
    expect(r.status).toBe(0);
    for (const s of ['home', 'setup', 'record-no-camera']) expect(r.stdout).toContain(`${s}: 6 candidate(s), 1 without a label`);
    expect(r.stdout).toContain('a11y record: navigation flow failed or was cut by the budget (report only)');
    expect(r.stdout).toContain("::warning::B87-ios: maestro hierarchy failed or was cut by the budget on 'settings' (report only):");
    // One line per screen, also for the one without a dump.
    expect(r.stdout).toMatch(/^settings: no result \(no hierarchy dump/m);
    expect(r.stdout).toContain('unlabeled clickables in total: 3 (simulator, English, report only; iOS: leaf elements with a test id, an approximation)');
    expect(fs.existsSync(path.join(tmp, 'promptly/e2e-stress/a11y/home.json'))).toBe(true);
  }, 60000);

  it('passes --device with the simulator to every maestro call, each under run-capped.sh', () => {
    const body = code(read('.github/scripts/a11y-hierarchy-ios.sh'));
    const calls = body.split('\n').filter((l) => /\bmaestro\b/.test(l) && !/^\s*echo/.test(l));
    expect(calls.length).toBe(2);
    for (const l of calls) expect(l).toMatch(/run-capped\.sh" "\$\(capped (\d+|"\$cap")\)" maestro --device "\$UDID" (test|hierarchy)/);
    // The first flow also waits for the XCTest driver (MAESTRO_DRIVER_STARTUP_TIMEOUT, 240 s): its cap is longer.
    expect(body).toMatch(/FLOW_CAP=330\n/);
    const wf = yaml.load(read('.github/workflows/promptly-ios-stress.yml'));
    const step = wf.jobs['ios-stress'].steps.find((s) => s.name === 'Stress on iOS Simulator');
    expect(Number(step.env.MAESTRO_DRIVER_STARTUP_TIMEOUT) / 1000).toBeLessThan(330);
  });

  it('prints a total line even when nothing could be dumped', () => {
    const env = fakeMaestro('#!/bin/sh\nexit 1\n');
    const r = spawnSync('sh', [path.join(SCRIPTS, 'a11y-hierarchy-ios.sh'), 'UDID-1'], { cwd: path.join(tmp, 'promptly'), encoding: 'utf8', env, timeout: 60000 });
    expect(r.status).toBe(0);
    for (const s of ['home', 'setup', 'record-no-camera', 'settings']) expect(r.stdout).toMatch(new RegExp(`^${s}: no result `, 'm'));
    expect(r.stdout).toContain('unlabeled clickables in total: no result (simulator, English, report only)');
  }, 60000);

  // No GNU `timeout` needed: run-capped.sh caps a hanging dump at the budget left.
  it('never runs past its time budget, even when the dump hangs', () => {
    const env = fakeMaestro('#!/bin/sh\ncase "$*" in *" test "*) exec sleep 2 ;; esac\nexec sleep 1000\n');
    const t0 = Date.now();
    const r = spawnSync('sh', [path.join(SCRIPTS, 'a11y-hierarchy-ios.sh'), 'UDID-1'], {
      cwd: path.join(tmp, 'promptly'),
      encoding: 'utf8',
      env: { ...env, A11Y_BUDGET_S: '6' },
      timeout: 40000,
    });
    const seconds = (Date.now() - t0) / 1000;
    expect(r.error).toBeUndefined();
    expect(r.status).toBe(0);
    expect(seconds).toBeLessThan(6 + 6);
    expect(r.stdout).toMatch(/B87-ios hierarchy step: 6s budget used up|maestro hierarchy failed or was cut by the budget/);
  }, 40000);
});

describe('run-capped.sh (timeout for the macOS runners)', () => {
  const RC = path.join(SCRIPTS, 'run-capped.sh');
  it("returns the command's own status when it ends in time", () => {
    expect(spawnSync('sh', [RC, '5', 'sh', '-c', 'echo hi; exit 3'], { encoding: 'utf8' })).toMatchObject({ status: 3, stdout: 'hi\n' });
  });
  it('stops a command at the limit and returns 124', () => {
    const t0 = Date.now();
    const r = spawnSync('sh', [RC, '2', 'sleep', '30'], { encoding: 'utf8', timeout: 20000 });
    expect(r.status).toBe(124);
    expect((Date.now() - t0) / 1000).toBeLessThan(6);
  }, 20000);
  // The first version ran the command with `&`: SIGINT ignored (inherited by its children) and stdin
  // from /dev/null. Every Maestro call started that way on the macOS runner hung after its last command.
  it('runs the command in the foreground: SIGINT not ignored, the caller\'s stdin', () => {
    const py = 'import signal,sys; print(signal.getsignal(signal.SIGINT) == signal.SIG_IGN); print(sys.stdin.read().strip())';
    const r = spawnSync('sh', [RC, '5', 'python3', '-c', py], { encoding: 'utf8', input: 'from-stdin\n' });
    expect(r.status).toBe(0);
    expect(r.stdout).toBe('False\nfrom-stdin\n');
  });
  it('refuses a missing command', () => {
    expect(spawnSync('sh', [RC, '5'], { encoding: 'utf8' }).status).toBe(2);
  });
  it('kills a command that ignores SIGTERM, 3 s later', () => {
    const t0 = Date.now();
    const r = spawnSync('sh', [RC, '1', 'sh', '-c', "trap '' TERM; while :; do sleep 1; done"], { encoding: 'utf8', timeout: 20000 });
    expect(r.status).toBe(124);
    expect((Date.now() - t0) / 1000).toBeLessThan(8);
  }, 20000);
});

describe('ios-stress.sh part 0 (B104, B87-ios)', () => {
  /** A fake checkout with the real scripts, a fake maestro (a11y flows, hierarchy, the rest passes) and xcrun. */
  function setup(replace = {}) {
    for (const f of ['ios-stress.sh', 'print-failure-shots.sh', 'print-e2e-diagnostics.sh', 'ios-link-log.sh', 'startup-ios.sh', 'a11y-hierarchy-ios.sh', 'run-capped.sh', 'unlabeled-clickables.py']) {
      put(`.github/scripts/${f}`, replace[f] ?? fs.readFileSync(path.join(SCRIPTS, f)));
    }
    put('promptly/.maestro/diag/ios-tap-probe.yaml', '');
    put(
      'bin/maestro',
      `#!/bin/sh
echo "$*" >> "$MAESTRO_CALLS"
case "$*" in
  *" hierarchy"*) cat "$IOS_FIXTURE" ;;
esac
exit 0
`,
      0o755,
    );
    const env = startupEnv('300 500 700 900 1100', { IOS_FIXTURE, MAESTRO_CALLS: path.join(tmp, 'maestro-calls') });
    return { ...env, PATH: pathWith(path.join(tmp, 'bin')), HOME: tmp };
  }
  const stress = (env, extra = {}) =>
    spawnSync('bash', [path.join(tmp, '.github/scripts/ios-stress.sh'), 'UDID-1', '1', '0', '0'], {
      encoding: 'utf8',
      env: { ...env, STRESS_PROBE_RUNS: 'settings:immediate', ...extra },
      timeout: 90000,
    });

  it('runs only the cold start by default (the a11y sweep hung on its first CI run), before the probe', () => {
    const env = setup();
    const r = stress(env, {});
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('extras: startup\n');
    expect(r.stdout).toMatch(/^iOS cold start median: \d+ ms \(simulator, not a phone\)$/m);
    expect(r.stdout).not.toContain('unlabeled clickables in total');
    expect(r.stdout.indexOf('iOS cold start median')).toBeLessThan(r.stdout.indexOf('=== part 1'));
  });

  it('runs both when asked (extras "startup a11y"), before the probe, prints their lines and writes them to the summary', () => {
    const env = setup();
    const summary = path.join(tmp, 'summary.md');
    const r = stress(env, { GITHUB_STEP_SUMMARY: summary, STRESS_EXTRAS: 'startup a11y' });
    expect(r.status).toBe(0);
    const out = r.stdout;
    expect(out).toContain('extras: startup a11y');
    expect(out).toMatch(/^iOS cold start median: \d+ ms \(simulator, not a phone\)$/m);
    for (const s of ['home', 'setup', 'record-no-camera', 'settings']) expect(out).toContain(`${s}: 6 candidate(s), 1 without a label`);
    expect(out).toContain('unlabeled clickables in total: 4 (simulator, English, report only; iOS: leaf elements with a test id, an approximation)');
    expect(out.indexOf('iOS cold start median')).toBeLessThan(out.indexOf('=== part 1'));
    expect(out.indexOf('unlabeled clickables in total')).toBeLessThan(out.indexOf('=== part 1'));
    const md = fs.readFileSync(summary, 'utf8');
    expect(md).toContain('### Report-only extras (simulator)');
    expect(md).toMatch(/^- iOS cold start median: \d+ ms \(simulator, not a phone\)$/m);
    expect(md).toContain('- home: 6 candidate(s), 1 without a label; setup: 6 candidate(s), 1 without a label; record-no-camera: 6 candidate(s)');
    expect(md).toContain('unlabeled clickables in total: 4 (simulator, English, report only; iOS: leaf elements with a test id, an approximation)');
    // After the walk (which leaves a test script behind) the app's data is cleared before the probe.
    const calls = fs.readFileSync(path.join(tmp, 'maestro-calls'), 'utf8').trim().split('\n');
    const reset = calls.findIndex((c) => c.includes('-e CLEAR_STATE=true .maestro/shared/launch.yaml'));
    expect(reset).toBeGreaterThan(calls.findIndex((c) => c.includes('a11y/settings.yaml')));
    expect(reset).toBeLessThan(calls.findIndex((c) => c.includes('ios-tap-probe.yaml')));
    expect(calls[reset]).toMatch(/^--device UDID-1 test /);
  }, 90000);

  it('cannot change the exit code: a step that fails or crashes is reported and the run goes on', () => {
    const env = setup({ 'startup-ios.sh': 'echo half a result\nexit 7\n', 'a11y-hierarchy-ios.sh': 'kill -9 $$\n' });
    const r = stress(env, { STRESS_EXTRAS: 'startup a11y' });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('::warning::extra startup ended with exit 7 (report only; the stress run goes on)');
    expect(r.stdout).toContain('::warning::extra a11y ended with exit 137 (report only; the stress run goes on)');
    expect(r.stdout).toContain('=== part 1');
    expect(r.stdout).toContain('PROBE-TALLY mode=immediate target=settings');
  }, 90000);

  it('skips them with extras "none", refuses unknown words, and respects STRESS_DEADLINE', () => {
    const env = setup();
    let r = stress(env, { STRESS_EXTRAS: 'none' });
    expect(r.status).toBe(0);
    expect(r.stdout).not.toContain('iOS cold start median');
    expect(r.stdout).not.toContain('unlabeled clickables in total');
    r = stress(env, { STRESS_EXTRAS: 'speed' });
    expect(r.stdout).toContain('unknown extra "speed" skipped');
    r = stress(env, { STRESS_EXTRAS: 'startup a11y', STRESS_DEADLINE: String(Math.floor(Date.now() / 1000) - 1) });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('time budget (STRESS_DEADLINE) used up: skipped extra startup');
    expect(r.stdout).toContain('time budget (STRESS_DEADLINE) used up: skipped extra a11y');
  }, 90000);

  it('is wired into promptly-ios-stress only (not ios-e2e.sh), with an extras input that defaults to both', () => {
    for (const f of ['ios-e2e.sh', 'android-e2e.sh', 'android-e2e-extra.sh']) {
      expect(code(read(`.github/scripts/${f}`))).not.toMatch(/startup-ios\.sh|a11y-hierarchy-ios\.sh/);
    }
    const wf = yaml.load(read('.github/workflows/promptly-ios-stress.yml'));
    expect(wf.on.workflow_dispatch.inputs.extras.default).toBe('startup');
    const step = wf.jobs['ios-stress'].steps.find((s) => s.name === 'Stress on iOS Simulator');
    expect(step.env.STRESS_EXTRAS).toBe("${{ inputs.extras || 'startup' }}");
    expect(step.run).toContain('[[ "$STRESS_EXTRAS" =~ ^[a-z0-9\\ ]+$ ]]');
    expect(read('.github/scripts/ios-stress.sh')).toContain('EXTRAS=${STRESS_EXTRAS:-startup}');
    expect(wf.on.push.paths).toEqual(
      expect.arrayContaining([
        '.github/scripts/startup-ios.sh',
        '.github/scripts/a11y-hierarchy-ios.sh',
        '.github/scripts/run-capped.sh',
        '.github/scripts/unlabeled-clickables.py',
        'promptly/.maestro/a11y/**',
      ]),
    );
    for (const f of ['startup-ios.sh', 'a11y-hierarchy-ios.sh']) expect(read(`.github/scripts/${f}`).trimEnd()).toMatch(/\nexit 0$/);
  });
});
