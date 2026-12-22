/**
 * @jest-environment node
 */
/*
 * recordings.file_name is UNIQUE: the migration dedupes rows a race already wrote (keeping the row
 * the app resolves for that file, never touching files), and a second registration of the same
 * file returns the existing take (filled in with what the new save knew) instead of a duplicate or
 * an error.
 */
import { migrate, MIGRATIONS } from '../migrations';
import { RecordingRepository } from '../repositories';
import { createTestDb } from './nodeSqlite';
import type { SqlExecutor, SqlValue } from '../sql';
import { recoverOrphanRecordings, type OrphanFile } from '../../features/recording/orphanRecovery';

jest.mock('../../services/db', () => ({ getRepositories: () => Promise.reject(new Error('no app db in this test')) }));

const DEDUPE = MIGRATIONS.findIndex((m) => m.includes('idx_recordings_file_name'));

async function atVersion(v: number) {
  const db = createTestDb();
  for (const [i, sql] of MIGRATIONS.slice(0, v).entries()) {
    await db.execAsync(sql);
    await db.execAsync(`PRAGMA user_version = ${i + 1}`);
  }
  return db;
}

/** Columns present in every shipped schema (version 1 onwards). */
async function insertTake(db: SqlExecutor, id: string, fileName: string, over: Partial<Record<string, SqlValue>> = {}) {
  const row: Record<string, SqlValue> = {
    id,
    script_id: null,
    file_name: fileName,
    duration_ms: 0,
    width: null,
    height: null,
    created_at: 1,
    captions_json: null,
    caption_style: null,
    saved_to_library: 0,
    status: 'recovered',
    ...over,
  };
  const cols = Object.keys(row);
  await db.runAsync(`INSERT INTO recordings (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, cols.map((c) => row[c]!));
}

const repo = (db: SqlExecutor, ids: string[] = []) => new RecordingRepository({ db, now: () => 50, newId: () => ids.shift() ?? 'gen' });

describe('dedupe migration for recordings.file_name', () => {
  it('exists and comes after every shipped migration', () => {
    expect(DEDUPE).toBeGreaterThanOrEqual(5);
  });

  for (let v = 1; v <= 5; v++) {
    it(`upgrades from shipped version ${v}: one row per file, the earliest row kept, other takes untouched`, async () => {
      const db = await atVersion(v);
      await insertTake(db, 'first', 'take_1.mp4', { status: 'recovered', duration_ms: 0 });
      await insertTake(db, 'other', 'take_2.mp4', { status: 'ready', script_id: 's1' });
      await insertTake(db, 'second', 'take_1.mp4', { status: 'ready', script_id: 's1', duration_ms: 4200, width: 1080, height: 1920, saved_to_library: 1 });
      await insertTake(db, 'third', 'take_1.mp4');
      const r = repo(db);
      // What finalizeTake and the take screen resolved for this file before the upgrade.
      const shown = await r.getByFileName('take_1.mp4');
      expect(shown?.id).toBe('first');

      expect(await migrate(db)).toBe(MIGRATIONS.length);

      const rows = await db.getAllAsync<{ id: string; file_name: string }>('SELECT id, file_name FROM recordings ORDER BY rowid', []);
      expect(rows).toEqual([
        { id: 'first', file_name: 'take_1.mp4' },
        { id: 'other', file_name: 'take_2.mp4' },
      ]);
      // The kept row takes over what only a duplicate knew: script, length, size, saved, ready.
      expect(await r.get('first')).toMatchObject({ scriptId: 's1', durationMs: 4200, width: 1080, height: 1920, savedToLibrary: true, status: 'ready' });
      expect(await r.get('other')).toMatchObject({ scriptId: 's1', status: 'ready', fileName: 'take_2.mp4' });
      await expect(insertTake(db, 'dup', 'take_2.mp4')).rejects.toThrow(/UNIQUE/);
    });
  }

  it('keeps captions, note and best mark written on a duplicate when the kept row has none', async () => {
    const db = await atVersion(5);
    const cues = JSON.stringify([{ id: 'c1', startMs: 0, endMs: 900, text: 'שלום' }]);
    await insertTake(db, 'a', 'take_1.mp4', { captions_json: '[]' });
    await insertTake(db, 'b', 'take_1.mp4', { captions_json: cues, caption_style: 'bold', caption_position: 'upper', note: 'good one', is_best: 1, audio_missing: 1 });
    await insertTake(db, 'c', 'take_3.mp4', { captions_json: cues, caption_style: 'clean', caption_position: 'lower', note: 'mine' });
    await insertTake(db, 'd', 'take_3.mp4', { captions_json: JSON.stringify([]), caption_style: 'bold', caption_position: 'upper', note: 'theirs' });
    await migrate(db);
    const r = repo(db);
    expect(await r.get('a')).toMatchObject({ cues: [{ id: 'c1', text: 'שלום' }], captionStyle: 'bold', captionPosition: 'upper', note: 'good one', isBest: true, audioMissing: true });
    // The kept row's own captions and note win over a duplicate's.
    expect(await r.get('c')).toMatchObject({ cues: [{ id: 'c1' }], captionStyle: 'clean', captionPosition: 'lower', note: 'mine' });
    expect(await r.get('b')).toBeNull();
    expect(await r.get('d')).toBeNull();
  });

  it('leaves a database without duplicates exactly as it was', async () => {
    const db = await atVersion(5);
    await insertTake(db, 'a', 'take_1.mp4', { status: 'recovered', duration_ms: 10 });
    await insertTake(db, 'b', 'take_2.mp4', { status: 'ready', script_id: 's1', note: 'n' });
    const before = await db.getAllAsync('SELECT * FROM recordings ORDER BY rowid', []);
    await migrate(db);
    expect(await db.getAllAsync('SELECT * FROM recordings ORDER BY rowid', [])).toEqual(before);
  });
});

describe('RecordingRepository.add with an already registered file', () => {
  // Changed on purpose (B78 follow-up). This used to assert that the existing row came back
  // untouched (`status: 'recovered', scriptId: null`). That lost what the take's own save knew when
  // orphan recovery won the race: the take showed as "recovered", outside its script's takes. The
  // existing row (id, created time, captions, note) is still kept; it only gains the save's script,
  // its ready status and its audio flag.
  it('keeps the existing take and fills in what the take\'s own save knew', async () => {
    const db = createTestDb();
    await migrate(db);
    const r = repo(db, ['rec1', 'rec2']);
    const first = await r.add({ scriptId: null, fileName: 'take_1.mp4', durationMs: 0, width: null, height: null, status: 'recovered' });
    const again = await r.add({ id: 'fin', scriptId: 's1', fileName: 'take_1.mp4', durationMs: 900, width: null, height: null, status: 'ready', audioMissing: true });
    expect(again).toMatchObject({ id: first.id, createdAt: first.createdAt, status: 'ready', scriptId: 's1', audioMissing: true });
    expect(await r.get(first.id)).toEqual(again);
    expect(await r.list()).toHaveLength(1);
  });

  it('never replaces a script, a ready status or audio flag the existing take already has', async () => {
    const db = createTestDb();
    await migrate(db);
    const r = repo(db);
    await r.add({ id: 'saved', scriptId: 's1', fileName: 'take_1.mp4', durationMs: 900, width: null, height: null, status: 'ready', audioMissing: false });
    await r.setNote('saved', 'keep me');
    // A late recovery of the same file knows less: it must not undo the save.
    const again = await r.add({ id: 'late', scriptId: 's2', fileName: 'take_1.mp4', durationMs: 0, width: null, height: null, status: 'recovered', audioMissing: true });
    expect(again).toMatchObject({ id: 'saved', scriptId: 's1', status: 'ready', audioMissing: false, note: 'keep me', durationMs: 900 });
    expect(await r.get('late')).toBeNull();
  });

  it('a recovered existing take takes the audio flag of the incoming save', async () => {
    const db = createTestDb();
    await migrate(db);
    const r = repo(db);
    await r.add({ id: 'a', scriptId: null, fileName: 'take_1.mp4', durationMs: 0, width: null, height: null, status: 'recovered', audioMissing: false });
    const again = await r.add({ id: 'b', scriptId: null, fileName: 'take_1.mp4', durationMs: 0, width: null, height: null, status: 'ready', audioMissing: true });
    expect(again).toMatchObject({ id: 'a', status: 'ready', audioMissing: true });
  });

  it('a recovered take without length or size takes them from the incoming save', async () => {
    const db = createTestDb();
    await migrate(db);
    const r = repo(db);
    await r.add({ id: 'a', scriptId: null, fileName: 'take_1.mp4', durationMs: 0, width: null, height: null, status: 'recovered' });
    const again = await r.add({ id: 'b', scriptId: 's1', fileName: 'take_1.mp4', durationMs: 4200, width: 1080, height: 1920, status: 'ready' });
    expect(again).toMatchObject({ id: 'a', durationMs: 4200, width: 1080, height: 1920, status: 'ready' });
    expect(await r.get('a')).toEqual(again);
  });

  it('keeps the length and size a recovered take already read from its file', async () => {
    const db = createTestDb();
    await migrate(db);
    const r = repo(db);
    await r.add({ id: 'a', scriptId: null, fileName: 'take_1.mp4', durationMs: 4100, width: 720, height: 1280, status: 'recovered' });
    const again = await r.add({ id: 'b', scriptId: null, fileName: 'take_1.mp4', durationMs: 4200, width: 1080, height: 1920, status: 'ready' });
    expect(again).toMatchObject({ id: 'a', durationMs: 4100, width: 720, height: 1280 });
  });

  it('never replaces the length or size of a ready take', async () => {
    const db = createTestDb();
    await migrate(db);
    const r = repo(db);
    await r.add({ id: 'a', scriptId: 's1', fileName: 'take_1.mp4', durationMs: 0, width: null, height: null, status: 'ready' });
    const again = await r.add({ id: 'b', scriptId: null, fileName: 'take_1.mp4', durationMs: 900, width: 1080, height: 1920, status: 'recovered' });
    expect(again).toMatchObject({ id: 'a', durationMs: 0, width: null, height: null });
  });

  it('re-adding the same id and file returns the stored, merged take (not the input)', async () => {
    const db = createTestDb();
    await migrate(db);
    let now = 50;
    const r = new RecordingRepository({ db, now: () => now, newId: () => 'gen' });
    await r.add({ id: 'a', scriptId: null, fileName: 'take_1.mp4', durationMs: 0, width: null, height: null, status: 'recovered' });
    await r.setNote('a', 'keep me');
    now = 99;
    const again = await r.add({ id: 'a', scriptId: 's1', fileName: 'take_1.mp4', durationMs: 900, width: 1080, height: 1920, status: 'ready' });
    expect(again).toEqual(await r.get('a'));
    expect(again).toMatchObject({ id: 'a', createdAt: 50, note: 'keep me', scriptId: 's1', status: 'ready', durationMs: 900 });
    expect(await r.list()).toHaveLength(1);
  });

  it('still rejects a duplicate id (only file names are merged)', async () => {
    const db = createTestDb();
    await migrate(db);
    const r = repo(db);
    await r.add({ id: 'x', scriptId: null, fileName: 'a.mp4', durationMs: 0, width: null, height: null, status: 'ready' });
    await expect(r.add({ id: 'x', scriptId: null, fileName: 'b.mp4', durationMs: 0, width: null, height: null, status: 'ready' })).rejects.toThrow();
  });
});

describe('RecordingRepository.replaceWithMerged with the merged file already registered', () => {
  it('points the take at the merged file and drops the leftover row of an interrupted earlier merge', async () => {
    const db = createTestDb();
    await migrate(db);
    const r = repo(db);
    await r.add({ id: 'take', scriptId: 's1', fileName: 'take_1.mp4', durationMs: 900, width: null, height: null, status: 'ready', audioMissing: true });
    // Restarted after an interrupted Restore sound: recovery registered the half-finished merge's output.
    await r.add({ id: 'leftover', scriptId: null, fileName: 'take_1_av.mp4', durationMs: 900, width: null, height: null, status: 'recovered' });
    expect(await r.replaceWithMerged('take', 'take_1_av.mp4')).toBe(true);
    expect(await r.get('take')).toMatchObject({ fileName: 'take_1_av.mp4', audioMissing: false, scriptId: 's1' });
    expect(await r.get('leftover')).toBeNull();
  });

  it('does not carry over a saved-to-Photos mark from the leftover row (its file is rewritten by this merge)', async () => {
    const db = createTestDb();
    await migrate(db);
    const r = repo(db);
    await r.add({ id: 'take', scriptId: 's1', fileName: 'take_1.mp4', durationMs: 900, width: null, height: null, status: 'ready', audioMissing: true });
    await r.add({ id: 'leftover', scriptId: null, fileName: 'take_1_av.mp4', durationMs: 900, width: null, height: null, status: 'recovered' });
    await r.markSavedToLibrary('take');
    await r.markSavedToLibrary('leftover');
    expect(await r.replaceWithMerged('take', 'take_1_av.mp4')).toBe(true);
    expect(await r.get('take')).toMatchObject({ fileName: 'take_1_av.mp4', savedToLibrary: false });
  });

  it('changes nothing when the take itself is gone', async () => {
    const db = createTestDb();
    await migrate(db);
    const r = repo(db);
    await r.add({ id: 'leftover', scriptId: null, fileName: 'take_1_av.mp4', durationMs: 900, width: null, height: null, status: 'recovered' });
    expect(await r.replaceWithMerged('deleted', 'take_1_av.mp4')).toBe(false);
    expect(await r.get('leftover')).toMatchObject({ fileName: 'take_1_av.mp4' });
  });
});

describe('orphan recovery racing a take save on real SQLite', () => {
  it('registers the file once and does not count a take its own save registered', async () => {
    const db = createTestDb();
    await migrate(db);
    const r = repo(db, ['recovered-id']);
    const files: OrphanFile[] = [{ name: 'take_9.mp4', uri: 'file:///docs/recordings/take_9.mp4' }];
    let checks = 0;
    const ids = await recoverOrphanRecordings({
      knownFileNames: async () => {
        const known = await r.knownFileNames();
        // The take's own save lands right after recovery's last re-check, before its insert.
        if (++checks === 2) await r.add({ id: 'saved-id', scriptId: 's1', fileName: 'take_9.mp4', durationMs: 900, width: null, height: null, status: 'ready' });
        return known;
      },
      findOrphans: (known) => files.filter((f) => !known.has(f.name)),
      fileExists: () => true,
      videoInfo: async () => ({ durationMs: 900, width: 1080, height: 1920 }),
      fileTime: () => null,
      add: (rec) => r.add(rec),
    });
    expect(ids).toEqual([]);
    expect((await r.list()).map((x) => x.id)).toEqual(['saved-id']);
  });
});
