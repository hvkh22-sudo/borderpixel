import {
  INITIAL_RECORDING_STATE,
  MIN_FREE_BYTES_TO_RECORD,
  RecordingEvent,
  RecordingState,
  estimateBytesPerSecond,
  isBusy,
  recorderMaxFileSize,
  recordingReducer,
  remainingRecordSeconds,
} from '../recordingMachine';

function run(events: RecordingEvent[], from: RecordingState = INITIAL_RECORDING_STATE) {
  return events.reduce(recordingReducer, from);
}

describe('recordingReducer', () => {
  it('walks the happy path', () => {
    const s = run([
      { type: 'PREPARE' },
      { type: 'CAMERA_READY' },
      { type: 'START_COUNTDOWN' },
      { type: 'RECORDING_STARTED', at: 1000 },
      { type: 'STOP' },
      { type: 'RECORDING_FINISHED', filePath: '/a.mov', at: 6000 },
      { type: 'FINALIZED' },
    ]);
    expect(s).toMatchObject({ status: 'previewable', filePath: '/a.mov', durationMs: 5000, takeId: 1 });
  });

  it('ignores double start and repeated stop', () => {
    const recording = run([{ type: 'PREPARE' }, { type: 'CAMERA_READY' }, { type: 'RECORDING_STARTED', at: 0 }]);
    expect(recordingReducer(recording, { type: 'RECORDING_STARTED', at: 5 })).toBe(recording);
    const stopping = recordingReducer(recording, { type: 'STOP' });
    expect(recordingReducer(stopping, { type: 'STOP' })).toBe(stopping);
  });

  it('handles a recording that finishes on its own (max duration)', () => {
    const s = run([
      { type: 'PREPARE' },
      { type: 'CAMERA_READY' },
      { type: 'RECORDING_STARTED', at: 0 },
      { type: 'RECORDING_FINISHED', filePath: '/b.mp4', at: 60_000 },
    ]);
    expect(s.status).toBe('finalizing');
  });

  it('keeps partial files on recoverable failures and can retry', () => {
    const failed = run([
      { type: 'PREPARE' },
      { type: 'CAMERA_READY' },
      { type: 'RECORDING_STARTED', at: 0 },
      { type: 'FAILED', error: 'interrupted', partialFilePath: '/partial.mov' },
    ]);
    expect(failed).toMatchObject({ status: 'recoverableFailure', partialFilePath: '/partial.mov' });
    expect(recordingReducer(failed, { type: 'RETRY' }).status).toBe('preparing');
  });

  it('permission loss is unrecoverable until re-prepared', () => {
    const s = run([{ type: 'PREPARE' }, { type: 'FAILED', error: 'permission_denied' }]);
    expect(s.status).toBe('unrecoverableFailure');
    expect(recordingReducer(s, { type: 'RETRY' })).toBe(s);
    expect(recordingReducer(s, { type: 'PREPARE' }).status).toBe('preparing');
  });

  it('countdown can be cancelled', () => {
    const s = run([{ type: 'PREPARE' }, { type: 'CAMERA_READY' }, { type: 'START_COUNTDOWN' }, { type: 'CANCEL_COUNTDOWN' }]);
    expect(s.status).toBe('ready');
  });
});

describe('starting phase', () => {
  const ready = run([{ type: 'PREPARE' }, { type: 'CAMERA_READY' }]);

  it('is busy, blocks a second start and can be aborted back to ready', () => {
    const starting = recordingReducer(ready, { type: 'START_REQUESTED' });
    expect(starting.status).toBe('starting');
    expect(isBusy('starting')).toBe(true);
    expect(recordingReducer(starting, { type: 'START_REQUESTED' })).toBe(starting);
    expect(recordingReducer(starting, { type: 'START_ABORTED' }).status).toBe('ready');
  });

  it('a take stopped before anything was recorded goes back to ready from stopping only', () => {
    const stopping = run([{ type: 'START_REQUESTED' }, { type: 'RECORDING_STARTED', at: 10 }, { type: 'STOP' }], ready);
    expect(stopping.status).toBe('stopping');
    expect(recordingReducer(stopping, { type: 'STOP_ABORTED' })).toMatchObject({ status: 'ready', startedAt: null, error: null });
    const recording = run([{ type: 'START_REQUESTED' }, { type: 'RECORDING_STARTED', at: 10 }], ready);
    expect(recordingReducer(recording, { type: 'STOP_ABORTED' })).toBe(recording);
    expect(recordingReducer(ready, { type: 'STOP_ABORTED' })).toBe(ready);
  });

  it('accepts a finish that arrives before the start promise resolved', () => {
    const s = run([{ type: 'START_REQUESTED' }, { type: 'RECORDING_FINISHED', filePath: '/c.mp4', at: 10 }], ready);
    expect(s.status).toBe('finalizing');
  });
});

describe('storage estimates', () => {
  it('derives a finite recorder size limit with headroom', () => {
    expect(recorderMaxFileSize(Number.POSITIVE_INFINITY)).toBeUndefined();
    expect(recorderMaxFileSize(Number.NaN)).toBeUndefined();
    expect(recorderMaxFileSize(100 * 1024 * 1024)).toBe(50 * 1024 * 1024);
    expect(recorderMaxFileSize(1024 ** 3)).toBe(1024 ** 3 - 150 * 1024 * 1024);
  });

  it('estimates remaining seconds conservatively', () => {
    expect(remainingRecordSeconds(50 * 1024 * 1024)).toBe(0);
    expect(remainingRecordSeconds(1024 * 1024 * 1024)).toBeGreaterThan(400);
  });

  it('treats zero or negative free space as unknown (no limit passed to the recorder)', () => {
    expect(recorderMaxFileSize(0)).toBeUndefined();
    expect(recorderMaxFileSize(-1)).toBeUndefined();
    expect(recorderMaxFileSize(1)).toBe(50 * 1024 * 1024);
  });

  it('converts bit rates to bytes per second', () => {
    expect(estimateBytesPerSecond()).toBe((17_000_000 + 128_000) / 8);
    expect(estimateBytesPerSecond(8_000, 8_000)).toBe(2_000);
  });

  it('reports unlimited time when free space is unknown, as start() then allows the take', () => {
    expect(remainingRecordSeconds(Number.POSITIVE_INFINITY)).toBe(Number.POSITIVE_INFINITY);
    expect(remainingRecordSeconds(Number.NaN, { separateAudio: true })).toBe(Number.POSITIVE_INFINITY);
  });

  it('estimates from the size limit the recorder gets, and 0 when a take would be refused', () => {
    const MiB = 1024 * 1024;
    // Below the reserve start() enforces, no take can start.
    expect(remainingRecordSeconds(MIN_FREE_BYTES_TO_RECORD - 1, { bytesPerSecond: MiB })).toBe(0);
    expect(remainingRecordSeconds(250 * MiB)).toBe(0);
    // At 1 MB/s: the recorder's limit is free space minus the 150 MB headroom.
    expect(remainingRecordSeconds(MIN_FREE_BYTES_TO_RECORD, { bytesPerSecond: MiB })).toBe(150);
    expect(remainingRecordSeconds(400 * MiB + 1, { bytesPerSecond: MiB })).toBe(250);
  });

  it('separate audio (Android Voice Follow): halves the limit so the audio mux has room for a second copy', () => {
    const MiB = 1024 * 1024;
    expect(recorderMaxFileSize(1024 ** 3, true)).toBe(Math.floor((1024 ** 3 - 150 * MiB) / 2));
    expect(recorderMaxFileSize(1024 ** 3, false)).toBe(1024 ** 3 - 150 * MiB);
    expect(recorderMaxFileSize(Number.NaN, true)).toBeUndefined();
    expect(remainingRecordSeconds(450 * MiB, { separateAudio: true, bytesPerSecond: MiB })).toBe(150);
    expect(remainingRecordSeconds(MIN_FREE_BYTES_TO_RECORD - 1, { separateAudio: true, bytesPerSecond: MiB })).toBe(0);
  });
});

describe('transitions pinned by mutation testing', () => {
  const at = (status: RecordingState['status'], extra: Partial<RecordingState> = {}): RecordingState => ({ ...INITIAL_RECORDING_STATE, status, ...extra });

  it('prepares again only from idle or a failure, keeping the take counter', () => {
    for (const s of ['idle', 'recoverableFailure', 'unrecoverableFailure'] as const) {
      expect(recordingReducer(at(s, { takeId: 4, error: 'unknown' }), { type: 'PREPARE' })).toEqual({ ...INITIAL_RECORDING_STATE, takeId: 4, status: 'preparing' });
    }
    for (const s of ['ready', 'recording', 'previewable'] as const) {
      const st = at(s);
      expect(recordingReducer(st, { type: 'PREPARE' })).toBe(st);
    }
  });

  it('accepts a start request from ready or countdown only', () => {
    expect(recordingReducer(at('ready'), { type: 'START_REQUESTED' }).status).toBe('starting');
    expect(recordingReducer(at('countdown'), { type: 'START_REQUESTED' }).status).toBe('starting');
    for (const s of ['idle', 'preparing', 'recording', 'previewable'] as const) {
      const st = at(s);
      expect(recordingReducer(st, { type: 'START_REQUESTED' })).toBe(st);
    }
  });

  it('reports zero duration when the start time is unknown', () => {
    const st = at('starting', { startedAt: null });
    expect(recordingReducer(st, { type: 'RECORDING_FINISHED', filePath: 'f.mp4', at: 5000 }).durationMs).toBe(0);
  });

  it('ignores a failure after the take is already previewable or before anything started', () => {
    for (const s of ['idle', 'previewable'] as const) {
      const st = at(s);
      expect(recordingReducer(st, { type: 'FAILED', error: 'unknown' })).toBe(st);
    }
    expect(recordingReducer(at('recording'), { type: 'FAILED', error: 'unknown' }).status).toBe('recoverableFailure');
  });

  it('retries only from previewable or a recoverable failure; discard always resets', () => {
    expect(recordingReducer(at('previewable', { takeId: 2 }), { type: 'RETRY' })).toEqual({ ...INITIAL_RECORDING_STATE, takeId: 2, status: 'preparing' });
    expect(recordingReducer(at('recoverableFailure', { takeId: 2 }), { type: 'RETRY' }).status).toBe('preparing');
    const blocked = at('unrecoverableFailure');
    expect(recordingReducer(blocked, { type: 'RETRY' })).toBe(blocked);
    expect(recordingReducer(at('recording', { takeId: 3, filePath: 'x' }), { type: 'DISCARD' })).toEqual({ ...INITIAL_RECORDING_STATE, takeId: 3 });
    const st = at('ready');
    expect(recordingReducer(st, { type: 'NOPE' } as unknown as RecordingEvent)).toBe(st);
  });

  it('is busy exactly while a take is starting, counting down, recording or finishing', () => {
    const busy = ['recording', 'stopping', 'finalizing', 'countdown', 'starting'];
    for (const s of ['idle', 'preparing', 'ready', 'starting', 'countdown', 'recording', 'stopping', 'finalizing', 'previewable', 'recoverableFailure', 'unrecoverableFailure'] as const) {
      expect(isBusy(s)).toBe(busy.includes(s));
    }
  });
});
