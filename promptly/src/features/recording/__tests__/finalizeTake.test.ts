/* finalizeTake file-safety paths over an in-memory file system. */
import { AppState, type AppStateStatus, Platform } from 'react-native';

import { APP_ACTIVE_WAIT_MS, canRestoreAudio, finalizeTake, muxTimeoutMs, pendingRestore, restoreTakeAudio, type FinalizeInput } from '../finalizeTake';


const mockFs = new Map<string, number>(); // uri -> size in bytes
const mockTexts = new Map<string, string>(); // uri -> written text
const mockFail = { copy: false, move: false, write: false };
const mockRecordings: { id: string; fileName: string; status: string; audioMissing?: boolean }[] = [];
const mockRepoFail = { add: false, replace: false };
/** A row that orphan recovery registers between finalizeTake's lookup and its insert. */
const mockAddRace: { row: { id: string; fileName: string; status: string } | null } = { row: null };
const mockMux = jest.fn<Promise<string>, [string, { uri: string; offsetMs: number }[], string]>();
const mockMuxAvailable = { value: true };
/** What the native module says about a finished file. */
const mockVideoInfo = jest.fn<Promise<{ hasAudio: boolean }>, [string]>();
const mockLog = jest.fn();
const mockCancel = jest.fn();
/** AppState as finalizeTake sees it: the current state and the 'change' listeners it registered. */
const appState: { current: AppStateStatus; listeners: Set<(s: AppStateStatus) => void> } = { current: 'active', listeners: new Set() };
const setAppState = (s: AppStateStatus) => {
  appState.current = s;
  for (const l of [...appState.listeners]) l(s);
};

jest.mock('expo-crypto', () => ({ randomUUID: () => 'uuid1' }));
jest.mock('expo-file-system', () => {
  const join = (base: string, name: string) => `${base.replace(/\/$/, '')}/${name}`;
  class Directory {
    uri: string;
    constructor(parent: { uri: string } | string, name?: string) {
      const base = typeof parent === 'string' ? parent : parent.uri;
      this.uri = `${name ? join(base, name) : base.replace(/\/$/, '')}/`;
    }
    exists = true;
    create() {}
    list() {
      return [];
    }
  }
  class File {
    uri: string;
    constructor(parent: { uri: string } | string, name?: string) {
      const base = typeof parent === 'string' ? parent : parent.uri;
      this.uri = name ? join(base, name) : base;
    }
    get exists() {
      return mockFs.has(this.uri);
    }
    get name() {
      return this.uri.split('/').pop();
    }
    info() {
      return { size: mockFs.get(this.uri) };
    }
    async copy(dest: File) {
      if (mockFail.copy) throw new Error('copy failed');
      mockFs.set(dest.uri, mockFs.get(this.uri) ?? 0);
    }
    async move(dest: File) {
      if (mockFail.move) throw new Error('move failed');
      // Like iOS FileManager.moveItem: an existing destination is an error.
      if (mockFs.has(dest.uri)) throw new Error('destination exists');
      mockFs.set(dest.uri, mockFs.get(this.uri) ?? 0);
      mockFs.delete(this.uri);
      this.uri = dest.uri;
    }
    delete() {
      mockFs.delete(this.uri);
    }
    create() {
      mockFs.set(this.uri, 0);
    }
    textSync() {
      return mockTexts.get(this.uri) ?? '';
    }
    // expo-file-system 58's write() is async: unawaited, its failure escapes the caller's try/catch.
    write(): Promise<void> {
      return Promise.reject(new Error('use writeSync (or await write) so failures are caught'));
    }
    writeSync(text: string) {
      if (mockFail.write) throw new Error('disk full');
      mockTexts.set(this.uri, text);
      mockFs.set(this.uri, text.length);
    }
  }
  return {
    File,
    Directory,
    Paths: { document: new Directory('file:///docs'), cache: new Directory('file:///cache'), availableDiskSpace: 1e10 },
  };
});
jest.mock('../../../services/db', () => ({
  getRepositories: async () => ({
    recordings: {
      list: async () => mockRecordings,
      getByFileName: async (f: string) => mockRecordings.find((r) => r.fileName === f) ?? null,
      add: async (r: { id: string; fileName: string; status: string; audioMissing?: boolean }) => {
        if (mockRepoFail.add) throw new Error('db');
        if (mockAddRace.row) mockRecordings.push(mockAddRace.row);
        mockAddRace.row = null;
        // Like the repository: file_name is UNIQUE, an already registered file resolves to its take.
        const existing = mockRecordings.find((x) => x.fileName === r.fileName);
        if (existing) return existing;
        mockRecordings.push(r);
        return r;
      },
      replaceWithMerged: async (id: string, fileName: string) => {
        if (mockRepoFail.replace) throw new Error('db');
        const r = mockRecordings.find((x) => x.id === id);
        if (r) Object.assign(r, { fileName, audioMissing: false });
        return !!r;
      },
    },
  }),
}));
jest.mock('../../../services/diagnosticsLog', () => ({ logDiagnostic: (...a: unknown[]) => mockLog(...a) }));
jest.mock('../../../services/nativeMedia', () => ({
  PromptlyMedia: {
    isAvailable: () => mockMuxAvailable.value,
    getVideoInfo: (uri: string) => mockVideoInfo(uri),
    muxAudio: (v: string, s: { uri: string; offsetMs: number }[], o: string) => ({ promise: mockMux(v, s, o), cancel: mockCancel }),
  },
}));


const REC = 'file:///docs/recordings';
const base: FinalizeInput = {
  filePath: '/docs/recordings/take_1.mp4',
  scriptId: 's1',
  durationMs: 5000,
  recordingStartedAt: 1_000,
  separateAudio: [],
};
const wav = { uri: '/cache/speech/a0.wav', startedAt: 1_200 };

beforeEach(() => {
  mockFs.clear();
  mockTexts.clear();
  mockRecordings.length = 0;
  mockFail.copy = false;
  mockFail.move = false;
  mockFail.write = false;
  mockRepoFail.add = false;
  mockRepoFail.replace = false;
  mockAddRace.row = null;
  mockMuxAvailable.value = true;
  mockMux.mockReset();
  mockVideoInfo.mockReset().mockResolvedValue({ hasAudio: true });
  mockLog.mockReset();
  appState.current = 'active';
  appState.listeners.clear();
  Object.defineProperty(AppState, 'currentState', { configurable: true, get: () => appState.current });
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    const l = listener as (s: AppStateStatus) => void;
    appState.listeners.add(l);
    return { remove: () => appState.listeners.delete(l) } as ReturnType<typeof AppState.addEventListener>;
  });
});

afterEach(() => jest.restoreAllMocks());

describe('finalizeTake', () => {
  it('registers a take recorded straight into the recordings directory in place', async () => {
    mockFs.set(`${REC}/take_1.mp4`, 100);
    const r = await finalizeTake(base);
    expect(r).toEqual({ recordingId: 'uuid1', audioMergeFailed: false });
    expect(mockRecordings).toEqual([expect.objectContaining({ fileName: 'take_1.mp4', status: 'ready' })]);
    expect(mockFs.has(`${REC}/take_1.mp4`)).toBe(true);
  });

  it('copies a file from elsewhere in, then removes the temp copy', async () => {
    mockFs.set('file:///tmp/vc.mov', 100);
    await finalizeTake({ ...base, filePath: '/tmp/vc.mov' });
    expect(mockFs.has(`${REC}/uuid1.mov`)).toBe(true);
    expect(mockFs.has('file:///tmp/vc.mov')).toBe(false);
  });

  it('never deletes the source when copying fails', async () => {
    mockFs.set('file:///tmp/vc.mov', 100);
    mockFail.copy = true;
    await expect(finalizeTake({ ...base, filePath: '/tmp/vc.mov' })).rejects.toThrow();
    expect(mockFs.has('file:///tmp/vc.mov')).toBe(true);
    expect(mockRecordings).toHaveLength(0);
  });

  it('throws (and registers nothing) when the recorder file is missing', async () => {
    await expect(finalizeTake(base)).rejects.toThrow();
    expect(mockRecordings).toHaveLength(0);
  });

  it('keeps the file on disk when the database write fails', async () => {
    mockFs.set(`${REC}/take_1.mp4`, 100);
    mockRepoFail.add = true;
    await expect(finalizeTake(base)).rejects.toThrow();
    expect(mockFs.has(`${REC}/take_1.mp4`)).toBe(true);
  });

  it('registers a salvaged file as recovered, and never twice', async () => {
    mockFs.set(`${REC}/take_1.mp4`, 100);
    mockRecordings.push({ id: 'old', fileName: 'take_1.mp4', status: 'recovered' });
    const r = await finalizeTake({ ...base, status: 'recovered' });
    expect(r.recordingId).toBe('old');
    expect(mockRecordings).toHaveLength(1);
  });

  it('opens the take that won a last-instant race with orphan recovery instead of a missing id', async () => {
    mockFs.set(`${REC}/take_1.mp4`, 100);
    mockAddRace.row = { id: 'recovered-row', fileName: 'take_1.mp4', status: 'recovered' };
    const r = await finalizeTake(base);
    expect(r.recordingId).toBe('recovered-row');
    expect(mockRecordings).toHaveLength(1);
  });

  // iOS: the camera records the sound while Voice Follow shares the microphone. If the file comes out
  // without a sound track, the take says so instead of looking like a normal one.
  describe('a take that should have the camera sound (iOS)', () => {
    beforeEach(() => {
      jest.replaceProperty(Platform, 'OS', 'ios');
      mockFs.set(`${REC}/take_1.mov`, 100);
    });
    const take = { ...base, filePath: '/docs/recordings/take_1.mov' };

    it('is marked as having no sound when the file has no sound track', async () => {
      mockVideoInfo.mockResolvedValue({ hasAudio: false });
      await finalizeTake(take);
      expect(mockVideoInfo).toHaveBeenCalledWith(`${REC}/take_1.mov`);
      expect(mockRecordings[0]).toMatchObject({ fileName: 'take_1.mov', status: 'ready', audioMissing: true });
      expect(mockLog).toHaveBeenCalledWith('recording', 'no_sound_track');
    });

    it('is saved as usual when the file has sound, or cannot be checked', async () => {
      await finalizeTake(take);
      expect(mockRecordings[0]?.audioMissing).toBe(false);
      mockRecordings.length = 0;
      mockVideoInfo.mockRejectedValue(new Error('unreadable'));
      await finalizeTake(take);
      expect(mockRecordings[0]?.audioMissing).toBe(false);
    });

    it('is saved without the check when it hangs', async () => {
      jest.useFakeTimers();
      try {
        mockVideoInfo.mockReturnValue(new Promise(() => {}));
        const saving = finalizeTake(take);
        await jest.advanceTimersByTimeAsync(3_000);
        await saving;
        expect(mockRecordings[0]?.audioMissing).toBe(false);
      } finally {
        jest.useRealTimers();
      }
    });

    it('is not checked on Android, where the camera records the sound as before', async () => {
      jest.replaceProperty(Platform, 'OS', 'android');
      mockFs.set(`${REC}/take_1.mp4`, 100);
      await finalizeTake(base);
      expect(mockVideoInfo).not.toHaveBeenCalled();
      expect(mockRecordings[0]?.audioMissing).toBe(false);
    });
  });

  describe('Android separate audio', () => {
    beforeEach(() => {
      jest.replaceProperty(Platform, 'OS', 'android');
      mockFs.set(`${REC}/take_1.mp4`, 100);
      mockFs.set('file:///cache/speech/a0.wav', 50);
    });

    it('muxes via scratch, moves into place, then cleans the raw video and WAVs', async () => {
      mockMux.mockImplementation(async (_v, segs, out) => {
        // Nothing half-written may appear in the recordings directory during the mux.
        expect(out.startsWith('file:///cache/')).toBe(true);
        expect(segs).toEqual([{ uri: 'file:///cache/speech/a0.wav', offsetMs: 200 }]);
        mockFs.set(out, 150);
        return out;
      });
      const r = await finalizeTake({ ...base, separateAudio: [wav], expectSeparateAudio: true });
      expect(r.audioMergeFailed).toBe(false);
      expect(mockRecordings[0]?.fileName).toBe('take_1_av.mp4');
      expect(mockFs.has(`${REC}/take_1_av.mp4`)).toBe(true);
      expect(mockFs.has(`${REC}/take_1.mp4`)).toBe(false);
      expect(mockFs.has('file:///cache/speech/a0.wav')).toBe(false);
    });

    it('leaves audio the recognizer already wrote next to the video where it is when the mux fails', async () => {
      mockMux.mockRejectedValue(new Error('mux'));
      const kept = { uri: `${REC}/take_1_audio_0.wav`, startedAt: 1_200 };
      mockFs.set(kept.uri, 50);
      const r = await finalizeTake({ ...base, separateAudio: [kept], expectSeparateAudio: true });
      expect(r.audioMergeFailed).toBe(true);
      expect(mockFs.get(kept.uri)).toBe(50);
      expect(mockRecordings[0]?.audioMissing).toBe(true);
    });

    it('on mux failure keeps the video and preserves the audio next to it', async () => {
      mockMux.mockRejectedValue(new Error('mux'));
      const r = await finalizeTake({ ...base, separateAudio: [wav], expectSeparateAudio: true });
      expect(r.audioMergeFailed).toBe(true);
      expect(mockRecordings[0]?.fileName).toBe('take_1.mp4');
      expect(mockFs.has(`${REC}/take_1.mp4`)).toBe(true);
      expect(mockFs.get(`${REC}/take_1_audio_0.wav`)).toBe(50);
      // Stored on the row, so the take still says "no sound" when reopened from the library.
      expect(mockRecordings[0]?.audioMissing).toBe(true);
    });

    it('never waits for the foreground or retries on Android (the merge is not interrupted there)', async () => {
      setAppState('background');
      mockMux.mockRejectedValue(Object.assign(new Error('Interrupted'), { code: 'ERR_INTERRUPTED' }));
      const r = await finalizeTake({ ...base, separateAudio: [wav], expectSeparateAudio: true });
      expect(mockMux).toHaveBeenCalledTimes(1);
      expect(r.audioMergeFailed).toBe(true);
      expect(mockFs.get(`${REC}/take_1_audio_0.wav`)).toBe(50);
      expect(appState.listeners.size).toBe(0);
    });

    it('gives up on a mux that never settles: cancels it and keeps the video and the audio', async () => {
      jest.useFakeTimers();
      try {
        mockMux.mockReturnValue(new Promise<string>(() => {}));
        const pending = finalizeTake({ ...base, separateAudio: [wav], expectSeparateAudio: true });
        await jest.advanceTimersByTimeAsync(muxTimeoutMs(base.durationMs) + 1);
        const r = await pending;
        expect(mockCancel).toHaveBeenCalled();
        expect(r.audioMergeFailed).toBe(true);
        expect(mockFs.has(`${REC}/take_1.mp4`)).toBe(true);
        expect(mockFs.has(`${REC}/take_1_audio_0.wav`)).toBe(true);
      } finally {
        jest.useRealTimers();
      }
    });

    it('removes a late mux output left in scratch after a timeout', async () => {
      jest.useFakeTimers();
      try {
        mockMux.mockReturnValue(new Promise<string>(() => {}));
        // The native job finishes writing just as the limit passes: the cancel comes too late.
        mockCancel.mockImplementationOnce(() => mockFs.set('file:///cache/scratch/take_1_av.mp4', 150));
        const pending = finalizeTake({ ...base, separateAudio: [wav], expectSeparateAudio: true });
        await jest.advanceTimersByTimeAsync(muxTimeoutMs(base.durationMs) + 1);
        const r = await pending;
        expect(r.audioMergeFailed).toBe(true);
        expect(mockFs.has('file:///cache/scratch/take_1_av.mp4')).toBe(false);
        expect(mockFs.has(`${REC}/take_1_audio_0.wav`)).toBe(true);
      } finally {
        jest.useRealTimers();
      }
    });

    it('keeps the timing of the kept audio next to the video, for Restore sound', async () => {
      mockMux.mockRejectedValue(new Error('mux'));
      const kept = { uri: `${REC}/take_1_audio_0.wav`, startedAt: 1_350 };
      mockFs.set(kept.uri, 50);
      await finalizeTake({ ...base, separateAudio: [kept, wav], expectSeparateAudio: true });
      const timing = JSON.parse(mockTexts.get(`${REC}/take_1_audio.json`)!);
      expect(timing).toEqual({
        version: 1,
        recordingStartedAt: base.recordingStartedAt,
        segments: [
          { file: 'take_1_audio_0.wav', startedAt: 1_350 },
          { file: 'take_1_audio_1.wav', startedAt: 1_200 },
        ],
      });
    });

    // Bug hunt 2026-12-20: write() was not awaited, so a failure escaped and was never logged.
    it('logs a failed timing write instead of leaking the error', async () => {
      mockMux.mockRejectedValue(new Error('mux'));
      mockFail.write = true;
      const r = await finalizeTake({ ...base, separateAudio: [wav], expectSeparateAudio: true });
      expect(r.audioMergeFailed).toBe(true);
      expect(mockLog).toHaveBeenCalledWith('mux', 'timing_write_failed', expect.any(Error));
    });

    it('removes the timing file after a successful merge', async () => {
      mockFs.set(`${REC}/take_1_audio.json`, 10);
      mockMux.mockImplementation(async (_v, _s, out) => (mockFs.set(out, 150), out));
      await finalizeTake({ ...base, separateAudio: [wav], expectSeparateAudio: true });
      expect(mockFs.has(`${REC}/take_1_audio.json`)).toBe(false);
    });

    it('never overwrites audio the recognizer already kept when copying the rest after a failed merge', async () => {
      mockMux.mockRejectedValue(new Error('mux'));
      mockFs.set(`${REC}/take_1_audio_0.wav`, 77); // the recognizer's own file, not in separateAudio
      await finalizeTake({ ...base, separateAudio: [wav], expectSeparateAudio: true });
      expect(mockFs.get(`${REC}/take_1_audio_0.wav`)).toBe(77);
      expect(mockFs.has(`${REC}/take_1_audio_1.wav`)).toBe(true);
      expect(JSON.parse(mockTexts.get(`${REC}/take_1_audio.json`)!).segments).toEqual([{ file: 'take_1_audio_1.wav', startedAt: 1_200 }]);
    });

    describe('a last segment whose audioend came after Voice Follow stopped waiting', () => {
      const timingUri = `${REC}/take_1_audio.json`;
      const seg0 = { uri: `${REC}/take_1_audio_0.wav`, startedAt: 1_200 };
      const setTiming = (segments: { file: string; startedAt: number }[]) => {
        mockTexts.set(timingUri, JSON.stringify({ version: 1, recordingStartedAt: 1_000, segments }));
        mockFs.set(timingUri, 10);
      };
      beforeEach(() => {
        mockFs.set(seg0.uri, 50);
        // The recognizer's last file: started (listed in the timing file) but not collected; it may still be written.
        mockFs.set(`${REC}/take_1_audio_1.wav`, 30);
        setTiming([
          { file: 'take_1_audio_0.wav', startedAt: 1_200 },
          { file: 'take_1_audio_1.wav', startedAt: 3_000 },
        ]);
      });

      it('does not mux a partial list: keeps the video, every WAV and the timing, and offers Restore sound', async () => {
        mockMux.mockImplementation(async (_v, _s, out) => (mockFs.set(out, 150), out));
        const r = await finalizeTake({ ...base, separateAudio: [seg0], expectSeparateAudio: true });
        expect(mockMux).not.toHaveBeenCalled();
        // The take screen tells the user (saved without sound) and the row stays flagged.
        expect(r.audioMergeFailed).toBe(true);
        expect(mockRecordings[0]).toMatchObject({ fileName: 'take_1.mp4', audioMissing: true });
        for (const kept of ['take_1.mp4', 'take_1_audio_0.wav', 'take_1_audio_1.wav', 'take_1_audio.json']) expect(mockFs.has(`${REC}/${kept}`)).toBe(true);
        expect(mockFs.has(`${REC}/take_1_av.mp4`)).toBe(false);
        expect(JSON.parse(mockTexts.get(timingUri)!).segments).toEqual([
          { file: 'take_1_audio_0.wav', startedAt: 1_200 },
          { file: 'take_1_audio_1.wav', startedAt: 3_000 },
        ]);
        expect(mockLog).toHaveBeenCalledWith('mux', 'late_audio_segment');
        expect(canRestoreAudio('take_1.mp4')).toBe(true);
      });

      it('Restore sound later merges every segment from the timing file, the late one included', async () => {
        await finalizeTake({ ...base, separateAudio: [seg0], expectSeparateAudio: true });
        mockMux.mockImplementation(async (_v, segs, out) => {
          expect(segs).toEqual([
            { uri: `${REC}/take_1_audio_0.wav`, offsetMs: 200 },
            { uri: `${REC}/take_1_audio_1.wav`, offsetMs: 2_000 },
          ]);
          mockFs.set(out, 150);
          return out;
        });
        expect(await restoreTakeAudio({ id: 'uuid1', fileName: 'take_1.mp4', durationMs: 5000 })).toEqual({ fileName: 'take_1_av.mp4' });
      });

      it('on mux failure merges the collected segments into the timing file instead of overwriting it', async () => {
        // Both segments collected, but the timing file also lists a third, late one.
        setTiming([
          { file: 'take_1_audio_0.wav', startedAt: 1_200 },
          { file: 'take_1_audio_1.wav', startedAt: 3_000 },
          { file: 'take_1_audio_2.wav', startedAt: 4_000 },
        ]);
        mockMux.mockRejectedValue(new Error('mux'));
        mockMuxAvailable.value = false; // the merge cannot run at all: the failure branch writes the timing
        const r = await finalizeTake({ ...base, separateAudio: [seg0, { uri: `${REC}/take_1_audio_1.wav`, startedAt: 3_000 }], expectSeparateAudio: true });
        expect(r.audioMergeFailed).toBe(true);
        expect(JSON.parse(mockTexts.get(timingUri)!).segments).toEqual([
          { file: 'take_1_audio_0.wav', startedAt: 1_200 },
          { file: 'take_1_audio_1.wav', startedAt: 3_000 },
          { file: 'take_1_audio_2.wav', startedAt: 4_000 },
        ]);
      });

      it('on a real mux failure keeps a segment the timing file lists beyond the collected ones', async () => {
        // Collected list matches the timing file, so the mux runs; the recognizer then adds a late
        // segment to the timing file while it runs, and the mux fails.
        setTiming([{ file: 'take_1_audio_0.wav', startedAt: 1_200 }]);
        mockMux.mockImplementation(async () => {
          setTiming([
            { file: 'take_1_audio_0.wav', startedAt: 1_200 },
            { file: 'take_1_audio_1.wav', startedAt: 3_000 },
          ]);
          throw new Error('mux');
        });
        await finalizeTake({ ...base, separateAudio: [seg0], expectSeparateAudio: true });
        expect(JSON.parse(mockTexts.get(timingUri)!).segments).toEqual([
          { file: 'take_1_audio_0.wav', startedAt: 1_200 },
          { file: 'take_1_audio_1.wav', startedAt: 3_000 },
        ]);
        expect(mockFs.has(`${REC}/take_1_audio_1.wav`)).toBe(true);
      });

      it('muxes and cleans up as before when the timing file lists exactly the collected segments', async () => {
        mockFs.delete(`${REC}/take_1_audio_1.wav`);
        setTiming([{ file: 'take_1_audio_0.wav', startedAt: 1_200 }]);
        mockMux.mockImplementation(async (_v, segs, out) => {
          expect(segs).toEqual([{ uri: seg0.uri, offsetMs: 200 }]);
          mockFs.set(out, 150);
          return out;
        });
        const r = await finalizeTake({ ...base, separateAudio: [seg0], expectSeparateAudio: true });
        expect(r.audioMergeFailed).toBe(false);
        expect(mockRecordings[0]).toMatchObject({ fileName: 'take_1_av.mp4', audioMissing: false });
        for (const gone of ['take_1.mp4', 'take_1_audio_0.wav', 'take_1_audio.json']) expect(mockFs.has(`${REC}/${gone}`)).toBe(false);
        expect(mockLog).not.toHaveBeenCalled();
      });
    });

    it('treats an empty mux output or a failed move as a merge failure without losing anything', async () => {
      mockMux.mockImplementation(async (_v, _s, out) => {
        mockFs.set(out, 150);
        return out;
      });
      mockFail.move = true;
      const r = await finalizeTake({ ...base, separateAudio: [wav], expectSeparateAudio: true });
      expect(r.audioMergeFailed).toBe(true);
      expect(mockFs.has(`${REC}/take_1.mp4`)).toBe(true);
      expect(mockFs.has(`${REC}/take_1_audio_0.wav`)).toBe(true);
    });

    it('flags a video-only take when no audio was captured at all', async () => {
      const r = await finalizeTake({ ...base, separateAudio: [], expectSeparateAudio: true });
      expect(r.audioMergeFailed).toBe(true);
      expect(mockRecordings[0]?.fileName).toBe('take_1.mp4');
    });

    it('flags the merge as failed when the native module is missing', async () => {
      mockMuxAvailable.value = false;
      const r = await finalizeTake({ ...base, separateAudio: [wav], expectSeparateAudio: true });
      expect(r.audioMergeFailed).toBe(true);
      expect(mockFs.has(`${REC}/take_1_audio_0.wav`)).toBe(true);
    });
  });

  describe('iOS separate audio (iosVoiceFollowAudio = separate)', () => {
    const iosWav = { uri: 'file:///cache/speech/recording_A.wav', startedAt: 800 };
    beforeEach(() => {
      jest.replaceProperty(Platform, 'OS', 'ios');
      mockFs.set(`${REC}/take_1.mp4`, 100);
      mockFs.set(iosWav.uri, 50);
    });

    it('muxes the recognizer WAV (negative offset when audio started first) and cleans up', async () => {
      mockMux.mockImplementation(async (v, segs, out) => {
        expect(v).toBe(`${REC}/take_1.mp4`);
        expect(out).toBe('file:///cache/scratch/take_1_av.mp4');
        // Audio began 200 ms before the recorder reported start: native trims the WAV head.
        expect(segs).toEqual([{ uri: iosWav.uri, offsetMs: -200 }]);
        mockFs.set(out, 150);
        return out;
      });
      const r = await finalizeTake({ ...base, separateAudio: [iosWav], expectSeparateAudio: true });
      expect(r.audioMergeFailed).toBe(false);
      expect(mockRecordings[0]?.fileName).toBe('take_1_av.mp4');
      expect(mockFs.has(`${REC}/take_1.mp4`)).toBe(false);
      expect(mockFs.has(iosWav.uri)).toBe(false);
      expect(mockLog).not.toHaveBeenCalled();
    });

    it('on mux failure keeps the video-only take and the WAV, and logs a code', async () => {
      mockMux.mockRejectedValue(new Error('ExportFailed: /var/mobile/x.wav unreadable'));
      const r = await finalizeTake({ ...base, separateAudio: [iosWav], expectSeparateAudio: true });
      expect(r.audioMergeFailed).toBe(true);
      expect(mockRecordings[0]?.fileName).toBe('take_1.mp4');
      expect(mockFs.get(`${REC}/take_1_audio_0.wav`)).toBe(50);
      expect(mockLog).toHaveBeenCalledWith('mux', 'mux_failed_ios', expect.any(Error));
    });

    it('logs when a separate-audio take produced no audio segments', async () => {
      const r = await finalizeTake({ ...base, separateAudio: [], expectSeparateAudio: true });
      expect(r.audioMergeFailed).toBe(true);
      expect(mockMux).not.toHaveBeenCalled();
      expect(mockLog).toHaveBeenCalledWith('mux', 'no_audio_segments');
    });

    describe('a mux interrupted because the app went to the background', () => {
      // Home during a take ends it, so the AVAssetExportSession re-encode runs in the background and
      // iOS interrupts it (AVError -11847): the take used to open 'Saved without sound'.
      // expo-modules-core turns the Swift `Exception(name: "Interrupted")` into code 'ERR_INTERRUPTED'.
      const interrupted = () => Object.assign(new Error('Interrupted: export interrupted'), { code: 'ERR_INTERRUPTED' });
      const succeed = async (_v: string, _s: unknown, out: string) => (mockFs.set(out, 150), out);

      it('waits for the app to become active and retries the merge once', async () => {
        setAppState('background');
        mockMux.mockImplementationOnce(async () => {
          // A partial output from the interrupted export must not survive into the retry.
          mockFs.set('file:///cache/scratch/take_1_av.mp4', 7);
          throw interrupted();
        });
        mockMux.mockImplementationOnce(async (v, s, out) => {
          expect(mockFs.has(out)).toBe(false);
          return succeed(v, s, out);
        });
        const pending = finalizeTake({ ...base, separateAudio: [iosWav], expectSeparateAudio: true });
        await new Promise((r) => setTimeout(r, 0));
        // Still waiting: no retry while the app is in the background, and nothing deleted yet.
        expect(mockMux).toHaveBeenCalledTimes(1);
        expect(mockFs.has(`${REC}/take_1.mp4`)).toBe(true);
        expect(mockFs.has(iosWav.uri)).toBe(true);
        setAppState('active');
        const r = await pending;
        expect(mockMux).toHaveBeenCalledTimes(2);
        expect(r.audioMergeFailed).toBe(false);
        expect(mockRecordings[0]).toEqual(expect.objectContaining({ fileName: 'take_1_av.mp4', audioMissing: false }));
        expect(mockFs.has(`${REC}/take_1_av.mp4`)).toBe(true);
        expect(mockFs.has(`${REC}/take_1.mp4`)).toBe(false);
        expect(mockFs.has(iosWav.uri)).toBe(false);
        expect(appState.listeners.size).toBe(0);
      });

      it('retries an Interrupted failure reported after the app is already active again', async () => {
        mockMux.mockRejectedValueOnce(interrupted());
        mockMux.mockImplementationOnce(succeed);
        const r = await finalizeTake({ ...base, separateAudio: [iosWav], expectSeparateAudio: true });
        expect(mockMux).toHaveBeenCalledTimes(2);
        expect(r.audioMergeFailed).toBe(false);
        expect(mockRecordings[0]?.fileName).toBe('take_1_av.mp4');
      });

      it('also retries the bare "Interrupted" code once the app is active again', async () => {
        mockMux.mockRejectedValueOnce(Object.assign(new Error('Interrupted: export interrupted'), { code: 'Interrupted' }));
        mockMux.mockImplementationOnce(succeed);
        const r = await finalizeTake({ ...base, separateAudio: [iosWav], expectSeparateAudio: true });
        expect(mockMux).toHaveBeenCalledTimes(2);
        expect(r.audioMergeFailed).toBe(false);
        expect(mockRecordings[0]?.fileName).toBe('take_1_av.mp4');
      });

      it('retries only once: a second failure keeps the video and the WAV for Restore sound', async () => {
        setAppState('background');
        mockMux.mockRejectedValue(interrupted());
        const pending = finalizeTake({ ...base, separateAudio: [iosWav], expectSeparateAudio: true });
        await new Promise((r) => setTimeout(r, 0));
        setAppState('active');
        const r = await pending;
        expect(mockMux).toHaveBeenCalledTimes(2);
        expect(r.audioMergeFailed).toBe(true);
        expect(mockRecordings[0]?.fileName).toBe('take_1.mp4');
        expect(mockFs.get(`${REC}/take_1_audio_0.wav`)).toBe(50);
      });

      it('does not retry an ordinary failure while the app is active', async () => {
        mockMux.mockRejectedValue(Object.assign(new Error('ExportFailed: bad audio'), { code: 'ExportFailed' }));
        const r = await finalizeTake({ ...base, separateAudio: [iosWav], expectSeparateAudio: true });
        expect(mockMux).toHaveBeenCalledTimes(1);
        expect(r.audioMergeFailed).toBe(true);
        expect(mockRecordings[0]?.fileName).toBe('take_1.mp4');
        expect(mockFs.get(`${REC}/take_1_audio_0.wav`)).toBe(50);
      });

      it('gives up when the app does not come back in time: video and WAV kept, finalize not left stuck', async () => {
        jest.useFakeTimers();
        try {
          setAppState('background');
          mockMux.mockRejectedValueOnce(interrupted());
          mockMux.mockImplementationOnce(succeed);
          const pending = finalizeTake({ ...base, separateAudio: [iosWav], expectSeparateAudio: true });
          await jest.advanceTimersByTimeAsync(APP_ACTIVE_WAIT_MS + 1);
          const r = await pending;
          expect(mockMux).toHaveBeenCalledTimes(1);
          expect(r.audioMergeFailed).toBe(true);
          expect(mockRecordings[0]).toEqual(expect.objectContaining({ fileName: 'take_1.mp4', audioMissing: true }));
          expect(mockFs.has(`${REC}/take_1.mp4`)).toBe(true);
          expect(mockFs.get(`${REC}/take_1_audio_0.wav`)).toBe(50);
          expect(mockFs.has('file:///cache/scratch/take_1_av.mp4')).toBe(false);
          expect(appState.listeners.size).toBe(0);
        } finally {
          jest.useRealTimers();
        }
      });
    });

    it('shared strategy (camera audio): nothing to mux', async () => {
      const r = await finalizeTake(base);
      expect(r.audioMergeFailed).toBe(false);
      expect(mockMux).not.toHaveBeenCalled();
      expect(mockRecordings[0]?.fileName).toBe('take_1.mp4');
    });
  });
});

describe('Restore sound (merge kept audio later)', () => {
  const setTiming = (segments: { file: string; startedAt: number }[]) => {
    const uri = `${REC}/take_1_audio.json`;
    mockTexts.set(uri, JSON.stringify({ version: 1, recordingStartedAt: 1_000, segments }));
    mockFs.set(uri, 10);
  };
  const rec = { id: 'r1', fileName: 'take_1.mp4', durationMs: 5000 };

  beforeEach(() => {
    mockMuxAvailable.value = true;
    mockRecordings.length = 0;
    mockRecordings.push({ id: 'r1', fileName: 'take_1.mp4', status: 'ready', audioMissing: true });
    mockFs.set(`${REC}/take_1.mp4`, 100);
    mockFs.set(`${REC}/take_1_audio_0.wav`, 50);
  });

  it('merges the kept audio at its offsets, points the take at the merged file and cleans up', async () => {
    setTiming([{ file: 'take_1_audio_0.wav', startedAt: 1_250 }]);
    expect(canRestoreAudio('take_1.mp4')).toBe(true);
    mockMux.mockImplementation(async (_v, segs, out) => {
      expect(segs).toEqual([{ uri: `${REC}/take_1_audio_0.wav`, offsetMs: 250 }]);
      mockFs.set(out, 150);
      return out;
    });
    expect(await restoreTakeAudio(rec)).toEqual({ fileName: 'take_1_av.mp4' });
    expect(mockRecordings[0]).toMatchObject({ fileName: 'take_1_av.mp4', audioMissing: false });
    expect(mockFs.has(`${REC}/take_1_av.mp4`)).toBe(true);
    for (const gone of ['take_1.mp4', 'take_1_audio_0.wav', 'take_1_audio.json']) expect(mockFs.has(`${REC}/${gone}`)).toBe(false);
  });

  it('offers nothing without a timing file (old takes) and changes nothing', async () => {
    expect(canRestoreAudio('take_1.mp4')).toBe(false);
    expect(await restoreTakeAudio(rec)).toEqual({ error: 'no_audio' });
    expect(mockFs.has(`${REC}/take_1_audio_0.wav`)).toBe(true);
  });

  it('keeps everything as it was when the merge fails', async () => {
    setTiming([{ file: 'take_1_audio_0.wav', startedAt: 1_250 }]);
    mockMux.mockRejectedValue(new Error('mux'));
    expect(await restoreTakeAudio(rec)).toEqual({ error: 'failed' });
    expect(mockRecordings[0]).toMatchObject({ fileName: 'take_1.mp4', audioMissing: true });
    for (const kept of ['take_1.mp4', 'take_1_audio_0.wav', 'take_1_audio.json']) expect(mockFs.has(`${REC}/${kept}`)).toBe(true);
  });

  it('succeeds after an earlier attempt left a merged file behind without updating the take', async () => {
    setTiming([{ file: 'take_1_audio_0.wav', startedAt: 1_250 }]);
    mockFs.set(`${REC}/take_1_av.mp4`, 120); // interrupted before the database switched to it
    mockMux.mockImplementation(async (_v, _s, out) => {
      mockFs.set(out, 150);
      return out;
    });
    expect(await restoreTakeAudio(rec)).toEqual({ fileName: 'take_1_av.mp4' });
    expect(mockRecordings[0]).toMatchObject({ fileName: 'take_1_av.mp4', audioMissing: false });
    expect(mockFs.get(`${REC}/take_1_av.mp4`)).toBe(150);
  });

  it('removes the merged file when the take could not be switched to it, so a later delete leaves nothing behind', async () => {
    setTiming([{ file: 'take_1_audio_0.wav', startedAt: 1_250 }]);
    mockMux.mockImplementation(async (_v, _s, out) => (mockFs.set(out, 150), out));
    mockRepoFail.replace = true;
    expect(await restoreTakeAudio(rec)).toEqual({ error: 'failed' });
    expect(mockRecordings[0]).toMatchObject({ fileName: 'take_1.mp4', audioMissing: true });
    // Otherwise it would come back as a "recovered" take after the user deletes take_1.
    expect(mockFs.has(`${REC}/take_1_av.mp4`)).toBe(false);
    for (const kept of ['take_1.mp4', 'take_1_audio_0.wav', 'take_1_audio.json']) expect(mockFs.has(`${REC}/${kept}`)).toBe(true);
    expect(canRestoreAudio('take_1.mp4')).toBe(true);
  });

  it('removes the merged file when the take was deleted while it was merging', async () => {
    setTiming([{ file: 'take_1_audio_0.wav', startedAt: 1_250 }]);
    mockMux.mockImplementation(async (_v, _s, out) => {
      mockRecordings.splice(0, mockRecordings.length); // deleted from a reopened take screen meanwhile
      mockFs.set(out, 150);
      return out;
    });
    expect(await restoreTakeAudio(rec)).toEqual({ error: 'failed' });
    expect(mockFs.has(`${REC}/take_1_av.mp4`)).toBe(false);
  });

  it('hands a second restore of the same take (the screen reopened mid-merge) the running merge, not a failure', async () => {
    setTiming([{ file: 'take_1_audio_0.wav', startedAt: 1_250 }]);
    let finish: (u: string) => void = () => {};
    mockMux.mockImplementation((_v, _s, out) => new Promise<string>((res) => (finish = () => (mockFs.set(out, 150), res(out)))));
    expect(pendingRestore('r1')).toBeNull();
    const first = restoreTakeAudio(rec);
    // The reopened screen learns on mount that a merge is running for this take.
    expect(pendingRestore('r1')).toBe(first);
    expect(pendingRestore('other')).toBeNull();
    const second = restoreTakeAudio(rec);
    expect(second).toBe(first);
    finish('');
    expect(await second).toEqual({ fileName: 'take_1_av.mp4' });
    expect(await first).toEqual({ fileName: 'take_1_av.mp4' });
    expect(mockMux).toHaveBeenCalledTimes(1);
    expect(pendingRestore('r1')).toBeNull();
  });

  it('forgets a failed merge so the take can be restored again', async () => {
    setTiming([{ file: 'take_1_audio_0.wav', startedAt: 1_250 }]);
    mockMux.mockRejectedValueOnce(new Error('mux'));
    expect(await restoreTakeAudio(rec)).toEqual({ error: 'failed' });
    expect(pendingRestore('r1')).toBeNull();
    mockMux.mockImplementation(async (_v, _s, out) => (mockFs.set(out, 150), out));
    expect(await restoreTakeAudio(rec)).toEqual({ fileName: 'take_1_av.mp4' });
  });

  it('ignores timing entries that point outside the take (no path tricks)', async () => {
    setTiming([{ file: '../../etc/passwd.wav', startedAt: 1_100 }]);
    expect(canRestoreAudio('take_1.mp4')).toBe(false);
  });
});
