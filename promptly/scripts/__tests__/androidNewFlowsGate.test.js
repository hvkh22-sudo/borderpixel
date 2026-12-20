/**
 * B68 / B69 / B50 on Android: the flows tagged `new` gate android-e2e as one group (`new-flows`),
 * in the same step, order and state as the runs that promoted them (every Android run since each
 * flow's last change passed: 6 to 11 runs, see docs/plans/2026-12-13-e2e-gating-tally.md). No retry
 * is added. On iOS they gate as `new-flows` since 2026-12-16, read flow by flow from the JUnit report,
 * 06-paywall-links included since 2026-12-20 (N5, 6 runs in a row with its 35 s Safari waits under half): see iosE2eScripts.test.js.
 */
const fs = require('fs');
const path = require('path');

const REPO = path.resolve(__dirname, '..', '..', '..');
const read = (rel) => fs.readFileSync(path.join(REPO, rel), 'utf8');
const code = (text) => text.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');

describe('new flows gate android-e2e (Android only)', () => {
  const android = code(read('.github/scripts/android-e2e.sh'));
  const ios = code(read('.github/scripts/ios-e2e.sh'));

  it('lists new-flows among the gates and writes its gate from the new-flows step', () => {
    const gates = android.match(/^GATES="([^"]*)"/m)[1].split(' ');
    expect(gates).toContain('new-flows');
    // The step's Maestro exit decides the gate, pass or fail.
    expect(android).toMatch(/maestro test \.maestro\/ --include-tags new [^\n]*; then\n\s*echo "new flows: PASS"\n\s*gate new-flows 0/);
    expect(android).toMatch(/echo "new flows: FAIL \(gating\)"\n\s*gate new-flows 1/);
    // Still one run, no retry of the step.
    expect(android.match(/--include-tags new/g)).toHaveLength(1);
    expect(android).toContain('--junit new:gating:e2e/junit/new.xml');
    expect(android).not.toContain('new:non-gating');
  });

  it('keeps the new flows out of the core run, so they run in the state they were promoted in', () => {
    const core = android.split('\n').find((l) => /maestro test \.maestro\/ --exclude-tags/.test(l));
    expect(core.match(/--exclude-tags ([^ ]+)/)[1].split(',')).toContain('new');
  });

  it('gates every one of them on iOS flow by flow, 06-paywall-links included (N5)', () => {
    expect(ios).toContain('--junit new:gating:e2e-ios/junit/new.xml');
    expect(ios).toContain('junit-gate.py e2e-ios/junit/new.xml .maestro new\n');
    expect(ios).not.toMatch(/--non-gating/);
    expect(ios).not.toMatch(/gating-except/);
    expect(ios.match(/--include-tags new/g)).toHaveLength(1);
  });
});

describe('camera 05 and Hebrew 06 gate (promoted 2026-12-15)', () => {
  const android = code(read('.github/scripts/android-e2e.sh'));
  const hebrew = code(read('.github/scripts/hebrew-android.sh'));
  const ios = code(read('.github/scripts/ios-e2e.sh'));
  const gatesOf = (body) => body.match(/^GATES="([^"]*)"/m)[1].split(' ');

  it('lists the new gates on both platforms and keeps the earlier ones', () => {
    expect(gatesOf(android)).toEqual(expect.arrayContaining(['camera-03-record-timed', 'camera-04-captions', 'camera-05-export', 'camera-18-best-take', 'hebrew-06-paywall', 'new-flows']));
    expect(gatesOf(ios)).toEqual(expect.arrayContaining(['hebrew-01-first-run', 'hebrew-06-paywall', 'ipad-flow20']));
  });

  it('runs every camera flow and every Hebrew core flow as gating, with no flow left reported only', () => {
    expect(android).toContain('for f in 03-record-timed 04-captions 05-export 18-best-take; do\n  KIND=gating\n');
    expect(android).toContain('--junit camera:gating:e2e/junit/camera-05-export.xml');
    expect(android).not.toMatch(/camera:non-gating/);
    expect(hebrew).toContain('for f in 01-first-run 06-paywall 10-ai-hidden 15-settings-persist; do\n  KIND=gating\n');
    expect(ios).toContain('for f in 01-first-run 06-paywall 10-ai-hidden 15-settings-persist; do\n  KIND=gating\n');
    // The camera group keeps its single retry; the Hebrew core flows still have none.
    expect(android.match(/camera flow \$f: retrying once/g)).toHaveLength(1);
    expect(hebrew).not.toMatch(/retry[^\n]*06-paywall|06-paywall[^\n]*retry/);
  });

  it('prints the failing steps and the logcat around a failed Android Hebrew core flow, without retrying it', () => {
    const loop = hebrew.slice(hebrew.indexOf('for f in 01-first-run 06-paywall'), hebrew.indexOf('[ "$KIND" = gating ] && gate "hebrew-$f" "$RC"'));
    expect(loop).toContain('sh ../.github/scripts/print-e2e-diagnostics.sh e2e/out-he-core');
    expect(loop).toMatch(/grep -E "[^"]*ReactNativeJS[^"]*ANR in[^"]*"|grep -E "[^"]*ANR in[^"]*ReactNativeJS[^"]*" e2e\/logcat\.txt/);
    expect(loop).toContain('e2e/logcat.txt 2>/dev/null | tail -n 80 || true');
    expect(loop).not.toMatch(/retry/i);
  });

  it('writes each Hebrew gate from that flow: its exit on Android, its JUnit result on iOS (N7)', () => {
    expect(hebrew).toContain('[ "$KIND" = gating ] && gate "hebrew-$f" "$RC"');
    expect(ios).toContain('if [ "$KIND" = gating ]; then echo "$RC" > "e2e-ios/gates/hebrew-$f"; fi');
    // iOS runs the four flows in one Maestro run and reads each flow's result from its JUnit report.
    expect(ios).toContain('python3 ../.github/scripts/junit-gate.py e2e-ios/junit/he-core.xml .maestro he-core');
    expect(ios).toContain('grep -qxF "$f: PASS (gating)" e2e-ios/he/he-core-gate.txt');
  });
});
