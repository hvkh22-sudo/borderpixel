/**
 * Registers recording files that exist in the documents directory but are
 * unknown to the database (app killed while recording or finalizing). Files
 * are never deleted here — the user decides.
 *
 * Duplicate safety:
 * - single-flight: concurrent calls (React StrictMode runs effects twice,
 *   a remounted root) share one run;
 * - names are re-checked against what this run already registered;
 * - recordings.file_name is UNIQUE, so a take saved in the last instant resolves to its own row;
 * - when a raw take `X.mp4` and its muxed `X_av.mp4` are both orphaned (killed
 *   between moving the mux into place and deleting the raw file), only the
 *   muxed one — the complete take with audio — is registered. A muxed file
 *   only ever appears in the recordings directory once complete (see
 *   finalizeTake), so it is never a partial write.
 */
import type { RecordingStatusRow } from '../../storage/repositories';

export interface OrphanFile {
  name: string;
  uri: string;
}

export interface OrphanVideoInfo {
  durationMs: number;
  width: number;
  height: number;
  /** False for a video-only file (a Voice Follow take killed before its audio was merged). */
  hasAudio?: boolean;
}

export interface OrphanRecoveryDeps {
  knownFileNames(): Promise<ReadonlySet<string>>;
  findOrphans(known: ReadonlySet<string>): OrphanFile[];
  /** Whether the file is still there (Delete all may remove it while recovery runs). */
  fileExists(uri: string): boolean;
  /** Best effort; null when the file cannot be read (e.g. cut off mid-write). */
  videoInfo(uri: string): Promise<OrphanVideoInfo | null>;
  /** When the file was written, in ms since epoch (creation, else modification time); null if unknown. */
  fileTime(uri: string): number | null;
  /** Defaults to Date.now. */
  now?(): number;
  /** Resolves to the take registered for the file: an existing one if the file was already known. */
  add(rec: {
    scriptId: null;
    fileName: string;
    durationMs: number;
    width: number | null;
    height: number | null;
    status: RecordingStatusRow;
    audioMissing?: boolean;
    /** Omitted when the file time is unknown: add() dates the take now. */
    createdAt?: number;
  }): Promise<RecoveredRow>;
}

/**
 * Takes currently being recorded or finalized in this process, by file stem
 * (`take_X` covers `take_X.mp4`, `take_X_av.mp4`, `take_X_audio_0.wav`). Recovery
 * runs after first paint and may overlap a live take; those files are not orphans.
 */
const activeStems = new Map<string, number>();

const stemOf = (pathOrName: string) => (pathOrName.split('/').pop() ?? pathOrName).replace(/\.[^.]+$/, '');

/** Marks a take's file as in progress; call the returned function once it is registered or abandoned. */
export function markRecordingActive(pathOrName: string): () => void {
  const stem = stemOf(pathOrName);
  activeStems.set(stem, (activeStems.get(stem) ?? 0) + 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const n = (activeStems.get(stem) ?? 1) - 1;
    if (n > 0) activeStems.set(stem, n);
    else activeStems.delete(stem);
  };
}

const belongsTo = (name: string, stems: Iterable<string>) => {
  for (const stem of stems) if (name === stem || name.startsWith(`${stem}.`) || name.startsWith(`${stem}_`)) return true;
  return false;
};

export function isRecordingActive(name: string): boolean {
  return belongsTo(name, activeStems.keys());
}

/** True while any take is being recorded or finalized. */
export function isAnyRecordingActive(): boolean {
  return activeStems.size > 0;
}

/** The part of the stored take that add() resolves to which recovery reads. */
export interface RecoveredRow {
  id: string;
  status: RecordingStatusRow;
  scriptId: string | null;
}

/** A row add() resolved to that recovery did not write (it writes status 'recovered' with no script). */
function isOtherTake(row: RecoveredRow): boolean {
  return row.status !== 'recovered' || row.scriptId != null;
}

/**
 * The take's date: its file's time, never later than now (a changed clock). Undefined when the time is
 * missing or unusable, so add() dates it now.
 */
function recordedAt(deps: OrphanRecoveryDeps, uri: string): number | undefined {
  let t: number | null;
  try {
    t = deps.fileTime(uri);
  } catch {
    return undefined;
  }
  if (typeof t !== 'number' || !Number.isFinite(t) || t <= 0) return undefined;
  return Math.min(t, (deps.now ?? Date.now)());
}

let inFlight: Promise<string[]> | null = null;

/** Resolves to the ids of the takes this run registered (Home's card shows those that still exist). */
export function recoverOrphanRecordings(deps: OrphanRecoveryDeps): Promise<string[]> {
  if (!inFlight) {
    inFlight = run(deps).finally(() => {
      inFlight = null;
    });
  }
  return inFlight;
}

/**
 * Resolves once the run in flight (if any) has settled, whatever its outcome. Delete all awaits it so
 * a launch recovery cannot register a take after the wipe.
 */
export function waitForOrphanRecovery(): Promise<void> {
  if (!inFlight) return Promise.resolve();
  return inFlight.then(
    () => undefined,
    () => undefined,
  );
}

/** False only when the file is known to be gone: a failed check still registers it (the user decides). */
function stillThere(deps: OrphanRecoveryDeps, uri: string): boolean {
  try {
    return deps.fileExists(uri);
  } catch {
    return true;
  }
}

async function run(deps: OrphanRecoveryDeps): Promise<string[]> {
  // Taken before the DB read: a take that is registered and released while the names
  // are being read is still skipped.
  const activeBefore = [...activeStems.keys()];
  const known = new Set(await deps.knownFileNames());
  const orphans = deps.findOrphans(known);
  const names = new Set(orphans.map((o) => o.name));
  const recovered: string[] = [];
  for (const f of orphans) {
    if (known.has(f.name) || belongsTo(f.name, activeBefore) || isRecordingActive(f.name)) continue;
    const muxed = f.name.replace(/\.(mov|mp4)$/i, '_av.mp4');
    if (muxed !== f.name && (names.has(muxed) || known.has(muxed))) continue;
    // Register even unreadable files so the user decides what to do with them.
    const info = await deps.videoInfo(f.uri).catch(() => null);
    if (isRecordingActive(f.name)) continue;
    // Deleted while its metadata was read (Delete all): no take for a file that is gone.
    if (!stillThere(deps, f.uri)) continue;
    // A take that finished while this loop ran is registered by its own save: re-read right before
    // adding (cheap, and skips the insert in the common case).
    if ((await deps.knownFileNames()).has(f.name)) continue;
    const saved = await deps.add({
      scriptId: null,
      fileName: f.name,
      durationMs: Math.round(info?.durationMs ?? 0),
      width: info?.width ?? null,
      height: info?.height ?? null,
      status: 'recovered',
      // A Voice Follow take killed before its audio was merged is video-only: say so on the take
      // instead of presenting a silent video as a normal recording.
      audioMissing: info?.hasAudio === false ? true : undefined,
      // Dated when it was recorded, not when the app next started.
      createdAt: recordedAt(deps, f.uri),
    });
    known.add(f.name);
    // file_name is UNIQUE: if the take's own save still won the race, add() resolved to that take.
    if (isOtherTake(saved)) continue;
    recovered.push(saved.id);
  }
  return recovered;
}
