/**
 * B102: Maestro is installed in CI only by ./.github/actions/setup-maestro (the official release zip,
 * checked against a pinned sha256, cached), never by piping a downloaded installer into a shell.
 * The structure checks cover every workflow and script; the behaviour checks run the action's own
 * bash steps against a local fake release zip (file:// URL), so no network is needed.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const yaml = require('js-yaml');

const REPO = path.resolve(__dirname, '..', '..', '..');
const GH = path.join(REPO, '.github');
const ACTION_PATH = path.join(GH, 'actions', 'setup-maestro', 'action.yml');
const action = yaml.load(fs.readFileSync(ACTION_PATH, 'utf8'));
const SETUP = './.github/actions/setup-maestro';

function walk(dir, keep, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, keep, out);
    else if (keep(e.name)) out.push(p);
  }
  return out;
}

const workflowFiles = fs.readdirSync(path.join(GH, 'workflows')).filter((f) => /\.ya?ml$/.test(f)).map((f) => path.join(GH, 'workflows', f));
const shellScripts = [...walk(path.join(GH, 'scripts'), (n) => n.endsWith('.sh')), ...walk(path.join(REPO, 'promptly', 'scripts'), (n) => n.endsWith('.sh'))];
const scriptsByName = new Map();
for (const p of shellScripts) scriptsByName.set(path.basename(p), [...(scriptsByName.get(path.basename(p)) ?? []), p]);

/** A Maestro command line: `maestro test`, `maestro --device …`, or the old "$HOME/.maestro/bin/maestro". */
const MAESTRO_CMD = /(^|[\s;&|(`])maestro\s+(test|--device|--udid|--version|hierarchy|record|studio)\b|\.maestro\/bin\/maestro\b/m;
/** curl or wget whose output goes into a shell on the same line. */
const PIPE_TO_SHELL = /\b(curl|wget)\b[^\n]*\|[^\n]*\b(ba|z|da)?sh\b/;

/** True when the text runs Maestro itself or through a .sh script it calls (followed transitively). */
function usesMaestro(text, seen = new Set()) {
  if (MAESTRO_CMD.test(text)) return true;
  for (const m of text.matchAll(/([\w./-]+\.sh)\b/g)) {
    for (const p of scriptsByName.get(path.basename(m[1])) ?? []) {
      if (seen.has(p)) continue;
      seen.add(p);
      if (usesMaestro(fs.readFileSync(p, 'utf8'), seen)) return true;
    }
  }
  return false;
}
const stepText = (s) => [s.run ?? '', s.with?.script ?? ''].join('\n');

const actionStep = (name) => action.runs.steps.find((s) => (s.name ?? '').startsWith(name));
const DEFAULT_VERSION = action.inputs.version.default;

describe('no installer piped into a shell (B102)', () => {
  it.each([...workflowFiles, ...shellScripts, ACTION_PATH].map((p) => [path.relative(REPO, p), p]))('%s', (_rel, p) => {
    const text = fs.readFileSync(p, 'utf8');
    const bad = text.split('\n').filter((l) => !/^\s*#/.test(l) && PIPE_TO_SHELL.test(l));
    expect(bad).toEqual([]);
    expect(text.split('\n').filter((l) => !/^\s*#/.test(l) && /get\.maestro\.mobile\.dev/.test(l))).toEqual([]);
  });
});

describe('every job that runs Maestro uses the setup-maestro action (B102)', () => {
  const jobs = [];
  for (const f of workflowFiles) {
    const wf = yaml.load(fs.readFileSync(f, 'utf8'));
    for (const [id, job] of Object.entries(wf.jobs ?? {})) {
      const steps = job.steps ?? [];
      const first = steps.findIndex((s) => usesMaestro(stepText(s)));
      if (first !== -1) jobs.push([`${path.basename(f)} ${id}`, steps, first]);
    }
  }

  it('finds the known Maestro jobs (guards the detection itself)', () => {
    const names = jobs.map(([n]) => n);
    for (const n of [
      'promptly-ci.yml android-e2e',
      'promptly-ci.yml android-e2e-extra',
      'promptly-ci.yml android-e2e-wide',
      'promptly-ci.yml android-upgrade',
      'promptly-ci.yml ios-e2e',
      'promptly-ios-stress.yml ios-stress',
      'promptly-store-screenshots.yml screenshots',
      'promptly-store-screenshots.yml screenshots-intl',
      'promptly-stress.yml android-camera-stress',
      'promptly-upgrade.yml android-upgrade-offline',
    ]) expect(names).toContain(n);
  });

  it.each(jobs)('%s: checkout, then setup-maestro, then the first Maestro step', (_n, steps, first) => {
    const setup = steps.findIndex((s) => s.uses === SETUP);
    const checkout = steps.findIndex((s) => (s.uses ?? '').startsWith('actions/checkout@'));
    expect(setup).toBeGreaterThan(-1);
    expect(checkout).toBeGreaterThan(-1);
    expect(checkout).toBeLessThan(setup);
    expect(setup).toBeLessThan(first);
    // Same version everywhere: the action's default (no per-job override).
    expect(steps[setup].with?.version).toBeUndefined();
    // A conditional install only where the Maestro step has the same condition.
    if (steps[setup].if !== undefined) expect(steps[setup].if).toBe(steps[first].if);
    // Nothing else installs Maestro or edits PATH for the old ~/.maestro/bin.
    for (const s of steps) expect(stepText(s)).not.toMatch(/\.maestro\/bin/);
  });
});

describe('the setup-maestro action (B102)', () => {
  it('is a composite action pinned to 2.13.0 with a sha256 per version and an error for any other', () => {
    expect(action.runs.using).toBe('composite');
    expect(DEFAULT_VERSION).toBe('2.13.0');
    const pin = actionStep('Resolve').run;
    expect(pin).toMatch(/\n\s*2\.13\.0\) SHA256=[0-9a-f]{64} ;;\n/);
    expect(pin).toMatch(/\*\) echo "::error::setup-maestro: no pinned sha256/);
    expect(pin).toContain('https://github.com/mobile-dev-inc/maestro/releases/download/cli-$VERSION/maestro.zip');
  });

  it('caches with actions/cache at the SHA the workflows already pin, keyed on version, sha256 and OS', () => {
    const ci = fs.readFileSync(path.join(GH, 'workflows', 'promptly-ci.yml'), 'utf8');
    const sha = ci.match(/actions\/cache@([0-9a-f]{40})/)[1];
    const restore = action.runs.steps.find((s) => (s.uses ?? '').startsWith('actions/cache/restore@'));
    const save = action.runs.steps.find((s) => (s.uses ?? '').startsWith('actions/cache/save@'));
    expect(restore.uses).toBe(`actions/cache/restore@${sha}`);
    expect(save.uses).toBe(`actions/cache/save@${sha}`);
    const key = 'maestro-${{ inputs.version }}-${{ steps.pin.outputs.sha256 }}-${{ runner.os }}';
    expect(restore.with.key).toBe(key);
    expect(save.with.key).toBe(key);
    expect(save.with.path).toBe(restore.with.path);
    // Download and save are skipped only on an exact cache hit.
    expect(actionStep('Download').if).toBe("steps.cache.outputs.cache-hit != 'true'");
    expect(save.if).toBe("steps.cache.outputs.cache-hit != 'true'");
  });

  it('the scripts that run Maestro check the same version as the action', () => {
    for (const rel of ['.github/scripts/ios-e2e.sh', 'promptly/scripts/store-screenshots/capture-intl.sh']) {
      const text = fs.readFileSync(path.join(REPO, rel), 'utf8');
      expect(text).toContain(`maestro --version 2>/dev/null | grep -qxF ${DEFAULT_VERSION} || {`);
    }
  });

  describe('its bash steps, run here against a fake release zip', () => {
    let tmp;
    beforeEach(() => {
      tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'setup-maestro-'));
    });
    afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

    const run = (name, env) =>
      // The flags Actions uses for `shell: bash`.
      spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', actionStep(name).run], {
        encoding: 'utf8',
        env: { PATH: process.env.PATH, HOME: tmp, RUNNER_TEMP: tmp, ...env },
      });

    /** A zip laid out like the release (maestro/bin/maestro) whose launcher prints `prints`. */
    function fakeZip(prints) {
      const src = path.join(tmp, 'src');
      fs.mkdirSync(path.join(src, 'maestro', 'bin'), { recursive: true });
      fs.mkdirSync(path.join(src, 'maestro', 'lib'), { recursive: true });
      fs.writeFileSync(path.join(src, 'maestro', 'bin', 'maestro'), `#!/bin/sh\necho "${prints}"\n`, { mode: 0o755 });
      fs.writeFileSync(path.join(src, 'maestro', 'lib', 'fake.jar'), 'x');
      const zip = path.join(tmp, 'maestro.zip');
      const r = spawnSync('python3', ['-I', '-c', 'import shutil,sys; shutil.make_archive(sys.argv[1], "zip", sys.argv[2])', zip.replace(/\.zip$/, ''), src], { encoding: 'utf8' });
      expect(r.status).toBe(0);
      const sha = require('crypto').createHash('sha256').update(fs.readFileSync(zip)).digest('hex');
      return { url: `file://${zip}`, sha };
    }
    /** A JAVA_HOME with a bin/java, so the Java check does not depend on this machine. */
    function fakeJava() {
      const home = path.join(tmp, 'jdk');
      fs.mkdirSync(path.join(home, 'bin'), { recursive: true });
      fs.writeFileSync(path.join(home, 'bin', 'java'), '#!/bin/sh\n', { mode: 0o755 });
      return home;
    }

    it('Resolve: writes sha256, dir and url for 2.13.0 and fails with ::error:: for an unpinned version', () => {
      const out = path.join(tmp, 'out');
      const ok = run('Resolve', { VERSION: '2.13.0', RUNNER_TOOL_CACHE: path.join(tmp, 'tc'), GITHUB_OUTPUT: out });
      expect(ok.status).toBe(0);
      const lines = fs.readFileSync(out, 'utf8');
      expect(lines).toMatch(/^sha256=[0-9a-f]{64}$/m);
      expect(lines).toContain(`dir=${path.join(tmp, 'tc', 'maestro', '2.13.0')}\n`);
      expect(lines).toContain('url=https://github.com/mobile-dev-inc/maestro/releases/download/cli-2.13.0/maestro.zip\n');
      const bad = run('Resolve', { VERSION: '2.12.0', RUNNER_TOOL_CACHE: tmp, GITHUB_OUTPUT: out });
      expect(bad.status).not.toBe(0);
      expect(bad.stdout).toMatch(/::error::setup-maestro: no pinned sha256 for Maestro '2\.12\.0'/);
    });

    it('Download: refuses a zip whose sha256 differs from the pin, and installs nothing', () => {
      const { url } = fakeZip('2.13.0');
      const dir = path.join(tmp, 'tc', 'maestro', '2.13.0');
      const r = run('Download', { VERSION: '2.13.0', SHA256: '0'.repeat(64), DIR: dir, URL: url });
      expect(r.status).not.toBe(0);
      expect(r.stdout).toMatch(/::error::setup-maestro: sha256 mismatch for Maestro 2\.13\.0/);
      expect(fs.existsSync(dir)).toBe(false);
    });

    it('Download + PATH: a matching zip is unpacked, put on PATH and accepted only if it prints the version', () => {
      const { url, sha } = fakeZip('2.13.0');
      const dir = path.join(tmp, 'tc', 'maestro', '2.13.0');
      const dl = run('Download', { VERSION: '2.13.0', SHA256: sha, DIR: dir, URL: url });
      expect(dl.stderr).toBe('');
      expect(dl.status).toBe(0);
      expect(fs.statSync(path.join(dir, 'bin', 'maestro')).mode & 0o111).not.toBe(0);
      const ghPath = path.join(tmp, 'ghpath');
      const env = { DIR: dir, GITHUB_PATH: ghPath, JAVA_HOME: fakeJava() };
      const ok = run('Put Maestro on PATH', { ...env, VERSION: '2.13.0' });
      expect(ok.status).toBe(0);
      expect(fs.readFileSync(ghPath, 'utf8')).toBe(`${path.join(dir, 'bin')}\n`);
      // A substring is not enough: 2.13.0 must be a whole line of the output.
      const wrong = run('Put Maestro on PATH', { ...env, VERSION: '2.13' });
      expect(wrong.status).not.toBe(0);
      expect(wrong.stdout).toMatch(/::error::Maestro is not 2\.13 /);
    });

    it('PATH: fails with ::error:: when the install is missing', () => {
      const r = run('Put Maestro on PATH', { VERSION: '2.13.0', DIR: path.join(tmp, 'none'), GITHUB_PATH: path.join(tmp, 'p'), JAVA_HOME: fakeJava() });
      expect(r.status).not.toBe(0);
      expect(r.stdout).toMatch(/::error::setup-maestro: .* is missing or not executable/);
    });
  });
});
