/**
 * B63: .github/scripts/e2e-summary.py turns Maestro JUnit files, the B45 gate files and screenshot
 * folders into the job-summary table. Its self-test covers a failed and a passed flow, a pass on
 * retry, a missing report, gate files, and a screenshot set that is short (warning) or complete.
 * The e2e scripts must pass Maestro the JUnit output the summary reads.
 */
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

const SCRIPTS = path.resolve(__dirname, '../../../.github/scripts');

describe('e2e results summary (B63)', () => {
  it('passes its self-test', () => {
    const r = spawnSync('python3', [path.join(SCRIPTS, 'e2e-summary.py'), '--self-test'], { encoding: 'utf8' });
    expect(r.error).toBeUndefined();
    expect(r.stdout).toContain('self-test: ok');
    expect(r.status).toBe(0);
  });

  it.each([
    ['android-e2e.sh', 'e2e/report.xml'],
    ['ios-e2e.sh', 'e2e-ios/report.xml'],
  ])('%s writes the core run as JUnit and calls the summary', (script, report) => {
    const text = fs.readFileSync(path.join(SCRIPTS, script), 'utf8');
    const core = text.split('\n').filter((l) => !/^\s*#/.test(l) && /maestro\b.*\btest\b.*\s\.maestro\/\s.*--exclude-tags/.test(l));
    expect(core.length).toBeGreaterThan(0);
    // A whole-suite retry (iOS: driver did not start) writes <report>.retry.xml, which the summary prefers.
    const out = new RegExp(`--format junit --output ${report.replace('.xml', '')}(\\.retry)?\\.xml\\s`);
    for (const line of core) expect(line).toMatch(out);
    expect(text).toMatch(/e2e-summary\.py --platform \w+ \\\n\s+--junit core:gating:/);
  });
});
