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
