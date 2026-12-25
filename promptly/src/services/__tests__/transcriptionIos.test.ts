/**
 * iOS captions must stay on the device: a language without an on-device model is refused instead of
 * letting the recognizer fall back to Apple's servers. The recognizer gets the take's sound as a WAV:
 * expo-speech-recognition opens files with AVAudioFile, which cannot read a movie on iOS (it then
 * ends as "no speech" with no error).
 */
import { TranscriptionError, transcribeRecording } from '../transcription';

const mockStart = jest.fn();
const mockListeners: Record<string, ((e: unknown) => void)[]> = {};
const emit = (name: string, e: unknown = {}) => (mockListeners[name] ?? []).slice().forEach((cb) => cb(e));
let mockOnDevice: boolean | null = false;
let mockAvailable = true;
const mockExtract = jest.fn();
const mockFiles = new Set<string>();
const WAV = 'file:///cache/exports/audio_1.wav';

jest.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
jest.mock('../nativeMedia', () => ({
  PromptlyMedia: {
    isAvailable: () => mockAvailable,
    supportsOnDeviceSpeech: () => mockOnDevice,
    extractAudioToWav: (...a: unknown[]) => mockExtract(...a),
  },
}));
jest.mock('expo-file-system', () => ({
  File: class {
    uri: string;
    constructor(u: string) {
      this.uri = u;
    }
    get exists() {
      return mockFiles.has(this.uri);
    }
    delete() {
      mockFiles.delete(this.uri);
    }
  },
  FileMode: {},
}));
jest.mock('expo-speech-recognition', () => ({
  ExpoSpeechRecognitionModule: {
    start: (...a: unknown[]) => mockStart(...a),
    // Android's on-device answer; iOS decides per language (supportsOnDeviceSpeech) instead.
    supportsOnDeviceRecognition: () => false,
    abort: jest.fn(),
    addListener: (name: string, cb: (e: unknown) => void) => {
      (mockListeners[name] ??= []).push(cb);
      return { remove: () => mockListeners[name]!.splice(mockListeners[name]!.indexOf(cb), 1) };
    },
  },
}));

beforeEach(() => {
  mockStart.mockClear();
  mockAvailable = true;
  mockFiles.clear();
  mockExtract.mockReset().mockImplementation(async () => {
    mockFiles.add(WAV);
    return { uri: WAV, sampleRate: 16_000, durationMs: 4_000 };
  });
});

it('refuses a language with no on-device recognizer and never starts recognition', async () => {
  mockOnDevice = false;
  const err = await transcribeRecording('file:///docs/take.mp4', 'he-IL').catch((e: unknown) => e);
  expect(err).toBeInstanceOf(TranscriptionError);
  expect((err as TranscriptionError).code).toBe('language_not_supported');
  expect(mockExtract).not.toHaveBeenCalled();
  expect(mockStart).not.toHaveBeenCalled();
});

describe('the sound given to the recognizer', () => {
  const word = (text: string, start: number) => ({ segment: text, startTimeMillis: start, endTimeMillis: start + 300, confidence: 0.9 });
  /** Starts a transcription and returns once the recognizer runs (`done` is its result). */
  const begin = async () => {
    mockOnDevice = true;
    const done = transcribeRecording('file:///docs/take.mov', 'en-US');
    await new Promise((r) => setTimeout(r, 0));
    return { done };
  };

  it('is a 16 kHz WAV taken from the movie, never the movie itself, and the WAV is deleted afterwards', async () => {
    mockOnDevice = true;
    const p = transcribeRecording('file:///docs/take.mov', 'en-US');
    await new Promise((r) => setTimeout(r, 0));
    expect(mockExtract).toHaveBeenCalledWith('file:///docs/take.mov', 16_000);
    expect(mockStart).toHaveBeenCalledWith(expect.objectContaining({ audioSource: { uri: WAV } }));
    emit('result', { isFinal: true, results: [{ transcript: 'hello', segments: [word('hello', 0)] }] });
    expect(mockFiles.has(WAV)).toBe(true); // still being read
    emit('end');
    expect((await p).transcript).toBe('hello');
    expect(mockFiles.size).toBe(0);
  });

  it('is deleted after a failure too', async () => {
    mockOnDevice = true;
    const p = transcribeRecording('file:///docs/take.mov', 'en-US').catch((e: { code: string }) => e.code);
    await new Promise((r) => setTimeout(r, 0));
    emit('error', { error: 'network', message: 'network' });
    emit('end');
    expect(await p).toBe('failed');
    expect(mockFiles.size).toBe(0);
  });

  it.each(['NoAudioTrack', 'ERR_NO_AUDIO_TRACK'])('reports a take without a sound track as no_audio (%s)', async (code) => {
    mockOnDevice = true;
    mockExtract.mockRejectedValueOnce(Object.assign(new Error('The recording has no audio track'), { code }));
    const err = await transcribeRecording('file:///docs/take.mov', 'en-US').catch((e: unknown) => e);
    expect((err as TranscriptionError).code).toBe('no_audio');
    expect(mockStart).not.toHaveBeenCalled();
  });

  it('needs the native media module', async () => {
    mockOnDevice = true;
    mockAvailable = false;
    const err = await transcribeRecording('file:///docs/take.mov', 'en-US').catch((e: unknown) => e);
    expect((err as TranscriptionError).code).toBe('unsupported_device');
  });

  it('returns at once on Cancel during the extraction and deletes the late WAV', async () => {
    mockOnDevice = true;
    let finish: (v: unknown) => void = () => {};
    mockExtract.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    const ac = new AbortController();
    const p = transcribeRecording('file:///docs/take.mov', 'en-US', { signal: ac.signal }).catch((e: { code: string }) => e.code);
    await Promise.resolve();
    ac.abort();
    expect(await p).toBe('cancelled');
    mockFiles.add('file:///cache/late.wav');
    finish({ uri: 'file:///cache/late.wav', sampleRate: 16_000, durationMs: 1000 });
    await new Promise((r) => setTimeout(r, 0));
    expect(mockFiles.size).toBe(0);
    expect(mockStart).not.toHaveBeenCalled();
  });

  // iOS 18+ drops earlier text at each pause; the library then reports every utterance as its own
  // final result, but only when partial results are requested.
  it('asks for partial results and keeps every utterance of a take with pauses', async () => {
    const { done } = await begin();
    expect(mockStart).toHaveBeenCalledWith(expect.objectContaining({ interimResults: true, continuous: true }));
    emit('result', { isFinal: false, results: [{ transcript: 'first', segments: [word('first', 0)] }] });
    emit('result', { isFinal: true, results: [{ transcript: 'first part', segments: [word('first', 0), word('part', 400)] }] });
    emit('result', { isFinal: false, results: [{ transcript: ' second', segments: [word('second', 3_000)] }] });
    emit('result', { isFinal: true, results: [{ transcript: ' second part', segments: [word('second', 3_000), word('part', 3_400)] }] });
    emit('end');
    const r = await done;
    expect(r.transcript).toBe('first part second part');
    expect(r.segments.map((s) => s.startMs)).toEqual([0, 400, 3_000, 3_400]);
  });

  // Should an iOS version report utterances cumulatively, the longer result replaces the shorter one.
  it('does not repeat text when a later final result contains the earlier one', async () => {
    const { done } = await begin();
    emit('result', { isFinal: true, results: [{ transcript: 'Hello there.', segments: [word('Hello', 100), word('there.', 500)] }] });
    emit('result', {
      isFinal: true,
      results: [{ transcript: ' Hello there, how are you?', segments: [word('Hello', 140), word('there,', 500), word('how', 2_000), word('are', 2_300), word('you?', 2_600)] }],
    });
    emit('end');
    const r = await done;
    expect(r.transcript).toBe('Hello there, how are you?');
    expect(r.segments.map((s) => [s.text, s.startMs])).toEqual([
      ['Hello', 140],
      ['there,', 500],
      ['how', 2_000],
      ['are', 2_300],
      ['you?', 2_600],
    ]);
  });

  // iOS 16 and 17 start over after a pause too, but the library reports only the session's own final
  // result there: the last utterance (16), or nothing (17).
  describe('before iOS 18', () => {
    const { Platform } = require('react-native') as { Platform: { Version?: string } };
    beforeEach(() => void (Platform.Version = '17.6.1'));
    afterEach(() => void delete Platform.Version);
    const say = (isFinal: boolean, transcript: string, segments: object[] = []) => emit('result', { isFinal, results: [{ transcript, segments }] });
    const untimed = (text: string) => text.split(' ').map((segment) => ({ segment, startTimeMillis: 0, endTimeMillis: 0, confidence: 0 }));

    it('keeps every utterance when no final result comes', async () => {
      const { done } = await begin();
      say(false, 'write', [word('write', 200)]);
      say(false, 'write your script', [word('write', 200), word('your', 600), word('script', 1_000)]);
      say(false, 'then', [word('then', 4_000)]);
      say(false, 'then read', [word('then', 4_000), word('read', 4_400)]);
      emit('end');
      const r = await done;
      expect(r.transcript).toBe('write your script then read');
      expect(r.segments.map((s) => s.startMs)).toEqual([200, 600, 1_000, 4_000, 4_400]);
    });

    it('does not repeat the last utterance when it comes as the final result', async () => {
      const { done } = await begin();
      say(false, 'write your script', [word('write', 200), word('your', 600), word('script', 1_000)]);
      say(false, 'then red', [word('then', 4_000), word('red', 4_400)]);
      say(true, 'Then read.', [word('Then', 4_000), word('read.', 4_400)]);
      emit('end');
      const r = await done;
      expect(r.transcript).toBe('write your script Then read.');
      expect(r.segments).toHaveLength(5);
    });

    it('keeps the text of utterances without word times, and gives no times for it (they are estimated)', async () => {
      const { done } = await begin();
      say(false, 'write your', untimed('write your'));
      say(false, 'right your script now', untimed('right your script now')); // revised, not a new utterance
      say(false, 'then', untimed('then'));
      say(false, 'then read', untimed('then read'));
      emit('error', { error: 'no-speech', message: 'no speech' });
      emit('end'); // iOS ends the session after the error
      const r = await done;
      expect(r).toEqual({ transcript: 'right your script now then read', segments: [] });
    });

    it('sees a new utterance by the missing times when only a finished one has them', async () => {
      const { done } = await begin();
      say(false, 'so we start', [word('so', 0), word('we', 400), word('start', 800)]);
      say(false, 'so then', untimed('so then'));
      say(false, 'so then read', [word('so', 3_000), word('then', 3_400), word('read', 3_800)]);
      emit('end');
      const r = await done;
      expect(r.transcript).toBe('so we start so then read');
      expect(r.segments.map((s) => s.startMs)).toEqual([0, 400, 800, 3_000, 3_400, 3_800]);
    });

    it('leaves iOS 18 as it was: only final results count', async () => {
      Platform.Version = '18.0';
      const { done } = await begin();
      say(true, 'write your script', [word('write', 200), word('your', 600), word('script', 1_000)]);
      say(false, 'then', [word('then', 4_000)]);
      emit('end');
      expect((await done).transcript).toBe('write your script');
    });
  });

  it('keeps a sentence that starts with the words of the one before it, said later', async () => {
    const { done } = await begin();
    emit('result', { isFinal: true, results: [{ transcript: 'So', segments: [word('So', 0)] }] });
    emit('result', { isFinal: true, results: [{ transcript: ' So we start', segments: [word('So', 2_000), word('we', 2_300), word('start', 2_600)] }] });
    emit('end');
    expect((await done).transcript).toBe('So So we start');
  });
});

it('starts on-device recognition when the language is supported', async () => {
  mockOnDevice = true;
  const ac = new AbortController();
  const p = transcribeRecording('file:///docs/take.mp4', 'en-US', { signal: ac.signal }).catch(() => null);
  await new Promise((r) => setTimeout(r, 0));
  expect(mockStart).toHaveBeenCalledWith(expect.objectContaining({ lang: 'en-US', requiresOnDeviceRecognition: true }));
  ac.abort();
  await p;
});

// supportsOnDeviceRecognition() reads the phone's default language on iOS, not the take's: only the
// per-language check above decides there.
it('does not apply the Android on-device check on iOS', async () => {
  mockOnDevice = true;
  emit('end'); // the previous test's aborted session ends
  const ac = new AbortController();
  const p = transcribeRecording('file:///docs/take.mp4', 'en-US', { signal: ac.signal }).catch((e: unknown) => e);
  await new Promise((r) => setTimeout(r, 0));
  expect(mockStart).toHaveBeenCalledTimes(1);
  ac.abort();
  expect(await p).not.toMatchObject({ code: 'unsupported_device' });
});

it('ignores a final result delivered twice (the sentence is not repeated)', async () => {
  mockOnDevice = true;
  emit('end'); // the previous test's aborted session ends
  const p = transcribeRecording('file:///docs/take.mp4', 'en-US');
  await new Promise((r) => setTimeout(r, 0));
  expect(mockStart).toHaveBeenCalled();
  const result = (t: string, start: number) => ({
    isFinal: true,
    results: [{ transcript: t, segments: [{ segment: t, startTimeMillis: start, endTimeMillis: start + 800, confidence: 0.9 }] }],
  });
  emit('result', result('hello there', 0));
  emit('result', result('hello there', 0));
  emit('result', result('hello there', 2000)); // said again later: kept
  emit('end');
  const r = await p;
  expect(r.transcript).toBe('hello there hello there');
  expect(r.segments.map((s) => s.startMs)).toEqual([0, 2000]);
});

it('ignores the iOS 18 repeat that arrives with a leading space, and keeps that space out of the text', async () => {
  // expo-speech-recognition on iOS 18 prefixes " " to every transcript after its first final
  // result (ExpoSpeechRecognitionModule.swift, hasSeenFinalResult), so the repeat of the first
  // utterance reads " hello there"; segment substrings carry no such prefix.
  mockOnDevice = true;
  const p = transcribeRecording('file:///docs/take.mp4', 'en-US');
  await new Promise((r) => setTimeout(r, 0));
  const seg = (text: string, start: number) => ({ segment: text, startTimeMillis: start, endTimeMillis: start + 800, confidence: 0.9 });
  emit('result', { isFinal: true, results: [{ transcript: 'hello there', segments: [seg('hello there', 0)] }] });
  emit('result', { isFinal: true, results: [{ transcript: ' hello there', segments: [seg('hello there', 0)] }] });
  emit('result', { isFinal: true, results: [{ transcript: ' how are you', segments: [seg('how are you', 2000)] }] });
  emit('end');
  const r = await p;
  expect(r.transcript).toBe('hello there how are you');
  expect(r.segments.map((s) => [s.text, s.startMs])).toEqual([
    ['hello there', 0],
    ['how are you', 2000],
  ]);
});

it('keeps the iOS 18 leading space out of a transcript heard without word timing', async () => {
  mockOnDevice = true;
  const p = transcribeRecording('file:///docs/take.mp4', 'en-US');
  await new Promise((r) => setTimeout(r, 0));
  emit('result', { isFinal: true, results: [{ transcript: 'hello there', segments: [] }] });
  emit('result', { isFinal: true, results: [{ transcript: ' hello there', segments: [] }] });
  emit('result', { isFinal: true, results: [{ transcript: ' how are you', segments: [] }] });
  emit('end');
  const r = await p;
  expect(r.transcript).toBe('hello there how are you');
  expect(r.segments).toEqual([]);
});

describe('an error after part of a long take was recognized', () => {
  const final = (t: string, start: number, end: number) => ({
    isFinal: true,
    results: [{ transcript: t, segments: [{ segment: t, startTimeMillis: start, endTimeMillis: end, confidence: 0.9 }] }],
  });
  const run = async (error: string, finals: [string, number, number][]) => {
    mockOnDevice = true;
    const p = transcribeRecording('file:///docs/take.mp4', 'en-US', { durationMs: 300_000 });
    await new Promise((r) => setTimeout(r, 0));
    for (const [t, s, e] of finals) emit('result', final(t, s, e));
    emit('error', { error, message: `${error} error` });
    emit('end'); // iOS ends the session after the error
    return p;
  };

  it('keeps the text heard so far and reports the rest of the take as a failed gap (e.g. network)', async () => {
    const r = await run('network', [
      ['hello there', 0, 1200],
      ['how are you', 90_000, 121_500],
    ]);
    expect(r.transcript).toBe('hello there how are you');
    expect(r.segments.map((s) => [s.text, s.startMs, s.endMs])).toEqual([
      ['hello there', 0, 1200],
      ['how are you', 90_000, 121_500],
    ]);
    expect(r.gaps).toEqual([{ startMs: 121_500, endMs: 300_000, reason: 'failed' }]);
    expect(r).not.toHaveProperty('partial');
  });

  it('keeps the text heard so far after an audio capture error', async () => {
    const r = await run('audio-capture', [['hello there', 0, 1200]]);
    expect(r.segments).toHaveLength(1);
    expect(r.gaps).toEqual([{ startMs: 1200, endMs: 300_000, reason: 'failed' }]);
  });

  it('still fails when the error comes before any final result', async () => {
    const err = await run('network', []).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(TranscriptionError);
    expect((err as TranscriptionError).code).toBe('failed');
  });

  it.each([
    ['not-allowed', 'permission_denied'],
    // iOS: Siri/Dictation off or restricted, on-device assets missing, or the recognizer unavailable.
    ['service-not-allowed', 'service_not_allowed'],
    ['language-not-supported', 'language_not_supported'],
    ['aborted', 'cancelled'],
  ])('still rejects %s (recognition cannot run at all) even after final results', async (error, code) => {
    const err = await run(error, [['hello there', 0, 1200]]).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(TranscriptionError);
    expect((err as TranscriptionError).code).toBe(code);
  });
});
