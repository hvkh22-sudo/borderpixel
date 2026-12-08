#!/usr/bin/env node
/**
 * Bundle size budget. Usage: node scripts/check-bundle-size.mjs <expo export output dir>
 * Fails (exit 1) when the JS bundle or the bundled assets grow past the budget in
 * scripts/bundle-budget.json, and prints the largest files so the cause is visible.
 * Raise the budget only on purpose, in the same commit as the growth, with the reason.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const dir = process.argv[2];
if (!dir) {
  console.error('usage: check-bundle-size.mjs <export dir>');
  process.exit(2);
}
const budget = JSON.parse(readFileSync(new URL('./bundle-budget.json', import.meta.url), 'utf8'));

const files = [];
(function walk(d) {
  for (const name of readdirSync(d)) {
    const p = join(d, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p);
    else files.push({ path: relative(dir, p), bytes: st.size });
  }
})(dir);

const isJs = (f) => /_expo\/static\/js\//.test(f.path);
const isAsset = (f) => f.path.startsWith('assets/');
const sum = (list) => list.reduce((n, f) => n + f.bytes, 0);
const js = sum(files.filter(isJs));
const assets = sum(files.filter(isAsset));
const mb = (b) => `${(b / 1024 / 1024).toFixed(2)} MB`;

let failed = false;
for (const [name, value, limit] of [
  ['js', js, budget.jsBytes],
  ['assets', assets, budget.assetBytes],
]) {
  const ok = value <= limit;
  failed ||= !ok;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: ${mb(value)} (budget ${mb(limit)}, ${((value / limit) * 100).toFixed(0)} %)`);
}
console.log('largest files:');
for (const f of [...files].sort((a, b) => b.bytes - a.bytes).slice(0, 8)) console.log(`  ${mb(f.bytes).padStart(9)}  ${f.path}`);
process.exit(failed ? 1 : 0);
