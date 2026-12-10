/* Session bookkeeping of ExpoSpeechEngine over a fake recognizer module. */
import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition';

import { ExpoSpeechEngine, persistOptions, wantsOnDeviceRecognition } from '../speechEngine';

const mockListeners = new Map<string, Set<(e: unknown) => void>>();

jest.mock('expo-speech-recognition', () => ({
  ExpoSpeechRecognitionModule: {
    start: jest.fn(),
    stop: jest.fn(),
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

const emit = (name: string, e: unknown = {}) => mockListeners.get(name)?.forEach((cb) => cb(e));
const start = ExpoSpeechRecognitionModule.start as jest.Mock;
const opts = { locale: 'en-US', contextualStrings: [], onDevice: true };

beforeEach(() => {
  jest.useFakeTimers();
  mockListeners.clear();
  start.mockClear();
});
afterEach(() => jest.useRealTimers());

describe('ExpoSpeechEngine', () => {
  it('restarts a session that ended on its own', async () => {
    const engine = new ExpoSpeechEngine();
    const ended = jest.fn();
    engine.onEnd(ended);
    await engine.start(opts);
    emit('end');
    jest.advanceTimersByTime(200);
    expect(ended).toHaveBeenCalledTimes(1);
    expect(start).toHaveBeenCalledTimes(2);
  });

  it('gives every native session of a take its own audio file (a restart never overwrites one)', async () => {
    const engine = new ExpoSpeechEngine();
    engine.onEnd(() => {});
    await engine.start({ ...opts, persistAudio: true, audioFilePrefix: 'file:///docs/recordings/take_7' });
    emit('end');
    jest.advanceTimersByTime(200);
    const names = start.mock.calls.map((c) => (c[0] as { recordingOptions?: { outputFileName?: string } }).recordingOptions?.outputFileName);
    expect(names).toEqual(['take_7_audio_0.wav', 'take_7_audio_1.wav']);
    // A new take starts numbering again.
    await engine.stop();
    await engine.start({ ...opts, persistAudio: true, audioFilePrefix: 'file:///docs/recordings/take_8' });
    expect((start.mock.calls.at(-1)![0] as { recordingOptions: { outputFileName: string } }).recordingOptions.outputFileName).toBe('take_8_audio_0.wav');
  });

  it('a late end from a stopped session neither restarts nor ends the new one', async () => {
    const engine = new ExpoSpeechEngine();
    const ended = jest.fn();
    engine.onEnd(ended);
    await engine.start(opts);
    await engine.stop();
    await engine.start(opts); // quick retake: old session's 'end' still pending
    emit('end'); // late end of the first session
    jest.advanceTimersByTime(200);
    expect(start).toHaveBeenCalledTimes(2);
    expect(ended).not.toHaveBeenCalled();
    // The current session's own end still restarts it.
    emit('end');
    jest.advanceTimersByTime(200);
    expect(ended).toHaveBeenCalledTimes(1);
    expect(start).toHaveBeenCalledTimes(3);
  });

  it('does not restart after stop', async () => {
    const engine = new ExpoSpeechEngine();
    engine.onEnd(() => {});
    await engine.start(opts);
    await engine.stop();
    emit('end');
    jest.advanceTimersByTime(200);
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('retries transient Android errors (busy/client) with backoff before reporting an error', async () => {
    const engine = new ExpoSpeechEngine();
    const errors = jest.fn();
    engine.onEnd(() => {});
    engine.onError(errors);
    await engine.start(opts);
    for (let i = 1; i <= 3; i++) {
      emit('error', { error: i % 2 ? 'busy' : 'client', message: '' });
      emit('end');
      jest.advanceTimersByTime(1000);
      expect(start).toHaveBeenCalledTimes(1 + i);
    }
    expect(errors).not.toHaveBeenCalled();
    emit('error', { error: 'busy', message: '' });
    expect(errors).toHaveBeenCalledWith('unknown', '');
  });

  it('keeps retrying longer when it is the take\'s only microphone (separate audio), with capped backoff', async () => {
    const engine = new ExpoSpeechEngine(() => {});
    const errors = jest.fn();
    engine.onEnd(() => {});
    engine.onError(errors);
    await engine.start({ ...opts, persistAudio: true, audioFilePrefix: 'file:///docs/recordings/take_1', recordingStartedAt: 0 });
    for (let i = 1; i <= 10; i++) {
      emit('error', { error: 'busy', message: '' });
      emit('end');
      jest.advanceTimersByTime(2000);
      expect(start).toHaveBeenCalledTimes(1 + i);
    }
    expect(errors).not.toHaveBeenCalled();
    emit('error', { error: 'busy', message: '' });
    expect(errors).toHaveBeenCalledWith('unknown', '');
  });

  it('ignores a late error from a session that was already stopped', async () => {
    const engine = new ExpoSpeechEngine();
    const errors = jest.fn();
    engine.onEnd(() => {});
    engine.onError(errors);
    await engine.start(opts);
    await engine.stop();
    await engine.start(opts);
    emit('error', { error: 'audio-capture', message: '' }); // from the stopped session
    expect(errors).not.toHaveBeenCalled();
    emit('end'); // its end
    jest.advanceTimersByTime(200);
    // The new session still restarts on its own end.
    emit('end');
    jest.advanceTimersByTime(200);
    expect(start).toHaveBeenCalledTimes(3);
  });

  it('reports a persisted file still open until its audioend, and forgets an earlier take\'s', async () => {
    const engine = new ExpoSpeechEngine();
    const got = jest.fn();
    engine.onAudioPersisted(got);
    await engine.start({ ...opts, persistAudio: true });
    emit('audiostart', { uri: 'file:///cache/a.wav', timestamp: 1 });
    expect(engine.hasPendingAudio()).toBe(true);
    emit('audioend', { uri: 'file:///cache/a.wav' });
    expect(engine.hasPendingAudio()).toBe(false);
    emit('audiostart', { uri: 'file:///cache/b.wav', timestamp: 2 });
    await engine.stop();
    await engine.start({ ...opts, persistAudio: true }); // next take; b.wav's audioend never came
    expect(engine.hasPendingAudio()).toBe(false);
    emit('audioend', { uri: 'file:///cache/b.wav' });
    expect(got).toHaveBeenCalledTimes(1);
  });
});

describe('persistOptions', () => {
  it("names each session's audio after the take, in the take's folder", () => {
    expect(persistOptions('file:///docs/recordings/take_1', 0)).toEqual({ persist: true, outputDirectory: 'file:///docs/recordings', outputFileName: 'take_1_audio_0.wav' });
    expect(persistOptions('file:///docs/recordings/take_1', 2).outputFileName).toBe('take_1_audio_2.wav');
    // No take: the recognizer's own default (cache) location.
    expect(persistOptions(undefined, 0)).toEqual({ persist: true });
    expect(persistOptions('take_1', 0)).toEqual({ persist: true });
  });
});

describe('segment timing next to the take', () => {
  it('records each persisted segment start of this take in take_X_audio.json', async () => {
    const writes: [string, string][] = [];
    const engine = new ExpoSpeechEngine((uri, text) => writes.push([uri, text]));
    engine.onAudioPersisted(() => {});
    await engine.start({ ...opts, persistAudio: true, audioFilePrefix: 'file:///docs/recordings/take_7', recordingStartedAt: 1_000 });
    emit('audiostart', { uri: 'file:///docs/recordings/take_7_audio_0.wav', timestamp: 1_120 });
    emit('audiostart', { uri: 'file:///cache/other_take.wav', timestamp: 1_500 }); // not this take's file
    emit('audiostart', { uri: 'file:///docs/recordings/take_7_audio_1.wav', timestamp: 9_000 });
    expect(writes.at(-1)![0]).toBe('file:///docs/recordings/take_7_audio.json');
    expect(JSON.parse(writes.at(-1)![1])).toEqual({
      version: 1,
      recordingStartedAt: 1_000,
      segments: [
        { file: 'take_7_audio_0.wav', startedAt: 1_120 },
        { file: 'take_7_audio_1.wav', startedAt: 9_000 },
      ],
    });
  });

  it('writes nothing when audio is not persisted for a take', async () => {
    const writes: string[] = [];
    const engine = new ExpoSpeechEngine((uri) => writes.push(uri));
    engine.onAudioPersisted(() => {});
    await engine.start(opts);
    emit('audiostart', { uri: 'file:///cache/a.wav', timestamp: 1 });
    expect(writes).toEqual([]);
  });
});

describe('wantsOnDeviceRecognition', () => {
  const supports = ExpoSpeechRecognitionModule.supportsOnDeviceRecognition as jest.Mock;

  it("always asks on iOS, even when the phone's default language has no on-device model", () => {
    supports.mockReturnValue(false);
    expect(wantsOnDeviceRecognition('ios')).toBe(true);
  });

  it('follows the device capability on Android', () => {
    supports.mockReturnValue(false);
    expect(wantsOnDeviceRecognition('android')).toBe(false);
    supports.mockReturnValue(true);
    expect(wantsOnDeviceRecognition('android')).toBe(true);
  });
});
