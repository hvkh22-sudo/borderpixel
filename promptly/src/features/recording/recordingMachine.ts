/**
 * Recording lifecycle as an explicit state machine. The camera screen
 * dispatches events; native callbacks are mapped to events. Illegal
 * transitions (double-tap Record, repeated Stop) are ignored, never thrown.
 */

export type RecordingStatus =
  | 'idle'
  | 'preparing'
  | 'ready'
  | 'countdown'
  /** Recorder is being created/started; Stop is queued until it runs. */
  | 'starting'
  | 'recording'
  | 'stopping'
  | 'finalizing'
  | 'previewable'
  | 'recoverableFailure'
  | 'unrecoverableFailure';

export type RecordingErrorCode =
  | 'permission_denied'
  | 'camera_unavailable'
  | 'microphone_unavailable'
  | 'low_storage'
  | 'write_failed'
  | 'interrupted'
  | 'unknown';

export interface RecordingState {
  status: RecordingStatus;
  /** Monotonic id of the current take; increments on every start. */
  takeId: number;
  startedAt: number | null;
  filePath: string | null;
  durationMs: number;
  error: RecordingErrorCode | null;
  /** A partially written file that may be salvageable after a failure. */
  partialFilePath: string | null;
}

export type RecordingEvent =
  | { type: 'PREPARE' }
  | { type: 'CAMERA_READY' }
  | { type: 'START_COUNTDOWN' }
  | { type: 'CANCEL_COUNTDOWN' }
  | { type: 'START_REQUESTED' }
  /** Start was abandoned before any frame was recorded (stop/unmount while creating the recorder). */
  | { type: 'START_ABORTED' }
  | { type: 'RECORDING_STARTED'; at: number }
  | { type: 'STOP' }
  /** The user's Stop ended the take before anything was written (Android: no valid data, no file). */
  | { type: 'STOP_ABORTED' }
  | { type: 'RECORDING_FINISHED'; filePath: string; at: number }
  | { type: 'FINALIZED' }
  | { type: 'FAILED'; error: RecordingErrorCode; partialFilePath?: string | null }
  | { type: 'RETRY' }
  | { type: 'DISCARD' };

export const INITIAL_RECORDING_STATE: RecordingState = {
  status: 'idle',
  takeId: 0,
  startedAt: null,
  filePath: null,
  durationMs: 0,
  error: null,
  partialFilePath: null,
};

const UNRECOVERABLE: ReadonlySet<RecordingErrorCode> = new Set(['permission_denied', 'camera_unavailable']);

export function recordingReducer(state: RecordingState, event: RecordingEvent): RecordingState {
  switch (event.type) {
    case 'PREPARE':
      if (state.status === 'idle' || state.status === 'recoverableFailure' || state.status === 'unrecoverableFailure') {
        return { ...INITIAL_RECORDING_STATE, takeId: state.takeId, status: 'preparing' };
      }
      return state;
    case 'CAMERA_READY':
      return state.status === 'preparing' ? { ...state, status: 'ready' } : state;
    case 'START_COUNTDOWN':
      return state.status === 'ready' ? { ...state, status: 'countdown' } : state;
    case 'CANCEL_COUNTDOWN':
      return state.status === 'countdown' ? { ...state, status: 'ready' } : state;
    case 'START_REQUESTED':
      return state.status === 'ready' || state.status === 'countdown' ? { ...state, status: 'starting' } : state;
    case 'START_ABORTED':
      return state.status === 'starting' ? { ...state, status: 'ready' } : state;
    case 'RECORDING_STARTED':
      if (state.status !== 'countdown' && state.status !== 'ready' && state.status !== 'starting') return state;
      return { ...state, status: 'recording', takeId: state.takeId + 1, startedAt: event.at, error: null };
    case 'STOP':
      return state.status === 'recording' ? { ...state, status: 'stopping' } : state;
    case 'STOP_ABORTED':
      return state.status === 'stopping' ? { ...state, status: 'ready', startedAt: null } : state;
    case 'RECORDING_FINISHED':
      // 'starting': a recorder can finish before its start promise resolved (instant size limit).
      if (state.status !== 'recording' && state.status !== 'stopping' && state.status !== 'starting') return state;
      return {
        ...state,
        status: 'finalizing',
        filePath: event.filePath,
        durationMs: state.startedAt != null ? Math.max(0, event.at - state.startedAt) : 0,
      };
    case 'FINALIZED':
      return state.status === 'finalizing' ? { ...state, status: 'previewable' } : state;
    case 'FAILED': {
      if (state.status === 'idle' || state.status === 'previewable') return state;
      return {
        ...state,
        status: UNRECOVERABLE.has(event.error) ? 'unrecoverableFailure' : 'recoverableFailure',
        error: event.error,
        partialFilePath: event.partialFilePath ?? state.partialFilePath,
      };
    }
    case 'RETRY':
      if (state.status === 'previewable' || state.status === 'recoverableFailure') {
        return { ...INITIAL_RECORDING_STATE, takeId: state.takeId, status: 'preparing' };
      }
      return state;
    case 'DISCARD':
      return { ...INITIAL_RECORDING_STATE, takeId: state.takeId };
    default:
      return state;
  }
}

export function isBusy(status: RecordingStatus): boolean {
  return status === 'recording' || status === 'stopping' || status === 'finalizing' || status === 'countdown' || status === 'starting';
}

/** Minimum free bytes before allowing a new take (~2 min of 1080p at ~17 Mbps). */
export const MIN_FREE_BYTES_TO_RECORD = 300 * 1024 * 1024;

export function estimateBytesPerSecond(bitRate = 17_000_000, audioBitRate = 128_000): number {
  return (bitRate + audioBitRate) / 8;
}

/** Bytes kept free for the OS, the database and the Android audio mux when a take hits the size limit. */
export const RECORDING_HEADROOM_BYTES = 150 * 1024 * 1024;

/**
 * File-size limit for a new recorder: the take finalizes normally (reason
 * 'max-file-size-reached') before the disk is full. `undefined` when free
 * space is unknown — iOS converts the limit with Int64(Double), which traps
 * on Infinity/NaN. `separateAudio` (Android Voice Follow, or iOS with the
 * `separate` strategy): the audio mux
 * writes a second copy of the video before the raw take is deleted, so the
 * take may use only half of the space.
 */
export function recorderMaxFileSize(freeBytes: number, separateAudio = false): number | undefined {
  if (!Number.isFinite(freeBytes) || freeBytes <= 0) return undefined;
  const usable = freeBytes - RECORDING_HEADROOM_BYTES;
  return Math.floor(Math.max(50 * 1024 * 1024, separateAudio ? usable / 2 : usable));
}

/** Seconds a new take can record before its size limit; 0 when start() would refuse it. */
export function remainingRecordSeconds(
  freeBytes: number,
  { separateAudio = false, bytesPerSecond = estimateBytesPerSecond() }: { separateAudio?: boolean; bytesPerSecond?: number } = {},
): number {
  // Unknown free space (availableBytes() gives Infinity when the query fails): start() allows the
  // take, so no low-storage banner either.
  if (Number.isNaN(freeBytes) || freeBytes === Number.POSITIVE_INFINITY) return Number.POSITIVE_INFINITY;
  if (!(freeBytes >= MIN_FREE_BYTES_TO_RECORD)) return 0;
  return Math.max(0, Math.floor((recorderMaxFileSize(freeBytes, separateAudio) ?? 0) / bytesPerSecond));
}
