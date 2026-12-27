/**
 * pick-artifact-run.sh (B57) with a fake `gh` that prints the artifacts list as the --jq filter
 * would. PICK_BEFORE_RUN (promptly-ci's upgrade job) keeps a newer push's build from being taken
 * as the "older" APK.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const SCRIPT = path.resolve(__dirname, '..', '..', '..', '.github', 'scripts', 'pick-artifact-run.sh');

// Newest first, as the script's jq sorts them: run id, sha, branch, created.
const LIST = ['300 ccc br 2026-12-20T03', '200 bbb br 2026-12-20T02', '100 aaa br 2026-12-20T01'];

function run(args, env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pick-'));
  const gh = path.join(dir, 'gh');
  fs.writeFileSync(gh, `#!/bin/sh\nprintf '%s\\n' ${LIST.map((l) => `'${l}'`).join(' ')}\n`);
  fs.chmodSync(gh, 0o755);
  const r = spawnSync('sh', [SCRIPT, ...args], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, GITHUB_REPOSITORY: 'o/r', ...env },
  });
  fs.rmSync(dir, { recursive: true, force: true });
  return { status: r.status, out: r.stdout.trim(), err: r.stderr };
}

describe('pick-artifact-run.sh', () => {
  it('picks the newest, or the newest from another commit', () => {
    expect(run(['promptly-android-test-apk']).out).toBe('300');
    expect(run(['promptly-android-test-apk', 'ccc']).out).toBe('200');
  });

  it('PICK_BEFORE_RUN: only runs started before the given run', () => {
    expect(run(['promptly-android-test-apk', 'bbb'], { PICK_BEFORE_RUN: '250' }).out).toBe('100');
    expect(run(['promptly-android-test-apk', 'fff'], { PICK_BEFORE_RUN: '250' }).out).toBe('200');
  });

  it('prints nothing and exits 0 when no run qualifies', () => {
    const r = run(['promptly-android-test-apk', 'aaa'], { PICK_BEFORE_RUN: '150' });
    expect(r).toMatchObject({ status: 0, out: '' });
    expect(r.err).toMatch(/other than aaa, before run 150$/m);
  });

  it('PICK_AFTER_RUN: only runs started after the given run, together with the other filters', () => {
    expect(run(['promptly-android-test-apk', 'ccc'], { PICK_AFTER_RUN: '199' }).out).toBe('200');
    const r = run(['promptly-android-test-apk', 'ccc'], { PICK_BEFORE_RUN: '300', PICK_AFTER_RUN: '200' });
    expect(r).toMatchObject({ status: 0, out: '' });
    expect(r.err).toMatch(/other than ccc, before run 300, after run 200$/m);
  });

  it('refuses a PICK_BEFORE_RUN or PICK_AFTER_RUN that is not a run id', () => {
    expect(run(['promptly-android-test-apk'], { PICK_BEFORE_RUN: '1;x' }).status).toBe(2);
    expect(run(['promptly-android-test-apk'], { PICK_AFTER_RUN: 'x' }).status).toBe(2);
  });
});

describe("promptly-ci's android-upgrade job (N13)", () => {
  const yaml = require('js-yaml');
  const ci = yaml.load(fs.readFileSync(path.resolve(__dirname, '..', '..', '..', '.github', 'workflows', 'promptly-ci.yml'), 'utf8'));
  const job = ci.jobs['android-upgrade'];

  it('takes the older APK from an earlier run of another commit', () => {
    const pick = job.steps.find((s) => s.id === 'pick');
    expect(pick.env.PICK_BEFORE_RUN).toBe('${{ github.run_id }}');
    expect(pick.run).toMatch(/pick-artifact-run\.sh promptly-android-test-apk "\$GITHUB_SHA"/);
    expect(job.permissions).toMatchObject({ actions: 'read' });
  });

  it('gates on the upgrade path only: no continue-on-error, exit 1 unless PASS, offline a warning', () => {
    expect(job['continue-on-error']).toBeUndefined();
    const gate = job.steps.find((s) => /Upgrade gate/.test(s.name ?? ''));
    expect(gate.run).toMatch(/case "\$UP" in PASS\*\) ;; \*\) echo "::error::Upgrade path: \$UP"; exit 1 ;; esac/);
    expect(gate.run).toMatch(/::warning::Offline pass \(report only\)/);
    expect(gate.run).not.toMatch(/::warning::Upgrade path/);
    // A missing result file is not a pass.
    expect(gate.run).toMatch(/result\.txt 2>\/dev\/null \|\| echo "no result/);
  });
});
