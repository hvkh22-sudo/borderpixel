import {
  CLIP_DURATION_MS,
  SELFTEST_HIGHLIGHT_CUE,
  SELFTEST_HIGHLIGHT_STYLE,
  SELFTEST_RTL_CUE,
  checkBurnIn,
  checkBurnInExtra,
  checkInput,
  checkMux,
  displaySize,
  findToneOnsetMs,
  formatSelfTest,
  oldAudioRemovedCheck,
  pcm16ToMono,
  rmsBetween,
  summarize,
  timingCheck,
} from '../mediaSelfTest';
import { burnInPayload } from '../../captions/burnIn';
import { CAPTION_STYLES } from '../../captions/captionStyles';

const clip = { width: 360, height: 640, durationMs: 2000, rotation: 0, hasAudio: true };

/** Silence with a 1 kHz tone of amplitude 0.5 from `fromMs` to `toMs`. */
function tone(totalMs: number, fromMs: number, toMs: number, sampleRate = 16000): Float32Array {
  const out = new Float32Array(Math.round((totalMs * sampleRate) / 1000));
  for (let i = 0; i < out.length; i++) {
    const t = (i * 1000) / sampleRate;
    if (t >= fromMs && t < toMs) out[i] = 0.5 * Math.sin((2 * Math.PI * 1000 * i) / sampleRate);
  }
  return out;
}

describe('media self-test checks', () => {
  it('uses the reported size as the display size (native already applied rotation)', () => {
    // A portrait burn-in that Media3 stored as landscape + 90° is reported 360×640 by the module.
    expect(displaySize({ width: 360, height: 640 })).toEqual({ width: 360, height: 640 });
    const rotatedOutput = { ...clip, rotation: 90 };
    const [size] = checkBurnIn(clip, rotatedOutput);
    expect(size).toMatchObject({ id: 'burnInSize', ok: true, detail: '360×640 → 360×640 (rotation 90°)' });
  });

  it('accepts the fixture and rejects a wrong one', () => {
    expect(checkInput(clip).ok).toBe(true);
    expect(checkInput({ ...clip, hasAudio: false }).ok).toBe(false);
    expect(checkInput({ ...clip, durationMs: 1000 }).ok).toBe(false);
    expect(checkInput({ ...clip, rotation: 90 }).ok).toBe(true);
    expect(checkInput({ ...clip, width: 640, height: 360 }).ok).toBe(false);
  });

  it('burn-in must keep size, length and audio', () => {
    expect(checkBurnIn(clip, { ...clip, durationMs: 2033 }).every((c) => c.ok)).toBe(true);
    const lost = checkBurnIn(clip, { ...clip, hasAudio: false });
    expect(lost.find((c) => c.id === 'burnInAudio')?.ok).toBe(false);
    const resized = checkBurnIn(clip, { ...clip, width: 720, height: 1280 });
    expect(resized.find((c) => c.id === 'burnInSize')?.ok).toBe(false);
    const short = checkBurnIn(clip, { ...clip, durationMs: 1500 });
    expect(short.find((c) => c.id === 'burnInDuration')).toMatchObject({ ok: false, detail: '1500 ms (-500 ms)' });
  });

  it('mux must keep length and add audio', () => {
    expect(checkMux(clip, clip).every((c) => c.ok)).toBe(true);
    expect(checkMux(clip, { ...clip, hasAudio: false }).find((c) => c.id === 'muxAudio')?.ok).toBe(false);
    expect(checkMux(clip, { ...clip, durationMs: CLIP_DURATION_MS + 1000 }).find((c) => c.id === 'muxDuration')?.ok).toBe(false);
  });

  it('timing passes within 40 ms and fails beyond or when missing', () => {
    expect(timingCheck('muxAudioTiming', 700, 725).ok).toBe(true);
    expect(timingCheck('muxAudioTiming', 700, 650).ok).toBe(false);
    expect(timingCheck('muxAudioTiming', 700, null)).toMatchObject({ ok: false, detail: 'no beep found (expected at 700 ms)' });
  });
});

describe('tone detection', () => {
  it('finds a beep onset within a millisecond', () => {
    const s = tone(2000, 700, 800);
    expect(findToneOnsetMs(s, 16000)).toBeGreaterThanOrEqual(700);
    expect(findToneOnsetMs(s, 16000)).toBeLessThan(701.5);
  });

  it('ignores low noise and reports silence as none', () => {
    const s = new Float32Array(16000).map((_, i) => 0.01 * Math.sin(i));
    expect(findToneOnsetMs(s, 16000)).toBeNull();
    expect(findToneOnsetMs(new Float32Array(0), 16000)).toBeNull();
  });

  it('finds the first of two beeps', () => {
    const a = tone(2000, 300, 400);
    const b = tone(2000, 1000, 1100);
    const both = a.map((v, i) => v + b[i]!);
    expect(Math.round(findToneOnsetMs(both, 16000)!)).toBe(300);
  });

  it('measures level between two times', () => {
    const s = tone(2000, 1000, 1100);
    expect(rmsBetween(s, 16000, 1000, 1100)).toBeCloseTo(0.5 / Math.SQRT2, 2);
    expect(rmsBetween(s, 16000, 0, 900)).toBe(0);
    expect(rmsBetween(s, 16000, 500, 500)).toBe(0);
  });

  it('flags leftover camera audio after a mux', () => {
    expect(oldAudioRemovedCheck(0.001, 0.35).ok).toBe(true);
    expect(oldAudioRemovedCheck(0.2, 0.35).ok).toBe(false);
    expect(oldAudioRemovedCheck(0, 0).ok).toBe(false);
  });

  it('decodes 16-bit PCM, first channel only', () => {
    const bytes = new Uint8Array(8);
    const v = new DataView(bytes.buffer);
    v.setInt16(0, 16384, true);
    v.setInt16(2, -32768, true);
    v.setInt16(4, -16384, true);
    v.setInt16(6, 32767, true);
    expect(Array.from(pcm16ToMono(bytes))).toEqual([0.5, -1, -0.5, 32767 / 32768]);
    expect(Array.from(pcm16ToMono(bytes, 2))).toEqual([0.5, -0.5]);
  });
});

describe('summary and text', () => {
  it('passes only when there are checks and none failed', () => {
    expect(summarize([]).ok).toBe(false);
    expect(summarize([{ id: 'input', ok: true, detail: '' }])).toEqual({ passed: 1, failed: 0, ok: true });
    expect(summarize([{ id: 'input', ok: true, detail: '' }, { id: 'mux', ok: false, detail: 'x' }])).toEqual({ passed: 1, failed: 1, ok: false });
    // A skipped check neither passes nor fails; only skipped checks is not a pass.
    expect(summarize([{ id: 'input', ok: true, detail: '' }, { id: 'burnIn', ok: true, skipped: true, detail: '' }])).toEqual({ passed: 1, failed: 0, ok: true });
    expect(summarize([{ id: 'burnIn', ok: true, skipped: true, detail: '' }]).ok).toBe(false);
    expect(formatSelfTest([{ id: 'burnIn', ok: true, skipped: true, detail: 'sim' }], 'ios')).toBe('media self-test (ios): FAIL 0\nSKIP burnIn: sim');
  });

  it('formats one line per check', () => {
    const text = formatSelfTest(
      [
        { id: 'input', ok: true, detail: '360×640' },
        { id: 'mux', ok: false, detail: 'boom' },
      ],
      'android',
    );
    expect(text).toBe('media self-test (android): FAIL 1\nPASS input: 360×640\nFAIL mux: boom');
  });

  it('keeps report-only checks out of the verdict and prints them in their own labeled block', () => {
    const text = formatSelfTest(
      [
        { id: 'input', ok: true, detail: '360×640' },
        { id: 'burnInRtl', ok: false, reportOnly: true, detail: 'boom' },
        { id: 'burnInHighlight', ok: true, reportOnly: true, detail: 'finished' },
        { id: 'mux', ok: true, detail: 'finished' },
      ],
      'android',
    );
    expect(text).toBe(
      [
        'media self-test (android): PASS',
        'PASS input: 360×640',
        'PASS mux: finished',
        'report-only (not part of the verdict):',
        'REPORT-ONLY FAIL burnInRtl: boom',
        'REPORT-ONLY PASS burnInHighlight: finished',
      ].join('\n'),
    );
    // The CI gate's grep still matches, and no report-only line starts like a gated one.
    expect(text).toMatch(/^media self-test \(android\): PASS/);
    expect(text.split('\n').filter((l) => /burnIn(Rtl|Highlight)/.test(l)).every((l) => l.startsWith('REPORT-ONLY '))).toBe(true);
    expect(summarize([{ id: 'input', ok: true, detail: '' }, { id: 'burnInRtl', ok: false, reportOnly: true, detail: '' }])).toEqual({ passed: 1, failed: 0, ok: true });
    // Report-only checks alone are not a pass, and a gated failure still fails.
    expect(summarize([{ id: 'burnInRtl', ok: true, reportOnly: true, detail: '' }]).ok).toBe(false);
    expect(formatSelfTest([{ id: 'mux', ok: false, detail: 'x' }, { id: 'burnInRtl', ok: true, reportOnly: true, detail: 'y' }], 'android').split('\n')[0]).toBe('media self-test (android): FAIL 1');
    // No block when there are none (unchanged report on iOS).
    expect(formatSelfTest([{ id: 'input', ok: true, detail: 'a' }], 'ios')).toBe('media self-test (ios): PASS\nPASS input: a');
  });
});

describe('extra burn-in cases (B118, report-only)', () => {
  it('folds finished + size / length / audio into one report-only check', () => {
    const good = checkBurnInExtra('burnInRtl', clip, { ...clip, durationMs: 2010 });
    expect(good).toEqual({ id: 'burnInRtl', ok: true, reportOnly: true, detail: 'finished; 360×640 → 360×640; 2010 ms (+10 ms); audio track kept' });
    const bad = checkBurnInExtra('burnInHighlight', clip, { ...clip, hasAudio: false });
    expect(bad).toMatchObject({ id: 'burnInHighlight', ok: false, reportOnly: true });
    expect(bad.detail).toBe('finished; 360×640 → 360×640; 2000 ms (+0 ms); (bad) no audio track');
    expect(checkBurnInExtra('burnInHighlight', clip, { ...clip, width: 720 }).ok).toBe(false);
  });

  it('the RTL cue gets the RLM prefix in the burn-in payload', () => {
    expect(burnInPayload([SELFTEST_RTL_CUE], 'clean', 'lower', false).cues[0]!.text).toBe(`\u200F${SELFTEST_RTL_CUE.text}`);
  });

  it('the highlight cue keeps valid word timing and its style has a highlight colour', () => {
    expect(CAPTION_STYLES[SELFTEST_HIGHLIGHT_STYLE].highlightColor).toBeTruthy();
    const p = burnInPayload([SELFTEST_HIGHLIGHT_CUE], SELFTEST_HIGHLIGHT_STYLE, 'lower', true);
    expect(p.style.highlightColor).toBe(CAPTION_STYLES[SELFTEST_HIGHLIGHT_STYLE].highlightColor);
    expect(p.cues[0]!.words).toHaveLength(4);
    // selftest-verify.py reads 0.25 s ('one' lit) and 1.75 s ('four' lit).
    expect(SELFTEST_HIGHLIGHT_CUE.words![0]).toMatchObject({ text: 'one', startMs: 0, endMs: 500 });
    expect(SELFTEST_HIGHLIGHT_CUE.words![3]).toMatchObject({ text: 'four', startMs: 1500, endMs: 2000 });
  });
});
