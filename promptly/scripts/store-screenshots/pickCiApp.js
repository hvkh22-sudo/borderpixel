#!/usr/bin/env node
/**
 * B101: which promptly-ci run's simulator app (artifact promptly-ios-sim-app) the store-screenshot
 * workflow can reuse instead of building the app again (about 45 min of macOS time).
 *
 *   node scripts/store-screenshots/pickCiApp.js --sha SHA --runs runs.json --artifacts artifacts.json
 *
 * runs.json       GET /repos/{repo}/actions/workflows/promptly-ci.yml/runs?head_sha=SHA&status=success
 * artifacts.json  GET /repos/{repo}/actions/artifacts?name=promptly-ios-sim-app&per_page=100
 *
 * Prints the id of the newest promptly-ci run that (1) is for exactly this commit, (2) finished
 * with conclusion "success" (so its js job, including the test that ios-build sets no EXPO_PUBLIC_*
 * flag, passed at this commit, and ios-e2e ran the app), (3) ran in this repository, not a fork, and
 * (4) still holds a non-expired promptly-ios-sim-app artifact. Prints nothing when no run qualifies
 * (the workflow then builds the app as before). Exit 2 on bad arguments or unreadable JSON.
 * No dependencies.
 */
const fs = require('fs');

const WORKFLOW = '.github/workflows/promptly-ci.yml';
const ARTIFACT = 'promptly-ios-sim-app';

const sameRepo = (a, b) => a != null && b != null && a === b;
const newestFirst = (a, b) =>
  String(b.run_started_at ?? b.created_at ?? '').localeCompare(String(a.run_started_at ?? a.created_at ?? '')) || b.id - a.id;

/**
 * runs: the runs API response ({ workflow_runs: [...] }); artifacts: the artifacts API response
 * ({ artifacts: [...] }). Returns { run, artifact, reason } with run = null when nothing qualifies.
 */
function pickRun({ sha, runs, artifacts, name = ARTIFACT }) {
  const candidates = (runs?.workflow_runs ?? [])
    .filter(
      (r) =>
        r.head_sha === sha &&
        r.conclusion === 'success' &&
        (r.path === WORKFLOW || String(r.path ?? '').startsWith(`${WORKFLOW}@`)) &&
        sameRepo(r.head_repository?.id, r.repository?.id),
    )
    .sort(newestFirst);
  if (candidates.length === 0) return { run: null, artifact: null, reason: `no successful promptly-ci run for ${sha}` };
  const arts = artifacts?.artifacts ?? [];
  for (const r of candidates) {
    const a = arts.find(
      (x) =>
        x.name === name &&
        x.expired === false &&
        x.workflow_run?.id === r.id &&
        x.workflow_run?.head_sha === sha &&
        sameRepo(x.workflow_run?.head_repository_id, x.workflow_run?.repository_id),
    );
    if (a) return { run: r.id, artifact: a.id, reason: `run ${r.id} (attempt ${r.run_attempt ?? 1}), artifact ${a.id}` };
  }
  return { run: null, artifact: null, reason: `successful promptly-ci run(s) for ${sha}, but no non-expired ${name} artifact` };
}

function main(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 2) {
    const k = argv[i];
    if (!['--sha', '--runs', '--artifacts'].includes(k) || argv[i + 1] === undefined) {
      console.error(`pickCiApp: bad argument ${k}`);
      return 2;
    }
    args[k.slice(2)] = argv[i + 1];
  }
  if (!/^[0-9a-f]{40}$/.test(args.sha ?? '') || !args.runs || !args.artifacts) {
    console.error('pickCiApp: usage: --sha <40-hex commit> --runs runs.json --artifacts artifacts.json');
    return 2;
  }
  let runs;
  let artifacts;
  try {
    runs = JSON.parse(fs.readFileSync(args.runs, 'utf8'));
    artifacts = JSON.parse(fs.readFileSync(args.artifacts, 'utf8'));
  } catch (e) {
    console.error(`pickCiApp: cannot read the API responses: ${e.message}`);
    return 2;
  }
  const { run, reason } = pickRun({ sha: args.sha, runs, artifacts });
  console.error(`pickCiApp: ${run ? 'reuse' : 'build'}: ${reason}`);
  if (run) process.stdout.write(`${run}\n`);
  return 0;
}

module.exports = { pickRun, WORKFLOW, ARTIFACT };

if (require.main === module) process.exit(main(process.argv.slice(2)));
