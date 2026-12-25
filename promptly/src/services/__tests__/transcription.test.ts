/**
 * Long-take transcription on Android: the WAV is cut into parts in JS, each
 * part is recognized in turn (fake recognizer), and results are merged onto
 * the take's timeline. A failed part becomes a reported gap.
 */
import { cueAt, segmentsToWords, segmentWords, hasWordLevelTiming } from '../../features/captions/captions';
import { transcribeRecording } from '../transcription';

type Listener = (e: unknown) => void;
const mockListeners: Record<string, Listener[]> = {};
const mockFiles = new Map<string, Uint8Array>();
const mockStarted: string[] = [];
const mockInterim: unknown[] = [];
let mockSession = 0;
/** Part file names whose write() fails (disk full) after leaving a partial file behind. */
let mockWriteFails: (uri: string) => boolean = () => false;
/** Per part file name: what the fake engine "hears". */
let mockScript: (uri: string) => {
  error?: string;
  segments?: { segment: string; startTimeMillis: number; endTimeMillis: number }[];
  /** Text without segments (Android 13, non-Google engines). */
  transcript?: string;
  /** An error sent after the final result (e.g. 'speech-timeout' on trailing silence), then "end". */
  trailingError?: string;
};

jest.mock('react-native', () => ({ Platform: { OS: 'android' } }));
jest.mock('../nativeMedia', () => ({
  PromptlyMedia: {
    isAvailable: () => true,
    extractAudioToWav: jest.fn(async () => {
      const dataBytes = 120_000 * 32; // 120 s, 16 kHz mono 16-bit
      const bytes = new Uint8Array(44 + dataBytes);
      const { wavHeader } = jest.requireActual('../../features/captions/longTake');
      bytes.set(wavHeader(dataBytes, 16_000), 0);
      mockFiles.set('file:///cache/audio_1.wav', bytes);
      return { uri: 'file:///cache/audio_1.wav', sampleRate: 16_000, durationMs: 120_000 };
    }),
  },
}));
jest.mock('expo-file-system', () => ({
  FileMode: { ReadOnly: 'r' },
  File: class {
    uri: string;
    constructor(fileUri: string) {
      this.uri = fileUri;
    }
    get exists() {
      return mockFiles.has(this.uri);
    }
    delete() {
      mockFiles.delete(this.uri);
    }
    async write(bytes: Uint8Array) {
      if (mockWriteFails(this.uri)) {
        mockFiles.set(this.uri, bytes.slice(0, 1_000));
        throw new Error('ENOSPC: no space left on device');
      }
      mockFiles.set(this.uri, bytes);
    }
    open() {
      const data = mockFiles.get(this.uri)!;
      return {
        offset: 0,
        size: data.length,
        async readBytes(n: number) {
          const out = data.slice(this.offset, this.offset + n);
          this.offset += out.length;
          return out;
        },
        close() {},
      };
    }
  },
}));
jest.mock('expo-speech-recognition', () => ({
  AudioEncodingAndroid: { ENCODING_PCM_16BIT: 2 },
  ExpoSpeechRecognitionModule: {
    supportsOnDeviceRecognition: jest.fn(() => true),
    addListener: (name: string, cb: Listener) => {
      (mockListeners[name] ??= []).push(cb);
      return { remove: () => (mockListeners[name] = mockListeners[name]!.filter((l) => l !== cb)) };
    },
    abort: jest.fn(() => {
      mockSession++; // the aborted session sends nothing more but its "end"
      setTimeout(() => [...(mockListeners.end ?? [])].forEach((l) => l({})), 0);
    }),
    start: ({ audioSource, interimResults }: { audioSource: { uri: string }; interimResults: boolean }) => {
      mockStarted.push(audioSource.uri);
      mockInterim.push(interimResults);
      const session = ++mockSession;
      const out = mockScript(audioSource.uri);
      setTimeout(() => {
        if (session !== mockSession) return;
        const emit = (n: string, e: unknown) => [...(mockListeners[n] ?? [])].forEach((l) => l(e));
        if (out.error) {
          // As on Android: "error" is sent at once, "end" later from a main-thread
          // runnable (ExpoSpeechService.teardownAndEnd), after JS has moved on.
          emit('error', { error: out.error, message: out.error });
          setTimeout(() => emit('end', {}), 0);
          return;
        }
        const segments = (out.segments ?? []).map((s) => ({ ...s, confidence: 0.9 }));
        emit('result', { isFinal: true, results: [{ transcript: out.transcript ?? segments.map((s) => s.segment).join(' '), segments }] });
        if (out.trailingError) {
          emit('error', { error: out.trailingError, message: out.trailingError });
          setTimeout(() => emit('end', {}), 0);
          return;
        }
        emit('end', {});
      }, 0);
    },
  },
}));

const part = (uri: string) => Number(/_part(\d+)\.wav$/.exec(uri)?.[1] ?? 0);

beforeEach(() => {
  mockFiles.clear();
  mockStarted.length = 0;
  mockWriteFails = () => false;
});

it('recognizes a 2-minute take in three parts, offsets and de-duplicates the overlaps', async () => {
  mockScript = (uri) => {
    switch (part(uri)) {
      case 1: // 0–50 s
        return { segments: [{ segment: 'start', startTimeMillis: 1_000, endTimeMillis: 1_400 }, { segment: 'bridge', startTimeMillis: 49_100, endTimeMillis: 49_400 }] };
      case 2: // 49–99 s: hears "bridge" again at its start
        return { segments: [{ segment: 'bridge', startTimeMillis: 120, endTimeMillis: 420 }, { segment: 'middle', startTimeMillis: 20_000, endTimeMillis: 20_300 }] };
      default: // 98–120 s
        return { segments: [{ segment: 'end', startTimeMillis: 10_000, endTimeMillis: 10_400 }] };
    }
  };
  const progress: string[] = [];
  const r = await transcribeRecording('file:///docs/take.mp4', 'en-US', { durationMs: 120_000, onProgress: (n, total) => progress.push(`${n}/${total}`) });
  expect(progress).toEqual(['1/3', '2/3', '3/3']);
  expect(mockStarted.map(part)).toEqual([1, 2, 3]);
  expect(r.segments.map((s) => [s.text, s.startMs])).toEqual([
    ['start', 1_000],
    ['bridge', 49_100],
    ['middle', 69_000],
    ['end', 108_000],
  ]);
  expect(r.gaps).toBeUndefined();
  // Parts and the extracted WAV are cleaned up.
  expect(mockFiles.size).toBe(0);
});

it('writes each part as a valid WAV of the planned length', async () => {
  const sizes: number[] = [];
  mockScript = (uri) => {
    sizes.push(mockFiles.get(uri)!.length);
    return { segments: [{ segment: 'x', startTimeMillis: 0, endTimeMillis: 100 }] };
  };
  await transcribeRecording('file:///docs/take.mp4', 'en-US');
  expect(sizes).toEqual([44 + 50_000 * 32, 44 + 50_000 * 32, 44 + 22_000 * 32]);
  // Partial results are only needed on iOS (see transcriptionIos.test.ts).
  expect(mockInterim.slice(-3)).toEqual([false, false, false]);
});

it('reports a failed part as a gap instead of failing the whole take', async () => {
  mockScript = (uri) =>
    part(uri) === 2 ? { error: 'network' } : { segments: [{ segment: `p${part(uri)}`, startTimeMillis: 5_000, endTimeMillis: 5_300 }] };
  const r = await transcribeRecording('file:///docs/take.mp4', 'en-US');
  expect(r.segments.map((s) => s.text)).toEqual(['p1', 'p3']);
  expect(r.gaps).toEqual([{ startMs: 49_000, endMs: 99_000, reason: 'failed' }]);
});

it('reports a part that cannot be written (disk full) as a gap and deletes the partial part file', async () => {
  mockWriteFails = (uri) => part(uri) === 2;
  mockScript = (uri) => ({ segments: [{ segment: `p${part(uri)}`, startTimeMillis: 5_000, endTimeMillis: 5_300 }] });
  const r = await transcribeRecording('file:///docs/take.mp4', 'en-US');
  expect(mockStarted.map(part)).toEqual([1, 3]);
  expect(r.segments.map((s) => s.text)).toEqual(['p1', 'p3']);
  expect(r.gaps).toEqual([{ startMs: 49_000, endMs: 99_000, reason: 'failed' }]);
  // Neither the partial _part2.wav nor the full WAV is left in the cache.
  expect([...mockFiles.keys()].filter((u) => u.endsWith('_part2.wav'))).toEqual([]);
  expect(mockFiles.size).toBe(0);
});

it('fails like all recognitions failing when no part can be written', async () => {
  mockWriteFails = () => true;
  mockScript = () => ({ segments: [{ segment: 'never', startTimeMillis: 5_000, endTimeMillis: 5_300 }] });
  await expect(transcribeRecording('file:///docs/take.mp4', 'en-US')).rejects.toMatchObject({ code: 'failed' });
  expect(mockStarted).toEqual([]);
  expect(mockFiles.size).toBe(0);
});

// Android maps ERROR_INSUFFICIENT_PERMISSIONS to "service-not-allowed": not the iOS Dictation case,
// so it stays a generic failed part rather than the iOS-only service_not_allowed code.
it('keeps service-not-allowed a generic failure on Android', async () => {
  mockScript = () => ({ error: 'service-not-allowed' });
  await expect(transcribeRecording('file:///docs/take.mp4', 'en-US')).rejects.toMatchObject({ code: 'failed' });
});

it('treats a silent part as normal and stops on cancel', async () => {
  mockScript = (uri) => (part(uri) === 1 ? { error: 'no-speech' } : { segments: [{ segment: 'hi', startTimeMillis: 5_000, endTimeMillis: 5_200 }] });
  const r = await transcribeRecording('file:///docs/take.mp4', 'en-US');
  expect(r.gaps).toBeUndefined();
  expect(r.segments).toHaveLength(2);

  const ctrl = new AbortController();
  mockScript = () => {
    ctrl.abort();
    return { segments: [] };
  };
  await expect(transcribeRecording('file:///docs/take.mp4', 'en-US', { signal: ctrl.signal })).rejects.toMatchObject({ code: 'cancelled' });
  expect(mockStarted.filter((u) => part(u) > 1).length).toBe(2); // from the first run only
  expect(mockFiles.size).toBe(0);
});

it('does not let the late "end" of a failed part end the next part (Android event order)', async () => {
  mockScript = (uri) =>
    part(uri) === 1 ? { error: 'network' } : { segments: [{ segment: `p${part(uri)}`, startTimeMillis: 5_000, endTimeMillis: 5_300 }] };
  const r = await transcribeRecording('file:///docs/take.mp4', 'en-US');
  expect(r.segments.map((s) => [s.text, s.startMs])).toEqual([
    ['p2', 54_000],
    ['p3', 103_000],
  ]);
  expect(r.gaps).toEqual([{ startMs: 0, endMs: 50_000, reason: 'failed' }]);
});

it('does not let the late "end" of a silent part swallow the next part', async () => {
  mockScript = (uri) => (part(uri) === 2 ? { error: 'no-speech' } : { segments: [{ segment: `p${part(uri)}`, startTimeMillis: 5_000, endTimeMillis: 5_300 }] });
  const r = await transcribeRecording('file:///docs/take.mp4', 'en-US');
  expect(r.segments.map((s) => s.text)).toEqual(['p1', 'p3']);
  expect(r.gaps).toBeUndefined();
});

it('returns at once on Cancel during audio extraction and deletes the late WAV', async () => {
  const { PromptlyMedia } = jest.requireMock('../nativeMedia');
  let finish: (v: { uri: string; sampleRate: number; durationMs: number }) => void = () => {};
  PromptlyMedia.extractAudioToWav.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const ac = new AbortController();
  const pending = transcribeRecording('file:///docs/take.mp4', 'en-US', { signal: ac.signal }).catch((e: { code: string }) => e.code);
  await Promise.resolve();
  ac.abort();
  expect(await pending).toBe('cancelled');
  mockFiles.set('file:///cache/late.wav', new Uint8Array(10));
  finish({ uri: 'file:///cache/late.wav', sampleRate: 16_000, durationMs: 1000 });
  await Promise.resolve();
  expect(mockFiles.has('file:///cache/late.wav')).toBe(false);
  expect(mockStarted).toHaveLength(0);
});

// A file audioSource only works with the on-device recognizer on Android 13+; without one each part
// failed with "audio-capture" and the screen offered a Retry that could never work.
it('refuses up front as unsupported_device where there is no on-device recognizer', async () => {
  const { ExpoSpeechRecognitionModule } = jest.requireMock('expo-speech-recognition');
  const { PromptlyMedia } = jest.requireMock('../nativeMedia');
  ExpoSpeechRecognitionModule.supportsOnDeviceRecognition.mockReturnValueOnce(false);
  PromptlyMedia.extractAudioToWav.mockClear();
  const code = await transcribeRecording('file:///docs/take.mp4', 'en-US').catch((e: { code: string }) => e.code);
  expect(code).toBe('unsupported_device');
  expect(PromptlyMedia.extractAudioToWav).not.toHaveBeenCalled();
  expect(mockStarted).toHaveLength(0);
});

// A take saved without sound (rec.audioMissing) has no audio track: promptly-media's Android
// extractor rejects with code "NoAudioTrack". That is not a failure Retry can fix.
it('reports a take without an audio track as no_audio, not a generic failure', async () => {
  const { PromptlyMedia } = jest.requireMock('../nativeMedia');
  PromptlyMedia.extractAudioToWav.mockRejectedValueOnce(Object.assign(new Error('The recording has no audio track'), { code: 'NoAudioTrack' }));
  const code = await transcribeRecording('file:///docs/take.mp4', 'en-US').catch((e: { code: string }) => e.code);
  expect(code).toBe('no_audio');
  expect(mockStarted).toHaveLength(0);
});

it('keeps other extraction errors as they are', async () => {
  const { PromptlyMedia } = jest.requireMock('../nativeMedia');
  const boom = Object.assign(new Error('decoder'), { code: 'ERR_UNEXPECTED' });
  PromptlyMedia.extractAudioToWav.mockRejectedValueOnce(boom);
  await expect(transcribeRecording('file:///docs/take.mp4', 'en-US')).rejects.toBe(boom);
});

it('does not let Android word end times swallow a pause (end = next word start - 1 ms)', async () => {
  // expo-speech-recognition on Android 14+: each part ends 1 ms before the next starts; the last ends at its start.
  const parts = [
    ['so', 0],
    ['anyway', 2_300],
    ['we', 2_700],
    ['start', 2_900],
  ] as const;
  mockScript = (uri) =>
    part(uri) === 1
      ? { segments: parts.map(([segment, at], i) => ({ segment, startTimeMillis: at, endTimeMillis: parts[i + 1] ? parts[i + 1]![1] - 1 : at })) }
      : { error: 'no-speech' };
  const r = await transcribeRecording('file:///docs/take.mp4', 'en-US');
  const cues = segmentWords(segmentsToWords(r.segments));
  expect(cues.map((c) => c.text)).toEqual(['so', 'anyway we start']);
  // "anyway" is not shown before it is said.
  expect(cues[0]!.endMs).toBeLessThan(2_300);
  expect(cues[1]!.startMs).toBe(2_300);
  // "start" (reported with end = start) stays on screen while it is said.
  expect(cues[1]!.endMs).toBeGreaterThan(2_900 + 200);
  expect(cueAt(cues, 3_000)).toBe(cues[1]);
});

// Android reports the last word of each recognizer result with end = start: it had no duration, so
// its cue disappeared the moment the word began and the take's final word was cut off.
it('gives a zero-length Android word an estimated duration, within the next word and the part', async () => {
  mockScript = (uri) => {
    switch (part(uri)) {
      case 1:
        return {
          segments: [
            { segment: 'hi', startTimeMillis: 1_000, endTimeMillis: 1_000 },
            { segment: 'there', startTimeMillis: 1_150, endTimeMillis: 1_149 + 300 },
            { segment: 'friends', startTimeMillis: 5_000, endTimeMillis: 5_000 },
          ],
        };
      case 3: // 98–120 s: the take's last word starts 100 ms before the end
        return { segments: [{ segment: 'goodbye', startTimeMillis: 21_900, endTimeMillis: 21_900 }] };
      default:
        return { error: 'no-speech' };
    }
  };
  const r = await transcribeRecording('file:///docs/take.mp4', 'en-US');
  expect(r.segments.map((s) => [s.text, s.startMs, s.endMs])).toEqual([
    ['hi', 1_000, 1_149], // clamped to 1 ms before "there"
    ['there', 1_150, 1_449],
    ['friends', 5_000, 5_000 + 7 * 80], // estimated from its length
    ['goodbye', 119_900, 120_000], // never past the end of the take
  ]);
});

it('does not repeat words heard in the overlap when parts have text but no timing', async () => {
  const many = (p: string, n: number) => Array.from({ length: n }, (_, i) => `${p}${i}`).join(' ');
  mockScript = (uri) => {
    switch (part(uri)) {
      case 1:
        return { transcript: `${many('a', 99)} edge` };
      case 2: // 49–99 s: hears "edge" again at its start
        return { transcript: `edge ${many('b', 98)} bridge` };
      default:
        return { transcript: `bridge ${many('c', 40)}` };
    }
  };
  const r = await transcribeRecording('file:///docs/take.mp4', 'en-US');
  const words = segmentsToWords(r.segments);
  expect(words.map((w) => w.text).join(' ')).toBe(`${many('a', 99)} edge ${many('b', 98)} bridge ${many('c', 40)}`);
  expect(hasWordLevelTiming(words)).toBe(false);
  // Each part's phrase covers only its own share of the take, so estimated words never run backwards in time.
  for (let i = 1; i < r.segments.length; i++) expect(r.segments[i]!.startMs).toBeGreaterThanOrEqual(r.segments[i - 1]!.endMs);
  for (let i = 1; i < words.length; i++) expect(words[i]!.startMs).toBeGreaterThanOrEqual(words[i - 1]!.startMs);
});

it('flags a one-word part without timing as estimated', async () => {
  mockScript = (uri) => (part(uri) === 2 ? { transcript: 'hello' } : { error: 'no-speech' });
  const r = await transcribeRecording('file:///docs/take.mp4', 'en-US');
  expect(hasWordLevelTiming(segmentsToWords(r.segments))).toBe(false);
});

// Bug hunt round 3: text without word timing, then a no-speech/speech-timeout error on the trailing
// silence, was rejected as no_speech (the 'end' path keeps it), so the part's words were dropped.
it.each(['speech-timeout', 'no-speech'])('keeps a part heard without timing when %s follows its result', async (err) => {
  mockScript = (uri) =>
    part(uri) === 2
      ? { transcript: 'and that is why we ship weekly', trailingError: err }
      : { segments: [{ segment: `p${part(uri)}`, startTimeMillis: 5_000, endTimeMillis: 5_300 }] };
  const r = await transcribeRecording('file:///docs/take.mp4', 'en-US');
  expect(r.segments.map((s) => s.text).join(' ')).toContain('ship weekly');
  expect(r.gaps).toBeUndefined();
});
