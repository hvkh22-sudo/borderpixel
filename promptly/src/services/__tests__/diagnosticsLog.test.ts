import { createDiagnosticsLog, installGlobalErrorHandler, sanitizeMessage, type DiagnosticsEntry } from '../diagnosticsLog';

jest.mock('../db', () => ({ getRepositories: () => Promise.reject(new Error('no db in this test')) }));

function memoryStorage(initial: unknown = []) {
  const store = { value: initial as unknown, saves: 0 };
  return {
    store,
    storage: {
      load: async () => store.value,
      save: async (e: DiagnosticsEntry[]) => {
        store.saves++;
        store.value = e;
      },
    },
  };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('diagnosticsLog', () => {
  it('keeps only the newest entries (ring buffer)', async () => {
    let now = 0;
    const { storage } = memoryStorage();
    const log = createDiagnosticsLog(storage, { now: () => ++now, max: 3 });
    for (const code of ['a', 'b', 'c', 'd', 'e']) log.record('recording', code);
    expect(log.entries().map((e) => e.code)).toEqual(['c', 'd', 'e']);
  });

  it('stores codes and sanitized messages only', () => {
    const { storage } = memoryStorage();
    const log = createDiagnosticsLog(storage, { now: () => 1 });
    log.record('export', 'video_share', new Error('Export failed for file:///var/mobile/Containers/abc/take_1.mp4 (code -11800)'));
    log.record('mux', 'mux_failed_ios', new Error('open /private/var/mobile/x.wav failed'));
    log.record('speech', 'network', 'network');
    log.record('recording', 'write_failed', { not: 'an error' });
    const [a, b, c, d] = log.entries();
    expect(a).toEqual({ at: 1, source: 'export', code: 'video_share', message: 'Export failed for <path> (code -11800)' });
    expect(b?.message).toBe('open <path> failed');
    // A message equal to the code adds nothing.
    expect(c?.message).toBeUndefined();
    expect(d).toEqual({ at: 1, source: 'recording', code: 'write_failed' });
  });

  it('strips file names and paths in every form the platforms report them', () => {
    const leaks = [
      ['The file “take_9f.mp4” couldn’t be opened', 'take_9f'],
      ['Cannot open “/var/mobile/Containers/Data/take_1.mp4”', 'take_1'],
      ['bad uri file:/data/user/0/app/files/recordings/take_2.mp4', 'take_2'],
      ['[/storage/emulated/0/Movies/Holiday with Dana.mp4]', 'Dana'],
      ['write failed path=/data/My Script.json', 'Script'],
      ['NSFilePath=/private/var/Provider Storage/Dana resume.json', 'resume'],
      ["error opening 'Dana notes.wav'", 'Dana'],
    ] as const;
    for (const [raw, secret] of leaks) expect(sanitizeMessage(raw)).not.toContain(secret);
    // Ordinary error text stays readable.
    expect(sanitizeMessage('Export failed (code -11800): The operation could not be completed')).toBe('Export failed (code -11800): The operation could not be completed');
  });

  it('caps message length', () => {
    expect(sanitizeMessage('x'.repeat(500))).toHaveLength(160);
  });

  it('never throws, even when storage fails', async () => {
    const log = createDiagnosticsLog({ load: () => Promise.reject(new Error('io')), save: () => Promise.reject(new Error('io')) });
    expect(() => log.record('transcription', 'no_speech')).not.toThrow();
    await flush();
    expect(log.entries()).toHaveLength(1);
  });

  it('merges entries from earlier launches before saving, so they are not overwritten', async () => {
    const earlier: DiagnosticsEntry[] = [{ at: 5, source: 'recording', code: 'recorder_error' }];
    const { storage, store } = memoryStorage([...earlier, { junk: true }]);
    const log = createDiagnosticsLog(storage, { now: () => 10 });
    log.record('speech', 'audio-capture');
    await log.load();
    await flush();
    expect(log.entries().map((e) => e.code)).toEqual(['recorder_error', 'audio-capture']);
    expect((store.value as DiagnosticsEntry[]).map((e) => e.code)).toEqual(['recorder_error', 'audio-capture']);
  });

  // Bug hunt 2026-12-20: a failed first read counted as "loaded", so the next save replaced the
  // earlier launches' entries with this launch's (e.g. after bootstrap_storage_failed).
  it('a failed first read is retried, and nothing is saved over the old entries until it succeeds', async () => {
    const earlier: DiagnosticsEntry[] = [{ at: 5, source: 'render', code: 'old_crash' }];
    const { storage, store } = memoryStorage(earlier);
    let failNext = true;
    const flaky = {
      load: () => (failNext ? ((failNext = false), Promise.reject(new Error('db not open'))) : storage.load()),
      save: storage.save,
    };
    let now = 10;
    const log = createDiagnosticsLog(flaky, { now: () => now++ });
    log.record('storage', 'bootstrap_storage_failed');
    await flush();
    await flush();
    expect(store.saves).toBe(0);
    expect(store.value).toEqual(earlier);
    log.record('storage', 'later');
    await flush();
    await flush();
    expect((store.value as DiagnosticsEntry[]).map((e) => e.code)).toEqual(['old_crash', 'bootstrap_storage_failed', 'later']);
  });

  it('a corrupt (non-list) saved log still counts as read: later saves replace it', async () => {
    const { storage, store } = memoryStorage({ not: 'a list' });
    const log = createDiagnosticsLog(storage, { now: () => 1 });
    log.record('mux', 'x');
    await flush();
    await flush();
    expect((store.value as DiagnosticsEntry[]).map((e) => e.code)).toEqual(['x']);
  });

  it('clear() empties memory and storage', async () => {
    const { storage, store } = memoryStorage([{ at: 1, source: 'mux', code: 'x' }]);
    const log = createDiagnosticsLog(storage);
    await log.clear();
    expect(log.entries()).toEqual([]);
    expect(store.value).toEqual([]);
  });
});

describe('crash and purchase sources (B35)', () => {
  it('keeps render, js and purchase entries saved by an earlier launch', async () => {
    const earlier = [
      { at: 1, source: 'render', code: 'render_error' },
      { at: 2, source: 'js', code: 'js_fatal' },
      { at: 3, source: 'purchase', code: 'purchase_failed' },
    ];
    const { storage } = memoryStorage(earlier);
    const log = createDiagnosticsLog(storage);
    await log.load();
    expect(log.entries().map((e) => e.source)).toEqual(['render', 'js', 'purchase']);
  });

  it('redacts script text quoted in an error message, and keeps the error type', () => {
    const { storage } = memoryStorage();
    const log = createDiagnosticsLog(storage, { now: () => 1 });
    const secret = 'Our launch is on Friday';
    for (const quoted of [`"${secret}"`, `“${secret}”`, `'${secret}'`, `«${secret}»`, `„${secret}“`, `\`${secret}\``]) {
      log.record('render', 'render_error', new TypeError(`Cannot render ${quoted} here`));
    }
    for (const e of log.entries()) {
      expect(e.message).not.toContain('Friday');
      expect(e.message).toBe('TypeError: Cannot render <name> here');
    }
  });

  it('records uncaught JS errors and still hands them to the previous handler', () => {
    const record = jest.fn();
    const previous = jest.fn();
    let handler: ((e: unknown, fatal?: boolean) => void) | null = previous;
    const utils = { getGlobalHandler: () => handler!, setGlobalHandler: (h: (e: unknown, fatal?: boolean) => void) => (handler = h) };
    const uninstall = installGlobalErrorHandler(record, utils);
    const err = new Error('boom');
    handler!(err, true);
    handler!(err, false);
    expect(record.mock.calls).toEqual([
      ['js', 'js_fatal', err],
      ['js', 'js_error', err],
    ]);
    expect(previous).toHaveBeenCalledWith(err, true);
    expect(previous).toHaveBeenCalledTimes(2);
    // Installing twice does not record twice.
    installGlobalErrorHandler(record, utils);
    handler!(err, false);
    expect(record).toHaveBeenCalledTimes(3);
    uninstall();
    expect(handler).toBe(previous);
  });

  it('does nothing where the runtime has no global error handler', () => {
    expect(() => installGlobalErrorHandler(jest.fn(), undefined)()).not.toThrow();
  });

  it('never lets a logging failure hide the original error from the previous handler', () => {
    const previous = jest.fn();
    let handler: (e: unknown, fatal?: boolean) => void = previous;
    const utils = { getGlobalHandler: () => handler, setGlobalHandler: (h: (e: unknown, fatal?: boolean) => void) => (handler = h) };
    installGlobalErrorHandler(() => {
      throw new Error('log broke');
    }, utils);
    handler(new Error('boom'), true);
    expect(previous).toHaveBeenCalledTimes(1);
  });
});
