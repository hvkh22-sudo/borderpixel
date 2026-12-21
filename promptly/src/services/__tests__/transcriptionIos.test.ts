/**
 * iOS captions must stay on the device: a language without an on-device model is refused instead of
 * letting the recognizer fall back to Apple's servers.
 */
import { TranscriptionError, transcribeRecording } from '../transcription';

const mockStart = jest.fn();
const mockListeners: Record<string, ((e: unknown) => void)[]> = {};
const emit = (name: string, e: unknown = {}) => (mockListeners[name] ?? []).slice().forEach((cb) => cb(e));
let mockOnDevice: boolean | null = false;

jest.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
jest.mock('../nativeMedia', () => ({
  PromptlyMedia: { isAvailable: () => true, supportsOnDeviceSpeech: () => mockOnDevice },
}));
jest.mock('expo-file-system', () => ({ File: class {}, FileMode: {} }));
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

beforeEach(() => mockStart.mockClear());

it('refuses a language with no on-device recognizer and never starts recognition', async () => {
  mockOnDevice = false;
  const err = await transcribeRecording('file:///docs/take.mp4', 'he-IL').catch((e: unknown) => e);
  expect(err).toBeInstanceOf(TranscriptionError);
  expect((err as TranscriptionError).code).toBe('language_not_supported');
  expect(mockStart).not.toHaveBeenCalled();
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
