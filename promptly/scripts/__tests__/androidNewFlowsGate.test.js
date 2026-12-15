/**
 * B68 / B69 / B50 on Android: the flows tagged `new` gate android-e2e as one group (`new-flows`),
 * in the same step, order and state as the runs that promoted them (every Android run since each
 * flow's last change passed: 6 to 11 runs, see docs/plans/2026-12-13-e2e-gating-tally.md). No retry
 * is added. On iOS they stay reported only (4 runs so far; 14-deep-links-not-found failed once).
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

  it('leaves iOS reporting them only', () => {
    expect(ios).toContain('--junit new:non-gating:e2e-ios/junit/new.xml');
    expect(ios).toContain('new flows on iOS: FAIL (non-gating)');
    expect(ios).not.toMatch(/gate[^\n]*new-flows/);
  });
});
