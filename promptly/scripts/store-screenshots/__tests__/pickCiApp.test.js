/**
 * B101: pickCiApp.js chooses which promptly-ci simulator app the store-screenshot workflow reuses.
 * Only a promptly-ci run for exactly this commit, in this repository, whose js and ios-build jobs
 * succeeded (or the whole run), with a non-expired promptly-ios-sim-app artifact qualifies. A run of
 * this commit that is still building means "wait"; otherwise the workflow builds the app.
 *
 * Changed on purpose (2026-12-14, B101 follow-up): the first version only looked at runs that had
 * already concluded "success", which never happened on a push because promptly-ci and the store
 * workflow start together (store run 49214478727 looked 2 h before its promptly-ci run finished).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const { pickRun, runState, NEEDED_JOBS } = require('../pickCiApp');

const SHA = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);
const run = (id, over = {}) => ({
  id,
  head_sha: SHA,
  status: 'completed',
  conclusion: 'success',
  path: '.github/workflows/promptly-ci.yml',
  run_started_at: `2026-12-14T0${id % 10}:00:00Z`,
  repository: { id: 1 },
  head_repository: { id: 1 },
  ...over,
});
const art = (id, runId, over = {}) => ({
  id,
  name: 'promptly-ios-sim-app',
  expired: false,
  workflow_run: { id: runId, head_sha: SHA, repository_id: 1, head_repository_id: 1 },
  ...over,
});
const pick = (runs, artifacts, jobsByRun) => {
  const r = pickRun({ sha: SHA, runs: { workflow_runs: runs }, artifacts: { artifacts }, jobsByRun });
  return r.action === 'reuse' ? r.run : null;
};
const action = (runs, artifacts, jobsByRun) => {
  const r = pickRun({ sha: SHA, runs: { workflow_runs: runs }, artifacts: { artifacts }, jobsByRun });
  return r.action === 'build' ? 'build' : `${r.action} ${r.run}`;
};
const job = (name, status, conclusion = null) => ({ name, status, conclusion });
const jobs = (...list) => ({ jobs: list });
const RUNNING = { status: 'in_progress', conclusion: null };

describe('pickRun', () => {
  it('takes the newest successful run of this commit that holds the artifact', () => {
    expect(pick([run(1), run(3), run(2)], [art(10, 1), art(30, 3), art(20, 2)])).toBe(3);
  });

  it('falls back to an older qualifying run when the newest has no usable artifact', () => {
    expect(pick([run(1), run(3)], [art(10, 1), art(30, 3, { expired: true })])).toBe(1);
  });

  it('rejects other commits, failed runs, other workflows and fork runs', () => {
    expect(pick([run(1, { head_sha: OTHER })], [art(10, 1)])).toBeNull();
    expect(pick([run(1, { conclusion: 'failure' })], [art(10, 1)])).toBeNull();
    expect(pick([run(1, { conclusion: 'cancelled' })], [art(10, 1)])).toBeNull();
    expect(pick([run(1, RUNNING)], [art(10, 1)])).toBeNull();
    expect(pick([run(1, { path: '.github/workflows/promptly-ios-stress.yml' })], [art(10, 1)])).toBeNull();
    expect(pick([run(1, { head_repository: { id: 2 } })], [art(10, 1)])).toBeNull();
  });

  describe('promptly-ci still running (the normal case on a push)', () => {
    const ok = jobs(job('js', 'completed', 'success'), job('ios-build', 'completed', 'success'), job('ios-e2e', 'in_progress'));

    it('reuses the app as soon as js and ios-build succeeded, without waiting for ios-e2e or Android', () => {
      expect(action([run(5, RUNNING)], [art(50, 5)], { 5: ok })).toBe('reuse 5');
      // A run that failed later in another job: the app and the flags test still passed.
      const failedLater = jobs(job('js', 'completed', 'success'), job('ios-build', 'completed', 'success'), job('android-e2e', 'completed', 'failure'));
      expect(action([run(5, { conclusion: 'failure' })], [art(50, 5)], { 5: failedLater })).toBe('reuse 5');
    });

    it('waits while js or ios-build is queued or running, or the artifact is not listed yet', () => {
      expect(action([run(5, RUNNING)], [], {})).toBe('wait 5');
      expect(action([run(5, RUNNING)], [], { 5: jobs(job('js', 'in_progress'), job('ios-build', 'queued')) })).toBe('wait 5');
      expect(action([run(5, RUNNING)], [], { 5: jobs(job('js', 'completed', 'success'), job('ios-build', 'in_progress')) })).toBe('wait 5');
      expect(action([run(5, RUNNING)], [], { 5: jobs(job('js', 'completed', 'success')) })).toBe('wait 5');
      expect(action([run(5, RUNNING)], [], { 5: ok })).toBe('wait 5');
    });

    it('builds when js or ios-build failed, was cancelled or skipped (the B47 flags test must pass)', () => {
      for (const bad of ['failure', 'cancelled', 'skipped', 'timed_out']) {
        expect(action([run(5, RUNNING)], [art(50, 5)], { 5: jobs(job('js', 'completed', bad), job('ios-build', 'completed', 'success')) })).toBe('build');
        expect(action([run(5, RUNNING)], [art(50, 5)], { 5: jobs(job('js', 'completed', 'success'), job('ios-build', 'completed', bad)) })).toBe('build');
      }
    });

    it('builds when the run ended without success and without job information, or without the artifact', () => {
      expect(action([run(5, { conclusion: 'failure' })], [art(50, 5)], {})).toBe('build');
      expect(action([run(5, { conclusion: 'failure' })], [], { 5: ok })).toBe('build');
      expect(action([run(5)], [], {})).toBe('build');
    });

    it('prefers a ready older run over waiting for a newer one, and waits for the newest running one', () => {
      const runs = [run(4), run(6, RUNNING)];
      expect(action(runs, [art(40, 4)], {})).toBe('reuse 4');
      expect(action([run(4, { conclusion: 'failure' }), run(6, RUNNING), run(7, RUNNING)], [], {})).toBe('wait 7');
    });

    it('never waits for a run of another commit, workflow or fork', () => {
      expect(action([run(5, { ...RUNNING, head_sha: OTHER })], [], {})).toBe('build');
      expect(action([run(5, { ...RUNNING, path: '.github/workflows/promptly-ios-stress.yml' })], [], {})).toBe('build');
      expect(action([run(5, { ...RUNNING, head_repository: { id: 2 } })], [], {})).toBe('build');
    });
  });

  it('runState: only js and ios-build matter', () => {
    expect(NEEDED_JOBS).toEqual(['js', 'ios-build']);
    expect(runState(run(1), undefined)).toBe('ready');
    expect(runState(run(1, RUNNING), undefined)).toBe('pending');
    expect(runState(run(1, RUNNING), jobs(job('android', 'completed', 'failure')))).toBe('pending');
  });

  it('rejects artifacts that are expired, misnamed, of another run, commit or repository', () => {
    expect(pick([run(1)], [art(10, 1, { expired: true })])).toBeNull();
    expect(pick([run(1)], [art(10, 1, { name: 'promptly-store-sim-app' })])).toBeNull();
    expect(pick([run(1)], [art(10, 2)])).toBeNull();
    expect(pick([run(1)], [art(10, 1, { workflow_run: { id: 1, head_sha: OTHER, repository_id: 1, head_repository_id: 1 } })])).toBeNull();
    expect(pick([run(1)], [art(10, 1, { workflow_run: { id: 1, head_sha: SHA, repository_id: 1, head_repository_id: 2 } })])).toBeNull();
  });

  it('returns null for empty or missing API responses', () => {
    expect(pickRun({ sha: SHA, runs: {}, artifacts: {} }).run).toBeNull();
    expect(pickRun({ sha: SHA, runs: null, artifacts: null }).run).toBeNull();
  });
});

describe('pickCiApp.js CLI', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pickciapp-'));
  const write = (name, v) => {
    const p = path.join(dir, name);
    fs.writeFileSync(p, typeof v === 'string' ? v : JSON.stringify(v));
    return p;
  };
  const cli = (...args) => spawnSync(process.execPath, [path.join(__dirname, '..', 'pickCiApp.js'), ...args], { encoding: 'utf8' });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('prints "reuse <id>", "wait <id>" or "build" (exit 0), reading the jobs from --jobs-dir', () => {
    const runs = write('runs.json', { workflow_runs: [run(7)] });
    const yes = cli('--sha', SHA, '--runs', runs, '--artifacts', write('a1.json', { artifacts: [art(70, 7)] }));
    expect(yes.status).toBe(0);
    expect(yes.stdout).toBe('reuse 7\n');
    const no = cli('--sha', SHA, '--runs', runs, '--artifacts', write('a2.json', { artifacts: [] }));
    expect(no.status).toBe(0);
    expect(no.stdout).toBe('build\n');
    expect(no.stderr).toMatch(/build/);
    const running = write('runs2.json', { workflow_runs: [run(8, RUNNING)] });
    const jobsDir = path.join(dir, 'jobs');
    fs.mkdirSync(jobsDir);
    fs.writeFileSync(path.join(jobsDir, '8.json'), JSON.stringify(jobs(job('js', 'completed', 'success'), job('ios-build', 'in_progress'))));
    const wait = cli('--sha', SHA, '--runs', running, '--artifacts', write('a3.json', { artifacts: [] }), '--jobs-dir', jobsDir);
    expect(wait.status).toBe(0);
    expect(wait.stdout).toBe('wait 8\n');
    fs.writeFileSync(path.join(jobsDir, '8.json'), JSON.stringify(jobs(job('js', 'completed', 'success'), job('ios-build', 'completed', 'success'))));
    const ready = cli('--sha', SHA, '--runs', running, '--artifacts', write('a4.json', { artifacts: [art(80, 8)] }), '--jobs-dir', jobsDir);
    expect(ready.stdout).toBe('reuse 8\n');
    fs.writeFileSync(path.join(jobsDir, '8.json'), '{');
    expect(cli('--sha', SHA, '--runs', running, '--artifacts', write('a5.json', { artifacts: [] }), '--jobs-dir', jobsDir).status).toBe(2);
  });

  it('exits 2 on a bad sha, a missing argument or unreadable JSON', () => {
    const runs = write('r.json', { workflow_runs: [] });
    const arts = write('a.json', { artifacts: [] });
    expect(cli('--sha', 'abc', '--runs', runs, '--artifacts', arts).status).toBe(2);
    expect(cli('--sha', SHA, '--runs', runs).status).toBe(2);
    expect(cli('--sha', SHA, '--runs', write('bad.json', '{'), '--artifacts', arts).status).toBe(2);
  });
});
