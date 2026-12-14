/**
 * B70: .github/scripts/safe-zone-side.py checks on which side flow 19's screenshots show the wide
 * safe-zone band. It ports the band geometry, so its fractions must match safeZones.ts, and its
 * self-test (synthetic screenshots: band on the right passes, a mirrored one is flagged, none is
 * unclear) must pass. The check itself is report-only on CI.
 *
 * Real shots (wave 7): fixtures/safe-zone-19-{he,en}.pgm.gz are flow 19's screenshots from android-e2e
 * job 151409784803 (run 49214478754), decoded from the job log's SHOT blocks (360 px JPEG) and stored
 * as gzipped 270-column PGM, so the script reads them without Pillow or ImageMagick. They must PASS,
 * and the same shots flipped left to right (--mirror) must be MIRRORED. safe-zone-none-home.pgm.gz
 * (the large-text tour's home screen from the same job, no guide on screen) must not PASS either way.
 */
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

import { SAFE_ZONE } from '../features/recording/safeZones';

const SCRIPT = path.resolve(__dirname, '../../../.github/scripts/safe-zone-side.py');
const FIXTURES = path.join(__dirname, 'fixtures');

/** The verdict word the script prints for one image (PASS, MIRRORED, UNCLEAR), or the whole output. */
function verdict(file: string, mirror = false): string {
  const args = [SCRIPT, ...(mirror ? ['--mirror'] : []), path.join(FIXTURES, file)];
  const r = spawnSync('python3', args, { encoding: 'utf8' });
  expect(r.error).toBeUndefined();
  // Report only: the script always exits 0, whatever the verdict.
  expect(r.status).toBe(0);
  return /safe-zone side \S+(?: \(mirrored by --mirror\))?: (PASS|MIRRORED|UNCLEAR) /.exec(r.stdout)?.[1] ?? r.stdout + r.stderr;
}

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

  it.each(['safe-zone-19-he.pgm.gz', 'safe-zone-19-en.pgm.gz'])('passes the real CI shot %s and flags its mirror', (file) => {
    expect(verdict(file)).toBe('PASS');
    expect(verdict(file, true)).toBe('MIRRORED');
  });

  it('does not pass a real screen without the guide, either way round', () => {
    expect(verdict('safe-zone-none-home.pgm.gz')).toBe('UNCLEAR');
    expect(verdict('safe-zone-none-home.pgm.gz', true)).toBe('UNCLEAR');
  });
});
