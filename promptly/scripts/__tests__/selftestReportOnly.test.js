/**
 * B118: the Android media self-test burns in two extra report-only cases (burnin-rtl.mp4,
 * burnin-highlight.mp4). selftest-android.sh pulls them and selftest-verify.py reports on them in
 * lines that start with "REPORT-ONLY", never in its "host check:" verdict (the CI gate greps
 * '^host check: PASS') and never in its exit status. Missing files print a skip line (iOS never makes
 * them).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync, execFileSync } = require('child_process');

const REPO = path.resolve(__dirname, '..', '..', '..');
const VERIFY = path.join(REPO, '.github', 'scripts', 'selftest-verify.py');
const read = (rel) => fs.readFileSync(path.join(REPO, rel), 'utf8');
const which = (c) => spawnSync('sh', ['-c', `command -v ${c}`], { encoding: 'utf8' }).stdout.trim();
const PY = which('python3');
const hasFfmpeg = !!which('ffmpeg') && !!which('ffprobe');

let tmp;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'selftest-verify-'));
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

/** Runs the verifier on `dir`; `noFfmpeg` hides ffmpeg/ffprobe from it. */
function verify(dir, { noFfmpeg = false } = {}) {
  let env = process.env;
  if (noFfmpeg) {
    const bin = path.join(tmp, 'bin');
    fs.mkdirSync(bin, { recursive: true });
    fs.symlinkSync(PY, path.join(bin, 'python3'));
    env = { ...process.env, PATH: bin };
  }
  return spawnSync(PY, ['-I', VERIFY, dir], { encoding: 'utf8', env });
}

describe('selftest-android.sh (B118)', () => {
  it('pulls the two report-only outputs with the gated ones, and still gates only on the host check verdict', () => {
    const s = read('.github/scripts/selftest-android.sh');
    expect(s).toMatch(/^for f in clip\.mp4 burnin\.mp4 mux\.mp4 burnin-rtl\.mp4 burnin-highlight\.mp4; do/m);
    expect(s).toContain("grep -q '^host check: PASS' e2e/selftest/host-check.txt");
    expect(s).toContain("grep -q '^media self-test (android): PASS' e2e/selftest/report.txt");
  });
});

describe('selftest-verify.py report-only cases (B118)', () => {
  it('prints a skip line for each missing report-only file and exits 0', () => {
    const r = verify(tmp, { noFfmpeg: true });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('host check: FAIL (missing files)');
    expect(r.stdout).toContain('REPORT-ONLY SKIP host:burnInRtl: burnin-rtl.mp4 not found');
    expect(r.stdout).toContain('REPORT-ONLY SKIP host:burnInHighlight: burnin-highlight.mp4 not found');
  });

  it('an error in a report-only case is printed as REPORT-ONLY ERROR, never as the verdict, and exits 0', () => {
    for (const f of ['clip.mp4', 'burnin.mp4', 'mux.mp4', 'burnin-rtl.mp4', 'burnin-highlight.mp4']) fs.writeFileSync(path.join(tmp, f), 'x');
    const r = verify(tmp, { noFfmpeg: true });
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/^REPORT-ONLY ERROR host:burnInRtl: /m);
    expect(r.stdout).toMatch(/^REPORT-ONLY ERROR host:burnInHighlight: /m);
    // Exactly one verdict line, from the gated checks.
    expect(r.stdout.match(/^host check: /gm)).toHaveLength(1);
  });

  (hasFfmpeg ? it : it.skip)(
    'failing report-only cases leave "host check: PASS" (real ffmpeg, synthetic outputs)',
    () => {
      const clip = path.join(tmp, 'clip.mp4');
      fs.copyFileSync(path.join(REPO, 'promptly', 'assets', 'selftest', 'clip.mp4'), clip);
      const ff = (...a) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a]);
      // A drawn "caption" in the caption band (70 % of 640 px).
      ff('-i', clip, '-vf', 'drawbox=x=60:y=430:w=240:h=36:color=white:t=fill', '-c:a', 'copy', path.join(tmp, 'burnin.mp4'));
      ff('-i', clip, '-i', path.join(REPO, 'promptly', 'assets', 'selftest', 'beep.wav'), '-filter_complex', '[1:a]adelay=500[a]', '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-t', '2', path.join(tmp, 'mux.mp4'));
      // Report-only outputs that fail: no caption at all, and a caption with no highlight.
      fs.copyFileSync(clip, path.join(tmp, 'burnin-rtl.mp4'));
      fs.copyFileSync(path.join(tmp, 'burnin.mp4'), path.join(tmp, 'burnin-highlight.mp4'));
      // An app report with report-only lines: "REPORT-ONLY ... burnInRtl" is not the simulator skip.
      fs.writeFileSync(
        path.join(tmp, 'report.txt'),
        // "REPORT-ONLY SKIP burnInRtl" contains "SKIP burnIn": the old substring check took it for
        // the iOS Simulator skip and dropped the burn-in checks; only "^SKIP burnIn:" counts now.
        'media self-test (android): PASS\nPASS burnIn: finished\nreport-only (not part of the verdict):\nREPORT-ONLY SKIP burnInRtl: x\n',
      );
      const r = verify(tmp);
      expect(r.status).toBe(0);
      expect(r.stdout).toMatch(/^PASS host:captionsDrawn: /m);
      expect(r.stdout).toMatch(/^host check: PASS$/m);
      expect(r.stdout).toMatch(/^REPORT-ONLY FAIL host:burnInRtlCaptionsDrawn: /m);
      expect(r.stdout).toMatch(/^REPORT-ONLY FAIL host:burnInHighlightMoves: highlight pixels 0 at 0.25 s/m);
    },
    60_000,
  );

  (hasFfmpeg ? it : it.skip)(
    'report-only cases PASS on outputs that show them (real ffmpeg, synthetic outputs)',
    () => {
      const clip = path.join(tmp, 'clip.mp4');
      fs.copyFileSync(path.join(REPO, 'promptly', 'assets', 'selftest', 'clip.mp4'), clip);
      const ff = (...a) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a]);
      ff('-i', clip, '-vf', 'drawbox=x=60:y=430:w=240:h=36:color=white:t=fill', '-c:a', 'copy', path.join(tmp, 'burnin.mp4'));
      ff('-i', clip, '-i', path.join(REPO, 'promptly', 'assets', 'selftest', 'beep.wav'), '-filter_complex', '[1:a]adelay=500[a]', '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-t', '2', path.join(tmp, 'mux.mp4'));
      fs.copyFileSync(path.join(tmp, 'burnin.mp4'), path.join(tmp, 'burnin-rtl.mp4'));
      // The highlight colour (#FFE14D) on the first word early and on the last word late.
      ff(
        '-i', clip, '-vf',
        "drawbox=x=70:y=432:w=50:h=30:color=0xFFE14D:t=fill:enable='lt(t,0.5)',drawbox=x=240:y=432:w=50:h=30:color=0xFFE14D:t=fill:enable='gte(t,1.5)'",
        '-c:a', 'copy', path.join(tmp, 'burnin-highlight.mp4'),
      );
      const r = verify(tmp);
      expect(r.status).toBe(0);
      expect(r.stdout).toMatch(/^host check: PASS$/m);
      expect(r.stdout).toMatch(/^REPORT-ONLY PASS host:burnInRtlCaptionsDrawn: /m);
      expect(r.stdout).toMatch(/^REPORT-ONLY PASS host:burnInHighlightMoves: /m);
    },
    60_000,
  );

  (hasFfmpeg ? it : it.skip)(
    'the iOS Simulator skip ("SKIP burnIn: ...") still checks only the mux and passes',
    () => {
      const clip = path.join(tmp, 'clip.mp4');
      fs.copyFileSync(path.join(REPO, 'promptly', 'assets', 'selftest', 'clip.mp4'), clip);
      execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', clip, '-i', path.join(REPO, 'promptly', 'assets', 'selftest', 'beep.wav'), '-filter_complex', '[1:a]adelay=500[a]', '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-t', '2', path.join(tmp, 'mux.mp4')]);
      fs.writeFileSync(path.join(tmp, 'report.txt'), 'media self-test (ios): PASS\nSKIP burnIn: iOS Simulator: not run (Apple renderer crash)\n');
      const r = verify(tmp);
      expect(r.stdout).toContain('SKIP host:burnin');
      expect(r.stdout).toMatch(/^host check: PASS$/m);
    },
    60_000,
  );
});
