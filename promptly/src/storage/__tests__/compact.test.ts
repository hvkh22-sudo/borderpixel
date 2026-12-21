/**
 * @jest-environment node
 */
/*
 * "Delete all my data" must not leave deleted script text readable in promptly.db's freed pages or
 * in old WAL frames. These tests read the raw bytes SQLite leaves on disk.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { CONNECTION_PRAGMAS, compactDatabase } from '../maintenance';
import { migrate } from '../migrations';
import { ScriptRepository } from '../repositories';
import { createFileTestDb } from './nodeSqlite';

const MARKER = 'PrivateMarker-q7Zx91-teleprompter';

let dir: string;
let path: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'promptly-compact-'));
  path = join(dir, 'promptly.db');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function bytes(file: string): Buffer {
  try {
    return readFileSync(file);
  } catch {
    return Buffer.alloc(0);
  }
}

/** True when the marker is anywhere in the database file or its WAL. */
function markerOnDisk(): boolean {
  return bytes(path).includes(MARKER) || bytes(`${path}-wal`).includes(MARKER);
}

/** Opens the db, writes a script holding the marker, then deletes it the way Delete all does. */
async function writeAndDelete(pragmas: string) {
  const { db, close } = createFileTestDb(path);
  await db.execAsync(pragmas);
  await migrate(db);
  let n = 0;
  const scripts = new ScriptRepository({ db, newId: () => `id${++n}`, now: () => 1000 + n });
  const s = await scripts.create({ title: `Title ${MARKER}`, body: `${MARKER} `.repeat(50) });
  // Checkpoint so the marker also reaches the main file, as it does after a while on a device.
  await db.execAsync('PRAGMA wal_checkpoint(TRUNCATE)');
  await scripts.update(s.id, { body: `Edited ${MARKER}` });
  await scripts.remove(s.id);
  await scripts.purgeDeleted(Number.MAX_SAFE_INTEGER);
  expect(await db.getFirstAsync('SELECT COUNT(*) AS n FROM scripts', [])).toEqual({ n: 0 });
  return { db, close };
}

it('control: without secure_delete or compaction the deleted text is still on disk', async () => {
  const { close } = await writeAndDelete('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  expect(markerOnDisk()).toBe(true);
  close();
  expect(markerOnDisk()).toBe(true);
});

it('leaves no deleted text in the database file or the WAL after compactDatabase', async () => {
  const { db, close } = await writeAndDelete(CONNECTION_PRAGMAS);
  await compactDatabase(db);
  // While the app keeps the connection open (it never closes it)...
  expect(markerOnDisk()).toBe(false);
  close();
  // ...and after it is closed.
  expect(markerOnDisk()).toBe(false);
});

it('also clears text deleted before secure_delete was on (data from older versions)', async () => {
  const { db, close } = await writeAndDelete('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  await compactDatabase(db);
  expect(markerOnDisk()).toBe(false);
  close();
  expect(markerOnDisk()).toBe(false);
});

it('turns on secure_delete with WAL and foreign keys for every connection', async () => {
  const { db, close } = createFileTestDb(path);
  await db.execAsync(CONNECTION_PRAGMAS);
  expect(await db.getFirstAsync('PRAGMA secure_delete', [])).toEqual({ secure_delete: 1 });
  expect(await db.getFirstAsync('PRAGMA journal_mode', [])).toEqual({ journal_mode: 'wal' });
  expect(await db.getFirstAsync('PRAGMA foreign_keys', [])).toEqual({ foreign_keys: 1 });
  close();
});

it('keeps the remaining data intact', async () => {
  const { db, close } = createFileTestDb(path);
  await db.execAsync(CONNECTION_PRAGMAS);
  await migrate(db);
  const scripts = new ScriptRepository({ db, newId: () => 'keep', now: () => 1 });
  await scripts.create({ title: 'Keep', body: 'Kept body' });
  await compactDatabase(db);
  expect((await scripts.get('keep'))?.body).toBe('Kept body');
  close();
});
