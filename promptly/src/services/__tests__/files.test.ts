/* Take deletion removes the take's kept audio sidecars and nothing else; recovery, export clean-up
 * and the "Delete all" wipe survive a single unreadable file; recordings are never auto-deleted. */
import {
  adoptRecording,
  availableBytes,
  cleanExports,
  cleanImportInbox,
  cleanRecognizerPcm,
  cleanScratch,
  deleteRecordingFile,
  fileSizeAt,
  fileTimeMs,
  findOrphanRecordings,
  isAudioSidecarOf,
  isInsideRecordings,
  recordingNameIfInside,
  recordingPathFor,
  scratchFile,
  toFsPath,
  wipeLocalFiles,
} from '../files';
import { backupFileName } from '../../storage/backup';

const mockFs = new Map<string, number>(); // uri -> size
const mockMtime = new Map<string, number>(); // uri -> modificationTime
const mockCtime = new Map<string, number | null>(); // uri -> creationTime
const mockInfoThrows = new Set<string>();
const mockDeleteThrows = new Set<string>();
const mockCopy: { size: number | null } = { size: null }; // null = copy keeps the source size
const mockDisk: { free: number | null | undefined | (() => number) } = { free: 0 };
// The local PromptlyMedia module: null = not in this build; the iOS function may be absent (Android, old build).
const mockNative: { module: { availableCapacityForImportantUsage?: () => unknown } | null } = { module: null };
const mockPlatform = { OS: 'ios' };

jest.mock('react-native', () => ({
  Platform: {
    get OS() {
      return mockPlatform.OS;
    },
  },
}));

jest.mock('expo', () => ({
  requireOptionalNativeModule: (name: string) => (name === 'PromptlyMedia' ? mockNative.module : null),
}));

jest.mock('expo-file-system', () => {
  const join = (base: string, name: string) => `${base.replace(/\/$/, '')}/${name}`;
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
      return this.uri.split('/').pop() ?? '';
    }
    info() {
      if (mockInfoThrows.has(this.uri)) throw new Error('EACCES');
      return { size: mockFs.get(this.uri), modificationTime: mockMtime.get(this.uri), creationTime: mockCtime.get(this.uri) };
    }
    delete() {
      if (mockDeleteThrows.has(this.uri)) throw new Error('EPERM');
      mockFs.delete(this.uri);
    }
    async copy(dest: { uri: string }) {
      mockFs.set(dest.uri, mockCopy.size ?? mockFs.get(this.uri) ?? 0);
    }
  }
  class Directory {
    uri: string;
    constructor(parent: { uri: string } | string, name?: string) {
      const base = typeof parent === 'string' ? parent : parent.uri;
      this.uri = `${name ? join(base, name) : base.replace(/\/$/, '')}/`;
    }
    exists = true;
    create() {}
    get name() {
      return this.uri.replace(/\/$/, '').split('/').pop() ?? '';
    }
    get parentDirectory() {
      const u = this.uri.replace(/\/$/, '');
      return new Directory(u.slice(0, u.lastIndexOf('/') + 1));
    }
    delete() {
      for (const u of [...mockFs.keys()]) if (u.startsWith(this.uri)) mockFs.delete(u);
    }
    list() {
      const children = new Set<string>();
      for (const u of mockFs.keys()) {
        if (!u.startsWith(this.uri)) continue;
        const rest = u.slice(this.uri.length);
        const slash = rest.indexOf('/');
        children.add(slash < 0 ? rest : rest.slice(0, slash + 1));
      }
      return [...children].map((c) => (c.endsWith('/') ? new Directory(this.uri + c) : new File(this.uri + c)));
    }
  }
  const Paths = {
    document: new Directory('file:///docs'),
    cache: new Directory('file:///cache'),
    get availableDiskSpace() {
      return typeof mockDisk.free === 'function' ? mockDisk.free() : mockDisk.free;
    },
  };
  return { File, Directory, Paths };
});

const dir = 'file:///docs/recordings/';
const names = () => [...mockFs.keys()].map((u) => u.slice(dir.length)).sort();

beforeEach(() => {
  mockFs.clear();
  mockMtime.clear();
  mockCtime.clear();
  mockInfoThrows.clear();
  mockDeleteThrows.clear();
  mockCopy.size = null;
  mockDisk.free = 0;
  mockNative.module = null;
  mockPlatform.OS = 'ios';
});

test('isInsideRecordings covers the folder and everything under it, with or without the file:// scheme', () => {
  expect(isInsideRecordings('file:///docs/recordings/take_1.mp4')).toBe(true);
  expect(isInsideRecordings('/docs/recordings/take_1.mp4')).toBe(true);
  expect(isInsideRecordings('file:///docs/recordings/')).toBe(true);
  expect(isInsideRecordings('file:///docs/recordings/sub/x.mp4')).toBe(true);
  expect(isInsideRecordings('file:///docs/recordings-old/x.mp4')).toBe(false);
  expect(isInsideRecordings('file:///cache/scratch/take_1_av.mp4')).toBe(false);
});

test('isAudioSidecarOf matches only the exact take stem', () => {
  expect(isAudioSidecarOf('take_1.mp4', 'take_1_audio_0.wav')).toBe(true);
  expect(isAudioSidecarOf('take_1.mov', 'take_1_audio_12.wav')).toBe(true);
  expect(isAudioSidecarOf('take_1.mp4', 'take_10_audio_0.wav')).toBe(false);
  expect(isAudioSidecarOf('take_1.mp4', 'take_1_av.mp4')).toBe(false);
  expect(isAudioSidecarOf('take_1.mp4', 'take_1_audio_x.wav')).toBe(false);
  expect(isAudioSidecarOf('take_1.mp4', 'take_1_audio_0.wav.bak')).toBe(false);
  expect(isAudioSidecarOf('take_1', 'take_1_audio_0.wav')).toBe(false);
});

test('deleting a take removes its sidecar WAVs and leaves other takes untouched', () => {
  for (const n of [
    'take_1.mp4',
    'take_1_audio_0.wav',
    'take_1_audio_1.wav',
    'take_10.mp4',
    'take_10_audio_0.wav',
    'take_2.mp4',
    'take_2_audio_0.wav',
  ]) {
    mockFs.set(dir + n, 100);
  }
  deleteRecordingFile('take_1.mp4');
  expect(names()).toEqual(['take_10.mp4', 'take_10_audio_0.wav', 'take_2.mp4', 'take_2_audio_0.wav']);
});

test('orphan recovery never sees sidecar WAVs, before or after a delete', () => {
  mockFs.set(dir + 'take_1_audio_0.wav', 100);
  mockFs.set(dir + 'take_2.mp4', 100);
  mockFs.set(dir + 'take_2_audio_0.wav', 100);
  expect(findOrphanRecordings(new Set()).map((f) => f.name)).toEqual(['take_2.mp4']);
  deleteRecordingFile('take_2.mp4');
  expect(findOrphanRecordings(new Set())).toEqual([]);
  expect(names()).toEqual(['take_1_audio_0.wav']);
});

test('fileTimeMs prefers the creation time, falls back to the modification time, and is null when unreadable', () => {
  mockFs.set(dir + 'a.mp4', 100);
  mockCtime.set(dir + 'a.mp4', 1_000);
  mockMtime.set(dir + 'a.mp4', 2_000);
  expect(fileTimeMs(dir + 'a.mp4')).toBe(1_000);
  // Android before API 26 has no creation time.
  mockFs.set(dir + 'b.mp4', 100);
  mockCtime.set(dir + 'b.mp4', null);
  mockMtime.set(dir + 'b.mp4', 2_000);
  expect(fileTimeMs(dir + 'b.mp4')).toBe(2_000);
  mockFs.set(dir + 'c.mp4', 100);
  expect(fileTimeMs(dir + 'c.mp4')).toBeNull();
  mockInfoThrows.add(dir + 'a.mp4');
  expect(fileTimeMs(dir + 'a.mp4')).toBeNull();
});

test('deleting a muxed take also removes its leftover original and WAVs, nothing else', () => {
  for (const n of ['take_3_av.mp4', 'take_3.mp4', 'take_3_audio_0.wav', 'take_30.mp4', 'take_3_x.mp4']) mockFs.set(dir + n, 100);
  deleteRecordingFile('take_3_av.mp4');
  expect(names()).toEqual(['take_30.mp4', 'take_3_x.mp4']);
  // The original no longer comes back as a "recovered" take.
  expect(findOrphanRecordings(new Set(['take_30.mp4', 'take_3_x.mp4']))).toEqual([]);
});

test('deleting a take also removes a merged file left by an interrupted Restore sound', () => {
  for (const n of ['take_5.mp4', 'take_5_av.mp4', 'take_5_audio_0.wav', 'take_5_audio.json', 'take_50_av.mp4']) mockFs.set(dir + n, 100);
  deleteRecordingFile('take_5.mp4');
  expect(names()).toEqual(['take_50_av.mp4']);
  // The deleted take does not come back as a "recovered" one on the next launch.
  expect(findOrphanRecordings(new Set(['take_50_av.mp4']))).toEqual([]);
});

test('an interrupted Restore sound (X_av.mp4 next to a registered X) is not a second take', () => {
  for (const n of ['take_5.mp4', 'take_5_av.mp4', 'take_6_av.mp4', 'take_7.mov', 'take_7_av.mp4']) mockFs.set(dir + n, 100);
  // take_5 and take_7 are listed: their _av files are restore leftovers. take_6_av has no registered
  // original: a muxed take that never reached the database, so it is recovered.
  expect(findOrphanRecordings(new Set(['take_5.mp4', 'take_7.mov'])).map((f) => f.name).sort()).toEqual(['take_6_av.mp4']);
});

test('one unreadable file does not stop every other take from being recovered', () => {
  for (const n of ['take_1.mp4', 'take_2.mp4', 'take_3.mov']) mockFs.set(dir + n, 100);
  mockInfoThrows.add(dir + 'take_2.mp4');
  expect(findOrphanRecordings(new Set()).map((f) => f.name).sort()).toEqual(['take_1.mp4', 'take_3.mov']);
  // Skipped, never deleted: the next launch tries it again.
  expect(mockFs.has(dir + 'take_2.mp4')).toBe(true);
});

test('empty files and known takes are not offered as orphans', () => {
  mockFs.set(dir + 'take_1.mp4', 0);
  mockFs.set(dir + 'take_2.mp4', 100);
  mockFs.set(dir + 'notes.txt', 100);
  expect(findOrphanRecordings(new Set(['take_2.mp4']))).toEqual([]);
});

const exp = 'file:///cache/exports/';
const DAY = 24 * 60 * 60 * 1000;
const NOW = 10 * DAY;

test('cleanExports deletes old export copies, keeps recent ones and never touches recordings', () => {
  mockFs.set(exp + 'old.mp4', 10);
  mockMtime.set(exp + 'old.mp4', NOW - 2 * DAY);
  mockFs.set(exp + 'fresh.mp4', 10);
  mockMtime.set(exp + 'fresh.mp4', NOW - 60_000);
  mockFs.set(exp + 'no-mtime.mp4', 10);
  // Recordings, however old, stay.
  mockFs.set(dir + 'take_1.mp4', 100);
  mockMtime.set(dir + 'take_1.mp4', 0);
  mockFs.set(dir + 'camfident-scripts-2026-01-01.json', 100);
  mockMtime.set(dir + 'camfident-scripts-2026-01-01.json', 0);
  cleanExports(DAY, NOW);
  expect([...mockFs.keys()].sort()).toEqual(
    [exp + 'fresh.mp4', exp + 'no-mtime.mp4', dir + 'camfident-scripts-2026-01-01.json', dir + 'take_1.mp4'].sort(),
  );
});

test('cleanExports goes on past a file it cannot read or delete', () => {
  for (const n of ['a.mp4', 'b.mp4', 'c.mp4']) {
    mockFs.set(exp + n, 10);
    mockMtime.set(exp + n, NOW - 2 * DAY);
  }
  mockInfoThrows.add(exp + 'a.mp4');
  mockDeleteThrows.add(exp + 'b.mp4');
  expect(() => cleanExports(DAY, NOW)).not.toThrow();
  expect([...mockFs.keys()].sort()).toEqual([exp + 'a.mp4', exp + 'b.mp4']);
});

test('a plain-text scripts backup from an earlier launch is removed at any age', () => {
  const name = backupFileName(new Date(2026, 11, 13));
  expect(name).toBe('camfident-scripts-2026-12-13.json');
  mockFs.set(exp + name, 10);
  mockMtime.set(exp + name, NOW - 60_000);
  mockFs.set(exp + 'other.json', 10);
  mockMtime.set(exp + 'other.json', NOW - 60_000);
  // This launch started 30 s ago; the backup was written a minute ago, in the previous session.
  cleanExports(DAY, NOW, NOW - 30_000);
  expect([...mockFs.keys()]).toEqual([exp + 'other.json']);
});

test('a backup shared in this session is kept: its share sheet may still be reading it', () => {
  mockFs.set(exp + 'camfident-scripts-2026-12-14.json', 10);
  mockMtime.set(exp + 'camfident-scripts-2026-12-14.json', NOW - 60_000);
  cleanExports(DAY, NOW, NOW - 120_000);
  expect(mockFs.has(exp + 'camfident-scripts-2026-12-14.json')).toBe(true);
  // Even with the default session start (module load), a file written just now stays.
  mockMtime.set(exp + 'camfident-scripts-2026-12-14.json', Date.now());
  cleanExports(DAY);
  expect(mockFs.has(exp + 'camfident-scripts-2026-12-14.json')).toBe(true);
});

const scr = 'file:///cache/scratch/';
const MIN = 60_000;

test('cleanScratch removes partial mux outputs left by an earlier launch and never touches recordings', () => {
  // App killed mid-mux in the previous session: the partial output was last written an hour ago.
  mockFs.set(scr + 'take_1_av.mp4', 5_000);
  mockMtime.set(scr + 'take_1_av.mp4', NOW - 60 * MIN);
  // Recordings, their WAVs and timing file stay, however old (Restore sound needs them).
  for (const n of ['take_1.mp4', 'take_1_audio_0.wav', 'take_1_audio.json']) {
    mockFs.set(dir + n, 100);
    mockMtime.set(dir + n, 0);
  }
  // Exports are cleanExports' business.
  mockFs.set(exp + 'old.mp4', 10);
  mockMtime.set(exp + 'old.mp4', 0);
  cleanScratch(10 * MIN, () => false, NOW, NOW - 30_000);
  expect([...mockFs.keys()].sort()).toEqual(
    [exp + 'old.mp4', dir + 'take_1.mp4', dir + 'take_1_audio.json', dir + 'take_1_audio_0.wav'].sort(),
  );
});

test('cleanScratch keeps what this session may still be writing or moving', () => {
  const sessionStart = NOW - 30 * MIN;
  // Written in this session (a mux running now, or done and about to be moved into place).
  mockFs.set(scr + 'take_2_av.mp4', 10);
  mockMtime.set(scr + 'take_2_av.mp4', NOW - 20 * MIN);
  cleanScratch(10 * MIN, () => false, NOW, sessionStart);
  expect(mockFs.has(scr + 'take_2_av.mp4')).toBe(true);
  // Before this session but only just (a clock set back could make a new file look older than the launch).
  mockFs.set(scr + 'take_3_av.mp4', 10);
  mockMtime.set(scr + 'take_3_av.mp4', NOW - 2 * MIN);
  cleanScratch(10 * MIN, () => false, NOW, NOW - MIN);
  expect(mockFs.has(scr + 'take_3_av.mp4')).toBe(true);
  // A file with no readable time is kept: its age is unknown.
  mockFs.set(scr + 'no-mtime_av.mp4', 10);
  // An old file of a take being recorded or finalized right now is kept too.
  mockFs.set(scr + 'take_4_av.mp4', 10);
  mockMtime.set(scr + 'take_4_av.mp4', NOW - DAY);
  // A launch starting now: take_2 (20 minutes old) is from an earlier session and goes; take_3 is too recent.
  cleanScratch(10 * MIN, (name) => name.startsWith('take_4'), NOW, NOW);
  expect([...mockFs.keys()].sort()).toEqual([scr + 'no-mtime_av.mp4', scr + 'take_3_av.mp4', scr + 'take_4_av.mp4']);
});

test('cleanScratch goes on past a file it cannot read or delete', () => {
  for (const n of ['a_av.mp4', 'b_av.mp4', 'c_av.mp4']) {
    mockFs.set(scr + n, 10);
    mockMtime.set(scr + n, NOW - DAY);
  }
  mockInfoThrows.add(scr + 'a_av.mp4');
  mockDeleteThrows.add(scr + 'b_av.mp4');
  expect(() => cleanScratch(10 * MIN, () => false, NOW, NOW)).not.toThrow();
  expect([...mockFs.keys()].sort()).toEqual([scr + 'a_av.mp4', scr + 'b_av.mp4']);
});

test('cleanScratch with the defaults keeps a file written in this session', () => {
  mockFs.set(scr + 'take_5_av.mp4', 10);
  mockMtime.set(scr + 'take_5_av.mp4', Date.now());
  cleanScratch(0);
  expect(mockFs.has(scr + 'take_5_av.mp4')).toBe(true);
});

test('adoptRecording moves a finished take into the recordings folder', async () => {
  mockFs.set('file:///tmp/rec.mp4', 500);
  const dest = await adoptRecording('/tmp/rec.mp4', 'take_9.mp4');
  expect(dest.uri).toBe(dir + 'take_9.mp4');
  expect(mockFs.get(dir + 'take_9.mp4')).toBe(500);
  expect(mockFs.has('file:///tmp/rec.mp4')).toBe(false);
});

test('adoptRecording keeps the source when the copy came out empty', async () => {
  mockFs.set('file:///tmp/rec.mp4', 500);
  mockCopy.size = 0;
  await adoptRecording('file:///tmp/rec.mp4', 'take_9.mp4');
  expect(mockFs.get('file:///tmp/rec.mp4')).toBe(500);
});

test('adoptRecording keeps the take when deleting the temp copy fails, and is a no-op in place', async () => {
  mockFs.set('file:///tmp/rec.mp4', 500);
  mockDeleteThrows.add('file:///tmp/rec.mp4');
  await expect(adoptRecording('/tmp/rec.mp4', 'take_9.mp4')).resolves.toBeTruthy();
  expect(mockFs.get(dir + 'take_9.mp4')).toBe(500);
  mockFs.set(dir + 'take_8.mp4', 300);
  const same = await adoptRecording(`${dir}take_8.mp4`, 'take_8.mp4');
  expect(same.uri).toBe(dir + 'take_8.mp4');
  expect(mockFs.get(dir + 'take_8.mp4')).toBe(300);
});

test('wipeLocalFiles deletes every kept file and counts the ones it could not delete', () => {
  mockFs.set(dir + 'take_1.mp4', 100);
  mockFs.set(dir + 'take_2.mp4', 100);
  mockFs.set(exp + 'a.mp4', 10);
  mockFs.set('file:///cache/scratch/x.mp4', 10);
  mockFs.set('file:///cache/DocumentPicker/b.json', 10);
  mockFs.set('file:///cache/other/keep.bin', 10);
  mockDeleteThrows.add(dir + 'take_2.mp4');
  mockDeleteThrows.add(exp + 'a.mp4');
  expect(wipeLocalFiles()).toBe(2);
  expect([...mockFs.keys()].sort()).toEqual([exp + 'a.mp4', 'file:///cache/other/keep.bin', dir + 'take_2.mp4'].sort());
});

// iOS: the document picker (asCopy) leaves its own copy of every imported script or backup in
// tmp/<bundle-id>-Inbox, next to Documents. Only those Inbox folders are emptied.
const tmp = 'file:///tmp/';
test('wipeLocalFiles empties the iOS picker Inbox in tmp and leaves other tmp entries', () => {
  mockFs.set(tmp + 'com.example.promptly-Inbox/backup.json', 10);
  mockFs.set(tmp + 'com.example.promptly-Inbox/sub/notes.txt', 10);
  mockFs.set(tmp + 'take_1.mp4', 10);
  mockFs.set(tmp + 'Inbox-not/keep.txt', 10);
  mockFs.set(dir + 'take_1.mp4', 100);
  expect(wipeLocalFiles()).toBe(0);
  expect([...mockFs.keys()].sort()).toEqual([tmp + 'Inbox-not/keep.txt', tmp + 'take_1.mp4']);
});

test('cleanImportInbox empties only the Inbox folders and never touches recordings', () => {
  mockFs.set(tmp + 'com.example.promptly-Inbox/a.txt', 10);
  mockFs.set(tmp + 'keep.bin', 10);
  mockFs.set(dir + 'take_1.mp4', 100);
  expect(cleanImportInbox()).toBe(0);
  expect([...mockFs.keys()].sort()).toEqual([dir + 'take_1.mp4', tmp + 'keep.bin']);
});

test('cleanImportInbox counts an Inbox entry it could not delete', () => {
  mockFs.set(tmp + 'com.example.promptly-Inbox/a.txt', 10);
  mockFs.set(tmp + 'com.example.promptly-Inbox/b.txt', 10);
  mockDeleteThrows.add(tmp + 'com.example.promptly-Inbox/a.txt');
  expect(cleanImportInbox()).toBe(1);
  expect([...mockFs.keys()]).toEqual([tmp + 'com.example.promptly-Inbox/a.txt']);
});

test('cleanImportInbox is a no-op on Android', () => {
  mockPlatform.OS = 'android';
  mockFs.set(tmp + 'com.example.promptly-Inbox/a.txt', 10);
  expect(cleanImportInbox()).toBe(0);
  expect(wipeLocalFiles()).toBe(0);
  expect([...mockFs.keys()]).toEqual([tmp + 'com.example.promptly-Inbox/a.txt']);
});

// Android Voice Follow: expo-speech-recognition's recorder streams the mic to <cache>/temp_<uuid>.pcm
// and deletes it only when the recognizer stops, so a process killed mid-take leaves the user's voice
// in the cache root. Only those exact names go; recordings and every other cache file stay.
const cache = 'file:///cache/';
const PCM = 'temp_3f2a9c1e-7b4d-4e0a-9c55-0123456789ab.pcm';
const PCM2 = 'temp_00000000-1111-2222-3333-444444444444.PCM';

test('wipeLocalFiles deletes the Android recognizer PCM in the cache root and nothing else there', () => {
  mockPlatform.OS = 'android';
  mockFs.set(cache + PCM, 64_000);
  mockFs.set(cache + PCM2, 64_000);
  mockFs.set(cache + 'temp_notes.pcm', 10);
  mockFs.set(cache + 'temp_abc.wav', 10);
  mockFs.set(cache + 'other.pcm', 10);
  mockFs.set(cache + 'other/temp_3f2a9c1e.pcm', 10);
  mockFs.set(dir + 'take_1_audio_0.wav', 100);
  mockDeleteThrows.add(dir + 'take_1_audio_0.wav'); // counted, but proves the PCM pass never adds to it
  expect(wipeLocalFiles()).toBe(1);
  expect([...mockFs.keys()].sort()).toEqual(
    [cache + 'other.pcm', cache + 'other/temp_3f2a9c1e.pcm', cache + 'temp_abc.wav', cache + 'temp_notes.pcm', dir + 'take_1_audio_0.wav'].sort(),
  );
});

test('wipeLocalFiles counts a recognizer PCM it could not delete', () => {
  mockPlatform.OS = 'android';
  mockFs.set(cache + PCM, 64_000);
  mockDeleteThrows.add(cache + PCM);
  expect(wipeLocalFiles()).toBe(1);
  expect(mockFs.has(cache + PCM)).toBe(true);
});

test('launch clean-up deletes an old recognizer PCM but keeps one this session may be writing', () => {
  mockPlatform.OS = 'android';
  const sessionStart = NOW - 30_000;
  mockFs.set(cache + PCM, 64_000);
  mockMtime.set(cache + PCM, NOW - 60 * MIN); // left by a take killed in an earlier session
  mockFs.set(cache + PCM2, 64_000);
  mockMtime.set(cache + PCM2, NOW - 10_000); // a recorder streaming now
  mockFs.set(cache + 'temp_old.bin', 10);
  mockMtime.set(cache + 'temp_old.bin', 0);
  mockFs.set(dir + 'take_1.mp4', 100);
  mockMtime.set(dir + 'take_1.mp4', 0);
  cleanRecognizerPcm(10 * MIN, () => false, NOW, sessionStart);
  expect([...mockFs.keys()].sort()).toEqual([cache + PCM2, cache + 'temp_old.bin', dir + 'take_1.mp4'].sort());
});

test('launch clean-up keeps recognizer PCM while a take runs, when too recent, or with no readable time', () => {
  mockPlatform.OS = 'android';
  mockFs.set(cache + PCM, 64_000);
  mockMtime.set(cache + PCM, NOW - DAY);
  cleanRecognizerPcm(10 * MIN, () => true, NOW, NOW);
  expect(mockFs.has(cache + PCM)).toBe(true);
  // Before this session but only just (a clock set back could make a new file look older than the launch).
  mockMtime.set(cache + PCM, NOW - 2 * MIN);
  cleanRecognizerPcm(10 * MIN, () => false, NOW, NOW - MIN);
  expect(mockFs.has(cache + PCM)).toBe(true);
  mockMtime.delete(cache + PCM);
  cleanRecognizerPcm(10 * MIN, () => false, NOW, NOW);
  expect(mockFs.has(cache + PCM)).toBe(true);
  // With the defaults (session start = module load), a file written just now stays.
  mockMtime.set(cache + PCM, Date.now());
  cleanRecognizerPcm(0);
  expect(mockFs.has(cache + PCM)).toBe(true);
});

test('launch clean-up goes on past a recognizer PCM it cannot read or delete', () => {
  mockPlatform.OS = 'android';
  const names3 = ['temp_aa.pcm', 'temp_bb.pcm', 'temp_cc.pcm'];
  for (const n of names3) {
    mockFs.set(cache + n, 10);
    mockMtime.set(cache + n, NOW - DAY);
  }
  mockInfoThrows.add(cache + 'temp_aa.pcm');
  mockDeleteThrows.add(cache + 'temp_bb.pcm');
  expect(() => cleanRecognizerPcm(10 * MIN, () => false, NOW, NOW)).not.toThrow();
  expect([...mockFs.keys()].sort()).toEqual([cache + 'temp_aa.pcm', cache + 'temp_bb.pcm']);
});

test('recognizer PCM clean-up leaves iOS untouched', () => {
  mockPlatform.OS = 'ios';
  mockFs.set(cache + PCM, 64_000);
  mockMtime.set(cache + PCM, NOW - DAY);
  expect(wipeLocalFiles()).toBe(0);
  cleanRecognizerPcm(10 * MIN, () => false, NOW, NOW);
  expect([...mockFs.keys()]).toEqual([cache + PCM]);
});

test('recordingNameIfInside returns only names directly inside the recordings folder', () => {
  expect(recordingNameIfInside('file:///docs/recordings/take_1.mp4')).toBe('take_1.mp4');
  expect(recordingNameIfInside('/docs/recordings/take_1.mp4')).toBe('take_1.mp4');
  expect(recordingNameIfInside('/docs/recordings/sub/take_1.mp4')).toBeNull();
  expect(recordingNameIfInside('/docs/recordings/')).toBeNull();
  expect(recordingNameIfInside('/docs/recordings')).toBeNull();
  expect(recordingNameIfInside('/cache/exports/take_1.mp4')).toBeNull();
});

test('fileSizeAt reads the size and falls back to 0 for a missing or unreadable file', () => {
  mockFs.set('file:///cache/exports/a.mp4', 42);
  mockFs.set('file:///cache/exports/b.mp4', 7);
  mockInfoThrows.add('file:///cache/exports/b.mp4');
  expect(fileSizeAt('/cache/exports/a.mp4')).toBe(42);
  expect(fileSizeAt('file:///cache/exports/a.mp4')).toBe(42);
  expect(fileSizeAt('/cache/exports/missing.mp4')).toBe(0);
  expect(fileSizeAt('/cache/exports/b.mp4')).toBe(0);
});

test('paths, scratch files and free space helpers', () => {
  expect(recordingPathFor('take_1.mp4')).toBe('/docs/recordings/take_1.mp4');
  expect(toFsPath('file:///a%20b/c.mp4')).toBe('/a b/c.mp4');
  expect(toFsPath('/a/c.mp4')).toBe('/a/c.mp4');
  expect(scratchFile('x.mp4').uri).toBe('file:///cache/scratch/x.mp4');
  mockDisk.free = 123;
  expect(availableBytes()).toBe(123);
  mockDisk.free = () => {
    throw new Error('unsupported');
  };
  expect(availableBytes()).toBe(Number.POSITIVE_INFINITY);
});

// iOS: Paths.availableDiskSpace is Int64? and comes back null when the query fails; any
// non-number or nonsense value must read as unknown (Infinity), not as a full disk.
test.each([
  ['null', null],
  ['undefined', undefined],
  ['NaN', Number.NaN],
  ['negative', -1],
])('availableBytes treats free space reported as %s as unknown (Infinity)', (_label, value) => {
  mockDisk.free = value;
  expect(availableBytes()).toBe(Number.POSITIVE_INFINITY);
});

test('availableBytes passes a real free-space number through, including 0', () => {
  mockDisk.free = 5_000_000_000;
  expect(availableBytes()).toBe(5_000_000_000);
  mockDisk.free = 0;
  expect(availableBytes()).toBe(0);
});

// iOS: availableDiskSpace is systemFreeSize, which leaves out purgeable space; the native
// "important usage" capacity is what iOS offers a user-started recording, so it wins when known.
describe('availableBytes prefers the native important-usage capacity', () => {
  beforeEach(() => {
    mockDisk.free = 1_000;
  });

  test('uses the native value over availableDiskSpace, including 0', () => {
    mockNative.module = { availableCapacityForImportantUsage: () => 9_000_000_000 };
    expect(availableBytes()).toBe(9_000_000_000);
    mockNative.module = { availableCapacityForImportantUsage: () => 0 };
    expect(availableBytes()).toBe(0);
  });

  test('falls back to availableDiskSpace when the module or the function is missing', () => {
    mockNative.module = null;
    expect(availableBytes()).toBe(1_000);
    mockNative.module = {};
    expect(availableBytes()).toBe(1_000);
  });

  test.each([
    ['null', null],
    ['undefined', undefined],
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['negative', -1],
    ['a string', '5000'],
  ])('falls back to availableDiskSpace when the native value is %s', (_label, value) => {
    mockNative.module = { availableCapacityForImportantUsage: () => value };
    expect(availableBytes()).toBe(1_000);
  });

  test('falls back to availableDiskSpace when the native call throws', () => {
    mockNative.module = {
      availableCapacityForImportantUsage: () => {
        throw new Error('native failure');
      },
    };
    expect(availableBytes()).toBe(1_000);
  });

  test('both unknown still reads as Infinity', () => {
    mockNative.module = { availableCapacityForImportantUsage: () => null };
    mockDisk.free = null;
    expect(availableBytes()).toBe(Number.POSITIVE_INFINITY);
  });
});
