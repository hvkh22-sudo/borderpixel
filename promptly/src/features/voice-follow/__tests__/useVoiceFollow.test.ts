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

/** iOS retries 'network' and 'audio-capture': emit until the engine gives up (10 retries with separate audio). */
async function emitLastingError(error: string) {
  for (let i = 0; i <= 10; i++) await act(async () => emit('error', { error, message: '' }));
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

/*
 * failedBeforeSpeech(): the recognizer could not work at all in this run (a terminal error before it
 * produced any words). The record screen gives back a free Voice Follow take counted at start.
 */
describe('useVoiceFollow.failedBeforeSpeech', () => {
  const result = (transcript: string) => ({ isFinal: false, results: [{ transcript }] });

  it.each(['language-not-supported', 'service-not-allowed', 'network', 'audio-capture', 'not-allowed', 'some-new-code'])(
    "'%s' right after the start is a failed start",
    async (error) => {
      const hook = await startedHook();
      await emitLastingError(error);
      expect(hook.current.failedBeforeSpeech()).toBe(true);
    },
  );

  it('an empty result is not speech', async () => {
    const hook = await startedHook();
    await act(async () => emit('result', result('  ')));
    await act(async () => emit('error', { error: 'language-not-supported', message: '' }));
    expect(hook.current.failedBeforeSpeech()).toBe(true);
  });

  it('a failure after the recognizer heard words is not a failed start', async () => {
    const hook = await startedHook();
    await act(async () => emit('result', result('hello')));
    await emitLastingError('network');
    expect(hook.current.snapshot.status).toBe('error');
    expect(hook.current.failedBeforeSpeech()).toBe(false);
  });

  it.each(['interrupted', 'no-speech', 'aborted', 'speech-timeout', 'nomatch'])("'%s' is not a failed start", async (error) => {
    const hook = await startedHook();
    await act(async () => emit('error', { error, message: '' }));
    expect(hook.current.failedBeforeSpeech()).toBe(false);
  });

  it('transient errors the engine retries are not a failed start', async () => {
    const hook = await startedHook();
    await act(async () => emit('error', { error: 'busy', message: '' }));
    expect(hook.current.failedBeforeSpeech()).toBe(false);
  });

  it('our own stop is not a failed start, nor is a late error of the stopped recognizer', async () => {
    const hook = await startedHook();
    await act(async () => {
      void hook.current.stop();
      await jest.advanceTimersByTimeAsync(500);
    });
    await act(async () => emit('error', { error: 'language-not-supported', message: '' }));
    expect(hook.current.failedBeforeSpeech()).toBe(false);
  });

  it('a new start forgets the previous run', async () => {
    const hook = await startedHook();
    await act(async () => emit('error', { error: 'language-not-supported', message: '' }));
    expect(hook.current.failedBeforeSpeech()).toBe(true);
    await act(async () => {
      await hook.current.start({ locale: 'en-US', persistAudio: true });
    });
    expect(hook.current.failedBeforeSpeech()).toBe(false);
  });
});

/*
 * A deep link can stack a second Record screen over the first; both hold a Voice Follow engine over
 * the one native recognizer. Only the screen that is following reports its recognizer's failure.
 */
describe('useVoiceFollow with a second, idle screen', () => {
  const { track } = jest.requireMock('../../../services/analytics') as { track: jest.Mock };
  const { logDiagnostic } = jest.requireMock('../../../services/diagnosticsLog') as { logDiagnostic: jest.Mock };
  const failures = () => track.mock.calls.filter(([e]) => (e as { name: string }).name === 'voice_follow_failed');

  it("the idle screen neither reports nor shows the other screen's recognizer error", async () => {
    track.mockClear();
    logDiagnostic.mockClear();
    const { result: idle } = await renderHook(() => useVoiceFollow('another script'));
    const following = await startedHook();
    await act(async () => emit('error', { error: 'language-not-supported', message: '' }));
    expect(failures()).toEqual([[{ name: 'voice_follow_failed', code: 'language-not-supported' }]]);
    expect(logDiagnostic).toHaveBeenCalledTimes(1);
    expect(following.current.snapshot.error).toBe('language-not-supported');
    expect(idle.current.snapshot.status).toBe('idle');
    expect(idle.current.snapshot.error).toBeNull();
  });
});
