/**
 * Turns a finished recorder file into a saved take. Order matters for
 * safety: the raw file is first in permanent storage (the recorder writes
 * there directly; files from elsewhere are copied in), then (Voice Follow with
 * separate audio: Android, or iOS with the 'separate' strategy) muxed with the separately captured audio into a scratch file that
 * is moved into place only when complete; the video-only original is kept
 * until the muxed file is in place. No failure path deletes the only copy of
 * the video or the speaker's audio. On iOS a merge interrupted because the app
 * went to the background (Home ends the take, so the re-encode starts there) is
 * retried once when the app is active again, within APP_ACTIVE_WAIT_MS.
 */
import { randomUUID } from 'expo-crypto';
import { File } from 'expo-file-system';
import { AppState, Platform } from 'react-native';

import { getRepositories } from '../../services/db';
import { logDiagnostic } from '../../services/diagnosticsLog';
import { adoptRecording, recordingFile, recordingNameIfInside, scratchFile, toFileUri } from '../../services/files';
import { PromptlyMedia } from '../../services/nativeMedia';
import { isInterruptedError } from '../../services/nativeMediaErrors';
import { useSession } from '../../state/session';
import type { RecordingStatusRow } from '../../storage/repositories';
import type { PersistedAudio } from '../voice-follow/voiceFollowController';
import {
  type AudioTiming,
  type AudioTimingSegment,
  audioTimingFileName,
  muxSegments,
  parseAudioTiming,
  serializeAudioTiming,
  withSegment,
} from './audioTiming';
import { markRecordingActive } from './orphanRecovery';

export interface FinalizeInput {
  filePath: string;
  scriptId: string | null;
  durationMs: number;
  /** Epoch ms when the recorder reported start (for audio alignment). */
  recordingStartedAt: number;
  /** Voice Follow with separate audio (Android; iOS 'separate'): audio captured by the recognizer. */
  separateAudio: PersistedAudio[];
  /**
   * The camera recorded video only (Voice Follow with separate audio). With no audio
   * segments the take is still saved, but flagged so the user is told.
   */
  expectSeparateAudio?: boolean;
  /** 'recovered' for a file salvaged after a recorder error (may be truncated). */
  status?: RecordingStatusRow;
}

export interface FinalizeResult {
  recordingId: string;
  /** True when separately captured audio could not be merged (video kept, no audio). */
  audioMergeFailed: boolean;
}

const exists = (f: File) => f.exists && (f.info().size ?? 0) > 0;

export async function finalizeTake(input: FinalizeInput): Promise<FinalizeResult> {
  const id = randomUUID();
  const inPlace = recordingNameIfInside(input.filePath);
  const ext = input.filePath.toLowerCase().endsWith('.mp4') ? 'mp4' : 'mov';
  const rawName = inPlace ?? `${id}.${ext}`;
  // Orphan recovery may run meanwhile; it must not register this take's files.
  const release = markRecordingActive(rawName);
  try {
    return await finalizeNamed(input, id, inPlace, rawName);
  } finally {
    release();
  }
}

async function finalizeNamed(input: FinalizeInput, id: string, inPlace: string | null, rawName: string): Promise<FinalizeResult> {
  const raw = inPlace ? recordingFile(inPlace) : await adoptRecording(input.filePath, rawName);
  if (!exists(raw)) throw new Error('recording file missing after adopt');
  const base = rawName.replace(/\.(mov|mp4)$/i, '');
  let fileName = rawName;
  let audioMergeFailed = Boolean(input.expectSeparateAudio) && input.separateAudio.length === 0;

  if (input.expectSeparateAudio && input.separateAudio.length === 0) logDiagnostic('mux', 'no_audio_segments');
  // Android Voice Follow, and iOS with the 'separate' audio strategy (DECISIONS D4).
  if (input.separateAudio.length > 0) {
    if (hasUncollectedSegment(readTiming(base), input.separateAudio)) {
      // The recognizer started a file whose audioend came after Voice Follow stopped waiting: it may
      // still be being written, so it must not be muxed, and a merge without it would end the sound
      // early and delete the only record of its timing. Keep everything for Restore sound instead.
      logDiagnostic('mux', 'late_audio_segment');
      audioMergeFailed = true;
    } else if (PromptlyMedia.isAvailable()) {
      const muxedName = `${base}_av.mp4`;
      const muxOnce = async () => {
        // Muxed into scratch first: a half-written output must never sit in the recordings
        // directory, where orphan recovery would register it next to the raw take.
        const tmp = scratchFile(muxedName);
        if (tmp.exists) tmp.delete();
        const job = PromptlyMedia.muxAudio(
          raw.uri,
          input.separateAudio.map((a) => ({ uri: toFileUri(a.uri), offsetMs: a.startedAt - input.recordingStartedAt })),
          tmp.uri,
        );
        // A native call that never settles must not leave the take stuck in "finalizing": past the
        // limit the job is cancelled and handled like any merge failure (video and WAVs kept).
        await withTimeout(job.promise, muxTimeoutMs(input.durationMs), () => job.cancel());
        if (!exists(tmp)) throw new Error('mux produced no output');
        return tmp;
      };
      try {
        let tmp: File;
        try {
          tmp = await muxOnce();
        } catch (e) {
          // iOS: Home during a take ends it, so the export starts in the background and iOS interrupts
          // it (AVError -11847, 'Interrupted'). Retried once when the app is active again; on Android,
          // after any other failure while active, or if the app does not come back in time, the take
          // is saved without sound as before (video and WAVs kept for Restore sound).
          if (!isBackgroundInterruption(e) || !(await waitUntilActive(APP_ACTIVE_WAIT_MS))) throw e;
          logDiagnostic('mux', 'mux_retry_after_background', e);
          tmp = await muxOnce();
        }
        const dest = recordingFile(muxedName);
        await tmp.move(dest);
        if (!exists(dest)) throw new Error('muxed file missing after move');
        fileName = muxedName;
        // Only now is the muxed take safe; the video-only original and the WAVs can go.
        raw.delete();
        for (const a of input.separateAudio) deleteQuietly(new File(toFileUri(a.uri)));
        // The recognizer's timing file for those WAVs is no longer needed either.
        deleteQuietly(recordingFile(audioTimingFileName(rawName)));
      } catch (e) {
        logDiagnostic('mux', `mux_failed_${Platform.OS}`, e);
        audioMergeFailed = true;
        // A job that finished just as it timed out leaves its output in scratch; the take keeps
        // the video-only original and the WAVs, so the partial or late output is not needed.
        try {
          deleteQuietly(scratchFile(muxedName));
        } catch {
          // Scratch is cleared on Delete all; nothing else depends on this file.
        }
      }
    } else {
      logDiagnostic('mux', 'media_module_missing');
      audioMergeFailed = true;
    }
  }

  if (audioMergeFailed && input.separateAudio.length > 0) {
    // Never lose the speaker's audio: keep it next to the video for a later retry.
    // One at a time: each copy picks a free name, and parallel copies could pick the same one.
    const kept: (AudioTimingSegment | null)[] = [];
    for (const [i, a] of input.separateAudio.entries()) {
      const src = new File(toFileUri(a.uri));
      if (!src.exists) {
        kept.push(null);
        continue;
      }
      // Already kept next to the video (the recognizer wrote it there): nothing to move.
      if (src.uri.startsWith(recordingFile(`${base}_audio_`).uri)) {
        kept.push({ file: src.name, startedAt: a.startedAt });
        continue;
      }
      // A free name: the recognizer may already have written `_audio_<i>` next to the video.
      let n = i;
      let dest = recordingFile(`${base}_audio_${n}.wav`);
      while (dest.exists) dest = recordingFile(`${base}_audio_${++n}.wav`);
      await src.copy(dest);
      // The recognizer writes to a cache location; drop it once the documents copy is verified.
      if (!exists(dest)) {
        kept.push(null);
        continue;
      }
      deleteQuietly(src);
      kept.push({ file: dest.name, startedAt: a.startedAt });
    }
    // With their offsets, so "Restore sound" on the take can merge them later.
    const segments = kept.filter((k): k is AudioTimingSegment => k !== null);
    if (segments.length > 0) {
      try {
        // Merged into what the recognizer wrote: it may list a late segment that was not collected.
        const existing = readTiming(base);
        const merged = existing
          ? segments.reduce(withSegment, { ...existing, recordingStartedAt: input.recordingStartedAt })
          : { version: 1 as const, recordingStartedAt: input.recordingStartedAt, segments };
        const timing = recordingFile(audioTimingFileName(`${base}.mp4`));
        if (timing.exists) timing.delete();
        timing.create();
        timing.writeSync(serializeAudioTiming(merged));
      } catch (e) {
        logDiagnostic('mux', 'timing_write_failed', e);
      }
    }
  }

  // iOS, sound recorded by the camera while Voice Follow may share the microphone: a file without a
  // sound track is saved as such, instead of looking like a normal take.
  const soundLost = Platform.OS === 'ios' && !input.expectSeparateAudio && input.separateAudio.length === 0 && (await lacksSoundTrack(raw.uri));
  if (soundLost) logDiagnostic('recording', 'no_sound_track');

  const repos = await getRepositories();
  // Idempotent: a take that was already registered (e.g. salvaged after a stop timeout and
  // then reported finished) is never added twice.
  const existing = await repos.recordings.getByFileName(fileName);
  if (existing) return { recordingId: existing.id, audioMergeFailed };
  // A file registered in the meantime (orphan recovery) resolves to that take: open that one.
  const saved = await repos.recordings.add({
    id,
    scriptId: input.scriptId,
    fileName,
    durationMs: input.durationMs,
    width: null,
    height: null,
    status: input.status ?? 'ready',
    audioMissing: audioMergeFailed || soundLost,
  });
  // Home, still mounted under the record and Take screens, counts the new take before it is uncovered.
  useSession.getState().takesChanged();
  return { recordingId: saved.id, audioMergeFailed };
}

/** Longest wait for the sound-track check: saving the take never depends on it. */
const SOUND_CHECK_TIMEOUT_MS = 3_000;

/** True only when the finished file is known to have no sound track. */
async function lacksSoundTrack(uri: string): Promise<boolean> {
  if (!PromptlyMedia.isAvailable()) return false;
  try {
    return (await withTimeout(PromptlyMedia.getVideoInfo(uri), SOUND_CHECK_TIMEOUT_MS, () => {})).hasAudio === false;
  } catch {
    return false;
  }
}

/** The recognizer's timing file next to the take (`<base>_audio.json`), or null when absent or unreadable. */
function readTiming(base: string): AudioTiming | null {
  try {
    const f = recordingFile(audioTimingFileName(`${base}.mp4`));
    return exists(f) ? parseAudioTiming(f.textSync()) : null;
  } catch {
    return null;
  }
}

/** Whether the timing file lists a segment that is not among the collected audio. */
function hasUncollectedSegment(timing: AudioTiming | null, collected: PersistedAudio[]): boolean {
  if (!timing) return false;
  const names = new Set(collected.map((a) => a.uri.slice(a.uri.lastIndexOf('/') + 1)));
  return timing.segments.some((s) => !names.has(s.file));
}

export type RestoreAudioError = 'unavailable' | 'no_audio' | 'failed';
export type RestoreAudioResult = { fileName: string } | { error: RestoreAudioError };

/** Whether a take saved without sound has kept audio with timing that Restore sound can merge. */
export function canRestoreAudio(fileName: string): boolean {
  if (!PromptlyMedia.isAvailable() || /_av\.mp4$/i.test(fileName)) return false;
  try {
    const timing = recordingFile(audioTimingFileName(fileName));
    if (!exists(timing)) return false;
    const t = parseAudioTiming(timing.textSync());
    return !!t && muxSegments(t, (f) => exists(recordingFile(f))).length > 0;
  } catch {
    return false;
  }
}

/** Takes whose audio is being merged right now, with the merge's result. */
const restoringTakes = new Map<string, Promise<RestoreAudioResult>>();

/** The merge running for this take, if any: a reopened take screen shows it and awaits its result. */
export function pendingRestore(id: string): Promise<RestoreAudioResult> | null {
  return restoringTakes.get(id) ?? null;
}

/**
 * Merges a take's kept audio (WAVs + timing file next to it) into `take_X_av.mp4`, the same way
 * finalizeTake does, then points the row at it. The video-only original, the WAVs and the timing
 * file are removed only after the merged file is in place; any failure leaves everything as it was.
 */
export function restoreTakeAudio(rec: { id: string; fileName: string; durationMs: number }): Promise<RestoreAudioResult> {
  if (!PromptlyMedia.isAvailable()) return Promise.resolve({ error: 'unavailable' });
  // A second tap, or the take screen reopened mid-merge: share the running merge and its real result
  // (a second merge would find the audio already moved, or race the first, and report a false failure).
  const running = restoringTakes.get(rec.id);
  if (running) return running;
  const job = restoreTakeAudioOnce(rec).finally(() => {
    if (restoringTakes.get(rec.id) === job) restoringTakes.delete(rec.id);
  });
  restoringTakes.set(rec.id, job);
  return job;
}

async function restoreTakeAudioOnce(rec: { id: string; fileName: string; durationMs: number }): Promise<RestoreAudioResult> {
  const stem = rec.fileName.replace(/\.(mov|mp4)$/i, '');
  const raw = recordingFile(rec.fileName);
  const timingFile = recordingFile(audioTimingFileName(rec.fileName));
  let t: ReturnType<typeof parseAudioTiming> = null;
  try {
    t = exists(timingFile) ? parseAudioTiming(timingFile.textSync()) : null;
  } catch {
    t = null;
  }
  const segments = t ? muxSegments(t, (f) => exists(recordingFile(f))) : [];
  if (!exists(raw) || segments.length === 0) return { error: 'no_audio' };
  const mergedName = `${stem}_av.mp4`;
  const tmp = scratchFile(mergedName);
  const dest = recordingFile(mergedName);
  try {
    if (tmp.exists) tmp.delete();
    const job = PromptlyMedia.muxAudio(
      raw.uri,
      segments.map((s) => ({ uri: recordingFile(s.file).uri, offsetMs: s.offsetMs })),
      tmp.uri,
    );
    await withTimeout(job.promise, muxTimeoutMs(rec.durationMs), () => job.cancel());
    if (!exists(tmp)) throw new Error('mux produced no output');
    // Left by an earlier attempt that was interrupted before the database pointed at it (the row
    // still names the raw file, which is kept with its audio): a byproduct, replaced by this output.
    // Without this the move fails on iOS (destination exists) and Restore can never succeed.
    if (exists(dest)) dest.delete();
    await tmp.move(dest);
    if (!exists(dest)) throw new Error('merged file missing after move');
    // Deleted while merging (from a reopened take screen): the merged file belongs to nothing and
    // would come back as a "recovered" take, so the catch removes it.
    if (!(await (await getRepositories()).recordings.replaceWithMerged(rec.id, mergedName))) throw new Error('take deleted while merging');
  } catch (e) {
    logDiagnostic('mux', 'restore_audio_failed', e);
    deleteQuietly(scratchFile(mergedName));
    // The row still names the raw file, kept with its audio; a merged copy it does not point at
    // would come back as a "recovered" take once the user deletes this one.
    deleteQuietly(dest);
    return { error: 'failed' };
  }
  // Safe now: the row points at the merged file.
  deleteQuietly(raw);
  for (const s of segments) deleteQuietly(recordingFile(s.file));
  deleteQuietly(timingFile);
  return { fileName: mergedName };
}

/** How long finalize waits for the app to return before an interrupted iOS merge is given up on. */
export const APP_ACTIVE_WAIT_MS = 10 * 60_000;

/**
 * An iOS merge that failed because the app was not in the foreground: the native module reports
 * AVError.operationInterrupted as 'Interrupted' (code 'ERR_INTERRUPTED' once it reaches JS), and
 * any failure while not active (including a re-encode suspended until the mux timeout) is treated
 * the same way.
 */
function isBackgroundInterruption(e: unknown): boolean {
  if (Platform.OS !== 'ios') return false;
  return AppState.currentState !== 'active' || isInterruptedError(e);
}

/** Resolves true once the app is active (at once if it already is), false after `ms`. */
async function waitUntilActive(ms: number): Promise<boolean> {
  if (AppState.currentState === 'active') return true;
  let sub: { remove: () => void } | undefined;
  const active = new Promise<true>((resolve) => {
    sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') resolve(true);
    });
  });
  try {
    return await withTimeout(active, ms, () => {});
  } catch {
    return false;
  } finally {
    sub?.remove();
  }
}

/** Generous: iOS re-encodes the video when adding audio. */
export function muxTimeoutMs(durationMs: number): number {
  return Math.max(120_000, durationMs * 3);
}

async function withTimeout<T>(promise: Promise<T>, ms: number, onTimeout: () => void): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      onTimeout();
      reject(new Error('timed out'));
    }, ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

function deleteQuietly(f: File): void {
  try {
    if (f.exists) f.delete();
  } catch {
    // A leftover temp file is harmless.
  }
}
