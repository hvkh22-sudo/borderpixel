import type { FinalizeInput, FinalizeResult } from '../finalizeTake';
import {
  RecordingSession,
  type RecorderLike,
  type RecordingFinishedReason,
  type RecordingSessionDeps,
  type TakeOptions,
  type VoiceFollowLike,
  INTERRUPTION_ERROR_WINDOW_MS,
} from '../recordingSession';
import { isRecordingActive } from '../orphanRecovery';
import type { PersistedAudio } from '../../voice-follow/voiceFollowController';

interface Deferred<T> {
  promise: Promise<T>;
  resolve(v: T): void;
  reject(e: unknown): void;
}
function deferred<T>(): Deferred<T> {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Lets pending promise chains run (fake timers do not touch microtasks). */
async function flush() {
  for (let i = 0; i < 30; i++) await Promise.resolve();
}

class FakeRecorder implements RecorderLike {
  onFinished?: (path: string, reason: RecordingFinishedReason) => void;
  onError?: (e: Error) => void;
  started = deferred<void>();
  stopCalls = 0;
  stopImpl: () => Promise<void> = () => Promise.resolve();
  constructor(readonly filePath: string) {}
  startRecording(onFinished: (path: string, reason: RecordingFinishedReason) => void, onError: (e: Error) => void) {
    this.onFinished = onFinished;
    this.onError = onError;
    return this.started.promise;
  }
  stopRecording() {
    this.stopCalls++;
    return this.stopImpl();
  }
  finish(reason: RecordingFinishedReason = 'stopped') {
    this.onFinished?.(this.filePath, reason);
  }
}

function fakeVoiceFollow(over: Partial<VoiceFollowLike> = {}) {
  const audio: PersistedAudio[] = [{ uri: '/cache/a0.wav', startedAt: 1_000 }];
  return {
    start: jest.fn(async () => true),
    stop: jest.fn(async () => audio),
    collectedAudio: jest.fn(() => audio),
    ...over,
  } satisfies VoiceFollowLike;
}

function setup(
  opts: {
    manualCreate?: boolean;
    free?: number;
    finalize?: (i: FinalizeInput) => Promise<FinalizeResult>;
    interruptionFinishesFile?: boolean;
  } = {},
) {
  let clock = 1_000;
  let n = 0;
  const recorders: FakeRecorder[] = [];
  const creates: Deferred<RecorderLike>[] = [];
  const files = new Map<string, number>();
  const finalize = jest.fn(opts.finalize ?? (async () => ({ recordingId: 'rec1', audioMergeFailed: false })));
  const deps = {
    createRecorder: jest.fn((s: { filePath: string; maxFileSize?: number }) => {
      const r = new FakeRecorder(s.filePath);
      recorders.push(r);
      if (!opts.manualCreate) return Promise.resolve(r);
      const d = deferred<RecorderLike>();
      creates.push(d);
      return d.promise.then(() => r);
    }),
    finalize,
    newRecordingPath: () => `/docs/recordings/take_${++n}.mp4`,
    availableBytes: () => opts.free ?? 10 * 1024 ** 3,
    fileSize: (p: string) => files.get(p) ?? 0,
    now: () => clock,
    ...(opts.interruptionFinishesFile === undefined ? {} : { interruptionFinishesFile: opts.interruptionFinishesFile }),
    onRecordingStarted: jest.fn(),
    onVoiceFollowStarted: jest.fn(),
    onTakeSaved: jest.fn(),
    onTakeCompleted: jest.fn(),
    onTakeAborted: jest.fn(),
    onFailure: jest.fn(),
  } satisfies RecordingSessionDeps;
  const session = new RecordingSession(deps, { voiceFollowStopMs: 3_000, finishAfterStopMs: 15_000, finishAfterStopErrorMs: 3_000 });
  session.cameraStarted();
  session.prepare();
  const at = <T,>(xs: T[], i: number): T => {
    const x = xs[i < 0 ? xs.length + i : i];
    if (!x) throw new Error(`no item ${i}`);
    return x;
  };
  return {
    session,
    deps,
    rec: (i = -1) => at(recorders, i),
    create: (i: number) => at(creates, i),
    files,
    finalize,
    tick: (ms: number) => (clock += ms),
    status: () => session.getState().status,
  };
}

const manual: TakeOptions = { scriptId: 's1', voiceFollow: null, separateAudio: false };

/** Starts a take and lets the fake recorder report started. */
async function startRecording(h: ReturnType<typeof setup>, opts: TakeOptions = manual) {
  const p = h.session.start(opts);
  await flush();
  h.rec().started.resolve();
  await p;
  await flush();
  return h.rec();
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('RecordingSession', () => {
  it('records, stops and finalizes a take once', async () => {
    const h = setup();
    expect(h.status()).toBe('ready');
    const rec = await startRecording(h);
    expect(h.status()).toBe('recording');
    expect(rec.filePath).toBe('/docs/recordings/take_1.mp4');
    h.tick(5_000);
    await h.session.stop();
    expect(h.status()).toBe('stopping');
    rec.finish();
    await flush();
    expect(h.finalize).toHaveBeenCalledTimes(1);
    expect(h.finalize.mock.calls[0]?.[0]).toMatchObject({ filePath: rec.filePath, scriptId: 's1', durationMs: 5_000, status: 'ready', separateAudio: [] });
    expect(h.deps.onTakeSaved).toHaveBeenCalledWith(expect.objectContaining({ recordingId: 'rec1', notice: null, salvaged: false }));
    expect(h.status()).toBe('previewable');
  });

  it('passes a finite size limit, never Infinity', async () => {
    const h = setup({ free: Number.POSITIVE_INFINITY });
    await startRecording(h);
    expect(h.deps.createRecorder.mock.calls[0]?.[0]?.maxFileSize).toBeUndefined();
    const h2 = setup({ free: 2 * 1024 ** 3 });
    await startRecording(h2);
    expect(h2.deps.createRecorder.mock.calls[0]?.[0]?.maxFileSize).toBe(2 * 1024 ** 3 - 150 * 1024 * 1024);
  });

  it('ignores a second start while the first is still creating the recorder', async () => {
    const h = setup({ manualCreate: true });
    void h.session.start(manual);
    void h.session.start(manual);
    await flush();
    expect(h.deps.createRecorder).toHaveBeenCalledTimes(1);
    expect(h.status()).toBe('starting');
  });

  it('stop while creating the recorder abandons the start without recording', async () => {
    const h = setup({ manualCreate: true });
    const p = h.session.start(manual);
    await flush();
    await h.session.stop();
    h.create(0).resolve(h.rec(0));
    await p;
    expect(h.rec(0).onFinished).toBeUndefined(); // never started
    expect(h.status()).toBe('ready');
    expect(h.session.hasActiveTake).toBe(false);
  });

  it('stop while startRecording is pending stops right after it starts and keeps the take', async () => {
    const h = setup();
    const p = h.session.start(manual);
    await flush();
    await h.session.stop();
    expect(h.rec(0).stopCalls).toBe(0);
    h.rec(0).started.resolve();
    await p;
    expect(h.rec(0).stopCalls).toBe(1);
    h.rec(0).finish();
    await flush();
    expect(h.finalize).toHaveBeenCalledTimes(1);
    expect(h.status()).toBe('previewable');
  });

  it('finalizes only once on duplicate finished callbacks and ignores an error after stop', async () => {
    const h = setup();
    const rec = await startRecording(h);
    await h.session.stop();
    rec.finish();
    rec.finish();
    rec.onError?.(new Error('late'));
    await flush();
    expect(h.finalize).toHaveBeenCalledTimes(1);
    expect(h.status()).toBe('previewable');
  });

  it('salvages the file on a recorder error when it exists on disk', async () => {
    const h = setup();
    const rec = await startRecording(h);
    h.files.set(rec.filePath, 4_000_000);
    rec.onError?.(new Error('session interrupted'));
    await flush();
    expect(h.finalize).toHaveBeenCalledWith(expect.objectContaining({ filePath: rec.filePath, status: 'recovered' }));
    expect(h.deps.onTakeSaved).toHaveBeenCalledWith(expect.objectContaining({ notice: 'interrupted', salvaged: true }));
  });

  it('reports a failure without a take when the recorder errors before writing anything', async () => {
    const h = setup();
    const vf = fakeVoiceFollow();
    const rec = await startRecording(h, { scriptId: 's1', voiceFollow: vf, separateAudio: false });
    rec.onError?.(new Error('boom'));
    await flush();
    expect(h.finalize).not.toHaveBeenCalled();
    expect(vf.stop).toHaveBeenCalled();
    expect(h.session.getState()).toMatchObject({ status: 'recoverableFailure', partialFilePath: null });
  });

  it("tells Voice Follow to keep its audio next to the take's video", async () => {
    const h = setup();
    const vf = fakeVoiceFollow();
    await startRecording(h, { scriptId: 's1', voiceFollow: vf, separateAudio: true });
    expect(vf.start).toHaveBeenCalledWith({ audioFilePrefix: 'file:///docs/recordings/take_1', recordingStartedAt: expect.any(Number) });
  });

  it.each([
    [true, true, 'audio_partial'],
    [true, false, null],
    [false, true, null], // shared audio: the camera has its own microphone track
  ])('separate audio %s, recognizer gave up %s → notice %s', async (separateAudio, gaveUp, notice) => {
    const h = setup();
    const vf = fakeVoiceFollow({ stoppedEarly: () => gaveUp });
    const rec = await startRecording(h, { scriptId: 's1', voiceFollow: vf, separateAudio });
    await h.session.stop();
    rec.finish();
    await flush();
    expect(h.deps.onTakeSaved).toHaveBeenCalledWith(expect.objectContaining({ notice }));
  });

  it('no audio at all is not reported as "cut short" (finalize reports it as saved without sound)', async () => {
    const h = setup();
    const vf = fakeVoiceFollow({ stoppedEarly: () => true, stop: jest.fn(async () => []), collectedAudio: jest.fn(() => []) });
    const rec = await startRecording(h, { scriptId: 's1', voiceFollow: vf, separateAudio: true });
    await h.session.stop();
    rec.finish();
    await flush();
    expect(h.deps.onTakeSaved).toHaveBeenCalledWith(expect.objectContaining({ notice: null }));
  });

  it('a Voice Follow start failure never stops the recording', async () => {
    const h = setup();
    const vf = fakeVoiceFollow({ start: jest.fn(() => Promise.reject(new Error('no recognizer'))) });
    const rec = await startRecording(h, { scriptId: 's1', voiceFollow: vf, separateAudio: false });
    expect(h.status()).toBe('recording');
    expect(h.deps.onVoiceFollowStarted).not.toHaveBeenCalled();
    await h.session.stop();
    rec.finish();
    await flush();
    expect(h.status()).toBe('previewable');
  });

  it('releases the recognizer when Voice Follow finishes starting after the take ended', async () => {
    const h = setup();
    const started = deferred<boolean>();
    const vf = fakeVoiceFollow({ start: jest.fn(() => started.promise) });
    const rec = await startRecording(h, { scriptId: 's1', voiceFollow: vf, separateAudio: false });
    await h.session.stop();
    rec.finish();
    await flush();
    expect(vf.stop).toHaveBeenCalledTimes(1);
    started.resolve(true);
    await flush();
    expect(vf.stop).toHaveBeenCalledTimes(2);
    expect(h.deps.onVoiceFollowStarted).not.toHaveBeenCalled();
  });

  it('does not let a hanging Voice Follow stop block finalizing', async () => {
    const h = setup();
    const vf = fakeVoiceFollow({ stop: jest.fn(() => new Promise<PersistedAudio[]>(() => {})) });
    const rec = await startRecording(h, { scriptId: 's1', voiceFollow: vf, separateAudio: true });
    await h.session.stop();
    rec.finish();
    await flush();
    expect(h.finalize).not.toHaveBeenCalled();
    jest.advanceTimersByTime(3_000);
    await flush();
    expect(h.finalize).toHaveBeenCalledWith(
      expect.objectContaining({ separateAudio: [{ uri: '/cache/a0.wav', startedAt: 1_000 }], expectSeparateAudio: true }),
    );
  });

  it('passes separately captured audio only for separate-audio takes', async () => {
    const h = setup();
    const vf = fakeVoiceFollow();
    const rec = await startRecording(h, { scriptId: 's1', voiceFollow: vf, separateAudio: false });
    await h.session.stop();
    rec.finish();
    await flush();
    expect(h.finalize.mock.calls[0]?.[0]).toMatchObject({ separateAudio: [], expectSeparateAudio: false });
  });

  it('finalizes normally with a notice when the size limit is reached', async () => {
    const h = setup();
    const rec = await startRecording(h);
    rec.finish('max-file-size-reached');
    await flush();
    expect(h.finalize).toHaveBeenCalledWith(expect.objectContaining({ status: 'ready' }));
    expect(h.deps.onTakeSaved).toHaveBeenCalledWith(expect.objectContaining({ notice: 'storage_full' }));
  });

  it('when stopRecording throws (take already ended) waits briefly, then salvages', async () => {
    const h = setup();
    const rec = await startRecording(h);
    rec.stopImpl = () => Promise.reject(new Error('Not currently recording!'));
    h.files.set(rec.filePath, 1_000);
    await h.session.stop();
    expect(h.status()).toBe('stopping');
    jest.advanceTimersByTime(2_999);
    await flush();
    expect(h.finalize).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    await flush();
    expect(h.finalize).toHaveBeenCalledWith(expect.objectContaining({ status: 'recovered' }));
  });

  it('a finished callback that arrives within the grace period wins over salvage', async () => {
    const h = setup();
    const rec = await startRecording(h);
    rec.stopImpl = () => Promise.reject(new Error('Not currently recording!'));
    await h.session.stop();
    rec.finish('max-file-size-reached');
    await flush();
    jest.advanceTimersByTime(10_000);
    await flush();
    expect(h.finalize).toHaveBeenCalledTimes(1);
    expect(h.finalize).toHaveBeenCalledWith(expect.objectContaining({ status: 'ready' }));
  });

  it('salvages when the recorder never reports finished after stop, and ignores the late callback', async () => {
    const h = setup();
    const rec = await startRecording(h);
    h.files.set(rec.filePath, 1_000);
    await h.session.stop();
    jest.advanceTimersByTime(15_000);
    await flush();
    expect(h.finalize).toHaveBeenCalledTimes(1);
    rec.finish();
    await flush();
    expect(h.finalize).toHaveBeenCalledTimes(1);
  });

  it('keeps the file and reports write_failed when finalizing throws; retry works with a running camera', async () => {
    const h = setup({ finalize: () => Promise.reject(new Error('disk')) });
    const rec = await startRecording(h);
    await h.session.stop();
    rec.finish();
    await flush();
    expect(h.session.getState()).toMatchObject({ status: 'recoverableFailure', error: 'write_failed', partialFilePath: rec.filePath });
    expect(h.deps.onFailure).toHaveBeenCalledWith('write_failed');
    h.session.retry();
    expect(h.status()).toBe('ready');
  });

  it('blocks a take on low storage', async () => {
    const h = setup({ free: 100 * 1024 * 1024 });
    await h.session.start(manual);
    expect(h.deps.createRecorder).not.toHaveBeenCalled();
    expect(h.session.getState().error).toBe('low_storage');
  });

  it('unmount while recording stops the recorder and still finalizes, without UI callbacks', async () => {
    const h = setup();
    const rec = await startRecording(h);
    h.session.dispose();
    expect(rec.stopCalls).toBe(1);
    rec.finish();
    await flush();
    expect(h.finalize).toHaveBeenCalledTimes(1);
    expect(h.deps.onTakeCompleted).toHaveBeenCalled();
    expect(h.deps.onTakeSaved).not.toHaveBeenCalled();
  });

  it('unmount during finalize lets it complete without navigating', async () => {
    const done = deferred<FinalizeResult>();
    const h = setup({ finalize: () => done.promise });
    const rec = await startRecording(h);
    await h.session.stop();
    rec.finish();
    await flush();
    h.session.dispose();
    done.resolve({ recordingId: 'r', audioMergeFailed: false });
    await flush();
    expect(h.deps.onTakeSaved).not.toHaveBeenCalled();
    expect(h.deps.onTakeCompleted).toHaveBeenCalled();
  });

  it('unmount while creating the recorder never starts it', async () => {
    const h = setup({ manualCreate: true });
    const p = h.session.start(manual);
    await flush();
    h.session.dispose();
    h.create(0).resolve(h.rec(0));
    await p;
    expect(h.rec(0).onFinished).toBeUndefined();
  });

  it('an interruption cancels a countdown and stops a take with a notice', async () => {
    const h = setup();
    h.session.dispatch({ type: 'START_COUNTDOWN' });
    h.session.interrupt();
    expect(h.status()).toBe('ready');
    const rec = await startRecording(h);
    h.session.interrupt();
    await flush();
    expect(rec.stopCalls).toBe(1);
    rec.finish();
    await flush();
    expect(h.deps.onTakeSaved).toHaveBeenCalledWith(expect.objectContaining({ notice: 'interrupted' }));
  });

  it('a camera error during a take stops and keeps it; outside a take the camera is unavailable', async () => {
    const h = setup();
    const rec = await startRecording(h);
    h.session.cameraError();
    await flush();
    expect(rec.stopCalls).toBe(1);
    rec.finish();
    await flush();
    expect(h.finalize).toHaveBeenCalledTimes(1);
    const h2 = setup();
    h2.session.cameraError();
    expect(h2.session.getState()).toMatchObject({ status: 'unrecoverableFailure', error: 'camera_unavailable' });
  });

  it('recovers from a camera error before a take: when the camera restarts, or via Try again', () => {
    const h = setup();
    h.session.cameraError();
    expect(h.status()).toBe('unrecoverableFailure');
    h.session.cameraStarted();
    expect(h.status()).toBe('ready');
    h.session.cameraError();
    h.session.retryCamera();
    expect(h.status()).toBe('preparing');
    h.session.cameraStarted();
    expect(h.status()).toBe('ready');
  });

  // A camera error that ends a take with nothing saved must offer the camera "Try again" (which
  // remounts the camera), not a Retry that waits in 'preparing' for a camera that never starts.
  it('a camera error while the recorder is starting ends in camera_unavailable, and Try again recovers', async () => {
    const h = setup({ manualCreate: true });
    const p = h.session.start(manual);
    await flush();
    h.session.cameraError();
    h.session.cameraStopped(); // iOS fires onStopped together with onError
    h.create(0).resolve(h.rec(0));
    await p;
    expect(h.rec(0).onFinished).toBeUndefined(); // never started
    expect(h.session.hasActiveTake).toBe(false);
    expect(h.session.getState()).toMatchObject({ status: 'unrecoverableFailure', error: 'camera_unavailable' });
    h.session.retry(); // not offered here; must not move the screen to a dead 'preparing'
    expect(h.status()).toBe('unrecoverableFailure');
    h.session.retryCamera();
    expect(h.status()).toBe('preparing');
    h.session.cameraStarted();
    expect(h.status()).toBe('ready');
  });

  it('a camera error while startRecording is pending, then a rejected start, ends in camera_unavailable', async () => {
    const h = setup();
    const p = h.session.start(manual);
    await flush();
    h.session.cameraError();
    h.rec(0).started.reject(new Error('session stopped'));
    await p;
    expect(h.session.getState()).toMatchObject({ status: 'unrecoverableFailure', error: 'camera_unavailable' });
    expect(h.deps.onFailure).toHaveBeenCalledWith('camera_unavailable');
  });

  // Same as an interruption while creating the recorder: nothing was recorded, so no failure screen.
  it('an interruption while startRecording is pending, then a rejected start, aborts quietly to ready', async () => {
    const h = setup();
    const p = h.session.start(manual);
    await flush();
    const path = h.rec(0).filePath;
    h.session.interrupt(); // app backgrounded, call, Siri
    h.rec(0).started.reject(new Error('session interrupted'));
    await p;
    await flush();
    expect(h.status()).toBe('ready');
    expect(h.session.getState().error).toBeNull();
    expect(h.deps.onFailure).not.toHaveBeenCalled();
    expect(h.finalize).not.toHaveBeenCalled();
    expect(h.session.hasActiveTake).toBe(false);
    expect(isRecordingActive(path)).toBe(false);
    // The screen can record again.
    await startRecording(h);
    expect(h.status()).toBe('recording');
  });

  it('a Stop while startRecording is pending, then a rejected start, aborts quietly to ready', async () => {
    const h = setup();
    const p = h.session.start(manual);
    await flush();
    await h.session.stop();
    h.rec(0).started.reject(new Error('boom'));
    await p;
    await flush();
    expect(h.status()).toBe('ready');
    expect(h.deps.onFailure).not.toHaveBeenCalled();
    expect(h.finalize).not.toHaveBeenCalled();
    expect(h.session.hasActiveTake).toBe(false);
  });

  it('an interruption while starting, then a rejected start that left a non-empty file, saves the file', async () => {
    const h = setup();
    const p = h.session.start(manual);
    await flush();
    h.session.interrupt();
    h.files.set(h.rec(0).filePath, 300_000);
    h.rec(0).started.reject(new Error('session interrupted'));
    await p;
    await flush();
    expect(h.finalize).toHaveBeenCalledTimes(1);
    expect(h.finalize.mock.calls[0]?.[0]).toMatchObject({ filePath: h.rec(0).filePath, status: 'recovered' });
    expect(h.deps.onTakeSaved).toHaveBeenCalledWith(expect.objectContaining({ notice: 'interrupted', salvaged: true }));
    expect(h.status()).toBe('previewable');
  });

  it('a camera error mid-take with nothing written ends in camera_unavailable, and Try again recovers', async () => {
    const h = setup();
    const rec = await startRecording(h);
    h.session.cameraError();
    h.session.cameraStopped();
    await flush();
    expect(rec.stopCalls).toBe(1);
    rec.onError?.(new Error('session stopped')); // fileSize 0: nothing to salvage
    await flush();
    expect(h.finalize).not.toHaveBeenCalled();
    expect(h.session.hasActiveTake).toBe(false);
    expect(h.session.getState()).toMatchObject({ status: 'unrecoverableFailure', error: 'camera_unavailable', partialFilePath: null });
    h.session.retryCamera();
    expect(h.status()).toBe('preparing');
    h.session.cameraStarted();
    expect(h.status()).toBe('ready');
  });

  it('Retry after a failure while the camera is not running offers the camera Try again instead of waiting', async () => {
    const h = setup({ finalize: () => Promise.reject(new Error('disk')) });
    const rec = await startRecording(h);
    h.files.set(rec.filePath, 4_000_000);
    h.session.cameraError();
    h.session.cameraStopped();
    await flush();
    rec.finish();
    await flush();
    // The take's file was written: kept, reported as today.
    expect(h.session.getState()).toMatchObject({ status: 'recoverableFailure', error: 'write_failed', partialFilePath: rec.filePath });
    h.session.retry();
    expect(h.session.getState()).toMatchObject({ status: 'unrecoverableFailure', error: 'camera_unavailable', partialFilePath: null });
    h.session.cameraStarted(); // the camera came back by itself
    expect(h.status()).toBe('ready');
  });

  it('a camera that restarted after an error no longer turns a failed start into camera_unavailable', async () => {
    const h = setup();
    h.session.cameraError();
    h.session.cameraStarted();
    expect(h.status()).toBe('ready');
    const p = h.session.start(manual);
    await flush();
    h.rec(0).started.reject(new Error('boom'));
    await p;
    expect(h.session.getState()).toMatchObject({ status: 'recoverableFailure', error: 'unknown' });
  });

  it('prepare goes straight to ready when the camera already runs', () => {
    const h = setup();
    h.session.dispatch({ type: 'DISCARD' });
    h.session.prepare();
    expect(h.status()).toBe('ready');
  });
});

it('marks the take file as in progress (hidden from orphan recovery) until the take is finalized', async () => {
  let activeWhileFinalizing: boolean | null = null;
  const h = setup({
    finalize: async () => {
      activeWhileFinalizing = isRecordingActive('take_vis.mp4');
      return { recordingId: 'rec1', audioMergeFailed: false };
    },
  });
  // Unique name: other tests in this file leave takes in flight.
  h.deps.newRecordingPath = () => '/docs/recordings/take_vis.mp4';
  const rec = await startRecording(h);
  expect(isRecordingActive('take_vis.mp4')).toBe(true);
  await h.session.stop();
  rec.finish();
  await flush();
  expect(activeWhileFinalizing).toBe(true);
  expect(isRecordingActive('take_vis.mp4')).toBe(false);
});

// B82: Android (separate audio) records sound only through the recognizer. When it fails mid-take the
// rest of the take is silent: the take is flagged and the user told at once, but nothing is stopped.
describe('RecordingSession: Voice Follow fails mid-take', () => {
  const withVf = (vf: VoiceFollowLike, separateAudio: boolean): TakeOptions => ({ scriptId: 's1', voiceFollow: vf, separateAudio });

  it('separate audio: tells the user the sound stopped, keeps recording, and flags the saved take', async () => {
    const h = setup();
    const onVoiceFollowFailed = jest.fn();
    h.session.configure({ ...h.deps, onVoiceFollowFailed });
    // The recognizer's own "gave up" flag is not set (e.g. a 'network' error it treats as transient).
    const vf = fakeVoiceFollow({ stoppedEarly: () => false });
    const rec = await startRecording(h, withVf(vf, true));
    h.session.voiceFollowFailed();
    h.session.voiceFollowFailed(); // the same failure reported again is told once
    expect(onVoiceFollowFailed).toHaveBeenCalledTimes(1);
    expect(onVoiceFollowFailed).toHaveBeenCalledWith({ audioStopped: true });
    // Non-destructive: the recorder is not stopped and the take goes on.
    expect(rec.stopCalls).toBe(0);
    expect(h.status()).toBe('recording');
    expect(vf.stop).not.toHaveBeenCalled();
    await h.session.stop();
    rec.finish();
    await flush();
    expect(h.deps.onTakeSaved).toHaveBeenCalledWith(expect.objectContaining({ notice: 'audio_partial', salvaged: false }));
  });

  it('shared audio: the camera keeps its own sound, so only Voice Follow is reported and the take is not flagged', async () => {
    const h = setup();
    const onVoiceFollowFailed = jest.fn();
    h.session.configure({ ...h.deps, onVoiceFollowFailed });
    const rec = await startRecording(h, withVf(fakeVoiceFollow(), false));
    h.session.voiceFollowFailed();
    expect(onVoiceFollowFailed).toHaveBeenCalledWith({ audioStopped: false });
    await h.session.stop();
    rec.finish();
    await flush();
    expect(h.deps.onTakeSaved).toHaveBeenCalledWith(expect.objectContaining({ notice: null }));
  });

  it('separate audio: a recognizer that does not start means a take without sound, said at once', async () => {
    const h = setup();
    const onVoiceFollowFailed = jest.fn();
    h.session.configure({ ...h.deps, onVoiceFollowFailed });
    await startRecording(h, withVf(fakeVoiceFollow({ start: jest.fn(async () => false) }), true));
    expect(onVoiceFollowFailed).toHaveBeenCalledWith({ audioStopped: true });
    expect(h.status()).toBe('recording');
  });

  it('ignores a failure with no take, a take without Voice Follow, a take already stopping, or an unmounted screen', async () => {
    const h = setup();
    const onVoiceFollowFailed = jest.fn();
    h.session.configure({ ...h.deps, onVoiceFollowFailed });
    h.session.voiceFollowFailed();
    const manualRec = await startRecording(h);
    h.session.voiceFollowFailed();
    await h.session.stop();
    manualRec.finish();
    await flush();

    const rec = await startRecording(h, withVf(fakeVoiceFollow(), true));
    await h.session.stop();
    h.session.voiceFollowFailed(); // late error while stopping: the recognizer is being stopped anyway
    rec.finish();
    await flush();

    await startRecording(h, withVf(fakeVoiceFollow(), true));
    h.session.dispose();
    h.session.voiceFollowFailed();
    expect(onVoiceFollowFailed).not.toHaveBeenCalled();
  });
});

// F6: a free Voice Follow take is used when the take is saved, not when Voice Follow starts.
describe('RecordingSession: free Voice Follow take used on save (F6)', () => {
  const opts = (): TakeOptions => ({ scriptId: 's1', voiceFollow: fakeVoiceFollow({}), separateAudio: false });
  function counted(h: ReturnType<typeof setup>) {
    const onVoiceFollowRefund = jest.fn();
    const onVoiceFollowTakeSaved = jest.fn();
    h.session.configure({ ...h.deps, onVoiceFollowStarted: jest.fn(async () => true), onVoiceFollowRefund, onVoiceFollowTakeSaved, log: jest.fn() });
    return { onVoiceFollowRefund, onVoiceFollowTakeSaved };
  }

  it('reports the saved take once, by its file, and not before it is saved', async () => {
    const h = setup();
    const { onVoiceFollowRefund, onVoiceFollowTakeSaved } = counted(h);
    const rec = await startRecording(h, opts());
    await flush();
    expect(onVoiceFollowTakeSaved).not.toHaveBeenCalled();
    await h.session.stop();
    rec.finish();
    rec.finish();
    await flush();
    expect(onVoiceFollowTakeSaved.mock.calls).toEqual([['take_1']]);
    expect(onVoiceFollowRefund).not.toHaveBeenCalled();
  });

  it('drops the mark of a take that ends with nothing saved', async () => {
    const h = setup();
    const { onVoiceFollowRefund, onVoiceFollowTakeSaved } = counted(h);
    const rec = await startRecording(h, opts());
    await flush();
    rec.onError?.(new Error('encoder died'));
    await flush();
    expect(onVoiceFollowTakeSaved).not.toHaveBeenCalled();
    expect(onVoiceFollowRefund.mock.calls).toEqual([['take_1']]);
  });

  it('keeps the mark, uncounted, when saving fails (recovery counts it later)', async () => {
    const h = setup({ finalize: () => Promise.reject(new Error('SQLITE_FULL')) });
    const { onVoiceFollowRefund, onVoiceFollowTakeSaved } = counted(h);
    const rec = await startRecording(h, opts());
    await flush();
    await h.session.stop();
    rec.finish();
    await flush();
    expect(onVoiceFollowTakeSaved).not.toHaveBeenCalled();
    expect(onVoiceFollowRefund).not.toHaveBeenCalled();
  });
});

// A free Voice Follow take is marked when Voice Follow starts. A recognizer that fails right after
// starting (e.g. Android 'language-not-supported', reported later as an error event) never worked in
// that take, so the count is given back, once.
describe('RecordingSession: free take given back when Voice Follow fails before hearing anything', () => {
  const withVf = (vf: VoiceFollowLike): TakeOptions => ({ scriptId: 's1', voiceFollow: vf, separateAudio: false });
  function counted(h: ReturnType<typeof setup>, over: Partial<RecordingSessionDeps> = {}) {
    const onVoiceFollowRefund = jest.fn();
    const log = jest.fn();
    h.session.configure({ ...h.deps, onVoiceFollowStarted: jest.fn(async () => true), onVoiceFollowRefund, log, ...over });
    return { onVoiceFollowRefund, log };
  }

  it('gives the counted take back once when the recognizer fails before any speech', async () => {
    const h = setup();
    const { onVoiceFollowRefund } = counted(h);
    const rec = await startRecording(h, withVf(fakeVoiceFollow({ failedBeforeSpeech: () => true })));
    h.session.voiceFollowFailed();
    h.session.voiceFollowFailed();
    await flush();
    expect(onVoiceFollowRefund).toHaveBeenCalledTimes(1);
    await h.session.stop();
    rec.finish();
    await flush();
    expect(onVoiceFollowRefund).toHaveBeenCalledTimes(1);
    expect(h.deps.onTakeSaved).toHaveBeenCalled();
  });

  it('gives it back after the count lands when the failure arrives while the take is still being counted', async () => {
    const h = setup();
    const counting = deferred<boolean>();
    const { onVoiceFollowRefund } = counted(h, { onVoiceFollowStarted: jest.fn(() => counting.promise) });
    await startRecording(h, withVf(fakeVoiceFollow({ failedBeforeSpeech: () => true })));
    h.session.voiceFollowFailed();
    await flush();
    expect(onVoiceFollowRefund).not.toHaveBeenCalled();
    counting.resolve(true);
    await flush();
    expect(onVoiceFollowRefund).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['the recognizer had heard speech (or the error is recoverable)', { vf: { failedBeforeSpeech: () => false }, startedReturns: true }],
    ['Voice Follow cannot say why it failed', { vf: {}, startedReturns: true }],
    ['the take was not counted (Pro)', { vf: { failedBeforeSpeech: () => true }, startedReturns: undefined }],
  ])('keeps the count when %s', async (_label, { vf, startedReturns }) => {
    const h = setup();
    const { onVoiceFollowRefund } = counted(h, { onVoiceFollowStarted: jest.fn(async () => startedReturns) });
    await startRecording(h, withVf(fakeVoiceFollow(vf)));
    h.session.voiceFollowFailed();
    await flush();
    expect(onVoiceFollowRefund).not.toHaveBeenCalled();
  });

  it('keeps the count when counting itself failed', async () => {
    const h = setup();
    const { onVoiceFollowRefund } = counted(h, { onVoiceFollowStarted: jest.fn(() => Promise.reject(new Error('kv'))) });
    await startRecording(h, withVf(fakeVoiceFollow({ failedBeforeSpeech: () => true })));
    h.session.voiceFollowFailed();
    await flush();
    expect(onVoiceFollowRefund).not.toHaveBeenCalled();
  });

  it('ignores failures after the user stopped the take or the screen unmounted', async () => {
    const h = setup();
    const { onVoiceFollowRefund } = counted(h);
    const rec = await startRecording(h, withVf(fakeVoiceFollow({ failedBeforeSpeech: () => true })));
    await h.session.stop();
    h.session.voiceFollowFailed(); // our own stop, or a late error of the stopped recognizer
    rec.finish();
    await flush();

    await startRecording(h, withVf(fakeVoiceFollow({ failedBeforeSpeech: () => true })));
    h.session.dispose();
    h.session.voiceFollowFailed();
    await flush();
    expect(onVoiceFollowRefund).not.toHaveBeenCalled();
  });

  it('a failure in one take never gives back the next take', async () => {
    const h = setup();
    const { onVoiceFollowRefund } = counted(h);
    let failedEarly = true;
    const vf = fakeVoiceFollow({ failedBeforeSpeech: () => failedEarly });
    const first = await startRecording(h, withVf(vf));
    h.session.voiceFollowFailed();
    await flush();
    await h.session.stop();
    first.finish();
    await flush();
    expect(onVoiceFollowRefund).toHaveBeenCalledTimes(1);

    failedEarly = false;
    await startRecording(h, withVf(vf));
    h.session.voiceFollowFailed();
    await flush();
    expect(onVoiceFollowRefund).toHaveBeenCalledTimes(1);
  });

  it('a failing refund is logged and never affects the take', async () => {
    const h = setup();
    const { log } = counted(h, { onVoiceFollowRefund: jest.fn(() => Promise.reject(new Error('disk full'))) });
    const rec = await startRecording(h, withVf(fakeVoiceFollow({ failedBeforeSpeech: () => true })));
    h.session.voiceFollowFailed();
    await flush();
    expect(log).toHaveBeenCalledWith('voice follow usage refund failed', expect.any(Error));
    expect(h.status()).toBe('recording');
    await h.session.stop();
    rec.finish();
    await flush();
    expect(h.deps.onTakeSaved).toHaveBeenCalled();
  });
});

describe('RecordingSession: storage, notices and durations at the end of a take', () => {
  it('separate audio (Android Voice Follow): leaves room for the mux to write a second copy of the video', async () => {
    const free = 2 * 1024 ** 3;
    const h = setup({ free });
    await startRecording(h, { scriptId: 's1', voiceFollow: fakeVoiceFollow(), separateAudio: true });
    expect(h.deps.createRecorder.mock.calls[0]?.[0]?.maxFileSize).toBe(Math.floor((free - 150 * 1024 * 1024) / 2));
  });

  it.each([
    ['an interruption', (s: RecordingSession) => s.interrupt()],
    ['a camera error', (s: RecordingSession) => s.cameraError()],
  ])('%s right after the user tapped Stop does not label the take interrupted', async (_label, interrupt) => {
    const h = setup();
    const rec = await startRecording(h);
    const stopped = deferred<void>();
    rec.stopImpl = () => stopped.promise;
    void h.session.stop();
    await flush();
    interrupt(h.session);
    await flush();
    stopped.resolve();
    rec.finish();
    await flush();
    expect(rec.stopCalls).toBe(1);
    expect(h.deps.onTakeSaved).toHaveBeenCalledWith(expect.objectContaining({ notice: null }));
  });

  it('an interruption after a Stop queued while starting does not label the take interrupted', async () => {
    const h = setup();
    const p = h.session.start(manual);
    await flush();
    void h.session.stop();
    h.session.interrupt();
    h.rec().started.resolve();
    await p;
    await flush();
    h.rec().finish();
    await flush();
    expect(h.deps.onTakeSaved).toHaveBeenCalledWith(expect.objectContaining({ notice: null }));
  });

  it('a take salvaged by the stop watchdog ends when Stop was tapped, not when the watchdog fired', async () => {
    const h = setup();
    const rec = await startRecording(h);
    h.files.set(rec.filePath, 1_000);
    h.tick(5_000);
    await h.session.stop();
    h.tick(15_000);
    jest.advanceTimersByTime(15_000);
    await flush();
    expect(h.finalize).toHaveBeenCalledWith(expect.objectContaining({ durationMs: 5_000, status: 'recovered' }));
    expect(h.deps.onTakeSaved).toHaveBeenCalledWith(expect.objectContaining({ durationMs: 5_000 }));
  });

  it('a take salvaged after stopRecording threw ends when Stop was tapped', async () => {
    const h = setup();
    const rec = await startRecording(h);
    rec.stopImpl = () => Promise.reject(new Error('Not currently recording!'));
    h.files.set(rec.filePath, 1_000);
    h.tick(4_000);
    await h.session.stop();
    h.tick(3_000);
    jest.advanceTimersByTime(3_000);
    await flush();
    expect(h.finalize).toHaveBeenCalledWith(expect.objectContaining({ durationMs: 4_000 }));
  });

  it('a take salvaged by the stop watchdog after the user tapped Stop is not labelled interrupted', async () => {
    const h = setup();
    const rec = await startRecording(h);
    h.files.set(rec.filePath, 1_000);
    await h.session.stop();
    jest.advanceTimersByTime(15_000);
    await flush();
    expect(h.finalize).toHaveBeenCalledWith(expect.objectContaining({ status: 'recovered' }));
    expect(h.deps.onTakeSaved).toHaveBeenCalledWith(expect.objectContaining({ notice: null, salvaged: true }));
  });

  it('a take salvaged after Stop when stopRecording threw is not labelled interrupted', async () => {
    const h = setup();
    const rec = await startRecording(h);
    rec.stopImpl = () => Promise.reject(new Error('Not currently recording!'));
    h.files.set(rec.filePath, 1_000);
    await h.session.stop();
    jest.advanceTimersByTime(3_000);
    await flush();
    expect(h.deps.onTakeSaved).toHaveBeenCalledWith(expect.objectContaining({ notice: null, salvaged: true }));
  });

  it('a recorder error after the user tapped Stop is salvaged without the interrupted notice', async () => {
    const h = setup();
    const rec = await startRecording(h);
    h.files.set(rec.filePath, 1_000);
    await h.session.stop();
    rec.onError?.(new Error('boom'));
    await flush();
    expect(h.deps.onTakeSaved).toHaveBeenCalledWith(expect.objectContaining({ notice: null, salvaged: true }));
  });

  it('an interruption that stopped the take keeps its notice when the stop watchdog salvages it', async () => {
    const h = setup();
    const rec = await startRecording(h);
    h.files.set(rec.filePath, 1_000);
    h.session.interrupt();
    await flush();
    jest.advanceTimersByTime(15_000);
    await flush();
    expect(h.deps.onTakeSaved).toHaveBeenCalledWith(expect.objectContaining({ notice: 'interrupted', salvaged: true }));
  });

  it('a Stop right after the recorder started, then a recorder error with no file, returns quietly to ready', async () => {
    // Android: CameraX finalizes a take stopped before any frame was written with
    // ERROR_NO_VALID_DATA and no file; VisionCamera reports it as a recording error because the
    // start promise already resolved. The user stopped and nothing was recorded: not a failure.
    const h = setup();
    const vf = fakeVoiceFollow();
    const rec = await startRecording(h, { scriptId: 's1', voiceFollow: vf, separateAudio: true });
    h.tick(200);
    await h.session.stop();
    expect(h.status()).toBe('stopping');
    rec.onError?.(new Error('No valid data recorded'));
    await flush();
    expect(h.session.getState()).toMatchObject({ status: 'ready', error: null, partialFilePath: null });
    expect(h.deps.onFailure).not.toHaveBeenCalled();
    expect(h.finalize).not.toHaveBeenCalled();
    expect(h.deps.onTakeSaved).not.toHaveBeenCalled();
    expect(h.deps.onTakeAborted).toHaveBeenCalledTimes(1);
    expect(vf.stop).toHaveBeenCalled();
    expect(h.session.hasActiveTake).toBe(false);
    expect(isRecordingActive(rec.filePath)).toBe(false);
    // The watchdog armed by the Stop does not fire later.
    jest.advanceTimersByTime(20_000);
    await flush();
    expect(h.deps.onFailure).not.toHaveBeenCalled();
    expect(h.status()).toBe('ready');
    // The screen can record again.
    await startRecording(h);
    expect(h.status()).toBe('recording');
  });

  it('a Stop, then a camera error and a recorder error with no file, still ends in camera_unavailable', async () => {
    const h = setup();
    const rec = await startRecording(h);
    await h.session.stop();
    h.session.cameraError();
    rec.onError?.(new Error('camera closed'));
    await flush();
    expect(h.session.getState()).toMatchObject({ status: 'unrecoverableFailure', error: 'camera_unavailable' });
    expect(h.deps.onFailure).toHaveBeenCalledWith('recorder_error');
    expect(h.deps.onTakeAborted).not.toHaveBeenCalled();
  });

  it('a camera error while Voice Follow stops after an early Stop still ends in camera_unavailable', async () => {
    const h = setup();
    let releaseStop: (a: PersistedAudio[]) => void = () => {};
    const vf = fakeVoiceFollow({ stop: jest.fn(() => new Promise<PersistedAudio[]>((r) => (releaseStop = r))) });
    const rec = await startRecording(h, { scriptId: 's1', voiceFollow: vf, separateAudio: true });
    h.tick(200);
    await h.session.stop();
    rec.onError?.(new Error('No valid data recorded'));
    await flush();
    // The take is settled and waiting for Voice Follow to stop when the camera fails.
    h.session.cameraError();
    releaseStop([]);
    await flush();
    expect(h.session.getState()).toMatchObject({ status: 'unrecoverableFailure', error: 'camera_unavailable' });
    expect(h.session.hasActiveTake).toBe(false);
  });

  it('a recorder error mid-take (no Stop) still ends the take at the error', async () => {
    const h = setup();
    const rec = await startRecording(h);
    h.files.set(rec.filePath, 1_000);
    h.tick(7_000);
    rec.onError?.(new Error('session interrupted'));
    await flush();
    expect(h.finalize).toHaveBeenCalledWith(expect.objectContaining({ durationMs: 7_000 }));
  });
});

describe('RecordingSession: recorder error reported for an interrupted take (iOS -11818)', () => {
  // iOS finishes the file properly when a call, Siri or Home interrupts the capture session, but
  // VisionCamera reports AVError.sessionWasInterrupted as a recording error.
  it('after interrupt(), a recorder error with a non-empty file saves a normal interrupted take', async () => {
    const h = setup();
    const rec = await startRecording(h);
    h.files.set(rec.filePath, 4_000_000);
    h.tick(6_000);
    h.session.interrupt();
    await flush();
    h.tick(400);
    rec.onError?.(new Error('Cannot Record (-11818): session was interrupted'));
    await flush();
    expect(h.finalize).toHaveBeenCalledTimes(1);
    expect(h.finalize).toHaveBeenCalledWith(expect.objectContaining({ filePath: rec.filePath, status: 'ready' }));
    expect(h.deps.onTakeSaved).toHaveBeenCalledWith(expect.objectContaining({ notice: 'interrupted', salvaged: false }));
    expect(h.deps.onFailure).not.toHaveBeenCalled();
    expect(h.deps.onTakeCompleted).toHaveBeenCalledTimes(1);
    expect(h.status()).toBe('previewable');
  });

  it('an interruption after Stop, then a recorder error, saves a normal take without the interrupted notice', async () => {
    const h = setup();
    const rec = await startRecording(h);
    h.files.set(rec.filePath, 4_000_000);
    await h.session.stop();
    h.session.interrupt();
    rec.onError?.(new Error('session was interrupted'));
    await flush();
    expect(h.finalize).toHaveBeenCalledWith(expect.objectContaining({ status: 'ready' }));
    expect(h.deps.onTakeSaved).toHaveBeenCalledWith(expect.objectContaining({ notice: null, salvaged: false }));
    expect(h.deps.onFailure).not.toHaveBeenCalled();
  });

  it('after interrupt(), a recorder error with nothing on disk still fails the take', async () => {
    const h = setup();
    const rec = await startRecording(h);
    h.session.interrupt();
    await flush();
    rec.onError?.(new Error('session was interrupted'));
    await flush();
    expect(h.finalize).not.toHaveBeenCalled();
    expect(h.deps.onFailure).toHaveBeenCalledWith('recorder_error');
    expect(h.session.getState()).toMatchObject({ status: 'recoverableFailure', partialFilePath: null });
  });

  it('where the platform does not finish the file on an interruption, the take is still salvaged as recovered', async () => {
    const h = setup({ interruptionFinishesFile: false });
    const rec = await startRecording(h);
    h.files.set(rec.filePath, 4_000_000);
    h.session.interrupt();
    await flush();
    rec.onError?.(new Error('camera closed'));
    await flush();
    expect(h.finalize).toHaveBeenCalledWith(expect.objectContaining({ status: 'recovered' }));
    expect(h.deps.onTakeSaved).toHaveBeenCalledWith(expect.objectContaining({ salvaged: true }));
    expect(h.deps.onFailure).toHaveBeenCalledWith('recorder_error');
  });

  it('a recorder error long after the interruption is salvaged as recovered', async () => {
    const h = setup();
    const rec = await startRecording(h);
    h.files.set(rec.filePath, 4_000_000);
    h.session.interrupt();
    await flush();
    h.tick(INTERRUPTION_ERROR_WINDOW_MS + 1);
    rec.onError?.(new Error('boom'));
    await flush();
    expect(h.finalize).toHaveBeenCalledWith(expect.objectContaining({ status: 'recovered' }));
    expect(h.deps.onTakeSaved).toHaveBeenCalledWith(expect.objectContaining({ salvaged: true }));
    expect(h.deps.onFailure).toHaveBeenCalledWith('recorder_error');
  });

  it('an interruption reported during an earlier take does not cover the next take', async () => {
    const h = setup();
    const first = await startRecording(h);
    h.session.interrupt();
    await flush();
    first.finish();
    await flush();
    h.session.dispatch({ type: 'DISCARD' });
    h.session.prepare();
    expect(h.status()).toBe('ready');
    const rec = await startRecording(h);
    h.files.set(rec.filePath, 4_000_000);
    rec.onError?.(new Error('boom'));
    await flush();
    expect(h.finalize).toHaveBeenLastCalledWith(expect.objectContaining({ filePath: rec.filePath, status: 'recovered' }));
    expect(h.deps.onFailure).toHaveBeenCalledWith('recorder_error');
  });
});
