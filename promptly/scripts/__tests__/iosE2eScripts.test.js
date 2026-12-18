/**
 * Wave 7 iOS CI scripts (report only; none of this changes a gate):
 * - B86: ios-e2e.sh runs the large-text tour at AX5 (accessibility-extra-extra-extra-large), prints the
 *   size actually applied, and still resets the size to `large` after the tour.
 * - B108: ios-e2e.sh takes home-screen shots in light and dark and prints them as b108-ios-home-* SHOT
 *   blocks, through print-failure-shots.sh's new name-pattern mode.
 * - B109: print-e2e-diagnostics.sh flags tap steps over 10 s (passed flows too); ios-stress.sh widens
 *   the tap probe (create-blank, onboarding-start, time buckets), prints PROBE-TALLY lines and the
 *   lost-tap shots; the probe adds no retap that could hide a lost tap.
 * - B62: ios-stress.sh repeats flow 14 and prints "flow 14: N/M"; after 20 of 20 there, flow 14 runs in
 *   ios-e2e.sh's gating core run (no separate step) and the named gates are unchanged.
 * - B62 follow-up: when the core run fails (flow 14 failed once in its first gating run, acc191c, with
 *   the "Open" alert tapped and no screen shown), ios-link-log.sh prints the simulator log lines about
 *   URL opening and screen presentation, without the XCTest driver's noise; ios-stress.sh does the same
 *   for a failed flow 14 round.
 * - IOS-GATES (N3+N4, 2026-12-18): Hebrew 07 gates (hebrew-07; its one retry kept, a pass on the retry
 *   prints ::warning::, as hebrew-android.sh does); selftest-ios.sh gates the app's report
 *   (selftest-report) and, only where ffmpeg is available, the host check (selftest-host-check); without
 *   ffmpeg the check DID NOT RUN, with a ::warning:: and a marker that keeps that gate out of the run.
 * - N7: the Hebrew core flows 01, 06, 10 and 15 run in ONE Maestro run (files in the old order, so the
 *   state carried between them is the same) and each gate (hebrew-<flow>) is read from its JUnit report.
 * - N5: 06-paywall-links' two waits for the browser to cover the paywall are 35 s on iOS only (measured
 *   16.9 s), through env BROWSER_WAIT_MS; Android, where the flow gates, keeps the 15 s default.
 * The behaviour checks run the scripts against fake Maestro output (and a fake `maestro` on PATH).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const yaml = require('js-yaml');

const REPO = path.resolve(__dirname, '..', '..', '..');
const SCRIPTS = path.join(REPO, '.github', 'scripts');
const read = (rel) => fs.readFileSync(path.join(REPO, rel), 'utf8');
const code = (text) => text.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
// A valid 1x1 PNG, so ImageMagick (when installed) converts it like a real screenshot.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

let tmp;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ios-e2e-scripts-'));
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

function put(rel, content) {
  const p = path.join(tmp, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
  return p;
}
const shotsIn = (out) => [...out.matchAll(/^=== SHOT-BEGIN (.*)$/gm)].map((m) => path.basename(m[1]));

describe('ios-e2e.sh (B86 AX5, B108 home screen)', () => {
  const text = read('.github/scripts/ios-e2e.sh');
  const body = code(text);

  it('sets AX5 for the large text tour, prints the applied size, and resets to large after the tour', () => {
    expect(body).toContain('AX5=accessibility-extra-extra-extra-large');
    expect(body).toContain('xcrun simctl ui "$UDID" content_size "$AX5"');
    expect(body).not.toMatch(/content_size accessibility-extra-large\b/);
    const set = body.indexOf('content_size "$AX5"');
    const tour = body.indexOf('run_tour bigfont');
    const reset = body.indexOf('xcrun simctl ui "$UDID" content_size large');
    expect(set).toBeGreaterThan(-1);
    expect(tour).toBeGreaterThan(set);
    expect(reset).toBeGreaterThan(tour);
    // The applied size is read back and a mismatch is a warning, never an exit.
    expect(body).toMatch(/NOW_SIZE=\$\(xcrun simctl ui "\$UDID" content_size /);
    expect(body).toMatch(/\[ "\$NOW_SIZE" = "\$AX5" \] \|\| echo "::warning::/);
  });

  it('takes the B108 home-screen shots in light and dark after the text size reset, and prints them', () => {
    const reset = body.indexOf('xcrun simctl ui "$UDID" content_size large');
    const b108 = body.indexOf('B108: app icon on the home screen');
    const hebrew = body.indexOf('--- Hebrew / RTL (07)');
    expect(b108).toBeGreaterThan(reset);
    expect(hebrew).toBeGreaterThan(b108);
    const section = body.slice(b108, hebrew);
    expect(section).toContain('xcrun simctl terminate "$UDID" "$BUNDLE" ||');
    expect(section).toContain('for mode in light dark; do');
    expect(section).toContain('screenshot "e2e-ios/b108/b108-ios-home-$mode.png" ||');
    expect(section).toContain('xcrun simctl ui "$UDID" appearance light ||');
    expect(section).toContain("print-failure-shots.sh e2e-ios/b108 'b108-ios-home-*.png'");
    // Report only: nothing in the section can end the script or touch a gate.
    expect(section).not.toMatch(/\bexit\b|e2e-ios\/gates|CODE=/);
  });

  it('runs flow 14 in the gating core run (B62: 20 of 20 in promptly-ios-stress) and gives it no gate of its own', () => {
    expect(body).toContain('GATES="selftest-flow16 selftest-report new-flows hebrew-07 hebrew-01-first-run hebrew-06-paywall hebrew-10-ai-hidden hebrew-15-settings-persist ipad-flow20"');
    const core = body.split('\n').filter((l) => /maestro\b.*\btest\b.*\s\.maestro\/\s.*--exclude-tags/.test(l));
    expect(core.length).toBeGreaterThan(0);
    const { tags } = yaml.loadAll(read('promptly/.maestro/14-deep-links.yaml'))[0];
    expect(tags).toContain('core');
    expect(tags).not.toContain('ios-flaky');
    // Not excluded from the core run by any tag it carries.
    for (const l of core) {
      const excluded = l.match(/--exclude-tags ([^ ]+)/)[1].split(',');
      for (const t of tags) expect(excluded).not.toContain(t);
    }
    // No second, non-gating run of the same flow.
    expect(body).not.toContain('.maestro/14-deep-links.yaml');
    expect(body).not.toMatch(/gates\/[^ ]*14/);
  });

  it('gates iPad flow 20 (B49): both orientations, no retry, and a missing iPad simulator fails the gate', () => {
    const start = body.indexOf('--- iPad flow 20');
    const end = body.indexOf('xcrun simctl shutdown "$IPAD"');
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const section = body.slice(start, end);
    expect(section).toContain('for o in portrait:PORTRAIT landscape:LANDSCAPE_LEFT; do');
    expect(section).toContain('IPAD_CODE=1');
    expect(section).not.toMatch(/--retry|retry=|\bfor attempt\b/i);
    expect(section).not.toContain('non-gating');
    // The gate file holds the loop's result and is written after both orientations ran.
    const write = section.indexOf('echo "$IPAD_CODE" > e2e-ios/gates/ipad-flow20');
    expect(write).toBeGreaterThan(section.indexOf('done'));
    // The gates directory exists before the iPad block, and only the core exit or the gate list decides.
    expect(body.indexOf('mkdir -p e2e-ios/gates')).toBeGreaterThan(-1);
    expect(body.indexOf('mkdir -p e2e-ios/gates')).toBeLessThan(body.indexOf('--- iPad flow 20'));
    // No iPad simulator: an error, and no gate file, so the gate reads DID NOT RUN.
    const noIpad = body.slice(end);
    expect(noIpad).toMatch(/echo "::error::no '\$IOS_SIM_IPAD' simulator/);
    expect(body).toContain('--results ipad:gating:e2e-ios/ipad/flow20-results.txt');
  });

  it('prints the URL and presentation log lines when the core run fails, and keeps XCTest noise out of the app log', () => {
    const lines = code(body).split('\n');
    const exitLine = lines.findIndex((l) => l.includes('echo "core flows exit: $CODE"'));
    expect(exitLine).toBeGreaterThan(-1);
    const linkLog = lines.findIndex((l) => l.includes('ios-link-log.sh "$UDID" "$LOG_START"'));
    expect(linkLog).toBeGreaterThan(exitLine);
    expect(lines[linkLog]).toMatch(/\[ "\$CODE" = 0 \] \|\|/);
    // The end-of-run app log drops the driver's "(error: (null))" lines, which filled its 80-line tail.
    const appLog = lines.find((l) => /log show --start "\$LOG_START" --predicate 'process == "Promptly"'/.test(l));
    expect(appLog).toMatch(/grep -v 'com\.apple\.dt\.xctest' \| grep -i -E 'error\|fault\|exception\|crash'/);
  });
});

describe('flow 14 failure probe (B62 follow-up)', () => {
  const [head, steps] = yaml.loadAll(read('promptly/.maestro/14-deep-links.yaml'));

  it('marks the flow done only at its very end, after resetting the mark at its start', () => {
    expect(steps[0]).toEqual({ evalScript: '${output.flow14Done = false}' });
    expect(steps[steps.length - 1]).toEqual({ evalScript: '${output.flow14Done = true}' });
  });

  it('after a failure only, opens the Create sheet and screenshots it, with every step optional', () => {
    const probe = head.onFlowComplete.find((c) => c.runFlow && c.runFlow.when);
    expect(probe.runFlow.when).toEqual({ true: '${output.flow14Done !== true}' });
    const cmds = probe.runFlow.commands;
    const shots = cmds.filter((c) => c.takeScreenshot).map((c) => c.takeScreenshot);
    // Names print-failure-shots.sh prints: screenshot-*.png under an out dir.
    expect(shots).toEqual(['e2e/out/screenshot-14-probe-1-after-failure', 'e2e/out/screenshot-14-probe-2-create', 'e2e/out/screenshot-14-probe-3-late']);
    const tap = cmds.find((c) => c.tapOn);
    expect(tap.tapOn).toEqual({ id: 'home-create', optional: true });
    const waits = cmds.filter((c) => c.extendedWaitUntil).map((c) => c.extendedWaitUntil);
    expect(waits[0]).toMatchObject({ visible: { id: 'create-blank' }, optional: true });
    // Then a plain 10 s pause before the late screenshot.
    expect(waits[1]).toEqual({ visible: { id: 'maestro-wait-never-present' }, timeout: 10000, optional: true });
    for (const c of cmds) {
      const [name, arg] = Object.entries(c)[0];
      if (['tapOn', 'extendedWaitUntil', 'assertVisible'].includes(name)) expect(arg.optional).toBe(true);
    }
    // The existing alert clean-up stays first.
    expect(head.onFlowComplete[0]).toEqual({ tapOn: { text: 'Open', optional: true } });
  });
});

describe('late iOS link alert (B62, stress run 49437208539)', () => {
  // Round 1: no 'Open in "Promptly"?' alert within 30 s of openLink; round 2: that alert came up minutes
  // later over the next launch, and Open then delivered the URL (SpringBoard UIOpenURLAction).
  const iosBranch = (file) => {
    const steps = yaml.loadAll(read(`promptly/.maestro/shared/${file}`))[1];
    return { steps, ios: steps.find((c) => c.runFlow && c.runFlow.when && c.runFlow.when.platform === 'iOS').runFlow.commands };
  };
  const flat = (cmds) => cmds.flatMap((c) => [c, ...(c.runFlow ? flat(c.runFlow.commands) : []), ...(c.repeat ? flat(c.repeat.commands) : [])]);

  it.each(['open-link.yaml', 'open-link-id.yaml'])('%s asks again once, only when no alert ever showed', (file) => {
    const { steps, ios } = iosBranch(file);
    expect(steps[0]).toEqual({ evalScript: '${output.linkAlertSeen = false}' });
    expect(steps[1]).toEqual({ evalScript: '${output.linkRerequests = 0}' });
    expect(steps[2]).toEqual({ openLink: '${LINK}' });
    const all = flat(ios);
    // Open is tapped only when it is there, and seeing it is recorded.
    const tapBlock = all.find((c) => c.runFlow && c.runFlow.when && c.runFlow.when.visible && c.runFlow.when.visible.text === 'Open');
    expect(tapBlock.runFlow.commands[0]).toEqual({ evalScript: '${output.linkAlertSeen = true}' });
    expect(tapBlock.runFlow.commands[1]).toEqual({ tapOn: { text: 'Open', optional: true } });
    const again = all.find((c) => c.runFlow && c.runFlow.when && c.runFlow.when.true && String(c.runFlow.when.true).includes('linkRerequests'));
    expect(again.runFlow.when.true).toBe('${output.linkAlertSeen !== true && output.linkRerequests < 1}');
    // Not when the expected screen is already there.
    expect(again.runFlow.when.notVisible).toEqual(file === 'open-link.yaml' ? '${EXPECT}' : { id: '${EXPECT_ID}' });
    expect(again.runFlow.commands).toEqual([
      { evalScript: '${output.linkRerequests = output.linkRerequests + 1}' },
      { takeScreenshot: 'e2e/out/link-rerequested' },
      { openLink: '${LINK}' },
    ]);
    // One openLink before the loop and one inside the guarded block: nothing else re-opens the link.
    expect(flat(steps).filter((c) => c.openLink).length).toBe(2);
    // The final wait still decides pass or fail.
    expect(steps[steps.length - 1].extendedWaitUntil.timeout).toBe(20000);
    expect(steps[steps.length - 1].extendedWaitUntil.optional).toBeUndefined();
  });

  it('launch.yaml cancels (never confirms) a late link alert left over from an earlier flow, on iOS', () => {
    const steps = yaml.loadAll(read('promptly/.maestro/shared/launch.yaml'))[1];
    const block = steps.find((c) => c.runFlow && c.runFlow.when && c.runFlow.when.visible && /Open in/.test(String(c.runFlow.when.visible.text)));
    expect(block.runFlow.when).toEqual({ platform: 'iOS', visible: { text: 'Open in .Promptly.\\?' } });
    expect(block.runFlow.commands).toEqual([{ takeScreenshot: 'e2e/out/late-link-alert-cancelled' }, { tapOn: { text: 'Cancel' } }]);
    const launches = steps.map((c, i) => (c.runFlow && JSON.stringify(c.runFlow.commands).includes('launchApp') ? i : -1)).filter((i) => i >= 0);
    expect(steps.indexOf(block)).toBeGreaterThan(Math.max(...launches));
  });

  it('ios-e2e.sh warns and ios-stress.sh reports how often either happened', () => {
    for (const f of ['ios-e2e.sh', 'ios-stress.sh']) {
      const sh = code(read(`.github/scripts/${f}`));
      expect(sh).toMatch(/find [^\n]*-name 'link-rerequested\*\.png'/);
      expect(sh).toMatch(/find [^\n]*-name 'late-link-alert-cancelled\*\.png'/);
    }
    expect(code(read('.github/scripts/ios-e2e.sh'))).toMatch(/::warning::[^\n]*late iOS link alert/);
  });
});

describe('ios-link-log.sh (B62 follow-up)', () => {
  const SCRIPT = path.join(SCRIPTS, 'ios-link-log.sh');
  function fakeXcrun() {
    put(
      'bin/xcrun',
      `#!/bin/sh
echo "$*" > "$XCRUN_ARGS"
cat <<'EOF'
2026-12-14 23:57:30.1 Df Promptly[1:2] [com.apple.dt.xctest:Default] Received request to open url query (error: (null))
2026-12-14 23:57:31.2 Df SpringBoard[3:4] [com.apple.SpringBoard:Application] Opening URL promptly://export/does-not-exist for app.promptly.placeholder
2026-12-14 23:57:31.9 E  Promptly[1:2] (UIKitCore) Attempt to present <RNSScreen: 0x1> on <UIViewController: 0x2> which is already presenting
2026-12-14 23:57:31.95 I  Promptly[1:2] [com.facebook.react.log:native] Sending \`url\` with no listeners registered.
2026-12-14 23:57:31.96 Df Promptly[1:2] (UIKitCore) Attempt to present while a presentation is in progress
2026-12-14 23:57:31.97 Df Promptly[1:2] [RNScreens] modal update skipped
2026-12-14 23:57:32.0 Df Promptly[1:2] (Promptly) loaded fonts
EOF
`,
    );
    fs.chmodSync(path.join(tmp, 'bin/xcrun'), 0o755);
    return { ...process.env, PATH: `${path.join(tmp, 'bin')}:${process.env.PATH}`, XCRUN_ARGS: path.join(tmp, 'args') };
  }

  it('reads the simulator log from the given start, and prints URL and presentation lines only', () => {
    const env = fakeXcrun();
    const r = spawnSync('sh', [SCRIPT, 'UDID-1', '2026-12-14 23:37:14'], { encoding: 'utf8', env });
    expect(r.status).toBe(0);
    const args = fs.readFileSync(path.join(tmp, 'args'), 'utf8');
    expect(args).toContain('simctl spawn UDID-1 log show --info --start 2026-12-14 23:37:14');
    expect(args).toMatch(/process == "Promptly"/);
    expect(args).toMatch(/process == "SpringBoard"/);
    // RCTLogWarn and UIKit warnings can be logged at info level: log show needs --info to include them.
    expect(args).toContain('--info');
    expect(r.stdout).toContain('Opening URL promptly://export/does-not-exist');
    expect(r.stdout).toContain('Attempt to present <RNSScreen');
    expect(r.stdout).toContain('with no listeners registered');
    expect(r.stdout).toContain('while a presentation is in progress');
    expect(r.stdout).toContain('[RNScreens] modal update skipped');
    expect(r.stdout).not.toContain('com.apple.dt.xctest');
    expect(r.stdout).not.toContain('loaded fonts');
  });

  it('exits 0 with a note when there is no xcrun (not a macOS runner)', () => {
    const r = spawnSync('sh', [SCRIPT, 'UDID-1', '2026-12-14 23:37:14'], {
      encoding: 'utf8',
      env: { ...process.env, PATH: '/nonexistent:/bin:/usr/bin'.split(':').filter((d) => !fs.existsSync(path.join(d, 'xcrun'))).join(':') },
    });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('no xcrun');
  });
});

describe('ios-navtrace.sh (B62: live navigation trace)', () => {
  const SCRIPT = path.join(SCRIPTS, 'ios-navtrace.sh');
  // `log stream` prints the trace lines and keeps running until stopped; `log show` (the fallback) prints
  // what STORED holds; `log config` is recorded.
  function fakeXcrun({ stream = true } = {}) {
    put(
      'bin/xcrun',
      `#!/bin/sh
echo "$*" >> "$XCRUN_ARGS"
case "$*" in
  *"log stream"*)
    echo 'Filtering the log data using "process == \\"Promptly\\" AND composedMessage CONTAINS \\"[navtrace]\\""'
    if [ "$STREAM" = 1 ]; then cat "$TRACE"; fi
    exec sleep 30 ;;
  *"log show"*) cat "$TRACE" ;;
esac
`,
    );
    fs.chmodSync(path.join(tmp, 'bin/xcrun'), 0o755);
    const lines = [
      '07:20:01.0 I  Promptly[1:2] [com.facebook.react.log:javascript] [navtrace] boot',
      '07:40:30.0 I  Promptly[1:2] [com.facebook.react.log:javascript] [navtrace] appstate active',
      '07:40:30.1 I  Promptly[1:2] [com.facebook.react.log:javascript] [navtrace] state index',
      '07:40:48.7 I  Promptly[1:2] [com.facebook.react.log:javascript] [navtrace] appstate active',
      '07:40:48.7 I  Promptly[1:2] [com.facebook.react.log:javascript] [navtrace] url export',
      '07:40:48.8 I  Promptly[1:2] [com.facebook.react.log:javascript] [navtrace] state index,export/[id]',
      '07:40:48.9 I  Promptly[1:2] [com.facebook.react.log:javascript] [navtrace] transition-start export/[id] closing=false',
      '07:41:20.0 I  Promptly[1:2] [com.facebook.react.log:javascript] [navtrace] transition-end export/[id] closing=false',
    ];
    put('trace.txt', lines.join('\n') + '\n');
    return {
      ...process.env,
      PATH: `${path.join(tmp, 'bin')}:${process.env.PATH}`,
      XCRUN_ARGS: path.join(tmp, 'args'),
      TRACE: path.join(tmp, 'trace.txt'),
      STREAM: stream ? '1' : '0',
    };
  }
  const run = (env, ...args) => spawnSync('sh', [SCRIPT, ...args], { encoding: 'utf8', env, cwd: tmp });

  it('streams the Promptly [navtrace] lines at info level, stops the stream, and counts lines and app starts (not the stream header)', () => {
    const env = fakeXcrun();
    const file = path.join(tmp, 'nav.log');
    expect(run(env, 'start', 'UDID-1', file).status).toBe(0);
    const pid = Number(fs.readFileSync(`${file}.pid`, 'utf8'));
    spawnSync('sleep', ['0.5']);
    const stop = run(env, 'stop', file);
    expect(stop.status).toBe(0);
    expect(stop.stdout).toContain('navtrace: 8 line(s) captured, 1 app start(s)');
    expect(fs.existsSync(`${file}.pid`)).toBe(false);
    // The stream is gone (a zombie waiting for its reaper counts as gone).
    const stat = spawnSync('ps', ['-o', 'stat=', '-p', String(pid)], { encoding: 'utf8' }).stdout.trim();
    expect(stat === '' || stat.startsWith('Z')).toBe(true);
    const args = fs.readFileSync(path.join(tmp, 'args'), 'utf8');
    expect(args).toMatch(/simctl spawn UDID-1 log stream --level info --style compact --predicate process == "Promptly" AND eventMessage CONTAINS "\[navtrace\]"/);
    expect(args).toContain('log config --subsystem com.facebook.react.log --mode level:info,persist:info');
  });

  it('prints the trace from a few lines before the last export link through the late transition end', () => {
    const env = fakeXcrun();
    const file = path.join(tmp, 'nav.log');
    fs.copyFileSync(path.join(tmp, 'trace.txt'), file);
    const r = run(env, 'show', file, 'UDID-1', '2026-12-15 07:19:16');
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('--- navigation trace (B62)');
    for (const l of ['url export', 'state index,export/[id]', 'transition-start export/[id]', 'transition-end export/[id]']) {
      expect(r.stdout).toContain(`[navtrace] ${l}`);
    }
    // The streamed file had the lines: no fallback read of the stored log.
    expect(fs.existsSync(path.join(tmp, 'args')) && fs.readFileSync(path.join(tmp, 'args'), 'utf8').includes('log show')).toBe(false);
  });

  it('falls back to the stored log when nothing was streamed, and says so', () => {
    const env = fakeXcrun({ stream: false });
    const file = path.join(tmp, 'nav.log');
    fs.writeFileSync(file, '');
    const r = run(env, 'show', file, 'UDID-1', '2026-12-15 07:19:16');
    expect(r.stdout).toContain('nothing streamed; reading the stored log since 2026-12-15 07:19:16');
    expect(fs.readFileSync(path.join(tmp, 'args'), 'utf8')).toMatch(/log show --info --start 2026-12-15 07:19:16 --style compact --predicate process == "Promptly"/);
    expect(r.stdout).toContain('[navtrace] url export');
  });

  it('says when no export link is in the trace, and exits 0 without xcrun', () => {
    const env = fakeXcrun();
    const file = path.join(tmp, 'nav.log');
    fs.writeFileSync(file, '1 I  Promptly [navtrace] boot\n2 I  Promptly [navtrace] state index\n');
    expect(run(env, 'show', file, 'UDID-1', 'x').stdout).toContain('(no export link or export route in the trace');
    const noX = { ...process.env, PATH: '/nonexistent:/bin:/usr/bin'.split(':').filter((d) => !fs.existsSync(path.join(d, 'xcrun'))).join(':') };
    const r = spawnSync('sh', [SCRIPT, 'start', 'UDID-1', path.join(tmp, 'n2.log')], { encoding: 'utf8', env: noX });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('no xcrun');
    expect(spawnSync('sh', [SCRIPT, 'stop', path.join(tmp, 'n2.log')], { encoding: 'utf8', env: noX }).stdout).toContain('navtrace: 0 line(s) captured, 0 app start(s)');
  });

  it('ios-e2e.sh captures around the core run and prints the trace only when the core run failed', () => {
    const lines = code(read('.github/scripts/ios-e2e.sh')).split('\n');
    const at = (re) => lines.findIndex((l) => re.test(l));
    const start = at(/ios-navtrace\.sh start "\$UDID" e2e-ios\/navtrace\.log/);
    const core = at(/maestro --device "\$UDID" test \.maestro\/ --exclude-tags/);
    const stop = at(/ios-navtrace\.sh stop e2e-ios\/navtrace\.log/);
    const exit = at(/echo "core flows exit: \$CODE"/);
    const show = at(/\[ "\$CODE" = 0 \] \|\| sh \.\.\/\.github\/scripts\/ios-navtrace\.sh show e2e-ios\/navtrace\.log "\$UDID" "\$LOG_START"/);
    expect([start, core, stop, exit, show].every((i) => i >= 0)).toBe(true);
    expect(start).toBeLessThan(core);
    expect(stop).toBeGreaterThan(core);
    expect(stop).toBeLessThan(exit);
    expect(show).toBeGreaterThan(exit);
  });
});

describe('print-failure-shots.sh name-pattern mode', () => {
  const SCRIPT = path.join(SCRIPTS, 'print-failure-shots.sh');
  const run = (...args) => spawnSync('sh', [SCRIPT, ...args], { encoding: 'utf8', cwd: tmp });

  it('prints only the files matching the pattern, capped by the third argument', () => {
    for (const n of ['lost-immediate-settings-1', 'lost-immediate-settings-2', 'lost2-back-settings-3', 'tally-immediate-settings-n3']) put(`probe/${n}.png`, PNG);
    const all = run(path.join(tmp, 'probe'), 'lost*-*.png');
    expect(all.status).toBe(0);
    expect(shotsIn(all.stdout)).toEqual(['lost-immediate-settings-1.png', 'lost-immediate-settings-2.png', 'lost2-back-settings-3.png']);
    expect(all.stdout).toMatch(/=== SHOT-BEGIN .*\n[A-Za-z0-9+/=]+\n=== SHOT-END/);
    expect(shotsIn(run(path.join(tmp, 'probe'), 'lost*-*.png', '2').stdout)).toHaveLength(2);
  });

  it('without a pattern, still prints only failure screenshots (so the B108 shots are not printed twice)', () => {
    put('e2e-ios/b108/b108-ios-home-light.png', PNG);
    put('e2e-ios/out/screenshot-❌-1-(flow).png', PNG);
    put('e2e-ios/launch.png', PNG);
    const r = run(path.join(tmp, 'e2e-ios'));
    expect(r.status).toBe(0);
    expect(shotsIn(r.stdout)).toEqual(['screenshot-❌-1-(flow).png', 'launch.png']);
    expect(shotsIn(run(path.join(tmp, 'e2e-ios/b108'), 'b108-ios-home-*.png').stdout)).toEqual(['b108-ios-home-light.png']);
  });

  it('exits 0 and prints nothing for a missing directory', () => {
    const r = run(path.join(tmp, 'none'), '*.png');
    expect(r.status).toBe(0);
    expect(r.stdout).toBe('');
  });
});

describe('print-e2e-diagnostics.sh slow taps (B109)', () => {
  const SCRIPT = path.join(SCRIPTS, 'print-e2e-diagnostics.sh');
  const step = (name, ms, status = 'COMPLETED', args = { selector: { idRegex: 'home-settings' } }) => ({
    command: { [name]: args },
    metadata: { status, duration: ms },
  });

  it('flags tap steps over 10 s in a passed flow, and not fast taps or slow non-tap steps', () => {
    put(
      'debug/flow-a/commands-(01-first-run).json',
      JSON.stringify([
        step('launchAppCommand', 15000, 'COMPLETED', {}),
        step('tapOnElement', 12000),
        step('tapOnElement', 3000),
        step('assertConditionCommand', 20000, 'COMPLETED', {}),
        step('tapOnPointV2Command', 10000, 'COMPLETED', { point: '50%,50%' }),
      ]),
    );
    const r = spawnSync('sh', [SCRIPT, path.join(tmp, 'debug')], { encoding: 'utf8' });
    expect(r.status).toBe(0);
    const slow = r.stdout.split('\n').filter((l) => l.startsWith('=== SLOW-TAP'));
    expect(slow).toHaveLength(1);
    expect(slow[0]).toMatch(/^=== SLOW-TAP 12\.0s \(over 10 s\) step 2 COMPLETED tapOnElement .*home-settings.* in .*commands-\(01-first-run\)\.json$/);
    // A passed flow prints no failure section.
    expect(r.stdout).not.toContain('FLOW-FAILED');
  });

  it('flags slow taps in a failed flow too, next to its failure rows, and survives unreadable files', () => {
    put('debug/b/commands-(12-help).json', JSON.stringify([step('tapOnElement', 96400), step('scrollUntilVisible', 20300, 'FAILED', {})]));
    put('debug/c/commands-(bad).json', '{not json');
    const r = spawnSync('sh', [SCRIPT, path.join(tmp, 'debug')], { encoding: 'utf8' });
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/=== SLOW-TAP 96\.4s \(over 10 s\) step 1 COMPLETED tapOnElement/);
    expect(r.stdout).toContain('=== FLOW-FAILED');
    expect(r.stdout.indexOf('SLOW-TAP')).toBeLessThan(r.stdout.indexOf('FLOW-FAILED'));
  });

  it('flags a non-optional wait or scroll that used half its timeout or more, in a passed flow', () => {
    put(
      'out-new/2026-12-15_1/commands-(06-paywall-links).json',
      JSON.stringify([
        step('assertConditionCommand', 12500, 'COMPLETED', { condition: { notVisible: { idRegex: 'paywall-title' } }, timeout: '15000' }),
        step('assertConditionCommand', 7400, 'COMPLETED', { condition: { visible: { idRegex: 'paywall-privacy' } }, timeout: '15000' }),
        step('scrollUntilVisible', 19500, 'COMPLETED', { selector: { idRegex: 'prepare-safe-zone' }, direction: 'DOWN', timeout: '20000' }),
        step('assertConditionCommand', 10000, 'COMPLETED', { condition: { visible: { idRegex: 'never' } }, timeout: '10000', optional: true }),
        step('assertConditionCommand', 9000, 'COMPLETED', { condition: { visible: { idRegex: 'x' } } }),
        step('tapOnElement', 12000),
      ]),
    );
    const r = spawnSync('sh', [SCRIPT, path.join(tmp, 'out-new')], { encoding: 'utf8' });
    expect(r.status).toBe(0);
    const near = r.stdout.split('\n').filter((l) => l.startsWith('=== NEAR-TIMEOUT'));
    expect(near).toHaveLength(2);
    expect(near[0]).toMatch(/^=== NEAR-TIMEOUT 12\.5s of 15s \(83%\) step 1 COMPLETED assertConditionCommand .*paywall-title.* in .*commands-\(06-paywall-links\)\.json$/);
    expect(near[1]).toMatch(/^=== NEAR-TIMEOUT 19\.5s of 20s \(98%\) step 3 COMPLETED scrollUntilVisible .*prepare-safe-zone/);
    // A slow tap is still a SLOW-TAP, and its line is not a NEAR-TIMEOUT (taps carry no timeout).
    expect(r.stdout).toMatch(/=== SLOW-TAP 12\.0s \(over 10 s\) step 6/);
  });

  it('--timings-only prints the SLOW-TAP and NEAR-TIMEOUT lines and nothing else, even for a failed flow', () => {
    put(
      'out-new/2026-12-15_1/commands-(14-deep-links-not-found).json',
      JSON.stringify([
        step('tapOnElement', 11000),
        step('assertConditionCommand', 15000, 'FAILED', { condition: { visible: { idRegex: 'take-missing' } }, timeout: '15000' }),
      ]),
    );
    put('out-new/screenshot-❌-1-(flow).png', 'png');
    const r = spawnSync('sh', [SCRIPT, '--timings-only', path.join(tmp, 'out-new'), path.join(tmp, 'missing-dir')], { encoding: 'utf8' });
    expect(r.status).toBe(0);
    const lines = r.stdout.split('\n').filter(Boolean);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^=== SLOW-TAP 11\.0s/);
    expect(lines[1]).toMatch(/^=== NEAR-TIMEOUT 15\.0s of 15s \(100%\) step 2 FAILED assertConditionCommand/);
  });

  it('the e2e scripts print timings after the new flows pass (iOS and Android)', () => {
    const ios = code(read('.github/scripts/ios-e2e.sh'));
    const android = code(read('.github/scripts/android-e2e.sh'));
    const passIos = ios.indexOf('echo "new flows on iOS: PASS"');
    expect(ios.indexOf('print-e2e-diagnostics.sh --timings-only e2e-ios/out-new')).toBeGreaterThan(passIos);
    expect(ios.indexOf('print-e2e-diagnostics.sh --timings-only e2e-ios/out-new')).toBeLessThan(ios.indexOf('echo "new flows on iOS: FAIL (see the per-flow gate lines below)"'));
    const passAndroid = android.indexOf('echo "new flows: PASS"');
    expect(android.indexOf('print-e2e-diagnostics.sh --timings-only e2e/out-new')).toBeGreaterThan(passAndroid);
    expect(android.indexOf('print-e2e-diagnostics.sh --timings-only e2e/out-new')).toBeLessThan(android.indexOf('echo "new flows: FAIL (gating)"'));
  });

  it('gives ios-e2e a 120-minute job timeout, measured (the slowest of 15 runs took 105.4 min)', () => {
    const wf = yaml.load(read('.github/workflows/promptly-ci.yml'));
    expect(wf.jobs['ios-e2e']['timeout-minutes']).toBe(120);
  });

  it("the workflow comment on the ios-e2e step names the gates ios-e2e.sh's GATES list holds", () => {
    const text = read('.github/workflows/promptly-ci.yml');
    const at = text.indexOf('      - name: Run flows on iOS Simulator');
    const comment = text.slice(text.lastIndexOf('# Simulator', at), at);
    expect(comment).not.toMatch(/B45 gates \(Hebrew 01\/10\/15, flow 16's exit\)/);
    expect(comment).toMatch(/GATES list in ios-e2e\.sh: Hebrew 07\/01\/06\/10\/15/);
    for (const w of ['report line', 'host check', 'new flows', 'iPad flow 20']) expect(comment.replace(/\s+#\s*/g, ' ')).toContain(w);
  });

  it('iOS opens and closes Safari once before the new flows; 06-paywall-links waits 35 s for the browser on iOS only (N5)', () => {
    const lines = code(read('.github/scripts/ios-e2e.sh')).split('\n');
    const at = (re) => lines.findIndex((l) => re.test(l));
    const newRun = at(/maestro --device "\$UDID" test \.maestro\/ --include-tags new/);
    const open = at(/xcrun simctl openurl "\$UDID" "https:\/\/[^"]+\/terms\/"/);
    const close = at(/xcrun simctl terminate "\$UDID" com\.apple\.mobilesafari/);
    expect(open).toBeGreaterThan(at(/^if grep -qx '  - new' \.maestro\/\*\.yaml; then/));
    // The measured variant (3 of 3, Terms wait at most 12.9 s of 15); leaving Safari running took 25.5 s once.
    expect(close).toBeGreaterThan(open);
    expect(newRun).toBeGreaterThan(close);
    // No flow before the new flows opens Safari, so the warm-up is its first launch in the job.
    const flow = yaml.loadAll(read('promptly/.maestro/06-paywall-links.yaml'))[1];
    const waits = flow.filter((c) => c.extendedWaitUntil).map((c) => c.extendedWaitUntil);
    const linkWaits = waits.filter((w) => (w.visible || w.notVisible).id.startsWith('paywall-') && (w.visible || w.notVisible).id !== 'paywall-terms');
    expect(linkWaits).toHaveLength(4);
    // N5: only the two waits for the browser to cover the paywall (after the Terms and the Privacy tap)
    // are 35 s, about 2x the slowest measured pass (16.9 s on 60c82d3; 25.5 s with Safari left running),
    // and only on iOS: the flow reads BROWSER_WAIT_MS (default 15 s, verified with Maestro 2.13.0's JS
    // engine: '15000' unset, '35000' with -e), which only ios-e2e.sh's new-flows run sets. Android,
    // where the flow gates (new-flows) and no timings were measured, keeps 15 s.
    const cover = linkWaits.filter((w) => w.notVisible);
    expect(cover.map((w) => w.notVisible.id)).toEqual(['paywall-title', 'paywall-title']);
    for (const w of cover) expect(w.timeout).toBe("${typeof BROWSER_WAIT_MS !== 'undefined' ? BROWSER_WAIT_MS : '15000'}");
    expect(lines[newRun]).toContain(' -e BROWSER_WAIT_MS=35000 ');
    const androidNew = code(read('.github/scripts/android-e2e.sh')).split('\n').filter((l) => /--include-tags new/.test(l));
    expect(androidNew).toHaveLength(1);
    expect(androidNew[0]).not.toContain('BROWSER_WAIT_MS');
    expect(read('.github/scripts/hebrew-android.sh')).not.toContain('BROWSER_WAIT_MS');
    // The waits for the app to come back keep their 15 s.
    const back = linkWaits.filter((w) => w.visible);
    expect(back.map((w) => w.visible.id)).toEqual(['paywall-privacy', 'paywall-title']);
    for (const w of back) expect(w.timeout).toBe(15000);
    // Still measured, not gating on iOS, and still warmed up (until 5-6 runs stay under half of 35 s).
    expect(lines.some((l) => /junit-gate\.py e2e-ios\/junit\/new\.xml \.maestro new --non-gating 06-paywall-links$/.test(l))).toBe(true);
    // No retry was added to the flow.
    expect(read('promptly/.maestro/06-paywall-links.yaml')).not.toMatch(/\bretry\b/);
  });
});

describe('ios-tap-probe.yaml (B109)', () => {
  const docs = yaml.loadAll(read('promptly/.maestro/diag/ios-tap-probe.yaml'));
  const flow = docs[1];
  const all = [];
  const walk = (cmds) => {
    for (const c of cmds ?? []) {
      all.push(c);
      for (const v of Object.values(c)) if (v && typeof v === 'object' && Array.isArray(v.commands)) walk(v.commands);
    }
  };
  walk(flow);
  const taps = all.filter((c) => c.tapOn);

  it('supports the three targets and names a tally file with four time buckets', () => {
    const text = read('promptly/.maestro/diag/ios-tap-probe.yaml');
    for (const id of ['home-settings', 'create-blank', 'onboarding-start', 'appearance-system', 'editor-body']) expect(text).toContain(id);
    const tally = all.filter((c) => typeof c.takeScreenshot === 'string' && c.takeScreenshot.startsWith('probe/tally-'));
    expect(tally).toHaveLength(1);
    expect(tally[0].takeScreenshot).toBe(
      'probe/tally-${MODE}-${output.target}-n${output.n}-pre${output.pre}-t${output.t0}_${output.t1}_${output.t2}_${output.t3}-l${output.l0}_${output.l1}_${output.l2}_${output.l3}',
    );
  });

  it('adds no retap that could hide a lost tap', () => {
    // The tapped target once, home-create once (create sheet; a lost one is counted, never retapped),
    // and the original settings-only optional second tap, which runs after the loss was recorded.
    expect(taps.map((c) => c.tapOn.id)).toEqual(['home-create', '${output.tapId}', 'home-settings']);
    for (const c of taps) expect(c.tapOn.retryTapIfNoChange).not.toBe(true);
    expect(taps.filter((c) => c.tapOn.optional === true).map((c) => c.tapOn.id)).toEqual(['home-settings']);
    const lostBranch = all.find((c) => c.runFlow?.when?.notVisible?.id === '${output.expectId}');
    const cmds = lostBranch.runFlow.commands;
    const shot = cmds.findIndex((c) => String(c.takeScreenshot ?? '').startsWith('probe/lost-'));
    const second = cmds.findIndex((c) => c.runFlow?.commands?.some((x) => x.tapOn));
    expect(shot).toBeGreaterThan(-1);
    expect(second).toBeGreaterThan(shot);
    expect(cmds[second].runFlow.when.true).toBe("${output.target === 'settings'}");
    expect(all.some((c) => c.runFlow === '../shared/open-create.yaml' || c.runFlow?.file === '../shared/open-create.yaml')).toBe(false);
  });
});

describe('ios-stress.sh with a fake maestro (B109 probe, B62 flow 14)', () => {
  /** A copy of the scripts in a fake checkout, and a `maestro` that writes what the real one would. */
  function setup() {
    for (const f of ['ios-stress.sh', 'print-failure-shots.sh', 'print-e2e-diagnostics.sh', 'ios-link-log.sh', 'ios-navtrace.sh']) {
      put(`.github/scripts/${f}`, fs.readFileSync(path.join(SCRIPTS, f)));
    }
    put('promptly/.maestro/diag/ios-tap-probe.yaml', '');
    put('promptly/.maestro/14-deep-links.yaml', '');
    // Probe: one lost tap in the <3 s bucket for settings/immediate; create-blank/immediate never
    // finishes (no tally). Flow 14 fails its 2nd round. The suite passes 12-help.
    put(
      'bin/maestro',
      `#!/bin/bash
args="$*"
env_of() { echo "$args" | grep -o -E "\\b$1=[^ ]+" | head -n 1 | cut -d= -f2; }
if [[ "$args" == *ios-tap-probe.yaml* ]]; then
  M=$(env_of MODE); T=$(env_of TARGET); R=$(env_of ROUNDS)
  mkdir -p probe
  if [ "$T" = create-blank ]; then cp "$PNG_FIXTURE" "probe/lost-$M-home-create-1.png"; echo "boom"; exit 1; fi
  if [ "$M-$T" = immediate-settings ]; then
    cp "$PNG_FIXTURE" "probe/lost-$M-$T-2.png"
    cp "$PNG_FIXTURE" "probe/tally-$M-$T-n$R-pre0-t2_1_0_0-l1_0_0_0.png"
  else
    cp "$PNG_FIXTURE" "probe/tally-$M-$T-n$R-pre0-t0_$R""_0_0-l0_0_0_0.png"
  fi
  echo "Tap on id: home-settings... COMPLETED"
  exit 0
fi
if [[ "$args" == *14-deep-links.yaml* ]]; then
  n=$(cat .f14 2>/dev/null || echo 0); n=$((n + 1)); echo "$n" > .f14
  [ "$n" = 2 ] && { echo "Assert that id: x is visible... FAILED"; exit 1; }
  exit 0
fi
echo "[Passed] 12-help (10s)"
echo "1/1 Flows Passed in 10s"
exit 0
`,
    );
    fs.chmodSync(path.join(tmp, 'bin/maestro'), 0o755);
    put('bin/xcrun', '#!/bin/sh\necho "x SpringBoard[1:2] Opening URL promptly://export/does-not-exist (args: $*)"\n');
    fs.chmodSync(path.join(tmp, 'bin/xcrun'), 0o755);
    const png = put('fixture.png', PNG);
    return { PATH: `${path.join(tmp, 'bin')}:${process.env.PATH}`, PNG_FIXTURE: png, HOME: tmp };
  }

  it('prints PROBE-TALLY per run, the immediate total, lost-tap shots, and flow 14: N/M; exits 0', () => {
    const env = setup();
    const summary = path.join(tmp, 'summary.md');
    const r = spawnSync('bash', [path.join(tmp, '.github/scripts/ios-stress.sh'), 'UDID-1', '3', '1', '4'], {
      encoding: 'utf8',
      env: { ...env, GITHUB_STEP_SUMMARY: summary },
    });
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
    const out = r.stdout;
    expect(out).toContain('PROBE-TALLY mode=immediate target=settings rounds=3 taps=3 lost=1 home-create-lost=0');
    expect(out).toMatch(/taps per bucket \(source screen seen -> end of tap step; <3s 3-5s 5-10s >=10s\): 2 1 0 0/);
    expect(out).toContain('PROBE-TALLY mode=delayed target=settings rounds=3 taps=3 lost=0');
    expect(out).toContain('PROBE-TALLY mode=back target=settings rounds=3 taps=3 lost=0');
    expect(out).toContain('PROBE-TALLY mode=immediate target=create-blank none (the probe did not finish');
    expect(out).toContain('PROBE-TALLY mode=immediate target=onboarding-start rounds=3 taps=3 lost=0');
    expect(out).toContain('probe immediate settings: exit 0, lost first taps 1/3');
    expect(out).toContain('immediate-mode taps in this run: 6 ');
    // The lost-tap shots (and the lost home-create shot of the run that did not finish) are printed.
    expect(shotsIn(out)).toEqual(expect.arrayContaining(['lost-immediate-settings-2.png', 'lost-immediate-home-create-1.png']));
    expect(shotsIn(out).some((n) => n.startsWith('tally-'))).toBe(false);
    expect(out).toMatch(/flow 14 round 2: FAIL \(exit 1; navtrace: \d+ line\(s\) captured, \d+ app start\(s\)/);
    expect(out).toMatch(/flow 14 round 1: PASS \(navtrace: \d+ line\(s\) captured/);
    // A passing round 1 prints its trace too: the baseline a failed round's timing is read against.
    const round1 = out.slice(out.indexOf('flow 14 round 1: PASS'), out.indexOf('flow 14 round 2'));
    expect(round1).toContain('--- navigation trace (B62)');
    const round3 = out.slice(out.indexOf('flow 14 round 3'), out.indexOf('flow 14 round 4'));
    expect(round3).not.toContain('--- navigation trace (B62)');
    expect(out.slice(out.indexOf('flow 14 round 2: FAIL'), out.indexOf('flow 14 round 3'))).toContain('--- navigation trace (B62)');
    // The failed round's URL and presentation log lines, read from the round's own start.
    const round2 = out.slice(out.indexOf('flow 14 round 2: FAIL'), out.indexOf('flow 14 round 3'));
    expect(round2).toMatch(/Opening URL promptly:\/\/export\/does-not-exist \(args: simctl spawn UDID-1 log show --info --start \d{4}-\d\d-\d\d \d\d:\d\d:\d\d /);
    expect(out.match(/Opening URL promptly/g)).toHaveLength(1);
    expect(out).toMatch(/^flow 14: 3\/4 passed$/m);
    expect(out).toContain('suite round 1: exit 0');
    const md = fs.readFileSync(summary, 'utf8');
    expect(md).toContain('### Flow 14 (deep links) x 4: 3 passed (B62 needs 20/20)');
    expect(md).toContain('| immediate | settings | 3 | 1 | 2 / 1 / 0 / 0 | 1 / 0 / 0 / 0 |');
    expect(md).toContain('| immediate | create-blank | - | 0 | did not finish | - |');
    expect(md).toContain('| Flow | Passed | Failed |');
  });

  it('writes each part to the run summary when that part ends, so a job killed in part 3 keeps parts 1 and 2', () => {
    const env = setup();
    // The suite run kills the script itself (as the job's timeout would), before the suite finishes.
    put(
      'bin/maestro-suite-kill',
      `#!/bin/bash
[[ "$*" == *ios-tap-probe.yaml* || "$*" == *14-deep-links.yaml* ]] && exec "$(dirname "$0")/maestro.real" "$@"
kill -9 $PPID; exit 1
`,
    );
    fs.renameSync(path.join(tmp, 'bin/maestro'), path.join(tmp, 'bin/maestro.real'));
    fs.renameSync(path.join(tmp, 'bin/maestro-suite-kill'), path.join(tmp, 'bin/maestro'));
    fs.chmodSync(path.join(tmp, 'bin/maestro'), 0o755);
    const summary = path.join(tmp, 'summary.md');
    const r = spawnSync('bash', [path.join(tmp, '.github/scripts/ios-stress.sh'), 'UDID-1', '3', '1', '4'], {
      encoding: 'utf8',
      env: { ...env, GITHUB_STEP_SUMMARY: summary },
    });
    expect(r.signal).toBe('SIGKILL');
    const md = fs.readFileSync(summary, 'utf8');
    expect(md).toContain('### Tap probe (B109): 6 immediate-mode taps');
    expect(md).toContain('| immediate | settings | 3 | 1 | 2 / 1 / 0 / 0 | 1 / 0 / 0 / 0 |');
    expect(md).toContain('### Flow 14 (deep links) x 4: 3 passed (B62 needs 20/20)');
    expect(md).not.toContain('per-flow tally');
  });

  it('starts no new Maestro run after STRESS_DEADLINE, says what it skipped, and still exits 0', () => {
    const env = setup();
    const summary = path.join(tmp, 'summary.md');
    const r = spawnSync('bash', [path.join(tmp, '.github/scripts/ios-stress.sh'), 'UDID-1', '3', '2', '4'], {
      encoding: 'utf8',
      env: { ...env, GITHUB_STEP_SUMMARY: summary, STRESS_DEADLINE: String(Math.floor(Date.now() / 1000) - 1) },
    });
    expect(r.status).toBe(0);
    const out = r.stdout;
    expect(fs.existsSync(path.join(tmp, 'promptly/.f14'))).toBe(false);
    expect(out).not.toContain('PROBE-TALLY mode=');
    expect(out).toContain('time budget (STRESS_DEADLINE) used up: skipped probe immediate settings');
    expect(out).toMatch(/^flow 14: 0\/0 passed \(4 planned; time budget used up\)$/m);
    expect(out).toContain('time budget (STRESS_DEADLINE) used up: skipped suite rounds 1-2');
    const md = fs.readFileSync(summary, 'utf8');
    expect(md).toContain('### Flow 14 (deep links) x 0 of 4 planned (time budget used up): 0 passed (B62 needs 20/20)');
    expect(md).toContain('### iOS core suite x 0 of 2 planned (time budget used up): per-flow tally');
    // The deadline is optional: without it (the first test) nothing is skipped.
    expect(read('.github/scripts/ios-stress.sh')).toContain('DEADLINE=${STRESS_DEADLINE:-}');
  });

  it('gives the script a time budget well inside the job timeout, which stays at 180 minutes', () => {
    const wf = yaml.load(read('.github/workflows/promptly-ios-stress.yml'));
    expect(wf.jobs['ios-stress']['timeout-minutes']).toBe(180);
    const step = wf.jobs['ios-stress'].steps.find((s) => s.name === 'Stress on iOS Simulator');
    const m = step.run.match(/STRESS_DEADLINE=\$\(\( \$\(date \+%s\) \+ (\d+) \* 60 \)\)/);
    expect(m).not.toBeNull();
    // The longest single Maestro run measured so far is a 956 s probe run (49176160037): the last run
    // may start at the deadline, then the artifact upload still has to fit before minute 180.
    expect(Number(m[1])).toBeLessThanOrEqual(145);
    expect(step.run.indexOf('STRESS_DEADLINE=')).toBeLessThan(step.run.indexOf('xcrun simctl boot'));
  });

  // B109 needs 1,500 immediate taps; the default run gives 60 in about 39 min of probing, two fifths
  // of it on delayed/back pairs. STRESS_PROBE_RUNS picks the pairs for a run that only counts taps.
  it('runs only the probe pairs named in STRESS_PROBE_RUNS, in that order', () => {
    const env = setup();
    const r = spawnSync('bash', [path.join(tmp, '.github/scripts/ios-stress.sh'), 'UDID-1', '3', '0', '0'], {
      encoding: 'utf8',
      env: { ...env, STRESS_PROBE_RUNS: 'onboarding-start:immediate settings:immediate' },
    });
    expect(r.status).toBe(0);
    const tallies = r.stdout.split('\n').filter((l) => l.startsWith('PROBE-TALLY'));
    expect(tallies.map((l) => l.match(/mode=(\S+) target=(\S+)/).slice(1).join(':'))).toEqual(['immediate:onboarding-start', 'immediate:settings']);
    expect(r.stdout).toContain('probe runs: onboarding-start:immediate settings:immediate');
    expect(r.stdout).toContain('immediate-mode taps in this run: 6 ');
  });

  it('refuses an unknown probe pair without running it, and still runs the valid ones', () => {
    const env = setup();
    const r = spawnSync('bash', [path.join(tmp, '.github/scripts/ios-stress.sh'), 'UDID-1', '3', '0', '0'], {
      encoding: 'utf8',
      env: { ...env, STRESS_PROBE_RUNS: 'settings:sideways x;y:immediate settings:immediate' },
    });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('unknown probe run "settings:sideways" skipped');
    expect(r.stdout).toContain('unknown probe run "x;y:immediate" skipped');
    expect(r.stdout.split('\n').filter((l) => l.startsWith('PROBE-TALLY'))).toHaveLength(1);
  });

  it('defaults to the five probe pairs, and the workflow passes probe_runs through only after checking it', () => {
    expect(read('.github/scripts/ios-stress.sh')).toContain(
      'RUNS=${STRESS_PROBE_RUNS:-settings:immediate settings:delayed settings:back create-blank:immediate onboarding-start:immediate}',
    );
    const wf = yaml.load(read('.github/workflows/promptly-ios-stress.yml'));
    expect(wf.on.workflow_dispatch.inputs.probe_runs.default).toBe('');
    const step = wf.jobs['ios-stress'].steps.find((s) => s.name === 'Stress on iOS Simulator');
    expect(step.env.STRESS_PROBE_RUNS).toBe('${{ inputs.probe_runs }}');
    expect(step.run).toContain('[[ -z "$STRESS_PROBE_RUNS" || "$STRESS_PROBE_RUNS" =~ ^[a-z:\\ -]+$ ]]');
  });

  it('defaults to 20 flow 14 rounds, which the workflow passes as its 4th argument', () => {
    expect(read('.github/scripts/ios-stress.sh')).toContain('FLOW14=${4:-20}');
    const wf = yaml.load(read('.github/workflows/promptly-ios-stress.yml'));
    expect(wf.on.workflow_dispatch.inputs.flow14_rounds.default).toBe('20');
    const step = wf.jobs['ios-stress'].steps.find((s) => s.name === 'Stress on iOS Simulator');
    expect(step.env.FLOW14_ROUNDS).toBe("${{ inputs.flow14_rounds || '20' }}");
    expect(step.run).toContain('"$FLOW14_ROUNDS" =~ ^[0-9]+$');
    expect(step.run).toContain('bash .github/scripts/ios-stress.sh "$UDID" "$PROBE_ROUNDS" "$SUITE_ROUNDS" "$FLOW14_ROUNDS"');
    // A change to the probe still starts the stress workflow on a push (path filter).
    expect(wf.on.push.paths).toEqual(expect.arrayContaining(['.github/scripts/ios-stress.sh', 'promptly/.maestro/diag/**']));
  });
});

// A bin folder that holds only the fakes plus symlinks to the few real tools a script needs, so a real
// ffmpeg, brew or xcrun on this machine cannot leak into a check.
function sandboxBin(dir, tools, fakes) {
  fs.mkdirSync(dir, { recursive: true });
  for (const t of tools) {
    const real = ['/bin', '/usr/bin', '/usr/local/bin'].map((d) => path.join(d, t)).find((p) => fs.existsSync(p));
    if (real) fs.symlinkSync(real, path.join(dir, t));
  }
  for (const [name, body] of Object.entries(fakes)) {
    fs.writeFileSync(path.join(dir, name), `#!/bin/sh\n${body}\n`);
    fs.chmodSync(path.join(dir, name), 0o755);
  }
  return dir;
}

describe('selftest-ios.sh gates (IOS-GATES)', () => {
  const PASS_REPORT = 'media self-test (ios): PASS\nburnin: ok\n';
  const PASS_HOST = 'PASS host:mux: audio 0.00 s\nSKIP host:burnin: skipped by the app (iOS Simulator)\nhost check: PASS';

  // Runs selftest-ios.sh from a fake promptly/ with a fake maestro, xcrun and (verifier) python3.
  function runSelftest({ flowRc = 0, report = PASS_REPORT, ffmpeg = true, host = PASS_HOST, stale = null } = {}) {
    const work = path.join(tmp, 'promptly');
    fs.mkdirSync(path.join(work, '.maestro'), { recursive: true });
    fs.writeFileSync(path.join(work, '.maestro', '16-media-selftest.yaml'), 'appId: x\n---\n- launchApp\n');
    const container = path.join(tmp, 'container');
    fs.mkdirSync(path.join(container, 'Library', 'Caches', 'selftest'), { recursive: true });
    if (report !== null) fs.writeFileSync(path.join(container, 'Library', 'Caches', 'selftest', 'report.txt'), report);
    if (stale) put('promptly/e2e-ios/selftest/report.txt', stale);
    const fakes = {
      maestro: `exit ${flowRc}`,
      xcrun: `[ "$2" = get_app_container ] && echo "${container}"; exit 0`,
      // The only python3 call that can happen here is the host check (no crash report under HOME).
      python3: `printf '%s\\n' "$FAKE_HOST"`,
    };
    if (ffmpeg) fakes.ffmpeg = 'exit 0';
    const bin = sandboxBin(path.join(tmp, 'bin'), ['cat', 'cp', 'grep', 'tee', 'rm', 'mkdir', 'ls', 'head'], fakes);
    const r = spawnSync('/bin/sh', [path.join(SCRIPTS, 'selftest-ios.sh'), 'UDID-1'], {
      cwd: work,
      env: { PATH: bin, HOME: tmp, FAKE_HOST: host },
      encoding: 'utf8',
    });
    const gate = (g) => {
      const p = path.join(work, 'e2e-ios', 'gates', g);
      return fs.existsSync(p) ? fs.readFileSync(p, 'utf8').trim() : null;
    };
    const marker = fs.existsSync(path.join(work, 'e2e-ios', 'selftest', 'host-check-not-run'));
    return { r, gate, marker };
  }

  it('writes selftest-flow16, selftest-report and selftest-host-check as PASS when all three passed', () => {
    const { r, gate, marker } = runSelftest();
    expect(r.status).toBe(0);
    expect(gate('selftest-flow16')).toBe('0');
    expect(gate('selftest-report')).toBe('0');
    expect(gate('selftest-host-check')).toBe('0');
    expect(marker).toBe(false);
    expect(r.stdout).toContain('media self-test report (gating): PASS');
    expect(r.stdout).toContain('host check (gating): PASS');
    expect(r.stdout).not.toContain('::warning::');
  });

  it('fails the report gate on a FAIL report, a missing report, or only a stale one from an earlier run', () => {
    expect(runSelftest({ report: 'media self-test (ios): FAIL 2\n' }).gate('selftest-report')).toBe('1');
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.mkdirSync(tmp);
    expect(runSelftest({ report: null }).gate('selftest-report')).toBe('1');
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.mkdirSync(tmp);
    expect(runSelftest({ report: null, stale: PASS_REPORT }).gate('selftest-report')).toBe('1');
  });

  it('fails the report gate on an unfinished report (PASS so far, a step still running)', () => {
    const r = runSelftest({ report: 'media self-test (ios): PASS\nPASS input\nSKIP burnIn\n(running: mux)\n' });
    expect(r.gate('selftest-report')).toBe('1');
    expect(r.r.stdout).toContain('unfinished');
  });

  it('fails the host check gate when ffmpeg ran and the check did not pass; the flow gate keeps its own result', () => {
    const { r, gate } = runSelftest({ flowRc: 1, host: 'FAIL host:mux: no audio stream\nhost check: FAIL 1' });
    expect(r.status).toBe(0);
    expect(gate('selftest-flow16')).toBe('1');
    expect(gate('selftest-host-check')).toBe('1');
    expect(gate('selftest-report')).toBe('0');
    expect(r.stdout).toContain('host check (gating): FAIL');
  });

  it('without ffmpeg: a ::warning::, the check DID NOT RUN, no host gate file, a marker; the report still gates', () => {
    const { r, gate, marker } = runSelftest({ ffmpeg: false, report: 'media self-test (ios): FAIL 1\n' });
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/^::warning::media self-test \(ios\): ffmpeg is not available.*DID NOT RUN/m);
    expect(gate('selftest-host-check')).toBeNull();
    expect(marker).toBe(true);
    expect(gate('selftest-report')).toBe('1');
  });

  it('ios-e2e.sh expects selftest-host-check unless the marker says ffmpeg was missing, and reports the gap', () => {
    const lines = code(read('.github/scripts/ios-e2e.sh')).split('\n');
    const at = (re) => lines.findIndex((l) => re.test(l));
    const gates = lines.find((l) => /^GATES="/.test(l)).match(/^GATES="([^"]*)"/)[1].split(' ');
    expect(gates).toEqual(expect.arrayContaining(['selftest-flow16', 'selftest-report', 'hebrew-07']));
    // Not in the fixed list: added only when the check ran (a missing file then still reads DID NOT RUN).
    expect(gates).not.toContain('selftest-host-check');
    const selftest = at(/^sh \.\.\/\.github\/scripts\/selftest-ios\.sh "\$UDID"$/);
    const check = at(/^if \[ -f e2e-ios\/selftest\/host-check-not-run \]; then$/);
    const add = at(/^\s*GATES="\$GATES selftest-host-check"$/);
    expect(selftest).toBeGreaterThan(-1);
    expect(check).toBe(selftest + 1);
    expect(lines[check + 2]).toMatch(/^else$/);
    expect(add).toBe(check + 3);
    // Before the gates are read and before the summary gets their names.
    const loop = at(/^for g in \$GATES; do$/);
    expect(loop).toBeGreaterThan(add);
    expect(at(/--gates e2e-ios\/gates --gate-names "\$GATES"/)).toBeGreaterThan(loop);
    expect(lines.slice(loop).join('\n')).toMatch(/host-check-not-run[^\n]*\]; then\n\s*echo "  selftest-host-check: DID NOT RUN/);
  });
});

describe('Hebrew 07 and the Hebrew core flows on iOS (IOS-GATES, N7)', () => {
  const text = read('.github/scripts/ios-e2e.sh');
  const HE_CORE = ['01-first-run', '06-paywall', '10-ai-hidden', '15-settings-persist'];

  // The script's Hebrew section after the locale switch and reboot, run against a fake maestro: each call
  // is logged, exits with FAKE_RC_<n> and copies FAKE_JUNIT to its --output file.
  function runHebrew({ rcs = {}, junit = null } = {}) {
    const start = text.indexOf('mkdir -p e2e-ios/he');
    const end = text.indexOf('# B62: late iOS link alerts');
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const work = path.join(tmp, 'promptly');
    fs.mkdirSync(path.join(work, 'e2e-ios', 'junit'), { recursive: true });
    fs.symlinkSync(path.join(REPO, 'promptly', '.maestro'), path.join(work, '.maestro'));
    fs.symlinkSync(path.join(REPO, '.github'), path.join(tmp, '.github'));
    const section = put('section.sh', text.slice(start, end));
    const calls = path.join(tmp, 'calls.txt');
    const bin = path.join(tmp, 'fakebin');
    fs.mkdirSync(bin);
    const fake = (name, body) => {
      fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`);
      fs.chmodSync(path.join(bin, name), 0o755);
    };
    fake('maestro', [
      'echo "$*" >> "$FAKE_CALLS"',
      'n=$(wc -l < "$FAKE_CALLS" | tr -d " ")',
      'out=""; prev=""',
      'for a in "$@"; do [ "$prev" = "--output" ] && out="$a"; prev="$a"; done',
      'if [ -n "$out" ] && [ -n "$FAKE_JUNIT" ]; then cp "$FAKE_JUNIT" "$out"; fi',
      'eval "rc=\\${FAKE_RC_$n:-0}"',
      'exit "$rc"',
    ].join('\n'));
    fake('xcrun', 'exit 0');
    const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, UDID: 'UDID-1', FAKE_CALLS: calls, FAKE_JUNIT: junit ? put('fake-junit.xml', junit) : '' };
    for (const [n, rc] of Object.entries(rcs)) env[`FAKE_RC_${n}`] = String(rc);
    const r = spawnSync('bash', [section], { cwd: work, env, encoding: 'utf8' });
    const gate = (g) => {
      const p = path.join(work, 'e2e-ios', 'gates', g);
      return fs.existsSync(p) ? fs.readFileSync(p, 'utf8').trim() : null;
    };
    const callList = fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8').trim().split('\n') : [];
    return { r, gate, calls: callList };
  }
  const report = (cases) =>
    `<?xml version="1.0"?>\n<testsuites><testsuite name="t">${cases
      .map(([n, ok]) => `<testcase name="${n}" status="${ok ? 'SUCCESS' : 'ERROR'}">${ok ? '' : '<failure message="Element not found"/>'}</testcase>`)
      .join('')}</testsuite></testsuites>\n`;
  const allPass = report(HE_CORE.map((n) => [n, true]));

  it('gates 07 as PASS on a first-try pass, with no warning', () => {
    const { r, gate } = runHebrew({ junit: allPass });
    expect(r.stdout).toContain('Hebrew 07 on iOS: PASS');
    expect(r.stdout).not.toContain('::warning::');
    expect(gate('hebrew-07')).toBe('0');
  });

  it('keeps the one retry for 07; a pass on the retry passes the gate with a ::warning::', () => {
    const { r, gate, calls } = runHebrew({ rcs: { 1: 1 }, junit: allPass });
    expect(calls.filter((c) => c.includes('07-hebrew-rtl.yaml'))).toHaveLength(2);
    expect(r.stdout).toContain('Hebrew flow: retrying once');
    expect(r.stdout).toMatch(/^::warning::Hebrew flow 07 passed only on its retry/m);
    expect(r.stdout).toContain('Hebrew 07 on iOS: PASS');
    expect(gate('hebrew-07')).toBe('0');
  });

  it('fails the 07 gate after two failures (no third run), and the core flows still run', () => {
    const { r, gate, calls } = runHebrew({ rcs: { 1: 1, 2: 1 }, junit: allPass });
    expect(calls.filter((c) => c.includes('07-hebrew-rtl.yaml'))).toHaveLength(2);
    expect(r.stdout).toContain('Hebrew 07 on iOS: FAIL (gating)');
    expect(r.stdout).not.toContain('non-gating');
    expect(gate('hebrew-07')).toBe('1');
    for (const f of HE_CORE) expect(gate(`hebrew-${f}`)).toBe('0');
  });

  it('runs the four Hebrew core flows in ONE Maestro run, in the old order, with a JUnit report', () => {
    const { r, gate, calls } = runHebrew({ junit: allPass });
    const core = calls.filter((c) => !c.includes('07-hebrew-rtl.yaml'));
    expect(core).toHaveLength(1);
    const files = core[0].split(' ').filter((a) => a.endsWith('.yaml'));
    expect(files).toEqual(HE_CORE.map((f) => `.maestro/${f}.yaml`));
    expect(core[0]).toContain('--format junit --output e2e-ios/junit/he-core.xml');
    // No tag or folder run: either would lose the order (only 01 is a flowsOrder prefix of the four).
    expect(core[0]).not.toMatch(/--include-tags|\s\.maestro\/(\s|$)/);
    for (const f of HE_CORE) {
      expect(r.stdout).toContain(`Hebrew ${f} on iOS: PASS`);
      expect(gate(`hebrew-${f}`)).toBe('0');
    }
  });

  it('gates each core flow from its own JUnit result: a failed or missing flow fails only its gate', () => {
    const { r, gate } = runHebrew({ rcs: { 2: 1 }, junit: report([['01-first-run', true], ['06-paywall', false], ['10-ai-hidden', true]]) });
    expect(gate('hebrew-01-first-run')).toBe('0');
    expect(gate('hebrew-06-paywall')).toBe('1');
    expect(gate('hebrew-10-ai-hidden')).toBe('0');
    expect(gate('hebrew-15-settings-persist')).toBe('1');
    expect(r.stdout).toContain('Hebrew 06-paywall on iOS: FAIL (gating)');
    expect(r.stdout).toContain('15-settings-persist: MISSING (gating)');
  });

  it('fails every core gate when there is no report (Maestro never started)', () => {
    const { gate } = runHebrew({ rcs: { 2: 1 } });
    for (const f of HE_CORE) expect(gate(`hebrew-${f}`)).toBe('1');
  });

  it('tag he-core names exactly the four flows the run passes, and no folder run selects by it', () => {
    const tagged = fs
      .readdirSync(path.join(REPO, 'promptly', '.maestro'))
      .filter((f) => /^\d.*\.yaml$/.test(f))
      .filter((f) => (yaml.loadAll(read(`promptly/.maestro/${f}`))[0].tags || []).includes('he-core'))
      .map((f) => f.replace(/\.yaml$/, ''));
    expect(tagged.sort()).toEqual([...HE_CORE].sort());
    // Each keeps `core`, so the core runs still select them as before.
    for (const f of HE_CORE) expect(yaml.loadAll(read(`promptly/.maestro/${f}.yaml`))[0].tags).toContain('core');
    const ci = ['ios-e2e.sh', 'hebrew-android.sh', 'android-e2e.sh'].map((f) => code(read(`.github/scripts/${f}`))).join('\n');
    expect(ci).not.toMatch(/--(include|exclude)-tags [^\n]*he-core/);
    // junit-gate.py, given the real flow folder, expects these four for the tag.
    const r = spawnSync('python3', [path.join(SCRIPTS, 'junit-gate.py'), put('r.xml', allPass), path.join(REPO, 'promptly', '.maestro'), 'he-core'], { encoding: 'utf8' });
    expect(r.status).toBe(0);
    expect(r.stdout.trim().split('\n').sort()).toEqual(HE_CORE.map((f) => `${f}: PASS (gating)`).sort());
  });
});
