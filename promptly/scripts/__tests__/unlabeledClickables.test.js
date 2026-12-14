/**
 * B87: .github/scripts/unlabeled-clickables.py lists clickable elements without an accessibility label
 * from `maestro hierarchy` JSON. On the fixture (a hand-written Android hierarchy in Maestro's format)
 * it must flag exactly the two unlabeled controls: an icon-only button, and a card whose only text sits
 * inside a nested control. Labeled ones (child text, content-desc, an input's placeholder), system UI,
 * zero-size nodes and plain text are not flagged. It is report only: exit 0 whatever it finds, also on
 * unreadable input. android-e2e.sh runs it through a11y-hierarchy-android.sh, non-gating.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const REPO = path.resolve(__dirname, '..', '..', '..');
const SCRIPT = path.join(REPO, '.github', 'scripts', 'unlabeled-clickables.py');
const FIXTURE = path.join(__dirname, 'fixtures', 'maestro-hierarchy-sample.json');

function run(...args) {
  const r = spawnSync('python3', [SCRIPT, ...args], { encoding: 'utf8' });
  expect(r.error).toBeUndefined();
  return r;
}

/** The resource-ids named in the script's ::warning:: lines for unlabeled clickables. */
function flaggedIds(stdout) {
  return [...stdout.matchAll(/^::warning::unlabeled clickable on \S+ \(B87, report only\): id=(\S+) /gm)].map((m) => m[1]);
}

describe('unlabeled clickables from the Maestro hierarchy (B87)', () => {
  it('flags exactly the unlabeled clickables of the fixture, and exits 0', () => {
    const r = run(`home=${FIXTURE}`);
    expect(r.status).toBe(0);
    expect(flaggedIds(r.stdout)).toEqual(['record-icon-no-label', 'card-no-label']);
    // Six clickables counted: the system UI icon and the zero-size node are not.
    expect(r.stdout).toContain('home: 6 clickable element(s), 2 without a label');
    expect(r.stdout).toContain('unlabeled clickables in total: 2');
  });

  it('skips log lines Maestro prints before the JSON', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'b87-'));
    const file = path.join(dir, 'with-preamble.json');
    fs.writeFileSync(file, `Running on emulator-5554\n${fs.readFileSync(FIXTURE, 'utf8')}`);
    const r = run(`setup=${file}`);
    expect(r.status).toBe(0);
    expect(flaggedIds(r.stdout)).toEqual(['record-icon-no-label', 'card-no-label']);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('reports unreadable or missing input as a warning and still exits 0', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'b87-'));
    const bad = path.join(dir, 'bad.json');
    fs.writeFileSync(bad, 'maestro hierarchy failed: no devices\n');
    const r = run(`record=${bad}`, `settings=${path.join(dir, 'missing.json')}`);
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/::warning::unlabeled clickables \(B87, report only\): could not read the hierarchy of record /);
    expect(r.stdout).toMatch(/::warning::unlabeled clickables \(B87, report only\): could not read the hierarchy of settings /);
    expect(flaggedIds(r.stdout)).toEqual([]);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('is wired into android-e2e.sh as a non-gating step', () => {
    const e2e = fs.readFileSync(path.join(REPO, '.github', 'scripts', 'android-e2e.sh'), 'utf8');
    expect(e2e).toMatch(/^sh \.\.\/\.github\/scripts\/a11y-hierarchy-android\.sh$/m);
    const step = fs.readFileSync(path.join(REPO, '.github', 'scripts', 'a11y-hierarchy-android.sh'), 'utf8');
    expect(step).toMatch(/unlabeled-clickables\.py/);
    // Report only: the step script must end with `exit 0`.
    expect(step.trimEnd()).toMatch(/\nexit 0$/);
  });
});
