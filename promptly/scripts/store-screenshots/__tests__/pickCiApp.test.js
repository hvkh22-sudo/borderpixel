/**
 * B101: pickCiApp.js chooses which promptly-ci simulator app the store-screenshot workflow reuses.
 * Only a successful run of promptly-ci for exactly this commit, in this repository, with a
 * non-expired promptly-ios-sim-app artifact qualifies; otherwise the workflow builds the app.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const { pickRun } = require('../pickCiApp');

const SHA = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);
const run = (id, over = {}) => ({
  id,
  head_sha: SHA,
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
const pick = (runs, artifacts) => pickRun({ sha: SHA, runs: { workflow_runs: runs }, artifacts: { artifacts } }).run;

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
    expect(pick([run(1, { conclusion: null })], [art(10, 1)])).toBeNull();
    expect(pick([run(1, { path: '.github/workflows/promptly-ios-stress.yml' })], [art(10, 1)])).toBeNull();
    expect(pick([run(1, { head_repository: { id: 2 } })], [art(10, 1)])).toBeNull();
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

  it('prints the run id when an app qualifies, and nothing (exit 0) when none does', () => {
    const runs = write('runs.json', { workflow_runs: [run(7)] });
    const yes = cli('--sha', SHA, '--runs', runs, '--artifacts', write('a1.json', { artifacts: [art(70, 7)] }));
    expect(yes.status).toBe(0);
    expect(yes.stdout).toBe('7\n');
    const no = cli('--sha', SHA, '--runs', runs, '--artifacts', write('a2.json', { artifacts: [] }));
    expect(no.status).toBe(0);
    expect(no.stdout).toBe('');
    expect(no.stderr).toMatch(/build/);
  });

  it('exits 2 on a bad sha, a missing argument or unreadable JSON', () => {
    const runs = write('r.json', { workflow_runs: [] });
    const arts = write('a.json', { artifacts: [] });
    expect(cli('--sha', 'abc', '--runs', runs, '--artifacts', arts).status).toBe(2);
    expect(cli('--sha', SHA, '--runs', runs).status).toBe(2);
    expect(cli('--sha', SHA, '--runs', write('bad.json', '{'), '--artifacts', arts).status).toBe(2);
  });
});
