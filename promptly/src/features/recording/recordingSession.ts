/**
 * RecordingSession — orchestrates one camera screen's takes: recorder
 * start/stop, Voice Follow, finalizing and failure salvage. All platform
 * pieces are injected so every race below is unit-tested with fakes
 * (see docs/architecture/recording-reliability.md).
 *
 * Invariants:
 * - At most one take in flight; a second start is ignored until it settles.
 * - Stop while the recorder is still starting is queued, never lost.
 *   If the start then fails, nothing was recorded: the take ends quietly in 'ready' (unless the
 *   camera failed), exactly as when stopped while creating the recorder.
 * - The same holds for a Stop right after the recorder started: a recorder error after the user's
 *   own Stop with nothing on disk (Android CameraX ERROR_NO_VALID_DATA) returns quietly to 'ready'
 *   without a failure, unless an interruption or a camera error ended the take.
 * - The first terminal recorder callback (finished / error / stop watchdog)
 *   wins; later ones are ignored, so a take is finalized at most once.
 * - Voice Follow failures never stop or fail the recording, and a hanging
 *   Voice Follow stop cannot block finalizing (timeout). A failure during a
 *   take is reported once (with separate audio the sound stops there) and a
 *   take with separate audio is then flagged 'audio_partial'.
 * - A file that exists on disk is always registered (as 'recovered' after a
 *   recorder error) or left in the documents directory for orphan recovery.
 * - A recorder error right after the screen reported an interruption is the
 *   interruption ending the take (iOS AVError.sessionWasInterrupted, file
 *   finished properly): a non-empty file is saved as a normal take.
 * - After dispose() (screen unmounted) an in-flight take is still stopped and
 *   finalized, but no UI callback fires.
 * - A free Voice Follow take is used when the take is saved. Voice Follow
 *   starting only marks the take; the mark is dropped (at most once) when the
 *   recognizer fails before hearing anything (a failed start reported late, e.g.
 *   Android 'language-not-supported') or the take ends with nothing to save. A
 *   failed save keeps it for orphan recovery. Failures after Stop or dispose()
 *   are ignored.
 */
import type { FinalizeInput, FinalizeResult } from './finalizeTake';
import { takeKey } from '../monetization/voiceFollowUsage';
import { markRecordingActive } from './orphanRecovery';
import {
  INITIAL_RECORDING_STATE,
  MIN_FREE_BYTES_TO_RECORD,
  recorderMaxFileSize,
  recordingReducer,
  type RecordingErrorCode,
  type RecordingEvent,
  type RecordingState,
} from './recordingMachine';
import type { PersistedAudio } from '../voice-follow/voiceFollowController';

export type RecordingFinishedReason = 'stopped' | 'max-duration-reached' | 'max-file-size-reached';

/** The subset of VisionCamera's `Recorder` the session uses. */
export interface RecorderLike {
  readonly filePath: string;
  startRecording(onFinished: (filePath: string, reason: RecordingFinishedReason) => void, onError: (error: Error) => void): Promise<void>;
  stopRecording(): Promise<void>;
}

export interface VoiceFollowLike {
  /** `audioFilePrefix`: the take's file URI without extension, for audio files kept next to it. */
  start(take?: { audioFilePrefix: string; recordingStartedAt: number }): Promise<boolean>;
  stop(): Promise<PersistedAudio[]>;
  /** Audio segments persisted so far (used when stop() does not settle in time). */
  collectedAudio(): PersistedAudio[];
  /** True when the recognizer gave up during the take (separate audio: the sound stops there). */
  stoppedEarly?(): boolean;
  /** True when the recognizer could not work at all in this take (a terminal error before any words). */
  failedBeforeSpeech?(): boolean;
}

/** Why the user should be told something on the take screen. */
export type TakeNotice = 'interrupted' | 'storage_full' | 'audio_partial';

export interface SavedTake extends FinalizeResult {
  notice: TakeNotice | null;
  durationMs: number;
  /** True when the file was salvaged after a recorder error (may be truncated). */
  salvaged: boolean;
}

export interface TakeOptions {
  scriptId: string | null;
  voiceFollow: VoiceFollowLike | null;
  /** Android Voice Follow: camera records video only, the recognizer's audio is muxed in. */
  separateAudio: boolean;
}

export interface RecordingSessionDeps {
  createRecorder(settings: { filePath: string; maxFileSize?: number }): Promise<RecorderLike>;
  finalize(input: FinalizeInput): Promise<FinalizeResult>;
  /** Path for the next take (inside the recordings directory). */
  newRecordingPath(): string;
  availableBytes(): number;
  /** Size of a file on disk, 0 when missing. */
  fileSize(path: string): number;
  now(): number;
  /**
   * Whether the platform finishes the file when an interruption ends the capture session, so a
   * recorder error right after interrupt() means a complete take (iOS: AVError.sessionWasInterrupted
   * with AVErrorRecordingSuccessfullyFinishedKey). Default true; production passes true only on iOS,
   * so elsewhere such a take is still salvaged as 'recovered'.
   */
  interruptionFinishesFile?: boolean;
  /** UI hooks; not called after dispose(). */
  onRecordingStarted?(at: number): void;
  /** Returns true when this start marked the take (`takeKey`) as a free Voice Follow take. */
  onVoiceFollowStarted?(takeKey: string): void | boolean | Promise<void | boolean>;
  /**
   * A take marked by onVoiceFollowStarted will not use a free take: the recognizer failed before
   * hearing anything, or nothing was saved.
   */
  onVoiceFollowRefund?(takeKey: string): void | Promise<void>;
  /** A marked take was saved: this is when the free take is used. */
  onVoiceFollowTakeSaved?(takeKey: string): void | Promise<void>;
  /**
   * Voice Follow failed (or did not start) during a take. `audioStopped`: separate audio, so the take
   * records no sound from here on. The take keeps recording; whether to stop is the user's choice.
   */
  onVoiceFollowFailed?(info: { audioStopped: boolean }): void;
  onTakeSaved?(take: SavedTake): void;
  /** The user's Stop ended the take before anything was recorded: back to 'ready', nothing saved. */
  onTakeAborted?(): void;
  /** Analytics hooks; called even after dispose(). */
  onTakeCompleted?(durationMs: number): void;
  onFailure?(code: RecordingErrorCode | 'recorder_error'): void;
  log?(message: string, error?: unknown): void;
}

export interface SessionTimeouts {
  /** Max wait for Voice Follow to stop before finalizing without it. */
  voiceFollowStopMs: number;
  /** Max wait after stopRecording() resolved for the finished callback. */
  finishAfterStopMs: number;
  /** Grace period when stopRecording() threw (the take may have finished on its own). */
  finishAfterStopErrorMs: number;
}

export const DEFAULT_TIMEOUTS: SessionTimeouts = {
  voiceFollowStopMs: 3_000,
  finishAfterStopMs: 15_000,
  finishAfterStopErrorMs: 3_000,
};

/**
 * How long after interrupt() a recorder error still counts as the interruption ending the take.
 * iOS finishes the file when a call, Siri or Home interrupts the capture session but reports
 * AVError.sessionWasInterrupted (-11818), which VisionCamera passes on as a recording error.
 */
export const INTERRUPTION_ERROR_WINDOW_MS = 3_000;

type Phase = 'starting' | 'recording' | 'stopping' | 'settled';

interface Take {
  opts: TakeOptions;
  plannedPath: string;
  /** Hides the take's files from orphan recovery until it is registered or abandoned. */
  release: () => void;
  recorder: RecorderLike | null;
  requestedAt: number;
  startedAt: number | null;
  phase: Phase;
  stopRequested: boolean;
  /** When the recorder was asked to stop: the take's end if it never reports finished. */
  stopRequestedAt: number | null;
  notice: TakeNotice | null;
  /** Voice Follow failed during the take (reported once). */
  voiceFollowFailed: boolean;
  /** Free-take bookkeeping of this take's Voice Follow start; `marking` settles once it is stored. */
  voiceFollowUsage: { counted: boolean; failedBeforeSpeech: boolean; refunded: boolean; marking: Promise<void> | null };
  /** When the screen last reported an interruption during this take (call, Siri, app backgrounded). */
  interruptedAt: number | null;
  watchdog: ReturnType<typeof setTimeout> | null;
}

export class RecordingSession {
  private state: RecordingState = INITIAL_RECORDING_STATE;
  private listeners = new Set<() => void>();
  private take: Take | null = null;
  private cameraRunning = false;
  /** The camera reported an error and has not started since: a take that ends unsaved needs a camera remount. */
  private cameraFailed = false;
  private disposed = false;
  private timeouts: SessionTimeouts;

  constructor(
    private deps: RecordingSessionDeps,
    timeouts: Partial<SessionTimeouts> = {},
  ) {
    this.timeouts = { ...DEFAULT_TIMEOUTS, ...timeouts };
  }

  /** Swap in fresh callbacks (the screen re-renders); in-flight takes keep their options. */
  configure(deps: RecordingSessionDeps): void {
    this.deps = deps;
  }

  getState = (): RecordingState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Raw state-machine events (countdown, discard). Illegal events are ignored by the reducer. */
  dispatch = (event: RecordingEvent): void => {
    const next = recordingReducer(this.state, event);
    if (next === this.state) return;
    this.state = next;
    if (!this.disposed) this.listeners.forEach((l) => l());
  };

  /** True while a take is starting, recording, stopping or finalizing. */
  get hasActiveTake(): boolean {
    return this.take != null;
  }

  prepare(): void {
    this.dispatch({ type: 'PREPARE' });
    if (this.cameraRunning) this.dispatch({ type: 'CAMERA_READY' });
  }

  /** Retry after a recoverable failure. The camera may already be running (no new onStarted). */
  retry(): void {
    if (this.take) return;
    if (this.state.status !== 'previewable' && this.state.status !== 'recoverableFailure') return;
    this.dispatch({ type: 'RETRY' });
    if (this.cameraRunning) this.dispatch({ type: 'CAMERA_READY' });
    // No running camera (it errored or stopped): 'preparing' would wait for an onStarted that may never
    // come. Offer the camera "Try again", which remounts it; cameraStarted() still recovers by itself.
    else this.dispatch({ type: 'FAILED', error: 'camera_unavailable' });
  }

  cameraStarted(): void {
    this.cameraRunning = true;
    this.cameraFailed = false;
    // The camera came back after an error with no take running (another app released it): ready again.
    if (!this.take && this.state.status === 'unrecoverableFailure' && this.state.error === 'camera_unavailable') {
      this.dispatch({ type: 'PREPARE' });
    }
    this.dispatch({ type: 'CAMERA_READY' });
  }

  /** "Try again" after the camera failed before a take; the screen also remounts the camera. */
  retryCamera(): void {
    if (this.take || this.state.error !== 'camera_unavailable') return;
    this.cameraRunning = false;
    this.cameraFailed = false;
    this.dispatch({ type: 'PREPARE' });
  }

  cameraStopped(): void {
    this.cameraRunning = false;
  }

  /**
   * Camera session error. During a take: stop and save what was recorded
   * (the recorder reports finished or error; both paths keep the file).
   * Otherwise the camera is unusable. Either way the camera is no longer running: a take that
   * ends without a saved file reports camera_unavailable (see unsavedTakeError()).
   */
  cameraError(): void {
    this.cameraRunning = false;
    this.cameraFailed = true;
    if (this.take) {
      void this.stop('interrupted');
      return;
    }
    if (this.state.status === 'countdown') this.dispatch({ type: 'CANCEL_COUNTDOWN' });
    this.dispatch({ type: 'FAILED', error: 'camera_unavailable' });
  }

  /** Phone call, Siri, app backgrounded, split view: stop cleanly and keep the take. */
  interrupt(): void {
    if (this.state.status === 'countdown') {
      this.dispatch({ type: 'CANCEL_COUNTDOWN' });
      return;
    }
    const take = this.take;
    if (!take || take.phase === 'settled') return;
    take.interruptedAt = this.deps.now();
    void this.stop('interrupted');
  }

  async start(opts: TakeOptions): Promise<void> {
    if (this.take || this.disposed) return;
    if (this.state.status !== 'ready' && this.state.status !== 'countdown') return;
    const free = this.deps.availableBytes();
    if (free < MIN_FREE_BYTES_TO_RECORD) {
      this.dispatch({ type: 'FAILED', error: 'low_storage' });
      this.deps.onFailure?.('low_storage');
      return;
    }
    const plannedPath = this.deps.newRecordingPath();
    const take: Take = {
      opts,
      plannedPath,
      release: markRecordingActive(plannedPath),
      recorder: null,
      requestedAt: this.deps.now(),
      startedAt: null,
      phase: 'starting',
      stopRequested: false,
      stopRequestedAt: null,
      notice: null,
      voiceFollowFailed: false,
      voiceFollowUsage: { counted: false, failedBeforeSpeech: false, refunded: false, marking: null },
      interruptedAt: null,
      watchdog: null,
    };
    this.take = take;
    this.dispatch({ type: 'START_REQUESTED' });

    let recorder: RecorderLike;
    try {
      recorder = await this.deps.createRecorder({ filePath: take.plannedPath, maxFileSize: recorderMaxFileSize(free, opts.separateAudio) });
    } catch (e) {
      this.deps.log?.('createRecorder failed', e);
      this.endTake(take);
      this.failUnsavedTake();
      return;
    }
    if (take.stopRequested || this.disposed) {
      // Nothing was recorded yet: abandon quietly (the recorder was never started).
      this.endTake(take);
      this.dispatch({ type: 'START_ABORTED' });
      // Stopped by a camera error: 'ready' on a dead camera would accept Record and do nothing.
      if (this.cameraFailed) this.dispatch({ type: 'FAILED', error: 'camera_unavailable' });
      return;
    }
    take.recorder = recorder;

    try {
      await recorder.startRecording(
        (path, reason) => void this.handleFinished(take, path, reason),
        (error) => void this.handleRecorderError(take, error),
      );
    } catch (e) {
      this.deps.log?.('startRecording failed', e);
      if (take.phase === 'settled') return;
      // Stopped while starting (user Stop, interruption, unmount): the rejection is that stop, not a
      // failure. As when stopped while creating the recorder, nothing was recorded: back to 'ready'
      // without a notice (no take is saved). Anything that did reach the disk is registered, never
      // lost. A camera error keeps failing the take (camera_unavailable needs a camera remount).
      if (take.stopRequested && !this.cameraFailed) {
        if (this.deps.fileSize(take.recorder?.filePath || take.plannedPath) > 0) {
          await this.salvage(take);
          return;
        }
        this.endTake(take);
        this.dispatch({ type: 'START_ABORTED' });
        return;
      }
      take.phase = 'settled';
      this.endTake(take);
      this.failUnsavedTake();
      return;
    }
    if (take.phase !== 'starting') return; // finished/failed before the start promise resolved

    take.phase = 'recording';
    take.startedAt = this.deps.now();
    this.dispatch({ type: 'RECORDING_STARTED', at: take.startedAt });
    if (!this.disposed) this.deps.onRecordingStarted?.(take.startedAt);

    if (take.stopRequested || this.disposed) {
      await this.requestStop(take);
      return;
    }
    if (opts.voiceFollow) void this.startVoiceFollow(take, opts.voiceFollow);
  }

  /** User stop / interruption. Safe to call at any time and repeatedly. */
  async stop(notice?: TakeNotice): Promise<void> {
    const take = this.take;
    if (!take || take.phase === 'settled') return;
    // An interruption after the user's own Stop does not make the take an interrupted one.
    const userStopped = take.phase === 'stopping' || take.stopRequested;
    if (notice && !take.notice && !userStopped) take.notice = notice;
    if (take.phase === 'starting') {
      take.stopRequested = true;
      return;
    }
    if (take.phase === 'recording') await this.requestStop(take);
  }

  /**
   * The recognizer reported an error during the take (e.g. Android 'network'). Never stops the
   * recording: with separate audio the user is told the sound stopped and the saved take is flagged.
   */
  voiceFollowFailed(): void {
    const take = this.take;
    if (!take || take.phase !== 'recording' || !take.opts.voiceFollow || take.voiceFollowFailed) return;
    take.voiceFollowFailed = true;
    this.deps.log?.('voice follow failed during the take');
    let beforeSpeech = false;
    try {
      beforeSpeech = take.opts.voiceFollow.failedBeforeSpeech?.() === true;
    } catch {
      beforeSpeech = false;
    }
    if (beforeSpeech) {
      take.voiceFollowUsage.failedBeforeSpeech = true;
      void this.refundVoiceFollowIfFailedStart(take);
    }
    if (!this.disposed) this.deps.onVoiceFollowFailed?.({ audioStopped: take.opts.separateAudio });
  }

  /** (Re)attach to a mounted screen. React StrictMode disposes and re-attaches on mount. */
  attach(): void {
    this.disposed = false;
  }

  /** Screen unmounted: stop any running take (it is still finalized), silence UI callbacks. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const take = this.take;
    if (!take) return;
    if (take.phase === 'starting') take.stopRequested = true;
    else if (take.phase === 'recording') void this.requestStop(take);
  }

  // ---------------------------------------------------------------------------

  private async requestStop(take: Take): Promise<void> {
    if (take.phase !== 'recording' || !take.recorder) return;
    take.phase = 'stopping';
    take.stopRequestedAt = this.deps.now();
    this.dispatch({ type: 'STOP' });
    try {
      await take.recorder.stopRecording();
      this.armWatchdog(take, this.timeouts.finishAfterStopMs);
    } catch (e) {
      // Android throws "Not currently recording!" when the take already finalized itself
      // (size limit, source inactive); its finished callback is on the way or already ran.
      this.deps.log?.('stopRecording failed', e);
      this.armWatchdog(take, this.timeouts.finishAfterStopErrorMs);
    }
  }

  private armWatchdog(take: Take, ms: number): void {
    if (take.phase === 'settled') return;
    if (take.watchdog) clearTimeout(take.watchdog);
    take.watchdog = setTimeout(() => {
      take.watchdog = null;
      if (take.phase === 'settled') return;
      this.deps.log?.('recorder never reported finished; salvaging');
      void this.salvage(take);
    }, ms);
  }

  private settle(take: Take): boolean {
    if (take.phase === 'settled') return false;
    take.phase = 'settled';
    if (take.watchdog) clearTimeout(take.watchdog);
    take.watchdog = null;
    return true;
  }

  private async handleFinished(take: Take, path: string, reason: RecordingFinishedReason): Promise<void> {
    if (!this.settle(take)) return;
    if (reason === 'max-file-size-reached') take.notice = 'storage_full';
    const finishedAt = this.deps.now();
    this.dispatch({ type: 'RECORDING_FINISHED', filePath: path, at: finishedAt });
    await this.complete(take, path || take.plannedPath, finishedAt, false);
  }

  private async handleRecorderError(take: Take, error: Error): Promise<void> {
    this.deps.log?.('recorder error', error);
    if (take.phase === 'settled') return;
    const path = take.recorder?.filePath || take.plannedPath;
    if (this.endedByInterruption(take) && this.deps.fileSize(path) > 0) {
      // The interruption finished the file: a normal take, keeping the notice stop() chose for it.
      if (!this.settle(take)) return;
      this.deps.log?.('recorder error right after an interruption; saving the take as finished');
      const finishedAt = this.deps.now();
      this.dispatch({ type: 'RECORDING_FINISHED', filePath: path, at: finishedAt });
      await this.complete(take, path, finishedAt, false);
      return;
    }
    if (take.stopRequestedAt != null && take.interruptedAt == null && !this.cameraFailed && this.deps.fileSize(path) === 0) {
      // The user's Stop came before anything was written (Android CameraX ERROR_NO_VALID_DATA, routed
      // here because the start promise already resolved): nothing was recorded and nothing failed.
      // Back to 'ready' quietly, as when the Stop came while the recorder was starting.
      if (!this.settle(take)) return;
      this.deps.log?.('stopped before anything was recorded');
      await this.stopVoiceFollow(take);
      this.endTake(take);
      this.dispatch({ type: 'STOP_ABORTED' });
      await this.dropVoiceFollowMark(take);
      if (!this.disposed) this.deps.onTakeAborted?.();
      // A camera error during the Voice Follow stop above found the take already settled: 'ready' on
      // a dead camera would accept Record and do nothing (as in the START_ABORTED path).
      if (this.cameraFailed) this.dispatch({ type: 'FAILED', error: 'camera_unavailable' });
      return;
    }
    await this.salvage(take);
  }

  private endedByInterruption(take: Take): boolean {
    if (this.deps.interruptionFinishesFile === false) return false;
    return take.interruptedAt != null && this.deps.now() - take.interruptedAt <= INTERRUPTION_ERROR_WINDOW_MS;
  }

  /** Recorder error or stop watchdog: register whatever reached the disk. */
  private async salvage(take: Take): Promise<void> {
    if (!this.settle(take)) return;
    // Watchdog or grace period: the recording ended at Stop, not when the timer fired.
    const finishedAt = take.stopRequestedAt ?? this.deps.now();
    const path = take.recorder?.filePath || take.plannedPath;
    this.deps.onFailure?.('recorder_error');
    if (this.deps.fileSize(path) > 0) {
      // Mid-take failure: the take was cut off. After the user's own Stop (watchdog, stopRecording
      // threw, or an error while stopping) it ended where the user chose; an interruption that
      // stopped it already set its notice.
      if (!take.notice && take.stopRequestedAt == null) take.notice = 'interrupted';
      this.dispatch({ type: 'RECORDING_FINISHED', filePath: path, at: finishedAt });
      await this.complete(take, path, finishedAt, true);
      return;
    }
    await this.stopVoiceFollow(take);
    await this.dropVoiceFollowMark(take);
    this.endTake(take);
    this.dispatch({ type: 'FAILED', error: this.unsavedTakeError(), partialFilePath: null });
  }

  /** A take ended with nothing saved: after a camera error the camera must be remounted, not retried. */
  private unsavedTakeError(): RecordingErrorCode {
    return this.cameraFailed ? 'camera_unavailable' : 'unknown';
  }

  private failUnsavedTake(): void {
    const error = this.unsavedTakeError();
    this.dispatch({ type: 'FAILED', error });
    this.deps.onFailure?.(error);
  }

  private async complete(take: Take, path: string, finishedAt: number, salvaged: boolean): Promise<void> {
    // Read before stopping: with separate audio the recognizer is the only microphone, so if it gave
    // up mid-take the sound ends there and the take screen must say so.
    const audioCutShort = take.opts.separateAudio && (take.voiceFollowFailed || take.opts.voiceFollow?.stoppedEarly?.() === true);
    const audio = await this.stopVoiceFollow(take);
    // No audio at all is reported by finalize as 'saved without sound'; this notice is for sound that stops.
    if (audioCutShort && audio.length > 0 && !take.notice) take.notice = 'audio_partial';
    const startedAt = take.startedAt ?? take.requestedAt;
    const durationMs = Math.max(0, finishedAt - startedAt);
    try {
      const result = await this.deps.finalize({
        filePath: path,
        scriptId: take.opts.scriptId,
        durationMs,
        recordingStartedAt: startedAt,
        separateAudio: take.opts.separateAudio ? audio : [],
        expectSeparateAudio: take.opts.separateAudio,
        status: salvaged ? 'recovered' : 'ready',
      });
      await this.useVoiceFollowTake(take);
      this.endTake(take);
      this.dispatch({ type: 'FINALIZED' });
      this.deps.onTakeCompleted?.(durationMs);
      if (!this.disposed) this.deps.onTakeSaved?.({ ...result, notice: take.notice, durationMs, salvaged });
    } catch (e) {
      // The file stays in the documents directory; orphan recovery registers it on next launch.
      this.deps.log?.('finalize failed', e);
      this.endTake(take);
      this.dispatch({ type: 'FAILED', error: 'write_failed', partialFilePath: path });
      this.deps.onFailure?.('write_failed');
    }
  }

  private async startVoiceFollow(take: Take, vf: VoiceFollowLike): Promise<void> {
    let ok = false;
    try {
      ok = await vf.start({ audioFilePrefix: audioPrefixFor(take.plannedPath), recordingStartedAt: take.startedAt ?? this.deps.now() });
    } catch (e) {
      // Voice Follow is best effort: the recording keeps running with manual scrolling.
      this.deps.log?.('voice follow start failed', e);
    }
    if (take.phase !== 'recording') {
      // The take ended while the recognizer was starting: make sure it does not keep the mic.
      if (ok) void vf.stop().catch(() => {});
      return;
    }
    // Not started: with separate audio the take has no sound at all.
    if (!ok) this.voiceFollowFailed();
    if (ok && !this.disposed) {
      take.voiceFollowUsage.marking = this.markVoiceFollowUsage(take);
      await take.voiceFollowUsage.marking;
    }
  }

  private async markVoiceFollowUsage(take: Take): Promise<void> {
    try {
      if ((await this.deps.onVoiceFollowStarted?.(takeKey(take.plannedPath))) === true) take.voiceFollowUsage.counted = true;
    } catch (e) {
      this.deps.log?.('voice follow usage update failed', e);
    }
    // The recognizer may have failed while the take was being marked.
    await this.refundVoiceFollowIfFailedStart(take);
  }

  /** Drops the mark of a take whose recognizer failed before hearing anything. */
  private async refundVoiceFollowIfFailedStart(take: Take): Promise<void> {
    if (!take.voiceFollowUsage.failedBeforeSpeech) return;
    await this.dropVoiceFollowMark(take);
  }

  private async dropVoiceFollowMark(take: Take): Promise<void> {
    const usage = take.voiceFollowUsage;
    if (!usage.counted || usage.refunded) return;
    usage.refunded = true;
    try {
      await this.deps.onVoiceFollowRefund?.(takeKey(take.plannedPath));
    } catch (e) {
      this.deps.log?.('voice follow usage refund failed', e);
    }
  }

  /** Uses the free take of a saved take (before FINALIZED, so the next start sees the new count). */
  private async useVoiceFollowTake(take: Take): Promise<void> {
    const usage = take.voiceFollowUsage;
    await usage.marking;
    if (!usage.counted || usage.refunded) return;
    try {
      await this.deps.onVoiceFollowTakeSaved?.(takeKey(take.plannedPath));
    } catch (e) {
      this.deps.log?.('voice follow usage update failed', e);
    }
  }

  private async stopVoiceFollow(take: Take): Promise<PersistedAudio[]> {
    const vf = take.opts.voiceFollow;
    if (!vf) return [];
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      const timeout = new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), this.timeouts.voiceFollowStopMs);
      });
      const audio = await Promise.race([vf.stop(), timeout]);
      if (audio) return audio;
      this.deps.log?.('voice follow stop timed out');
    } catch (e) {
      this.deps.log?.('voice follow stop failed', e);
    } finally {
      if (timer) clearTimeout(timer);
    }
    try {
      return vf.collectedAudio();
    } catch {
      return [];
    }
  }

  private endTake(take: Take): void {
    take.release();
    take.phase = 'settled';
    if (take.watchdog) clearTimeout(take.watchdog);
    take.watchdog = null;
    if (this.take === take) this.take = null;
  }
}

/** `/docs/recordings/take_1.mp4` → `file:///docs/recordings/take_1` (the recognizer wants a file URI). */
export function audioPrefixFor(videoPath: string): string {
  const uri = videoPath.startsWith('file://') ? videoPath : `file://${videoPath}`;
  return uri.replace(/\.(mp4|mov)$/i, '');
}
