/* Session bookkeeping of ExpoSpeechEngine over a fake recognizer module. */
import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition';

import { ExpoSpeechEngine, persistOptions, speechPermissionDeniedKey, wantsOnDeviceRecognition } from '../speechEngine';

const mockListeners = new Map<string, Set<(e: unknown) => void>>();

jest.mock('expo-speech-recognition', () => ({
  ExpoSpeechRecognitionModule: {
    start: jest.fn(),
    stop: jest.fn(),
    supportsOnDeviceRecognition: jest.fn(() => false),
    getSupportedLocales: jest.fn(),
    isRecognitionAvailable: jest.fn(() => true),
    addListener: (name: string, cb: (e: unknown) => void) => {
      if (!mockListeners.has(name)) mockListeners.set(name, new Set());
      mockListeners.get(name)?.add(cb);
      return { remove: () => mockListeners.get(name)?.delete(cb) };
    },
  },
  AVAudioSessionCategory: {},
  AVAudioSessionCategoryOptions: { mixWithOthers: 'mixWithOthers', allowBluetooth: 'allowBluetooth', defaultToSpeaker: 'defaultToSpeaker' },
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

  describe.each([
    ['audio-capture', false, 3],
    ['audio-capture', true, 10],
    ['network', false, 3],
    ['network', true, 10],
  ])("'%s' (separate audio: %s)", (error, persistAudio, retries) => {
    const { Platform } = require('react-native') as typeof import('react-native');
    const takeOpts = persistAudio ? { ...opts, persistAudio, audioFilePrefix: 'file:///docs/recordings/take_1', recordingStartedAt: 0 } : opts;

    async function begin() {
      const engine = new ExpoSpeechEngine(() => {});
      const errors = jest.fn();
      engine.onEnd(() => {});
      engine.onError(errors);
      await engine.start(takeOpts);
      return errors;
    }

    it('is retried on iOS with the same caps and backoff, then reported as it is', async () => {
      jest.replaceProperty(Platform, 'OS', 'ios');
      const errors = await begin();
      for (let i = 1; i <= retries; i++) {
        emit('error', { error, message: 'm' });
        emit('end');
        const backoff = Math.min(2000, 300 * i);
        jest.advanceTimersByTime(backoff - 1);
        expect(start).toHaveBeenCalledTimes(i);
        jest.advanceTimersByTime(1);
        expect(start).toHaveBeenCalledTimes(1 + i);
      }
      expect(errors).not.toHaveBeenCalled();
      emit('error', { error, message: 'm' });
      expect(errors).toHaveBeenCalledWith(error, 'm');
      emit('end');
      jest.advanceTimersByTime(2000);
      expect(start).toHaveBeenCalledTimes(1 + retries);
    });

    it('is reported at once on Android', async () => {
      jest.replaceProperty(Platform, 'OS', 'android');
      const errors = await begin();
      emit('error', { error, message: 'm' });
      expect(errors).toHaveBeenCalledWith(error, 'm');
      emit('end');
      jest.advanceTimersByTime(2000);
      expect(start).toHaveBeenCalledTimes(1);
    });
  });

  // A headset mic would take over from the phone's mic once the session applies, mid-take.
  it('does not let a Bluetooth headset take the microphone (iOS audio session)', async () => {
    await new ExpoSpeechEngine().start(opts);
    expect((start.mock.calls[0]![0] as { iosCategory: { categoryOptions: string[] } }).iosCategory.categoryOptions).toEqual([
      'mixWithOthers',
      'defaultToSpeaker',
    ]);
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

  /*
   * Two Record screens stacked by a deep link each own an engine over the one native recognizer:
   * the idle one must not report the other one's errors (voice_follow_failed from a screen that
   * never started following).
   */
  it("an idle engine ignores another engine's recognizer errors", async () => {
    const idle = new ExpoSpeechEngine();
    const idleErrors = jest.fn();
    idle.onEnd(() => {});
    idle.onError(idleErrors);
    const active = new ExpoSpeechEngine();
    const activeErrors = jest.fn();
    active.onEnd(() => {});
    active.onError(activeErrors);
    await active.start(opts);
    emit('error', { error: 'language-not-supported', message: '' });
    expect(activeErrors).toHaveBeenCalledWith('language-not-supported', '');
    expect(idleErrors).not.toHaveBeenCalled();
    // An engine whose own session ended and was stopped is idle again too.
    emit('end');
    await active.stop();
    await idle.start(opts);
    emit('error', { error: 'service-not-allowed', message: '' });
    expect(idleErrors).toHaveBeenCalledWith('service-not-allowed', '');
    expect(activeErrors).toHaveBeenCalledTimes(1);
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
    expect(persistOptions('file:///docs/recordings/take_1', 0, 'android')).toEqual({ persist: true, outputDirectory: 'file:///docs/recordings', outputFileName: 'take_1_audio_0.wav' });
    expect(persistOptions('file:///docs/recordings/take_1', 2, 'android').outputFileName).toBe('take_1_audio_2.wav');
    // No take: the recognizer's own default (cache) location.
    expect(persistOptions(undefined, 0, 'android')).toEqual({ persist: true });
    expect(persistOptions('take_1', 0, 'android')).toEqual({ persist: true });
  });

  /*
   * iOS writes the WAV in the input format of the first audio engine unless a file format is given,
   * and keeps writing raw buffers into it after an audio route change rebuilds the engine at another
   * rate (AirPods/HFP 16 or 24 kHz vs ~48 kHz built-in), so the rest of the take played at the wrong
   * speed. A fixed output format makes the library convert every engine's buffers to it.
   */
  it('fixes the file format on iOS so a route change cannot change the rate mid-file', () => {
    expect(persistOptions('file:///docs/recordings/take_1', 0, 'ios')).toEqual({
      persist: true,
      outputDirectory: 'file:///docs/recordings',
      outputFileName: 'take_1_audio_0.wav',
      outputSampleRate: 16000,
      outputEncoding: 'pcmFormatInt16',
    });
    // The cache-location fallback is a take's audio too.
    expect(persistOptions(undefined, 0, 'ios')).toEqual({ persist: true, outputSampleRate: 16000, outputEncoding: 'pcmFormatInt16' });
    expect(persistOptions('take_1', 0, 'ios')).toEqual({ persist: true, outputSampleRate: 16000, outputEncoding: 'pcmFormatInt16' });
  });

  it("leaves Android's options alone (its recorder is fixed at 16 kHz and ignores these fields)", () => {
    for (const prefix of ['file:///docs/recordings/take_1', undefined]) {
      const o = persistOptions(prefix, 0, 'android');
      expect(o).not.toHaveProperty('outputSampleRate');
      expect(o).not.toHaveProperty('outputEncoding');
    }
  });

  it('passes the platform options to the recognizer for a take with separate audio', async () => {
    const engine = new ExpoSpeechEngine();
    await engine.start({ ...opts, persistAudio: true, audioFilePrefix: 'file:///docs/recordings/take_3' });
    const rec = (start.mock.calls.at(-1)![0] as { recordingOptions: Record<string, unknown> }).recordingOptions;
    expect(rec).toEqual(persistOptions('file:///docs/recordings/take_3', 0));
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
  const { Platform } = require('react-native') as typeof import('react-native');
  const supports = ExpoSpeechRecognitionModule.supportsOnDeviceRecognition as jest.Mock;
  const locales = ExpoSpeechRecognitionModule.getSupportedLocales as jest.Mock;
  const installed = (installedLocales: unknown) => locales.mockResolvedValue({ locales: [], installedLocales });
  /** Android API level the module sees (Platform.Version is a number on Android). */
  const apiLevel = (version: number) => jest.spyOn(Platform, 'Version', 'get').mockReturnValue(version);
  beforeEach(() => {
    locales.mockReset();
    apiLevel(34);
  });
  afterEach(() => jest.restoreAllMocks());

  it("always asks on iOS, even when the phone's default language has no on-device model", async () => {
    supports.mockReturnValue(false);
    expect(await wantsOnDeviceRecognition('en-US', 'ios')).toBe(true);
    expect(locales).not.toHaveBeenCalled();
  });

  it('does not ask on Android when the phone has no on-device recognizer', async () => {
    supports.mockReturnValue(false);
    expect(await wantsOnDeviceRecognition('en-US', 'android')).toBe(false);
    expect(locales).not.toHaveBeenCalled();
  });

  /*
   * Android's on-device recognizer fails every session for a language without an installed offline
   * model (ERROR_LANGUAGE_UNAVAILABLE), so a Hebrew take on a phone with only English installed
   * never followed. It asks for on-device recognition only for an installed language.
   */
  it("asks on Android only when the take's language has an installed offline model", async () => {
    supports.mockReturnValue(true);
    installed(['en-US', 'de-DE']);
    expect(await wantsOnDeviceRecognition('fr-FR', 'android')).toBe(false);
    expect(await wantsOnDeviceRecognition('de-DE', 'android')).toBe(true);
    expect(locales).toHaveBeenCalledWith({});
  });

  it('compares the languages in canonical form (case, "_", "iw")', async () => {
    supports.mockReturnValue(true);
    installed(['iw_IL', 'PT-br']);
    expect(await wantsOnDeviceRecognition('he-IL', 'android')).toBe(true);
    expect(await wantsOnDeviceRecognition('pt_BR', 'android')).toBe(true);
  });

  it('asks the recognizer once per language', async () => {
    supports.mockReturnValue(true);
    installed(['es-ES']);
    await wantsOnDeviceRecognition('es-ES', 'android');
    await wantsOnDeviceRecognition('es-ES', 'android');
    await wantsOnDeviceRecognition('es-MX', 'android');
    expect(locales).toHaveBeenCalledTimes(2);
  });

  it('keeps asking for on-device recognition when the list cannot be read, and reads it again next time', async () => {
    supports.mockReturnValue(true);
    locales.mockRejectedValueOnce(new Error('error_5'));
    expect(await wantsOnDeviceRecognition('it-IT', 'android')).toBe(true);
    locales.mockResolvedValueOnce({ locales: [] });
    expect(await wantsOnDeviceRecognition('it-IT', 'android')).toBe(true);
    installed([]);
    expect(await wantsOnDeviceRecognition('it-IT', 'android')).toBe(false);
    expect(locales).toHaveBeenCalledTimes(3);
  });

  /*
   * Android 12 (API 31-32): expo-speech-recognition answers getSupportedLocales with an empty list
   * on every phone before Android 13, so that empty list cached "not installed" and Voice Follow
   * stopped requesting on-device processing for every language. Before Android 13 requesting it only
   * adds EXTRA_PREFER_OFFLINE (no forced on-device recognizer, so no ERROR_LANGUAGE_UNAVAILABLE).
   */
  it('keeps asking for on-device recognition before Android 13 without reading the list', async () => {
    supports.mockReturnValue(true);
    installed([]);
    for (const version of [31, 32]) {
      apiLevel(version);
      expect(await wantsOnDeviceRecognition('en-US', 'android')).toBe(true);
      expect(await wantsOnDeviceRecognition('he-IL', 'android')).toBe(true);
    }
    expect(locales).not.toHaveBeenCalled();
  });

  it('does not ask before Android 13 when the phone has no on-device recognizer', async () => {
    supports.mockReturnValue(false);
    apiLevel(31);
    expect(await wantsOnDeviceRecognition('en-US', 'android')).toBe(false);
    expect(locales).not.toHaveBeenCalled();
  });

  /*
   * A recognizer that never answers held every Voice Follow take for 1.5 s (with Android's separate
   * audio each saved take began with that silence) and each query left a SpeechRecognizer behind.
   * After one timeout the list counts as unreadable for the app session: on-device is asked for at
   * once, with no second native call. Fresh module state, since the flag lasts the session.
   */
  it('does not hold up the take when the recognizer never answers, nor any later take', async () => {
    let wants!: typeof wantsOnDeviceRecognition;
    let mod!: typeof ExpoSpeechRecognitionModule;
    jest.isolateModules(() => {
      wants = (require('../speechEngine') as typeof import('../speechEngine')).wantsOnDeviceRecognition;
      mod = (require('expo-speech-recognition') as typeof import('expo-speech-recognition')).ExpoSpeechRecognitionModule;
      jest.spyOn((require('react-native') as typeof import('react-native')).Platform, 'Version', 'get').mockReturnValue(34);
    });
    const fresh = mod.getSupportedLocales as jest.Mock;
    (mod.supportsOnDeviceRecognition as jest.Mock).mockReturnValue(true);
    fresh.mockReturnValueOnce(new Promise(() => {}));
    const got = wants('nl-NL', 'android');
    await jest.advanceTimersByTimeAsync(1500);
    expect(await got).toBe(true);
    fresh.mockResolvedValue({ locales: [], installedLocales: [] });
    let second: boolean | undefined;
    void wants('sv-SE', 'android').then((v) => (second = v));
    await Promise.resolve();
    await Promise.resolve();
    expect(second).toBe(true);
    expect(await wants('nl-NL', 'android')).toBe(true);
    expect(fresh).toHaveBeenCalledTimes(1);
  });

  /*
   * The session's "list unreadable" flag was checked before the per-language answer, so a language
   * already read as not installed was forced on-device after a later timeout for another language,
   * and on Android 13+ every take in it failed (ERROR_LANGUAGE_UNAVAILABLE) until restart.
   */
  it('keeps a language read as not installed off on-device after a later timeout', async () => {
    let wants!: typeof wantsOnDeviceRecognition;
    let mod!: typeof ExpoSpeechRecognitionModule;
    jest.isolateModules(() => {
      wants = (require('../speechEngine') as typeof import('../speechEngine')).wantsOnDeviceRecognition;
      mod = (require('expo-speech-recognition') as typeof import('expo-speech-recognition')).ExpoSpeechRecognitionModule;
      jest.spyOn((require('react-native') as typeof import('react-native')).Platform, 'Version', 'get').mockReturnValue(34);
    });
    const fresh = mod.getSupportedLocales as jest.Mock;
    (mod.supportsOnDeviceRecognition as jest.Mock).mockReturnValue(true);
    fresh.mockResolvedValueOnce({ locales: [], installedLocales: ['en-US'] });
    expect(await wants('es-ES', 'android')).toBe(false);
    fresh.mockReturnValueOnce(new Promise(() => {}));
    const timedOut = wants('fr-FR', 'android');
    await jest.advanceTimersByTimeAsync(1500);
    expect(await timedOut).toBe(true);
    expect(fresh).toHaveBeenCalledTimes(2);
    expect(await wants('es-ES', 'android')).toBe(false);
    expect(await wants('fr-FR', 'android')).toBe(true);
    expect(fresh).toHaveBeenCalledTimes(2);
  });
});

/* B97: the answer to the speech-recognition prompt is a funnel event; no prompt, no event. */
describe('ensureSpeechPermission funnel event', () => {
  const { ensureSpeechPermission } = require('../speechEngine') as typeof import('../speechEngine');
  const { setAnalyticsSink } = require('../analytics') as typeof import('../analytics');
  const mod = ExpoSpeechRecognitionModule as unknown as Record<string, jest.Mock>;
  let events: { name: string }[] = [];
  const results = () => events.filter((e) => e.name === 'permission_result').map(({ t: _t, ...rest }: { t?: number; name: string }) => rest);
  beforeEach(() => {
    events = [];
    setAnalyticsSink((e) => events.push(e));
  });

  it.each([true, false])('reports the prompt answer (granted: %s) once', async (granted) => {
    mod.getPermissionsAsync = jest.fn(async () => ({ granted: false, canAskAgain: true }));
    mod.requestPermissionsAsync = jest.fn(async () => ({ granted }));
    await expect(ensureSpeechPermission()).resolves.toBe(granted);
    expect(results()).toEqual([{ name: 'permission_result', permission: 'speech', granted }]);
  });

  it('reports nothing and does not ask when access is already granted', async () => {
    mod.requestPermissionsAsync = jest.fn();
    mod.getPermissionsAsync = jest.fn(async () => ({ granted: true, canAskAgain: true }));
    await expect(ensureSpeechPermission()).resolves.toBe(true);
    expect(mod.requestPermissionsAsync).not.toHaveBeenCalled();
    expect(results()).toEqual([]);
  });

  /*
   * Android caches "blocked" and only a request refreshes it: getPermissionsAsync keeps saying
   * canAskAgain: false after the user picks "Ask every time" in Settings, or after an auto-reset.
   * So a refused permission is always requested; a truly blocked one answers denied without UI.
   */
  it('still asks when the cached state says it cannot ask again, and is granted after a stale block', async () => {
    mod.getPermissionsAsync = jest.fn(async () => ({ granted: false, canAskAgain: false }));
    mod.requestPermissionsAsync = jest.fn(async () => ({ granted: true, canAskAgain: true }));
    await expect(ensureSpeechPermission()).resolves.toBe(true);
    expect(mod.requestPermissionsAsync).toHaveBeenCalledTimes(1);
    // The answer differs from the cached block, so a prompt was shown: it is reported.
    expect(results()).toEqual([{ name: 'permission_result', permission: 'speech', granted: true }]);
  });

  it('reports a prompt answered with a refusal after a stale block (the cache said it could not ask)', async () => {
    mod.getPermissionsAsync = jest.fn(async () => ({ granted: false, canAskAgain: false }));
    mod.requestPermissionsAsync = jest.fn(async () => ({ granted: false, canAskAgain: true }));
    await expect(ensureSpeechPermission()).resolves.toBe(false);
    expect(results()).toEqual([{ name: 'permission_result', permission: 'speech', granted: false }]);
  });

  it('reports nothing when a truly blocked permission answers denied without a prompt', async () => {
    mod.getPermissionsAsync = jest.fn(async () => ({ granted: false, canAskAgain: false }));
    mod.requestPermissionsAsync = jest.fn(async () => ({ granted: false, canAskAgain: false }));
    await expect(ensureSpeechPermission()).resolves.toBe(false);
    expect(mod.requestPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(results()).toEqual([]);
  });

  /*
   * iOS: the combined state is denied when either part is, so with the microphone denied it says
   * canAskAgain: false even while Speech Recognition was never asked. The request then shows the
   * Speech Recognition dialog (and still answers denied, as the microphone stays off).
   */
  describe('iOS, microphone denied', () => {
    const { Platform } = require('react-native') as typeof import('react-native');
    const saved = { ...mod };
    beforeEach(() => {
      jest.replaceProperty(Platform, 'OS', 'ios');
      mod.getPermissionsAsync = jest.fn(async () => ({ granted: false, canAskAgain: false, status: 'denied' }));
      mod.requestPermissionsAsync = jest.fn(async () => ({ granted: false, canAskAgain: false, status: 'denied' }));
    });
    afterEach(() => {
      jest.restoreAllMocks();
      // Put the module's functions back as they were (assigned here, not spied).
      for (const k of ['getPermissionsAsync', 'requestPermissionsAsync', 'getSpeechRecognizerPermissionsAsync'] as const) {
        if (k in saved) mod[k] = saved[k]!;
        else delete mod[k];
      }
    });

    it('reports the Speech Recognition prompt it showed (speech was undetermined)', async () => {
      mod.getSpeechRecognizerPermissionsAsync = jest.fn(async () => ({ granted: false, canAskAgain: true, status: 'undetermined' }));
      await expect(ensureSpeechPermission()).resolves.toBe(false);
      expect(results()).toEqual([{ name: 'permission_result', permission: 'speech', granted: false }]);
    });

    it('reports nothing when Speech Recognition was already answered (no dialog)', async () => {
      mod.getSpeechRecognizerPermissionsAsync = jest.fn(async () => ({ granted: true, canAskAgain: false, status: 'granted' }));
      await expect(ensureSpeechPermission()).resolves.toBe(false);
      expect(results()).toEqual([]);
    });
  });
});

describe('speechPermissionDeniedKey', () => {
  // Android's speech permission is RECORD_AUDIO alone: the copy must not name a speech recognition setting.
  it('names only the microphone on Android, and both permissions elsewhere', () => {
    expect(speechPermissionDeniedKey('voiceFollow', 'android')).toBe('record.voicePermissionAndroid');
    expect(speechPermissionDeniedKey('voiceFollow', 'ios')).toBe('record.voicePermission');
    expect(speechPermissionDeniedKey('captions', 'android')).toBe('captions.errors.permission_denied_android');
    expect(speechPermissionDeniedKey('captions', 'ios')).toBe('captions.errors.permission_denied');
  });
});
