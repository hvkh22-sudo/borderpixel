/**
 * B70: .github/scripts/safe-zone-side.py checks on which side flow 19's screenshots show the wide
 * safe-zone band. It ports the band geometry, so its fractions must match safeZones.ts, and its
 * self-test (synthetic screenshots: band on the right passes, a mirrored one is flagged, none is
 * unclear) must pass. The check itself is report-only on CI.
 */
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

import { SAFE_ZONE } from '../features/recording/safeZones';

const SCRIPT = path.resolve(__dirname, '../../../.github/scripts/safe-zone-side.py');

describe('safe-zone side check (B70)', () => {
  it('uses the same band fractions as safeZones.ts', () => {
    const text = fs.readFileSync(SCRIPT, 'utf8');
    const m = /^SAFE_ZONE = \{([^}]*)\}/m.exec(text);
    expect(m).not.toBeNull();
    const py = Object.fromEntries([...m![1]!.matchAll(/"(\w+)":\s*([\d.]+)/g)].map((x) => [x[1], Number(x[2])]));
    expect(py).toEqual({ ...SAFE_ZONE });
    expect(text).toMatch(/^FRAME_ASPECT = 9 \/ 16$/m);
  });

  it('passes its self-test (right band PASS, mirrored band MIRRORED, no band UNCLEAR)', () => {
    const r = spawnSync('python3', [SCRIPT, '--self-test'], { encoding: 'utf8' });
    expect(r.error).toBeUndefined();
    expect(r.stdout).not.toContain('FAIL');
    expect(r.status).toBe(0);
  });
});
