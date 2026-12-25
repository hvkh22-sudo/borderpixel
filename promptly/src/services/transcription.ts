/**
 * Caption transcription of a finished recording, on-device first.
 *
 * The take's sound is first decoded to a 16 kHz mono WAV by the local
 * `promptly-media` native module, because neither recognizer reads a movie:
 * on iOS expo-speech-recognition opens the file with AVAudioFile, which fails
 * on video files and then ends as "no speech" without an error; on Android
 * SpeechRecognizer only accepts raw PCM/WAV via EXTRA_AUDIO_SOURCE (API 33+).
 * Word segments are reported on Android 14+ with the on-device Google service
 * only; otherwise timing is estimated and flagged so word highlighting is not
 * offered.
 *
 * Long takes: on Android the WAV is split into ~50 s chunks (1 s overlap) in
 * JS and recognized one after another, then merged on the take's timeline
 * (see features/captions/longTake.ts). A chunk that fails is reported as a
 * gap, never filled in. On iOS a single request is kept; if it ends well
 * before the take does, the uncovered tail is reported as a gap, and if it
 * errors after some text was recognized, that text is kept and the rest of the
 * take is reported as a failed gap.
 *
 * No audio leaves the device unless requiresOnDevice is false AND the user
 * explicitly opted in to cloud recognition (not offered in v1).
 */
import { File, FileMode } from 'expo-file-system';
import { AudioEncodingAndroid, AudioSourceOptions, ExpoSpeechRecognitionModule, type ExpoSpeechRecognitionResult } from 'expo-speech-recognition';
import { Platform } from 'react-native';

import { RecognizedSegment } from '../features/captions/captions';
import {
  chunkByteRange,
  detectPrematureEnd,
  mergeChunkResults,
  offsetSegments,
  parseWavHeader,
  planChunks,
  wavDurationMs,
  wavHeader,
  type ChunkResult,
  type TranscriptGap,
} from '../features/captions/longTake';
import type { WavResult } from '../../modules/promptly-media';
import { PromptlyMedia } from './nativeMedia';

export type TranscriptionErrorCode =
  | 'unsupported_device'
  | 'language_not_supported'
  | 'no_speech'
  /** The take has no audio track (saved without sound): nothing to caption, and Retry cannot help. */
  | 'no_audio'
  | 'cancelled'
  | 'permission_denied'
  /**
   * iOS "service-not-allowed": Siri/Dictation off or restricted (Screen Time), on-device speech assets
   * missing (kLSRErrorDomain 201/102), or the recognizer unavailable. Retry fails until it is fixed in Settings.
   */
  | 'service_not_allowed'
  | 'failed';

export class TranscriptionError extends Error {
  constructor(readonly code: TranscriptionErrorCode, message?: string) {
    super(message ?? code);
  }
}

export interface TranscriptionResult {
  segments: RecognizedSegment[];
  transcript: string;
  /** Parts of the take the engine did not cover (stopped early or failed). */
  gaps?: TranscriptGap[];
}

export interface TranscriptionOptions {
  signal?: AbortSignal;
  /** Take duration, used to detect a premature end on iOS. */
  durationMs?: number;
  /** Called before each part is recognized (1-based). */
  onProgress?: (part: number, total: number) => void;
}

const IOS_PREMATURE_CHECK_MIN_MS = 60_000;

export async function transcribeRecording(videoUri: string, locale: string, opts: TranscriptionOptions = {}): Promise<TranscriptionResult> {
  const { signal, durationMs = 0, onProgress } = opts;
  if (Platform.OS !== 'android') {
    // Captions promise on-device processing; without an on-device model for this language iOS would
    // quietly send the take's audio to Apple's servers instead, so refuse rather than fall back.
    if (PromptlyMedia.supportsOnDeviceSpeech(locale) === false) {
      throw new TranscriptionError('language_not_supported', 'no on-device recognizer for this language');
    }
    if (!PromptlyMedia.isAvailable()) throw new TranscriptionError('unsupported_device', 'promptly-media module missing');
    if (signal?.aborted) throw new TranscriptionError('cancelled');
    onProgress?.(1, 1);
    const wav = await extractWav(videoUri, signal);
    try {
      const { partial, ...result } = await recognize({ uri: wav.uri }, locale, signal, true);
      // An error cut the run short: the rest of the take failed, whatever its length.
      // Otherwise short takes often end in silence; only long ones risk the engine giving up.
      const gap = partial
        ? failedTail(result.segments, durationMs)
        : durationMs > IOS_PREMATURE_CHECK_MIN_MS
          ? detectPrematureEnd(result.segments, durationMs)
          : null;
      return gap ? { ...result, gaps: [gap] } : result;
    } finally {
      safeDelete(new File(wav.uri));
    }
  }
  if (!PromptlyMedia.isAvailable()) throw new TranscriptionError('unsupported_device', 'promptly-media module missing');
  // A file audioSource only works with the on-device recognizer (requiresOnDeviceRecognition below);
  // without one every part fails as "audio-capture". Captions support checks this too; this is the
  // backstop for a recognizer removed or disabled while the app runs.
  if (ExpoSpeechRecognitionModule.supportsOnDeviceRecognition() === false) {
    throw new TranscriptionError('unsupported_device', 'no on-device speech recognizer');
  }
  if (signal?.aborted) throw new TranscriptionError('cancelled');
  const wav = await extractWav(videoUri, signal);
  const wavFile = new File(wav.uri);
  const handle = wavFile.open(FileMode.ReadOnly);
  try {
    const fmt = parseWavHeader(await handle.readBytes(256), handle.size ?? 0);
    const plans = planChunks(wavDurationMs(fmt));
    const results: ChunkResult[] = [];
    const transcripts: string[] = [];
    const gaps: TranscriptGap[] = [];
    let firstError: TranscriptionError | null = null;
    for (const plan of plans) {
      if (signal?.aborted) throw new TranscriptionError('cancelled');
      onProgress?.(plan.index + 1, plans.length);
      let part: File | null = null;
      try {
        // Each part is cut from the full WAV just before it is recognized, then deleted. Cutting is inside
        // the try so a write failure (disk full) becomes a gap like a failed recognition, and the partial
        // part file is deleted in finally.
        if (plans.length > 1) {
          const { offset, length } = chunkByteRange(plan, fmt);
          handle.offset = offset;
          const pcm = await handle.readBytes(length);
          const bytes = new Uint8Array(44 + pcm.length);
          bytes.set(wavHeader(pcm.length, fmt.sampleRate, fmt.channels, fmt.bitsPerSample), 0);
          bytes.set(pcm, 44);
          part = new File(wav.uri.replace(/\.wav$/, `_part${plan.index + 1}.wav`));
          await part.write(bytes);
        }
        const source: AudioSourceOptions = {
          uri: part?.uri ?? wav.uri,
          sampleRate: fmt.sampleRate,
          audioChannels: fmt.channels,
          audioEncoding: AudioEncodingAndroid.ENCODING_PCM_16BIT,
        };
        const r = await recognize(source, locale, signal);
        let segs = estimateZeroLengthEnds(r.segments.map(capAndroidWordEnd), plan.endMs - plan.startMs);
        if (!segs.length && r.transcript && plans.length > 1) {
          // A part with text but no timing becomes one estimated phrase over the part's own share of the
          // take (overlaps cut at their midpoints), so it does not overlap its neighbours in time.
          const prev = plans[plan.index - 1];
          const next = plans[plan.index + 1];
          const from = prev ? (plan.startMs + prev.endMs) / 2 : plan.startMs;
          const to = next ? (next.startMs + plan.endMs) / 2 : plan.endMs;
          segs = [{ text: r.transcript, startMs: from - plan.startMs, endMs: to - plan.startMs, confidence: -1, estimated: true }];
        }
        results.push({ startMs: plan.startMs, endMs: plan.endMs, segments: offsetSegments(segs, plan.startMs) });
        if (r.transcript) transcripts.push(r.transcript);
      } catch (e) {
        const err = e instanceof TranscriptionError ? e : new TranscriptionError('failed', (e as Error).message);
        if (err.code === 'cancelled' || err.code === 'permission_denied' || err.code === 'language_not_supported') throw err;
        // Silence in one part is normal; a failed part is reported as a gap, never filled in.
        if (err.code !== 'no_speech') {
          firstError ??= err;
          gaps.push({ startMs: plan.startMs, endMs: plan.endMs, reason: 'failed' });
        }
      } finally {
        if (part) safeDelete(part);
      }
    }
    const segments = mergeChunkResults(results);
    if (segments.length === 0 && transcripts.length === 0) throw firstError ?? new TranscriptionError('no_speech');
    return { segments, transcript: transcripts.join(' '), ...(gaps.length ? { gaps } : {}) };
  } finally {
    handle.close();
    safeDelete(wavFile);
  }
}

/** promptly-media's code for a movie without a sound track: as thrown on Android, and as Expo spells it on iOS. */
const NO_AUDIO_TRACK_CODES: ReadonlySet<unknown> = new Set(['NoAudioTrack', 'ERR_NO_AUDIO_TRACK']);

/** The take's sound as a 16 kHz mono WAV in the cache; the caller deletes it. */
async function extractWav(videoUri: string, signal: AbortSignal | undefined): Promise<WavResult> {
  // Extraction can't be stopped natively; Cancel returns at once and the late WAV is deleted.
  return untilAborted(PromptlyMedia.extractAudioToWav(videoUri, 16_000), signal, (late) => safeDelete(new File(late.uri))).catch((e: unknown) => {
    if (NO_AUDIO_TRACK_CODES.has((e as { code?: unknown } | null)?.code)) throw new TranscriptionError('no_audio', (e as Error).message);
    throw e;
  });
}

/** The part of the take after the last recognized word, when a run errored there (iOS). */
function failedTail(segments: RecognizedSegment[], durationMs: number): TranscriptGap | null {
  if (segments.length === 0) return null;
  const lastEnd = Math.max(...segments.map((s) => s.endMs));
  return lastEnd < durationMs ? { startMs: Math.round(lastEnd), endMs: Math.round(durationMs), reason: 'failed' } : null;
}

/**
 * Android (expo-speech-recognition) reports a word's end as the next word's start minus 1 ms, so a
 * pause is counted as part of the word before it and never breaks a cue. Cap each end at a generous
 * speech-length estimate; a real end that is shorter is kept.
 */
const ANDROID_WORD_MIN_MS = 350;
const ANDROID_WORD_MS_PER_CHAR = 80;

function androidWordEstimateMs(s: RecognizedSegment): number {
  return Math.max(ANDROID_WORD_MIN_MS, ANDROID_WORD_MS_PER_CHAR * s.text.trim().length);
}

function capAndroidWordEnd(s: RecognizedSegment): RecognizedSegment {
  const cap = s.startMs + androidWordEstimateMs(s);
  return s.endMs > cap ? { ...s, endMs: cap } : s;
}

/**
 * Android (ExpoSpeechService getSegmentConfidences) reports the last word of each result with
 * end = start, so its cue would vanish as the word begins and the take's final word would be cut
 * off. Such a word gets the same speech-length estimate, ending before the next word starts and
 * within the part (`limitMs`, part-relative, so never past the end of the take).
 */
function estimateZeroLengthEnds(segs: RecognizedSegment[], limitMs: number): RecognizedSegment[] {
  return segs.map((s, i) => {
    if (s.endMs > s.startMs) return s;
    let end = Math.min(s.startMs + androidWordEstimateMs(s), limitMs);
    const next = segs.slice(i + 1).find((n) => n.startMs > s.startMs);
    if (next) end = Math.min(end, next.startMs - 1);
    return end > s.startMs ? { ...s, endMs: end } : s;
  });
}

/** Resolves with `work`, or rejects 'cancelled' as soon as `signal` aborts; a late result goes to `onLate`. */
function untilAborted<T>(work: Promise<T>, signal: AbortSignal | undefined, onLate: (value: T) => void): Promise<T> {
  if (!signal) return work;
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      reject(new TranscriptionError('cancelled'));
    };
    signal.addEventListener('abort', onAbort);
    work.then(
      (v) => {
        signal.removeEventListener('abort', onAbort);
        if (settled) onLate(v);
        else {
          settled = true;
          resolve(v);
        }
      },
      (e: unknown) => {
        signal.removeEventListener('abort', onAbort);
        if (!settled) {
          settled = true;
          reject(e);
        }
      },
    );
  });
}

function safeDelete(f: File) {
  try {
    if (f.exists) f.delete();
  } catch {
    // Cache file; the OS reclaims it if deletion fails.
  }
}

/**
 * Longest wait for a settled session's own "end" before the next one starts.
 * On Android, "error" (and abort) are sent at once but "end" only later from a
 * main-thread runnable (ExpoSpeechService.teardownAndEnd); without waiting, that
 * stale "end" would end the next session as "no speech".
 */
const SESSION_END_WAIT_MS = 2_000;
let previousSessionEnd: Promise<void> | null = null;

function awaitSessionEnd(): Promise<void> {
  const p = new Promise<void>((resolve) => {
    const done = () => {
      sub.remove();
      clearTimeout(timer);
      if (previousSessionEnd === p) previousSessionEnd = null;
      resolve();
    };
    const sub = ExpoSpeechRecognitionModule.addListener('end', done);
    const timer = setTimeout(done, SESSION_END_WAIT_MS);
  });
  return p;
}

/** The engine may move the first word a little when it extends a result. */
const SAME_START_MS = 100;
/** Lower case, no punctuation: the engine revises both when it extends a result. */
const plainWords = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').replace(/\s+/g, ' ').trim();

/**
 * iOS 16 and 17 can start over after a pause in the speech and then report only the last utterance as
 * final, or nothing. On iOS 18+ the library reports every utterance as final (so partial results are
 * ignored there); before it, the newest partial result is held and stored once the next one starts over.
 */
const UTTERANCES_FINAL_FROM_IOS = 18;
const holdsPartials = () => Platform.OS === 'ios' && parseInt(String(Platform.Version), 10) < UTTERANCES_FINAL_FROM_IOS;

/** Where a result starts and ends, or null when its words carry no real times. */
function heardSpan({ segments }: ExpoSpeechRecognitionResult): { start: number; end: number } | null {
  const timed = segments?.length > 0 && segments.every((s) => s.endTimeMillis > s.startTimeMillis);
  return timed ? { start: segments[0]!.startTimeMillis, end: segments[segments.length - 1]!.endTimeMillis } : null;
}

/** Whether `next` is a new utterance, not a newer version of `held`. */
function startsOver(held: ExpoSpeechRecognitionResult, next: ExpoSpeechRecognitionResult): boolean {
  const before = heardSpan(held);
  const after = heardSpan(next);
  if (before && after && after.start >= before.end - SAME_START_MS) return true;
  const was = plainWords(held.transcript);
  const now = plainWords(next.transcript);
  if (now.startsWith(was)) return false;
  // Only a finished utterance has times while the next one does not; otherwise far fewer words tell.
  return (before !== null && after === null) || now.split(' ').length * 2 <= was.split(' ').length;
}

/** Errors that mean recognition cannot run at all (or was stopped on purpose): never a partial result. */
const HARD_ERRORS: ReadonlySet<string> = new Set(['aborted', 'not-allowed', 'service-not-allowed', 'language-not-supported']);

/** `partial`: an error ended the session after some words were recognized; the rest is missing. */
type RecognizeResult = TranscriptionResult & { partial?: true };

/**
 * One recognizer session over one audio source. With `keepPartialOnError` (iOS, one session per
 * take), an error after some timed words resolves with them, flagged partial, instead of rejecting.
 */
async function recognize(
  audioSource: AudioSourceOptions,
  locale: string,
  signal?: AbortSignal,
  keepPartialOnError = false,
): Promise<RecognizeResult> {
  if (previousSessionEnd) await previousSessionEnd;
  if (signal?.aborted) throw new TranscriptionError('cancelled');

  return new Promise<RecognizeResult>((resolve, reject) => {
    const segments: RecognizedSegment[] = [];
    const transcripts: string[] = [];
    let settled = false;
    let ended = false;
    // Segment timestamps are relative to each final result's session on some
    // engines; we offset by the end of the previous final result when needed.
    let offsetMs = 0;
    /** The last final result, and where it starts in the lists above, so a longer version can replace it. */
    let lastFinal: { text: string; firstStart: number | undefined; segmentsAt: number; transcriptsAt: number; offsetBefore: number } | null = null;

    const holds = holdsPartials();
    /** iOS 16-17: the utterance being recognized, as last reported. */
    let held: ExpoSpeechRecognitionResult | null = null;
    /** A stored utterance had no word times: the caller estimates the timing of the whole text. */
    let untimed = false;
    const heard = (): TranscriptionResult => ({ segments: untimed ? [] : segments, transcript: transcripts.join(' ') });

    const add = (best: ExpoSpeechRecognitionResult) => {
      const segs = best.segments ?? [];
      // Some engines (seen reported for iOS 18) deliver the same final result twice; the copy
      // would repeat the sentence later in the captions. Same text and same first timestamp = repeat.
      // expo-speech-recognition on iOS 18 prefixes " " to every transcript after its first final
      // result, so the copy reads " hello there": compare (and keep) the trimmed text, which also
      // keeps that space out of the transcript and any cue estimated from it.
      const text = best.transcript.trim();
      const firstStart = segs[0]?.startTimeMillis;
      if (lastFinal && lastFinal.text === text && lastFinal.firstStart === firstStart) return;
      // A final result that starts at the same word and goes on from there contains the last one.
      if (
        lastFinal?.firstStart !== undefined &&
        firstStart !== undefined &&
        Math.abs(firstStart - lastFinal.firstStart) <= SAME_START_MS &&
        plainWords(text).startsWith(plainWords(lastFinal.text))
      ) {
        segments.length = lastFinal.segmentsAt;
        transcripts.length = lastFinal.transcriptsAt;
        offsetMs = lastFinal.offsetBefore;
      }
      lastFinal = { text, firstStart, segmentsAt: segments.length, transcriptsAt: transcripts.length, offsetBefore: offsetMs };
      if (text) transcripts.push(text);
      const needsOffset = segs.length > 0 && segments.length > 0 && segs[0]!.startTimeMillis < offsetMs;
      const base = needsOffset ? offsetMs : 0;
      for (const s of segs) {
        segments.push({
          text: s.segment,
          startMs: s.startTimeMillis + base,
          endMs: s.endTimeMillis + base,
          confidence: s.confidence,
        });
      }
      const last = segments[segments.length - 1];
      if (last) offsetMs = last.endMs;
    };

    /** Stores the held utterance: no final result will bring it. */
    const storeHeld = () => {
      if (!held) return;
      const timed = heardSpan(held) !== null;
      if (!timed) untimed = true;
      add(timed ? held : { ...held, segments: [] });
      held = null;
    };

    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      subs.forEach((s) => s.remove());
      // Settled before this session's own "end" arrived: hold the next session until it does.
      if (!ended) previousSessionEnd = awaitSessionEnd();
      signal?.removeEventListener('abort', onAbort);
      fn();
    };

    const subs = [
      ExpoSpeechRecognitionModule.addListener('result', (e) => {
        const best = e.results[0];
        if (!best) return;
        if (held && startsOver(held, best)) storeHeld();
        held = holds && !e.isFinal ? best : null;
        if (e.isFinal) add(best);
      }),
      ExpoSpeechRecognitionModule.addListener('error', (e) => {
        storeHeld();
        if (e.error === 'no-speech' || e.error === 'speech-timeout') {
          // Same rule as 'end': text heard without word timing (Android 13, some engines) still counts.
          finish(() => (segments.length || transcripts.length ? resolve(heard()) : reject(new TranscriptionError('no_speech'))));
          return;
        }
        // A long take can lose minutes of recognized text to a late error (audio capture, the speech
        // process dropped while the app was away): keep what was heard; the caller reports the rest.
        if (keepPartialOnError && heard().segments.length && !HARD_ERRORS.has(e.error)) {
          finish(() => resolve({ ...heard(), partial: true }));
          return;
        }
        const code: TranscriptionErrorCode =
          e.error === 'language-not-supported'
            ? 'language_not_supported'
            : e.error === 'not-allowed'
              ? 'permission_denied'
              : e.error === 'aborted'
                ? 'cancelled'
                : // Android sends this code for ERROR_INSUFFICIENT_PERMISSIONS, not the Dictation case.
                  e.error === 'service-not-allowed' && Platform.OS === 'ios'
                  ? 'service_not_allowed'
                  : 'failed';
        finish(() => reject(new TranscriptionError(code, e.message)));
      }),
      ExpoSpeechRecognitionModule.addListener('end', () => {
        ended = true;
        storeHeld();
        finish(() => (segments.length || transcripts.length ? resolve(heard()) : reject(new TranscriptionError('no_speech'))));
      }),
    ];

    const onAbort = () => {
      ExpoSpeechRecognitionModule.abort();
      finish(() => reject(new TranscriptionError('cancelled')));
    };
    signal?.addEventListener('abort', onAbort);

    try {
      ExpoSpeechRecognitionModule.start({
        lang: locale,
        // iOS 18+ drops earlier text at each pause. The library then reports every utterance as a final
        // result of its own, but only sees them when partial results are on. iOS 16-17: see holdsPartials.
        interimResults: Platform.OS === 'ios',
        continuous: true,
        requiresOnDeviceRecognition: true,
        addsPunctuation: true,
        audioSource,
      });
    } catch (e) {
      finish(() => reject(new TranscriptionError('failed', (e as Error).message)));
    }
  });
}
