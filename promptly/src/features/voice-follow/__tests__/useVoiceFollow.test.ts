/* useVoiceFollow.stop() over the real ExpoSpeechEngine and a fake recognizer module. */
import { act, renderHook } from '@testing-library/react-native';

import { useVoiceFollow } from '../useVoiceFollow';

const mockListeners = new Map<string, Set<(e: unknown) => void>>();

jest.mock('expo-speech-recognition', () => ({
  ExpoSpeechRecognitionModule: {
    start: jest.fn(),
    stop: jest.fn(),
    getPermissionsAsync: jest.fn(async () => ({ granted: true, canAskAgain: true })),
    requestPermissionsAsync: jest.fn(async () => ({ granted: true })),
    supportsOnDeviceRecognition: jest.fn(() => false),
    isRecognitionAvailable: jest.fn(() => true),
    addListener: (name: string, cb: (e: unknown) => void) => {
      if (!mockListeners.has(name)) mockListeners.set(name, new Set());
      mockListeners.get(name)?.add(cb);
      return { remove: () => mockListeners.get(name)?.delete(cb) };
    },
  },
  AVAudioSessionCategory: {},
  AVAudioSessionCategoryOptions: {},
  AVAudioSessionMode: {},
}));
jest.mock('expo-file-system', () => ({ File: class {} }));
jest.mock('../../../services/analytics', () => ({ track: jest.fn() }));
jest.mock('../../../services/diagnosticsLog', () => ({ logDiagnostic: jest.fn() }));

const emit = (name: string, e: unknown = {}) => mockListeners.get(name)?.forEach((cb) => cb(e));
const W0 = 'file:///docs/recordings/take_1_audio_0.wav';
const W1 = 'file:///docs/recordings/take_1_audio_1.wav';

beforeEach(() => {
  jest.useFakeTimers();
  mockListeners.clear();
});
afterEach(() => jest.useRealTimers());

async function startedHook() {
  const { result } = await renderHook(() => useVoiceFollow('hello world'));
  await act(async () => {
    await result.current.start({ locale: 'en-US', persistAudio: true });
  });
  return result;
}

describe('useVoiceFollow.stop', () => {
  it('waits for the last audio file when its audioend comes well after Stop (Android final result)', async () => {
    const result = await startedHook();
    // The recognizer restarted once: _audio_0 is complete, _audio_1 is still being captured.
    emit('audiostart', { uri: W0, timestamp: 1_100 });
    emit('audioend', { uri: W0 });
    emit('audiostart', { uri: W1, timestamp: 5_000 });
    let audio: unknown = null;
    await act(async () => {
      void result.current.stop().then((a) => (audio = a));
      await jest.advanceTimersByTimeAsync(700);
      emit('audioend', { uri: W1 });
      await jest.advanceTimersByTimeAsync(500);
    });
    expect(audio).toEqual([
      { uri: W0, startedAt: 1_100 },
      { uri: W1, startedAt: 5_000 },
    ]);
  });

  it('wakes both of two overlapping stop() calls when the last file arrives', async () => {
    const result = await startedHook();
    emit('audiostart', { uri: W0, timestamp: 1_100 });
    const got: unknown[] = [];
    await act(async () => {
      void result.current.stop().then((a) => got.push(a));
      void result.current.stop().then((a) => got.push(a));
      await jest.advanceTimersByTimeAsync(700);
      emit('audioend', { uri: W0 });
      await jest.advanceTimersByTimeAsync(10);
    });
    expect(got).toEqual([[{ uri: W0, startedAt: 1_100 }], [{ uri: W0, startedAt: 1_100 }]]);
  });

  it('returns soon after Stop when no audio file is still open', async () => {
    const result = await startedHook();
    emit('audiostart', { uri: W0, timestamp: 1_100 });
    emit('audioend', { uri: W0 });
    let audio: unknown = null;
    await act(async () => {
      void result.current.stop().then((a) => (audio = a));
      await jest.advanceTimersByTimeAsync(450);
    });
    expect(audio).toEqual([{ uri: W0, startedAt: 1_100 }]);
  });

  it('gives up waiting for an audioend that never comes (bounded, the session falls back too)', async () => {
    const result = await startedHook();
    emit('audiostart', { uri: W0, timestamp: 1_100 });
    let audio: unknown = null;
    await act(async () => {
      void result.current.stop().then((a) => (audio = a));
      await jest.advanceTimersByTimeAsync(2_600);
    });
    expect(audio).toEqual([]);
  });
});
