/**
 * B45 on iOS (2026-12-16): the flows tagged `new` gate ios-e2e as `new-flows`, read flow by flow from
 * Maestro's JUnit report by .github/scripts/junit-gate.py, with 06-paywall-links left non-gating
 * (Safari's open time took 11.4-13.3 s of its 15 s wait in 3 of 6 runs). The script runs against
 * temporary flow folders and reports; ios-e2e.sh is checked for where it writes the gate.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const REPO = path.resolve(__dirname, '..', '..', '..');
const GATE = path.join(REPO, '.github', 'scripts', 'junit-gate.py');
const read = (rel) => fs.readFileSync(path.join(REPO, rel), 'utf8');
const code = (text) => text.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');

const flow = (tags) => `appId: app.promptly.placeholder\n${tags.length ? `tags:\n${tags.map((t) => `  - ${t}`).join('\n')}\n` : ''}---\n- launchApp\n`;
const junit = (cases) =>
  `<?xml version="1.0"?>\n<testsuites><testsuite name="t">${cases
    .map(([name, result]) => `<testcase name="${name}">${result === 'FAIL' ? '<failure message="Element not found"/>' : result === 'ERROR' ? '<error message="crash"/>' : result === 'SKIP' ? '<skipped/>' : ''}</testcase>`)
    .join('')}</testsuite></testsuites>\n`;

function workspace() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'junit-gate-'));
  const flows = path.join(dir, '.maestro');
  fs.mkdirSync(flows);
  fs.writeFileSync(path.join(flows, 'config.yaml'), 'flows:\n  - "0*.yaml"\n  - "1*.yaml"\nexcludeTags:\n  - hebrew\n');
  fs.writeFileSync(path.join(flows, '01-first-run-checklist.yaml'), flow(['new']));
  fs.writeFileSync(path.join(flows, '06-paywall-links.yaml'), flow(['new']));
  fs.writeFileSync(path.join(flows, '13-take-retake-delete.yaml'), flow(['new', 'camera-free']));
  fs.writeFileSync(path.join(flows, '02-script-crud.yaml'), flow([])); // core flow, untagged
  fs.writeFileSync(path.join(flows, '07-hebrew-rtl.yaml'), flow(['hebrew']));
  fs.writeFileSync(path.join(flows, '20-ipad.yaml'), flow(['new'])); // outside the workspace globs
  fs.mkdirSync(path.join(flows, 'shared'));
  fs.writeFileSync(path.join(flows, 'shared', 'launch.yaml'), flow(['new']));
  return { dir, flows };
}

function gate(ws, cases, extra = ['--non-gating', '06-paywall-links']) {
  const report = path.join(ws.dir, 'new.xml');
  if (cases) fs.writeFileSync(report, junit(cases));
  return spawnSync('python3', [GATE, report, ws.flows, 'new', ...extra], { encoding: 'utf8' });
}

const ALL_PASS = [['01-first-run-checklist', 'PASS'], ['06-paywall-links', 'PASS'], ['13-take-retake-delete', 'PASS']];

describe('junit-gate.py', () => {
  it('passes when every flow tagged new that the workspace runs passed, and lists only those flows', () => {
    const r = gate(workspace(), ALL_PASS);
    expect(r.status).toBe(0);
    expect(r.stdout.trim().split('\n')).toEqual([
      '01-first-run-checklist: PASS (gating)',
      '06-paywall-links: PASS (non-gating)',
      '13-take-retake-delete: PASS (gating)',
    ]);
  });

  it('fails when a gating flow failed, errored or was skipped', () => {
    for (const bad of ['FAIL', 'ERROR', 'SKIP']) {
      const r = gate(workspace(), [['01-first-run-checklist', 'PASS'], ['06-paywall-links', 'PASS'], ['13-take-retake-delete', bad]]);
      expect(r.status).toBe(1);
      expect(r.stdout).toContain('13-take-retake-delete: FAIL (gating)');
    }
  });

  it('does not fail for the non-gating flow, and still prints its result', () => {
    const r = gate(workspace(), [['01-first-run-checklist', 'PASS'], ['06-paywall-links', 'FAIL'], ['13-take-retake-delete', 'PASS']]);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('06-paywall-links: FAIL (non-gating)');
  });

  it('fails when a gating flow has no testcase (Maestro stopped early)', () => {
    const r = gate(workspace(), [['01-first-run-checklist', 'PASS'], ['06-paywall-links', 'PASS']]);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('13-take-retake-delete: MISSING (gating)');
  });

  it('fails when the report is missing or unreadable', () => {
    const ws = workspace();
    const missing = gate(ws, null);
    expect(missing.status).toBe(1);
    expect(missing.stdout).toContain('missing or unreadable');
    fs.writeFileSync(path.join(ws.dir, 'new.xml'), '<testsuites><testcase');
    const broken = spawnSync('python3', [GATE, path.join(ws.dir, 'new.xml'), ws.flows, 'new'], { encoding: 'utf8' });
    expect(broken.status).toBe(1);
  });

  it('without --non-gating, every tagged flow gates', () => {
    const r = gate(workspace(), [['01-first-run-checklist', 'PASS'], ['06-paywall-links', 'FAIL'], ['13-take-retake-delete', 'PASS']], []);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('06-paywall-links: FAIL (gating)');
  });

  it('warns when --non-gating names no tagged flow (a renamed flow must not leave a stale exemption)', () => {
    const r = gate(workspace(), ALL_PASS, ['--non-gating', '06-paywall-link']);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('::warning::junit-gate: --non-gating names no flow tagged new: 06-paywall-link');
  });

  it('expects exactly the six flows tagged new in the real workspace', () => {
    const r = spawnSync('python3', [GATE, '/nonexistent.xml', path.join(REPO, 'promptly', '.maestro'), 'new', '--non-gating', '06-paywall-links'], { encoding: 'utf8' });
    const names = r.stdout.split('\n').filter((l) => / \((non-)?gating\)$/.test(l)).map((l) => l.split(':')[0]);
    const tagged = fs
      .readdirSync(path.join(REPO, 'promptly', '.maestro'))
      .filter((f) => /^[01].*\.yaml$/.test(f) && /^ {2}- new$/m.test(read(`promptly/.maestro/${f}`).split('\n---')[0]))
      .map((f) => f.replace(/\.yaml$/, ''))
      .sort();
    expect(names).toEqual(tagged);
    expect(names).toContain('06-paywall-links');
    expect(r.stdout).not.toContain('::warning::');
  });
});

describe('ios-e2e.sh writes gate new-flows from junit-gate.py', () => {
  const lines = code(read('.github/scripts/ios-e2e.sh')).split('\n');
  const at = (re) => lines.findIndex((l) => re.test(l));

  it('lists new-flows in GATES and writes it after the new-flows run, pass or fail, before the gates are read', () => {
    const gates = lines.find((l) => /^GATES="/.test(l)).match(/^GATES="([^"]*)"/)[1].split(' ');
    expect(gates).toContain('new-flows');
    const run = at(/maestro --device "\$UDID" test \.maestro\/ --include-tags new/);
    const call = at(/^\s*python3 \.\.\/\.github\/scripts\/junit-gate\.py e2e-ios\/junit\/new\.xml \.maestro new --non-gating 06-paywall-links$/);
    const write = at(/^\s*echo "\$\?" > e2e-ios\/gates\/new-flows$/);
    const fi = lines.findIndex((l, i) => i > run && /^\s*fi$/.test(l));
    expect(run).toBeGreaterThan(-1);
    expect(fi).toBeGreaterThan(run);
    // After the if/else that prints PASS or FAIL, so both outcomes reach the gate.
    expect(call).toBeGreaterThan(fi);
    expect(write).toBe(call + 1);
    expect(at(/^for g in \$GATES; do$/)).toBeGreaterThan(write);
  });

  it('passes the gate when no flow is tagged new, as Android does', () => {
    expect(lines.some((l) => /^else echo "no flows tagged new";.*echo 0 > e2e-ios\/gates\/new-flows; fi$/.test(l))).toBe(true);
  });
});
