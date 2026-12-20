/**
 * Runs the media self-test (logic and expectations in src/features/diagnostics/mediaSelfTest.ts):
 * the bundled clip goes through the real native burn-in and audio mux, and the outputs are checked.
 * Outputs and a text report are written to <cache>/selftest/ under fixed names so CI can pull them
 * (burnin.mp4, mux.mp4, report.txt). Nothing here touches recordings.
 */
import { Asset } from 'expo-asset';
import { Directory, File, FileMode, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

import type { VideoInfo } from '../../modules/promptly-media';
import { burnInPayload } from '../features/captions/burnIn';
import { parseWavHeader } from '../features/captions/longTake';
import {
  CLIP_BEEP_MS,
  MUX_OFFSET_MS,
  WAV_BEEP_MS,
  checkBurnIn,
  checkInput,
  checkMux,
  findToneOnsetMs,
  formatSelfTest,
  oldAudioRemovedCheck,
  pcm16ToMono,
  rmsBetween,
  timingCheck,
  type SelfTestCheck,
} from '../features/diagnostics/mediaSelfTest';
import { PromptlyMedia } from './nativeMedia';

const CLIP = require('../../assets/selftest/clip.mp4');
const BEEP = require('../../assets/selftest/beep.wav');

export interface SelfTestResult {
  checks: SelfTestCheck[];
  text: string;
}

function selfTestDir(): Directory {
  const dir = new Directory(Paths.cache, 'selftest');
  if (!dir.exists) dir.create({ intermediates: true });
  return dir;
}

function freshFile(dir: Directory, name: string): File {
  const f = new File(dir, name);
  if (f.exists) f.delete();
  return f;
}

async function fixture(moduleId: number, name: string, dir: Directory): Promise<File> {
  const asset = Asset.fromModule(moduleId);
  await asset.downloadAsync();
  if (!asset.localUri) throw new Error(`fixture ${name} has no local file`);
  const dest = freshFile(dir, name);
  await new File(asset.localUri).copy(dest);
  return dest;
}

/** Android only: decode a file's audio and return mono samples. */
async function audioSamples(uri: string): Promise<{ samples: Float32Array; sampleRate: number }> {
  const wav = await PromptlyMedia.extractAudioToWav(uri, 16_000);
  const file = new File(wav.uri);
  const handle = file.open(FileMode.ReadOnly);
  try {
    const fmt = parseWavHeader(await handle.readBytes(256), handle.size ?? 0);
    handle.offset = fmt.dataOffset;
    const pcm = await handle.readBytes(fmt.dataBytes);
    return { samples: pcm16ToMono(pcm, fmt.channels), sampleRate: fmt.sampleRate };
  } finally {
    handle.close();
    try {
      file.delete();
    } catch {
      // A leftover WAV in the cache is harmless.
    }
  }
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 200);

export async function runMediaSelfTest(onStep?: (step: 'prepare' | 'burnIn' | 'mux' | 'audio') => void): Promise<SelfTestResult> {
  const checks: SelfTestCheck[] = [];
  const writeReport = (text: string) => {
    try {
      freshFile(selfTestDir(), 'report.txt').writeSync(text);
    } catch {
      // The on-screen result is what matters; the file is for CI.
    }
  };
  const done = (): SelfTestResult => {
    const text = formatSelfTest(checks, Platform.OS);
    writeReport(text);
    return { checks, text };
  };
  // The report is rewritten before each step, so if a native step crashes the app, CI still
  // reads which step was running and what passed before it.
  const step = (name: 'prepare' | 'burnIn' | 'mux' | 'audio') => {
    writeReport(`${formatSelfTest(checks, Platform.OS)}\n(running: ${name})`);
    onStep?.(name);
  };
  if (!PromptlyMedia.isAvailable()) {
    checks.push({ id: 'input', ok: false, detail: 'native media module missing' });
    return done();
  }

  step('prepare');
  const dir = selfTestDir();
  let clip: File;
  let beep: File;
  let input: VideoInfo;
  try {
    clip = await fixture(CLIP, 'clip.mp4', dir);
    beep = await fixture(BEEP, 'beep.wav', dir);
    input = await PromptlyMedia.getVideoInfo(clip.uri);
    checks.push(checkInput(input));
  } catch (e) {
    checks.push({ id: 'input', ok: false, detail: errorText(e) });
    return done();
  }
  const android = Platform.OS === 'android';

  // Burn-in: one caption over the whole clip, default style and position.
  // Not on the iOS Simulator: there Core Animation's simulator renderer crashes the app inside
  // AVVideoCompositionCoreAnimationTool (Apple frames only, IOSurface "API Misuse", CI 2026-12-09).
  // Phones render with Metal; the burn-in on an iPhone is covered by the device test instead.
  if (PromptlyMedia.isSimulator()) {
    checks.push({ id: 'burnIn', ok: true, skipped: true, detail: 'iOS Simulator: not run (Apple renderer crash)' });
  } else {
    step('burnIn');
    try {
      const { cues, style } = burnInPayload([{ id: 'selftest', startMs: 0, endMs: 2000, text: 'Promptly self-test' }], 'clean', 'lower', false);
      const out = await PromptlyMedia.burnInCaptions(clip.uri, cues, style).promise;
      const dest = freshFile(dir, 'burnin.mp4');
      await new File(out).copy(dest);
      try {
        new File(out).delete();
      } catch {
        // Cache file; harmless.
      }
      checks.push({ id: 'burnIn', ok: true, detail: 'finished' });
      const info = await PromptlyMedia.getVideoInfo(dest.uri);
      checks.push(...checkBurnIn(input, info));
      if (android && info.hasAudio) {
        step('audio');
        const a = await audioSamples(dest.uri);
        checks.push(timingCheck('burnInAudioTiming', CLIP_BEEP_MS, findToneOnsetMs(a.samples, a.sampleRate)));
      }
    } catch (e) {
      checks.push({ id: 'burnIn', ok: false, detail: errorText(e) });
    }
  }

  // Mux: the clip's own audio is replaced by the beep WAV placed at MUX_OFFSET_MS.
  step('mux');
  try {
    const dest = freshFile(dir, 'mux.mp4');
    await PromptlyMedia.muxAudio(clip.uri, [{ uri: beep.uri, offsetMs: MUX_OFFSET_MS }], dest.uri).promise;
    checks.push({ id: 'mux', ok: true, detail: 'finished' });
    const info = await PromptlyMedia.getVideoInfo(dest.uri);
    checks.push(...checkMux(input, info));
    if (android && info.hasAudio) {
      step('audio');
      const a = await audioSamples(dest.uri);
      const expected = MUX_OFFSET_MS + WAV_BEEP_MS;
      checks.push(timingCheck('muxAudioTiming', expected, findToneOnsetMs(a.samples, a.sampleRate)));
      checks.push(
        oldAudioRemovedCheck(rmsBetween(a.samples, a.sampleRate, CLIP_BEEP_MS, CLIP_BEEP_MS + 100), rmsBetween(a.samples, a.sampleRate, expected, expected + 100)),
      );
    }
  } catch (e) {
    checks.push({ id: 'mux', ok: false, detail: errorText(e) });
  }
  return done();
}
