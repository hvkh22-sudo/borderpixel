/**
 * Host tools for the Android emulator jobs (host-tools.sh). ImageMagick and ffmpeg are installed with
 * apt in the background, because the install step took 459-1237 s in 4 of about 120 runs and ran
 * android-e2e (49-51 of its 60 minutes are flows) out of time on 3a66984 and 191a219. Each script
 * waits for the install only right before it first needs a tool.
 * The behaviour checks run the script with a fake `sudo` and `apt-get` on a PATH without the tools.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const REPO = path.resolve(__dirname, '..', '..', '..');
const SCRIPT = path.join(REPO, '.github', 'scripts', 'host-tools.sh');
const read = (rel) => fs.readFileSync(path.join(REPO, rel), 'utf8');
const code = (text) => text.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');

let tmp;
let bin;
let state;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'host-tools-'));
  bin = path.join(tmp, 'bin');
  state = path.join(tmp, 'state');
  fs.mkdirSync(bin);
  // Only the commands the script needs, so a real ImageMagick or ffmpeg on this machine is not found.
  for (const c of ['sh', 'date', 'mkdir', 'rm', 'mv', 'tail', 'sleep', 'cat', 'env']) {
    const found = ['/bin', '/usr/bin'].map((d) => path.join(d, c)).find((p) => fs.existsSync(p));
    fs.symlinkSync(found, path.join(bin, c));
  }
  // Like sudo: leading VAR=value words set the environment of the command.
  fake('sudo', 'exec env "$@"');
  fake(
    'apt-get',
    'echo "apt-get $*" >> "$FAKE_LOG"; echo "fetching from the mirror"; sleep "${FAKE_APT_SLEEP:-0}"; ' +
      '[ "$1" = update ] && exit "${FAKE_APT_UPDATE_RC:-${FAKE_APT_RC:-0}}"; exit "${FAKE_APT_RC:-0}"',
  );
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

function fake(name, body) {
  const p = path.join(bin, name);
  fs.writeFileSync(p, `#!/bin/sh\n${body}\n`);
  fs.chmodSync(p, 0o755);
}
function run(args, env = {}) {
  const t0 = Date.now();
  const r = spawnSync(path.join(bin, 'sh'), [SCRIPT, ...args], {
    encoding: 'utf8',
    env: { PATH: bin, HOST_TOOLS_DIR: state, FAKE_LOG: path.join(tmp, 'apt-calls.txt'), ...env },
    timeout: 30000,
  });
  return { ...r, ms: Date.now() - t0 };
}
const aptCalls = () => (fs.existsSync(path.join(tmp, 'apt-calls.txt')) ? fs.readFileSync(path.join(tmp, 'apt-calls.txt'), 'utf8') : '');

describe('host-tools.sh', () => {
  it('returns at once while apt is still running, without holding the step open, and wait reports the end', () => {
    const start = run(['start', 'imagemagick', 'ffmpeg'], { FAKE_APT_SLEEP: '3' });
    expect(start.status).toBe(0);
    // spawnSync waits for every holder of the output pipe: a background job that kept it would make this ≥ 3 s.
    expect(start.ms).toBeLessThan(2000);
    expect(start.stdout).toContain('host tools: installing imagemagick ffmpeg in the background');
    const wait = run(['wait', '20']);
    expect(wait.status).toBe(0);
    expect(wait.stdout).toMatch(/^host tools: ready \(install took \d+s; waited \d+s here\)$/m);
    expect(aptCalls()).toMatch(/^apt-get update -qq -o Acquire::Retries=3$/m);
    expect(aptCalls()).toMatch(/^apt-get install -y -qq -o Acquire::Retries=3 -o DPkg::Lock::Timeout=300 imagemagick ffmpeg$/m);
    expect(aptCalls().match(/apt-get update/g)).toHaveLength(1);
  });

  it('installs nothing when the tools are already there', () => {
    for (const t of ['convert', 'ffmpeg', 'ffprobe']) fake(t, 'exit 0');
    const start = run(['start', 'imagemagick', 'ffmpeg']);
    expect(start.stdout).toContain('host tools: already installed (imagemagick ffmpeg)');
    // `waited` is two `date +%s` readings, so it reads 1 s when they straddle a second boundary (CI run
    // 49749160721). Either value shows no 5 s poll ran; "install took 0s" is the fixed "0 0" from start.
    expect(run(['wait', '5']).stdout).toMatch(/host tools: ready \(install took 0s; waited [01]s here\)/);
    expect(aptCalls()).toBe('');
  });

  it('installs only what is missing (ffmpeg without ffprobe counts as missing)', () => {
    fake('magick', 'exit 0');
    fake('ffmpeg', 'exit 0');
    run(['start', 'imagemagick', 'ffmpeg']);
    run(['wait', '20']);
    expect(aptCalls()).toMatch(/apt-get install .* ffmpeg$/m);
    expect(aptCalls()).not.toContain('imagemagick');
  });

  it('reports a failed install with the apt log, and still exits 0', () => {
    run(['start', 'ffmpeg'], { FAKE_APT_RC: '100' });
    const wait = run(['wait', '20']);
    expect(wait.status).toBe(0);
    expect(wait.stdout).toMatch(/^::warning::host tools: apt exited 100 after \d+s/m);
    expect(wait.stdout).toContain('fetching from the mirror');
  });

  it('still installs when apt-get update fails for one source (a 403 from a third-party repo)', () => {
    run(['start', 'ffmpeg'], { FAKE_APT_UPDATE_RC: '100' });
    const wait = run(['wait', '20']);
    expect(wait.status).toBe(0);
    expect(aptCalls()).toMatch(/^apt-get install .* ffmpeg$/m);
    expect(wait.stdout).toMatch(/^host tools: ready \(install took \d+s; waited \d+s here\)$/m);
    expect(wait.stdout).toMatch(/^::warning::host tools: apt-get update exited 100 \(a package source failed\); the install still succeeded/m);
    expect(wait.stdout).toContain('installing from the lists it did fetch');
  });

  it('stops waiting at the limit with a warning and the apt log so far, and exits 0', () => {
    run(['start', 'imagemagick'], { FAKE_APT_SLEEP: '8' });
    const wait = run(['wait', '1']);
    expect(wait.status).toBe(0);
    expect(wait.stdout).toContain('::warning::host tools: still installing after a 1s wait; going on');
    expect(wait.stdout).toContain('fetching from the mirror');
    expect(wait.ms).toBeLessThan(7000);
  });

  it('does not wait when the install was never started', () => {
    const wait = run(['wait', '30']);
    expect(wait.status).toBe(0);
    expect(wait.stdout).toContain('::warning::host tools: never started');
    expect(wait.ms).toBeLessThan(3000);
  });
});

describe('the Android emulator jobs use it', () => {
  const wf = read('.github/workflows/promptly-ci.yml');
  const jobs = {
    'android-e2e': { script: 'android-e2e.sh', tools: 'imagemagick ffmpeg' },
    'android-e2e-extra': { script: 'android-e2e-extra.sh', tools: 'imagemagick ffmpeg' },
    'android-e2e-wide': { script: 'android-e2e-wide.sh', tools: 'imagemagick' },
  };
  const jobBody = (name) => {
    const start = wf.indexOf(`\n  ${name}:\n`);
    const next = wf.slice(start + 1).search(/\n  [a-z][a-z0-9-]*:\n/);
    return wf.slice(start, next === -1 ? undefined : start + 1 + next);
  };

  it.each(Object.entries(jobs))('%s starts the install in the background before the emulator step, with no apt step of its own', (name, { tools }) => {
    const body = jobBody(name);
    const startAt = body.indexOf(`run: sh .github/scripts/host-tools.sh start ${tools}\n`);
    expect(startAt).toBeGreaterThan(-1);
    expect(startAt).toBeLessThan(body.indexOf('uses: reactivecircus/android-emulator-runner'));
    expect(body).not.toContain('apt-get');
  });

  it('android-e2e.sh waits after the core flows, before the Play screenshots, the previews and the self-test host check', () => {
    const s = code(read('.github/scripts/android-e2e.sh'));
    // At most 300 s: the job has about 10 of its 60 minutes to spare (flows take 49-51).
    const w = s.indexOf('sh ../.github/scripts/host-tools.sh wait 300\n');
    expect(w).toBeGreaterThan(s.indexOf('maestro test .maestro/ --exclude-tags camera,hebrew,tour,store,selftest,new'));
    // At top level, so no branch can skip it.
    expect(s).toMatch(/^sh \.\.\/\.github\/scripts\/host-tools\.sh wait 300$/m);
    for (const later of ['play-store-android.sh', 'print-e2e-diagnostics.sh', 'print-failure-shots.sh', 'selftest-android.sh', 'hebrew-android.sh', 'safe-zone-side.py']) {
      const at = s.indexOf(later);
      expect(at).toBeGreaterThan(w);
    }
    expect(s.match(/host-tools\.sh wait/g)).toHaveLength(1);
  });

  it('android-e2e-extra.sh waits briefly before the B108 crop and fully before the first ffprobe', () => {
    const s = code(read('.github/scripts/android-e2e-extra.sh'));
    const short = s.indexOf('sh ../.github/scripts/host-tools.sh wait 120');
    const full = s.indexOf('sh ../.github/scripts/host-tools.sh wait 900');
    expect(short).toBeGreaterThan(-1);
    expect(short).toBeLessThan(s.indexOf('CONVERT=$(command -v magick || command -v convert || true)'));
    // probe() is defined near the top; its first call is in B54, after the full wait.
    expect(full).toBeLessThan(s.indexOf('FILE_STATE=$(probe'));
    expect(full).toBeLessThan(s.indexOf('overlay-check.py'));
    expect(full).toBeLessThan(s.indexOf('ffmpeg -v error -y -ss 2'));
    expect(s).toMatch(/^sh \.\.\/\.github\/scripts\/host-tools\.sh wait 900$/m);
    // A missing ffprobe is reported as not checked, not as a broken recording.
    expect(s).toContain('command -v ffprobe >/dev/null 2>&1 || { echo "NOT CHECKED (ffprobe not installed)"; return; }');
    expect(full).toBeGreaterThan(short);
  });

  it('android-e2e-wide.sh waits before its diagnostics print the screenshots', () => {
    const s = code(read('.github/scripts/android-e2e-wide.sh'));
    const w = s.indexOf('sh ../.github/scripts/host-tools.sh wait 600');
    expect(w).toBeGreaterThan(-1);
    expect(w).toBeLessThan(s.indexOf('print-failure-shots.sh'));
  });
});
