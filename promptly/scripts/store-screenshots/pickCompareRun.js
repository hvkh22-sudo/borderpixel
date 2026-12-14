#!/usr/bin/env node
/**
 * B101: the earlier promptly-store-screenshots run of the same commit whose PNGs job compare-apps
 * compares with this run's, to prove that the reused promptly-ci app and an app built in the store
 * workflow give the same screenshots. Only a run that used the OTHER kind of app qualifies: when this
 * run reused the promptly-ci app, a run that built its own; when this run built (input rebuild), a run
 * that reused it. Report only: nothing gates on it.
 *
 *   node scripts/store-screenshots/pickCompareRun.js --sha SHA --this-run ID --this-source reused|built \
 *     --runs runs.json --artifacts-dir DIR
 *
 * runs.json     GET /repos/{repo}/actions/workflows/promptly-store-screenshots.yml/runs?head_sha=SHA
 * DIR/<id>.json GET /repos/{repo}/actions/runs/<id>/artifacts?per_page=100  (one file per run)
 *
 * A run built its own app exactly when it has a promptly-store-sim-app artifact (job build-app
 * uploads it, expired or not it stays listed); otherwise it reused the promptly-ci app. It must
 * still hold a non-expired promptly-store-screenshots artifact (the raw en/he iPhone and iPad PNGs).
 * Prints "<run id> <reused|built>" for the newest such run, or nothing. Exit 2 on bad arguments or
 * unreadable JSON. No dependencies.
 */
const fs = require('fs');
const path = require('path');

const WORKFLOW = '.github/workflows/promptly-store-screenshots.yml';
const SHOTS = 'promptly-store-screenshots';
const BUILT_APP = 'promptly-store-sim-app';

const newestFirst = (a, b) =>
  String(b.run_started_at ?? b.created_at ?? '').localeCompare(String(a.run_started_at ?? a.created_at ?? '')) || b.id - a.id;

/** 'built' or 'reused' from a run's artifacts listing, or null without a usable screenshot artifact. */
function runSource(artifacts) {
  const list = artifacts?.artifacts;
  if (!Array.isArray(list)) return null;
  if (!list.some((a) => a.name === SHOTS && a.expired === false)) return null;
  return list.some((a) => a.name === BUILT_APP) ? 'built' : 'reused';
}

/** Returns { run, source, reason } with run = null when no run qualifies. */
function pickCompareRun({ sha, thisRun, thisSource, runs, artifactsByRun = {} }) {
  const want = thisSource === 'reused' ? 'built' : 'reused';
  const candidates = (runs?.workflow_runs ?? [])
    .filter(
      (r) =>
        String(r.id) !== String(thisRun) &&
        r.head_sha === sha &&
        (r.path === WORKFLOW || String(r.path ?? '').startsWith(`${WORKFLOW}@`)) &&
        r.head_repository?.id != null &&
        r.head_repository.id === r.repository?.id,
    )
    .sort(newestFirst);
  for (const r of candidates) {
    if (runSource(artifactsByRun[r.id]) === want) return { run: r.id, source: want, reason: `store run ${r.id} used the ${want} app` };
  }
  return { run: null, source: null, reason: `no other store run of ${sha} with a ${want} app and non-expired ${SHOTS}` };
}

function main(argv) {
  const args = {};
  const keys = ['--sha', '--this-run', '--this-source', '--runs', '--artifacts-dir'];
  for (let i = 0; i < argv.length; i += 2) {
    const k = argv[i];
    if (!keys.includes(k) || argv[i + 1] === undefined) {
      console.error(`pickCompareRun: bad argument ${k}`);
      return 2;
    }
    args[k.slice(2)] = argv[i + 1];
  }
  if (
    !/^[0-9a-f]{40}$/.test(args.sha ?? '') ||
    !/^\d+$/.test(args['this-run'] ?? '') ||
    !['reused', 'built'].includes(args['this-source']) ||
    !args.runs ||
    !args['artifacts-dir']
  ) {
    console.error('pickCompareRun: usage: --sha <40-hex> --this-run <id> --this-source reused|built --runs runs.json --artifacts-dir DIR');
    return 2;
  }
  let runs;
  const artifactsByRun = {};
  try {
    runs = JSON.parse(fs.readFileSync(args.runs, 'utf8'));
    for (const f of fs.readdirSync(args['artifacts-dir'])) {
      const m = /^(\d+)\.json$/.exec(f);
      if (m) artifactsByRun[m[1]] = JSON.parse(fs.readFileSync(path.join(args['artifacts-dir'], f), 'utf8'));
    }
  } catch (e) {
    console.error(`pickCompareRun: cannot read the API responses: ${e.message}`);
    return 2;
  }
  const { run, source, reason } = pickCompareRun({ sha: args.sha, thisRun: args['this-run'], thisSource: args['this-source'], runs, artifactsByRun });
  console.error(`pickCompareRun: ${reason}`);
  if (run) process.stdout.write(`${run} ${source}\n`);
  return 0;
}

module.exports = { pickCompareRun, runSource, WORKFLOW, SHOTS, BUILT_APP };

if (require.main === module) process.exit(main(process.argv.slice(2)));
