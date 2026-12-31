/**
 * Media self-test (Diagnostics): runs the real native burn-in and audio mux on a bundled 2 s clip and
 * checks the outputs. It exists because that native code otherwise only compiles in CI; this runs it
 * on the emulator / simulator in CI, and on a phone from Diagnostics.
 *
 * Fixtures (scripts/generate-selftest-media.sh):
 * - clip.mp4: 360x640, 2000 ms, mono AAC with a 1 kHz beep starting at CLIP_BEEP_MS.
 * - beep.wav: 1000 ms, 16 kHz mono, a 1 kHz beep starting at WAV_BEEP_MS.
 *
 * Pure logic only (expectations, tone detection, verdicts); file and native I/O are in
 * src/services/mediaSelfTest.ts.
 */
import type { VideoInfo } from '../../../modules/promptly-media';
import type { Cue } from '../captions/captions';

export const CLIP_WIDTH = 360;
export const CLIP_HEIGHT = 640;
export const CLIP_DURATION_MS = 2000;
export const CLIP_BEEP_MS = 1000;
export const WAV_BEEP_MS = 200;
/** Where the beep WAV is placed in the mux test, so its beep should land at MUX_OFFSET_MS + WAV_BEEP_MS. */
export const MUX_OFFSET_MS = 500;
/** Re-encoding may add or drop a frame or an audio packet. */
export const DURATION_TOLERANCE_MS = 150;
/** Same limit as REQ-AV-1 (docs/research/product-opportunities.md): A/V offset ≤ 40 ms. */
export const TIMING_TOLERANCE_MS = 40;

export type SelfTestCheckId =
  | 'input'
  /** iOS: the clip's own sound, read the way captions read a take. */
  | 'inputAudioTiming'
  | 'burnIn'
  | 'burnInSize'
  | 'burnInDuration'
  | 'burnInAudio'
  | 'burnInAudioTiming'
  | 'mux'
  | 'muxDuration'
  | 'muxAudio'
  | 'muxAudioTiming'
  | 'muxOldAudioRemoved'
  | 'burnInRtl'
  | 'burnInHighlight';

export interface SelfTestCheck {
  id: SelfTestCheckId;
  ok: boolean;
  /** Not run on this device (ok stays true so it never fails the summary); shown as SKIP. */
  skipped?: boolean;
  /** Measured values, numbers only (not translated). */
  detail: string;
  /**
   * Shown in its own labeled block and left out of the verdict (summarize / the PASS-FAIL line).
   * For cases with no CI record yet: CI gates on "media self-test (android): PASS".
   */
  reportOnly?: boolean;
}

/**
 * Android-only extra burn-ins (B118), report-only. Burn-in is off in production; these exercise
 * the paths a real export can take that the plain cue does not. The host check
 * (.github/scripts/selftest-verify.py) reads the outputs at times inside these cues, so keep the
 * two in step.
 */
/** Mostly Hebrew but starting with a Latin word, so burnInPayload prefixes an RLM. */
export const SELFTEST_RTL_CUE: Cue = { id: 'selftest-rtl', startMs: 0, endMs: 2000, text: 'Camfident שלום לכולם היום' };
/**
 * Word timing that stays valid (one word per space-separated token), burned with a style that has
 * a highlight colour: 'one' is lit from 0 to 500 ms, 'four' from 1500 ms (host check: 0.25 s vs 1.75 s).
 */
export const SELFTEST_HIGHLIGHT_CUE: Cue = {
  id: 'selftest-highlight',
  startMs: 0,
  endMs: 2000,
  text: 'one two three four',
  words: [
    { text: 'one', startMs: 0, endMs: 500 },
    { text: 'two', startMs: 500, endMs: 1000 },
    { text: 'three', startMs: 1000, endMs: 1500 },
    { text: 'four', startMs: 1500, endMs: 2000 },
  ],
};
export const SELFTEST_HIGHLIGHT_STYLE = 'pop' as const;

/**
 * Size as shown to the viewer. Both native modules already report width and height with the
 * container rotation applied (Android swaps them for 90/270, iOS applies the track transform), so
 * they are used as is. Swapping again here once made a correct Android burn-in look landscape:
 * Media3 may encode a portrait video as landscape plus a 90° rotation flag.
 */
export function displaySize(info: Pick<VideoInfo, 'width' | 'height'>): { width: number; height: number } {
  return { width: info.width, height: info.height };
}

const sizeText = (i: VideoInfo) => {
  const d = displaySize(i);
  return `${d.width}×${d.height}${i.rotation ? ` (rotation ${i.rotation}°)` : ''}`;
};

export function checkInput(info: VideoInfo): SelfTestCheck {
  const d = displaySize(info);
  const ok = d.width === CLIP_WIDTH && d.height === CLIP_HEIGHT && Math.abs(info.durationMs - CLIP_DURATION_MS) <= DURATION_TOLERANCE_MS && info.hasAudio;
  return { id: 'input', ok, detail: `${sizeText(info)}, ${Math.round(info.durationMs)} ms, audio ${info.hasAudio ? 'yes' : 'no'}` };
}

export function checkBurnIn(input: VideoInfo, output: VideoInfo): SelfTestCheck[] {
  const a = displaySize(input);
  const b = displaySize(output);
  return [
    { id: 'burnInSize', ok: a.width === b.width && a.height === b.height, detail: `${sizeText(input)} → ${sizeText(output)}` },
    durationCheck('burnInDuration', input.durationMs, output.durationMs),
    { id: 'burnInAudio', ok: output.hasAudio, detail: output.hasAudio ? 'audio track kept' : 'no audio track' },
  ];
}

/**
 * One report-only check for an extra burn-in: finished, then the same size / length / audio checks
 * as the main burn-in, folded into one line.
 */
export function checkBurnInExtra(id: 'burnInRtl' | 'burnInHighlight', input: VideoInfo, output: VideoInfo): SelfTestCheck {
  const parts = checkBurnIn(input, output);
  return {
    id,
    ok: parts.every((c) => c.ok),
    reportOnly: true,
    detail: `finished; ${parts.map((c) => `${c.ok ? '' : '(bad) '}${c.detail}`).join('; ')}`,
  };
}

export function checkMux(input: VideoInfo, output: VideoInfo): SelfTestCheck[] {
  return [
    durationCheck('muxDuration', input.durationMs, output.durationMs),
    { id: 'muxAudio', ok: output.hasAudio, detail: output.hasAudio ? 'audio track added' : 'no audio track' },
  ];
}

function durationCheck(id: SelfTestCheckId, expectedMs: number, actualMs: number): SelfTestCheck {
  const diff = Math.round(actualMs - expectedMs);
  return { id, ok: Math.abs(diff) <= DURATION_TOLERANCE_MS, detail: `${Math.round(actualMs)} ms (${diff >= 0 ? '+' : ''}${diff} ms)` };
}

/** Where a beep was found, against where it should be. */
export function timingCheck(id: SelfTestCheckId, expectedMs: number, foundMs: number | null): SelfTestCheck {
  if (foundMs == null) return { id, ok: false, detail: `no beep found (expected at ${expectedMs} ms)` };
  const diff = Math.round(foundMs - expectedMs);
  return { id, ok: Math.abs(diff) <= TIMING_TOLERANCE_MS, detail: `beep at ${Math.round(foundMs)} ms, expected ${expectedMs} ms (${diff >= 0 ? '+' : ''}${diff} ms)` };
}

/** The clip's own beep must be gone after the mux: the camera's audio is replaced, not mixed. */
export function oldAudioRemovedCheck(rmsAroundClipBeep: number, rmsOfPlacedBeep: number): SelfTestCheck {
  // Silence vs a 0.5-amplitude tone: anything above a tenth of the placed beep counts as leftover.
  const ok = rmsOfPlacedBeep > 0 && rmsAroundClipBeep < rmsOfPlacedBeep * 0.1;
  return { id: 'muxOldAudioRemoved', ok, detail: `level at ${CLIP_BEEP_MS} ms ${rmsAroundClipBeep.toFixed(4)} vs placed beep ${rmsOfPlacedBeep.toFixed(4)}` };
}

/** 16-bit little-endian PCM bytes → mono samples in [-1, 1] (first channel only). */
export function pcm16ToMono(bytes: Uint8Array, channels = 1): Float32Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const frames = Math.floor(bytes.byteLength / (2 * channels));
  const out = new Float32Array(frames);
  for (let i = 0; i < frames; i++) out[i] = view.getInt16(i * 2 * channels, true) / 32768;
  return out;
}

/** Root-mean-square level of samples between two times. */
export function rmsBetween(samples: Float32Array, sampleRate: number, fromMs: number, toMs: number): number {
  const a = Math.max(0, Math.floor((fromMs * sampleRate) / 1000));
  const b = Math.min(samples.length, Math.floor((toMs * sampleRate) / 1000));
  if (b <= a) return 0;
  let sum = 0;
  for (let i = a; i < b; i++) sum += samples[i]! * samples[i]!;
  return Math.sqrt(sum / (b - a));
}

/**
 * Start of the first tone louder than `threshold` (RMS over `windowMs` windows), refined to the first
 * sample in that window above the threshold amplitude. Null when there is none.
 */
export function findToneOnsetMs(samples: Float32Array, sampleRate: number, threshold = 0.05, windowMs = 5): number | null {
  const win = Math.max(1, Math.round((windowMs * sampleRate) / 1000));
  for (let start = 0; start < samples.length; start += win) {
    const end = Math.min(samples.length, start + win);
    let sum = 0;
    for (let i = start; i < end; i++) sum += samples[i]! * samples[i]!;
    if (Math.sqrt(sum / (end - start)) < threshold) continue;
    // Look back one window too: the tone may begin late in the previous one.
    for (let i = Math.max(0, start - win); i < end; i++) {
      if (Math.abs(samples[i]!) >= threshold) return (i * 1000) / sampleRate;
    }
    return (start * 1000) / sampleRate;
  }
  return null;
}

export interface SelfTestSummary {
  passed: number;
  failed: number;
  ok: boolean;
}

/** Report-only checks are left out of the verdict and the counts. */
export function summarize(all: SelfTestCheck[]): SelfTestSummary {
  const checks = all.filter((c) => !c.reportOnly);
  const failed = checks.filter((c) => !c.ok).length;
  const skipped = checks.filter((c) => c.ok && c.skipped).length;
  return { passed: checks.length - failed - skipped, failed, ok: checks.length - skipped > 0 && failed === 0 };
}

/** Plain text for the Diagnostics report and the CI log (no user content). */
export function formatSelfTest(checks: SelfTestCheck[], platform: string): string {
  const s = summarize(checks);
  const line = (c: SelfTestCheck) => `${!c.ok ? 'FAIL' : c.skipped ? 'SKIP' : 'PASS'} ${c.id}: ${c.detail}`;
  const lines = checks.filter((c) => !c.reportOnly).map(line);
  // Report-only checks: after the verdict's checks, each line prefixed, so no CI grep for a
  // "PASS"/"FAIL"/"SKIP" line start can mistake one for a gated check.
  const extra = checks.filter((c) => c.reportOnly).map((c) => `REPORT-ONLY ${line(c)}`);
  const block = extra.length ? ['report-only (not part of the verdict):', ...extra] : [];
  return [`media self-test (${platform}): ${s.ok ? 'PASS' : `FAIL ${s.failed}`}`, ...lines, ...block].join('\n');
}
