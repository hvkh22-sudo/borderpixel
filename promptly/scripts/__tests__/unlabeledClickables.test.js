/**
 * B87: .github/scripts/unlabeled-clickables.py lists clickable elements without an accessibility label
 * from `maestro hierarchy` JSON. On the fixture (a hand-written Android hierarchy in Maestro's format)
 * it must flag exactly the two unlabeled controls: an icon-only button, and a card whose only text sits
 * inside a nested control. Labeled ones (child text, content-desc, an input's placeholder), system UI,
 * zero-size nodes and plain text are not flagged. It is report only: exit 0 whatever it finds, also on
 * unreadable input. android-e2e-extra.sh runs it through a11y-hierarchy-android.sh, non-gating.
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

  // It ran in android-e2e (gating job, 60 min limit) on 71b6e9d, where that job took 56.2 min
  // (step 187 s). Report only, so it lives in the android-e2e-extra job instead (that job gates on
  // B51/B53-B56 since N1; B87 stays out of its gates).
  it('is wired into android-e2e-extra.sh (report only there), writing under its output dir, not into android-e2e.sh', () => {
    const e2e = fs.readFileSync(path.join(REPO, '.github', 'scripts', 'android-e2e.sh'), 'utf8');
    expect(e2e).not.toMatch(/^[^#\n]*a11y-hierarchy-android\.sh/m);
    const extra = fs.readFileSync(path.join(REPO, '.github', 'scripts', 'android-e2e-extra.sh'), 'utf8');
    // Its budget is its own 300 s or what is left of android-e2e-extra.sh's, if less.
    expect(extra).toMatch(/^ {2}A11Y_BUDGET_S=\$\(capped "\$\{A11Y_BUDGET_S:-300\}"\) A11Y_OUT="\$OUT" sh \.\.\/\.github\/scripts\/a11y-hierarchy-android\.sh/m);
    expect(extra.match(/^GATES="([^"]*)"/m)[1]).not.toMatch(/b87|a11y/);
    const step = fs.readFileSync(path.join(REPO, '.github', 'scripts', 'a11y-hierarchy-android.sh'), 'utf8');
    expect(step).toMatch(/unlabeled-clickables\.py/);
    // Report only: the step script must end with `exit 0`.
    expect(step.trimEnd()).toMatch(/\nexit 0$/);
  });

  // The step's BUDGET is a hard cap: every command's `timeout` is cut to the budget left, so a screen
  // started just before the budget runs out cannot add a full flow (180 s) plus dump (90 s) on top.
  // A fake `maestro` on PATH: `test` takes 2 s, `hierarchy` hangs. With a 6 s budget the step must end
  // within about 6 s (not 2 + 90 s), print the budget warning and still exit 0. Needs GNU `timeout`
  // (the Linux CI runner has it; the step itself is only wired on Linux).
  const hasTimeout = spawnSync('sh', ['-c', 'command -v timeout'], { encoding: 'utf8' }).status === 0;
  (hasTimeout ? it : it.skip)(
    'never runs past its time budget, even when a command hangs near the end',
    () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'b87-budget-'));
      const bin = path.join(dir, 'bin');
      const cwd = path.join(dir, 'promptly');
      fs.mkdirSync(bin);
      fs.mkdirSync(cwd);
      fs.writeFileSync(
        path.join(bin, 'maestro'),
        '#!/bin/sh\nif [ "$1" = test ]; then exec sleep 2; fi\nexec sleep 1000\n',
        { mode: 0o755 },
      );
      const step = path.join(REPO, '.github', 'scripts', 'a11y-hierarchy-android.sh');
      const t0 = Date.now();
      const r = spawnSync('sh', [step], {
        cwd,
        encoding: 'utf8',
        timeout: 30000,
        env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, A11Y_BUDGET_S: '6', A11Y_OUT: 'e2e-extra' },
      });
      const seconds = (Date.now() - t0) / 1000;
      // A11Y_OUT moves every file the step writes (android-e2e-extra uploads e2e-extra/, not e2e/).
      const wrote = { extra: fs.existsSync(path.join(cwd, 'e2e-extra', 'a11y')), e2e: fs.existsSync(path.join(cwd, 'e2e')) };
      fs.rmSync(dir, { recursive: true, force: true });
      expect(wrote).toEqual({ extra: true, e2e: false });
      expect(r.error).toBeUndefined();
      expect(r.status).toBe(0);
      expect(seconds).toBeLessThan(6 + 3);
      expect(r.stdout).toMatch(/::warning::B87 hierarchy step: 6s budget used up/);
    },
    40000,
  );
});
