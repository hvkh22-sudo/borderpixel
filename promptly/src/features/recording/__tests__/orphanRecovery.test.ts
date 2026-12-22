import { isAnyRecordingActive, isRecordingActive, markRecordingActive, recoverOrphanRecordings, waitForOrphanRecovery, type OrphanFile, type OrphanRecoveryDeps } from '../orphanRecovery';

const NOW = 1_800_000_000_000;

function fakeDeps(files: string[], known: string[] = [], times: Record<string, number | null> = {}) {
  const registered: string[] = [...known];
  const deps: OrphanRecoveryDeps = {
    fileExists: (uri) => files.includes(uri.split('/').pop() ?? ''),
    fileTime: (uri) => times[uri.split('/').pop() ?? ''] ?? null,
    now: () => NOW,
    knownFileNames: async () => new Set(registered),
    findOrphans: (k) => files.filter((f) => !k.has(f)).map((name): OrphanFile => ({ name, uri: `file:///docs/recordings/${name}` })),
    videoInfo: async (uri) =>
      uri.includes('broken') ? Promise.reject(new Error('unreadable')) : { durationMs: 1234.4, width: 1080, height: 1920, hasAudio: !uri.includes('silent') },
    add: jest.fn(async (r) => {
      registered.push(r.fileName);
      return { id: `id_${r.fileName}`, status: r.status, scriptId: r.scriptId };
    }),
  };
  return { deps, registered };
}

describe('recoverOrphanRecordings', () => {
  it('registers unknown files as recovered, including unreadable ones', async () => {
    const { deps, registered } = fakeDeps(['a.mp4', 'broken.mov'], ['known.mp4']);
    expect(await recoverOrphanRecordings(deps)).toEqual(['id_a.mp4', 'id_broken.mov']);
    expect(registered).toEqual(['known.mp4', 'a.mp4', 'broken.mov']);
    expect(deps.add).toHaveBeenCalledWith(expect.objectContaining({ fileName: 'a.mp4', durationMs: 1234, status: 'recovered' }));
    expect(deps.add).toHaveBeenCalledWith(expect.objectContaining({ fileName: 'broken.mov', durationMs: 0, width: null }));
  });

  it('flags a recovered video-only take (Voice Follow killed before the audio merge) as missing audio', async () => {
    const { deps } = fakeDeps(['silent.mp4', 'a.mp4']);
    await recoverOrphanRecordings(deps);
    expect(deps.add).toHaveBeenCalledWith(expect.objectContaining({ fileName: 'silent.mp4', audioMissing: true }));
    expect(deps.add).toHaveBeenCalledWith(expect.objectContaining({ fileName: 'a.mp4', audioMissing: undefined }));
  });

  it('does not register a take that its own save registered while recovery was running', async () => {
    const { deps, registered } = fakeDeps(['late.mp4']);
    const info = deps.videoInfo;
    // The take's own finalize registers it while recovery reads the file's metadata.
    deps.videoInfo = async (uri) => {
      registered.push('late.mp4');
      return info(uri);
    };
    expect(await recoverOrphanRecordings(deps)).toEqual([]);
    expect(registered.filter((n) => n === 'late.mp4')).toHaveLength(1);
  });

  it('does not register a file that was deleted while its metadata was being read (Delete all)', async () => {
    const files = ['gone.mp4', 'kept.mp4'];
    const { deps, registered } = fakeDeps(files);
    const info = deps.videoInfo;
    // Delete all wipes the recordings directory (and every row) while recovery reads the first file.
    deps.videoInfo = async (uri) => {
      if (uri.endsWith('gone.mp4')) files.splice(files.indexOf('gone.mp4'), 1);
      return info(uri);
    };
    expect(await recoverOrphanRecordings(deps)).toEqual(['id_kept.mp4']);
    expect(registered).toEqual(['kept.mp4']);
    expect(deps.add).not.toHaveBeenCalledWith(expect.objectContaining({ fileName: 'gone.mp4' }));
  });

  it('still registers the file when its existence cannot be checked (the user decides)', async () => {
    const { deps } = fakeDeps(['a.mp4']);
    deps.fileExists = () => {
      throw new Error('EACCES');
    };
    expect(await recoverOrphanRecordings(deps)).toEqual(['id_a.mp4']);
  });

  it('lets a caller wait for the run in flight, and resolves at once when none is', async () => {
    await expect(waitForOrphanRecovery()).resolves.toBeUndefined();
    const { deps } = fakeDeps(['a.mp4']);
    let finish!: () => void;
    deps.videoInfo = () => new Promise((resolve) => (finish = () => resolve({ durationMs: 1, width: 1, height: 1 })));
    const run = recoverOrphanRecordings(deps);
    let waited = false;
    const wait = waitForOrphanRecovery().then(() => (waited = true));
    await new Promise((r) => setTimeout(r, 0));
    expect(waited).toBe(false);
    finish();
    await wait;
    expect(deps.add).toHaveBeenCalled();
    expect(await run).toEqual(['id_a.mp4']);
  });

  it('resolves the wait even when the run fails', async () => {
    const { deps } = fakeDeps(['a.mp4']);
    deps.knownFileNames = async () => {
      throw new Error('db closed');
    };
    const run = recoverOrphanRecordings(deps).catch(() => 'failed');
    await expect(waitForOrphanRecovery()).resolves.toBeUndefined();
    expect(await run).toBe('failed');
  });

  it('shares one run between concurrent calls (StrictMode double effect)', async () => {
    const { deps, registered } = fakeDeps(['a.mp4']);
    const [x, y] = await Promise.all([recoverOrphanRecordings(deps), recoverOrphanRecordings(deps)]);
    expect([x, y]).toEqual([['id_a.mp4'], ['id_a.mp4']]);
    expect(registered).toEqual(['a.mp4']);
    // A later run finds nothing new.
    expect(await recoverOrphanRecordings(deps)).toEqual([]);
  });

  it('prefers the complete muxed take over its raw video-only twin', async () => {
    const { deps, registered } = fakeDeps(['take_1.mp4', 'take_1_av.mp4']);
    expect(await recoverOrphanRecordings(deps)).toEqual(['id_take_1_av.mp4']);
    expect(registered).toEqual(['take_1_av.mp4']);
  });

  it('never registers the files of a take that is still being recorded or finalized', async () => {
    const release = markRecordingActive('/docs/recordings/take_live.mp4');
    expect(isRecordingActive('take_live.mp4')).toBe(true);
    expect(isRecordingActive('take_live_av.mp4')).toBe(true);
    expect(isRecordingActive('take_other.mp4')).toBe(false);
    const { deps, registered } = fakeDeps(['take_live.mp4', 'take_live_av.mp4', 'old.mp4']);
    expect(await recoverOrphanRecordings(deps)).toEqual(['id_old.mp4']);
    expect(registered).toEqual(['old.mp4']);
    release();
    expect(isRecordingActive('take_live.mp4')).toBe(false);
  });

  it('reports whether any take is being recorded or finalized', () => {
    expect(isAnyRecordingActive()).toBe(false);
    const a = markRecordingActive('/docs/recordings/take_a.mp4');
    const b = markRecordingActive('take_b.mp4');
    expect(isAnyRecordingActive()).toBe(true);
    a();
    expect(isAnyRecordingActive()).toBe(true);
    b();
    expect(isAnyRecordingActive()).toBe(false);
  });

  it('skips a take that finished (and was registered) while the known names were being read', async () => {
    const release = markRecordingActive('file:///docs/recordings/take_fast.mp4');
    const { deps, registered } = fakeDeps(['take_fast.mp4']);
    const read = deps.knownFileNames;
    // The take is finalized and released after the DB snapshot was taken.
    deps.knownFileNames = async () => {
      const k = await read();
      release();
      return k;
    };
    expect(await recoverOrphanRecordings(deps)).toEqual([]);
    expect(registered).toEqual([]);
  });

  describe('date of a recovered take', () => {
    const createdAtOf = (deps: OrphanRecoveryDeps, fileName: string) =>
      (deps.add as jest.Mock).mock.calls.map(([r]) => r).find((r) => r.fileName === fileName)?.createdAt;

    it('keeps the time the file was written, not the time of the next launch', async () => {
      const { deps } = fakeDeps(['a.mp4'], [], { 'a.mp4': NOW - 3 * 24 * 60 * 60 * 1000 });
      await recoverOrphanRecordings(deps);
      expect(createdAtOf(deps, 'a.mp4')).toBe(NOW - 3 * 24 * 60 * 60 * 1000);
    });

    it('clamps a file time in the future (clock changed) to now', async () => {
      const { deps } = fakeDeps(['a.mp4'], [], { 'a.mp4': NOW + 60_000 });
      await recoverOrphanRecordings(deps);
      expect(createdAtOf(deps, 'a.mp4')).toBe(NOW);
    });

    it('leaves the date to add() (now) when the file time is missing or unusable', async () => {
      const { deps } = fakeDeps(['none.mp4', 'zero.mp4', 'neg.mp4', 'nan.mp4', 'inf.mp4'], [], {
        'zero.mp4': 0,
        'neg.mp4': -5,
        'nan.mp4': Number.NaN,
        'inf.mp4': Number.POSITIVE_INFINITY,
      });
      expect(await recoverOrphanRecordings(deps)).toHaveLength(5);
      for (const name of ['none.mp4', 'zero.mp4', 'neg.mp4', 'nan.mp4', 'inf.mp4']) expect(createdAtOf(deps, name)).toBeUndefined();
    });

    it('still registers the take when reading its file time throws', async () => {
      const { deps } = fakeDeps(['a.mp4']);
      deps.fileTime = () => {
        throw new Error('EACCES');
      };
      expect(await recoverOrphanRecordings(deps)).toEqual(['id_a.mp4']);
      expect(createdAtOf(deps, 'a.mp4')).toBeUndefined();
    });
  });
});
