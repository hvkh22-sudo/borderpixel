/**
 * Media file management. Recordings are user content and live in the
 * documents directory (never the cache, which the OS may purge). Exports are
 * temporary and live in the cache.
 */
import { requireOptionalNativeModule } from 'expo';
import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

import type { PromptlyMediaNativeModule } from '../../modules/promptly-media';

export function recordingsDir(): Directory {
  const dir = new Directory(Paths.document, 'recordings');
  if (!dir.exists) dir.create({ intermediates: true });
  return dir;
}

export function exportsDir(): Directory {
  const dir = new Directory(Paths.cache, 'exports');
  if (!dir.exists) dir.create({ intermediates: true });
  return dir;
}

export function recordingFile(fileName: string): File {
  return new File(recordingsDir(), fileName);
}

/**
 * Filesystem path for a new take. The recorder writes straight into the
 * documents directory (not the OS temp dir) so a take survives the app being
 * killed mid-recording and is picked up by orphan recovery on next launch.
 */
export function recordingPathFor(fileName: string): string {
  return toFsPath(recordingFile(fileName).uri);
}

/** True when `path` is the recordings directory or anything under it (where only finished takes live). */
export function isInsideRecordings(path: string): boolean {
  const dir = toFsPath(recordingsDir().uri).replace(/\/+$/, '');
  const p = toFsPath(path).replace(/\/+$/, '');
  return p === dir || p.startsWith(`${dir}/`);
}

/** The file name when `path` is directly inside the recordings directory, else null. */
export function recordingNameIfInside(path: string): string | null {
  const dir = toFsPath(recordingsDir().uri).replace(/\/+$/, '');
  const p = toFsPath(path);
  if (!p.startsWith(`${dir}/`)) return null;
  const name = p.slice(dir.length + 1);
  return name && !name.includes('/') ? name : null;
}

/** Size in bytes of a file, 0 when it does not exist or cannot be read. */
export function fileSizeAt(path: string): number {
  try {
    const f = new File(toFileUri(path));
    return f.exists ? (f.info().size ?? 0) : 0;
  } catch {
    return 0;
  }
}

/**
 * Scratch location for derived files (the Android audio mux). Kept out of the
 * recordings directory so a half-written output is never mistaken for a take
 * by orphan recovery; moved into place only once complete.
 */
export function scratchFile(fileName: string): File {
  const dir = scratchDir();
  if (!dir.exists) dir.create({ intermediates: true });
  return new File(dir, fileName);
}

function scratchDir(): Directory {
  return new Directory(Paths.cache, 'scratch');
}

/** VisionCamera wants a plain filesystem path, not a file:// URI. */
export function toFsPath(uri: string): string {
  return uri.startsWith('file://') ? decodeURIComponent(uri.slice('file://'.length)) : uri;
}

export function toFileUri(path: string): string {
  return path.startsWith('file://') ? path : `file://${path}`;
}

const isByteCount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

/**
 * iOS: the volume's capacity for important (user-started) work, from the local PromptlyMedia module,
 * or null when unknown (Android, builds older than the function, a failed query). Looked up here,
 * not through nativeMedia.ts, which imports this file.
 */
function importantUsageBytes(): number | null {
  try {
    const m = requireOptionalNativeModule<PromptlyMediaNativeModule>('PromptlyMedia');
    if (!m || typeof m.availableCapacityForImportantUsage !== 'function') return null;
    const v: unknown = m.availableCapacityForImportantUsage();
    return isByteCount(v) ? v : null;
  } catch {
    return null;
  }
}

/**
 * Free bytes on the app's volume, or Infinity when unknown. On iOS, availableDiskSpace is
 * systemFreeSize, which leaves out purgeable space the OS frees on demand, so it can read far below
 * what a recording may use; the native important-usage capacity is preferred when known. iOS types
 * availableDiskSpace as Int64? and returns nil (null here) when the query fails; callers compare the
 * result with numbers, so anything but a finite non-negative number must read as unknown, not as 0.
 */
export function availableBytes(): number {
  const important = importantUsageBytes();
  if (important != null) return important;
  try {
    const v: unknown = Paths.availableDiskSpace;
    return isByteCount(v) ? v : Number.POSITIVE_INFINITY;
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

/**
 * Move a finished take from wherever the recorder wrote it into the
 * recordings directory. Copy-then-delete so a failure never loses the take.
 */
export async function adoptRecording(sourcePath: string, fileName: string): Promise<File> {
  const src = new File(toFileUri(sourcePath));
  const dest = recordingFile(fileName);
  if (src.uri === dest.uri) return dest;
  await src.copy(dest);
  if (dest.exists && (dest.info().size ?? 0) > 0) {
    try {
      src.delete();
    } catch {
      // Leaving a temp copy behind is harmless; losing the take is not.
    }
  }
  return dest;
}

/**
 * True when `name` is a kept separate-audio sidecar of the take stored as `takeFileName`
 * (`X.mp4` -> `X_audio_0.wav`, written by finalizeTake when the mux fails). Exact match on
 * the take's stem, so another take's files never match.
 */
export function isAudioSidecarOf(takeFileName: string, name: string): boolean {
  const stem = takeFileName.replace(/\.(mov|mp4)$/i, '');
  if (stem === takeFileName) return false;
  // The timing file of those WAVs (`X_audio.json`) belongs to the take too.
  if (name === `${stem}_audio.json`) return true;
  if (!name.startsWith(`${stem}_audio_`)) return false;
  return /^\d+\.wav$/i.test(name.slice(stem.length + '_audio_'.length));
}

/**
 * User-initiated delete of a take: the video, then its kept audio sidecars. The video goes
 * first (and throws on failure) so a failed delete never strips the audio of a surviving take.
 */
export function deleteRecordingFile(fileName: string): void {
  const f = recordingFile(fileName);
  if (f.exists) f.delete();
  // A muxed take `X_av.mp4` may still have its video-only original `X.mp4` (app killed between the
  // move and the cleanup) and the kept WAVs `X_audio_N.wav`: they belong to this take too, or the
  // original would be recovered as a new take on the next launch.
  const original = /_av\.mp4$/i.test(fileName) ? fileName.replace(/_av\.mp4$/i, '') : null;
  // Likewise a raw take `X.mp4` may have a merged `X_av.mp4` from a Restore sound interrupted before
  // the database switched to it; left behind, it would be recovered as a new take.
  const merged = original == null ? fileName.replace(/\.(mov|mp4)$/i, '_av.mp4') : null;
  for (const entry of recordingsDir().list()) {
    if (!(entry instanceof File)) continue;
    const isOriginal = original != null && (entry.name === `${original}.mp4` || entry.name === `${original}.mov`);
    const isMerged = merged != null && merged !== fileName && entry.name === merged;
    if (!isOriginal && !isMerged && !isAudioSidecarOf(fileName, entry.name) && !(original && isAudioSidecarOf(`${original}.mp4`, entry.name))) continue;
    try {
      entry.delete();
    } catch {
      // A leftover sidecar is harmless: orphan recovery only registers videos.
    }
  }
}

/**
 * Finds recording files that exist on disk but are unknown to the database
 * (app was killed while finalizing). They are offered for recovery, never
 * deleted automatically.
 */
export function findOrphanRecordings(known: ReadonlySet<string>): File[] {
  return recordingsDir()
    .list()
    .filter((e): e is File => e instanceof File)
    .filter((f) => /\.(mov|mp4)$/i.test(f.name) && !known.has(f.name) && sizeOrZero(f) > 0)
    // X_av.mp4 next to a registered X.mp4/.mov is a Restore sound that was interrupted before the
    // database switched to it: the take is already listed (as X), so it is not a second take.
    .filter((f) => {
      const raw = /^(.*)_av\.mp4$/i.exec(f.name)?.[1];
      return !raw || !(known.has(`${raw}.mp4`) || known.has(`${raw}.mov`));
    });
}

/** Whether a file exists at `uri`. */
export function fileExistsAt(uri: string): boolean {
  return new File(uri).exists;
}

/**
 * When a file was written, in ms since epoch: its creation time, else its modification time (no
 * creation time before Android API 26). Null when neither can be read.
 */
export function fileTimeMs(uri: string): number | null {
  try {
    const { creationTime, modificationTime } = new File(uri).info();
    // A zero creation time means "not recorded" on some file systems: use the modification time.
    if (typeof creationTime === 'number' && creationTime > 0) return creationTime;
    return typeof modificationTime === 'number' && modificationTime > 0 ? modificationTime : null;
  } catch {
    return null;
  }
}

/**
 * iOS: the document picker opens files "as a copy", so the system puts its own copy of every
 * imported script or backup in tmp/<bundle-id>-Inbox before expo-document-picker copies it again
 * into Caches/DocumentPicker (the only uri it returns). That first copy holds the file in plain
 * text and is never removed by the picker. tmp is the sibling of Documents in the app container.
 * Empties only folders named `*-Inbox` (they only ever hold picker copies), never anything else
 * in tmp. Android has no such copy: no-op. Best effort per entry; returns how many could not be
 * deleted. Never throws.
 */
export function cleanImportInbox(): number {
  if (Platform.OS !== 'ios') return 0;
  let failed = 0;
  try {
    const tmp = new Directory(Paths.document.parentDirectory, 'tmp');
    if (!tmp.exists) return 0;
    for (const inbox of tmp.list()) {
      if (!(inbox instanceof Directory) || !inbox.name.endsWith('-Inbox')) continue;
      for (const entry of inbox.list()) {
        try {
          entry.delete();
        } catch {
          failed++;
        }
      }
    }
  } catch {
    failed++; // tmp could not be listed: report it, the next import or wipe retries
  }
  return failed;
}

/** The raw mic stream of expo-speech-recognition's Android recorder (ExpoAudioRecorder). */
const RECOGNIZER_PCM = /^temp_[0-9a-f-]+\.pcm$/i;

/**
 * Android Voice Follow: expo-speech-recognition's recorder streams raw mic audio to
 * `<cache>/temp_<uuid>.pcm` and deletes it only when the recognizer stops, so an app killed mid-take
 * leaves the user's voice in the cache root. Only top-level files with exactly that name go; nothing
 * else in the cache, and never the recordings directory. `keep` spares a file (it may throw).
 * iOS has no such file: no-op. Best effort per file; returns how many could not be deleted.
 */
function deleteRecognizerPcm(keep: (f: File) => boolean): number {
  if (Platform.OS !== 'android') return 0;
  let entries: (File | Directory)[];
  try {
    const cache = new Directory(Paths.cache);
    if (!cache.exists) return 0;
    entries = cache.list();
  } catch {
    return 1; // the cache could not be listed: report it, the next launch or wipe retries
  }
  let failed = 0;
  for (const entry of entries) {
    if (!(entry instanceof File) || !RECOGNIZER_PCM.test(entry.name)) continue;
    try {
      if (!keep(entry)) entry.delete();
    } catch {
      failed++;
    }
  }
  return failed;
}

/**
 * "Delete all my data" (user-initiated): every file the app keeps — recordings and their sidecars,
 * export copies, scratch files, imported-backup copies (the picker's cache copy and, on iOS, the
 * system's Inbox copy) and, on Android, the recognizer's raw audio left by an interrupted take. No
 * take runs during Delete all. Best effort per file; returns how many could not be deleted.
 */
export function wipeLocalFiles(): number {
  let failed = cleanImportInbox() + deleteRecognizerPcm(() => false);
  const dirs = [recordingsDir(), exportsDir(), scratchDir(), new Directory(Paths.cache, 'DocumentPicker')];
  for (const dir of dirs) {
    if (!dir.exists) continue;
    for (const entry of dir.list()) {
      try {
        entry.delete();
      } catch {
        failed++;
      }
    }
  }
  return failed;
}

/** Size of a listed file, 0 when it cannot be read: one unreadable entry must not abort a whole scan. */
function sizeOrZero(f: File): number {
  try {
    return f.info().size ?? 0;
  } catch {
    return 0;
  }
}

/** A plain-text scripts backup (`backupFileName` in storage/backup.ts): it holds every script. */
const SCRIPTS_BACKUP_NAME = /^camfident-scripts-.*\.json$/i;
/** When this app session started: a copy written since then may still be open in a share sheet. */
const SESSION_START = Date.now();

/**
 * Only disposable export copies are cleaned; recordings are never touched. Copies older than
 * `olderThanMs` go, and so does a scripts backup of any age written before this session started
 * (one shared in this session is kept until the next launch). Best effort per file: an unreadable
 * or locked one is skipped.
 */
export function cleanExports(olderThanMs: number, now = Date.now(), sessionStart = SESSION_START): void {
  for (const entry of exportsDir().list()) {
    if (!(entry instanceof File)) continue;
    try {
      const mod = entry.info().modificationTime ?? now;
      const stale = now - mod > olderThanMs || (SCRIPTS_BACKUP_NAME.test(entry.name) && mod < sessionStart);
      if (stale) entry.delete();
    } catch {
      // Left for the next launch.
    }
  }
}

/**
 * Launch clean-up of scratch (muxed outputs before they are moved into place): a partial output left
 * by an app killed mid-mux is never needed, as its take keeps the video-only original and the WAVs
 * (in the recordings directory, which this never touches). Only files last written before this
 * session started and older than `olderThanMs` go: a mux or Restore sound running now writes its
 * output after the session started, and the age guards against a changed clock. Files of a take
 * `isActive` reports as being recorded or finalized are kept, as are files with no readable time.
 * Best effort per file: an unreadable or locked one is left for the next launch.
 */
export function cleanScratch(
  olderThanMs: number,
  isActive: (name: string) => boolean = () => false,
  now = Date.now(),
  sessionStart = SESSION_START,
): void {
  const dir = scratchDir();
  if (!dir.exists) return;
  for (const entry of dir.list()) {
    if (!(entry instanceof File) || isActive(entry.name)) continue;
    try {
      const mod = entry.info().modificationTime;
      if (typeof mod !== 'number' || !(mod > 0)) continue;
      if (mod < sessionStart && now - mod > olderThanMs) entry.delete();
    } catch {
      // Left for the next launch.
    }
  }
}

/**
 * Launch clean-up of the Android recognizer's raw audio (`<cache>/temp_<uuid>.pcm`) left by an app
 * killed mid-take: that stream is only the recognizer's working copy, which the app never reads (a
 * take's audio is the WAV the recognizer writes into the recordings directory, never touched here).
 * Same guard as cleanScratch: only files last written before this session started and older than
 * `olderThanMs` go (a recorder running now keeps writing its file), files with no readable time are
 * kept, and nothing goes while `isBusy` reports a take being recorded or finalized. iOS: no-op. Best
 * effort per file.
 */
export function cleanRecognizerPcm(
  olderThanMs: number,
  isBusy: () => boolean = () => false,
  now = Date.now(),
  sessionStart = SESSION_START,
): void {
  if (isBusy()) return;
  deleteRecognizerPcm((f) => {
    const mod = f.info().modificationTime;
    if (typeof mod !== 'number' || !(mod > 0)) return true;
    return !(mod < sessionStart && now - mod > olderThanMs);
  });
}
