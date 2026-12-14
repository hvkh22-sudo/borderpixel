#!/usr/bin/env node
/**
 * B101: which promptly-ci run's simulator app (artifact promptly-ios-sim-app) the store-screenshot
 * workflow can reuse instead of building the app again (about 45 min of macOS time).
 *
 *   node scripts/store-screenshots/pickCiApp.js --sha SHA --runs runs.json --artifacts artifacts.json [--jobs-dir DIR]
 *
 * runs.json       GET /repos/{repo}/actions/workflows/promptly-ci.yml/runs?head_sha=SHA  (every status)
 * artifacts.json  GET /repos/{repo}/actions/artifacts?name=promptly-ios-sim-app&per_page=100
 * DIR/<id>.json   GET /repos/{repo}/actions/runs/<id>/jobs?filter=latest  (one file per run, optional)
 *
 * Why the first version never reused anything: it asked only for runs with status=success. A push
 * that changes the store flow or its scripts starts promptly-ci and this workflow at the same moment,
 * so when this workflow looked (seconds after the push) the promptly-ci run of that commit was still
 * queued or in progress, never "success" yet (e.g. store run 49214478727 looked at 04:45, promptly-ci
 * run 49214478754 of the same commit finished green at 06:51). Now in-progress runs count too, and
 * the workflow waits for them.
 *
 * A run qualifies when it (1) is promptly-ci for exactly this commit, (2) ran in this repository,
 * not a fork, (3) has its `js` job and its `ios-build` job finished with "success" (or the whole run
 * concluded "success"), and (4) holds a non-expired promptly-ios-sim-app artifact. (3) is the B47
 * guarantee: js runs the tests that ios-build sets no EXPO_PUBLIC_* flag (ciProductionFlags.test.js,
 * screenshotWorkflows.test.js) at this commit, and ios-build made the app. Other promptly-ci jobs
 * (Android, ios-e2e) do not change the app, so they are not waited for.
 *
 * Prints one line on stdout:
 *   reuse <run id>   the newest qualifying run
 *   wait <run id>    no run qualifies yet, but this run of this commit is still running and its js
 *                    and ios-build jobs have not failed: ask again later
 *   build            nothing to reuse or wait for (the workflow then builds the app as before)
 * and the reason on stderr. Exit 2 on bad arguments or unreadable JSON. No dependencies.
 */
const fs = require('fs');
const path = require('path');

const WORKFLOW = '.github/workflows/promptly-ci.yml';
const ARTIFACT = 'promptly-ios-sim-app';
/** The promptly-ci jobs the reused app depends on (see the header). */
const NEEDED_JOBS = ['js', 'ios-build'];

const sameRepo = (a, b) => a != null && b != null && a === b;
const newestFirst = (a, b) =>
  String(b.run_started_at ?? b.created_at ?? '').localeCompare(String(a.run_started_at ?? a.created_at ?? '')) || b.id - a.id;

/**
 * State of one run for reuse: 'ready' (js and ios-build succeeded), 'pending' (still running, and
 * neither of them failed so far) or 'dead' (one of them failed, was cancelled or skipped, or the run
 * ended without them succeeding). jobs: the jobs API response for this run, or undefined.
 */
function runState(run, jobs) {
  if (run.status === 'completed' && run.conclusion === 'success') return 'ready';
  const running = run.status !== 'completed';
  const list = jobs?.jobs;
  if (!Array.isArray(list)) return running ? 'pending' : 'dead';
  const found = NEEDED_JOBS.map((name) => list.find((j) => j.name === name));
  if (found.every((j) => j && j.status === 'completed' && j.conclusion === 'success')) return 'ready';
  if (found.some((j) => j && j.status === 'completed' && j.conclusion !== 'success')) return 'dead';
  return running ? 'pending' : 'dead';
}

/**
 * runs: the runs API response ({ workflow_runs: [...] }); artifacts: the artifacts API response
 * ({ artifacts: [...] }); jobsByRun: { [runId]: jobs API response }. Returns
 * { action: 'reuse' | 'wait' | 'build', run, artifact, reason }.
 */
function pickRun({ sha, runs, artifacts, jobsByRun = {}, name = ARTIFACT }) {
  const candidates = (runs?.workflow_runs ?? [])
    .filter(
      (r) =>
        r.head_sha === sha &&
        (r.path === WORKFLOW || String(r.path ?? '').startsWith(`${WORKFLOW}@`)) &&
        sameRepo(r.head_repository?.id, r.repository?.id),
    )
    .sort(newestFirst);
  if (candidates.length === 0) return { action: 'build', run: null, artifact: null, reason: `no promptly-ci run for ${sha}` };
  const arts = artifacts?.artifacts ?? [];
  let waitFor = null;
  for (const r of candidates) {
    const state = runState(r, jobsByRun[r.id]);
    if (state === 'dead') continue;
    const a =
      state === 'ready' &&
      arts.find(
        (x) =>
          x.name === name &&
          x.expired === false &&
          x.workflow_run?.id === r.id &&
          x.workflow_run?.head_sha === sha &&
          sameRepo(x.workflow_run?.head_repository_id, x.workflow_run?.repository_id),
      );
    if (a) {
      return { action: 'reuse', run: r.id, artifact: a.id, reason: `run ${r.id} (attempt ${r.run_attempt ?? 1}, ${r.status}), artifact ${a.id}` };
    }
    // Ready but the artifact is not listed yet (upload just finished), or still building: wait for
    // it while the run is running. A finished run without the artifact cannot get one any more.
    if (waitFor === null && r.status !== 'completed') waitFor = r;
  }
  if (waitFor) {
    return { action: 'wait', run: waitFor.id, artifact: null, reason: `promptly-ci run ${waitFor.id} for ${sha} is ${waitFor.status}; its js and ios-build jobs have not finished with success yet` };
  }
  return { action: 'build', run: null, artifact: null, reason: `no promptly-ci run for ${sha} has successful js and ios-build jobs and a non-expired ${name} artifact` };
}

function main(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 2) {
    const k = argv[i];
    if (!['--sha', '--runs', '--artifacts', '--jobs-dir'].includes(k) || argv[i + 1] === undefined) {
      console.error(`pickCiApp: bad argument ${k}`);
      return 2;
    }
    args[k.slice(2)] = argv[i + 1];
  }
  if (!/^[0-9a-f]{40}$/.test(args.sha ?? '') || !args.runs || !args.artifacts) {
    console.error('pickCiApp: usage: --sha <40-hex commit> --runs runs.json --artifacts artifacts.json [--jobs-dir DIR]');
    return 2;
  }
  let runs;
  let artifacts;
  const jobsByRun = {};
  try {
    runs = JSON.parse(fs.readFileSync(args.runs, 'utf8'));
    artifacts = JSON.parse(fs.readFileSync(args.artifacts, 'utf8'));
    if (args['jobs-dir']) {
      for (const f of fs.readdirSync(args['jobs-dir'])) {
        const m = /^(\d+)\.json$/.exec(f);
        if (m) jobsByRun[m[1]] = JSON.parse(fs.readFileSync(path.join(args['jobs-dir'], f), 'utf8'));
      }
    }
  } catch (e) {
    console.error(`pickCiApp: cannot read the API responses: ${e.message}`);
    return 2;
  }
  const { action, run, reason } = pickRun({ sha: args.sha, runs, artifacts, jobsByRun });
  console.error(`pickCiApp: ${action}: ${reason}`);
  process.stdout.write(action === 'build' ? 'build\n' : `${action} ${run}\n`);
  return 0;
}

module.exports = { pickRun, runState, WORKFLOW, ARTIFACT, NEEDED_JOBS };

if (require.main === module) process.exit(main(process.argv.slice(2)));
