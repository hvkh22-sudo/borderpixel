/* PromptlyMedia JS facade over a mocked native module: jobs, progress listeners, cancel, remote keys. */
type Listener = (e: unknown) => void;

const mockNative = {
  isSimulator: false as boolean | undefined,
  listeners: new Map<string, Set<Listener>>(),
  removed: 0,
  addListener: jest.fn((name: string, fn: Listener) => {
    const set = mockNative.listeners.get(name) ?? new Set<Listener>();
    set.add(fn);
    mockNative.listeners.set(name, set);
    return {
      remove: () => {
        mockNative.removed++;
        set.delete(fn);
      },
    };
  }),
  emit(name: string, e: unknown) {
    for (const fn of mockNative.listeners.get(name) ?? []) fn(e);
  },
  cancel: jest.fn(),
  getVideoInfo: jest.fn(async () => ({ durationMs: 1000, width: 1080, height: 1920 })),
  burnInCaptions: jest.fn(),
  extractAudioToWav: jest.fn(async (_in: string, out: string) => ({ uri: out, sampleRate: 16000, durationMs: 10 })),
  muxAudio: jest.fn(),
  setRemoteKeysEnabled: jest.fn() as jest.Mock | undefined,
  bluetoothAudioConnected: jest.fn(() => true) as jest.Mock | undefined,
  supportsOnDeviceSpeech: jest.fn(() => true) as jest.Mock | undefined,
  requestRecordingAudioFocus: jest.fn(() => true) as jest.Mock | undefined,
  abandonRecordingAudioFocus: jest.fn(() => true) as jest.Mock | undefined,
};
const mockAvailable = { value: true };

jest.mock('expo', () => ({ requireOptionalNativeModule: () => (mockAvailable.value ? mockNative : null) }));
jest.mock('../files', () => ({
  exportsDir: () => ({ uri: 'file:///cache/exports/' }),
  isInsideRecordings: (p: string) => p.includes('/docs/recordings/'),
}));

function load(available = true): typeof import('../nativeMedia') {
  mockAvailable.value = available;
  let mod!: typeof import('../nativeMedia');
  jest.isolateModules(() => {
    mod = require('../nativeMedia');
  });
  return mod;
}

beforeEach(() => {
  mockNative.listeners.clear();
  mockNative.removed = 0;
  mockNative.isSimulator = false;
  mockNative.addListener.mockClear();
  mockNative.cancel.mockReset();
  mockNative.burnInCaptions.mockReset();
  mockNative.muxAudio.mockReset();
  mockNative.setRemoteKeysEnabled = jest.fn();
  mockNative.bluetoothAudioConnected = jest.fn(() => true);
  mockNative.supportsOnDeviceSpeech = jest.fn(() => true);
  mockNative.requestRecordingAudioFocus = jest.fn(() => true);
  mockNative.abandonRecordingAudioFocus = jest.fn(() => true);
});

describe('jobs', () => {
  it('reports only its own progress, removes the listener when done, and cancels by job id', async () => {
    const { PromptlyMedia } = load();
    let finish!: (v: string) => void;
    mockNative.burnInCaptions.mockImplementation(() => new Promise<string>((res) => (finish = res)));
    const progress = jest.fn();
    const job = PromptlyMedia.burnInCaptions('file:///docs/recordings/t.mp4', [], {} as never, progress);
    expect(mockNative.burnInCaptions).toHaveBeenCalledWith(job.id, 'file:///docs/recordings/t.mp4', expect.stringMatching(/^file:\/\/\/cache\/exports\/captioned_\d+\.mp4$/), [], {});
    mockNative.emit('onProgress', { jobId: job.id, progress: 0.5 });
    mockNative.emit('onProgress', { jobId: 'someone-else', progress: 0.9 });
    expect(progress).toHaveBeenCalledTimes(1);
    expect(progress).toHaveBeenCalledWith(0.5);

    job.cancel();
    expect(mockNative.cancel).toHaveBeenCalledWith(job.id);

    finish('file:///cache/exports/out.mp4');
    await expect(job.promise).resolves.toBe('file:///cache/exports/out.mp4');
    expect(mockNative.removed).toBe(1);
    expect(mockNative.listeners.get('onProgress')?.size).toBe(0);
  });

  it('removes the progress listener when the job fails too', async () => {
    const { PromptlyMedia } = load();
    mockNative.muxAudio.mockRejectedValue(new Error('mux failed'));
    const job = PromptlyMedia.muxAudio('file:///docs/recordings/t.mp4', [], 'file:///cache/scratch/t_av.mp4', jest.fn());
    await expect(job.promise).rejects.toThrow('mux failed');
    expect(mockNative.removed).toBe(1);
  });

  it('adds no listener without a progress callback and gives every job its own id', async () => {
    const { PromptlyMedia } = load();
    mockNative.muxAudio.mockResolvedValue('out');
    const a = PromptlyMedia.muxAudio('v', [], 'file:///cache/scratch/a.mp4');
    const b = PromptlyMedia.muxAudio('v', [], 'file:///cache/scratch/b.mp4');
    await Promise.all([a.promise, b.promise]);
    expect(a.id).not.toBe(b.id);
    expect(mockNative.addListener).not.toHaveBeenCalled();
  });

  it('extracts audio to a WAV in the exports folder', async () => {
    const { PromptlyMedia } = load();
    const r = await PromptlyMedia.extractAudioToWav('file:///docs/recordings/t.mp4', 16000);
    expect(r.uri).toMatch(/^file:\/\/\/cache\/exports\/audio_\d+\.wav$/);
    expect(mockNative.extractAudioToWav).toHaveBeenCalledWith('file:///docs/recordings/t.mp4', r.uri, 16000);
  });
});

describe('without the native module (Expo Go, old build)', () => {
  it('says it is unavailable and fails calls with a clear error instead of crashing', async () => {
    const { PromptlyMedia } = load(false);
    expect(PromptlyMedia.isAvailable()).toBe(false);
    expect(PromptlyMedia.isSimulator()).toBe(false);
    expect(PromptlyMedia.remoteKeysAvailable()).toBe(false);
    expect(PromptlyMedia.bluetoothAudioConnected()).toBeNull();
    expect(PromptlyMedia.supportsOnDeviceSpeech('en-US')).toBeNull();
    expect(PromptlyMedia.requestRecordingAudioFocus()).toBe(false);
    expect(() => PromptlyMedia.abandonRecordingAudioFocus()).not.toThrow();
    expect(() => PromptlyMedia.getVideoInfo('x')).toThrow(/not available in this build/);
    expect(() => PromptlyMedia.muxAudio('v', [], 'file:///cache/scratch/a.mp4')).toThrow(/not available/);
    const stop = PromptlyMedia.listenRemoteKeys(jest.fn());
    expect(() => stop()).not.toThrow();
  });
});

describe('capability checks', () => {
  it('reads the simulator flag and passes through the native answers', async () => {
    mockNative.isSimulator = true;
    const { PromptlyMedia } = load();
    expect(PromptlyMedia.isAvailable()).toBe(true);
    expect(PromptlyMedia.isSimulator()).toBe(true);
    expect(PromptlyMedia.bluetoothAudioConnected()).toBe(true);
    expect(PromptlyMedia.supportsOnDeviceSpeech('he-IL')).toBe(true);
    expect(mockNative.supportsOnDeviceSpeech).toHaveBeenCalledWith('he-IL');
    await expect(PromptlyMedia.getVideoInfo('file:///a.mp4')).resolves.toMatchObject({ width: 1080 });
  });

  it('turns a throwing native check into "cannot tell" (Bluetooth) or "no" (on-device speech)', () => {
    mockNative.bluetoothAudioConnected = jest.fn(() => {
      throw new Error('boom');
    });
    mockNative.supportsOnDeviceSpeech = jest.fn(() => {
      throw new Error('boom');
    });
    const { PromptlyMedia } = load();
    expect(PromptlyMedia.bluetoothAudioConnected()).toBeNull();
    expect(PromptlyMedia.supportsOnDeviceSpeech('en-US')).toBe(false);
  });

  it('treats an older native build without the functions as "cannot tell"', () => {
    mockNative.bluetoothAudioConnected = undefined;
    mockNative.supportsOnDeviceSpeech = undefined;
    mockNative.setRemoteKeysEnabled = undefined;
    const { PromptlyMedia } = load();
    expect(PromptlyMedia.bluetoothAudioConnected()).toBeNull();
    expect(PromptlyMedia.supportsOnDeviceSpeech('en-US')).toBeNull();
    expect(PromptlyMedia.remoteKeysAvailable()).toBe(false);
    PromptlyMedia.listenRemoteKeys(jest.fn())();
    expect(mockNative.addListener).not.toHaveBeenCalled();
  });
});

describe('remote keys', () => {
  it('forwards keys, and keeps the native switch on until the last listener goes', () => {
    const { PromptlyMedia } = load();
    expect(PromptlyMedia.remoteKeysAvailable()).toBe(true);
    const a = jest.fn();
    const b = jest.fn();
    const stopA = PromptlyMedia.listenRemoteKeys(a);
    const stopB = PromptlyMedia.listenRemoteKeys(b);
    expect(mockNative.setRemoteKeysEnabled).toHaveBeenCalledTimes(1);
    expect(mockNative.setRemoteKeysEnabled).toHaveBeenLastCalledWith(true);
    mockNative.emit('onRemoteKey', { key: 'next' });
    expect(a).toHaveBeenCalledWith({ key: 'next' });
    expect(b).toHaveBeenCalledWith({ key: 'next' });

    // An old screen's late cleanup, called twice, must not turn keys off for the newer screen.
    stopA();
    stopA();
    expect(mockNative.setRemoteKeysEnabled).toHaveBeenCalledTimes(1);
    mockNative.emit('onRemoteKey', { key: 'prev' });
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(2);

    stopB();
    expect(mockNative.setRemoteKeysEnabled).toHaveBeenLastCalledWith(false);
    expect(mockNative.setRemoteKeysEnabled).toHaveBeenCalledTimes(2);
  });

  it('keeps going when the native switch throws or rejects (remote control is best effort)', async () => {
    const { PromptlyMedia } = load();
    mockNative.setRemoteKeysEnabled = jest.fn(() => {
      throw new Error('sync failure');
    });
    const onKey = jest.fn();
    const stop = PromptlyMedia.listenRemoteKeys(onKey);
    mockNative.emit('onRemoteKey', { key: 'toggle' });
    expect(onKey).toHaveBeenCalledTimes(1);
    expect(() => stop()).not.toThrow();

    // Android returns a promise: a rejection must not surface as an unhandled rejection.
    mockNative.setRemoteKeysEnabled = jest.fn(() => Promise.reject(new Error('async failure')));
    const stop2 = PromptlyMedia.listenRemoteKeys(jest.fn());
    stop2();
    await new Promise((r) => setTimeout(r, 0));
    expect(mockNative.setRemoteKeysEnabled).toHaveBeenCalledTimes(2);
  });
});

describe('recording audio focus (Android)', () => {
  it('passes the native answer through and releases', () => {
    const { PromptlyMedia } = load();
    expect(PromptlyMedia.requestRecordingAudioFocus()).toBe(true);
    PromptlyMedia.abandonRecordingAudioFocus();
    expect(mockNative.requestRecordingAudioFocus).toHaveBeenCalledTimes(1);
    expect(mockNative.abandonRecordingAudioFocus).toHaveBeenCalledTimes(1);
  });

  it('reports "not held" when the build lacks the API (iOS, old build) or the call throws', () => {
    mockNative.requestRecordingAudioFocus = undefined;
    mockNative.abandonRecordingAudioFocus = undefined;
    let m = load().PromptlyMedia;
    expect(m.requestRecordingAudioFocus()).toBe(false);
    expect(() => m.abandonRecordingAudioFocus()).not.toThrow();
    mockNative.requestRecordingAudioFocus = jest.fn(() => {
      throw new Error('boom');
    });
    mockNative.abandonRecordingAudioFocus = jest.fn(() => {
      throw new Error('boom');
    });
    m = load().PromptlyMedia;
    expect(m.requestRecordingAudioFocus()).toBe(false);
    expect(() => m.abandonRecordingAudioFocus()).not.toThrow();
  });
});
