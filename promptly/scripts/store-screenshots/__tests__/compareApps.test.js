/**
 * B101: job compare-apps of promptly-store-screenshots compares this run's raw PNGs with those of an
 * earlier store run of the same commit that used the other kind of app (reused promptly-ci app vs
 * app built in the store workflow). pickCompareRun.js chooses that run; compareShots.py compares
 * (report only). The pixel math of compareShots.py is covered by its own --self-test (no Pillow).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const { pickCompareRun, runSource } = require('../pickCompareRun');

const SHA = 'c'.repeat(40);
const OTHER = 'd'.repeat(40);
const run = (id, over = {}) => ({
  id,
  head_sha: SHA,
  status: 'completed',
  conclusion: 'success',
  path: '.github/workflows/promptly-store-screenshots.yml',
  run_started_at: `2026-12-14T0${id % 10}:00:00Z`,
  repository: { id: 1 },
  head_repository: { id: 1 },
  ...over,
});
const shots = (expired = false) => ({ name: 'promptly-store-screenshots', expired });
const builtApp = (expired = true) => ({ name: 'promptly-store-sim-app', expired });
const arts = (...list) => ({ artifacts: list });
const pick = (thisSource, runs, artifactsByRun, thisRun = 99) =>
  pickCompareRun({ sha: SHA, thisRun, thisSource, runs: { workflow_runs: runs }, artifactsByRun }).run;

describe('pickCompareRun', () => {
  it('a run built its own app exactly when it has promptly-store-sim-app (expired or not)', () => {
    expect(runSource(arts(shots(), builtApp(true)))).toBe('built');
    expect(runSource(arts(shots(), builtApp(false)))).toBe('built');
    expect(runSource(arts(shots()))).toBe('reused');
    // Without non-expired raw captures there is nothing to compare.
    expect(runSource(arts(shots(true), builtApp()))).toBeNull();
    expect(runSource(arts(builtApp()))).toBeNull();
    expect(runSource(undefined)).toBeNull();
  });

  it('pairs a reused run with the newest built run of the same commit, and the other way round', () => {
    const runs = [run(1), run(2), run(3)];
    const byRun = { 1: arts(shots(), builtApp()), 2: arts(shots()), 3: arts(shots(), builtApp()) };
    expect(pick('reused', runs, byRun)).toBe(3);
    expect(pick('built', runs, byRun)).toBe(2);
  });

  it('nothing to compare without a run of the other kind', () => {
    expect(pick('reused', [run(2)], { 2: arts(shots()) })).toBeNull();
    expect(pick('built', [run(1)], { 1: arts(shots(), builtApp()) })).toBeNull();
    expect(pick('reused', [], {})).toBeNull();
  });

  it('never picks this run, another commit, another workflow or a fork run', () => {
    const byRun = { 5: arts(shots(), builtApp()) };
    expect(pick('reused', [run(5)], byRun, 5)).toBeNull();
    expect(pick('reused', [run(5, { head_sha: OTHER })], byRun)).toBeNull();
    expect(pick('reused', [run(5, { path: '.github/workflows/promptly-ci.yml' })], byRun)).toBeNull();
    expect(pick('reused', [run(5, { head_repository: { id: 2 } })], byRun)).toBeNull();
    expect(pick('reused', [run(5)], byRun)).toBe(5);
  });

  describe('CLI', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pickcompare-'));
    afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
    const cli = (...args) =>
      spawnSync(process.execPath, [path.join(__dirname, '..', 'pickCompareRun.js'), ...args], { encoding: 'utf8' });

    it('prints "<run> <source>" or nothing (exit 0); exit 2 on bad arguments or JSON', () => {
      const runsPath = path.join(dir, 'runs.json');
      fs.writeFileSync(runsPath, JSON.stringify({ workflow_runs: [run(4)] }));
      const artsDir = path.join(dir, 'arts');
      fs.mkdirSync(artsDir);
      fs.writeFileSync(path.join(artsDir, '4.json'), JSON.stringify(arts(shots(), builtApp())));
      const base = ['--sha', SHA, '--this-run', '99', '--runs', runsPath, '--artifacts-dir', artsDir];
      const hit = cli(...base, '--this-source', 'reused');
      expect(hit.status).toBe(0);
      expect(hit.stdout).toBe('4 built\n');
      const none = cli(...base, '--this-source', 'built');
      expect(none.status).toBe(0);
      expect(none.stdout).toBe('');
      expect(cli(...base, '--this-source', 'maybe').status).toBe(2);
      expect(cli('--sha', 'abc', '--this-run', '1', '--this-source', 'built', '--runs', runsPath, '--artifacts-dir', artsDir).status).toBe(2);
      fs.writeFileSync(path.join(artsDir, '4.json'), '{');
      expect(cli(...base, '--this-source', 'reused').status).toBe(2);
    });
  });
});

describe('compareShots.py', () => {
  const SCRIPT = path.join(__dirname, '..', 'compareShots.py');

  it('passes its self-test (identical, within tolerance, different, file pairing)', () => {
    const r = spawnSync('python3', ['-I', SCRIPT, '--self-test'], { encoding: 'utf8' });
    expect(r.error).toBeUndefined();
    expect(r.stdout).not.toContain('FAIL');
    expect(r.stdout).toContain('compareShots self-test: ok');
    expect(r.status).toBe(0);
  });

  it('exits 2 on bad arguments (missing folders)', () => {
    const r = spawnSync('python3', ['-I', SCRIPT, '--a', '/nonexistent-a', '--a-label', 'a', '--b', '/nonexistent-b', '--b-label', 'b'], {
      encoding: 'utf8',
    });
    expect(r.status).toBe(2);
  });
});
